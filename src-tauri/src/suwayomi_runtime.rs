use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

#[path = "process_ownership.rs"]
pub mod ownership;

// The bundled Suwayomi has no shutdown API and H2 buffers writes after a successful mutation.
// Let its normal writeback run before a planned stop, while the maintenance lease blocks clients.
pub(crate) const MAINTENANCE_WRITEBACK_GRACE: std::time::Duration = std::time::Duration::from_secs(2);

/// Suwayomi port of the built-in MAIN profile. A debug build moves it through `EPIGRAPH_LOCAL_SERVER_MAIN_PORT`
/// so it never answers on, or attaches to, an installed release's server.
pub fn main_server_port() -> u16 {
    server_port_from_env("EPIGRAPH_LOCAL_SERVER_MAIN_PORT", 4567)
}

/// Suwayomi port of the built-in TEST profile; `EPIGRAPH_LOCAL_SERVER_TEST_PORT` moves it like the MAIN one.
pub fn test_server_port() -> u16 {
    server_port_from_env("EPIGRAPH_LOCAL_SERVER_TEST_PORT", 4667)
}

fn server_port_from_env(name: &str, default: u16) -> u16 {
    std::env::var(name)
        .ok()
        .and_then(|value| value.trim().parse::<u16>().ok())
        .filter(|port| *port != 0)
        .unwrap_or(default)
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RuntimeLifecycleState {
    #[default]
    Unavailable,
    Starting,
    Ready,
    Maintenance,
    Updating,
    Recovering,
    Incompatible,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub state: RuntimeLifecycleState,
    pub profile_id: Option<String>,
    pub server_url: Option<String>,
    pub pid: Option<u32>,
    pub message: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeProcessIdentity {
    pub pid: u32,
    pub process_creation_time: Option<u64>,
    pub executable_path: Option<String>,
    pub command_line_hash: Option<String>,
    #[serde(default)]
    pub creation_filetime: Option<u64>,
}

impl RuntimeProcessIdentity {
    pub fn for_termination(&self) -> Option<ownership::Identity> {
        let created = self.creation_filetime?;
        let seconds = (created / 10_000_000).checked_sub(11_644_473_600)?;
        if self.process_creation_time != Some(seconds) { return None; }
        Some(ownership::Identity {
            pid: self.pid, created,
            executable: self.executable_path.clone()?, command_hash: self.command_line_hash.clone()?,
        })
    }
}

pub fn capture_process_identity(pid: u32) -> Option<RuntimeProcessIdentity> {
    #[cfg(windows)]
    {
        use ownership::ProcessObject;
        let process = ownership::windows::Process::open(pid, command_line_hash).ok()?;
        let identity = process.identity().ok()?;
        Some(RuntimeProcessIdentity {
            pid, process_creation_time: Some(identity.created / 10_000_000 - 11_644_473_600),
            executable_path: Some(identity.executable), command_line_hash: Some(identity.command_hash),
            creation_filetime: Some(identity.created),
        })
    }
    #[cfg(not(windows))]
    {
        let system = sysinfo::System::new_all();
        let process = system.process(sysinfo::Pid::from_u32(pid))?;
        let args = process.cmd().iter().map(|arg| arg.to_string_lossy().into_owned()).collect::<Vec<_>>();
        Some(RuntimeProcessIdentity { pid, process_creation_time: Some(process.start_time()),
            executable_path: process.exe().map(|path| path.to_string_lossy().into_owned()),
            command_line_hash: Some(command_line_hash(&args)), creation_filetime: None })
    }
}

/// CommandChild retains SharedChild's original OS child handle. Keep the borrow
/// alive through validation/wait so the PID cannot be recycled during capture.
pub fn stop_spawned_child(child: &tauri_plugin_shell::process::CommandChild) -> Result<(), String> {
    #[cfg(windows)]
    {
        use ownership::ProcessObject;
        let mut process = ownership::windows::Process::open(child.pid(), command_line_hash)?;
        process.identity()?;
        process.terminate()?;
        process.wait(5000)
    }
    #[cfg(not(windows))]
    { let _ = child; Err("Handle-bound cleanup unavailable; child preserved".into()) }
}

/// Confirm completion without granting termination authority. The original
/// CommandChild remains borrowed, so the saved PID cannot identify a new child.
pub fn retained_child_has_exited(
    child: &tauri_plugin_shell::process::CommandChild,
    recorded: &RuntimeProcessIdentity,
    captured_at_spawn: &RuntimeProcessIdentity,
) -> Result<bool, String> {
    if recorded != captured_at_spawn || recorded.pid != child.pid() {
        return Err("Retained completion evidence is inconsistent".into());
    }
    #[cfg(windows)]
    {
        use ownership::ProcessObject;
        let expected = recorded.for_termination().ok_or("Incomplete retained identity")?;
        let process = ownership::windows::Process::open(child.pid(), command_line_hash)?;
        if process.creation_time()? != expected.created { return Err("Retained creation identity changed".into()); }
        Ok(process.wait(0).is_ok())
    }
    #[cfg(not(windows))]
    { Err("Handle-bound completion unavailable".into()) }
}

/// The retained std Child prevents PID recycling while this borrow is alive.
pub fn stop_std_child(child: &std::process::Child) -> Result<(), String> {
    #[cfg(windows)]
    {
        use ownership::ProcessObject;
        let mut process = ownership::windows::Process::open(child.id(), command_line_hash)?;
        process.identity()?;
        process.terminate()?;
        process.wait(5000)
    }
    #[cfg(not(windows))]
    { let _ = child; Err("Handle-bound child cleanup unavailable; process preserved".into()) }
}

/// A durable receipt is written only AFTER waiting for the validated process.
/// The original owner remains intact; a later spawn can replace it only when
/// these exact bytes have a matching confirmation receipt.
pub fn record_confirmed_stop(path: &Path, raw: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let digest = format!("{:x}", Sha256::digest(raw));
    let receipt = path.with_file_name(format!("server.owner.{digest}.stopped"));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&receipt) {
        Ok(mut file) => { file.write_all(raw).and_then(|_| file.sync_all()).map_err(|_| "Could not persist stop confirmation".to_string()) }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            if std::fs::read(receipt).ok().as_deref() == Some(raw) { Ok(()) }
            else { Err("Incomplete stop receipt; ownership preserved".into()) }
        }
        Err(_) => Err("Could not persist stop confirmation; ownership preserved".into()),
    }
}

