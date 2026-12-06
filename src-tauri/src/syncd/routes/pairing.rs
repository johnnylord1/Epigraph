use std::time::Duration;

use axum::extract::{
    ws::{close_code, CloseFrame, Message, WebSocket, WebSocketUpgrade},
    ConnectInfo, Path, Query, State,
};
use axum::http::StatusCode;
use axum::response::{Json, Response};
use futures_util::StreamExt;
use std::net::SocketAddr;

use crate::syncd::db::{self, PairingClaimError, PairingClaimOutcome};
use crate::syncd::middleware::validate_client_version_fields;
use crate::syncd::models::{
    AppError, ErrorDetail, PairedDeviceRevokeRequest, PairedDeviceScopesUpdateRequest,
    PairingClaimRequest, PairingClaimResponse, PairingClaimStatus, PairingHostDecision,
    PairingHostDecisionRequest, PairingHostDecisionResponse, PairingSessionStatus,
    PairingStatusEvent, PairingStatusEventType, PairingStatusSubscribeQuery, PairingTokenResponse,
    SharedAppState, SyncdPairedDeviceView,
};
use crate::syncd::pairing_crypto;

pub async fn post_pairing_claim(
    State(state): State<SharedAppState>,
    Json(request): Json<PairingClaimRequest>,
) -> Result<Json<PairingClaimResponse>, AppError> {
    validate_pairing_claim_request(&request)?;
    validate_client_version_fields(
        &request.client_version,
        request.client_protocol_version,
        &state,
    )?;
    let (commitment, client_nonce) = parse_claim_verification(&request)?;

    // Pairing claims update the same SQLite database used by the mirror and projection workers.
    // Serialize the write transaction so a WAL read transaction cannot be upgraded concurrently
    // and surface SQLITE_BUSY_SNAPSHOT to a first-time mobile client.
    let _writer_guard = state.mutation_gate.lock().await;
    let outcome = db::claim_pairing_session(
        &state.pool,
        &state.config,
        &request.session_id,
        &request.pairing_code,
        &request.device_id,
        &request.device_name,
        request.platform,
        request.requested_scopes.as_deref(),
        db::PairingClaimVerification {
            commitment: &commitment,
            client_nonce: client_nonce.as_ref(),
        },
    )
    .await
    .map_err(map_pairing_claim_error)?;

    Ok(Json(match outcome {
        PairingClaimOutcome::AwaitingVerification {
            session,
            host_nonce,
        } => {
            let requested_scopes = match request.requested_scopes.as_deref() {
                Some(scopes) => db::canonicalize_pairing_scopes(&session.profile_id, scopes, true)
                    .map_err(AppError::BadRequest)?,
                None => db::allowed_pairing_scopes(&session.profile_id),
            };
            PairingClaimResponse {
                status: PairingClaimStatus::AwaitingVerification,
                session_id: session.session_id,
                profile_id: session.profile_id,
                // The commitment is bound to this device; the session itself is claimed only when
                // the nonce is revealed.
                claimed_device_id: Some(request.device_id.clone()),
                expires_at_ms: session.expires_at_ms,
                requested_scopes,
                token: None,
                host_nonce: Some(host_nonce),
            }
        }
        PairingClaimOutcome::PendingApproval {
            session,
            just_claimed,
        } => {
            if just_claimed {
                publish_pairing_transition(&state, &session, true);
            }
            let requested_scopes = requested_scopes_for_response(&session)?;
            PairingClaimResponse {
                status: PairingClaimStatus::PendingApproval,
                session_id: session.session_id,
                profile_id: session.profile_id,
                claimed_device_id: session.claimed_device_id,
                expires_at_ms: session.expires_at_ms,
                requested_scopes,
                token: None,
                host_nonce: None,
            }
        }
        PairingClaimOutcome::Approved { session, token } => {
            let requested_scopes = requested_scopes_for_response(&session)?;
            PairingClaimResponse {
                status: PairingClaimStatus::Approved,
                session_id: session.session_id,
                profile_id: session.profile_id,
                claimed_device_id: session.claimed_device_id,
                expires_at_ms: session.expires_at_ms,
                requested_scopes,
                token: Some(PairingTokenResponse {
                    access_token: token.access_token,
                    token_id: token.token_id,
                    profile_id: token.profile_id,
                    scopes: token.scopes,
                    inactivity_expires_at_ms: token.inactivity_expires_at_ms,
                    granted_via: token.granted_via,
                }),
                host_nonce: None,
            }
        }
        PairingClaimOutcome::Rejected(session) => {
            let requested_scopes = requested_scopes_for_response(&session)?;
            PairingClaimResponse {
                status: PairingClaimStatus::Rejected,
                session_id: session.session_id,
                profile_id: session.profile_id,
                claimed_device_id: session.claimed_device_id,
                expires_at_ms: session.expires_at_ms,
                requested_scopes,
                token: None,
                host_nonce: None,
            }
        }
    }))
}

pub async fn get_pairing_status_live(
    State(state): State<SharedAppState>,
    ConnectInfo(remote_addr): ConnectInfo<SocketAddr>,
    Path(session_id): Path<String>,
    Query(query): Query<PairingStatusSubscribeQuery>,
    ws: WebSocketUpgrade,
) -> Result<Response, AppError> {
    validate_pairing_status_subscription(&query)?;
    let session = load_pairing_status_session(&state, &session_id, &query.pairing_code).await?;
    // Only the host's own screen shows the code; a device computes its code itself, and any other
    // subscriber that knows the pairing code has no business reading it.
    let audience = PairingStatusAudience {
        host_screen: remote_addr.ip().is_loopback(),
    };
    Ok(ws.on_upgrade(move |socket| handle_pairing_status_socket(socket, state, session, audience)))
}

#[derive(Debug, Clone, Copy)]
struct PairingStatusAudience {
    host_screen: bool,
}

impl PairingStatusAudience {
    fn redact(self, event: &PairingStatusEvent) -> PairingStatusEvent {
        let mut event = event.clone();
        if !self.host_screen {
            event.verification_code = None;
        }
        event
    }
}

pub async fn post_pairing_host_decision(
    State(state): State<SharedAppState>,
    ConnectInfo(remote_addr): ConnectInfo<SocketAddr>,
    Path(session_id): Path<String>,
    Json(request): Json<PairingHostDecisionRequest>,
) -> Result<Json<PairingHostDecisionResponse>, AppError> {
    require_loopback_control(remote_addr, "Pairing host decision")?;

    let _writer_guard = state.mutation_gate.lock().await;
    if request.decision == PairingHostDecision::Approve {
        require_matching_verification_code(
            &state,
            &session_id,
            request.verification_code.as_deref(),
        )
        .await?;
    }
    let session = match request.decision {
        PairingHostDecision::Approve => db::approve_pairing_session(&state.pool, &session_id)
            .await
            .map_err(|error| {
                AppError::Internal(format!("Failed to approve pairing session: {error}"))
            })?,
        PairingHostDecision::Reject => db::reject_pairing_session(&state.pool, &session_id)
            .await
            .map_err(|error| {
            AppError::Internal(format!("Failed to reject pairing session: {error}"))
        })?,
    }
    .ok_or_else(|| {
        AppError::not_found(
            "PAIRING_SESSION_NOT_FOUND",
            "Pairing session was not found.",
            None,
        )
    })?;

    publish_pairing_transition(&state, &session, true);

    let status = pairing_session_status(&session);
    let requested_scopes = requested_scopes_for_response(&session)?;
    Ok(Json(PairingHostDecisionResponse {
        session_id: session.session_id,
        status,
        claimed_device_id: session.claimed_device_id,
        claimed_device_name: session.claimed_device_name,
        claimed_platform: session.claimed_platform,
        expires_at_ms: session.expires_at_ms,
        requested_scopes,
    }))
}

