import { join as tauriJoin } from "@tauri-apps/api/path";
import { shouldUseMocks } from "./runtime";

export function join(...paths: string[]): Promise<string> {
  if (shouldUseMocks()) {
    return Promise.resolve(paths.join("/").replace(/\/+/g, "/"));
  }
  return tauriJoin(...paths);
}