/// Stop receipts confirm only the exact owner bytes they were written for. Once a new owner is
/// published, earlier receipts can never match again; this removes them so one is not left behind
/// for every start of the server.
pub fn prune_stop_receipts(owner_path: &Path) {
    let (Ok(raw), Some(root)) = (std::fs::read(owner_path), owner_path.parent()) else {
        return;
    };
    let current = format!("server.owner.{:x}.stopped", Sha256::digest(&raw));
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name != current && name.starts_with("server.owner.") && name.ends_with(".stopped") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

pub fn has_confirmed_stop(path: &Path) -> bool {
    let Ok(raw) = std::fs::read(path) else { return false; };
    let digest = format!("{:x}", Sha256::digest(&raw));
    std::fs::read(path.with_file_name(format!("server.owner.{digest}.stopped"))).ok().as_deref() == Some(raw.as_slice())
}

/// A process that ends without a graceful stop (reboot, logoff, crash) leaves its ownership
/// record without a receipt, which would otherwise block every later start. When the recorded
/// process is proven gone (no such PID, already exited, the PID now has a different birth, or no
/// Suwayomi runs for the root while the PID belongs to something else), the receipt is recorded
/// for exactly `raw`, the bytes the caller validated. Live or changed records are preserved and
/// `false` is returned.
pub fn confirm_exited_owner(
    path: &Path,
    raw: &[u8],
    pid: u32,
    identity: Option<&RuntimeProcessIdentity>,
) -> bool {
    if has_confirmed_stop(path) {
        return std::fs::read(path).ok().as_deref() == Some(raw);
    }
    let gone = recorded_process_has_exited(pid, identity)
        || path.parent().is_some_and(|root| !suwayomi_may_run_for_root(root, Some((pid, identity))));
    if !gone || std::fs::read(path).ok().as_deref() != Some(raw) {
        return false;
    }
    record_confirmed_stop(path, raw).is_ok()
}

/// An ownership record that cannot be parsed (torn write, disk error) names no process to check,
/// so it is reconciled only when no Suwayomi runs for its root at all.
pub fn confirm_abandoned_owner(path: &Path) -> bool {
    if has_confirmed_stop(path) {
        return true;
    }
    let (Ok(raw), Some(root)) = (std::fs::read(path), path.parent()) else {
        return false;
    };
    !suwayomi_may_run_for_root(root, None)
        && std::fs::read(path).ok().as_deref() == Some(raw.as_slice())
        && record_confirmed_stop(path, &raw).is_ok()
}

/// Every process by PID, name and birth, with the command line of the Java ones only. Ownership
/// checks need no more than that, and `System::new_all()` also reads the memory, disk use, user,
/// environment and executable of every process, which took about 200 ms each time.
pub(crate) fn java_process_snapshot() -> sysinfo::System {
    let mut system = sysinfo::System::new();
    system.refresh_processes_specifics(
        sysinfo::ProcessesToUpdate::All,
        true,
        sysinfo::ProcessRefreshKind::new(),
    );
    let java = system
        .processes()
        .values()
        .filter(|process| crate::syncd::suwayomi_process::is_suwayomi_java_name(process.name()))
        .map(|process| process.pid())
        .collect::<Vec<_>>();
    refresh_command_lines(&mut system, &java);
    system
}

/// One process with its command line, which `System::new()` leaves unread on Windows.
pub(crate) fn process_with_command_line(pid: sysinfo::Pid) -> sysinfo::System {
    let mut system = sysinfo::System::new();
    refresh_command_lines(&mut system, &[pid]);
    system
}

fn refresh_command_lines(system: &mut sysinfo::System, pids: &[sysinfo::Pid]) {
    system.refresh_processes_specifics(
        sysinfo::ProcessesToUpdate::Some(pids),
        true,
        sysinfo::ProcessRefreshKind::new().with_cmd(sysinfo::UpdateKind::Always),
    );
}

const ROOT_DIR_FLAG: &str = "-Dsuwayomi.tachidesk.config.server.rootDir=";

/// How long a Suwayomi may go without answering after it starts before it counts as hung.
pub const UNRESPONSIVE_SERVER_GRACE: std::time::Duration = std::time::Duration::from_secs(360);

/// Ends a Suwayomi that stopped answering, which would otherwise keep its profile offline until a
/// reboot. Only a Java started for exactly `root` (it carries the root flag) and older than `min_age`
/// is ended: the handle opened first pins the process, so the PID cannot be reused while its command
/// line and birth are checked. Returns `false`, leaving it running, while it is younger than `min_age`.
pub fn stop_unresponsive_server(root: &Path, pid: u32, min_age: std::time::Duration) -> Result<bool, String> {
    #[cfg(windows)]
    {
        use ownership::ProcessObject;
        let mut process = ownership::windows::Process::open(pid, command_line_hash)?;
        let born = (process.identity()?.created / 10_000_000)
            .checked_sub(11_644_473_600)
            .ok_or("Invalid process birth; process preserved")?;
        let system = process_with_command_line(sysinfo::Pid::from_u32(pid));
        let listed = system.process(sysinfo::Pid::from_u32(pid)).ok_or("Process is no longer listed; preserved")?;
        let expected = comparable_root(&root.to_string_lossy());
        if listed.start_time().abs_diff(born) > 1
            || !crate::syncd::suwayomi_process::is_suwayomi_java_name(listed.name())
            || !listed.cmd().iter().any(|arg| arg_points_at_root(&arg.to_string_lossy(), &expected))
        {
            return Err("Process is not the Suwayomi of this profile; preserved".into());
        }
        if unix_now_secs().saturating_sub(born) < min_age.as_secs() {
            return Ok(false);
        }
        process.terminate()?;
        process.wait(5000)?;
        Ok(true)
    }
    #[cfg(not(windows))]
    {
        let _ = (root, pid, min_age);
        Err("Unresponsive server cleanup unavailable; process preserved".into())
    }
}

/// Every Epigraph start passes `ROOT_DIR_FLAG` with the root to its Java, so a Suwayomi for `root`
/// shows up as a Java process carrying that flag. A Java whose command line cannot be read, and the
/// recorded process while it still has its recorded birth, count as possibly that server.
fn suwayomi_may_run_for_root(root: &Path, recorded: Option<(u32, Option<&RuntimeProcessIdentity>)>) -> bool {
    let expected = comparable_root(&root.to_string_lossy());
    let system = java_process_snapshot();
    let java_for_root = system.processes().values().any(|process| {
        crate::syncd::suwayomi_process::is_suwayomi_java_name(process.name())
            && (process.cmd().is_empty()
                || process.cmd().iter().any(|arg| arg_points_at_root(&arg.to_string_lossy(), &expected)))
    });
    java_for_root
        || recorded.is_some_and(|(pid, identity)| {
            let recorded_birth = identity.and_then(|identity| identity.process_creation_time);
            system.process(sysinfo::Pid::from_u32(pid)).is_some()
                && recorded_birth.is_some()
                && capture_process_identity(pid).and_then(|now| now.process_creation_time) == recorded_birth
        })
}

fn arg_points_at_root(arg: &str, expected_root: &str) -> bool {
    let arg = arg.trim().trim_matches('"');
    arg.get(..ROOT_DIR_FLAG.len()).is_some_and(|flag| flag.eq_ignore_ascii_case(ROOT_DIR_FLAG))
        && comparable_root(&arg[ROOT_DIR_FLAG.len()..]) == expected_root
}

fn comparable_root(path: &str) -> String {
    let path = path.trim().trim_matches('"');
    #[cfg(windows)]
    {
        path.trim_start_matches(r"\\?\").replace('/', "\\").trim_end_matches('\\').to_lowercase()
    }
    #[cfg(not(windows))]
    {
        path.trim_end_matches('/').to_string()
    }
}

fn recorded_process_has_exited(pid: u32, identity: Option<&RuntimeProcessIdentity>) -> bool {
    if identity.is_some_and(|identity| identity.pid != pid) {
        return false;
    }
    #[cfg(windows)]
    {
        match ownership::windows::recorded_process_exited(
            pid,
            identity.and_then(|identity| identity.creation_filetime),
        ) {
            Some(exited) => exited,
            // The OS cannot verify the PID (after a restart it is often reused by a protected
            // system process, or the record has no birth to compare). No process survives a
            // restart, so a record born before the current boot is gone.
            None => identity
                .and_then(recorded_birth_unix_secs)
                .zip(ownership::windows::boot_time_unix_secs())
                .is_some_and(|(born, boot)| born_before_boot(born, boot)),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (pid, identity);
        false
    }
}

/// Exclusive right to start the Suwayomi of one root (`server.spawn.lock`). It is an OS file lock, so a start that
/// crashes, is killed or loses power gives it up with its process instead of blocking every later start and
/// update. The file stays when the lease ends: deleting it would let a waiting start lock the old file while
/// another creates a new one, and an unlocked leftover file blocks nothing.
pub struct SpawnLease {
    file: std::fs::File,
}

impl SpawnLease {
    /// `None` while another live start holds the lease.
    pub fn try_acquire(path: &Path, root: &Path) -> std::io::Result<Option<Self>> {
        use fs2::FileExt;
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)?;
        if let Err(error) = file.try_lock_exclusive() {
            if error.raw_os_error() == fs2::lock_contended_error().raw_os_error() {
                return Ok(None);
            }
            return Err(error);
        }
        // Who holds it, for whoever inspects the folder.
        file.set_len(0)?;
        writeln!(file, "pid={}", std::process::id())?;
        writeln!(file, "rootDir={}", root.to_string_lossy())?;
        writeln!(file, "timestamp={}", unix_now_secs())?;
        file.sync_all()?;
        Ok(Some(Self { file }))
    }
}

impl Drop for SpawnLease {
    fn drop(&mut self) {
        let _ = fs2::FileExt::unlock(&self.file);
    }
}

/// Whether a live start holds the lease at `path`. An unreadable lock counts as held.
pub fn spawn_lease_is_held(path: &Path) -> bool {
    use fs2::FileExt;
    let file = match std::fs::OpenOptions::new().read(true).open(path) {
        Ok(file) => file,
        Err(error) => return error.kind() != std::io::ErrorKind::NotFound,
    };
    if file.try_lock_exclusive().is_err() {
        return true;
    }
    let _ = file.unlock();
    false
}

fn unix_now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or_default()
}

/// Slack for wall-clock adjustments between the record and the uptime-based boot time.
const BOOT_PROOF_MARGIN_SECS: u64 = 300;

#[cfg_attr(not(windows), allow(dead_code))]
fn born_before_boot(born: u64, boot: u64) -> bool {
    born.saturating_add(BOOT_PROOF_MARGIN_SECS) < boot
}

#[cfg_attr(not(windows), allow(dead_code))]
fn recorded_birth_unix_secs(identity: &RuntimeProcessIdentity) -> Option<u64> {
    identity
        .creation_filetime
        .and_then(|created| (created / 10_000_000).checked_sub(11_644_473_600))
        .or(identity.process_creation_time)
}

pub fn command_line_hash(args: &[String]) -> String {
    let mut hasher = Sha256::new();
    for arg in args {
        hasher.update(arg.as_bytes());
        hasher.update([0]);
    }
    format!("{:x}", hasher.finalize())
}

/// JVM temp directory owned by one managed Suwayomi profile. Suwayomi keeps its thumbnail
/// and page caches under `java.io.tmpdir/Tachidesk`; with the shared system temp every
/// instance writes `thumbnails/{mangaId}` into the same folder and ids collide.
pub fn managed_java_temp_dir(data_dir: &Path) -> PathBuf {
    let mut key = data_dir.to_string_lossy().replace('/', "\\");
    while key.ends_with('\\') {
        key.pop();
    }
    if cfg!(windows) {
        key = key.to_lowercase();
    }
    let digest = Sha256::digest(key.as_bytes());
    let suffix: String = digest.iter().take(8).map(|byte| format!("{byte:02x}")).collect();
    std::env::temp_dir().join("epigraph-suwayomi").join(suffix)
}

/// `-Djava.io.tmpdir` flag for a managed Suwayomi spawn, creating the folder first.
pub fn managed_java_temp_dir_flag(data_dir: &Path) -> String {
    let temp_dir = managed_java_temp_dir(data_dir);
    let _ = std::fs::create_dir_all(&temp_dir);
    drop_java_caches_from_other_databases(data_dir, &temp_dir);
    drop_leftovers_from_earlier_launches(&temp_dir, std::time::SystemTime::now());
    if let Some(parent) = temp_dir.parent() {
        drop_abandoned_profile_temp_dirs(parent, &temp_dir, std::time::SystemTime::now());
    }
    format!("-Djava.io.tmpdir={}", temp_dir.display())
}

const CACHE_GENERATION_FILE: &str = "epigraph-cache-generation";

/// Each Suwayomi start creates a fresh `tachidesk_network_cache<random>` folder and extracts
/// a fresh `zstd-kmp<random>.tmp` library into its temp dir and never removes them, so they
/// pile up by one per launch. Only one Suwayomi runs per data folder and this runs right
/// before it starts, so anything older than a minute belongs to an earlier, finished launch.
fn drop_leftovers_from_earlier_launches(temp_dir: &Path, now: std::time::SystemTime) {
    let Ok(entries) = std::fs::read_dir(temp_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let per_launch = name.starts_with("tachidesk_network_cache")
            || (name.starts_with("zstd-kmp") && name.ends_with(".tmp"));
        if !per_launch || modified_within(&entry.path(), now, 60) {
            continue;
        }
        let path = entry.path();
        // A file still in use (a loaded library on Windows) fails here and is retried next start.
        let _ = if path.is_dir() {
            std::fs::remove_dir_all(&path)
        } else {
            std::fs::remove_file(&path)
        };
    }
}

/// Temp dirs of data folders that have not started Suwayomi for 30 days only hold caches
/// (covers, pages, the leftovers above); a profile that comes back rebuilds them.
fn drop_abandoned_profile_temp_dirs(parent: &Path, current: &Path, now: std::time::SystemTime) {
    let Ok(entries) = std::fs::read_dir(parent) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path == current || !path.is_dir() || used_within(&path, now, 30 * 24 * 60 * 60, 3) {
            continue;
        }
        let _ = std::fs::remove_dir_all(&path);
    }
}