pub async fn get_paired_devices(
    State(state): State<SharedAppState>,
    ConnectInfo(remote_addr): ConnectInfo<SocketAddr>,
) -> Result<Json<Vec<SyncdPairedDeviceView>>, AppError> {
    require_loopback_control(remote_addr, "Paired device catalog")?;
    let devices = db::list_paired_devices(&state.pool)
        .await
        .map_err(|error| AppError::Internal(format!("Failed to list paired devices: {error}")))?;
    Ok(Json(devices))
}

pub async fn post_paired_device_scopes(
    State(state): State<SharedAppState>,
    ConnectInfo(remote_addr): ConnectInfo<SocketAddr>,
    Json(request): Json<PairedDeviceScopesUpdateRequest>,
) -> Result<Json<SyncdPairedDeviceView>, AppError> {
    require_loopback_control(remote_addr, "Paired device scope update")?;
    if request.device_id.trim().is_empty() || request.profile_id.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Paired device id and profile id must not be empty.".to_string(),
        ));
    }
    db::canonicalize_pairing_scopes(&request.profile_id, &request.granted_scopes, false)
        .map_err(AppError::BadRequest)?;

    let device = db::update_paired_device_granted_scopes(
        &state.pool,
        &request.device_id,
        &request.profile_id,
        &request.granted_scopes,
    )
    .await
    .map_err(|error| AppError::Internal(format!("Failed to update paired device scopes: {error}")))?
    .ok_or_else(|| {
        AppError::not_found(
            "PAIRED_DEVICE_NOT_FOUND",
            "Paired device was not found for the requested profile.",
            None,
        )
    })?;
    Ok(Json(device))
}

pub async fn post_paired_device_revoke(
    State(state): State<SharedAppState>,
    ConnectInfo(remote_addr): ConnectInfo<SocketAddr>,
    Json(request): Json<PairedDeviceRevokeRequest>,
) -> Result<StatusCode, AppError> {
    require_loopback_control(remote_addr, "Paired device revocation")?;
    if request.device_id.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Paired device id must not be empty.".to_string(),
        ));
    }
    let revoked = db::revoke_paired_device(&state.pool, &request.device_id)
        .await
        .map_err(|error| AppError::Internal(format!("Failed to revoke paired device: {error}")))?;
    if !revoked {
        return Err(AppError::not_found(
            "PAIRED_DEVICE_NOT_FOUND",
            "Paired device was not found.",
            None,
        ));
    }
    super::status::forget_device_upload_reports(&request.device_id);
    Ok(StatusCode::NO_CONTENT)
}

/// Approval names the code the person compared, so it cannot land on a claim that replaced the one
/// on screen, nor on a claim that never revealed its nonce.
async fn require_matching_verification_code(
    state: &SharedAppState,
    session_id: &str,
    shown_code: Option<&str>,
) -> Result<(), AppError> {
    let expected = db::load_pairing_verification_code(&state.pool, session_id)
        .await
        .map_err(|error| {
            AppError::Internal(format!("Failed to load pairing verification: {error}"))
        })?;
    let matches = match (expected, shown_code) {
        (Some(expected), Some(shown)) => {
            pairing_crypto::constant_time_eq(expected.as_bytes(), shown.trim().as_bytes())
        }
        _ => false,
    };
    if matches {
        Ok(())
    } else {
        Err(AppError::Conflict(conflict_detail(
            "PAIRING_VERIFICATION_MISMATCH",
            "The verification code does not match the device waiting for approval.",
        )))
    }
}

fn conflict_detail(code: &str, message: &str) -> ErrorDetail {
    ErrorDetail {
        code: code.to_string(),
        message: message.to_string(),
        retryable: Some(false),
        min_client_version: None,
        current_server_version: None,
        min_replayable_server_version: None,
        required_action: None,
        details: None,
    }
}

fn require_loopback_control(remote_addr: SocketAddr, action: &str) -> Result<(), AppError> {
    if remote_addr.ip().is_loopback() {
        Ok(())
    } else {
        Err(AppError::Forbidden(format!(
            "{action} is only available from loopback."
        )))
    }
}

fn requested_scopes_for_response(session: &db::PairingSessionRow) -> Result<Vec<String>, AppError> {
    db::pairing_session_requested_scopes(session).map_err(|error| {
        AppError::Internal(format!("Failed to load pairing session scopes: {error}"))
    })
}

pub(crate) fn publish_pairing_transition(
    state: &SharedAppState,
    session: &db::PairingSessionRow,
    include_status_changed: bool,
) {
    for event in transition_events_for_session(session, include_status_changed) {
        let _ = state.pairing_status_sender.send(event);
    }
}

pub(crate) fn pairing_session_status(session: &db::PairingSessionRow) -> PairingSessionStatus {
    match session.status.as_str() {
        "pending" => PairingSessionStatus::Pending,
        "claimed" => PairingSessionStatus::Claimed,
        "approved" => PairingSessionStatus::Approved,
        "rejected" => PairingSessionStatus::Rejected,
        "expired" => PairingSessionStatus::Expired,
        other => {
            tracing::warn!(
                status = other,
                "unknown pairing session status; coercing to pending"
            );
            PairingSessionStatus::Pending
        }
    }
}

fn transition_events_for_session(
    session: &db::PairingSessionRow,
    include_status_changed: bool,
) -> Vec<PairingStatusEvent> {
    let status = pairing_session_status(session);
    let mut events = Vec::new();

    if include_status_changed && !matches!(status, PairingSessionStatus::Pending) {
        events.push(pairing_status_event(
            session,
            PairingStatusEventType::StatusChanged,
        ));
    }

    match status {
        PairingSessionStatus::Pending | PairingSessionStatus::Claimed => {}
        PairingSessionStatus::Approved => {
            events.push(pairing_status_event(
                session,
                PairingStatusEventType::Approved,
            ));
            events.push(pairing_status_event(
                session,
                PairingStatusEventType::FinalTokenReady,
            ));
        }
        PairingSessionStatus::Rejected => {
            events.push(pairing_status_event(
                session,
                PairingStatusEventType::Rejected,
            ));
        }
        PairingSessionStatus::Expired => {
            events.push(pairing_status_event(
                session,
                PairingStatusEventType::Expired,
            ));
        }
    }

    events
}

fn pairing_status_event(
    session: &db::PairingSessionRow,
    event_type: PairingStatusEventType,
) -> PairingStatusEvent {
    let requested_scopes = db::pairing_session_requested_scopes(session).unwrap_or_else(|error| {
        tracing::error!(
            session_id = %session.session_id,
            error = %error,
            "failed to resolve pairing scopes for status event"
        );
        Vec::new()
    });
    PairingStatusEvent {
        event_type,
        session_id: session.session_id.clone(),
        profile_id: session.profile_id.clone(),
        status: pairing_session_status(session),
        expires_at_ms: session.expires_at_ms,
        claimed_device_id: session.claimed_device_id.clone(),
        claimed_device_name: session.claimed_device_name.clone(),
        claimed_platform: session.claimed_platform.clone(),
        requested_scopes,
        verification_code: session.verification_code.clone(),
    }
}

fn initial_subscription_events(session: &db::PairingSessionRow) -> [PairingStatusEvent; 2] {
    [
        pairing_status_event(session, PairingStatusEventType::Hello),
        pairing_status_event(session, PairingStatusEventType::Subscribed),
    ]
}

fn terminal_snapshot_events(session: &db::PairingSessionRow) -> Vec<PairingStatusEvent> {
    if pairing_session_status(session).is_terminal() {
        transition_events_for_session(session, false)
    } else {
        Vec::new()
    }
}

