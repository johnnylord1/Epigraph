//! Sync V4 mappings for Suwayomi comic extension stores, installed packages and preferences.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use super::db::{V4IncomingItem, V4WireRecord};
use super::hlc::Hlc;
use crate::syncd::source_preferences::{self, PreferenceValue};

const DOMAIN_EXTENSIONS: &str = "extensions";
const DOMAIN_PREFERENCES: &str = "preferences";
const ENTITY_REPO: &str = "extension.repo";
const ENTITY_INSTALLED: &str = "extension.installed";
const ENTITY_PREF: &str = "extension.pref";

/// Drops Suwayomi's index filename while preserving a stable public URL identity.
pub fn normalize_comic_repository_base(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let (root, filename) = trimmed.rsplit_once('/')?;
    let candidate = if ["index.min.json", "index.json", "index.pb", "repo.json"]
        .iter()
        .any(|suffix| filename.eq_ignore_ascii_case(suffix))
    {
        root
    } else {
        trimmed
    };
    let canonical = crate::syncd::models::canonicalize_public_novel_repository_url(candidate)?;
    let normalized = rewrite_github_raw_base(&canonical).unwrap_or(canonical);
    Some(format!("{}/", normalized.trim_end_matches('/')))
}

fn rewrite_github_raw_base(canonical: &str) -> Option<String> {
    let parsed = url::Url::parse(canonical).ok()?;
    if parsed.scheme() != "https"
        || !parsed
            .host_str()
            .is_some_and(|host| host.eq_ignore_ascii_case("github.com"))
    {
        return None;
    }
    let segments: Vec<&str> = parsed
        .path_segments()?
        .filter(|segment| !segment.is_empty())
        .collect();
    if segments.len() >= 4 && segments[2] == "raw" {
        let rest = segments[3..].join("/");
        return Some(format!(
            "https://raw.githubusercontent.com/{}/{}/{rest}",
            segments[0], segments[1]
        ));
    }
    None
}

fn repository_urls(inventory: &Value) -> Vec<String> {
    let mut urls: Vec<String> = Vec::new();
    for raw in inventory
        .pointer("/extensionStores/nodes")
        .or_else(|| inventory.get("extensionStores"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|store| store.get("indexUrl").and_then(Value::as_str))
        .chain(
            inventory
                .pointer("/settings/extensionRepos")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str),
        )
    {
        if let Some(url) = normalize_comic_repository_base(raw) {
            if !urls.iter().any(|known| {
                normalize_comic_repository_base(known).as_deref()
                    == normalize_comic_repository_base(&url).as_deref()
            }) {
                urls.push(raw.trim().to_string());
            }
        }
    }
    urls
}

fn has_comic_repository_index_suffix(raw: &str) -> bool {
    raw.trim()
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .is_some_and(|filename| {
            ["index.min.json", "index.json", "index.pb", "repo.json"]
                .iter()
                .any(|suffix| filename.eq_ignore_ascii_case(suffix))
        })
}