/// A folder's own time changes only when entries are added or removed right inside it, so a
/// profile that has run for weeks without a restart can look idle while it still writes covers.
/// Any entry a few levels down that changed recently keeps the whole profile.
fn used_within(path: &Path, now: std::time::SystemTime, seconds: u64, depth: u8) -> bool {
    if modified_within(path, now, seconds) {
        return true;
    }
    if depth == 0 {
        return false;
    }
    let Ok(entries) = std::fs::read_dir(path) else {
        return false;
    };
    entries
        .flatten()
        .any(|entry| used_within(&entry.path(), now, seconds, depth - 1))
}

fn modified_within(path: &Path, now: std::time::SystemTime, seconds: u64) -> bool {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .map(|modified| {
            now.duration_since(modified)
                .map(|age| age.as_secs() < seconds)
                .unwrap_or(true)
        })
        .unwrap_or(true)
}

/// Suwayomi names its cached covers and pages after manga ids, so the temp caches only fit
/// the database that filled them. A recreated database hands the same ids to other works and
/// would show their old covers. The data folder carries a generation that changes whenever its
/// database is created anew; caches recorded under another generation are dropped.
fn drop_java_caches_from_other_databases(data_dir: &Path, temp_dir: &Path) {
    let generation_path = data_dir.join(CACHE_GENERATION_FILE);
    let recorded = std::fs::read_to_string(&generation_path)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let generation = match recorded {
        Some(generation) if data_dir.join("database.mv.db").exists() => generation,
        _ => {
            let generation = uuid::Uuid::new_v4().to_string();
            if std::fs::create_dir_all(data_dir).is_err()
                || std::fs::write(&generation_path, &generation).is_err()
            {
                return;
            }
            generation
        }
    };

    let cache_marker = temp_dir.join(CACHE_GENERATION_FILE);
    let cached = std::fs::read_to_string(&cache_marker).ok();
    if cached.as_deref().map(str::trim) == Some(generation.as_str()) {
        return;
    }
    let caches = temp_dir.join("Tachidesk");
    for name in ["thumbnails", "manga-cache"] {
        let _ = std::fs::remove_dir_all(caches.join(name));
    }
    let _ = std::fs::write(&cache_marker, &generation);
}

