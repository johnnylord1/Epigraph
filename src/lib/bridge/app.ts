import { getVersion as tauriGetVersion } from "@tauri-apps/api/app";
import { shouldUseMocks } from "./runtime";

export function getVersion(): Promise<string> {
  if (shouldUseMocks()) {
    return Promise.resolve("1.0.2-mock");
  }
  return tauriGetVersion();
}
