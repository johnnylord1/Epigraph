import {
  convertFileSrc as tauriConvertFileSrc,
  invoke as tauriInvoke,
  type InvokeArgs,
  type InvokeOptions,
} from "@tauri-apps/api/core";
import { shouldUseMocks } from "./runtime";

export function convertFileSrc(filePath: string, protocol?: string): string {
  if (shouldUseMocks()) {
    return filePath;
  }
  return tauriConvertFileSrc(filePath, protocol);
}

// Application commands are accepted only from the main webview. A detached reader window installs a relay
// here so the few commands its reader needs travel through the main window instead. The relay returns null
// for a command it does not handle, which then goes to Tauri as usual.
export type InvokeRelay = (cmd: string, args: InvokeArgs | undefined) => Promise<unknown> | null;

let relay: InvokeRelay | null = null;
let mockCommands: Promise<typeof import("./mocks/commands")> | null = null;

export function setInvokeRelay(next: InvokeRelay | null) {
  relay = next;
}

export function invoke<T>(cmd: string, ...rest: [args?: InvokeArgs, options?: InvokeOptions]): Promise<T> {
  const relayed = relay?.(cmd, rest[0]);
  if (relayed) return relayed as Promise<T>;
  if (shouldUseMocks()) {
    mockCommands ??= import("./mocks/commands");
    return mockCommands.then(({ mockInvoke }) => mockInvoke<T>(cmd, rest[0]));
  }
  return tauriInvoke<T>(cmd, ...rest);
}
