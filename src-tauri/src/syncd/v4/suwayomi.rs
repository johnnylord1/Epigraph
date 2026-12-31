//! Converts portable comic state to the same Mihon backup format supported by Suwayomi.
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use anyhow::{ensure, Context};
use serde_json::{json, Value};
use tokio::sync::{watch, Notify};

use super::{
    comic_extensions, db,
    db::V4WireRecord,
    hlc::{canonical_chapter_key, canonical_work_key},
    V4LiveEvent, V4LiveEventKind, V4Runtime,
};
use crate::syncd::landed_works;
use crate::syncd::lifecycle::{wait_for_shutdown_request, ShutdownRequest};
use crate::syncd::models::{AuthenticatedSession, SharedAppState};
use crate::syncd::routes::suwayomi_commands::{self, CommandOperation};
use crate::syncd::routes::suwayomi_import::{
    restore_backup_confirmed, ImportCategory, ImportChapter, ImportTracking, ImportWork,
};
use crate::syncd::routes::{suwayomi_catalog, suwayomi_proxy};

/// Comic batches Suwayomi confirmed since Core started; the desktop window watches it move.
static APPLIED_PROJECTIONS: AtomicU64 = AtomicU64::new(0);

pub fn applied_projection_count() -> u64 {
    APPLIED_PROJECTIONS.load(Ordering::Relaxed)
}

const WORK_PAGE_SIZE: usize = 500;
const CHAPTER_PAGE_SIZE: usize = 2_000;
const COMIC_PROJECTION_TOKEN: &str = "epigraph-v4-comics-projection";
const LOCAL_DESKTOP_ORIGIN: &str = "epigraph-desktop";
/// Snapshots retried when another device commits between the snapshot and the write gate.
const CATALOG_CAPTURE_ATTEMPTS: usize = 3;

/// Captures desktop edits into Core. A catalog capture does not wait for remote comic records that
/// Suwayomi has not received yet; it leaves out only what those records change and stays owed.
pub(in crate::syncd) async fn capture_local_edits(
    state: &SharedAppState,
    runtime: &V4Runtime,
    profile: &str,
    work_ids: Vec<i64>,
    chapter_ids: Vec<i64>,
    catalog: bool,
) -> anyhow::Result<()> {
    // Only project local edits onto V4 profiles after that protocol has initialized.
    if db::load_watermark(&state.pool, profile).await?.current_seq == 0 {
        return Ok(());
    }
    let session = AuthenticatedSession {
        profile_id: profile.to_owned(),
        token_id: COMIC_PROJECTION_TOKEN.to_owned(),
        device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
        scopes: BTreeSet::from([format!("comics:profile:{profile}")]),
        mutation_receipt: None,
    };
    let work_query = r#"
      query EpigraphV4EditedWorks($ids: [Int!]!, $first: Int!, $offset: Int!) {
        mangas(filter: { id: { in: $ids } }, first: $first, offset: $offset) {
          nodes { sourceId url title inLibrary }
          pageInfo { hasNextPage }
        }
      }
    "#;
    let chapter_query = r#"
      query EpigraphV4EditedChapters($ids: [Int!]!, $first: Int!, $offset: Int!) {
        chapters(filter: { id: { in: $ids } }, first: $first, offset: $offset) {
          nodes { url name chapterNumber scanlator isRead isBookmarked lastPageRead
                  manga { sourceId url title inLibrary } }
          pageInfo { hasNextPage }
        }
      }
    "#;
    let mut updates = Vec::new();
    let mut parents = BTreeMap::new();
    let mut explicitly_changed_works = BTreeSet::new();
    if !work_ids.is_empty() {
        let works = read_nodes(
            state,
            &session,
            work_query,
            "mangas",
            500,
            json!({"ids":work_ids}),
        )
        .await?;
        for work in works {
            if let Some((key, payload)) = capture_work(&work) {
                explicitly_changed_works.insert(key.clone());
                parents.insert(key, payload);
            }
        }
    }
    // A chapter moved back on the desktop may reset progress other devices made only if this
    // Suwayomi read already showed every stored comic record; see `stamp_desktop_reset`.
    let reset_baseline = if chapter_ids.is_empty() {
        None
    } else {
        Some(load_projection_progress(&state.pool, profile).await?)
    };
    if !chapter_ids.is_empty() {
        let chapters = read_nodes(
            state,
            &session,
            chapter_query,
            "chapters",
            500,
            json!({"ids":chapter_ids}),
        )
        .await?;
        for chapter in chapters {
            let Some((work, payload)) = capture_work(&chapter["manga"]) else {
                continue;
            };
            if payload["favorite"] != true {
                continue;
            }
            let Some(url) = chapter["url"].as_str() else {
                continue;
            };
            updates.push(("comic.chapter", canonical_chapter_key(&work, url), json!({
                "workKey": work, "url": url, "name": chapter["name"], "chapterNumber": chapter["chapterNumber"],
                "scanlator": chapter["scanlator"], "isRead": chapter["isRead"], "isBookmarked": chapter["isBookmarked"],
                "lastPageRead": chapter["lastPageRead"],
            })));
            parents.entry(work).or_insert(payload);
        }
    }
    // The catalog diff tombstones what Suwayomi lacks and re-sends what differs. Remote comic records
    // still waiting for projection are not in Suwayomi yet, so the diff leaves out the keys they
    // touch; reading those keys back would undo a phone's change for every device.
    let mut catalog_guard = None;
    let mut catalog_snapshot = None;
    let mut catalog_pending = BTreeSet::new();
    let capture_started = Instant::now();
    if catalog {
        let categories_query = COMIC_CATEGORY_MEMBERSHIP_QUERY;
        let library_query = COMIC_LIBRARY_QUERY;
        for _ in 0..CATALOG_CAPTURE_ATTEMPTS {
            // The pending keys are read from the same cursor the snapshot must still match.
            let before = load_projection_progress(&state.pool, profile).await?;
            let pending = load_pending_remote_comic_keys(&state.pool, profile, before).await?;
            let categories = read_nodes(
                state,
                &session,
                categories_query,
                "categories",
                500,
                json!({}),
            )
            .await?;
            let library_works =
                read_nodes(state, &session, library_query, "mangas", 500, json!({})).await?;
            let guard = runtime.write_gate.lock().await;
            let after = load_projection_progress(&state.pool, profile).await?;
            if before == after {
                catalog_guard = Some(guard);
                catalog_snapshot = Some((categories, library_works));
                catalog_pending = pending;
                break;
            }
        }
        if catalog_snapshot.is_none() {
            // Retried by the projection loop once Suwayomi caught up; dropping it would leave a
            // desktop folder move or removal out of Core until the next unrelated desktop edit.
            runtime
                .comic_baseline
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .defer_catalog(profile, Instant::now());
            tracing::warn!(
                %profile,
                "V4 desktop category capture deferred: remote comic changes are still reaching Suwayomi"
            );
        }
    }
    let catalog_captured = catalog_snapshot.is_some();
    if updates.is_empty() && parents.is_empty() && catalog_snapshot.is_none() {
        return Ok(());
    }
    let _guard = match catalog_guard {
        Some(guard) => guard,
        None => runtime.write_gate.lock().await,
    };
    let now = crate::syncd::db::now_ms();
    let watermark = db::load_watermark(&state.pool, profile).await?;
    let mut items = Vec::new();
    let known = sqlx::query_scalar::<_, String>(
        "SELECT entity_key FROM v4_records WHERE profile_id = ? AND entity_type = 'comic.work'",
    )
    .bind(profile)
    .fetch_all(&state.pool)
    .await?
    .into_iter()
    .collect::<BTreeSet<_>>();
    for (key, payload) in parents {
        if !explicitly_changed_works.contains(&key) && known.contains(&key) {
            continue;
        }
        let deleted = payload["favorite"] == false;
        items.push(("comic.work", key, payload, deleted));
    }
    let mut stored_chapters = BTreeMap::new();
    if let Some(before) = reset_baseline {
        if catalog_snapshot_is_current(
            before,
            load_projection_progress(&state.pool, profile).await?,
        ) {
            for (entity_type, key, _) in &updates {
                if *entity_type != "comic.chapter" {
                    continue;
                }
                let stored = sqlx::query_scalar::<_, String>(
                    "SELECT payload_json FROM v4_records
                     WHERE profile_id = ? AND entity_type = 'comic.chapter' AND entity_key = ? AND deleted = 0",
                )
                .bind(profile)
                .bind(key)
                .fetch_optional(&state.pool)
                .await?;
                if let Some(stored) = stored.and_then(|json| serde_json::from_str(&json).ok()) {
                    stored_chapters.insert(key.clone(), stored);
                }
            }
        }
    }
    for (entity_type, key, payload) in updates {
        items.push((entity_type, key, payload, false));
    }
    let mut excluded_catalog_edits = false;
    if let Some((categories, library_works)) = catalog_snapshot {
        let existing_categories: Vec<(String, String)> = sqlx::query_as(
            "SELECT entity_key, payload_json FROM v4_records WHERE profile_id = ? AND entity_type = 'comic.category' AND deleted = 0",
        )
        .bind(profile)
        .fetch_all(&state.pool)
        .await?;
        let existing_assignments: Vec<(String, String)> = sqlx::query_as(
            "SELECT entity_key, payload_json FROM v4_records WHERE profile_id = ? AND entity_type = 'comic.category_assignment' AND deleted = 0",
        )
        .bind(profile)
        .fetch_all(&state.pool)
        .await?;
        for edit in plan_catalog_category_edits(
            &categories,
            &library_works,
            &existing_categories,
            &existing_assignments,
            &known,
        ) {
            if is_pending_edit(&catalog_pending, edit.0, &edit.1, edit.3) {
                excluded_catalog_edits = true;
            } else {
                items.push(edit);
            }
        }
    }
    if items.is_empty() {
        if catalog_captured {
            settle_catalog_capture(runtime, profile, capture_started, excluded_catalog_edits);
        }
        return Ok(());
    }
    let items: Vec<_> = items
        .into_iter()
        .enumerate()
        .map(|(index, (entity_type, entity_key, mut payload, deleted))| {
            let hlc = super::hlc::Hlc::new(
                now,
                watermark.current_seq.saturating_add(index as i64),
                LOCAL_DESKTOP_ORIGIN,
            );
            if let Some(stored) = stored_chapters.get(&entity_key) {
                stamp_desktop_reset(&mut payload, stored, &hlc);
            }
            db::V4IncomingItem {
                client_mutation_id: None,
                domain: "comics".to_owned(),
                entity_type: entity_type.to_owned(),
                entity_key,
                deleted,
                hlc,
                payload,
            }
        })
        .collect();
    let inline_deltas = items.len() <= 64;
    let summary = db::apply_v4_batch(
        &state.pool,
        profile,
        LOCAL_DESKTOP_ORIGIN,
        items,
        inline_deltas,
    )
    .await?;
    if inline_deltas {
        for record in summary.committed_records {
            let _ = runtime.live_sender.send(V4LiveEvent {
                profile_id: profile.to_owned(),
                origin_device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
                server_seq: record.server_seq,
                kind: V4LiveEventKind::Delta(record),
            });
        }
    } else {
        let record_count = summary.accepted_count + summary.merged_count;
        if record_count > 0 {
            let _ = runtime.live_sender.send(V4LiveEvent {
                profile_id: profile.to_owned(),
                origin_device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
                server_seq: summary.server_seq,
                kind: V4LiveEventKind::BulkCommitted {
                    record_count,
                    server_seq: summary.server_seq,
                    server_time_ms: summary.server_time_ms,
                },
            });
        }
    }
    wake_projection();
    if catalog_captured {
        settle_catalog_capture(runtime, profile, capture_started, excluded_catalog_edits);
    }
    Ok(())
}

/// Marks a desktop chapter edit that moved the chapter back (unread, or an earlier page) as an
/// explicit reset, as the phone does. Without one the merge keeps the furthest progress any device
/// reported and the desktop edit is lost. The reset sits one tick before the edit itself, so the
/// merge drops every older progress but keeps the page the desktop now shows.
///
/// `stored` must come from a Core whose records Suwayomi already showed when it was read; a
/// remote read that had not reached Suwayomi yet would otherwise look like a desktop rewind.
fn stamp_desktop_reset(payload: &mut Value, stored: &Value, hlc: &super::hlc::Hlc) {
    let page = |record: &Value| record["lastPageRead"].as_i64().unwrap_or(0);
    let unread = payload["isRead"] == false && stored["isRead"] == true;
    let rewound = payload["lastPageRead"].is_i64() && page(payload) < page(stored);
    if !(unread || rewound) || hlc.counter == 0 {
        return;
    }
    let reset = super::hlc::Hlc::new(hlc.ts_ms, hlc.counter - 1, hlc.device_id.clone());
    if let (Some(object), Ok(reset)) = (payload.as_object_mut(), serde_json::to_value(reset)) {
        object.insert("explicitResetHlc".to_owned(), reset);
    }
}

/// The comic projection cursor of a profile: Suwayomi shows every record up to `applied`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ProjectionProgress {
    applied: i64,
    target: i64,
}

impl ProjectionProgress {
    fn settled(progress: Option<Self>) -> bool {
        progress.is_none_or(|progress| progress.applied >= progress.target)
    }
}

async fn load_projection_progress(
    pool: &sqlx::SqlitePool,
    profile: &str,
) -> anyhow::Result<Option<ProjectionProgress>> {
    let row: Option<(i64, i64)> = sqlx::query_as(
        "SELECT applied_seq, target_seq FROM v4_comics_projection WHERE profile_id = ?",
    )
    .bind(profile)
    .fetch_optional(pool)
    .await
    .context("failed to read the V4 comic projection cursor")?;
    Ok(row.map(|(applied, target)| ProjectionProgress { applied, target }))
}

/// Remote comic records in `(applied, target]` that Suwayomi has not received, as
/// `(entity_type, entity_key)`. The desktop's own records are left out: Suwayomi already has them.
async fn load_pending_remote_comic_keys(
    pool: &sqlx::SqlitePool,
    profile: &str,
    progress: Option<ProjectionProgress>,
) -> anyhow::Result<BTreeSet<(String, String)>> {
    let Some(progress) = progress.filter(|progress| progress.applied < progress.target) else {
        return Ok(BTreeSet::new());
    };
    Ok(
        db::load_changed_comics(pool, profile, progress.applied, progress.target)
            .await?
            .into_iter()
            .filter(|record| record.origin_device_id != LOCAL_DESKTOP_ORIGIN)
            .map(|record| (record.entity_type, record.entity_key))
            .collect(),
    )
}

/// Whether a planned catalog edit touches a pending remote record. A pending assignment also holds
/// back the tombstones of its work's other assignments, since they would undo its category move.
fn is_pending_edit(
    pending: &BTreeSet<(String, String)>,
    entity_type: &str,
    key: &str,
    deleted: bool,
) -> bool {
    if pending.contains(&(entity_type.to_owned(), key.to_owned())) {
        return true;
    }
    entity_type == "comic.category_assignment"
        && deleted
        && pending.iter().any(|(kind, pending_key)| {
            kind == "comic.category_assignment" && work_of(pending_key) == work_of(key)
        })
}

/// The work part of an assignment key `{work_key}|{category_key}`.
fn work_of(assignment_key: &str) -> &str {
    assignment_key.split('|').next().unwrap_or(assignment_key)
}

/// Ends a catalog capture. Whatever it left out stays owed and runs again once the projection
/// settles, so a held-back edit is never dropped.
fn settle_catalog_capture(
    runtime: &V4Runtime,
    profile: &str,
    capture_started: Instant,
    left_out: bool,
) {
    let mut baseline = runtime
        .comic_baseline
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    baseline.catalog_done(profile, capture_started);
    if left_out {
        baseline.defer_catalog(profile, Instant::now());
    }
}

/// A snapshot read after `before` is complete only if nothing new was committed for the
/// profile before the write gate was taken and the projection is still settled.
fn catalog_snapshot_is_current(
    before: Option<ProjectionProgress>,
    after: Option<ProjectionProgress>,
) -> bool {
    before == after && ProjectionProgress::settled(after)
}

fn is_reserved_category_name(name: &str) -> bool {
    let normalized = name.trim();
    normalized.eq_ignore_ascii_case("default") || normalized.eq_ignore_ascii_case("completed")
}

