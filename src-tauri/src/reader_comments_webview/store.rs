//! The folder where comment sites keep their sign-ins: cookies, site storage and Cloudflare clearance.
//!
//! It is a WebView2 user data folder of its own (`%LOCALAPPDATA%\Epigraph\reader-comments`), apart from the
//! app's WebView data and from every library, download, backup and server folder. Clearing it only ever removes
//! this one folder, and only when it is a real folder (not a link) that carries the marker the app wrote into
//! it when it made it.

use std::{
    fs, io,
    path::{Path, PathBuf},
};

const PARENT: &str = "Epigraph";
const FOLDER: &str = "reader-comments";
const MARKER: &str = "epigraph-reader-comments";
const MARKER_TEXT: &[u8] = b"Sign-ins of the sites shown in Epigraph's reader comments. Safe to delete.\n";
/// A clear that found the folder in use: the next open finishes it before using the folder again.
const PENDING: &str = "reader-comments.clear-pending";
/// A cleared folder is moved aside under this prefix before it is deleted, so a delete that stops halfway never
/// leaves the real folder without its marker.
const REMOVING: &str = "reader-comments.removing-";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Cleared {
    /// The sign-ins are gone.
    Done,
    /// The folder was still in use. Comment pages open in a private session until the next open or app start
    /// removes it.
    Scheduled,
}

impl Cleared {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Done => "cleared",
            Self::Scheduled => "scheduled",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Store {
    parent: PathBuf,
}

impl Store {
    pub(crate) fn new(local_app_data: &Path) -> Self {
        Self {
            parent: local_app_data.join(PARENT),
        }
    }

    /// The store under this run's local app data (automation and debug builds move it with `LOCALAPPDATA`).
    pub(crate) fn locate() -> Option<Self> {
        let base = std::env::var_os("LOCALAPPDATA")
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .or_else(dirs::data_local_dir)?;
        base.is_absolute().then(|| Self::new(&base))
    }

    /// WebView2 lets `WEBVIEW2_USER_DATA_FOLDER` (debug builds set it) win over any folder the app names, so
    /// sign-ins would land in the app's own WebView data. Those runs keep the private session instead.
    pub(crate) fn usable_in_this_run() -> bool {
        std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none_or(|value| value.is_empty())
    }

    pub(crate) fn root(&self) -> PathBuf {
        self.parent.join(FOLDER)
    }

    /// The folder to give WebView2, made and marked when new. `None` when an earlier clear still waits for the
    /// folder to be free, or when something other than the app's own folder sits at its place: the page then
    /// opens in a private session and nothing is kept.
    pub(crate) fn prepare(&self) -> io::Result<Option<PathBuf>> {
        if is_file(&self.parent.join(PENDING)) && self.clear()? == Cleared::Scheduled {
            return Ok(None);
        }
        self.remove_leftovers();
        let root = self.root();
        match fs::symlink_metadata(&root) {
            Ok(metadata) if is_plain_dir(&metadata) => {
                if !self.marked() {
                    // A folder the app made but never marked (it stopped in between) is still empty.
                    if fs::read_dir(&root)?.next().is_some() {
                        return Ok(None);
                    }
                    fs::write(root.join(MARKER), MARKER_TEXT)?;
                }
            }
            Ok(_) => return Ok(None),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                fs::create_dir_all(&root)?;
                fs::write(root.join(MARKER), MARKER_TEXT)?;
            }
            Err(error) => return Err(error),
        }
        Ok(Some(root))
    }

    /// Signs out of every comment site by removing the folder. The browser that uses it must be gone: while it
    /// runs, the folder stays and the clear waits for the next open (which then uses a private session until
    /// the folder is free).
    pub(crate) fn clear(&self) -> io::Result<Cleared> {
        let root = self.root();
        match fs::symlink_metadata(&root) {
            Ok(metadata) if is_plain_dir(&metadata) => {}
            Ok(_) => return Err(not_ours()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                self.finish();
                return Ok(Cleared::Done);
            }
            Err(error) => return Err(error),
        }
        if !self.marked() {
            return Err(not_ours());
        }
        // A running WebView2 browser holds its lockfile open and keeps cookies in memory: moving the folder under
        // it would let the next page reuse that browser, still signed in.
        if browser_running(&root) {
            return self.schedule();
        }
        let aside = self.parent.join(format!(
            "{REMOVING}{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |elapsed| elapsed.as_nanos())
        ));
        if fs::rename(&root, &aside).is_err() {
            return self.schedule();
        }
        // Once moved aside the sign-ins are out of use; whatever cannot be deleted now goes on the next open.
        let _ = fs::remove_dir_all(&aside);
        self.finish();
        Ok(Cleared::Done)
    }

