use std::sync::Arc;
use std::time::Instant;

use axum::body::Body;
use axum::http::header::{ACCEPT_ENCODING, CONTENT_ENCODING, ETAG, IF_NONE_MATCH};
use axum::http::{Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use axum::Extension;
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use tower::ServiceExt;

use crate::syncd::app::build_router_for_tests;
use crate::syncd::config::SyncdConfig;
use crate::syncd::db;
use crate::syncd::discovery::{
    SyncdClientDiscoveryContractProvider, SyncdClientDiscoveryGuidanceProvider,
    SyncdDiscoveryDescriptorProvider, SyncdDiscoveryProviderManager,
};
use crate::syncd::lifecycle::{ShutdownCoordinator, ShutdownReason, ShutdownRequest};
use crate::syncd::middleware::{
    CLIENT_PROTOCOL_HEADER, CLIENT_VERSION_HEADER, FRAGMENT_IDENTITY_FEATURE, SYNC_FEATURES_HEADER,
};
use crate::syncd::models::{AppState, SharedAppState};
use crate::syncd::v4::{
    build_v4_router, V4LiveEvent, V4LiveEventKind, V4Runtime, V4_LIVE_CHANNEL_CAPACITY,
};
use crate::syncd::v4::hlc::{
    canonical_chapter_key, canonical_work_key, key_identity, normalize_portable_url, Hlc,
    KeyIdentity,
};
use crate::syncd::v4::merge::{merge_record, StoredRecordState};
use tokio::sync::{broadcast, Mutex, RwLock};

async fn build_v4_test_env() -> (TempDir, SharedAppState, axum::Router, String, String) {
    let temp = TempDir::new().unwrap();
    let mut config = SyncdConfig::from_env();
    config.data_dir = temp.path().to_path_buf();
    config.db_path = temp.path().join("syncd.sqlite");

    let pool = db::connect(&config).await.unwrap();
    db::upsert_server_identity(&pool, &config, "v4-test-fingerprint")
        .await
        .unwrap();

    let advertised =
        crate::syncd::config::SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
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
        pool: pool.clone(),
        change_sender,
        pairing_status_sender,
        mutation_gate: Arc::new(Mutex::new(())),
        tls_cert_sha256: "v4-test-fingerprint".to_string(),
        device_presence: Default::default(),
    });

    let token_a = db::issue_local_authority_token(&pool, &config, "android-a", "profile-alpha")
        .await
        .unwrap()
        .access_token;
    let token_b = db::issue_local_authority_token(&pool, &config, "desktop-b", "profile-beta")
        .await
        .unwrap()
        .access_token;

    let router = build_router_for_tests(state.clone());
    (temp, state, router, token_a, token_b)
}

/// A request from a current client. `v4_request_from_older_client` sends no feature header.
async fn v4_request(
    app: &axum::Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    let builder = Request::builder().header(SYNC_FEATURES_HEADER, FRAGMENT_IDENTITY_FEATURE);
    send_v4_request(app, builder, method, uri, token, body).await
}

async fn v4_request_from_older_client(
    app: &axum::Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    send_v4_request(app, Request::builder(), method, uri, token, body).await
}

async fn send_v4_request(
    app: &axum::Router,
    builder: axum::http::request::Builder,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    let mut builder = builder
        .method(method)
        .uri(uri)
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token}"));
    let body = match body {
        Some(v) => {
            builder = builder.header("content-type", "application/json");
            Body::from(v.to_string())
        }
        None => Body::empty(),
    };
    let resp = app
        .clone()
        .oneshot(builder.body(body).unwrap())
        .await
        .unwrap();
    let status = resp.status();
    let headers = resp.headers().clone();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let json_val = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, headers, json_val)
}

#[tokio::test]
async fn comic_extension_records_schedule_projection_and_reject_stale_local_values() {
    let (_temp, state, _router, _token, _) = build_v4_test_env().await;
    let repo = super::db::V4IncomingItem {
        client_mutation_id: None,
        domain: "extensions".to_string(),
        entity_type: "extension.repo".to_string(),
        entity_key: "comic:https://example.org/repo/".to_string(),
        deleted: false,
        hlc: Hlc::new(5_000, 0, "phone"),
        payload: json!({
            "kind":"comic",
            "baseUrl":"https://example.org/repo/",
            "indexUrl":"https://example.org/repo/index.pb",
            "name":"Example"
        }),
    };
    let preference = super::db::V4IncomingItem {
        client_mutation_id: None,
        domain: "preferences".to_string(),
        entity_type: "extension.pref".to_string(),
        entity_key: "comic:42:tryCover_en".to_string(),
        deleted: false,
        hlc: Hlc::new(5_001, 0, "phone"),
        payload: json!({"valueType":"BOOLEAN","value":true}),
    };
    let summary = super::db::apply_v4_batch(
        &state.pool,
        "profile-alpha",
        "phone",
        vec![repo, preference],
        true,
    )
    .await
    .unwrap();
    assert!(summary.rejected.is_empty());

    let (applied, target): (i64, i64) = sqlx::query_as(
        "SELECT applied_seq, target_seq FROM v4_comic_extensions_projection WHERE profile_id = ?",
    )
    .bind("profile-alpha")
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert_eq!(applied, 0);
    assert_eq!(target, summary.server_seq);

    let records = super::db::load_changed_comic_extensions(
        &state.pool,
        "profile-alpha",
        0,
        summary.server_seq,
    )
        .await
        .unwrap();
    assert_eq!(records.len(), 2);
    assert_eq!(records[1].payload["valueType"], "BOOLEAN");

    let stale = super::db::V4IncomingItem {
        client_mutation_id: None,
        domain: "preferences".to_string(),
        entity_type: "extension.pref".to_string(),
        entity_key: "comic:42:tryCover_en".to_string(),
        deleted: false,
        hlc: Hlc::new(4_000, 0, "desktop"),
        payload: json!({"valueType":"BOOLEAN","value":false}),
    };
    let stale_summary = super::db::apply_v4_batch(
        &state.pool,
        "profile-alpha",
        "epigraph-desktop",
        vec![stale],
        true,
    )
    .await
    .unwrap();
    assert_eq!(stale_summary.noop_count, 1);
    let current: (String,) = sqlx::query_as(
        "SELECT payload_json FROM v4_records WHERE profile_id = ? AND entity_key = ?",
    )
    .bind("profile-alpha")
    .bind("comic:42:tryCover_en")
    .fetch_one(&state.pool)
    .await
    .unwrap();
    let current: Value = serde_json::from_str(&current.0).unwrap();
    assert_eq!(current, json!({"valueType":"BOOLEAN","value":true}));
}

#[test]
fn portable_url_normalization_strips_host_and_style_list_query() {
    let with_style =
        normalize_portable_url("https://toonily.com/webtoon/perfect-half/chapter-66/?style=list");
    let without_style = normalize_portable_url("/webtoon/perfect-half/chapter-66/");
    let alt_mirror = normalize_portable_url(
        "https://toonily.net/webtoon/perfect-half//chapter-66?utm_source=app&style=paged",
    );
    assert_eq!(with_style, "/webtoon/perfect-half/chapter-66");
    assert_eq!(with_style, without_style);
    assert_eq!(with_style, alt_mirror);

    // Significant query params remain sorted and intact.
    let significant = normalize_portable_url("https://example.org/read?b=2&style=list&a=1");
    assert_eq!(significant, "/read?a=1&b=2");

    let wk = canonical_work_key("12345", "https://toonily.com/webtoon/perfect-half/");
    let ck = canonical_chapter_key(
        &wk,
        "https://toonily.com/webtoon/perfect-half/ch-1/?style=list",
    );
    assert_eq!(wk, "12345:/webtoon/perfect-half");
    assert_eq!(ck, "12345:/webtoon/perfect-half|/webtoon/perfect-half/ch-1");
}

/// The phone's `V4PortableUrlCompatibilityTest` holds the same vectors. A change here needs one there.
#[test]
fn a_fragment_is_the_key_only_when_nothing_else_identifies_the_address() {
    for (raw, expected) in [
        ("#/titles/100151", "/#/titles/100151"),
        ("/#/viewer/1009", "/#/viewer/1009"),
        ("https://mangaplus.shueisha.co.jp/#/titles/100151", "/#/titles/100151"),
        ("https://mirror.example#/titles/1", "/#/titles/1"),
        ("  #/titles/1  ", "/#/titles/1"),
        ("#/a|b", "/#/a%7Cb"),
        ("#/ação/1 2", "/#/ação/1 2"),
        ("#/open?u=https://a.example/b#c", "/#/open?u=https://a.example/b#c"),
        ("/#", "/"),
        ("/", "/"),
        ("/manga/one#top", "/manga/one"),
        ("/?id=5#top", "/?id=5"),
    ] {
        assert_eq!(normalize_portable_url(raw), expected, "{raw}");
    }
}

#[test]
fn key_identity_tells_collapsed_and_fragment_keys_apart() {
    use KeyIdentity::{Collapsed, Fragment, Path};
    for (domain, entity_type, key, expected) in [
        ("comics", "comic.work", "344:/", Collapsed),
        ("comics", "comic.history", "344:/", Collapsed),
        ("comics", "comic.tracking", "344:/|2", Collapsed),
        ("comics", "comic.category_assignment", "344:/|reading", Collapsed),
        ("comics", "comic.chapter", "344:/|/", Collapsed),
        ("comics", "comic.chapter", "344:/manga/a|/", Collapsed),
        ("novels", "novel.bookmark", "plugin:/novel/a|/|0", Collapsed),
        ("comics", "comic.work", "344:/#/titles/1", Fragment),
        ("comics", "comic.chapter", "344:/#/titles/1|/#/viewer/9", Fragment),
        ("comics", "comic.chapter", "344:/manga/a|/#/viewer/9", Fragment),
        ("novels", "novel.work", "plugin:/#/n/1", Fragment),
        ("comics", "comic.work", "344:/manga/a", Path),
        ("comics", "comic.chapter", "344:/manga/a|/manga/a/1", Path),
        // A folder is named by the reader, and other domains hold no comic address.
        ("comics", "comic.category", "a:/", Path),
        ("comics", "comic.category_assignment", "344:/manga/a|/", Path),
        ("extensions", "extension.repo", "comic:https://example.org/", Path),
    ] {
        assert_eq!(key_identity(domain, entity_type, key), expected, "{entity_type} {key}");
    }
}

fn comic_item(entity_type: &str, key: &str, ts: i64, payload: Value) -> Value {
    json!({
        "domain": "comics", "entityType": entity_type, "entityKey": key,
        "deleted": payload.is_null(), "hlc": {"tsMs": ts, "counter": 0, "deviceId": "android-a"},
        "payload": payload,
    })
}

#[tokio::test]
async fn an_older_phone_never_reads_keys_it_cannot_recompute_but_keeps_its_cursor_moving() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let items = json!({"items": [
        comic_item("comic.work", "344:/#/titles/1", 10, json!({"sourceId": "344", "url": "#/titles/1"})),
        comic_item("comic.work", "100:/alpha", 11, json!({"sourceId": "100", "url": "/alpha"})),
        comic_item("comic.chapter", "344:/#/titles/1|/#/viewer/9", 12, json!({"url": "#/viewer/9"})),
    ]});
    let (status, headers, summary) =
        v4_request(&app, Method::POST, "/v4/deltas", &token, Some(items)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[SYNC_FEATURES_HEADER], FRAGMENT_IDENTITY_FEATURE);
    assert_eq!(summary["acceptedCount"], 3);

    for (uri, field) in [("/v4/snapshot", "records"), ("/v4/changes?sinceSeq=0", "changes")] {
        let (_, current_headers, current) = v4_request(&app, Method::GET, uri, &token, None).await;
        let (_, older_headers, older) =
            v4_request_from_older_client(&app, Method::GET, uri, &token, None).await;
        assert_eq!(current[field].as_array().unwrap().len(), 3, "{uri}");
        assert_eq!(entity_keys(older[field].as_array().unwrap()), ["100:/alpha"], "{uri}");
        assert_eq!(older["serverSeq"], current["serverSeq"], "{uri}");
        if field == "records" {
            // After the phone updates, its old ETag must not answer 304 and hide the works.
            assert_ne!(older_headers[ETAG], current_headers[ETAG]);
        }
    }
}

#[tokio::test]
async fn a_key_shared_by_a_whole_source_is_never_written() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let work = json!({"sourceId": "344", "url": "#/titles/1"});
    v4_request(&app, Method::POST, "/v4/deltas", &token, Some(json!({"items": [
        comic_item("comic.work", "344:/#/titles/1", 10, work.clone()),
    ]})))
    .await;

    let mut malformed = comic_item("comic.work", "", 20, work.clone());
    malformed["clientMutationId"] = json!("bad");
    for uri in ["/v4/deltas", "/v4/sync/bulk"] {
        let items = json!({"items": [
            comic_item("comic.work", "344:/", 20, Value::Null),
            comic_item("comic.chapter", "344:/|/", 20, work.clone()),
            malformed.clone(),
        ]});
        let (status, _, summary) =
            v4_request_from_older_client(&app, Method::POST, uri, &token, Some(items)).await;
        assert_eq!(status, StatusCode::OK, "{uri}");
        assert_eq!(summary["acceptedCount"], 0, "{uri}");
        assert_eq!(summary["noopCount"], 2, "{uri}");
        assert_eq!(summary["rejected"][0]["index"], 2, "{uri}: the client's own index");
    }

    let (_, _, snapshot) = v4_request(&app, Method::GET, "/v4/snapshot", &token, None).await;
    assert_eq!(entity_keys(snapshot["records"].as_array().unwrap()), ["344:/#/titles/1"]);
    assert_eq!(snapshot["records"][0]["deleted"], false);
}

#[tokio::test]
async fn an_older_phone_removing_a_work_leaves_its_reading_state() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let work = json!({"sourceId": "100", "url": "/alpha"});
    v4_request(&app, Method::POST, "/v4/deltas", &token, Some(json!({"items": [
        comic_item("comic.work", "100:/alpha", 10, work),
        comic_item("comic.chapter", "100:/alpha|/alpha/1", 10, json!({"url": "/alpha/1", "isRead": true})),
    ]})))
    .await;
    let removal = json!({"items": [
        comic_item("comic.chapter", "100:/alpha|/alpha/1", 20, Value::Null),
        comic_item("comic.work", "100:/alpha", 21, Value::Null),
    ]});
    v4_request_from_older_client(&app, Method::POST, "/v4/deltas", &token, Some(removal)).await;

    let (_, _, snapshot) = v4_request(&app, Method::GET, "/v4/snapshot", &token, None).await;
    let state = |entity_type: &str| {
        snapshot["records"]
            .as_array()
            .unwrap()
            .iter()
            .find(|record| record["entityType"] == entity_type)
            .unwrap()
            .clone()
    };
    assert_eq!(state("comic.work")["deleted"], true);
    assert_eq!(state("comic.chapter")["deleted"], false);
    assert_eq!(state("comic.chapter")["payload"]["isRead"], true);
}

#[tokio::test]
async fn the_migration_drops_only_collapsed_rows_and_announces_no_removal() {
    let (_temp, state, _app, _token, _) = build_v4_test_env().await;
    let rows = [
        ("comics", "comic.work", "344:/"),
        ("comics", "comic.history", "344:/"),
        ("comics", "comic.category_assignment", "344:/|reading"),
        ("comics", "comic.chapter", "344:/|/"),
        ("comics", "comic.chapter", "100:/alpha|/"),
        ("novels", "novel.bookmark", "plugin:/novel|/|0"),
        ("comics", "comic.work", "100:/alpha"),
        ("comics", "comic.chapter", "100:/alpha|/alpha/1"),
        ("comics", "comic.category", "a:/"),
        ("comics", "comic.category_assignment", "100:/alpha|/"),
        ("extensions", "extension.repo", "comic:https://example.org/"),
    ];
    for (index, (domain, entity_type, key)) in rows.into_iter().enumerate() {
        for table in ["v4_records", "v4_change_log"] {
            let updated = if table == "v4_records" { "updated_at_ms" } else { "created_at_ms" };
            sqlx::query(&format!(
                "INSERT INTO {table} (profile_id, domain, entity_type, entity_key, payload_json,
                    hlc_ts_ms, hlc_counter, hlc_device_id, origin_device_id, server_seq, {updated})
                 VALUES ('profile-alpha', ?, ?, ?, '{{}}', 1, 0, 'phone', 'phone', ?, 1)"
            ))
            .bind(domain)
            .bind(entity_type)
            .bind(key)
            .bind(index as i64 + 1)
            .execute(&state.pool)
            .await
            .unwrap();
        }
    }
    sqlx::raw_sql(include_str!(
        "../../../migrations-syncd/0037_v4_drop_collapsed_fragment_keys.sql"
    ))
    .execute(&state.pool)
    .await
    .unwrap();

    for table in ["v4_records", "v4_change_log"] {
        let left: Vec<(String, String, String, i64)> = sqlx::query_as(&format!(
            "SELECT domain, entity_type, entity_key, deleted FROM {table} ORDER BY server_seq"
        ))
        .fetch_all(&state.pool)
        .await
        .unwrap();
        // The SQL and the Rust rule must agree on what a collapsed key is.
        let expected: Vec<_> = rows
            .into_iter()
            .filter(|(domain, entity_type, key)| {
                key_identity(domain, entity_type, key) != KeyIdentity::Collapsed
            })
            .map(|(domain, entity_type, key)| {
                (domain.to_owned(), entity_type.to_owned(), key.to_owned(), 0)
            })
            .collect();
        assert_eq!(expected.len(), 5);
        assert_eq!(left, expected, "{table}");
    }
}