fn plan_catalog_category_edits(
    categories: &[Value],
    library_works: &[Value],
    existing_categories: &[(String, String)],
    existing_assignments: &[(String, String)],
    known_works: &BTreeSet<String>,
) -> Vec<(&'static str, String, Value, bool)> {
    let mut live_library_works = BTreeSet::new();
    let mut missing_parent_works = BTreeMap::new();
    // Every library work is published, including works only in Default or Completed, which
    // belong to no shared category.
    for work in library_works {
        let Some((work_key, source, url)) = comic_identity(work) else {
            continue;
        };
        if !known_works.contains(&work_key) {
            missing_parent_works
                .entry(work_key.clone())
                .or_insert_with(|| missing_work_payload(&source, url, &work["title"]));
        }
        live_library_works.insert(work_key);
    }

    let mut live_categories = BTreeMap::new();
    let mut live_assignments = BTreeMap::new();
    for category in categories {
        if category["id"].as_i64() == Some(0) {
            continue;
        }
        let Some(raw_name) = category["name"].as_str() else {
            continue;
        };
        if is_reserved_category_name(raw_name) {
            continue;
        }
        let trimmed_name = raw_name.trim();
        let category_key = trimmed_name.to_lowercase();
        let order = category["order"].as_i64().unwrap_or(0);
        live_categories.insert(
            category_key.clone(),
            json!({
                "name": trimmed_name,
                "order": order,
                "flags": 0,
            }),
        );
        if let Some(mangas) = category["mangas"]["nodes"].as_array() {
            for manga in mangas {
                if manga["inLibrary"].as_bool() == Some(false) {
                    continue;
                }
                let Some(source) = scalar_text(&manga["sourceId"]) else {
                    continue;
                };
                if source == "0" {
                    continue;
                }
                let Some(url) = manga["url"].as_str() else {
                    continue;
                };
                let work_key = canonical_work_key(&source, url);
                live_library_works.insert(work_key.clone());
                if !known_works.contains(&work_key) {
                    missing_parent_works
                        .entry(work_key.clone())
                        .or_insert_with(|| missing_work_payload(&source, url, &manga["title"]));
                }
                let assignment_key = format!("{work_key}|{category_key}");
                live_assignments.insert(
                    assignment_key,
                    json!({
                        "workKey": work_key,
                        "categoryKey": category_key,
                    }),
                );
            }
        }
    }

    let existing_cat_map: HashMap<&str, Value> = existing_categories
        .iter()
        .filter_map(|(key, payload_json)| {
            serde_json::from_str::<Value>(payload_json)
                .ok()
                .map(|payload| (key.as_str(), payload))
        })
        .collect();
    let existing_assign_map: HashMap<&str, Value> = existing_assignments
        .iter()
        .filter_map(|(key, payload_json)| {
            serde_json::from_str::<Value>(payload_json)
                .ok()
                .map(|payload| (key.as_str(), payload))
        })
        .collect();

    let mut out = Vec::new();
    for (key, payload) in missing_parent_works {
        out.push(("comic.work", key, payload, false));
    }
    for (key, payload) in &live_categories {
        let unchanged = existing_cat_map.get(key.as_str()).is_some_and(|prev| {
            prev["name"].as_str() == payload["name"].as_str()
                && prev["order"].as_i64() == payload["order"].as_i64()
        });
        if !unchanged {
            out.push(("comic.category", key.clone(), payload.clone(), false));
        }
    }
    for (key, prev) in &existing_cat_map {
        if live_categories.contains_key(*key) {
            continue;
        }
        let prev_name = prev["name"].as_str().unwrap_or(*key);
        if is_reserved_category_name(prev_name) || is_reserved_category_name(key) {
            continue;
        }
        out.push(("comic.category", (*key).to_owned(), json!({}), true));
    }

    for (key, payload) in &live_assignments {
        if !existing_assign_map.contains_key(key.as_str()) {
            out.push((
                "comic.category_assignment",
                key.clone(),
                payload.clone(),
                false,
            ));
        }
    }
    for (key, prev) in &existing_assign_map {
        if live_assignments.contains_key(*key) {
            continue;
        }
        let work_key = prev["workKey"]
            .as_str()
            .or_else(|| key.split('|').next())
            .unwrap_or_default();
        let category_key = prev["categoryKey"]
            .as_str()
            .or_else(|| key.split('|').nth(1))
            .unwrap_or_default();
        if work_key.is_empty()
            || category_key.is_empty()
            || is_reserved_category_name(category_key)
            || !live_library_works.contains(work_key)
        {
            continue;
        }
        out.push((
            "comic.category_assignment",
            (*key).to_owned(),
            json!({
                "workKey": work_key,
                "categoryKey": category_key,
            }),
            true,
        ));
    }

    out
}

fn capture_work(work: &Value) -> Option<(String, Value)> {
    let source = scalar_text(&work["sourceId"])?;
    if source == "0" {
        return None;
    }
    let url = work["url"].as_str()?;
    let key = canonical_work_key(&source, url);
    Some((
        key,
        json!({
            "sourceId": source, "url": url, "title": work["title"], "favorite": work["inLibrary"],
        }),
    ))
}

fn projection_wake() -> &'static Notify {
    static WAKE: OnceLock<Notify> = OnceLock::new();
    WAKE.get_or_init(Notify::new)
}

pub(super) fn wake_projection() {
    projection_wake().notify_one();
}

/// First uploads that are still coming in, by profile.
#[derive(Default)]
struct EarlyShelves {
    due: BTreeSet<String>,
    shelves: HashMap<String, EarlyShelf>,
}

/// What of a first upload was read so far, and the works Suwayomi already holds, exactly as they
/// were restored. The last restore leaves those out unless something of them changed since.
#[derive(Default)]
pub(super) struct EarlyShelf {
    arrived: ArrivedComics,
    landed: LandedWorks,
}

#[derive(Default)]
pub(super) struct ArrivedComics {
    read_through: i64,
    records: Vec<V4WireRecord>,
}

type LandedWorks = HashMap<(String, String), ImportWork>;

impl ArrivedComics {
    /// Reads what came in since the last time. Nothing changes here if it is cut short.
    async fn read_on(
        &mut self,
        pool: &sqlx::SqlitePool,
        profile: &str,
        through: i64,
    ) -> anyhow::Result<()> {
        if through <= self.read_through {
            return Ok(());
        }
        let arrived = db::load_changed_comics(pool, profile, self.read_through, through).await?;
        // A record written again since it was read has moved to its new place in the sequence.
        let rewritten = arrived
            .iter()
            .map(|record| (record.entity_type.as_str(), record.entity_key.as_str()))
            .collect::<std::collections::HashSet<_>>();
        self.records.retain(|record| {
            !rewritten.contains(&(record.entity_type.as_str(), record.entity_key.as_str()))
        });
        self.records.extend(arrived);
        self.read_through = through;
        Ok(())
    }
}

fn early_shelves() -> std::sync::MutexGuard<'static, EarlyShelves> {
    static SHELVES: OnceLock<Mutex<EarlyShelves>> = OnceLock::new();
    SHELVES
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Called for each part of a bulk upload but the last.
pub(super) fn wake_early_shelf(profile_id: &str) {
    early_shelves().due.insert(profile_id.to_owned());
    projection_wake().notify_one();
}

/// Restores what already arrived of a first upload while the rest is on the way, so the time spent
/// receiving is not spent waiting. The projection cursor stays where it is: the last part of the
/// upload restores whatever is not in place by then, so a failure here costs nothing but the lead.
async fn show_early_shelves(state: &SharedAppState) {
    let due = std::mem::take(&mut early_shelves().due);
    for profile in due {
        // Only this loop restores, so the shelf can leave the lock for as long as that takes.
        let mut shelf = early_shelves().shelves.remove(&profile).unwrap_or_default();
        match show_early_shelf(state, &profile, &mut shelf).await {
            Ok(true) => {
                early_shelves().shelves.insert(profile, shelf);
            }
            Ok(false) => {}
            Err(error) => {
                tracing::debug!(%profile, error = %error, "V4 early comic shelf skipped");
                early_shelves().shelves.insert(profile, shelf);
            }
        }
    }
}

/// Whether the profile is still in its first upload.
async fn show_early_shelf(
    state: &SharedAppState,
    profile: &str,
    shelf: &mut EarlyShelf,
) -> anyhow::Result<bool> {
    let Some(plan) = plan_early_shelf(&state.pool, profile, shelf).await? else {
        return Ok(false);
    };
    if !plan.works.is_empty() {
        let session = projection_session(profile);
        let restore = restore_missing(state, &session, plan, &mut shelf.landed, EARLY_BATCHES);
        let result = read_during(restore, &state.pool, profile, &mut shelf.arrived).await;
        // The reading may have taken the call that was meant for the projection loop.
        wake_projection();
        if !result? {
            early_shelves().due.insert(profile.to_owned());
        }
        landed_works::record_projection(profile, "UpdateManga", &json!({}));
    }
    Ok(true)
}

/// Reads the parts that arrive while a restore runs, so the next restore starts at once.
pub(super) async fn read_during<T>(
    restore: impl std::future::Future<Output = T>,
    pool: &sqlx::SqlitePool,
    profile: &str,
    arrived: &mut ArrivedComics,
) -> T {
    let mut restore = std::pin::pin!(restore);
    loop {
        tokio::select! {
            biased;
            result = &mut restore => return result,
            _ = projection_wake().notified() => {},
        }
        let mut read = std::pin::pin!(async {
            let read = match load_projection_progress(pool, profile).await {
                Ok(Some(progress)) => arrived.read_on(pool, profile, progress.target).await,
                Ok(None) => Ok(()),
                Err(error) => Err(error),
            };
            if let Err(error) = read {
                tracing::debug!(%profile, error = %error, "V4 early comic records not read yet");
            }
        });
        tokio::select! {
            result = &mut restore => {
                read.await;
                return result;
            }
            _ = &mut read => {},
        }
    }
}

/// Every comic record of a first upload. Most were read while it arrived; they are only used when
/// nothing is missing from them.
pub(super) async fn load_first_upload(
    pool: &sqlx::SqlitePool,
    profile: &str,
    mut arrived: ArrivedComics,
    target: i64,
) -> anyhow::Result<Vec<V4WireRecord>> {
    if arrived.read_through > 0 && arrived.read_through <= target {
        arrived.read_on(pool, profile, target).await?;
        let stored: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM v4_records
             WHERE profile_id = ? AND domain = 'comics' AND server_seq <= ?",
        )
        .bind(profile)
        .bind(target)
        .fetch_one(pool)
        .await?;
        if usize::try_from(stored).is_ok_and(|stored| stored == arrived.records.len()) {
            return Ok(arrived.records);
        }
    }
    db::load_changed_comics(pool, profile, 0, target).await
}

/// What of a first upload can be restored already; nothing once a restore reached Suwayomi, since
/// from then on changes are applied one by one.
pub(super) async fn plan_early_shelf(
    pool: &sqlx::SqlitePool,
    profile: &str,
    shelf: &mut EarlyShelf,
) -> anyhow::Result<Option<ComicRestore>> {
    let Some(progress) = load_projection_progress(pool, profile)
        .await?
        .filter(|progress| progress.applied == 0 && progress.target > 0)
    else {
        return Ok(None);
    };
    shelf.arrived.read_on(pool, profile, progress.target).await?;
    let mut plan = prepare_restore(&shelf.arrived.records)?;
    leave_out_landed(&mut plan.works, &shelf.landed);
    Ok(Some(plan))
}

fn landed_key(work: &ImportWork) -> (String, String) {
    (work.source_id.clone(), work.url.clone())
}

/// Keeps the works Suwayomi does not hold in this very state, the ones read last at the front:
/// Suwayomi restores work by work, and those are the ones most likely to be opened first.
fn leave_out_landed(works: &mut Vec<ImportWork>, landed: &LandedWorks) {
    works.retain(|work| landed.get(&landed_key(work)) != Some(work));
    works.sort_by_key(|work| std::cmp::Reverse(work.history.as_ref().map(|(_, read_at)| *read_at)));
}

/// The work whose page waits for its chapters, by profile. Only the page opened last counts.
#[derive(Default)]
struct OpenedWorks {
    works: Mutex<HashMap<String, (String, String)>>,
    landed: Notify,
}

fn opened_works() -> &'static OpenedWorks {
    static OPENED: OnceLock<OpenedWorks> = OnceLock::new();
    OPENED.get_or_init(Default::default)
}

impl OpenedWorks {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, (String, String)>> {
        self.works
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn of(&self, profile: &str) -> Option<(String, String)> {
        self.lock().get(profile).cloned()
    }

    fn close(&self, profile: &str, work: &(String, String)) {
        let mut works = self.lock();
        if works.get(profile) == Some(work) {
            works.remove(profile);
        }
    }

    fn note_landed(&self, profile: &str, batch: &[ImportWork]) {
        for work in batch.iter().filter(|work| !work.chapters.is_empty()) {
            self.close(profile, &landed_key(work));
        }
        self.landed.notify_waiters();
    }
}

#[cfg(test)]
pub(super) fn note_landed_for_tests(profile: &str, batch: &[ImportWork]) {
    opened_works().note_landed(profile, batch);
}

#[cfg(test)]
pub(super) fn landed_for_tests(source: &str, url: &str) -> Vec<ImportWork> {
    let works = json!([{ "sourceId": source, "url": url, "title": url,
        "chapters": [{ "url": format!("{url}/1"), "name": "1" }] }]);
    serde_json::from_value(works).expect("a valid work")
}

/// Puts the chapters of a work the user just opened ahead of the rest of an arriving library, and
/// waits for them. False when there is nothing to wait for any more: another work was opened, the
/// library is complete, or they did not come within `patience`.
pub(in crate::syncd) async fn bring_work_first(
    pool: &sqlx::SqlitePool,
    profile: &str,
    work: (String, String),
    patience: Duration,
) -> anyhow::Result<bool> {
    struct Closing<'a>(&'a str, &'a (String, String));
    impl Drop for Closing<'_> {
        fn drop(&mut self) {
            opened_works().close(self.0, self.1);
        }
    }
    let opened = opened_works();
    opened.lock().insert(profile.to_owned(), work.clone());
    // The page left behind stops waiting now, before what it asked for can be mistaken for this one.
    opened.landed.notify_waiters();
    let _closing = Closing(profile, &work);
    let deadline = tokio::time::Instant::now() + patience;
    loop {
        let mut landed = std::pin::pin!(opened.landed.notified());
        landed.as_mut().enable();
        match opened.of(profile) {
            None => return Ok(true),
            Some(other) if other != work => return Ok(false),
            Some(_) => {}
        }
        if ProjectionProgress::settled(load_projection_progress(pool, profile).await?) {
            return Ok(false);
        }
        if tokio::time::timeout_at(deadline, landed).await.is_err() {
            return Ok(false);
        }
    }
}

fn projection_session(profile: &str) -> AuthenticatedSession {
    AuthenticatedSession {
        profile_id: profile.to_owned(),
        token_id: COMIC_PROJECTION_TOKEN.to_owned(),
        device_id: "epigraph-core".to_owned(),
        scopes: BTreeSet::from([format!("comics:profile:{profile}")]),
        mutation_receipt: None,
    }
}

pub(in crate::syncd) fn spawn_projection(
    state: SharedAppState,
    runtime: Arc<V4Runtime>,
    mut shutdown: watch::Receiver<Option<ShutdownRequest>>,
) {
    tokio::spawn(async move {
        let mut retry_tick = tokio::time::interval(Duration::from_secs(2));
        retry_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                _ = wait_for_shutdown_request(&mut shutdown) => break,
                _ = projection_wake().notified() => {},
                _ = retry_tick.tick() => {},
            }
            tokio::select! {
                _ = wait_for_shutdown_request(&mut shutdown) => break,
                _ = show_early_shelves(&state) => {},
            }
            tokio::select! {
                _ = wait_for_shutdown_request(&mut shutdown) => break,
                result = drain_projection_once(&state) => {
                    if let Err(error) = result {
                        tracing::warn!(error = %error, "V4 comic projection queue unavailable");
                    }
                }
            }
            tokio::select! {
                _ = wait_for_shutdown_request(&mut shutdown) => break,
                result = drain_comic_extension_projection_once(&state) => {
                    if let Err(error) = result {
                        tracing::warn!(error = %error, "V4 comic extension projection queue unavailable");
                    }
                }
            }
            tokio::select! {
                _ = wait_for_shutdown_request(&mut shutdown) => break,
                result = run_comic_library_baselines(&state, &runtime) => {
                    if let Err(error) = result {
                        tracing::warn!(error = %error, "V4 desktop comic baseline check failed");
                    }
                }
            }
            tokio::select! {
                _ = wait_for_shutdown_request(&mut shutdown) => break,
                result = retry_deferred_catalog_captures(&state, &runtime) => {
                    if let Err(error) = result {
                        tracing::warn!(error = %error, "V4 desktop category capture retry failed");
                    }
                }
            }
            tokio::select! {
                _ = wait_for_shutdown_request(&mut shutdown) => break,
                result = capture_comic_extensions(&state, &runtime) => {
                    if let Err(error) = result {
                        tracing::debug!(error = %error, "V4 desktop comic extension capture deferred");
                    }
                }
            }
        }
    });
}

/// Runs the desktop category captures that had to wait for remote comic changes to reach
/// Suwayomi, once the projection has settled.
pub(super) async fn retry_deferred_catalog_captures(
    state: &SharedAppState,
    runtime: &V4Runtime,
) -> anyhow::Result<()> {
    let now = Instant::now();
    let due = runtime
        .comic_baseline
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .due_catalogs(now);
    for profile in due {
        if !ProjectionProgress::settled(load_projection_progress(&state.pool, &profile).await?) {
            continue;
        }
        let outcome =
            capture_local_edits(state, runtime, &profile, Vec::new(), Vec::new(), true).await;
        if let Err(error) = outcome {
            tracing::debug!(%profile, error = %error, "V4 desktop category capture retry deferred");
            runtime
                .comic_baseline
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .defer_catalog_with_backoff(&profile, Instant::now());
        }
    }
    Ok(())
}

/// Initial wait before the baseline or deferred catalog capture retries after an error.
const BASELINE_RETRY: Duration = Duration::from_secs(10);
/// Upper bound on exponential backoff when Suwayomi is unreachable or overloaded.
const BASELINE_MAX_RETRY: Duration = Duration::from_secs(300);
/// Chapter reads cover this many library works per request instead of one request per work.
const BASELINE_WORKS_PER_CHAPTER_REQUEST: usize = 100;
/// Idle reconciliation fallback for direct Suwayomi extension edits; startup runs immediately and
/// extension/repository/preference commands wake capture on demand.
const COMIC_EXTENSION_CAPTURE_INTERVAL: Duration = Duration::from_secs(600);
/// Initial retry delay when a comic extension inventory capture fails (backs off exponentially up
/// to `COMIC_EXTENSION_CAPTURE_INTERVAL`).
const COMIC_EXTENSION_CAPTURE_RETRY_BASE: Duration = Duration::from_secs(30);

const COMIC_EXTENSION_STORES_QUERY: &str = r#"
  query EpigraphV4ComicExtensionStores {
    extensionStores { nodes { indexUrl } }
  }
"#;
const COMIC_LEGACY_EXTENSION_STORES_QUERY: &str = r#"
  query EpigraphV4ComicLegacyExtensionStores { settings { extensionRepos } }
"#;
const COMIC_EXTENSION_SOURCES_QUERY: &str = r#"
  query EpigraphV4ComicExtensionSources {
    sources {
      nodes {
        id name displayName lang isNsfw
        extension { pkgName name versionName versionCodeLong isInstalled storeIndexUrl }
        preferences {
          __typename
          ... on CheckBoxPreference { key enabled checkBoxDefault: default checkBoxCurrent: currentValue }
          ... on SwitchPreference { key enabled switchDefault: default switchCurrent: currentValue }
          ... on ListPreference { key enabled entryValues listDefault: default listCurrent: currentValue }
          ... on EditTextPreference { key enabled editTextDefault: default editTextCurrent: currentValue }
          ... on MultiSelectListPreference { key enabled entryValues multiSelectDefault: default multiSelectCurrent: currentValue }
        }
      }
      pageInfo { hasNextPage }
    }
  }
