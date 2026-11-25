#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use epigraph_lib::syncd;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    epigraph_lib::promote_legacy_environment();
    epigraph_lib::migrate_legacy_core_storage();
    syncd::run_command_line().await
}