async fn load_pairing_status_session(
    state: &SharedAppState,
    session_id: &str,
    pairing_code: &str,
) -> Result<db::PairingSessionRow, AppError> {
    let now_ms = db::now_ms();
    let session = db::expire_pairing_session_if_needed(&state.pool, session_id, now_ms)
        .await
        .map_err(|error| {
            AppError::Internal(format!("Failed to load pairing live session: {error}"))
        })?
        .ok_or_else(|| {
            AppError::not_found(
                "PAIRING_SESSION_NOT_FOUND",
                "Pairing session was not found.",
                None,
            )
        })?;

    if session.pairing_code != pairing_code {
        return Err(AppError::Unauthorized(
            "Pairing code is invalid for the requested session.".to_string(),
        ));
    }

    if pairing_session_status(&session) == PairingSessionStatus::Expired {
        return Err(AppError::gone(
            "PAIRING_SESSION_EXPIRED",
            "Pairing session has expired.",
            None,
        ));
    }

    Ok(session)
}

async fn handle_pairing_status_socket(
    mut socket: WebSocket,
    state: SharedAppState,
    session: db::PairingSessionRow,
    audience: PairingStatusAudience,
) {
    let mut receiver = state.pairing_status_sender.subscribe();
    for event in initial_subscription_events(&session) {
        if send_pairing_status_event(&mut socket, &audience.redact(&event))
            .await
            .is_err()
        {
            let _ = close_socket(&mut socket, "pairing_live_write_failed").await;
            return;
        }
    }

    let snapshot_events = terminal_snapshot_events(&session);
    if !snapshot_events.is_empty() {
        for event in snapshot_events {
            if send_pairing_status_event(&mut socket, &audience.redact(&event))
                .await
                .is_err()
            {
                return;
            }
        }
        let _ = close_socket(&mut socket, "pairing_session_terminal").await;
        return;
    }

    let now_ms = db::now_ms();
    let wait_duration = (session.expires_at_ms - now_ms).max(0) as u64;
    let expiry = tokio::time::sleep(Duration::from_millis(wait_duration));
    tokio::pin!(expiry);

    loop {
        tokio::select! {
            _ = &mut expiry => {
                match db::expire_pairing_session_if_needed(&state.pool, &session.session_id, db::now_ms()).await {
                    Ok(Some(expired_session)) if pairing_session_status(&expired_session) == PairingSessionStatus::Expired => {
                        publish_pairing_transition(&state, &expired_session, true);
                        for event in transition_events_for_session(&expired_session, true) {
                            if send_pairing_status_event(&mut socket, &audience.redact(&event)).await.is_err() {
                                return;
                            }
                        }
                        let _ = close_socket(&mut socket, "pairing_session_expired").await;
                        return;
                    }
                    Ok(_) => {
                        let _ = close_socket(&mut socket, "pairing_session_closed").await;
                        return;
                    }
                    Err(error) => {
                        tracing::warn!(error = %error, session_id = %session.session_id, "failed to expire pairing session for live channel");
                        let _ = close_socket(&mut socket, "pairing_session_expiry_failed").await;
                        return;
                    }
                }
            }
            message = receiver.recv() => match message {
                Ok(event) => {
                    if event.session_id != session.session_id {
                        continue;
                    }
                    if send_pairing_status_event(&mut socket, &audience.redact(&event)).await.is_err() {
                        return;
                    }
                    if event.event_type.closes_socket() {
                        let _ = close_socket(&mut socket, "pairing_session_terminal").await;
                        return;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(skipped)) => {
                    tracing::warn!(session_id = %session.session_id, skipped, "pairing status receiver lagged");
                    let _ = close_socket(&mut socket, "pairing_status_lagged").await;
                    return;
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                    let _ = close_socket(&mut socket, "pairing_status_closed").await;
                    return;
                }
            },
            inbound = socket.next() => match inbound {
                Some(Ok(Message::Close(_))) | None => return,
                Some(Ok(Message::Ping(payload))) => {
                    if socket.send(Message::Pong(payload)).await.is_err() {
                        return;
                    }
                }
                Some(Ok(_)) => {}
                Some(Err(error)) => {
                    tracing::debug!(session_id = %session.session_id, error = %error, "pairing live websocket receive failed");
                    return;
                }
            }
        }
    }
}

async fn send_pairing_status_event(
    socket: &mut WebSocket,
    event: &PairingStatusEvent,
) -> Result<(), axum::Error> {
    let payload = serde_json::to_string(event)
        .map_err(|error| axum::Error::new(std::io::Error::other(error.to_string())))?;
    socket.send(Message::Text(payload.into())).await
}

async fn close_socket(socket: &mut WebSocket, reason: &str) -> Result<(), axum::Error> {
    socket
        .send(Message::Close(Some(CloseFrame {
            code: close_code::NORMAL,
            reason: reason.to_string().into(),
        })))
        .await
}

fn validate_pairing_claim_request(request: &PairingClaimRequest) -> Result<(), AppError> {
    if request.session_id.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Pairing sessionId must not be empty.".to_string(),
        ));
    }
    if request.pairing_code.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Pairing pairingCode must not be empty.".to_string(),
        ));
    }
    if request.device_id.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Pairing deviceId must not be empty.".to_string(),
        ));
    }
    if request.device_name.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Pairing deviceName must not be empty.".to_string(),
        ));
    }
    Ok(())
}

/// A claim must carry a commitment; clients older than per-claim verification send none and are
/// told to update instead of pairing without a code. Tokens they already hold keep working.
fn parse_claim_verification(
    request: &PairingClaimRequest,
) -> Result<([u8; 32], Option<[u8; 32]>), AppError> {
    let Some(commitment) = request.verification_commitment.as_deref() else {
        return Err(AppError::upgrade_required(
            "CLIENT_VERSION_TOO_OLD",
            "Update Epigraph on this device to pair with this computer.",
            None,
        ));
    };
    let commitment = pairing_crypto::from_hex_array::<32>(commitment).ok_or_else(|| {
        AppError::BadRequest("Pairing verificationCommitment must be 64 hex digits.".to_string())
    })?;
    let nonce = match request.verification_nonce.as_deref() {
        None => None,
        Some(raw) => Some(pairing_crypto::from_hex_array::<32>(raw).ok_or_else(|| {
            AppError::BadRequest("Pairing verificationNonce must be 64 hex digits.".to_string())
        })?),
    };
    Ok((commitment, nonce))
}

fn validate_pairing_status_subscription(
    query: &PairingStatusSubscribeQuery,
) -> Result<(), AppError> {
    if query.pairing_code.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Pairing live pairingCode must not be empty.".to_string(),
        ));
    }
    Ok(())
}

