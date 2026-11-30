use axum::extract::{Extension, State};
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::{QueryBuilder, Sqlite};
use url::Url;

use crate::syncd::middleware::validate_scope;
use crate::syncd::models::{AppError, AuthenticatedSession, SharedAppState};
use crate::syncd::v4::hlc::canonical_work_key;

const MAX_COVER_HINT_WORKS: usize = 200;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicCoverHintRequest {
    pub works: Vec<ComicCoverHintIdentity>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicCoverHintIdentity {
    source_id: String,
    work_url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicCoverHint {
    source_id: String,
    work_url: String,
    thumbnail_url: String,
}

pub async fn post_comic_cover_hints(
    State(state): State<SharedAppState>,
    Extension(session): Extension<AuthenticatedSession>,
    Json(request): Json<ComicCoverHintRequest>,
) -> Result<Json<Vec<ComicCoverHint>>, AppError> {
    validate_scope(&session, &format!("comics:profile:{}", session.profile_id))?;
    if request.works.len() > MAX_COVER_HINT_WORKS {
        return Err(AppError::BadRequest(format!(
            "Comic cover hints accept at most {MAX_COVER_HINT_WORKS} works per request."
        )));
    }

    let mut identities = std::collections::BTreeMap::new();
    for work in request.works {
        let source_id = work.source_id.trim();
        let work_url = work.work_url.trim();
        if source_id.is_empty()
            || source_id.len() > 256
            || source_id.contains('\0')
            || work_url.is_empty()
            || work_url.len() > 4_096
            || work_url.contains('\0')
        {
            continue;
        }
        identities.insert(
            canonical_work_key(source_id, work_url),
            (source_id.to_owned(), work_url.to_owned()),
        );
    }
    if identities.is_empty() {
        return Ok(Json(Vec::new()));
    }

    let mut query = QueryBuilder::<Sqlite>::new(
        "SELECT entity_key, payload_json FROM v4_records WHERE profile_id = ",
    );
    query.push_bind(session.profile_id.as_str());
    query.push(
        " AND domain = 'comics' AND entity_type = 'comic.work' AND deleted = 0 AND entity_key IN (",
    );
    let mut separated = query.separated(", ");
    for key in identities.keys() {
        separated.push_bind(key.as_str());
    }
    separated.push_unseparated(")");

    let records = query
        .build_query_as::<(String, String)>()
        .fetch_all(&state.pool)
        .await
        .map_err(|error| {
            AppError::Internal(format!("Failed to read comic cover hints: {error}"))
        })?;

    let mut hints = Vec::with_capacity(records.len());
    for (entity_key, payload_json) in records {
        let Some((source_id, requested_work_url)) = identities.get(&entity_key) else {
            continue;
        };
        let Ok(payload) = serde_json::from_str::<serde_json::Value>(&payload_json) else {
            continue;
        };
        let Some(payload_source_id) = payload.get("sourceId").and_then(serde_json::Value::as_str)
        else {
            continue;
        };
        let Some(payload_work_url) = payload.get("url").and_then(serde_json::Value::as_str) else {
            continue;
        };
        let Some(thumbnail_url) = payload
            .get("thumbnailUrl")
            .and_then(serde_json::Value::as_str)
        else {
            continue;
        };
        if canonical_work_key(payload_source_id, payload_work_url) != entity_key
            || payload_source_id.trim() != source_id
            || canonical_work_key(source_id, requested_work_url) != entity_key
            || !is_safe_synced_cover_url(thumbnail_url)
        {
            continue;
        }
        hints.push(ComicCoverHint {
            source_id: source_id.clone(),
            work_url: requested_work_url.clone(),
            thumbnail_url: thumbnail_url.to_owned(),
        });
    }
    Ok(Json(hints))
}

fn is_safe_synced_cover_url(raw: &str) -> bool {
    if raw.len() > 4_096 {
        return false;
    }
    let Ok(url) = Url::parse(raw) else {
        return false;
    };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if url.port().is_some_and(|port| port != 443) {
        return false;
    }
    let Some(host) = url.host_str().map(str::to_ascii_lowercase) else {
        return false;
    };
    let host_without_brackets = host.trim_start_matches('[').trim_end_matches(']');
    if host_without_brackets.parse::<std::net::IpAddr>().is_ok()
        || host_without_brackets.contains(':')
        || !host_without_brackets.contains('.')
        || [
            "localhost",
            ".localhost",
            ".local",
            ".internal",
            ".lan",
            ".home",
            "nip.io",
            ".nip.io",
            "sslip.io",
            ".sslip.io",
            "xip.io",
            ".xip.io",
            "localtest.me",
            ".localtest.me",
            "lvh.me",
            ".lvh.me",
        ]
        .iter()
        .any(|suffix| host_without_brackets == *suffix || host_without_brackets.ends_with(suffix))
    {
        return false;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::is_safe_synced_cover_url;

    #[test]
    fn only_accepts_https_cover_urls_on_public_domain_names_without_credentials() {
        assert!(is_safe_synced_cover_url("https://covers.example.com/a.jpg"));
        for unsafe_url in [
            "http://covers.example.com/a.jpg",
            "https://user:pass@covers.example.com/a.jpg",
            "https://covers.example.com:8443/a.jpg",
            "https://127.0.0.1/a.jpg",
            "https://[::1]/a.jpg",
            "https://localhost/a.jpg",
            "https://covers.local/a.jpg",
            "https://127.0.0.1.nip.io/a.jpg",
            "file:///a.jpg",
        ] {
            assert!(!is_safe_synced_cover_url(unsafe_url), "{unsafe_url}");
        }
    }
}
