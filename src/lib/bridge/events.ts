import {
  emitTo as tauriEmitTo,
  listen as tauriListen,
  type EventCallback,
  type Options,
  type UnlistenFn,
} from "@tauri-apps/api/event";
import { shouldUseMocks } from "./runtime";

export type { EventCallback, Options, UnlistenFn };

export function listen<T>(
  event: string,
  handler: EventCallback<T>,
  options?: Options,
): Promise<UnlistenFn> {
  if (shouldUseMocks()) {
    return Promise.resolve(() => {});
  }
  return tauriListen<T>(event, handler, options);
}

export function emitTo(
  target: string,
  event: string,
  payload?: unknown,
): Promise<void> {
  if (shouldUseMocks()) {
    return Promise.resolve();
  }
  return tauriEmitTo(target, event, payload);
}
