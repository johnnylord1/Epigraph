use std::fs::File;
use std::io::Write;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sysinfo::Pid;
use url::Url;

use crate::suwayomi_runtime::process_with_command_line;
use crate::suwayomi_startup_cache::StartupCache;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

// A disk record (including app_pid) cannot grant a new Core termination rights.
struct CoreSpawnLease {
    root: PathBuf,
    identity: crate::suwayomi_runtime::RuntimeProcessIdentity,
    #[cfg(windows)]
    process: crate::suwayomi_runtime::ownership::windows::Process,
}
static SPAWNED_RUNS: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, CoreSpawnLease>>> = std::sync::OnceLock::new();
fn spawned_runs() -> &'static std::sync::Mutex<std::collections::HashMap<String, CoreSpawnLease>> {
    SPAWNED_RUNS.get_or_init(Default::default)
}

const MAIN_PROFILE_KEY: &str = "main";
static CORE_CLOSING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static CORE_SPAWN_GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub async fn prepare_shutdown() -> Result<(), String> {
    CORE_CLOSING.store(true, std::sync::atomic::Ordering::Release);
    let _guard = tokio::time::timeout(Duration::from_secs(15), CORE_SPAWN_GATE.lock()).await
        .map_err(|_| "Core startup did not quiesce; ownership retained")?;
    stop_owned_instances(Duration::from_secs(5)).await?;
    Ok(())
}
fn main_server_port() -> u16 {
    crate::suwayomi_runtime::main_server_port()
}
const STARTUP_PROBE_INTERVAL: Duration = Duration::from_millis(500);
const STARTUP_PROBE_TIMEOUT_EMPTY: Duration = Duration::from_secs(240);
const STARTUP_PROBE_TIMEOUT_EXISTING: Duration = Duration::from_secs(360);
const PROBE_TIMEOUT: Duration = Duration::from_millis(2_500);
/// How long a health probe of a server that is already running may take. Applying a first sync
/// keeps Suwayomi's database busy, and even a trivial query then took 8 to 15 seconds to answer;
/// the readiness timeout above counted that as a hang and restarted the server every few minutes.
const HEALTH_PROBE_TIMEOUT: Duration = Duration::from_secs(10);
/// A running server that answered any Core request this recently is busy, not hung, whatever the
/// health probe says.
const RECENT_ANSWER_WINDOW: Duration = Duration::from_secs(60);
const SUPERVISOR_HEALTH_INTERVAL: Duration = Duration::from_secs(15);
const SUPERVISOR_CONFIGURATION_INTERVAL: Duration = Duration::from_secs(1);
const SUPERVISOR_RETRY_INTERVAL: Duration = Duration::from_secs(5);
/// Health probes in a row a running main server may miss before it is restarted. A JVM busy
/// restoring a synced library or collecting garbage can miss one probe; restarting it then threw
/// away the work it was doing (four restarts in twenty minutes of a first sync). With the retry
/// interval this still restarts a hung server within about half a minute.
const MISSED_PROBES_BEFORE_RESTART: u32 = 4;
static MISSED_HEALTH_PROBES: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// Records a health probe of the running main server; true once it missed enough in a row that it
/// is to be restarted, which also starts the count again for the next server.
fn record_health_probe(missed: &std::sync::atomic::AtomicU32, answered: bool) -> bool {
    use std::sync::atomic::Ordering;
    if answered {
        missed.store(0, Ordering::Release);
        return false;
    }
    if missed.fetch_add(1, Ordering::AcqRel) + 1 < MISSED_PROBES_BEFORE_RESTART {
        return false;
    }
    missed.store(0, Ordering::Release);
    true
}

/// When the main server last answered a Core request (0 for never), so a slow health probe of a
/// server that keeps answering projections, catalog reads and the proxy does not restart it.
static LAST_MAIN_ANSWER_MS: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

fn unix_ms_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or_default()
}

// ── On-demand main server ────────────────────────────────────────────────────────────────────────
//
// A Core the user keeps reachable from their devices (the keep-reachable preference) can run with
// no desktop open: after Windows sign-in, or once the desktop quits. Its Suwayomi then starts when a
// device needs comics and stops after SUWAYOMI_IDLE_TIMEOUT without a desktop, a connected device or
// a comics request. With a desktop open, or with the preference off, it runs all the time as before.

/// How long the main server may sit unused before an on-demand Core stops it.
pub const SUWAYOMI_IDLE_TIMEOUT: Duration = Duration::from_secs(15 * 60);
/// How long a device request waits for a sleeping server to start. A slower start goes on, and the
/// request gets the usual retryable "unavailable" answer, so the device's retry finds it ready.
/// Shorter than common client read timeouts, so the device sees that answer and not a dropped call.
const SUWAYOMI_WAKE_WAIT: Duration = Duration::from_secs(25);
/// How often a Core whose server sleeps looks for a desktop or a device that needs it.
const SUPERVISOR_ASLEEP_INTERVAL: Duration = Duration::from_secs(2);

/// Whether the main server starts on demand. The supervisor sets it from the preference.
static ON_DEMAND: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// When the main server was last needed, in unix milliseconds.
static LAST_DEMAND_MS: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
/// Read by each device comics request until it has reached the server. An idle stop takes it for
/// writing without waiting, so it never stops the server under a request that has begun.
static DEMAND_GATE: tokio::sync::RwLock<()> = tokio::sync::RwLock::const_new(());
static WAKE: WakeFlights = WakeFlights::new();

fn note_demand(now_ms: i64) {
    LAST_DEMAND_MS.fetch_max(now_ms, std::sync::atomic::Ordering::AcqRel);
}

fn idle_for(last_demand_ms: i64, now_ms: i64, timeout: Duration) -> bool {
    now_ms.saturating_sub(last_demand_ms) >= i64::try_from(timeout.as_millis()).unwrap_or(i64::MAX)
}

type WakeResult = Option<Result<(), String>>;

/// One start of a sleeping server at a time. Requests that arrive while it runs wait for that start.
struct WakeFlights {
    current: std::sync::Mutex<Option<tokio::sync::watch::Receiver<WakeResult>>>,
}

impl WakeFlights {
    const fn new() -> Self {
        Self {
            current: std::sync::Mutex::new(None),
        }
    }

    /// The start in progress, or a new one. The start runs as its own task, so a request that stops
    /// waiting does not cancel it.
    fn join_or_start<Fut>(&self, start: impl FnOnce() -> Fut) -> tokio::sync::watch::Receiver<WakeResult>
    where
        Fut: std::future::Future<Output = Result<(), String>> + Send + 'static,
    {
        let mut current = self.current.lock().unwrap();
        if let Some(flight) = current.as_ref().filter(|flight| flight_pending(flight)) {
            return flight.clone();
        }
        let (sender, flight) = tokio::sync::watch::channel(None);
        *current = Some(flight.clone());
        let start = start();
        tokio::spawn(async move {
            sender.send_replace(Some(start.await));
        });
        flight
    }

    fn in_progress(&self) -> bool {
        self.current.lock().unwrap().as_ref().is_some_and(flight_pending)
    }
}

/// A start that has not finished. One whose task ended without an answer is over too.
fn flight_pending(flight: &tokio::sync::watch::Receiver<WakeResult>) -> bool {
    flight.borrow().is_none() && flight.has_changed().is_ok()
}

async fn wait_for_wake(
    mut flight: tokio::sync::watch::Receiver<WakeResult>,
    timeout: Duration,
) -> Result<(), String> {
    match tokio::time::timeout(timeout, flight.wait_for(Option::is_some)).await {
        Ok(Ok(result)) => result.clone().unwrap_or_else(|| Err("Suwayomi start ended".into())),
        Ok(Err(_)) => Err("Suwayomi start ended without an answer".into()),
        Err(_) => Err("Suwayomi is still starting".into()),
    }
}

async fn start_main_on_demand() -> Result<(), String> {
    match ensure_main_owned_instance().await? {
        HeadlessSuwayomiOutcome::Attached(_) => Ok(()),
        HeadlessSuwayomiOutcome::Started(instance) => {
            tracing::info!(pid = instance.java_pid, "started managed Suwayomi for a device");
            Ok(())
        }
        HeadlessSuwayomiOutcome::NotConfigured => {
            Err("managed Suwayomi profile is not configured".into())
        }
    }
}

/// Held by a device comics request until it is answered; see [DEMAND_GATE].
pub(crate) struct SuwayomiDemand {
    _gate: tokio::sync::RwLockReadGuard<'static, ()>,
}

/// For a device request that needs `profile_id`'s Suwayomi: records the demand and, when the server
/// sleeps, starts it and waits for it up to [SUWAYOMI_WAKE_WAIT]. A start that fails or takes longer
/// is left to the request, which then answers with its usual retryable "unavailable" error. Keep the
/// result until the request is answered. None when the server does not start on demand.
pub(crate) async fn serve_on_demand(profile_id: &str) -> Option<SuwayomiDemand> {
    if profile_id != MAIN_PROFILE_KEY || !ON_DEMAND.load(std::sync::atomic::Ordering::Acquire) {
        return None;
    }
    let gate = DEMAND_GATE.read().await;
    note_demand(unix_ms_now());
    if WAKE.in_progress() || attach_main_owned_instance().is_none() {
        let flight = WAKE.join_or_start(start_main_on_demand);
        if let Err(error) = wait_for_wake(flight, SUWAYOMI_WAKE_WAIT).await {
            tracing::info!(
                error = %crate::suwayomi_runtime::sanitize_log_line(&error, &[]),
                "managed Suwayomi was not ready for a device request"
            );
        }
    }
    Some(SuwayomiDemand { _gate: gate })
}

