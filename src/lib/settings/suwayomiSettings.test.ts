import { describe, expect, it, vi } from "vitest";
import {
  applyExplicitSuwayomiSettings,
  readDownloadsAtOnce,
  writeDownloadsAtOnce,
  readSuwayomiSettings,
  writeSuwayomiSetting,
  type SuwayomiSettingsExecutor,
} from "./suwayomiSettings";

describe("Suwayomi-owned app settings", () => {
  it("reads each server field independently for truthful unset UI values", async () => {
    const execute = vi.fn(async (query: string, _variables?: Record<string, unknown>) => {
      if (query.includes("downloadAsCbz")) return { settings: { downloadAsCbz: true } };
      if (query.includes("autoDownloadNewChapters")) throw new Error("field not supported");
      return { settings: { backupInterval: 7 } };
    });

    await expect(readSuwayomiSettings(execute as SuwayomiSettingsExecutor)).resolves.toEqual({
      saveChaptersAsCbz: { status: "available", value: true },
      downloadNewChapters: { status: "failed" },
      autoBackupSchedule: { status: "available", value: 7 },
    });
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("leaves the server alone for the legacy wifi value", async () => {
    const execute = vi.fn(async () => ({ settings: { autoDownloadNewChapters: true } }));
    const results = await applyExplicitSuwayomiSettings(execute, {
      saveChaptersAsCbz: undefined,
      downloadNewChapters: "wifi",
      autoBackupSchedule: undefined,
    });
    expect(results.downloadNewChapters.status).toBe("unset");
    expect(execute).not.toHaveBeenCalled();
  });

  it("writes one mapped field", async () => {
    const execute = vi.fn(async (_query: string, _variables?: Record<string, unknown>) => ({}));

    await expect(writeSuwayomiSetting(execute, "downloadNewChapters", "never")).resolves.toBe(true);

    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining("autoDownloadNewChapters: $value"),
      { value: false },
    );
    expect(execute.mock.calls[0][0]).not.toContain("downloadAsCbz");
    expect(execute.mock.calls[0][0]).not.toContain("backupInterval");
  });

  it("maps backup schedules to days and leaves unset values alone", async () => {
    const execute = vi.fn(async (_query: string, _variables?: Record<string, unknown>) => ({}));
    await writeSuwayomiSetting(execute, "autoBackupSchedule", "off");
    await writeSuwayomiSetting(execute, "autoBackupSchedule", "daily");
    await writeSuwayomiSetting(execute, "autoBackupSchedule", "weekly");

    expect(execute.mock.calls.map(([, variables]) => variables)).toEqual([
      { value: 0 },
      { value: 1 },
      { value: 7 },
    ]);
    execute.mockClear();
    const results = await applyExplicitSuwayomiSettings(execute, {
      saveChaptersAsCbz: undefined,
      downloadNewChapters: undefined,
      autoBackupSchedule: undefined,
    });
    expect(execute).not.toHaveBeenCalled();
    expect(Object.values(results).every((result) => result.status === "unset")).toBe(true);
  });

  it("updates only differing explicit values and continues when a field is unsupported", async () => {
    const execute = vi.fn(async (query: string, _variables?: Record<string, unknown>) => {
      if (query.includes("downloadAsCbz")) return { settings: { downloadAsCbz: true } };
      if (query.includes("autoDownloadNewChapters")) throw new Error("field not supported");
      if (query.startsWith("query")) return { settings: { backupInterval: 0 } };
      return {};
    });

    const result = await applyExplicitSuwayomiSettings(execute as SuwayomiSettingsExecutor, {
      saveChaptersAsCbz: true,
      downloadNewChapters: "always",
      autoBackupSchedule: "weekly",
    });

    expect(result).toEqual({
      saveChaptersAsCbz: { status: "unchanged" },
      downloadNewChapters: { status: "failed" },
      autoBackupSchedule: { status: "updated" },
    });
    expect(execute.mock.calls.filter(([query]) => query.startsWith("mutation"))).toEqual([
      [expect.stringContaining("backupInterval: $value"), { value: 7 }],
    ]);
  });

  it("does not write after the active profile or server changes", async () => {
    let current = true;
    const execute = vi.fn(async (query: string, _variables?: Record<string, unknown>) => {
      current = false;
      return query.startsWith("query") ? { settings: { downloadAsCbz: false } } : {};
    });
    const result = await applyExplicitSuwayomiSettings(execute, {
      saveChaptersAsCbz: true,
      downloadNewChapters: undefined,
      autoBackupSchedule: undefined,
    }, () => current);
    expect(result.saveChaptersAsCbz.status).toBe("target-changed");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0]).toContain("query");
  });
});

describe("Downloads at once", () => {
  it("reads the server's parallel sources and hides on a server without the field", async () => {
    await expect(readDownloadsAtOnce(async () => ({ settings: { maxSourcesInParallel: 6 } }))).resolves.toEqual({ status: "available", value: 6 });
    await expect(readDownloadsAtOnce(async () => ({ settings: {} }))).resolves.toEqual({ status: "unavailable" });
    await expect(readDownloadsAtOnce(async () => { throw new Error("offline"); })).resolves.toEqual({ status: "failed" });
  });

  it("writes within the server's 1 to 20 range", async () => {
    const execute = vi.fn(async (_query: string, _variables?: Record<string, unknown>) => ({}));
    await expect(writeDownloadsAtOnce(execute, 3)).resolves.toBe(3);
    await expect(writeDownloadsAtOnce(execute, 40)).resolves.toBe(20);
    await expect(writeDownloadsAtOnce(execute, 0)).resolves.toBe(1);
    expect(execute.mock.calls.map((call) => call[1])).toEqual([{ value: 3 }, { value: 20 }, { value: 1 }]);
    expect(execute.mock.calls[0][0]).toContain("maxSourcesInParallel: $value");
  });
});
