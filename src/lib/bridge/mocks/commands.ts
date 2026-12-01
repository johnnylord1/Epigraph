import type { InvokeArgs } from "@tauri-apps/api/core";

export async function mockInvoke<T>(cmd: string, _args?: InvokeArgs): Promise<T> {
  throw new Error(`Mock invoke not yet implemented for command: ${cmd}`);
}