#[test]
fn offline_chapter_merge_unites_progress_and_respects_explicit_unread_reset() {
    let base = StoredRecordState {
        domain: "comics".into(),
        entity_type: "comic.chapter".into(),
        entity_key: "src:/work|/work/ch-1".into(),
        payload: json!({
            "isRead": false,
            "lastPageRead": 12,
            "isBookmarked": true,
            "bookmarkHlc": { "tsMs": 2000, "counter": 0, "deviceId": "pc" },
            "readAtMs": 1500
        }),
        deleted: false,
        hlc: Hlc::new(2000, 0, "pc"),
        origin_device_id: "pc".into(),
    };

    // Phone read further offline with a slightly earlier clock and unbookmarked default.
    let phone_offline = StoredRecordState {
        domain: "comics".into(),
        entity_type: "comic.chapter".into(),
        entity_key: "src:/work|/work/ch-1".into(),
        payload: json!({
            "isRead": true,
            "lastPageRead": 24,
            "isBookmarked": false,
            "bookmarkHlc": { "tsMs": 1000, "counter": 0, "deviceId": "phone" },
            "readAtMs": 1900
        }),
        deleted: false,
        hlc: Hlc::new(1900, 0, "phone"),
        origin_device_id: "phone".into(),
    };

    let merged = merge_record(Some(&base), phone_offline);
    assert!(merged.changed);
    // Preserves BOTH phone's completed read AND PC's newer bookmark!
    assert_eq!(merged.state.payload["isRead"], json!(true));
    assert_eq!(merged.state.payload["lastPageRead"], json!(24));
    assert_eq!(merged.state.payload["isBookmarked"], json!(true));

    // Now user explicitly marks chapter unread & resets page to 0 with a newer HLC.
    let explicit_unread = StoredRecordState {
        domain: "comics".into(),
        entity_type: "comic.chapter".into(),
        entity_key: "src:/work|/work/ch-1".into(),
        payload: json!({
            "isRead": false,
            "lastPageRead": 0,
            "explicitResetHlc": { "tsMs": 3000, "counter": 0, "deviceId": "phone" }
        }),
        deleted: false,
        hlc: Hlc::new(3000, 0, "phone"),
        origin_device_id: "phone".into(),
    };
    let after_reset = merge_record(Some(&merged.state), explicit_unread);
    assert!(after_reset.changed);
    assert_eq!(after_reset.state.payload["isRead"], json!(false));
    assert_eq!(after_reset.state.payload["lastPageRead"], json!(0));
    // Bookmark still survives unless explicitly cleared!
    assert_eq!(after_reset.state.payload["isBookmarked"], json!(true));
}

#[test]
fn progress_updates_preserve_the_independent_bookmark_clock() {
    let chapter = |time, device: &str, payload| StoredRecordState {
        domain: "comics".into(),
        entity_type: "comic.chapter".into(),
        entity_key: "src:/work|/work/ch-1".into(),
        payload,
        deleted: false,
        hlc: Hlc::new(time, 0, device),
        origin_device_id: device.into(),
    };
    let bookmarked = chapter(100, "pc", json!({"isBookmarked": true}));
    let progress = chapter(300, "pc", json!({"lastPageRead": 9}));
    let unbookmark = chapter(200, "phone", json!({"isBookmarked": false}));

    let after_progress = merge_record(Some(&bookmarked), progress.clone());
    let after_unbookmark = merge_record(Some(&after_progress.state), unbookmark.clone());
    assert_eq!(after_unbookmark.state.payload["isBookmarked"], json!(false));
    assert_eq!(after_unbookmark.state.payload["lastPageRead"], json!(9));

    let reversed = merge_record(Some(&bookmarked), unbookmark);
    let reversed = merge_record(Some(&reversed.state), progress);
    assert_eq!(after_unbookmark.state.payload, reversed.state.payload);
}

#[test]
fn unrelated_clock_updates_do_not_hide_earlier_field_edits() {
    let item = |stamp, payload| StoredRecordState {
        domain: "comics".to_owned(),
        entity_type: "comic.work".to_owned(),
        entity_key: "123:/work".to_owned(),
        payload,
        deleted: false,
        hlc: Hlc::new(stamp, 0, "phone"),
        origin_device_id: "phone".to_owned(),
    };
    let original = item(1, json!({"favorite": true, "author": "A"}));
    let later_title = item(3, json!({"title": "New title"}));
    let earlier_change = item(2, json!({"favorite": false, "author": null}));
    let left = merge_record(Some(&original), later_title.clone()).state;
    let left = merge_record(Some(&left), earlier_change.clone()).state;
    let right = merge_record(Some(&original), earlier_change).state;
    let right = merge_record(Some(&right), later_title).state;
    assert_eq!(left.payload, right.payload);
    assert_eq!(left.payload["favorite"], false);
    assert!(left.payload["author"].is_null());
}

#[test]
fn delayed_chapter_reset_keeps_only_progress_written_after_the_reset() {
    let item = |stamp, payload| StoredRecordState {
        domain: "comics".to_owned(),
        entity_type: "comic.chapter".to_owned(),
        entity_key: "123:/work|/chapter".to_owned(),
        payload,
        deleted: false,
        hlc: Hlc::new(stamp, 0, "phone"),
        origin_device_id: "phone".to_owned(),
    };
    let before = item(1, json!({"isRead": true, "lastPageRead": 18}));
    let after = item(3, json!({"lastPageRead": 2}));
    let bookmark = item(4, json!({"isBookmarked": true}));
    let reset = item(
        2,
        json!({
            "isRead": false,
            "lastPageRead": 0,
            "explicitResetHlc": {"tsMs": 2, "counter": 0, "deviceId": "phone"}
        }),
    );
    let merged = merge_record(Some(&before), after.clone()).state;
    let merged = merge_record(Some(&merged), bookmark.clone()).state;
    let merged = merge_record(Some(&merged), reset.clone()).state;
    let ordered = merge_record(Some(&before), reset).state;
    let ordered = merge_record(Some(&ordered), after).state;
    let ordered = merge_record(Some(&ordered), bookmark).state;
    assert_eq!(merged.payload, ordered.payload);
    assert_eq!(merged.payload["isRead"], false);
    assert_eq!(merged.payload["lastPageRead"], 2);
    assert_eq!(merged.payload["isBookmarked"], true);
}

fn book_position(stamp: i64, device: &str, read_at: i64, percent: f64) -> StoredRecordState {
    StoredRecordState {
        domain: "books".to_owned(),
        entity_type: "book.progress".to_owned(),
        entity_key: "a".repeat(64),
        payload: json!({"progressPercent": percent, "lastReadAtMs": read_at, "locator": {"type": "epub", "progression": percent}}),
        deleted: false,
        hlc: Hlc::new(stamp, 0, device),
        origin_device_id: device.to_owned(),
    }
}

#[test]
fn going_back_in_a_book_on_one_device_keeps_the_furthest_position() {
    let phone_far = book_position(100, "phone", 100, 0.6);
    let pc_back = book_position(200, "pc", 200, 0.2);
    let (forward, backward) = merge_both_orders(&phone_far, &pc_back);
    assert_eq!(forward, backward);
    assert_eq!(forward.payload["progressPercent"], json!(0.6));
    assert_eq!(forward.origin_device_id, "phone");
    // The book was read later on the other device, which still orders the recent list.
    assert_eq!(forward.payload["lastReadAtMs"], json!(200));
    assert_eq!(forward.hlc, pc_back.hlc);
}

#[test]
fn the_furthest_book_position_wins_in_any_order_whatever_its_dates() {
    let mut undated = book_position(200, "legacy", 0, 0.8);
    undated
        .payload
        .as_object_mut()
        .unwrap()
        .remove("lastReadAtMs");
    let records = [
        book_position(300, "pc", 500, 0.2),
        undated,
        book_position(100, "phone", 300, 0.7),
    ];
    for [a, b, c] in [
        [0, 1, 2],
        [0, 2, 1],
        [1, 0, 2],
        [1, 2, 0],
        [2, 0, 1],
        [2, 1, 0],
    ] {
        let ab = merge_record(Some(&records[a]), records[b].clone()).state;
        let merged = merge_record(Some(&ab), records[c].clone()).state;
        assert_eq!(merged.payload["progressPercent"], json!(0.8));
        assert_eq!(merged.payload["lastReadAtMs"], json!(500));
        assert_eq!(merged.origin_device_id, "legacy");
        assert_eq!(merged.hlc, records[0].hlc);
    }
}

#[test]
fn marking_a_book_unread_takes_the_position_back_and_reading_moves_it_on_again() {
    let read = book_position(200, "phone", 200, 0.9);
    let mut unread = book_position(300, "pc", 300, 0.0);
    unread.payload["explicitResetHlc"] = json!({"tsMs": 299, "counter": 0, "deviceId": "pc"});
    let (forward, backward) = merge_both_orders(&read, &unread);
    assert_eq!(forward, backward);
    assert_eq!(forward.payload["progressPercent"], json!(0.0));

    let later = book_position(400, "phone", 400, 0.5);
    let merged = merge_record(Some(&forward), later).state;
    assert_eq!(merged.payload["progressPercent"], json!(0.5));
    let back = book_position(500, "pc", 500, 0.1);
    let merged = merge_record(Some(&merged), back).state;
    assert_eq!(merged.payload["progressPercent"], json!(0.5));
    // A copy of the reading from before the reset, sent again, still loses to it.
    let merged = merge_record(Some(&merged), read).state;
    assert_eq!(merged.payload["progressPercent"], json!(0.5));
}

/// `None` leaves `lastReadAtMs` out of the payload, as an undated legacy export does.
fn book_position_read_at(
    stamp: i64,
    device: &str,
    read_at: Option<i64>,
    percent: f64,
) -> StoredRecordState {
    let mut record = book_position(stamp, device, read_at.unwrap_or(0), percent);
    if read_at.is_none() {
        record
            .payload
            .as_object_mut()
            .unwrap()
            .remove("lastReadAtMs");
    }
    record
}

fn merge_both_orders(
    left: &StoredRecordState,
    right: &StoredRecordState,
) -> (StoredRecordState, StoredRecordState) {
    (
        merge_record(Some(left), right.clone()).state,
        merge_record(Some(right), left.clone()).state,
    )
}

/// Two positions equally far into the book leave only the HLC order to decide, and it must
/// decide the same way whichever position the server stored first.
#[test]
fn equally_far_book_positions_converge_on_the_later_clock_in_both_orders() {
    let at = |mut record: StoredRecordState, href: &str| {
        record.payload["locator"]["href"] = json!(href);
        record
    };
    for (first_hlc, second_hlc) in [
        (Hlc::new(100, 0, "zeta"), Hlc::new(200, 0, "alpha")),
        (Hlc::new(300, 0, "beta"), Hlc::new(300, 1, "alpha")),
        (Hlc::new(300, 0, "alpha"), Hlc::new(300, 0, "beta")),
    ] {
        let mut older = at(
            book_position_read_at(1, &first_hlc.device_id, Some(900), 0.4),
            "older",
        );
        older.hlc = first_hlc;
        let mut newer = at(
            book_position_read_at(1, &second_hlc.device_id, None, 0.4),
            "newer",
        );
        newer.hlc = second_hlc;
        let (forward, backward) = merge_both_orders(&older, &newer);
        assert_eq!(forward, backward);
        assert_eq!(forward.payload["locator"]["href"], "newer");
        assert_eq!(forward.payload["lastReadAtMs"], json!(900));
        assert_eq!(forward.hlc, newer.hlc);
    }
}

