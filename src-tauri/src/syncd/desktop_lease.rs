//! Tells a Core whether an Epigraph desktop is open on this computer.
//!
//! The desktop holds a shared lock on one file in the Core data directory for as long as it runs.
//! The operating system drops the lock when the desktop exits, even after a crash, so a Core that
//! outlives its desktop can tell whether one is still open without asking it.

use std::fs::{File, OpenOptions};
use std::path::{Path, PathBuf};

use fs2::FileExt;

const LEASE_FILE: &str = "desktop-open.lock";

fn lease_path(data_dir: &Path) -> PathBuf {
    data_dir.join(LEASE_FILE)
}

fn open_lease(data_dir: &Path) -> std::io::Result<File> {
    std::fs::create_dir_all(data_dir)?;
    OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(lease_path(data_dir))
}

/// Takes the lease for this desktop. Keep the returned file open for the life of the process.
/// It waits only while a Core is checking the lease, which takes an instant.
pub fn hold(data_dir: &Path) -> std::io::Result<File> {
    let file = open_lease(data_dir)?;
    file.lock_shared()?;
    Ok(file)
}

/// Whether a desktop holds the lease. When the lease cannot be checked, the answer is yes, because
/// treating a desktop as open only keeps the comics server running.
pub fn desktop_is_open(data_dir: &Path) -> bool {
    let Ok(file) = open_lease(data_dir) else {
        return true;
    };
    match file.try_lock_exclusive() {
        Ok(()) => {
            let _ = file.unlock();
            false
        }
        Err(_) => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_held_lease_reads_as_open_until_the_desktop_lets_go() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!desktop_is_open(dir.path()));

        let lease = hold(dir.path()).unwrap();
        assert!(desktop_is_open(dir.path()));
        // A second desktop window or process shares it.
        let second = hold(dir.path()).unwrap();
        drop(lease);
        assert!(desktop_is_open(dir.path()));

        drop(second);
        assert!(!desktop_is_open(dir.path()));
    }

    #[test]
    fn checking_the_lease_does_not_take_it() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!desktop_is_open(dir.path()));
        assert!(!desktop_is_open(dir.path()));
        let _lease = hold(dir.path()).unwrap();
        assert!(desktop_is_open(dir.path()));
    }
}