    fn marked(&self) -> bool {
        is_file(&self.root().join(MARKER))
    }

    fn schedule(&self) -> io::Result<Cleared> {
        fs::write(self.parent.join(PENDING), b"")?;
        Ok(Cleared::Scheduled)
    }

    fn finish(&self) {
        let _ = fs::remove_file(self.parent.join(PENDING));
    }

    /// Deletes the folders an earlier clear moved aside. Only real folders with that exact prefix, directly in
    /// the store's parent, are touched.
    fn remove_leftovers(&self) {
        let Ok(entries) = fs::read_dir(&self.parent) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(suffix) = name.to_str().and_then(|name| name.strip_prefix(REMOVING)) else {
                continue;
            };
            if suffix.is_empty() || !suffix.bytes().all(|byte| byte.is_ascii_digit()) {
                continue;
            }
            if fs::symlink_metadata(entry.path()).is_ok_and(|metadata| is_plain_dir(&metadata)) {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

fn not_ours() -> io::Error {
    io::Error::other("The comments sign-in folder was left alone: Epigraph did not make it")
}

fn is_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_file())
}

/// A real directory: not a symbolic link, and on Windows not a junction or other reparse point.
fn is_plain_dir(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return false;
        }
    }
    metadata.is_dir() && !metadata.file_type().is_symlink()
}

