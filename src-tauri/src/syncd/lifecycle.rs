use std::fs::OpenOptions;
use std::io::Write;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context};
use axum::extract::{ConnectInfo, Extension, State};
use axum::http::StatusCode;
use axum::response::Json;
use reqwest::Client;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, Error as RustlsError, SignatureScheme};
use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use super::config::SyncdConfig;
use super::middleware::{
    CLIENT_PROTOCOL_HEADER, CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION,
    LEGACY_CLIENT_PROTOCOL_HEADER, LEGACY_CLIENT_VERSION_HEADER,
};
use super::models::{
    AppError, AuthenticatedSession, ErrorBody, PairingTokenResponse, SharedAppState,
    SyncdDiscoveryDescriptor,
};
use super::network::detect_lan_ip;
use super::runtime_manifest::{
    reconcile_exited_runtime_manifest, runtime_manifest_path, SyncdRuntimeManifest,
};

const SHUTDOWN_RESPONSE_DELAY: Duration = Duration::from_millis(100);
const DEFAULT_SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(30);
const LAN_ADDRESS_FIRST_RETRY: Duration = Duration::from_secs(2);
const LAN_ADDRESS_MAX_RETRY: Duration = Duration::from_secs(30);
const STARTUP_LOG_FILE_NAME: &str = "syncd-startup.log";
const STARTUP_LOG_MAX_BYTES: u64 = 64 * 1024;
// Stable persisted device identity; the display name may be Epigraph while
// the database identity remains compatible with existing installations.
const LOCAL_AUTHORITY_DEVICE_ID: &str = "aethon-core-maintenance";
const LOCAL_AUTHORITY_PROFILE_ID: &str = "main";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShutdownRequest {
    #[serde(default)]
    pub run_id: String,
    #[serde(default)]
    pub nonce: String,
    pub server_id: String,
    pub expected_pid: u32,
    pub reason: ShutdownReason,
    /// Keep running while a paired device is connected, and stop once devices have left. A Core
    /// that predates the field ignores it and stops at once.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub unless_devices_connected: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ShutdownReason {
    Manual,
    Restart,
    PreUpdate,
    Uninstall,
    ParentExited,
    OsSignal,
    /// The desktop closed while devices were connected, and they have since left.
    DevicesDisconnected,
}

