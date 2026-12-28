use std::collections::BTreeSet;

use axum::extract::{Request, State};
use axum::http::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION};
use axum::middleware::Next;
use axum::response::Response;
use semver::Version;
use sha2::{Digest, Sha256};
use sqlx::Row;

use super::config::SyncdOwnershipMode;
use super::db;
use super::models::{AppError, AuthenticatedSession, SharedAppState};
use super::suwayomi_process;

pub const CLIENT_VERSION_HEADER: HeaderName = HeaderName::from_static("x-epigraph-client-version");
pub const CLIENT_PROTOCOL_HEADER: HeaderName =
    HeaderName::from_static("x-epigraph-client-protocol-version");
pub const LEGACY_CLIENT_VERSION_HEADER: HeaderName =
    HeaderName::from_static("x-aethon-client-version");
pub const LEGACY_CLIENT_PROTOCOL_HEADER: HeaderName =
    HeaderName::from_static("x-aethon-client-protocol-version");
pub const ASSET_SHA256_HEADER: HeaderName = HeaderName::from_static("x-epigraph-asset-sha256");
pub const LEGACY_ASSET_SHA256_HEADER: HeaderName = HeaderName::from_static("x-aethon-asset-sha256");
/// This Core's wall clock when it answered. A phone whose clock runs off stamps its edits with
/// this offset applied, so a later edit on either device still wins.
pub const SERVER_TIME_HEADER: HeaderName = HeaderName::from_static("x-epigraph-server-time-ms");
/// Sync V4 features each side understands beyond the protocol version, comma separated. Clients send
/// it on every V4 request and this Core answers with it. A peer that sends none is an older version.
pub const SYNC_FEATURES_HEADER: HeaderName = HeaderName::from_static("x-epigraph-sync-features");
/// Work and chapter keys keep a URL fragment that is the only thing telling the address apart.
pub const FRAGMENT_IDENTITY_FEATURE: &str = "fragment-identity";
pub const CURRENT_CLIENT_VERSION: &str = "0.1.0";
/// A request extends a token's inactivity window only once the extension is at least this long.
/// Every request used to write, so a sync reading a few pages in parallel queued its requests
/// behind each other and behind the mirrors on the database write lock.
const TOKEN_ACTIVITY_REFRESH_MS: i64 = 60_000;

pub async fn require_authenticated_session(
    State(state): State<SharedAppState>,
    mut request: Request,
    next: Next,
) -> Result<Response, AppError> {
    validate_client_headers(request.headers(), &state)?;
    let token = bearer_token(request.headers())?;
    let session = authenticate_token(&state, &token).await?;
    // A Core kept reachable for devices may let its comics server sleep; a comics request starts it
    // and keeps it from being stopped until the request is answered.
    let _demand = if request.uri().path().starts_with(SUWAYOMI_ROUTES)
        && state.config.ownership_mode == SyncdOwnershipMode::PersistentAttached
        && session
            .scopes
            .contains(&format!("comics:profile:{}", session.profile_id))
    {
        suwayomi_process::serve_on_demand(&session.profile_id).await
    } else {
        None
    };
    request.extensions_mut().insert(session);
    Ok(next.run(request).await)
}

/// The routes that reach a profile's Suwayomi: the proxy, catalog, extensions, commands and content.
const SUWAYOMI_ROUTES: &str = "/v1/suwayomi/";

pub fn validate_client_headers(
    headers: &HeaderMap,
    state: &SharedAppState,
) -> Result<(), AppError> {
    let client_version = compatible_header(
        headers,
        CLIENT_VERSION_HEADER,
        LEGACY_CLIENT_VERSION_HEADER,
        "X-Epigraph-Client-Version",
    )?
    .to_str()
    .map_err(|_| AppError::BadRequest("Invalid X-Epigraph-Client-Version header.".to_string()))?;

    let client_protocol_version = compatible_header(
        headers,
        CLIENT_PROTOCOL_HEADER,
        LEGACY_CLIENT_PROTOCOL_HEADER,
        "X-Epigraph-Client-Protocol-Version",
    )?
    .to_str()
    .map_err(|_| {
        AppError::BadRequest("Invalid X-Epigraph-Client-Protocol-Version header.".to_string())
    })?
    .parse::<u32>()
    .map_err(|_| AppError::BadRequest("Invalid client protocol version.".to_string()))?;

    validate_client_version_fields(client_version, client_protocol_version, state)
}

