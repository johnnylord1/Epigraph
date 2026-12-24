//! Bidirectional Sync V4 adapter for Desktop Novels & Books stored in `library_sqlite`.
//!
//! Converts Desktop's SQLite-backed library documents (`novels.sqlite3` and `books.sqlite3`)
//! directly to and from canonical V4 records without JSON diffing or $O(N^2)$ scans.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use percent_encoding::percent_decode_str;
use serde_json::{json, Map, Value};

use super::db::{V4IncomingItem, V4WireRecord};
use super::hlc::{canonical_chapter_key, canonical_work_key, Hlc};

/// Exports a Desktop `novels` library document (as stored in `library_sqlite`) into canonical
/// V4 items (`novel.work`, `novel.chapter`, `novel.history`, and `novel.bookmark`).
pub fn export_desktop_novels_to_v4(
    doc: &Value,
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    let mut items = Vec::new();
    let mut counter: i64 = 0;
    let mut next_hlc = || {
        let hlc = Hlc::new(base_ts_ms.max(1), counter, device_id);
        counter += 1;
        hlc
    };

    // Works. Current Desktop entries keep plugin identity under `source`.
    let mut work_keys_by_local_id: HashMap<String, String> = HashMap::new();
    if let Some(entries) = doc
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| doc.get("novels").and_then(Value::as_array))
    {
        for novel in entries {
            let Some(plugin_id) = novel
                .get("source")
                .and_then(|source| source.get("pluginId"))
                .or_else(|| novel.get("pluginId"))
                .or_else(|| novel.get("sourceId"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let Some(url) = novel
                .get("path")
                .or_else(|| novel.get("url"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let work_key = canonical_work_key(plugin_id, url);
            if let Some(id) = novel.get("id").and_then(Value::as_str) {
                work_keys_by_local_id.insert(id.to_string(), work_key.clone());
            }
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "novels".to_string(),
                entity_type: "novel.work".to_string(),
                entity_key: work_key.clone(),
                deleted: false,
                hlc: next_hlc(),
                payload: json!({
                    "pluginId": plugin_id,
                "sourceLang": novel.get("source").and_then(|source| source.get("lang")).and_then(Value::as_str)
                    .or_else(|| novel.get("sourceLang").and_then(Value::as_str)).unwrap_or("en"),
                    "url": url,
                    "title": novel.get("title").or_else(|| novel.get("name")).and_then(Value::as_str).unwrap_or(""),
                    "author": novel.get("author"),
                    "description": novel.get("description").or_else(|| novel.get("summary")),
                    "genre": novel.get("tags").and_then(Value::as_array).map(|tags| tags.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", "))
                        .or_else(|| novel.get("genre").and_then(Value::as_str).map(str::to_owned)),
                    "coverUrl": novel.get("coverUrl").or_else(|| novel.get("cover")),
                    "favorite": novel.get("favorite").or_else(|| novel.get("inLibrary")).and_then(Value::as_bool).unwrap_or(true),
                    "dateAdded": novel.get("addedAt").or_else(|| novel.get("dateAdded")),
                    "updatedAtMs": novel.get("updatedAt"),
                    "status": novel.get("status"),
                    "chapterCount": novel.get("chapterCount"),
                }),
            });
        }
    }

    let progress_by_chapter_id: HashMap<String, &Value> = doc
        .get("progress")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            entry
                .get("chapterId")
                .and_then(Value::as_str)
                .map(|id| (id.to_owned(), entry))
        })
        .collect();
    let bookmarked_chapter_ids: HashSet<String> = doc
        .get("bookmarks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            entry
                .get("chapterId")
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .collect();

    // Chapters — Desktop stores `unread`; V4 stores its inverse, `isRead`.
    if let Some(chapters) = doc.get("chapters").and_then(Value::as_array) {
        for ch in chapters {
            let Some(novel_id) = ch.get("novelId").and_then(Value::as_str) else {
                continue;
            };
            let Some(work_key) = work_keys_by_local_id.get(novel_id) else {
                continue;
            };
            let Some(ch_url) = ch
                .get("path")
                .or_else(|| ch.get("url"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let ch_key = canonical_chapter_key(work_key, ch_url);
            let progress_entry = ch
                .get("id")
                .and_then(Value::as_str)
                .and_then(|id| progress_by_chapter_id.get(id).copied());
            let locator_fraction = progress_entry
                .and_then(|entry| entry.get("locator"))
                .and_then(Value::as_str)
                .filter(|locator| locator.starts_with("scroll:"))
                .and_then(|locator| locator.rsplit_once(':'))
                .and_then(|(_, fraction)| fraction.parse::<f64>().ok())
                .filter(|fraction| (0.0..=1.0).contains(fraction));
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "novels".to_string(),
                entity_type: "novel.chapter".to_string(),
                entity_key: ch_key,
                deleted: false,
                hlc: next_hlc(),
                payload: json!({
                    "workKey": work_key,
                    "url": ch_url,
                "name": ch.get("title").or_else(|| ch.get("name")).and_then(Value::as_str).unwrap_or(""),
                    "chapterNumber": ch.get("chapterNumber"),
                    "sourceOrder": ch.get("order").or_else(|| ch.get("position")).or_else(|| ch.get("sourceOrder")),
                "isRead": ch.get("unread").and_then(Value::as_bool).map(|unread| !unread)
                    .or_else(|| ch.get("isRead").or_else(|| ch.get("read")).and_then(Value::as_bool)).unwrap_or(false),
                    "isBookmarked": ch.get("isBookmarked").or_else(|| ch.get("bookmark")).and_then(Value::as_bool)
                        .or_else(|| ch.get("id").and_then(Value::as_str).map(|id| bookmarked_chapter_ids.contains(id))).unwrap_or(false),
                    "progressPercent": locator_fraction.or_else(|| {
                        ch.get("progress").or_else(|| ch.get("progressPercent"))
                            .or_else(|| progress_entry.and_then(|entry| entry.get("progressPercent")))
                            .and_then(Value::as_f64)
                    }),
                    "progressChapterTitle": progress_entry.and_then(|entry| entry.get("chapterTitle")),
                    "progressLocator": progress_entry.and_then(|entry| entry.get("locator")),
                    "progressUpdatedAtMs": progress_entry.and_then(|entry| entry.get("updatedAt")),
                    "dateUpload": ch.get("releaseTime").or_else(|| ch.get("dateUpload")),
                    "updatedAtMs": ch.get("updatedAt"),
                }),
            });
        }
    }

    let chapter_keys_by_id: HashMap<String, (String, String)> = doc
        .get("chapters")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|chapter| {
            let novel_id = chapter.get("novelId")?.as_str()?;
            let chapter_id = chapter.get("id")?.as_str()?;
            let path = chapter.get("path")?.as_str()?;
            Some((
                chapter_id.to_owned(),
                (
                    work_keys_by_local_id.get(novel_id)?.clone(),
                    path.to_owned(),
                ),
            ))
        })
        .collect();

    if let Some(entries) = doc.get("bookmarks").and_then(Value::as_array) {
        for entry in entries {
            let Some(novel_id) = entry.get("novelId").and_then(Value::as_str) else {
                continue;
            };
            let Some(work_key) = work_keys_by_local_id.get(novel_id) else {
                continue;
            };
            let chapter_id = entry.get("chapterId").and_then(Value::as_str);
            let chapter_key = chapter_id.and_then(|id| {
                chapter_keys_by_id
                    .get(id)
                    .map(|(work, path)| canonical_chapter_key(work, path))
                    .or_else(|| {
                        id.strip_prefix(&format!("{work_key}|"))
                            .map(|path| canonical_chapter_key(work_key, path))
                    })
            });
            let mut payload = entry.as_object().cloned().unwrap_or_default();
            payload.remove("novelId");
            payload.remove("chapterId");
            payload.insert("workKey".into(), json!(work_key));
            if let Some(chapter_key) = chapter_key.clone() {
                payload.insert("chapterKey".into(), json!(chapter_key));
            }
            let stable_child_id = entry
                .get("syncId")
                .and_then(Value::as_str)
                .map(str::to_owned)
                .unwrap_or_else(|| {
                    format!(
                        "{}|{}",
                        chapter_key.as_deref().unwrap_or(""),
                        entry.get("savedAt").and_then(Value::as_i64).unwrap_or(0)
                    )
                });
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "novels".to_string(),
                entity_type: "novel.bookmark".to_string(),
                entity_key: format!("{work_key}|{stable_child_id}"),
                deleted: false,
                hlc: next_hlc(),
                payload: Value::Object(payload),
            });
        }
    }

    // History is stored as per-read local rows; V4 stores a per-work envelope.
    if let Some(history) = doc.get("history").and_then(Value::as_array) {
        let mut by_work: BTreeMap<String, Vec<Value>> = BTreeMap::new();
        for entry in history {
            let Some(novel_id) = entry.get("novelId").and_then(Value::as_str) else {
                continue;
            };
            let Some(work_key) = work_keys_by_local_id.get(novel_id) else {
                continue;
            };
            let chapter_key = entry
                .get("chapterId")
                .and_then(Value::as_str)
                .and_then(|id| {
                    chapter_keys_by_id
                        .get(id)
                        .map(|(work, path)| canonical_chapter_key(work, path))
                        .or_else(|| {
                            id.strip_prefix(&format!("{work_key}|"))
                                .map(|path| canonical_chapter_key(work_key, path))
                        })
                })
                .or_else(|| {
                    entry
                        .get("chapterPath")
                        .or_else(|| entry.get("chapterUrl"))
                        .and_then(Value::as_str)
                        .map(|path| canonical_chapter_key(work_key, path))
                });
            let Some(ch_key) = chapter_key else { continue };
            by_work.entry(work_key.clone()).or_default().push(json!({
                "chapterKey": ch_key,
                "lastReadAtMs": entry.get("readAt").or_else(|| entry.get("lastReadAtMs")).and_then(Value::as_i64).unwrap_or(0),
                "historyId": entry.get("historyId"),
                "chapterTitle": entry.get("chapterTitle"),
                "locator": entry.get("locator"),
            }));
        }
        for (work_key, entries) in by_work {
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "novels".to_string(),
                entity_type: "novel.history".to_string(),
                entity_key: work_key.clone(),
                deleted: false,
                hlc: next_hlc(),
                payload: json!({
                    "workKey": work_key,
                    "historyEntries": entries,
                }),
            });
        }
    }

    items
}