/// Exports configured stores, including empty stores, and installed extension records.
pub fn export_comic_extension_records(
    inventory: &Value,
    _sources: &[Value],
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    let mut items = BTreeMap::<(String, String), Value>::new();
    for index_url in repository_urls(inventory) {
        let Some(base_url) = normalize_comic_repository_base(&index_url) else {
            continue;
        };
        let mut payload = json!({"kind":"comic","baseUrl":base_url,"name":base_url});
        if has_comic_repository_index_suffix(&index_url) {
            payload["indexUrl"] = json!(index_url);
        }
        items.insert(
            (ENTITY_REPO.to_string(), format!("comic:{base_url}")),
            payload,
        );
    }
    let listed = inventory
        .pointer("/extensions/nodes")
        .or_else(|| inventory.get("extensions"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_else(|| {
            _sources
                .iter()
                .filter_map(|source| {
                    let extension = source.get("extension")?;
                    (extension.get("isInstalled").and_then(Value::as_bool) == Some(true)).then(
                        || {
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
                        },
                    )
                })
                .collect()
        });
    for extension in listed {
        if extension.get("isInstalled").and_then(Value::as_bool) != Some(true) {
            continue;
        }
        let Some(package_id) = extension
            .get("pkgName")
            .or_else(|| extension.get("packageId"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|id| !id.is_empty() && *id != "eu.kanade.tachiyomi.source.local")
        else {
            continue;
        };
        let mut payload = json!({"kind":"comic","packageId":package_id});
        payload["name"] = extension
            .get("name")
            .and_then(Value::as_str)
            .filter(|name| !name.trim().is_empty())
            .map_or_else(|| json!(package_id), |name| json!(name));
        payload["versionName"] = extension
            .get("versionName")
            .cloned()
            .unwrap_or_else(|| json!(""));
        payload["versionCode"] = extension.get("versionCode").cloned().unwrap_or(Value::Null);
        payload["lang"] = extension.get("lang").cloned().unwrap_or_else(|| json!(""));
        payload["isNsfw"] = extension.get("isNsfw").cloned().unwrap_or(Value::Null);
        if let Some(repo_url) = extension
            .get("repoUrl")
            .and_then(Value::as_str)
            .filter(|repo_url| normalize_comic_repository_base(repo_url).is_some())
        {
            payload["repoUrl"] = json!(repo_url);
        }
        items.insert(
            (ENTITY_INSTALLED.to_string(), format!("comic:{package_id}")),
            payload,
        );
    }
    items
        .into_iter()
        .enumerate()
        .map(
            |(counter, ((entity_type, entity_key), payload))| V4IncomingItem {
                domain: DOMAIN_EXTENSIONS.to_string(),
                entity_type,
                entity_key,
                hlc: Hlc::new(base_ts_ms.max(1), counter as i64, device_id),
                deleted: false,
                payload,
                client_mutation_id: None,
            },
        )
        .collect()
}

fn v4_value_type(value: &PreferenceValue) -> &'static str {
    value.value_type()
}

/// Exports only non-default values unless a matching V4 key is already tracked.
pub fn export_comic_preferences(
    source_inventory: &Value,
    tracked_keys: &BTreeSet<String>,
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    let mut items = BTreeMap::<String, Value>::new();
    for source in source_inventory
        .get("sources")
        .and_then(|sources| sources.get("nodes"))
        .or_else(|| source_inventory.get("sources"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(source_id) = source.get("id").and_then(Value::as_str) else {
            continue;
        };
        if !source_preferences::is_valid_source_id(source_id) {
            continue;
        }
        let offered = source_preferences::parse_offered_preferences(source.get("preferences"));
        for preference in offered {
            if !source_preferences::is_syncable_key(&preference.key) {
                continue;
            }
            let tracked = tracked_keys.contains(&format!("{source_id}:{}", preference.key));
            let Some(value) = preference.current.clone() else {
                continue;
            };
            if !tracked && preference.default.as_ref() == Some(&value) {
                continue;
            }
            if !value.is_syncable() || !preference.accepts(&value) {
                continue;
            }
            let key = format!("comic:{source_id}:{}", preference.key);
            items.insert(
                key,
                json!({"valueType":v4_value_type(&value),"value":value.to_json()}),
            );
        }
    }
    items
        .into_iter()
        .enumerate()
        .map(|(counter, (entity_key, payload))| V4IncomingItem {
            domain: DOMAIN_PREFERENCES.to_string(),
            entity_type: ENTITY_PREF.to_string(),
            entity_key,
            hlc: Hlc::new(base_ts_ms.max(1), counter as i64, device_id),
            deleted: false,
            payload,
            client_mutation_id: None,
        })
        .collect()
}

/// Desired changes from remote repo declarations. Removal is only planned for a currently
/// configured local store, so an unknown tombstone cannot cause an unrelated delete.
pub fn comic_repo_projection_plan(
    records: &[V4WireRecord],
    configured_urls: &[String],
) -> Vec<(String, bool)> {
    let configured = configured_urls
        .iter()
        .filter_map(|url| normalize_comic_repository_base(url))
        .collect::<BTreeSet<_>>();
    let mut desired = BTreeMap::<String, bool>::new();
    for record in records
        .iter()
        .filter(|record| record.domain == DOMAIN_EXTENSIONS && record.entity_type == ENTITY_REPO)
    {
        if record
            .payload
            .get("kind")
            .and_then(Value::as_str)
            .is_some_and(|kind| kind != "comic")
        {
            continue;
        }
        let key_base = record
            .entity_key
            .strip_prefix("comic:")
            .and_then(normalize_comic_repository_base);
        let payload_base = record
            .payload
            .get("baseUrl")
            .and_then(Value::as_str)
            .and_then(normalize_comic_repository_base);
        if key_base
            .as_ref()
            .zip(payload_base.as_ref())
            .is_some_and(|(key, payload)| key != payload)
        {
            continue;
        }
        let Some(base) = payload_base.or(key_base) else {
            continue;
        };
        desired.insert(base, record.deleted);
    }
    desired
        .into_iter()
        .filter_map(|(base, deleted)| {
            if deleted {
                configured.contains(&base).then_some((base, true))
            } else {
                (!configured.contains(&base)).then_some((base, false))
            }
        })
        .collect()
}

/// Returns an applyable preference only for a valid comic key and strict V4 value type.
pub fn comic_preference_projection(
    record: &V4WireRecord,
) -> Option<(String, String, PreferenceValue)> {
    if record.domain != DOMAIN_PREFERENCES || record.entity_type != ENTITY_PREF || record.deleted {
        return None;
    }
    let mut parts = record.entity_key.splitn(3, ':');
    let (Some("comic"), Some(source_id), Some(key)) = (parts.next(), parts.next(), parts.next())
    else {
        return None;
    };
    if !source_preferences::is_valid_source_id(source_id)
        || !source_preferences::is_syncable_key(key)
    {
        return None;
    }
    let value_type = match record.payload.get("valueType")?.as_str()? {
        "boolean" | "BOOLEAN" => "boolean",
        "string" | "STRING" => "string",
        "string_set" | "STRING_SET" => "string_set",
        _ => return None,
    };
    let value = PreferenceValue::from_typed(value_type, record.payload.get("value")?)?;
    value
        .is_syncable()
        .then(|| (source_id.to_string(), key.to_string(), value))
}

pub fn comic_preference_identity(record: &V4WireRecord) -> Option<(String, String)> {
    if record.domain != DOMAIN_PREFERENCES || record.entity_type != ENTITY_PREF {
        return None;
    }
    let mut parts = record.entity_key.splitn(3, ':');
    let (Some("comic"), Some(source_id), Some(key)) = (parts.next(), parts.next(), parts.next())
    else {
        return None;
    };
    (source_preferences::is_valid_source_id(source_id) && source_preferences::is_syncable_key(key))
        .then(|| (source_id.to_string(), key.to_string()))
}

/// Diffs a confirmed local snapshot against V4's latest comic extension state. Callers must not
/// use an incomplete/failed Suwayomi response as `current`.
pub fn diff_comic_extension_records(
    previous: &[V4WireRecord],
    current: Vec<V4IncomingItem>,
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    diff_comic_extension_records_with_local_state(
        previous,
        current,
        &BTreeSet::new(),
        device_id,
        base_ts_ms,
    )
}

/// Diffs a local snapshot while retaining remote preferences for sources that are not installed
/// yet and remote package declarations that this device has never successfully installed. A
/// missing package becomes a tombstone only after it was present in the local installed set.
pub fn diff_comic_extension_records_with_local_state(
    previous: &[V4WireRecord],
    current: Vec<V4IncomingItem>,
    locally_installed_packages: &BTreeSet<String>,
    device_id: &str,
    base_ts_ms: i64,
) -> Vec<V4IncomingItem> {
    let mut desired = current
        .into_iter()
        .map(|item| ((item.entity_type.clone(), item.entity_key.clone()), item))
        .collect::<BTreeMap<_, _>>();
    for record in previous.iter().filter(|record| {
        !record.deleted
            && record.domain == DOMAIN_PREFERENCES
            && record.entity_type == ENTITY_PREF
            && comic_preference_identity(record).is_some()
    }) {
        desired
            .entry((record.entity_type.clone(), record.entity_key.clone()))
            .or_insert_with(|| V4IncomingItem {
                domain: record.domain.clone(),
                entity_type: record.entity_type.clone(),
                entity_key: record.entity_key.clone(),
                hlc: record.hlc.clone(),
                deleted: false,
                payload: record.payload.clone(),
                client_mutation_id: None,
            });
    }
    let mut output = Vec::new();
    for record in previous.iter().filter(|record| {
        (record.domain == DOMAIN_EXTENSIONS
            && matches!(record.entity_type.as_str(), ENTITY_REPO | ENTITY_INSTALLED)
            && record.entity_key.starts_with("comic:"))
            || (record.domain == DOMAIN_PREFERENCES
                && record.entity_type == ENTITY_PREF
                && record.entity_key.starts_with("comic:"))
    }) {
        if let Some(mut next) =
            desired.remove(&(record.entity_type.clone(), record.entity_key.clone()))
        {
            if !record.deleted
                && desktop_payload_already_matches(
                    &record.entity_type,
                    &record.payload,
                    &next.payload,
                )
            {
                continue;
            }
            if !record.deleted && record.entity_type == ENTITY_REPO {
                preserve_hydrated_repo_name(&record.payload, &mut next.payload);
            }
            next.hlc = Hlc::new(base_ts_ms.max(1), output.len() as i64, device_id);
            output.push(next);
        } else if !record.deleted {
            if record.entity_type == ENTITY_INSTALLED
                && !locally_installed_packages
                    .contains(record.entity_key.trim_start_matches("comic:"))
            {
                continue;
            }
            output.push(V4IncomingItem {
                domain: record.domain.clone(),
                entity_type: record.entity_type.clone(),
                entity_key: record.entity_key.clone(),
                hlc: Hlc::new(base_ts_ms.max(1), output.len() as i64, device_id),
                deleted: true,
                payload: json!({}),
                client_mutation_id: None,
            });
        }
    }
    let output_offset = output.len() as i64;
    output.extend(
        desired
            .into_values()
            .enumerate()
            .map(|(counter, mut item)| {
                item.hlc = Hlc::new(base_ts_ms.max(1), output_offset + counter as i64, device_id);
                item
            }),
    );
    output
}

fn desktop_payload_already_matches(entity_type: &str, stored: &Value, next: &Value) -> bool {
    let (Some(stored_obj), Some(next_obj)) = (stored.as_object(), next.as_object()) else {
        return stored == next;
    };
    for (key, next_val) in next_obj {
        if key == "__v4FieldHlc" {
            continue;
        }
        let stored_val = stored_obj.get(key);
        if entity_type == ENTITY_REPO && key == "name" {
            let base = next_obj
                .get("baseUrl")
                .and_then(Value::as_str)
                .unwrap_or_default();
            if next_val.as_str() == Some(base)
                && stored_val
                    .and_then(Value::as_str)
                    .is_some_and(|s| !s.trim().is_empty())
            {
                continue;
            }
        }
        if entity_type == ENTITY_INSTALLED && key == "repoUrl" {
            let stored_base = stored_val
                .and_then(Value::as_str)
                .and_then(normalize_comic_repository_base);
            let next_base = next_val
                .as_str()
                .and_then(normalize_comic_repository_base);
            if stored_base.is_some() && stored_base == next_base {
                continue;
            }
        }
        if stored_val != Some(next_val) {
            return false;
        }
    }
    true
}

fn preserve_hydrated_repo_name(stored: &Value, next: &mut Value) {
    let Some(next_obj) = next.as_object_mut() else {
        return;
    };
    let base = next_obj
        .get("baseUrl")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    if next_obj.get("name").and_then(Value::as_str) == Some(base.as_str()) {
        if let Some(hydrated) = stored
            .get("name")
            .and_then(Value::as_str)
            .filter(|name| !name.trim().is_empty() && *name != base.as_str())
        {
            next_obj.insert("name".to_string(), json!(hydrated));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn repository_urls_share_a_base_identity_across_index_formats() {
        assert_eq!(
            normalize_comic_repository_base("https://example.org/repo/index.min.json/"),
            Some("https://example.org/repo/".to_string())
        );
        assert_eq!(
            normalize_comic_repository_base("https://example.org/repo/INDEX.PB"),
            Some("https://example.org/repo/".to_string())
        );
        assert_eq!(
            normalize_comic_repository_base(
                "https://github.com/keiyoushi/extensions/raw/repo/index.pb"
            ),
            Some("https://raw.githubusercontent.com/keiyoushi/extensions/repo/".to_string())
        );
        assert_eq!(
            normalize_comic_repository_base("http://192.168.1.2/repo/index.json"),
            None
        );
    }

    #[test]
    fn exports_configured_public_repositories_even_without_installed_extensions() {
        let inventory = json!({
            "extensionStores": [
                {"indexUrl":"https://example.org/repo/index.pb"},
                {"indexUrl":"https://example.org/repo/index.min.json"},
                {"indexUrl":"https://private.local/repo/index.min.json"}
            ],
            "extensions": []
        });
        let records = export_comic_extension_records(&inventory, &[], "desktop", 10);
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].entity_type, "extension.repo");
        assert_eq!(records[0].entity_key, "comic:https://example.org/repo/");
        assert_eq!(records[0].payload["kind"], "comic");
        assert_eq!(records[0].payload["baseUrl"], "https://example.org/repo/");
        assert_eq!(
            records[0].payload["indexUrl"],
            "https://example.org/repo/index.pb"
        );
    }

    #[test]
    fn installed_extension_export_uses_the_comic_contract_without_private_store_urls() {
        let inventory = json!({"extensions":[
            {"pkgName":"org.example.reader","isInstalled":true,"versionName":"1.2.3","versionCode":"123","lang":"en","isNsfw":false,"repoUrl":"https://example.org/repo/index.pb"},
            {"pkgName":"org.example.local","isInstalled":true,"repoUrl":"https://192.168.1.5/repo/index.pb"}
        ]});
        let records = export_comic_extension_records(&inventory, &[], "desktop", 10);
        assert_eq!(records.len(), 2);
        let public = records
            .iter()
            .find(|record| record.entity_key == "comic:org.example.reader")
            .unwrap();
        assert_eq!(public.entity_type, "extension.installed");
        assert_eq!(public.payload["kind"], "comic");
        assert_eq!(public.payload["packageId"], "org.example.reader");
        assert_eq!(public.payload["name"], "org.example.reader");
        assert_eq!(public.payload["versionName"], "1.2.3");
        assert_eq!(public.payload["versionCode"], "123");
        assert_eq!(public.payload["lang"], "en");
        assert_eq!(public.payload["isNsfw"], false);
        assert_eq!(
            public.payload["repoUrl"],
            "https://example.org/repo/index.pb"
        );
        let private = records
            .iter()
            .find(|record| record.entity_key == "comic:org.example.local")
            .unwrap();
        assert!(private.payload.get("repoUrl").is_none());
    }

    #[test]
    fn legacy_repository_bases_leave_index_url_to_the_apply_fallback() {
        let inventory = json!({
            "settings":{"extensionRepos":["https://example.org/repo"]},
            "extensions":[]
        });
        let records = export_comic_extension_records(&inventory, &[], "desktop", 10);
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].payload["baseUrl"], "https://example.org/repo/");
        assert!(records[0].payload.get("indexUrl").is_none());
    }

    #[test]
    fn preference_export_uses_mobile_v4_types_and_keeps_tracked_default_values() {
        let source = json!({"sources":[{"id":"42","preferences":[
            {"__typename":"CheckBoxPreference","key":"enabled","checkBoxCurrent":false,"checkBoxDefault":false},
            {"__typename":"SwitchPreference","key":"showCover","switchCurrent":false,"switchDefault":true},
            {"__typename":"EditTextPreference","key":"apiToken","editTextCurrent":"secret","editTextDefault":""}
        ]}]});
        let tracked = BTreeSet::from(["42:enabled".to_string()]);
        let records = export_comic_preferences(&source, &tracked, "desktop", 10);
        assert_eq!(records.len(), 2);
        assert_eq!(
            records[0].payload,
            json!({"valueType":"boolean","value":false})
        );
        assert_eq!(
            records[1].payload,
            json!({"valueType":"boolean","value":false})
        );
        assert_eq!(records[1].entity_key, "comic:42:showCover");
        assert_eq!(
            super::super::db::validate_incoming_item(&records[0]),
            Ok(())
        );
        assert_eq!(
            super::super::db::validate_incoming_item(&records[1]),
            Ok(())
        );
        // Projection accepts both canonical lowercase and legacy/uppercase valueType names.
        for vt in ["boolean", "BOOLEAN"] {
            let wire = V4WireRecord {
                server_seq: 1,
                domain: "preferences".into(),
                entity_type: "extension.pref".into(),
                entity_key: "comic:42:showCover".into(),
                hlc: Hlc::new(1, 0, "phone"),
                deleted: false,
                payload: json!({"valueType": vt, "value": true}),
                origin_device_id: "phone".into(),
                updated_at_ms: 1,
            };
            assert_eq!(
                comic_preference_projection(&wire),
                Some((
                    "42".to_string(),
                    "showCover".to_string(),
                    PreferenceValue::Boolean(true)
                ))
            );
        }
    }

    #[test]
    fn parses_remote_repo_projection_using_index_url_and_dedupes_by_base() {
        let first = json!({"entity_type":"extension.repo","entity_key":"comic:https://example.org/repo/","payload":{"kind":"comic","baseUrl":"https://example.org/repo/","indexUrl":"https://example.org/repo/index.pb"},"deleted":false});
        let record = V4WireRecord {
            server_seq: 1,
            domain: "extensions".into(),
            entity_type: "extension.repo".into(),
            entity_key: first["entity_key"].as_str().unwrap().into(),
            hlc: Hlc::new(1, 0, "phone"),
            deleted: false,
            payload: first["payload"].clone(),
            origin_device_id: "phone".into(),
            updated_at_ms: 1,
        };
        let plans = comic_repo_projection_plan(
            &[record],
            &["https://example.org/repo/index.min.json".to_string()],
        );
        assert!(plans.is_empty());
        let plans = comic_repo_projection_plan(&[], &[]);
        assert!(plans.is_empty());
    }

    #[test]
    fn rejects_repository_identity_mismatches() {
        let record = V4WireRecord {
            server_seq: 1,
            domain: "extensions".into(),
            entity_type: "extension.repo".into(),
            entity_key: "comic:https://example.org/one/".into(),
            hlc: Hlc::new(1, 0, "phone"),
            deleted: false,
            payload: json!({"kind":"comic","baseUrl":"https://example.org/two/"}),
            origin_device_id: "phone".into(),
            updated_at_ms: 1,
        };
        assert!(comic_repo_projection_plan(&[record], &[]).is_empty());
    }

    #[test]
    fn diff_emits_tombstones_only_for_previously_live_comic_records() {
        let prior = V4WireRecord {
            server_seq: 1,
            domain: "extensions".into(),
            entity_type: "extension.installed".into(),
            entity_key: "comic:a.b".into(),
            hlc: Hlc::new(10, 0, "desktop"),
            deleted: false,
            payload: json!({"kind":"comic","packageId":"a.b"}),
            origin_device_id: "desktop".into(),
            updated_at_ms: 10,
        };
        let tombstones = diff_comic_extension_records_with_local_state(
            &[prior],
            vec![],
            &BTreeSet::from(["a.b".to_string()]),
            "desktop",
            20,
        );
        assert_eq!(tombstones.len(), 1);
        assert!(tombstones[0].deleted);
        assert_eq!(tombstones[0].entity_key, "comic:a.b");
    }

    #[test]
    fn diff_keeps_remote_installs_and_preferences_pending_until_local_state_exists() {
        let prior = vec![
            V4WireRecord {
                server_seq: 1,
                domain: "extensions".into(),
                entity_type: "extension.installed".into(),
                entity_key: "comic:a.b".into(),
                hlc: Hlc::new(10, 0, "phone"),
                deleted: false,
                payload: json!({"kind":"comic","packageId":"a.b"}),
                origin_device_id: "phone".into(),
                updated_at_ms: 10,
            },
            V4WireRecord {
                server_seq: 2,
                domain: "preferences".into(),
                entity_type: "extension.pref".into(),
                entity_key: "comic:99:enabled".into(),
                hlc: Hlc::new(11, 0, "phone"),
                deleted: false,
                payload: json!({"valueType":"BOOLEAN","value":true}),
                origin_device_id: "phone".into(),
                updated_at_ms: 11,
            },
        ];
        let current = diff_comic_extension_records_with_local_state(
            &prior,
            vec![],
            &BTreeSet::new(),
            "desktop",
            20,
        );
        assert!(current.is_empty());

        let locally_installed = BTreeSet::from(["a.b".to_string()]);
        let removed = diff_comic_extension_records_with_local_state(
            &prior,
            vec![],
            &locally_installed,
            "desktop",
            20,
        );
        assert_eq!(removed.len(), 1);
        assert!(removed[0].deleted);
        assert_eq!(removed[0].entity_type, "extension.installed");
    }

    #[test]
    fn diff_does_not_echo_mobile_enriched_repo_or_installed_records() {
        let prior = vec![
            V4WireRecord {
                server_seq: 1,
                domain: "extensions".into(),
                entity_type: "extension.repo".into(),
                entity_key: "comic:https://raw.githubusercontent.com/keiyoushi/extensions/repo/"
                    .into(),
                hlc: Hlc::new(10, 0, "phone"),
                deleted: false,
                payload: json!({
                    "__v4FieldHlc": {"signingKeyFingerprint": {"tsMs": 10, "counter": 0, "deviceId": "phone"}},
                    "kind": "comic",
                    "baseUrl": "https://raw.githubusercontent.com/keiyoushi/extensions/repo/",
                    "indexUrl": "https://github.com/keiyoushi/extensions/raw/repo/index.pb",
                    "name": "Keiyoushi",
                    "signingKeyFingerprint": "abc123",
                    "website": "https://keiyoushi.github.io"
                }),
                origin_device_id: "phone".into(),
                updated_at_ms: 10,
            },
            V4WireRecord {
                server_seq: 2,
                domain: "extensions".into(),
                entity_type: "extension.installed".into(),
                entity_key: "comic:eu.kanade.tachiyomi.extension.all.mangadex".into(),
                hlc: Hlc::new(11, 0, "phone"),
                deleted: false,
                payload: json!({
                    "__v4FieldHlc": {"signatureHash": {"tsMs": 11, "counter": 0, "deviceId": "phone"}},
                    "kind": "comic",
                    "packageId": "eu.kanade.tachiyomi.extension.all.mangadex",
                    "name": "MangaDex",
                    "versionName": "1.6.5",
                    "versionCode": "106005",
                    "lang": "en",
                    "isNsfw": true,
                    "repoUrl": "https://github.com/keiyoushi/extensions/raw/repo/index.pb",
                    "signatureHash": ""
                }),
                origin_device_id: "phone".into(),
                updated_at_ms: 11,
            },
        ];
        let inventory = json!({
            "extensionStores": [{"indexUrl": "https://github.com/keiyoushi/extensions/raw/repo/index.pb"}],
            "extensions": [
                {"pkgName": "eu.kanade.tachiyomi.extension.all.mangadex", "name": "MangaDex", "isInstalled": true, "versionName": "1.6.5", "versionCode": "106005", "lang": "en", "isNsfw": true, "repoUrl": "https://github.com/keiyoushi/extensions/raw/repo/index.pb"},
                {"pkgName": "eu.kanade.tachiyomi.source.local", "name": "Local Source fake extension", "isInstalled": true}
            ]
        });
        let current = export_comic_extension_records(&inventory, &[], "desktop", 20);
        assert_eq!(current.len(), 2); // local source stub excluded
        let diff = diff_comic_extension_records_with_local_state(
            &prior,
            current,
            &BTreeSet::from(["eu.kanade.tachiyomi.extension.all.mangadex".to_string()]),
            "desktop",
            20,
        );
        assert!(diff.is_empty(), "expected no echo diff, got {diff:?}");
    }
}
