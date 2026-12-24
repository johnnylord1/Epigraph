//! End-to-end book position sync through a real in-process Core (Syncd V4 router and SQLite),
//! with the desktop's own apply, export and diff code and a model of the phone's
//! `V4BookDomainBridge` (skip records older than the entity map; local row keeps the latest
//! `updated_at`). No window, no network listener: requests go straight into the router.

use std::sync::Arc;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tokio::sync::{broadcast, Mutex, RwLock};
use tower::ServiceExt;

use super::*;
use crate::syncd::app::build_router_for_tests;
use crate::syncd::config::{SyncdAdvertisedEndpointResolver, SyncdConfig};
use crate::syncd::db as sdb;
use crate::syncd::discovery::{
    SyncdClientDiscoveryContractProvider, SyncdClientDiscoveryGuidanceProvider,
    SyncdDiscoveryDescriptorProvider, SyncdDiscoveryProviderManager,
};
use crate::syncd::middleware::{CLIENT_PROTOCOL_HEADER, CLIENT_VERSION_HEADER};
use crate::syncd::models::{AppState, SharedAppState};

const PROFILE: &str = "profile-alpha";
const PHONE: &str = "android-phone-a";
const DESKTOP: &str = "desktop-pc-b";

async fn open_core(data_dir: &std::path::Path) -> (SharedAppState, axum::Router) {
    let mut config = SyncdConfig::from_env();
    config.data_dir = data_dir.to_path_buf();
    config.db_path = data_dir.join("syncd.sqlite");
    let pool = sdb::connect(&config).await.unwrap();
    sdb::upsert_server_identity(&pool, &config, "e2e-fingerprint")
        .await
        .unwrap();
    let advertised = SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
    let descriptor = SyncdDiscoveryDescriptorProvider::from_config(&config).unwrap();
    let manager = SyncdDiscoveryProviderManager::from_config(&config).unwrap();
    let initial_status = manager.initial_status(&config, &advertised);
    let (change_sender, _) = broadcast::channel(128);
    let (pairing_status_sender, _) = broadcast::channel(32);
    let state = Arc::new(AppState {
        config: config.clone(),
        advertised_endpoint_resolver: advertised,
        discovery_descriptor_provider: descriptor,
        client_discovery_contract_provider: SyncdClientDiscoveryContractProvider::default(),
        client_discovery_guidance_provider: SyncdClientDiscoveryGuidanceProvider::default(),
        discovery_provider_manager: manager,
        discovery_provider_state: Arc::new(RwLock::new(initial_status)),
        discovery_provider_runtime: Arc::new(Mutex::new(None)),
        pool,
        change_sender,
        pairing_status_sender,
        mutation_gate: Arc::new(Mutex::new(())),
        tls_cert_sha256: "e2e-fingerprint".to_string(),
        device_presence: Default::default(),
    });
    let router = build_router_for_tests(state.clone());
    (state, router)
}

async fn restart_core(
    state: SharedAppState,
    app: axum::Router,
    data_dir: &std::path::Path,
) -> (SharedAppState, axum::Router) {
    drop(app);
    let pool = state.pool.clone();
    drop(state);
    pool.close().await;
    open_core(data_dir).await
}

