//! Realtime Sync V4 client for the Desktop Tauri shell (Novels & Books via `library_sqlite`).
//!
//! Connects each hosted profile to the Core's `/v4/*` endpoints:
//! 1. Startup catch-up (`GET /v4/capabilities`, initial `POST /v4/sync/bulk` + `GET /v4/snapshot`,
//!    or paginated `GET /v4/changes?sinceSeq=...` with `410 GONE` fallback).
//! 2. Persistent SSE stream (`GET /v4/events?sinceSeq=...`) applying remote `novels` & `books`
//!    deltas directly into `library_sqlite` in $O(N)$ time (< 5 ms) and notifying the UI.
//! 3. Immediate delta push (`POST /v4/deltas`) whenever the Desktop UI saves `novels` or `books`
//!    (including real delete tombstones when an item is removed on Desktop). Edits pass through
//!    `v4_desktop_outbox`, so those made while the Core is out of reach go out on reconnect.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;
use tokio::sync::{mpsc, Mutex};

use crate::library_sqlite;
use crate::syncd::db::now_ms;
use crate::syncd::middleware::{
    CLIENT_PROTOCOL_HEADER, CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION,
    FRAGMENT_IDENTITY_FEATURE, SYNC_FEATURES_HEADER,
};
use crate::syncd::v4::db::{V4ChangesResponse, V4IncomingItem, V4SnapshotResponse, V4WireRecord};
use crate::syncd::v4::desktop_extensions::{
    apply_v4_records_to_desktop_novel_plugin_settings, export_desktop_novel_extensions_to_v4,
    export_desktop_novel_plugin_settings_to_v4,
};
use crate::syncd::v4::desktop_library::{
    apply_v4_novel_categories_to_desktop_books, apply_v4_records_to_desktop_books,
    apply_v4_records_to_desktop_novels, export_desktop_books_to_v4,
    export_desktop_novel_category_items, export_desktop_novels_to_v4,
    reconcile_desktop_novel_category_assignment_ids, remove_deleted_v4_novel_category_assignments,
    remove_desktop_deleted_novel_category_assignments,
};
use crate::syncd::v4::hlc::{canonical_work_key, Hlc};
use crate::syncd_desktop::desktop_state_dir;
use crate::syncd_replication::{
    apply_v4_novel_dependency_records, note_v4_novel_dependency_deletes,
};
use crate::v4_desktop_outbox as outbox;
use crate::{
    book_library_state_path_for_profile, novel_library_state_path_for_profile,
    novel_library_state_path_for_target, novel_plugin_settings_path_for_target,
    novel_repository_state_path_for_target, LaunchTarget,
};

const RECONNECT_DELAY: Duration = Duration::from_secs(3);
/// How long an edit the Core did not take waits while the event stream itself stays up.
const OUTBOX_RETRY_DELAY: Duration = Duration::from_secs(30);
const OUTBOX_BATCH_ITEMS: usize = 15_000;
const MAX_SYNCED_BOOK_ASSET_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const V4_EVENT_LIBRARY_UPDATED: &str = "epigraph:v4-library-updated";
/// Comics changed on another device. A joined computer's window brings them in through the comic
/// bridge; the hosting one's looks for what this Core puts into its Suwayomi.
const EVENT_COMIC_LIBRARY_CHANGED: &str = "syncd-comic-library-changed";
/// A phone can send thousands of changes in a row; the window hears of them at most this often.
const COMIC_ANNOUNCE_INTERVAL: Duration = Duration::from_secs(1);

#[derive(Clone)]
struct ActiveV4Connection {
    profile_id: String,
    base_url: String,
    access_token: String,
    device_id: String,
    /// Set for another computer's Core, whose certificate is pinned at pairing. The local Core
    /// listens on loopback and is reached without pinning.
    tls_cert_sha256: Option<String>,
}

impl ActiveV4Connection {
    fn http_client(&self) -> Result<reqwest::Client, String> {
        match self.tls_cert_sha256.as_deref() {
            Some(pin) => crate::syncd_desktop::build_pinned_http_client(pin),
            None => build_local_v4_client(),
        }
    }
}

#[derive(Default)]
struct V4DesktopRegistry {
    connections: HashMap<String, ActiveV4Connection>,
    running_workers: HashSet<String>,
}

static REGISTRY: OnceLock<Arc<Mutex<V4DesktopRegistry>>> = OnceLock::new();
static CURSOR_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static FRONTEND_LOADED_BOOKS: OnceLock<StdMutex<HashMap<String, HashSet<String>>>> =
    OnceLock::new();
static FRONTEND_LOADED_BOOK_CATEGORIES: OnceLock<StdMutex<HashMap<String, HashSet<String>>>> =
    OnceLock::new();
static FRONTEND_LOADED_NOVELS: OnceLock<StdMutex<HashMap<String, HashSet<String>>>> =
    OnceLock::new();
static LIBRARY_LOCKS: OnceLock<StdMutex<HashMap<String, Arc<StdMutex<()>>>>> = OnceLock::new();
static LIBRARY_REVISIONS: OnceLock<StdMutex<HashMap<String, (u64, u64)>>> = OnceLock::new();
static PROFILE_DEVICES: OnceLock<StdMutex<HashMap<String, String>>> = OnceLock::new();
static PROFILE_HLCS: OnceLock<StdMutex<HashMap<String, (i64, i64)>>> = OnceLock::new();
/// Wakes the sender of a profile's outbox.
static PUBLISH_QUEUES: OnceLock<StdMutex<HashMap<String, mpsc::UnboundedSender<()>>>> =
    OnceLock::new();
static OUTBOX_SENDS: OnceLock<StdMutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();
static BOOK_ASSET_RETRIES: OnceLock<StdMutex<HashMap<String, (u32, Instant)>>> = OnceLock::new();
static BOOK_ASSET_VERIFIED: OnceLock<StdMutex<HashMap<String, VerifiedBookAsset>>> =
    OnceLock::new();
static BOOK_ASSET_DOWNLOADS: OnceLock<StdMutex<HashMap<String, BookAssetDownloadTask>>> =
    OnceLock::new();
static BOOK_ASSET_UPLOAD_QUEUE: OnceLock<StdMutex<BookAssetUploadQueue>> = OnceLock::new();
static BOOK_ASSET_TRANSFER_CANCELLATIONS: OnceLock<
    StdMutex<HashMap<String, tokio::sync::watch::Sender<bool>>>,
> = OnceLock::new();
static BOOK_ASSET_DOWNLOAD_GENERATION: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Copy)]
struct BookAssetDownloadTask {
    generation: u64,
    pending: bool,
}

#[derive(Default)]
struct BookAssetUploadQueue {
    pending_by_profile: HashMap<String, HashSet<String>>,
    running_profiles: HashSet<String>,
}

impl BookAssetUploadQueue {
    fn enqueue(&mut self, profile_id: &str, asset_shas: HashSet<String>) -> bool {
        self.pending_by_profile
            .entry(profile_id.to_owned())
            .or_default()
            .extend(asset_shas);
        self.running_profiles.insert(profile_id.to_owned())
    }

    fn take_pending(&mut self, profile_id: &str) -> Option<HashSet<String>> {
        match self.pending_by_profile.remove(profile_id) {
            Some(pending) if !pending.is_empty() => Some(pending),
            _ => {
                self.running_profiles.remove(profile_id);
                None
            }
        }
    }

    fn cancel(&mut self, profile_id: &str) {
        self.pending_by_profile.remove(profile_id);
        self.running_profiles.remove(profile_id);
    }
}

fn reset_profile_asset_transfers(profile_id: &str) {
    let (sender, _) = tokio::sync::watch::channel(false);
    BOOK_ASSET_TRANSFER_CANCELLATIONS
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .insert(profile_id.to_owned(), sender);
}

fn profile_asset_transfer_cancellation_receiver(
    profile_id: &str,
) -> tokio::sync::watch::Receiver<bool> {
    let mut cancellations = BOOK_ASSET_TRANSFER_CANCELLATIONS
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    cancellations
        .entry(profile_id.to_owned())
        .or_insert_with(|| tokio::sync::watch::channel(false).0)
        .subscribe()
}

fn cancel_profile_asset_transfers(profile_id: &str) {
    if let Some(cancellation) = BOOK_ASSET_TRANSFER_CANCELLATIONS
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .remove(profile_id)
    {
        cancellation.send_replace(true);
    }
    if let Some(queue) = BOOK_ASSET_UPLOAD_QUEUE.get() {
        queue
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .cancel(profile_id);
    }
    if let Some(downloads) = BOOK_ASSET_DOWNLOADS.get() {
        downloads
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(profile_id);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BookAssetKind {
    File,
    Cover,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct RemoteBookAssetLane {
    kind: BookAssetKind,
    sha256: String,
    byte_size: u64,
    mime_type: String,
    extension: &'static str,
    local_path_field: &'static str,
}

fn remote_book_asset_lanes(book: &Value) -> Vec<RemoteBookAssetLane> {
    let mut lanes = Vec::new();
    if let (Some(sha256), Some(subtype), Some(byte_size)) = (
        book_sha(book),
        book.get("subtype").and_then(Value::as_str),
        book.get("byteSize")
            .and_then(Value::as_i64)
            .and_then(|size| u64::try_from(size).ok()),
    ) {
        let (mime_type, extension) = match subtype.to_ascii_lowercase().as_str() {
            "epub" => ("application/epub+zip", "epub"),
            "pdf" => ("application/pdf", "pdf"),
            _ => ("", ""),
        };
        if !mime_type.is_empty() && byte_size > 0 && byte_size <= MAX_SYNCED_BOOK_ASSET_BYTES {
            lanes.push(RemoteBookAssetLane {
                kind: BookAssetKind::File,
                sha256,
                byte_size,
                mime_type: mime_type.to_owned(),
                extension,
                local_path_field: "assetPath",
            });
        }
    }
    if let (Some(sha256), Some(byte_size), Some(mime_type)) = (
        book.get("coverAssetSha256")
            .and_then(Value::as_str)
            .filter(|sha| is_valid_sha256(sha)),
        book.get("coverAssetByteSize")
            .and_then(Value::as_i64)
            .and_then(|size| u64::try_from(size).ok()),
        book.get("coverAssetMimeType").and_then(Value::as_str),
    ) {
        let extension = match mime_type {
            "image/png" => "png",
            "image/webp" => "webp",
            "image/jpeg" => "jpg",
            _ => "",
        };
        if !extension.is_empty() && byte_size > 0 && byte_size <= 8 * 1024 * 1024 {
            lanes.push(RemoteBookAssetLane {
                kind: BookAssetKind::Cover,
                sha256: sha256.to_ascii_lowercase(),
                byte_size,
                mime_type: mime_type.to_owned(),
                extension,
                local_path_field: "coverPath",
            });
        }
    }
    lanes
}

fn is_valid_sha256(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn remote_asset_content_type_matches(expected: &str, received: Option<&str>) -> bool {
    received
        .map(|value| value.split(';').next().unwrap_or_default().trim())
        .is_none_or(|value| value == expected || value == "application/octet-stream")
}

fn book_asset_retry_delay(failures: u32) -> Duration {
    let exponent = failures.min(6);
    Duration::from_secs((5_u64 << exponent).min(300))
}

fn synced_book_asset_candidates(doc: &Value) -> Vec<(String, Value, RemoteBookAssetLane)> {
    let mut candidates = Vec::new();
    for book in doc
        .get("books")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(book_sha) = book_sha(book) else {
            continue;
        };
        candidates.extend(
            remote_book_asset_lanes(book)
                .into_iter()
                .map(|lane| (book_sha.clone(), book.clone(), lane)),
        );
    }
    candidates
}

fn registry() -> &'static Arc<Mutex<V4DesktopRegistry>> {
    REGISTRY.get_or_init(|| Arc::new(Mutex::new(V4DesktopRegistry::default())))
}

fn cursor_lock() -> &'static Mutex<()> {
    CURSOR_LOCK.get_or_init(|| Mutex::new(()))
}

fn loaded_books() -> &'static StdMutex<HashMap<String, HashSet<String>>> {
    FRONTEND_LOADED_BOOKS.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn loaded_book_categories() -> &'static StdMutex<HashMap<String, HashSet<String>>> {
    FRONTEND_LOADED_BOOK_CATEGORIES.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn loaded_novels() -> &'static StdMutex<HashMap<String, HashSet<String>>> {
    FRONTEND_LOADED_NOVELS.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn library_locks() -> &'static StdMutex<HashMap<String, Arc<StdMutex<()>>>> {
    LIBRARY_LOCKS.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn library_revisions() -> &'static StdMutex<HashMap<String, (u64, u64)>> {
    LIBRARY_REVISIONS.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn profile_devices() -> &'static StdMutex<HashMap<String, String>> {
    PROFILE_DEVICES.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn profile_hlcs() -> &'static StdMutex<HashMap<String, (i64, i64)>> {
    PROFILE_HLCS.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn publish_queues() -> &'static StdMutex<HashMap<String, mpsc::UnboundedSender<()>>> {
    PUBLISH_QUEUES.get_or_init(|| StdMutex::new(HashMap::new()))
}

fn next_profile_hlc(profile_id: &str, device_id: &str, now: i64) -> Hlc {
    let mut clocks = profile_hlcs()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let clock = clocks.entry(profile_id.to_owned()).or_default();
    if now > clock.0 {
        *clock = (now, 0);
    } else {
        clock.1 = clock.1.saturating_add(1);
    }
    Hlc::new(clock.0.max(1), clock.1, device_id)
}

fn restamp_repaired_novel_category_items(
    profile_id: &str,
    device_id: &str,
    now: i64,
    items: &mut [V4IncomingItem],
) {
    for item in items {
        item.hlc = next_profile_hlc(profile_id, device_id, now);
    }
}

fn observe_profile_hlc(profile_id: &str, remote: &Hlc) {
    let mut clocks = profile_hlcs()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let clock = clocks.entry(profile_id.to_owned()).or_default();
    if (remote.ts_ms, remote.counter) > *clock {
        *clock = (remote.ts_ms, remote.counter);
    }
}

/// Local documents the Desktop publishes, each exported to its own V4 items.
const DOC_BOOKS: &str = "books";
const DOC_NOVELS: &str = "novels";
const DOC_NOVEL_EXTENSIONS: &str = "novel_extensions";
const DOC_NOVEL_PLUGIN_SETTINGS: &str = "novel_plugin_settings";

fn paired_library_domain(domain: &str) -> Option<&'static str> {
    match domain {
        DOC_BOOKS => Some(DOC_NOVELS),
        DOC_NOVELS => Some(DOC_BOOKS),
        _ => None,
    }
}

fn export_document_to_v4(
    document: &str,
    doc: &Value,
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    match document {
        DOC_BOOKS => export_desktop_books_to_v4(doc, device_id, base_ts_ms),
        DOC_NOVELS => export_desktop_novels_to_v4(doc, device_id, base_ts_ms),
        DOC_NOVEL_EXTENSIONS => export_desktop_novel_extensions_to_v4(doc, device_id, base_ts_ms),
        DOC_NOVEL_PLUGIN_SETTINGS => {
            export_desktop_novel_plugin_settings_to_v4(doc, device_id, base_ts_ms)
        }
        _ => Vec::new(),
    }
}

fn prune_local_novel_category_assignments(
    books_doc: &mut Value,
    previous_novels: &Value,
    next_novels: &Value,
    shared_book_scope_is_local: bool,
) -> bool {
    shared_book_scope_is_local
        && remove_desktop_deleted_novel_category_assignments(
            books_doc,
            previous_novels,
            next_novels,
        )
}

/// Books the user marked unread in this save. Core keeps the furthest position any device reports,
/// so only these may take it back. A lower position alone never counts as one.
fn restarted_book_keys(previous: Option<&Value>, next: &Value) -> HashSet<String> {
    let rows = |doc: Option<&Value>| -> HashMap<String, (i64, f64)> {
        doc.and_then(|doc| doc.get("bookProgress"))
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|row| {
                Some((
                    row.get("bookId")?.as_str()?.to_owned(),
                    (
                        row.get("resetAt").and_then(Value::as_i64).unwrap_or(0),
                        row.get("progressPercent")
                            .and_then(Value::as_f64)
                            .unwrap_or(0.0),
                    ),
                ))
            })
            .collect()
    };
    let before = rows(previous);
    let after = rows(Some(next));
    next.get("books")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|book| {
            let id = book.get("id").and_then(Value::as_str).unwrap_or_default();
            matches!(
                (before.get(id), after.get(id)),
                (Some((reset_before, at_before)), Some((reset_after, at_after)))
                    if reset_after > reset_before && at_after < at_before
            )
        })
        .filter_map(book_sha)
        .collect()
}

/// Read or half-read chapters the user marked unread in this save. Core keeps the furthest progress
/// any device reports, so only these may take it back; a stale save that merely lost the mark may not.
fn restarted_novel_chapter_keys(
    previous: Option<&Value>,
    next: &Value,
    device_id: &str,
    now: i64,
) -> HashSet<String> {
    let rows = |doc: &Value| -> HashMap<String, i64> {
        doc.get("chapters")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|row| {
                Some((
                    row.get("id")?.as_str()?.to_owned(),
                    row.get("resetAt").and_then(Value::as_i64).unwrap_or(0),
                ))
            })
            .collect()
    };
    let before = previous.map(rows).unwrap_or_default();
    let restarted = next
        .get("chapters")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|row| {
            let id = row.get("id").and_then(Value::as_str).unwrap_or_default();
            let reset_at = row.get("resetAt").and_then(Value::as_i64).unwrap_or(0);
            row.get("unread").and_then(Value::as_bool).unwrap_or(true)
                && before
                    .get(id)
                    .is_some_and(|reset_before| reset_at > *reset_before)
        })
        .cloned()
        .collect::<Vec<_>>();
    if restarted.is_empty() {
        return HashSet::new();
    }
    let entries = next.get("entries").or_else(|| next.get("novels"));
    export_desktop_novels_to_v4(
        &json!({ "entries": entries, "chapters": restarted }),
        device_id,
        now,
    )
    .into_iter()
    .filter(|item| item.entity_type == "novel.chapter")
    .map(|item| item.entity_key)
    .collect()
}

fn enqueue_stamped_diff(
    app: Option<&AppHandle>,
    shared_book_scope_is_local: bool,
    profile_id: &str,
    domain: &'static str,
    previous_contents: Option<&str>,
    next_contents: &str,
) -> Result<(), String> {
    let previous_doc = previous_contents.and_then(|raw| serde_json::from_str::<Value>(raw).ok());
    let next_doc: Value = serde_json::from_str(next_contents).map_err(|error| error.to_string())?;
    let paired_doc = paired_library_domain(domain)
        .and_then(|paired_domain| match paired_domain {
            DOC_BOOKS if domain != DOC_NOVELS || shared_book_scope_is_local => {
                book_library_state_path_for_profile(Some(profile_id)).ok()
            }
            DOC_BOOKS => None,
            DOC_NOVELS => novel_library_state_path_for_profile(Some(profile_id)).ok(),
            _ => None,
        })
        .and_then(|path| library_sqlite::load(&path).ok().flatten())
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
    // Local category cleanup must also run when no V4 device is currently registered.
    if domain == DOC_NOVELS && shared_book_scope_is_local {
        if let Some(previous_novels) = previous_doc.as_ref() {
            if let Some(books_doc) = paired_doc.as_ref() {
                let mut preview = books_doc.clone();
                if prune_local_novel_category_assignments(
                    &mut preview,
                    previous_novels,
                    &next_doc,
                    shared_book_scope_is_local,
                ) {
                    with_library_state_lock(Some(profile_id), DOC_BOOKS, || {
                        let path = book_library_state_path_for_profile(Some(profile_id))?;
                        let mut books_doc = library_sqlite::load(&path)?
                            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                            .unwrap_or_else(|| json!({}));
                        if prune_local_novel_category_assignments(
                            &mut books_doc,
                            previous_novels,
                            &next_doc,
                            shared_book_scope_is_local,
                        ) {
                            let encoded = serde_json::to_string(&books_doc)
                                .map_err(|error| error.to_string())?;
                            library_sqlite::save(&path, &encoded)?;
                            note_library_saved(Some(profile_id), DOC_BOOKS, false);
                            if let Some(app) = app {
                                let _ = app.emit(
                                    V4_EVENT_LIBRARY_UPDATED,
                                    json!({ "profileId": profile_id, "domain": DOC_BOOKS }),
                                );
                            }
                        }
                        Ok(())
                    })?;
                }
            }
        }
    }

    let Some(device_id) = publishing_device_id(profile_id) else {
        return Ok(());
    };
    let loaded = match domain {
        DOC_BOOKS => Some(loaded_books()),
        DOC_NOVELS => Some(loaded_novels()),
        _ => None,
    }
    .map(|loaded| {
        loaded
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(profile_id)
            .cloned()
            .unwrap_or_default()
    });
    let now = now_ms();
    let mut previous = previous_doc
        .as_ref()
        .map(|doc| export_document_to_v4(domain, doc, &device_id, now))
        .unwrap_or_default();
    let mut next = export_document_to_v4(domain, &next_doc, &device_id, now);
    if domain == DOC_BOOKS {
        if let Some(novels_doc) = paired_doc.as_ref() {
            if let Some(previous_books) = previous_doc.as_ref() {
                previous.extend(export_desktop_novel_category_items(
                    previous_books,
                    novels_doc,
                    &device_id,
                    now,
                ));
            }
            next.extend(export_desktop_novel_category_items(
                &next_doc, novels_doc, &device_id, now,
            ));
        }
    } else if domain == DOC_NOVELS {
        if let Some(books_doc) = paired_doc.as_ref() {
            if let Some(previous_novels) = previous_doc.as_ref() {
                previous.extend(export_desktop_novel_category_items(
                    books_doc,
                    previous_novels,
                    &device_id,
                    now,
                ));
            }
            next.extend(export_desktop_novel_category_items(
                books_doc, &next_doc, &device_id, now,
            ));
        }
    }
    let gate = loaded.as_ref().map(|loaded| {
        let work_type = if domain == DOC_BOOKS {
            "book.work"
        } else {
            "novel.work"
        };
        (work_type, loaded)
    });
    let mut items = diff_v4_items_with_work_delete_gate(previous, next, &device_id, now, gate);
    let (restarted_type, restarted) = match domain {
        DOC_BOOKS => (
            "book.progress",
            restarted_book_keys(previous_doc.as_ref(), &next_doc),
        ),
        DOC_NOVELS => (
            "novel.chapter",
            restarted_novel_chapter_keys(previous_doc.as_ref(), &next_doc, &device_id, now),
        ),
        _ => ("", HashSet::new()),
    };
    for item in &mut items {
        if item.entity_type == restarted_type && restarted.contains(&item.entity_key) {
            // One tick before the record, so Core drops every older position but keeps this one.
            let reset = next_profile_hlc(profile_id, &device_id, now);
            if let Some(payload) = item.payload.as_object_mut() {
                payload.insert("explicitResetHlc".into(), json!(reset));
            }
        }
        item.hlc = next_profile_hlc(profile_id, &device_id, now);
    }
    if items.is_empty() {
        return Ok(());
    }
    if domain == DOC_NOVEL_EXTENSIONS {
        if let Err(error) = note_v4_novel_dependency_deletes(profile_id, &items) {
            tracing::debug!(profile = %profile_id, error = %error, "V4 novel dependency delete note failed");
        }
    }
    // The library is saved by now, so an outbox that cannot be written must not fail the save.
    if let Err(error) = outbox::add(profile_id, &items) {
        tracing::warn!(profile = %profile_id, error = %error, "V4 desktop edit could not be queued");
        return Ok(());
    }
    wake_outbox(profile_id);
    Ok(())
}

