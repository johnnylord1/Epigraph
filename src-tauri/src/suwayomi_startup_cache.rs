//! Shortens the start of the managed Suwayomi with a Java class archive (AppCDS).
//!
//! Every start loads and links about twelve thousand classes out of the server's jar, a third of
//! the time until it answers. The first start for a jar records which classes those are; once the
//! server has settled, a second, short-lived Java writes them, already parsed, to one archive that
//! later starts map into memory. The archive is only a cache: Java checks it against the jar and
//! itself and starts without it when it does not fit, and nothing here ever keeps the server from
//! starting. The folder holds the files of one jar at a time.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant, UNIX_EPOCH};

use sha2::{Digest, Sha256};

/// Bump when the way an archive is recorded or built changes.
const FORMAT: &str = "1";
/// How long the server runs before its classes are archived, so the archive also holds what the first
/// screens ask for and its build stays out of the way of the start.
const SETTLE: Duration = Duration::from_secs(60);
/// The build keeps runtime maintenance out, and maintenance waits up to 30 seconds for that.
const BUILD_TIMEOUT: Duration = Duration::from_secs(25);
/// Starts that may end early with an archive in use before archives are given up for the jar.
const MAX_FAILED_LAUNCHES: u64 = 2;

pub fn default_dir() -> Option<PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(dirs::data_local_dir)?;
    Some(base.join("Epigraph").join("suwayomi-startup-cache"))
}

#[derive(Clone, Debug)]
pub struct StartupCache {
    dir: PathBuf,
    key: String,
    java: PathBuf,
    jar: PathBuf,
    java_options: &'static str,
}

impl StartupCache {
    /// `None` when the jar or the Java cannot be identified; the server then starts without a cache.
    pub fn for_runtime(
        dir: &Path,
        java: &Path,
        jar: &Path,
        java_options: &'static str,
    ) -> Option<Self> {
        // `lib/modules` holds the JDK's own classes, which are archived with the server's.
        let jdk = java.parent()?.parent()?.join("lib").join("modules");
        let mut hash = Sha256::new();
        for part in [FORMAT, java_options, &file_stamp(jar)?, &file_stamp(&jdk)?] {
            hash.update(part.as_bytes());
            hash.update([0]);
        }
        Some(Self {
            dir: dir.to_path_buf(),
            key: format!("{:x}", hash.finalize())[..16].to_string(),
            java: java.to_path_buf(),
            jar: jar.to_path_buf(),
            java_options,
        })
    }

    fn file(&self, extension: &str) -> PathBuf {
        self.dir.join(format!("{}.{extension}", self.key))
    }

    fn archive(&self) -> PathBuf {
        self.file("jsa")
    }

    fn given_up(&self) -> bool {
        std::fs::metadata(self.file("failed")).is_ok_and(|meta| meta.len() >= MAX_FAILED_LAUNCHES)
    }

    /// Clears what other jars and interrupted builds left, and returns the Java flag for this start:
    /// use the archive, or record the classes for one.
    pub fn prepare_launch(&self) -> Option<String> {
        std::fs::create_dir_all(&self.dir).ok()?;
        self.drop_leftovers();
        if self.given_up() {
            return None;
        }
        let archive = self.archive();
        Some(if archive.exists() {
            format!("-XX:SharedArchiveFile={}", archive.display())
        } else {
            format!("-XX:DumpLoadedClassList={}", self.file("recording").display())
        })
    }

