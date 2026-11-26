// Embeds the "Epigraph Core" VERSIONINFO into epigraph-syncd.exe. This package
// does not use tauri-build, so no second VERSION resource gets linked in.
// The version comes from CARGO_PKG_VERSION, which inherits [workspace.package].
fn main() {
    link_static_vcruntime();
    let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let rc_path = out_dir.join("epigraph-syncd.rc");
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
    embed_resource::compile(&rc_path, embed_resource::NONE)
        .manifest_optional()
        .expect("embed epigraph-syncd version resource");
}

// `tauri build` sets STATIC_VCRUNTIME=true, so tauri-build in the epigraph
// package writes an empty msvcrt.lib and adds its folder to the link search
// path. That search path reaches this binary too, but the matching link
// arguments only apply to epigraph's own targets. Without them the Core links
// against the empty msvcrt.lib and fails (LNK1120). Repeat them here so the
// Core uses the same static C runtime as the desktop app.
fn link_static_vcruntime() {
    println!("cargo:rerun-if-env-changed=STATIC_VCRUNTIME");
    let static_vcruntime = std::env::var("STATIC_VCRUNTIME").as_deref() == Ok("true");
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if !(static_vcruntime && msvc) {
        return;
    }
    for lib in [
        "libvcruntimed.lib",
        "vcruntime.lib",
        "vcruntimed.lib",
        "libcmtd.lib",
        "msvcrt.lib",
        "msvcrtd.lib",
        "libucrt.lib",
        "libucrtd.lib",
    ] {
        println!("cargo:rustc-link-arg=/NODEFAULTLIB:{lib}");
    }
    for lib in ["libcmt.lib", "libvcruntime.lib", "ucrt.lib"] {
        println!("cargo:rustc-link-arg=/DEFAULTLIB:{lib}");
    }
}