pub fn sanitize_log_line(line: &str, private_paths: &[&Path]) -> String {
    let mut sanitized = line.replace(['\r', '\n'], " ");
    for path in private_paths {
        let path = path.to_string_lossy();
        if !path.is_empty() {
            sanitized = sanitized.replace(path.as_ref(), "<private-path>");
        }
    }

    for key in [
        "authorization",
        "cookie",
        "token",
        "password",
        "apiKey",
        "api-key",
    ] {
        let key_lower = key.to_ascii_lowercase();
        let mut search_from = 0;
        while let Some(relative) = sanitized[search_from..]
            .to_ascii_lowercase()
            .find(&key_lower)
        {
            let start = search_from + relative;
            let Some(equal) = sanitized[start..].find('=') else {
                break;
            };
            let value_start = start + equal + 1;
            let value_end = sanitized[value_start..]
                .find(|character: char| {
                    character.is_whitespace() || character == ',' || character == ';'
                })
                .map(|end| value_start + end)
                .unwrap_or(sanitized.len());
            sanitized.replace_range(value_start..value_end, "<redacted>");
            search_from = value_start + "<redacted>".len();
        }
    }
    sanitized
}

/// Every start adds a full copy of the database, so only the newest automatic copies are kept.
const LOCAL_SERVER_PREFLIGHT_BACKUPS_KEPT: usize = 10;