fn compatible_header<'a>(
    headers: &'a HeaderMap,
    canonical: HeaderName,
    legacy: HeaderName,
    display_name: &str,
) -> Result<&'a HeaderValue, AppError> {
    match (headers.get(canonical), headers.get(legacy)) {
        (Some(canonical_value), Some(legacy_value)) if canonical_value != legacy_value => Err(
            AppError::BadRequest(format!("Conflicting {display_name} headers.")),
        ),
        (Some(value), _) | (None, Some(value)) => Ok(value),
        (None, None) => Err(AppError::BadRequest(format!(
            "Missing {display_name} header."
        ))),
    }
}

pub fn validate_client_version_fields(
    client_version: &str,
    client_protocol_version: u32,
    state: &SharedAppState,
) -> Result<(), AppError> {
    if client_protocol_version != state.config.server_protocol_version {
        return Err(AppError::upgrade_required(
            "PROTOCOL_VERSION_MISMATCH",
            "Client protocol version is incompatible with the server.",
            Some(state.config.min_client_version.clone()),
        ));
    }

    let client_version = Version::parse(client_version).map_err(|_| {
        AppError::BadRequest("Client version must be a semantic version.".to_string())
    })?;
    let min_version = Version::parse(&state.config.min_client_version)
        .map_err(|_| AppError::Internal("Server min client version is invalid.".to_string()))?;

    if client_version < min_version {
        return Err(AppError::upgrade_required(
            "CLIENT_VERSION_TOO_OLD",
            "Client version is older than the minimum supported version.",
            Some(state.config.min_client_version.clone()),
        ));
    }

    Ok(())
}

pub fn validate_scope(session: &AuthenticatedSession, scope: &str) -> Result<(), AppError> {
    let novel_scope = format!("novels:profile:{}", session.profile_id);
    let comic_scope = format!("comics:profile:{}", session.profile_id);
    let scope_is_available =
        scope == "books:global" || scope == novel_scope || scope == comic_scope;
    if scope_is_available && session.scopes.contains(scope) {
        return Ok(());
    }

    Err(AppError::Forbidden(format!(
        "Scope '{scope}' is not granted to this token or available for profile '{}'.",
        session.profile_id
    )))
}

pub fn bearer_token_public(headers: &HeaderMap) -> Result<String, AppError> {
    bearer_token(headers)
}

pub async fn authenticate_token_public(
    state: &SharedAppState,
    raw_token: &str,
) -> Result<AuthenticatedSession, AppError> {
    authenticate_token(state, raw_token).await
}

fn bearer_token(headers: &HeaderMap) -> Result<String, AppError> {
    let value = headers
        .get(AUTHORIZATION)
        .ok_or_else(|| AppError::Unauthorized("Missing bearer token.".to_string()))?
        .to_str()
        .map_err(|_| AppError::Unauthorized("Invalid Authorization header.".to_string()))?;
    let Some(token) = value.strip_prefix("Bearer ") else {
        return Err(AppError::Unauthorized(
            "Authorization header must use Bearer.".to_string(),
        ));
    };
    if token.trim().is_empty() {
        return Err(AppError::Unauthorized("Bearer token is empty.".to_string()));
    }
    Ok(token.trim().to_string())
}

async fn authenticate_token(
    state: &SharedAppState,
    raw_token: &str,
) -> Result<AuthenticatedSession, AppError> {
    let token_hash = hash_token(raw_token);
    let now_ms = db::now_ms();
    let row = sqlx::query(
        r#"
        SELECT token_id, device_id, profile_id, inactivity_expires_at_ms, revoked_at_ms
        FROM paired_device_tokens
        WHERE token_hash = ?
        "#,
    )
    .bind(token_hash)
    .fetch_optional(&state.pool)
    .await
    .map_err(|_| AppError::Internal("Failed to validate token.".to_string()))?
    .ok_or_else(|| AppError::Unauthorized("Unknown bearer token.".to_string()))?;

    let token_id: String = row.get("token_id");
    let device_id: String = row.get("device_id");
    let profile_id: String = row.get("profile_id");
    let inactivity_expires_at_ms: i64 = row.get("inactivity_expires_at_ms");
    let revoked_at_ms: Option<i64> = row.get("revoked_at_ms");

    if revoked_at_ms.is_some() {
        return Err(AppError::Unauthorized(
            "Bearer token has been revoked.".to_string(),
        ));
    }
    if inactivity_expires_at_ms < now_ms {
        return Err(AppError::Unauthorized(
            "Bearer token is inactive and expired.".to_string(),
        ));
    }

    let new_expiry = now_ms + state.config.token_inactivity_window.as_millis() as i64;
    if new_expiry - inactivity_expires_at_ms >= TOKEN_ACTIVITY_REFRESH_MS {
        refresh_token_activity(&state.pool, &token_id, now_ms, new_expiry)
            .await
            .map_err(|_| {
                AppError::Internal("Failed to refresh token activity window.".to_string())
            })?;
    }

    let scope_rows = sqlx::query("SELECT scope_id FROM paired_device_scopes WHERE token_id = ?")
        .bind(&token_id)
        .fetch_all(&state.pool)
        .await
        .map_err(|_| AppError::Internal("Failed to load token scopes.".to_string()))?;

    let scopes = scope_rows
        .into_iter()
        .map(|row| row.get::<String, _>("scope_id"))
        .collect::<BTreeSet<_>>();

    state.device_presence.record_request(&token_id, &device_id);
    Ok(AuthenticatedSession {
        token_id,
        device_id,
        profile_id,
        scopes,
        mutation_receipt: None,
    })
}