fn map_pairing_claim_error(error: PairingClaimError) -> AppError {
    match error {
        PairingClaimError::NotFound => AppError::not_found(
            "PAIRING_SESSION_NOT_FOUND",
            "Pairing session was not found.",
            None,
        ),
        PairingClaimError::InvalidCode => {
            AppError::Unauthorized("Pairing code is invalid for the requested session.".to_string())
        }
        PairingClaimError::Expired => AppError::gone(
            "PAIRING_SESSION_EXPIRED",
            "Pairing session has expired.",
            None,
        ),
        PairingClaimError::ClaimedByOtherDevice => AppError::Conflict(ErrorDetail {
            code: "PAIRING_SESSION_ALREADY_CLAIMED".to_string(),
            message: "Pairing session is already claimed by another device.".to_string(),
            retryable: Some(false),
            min_client_version: None,
            current_server_version: None,
            min_replayable_server_version: None,
            required_action: None,
            details: None,
        }),
        PairingClaimError::RejectedForDifferentDevice => AppError::Conflict(ErrorDetail {
            code: "PAIRING_SESSION_REJECTED".to_string(),
            message: "Pairing session was rejected for another device.".to_string(),
            retryable: Some(false),
            min_client_version: None,
            current_server_version: None,
            min_replayable_server_version: None,
            required_action: None,
            details: None,
        }),
        PairingClaimError::ApprovedForDifferentDevice => AppError::Conflict(ErrorDetail {
            code: "PAIRING_SESSION_APPROVED_FOR_OTHER_DEVICE".to_string(),
            message: "Pairing session was approved for another device.".to_string(),
            retryable: Some(false),
            min_client_version: None,
            current_server_version: None,
            min_replayable_server_version: None,
            required_action: None,
            details: None,
        }),
        PairingClaimError::InvalidRequestedScopes(message) => AppError::BadRequest(message),
        PairingClaimError::RequestedScopesMismatch => AppError::Conflict(ErrorDetail {
            code: "PAIRING_REQUESTED_SCOPES_MISMATCH".to_string(),
            message: "Pairing requested scopes changed after the session was claimed.".to_string(),
            retryable: Some(false),
            min_client_version: None,
            current_server_version: None,
            min_replayable_server_version: None,
            required_action: None,
            details: None,
        }),
        PairingClaimError::VerificationMismatch => AppError::Conflict(conflict_detail(
            "PAIRING_VERIFICATION_MISMATCH",
            "The claim does not match the verification it started with.",
        )),
        PairingClaimError::InvalidStatus(status) => AppError::Conflict(ErrorDetail {
            code: "PAIRING_SESSION_INVALID_STATUS".to_string(),
            message: format!("Pairing session is in unsupported status '{status}'."),
            retryable: Some(false),
            min_client_version: None,
            current_server_version: None,
            min_replayable_server_version: None,
            required_action: None,
            details: None,
        }),
        PairingClaimError::Storage(message) => {
            AppError::Internal(format!("Failed to process pairing claim: {message}"))
        }
    }
}

#[cfg(test)]
pub(crate) mod claim_test_support {
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use axum::response::Response;
    use http_body_util::BodyExt;
    use serde_json::Value;
    use sha2::{Digest, Sha256};
    use tower::ServiceExt;

    use crate::syncd::pairing_crypto::ClaimVerificationSecret;

    /// Deterministic per device, so repeated claims from one device reuse its commitment the way
    /// a real client does within one pairing flow.
    pub(crate) fn device_secret(device_id: &str) -> ClaimVerificationSecret {
        ClaimVerificationSecret::from_nonce(Sha256::digest(device_id.as_bytes()).into())
    }

    pub(crate) fn claim_post(payload: &Value) -> Request<Body> {
        Request::builder()
            .method("POST")
            .uri("/v1/pairing/claim")
            .header("content-type", "application/json")
            .body(Body::from(payload.to_string()))
            .unwrap()
    }

    /// Runs both claim phases (commitment, then nonce) the way current clients do. Returns the
    /// first response when it did not ask for the nonce, otherwise the second.
    pub(crate) async fn send_claim(app: axum::Router, mut payload: Value) -> Response {
        let secret = device_secret(payload["deviceId"].as_str().unwrap_or_default());
        payload["verificationCommitment"] = secret.commitment_hex().into();
        let first = app.clone().oneshot(claim_post(&payload)).await.unwrap();
        if first.status() != StatusCode::OK {
            return first;
        }
        let bytes = first.into_body().collect().await.unwrap().to_bytes();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        if body["status"] != "awaiting_verification" {
            return Response::builder()
                .status(StatusCode::OK)
                .header("content-type", "application/json")
                .body(Body::from(bytes))
                .unwrap();
        }
        assert!(body["hostNonce"]
            .as_str()
            .is_some_and(|nonce| nonce.len() == 64));
        payload["verificationNonce"] = secret.nonce_hex().into();
        app.oneshot(claim_post(&payload)).await.unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::claim_test_support::{claim_post, device_secret, send_claim};
    use super::*;
    use crate::syncd::app::build_test_router;
    use crate::syncd::config::{SyncdAdvertisedEndpointResolver, SyncdConfig};
    use crate::syncd::db::{
        approve_pairing_session, connect, create_bootstrap_pairing_session, create_pairing_session,
        ensure_test_token, expire_pairing_session_if_needed, reject_pairing_session,
        upsert_server_identity,
    };
    use crate::syncd::discovery::{
        SyncdClientDiscoveryContractProvider, SyncdClientDiscoveryGuidanceProvider,
        SyncdDiscoveryDescriptorProvider, SyncdDiscoveryProviderManager,
    };
    use crate::syncd::middleware::{CLIENT_PROTOCOL_HEADER, CLIENT_VERSION_HEADER};
    use crate::syncd::models::AppState;
    use crate::syncd::test_dir::tempdir;
    use axum::body::Body;
    use axum::extract::ConnectInfo;
    use axum::http::{Request, StatusCode};
    use http_body_util::BodyExt;
    use serde_json::{json, Value};
    use sha2::{Digest, Sha256};
    use std::sync::Arc;
    use tokio::sync::{broadcast, Mutex, RwLock};
    use tower::ServiceExt;

    fn token_hash(raw: &str) -> String {
        let digest = Sha256::digest(raw.as_bytes());
        digest.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    async fn build_state() -> (tempfile::TempDir, SharedAppState) {
        let temp = tempdir().unwrap();
        let config = SyncdConfig::for_test(temp.path().to_path_buf());
        let pool = connect(&config).await.unwrap();
        upsert_server_identity(&pool, &config, "fingerprint")
            .await
            .unwrap();
        ensure_test_token(
            &pool,
            "device-main",
            "main",
            &token_hash("main-token"),
            &["books:global", "novels:profile:main"],
        )
        .await
        .unwrap();
        let advertised_endpoint_resolver =
            SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
        let discovery_provider_manager =
            SyncdDiscoveryProviderManager::from_config(&config).unwrap();
        let initial_status =
            discovery_provider_manager.initial_status(&config, &advertised_endpoint_resolver);
        let (change_sender, _) = broadcast::channel(32);
        let (pairing_status_sender, _) = broadcast::channel(64);
        (
            temp,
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
                change_sender,
                pairing_status_sender,
                mutation_gate: Arc::new(Mutex::new(())),
                tls_cert_sha256: "fingerprint".to_string(),
                device_presence: Default::default(),
            }),
        )
    }

    fn claim_request(
        session_id: &str,
        pairing_code: &str,
        device_id: &str,
        device_name: &str,
    ) -> Value {
        claim_request_with_scopes(session_id, pairing_code, device_id, device_name, None)
    }

    fn claim_request_with_scopes(
        session_id: &str,
        pairing_code: &str,
        device_id: &str,
        device_name: &str,
        requested_scopes: Option<&[&str]>,
    ) -> Value {
        let mut payload = json!({
            "sessionId": session_id,
            "pairingCode": pairing_code,
            "deviceId": device_id,
            "deviceName": device_name,
            "platform": "android",
            "clientVersion": "0.1.0",
            "clientProtocolVersion": 1
        });
        if let Some(requested_scopes) = requested_scopes {
            payload["requestedScopes"] = json!(requested_scopes);
        }
        payload
    }

    fn loopback_request(method: &str, uri: &str, payload: Option<Value>) -> Request<Body> {
        let mut request = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json")
            .body(Body::from(
                payload.map(|value| value.to_string()).unwrap_or_default(),
            ))
            .unwrap();
        request
            .extensions_mut()
            .insert(ConnectInfo::<SocketAddr>("127.0.0.1:4777".parse().unwrap()));
        request
    }

    fn host_decision_request(
        session_id: &str,
        decision: PairingHostDecision,
        verification_code: Option<&str>,
        remote_addr: SocketAddr,
    ) -> Request<Body> {
        let mut request = Request::builder()
            .method("POST")
            .uri(format!("/v1/pairing/session/{session_id}/decision"))
            .header("content-type", "application/json")
            .body(Body::from(
                json!({
                    "decision": decision,
                    "verificationCode": verification_code,
                })
                .to_string(),
            ))
            .unwrap();
        request
            .extensions_mut()
            .insert(ConnectInfo::<SocketAddr>(remote_addr));
        request
    }

