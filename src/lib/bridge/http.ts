import { shouldUseMocks } from "./runtime";

export async function tauriFetch(input: URL | Request | string, init?: RequestInit): Promise<Response> {
  if (shouldUseMocks()) {
    const { mockFetch } = await import("./mocks/http");
    return mockFetch(input, init);
  }
  const { fetch: tauriNativeFetch } = await import("@tauri-apps/plugin-http");
  return tauriNativeFetch(input, init);
}

export async function serverFetch(input: URL | Request | string, init?: RequestInit): Promise<Response> {
  if (shouldUseMocks()) {
    const { mockFetch } = await import("./mocks/http");
    return mockFetch(input, init);
  }
  return fetch(input, init);
}