fn is_sqlite_write_contention(error: &sqlx::Error) -> bool {
    let sqlx::Error::Database(database_error) = error else {
        return false;
    };
    database_error
        .code()
        .and_then(|code| code.parse::<i32>().ok())
        .is_some_and(|code| matches!(code & 0xff, 5 | 6))
}

async fn refresh_token_activity(
    pool: &sqlx::SqlitePool,
    token_id: &str,
    now_ms: i64,
    new_expiry: i64,
) -> Result<(), sqlx::Error> {
    const RETRY_DELAYS_MS: [u64; 4] = [10, 25, 50, 100];
    for attempt in 0..=RETRY_DELAYS_MS.len() {
        let result = sqlx::query(
            r#"
            UPDATE paired_device_tokens
            SET last_seen_at_ms = ?, inactivity_expires_at_ms = ?
            WHERE token_id = ?
            "#,
        )
        .bind(now_ms)
        .bind(new_expiry)
        .bind(token_id)
        .execute(pool)
        .await;
        match result {
            Ok(_) => return Ok(()),
            Err(error) if attempt < RETRY_DELAYS_MS.len() && is_sqlite_write_contention(&error) => {
                tokio::time::sleep(std::time::Duration::from_millis(RETRY_DELAYS_MS[attempt]))
                    .await;
            }
            Err(error) => return Err(error),
        }
    }
    unreachable!("bounded token activity retry loop always returns")
}