    async fn seed_v4_record(
        state: &SharedAppState,
        profile_id: &str,
        domain: &str,
        entity_id: &str,
    ) {
        let entity_type = match domain {
            "books" => "book.work",
            "novels" => "novel.work",
            _ => "comic.work",
        };
        let _receipt = crate::syncd::v4::db::apply_v4_batch(
            &state.pool,
            profile_id,
            "seed-device",
            vec![crate::syncd::v4::db::V4IncomingItem {
                client_mutation_id: Some(format!("seed-{entity_id}")),
                domain: domain.to_string(),
                entity_type: entity_type.to_string(),
                entity_key: entity_id.to_string(),
                hlc: crate::syncd::v4::hlc::Hlc::new(1, 0, "seed-device"),
                deleted: false,
                payload: serde_json::json!({ "title": entity_id }),
            }],
            false,
        )
        .await
        .unwrap();
    }

    async fn snapshot_entity_ids(app: &axum::Router, access_token: &str) -> Vec<String> {
        let response = app
            .clone()
            .oneshot(authorized_get("/v4/snapshot", access_token))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let payload: Value = serde_json::from_slice(&body).unwrap();
        let ids: Vec<String> = payload["records"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|r| {
                r["entityKey"]
                    .as_str()
                    .or_else(|| r["entity_key"].as_str())
                    .map(str::to_string)
            })
            .collect();
        if ids.is_empty() {
            eprintln!("EMPTY SNAPSHOT PAYLOAD: {payload}");
        }
        ids
    }

    fn authorized_get(uri: &str, token: &str) -> Request<Body> {
        Request::builder()
            .method("GET")
            .uri(uri)
            .header("authorization", format!("Bearer {token}"))
            .header(CLIENT_VERSION_HEADER, "0.1.0")
            .header(CLIENT_PROTOCOL_HEADER, "4")
            .body(Body::empty())
            .unwrap()
    }

    async fn json_body(response: axum::response::Response) -> Value {
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn claim_returns_pending_until_session_is_approved() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-main",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();

        let app = build_test_router(state.clone());
        let response = send_claim(
            app.clone(),
            claim_request("session-main", "123456", "android-main", "Pixel"),
        )
        .await;

        assert_eq!(response.status(), StatusCode::OK);
        let payload = json_body(response).await;
        assert_eq!(payload["status"], "pending_approval");

        approve_pairing_session(&state.pool, "session-main")
            .await
            .unwrap();

        let approved = send_claim(
            app,
            claim_request("session-main", "123456", "android-main", "Pixel"),
        )
        .await;
        assert_eq!(approved.status(), StatusCode::OK);
        let payload = json_body(approved).await;
        assert_eq!(payload["status"], "approved");
        assert_eq!(payload["token"]["profileId"], "main");
        assert_eq!(payload["token"]["grantedVia"], "qr");
    }

    #[tokio::test]
    async fn approved_pairing_token_is_profile_bound() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-main",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let app = build_test_router(state.clone());

        let claim_pending = send_claim(
            app.clone(),
            claim_request("session-main", "123456", "android-main", "Pixel"),
        )
        .await;
        assert_eq!(claim_pending.status(), StatusCode::OK);

        approve_pairing_session(&state.pool, "session-main")
            .await
            .unwrap();

        let claim_approved = send_claim(
            app.clone(),
            claim_request("session-main", "123456", "android-main", "Pixel"),
        )
        .await;
        assert_eq!(claim_approved.status(), StatusCode::OK);
        let approved_payload = json_body(claim_approved).await;
        let access_token = approved_payload["token"]["accessToken"]
            .as_str()
            .unwrap()
            .to_string();

        seed_v4_record(&state, "main", "books", "book-allowed").await;
        seed_v4_record(&state, "main", "novels", "novel-main-allowed").await;
        seed_v4_record(&state, "test", "novels", "novel-test-forbidden").await;