/// Sends back the book positions kept here because they are further on than the ones that just
/// came, or the devices would stay apart until the next reading.
fn answer_with_further_positions(profile_id: &str, doc: &Value, records: &[V4WireRecord]) {
    let percent = |payload: &Value| {
        payload
            .get("progressPercent")
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
    };
    let came: HashMap<&str, f64> = records
        .iter()
        .filter(|record| record.entity_type == "book.progress" && !record.deleted)
        .map(|record| (record.entity_key.as_str(), percent(&record.payload)))
        .collect();
    if came.is_empty() {
        return;
    }
    let Some(device_id) = publishing_device_id(profile_id) else {
        return;
    };
    let now = now_ms();
    let mut items = export_document_to_v4(DOC_BOOKS, doc, &device_id, now);
    items.retain(|item| {
        item.entity_type == "book.progress"
            && came
                .get(item.entity_key.as_str())
                .is_some_and(|came| percent(&item.payload) > *came)
    });
    if items.is_empty() {
        return;
    }
    for item in &mut items {
        item.hlc = next_profile_hlc(profile_id, &device_id, now);
    }
    if let Err(error) = outbox::add(profile_id, &items) {
        tracing::warn!(profile = %profile_id, error = %error, "V4 book position could not be queued");
        return;
    }
    wake_outbox(profile_id);
}

/// The device this profile's edits are stamped with. Before its worker first starts, as after
/// opening the app with sync paused, only a profile that already caught up with a Core has one:
/// any other uploads its whole library when it first connects.
fn publishing_device_id(profile_id: &str) -> Option<String> {
    let mut devices = profile_devices()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(device_id) = devices.get(profile_id) {
        return Some(device_id.clone());
    }
    let cursors = std::fs::read_to_string(cursor_file_path().ok()?).ok()?;
    let cursors = serde_json::from_str::<V4DesktopCursorFile>(&cursors).ok()?;
    let suffix = format!("::{profile_id}");
    cursors
        .cursors
        .iter()
        .find(|(key, seq)| key.ends_with(&suffix) && **seq > 0)?;
    let device_id = crate::syncd_desktop::load_persisted_state().ok()?.device_id;
    if device_id.trim().is_empty() {
        return None;
    }
    devices.insert(profile_id.to_owned(), device_id.clone());
    Some(device_id)
}

fn wake_outbox(profile_id: &str) {
    let mut queues = publish_queues().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(sender) = queues.get(profile_id) {
        let _ = sender.send(());
        return;
    }
    let (sender, mut receiver) = mpsc::unbounded_channel::<()>();
    let _ = sender.send(());
    queues.insert(profile_id.to_owned(), sender);
    drop(queues);
    let profile_id = profile_id.to_owned();
    tauri::async_runtime::spawn(async move {
        while receiver.recv().await.is_some() {
            loop {
                while receiver.try_recv().is_ok() {}
                let conn = registry()
                    .lock()
                    .await
                    .connections
                    .get(&profile_id)
                    .cloned();
                // Paused or not connected yet: connecting sends what waits here.
                let Some(conn) = conn else { break };
                let Err(error) = send_outbox(&conn).await else {
                    break;
                };
                tracing::debug!(profile = %profile_id, error = %error, "V4 desktop edits wait for the Core");
                let _ = tokio::time::timeout(OUTBOX_RETRY_DELAY, receiver.recv()).await;
            }
        }
    });
}

async fn with_outbox<T: Send + 'static>(
    operation: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(operation)
        .await
        .map_err(|error| error.to_string())?
}

/// Sends every waiting edit of the profile, or fails with the first reason they have to wait.
async fn send_outbox(conn: &ActiveV4Connection) -> Result<(), String> {
    let turn = OUTBOX_SENDS
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .entry(conn.profile_id.clone())
        .or_default()
        .clone();
    let _turn = turn.lock().await;
    let profile = conn.profile_id.clone();
    for domain in with_outbox(move || outbox::domains(&profile)).await? {
        loop {
            let (profile, of) = (conn.profile_id.clone(), domain.clone());
            let items =
                with_outbox(move || outbox::batch(&profile, &of, OUTBOX_BATCH_ITEMS)).await?;
            if items.is_empty() {
                break;
            }
            let sent = push_v4_items(conn, &items).await;
            match &sent {
                Ok(()) => note_published(conn, &items),
                Err(error) if error.contains("HTTP 403") => {
                    // This domain was not shared with this computer; the others still go through.
                    tracing::warn!(profile = %conn.profile_id, domain = %domain, "V4 desktop edits are not allowed by the Core");
                    break;
                }
                Err(error)
                    if ["HTTP 400", "HTTP 413", "HTTP 422"]
                        .iter()
                        .any(|status| error.contains(status)) =>
                {
                    // Sending the same edits again would get the same answer.
                    tracing::warn!(profile = %conn.profile_id, domain = %domain, error = %error, "V4 desktop edits were refused and dropped");
                }
                Err(error) => return Err(error.clone()),
            }
            let profile = conn.profile_id.clone();
            with_outbox(move || outbox::remove(&profile, &items)).await?;
        }
    }
    Ok(())
}

/// The Core answered but did not take the edits; reaching it again is not the problem, and its
/// changes can still be read. A refused sign-in is, so that one stops the cycle.
fn outbox_failure_allows_receiving(error: &str) -> bool {
    error.contains("HTTP ") && !error.contains("HTTP 401")
}

/// Leaves out records a waiting local edit is newer than, so a catch-up does not undo an edit the
/// Core has yet to take. Once it does, the Core's copy is at least as new and applies normally.
fn records_behind_pending_edits_removed<'a>(
    profile_id: &str,
    records: &'a [V4WireRecord],
) -> std::borrow::Cow<'a, [V4WireRecord]> {
    let pending = match outbox::pending_times(profile_id) {
        Ok(pending) if !pending.is_empty() => pending,
        Ok(_) => return std::borrow::Cow::Borrowed(records),
        Err(error) => {
            tracing::debug!(profile = %profile_id, error = %error, "V4 desktop outbox could not be read");
            return std::borrow::Cow::Borrowed(records);
        }
    };
    let behind = |record: &V4WireRecord| {
        pending
            .get(&(
                record.domain.clone(),
                record.entity_type.clone(),
                record.entity_key.clone(),
            ))
            .is_some_and(|&waiting| waiting > (record.hlc.ts_ms, record.hlc.counter))
    };
    if !records.iter().any(behind) {
        return std::borrow::Cow::Borrowed(records);
    }
    std::borrow::Cow::Owned(
        records
            .iter()
            .filter(|record| !behind(record))
            .cloned()
            .collect(),
    )
}

fn note_published(conn: &ActiveV4Connection, items: &[V4IncomingItem]) {
    let deleted = |entity_type: &str| -> HashSet<String> {
        items
            .iter()
            .filter(|item| item.deleted && item.entity_type == entity_type)
            .map(|item| item.entity_key.clone())
            .collect()
    };
    forget_published_books(Some(&conn.profile_id), &deleted("book.work"));
    forget_published_novels(Some(&conn.profile_id), &deleted("novel.work"));
    let published = items
        .iter()
        .filter(|item| !item.deleted && item.entity_type == "book.work")
        .filter_map(|item| canonical_book_sha(&item.entity_key))
        .collect();
    schedule_book_asset_uploads(conn, published);
}

/// Forgets the edits waiting for the Core a profile is leaving.
pub fn clear_pending_edits(profile_id: &str) {
    if let Err(error) = outbox::clear(&profile_key(Some(profile_id))) {
        tracing::warn!(profile = %profile_id, error = %error, "V4 desktop outbox could not be cleared");
    }
}

fn library_state_key(profile_id: Option<&str>, domain: &str) -> String {
    format!("{}::{domain}", profile_key(profile_id))
}

/// Serializes every load/reconcile/apply/save operation for one profile and library domain.
pub fn with_library_state_lock<T>(
    profile_id: Option<&str>,
    domain: &str,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let key = library_state_key(profile_id, domain);
    let lock = {
        let mut locks = library_locks()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        locks
            .entry(key)
            .or_insert_with(|| Arc::new(StdMutex::new(())))
            .clone()
    };
    let _guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    operation()
}

/// Returns the current on-disk revision and marks this revision as loaded by the frontend.
pub fn note_library_loaded(profile_id: Option<&str>, domain: &str) -> u64 {
    let key = library_state_key(profile_id, domain);
    let mut revisions = library_revisions()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let entry = revisions.entry(key).or_default();
    entry.1 = entry.0;
    entry.0
}

/// True when a queued frontend document was read before a remote SQLite apply.
/// Production callers pass a revision token; this tokenless form only backs the revision tests.
#[cfg(test)]
pub fn frontend_write_is_stale(profile_id: Option<&str>, domain: &str) -> bool {
    frontend_write_is_stale_for_revision(profile_id, domain, None)
}

/// True when a queued frontend document was read at `expected_revision` (or without a revision
/// token) before a newer SQLite apply.
pub fn frontend_write_is_stale_for_revision(
    profile_id: Option<&str>,
    domain: &str,
    expected_revision: Option<u64>,
) -> bool {
    let revisions = library_revisions()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let entry = revisions.get(&library_state_key(profile_id, domain));
    match expected_revision {
        Some(expected) => entry.is_some_and(|(disk_revision, _)| *disk_revision > expected),
        None => entry
            .is_some_and(|(disk_revision, frontend_revision)| disk_revision > frontend_revision),
    }
}

/// Advances the monotonic remote-apply revision after a remote SQLite apply so any queued or
/// in-flight frontend write carrying an older revision token is rejected as stale. Frontend
/// saves do not advance the remote revision, so consecutive frontend saves from the same loaded
/// snapshot continue to succeed until a remote apply intervenes.
pub fn note_library_saved(profile_id: Option<&str>, domain: &str, frontend_write: bool) {
    let key = library_state_key(profile_id, domain);
    let mut revisions = library_revisions()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let entry = revisions.entry(key).or_default();
    if frontend_write {
        entry.1 = entry.0;
    } else {
        entry.0 = entry.0.saturating_add(1);
    }
}

fn profile_key(profile_id: Option<&str>) -> String {
    profile_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("main")
        .to_ascii_lowercase()
}

fn canonical_book_sha(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    (normalized.len() == 64
        && normalized
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)))
    .then_some(normalized)
}

fn book_sha(book: &Value) -> Option<String> {
    ["assetFingerprint", "fileSha256", "sha256"]
        .iter()
        .filter_map(|field| book.get(*field).and_then(Value::as_str))
        .find_map(canonical_book_sha)
}

fn novel_key(entry: &Value) -> Option<String> {
    let plugin_id = entry
        .get("source")
        .and_then(|source| source.get("pluginId"))
        .and_then(Value::as_str)
        .or_else(|| entry.get("pluginId").and_then(Value::as_str))
        .or_else(|| entry.get("sourceId").and_then(Value::as_str))?;
    let path = entry
        .get("path")
        .and_then(Value::as_str)
        .or_else(|| entry.get("url").and_then(Value::as_str))?;
    Some(canonical_work_key(plugin_id, path))
}

fn keyed_values(doc: &Value, primary: &str, legacy: Option<&str>) -> HashSet<String> {
    doc.get(primary)
        .and_then(Value::as_array)
        .or_else(|| {
            legacy
                .and_then(|key| doc.get(key))
                .and_then(Value::as_array)
        })
        .into_iter()
        .flatten()
        .filter_map(|row| {
            if primary == "books" {
                book_sha(row)
            } else {
                novel_key(row)
            }
        })
        .collect()
}

pub fn note_books_loaded_by_frontend(profile_id: Option<&str>, contents: &str) {
    let Ok(doc) = serde_json::from_str::<Value>(contents) else {
        return;
    };
    let profile = profile_key(profile_id);
    let keys = keyed_values(&doc, "books", None);
    loaded_books()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(profile.clone(), keys);
    let category_ids: HashSet<String> = doc
        .get("booksCategories")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|cat| cat.get("id").and_then(Value::as_str).map(str::to_owned))
        .collect();
    loaded_book_categories()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(profile, category_ids);
}

pub fn note_novels_loaded_by_frontend(profile_id: Option<&str>, contents: &str) {
    let Ok(doc) = serde_json::from_str::<Value>(contents) else {
        return;
    };
    let keys = keyed_values(&doc, "entries", Some("novels"));
    loaded_novels()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(profile_key(profile_id), keys);
}

fn row_identity(field: &str, row: &Value, id_field: &str) -> Option<String> {
    if let Some(id) = row
        .get(id_field)
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
    {
        return Some(id.to_owned());
    }
    let components = match field {
        "bookBookmarks" => json!([
            row.get("bookId"),
            row.get("savedAt"),
            row.get("location"),
            row.get("href"),
            row.get("progressPercent"),
            row.get("label")
        ]),
        "novelBookmarks" | "bookmarks" => json!([
            row.get("novelId"),
            row.get("chapterId"),
            row.get("savedAt"),
            row.get("locator"),
            row.get("label")
        ]),
        "history" => json!([
            row.get("novelId"),
            row.get("chapterId"),
            row.get("readAt"),
            row.get("locator")
        ]),
        "bookHistory" => json!([
            row.get("bookId"),
            row.get("readAtMs"),
            row.get("location"),
            row.get("href")
        ]),
        _ => return None,
    };
    serde_json::to_string(&components)
        .ok()
        .map(|key| format!("fallback:{field}:{key}"))
}

fn merge_array_rows(
    next: &mut Value,
    previous: &Value,
    field: &str,
    id_field: &str,
    allowed_ids: &HashSet<String>,
) {
    let Some(previous_rows) = previous.get(field).and_then(Value::as_array) else {
        return;
    };
    let next_rows = next
        .as_object_mut()
        .and_then(|root| root.get_mut(field))
        .and_then(Value::as_array_mut);
    if next_rows.is_none() {
        next.as_object_mut()
            .expect("library state must be object")
            .insert(field.into(), json!([]));
    }
    let next_rows = next
        .as_object_mut()
        .and_then(|root| root.get_mut(field))
        .and_then(Value::as_array_mut)
        .expect("array initialized");
    for row in previous_rows {
        let Some(id) = row_identity(field, row, id_field) else {
            continue;
        };
        if !allowed_ids.contains(&id) {
            continue;
        }
        if let Some(existing) = next_rows
            .iter_mut()
            .find(|entry| row_identity(field, entry, id_field).as_deref() == Some(id.as_str()))
        {
            *existing = row.clone();
        } else {
            next_rows.push(row.clone());
        }
    }
}

fn merge_book_assignments(next: &mut Value, previous: &Value, book_ids: &HashSet<String>) {
    let previous_assignments = previous
        .get("booksCategoryAssignments")
        .and_then(Value::as_object);
    let Some(previous_assignments) = previous_assignments else {
        return;
    };
    let target = next.as_object_mut().expect("library state must be object");
    if !target
        .get("booksCategoryAssignments")
        .is_some_and(Value::is_object)
    {
        target.insert("booksCategoryAssignments".into(), json!({}));
    }
    let assignments = target
        .get_mut("booksCategoryAssignments")
        .and_then(Value::as_object_mut)
        .expect("object initialized");
    let mut referenced_categories = HashSet::new();
    for book_id in book_ids {
        let Some(values) = previous_assignments.get(book_id).and_then(Value::as_array) else {
            continue;
        };
        referenced_categories.extend(values.iter().filter_map(Value::as_str).map(str::to_owned));
        let current = assignments
            .entry(book_id.clone())
            .or_insert_with(|| json!([]));
        let current = current
            .as_array_mut()
            .expect("category assignments are arrays");
        for category_id in values.iter().filter_map(Value::as_str) {
            if !current
                .iter()
                .any(|entry| entry.as_str() == Some(category_id))
            {
                current.push(json!(category_id));
            }
        }
    }
    merge_array_rows(
        next,
        previous,
        "booksCategories",
        "id",
        &referenced_categories,
    );
}

pub fn reconcile_frontend_book_write(
    profile_id: Option<&str>,
    previous_contents: Option<&str>,
    next_contents: &str,
) -> Result<String, String> {
    let mut next: Value = serde_json::from_str(next_contents).map_err(|error| error.to_string())?;
    if !next.is_object() {
        return Err("book library state must be an object".into());
    }
    let Some(previous_raw) = previous_contents else {
        let keys = keyed_values(&next, "books", None);
        let profile = profile_key(profile_id);
        loaded_books()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(profile.clone())
            .or_default()
            .extend(keys);
        let category_ids: HashSet<String> = next
            .get("booksCategories")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|cat| cat.get("id").and_then(Value::as_str).map(str::to_owned))
            .collect();
        loaded_book_categories()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(profile)
            .or_default()
            .extend(category_ids);
        return serde_json::to_string(&next).map_err(|error| error.to_string());
    };
    let previous: Value = serde_json::from_str(previous_raw).map_err(|error| error.to_string())?;
    let key = profile_key(profile_id);
    let loaded = loaded_books()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(&key)
        .cloned()
        .unwrap_or_default();
    let previous_rows = previous
        .get("books")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let next_keys = keyed_values(&next, "books", None);
    let mut restored_ids = HashSet::new();
    let next_books = next
        .as_object_mut()
        .and_then(|root| root.get_mut("books"))
        .and_then(Value::as_array_mut);
    if next_books.is_none() {
        next.as_object_mut()
            .unwrap()
            .insert("books".into(), json!([]));
    }
    let next_books = next
        .as_object_mut()
        .and_then(|root| root.get_mut("books"))
        .and_then(Value::as_array_mut)
        .unwrap();
    for book in &previous_rows {
        let Some(sha) = book_sha(book) else { continue };
        if loaded.contains(&sha) {
            continue;
        }
        let id = book
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        if let Some(existing) = next_books
            .iter_mut()
            .find(|entry| book_sha(entry).as_deref() == Some(sha.as_str()))
        {
            *existing = book.clone();
        } else if !next_keys.contains(&sha) {
            next_books.push(book.clone());
        }
        if !id.is_empty() {
            restored_ids.insert(id);
        }
    }
    for (field, id_field) in [
        ("bookProgress", "bookId"),
        ("bookBookmarks", "bookmarkId"),
        ("bookHighlights", "highlightId"),
        ("bookHistory", "historyId"),
    ] {
        if field == "bookHistory" || field == "bookHighlights" {
            if next.get(field).is_none() {
                if let Some(value) = previous.get(field) {
                    next.as_object_mut()
                        .unwrap()
                        .insert(field.into(), value.clone());
                }
                continue;
            }
        }
        let allowed = if id_field == "bookId" {
            restored_ids.clone()
        } else {
            previous
                .get(field)
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter(|row| {
                    row.get("bookId")
                        .and_then(Value::as_str)
                        .is_some_and(|id| restored_ids.contains(id))
                })
                .filter_map(|row| row_identity(field, row, id_field))
                .collect()
        };
        merge_array_rows(&mut next, &previous, field, id_field, &allowed);
    }
    merge_book_assignments(&mut next, &previous, &restored_ids);
    let loaded_categories = loaded_book_categories()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(&key)
        .cloned()
        .unwrap_or_default();
    let restored_book_category_ids: HashSet<String> = previous
        .get("booksCategoryAssignments")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter(|(book_id, _)| restored_ids.contains(*book_id))
        .flat_map(|(_, cats)| cats.as_array().into_iter().flatten())
        .filter_map(|cat_id| cat_id.as_str().map(str::to_owned))
        .collect();
    let preserve_category_ids: HashSet<String> = previous
        .get("booksCategories")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|cat| cat.get("id").and_then(Value::as_str).map(str::to_owned))
        .filter(|id| !loaded_categories.contains(id) || restored_book_category_ids.contains(id))
        .collect();
    merge_array_rows(
        &mut next,
        &previous,
        "booksCategories",
        "id",
        &preserve_category_ids,
    );
    let next_category_ids: HashSet<String> = next
        .get("booksCategories")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|cat| cat.get("id").and_then(Value::as_str).map(str::to_owned))
        .collect();
    {
        let mut categories_map = loaded_book_categories()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let entry = categories_map.entry(key.clone()).or_default();
        entry.retain(|id| next_category_ids.contains(id));
        entry.extend(next_category_ids);
    }
    let previous_keys = keyed_values(&previous, "books", None);
    let added = keyed_values(&next, "books", None)
        .difference(&previous_keys)
        .cloned()
        .collect::<HashSet<_>>();
    loaded_books()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .entry(key)
        .or_default()
        .extend(added);
    serde_json::to_string(&next).map_err(|error| error.to_string())
}

fn bookmarked_novel_chapter_ids(doc: &Value) -> HashSet<String> {
    doc.get("bookmarks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.get("chapterId").and_then(Value::as_str))
        .map(str::to_owned)
        .collect()
}

/// The novels screen persists chapters without the fields only sync writes (`chapterNumber`,
/// `isBookmarked`, `progress`) and may save an unknown `releaseTime` as null. Without them
/// every chapter a sync apply touched would look edited and be republished with a fresh clock,
/// which also reverts a chapter bookmark made on another device. Keep the stored values unless
/// the screen changed them; a bookmark the screen added or removed still wins.
fn carry_sync_only_novel_chapter_fields(next: &mut Value, previous: &Value) {
    let Some(previous_chapters) = previous.get("chapters").and_then(Value::as_array) else {
        return;
    };
    let previous_by_id: HashMap<&str, &Map<String, Value>> = previous_chapters
        .iter()
        .filter_map(|chapter| Some((chapter.get("id")?.as_str()?, chapter.as_object()?)))
        .collect();
    if previous_by_id.is_empty() {
        return;
    }
    let previous_bookmarks = bookmarked_novel_chapter_ids(previous);
    let next_bookmarks = bookmarked_novel_chapter_ids(next);
    let Some(next_chapters) = next.get_mut("chapters").and_then(Value::as_array_mut) else {
        return;
    };
    for chapter in next_chapters {
        let Some(chapter) = chapter.as_object_mut() else {
            continue;
        };
        let Some(id) = chapter.get("id").and_then(Value::as_str).map(str::to_owned) else {
            continue;
        };
        let Some(stored) = previous_by_id.get(id.as_str()) else {
            continue;
        };
        for field in ["chapterNumber", "progress", "resetAt"] {
            if !chapter.contains_key(field) {
                if let Some(value) = stored.get(field) {
                    chapter.insert(field.to_owned(), value.clone());
                }
            }
        }
        if chapter.get("releaseTime").is_none_or(Value::is_null) {
            if let Some(value) = stored.get("releaseTime").filter(|value| value.is_number()) {
                chapter.insert("releaseTime".to_owned(), value.clone());
            }
        }
        if !chapter.contains_key("isBookmarked") && !chapter.contains_key("bookmark") {
            let was_saved = previous_bookmarks.contains(&id);
            let is_saved = next_bookmarks.contains(&id);
            if was_saved != is_saved {
                chapter.insert("isBookmarked".to_owned(), Value::Bool(is_saved));
            } else if let Some(value) = stored
                .get("isBookmarked")
                .filter(|value| value.is_boolean())
            {
                chapter.insert("isBookmarked".to_owned(), value.clone());
            }
        }
    }
}

pub fn reconcile_frontend_novel_write(
    profile_id: Option<&str>,
    previous_contents: Option<&str>,
    next_contents: &str,
) -> Result<String, String> {
    let mut next: Value = serde_json::from_str(next_contents).map_err(|error| error.to_string())?;
    if !next.is_object() {
        return Err("novel library state must be an object".into());
    }
    let Some(previous_raw) = previous_contents else {
        let keys = keyed_values(&next, "entries", Some("novels"));
        loaded_novels()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(profile_key(profile_id))
            .or_default()
            .extend(keys);
        return serde_json::to_string(&next).map_err(|error| error.to_string());
    };
    let previous: Value = serde_json::from_str(previous_raw).map_err(|error| error.to_string())?;
    let key = profile_key(profile_id);
    let loaded = loaded_novels()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(&key)
        .cloned()
        .unwrap_or_default();
    let previous_entries = previous
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| previous.get("novels").and_then(Value::as_array))
        .cloned()
        .unwrap_or_default();
    let previous_keys = keyed_values(&previous, "entries", Some("novels"));
    let next_keys = keyed_values(&next, "entries", Some("novels"));
    let next_entries = next
        .as_object_mut()
        .and_then(|root| root.get_mut("entries"))
        .and_then(Value::as_array_mut);
    if next_entries.is_none() {
        next.as_object_mut()
            .unwrap()
            .insert("entries".into(), json!([]));
    }
    let next_entries = next
        .as_object_mut()
        .and_then(|root| root.get_mut("entries"))
        .and_then(Value::as_array_mut)
        .unwrap();
    let mut restored_ids = HashSet::new();
    for entry in &previous_entries {
        let Some(work_key) = novel_key(entry) else {
            continue;
        };
        if loaded.contains(&work_key) {
            continue;
        }
        let id = entry
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        if let Some(existing) = next_entries
            .iter_mut()
            .find(|value| novel_key(value).as_deref() == Some(work_key.as_str()))
        {
            *existing = entry.clone();
        } else if !next_keys.contains(&work_key) {
            next_entries.push(entry.clone());
        }
        if !id.is_empty() {
            restored_ids.insert(id);
        }
    }
    for field in ["chapters", "progress", "bookmarks", "history"] {
        let id_field = if field == "chapters" {
            "id"
        } else if field == "bookmarks" {
            "syncId"
        } else if field == "history" {
            "historyId"
        } else {
            "novelId"
        };
        let allowed: HashSet<String> = previous
            .get(field)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|row| {
                row.get("novelId")
                    .and_then(Value::as_str)
                    .is_some_and(|id| restored_ids.contains(id))
            })
            .filter_map(|row| row_identity(field, row, id_field))
            .collect();
        merge_array_rows(&mut next, &previous, field, id_field, &allowed);
    }
    carry_sync_only_novel_chapter_fields(&mut next, &previous);
    let added = keyed_values(&next, "entries", Some("novels"))
        .difference(&previous_keys)
        .cloned()
        .collect::<HashSet<_>>();
    loaded_novels()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .entry(key)
        .or_default()
        .extend(added);
    serde_json::to_string(&next).map_err(|error| error.to_string())
}