/// Applies canonical V4 `novels` records directly into a Desktop novels document in $O(N)$ time
/// using hash indexes (zero quadratic scans).
pub fn apply_v4_records_to_desktop_novels(doc: &mut Value, records: &[V4WireRecord]) {
    let root = ensure_object(doc);

    let legacy_entries = root.get("entries").and_then(Value::as_array).is_none();
    // Index current persisted `entries`, with `novels` accepted only as a legacy input.
    let mut works_map: BTreeMap<String, Value> = BTreeMap::new();
    let mut local_id_to_work_key: HashMap<String, String> = HashMap::new();
    if let Some(existing) = root
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| root.get("novels").and_then(Value::as_array))
    {
        for novel in existing {
            if let (Some(pid), Some(url)) = (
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
            ) {
                let wk = canonical_work_key(pid, url);
                if let Some(id) = novel.get("id").and_then(Value::as_str) {
                    local_id_to_work_key.insert(id.to_string(), wk.clone());
                }
                works_map.insert(wk, novel.clone());
            }
        }
    }

    // Index existing chapters by canonical chapterKey -> Value.
    let mut chapters_map: BTreeMap<String, Value> = BTreeMap::new();
    let mut local_chapter_ids: HashMap<String, String> = HashMap::new();
    if let Some(existing) = root.get("chapters").and_then(Value::as_array) {
        for ch in existing {
            if let (Some(nid), Some(url)) = (
                ch.get("novelId").and_then(Value::as_str),
                ch.get("path")
                    .or_else(|| ch.get("url"))
                    .and_then(Value::as_str),
            ) {
                let wk = local_id_to_work_key
                    .get(nid)
                    .cloned()
                    .unwrap_or_else(|| nid.to_string());
                let ck = canonical_chapter_key(&wk, url);
                if let Some(id) = ch.get("id").and_then(Value::as_str) {
                    local_chapter_ids.insert(ck.clone(), id.to_owned());
                }
                chapters_map.insert(ck, ch.clone());
            }
        }
    }

    // Index existing history by workKey.
    let mut history_map: BTreeMap<String, Value> = BTreeMap::new();
    if let Some(existing) = root.get("history").and_then(Value::as_array) {
        for entry in existing {
            if let Some(nid) = entry.get("novelId").and_then(Value::as_str) {
                let wk = local_id_to_work_key
                    .get(nid)
                    .cloned()
                    .unwrap_or_else(|| nid.to_string());
                let key = entry
                    .get("historyId")
                    .and_then(Value::as_str)
                    .map(str::to_owned)
                    .unwrap_or_else(|| {
                        format!(
                            "{}|{}",
                            wk,
                            entry.get("chapterId").and_then(Value::as_str).unwrap_or("")
                        )
                    });
                history_map.insert(key, entry.clone());
            }
        }
    }

    let mut progress_map = root
        .get("progress")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            entry
                .get("novelId")
                .and_then(Value::as_str)
                .map(|id| (id.to_owned(), entry.clone()))
        })
        .collect::<BTreeMap<_, _>>();
    let original_progress_baseline: HashMap<String, (i64, bool)> = progress_map
        .iter()
        .map(|(novel_id, entry)| {
            let updated_at = entry
                .get("updatedAt")
                .and_then(Value::as_i64)
                .unwrap_or(i64::MIN);
            let has_locator = entry
                .get("locator")
                .and_then(Value::as_str)
                .is_some_and(|locator| !locator.trim().is_empty());
            (novel_id.clone(), (updated_at, has_locator))
        })
        .collect();
    let mut pre_scan_latest_history: HashMap<String, (i64, String)> = HashMap::new();
    for entry in history_map.values() {
        let Some(nid) = entry.get("novelId").and_then(Value::as_str) else {
            continue;
        };
        let wk = local_id_to_work_key
            .get(nid)
            .cloned()
            .unwrap_or_else(|| nid.to_string());
        let read_at = entry.get("readAt").and_then(Value::as_i64).unwrap_or(0);
        let ch_url = entry
            .get("chapterPath")
            .or_else(|| entry.get("chapterId"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let ck = if ch_url.starts_with(&format!("{wk}|")) {
            ch_url.to_owned()
        } else {
            canonical_chapter_key(&wk, ch_url)
        };
        let replace = pre_scan_latest_history
            .get(&wk)
            .is_none_or(|(prev_ts, _)| read_at >= *prev_ts);
        if replace {
            pre_scan_latest_history.insert(wk, (read_at, ck));
        }
    }
    for rec in records {
        if rec.entity_type == "novel.history" && !rec.deleted {
            if let Some(p) = rec.payload.as_object() {
                let wk = p
                    .get("workKey")
                    .and_then(Value::as_str)
                    .unwrap_or(&rec.entity_key);
                let top_read_at = p
                    .get("lastReadAtMs")
                    .and_then(Value::as_i64)
                    .unwrap_or(rec.updated_at_ms);
                if let Some(ck) = p.get("chapterKey").and_then(Value::as_str) {
                    let replace = pre_scan_latest_history
                        .get(wk)
                        .is_none_or(|(prev_ts, _)| top_read_at >= *prev_ts);
                    if replace {
                        pre_scan_latest_history.insert(wk.to_owned(), (top_read_at, ck.to_owned()));
                    }
                }
                if let Some(entries) = p.get("historyEntries").and_then(Value::as_array) {
                    for entry in entries {
                        let Some(ck) = entry.get("chapterKey").and_then(Value::as_str) else {
                            continue;
                        };
                        let read_at = entry
                            .get("lastReadAtMs")
                            .and_then(Value::as_i64)
                            .unwrap_or(top_read_at);
                        let replace = pre_scan_latest_history
                            .get(wk)
                            .is_none_or(|(prev_ts, _)| read_at >= *prev_ts);
                        if replace {
                            pre_scan_latest_history.insert(wk.to_owned(), (read_at, ck.to_owned()));
                        }
                    }
                }
            }
        }
    }
    let mut batch_progress_meta: HashMap<String, (bool, bool, bool, f64)> = HashMap::new();
    let mut bookmarks_map = BTreeMap::new();
    for entry in root
        .get("bookmarks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let key = entry
            .get("syncId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|id| !id.is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| format!("local:{}", novel_bookmark_fallback_id(entry)));
        bookmarks_map.insert(key, entry.clone());
    }

    let mut ordered = records
        .iter()
        .filter(|r| r.domain == "novels")
        .collect::<Vec<_>>();
    ordered.sort_by_key(|record| match record.entity_type.as_str() {
        "novel.work" => 0,
        "novel.chapter" => 1,
        _ => 2,
    });
    for rec in ordered {
        match rec.entity_type.as_str() {
            "novel.work" => {
                if rec.deleted {
                    works_map.remove(&rec.entity_key);
                } else {
                    let p = &rec.payload;
                    let mut obj = works_map
                        .get(&rec.entity_key)
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    obj.entry("id".to_string())
                        .or_insert_with(|| json!(rec.entity_key));
                    let mut source = obj
                        .get("source")
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    if let Some(v) = p.get("pluginId") {
                        source.insert("pluginId".into(), v.clone());
                    }
                    if let Some(v) = p.get("sourceLang") {
                        source.insert("lang".into(), v.clone());
                    }
                    obj.insert("source".into(), Value::Object(source));
                    if let Some(v) = p.get("url") {
                        obj.insert("path".into(), v.clone());
                    }
                    if let Some(v) = p.get("title") {
                        obj.insert("title".into(), v.clone());
                    }
                    if let Some(v) = p.get("author") {
                        obj.insert("author".into(), v.clone());
                    }
                    if let Some(v) = p.get("description") {
                        obj.insert("description".into(), v.clone());
                    }
                    if let Some(v) = p.get("status") {
                        obj.insert("status".into(), v.clone());
                    }
                    if let Some(v) = p.get("chapterCount") {
                        obj.insert("chapterCount".into(), v.clone());
                    }
                    if let Some(v) = p.get("genre") {
                        let tags = match v {
                            Value::Array(tags) => tags.clone(),
                            Value::String(value) => value
                                .split(',')
                                .map(str::trim)
                                .filter(|v| !v.is_empty())
                                .map(|v| json!(v))
                                .collect(),
                            _ => Vec::new(),
                        };
                        obj.insert("tags".into(), Value::Array(tags));
                    }
                    if let Some(v) = p.get("coverUrl") {
                        obj.insert("coverUrl".into(), v.clone());
                    }
                    if let Some(v) = p.get("dateAdded") {
                        obj.insert("addedAt".into(), v.clone());
                    }
                    obj.insert(
                        "updatedAt".into(),
                        p.get("updatedAtMs")
                            .cloned()
                            .unwrap_or(json!(rec.updated_at_ms)),
                    );
                    if let Some(id) = obj.get("id").and_then(Value::as_str) {
                        local_id_to_work_key.insert(id.to_owned(), rec.entity_key.clone());
                    }
                    works_map.insert(rec.entity_key.clone(), Value::Object(obj));
                }
            }
            "novel.chapter" => {
                if rec.deleted {
                    chapters_map.remove(&rec.entity_key);
                    if let Some(chapter_id) = local_chapter_ids.remove(&rec.entity_key) {
                        progress_map.retain(|_, progress| {
                            progress.get("chapterId").and_then(Value::as_str) != Some(&chapter_id)
                        });
                    }
                } else {
                    let p = &rec.payload;
                    let work_key = p
                        .get("workKey")
                        .and_then(Value::as_str)
                        .unwrap_or_else(|| rec.entity_key.split('|').next().unwrap_or_default());
                    let novel_id = works_map
                        .get(work_key)
                        .and_then(|w| w.get("id"))
                        .and_then(Value::as_str)
                        .unwrap_or(work_key)
                        .to_string();
                    let mut obj = chapters_map
                        .get(&rec.entity_key)
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    obj.entry("id".to_string())
                        .or_insert_with(|| json!(rec.entity_key));
                    obj.insert("novelId".into(), json!(novel_id));
                    if let Some(v) = p.get("url") {
                        obj.insert("path".into(), v.clone());
                    }
                    if let Some(v) = p.get("name") {
                        obj.insert("title".into(), v.clone());
                    }
                    if let Some(v) = p.get("chapterNumber") {
                        obj.insert("chapterNumber".into(), v.clone());
                    }
                    if let Some(v) = p.get("sourceOrder") {
                        obj.insert("order".into(), v.clone());
                    }
                    if let Some(v) = p.get("isRead") {
                        obj.insert("unread".into(), json!(!v.as_bool().unwrap_or(false)));
                    }
                    if let Some(v) = p.get("isBookmarked") {
                        obj.insert("isBookmarked".into(), v.clone());
                    }
                    if let Some(v) = p.get("progressPercent") {
                        obj.insert("progress".into(), v.clone());
                    }
                    if let Some(v) = p.get("dateUpload") {
                        obj.insert("releaseTime".into(), v.clone());
                    }
                    obj.insert(
                        "updatedAt".into(),
                        p.get("updatedAtMs")
                            .cloned()
                            .unwrap_or(json!(rec.updated_at_ms)),
                    );
                    chapters_map.insert(rec.entity_key.clone(), Value::Object(obj));
                    if let Some(id) = chapters_map
                        .get(&rec.entity_key)
                        .and_then(|ch| ch.get("id"))
                        .and_then(Value::as_str)
                    {
                        local_chapter_ids.insert(rec.entity_key.clone(), id.to_owned());
                        if let Some(progress_percent) = p
                            .get("progressPercent")
                            .and_then(Value::as_f64)
                            .filter(|value| value.is_finite() && (0.0..=1.0).contains(value))
                        {
                            let previous = progress_map.get(&novel_id);
                            let previous_updated = previous
                                .and_then(|value| value.get("updatedAt"))
                                .and_then(Value::as_i64)
                                .unwrap_or(i64::MIN);
                            let same_chapter = previous
                                .and_then(|value| value.get("chapterId"))
                                .and_then(Value::as_str)
                                == Some(id);
                            let progress_updated_at = p
                                .get("progressUpdatedAtMs")
                                .and_then(Value::as_i64)
                                .unwrap_or(rec.updated_at_ms);
                            let has_explicit_ts_or_locator = p
                                .get("progressUpdatedAtMs")
                                .and_then(Value::as_i64)
                                .is_some()
                                || p.get("progressLocator")
                                    .and_then(Value::as_str)
                                    .is_some_and(|s| !s.trim().is_empty());
                            let matches_history = pre_scan_latest_history
                                .get(work_key)
                                .is_some_and(|(_, ck)| ck == &rec.entity_key);
                            let is_actively_reading_unread =
                                !p.get("isRead").and_then(Value::as_bool).unwrap_or(false)
                                    && progress_percent > 0.0;
                            let chapter_number = p
                                .get("chapterNumber")
                                .and_then(Value::as_f64)
                                .unwrap_or(0.0);
                            let candidate_priority = (
                                has_explicit_ts_or_locator,
                                matches_history,
                                is_actively_reading_unread,
                                chapter_number,
                            );
                            let should_replace = if progress_updated_at > previous_updated {
                                true
                            } else if progress_updated_at == previous_updated {
                                if same_chapter || previous.is_none() {
                                    true
                                } else if let Some(prev_priority) =
                                    batch_progress_meta.get(&novel_id)
                                {
                                    candidate_priority > *prev_priority
                                } else {
                                    false
                                }
                            } else {
                                false
                            };
                            if (progress_percent > 0.0
                                || same_chapter
                                || p.get("progressUpdatedAtMs")
                                    .and_then(Value::as_i64)
                                    .is_some())
                                && should_replace
                            {
                                batch_progress_meta.insert(novel_id.clone(), candidate_priority);
                                progress_map.insert(novel_id.clone(), json!({
                                    "novelId": novel_id,
                                    "chapterId": id,
                                    "chapterTitle": p.get("progressChapterTitle").or_else(|| p.get("name")),
                                    "progressPercent": progress_percent,
                                    "locator": p.get("progressLocator").or_else(|| if same_chapter { previous.and_then(|value| value.get("locator")) } else { None }),
                                    "updatedAt": progress_updated_at,
                                }));
                            }
                        }
                    }
                }
            }
            "novel.history" => {
                if rec.deleted {
                    history_map.retain(|_, value| {
                        value
                            .get("novelId")
                            .and_then(Value::as_str)
                            .and_then(|id| local_id_to_work_key.get(id))
                            .is_none_or(|key| key != &rec.entity_key)
                    });
                } else {
                    let p = &rec.payload;
                    let novel_id = works_map
                        .get(&rec.entity_key)
                        .and_then(|w| w.get("id"))
                        .and_then(Value::as_str)
                        .unwrap_or(&rec.entity_key)
                        .to_string();
                    let visits = p
                        .get("historyEntries")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_else(|| vec![p.clone()]);
                    for visit in visits {
                        let chapter_key = visit
                            .get("chapterKey")
                            .and_then(Value::as_str)
                            .unwrap_or_default();
                        let chapter_id = local_chapter_ids.get(chapter_key).cloned();
                        let history_id = visit
                            .get("historyId")
                            .and_then(Value::as_str)
                            .map(str::to_owned)
                            .or_else(|| {
                                chapter_id.as_deref().and_then(|chapter_id| {
                                    history_map
                                        .iter()
                                        .find(|(_, row)| {
                                            row.get("novelId").and_then(Value::as_str)
                                                == Some(&novel_id)
                                                && row.get("chapterId").and_then(Value::as_str)
                                                    == Some(chapter_id)
                                        })
                                        .and_then(|(id, _)| Some(id.clone()))
                                })
                            })
                            .unwrap_or_else(|| format!("{}|{}", rec.entity_key, chapter_key));
                        history_map.insert(history_id.clone(), json!({
                            "novelId": novel_id, "chapterId": chapter_id,
                            "chapterTitle": visit.get("chapterTitle"), "locator": visit.get("locator"),
                            "historyId": history_id,
                            "readAt": visit.get("lastReadAtMs").and_then(Value::as_i64).unwrap_or_else(|| p.get("lastReadAtMs").and_then(Value::as_i64).unwrap_or(0)),
                        }));
                    }
                }
            }
            "novel.bookmark" => {
                if rec.deleted {
                    let suffix = rec
                        .entity_key
                        .split_once('|')
                        .map(|(_, id)| id)
                        .unwrap_or(&rec.entity_key);
                    bookmarks_map.remove(suffix);
                } else {
                    let p = &rec.payload;
                    let work_key = p
                        .get("workKey")
                        .and_then(Value::as_str)
                        .unwrap_or_else(|| rec.entity_key.split('|').next().unwrap_or_default());
                    let novel_id = works_map
                        .get(work_key)
                        .and_then(|w| w.get("id"))
                        .and_then(Value::as_str)
                        .unwrap_or(work_key);
                    let suffix = rec
                        .entity_key
                        .split_once('|')
                        .map(|(_, id)| id)
                        .unwrap_or(&rec.entity_key);
                    let sync_id = p
                        .get("syncId")
                        .and_then(Value::as_str)
                        .filter(|id| !id.is_empty())
                        .unwrap_or(suffix);
                    let chapter_key = p
                        .get("chapterKey")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    let chapter_id = local_chapter_ids.get(chapter_key).cloned();
                    let updated_at = p
                        .get("updatedAtMs")
                        .and_then(Value::as_i64)
                        .unwrap_or(rec.updated_at_ms);
                    let matched_local_key = bookmarks_map
                        .iter()
                        .find(|(key, row)| {
                            key.starts_with("local:")
                                && row.get("novelId").and_then(Value::as_str) == Some(novel_id)
                                && row.get("chapterId").and_then(Value::as_str)
                                    == chapter_id.as_deref()
                                && p.get("savedAt")
                                    .and_then(Value::as_i64)
                                    .is_none_or(|saved_at| {
                                        row.get("savedAt").and_then(Value::as_i64) == Some(saved_at)
                                    })
                        })
                        .map(|(key, _)| key.clone());
                    let mut bookmark = bookmarks_map
                        .remove(sync_id)
                        .or_else(|| {
                            matched_local_key
                                .as_ref()
                                .and_then(|key| bookmarks_map.remove(key))
                        })
                        .and_then(|value| value.as_object().cloned())
                        .unwrap_or_default();
                    bookmark.insert("novelId".into(), json!(novel_id));
                    bookmark.insert("chapterId".into(), json!(chapter_id));
                    for field in ["chapterTitle", "locator", "label"] {
                        if let Some(value) = p.get(field) {
                            bookmark.insert(field.into(), value.clone());
                        }
                    }
                    let saved_at = p
                        .get("savedAt")
                        .cloned()
                        .or_else(|| bookmark.get("savedAt").cloned())
                        .unwrap_or(json!(updated_at));
                    bookmark.insert("savedAt".into(), saved_at);
                    bookmark.insert("syncId".into(), json!(sync_id));
                    bookmarks_map.insert(sync_id.to_owned(), Value::Object(bookmark));
                }
            }
            _ => {}
        }
    }

    let mut latest_history_by_novel: BTreeMap<String, Value> = BTreeMap::new();
    for visit in history_map.values() {
        let Some(novel_id) = visit.get("novelId").and_then(Value::as_str) else {
            continue;
        };
        let read_at = visit.get("readAt").and_then(Value::as_i64).unwrap_or(0);
        let is_newer = latest_history_by_novel
            .get(novel_id)
            .and_then(|previous| previous.get("readAt"))
            .and_then(Value::as_i64)
            .is_none_or(|previous_read_at| read_at > previous_read_at);
        if is_newer {
            latest_history_by_novel.insert(novel_id.to_owned(), visit.clone());
        }
    }
    for (novel_id, visit) in latest_history_by_novel {
        let Some(chapter_id) = visit.get("chapterId").and_then(Value::as_str) else {
            continue;
        };
        let read_at = visit.get("readAt").and_then(Value::as_i64).unwrap_or(0);
        let previous = progress_map.get(&novel_id);
        let previous_updated_at = previous
            .and_then(|value| value.get("updatedAt"))
            .and_then(Value::as_i64)
            .unwrap_or(i64::MIN);
        let has_previous_locator = previous
            .and_then(|value| value.get("locator"))
            .and_then(Value::as_str)
            .is_some_and(|locator| !locator.trim().is_empty());
        let (orig_updated_at, orig_has_locator) = original_progress_baseline
            .get(&novel_id)
            .copied()
            .unwrap_or((i64::MIN, false));
        let batch_has_explicit = batch_progress_meta
            .get(&novel_id)
            .is_some_and(|(explicit, _, _, _)| *explicit);
        let previous_same_chapter = previous
            .and_then(|value| value.get("chapterId"))
            .and_then(Value::as_str)
            == Some(chapter_id);
        let genuinely_newer_preexisting = orig_has_locator && orig_updated_at >= read_at;
        let genuinely_newer_batch =
            has_previous_locator && batch_has_explicit && previous_updated_at >= read_at;
        if (previous_same_chapter && has_previous_locator)
            || genuinely_newer_preexisting
            || genuinely_newer_batch
        {
            continue;
        }
        let chapter_entry = chapters_map.values().find(|ch| {
            ch.get("novelId").and_then(Value::as_str) == Some(novel_id.as_str())
                && ch.get("id").and_then(Value::as_str) == Some(chapter_id)
        });
        let chapter_progress = chapter_entry
            .and_then(|ch| ch.get("progress"))
            .and_then(Value::as_f64)
            .filter(|v| v.is_finite() && *v > 0.0 && *v <= 1.0);
        if let Some(progress_percent) = chapter_progress
            .or_else(|| novel_overall_progress(&novel_id, chapter_id, &works_map, &chapters_map))
        {
            let chapter_title = visit
                .get("chapterTitle")
                .filter(|v| !v.is_null())
                .cloned()
                .or_else(|| {
                    chapter_entry
                        .and_then(|ch| ch.get("title").or_else(|| ch.get("name")))
                        .cloned()
                });
            let locator = visit
                .get("locator")
                .cloned()
                .or_else(|| {
                    previous
                        .filter(|value| {
                            value.get("chapterId").and_then(Value::as_str) == Some(chapter_id)
                        })
                        .and_then(|value| value.get("locator"))
                        .cloned()
                })
                .unwrap_or(Value::Null);
            progress_map.insert(
                novel_id.clone(),
                json!({
                    "novelId": novel_id,
                    "chapterId": chapter_id,
                    "chapterTitle": chapter_title,
                    "progressPercent": progress_percent,
                    "locator": locator,
                    "updatedAt": read_at,
                }),
            );
        }
    }
    for (novel_id, progress) in progress_map.iter_mut() {
        let has_locator = progress
            .get("locator")
            .and_then(Value::as_str)
            .is_some_and(|locator| !locator.trim().is_empty());
        if has_locator {
            continue;
        }
        let Some(chapter_id) = progress.get("chapterId").and_then(Value::as_str) else {
            continue;
        };
        if let Some(progress_percent) =
            novel_overall_progress(novel_id, chapter_id, &works_map, &chapters_map)
        {
            if let Some(fields) = progress.as_object_mut() {
                fields.insert("progressPercent".into(), json!(progress_percent));
            }
        }
    }

    let entries = works_map.into_values().collect::<Vec<_>>();
    root.remove("novels");
    root.insert("entries".into(), Value::Array(entries));
    root.insert(
        "chapters".into(),
        Value::Array(chapters_map.into_values().collect()),
    );
    root.insert(
        "history".into(),
        Value::Array(history_map.into_values().collect()),
    );
    root.insert(
        "progress".into(),
        Value::Array(progress_map.into_values().collect()),
    );
    root.insert(
        "bookmarks".into(),
        Value::Array(bookmarks_map.into_values().collect()),
    );
    root.entry("version").or_insert(json!(1));
    root.entry("updatedAtMs").or_insert(Value::Null);
    if legacy_entries {
        root.entry("scopeKey").or_insert(Value::Null);
    }
}

/// Exports a Desktop `books` library document into canonical V4 items (`book.work`, `book.progress`,
/// `book.bookmark`, `book.highlight`, `book.category`, `book.category_assignment`).
pub fn export_desktop_books_to_v4(
    doc: &Value,
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    let mut items = Vec::new();
    let mut counter: i64 = 0;
    let mut next_hlc = || {
        let hlc = Hlc::new(base_ts_ms.max(1), counter, device_id);
        counter += 1;
        hlc
    };

    let mut book_key_by_id: HashMap<String, String> = HashMap::new();
    if let Some(books) = doc.get("books").and_then(Value::as_array) {
        for book in books {
            let Some(sha) = book_sha(book) else {
                continue;
            };
            if let Some(id) = book.get("id").and_then(Value::as_str) {
                book_key_by_id.insert(id.to_string(), sha.clone());
            }
            let subtype = book
                .get("subtype")
                .and_then(Value::as_str)
                .unwrap_or("epub");
            let mime_type = book
                .get("mimeType")
                .and_then(Value::as_str)
                .map(str::to_owned)
                .unwrap_or_else(|| {
                    if subtype == "pdf" {
                        "application/pdf".to_string()
                    } else {
                        "application/epub+zip".to_string()
                    }
                });
            let cover_sha = book
                .get("coverAssetSha256")
                .and_then(Value::as_str)
                .filter(|sha| is_lower_sha256(sha));
            let cover_size = book
                .get("coverAssetByteSize")
                .and_then(Value::as_i64)
                .filter(|size| (1..=8_388_608).contains(size));
            let cover_mime = book
                .get("coverAssetMimeType")
                .and_then(Value::as_str)
                .filter(|mime| matches!(*mime, "image/png" | "image/webp" | "image/jpeg"));
            let mut payload = json!({
                "title": book.get("title").and_then(Value::as_str).unwrap_or(""),
                "author": book.get("author"),
                "description": book.get("description"),
                "subtype": subtype,
                "fileSha256": sha,
                "byteSize": book.get("byteSize"),
                "mimeType": mime_type,
                "pageCount": book.get("pageCount"),
                "createdAtMs": book.get("createdAt"),
                "updatedAtMs": book.get("updatedAt"),
                "hasCover": book.get("hasCover"),
            });
            if let (Some(sha), Some(size), Some(mime)) = (cover_sha, cover_size, cover_mime) {
                let fields = payload.as_object_mut().expect("work payload is an object");
                fields.insert("coverSha256".into(), json!(sha));
                fields.insert("coverByteSize".into(), json!(size));
                fields.insert("coverMimeType".into(), json!(mime));
            }
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "books".to_string(),
                entity_type: "book.work".to_string(),
                entity_key: sha.clone(),
                deleted: false,
                hlc: next_hlc(),
                payload,
            });
        }
    }

    if let Some(progress_rows) = doc.get("bookProgress").and_then(Value::as_array) {
        for progress in progress_rows {
            let Some(book_id) = progress.get("bookId").and_then(Value::as_str) else {
                continue;
            };
            let Some(book_key) = book_key_by_id.get(book_id) else {
                continue;
            };
            let Some(book) = doc
                .get("books")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .find(|book| book.get("id").and_then(Value::as_str) == Some(book_id))
            else {
                continue;
            };
            let locator = reader_locator_from_desktop(progress, book_id, Some(book));
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "books".into(),
                entity_type: "book.progress".into(),
                entity_key: book_key.clone(),
                deleted: false,
                hlc: next_hlc(),
                payload: json!({
                    "locator": locator,
                    "progressPercent": progress.get("progressPercent"),
                    "lastReadAtMs": progress.get("lastReadAt"),
                    "sectionLabel": progress.get("sectionLabel"),
                }),
            });
        }
    }

    if let Some(categories) = doc.get("booksCategories").and_then(Value::as_array) {
        for (index, category) in categories.iter().enumerate() {
            let Some(name) = category
                .get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|v| !v.is_empty())
            else {
                continue;
            };
            let key = name.to_ascii_lowercase();
            items.push(V4IncomingItem {
                client_mutation_id: None, domain: "books".into(), entity_type: "book.category".into(),
                entity_key: key, deleted: false, hlc: next_hlc(),
                payload: json!({ "name": name, "order": category.get("order").and_then(Value::as_i64).unwrap_or(index as i64) }),
            });
        }
    }

    let mut category_key_by_id = HashMap::new();
    if let Some(categories) = doc.get("booksCategories").and_then(Value::as_array) {
        for category in categories {
            if let (Some(id), Some(name)) = (
                category.get("id").and_then(Value::as_str),
                category.get("name").and_then(Value::as_str),
            ) {
                category_key_by_id.insert(id.to_owned(), name.trim().to_ascii_lowercase());
            }
        }
    }
    if let Some(assignments) = doc
        .get("booksCategoryAssignments")
        .and_then(Value::as_object)
    {
        for (book_id, category_ids) in assignments {
            let Some(book_key) = book_key_by_id.get(book_id) else {
                continue;
            };
            for category_id in category_ids
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                let Some(category_key) = category_key_by_id.get(category_id) else {
                    continue;
                };
                items.push(V4IncomingItem {
                    client_mutation_id: None,
                    domain: "books".into(),
                    entity_type: "book.category_assignment".into(),
                    entity_key: format!("{book_key}|{category_key}"),
                    deleted: false,
                    hlc: next_hlc(),
                    payload: json!({ "categoryKey": category_key }),
                });
            }
        }
    }

    if let Some(highlights) = doc.get("bookHighlights").and_then(Value::as_array) {
        for hl in highlights {
            let Some(book_id) = hl.get("bookId").and_then(Value::as_str) else {
                continue;
            };
            let Some(hl_id) = hl.get("highlightId").and_then(Value::as_str) else {
                continue;
            };
            let Some(book_key) = book_key_by_id.get(book_id) else {
                continue;
            };
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "books".to_string(),
                entity_type: "book.highlight".to_string(),
                entity_key: format!("{book_key}|{hl_id}"),
                deleted: false,
                hlc: next_hlc(),
                payload: json!({
                    "startLocator": hl.get("startLocatorJson"), "endLocator": hl.get("endLocatorJson"),
                    "selectedText": hl.get("selectedText"), "colorArgb": hl.get("colorArgb"), "note": hl.get("note"),
                    "createdAtMs": hl.get("createdAtMs"), "updatedAtMs": hl.get("updatedAtMs"),
                }),
            });
        }
    }

    if let Some(bookmarks) = doc.get("bookBookmarks").and_then(Value::as_array) {
        for bm in bookmarks {
            let Some(book_id) = bm.get("bookId").and_then(Value::as_str) else {
                continue;
            };
            let Some(book_key) = book_key_by_id.get(book_id) else {
                continue;
            };
            let bm_id = book_bookmark_id(bm);
            let book = doc
                .get("books")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .find(|book| book.get("id").and_then(Value::as_str) == Some(book_id));
            let locator = reader_locator_from_desktop(bm, book_id, book);
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "books".to_string(),
                entity_type: "book.bookmark".to_string(),
                entity_key: format!("{book_key}|{bm_id}"),
                deleted: false,
                hlc: next_hlc(),
                payload: json!({
                    "locator": locator, "label": bm.get("label"), "note": bm.get("note"),
                    "createdAtMs": bm.get("createdAtMs").or_else(|| bm.get("savedAt")),
                    "updatedAtMs": bm.get("updatedAtMs").or_else(|| bm.get("savedAt")),
                }),
            });
        }
    }

    items
}

