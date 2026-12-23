export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function shouldUseMocks(): boolean {
  return !isTauri() && import.meta.env.DEV && import.meta.env.MODE !== "test";
}