"#;
const COMIC_EXTENSION_UPDATE_SOURCE_PREFERENCE: &str = r#"
  mutation EpigraphV4UpdateSourcePreference($input: UpdateSourcePreferenceInput!) {
    updateSourcePreference(input: $input) {
      preferences {
        __typename
        ... on CheckBoxPreference { key enabled checkBoxDefault: default checkBoxCurrent: currentValue }
        ... on SwitchPreference { key enabled switchDefault: default switchCurrent: currentValue }
        ... on ListPreference { key enabled entryValues listDefault: default listCurrent: currentValue }
        ... on EditTextPreference { key enabled editTextDefault: default editTextCurrent: currentValue }
        ... on MultiSelectListPreference { key enabled entryValues multiSelectDefault: default multiSelectCurrent: currentValue }
      }
    }
  }
"#;
const COMIC_EXTENSION_LIST_QUERY: &str = r#"
  query EpigraphV4ComicExtensionList { extensions { nodes { pkgName isInstalled } } }
"#;
#[derive(Debug, Default)]
struct ComicExtensionCaptureSchedule {
    next_due: HashMap<String, Instant>,
    failure_streak: HashMap<String, u32>,
}

impl ComicExtensionCaptureSchedule {
    fn is_due(&self, profile: &str, now: Instant) -> bool {
        self.next_due.get(profile).is_none_or(|at| now >= *at)
    }

    fn record_success(&mut self, profile: &str, now: Instant) {
        self.failure_streak.remove(profile);
        self.next_due
            .insert(profile.to_owned(), now + COMIC_EXTENSION_CAPTURE_INTERVAL);
    }

    fn record_failure(&mut self, profile: &str, now: Instant) {
        let streak = self
            .failure_streak
            .entry(profile.to_owned())
            .and_modify(|count| *count = count.saturating_add(1))
            .or_insert(1);
        let delay = exponential_backoff(
            COMIC_EXTENSION_CAPTURE_RETRY_BASE,
            COMIC_EXTENSION_CAPTURE_INTERVAL,
            *streak,
        );
        self.next_due.insert(profile.to_owned(), now + delay);
    }

    fn wake(&mut self, profile: &str) {
        self.next_due.remove(profile);
        self.failure_streak.remove(profile);
    }
}

fn comic_extension_capture_schedule() -> &'static Mutex<ComicExtensionCaptureSchedule> {
    static SCHEDULE: OnceLock<Mutex<ComicExtensionCaptureSchedule>> = OnceLock::new();
    SCHEDULE.get_or_init(|| Mutex::new(ComicExtensionCaptureSchedule::default()))
}

pub(super) fn wake_comic_extension_capture(profile: &str) {
    comic_extension_capture_schedule()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .wake(profile);
    wake_projection();
}

/// Captures repositories, installed packages and source preferences. GraphQL is read at startup,
/// on relevant typed commands/proxied mutations, and at most once per profile per 10 minutes as an
/// idle fallback for direct Suwayomi edits; failures back off exponentially up to 10 minutes.
async fn capture_comic_extensions(
    state: &SharedAppState,
    runtime: &V4Runtime,
) -> anyhow::Result<()> {
    let profiles: Vec<String> = sqlx::query_scalar(
        "SELECT profile_id FROM v4_profile_watermarks WHERE current_seq > 0
         UNION
         SELECT DISTINCT t.profile_id
         FROM paired_device_tokens AS t
         JOIN paired_device_scopes AS s ON s.token_id = t.token_id
         WHERE t.revoked_at_ms IS NULL
           AND t.granted_via != 'local-authority'
           AND s.scope_id = ('comics:profile:' || t.profile_id)",
    )
    .fetch_all(&state.pool)
    .await?;
    for profile in profiles {
        let now = Instant::now();
        let due = comic_extension_capture_schedule()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .is_due(&profile, now);
        if !due {
            continue;
        }
        match capture_comic_extensions_for_profile(state, runtime, &profile).await {
            Ok(()) => {
                comic_extension_capture_schedule()
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .record_success(&profile, Instant::now());
            }
            Err(error) => {
                tracing::debug!(%profile, error = %error, "V4 desktop comic extension capture deferred");
                comic_extension_capture_schedule()
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .record_failure(&profile, Instant::now());
            }
        }
    }
    Ok(())
}

async fn capture_comic_extensions_for_profile(
    state: &SharedAppState,
    runtime: &V4Runtime,
    profile: &str,
) -> anyhow::Result<()> {
    let projection: Option<(i64, i64)> = sqlx::query_as(
        "SELECT applied_seq, target_seq FROM v4_comic_extensions_projection WHERE profile_id = ?",
    )
    .bind(profile)
    .fetch_optional(&state.pool)
    .await?;
    // Capture independent local changes while a remote source/install is pending. The diff below
    // preserves remote-only preferences and packages until Suwayomi can project them.
    let applied_seq = projection.map_or(0, |(applied, _)| applied);
    let session = AuthenticatedSession {
        profile_id: profile.to_owned(),
        token_id: COMIC_PROJECTION_TOKEN.to_owned(),
        device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
        scopes: BTreeSet::from([format!("comics:profile:{profile}")]),
        mutation_receipt: None,
    };
    let sources = read_nodes(
        state,
        &session,
        COMIC_EXTENSION_SOURCES_QUERY,
        "sources",
        500,
        json!({}),
    )
    .await?;
    let (stores, legacy_repos) = match suwayomi_catalog::execute_graphql_document(
        state,
        &session,
        COMIC_EXTENSION_STORES_QUERY,
        json!({}),
        false,
    )
    .await
    {
        Ok(data) => (
            data.pointer("/extensionStores/nodes")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default(),
            Vec::<Value>::new(),
        ),
        Err(_) => {
            let data = suwayomi_catalog::execute_graphql_document(
                state,
                &session,
                COMIC_LEGACY_EXTENSION_STORES_QUERY,
                json!({}),
                false,
            )
            .await
            .map_err(|error| anyhow::anyhow!("{error:?}"))?;
            (
                Vec::new(),
                data.pointer("/settings/extensionRepos")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default(),
            )
        }
    };
    let installed = sources
        .iter()
        .filter_map(|source| {
            let extension = source.get("extension")?;
            (extension.get("isInstalled").and_then(Value::as_bool) == Some(true)).then(|| {
                let mut value = extension.clone();
                value["lang"] = source.get("lang").cloned().unwrap_or(Value::Null);
                value["isNsfw"] = source.get("isNsfw").cloned().unwrap_or(Value::Null);
                if value.get("storeIndexUrl").is_some() {
                    value["repoUrl"] = value["storeIndexUrl"].clone();
                }
                if value.get("versionCodeLong").is_some() {
                    value["versionCode"] = value["versionCodeLong"].clone();
                }
                value
            })
        })
        .collect::<Vec<_>>();
    let inventory = json!({
        "extensionStores": { "nodes": stores },
        "settings": { "extensionRepos": legacy_repos },
        "extensions": { "nodes": installed },
    });
    let stored: Vec<V4WireRecord> = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            String,
            bool,
            i64,
            i64,
            String,
            String,
            String,
            i64,
        ),
    >(
        "SELECT server_seq, domain, entity_type, entity_key, deleted, hlc_ts_ms, hlc_counter,
                hlc_device_id, origin_device_id, payload_json, updated_at_ms
         FROM v4_records WHERE profile_id = ? AND entity_key LIKE 'comic:%'
           AND domain IN ('extensions', 'preferences')",
    )
    .bind(profile)
    .fetch_all(&state.pool)
    .await?
    .into_iter()
    .map(
        |(
            server_seq,
            domain,
            entity_type,
            entity_key,
            deleted,
            ts_ms,
            counter,
            device_id,
            origin_device_id,
            payload,
            updated_at_ms,
        )| {
            Ok::<_, anyhow::Error>(V4WireRecord {
                server_seq,
                domain,
                entity_type,
                entity_key,
                deleted,
                hlc: super::hlc::Hlc::new(ts_ms, counter, device_id),
                origin_device_id,
                payload: serde_json::from_str(&payload)?,
                updated_at_ms,
            })
        },
    )
    .collect::<anyhow::Result<_>>()?;
    let tracked = stored
        .iter()
        .filter(|record| record.entity_type == "extension.pref")
        .filter_map(|record| record.entity_key.strip_prefix("comic:").map(str::to_string))
        .collect::<BTreeSet<_>>();
    let locally_installed_packages: BTreeSet<String> = sqlx::query_scalar(
        "SELECT package_id FROM v4_comic_installed_presence WHERE profile_id = ?",
    )
    .bind(profile)
    .fetch_all(&state.pool)
    .await?
    .into_iter()
    .collect();
    let unapplied_remote_records = stored
        .iter()
        .filter(|record| record.server_seq > applied_seq)
        .filter(|record| record.origin_device_id != LOCAL_DESKTOP_ORIGIN)
        .cloned()
        .collect::<Vec<_>>();
    if apply_comic_preferences(state, &session, &sources, &unapplied_remote_records).await? {
        return Ok(());
    }
    let current = comic_extensions::export_comic_extension_records(
        &inventory,
        &sources,
        LOCAL_DESKTOP_ORIGIN,
        crate::syncd::db::now_ms(),
    )
    .into_iter()
    .chain(comic_extensions::export_comic_preferences(
        &json!({"sources": sources}),
        &tracked,
        LOCAL_DESKTOP_ORIGIN,
        crate::syncd::db::now_ms(),
    ))
    .collect();
    let _guard = runtime.write_gate.lock().await;
    let current = comic_extensions::diff_comic_extension_records_with_local_state(
        &stored,
        current,
        &locally_installed_packages,
        LOCAL_DESKTOP_ORIGIN,
        crate::syncd::db::now_ms(),
    );
    let summary = if current.is_empty() {
        None
    } else {
        Some(db::apply_v4_batch(&state.pool, profile, LOCAL_DESKTOP_ORIGIN, current, true).await?)
    };
    sqlx::query("DELETE FROM v4_comic_installed_presence WHERE profile_id = ?")
        .bind(profile)
        .execute(&state.pool)
        .await?;
    let installed_packages = sources.iter().filter_map(|source| {
        let extension = source.get("extension")?;
        (extension.get("isInstalled").and_then(Value::as_bool) == Some(true))
            .then(|| extension.get("pkgName").and_then(Value::as_str))
            .flatten()
            .map(str::trim)
            .filter(|package| !package.is_empty())
    }).collect::<BTreeSet<_>>();
    for package in installed_packages {
        sqlx::query(
            "INSERT INTO v4_comic_installed_presence (profile_id, package_id) VALUES (?, ?)",
        )
        .bind(profile)
        .bind(package)
        .execute(&state.pool)
        .await?;
    }
    let Some(summary) = summary else {
        return Ok(());
    };
    for record in summary.committed_records {
        let _ = runtime.live_sender.send(V4LiveEvent {
            profile_id: profile.to_owned(),
            origin_device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
            server_seq: record.server_seq,
            kind: V4LiveEventKind::Delta(record),
        });
    }
    Ok(())
}

fn comic_extension_projection_failure_streaks() -> &'static Mutex<HashMap<String, u32>> {
    static STREAKS: OnceLock<Mutex<HashMap<String, u32>>> = OnceLock::new();
    STREAKS.get_or_init(Default::default)
}

pub(super) async fn drain_comic_extension_projection_once(
    state: &SharedAppState,
) -> anyhow::Result<()> {
    let now = crate::syncd::db::now_ms();
    let ready: Vec<(String, i64, i64)> = sqlx::query_as(
        "SELECT profile_id, applied_seq, target_seq FROM v4_comic_extensions_projection
         WHERE applied_seq < target_seq AND next_attempt_ms <= ? ORDER BY next_attempt_ms LIMIT 8",
    )
    .bind(now)
    .fetch_all(&state.pool)
    .await?;
    for (profile, applied, target) in ready {
        let result = project_comic_extension_changes(state, &profile, applied, target).await;
        match result {
            Ok(true) => {
                comic_extension_projection_failure_streaks()
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .remove(&profile);
                sqlx::query("UPDATE v4_comic_extensions_projection SET applied_seq = ? WHERE profile_id = ?")
                    .bind(target).bind(&profile).execute(&state.pool).await?;
            }
            Ok(false) => {
                comic_extension_projection_failure_streaks()
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .remove(&profile);
                sqlx::query("UPDATE v4_comic_extensions_projection SET next_attempt_ms = ? WHERE profile_id = ? AND target_seq = ?")
                    .bind(crate::syncd::db::now_ms() + 30_000).bind(&profile).bind(target).execute(&state.pool).await?;
            }
            Err(error) => {
                let streak = {
                    let mut streaks = comic_extension_projection_failure_streaks()
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    let count = streaks.entry(profile.clone()).or_insert(0);
                    *count = count.saturating_add(1);
                    *count
                };
                let delay_ms = exponential_backoff(
                    Duration::from_secs(5),
                    BASELINE_MAX_RETRY,
                    streak,
                )
                .as_millis() as i64;
                sqlx::query("UPDATE v4_comic_extensions_projection SET next_attempt_ms = ? WHERE profile_id = ? AND target_seq = ?")
                    .bind(crate::syncd::db::now_ms() + delay_ms).bind(&profile).bind(target).execute(&state.pool).await?;
                tracing::debug!(%profile, streak, delay_ms, error = %error, "V4 comic extension projection deferred");
            }
        }
    }
    Ok(())
}

async fn project_comic_extension_changes(
    state: &SharedAppState,
    profile: &str,
    applied: i64,
    target: i64,
) -> anyhow::Result<bool> {
    let records = db::load_changed_comic_extensions(&state.pool, profile, applied, target)
        .await?
        .into_iter()
        .filter(|record| record.origin_device_id != LOCAL_DESKTOP_ORIGIN)
        .collect::<Vec<_>>();
    if records.is_empty() {
        return Ok(true);
    }
    let session = AuthenticatedSession {
        profile_id: profile.to_owned(),
        token_id: COMIC_PROJECTION_TOKEN.to_owned(),
        device_id: "epigraph-core".to_owned(),
        scopes: BTreeSet::from([format!("comics:profile:{profile}")]),
        mutation_receipt: None,
    };
    let stores = read_extension_store_urls(state, &session).await?;
    let repo_plan = comic_extensions::comic_repo_projection_plan(&records, &stores);
    // Apply repositories first; packages may be fetched from a newly declared store in this batch.
    for (base, deleted) in repo_plan {
        if deleted {
            if let Some(existing) = stores.iter().find(|url| {
                comic_extensions::normalize_comic_repository_base(url).as_deref()
                    == Some(base.as_str())
            }) {
                suwayomi_commands::execute_internal_command(
                    state,
                    profile,
                    CommandOperation::RemoveExtensionRepos,
                    json!({"repos":[existing]}),
                )
                .await
                .map_err(|error| {
                    anyhow::anyhow!("Suwayomi repository removal failed: {error:?}")
                })?;
            }
        } else {
            let index = records
                .iter()
                .find(|record| {
                    record.entity_type == "extension.repo"
                        && !record.deleted
                        && record
                            .payload
                            .get("baseUrl")
                            .and_then(Value::as_str)
                            .and_then(comic_extensions::normalize_comic_repository_base)
                            .as_deref()
                            == Some(base.as_str())
                })
                .and_then(|record| record.payload.get("indexUrl").and_then(Value::as_str))
                .and_then(|index| {
                    comic_extensions::normalize_comic_repository_base(index)
                        .filter(|index_base| index_base == &base)
                        .map(|_| index.to_string())
                })
                .unwrap_or_else(|| format!("{base}index.min.json"));
            suwayomi_commands::execute_internal_command(
                state,
                profile,
                CommandOperation::AddExtensionRepos,
                json!({"repos":[index]}),
            )
            .await
            .map_err(|error| anyhow::anyhow!("Suwayomi repository add failed: {error:?}"))?;
        }
    }

    let configured = read_extension_store_urls(state, &session).await?;
    let installed_data = suwayomi_catalog::execute_graphql_document(
        state,
        &session,
        COMIC_EXTENSION_LIST_QUERY,
        json!({}),
        false,
    )
    .await
    .map_err(|error| anyhow::anyhow!("{error:?}"))?;
    let installed = installed_data
        .pointer("/extensions/nodes")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    // Installed extensions follow repositories in the same sequence. A tombstone is honored only
    // when the package is actually installed here, avoiding spurious uninstalls.
    let mut deferred = false;
    for record in records.iter().filter(|record| {
        record.domain == "extensions" && record.entity_type == "extension.installed"
    }) {
        if record
            .payload
            .get("kind")
            .and_then(Value::as_str)
            .is_some_and(|kind| kind != "comic")
        {
            continue;
        }
        let package_key = record.entity_key.strip_prefix("comic:").unwrap_or_default();
        let package = record
            .payload
            .get("packageId")
            .and_then(Value::as_str)
            .unwrap_or(package_key);
        if package.is_empty() || package != package_key {
            continue;
        }
        if record.deleted {
            if installed.iter().any(|extension| {
                extension.get("pkgName").and_then(Value::as_str) == Some(package)
                    && extension.get("isInstalled").and_then(Value::as_bool) == Some(true)
            }) {
                suwayomi_commands::execute_internal_command(
                    state,
                    profile,
                    CommandOperation::UninstallExtension,
                    json!({"pkgName":package}),
                )
                .await
                .map_err(|error| {
                    anyhow::anyhow!("Suwayomi extension uninstall failed: {error:?}")
                })?;
            }
            sqlx::query(
                "DELETE FROM v4_comic_installed_presence WHERE profile_id = ? AND package_id = ?",
            )
            .bind(profile)
            .bind(package)
            .execute(&state.pool)
            .await?;
            continue;
        }
        let repo_url = record
            .payload
            .get("repoUrl")
            .and_then(Value::as_str)
            .and_then(comic_extensions::normalize_comic_repository_base);
        let Some(repo_url) = repo_url else { continue };
        if !configured.iter().any(|url| {
            comic_extensions::normalize_comic_repository_base(url).as_deref()
                == Some(repo_url.as_str())
        }) {
            deferred = true;
            continue;
        }
        let result = suwayomi_commands::execute_internal_command(
            state,
            profile,
            CommandOperation::InstallExtension,
            json!({"pkgName":package}),
        )
        .await
        .map_err(|error| anyhow::anyhow!("Suwayomi extension install failed: {error:?}"))?;
        if result.get("available").and_then(Value::as_bool) == Some(false) {
            deferred = true;
            continue;
        }
        if result.get("isInstalled").and_then(Value::as_bool) == Some(true) {
            sqlx::query(
                "INSERT INTO v4_comic_installed_presence (profile_id, package_id) VALUES (?, ?)
                 ON CONFLICT(profile_id, package_id) DO NOTHING",
            )
            .bind(profile)
            .bind(package)
            .execute(&state.pool)
            .await?;
        }
    }

    let sources = read_nodes(
        state,
        &session,
        COMIC_EXTENSION_SOURCES_QUERY,
        "sources",
        500,
        json!({}),
    )
    .await?;
    apply_comic_preferences(state, &session, &sources, &records).await?;
    for record in records.iter().filter(|record| {
        record.domain == "preferences" && record.entity_type == "extension.pref"
    }) {
        if let Some((source_id, _)) = comic_extensions::comic_preference_identity(record) {
            if !sources
                .iter()
                .any(|source| source.get("id").and_then(Value::as_str) == Some(&source_id))
            {
                deferred = true;
            }
        }
    }
    Ok(!deferred)
}