impl ShutdownReason {
    fn parse_cli(value: &str) -> anyhow::Result<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "manual" => Ok(Self::Manual),
            "restart" => Ok(Self::Restart),
            "pre-update" => Ok(Self::PreUpdate),
            "uninstall" => Ok(Self::Uninstall),
            other => bail!("unsupported shutdown reason '{other}'"),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShutdownResponse {
    pub run_id: String,
    pub nonce: String,
    pub accepted: bool,
    pub server_id: String,
    pub pid: u32,
    /// Shutdown was declined because paired devices are connected; see `unless_devices_connected`.
    #[serde(default)]
    pub kept_for_devices: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SuwayomiMaintenanceAction {
    Stop,
    Start,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SuwayomiMaintenanceRequest {
    #[serde(default)]
    pub run_id: String,
    #[serde(default)]
    pub nonce: String,
    pub server_id: String,
    pub expected_pid: u32,
    pub action: SuwayomiMaintenanceAction,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SuwayomiMaintenanceResponse {
    pub run_id: String,
    pub nonce: String,
    pub pid: u32,
    /// The Java stopped or started; none when there was nothing running to stop.
    pub java_pid: Option<u32>,
}

#[derive(Clone, Debug)]
pub struct ShutdownCoordinator {
    sender: watch::Sender<Option<ShutdownRequest>>,
}

impl ShutdownCoordinator {
    pub fn channel() -> (Self, watch::Receiver<Option<ShutdownRequest>>) {
        let (sender, receiver) = watch::channel(None);
        (Self { sender }, receiver)
    }

    pub fn subscribe(&self) -> watch::Receiver<Option<ShutdownRequest>> {
        self.sender.subscribe()
    }

    pub fn request(&self, request: ShutdownRequest) -> bool {
        self.sender.send_if_modified(|current| {
            if current.is_some() {
                false
            } else {
                *current = Some(request.clone());
                true
            }
        })
    }
}

pub async fn wait_for_shutdown_request(
    receiver: &mut watch::Receiver<Option<ShutdownRequest>>,
) -> Option<ShutdownRequest> {
    loop {
        if let Some(request) = receiver.borrow().clone() {
            return Some(request);
        }
        if receiver.changed().await.is_err() {
            return None;
        }
    }
}

pub async fn post_local_shutdown(
    State(state): State<SharedAppState>,
    Extension(session): Extension<AuthenticatedSession>,
    Extension(coordinator): Extension<ShutdownCoordinator>,
    ConnectInfo(remote_addr): ConnectInfo<SocketAddr>,
    Json(request): Json<ShutdownRequest>,
) -> Result<(StatusCode, Json<ShutdownResponse>), AppError> {
    let identity = verify_local_control(
        &state,
        &session,
        remote_addr,
        "Core shutdown",
        &request.run_id,
        &request.nonce,
        &request.server_id,
        request.expected_pid,
    )
    .await?;

    static CONTROL_GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _control = CONTROL_GATE.lock().await;
    if coordinator.subscribe().borrow().is_some() {
        return Err(AppError::Forbidden("Core shutdown already pending; request not accepted".into()));
    }
    if request.unless_devices_connected {
        let connected = state.device_presence.connected_devices();
        if connected > 0 {
            tracing::info!(connected, "Core kept running for connected devices");
            if state.device_presence.arm_exit_when_devices_leave() {
                spawn_exit_when_devices_leave(
                    state.clone(),
                    coordinator.clone(),
                    DEVICES_LEFT_GRACE,
                    DEVICES_LEFT_CHECK,
                );
            }
            return Ok((
                StatusCode::OK,
                Json(ShutdownResponse {
                    run_id: request.run_id,
                    nonce: request.nonce,
                    accepted: false,
                    server_id: identity.server_id,
                    pid: std::process::id(),
                    kept_for_devices: true,
                }),
            ));
        }
    }
    if state.config.ownership_mode == super::config::SyncdOwnershipMode::PersistentAttached {
        super::suwayomi_process::prepare_shutdown().await.map_err(AppError::Internal)?;
    }
    let accepted = coordinator.request(request.clone());
    Ok((
        StatusCode::ACCEPTED,
        Json(ShutdownResponse {
            run_id: request.run_id,
            nonce: request.nonce,
            accepted,
            server_id: identity.server_id,
            pid: std::process::id(),
            kept_for_devices: false,
        }),
    ))
}

/// How long a Core the desktop left running for devices waits, once none is connected, before it
/// stops. Covers a phone reconnecting after a network change or a short background pause.
const DEVICES_LEFT_GRACE: Duration = Duration::from_secs(5 * 60);
const DEVICES_LEFT_CHECK: Duration = Duration::from_secs(30);

/// Stop this Core once no paired device has been connected for `grace`. A desktop opening the app
/// again (a new local-authority event stream) takes the decision back and ends the watch.
fn spawn_exit_when_devices_leave(
    state: SharedAppState,
    coordinator: ShutdownCoordinator,
    grace: Duration,
    check: Duration,
) {
    let presence = state.device_presence.clone();
    let desktop_streams = presence.local_stream_opens();
    let mut shutdown = coordinator.subscribe();
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(check);
        let mut idle_since: Option<tokio::time::Instant> = None;
        loop {
            tokio::select! {
                _ = ticker.tick() => {}
                _ = wait_for_shutdown_request(&mut shutdown) => break,
            }
            if presence.local_stream_opens() != desktop_streams {
                tracing::info!("desktop is back; Core stays running");
                break;
            }
            if presence.connected_devices() > 0 {
                idle_since = None;
                continue;
            }
            let since = *idle_since.get_or_insert_with(tokio::time::Instant::now);
            if since.elapsed() >= grace {
                tracing::info!("no device connected since the desktop closed; stopping Core");
                coordinator.request(ShutdownRequest {
                    run_id: super::runtime_manifest::current_run_id().into(),
                    nonce: uuid::Uuid::new_v4().to_string(),
                    server_id: String::new(),
                    expected_pid: std::process::id(),
                    reason: ShutdownReason::DevicesDisconnected,
                    unless_devices_connected: false,
                });
                break;
            }
        }
        presence.disarm_exit_when_devices_leave();
    });
}

/// Stops or starts the main profile's Suwayomi for the Epigraph process that holds its runtime for
/// maintenance; see `suwayomi_process::stop_main_for_maintenance`.
pub async fn post_local_suwayomi_maintenance(
    State(state): State<SharedAppState>,
    Extension(session): Extension<AuthenticatedSession>,
    ConnectInfo(remote_addr): ConnectInfo<SocketAddr>,
    Json(request): Json<SuwayomiMaintenanceRequest>,
) -> Result<Json<SuwayomiMaintenanceResponse>, AppError> {
    verify_local_control(
        &state,
        &session,
        remote_addr,
        "Core Suwayomi maintenance",
        &request.run_id,
        &request.nonce,
        &request.server_id,
        request.expected_pid,
    )
    .await?;
    if state.config.ownership_mode != super::config::SyncdOwnershipMode::PersistentAttached {
        return Err(AppError::Forbidden(
            "This Core does not run the main Suwayomi profile.".to_string(),
        ));
    }
    let java_pid = match request.action {
        SuwayomiMaintenanceAction::Stop => {
            super::suwayomi_process::stop_main_for_maintenance().await
        }
        SuwayomiMaintenanceAction::Start => {
            super::suwayomi_process::start_main_for_maintenance().await.map(Some)
        }
    }
    .map_err(AppError::Internal)?;
    Ok(Json(SuwayomiMaintenanceResponse {
        run_id: request.run_id,
        nonce: request.nonce,
        pid: std::process::id(),
        java_pid,
    }))
}

/// Checks a local control request: loopback, a local-authority token, and this exact Core run and
/// identity. Returns the Core identity.
async fn verify_local_control(
    state: &SharedAppState,
    session: &AuthenticatedSession,
    remote_addr: SocketAddr,
    what: &str,
    run_id: &str,
    nonce: &str,
    server_id: &str,
    expected_pid: u32,
) -> Result<super::db::ServerIdentityRow, AppError> {
    if !remote_addr.ip().is_loopback() {
        return Err(AppError::Forbidden(format!(
            "{what} is only available from loopback."
        )));
    }
    if !session.token_id.starts_with("local-authority-") {
        return Err(AppError::Forbidden(format!(
            "{what} requires a local-authority token."
        )));
    }
    if expected_pid != std::process::id() {
        return Err(AppError::Forbidden(format!(
            "{what} PID does not match the running process."
        )));
    }
    if run_id != crate::syncd::runtime_manifest::current_run_id()
        || uuid::Uuid::parse_str(nonce).ok().is_none_or(|id| id.is_nil() || id.to_string() != nonce) {
        return Err(AppError::Forbidden("Core control run or nonce mismatch".into()));
    }

    let identity = super::db::load_server_identity(&state.pool)
        .await
        .map_err(|_| AppError::Internal("Failed to load Core identity.".to_string()))?;
    if server_id != identity.server_id {
        return Err(AppError::Forbidden(format!(
            "{what} serverId does not match the running server."
        )));
    }
    Ok(identity)
}

/// Asks the running Core to stop or start the main profile's Suwayomi while this process holds the
/// Suwayomi runtime for maintenance.
pub async fn request_suwayomi_maintenance(
    data_dir: &Path,
    action: SuwayomiMaintenanceAction,
    timeout: Duration,
) -> anyhow::Result<Option<u32>> {
    tokio::time::timeout(timeout, async {
        let manifest_path = runtime_manifest_path(data_dir);
        if reconcile_exited_runtime_manifest(&manifest_path) {
            bail!("Epigraph Core is not running");
        }
        let original = std::fs::read(&manifest_path).context("Missing Core ownership")?;
        let manifest: SyncdRuntimeManifest =
            serde_json::from_slice(&original).context("Malformed Core evidence preserved")?;
        manifest.validate().map_err(anyhow::Error::msg)?;
        let client = build_pinned_client(&manifest.fingerprint)?;
        let descriptor = fetch_descriptor(&client, &manifest).await?;
        verify_runtime_identity(&manifest, &descriptor)?;
        let token = issue_local_authority_token(&client, &manifest).await?;
        let nonce = uuid::Uuid::new_v4().to_string();
        let response = client
            .post(format!(
                "https://127.0.0.1:{}/v1/local/suwayomi-maintenance",
                manifest.port
            ))
            .timeout(timeout)
            .header("authorization", format!("Bearer {}", token.access_token))
            .header(CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
            .header(LEGACY_CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
            .header(CLIENT_PROTOCOL_HEADER, "1")
            .header(LEGACY_CLIENT_PROTOCOL_HEADER, "1")
            .json(&SuwayomiMaintenanceRequest {
                run_id: manifest.run_id.clone(),
                nonce: nonce.clone(),
                server_id: manifest.server_id.clone(),
                expected_pid: manifest.pid,
                action,
            })
            .send()
            .await
            .context("failed to reach Epigraph Core")?;
        if !response.status().is_success() {
            let status = response.status();
            let detail = response
                .json::<ErrorBody>()
                .await
                .map(|body| body.error.message)
                .unwrap_or_else(|_| "Core rejected the request".to_string());
            bail!("Core Suwayomi {action:?} failed with {status}: {detail}");
        }
        let response = response
            .json::<SuwayomiMaintenanceResponse>()
            .await
            .context("Core returned an invalid maintenance response")?;
        if response.run_id != manifest.run_id || response.nonce != nonce || response.pid != manifest.pid {
            bail!("Core maintenance acknowledgement identity mismatch");
        }
        Ok(response.java_pid)
    })
    .await
    .context("Epigraph Core did not answer in time")?
}

pub async fn run_command_line() -> anyhow::Result<()> {
    let mut args = std::env::args_os().skip(1);
    let Some(command) = args.next() else {
        return super::app::run().await;
    };
    match command.to_string_lossy().as_ref() {
        "serve" => run_serve_command(args.collect()).await,
        "shutdown" => run_shutdown_command(args.collect()).await,
        "autostart" => run_autostart_command(args.collect()),
        other => bail!("unsupported epigraph-syncd command '{other}'"),
    }
}

async fn run_serve_command(arguments: Vec<std::ffi::OsString>) -> anyhow::Result<()> {
    match arguments.as_slice() {
        [] => super::app::run().await,
        [mode] if mode == "--lan" => {
            let config = SyncdConfig::from_env();
            let lan_ip =
                wait_for_lan_ip(&config.data_dir, detect_lan_ip, LAN_ADDRESS_FIRST_RETRY).await;
            let port = config.bind_addr.port();
            std::env::set_var("EPIGRAPH_SYNCD_BIND_HOST", "0.0.0.0");
            std::env::set_var("EPIGRAPH_SYNCD_OWNERSHIP", "persistent-attached");
            std::env::set_var(
                "EPIGRAPH_SYNCD_ADVERTISED_BASE_URL",
                lan_advertised_base_url(lan_ip, port),
            );
            let result = super::app::run().await;
            if let Err(error) = &result {
                record_startup_note(&config.data_dir, &format!("Core stopped: {error:#}"));
            }
            result
        }
        _ => bail!("serve accepts only the optional --lan argument"),
    }
}

/// At sign-in the network often has no address yet. The autostarted Core waits for one instead of
/// exiting, since nothing would start it again until the next sign-in.
async fn wait_for_lan_ip(
    data_dir: &Path,
    mut detect: impl FnMut() -> anyhow::Result<IpAddr>,
    first_retry: Duration,
) -> IpAddr {
    let mut delay = first_retry;
    let mut waiting = false;
    loop {
        match detect() {
            Ok(ip) => {
                if waiting {
                    record_startup_note(data_dir, "LAN address found; starting");
                }
                return ip;
            }
            Err(error) => {
                if !waiting {
                    record_startup_note(data_dir, &format!("waiting for a LAN address: {error:#}"));
                    waiting = true;
                }
                tokio::time::sleep(delay).await;
                delay = (delay * 2).min(LAN_ADDRESS_MAX_RETRY);
            }
        }
    }
}

/// The autostarted Core has no console and no desktop reading its output, so its startup problems
/// go to a small file in its data folder.
fn record_startup_note(data_dir: &Path, message: &str) {
    let _ = std::fs::create_dir_all(data_dir);
    let path = data_dir.join(STARTUP_LOG_FILE_NAME);
    let oversized = std::fs::metadata(&path)
        .map(|metadata| metadata.len() > STARTUP_LOG_MAX_BYTES)
        .unwrap_or(false);
    let file = OpenOptions::new()
        .create(true)
        .write(true)
        .append(!oversized)
        .truncate(oversized)
        .open(&path);
    if let Ok(mut file) = file {
        let _ = writeln!(file, "{} {message}", super::db::now_ms());
    }
}

fn lan_advertised_base_url(lan_ip: IpAddr, port: u16) -> String {
    let host = match lan_ip {
        IpAddr::V4(ip) => ip.to_string(),
        IpAddr::V6(ip) => format!("[{ip}]"),
    };
    format!("https://{host}:{port}")
}

async fn run_shutdown_command(arguments: Vec<std::ffi::OsString>) -> anyhow::Result<()> {
    let mut args = arguments.into_iter();

    let mut data_dir = None;
    let mut reason = ShutdownReason::Manual;
    let mut timeout = DEFAULT_SHUTDOWN_TIMEOUT;
    while let Some(argument) = args.next() {
        match argument.to_string_lossy().as_ref() {
            "--data-dir" => {
                let value = args.next().context("--data-dir requires a path")?;
                data_dir = Some(PathBuf::from(value));
            }
            "--reason" => {
                let value = args.next().context("--reason requires a value")?;
                reason = ShutdownReason::parse_cli(&value.to_string_lossy())?;
            }
            "--timeout-seconds" => {
                let value = args.next().context("--timeout-seconds requires a value")?;
                let seconds = value
                    .to_string_lossy()
                    .parse::<u64>()
                    .context("--timeout-seconds must be a positive integer")?;
                if seconds == 0 || seconds > 300 {
                    bail!("--timeout-seconds must be between 1 and 300");
                }
                timeout = Duration::from_secs(seconds);
            }
            other => bail!("unsupported shutdown argument '{other}'"),
        }
    }

    let data_dir = data_dir.unwrap_or_else(|| SyncdConfig::from_env().data_dir);
    request_persistent_shutdown(&data_dir, reason, timeout).await?;
    Ok(())
}

fn run_autostart_command(arguments: Vec<std::ffi::OsString>) -> anyhow::Result<()> {
    const USAGE: &str = "autostart requires an action: install, remove, status, reconcile, or preference status|set on|set off";
    let arguments: Vec<String> = arguments
        .iter()
        .map(|argument| argument.to_string_lossy().into_owned())
        .collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let executable = std::env::current_exe()
        .context("failed to resolve Epigraph Core executable")?
        .canonicalize()
        .context("failed to canonicalize Epigraph Core executable")?;
    match arguments.as_slice() {
        ["install"] => super::autostart::install(&executable),
        ["remove"] => {
            super::autostart::remove(&executable)?;
            Ok(())
        }
        ["status"] => {
            println!(
                "{}",
                if super::autostart::is_registered(&executable)? {
                    "registered"
                } else {
                    "not-registered"
                }
            );
            Ok(())
        }
        ["reconcile"] => {
            let data_dir = SyncdConfig::from_env().data_dir;
            let registered = super::autostart::reconcile(&executable, &data_dir)?;
            println!("{}", if registered { "registered" } else { "not-registered" });
            Ok(())
        }
        ["preference", "status"] => {
            let data_dir = SyncdConfig::from_env().data_dir;
            println!(
                "{}",
                if super::autostart::keep_reachable(&data_dir) {
                    "on"
                } else {
                    "off"
                }
            );
            Ok(())
        }
        ["preference", "set", value @ ("on" | "off")] => {
            let data_dir = SyncdConfig::from_env().data_dir;
            super::autostart::write_keep_reachable(&data_dir, *value == "on")?;
            super::autostart::reconcile(&executable, &data_dir)?;
            Ok(())
        }
        _ => bail!("{USAGE}"),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ShutdownOutcome {
    /// No Core was running for this data directory.
    NotRunning,
    Stopped,
    /// The Core declined because paired devices are connected, and keeps running.
    KeptForDevices,
}

pub async fn request_persistent_shutdown(
    data_dir: &Path,
    reason: ShutdownReason,
    timeout: Duration,
) -> anyhow::Result<bool> {
    tokio::time::timeout(timeout, request_shutdown_inner(data_dir, reason, timeout, None, false))
        .await.context("Core shutdown deadline exceeded; evidence retained")?
        .map(|outcome| outcome == ShutdownOutcome::Stopped)
}

/// Stop exactly the Core `expected` names. With `unless_devices_connected` the Core keeps running
/// while a paired device is connected and stops on its own once devices leave.
pub async fn request_exact_shutdown(
    data_dir: &Path,
    reason: ShutdownReason,
    timeout: Duration,
    expected: &SyncdRuntimeManifest,
    unless_devices_connected: bool,
) -> anyhow::Result<ShutdownOutcome> {
    tokio::time::timeout(
        timeout,
        request_shutdown_inner(data_dir, reason, timeout, Some(expected), unless_devices_connected),
    )
    .await
    .context("Exact Core shutdown deadline exceeded; evidence retained")?
}

async fn request_shutdown_inner(data_dir: &Path, reason: ShutdownReason, timeout: Duration, retained: Option<&SyncdRuntimeManifest>, unless_devices_connected: bool) -> anyhow::Result<ShutdownOutcome> {
    let manifest_path = runtime_manifest_path(data_dir);
    // Nothing to stop when no Core ever ran here, it already stopped gracefully, or it was ended
    // by a reboot/crash. Installer hooks and repeated requests rely on this being idempotent.
    if reconcile_exited_runtime_manifest(&manifest_path) {
        return Ok(ShutdownOutcome::NotRunning);
    }
    let original = std::fs::read(&manifest_path).context("Missing Core ownership; graceful/manual reconciliation required")?;
    let manifest: SyncdRuntimeManifest = serde_json::from_slice(&original).context("Malformed Core evidence preserved")?;
    manifest.validate().map_err(anyhow::Error::msg)?;
    if retained.is_some_and(|expected| expected != &manifest) { bail!("Core run evidence differs from retained spawn; control refused"); }
    if uuid::Uuid::parse_str(&manifest.run_id).ok().is_none_or(|id| id.is_nil() || id.to_string() != manifest.run_id) {
        bail!("Legacy Core run identity missing; process and evidence preserved");
    }
    #[cfg(windows)]
    let process = {
        use crate::suwayomi_runtime::ownership::ProcessObject;
        let expected = manifest.process_identity.as_ref().and_then(|i| i.for_termination()).context("Core birth identity missing")?;
        let process = crate::suwayomi_runtime::ownership::windows::Process::open(manifest.pid, crate::suwayomi_runtime::command_line_hash).map_err(anyhow::Error::msg)?;
        if process.identity().map_err(anyhow::Error::msg)? != expected { bail!("Core process identity changed"); }
        process
    };
    #[cfg(not(windows))]
    bail!("Retained Core exit proof unavailable on this platform");
    let client = build_pinned_client(&manifest.fingerprint)?;
    let descriptor = fetch_descriptor(&client, &manifest).await?;
    verify_runtime_identity(&manifest, &descriptor)?;

    let token = issue_local_authority_token(&client, &manifest).await?;
    let url = format!("https://127.0.0.1:{}/v1/local/shutdown", manifest.port);
    let nonce = uuid::Uuid::new_v4().to_string();
    if std::fs::read(&manifest_path).ok().as_deref() != Some(original.as_slice()) { bail!("Core evidence changed"); }
    let response = client
        .post(url)
        .header("authorization", format!("Bearer {}", token.access_token))
        .header(CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
        .header(LEGACY_CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
        .header(CLIENT_PROTOCOL_HEADER, "1")
        .header(LEGACY_CLIENT_PROTOCOL_HEADER, "1")
        .json(&ShutdownRequest {
            run_id: manifest.run_id.clone(),
            nonce: nonce.clone(),
            server_id: manifest.server_id.clone(),
            expected_pid: manifest.pid,
            reason,
            unless_devices_connected,
        })
        .send()
        .await
        .context("failed to request Core shutdown")?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response
            .json::<ErrorBody>()
            .await
            .map(|body| body.error.message)
            .unwrap_or_else(|_| "Core rejected shutdown".to_string());
        bail!("Core shutdown failed with {status}: {detail}");
    }
    let response = response
        .json::<ShutdownResponse>()
        .await
        .context("Core returned an invalid shutdown response")?;
    if unless_devices_connected && response.kept_for_devices && !response.accepted
        && response.run_id == manifest.run_id && response.nonce == nonce
        && response.server_id == manifest.server_id && response.pid == manifest.pid {
        return Ok(ShutdownOutcome::KeptForDevices);
    }
    if !response.accepted || response.run_id != manifest.run_id || response.nonce != nonce
        || response.server_id != manifest.server_id || response.pid != manifest.pid {
        bail!("Core shutdown acknowledgement identity mismatch");
    }

    #[cfg(windows)]
    {
        use crate::suwayomi_runtime::ownership::ProcessObject;
        tokio::task::spawn_blocking(move || process.wait(timeout.as_millis().min(u32::MAX as u128) as u32))
            .await?.map_err(anyhow::Error::msg)?;
        if std::fs::read(&manifest_path).ok().as_deref() != Some(original.as_slice()) { bail!("Core evidence replaced; completion receipt refused"); }
        crate::suwayomi_runtime::record_confirmed_stop(&manifest_path, &original).map_err(anyhow::Error::msg)?;
    }
    Ok(ShutdownOutcome::Stopped)
}

async fn fetch_descriptor(
    client: &Client,
    manifest: &SyncdRuntimeManifest,
) -> anyhow::Result<SyncdDiscoveryDescriptor> {
    client
        .get(format!(
            "https://127.0.0.1:{}/v1/discovery/descriptor",
            manifest.port
        ))
        .send()
        .await
        .context("failed to probe Core identity")?
        .error_for_status()
        .context("Core identity probe was rejected")?
        .json()
        .await
        .context("Core returned an invalid discovery descriptor")
}

fn verify_runtime_identity(
    manifest: &SyncdRuntimeManifest,
    descriptor: &SyncdDiscoveryDescriptor,
) -> anyhow::Result<()> {
    if descriptor.server_id != manifest.server_id {
        bail!("Core descriptor serverId does not match runtime.json");
    }
    if !descriptor
        .tls_cert_sha256
        .eq_ignore_ascii_case(&manifest.fingerprint)
    {
        bail!("Core descriptor fingerprint does not match runtime.json");
    }
    Ok(())
}

async fn issue_local_authority_token(
    client: &Client,
    manifest: &SyncdRuntimeManifest,
) -> anyhow::Result<PairingTokenResponse> {
    client
        .post(format!(
            "https://127.0.0.1:{}/v1/local/authority-token",
            manifest.port
        ))
        .json(&serde_json::json!({
            "profileId": LOCAL_AUTHORITY_PROFILE_ID,
            "deviceId": LOCAL_AUTHORITY_DEVICE_ID,
        }))
        .send()
        .await
        .context("failed to request local Core authority token")?
        .error_for_status()
        .context("Core rejected local authority token request")?
        .json()
        .await
        .context("Core returned an invalid local authority token")
}

#[derive(Debug)]
struct FingerprintVerifier {
    expected_fingerprint: String,
}

impl ServerCertVerifier for FingerprintVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
        use sha2::{Digest, Sha256};

        let actual = Sha256::digest(end_entity.as_ref())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        if actual.eq_ignore_ascii_case(&self.expected_fingerprint) {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(RustlsError::General(
                "TLS fingerprint mismatch for Core lifecycle client".to_string(),
            ))
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls12_signature(message, cert, dss, &rustls::crypto::CryptoProvider::get_default().ok_or_else(|| RustlsError::General("Crypto provider unavailable".into()))?.signature_verification_algorithms)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls13_signature(message, cert, dss, &rustls::crypto::CryptoProvider::get_default().ok_or_else(|| RustlsError::General("Crypto provider unavailable".into()))?.signature_verification_algorithms)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::RSA_PKCS1_SHA384,
            SignatureScheme::RSA_PKCS1_SHA512,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::RSA_PSS_SHA384,
            SignatureScheme::RSA_PSS_SHA512,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::ECDSA_NISTP384_SHA384,
            SignatureScheme::ED25519,
        ]
    }
}

fn build_pinned_client(fingerprint: &str) -> anyhow::Result<Client> {
    super::tls::ensure_crypto_provider();
    let mut tls = ClientConfig::builder()
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(FingerprintVerifier {
            expected_fingerprint: fingerprint.trim().to_string(),
        }))
        .with_no_client_auth();
    tls.alpn_protocols = vec![b"h2".to_vec(), b"http/1.1".to_vec()];
    Client::builder()
        .timeout(Duration::from_secs(30))
        .use_preconfigured_tls(tls)
        .build()
        .context("failed to build pinned Core lifecycle client")
}

pub fn response_delay() -> Duration {
    SHUTDOWN_RESPONSE_DELAY
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use sha2::{Digest, Sha256};
    use tower::ServiceExt;

    use crate::syncd::config::SyncdAdvertisedEndpointResolver;
    use crate::syncd::db::{
        connect, ensure_test_token, issue_local_authority_token as issue_test_local_token,
        upsert_server_identity,
    };
    use crate::syncd::discovery::{
        SyncdClientDiscoveryContractProvider, SyncdClientDiscoveryGuidanceProvider,
        SyncdDiscoveryDescriptorProvider, SyncdDiscoveryProviderManager,
    };
    use crate::syncd::models::AppState;
    use tokio::sync::{broadcast, Mutex, RwLock};

    #[test]
    fn lan_advertisement_uses_the_effective_configured_port() {
        assert_eq!(
            lan_advertised_base_url("192.168.1.20".parse().unwrap(), 4779),
            "https://192.168.1.20:4779"
        );
        assert_eq!(
            lan_advertised_base_url("::1".parse().unwrap(), 4780),
            "https://[::1]:4780"
        );
    }

    #[tokio::test]
    async fn lan_core_waits_for_an_address_and_notes_why() {
        let dir = crate::syncd::test_dir::tempdir().unwrap();
        let mut attempts = 0;
        let ip = wait_for_lan_ip(
            dir.path(),
            || {
                attempts += 1;
                if attempts < 3 {
                    anyhow::bail!("no LAN address yet")
                }
                Ok("192.168.1.20".parse().unwrap())
            },
            Duration::from_millis(1),
        )
        .await;
        assert_eq!(ip, "192.168.1.20".parse::<IpAddr>().unwrap());
        assert_eq!(attempts, 3);
        let notes = std::fs::read_to_string(dir.path().join(STARTUP_LOG_FILE_NAME)).unwrap();
        let lines: Vec<&str> = notes.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].ends_with("waiting for a LAN address: no LAN address yet"));
        assert!(lines[1].ends_with("LAN address found; starting"));
    }

    #[tokio::test]
    async fn lan_core_with_an_address_writes_no_startup_notes() {
        let dir = crate::syncd::test_dir::tempdir().unwrap();
        let ip = wait_for_lan_ip(
            dir.path(),
            || Ok("10.0.0.5".parse().unwrap()),
            Duration::from_millis(1),
        )
        .await;
        assert_eq!(ip, "10.0.0.5".parse::<IpAddr>().unwrap());
        assert!(!dir.path().join(STARTUP_LOG_FILE_NAME).exists());
    }

    #[test]
    fn startup_notes_start_over_once_the_file_is_too_large() {
        let dir = crate::syncd::test_dir::tempdir().unwrap();
        let path = dir.path().join(STARTUP_LOG_FILE_NAME);
        std::fs::write(&path, vec![b'x'; STARTUP_LOG_MAX_BYTES as usize + 1]).unwrap();
        record_startup_note(dir.path(), "fresh");
        let notes = std::fs::read_to_string(&path).unwrap();
        assert!(notes.ends_with(" fresh\n"));
        assert!(notes.len() < 64);
    }

    #[test]
    fn coordinator_accepts_only_the_first_shutdown_request() {
        let (coordinator, receiver) = ShutdownCoordinator::channel();
        let first = ShutdownRequest {
            run_id: crate::syncd::runtime_manifest::current_run_id().into(),
            nonce: uuid::Uuid::new_v4().to_string(),
            server_id: "server-a".to_string(),
            expected_pid: 10,
            reason: ShutdownReason::PreUpdate,
            unless_devices_connected: false,
        };
        let second = ShutdownRequest {
            run_id: crate::syncd::runtime_manifest::current_run_id().into(),
            nonce: uuid::Uuid::new_v4().to_string(),
            server_id: "server-a".to_string(),
            expected_pid: 10,
            reason: ShutdownReason::Uninstall,
            unless_devices_connected: false,
        };

        assert!(coordinator.request(first.clone()));
        assert!(!coordinator.request(second));
        assert_eq!(receiver.borrow().clone(), Some(first));
    }

    #[tokio::test]
    async fn wait_observes_an_existing_request() {
        let (coordinator, mut receiver) = ShutdownCoordinator::channel();
        coordinator.request(ShutdownRequest {
            run_id: crate::syncd::runtime_manifest::current_run_id().into(),
            nonce: uuid::Uuid::new_v4().to_string(),
            server_id: "server-a".to_string(),
            expected_pid: 10,
            reason: ShutdownReason::Manual,
            unless_devices_connected: false,
        });
        assert_eq!(
            wait_for_shutdown_request(&mut receiver)
                .await
                .unwrap()
                .reason,
            ShutdownReason::Manual
        );
    }

    async fn test_state() -> (tempfile::TempDir, SharedAppState) {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let mut config = SyncdConfig::for_test(temp.path().to_path_buf());
        config.ownership_mode = super::super::config::SyncdOwnershipMode::EphemeralOwned;
        let pool = connect(&config).await.unwrap();
        upsert_server_identity(&pool, &config, &"a".repeat(64))
            .await
            .unwrap();
        let advertised_endpoint_resolver =
            SyncdAdvertisedEndpointResolver::from_config(&config).unwrap();
        let discovery_provider_manager =
            SyncdDiscoveryProviderManager::from_config(&config).unwrap();
        let initial_status =
            discovery_provider_manager.initial_status(&config, &advertised_endpoint_resolver);
        let (change_sender, _) = broadcast::channel(16);
        let (pairing_status_sender, _) = broadcast::channel(16);
        let state = Arc::new(AppState {
            config,
            advertised_endpoint_resolver,
            discovery_descriptor_provider: SyncdDiscoveryDescriptorProvider::default(),
            client_discovery_contract_provider: SyncdClientDiscoveryContractProvider::default(),
            client_discovery_guidance_provider: SyncdClientDiscoveryGuidanceProvider::default(),
            discovery_provider_manager,
            discovery_provider_state: Arc::new(RwLock::new(initial_status)),
            discovery_provider_runtime: Arc::new(Mutex::new(None)),
            pool,
            change_sender,
            pairing_status_sender,
            mutation_gate: Arc::new(Mutex::new(())),
            tls_cert_sha256: "a".repeat(64),
            device_presence: Default::default(),
        });
        (temp, state)
    }

    fn token_hash(raw: &str) -> String {
        Sha256::digest(raw.as_bytes())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }

    #[tokio::test]
    async fn b1_shutdown_rejects_missing_foreign_and_nil_run_or_nonce() {
        let (_temp, state) = test_state().await;
        let identity = super::super::db::load_server_identity(&state.pool).await.unwrap();
        let token = issue_test_local_token(&state.pool, &state.config, LOCAL_AUTHORITY_DEVICE_ID, LOCAL_AUTHORITY_PROFILE_ID).await.unwrap();
        let (coordinator, receiver) = ShutdownCoordinator::channel();
        let app = super::super::app::build_test_router_with_shutdown(state, coordinator);
        for (field, value) in [("runId", ""), ("runId", "3de1e5e7-51b8-4527-932f-62262013a814"),
            ("nonce", ""), ("nonce", "00000000-0000-0000-0000-000000000000")] {
            let req = shutdown_http_request(&token.access_token, &identity.server_id, "127.0.0.1:61234");
            let (parts, body) = req.into_parts();
            let mut value_json: serde_json::Value = serde_json::from_slice(&body.collect().await.unwrap().to_bytes()).unwrap();
            value_json[field] = serde_json::json!(value);
            let response = app.clone().oneshot(Request::from_parts(parts, Body::from(serde_json::to_vec(&value_json).unwrap()))).await.unwrap();
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{field}");
            assert!(receiver.borrow().is_none());
        }
    }

    #[tokio::test]
    async fn suwayomi_maintenance_route_is_local_and_for_the_persistent_core_only() {
        let (_temp, state) = test_state().await;
        let identity = super::super::db::load_server_identity(&state.pool).await.unwrap();
        let token = issue_test_local_token(&state.pool, &state.config, LOCAL_AUTHORITY_DEVICE_ID, LOCAL_AUTHORITY_PROFILE_ID).await.unwrap();
        assert_ne!(state.config.ownership_mode, super::super::config::SyncdOwnershipMode::PersistentAttached);
        let (coordinator, _receiver) = ShutdownCoordinator::channel();
        let app = super::super::app::build_test_router_with_shutdown(state, coordinator);
        let request = |remote: &str, run_id: String| {
            Request::post("/v1/local/suwayomi-maintenance")
                .header("content-type", "application/json")
                .header("authorization", format!("Bearer {}", token.access_token))
                .header(CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
                .header(LEGACY_CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
                .header(CLIENT_PROTOCOL_HEADER, "1")
                .header(LEGACY_CLIENT_PROTOCOL_HEADER, "1")
                .extension(ConnectInfo(remote.parse::<SocketAddr>().unwrap()))
                .body(Body::from(
                    serde_json::to_vec(&SuwayomiMaintenanceRequest {
                        run_id,
                        nonce: uuid::Uuid::new_v4().to_string(),
                        server_id: identity.server_id.clone(),
                        expected_pid: std::process::id(),
                        action: SuwayomiMaintenanceAction::Stop,
                    })
                    .unwrap(),
                ))
                .unwrap()
        };
        let current = || crate::syncd::runtime_manifest::current_run_id().to_string();
        for (remote, run_id) in [
            ("192.168.1.20:61234", current()),
            ("127.0.0.1:61234", "3de1e5e7-51b8-4527-932f-62262013a814".to_string()),
            // Exact identity, but this Core does not run the main profile.
            ("127.0.0.1:61234", current()),
        ] {
            let response = app.clone().oneshot(request(remote, run_id.clone())).await.unwrap();
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{remote} {run_id}");
        }
    }

    fn shutdown_http_request(token: &str, server_id: &str, remote: &str) -> Request<Body> {
        shutdown_http_request_with(token, server_id, remote, false)
    }

    fn shutdown_http_request_with(
        token: &str,
        server_id: &str,
        remote: &str,
        unless_devices_connected: bool,
    ) -> Request<Body> {
        Request::post("/v1/local/shutdown")
            .header("content-type", "application/json")
            .header("authorization", format!("Bearer {token}"))
            .header(CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
            .header(LEGACY_CLIENT_VERSION_HEADER, CURRENT_CLIENT_VERSION)
            .header(CLIENT_PROTOCOL_HEADER, "1")
            .header(LEGACY_CLIENT_PROTOCOL_HEADER, "1")
            .extension(ConnectInfo(remote.parse::<SocketAddr>().unwrap()))
            .body(Body::from(
                serde_json::to_vec(&ShutdownRequest {
                    run_id: crate::syncd::runtime_manifest::current_run_id().into(),
                    nonce: uuid::Uuid::new_v4().to_string(),
                    server_id: server_id.to_string(),
                    expected_pid: std::process::id(),
                    reason: ShutdownReason::PreUpdate,
                    unless_devices_connected,
                })
                .unwrap(),
            ))
            .unwrap()
    }

    #[tokio::test]
    async fn shutdown_route_requires_local_authority_and_matching_identity() {
        let (_temp, state) = test_state().await;
        let identity = super::super::db::load_server_identity(&state.pool)
            .await
            .unwrap();
        let local = issue_test_local_token(
            &state.pool,
            &state.config,
            LOCAL_AUTHORITY_DEVICE_ID,
            LOCAL_AUTHORITY_PROFILE_ID,
        )
        .await
        .unwrap();
        let (coordinator, receiver) = ShutdownCoordinator::channel();
        let app = super::super::app::build_test_router_with_shutdown(state, coordinator);

        let response = app
            .oneshot(shutdown_http_request(
                &local.access_token,
                &identity.server_id,
                "127.0.0.1:61234",
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::ACCEPTED);
        let payload: ShutdownResponse =
            serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(payload.accepted);
        assert_eq!(payload.server_id, identity.server_id);
        assert_eq!(
            receiver.borrow().as_ref().unwrap().reason,
            ShutdownReason::PreUpdate
        );
    }

    #[tokio::test]
    async fn shutdown_route_rejects_remote_or_paired_tokens() {
        let (_temp, state) = test_state().await;
        let identity = super::super::db::load_server_identity(&state.pool)
            .await
            .unwrap();
        ensure_test_token(
            &state.pool,
            "mobile-device",
            "main",
            &token_hash("paired-token"),
            &["books:global"],
        )
        .await
        .unwrap();
        let local = issue_test_local_token(
            &state.pool,
            &state.config,
            LOCAL_AUTHORITY_DEVICE_ID,
            LOCAL_AUTHORITY_PROFILE_ID,
        )
        .await
        .unwrap();
        let (coordinator, receiver) = ShutdownCoordinator::channel();
        let app = super::super::app::build_test_router_with_shutdown(state, coordinator);

        let paired = app
            .clone()
            .oneshot(shutdown_http_request(
                "paired-token",
                &identity.server_id,
                "127.0.0.1:61234",
            ))
            .await
            .unwrap();
        assert_eq!(paired.status(), StatusCode::FORBIDDEN);

        let remote = app
            .oneshot(shutdown_http_request(
                &local.access_token,
                &identity.server_id,
                "192.168.1.20:61234",
            ))
            .await
            .unwrap();
        assert_eq!(remote.status(), StatusCode::FORBIDDEN);
        assert!(receiver.borrow().is_none());
    }
    async fn local_shutdown_app(
        state: SharedAppState,
    ) -> (axum::Router, String, String, watch::Receiver<Option<ShutdownRequest>>) {
        let identity = super::super::db::load_server_identity(&state.pool).await.unwrap();
        let local = issue_test_local_token(
            &state.pool,
            &state.config,
            LOCAL_AUTHORITY_DEVICE_ID,
            LOCAL_AUTHORITY_PROFILE_ID,
        )
        .await
        .unwrap();
        let (coordinator, receiver) = ShutdownCoordinator::channel();
        let app = super::super::app::build_test_router_with_shutdown(state, coordinator);
        (app, local.access_token, identity.server_id, receiver)
    }

    #[tokio::test]
    async fn shutdown_unless_devices_connected_keeps_the_core_for_a_connected_device() {
        let (_temp, state) = test_state().await;
        let phone = state.device_presence.open_stream("paired-phone-token", "phone");
        let (app, token, server_id, receiver) = local_shutdown_app(state.clone()).await;

        let response = app
            .clone()
            .oneshot(shutdown_http_request_with(&token, &server_id, "127.0.0.1:61234", true))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let payload: ShutdownResponse =
            serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(!payload.accepted);
        assert!(payload.kept_for_devices);
        assert!(receiver.borrow().is_none());
        assert!(
            !state.device_presence.arm_exit_when_devices_leave(),
            "the Core watches for the devices to leave"
        );

        // A plain shutdown, such as an update, still stops the Core with a device connected.
        let response = app
            .oneshot(shutdown_http_request(&token, &server_id, "127.0.0.1:61234"))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::ACCEPTED);
        assert_eq!(receiver.borrow().as_ref().unwrap().reason, ShutdownReason::PreUpdate);
        drop(phone);
    }

    #[tokio::test]
    async fn shutdown_unless_devices_connected_stops_the_core_when_no_device_is_connected() {
        let (_temp, state) = test_state().await;
        // The desktop's own event stream is not a device.
        let _desktop = state
            .device_presence
            .open_stream("local-authority-desktop-main", LOCAL_AUTHORITY_DEVICE_ID);
        let (app, token, server_id, receiver) = local_shutdown_app(state.clone()).await;

        let response = app
            .oneshot(shutdown_http_request_with(&token, &server_id, "127.0.0.1:61234", true))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::ACCEPTED);
        let payload: ShutdownResponse =
            serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert!(payload.accepted);
        assert!(!payload.kept_for_devices);
        assert!(receiver.borrow().as_ref().unwrap().unless_devices_connected);
    }

    #[tokio::test]
    async fn a_core_kept_for_devices_stops_once_they_have_been_gone_for_the_grace_period() {
        let (_temp, state) = test_state().await;
        let (coordinator, mut receiver) = ShutdownCoordinator::channel();
        let phone = state.device_presence.open_stream("paired-phone-token", "phone");
        assert!(state.device_presence.arm_exit_when_devices_leave());
        spawn_exit_when_devices_leave(
            state.clone(),
            coordinator,
            Duration::from_millis(150),
            Duration::from_millis(20),
        );

        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(receiver.borrow().is_none(), "the phone is still connected");

        drop(phone);
        // The closed stream keeps the phone connected for the recent window; forget it.
        state.device_presence.forget_recent_activity_for_test();
        let request = tokio::time::timeout(
            Duration::from_secs(5),
            wait_for_shutdown_request(&mut receiver),
        )
        .await
        .expect("the Core stops once devices left")
        .unwrap();
        assert_eq!(request.reason, ShutdownReason::DevicesDisconnected);
        assert_eq!(request.expected_pid, std::process::id());
        assert!(!request.unless_devices_connected);
    }

    #[tokio::test]
    async fn a_desktop_opening_the_app_again_takes_back_a_core_kept_for_devices() {
        let (_temp, state) = test_state().await;
        let (coordinator, receiver) = ShutdownCoordinator::channel();
        assert!(state.device_presence.arm_exit_when_devices_leave());
        let phone = state.device_presence.open_stream("paired-phone-token", "phone");
        spawn_exit_when_devices_leave(
            state.clone(),
            coordinator,
            Duration::from_millis(150),
            Duration::from_millis(20),
        );

        let _desktop = state
            .device_presence
            .open_stream("local-authority-desktop-main", LOCAL_AUTHORITY_DEVICE_ID);
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        while !state.device_presence.arm_exit_when_devices_leave() {
            assert!(tokio::time::Instant::now() < deadline, "the watch ends");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        drop(phone);
        state.device_presence.forget_recent_activity_for_test();
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert!(receiver.borrow().is_none(), "the desktop decides again on its next Quit");
    }
}
