import { open as tauriShellOpen } from "@tauri-apps/plugin-shell";
import { shouldUseMocks } from "./runtime";

export function openExternal(path: string, openWith?: string): Promise<void> {
  if (shouldUseMocks()) {
    if (/^https?:\/\//i.test(path) && typeof window !== "undefined") {
      window.open(path, "_blank", "noopener,noreferrer");
    }
    return Promise.resolve();
  }
  return openWith !== undefined ? tauriShellOpen(path, openWith) : tauriShellOpen(path);
}
