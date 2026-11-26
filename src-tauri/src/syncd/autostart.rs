use std::path::{Path, PathBuf};

use anyhow::{bail, Context};
use serde::{Deserialize, Serialize};

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE: &str = "Epigraph Core";
const LEGACY_RUN_VALUE: &str = "Aethon Core";
const PREFERENCE_FILE: &str = "autostart-preference.json";

pub fn install(executable: &Path) -> anyhow::Result<()> {
    #[cfg(not(windows))]
    {
        let _ = executable;
        bail!("Epigraph Core autostart is currently supported only on Windows");
    }

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
        use winreg::RegKey;

        let command = autostart_command(executable)?;
        let current_user = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = current_user
            .create_subkey_with_flags(RUN_KEY, KEY_READ | KEY_WRITE)
            .context("failed to open current-user Run registry key")?;
        key.set_value(RUN_VALUE, &command)
            .context("failed to register Epigraph Core current-user autostart")?;
        let persisted: String = key
            .get_value(RUN_VALUE)
            .context("failed to verify Epigraph Core autostart registration")?;
        if persisted != command {
            bail!("Epigraph Core autostart registry verification failed");
        }
        let legacy_executable = executable.with_file_name("aethon-syncd.exe");
        if let Ok(legacy_command) = key.get_value::<String, _>(LEGACY_RUN_VALUE) {
            if registered_command_targets(&legacy_command, &legacy_executable)
                || legacy_command_targets_aethon(&legacy_command)
            {
                let _ = key.delete_value(LEGACY_RUN_VALUE);
            }
        }
        Ok(())
    }
}

pub fn remove(executable: &Path) -> anyhow::Result<bool> {
    remove_inner(executable, false)
}