/// Stops the main server when nothing has needed it for [SUWAYOMI_IDLE_TIMEOUT]. It gives up, without
/// waiting, when a device request is reaching the server, a start is in progress or the runtime is
/// held for maintenance, and checks `needed` again once requests are held off.
async fn stop_main_when_idle(needed: impl Fn() -> bool) -> Result<Option<u32>, String> {
    let Ok(_requests_held) = DEMAND_GATE.try_write() else {
        return Ok(None);
    };
    let idle = idle_for(
        LAST_DEMAND_MS.load(std::sync::atomic::Ordering::Acquire),
        unix_ms_now(),
        SUWAYOMI_IDLE_TIMEOUT,
    );
    if !idle || WAKE.in_progress() || needed() {
        return Ok(None);
    }
    let Ok(_runtime) = crate::suwayomi_maintenance::try_acquire_shared_file_lease(
        &crate::suwayomi_maintenance::default_runtime_root(),
    ) else {
        return Ok(None);
    };
    stop_main_instance().await
}

/// Records that the Suwayomi at `url` answered a request, whatever the status.
pub(crate) fn note_suwayomi_answer(url: &Url) {
    if url.port_or_known_default() == Some(main_server_port()) {
        LAST_MAIN_ANSWER_MS.store(unix_ms_now(), std::sync::atomic::Ordering::Release);
    }
}

fn answered_within(last_answer_ms: i64, now_ms: i64, window: Duration) -> bool {
    last_answer_ms > 0
        && now_ms.saturating_sub(last_answer_ms) <= i64::try_from(window.as_millis()).unwrap_or(i64::MAX)
}

/// Whether the running main server is alive: it answered another Core request within
/// [RECENT_ANSWER_WINDOW], or it answers a health probe. Checking the recent-answer timestamp
/// first avoids firing redundant HTTP probes while Suwayomi is actively serving requests.
async fn running_server_answers(port: u16) -> bool {
    if answered_within(
        LAST_MAIN_ANSWER_MS.load(std::sync::atomic::Ordering::Acquire),
        unix_ms_now(),
        RECENT_ANSWER_WINDOW,
    ) {
        return true;
    }
    probe_server_within(port, HEALTH_PROBE_TIMEOUT).await
}
// G1 keeps the heap an update grew until a collection runs; Suwayomi's official 5-minute
// periodic GC returns idle heap to the OS without causing GC thrashing under active H2 queries.
// Keep C2 JIT enabled (no TieredStopAtLevel=1) and omit StringDeduplication, which stalled
// H2 scans and saturated GC threads on large libraries.
const JAVA_TOOL_OPTIONS: &str =
    "-Djava.awt.headless=true -Xms64m -Xmx1536m -XX:+UseG1GC -XX:MinHeapFreeRatio=10 -XX:MaxHeapFreeRatio=30 -XX:G1PeriodicGCInterval=300000";
