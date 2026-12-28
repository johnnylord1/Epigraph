//! Bounded, rotated append-only log files for Syncd sidecar output.
//!
//! A full log moves aside to `<name>.log.1`, replacing the older rotation, so the pair stays bounded.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// Maximum size of a single Core / sidecar log file before rotation to `.log.1`.
pub const MAX_LOG_BYTES: u64 = 8 * 1024 * 1024;

/// Env var set by the desktop when it drains the Core's stdout/stderr into the log file itself.
/// When absent (e.g. headless `serve --lan` at Windows sign-in), Core enables its own bounded
/// file sink so logs are still captured without duplicating lines.
pub const DESKTOP_LOG_DRAIN_ENV: &str = "EPIGRAPH_SYNCD_DESKTOP_LOG_DRAIN";

/// Returns `Some(data_dir.join("syncd-sidecar.log"))` when Core should write its own bounded log
/// file, or `None` when the desktop is already draining stdout/stderr.
pub fn headless_log_path(data_dir: &Path) -> Option<PathBuf> {
    headless_log_path_for_marker(
        data_dir,
        std::env::var(DESKTOP_LOG_DRAIN_ENV).ok().as_deref(),
    )
}

fn headless_log_path_for_marker(data_dir: &Path, marker: Option<&str>) -> Option<PathBuf> {
    if marker == Some("1") {
        None
    } else {
        Some(data_dir.join("syncd-sidecar.log"))
    }
}

/// Thread-safe `tracing_subscriber::fmt::MakeWriter` that appends to a bounded, rotated log file.
#[derive(Clone)]
pub struct BoundedLogMakeWriter {
    path: PathBuf,
    max_bytes: u64,
    lock: Arc<Mutex<()>>,
}

impl BoundedLogMakeWriter {
    pub fn new(path: PathBuf, max_bytes: u64) -> Self {
        Self {
            path,
            max_bytes,
            lock: Arc::new(Mutex::new(())),
        }
    }
}

pub struct BoundedLogWriter {
    path: PathBuf,
    max_bytes: u64,
    lock: Arc<Mutex<()>>,
}

impl Write for BoundedLogWriter {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        append_bounded_bytes(&self.path, buf, self.max_bytes)?;
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for BoundedLogMakeWriter {
    type Writer = BoundedLogWriter;

    fn make_writer(&'a self) -> Self::Writer {
        BoundedLogWriter {
            path: self.path.clone(),
            max_bytes: self.max_bytes,
            lock: Arc::clone(&self.lock),
        }
    }
}

/// Moves a full log aside, replacing the older one, so the two together stay bounded. A log that
/// cannot be moved keeps growing for now: losing a line would be worse, and the next one tries again.
pub fn rotate_log_when_full(path: &Path, max_bytes: u64) {
    let full = fs::metadata(path).is_ok_and(|metadata| metadata.len() >= max_bytes);
    if full {
        let _ = fs::rename(path, path.with_extension("log.1"));
    }
}

/// Appends `bytes` to the log at `path`, creating the parent directory and rotating first when the
/// log has reached `max_bytes`.
pub fn append_bounded_bytes(path: &Path, bytes: &[u8], max_bytes: u64) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    rotate_log_when_full(path, max_bytes);
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(bytes)
}

/// Appends one line (with a trailing newline) to a bounded log.
pub fn append_bounded_line(path: &Path, line: &str, max_bytes: u64) -> std::io::Result<()> {
    let mut bytes = Vec::with_capacity(line.len() + 1);
    bytes.extend_from_slice(line.as_bytes());
    bytes.push(b'\n');
    append_bounded_bytes(path, &bytes, max_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CAP: u64 = 16;

    fn scratch_dir(name: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("epigraph-log-file-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_full_log_moves_aside_and_replaces_the_older_one() {
        let dir = scratch_dir("rotate");
        let log = dir.join("syncd-sidecar.log");
        let older = dir.join("syncd-sidecar.log.1");

        // Nothing to move yet, and a log below the limit stays where it is.
        rotate_log_when_full(&log, CAP);
        fs::write(&log, "small").unwrap();
        rotate_log_when_full(&log, CAP);
        assert_eq!(fs::read_to_string(&log).unwrap(), "small");
        assert!(!older.exists());

        // A full log moves aside, replacing the previous rotation.
        fs::write(&older, "oldest").unwrap();
        fs::write(&log, "0123456789abcdef").unwrap();
        rotate_log_when_full(&log, CAP);
        assert!(!log.exists());
        assert_eq!(fs::read_to_string(&older).unwrap(), "0123456789abcdef");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn appending_keeps_the_live_log_bounded_across_rotations() {
        let dir = scratch_dir("append");
        let log = dir.join("syncd-sidecar.log");
        let older = dir.join("syncd-sidecar.log.1");

        for index in 0..50 {
            append_bounded_line(&log, &format!("line {index:02}"), CAP).unwrap();
        }

        // Each line is 8 bytes with its newline, so the live log never grows past two lines beyond
        // the cap, and the rotated copy never grows past the cap either.
        let live = fs::metadata(&log).unwrap().len();
        let rotated = fs::metadata(&older).unwrap().len();
        assert!(live < CAP + 9, "live log grew to {live} bytes");
        assert!(rotated < CAP + 9, "rotated log grew to {rotated} bytes");
        assert!(fs::read_to_string(&log).unwrap().ends_with("line 49\n"));

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn headless_sink_is_selected_only_without_desktop_drain_marker() {
        let dir = Path::new("C:\\temp\\epigraph-core");
        assert_eq!(
            headless_log_path_for_marker(dir, None),
            Some(dir.join("syncd-sidecar.log"))
        );
        assert_eq!(
            headless_log_path_for_marker(dir, Some("0")),
            Some(dir.join("syncd-sidecar.log"))
        );
        assert_eq!(headless_log_path_for_marker(dir, Some("1")), None);
    }
}