        let ids = snapshot_entity_ids(&app, &access_token).await;
        assert!(ids.contains(&"book-allowed".to_string()));
        assert!(ids.contains(&"novel-main-allowed".to_string()));
        assert!(!ids.contains(&"novel-test-forbidden".to_string()));
    }

    #[tokio::test]
    async fn requested_scopes_are_persisted_emitted_and_granted_exactly() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-scoped",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let mut receiver = state.pairing_status_sender.subscribe();
        let app = build_test_router(state.clone());
        let requested = ["comics:profile:main", "books:global"];

        let pending = send_claim(
            app.clone(),
            claim_request_with_scopes(
                "session-scoped",
                "123456",
                "android-scoped",
                "Scoped Pixel",
                Some(&requested),
            ),
        )
        .await;
        assert_eq!(pending.status(), StatusCode::OK);
        let pending_payload = json_body(pending).await;
        assert_eq!(
            pending_payload["requestedScopes"],
            json!(["books:global", "comics:profile:main"])
        );
        let claimed_event = receiver.recv().await.unwrap();
        assert_eq!(
            claimed_event.requested_scopes,
            vec!["books:global", "comics:profile:main"]
        );

        approve_pairing_session(&state.pool, "session-scoped")
            .await
            .unwrap();
        let approved = send_claim(
            app.clone(),
            claim_request_with_scopes(
                "session-scoped",
                "123456",
                "android-scoped",
                "Scoped Pixel",
                Some(&requested),
            ),
        )
        .await;
        assert_eq!(approved.status(), StatusCode::OK);
        let approved_payload = json_body(approved).await;
        assert_eq!(
            approved_payload["token"]["scopes"],
            json!(["books:global", "comics:profile:main"])
        );
        let access_token = approved_payload["token"]["accessToken"].as_str().unwrap();

        seed_v4_record(&state, "main", "books", "book-allowed").await;
        seed_v4_record(&state, "main", "novels", "novel-forbidden").await;

        let ids = snapshot_entity_ids(&app, access_token).await;
        assert!(ids.contains(&"book-allowed".to_string()));
        assert!(!ids.contains(&"novel-forbidden".to_string()));

        let stored = db::load_pairing_session(&state.pool, "session-scoped")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            db::pairing_session_requested_scopes(&stored).unwrap(),
            vec!["books:global", "comics:profile:main"]
        );
    }

    #[tokio::test]
    async fn invalid_or_changed_requested_scopes_are_rejected() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-invalid-scopes",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let app = build_test_router(state.clone());

        let invalid = send_claim(
            app.clone(),
            claim_request_with_scopes(
                "session-invalid-scopes",
                "123456",
                "android-scoped",
                "Scoped Pixel",
                Some(&["novels:profile:other"]),
            ),
        )
        .await;
        assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);

        let initial = send_claim(
            app.clone(),
            claim_request_with_scopes(
                "session-invalid-scopes",
                "123456",
                "android-scoped",
                "Scoped Pixel",
                Some(&["books:global"]),
            ),
        )
        .await;
        assert_eq!(initial.status(), StatusCode::OK);

        let changed = send_claim(
            app,
            claim_request_with_scopes(
                "session-invalid-scopes",
                "123456",
                "android-scoped",
                "Scoped Pixel",
                Some(&["comics:profile:main"]),
            ),
        )
        .await;
        assert_eq!(changed.status(), StatusCode::CONFLICT);
        let payload = json_body(changed).await;
        assert_eq!(
            payload["error"]["code"],
            "PAIRING_REQUESTED_SCOPES_MISMATCH"
        );
    }

    #[tokio::test]
    async fn loopback_catalog_updates_granted_scopes_immediately() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-catalog",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let app = build_test_router(state.clone());
        let requested = ["books:global", "comics:profile:main"];
        let pending = send_claim(
            app.clone(),
            claim_request_with_scopes(
                "session-catalog",
                "123456",
                "android-catalog",
                "Catalog Pixel",
                Some(&requested),
            ),
        )
        .await;
        assert_eq!(pending.status(), StatusCode::OK);
        approve_pairing_session(&state.pool, "session-catalog")
            .await
            .unwrap();
        let approved = send_claim(
            app.clone(),
            claim_request_with_scopes(
                "session-catalog",
                "123456",
                "android-catalog",
                "Catalog Pixel",
                Some(&requested),
            ),
        )
        .await;
        let approved_payload = json_body(approved).await;
        let access_token = approved_payload["token"]["accessToken"]
            .as_str()
            .unwrap()
            .to_string();

        let catalog = app
            .clone()
            .oneshot(loopback_request("GET", "/v1/pairing/devices", None))
            .await
            .unwrap();
        assert_eq!(catalog.status(), StatusCode::OK);
        let catalog_payload = json_body(catalog).await;
        let device = catalog_payload
            .as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["deviceId"] == "android-catalog")
            .unwrap();
        assert_eq!(
            device["grantedScopes"],
            json!(["books:global", "comics:profile:main"])
        );

        let updated = app
            .clone()
            .oneshot(loopback_request(
                "POST",
                "/v1/pairing/devices/scopes",
                Some(json!({
                    "deviceId": "android-catalog",
                    "profileId": "main",
                    "grantedScopes": ["novels:profile:main"]
                })),
            ))
            .await
            .unwrap();
        assert_eq!(updated.status(), StatusCode::OK);
        let updated_payload = json_body(updated).await;
        assert_eq!(
            updated_payload["grantedScopes"],
            json!(["novels:profile:main"])
        );

        seed_v4_record(&state, "global", "books", "book-revoked").await;
        seed_v4_record(&state, "main", "novels", "novel-granted").await;

        let ids = snapshot_entity_ids(&app, &access_token).await;
        assert!(!ids.contains(&"book-revoked".to_string()));
        assert!(ids.contains(&"novel-granted".to_string()));
    }

    #[tokio::test]
    async fn loopback_revocation_rejects_the_device_until_it_pairs_again() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-revoke",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let app = build_test_router(state.clone());
        let requested = ["comics:profile:main"];
        let claim = || {
            claim_request_with_scopes(
                "session-revoke",
                "123456",
                "android-revoked",
                "Revoked Pixel",
                Some(&requested),
            )
        };
        send_claim(app.clone(), claim()).await;
        approve_pairing_session(&state.pool, "session-revoke")
            .await
            .unwrap();
        let approved = json_body(send_claim(app.clone(), claim()).await).await;
        let access_token = approved["token"]["accessToken"]
            .as_str()
            .unwrap()
            .to_string();
        let changes = "/v4/snapshot?scopeId=comics%3Aprofile%3Amain";
        let before = app
            .clone()
            .oneshot(authorized_get(changes, &access_token))
            .await
            .unwrap();
        assert_eq!(before.status(), StatusCode::OK);

        let revoke = || {
            loopback_request(
                "POST",
                "/v1/pairing/devices/revoke",
                Some(json!({ "deviceId": "android-revoked" })),
            )
        };
        let revoked = app.clone().oneshot(revoke()).await.unwrap();
        assert_eq!(revoked.status(), StatusCode::NO_CONTENT);

        let after = app
            .clone()
            .oneshot(authorized_get(changes, &access_token))
            .await
            .unwrap();
        assert_eq!(after.status(), StatusCode::UNAUTHORIZED);
        let catalog = json_body(
            app.clone()
                .oneshot(loopback_request("GET", "/v1/pairing/devices", None))
                .await
                .unwrap(),
        )
        .await;
        assert!(catalog
            .as_array()
            .unwrap()
            .iter()
            .all(|entry| entry["deviceId"] != "android-revoked"));
        assert_eq!(
            app.oneshot(revoke()).await.unwrap().status(),
            StatusCode::NOT_FOUND
        );
    }

    #[tokio::test]
    async fn claim_returns_rejected_after_rejection() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-rejected",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();

        let app = build_test_router(state.clone());
        let _ = send_claim(
            app.clone(),
            claim_request("session-rejected", "123456", "android-main", "Pixel"),
        )
        .await;

        reject_pairing_session(&state.pool, "session-rejected")
            .await
            .unwrap();

        let rejected = send_claim(
            app,
            claim_request("session-rejected", "123456", "android-main", "Pixel"),
        )
        .await;
        assert_eq!(rejected.status(), StatusCode::OK);
        let payload = json_body(rejected).await;
        assert_eq!(payload["status"], "rejected");
    }

    #[tokio::test]
    async fn claim_returns_gone_for_expired_session() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-expired",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() - 1,
        )
        .await
        .unwrap();

        let app = build_test_router(state);
        let response = send_claim(
            app,
            claim_request("session-expired", "123456", "android-main", "Pixel"),
        )
        .await;
        assert_eq!(response.status(), StatusCode::GONE);
    }

    #[tokio::test]
    async fn trusted_device_can_pair_another_profile_via_trusted_pool() {
        let (_temp, state) = build_state().await;
        let app = build_test_router(state.clone());

        create_pairing_session(
            &state.pool,
            "session-main",
            "main",
            "111111",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let _ = send_claim(
            app.clone(),
            claim_request("session-main", "111111", "android-shared", "Pixel"),
        )
        .await;
        approve_pairing_session(&state.pool, "session-main")
            .await
            .unwrap();
        let first_claim = send_claim(
            app.clone(),
            claim_request("session-main", "111111", "android-shared", "Pixel"),
        )
        .await;
        let first_payload = json_body(first_claim).await;
        assert_eq!(first_payload["token"]["grantedVia"], "qr");

        create_pairing_session(
            &state.pool,
            "session-test",
            "test",
            "222222",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let _ = send_claim(
            app.clone(),
            claim_request("session-test", "222222", "android-shared", "Pixel"),
        )
        .await;
        approve_pairing_session(&state.pool, "session-test")
            .await
            .unwrap();
        let second_claim = send_claim(
            app.clone(),
            claim_request("session-test", "222222", "android-shared", "Pixel"),
        )
        .await;
        assert_eq!(second_claim.status(), StatusCode::OK);
        let second_payload = json_body(second_claim).await;
        assert_eq!(second_payload["status"], "approved");
        assert_eq!(second_payload["token"]["grantedVia"], "trusted-pool");

        let access_token = second_payload["token"]["accessToken"]
            .as_str()
            .unwrap()
            .to_string();
        seed_v4_record(&state, "test", "novels", "novel-test-allowed").await;
        seed_v4_record(&state, "main", "novels", "novel-main-forbidden").await;

        let ids = snapshot_entity_ids(&app, &access_token).await;
        assert!(ids.contains(&"novel-test-allowed".to_string()));
        assert!(!ids.contains(&"novel-main-forbidden".to_string()));
    }

    #[tokio::test]
    async fn live_subscription_accepts_valid_bootstrap_session() {
        let (_temp, state) = build_state().await;
        let session = create_bootstrap_pairing_session(
            &state.pool,
            &state.tls_cert_sha256,
            "main",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let loaded =
            load_pairing_status_session(&state, &session.session_id, &session.pairing_code)
                .await
                .unwrap();
        assert_eq!(loaded.session_id, session.session_id);
        assert_eq!(loaded.pairing_code, session.pairing_code);
    }

    #[tokio::test]
    async fn live_subscription_rejects_invalid_or_expired_sessions() {
        let (_temp, state) = build_state().await;
        let session = create_bootstrap_pairing_session(
            &state.pool,
            &state.tls_cert_sha256,
            "main",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let expired = create_pairing_session(
            &state.pool,
            "bootstrap-expired-live",
            "main",
            "EXPIREDLIVE",
            "fingerprint",
            db::now_ms() - 1,
        )
        .await
        .unwrap();
        let missing = load_pairing_status_session(&state, "bootstrap-missing-live", "123456")
            .await
            .unwrap_err();
        assert!(matches!(missing, AppError::NotFound(_)));

        let wrong_code = load_pairing_status_session(&state, &session.session_id, "WRONGCODE")
            .await
            .unwrap_err();
        assert!(matches!(wrong_code, AppError::Unauthorized(_)));

        let expired_response =
            load_pairing_status_session(&state, &expired.session_id, &expired.pairing_code)
                .await
                .unwrap_err();
        assert!(matches!(expired_response, AppError::Gone(_)));
    }

    #[tokio::test]
    async fn live_pairing_emits_claimed_event_when_session_is_first_claimed() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-live-claimed",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let mut receiver = state.pairing_status_sender.subscribe();
        let app = build_test_router(state);

        let response = send_claim(
            app,
            claim_request("session-live-claimed", "123456", "android-main", "Pixel"),
        )
        .await;
        assert_eq!(response.status(), StatusCode::OK);

        let event = tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(event.event_type, PairingStatusEventType::StatusChanged);
        assert_eq!(event.status, PairingSessionStatus::Claimed);
        let raw = serde_json::to_string(&event).unwrap();
        assert!(!raw.contains("accessToken"));
    }

    #[tokio::test]
    async fn live_pairing_emits_approved_and_final_token_ready_only_after_approval() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-live-approved",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let mut receiver = state.pairing_status_sender.subscribe();
        let app = build_test_router(state.clone());

        let pending = send_claim(
            app.clone(),
            claim_request("session-live-approved", "123456", "android-main", "Pixel"),
        )
        .await;
        assert_eq!(pending.status(), StatusCode::OK);

        let claimed = tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(claimed.status, PairingSessionStatus::Claimed);

        let approved_session = approve_pairing_session(&state.pool, "session-live-approved")
            .await
            .unwrap()
            .unwrap();
        publish_pairing_transition(&state, &approved_session, true);

        let approved_events = vec![
            tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
                .await
                .unwrap()
                .unwrap(),
            tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
                .await
                .unwrap()
                .unwrap(),
            tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
                .await
                .unwrap()
                .unwrap(),
        ];
        assert_eq!(
            approved_events[0].event_type,
            PairingStatusEventType::StatusChanged
        );
        assert_eq!(approved_events[0].status, PairingSessionStatus::Approved);
        assert_eq!(
            approved_events[1].event_type,
            PairingStatusEventType::Approved
        );
        assert_eq!(
            approved_events[2].event_type,
            PairingStatusEventType::FinalTokenReady
        );
        let raw = serde_json::to_string(&approved_events[2]).unwrap();
        assert!(!raw.contains("accessToken"));
        assert!(PairingStatusEventType::FinalTokenReady.closes_socket());
    }

    #[tokio::test]
    async fn live_pairing_emits_rejected_event() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-live-rejected",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let mut receiver = state.pairing_status_sender.subscribe();

        let rejected_session = reject_pairing_session(&state.pool, "session-live-rejected")
            .await
            .unwrap()
            .unwrap();
        publish_pairing_transition(&state, &rejected_session, true);

        let first = tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
            .await
            .unwrap()
            .unwrap();
        let second = tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(first.event_type, PairingStatusEventType::StatusChanged);
        assert_eq!(first.status, PairingSessionStatus::Rejected);
        assert_eq!(second.event_type, PairingStatusEventType::Rejected);
        assert!(PairingStatusEventType::Rejected.closes_socket());
    }

    #[tokio::test]
    async fn live_pairing_emits_expired_event() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-live-expired",
            "main",
            "123456",
            "fingerprint",
            db::now_ms(),
        )
        .await
        .unwrap();
        let mut receiver = state.pairing_status_sender.subscribe();

        let expired_session =
            expire_pairing_session_if_needed(&state.pool, "session-live-expired", db::now_ms() + 1)
                .await
                .unwrap()
                .unwrap();
        publish_pairing_transition(&state, &expired_session, true);

        let first = tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
            .await
            .unwrap()
            .unwrap();
        let second = tokio::time::timeout(std::time::Duration::from_secs(1), receiver.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(first.event_type, PairingStatusEventType::StatusChanged);
        assert_eq!(first.status, PairingSessionStatus::Expired);
        assert_eq!(second.event_type, PairingStatusEventType::Expired);
        assert!(PairingStatusEventType::Expired.closes_socket());
    }

    #[tokio::test]
    async fn host_decision_route_requires_loopback() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-host-forbidden",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let app = build_test_router(state);

        let response = app
            .oneshot(host_decision_request(
                "session-host-forbidden",
                PairingHostDecision::Approve,
                None,
                "192.168.1.20:9000".parse().unwrap(),
            ))
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn host_decision_route_approves_claimed_session_from_loopback() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-host-approved",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let mut receiver = state.pairing_status_sender.subscribe();
        let app = build_test_router(state.clone());

        let claim_response = send_claim(
            app.clone(),
            claim_request(
                "session-host-approved",
                "123456",
                "desktop-joiner",
                "Joiner",
            ),
        )
        .await;
        assert_eq!(claim_response.status(), StatusCode::OK);
        let claimed = receiver.recv().await.unwrap();
        let code = claimed
            .verification_code
            .clone()
            .expect("claim carries its code");

        let response = app
            .oneshot(host_decision_request(
                "session-host-approved",
                PairingHostDecision::Approve,
                Some(&code),
                "127.0.0.1:4777".parse().unwrap(),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let payload = json_body(response).await;
        assert_eq!(payload["status"], "approved");
        assert_eq!(payload["claimedDeviceId"], "desktop-joiner");
        assert_eq!(
            payload["requestedScopes"],
            json!(["books:global", "novels:profile:main", "comics:profile:main"])
        );

        let first = receiver.recv().await.unwrap();
        let second = receiver.recv().await.unwrap();
        let third = receiver.recv().await.unwrap();
        assert_eq!(first.event_type, PairingStatusEventType::StatusChanged);
        assert_eq!(second.event_type, PairingStatusEventType::Approved);
        assert_eq!(third.event_type, PairingStatusEventType::FinalTokenReady);
    }

    #[tokio::test]
    async fn host_decision_route_rejects_claimed_session_from_loopback() {
        let (_temp, state) = build_state().await;
        create_pairing_session(
            &state.pool,
            "session-host-rejected",
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
        let mut receiver = state.pairing_status_sender.subscribe();
        let app = build_test_router(state.clone());

        let claim_response = send_claim(
            app.clone(),
            claim_request(
                "session-host-rejected",
                "123456",
                "desktop-joiner",
                "Joiner",
            ),
        )
        .await;
        assert_eq!(claim_response.status(), StatusCode::OK);
        let _claimed = receiver.recv().await.unwrap();

        let response = app
            .oneshot(host_decision_request(
                "session-host-rejected",
                PairingHostDecision::Reject,
                None,
                "[::1]:4777".parse().unwrap(),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let payload = json_body(response).await;
        assert_eq!(payload["status"], "rejected");
        assert_eq!(payload["claimedDeviceId"], "desktop-joiner");

        let first = receiver.recv().await.unwrap();
        let second = receiver.recv().await.unwrap();
        assert_eq!(first.event_type, PairingStatusEventType::StatusChanged);
        assert_eq!(second.event_type, PairingStatusEventType::Rejected);
    }

    async fn open_session(state: &SharedAppState, session_id: &str) {
        create_pairing_session(
            &state.pool,
            session_id,
            "main",
            "123456",
            "fingerprint",
            db::now_ms() + 60_000,
        )
        .await
        .unwrap();
    }

    fn phase(
        session_id: &str,
        device_id: &str,
        secret: &crate::syncd::pairing_crypto::ClaimVerificationSecret,
        reveal: Option<&str>,
    ) -> Request<Body> {
        let mut payload = claim_request(session_id, "123456", device_id, "Pixel");
        payload["verificationCommitment"] = secret.commitment_hex().into();
        if let Some(nonce) = reveal {
            payload["verificationNonce"] = nonce.into();
        }
        claim_post(&payload)
    }

    #[tokio::test]
    async fn claim_without_commitment_asks_the_client_to_update() {
        let (_temp, state) = build_state().await;
        open_session(&state, "session-old-client").await;
        let app = build_test_router(state.clone());

        let response = app
            .oneshot(claim_post(&claim_request(
                "session-old-client",
                "123456",
                "android-old",
                "Old Pixel",
            )))
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::UPGRADE_REQUIRED);
        let payload = json_body(response).await;
        assert_eq!(payload["error"]["code"], "CLIENT_VERSION_TOO_OLD");
        let session = db::load_pairing_session(&state.pool, "session-old-client")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(session.status, "pending");
    }

    #[tokio::test]
    async fn commit_then_reveal_yields_the_code_both_sides_derive() {
        let (_temp, state) = build_state().await;
        open_session(&state, "session-code").await;
        let app = build_test_router(state.clone());
        let secret = device_secret("android-code");

        let committed = json_body(
            app.clone()
                .oneshot(phase("session-code", "android-code", &secret, None))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(committed["status"], "awaiting_verification");
        assert_eq!(committed["claimedDeviceId"], "android-code");
        assert!(committed.get("token").is_none() || committed["token"].is_null());
        let host_nonce = committed["hostNonce"].as_str().unwrap().to_string();
        // The commitment alone claims nothing and shows nothing on the host.
        let untouched = db::load_pairing_session(&state.pool, "session-code")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(untouched.status, "pending");
        assert_eq!(untouched.verification_code, None);

        // Repeating the commitment is idempotent: same host nonce.
        let again = json_body(
            app.clone()
                .oneshot(phase("session-code", "android-code", &secret, None))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(again["hostNonce"], host_nonce);

        let revealed = app
            .clone()
            .oneshot(phase(
                "session-code",
                "android-code",
                &secret,
                Some(&secret.nonce_hex()),
            ))
            .await
            .unwrap();
        assert_eq!(revealed.status(), StatusCode::OK);
        assert_eq!(json_body(revealed).await["status"], "pending_approval");

        let client_code = crate::syncd::pairing_crypto::claim_verification_code(
            "fingerprint",
            "session-code",
            "android-code",
            &secret.commitment,
            &crate::syncd::pairing_crypto::from_hex(&host_nonce).unwrap(),
            &secret.nonce,
        );
        let host_code = db::load_pairing_verification_code(&state.pool, "session-code")
            .await
            .unwrap();
        assert_eq!(host_code.as_deref(), Some(client_code.as_str()));
        assert_eq!(client_code.len(), 6);
    }

    #[tokio::test]
    async fn reveal_must_open_the_commitment() {
        let (_temp, state) = build_state().await;
        open_session(&state, "session-wrong-nonce").await;
        let app = build_test_router(state.clone());
        let secret = device_secret("android-a");
        app.clone()
            .oneshot(phase("session-wrong-nonce", "android-a", &secret, None))
            .await
            .unwrap();

        let response = app
            .oneshot(phase(
                "session-wrong-nonce",
                "android-a",
                &secret,
                Some(&"00".repeat(32)),
            ))
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::CONFLICT);
        assert_eq!(
            json_body(response).await["error"]["code"],
            "PAIRING_VERIFICATION_MISMATCH"
        );
        let session = db::load_pairing_session(&state.pool, "session-wrong-nonce")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(session.status, "pending");
    }

    #[tokio::test]
    async fn a_revealed_claim_cannot_be_restarted_or_taken_over() {
        let (_temp, state) = build_state().await;
        open_session(&state, "session-locked-code").await;
        let app = build_test_router(state.clone());
        assert_eq!(
            send_claim(
                app.clone(),
                claim_request("session-locked-code", "123456", "android-a", "Pixel")
            )
            .await
            .status(),
            StatusCode::OK
        );
        let code = db::load_pairing_verification_code(&state.pool, "session-locked-code")
            .await
            .unwrap();

        // Same device, new commitment: the host already shows the first code.
        let fresh = device_secret("android-a-again");
        let restarted = app
            .clone()
            .oneshot(phase("session-locked-code", "android-a", &fresh, None))
            .await
            .unwrap();
        assert_eq!(restarted.status(), StatusCode::CONFLICT);

        // Another device cannot replace the claim either.
        let other = app
            .clone()
            .oneshot(phase(
                "session-locked-code",
                "android-b",
                &device_secret("android-b"),
                None,
            ))
            .await
            .unwrap();
        assert!(!other.status().is_success());

        // The original device keeps its code and status.
        let repeated = send_claim(
            app,
            claim_request("session-locked-code", "123456", "android-a", "Pixel"),
        )
        .await;
        assert_eq!(json_body(repeated).await["status"], "pending_approval");
        assert_eq!(
            db::load_pairing_verification_code(&state.pool, "session-locked-code")
                .await
                .unwrap(),
            code
        );
    }

    #[tokio::test]
    async fn approval_requires_the_code_of_the_claim() {
        let (_temp, state) = build_state().await;
        open_session(&state, "session-approve-code").await;
        let app = build_test_router(state.clone());
        send_claim(
            app.clone(),
            claim_request("session-approve-code", "123456", "android-a", "Pixel"),
        )
        .await;
        let code = db::load_pairing_verification_code(&state.pool, "session-approve-code")
            .await
            .unwrap()
            .unwrap();
        let wrong = if code == "000000" { "000001" } else { "000000" };
        let loopback: SocketAddr = "127.0.0.1:4777".parse().unwrap();

        for attempt in [None, Some(wrong)] {
            let response = app
                .clone()
                .oneshot(host_decision_request(
                    "session-approve-code",
                    PairingHostDecision::Approve,
                    attempt,
                    loopback,
                ))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::CONFLICT);
            assert_eq!(
                json_body(response).await["error"]["code"],
                "PAIRING_VERIFICATION_MISMATCH"
            );
        }
        let still_claimed = db::load_pairing_session(&state.pool, "session-approve-code")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(still_claimed.status, "claimed");

        let approved = app
            .oneshot(host_decision_request(
                "session-approve-code",
                PairingHostDecision::Approve,
                Some(&code),
                loopback,
            ))
            .await
            .unwrap();
        assert_eq!(approved.status(), StatusCode::OK);
        assert_eq!(json_body(approved).await["status"], "approved");
    }

    #[tokio::test]
    async fn only_the_host_screen_receives_the_code() {
        let (_temp, state) = build_state().await;
        open_session(&state, "session-redact").await;
        let app = build_test_router(state.clone());
        let mut receiver = state.pairing_status_sender.subscribe();
        send_claim(
            app,
            claim_request("session-redact", "123456", "android-a", "Pixel"),
        )
        .await;
        let event = receiver.recv().await.unwrap();
        assert!(event.verification_code.is_some());

        let host = PairingStatusAudience { host_screen: true }.redact(&event);
        let remote = PairingStatusAudience { host_screen: false }.redact(&event);
        assert_eq!(host.verification_code, event.verification_code);
        assert_eq!(remote.verification_code, None);
        let remote_json = serde_json::to_value(&remote).unwrap();
        assert!(remote_json.get("verificationCode").is_none());
    }
}