const DEFAULT_SERVER_CONF: &str = r#"server.ip = "127.0.0.1"
server.port = 4567
server.webUIEnabled = false
server.initialOpenInBrowserEnabled = false
server.systemTrayEnabled = false
server.webUIInterface = "browser"
server.webUIFlavor = "WebUI"
server.webUIChannel = "stable"
server.electronPath = ""
server.kcefEnabled = false
server.debugLogsEnabled = false
server.downloadAsCbz = true
server.autoDownloadNewChapters = false
server.globalUpdateInterval = 0
server.webUIUpdateCheckInterval = 0
server.maxSourcesInParallel = 2
"#;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerOwner {
    profile_key: String,
    root_dir: String,
    app_pid: u32,
    java_pid: u32,
    port: u16,
    server_url: String,
    started_at: u64,
    #[serde(default)]
    run_id: Option<String>,
    #[serde(default)]
    process_identity: Option<crate::suwayomi_runtime::RuntimeProcessIdentity>,
    #[serde(default)]
    spawned_by_core: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AttachedSuwayomi {
    pub profile_key: String,
    pub root_dir: PathBuf,
    pub java_pid: u32,
    pub server_url: String,
    pub run_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeadlessSuwayomiOutcome {
    Attached(AttachedSuwayomi),
    Started(AttachedSuwayomi),
    NotConfigured,
}

struct RuntimeInvocation {
    java: PathBuf,
    jar: PathBuf,
    working_dir: PathBuf,
}

pub fn start_headless_supervisor(
    mut shutdown: tokio::sync::watch::Receiver<Option<super::lifecycle::ShutdownRequest>>,
    device_presence: super::device_presence::DevicePresence,
    data_dir: PathBuf,
) {
    // A server left running by an earlier run gets the whole idle time before it is stopped.
    note_demand(unix_ms_now());
    tokio::spawn(async move {
        loop {
            if shutdown.borrow().is_some() {
                return;
            }

            let on_demand = super::autostart::keep_reachable(&data_dir);
            ON_DEMAND.store(on_demand, std::sync::atomic::Ordering::Release);
            let needed = || {
                !on_demand
                    || super::desktop_lease::desktop_is_open(&data_dir)
                    || device_presence.has_open_device_stream()
            };
            let delay = if needed() {
                note_demand(unix_ms_now());
                supervise_main().await
            } else if attach_main_owned_instance().is_none() {
                // Asleep: a device request starts it, and this loop does once a desktop opens or a
                // device connects.
                SUPERVISOR_ASLEEP_INTERVAL
            } else if idle_for(
                LAST_DEMAND_MS.load(std::sync::atomic::Ordering::Acquire),
                unix_ms_now(),
                SUWAYOMI_IDLE_TIMEOUT,
            ) {
                match stop_main_when_idle(needed).await {
                    Ok(Some(java_pid)) => tracing::info!(
                        pid = java_pid,
                        "stopped managed Suwayomi: nothing needed it for 15 minutes"
                    ),
                    Ok(None) => {}
                    Err(error) => tracing::warn!(
                        error = %crate::suwayomi_runtime::sanitize_log_line(&error, &[]),
                        "could not stop idle managed Suwayomi"
                    ),
                }
                SUPERVISOR_ASLEEP_INTERVAL
            } else {
                supervise_main().await
            };

            tokio::select! {
                _ = tokio::time::sleep(delay) => {}
                changed = shutdown.changed() => {
                    if changed.is_err() || shutdown.borrow().is_some() {
                        return;
                    }
                }
            }
        }
    });
}

/// Keeps the main server running and healthy; returns when to check it again.
async fn supervise_main() -> Duration {
    match ensure_main_owned_instance().await {
        Ok(HeadlessSuwayomiOutcome::Attached(_)) => SUPERVISOR_HEALTH_INTERVAL,
        Ok(HeadlessSuwayomiOutcome::Started(instance)) => {
            tracing::info!(
                profile = instance.profile_key,
                pid = instance.java_pid,
                endpoint = instance.server_url,
                root = %instance.root_dir.display(),
                "headless Core restored owned Suwayomi"
            );
            SUPERVISOR_HEALTH_INTERVAL
        }
        Ok(HeadlessSuwayomiOutcome::NotConfigured) => SUPERVISOR_CONFIGURATION_INTERVAL,
        Err(error) => {
            tracing::warn!(
                error = %crate::suwayomi_runtime::sanitize_log_line(&error, &[]),
                "headless Core could not ensure owned Suwayomi"
            );
            SUPERVISOR_RETRY_INTERVAL
        }
    }
}

pub async fn ensure_main_owned_instance() -> Result<HeadlessSuwayomiOutcome, String> {
    let runtime_root = crate::suwayomi_maintenance::default_runtime_root();
    recover_abandoned_main_work(&runtime_root).await?;
    // Hold the existing cross-process runtime lease through spawn/publication
    // and readiness. Exclusive update/reset excludes a new JVM while mutating.
    let _maintenance = crate::suwayomi_maintenance::try_acquire_shared_file_lease(&runtime_root)?;
    ensure_main_instance_under_lease().await
}

/// This Core outlives an update of the main profile, so it undoes one whose process died before
/// confirming or rolling it back (a runtime attempt still pending, an extension batch never settled),
/// even when no app starts the profile again. The update holds the runtime for maintenance while it
/// is alive; only once that lease is free is its work abandoned.
async fn recover_abandoned_main_work(runtime_root: &Path) -> Result<(), String> {
    let root = main_profile_root();
    if !crate::suwayomi_recovery::abandoned_work_at(runtime_root, &root) {
        return Ok(());
    }
    // A live update holds the lease; waiting for it would only find its work settled.
    if crate::suwayomi_maintenance::exclusive_file_lease_held(runtime_root)? {
        return Err("Suwayomi is temporarily unavailable while its runtime is maintained.".into());
    }
    // Taking the lease waits for in-flight writes and file locks, and the restore copies the profile:
    // both block, so they run off the runtime threads that serve the Core's HTTP and sync work.
    let lease_root = runtime_root.to_path_buf();
    let _recovering = tokio::task::spawn_blocking(move || {
        crate::suwayomi_maintenance::begin_exclusive_maintenance(
            &lease_root,
            "core-recovery",
            crate::suwayomi_maintenance::MaintenancePhase::Recovering,
        )
    })
    .await
    .map_err(|error| format!("Suwayomi recovery stopped: {error}"))??;
    // Read again under the lease: an update may have settled its work just before letting go, and
    // stopping its server then would only restart it.
    if !crate::suwayomi_recovery::abandoned_work_at(runtime_root, &root) {
        return Ok(());
    }
    stop_main_instance().await?;
    if let Some(java_pid) = find_java_pid_for_root(&root) {
        return Err(format!(
            "managed Suwayomi PID {java_pid} still runs an interrupted update; recovery will retry"
        ));
    }
    let restore_root = runtime_root.to_path_buf();
    let undone = tokio::task::spawn_blocking(move || {
        crate::suwayomi_recovery::roll_back_abandoned_work(&restore_root, &root)
    })
    .await
    .map_err(|error| format!("Suwayomi recovery stopped: {error}"))??;
    if undone {
        tracing::warn!("undid a Suwayomi update abandoned on the main profile");
    }
    Ok(())
}

/// Maintenance handoff. Only this Core holds the handle of the JVM it spawned for the main profile, so
/// an Epigraph process that updates, restores or resets that profile asks this Core to stop and start
/// it. Both are honoured only while another process holds the runtime for maintenance: its exclusive
/// lease is what keeps the supervisor, and every other starter, from bringing the old runtime back in
/// between, and it ends with that process even if it crashes. Returns the stopped Java PID, if any.
pub async fn stop_main_for_maintenance() -> Result<Option<u32>, String> {
    require_maintenance_elsewhere()?;
    tokio::time::sleep(crate::suwayomi_runtime::MAINTENANCE_WRITEBACK_GRACE).await;
    require_maintenance_elsewhere()?;
    let stopped = stop_main_instance().await?;
    if let Some(java_pid) = stopped {
        tracing::info!(pid = java_pid, "managed Suwayomi stopped for runtime maintenance");
    }
    Ok(stopped)
}

/// Stops the main profile's Java, proving it is the one started for that profile. The caller keeps
/// the supervisor from starting it again: it holds the runtime for maintenance, acts for whoever
/// does, or stops a server nothing needs (see [stop_main_when_idle]).
async fn stop_main_instance() -> Result<Option<u32>, String> {
    let _spawn = CORE_SPAWN_GATE.lock().await;
    if CORE_CLOSING.load(std::sync::atomic::Ordering::Acquire) {
        return Err("Core is shutting down".into());
    }
    let root = main_profile_root();
    let Some(instance) = attach_owned_instance(&root) else {
        return Ok(None);
    };
    let retained = instance
        .run_id
        .as_ref()
        .is_some_and(|run| spawned_runs().lock().unwrap().contains_key(run));
    if retained {
        stop_owned_instance(&instance, Duration::from_secs(5)).await?;
    } else {
        // Started by an earlier Core run, so no handle was retained; it is ended only once
        // proven to be the Java started for this profile.
        crate::suwayomi_runtime::stop_unresponsive_server(&root, instance.java_pid, Duration::ZERO)?;
    }
    Ok(Some(instance.java_pid))
}

/// Starts the main profile's Suwayomi for the process holding the runtime for maintenance, so it can
/// check the result before it lets go. Returns the Java PID once the server answers.
pub async fn start_main_for_maintenance() -> Result<u32, String> {
    require_maintenance_elsewhere()?;
    match ensure_main_instance_under_lease().await? {
        HeadlessSuwayomiOutcome::Attached(instance) | HeadlessSuwayomiOutcome::Started(instance) => {
            Ok(instance.java_pid)
        }
        HeadlessSuwayomiOutcome::NotConfigured => {
            Err("managed Suwayomi profile is not configured".into())
        }
    }
}

fn require_maintenance_elsewhere() -> Result<(), String> {
    if crate::suwayomi_maintenance::exclusive_file_lease_held(
        &crate::suwayomi_maintenance::default_runtime_root(),
    )? {
        Ok(())
    } else {
        Err("No Epigraph process holds the Suwayomi runtime for maintenance; request refused".into())
    }
}

/// `ensure_main_owned_instance` for a caller that already keeps runtime maintenance out, or that acts
/// for the process holding it.
async fn ensure_main_instance_under_lease() -> Result<HeadlessSuwayomiOutcome, String> {
    let _spawn = CORE_SPAWN_GATE.lock().await;
    if CORE_CLOSING.load(std::sync::atomic::Ordering::Acquire) { return Err("Core is shutting down".into()); }
    let root = main_profile_root();
    if !managed_profile_is_configured(&root) {
        return Ok(HeadlessSuwayomiOutcome::NotConfigured);
    }

    if let Some(instance) = attach_owned_instance(&root) {
        if running_server_answers(main_server_port()).await {
            record_health_probe(&MISSED_HEALTH_PROBES, true);
            return Ok(HeadlessSuwayomiOutcome::Attached(instance));
        }
        if process_age_secs(instance.java_pid).unwrap_or_default()
            < STARTUP_PROBE_TIMEOUT_EXISTING.as_secs()
        {
            return Err("managed Suwayomi is still starting".to_string());
        }
        if !record_health_probe(&MISSED_HEALTH_PROBES, false) {
            return Err("managed Suwayomi did not answer a health probe; checking again".to_string());
        }
        let retained = instance.run_id.as_ref().is_some_and(|run| spawned_runs().lock().unwrap().contains_key(run));
        if retained {
            stop_owned_instance(&instance, Duration::from_secs(5)).await?;
        } else {
            // Left by an earlier Core run, so no handle was retained for it.
            stop_unresponsive_java(&root, instance.java_pid)?;
        }
    }

    std::fs::create_dir_all(&root)
        .map_err(|error| format!("failed to prepare managed Suwayomi profile: {error}"))?;
    let _spawn_lease = acquire_spawn_lock(&root)?;

    // Another Epigraph process may have completed startup while this process was
    // waiting for the cross-process lease.
    if let Some(instance) = attach_owned_instance(&root) {
        return Ok(HeadlessSuwayomiOutcome::Attached(instance));
    }

    // A retained process handle can confirm a naturally exited child without
    // guessing from PID absence. Reconcile only runs this Core actually spawned.
    if let Ok(raw) = std::fs::read(root.join("server.owner.json")) {
        if let Ok(owner) = serde_json::from_slice::<ServerOwner>(&raw) {
            let known_run = owner.run_id.as_ref().is_some_and(|run| spawned_runs().lock().unwrap().contains_key(run));
            if known_run && !crate::suwayomi_runtime::has_confirmed_stop(&root.join("server.owner.json")) {
                stop_owned_instance(&AttachedSuwayomi {
                    profile_key: MAIN_PROFILE_KEY.into(), root_dir: root.clone(), java_pid: owner.java_pid,
                    server_url: format!("http://127.0.0.1:{}", main_server_port()), run_id: owner.run_id,
                }, Duration::from_secs(5)).await?;
            }
        }
    }
    // Debris of an owner write that was interrupted; every writer holds the spawn lease held here.
    match std::fs::remove_file(root.join("server.owner.json.tmp")) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            return Err(format!("failed to clear partial Suwayomi ownership: {error}"));
        }
        _ => {}
    }
    remove_stale_owner(&root)?;
    if let Some(java_pid) = find_java_pid_for_root(&root) {
        if running_server_answers(main_server_port()).await {
            record_health_probe(&MISSED_HEALTH_PROBES, true);
            let instance = publish_reconstructed_owner(&root, java_pid, false)?;
            return Ok(HeadlessSuwayomiOutcome::Attached(instance));
        }
        if process_age_secs(java_pid).unwrap_or_default() < STARTUP_PROBE_TIMEOUT_EXISTING.as_secs() {
            return Err(format!(
                "owned Suwayomi PID {java_pid} is running for the managed profile but is not ready"
            ));
        }
        if !record_health_probe(&MISSED_HEALTH_PROBES, false) {
            return Err(format!(
                "owned Suwayomi PID {java_pid} did not answer a health probe; checking again"
            ));
        }
        stop_unresponsive_java(&root, java_pid)?;
    }

    ensure_port_available(main_server_port())?;
    // Before the copy below, so a damaged configuration never becomes the newest copy.
    match crate::suwayomi_conf::heal(&root) {
        Ok(crate::suwayomi_conf::ConfHealth::Healthy) => {}
        Ok(outcome) => tracing::warn!(?outcome, "Suwayomi configuration was damaged"),
        Err(error) => tracing::warn!(error = %error, "Suwayomi configuration repair failed"),
    }
    // Release builds start the main profile here rather than through the desktop spawn, so the copy taken
    // before Suwayomi opens (and may upgrade) its database has to be made here as well.
    match crate::suwayomi_runtime::backup_local_server_files(&root) {
        Ok(Some(backup_dir)) => {
            tracing::info!(path = %backup_dir.display(), "preflight backup created")
        }
        Ok(None) => {}
        Err(error) => tracing::warn!(error = %error, "preflight backup skipped"),
    }
    seed_headless_server_conf(&root)?;
    let invocation = resolve_headless_runtime(
        &std::env::current_exe().map_err(|error| {
            format!("failed to resolve Epigraph Core executable for Suwayomi startup: {error}")
        })?,
        &root,
    )?;
    let had_database = root.join("database.mv.db").exists();
    let startup_cache = startup_cache_for(&invocation);
    let mut child = spawn_hidden_runtime(&root, &invocation, startup_cache.as_ref())?;
    let java_pid = child.id();

    // Publish identity immediately. If Core is interrupted while readiness is
    // pending, the next startup can safely reattach instead of creating a
    // second JVM for the same profile.
    let instance = match publish_reconstructed_owner(&root, java_pid, true) {
        Ok(instance) => instance,
        Err(error) => {
            crate::suwayomi_runtime::stop_std_child(&child)?;
            // Partial publication is retained for diagnosis.
            return Err(error);
        }
    };
    let timeout = if had_database {
        STARTUP_PROBE_TIMEOUT_EXISTING
    } else {
        STARTUP_PROBE_TIMEOUT_EMPTY
    };
    if let Err(error) =
        wait_for_spawned_runtime(&root, &mut child, startup_cache.as_ref(), timeout).await
    {
        stop_owned_instance(&instance, Duration::from_secs(5)).await?;
        return Err(error);
    }
    if let Some(cache) = startup_cache {
        cache.build_once_settled(
            crate::suwayomi_maintenance::default_runtime_root(),
            java_pid,
            || CORE_CLOSING.load(std::sync::atomic::Ordering::Acquire),
        );
    }

    Ok(HeadlessSuwayomiOutcome::Started(instance))
}

pub fn attach_owned_instances() -> Vec<AttachedSuwayomi> {
    owned_profile_roots()
        .into_iter()
        .filter_map(|root| attach_owned_instance(&root))
        .collect()
}

pub async fn stop_owned_instances(timeout: Duration) -> Result<Vec<AttachedSuwayomi>, String> {
    let instances: Vec<_> = spawned_runs().lock().map_err(|_| "Core leases unavailable")?.iter().map(|(run, lease)| AttachedSuwayomi {
        profile_key: MAIN_PROFILE_KEY.into(), root_dir: lease.root.clone(), java_pid: lease.identity.pid,
        server_url: format!("http://127.0.0.1:{}", main_server_port()), run_id: Some(run.clone()),
    }).collect();
    // Malformed or foreign evidence is never filtered into empty success.
    // Only the configured main root is relevant to this Core's authority.
    let root = main_profile_root();
    let owner = root.join("server.owner.json");
    if owner.exists() && !crate::suwayomi_runtime::has_confirmed_stop(&owner)
        && !instances.iter().any(|instance| instance.root_dir == root)
        // A record left by a reboot or crash must not block every later update.
        && remove_stale_owner(&root).is_err() {
        return Err("Managed runtime ownership is legacy, foreign or unretained; reconcile gracefully/manual first".into());
    }
    for instance in &instances {
        stop_owned_instance(instance, timeout).await?;
    }
    Ok(instances)
}

