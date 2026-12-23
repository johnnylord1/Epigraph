import type { OpenDialogOptions, SaveDialogOptions } from "@tauri-apps/plugin-dialog";
import { shouldUseMocks } from "./runtime";

export async function openDialog(options?: OpenDialogOptions) {
  if (shouldUseMocks()) {
    return null;
  }
  const { open: tauriOpen } = await import("@tauri-apps/plugin-dialog");
  return tauriOpen(options);
}

export async function saveDialog(options?: SaveDialogOptions) {
  if (shouldUseMocks()) {
    return null;
  }
  const { save: tauriSave } = await import("@tauri-apps/plugin-dialog");
  return tauriSave(options);
}
