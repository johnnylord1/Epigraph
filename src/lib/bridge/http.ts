import { fetch as tauriNativeFetch } from "@tauri-apps/plugin-http";
import { shouldUseMocks } from "./runtime";

let mockHttp: Promise<typeof import("./mocks/http")> | null = null;

export async function tauriFetch(input: URL | Request | string, init?: RequestInit): Promise<Response> {
  if (shouldUseMocks()) {
    const { mockFetch } = await (mockHttp ??= import("./mocks/http"));
    return mockFetch(input, init);
  }
  // Static import: a per-call dynamic import adds a module-loader hop that fake timers cannot flush.
  return tauriNativeFetch(input, init);
}

export async function serverFetch(input: URL | Request | string, init?: RequestInit): Promise<Response> {
  if (shouldUseMocks()) {
    const { mockFetch } = await (mockHttp ??= import("./mocks/http"));
    return mockFetch(input, init);
  }
  return fetch(input, init);
}

export function openServerSocket(url: string, protocols?: string | string[]): WebSocket {
  if (shouldUseMocks()) {
    const noop = () => {};
    return {
      readyState: 1,
      send: noop,
      close: noop,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: () => false,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
    } as unknown as WebSocket;
  }
  return protocols !== undefined ? new WebSocket(url, protocols) : new WebSocket(url);
}