    /// Files still in use (an archive a running server maps) refuse to go and are dropped by a later start.
    fn drop_leftovers(&self) {
        let keep = [self.archive(), self.file("failed")];
        for entry in std::fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            let path = entry.path();
            let ours = path.extension().and_then(|extension| extension.to_str()).is_some_and(
                |extension| matches!(extension, "jsa" | "failed" | "recording" | "classes" | "building"),
            );
            if ours && !keep.contains(&path) {
                let _ = std::fs::remove_file(path);
            }
        }
    }

    /// The server ended before it answered. A damaged archive could be the reason, so it goes; after
    /// a second time none is used for this jar again.
    pub fn note_failed_launch(&self) {
        if std::fs::remove_file(self.archive()).is_err() {
            return;
        }
        let failed = self.file("failed");
        let count = std::fs::metadata(&failed).map(|meta| meta.len()).unwrap_or(0) + 1;
        let _ = std::fs::write(failed, vec![b'x'; count as usize]);
    }

    /// Archives the recorded classes in the background once the server has settled, unless there is
    /// an archive already. A build that cannot finish is left for the next start.
    pub fn build_once_settled(
        self,
        runtime_root: PathBuf,
        server_pid: u32,
        closing: impl Fn() -> bool + Send + 'static,
    ) {
        if self.given_up() || self.archive().exists() {
            return;
        }
        let build = move || {
            if !wait_unless(SETTLE, &closing) {
                return;
            }
            // The recording belongs to the server this start launched.
            let server = sysinfo::Pid::from_u32(server_pid);
            if crate::suwayomi_runtime::process_with_command_line(server).process(server).is_none() {
                return;
            }
            // Runtime maintenance replaces the jar this Java reads.
            let Ok(_runtime) =
                crate::suwayomi_maintenance::try_acquire_shared_file_lease(&runtime_root)
            else {
                return;
            };
            match self.build(&closing) {
                Ok(()) => tracing::info!("managed Suwayomi will start from its class archive"),
                Err(error) => tracing::warn!(
                    error = %crate::suwayomi_runtime::sanitize_log_line(&error, &[]),
                    "could not archive the managed Suwayomi classes"
                ),
            }
        };
        let _ = std::thread::Builder::new().name("suwayomi-startup-cache".into()).spawn(build);
    }

    fn build(&self, closing: &dyn Fn() -> bool) -> Result<(), String> {
        let classes = self.file("classes");
        let building = self.file("building");
        let result = self.build_into(&classes, &building, closing);
        let _ = std::fs::remove_file(classes);
        if result.is_err() {
            let _ = std::fs::remove_file(building);
        }
        result
    }

    fn build_into(
        &self,
        classes: &Path,
        building: &Path,
        closing: &dyn Fn() -> bool,
    ) -> Result<(), String> {
        let recording = std::fs::read(self.file("recording"))
            .map_err(|error| format!("no class recording: {error}"))?;
        std::fs::write(classes, whole_lines(&recording))
            .map_err(|error| format!("could not write the class list: {error}"))?;
        let mut child = self.dump_command(classes, building)
            .spawn()
            .map_err(|error| format!("could not start Java: {error}"))?;
        wait_for_dump(&mut child, closing)?;
        std::fs::rename(building, self.archive())
            .map_err(|error| format!("could not keep the archive: {error}"))
    }

    fn dump_command(&self, classes: &Path, building: &Path) -> Command {
        let mut command = Command::new(&self.java);
        command
            .args(self.java_options.split_whitespace())
            .args(["-noverify", "-Xshare:dump"])
            .arg(format!("-XX:SharedClassListFile={}", classes.display()))
            .arg(format!("-XX:SharedArchiveFile={}", building.display()))
            .arg("-jar")
            .arg(&self.jar)
            .env_remove("JAVA_TOOL_OPTIONS")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            use windows_sys::Win32::System::Threading::{BELOW_NORMAL_PRIORITY_CLASS, CREATE_NO_WINDOW};
            command.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
        }
        command
    }
}

fn wait_for_dump(child: &mut Child, closing: &dyn Fn() -> bool) -> Result<(), String> {
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(status)) => return Err(format!("Java ended with {status}")),
            Ok(None) if !closing() && started.elapsed() < BUILD_TIMEOUT => {
                std::thread::sleep(Duration::from_millis(100));
            }
            waiting => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(match waiting {
                    Err(error) => format!("lost track of Java: {error}"),
                    _ => "stopped before it finished".to_string(),
                });
            }
        }
    }
}

/// Waits `duration`; `false` when `closing` turned true before that.
fn wait_unless(duration: Duration, closing: &dyn Fn() -> bool) -> bool {
    let started = Instant::now();
    while started.elapsed() < duration {
        if closing() {
            return false;
        }
        std::thread::sleep(Duration::from_millis(200).min(duration));
    }
    !closing()
}

/// The server is still writing its recording, so the last line may be cut.
fn whole_lines(recording: &[u8]) -> &[u8] {
    let end = recording.iter().rposition(|byte| *byte == b'\n').map_or(0, |last| last + 1);
    &recording[..end]
}