/// Exports the novel assignments stored beside the imported-book categories. The shared category
/// name is the stable V4 key; a receiving Desktop maps it to its existing local category ID.
pub fn export_desktop_novel_category_items(
    books_doc: &Value,
    novels_doc: &Value,
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    let mut counter = 0_i64;
    let mut items = Vec::new();
    let categories = books_doc.get("booksCategories").and_then(Value::as_array);
    let mut category_key_by_id = HashMap::new();
    if let Some(categories) = categories {
        for (index, category) in categories.iter().enumerate() {
            let Some(name) = category
                .get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|name| !name.is_empty())
            else {
                continue;
            };
            let key = name.to_ascii_lowercase();
            if let Some(id) = category.get("id").and_then(Value::as_str) {
                category_key_by_id.insert(id.to_owned(), key.clone());
            }
            items.push(V4IncomingItem {
                client_mutation_id: None,
                domain: "novels".into(),
                entity_type: "novel.category".into(),
                entity_key: key,
                deleted: false,
                hlc: Hlc::new(base_ts_ms.max(1), counter, device_id),
                payload: json!({ "name": name, "order": category.get("order").and_then(Value::as_i64).unwrap_or(index as i64) }),
            });
            counter += 1;
        }
    }

    let entries = novels_doc
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| novels_doc.get("novels").and_then(Value::as_array));
    let mut work_key_by_local_id = HashMap::new();
    let mut known_work_keys = HashSet::new();
    if let Some(entries) = entries {
        for novel in entries {
            let source = novel.get("source");
            let plugin_id = source
                .and_then(|source| source.get("pluginId"))
                .or_else(|| novel.get("pluginId"))
                .or_else(|| novel.get("sourceId"))
                .and_then(Value::as_str);
            let url = novel
                .get("path")
                .or_else(|| novel.get("url"))
                .and_then(Value::as_str);
            if let (Some(id), Some(plugin_id), Some(url)) =
                (novel.get("id").and_then(Value::as_str), plugin_id, url)
            {
                let work_key = canonical_work_key(plugin_id, url);
                work_key_by_local_id.insert(id.to_owned(), work_key.clone());
                known_work_keys.insert(work_key);
            }
        }
    }
    let mut assignment_keys = BTreeSet::new();
    if let Some(assignments) = books_doc
        .get("booksCategoryAssignments")
        .and_then(Value::as_object)
    {
        for (local_novel_id, category_ids) in assignments {
            let Some(work_key) = work_key_by_local_id
                .get(local_novel_id)
                .or_else(|| {
                    known_work_keys
                        .contains(local_novel_id)
                        .then_some(local_novel_id)
                })
                .or_else(|| {
                    known_work_keys
                        .iter()
                        .find(|work_key| legacy_novel_id_matches_work_key(local_novel_id, work_key))
                })
            else {
                continue;
            };
            for category_key in category_ids
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .filter_map(|id| category_key_by_id.get(id))
            {
                assignment_keys.insert((work_key.clone(), category_key.clone()));
            }
        }
    }
    for (work_key, category_key) in assignment_keys {
        items.push(V4IncomingItem {
            client_mutation_id: None,
            domain: "novels".into(),
            entity_type: "novel.category_assignment".into(),
            entity_key: format!("{work_key}|{category_key}"),
            deleted: false,
            hlc: Hlc::new(base_ts_ms.max(1), counter, device_id),
            payload: json!({ "categoryKey": category_key }),
        });
        counter += 1;
    }
    items
}

fn legacy_novel_id_matches_work_key(local_id: &str, work_key: &str) -> bool {
    let Some((plugin_id, _)) = work_key.split_once(':') else {
        return false;
    };
    let Some(encoded_path) = local_id.strip_prefix(&format!("novel:{plugin_id}:")) else {
        return false;
    };
    let Ok(path) = percent_decode_str(encoded_path).decode_utf8() else {
        return false;
    };
    canonical_work_key(plugin_id, &path) == work_key
}

/// Applies novel category records to the shared Desktop category list and assignments, retaining
/// existing category IDs so imported books and novels continue to share the same category.
pub fn apply_v4_novel_categories_to_desktop_books(
    books_doc: &mut Value,
    novels_doc: &Value,
    records: &[V4WireRecord],
) -> bool {
    let mut changed = reconcile_desktop_novel_category_assignment_ids(books_doc, novels_doc);
    let root = ensure_object(books_doc);
    let mut category_ids = HashMap::new();
    {
        let categories = root.entry("booksCategories").or_insert_with(|| json!([]));
        if !categories.is_array() {
            *categories = json!([]);
        }
        let categories = categories.as_array_mut().expect("categories array");
        for record in records.iter().filter(|record| {
            record.domain == "novels" && record.entity_type == "novel.category" && !record.deleted
        }) {
            let name = record
                .payload
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(record.entity_key.as_str())
                .trim();
            if name.is_empty() {
                continue;
            }
            let key = record.entity_key.to_ascii_lowercase();
            let existing = categories.iter_mut().find(|category| {
                category
                    .get("name")
                    .and_then(Value::as_str)
                    .is_some_and(|existing| existing.trim().eq_ignore_ascii_case(name))
            });
            let id = if let Some(category) = existing {
                let id = category
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or(&key)
                    .to_owned();
                if let Some(order) = record.payload.get("order") {
                    if category.get("order") != Some(order) {
                        category["order"] = order.clone();
                        changed = true;
                    }
                }
                id
            } else {
                let order = record
                    .payload
                    .get("order")
                    .cloned()
                    .unwrap_or(json!(categories.len()));
                categories.push(json!({ "id": key, "name": name, "order": order }));
                changed = true;
                key.clone()
            };
            category_ids.insert(key, id.clone());
            category_ids.insert(name.to_ascii_lowercase(), id);
        }
        for category in categories.iter() {
            if let (Some(name), Some(id)) = (
                category.get("name").and_then(Value::as_str),
                category.get("id").and_then(Value::as_str),
            ) {
                category_ids.insert(name.trim().to_ascii_lowercase(), id.to_owned());
            }
        }
    }

    // Novel tombstones do not own the shared category row: a same-named book category may still
    // use it. Per-novel assignment tombstones below remove only the novel membership; book
    // category records remain authoritative for deleting the shared row.

    let mut local_id_by_work_key = HashMap::new();
    if let Some(entries) = novels_doc
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| novels_doc.get("novels").and_then(Value::as_array))
    {
        for novel in entries {
            let source = novel.get("source");
            let plugin_id = source
                .and_then(|source| source.get("pluginId"))
                .or_else(|| novel.get("pluginId"))
                .or_else(|| novel.get("sourceId"))
                .and_then(Value::as_str);
            let url = novel
                .get("path")
                .or_else(|| novel.get("url"))
                .and_then(Value::as_str);
            if let (Some(id), Some(plugin_id), Some(url)) =
                (novel.get("id").and_then(Value::as_str), plugin_id, url)
            {
                local_id_by_work_key.insert(canonical_work_key(plugin_id, url), id.to_owned());
            }
        }
    }
    let assignments = root
        .entry("booksCategoryAssignments")
        .or_insert_with(|| json!({}));
    if !assignments.is_object() {
        *assignments = json!({});
    }
    let assignments = assignments.as_object_mut().expect("assignments object");
    for record in records.iter().filter(|record| {
        record.domain == "novels" && record.entity_type == "novel.category_assignment"
    }) {
        let Some((work_key, fallback_category_key)) = record.entity_key.split_once('|') else {
            continue;
        };
        let Some(local_id) = local_id_by_work_key.get(work_key) else {
            continue;
        };
        let category_key = record
            .payload
            .get("categoryKey")
            .and_then(Value::as_str)
            .unwrap_or(fallback_category_key)
            .to_ascii_lowercase();
        let Some(category_id) = category_ids.get(&category_key).cloned() else {
            continue;
        };
        let ids = assignments
            .entry(local_id.clone())
            .or_insert_with(|| json!([]));
        if !ids.is_array() {
            *ids = json!([]);
        }
        let ids = ids.as_array_mut().expect("category assignment array");
        let had_id = ids.iter().any(|id| id.as_str() == Some(&category_id));
        if record.deleted {
            let before = ids.len();
            ids.retain(|id| id.as_str() != Some(&category_id));
            changed |= before != ids.len();
        } else if !had_id {
            ids.push(json!(category_id));
            changed = true;
        }
    }
    changed
}

/// Re-keys novel category assignments that use a canonical work key or a legacy local ID to the
/// current novel entry ID. Matching is by the portable plugin/path identity, and category IDs are
/// unioned so running this repair repeatedly is safe.
pub fn reconcile_desktop_novel_category_assignment_ids(
    books_doc: &mut Value,
    novels_doc: &Value,
) -> bool {
    let Some(entries) = novels_doc
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| novels_doc.get("novels").and_then(Value::as_array))
    else {
        return false;
    };
    let mut target_id_by_work_key = HashMap::new();
    let mut aliases_by_work_key: HashMap<String, BTreeSet<String>> = HashMap::new();
    let mut ambiguous_work_keys = HashSet::new();
    for novel in entries {
        let plugin_id = novel
            .get("source")
            .and_then(|source| source.get("pluginId"))
            .or_else(|| novel.get("pluginId"))
            .or_else(|| novel.get("sourceId"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty());
        let path = novel
            .get("path")
            .or_else(|| novel.get("url"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty());
        let id = novel
            .get("id")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty());
        let (Some(plugin_id), Some(path), Some(id)) = (plugin_id, path, id) else {
            continue;
        };
        let work_key = canonical_work_key(plugin_id, path);
        // Ambiguous duplicate entries are deliberately not repaired.
        if ambiguous_work_keys.contains(&work_key) {
            continue;
        }
        if target_id_by_work_key.contains_key(&work_key) {
            target_id_by_work_key.remove(&work_key);
            aliases_by_work_key.remove(&work_key);
            ambiguous_work_keys.insert(work_key);
            continue;
        }
        target_id_by_work_key.insert(work_key.clone(), id.to_owned());
        aliases_by_work_key
            .entry(work_key.clone())
            .or_default()
            .extend([work_key, id.to_owned()]);
    }

    if let Some(assignments) = books_doc
        .get("booksCategoryAssignments")
        .and_then(Value::as_object)
    {
        for work_key in target_id_by_work_key.keys() {
            if let Some(aliases) = aliases_by_work_key.get_mut(work_key) {
                aliases.extend(
                    assignments
                        .keys()
                        .filter(|key| legacy_novel_id_matches_work_key(key, work_key))
                        .cloned(),
                );
            }
        }
    }

    let root = ensure_object(books_doc);
    let assignments_value = root
        .entry("booksCategoryAssignments")
        .or_insert_with(|| json!({}));
    let mut changed = false;
    if !assignments_value.is_object() {
        *assignments_value = json!({});
        changed = true;
    }
    let assignments = assignments_value
        .as_object_mut()
        .expect("assignments object initialized");
    for (work_key, target_id) in target_id_by_work_key {
        let Some(aliases) = aliases_by_work_key.get(&work_key) else {
            continue;
        };
        let mut union = Vec::new();
        for alias in
            std::iter::once(&target_id).chain(aliases.iter().filter(|alias| *alias != &target_id))
        {
            if let Some(values) = assignments.get(alias).and_then(Value::as_array) {
                for value in values.iter().filter(|value| value.is_string()) {
                    if !union.contains(value) {
                        union.push(value.clone());
                    }
                }
            }
        }
        for alias in aliases {
            if alias != &target_id && assignments.remove(alias).is_some() {
                changed = true;
            }
        }
        if !union.is_empty() {
            let next = json!(union);
            if assignments.get(&target_id) != Some(&next) {
                assignments.insert(target_id, next);
                changed = true;
            }
        }
    }
    changed
}