pub fn attach_main_owned_instance() -> Option<AttachedSuwayomi> {
    attach_owned_instance(&main_profile_root())
}

/// Runs `edit` on the main profile while its Suwayomi is stopped, then starts it again; for
/// settings Suwayomi only reads at startup. Only a run this Core spawned and still retains is
/// stopped, and no JVM can start for the profile until `edit` returns.
pub async fn edit_main_profile_while_stopped<T>(
    edit: impl FnOnce(&Path) -> Result<T, String>,
) -> Result<T, String> {
    let result = {
        let _maintenance = crate::suwayomi_maintenance::try_acquire_shared_file_lease(
            &crate::suwayomi_maintenance::default_runtime_root(),
        )?;
        let _spawn = CORE_SPAWN_GATE.lock().await;
        if CORE_CLOSING.load(std::sync::atomic::Ordering::Acquire) {
            return Err("Core is shutting down".into());
        }
        let root = main_profile_root();
        let instance = attach_owned_instance(&root).ok_or("managed Suwayomi is not running")?;
        let retained = instance
            .run_id
            .as_ref()
            .is_some_and(|run| spawned_runs().lock().unwrap().contains_key(run));
        if !retained {
            return Err("managed Suwayomi was not started by this Core".into());
        }
        stop_owned_instance(&instance, Duration::from_secs(5)).await?;
        edit(&root)
    };
    // The supervisor would restart it within one health interval; do it now.
    if let Err(error) = ensure_main_owned_instance().await {
        tracing::warn!(
            error = %crate::suwayomi_runtime::sanitize_log_line(&error, &[]),
            "managed Suwayomi did not restart after a settings edit; the supervisor will retry"
        );
    }
    result
}

/// Atomic replace for a file inside a Suwayomi profile.
pub fn write_profile_file(path: &Path, payload: &[u8]) -> Result<(), String> {
    write_file_atomic(path, payload)
        .map_err(|error| format!("could not write {}: {error}", path.display()))
}

fn attach_owned_instance(root: &Path) -> Option<AttachedSuwayomi> {
    let owner_path = root.join("server.owner.json");
    let owner: ServerOwner = serde_json::from_slice(&std::fs::read(owner_path).ok()?).ok()?;
    if !owner_matches_root_and_endpoint(&owner, root) {
        return None;
    }

    let pid = Pid::from_u32(owner.java_pid);
    let system = process_with_command_line(pid);
    let process = system.process(pid)?;
    if !java_process_matches_root(process, root) || !process_identity_matches(&owner, process) {
        return None;
    }

    let _ = (owner.app_pid, owner.started_at);
    Some(AttachedSuwayomi {
        profile_key: owner.profile_key,
        root_dir: root.to_path_buf(),
        java_pid: owner.java_pid,
        server_url: owner.server_url.trim_end_matches('/').to_string(),
        run_id: owner.run_id,
    })
}

async fn stop_owned_instance(instance: &AttachedSuwayomi, _timeout: Duration) -> Result<(), String> {
    use crate::suwayomi_runtime::ownership::Ownership;
    let path = instance.root_dir.join("server.owner.json");
    let raw = std::fs::read(&path).map_err(|_| "Missing Core ownership; process preserved")?;
    let owner: ServerOwner = serde_json::from_slice(&raw).map_err(|_| "Malformed Core ownership; process preserved")?;
    if !owner.run_id.as_ref().is_some_and(|run| spawned_runs().lock().unwrap().contains_key(run))
        || owner.app_pid != std::process::id() || owner.run_id != instance.run_id
        || owner.java_pid != instance.java_pid || owner.server_url != instance.server_url
        || owner.process_identity.as_ref().map(|identity| identity.pid) != Some(instance.java_pid) {
        return Err("Foreign or inconsistent Core run; process preserved".into());
    }
    let root = instance.root_dir.to_string_lossy();
    let ownership = Ownership { run_id: owner.run_id.as_deref(), requested_run_id: instance.run_id.as_deref().unwrap_or(""), profile: &owner.profile_key,
        root: &owner.root_dir, requested_profile: &instance.profile_key, requested_root: &root,
        spawned: owner.spawned_by_core, attach_only: false,
        identity: owner.process_identity.as_ref().and_then(|identity| identity.for_termination()) };
    #[cfg(windows)]
    {
        use crate::suwayomi_runtime::ownership::ProcessObject;
        let expected = crate::suwayomi_runtime::ownership::validate_record(&ownership)?;
        let mut leases = spawned_runs().lock().unwrap();
        let lease = leases.get_mut(owner.run_id.as_ref().ok_or("Missing Core run")?).ok_or("Missing retained Core handle")?;
        if owner.process_identity.as_ref() != Some(&lease.identity) || lease.process.creation_time()? != expected.created {
            return Err("Retained Core identity changed; process preserved".into());
        }
        if lease.process.wait(0).is_err() {
            crate::suwayomi_runtime::ownership::stop_verified(&ownership, &mut lease.process,
                || std::fs::read(&path).ok().as_deref() == Some(raw.as_slice()))?;
        } else if std::fs::read(&path).ok().as_deref() != Some(raw.as_slice()) {
            return Err("Core evidence changed during completion validation".into());
        }
        crate::suwayomi_runtime::record_confirmed_stop(&path, &raw)?;
        leases.remove(owner.run_id.as_ref().ok_or("Missing completed Core run")?);
        Ok(())
    }
    #[cfg(not(windows))]
    { let _ = ownership; Err("Handle-bound Core cleanup unavailable; process preserved".into()) }
}

fn main_profile_root() -> PathBuf {
    std::env::var_os("EPIGRAPH_LOCAL_SERVER_MAIN_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| profile_roots_base().join("epigraph-main"))
}

/// Roaming data folder of this Core. It follows `APPDATA` like the desktop does, so a Core started for an isolated
/// data folder (a debug build, a disposable profile) never looks at, or attaches to, the user's own servers.
fn profile_roots_base() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(dirs::data_dir)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn managed_profile_is_configured(root: &Path) -> bool {
    root.join("server.conf").exists()
        || root.join("database.mv.db").exists()
        || root.join("server.owner.json").exists()
        || root.join("extensions").is_dir()
}

fn acquire_spawn_lock(root: &Path) -> Result<crate::suwayomi_runtime::SpawnLease, String> {
    match crate::suwayomi_runtime::SpawnLease::try_acquire(&root.join("server.spawn.lock"), root) {
        Ok(Some(lease)) => Ok(lease),
        Ok(None) => Err("another Epigraph process is starting managed Suwayomi".to_string()),
        Err(error) => Err(format!("failed to acquire Suwayomi spawn lock: {error}")),
    }
}

/// A JVM for the profile that never answered within its startup window (deadlocked, out of memory)
/// would keep the profile offline until a reboot.
fn stop_unresponsive_java(root: &Path, java_pid: u32) -> Result<(), String> {
    if !crate::suwayomi_runtime::stop_unresponsive_server(root, java_pid, STARTUP_PROBE_TIMEOUT_EXISTING)? {
        return Err("managed Suwayomi is still starting".to_string());
    }
    tracing::warn!(java_pid, "ended a managed Suwayomi that stopped responding");
    Ok(())
}

fn remove_stale_owner(root: &Path) -> Result<(), String> {
    let path = root.join("server.owner.json");
    if root.join("server.owner.json.tmp").exists() { return Err("Partial ownership retained".into()); }
    if !path.exists() || crate::suwayomi_runtime::has_confirmed_stop(&path) { return Ok(()); }
    // A JVM ended by a reboot or crash never gets a receipt; accept only a proven exit.
    if let Ok(raw) = std::fs::read(&path) {
        let reconciled = match serde_json::from_slice::<ServerOwner>(&raw) {
            Ok(owner) => crate::suwayomi_runtime::confirm_exited_owner(
                &path,
                &raw,
                owner.java_pid,
                owner.process_identity.as_ref(),
            ),
            Err(_) => crate::suwayomi_runtime::confirm_abandoned_owner(&path),
        };
        if reconciled {
            return Ok(());
        }
    }
    Err("Unconfirmed stale or malformed ownership retained; refusing takeover".into())
}

fn resolve_headless_runtime(
    core_executable: &Path,
    profile_root: &Path,
) -> Result<RuntimeInvocation, String> {
    let managed_jar = crate::suwayomi_runtime_store::resolve_managed_jar(
        &crate::suwayomi_maintenance::default_runtime_root(),
        Some(profile_root),
    );
    resolve_headless_runtime_with_managed(core_executable, managed_jar.as_deref())
}

fn resolve_headless_runtime_with_managed(
    core_executable: &Path,
    managed_jar: Option<&Path>,
) -> Result<RuntimeInvocation, String> {
    for bundle in runtime_bundle_candidates(core_executable) {
        let java = bundled_java_path(&bundle);
        let bundled_jar = bundle.join("bin").join("Suwayomi-Server.jar");
        if !java.exists() {
            continue;
        }
        let jar = if let Some(managed_jar) = managed_jar.filter(|jar| jar.exists()) {
            managed_jar.to_path_buf()
        } else if bundled_jar.exists() {
            bundled_jar
        } else {
            continue;
        };
        let working_dir = jar
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| bundle.clone());
        return Ok(RuntimeInvocation {
            java,
            jar,
            working_dir,
        });
    }
    Err("managed Suwayomi runtime bundle was not found beside Epigraph Core".to_string())
}

fn runtime_bundle_candidates(core_executable: &Path) -> Vec<PathBuf> {
    let Some(directory) = core_executable.parent() else {
        return Vec::new();
    };
    let mut candidates = vec![
        directory.join("binaries").join("suwayomi-bundle"),
        directory
            .join("resources")
            .join("binaries")
            .join("suwayomi-bundle"),
    ];
    if let Some(parent) = directory.parent() {
        candidates.push(
            parent
                .join("Resources")
                .join("binaries")
                .join("suwayomi-bundle"),
        );
    }
    candidates.sort_by(|left, right| normalize_path(left).cmp(&normalize_path(right)));
    candidates.dedup_by(|left, right| paths_identical(left, right));
    candidates
}

