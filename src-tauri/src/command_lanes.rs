//! Runs slow application commands away from the window's thread.
//!
//! Tauri runs a non-async command on the thread that also moves, paints and feeds input to the
//! window, so reading a library, decoding a cover or asking Docker for its status froze the app
//! until it finished. The commands named here go to a lane instead: one worker thread that runs
//! them one at a time, in the order the page sent them. That order is what the window's thread used
//! to give, and saves depend on it because the page does not wait for one before sending the next.

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{mpsc, Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

/// Libraries, settings, journals and other saved state.
const STORAGE_COMMANDS: &[&str] = &[
    "read_reconciliation_overlay",
    "write_reconciliation_overlay",
    "read_novel_repository_state",
    "read_novel_plugin_settings",
    "write_novel_plugin_settings",
    "read_novel_source_classification_state",
    "write_novel_source_classification_state",
    "read_extension_compatibility_state",
    "write_extension_compatibility_state",
    "read_first_run_state",
    "write_first_run_state",
    "read_book_library_state",
    "write_book_library_state",
    "read_novel_library_state",
    "write_novel_library_state",
    "read_migration_journal_state",
    "write_migration_journal_state",
    "restore_context",
    "restore_session_admit",
    "restore_session_release",
    "restore_input_put",
    "restore_input_read",
    "restore_journal_list",
    "restore_journal_read",
    "restore_journal_cas",
    "restore_operation_admit",
    "restore_operation_validate",
    "restore_operation_settle",
    "restore_operation_settle_terminal",
    "syncd_get_pending_comic_reader_changes",
    "syncd_ack_comic_reader_changes",
    "syncd_get_novel_dependency_declarations",
    "syncd_plan_novel_dependency_sync",
];

/// Book files, covers, offline chapters and folders the user picked.
const FILE_COMMANDS: &[&str] = &[
    "read_file_base64",
    "write_file_base64",
    "compute_file_sha256",
    "copy_book_import",
    "write_book_asset",
    "write_book_cover",
    "remove_book_assets",
    "check_path_exists",
    "create_directory",
    "check_downloads_move",
    "remove_novel_plugin_installation",
    "list_novel_cached_chapters",
    "delete_novel_cached_chapters",
];

/// The local Suwayomi server. Beginning and ending an operation share the lane with the commands
/// that take the runtime for themselves, so neither sees the other half done.
const RUNTIME_COMMANDS: &[&str] = &[
    "configure_local_server_runtime",
    "reset_local_profile_data",
    "kill_server",
    "begin_suwayomi_runtime_operation",
    "end_suwayomi_runtime_operation",
    "get_suwayomi_runtime_status",
    "create_suwayomi_update_snapshot",
    "release_suwayomi_extension_file",
];

/// Commands that list every process or wait for another program.
const PROCESS_COMMANDS: &[&str] = &[
    "get_flaresolverr_local_status",
    "start_flaresolverr_local",
    "stop_flaresolverr_local",
    "get_flaresolverr_docker_status",
    "start_flaresolverr_docker",
    "stop_flaresolverr_docker",
    "get_runtime_diagnostics",
];

/// Longest the app waits, while closing, for commands it already accepted.
pub(crate) const CLOSE_WAIT: Duration = Duration::from_secs(5);

type Job = Box<dyn FnOnce() + Send>;

#[derive(Default)]
struct Pending {
    count: Mutex<usize>,
    idle: Condvar,
}

impl Pending {
    fn count(&self) -> MutexGuard<'_, usize> {
        self.count.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn finish_one(&self) {
        *self.count() -= 1;
        self.idle.notify_all();
    }

    fn wait_until(&self, deadline: Instant) -> bool {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let (count, _) = self
            .idle
            .wait_timeout_while(self.count(), remaining, |count| *count > 0)
            .unwrap_or_else(PoisonError::into_inner);
        *count == 0
    }
}

struct Lane {
    /// `None` when the thread could not start; its commands then run where they are sent from.
    jobs: Option<mpsc::Sender<Job>>,
    pending: Arc<Pending>,
}

impl Lane {
    fn start(name: &str) -> Self {
        let pending = Arc::new(Pending::default());
        let (jobs, queue) = mpsc::channel::<Job>();
        let worker_pending = pending.clone();
        let worker = std::thread::Builder::new()
            .name(format!("epigraph-{name}"))
            .stack_size(8 * 1024 * 1024)
            .spawn(move || {
                for job in queue {
                    // A command that panics must not take the ones behind it down.
                    let _ = catch_unwind(AssertUnwindSafe(job));
                    worker_pending.finish_one();
                }
            });
        if let Err(error) = &worker {
            eprintln!("[commands] {name} lane unavailable: {error}");
        }
        Self {
            jobs: worker.is_ok().then_some(jobs),
            pending,
        }
    }

    fn run(&self, job: Job) {
        *self.pending.count() += 1;
        let unsent = match &self.jobs {
            Some(jobs) => jobs.send(job).err().map(|error| error.0),
            None => Some(job),
        };
        if let Some(job) = unsent {
            job();
            self.pending.finish_one();
        }
    }
}

struct Lanes {
    storage: Lane,
    files: Lane,
    runtime: Lane,
    processes: Lane,
}

static LANES: OnceLock<Lanes> = OnceLock::new();

impl Lanes {
    fn get() -> &'static Self {
        LANES.get_or_init(|| Self {
            storage: Lane::start("storage"),
            files: Lane::start("files"),
            runtime: Lane::start("runtime"),
            processes: Lane::start("processes"),
        })
    }

    fn for_command(&self, command: &str) -> Option<&Lane> {
        [
            (STORAGE_COMMANDS, &self.storage),
            (FILE_COMMANDS, &self.files),
            (RUNTIME_COMMANDS, &self.runtime),
            (PROCESS_COMMANDS, &self.processes),
        ]
        .into_iter()
        .find_map(|(commands, lane)| commands.contains(&command).then_some(lane))
    }
}