pub async fn is_profile_active(profile_id: Option<&str>) -> bool {
    registry()
        .lock()
        .await
        .connections
        .contains_key(&profile_key(profile_id))
}

/// Stops the V4 worker for a profile. Its loop exits once the connection is gone.
pub async fn stop_local_worker(profile_id: &str) {
    let profile_id = profile_key(Some(profile_id));
    registry().lock().await.connections.remove(&profile_id);
    cancel_profile_asset_transfers(&profile_id);
}

fn forget_published_books(profile_id: Option<&str>, hashes: &HashSet<String>) {
    if let Some(loaded) = loaded_books()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get_mut(&profile_key(profile_id))
    {
        for hash in hashes {
            loaded.remove(hash);
        }
    }
}

fn forget_published_novels(profile_id: Option<&str>, keys: &HashSet<String>) {
    if let Some(loaded) = loaded_novels()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get_mut(&profile_key(profile_id))
    {
        for key in keys {
            loaded.remove(key);
        }
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct V4DesktopCursorFile {
    cursors: HashMap<String, i64>,
    #[serde(default)]
    novel_category_repairs: HashSet<String>,
    #[serde(default)]
    novel_progress_repairs: HashSet<String>,
}

fn cursor_file_path() -> Result<PathBuf, String> {
    Ok(desktop_state_dir().join("sync-v4-desktop-cursors.json"))
}

async fn load_cursor(key: &str) -> i64 {
    let _guard = cursor_lock().lock().await;
    let Ok(path) = cursor_file_path() else {
        return 0;
    };
    let Ok(raw) = tokio::fs::read_to_string(&path).await else {
        return 0;
    };
    serde_json::from_str::<V4DesktopCursorFile>(&raw)
        .ok()
        .and_then(|file| file.cursors.get(key).copied())
        .unwrap_or(0)
}

async fn save_cursor(key: &str, seq: i64) {
    let _guard = cursor_lock().lock().await;
    let Ok(path) = cursor_file_path() else { return };
    let mut file = tokio::fs::read_to_string(&path)
        .await
        .ok()
        .and_then(|raw| serde_json::from_str::<V4DesktopCursorFile>(&raw).ok())
        .unwrap_or_default();
    file.cursors.insert(key.to_string(), seq);
    if let Some(parent) = path.parent() {
        let _ = tokio::fs::create_dir_all(parent).await;
    }
    if let Ok(encoded) = serde_json::to_vec_pretty(&file) {
        let tmp = path.with_extension("json.tmp");
        if tokio::fs::write(&tmp, &encoded).await.is_ok() {
            let _ = tokio::fs::rename(&tmp, &path).await;
        }
    }
}

async fn novel_category_repair_done(key: &str) -> bool {
    let _guard = cursor_lock().lock().await;
    let Ok(path) = cursor_file_path() else {
        return false;
    };
    tokio::fs::read_to_string(path)
        .await
        .ok()
        .and_then(|raw| serde_json::from_str::<V4DesktopCursorFile>(&raw).ok())
        .is_some_and(|file| file.novel_category_repairs.contains(key))
}

async fn mark_novel_category_repair_done(key: &str) -> Result<(), String> {
    let _guard = cursor_lock().lock().await;
    let path = cursor_file_path()?;
    let raw = tokio::fs::read_to_string(&path)
        .await
        .map_err(|error| error.to_string())?;
    let mut file: V4DesktopCursorFile =
        serde_json::from_str(&raw).map_err(|error| error.to_string())?;
    file.novel_category_repairs.insert(key.to_owned());
    let encoded = serde_json::to_string_pretty(&file).map_err(|error| error.to_string())?;
    crate::write_text_file_atomic(&path, &encoded)
}

async fn novel_progress_repair_done(key: &str) -> bool {
    let _guard = cursor_lock().lock().await;
    let Ok(path) = cursor_file_path() else {
        return false;
    };
    tokio::fs::read_to_string(path)
        .await
        .ok()
        .and_then(|raw| serde_json::from_str::<V4DesktopCursorFile>(&raw).ok())
        .is_some_and(|file| file.novel_progress_repairs.contains(key))
}

async fn mark_novel_progress_repair_done(key: &str) -> Result<(), String> {
    let _guard = cursor_lock().lock().await;
    let path = cursor_file_path()?;
    let raw = tokio::fs::read_to_string(&path)
        .await
        .map_err(|error| error.to_string())?;
    let mut file: V4DesktopCursorFile =
        serde_json::from_str(&raw).map_err(|error| error.to_string())?;
    file.novel_progress_repairs.insert(key.to_owned());
    let encoded = serde_json::to_string_pretty(&file).map_err(|error| error.to_string())?;
    crate::write_text_file_atomic(&path, &encoded)
}

fn build_local_v4_client() -> Result<reqwest::Client, String> {
    crate::ensure_process_rustls_crypto_provider();
    reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .build()
        .map_err(|err| err.to_string())
}

fn apply_v4_headers(req: reqwest::RequestBuilder, access_token: &str) -> reqwest::RequestBuilder {
    req.header("Authorization", format!("Bearer {access_token}"))
        .header(CLIENT_VERSION_HEADER.as_str(), CURRENT_CLIENT_VERSION)
        .header(CLIENT_PROTOCOL_HEADER.as_str(), "4")
        .header(SYNC_FEATURES_HEADER.as_str(), FRAGMENT_IDENTITY_FEATURE)
}

const DESKTOP_V4_DOMAINS: &str = "novels,books,extensions,preferences";
const V4_PAGE_LIMIT: usize = 2000;
const V4_BULK_GZIP_THRESHOLD_BYTES: usize = 4096;
const SSE_CURSOR_FLUSH_INTERVAL: Duration = Duration::from_secs(5);
const SSE_CURSOR_FLUSH_RELEVANT_BATCH: usize = 25;

fn is_desktop_handled_domain(domain: &str) -> bool {
    matches!(domain, "novels" | "books" | "extensions" | "preferences")
}

/// Comics are not written here: this Core or, on a joined computer, the window does it. A bulk commit does not say what it holds, so it counts.
fn stream_event_may_change_comics(event: &str, record: Option<&V4WireRecord>) -> bool {
    match event {
        "delta" => record.is_some_and(|record| {
            record.domain == "comics"
                || (record.domain == "extensions" && record.entity_key.starts_with("comic:"))
        }),
        "bulk_committed" | "catchup_required" => true,
        _ => false,
    }
}

/// The profiles announced within the last interval, and whether more changed since.
fn comic_announcements() -> &'static StdMutex<HashMap<String, bool>> {
    static ANNOUNCEMENTS: OnceLock<StdMutex<HashMap<String, bool>>> = OnceLock::new();
    ANNOUNCEMENTS.get_or_init(|| StdMutex::new(HashMap::new()))
}

/// The first change is announced at once, later ones when the interval ends.
fn comic_change_starts_interval(profile_id: &str) -> bool {
    let mut announcements = comic_announcements()
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    match announcements.get_mut(profile_id) {
        Some(changed_again) => {
            *changed_again = true;
            false
        }
        None => {
            announcements.insert(profile_id.to_string(), false);
            true
        }
    }
}

/// Whether changes came during the interval that ended, which starts another one.
fn comic_interval_continues(profile_id: &str) -> bool {
    let mut announcements = comic_announcements()
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    if let Some(changed_again @ true) = announcements.get_mut(profile_id) {
        *changed_again = false;
        return true;
    }
    announcements.remove(profile_id);
    false
}

fn announce_comic_change(app: &AppHandle, profile_id: &str) {
    if !comic_change_starts_interval(profile_id) {
        return;
    }
    let (app, profile_id) = (app.clone(), profile_id.to_string());
    tokio::spawn(async move {
        loop {
            let _ = app.emit(
                EVENT_COMIC_LIBRARY_CHANGED,
                json!({ "localProfileId": profile_id }),
            );
            tokio::time::sleep(COMIC_ANNOUNCE_INTERVAL).await;
            if !comic_interval_continues(&profile_id) {
                break;
            }
        }
    });
}

fn build_snapshot_url(base_url: &str, after_seq: Option<i64>, as_of_seq: Option<i64>) -> String {
    let mut url = format!(
        "{base_url}/v4/snapshot?domains={DESKTOP_V4_DOMAINS}&includeTombstones=true&limit={V4_PAGE_LIMIT}"
    );
    if let Some(after) = after_seq {
        url.push_str(&format!("&afterSeq={after}"));
    }
    if let Some(as_of) = as_of_seq {
        url.push_str(&format!("&asOfSeq={as_of}"));
    }
    url
}

fn build_changes_url(base_url: &str, since_seq: i64) -> String {
    format!(
        "{base_url}/v4/changes?sinceSeq={since_seq}&limit={V4_PAGE_LIMIT}&domains={DESKTOP_V4_DOMAINS}"
    )
}

fn build_bulk_request_body(
    chunk: &[V4IncomingItem],
    final_batch: bool,
) -> Result<(Vec<u8>, bool), String> {
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;

    let raw = serde_json::to_vec(&json!({
        "items": chunk,
        "finalBatch": final_batch,
    }))
    .map_err(|err| err.to_string())?;

    if raw.len() > V4_BULK_GZIP_THRESHOLD_BYTES {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
        if encoder.write_all(&raw).is_ok() {
            if let Ok(compressed) = encoder.finish() {
                if compressed.len() < raw.len() {
                    return Ok((compressed, true));
                }
            }
        }
    }
    Ok((raw, false))
}

async fn post_bulk_chunks(
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    items: &[V4IncomingItem],
    context: &str,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let chunks: Vec<&[V4IncomingItem]> = items.chunks(15_000).collect();
    let total = chunks.len();
    let url = format!("{}/v4/sync/bulk", conn.base_url);
    for (idx, chunk) in chunks.into_iter().enumerate() {
        let final_batch = idx + 1 == total;
        let (body, gzipped) = build_bulk_request_body(chunk, final_batch)?;
        let mut req = apply_v4_headers(client.post(&url), &conn.access_token)
            .header("Content-Type", "application/json");
        if gzipped {
            req = req.header("Content-Encoding", "gzip");
        }
        let resp = req.body(body).send().await.map_err(|err| err.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("{context}: HTTP {}", resp.status()));
        }
    }
    Ok(())
}

struct SseCursorFlusher {
    last_saved: i64,
    latest: i64,
    pending_relevant: usize,
    last_flush: std::time::Instant,
}

impl SseCursorFlusher {
    fn new(initial_seq: i64) -> Self {
        Self {
            last_saved: initial_seq,
            latest: initial_seq,
            pending_relevant: 0,
            last_flush: std::time::Instant::now(),
        }
    }

    fn note_seen(&mut self, seq: i64, relevant: bool) {
        if seq > self.latest {
            self.latest = seq;
        }
        if relevant {
            self.pending_relevant += 1;
        }
    }

    fn should_flush(&self) -> bool {
        if self.latest <= self.last_saved {
            return false;
        }
        self.pending_relevant >= SSE_CURSOR_FLUSH_RELEVANT_BATCH
            || (self.pending_relevant > 0 && self.last_flush.elapsed() >= SSE_CURSOR_FLUSH_INTERVAL)
            || self.last_flush.elapsed() >= SSE_CURSOR_FLUSH_INTERVAL * 3
    }

    fn mark_saved(&mut self, seq: i64) {
        self.last_saved = self.last_saved.max(seq);
        self.latest = self.latest.max(seq);
        self.pending_relevant = 0;
        self.last_flush = std::time::Instant::now();
    }

    async fn flush(&mut self, cursor_key: &str) {
        if self.latest > self.last_saved {
            save_cursor(cursor_key, self.latest).await;
            self.mark_saved(self.latest);
        }
    }
}

/// Registers the V4 session for `profile_id` and spawns at most one live SSE worker. The session is
/// this desktop's own Core, or another computer's Core the profile joined (`tls_cert_sha256` set).
pub async fn start_local_worker(
    app: AppHandle,
    profile_id: String,
    base_url: String,
    access_token: String,
    device_id: String,
    tls_cert_sha256: Option<String>,
) {
    let profile_id = profile_key(Some(&profile_id));
    let normalized_base = base_url.trim_end_matches('/').to_string();
    let conn = ActiveV4Connection {
        profile_id: profile_id.clone(),
        base_url: normalized_base,
        access_token,
        device_id,
        tls_cert_sha256,
    };
    profile_devices()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(profile_id.clone(), conn.device_id.clone());

    let should_spawn = {
        let mut reg = registry().lock().await;
        if !reg.connections.contains_key(&profile_id) {
            reset_profile_asset_transfers(&profile_id);
        }
        reg.connections.insert(profile_id.clone(), conn);
        reg.running_workers.insert(profile_id.clone())
    };

    if !should_spawn {
        return;
    }

    // Catch up on book files and covers that never reached the Core (written offline, before
    // V4, or after a failed upload).
    let catch_up_app = app.clone();
    let catch_up_profile = profile_id.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) =
            fill_missing_book_cover_metadata(&catch_up_app, Some(&catch_up_profile)).await
        {
            tracing::warn!(profile = %catch_up_profile, error = %error, "V4 book cover fingerprint pass failed");
        }
        let conn = registry()
            .lock()
            .await
            .connections
            .get(&catch_up_profile)
            .cloned();
        if let Some(conn) = conn {
            schedule_all_book_asset_uploads(&conn);
        }
    });

    tauri::async_runtime::spawn(async move {
        run_profile_v4_loop(app, profile_id).await;
    });
}

async fn run_profile_v4_loop(app: AppHandle, profile_id: String) {
    loop {
        let conn = {
            let reg = registry().lock().await;
            reg.connections.get(&profile_id).cloned()
        };
        let Some(conn) = conn else {
            break;
        };

        let Ok(client) = conn.http_client() else {
            tokio::time::sleep(RECONNECT_DELAY).await;
            continue;
        };

        let result = sync_and_stream_once(&app, &client, &conn).await;
        if let Err(err) = &result {
            tracing::debug!(profile = %conn.profile_id, error = %err, "V4 desktop SSE loop reconnecting");
        }
        // A newer session may have replaced this one while it ran; only the current one reports.
        let current = registry()
            .lock()
            .await
            .connections
            .get(&profile_id)
            .is_some_and(|active| active.base_url == conn.base_url);
        if current && conn.tls_cert_sha256.is_some() {
            crate::syncd_replication::note_joined_v4_worker_stopped(
                &app,
                &profile_id,
                result
                    .err()
                    .unwrap_or_else(|| "V4 event stream ended.".to_string()),
            )
            .await;
        }
        tokio::time::sleep(RECONNECT_DELAY).await;
    }

    let mut reg = registry().lock().await;
    reg.running_workers.remove(&profile_id);
}

async fn sync_and_stream_once(
    app: &AppHandle,
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
) -> Result<(), String> {
    // Pausing or leaving the profile flips this, which ends the open event stream right away
    // instead of letting it apply changes until the Core drops the connection.
    let mut stopped = profile_asset_transfer_cancellation_receiver(&conn.profile_id);
    if *stopped.borrow() {
        return Ok(());
    }
    // Edits made while disconnected go first. One the Core keeps refusing must not stop this
    // computer from receiving: it waits for the background sender, and the catch-up leaves the
    // records it changed alone until then.
    if let Err(error) = send_outbox(conn).await {
        if !outbox_failure_allows_receiving(&error) {
            return Err(error);
        }
        tracing::warn!(profile = %conn.profile_id, error = %error, "V4 desktop edits wait while changes keep coming in");
        wake_outbox(&conn.profile_id);
    }

    let cursor_key = format!("{}::{}", conn.base_url, conn.profile_id);
    let mut cursor = load_cursor(&cursor_key).await;
    let mut full_snapshot_applied = cursor == 0;

    // 1. Initial sync or incremental catch-up.
    if cursor == 0 {
        cursor = run_initial_desktop_merge(app, client, conn, true).await?;
        save_cursor(&cursor_key, cursor).await;
    } else {
        match pull_changes_paged(app, client, conn, cursor).await {
            Ok(next_seq) => {
                cursor = next_seq;
                save_cursor(&cursor_key, cursor).await;
            }
            Err(err) if err == "REPLAY_EXPIRED" => {
                cursor = run_initial_desktop_merge(app, client, conn, false).await?;
                save_cursor(&cursor_key, cursor).await;
                full_snapshot_applied = true;
            }
            Err(err) => return Err(err),
        }
    }

    schedule_all_book_asset_uploads(conn);
    schedule_synced_book_asset_downloads(app, client, conn);
    seed_existing_novel_category_assignments(app, conn).await;

    // A persisted cursor can predate the novel folder projection. An ordinary full snapshot
    // already projects those records, so only incremental upgrades need the additional read.
    if !novel_category_repair_done(&cursor_key).await {
        let repair = if full_snapshot_applied {
            Ok(())
        } else {
            repair_novel_categories_from_snapshot(app, client, conn, cursor).await
        };
        match repair {
            Ok(()) => {
                if let Err(error) = mark_novel_category_repair_done(&cursor_key).await {
                    tracing::warn!(profile = %conn.profile_id, error = %error, "V4 novel category repair marker could not be persisted");
                }
            }
            Err(error) => {
                tracing::warn!(profile = %conn.profile_id, error = %error, "V4 novel category repair failed; regular replication will continue");
            }
        }
    }

    if !novel_progress_repair_done(&cursor_key).await {
        let repair = if full_snapshot_applied || cursor <= 0 {
            Ok(())
        } else {
            repair_novel_progress_from_snapshot(app, client, conn, cursor).await
        };
        match repair {
            Ok(()) => {
                if let Err(error) = mark_novel_progress_repair_done(&cursor_key).await {
                    tracing::warn!(profile = %conn.profile_id, error = %error, "V4 novel progress repair marker could not be persisted");
                }
            }
            Err(error) => {
                tracing::warn!(profile = %conn.profile_id, error = %error, "V4 novel progress repair failed; regular replication will continue");
            }
        }
    }

    // 2. Persistent SSE stream (`/v4/events?sinceSeq=...`).
    let url = format!("{}/v4/events?sinceSeq={cursor}", conn.base_url);
    let resp = apply_v4_headers(client.get(&url), &conn.access_token)
        .header("Accept", "text/event-stream")
        .header("Last-Event-ID", cursor.to_string())
        .send()
        .await
        .map_err(|err| err.to_string())?;

    if resp.status() == reqwest::StatusCode::GONE {
        let next_seq = run_initial_desktop_merge(app, client, conn, false).await?;
        save_cursor(&cursor_key, next_seq).await;
        return Ok(());
    }
    if !resp.status().is_success() {
        return Err(format!("V4 SSE rejected with HTTP {}", resp.status()));
    }
    if conn.tls_cert_sha256.is_some() {
        crate::syncd_replication::note_joined_v4_worker_live(app, &conn.profile_id).await;
        // The catch-up above leaves comics out, so what changed while disconnected is looked for now.
        announce_comic_change(app, &conn.profile_id);
    }

    let mut stream = resp.bytes_stream();
    let mut line_buf = String::new();
    let mut event_name = String::from("message");
    let mut data_buf = String::new();
    let mut flusher = SseCursorFlusher::new(cursor);

    let stream_res: Result<(), String> = async {
        loop {
            let chunk = tokio::select! {
                chunk = stream.next() => chunk,
                _ = stopped.wait_for(|stop| *stop) => None,
            };
            let Some(chunk) = chunk else { break };
            let bytes = chunk.map_err(|err| err.to_string())?;
            let text = String::from_utf8_lossy(&bytes);
            line_buf.push_str(&text);
            let mut comics_changed = false;

            while let Some(nl) = line_buf.find('\n') {
                let line = line_buf[..nl].trim_end_matches('\r').to_string();
                line_buf.drain(..=nl);

                if line.is_empty() {
                    if !data_buf.is_empty() {
                        let payload = std::mem::take(&mut data_buf);
                        let ev = std::mem::replace(&mut event_name, String::from("message"));
                        match ev.as_str() {
                            "delta" => {
                                if let Ok(record) = serde_json::from_str::<V4WireRecord>(&payload) {
                                    if record.server_seq > cursor {
                                        comics_changed |=
                                            stream_event_may_change_comics(&ev, Some(&record));
                                        let relevant = is_desktop_handled_domain(&record.domain);
                                        if relevant {
                                            apply_remote_records_to_sqlite(
                                                app,
                                                &conn.profile_id,
                                                &[record.clone()],
                                                false,
                                            )?;
                                        }
                                        cursor = record.server_seq;
                                        flusher.note_seen(cursor, relevant);
                                        if flusher.should_flush() {
                                            flusher.flush(&cursor_key).await;
                                        }
                                    }
                                }
                            }
                            "bulk_committed" | "catchup_required" => {
                                comics_changed |= stream_event_may_change_comics(&ev, None);
                                match pull_changes_paged(app, client, conn, cursor).await {
                                    Ok(next_seq) => {
                                        cursor = next_seq;
                                        save_cursor(&cursor_key, cursor).await;
                                        flusher.mark_saved(cursor);
                                    }
                                    Err(err) if err == "REPLAY_EXPIRED" => {
                                        cursor =
                                            run_initial_desktop_merge(app, client, conn, false)
                                                .await?;
                                        save_cursor(&cursor_key, cursor).await;
                                        flusher.mark_saved(cursor);
                                    }
                                    Err(err) => return Err(err),
                                }
                            }
                            _ => {}
                        }
                    }
                } else if let Some(ev) = line.strip_prefix("event:") {
                    event_name = ev.trim().to_string();
                } else if let Some(data) = line.strip_prefix("data:") {
                    if !data_buf.is_empty() {
                        data_buf.push('\n');
                    }
                    data_buf.push_str(data.trim_start());
                }
            }
            if comics_changed {
                announce_comic_change(app, &conn.profile_id);
            }
            // Heartbeats also wake the asset lane so files can appear without a record change.
            schedule_synced_book_asset_downloads(app, client, conn);
        }
        Ok(())
    }
    .await;

    flusher.flush(&cursor_key).await;
    stream_res
}