async fn read_extension_store_urls(
    state: &SharedAppState,
    session: &AuthenticatedSession,
) -> anyhow::Result<Vec<String>> {
    if let Ok(data) = suwayomi_catalog::execute_graphql_document(
        state,
        session,
        COMIC_EXTENSION_STORES_QUERY,
        json!({}),
        false,
    )
    .await
    {
        return Ok(data
            .pointer("/extensionStores/nodes")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|node| node.get("indexUrl").and_then(Value::as_str))
            .map(str::to_string)
            .collect());
    }
    let data = suwayomi_catalog::execute_graphql_document(
        state,
        session,
        COMIC_LEGACY_EXTENSION_STORES_QUERY,
        json!({}),
        false,
    )
    .await
    .map_err(|error| anyhow::anyhow!("{error:?}"))?;
    Ok(data
        .pointer("/settings/extensionRepos")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect())
}

async fn apply_comic_preferences(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    sources: &[Value],
    records: &[V4WireRecord],
) -> anyhow::Result<bool> {
    let mut changed = false;
    for record in records
        .iter()
        .filter(|record| record.domain == "preferences" && record.entity_type == "extension.pref")
    {
        let Some((source_id, key)) = comic_extensions::comic_preference_identity(record) else {
            continue;
        };
        let Some(source) = sources
            .iter()
            .find(|source| source.get("id").and_then(Value::as_str) == Some(source_id.as_str()))
        else {
            continue;
        };
        let offered =
            crate::syncd::source_preferences::parse_offered_preferences(source.get("preferences"));
        let target = if record.deleted {
            offered
                .iter()
                .find(|preference| preference.key == key)
                .and_then(|preference| preference.default.clone())
        } else {
            comic_extensions::comic_preference_projection(record).map(|(_, _, value)| value)
        };
        let Some(target) = target else { continue };
        let change = match crate::syncd::source_preferences::plan_change(&offered, &key, &target) {
            crate::syncd::source_preferences::ChangePlan::AlreadySet => continue,
            crate::syncd::source_preferences::ChangePlan::NotOffered => continue,
            crate::syncd::source_preferences::ChangePlan::Change(change) => change,
        };
        let response = suwayomi_catalog::execute_graphql_document(
            state,
            session,
            COMIC_EXTENSION_UPDATE_SOURCE_PREFERENCE,
            json!({"input":{"source":source_id,"change":change}}),
            true,
        )
        .await
        .map_err(|error| anyhow::anyhow!("{error:?}"))?;
        let actual = crate::syncd::source_preferences::parse_offered_preferences(
            response.pointer("/updateSourcePreference/preferences"),
        );
        anyhow::ensure!(
            crate::syncd::source_preferences::confirms(&actual, &key, &target),
            "Suwayomi did not confirm the source preference update",
        );
        changed = true;
    }
    Ok(changed)
}

fn exponential_backoff(base: Duration, max: Duration, failures: u32) -> Duration {
    let shift = failures.saturating_sub(1).min(10);
    base.saturating_mul(1u32 << shift).min(max)
}

/// Per-profile state of the desktop comic library baseline, kept in memory.
#[derive(Debug, Default)]
pub(super) struct ComicBaselineProgress {
    done: BTreeSet<String>,
    retry_after: BTreeMap<String, Instant>,
    failure_streak: BTreeMap<String, u32>,
    /// Profiles whose desktop category capture is owed: when it was first owed and when to retry.
    catalog_retry_after: BTreeMap<String, (Instant, Instant)>,
    catalog_failure_streak: BTreeMap<String, u32>,
}

impl ComicBaselineProgress {
    fn is_ready(&self, profile: &str, now: Instant) -> bool {
        !self.done.contains(profile) && self.retry_after.get(profile).is_none_or(|at| now >= *at)
    }

    fn defer(&mut self, profile: &str, now: Instant) {
        let streak = self
            .failure_streak
            .entry(profile.to_owned())
            .and_modify(|count| *count = count.saturating_add(1))
            .or_insert(1);
        let delay = exponential_backoff(BASELINE_RETRY, BASELINE_MAX_RETRY, *streak);
        self.retry_after.insert(profile.to_owned(), now + delay);
    }

    fn mark_done(&mut self, profile: &str) {
        self.done.insert(profile.to_owned());
        self.retry_after.remove(profile);
        self.failure_streak.remove(profile);
    }

    pub(super) fn rearm(&mut self, profile: &str) {
        self.done.remove(profile);
    }

    /// Keeps the earliest pending retry so repeated skips never push an owed capture back.
    fn defer_catalog(&mut self, profile: &str, at: Instant) {
        let owed_since = Instant::now().min(at);
        self.catalog_retry_after
            .entry(profile.to_owned())
            .and_modify(|(_, retry)| *retry = at)
            .or_insert((owed_since, at));
    }

    fn defer_catalog_with_backoff(&mut self, profile: &str, now: Instant) {
        let streak = self
            .catalog_failure_streak
            .entry(profile.to_owned())
            .and_modify(|count| *count = count.saturating_add(1))
            .or_insert(1);
        let delay = exponential_backoff(BASELINE_RETRY, BASELINE_MAX_RETRY, *streak);
        self.defer_catalog(profile, now + delay);
    }

    /// Settles the debt only when the successful capture began after it was owed: a capture that
    /// was skipped while an earlier one was still writing stays owed.
    fn catalog_done(&mut self, profile: &str, capture_started: Instant) {
        self.catalog_failure_streak.remove(profile);
        if self
            .catalog_retry_after
            .get(profile)
            .is_some_and(|(owed_since, _)| *owed_since <= capture_started)
        {
            self.catalog_retry_after.remove(profile);
        }
    }

    fn due_catalogs(&self, now: Instant) -> Vec<String> {
        self.catalog_retry_after
            .iter()
            .filter(|(_, (_, retry))| now >= *retry)
            .map(|(profile, _)| profile.clone())
            .collect()
    }

    #[cfg(test)]
    pub(super) fn catalog_pending(&self, profile: &str) -> bool {
        self.catalog_retry_after.contains_key(profile)
    }
}

/// Publishes desktop library state that Core has never recorded: works (including Default-only
/// and Completed-only ones), real categories, memberships, and chapter progress. It only fills
/// gaps, so it never re-emits a record Core already holds, live or tombstoned.
pub(super) async fn run_comic_library_baselines(
    state: &SharedAppState,
    runtime: &V4Runtime,
) -> anyhow::Result<()> {
    let started = Instant::now();
    let profiles: Vec<String> = sqlx::query_scalar(
        "SELECT profile_id FROM v4_profile_watermarks WHERE current_seq > 0
         UNION
         SELECT DISTINCT t.profile_id
         FROM paired_device_tokens AS t
         JOIN paired_device_scopes AS s ON s.token_id = t.token_id
         WHERE t.revoked_at_ms IS NULL
           AND t.granted_via != 'local-authority'
           AND s.scope_id = ('comics:profile:' || t.profile_id)",
    )
    .fetch_all(&state.pool)
    .await?;
    let profile_count = profiles.len();
    for profile in profiles {
        let now = Instant::now();
        let ready = runtime
            .comic_baseline
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .is_ready(&profile, now);
        if !ready {
            continue;
        }
        let outcome = capture_comic_library_baseline(state, runtime, &profile).await;
        let mut progress = runtime
            .comic_baseline
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match outcome {
            Ok(true) => progress.mark_done(&profile),
            // Projection has not settled yet: try again once it has.
            Ok(false) => progress.defer(&profile, Instant::now()),
            Err(error) => {
                tracing::debug!(%profile, error = %error, "V4 desktop comic baseline deferred");
                progress.defer(&profile, Instant::now());
            }
        }
    }
    if profile_count > 0 {
        tracing::info!(
            profile_count,
            elapsed_ms = started.elapsed().as_millis(),
            "V4 comic library baseline pass completed"
        );
    }
    Ok(())
}

/// Returns `Ok(true)` once the baseline has run against a settled projection, and `Ok(false)`
/// when it had to wait for remote comic changes to reach Suwayomi first.
pub(super) async fn capture_comic_library_baseline(
    state: &SharedAppState,
    runtime: &V4Runtime,
    profile: &str,
) -> anyhow::Result<bool> {
    let before = load_projection_progress(&state.pool, profile).await?;
    if !ProjectionProgress::settled(before) {
        return Ok(false);
    }
    let session = AuthenticatedSession {
        profile_id: profile.to_owned(),
        token_id: COMIC_PROJECTION_TOKEN.to_owned(),
        device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
        scopes: BTreeSet::from([format!("comics:profile:{profile}")]),
        mutation_receipt: None,
    };
    let library = read_nodes(
        state,
        &session,
        COMIC_LIBRARY_QUERY,
        "mangas",
        WORK_PAGE_SIZE,
        json!({}),
    )
    .await?;
    let categories = read_nodes(
        state,
        &session,
        COMIC_CATEGORY_MEMBERSHIP_QUERY,
        "categories",
        WORK_PAGE_SIZE,
        json!({}),
    )
    .await?;
    let work_ids: Vec<i64> = library
        .iter()
        .filter_map(|work| work["id"].as_i64())
        .collect();
    let mut chapters = Vec::new();
    for ids in work_ids.chunks(BASELINE_WORKS_PER_CHAPTER_REQUEST) {
        chapters.extend(
            read_nodes(
                state,
                &session,
                COMIC_BASELINE_CHAPTERS_QUERY,
                "chapters",
                CHAPTER_PAGE_SIZE,
                json!({ "ids": ids }),
            )
            .await?,
        );
    }

    // Same ordering as the catalog capture: plan from Core only while holding the write gate,
    // and only if nothing was committed while Suwayomi was read.
    let _guard = runtime.write_gate.lock().await;
    let after = load_projection_progress(&state.pool, profile).await?;
    if !catalog_snapshot_is_current(before, after) {
        return Ok(false);
    }
    let stored = load_stored_comic_records(&state.pool, profile).await?;
    let planned = plan_comic_library_baseline(&library, &chapters, &categories, &stored);
    if planned.is_empty() {
        return Ok(true);
    }
    let now = crate::syncd::db::now_ms();
    let watermark = db::load_watermark(&state.pool, profile).await?;
    let items: Vec<_> = planned
        .into_iter()
        .enumerate()
        .map(
            |(index, (entity_type, entity_key, payload))| db::V4IncomingItem {
                client_mutation_id: None,
                domain: "comics".to_owned(),
                entity_type: entity_type.to_owned(),
                entity_key,
                deleted: false,
                hlc: super::hlc::Hlc::new(
                    now,
                    watermark.current_seq.saturating_add(index as i64),
                    LOCAL_DESKTOP_ORIGIN,
                ),
                payload,
            },
        )
        .collect();
    let inline_deltas = items.len() <= 64;
    let summary = db::apply_v4_batch(
        &state.pool,
        profile,
        LOCAL_DESKTOP_ORIGIN,
        items,
        inline_deltas,
    )
    .await?;
    if inline_deltas {
        for record in summary.committed_records {
            let _ = runtime.live_sender.send(V4LiveEvent {
                profile_id: profile.to_owned(),
                origin_device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
                server_seq: record.server_seq,
                kind: V4LiveEventKind::Delta(record),
            });
        }
    } else {
        let record_count = summary.accepted_count + summary.merged_count;
        if record_count > 0 {
            let _ = runtime.live_sender.send(V4LiveEvent {
                profile_id: profile.to_owned(),
                origin_device_id: LOCAL_DESKTOP_ORIGIN.to_owned(),
                server_seq: summary.server_seq,
                kind: V4LiveEventKind::BulkCommitted {
                    record_count,
                    server_seq: summary.server_seq,
                    server_time_ms: summary.server_time_ms,
                },
            });
        }
    }
    wake_projection();
    Ok(true)
}

#[derive(Debug, Clone)]
struct StoredComicRecord {
    deleted: bool,
    payload: Value,
}

async fn load_stored_comic_records(
    pool: &sqlx::SqlitePool,
    profile: &str,
) -> anyhow::Result<BTreeMap<(String, String), StoredComicRecord>> {
    let rows: Vec<(String, String, i64, String)> = sqlx::query_as(
        "SELECT entity_type, entity_key, deleted, payload_json FROM v4_records
         WHERE profile_id = ? AND entity_type IN
           ('comic.work', 'comic.category', 'comic.category_assignment', 'comic.chapter')",
    )
    .bind(profile)
    .fetch_all(pool)
    .await
    .context("failed to read stored V4 comic records")?;
    Ok(rows
        .into_iter()
        .map(|(entity_type, entity_key, deleted, payload_json)| {
            (
                (entity_type, entity_key),
                StoredComicRecord {
                    deleted: deleted != 0,
                    payload: serde_json::from_str(&payload_json).unwrap_or(Value::Null),
                },
            )
        })
        .collect())
}

/// Reading progress of one chapter. Merging keeps the furthest value of each field, so the
/// desktop can never move a device backwards.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ChapterProgress {
    read: bool,
    bookmarked: bool,
    page: i64,
}

impl ChapterProgress {
    fn from_suwayomi(chapter: &Value) -> Self {
        Self {
            read: chapter["isRead"] == true,
            bookmarked: chapter["isBookmarked"] == true,
            page: chapter["lastPageRead"].as_i64().unwrap_or(0),
        }
    }

    fn from_record(payload: &Value) -> Option<Self> {
        payload.is_object().then(|| Self {
            read: payload["isRead"] == true,
            bookmarked: payload["isBookmarked"] == true,
            page: payload["lastPageRead"].as_i64().unwrap_or(0),
        })
    }

    fn has_progress(self) -> bool {
        self.read || self.bookmarked || self.page > 0
    }

    fn furthest(self, other: Self) -> Self {
        Self {
            read: self.read || other.read,
            bookmarked: self.bookmarked || other.bookmarked,
            page: self.page.max(other.page),
        }
    }
}

fn missing_work_payload(source: &str, url: &str, title: &Value) -> Value {
    json!({
        "sourceId": source,
        "url": url,
        "title": title.as_str().unwrap_or(url),
        "favorite": true,
    })
}

/// The canonical key, Suwayomi source id and url of a comic. Internal Suwayomi ids are not
/// global identities, so they are never returned here.
fn comic_identity(work: &Value) -> Option<(String, String, &str)> {
    let source = scalar_text(&work["sourceId"])?;
    if source == "0" {
        return None;
    }
    let url = work["url"].as_str()?;
    Some((canonical_work_key(&source, url), source, url))
}

/// Plans the baseline. Core holds the authority: a work, category, membership or chapter record
/// that already exists (live or tombstoned) is never emitted again. Tombstoned works and
/// categories are never resurrected, and their memberships and chapters are skipped too.
fn plan_comic_library_baseline(
    library: &[Value],
    chapters: &[Value],
    categories: &[Value],
    stored: &BTreeMap<(String, String), StoredComicRecord>,
) -> Vec<(&'static str, String, Value)> {
    let stored_record =
        |entity_type: &str, key: &str| stored.get(&(entity_type.to_owned(), key.to_owned()));
    let mut out = Vec::new();
    let mut live_works = BTreeSet::new();
    let mut work_keys_by_id = BTreeMap::new();
    for work in library {
        let Some((key, source, url)) = comic_identity(work) else {
            continue;
        };
        if let Some(id) = work["id"].as_i64() {
            work_keys_by_id.insert(id, key.clone());
        }
        match stored_record("comic.work", &key) {
            Some(record) => {
                if !record.deleted {
                    live_works.insert(key);
                }
            }
            None => {
                if live_works.insert(key.clone()) {
                    out.push((
                        "comic.work",
                        key,
                        missing_work_payload(&source, url, &work["title"]),
                    ));
                }
            }
        }
    }

    let mut usable_categories = BTreeSet::new();
    let mut emitted_assignments = BTreeSet::new();
    for category in categories {
        if category["id"].as_i64() == Some(0) {
            continue;
        }
        let Some(raw_name) = category["name"].as_str() else {
            continue;
        };
        if is_reserved_category_name(raw_name) {
            continue;
        }
        let name = raw_name.trim();
        let category_key = name.to_lowercase();
        match stored_record("comic.category", &category_key) {
            Some(record) if record.deleted => continue,
            Some(_) => {}
            None if usable_categories.contains(&category_key) => {}
            None => out.push((
                "comic.category",
                category_key.clone(),
                json!({
                    "name": name,
                    "order": category["order"].as_i64().unwrap_or(0),
                    "flags": 0,
                }),
            )),
        }
        usable_categories.insert(category_key.clone());
        for manga in category["mangas"]["nodes"].as_array().into_iter().flatten() {
            if manga["inLibrary"].as_bool() == Some(false) {
                continue;
            }
            let Some((work_key, _, _)) = comic_identity(manga) else {
                continue;
            };
            if !live_works.contains(&work_key) {
                continue;
            }
            let assignment_key = format!("{work_key}|{category_key}");
            if stored_record("comic.category_assignment", &assignment_key).is_some()
                || !emitted_assignments.insert(assignment_key.clone())
            {
                continue;
            }
            out.push((
                "comic.category_assignment",
                assignment_key,
                json!({ "workKey": work_key, "categoryKey": category_key }),
            ));
        }
    }

    let mut chapters_per_work = HashMap::<i64, i64>::new();
    for id in chapters.iter().filter_map(|chapter| chapter["mangaId"].as_i64()) {
        *chapters_per_work.entry(id).or_default() += 1;
    }
    for chapter in chapters {
        let Some(work_key) = chapter["mangaId"]
            .as_i64()
            .and_then(|id| work_keys_by_id.get(&id))
        else {
            continue;
        };
        if !live_works.contains(work_key) {
            continue;
        }
        let Some(url) = chapter["url"].as_str() else {
            continue;
        };
        let desktop = ChapterProgress::from_suwayomi(chapter);
        if !desktop.has_progress() {
            continue;
        }
        let key = canonical_chapter_key(work_key, url);
        let stored_chapter = stored_record("comic.chapter", &key);
        let progress = match stored_chapter {
            None => desktop,
            Some(record) => {
                // A tombstone or an explicit reset is Core's decision, which the baseline never
                // overrides.
                if record.deleted || record.payload.get("explicitResetHlc").is_some() {
                    continue;
                }
                let Some(stored_progress) = ChapterProgress::from_record(&record.payload) else {
                    continue;
                };
                let merged = stored_progress.furthest(desktop);
                if merged == stored_progress {
                    continue;
                }
                merged
            }
        };
        let mut payload = json!({
            "workKey": work_key,
            "url": url,
            "name": chapter["name"],
            "chapterNumber": chapter["chapterNumber"],
            "scanlator": chapter["scanlator"],
            "isRead": progress.read,
            "isBookmarked": progress.bookmarked,
            "lastPageRead": progress.page,
        });
        // A chapter Core already has keeps the place and dates its own device gave it.
        if stored_chapter.is_none() {
            let count = chapter["mangaId"]
                .as_i64()
                .and_then(|id| chapters_per_work.get(&id))
                .copied()
                .unwrap_or_default();
            // Suwayomi counts from the oldest chapter, starting at 1; phones and backups count from
            // the newest, starting at 0.
            if let Some(place) = whole_number(&chapter["sourceOrder"]) {
                payload["sourceOrder"] = json!((count - place).max(0));
            }
            if let Some(seconds) = whole_number(&chapter["fetchedAt"]).filter(|at| *at > 0) {
                payload["dateFetch"] = json!(seconds.saturating_mul(1000));
            }
            if let Some(at) = whole_number(&chapter["uploadDate"]).filter(|at| *at > 0) {
                payload["dateUpload"] = json!(at);
            }
        }
        out.push(("comic.chapter", key, payload));
    }
    out
}

