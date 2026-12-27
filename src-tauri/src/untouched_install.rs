//! Knows a brand-new install from the disk alone.
//!
//! First-run setup opens only over an empty app, and asking the local server for that meant
//! waiting for its very first start, which is the slowest one. Before anything of this launch
//! writes to the disk, a built-in profile with no file at all is known to be empty. Any file, an
//! unreadable folder or older data still to be carried over leaves the answer to the server.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use walkdir::WalkDir;

/// The built-in profiles that had nothing on disk when the app started.
pub(crate) struct UntouchedInstall(Mutex<Vec<&'static str>>);

impl UntouchedInstall {
    /// Looks at the disk now; must run before the server, the Core or a migration can write.
    pub(crate) fn capture(
        profile_roots: &[(&'static str, PathBuf)],
        shared_roots: &[PathBuf],
        has_legacy_storage: bool,
    ) -> Self {
        let untouched = if has_legacy_storage || !shared_roots.iter().all(|root| holds_no_files(root)) {
            Vec::new()
        } else {
            profile_roots
                .iter()
                .filter(|(_, root)| holds_no_files(root))
                .map(|(key, _)| *key)
                .collect()
        };
        Self(Mutex::new(untouched))
    }

    /// Answers once per process: a page loaded again later may already have written something.
    pub(crate) fn take(&self) -> Vec<&'static str> {
        std::mem::take(&mut *self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner()))
    }
}

fn holds_no_files(root: &Path) -> bool {
    match root.try_exists() {
        Ok(false) => return true,
        Ok(true) => {}
        Err(_) => return false,
    }
    WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .all(|entry| entry.is_ok_and(|entry| entry.file_type().is_dir()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn capture(main: &Path, shared: &Path, legacy: bool) -> UntouchedInstall {
        UntouchedInstall::capture(&[("main", main.to_path_buf())], &[shared.to_path_buf()], legacy)
    }

    #[test]
    fn missing_or_empty_folders_are_a_new_install_and_answer_once() {
        let base = tempfile::tempdir().unwrap();
        let main = base.path().join("main");
        let shared = base.path().join("shared");
        std::fs::create_dir_all(shared.join("books")).unwrap();
        let untouched = capture(&main, &shared, false);
        assert_eq!(untouched.take(), vec!["main"]);
        assert!(untouched.take().is_empty());
    }

    #[test]
    fn any_file_or_older_data_leaves_the_answer_to_the_server() {
        let base = tempfile::tempdir().unwrap();
        let main = base.path().join("main");
        let shared = base.path().join("shared");
        assert!(capture(&main, &shared, true).take().is_empty());

        std::fs::create_dir_all(main.join("novels")).unwrap();
        std::fs::write(main.join("novels/library-state.json"), "{}").unwrap();
        assert!(capture(&main, &shared, false).take().is_empty());

        let other = base.path().join("other");
        std::fs::create_dir_all(shared.join("books")).unwrap();
        std::fs::write(shared.join("books/library-state.json"), "{}").unwrap();
        assert!(capture(&other, &shared, false).take().is_empty());
    }
}