/// Removes category memberships for deleted novel works while their local identity is still
/// available in the pre-delete novel document.
pub fn remove_deleted_v4_novel_category_assignments(
    books_doc: &mut Value,
    novels_doc: &Value,
    records: &[V4WireRecord],
) -> bool {
    let mut local_id_by_work_key = HashMap::new();
    if let Some(entries) = novels_doc
        .get("entries")
        .and_then(Value::as_array)
        .or_else(|| novels_doc.get("novels").and_then(Value::as_array))
    {
        for novel in entries {
            let source = novel.get("source");
            let plugin_id = source
                .and_then(|source| source.get("pluginId"))
                .or_else(|| novel.get("pluginId"))
                .or_else(|| novel.get("sourceId"))
                .and_then(Value::as_str);
            let url = novel
                .get("path")
                .or_else(|| novel.get("url"))
                .and_then(Value::as_str);
            if let (Some(id), Some(plugin_id), Some(url)) =
                (novel.get("id").and_then(Value::as_str), plugin_id, url)
            {
                local_id_by_work_key.insert(canonical_work_key(plugin_id, url), id.to_owned());
            }
        }
    }
    let Some(assignments) = books_doc
        .get_mut("booksCategoryAssignments")
        .and_then(Value::as_object_mut)
    else {
        return false;
    };
    let mut changed = false;
    for record in records.iter().filter(|record| {
        record.domain == "novels" && record.entity_type == "novel.work" && record.deleted
    }) {
        let local_id = local_id_by_work_key
            .get(&record.entity_key)
            .map(String::as_str)
            .unwrap_or(&record.entity_key);
        changed |= assignments.remove(local_id).is_some();
    }
    changed
}

/// Removes local category assignments for novel IDs removed by a Desktop library save.
pub fn remove_desktop_deleted_novel_category_assignments(
    books_doc: &mut Value,
    previous_novels_doc: &Value,
    next_novels_doc: &Value,
) -> bool {
    let novel_ids = |doc: &Value| {
        doc.get("entries")
            .and_then(Value::as_array)
            .or_else(|| doc.get("novels").and_then(Value::as_array))
            .into_iter()
            .flatten()
            .filter_map(|novel| novel.get("id").and_then(Value::as_str))
            .map(str::to_owned)
            .collect::<HashSet<_>>()
    };
    let remaining_ids = novel_ids(next_novels_doc);
    let deleted_ids = novel_ids(previous_novels_doc)
        .difference(&remaining_ids)
        .cloned()
        .collect::<Vec<_>>();
    let Some(assignments) = books_doc
        .get_mut("booksCategoryAssignments")
        .and_then(Value::as_object_mut)
    else {
        return false;
    };
    deleted_ids
        .iter()
        .filter_map(|novel_id| assignments.remove(novel_id))
        .count()
        > 0
}

/// Applies canonical V4 `books` records into Desktop's persisted `PersistedBookLibraryState`.
pub fn apply_v4_records_to_desktop_books(doc: &mut Value, records: &[V4WireRecord]) {
    let root = ensure_object(doc);

    let mut books_map: BTreeMap<String, Value> = BTreeMap::new();
    if let Some(existing) = root.get("books").and_then(Value::as_array) {
        for book in existing {
            if let Some(sha) = book_sha(book) {
                books_map.insert(sha, book.clone());
            }
        }
    }

    let mut progress_map = rows_by_key(root.get("bookProgress"), "bookId", None);
    let mut highlights_map: BTreeMap<String, Value> = BTreeMap::new();
    if let Some(existing) = root.get("bookHighlights").and_then(Value::as_array) {
        for hl in existing {
            if let (Some(bid), Some(hid)) = (
                hl.get("bookId").and_then(Value::as_str),
                hl.get("highlightId").and_then(Value::as_str),
            ) {
                highlights_map.insert(format!("{bid}|{hid}"), hl.clone());
            }
        }
    }

    let mut bookmarks_map: BTreeMap<String, Value> = BTreeMap::new();
    if let Some(existing) = root.get("bookBookmarks").and_then(Value::as_array) {
        for bm in existing {
            if let Some(bid) = bm.get("bookId").and_then(Value::as_str) {
                bookmarks_map.insert(format!("{bid}|{}", book_bookmark_id(bm)), bm.clone());
            }
        }
    }

    let mut categories_map: BTreeMap<String, Value> = root
        .get("booksCategories")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|category| {
            category
                .get("name")
                .and_then(Value::as_str)
                .map(|name| (name.trim().to_ascii_lowercase(), category.clone()))
        })
        .collect();
    let mut assignment_map = root
        .get("booksCategoryAssignments")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();

    let mut ordered = records
        .iter()
        .filter(|r| r.domain == "books")
        .collect::<Vec<_>>();
    ordered.sort_by_key(|record| match record.entity_type.as_str() {
        "book.work" | "book.category" => 0,
        _ => 1,
    });
    let mut book_id_by_sha = books_map
        .iter()
        .filter_map(|(sha, book)| {
            book.get("id")
                .and_then(Value::as_str)
                .map(|id| (sha.clone(), id.to_owned()))
        })
        .collect::<HashMap<_, _>>();
    let mut category_id_by_v4_key = HashMap::<String, String>::new();

    for rec in ordered {
        match rec.entity_type.as_str() {
            "book.work" => {
                if rec.deleted {
                    let sha =
                        canonical_sha256(&rec.entity_key).unwrap_or_else(|| rec.entity_key.clone());
                    if let Some(book) = books_map.remove(&sha) {
                        if let Some(id) = book.get("id").and_then(Value::as_str) {
                            book_id_by_sha.remove(&sha);
                            progress_map.remove(id);
                            highlights_map.retain(|_, row| {
                                row.get("bookId").and_then(Value::as_str) != Some(id)
                            });
                            bookmarks_map.retain(|_, row| {
                                row.get("bookId").and_then(Value::as_str) != Some(id)
                            });
                            assignment_map.remove(id);
                        }
                    }
                } else {
                    let p = &rec.payload;
                    let sha =
                        canonical_sha256(&rec.entity_key).unwrap_or_else(|| rec.entity_key.clone());
                    let mut obj = books_map
                        .get(&sha)
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    let subtype = p
                        .get("subtype")
                        .and_then(Value::as_str)
                        .unwrap_or("epub")
                        .to_ascii_lowercase();
                    let local_id = obj
                        .get("id")
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                        .unwrap_or_else(|| format!("{subtype}:sha256:{sha}"));
                    obj.insert("id".into(), json!(local_id));
                    obj.insert("assetFingerprint".into(), json!(sha));
                    for (wire, local) in [
                        ("title", "title"),
                        ("author", "author"),
                        ("description", "description"),
                        ("byteSize", "byteSize"),
                        ("pageCount", "pageCount"),
                    ] {
                        if let Some(value) = p.get(wire) {
                            obj.insert(local.into(), value.clone());
                        }
                    }
                    obj.insert("subtype".into(), json!(subtype));
                    let mime = p
                        .get("mimeType")
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                        .unwrap_or_else(|| {
                            if subtype == "pdf" {
                                "application/pdf".to_string()
                            } else {
                                "application/epub+zip".to_string()
                            }
                        });
                    obj.insert("mimeType".into(), json!(mime));
                    let created_at = p
                        .get("createdAtMs")
                        .cloned()
                        .or_else(|| obj.get("createdAt").cloned())
                        .unwrap_or(json!(rec.updated_at_ms));
                    obj.insert("createdAt".into(), created_at);
                    obj.insert(
                        "updatedAt".into(),
                        p.get("updatedAtMs")
                            .cloned()
                            .unwrap_or(json!(rec.updated_at_ms)),
                    );
                    let valid_cover = p
                        .get("coverSha256")
                        .and_then(Value::as_str)
                        .is_some_and(is_lower_sha256)
                        && p.get("coverByteSize")
                            .and_then(Value::as_i64)
                            .is_some_and(|size| (1..=8_388_608).contains(&size))
                        && p.get("coverMimeType")
                            .and_then(Value::as_str)
                            .is_some_and(|mime| {
                                matches!(mime, "image/png" | "image/webp" | "image/jpeg")
                            });
                    if valid_cover {
                        obj.insert("coverAssetSha256".into(), p["coverSha256"].clone());
                        obj.insert("coverAssetByteSize".into(), p["coverByteSize"].clone());
                        obj.insert("coverAssetMimeType".into(), p["coverMimeType"].clone());
                        obj.insert("hasCover".into(), json!(true));
                    } else if let Some(value) = p.get("hasCover") {
                        obj.insert("hasCover".into(), value.clone());
                    } else if !obj.contains_key("hasCover") {
                        obj.insert("hasCover".into(), json!(false));
                    }
                    book_id_by_sha.insert(sha.clone(), local_id);
                    books_map.insert(sha, Value::Object(obj));
                }
            }
            "book.progress" => {
                if let Some(book_id) = book_id_by_sha.get(&rec.entity_key) {
                    if rec.deleted {
                        progress_map.remove(book_id);
                    } else {
                        let locator = rec.payload.get("locator").cloned().unwrap_or(Value::Null);
                        let fields = locator_to_local_fields(&locator, book_id);
                        let mut row = fields;
                        // A position that names no chapter keeps the chapter already known, and a
                        // chapter's title stays only while the position is still in that chapter.
                        if let Some(previous) = progress_map.get(book_id).and_then(Value::as_object)
                        {
                            if row.get("href").is_none_or(Value::is_null)
                                && row.get("location").is_none_or(Value::is_null)
                            {
                                if let Some(value) =
                                    previous.get("href").filter(|value| !value.is_null())
                                {
                                    row.insert("href".to_owned(), value.clone());
                                }
                            }
                            if row.get("href") == previous.get("href") {
                                if let Some(value) = previous
                                    .get("sectionLabel")
                                    .filter(|value| !value.is_null())
                                {
                                    row.insert("sectionLabel".to_owned(), value.clone());
                                }
                            }
                        }
                        row.insert("bookId".into(), json!(book_id));
                        row.insert(
                            "progressPercent".into(),
                            rec.payload
                                .get("progressPercent")
                                .cloned()
                                .unwrap_or(json!(0.0)),
                        );
                        // Zero is the desktop's unknown-reading-time sentinel.
                        // The record's update time dates the sync, not the reading.
                        let read_at = rec
                            .payload
                            .get("lastReadAtMs")
                            .and_then(Value::as_i64)
                            .filter(|ms| *ms > 0)
                            .unwrap_or(0);
                        row.insert("lastReadAt".into(), json!(read_at));
                        // A pull can arrive before the local reading reaches the outbox, so a
                        // position further into the book stays unless a later reset undid it.
                        let local = progress_map.get(book_id);
                        let local_read = local
                            .and_then(|p| p.get("lastReadAt"))
                            .and_then(Value::as_i64)
                            .unwrap_or(0);
                        let further = |row: Option<&Value>| {
                            row.and_then(Value::as_f64)
                                .filter(|value| value.is_finite())
                                .unwrap_or(0.0)
                        };
                        let local_is_further = further(local.and_then(|p| p.get("progressPercent")))
                            .total_cmp(&further(rec.payload.get("progressPercent")))
                            .then_with(|| local_read.cmp(&read_at))
                            .is_gt();
                        let reset_at = rec
                            .payload
                            .pointer("/explicitResetHlc/tsMs")
                            .and_then(Value::as_i64)
                            .unwrap_or(0);
                        if local_is_further && (reset_at == 0 || local_read > reset_at) {
                            if let Some(local) = progress_map.get_mut(book_id) {
                                local["lastReadAt"] = json!(local_read.max(read_at));
                            }
                            continue;
                        }
                        if let Some(value) = local.and_then(|p| p.get("resetAt")) {
                            row.insert("resetAt".into(), value.clone());
                        }
                        if let Some(value) = rec.payload.get("sectionLabel") {
                            row.insert("sectionLabel".into(), value.clone());
                        }
                        progress_map.insert(book_id.clone(), Value::Object(row));
                    }
                }
            }
            "book.category" => {
                if rec.deleted {
                    let name = rec
                        .payload
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or(&rec.entity_key);
                    let matching_key =
                        categories_map
                            .iter()
                            .find(|(_, category)| {
                                category.get("name").and_then(Value::as_str).is_some_and(
                                    |existing| existing.trim().eq_ignore_ascii_case(name.trim()),
                                )
                            })
                            .map(|(key, _)| key.clone())
                            .unwrap_or_else(|| rec.entity_key.clone());
                    let local_id = categories_map
                        .get(&matching_key)
                        .and_then(|category| category.get("id"))
                        .and_then(Value::as_str)
                        .unwrap_or(&matching_key)
                        .to_owned();
                    category_id_by_v4_key.insert(rec.entity_key.clone(), local_id.clone());
                    category_id_by_v4_key.insert(matching_key.clone(), local_id.clone());
                    categories_map.remove(&matching_key);
                    for assignments in assignment_map.values_mut() {
                        if let Some(ids) = assignments.as_array_mut() {
                            ids.retain(|id| id.as_str() != Some(local_id.as_str()));
                        }
                    }
                } else {
                    let name = rec
                        .payload
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or(&rec.entity_key);
                    let matching_key =
                        categories_map
                            .iter()
                            .find(|(_, category)| {
                                category.get("name").and_then(Value::as_str).is_some_and(
                                    |existing| existing.trim().eq_ignore_ascii_case(name.trim()),
                                )
                            })
                            .map(|(key, _)| key.clone())
                            .unwrap_or_else(|| rec.entity_key.clone());
                    let mut category = categories_map
                        .get(&matching_key)
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    category.insert(
                        "id".into(),
                        category
                            .get("id")
                            .cloned()
                            .unwrap_or_else(|| json!(rec.entity_key)),
                    );
                    if let Some(name) = rec.payload.get("name") {
                        category.insert("name".into(), name.clone());
                    }
                    if let Some(order) = rec.payload.get("order") {
                        category.insert("order".into(), order.clone());
                    }
                    let local_id = category
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or(&matching_key)
                        .to_owned();
                    category_id_by_v4_key.insert(rec.entity_key.clone(), local_id.clone());
                    category_id_by_v4_key.insert(matching_key.clone(), local_id);
                    categories_map.insert(matching_key, Value::Object(category));
                }
            }
            "book.category_assignment" => {
                let (sha, category_key) = rec
                    .entity_key
                    .split_once('|')
                    .unwrap_or((&rec.entity_key, ""));
                if let Some(book_id) = book_id_by_sha.get(sha) {
                    let category_key = rec
                        .payload
                        .get("categoryKey")
                        .and_then(Value::as_str)
                        .unwrap_or(category_key);
                    let category_id = category_id_by_v4_key
                        .get(category_key)
                        .map(String::as_str)
                        .or_else(|| {
                            categories_map
                                .get(category_key)
                                .and_then(|row| row.get("id"))
                                .and_then(Value::as_str)
                        })
                        .unwrap_or(category_key);
                    let mut ids = assignment_map
                        .get(book_id)
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    if rec.deleted {
                        ids.retain(|id| id.as_str() != Some(category_id));
                    } else if !ids.iter().any(|id| id.as_str() == Some(category_id)) {
                        ids.push(json!(category_id));
                    }
                    assignment_map.insert(book_id.clone(), Value::Array(ids));
                }
            }
            "book.highlight" => {
                let (book_key, hl_id) = rec
                    .entity_key
                    .split_once('|')
                    .unwrap_or((&rec.entity_key, ""));
                let book_id = book_id_by_sha
                    .get(book_key)
                    .map(String::as_str)
                    .unwrap_or(book_key);
                let local_key = format!("{book_id}|{hl_id}");
                if rec.deleted {
                    highlights_map.remove(&local_key);
                } else {
                    let mut obj = Map::new();
                    obj.insert("bookId".into(), json!(book_id));
                    obj.insert("highlightId".into(), json!(hl_id));
                    obj.insert(
                        "startLocatorJson".into(),
                        locator_with_local_book_id(
                            rec.payload.get("startLocator").unwrap_or(&Value::Null),
                            book_id,
                        ),
                    );
                    obj.insert(
                        "endLocatorJson".into(),
                        locator_with_local_book_id(
                            rec.payload.get("endLocator").unwrap_or(&Value::Null),
                            book_id,
                        ),
                    );
                    for field in [
                        "selectedText",
                        "colorArgb",
                        "note",
                        "createdAtMs",
                        "updatedAtMs",
                    ] {
                        if let Some(value) = rec.payload.get(field) {
                            obj.insert(field.into(), value.clone());
                        }
                    }
                    highlights_map.insert(local_key, Value::Object(obj));
                }
            }
            "book.bookmark" => {
                let (book_key, bm_id) = rec
                    .entity_key
                    .split_once('|')
                    .unwrap_or((&rec.entity_key, ""));
                let book_id = book_id_by_sha
                    .get(book_key)
                    .map(String::as_str)
                    .unwrap_or(book_key);
                let local_key = format!("{book_id}|{bm_id}");
                if rec.deleted {
                    bookmarks_map.remove(&local_key);
                } else {
                    let mut obj = locator_to_local_fields(&rec.payload["locator"], book_id);
                    if let Some(previous) = bookmarks_map.get(&local_key).and_then(Value::as_object)
                    {
                        for field in ["href", "label", "note"] {
                            if obj.get(field).is_none_or(Value::is_null) {
                                if let Some(value) =
                                    previous.get(field).filter(|value| !value.is_null())
                                {
                                    obj.insert(field.to_owned(), value.clone());
                                }
                            }
                        }
                    }
                    obj.insert("bookId".into(), json!(book_id));
                    obj.insert("bookmarkId".into(), json!(bm_id));
                    for field in ["label", "note"] {
                        if let Some(value) = rec.payload.get(field) {
                            obj.insert(field.into(), value.clone());
                        }
                    }
                    obj.insert(
                        "createdAtMs".into(),
                        rec.payload
                            .get("createdAtMs")
                            .cloned()
                            .unwrap_or(json!(rec.updated_at_ms)),
                    );
                    obj.insert(
                        "updatedAtMs".into(),
                        rec.payload
                            .get("updatedAtMs")
                            .cloned()
                            .unwrap_or(json!(rec.updated_at_ms)),
                    );
                    obj.insert(
                        "savedAt".into(),
                        rec.payload
                            .get("createdAtMs")
                            .cloned()
                            .or_else(|| rec.payload.get("updatedAtMs").cloned())
                            .unwrap_or(json!(rec.updated_at_ms)),
                    );
                    bookmarks_map.insert(local_key, Value::Object(obj));
                }
            }
            _ => {}
        }
    }

    root.insert(
        "books".into(),
        Value::Array(books_map.into_values().collect()),
    );
    root.insert(
        "bookProgress".into(),
        Value::Array(progress_map.into_values().collect()),
    );
    root.insert(
        "bookHighlights".into(),
        Value::Array(highlights_map.into_values().collect()),
    );
    root.insert(
        "bookBookmarks".into(),
        Value::Array(bookmarks_map.into_values().collect()),
    );
    root.insert(
        "booksCategories".into(),
        Value::Array(categories_map.into_values().collect()),
    );
    root.insert(
        "booksCategoryAssignments".into(),
        Value::Object(assignment_map),
    );
    root.entry("version").or_insert(json!(1));
    root.entry("booksLibraryUi").or_insert_with(|| {
        json!({
            "activeCategoryId": null, "typeFilter": "all", "statusFilter": "all", "search": "",
            "sortMode": "recentlyAdded", "sortDir": "desc"
        })
    });
    root.entry("updatedAtMs").or_insert(Value::Null);
}

