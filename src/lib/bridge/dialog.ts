import {
  open as tauriOpen,
  save as tauriSave,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from "@tauri-apps/plugin-dialog";
import { shouldUseMocks } from "./runtime";

export function openDialog(options?: OpenDialogOptions) {
  if (shouldUseMocks()) {
    return Promise.resolve(null);
  }
  return tauriOpen(options);
}

export function saveDialog(options?: SaveDialogOptions) {
  if (shouldUseMocks()) {
    return Promise.resolve(null);
  }
  return tauriSave(options);
}