fn bundled_java_path(bundle: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let launcher = bundle
            .join("jre")
            .join("bin")
            .join(format!("{SUWAYOMI_LAUNCHER_STEM}.exe"));
        if launcher.exists() {
            return launcher;
        }
        let javaw = bundle.join("jre").join("bin").join("javaw.exe");
        if javaw.exists() {
            return javaw;
        }
        bundle.join("jre").join("bin").join("java.exe")
    }
    #[cfg(not(windows))]
    {
        bundle.join("jre").join("bin").join("java")
    }
}

fn seed_headless_server_conf(root: &Path) -> Result<(), String> {
    let path = root.join("server.conf");
    let contents = if path.exists() {
        std::fs::read_to_string(&path)
            .map_err(|error| format!("failed to read managed Suwayomi configuration: {error}"))?
    } else {
        DEFAULT_SERVER_CONF.to_string()
    };
    let mut patched = patch_conf_key(contents, "server.webUIEnabled", "false");
    patched = patch_conf_key(patched, "server.initialOpenInBrowserEnabled", "false");
    patched = patch_conf_key(patched, "server.systemTrayEnabled", "false");
    // The Core-owned runtime is a catalog/GraphQL daemon and has no interactive WebView.
    // Keeping KCEF enabled starts an unnecessary native Chromium tree which can terminate the
    // parent JVM on headless Windows builds. Web authentication remains an explicit foreground
    // desktop/mobile flow; the persistent daemon must favor availability.
    patched = patch_conf_key(patched, "server.kcefEnabled", "false");
    patched = patch_conf_key(patched, "server.webUIUpdateCheckInterval", "0");
    patched = patch_conf_key(patched, "server.globalUpdateInterval", "0");
    patched = patch_conf_key(patched, "server.autoDownloadNewChapters", "false");
    patched = patch_conf_key(patched, "server.ip", "\"127.0.0.1\"");
    patched = patch_conf_key(patched, "server.port", &main_server_port().to_string());
    write_file_atomic(&path, patched.as_bytes())
        .map_err(|error| format!("failed to update managed Suwayomi configuration: {error}"))
}

fn patch_conf_key(contents: String, key: &str, value: &str) -> String {
    let replacement = format!("{key} = {value}");
    let mut found = false;
    let mut output = contents
        .lines()
        .map(|line| {
            if !found && line.trim_start().starts_with(key) {
                found = true;
                replacement.clone()
            } else {
                line.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    if !output.ends_with('\n') {
        output.push('\n');
    }
    if !found {
        output.push_str(&replacement);
        output.push('\n');
    }
    output
}

/// Hard cap per rotated spawn log file (current + one `.1` backup = at most 8 MiB per stream).
/// Suwayomi already maintains its own rolling `application.log`; spawn logs only need enough
/// bounded history to diagnose startup crashes or fatal JVM exits without unbounded disk growth.
const MAX_SPAWN_LOG_BYTES: u64 = 4 * 1024 * 1024;

fn rotated_log_path(path: &Path) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(".1");
    PathBuf::from(os)
}

fn rotate_spawn_log(path: &Path) {
    let backup = rotated_log_path(path);
    let _ = std::fs::remove_file(&backup);
    let _ = std::fs::rename(path, &backup);
}

fn drain_to_rotating_log<R: std::io::Read>(mut reader: R, path: &Path, max_bytes: u64) {
    let max_bytes = max_bytes.max(1);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    // Reclaim any oversized legacy log/backup left behind by older builds (e.g. unbounded 688 MB
    // spawn logs) so total disk footprint stays bounded to at most 2 * max_bytes immediately.
    let backup = rotated_log_path(path);
    if std::fs::metadata(&backup).is_ok_and(|meta| meta.len() > max_bytes) {
        let _ = std::fs::remove_file(&backup);
    }
    if let Ok(meta) = std::fs::metadata(path) {
        if meta.len() > max_bytes {
            let _ = std::fs::remove_file(path);
        } else if meta.len() == max_bytes {
            rotate_spawn_log(path);
        }
    }
    let open_append = |target: &Path| {
        std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(target)
            .ok()
    };
    let open_fresh = |target: &Path| {
        std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(target)
            .ok()
    };
    let mut file = open_append(path);
    let mut written = file
        .as_ref()
        .and_then(|handle| handle.metadata().ok())
        .map(|meta| meta.len())
        .unwrap_or(0);
    let mut buf = [0u8; 8192];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                let mut offset = 0usize;
                while offset < n {
                    if written >= max_bytes {
                        drop(file.take());
                        rotate_spawn_log(path);
                        file = open_fresh(path);
                        written = 0;
                    }
                    let room = (max_bytes - written).min((n - offset) as u64) as usize;
                    let slice = &buf[offset..offset + room];
                    if let Some(handle) = file.as_mut() {
                        if handle.write_all(slice).is_ok() {
                            written = written.saturating_add(slice.len() as u64);
                        }
                    }
                    offset += room;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
}

fn attach_bounded_spawn_log_drains(root: &Path, child: &mut Child) {
    let log_dir = root.join("logs");
    if let Some(stdout) = child.stdout.take() {
        let path = log_dir.join("suwayomi-spawn-out.log");
        let _ = std::thread::Builder::new()
            .name("suwayomi-stdout-log".into())
            .spawn(move || drain_to_rotating_log(stdout, &path, MAX_SPAWN_LOG_BYTES));
    }
    if let Some(stderr) = child.stderr.take() {
        let path = log_dir.join("suwayomi-spawn-err.log");
        let _ = std::thread::Builder::new()
            .name("suwayomi-stderr-log".into())
            .spawn(move || drain_to_rotating_log(stderr, &path, MAX_SPAWN_LOG_BYTES));
    }
}

fn extension_overlay_dir() -> Option<PathBuf> {
    std::env::var_os("EPIGRAPH_SYNCD_EXT_OVERLAY")
        .map(PathBuf::from)
        .filter(|dir| dir.is_dir())
}

/// The overlay puts a folder on the class path, which a class archive cannot cover.
fn startup_cache_for(invocation: &RuntimeInvocation) -> Option<StartupCache> {
    if extension_overlay_dir().is_some() {
        return None;
    }
    StartupCache::for_runtime(
        &crate::suwayomi_startup_cache::default_dir()?,
        &invocation.java,
        &invocation.jar,
        JAVA_TOOL_OPTIONS,
    )
}

fn spawn_hidden_runtime(
    root: &Path,
    invocation: &RuntimeInvocation,
    startup_cache: Option<&StartupCache>,
) -> Result<Child, String> {
    let root_argument = format!(
        "-Dsuwayomi.tachidesk.config.server.rootDir={}",
        root.display()
    );
    let mut command = Command::new(&invocation.java);
    command.arg(root_argument);
    command.arg(crate::suwayomi_runtime::managed_java_temp_dir_flag(root));
    command.args(JAVA_TOOL_OPTIONS.split_whitespace());
    #[cfg(target_os = "linux")]
    command.arg("-XX:TrimNativeHeapInterval=60000");
    command.arg("-noverify");
    if let Some(flag) = startup_cache.and_then(StartupCache::prepare_launch) {
        command.arg(flag);
    }
    // Extension overlay (PR #1885 child-first classloader): our patched classes precede
    // the official jar so new-API extensions load without touching upstream releases.
    match extension_overlay_dir() {
        Some(dir) => {
            command
                .args([
                    "-cp",
                    &format!("{};{}", dir.display(), invocation.jar.display()),
                ])
                .arg("suwayomi.tachidesk.MainKt");
        }
        None => {
            command.args(["-jar"]).arg(&invocation.jar);
        }
    }
    command
        .current_dir(&invocation.working_dir)
        .env_remove("JAVA_TOOL_OPTIONS")
        .stdin(Stdio::null())
        // Pipe child output through a size-bounded rotating drainer so startup exits stay
        // diagnosable while runaway stack traces can never grow logs unboundedly on disk.
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    let mut child = command
        .spawn()
        .map_err(|error| format!("failed to start managed Suwayomi headlessly: {error}"))?;
    attach_bounded_spawn_log_drains(root, &mut child);
    Ok(child)
}

async fn wait_for_spawned_runtime(
    root: &Path,
    child: &mut Child,
    startup_cache: Option<&StartupCache>,
    timeout: Duration,
) -> Result<(), String> {
    let started = Instant::now();
    loop {
        if CORE_CLOSING.load(std::sync::atomic::Ordering::Acquire) { return Err("Core shutdown interrupted startup readiness".into()); }
        if child
            .try_wait()
            .map_err(|error| format!("failed to inspect managed Suwayomi process: {error}"))?
            .is_some()
        {
            if let Some(cache) = startup_cache {
                cache.note_failed_launch();
            }
            return Err("managed Suwayomi exited before becoming ready".to_string());
        }
        if probe_server(main_server_port()).await {
            let listener = listener_pid_for_port(main_server_port());
            if listener.is_some_and(|pid| pid != child.id()) {
                return Err(format!(
                    "managed Suwayomi port {} belongs to PID {} instead of spawned PID {}",
                    main_server_port(),
                    listener.unwrap_or_default(),
                    child.id()
                ));
            }
            if listener_matches_spawned_process(listener, child.id())
                && java_pid_matches_root(child.id(), root)
            {
                return Ok(());
            }
        }
        if started.elapsed() >= timeout {
            return Err(format!(
                "managed Suwayomi did not become ready within {} seconds",
                timeout.as_secs()
            ));
        }
        tokio::time::sleep(STARTUP_PROBE_INTERVAL).await;
    }
}

async fn probe_server(port: u16) -> bool {
    probe_server_within(port, PROBE_TIMEOUT).await
}

fn probe_http_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_secs(3))
            .pool_idle_timeout(Duration::from_secs(30))
            .tcp_nodelay(true)
            .build()
            .expect("static Suwayomi probe client configuration must be valid")
    })
}