fn is_lower_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn canonical_sha256(value: &str) -> Option<String> {
    let normalized = value.trim().to_ascii_lowercase();
    is_lower_sha256(&normalized).then_some(normalized)
}

fn book_sha(book: &Value) -> Option<String> {
    ["assetFingerprint", "fileSha256", "sha256"]
        .iter()
        .filter_map(|field| book.get(*field).and_then(Value::as_str))
        .find_map(canonical_sha256)
}

fn rows_by_key(
    value: Option<&Value>,
    key: &str,
    fallback_key: Option<&str>,
) -> BTreeMap<String, Value> {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|row| {
            row.get(key)
                .or_else(|| fallback_key.and_then(|fallback| row.get(fallback)))
                .and_then(Value::as_str)
                .map(|id| (id.to_owned(), row.clone()))
        })
        .collect()
}

fn book_bookmark_id(bookmark: &Value) -> String {
    bookmark
        .get("bookmarkId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| {
            let saved_at = bookmark.get("savedAt").and_then(Value::as_i64).unwrap_or(0);
            let page_index = bookmark
                .get("pageIndex")
                .and_then(Value::as_i64)
                .unwrap_or(-1);
            let progress_micros = bookmark
                .get("progressPercent")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                .clamp(0.0, 1.0)
                .mul_add(1_000_000.0, 0.0)
                .round() as i64;
            format!("legacy-{saved_at}-{page_index}-{progress_micros}")
        })
}

fn novel_bookmark_fallback_id(bookmark: &Value) -> String {
    serde_json::to_string(&json!([
        bookmark.get("novelId"),
        bookmark.get("chapterId"),
        bookmark.get("savedAt"),
        bookmark.get("locator"),
        bookmark.get("label"),
    ]))
    .unwrap_or_default()
}

fn reader_locator_from_desktop(row: &Value, book_id: &str, book: Option<&Value>) -> Value {
    let subtype = book
        .and_then(|book| book.get("subtype"))
        .and_then(Value::as_str)
        .unwrap_or("epub");
    let raw_location = row.get("location").and_then(Value::as_str);
    let parsed = raw_location.and_then(|raw| serde_json::from_str::<Value>(raw).ok());
    let object = parsed.as_ref().and_then(Value::as_object);
    let progress = row
        .get("progressPercent")
        .and_then(Value::as_f64)
        .or_else(|| {
            object
                .and_then(|value| {
                    value
                        .get("progression")
                        .or_else(|| value.get("documentProgression"))
                })
                .and_then(Value::as_f64)
        })
        .filter(|value| value.is_finite())
        .unwrap_or(0.0)
        .clamp(0.0, 1.0);

    if subtype.eq_ignore_ascii_case("pdf") {
        let pages = row
            .get("totalPages")
            .and_then(Value::as_i64)
            .or_else(|| {
                object
                    .and_then(|value| value.get("totalPages"))
                    .and_then(Value::as_i64)
            })
            .filter(|value| *value > 0);
        // Desktop stores the displayed page number. ReaderLocator.Pdf counts from zero.
        let mut page = row
            .get("pageIndex")
            .and_then(Value::as_i64)
            .map(|number| number.saturating_sub(1))
            .or_else(|| {
                object
                    .and_then(|value| value.get("pageIndex"))
                    .and_then(Value::as_i64)
            })
            .unwrap_or(0)
            .max(0);
        if let Some(total) = pages {
            page = page.min(total - 1);
        }
        // A desktop page turn can leave the previous serialized locator on the row.
        let object =
            object.filter(|value| value.get("pageIndex").and_then(Value::as_i64) == Some(page));
        let page_offset = object
            .and_then(|value| value.get("pageOffset"))
            .and_then(Value::as_f64)
            .filter(|value| value.is_finite() && (0.0..=1.0).contains(value))
            .unwrap_or(0.0);
        let character_offset = object
            .and_then(|value| value.get("characterOffset"))
            .and_then(Value::as_i64)
            .filter(|value| *value >= 0);
        json!({
            "type": "pdf", "entityId": book_id, "pageIndex": page, "pageOffset": page_offset,
            "characterOffset": character_offset, "totalPages": pages, "documentProgression": progress
        })
    } else {
        // A position read on the phone is a Readium locator; send it back unchanged.
        if object.is_some_and(is_readium_locator) {
            let href = object
                .and_then(|value| value.get("href"))
                .and_then(Value::as_str);
            return json!({ "type": "epub", "entityId": book_id, "cfi": raw_location, "href": href, "progression": progress });
        }
        let raw_cfi = raw_location.filter(|value| value.starts_with("epubcfi("));
        let cfi = embedded_epub_cfi(object).or(raw_cfi);
        let href = row
            .get("href")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .or_else(|| {
                object
                    .and_then(|value| value.get("href"))
                    .and_then(Value::as_str)
            })
            .map(|href| epub_package_href(book, href));
        let href = href.as_deref();
        let section_progression = row
            .get("sectionProgression")
            .and_then(Value::as_f64)
            .filter(|value| value.is_finite())
            .map(|value| value.clamp(0.0, 1.0));
        // The phone opens a Readium locator at the same spot inside the chapter. The desktop's
        // own CFI travels inside it, so another desktop still lands on the exact page.
        let wire_cfi = match (href, cfi) {
            (Some(href), cfi) => {
                let mut locations = json!({ "totalProgression": progress });
                if let Some(cfi) = cfi {
                    locations["epubcfi"] = json!(cfi);
                }
                if let Some(section) = section_progression {
                    locations["progression"] = json!(section);
                }
                Some(json!({ "href": href, "type": "application/xhtml+xml", "locations": locations }).to_string())
            }
            (None, cfi) => cfi.map(str::to_owned),
        };
        let mut locator = json!({ "type": "epub", "entityId": book_id, "cfi": wire_cfi, "progression": progress });
        if let Some(href) = href {
            locator["href"] = json!(href);
        }
        locator
    }
}

/// The reader keeps a chapter as epub.js names it, relative to the package document
/// (`c1.xhtml`); the phone names it by its path in the EPUB file (`OEBPS/c1.xhtml`), as the
/// book's section list does.
fn epub_package_href(book: Option<&Value>, href: &str) -> String {
    let (path, fragment) = match href.find('#') {
        Some(index) => href.split_at(index),
        None => (href, ""),
    };
    let sections: Vec<&str> = book
        .and_then(|book| book.get("sectionsSummary"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|section| section.get("href").and_then(Value::as_str))
        .map(|section| section.split('#').next().unwrap_or(section))
        .collect();
    if sections.contains(&path) {
        return href.to_owned();
    }
    let suffix = format!("/{}", path.trim_start_matches("./"));
    let mut matches: Vec<&str> = sections
        .into_iter()
        .filter(|section| section.ends_with(&suffix))
        .collect();
    matches.dedup();
    match matches.as_slice() {
        [section] => format!("{section}{fragment}"),
        _ => href.to_owned(),
    }
}

/// A Readium locator, as the phone saves EPUB positions.
fn is_readium_locator(value: &Map<String, Value>) -> bool {
    value
        .get("href")
        .and_then(Value::as_str)
        .is_some_and(|href| !href.is_empty())
        && value.get("locations").is_some_and(Value::is_object)
}

/// The epub.js CFI kept in a stored position: inside a Readium locator the desktop sent, or in
/// the older `{cfi, href, progression}` wrapper.
fn embedded_epub_cfi(value: Option<&Map<String, Value>>) -> Option<&str> {
    let value = value?;
    value
        .get("locations")
        .and_then(|locations| locations.get("epubcfi"))
        .or_else(|| value.get("cfi"))
        .and_then(Value::as_str)
        .filter(|cfi| cfi.starts_with("epubcfi("))
}

fn locator_to_local_fields(locator: &Value, book_id: &str) -> Map<String, Value> {
    let locator = locator_with_local_book_id(locator, book_id);
    let kind = locator
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("epub");
    let epub_position = if kind == "epub" {
        locator.get("cfi").and_then(Value::as_str)
    } else {
        None
    };
    let parsed = epub_position
        .filter(|position| position.trim_start().starts_with('{'))
        .and_then(|position| serde_json::from_str::<Value>(position).ok());
    let readium = parsed
        .as_ref()
        .and_then(Value::as_object)
        .filter(|value| is_readium_locator(value));
    // The desktop reader opens an epub.js CFI exactly and a phone's Readium locator at the
    // same depth of its chapter, using a CFI inside it only when it lies in that chapter; so the
    // locator is kept whole. Anything else only tells the chapter.
    let location = match (epub_position, readium) {
        _ if kind == "pdf" => json!(locator.to_string()),
        (_, Some(_)) => json!(epub_position),
        (Some(position), None) if position.starts_with("epubcfi(") => json!(position),
        _ => embedded_epub_cfi(parsed.as_ref().and_then(Value::as_object))
            .map(|cfi| json!(cfi))
            .unwrap_or(Value::Null),
    };
    let href = locator
        .get("href")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .or_else(|| {
            readium
                .and_then(|value| value.get("href"))
                .and_then(Value::as_str)
        })
        .map(|value| json!(value))
        .unwrap_or(Value::Null);
    let mut row = Map::new();
    row.insert("location".into(), location);
    row.insert("href".into(), href);
    if let Some(section) = readium
        .and_then(|value| value.get("locations"))
        .and_then(|locations| locations.get("progression"))
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite() && (0.0..=1.0).contains(value))
    {
        row.insert("sectionProgression".into(), json!(section));
    }
    row.insert("renderer".into(), json!(kind));
    let progress = if kind == "pdf" {
        locator.get("documentProgression")
    } else {
        locator.get("progression")
    }
    .and_then(Value::as_f64)
    .filter(|value| value.is_finite() && (0.0..=1.0).contains(value));
    row.insert(
        "progressPercent".into(),
        progress.map(|value| json!(value)).unwrap_or(json!(0.0)),
    );
    if kind == "pdf" {
        if let Some(index) = locator.get("pageIndex").and_then(Value::as_i64) {
            row.insert("pageIndex".into(), json!(index.max(0).saturating_add(1)));
        }
        if let Some(total) = locator.get("totalPages") {
            row.insert("totalPages".into(), total.clone());
        }
    }
    row
}

fn locator_with_local_book_id(locator: &Value, book_id: &str) -> Value {
    let mut locator = locator.clone();
    if let Some(fields) = locator.as_object_mut() {
        fields.insert("entityId".into(), json!(book_id));
    }
    locator
}

fn ensure_object(val: &mut Value) -> &mut Map<String, Value> {
    if !val.is_object() {
        *val = Value::Object(Map::new());
    }
    val.as_object_mut().expect("just ensured object")
}