async fn run_initial_desktop_merge(
    app: &AppHandle,
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    true_initial_sync: bool,
) -> Result<i64, String> {
    // Seed truly new profiles at baseline HLC 1, so real edits from other devices win.
    // Replay recovery must pull the snapshot without re-uploading old local state.
    let mut local_items = Vec::new();
    if true_initial_sync {
        if let Ok(novels_path) = resolve_novels_path(app, &conn.profile_id) {
            if let Ok(Some(raw)) = library_sqlite::load(&novels_path) {
                if let Ok(doc) = serde_json::from_str::<Value>(&raw) {
                    local_items.extend(export_desktop_novels_to_v4(&doc, &conn.device_id, 1));
                }
            }
        }
        if let Ok(books_path) = book_library_state_path_for_profile(Some(&conn.profile_id)) {
            if let Ok(Some(raw)) = library_sqlite::load(&books_path) {
                if let Ok(doc) = serde_json::from_str::<Value>(&raw) {
                    local_items.extend(export_desktop_books_to_v4(&doc, &conn.device_id, 1));
                }
            }
        }
        let local_books_doc = book_library_state_path_for_profile(Some(&conn.profile_id))
            .ok()
            .and_then(|path| library_sqlite::load(&path).ok().flatten())
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
        let local_novels_doc = resolve_novels_path(app, &conn.profile_id)
            .ok()
            .and_then(|path| library_sqlite::load(&path).ok().flatten())
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
        if let (Some(books_doc), Some(novels_doc)) =
            (local_books_doc.as_ref(), local_novels_doc.as_ref())
        {
            local_items.extend(export_desktop_novel_category_items(
                books_doc,
                novels_doc,
                &conn.device_id,
                1,
            ));
        }
        for document in [DOC_NOVEL_EXTENSIONS, DOC_NOVEL_PLUGIN_SETTINGS] {
            if let Some(doc) = resolve_novel_json_path(app, &conn.profile_id, document)
                .ok()
                .and_then(|path| std::fs::read_to_string(path).ok())
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            {
                local_items.extend(export_document_to_v4(document, &doc, &conn.device_id, 1));
            }
        }
        for (counter, item) in local_items.iter_mut().enumerate() {
            item.hlc = Hlc::new(1, counter as i64, &conn.device_id);
        }
    }

    post_bulk_chunks(client, conn, &local_items, "V4 desktop bulk upload failed").await?;

    // Pull paginated merged snapshot for desktop-handled domains and apply directly into library_sqlite.
    let mut after_seq: Option<i64> = None;
    let mut as_of_seq: Option<i64> = None;
    let mut all_records = Vec::new();
    loop {
        let snap_url = build_snapshot_url(&conn.base_url, after_seq, as_of_seq);
        let resp = apply_v4_headers(client.get(&snap_url), &conn.access_token)
            .send()
            .await
            .map_err(|err| err.to_string())?;
        if !resp.status().is_success() {
            return Err(format!(
                "V4 desktop snapshot failed: HTTP {}",
                resp.status()
            ));
        }
        let snapshot: V4SnapshotResponse = resp.json().await.map_err(|err| err.to_string())?;
        let pinned_seq = *as_of_seq.get_or_insert(snapshot.server_seq);
        all_records.extend(snapshot.records);
        if snapshot.has_more && snapshot.next_after_seq > after_seq.unwrap_or(0) {
            after_seq = Some(snapshot.next_after_seq);
            continue;
        }
        apply_remote_records_to_sqlite(app, &conn.profile_id, &all_records, true_initial_sync)?;
        return Ok(pinned_seq);
    }
}

async fn seed_existing_novel_category_assignments(app: &AppHandle, conn: &ActiveV4Connection) {
    let pair = with_library_state_lock(Some(&conn.profile_id), DOC_BOOKS, || {
        let books_path = book_library_state_path_for_profile(Some(&conn.profile_id))?;
        let novels_path = resolve_novels_path(app, &conn.profile_id)?;
        let Some(books_raw) = library_sqlite::load(&books_path)? else {
            return Ok(None);
        };
        let Some(novels_raw) = library_sqlite::load(&novels_path)? else {
            return Ok(None);
        };
        let mut books_doc: Value =
            serde_json::from_str(&books_raw).map_err(|error| error.to_string())?;
        let novels_doc: Value =
            serde_json::from_str(&novels_raw).map_err(|error| error.to_string())?;
        let repaired = reconcile_desktop_novel_category_assignment_ids(&mut books_doc, &novels_doc);
        if repaired {
            let encoded = serde_json::to_string(&books_doc).map_err(|error| error.to_string())?;
            library_sqlite::save(&books_path, &encoded)?;
            note_library_saved(Some(&conn.profile_id), DOC_BOOKS, false);
            let _ = app.emit(
                V4_EVENT_LIBRARY_UPDATED,
                json!({ "profileId": conn.profile_id.as_str(), "domain": DOC_BOOKS }),
            );
        }
        Ok(Some((books_doc, novels_doc, repaired)))
    });
    let Ok(Some((books_doc, novels_doc, repaired))) = pair else {
        return;
    };
    let mut items = export_desktop_novel_category_items(
        &books_doc,
        &novels_doc,
        &conn.device_id,
        if repaired { now_ms() } else { 1 },
    );
    if items.is_empty() {
        return;
    }
    if repaired {
        let now = now_ms();
        restamp_repaired_novel_category_items(&conn.profile_id, &conn.device_id, now, &mut items);
    }
    if let Err(error) = push_v4_items(conn, &items).await {
        tracing::debug!(profile = %conn.profile_id, error = %error, "V4 existing novel category assignments could not be seeded");
    }
}

async fn fetch_novel_category_repair_records(
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    as_of_seq: i64,
) -> Result<Vec<V4WireRecord>, String> {
    let url = format!("{}/v4/snapshot", conn.base_url);
    let mut after_seq = 0;
    let mut records = Vec::new();
    loop {
        let response = apply_v4_headers(client.get(&url), &conn.access_token)
            .query(&[("domain", "novels"), ("includeTombstones", "false")])
            .query(&[("limit", V4_PAGE_LIMIT)])
            .query(&[("afterSeq", after_seq), ("asOfSeq", as_of_seq)])
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!(
                "V4 novel category repair snapshot failed: HTTP {}",
                response.status()
            ));
        }
        let snapshot: V4SnapshotResponse =
            response.json().await.map_err(|error| error.to_string())?;
        if snapshot.server_seq != as_of_seq || snapshot.profile_id != conn.profile_id {
            return Err(
                "V4 novel category repair snapshot does not match this profile and cursor".into(),
            );
        }
        records.extend(snapshot.records.into_iter().filter(|record| {
            record.domain == "novels"
                && !record.deleted
                && matches!(
                    record.entity_type.as_str(),
                    "novel.category" | "novel.category_assignment"
                )
        }));
        if !snapshot.has_more {
            return Ok(records);
        }
        if snapshot.next_after_seq <= after_seq || snapshot.next_after_seq > as_of_seq {
            return Err("V4 novel category repair snapshot pagination did not advance".into());
        }
        after_seq = snapshot.next_after_seq;
    }
}

async fn repair_novel_categories_from_snapshot(
    app: &AppHandle,
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    cursor: i64,
) -> Result<(), String> {
    let records = fetch_novel_category_repair_records(client, conn, cursor).await?;
    if records.is_empty() {
        return Ok(());
    }
    with_library_state_lock(Some(&conn.profile_id), DOC_BOOKS, || {
        let novels_path = resolve_novels_path(app, &conn.profile_id)?;
        let novels_doc = library_sqlite::load(&novels_path)?
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .ok_or_else(|| "Novel library state is not available for category repair".to_owned())?;
        let books_path = book_library_state_path_for_profile(Some(&conn.profile_id))?;
        let mut books_doc = library_sqlite::load(&books_path)?
            .map(|raw| serde_json::from_str::<Value>(&raw))
            .transpose()
            .map_err(|error| error.to_string())?
            .unwrap_or_else(|| json!({}));
        if apply_v4_novel_categories_to_desktop_books(&mut books_doc, &novels_doc, &records) {
            let encoded = serde_json::to_string(&books_doc).map_err(|error| error.to_string())?;
            library_sqlite::save(&books_path, &encoded)?;
            note_library_saved(Some(&conn.profile_id), DOC_BOOKS, false);
            let _ = app.emit(
                V4_EVENT_LIBRARY_UPDATED,
                json!({ "profileId": conn.profile_id.as_str(), "domain": DOC_BOOKS }),
            );
        }
        Ok(())
    })
}

async fn fetch_novel_progress_repair_records(
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    as_of_seq: i64,
) -> Result<Vec<V4WireRecord>, String> {
    let url = format!("{}/v4/snapshot", conn.base_url);
    let mut after_seq = 0;
    let mut records = Vec::new();
    loop {
        let response = apply_v4_headers(client.get(&url), &conn.access_token)
            .query(&[("domain", "novels"), ("includeTombstones", "false")])
            .query(&[("limit", V4_PAGE_LIMIT)])
            .query(&[("afterSeq", after_seq), ("asOfSeq", as_of_seq)])
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if !response.status().is_success() {
            return Err(format!(
                "V4 novel progress repair snapshot failed: HTTP {}",
                response.status()
            ));
        }
        let snapshot: V4SnapshotResponse =
            response.json().await.map_err(|error| error.to_string())?;
        if snapshot.server_seq != as_of_seq || snapshot.profile_id != conn.profile_id {
            return Err(
                "V4 novel progress repair snapshot does not match this profile and cursor".into(),
            );
        }
        records.extend(snapshot.records.into_iter().filter(|record| {
            record.domain == "novels"
                && !record.deleted
                && matches!(
                    record.entity_type.as_str(),
                    "novel.work" | "novel.chapter" | "novel.history" | "novel.bookmark"
                )
        }));
        if !snapshot.has_more {
            return Ok(records);
        }
        if snapshot.next_after_seq <= after_seq || snapshot.next_after_seq > as_of_seq {
            return Err("V4 novel progress repair snapshot pagination did not advance".into());
        }
        after_seq = snapshot.next_after_seq;
    }
}

fn apply_novel_progress_repair_to_doc(doc: &mut Value, records: &[V4WireRecord]) -> bool {
    let mut local_id_to_work_key: HashMap<String, String> = HashMap::new();
    if let Some(entries) = doc
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| doc.get("novels").and_then(Value::as_array))
    {
        for novel in entries {
            if let (Some(pid), Some(url), Some(id)) = (
                novel
                    .get("source")
                    .and_then(|source| source.get("pluginId"))
                    .and_then(Value::as_str)
                    .or_else(|| novel.get("pluginId").and_then(Value::as_str))
                    .or_else(|| novel.get("sourceId").and_then(Value::as_str)),
                novel
                    .get("path")
                    .or_else(|| novel.get("url"))
                    .and_then(Value::as_str),
                novel.get("id").and_then(Value::as_str),
            ) {
                let wk = crate::syncd::v4::hlc::canonical_work_key(pid, url);
                local_id_to_work_key.insert(id.to_owned(), wk);
            }
        }
    }
    let mut local_chapter_updated_at: HashMap<String, i64> = HashMap::new();
    if let Some(chapters) = doc.get("chapters").and_then(Value::as_array) {
        for ch in chapters {
            if let (Some(nid), Some(url), Some(updated_at)) = (
                ch.get("novelId").and_then(Value::as_str),
                ch.get("path")
                    .or_else(|| ch.get("url"))
                    .and_then(Value::as_str),
                ch.get("updatedAt").and_then(Value::as_i64),
            ) {
                let wk = local_id_to_work_key
                    .get(nid)
                    .cloned()
                    .unwrap_or_else(|| nid.to_owned());
                let ck = crate::syncd::v4::hlc::canonical_chapter_key(&wk, url);
                local_chapter_updated_at.insert(ck, updated_at);
            }
        }
    }
    let filtered: Vec<V4WireRecord> = records
        .iter()
        .filter(|rec| {
            if rec.entity_type == "novel.chapter" {
                if let Some(&local_ts) = local_chapter_updated_at.get(&rec.entity_key) {
                    return local_ts <= rec.updated_at_ms;
                }
            }
            true
        })
        .cloned()
        .collect();
    if filtered.is_empty() {
        return false;
    }
    let before = doc.clone();
    apply_v4_records_to_desktop_novels(doc, &filtered);
    *doc != before
}

async fn repair_novel_progress_from_snapshot(
    app: &AppHandle,
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    cursor: i64,
) -> Result<(), String> {
    let records = fetch_novel_progress_repair_records(client, conn, cursor).await?;
    if records.is_empty() {
        return Ok(());
    }
    with_library_state_lock(Some(&conn.profile_id), DOC_NOVELS, || {
        let novels_path = resolve_novels_path(app, &conn.profile_id)?;
        let Some(raw) = library_sqlite::load(&novels_path)? else {
            return Ok(());
        };
        let mut novels_doc =
            serde_json::from_str::<Value>(&raw).map_err(|error| error.to_string())?;
        if apply_novel_progress_repair_to_doc(&mut novels_doc, &records) {
            let encoded = serde_json::to_string(&novels_doc).map_err(|error| error.to_string())?;
            library_sqlite::save(&novels_path, &encoded)?;
            note_library_saved(Some(&conn.profile_id), DOC_NOVELS, false);
            let _ = app.emit(
                V4_EVENT_LIBRARY_UPDATED,
                json!({ "profileId": conn.profile_id.as_str(), "domain": DOC_NOVELS }),
            );
        }
        Ok(())
    })
}

async fn pull_changes_paged(
    app: &AppHandle,
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    mut cursor: i64,
) -> Result<i64, String> {
    loop {
        let url = build_changes_url(&conn.base_url, cursor);
        let resp = apply_v4_headers(client.get(&url), &conn.access_token)
            .send()
            .await
            .map_err(|err| err.to_string())?;
        if resp.status() == reqwest::StatusCode::GONE {
            return Err("REPLAY_EXPIRED".to_string());
        }
        if !resp.status().is_success() {
            return Err(format!("V4 desktop changes failed: HTTP {}", resp.status()));
        }
        let page: V4ChangesResponse = resp.json().await.map_err(|err| err.to_string())?;
        if !page.changes.is_empty() {
            apply_remote_records_to_sqlite(app, &conn.profile_id, &page.changes, false)?;
        }
        cursor = cursor.max(page.next_seq);
        if !page.has_more {
            cursor = cursor.max(page.server_seq);
            return Ok(cursor);
        }
    }
}

/// A library first created by sync names its profile like the window does, or the window's
/// strict read (first-run sync, restore) rejects it as another scope.
fn stamp_novel_library_scope(doc: &mut Value, profile_id: &str) {
    if let Some(root) = doc.as_object_mut() {
        if root.get("scopeKey").is_none_or(Value::is_null) {
            root.insert(
                "scopeKey".into(),
                json!(format!(
                    "profile:{}",
                    profile_id.trim().to_ascii_lowercase()
                )),
            );
        }
    }
}

fn resolve_novels_path(app: &AppHandle, profile_id: &str) -> Result<PathBuf, String> {
    let launch_target = app.state::<LaunchTarget>().0.clone();
    novel_library_state_path_for_target(&launch_target, Some(profile_id), None)
}

/// The plain JSON file behind the novel repository state or the novel plugin settings.
fn resolve_novel_json_path(
    app: &AppHandle,
    profile_id: &str,
    document: &str,
) -> Result<PathBuf, String> {
    let launch_target = app.state::<LaunchTarget>().0.clone();
    if document == DOC_NOVEL_EXTENSIONS {
        novel_repository_state_path_for_target(&launch_target, Some(profile_id), None)
    } else {
        novel_plugin_settings_path_for_target(&launch_target, Some(profile_id), None)
    }
}

fn apply_remote_records_to_sqlite(
    app: &AppHandle,
    profile_id: &str,
    records: &[V4WireRecord],
    preserve_local_work_tombstones: bool,
) -> Result<(), String> {
    let kept = records_behind_pending_edits_removed(profile_id, records);
    let records: &[V4WireRecord] = &kept;
    let has_novels = records.iter().any(|r| r.domain == "novels");
    let has_books = records.iter().any(|r| r.domain == "books");
    let mut safe_novel_records = records.to_vec();

    for record in records
        .iter()
        .filter(|record| record.domain == "extensions" || record.domain == "preferences")
    {
        observe_profile_hlc(profile_id, &record.hlc);
    }
    // Repositories and plugins become declarations; the webview installs or removes them, as it
    // owns the repository state file it keeps in memory.
    if let Err(error) = apply_v4_novel_dependency_records(app, profile_id, records) {
        tracing::warn!(profile = %profile_id, error = %error, "V4 novel dependency apply failed");
    }
    if records.iter().any(|record| record.domain == "preferences") {
        with_library_state_lock(Some(profile_id), DOC_NOVEL_PLUGIN_SETTINGS, || {
            let path = resolve_novel_json_path(app, profile_id, DOC_NOVEL_PLUGIN_SETTINGS)?;
            let mut doc = std::fs::read_to_string(&path)
                .ok()
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .unwrap_or(Value::Null);
            if apply_v4_records_to_desktop_novel_plugin_settings(&mut doc, records) {
                let encoded = serde_json::to_string(&doc).map_err(|err| err.to_string())?;
                crate::write_text_file_atomic(&path, &encoded)?;
            }
            Ok(())
        })?;
    }

    if records.iter().any(|record| {
        record.domain == "novels" && record.entity_type == "novel.work" && record.deleted
    }) {
        if let Ok(novels_path) = resolve_novels_path(app, profile_id) {
            let novels_doc = library_sqlite::load(&novels_path)?
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .unwrap_or_else(|| json!({}));
            let local_work_keys = novels_doc
                .get("entries")
                .and_then(Value::as_array)
                .or_else(|| novels_doc.get("novels").and_then(Value::as_array))
                .into_iter()
                .flatten()
                .filter_map(novel_key)
                .collect::<HashSet<_>>();
            let safe_records = initial_snapshot_records(
                records,
                "novels",
                &local_work_keys,
                preserve_local_work_tombstones,
            );
            if safe_records
                .iter()
                .any(|record| record.entity_type == "novel.work" && record.deleted)
            {
                with_library_state_lock(Some(profile_id), DOC_BOOKS, || {
                    let books_path = book_library_state_path_for_profile(Some(profile_id))?;
                    let mut books_doc = library_sqlite::load(&books_path)?
                        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                        .unwrap_or_else(|| json!({}));
                    if remove_deleted_v4_novel_category_assignments(
                        &mut books_doc,
                        &novels_doc,
                        &safe_records,
                    ) {
                        let encoded =
                            serde_json::to_string(&books_doc).map_err(|error| error.to_string())?;
                        library_sqlite::save(&books_path, &encoded)?;
                        note_library_saved(Some(profile_id), DOC_BOOKS, false);
                        let _ = app.emit(
                            V4_EVENT_LIBRARY_UPDATED,
                            json!({ "profileId": profile_id, "domain": DOC_BOOKS }),
                        );
                    }
                    Ok(())
                })?;
            }
        }
    }

    if has_novels {
        with_library_state_lock(Some(profile_id), "novels", || {
            for record in records.iter().filter(|record| record.domain == "novels") {
                observe_profile_hlc(profile_id, &record.hlc);
            }
            if let Ok(path) = resolve_novels_path(app, profile_id) {
                let mut doc = library_sqlite::load(&path)?
                    .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                    .unwrap_or_else(|| json!({}));
                let local_work_keys: HashSet<String> = doc
                    .get("entries")
                    .and_then(Value::as_array)
                    .or_else(|| doc.get("novels").and_then(Value::as_array))
                    .into_iter()
                    .flatten()
                    .filter_map(novel_key)
                    .collect();
                let safe_records = initial_snapshot_records(
                    records,
                    "novels",
                    &local_work_keys,
                    preserve_local_work_tombstones,
                );
                safe_novel_records = safe_records.clone();
                apply_v4_records_to_desktop_novels(&mut doc, &safe_records);
                stamp_novel_library_scope(&mut doc, profile_id);
                let encoded = serde_json::to_string(&doc).map_err(|err| err.to_string())?;
                library_sqlite::save(&path, &encoded)?;
                note_library_saved(Some(profile_id), "novels", false);
                forget_published_novels(
                    Some(profile_id),
                    &safe_records
                        .iter()
                        .filter(|record| record.entity_type == "novel.work" && record.deleted)
                        .map(|record| record.entity_key.clone())
                        .collect(),
                );
                let _ = app.emit(
                    V4_EVENT_LIBRARY_UPDATED,
                    json!({ "profileId": profile_id, "domain": "novels" }),
                );
            }
            Ok(())
        })?;
    }

    if has_books {
        with_library_state_lock(Some(profile_id), "books", || {
            for record in records.iter().filter(|record| record.domain == "books") {
                observe_profile_hlc(profile_id, &record.hlc);
            }
            if let Ok(path) = book_library_state_path_for_profile(Some(profile_id)) {
                let mut doc = library_sqlite::load(&path)?
                    .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                    .unwrap_or_else(|| json!({}));
                let local_work_keys = keyed_values(&doc, "books", None);
                let safe_records = initial_snapshot_records(
                    records,
                    "books",
                    &local_work_keys,
                    preserve_local_work_tombstones,
                );
                apply_v4_records_to_desktop_books(&mut doc, &safe_records);
                let encoded = serde_json::to_string(&doc).map_err(|err| err.to_string())?;
                library_sqlite::save(&path, &encoded)?;
                note_library_saved(Some(profile_id), "books", false);
                answer_with_further_positions(profile_id, &doc, &safe_records);
                forget_published_books(
                    Some(profile_id),
                    &safe_records
                        .iter()
                        .filter(|record| record.entity_type == "book.work" && record.deleted)
                        .filter_map(|record| canonical_book_sha(&record.entity_key))
                        .collect(),
                );
                let _ = app.emit(
                    V4_EVENT_LIBRARY_UPDATED,
                    json!({ "profileId": profile_id, "domain": "books" }),
                );
            }
            Ok(())
        })?;
    }

    if safe_novel_records.iter().any(|record| {
        record.domain == "novels"
            && (record.entity_type == "novel.category"
                || record.entity_type == "novel.category_assignment")
    }) {
        with_library_state_lock(Some(profile_id), DOC_BOOKS, || {
            let Some(novels_path) = resolve_novels_path(app, profile_id).ok() else {
                return Ok(());
            };
            let novels_doc = library_sqlite::load(&novels_path)?
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .unwrap_or_else(|| json!({}));
            let books_path = book_library_state_path_for_profile(Some(profile_id))?;
            let mut books_doc = library_sqlite::load(&books_path)?
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .unwrap_or_else(|| json!({}));
            if apply_v4_novel_categories_to_desktop_books(
                &mut books_doc,
                &novels_doc,
                &safe_novel_records,
            ) {
                let encoded =
                    serde_json::to_string(&books_doc).map_err(|error| error.to_string())?;
                library_sqlite::save(&books_path, &encoded)?;
                note_library_saved(Some(profile_id), DOC_BOOKS, false);
                let _ = app.emit(
                    V4_EVENT_LIBRARY_UPDATED,
                    json!({ "profileId": profile_id, "domain": DOC_BOOKS }),
                );
            }
            Ok(())
        })?;
    }

    Ok(())
}

