fn main() {
    for name in ["EPIGRAPH_BUILD_ID", "EPIGRAPH_SOURCE_FINGERPRINT"] {
        println!("cargo:rerun-if-env-changed={name}");
        if let Ok(value) = std::env::var(name) { println!("cargo:rustc-env={name}={value}"); }
    }
    let attributes = tauri_build::Attributes::new().plugin(
        "library-share",
        tauri_build::InlinedPlugin::new().commands(&[
            "upload_card",
            "fetch_share_payload",
            "take_pending_import_link",
        ]),
    );
    tauri_build::try_build(attributes).expect("failed to build the Tauri application");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        embed_syncd_version_resource();
    }
}

fn embed_syncd_version_resource() {
    let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let rc_path = out_dir.join("epigraph-syncd.rc");
    let res_path = out_dir.join("epigraph-syncd.res");
    let version = std::env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.0.0".to_string());
    let mut parts = version.split('.').map(|p| p.parse::<u16>().unwrap_or(0));
    let (v1, v2, v3, v4) = (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    );
    let rc_content = format!(
        r#"1 VERSIONINFO
FILEVERSION {v1},{v2},{v3},{v4}
PRODUCTVERSION {v1},{v2},{v3},{v4}
FILEOS 0x40004
FILETYPE 0x1
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "FileDescription", "Epigraph Core\0"
      VALUE "FileVersion", "{version}\0"
      VALUE "InternalName", "epigraph-syncd\0"
      VALUE "OriginalFilename", "epigraph-syncd.exe\0"
      VALUE "ProductName", "Epigraph\0"
      VALUE "ProductVersion", "{version}\0"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x0409, 1200
  END
END
"#
    );
    std::fs::write(&rc_path, rc_content).expect("write epigraph-syncd.rc");

    let rc_exe = find_rc_exe().expect("Windows SDK rc.exe not found");
    let status = std::process::Command::new(rc_exe)
        .args(["/nologo", "/fo"])
        .arg(&res_path)
        .arg(&rc_path)
        .status()
        .expect("run rc.exe");
    assert!(status.success(), "rc.exe failed with {status}");
    println!("cargo:rustc-link-arg-bin=epigraph-syncd={}", res_path.display());
}

fn find_rc_exe() -> Option<std::path::PathBuf> {
    if let Ok(path) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path) {
            let candidate = dir.join("rc.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    let kits_bin = std::path::Path::new(r"C:\Program Files (x86)\Windows Kits\10\bin");
    if let Ok(entries) = std::fs::read_dir(kits_bin) {
        let mut versions: Vec<std::path::PathBuf> = entries
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.is_dir())
            .collect();
        versions.sort();
        for ver in versions.into_iter().rev() {
            let candidate = ver.join("x64").join("rc.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}