fn novel_overall_progress(
    novel_id: &str,
    chapter_id: &str,
    entries: &BTreeMap<String, Value>,
    chapters: &BTreeMap<String, Value>,
) -> Option<f64> {
    let declared_total = entries
        .values()
        .find(|entry| entry.get("id").and_then(Value::as_str) == Some(novel_id))?
        .get("chapterCount")
        .and_then(Value::as_u64)
        .filter(|count| *count > 0);
    let novel_chapters = chapters
        .values()
        .filter(|chapter| chapter.get("novelId").and_then(Value::as_str) == Some(novel_id))
        .collect::<Vec<_>>();
    let total = novel_chapters.len();
    if total == 0 || declared_total.is_some_and(|declared| declared != total as u64) {
        return None;
    }
    let mut numbers = std::collections::HashSet::with_capacity(total);
    for chapter in &novel_chapters {
        let number = chapter.get("chapterNumber")?.as_f64()?;
        if !number.is_finite()
            || number < 1.0
            || number > total as f64
            || !numbers.insert(number.to_bits())
        {
            return None;
        }
    }
    let chapter = novel_chapters
        .into_iter()
        .find(|chapter| chapter.get("id").and_then(Value::as_str) == Some(chapter_id))?;
    let number = chapter.get("chapterNumber")?.as_f64()?;
    let fraction = chapter
        .get("progress")
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite())
        .unwrap_or(0.0)
        .clamp(0.0, 1.0);
    Some((((number - 1.0) + fraction) / total as f64).clamp(0.0, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn novel_category_assignments_sync_and_reuse_shared_book_category_ids() {
        let books = json!({
            "booksCategories": [{"id":"local-lendo-id","name":"Lendo","order":2}],
            "booksCategoryAssignments": {"novel-local-id":["local-lendo-id"]}
        });
        let novels = json!({
            "entries": [{"id":"novel-local-id","path":"/novel/1","title":"One",
                "source":{"pluginId":"source.example","lang":"pt"},"tags":["fantasy"]}]
        });
        let exported = export_desktop_novel_category_items(&books, &novels, "device", 10);
        assert_eq!(exported.len(), 2);
        assert!(exported
            .iter()
            .any(|item| item.entity_type == "novel.category"));
        let assignment = exported
            .iter()
            .find(|item| item.entity_type == "novel.category_assignment")
            .unwrap();
        assert!(assignment.entity_key.ends_with("|lendo"));

        let record = V4WireRecord {
            server_seq: 1,
            domain: "novels".into(),
            entity_type: "novel.category_assignment".into(),
            entity_key: assignment.entity_key.clone(),
            payload: assignment.payload.clone(),
            deleted: false,
            hlc: assignment.hlc.clone(),
            origin_device_id: "device".into(),
            updated_at_ms: 10,
        };
        let mut target_books = json!({
            "booksCategories": [{"id":"preserved-id","name":"Lendo","order":7}],
            "booksCategoryAssignments": {"book-local-id":["preserved-id"]}
        });
        apply_v4_novel_categories_to_desktop_books(&mut target_books, &novels, &[record]);
        assert_eq!(target_books["booksCategories"][0]["id"], "preserved-id");
        assert_eq!(
            target_books["booksCategoryAssignments"]["novel-local-id"],
            json!(["preserved-id"])
        );
        assert_eq!(
            target_books["booksCategoryAssignments"]["book-local-id"],
            json!(["preserved-id"])
        );

        let category_tombstone = V4WireRecord {
            server_seq: 2,
            domain: "novels".into(),
            entity_type: "novel.category".into(),
            entity_key: "lendo".into(),
            payload: json!({"name":"Lendo"}),
            deleted: true,
            hlc: assignment.hlc.clone(),
            origin_device_id: "device".into(),
            updated_at_ms: 11,
        };
        let mut deleted_assignment = V4WireRecord {
            server_seq: 2,
            domain: "novels".into(),
            entity_type: "novel.category_assignment".into(),
            entity_key: assignment.entity_key.clone(),
            payload: assignment.payload.clone(),
            deleted: true,
            hlc: assignment.hlc.clone(),
            origin_device_id: "device".into(),
            updated_at_ms: 11,
        };
        assert!(!apply_v4_novel_categories_to_desktop_books(
            &mut target_books,
            &novels,
            &[category_tombstone]
        ));
        assert!(apply_v4_novel_categories_to_desktop_books(
            &mut target_books,
            &novels,
            &[deleted_assignment.clone()]
        ));
        assert_eq!(
            target_books["booksCategoryAssignments"]["novel-local-id"],
            json!([])
        );
        assert_eq!(
            target_books["booksCategoryAssignments"]["book-local-id"],
            json!(["preserved-id"])
        );

        deleted_assignment.domain = "books".into();
        deleted_assignment.entity_type = "book.category_assignment".into();
        deleted_assignment.entity_key = format!("{}|lendo", "a".repeat(64));
        let mut book_doc = json!({
            "books": [{"id":"book-local-id","assetFingerprint":"a".repeat(64)}],
            "booksCategories": [{"id":"preserved-id","name":"Lendo","order":7}],
            "booksCategoryAssignments": {"book-local-id":["preserved-id"], "novel-local-id":["preserved-id"]}
        });
        let category_delete = V4WireRecord {
            server_seq: 3,
            domain: "books".into(),
            entity_type: "book.category".into(),
            entity_key: "lendo".into(),
            payload: json!({"name":"Lendo"}),
            deleted: true,
            hlc: assignment.hlc.clone(),
            origin_device_id: "device".into(),
            updated_at_ms: 12,
        };
        deleted_assignment.deleted = true;
        apply_v4_records_to_desktop_books(&mut book_doc, &[category_delete]);
        assert_eq!(book_doc["booksCategories"], json!([]));
        assert_eq!(
            book_doc["booksCategoryAssignments"]["book-local-id"],
            json!([])
        );
        assert_eq!(
            book_doc["booksCategoryAssignments"]["novel-local-id"],
            json!([])
        );
        apply_v4_records_to_desktop_books(&mut book_doc, &[deleted_assignment]);
        assert_eq!(
            book_doc["booksCategoryAssignments"]["book-local-id"],
            json!([])
        );
    }

    #[test]
    fn canonical_novel_assignment_keys_reconcile_and_export_without_false_tombstones() {
        let work_key = canonical_work_key("source.example", "/novel/1");
        let novels = json!({
            "entries": [{"id":"novel:source.example:%2Fnovel%2F1","path":"/novel/1",
                "source":{"pluginId":"source.example"}}]
        });
        let mut books = json!({
            "booksCategories": [{"id":"cat-lendo","name":"Lendo","order":0}],
            "booksCategoryAssignments": {
                "source.example:/novel/1": ["cat-lendo"],
                "novel:source.example:%2Fnovel%2F1": ["cat-lendo", "other-category"]
            }
        });

        assert!(reconcile_desktop_novel_category_assignment_ids(
            &mut books, &novels
        ));
        assert_eq!(
            books["booksCategoryAssignments"]["novel:source.example:%2Fnovel%2F1"],
            json!(["cat-lendo", "other-category"])
        );
        assert!(books["booksCategoryAssignments"][work_key.as_str()].is_null());
        assert!(!reconcile_desktop_novel_category_assignment_ids(
            &mut books, &novels
        ));

        let exported = export_desktop_novel_category_items(&books, &novels, "desktop", 10);
        assert!(exported.iter().any(|item| {
            item.entity_type == "novel.category_assignment"
                && item.entity_key == format!("{work_key}|lendo")
                && !item.deleted
        }));

        let prior = json!({
            "booksCategories": [{"id":"cat-lendo","name":"Lendo","order":0}],
            "booksCategoryAssignments": {"source.example:/novel/1": ["cat-lendo"]}
        });
        let before = export_desktop_novel_category_items(&prior, &novels, "desktop", 10);
        let before_assignment = before
            .iter()
            .find(|item| item.entity_type == "novel.category_assignment")
            .unwrap();
        let after_assignment = exported
            .iter()
            .find(|item| item.entity_type == "novel.category_assignment")
            .unwrap();
        assert_eq!(before_assignment.entity_key, after_assignment.entity_key);
    }

    #[test]
    fn incoming_novel_assignment_rekeys_aliases_before_applying_records() {
        let novels = json!({
            "entries": [{"id":"novel:source.example:%2Fnovel%2F1","path":"/novel/1",
                "source":{"pluginId":"source.example"}}]
        });
        let assignment = V4WireRecord {
            server_seq: 1,
            domain: "novels".into(),
            entity_type: "novel.category_assignment".into(),
            entity_key: "source.example:/novel/1|lendo".into(),
            payload: json!({"categoryKey":"lendo"}),
            deleted: false,
            hlc: Hlc::new(10, 0, "phone"),
            origin_device_id: "phone".into(),
            updated_at_ms: 10,
        };
        let mut books = json!({
            "booksCategories": [{"id":"cat-lendo","name":"Lendo","order":0}],
            "booksCategoryAssignments": {"source.example:/novel/1": ["cat-lendo"]}
        });

        assert!(apply_v4_novel_categories_to_desktop_books(
            &mut books,
            &novels,
            &[assignment]
        ));
        assert!(books["booksCategoryAssignments"]["source.example:/novel/1"].is_null());
        assert_eq!(
            books["booksCategoryAssignments"]["novel:source.example:%2Fnovel%2F1"],
            json!(["cat-lendo"])
        );
    }

    #[test]
    fn legacy_plugin_novel_assignment_alias_rekeys_to_canonical_entry_id() {
        let work_key = canonical_work_key("source.example", "/novel/1");
        let legacy_id = "novel:source.example:%2Fnovel%2F1";
        let novels = json!({
            "entries": [{"id":work_key,"path":"/novel/1","source":{"pluginId":"source.example"}}]
        });
        let mut books = json!({
            "booksCategoryAssignments": {legacy_id:["cat-lendo"]}
        });

        assert!(reconcile_desktop_novel_category_assignment_ids(
            &mut books, &novels
        ));
        assert!(books["booksCategoryAssignments"][legacy_id].is_null());
        assert_eq!(
            books["booksCategoryAssignments"][work_key.as_str()],
            json!(["cat-lendo"])
        );
    }

    #[test]
    fn deleting_novel_work_clears_only_that_novels_shared_category_assignments() {
        let novels = json!({
            "entries": [{
                "id": "novel-local-id",
                "path": "/novel/1",
                "source": {"pluginId": "source.example"}
            }]
        });
        let work_key = canonical_work_key("source.example", "/novel/1");
        let records = [V4WireRecord {
            server_seq: 1,
            domain: "novels".into(),
            entity_type: "novel.work".into(),
            entity_key: work_key,
            payload: json!({}),
            deleted: true,
            hlc: Hlc::new(10, 0, "device"),
            origin_device_id: "device".into(),
            updated_at_ms: 10,
        }];
        let mut books = json!({
            "booksCategoryAssignments": {
                "novel-local-id": ["shared-category-id"],
                "book-local-id": ["shared-category-id"]
            }
        });

        assert!(remove_deleted_v4_novel_category_assignments(
            &mut books, &novels, &records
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
    fn local_novel_deletion_prunes_only_its_shared_category_assignment() {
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

        assert!(remove_desktop_deleted_novel_category_assignments(
            &mut books, &previous, &next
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
    fn desktop_persisted_book_library_schema_roundtrips_without_losing_local_fields() {
        let doc = json!({
            "version": 1,
            "books": [{
                "id": "local-book-id",
                "assetFingerprint": "  AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA ",
                "title": "Dune", "subtype": "epub", "mimeType": "application/epub+zip", "byteSize": 1200,
                "createdAt": 10, "updatedAt": 20,
                "assetPath": "assets/dune.epub", "importPath": "imports/dune.epub", "coverPath": "covers/dune.png",
                "coverUrl": "https://example.invalid/cover", "genres": ["scifi"], "isbns": ["9780000000000"],
                "hardcoverBookId": 123, "hardcoverCoverUrl": "https://example.invalid/hc.png",
                "metadataBackfillVersion": 2, "toc": [], "spine": [], "tocCount": 0, "spineCount": 0,
                "sectionsSummary": [], "sectionCount": 0, "hasCover": true,
                "coverAssetSha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                "coverAssetByteSize": 1024, "coverAssetMimeType": "image/webp"
            }],
            "bookProgress": [{"bookId":"local-book-id","location":"epubcfi(/6/2)","href":"OPS/chapter-1.xhtml","progressPercent":0.42,"lastReadAt":50,"sectionLabel":"Chapter 1","renderer":"epub"}],
            "bookBookmarks": [{"bookmarkId":"mark-1","bookId":"local-book-id","location":"epubcfi(/6/4)","href":"OPS/chapter-2.xhtml","progressPercent":0.6,"label":"Chapter 2","savedAt":60}],
            "bookHighlights": [{"highlightId":"highlight-1","bookId":"local-book-id","startLocatorJson":{"type":"epub","entityId":"local-book-id","progression":0.2},"endLocatorJson":{"type":"epub","entityId":"local-book-id","progression":0.3},"selectedText":"Fear","colorArgb":42,"createdAtMs":1,"updatedAtMs":2}],
            "booksCategories": [{"id":"cat-1","name":"Read later","order":0}],
            "booksCategoryAssignments": {"local-book-id":["cat-1"],"novel-local-id":["cat-1"]},
            "bookHistory": [{"historyId":"history-1","bookId":"local-book-id","progressPercent":0.42,"readAtMs":50}],
            "booksLibraryUi": {"search":"Dune"}, "updatedAtMs": 70
        });

        let exported = export_desktop_books_to_v4(&doc, "desktop-1", 10_000);
        let work = exported
            .iter()
            .find(|item| item.entity_type == "book.work")
            .unwrap();
        assert_eq!(work.entity_key, "a".repeat(64));
        assert_eq!(work.payload["coverSha256"], json!("b".repeat(64)));
        assert_eq!(work.payload["coverByteSize"], json!(1024));
        assert_eq!(work.payload["coverMimeType"], json!("image/webp"));
        assert_eq!(work.payload["mimeType"], json!("application/epub+zip"));
        assert_eq!(work.payload["byteSize"], json!(1200));
        let progress = exported
            .iter()
            .find(|item| item.entity_type == "book.progress")
            .unwrap();
        assert_eq!(progress.payload["locator"]["type"], json!("epub"));
        assert_eq!(
            progress.payload["locator"]["entityId"],
            json!("local-book-id")
        );
        let readium: Value =
            serde_json::from_str(progress.payload["locator"]["cfi"].as_str().unwrap()).unwrap();
        assert_eq!(readium["href"], json!("OPS/chapter-1.xhtml"));
        assert_eq!(readium["type"], json!("application/xhtml+xml"));
        assert_eq!(readium["locations"]["epubcfi"], json!("epubcfi(/6/2)"));
        assert_eq!(
            progress.payload["locator"]["href"],
            json!("OPS/chapter-1.xhtml")
        );
        assert!(exported
            .iter()
            .any(|item| item.entity_type == "book.category_assignment"
                && item.entity_key.starts_with(&format!("{}|", "a".repeat(64)))));
        assert!(!exported
            .iter()
            .any(|item| item.entity_key.contains("novel-local-id")));

        let wire: Vec<V4WireRecord> = exported
            .into_iter()
            .enumerate()
            .map(|(i, item)| V4WireRecord {
                server_seq: (i + 1) as i64,
                domain: item.domain,
                entity_type: item.entity_type,
                entity_key: item.entity_key,
                deleted: item.deleted,
                hlc: item.hlc,
                origin_device_id: "desktop-1".into(),
                payload: item.payload,
                updated_at_ms: 10_000,
            })
            .collect();
        let mut target = doc.clone();
        apply_v4_records_to_desktop_books(&mut target, &wire);
        let book = &target["books"][0];
        assert_eq!(book["id"], json!("local-book-id"));
        assert_eq!(book["assetFingerprint"], json!("a".repeat(64)));
        assert_eq!(book["mimeType"], json!("application/epub+zip"));
        assert_eq!(book["byteSize"], json!(1200));
        assert_eq!(book["assetPath"], json!("assets/dune.epub"));
        assert_eq!(book["coverAssetSha256"], json!("b".repeat(64)));
        assert_eq!(target["bookProgress"][0]["bookId"], json!("local-book-id"));
        let resume = desktop_resume_view(&target["bookProgress"][0]);
        assert_eq!(resume.0.as_deref(), Some("epubcfi(/6/2)"));
        assert_eq!(resume.1.as_deref(), Some("OPS/chapter-1.xhtml"));
        assert_eq!(
            target["bookProgress"][0]["href"],
            json!("OPS/chapter-1.xhtml")
        );
        assert_eq!(
            target["bookProgress"][0]["sectionLabel"],
            json!("Chapter 1")
        );
        assert_eq!(target["bookBookmarks"][0]["bookmarkId"], json!("mark-1"));
        assert_eq!(
            target["bookBookmarks"][0]["href"],
            json!("OPS/chapter-2.xhtml")
        );
        assert_eq!(
            target["bookHighlights"][0]["highlightId"],
            json!("highlight-1")
        );
        assert_eq!(target["bookHistory"][0]["historyId"], json!("history-1"));
        assert_eq!(
            target["booksCategoryAssignments"]["novel-local-id"],
            json!(["cat-1"])
        );
        assert_eq!(target["booksLibraryUi"]["search"], json!("Dune"));
    }

    #[test]
    fn desktop_persisted_novel_library_uses_entries_and_preserves_source_and_local_ids() {
        let doc = json!({
            "version":1,"scopeKey":"profile-a","updatedAtMs":90,
            "entries":[{"id":"local-novel","title":"Novel","author":"Author","description":"Desc","coverUrl":"https://example.invalid/cover","path":"/novel/1","status":"ongoing","tags":["fantasy","romance"],"source":{"pluginId":"plugin.a","lang":"pt","sourceId":"legacy-source","custom":"kept"},"chapterCount":1,"addedAt":10,"updatedAt":20}],
            "chapters":[{"id":"local-chapter","novelId":"local-novel","path":"/chapter/1","title":"Chapter 1","order":0,"releaseTime":30,"unread":true,"updatedAt":40}],
            "progress":[{"novelId":"local-novel","chapterId":"local-chapter","chapterTitle":"Chapter 1","progressPercent":0.4,"locator":"local-chapter-position","updatedAt":50}],
            "bookmarks":[
                {"novelId":"local-novel","chapterId":"local-chapter","chapterTitle":"Chapter 1","locator":"bookmark-locator","label":"Save","savedAt":60,"syncId":"sync-bookmark"},
                {"novelId":"local-novel","chapterId":"local-chapter","chapterTitle":"Chapter 1","locator":"older-bookmark","label":"Older Save","savedAt":61}
            ],
            "history":[{"novelId":"local-novel","chapterId":"local-chapter","chapterTitle":"Chapter 1","locator":"history-locator","readAt":70,"historyId":"history-id"}]
        });
        let exported = export_desktop_novels_to_v4(&doc, "desktop-1", 10_000);
        assert!(exported
            .iter()
            .any(|item| item.entity_type == "novel.work" && item.payload["sourceLang"] == "pt"));
        let chapter = exported
            .iter()
            .find(|item| item.entity_type == "novel.chapter")
            .unwrap();
        assert_eq!(chapter.payload["isRead"], json!(false));
        assert_eq!(chapter.payload["sourceOrder"], json!(0));
        assert_eq!(chapter.payload["chapterNumber"], Value::Null);
        assert_eq!(chapter.payload["progressPercent"], json!(0.4));
        assert!(exported
            .iter()
            .any(|item| item.entity_type == "novel.bookmark"
                && item.entity_key.ends_with("|sync-bookmark")));
        assert!(exported
            .iter()
            .any(|item| item.entity_type == "novel.bookmark" && item.payload["savedAt"] == 61));
        assert!(exported
            .iter()
            .any(|item| item.entity_type == "novel.history"
                && item.payload["historyEntries"][0]["historyId"] == "history-id"));
        let wire: Vec<V4WireRecord> = exported
            .into_iter()
            .enumerate()
            .map(|(i, item)| V4WireRecord {
                server_seq: (i + 1) as i64,
                domain: item.domain,
                entity_type: item.entity_type,
                entity_key: item.entity_key,
                deleted: item.deleted,
                hlc: item.hlc,
                origin_device_id: "desktop-1".into(),
                payload: item.payload,
                updated_at_ms: 10_000,
            })
            .collect();
        let mut target = doc.clone();
        let mut wire = wire;
        wire.reverse();
        apply_v4_records_to_desktop_novels(&mut target, &wire);
        assert_eq!(target["entries"][0]["id"], json!("local-novel"));
        assert_eq!(target["entries"][0]["source"]["custom"], json!("kept"));
        assert_eq!(target["entries"][0]["source"]["lang"], json!("pt"));
        assert_eq!(target["chapters"][0]["id"], json!("local-chapter"));
        assert_eq!(target["progress"][0]["novelId"], json!("local-novel"));
        assert_eq!(
            target["progress"][0]["locator"],
            json!("local-chapter-position")
        );
        assert_eq!(target["bookmarks"].as_array().unwrap().len(), 2);
        assert!(target["bookmarks"]
            .as_array()
            .unwrap()
            .iter()
            .any(|bookmark| bookmark["syncId"] == "sync-bookmark"
                && bookmark["novelId"] == "local-novel"));
        assert!(target["bookmarks"]
            .as_array()
            .unwrap()
            .iter()
            .any(|bookmark| bookmark["syncId"] != "sync-bookmark"
                && bookmark["chapterId"] == "local-chapter"));
        assert_eq!(target["history"][0]["historyId"], json!("history-id"));
        assert_eq!(target["version"], json!(1));
        assert_eq!(target["scopeKey"], json!("profile-a"));
    }

    #[test]
    fn novel_history_export_resolves_orphaned_canonical_chapter_keys() {
        let work_key = canonical_work_key("plugin.a", "/novel/1");
        let chapter_path = "/novel/1/chapter/1";
        let doc = json!({
            "entries": [{"id":"novel:plugin.a:%2Fnovel%2F1","title":"Novel","path":"/novel/1",
                "source":{"pluginId":"plugin.a"}}],
            "chapters": [{"id":"plugin-chapter-id","novelId":"novel:plugin.a:%2Fnovel%2F1",
                "path":chapter_path,"title":"Chapter 1","order":0,"unread":false}],
            "progress": [],
            "bookmarks": [],
            "history": [{"novelId":"novel:plugin.a:%2Fnovel%2F1",
                "chapterId":format!("{work_key}|{chapter_path}"),"chapterTitle":"Chapter 1","readAt":42}]
        });

        let exported = export_desktop_novels_to_v4(&doc, "desktop", 100);
        let history = exported
            .iter()
            .find(|item| item.entity_type == "novel.history");

        assert!(
            history.is_some(),
            "canonical chapter references must keep the history envelope live"
        );
        assert_eq!(history.unwrap().entity_key, work_key);
    }

    #[test]
    fn novel_projection_uses_chapter_number_and_latest_history_for_resume_progress() {
        let work_key = canonical_work_key("plugin.a", "/novel/1");
        let chapter_100_key = canonical_chapter_key(&work_key, "/chapter/100");
        let chapter_992_key = canonical_chapter_key(&work_key, "/chapter/992");
        let chapters = (1..=992)
            .map(|number| {
                json!({
                    "id":format!("chapter-{number}"),
                    "novelId":"local-novel",
                    "path":format!("/chapter/{number}"),
                    "title":format!("Chapter {number}"),
                    "order":992-number,
                    "chapterNumber":number,
                    "unread":number > 99
                })
            })
            .collect::<Vec<_>>();
        let doc = json!({
            "version":1,"scopeKey":"profile-a",
            "entries":[{"id":"local-novel","title":"Novel","path":"/novel/1","source":{"pluginId":"plugin.a"},"chapterCount":0}],
            "chapters":chapters,
            "progress":[],"history":[],"bookmarks":[]
        });
        let records = vec![
            V4WireRecord {
                server_seq: 1,
                domain: "novels".into(),
                entity_type: "novel.work".into(),
                entity_key: work_key.clone(),
                deleted: false,
                hlc: Hlc::new(1000, 0, "phone"),
                origin_device_id: "phone".into(),
                payload: json!({"pluginId":"plugin.a","url":"/novel/1"}),
                updated_at_ms: 1000,
            },
            V4WireRecord {
                server_seq: 2,
                domain: "novels".into(),
                entity_type: "novel.chapter".into(),
                entity_key: chapter_100_key.clone(),
                deleted: false,
                hlc: Hlc::new(1000, 1, "phone"),
                origin_device_id: "phone".into(),
                payload: json!({"workKey":work_key,"url":"/chapter/100","name":"Chapter 100","chapterNumber":100,"sourceOrder":892,"progressPercent":0.94}),
                updated_at_ms: 1000,
            },
            V4WireRecord {
                server_seq: 3,
                domain: "novels".into(),
                entity_type: "novel.chapter".into(),
                entity_key: chapter_992_key.clone(),
                deleted: false,
                hlc: Hlc::new(1000, 2, "phone"),
                origin_device_id: "phone".into(),
                payload: json!({"workKey":work_key,"url":"/chapter/992","name":"Chapter 992","chapterNumber":992,"sourceOrder":0,"isRead":false,"progressPercent":1.0}),
                updated_at_ms: 1000,
            },
            V4WireRecord {
                server_seq: 4,
                domain: "novels".into(),
                entity_type: "novel.history".into(),
                entity_key: work_key.clone(),
                deleted: false,
                hlc: Hlc::new(1010, 0, "phone"),
                origin_device_id: "phone".into(),
                payload: json!({"historyEntries":[{"chapterKey":chapter_100_key,"historyId":"visit-100","lastReadAtMs":990}]}),
                updated_at_ms: 1010,
            },
        ];

        let mut projected = doc.clone();
        apply_v4_records_to_desktop_novels(&mut projected, &records);
        assert_eq!(projected["progress"][0]["chapterId"], json!("chapter-100"));
        assert_eq!(projected["progress"][0]["locator"], Value::Null);
        assert!(
            (projected["progress"][0]["progressPercent"]
                .as_f64()
                .unwrap()
                - 0.10074596774193548)
                .abs()
                < 1e-9
        );

        let mut with_newer_desktop_progress = doc;
        with_newer_desktop_progress["progress"] = json!([{
            "novelId":"local-novel","chapterId":"chapter-992","chapterTitle":"Chapter 992",
            "progressPercent":0.999,"locator":"scroll:chapter-992:0.500000","updatedAt":1020
        }]);
        apply_v4_records_to_desktop_novels(&mut with_newer_desktop_progress, &records);
        assert_eq!(
            with_newer_desktop_progress["progress"][0]["chapterId"],
            json!("chapter-992")
        );
        assert_eq!(
            with_newer_desktop_progress["progress"][0]["locator"],
            json!("scroll:chapter-992:0.500000")
        );
    }

    #[test]
    fn desktop_novels_v4_roundtrip_handles_7k_chapters_in_linear_time() {
        let mut chapters = Vec::with_capacity(7_000);
        for i in 0..7_000 {
            chapters.push(json!({
                "id": format!("ch-{i}"),
                "novelId": "n-1",
                "path": format!("/novel/shadow-slave/chapter-{i}"),
                "name": format!("Chapter {i}"),
                "isRead": i < 2_500,
                "progress": if i < 2_500 { 1.0 } else { 0.0 },
                "position": i,
            }));
        }
        let doc = json!({
            "categories": [{ "id": "c-1", "name": "Reading", "order": 0 }],
            "novels": [{
                "id": "n-1",
                "pluginId": "novelfull",
                "path": "/novel/shadow-slave",
                "title": "Shadow Slave",
                "favorite": true,
                "categoryIds": ["c-1"]
            }],
            "chapters": chapters,
            "history": [{
                "novelId": "n-1",
                "chapterPath": "/novel/shadow-slave/chapter-2499",
                "readAt": 1700000000000_i64
            }]
        });

        let started = std::time::Instant::now();
        let exported = export_desktop_novels_to_v4(&doc, "desktop-1", 10_000);
        assert_eq!(exported.len(), 7_002); // 1 work + 7000 chapters + 1 history

        let wire: Vec<V4WireRecord> = exported
            .into_iter()
            .enumerate()
            .map(|(i, item)| V4WireRecord {
                server_seq: (i + 1) as i64,
                domain: item.domain,
                entity_type: item.entity_type,
                entity_key: item.entity_key,
                deleted: item.deleted,
                hlc: item.hlc,
                origin_device_id: "desktop-1".into(),
                payload: item.payload,
                updated_at_ms: 10_000,
            })
            .collect();

        let mut target = json!({});
        apply_v4_records_to_desktop_novels(&mut target, &wire);
        let elapsed = started.elapsed();

        assert_eq!(target["entries"].as_array().unwrap().len(), 1);
        assert_eq!(target["chapters"].as_array().unwrap().len(), 7_000);
        assert_eq!(target["history"].as_array().unwrap().len(), 1);
        assert!(
            elapsed.as_secs() < 5,
            "Expected O(N) desktop novel V4 roundtrip (< 5s), got {elapsed:?}"
        );
    }

    #[test]
    fn desktop_books_v4_roundtrip_preserves_highlights_bookmarks_covers_and_deletes() {
        let hash = "a".repeat(64);
        let doc = json!({
            "books": [{
                "id": "b-1",
                "assetFingerprint": hash.clone(),
                "title": "Dune",
                "author": "Frank Herbert",
                "subtype": "epub",
                "coverAssetSha256": "b".repeat(64),
                "coverAssetByteSize": 512,
                "coverAssetMimeType": "image/png"
            }],
            "bookProgress": [{"bookId":"b-1","location":"epubcfi(/6/2)","href":"epubcfi(/6/2)","progressPercent":0.42,"lastReadAt":55,"renderer":"epub"}],
            "bookHighlights": [{
                "highlightId": "hl-1",
                "bookId": "b-1",
                "startLocatorJson": {"type":"epub","entityId":"b-1","progression":0.2},
                "endLocatorJson": {"type":"epub","entityId":"b-1","progression":0.3},
                "selectedText": "Fear is the mind-killer",
                "colorArgb": 123456,
                "createdAtMs": 1,
                "updatedAtMs": 2
            }],
            "bookBookmarks": [{
                "bookmarkId": "bm-1",
                "bookId": "b-1",
                "location": "epubcfi(/6/4)",
                "href": "epubcfi(/6/4)",
                "progressPercent": 0.6,
                "label": "Chapter 3",
                "savedAt": 3
            }]
        });

        let exported = export_desktop_books_to_v4(&doc, "desktop-1", 10_000);
        let wire: Vec<V4WireRecord> = exported
            .into_iter()
            .enumerate()
            .map(|(i, item)| V4WireRecord {
                server_seq: (i + 1) as i64,
                domain: item.domain,
                entity_type: item.entity_type,
                entity_key: item.entity_key,
                deleted: item.deleted,
                hlc: item.hlc,
                origin_device_id: "desktop-1".into(),
                payload: item.payload,
                updated_at_ms: 10_000,
            })
            .collect();

        let mut target = doc.clone();
        apply_v4_records_to_desktop_books(&mut target, &wire);
        assert_eq!(target["books"].as_array().unwrap().len(), 1);
        assert_eq!(
            target["books"][0]["coverAssetSha256"],
            json!("b".repeat(64))
        );
        assert_eq!(target["bookProgress"][0]["progressPercent"], json!(0.42));
        assert_eq!(target["bookHighlights"].as_array().unwrap().len(), 1);
        assert_eq!(target["bookBookmarks"].as_array().unwrap().len(), 1);

        // Book delete tombstone removes book cleanly (never resurrects!).
        apply_v4_records_to_desktop_books(
            &mut target,
            &[V4WireRecord {
                server_seq: 99,
                domain: "books".into(),
                entity_type: "book.work".into(),
                entity_key: hash,
                deleted: true,
                hlc: Hlc::new(20_000, 0, "android-1"),
                origin_device_id: "android-1".into(),
                payload: Value::Null,
                updated_at_ms: 20_000,
            }],
        );
        assert!(target["books"].as_array().unwrap().is_empty());
    }

    #[test]
    fn pdf_page_numbers_round_trip_between_desktop_and_android() {
        let book = json!({"subtype":"pdf"});
        for (number, index) in [(1, 0), (2, 1), (39, 38), (40, 39)] {
            let row = json!({"pageIndex":number, "totalPages":40});
            let locator = reader_locator_from_desktop(&row, "desktop", Some(&book));
            assert_eq!(locator["pageIndex"], json!(index));
            let local = locator_to_local_fields(&locator, "desktop");
            assert_eq!(local["pageIndex"], json!(number));
        }
    }

    #[test]
    fn desktop_book_export_omits_invalid_cover_metadata_and_emits_android_reader_locator_shapes() {
        let sha = "c".repeat(64);
        let invalid_cover_doc = json!({
            "books": [{
                "id":"pdf-local", "assetFingerprint":sha, "title":"PDF", "subtype":"pdf",
                "coverAssetSha256":"d".repeat(64), "coverAssetByteSize":8_388_609, "coverAssetMimeType":"image/png"
            }],
            "bookProgress": [{
                "bookId":"pdf-local", "pageIndex":11, "totalPages":10, "progressPercent":0.75,
                "location":"{\"type\":\"pdf\",\"entityId\":\"pdf-local\",\"pageIndex\":4,\"pageOffset\":0.25,\"characterOffset\":8,\"totalPages\":10,\"documentProgression\":0.5}",
                "lastReadAt":100, "renderer":"pdf"
            }],
            "bookBookmarks": [{
                "bookId":"pdf-local", "bookmarkId":"mark", "pageIndex":5, "savedAt":100,
                "location":"{\"type\":\"pdf\",\"pageIndex\":4,\"pageOffset\":0.25,\"characterOffset\":8}"
            }]
        });
        let exported = export_desktop_books_to_v4(&invalid_cover_doc, "desktop-1", 10_000);
        let work = exported
            .iter()
            .find(|item| item.entity_type == "book.work")
            .unwrap();
        assert!(work.payload.get("coverSha256").is_none());
        assert!(work.payload.get("coverByteSize").is_none());
        assert!(work.payload.get("coverMimeType").is_none());
        let locator = &exported
            .iter()
            .find(|item| item.entity_type == "book.progress")
            .unwrap()
            .payload["locator"];
        assert_eq!(locator["type"], json!("pdf"));
        assert_eq!(locator["entityId"], json!("pdf-local"));
        assert_eq!(locator["pageIndex"], json!(9));
        assert_eq!(locator["totalPages"], json!(10));
        assert_eq!(locator["documentProgression"], json!(0.75));
        assert!(locator.get("progression").is_none());
        // The saved offsets were for index 4, not the current page.
        assert_eq!(locator["pageOffset"], json!(0.0));
        assert_eq!(locator["characterOffset"], Value::Null);
        let bookmark = &exported
            .iter()
            .find(|item| item.entity_type == "book.bookmark")
            .unwrap()
            .payload["locator"];
        assert_eq!(bookmark["pageIndex"], json!(4));
        assert_eq!(bookmark["pageOffset"], json!(0.25));
        assert_eq!(bookmark["characterOffset"], json!(8));

        let wire = exported
            .into_iter()
            .enumerate()
            .map(|(index, item)| V4WireRecord {
                server_seq: index as i64 + 1,
                domain: item.domain,
                entity_type: item.entity_type,
                entity_key: item.entity_key,
                deleted: item.deleted,
                hlc: item.hlc,
                origin_device_id: "android".into(),
                payload: item.payload,
                updated_at_ms: 10_000,
            })
            .collect::<Vec<_>>();
        let mut applied = invalid_cover_doc;
        apply_v4_records_to_desktop_books(&mut applied, &wire);
        let saved = &applied["bookProgress"][0];
        assert_eq!(applied["bookBookmarks"][0]["pageIndex"], json!(5));
        let position: Value = serde_json::from_str(saved["location"].as_str().unwrap()).unwrap();
        assert_eq!(position["pageIndex"], json!(9));
        assert_eq!(applied["bookProgress"][0]["href"], Value::Null);
        assert_eq!(applied["bookProgress"][0]["pageIndex"], json!(10));
        assert_eq!(applied["bookProgress"][0]["totalPages"], json!(10));
        assert_eq!(applied["bookProgress"][0]["renderer"], json!("pdf"));
        assert_eq!(applied["bookProgress"][0]["progressPercent"], json!(0.75));
    }

    #[test]
    fn android_epub_reader_locator_updates_position_without_fabricating_a_href() {
        let sha = "f".repeat(64);
        let mut state = json!({
            "books": [{"id":"fresh-epub","assetFingerprint":sha,"subtype":"epub"}],
            "bookProgress": []
        });
        apply_v4_records_to_desktop_books(
            &mut state,
            &[V4WireRecord {
                server_seq: 1,
                domain: "books".into(),
                entity_type: "book.progress".into(),
                entity_key: sha,
                deleted: false,
                hlc: Hlc::new(100, 0, "android"),
                origin_device_id: "android".into(),
                payload: json!({
                    "locator": {"type":"epub","entityId":"remote-book","cfi":"epubcfi(/6/12)","progression":0.25},
                    "progressPercent":0.25,
                    "lastReadAtMs":100
                }),
                updated_at_ms: 100,
            }],
        );

        assert_eq!(
            state["bookProgress"][0]["location"],
            json!("epubcfi(/6/12)")
        );
        assert!(state["bookProgress"][0]["href"].is_null());
        assert_eq!(state["bookProgress"][0]["renderer"], json!("epub"));
        assert_eq!(state["bookProgress"][0]["progressPercent"], json!(0.25));
    }

    #[test]
    fn book_recency_does_not_turn_transport_time_into_reading_time_on_round_trip() {
        let sha = "f".repeat(64);
        for timestamp in [
            None,
            Some(Value::Null),
            Some(json!(0)),
            Some(json!(-1)),
            Some(json!(420)),
        ] {
            let expected = timestamp
                .as_ref()
                .and_then(Value::as_i64)
                .unwrap_or(0)
                .max(0);
            let mut payload = json!({
                "locator": {"type":"epub", "href":"ch.xhtml"},
                "progressPercent": 0.25,
            });
            if let Some(timestamp) = timestamp {
                payload["lastReadAtMs"] = timestamp;
            }
            let mut doc = json!({
                "books": [{"id":"book", "assetFingerprint":sha, "subtype":"epub"}],
                "bookProgress": [],
            });
            let mut wire = V4WireRecord {
                server_seq: 1,
                domain: "books".into(),
                entity_type: "book.progress".into(),
                entity_key: sha.clone(),
                deleted: false,
                hlc: Hlc::new(900, 0, "phone"),
                origin_device_id: "phone".into(),
                payload,
                updated_at_ms: 900,
            };
            apply_v4_records_to_desktop_books(&mut doc, std::slice::from_ref(&wire));
            assert_eq!(doc["bookProgress"][0]["lastReadAt"], json!(expected));
            let exported = export_desktop_books_to_v4(&doc, "desktop", 1000);
            let reexport = exported
                .iter()
                .find(|item| item.entity_type == "book.progress")
                .unwrap();
            assert_eq!(reexport.payload["lastReadAtMs"], json!(expected));

            // Pending desktop reading further into the book survives the record, whatever its date;
            // only the time of the last read follows the later one.
            let mut local = doc.clone();
            local["bookProgress"][0]["lastReadAt"] = json!(300);
            local["bookProgress"][0]["progressPercent"] = json!(0.6);
            apply_v4_records_to_desktop_books(&mut local, std::slice::from_ref(&wire));
            assert_eq!(
                local["bookProgress"][0]["lastReadAt"],
                json!(expected.max(300))
            );
            assert_eq!(local["bookProgress"][0]["progressPercent"], json!(0.6));

            // A position behind the record gives way to it, even when it was read later.
            let mut behind = doc.clone();
            behind["bookProgress"][0]["lastReadAt"] = json!(5000);
            behind["bookProgress"][0]["progressPercent"] = json!(0.1);
            apply_v4_records_to_desktop_books(&mut behind, std::slice::from_ref(&wire));
            assert_eq!(behind["bookProgress"][0]["progressPercent"], json!(0.25));

            wire.payload["explicitResetHlc"] = json!(Hlc::new(600, 0, "phone"));
            apply_v4_records_to_desktop_books(&mut local, &[wire]);
            assert_eq!(local["bookProgress"][0]["lastReadAt"], json!(expected));
            assert_eq!(local["bookProgress"][0]["progressPercent"], json!(0.25));
        }
    }

    #[test]
    fn epub_reader_locator_href_round_trips_when_present() {
        let row = json!({
            "location": "{\"cfi\":\"epubcfi(/6/12)\",\"href\":\"OPS/chapter-1.xhtml\",\"progression\":0.25}",
            "progressPercent": 0.25
        });
        let exported = reader_locator_from_desktop(&row, "book-id", None);
        assert_eq!(exported["href"], json!("OPS/chapter-1.xhtml"));
        let local = locator_to_local_fields(&exported, "book-id");
        let resume = desktop_resume_view(&Value::Object(local.clone()));
        assert_eq!(resume.0.as_deref(), Some("epubcfi(/6/12)"));
        assert_eq!(resume.1.as_deref(), Some("OPS/chapter-1.xhtml"));
        assert_eq!(local["href"], json!("OPS/chapter-1.xhtml"));
    }

    #[test]
    fn a_desktop_epub_position_reaches_the_phone_as_a_readium_locator() {
        let row = json!({
            "location": "epubcfi(/6/8!/4/2/10)",
            "href": "OEBPS/c3.xhtml",
            "sectionProgression": 0.4,
            "progressPercent": 0.62
        });
        let exported = reader_locator_from_desktop(&row, "book-id", None);
        assert_eq!(exported["href"], json!("OEBPS/c3.xhtml"));
        assert_eq!(exported["progression"], json!(0.62));
        let readium: Value = serde_json::from_str(exported["cfi"].as_str().unwrap()).unwrap();
        assert_eq!(readium["href"], json!("OEBPS/c3.xhtml"));
        assert_eq!(readium["type"], json!("application/xhtml+xml"));
        assert_eq!(readium["locations"]["progression"], json!(0.4));
        assert_eq!(readium["locations"]["totalProgression"], json!(0.62));

        let back = locator_to_local_fields(&exported, "book-id");
        assert_eq!(back["location"], exported["cfi"]);
        assert_eq!(
            desktop_resume_view(&Value::Object(back.clone())).0.as_deref(),
            Some("epubcfi(/6/8!/4/2/10)")
        );
        assert_eq!(back["href"], json!("OEBPS/c3.xhtml"));
        assert_eq!(back["sectionProgression"], json!(0.4));
    }

    #[test]
    fn a_desktop_epub_chapter_is_named_by_its_path_in_the_book_file() {
        let book = json!({
            "subtype": "epub",
            "sectionsSummary": [
                { "href": "OEBPS/Text/c1.xhtml" },
                { "href": "OEBPS/Text/c2.xhtml" }
            ]
        });
        let row = json!({ "location": "epubcfi(/6/4!/4/2)", "href": "Text/c2.xhtml#n1", "progressPercent": 0.6 });
        let exported = reader_locator_from_desktop(&row, "book-id", Some(&book));
        assert_eq!(exported["href"], json!("OEBPS/Text/c2.xhtml#n1"));
        let readium: Value = serde_json::from_str(exported["cfi"].as_str().unwrap()).unwrap();
        assert_eq!(readium["href"], json!("OEBPS/Text/c2.xhtml#n1"));
        assert_eq!(
            epub_package_href(Some(&book), "OEBPS/Text/c1.xhtml"),
            "OEBPS/Text/c1.xhtml"
        );
        assert_eq!(
            epub_package_href(Some(&book), "missing.xhtml"),
            "missing.xhtml"
        );
    }

    #[test]
    fn a_desktop_epub_chapter_without_an_exact_page_still_names_the_chapter_to_the_phone() {
        let row = json!({ "location": null, "href": "OEBPS/c1.xhtml", "progressPercent": 0.9 });
        let exported = reader_locator_from_desktop(&row, "book-id", None);
        let readium: Value = serde_json::from_str(exported["cfi"].as_str().unwrap()).unwrap();
        assert_eq!(readium["href"], json!("OEBPS/c1.xhtml"));
        assert!(readium["locations"].get("epubcfi").is_none());
        assert!(readium["locations"].get("progression").is_none());
        let back = locator_to_local_fields(&exported, "book-id");
        assert_eq!(back["href"], json!("OEBPS/c1.xhtml"));
    }

    #[test]
    fn a_phone_epub_position_keeps_its_chapter_and_depth_on_the_desktop() {
        let phone_locator = r#"{"href":"OEBPS/c2.xhtml","type":"application/xhtml+xml","locations":{"progression":0.5,"position":7,"totalProgression":0.41}}"#;
        let incoming = json!({
            "cfi": phone_locator,
            "href": null,
            "progression": 0.41,
            "entityId": "epub:sha256:abc"
        });
        let local = locator_to_local_fields(&incoming, "book-id");
        assert_eq!(local["location"], json!(phone_locator));
        assert_eq!(local["href"], json!("OEBPS/c2.xhtml"));
        assert_eq!(local["sectionProgression"], json!(0.5));

        // Sending it back gives the phone the very locator it wrote.
        let mut row = Value::Object(local.clone());
        row["progressPercent"] = json!(0.41);
        let exported = reader_locator_from_desktop(&row, "book-id", None);
        assert_eq!(exported["cfi"], json!(phone_locator));
        assert_eq!(exported["href"], json!("OEBPS/c2.xhtml"));
    }

    fn book_progress_record(sha: &str, payload: Value, at: i64, device: &str) -> V4WireRecord {
        V4WireRecord {
            server_seq: 1,
            domain: "books".into(),
            entity_type: "book.progress".into(),
            entity_key: sha.to_owned(),
            deleted: false,
            hlc: Hlc::new(at, 0, device),
            origin_device_id: device.into(),
            payload,
            updated_at_ms: at,
        }
    }

    fn exported_book_progress(doc: &Value) -> Value {
        export_desktop_books_to_v4(doc, "desktop", 1_000)
            .into_iter()
            .find(|item| item.entity_type == "book.progress")
            .expect("book progress exported")
            .payload
    }

    /// What the desktop reader resumes from: it reads only the row's `location` (a CFI, or a
    /// Readium locator whose `href`, `locations.progression` and `locations.epubcfi` it uses).
    fn desktop_resume_view(row: &Value) -> (Option<String>, Option<String>, Option<f64>) {
        let location = row["location"].as_str().unwrap_or_default();
        let parsed = serde_json::from_str::<Value>(location).ok();
        let cfi = parsed
            .as_ref()
            .and_then(|value| value.pointer("/locations/epubcfi"))
            .and_then(Value::as_str)
            .or(Some(location).filter(|value| value.starts_with("epubcfi(")))
            .map(str::to_owned);
        let href = parsed
            .as_ref()
            .and_then(|value| value.get("href"))
            .and_then(Value::as_str)
            .map(str::to_owned);
        let section = parsed
            .as_ref()
            .and_then(|value| value.pointer("/locations/progression"))
            .and_then(Value::as_f64);
        (cfi, href, section)
    }

    #[test]
    fn a_phone_hybrid_epub_locator_with_a_stale_cfi_round_trips_through_the_desktop_without_losing_its_chapter() {
        let sha = "c".repeat(64);
        // The phone moved on to chapter 5; the epub.js CFI it still carries points into chapter 2
        // (spine step /6/4), so only href and progression tell where the reader is.
        let phone_locator = r#"{"href":"OEBPS/Text/c5.xhtml","type":"application/xhtml+xml","locations":{"epubcfi":"epubcfi(/6/4!/4/2/6)","fragments":["p7"],"position":12,"progression":0.3,"totalProgression":0.55}}"#;
        let phone_payload = json!({
            "locator": {"type":"epub","entityId":"epub:sha256:ccc","cfi":phone_locator,"href":"OEBPS/Text/c5.xhtml","progression":0.55},
            "progressPercent": 0.55,
            "lastReadAtMs": 500
        });
        let mut desktop = json!({
            "books": [{"id":"book","assetFingerprint":sha,"subtype":"epub",
                "sectionsSummary":[{"href":"OEBPS/Text/c2.xhtml"},{"href":"OEBPS/Text/c5.xhtml"}]}],
            "bookProgress": []
        });
        apply_v4_records_to_desktop_books(
            &mut desktop,
            &[book_progress_record(&sha, phone_payload.clone(), 500, "phone")],
        );

        // phone -> desktop: the reader must still see the phone's chapter and depth beside the CFI.
        let row = desktop["bookProgress"][0].clone();
        assert_eq!(row["href"], json!("OEBPS/Text/c5.xhtml"));
        assert_eq!(row["sectionProgression"], json!(0.3));
        assert_eq!(row["progressPercent"], json!(0.55));
        assert_eq!(row["lastReadAt"], json!(500));
        assert_eq!(row["renderer"], json!("epub"));
        assert_eq!(
            desktop_resume_view(&row),
            (
                Some("epubcfi(/6/4!/4/2/6)".to_owned()),
                Some("OEBPS/Text/c5.xhtml".to_owned()),
                Some(0.3)
            ),
            "desktop row lost the hybrid's chapter metadata: {row}"
        );

        // desktop -> phone: the phone gets back the very locator it wrote.
        let back = exported_book_progress(&desktop);
        assert_eq!(back["locator"]["cfi"], json!(phone_locator), "wire: {back}");
        assert_eq!(back["locator"]["href"], json!("OEBPS/Text/c5.xhtml"));
        assert_eq!(back["locator"]["progression"], json!(0.55));
        assert_eq!(back["progressPercent"], json!(0.55));
        assert_eq!(back["lastReadAtMs"], json!(500));

        // Another desktop that receives this export keeps the same chapter, depth and CFI.
        let mut other = json!({ "books": desktop["books"].clone(), "bookProgress": [] });
        apply_v4_records_to_desktop_books(&mut other, &[book_progress_record(&sha, back, 600, "desktop")]);
        assert_eq!(other["bookProgress"][0]["location"], json!(phone_locator));
        assert_eq!(other["bookProgress"][0]["href"], json!("OEBPS/Text/c5.xhtml"));
        assert_eq!(other["bookProgress"][0]["sectionProgression"], json!(0.3));
    }

    #[test]
    fn a_desktop_epub_position_round_trips_through_the_phone_with_chapter_depth_and_cfi() {
        let sha = "d".repeat(64);
        let mut desktop = json!({
            "books": [{"id":"book","assetFingerprint":sha,"subtype":"epub",
                "sectionsSummary":[{"href":"OEBPS/Text/c1.xhtml"},{"href":"OEBPS/Text/c2.xhtml"}]}],
            "bookProgress": [{"bookId":"book","location":"epubcfi(/6/4!/4/2/10)","href":"Text/c2.xhtml",
                "sectionProgression":0.4,"progressPercent":0.62,"lastReadAt":700,"renderer":"epub"}]
        });
        let to_phone = exported_book_progress(&desktop);
        let hybrid: Value =
            serde_json::from_str(to_phone["locator"]["cfi"].as_str().unwrap()).unwrap();
        assert_eq!(hybrid["href"], json!("OEBPS/Text/c2.xhtml"));
        assert_eq!(hybrid["locations"]["epubcfi"], json!("epubcfi(/6/4!/4/2/10)"));
        assert_eq!(hybrid["locations"]["progression"], json!(0.4));
        assert_eq!(hybrid["locations"]["totalProgression"], json!(0.62));

        // The phone opens it without moving and syncs it back unchanged.
        let mut other_desktop = json!({
            "books": desktop["books"].clone(),
            "bookProgress": []
        });
        for doc in [&mut desktop, &mut other_desktop] {
            apply_v4_records_to_desktop_books(
                doc,
                &[book_progress_record(&sha, to_phone.clone(), 800, "phone")],
            );
            let row = doc["bookProgress"][0].clone();
            assert_eq!(row["href"], json!("OEBPS/Text/c2.xhtml"));
            assert_eq!(row["sectionProgression"], json!(0.4));
            assert_eq!(
                desktop_resume_view(&row).0.as_deref(),
                Some("epubcfi(/6/4!/4/2/10)"),
                "row: {row}"
            );
            // And the next export hands the phone the same locator again.
            assert_eq!(exported_book_progress(doc)["locator"], to_phone["locator"]);
        }
    }

    #[test]
    fn desktop_book_apply_creates_canonical_id_and_all_v4_work_fields() {
        let sha = "e".repeat(64);
        let mut state = json!({"booksLibraryUi":{"search":"preserve"},"updatedAtMs":7});
        apply_v4_records_to_desktop_books(
            &mut state,
            &[V4WireRecord {
                server_seq: 1,
                domain: "books".into(),
                entity_type: "book.work".into(),
                entity_key: sha.clone(),
                deleted: false,
                hlc: Hlc::new(20, 0, "android"),
                origin_device_id: "android".into(),
                payload: json!({
                    "subtype":"pdf", "fileSha256":sha, "mimeType":"application/pdf", "byteSize":321,
                    "title":"Local PDF", "author":"Reader", "description":"Description", "pageCount":12,
                    "createdAtMs":10, "updatedAtMs":20, "coverSha256":"f".repeat(64),
                    "coverByteSize":1024, "coverMimeType":"image/jpeg", "hasCover":true
                }),
                updated_at_ms: 20,
            }],
        );

        let book = &state["books"][0];
        assert_eq!(book["id"], json!(format!("pdf:sha256:{}", "e".repeat(64))));
        assert_eq!(book["assetFingerprint"], json!("e".repeat(64)));
        assert_eq!(book["subtype"], json!("pdf"));
        assert_eq!(book["mimeType"], json!("application/pdf"));
        assert_eq!(book["byteSize"], json!(321));
        assert_eq!(book["title"], json!("Local PDF"));
        assert_eq!(book["author"], json!("Reader"));
        assert_eq!(book["description"], json!("Description"));
        assert_eq!(book["pageCount"], json!(12));
        assert_eq!(book["createdAt"], json!(10));
        assert_eq!(book["updatedAt"], json!(20));
        assert_eq!(book["coverAssetSha256"], json!("f".repeat(64)));
        assert_eq!(book["coverAssetByteSize"], json!(1024));
        assert_eq!(book["coverAssetMimeType"], json!("image/jpeg"));
        assert_eq!(book["hasCover"], json!(true));
        assert_eq!(state["version"], json!(1));
        assert_eq!(state["booksLibraryUi"]["search"], json!("preserve"));
        assert_eq!(state["updatedAtMs"], json!(7));
    }

    #[test]
    fn bulk_chapter_batch_selects_latest_history_chapter_in_both_orders() {
        let work_key = canonical_work_key("src", "/novel/1");
        let ch149_key = canonical_chapter_key(&work_key, "/novel/1/ch/149");
        let ch150_key = canonical_chapter_key(&work_key, "/novel/1/ch/150");
        let ch159_key = canonical_chapter_key(&work_key, "/novel/1/ch/159");

        let make_doc = || {
            json!({
                "version": 1,
                "entries": [{
                    "id": "n1",
                    "sourceId": "src",
                    "path": "/novel/1",
                    "title": "Novel 1",
                }],
                "chapters": [
                    { "id": "c149", "novelId": "n1", "path": "/novel/1/ch/149", "title": "Ch 149", "order": 148, "chapterNumber": 149.0, "unread": true, "progress": 0.74 },
                    { "id": "c150", "novelId": "n1", "path": "/novel/1/ch/150", "title": "Ch 150", "order": 149, "chapterNumber": 150.0, "unread": true, "progress": 0.0 },
                    { "id": "c159", "novelId": "n1", "path": "/novel/1/ch/159", "title": "Ch 159", "order": 158, "chapterNumber": 159.0, "unread": true, "progress": 0.0 }
                ],
                "progress": [{
                    "novelId": "n1",
                    "chapterId": "c149",
                    "chapterTitle": "Ch 149",
                    "progressPercent": 0.74,
                    "locator": "old-locator-149",
                    "updatedAt": 1000
                }],
                "bookmarks": [],
                "history": []
            })
        };

        let commit_ts = 20_000_i64;
        let read_ts = 19_500_i64; // slightly earlier than commit_ts, as in real Mobile bulk sync

        let rec_159 = V4WireRecord {
            server_seq: 1,
            domain: "novels".into(),
            entity_type: "novel.chapter".into(),
            entity_key: ch159_key.clone(),
            deleted: false,
            updated_at_ms: commit_ts,
            hlc: Hlc::new(commit_ts, 1, "mobile-1"),
            origin_device_id: "mobile-1".into(),
            payload: json!({
                "workKey": work_key,
                "chapterUrl": "/novel/1/ch/159",
                "name": "Ch 159",
                "chapterNumber": 159.0,
                "isRead": false,
                "progressPercent": 0.89,
            }),
        };
        let rec_150 = V4WireRecord {
            server_seq: 2,
            domain: "novels".into(),
            entity_type: "novel.chapter".into(),
            entity_key: ch150_key.clone(),
            deleted: false,
            updated_at_ms: commit_ts,
            hlc: Hlc::new(commit_ts, 2, "mobile-1"),
            origin_device_id: "mobile-1".into(),
            payload: json!({
                "workKey": work_key,
                "chapterUrl": "/novel/1/ch/150",
                "name": "Ch 150",
                "chapterNumber": 150.0,
                "isRead": true,
                "progressPercent": 1.0,
            }),
        };
        let rec_149 = V4WireRecord {
            server_seq: 3,
            domain: "novels".into(),
            entity_type: "novel.chapter".into(),
            entity_key: ch149_key.clone(),
            deleted: false,
            updated_at_ms: commit_ts,
            hlc: Hlc::new(commit_ts, 3, "mobile-1"),
            origin_device_id: "mobile-1".into(),
            payload: json!({
                "workKey": work_key,
                "chapterUrl": "/novel/1/ch/149",
                "name": "Ch 149",
                "chapterNumber": 149.0,
                "isRead": true,
                "progressPercent": 1.0,
            }),
        };
        let rec_history = V4WireRecord {
            server_seq: 4,
            domain: "novels".into(),
            entity_type: "novel.history".into(),
            entity_key: work_key.clone(),
            deleted: false,
            updated_at_ms: commit_ts,
            hlc: Hlc::new(commit_ts, 4, "mobile-1"),
            origin_device_id: "mobile-1".into(),
            payload: json!({
                "chapterKey": ch159_key,
                "lastReadAtMs": read_ts,
                "historyEntries": [
                    { "chapterKey": ch149_key, "lastReadAtMs": read_ts - 60_000 },
                    { "chapterKey": ch150_key, "lastReadAtMs": read_ts - 30_000 },
                    { "chapterKey": ch159_key, "lastReadAtMs": read_ts }
                ],
            }),
        };

        // Descending order: 159, 150, 149, history
        let mut desc_doc = make_doc();
        apply_v4_records_to_desktop_novels(
            &mut desc_doc,
            &[
                rec_159.clone(),
                rec_150.clone(),
                rec_149.clone(),
                rec_history.clone(),
            ],
        );
        let desc_prog = &desc_doc["progress"][0];
        assert_eq!(desc_prog["chapterId"], json!("c159"));
        assert_eq!(desc_prog["progressPercent"], json!(0.89));

        // Ascending order: 149, 150, 159, history
        let mut asc_doc = make_doc();
        apply_v4_records_to_desktop_novels(&mut asc_doc, &[rec_149, rec_150, rec_159, rec_history]);
        let asc_prog = &asc_doc["progress"][0];
        assert_eq!(asc_prog["chapterId"], json!("c159"));
        assert_eq!(asc_prog["progressPercent"], json!(0.89));
    }
}
