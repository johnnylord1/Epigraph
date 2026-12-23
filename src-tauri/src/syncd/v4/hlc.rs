//! Hybrid Logical Clock (HLC) and canonical portable URL/key normalization for Sync V4.

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};
use url::Url;

/// Maximum future clock skew tolerated from a client HLC (10 minutes).
pub const MAX_FUTURE_SKEW_MS: i64 = 10 * 60 * 1000;

/// Transient rendering/tracking query parameters stripped from portable chapter/work URLs
/// so source refetches (e.g. `?style=list` on Madara/Toonily) never split chapter identity.
const TRANSIENT_QUERY_PARAMS: &[&str] = &[
    "style",
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
    "ref",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hlc {
    pub ts_ms: i64,
    #[serde(default)]
    pub counter: i64,
    pub device_id: String,
}

impl Hlc {
    pub fn new(ts_ms: i64, counter: i64, device_id: impl Into<String>) -> Self {
        Self {
            ts_ms,
            counter: counter.max(0),
            device_id: device_id.into(),
        }
    }

    pub fn validate(&self) -> Result<(), &'static str> {
        if self.ts_ms <= 0 {
            return Err("hlc.tsMs must be positive");
        }
        if self.counter < 0 {
            return Err("hlc.counter must be non-negative");
        }
        if self.device_id.trim().is_empty() || self.device_id.len() > 128 {
            return Err("hlc.deviceId must be 1..=128 chars");
        }
        Ok(())
    }

    /// Clamps absurd client future timestamps to `server_now_ms + MAX_FUTURE_SKEW_MS` so a phone
    /// with a misconfigured clock cannot permanently freeze an entity's LWW clock.
    pub fn clamp_to_server_now(&self, server_now_ms: i64) -> Self {
        let max_ts = server_now_ms.saturating_add(MAX_FUTURE_SKEW_MS);
        if self.ts_ms > max_ts {
            Self {
                ts_ms: max_ts,
                counter: self.counter,
                device_id: self.device_id.clone(),
            }
        } else {
            self.clone()
        }
    }
}

impl Ord for Hlc {
    fn cmp(&self, other: &Self) -> Ordering {
        self.ts_ms
            .cmp(&other.ts_ms)
            .then_with(|| self.counter.cmp(&other.counter))
            .then_with(|| self.device_id.cmp(&other.device_id))
    }
}

impl PartialOrd for Hlc {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Normalizes a comic/novel work or chapter URL into a host-independent portable path:
/// - Strips scheme and host (`https://toonily.com/webtoon/foo/ch-1/?style=list` -> `/webtoon/foo/ch-1`)
/// - Drops transient query parameters (`style`, `utm_*`, `fbclid`, `gclid`, `ref`)
/// - Sorts remaining significant query parameters deterministically
/// - Collapses repeated slashes and trims trailing `/` (except root `/`)
/// - Drops the fragment, unless it is all that tells the address apart: when the rest is just `/`,
///   the key is `/#` plus the fragment as written (`#/titles/100151` -> `/#/titles/100151`).
///   `|` separates key parts, so a fragment carries it as `%7C`.
///
/// The phone computes the same keys in `V4PortableUrl`; both sides test the same vectors.
pub fn normalize_portable_url(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let (address, fragment) = trimmed.split_once('#').unwrap_or((trimmed, ""));
    let normalized = normalize_address(address);
    if normalized == "/" && !fragment.is_empty() {
        return format!("/#{}", fragment.replace('|', "%7C"));
    }
    normalized
}

fn normalize_address(trimmed: &str) -> String {

    // Parse full URLs or relative paths via a synthetic base.
    let parsed = Url::parse(trimmed)
        .or_else(|_| {
            let prefixed = if trimmed.starts_with('/') {
                format!("https://epigraph.invalid{trimmed}")
            } else {
                format!("https://epigraph.invalid/{trimmed}")
            };
            Url::parse(&prefixed)
        })
        .ok();

    let Some(url) = parsed else {
        return normalize_path_segments(trimmed);
    };

    let path = normalize_path_segments(url.path());
    let mut kept_params: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(key, _)| {
            let lower = key.to_ascii_lowercase();
            !TRANSIENT_QUERY_PARAMS.iter().any(|drop| *drop == lower)
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    if kept_params.is_empty() {
        return path;
    }

    kept_params.sort();
    let mut serializer = url::form_urlencoded::Serializer::new(String::new());
    for (k, v) in kept_params {
        serializer.append_pair(&k, &v);
    }
    let query = serializer.finish();
    format!("{path}?{query}")
}

fn normalize_path_segments(raw_path: &str) -> String {
    let mut out = String::with_capacity(raw_path.len() + 1);
    let mut prev_slash = false;
    for ch in raw_path.chars() {
        if ch == '/' {
            if !prev_slash {
                out.push('/');
                prev_slash = true;
            }
        } else {
            out.push(ch);
            prev_slash = false;
        }
    }
    if !out.starts_with('/') {
        out.insert(0, '/');
    }
    while out.len() > 1 && out.ends_with('/') {
        out.pop();
    }
    out
}

/// How the comic and novel addresses inside a record key tell works and chapters apart.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyIdentity {
    /// Identified by path and query, as every client understands. Also any key without an address.
    Path,
    /// Identified by the fragment. Only clients that declare `fragment-identity` compute these keys.
    Fragment,
    /// A bare `/`: older versions dropped the fragment, so every work of such a source shared this
    /// key. It names no particular work or chapter, so nothing may be read or written through it.
    Collapsed,
}

pub fn key_identity(domain: &str, entity_type: &str, entity_key: &str) -> KeyIdentity {
    if !matches!(domain, "comics" | "novels") || entity_type.ends_with(".category") {
        return KeyIdentity::Path;
    }
    let mut parts = entity_key.split('|');
    let work = parts.next().unwrap_or_default();
    let chapter = parts
        .next()
        .filter(|_| entity_type.ends_with(".chapter") || entity_type.ends_with(".bookmark"));
    if work.ends_with(":/") || chapter == Some("/") {
        KeyIdentity::Collapsed
    } else if work.contains(":/#") || chapter.is_some_and(|url| url.starts_with("/#")) {
        KeyIdentity::Fragment
    } else {
        KeyIdentity::Path
    }
}

/// Builds a canonical portable work key (`<source_or_plugin_id>:<normalized_url>`).
pub fn canonical_work_key(source_or_plugin_id: &str, raw_url: &str) -> String {
    format!(
        "{}:{}",
        source_or_plugin_id.trim(),
        normalize_portable_url(raw_url)
    )
}

/// Builds a canonical portable chapter key (`<work_key>|<normalized_chapter_url>`).
pub fn canonical_chapter_key(work_key: &str, raw_chapter_url: &str) -> String {
    format!(
        "{}|{}",
        work_key.trim(),
        normalize_portable_url(raw_chapter_url)
    )
}