fn book_asset_retry_key(profile_id: &str, sha256: &str, kind: BookAssetKind) -> String {
    let lane = match kind {
        BookAssetKind::File => "file",
        BookAssetKind::Cover => "cover",
    };
    format!("{}::{sha256}::{lane}", profile_key(Some(profile_id)))
}

fn book_asset_retry_allowed(key: &str) -> bool {
    BOOK_ASSET_RETRIES
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(key)
        .is_none_or(|(_, retry_at)| *retry_at <= Instant::now())
}

fn record_book_asset_result(key: &str, success: bool) {
    let mut retries = BOOK_ASSET_RETRIES
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if success {
        retries.remove(key);
    } else {
        let failures = retries
            .get(key)
            .map_or(0, |(failures, _)| *failures)
            .saturating_add(1);
        retries.insert(
            key.to_owned(),
            (
                failures,
                Instant::now() + book_asset_retry_delay(failures - 1),
            ),
        );
    }
}

struct VerifiedBookAsset {
    path: String,
    length: u64,
    modified: SystemTime,
}

fn book_asset_file_stamp(path: &str) -> Option<(u64, SystemTime)> {
    let metadata = std::fs::metadata(path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    Some((metadata.len(), metadata.modified().ok()?))
}

fn verified_book_asset_path(key: &str) -> Option<String> {
    let mut assets = BOOK_ASSET_VERIFIED
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let asset = assets.get(key)?;
    // Recheck changed files without hashing every cached publication on every heartbeat.
    if book_asset_file_stamp(&asset.path) == Some((asset.length, asset.modified)) {
        return Some(asset.path.clone());
    }
    assets.remove(key);
    None
}

fn record_book_asset_verified(key: &str, local_path: Option<&str>) {
    let mut assets = BOOK_ASSET_VERIFIED
        .get_or_init(|| StdMutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some((path, (length, modified))) =
        local_path.and_then(|path| book_asset_file_stamp(path).map(|stamp| (path, stamp)))
    {
        assets.insert(
            key.to_owned(),
            VerifiedBookAsset {
                path: path.to_owned(),
                length,
                modified,
            },
        );
    } else {
        assets.remove(key);
    }
}

async fn download_synced_book_assets(
    app: &AppHandle,
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
) {
    let path = match book_library_state_path_for_profile(Some(&conn.profile_id)) {
        Ok(path) => path,
        Err(error) => {
            tracing::debug!(profile = %conn.profile_id, error = %error, "V4 book asset download skipped: library path unavailable");
            return;
        }
    };
    let doc = match library_sqlite::load(&path) {
        Ok(Some(raw)) => match serde_json::from_str::<Value>(&raw) {
            Ok(doc) => doc,
            Err(error) => {
                tracing::warn!(profile = %conn.profile_id, error = %error, "V4 book asset download skipped: library unreadable");
                return;
            }
        },
        Ok(None) => return,
        Err(error) => {
            tracing::debug!(profile = %conn.profile_id, error = %error, "V4 book asset download skipped: library unavailable");
            return;
        }
    };
    for (book_sha, book, lane) in synced_book_asset_candidates(&doc) {
        let retry_key = book_asset_retry_key(&conn.profile_id, &lane.sha256, lane.kind);
        let existing = book
            .get(lane.local_path_field)
            .and_then(Value::as_str)
            .filter(|value| !value.trim().is_empty());
        if let Some(local_path) = verified_book_asset_path(&retry_key) {
            if existing != Some(local_path.as_str()) {
                if let Err(error) = persist_downloaded_book_asset(
                    app,
                    &conn.profile_id,
                    &book_sha,
                    &lane,
                    &local_path,
                ) {
                    record_book_asset_result(&retry_key, false);
                    record_book_asset_verified(&retry_key, None);
                    tracing::warn!(profile = %conn.profile_id, book = %book_sha, lane = ?lane.kind, error = %error, "Verified shared book asset could not be linked to its record");
                }
            }
            continue;
        }
        if !book_asset_retry_allowed(&retry_key) {
            continue;
        }
        if let Some(existing) = existing {
            if matches!(
                crate::syncd_replication::sha256_file_async(PathBuf::from(existing)).await,
                Ok(hash) if hash == lane.sha256
            ) {
                record_book_asset_result(&retry_key, true);
                record_book_asset_verified(&retry_key, Some(existing));
                continue;
            }
        }
        match download_v4_book_asset(client, conn, &lane).await {
            Ok(local_path) => {
                match persist_downloaded_book_asset(
                    app,
                    &conn.profile_id,
                    &book_sha,
                    &lane,
                    &local_path,
                ) {
                    Ok(()) => {
                        record_book_asset_result(&retry_key, true);
                        record_book_asset_verified(&retry_key, Some(&local_path));
                    }
                    Err(error) => {
                        record_book_asset_result(&retry_key, false);
                        record_book_asset_verified(&retry_key, None);
                        tracing::warn!(profile = %conn.profile_id, book = %book_sha, lane = ?lane.kind, error = %error, "V4 downloaded book asset could not be linked to its record");
                    }
                }
            }
            Err(error) => {
                record_book_asset_result(&retry_key, false);
                record_book_asset_verified(&retry_key, None);
                tracing::debug!(profile = %conn.profile_id, book = %book_sha, asset = %lane.sha256, lane = ?lane.kind, error = %error, "V4 book asset download will retry");
            }
        }
    }
}

fn schedule_synced_book_asset_downloads(
    app: &AppHandle,
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
) {
    let profile = profile_key(Some(&conn.profile_id));
    let generation = BOOK_ASSET_DOWNLOAD_GENERATION.fetch_add(1, Ordering::Relaxed);
    {
        let mut downloads = BOOK_ASSET_DOWNLOADS
            .get_or_init(|| StdMutex::new(HashMap::new()))
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(task) = downloads.get_mut(&profile) {
            task.pending = true;
            return;
        }
        downloads.insert(
            profile.clone(),
            BookAssetDownloadTask {
                generation,
                pending: false,
            },
        );
    }

    let app = app.clone();
    let client = client.clone();
    let mut cancellation = profile_asset_transfer_cancellation_receiver(&profile);
    tauri::async_runtime::spawn(async move {
        loop {
            if *cancellation.borrow() {
                break;
            }
            let active_conn = registry().lock().await.connections.get(&profile).cloned();
            let Some(active_conn) = active_conn else {
                break;
            };
            let completed = tokio::select! {
                _ = cancellation.changed() => false,
                _ = download_synced_book_assets(&app, &client, &active_conn) => true,
            };
            if !completed || *cancellation.borrow() {
                break;
            }
            let mut downloads = BOOK_ASSET_DOWNLOADS
                .get_or_init(|| StdMutex::new(HashMap::new()))
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            match downloads.get_mut(&profile) {
                Some(task) if task.generation == generation && task.pending => task.pending = false,
                Some(task) if task.generation == generation => {
                    downloads.remove(&profile);
                    break;
                }
                None => break,
                Some(_) => break,
            }
        }
        let mut downloads = BOOK_ASSET_DOWNLOADS
            .get_or_init(|| StdMutex::new(HashMap::new()))
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if downloads
            .get(&profile)
            .is_some_and(|task| task.generation == generation)
        {
            downloads.remove(&profile);
        }
    });
}

async fn download_v4_book_asset(
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    lane: &RemoteBookAssetLane,
) -> Result<String, String> {
    download_v4_book_asset_to(client, conn, lane, &crate::books_data_dir()).await
}

struct TempAssetFileCleanup(PathBuf);

impl Drop for TempAssetFileCleanup {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

async fn download_v4_book_asset_to(
    client: &reqwest::Client,
    conn: &ActiveV4Connection,
    lane: &RemoteBookAssetLane,
    data_dir: &Path,
) -> Result<String, String> {
    let url = format!("{}/v4/assets/{}", conn.base_url, lane.sha256);
    let response = apply_v4_headers(client.get(url), &conn.access_token)
        .query(&[("scopeId", "books:global")])
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Core asset returned HTTP {}.", response.status()));
    }
    let declared_sha = response
        .headers()
        .get("x-epigraph-asset-sha256")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    if !declared_sha.eq_ignore_ascii_case(&lane.sha256) {
        return Err("Core returned a mismatched asset fingerprint.".into());
    }
    let expected_etag = format!("\"{}\"", lane.sha256);
    if response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|value| value.to_str().ok())
        != Some(expected_etag.as_str())
    {
        return Err("Core returned a mismatched asset ETag.".into());
    }
    let declared_size = response
        .content_length()
        .ok_or_else(|| "Core omitted the asset Content-Length.".to_string())?;
    if declared_size != lane.byte_size || declared_size > MAX_SYNCED_BOOK_ASSET_BYTES {
        return Err("Core asset size does not match the synchronized metadata.".into());
    }
    if !remote_asset_content_type_matches(
        &lane.mime_type,
        response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok()),
    ) {
        return Err("Core asset type does not match the synchronized metadata.".into());
    }

    let (folder, filename) = match lane.kind {
        BookAssetKind::File => (
            if lane.extension == "pdf" {
                "pdfs"
            } else {
                "epubs"
            },
            format!("{}.{}", lane.sha256, lane.extension),
        ),
        BookAssetKind::Cover => ("covers", format!("{}.{}", lane.sha256, lane.extension)),
    };
    let directory = data_dir.join(folder);
    tokio::fs::create_dir_all(&directory)
        .await
        .map_err(|error| error.to_string())?;
    let destination = directory.join(filename);
    let temp_path =
        destination.with_file_name(format!("{}.{}.tmp", lane.sha256, uuid::Uuid::new_v4()));
    let _temp_cleanup = TempAssetFileCleanup(temp_path.clone());
    let mut output = tokio::fs::File::create(&temp_path)
        .await
        .map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut received = 0_u64;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(chunk) => chunk,
            Err(error) => {
                let _ = tokio::fs::remove_file(&temp_path).await;
                return Err(error.to_string());
            }
        };
        received = received.saturating_add(chunk.len() as u64);
        if received > lane.byte_size || received > MAX_SYNCED_BOOK_ASSET_BYTES {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err("Core asset exceeded its declared size.".into());
        }
        hasher.update(&chunk);
        if let Err(error) = output.write_all(&chunk).await {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(error.to_string());
        }
    }
    if let Err(error) = output.sync_all().await {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(error.to_string());
    }
    drop(output);
    if received != lane.byte_size || format!("{:x}", hasher.finalize()) != lane.sha256 {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err("Downloaded asset failed size or SHA-256 verification.".into());
    }
    crate::suwayomi_maintenance::atomic_replace_file(&temp_path, &destination)
        .map_err(|error| error.to_string())?;
    Ok(destination.to_string_lossy().into_owned())
}

fn persist_downloaded_book_asset(
    app: &AppHandle,
    profile_id: &str,
    work_sha: &str,
    lane: &RemoteBookAssetLane,
    local_path: &str,
) -> Result<(), String> {
    with_library_state_lock(Some(profile_id), DOC_BOOKS, || {
        let path = book_library_state_path_for_profile(Some(profile_id))?;
        let mut doc = library_sqlite::load(&path)?
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .unwrap_or_else(|| json!({}));
        let Some(book) = doc
            .get_mut("books")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
            .find(|book| book_sha(book).as_deref() == Some(work_sha))
        else {
            return Err("Downloaded asset book record no longer exists.".into());
        };
        if !remote_book_asset_lanes(book)
            .iter()
            .any(|current| current.kind == lane.kind && current.sha256 == lane.sha256)
        {
            return Ok(());
        }
        book[lane.local_path_field] = json!(local_path);
        let encoded = serde_json::to_string(&doc).map_err(|error| error.to_string())?;
        library_sqlite::save(&path, &encoded)?;
        note_library_saved(Some(profile_id), DOC_BOOKS, false);
        let _ = app.emit(
            V4_EVENT_LIBRARY_UPDATED,
            json!({ "profileId": profile_id, "domain": DOC_BOOKS }),
        );
        Ok(())
    })
}

fn initial_snapshot_records(
    records: &[V4WireRecord],
    domain: &str,
    local_work_keys: &HashSet<String>,
    preserve_local_work_tombstones: bool,
) -> Vec<V4WireRecord> {
    if !preserve_local_work_tombstones {
        return records.to_vec();
    }
    records
        .iter()
        .filter(|record| {
            if record.domain != domain || !record.deleted {
                return true;
            }
            let Some(parent_key) =
                parent_work_key_for_gate(&record.entity_type, &record.entity_key)
            else {
                return true;
            };
            let normalized = if domain == "books" {
                canonical_book_sha(parent_key)
            } else {
                Some(parent_key.to_string())
            };
            !normalized.is_some_and(|key| local_work_keys.contains(&key))
        })
        .cloned()
        .collect()
}

/// Queues every persisted book asset after startup/catch-up so previously-synced records with
/// missing local blobs begin downloading or uploading without a new library edit.
fn schedule_all_book_asset_uploads(conn: &ActiveV4Connection) {
    let path = match book_library_state_path_for_profile(Some(&conn.profile_id)) {
        Ok(path) => path,
        Err(error) => {
            tracing::debug!(profile = %conn.profile_id, error = %error, "V4 book asset upload sweep skipped: library path unavailable");
            return;
        }
    };
    let doc = match library_sqlite::load(&path) {
        Ok(Some(raw)) => match serde_json::from_str::<Value>(&raw) {
            Ok(doc) => doc,
            Err(error) => {
                tracing::warn!(profile = %conn.profile_id, error = %error, "V4 book asset upload sweep skipped: library unreadable");
                return;
            }
        },
        Ok(None) => return,
        Err(error) => {
            tracing::debug!(profile = %conn.profile_id, error = %error, "V4 book asset upload sweep skipped: library unavailable");
            return;
        }
    };
    let hashes = doc
        .get("books")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(book_sha)
        .collect();
    schedule_book_asset_uploads(conn, hashes);
}

/// Queues newly published book assets after their V4 records are pushed. One worker per profile
/// coalesces hashes so large uploads never hold up the record-publish queue.
fn schedule_book_asset_uploads(conn: &ActiveV4Connection, asset_shas: HashSet<String>) {
    if asset_shas.is_empty() {
        return;
    }
    let profile_id = conn.profile_id.clone();
    let should_spawn = {
        let mut queue = BOOK_ASSET_UPLOAD_QUEUE
            .get_or_init(|| StdMutex::new(BookAssetUploadQueue::default()))
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        queue.enqueue(&profile_id, asset_shas)
    };
    if !should_spawn {
        return;
    }

    let mut cancellation = profile_asset_transfer_cancellation_receiver(&profile_id);
    tauri::async_runtime::spawn(async move {
        loop {
            if *cancellation.borrow() {
                break;
            }
            let pending = {
                let mut queue = BOOK_ASSET_UPLOAD_QUEUE
                    .get_or_init(|| StdMutex::new(BookAssetUploadQueue::default()))
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                let Some(pending) = queue.take_pending(&profile_id) else {
                    break;
                };
                pending
            };
            let active_conn = registry()
                .lock()
                .await
                .connections
                .get(&profile_id)
                .cloned();
            let Some(active_conn) = active_conn else {
                BOOK_ASSET_UPLOAD_QUEUE
                    .get_or_init(|| StdMutex::new(BookAssetUploadQueue::default()))
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .cancel(&profile_id);
                break;
            };
            let completed = tokio::select! {
                _ = cancellation.changed() => false,
                _ = upload_book_assets(&active_conn, Some(&pending)) => true,
            };
            if !completed || *cancellation.borrow() {
                break;
            }
        }
    });
}

/// Uploads files and covers for every book (`only` is `None`) or selected book hashes.
/// Failures are logged; the next write of the book or the next connection retries them.
async fn upload_book_assets(conn: &ActiveV4Connection, only: Option<&HashSet<String>>) {
    if only.is_some_and(HashSet::is_empty) {
        return;
    }
    let doc = match book_library_state_path_for_profile(Some(&conn.profile_id))
        .and_then(|path| library_sqlite::load(&path))
    {
        Ok(Some(raw)) => match serde_json::from_str::<Value>(&raw) {
            Ok(doc) => doc,
            Err(error) => {
                tracing::warn!(profile = %conn.profile_id, error = %error, "V4 book asset upload skipped: library unreadable");
                return;
            }
        },
        Ok(None) => return,
        Err(error) => {
            tracing::warn!(profile = %conn.profile_id, error = %error, "V4 book asset upload skipped: library unavailable");
            return;
        }
    };
    let client = match conn.http_client() {
        Ok(client) => client,
        Err(error) => {
            tracing::warn!(profile = %conn.profile_id, error = %error, "V4 book asset upload skipped: no HTTP client");
            return;
        }
    };
    for book in doc
        .get("books")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(sha) = book_sha(book) else { continue };
        if only.is_some_and(|keys| !keys.contains(&sha)) {
            continue;
        }
        if let Err(error) = crate::syncd_replication::upload_book_entry_assets_to_core(
            &client,
            &conn.base_url,
            &conn.access_token,
            &sha,
            book,
        )
        .await
        {
            tracing::warn!(profile = %conn.profile_id, book = %sha, error = %error, "V4 book asset upload failed");
        }
    }
}

/// Asset fields a book is still missing, filled from its local files.
#[derive(Debug, Clone)]
struct FilledBookMetadata {
    /// Cover path the cover fingerprint came from, when the cover was fingerprinted.
    cover_path: Option<String>,
    /// File size read from the book file, when the library had none.
    byte_size: Option<u64>,
    updated: Value,
}

fn has_positive_byte_size(book: &Value) -> bool {
    book.get("byteSize")
        .and_then(Value::as_i64)
        .is_some_and(|size| size > 0)
}

/// Books whose local cover file has no recorded fingerprint yet, or whose book file has no
/// recorded size, with the missing fields filled in. Keyed by book SHA-256. Other devices need
/// the file size to know the book file can be downloaded.
async fn books_missing_cover_metadata(doc: &Value) -> HashMap<String, FilledBookMetadata> {
    let mut filled = HashMap::new();
    for book in doc
        .get("books")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(sha) = book_sha(book) else { continue };
        let mut entry = FilledBookMetadata {
            cover_path: None,
            byte_size: None,
            updated: book.clone(),
        };
        let asset_path = book
            .get("assetPath")
            .and_then(Value::as_str)
            .filter(|path| !path.trim().is_empty());
        if let (false, Some(asset_path)) = (has_positive_byte_size(book), asset_path) {
            match tokio::fs::metadata(asset_path).await {
                Ok(meta) if meta.is_file() && meta.len() > 0 => {
                    entry.byte_size = Some(meta.len());
                }
                Ok(_) => {}
                Err(error) => {
                    tracing::warn!(book = %sha, error = %error, "V4 book file size unavailable");
                }
            }
        }
        let cover_missing = !book
            .get("coverAssetSha256")
            .and_then(Value::as_str)
            .is_some_and(|sha| !sha.trim().is_empty());
        let cover_path = book
            .get("coverPath")
            .and_then(Value::as_str)
            .filter(|path| !path.trim().is_empty());
        if let (true, Some(cover_path)) = (cover_missing, cover_path) {
            match crate::syncd_replication::refresh_local_book_cover_metadata(&mut entry.updated)
                .await
            {
                Ok(true) => entry.cover_path = Some(cover_path.to_owned()),
                Ok(false) => {}
                Err(error) => {
                    tracing::warn!(book = %sha, error = %error, "V4 book cover fingerprint failed");
                }
            }
        }
        if entry.cover_path.is_some() || entry.byte_size.is_some() {
            filled.insert(sha, entry);
        }
    }
    filled
}

/// Copies the computed fields into `doc`: cover fields for books whose cover path is still the
/// one the fingerprint came from and that still have no fingerprint, and the file size for books
/// that still have none. Returns true when `doc` changed.
fn apply_filled_cover_metadata(
    doc: &mut Value,
    filled: &HashMap<String, FilledBookMetadata>,
) -> bool {
    let mut changed = false;
    let Some(books) = doc.get_mut("books").and_then(Value::as_array_mut) else {
        return false;
    };
    for book in books.iter_mut() {
        let Some(sha) = book_sha(book) else { continue };
        let Some(entry) = filled.get(&sha) else {
            continue;
        };
        let same_cover = entry
            .cover_path
            .as_deref()
            .is_some_and(|path| book.get("coverPath").and_then(Value::as_str) == Some(path));
        let cover_already_set = book
            .get("coverAssetSha256")
            .and_then(Value::as_str)
            .is_some_and(|sha| !sha.trim().is_empty());
        let size_missing = !has_positive_byte_size(book);
        let Some(object) = book.as_object_mut() else {
            continue;
        };
        if let (Some(size), true) = (entry.byte_size, size_missing) {
            object.insert("byteSize".to_owned(), json!(size));
            changed = true;
        }
        if !same_cover || cover_already_set {
            continue;
        }
        for field in [
            "coverAssetSha256",
            "coverAssetByteSize",
            "coverAssetMimeType",
            "hasCover",
        ] {
            if let Some(value) = entry.updated.get(field) {
                object.insert(field.to_owned(), value.clone());
            }
        }
        changed = true;
    }
    changed
}

/// Gives books with a local cover file but no recorded cover fingerprint their fingerprint, and
/// books with no recorded file size their size, so the cover and the book file are published
/// with the book. Files are read outside the library lock; a cover fingerprint is saved only for
/// books whose cover did not change meanwhile.
pub async fn fill_missing_book_cover_metadata(
    app: &AppHandle,
    profile_id: Option<&str>,
) -> Result<(), String> {
    let profile = profile_key(profile_id);
    let path = book_library_state_path_for_profile(Some(&profile))?;
    let Some(raw) = library_sqlite::load(&path)? else {
        return Ok(());
    };
    let doc: Value = serde_json::from_str(&raw).map_err(|error| error.to_string())?;
    let filled = books_missing_cover_metadata(&doc).await;
    if filled.is_empty() {
        return Ok(());
    }
    with_library_state_lock(Some(&profile), "books", || {
        let Some(previous) = library_sqlite::load(&path)? else {
            return Ok(());
        };
        let mut doc: Value = serde_json::from_str(&previous).map_err(|error| error.to_string())?;
        if !apply_filled_cover_metadata(&mut doc, &filled) {
            return Ok(());
        }
        let encoded = serde_json::to_string(&doc).map_err(|error| error.to_string())?;
        library_sqlite::save(&path, &encoded)?;
        note_library_saved(Some(&profile), "books", false);
        enqueue_books_diff(Some(&profile), Some(&previous), &encoded)?;
        let _ = app.emit(
            V4_EVENT_LIBRARY_UPDATED,
            json!({ "profileId": profile, "domain": "books" }),
        );
        Ok(())
    })
}

pub fn enqueue_books_diff(
    profile_id: Option<&str>,
    previous_contents: Option<&str>,
    next_contents: &str,
) -> Result<(), String> {
    enqueue_stamped_diff(
        None,
        false,
        &profile_key(profile_id),
        "books",
        previous_contents,
        next_contents,
    )
}

/// Computes and queues a novels delta while the SQLite profile/domain lock is still held.
pub fn enqueue_novels_diff(
    app: &AppHandle,
    shared_book_scope_is_local: bool,
    profile_id: Option<&str>,
    previous_contents: Option<&str>,
    next_contents: &str,
) -> Result<(), String> {
    enqueue_stamped_diff(
        Some(app),
        shared_book_scope_is_local,
        &profile_key(profile_id),
        "novels",
        previous_contents,
        next_contents,
    )
}

/// Queues the repositories and plugins that changed in the novel repository state document.
pub fn enqueue_novel_extensions_diff(
    profile_id: Option<&str>,
    previous_contents: Option<&str>,
    next_contents: &str,
) -> Result<(), String> {
    enqueue_stamped_diff(
        None,
        false,
        &profile_key(profile_id),
        DOC_NOVEL_EXTENSIONS,
        previous_contents,
        next_contents,
    )
}