pub fn backup_local_server_files(data_dir: &Path) -> std::io::Result<Option<PathBuf>> {
    let candidates = ["server.conf", "database.mv.db", "database.trace.db"];
    let existing: Vec<PathBuf> = candidates
        .iter()
        .map(|name| data_dir.join(name))
        .filter(|path| path.exists())
        .collect();

    if existing.is_empty() {
        return Ok(None);
    }

    let backups_root = data_dir.join("epigraph-backups");
    let backup_dir = backups_root.join(format!(
        "preflight-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs()
    ));
    std::fs::create_dir_all(&backup_dir)?;
    for source in existing {
        if let Some(name) = source.file_name() {
            // An incomplete copy must not count as a backup, or rotation would drop a good one for it.
            if let Err(error) = std::fs::copy(&source, backup_dir.join(name)) {
                let _ = std::fs::remove_dir_all(&backup_dir);
                return Err(error);
            }
        }
    }
    prune_local_server_preflight_backups(&backups_root, LOCAL_SERVER_PREFLIGHT_BACKUPS_KEPT);

    Ok(Some(backup_dir))
}

fn prune_local_server_preflight_backups(backups_root: &Path, keep: usize) {
    let Ok(entries) = std::fs::read_dir(backups_root) else {
        return;
    };
    let mut preflights: Vec<(u64, PathBuf)> = entries
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let stamp = entry
                .file_name()
                .to_str()?
                .strip_prefix("preflight-")?
                .parse::<u64>()
                .ok()?;
            Some((stamp, entry.path()))
        })
        .collect();
    preflights.sort_unstable_by(|left, right| right.0.cmp(&left.0));
    for (_, path) in preflights.into_iter().skip(keep) {
        let _ = std::fs::remove_dir_all(path);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn managed_java_temp_dir_is_stable_and_distinct_per_profile_root() {
        let main = super::managed_java_temp_dir(std::path::Path::new(r"C:\Data\epigraph-main"));
        assert_eq!(
            main,
            super::managed_java_temp_dir(std::path::Path::new(r"C:\Data\epigraph-main\"))
        );
        assert_ne!(
            main,
            super::managed_java_temp_dir(std::path::Path::new(r"C:\Other\epigraph-main"))
        );
        assert!(main.starts_with(std::env::temp_dir().join("epigraph-suwayomi")));
    }

    use super::*;

    #[test]
    fn a_start_drops_leftovers_of_earlier_launches_and_abandoned_profiles() {
        let parent = tempfile::tempdir().unwrap();
        let current = parent.path().join("current");
        let thumbnails = current.join("Tachidesk").join("thumbnails");
        std::fs::create_dir_all(&thumbnails).unwrap();
        std::fs::write(thumbnails.join("126.webp"), b"cover").unwrap();
        let network = current.join("tachidesk_network_cache123");
        std::fs::create_dir_all(&network).unwrap();
        std::fs::write(network.join("journal"), b"j").unwrap();
        std::fs::write(current.join("zstd-kmp456.tmp"), b"dll").unwrap();
        std::fs::write(current.join(CACHE_GENERATION_FILE), b"g").unwrap();
        let other = parent.path().join("other");
        std::fs::create_dir_all(other.join("Tachidesk")).unwrap();

        // A minute after the files appeared they are an earlier launch's leftovers; the
        // other profile is still in use.
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(120);
        drop_leftovers_from_earlier_launches(&current, later);
        drop_abandoned_profile_temp_dirs(parent.path(), &current, later);
        assert!(!network.exists());
        assert!(!current.join("zstd-kmp456.tmp").exists());
        assert!(thumbnails.join("126.webp").exists(), "covers are kept across launches");
        assert!(current.join(CACHE_GENERATION_FILE).exists());
        assert!(other.exists());

        // Thirty-one days on, the other profile is abandoned; the current one is never dropped.
        let month = std::time::SystemTime::now() + std::time::Duration::from_secs(31 * 24 * 60 * 60);
        drop_abandoned_profile_temp_dirs(parent.path(), &current, month);
        assert!(!other.exists());
        assert!(current.exists());
    }

    #[test]
    fn a_profile_still_writing_covers_is_not_abandoned() {
        let parent = tempfile::tempdir().unwrap();
        let current = parent.path().join("current");
        std::fs::create_dir_all(&current).unwrap();
        let thumbnails = parent.path().join("running").join("Tachidesk").join("thumbnails");
        std::fs::create_dir_all(&thumbnails).unwrap();
        let cover = thumbnails.join("7.webp");
        std::fs::write(&cover, b"cover").unwrap();

        // Thirty-one days on, the profile folder itself looks idle but a cover changed yesterday.
        let month = std::time::SystemTime::now() + std::time::Duration::from_secs(31 * 24 * 60 * 60);
        let yesterday = month - std::time::Duration::from_secs(24 * 60 * 60);
        std::fs::File::options()
            .write(true)
            .open(&cover)
            .unwrap()
            .set_modified(yesterday)
            .unwrap();
        drop_abandoned_profile_temp_dirs(parent.path(), &current, month);
        assert!(cover.exists());
    }

    #[test]
    fn leftovers_of_a_launch_that_just_started_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let network = dir.path().join("tachidesk_network_cache789");
        std::fs::create_dir_all(&network).unwrap();
        drop_leftovers_from_earlier_launches(dir.path(), std::time::SystemTime::now());
        assert!(network.exists());
    }

    #[test]
    fn java_caches_survive_restarts_but_not_a_recreated_database() {
        let data = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let thumbnails = cache.path().join("Tachidesk").join("thumbnails");
        let put_cover = || {
            std::fs::create_dir_all(&thumbnails).unwrap();
            std::fs::write(thumbnails.join("126.webp"), b"cover").unwrap();
        };

        // First start of a fresh profile: nothing cached yet belongs to it.
        put_cover();
        drop_java_caches_from_other_databases(data.path(), cache.path());
        assert!(!thumbnails.join("126.webp").exists());

        // The server creates its database; later starts keep the cache.
        std::fs::write(data.path().join("database.mv.db"), b"h2").unwrap();
        put_cover();
        drop_java_caches_from_other_databases(data.path(), cache.path());
        drop_java_caches_from_other_databases(data.path(), cache.path());
        assert!(thumbnails.join("126.webp").exists());

        // The database is gone and will be recreated with reused ids.
        std::fs::remove_file(data.path().join("database.mv.db")).unwrap();
        drop_java_caches_from_other_databases(data.path(), cache.path());
        assert!(!thumbnails.join("126.webp").exists());
    }

    #[test]
    fn preflight_backup_copies_the_database_and_keeps_only_the_newest_copies() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(temp.path().join("server.conf"), b"server.port = 4567\n").unwrap();
        std::fs::write(temp.path().join("database.mv.db"), b"h2").unwrap();
        let backups_root = temp.path().join("epigraph-backups");
        for stamp in 1..=LOCAL_SERVER_PREFLIGHT_BACKUPS_KEPT as u64 + 2 {
            std::fs::create_dir_all(backups_root.join(format!("preflight-{stamp}"))).unwrap();
        }
        std::fs::create_dir_all(backups_root.join("manual")).unwrap();

        let backup_dir = backup_local_server_files(temp.path()).unwrap().unwrap();

        assert_eq!(
            std::fs::read(backup_dir.join("database.mv.db")).unwrap(),
            b"h2"
        );
        let mut remaining: Vec<String> = std::fs::read_dir(&backups_root)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        remaining.sort();
        assert_eq!(remaining.len(), LOCAL_SERVER_PREFLIGHT_BACKUPS_KEPT + 1);
        assert!(remaining.contains(&"manual".to_string()));
        let created = backup_dir
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert!(remaining.contains(&created));
        assert!(!remaining.contains(&"preflight-1".to_string()));
        assert!(!remaining.contains(&"preflight-3".to_string()));
        assert!(remaining.contains(&"preflight-4".to_string()));
    }

    #[test]
    fn failed_preflight_backup_leaves_existing_copies_in_place() {
        let temp = tempfile::tempdir().unwrap();
        // A directory named like the database makes the copy fail.
        std::fs::create_dir_all(temp.path().join("database.mv.db")).unwrap();
        let backups_root = temp.path().join("epigraph-backups");
        for stamp in 1..=LOCAL_SERVER_PREFLIGHT_BACKUPS_KEPT as u64 + 2 {
            std::fs::create_dir_all(backups_root.join(format!("preflight-{stamp}"))).unwrap();
        }

        assert!(backup_local_server_files(temp.path()).is_err());

        assert_eq!(
            std::fs::read_dir(&backups_root).unwrap().count(),
            LOCAL_SERVER_PREFLIGHT_BACKUPS_KEPT + 2
        );
    }

    #[test]
    fn b1_stop_receipts_never_delete_or_confirm_replacement_evidence() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.owner.json");
        let original = b"original owner evidence";
        std::fs::write(&path, original).unwrap();
        assert!(!has_confirmed_stop(&path));
        record_confirmed_stop(&path, original).unwrap();
        assert!(has_confirmed_stop(&path));
        assert_eq!(std::fs::read(&path).unwrap(), original);
        std::fs::write(&path, b"replacement owner").unwrap();
        assert!(!has_confirmed_stop(&path));
        record_confirmed_stop(&path, original).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"replacement owner");
        assert!(!has_confirmed_stop(&path));
    }

    /// The owner checks scan every process for a Java, and one whose command line cannot be read
    /// yet counts as running for any root. The test that starts stand-in Javas would otherwise
    /// make the checks that expect none fail whenever they run at the same time.
    fn java_processes() -> std::sync::MutexGuard<'static, ()> {
        static JAVA_PROCESSES: std::sync::Mutex<()> = std::sync::Mutex::new(());
        JAVA_PROCESSES.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    #[test]
    fn receipts_of_earlier_owners_are_pruned() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.owner.json");
        for run in [&b"first run"[..], b"second run"] {
            std::fs::write(&path, run).unwrap();
            record_confirmed_stop(&path, run).unwrap();
        }
        std::fs::write(dir.path().join("server.conf"), b"conf").unwrap();
        prune_stop_receipts(&path);
        // The current owner keeps its receipt; the earlier one, and nothing else, goes.
        assert!(has_confirmed_stop(&path));
        let names = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        assert_eq!(names.len(), 3);
        assert!(names.contains(&"server.conf".to_string()));

        std::fs::write(&path, b"third run").unwrap();
        prune_stop_receipts(&path);
        assert!(!has_confirmed_stop(&path));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn b1_partial_receipts_and_inconsistent_creation_fail_closed() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.owner.json");
        let raw = b"diagnostic evidence";
        std::fs::write(&path, raw).unwrap();
        let digest = format!("{:x}", Sha256::digest(raw));
        std::fs::write(dir.path().join(format!("server.owner.{digest}.stopped")), b"partial").unwrap();
        assert!(record_confirmed_stop(&path, raw).is_err());
        assert!(!has_confirmed_stop(&path));
        assert_eq!(std::fs::read(&path).unwrap(), raw);
        let mut identity = RuntimeProcessIdentity { pid: 42, creation_filetime: Some(133700000001234567),
            process_creation_time: Some(1725526400), executable_path: Some("java.exe".into()),
            command_line_hash: Some("a".repeat(64)) };
        assert!(identity.for_termination().is_some());
        identity.process_creation_time = Some(1);
        assert!(identity.for_termination().is_none());
        identity.creation_filetime = None;
        assert!(identity.for_termination().is_none());
    }

    #[cfg(windows)]
    #[test]
    fn exited_owner_records_are_confirmed_while_live_or_changed_records_are_preserved() {
        let _java = java_processes();
        use std::os::windows::process::CommandExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.owner.json");

        let live = capture_process_identity(std::process::id()).unwrap();
        let live_raw = b"live owner evidence";
        std::fs::write(&path, live_raw).unwrap();
        assert!(!confirm_exited_owner(
            &path,
            live_raw,
            live.pid,
            Some(&live)
        ));
        assert!(!has_confirmed_stop(&path));

        let mut child = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", "Start-Sleep -Seconds 60"])
            .creation_flags(0x08000000)
            .spawn()
            .unwrap();
        let exited = capture_process_identity(child.id());
        child.kill().unwrap();
        child.wait().unwrap();
        let exited = exited.expect("child identity captured while running");
        let exited_raw = b"owner left by a crashed or rebooted process";
        std::fs::write(&path, exited_raw).unwrap();
        assert!(!confirm_exited_owner(
            &path,
            b"bytes the caller never validated",
            exited.pid,
            Some(&exited)
        ));
        assert!(!has_confirmed_stop(&path));
        assert!(confirm_exited_owner(
            &path,
            exited_raw,
            exited.pid,
            Some(&exited)
        ));
        assert!(has_confirmed_stop(&path));
        assert_eq!(
            std::fs::read(&path).unwrap(),
            exited_raw,
            "evidence is retained, never deleted"
        );
        assert!(
            confirm_exited_owner(&path, exited_raw, exited.pid, Some(&exited)),
            "idempotent"
        );
    }

    #[test]
    fn owner_whose_pid_now_belongs_to_another_program_is_reconciled() {
        let _java = java_processes();
        // A legacy record has no birth, and after a restart its PID is often reused. This test
        // process stands in for the unrelated program: alive, not Java, not started for the root.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.owner.json");
        let raw = b"legacy owner without identity";
        std::fs::write(&path, raw).unwrap();
        assert!(confirm_exited_owner(&path, raw, std::process::id(), None));
        assert!(has_confirmed_stop(&path));
        assert_eq!(std::fs::read(&path).unwrap(), raw, "evidence is retained");
    }

    #[test]
    fn unreadable_owner_is_reconciled_when_no_server_runs_for_its_root() {
        let _java = java_processes();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.owner.json");
        let torn = b"{\"profile_key\":\"main\",\"java_p";
        std::fs::write(&path, torn).unwrap();
        assert!(confirm_abandoned_owner(&path));
        assert!(has_confirmed_stop(&path));
        assert_eq!(std::fs::read(&path).unwrap(), torn, "evidence is retained");
        assert!(!confirm_abandoned_owner(&dir.path().join("missing.json")));
    }

    #[cfg(windows)]
    #[test]
    fn a_server_under_epigraphs_own_name_counts_only_for_its_root() {
        use std::os::windows::process::CommandExt;
        let _java = java_processes();
        let dir = tempfile::tempdir().unwrap();
        let launcher = dir
            .path()
            .join(format!("{}.exe", crate::syncd::suwayomi_process::SUWAYOMI_LAUNCHER_STEM));
        std::fs::copy(std::path::Path::new(&std::env::var("ComSpec").unwrap()), &launcher).unwrap();
        let root = dir.path().join("served");
        let mut server = std::process::Command::new(&launcher)
            .args(["/d", "/c", "ping", "-n", "30", "127.0.0.1", ">nul", "&", "rem"])
            .arg(format!("{ROOT_DIR_FLAG}{}", root.display()))
            .creation_flags(0x08000000)
            .spawn()
            .unwrap();
        // A process this young may not show its command line yet.
        let listed = (0..50).any(|_| {
            std::thread::sleep(std::time::Duration::from_millis(100));
            java_process_snapshot()
                .process(sysinfo::Pid::from_u32(server.id()))
                .is_some_and(|process| !process.cmd().is_empty())
        });
        let served = suwayomi_may_run_for_root(&root, None);
        let elsewhere = suwayomi_may_run_for_root(&dir.path().join("other"), None);
        let _ = server.kill();
        let _ = server.wait();
        assert!(listed, "its command line is read");
        assert!(served);
        assert!(!elsewhere);
    }

    #[cfg(windows)]
    #[test]
    fn only_an_old_enough_java_started_for_the_root_is_ended() {
        let _java = java_processes();
        use std::os::windows::process::CommandExt;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("profile");
        std::fs::create_dir_all(&root).unwrap();
        // A copy of cmd.exe named java.exe stands in for a hung Suwayomi: a Java carrying the root flag.
        let java = dir.path().join("java.exe");
        std::fs::copy(std::path::Path::new(&std::env::var("ComSpec").unwrap()), &java).unwrap();
        let flag = format!("{ROOT_DIR_FLAG}{}", root.display());
        let spawn = |flag: &str| {
            std::process::Command::new(&java)
                .args(["/d", "/c", "ping", "-n", "30", "127.0.0.1", ">nul", "&", "rem", flag])
                .creation_flags(0x08000000)
                .spawn()
                .unwrap()
        };
        let mut other = spawn(&format!("{ROOT_DIR_FLAG}{}", dir.path().join("other").display()));
        let mut hung = spawn(&flag);
        std::thread::sleep(std::time::Duration::from_millis(500));

        assert!(stop_unresponsive_server(&root, other.id(), std::time::Duration::ZERO).is_err(), "another profile");
        assert!(other.try_wait().unwrap().is_none());
        assert!(!stop_unresponsive_server(&root, hung.id(), std::time::Duration::from_secs(3600)).unwrap(), "still starting");
        assert!(hung.try_wait().unwrap().is_none());
        assert!(stop_unresponsive_server(&root, hung.id(), std::time::Duration::ZERO).unwrap());
        assert!(hung.wait().unwrap().code().is_some());

        let _ = other.kill();
        let _ = other.wait();
    }

    #[test]
    fn root_flag_matches_the_same_root_however_it_is_spelled() {
        let root = comparable_root(r"C:\Users\Ana\AppData\Roaming\epigraph-main");
        assert!(arg_points_at_root(r"-Dsuwayomi.tachidesk.config.server.rootDir=C:\Users\Ana\AppData\Roaming\epigraph-main", &root));
        #[cfg(windows)]
        {
            assert!(arg_points_at_root(r#""-Dsuwayomi.tachidesk.config.server.rootDir=c:/users/ana/appdata/roaming/epigraph-main/""#, &root));
            assert!(arg_points_at_root(r"-Dsuwayomi.tachidesk.config.server.rootDir=\\?\C:\Users\Ana\AppData\Roaming\epigraph-main", &root));
        }
        assert!(!arg_points_at_root(r"-Dsuwayomi.tachidesk.config.server.rootDir=C:\Users\Ana\AppData\Roaming\epigraph", &root));
        assert!(!arg_points_at_root(r"-Dsuwayomi.tachidesk.config.server.rootDir=C:\Users\Ana\AppData\Roaming\epigraph-main2", &root));
        assert!(!arg_points_at_root("-jar", &root));
    }

    #[test]
    fn command_hash_is_deterministic_and_ordered() {
        let first = command_line_hash(&["-jar".into(), "server.jar".into()]);
        let second = command_line_hash(&["-jar".into(), "server.jar".into()]);
        let reordered = command_line_hash(&["server.jar".into(), "-jar".into()]);
        assert_eq!(first, second);
        assert_ne!(first, reordered);
    }

    #[test]
    fn logs_redact_private_paths_and_credentials() {
        let path = Path::new("C:\\Users\\test\\AppData");
        let line = "root=C:\\Users\\test\\AppData token=secret cookie=abc123";
        let sanitized = sanitize_log_line(line, &[path]);
        assert!(!sanitized.contains("AppData"));
        assert!(!sanitized.contains("secret"));
        assert!(!sanitized.contains("abc123"));
        assert!(sanitized.contains("<redacted>"));
    }

    #[test]
    fn spawn_lease_blocks_only_while_its_holder_lives() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("server.spawn.lock");
        assert!(!super::spawn_lease_is_held(&path));

        // What a crashed start of an older version leaves behind.
        std::fs::write(&path, "pid=invalid\ntimestamp=0\n").unwrap();
        assert!(!super::spawn_lease_is_held(&path));

        let lease = super::SpawnLease::try_acquire(&path, temp.path()).unwrap().unwrap();
        assert!(super::spawn_lease_is_held(&path));
        assert!(super::SpawnLease::try_acquire(&path, temp.path()).unwrap().is_none());

        // Ending the holder, as a crash does, frees the root.
        drop(lease);
        assert!(!super::spawn_lease_is_held(&path));
        assert!(super::SpawnLease::try_acquire(&path, temp.path()).unwrap().is_some());
    }

    #[test]
    fn spawn_lease_is_released_when_its_holder_is_killed() {
        // The child run of this same test: hold the lease until killed, like a start that crashes midway.
        if let Some(path) = std::env::var_os("EPIGRAPH_TEST_HOLD_SPAWN_LEASE") {
            let path = std::path::PathBuf::from(path);
            let _lease = super::SpawnLease::try_acquire(&path, path.parent().unwrap()).unwrap().unwrap();
            loop {
                std::thread::sleep(std::time::Duration::from_secs(1));
            }
        }

        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("server.spawn.lock");
        let mut holder = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "suwayomi_runtime::tests::spawn_lease_is_released_when_its_holder_is_killed"])
            .env("EPIGRAPH_TEST_HOLD_SPAWN_LEASE", &path)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap();
        // Starting a second copy of the test binary can take long on a loaded machine; a holder that
        // exited is reported at once instead of waiting out the deadline.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(120);
        while !super::spawn_lease_is_held(&path) {
            if let Some(status) = holder.try_wait().unwrap() {
                panic!("holder exited before taking the lease: {status}");
            }
            assert!(std::time::Instant::now() < deadline, "holder never took the lease");
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        assert!(super::SpawnLease::try_acquire(&path, temp.path()).unwrap().is_none());

        holder.kill().unwrap(); // Only this disposable child.
        holder.wait().unwrap();

        // The file is still there, but nothing holds it any more.
        assert!(path.exists());
        assert!(!super::spawn_lease_is_held(&path));
        let lease = super::SpawnLease::try_acquire(&path, temp.path()).unwrap().unwrap();
        drop(lease);
        assert!(std::fs::read_to_string(&path).unwrap().contains(&format!("pid={}", std::process::id())));
    }

    #[test]
    fn record_born_before_boot_is_gone_only_beyond_margin() {
        let boot = 1_790_900_000;
        assert!(born_before_boot(boot - 3_600, boot));
        assert!(!born_before_boot(boot - 60, boot));
        assert!(!born_before_boot(boot + 60, boot));
    }

    #[test]
    fn recorded_birth_prefers_filetime_and_falls_back_to_seconds() {
        let seconds = 1_790_886_887u64;
        let mut identity = RuntimeProcessIdentity {
            pid: 1212,
            process_creation_time: Some(seconds),
            executable_path: None,
            command_line_hash: None,
            creation_filetime: None,
        };
        assert_eq!(recorded_birth_unix_secs(&identity), Some(seconds));
        identity.creation_filetime = Some((seconds + 10 + 11_644_473_600) * 10_000_000);
        assert_eq!(recorded_birth_unix_secs(&identity), Some(seconds + 10));
        identity.creation_filetime = None;
        identity.process_creation_time = None;
        assert_eq!(recorded_birth_unix_secs(&identity), None);
    }
}