/// `tolerate_foreign` leaves a canonical entry that targets another install in place
/// instead of failing, so reconcile never clobbers a different Epigraph Core.
fn remove_inner(executable: &Path, tolerate_foreign: bool) -> anyhow::Result<bool> {
    #[cfg(not(windows))]
    {
        let _ = executable;
        bail!("Epigraph Core autostart is currently supported only on Windows");
    }

    #[cfg(windows)]
    {
        use std::io::ErrorKind;
        use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
        use winreg::RegKey;

        let current_user = RegKey::predef(HKEY_CURRENT_USER);
        let key = match current_user.open_subkey_with_flags(RUN_KEY, KEY_READ | KEY_WRITE) {
            Ok(key) => key,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
            Err(error) => {
                return Err(error).context("failed to open current-user Run registry key")
            }
        };
        let mut removed = false;
        match key.get_value::<String, _>(RUN_VALUE) {
            Ok(existing) => {
                if registered_command_targets(&existing, executable) {
                    key.delete_value(RUN_VALUE)
                        .context("failed to remove Epigraph Core autostart registration")?;
                    removed = true;
                } else if !tolerate_foreign {
                    bail!("refusing to remove Epigraph Core autostart because it targets another executable");
                }
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => {
                return Err(error).context("failed to read Epigraph Core autostart registration")
            }
        }
        let legacy_executable = executable.with_file_name("aethon-syncd.exe");
        if let Ok(existing) = key.get_value::<String, _>(LEGACY_RUN_VALUE) {
            if registered_command_targets(&existing, &legacy_executable)
                || legacy_command_targets_aethon(&existing)
            {
                key.delete_value(LEGACY_RUN_VALUE)
                    .context("failed to remove legacy Core autostart registration")?;
                removed = true;
            }
        }
        Ok(removed)
    }
}

pub fn is_registered(executable: &Path) -> anyhow::Result<bool> {
    #[cfg(not(windows))]
    {
        let _ = executable;
        Ok(false)
    }

    #[cfg(windows)]
    {
        use std::io::ErrorKind;
        use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
        use winreg::RegKey;

        let current_user = RegKey::predef(HKEY_CURRENT_USER);
        let key = match current_user.open_subkey_with_flags(RUN_KEY, KEY_READ) {
            Ok(key) => key,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
            Err(error) => {
                return Err(error).context("failed to open current-user Run registry key")
            }
        };
        let canonical = key
            .get_value::<String, _>(RUN_VALUE)
            .map(|existing| registered_command_targets(&existing, executable))
            .unwrap_or(false);
        let legacy_executable = executable.with_file_name("aethon-syncd.exe");
        let legacy = key
            .get_value::<String, _>(LEGACY_RUN_VALUE)
            .map(|existing| {
                registered_command_targets(&existing, &legacy_executable)
                    || legacy_command_targets_aethon(&existing)
            })
            .unwrap_or(false);
        Ok(canonical || legacy)
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct AutostartPreference {
    keep_reachable: bool,
}

/// Opt-in preference: keep Epigraph Core registered for login. A missing or unreadable
/// file means off, so a damaged preference never silently enables autostart.
pub fn keep_reachable(data_dir: &Path) -> bool {
    std::fs::read(data_dir.join(PREFERENCE_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<AutostartPreference>(&bytes).ok())
        .is_some_and(|preference| preference.keep_reachable)
}

pub fn write_keep_reachable(data_dir: &Path, enabled: bool) -> anyhow::Result<()> {
    std::fs::create_dir_all(data_dir).context("failed to create Epigraph Core data directory")?;
    let body = serde_json::to_vec_pretty(&AutostartPreference {
        keep_reachable: enabled,
    })
    .context("failed to encode autostart preference")?;
    let path: PathBuf = data_dir.join(PREFERENCE_FILE);
    let temp = data_dir.join(format!("{PREFERENCE_FILE}.tmp"));
    if let Err(error) = write_then_replace(&temp, &path, &body) {
        let _ = std::fs::remove_file(&temp);
        return Err(error).context("failed to save autostart preference");
    }
    Ok(())
}

fn write_then_replace(temp: &Path, path: &Path, body: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut file = std::fs::File::create(temp)?;
    file.write_all(body)?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(temp, path)
}

/// The Run entry starts `serve --lan` with no data directory, so at sign-in it always serves
/// the user's real profile. Only a Core or desktop using that profile may change the entry.
/// Test, automation and dev profiles (`--local-app-data-dir`, `EPIGRAPH_SYNCD_DATA_DIR`, debug
/// builds) keep only their preference file and never touch the installed app's entry. The
/// real folder comes from the Known Folder API, because `--local-app-data-dir` rewrites the
/// `LOCALAPPDATA` variable of the process.
fn owns_sign_in_entry(data_dir: &Path) -> bool {
    dirs::data_local_dir()
        .map(|root| same_directory(&root.join("Epigraph").join("syncd"), data_dir))
        .unwrap_or(false)
}

fn same_directory(left: &Path, right: &Path) -> bool {
    fn normalized(path: &Path) -> String {
        let raw = path.to_string_lossy().replace('/', "\\");
        let raw = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
        let trimmed = raw.trim_end_matches('\\');
        if cfg!(windows) {
            trimmed.to_lowercase()
        } else {
            trimmed.to_string()
        }
    }
    normalized(left) == normalized(right)
}

/// Make the Run entry match the preference. Idempotent. Only this install's canonical
/// entry and the legacy Aethon entry are touched; another install's entry is left alone
/// when the preference is off. A profile other than the sign-in one never touches the
/// registry. Returns whether this install is registered after reconciling.
pub fn reconcile(executable: &Path, data_dir: &Path) -> anyhow::Result<bool> {
    reconcile_entry(executable, data_dir, owns_sign_in_entry(data_dir))
}

fn reconcile_entry(executable: &Path, data_dir: &Path, owns_entry: bool) -> anyhow::Result<bool> {
    if !owns_entry {
        return Ok(false);
    }
    if keep_reachable(data_dir) {
        install(executable)?;
        Ok(true)
    } else {
        remove_inner(executable, true)?;
        Ok(false)
    }
}

/// Saves the preference and makes the Run entry match it. When the entry cannot be made to
/// match, the previous preference is written back, so the switch never claims a state the
/// registry does not have.
pub fn set_keep_reachable(executable: &Path, data_dir: &Path, enabled: bool) -> anyhow::Result<()> {
    set_keep_reachable_entry(executable, data_dir, enabled, owns_sign_in_entry(data_dir))
}

fn set_keep_reachable_entry(
    executable: &Path,
    data_dir: &Path,
    enabled: bool,
    owns_entry: bool,
) -> anyhow::Result<()> {
    let previous = keep_reachable(data_dir);
    write_keep_reachable(data_dir, enabled)?;
    if let Err(error) = reconcile_entry(executable, data_dir, owns_entry) {
        return Err(match write_keep_reachable(data_dir, previous) {
            Ok(()) => error.context("could not update Epigraph Core sign-in startup; the previous setting was kept"),
            Err(restore) => error.context(format!(
                "could not update Epigraph Core sign-in startup, and the previous setting could not be restored ({restore:#})"
            )),
        });
    }
    Ok(())
}

fn autostart_command(executable: &Path) -> anyhow::Result<String> {
    let raw_path = executable.to_string_lossy();
    #[cfg(windows)]
    let raw = raw_path
        .strip_prefix(r"\\?\UNC\")
        .map(|path| format!(r"\\{path}"))
        .unwrap_or_else(|| {
            raw_path
                .strip_prefix(r"\\?\")
                .unwrap_or(&raw_path)
                .to_string()
        });
    #[cfg(not(windows))]
    let raw = raw_path.to_string();
    if raw.contains('"') || raw.trim().is_empty() || !executable.is_absolute() {
        bail!("Epigraph Core executable path cannot be registered safely");
    }
    Ok(format!("\"{raw}\" serve --lan"))
}

fn registered_command_targets(command: &str, executable: &Path) -> bool {
    let Ok(expected) = autostart_command(executable) else {
        return false;
    };
    #[cfg(windows)]
    {
        command.eq_ignore_ascii_case(&expected)
    }
    #[cfg(not(windows))]
    {
        command == expected
    }
}

/// Recognize the old product-wide autostart entry during a rebrand migration.
///
/// The legacy entry can point at a separate `%LOCALAPPDATA%\\Aethon` install,
/// so checking only for a sibling binary beside the new executable leaves the
/// old Core running at login.  Keep the match deliberately narrow: only a
/// quoted/unquoted `aethon-syncd.exe` directly inside an `Aethon` directory is
/// eligible for removal.
fn legacy_command_targets_aethon(command: &str) -> bool {
    let trimmed = command.trim();
    let raw_path = if let Some(rest) = trimmed.strip_prefix('"') {
        rest.split_once('"').map(|(path, _)| path)
    } else {
        trimmed.split_whitespace().next()
    };
    let Some(raw_path) = raw_path else {
        return false;
    };
    let path = Path::new(raw_path);
    let is_local_app_data = raw_path
        .replace('/', "\\")
        .to_ascii_lowercase()
        .contains("\\appdata\\local\\");
    let is_legacy_binary = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("aethon-syncd.exe"));
    let is_legacy_install = path
        .parent()
        .and_then(|parent| parent.file_name())
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("Aethon"));
    is_local_app_data && is_legacy_binary && is_legacy_install
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autostart_command_is_quoted_and_uses_lan_serve_mode() {
        let executable =
            Path::new(r"C:\Users\Epigraph User\AppData\Local\Epigraph\epigraph-syncd.exe");
        assert_eq!(
            autostart_command(executable).unwrap(),
            r#""C:\Users\Epigraph User\AppData\Local\Epigraph\epigraph-syncd.exe" serve --lan"#
        );
        assert!(registered_command_targets(
            r#""C:\Users\Epigraph User\AppData\Local\Epigraph\epigraph-syncd.exe" serve --lan"#,
            executable
        ));
    }

    #[test]
    fn autostart_remove_would_not_target_another_install() {
        let current = Path::new(r"C:\Users\me\AppData\Local\Epigraph\epigraph-syncd.exe");
        assert!(!registered_command_targets(
            r#""D:\Portable\Epigraph\epigraph-syncd.exe" serve --lan"#,
            current
        ));
    }

    #[test]
    fn legacy_autostart_command_is_checked_against_the_legacy_sibling_binary() {
        let canonical = Path::new(r"C:\Users\me\AppData\Local\Epigraph\epigraph-syncd.exe");
        let legacy = canonical.with_file_name("aethon-syncd.exe");
        assert!(registered_command_targets(
            r#""C:\Users\me\AppData\Local\Epigraph\aethon-syncd.exe" serve --lan"#,
            &legacy
        ));
        assert!(!registered_command_targets(
            r#""D:\Other\Aethon\aethon-syncd.exe" serve --lan"#,
            &legacy
        ));
    }

    fn temp_data_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "epigraph-autostart-test-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn set_keep_reachable_restores_the_previous_preference_when_the_entry_fails() {
        let dir = temp_data_dir("restore");
        write_keep_reachable(&dir, false).unwrap();
        // A relative executable is rejected before any registry write, so reconcile fails.
        let relative = Path::new("epigraph-syncd.exe");
        assert!(set_keep_reachable_entry(relative, &dir, true, true).is_err());
        assert!(!keep_reachable(&dir));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_test_profile_saves_the_preference_without_touching_the_registry() {
        let dir = temp_data_dir("isolated");
        assert!(!owns_sign_in_entry(&dir));
        // A relative executable fails at the first registry step, so success proves none ran.
        let relative = Path::new("epigraph-syncd.exe");
        set_keep_reachable(relative, &dir, true).unwrap();
        assert!(keep_reachable(&dir));
        assert!(!reconcile(relative, &dir).unwrap());
        set_keep_reachable(relative, &dir, false).unwrap();
        assert!(!keep_reachable(&dir));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_the_real_local_app_data_profile_owns_the_sign_in_entry() {
        let root = dirs::data_local_dir().expect("local app data folder");
        let real = root.join("Epigraph").join("syncd");
        assert!(owns_sign_in_entry(&real));
        assert!(!owns_sign_in_entry(
            &root.join("Epigraph-dev").join("Epigraph").join("syncd")
        ));
        assert!(!owns_sign_in_entry(&root.join("Epigraph")));
        #[cfg(windows)]
        {
            let spelled = format!(
                r"\\?\{}\",
                real.to_string_lossy().to_uppercase().replace('\\', "/")
            );
            assert!(owns_sign_in_entry(Path::new(&spelled)));
        }
    }

    #[test]
    fn keep_reachable_defaults_to_off_and_round_trips_atomically() {
        let dir = temp_data_dir("roundtrip");
        assert!(!keep_reachable(&dir));
        write_keep_reachable(&dir, true).unwrap();
        assert!(keep_reachable(&dir));
        write_keep_reachable(&dir, false).unwrap();
        assert!(!keep_reachable(&dir));
        assert!(!dir.join("autostart-preference.json.tmp").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_or_unrecognized_preference_reads_as_off() {
        let dir = temp_data_dir("corrupt");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(PREFERENCE_FILE), b"{not json").unwrap();
        assert!(!keep_reachable(&dir));
        std::fs::write(dir.join(PREFERENCE_FILE), br#"{"future_field": 1}"#).unwrap();
        assert!(!keep_reachable(&dir));
        std::fs::write(dir.join(PREFERENCE_FILE), br#"{"keep_reachable": true}"#).unwrap();
        assert!(keep_reachable(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn legacy_product_autostart_is_migrated_even_when_it_uses_a_separate_install() {
        assert!(legacy_command_targets_aethon(
            r#""C:\Users\me\AppData\Local\Aethon\aethon-syncd.exe" serve --lan"#
        ));
        assert!(legacy_command_targets_aethon(
            r#""C:\Users\me\AppData\Local\Packages\OpenAI.Codex\LocalCache\Local\Aethon\aethon-syncd.exe" serve --lan"#
        ));
        assert!(!legacy_command_targets_aethon(
            r#""D:\Other\Aethon\aethon-syncd.exe" serve --lan"#
        ));
        assert!(!legacy_command_targets_aethon(
            r#""C:\Users\me\AppData\Local\Epigraph\aethon-syncd.exe" serve --lan"#
        ));
        assert!(!legacy_command_targets_aethon(
            r#""C:\Users\me\AppData\Local\Aethon\aethon.exe" serve --lan"#
        ));
    }

    #[cfg(windows)]
    #[test]
    fn autostart_command_removes_verbatim_windows_prefixes() {
        assert_eq!(
            autostart_command(Path::new(
                r"\\?\C:\Users\Epigraph User\AppData\Local\Epigraph\epigraph-syncd.exe",
            ))
            .unwrap(),
            r#""C:\Users\Epigraph User\AppData\Local\Epigraph\epigraph-syncd.exe" serve --lan"#,
        );
        assert_eq!(
            autostart_command(Path::new(r"\\?\UNC\server\share\epigraph-syncd.exe")).unwrap(),
            r#""\\server\share\epigraph-syncd.exe" serve --lan"#,
        );
    }
}
