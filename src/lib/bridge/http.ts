import { fetch as tauriNativeFetch } from "@tauri-apps/plugin-http";
import { shouldUseMocks } from "./runtime";

export function tauriFetch(input: URL | Request | string, init?: RequestInit): Promise<Response> {
  if (shouldUseMocks()) {
    return import("./mocks/http").then(({ mockFetch }) => mockFetch(input, init));
  }
  return tauriNativeFetch(input, init);
}