/// Queues the shareable novel plugin settings that changed.
pub fn enqueue_novel_plugin_settings_diff(
    profile_id: Option<&str>,
    previous_contents: Option<&str>,
    next_contents: &str,
) -> Result<(), String> {
    enqueue_stamped_diff(
        None,
        false,
        &profile_key(profile_id),
        DOC_NOVEL_PLUGIN_SETTINGS,
        previous_contents,
        next_contents,
    )
}

/// Computes exact changed and deleted V4 items between two exported snapshots in $O(N)$ time.
#[cfg(test)]
fn diff_v4_items(
    previous: Vec<V4IncomingItem>,
    next: Vec<V4IncomingItem>,
    device_id: &str,
    now: i64,
) -> Vec<V4IncomingItem> {
    // Without a profile-scoped frontend-loaded set, work deletion cannot be confirmed.
    diff_v4_items_with_work_delete_gate(previous, next, device_id, now, None)
}

fn parent_work_key_for_gate<'a>(entity_type: &str, entity_key: &'a str) -> Option<&'a str> {
    match entity_type {
        "book.work" | "novel.work" | "book.progress" | "novel.history" => Some(entity_key),
        "book.category_assignment"
        | "book.highlight"
        | "book.bookmark"
        | "book.history"
        | "novel.chapter"
        | "novel.bookmark"
        | "novel.category_assignment"
        | "novel.tracking" => Some(
            entity_key
                .split_once('|')
                .map(|(work, _)| work)
                .unwrap_or(entity_key),
        ),
        _ => None,
    }
}

fn diff_v4_items_with_work_delete_gate(
    previous: Vec<V4IncomingItem>,
    next: Vec<V4IncomingItem>,
    device_id: &str,
    now: i64,
    gate: Option<(&str, &HashSet<String>)>,
) -> Vec<V4IncomingItem> {
    let prev_map: HashMap<(String, String), V4IncomingItem> = previous
        .into_iter()
        .map(|item| ((item.entity_type.clone(), item.entity_key.clone()), item))
        .collect();
    let mut next_keys: HashSet<(String, String)> = HashSet::with_capacity(next.len());
    let mut delta = Vec::new();
    let mut counter: i64 = 0;

    for mut item in next {
        let key = (item.entity_type.clone(), item.entity_key.clone());
        next_keys.insert(key.clone());
        let unchanged = prev_map
            .get(&key)
            .is_some_and(|old| old.payload == item.payload && old.deleted == item.deleted);
        if !unchanged {
            item.hlc = Hlc::new(now.max(1), counter, device_id);
            counter += 1;
            delta.push(item);
        }
    }

    // Any entity present before and absent now becomes an explicit durable tombstone,
    // except works (and their children) that were not loaded by the frontend.
    for (key, old) in prev_map {
        if !next_keys.contains(&key) {
            if let Some(parent_work_key) =
                parent_work_key_for_gate(&old.entity_type, &old.entity_key)
            {
                let allowed_for_domain = gate
                    .filter(|(work_type, _)| {
                        (*work_type == "book.work" && old.domain == "books")
                            || (*work_type == "novel.work" && old.domain == "novels")
                    })
                    .is_some_and(|(_, allowed)| allowed.contains(parent_work_key));
                if !allowed_for_domain {
                    continue;
                }
            }
            delta.push(V4IncomingItem {
                client_mutation_id: None,
                domain: old.domain,
                entity_type: old.entity_type,
                entity_key: old.entity_key,
                deleted: true,
                hlc: Hlc::new(now.max(1), counter, device_id),
                payload: Value::Null,
            });
            counter += 1;
        }
    }

    delta
}