async fn request(
    app: &axum::Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token}"));
    let body = match body {
        Some(value) => {
            builder = builder.header("content-type", "application/json");
            Body::from(value.to_string())
        }
        None => Body::empty(),
    };
    let response = app
        .clone()
        .oneshot(builder.body(body).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// Pulls every change after `cursor` the way the desktop worker reads `/v4/changes`.
async fn pull(app: &axum::Router, token: &str, cursor: &mut i64) -> Vec<V4WireRecord> {
    let mut all = Vec::new();
    loop {
        let (status, body) = request(
            app,
            Method::GET,
            &format!("/v4/changes?sinceSeq={cursor}&limit=500"),
            token,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let page: V4ChangesResponse = serde_json::from_value(body).unwrap();
        for record in &page.changes {
            assert!(record.server_seq > *cursor, "a change came back twice");
        }
        assert!(
            !page.has_more || page.next_seq > *cursor,
            "cursor did not advance"
        );
        *cursor = page.next_seq.max(*cursor);
        all.extend(page.changes);
        if !page.has_more {
            return all;
        }
    }
}

async fn post_deltas(app: &axum::Router, token: &str, items: Value) -> Value {
    let (status, body) = request(
        app,
        Method::POST,
        "/v4/deltas",
        token,
        Some(json!({ "items": items })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["rejected"], json!([]), "{body}");
    body
}

fn progress_records(records: &[V4WireRecord]) -> Vec<&V4WireRecord> {
    records
        .iter()
        .filter(|record| record.entity_type == "book.progress")
        .collect()
}

/// The phone's side, as `V4BookDomainBridge.apply` and `local_books.sq upsertProgress` do it.
#[derive(Default)]
struct PhoneBook {
    entity_hlc: Option<Hlc>,
    locator: Value,
    progression: f64,
    updated_at: i64,
}

impl PhoneBook {
    fn apply(&mut self, record: &V4WireRecord) {
        if let Some(previous) = &self.entity_hlc {
            if record.hlc < *previous {
                return;
            }
        }
        self.entity_hlc = Some(record.hlc.clone());
        let last_read = record
            .payload
            .get("lastReadAtMs")
            .and_then(Value::as_i64)
            .filter(|ms| *ms > 0)
            .unwrap_or(0);
        // The furthest position wins, then the later read; a mark as unread made after the last read here wins over both.
        let progression = record.payload["progressPercent"].as_f64().unwrap_or(0.0);
        let reset_at = record.payload["explicitResetHlc"]["tsMs"].as_i64();
        if reset_at.is_some_and(|at| self.updated_at <= at)
            || progression > self.progression
            || (progression == self.progression && last_read >= self.updated_at)
        {
            self.locator = record.payload["locator"].clone();
            self.progression = progression;
            self.updated_at = last_read;
        }
    }

    fn read(&mut self, locator: Value, progression: f64, at: i64) {
        self.locator = locator;
        self.progression = progression;
        self.updated_at = at;
    }

    fn export(&self, sha: &str, mutation: &str, hlc_ms: i64) -> Value {
        json!({
            "clientMutationId": mutation,
            "domain": "books", "entityType": "book.progress", "entityKey": sha,
            "deleted": false,
            "hlc": {"tsMs": hlc_ms, "counter": 0, "deviceId": PHONE},
            "payload": {
                "locator": self.locator,
                "progressPercent": self.progression,
                "lastReadAtMs": self.updated_at,
            }
        })
    }
}

/// The desktop's own save path: export before and after, diff, then send the delta.
fn desktop_delta(before: &Value, after: &Value, now: i64) -> Vec<V4IncomingItem> {
    let previous = export_document_to_v4(DOC_BOOKS, before, DESKTOP, now);
    let next = export_document_to_v4(DOC_BOOKS, after, DESKTOP, now);
    diff_v4_items(previous, next, DESKTOP, now)
}

fn desktop_row<'a>(doc: &'a Value, book_id: &str) -> &'a Value {
    doc["bookProgress"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["bookId"] == json!(book_id))
        .unwrap_or_else(|| panic!("no desktop row for {book_id}: {doc}"))
}

fn upsert_desktop_row(doc: &mut Value, row: Value) {
    let rows = doc["bookProgress"].as_array_mut().unwrap();
    rows.retain(|existing| existing["bookId"] != row["bookId"]);
    rows.push(row);
}

#[tokio::test]
async fn book_positions_sync_both_ways_through_core_restart_and_outbox_replay() {
    let temp = crate::syncd::test_dir::tempdir().unwrap();
    let (state, app) = open_core(temp.path()).await;
    let phone_token = sdb::issue_local_authority_token(&state.pool, &state.config, PHONE, PROFILE)
        .await
        .unwrap()
        .access_token;
    let desktop_token =
        sdb::issue_local_authority_token(&state.pool, &state.config, DESKTOP, PROFILE)
            .await
            .unwrap()
            .access_token;

    let epub = "3fe939604f63e5d640430273d0c37087f73b9e5ff63f058dbc0d163e7bab3cd2";
    let pdf = "a".repeat(64);
    let t0 = sdb::now_ms();
    let mut desktop = json!({
        "books": [
            {"id":"desk-epub","assetFingerprint":epub,"subtype":"epub","title":"Native sync test",
             "sectionsSummary":[{"href":"OEBPS/Text/c1.xhtml"},{"href":"OEBPS/Text/c2.xhtml"},
                                {"href":"OEBPS/Text/c3.xhtml"},{"href":"OEBPS/Text/c4.xhtml"}]},
            {"id":"desk-pdf","assetFingerprint":pdf,"subtype":"pdf","title":"Native sync test PDF"}
        ],
        "bookProgress": []
    });
    let mut desktop_cursor = 0_i64;
    let mut phone_cursor = 0_i64;
    let mut phone_epub = PhoneBook::default();
    let mut phone_pdf = PhoneBook::default();

    // 1. The phone reads both books and sends its positions, as V4BookDomainBridge writes them.
    let phone_readium = r#"{"href":"OEBPS/Text/c2.xhtml","type":"application/xhtml+xml","title":"Chapter 2","locations":{"fragments":["p12"],"progression":0.5,"position":7,"totalProgression":0.41},"text":{"highlight":"the tide"}}"#;
    phone_epub.read(
        json!({"type":"epub","entityId":"phone-epub-1","cfi":phone_readium,"href":"OEBPS/Text/c2.xhtml","progression":0.41}),
        0.41,
        t0 + 1_000,
    );
    phone_pdf.read(
        json!({"type":"pdf","entityId":"phone-pdf-2","pageIndex":7,"pageOffset":0.35,"totalPages":40,"documentProgression":0.19}),
        0.19,
        t0 + 1_000,
    );
    let first_phone_batch = json!([
        phone_epub.export(epub, "phone-epub-1", t0 + 1_000),
        phone_pdf.export(&pdf, "phone-pdf-1", t0 + 1_000),
    ]);
    let accepted = post_deltas(&app, &phone_token, first_phone_batch).await;
    assert_eq!(accepted["acceptedCount"], json!(2), "{accepted}");

    // 2. phone -> desktop: the desktop pulls and applies with its own code.
    let pulled = pull(&app, &desktop_token, &mut desktop_cursor).await;
    assert_eq!(progress_records(&pulled).len(), 2);
    apply_v4_records_to_desktop_books(&mut desktop, &pulled);
    let row = desktop_row(&desktop, "desk-epub").clone();
    assert_eq!(
        row["location"],
        json!(phone_readium),
        "Readium locator not kept whole: {row}"
    );
    assert_eq!(row["href"], json!("OEBPS/Text/c2.xhtml"));
    assert_eq!(row["sectionProgression"], json!(0.5));
    assert_eq!(row["progressPercent"], json!(0.41));
    assert_eq!(row["lastReadAt"], json!(t0 + 1_000));
    let pdf_row = desktop_row(&desktop, "desk-pdf").clone();
    assert_eq!(pdf_row["pageIndex"], json!(8));
    assert_eq!(pdf_row["totalPages"], json!(40));
    assert_eq!(pdf_row["progressPercent"], json!(0.19));
    assert_eq!(pdf_row["lastReadAt"], json!(t0 + 1_000));

    // A remote apply is saved without an echo; an untouched library saved again sends nothing.
    let echo = desktop_delta(&desktop, &desktop, t0 + 1_100);
    assert!(
        echo.is_empty(),
        "unchanged library produced a delta: {echo:?}"
    );

    // 3. The phone's own position, sent back by the desktop untouched, is byte-identical.
    let exported = export_document_to_v4(DOC_BOOKS, &desktop, DESKTOP, t0);
    let epub_wire = exported
        .iter()
        .find(|item| item.entity_type == "book.progress" && item.entity_key == epub)
        .unwrap();
    assert_eq!(epub_wire.payload["locator"]["cfi"], json!(phone_readium));
    assert_eq!(
        epub_wire.payload["locator"]["href"],
        json!("OEBPS/Text/c2.xhtml")
    );
    assert_eq!(epub_wire.payload["lastReadAtMs"], json!(t0 + 1_000));

    // 4. The desktop reads further in its epub.js reader and saves.
    let before = desktop.clone();
    upsert_desktop_row(
        &mut desktop,
        json!({"bookId":"desk-epub","location":"epubcfi(/6/8!/4/2/14)","href":"Text/c3.xhtml",
               "sectionProgression":0.25,"progressPercent":0.6,"lastReadAt":t0 + 2_000,"renderer":"epub"}),
    );
    let delta = desktop_delta(&before, &desktop, t0 + 2_000);
    assert_eq!(delta.len(), 1, "only the moved book is sent: {delta:?}");
    assert_eq!(delta[0].entity_key, epub);
    let desktop_pending = delta.clone(); // what the desktop outbox holds until the Core takes it
    let accepted = post_deltas(&app, &desktop_token, json!(delta)).await;
    assert_eq!(accepted["acceptedCount"], json!(1), "{accepted}");

    // 5. desktop -> phone.
    let pulled = pull(&app, &phone_token, &mut phone_cursor).await;
    for record in progress_records(&pulled) {
        if record.entity_key == epub {
            phone_epub.apply(record);
        } else {
            phone_pdf.apply(record);
        }
    }
    assert_eq!(
        phone_epub.updated_at,
        t0 + 2_000,
        "{:?}",
        phone_epub.locator
    );
    let hybrid: Value = serde_json::from_str(phone_epub.locator["cfi"].as_str().unwrap()).unwrap();
    assert_eq!(hybrid["href"], json!("OEBPS/Text/c3.xhtml"));
    assert_eq!(
        hybrid["locations"]["epubcfi"],
        json!("epubcfi(/6/8!/4/2/14)")
    );
    assert_eq!(hybrid["locations"]["progression"], json!(0.25));
    assert_eq!(hybrid["locations"]["totalProgression"], json!(0.6));
    assert_eq!(phone_epub.locator["href"], json!("OEBPS/Text/c3.xhtml"));
    assert_eq!(phone_epub.locator["type"], json!("epub"));
    assert!((phone_epub.progression - 0.6).abs() < 1e-9);
    assert_eq!(
        phone_pdf.locator["pageOffset"],
        json!(0.35),
        "phone PDF position changed"
    );

    // 6. A stale phone position (read before the desktop's) arrives late with a newer clock,
    //    like an outbox flushed after a reconnect. The furthest position must stay.
    let mut stale = PhoneBook::default();
    stale.read(
        json!({"type":"epub","entityId":"phone-epub-1","cfi":phone_readium,"href":"OEBPS/Text/c2.xhtml","progression":0.45}),
        0.45,
        t0 + 1_500,
    );
    post_deltas(
        &app,
        &phone_token,
        json!([stale.export(epub, "phone-epub-stale", t0 + 3_000)]),
    )
    .await;
    let pulled = pull(&app, &desktop_token, &mut desktop_cursor).await;
    apply_v4_records_to_desktop_books(&mut desktop, &pulled);
    assert_eq!(
        desktop_row(&desktop, "desk-epub")["lastReadAt"],
        json!(t0 + 2_000)
    );
    // Pulling our own edit replaces the bare CFI with its full Readium wrapper.
    assert_eq!(
        desktop_row(&desktop, "desk-epub")["location"],
        phone_epub.locator["cfi"]
    );
    let pulled = pull(&app, &phone_token, &mut phone_cursor).await;
    for record in progress_records(&pulled) {
        phone_epub.apply(record);
    }
    assert_eq!(
        phone_epub.updated_at,
        t0 + 2_000,
        "stale reading won on the phone"
    );

    // 7. A phone from before this rule goes back to an earlier chapter later. The furthest
    //    position stays, and only the time of the last read moves.
    let furthest = phone_epub.locator["cfi"].clone();
    let back_readium = r#"{"href":"OEBPS/Text/c1.xhtml","type":"application/xhtml+xml","locations":{"progression":0.8,"position":3,"totalProgression":0.18}}"#;
    let back = json!({"type":"epub","entityId":"phone-epub-1","cfi":back_readium,"href":"OEBPS/Text/c1.xhtml","progression":0.18});
    phone_epub.read(back.clone(), 0.18, t0 + 4_000);
    let in_flight = json!([phone_epub.export(epub, "phone-epub-back", t0 + 4_000)]);
    post_deltas(&app, &phone_token, in_flight.clone()).await;

    // 8. The Core restarts before the desktop pulls. The desktop resumes from its cursor.
    let (state, app) = restart_core(state, app, temp.path()).await;
    let replay = post_deltas(&app, &phone_token, in_flight).await;
    assert_eq!(replay["acceptedCount"], json!(0), "{replay}");
    assert_eq!(replay["deduplicatedCount"], json!(1), "{replay}");
    let pulled = pull(&app, &desktop_token, &mut desktop_cursor).await;
    assert_eq!(
        progress_records(&pulled).len(),
        1,
        "after restart: {pulled:?}"
    );
    apply_v4_records_to_desktop_books(&mut desktop, &pulled);
    let row = desktop_row(&desktop, "desk-epub").clone();
    assert_eq!(row["location"], furthest);
    assert_eq!(row["progressPercent"], json!(0.6));
    assert_eq!(row["lastReadAt"], json!(t0 + 4_000));
    let pulled = pull(&app, &phone_token, &mut phone_cursor).await;
    for record in progress_records(&pulled) {
        phone_epub.apply(record);
    }
    assert_eq!(phone_epub.locator["cfi"], furthest, "the phone catches up");
    assert_eq!(phone_epub.updated_at, t0 + 4_000);

    // 9. Marked as unread on the phone: both go back, and the step-4 edit resent from an old
    //    outbox with a clock from before the mark does not bring the position back.
    phone_epub.read(back, 0.18, t0 + 6_000);
    let mut unread = phone_epub.export(epub, "phone-epub-unread", t0 + 6_001);
    unread["payload"]["explicitResetHlc"] =
        json!({"tsMs": t0 + 6_000, "counter": 0, "deviceId": PHONE});
    post_deltas(&app, &phone_token, json!([unread])).await;
    let mut replayed = desktop_pending;
    for item in &mut replayed {
        item.hlc = Hlc::new(t0 + 5_000, 0, DESKTOP);
    }
    post_deltas(&app, &desktop_token, json!(replayed)).await;
    let pulled = pull(&app, &desktop_token, &mut desktop_cursor).await;
    apply_v4_records_to_desktop_books(&mut desktop, &pulled);
    let row = desktop_row(&desktop, "desk-epub").clone();
    assert_eq!(row["location"], json!(back_readium));
    assert_eq!(row["href"], json!("OEBPS/Text/c1.xhtml"));
    assert_eq!(row["sectionProgression"], json!(0.8));
    let pulled = pull(&app, &phone_token, &mut phone_cursor).await;
    for record in progress_records(&pulled) {
        if record.entity_key == epub {
            phone_epub.apply(record);
        } else {
            phone_pdf.apply(record);
        }
    }
    assert_eq!(phone_epub.updated_at, t0 + 6_000);
    assert_eq!(phone_epub.locator["cfi"], json!(back_readium));

    // 10. Both devices converge on one snapshot, with the phone's locator intact.
    let (_, snap_phone) = request(&app, Method::GET, "/v4/snapshot", &phone_token, None).await;
    let (_, snap_desktop) = request(&app, Method::GET, "/v4/snapshot", &desktop_token, None).await;
    assert_eq!(snap_phone["records"], snap_desktop["records"]);
    let stored = snap_phone["records"]
        .as_array()
        .unwrap()
        .iter()
        .find(|record| record["entityKey"] == json!(epub))
        .unwrap()
        .clone();
    assert_eq!(stored["payload"]["locator"]["cfi"], json!(back_readium));
    assert_eq!(stored["payload"]["lastReadAtMs"], json!(t0 + 6_000));
    let stored_pdf = snap_phone["records"]
        .as_array()
        .unwrap()
        .iter()
        .find(|record| record["entityKey"] == json!(pdf))
        .unwrap()
        .clone();
    assert_eq!(stored_pdf["payload"]["locator"]["pageOffset"], json!(0.35));
    drop(app);
    let pool = state.pool.clone();
    drop(state);
    pool.close().await;
}

#[test]
fn a_phone_pdf_position_resent_by_the_desktop_keeps_page_and_offsets() {
    let sha = "f".repeat(64);
    let mut desktop = json!({
        "books": [{"id":"desk-pdf","assetFingerprint":sha,"subtype":"pdf"}],
        "bookProgress": []
    });
    let record = V4WireRecord {
        server_seq: 1,
        domain: "books".into(),
        entity_type: "book.progress".into(),
        entity_key: sha.clone(),
        deleted: false,
        hlc: Hlc::new(1_000, 0, PHONE),
        origin_device_id: PHONE.into(),
        payload: json!({
            "locator": {"type":"pdf","entityId":"p","pageIndex":7,"pageOffset":0.35,"characterOffset":120,"totalPages":40,"documentProgression":0.19},
            "progressPercent": 0.19, "lastReadAtMs": 1_000
        }),
        updated_at_ms: 1_000,
    };
    apply_v4_records_to_desktop_books(&mut desktop, &[record]);
    assert_eq!(desktop_row(&desktop, "desk-pdf")["pageIndex"], json!(8));
    let back = export_document_to_v4(DOC_BOOKS, &desktop, DESKTOP, 2_000)
        .into_iter()
        .find(|item| item.entity_type == "book.progress")
        .unwrap();
    let locator = &back.payload["locator"];
    assert_eq!(locator["pageIndex"], json!(7));
    assert_eq!(locator["totalPages"], json!(40));
    assert_eq!(locator["documentProgression"], json!(0.19));
    assert_eq!(back.payload["lastReadAtMs"], json!(1_000));
    assert_eq!(locator["pageOffset"], json!(0.35));
    assert_eq!(locator["characterOffset"], json!(120));
}