async fn probe_server_within(port: u16, timeout: Duration) -> bool {
    probe_http_client()
        .post(format!("http://127.0.0.1:{port}/api/graphql"))
        .timeout(timeout)
        .json(&serde_json::json!({ "query": "query EpigraphHeadlessReady { __typename }" }))
        .send()
        .await
        .is_ok_and(|response| response.status().is_success())
}

fn ensure_port_available(port: u16) -> Result<(), String> {
    TcpListener::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port))
        .map(|listener| drop(listener))
        .map_err(|_| format!("local Suwayomi port {port} is occupied by an unowned process"))
}

fn publish_reconstructed_owner(root: &Path, java_pid: u32, spawned_by_core: bool) -> Result<AttachedSuwayomi, String> {
    let server_url = format!("http://127.0.0.1:{}", main_server_port());
    let process_identity = runtime_process_identity_with_retry(java_pid).ok_or_else(|| {
        format!("could not establish process identity for managed Suwayomi PID {java_pid}")
    })?;
    let owner = ServerOwner {
        profile_key: MAIN_PROFILE_KEY.to_string(),
        root_dir: root.to_string_lossy().into_owned(),
        app_pid: std::process::id(),
        java_pid,
        port: main_server_port(),
        server_url: server_url.clone(),
        started_at: unix_now_secs(),
        run_id: Some(uuid::Uuid::new_v4().to_string()),
        process_identity: Some(process_identity),
        spawned_by_core,
    };
    write_file_atomic(
        &root.join("server.owner.json"),
        &serde_json::to_vec_pretty(&owner)
            .map_err(|error| format!("failed to serialize managed Suwayomi owner: {error}"))?,
    )
    .map_err(|error| format!("failed to publish managed Suwayomi owner: {error}"))?;
    crate::suwayomi_runtime::prune_stop_receipts(&root.join("server.owner.json"));
    if spawned_by_core {
        let identity = owner.process_identity.clone().ok_or("Missing birth identity")?;
        #[cfg(windows)]
        let process = {
            use crate::suwayomi_runtime::ownership::ProcessObject;
            let process = crate::suwayomi_runtime::ownership::windows::Process::open(java_pid, crate::suwayomi_runtime::command_line_hash)?;
            if Some(process.identity()?) != identity.for_termination() { return Err("Core spawn changed during lease capture".into()); }
            process
        };
        spawned_runs().lock().unwrap().insert(owner.run_id.clone().expect("generated run"), CoreSpawnLease {
            root: root.to_path_buf(), identity, #[cfg(windows)] process,
        });
    }
    Ok(AttachedSuwayomi {
        profile_key: owner.profile_key,
        root_dir: root.to_path_buf(),
        java_pid,
        server_url,
        run_id: owner.run_id,
    })
}

fn runtime_process_identity(pid: u32) -> Option<crate::suwayomi_runtime::RuntimeProcessIdentity> {
    crate::suwayomi_runtime::capture_process_identity(pid)
}