/// Chromium keeps `lockfile` open without sharing delete while its browser process runs, and removes it on exit.
/// A stale one left by a crash deletes fine.
fn browser_running(root: &Path) -> bool {
    [root.join("lockfile"), root.join("EBWebView").join("lockfile")]
        .iter()
        .any(|lockfile| {
            is_file(lockfile) && fs::remove_file(lockfile).is_err() && lockfile.exists()
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Store) {
        let base = tempfile::tempdir().unwrap();
        let store = Store::new(base.path());
        (base, store)
    }

    #[test]
    fn prepare_makes_a_marked_folder_and_clear_removes_only_it() {
        let (base, store) = store();
        // Neighbours a careless clear could hit: the app's logs and WebView data, a library, the parent itself.
        let logs = base.path().join("Epigraph").join("logs");
        fs::create_dir_all(&logs).unwrap();
        fs::write(logs.join("app.log"), b"log").unwrap();
        let app_webview = base.path().join("dev.epigraph.app").join("EBWebView");
        fs::create_dir_all(&app_webview).unwrap();
        fs::write(app_webview.join("Cookies"), b"app").unwrap();

        let root = store.prepare().unwrap().unwrap();
        assert_eq!(root, base.path().join("Epigraph").join("reader-comments"));
        assert!(root.join(MARKER).is_file());
        fs::create_dir_all(root.join("EBWebView").join("Default")).unwrap();
        fs::write(root.join("EBWebView").join("Default").join("Cookies"), b"signed in").unwrap();

        assert_eq!(store.clear().unwrap(), Cleared::Done);
        assert!(!root.exists());
        assert!(logs.join("app.log").is_file());
        assert!(app_webview.join("Cookies").is_file());
        assert!(base.path().join("Epigraph").is_dir());
        // Clearing again, with nothing there, is a quiet success.
        assert_eq!(store.clear().unwrap(), Cleared::Done);
        // And the next open starts a fresh, empty sign-in folder.
        let again = store.prepare().unwrap().unwrap();
        assert!(again.join(MARKER).is_file());
        assert!(!again.join("EBWebView").exists());
    }

    #[test]
    fn a_folder_the_app_did_not_mark_is_never_removed() {
        let (base, store) = store();
        let root = store.root();
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("library.db"), b"someone else's data").unwrap();

        assert!(store.clear().is_err());
        assert!(root.join("library.db").is_file());
        // Opening does not adopt it either: comments fall back to a private session.
        assert_eq!(store.prepare().unwrap(), None);
        assert!(root.join("library.db").is_file());
        assert!(!root.join(MARKER).exists());
        drop(base);
    }

    #[test]
    fn an_empty_unmarked_folder_is_adopted() {
        let (_base, store) = store();
        fs::create_dir_all(store.root()).unwrap();
        let root = store.prepare().unwrap().unwrap();
        assert!(root.join(MARKER).is_file());
    }

    #[test]
    fn a_marker_file_in_place_of_the_folder_is_refused() {
        let (_base, store) = store();
        fs::create_dir_all(store.root().parent().unwrap()).unwrap();
        fs::write(store.root(), b"not a folder").unwrap();
        assert!(store.clear().is_err());
        assert_eq!(store.prepare().unwrap(), None);
        assert!(store.root().is_file());
    }

    #[test]
    fn a_link_in_place_of_the_folder_is_never_followed() {
        let (base, store) = store();
        // The link points at a marked folder full of user data; neither clear nor open may touch it.
        let target = base.path().join("Library");
        fs::create_dir_all(&target).unwrap();
        fs::write(target.join(MARKER), MARKER_TEXT).unwrap();
        fs::write(target.join("works.db"), b"works").unwrap();
        fs::create_dir_all(store.root().parent().unwrap()).unwrap();
        if !make_dir_link(&target, &store.root()) {
            eprintln!("skipped: this system cannot make directory links here");
            return;
        }

        assert!(store.clear().is_err());
        assert_eq!(store.prepare().unwrap(), None);
        assert!(target.join("works.db").is_file());
        assert!(target.join(MARKER).is_file());
    }

    #[test]
    fn leftovers_are_only_folders_with_the_exact_prefix() {
        let (base, store) = store();
        let parent = base.path().join("Epigraph");
        fs::create_dir_all(parent.join("reader-comments.removing-123")).unwrap();
        fs::write(parent.join("reader-comments.removing-123").join("x"), b"x").unwrap();
        fs::create_dir_all(parent.join("reader-comments.removing-abc")).unwrap();
        fs::create_dir_all(parent.join("logs")).unwrap();
        fs::write(parent.join("reader-comments.removing-456"), b"a file").unwrap();

        store.prepare().unwrap().unwrap();
        assert!(!parent.join("reader-comments.removing-123").exists());
        assert!(parent.join("reader-comments.removing-abc").is_dir());
        assert!(parent.join("logs").is_dir());
        assert!(parent.join("reader-comments.removing-456").is_file());
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_in_use_is_cleared_on_the_next_open() {
        use std::os::windows::fs::OpenOptionsExt;

        let (_base, store) = store();
        let root = store.prepare().unwrap().unwrap();
        fs::create_dir_all(root.join("EBWebView")).unwrap();
        fs::write(root.join("EBWebView").join("Cookies"), b"signed in").unwrap();
        // The way Chromium holds its lockfile while the browser runs: no delete sharing.
        let lockfile = root.join("EBWebView").join("lockfile");
        let held = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .share_mode(0x1) // FILE_SHARE_READ
            .open(&lockfile)
            .unwrap();

        assert_eq!(store.clear().unwrap(), Cleared::Scheduled);
        assert!(root.join("EBWebView").join("Cookies").is_file());
        // While it stays in use, opening does not reuse the signed-in folder.
        assert_eq!(store.prepare().unwrap(), None);

        drop(held);
        let fresh = store.prepare().unwrap().unwrap();
        assert!(!fresh.join("EBWebView").exists());
        assert!(fresh.join(MARKER).is_file());
        assert!(!store.parent.join(PENDING).exists());
    }

    #[test]
    fn a_stale_lockfile_does_not_block_clearing() {
        let (_base, store) = store();
        let root = store.prepare().unwrap().unwrap();
        fs::create_dir_all(root.join("EBWebView")).unwrap();
        fs::write(root.join("EBWebView").join("lockfile"), b"").unwrap();
        assert_eq!(store.clear().unwrap(), Cleared::Done);
        assert!(!root.exists());
    }

    #[cfg(windows)]
    fn make_dir_link(target: &Path, link: &Path) -> bool {
        // A junction needs no privilege, unlike a symbolic link.
        std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .is_ok_and(|output| output.status.success())
    }

    #[cfg(unix)]
    fn make_dir_link(target: &Path, link: &Path) -> bool {
        std::os::unix::fs::symlink(target, link).is_ok()
    }
}
