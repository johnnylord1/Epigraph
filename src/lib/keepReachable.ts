import { invoke } from "@tauri-apps/api/core";

function hasDesktopRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Reads the on-disk "keep reachable from phone" preference. Defaults to OFF. */
export async function loadKeepReachable(): Promise<boolean> {
  if (!hasDesktopRuntime()) return false;
  try {
    return await invoke<boolean>("get_keep_reachable");
  } catch (error) {
    console.warn("Keep-reachable preference unavailable:", error);
    return false;
  }
}

/** Persists the preference and reconciles the sign-in entry. Rejects on failure. */
export async function saveKeepReachable(enabled: boolean): Promise<void> {
  if (!hasDesktopRuntime()) return;
  await invoke("set_keep_reachable", { enabled });
}