fn projection_failure_streaks() -> &'static std::sync::Mutex<HashMap<String, u32>> {
    static STREAKS: OnceLock<std::sync::Mutex<HashMap<String, u32>>> = OnceLock::new();
    STREAKS.get_or_init(Default::default)
}

pub(super) async fn drain_projection_once(state: &SharedAppState) -> anyhow::Result<()> {
    let now = crate::syncd::db::now_ms();
    let ready: Vec<(String, i64, i64)> = sqlx::query_as(
        "SELECT profile_id, applied_seq, target_seq FROM v4_comics_projection
         WHERE applied_seq < target_seq AND next_attempt_ms <= ? ORDER BY next_attempt_ms LIMIT 8",
    )
    .bind(now)
    .fetch_all(&state.pool)
    .await?;
    for (profile, applied, target) in ready {
        let session = projection_session(&profile);
        let result = async {
            suwayomi_proxy::resolve_upstream_base(state, &profile).map_err(anyhow::Error::msg)?;
            let changes = if applied == 0 {
                let arrived = early_shelves()
                    .shelves
                    .get_mut(&profile)
                    .map(|shelf| std::mem::take(&mut shelf.arrived))
                    .unwrap_or_default();
                load_first_upload(&state.pool, &profile, arrived, target).await?
            } else {
                db::load_changed_comics(&state.pool, &profile, applied, target).await?
            };
            project_comic_changes(state, &session, applied, &changes).await
        }
        .await;
        match result {
            Ok(()) => {
                projection_failure_streaks()
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .remove(&profile);
                sqlx::query("UPDATE v4_comics_projection SET applied_seq = ? WHERE profile_id = ?")
                    .bind(target)
                    .bind(&profile)
                    .execute(&state.pool)
                    .await?;
                opened_works().landed.notify_waiters();
            }
            Err(error) => {
                let streak = {
                    let mut streaks = projection_failure_streaks()
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    let count = streaks.entry(profile.clone()).or_insert(0);
                    *count = count.saturating_add(1);
                    *count
                };
                let delay_ms = exponential_backoff(
                    Duration::from_secs(5),
                    BASELINE_MAX_RETRY,
                    streak,
                )
                .as_millis() as i64;
                let retry = crate::syncd::db::now_ms().saturating_add(delay_ms);
                // A newer upload can wake work immediately. Avoid delaying its retry
                // with the result of a previous projection.
                sqlx::query(
                    "UPDATE v4_comics_projection SET next_attempt_ms = ?
                     WHERE profile_id = ? AND target_seq = ?",
                )
                .bind(retry)
                .bind(&profile)
                .bind(target)
                .execute(&state.pool)
                .await?;
                tracing::debug!(%profile, streak, delay_ms, error = %error, "V4 comics projection deferred");
            }
        }
    }
    Ok(())
}

async fn project_comic_changes(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    applied: i64,
    changes: &[V4WireRecord],
) -> anyhow::Result<()> {
    if changes.is_empty() {
        return Ok(());
    }
    if applied == 0 {
        restore_comic_snapshot(state, session, changes).await?;
    }
    // A desktop library record came from Suwayomi, so Suwayomi already holds it. Projecting it back
    // would restore Core's snapshot over a desktop edit made after it was captured: a category added
    // and removed again within seconds came back on the desktop. Chapter records stay projected,
    // since their merge can carry another device's progress.
    let from_desktop = |record: &V4WireRecord| {
        applied > 0
            && record.origin_device_id == LOCAL_DESKTOP_ORIGIN
            && record.entity_type != "comic.chapter"
    };
    let changes = changes
        .iter()
        .filter(|record| !from_desktop(record))
        .collect::<Vec<_>>();
    let needs_restore = applied > 0
        && changes
            .iter()
            .any(|record| !record.deleted && record.entity_type != "comic.chapter");
    if needs_restore {
        restore_scoped_changes(state, session, &changes).await?;
    }
    // Restore preserves more advanced local progress. Apply explicit resets and removals
    // directly; ordinary initial chapter state already arrived through the backup.
    let direct = changes
        .iter()
        .copied()
        .filter(|record| {
            record.deleted
                || (record.entity_type == "comic.chapter" && applied > 0)
                || record.payload.get("explicitResetHlc").is_some()
                || record.entity_type == "comic.work" && record.payload["favorite"] == false
        })
        .collect::<Vec<_>>();
    let mut restored = applied == 0 || needs_restore;
    let mut touched = Vec::new();
    if !direct.is_empty() {
        let result = apply_direct_updates(state, session, &direct).await;
        if !needs_restore
            && result
                .as_ref()
                .is_err_and(|error| error.is::<MissingComicTarget>())
        {
            restore_current_snapshot(state, session).await?;
            restored = true;
            touched = apply_direct_updates(state, session, &direct).await?;
        } else {
            touched = result?;
        }
    }
    let catalog = restored
        || changes
            .iter()
            .any(|record| record.entity_type != "comic.chapter");
    record_landed_projection(&session.profile_id, catalog, &touched);
    Ok(())
}

const RESTORE_SHOW_AFTER: Duration = Duration::from_millis(250);
const RESTORE_SHOW_INTERVAL: Duration = Duration::from_millis(700);
/// From this many chapters on, writing them takes long enough that the works go in first.
const RESTORE_WORKS_FIRST_CHAPTERS: usize = 5_000;
/// Suwayomi runs one restore at a time and never interrupts it, so a library goes in as batches of
/// about this many chapters. That takes half a second to two, and a work opened meanwhile waits for
/// one of them at most.
const RESTORE_BATCH_CHAPTERS: usize = 4_000;
/// While a first upload is coming in, what else arrived is looked at again after this many batches.
const EARLY_BATCHES: usize = 3;

fn record_landed_projection(profile_id: &str, catalog: bool, touched: &[i64]) {
    APPLIED_PROJECTIONS.fetch_add(1, Ordering::Relaxed);
    if catalog {
        // A restore or a membership change can reach any work, so the window reads the library.
        landed_works::record_projection(profile_id, "UpdateManga", &json!({}));
        return;
    }
    for &manga_id in touched {
        landed_works::record_work(profile_id, manga_id);
    }
}

async fn restore_scoped_changes(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    changes: &[&V4WireRecord],
) -> anyhow::Result<()> {
    let (affected_works, include_categories) = collect_scoped_targets(changes)?;
    if affected_works.is_empty() && !include_categories {
        return Ok(());
    }
    let snapshot =
        db::load_snapshot(&state.pool, &session.profile_id, Some("comics"), true).await?;
    let records = snapshot
        .records
        .into_iter()
        .filter(|record| match record.entity_type.as_str() {
            "comic.work" => affected_works.contains(&record.entity_key),
            "comic.category_assignment" => affected_works.contains(work_of(&record.entity_key)),
            "comic.category" => include_categories || !affected_works.is_empty(),
            "comic.chapter" | "comic.history" | "comic.tracking" => {
                affected_works.contains(work_of(&record.entity_key))
            }
            _ => false,
        })
        .map(|record| {
            let payload = serde_json::from_str(record.payload.get())?;
            Ok(V4WireRecord {
                server_seq: record.server_seq,
                domain: record.domain,
                entity_type: record.entity_type,
                entity_key: record.entity_key,
                deleted: record.deleted,
                hlc: record.hlc,
                origin_device_id: record.origin_device_id,
                payload,
                updated_at_ms: record.updated_at_ms,
            })
        })
        .collect::<anyhow::Result<Vec<_>>>()?;
    let scoped = scoped_restore_records(records, changes)?;
    if !scoped.is_empty() {
        restore_comic_snapshot(state, session, &scoped).await?;
    }
    Ok(())
}

fn collect_scoped_targets(changes: &[&V4WireRecord]) -> anyhow::Result<(BTreeSet<String>, bool)> {
    let mut affected_works = BTreeSet::<String>::new();
    let mut include_categories = false;
    for record in changes {
        if record.deleted {
            continue;
        }
        match record.entity_type.as_str() {
            "comic.work" => {
                affected_works.insert(record.entity_key.clone());
            }
            "comic.chapter" | "comic.history" | "comic.tracking" => {
                affected_works.insert(parent_key(record)?.to_owned());
            }
            "comic.category_assignment" => {
                affected_works.insert(work_of(&record.entity_key).to_owned());
                include_categories = true;
            }
            "comic.category" => {
                include_categories = true;
            }
            _ => {}
        }
    }
    Ok((affected_works, include_categories))
}

fn scoped_restore_records(
    records: Vec<V4WireRecord>,
    changes: &[&V4WireRecord],
) -> anyhow::Result<Vec<V4WireRecord>> {
    let (affected_works, include_categories) = collect_scoped_targets(changes)?;
    Ok(records
        .into_iter()
        .filter(|record| match record.entity_type.as_str() {
            "comic.work" => affected_works.contains(&record.entity_key),
            "comic.chapter" | "comic.history" | "comic.tracking" => {
                parent_key(record).is_ok_and(|key| affected_works.contains(key))
            }
            "comic.category_assignment" => affected_works.contains(work_of(&record.entity_key)),
            "comic.category" => include_categories || !affected_works.is_empty(),
            _ => false,
        })
        .collect())
}

async fn restore_current_snapshot(
    state: &SharedAppState,
    session: &AuthenticatedSession,
) -> anyhow::Result<()> {
    let snapshot =
        db::load_snapshot(&state.pool, &session.profile_id, Some("comics"), true).await?;
    let records = snapshot
        .records
        .into_iter()
        .map(|record| {
            let payload = serde_json::from_str(record.payload.get())?;
            Ok(V4WireRecord {
                server_seq: record.server_seq,
                domain: record.domain,
                entity_type: record.entity_type,
                entity_key: record.entity_key,
                deleted: record.deleted,
                hlc: record.hlc,
                origin_device_id: record.origin_device_id,
                payload,
                updated_at_ms: record.updated_at_ms,
            })
        })
        .collect::<anyhow::Result<Vec<_>>>()?;
    restore_comic_snapshot(state, session, &records).await
}

#[derive(Debug)]
struct MissingComicTarget;

impl std::fmt::Display for MissingComicTarget {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Suwayomi is missing a chapter or work named in canonical V4 state")
    }
}

impl std::error::Error for MissingComicTarget {}

const COMIC_WORKS_QUERY: &str = r#"
  query EpigraphV4ComicWorks($first: Int!, $offset: Int!) {
    mangas(orderBy: ID, orderByType: ASC, first: $first, offset: $offset) {
      nodes { id sourceId url }
      pageInfo { hasNextPage }
    }
  }
"#;

const COMIC_CHAPTERS_QUERY: &str = r#"
  query EpigraphV4ComicChapters($ids: [Int!]!, $first: Int!, $offset: Int!) {
    chapters(filter: { mangaId: { in: $ids } }, orderBy: ID, orderByType: ASC, first: $first, offset: $offset) {
      nodes { id mangaId url name chapterNumber scanlator isRead isBookmarked lastPageRead pageCount }
      pageInfo { hasNextPage }
    }
  }
"#;

/// Chapters as another device needs them to list a work it has never opened: with their place and dates.
const COMIC_BASELINE_CHAPTERS_QUERY: &str = r#"
  query EpigraphV4ComicBaselineChapters($ids: [Int!]!, $first: Int!, $offset: Int!) {
    chapters(filter: { mangaId: { in: $ids } }, orderBy: ID, orderByType: ASC, first: $first, offset: $offset) {
      nodes { id mangaId url name chapterNumber scanlator isRead isBookmarked lastPageRead sourceOrder fetchedAt uploadDate }
      pageInfo { hasNextPage }
    }
  }
"#;

const COMIC_LIBRARY_QUERY: &str = r#"
  query EpigraphV4ComicLibrary($first: Int!, $offset: Int!) {
    mangas(condition: { inLibrary: true }, first: $first, offset: $offset) {
      nodes { id sourceId url title }
      pageInfo { hasNextPage }
    }
  }
"#;

/// Categories with their members, so the baseline can tell real categories from the reserved
/// Default and Completed folders, which are never shared as categories.
const COMIC_CATEGORY_MEMBERSHIP_QUERY: &str = r#"
  query EpigraphV4ComicCategoryMembership($first: Int!, $offset: Int!) {
    categories(first: $first, offset: $offset) {
      nodes {
        id
        name
        order
        mangas {
          nodes { id sourceId url title inLibrary }
        }
      }
      pageInfo { hasNextPage }
    }
  }
"#;

const COMIC_CATEGORIES_QUERY: &str = r#"
  query EpigraphV4ComicCategories($first: Int!, $offset: Int!) {
    categories(first: $first, offset: $offset) {
      nodes { id name }
      pageInfo { hasNextPage }
    }
  }
"#;

const REMOVE_WORKS: &str = r#"
  mutation EpigraphV4RemoveComics($ids: [Int!]!) {
    updateMangas(input: { ids: $ids, patch: { inLibrary: false } }) { mangas { id inLibrary } }
  }
"#;

const COMIC_TRACKS_QUERY: &str = r#"
  query EpigraphV4ComicTracks($first: Int!, $offset: Int!) {
    trackRecords(first: $first, offset: $offset) {
      nodes { id mangaId trackerId }
      pageInfo { hasNextPage }
    }
  }
"#;

const UNBIND_TRACK: &str = r#"
  mutation EpigraphV4UnbindTracker($id: Int!) {
    unbindTrack(input: { recordId: $id, deleteRemoteTrack: false }) { trackRecord { id } }
  }
"#;