/// Stores two positions through the real `/v4/deltas` ingress, in the given order, and
/// returns what Core kept: payload, HLC and origin device.
async fn ingest_book_positions_in_order(
    items: &[(&str, Value)],
) -> (Value, i64, i64, String, String) {
    let (_temp, state, app, token_a, _) = build_v4_test_env().await;
    let token_c =
        db::issue_local_authority_token(&state.pool, &state.config, "desktop-c", "profile-alpha")
            .await
            .unwrap()
            .access_token;
    for (device, item) in items {
        let token = if *device == "android-a" {
            &token_a
        } else {
            &token_c
        };
        let (status, _, body) = v4_request(
            &app,
            Method::POST,
            "/v4/deltas",
            token,
            Some(json!({"items": [item]})),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
    }
    let (payload, ts_ms, counter, hlc_device, origin): (String, i64, i64, String, String) =
        sqlx::query_as(
            "SELECT payload_json, hlc_ts_ms, hlc_counter, hlc_device_id, origin_device_id
             FROM v4_records WHERE profile_id = 'profile-alpha' AND entity_type = 'book.progress'",
        )
        .fetch_one(&state.pool)
        .await
        .unwrap();
    (
        serde_json::from_str(&payload).unwrap(),
        ts_ms,
        counter,
        hlc_device,
        origin,
    )
}

/// A client cannot carry its own `__v4BookPositionHlc` into Core: the ingress drops it, so a
/// position that claims a far-future position clock is ranked by its transport HLC against one
/// equally far into the book, and the stored result is the same in both arrival orders.
#[tokio::test]
async fn a_client_book_position_clock_is_dropped_at_ingress_and_ties_converge() {
    let key = "b".repeat(64);
    for read_at in [Some(500), None] {
        let mut forged_payload =
            json!({"progressPercent": 0.4, "locator": {"type": "epub", "href": "forged"}});
        let mut honest_payload =
            json!({"progressPercent": 0.4, "locator": {"type": "epub", "href": "honest"}});
        if let Some(read_at) = read_at {
            forged_payload["lastReadAtMs"] = json!(read_at);
            honest_payload["lastReadAtMs"] = json!(read_at);
        }
        forged_payload["__v4BookPositionHlc"] =
            json!({"tsMs": 4_000_000_000_000_i64, "counter": 9, "deviceId": "zzzz"});
        let forged = json!({
            "domain": "books", "entityType": "book.progress", "entityKey": key,
            "hlc": {"tsMs": 100, "counter": 0, "deviceId": "desktop-c"},
            "payload": forged_payload,
        });
        let honest = json!({
            "domain": "books", "entityType": "book.progress", "entityKey": key,
            "hlc": {"tsMs": 200, "counter": 0, "deviceId": "android-a"},
            "payload": honest_payload.clone(),
        });

        let forward = ingest_book_positions_in_order(&[
            ("desktop-c", forged.clone()),
            ("android-a", honest.clone()),
        ])
        .await;
        let backward =
            ingest_book_positions_in_order(&[("android-a", honest), ("desktop-c", forged)]).await;
        assert_eq!(forward, backward, "{read_at:?}");

        let (payload, ts_ms, counter, hlc_device, origin) = forward;
        assert!(payload.get("__v4BookPositionHlc").is_none(), "{payload}");
        assert_eq!(payload, honest_payload, "{read_at:?}");
        assert_eq!((ts_ms, counter, hlc_device.as_str()), (200, 0, "android-a"));
        assert_eq!(origin, "android-a");
    }
}

/// The forged field is dropped even when it arrives alone on a new key, so it never reaches
/// a later merge as an internal clock.
#[tokio::test]
async fn a_client_book_position_clock_is_not_stored_on_first_write() {
    let key = "c".repeat(64);
    let forged = json!({
        "domain": "books", "entityType": "book.progress", "entityKey": key,
        "hlc": {"tsMs": 100, "counter": 0, "deviceId": "desktop-c"},
        "payload": {
            "progressPercent": 0.9, "lastReadAtMs": 500,
            "locator": {"type": "epub", "progression": 0.9},
            "__v4BookPositionHlc": {"tsMs": 4_000_000_000_000_i64, "counter": 9, "deviceId": "zzzz"}
        },
    });
    let (payload, ts_ms, _, _, _) = ingest_book_positions_in_order(&[("desktop-c", forged)]).await;
    assert!(payload.get("__v4BookPositionHlc").is_none(), "{payload}");
    assert_eq!(payload["progressPercent"], json!(0.9));
    assert_eq!(ts_ms, 100);
}

#[tokio::test]
async fn final_non_comic_chunk_releases_the_accumulated_comic_restore() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token,
        Some(json!({"finalBatch":false,"items":[{
            "domain":"comics","entityType":"comic.work","entityKey":"123:/work",
            "hlc":{"tsMs":1,"deviceId":"phone"},"payload":{"title":"Example"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let scheduled = || async {
        sqlx::query_scalar::<_, i64>(
            "SELECT next_attempt_ms FROM v4_comics_projection WHERE profile_id = 'profile-alpha'",
        )
        .fetch_one(&state.pool)
        .await
        .unwrap()
    };
    assert!(scheduled().await > db::now_ms());
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token,
        Some(json!({"finalBatch":true,"items":[{
            "domain":"novels","entityType":"novel.work","entityKey":"plugin:/novel",
            "hlc":{"tsMs":1,"deviceId":"phone"},"payload":{"title":"Novel"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(scheduled().await <= db::now_ms());
}

#[tokio::test]
async fn a_first_upload_is_restored_part_by_part_while_it_arrives() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let work = super::hlc::canonical_work_key("100", "https://s/alpha");
    let chapter = super::hlc::canonical_chapter_key(&work, "https://s/alpha/1");
    let item = |kind: &str, key: &str, payload: Value| {
        json!({"domain":"comics","entityType":kind,"entityKey":key,
               "hlc":{"tsMs":1,"deviceId":"phone"},"payload":payload})
    };
    let send = |items: Value| {
        v4_request(&app, Method::POST, "/v4/sync/bulk", &token, Some(json!({"finalBatch":false,"items":items})))
    };
    let mut shelf = super::suwayomi::EarlyShelf::default();
    let plan = super::suwayomi::plan_early_shelf(&state.pool, "profile-alpha", &mut shelf).await.unwrap();
    assert!(plan.is_none(), "nothing was uploaded yet");
    let (status, _, _) = send(json!([
        item("comic.work", &work, json!({"sourceId":"100","url":"https://s/alpha","title":"Alpha"})),
        item("comic.category", "reading", json!({"name":"Reading","order":1})),
        item("comic.category_assignment", &format!("{work}|reading"), json!({"workKey":work,"categoryKey":"reading"})),
    ]))
    .await;
    assert_eq!(status, StatusCode::OK);

    let plan = super::suwayomi::plan_early_shelf(&state.pool, "profile-alpha", &mut shelf)
        .await
        .unwrap()
        .expect("the works are here");
    assert_eq!(plan.works.len(), 1);
    assert_eq!(plan.works[0].title, "Alpha");
    assert_eq!(plan.works[0].category_orders, [0]);
    assert!(plan.works[0].chapters.is_empty());

    // The next part brings a chapter, and the work again with a new title.
    let mut renamed = item("comic.work", &work, json!({"sourceId":"100","url":"https://s/alpha","title":"Alpha II"}));
    renamed["hlc"]["tsMs"] = json!(2);
    let (status, _, _) = send(json!([
        renamed,
        item("comic.chapter", &chapter, json!({"workKey":work,"url":"https://s/alpha/1","name":"1"})),
    ]))
    .await;
    assert_eq!(status, StatusCode::OK);
    let plan = super::suwayomi::plan_early_shelf(&state.pool, "profile-alpha", &mut shelf)
        .await
        .unwrap()
        .expect("still the first upload");
    assert_eq!(plan.works.len(), 1);
    assert_eq!(plan.works[0].title, "Alpha II");
    assert_eq!(plan.works[0].category_orders, [0], "what an earlier part brought still counts");
    assert_eq!(plan.works[0].chapters.len(), 1);

    sqlx::query("UPDATE v4_comics_projection SET applied_seq = target_seq WHERE profile_id = 'profile-alpha'")
        .execute(&state.pool)
        .await
        .unwrap();
    let plan = super::suwayomi::plan_early_shelf(&state.pool, "profile-alpha", &mut shelf).await.unwrap();
    assert!(plan.is_none(), "the library already reached Suwayomi");
}

#[tokio::test]
async fn an_opened_work_stops_waiting_when_another_opens_or_the_library_is_complete() {
    use super::suwayomi::bring_work_first;
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let profile = "profile-alpha";
    let work = |url: &str| ("100".to_owned(), url.to_owned());
    let patience = std::time::Duration::from_secs(20);
    let wait = |url: &str| bring_work_first(&state.pool, profile, work(url), patience);
    assert!(!wait("/a").await.unwrap(), "nothing is arriving");

    let (status, _, _) = v4_request(&app, Method::POST, "/v4/sync/bulk", &token, Some(json!({"finalBatch":false,"items":[
        {"domain":"comics","entityType":"comic.work","entityKey":super::hlc::canonical_work_key("100", "/a"),
         "hlc":{"tsMs":1,"deviceId":"phone"},"payload":{"sourceId":"100","url":"/a","title":"A"}}]})))
    .await;
    assert_eq!(status, StatusCode::OK);
    let brief = std::time::Duration::from_millis(50);
    assert!(!bring_work_first(&state.pool, profile, work("/a"), brief).await.unwrap(), "it never came");

    let with_chapters = super::suwayomi::landed_for_tests("100", "/b");
    let (first, second, _) = tokio::join!(wait("/a"), wait("/b"), async {
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        super::suwayomi::note_landed_for_tests(profile, &with_chapters);
    });
    assert!(!first.unwrap(), "another page was opened since");
    assert!(second.unwrap(), "its chapters are in place");
}

#[tokio::test]
async fn a_first_upload_read_during_a_restore_ends_up_complete() {
    use super::suwayomi::{load_first_upload, read_during, wake_early_shelf, ArrivedComics};
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let send = |ts: i64, titles: &[(&str, &str)], last: bool| {
        let items = titles
            .iter()
            .map(|(url, title)| {
                json!({"domain":"comics","entityType":"comic.work",
                       "entityKey":super::hlc::canonical_work_key("100", url),
                       "hlc":{"tsMs":ts,"deviceId":"phone"},
                       "payload":{"sourceId":"100","url":url,"title":title}})
            })
            .collect::<Vec<_>>();
        let (app, token) = (app.clone(), token.clone());
        async move {
            let body = json!({"finalBatch":last,"items":items});
            let (status, _, reply) = v4_request(&app, Method::POST, "/v4/sync/bulk", &token, Some(body)).await;
            assert_eq!(status, StatusCode::OK);
            reply["serverSeq"].as_i64().unwrap()
        }
    };
    let titles = |records: &[super::db::V4WireRecord]| {
        records.iter().map(|record| record.payload["title"].as_str().unwrap().to_owned()).collect::<Vec<_>>()
    };
    let mut arrived = ArrivedComics::default();
    let restore = async {
        send(1, &[("/a", "A"), ("/b", "B")], false).await;
        wake_early_shelf("profile-alpha");
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        // Written again while the restore still runs: only the new version may be left.
        send(2, &[("/a", "A2"), ("/c", "C")], false).await;
        wake_early_shelf("profile-alpha");
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    };
    read_during(restore, &state.pool, "profile-alpha", &mut arrived).await;
    let target = send(3, &[("/d", "D")], true).await;

    let records = load_first_upload(&state.pool, "profile-alpha", arrived, target).await.unwrap();
    assert_eq!(titles(&records), ["B", "A2", "C", "D"]);
    let whole = load_first_upload(&state.pool, "profile-alpha", ArrivedComics::default(), target).await.unwrap();
    assert_eq!(titles(&whole), titles(&records));
}

#[tokio::test]
async fn an_interleaved_comic_write_does_not_get_lost_after_a_partial_bulk_projection() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let send = |method, uri, body| v4_request(&app, method, uri, &token, body);
    let (status, _, initial) = send(
        Method::POST,
        "/v4/sync/bulk",
        Some(json!({"finalBatch":true,"items":[{
            "domain":"comics","entityType":"comic.work","entityKey":"1:/initial",
            "hlc":{"tsMs":1,"deviceId":"phone"},"payload":{"title":"Initial"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let applied_seq = initial["serverSeq"].as_i64().unwrap();
    sqlx::query("UPDATE v4_comics_projection SET applied_seq = target_seq WHERE profile_id = 'profile-alpha'")
        .execute(&state.pool)
        .await
        .unwrap();

    let (status, _, first_chunk) = send(
        Method::POST,
        "/v4/sync/bulk",
        Some(json!({"finalBatch":false,"items":[{
            "domain":"comics","entityType":"comic.work","entityKey":"2:/bulk-first",
            "hlc":{"tsMs":2,"deviceId":"phone"},"payload":{"title":"Bulk first"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(first_chunk["serverSeq"].as_i64().unwrap() > applied_seq);
    let delayed_until = sqlx::query_scalar::<_, i64>(
        "SELECT next_attempt_ms FROM v4_comics_projection WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert!(delayed_until > db::now_ms());

    let (status, _, interleaved) = send(
        Method::POST,
        "/v4/deltas",
        Some(json!({"items":[{
            "domain":"comics","entityType":"comic.work","entityKey":"3:/interleaved",
            "hlc":{"tsMs":3,"deviceId":"desktop"},"payload":{"title":"Interleaved"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let interleaved_seq = interleaved["serverSeq"].as_i64().unwrap();
    let ready_at = sqlx::query_scalar::<_, i64>(
        "SELECT next_attempt_ms FROM v4_comics_projection WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert!(ready_at <= db::now_ms());

    // Model the projection worker finishing the currently visible prefix before the last chunk.
    sqlx::query(
        "UPDATE v4_comics_projection SET applied_seq = ? WHERE profile_id = 'profile-alpha'",
    )
    .bind(interleaved_seq)
    .execute(&state.pool)
    .await
    .unwrap();

    let (status, _, final_chunk) = send(
        Method::POST,
        "/v4/sync/bulk",
        Some(json!({"finalBatch":true,"items":[{
            "domain":"comics","entityType":"comic.work","entityKey":"4:/bulk-final",
            "hlc":{"tsMs":4,"deviceId":"phone"},"payload":{"title":"Bulk final"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let final_seq = final_chunk["serverSeq"].as_i64().unwrap();
    let final_target = sqlx::query_scalar::<_, i64>(
        "SELECT target_seq FROM v4_comics_projection WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert_eq!(final_target, final_seq);
    let final_due = sqlx::query_scalar::<_, i64>(
        "SELECT next_attempt_ms FROM v4_comics_projection WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert!(final_due <= db::now_ms());

    let pending = crate::syncd::v4::db::load_changed_comics(
        &state.pool,
        "profile-alpha",
        interleaved_seq,
        final_target,
    )
    .await
    .unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].entity_key, "4:/bulk-final");

    let (status, _, snapshot) = send(Method::GET, "/v4/snapshot?domain=comics", None).await;
    assert_eq!(status, StatusCode::OK);
    let keys = snapshot["records"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|record| record["entityKey"].as_str())
        .collect::<std::collections::HashSet<_>>();
    assert!(keys.contains("1:/initial"));
    assert!(keys.contains("2:/bulk-first"));
    assert!(keys.contains("3:/interleaved"));
    assert!(keys.contains("4:/bulk-final"));
    assert!(applied_seq < final_target);
}

#[tokio::test]
async fn conditional_bulk_refuses_to_seed_over_an_intervening_commit() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let item = json!({
        "domain": "comics", "entityType": "comic.work", "entityKey": "123:/work",
        "hlc": {"tsMs":1,"counter":0,"deviceId":"phone"}, "payload":{"title":"Example"}
    });
    let (created, _, receipt) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token,
        Some(json!({"expectedServerSeq":0,"items":[item.clone()]})),
    )
    .await;
    assert_eq!(created, StatusCode::OK);
    assert_eq!(receipt["acceptedCount"], 1);
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token,
        Some(json!({"expectedServerSeq":0,"items":[item]})),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn v4_bulk_sync_snapshot_etag_304_pagination_and_profile_isolation() {
    let (_temp, _state, app, token_alpha, token_beta) = build_v4_test_env().await;

    // 1. Capabilities check
    let (status, _, caps) =
        v4_request(&app, Method::GET, "/v4/capabilities", &token_alpha, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(caps["protocolVersion"], json!(4));
    assert_eq!(caps["profileId"], json!("profile-alpha"));

    // 2. Bulk sync with 2 valid items + 1 invalid item (must NEVER drop valid items!)
    let now = db::now_ms();
    let (status, _, summary) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token_alpha,
        Some(json!({
            "items": [
                {
                    "clientMutationId": "mut-1",
                    "domain": "comics",
                    "entityType": "comic.work",
                    "entityKey": "123:/manga/one",
                    "deleted": false,
                    "hlc": { "tsMs": now, "counter": 0, "deviceId": "android-a" },
                    "payload": { "title": "Manga One", "favorite": true }
                },
                {
                    "clientMutationId": "mut-bad",
                    "domain": "invalid-domain",
                    "entityType": "comic.work",
                    "entityKey": "bad",
                    "deleted": false,
                    "hlc": { "tsMs": now, "counter": 1, "deviceId": "android-a" },
                    "payload": {}
                },
                {
                    "clientMutationId": "mut-2",
                    "domain": "novels",
                    "entityType": "novel.chapter",
                    "entityKey": "p1:/novel/a|/novel/a/ch-1",
                    "deleted": false,
                    "hlc": { "tsMs": now, "counter": 2, "deviceId": "android-a" },
                    "payload": { "isRead": true, "progressPercent": 100.0 }
                }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(summary["acceptedCount"], json!(2));
    assert_eq!(summary["rejected"].as_array().unwrap().len(), 1);
    assert_eq!(summary["rejected"][0]["code"], json!("INVALID_DOMAIN"));

    // 3. Re-sending the exact same clientMutationId is deduplicated idempotently.
    let (status, _, dup) = v4_request(
        &app,
        Method::POST,
        "/v4/deltas",
        &token_alpha,
        Some(json!({
            "items": [
                {
                    "clientMutationId": "mut-1",
                    "domain": "comics",
                    "entityType": "comic.work",
                    "entityKey": "123:/manga/one",
                    "deleted": false,
                    "hlc": { "tsMs": now, "counter": 0, "deviceId": "android-a" },
                    "payload": { "title": "Manga One", "favorite": true }
                }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(dup["deduplicatedCount"], json!(1));
    assert_eq!(dup["acceptedCount"], json!(0));

    // 4. Snapshot returns ETag, and conditional GET returns 304 Not Modified.
    let (status, headers, snap) =
        v4_request(&app, Method::GET, "/v4/snapshot", &token_alpha, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(snap["recordCount"], json!(2));
    let etag = headers.get(ETAG).unwrap().to_str().unwrap().to_string();

    let req_304 = Request::builder()
        .method(Method::GET)
        .uri("/v4/snapshot")
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token_alpha}"))
        .header(SYNC_FEATURES_HEADER, FRAGMENT_IDENTITY_FEATURE)
        .header(IF_NONE_MATCH, etag)
        .body(Body::empty())
        .unwrap();
    let resp_304 = app.clone().oneshot(req_304).await.unwrap();
    assert_eq!(resp_304.status(), StatusCode::NOT_MODIFIED);

    // 5. Multi-profile isolation: profile-beta sees 0 records from profile-alpha!
    let (status, _, beta_snap) =
        v4_request(&app, Method::GET, "/v4/snapshot", &token_beta, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(beta_snap["profileId"], json!("profile-beta"));
    assert_eq!(beta_snap["recordCount"], json!(0));

    // 6. Paginated /v4/changes respects limit=1 and sets hasMore=true.
    let (status, _, page1) = v4_request(
        &app,
        Method::GET,
        "/v4/changes?sinceSeq=0&limit=1",
        &token_alpha,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page1["changes"].as_array().unwrap().len(), 1);
    assert_eq!(page1["hasMore"], json!(true));
    let next_seq = page1["nextSeq"].as_i64().unwrap();

    let (status, _, page2) = v4_request(
        &app,
        Method::GET,
        &format!("/v4/changes?sinceSeq={next_seq}&limit=10"),
        &token_alpha,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page2["changes"].as_array().unwrap().len(), 1);
    assert_eq!(page2["hasMore"], json!(false));
}

#[tokio::test]
async fn v4_projects_only_the_domains_granted_to_the_device() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let items = json!({"items":[
        {"domain":"comics","entityType":"comic.work","entityKey":"123:/a",
          "hlc":{"tsMs":1000,"deviceId":"android-a"},"payload":{"title":"Private comic"}},
        {"domain":"novels","entityType":"novel.work","entityKey":"plugin:/b",
          "hlc":{"tsMs":1000,"deviceId":"android-a"},"payload":{"title":"Granted novel"}}
    ]});
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token,
        Some(items.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    sqlx::query("DELETE FROM paired_device_scopes WHERE token_id = ? AND scope_id != ?")
        .bind("local-authority-android-a-profile-alpha")
        .bind("novels:profile:profile-alpha")
        .execute(&state.pool)
        .await
        .unwrap();

    let (status, _, snapshot) = v4_request(&app, Method::GET, "/v4/snapshot", &token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(snapshot["recordCount"], json!(1));
    assert_eq!(snapshot["records"][0]["entityType"], json!("novel.work"));
    let (status, _, _) = v4_request(
        &app,
        Method::GET,
        "/v4/snapshot?domain=comics",
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let (status, _, changes) = v4_request(
        &app,
        Method::GET,
        "/v4/changes?sinceSeq=0&limit=1",
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(changes["changes"], json!([]));
    assert_eq!(changes["nextSeq"], json!(1));
    assert_eq!(changes["hasMore"], json!(true));
    let (status, _, _) = v4_request(&app, Method::POST, "/v4/deltas", &token, Some(items)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let malformed = json!({"items":[{
        "domain":"novels", "entityType":"comic.work", "entityKey":"123:/a",
        "hlc":{"tsMs":2000,"deviceId":"android-a"}, "payload":{"title":"Invalid domain"}
    }]});
    let (status, _, response) =
        v4_request(&app, Method::POST, "/v4/deltas", &token, Some(malformed)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(response["rejected"][0]["code"], "INVALID_ENTITY_TYPE");
    assert_eq!(response["serverSeq"], snapshot["serverSeq"]);
}

async fn seed_snapshot_items(app: &axum::Router, token: &str, items: Vec<Value>) {
    let (status, _, _) = v4_request(
        app,
        Method::POST,
        "/v4/sync/bulk",
        token,
        Some(json!({ "items": items })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

fn snapshot_comic_item(key: &str, ts_ms: i64) -> Value {
    json!({"domain":"comics","entityType":"comic.work","entityKey":key,
        "hlc":{"tsMs":ts_ms,"deviceId":"android-a"},"payload":{"title":key}})
}

/// Follows `nextAfterSeq` until `hasMore` is false. Returns every record and the page count.
async fn collect_snapshot_pages(
    app: &axum::Router,
    token: &str,
    query: &str,
    limit: usize,
) -> (Vec<Value>, usize) {
    let mut after_seq = 0;
    let mut records = Vec::new();
    let mut pages = 0;
    loop {
        pages += 1;
        assert!(pages <= 1_000, "snapshot paging never reached hasMore:false");
        let uri = format!("/v4/snapshot?{query}&limit={limit}&afterSeq={after_seq}");
        let (status, _, page) = v4_request(app, Method::GET, &uri, token, None).await;
        assert_eq!(status, StatusCode::OK);
        records.extend(page["records"].as_array().unwrap().iter().cloned());
        after_seq = page["nextAfterSeq"].as_i64().unwrap();
        if !page["hasMore"].as_bool().unwrap() {
            return (records, pages);
        }
    }
}

fn entity_keys(records: &[Value]) -> Vec<String> {
    let mut keys: Vec<String> = records
        .iter()
        .map(|record| record["entityKey"].as_str().unwrap().to_string())
        .collect();
    keys.sort();
    keys
}

#[tokio::test]
async fn v4_snapshot_pages_return_every_record_exactly_once() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let keys: Vec<String> = (0..7).map(|i| format!("{}:/c{i}", 100 + i)).collect();
    seed_snapshot_items(
        &app,
        &token,
        keys.iter().map(|key| snapshot_comic_item(key, 1000)).collect(),
    )
    .await;

    let (records, pages) =
        collect_snapshot_pages(&app, &token, "includeTombstones=true", 3).await;
    assert_eq!(pages, 3, "7 records at 3 per page take three pages");
    let mut expected = keys.clone();
    expected.sort();
    assert_eq!(entity_keys(&records), expected);

    // A zero limit is clamped up to one row, and the page says more follow.
    let (status, _, page) =
        v4_request(&app, Method::GET, "/v4/snapshot?limit=0", &token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page["recordCount"], json!(1));
    assert_eq!(page["hasMore"], json!(true));

    // No limit still returns the whole profile in one response.
    let (status, _, full) = v4_request(&app, Method::GET, "/v4/snapshot", &token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(full["recordCount"], json!(7));
    assert_eq!(full["hasMore"], json!(false));
}

#[tokio::test]
async fn v4_snapshot_pages_keep_the_domain_and_tombstone_filters() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    seed_snapshot_items(
        &app,
        &token,
        vec![
            snapshot_comic_item("200:/a", 1000),
            snapshot_comic_item("200:/b", 1000),
            json!({"domain":"novels","entityType":"novel.work","entityKey":"plugin:/n",
                "hlc":{"tsMs":1000,"deviceId":"android-a"},"payload":{"title":"Novel"}}),
        ],
    )
    .await;
    seed_snapshot_items(
        &app,
        &token,
        vec![json!({"domain":"comics","entityType":"comic.work","entityKey":"200:/b",
            "deleted":true,"hlc":{"tsMs":2000,"deviceId":"android-a"},"payload":{}})],
    )
    .await;

    let (records, pages) =
        collect_snapshot_pages(&app, &token, "domain=comics&includeTombstones=true", 1).await;
    assert_eq!(pages, 2);
    assert_eq!(entity_keys(&records), vec!["200:/a", "200:/b"]);
    assert!(records.iter().all(|record| record["domain"] == json!("comics")));
    assert_eq!(
        records.iter().filter(|record| record["deleted"] == json!(true)).count(),
        1
    );

    let (records, pages) =
        collect_snapshot_pages(&app, &token, "domain=comics&includeTombstones=false", 1).await;
    assert_eq!(pages, 1);
    assert_eq!(entity_keys(&records), vec!["200:/a"]);
}

#[tokio::test]
async fn v4_snapshot_pages_reach_the_end_for_a_grant_restricted_session() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    seed_snapshot_items(
        &app,
        &token,
        vec![
            snapshot_comic_item("300:/a", 1000),
            snapshot_comic_item("300:/b", 1000),
            json!({"domain":"novels","entityType":"novel.work","entityKey":"plugin:/n1",
                "hlc":{"tsMs":1000,"deviceId":"android-a"},"payload":{"title":"One"}}),
            json!({"domain":"novels","entityType":"novel.work","entityKey":"plugin:/n2",
                "hlc":{"tsMs":1000,"deviceId":"android-a"},"payload":{"title":"Two"}}),
        ],
    )
    .await;
    sqlx::query("DELETE FROM paired_device_scopes WHERE token_id = ? AND scope_id != ?")
        .bind("local-authority-android-a-profile-alpha")
        .bind("novels:profile:profile-alpha")
        .execute(&state.pool)
        .await
        .unwrap();

    // One row per page: the two comics pages come back empty after grant filtering, yet paging
    // must still advance through them instead of stalling.
    let (records, pages) =
        collect_snapshot_pages(&app, &token, "includeTombstones=true", 1).await;
    assert_eq!(pages, 4);
    assert_eq!(entity_keys(&records), vec!["plugin:/n1", "plugin:/n2"]);
}

#[tokio::test]
async fn v4_snapshot_first_page_honors_if_none_match_and_later_pages_do_not() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    seed_snapshot_items(
        &app,
        &token,
        vec![
            snapshot_comic_item("400:/a", 1000),
            snapshot_comic_item("400:/b", 1000),
            snapshot_comic_item("400:/c", 1000),
        ],
    )
    .await;

    let (status, headers, first) =
        v4_request(&app, Method::GET, "/v4/snapshot?limit=2", &token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(first["hasMore"], json!(true));
    let etag = headers.get(ETAG).unwrap().to_str().unwrap().to_string();

    let conditional = |uri: &str| {
        Request::builder()
            .method(Method::GET)
            .uri(uri)
            .header(CLIENT_VERSION_HEADER, "0.1.0")
            .header(CLIENT_PROTOCOL_HEADER, "4")
            .header("authorization", format!("Bearer {token}"))
            .header(SYNC_FEATURES_HEADER, FRAGMENT_IDENTITY_FEATURE)
            .header(IF_NONE_MATCH, etag.clone())
            .body(Body::empty())
            .unwrap()
    };
    let not_modified = app
        .clone()
        .oneshot(conditional("/v4/snapshot?limit=2"))
        .await
        .unwrap();
    assert_eq!(not_modified.status(), StatusCode::NOT_MODIFIED);

    let later_page = app
        .clone()
        .oneshot(conditional("/v4/snapshot?limit=2&afterSeq=2"))
        .await
        .unwrap();
    assert_eq!(later_page.status(), StatusCode::OK);
}

#[tokio::test]
async fn v4_capabilities_advertise_paged_snapshots() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let (status, _, capabilities) =
        v4_request(&app, Method::GET, "/v4/capabilities", &token, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(capabilities["supportsPagedSnapshot"], json!(true));
    assert_eq!(capabilities["maxSnapshotPageItems"], json!(5000));
}

#[tokio::test]
#[cfg(windows)]
async fn tracker_credentials_do_not_cross_profiles_on_either_protocol() {
    let (_temp, state, app, _, _) = build_v4_test_env().await;
    let issue = |profile: &'static str| {
        let state = state.clone();
        async move {
            db::issue_local_authority_token(&state.pool, &state.config, profile, profile)
                .await
                .unwrap()
                .access_token
        }
    };
    let main = issue("main").await;
    let other = issue("default").await;
    let (status, _, _) = v4_request(
        &app,
        Method::PUT,
        "/v4/tracker-credentials/anilist",
        &main,
        Some(json!({"baseRevision":0,"token":"test-only-token"})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _, other_v4) =
        v4_request(&app, Method::GET, "/v4/tracker-credentials", &other, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(other_v4["credentials"].as_array().unwrap().len(), 0);

    for (token, expected_count) in [(main, 1), (other, 0)] {
        let request = Request::get("/v1/tracker-credentials")
            .header(CLIENT_VERSION_HEADER, "0.1.0")
            .header(CLIENT_PROTOCOL_HEADER, "1")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = response.into_body().collect().await.unwrap().to_bytes();
        let parsed: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(
            parsed["credentials"].as_array().unwrap().len(),
            expected_count
        );
    }
}

#[tokio::test]
async fn v4_real_android_comics_bulk_and_reconnect() {
    let Some(path) = std::env::var_os("EPIGRAPH_V4_BATCH_FIXTURE_DIR") else {
        return;
    };
    use std::collections::BTreeSet;
    use std::io::Write;

    let mut batches = std::fs::read_dir(path)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .collect::<Vec<_>>();
    batches.sort();
    assert!(!batches.is_empty());
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let mut expected = BTreeSet::new();
    let mut upload_time = std::time::Duration::ZERO;
    for batch in batches {
        let raw = std::fs::read(batch).unwrap();
        let input: Value = serde_json::from_slice(&raw).unwrap();
        for item in input["items"].as_array().unwrap() {
            expected.insert((
                item["entityType"].as_str().unwrap().to_owned(),
                item["entityKey"].as_str().unwrap().to_owned(),
            ));
        }
        let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gzip.write_all(&raw).unwrap();
        let request = Request::post("/v4/sync/bulk")
            .header(CLIENT_VERSION_HEADER, "0.1.0")
            .header(CLIENT_PROTOCOL_HEADER, "4")
            .header("authorization", format!("Bearer {token}"))
            .header("content-type", "application/json")
            .header(CONTENT_ENCODING, "gzip")
            .body(Body::from(gzip.finish().unwrap()))
            .unwrap();
        let before = Instant::now();
        let response = app.clone().oneshot(request).await.unwrap();
        upload_time += before.elapsed();
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        let summary: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(summary["rejected"].as_array().unwrap().len(), 0);
    }
    assert!(expected.len() >= 30_000);
    let before = Instant::now();
    let (status, _, snapshot) = v4_request(&app, Method::GET, "/v4/snapshot", &token, None).await;
    let snapshot_time = before.elapsed();
    assert_eq!(status, StatusCode::OK);
    let records = snapshot["records"].as_array().unwrap();
    let found = records
        .iter()
        .map(|record| {
            (
                record["entityType"].as_str().unwrap().to_owned(),
                record["entityKey"].as_str().unwrap().to_owned(),
            )
        })
        .collect::<BTreeSet<_>>();
    assert_eq!(found.len(), expected.len());
    assert!(
        found == expected,
        "Snapshot identities differ from the uploaded library"
    );
    if let Some(output) = std::env::var_os("EPIGRAPH_V4_SNAPSHOT_FIXTURE") {
        let file = std::fs::File::create(output).unwrap();
        serde_json::to_writer(std::io::BufWriter::new(file), &snapshot).unwrap();
    }
    let uri = format!("/v4/changes?sinceSeq={}", snapshot["serverSeq"]);
    let mut reconnect = Vec::with_capacity(30);
    for _ in 0..30 {
        let before = Instant::now();
        let (status, _, page) = v4_request(&app, Method::GET, &uri, &token, None).await;
        reconnect.push(before.elapsed());
        assert_eq!(status, StatusCode::OK);
        assert_eq!(page["changes"], json!([]));
        assert_eq!(page["nextSeq"], snapshot["serverSeq"]);
    }
    reconnect.sort();
    eprintln!("Real Android fixture: {} Core records, upload {upload_time:?}, snapshot {snapshot_time:?}, in-process reconnect p95 {:?}", found.len(), reconnect[28]);
}

#[tokio::test]
async fn v4_real_comic_snapshot_restores_into_suwayomi() {
    let (Some(snapshot), Ok(port)) = (
        std::env::var_os("EPIGRAPH_V4_SNAPSHOT_FIXTURE"),
        std::env::var("EPIGRAPH_V4_SUWAYOMI_TEST_PORT").and_then(|port| {
            port.parse::<u16>()
                .map_err(|_| std::env::VarError::NotPresent)
        }),
    ) else {
        return;
    };
    let input = std::fs::File::open(snapshot).unwrap();
    let snapshot: super::db::V4SnapshotResponse =
        serde_json::from_reader(std::io::BufReader::new(input)).unwrap();
    let (_temp, state, _, token, _) = build_v4_test_env().await;
    let session = crate::syncd::middleware::authenticate_token_public(&state, &token)
        .await
        .unwrap();
    state.config.set_suwayomi_proxy_test_upstream(
        &session.profile_id,
        &format!("http://127.0.0.1:{port}/"),
    );
    let counts = |entity_type: &str| {
        snapshot
            .records
            .iter()
            .filter(|record| record.entity_type == entity_type && !record.deleted)
            .count()
    };
    for records in snapshot.records.chunks(20_000) {
        let upload = records
            .iter()
            .map(|record| super::db::V4IncomingItem {
                client_mutation_id: None,
                domain: record.domain.clone(),
                entity_type: record.entity_type.clone(),
                entity_key: record.entity_key.clone(),
                deleted: record.deleted,
                hlc: record.hlc.clone(),
                payload: record.payload.clone(),
            })
            .collect();
        let receipt = super::db::apply_v4_batch(
            &state.pool,
            &session.profile_id,
            &session.device_id,
            upload,
            false,
        )
        .await
        .unwrap();
        assert!(receipt.rejected.is_empty());
    }
    sqlx::query("UPDATE v4_comics_projection SET next_attempt_ms = 0 WHERE profile_id = ?")
        .bind(&session.profile_id)
        .execute(&state.pool)
        .await
        .unwrap();
    let started = Instant::now();
    super::suwayomi::drain_projection_once(&state)
        .await
        .unwrap();
    let restore_time = started.elapsed();
    let (applied, target): (i64, i64) = sqlx::query_as(
        "SELECT applied_seq, target_seq FROM v4_comics_projection WHERE profile_id = ?",
    )
    .bind(&session.profile_id)
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert_eq!(
        applied, target,
        "Projection must confirm the durable cursor"
    );
    let data = crate::syncd::routes::suwayomi_catalog::execute_graphql_document(
        &state,
        &session,
        r#"query EpigraphV4RestoredCounts {
            mangas(condition: { inLibrary: true }, first: 1) { totalCount }
            chapters(first: 1) { totalCount }
            trackRecords(first: 1) { totalCount }
            categories(first: 100) {
              nodes { name mangas { nodes { sourceId url } } }
            }
        }"#,
        json!({}),
        false,
    )
    .await
    .unwrap();
    for (entity, connection) in [
        ("comic.work", "mangas"),
        ("comic.chapter", "chapters"),
        ("comic.tracking", "trackRecords"),
    ] {
        let restored = data[connection]["totalCount"].as_u64().unwrap();
        eprintln!("{entity}: restored {restored}, expected {}", counts(entity));
        assert_eq!(restored, counts(entity) as u64, "Suwayomi {entity} count");
    }
    let categories = snapshot
        .records
        .iter()
        .filter(|record| record.entity_type == "comic.category" && !record.deleted)
        .map(|record| {
            (
                record.payload["name"].as_str().unwrap(),
                record.entity_key.as_str(),
            )
        })
        .collect::<std::collections::HashMap<_, _>>();
    let mut restored_categories = std::collections::HashSet::new();
    let mut restored_assignments = std::collections::HashSet::new();
    for category in data["categories"]["nodes"].as_array().unwrap() {
        let name = category["name"].as_str().unwrap();
        let Some(key) = categories.get(name) else {
            continue;
        };
        restored_categories.insert(*key);
        for work in category["mangas"]["nodes"].as_array().unwrap() {
            let source_id = work["sourceId"]
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| work["sourceId"].to_string());
            let work_key = canonical_work_key(&source_id, work["url"].as_str().unwrap());
            restored_assignments.insert(format!("{work_key}|{key}"));
        }
    }
    assert_eq!(restored_categories.len(), counts("comic.category"));
    let expected_assignments = snapshot
        .records
        .iter()
        .filter(|record| record.entity_type == "comic.category_assignment" && !record.deleted)
        .map(|record| record.entity_key.clone())
        .collect::<std::collections::HashSet<_>>();
    assert_eq!(restored_assignments.len(), expected_assignments.len());
    assert!(
        restored_assignments == expected_assignments,
        "Suwayomi category memberships"
    );
    eprintln!("V4 real comics applied to Suwayomi in {restore_time:?}");
}

#[tokio::test]
async fn v4_bulk_35k_records_commits_fast_and_serves_gzipped_snapshot() {
    let (_temp, state, app, token_alpha, _) = build_v4_test_env().await;

    // Simulate a real large library: 700 comics + 30,600 chapters + 3,700 novel chapters = 35,000 items.
    let now = db::now_ms();
    let mut items = Vec::with_capacity(35_000);
    for w in 0..700 {
        items.push(crate::syncd::v4::db::V4IncomingItem {
            client_mutation_id: None,
            domain: "comics".to_string(),
            entity_type: "comic.work".to_string(),
            entity_key: format!("src1:/manga/work-{w}"),
            deleted: false,
            hlc: Hlc::new(now, w as i64, "android-a"),
            payload: json!({ "title": format!("Comic {w}"), "favorite": true }),
        });
    }
    for c in 0..34_300 {
        let w = c % 700;
        items.push(crate::syncd::v4::db::V4IncomingItem {
            client_mutation_id: None,
            domain: if c < 30_600 { "comics" } else { "novels" }.to_string(),
            entity_type: if c < 30_600 {
                "comic.chapter"
            } else {
                "novel.chapter"
            }
            .to_string(),
            entity_key: format!("src1:/manga/work-{w}|/manga/work-{w}/ch-{c}"),
            deleted: false,
            hlc: Hlc::new(now, (700 + c) as i64, "android-a"),
            payload: json!({ "isRead": true, "lastPageRead": 18, "isBookmarked": false }),
        });
    }

    let started = Instant::now();
    let summary = crate::syncd::v4::db::apply_v4_batch(
        &state.pool,
        "profile-alpha",
        "android-a",
        items,
        false,
    )
    .await
    .unwrap();
    let elapsed = started.elapsed();
    eprintln!("Synthetic V4 bulk commit (35,000 records): {elapsed:?}");

    assert_eq!(summary.accepted_count, 35_000);
    assert!(summary.rejected.is_empty());
    assert!(
        elapsed < std::time::Duration::from_secs(5),
        "35k V4 bulk commit took too long: {elapsed:?}"
    );

    // Fetch snapshot with gzip compression enabled and verify it compresses tightly.
    let req = Request::builder()
        .method(Method::GET)
        .uri("/v4/snapshot")
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token_alpha}"))
        .header(ACCEPT_ENCODING, "gzip")
        .body(Body::empty())
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers()
            .get(CONTENT_ENCODING)
            .and_then(|v| v.to_str().ok()),
        Some("gzip")
    );
    let gz_bytes = resp.into_body().collect().await.unwrap().to_bytes();
    // 35,000 JSON records must compress down to < 2.5 MB over LAN!
    assert!(
        gz_bytes.len() < 2_500_000,
        "Expected compact gzipped 35k snapshot (<2.5 MB), got {} bytes",
        gz_bytes.len()
    );
}

#[tokio::test]
async fn v4_extension_package_lan_cache_roundtrip() {
    let (_temp, _state, app, token_alpha, _) = build_v4_test_env().await;

    let payload_bytes = b"export default { id: 'novel-test', version: '1.2.3' };".to_vec();

    // HEAD before upload -> 404
    let req_head_missing = Request::builder()
        .method(Method::HEAD)
        .uri("/v4/extensions/packages/novel/novel-test/1.2.3")
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token_alpha}"))
        .body(Body::empty())
        .unwrap();
    assert_eq!(
        app.clone()
            .oneshot(req_head_missing)
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );

    // PUT package
    let req_put = Request::builder()
        .method(Method::PUT)
        .uri("/v4/extensions/packages/novel/novel-test/1.2.3")
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token_alpha}"))
        .header("content-type", "application/javascript")
        .body(Body::from(payload_bytes.clone()))
        .unwrap();
    let put_resp = app.clone().oneshot(req_put).await.unwrap();
    assert_eq!(put_resp.status(), StatusCode::OK);

    // GET package returns exact bytes
    let req_get = Request::builder()
        .method(Method::GET)
        .uri("/v4/extensions/packages/novel/novel-test/1.2.3")
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token_alpha}"))
        .body(Body::empty())
        .unwrap();
    let get_resp = app.clone().oneshot(req_get).await.unwrap();
    assert_eq!(get_resp.status(), StatusCode::OK);
    let got_bytes = get_resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(got_bytes.as_ref(), payload_bytes.as_slice());
}

#[tokio::test]
async fn bootstrap_session_creation_rejects_non_loopback_lan_callers() {
    let (_temp, _state, app, _, _) = build_v4_test_env().await;

    // Non-loopback LAN IP must be rejected with 403 Forbidden.
    let lan_req = Request::builder()
        .method(Method::POST)
        .uri("/v1/bootstrap/session")
        .header("content-type", "application/json")
        .extension(axum::extract::ConnectInfo(std::net::SocketAddr::from((
            [192, 168, 1, 55],
            51234,
        ))))
        .body(Body::from(json!({ "profileId": "main" }).to_string()))
        .unwrap();
    let lan_resp = app.clone().oneshot(lan_req).await.unwrap();
    assert_eq!(lan_resp.status(), StatusCode::FORBIDDEN);

    // Loopback succeeds.
    let local_req = Request::builder()
        .method(Method::POST)
        .uri("/v1/bootstrap/session")
        .header("content-type", "application/json")
        .extension(axum::extract::ConnectInfo(std::net::SocketAddr::from((
            [127, 0, 0, 1],
            51234,
        ))))
        .body(Body::from(json!({ "profileId": "main" }).to_string()))
        .unwrap();
    let local_resp = app.clone().oneshot(local_req).await.unwrap();
    assert_eq!(local_resp.status(), StatusCode::OK);
}

#[tokio::test]
async fn marco4_multi_profile_isolation_across_all_v4_endpoints() {
    let (_temp, state, app, _, _) = build_v4_test_env().await;
    let token_main = db::issue_local_authority_token(&state.pool, &state.config, "phone-main", "main")
        .await
        .unwrap()
        .access_token;
    let token_secondary = db::issue_local_authority_token(
        &state.pool,
        &state.config,
        "phone-secondary",
        "secondary",
    )
    .await
    .unwrap()
    .access_token;

    let now = db::now_ms();

    // 1. /v4/sync/bulk on both profiles
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token_main,
        Some(json!({
            "items": [{
                "clientMutationId": "mut-main-1",
                "domain": "books",
                "entityType": "book.work",
                "entityKey": "book-main-1",
                "hlc": { "tsMs": now, "counter": 0, "deviceId": "phone-main" },
                "deleted": false,
                "payload": { "title": "Main Book", "progress": 0.25 }
            }]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token_secondary,
        Some(json!({
            "items": [{
                "clientMutationId": "mut-sec-1",
                "domain": "books",
                "entityType": "book.work",
                "entityKey": "book-sec-1",
                "hlc": { "tsMs": now + 1, "counter": 0, "deviceId": "phone-secondary" },
                "deleted": false,
                "payload": { "title": "Secondary Book", "progress": 0.75 }
            }]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // 2. /v4/deltas on both profiles
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/deltas",
        &token_main,
        Some(json!({
            "items": [{
                "clientMutationId": "mut-main-2",
                "domain": "books",
                "entityType": "book.work",
                "entityKey": "book-main-2",
                "hlc": { "tsMs": now + 2, "counter": 0, "deviceId": "phone-main" },
                "deleted": false,
                "payload": { "title": "Main Delta Book" }
            }]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/deltas",
        &token_secondary,
        Some(json!({
            "items": [{
                "clientMutationId": "mut-sec-2",
                "domain": "books",
                "entityType": "book.work",
                "entityKey": "book-sec-2",
                "hlc": { "tsMs": now + 3, "counter": 0, "deviceId": "phone-secondary" },
                "deleted": false,
                "payload": { "title": "Secondary Delta Book" }
            }]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // 3. /v4/tracker-credentials on both profiles
    let (status, _, _) = v4_request(
        &app,
        Method::PUT,
        "/v4/tracker-credentials/anilist",
        &token_main,
        Some(json!({
            "baseRevision": 0,
            "token": "main-secret-token",
            "username": "main-user"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _, _) = v4_request(
        &app,
        Method::PUT,
        "/v4/tracker-credentials/myanimelist",
        &token_secondary,
        Some(json!({
            "baseRevision": 0,
            "token": "sec-secret-token",
            "username": "sec-user"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // 4. Verify /v4/snapshot isolation
    let (status, _, main_snap) =
        v4_request(&app, Method::GET, "/v4/snapshot", &token_main, None).await;
    assert_eq!(status, StatusCode::OK);
    let main_ids: Vec<&str> = main_snap["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["entityKey"].as_str().unwrap())
        .collect();
    assert!(main_ids.contains(&"book-main-1"));
    assert!(main_ids.contains(&"book-main-2"));
    assert!(!main_ids.iter().any(|id| id.contains("sec")));

    let (status, _, sec_snap) =
        v4_request(&app, Method::GET, "/v4/snapshot", &token_secondary, None).await;
    assert_eq!(status, StatusCode::OK);
    let sec_ids: Vec<&str> = sec_snap["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["entityKey"].as_str().unwrap())
        .collect();
    assert!(sec_ids.contains(&"book-sec-1"));
    assert!(sec_ids.contains(&"book-sec-2"));
    assert!(!sec_ids.iter().any(|id| id.contains("main")));

    // 5. Verify /v4/changes isolation
    let (status, _, main_changes) =
        v4_request(&app, Method::GET, "/v4/changes?sinceSeq=0", &token_main, None).await;
    assert_eq!(status, StatusCode::OK);
    for item in main_changes["changes"].as_array().unwrap() {
        assert!(!item["entityKey"].as_str().unwrap().contains("sec"));
    }

    // 6. Verify /v4/tracker-credentials isolation
    let (status, _, main_creds) =
        v4_request(&app, Method::GET, "/v4/tracker-credentials", &token_main, None).await;
    assert_eq!(status, StatusCode::OK);
    let main_creds_str = main_creds.to_string();
    assert!(main_creds_str.contains("anilist"));
    assert!(!main_creds_str.contains("myanimelist"));
    assert!(!main_creds_str.contains("sec-user"));

    let (status, _, sec_creds) = v4_request(
        &app,
        Method::GET,
        "/v4/tracker-credentials",
        &token_secondary,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let sec_creds_str = sec_creds.to_string();
    assert!(sec_creds_str.contains("myanimelist"));
    assert!(!sec_creds_str.contains("anilist"));
    assert!(!sec_creds_str.contains("main-user"));
}

#[tokio::test]
async fn marco4_extended_offline_divergence_and_merge() {
    let (_temp, state, app, token_phone, _) = build_v4_test_env().await;
    let token_desktop =
        db::issue_local_authority_token(&state.pool, &state.config, "desktop-a", "profile-alpha")
            .await
            .unwrap()
            .access_token;
    let _ = token_desktop.clone();

    let now = db::now_ms();

    // Seed initial library: book-a, book-b (bound), book-c
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token_phone,
        Some(json!({
            "items": [
                {
                    "clientMutationId": "seed-a",
                    "domain": "books",
                    "entityType": "book.work",
                    "entityKey": "book-a",
                    "hlc": { "tsMs": now, "counter": 0, "deviceId": "phone" },
                    "deleted": false,
                    "payload": { "title": "Book A", "chapter": 1 }
                },
                {
                    "clientMutationId": "seed-b",
                    "domain": "books",
                    "entityType": "book.work",
                    "entityKey": "book-b",
                    "hlc": { "tsMs": now, "counter": 1, "deviceId": "phone" },
                    "deleted": false,
                    "payload": { "title": "Book B", "chapter": 3 }
                },
                {
                    "clientMutationId": "seed-c",
                    "domain": "books",
                    "entityType": "book.work",
                    "entityKey": "book-c",
                    "hlc": { "tsMs": now, "counter": 2, "deviceId": "phone" },
                    "deleted": false,
                    "payload": { "title": "Book C", "chapter": 2 }
                }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Phone offline: reads chapters on book-a, adds bookmark on book-a, deletes book-b
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/deltas",
        &token_phone,
        Some(json!({
            "items": [
                {
                    "clientMutationId": "phone-a",
                    "domain": "books",
                    "entityType": "book.work",
                    "entityKey": "book-a",
                    "hlc": { "tsMs": now + 10, "counter": 0, "deviceId": "phone" },
                    "deleted": false,
                    "payload": { "title": "Book A", "chapter": 12 }
                },
                {
                    "clientMutationId": "phone-bm",
                    "domain": "books",
                    "entityType": "book.bookmark",
                    "entityKey": "bookmark-a-1",
                    "hlc": { "tsMs": now + 11, "counter": 0, "deviceId": "phone" },
                    "deleted": false,
                    "payload": { "bookId": "book-a", "page": 42 }
                },
                {
                    "clientMutationId": "phone-del-b",
                    "domain": "books",
                    "entityType": "book.work",
                    "entityKey": "book-b",
                    "hlc": { "tsMs": now + 12, "counter": 0, "deviceId": "phone" },
                    "deleted": true,
                    "payload": null
                }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Desktop concurrently: reads chapters on book-c, edits book-c
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/deltas",
        &token_desktop,
        Some(json!({
            "items": [
                {
                    "clientMutationId": "desktop-c",
                    "domain": "books",
                    "entityType": "book.work",
                    "entityKey": "book-c",
                    "hlc": { "tsMs": now + 15, "counter": 0, "deviceId": "desktop" },
                    "deleted": false,
                    "payload": { "title": "Book C (Edited)", "chapter": 9 }
                }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Both devices fetch /v4/snapshot -> verify convergence, 0 progress loss, 0 duplicates, 0 resurrection
    let (status_p, _, snap_phone) =
        v4_request(&app, Method::GET, "/v4/snapshot", &token_phone, None).await;
    let (status_d, _, snap_desktop) =
        v4_request(&app, Method::GET, "/v4/snapshot", &token_desktop, None).await;
    assert_eq!(status_p, StatusCode::OK);
    assert_eq!(status_d, StatusCode::OK);
    assert_eq!(snap_phone["records"], snap_desktop["records"]);

    let records = snap_phone["records"].as_array().unwrap();
    assert_eq!(records.len(), 4); // book-a, book-b (tombstone), book-c, bookmark-a-1

    let book_a = records.iter().find(|r| r["entityKey"] == "book-a").unwrap();
    assert_eq!(book_a["payload"]["chapter"], 12);
    assert_eq!(book_a["deleted"], false);

    let bookmark = records
        .iter()
        .find(|r| r["entityKey"] == "bookmark-a-1")
        .unwrap();
    assert_eq!(bookmark["payload"]["page"], 42);

    let book_b = records.iter().find(|r| r["entityKey"] == "book-b").unwrap();
    assert_eq!(book_b["deleted"], true);

    let book_c = records.iter().find(|r| r["entityKey"] == "book-c").unwrap();
    assert_eq!(book_c["payload"]["chapter"], 9);
    assert_eq!(book_c["payload"]["title"], "Book C (Edited)");
}

#[tokio::test]
async fn marco4_thirty_consecutive_empty_reconnects_under_500ms_p95() {
    let (_temp, _state, app, token_a, _) = build_v4_test_env().await;

    let now = db::now_ms();
    let (status, _, _) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token_a,
        Some(json!({
            "items": [{
                "clientMutationId": "idle-1",
                "domain": "books",
                "entityType": "book.work",
                "entityKey": "book-1",
                "hlc": { "tsMs": now, "counter": 0, "deviceId": "a" },
                "deleted": false,
                "payload": { "title": "Idle Book" }
            }]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, headers, snap) =
        v4_request(&app, Method::GET, "/v4/snapshot", &token_a, None).await;
    assert_eq!(status, StatusCode::OK);
    let etag = headers.get("etag").unwrap().to_str().unwrap().to_string();
    let current_seq = snap["serverSeq"].as_i64().unwrap();

    let mut latencies_ms = Vec::with_capacity(30);
    for _ in 0..30 {
        let start = std::time::Instant::now();

        let (c_status, _, c_body) = v4_request(
            &app,
            Method::GET,
            &format!("/v4/changes?sinceSeq={current_seq}"),
            &token_a,
            None,
        )
        .await;
        assert_eq!(c_status, StatusCode::OK);
        assert_eq!(c_body["hasMore"], false);
        assert!(c_body["changes"].as_array().unwrap().is_empty());

        let req = Request::builder()
            .method(Method::GET)
            .uri("/v4/snapshot")
            .header(CLIENT_VERSION_HEADER, "0.1.0")
            .header(CLIENT_PROTOCOL_HEADER, "4")
            .header("authorization", format!("Bearer {token_a}"))
            .header(SYNC_FEATURES_HEADER, FRAGMENT_IDENTITY_FEATURE)
            .header("if-none-match", etag.as_str())
            .body(Body::empty())
            .unwrap();
        let s_resp = app.clone().oneshot(req).await.unwrap();
        assert_eq!(s_resp.status(), StatusCode::NOT_MODIFIED);

        latencies_ms.push(start.elapsed().as_secs_f64() * 1000.0);
    }

    latencies_ms.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let p95_idx = ((latencies_ms.len() as f64) * 0.95).ceil() as usize - 1;
    let p95_ms = latencies_ms[p95_idx.min(latencies_ms.len() - 1)];
    eprintln!("marco4_30_empty_reconnects_p95_ms={p95_ms:.3}");
    assert!(
        p95_ms < 500.0,
        "p95 empty reconnect latency {p95_ms:.3}ms exceeded 500ms"
    );
}

// --- Ported lifecycle / security guarantees for the V4 SSE stream, bulk gzip and asset scopes ---

const STREAM_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

/// Builds the V4 router with the shutdown coordinator and live runtime exposed, which
/// `build_v4_test_env` hides. The stream tests need both to drive shutdown and live events.
async fn build_v4_stream_app(
    state: &SharedAppState,
) -> (axum::Router, Arc<V4Runtime>, ShutdownCoordinator) {
    let (shutdown, _rx) = ShutdownCoordinator::channel();
    let runtime = Arc::new(V4Runtime::new());
    let app = build_v4_router(state.clone(), runtime.clone())
        .layer(Extension(shutdown.clone()))
        .with_state(state.clone());
    (app, runtime, shutdown)
}

fn sse_request(uri: &str, token: &str, last_event_id: Option<&str>) -> Request<Body> {
    let mut builder = Request::builder()
        .method(Method::GET)
        .uri(uri)
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token}"))
        .header("accept", "text/event-stream");
    if let Some(id) = last_event_id {
        builder = builder.header("last-event-id", id);
    }
    builder.body(Body::empty()).unwrap()
}

/// Reads SSE frames until `marker` appears; panics if it does not arrive within `STREAM_WAIT`.
async fn read_sse_until(body: &mut Body, marker: &str) -> String {
    tokio::time::timeout(STREAM_WAIT, async {
        let mut seen = String::new();
        while let Some(frame) = body.frame().await {
            let frame = frame.expect("SSE frame");
            if let Some(data) = frame.data_ref() {
                seen.push_str(&String::from_utf8_lossy(data));
                if seen.contains(marker) {
                    return seen;
                }
            }
        }
        panic!("SSE stream ended before `{marker}` was seen; got: {seen}");
    })
    .await
    .unwrap_or_else(|_| panic!("timed out waiting for `{marker}` on the SSE stream"))
}

/// Drains the SSE body and reports whether it ended (server closed the stream) in time.
async fn sse_stream_ends(body: &mut Body) -> bool {
    tokio::time::timeout(STREAM_WAIT, async {
        while let Some(frame) = body.frame().await {
            if frame.is_err() {
                return false;
            }
        }
        true
    })
    .await
    .unwrap_or(false)
}

async fn v4_raw(
    app: &axum::Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Body,
) -> (StatusCode, Vec<u8>) {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token}"))
        .body(body)
        .unwrap();
    let resp = app.clone().oneshot(request).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    (status, bytes.to_vec())
}

fn stream_shutdown_request() -> ShutdownRequest {
    ShutdownRequest {
        run_id: "v4-test-run".to_owned(),
        nonce: "v4-test-nonce".to_owned(),
        server_id: "v4-test-fingerprint".to_owned(),
        expected_pid: std::process::id(),
        reason: ShutdownReason::Manual,
        unless_devices_connected: false,
    }
}

async fn seed_one_comic_change(app: &axum::Router, token: &str) {
    let (status, _, summary) = v4_request(
        app,
        Method::POST,
        "/v4/sync/bulk",
        token,
        Some(json!({"items":[{
            "domain":"comics","entityType":"comic.work","entityKey":"123:/work",
            "hlc":{"tsMs":1000,"deviceId":"android-a"},"payload":{"title":"Seed"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(summary["acceptedCount"], 1);
}

#[tokio::test]
async fn v4_events_stream_ends_when_shutdown_is_requested() {
    let (_temp, state, _, token_a, _) = build_v4_test_env().await;
    let (app, _runtime, shutdown) = build_v4_stream_app(&state).await;
    let resp = app
        .clone()
        .oneshot(sse_request("/v4/events", &token_a, None))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let mut body = resp.into_body();
    read_sse_until(&mut body, "event: hello").await;

    assert!(shutdown.request(stream_shutdown_request()));
    assert!(sse_stream_ends(&mut body).await, "stream stayed open after shutdown");
}

#[tokio::test]
async fn v4_events_lagged_receiver_is_told_to_catch_up() {
    let (_temp, state, _, token_a, _) = build_v4_test_env().await;
    let (app, runtime, _shutdown) = build_v4_stream_app(&state).await;
    let resp = app
        .clone()
        .oneshot(sse_request("/v4/events", &token_a, None))
        .await
        .unwrap();
    let mut body = resp.into_body();

    // Overflow the live channel before the stream is polled, so its receiver lags.
    for seq in 1..=(V4_LIVE_CHANNEL_CAPACITY as i64 + 64) {
        let _ = runtime.live_sender.send(V4LiveEvent {
            profile_id: "profile-alpha".to_owned(),
            origin_device_id: "desktop-b".to_owned(),
            server_seq: seq,
            kind: V4LiveEventKind::BulkCommitted {
                record_count: 0,
                server_seq: seq,
                server_time_ms: 0,
            },
        });
    }
    let seen = read_sse_until(&mut body, "event: catchup_required").await;
    assert!(seen.contains("\"skipped\""), "catchup_required lacks skipped count: {seen}");
}

#[tokio::test]
async fn v4_events_backlog_replays_from_last_event_id_and_skips_own_device_by_default() {
    let (_temp, state, app, token_a, _) = build_v4_test_env().await;
    seed_one_comic_change(&app, &token_a).await;
    let token_c = db::issue_local_authority_token(&state.pool, &state.config, "phone-c", "profile-alpha")
        .await
        .unwrap()
        .access_token;
    let (stream_app, _runtime, _shutdown) = build_v4_stream_app(&state).await;

    // Another device on the same profile replays the missed change from Last-Event-ID.
    let resp = stream_app
        .clone()
        .oneshot(sse_request("/v4/events", &token_c, Some("0")))
        .await
        .unwrap();
    let mut other_body = resp.into_body();
    let replay = read_sse_until(&mut other_body, "event: delta").await;
    assert!(replay.contains("\"entityKey\":\"123:/work\""), "backlog delta: {replay}");

    // The originating device does not get its own change back unless includeOwn=true.
    let resp = stream_app
        .clone()
        .oneshot(sse_request("/v4/events", &token_a, Some("0")))
        .await
        .unwrap();
    let mut own_body = resp.into_body();
    let own = read_sse_until(&mut own_body, "event: clock").await;
    assert!(!own.contains("event: delta"), "own change echoed without includeOwn: {own}");
}

#[tokio::test]
async fn v4_changes_and_events_refuse_a_cursor_ahead_of_the_server() {
    let (_temp, state, app, token_a, _) = build_v4_test_env().await;
    let (status, _, body) =
        v4_request(&app, Method::GET, "/v4/changes?sinceSeq=999", &token_a, None).await;
    assert_eq!(status, StatusCode::GONE);
    assert_eq!(body["error"]["code"], "CURSOR_AHEAD_OF_SERVER");
    assert_eq!(body["error"]["requiredAction"], "snapshot_merge");

    let (stream_app, _runtime, _shutdown) = build_v4_stream_app(&state).await;
    let resp = stream_app
        .clone()
        .oneshot(sse_request("/v4/events?sinceSeq=999", &token_a, None))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::GONE);
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body["error"]["code"], "CURSOR_AHEAD_OF_SERVER");
    assert_eq!(body["error"]["requiredAction"], "snapshot_merge");
}

#[tokio::test]
async fn v4_replay_window_expiry_requires_a_snapshot_merge() {
    let (_temp, state, app, token_a, _) = build_v4_test_env().await;
    seed_one_comic_change(&app, &token_a).await;
    sqlx::query("UPDATE v4_profile_watermarks SET min_replayable_seq = 1 WHERE profile_id = ?")
        .bind("profile-alpha")
        .execute(&state.pool)
        .await
        .unwrap();

    let (status, _, body) =
        v4_request(&app, Method::GET, "/v4/changes?sinceSeq=0", &token_a, None).await;
    assert_eq!(status, StatusCode::GONE);
    assert_eq!(body["error"]["code"], "REPLAY_WINDOW_EXPIRED");
    assert_eq!(body["error"]["requiredAction"], "snapshot_merge");
    assert_eq!(body["error"]["minReplayableServerVersion"], 1);

    let (stream_app, _runtime, _shutdown) = build_v4_stream_app(&state).await;
    let resp = stream_app
        .clone()
        .oneshot(sse_request("/v4/events?sinceSeq=0", &token_a, None))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::GONE);
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body["error"]["code"], "REPLAY_WINDOW_EXPIRED");
}

#[tokio::test]
async fn v4_events_stream_closes_after_token_revocation() {
    let (_temp, state, _, token_a, _) = build_v4_test_env().await;
    let (app, _runtime, _shutdown) = build_v4_stream_app(&state).await;
    let resp = app
        .clone()
        .oneshot(sse_request("/v4/events", &token_a, None))
        .await
        .unwrap();
    let mut body = resp.into_body();
    read_sse_until(&mut body, "event: hello").await;

    db::revoke_token(&state.pool, &db::hash_token(&token_a))
        .await
        .unwrap();
    assert!(sse_stream_ends(&mut body).await, "revoked token kept streaming");
}

#[tokio::test]
async fn v4_events_stream_closes_when_its_scope_is_removed() {
    let (_temp, state, _, token_a, _) = build_v4_test_env().await;
    let (app, _runtime, _shutdown) = build_v4_stream_app(&state).await;
    let resp = app
        .clone()
        .oneshot(sse_request("/v4/events", &token_a, None))
        .await
        .unwrap();
    let mut body = resp.into_body();
    read_sse_until(&mut body, "event: hello").await;

    sqlx::query("DELETE FROM paired_device_scopes WHERE token_id = ? AND scope_id != ?")
        .bind("local-authority-android-a-profile-alpha")
        .bind("novels:profile:profile-alpha")
        .execute(&state.pool)
        .await
        .unwrap();
    assert!(sse_stream_ends(&mut body).await, "stream kept running after scope removal");
}

#[tokio::test]
async fn v4_active_stream_extends_the_device_inactivity_window() {
    let (_temp, state, _, token_a, _) = build_v4_test_env().await;
    let (app, _runtime, _shutdown) = build_v4_stream_app(&state).await;
    let resp = app
        .clone()
        .oneshot(sse_request("/v4/events", &token_a, None))
        .await
        .unwrap();
    // The tick only extends a window in its second half (before window/2 remains), so place the
    // expiry one hour out and reset activity after the request authenticated. Only the stream's
    // clock tick can then move both fields. The tick starts once the body is polled below.
    let early_expiry = db::now_ms() + 60 * 60 * 1000;
    sqlx::query(
        "UPDATE paired_device_tokens SET last_seen_at_ms = 0, inactivity_expires_at_ms = ? WHERE token_id = ?",
    )
    .bind(early_expiry)
    .bind("local-authority-android-a-profile-alpha")
    .execute(&state.pool)
    .await
    .unwrap();
    let mut body = resp.into_body();
    read_sse_until(&mut body, "event: clock").await;

    let (last_seen, expires): (i64, i64) = sqlx::query_as(
        "SELECT last_seen_at_ms, inactivity_expires_at_ms FROM paired_device_tokens WHERE token_id = ?",
    )
    .bind("local-authority-android-a-profile-alpha")
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert!(last_seen > 0, "clock tick did not record device activity");
    assert!(expires > early_expiry, "clock tick did not extend the inactivity window");
}

#[tokio::test]
async fn v4_sync_bulk_rejects_corrupt_gzip_and_accepts_large_inflated_bodies() {
    let (_temp, _state, app, token_a, _) = build_v4_test_env().await;

    let (status, _) = {
        let request = Request::post("/v4/sync/bulk")
            .header(CLIENT_VERSION_HEADER, "0.1.0")
            .header(CLIENT_PROTOCOL_HEADER, "4")
            .header("authorization", format!("Bearer {token_a}"))
            .header("content-type", "application/json")
            .header(CONTENT_ENCODING, "gzip")
            .body(Body::from(b"this is not gzip".to_vec()))
            .unwrap();
        let resp = app.clone().oneshot(request).await.unwrap();
        let status = resp.status();
        (status, resp.into_body().collect().await.unwrap().to_bytes())
    };
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // A valid gzip body whose inflated JSON is over 2 MiB still commits.
    let big_title = "x".repeat(2 * 1024 * 1024 + 1024);
    let raw = json!({"items":[{
        "domain":"comics","entityType":"comic.work","entityKey":"123:/big",
        "hlc":{"tsMs":1,"deviceId":"android-a"},"payload":{"title":big_title}
    }]})
    .to_string();
    let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    std::io::Write::write_all(&mut gzip, raw.as_bytes()).unwrap();
    let request = Request::post("/v4/sync/bulk")
        .header(CLIENT_VERSION_HEADER, "0.1.0")
        .header(CLIENT_PROTOCOL_HEADER, "4")
        .header("authorization", format!("Bearer {token_a}"))
        .header("content-type", "application/json")
        .header(CONTENT_ENCODING, "gzip")
        .body(Body::from(gzip.finish().unwrap()))
        .unwrap();
    let resp = app.clone().oneshot(request).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let summary: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(summary["acceptedCount"], 1);
}

#[tokio::test]
async fn v4_asset_blob_is_only_served_within_the_scope_it_was_stored_in() {
    let (_temp, _state, app, token_a, token_b) = build_v4_test_env().await;
    let bytes = b"epigraph v4 asset scope check".to_vec();
    let sha = format!("{:x}", Sha256::digest(&bytes));
    let books = "books:global";
    let novels = "novels:profile:profile-alpha";

    let (status, _) = v4_raw(
        &app,
        Method::PUT,
        &format!("/v4/assets/{sha}?scopeId={books}"),
        &token_a,
        Body::from(bytes.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (status, served) = v4_raw(
        &app,
        Method::GET,
        &format!("/v4/assets/{sha}?scopeId={books}"),
        &token_a,
        Body::empty(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(served, bytes);

    // Same token, but the blob was never granted to the novels scope.
    let (status, _) = v4_raw(
        &app,
        Method::GET,
        &format!("/v4/assets/{sha}?scopeId={novels}"),
        &token_a,
        Body::empty(),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // A different profile's token is refused for a scope it does not hold.
    let (status, _) = v4_raw(
        &app,
        Method::GET,
        &format!("/v4/assets/{sha}?scopeId={novels}"),
        &token_b,
        Body::empty(),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

async fn open_v4_env_at(data_dir: &std::path::Path) -> (SharedAppState, axum::Router) {
    let mut config = SyncdConfig::from_env();
    config.data_dir = data_dir.to_path_buf();
    config.db_path = data_dir.join("syncd.sqlite");

    let pool = db::connect(&config).await.unwrap();
    db::upsert_server_identity(&pool, &config, "v4-test-fingerprint")
        .await
        .unwrap();

    let advertised =
        crate::syncd::config::SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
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
        tls_cert_sha256: "v4-test-fingerprint".to_string(),
        device_presence: Default::default(),
    });

    let router = build_router_for_tests(state.clone());
    (state, router)
}

#[tokio::test]
async fn v4_mid_sync_core_restart_preserves_cursor_idempotency_and_convergence() {
    let temp = TempDir::new().unwrap();
    let (state_1, app_1) = open_v4_env_at(temp.path()).await;

    let token_phone = db::issue_local_authority_token(
        &state_1.pool,
        &state_1.config,
        "android-phone-a",
        "profile-alpha",
    )
    .await
    .unwrap()
    .access_token;
    let token_desktop = db::issue_local_authority_token(
        &state_1.pool,
        &state_1.config,
        "desktop-pc-b",
        "profile-alpha",
    )
    .await
    .unwrap()
    .access_token;

    let now = db::now_ms();

    // 1. Pre-restart: Phone uploads Batch 1 via /v4/sync/bulk across comics, novels, and books.
    let (status, _, bulk_1) = v4_request(
        &app_1,
        Method::POST,
        "/v4/sync/bulk",
        &token_phone,
        Some(json!({
            "items": [
                {
                    "clientMutationId": "restart-mut-1",
                    "domain": "comics",
                    "entityType": "comic.work",
                    "entityKey": "src1:/manga/alpha",
                    "deleted": false,
                    "hlc": { "tsMs": now, "counter": 0, "deviceId": "android-phone-a" },
                    "payload": { "title": "Alpha Manga", "favorite": true }
                },
                {
                    "clientMutationId": "restart-mut-2",
                    "domain": "novels",
                    "entityType": "novel.work",
                    "entityKey": "p1:/novel/beta",
                    "deleted": false,
                    "hlc": { "tsMs": now, "counter": 1, "deviceId": "android-phone-a" },
                    "payload": { "title": "Beta Novel", "inLibrary": true }
                },
                {
                    "clientMutationId": "restart-mut-3",
                    "domain": "books",
                    "entityType": "book.item",
                    "entityKey": "book:gamma",
                    "deleted": false,
                    "hlc": { "tsMs": now, "counter": 2, "deviceId": "android-phone-a" },
                    "payload": { "title": "Gamma Book", "progressPercent": 15.0 }
                }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(bulk_1["acceptedCount"], json!(3));

    // 2. Pre-restart: Phone uploads Batch 2 (in-flight batch) via /v4/deltas.
    let in_flight_deltas = json!({
        "items": [
            {
                "clientMutationId": "restart-mut-4",
                "domain": "comics",
                "entityType": "comic.chapter",
                "entityKey": "src1:/manga/alpha|/manga/alpha/ch-1",
                "deleted": false,
                "hlc": { "tsMs": now + 10, "counter": 0, "deviceId": "android-phone-a" },
                "payload": { "isRead": true, "lastPageRead": 18 }
            },
            {
                "clientMutationId": "restart-mut-5",
                "domain": "novels",
                "entityType": "novel.chapter",
                "entityKey": "p1:/novel/beta|/novel/beta/ch-1",
                "deleted": false,
                "hlc": { "tsMs": now + 10, "counter": 1, "deviceId": "android-phone-a" },
                "payload": { "isRead": true, "progressPercent": 100.0 }
            }
        ]
    });
    let (status, _, deltas_1) = v4_request(
        &app_1,
        Method::POST,
        "/v4/deltas",
        &token_phone,
        Some(in_flight_deltas.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(deltas_1["acceptedCount"], json!(2));

    // Desktop pulls only the first 3 changes before Core restarts, persisting its cursor.
    let (status, _, pre_changes) = v4_request(
        &app_1,
        Method::GET,
        "/v4/changes?sinceSeq=0&limit=3",
        &token_desktop,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let pre_list = pre_changes["changes"].as_array().unwrap();
    assert_eq!(pre_list.len(), 3);
    assert_eq!(pre_changes["hasMore"], json!(true));
    let persisted_cursor = pre_changes["nextSeq"].as_i64().unwrap();
    assert!(persisted_cursor >= 3);

    // 3. Simulate Core restart: drop router + AppState/V4Runtime and close SQLite pool.
    drop(app_1);
    let pool_1 = state_1.pool.clone();
    drop(state_1);
    pool_1.close().await;

    // Reconstruct fresh SQLite pool, V4Runtime, and Axum router on the exact same syncd.sqlite.
    let (_state_2, app_2) = open_v4_env_at(temp.path()).await;

    // 4. Post-restart: Phone replays the in-flight /v4/deltas batch with the same clientMutationId.
    let (status, _, replay_resp) = v4_request(
        &app_2,
        Method::POST,
        "/v4/deltas",
        &token_phone,
        Some(in_flight_deltas),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(replay_resp["acceptedCount"], json!(0));
    assert_eq!(replay_resp["deduplicatedCount"], json!(2));

    // Phone also uploads a post-restart /v4/sync/bulk batch (new book + updated comic).
    let (status, _, bulk_2) = v4_request(
        &app_2,
        Method::POST,
        "/v4/sync/bulk",
        &token_phone,
        Some(json!({
            "items": [
                {
                    "clientMutationId": "restart-mut-6",
                    "domain": "books",
                    "entityType": "book.item",
                    "entityKey": "book:delta",
                    "deleted": false,
                    "hlc": { "tsMs": now + 20, "counter": 0, "deviceId": "android-phone-a" },
                    "payload": { "title": "Delta Book", "progressPercent": 42.0 }
                }
            ]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(bulk_2["acceptedCount"], json!(1));

    // 5. Desktop resumes /v4/changes from its persisted_cursor.
    let (status, _, post_changes) = v4_request(
        &app_2,
        Method::GET,
        &format!("/v4/changes?sinceSeq={persisted_cursor}&limit=20"),
        &token_desktop,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let post_list = post_changes["changes"].as_array().unwrap();
    // Exactly 3 remaining changes: mut-4, mut-5, mut-6 (no duplicates from replay).
    assert_eq!(post_list.len(), 3);
    assert_eq!(post_changes["hasMore"], json!(false));

    // Verify monotonic serverSeq across the restart boundary.
    let mut prev_seq = persisted_cursor;
    for ch in post_list {
        let seq = ch["serverSeq"].as_i64().unwrap();
        assert!(seq > prev_seq, "serverSeq must be strictly monotonic");
        assert_eq!(ch["deleted"], json!(false), "no phantom tombstones");
        prev_seq = seq;
    }

    // 6. Exact convergence across both devices via /v4/snapshot.
    let (status, _, snap_phone) =
        v4_request(&app_2, Method::GET, "/v4/snapshot", &token_phone, None).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _, snap_desktop) =
        v4_request(&app_2, Method::GET, "/v4/snapshot", &token_desktop, None).await;
    assert_eq!(status, StatusCode::OK);

    assert_eq!(snap_phone["recordCount"], json!(6));
    assert_eq!(snap_desktop["recordCount"], json!(6));
    assert_eq!(snap_phone["records"], snap_desktop["records"]);
}

async fn store_unprojected_phone_category(app: &axum::Router, token: &str) {
    let (status, _, _) = v4_request(
        app,
        Method::POST,
        "/v4/sync/bulk",
        token,
        Some(json!({"finalBatch":true,"items":[{
            "domain":"comics","entityType":"comic.category","entityKey":"from-phone",
            "hlc":{"tsMs":1,"deviceId":"phone"},"payload":{"name":"From phone","order":1}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

async fn stored_categories(state: &SharedAppState) -> Vec<(String, i64)> {
    sqlx::query_as(
        "SELECT entity_key, deleted FROM v4_records
         WHERE profile_id = 'profile-alpha' AND entity_type = 'comic.category'",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap()
}

/// Live category names of the work Alpha, read through the category records Core stores.
async fn live_alpha_category_names(state: &SharedAppState) -> Vec<String> {
    let work_key = super::hlc::canonical_work_key("100", "https://s/alpha");
    let assignments: Vec<(String,)> = sqlx::query_as(
        "SELECT payload_json FROM v4_records
         WHERE profile_id = 'profile-alpha' AND entity_type = 'comic.category_assignment'
           AND deleted = 0 AND entity_key LIKE ?",
    )
    .bind(format!("{work_key}|%"))
    .fetch_all(&state.pool)
    .await
    .unwrap();
    let mut names = Vec::new();
    for (payload,) in assignments {
        let assignment: Value = serde_json::from_str(&payload).unwrap();
        let (category,): (String,) = sqlx::query_as(
            "SELECT payload_json FROM v4_records
             WHERE profile_id = 'profile-alpha' AND entity_type = 'comic.category'
               AND deleted = 0 AND entity_key = ?",
        )
        .bind(assignment["categoryKey"].as_str().unwrap())
        .fetch_one(&state.pool)
        .await
        .unwrap();
        let category: Value = serde_json::from_str(&category).unwrap();
        names.push(category["name"].as_str().unwrap().to_owned());
    }
    names.sort();
    names
}

fn catalog_capture_owed(runtime: &V4Runtime) -> bool {
    runtime
        .comic_baseline
        .lock()
        .unwrap()
        .catalog_pending("profile-alpha")
}

/// Core holds Alpha in Reading, then the desktop moves it to Dahora in Suwayomi while a phone
/// category is still on its way there. Returns the runtime and the upstream-free state.
async fn desktop_move_during_phone_projection(
    state: &SharedAppState,
    app: &axum::Router,
    token: &str,
) -> V4Runtime {
    state
        .config
        .set_suwayomi_proxy_test_upstream("profile-alpha", &fake_suwayomi_library().await);
    settle_projection(state).await;
    let runtime = V4Runtime::new();
    assert!(super::suwayomi::capture_comic_library_baseline(state, &runtime, "profile-alpha")
        .await
        .unwrap());
    assert!(live_alpha_category_names(state).await.contains(&"Reading".to_owned()));

    store_unprojected_phone_category(app, token).await;
    state.config.set_suwayomi_proxy_test_upstream(
        "profile-alpha",
        &fake_suwayomi_library_with_category("Dahora").await,
    );
    runtime
}

#[tokio::test]
async fn a_desktop_category_move_is_captured_while_a_phone_category_awaits_projection() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let runtime = desktop_move_during_phone_projection(&state, &app, &token).await;

    super::suwayomi::capture_local_edits(&state, &runtime, "profile-alpha", Vec::new(), Vec::new(), true)
        .await
        .unwrap();

    let names = live_alpha_category_names(&state).await;
    assert!(names.contains(&"Dahora".to_owned()), "the move must be captured now: {names:?}");
    assert!(!names.contains(&"Reading".to_owned()), "the move must not be undone: {names:?}");
}

#[tokio::test]
async fn a_pending_phone_key_is_left_out_of_the_catalog_diff_and_stays_owed() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let runtime = desktop_move_during_phone_projection(&state, &app, &token).await;

    super::suwayomi::capture_local_edits(&state, &runtime, "profile-alpha", Vec::new(), Vec::new(), true)
        .await
        .unwrap();

    // Suwayomi does not show the phone's category yet, but the diff must not tombstone it.
    assert_eq!(stored_categories(&state).await.iter().filter(|c| c.0 == "from-phone" && c.1 == 0).count(), 1);
    assert!(catalog_capture_owed(&runtime), "the held-back part of the diff must stay owed");
}

#[tokio::test]
async fn a_held_back_catalog_edit_is_captured_once_the_projection_settles() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    let runtime = desktop_move_during_phone_projection(&state, &app, &token).await;
    super::suwayomi::capture_local_edits(&state, &runtime, "profile-alpha", Vec::new(), Vec::new(), true)
        .await
        .unwrap();
    assert!(catalog_capture_owed(&runtime));

    // Still unsettled: the projection loop does not run the held-back part yet.
    super::suwayomi::retry_deferred_catalog_captures(&state, &runtime).await.unwrap();
    assert!(catalog_capture_owed(&runtime));

    settle_projection(&state).await;
    super::suwayomi::retry_deferred_catalog_captures(&state, &runtime).await.unwrap();
    assert!(!catalog_capture_owed(&runtime), "the settled retry must clear the debt");
    let names = live_alpha_category_names(&state).await;
    assert!(names.contains(&"Dahora".to_owned()) && !names.contains(&"Reading".to_owned()), "{names:?}");
}

#[tokio::test]
async fn desktop_catalog_capture_reads_suwayomi_once_the_projection_settles() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    store_unprojected_phone_category(&app, &token).await;
    // A closed port: never reach a real Suwayomi from a test.
    state
        .config
        .set_suwayomi_proxy_test_upstream("profile-alpha", "http://127.0.0.1:9/");
    sqlx::query(
        "UPDATE v4_comics_projection SET applied_seq = target_seq WHERE profile_id = 'profile-alpha'",
    )
    .execute(&state.pool)
    .await
    .unwrap();
    let runtime = V4Runtime::new();
    // Settled: the capture goes on to read Suwayomi, which is unreachable in this test.
    let result = super::suwayomi::capture_local_edits(
        &state,
        &runtime,
        "profile-alpha",
        Vec::new(),
        Vec::new(),
        true,
    )
    .await;
    assert!(result.is_err(), "a settled projection must let the catalog capture read Suwayomi");
    assert_eq!(stored_categories(&state).await, vec![("from-phone".to_owned(), 0)]);
}

#[tokio::test]
async fn the_projection_does_not_write_desktop_library_records_back_into_suwayomi() {
    let (_temp, state, _app, _token, _) = build_v4_test_env().await;
    // A closed port: the desktop's own records must not need Suwayomi at all.
    state
        .config
        .set_suwayomi_proxy_test_upstream("profile-alpha", "http://127.0.0.1:9/");
    let desktop = |seq: i64, entity_type: &str, key: &str, deleted: bool, payload: Value| {
        super::db::V4IncomingItem {
            client_mutation_id: None,
            domain: "comics".to_owned(),
            entity_type: entity_type.to_owned(),
            entity_key: key.to_owned(),
            deleted,
            hlc: super::hlc::Hlc::new(1_000 + seq, 0, "epigraph-desktop"),
            payload,
        }
    };
    let work = super::hlc::canonical_work_key("100", "https://s/alpha");
    let assignment = format!("{work}|dahora");
    // The first pairing already reached Suwayomi: the next pass is incremental.
    super::db::apply_v4_batch(
        &state.pool,
        "profile-alpha",
        "phone",
        vec![desktop(0, "comic.category", "dahora", false, json!({"name": "Dahora", "order": 1}))],
        true,
    )
    .await
    .unwrap();
    settle_projection(&state).await;
    // The desktop adds Alpha to Dahora and removes it again before the projection runs.
    for (seq, deleted) in [(1, false), (2, true)] {
        super::db::apply_v4_batch(
            &state.pool,
            "profile-alpha",
            "epigraph-desktop",
            vec![desktop(
                seq,
                "comic.category_assignment",
                &assignment,
                deleted,
                json!({"workKey": work, "categoryKey": "dahora"}),
            )],
            true,
        )
        .await
        .unwrap();
    }
    sqlx::query("UPDATE v4_comics_projection SET next_attempt_ms = 0 WHERE profile_id = 'profile-alpha'")
        .execute(&state.pool)
        .await
        .unwrap();

    super::suwayomi::drain_projection_once(&state).await.unwrap();

    let (applied, target): (i64, i64) = sqlx::query_as(
        "SELECT applied_seq, target_seq FROM v4_comics_projection WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert_eq!(
        applied, target,
        "Suwayomi already holds the desktop's own records; projecting them restored a stale snapshot"
    );
}

/// A stand-in Suwayomi GraphQL endpoint answering the three baseline queries by operation name.
async fn fake_suwayomi_library() -> String {
    fake_suwayomi_library_with_category("Reading").await
}

/// The stand-in of `fake_suwayomi_library`, with Alpha in the category named `alpha_category`.
async fn fake_suwayomi_library_with_category(alpha_category: &str) -> String {
    fn graphql(body: &Value, alpha_category: &str) -> Value {
        let query = body["query"].as_str().unwrap_or_default();
        let data = if query.contains("EpigraphV4ComicLibrary") {
            json!({"mangas": {
                "nodes": [
                    {"id": 1, "sourceId": "100", "url": "https://s/alpha", "title": "Alpha"},
                    {"id": 2, "sourceId": "100", "url": "https://s/default-only", "title": "Default Only"},
                    {"id": 3, "sourceId": "200", "url": "https://s/completed-only", "title": "Completed Only"}
                ],
                "pageInfo": {"hasNextPage": false}
            }})
        } else if query.contains("EpigraphV4ComicCategoryMembership") {
            let alpha = json!({"id": 1, "sourceId": "100", "url": "https://s/alpha", "title": "Alpha", "inLibrary": true});
            let default_only = json!({"id": 2, "sourceId": "100", "url": "https://s/default-only", "title": "Default Only", "inLibrary": true});
            let completed_only = json!({"id": 3, "sourceId": "200", "url": "https://s/completed-only", "title": "Completed Only", "inLibrary": true});
            json!({"categories": {
                "nodes": [
                    {"id": 0, "name": "Default", "order": 0, "mangas": {"nodes": [alpha.clone(), default_only]}},
                    {"id": -2, "name": "Completed", "order": 1, "mangas": {"nodes": [completed_only]}},
                    {"id": 7, "name": alpha_category, "order": 2, "mangas": {"nodes": [alpha]}}
                ],
                "pageInfo": {"hasNextPage": false}
            }})
        } else if query.contains("EpigraphV4ComicBaselineChapters") {
            json!({"chapters": {
                "nodes": [
                    {"id": 11, "mangaId": 1, "url": "https://s/alpha/1", "name": "One", "chapterNumber": 1, "scanlator": null, "isRead": true, "isBookmarked": false, "lastPageRead": 0},
                    {"id": 12, "mangaId": 1, "url": "https://s/alpha/2", "name": "Two", "chapterNumber": 2, "scanlator": null, "isRead": false, "isBookmarked": false, "lastPageRead": 7},
                    {"id": 13, "mangaId": 2, "url": "https://s/default-only/1", "name": "One", "chapterNumber": 1, "scanlator": null, "isRead": false, "isBookmarked": false, "lastPageRead": 0}
                ],
                "pageInfo": {"hasNextPage": false}
            }})
        } else {
            return json!({"errors": [{"message": "unexpected operation"}]});
        };
        json!({"data": data})
    }
    let alpha_category = alpha_category.to_owned();
    let app = axum::Router::new().route(
        "/api/graphql",
        axum::routing::post(move |axum::Json(body): axum::Json<Value>| {
            let alpha_category = alpha_category.clone();
            async move { axum::Json(graphql(&body, &alpha_category)) }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    format!("http://{address}/")
}

fn progress_session() -> crate::syncd::models::AuthenticatedSession {
    crate::syncd::models::AuthenticatedSession {
        token_id: "token".to_owned(),
        device_id: "device".to_owned(),
        profile_id: "profile-alpha".to_owned(),
        scopes: Default::default(),
        mutation_receipt: None,
    }
}

fn progress_record(url: &str, payload: Value) -> super::db::V4WireRecord {
    let work_key = super::hlc::canonical_work_key("100", "https://s/alpha");
    super::db::V4WireRecord {
        server_seq: 1,
        domain: "comics".to_owned(),
        entity_type: "comic.chapter".to_owned(),
        entity_key: super::hlc::canonical_chapter_key(&work_key, url),
        deleted: false,
        hlc: super::hlc::Hlc::new(1, 0, "phone"),
        origin_device_id: "phone".to_owned(),
        payload,
        updated_at_ms: 1,
    }
}

fn progress_chapter(id: i64, url: &str, page_count: i64) -> Value {
    json!({
        "id": id, "mangaId": 1, "url": url, "name": "Chapter", "chapterNumber": id,
        "scanlator": null, "isRead": false, "isBookmarked": false, "lastPageRead": 0,
        "pageCount": page_count,
    })
}

/// Stand-in for Suwayomi's chapter progress: `lastPageRead` is clamped to the chapter's pages,
/// and a chapter with unknown pages (-1) stores only page 0. `ignore_is_read` makes it drop
/// `isRead` patches, a genuine rejection. Every progress mutation is recorded in `requests`.
async fn fake_suwayomi_chapter_progress(
    ignore_is_read: bool,
) -> (String, std::sync::Arc<std::sync::Mutex<Vec<Value>>>) {
    fn chapters() -> Vec<Value> {
        let mut read = progress_chapter(302, "https://s/alpha/4", 20);
        read["isRead"] = json!(true);
        vec![
            read,
            progress_chapter(216874, "https://s/alpha/78", -1),
            progress_chapter(300, "https://s/alpha/2", 20),
            progress_chapter(301, "https://s/alpha/3", 20),
        ]
    }
    fn respond(
        requests: &std::sync::Mutex<Vec<Value>>,
        ignore_is_read: bool,
        body: &Value,
    ) -> Value {
        let query = body["query"].as_str().unwrap_or_default();
        if query.contains("EpigraphV4ComicWorks") {
            let nodes = json!([{"id": 1, "sourceId": "100", "url": "https://s/alpha"}]);
            return json!({"data": {"mangas": {"nodes": nodes, "pageInfo": {"hasNextPage": false}}}});
        }
        if query.contains("EpigraphV4ComicChapters") {
            let nodes = Value::Array(chapters());
            return json!({"data": {"chapters": {"nodes": nodes, "pageInfo": {"hasNextPage": false}}}});
        }
        if query.contains("UpdateChaptersProgress") {
            let variables = body["variables"].clone();
            requests.lock().unwrap().push(variables.clone());
            let updated: Vec<Value> = variables["ids"]
                .as_array()
                .unwrap()
                .iter()
                .map(|id| {
                    let chapter = chapters().into_iter().find(|c| c["id"] == *id).unwrap();
                    let last_page = chapter["pageCount"]
                        .as_i64()
                        .filter(|count| *count > 0)
                        .map_or(0, |count| count - 1);
                    let page = variables["lastPageRead"].as_i64().map_or(0, |p| p.clamp(0, last_page));
                    json!({
                        "id": id,
                        "isRead": !ignore_is_read && variables["isRead"].as_bool().unwrap_or(false),
                        "isBookmarked": variables["isBookmarked"].as_bool().unwrap_or(false),
                        "lastPageRead": page,
                    })
                })
                .collect();
            return json!({"data": {"updateChapters": {"chapters": updated}}});
        }
        json!({"errors": [{"message": "unexpected operation"}]})
    }
    let requests: std::sync::Arc<std::sync::Mutex<Vec<Value>>> = Default::default();
    let seen = requests.clone();
    let app = axum::Router::new().route(
        "/api/graphql",
        axum::routing::post(move |axum::Json(body): axum::Json<Value>| {
            let seen = seen.clone();
            async move { axum::Json(respond(&seen, ignore_is_read, &body)) }
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    (format!("http://{address}/"), requests)
}

#[tokio::test]
async fn a_page_on_a_chapter_with_unknown_pages_settles_at_the_page_suwayomi_stores() {
    let (_temp, state, _app, _token, _) = build_v4_test_env().await;
    let (upstream, requests) = fake_suwayomi_chapter_progress(false).await;
    state.config.set_suwayomi_proxy_test_upstream("profile-alpha", &upstream);

    // Page only: Suwayomi already stores 0 for pageCount -1, so nothing needs sending.
    let page_only = progress_record("https://s/alpha/78", json!({"lastPageRead": 78}));
    let touched = super::suwayomi::apply_direct_updates(&state, &progress_session(), &[&page_only])
        .await
        .unwrap();
    assert_eq!(touched, vec![1]);
    assert!(requests.lock().unwrap().is_empty());

    // A read change on the same chapter applies, and the unstorable page is not sent.
    let read = progress_record("https://s/alpha/78", json!({"isRead": true, "lastPageRead": 78}));
    super::suwayomi::apply_direct_updates(&state, &progress_session(), &[&read])
        .await
        .unwrap();
    let sent = requests.lock().unwrap().clone();
    assert_eq!(sent.len(), 1, "{sent:?}");
    assert_eq!(sent[0]["isRead"], json!(true));
    assert!(sent[0]["lastPageRead"].is_null(), "{sent:?}");
}

#[tokio::test]
async fn a_chapter_tombstone_never_marks_the_chapter_unread() {
    let (_temp, state, _app, _token, _) = build_v4_test_env().await;
    let (upstream, requests) = fake_suwayomi_chapter_progress(false).await;
    state.config.set_suwayomi_proxy_test_upstream("profile-alpha", &upstream);

    // This Suwayomi holds chapter 4 as read.
    let mut tombstone = progress_record("https://s/alpha/4", Value::Null);
    tombstone.deleted = true;
    super::suwayomi::apply_direct_updates(&state, &progress_session(), &[&tombstone])
        .await
        .unwrap();
    assert!(requests.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_page_on_a_chapter_with_known_pages_is_clamped_to_its_last_page() {
    let (_temp, state, _app, _token, _) = build_v4_test_env().await;
    let (upstream, requests) = fake_suwayomi_chapter_progress(false).await;
    state.config.set_suwayomi_proxy_test_upstream("profile-alpha", &upstream);

    let record = progress_record("https://s/alpha/2", json!({"lastPageRead": 78}));
    super::suwayomi::apply_direct_updates(&state, &progress_session(), &[&record])
        .await
        .unwrap();
    let sent = requests.lock().unwrap().clone();
    assert_eq!(sent.len(), 1, "{sent:?}");
    assert_eq!(sent[0]["lastPageRead"], json!(19), "pageCount 20 holds pages 0..=19");
}

#[tokio::test]
async fn a_read_change_that_suwayomi_does_not_apply_still_fails() {
    let (_temp, state, _app, _token, _) = build_v4_test_env().await;
    let (upstream, _requests) = fake_suwayomi_chapter_progress(true).await;
    state.config.set_suwayomi_proxy_test_upstream("profile-alpha", &upstream);

    let record = progress_record("https://s/alpha/3", json!({"isRead": true, "lastPageRead": 4}));
    let error = super::suwayomi::apply_direct_updates(&state, &progress_session(), &[&record])
        .await
        .unwrap_err();
    assert!(
        error.to_string().contains("did not apply V4 chapter progress"),
        "{error:#}"
    );
}

async fn live_record_counts(state: &SharedAppState) -> Vec<(String, i64)> {
    sqlx::query_as(
        "SELECT entity_type, COUNT(*) FROM v4_records
         WHERE profile_id = 'profile-alpha' AND deleted = 0
         GROUP BY entity_type ORDER BY entity_type",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap()
}

async fn settle_projection(state: &SharedAppState) {
    sqlx::query(
        "UPDATE v4_comics_projection SET applied_seq = target_seq WHERE profile_id = 'profile-alpha'",
    )
    .execute(&state.pool)
    .await
    .unwrap();
}

#[tokio::test]
async fn desktop_comic_baseline_publishes_the_library_and_then_commits_nothing() {
    let (_temp, state, app, token, _) = build_v4_test_env().await;
    store_unprojected_phone_category(&app, &token).await;
    state
        .config
        .set_suwayomi_proxy_test_upstream("profile-alpha", &fake_suwayomi_library().await);
    let runtime = V4Runtime::new();

    settle_projection(&state).await;
    assert!(super::suwayomi::capture_comic_library_baseline(&state, &runtime, "profile-alpha")
        .await
        .unwrap());
    let published = live_record_counts(&state).await;
    let count = |counts: &[(String, i64)], entity: &str| {
        counts
            .iter()
            .find(|(kind, _)| kind == entity)
            .map_or(0, |(_, n)| *n)
    };
    // Three library works (including Default-only and Completed-only), one real category next
    // to the phone's, one membership, and the two chapters that carry progress.
    assert_eq!(count(&published, "comic.work"), 3, "{published:?}");
    assert_eq!(count(&published, "comic.category"), 2, "{published:?}");
    assert_eq!(count(&published, "comic.category_assignment"), 1, "{published:?}");
    assert_eq!(count(&published, "comic.chapter"), 2, "{published:?}");
    let title: (String,) = sqlx::query_as(
        "SELECT payload_json FROM v4_records WHERE profile_id = 'profile-alpha'
         AND entity_type = 'comic.work' AND entity_key = ?",
    )
    .bind(canonical_work_key("100", "https://s/default-only"))
    .fetch_one(&state.pool)
    .await
    .unwrap();
    let payload: Value = serde_json::from_str(&title.0).unwrap();
    assert_eq!(payload["title"], "Default Only");
    let reserved: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM v4_records WHERE profile_id = 'profile-alpha'
         AND entity_type = 'comic.category' AND entity_key IN ('default', 'completed')",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert_eq!(reserved, 0);

    // A second run, against a settled projection again, commits zero records.
    let seq_before: i64 = sqlx::query_scalar(
        "SELECT current_seq FROM v4_profile_watermarks WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    settle_projection(&state).await;
    assert!(super::suwayomi::capture_comic_library_baseline(&state, &runtime, "profile-alpha")
        .await
        .unwrap());
    let seq_after: i64 = sqlx::query_scalar(
        "SELECT current_seq FROM v4_profile_watermarks WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert_eq!(seq_after, seq_before, "the second run must not append to the change log");
    assert_eq!(live_record_counts(&state).await, published);
}

#[tokio::test]
async fn desktop_comic_baseline_runs_for_paired_comics_profile_with_zero_watermark() {
    let (_temp, state, _app, _token_alpha, _token_beta) = build_v4_test_env().await;
    state
        .config
        .set_suwayomi_proxy_test_upstream("profile-alpha", &fake_suwayomi_library().await);

    // Ensure profile-alpha has NO v4_profile_watermarks row (fresh Desktop + empty phone).
    let wm_before: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM v4_profile_watermarks WHERE profile_id = 'profile-alpha'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap();
    assert_eq!(wm_before, 0);

    // Simulate a remote paired device (granted_via='qr') with comics:profile:profile-alpha.
    sqlx::query(
        "UPDATE paired_device_tokens SET granted_via = 'qr' WHERE profile_id = 'profile-alpha'",
    )
    .execute(&state.pool)
    .await
    .unwrap();

    let runtime = V4Runtime::new();
    super::suwayomi::run_comic_library_baselines(&state, &runtime)
        .await
        .unwrap();

    let counts = live_record_counts(&state).await;
    let works = counts
        .iter()
        .find(|(ty, _)| ty == "comic.work")
        .map(|(_, c)| *c)
        .unwrap_or(0);
    assert!(
        works > 0,
        "desktop comic baseline must publish works when a remote device is paired even if watermark was 0"
    );
}

#[tokio::test]
async fn v4_bulk_ingest_100k_benchmark() {
    let (_temp, state, _app, _token, _token_beta) = build_v4_test_env().await;
    let total_records = 100_000usize;
    let chunk_size = 50_000usize;
    let raw_payload = serde_json::value::RawValue::from_string(
        r#"{"read":true,"bookmark":false,"lastPageRead":12,"sourceOrder":1}"#.to_string(),
    )
    .unwrap();

    let mut chunks = Vec::with_capacity(2);
    for chunk_idx in 0..2 {
        let mut items = Vec::with_capacity(chunk_size);
        let base = chunk_idx * chunk_size;
        for i in 0..chunk_size {
            let idx = base + i;
            items.push(super::db::V4IncomingItem {
                client_mutation_id: Some(format!("bench-mut-{idx}")),
                domain: "comics".to_string(),
                entity_type: "comic.chapter".to_string(),
                entity_key: format!("src:work-{}:ch-{idx}", idx / 120),
                deleted: false,
                hlc: Hlc::new(1_700_000_000_000 + idx as i64, 0, "bench-device"),
                payload: raw_payload.clone(),
            });
        }
        chunks.push(items);
    }

    let start = std::time::Instant::now();
    let mut total_accepted = 0usize;
    for (idx, chunk) in chunks.into_iter().enumerate() {
        let summary = super::db::apply_v4_batch_with_bulk_state(
            &state.pool,
            "profile-alpha",
            "bench-device",
            chunk,
            false,
            idx == 1,
        )
        .await
        .unwrap();
        total_accepted += summary.accepted_count;
    }
    let elapsed = start.elapsed();
    eprintln!(
        "v4_bulk_ingest_100k_benchmark: ingested {total_accepted} records in {:.3}s",
        elapsed.as_secs_f64()
    );
    assert_eq!(total_accepted, total_records);
    let max_duration = if cfg!(debug_assertions) {
        std::time::Duration::from_secs(10)
    } else {
        std::time::Duration::from_secs(3)
    };
    assert!(
        elapsed <= max_duration,
        "100k bulk ingest took {:.3}s (target <= {:.3}s)",
        elapsed.as_secs_f64(),
        max_duration.as_secs_f64(),
    );
}

#[tokio::test]
async fn v4_snapshot_domains_as_of_seq_and_dependency_order() {
    let (_temp, _state, app, token, _token_beta) = build_v4_test_env().await;

    // Seed parent + dependent records across multiple domains.
    let seed = json!({
        "items": [
            {
                "clientMutationId": "s1",
                "domain": "comics",
                "entityType": "comic.chapter",
                "entityKey": "s:w1:c1",
                "hlc": { "tsMs": 1_700_000_000_001i64, "counter": 0, "deviceId": "dev-1" },
                "payload": { "read": true }
            },
            {
                "clientMutationId": "s2",
                "domain": "novels",
                "entityType": "novel.work",
                "entityKey": "n:w1",
                "hlc": { "tsMs": 1_700_000_000_002i64, "counter": 0, "deviceId": "dev-1" },
                "payload": { "title": "Novel 1" }
            },
            {
                "clientMutationId": "s3",
                "domain": "books",
                "entityType": "book.item",
                "entityKey": "b:1",
                "hlc": { "tsMs": 1_700_000_000_003i64, "counter": 0, "deviceId": "dev-1" },
                "payload": { "title": "Book 1" }
            },
            {
                "clientMutationId": "s4",
                "domain": "comics",
                "entityType": "comic.work",
                "entityKey": "s:w1",
                "hlc": { "tsMs": 1_700_000_000_004i64, "counter": 0, "deviceId": "dev-1" },
                "payload": { "title": "Comic 1" }
            }
        ]
    });
    let (status, _, _) = v4_request(&app, Method::POST, "/v4/sync/bulk", &token, Some(seed)).await;
    assert_eq!(status, StatusCode::OK);

    // 1. Both `domain` and `domains` -> 400.
    let (status, _, _) = v4_request(
        &app,
        Method::GET,
        "/v4/snapshot?domain=comics&domains=novels,books",
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // 2. `domains=novels,books` on /v4/snapshot and /v4/changes.
    let (status, _, snap) = v4_request(
        &app,
        Method::GET,
        "/v4/snapshot?domains=novels,books",
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let keys: Vec<&str> = snap["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["entityKey"].as_str().unwrap())
        .collect();
    assert_eq!(keys, vec!["n:w1", "b:1"]);

    let (status, _, changes) = v4_request(
        &app,
        Method::GET,
        "/v4/changes?sinceSeq=0&domains=novels,books",
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let change_keys: Vec<&str> = changes["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["entityKey"].as_str().unwrap())
        .collect();
    assert_eq!(change_keys, vec!["n:w1", "b:1"]);

    // 3. `order=dependency` with `cursor` / `nextCursor` streams parents before dependents.
    let (status, _, page1) = v4_request(
        &app,
        Method::GET,
        "/v4/snapshot?order=dependency&limit=3",
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page1["hasMore"], json!(true));
    let next_cursor = page1["nextCursor"].as_str().unwrap().to_string();
    let p1_types: Vec<&str> = page1["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["entityType"].as_str().unwrap())
        .collect();
    assert_eq!(p1_types, vec!["novel.work", "book.item", "comic.work"]);

    let (status, _, page2) = v4_request(
        &app,
        Method::GET,
        &format!("/v4/snapshot?order=dependency&limit=3&cursor={next_cursor}"),
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page2["hasMore"], json!(false));
    let p2_types: Vec<&str> = page2["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["entityType"].as_str().unwrap())
        .collect();
    assert_eq!(p2_types, vec!["comic.chapter"]);

    // 4. `asOfSeq` ceiling excludes newer writes.
    let ceiling = snap["serverSeq"].as_i64().unwrap();
    let newer = json!({
        "items": [{
            "clientMutationId": "s5",
            "domain": "books",
            "entityType": "book.item",
            "entityKey": "b:2",
            "hlc": { "tsMs": 1_700_000_000_005i64, "counter": 0, "deviceId": "dev-1" },
            "payload": { "title": "Book 2" }
        }]
    });
    let (status, _, _) = v4_request(&app, Method::POST, "/v4/sync/bulk", &token, Some(newer)).await;
    assert_eq!(status, StatusCode::OK);

    let (status, _, bounded) = v4_request(
        &app,
        Method::GET,
        &format!("/v4/snapshot?domains=books&asOfSeq={ceiling}"),
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(bounded["serverSeq"], json!(ceiling));
    assert_eq!(bounded["recordCount"], json!(1));
    assert_eq!(bounded["records"][0]["entityKey"], json!("b:1"));
}

#[tokio::test]
async fn future_as_of_seq_is_clamped_for_a_consistent_paged_snapshot() {
    let (_temp, _state, app, token, _) = build_v4_test_env().await;
    let (status, _, seeded) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token,
        Some(json!({"items":[
            {"domain":"novels","entityType":"novel.work","entityKey":"novel:first",
             "hlc":{"tsMs":1,"deviceId":"phone"},"payload":{"title":"First"}},
            {"domain":"novels","entityType":"novel.work","entityKey":"novel:second",
             "hlc":{"tsMs":2,"deviceId":"phone"},"payload":{"title":"Second"}}
        ]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let current_seq = seeded["serverSeq"].as_i64().unwrap();

    let (status, _, first_page) = v4_request(
        &app,
        Method::GET,
        "/v4/snapshot?order=dependency&limit=1&asOfSeq=999999999",
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(first_page["serverSeq"], json!(current_seq));
    assert_eq!(first_page["hasMore"], json!(true));
    let cursor = first_page["nextCursor"].as_str().unwrap();

    let (status, _, newer) = v4_request(
        &app,
        Method::POST,
        "/v4/sync/bulk",
        &token,
        Some(json!({"items":[{
            "domain":"novels","entityType":"novel.work","entityKey":"novel:newer",
            "hlc":{"tsMs":3,"deviceId":"phone"},"payload":{"title":"Newer"}
        }]})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(newer["serverSeq"].as_i64().unwrap() > current_seq);

    let (status, _, second_page) = v4_request(
        &app,
        Method::GET,
        &format!("/v4/snapshot?order=dependency&limit=10&cursor={cursor}&asOfSeq={current_seq}"),
        &token,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(second_page["serverSeq"], json!(current_seq));
    let keys = second_page["records"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|record| record["entityKey"].as_str())
        .collect::<Vec<_>>();
    assert_eq!(keys, vec!["novel:second"]);
}