fn runtime_process_identity_with_retry(
    pid: u32,
) -> Option<crate::suwayomi_runtime::RuntimeProcessIdentity> {
    for _ in 0..20 {
        if let Some(identity) = runtime_process_identity(pid) {
            return Some(identity);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    None
}

fn process_identity_matches(owner: &ServerOwner, process: &sysinfo::Process) -> bool {
    if !owner.run_id.as_ref().is_some_and(|run| uuid::Uuid::parse_str(run).is_ok_and(|id| !id.is_nil())) { return false; }
    let Some(expected) = owner.process_identity.as_ref() else { return false; };
    expected.pid == process.pid().as_u32()
        && runtime_process_identity(expected.pid).as_ref() == Some(expected)
}

fn process_age_secs(pid: u32) -> Option<u64> {
    let pid = Pid::from_u32(pid);
    let system = process_with_command_line(pid);
    let started_at = system.process(pid)?.start_time();
    Some(unix_now_secs().saturating_sub(started_at))
}

fn find_java_pid_for_root(root: &Path) -> Option<u32> {
    let system = crate::suwayomi_runtime::java_process_snapshot();
    system
        .processes()
        .values()
        .find(|process| java_process_matches_root(process, root))
        .map(|process| process.pid().as_u32())
}

fn java_pid_matches_root(pid: u32, root: &Path) -> bool {
    let pid = Pid::from_u32(pid);
    process_with_command_line(pid)
        .process(pid)
        .is_some_and(|process| java_process_matches_root(process, root))
}

#[cfg(windows)]
fn listener_pid_for_port(port: u16) -> Option<u32> {
    let output = Command::new("netstat")
        .args(["-ano", "-p", "tcp"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    parse_windows_listener_pid(&String::from_utf8_lossy(&output.stdout), port)
}

#[cfg(not(windows))]
fn listener_pid_for_port(_port: u16) -> Option<u32> {
    None
}

fn parse_windows_listener_pid(output: &str, port: u16) -> Option<u32> {
    let suffix = format!(":{port}");
    output.lines().find_map(|line| {
        let fields = line.split_whitespace().collect::<Vec<_>>();
        (fields.len() >= 5
            && fields[0].eq_ignore_ascii_case("TCP")
            && fields[1].ends_with(&suffix)
            && fields[3].eq_ignore_ascii_case("LISTENING"))
        .then(|| fields[4].parse::<u32>().ok())
        .flatten()
    })
}

#[cfg(windows)]
fn listener_matches_spawned_process(listener: Option<u32>, expected_pid: u32) -> bool {
    listener == Some(expected_pid)
}

#[cfg(not(windows))]
fn listener_matches_spawned_process(_listener: Option<u32>, _expected_pid: u32) -> bool {
    true
}

fn unix_now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn write_file_atomic(path: &Path, payload: &[u8]) -> std::io::Result<()> {
    let temporary = path.with_extension(format!(
        "{}.tmp",
        path.extension()
            .and_then(|extension| extension.to_str())
            .unwrap_or("new")
    ));
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    {
        let mut file = File::create(&temporary)?;
        file.write_all(payload)?;
        file.sync_all()?;
    }
    atomic_replace_file(&temporary, path)
}

/// Shares the long-path-safe replace used by the runtime maintenance state.
fn atomic_replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    crate::suwayomi_maintenance::atomic_replace_file(from, to)
}

fn owner_matches_root_and_endpoint(owner: &ServerOwner, root: &Path) -> bool {
    if owner.java_pid == 0
        || owner.profile_key.trim().is_empty()
        || !paths_identical(Path::new(&owner.root_dir), root)
    {
        return false;
    }
    let Ok(url) = Url::parse(owner.server_url.trim_end_matches('/')) else {
        return false;
    };
    matches!(url.scheme(), "http" | "https")
        && matches!(url.host_str(), Some("127.0.0.1") | Some("localhost"))
        && url.port_or_known_default() == Some(owner.port)
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(url.path(), "" | "/")
        && url.query().is_none()
        && url.fragment().is_none()
}

/// The bundled Java runs under its own name so Task Manager can tell it apart; a system or older
/// bundled Java still runs as `java`/`javaw`.
pub(crate) const SUWAYOMI_LAUNCHER_STEM: &str = "epigraph-suwayomi";

/// Whether a process name belongs to a Java that may run Suwayomi. The root flag on its command
/// line, checked separately, says whose Suwayomi it is.
pub(crate) fn is_suwayomi_java_name(name: &std::ffi::OsStr) -> bool {
    let name = name.to_string_lossy().to_ascii_lowercase();
    name.contains("java") || name.trim_end_matches(".exe") == SUWAYOMI_LAUNCHER_STEM
}

fn java_process_matches_root(process: &sysinfo::Process, root: &Path) -> bool {
    if !is_suwayomi_java_name(process.name()) {
        return false;
    }
    let expected = format!(
        "-Dsuwayomi.tachidesk.config.server.rootDir={}",
        root.to_string_lossy()
    );
    process
        .cmd()
        .iter()
        .any(|argument| root_flag_matches(&argument.to_string_lossy(), &expected))
}

fn root_flag_matches(argument: &str, expected: &str) -> bool {
    let argument = argument.trim().trim_matches('"');
    let expected = expected.trim().trim_matches('"');
    #[cfg(windows)]
    {
        argument.eq_ignore_ascii_case(expected)
    }
    #[cfg(not(windows))]
    {
        argument == expected
    }
}

fn owned_profile_roots() -> Vec<PathBuf> {
    let explicit = [
        "EPIGRAPH_LOCAL_SERVER_MAIN_ROOT",
        "EPIGRAPH_LOCAL_SERVER_TEST_ROOT",
    ]
    .into_iter()
    .filter_map(std::env::var_os)
    .map(PathBuf::from);
    owned_profile_roots_under(&profile_roots_base(), explicit)
}

fn owned_profile_roots_under(base: &Path, explicit: impl IntoIterator<Item = PathBuf>) -> Vec<PathBuf> {
    let mut roots = vec![base.join("epigraph-main"), base.join("epigraph")];
    roots.extend(explicit);
    if let Ok(entries) = std::fs::read_dir(&base) {
        roots.extend(
            entries
                .flatten()
                .take(128)
                .map(|entry| entry.path())
                .filter(|path| {
                    path.file_name()
                        .and_then(|name| name.to_str())
                        .is_some_and(|name| name.starts_with("epigraph-profile-"))
                }),
        );
    }
    roots.sort_by(|left, right| normalize_path(left).cmp(&normalize_path(right)));
    roots.dedup_by(|left, right| paths_identical(left, right));
    roots
}


fn paths_identical(left: &Path, right: &Path) -> bool {
    normalize_path(left) == normalize_path(right)
}

fn normalize_path(path: &Path) -> String {
    let normalized = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    #[cfg(windows)]
    {
        normalized
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .replace('/', r"\")
            .to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        normalized.to_string_lossy().into_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn managed_java_tool_options_include_bounded_idle_heap_tuning() {
        let flags: Vec<&str> = JAVA_TOOL_OPTIONS.split_whitespace().collect();
        for flag in [
            "-Djava.awt.headless=true",
            "-Xms64m",
            "-Xmx1536m",
            "-XX:+UseG1GC",
            "-XX:MinHeapFreeRatio=10",
            "-XX:MaxHeapFreeRatio=30",
            "-XX:G1PeriodicGCInterval=300000",
        ] {
            assert!(flags.contains(&flag), "missing {flag}");
        }
        // C2 JIT must remain enabled and StringDeduplication disabled to prevent GC thrashing.
        for forbidden in [
            "-XX:TieredStopAtLevel=1",
            "-XX:+UseStringDeduplication",
            "-XX:ReservedCodeCacheSize=64m",
        ] {
            assert!(!flags.contains(&forbidden), "forbidden flag present: {forbidden}");
        }
    }

    #[test]
    fn rotating_spawn_log_bounds_file_size_and_keeps_one_backup() {
        let dir = crate::syncd::test_dir::tempdir().expect("tempdir");
        let path = dir.path().join("logs").join("suwayomi-spawn-out.log");
        let payload = vec![b'x'; 2500];
        drain_to_rotating_log(std::io::Cursor::new(payload), &path, 1024);

        let current_len = std::fs::metadata(&path).expect("current log").len();
        let backup_len = std::fs::metadata(rotated_log_path(&path))
            .expect("backup log")
            .len();
        assert!(current_len <= 1024, "current log exceeded cap: {current_len}");
        assert!(backup_len <= 1024, "backup log exceeded cap: {backup_len}");
        assert!(current_len + backup_len > 0);
    }

    #[test]
    fn rotating_spawn_log_reclaims_oversized_legacy_files() {
        let dir = crate::syncd::test_dir::tempdir().expect("tempdir");
        let path = dir.path().join("logs").join("suwayomi-spawn-out.log");
        let backup = rotated_log_path(&path);
        std::fs::create_dir_all(path.parent().expect("parent")).expect("create logs dir");
        std::fs::write(&path, vec![b'a'; 8192]).expect("write legacy oversized log");
        std::fs::write(&backup, vec![b'b'; 8192]).expect("write legacy oversized backup");

        drain_to_rotating_log(std::io::Cursor::new(b"fresh startup\n"), &path, 1024);

        assert!(!backup.exists(), "oversized legacy backup should be removed");
        let current_len = std::fs::metadata(&path).expect("current log").len();
        assert_eq!(current_len, b"fresh startup\n".len() as u64);
    }

    #[test]
    fn a_running_server_is_restarted_only_after_missing_probes_in_a_row() {
        let missed = std::sync::atomic::AtomicU32::new(0);
        for _ in 1..MISSED_PROBES_BEFORE_RESTART {
            assert!(!record_health_probe(&missed, false));
        }
        // An answer in between starts the count again.
        assert!(!record_health_probe(&missed, true));
        for _ in 1..MISSED_PROBES_BEFORE_RESTART {
            assert!(!record_health_probe(&missed, false));
        }
        assert!(record_health_probe(&missed, false));
        // The restarted server gets a fresh count.
        assert!(!record_health_probe(&missed, false));
    }

    #[test]
    fn a_server_that_answered_core_recently_counts_as_busy_not_hung() {
        let window = RECENT_ANSWER_WINDOW;
        let now = 1_000_000_000;
        let window_ms = window.as_millis() as i64;
        assert!(answered_within(now - 1_000, now, window));
        assert!(answered_within(now - window_ms, now, window));
        assert!(!answered_within(now - window_ms - 1, now, window));
        // Never answered: only the health probe decides.
        assert!(!answered_within(0, now, window));
        // A slow probe alone must still allow for the slowest answer seen under a first sync.
        assert!(HEALTH_PROBE_TIMEOUT >= Duration::from_secs(10));
    }

    #[test]
    fn only_answers_of_the_main_server_are_recorded() {
        use std::sync::atomic::Ordering;
        LAST_MAIN_ANSWER_MS.store(0, Ordering::Release);
        let other = Url::parse(&format!("http://127.0.0.1:{}/api/graphql", main_server_port().wrapping_add(1))).unwrap();
        note_suwayomi_answer(&other);
        assert_eq!(LAST_MAIN_ANSWER_MS.load(Ordering::Acquire), 0);
        let main = Url::parse(&format!("http://127.0.0.1:{}/api/graphql", main_server_port())).unwrap();
        note_suwayomi_answer(&main);
        assert!(answered_within(LAST_MAIN_ANSWER_MS.load(Ordering::Acquire), unix_ms_now(), RECENT_ANSWER_WINDOW));
        LAST_MAIN_ANSWER_MS.store(0, Ordering::Release);
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn b1_retained_core_handle_confirms_natural_exit_and_rejects_changed_owner() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let mut child = Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", "Start-Sleep -Milliseconds 750"])
            .creation_flags(CREATE_NO_WINDOW).spawn().unwrap();
        let instance = publish_reconstructed_owner(temp.path(), child.id(), true).unwrap();
        let path = temp.path().join("server.owner.json");
        let raw = std::fs::read(&path).unwrap();
        child.wait().unwrap(); // Only this short-lived disposable child.
        let mut changed: ServerOwner = serde_json::from_slice(&raw).unwrap();
        changed.process_identity.as_mut().unwrap().creation_filetime = Some(1);
        let malformed = serde_json::to_vec(&changed).unwrap();
        std::fs::write(&path, &malformed).unwrap();
        assert!(stop_owned_instance(&instance, Duration::from_secs(5)).await.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), malformed);
        assert!(!crate::suwayomi_runtime::has_confirmed_stop(&path));
        std::fs::write(&path, &raw).unwrap();
        stop_owned_instance(&instance, Duration::from_secs(5)).await.unwrap();
        assert!(crate::suwayomi_runtime::has_confirmed_stop(&path));
        assert_eq!(std::fs::read(&path).unwrap(), raw);
    }

    #[cfg(windows)]
    #[test]
    fn owner_left_by_a_jvm_ended_without_graceful_stop_is_reconciled_only_after_exit() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let mut child = Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", "Start-Sleep -Seconds 60"])
            .creation_flags(CREATE_NO_WINDOW).spawn().unwrap();
        publish_reconstructed_owner(temp.path(), child.id(), false).unwrap();
        let path = temp.path().join("server.owner.json");
        let raw = std::fs::read(&path).unwrap();
        assert!(remove_stale_owner(temp.path()).is_err(), "a live JVM keeps its ownership");
        child.kill().unwrap(); // Only this disposable child; simulates a reboot or crash.
        child.wait().unwrap();
        remove_stale_owner(temp.path()).unwrap();
        assert!(crate::suwayomi_runtime::has_confirmed_stop(&path));
        assert_eq!(std::fs::read(&path).unwrap(), raw, "evidence is retained");
    }

    fn owner(root: &Path) -> ServerOwner {
        ServerOwner {
            profile_key: "main".to_string(),
            root_dir: root.to_string_lossy().into_owned(),
            app_pid: 1,
            java_pid: 2,
            port: 4567,
            server_url: "http://127.0.0.1:4567".to_string(),
            started_at: 1,
            run_id: None,
            spawned_by_core: false,
            process_identity: None,
        }
    }

    #[test]
    fn owner_must_match_root_and_loopback_endpoint() {
        let root = PathBuf::from(r"C:\Users\test\AppData\Roaming\epigraph-main");
        assert!(owner_matches_root_and_endpoint(&owner(&root), &root));

        let mut remote = owner(&root);
        remote.server_url = "http://192.168.1.10:4567".to_string();
        assert!(!owner_matches_root_and_endpoint(&remote, &root));

        let mut wrong_port = owner(&root);
        wrong_port.server_url = "http://127.0.0.1:9999".to_string();
        assert!(!owner_matches_root_and_endpoint(&wrong_port, &root));

        let mut with_credentials = owner(&root);
        with_credentials.server_url = "http://admin:secret@127.0.0.1:4567".to_string();
        assert!(!owner_matches_root_and_endpoint(&with_credentials, &root));

        let mut with_path = owner(&root);
        with_path.server_url = "http://127.0.0.1:4567/proxy".to_string();
        assert!(!owner_matches_root_and_endpoint(&with_path, &root));
    }

    #[test]
    fn owned_roots_stay_inside_the_isolated_data_folder() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let base = temp.path().join("RoamingAppData");
        std::fs::create_dir_all(base.join("epigraph-profile-reading")).unwrap();
        std::fs::create_dir_all(base.join("unrelated")).unwrap();
        let explicit = temp.path().join("LocalServerMain");

        let roots = owned_profile_roots_under(&base, [explicit.clone()]);

        assert_eq!(roots.len(), 4);
        for expected in [base.join("epigraph-main"), base.join("epigraph"), base.join("epigraph-profile-reading"), explicit] {
            assert!(roots.iter().any(|root| paths_identical(root, &expected)), "missing {}", expected.display());
        }
        assert!(roots.iter().all(|root| root.starts_with(temp.path())));
    }

    #[cfg(windows)]
    #[test]
    fn single_process_snapshot_reads_the_name_and_command_line_ownership_needs() {
        let mut child = Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", "Start-Sleep -Seconds 5"])
            .spawn()
            .unwrap();
        let pid = Pid::from_u32(child.id());
        let system = process_with_command_line(pid);
        let process = system.process(pid).map(|process| {
            let name = process.name().to_string_lossy().to_ascii_lowercase();
            let cmd = process.cmd().iter().map(|arg| arg.to_string_lossy().into_owned()).collect::<Vec<_>>();
            (name, cmd)
        });
        let _ = child.kill();
        let _ = child.wait();
        let (name, cmd) = process.expect("the spawned process is listed");
        assert!(name.contains("powershell"), "{name}");
        assert!(cmd.iter().any(|arg| arg == "Start-Sleep -Seconds 5"), "{cmd:?}");
        assert_eq!(system.processes().len(), 1);
    }

    #[test]
    fn root_flag_match_is_exact() {
        let expected = r"-Dsuwayomi.tachidesk.config.server.rootDir=C:\Data\epigraph-main";
        assert!(root_flag_matches(expected, expected));
        assert!(!root_flag_matches(
            r"-Dsuwayomi.tachidesk.config.server.rootDir=C:\Data\other",
            expected
        ));
    }

    #[test]
    fn headless_runtime_resolution_uses_bundle_beside_core() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let core = temp.path().join("epigraph-syncd.exe");
        let bundle = temp.path().join("binaries").join("suwayomi-bundle");
        let java = bundled_java_path(&bundle);
        let jar = bundle.join("bin").join("Suwayomi-Server.jar");
        std::fs::create_dir_all(java.parent().unwrap()).unwrap();
        std::fs::create_dir_all(jar.parent().unwrap()).unwrap();
        std::fs::write(&core, b"core").unwrap();
        std::fs::write(&java, b"java").unwrap();
        std::fs::write(&jar, b"jar").unwrap();

        let missing = temp.path().join("missing-managed-runtime.jar");
        for managed in [None, Some(missing.as_path())] {
            let resolved = resolve_headless_runtime_with_managed(&core, managed).unwrap();
            assert!(paths_identical(&resolved.java, &java));
            assert!(paths_identical(&resolved.jar, &jar));
            assert!(paths_identical(
                &resolved.working_dir,
                jar.parent().unwrap()
            ));
        }

        // An installed runtime runs on the bundled Java, from its own directory.
        let installed = temp.path().join("versions").join("v2").join("Suwayomi-Server.jar");
        std::fs::create_dir_all(installed.parent().unwrap()).unwrap();
        std::fs::write(&installed, b"installed").unwrap();
        let resolved = resolve_headless_runtime_with_managed(&core, Some(&installed)).unwrap();
        assert!(paths_identical(&resolved.java, &java));
        assert!(paths_identical(&resolved.jar, &installed));
        assert!(paths_identical(&resolved.working_dir, installed.parent().unwrap()));
    }

    #[test]
    fn unconfigured_profile_is_not_created_by_headless_supervisor() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let root = temp.path().join("never-managed");
        assert!(!managed_profile_is_configured(&root));
        assert!(!root.exists());
    }

    #[test]
    fn configured_profile_requires_managed_evidence() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let root = temp.path().join("managed");
        std::fs::create_dir_all(&root).unwrap();
        assert!(!managed_profile_is_configured(&root));
        std::fs::write(root.join("server.conf"), b"server.port = 4567\n").unwrap();
        assert!(managed_profile_is_configured(&root));
    }

    #[test]
    fn headless_configuration_preserves_unknown_preferences() {
        let patched = patch_conf_key(
            "server.port = 9999\ncustom.preference = true\n".to_string(),
            "server.port",
            "4567",
        );
        assert!(patched.contains("server.port = 4567"));
        assert!(patched.contains("custom.preference = true"));
        assert_eq!(patched.matches("server.port =").count(), 1);
    }

    #[test]
    fn headless_configuration_disables_native_kcef_runtime() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let root = temp.path();
        std::fs::write(
            root.join("server.conf"),
            b"server.port = 9999\nserver.kcefEnabled = true\ncustom.preference = true\n",
        )
        .unwrap();

        seed_headless_server_conf(root).unwrap();

        let patched = std::fs::read_to_string(root.join("server.conf")).unwrap();
        assert!(patched.contains("server.kcefEnabled = false"));
        assert_eq!(patched.matches("server.kcefEnabled =").count(), 1);
        assert!(patched.contains("custom.preference = true"));
    }

    #[test]
    fn listener_parser_requires_exact_listening_port() {
        let output = "\
  TCP    127.0.0.1:4567     0.0.0.0:0      LISTENING       1234\n\
  TCP    127.0.0.1:14567    0.0.0.0:0      LISTENING       5678\n";
        assert_eq!(parse_windows_listener_pid(output, 4567), Some(1234));
        assert_eq!(parse_windows_listener_pid(output, 9999), None);
    }

    #[cfg(windows)]
    #[test]
    fn windows_readiness_requires_the_spawned_listener_pid() {
        assert!(listener_matches_spawned_process(Some(1234), 1234));
        assert!(!listener_matches_spawned_process(Some(5678), 1234));
        assert!(!listener_matches_spawned_process(None, 1234));
    }

    #[test]
    fn spawn_lock_is_exclusive_and_released_by_owner() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let root = temp.path().join("managed");
        std::fs::create_dir_all(&root).unwrap();
        let first = acquire_spawn_lock(&root).unwrap();
        assert!(acquire_spawn_lock(&root).is_err());
        drop(first);
        assert!(acquire_spawn_lock(&root).is_ok());
    }

    #[test]
    fn spawn_lock_file_left_by_a_crashed_start_does_not_block() {
        let temp = crate::syncd::test_dir::tempdir().unwrap();
        let root = temp.path().join("managed");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("server.spawn.lock"), "pid=invalid\ntimestamp=0\n").unwrap();
        assert!(acquire_spawn_lock(&root).is_ok());
    }

    #[test]
    fn owner_identity_fields_round_trip_without_breaking_legacy_payloads() {
        let root = PathBuf::from(r"C:\Data\epigraph-main");
        let legacy = serde_json::json!({
            "profileKey": "main",
            "rootDir": root,
            "appPid": 10,
            "javaPid": 11,
            "port": 4567,
            "serverUrl": "http://127.0.0.1:4567",
            "startedAt": 12
        });
        let parsed: ServerOwner = serde_json::from_value(legacy).unwrap();
        assert!(parsed.run_id.is_none());
        assert!(parsed.process_identity.is_none());

        let serialized = serde_json::to_value(parsed).unwrap();
        assert_eq!(serialized["profileKey"], "main");
        assert_eq!(serialized["port"], 4567);
    }

    fn counting_start(
        starts: &std::sync::Arc<std::sync::atomic::AtomicUsize>,
        delay: Duration,
        result: Result<(), String>,
    ) -> impl FnOnce() -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<(), String>> + Send>>
    {
        let starts = std::sync::Arc::clone(starts);
        move || {
            starts.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Box::pin(async move {
                tokio::time::sleep(delay).await;
                result
            })
        }
    }

    #[tokio::test]
    async fn requests_arriving_together_share_one_start() {
        let flights = std::sync::Arc::new(WakeFlights::new());
        let starts = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));

        let mut waiters = Vec::new();
        for _ in 0..8 {
            let flight =
                flights.join_or_start(counting_start(&starts, Duration::from_millis(50), Ok(())));
            waiters.push(tokio::spawn(wait_for_wake(flight, Duration::from_secs(5))));
        }
        assert!(flights.in_progress());
        for waiter in waiters {
            assert_eq!(waiter.await.unwrap(), Ok(()));
        }
        assert_eq!(starts.load(std::sync::atomic::Ordering::SeqCst), 1);
        assert!(!flights.in_progress());
    }

    #[tokio::test]
    async fn a_request_that_joins_late_gets_the_answer_of_the_start_it_joined() {
        let flights = WakeFlights::new();
        let starts = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let first =
            flights.join_or_start(counting_start(&starts, Duration::from_millis(80), Ok(())));
        tokio::time::sleep(Duration::from_millis(30)).await;
        let late =
            flights.join_or_start(counting_start(&starts, Duration::from_millis(80), Ok(())));

        assert_eq!(wait_for_wake(late, Duration::from_secs(5)).await, Ok(()));
        assert_eq!(wait_for_wake(first, Duration::from_secs(5)).await, Ok(()));
        assert_eq!(starts.load(std::sync::atomic::Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_failed_start_is_reported_and_the_next_request_tries_again() {
        let flights = WakeFlights::new();
        let starts = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let failed = flights.join_or_start(counting_start(
            &starts,
            Duration::ZERO,
            Err("spawn failed".into()),
        ));
        assert_eq!(
            wait_for_wake(failed, Duration::from_secs(5)).await,
            Err("spawn failed".into())
        );
        assert!(!flights.in_progress());

        let retried = flights.join_or_start(counting_start(&starts, Duration::ZERO, Ok(())));
        assert_eq!(wait_for_wake(retried, Duration::from_secs(5)).await, Ok(()));
        assert_eq!(starts.load(std::sync::atomic::Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn a_request_that_stops_waiting_does_not_cancel_the_start() {
        let flights = WakeFlights::new();
        let starts = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let impatient =
            flights.join_or_start(counting_start(&starts, Duration::from_millis(100), Ok(())));
        assert!(wait_for_wake(impatient, Duration::from_millis(10)).await.is_err());
        assert!(flights.in_progress());

        let patient =
            flights.join_or_start(counting_start(&starts, Duration::from_millis(100), Ok(())));
        assert_eq!(wait_for_wake(patient, Duration::from_secs(5)).await, Ok(()));
        assert_eq!(starts.load(std::sync::atomic::Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_start_that_ends_without_an_answer_is_over() {
        let (sender, flight) = tokio::sync::watch::channel::<WakeResult>(None);
        assert!(flight_pending(&flight));
        drop(sender);
        assert!(!flight_pending(&flight));
        assert!(wait_for_wake(flight, Duration::from_secs(5)).await.is_err());
    }

    #[test]
    fn the_renamed_bundled_java_still_counts_as_a_suwayomi_java() {
        use std::ffi::OsStr;
        for name in ["epigraph-suwayomi.exe", "Epigraph-Suwayomi.EXE", "epigraph-suwayomi", "javaw.exe", "java"] {
            assert!(is_suwayomi_java_name(OsStr::new(name)), "{name}");
        }
        for name in ["epigraph.exe", "epigraph-syncd.exe", "epigraph-suwayomi-helper.exe", "cmd.exe"] {
            assert!(!is_suwayomi_java_name(OsStr::new(name)), "{name}");
        }
    }

    #[test]
    fn idle_counts_from_the_last_demand() {
        let idle = Duration::from_secs(15 * 60);
        let now = 2_000_000_000;
        assert!(!idle_for(now - 5 * 60 * 1000, now, idle));
        assert!(!idle_for(now, now, idle));
        assert!(idle_for(now - 15 * 60 * 1000, now, idle));
        assert!(idle_for(now - 16 * 60 * 1000, now, idle));
        // A clock that went back does not count as idle.
        assert!(!idle_for(now + 1000, now, idle));
    }
}