/// Returns the Suwayomi ids of the works it changed.
pub(super) async fn apply_direct_updates(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    records: &[&V4WireRecord],
) -> anyhow::Result<Vec<i64>> {
    let manga_nodes = read_nodes(
        state,
        session,
        COMIC_WORKS_QUERY,
        "mangas",
        WORK_PAGE_SIZE,
        json!({}),
    )
    .await?;
    let mut mangas = HashMap::new();
    for work in &manga_nodes {
        let (Some(id), Some(url), Some(source)) = (
            work["id"].as_i64(),
            work["url"].as_str(),
            scalar_text(&work["sourceId"]),
        ) else {
            continue;
        };
        mangas.entry(canonical_work_key(&source, url)).or_insert(id);
    }

    let mut removed = Vec::new();
    let mut chapters = BTreeMap::<i64, Vec<(&str, &V4WireRecord)>>::new();
    for record in records {
        match record.entity_type.as_str() {
            "comic.work" => {
                if let Some(&id) = mangas.get(&record.entity_key) {
                    removed.push(id);
                }
            }
            // A chapter's tombstone carries no reading state. Marking a chapter unread arrives as a
            // live record with `explicitResetHlc`.
            "comic.chapter" if record.deleted => {}
            "comic.chapter" => {
                let key = parent_key(record)?;
                match mangas.get(key) {
                    Some(&id) => chapters.entry(id).or_default().push((key, record)),
                    None => return Err(MissingComicTarget.into()),
                }
            }
            _ => {}
        }
    }
    for ids in removed.chunks(250) {
        let data = suwayomi_catalog::execute_graphql_document(
            state,
            session,
            REMOVE_WORKS,
            json!({ "ids": ids }),
            true,
        )
        .await
        .map_err(|_| anyhow::anyhow!("Suwayomi rejected V4 work membership update"))?;
        let actual = data
            .pointer("/updateMangas/mangas")
            .and_then(Value::as_array)
            .context("Suwayomi did not confirm work removal")?;
        ensure!(
            actual.len() == ids.len() && actual.iter().all(|work| work["inLibrary"] == false),
            "V4 work removal not confirmed"
        );
    }

    for group in chapters.keys().copied().collect::<Vec<_>>().chunks(100) {
        let nodes = read_nodes(
            state,
            session,
            COMIC_CHAPTERS_QUERY,
            "chapters",
            CHAPTER_PAGE_SIZE,
            json!({"ids":group}),
        )
        .await?;
        let mut by_manga = HashMap::<i64, Vec<&Value>>::new();
        for node in &nodes {
            if let Some(id) = node["mangaId"].as_i64() {
                by_manga.entry(id).or_default().push(node);
            }
        }
        let mut patches = BTreeMap::<(Option<bool>, Option<bool>, Option<i64>), Vec<i64>>::new();
        for manga_id in group {
            let local = by_manga
                .get(manga_id)
                .map(Vec::as_slice)
                .unwrap_or_default();
            let changes = &chapters[manga_id];
            let work_key = changes[0].0;
            let exact: HashMap<_, _> = local
                .iter()
                .rev()
                .filter_map(|node| {
                    Some((
                        canonical_chapter_key(work_key, node["url"].as_str()?),
                        *node,
                    ))
                })
                .collect();
            for &(_, record) in changes {
                let node = exact
                    .get(&record.entity_key)
                    .copied()
                    .or_else(|| chapter_by_number(local, &record.payload));
                let Some(node) = node else {
                    return Err(MissingComicTarget.into());
                };
                let id = node["id"]
                    .as_i64()
                    .context("Suwayomi chapter has no numeric id")?;
                let read = record.payload["isRead"].as_bool();
                let bookmark = record.payload["isBookmarked"].as_bool();
                // Suwayomi keeps lastPageRead within the chapter's pages. A chapter whose pages
                // are unknown (pageCount -1) can hold only page 0, so expect what it will store.
                let page = record.payload["lastPageRead"]
                    .as_i64()
                    .map(|page| page.clamp(0, last_page_read_limit(node)));
                let read = read.filter(|value| node["isRead"].as_bool() != Some(*value));
                let bookmark =
                    bookmark.filter(|value| node["isBookmarked"].as_bool() != Some(*value));
                let page = page.filter(|value| node["lastPageRead"].as_i64() != Some(*value));
                if read.is_some() || bookmark.is_some() || page.is_some() {
                    patches.entry((read, bookmark, page)).or_default().push(id);
                }
            }
        }
        for ((read, bookmark, page), ids) in patches {
            for ids in ids.chunks(suwayomi_commands::MAX_CHAPTER_IDS) {
                let result = suwayomi_commands::execute_internal_command(
                    state,
                    &session.profile_id,
                    CommandOperation::UpdateChaptersProgress,
                    json!({"ids":ids,"isRead":read,"isBookmarked":bookmark,"lastPageRead":page}),
                )
                .await
                .map_err(|_| anyhow::anyhow!("Suwayomi rejected V4 chapter progress"))?;
                let actual = result
                    .pointer("/updateChapters/chapters")
                    .and_then(Value::as_array)
                    .context("Suwayomi did not confirm V4 chapter progress")?;
                ensure!(
                    actual.len() == ids.len()
                        && actual.iter().all(|chapter| {
                            read.is_none_or(|value| chapter["isRead"] == value)
                                && bookmark.is_none_or(|value| chapter["isBookmarked"] == value)
                                && page.is_none_or(|value| chapter["lastPageRead"] == value)
                        }),
                    "Suwayomi did not apply V4 chapter progress"
                );
            }
        }
    }
    apply_relation_deletes(state, session, records, &mangas).await?;
    let mut touched = removed;
    touched.extend(chapters.keys().copied());
    touched.sort_unstable();
    touched.dedup();
    Ok(touched)
}

/// The highest `lastPageRead` Suwayomi stores for a chapter; unknown page counts allow only page 0.
fn last_page_read_limit(chapter: &Value) -> i64 {
    chapter["pageCount"]
        .as_i64()
        .filter(|count| *count > 0)
        .map_or(0, |count| count - 1)
}

fn chapter_by_number<'a>(chapters: &[&'a Value], fields: &Value) -> Option<&'a Value> {
    let number = fields["chapterNumber"]
        .as_f64()
        .filter(|value| *value >= 0.0)?;
    let scanlator = text(fields, "scanlator").unwrap_or_default();
    let mut candidates = chapters.iter().copied().filter(|chapter| {
        chapter["chapterNumber"]
            .as_f64()
            .is_some_and(|other| (other - number).abs() < 0.000_01)
            && text(chapter, "scanlator").unwrap_or_default() == scanlator
    });
    let found = candidates.next()?;
    candidates.next().is_none().then_some(found)
}

/// Folders an incoming tombstone may delete or unassign. Default and Completed belong to the
/// app on both sides, so a remote deletion never removes them or their members.
fn removable_categories(nodes: &[Value]) -> HashMap<String, i64> {
    nodes
        .iter()
        .filter_map(|node| {
            let id = node["id"].as_i64().filter(|id| *id > 0)?;
            let name = node["name"].as_str()?;
            (!is_reserved_category_name(name)).then(|| (name.trim().to_lowercase(), id))
        })
        .collect()
}

async fn apply_relation_deletes(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    records: &[&V4WireRecord],
    mangas: &HashMap<String, i64>,
) -> anyhow::Result<()> {
    let includes_folders = records.iter().any(|record| {
        record.deleted
            && matches!(
                record.entity_type.as_str(),
                "comic.category" | "comic.category_assignment"
            )
    });
    let mut categories = HashMap::new();
    let mut category_names = HashMap::new();
    if includes_folders {
        let persisted_categories: Vec<(String, String)> = sqlx::query_as(
            "SELECT entity_key, payload_json FROM v4_records WHERE profile_id = ? AND entity_type = 'comic.category'",
        )
        .bind(&session.profile_id)
        .fetch_all(&state.pool)
        .await?;
        for (entity_key, payload_json) in persisted_categories {
            if let Ok(payload) = serde_json::from_str::<Value>(&payload_json) {
                if let Some(name) = text(&payload, "name") {
                    category_names.insert(entity_key, name.trim().to_lowercase());
                }
            }
        }
        for record in records.iter().filter(|r| r.entity_type == "comic.category") {
            if let Some(name) = text(&record.payload, "name") {
                category_names.insert(record.entity_key.clone(), name.trim().to_lowercase());
            }
        }
        let nodes = read_nodes(
            state,
            session,
            COMIC_CATEGORIES_QUERY,
            "categories",
            100,
            json!({}),
        )
        .await?;
        categories = removable_categories(&nodes);
    }
    let mut trackers = HashMap::new();
    if records
        .iter()
        .any(|record| record.deleted && record.entity_type == "comic.tracking")
    {
        let nodes = read_nodes(
            state,
            session,
            COMIC_TRACKS_QUERY,
            "trackRecords",
            250,
            json!({}),
        )
        .await?;
        for node in nodes {
            if let (Some(id), Some(manga), Some(tracker)) = (
                node["id"].as_i64(),
                node["mangaId"].as_i64(),
                node["trackerId"].as_i64(),
            ) {
                trackers.insert((manga, tracker), id);
            }
        }
    }
    for record in records.iter().filter(|record| record.deleted) {
        let command = match record.entity_type.as_str() {
            "comic.category" => {
                let name = text(&record.payload, "name")
                    .map(|n| n.trim().to_lowercase())
                    .or_else(|| category_names.get(&record.entity_key).cloned())
                    .unwrap_or_else(|| record.entity_key.trim().to_lowercase());
                categories
                    .remove(&name)
                    .map(|id| (CommandOperation::DeleteCategory, json!({"id": id})))
            }
            "comic.category_assignment" => {
                let (work, folder) = record
                    .entity_key
                    .rsplit_once('|')
                    .context("Invalid V4 category assignment")?;
                let folder_name = category_names
                    .get(folder)
                    .cloned()
                    .unwrap_or_else(|| folder.trim().to_lowercase());
                mangas
                    .get(work)
                    .zip(categories.get(&folder_name))
                    .map(|(work, folder)| {
                        (
                            CommandOperation::UpdateMangaCategories,
                            json!({"mangaId": work, "addTo": [], "removeFrom": [folder]}),
                        )
                    })
            }
            "comic.tracking" => {
                let (work, tracker) = record
                    .entity_key
                    .rsplit_once('|')
                    .context("Invalid V4 tracker binding")?;
                let tracker = tracker.parse::<i64>().context("Invalid V4 tracker ID")?;
                if let Some(id) = mangas
                    .get(work)
                    .and_then(|work| trackers.get(&(*work, tracker)))
                {
                    let response = suwayomi_catalog::execute_graphql_document(
                        state,
                        session,
                        UNBIND_TRACK,
                        json!({"id":id}),
                        true,
                    )
                    .await
                    .map_err(|_| anyhow::anyhow!("Suwayomi rejected V4 tracker removal"))?;
                    ensure!(
                        response
                            .pointer("/unbindTrack/trackRecord/id")
                            .and_then(Value::as_i64)
                            == Some(*id),
                        "Suwayomi did not confirm V4 tracker removal"
                    );
                }
                None
            }
            "comic.history" => anyhow::bail!("Suwayomi GraphQL does not accept a history clear"),
            _ => None,
        };
        if let Some((operation, variables)) = command {
            suwayomi_commands::execute_internal_command(
                state,
                &session.profile_id,
                operation,
                variables,
            )
            .await
            .map_err(|_| anyhow::anyhow!("Suwayomi rejected V4 category removal"))?;
        }
    }
    Ok(())
}

fn scalar_text(value: &Value) -> Option<String> {
    match value {
        Value::String(value) => Some(value.clone()),
        Value::Number(value) => Some(value.to_string()),
        _ => None,
    }
}

/// Suwayomi sends 64-bit numbers as text.
fn whole_number(value: &Value) -> Option<i64> {
    value
        .as_i64()
        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
}

async fn read_nodes(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    query: &str,
    connection: &str,
    first: usize,
    mut variables: Value,
) -> anyhow::Result<Vec<Value>> {
    let mut nodes = Vec::new();
    variables["first"] = json!(first);
    loop {
        variables["offset"] = json!(nodes.len());
        let mut data = suwayomi_catalog::execute_graphql_document(
            state,
            session,
            query,
            variables.clone(),
            false,
        )
        .await
        .map_err(|_| anyhow::anyhow!("Suwayomi could not list V4 projection targets"))?;
        let connection = &mut data[connection];
        let next = connection
            .pointer("/pageInfo/hasNextPage")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let Value::Array(mut page) = connection["nodes"].take() else {
            anyhow::bail!("Invalid Suwayomi V4 projection response");
        };
        ensure!(
            !next || !page.is_empty(),
            "Suwayomi returned an empty intermediate page"
        );
        nodes.append(&mut page);
        if !next {
            return Ok(nodes);
        }
    }
}

pub(super) struct ComicRestore {
    pub works: Vec<ImportWork>,
    pub categories: Vec<ImportCategory>,
}

/// Suwayomi commits a restore work by work. A whole library takes seconds, so the desktop window is
/// told to read it again while it fills up instead of staying empty until the end.
async fn show_library_while<T>(profile_id: &str, restore: impl std::future::Future<Output = T>) -> T {
    let mut restore = std::pin::pin!(restore);
    let first = tokio::time::Instant::now() + RESTORE_SHOW_AFTER;
    let mut refresh = tokio::time::interval_at(first, RESTORE_SHOW_INTERVAL);
    refresh.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            biased;
            result = &mut restore => return result,
            _ = refresh.tick() => landed_works::record_projection(profile_id, "UpdateManga", &json!({})),
        }
    }
}

/// Restores the portable baseline through the Suwayomi API, less what a first upload already put
/// in place while it was arriving.
pub(super) async fn restore_comic_snapshot(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    records: &[V4WireRecord],
) -> anyhow::Result<()> {
    let mut landed = early_shelves()
        .shelves
        .remove(&session.profile_id)
        .unwrap_or_default()
        .landed;
    let mut plan = prepare_restore(records)?;
    leave_out_landed(&mut plan.works, &landed);
    if plan.works.is_empty() && plan.categories.is_empty() {
        return Ok(());
    }
    restore_missing(state, session, plan, &mut landed, usize::MAX)
        .await
        .map(|_| ())
}

/// Offline backup jobs for the works of a plan, a batch at a time and at most `batches`; whether
/// all of them are in. When many chapters come with works Suwayomi does not have yet, those works
/// are put on the shelf first, since nearly all the time goes into chapters.
async fn restore_missing(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    plan: ComicRestore,
    landed: &mut LandedWorks,
    batches: usize,
) -> anyhow::Result<bool> {
    let profile = &session.profile_id;
    let chapters: usize = plan.works.iter().map(|work| work.chapters.len()).sum();
    let on_shelf = plan.works.iter().all(|work| landed.contains_key(&landed_key(work)));
    if chapters >= RESTORE_WORKS_FIRST_CHAPTERS && !on_shelf {
        let shelf = shelf_only(&plan.works);
        show_library_while(profile, restore_batch(state, session, &shelf, &plan.categories)).await?;
        landed_works::record_projection(profile, "UpdateManga", &json!({}));
    }
    let ComicRestore { mut works, categories } = plan;
    show_library_while(profile, async {
        for _ in 0..batches {
            let batch = next_batch(&mut works, opened_works().of(profile).as_ref());
            restore_batch(state, session, &batch, &categories).await?;
            opened_works().note_landed(profile, &batch);
            landed.extend(batch.into_iter().map(|work| (landed_key(&work), work)));
            if works.is_empty() {
                return Ok(true);
            }
        }
        Ok(false)
    })
    .await
}

/// Takes the works to restore next: the one the user opened by itself, so it is there in a moment,
/// or else the first ones in line.
fn next_batch(works: &mut Vec<ImportWork>, opened: Option<&(String, String)>) -> Vec<ImportWork> {
    let opened = opened.and_then(|opened| {
        works
            .iter()
            .position(|work| landed_key(work) == *opened && !work.chapters.is_empty())
    });
    if let Some(position) = opened {
        return vec![works.remove(position)];
    }
    let mut chapters = 0;
    let end = works
        .iter()
        .position(|work| {
            chapters += work.chapters.len();
            chapters >= RESTORE_BATCH_CHAPTERS
        })
        .map_or(works.len(), |last| last + 1);
    works.drain(..end).collect()
}

async fn restore_batch(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    works: &[ImportWork],
    categories: &[ImportCategory],
) -> anyhow::Result<()> {
    restore_backup_confirmed(state, session, works, categories, true)
        .await
        .map_err(|_| anyhow::anyhow!("Suwayomi failed to restore the V4 comic baseline"))
}

/// The works with what the library shows of them. Chapters, history and trackers follow with the
/// full restore, which updates these same works.
fn shelf_only(works: &[ImportWork]) -> Vec<ImportWork> {
    works
        .iter()
        .map(|work| ImportWork {
            source_id: work.source_id.clone(),
            url: work.url.clone(),
            title: work.title.clone(),
            author: work.author.clone(),
            artist: work.artist.clone(),
            genre: work.genre.clone(),
            status: work.status.clone(),
            date_added: work.date_added,
            in_library: work.in_library,
            update_strategy: work.update_strategy.clone(),
            chapters: Vec::new(),
            category_orders: work.category_orders.clone(),
            history: None,
            tracking: Vec::new(),
        })
        .collect()
}

pub(super) fn prepare_restore(records: &[V4WireRecord]) -> anyhow::Result<ComicRestore> {
    let mut works = BTreeMap::new();
    let mut categories = records
        .iter()
        .filter(|record| {
            record.entity_type == "comic.category"
                && !record.deleted
                && !text(&record.payload, "name").is_some_and(is_reserved_category_name)
        })
        .collect::<Vec<_>>();
    categories.sort_by_key(|record| {
        (
            integer(&record.payload, "order"),
            record.entity_key.as_str(),
        )
    });
    let mut category_orders = HashMap::with_capacity(categories.len());
    let categories = categories
        .into_iter()
        .enumerate()
        .map(|(index, record)| -> anyhow::Result<ImportCategory> {
            let order = index as u64;
            category_orders.insert(record.entity_key.as_str(), order);
            Ok(ImportCategory {
                name: required_text(&record.payload, "name")?.to_owned(),
                order,
            })
        })
        .collect::<anyhow::Result<Vec<_>>>()?;
    for record in records
        .iter()
        .filter(|record| record.entity_type == "comic.work" && !record.deleted)
    {
        let fields = &record.payload;
        let source = required_text(fields, "sourceId")?;
        let url = text(fields, "url")
            .or_else(|| text(fields, "workUrl"))
            .context("V4 comic work is missing URL")?;
        ensure!(
            source.parse::<i64>().is_ok_and(|id| id != 0)
                && canonical_work_key(source, url) == record.entity_key,
            "Invalid V4 comic work identity"
        );
        works.insert(
            record.entity_key.as_str(),
            ImportWork {
                source_id: source.to_owned(),
                url: url.to_owned(),
                title: text(fields, "title").unwrap_or(url).to_owned(),
                artist: text(fields, "artist").map(str::to_owned),
                author: text(fields, "author").map(str::to_owned),
                genre: genres(fields),
                status: text(fields, "status").map(str::to_owned).or_else(|| {
                    let code = fields.get("status")?.as_u64()? as usize;
                    [
                        "UNKNOWN",
                        "ONGOING",
                        "COMPLETED",
                        "LICENSED",
                        "PUBLISHING_FINISHED",
                        "CANCELLED",
                        "ON_HIATUS",
                    ]
                    .get(code)
                    .map(|name| (*name).to_owned())
                }),
                date_added: integer(fields, "dateAdded"),
                in_library: Some(
                    fields
                        .get("favorite")
                        .and_then(Value::as_bool)
                        .unwrap_or(true),
                ),
                update_strategy: text(fields, "updateStrategy").map(str::to_owned),
                chapters: Vec::new(),
                category_orders: Vec::new(),
                history: None,
                tracking: Vec::new(),
            },
        );
    }

    let mut chapters = HashMap::new();
    for record in records
        .iter()
        .filter(|record| record.entity_type == "comic.chapter" && !record.deleted)
    {
        let fields = &record.payload;
        let work_key = parent_key(record)?;
        // A canonical snapshot can contain chapters of a tombstoned work.
        let Some(work) = works.get_mut(work_key) else {
            continue;
        };
        let url = text(fields, "url")
            .or_else(|| text(fields, "chapterUrl"))
            .context("V4 comic chapter is missing URL")?;
        ensure!(
            canonical_chapter_key(work_key, url) == record.entity_key,
            "Invalid V4 comic chapter identity"
        );
        chapters.insert(record.entity_key.as_str(), url);
        work.chapters.push(ImportChapter {
            url: url.to_owned(),
            name: text(fields, "name").unwrap_or(url).to_owned(),
            scanlator: text(fields, "scanlator").map(str::to_owned),
            is_read: fields
                .get("isRead")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            is_bookmarked: fields
                .get("isBookmarked")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            last_page_read: integer(fields, "lastPageRead"),
            fetched_at: integer(fields, "dateFetch"),
            upload_date: integer(fields, "dateUpload"),
            chapter_number: number(fields, "chapterNumber", -1.0),
            source_order: integer(fields, "sourceOrder"),
        });
    }
    for record in records.iter().filter(|record| !record.deleted) {
        let fields = &record.payload;
        match record.entity_type.as_str() {
            "comic.category_assignment" => {
                let category = required_text(fields, "categoryKey")?;
                if let (Some(work), Some(order)) = (
                    works.get_mut(parent_key(record)?),
                    category_orders.get(category),
                ) {
                    work.category_orders.push(*order);
                }
            }
            "comic.history" => {
                let key = required_text(fields, "chapterKey")?;
                if let (Some(work), Some(url)) =
                    (works.get_mut(record.entity_key.as_str()), chapters.get(key))
                {
                    work.history = Some(((*url).to_owned(), integer(fields, "lastReadAtMs")));
                }
            }
            "comic.tracking" => {
                if let Some(work) = works.get_mut(parent_key(record)?) {
                    work.tracking.push(ImportTracking {
                        tracker_id: positive_integer(fields, "trackerId"),
                        library_id: positive_integer(fields, "libraryId"),
                        remote_id: positive_integer(fields, "remoteId"),
                        title: text(fields, "title").unwrap_or(&work.title).to_owned(),
                        url: text(fields, "remoteUrl").unwrap_or_default().to_owned(),
                        last_chapter_read: number(fields, "lastChapterRead", 0.0),
                        total_chapters: positive_integer(fields, "totalChapters"),
                        score: number(fields, "score", 0.0),
                        status: positive_integer(fields, "status"),
                        start_date: positive_integer(fields, "startDate"),
                        finish_date: positive_integer(fields, "finishDate"),
                    });
                }
            }
            _ => {}
        }
    }

    Ok(ComicRestore {
        works: works.into_values().collect(),
        categories,
    })
}