fn file_stamp(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(format!("{}|{}|{}", path.display(), meta.len(), modified.as_nanos()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn runtime(temp: &Path) -> (PathBuf, PathBuf, PathBuf) {
        let jre = temp.join("jre");
        std::fs::create_dir_all(jre.join("bin")).unwrap();
        std::fs::create_dir_all(jre.join("lib")).unwrap();
        std::fs::write(jre.join("lib").join("modules"), "jdk").unwrap();
        let jar = temp.join("Suwayomi-Server.jar");
        std::fs::write(&jar, "jar").unwrap();
        (temp.join("cache"), jre.join("bin").join("java"), jar)
    }

    fn cache(temp: &Path) -> StartupCache {
        let (dir, java, jar) = runtime(temp);
        StartupCache::for_runtime(&dir, &java, &jar, "-Xms64m").unwrap()
    }

    #[test]
    fn records_first_and_uses_the_archive_after() {
        let temp = tempfile::tempdir().unwrap();
        let cache = cache(temp.path());
        assert!(cache.prepare_launch().unwrap().starts_with("-XX:DumpLoadedClassList="));
        std::fs::write(cache.archive(), "archive").unwrap();
        assert_eq!(
            cache.prepare_launch().unwrap(),
            format!("-XX:SharedArchiveFile={}", cache.archive().display())
        );
    }

    #[test]
    fn another_jar_gets_its_own_archive_and_drops_the_old_files() {
        let temp = tempfile::tempdir().unwrap();
        let old = cache(temp.path());
        old.prepare_launch().unwrap();
        for extension in ["jsa", "failed", "recording", "classes", "building"] {
            std::fs::write(old.file(extension), "x").unwrap();
        }
        let foreign = old.dir.join("notes.txt");
        std::fs::write(&foreign, "x").unwrap();
        std::fs::write(&old.jar, "a newer jar").unwrap();
        let new = StartupCache::for_runtime(&old.dir, &old.java, &old.jar, "-Xms64m").unwrap();
        assert_ne!(new.key, old.key);
        assert!(new.prepare_launch().unwrap().starts_with("-XX:DumpLoadedClassList="));
        let left = std::fs::read_dir(&old.dir).unwrap().flatten().map(|entry| entry.path()).collect::<Vec<_>>();
        assert_eq!(left, [foreign]);
    }

    #[test]
    fn gives_up_after_two_failed_launches_with_an_archive() {
        let temp = tempfile::tempdir().unwrap();
        let cache = cache(temp.path());
        cache.prepare_launch().unwrap();
        // Without an archive in use the failure had another reason.
        cache.note_failed_launch();
        assert!(cache.prepare_launch().is_some());
        for _ in 0..2 {
            assert!(cache.prepare_launch().is_some());
            std::fs::write(cache.archive(), "archive").unwrap();
            cache.note_failed_launch();
            assert!(!cache.archive().exists());
        }
        assert_eq!(cache.prepare_launch(), None);
    }

    #[test]
    fn a_failed_build_leaves_no_archive_behind() {
        let temp = tempfile::tempdir().unwrap();
        let cache = cache(temp.path());
        cache.prepare_launch().unwrap();
        assert!(cache.build(&|| false).is_err());
        std::fs::write(cache.file("recording"), "java/lang/Object id: 0\njava/la").unwrap();
        // There is no Java at that path, so the dump cannot start.
        assert!(cache.build(&|| false).is_err());
        assert!(!cache.archive().exists());
        assert!(!cache.file("classes").exists());
        assert!(!cache.file("building").exists());
    }

    #[test]
    fn unknown_runtime_starts_without_a_cache() {
        let temp = tempfile::tempdir().unwrap();
        let (dir, java, _) = runtime(temp.path());
        assert!(StartupCache::for_runtime(&dir, &java, &temp.path().join("gone.jar"), "").is_none());
    }

    #[test]
    fn a_cut_last_line_is_left_out() {
        assert_eq!(whole_lines(b"one\ntwo\nthr"), b"one\ntwo\n");
        assert_eq!(whole_lines(b"thr"), b"");
    }

    #[test]
    fn waiting_ends_when_the_core_closes() {
        assert!(!wait_unless(Duration::from_secs(30), &|| true));
        assert!(wait_unless(Duration::from_millis(1), &|| false));
    }
}
