//! Reading and writing Suwayomi's `server.conf` so that a power cut cannot leave the comics server
//! unable to start. Suwayomi itself rewrites the file without flushing it, and Windows can hand it
//! back full of zero bytes after the computer goes down: the file is there, but nothing parses it.
//! Free of Tauri and of other crates so the desktop and the Core share it.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

const CONF_NAME: &str = "server.conf";
const DAMAGED_NAME: &str = "server.conf.damaged";

#[derive(Debug, PartialEq, Eq)]
pub enum ConfHealth {
    Healthy,
    /// Put back from the automatic copy in this folder.
    Restored(PathBuf),
    /// No copy was usable; the file is gone so the caller writes the defaults.
    Reset,
}

fn is_damaged(contents: &[u8]) -> bool {
    contents.contains(&0) || contents.iter().all(u8::is_ascii_whitespace)
}

/// Puts a damaged `server.conf` back from the newest automatic copy that is still readable, which
/// keeps the extension repositories the user added. Call it before taking a new automatic copy, or
/// the damaged file becomes the newest one.
pub fn heal(data_dir: &Path) -> io::Result<ConfHealth> {
    let path = data_dir.join(CONF_NAME);
    if !read_damaged(&path)? {
        return Ok(ConfHealth::Healthy);
    }
    // A running server truncates the file for an instant while it saves its settings.
    std::thread::sleep(Duration::from_millis(200));
    if !read_damaged(&path)? {
        return Ok(ConfHealth::Healthy);
    }

    let _ = fs::copy(&path, data_dir.join(DAMAGED_NAME));
    for backup in backups_newest_first(&data_dir.join("epigraph-backups")) {
        let Ok(contents) = fs::read(backup.join(CONF_NAME)) else {
            continue;
        };
        if !is_damaged(&contents) {
            write(&path, &contents)?;
            return Ok(ConfHealth::Restored(backup));
        }
    }
    fs::remove_file(&path)?;
    Ok(ConfHealth::Reset)
}

fn read_damaged(path: &Path) -> io::Result<bool> {
    match fs::read(path) {
        Ok(contents) => Ok(is_damaged(&contents)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

fn backups_newest_first(backups_root: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(backups_root) else {
        return Vec::new();
    };
    let mut backups: Vec<(u64, PathBuf)> = entries
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let name = entry.file_name();
            let stamp = name.to_str()?.strip_prefix("preflight-")?.parse().ok()?;
            Some((stamp, entry.path()))
        })
        .collect();
    backups.sort_unstable_by(|left, right| right.0.cmp(&left.0));
    backups.into_iter().map(|(_, path)| path).collect()
}

/// Replaces the file in one step, on disk before it takes the old one's place.
pub fn write(path: &Path, contents: &[u8]) -> io::Result<()> {
    let temporary = path.with_extension(format!("conf.{}.tmp", std::process::id()));
    let result = (|| {
        let mut file = File::create(&temporary)?;
        file.write_all(contents)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDir(PathBuf);

    impl TestDir {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "epigraph-suwayomi-conf-{name}-{}",
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn backup(&self, stamp: u64, contents: &[u8]) -> PathBuf {
            let dir = self
                .0
                .join("epigraph-backups")
                .join(format!("preflight-{stamp}"));
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join(CONF_NAME), contents).unwrap();
            dir
        }

        fn conf(&self) -> PathBuf {
            self.0.join(CONF_NAME)
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const GOOD: &[u8] = b"server.extensionStores = [\"https://example.org/repo\"]\n";

    #[test]
    fn a_readable_file_is_left_alone() {
        let dir = TestDir::new("healthy");
        dir.backup(1, b"server.port = 1\n");
        fs::write(dir.conf(), GOOD).unwrap();
        assert_eq!(heal(&dir.0).unwrap(), ConfHealth::Healthy);
        assert_eq!(fs::read(dir.conf()).unwrap(), GOOD);
    }

    #[test]
    fn a_missing_file_is_the_callers_to_create() {
        let dir = TestDir::new("missing");
        dir.backup(1, GOOD);
        assert_eq!(heal(&dir.0).unwrap(), ConfHealth::Healthy);
        assert!(!dir.conf().exists());
    }

    #[test]
    fn zeros_from_a_power_cut_give_way_to_the_newest_readable_copy() {
        let dir = TestDir::new("zeros");
        dir.backup(9, b"server.port = 1\n");
        let expected = dir.backup(10, GOOD);
        dir.backup(11, &[0; 64]);
        // What an older version left behind: its own settings patched onto the zeros.
        let mut damaged = vec![0; 64];
        damaged.extend_from_slice(b"\nserver.port = 4567\n");
        fs::write(dir.conf(), &damaged).unwrap();

        assert_eq!(heal(&dir.0).unwrap(), ConfHealth::Restored(expected));
        assert_eq!(fs::read(dir.conf()).unwrap(), GOOD);
        assert_eq!(fs::read(dir.0.join(DAMAGED_NAME)).unwrap(), damaged);
    }

    #[test]
    fn an_emptied_file_without_copies_makes_room_for_the_defaults() {
        let dir = TestDir::new("empty");
        fs::write(dir.conf(), b"").unwrap();
        assert_eq!(heal(&dir.0).unwrap(), ConfHealth::Reset);
        assert!(!dir.conf().exists());
    }

    #[test]
    fn writing_replaces_the_file_and_leaves_nothing_behind() {
        let dir = TestDir::new("write");
        fs::write(dir.conf(), b"old").unwrap();
        write(&dir.conf(), GOOD).unwrap();
        assert_eq!(fs::read(dir.conf()).unwrap(), GOOD);
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
    }
}