fn parent_key(record: &V4WireRecord) -> anyhow::Result<&str> {
    let (key, _) = record
        .entity_key
        .rsplit_once('|')
        .context("V4 comic relation is missing an identity")?;
    if let Some(parent) = text(&record.payload, "workKey") {
        ensure!(
            key == parent,
            "V4 comic relation parent does not match its identity"
        );
    }
    Ok(key)
}

fn text<'a>(fields: &'a Value, key: &str) -> Option<&'a str> {
    fields
        .get(key)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
}

fn required_text<'a>(fields: &'a Value, key: &str) -> anyhow::Result<&'a str> {
    text(fields, key).with_context(|| format!("V4 comic is missing {key}"))
}

fn integer(fields: &Value, key: &str) -> i64 {
    fields
        .get(key)
        .and_then(|value| value.as_i64().or_else(|| value.as_str()?.parse().ok()))
        .unwrap_or(0)
}

fn positive_integer(fields: &Value, key: &str) -> u64 {
    fields
        .get(key)
        .and_then(|value| value.as_u64().or_else(|| value.as_str()?.parse().ok()))
        .unwrap_or(0)
}

fn number(fields: &Value, key: &str, default: f32) -> f32 {
    fields
        .get(key)
        .and_then(Value::as_f64)
        .map(|value| value as f32)
        .filter(|value| value.is_finite())
        .unwrap_or(default)
}

fn genres(fields: &Value) -> Vec<String> {
    match fields.get("genre") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
        Some(Value::String(items)) => items
            .split(',')
            .map(str::trim)
            .filter(|genre| !genre.is_empty())
            .map(str::to_owned)
            .collect(),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::syncd::v4::hlc::Hlc;
    use serde_json::json;

    #[test]
    fn baseline_and_catalog_retries_back_off_exponentially_up_to_cap() {
        let mut progress = ComicBaselineProgress::default();
        let t0 = Instant::now();
        progress.defer("main", t0);
        assert!(!progress.is_ready("main", t0 + Duration::from_secs(9)));
        assert!(progress.is_ready("main", t0 + Duration::from_secs(10)));

        progress.defer("main", t0);
        assert!(!progress.is_ready("main", t0 + Duration::from_secs(19)));
        assert!(progress.is_ready("main", t0 + Duration::from_secs(20)));

        for _ in 0..10 {
            progress.defer("main", t0);
        }
        assert!(!progress.is_ready("main", t0 + Duration::from_secs(299)));
        assert!(progress.is_ready("main", t0 + Duration::from_secs(300)));

        progress.defer_catalog_with_backoff("main", t0);
        assert!(progress.due_catalogs(t0 + Duration::from_secs(9)).is_empty());
        assert_eq!(progress.due_catalogs(t0 + Duration::from_secs(10)), vec!["main"]);

        progress.defer_catalog_with_backoff("main", t0);
        assert!(progress.due_catalogs(t0 + Duration::from_secs(19)).is_empty());
        assert_eq!(progress.due_catalogs(t0 + Duration::from_secs(20)), vec!["main"]);
    }

    #[test]
    fn comic_baseline_runs_again_after_a_bulk_import() {
        let mut progress = ComicBaselineProgress::default();
        progress.mark_done("main");
        assert!(!progress.is_ready("main", Instant::now()));
        progress.rearm("main");
        assert!(progress.is_ready("main", Instant::now()));
    }

    #[test]
    fn a_landed_projection_tells_the_desktop_window_what_changed() {
        let profile = "landing-wiring-profile";
        let before = landed_works::view(None);
        let count = applied_projection_count();

        record_landed_projection(profile, false, &[7, 9]);
        let chapters = landed_works::view(Some(before.sequence));
        let mut works = chapters
            .works
            .iter()
            .filter(|work| work.profile_id == profile)
            .map(|work| work.manga_id)
            .collect::<Vec<_>>();
        works.sort_unstable();
        assert_eq!(works, vec![7, 9]);
        assert!(applied_projection_count() > count);

        // A restore or membership change cannot name its works, so the window re-reads the library.
        record_landed_projection(profile, true, &[11]);
        let catalog = landed_works::view(Some(chapters.sequence));
        assert!(catalog.catalog_sequence > chapters.sequence);
        assert!(catalog.floor > chapters.sequence);
        assert!(!catalog
            .works
            .iter()
            .any(|work| work.profile_id == profile && work.manga_id == 11));
    }

    #[tokio::test]
    async fn a_long_restore_shows_the_library_while_it_fills_up() {
        let profile = "restore-in-progress";
        let before = landed_works::view(None).catalog_sequence;
        show_library_while(profile, tokio::time::sleep(RESTORE_SHOW_AFTER / 10)).await;
        // Other tests share the register, so only a lower bound can be asserted for the long one.
        show_library_while(profile, tokio::time::sleep(RESTORE_SHOW_AFTER + Duration::from_millis(200))).await;
        assert!(landed_works::view(None).catalog_sequence > before);
    }

    #[test]
    fn backup_plan_restores_bookmarks_history_tracking_and_category_zero() {
        let record = |kind: &str, key: &str, payload| V4WireRecord {
            server_seq: 1,
            domain: "comics".to_owned(),
            entity_type: kind.to_owned(),
            entity_key: key.to_owned(),
            hlc: Hlc::new(1, 0, "android"),
            origin_device_id: "android".to_owned(),
            deleted: false,
            payload,
            updated_at_ms: 1,
        };
        let records = [
            record(
                "comic.category_assignment",
                "123:/work|reading",
                json!({"workKey":"123:/work","categoryKey":"reading"}),
            ),
            record(
                "comic.history",
                "123:/work",
                json!({"chapterKey":"123:/work|/chap/1","lastReadAtMs":12345}),
            ),
            record(
                "comic.chapter",
                "123:/work|/chap/1",
                json!({"workKey":"123:/work", "url":"https://mirror.invalid/chap/1?style=list","isBookmarked":true}),
            ),
            record(
                "comic.tracking",
                "123:/work|2",
                json!({"workKey":"123:/work", "trackerId":2,"remoteId":3_000_000_000_u64}),
            ),
            record(
                "comic.category",
                "reading",
                json!({"name":"Reading","order":7}),
            ),
            record(
                "comic.work",
                "123:/work",
                json!({"sourceId":"123","url":"/work","title":"Example","status":1}),
            ),
        ];
        let plan = prepare_restore(&records).unwrap();
        assert_eq!(plan.categories[0].order, 0);
        assert_eq!(plan.categories[0].name, "Reading");
        let work = &plan.works[0];
        assert_eq!(work.status.as_deref(), Some("ONGOING"));
        assert_eq!(work.category_orders, [0]);
        assert!(!work.chapters[0].is_read);
        assert!(work.chapters[0].is_bookmarked);
        assert_eq!(work.history, Some((work.chapters[0].url.clone(), 12345)));
        assert_eq!(work.tracking[0].remote_id, 3_000_000_000);

        // The first of the two restores of a large library: on its shelves, nothing below it yet.
        let shelf = &shelf_only(&plan.works)[0];
        assert_eq!((&shelf.source_id, &shelf.url), (&work.source_id, &work.url));
        assert_eq!((&shelf.title, &shelf.status), (&work.title, &work.status));
        assert_eq!((shelf.in_library, &shelf.category_orders), (work.in_library, &work.category_orders));
        assert!(shelf.chapters.is_empty() && shelf.history.is_none() && shelf.tracking.is_empty());
    }

    #[test]
    fn a_restore_leaves_out_what_already_landed_and_starts_with_the_works_read_last() {
        let record = |entity_type: &str, entity_key: &str, payload: Value| V4WireRecord {
            server_seq: 1,
            domain: "comics".to_owned(),
            entity_type: entity_type.to_owned(),
            entity_key: entity_key.to_owned(),
            deleted: false,
            hlc: super::super::hlc::Hlc::new(1, 0, "phone"),
            origin_device_id: "phone".to_owned(),
            payload,
            updated_at_ms: 1,
        };
        let mut records = Vec::new();
        for (url, read_at) in [("/a", 0), ("/b", 10), ("/c", 20), ("/d", 30)] {
            let work = canonical_work_key("1", url);
            let chapter_url = format!("{url}/1");
            let chapter = canonical_chapter_key(&work, &chapter_url);
            records.push(record("comic.work", &work, json!({"sourceId":"1","url":url})));
            records.push(record("comic.chapter", &chapter, json!({"workKey":work,"url":chapter_url})));
            if read_at > 0 {
                records.push(record("comic.history", &work, json!({"chapterKey":chapter,"lastReadAtMs":read_at})));
            }
        }
        let urls = |works: &[ImportWork]| works.iter().map(|work| work.url.clone()).collect::<Vec<_>>();
        let mut landed: LandedWorks = prepare_restore(&records)
            .unwrap()
            .works
            .into_iter()
            .filter(|work| work.url == "/c" || work.url == "/b")
            .map(|work| (landed_key(&work), work))
            .collect();

        let mut works = prepare_restore(&records).unwrap().works;
        leave_out_landed(&mut works, &landed);
        assert_eq!(urls(&works), ["/d", "/a"]);

        // A chapter that arrived after its work was restored sends that work again.
        landed.values_mut().find(|work| work.url == "/b").unwrap().chapters.clear();
        let mut works = prepare_restore(&records).unwrap().works;
        leave_out_landed(&mut works, &landed);
        assert_eq!(urls(&works), ["/d", "/b", "/a"]);

        // The work the user opened goes next, alone, once its chapters are here.
        let opened = ("1".to_owned(), "/a".to_owned());
        assert_eq!(urls(&next_batch(&mut works, Some(&opened))), ["/a"]);
        assert_eq!(urls(&next_batch(&mut works.clone(), Some(&opened))), ["/d", "/b"]);
        works[1].chapters.clear();
        let opened = ("1".to_owned(), "/b".to_owned());
        assert_eq!(urls(&next_batch(&mut works.clone(), Some(&opened))), ["/d", "/b"]);

        // A big work closes its batch; the rest waits for the next one.
        let chapter = works[0].chapters[0].clone();
        works[0].chapters = vec![chapter; RESTORE_BATCH_CHAPTERS];
        assert_eq!(urls(&next_batch(&mut works, None)), ["/d"]);
        assert_eq!(urls(&next_batch(&mut works, None)), ["/b"]);
        assert!(next_batch(&mut works, None).is_empty());
    }

    #[test]
    fn restore_omits_completed_category_and_its_assignments() {
        let record = |kind: &str, key: &str, payload| V4WireRecord {
            server_seq: 1,
            domain: "comics".to_owned(),
            entity_type: kind.to_owned(),
            entity_key: key.to_owned(),
            hlc: Hlc::new(1, 0, "android"),
            origin_device_id: "android".to_owned(),
            deleted: false,
            payload,
            updated_at_ms: 1,
        };
        let plan = prepare_restore(&[
            record(
                "comic.category",
                "completed",
                json!({"name":"Completed","order":0}),
            ),
            record(
                "comic.category",
                "done",
                json!({"name":" cOmPlEtEd ","order":1}),
            ),
            record(
                "comic.category",
                "reading",
                json!({"name":"Reading","order":2}),
            ),
            record(
                "comic.work",
                "1:/book",
                json!({"sourceId":"1","url":"/book","title":"Book"}),
            ),
            record(
                "comic.category_assignment",
                "1:/book|completed",
                json!({"workKey":"1:/book","categoryKey":"completed"}),
            ),
            record(
                "comic.category_assignment",
                "1:/book|done",
                json!({"workKey":"1:/book","categoryKey":"done"}),
            ),
            record(
                "comic.category_assignment",
                "1:/book|reading",
                json!({"workKey":"1:/book","categoryKey":"reading"}),
            ),
        ])
        .unwrap();
        assert_eq!(plan.categories.len(), 1);
        assert_eq!(plan.categories[0].name, "Reading");
        assert_eq!(plan.works[0].category_orders, [0]);
    }

    #[test]
    fn remote_tombstones_never_target_default_or_completed() {
        let targets = removable_categories(&[
            json!({"id": 0, "name": "Default"}),
            json!({"id": 3, "name": "Completed"}),
            json!({"id": 4, "name": " default "}),
            json!({"id": 5, "name": "Reading"}),
        ]);
        assert_eq!(targets, HashMap::from([("reading".to_owned(), 5)]));
    }

    #[test]
    fn restore_omits_default_category_and_its_assignments() {
        let record = |kind: &str, key: &str, payload| V4WireRecord {
            server_seq: 1,
            domain: "comics".to_owned(),
            entity_type: kind.to_owned(),
            entity_key: key.to_owned(),
            hlc: Hlc::new(1, 0, "android"),
            origin_device_id: "android".to_owned(),
            deleted: false,
            payload,
            updated_at_ms: 1,
        };
        let plan = prepare_restore(&[
            record(
                "comic.category",
                "default",
                json!({"name":"Default","order":0}),
            ),
            record(
                "comic.category",
                "reading",
                json!({"name":"Reading","order":1}),
            ),
            record(
                "comic.work",
                "1:/book",
                json!({"sourceId":"1","url":"/book","title":"Book"}),
            ),
            record(
                "comic.category_assignment",
                "1:/book|default",
                json!({"workKey":"1:/book","categoryKey":"default"}),
            ),
        ])
        .unwrap();
        assert_eq!(plan.categories.len(), 1);
        assert_eq!(plan.categories[0].name, "Reading");
        assert!(plan.works[0].category_orders.is_empty());
    }

    #[test]
    fn plan_catalog_category_edits_captures_add_reorder_assignment_removal_and_exclusions() {
        let categories = vec![
            json!({
                "id": 0,
                "name": "Default",
                "order": 0,
                "mangas": { "nodes": [{ "sourceId": "1", "url": "/a", "inLibrary": true }] }
            }),
            json!({
                "id": 2,
                "name": "Completed",
                "order": 1,
                "mangas": { "nodes": [{ "sourceId": "1", "url": "/a", "inLibrary": true }] }
            }),
            json!({
                "id": 3,
                "name": "Action",
                "order": 2,
                "mangas": { "nodes": [{ "sourceId": "1", "url": "/a", "inLibrary": true }] }
            }),
        ];
        let library_works = vec![
            json!({ "sourceId": "1", "url": "/a" }),
            json!({ "sourceId": "1", "url": "/b" }),
        ];
        let existing_categories = vec![
            (
                "action".to_owned(),
                json!({ "name": "Action", "order": 1, "flags": 0 }).to_string(),
            ),
            (
                "removed".to_owned(),
                json!({ "name": "Removed", "order": 3, "flags": 0 }).to_string(),
            ),
            (
                "completed".to_owned(),
                json!({ "name": "Completed", "order": 4, "flags": 0 }).to_string(),
            ),
        ];
        let existing_assignments = vec![
            // /b is in library_works (moved to Default-only) -> should be tombstoned.
            (
                "1:/b|action".to_owned(),
                json!({ "workKey": "1:/b", "categoryKey": "action" }).to_string(),
            ),
            // /missing is NOT in library_works -> must NOT be tombstoned.
            (
                "1:/missing|action".to_owned(),
                json!({ "workKey": "1:/missing", "categoryKey": "action" }).to_string(),
            ),
            // Completed assignment -> must NOT be tombstoned.
            (
                "1:/a|completed".to_owned(),
                json!({ "workKey": "1:/a", "categoryKey": "completed" }).to_string(),
            ),
        ];

        let known_works = BTreeSet::from(["1:/b".to_owned()]);
        let edits = plan_catalog_category_edits(
            &categories,
            &library_works,
            &existing_categories,
            &existing_assignments,
            &known_works,
        );

        assert!(edits.iter().any(|(ty, key, payload, deleted)| {
            *ty == "comic.work" && key == "1:/a" && payload["favorite"] == true && !*deleted
        }));

        assert!(edits.iter().any(|(ty, key, payload, deleted)| {
            *ty == "comic.category" && key == "action" && payload["order"] == 2 && !*deleted
        }));
        assert!(edits.iter().any(|(ty, key, _, deleted)| {
            *ty == "comic.category" && key == "removed" && *deleted
        }));
        assert!(edits.iter().any(|(ty, key, payload, deleted)| {
            *ty == "comic.category_assignment"
                && key == "1:/a|action"
                && payload["workKey"] == "1:/a"
                && payload["categoryKey"] == "action"
                && !*deleted
        }));
        assert!(edits.iter().any(|(ty, key, _, deleted)| {
            *ty == "comic.category_assignment" && key == "1:/b|action" && *deleted
        }));
        assert!(!edits.iter().any(|(_, key, _, _)| {
            key == "default"
                || key == "completed"
                || key == "1:/missing|action"
                || key == "1:/a|completed"
        }));
    }

    #[test]
    fn catalog_snapshot_is_used_only_while_the_projection_stays_settled() {
        let settled = |seq| {
            Some(ProjectionProgress {
                applied: seq,
                target: seq,
            })
        };
        assert!(catalog_snapshot_is_current(None, None));
        assert!(catalog_snapshot_is_current(settled(5), settled(5)));
        // A phone commit between the snapshot and the write gate moves the target.
        assert!(!catalog_snapshot_is_current(
            settled(5),
            Some(ProjectionProgress {
                applied: 5,
                target: 6
            })
        ));
        // A first remote record for a profile that never projected.
        assert!(!catalog_snapshot_is_current(None, settled(1)));
        assert!(!catalog_snapshot_is_current(settled(5), settled(6)));
        assert!(!ProjectionProgress::settled(Some(ProjectionProgress {
            applied: 0,
            target: 3
        })));
    }

    #[test]
    fn a_desktop_rewind_wins_over_older_progress_from_the_phone() {
        use crate::syncd::v4::merge::{merge_record, StoredRecordState};
        let record = |payload: Value, hlc: Hlc| StoredRecordState {
            domain: "comics".into(),
            entity_type: "comic.chapter".into(),
            entity_key: "1:/work|/work/ch-1".into(),
            payload,
            deleted: false,
            hlc: hlc.clone(),
            origin_device_id: hlc.device_id,
        };
        let phone_read = record(
            json!({"isRead": true, "lastPageRead": 12}),
            Hlc::new(1_000, 0, "phone"),
        );
        let edit_hlc = Hlc::new(2_000, 7, LOCAL_DESKTOP_ORIGIN);

        // Marked unread on the desktop: the phone's older read must not come back.
        let mut unread = json!({"isRead": false, "lastPageRead": 0, "isBookmarked": false});
        stamp_desktop_reset(&mut unread, &phone_read.payload, &edit_hlc);
        assert_eq!(
            unread["explicitResetHlc"],
            json!({"tsMs": 2_000, "counter": 6, "deviceId": LOCAL_DESKTOP_ORIGIN})
        );
        let merged = merge_record(Some(&phone_read), record(unread, edit_hlc.clone())).state;
        assert_eq!(merged.payload["isRead"], false);
        assert_eq!(merged.payload["lastPageRead"], 0);

        // Moved back to an earlier page: that page is kept, not cleared to zero.
        let in_progress = record(
            json!({"isRead": false, "lastPageRead": 12}),
            Hlc::new(1_000, 0, "phone"),
        );
        let mut earlier = json!({"isRead": false, "lastPageRead": 3});
        stamp_desktop_reset(&mut earlier, &in_progress.payload, &edit_hlc);
        let merged = merge_record(Some(&in_progress), record(earlier, edit_hlc.clone())).state;
        assert_eq!(merged.payload["lastPageRead"], 3);
        assert_eq!(merged.payload["isRead"], false);

        // Rereading a read chapter from an earlier page keeps it read.
        let mut reread = json!({"isRead": true, "lastPageRead": 2});
        stamp_desktop_reset(&mut reread, &phone_read.payload, &edit_hlc);
        let merged = merge_record(Some(&phone_read), record(reread, edit_hlc.clone())).state;
        assert_eq!(merged.payload["isRead"], true);
        assert_eq!(merged.payload["lastPageRead"], 2);

        // Forward progress and bookmark-only edits carry no reset.
        for payload in [
            json!({"isRead": true, "lastPageRead": 20}),
            json!({"isRead": true, "lastPageRead": 12, "isBookmarked": true}),
        ] {
            let mut forward = payload;
            stamp_desktop_reset(&mut forward, &phone_read.payload, &edit_hlc);
            assert!(forward.get("explicitResetHlc").is_none());
        }
    }
}

