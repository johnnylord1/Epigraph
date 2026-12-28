import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { loadKeepReachable, saveKeepReachable } from "./keepReachable";

const globals = globalThis as unknown as { window?: Record<string, unknown> };

describe("keep reachable preference", () => {
  beforeEach(() => {
    invoke.mockReset();
    (globals.window ??= {}).__TAURI_INTERNALS__ = {};
  });

  afterEach(() => {
    delete (globals.window as Record<string, unknown>).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it("loads the stored preference from the desktop runtime", async () => {
    invoke.mockResolvedValue(true);
    await expect(loadKeepReachable()).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith("get_keep_reachable");
  });

  it("defaults to OFF when the read fails", async () => {
    invoke.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(loadKeepReachable()).resolves.toBe(false);
  });

  it("defaults to OFF outside the desktop runtime without invoking", async () => {
    delete (globals.window as Record<string, unknown>).__TAURI_INTERNALS__;
    await expect(loadKeepReachable()).resolves.toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("sends the new value and rejects when the command fails", async () => {
    invoke.mockResolvedValueOnce(undefined);
    await saveKeepReachable(true);
    expect(invoke).toHaveBeenCalledWith("set_keep_reachable", { enabled: true });

    invoke.mockRejectedValueOnce(new Error("registry denied"));
    await expect(saveKeepReachable(false)).rejects.toThrow("registry denied");
  });
});