/// Sends the commands that belong to a lane there and runs every other one in place.
pub(crate) fn in_lanes<F>(handler: F) -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static
where
    F: Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static,
{
    let handler = Arc::new(handler);
    move |invoke: tauri::ipc::Invoke| {
        let Some(lane) = Lanes::get().for_command(invoke.message.command()) else {
            return handler(invoke);
        };
        let handler = handler.clone();
        lane.run(Box::new(move || {
            handler(invoke);
        }));
        true
    }
}

/// Waits for the commands already accepted, so closing the app does not cut a save short. Returns
/// whether every lane went idle in time.
pub(crate) fn wait_until_idle(timeout: Duration) -> bool {
    let Some(lanes) = LANES.get() else {
        return true;
    };
    let deadline = Instant::now() + timeout;
    [
        &lanes.storage,
        &lanes.files,
        &lanes.runtime,
        &lanes.processes,
    ]
    .into_iter()
    .fold(true, |idle, lane| lane.pending.wait_until(deadline) && idle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lane_keeps_the_order_and_survives_a_panic() {
        let lane = Lane::start("test-order");
        let seen = Arc::new(Mutex::new(Vec::new()));
        for index in 0..50 {
            let seen = seen.clone();
            lane.run(Box::new(move || {
                if index == 0 {
                    std::thread::sleep(Duration::from_millis(30));
                }
                if index == 10 {
                    panic!("expected by the test");
                }
                seen.lock().unwrap().push(index);
            }));
        }
        assert!(lane
            .pending
            .wait_until(Instant::now() + Duration::from_secs(5)));
        let expected: Vec<i32> = (0..50).filter(|index| *index != 10).collect();
        assert_eq!(*seen.lock().unwrap(), expected);
    }

    #[test]
    fn sending_does_not_wait_and_closing_waits_only_so_long() {
        let lane = Lane::start("test-wait");
        let (release, blocked) = mpsc::channel::<()>();
        lane.run(Box::new(move || {
            let _ = blocked.recv();
        }));
        assert!(!lane
            .pending
            .wait_until(Instant::now() + Duration::from_millis(30)));
        release.send(()).unwrap();
        assert!(lane
            .pending
            .wait_until(Instant::now() + Duration::from_secs(5)));
    }

    #[test]
    fn a_lane_without_a_thread_runs_commands_in_place() {
        let lane = Lane {
            jobs: None,
            pending: Arc::new(Pending::default()),
        };
        let ran = Arc::new(Mutex::new(false));
        let flag = ran.clone();
        lane.run(Box::new(move || *flag.lock().unwrap() = true));
        assert!(*ran.lock().unwrap());
        assert!(lane.pending.wait_until(Instant::now()));
    }

    #[test]
    fn every_lane_command_is_registered_once_and_is_not_async() {
        let library = include_str!("lib.rs");
        let sources = [
            library,
            include_str!("restore_commands.rs"),
            include_str!("suwayomi_update.rs"),
            include_str!("syncd_replication.rs"),
        ];
        let registered = library
            .split_once("tauri::generate_handler![")
            .and_then(|(_, rest)| rest.split_once("]"))
            .map(|(commands, _)| commands)
            .expect("registered commands");
        let registered: Vec<&str> = registered
            .split(',')
            .filter_map(|path| path.trim().rsplit("::").next())
            .collect();
        let mut seen = std::collections::HashSet::new();
        for command in [
            STORAGE_COMMANDS,
            FILE_COMMANDS,
            RUNTIME_COMMANDS,
            PROCESS_COMMANDS,
        ]
        .concat()
        {
            assert!(seen.insert(command), "{command} is in two lanes");
            assert!(registered.contains(&command), "{command} is not registered");
            // An async command already leaves the window's thread and would give up its place here.
            let is_async = sources
                .iter()
                .any(|source| source.contains(&format!("async fn {command}(")));
            assert!(!is_async, "{command} is async");
        }
    }
}