#[cfg(test)]
mod baseline_plan_tests {
    use super::*;
    use serde_json::json;

    const SOURCE: &str = "100";

    fn work(id: i64, url: &str, title: &str, in_library: bool) -> Value {
        json!({ "id": id, "sourceId": SOURCE, "url": url, "title": title, "inLibrary": in_library })
    }

    fn category(id: i64, name: &str, order: i64, members: Vec<Value>) -> Value {
        json!({ "id": id, "name": name, "order": order, "mangas": { "nodes": members } })
    }

    fn chapter(
        id: i64,
        manga_id: i64,
        url: &str,
        read: bool,
        bookmarked: bool,
        page: i64,
    ) -> Value {
        json!({
            "id": id, "mangaId": manga_id, "url": url, "name": format!("Chapter {id}"),
            "chapterNumber": id, "scanlator": null,
            "isRead": read, "isBookmarked": bookmarked, "lastPageRead": page,
        })
    }

    fn store(
        planned: &[(&'static str, String, Value)],
    ) -> BTreeMap<(String, String), StoredComicRecord> {
        planned
            .iter()
            .map(|(entity_type, key, payload)| {
                (
                    ((*entity_type).to_owned(), key.clone()),
                    StoredComicRecord {
                        deleted: false,
                        payload: payload.clone(),
                    },
                )
            })
            .collect()
    }

    fn of_type<'a>(
        planned: &'a [(&'static str, String, Value)],
        entity_type: &str,
    ) -> Vec<&'a (&'static str, String, Value)> {
        planned
            .iter()
            .filter(|(kind, _, _)| *kind == entity_type)
            .collect()
    }

    fn key_of(url: &str) -> String {
        canonical_work_key(SOURCE, url)
    }

    #[test]
    fn default_only_and_completed_only_works_are_published_with_their_title() {
        let library = vec![
            work(1, "https://s/default-only", "Default Only", true),
            work(2, "https://s/completed-only", "Completed Only", true),
        ];
        let categories = vec![
            category(0, "Default", 0, vec![library[0].clone()]),
            category(-2, "Completed", 1, vec![library[1].clone()]),
        ];
        let planned = plan_comic_library_baseline(&library, &[], &categories, &BTreeMap::new());
        let works = of_type(&planned, "comic.work");
        assert_eq!(works.len(), 2);
        let default_only = works
            .iter()
            .find(|(_, key, _)| *key == key_of("https://s/default-only"))
            .unwrap();
        assert_eq!(default_only.2["title"], "Default Only");
        assert_eq!(default_only.2["favorite"], true);
        assert_eq!(default_only.2["sourceId"], SOURCE);
        assert_eq!(default_only.2["url"], "https://s/default-only");
        let completed_only = works
            .iter()
            .find(|(_, key, _)| *key == key_of("https://s/completed-only"))
            .unwrap();
        assert_eq!(completed_only.2["title"], "Completed Only");
        // Reserved folders are never shared as categories, and Default is not an assignment.
        assert!(of_type(&planned, "comic.category").is_empty());
        assert!(of_type(&planned, "comic.category_assignment").is_empty());
    }

    #[test]
    fn real_categories_and_their_memberships_are_published_once() {
        let library = vec![work(1, "https://s/a", "Alpha", true)];
        let categories = vec![
            category(0, "Default", 0, vec![library[0].clone()]),
            category(7, "  Reading ", 2, vec![library[0].clone()]),
        ];
        let planned = plan_comic_library_baseline(&library, &[], &categories, &BTreeMap::new());
        let real = of_type(&planned, "comic.category");
        assert_eq!(real.len(), 1);
        assert_eq!(real[0].1, "reading");
        assert_eq!(real[0].2["name"], "Reading");
        assert_eq!(real[0].2["order"], 2);
        let assignments = of_type(&planned, "comic.category_assignment");
        assert_eq!(assignments.len(), 1);
        assert_eq!(
            assignments[0].1,
            format!("{}|reading", key_of("https://s/a"))
        );
        assert_eq!(assignments[0].2["workKey"], key_of("https://s/a"));
        assert_eq!(assignments[0].2["categoryKey"], "reading");
    }

    #[test]
    fn a_second_run_plans_nothing_once_the_first_run_is_stored() {
        let library = vec![
            work(1, "https://s/a", "Alpha", true),
            work(2, "https://s/b", "Beta", true),
        ];
        let chapters = vec![
            chapter(11, 1, "https://s/a/1", true, false, 0),
            chapter(12, 1, "https://s/a/2", false, false, 7),
        ];
        let categories = vec![category(7, "Reading", 1, vec![library[0].clone()])];
        let first = plan_comic_library_baseline(&library, &chapters, &categories, &BTreeMap::new());
        assert!(!first.is_empty());
        let second = plan_comic_library_baseline(&library, &chapters, &categories, &store(&first));
        assert!(
            second.is_empty(),
            "stored records must not be emitted again: {second:?}"
        );
    }

    #[test]
    fn tombstoned_works_are_never_resurrected_with_their_memberships_or_chapters() {
        let library = vec![work(1, "https://s/gone", "Gone", true)];
        let categories = vec![category(7, "Reading", 1, vec![library[0].clone()])];
        let chapters = vec![chapter(11, 1, "https://s/gone/1", true, true, 4)];
        let mut stored = BTreeMap::new();
        stored.insert(
            ("comic.work".to_owned(), key_of("https://s/gone")),
            StoredComicRecord {
                deleted: true,
                payload: Value::Null,
            },
        );
        let planned = plan_comic_library_baseline(&library, &chapters, &categories, &stored);
        // The real category is still shared, but the tombstoned work, its membership and its
        // chapter progress never come back.
        assert!(of_type(&planned, "comic.work").is_empty(), "{planned:?}");
        assert!(
            of_type(&planned, "comic.category_assignment").is_empty(),
            "{planned:?}"
        );
        assert!(of_type(&planned, "comic.chapter").is_empty(), "{planned:?}");
    }

    #[test]
    fn a_stored_work_is_kept_and_its_membership_is_still_filled() {
        let library = vec![work(1, "https://s/a", "Alpha", true)];
        let categories = vec![category(7, "Reading", 1, vec![library[0].clone()])];
        let mut stored = BTreeMap::new();
        stored.insert(
            ("comic.work".to_owned(), key_of("https://s/a")),
            StoredComicRecord {
                deleted: false,
                payload: json!({ "title": "Core title" }),
            },
        );
        let planned = plan_comic_library_baseline(&library, &[], &categories, &stored);
        assert!(of_type(&planned, "comic.work").is_empty());
        assert_eq!(of_type(&planned, "comic.category").len(), 1);
        assert_eq!(of_type(&planned, "comic.category_assignment").len(), 1);
    }

    #[test]
    fn a_new_chapter_carries_its_place_and_dates_the_way_phones_count_them() {
        let library = vec![work(1, "https://s/a", "Alpha", true)];
        let mut chapters = Vec::new();
        for place in 1..=3 {
            let read = place != 2;
            let mut row = chapter(place, 1, &format!("https://s/a/{place}"), read, false, 0);
            row["sourceOrder"] = json!(place);
            row["fetchedAt"] = json!("1700000000");
            row["uploadDate"] = json!("1690000000000");
            chapters.push(row);
        }
        let planned = plan_comic_library_baseline(&library, &chapters, &[], &BTreeMap::new());
        let sent = of_type(&planned, "comic.chapter");
        // The unread one stays home, but still counts for the places of the others.
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[0].2["name"], "Chapter 1");
        assert_eq!(sent[0].2["sourceOrder"], 2);
        assert_eq!(sent[1].2["name"], "Chapter 3");
        assert_eq!(sent[1].2["sourceOrder"], 0);
        assert_eq!(sent[0].2["dateFetch"], 1_700_000_000_000_i64);
        assert_eq!(sent[0].2["dateUpload"], 1_690_000_000_000_i64);

        // Known already and read further here: only the progress goes out.
        let mut stored = store(&planned);
        for record in stored.values_mut() {
            if record.payload.get("isRead").is_some() {
                record.payload["isRead"] = json!(false);
            }
        }
        let again = plan_comic_library_baseline(&library, &chapters, &[], &stored);
        let again = of_type(&again, "comic.chapter");
        assert_eq!(again.len(), 2);
        assert!(again.iter().all(|(_, _, payload)| payload["isRead"] == true
            && payload.get("sourceOrder").is_none()
            && payload.get("dateFetch").is_none()));
    }

    #[test]
    fn chapter_progress_is_published_and_never_moves_backwards() {
        let library = vec![work(1, "https://s/a", "Alpha", true)];
        let work_key = key_of("https://s/a");
        let read_key = canonical_chapter_key(&work_key, "https://s/a/1");
        let ahead_key = canonical_chapter_key(&work_key, "https://s/a/2");
        let untouched_key = canonical_chapter_key(&work_key, "https://s/a/3");
        let chapters = vec![
            chapter(11, 1, "https://s/a/1", true, false, 0),
            // Core already holds further progress on this chapter: nothing is published.
            chapter(12, 1, "https://s/a/2", false, false, 5),
            chapter(13, 1, "https://s/a/3", false, false, 0),
        ];
        let mut stored = BTreeMap::new();
        stored.insert(
            ("comic.work".to_owned(), work_key.clone()),
            StoredComicRecord {
                deleted: false,
                payload: Value::Null,
            },
        );
        stored.insert(
            ("comic.chapter".to_owned(), ahead_key.clone()),
            StoredComicRecord {
                deleted: false,
                payload: json!({ "isRead": true, "isBookmarked": false, "lastPageRead": 9 }),
            },
        );
        let planned = plan_comic_library_baseline(&library, &chapters, &[], &stored);
        let published = of_type(&planned, "comic.chapter");
        assert_eq!(published.len(), 1, "{published:?}");
        assert_eq!(published[0].1, read_key);
        assert_eq!(published[0].2["isRead"], true);
        assert_eq!(published[0].2["workKey"], work_key);
        assert!(published
            .iter()
            .all(|(_, key, _)| *key != ahead_key && *key != untouched_key));
        assert!(published[0].2.get("explicitResetHlc").is_none());
    }

    #[test]
    fn a_chapter_with_a_stored_reset_or_tombstone_is_left_to_core() {
        let library = vec![work(1, "https://s/a", "Alpha", true)];
        let work_key = key_of("https://s/a");
        let reset_key = canonical_chapter_key(&work_key, "https://s/a/1");
        let tomb_key = canonical_chapter_key(&work_key, "https://s/a/2");
        let chapters = vec![
            chapter(11, 1, "https://s/a/1", true, false, 3),
            chapter(12, 1, "https://s/a/2", true, false, 3),
        ];
        let mut stored = BTreeMap::new();
        stored.insert(
            ("comic.work".to_owned(), work_key),
            StoredComicRecord {
                deleted: false,
                payload: Value::Null,
            },
        );
        stored.insert(
            ("comic.chapter".to_owned(), reset_key),
            StoredComicRecord {
                deleted: false,
                payload: json!({ "isRead": false, "lastPageRead": 0, "explicitResetHlc": "1" }),
            },
        );
        stored.insert(
            ("comic.chapter".to_owned(), tomb_key),
            StoredComicRecord {
                deleted: true,
                payload: Value::Null,
            },
        );
        let planned = plan_comic_library_baseline(&library, &chapters, &[], &stored);
        assert!(of_type(&planned, "comic.chapter").is_empty(), "{planned:?}");
    }

    #[test]
    fn scoped_restore_records_excludes_unrelated_works_and_chapters() {
        let work_a = key_of("https://s/a");
        let work_b = key_of("https://s/b");
        let rec = |entity_type: &str, entity_key: String, payload: Value| V4WireRecord {
            server_seq: 1,
            domain: "comics".to_owned(),
            entity_type: entity_type.to_owned(),
            entity_key,
            deleted: false,
            hlc: crate::syncd::v4::hlc::Hlc::new(1, 0, "dev"),
            origin_device_id: "phone".to_owned(),
            payload,
            updated_at_ms: 1,
        };
        let snapshot = vec![
            rec(
                "comic.work",
                work_a.clone(),
                json!({ "sourceId": "1", "url": "https://s/a" }),
            ),
            rec(
                "comic.chapter",
                canonical_chapter_key(&work_a, "https://s/a/1"),
                json!({ "workKey": work_a }),
            ),
            rec(
                "comic.work",
                work_b.clone(),
                json!({ "sourceId": "1", "url": "https://s/b" }),
            ),
            rec(
                "comic.chapter",
                canonical_chapter_key(&work_b, "https://s/b/1"),
                json!({ "workKey": work_b }),
            ),
            rec(
                "comic.category_assignment",
                format!("{work_a}|cat:1"),
                json!({ "workKey": work_a, "categoryKey": "cat:1" }),
            ),
            rec(
                "comic.category",
                "cat:1".to_owned(),
                json!({ "name": "Reading", "order": 0 }),
            ),
        ];
        let change_a = rec(
            "comic.work",
            work_a.clone(),
            json!({ "sourceId": "1", "url": "https://s/a" }),
        );
        let scoped = scoped_restore_records(snapshot, &[&change_a]).unwrap();
        assert_eq!(scoped.len(), 4);
        assert!(scoped.iter().any(|r| r.entity_type == "comic.category"));
        assert!(!scoped.iter().any(|r| r.entity_key.contains(&work_b)));
    }

    #[test]
    fn comic_extension_capture_schedule_waits_for_idle_fallback_and_backs_off_on_errors() {
        let mut schedule = ComicExtensionCaptureSchedule::default();
        let start = Instant::now();

        assert!(schedule.is_due("default", start));

        schedule.record_success("default", start);
        assert!(!schedule.is_due("default", start + Duration::from_secs(15)));
        assert!(!schedule.is_due("default", start + Duration::from_secs(599)));
        assert!(schedule.is_due("default", start + COMIC_EXTENSION_CAPTURE_INTERVAL));

        schedule.wake("default");
        assert!(schedule.is_due("default", start));

        schedule.record_failure("default", start);
        assert!(!schedule.is_due("default", start + Duration::from_secs(29)));
        assert!(schedule.is_due("default", start + Duration::from_secs(30)));

        schedule.record_failure("default", start);
        assert!(!schedule.is_due("default", start + Duration::from_secs(59)));
        assert!(schedule.is_due("default", start + Duration::from_secs(60)));

        for _ in 0..8 {
            schedule.record_failure("default", start);
        }
        assert!(!schedule.is_due("default", start + Duration::from_secs(599)));
        assert!(schedule.is_due("default", start + COMIC_EXTENSION_CAPTURE_INTERVAL));

        schedule.wake("default");
        assert!(schedule.is_due("default", start));
    }
}