fn hash_token(raw_token: &str) -> String {
    let digest = Sha256::digest(raw_token.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub async fn stamp_server_time(mut response: Response) -> Response {
    if let Ok(value) = HeaderValue::from_str(&db::now_ms().to_string()) {
        response.headers_mut().insert(SERVER_TIME_HEADER, value);
    }
    response
}

#[cfg(test)]
mod tests {
    use axum::http::HeaderValue;

    use super::*;
    use crate::syncd::config::{SyncdAdvertisedEndpointResolver, SyncdConfig};
    use crate::syncd::db::{connect, ensure_test_token, expire_token_now, upsert_server_identity};
    use crate::syncd::discovery::{
        SyncdClientDiscoveryContractProvider, SyncdClientDiscoveryGuidanceProvider,
        SyncdDiscoveryDescriptorProvider, SyncdDiscoveryProviderManager,
    };
    use crate::syncd::models::AppState;
    use crate::syncd::test_dir::tempdir;
    use std::sync::Arc;
    use tokio::sync::{broadcast, Mutex, RwLock};

    async fn build_state() -> SharedAppState {
        let temp = tempdir().unwrap();
        let config = SyncdConfig::for_test(temp.path().to_path_buf());
        let pool = connect(&config).await.unwrap();
        upsert_server_identity(&pool, &config, "fingerprint")
            .await
            .unwrap();
        let advertised_endpoint_resolver =
            SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
        let discovery_provider_manager =
            SyncdDiscoveryProviderManager::from_config(&config).unwrap();
        let initial_status =
            discovery_provider_manager.initial_status(&config, &advertised_endpoint_resolver);
        let (tx, _) = broadcast::channel(16);
        let (pairing_status_sender, _) = broadcast::channel(32);
        Arc::new(AppState {
            config,
            advertised_endpoint_resolver,
            discovery_descriptor_provider: SyncdDiscoveryDescriptorProvider::default(),
            client_discovery_contract_provider: SyncdClientDiscoveryContractProvider::default(),
            client_discovery_guidance_provider: SyncdClientDiscoveryGuidanceProvider::default(),
            discovery_provider_state: Arc::new(RwLock::new(initial_status)),
            discovery_provider_manager,
            discovery_provider_runtime: Arc::new(Mutex::new(None)),
            pool,
            change_sender: tx,
            pairing_status_sender,
            mutation_gate: Arc::new(Mutex::new(())),
            tls_cert_sha256: "fingerprint".to_string(),
            device_presence: Default::default(),
        })
    }

    #[test]
    fn validates_scope_rules() {
        let session = AuthenticatedSession {
            token_id: "t".to_string(),
            device_id: "d".to_string(),
            profile_id: "main".to_string(),
            scopes: BTreeSet::from([
                "books:global".to_string(),
                "novels:profile:main".to_string(),
                "comics:profile:main".to_string(),
            ]),
            mutation_receipt: None,
        };

        assert!(validate_scope(&session, "books:global").is_ok());
        assert!(validate_scope(&session, "novels:profile:main").is_ok());
        assert!(validate_scope(&session, "comics:profile:main").is_ok());
        assert!(validate_scope(&session, "novels:profile:test").is_err());
        assert!(validate_scope(&session, "comics:profile:test").is_err());
    }

    #[test]
    fn rejects_structurally_valid_scope_not_granted_to_token() {
        let session = AuthenticatedSession {
            token_id: "t".to_string(),
            device_id: "d".to_string(),
            profile_id: "main".to_string(),
            scopes: BTreeSet::from(["novels:profile:main".to_string()]),
            mutation_receipt: None,
        };

        assert!(validate_scope(&session, "novels:profile:main").is_ok());
        assert!(validate_scope(&session, "books:global").is_err());

        let session = AuthenticatedSession {
            token_id: "t".to_string(),
            device_id: "d".to_string(),
            profile_id: "main".to_string(),
            scopes: BTreeSet::from(["books:global".to_string()]),
            mutation_receipt: None,
        };

        assert!(validate_scope(&session, "books:global").is_ok());
        assert!(validate_scope(&session, "novels:profile:main").is_err());
    }

    #[tokio::test]
    async fn validates_client_headers() {
        let state = build_state().await;
        let mut headers = HeaderMap::new();
        headers.insert(
            CLIENT_VERSION_HEADER,
            HeaderValue::from_static("0.1.0-alpha.1-d6644"),
        );
        headers.insert(CLIENT_PROTOCOL_HEADER, HeaderValue::from_static("1"));
        assert!(validate_client_headers(&headers, &state).is_ok());

        headers.insert(CLIENT_VERSION_HEADER, HeaderValue::from_static("0.1.0"));
        assert!(validate_client_headers(&headers, &state).is_ok());

        let mut legacy_headers = HeaderMap::new();
        legacy_headers.insert(
            LEGACY_CLIENT_VERSION_HEADER,
            HeaderValue::from_static("0.1.0"),
        );
        legacy_headers.insert(LEGACY_CLIENT_PROTOCOL_HEADER, HeaderValue::from_static("1"));
        assert!(validate_client_headers(&legacy_headers, &state).is_ok());

        legacy_headers.insert(CLIENT_VERSION_HEADER, HeaderValue::from_static("0.1.0"));
        legacy_headers.insert(
            LEGACY_CLIENT_VERSION_HEADER,
            HeaderValue::from_static("0.0.9"),
        );
        assert!(validate_client_headers(&legacy_headers, &state).is_err());
    }

    #[tokio::test]
    async fn validates_semver_floor_and_rejects_older_or_malformed_versions() {
        let state = build_state().await;

        assert!(validate_client_version_fields("0.1.0-alpha.1", 1, &state).is_ok());
        assert!(validate_client_version_fields("0.1.0-alpha.1-d6644", 1, &state).is_ok());
        assert!(validate_client_version_fields("0.1.0", 1, &state).is_ok());
        assert!(validate_client_version_fields("0.1.0-alpha.0", 1, &state).is_err());
        assert!(validate_client_version_fields("0.0.9", 1, &state).is_err());
        assert!(validate_client_version_fields("not-semver", 1, &state).is_err());
    }

    #[tokio::test]
    async fn authenticates_and_refreshes_token() {
        let temp = tempdir().unwrap();
        let config = SyncdConfig::for_test(temp.path().to_path_buf());
        let pool = connect(&config).await.unwrap();
        upsert_server_identity(&pool, &config, "fingerprint")
            .await
            .unwrap();
        ensure_test_token(
            &pool,
            "device-a",
            "main",
            &hash_token("secret-token"),
            &["books:global", "novels:profile:main"],
        )
        .await
        .unwrap();
        let (tx, _) = broadcast::channel(16);
        let advertised_endpoint_resolver =
            SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
        let discovery_provider_manager =
            SyncdDiscoveryProviderManager::from_config(&config).unwrap();
        let initial_status =
            discovery_provider_manager.initial_status(&config, &advertised_endpoint_resolver);
        let (pairing_status_sender, _) = broadcast::channel(32);
        let state = Arc::new(AppState {
            config,
            advertised_endpoint_resolver,
            discovery_descriptor_provider: SyncdDiscoveryDescriptorProvider::default(),
            client_discovery_contract_provider: SyncdClientDiscoveryContractProvider::default(),
            client_discovery_guidance_provider: SyncdClientDiscoveryGuidanceProvider::default(),
            discovery_provider_state: Arc::new(RwLock::new(initial_status)),
            discovery_provider_manager,
            discovery_provider_runtime: Arc::new(Mutex::new(None)),
            pool,
            change_sender: tx,
            pairing_status_sender,
            mutation_gate: Arc::new(Mutex::new(())),
            tls_cert_sha256: "fingerprint".to_string(),
            device_presence: Default::default(),
        });

        let session = authenticate_token(&state, "secret-token").await.unwrap();
        assert_eq!(session.profile_id, "main");
        assert!(session.scopes.contains("books:global"));

        let token_hash = hash_token("secret-token");
        let window = state.config.token_inactivity_window.as_millis() as i64;
        let load = || async {
            db::load_token_state(&state.pool, &token_hash)
                .await
                .unwrap()
                .unwrap()
        };
        let refreshed = load().await;
        assert!(refreshed.inactivity_expires_at_ms > db::now_ms() + window - 10_000);

        // A request right after another leaves the window as it was instead of writing again.
        authenticate_token(&state, "secret-token").await.unwrap();
        let unchanged = load().await;
        assert_eq!(unchanged.last_seen_at_ms, refreshed.last_seen_at_ms);
        assert_eq!(
            unchanged.inactivity_expires_at_ms,
            refreshed.inactivity_expires_at_ms
        );

        // Once the window has aged, the next request extends it again.
        let aged = refreshed.inactivity_expires_at_ms - TOKEN_ACTIVITY_REFRESH_MS;
        sqlx::query(
            "UPDATE paired_device_tokens SET inactivity_expires_at_ms = ? WHERE token_hash = ?",
        )
        .bind(aged)
        .bind(&token_hash)
        .execute(&state.pool)
        .await
        .unwrap();
        authenticate_token(&state, "secret-token").await.unwrap();
        assert!(load().await.inactivity_expires_at_ms > aged);
    }

    #[tokio::test]
    async fn rejects_inactivity_expired_token() {
        let temp = tempdir().unwrap();
        let config = SyncdConfig::for_test(temp.path().to_path_buf());
        let pool = connect(&config).await.unwrap();
        upsert_server_identity(&pool, &config, "fingerprint")
            .await
            .unwrap();
        ensure_test_token(
            &pool,
            "device-a",
            "main",
            &hash_token("secret-token"),
            &["books:global", "novels:profile:main"],
        )
        .await
        .unwrap();
        expire_token_now(&pool, &hash_token("secret-token"))
            .await
            .unwrap();

        let (tx, _) = broadcast::channel(16);
        let advertised_endpoint_resolver =
            SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
        let discovery_provider_manager =
            SyncdDiscoveryProviderManager::from_config(&config).unwrap();
        let initial_status =
            discovery_provider_manager.initial_status(&config, &advertised_endpoint_resolver);
        let (pairing_status_sender, _) = broadcast::channel(32);
        let state = Arc::new(AppState {
            config,
            advertised_endpoint_resolver,
            discovery_descriptor_provider: SyncdDiscoveryDescriptorProvider::default(),
            client_discovery_contract_provider: SyncdClientDiscoveryContractProvider::default(),
            client_discovery_guidance_provider: SyncdClientDiscoveryGuidanceProvider::default(),
            discovery_provider_state: Arc::new(RwLock::new(initial_status)),
            discovery_provider_manager,
            discovery_provider_runtime: Arc::new(Mutex::new(None)),
            pool,
            change_sender: tx,
            pairing_status_sender,
            mutation_gate: Arc::new(Mutex::new(())),
            tls_cert_sha256: "fingerprint".to_string(),
            device_presence: Default::default(),
        });

        let error = authenticate_token(&state, "secret-token")
            .await
            .unwrap_err();
        match error {
            AppError::Unauthorized(message) => {
                assert!(message.contains("inactive and expired"));
            }
            other => panic!("expected unauthorized for expired token, got {other:?}"),
        }
    }
}