async fn push_v4_items(conn: &ActiveV4Connection, items: &[V4IncomingItem]) -> Result<(), String> {
    let client = conn.http_client()?;
    if items.len() <= 250 {
        let url = format!("{}/v4/deltas", conn.base_url);
        let resp = apply_v4_headers(client.post(&url), &conn.access_token)
            .json(&json!({ "items": items }))
            .send()
            .await
            .map_err(|err| err.to_string())?;
        if !resp.status().is_success() {
            return Err(format!(
                "V4 desktop delta push failed: HTTP {}",
                resp.status()
            ));
        }
    } else {
        post_bulk_chunks(&client, conn, items, "V4 desktop bulk push failed").await?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "v4_native_sync_e2e_tests.rs"]
mod native_sync_e2e_tests;

#[cfg(test)]
mod tests {
    use super::*;

    const PNG_HEADER: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];

    #[test]
    fn paired_library_domain_reads_the_other_replication_document() {
        assert_eq!(paired_library_domain(DOC_BOOKS), Some(DOC_NOVELS));
        assert_eq!(paired_library_domain(DOC_NOVELS), Some(DOC_BOOKS));
        assert_eq!(paired_library_domain(DOC_NOVEL_EXTENSIONS), None);
    }

    #[test]
    fn repaired_novel_assignments_are_restamped_after_previous_tombstones() {
        let mut items = vec![V4IncomingItem {
            client_mutation_id: None,
            domain: "novels".into(),
            entity_type: "novel.category_assignment".into(),
            entity_key: "plugin:/novel/1|reading".into(),
            deleted: false,
            hlc: Hlc::new(1, 0, "desktop"),
            payload: json!({"categoryKey":"reading"}),
        }];
        let tombstone_hlc = Hlc::new(20, 0, "desktop");

        restamp_repaired_novel_category_items(
            "profile-novel-category-restamp",
            "desktop",
            100,
            &mut items,
        );

        assert!(items[0].hlc > tombstone_hlc);
        assert!(!items[0].deleted);
    }

    #[test]
    fn novel_category_assignment_key_drift_does_not_create_a_tombstone() {
        let books = json!({
            "booksCategories": [{"id":"cat","name":"Reading","order":0}],
            "booksCategoryAssignments": {"plugin:/novel/1": ["cat"]}
        });
        let before_novels = json!({
            "entries": [{"id":"plugin:/novel/1","path":"/novel/1","source":{"pluginId":"plugin"}}]
        });
        let after_novels = json!({
            "entries": [{"id":"novel:plugin:%2Fnovel%2F1","path":"/novel/1","source":{"pluginId":"plugin"}}]
        });

        let before = export_desktop_novel_category_items(&books, &before_novels, "desktop", 10);
        let after = export_desktop_novel_category_items(&books, &after_novels, "desktop", 10);
        let delta = diff_v4_items(before, after, "desktop", 11);

        assert!(
            !delta
                .iter()
                .any(|item| item.entity_type == "novel.category_assignment" && item.deleted),
            "an ID-format change must not be interpreted as removing a category assignment"
        );
    }

    #[tokio::test]
    async fn novel_category_repair_retries_pages_and_preserves_book_memberships() {
        use axum::{
            extract::Query, http::StatusCode, response::IntoResponse, routing::get, Json, Router,
        };
        use std::sync::atomic::AtomicBool;

        let work_key = canonical_work_key("plugin", "/novel/1");
        let category = V4WireRecord {
            server_seq: 11,
            domain: "novels".into(),
            entity_type: "novel.category".into(),
            entity_key: "reading".into(),
            hlc: Hlc::new(11, 0, "phone"),
            origin_device_id: "phone".into(),
            deleted: false,
            payload: json!({"name":"Reading", "order":0}),
            updated_at_ms: 11,
        };
        let assignment = V4WireRecord {
            server_seq: 22,
            domain: "novels".into(),
            entity_type: "novel.category_assignment".into(),
            entity_key: format!("{work_key}|reading"),
            hlc: Hlc::new(22, 0, "phone"),
            origin_device_id: "phone".into(),
            deleted: false,
            payload: json!({"categoryKey":"reading"}),
            updated_at_ms: 22,
        };
        let deleted_assignment = V4WireRecord {
            deleted: true,
            server_seq: 23,
            ..assignment.clone()
        };
        let unrelated_chapter = V4WireRecord {
            entity_type: "novel.chapter".into(),
            server_seq: 24,
            ..assignment.clone()
        };
        let fail_second_page = Arc::new(AtomicBool::new(true));
        let router = Router::new().route(
            "/v4/snapshot",
            get(move |Query(query): Query<HashMap<String, String>>| {
                let category = category.clone();
                let assignment = assignment.clone();
                let deleted_assignment = deleted_assignment.clone();
                let unrelated_chapter = unrelated_chapter.clone();
                let fail_second_page = Arc::clone(&fail_second_page);
                async move {
                    assert_eq!(query["domain"], "novels");
                    assert_eq!(query["includeTombstones"], "false");
                    assert_eq!(query["asOfSeq"], "42");
                    let (records, has_more, next_after_seq) = match query["afterSeq"].as_str() {
                        "0" => (vec![category], true, 11),
                        "11" => {
                            if fail_second_page.swap(false, Ordering::Relaxed) {
                                return StatusCode::SERVICE_UNAVAILABLE.into_response();
                            }
                            (
                                vec![assignment, deleted_assignment, unrelated_chapter],
                                false,
                                24,
                            )
                        }
                        other => panic!("Unexpected page cursor: {other}"),
                    };
                    Json(V4SnapshotResponse {
                        protocol_version: 4,
                        profile_id: "main".into(),
                        server_seq: 42,
                        min_replayable_seq: 0,
                        server_time_ms: 0,
                        record_count: records.len(),
                        records,
                        has_more,
                        next_after_seq,
                        next_cursor: None,
                    })
                    .into_response()
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let conn = ActiveV4Connection {
            profile_id: "main".into(),
            base_url: format!("http://{}", listener.local_addr().unwrap()),
            access_token: "test-token".into(),
            device_id: "desktop-test".into(),
            tls_cert_sha256: None,
        };
        let test_server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let client = reqwest::Client::new();
        let error = fetch_novel_category_repair_records(&client, &conn, 42)
            .await
            .unwrap_err();
        assert!(error.contains("HTTP 503"));

        // Read the same cursor shape a pre-upgrade Desktop already saved.
        let cursor_file: V4DesktopCursorFile = serde_json::from_value(json!({
            "cursors": {"https://core::main": 42}
        }))
        .unwrap();
        assert_eq!(cursor_file.cursors.get("https://core::main"), Some(&42));
        assert!(!cursor_file
            .novel_category_repairs
            .contains("https://core::main"));

        let records = fetch_novel_category_repair_records(&client, &conn, 42)
            .await
            .unwrap();
        assert_eq!(records.len(), 2);
        assert!(records.iter().all(|record| record.server_seq < 42));
        let mut books = json!({
            "books": [],
            "booksCategories": [{"id":"shared-reading-id", "name":"Reading", "order":0}],
            "booksCategoryAssignments": {
                "book-local-id": ["shared-reading-id"],
                "novel-local-id": []
            }
        });
        let novels = json!({"entries":[{
            "id":"novel-local-id", "path":"/novel/1", "source":{"pluginId":"plugin"}
        }]});

        assert!(apply_v4_novel_categories_to_desktop_books(
            &mut books, &novels, &records
        ));
        assert_eq!(
            books["booksCategoryAssignments"]["novel-local-id"],
            json!(["shared-reading-id"])
        );
        assert_eq!(
            books["booksCategoryAssignments"]["book-local-id"],
            json!(["shared-reading-id"])
        );
        assert_eq!(books["booksCategories"].as_array().unwrap().len(), 1);
        assert!(!apply_v4_novel_categories_to_desktop_books(
            &mut books, &novels, &records
        ));
        test_server.abort();
    }

    #[test]
    fn remote_book_asset_lanes_keep_file_and_cover_independent() {
        let book = json!({
            "assetFingerprint": "a".repeat(64), "subtype": "epub", "byteSize": 123,
            "coverAssetSha256": "b".repeat(64), "coverAssetByteSize": 12,
            "coverAssetMimeType": "image/png"
        });
        let lanes = remote_book_asset_lanes(&book);
        assert_eq!(lanes.len(), 2);
        assert_eq!(lanes[0].kind, BookAssetKind::File);
        assert_eq!(lanes[1].kind, BookAssetKind::Cover);

        let large_pdf = json!({
            "assetFingerprint": "c".repeat(64),
            "subtype": "pdf",
            "byteSize": 1024_i64 * 1024 * 1024
        });
        assert_eq!(remote_book_asset_lanes(&large_pdf).len(), 1);
    }

    #[test]
    fn startup_scan_finds_assets_for_existing_synced_books_without_local_paths() {
        let persisted = json!({
            "books": [{
                "id": "already-synced",
                "assetFingerprint": "a".repeat(64),
                "subtype": "pdf",
                "byteSize": 321,
                "coverAssetSha256": "b".repeat(64),
                "coverAssetByteSize": 12,
                "coverAssetMimeType": "image/png"
            }]
        });

        let candidates = synced_book_asset_candidates(&persisted);

        assert_eq!(candidates.len(), 2);
        assert!(candidates.iter().any(|(book_sha, book, lane)| {
            book_sha == &"a".repeat(64)
                && book["id"] == "already-synced"
                && book.get("assetPath").is_none()
                && lane.kind == BookAssetKind::File
        }));
        assert!(candidates.iter().any(|(_, book, lane)| {
            book.get("coverPath").is_none() && lane.kind == BookAssetKind::Cover
        }));
    }

    #[test]
    fn verified_asset_cache_expires_when_the_local_file_changes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cached.epub");
        std::fs::write(&path, b"original").unwrap();
        let key = "cache-invalidation-profile:publication";
        let local_path = path.to_str().unwrap();
        record_book_asset_verified(key, Some(local_path));
        assert_eq!(verified_book_asset_path(key).as_deref(), Some(local_path));

        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(946_684_800))
            .unwrap();
        assert!(verified_book_asset_path(key).is_none());
        record_book_asset_verified(key, Some(local_path));
        drop(file);
        std::fs::remove_file(&path).unwrap();
        assert!(verified_book_asset_path(key).is_none());
    }

    #[test]
    fn book_asset_retry_backoff_is_exponential_and_bounded() {
        assert_eq!(book_asset_retry_delay(0), Duration::from_secs(5));
        assert_eq!(book_asset_retry_delay(1), Duration::from_secs(10));
        assert_eq!(book_asset_retry_delay(20), Duration::from_secs(300));
        assert_ne!(
            book_asset_retry_key("profile", &"a".repeat(64), BookAssetKind::File),
            book_asset_retry_key("profile", &"a".repeat(64), BookAssetKind::Cover),
        );
    }

    #[test]
    fn queued_book_asset_uploads_coalesce_per_profile() {
        let mut queue = BookAssetUploadQueue::default();
        assert!(queue.enqueue("profile-a", HashSet::from(["a".into()])));
        assert!(!queue.enqueue("profile-a", HashSet::from(["b".into()])));
        assert!(queue.enqueue("profile-b", HashSet::from(["c".into()])));

        assert_eq!(
            queue.take_pending("profile-a").unwrap(),
            HashSet::from(["a".into(), "b".into()])
        );
        assert!(queue.running_profiles.contains("profile-a"));
        assert_eq!(
            queue.take_pending("profile-b").unwrap(),
            HashSet::from(["c".into()])
        );
        assert!(queue.take_pending("profile-a").is_none());
        assert!(!queue.running_profiles.contains("profile-a"));
    }

    #[test]
    fn stopping_profile_cancels_transfers_and_discards_queued_uploads() {
        let profile_id = format!("asset-stop-test-{}", uuid::Uuid::new_v4());
        reset_profile_asset_transfers(&profile_id);
        let cancellation = profile_asset_transfer_cancellation_receiver(&profile_id);
        {
            let mut queue = BOOK_ASSET_UPLOAD_QUEUE
                .get_or_init(|| StdMutex::new(BookAssetUploadQueue::default()))
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            assert!(queue.enqueue(&profile_id, HashSet::from(["asset".into()])));
        }

        cancel_profile_asset_transfers(&profile_id);

        assert!(*cancellation.borrow());
        let mut queue = BOOK_ASSET_UPLOAD_QUEUE
            .get_or_init(|| StdMutex::new(BookAssetUploadQueue::default()))
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        assert!(queue.take_pending(&profile_id).is_none());
        assert!(!queue.running_profiles.contains(&profile_id));
    }

    #[test]
    fn interrupted_asset_download_removes_its_temporary_file() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("partial-download.tmp");
        std::fs::write(&path, b"partial bytes").unwrap();

        drop(TempAssetFileCleanup(path.clone()));

        assert!(!path.exists());
    }

    #[test]
    fn novel_delete_prunes_only_when_using_the_same_local_books_scope() {
        let previous = json!({
            "entries": [{"id":"novel-local-id","path":"/novel/1","source":{"pluginId":"source.example"}}]
        });
        let next = json!({"entries": []});
        let mut books = json!({
            "booksCategoryAssignments": {
                "novel-local-id": ["shared-category-id"],
                "book-local-id": ["shared-category-id"]
            }
        });

        assert!(!prune_local_novel_category_assignments(
            &mut books, &previous, &next, false
        ));
        assert_eq!(
            books["booksCategoryAssignments"]["novel-local-id"],
            json!(["shared-category-id"])
        );
        assert!(prune_local_novel_category_assignments(
            &mut books, &previous, &next, true
        ));
        assert!(books["booksCategoryAssignments"]
            .get("novel-local-id")
            .is_none());
        assert_eq!(
            books["booksCategoryAssignments"]["book-local-id"],
            json!(["shared-category-id"])
        );
    }

    #[test]
    fn core_generic_asset_content_type_uses_synced_mime_metadata() {
        assert!(remote_asset_content_type_matches(
            "image/png",
            Some("application/octet-stream")
        ));
        assert!(remote_asset_content_type_matches(
            "application/pdf",
            Some("application/pdf")
        ));
        assert!(!remote_asset_content_type_matches(
            "image/png",
            Some("image/jpeg")
        ));
    }

    #[tokio::test]
    async fn v4_book_download_verifies_and_materializes_a_core_asset() {
        use axum::{
            extract::Path as AxumPath,
            http::{
                header::{CONTENT_LENGTH, CONTENT_TYPE},
                HeaderValue, StatusCode,
            },
            response::IntoResponse,
            routing::get,
            Router,
        };

        let bytes = b"verified epub payload".to_vec();
        let sha256 = format!("{:x}", Sha256::digest(&bytes));
        let expected_sha = sha256.clone();
        let response_bytes = bytes.clone();
        let tampered = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let tampered_response = Arc::clone(&tampered);
        let app = Router::new().route(
            "/v4/assets/:sha256",
            get(move |AxumPath(request_sha): AxumPath<String>| {
                let mut bytes = response_bytes.clone();
                if tampered_response.load(Ordering::Relaxed) {
                    bytes[0] ^= 1;
                }
                let expected_sha = expected_sha.clone();
                async move {
                    if request_sha != expected_sha {
                        return StatusCode::NOT_FOUND.into_response();
                    }
                    let size = bytes.len().to_string();
                    let mut response = (StatusCode::OK, bytes).into_response();
                    response.headers_mut().insert(
                        "x-epigraph-asset-sha256",
                        HeaderValue::from_str(&request_sha).unwrap(),
                    );
                    response.headers_mut().insert(
                        reqwest::header::ETAG,
                        HeaderValue::from_str(&format!("\"{request_sha}\"")).unwrap(),
                    );
                    response
                        .headers_mut()
                        .insert(CONTENT_LENGTH, HeaderValue::from_str(&size).unwrap());
                    response.headers_mut().insert(
                        CONTENT_TYPE,
                        HeaderValue::from_static("application/octet-stream"),
                    );
                    response
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        let conn = ActiveV4Connection {
            profile_id: "profile-a".into(),
            base_url: origin,
            access_token: "test-token".into(),
            device_id: "desktop-test".into(),
            tls_cert_sha256: None,
        };
        let lane = RemoteBookAssetLane {
            kind: BookAssetKind::File,
            sha256: sha256.clone(),
            byte_size: bytes.len() as u64,
            mime_type: "application/epub+zip".into(),
            extension: "epub",
            local_path_field: "assetPath",
        };
        let dir = tempfile::tempdir().unwrap();

        let local_path =
            download_v4_book_asset_to(&reqwest::Client::new(), &conn, &lane, dir.path())
                .await
                .unwrap();

        assert_eq!(
            PathBuf::from(&local_path),
            dir.path().join("epubs").join(format!("{sha256}.epub"))
        );
        assert_eq!(std::fs::read(&local_path).unwrap(), bytes);
        tampered.store(true, Ordering::Relaxed);
        let error = download_v4_book_asset_to(&reqwest::Client::new(), &conn, &lane, dir.path())
            .await
            .unwrap_err();
        assert!(error.contains("SHA-256 verification"));
        assert_eq!(std::fs::read(&local_path).unwrap(), bytes);
        assert_eq!(
            std::fs::read_dir(dir.path().join("epubs")).unwrap().count(),
            1
        );
        server.abort();
    }

    #[tokio::test]
    async fn new_book_cover_gets_a_fingerprint_that_reaches_the_v4_record() {
        let dir = tempfile::tempdir().unwrap();
        let cover = dir.path().join("cover.png");
        std::fs::write(&cover, PNG_HEADER).unwrap();
        let cover_path = cover.to_string_lossy().into_owned();
        let sha = "a".repeat(64);
        let synced = "c".repeat(64);
        let mut doc = json!({
            "books": [
                { "id": "new", "assetFingerprint": sha, "title": "New", "subtype": "epub",
                  "coverPath": cover_path },
                { "id": "synced", "assetFingerprint": "b".repeat(64), "title": "Synced",
                  "subtype": "pdf", "coverPath": cover_path,
                  "coverAssetSha256": synced, "coverAssetByteSize": 99,
                  "coverAssetMimeType": "image/jpeg" },
                { "id": "bare", "assetFingerprint": "d".repeat(64), "title": "No cover",
                  "subtype": "pdf" }
            ]
        });

        let filled = books_missing_cover_metadata(&doc).await;
        assert_eq!(filled.keys().collect::<Vec<_>>(), vec![&sha]);
        assert!(apply_filled_cover_metadata(&mut doc, &filled));

        let book = &doc["books"][0];
        assert_eq!(book["coverAssetByteSize"], json!(PNG_HEADER.len()));
        assert_eq!(book["coverAssetMimeType"], json!("image/png"));
        assert_eq!(book["hasCover"], json!(true));
        assert_eq!(doc["books"][1]["coverAssetSha256"], json!(synced));
        assert!(doc["books"][2].get("coverAssetSha256").is_none());

        let exported = export_desktop_books_to_v4(&doc, "desktop-1", 1_000);
        let record = exported
            .iter()
            .find(|item| item.entity_type == "book.work" && item.entity_key == sha)
            .expect("book.work record");
        assert_eq!(
            record.payload["coverSha256"],
            doc["books"][0]["coverAssetSha256"]
        );
        // A second pass finds nothing left to fill.
        assert!(books_missing_cover_metadata(&doc).await.is_empty());
    }

    #[tokio::test]
    async fn book_without_a_file_size_gets_one_that_reaches_the_v4_record() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("book.epub");
        std::fs::write(&file, b"epub bytes").unwrap();
        let sha = "a".repeat(64);
        let mut doc = json!({
            "books": [
                { "id": "new", "assetFingerprint": sha, "title": "New", "subtype": "epub",
                  "assetPath": file.to_string_lossy(), "byteSize": null },
                { "id": "sized", "assetFingerprint": "b".repeat(64), "title": "Sized",
                  "subtype": "epub", "assetPath": file.to_string_lossy(), "byteSize": 3 },
                { "id": "gone", "assetFingerprint": "c".repeat(64), "title": "Gone",
                  "subtype": "epub", "assetPath": dir.path().join("missing.epub").to_string_lossy() }
            ]
        });

        let filled = books_missing_cover_metadata(&doc).await;
        assert_eq!(filled.keys().collect::<Vec<_>>(), vec![&sha]);
        assert!(apply_filled_cover_metadata(&mut doc, &filled));
        assert_eq!(doc["books"][0]["byteSize"], json!(10));
        assert_eq!(doc["books"][1]["byteSize"], json!(3));
        assert!(doc["books"][0].get("coverAssetSha256").is_none());

        let exported = export_desktop_books_to_v4(&doc, "desktop-1", 1_000);
        let record = exported
            .iter()
            .find(|item| item.entity_type == "book.work" && item.entity_key == sha)
            .expect("book.work record");
        assert_eq!(record.payload["byteSize"], json!(10));
        assert_eq!(remote_book_asset_lanes(&doc["books"][0]).len(), 1);
        assert!(books_missing_cover_metadata(&doc).await.is_empty());
        // A size already set while the file was read is kept.
        let mut raced = doc.clone();
        raced["books"][0]["byteSize"] = json!(7);
        assert!(!apply_filled_cover_metadata(&mut raced, &filled));
        assert_eq!(raced["books"][0]["byteSize"], json!(7));
    }

    #[tokio::test]
    async fn cover_fingerprint_is_not_applied_when_the_cover_changed_meanwhile() {
        let dir = tempfile::tempdir().unwrap();
        let cover = dir.path().join("cover.png");
        std::fs::write(&cover, PNG_HEADER).unwrap();
        let sha = "a".repeat(64);
        let doc = json!({
            "books": [{ "id": "new", "assetFingerprint": sha, "title": "New", "subtype": "epub",
                        "coverPath": cover.to_string_lossy() }]
        });
        let filled = books_missing_cover_metadata(&doc).await;
        assert_eq!(filled.len(), 1);

        let mut replaced = doc.clone();
        replaced["books"][0]["coverPath"] = json!("C:/elsewhere/other.png");
        assert!(!apply_filled_cover_metadata(&mut replaced, &filled));
        assert!(replaced["books"][0].get("coverAssetSha256").is_none());

        let mut removed = json!({ "books": [] });
        assert!(!apply_filled_cover_metadata(&mut removed, &filled));
    }

    #[test]
    fn diff_v4_item_work_tombstones_require_a_frontend_loaded_key() {
        let sha1 = "a".repeat(64);
        let sha2 = "b".repeat(64);
        let prev_doc = json!({
            "books": [
                { "id": "b1", "assetFingerprint": sha1, "title": "Book One", "subtype": "epub" },
                { "id": "b2", "assetFingerprint": sha2, "title": "Book Two", "subtype": "pdf" }
            ]
        });
        let next_doc = json!({
            "books": [
                { "id": "b1", "assetFingerprint": sha1, "title": "Book One (Edited)", "subtype": "epub" }
            ]
        });

        let prev = export_desktop_books_to_v4(&prev_doc, "desktop-1", 1_000);
        let next = export_desktop_books_to_v4(&next_doc, "desktop-1", 2_000);
        let delta = diff_v4_items(prev, next, "desktop-1", 2_000);

        assert_eq!(delta.len(), 1);
        let edited = delta.iter().find(|i| i.entity_key == sha1).unwrap();
        assert!(!edited.deleted);
        assert_eq!(edited.payload["title"], json!("Book One (Edited)"));
        assert!(!delta
            .iter()
            .any(|item| item.entity_type == "book.work" && item.deleted));

        let loaded = HashSet::from([sha2.clone()]);
        let prev = export_desktop_books_to_v4(&prev_doc, "desktop-1", 1_000);
        let next = export_desktop_books_to_v4(&next_doc, "desktop-1", 2_000);
        let delta = diff_v4_items_with_work_delete_gate(
            prev,
            next,
            "desktop-1",
            2_000,
            Some(("book.work", &loaded)),
        );
        assert_eq!(delta.len(), 2);
        let deleted = delta.iter().find(|i| i.entity_key == sha2).unwrap();
        assert!(deleted.deleted);
    }

    #[test]
    fn revision_advances_on_remote_save_and_marks_queued_frontend_write_stale() {
        let profile = "revision-safety-regression";
        let _guard = with_library_state_lock(Some(profile), "books", || {
            note_library_loaded(Some(profile), "books");
            assert!(!frontend_write_is_stale(Some(profile), "books"));
            note_library_saved(Some(profile), "books", false);
            assert!(frontend_write_is_stale(Some(profile), "books"));
            Ok(())
        });
        assert!(_guard.is_ok());
    }

    #[test]
    fn initial_desktop_export_uses_baseline_hlc_and_keeps_local_work_tombstones() {
        let sha = "c".repeat(64);
        let books = json!({ "books": [{"id":"local","assetFingerprint":sha,"title":"Local","subtype":"epub"}] });
        let novels = json!({ "entries": [{"id":"n1","source":{"pluginId":"p"},"path":"/local","title":"Local novel"}] });
        let exported_books = export_desktop_books_to_v4(&books, "desktop", 1);
        let exported_novels = export_desktop_novels_to_v4(&novels, "desktop", 1);
        assert!(!exported_books.is_empty());
        assert!(!exported_novels.is_empty());
        assert!(exported_books
            .iter()
            .chain(exported_novels.iter())
            .all(|item| item.hlc.ts_ms == 1));
        assert!(exported_books
            .windows(2)
            .all(|pair| pair[0].hlc.counter < pair[1].hlc.counter));
        assert!(exported_novels
            .windows(2)
            .all(|pair| pair[0].hlc.counter < pair[1].hlc.counter));

        let tombstone = V4WireRecord {
            server_seq: 1,
            domain: "books".into(),
            entity_type: "book.work".into(),
            entity_key: "c".repeat(64),
            hlc: Hlc::new(5, 0, "remote"),
            origin_device_id: "remote".into(),
            deleted: true,
            payload: Value::Null,
            updated_at_ms: 5,
        };
        let keys = HashSet::from(["c".repeat(64)]);
        assert!(initial_snapshot_records(&[tombstone], "books", &keys, true).is_empty());
    }

    #[test]
    fn local_publish_hlc_advances_after_observing_remote_hlc() {
        let profile = "hlc-order-regression";
        observe_profile_hlc(profile, &Hlc::new(50_000, 9, "remote"));
        let first = next_profile_hlc(profile, "desktop", 40_000);
        let second = next_profile_hlc(profile, "desktop", 40_000);
        assert!(first > Hlc::new(50_000, 9, "remote"));
        assert!(second > first);
    }

    #[test]
    fn unloaded_stale_book_write_restores_all_books_and_never_tombstones_them() {
        let profile = "test-unloaded-books";
        let books = (0..5).map(|index| json!({
            "id": format!("local-{index}"), "assetFingerprint": format!("{:064x}", index + 1),
            "title": format!("Book {index}"), "subtype": "epub", "assetPath": format!("asset-{index}"),
        })).collect::<Vec<_>>();
        let previous = json!({
            "version":1,"books":books,
            "bookProgress":(0..5).map(|index| json!({"bookId":format!("local-{index}"),"progressPercent":0.2})).collect::<Vec<_>>(),
            "bookBookmarks":(0..5).map(|index| if index == 4 {
                json!({"bookId":"local-4","savedAt":4,"location":"epubcfi(/6/4)"})
            } else {
                json!({"bookmarkId":format!("bookmark-{index}"),"bookId":format!("local-{index}")})
            }).collect::<Vec<_>>(),
            "bookHighlights":(0..5).map(|index| json!({"highlightId":format!("highlight-{index}"),"bookId":format!("local-{index}")})).collect::<Vec<_>>(),
            "bookHistory":(0..5).map(|index| json!({"historyId":format!("history-{index}"),"bookId":format!("local-{index}")})).collect::<Vec<_>>(),
            "booksCategories":[{"id":"cat-a","name":"Reading","order":0}],
            "booksCategoryAssignments":(0..5).map(|index| (format!("local-{index}"), json!(["cat-a"]))).collect::<serde_json::Map<_,_>>(),
        });
        let stale = json!({"version":1,"books":[],"bookProgress":[],"bookBookmarks":[],"booksCategories":[],"booksCategoryAssignments":{}});
        let reconciled = reconcile_frontend_book_write(
            Some(profile),
            Some(&previous.to_string()),
            &stale.to_string(),
        )
        .unwrap();
        let reconciled: Value = serde_json::from_str(&reconciled).unwrap();
        assert_eq!(reconciled["books"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["bookProgress"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["bookBookmarks"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["bookHighlights"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["bookHistory"].as_array().unwrap().len(), 5);
        assert_eq!(
            reconciled["booksCategoryAssignments"]
                .as_object()
                .unwrap()
                .len(),
            5
        );
        assert_eq!(reconciled["booksCategories"].as_array().unwrap().len(), 1);
        let previous_items = export_desktop_books_to_v4(&previous, "desktop", 100);
        let next_items = export_desktop_books_to_v4(&reconciled, "desktop", 100);
        let no_loaded_keys = HashSet::new();
        let delta = diff_v4_items_with_work_delete_gate(
            previous_items,
            next_items,
            "desktop",
            101,
            Some(("book.work", &no_loaded_keys)),
        );
        assert_eq!(
            delta
                .iter()
                .filter(|item| item.entity_type == "book.work" && item.deleted)
                .count(),
            0
        );
    }

    #[test]
    fn loaded_book_write_can_delete_exactly_the_removed_book() {
        let profile = "test-loaded-book-delete";
        let previous = json!({"entries":[],"books":(0..5).map(|index| json!({
            "id":format!("book-{index}"),"assetFingerprint":format!("{:064x}", index + 1),"title":format!("Book {index}"),"subtype":"epub"
        })).collect::<Vec<_>>()});
        note_books_loaded_by_frontend(Some(profile), &previous.to_string());
        let next = json!({"books":previous["books"].as_array().unwrap().iter().take(4).cloned().collect::<Vec<_>>()});
        let reconciled = reconcile_frontend_book_write(
            Some(profile),
            Some(&previous.to_string()),
            &next.to_string(),
        )
        .unwrap();
        let reconciled: Value = serde_json::from_str(&reconciled).unwrap();
        assert_eq!(reconciled["books"].as_array().unwrap().len(), 4);
        let prior_items = export_desktop_books_to_v4(&previous, "desktop", 100);
        let next_items = export_desktop_books_to_v4(&reconciled, "desktop", 100);
        let loaded = loaded_books()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(profile)
            .unwrap()
            .clone();
        let delta = diff_v4_items_with_work_delete_gate(
            prior_items,
            next_items,
            "desktop",
            101,
            Some(("book.work", &loaded)),
        );
        let tombstones = delta
            .iter()
            .filter(|item| item.entity_type == "book.work" && item.deleted)
            .collect::<Vec<_>>();
        assert_eq!(tombstones.len(), 1);
        assert_eq!(tombstones[0].entity_key, format!("{:064x}", 5));
    }

    #[test]
    fn a_novel_library_created_by_sync_names_its_profile_and_keeps_an_existing_scope() {
        let mut created = json!({ "entries": [], "scopeKey": null });
        stamp_novel_library_scope(&mut created, " Main ");
        assert_eq!(created["scopeKey"], "profile:main");
        let mut missing = json!({ "entries": [] });
        stamp_novel_library_scope(&mut missing, "main");
        assert_eq!(missing["scopeKey"], "profile:main");
        let mut existing = json!({ "entries": [], "scopeKey": "profile:other" });
        stamp_novel_library_scope(&mut existing, "main");
        assert_eq!(existing["scopeKey"], "profile:other");
    }

    #[test]
    fn a_novel_screen_save_after_a_sync_apply_republishes_only_real_edits() {
        let profile = "test-novel-screen-save-after-apply";
        let entry = json!({"id":"novel-1","path":"/novel/1","title":"Novel","source":{"pluginId":"plugin.test","lang":"en"},"addedAt":1,"updatedAt":1});
        let chapter = |index: u32| {
            json!({
            "id":format!("chapter-{index}"),"novelId":"novel-1","path":format!("/novel/1/{index}"),
            "title":format!("Chapter {index}"),"order":index,"releaseTime":null,"unread":true,"updatedAt":5
            })
        };
        // What a sync apply stores: sync-only fields, a phone bookmark and a known upload date.
        let applied = |index: u32| {
            let mut value = chapter(index);
            let row = value.as_object_mut().unwrap();
            row.insert("chapterNumber".into(), json!(f64::from(index) + 0.5));
            row.insert("isBookmarked".into(), json!(index == 1 || index == 4));
            row.insert("progress".into(), json!(if index == 2 { 0.7 } else { 0.0 }));
            row.insert(
                "releaseTime".into(),
                json!(if index == 3 { 1_700_000_000_000_i64 } else { 0 }),
            );
            value
        };
        let previous = json!({
            "version":1,"scopeKey":"profile","entries":[entry.clone()],
            "chapters":[applied(1),applied(2),applied(3),applied(4)],
            "progress":[],"bookmarks":[{"novelId":"novel-1","chapterId":"chapter-4","syncId":"bookmark-4","savedAt":4}],"history":[]
        });
        note_novels_loaded_by_frontend(Some(profile), &previous.to_string());
        let screen = |chapters: Vec<Value>, bookmarks: Value| {
            json!({
            "version":1,"scopeKey":"profile","entries":[entry.clone()],
            "chapters":chapters,"progress":[],"bookmarks":bookmarks,"history":[]
            })
        };
        let delta_for = |next: Value| {
            let reconciled = reconcile_frontend_novel_write(
                Some(profile),
                Some(&previous.to_string()),
                &next.to_string(),
            )
            .unwrap();
            let reconciled: Value = serde_json::from_str(&reconciled).unwrap();
            diff_v4_items(
                export_desktop_novels_to_v4(&previous, "desktop", 100),
                export_desktop_novels_to_v4(&reconciled, "desktop", 100),
                "desktop",
                101,
            )
        };

        let unchanged = screen(
            (1..=4).map(chapter).collect(),
            json!([{"novelId":"novel-1","chapterId":"chapter-4","syncId":"bookmark-4","savedAt":4}]),
        );
        assert!(
            delta_for(unchanged).is_empty(),
            "a save without edits must not republish chapters"
        );

        let mut read = (1..=4).map(chapter).collect::<Vec<_>>();
        read[1]["unread"] = json!(false);
        let delta = delta_for(screen(
            read,
            json!([{"novelId":"novel-1","chapterId":"chapter-4","syncId":"bookmark-4","savedAt":4}]),
        ));
        assert_eq!(delta.len(), 1);
        assert_eq!(delta[0].payload["isRead"], json!(true));
        assert_eq!(delta[0].payload["progressPercent"], json!(0.7));
        assert_eq!(delta[0].payload["chapterNumber"], json!(2.5));

        // Saving a bookmark on chapter 2 and removing the one on chapter 4 reach sync; the
        // phone's bookmark on chapter 1 is kept.
        let delta = delta_for(screen(
            (1..=4).map(chapter).collect(),
            json!([{"novelId":"novel-1","chapterId":"chapter-2","syncId":"bookmark-2","savedAt":6}]),
        ));
        let bookmarked = |key: &str| {
            delta
                .iter()
                .find(|item| item.entity_type == "novel.chapter" && item.entity_key.ends_with(key))
                .map(|item| item.payload["isBookmarked"].clone())
        };
        assert_eq!(bookmarked("/novel/1/2"), Some(json!(true)));
        assert_eq!(bookmarked("/novel/1/4"), Some(json!(false)));
        assert_eq!(bookmarked("/novel/1/1"), None);
    }

    #[test]
    fn unloaded_stale_novel_write_restores_all_novels_and_loaded_delete_is_allowed() {
        let profile = "test-novel-stale-write";
        let entries = (0..5).map(|index| json!({
            "id":format!("novel-{index}"),"path":format!("/novel/{index}"),"title":format!("Novel {index}"),
            "source":{"pluginId":"plugin.test","lang":"en"},"addedAt":1,"updatedAt":1
        })).collect::<Vec<_>>();
        let previous = json!({
            "version":1,"scopeKey":"profile","entries":entries,
            "chapters":(0..5).map(|index| json!({"id":format!("chapter-{index}"),"novelId":format!("novel-{index}")})).collect::<Vec<_>>(),
            "progress":(0..5).map(|index| json!({"novelId":format!("novel-{index}")})).collect::<Vec<_>>(),
            "bookmarks":(0..5).map(|index| if index == 4 {
                json!({"novelId":"novel-4","chapterId":"chapter-4","savedAt":4,"locator":"chapter-position"})
            } else {
                json!({"novelId":format!("novel-{index}"),"syncId":format!("bookmark-{index}")})
            }).collect::<Vec<_>>(),
            "history":(0..5).map(|index| if index == 4 {
                json!({"novelId":"novel-4","chapterId":"chapter-4","readAt":4,"locator":"chapter-position"})
            } else {
                json!({"novelId":format!("novel-{index}"),"historyId":format!("history-{index}")})
            }).collect::<Vec<_>>()
        });
        let stale = json!({"version":1,"scopeKey":"profile","entries":[],"chapters":[],"progress":[],"bookmarks":[],"history":[]});
        let reconciled = reconcile_frontend_novel_write(
            Some(profile),
            Some(&previous.to_string()),
            &stale.to_string(),
        )
        .unwrap();
        let reconciled: Value = serde_json::from_str(&reconciled).unwrap();
        assert_eq!(reconciled["entries"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["chapters"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["progress"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["bookmarks"].as_array().unwrap().len(), 5);
        assert_eq!(reconciled["history"].as_array().unwrap().len(), 5);
        let prior = export_desktop_novels_to_v4(&previous, "desktop", 100);
        let next = export_desktop_novels_to_v4(&reconciled, "desktop", 100);
        let no_loaded = HashSet::new();
        let delta = diff_v4_items_with_work_delete_gate(
            prior.clone(),
            next,
            "desktop",
            101,
            Some(("novel.work", &no_loaded)),
        );
        assert_eq!(
            delta
                .iter()
                .filter(|item| item.entity_type == "novel.work" && item.deleted)
                .count(),
            0
        );

        note_novels_loaded_by_frontend(Some(profile), &previous.to_string());
        let next = json!({"entries":previous["entries"].as_array().unwrap().iter().take(4).cloned().collect::<Vec<_>>()});
        let reconciled = reconcile_frontend_novel_write(
            Some(profile),
            Some(&previous.to_string()),
            &next.to_string(),
        )
        .unwrap();
        let reconciled: Value = serde_json::from_str(&reconciled).unwrap();
        assert_eq!(reconciled["entries"].as_array().unwrap().len(), 4);
        let allowed = loaded_novels()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(profile)
            .unwrap()
            .clone();
        let delta = diff_v4_items_with_work_delete_gate(
            prior,
            export_desktop_novels_to_v4(&reconciled, "desktop", 100),
            "desktop",
            101,
            Some(("novel.work", &allowed)),
        );
        assert_eq!(
            delta
                .iter()
                .filter(|item| item.entity_type == "novel.work" && item.deleted)
                .count(),
            1
        );
    }

    #[test]
    fn unloaded_work_never_emits_child_tombstones_even_on_fresh_diff() {
        let sha_unloaded = "d".repeat(64);
        let sha_loaded = "e".repeat(64);
        let prev_doc = json!({
            "books": [
                { "id": "b-unloaded", "assetFingerprint": sha_unloaded, "title": "Unloaded", "subtype": "epub" },
                { "id": "b-loaded", "assetFingerprint": sha_loaded, "title": "Loaded", "subtype": "epub" }
            ],
            "bookProgress": [
                { "bookId": "b-unloaded", "progressPercent": 0.5 },
                { "bookId": "b-loaded", "progressPercent": 0.5 }
            ],
            "bookBookmarks": [
                { "bookmarkId": "bm-unloaded", "bookId": "b-unloaded", "location": "epubcfi(/6/2)" },
                { "bookmarkId": "bm-loaded", "bookId": "b-loaded", "location": "epubcfi(/6/4)" }
            ]
        });
        let next_doc = json!({
            "books": [
                { "id": "b-loaded", "assetFingerprint": sha_loaded, "title": "Loaded", "subtype": "epub" }
            ],
            "bookProgress": [
                { "bookId": "b-loaded", "progressPercent": 0.5 }
            ],
            "bookBookmarks": []
        });
        let prev = export_desktop_books_to_v4(&prev_doc, "desktop", 100);
        let next = export_desktop_books_to_v4(&next_doc, "desktop", 200);
        let loaded = HashSet::from([sha_loaded.clone()]);
        let delta = diff_v4_items_with_work_delete_gate(
            prev,
            next,
            "desktop",
            200,
            Some(("book.work", &loaded)),
        );
        // Only the loaded book's bookmark tombstone should be emitted; the unloaded work and its children must emit 0 tombstones.
        assert_eq!(delta.len(), 1);
        assert!(delta[0].deleted);
        assert_eq!(delta[0].entity_type, "book.bookmark");
        assert_eq!(delta[0].entity_key, format!("{sha_loaded}|bm-loaded"));
    }

    fn queued_book_doc(title: &str) -> String {
        json!({ "books": [{ "id": "b1", "assetFingerprint": "f".repeat(64), "title": title, "subtype": "epub" }] }).to_string()
    }

    fn queued_profile(profile: &str) {
        profile_devices()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(profile.to_owned(), "desktop-outbox".to_owned());
    }

    #[tokio::test]
    async fn offline_edits_wait_and_go_out_once_with_their_own_time() {
        use axum::{extract::State, http::StatusCode, routing::post, Json, Router};

        let dir = tempfile::tempdir().unwrap();
        let _state = crate::syncd_desktop::DesktopStateDirTestGuard::override_with(dir.path());
        let profile = "test-outbox-offline";
        queued_profile(profile);

        // Nothing is connected: the paused desktop keeps the latest edit of the record.
        enqueue_books_diff(
            Some(profile),
            Some(&queued_book_doc("v0")),
            &queued_book_doc("v1"),
        )
        .unwrap();
        let first = outbox::batch(profile, "books", 10).unwrap();
        enqueue_books_diff(
            Some(profile),
            Some(&queued_book_doc("v1")),
            &queued_book_doc("v2"),
        )
        .unwrap();
        let waiting = outbox::batch(profile, "books", 10).unwrap();
        assert_eq!(waiting.len(), 1);
        assert_eq!(waiting[0].payload["title"], json!("v2"));
        assert!(waiting[0].hlc > first[0].hlc);

        // A send that finished after the second edit leaves that edit waiting.
        outbox::remove(profile, &first).unwrap();
        assert_eq!(outbox::batch(profile, "books", 10).unwrap().len(), 1);

        // The Core fails once, then takes it.
        type Seen = Arc<StdMutex<Vec<Value>>>;
        let seen: Seen = Arc::default();
        let app = Router::new()
            .route(
                "/v4/deltas",
                post(
                    |State(seen): State<Seen>, Json(body): Json<Value>| async move {
                        let mut seen = seen.lock().unwrap();
                        seen.push(body);
                        if seen.len() == 1 {
                            StatusCode::SERVICE_UNAVAILABLE
                        } else {
                            StatusCode::OK
                        }
                    },
                ),
            )
            .with_state(seen.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base_url = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let conn = ActiveV4Connection {
            profile_id: profile.to_owned(),
            base_url,
            access_token: "token".to_owned(),
            device_id: "desktop-outbox".to_owned(),
            tls_cert_sha256: None,
        };

        assert!(send_outbox(&conn).await.is_err());
        assert_eq!(outbox::batch(profile, "books", 10).unwrap().len(), 1);
        send_outbox(&conn).await.unwrap();
        assert!(outbox::domains(profile).unwrap().is_empty());
        send_outbox(&conn).await.unwrap();
        server.abort();

        let seen = seen.lock().unwrap();
        assert_eq!(seen.len(), 2, "an empty outbox sends nothing");
        assert_eq!(seen[0], seen[1]);
        assert_eq!(
            seen[1]["items"][0]["hlc"],
            serde_json::to_value(&waiting[0].hlc).unwrap()
        );
    }

    #[test]
    fn only_marking_a_book_unread_sends_a_reset_and_it_waits_with_later_reading() {
        let dir = tempfile::tempdir().unwrap();
        let _state = crate::syncd_desktop::DesktopStateDirTestGuard::override_with(dir.path());
        let profile = "test-outbox-reset";
        queued_profile(profile);
        let doc = |percent: f64, read_at: i64, reset_at: Option<i64>| {
            let mut doc: Value = serde_json::from_str(&queued_book_doc("Book")).unwrap();
            doc["bookProgress"] = json!([{
                "bookId": "b1", "location": null, "href": "ch.xhtml",
                "progressPercent": percent, "lastReadAt": read_at, "renderer": "epub"
            }]);
            if let Some(reset_at) = reset_at {
                doc["bookProgress"][0]["resetAt"] = json!(reset_at);
            }
            doc.to_string()
        };
        let save = |before: &str, after: &str| {
            enqueue_books_diff(Some(profile), Some(before), after).unwrap();
            outbox::batch(profile, "books", 10)
                .unwrap()
                .into_iter()
                .find(|item| item.entity_type == "book.progress")
                .unwrap()
        };

        // A lower position alone is never taken for a reset.
        let read = doc(0.6, 100, None);
        let lower = save(&read, &doc(0.2, 200, None));
        assert!(lower.payload.get("explicitResetHlc").is_none());

        let unread = doc(0.0, 300, Some(300));
        let reset = save(&read, &unread);
        let clock: Hlc = serde_json::from_value(reset.payload["explicitResetHlc"].clone()).unwrap();
        assert!(clock < reset.hlc);

        // Reading on before the Core took the reset keeps it.
        let later = save(&unread, &doc(0.1, 400, Some(300)));
        assert_eq!(later.payload["progressPercent"], json!(0.1));
        assert_eq!(later.payload["explicitResetHlc"], json!(clock));

        // The Core therefore restarts the book instead of returning to the old position.
        use crate::syncd::v4::merge::{merge_record, StoredRecordState};
        let state = |payload: Value, hlc: Hlc| StoredRecordState {
            domain: "books".into(),
            entity_type: "book.progress".into(),
            entity_key: "f".repeat(64),
            payload,
            deleted: false,
            origin_device_id: hlc.device_id.clone(),
            hlc,
        };
        let phone = state(
            json!({"progressPercent": 0.8, "lastReadAtMs": 90}),
            Hlc::new(90, 0, "phone"),
        );
        let merged = merge_record(Some(&phone), state(later.payload, later.hlc)).state;
        assert_eq!(merged.payload["progressPercent"], json!(0.1));
    }

    #[test]
    fn only_marking_a_novel_chapter_unread_by_hand_takes_the_read_mark_back() {
        let dir = tempfile::tempdir().unwrap();
        let _state = crate::syncd_desktop::DesktopStateDirTestGuard::override_with(dir.path());
        let doc = |unread: bool, fraction: f64, reset_at: Option<i64>| {
            let chapter = |index: i64| {
                json!({
                    "id": format!("chapter-{index}"), "novelId": "novel-1",
                    "path": format!("/novel/1/{index}"), "title": format!("Chapter {index}"),
                    "order": index, "unread": unread
                })
            };
            let mut doc = json!({
                "version": 1,
                "entries": [{
                    "id": "novel-1", "path": "/novel/1", "title": "Novel",
                    "source": {"pluginId": "plugin.test", "lang": "en"}, "addedAt": 1, "updatedAt": 1
                }],
                "chapters": [chapter(1), chapter(2)],
                "progress": [{
                    "novelId": "novel-1", "chapterId": "chapter-1", "progressPercent": fraction / 2.0,
                    "locator": format!("scroll:chapter-1:{fraction:.6}"), "updatedAt": 50
                }],
                "bookmarks": [], "history": []
            });
            if let Some(reset_at) = reset_at {
                doc["chapters"][0]["resetAt"] = json!(reset_at);
            }
            doc.to_string()
        };
        let queued = |profile: &str, after: &str| {
            queued_profile(profile);
            enqueue_stamped_diff(
                None,
                false,
                profile,
                DOC_NOVELS,
                Some(&doc(false, 1.0, None)),
                after,
            )
            .unwrap();
            let mut chapters = outbox::batch(profile, "novels", 10)
                .unwrap()
                .into_iter()
                .filter(|item| item.entity_type == "novel.chapter")
                .collect::<Vec<_>>();
            chapters.sort_by(|a, b| a.entity_key.cmp(&b.entity_key));
            chapters
        };

        // A save that merely lost the read marks must not undo what another device read.
        let stale = queued("test-novel-stale", &doc(true, 1.0, None));
        assert_eq!(stale.len(), 2);
        assert!(stale
            .iter()
            .all(|item| item.payload.get("explicitResetHlc").is_none()));

        // Only chapter 1 was marked by hand.
        let marked = queued("test-novel-reset", &doc(true, 0.0, Some(300)));
        let clock: Hlc =
            serde_json::from_value(marked[0].payload["explicitResetHlc"].clone()).unwrap();
        assert!(clock < marked[0].hlc);
        assert!(marked[1].payload.get("explicitResetHlc").is_none());

        // A chapter read only in part starts over the same way.
        let parsed = |doc: String| serde_json::from_str::<Value>(&doc).unwrap();
        let half_read = parsed(doc(true, 0.4, None));
        let restarted = parsed(doc(true, 0.0, Some(300)));
        assert_eq!(
            restarted_novel_chapter_keys(Some(&half_read), &restarted, "desktop", 300).len(),
            1
        );
        assert!(restarted_novel_chapter_keys(Some(&restarted), &restarted, "desktop", 300).is_empty());

        // The Core keeps chapter 1 unread at its top, and chapter 2 read.
        use crate::syncd::v4::merge::{merge_record, StoredRecordState};
        let merged = |item: &V4IncomingItem| {
            let state = |payload: Value, hlc: Hlc| StoredRecordState {
                domain: "novels".into(),
                entity_type: "novel.chapter".into(),
                entity_key: item.entity_key.clone(),
                payload,
                deleted: false,
                origin_device_id: hlc.device_id.clone(),
                hlc,
            };
            let phone = state(
                json!({"isRead": true, "progressPercent": 1.0}),
                Hlc::new(90, 0, "phone"),
            );
            merge_record(Some(&phone), state(item.payload.clone(), item.hlc.clone()))
                .state
                .payload
        };
        assert_eq!(merged(&marked[0])["isRead"], json!(false));
        assert_eq!(merged(&marked[0])["progressPercent"], json!(0.0));
        assert_eq!(merged(&marked[1])["isRead"], json!(true));
    }

    #[test]
    fn a_position_kept_because_it_is_further_on_is_sent_back() {
        let dir = tempfile::tempdir().unwrap();
        let _state = crate::syncd_desktop::DesktopStateDirTestGuard::override_with(dir.path());
        let profile = "test-outbox-further";
        queued_profile(profile);
        let mut doc: Value = serde_json::from_str(&queued_book_doc("Book")).unwrap();
        doc["bookProgress"] = json!([{
            "bookId": "b1", "location": null, "href": "ch6.xhtml",
            "progressPercent": 0.6, "lastReadAt": 100, "renderer": "epub"
        }]);
        let sha = export_document_to_v4(DOC_BOOKS, &doc, "desktop", 1)
            .into_iter()
            .find(|item| item.entity_type == "book.progress")
            .unwrap()
            .entity_key;
        let mut arrives = |percent: f64, read_at: i64| {
            let record = V4WireRecord {
                server_seq: 1,
                domain: "books".into(),
                entity_type: "book.progress".into(),
                entity_key: sha.clone(),
                deleted: false,
                hlc: Hlc::new(read_at, 0, "phone"),
                origin_device_id: "phone".into(),
                payload: json!({
                    "locator": {"type": "epub", "entityId": "p", "cfi": "x", "href": "ch.xhtml", "progression": percent},
                    "progressPercent": percent, "lastReadAtMs": read_at
                }),
                updated_at_ms: read_at,
            };
            apply_v4_records_to_desktop_books(&mut doc, std::slice::from_ref(&record));
            answer_with_further_positions(profile, &doc, &[record]);
            outbox::batch(profile, "books", 10).unwrap()
        };

        let sent = arrives(0.3, 200);
        assert_eq!(sent.len(), 1, "{sent:?}");
        assert_eq!(sent[0].payload["progressPercent"], json!(0.6));
        assert_eq!(sent[0].payload["lastReadAtMs"], json!(200));
        outbox::remove(profile, &sent).unwrap();

        assert!(arrives(0.6, 300).is_empty(), "equally far needs no answer");
        assert!(arrives(0.8, 50).is_empty(), "further on is taken");
    }

    #[test]
    fn a_catch_up_keeps_records_with_a_newer_waiting_edit() {
        let dir = tempfile::tempdir().unwrap();
        let _state = crate::syncd_desktop::DesktopStateDirTestGuard::override_with(dir.path());
        let profile = "test-outbox-catch-up";
        let edit = |key: &str, ts_ms: i64| V4IncomingItem {
            client_mutation_id: None,
            domain: "books".into(),
            entity_type: "book.progress".into(),
            entity_key: key.into(),
            deleted: false,
            hlc: Hlc::new(ts_ms, 0, "desktop"),
            payload: json!({"totalProgression": 0.6}),
        };
        outbox::add(profile, &[edit("newer-here", 200), edit("older-here", 50)]).unwrap();
        let record = |key: &str, ts_ms: i64| V4WireRecord {
            server_seq: ts_ms,
            domain: "books".into(),
            entity_type: "book.progress".into(),
            entity_key: key.into(),
            deleted: false,
            hlc: Hlc::new(ts_ms, 0, "phone"),
            origin_device_id: "phone".into(),
            payload: json!({"totalProgression": 0.1}),
            updated_at_ms: ts_ms,
        };
        let incoming = [
            record("newer-here", 100),
            record("older-here", 100),
            record("not-waiting", 100),
        ];

        let kept = records_behind_pending_edits_removed(profile, &incoming);
        let keys: Vec<_> = kept.iter().map(|r| r.entity_key.as_str()).collect();
        assert_eq!(keys, ["older-here", "not-waiting"]);
        assert!(matches!(
            records_behind_pending_edits_removed("test-outbox-other", &incoming),
            std::borrow::Cow::Borrowed(_)
        ));
    }

    #[test]
    fn only_a_core_answer_other_than_sign_in_lets_changes_come_in() {
        assert!(outbox_failure_allows_receiving(
            "V4 desktop delta push failed: HTTP 500 Internal Server Error"
        ));
        assert!(outbox_failure_allows_receiving(
            "V4 desktop bulk push failed: HTTP 409 Conflict"
        ));
        assert!(!outbox_failure_allows_receiving(
            "V4 desktop delta push failed: HTTP 401 Unauthorized"
        ));
        assert!(!outbox_failure_allows_receiving(
            "error sending request for url (http://127.0.0.1:4877/v4/deltas)"
        ));
    }

    #[test]
    fn leaving_a_core_forgets_only_that_profiles_edits() {
        let dir = tempfile::tempdir().unwrap();
        let _state = crate::syncd_desktop::DesktopStateDirTestGuard::override_with(dir.path());
        for profile in ["test-outbox-leaving", "test-outbox-staying"] {
            queued_profile(profile);
            enqueue_books_diff(
                Some(profile),
                Some(&queued_book_doc("v0")),
                &queued_book_doc("v1"),
            )
            .unwrap();
        }
        clear_pending_edits("test-outbox-leaving");
        assert!(outbox::domains("test-outbox-leaving").unwrap().is_empty());
        assert_eq!(outbox::domains("test-outbox-staying").unwrap(), ["books"]);
    }

    #[test]
    fn edits_before_the_worker_starts_queue_only_for_a_profile_that_already_synced() {
        let dir = tempfile::tempdir().unwrap();
        let _state = crate::syncd_desktop::DesktopStateDirTestGuard::override_with(dir.path());
        assert_eq!(publishing_device_id("test-outbox-restart"), None);
        std::fs::write(
            cursor_file_path().unwrap(),
            json!({ "cursors": { "https://other::test-outbox-restart": 7 } }).to_string(),
        )
        .unwrap();
        crate::syncd_desktop::save_persisted_state(
            &crate::syncd_desktop::SyncdDesktopPersistedState {
                device_id: "desktop-restart".to_owned(),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            publishing_device_id("test-outbox-restart").as_deref(),
            Some("desktop-restart")
        );
        assert_eq!(publishing_device_id("test-outbox-never"), None);
    }

    #[test]
    fn stale_write_with_older_revision_is_rejected_even_after_concurrent_read() {
        let profile = "test-stale-revision-token";
        let initial_rev = note_library_loaded(Some(profile), "books");
        note_library_saved(Some(profile), "books", false);
        let _concurrent_read_rev = note_library_loaded(Some(profile), "books");
        assert!(frontend_write_is_stale_for_revision(
            Some(profile),
            "books",
            Some(initial_rev),
        ));
    }

    #[test]
    fn reconcile_frontend_book_write_preserves_empty_disk_categories() {
        let profile = "test-preserve-empty-categories";
        let previous = json!({
            "books": [],
            "booksCategories": [
                { "id": "cat-empty", "name": "Empty Shelf", "order": 0 }
            ],
            "booksCategoryAssignments": {}
        })
        .to_string();
        let next = json!({
            "books": [],
            "booksCategories": [],
            "booksCategoryAssignments": {}
        })
        .to_string();
        let reconciled =
            reconcile_frontend_book_write(Some(profile), Some(&previous), &next).unwrap();
        let parsed: Value = serde_json::from_str(&reconciled).unwrap();
        let categories = parsed["booksCategories"].as_array().unwrap();
        assert_eq!(categories.len(), 1);
        assert_eq!(categories[0]["id"], json!("cat-empty"));
    }

    #[test]
    fn reconcile_frontend_book_write_allows_deleting_loaded_category() {
        let profile = "test-delete-loaded-category";
        let loaded_state = json!({
            "books": [],
            "booksCategories": [
                { "id": "cat-loaded", "name": "Loaded", "order": 0 }
            ],
            "booksCategoryAssignments": {}
        })
        .to_string();
        note_books_loaded_by_frontend(Some(profile), &loaded_state);

        let previous = json!({
            "books": [],
            "booksCategories": [
                { "id": "cat-loaded", "name": "Loaded", "order": 0 },
                { "id": "cat-unloaded", "name": "Unloaded", "order": 1 }
            ],
            "booksCategoryAssignments": {}
        })
        .to_string();
        let next = json!({
            "books": [],
            "booksCategories": [],
            "booksCategoryAssignments": {}
        })
        .to_string();
        let reconciled =
            reconcile_frontend_book_write(Some(profile), Some(&previous), &next).unwrap();
        let parsed: Value = serde_json::from_str(&reconciled).unwrap();
        let categories = parsed["booksCategories"].as_array().unwrap();
        assert_eq!(categories.len(), 1);
        assert_eq!(categories[0]["id"], json!("cat-unloaded"));
    }

    #[test]
    fn consecutive_frontend_saves_with_same_revision_are_both_accepted() {
        let profile = "test-consecutive-frontend-saves";
        let rev = note_library_loaded(Some(profile), "books");
        assert!(!frontend_write_is_stale_for_revision(
            Some(profile),
            "books",
            Some(rev),
        ));
        // Save #1 from frontend must NOT invalidate Save #2 from the same loaded snapshot.
        note_library_saved(Some(profile), "books", true);
        assert!(!frontend_write_is_stale_for_revision(
            Some(profile),
            "books",
            Some(rev),
        ));
        // Only an intervening remote apply marks the old revision token stale.
        note_library_saved(Some(profile), "books", false);
        assert!(frontend_write_is_stale_for_revision(
            Some(profile),
            "books",
            Some(rev),
        ));
    }

    #[test]
    fn snapshot_and_changes_urls_include_desktop_domains_and_pagination() {
        let page1 = build_snapshot_url("http://127.0.0.1:4787", None, None);
        assert_eq!(
            page1,
            "http://127.0.0.1:4787/v4/snapshot?domains=novels,books,extensions,preferences&includeTombstones=true&limit=2000"
        );

        let page2 = build_snapshot_url("http://127.0.0.1:4787", Some(42), Some(100));
        assert_eq!(
            page2,
            "http://127.0.0.1:4787/v4/snapshot?domains=novels,books,extensions,preferences&includeTombstones=true&limit=2000&afterSeq=42&asOfSeq=100"
        );

        let changes = build_changes_url("http://127.0.0.1:4787", 77);
        assert_eq!(
            changes,
            "http://127.0.0.1:4787/v4/changes?sinceSeq=77&limit=2000&domains=novels,books,extensions,preferences"
        );
    }

    #[test]
    fn bulk_request_body_sets_final_batch_and_gzips_large_payloads() {
        use flate2::read::GzDecoder;
        use std::io::Read;

        let small_item = V4IncomingItem {
            client_mutation_id: None,
            domain: "novels".to_string(),
            entity_type: "work".to_string(),
            entity_key: "novel-1".to_string(),
            deleted: false,
            hlc: Hlc::new(1, 0, "dev"),
            payload: json!({ "title": "Short" }),
        };
        let (raw, gzipped) = build_bulk_request_body(&[small_item.clone()], false).unwrap();
        assert!(!gzipped);
        let parsed: Value = serde_json::from_slice(&raw).unwrap();
        assert_eq!(parsed["finalBatch"], json!(false));

        let large_items: Vec<V4IncomingItem> = (0..100)
            .map(|i| V4IncomingItem {
                client_mutation_id: None,
                domain: "novels".to_string(),
                entity_type: "chapter".to_string(),
                entity_key: format!("novel-1:ch-{i}"),
                deleted: false,
                hlc: Hlc::new(1, i, "dev"),
                payload: json!({ "title": format!("Chapter {i} with repeated padding text") }),
            })
            .collect();
        let (gz, gzipped) = build_bulk_request_body(&large_items, true).unwrap();
        assert!(gzipped);
        let mut decoder = GzDecoder::new(&gz[..]);
        let mut decompressed = String::new();
        decoder.read_to_string(&mut decompressed).unwrap();
        let parsed: Value = serde_json::from_str(&decompressed).unwrap();
        assert_eq!(parsed["finalBatch"], json!(true));
        assert_eq!(parsed["items"].as_array().unwrap().len(), 100);
    }

    #[test]
    fn comic_changes_on_the_stream_wake_the_window() {
        let record = |domain: &str, entity_key: &str| V4WireRecord {
            server_seq: 7,
            domain: domain.to_string(),
            entity_type: "entry".to_string(),
            entity_key: entity_key.to_string(),
            deleted: false,
            hlc: Hlc::new(1, 0, "host".to_string()),
            origin_device_id: "host".to_string(),
            payload: json!({}),
            updated_at_ms: 1,
        };
        let wakes = |record: V4WireRecord| stream_event_may_change_comics("delta", Some(&record));
        assert!(wakes(record("comics", "1|/manga/1")));
        assert!(wakes(record("extensions", "comic:eu.source")));
        assert!(!wakes(record("extensions", "novel:source")));
        assert!(!wakes(record("novels", "1")));
        assert!(stream_event_may_change_comics("bulk_committed", None));
        assert!(!stream_event_may_change_comics("clock", None));
    }

    #[test]
    fn a_burst_of_comic_changes_is_announced_once_per_interval() {
        let profile = "comic-announce-burst";
        assert!(comic_change_starts_interval(profile));
        assert!(!comic_change_starts_interval(profile));
        assert!(!comic_change_starts_interval(profile));
        assert!(comic_interval_continues(profile));
        assert!(!comic_interval_continues(profile));
        assert!(comic_change_starts_interval(profile));
        assert!(!comic_interval_continues(profile));
    }

    #[test]
    fn sse_cursor_flusher_batches_ignored_and_relevant_events() {
        let mut flusher = SseCursorFlusher::new(10);
        for seq in 11..30 {
            flusher.note_seen(seq, false);
            assert!(!flusher.should_flush());
        }
        for i in 0..SSE_CURSOR_FLUSH_RELEVANT_BATCH {
            flusher.note_seen(30 + i as i64, true);
        }
        assert!(flusher.should_flush());
        flusher.mark_saved(flusher.latest);
        assert!(!flusher.should_flush());
    }

    #[test]
    fn frontend_write_is_stale_for_revision_rejects_stale_novel_writes() {
        let profile = "test-novel-rev-guard";
        let rev1 = note_library_loaded(Some(profile), DOC_NOVELS);
        assert!(!frontend_write_is_stale_for_revision(
            Some(profile),
            DOC_NOVELS,
            Some(rev1)
        ));
        note_library_saved(Some(profile), DOC_NOVELS, false);
        assert!(frontend_write_is_stale_for_revision(
            Some(profile),
            DOC_NOVELS,
            Some(rev1)
        ));
    }

    #[test]
    fn novel_progress_repair_preserves_newer_local_chapters_and_recovers_clobbered_ones() {
        let wk = crate::syncd::v4::hlc::canonical_work_key("src", "/novel/1");
        let ck_clobbered = crate::syncd::v4::hlc::canonical_chapter_key(&wk, "/novel/1/ch/150");
        let ck_newer_local = crate::syncd::v4::hlc::canonical_chapter_key(&wk, "/novel/1/ch/160");
        let mut doc = json!({
            "version": 1,
            "entries": [{ "id": "n1", "sourceId": "src", "path": "/novel/1", "title": "Novel 1" }],
            "chapters": [
                { "id": "c150", "novelId": "n1", "path": "/novel/1/ch/150", "title": "Ch 150", "order": 149, "unread": true, "progress": 0.0, "updatedAt": 1000 },
                { "id": "c160", "novelId": "n1", "path": "/novel/1/ch/160", "title": "Ch 160", "order": 159, "unread": false, "progress": 1.0, "updatedAt": 9000 }
            ],
            "progress": [],
            "bookmarks": [],
            "history": []
        });
        let records = vec![
            V4WireRecord {
                server_seq: 1,
                domain: "novels".into(),
                entity_type: "novel.chapter".into(),
                entity_key: ck_clobbered,
                deleted: false,
                updated_at_ms: 5000,
                hlc: crate::syncd::v4::hlc::Hlc::new(5000, 1, "mobile-1"),
                origin_device_id: "mobile-1".into(),
                payload: json!({ "workKey": wk, "chapterUrl": "/novel/1/ch/150", "name": "Ch 150", "isRead": true, "progressPercent": 1.0 }),
            },
            V4WireRecord {
                server_seq: 2,
                domain: "novels".into(),
                entity_type: "novel.chapter".into(),
                entity_key: ck_newer_local,
                deleted: false,
                updated_at_ms: 5000,
                hlc: crate::syncd::v4::hlc::Hlc::new(5000, 2, "mobile-1"),
                origin_device_id: "mobile-1".into(),
                payload: json!({ "workKey": wk, "chapterUrl": "/novel/1/ch/160", "name": "Ch 160", "isRead": false, "progressPercent": 0.2 }),
            },
        ];
        assert!(apply_novel_progress_repair_to_doc(&mut doc, &records));
        let chapters = doc["chapters"].as_array().unwrap();
        let c150 = chapters.iter().find(|c| c["id"] == "c150").unwrap();
        let c160 = chapters.iter().find(|c| c["id"] == "c160").unwrap();
        assert_eq!(c150["unread"], json!(false));
        assert_eq!(c160["unread"], json!(false));
        assert_eq!(c160["progress"], json!(1.0));
    }
}
