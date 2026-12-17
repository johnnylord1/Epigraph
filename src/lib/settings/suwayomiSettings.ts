import type { Settings } from "../../store/state.svelte";

export type SuwayomiSettingKey = "saveChaptersAsCbz" | "downloadNewChapters" | "autoBackupSchedule";
export interface SuwayomiSettingValues {
  saveChaptersAsCbz: boolean;
  downloadNewChapters: "never" | "always";
  autoBackupSchedule: "off" | "daily" | "weekly";
}

export type SuwayomiSettingRead<T> =
  | { status: "available"; value: T }
  | { status: "unavailable" }
  | { status: "failed" };

export interface SuwayomiSettingsSnapshot {
  saveChaptersAsCbz: SuwayomiSettingRead<boolean>;
  downloadNewChapters: SuwayomiSettingRead<boolean>;
  autoBackupSchedule: SuwayomiSettingRead<number>;
}

export type SuwayomiSettingsExecutor = (
  query: string,
  variables?: Record<string, unknown>,
) => Promise<unknown>;

interface SettingDefinition {
  key: SuwayomiSettingKey;
  field: "downloadAsCbz" | "autoDownloadNewChapters" | "backupInterval";
  kind: "boolean" | "days";
}

const DEFINITIONS: SettingDefinition[] = [
  { key: "saveChaptersAsCbz", field: "downloadAsCbz", kind: "boolean" },
  { key: "downloadNewChapters", field: "autoDownloadNewChapters", kind: "boolean" },
  { key: "autoBackupSchedule", field: "backupInterval", kind: "days" },
];

function queryFor(field: SettingDefinition["field"]): string {
  return `query ReadSuwayomiSetting { settings { ${field} } }`;
}

function mutationFor(definition: SettingDefinition): string {
  const scalar = definition.kind === "boolean" ? "Boolean" : "Int";
  return `mutation SetSuwayomiSetting($value: ${scalar}!) { setSettings(input: { settings: { ${definition.field}: $value } }) { settings { ${definition.field} } } }`;
}

function valueFromAppSetting(key: SuwayomiSettingKey, value: unknown): boolean | number | undefined {
  if (key === "saveChaptersAsCbz") return typeof value === "boolean" ? value : undefined;
  if (key === "downloadNewChapters") {
    if (value === "always") return true;
    if (value === "never") return false;
    // "On Wi-Fi" from older versions never did anything and the server has no such choice: leave the server's own.
    return undefined;
  }
  if (value === "off") return 0;
  if (value === "daily") return 1;
  if (value === "weekly") return 7;
  return undefined;
}

function readValue(data: unknown, definition: SettingDefinition): boolean | number | null {
  if (!data || typeof data !== "object") return null;
  const settings = (data as { settings?: unknown }).settings;
  if (!settings || typeof settings !== "object") return null;
  const value = (settings as Record<string, unknown>)[definition.field];
  if (definition.kind === "boolean") return typeof value === "boolean" ? value : null;
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

async function readOneSetting(
  execute: SuwayomiSettingsExecutor,
  definition: SettingDefinition,
): Promise<SuwayomiSettingRead<boolean | number>> {
  try {
    const data = await execute(queryFor(definition.field));
    const value = readValue(data, definition);
    return value === null ? { status: "unavailable" } : { status: "available", value };
  } catch {
    return { status: "failed" };
  }
}

/** Reads each field independently so an older server can still report the fields it supports. */
export async function readSuwayomiSettings(execute: SuwayomiSettingsExecutor): Promise<SuwayomiSettingsSnapshot> {
  const values = await Promise.all(DEFINITIONS.map((definition) => readOneSetting(execute, definition)));
  return {
    saveChaptersAsCbz: values[0] as SuwayomiSettingRead<boolean>,
    downloadNewChapters: values[1] as SuwayomiSettingRead<boolean>,
    autoBackupSchedule: values[2] as SuwayomiSettingRead<number>,
  };
}

/** Writes exactly one app preference to its matching Suwayomi field. */
export async function writeSuwayomiSetting<K extends SuwayomiSettingKey>(
  execute: SuwayomiSettingsExecutor,
  key: K,
  value: SuwayomiSettingValues[K],
): Promise<boolean> {
  const definition = DEFINITIONS.find((entry) => entry.key === key)!;
  const serverValue = valueFromAppSetting(key, value);
  if (serverValue === undefined) return false;
  await execute(mutationFor(definition), { value: serverValue });
  return true;
}

export interface SuwayomiApplyResult {
  status: "unset" | "unsupported" | "unchanged" | "updated" | "failed" | "target-changed";
}

/** Applies only explicitly selected app values, independently, to the server that raised the ready event. */
export async function applyExplicitSuwayomiSettings(
  execute: SuwayomiSettingsExecutor,
  settings: Pick<Settings, "saveChaptersAsCbz" | "downloadNewChapters" | "autoBackupSchedule">,
  isTargetCurrent: () => boolean = () => true,
): Promise<Record<SuwayomiSettingKey, SuwayomiApplyResult>> {
  const results = await Promise.all(DEFINITIONS.map(async (definition): Promise<SuwayomiApplyResult> => {
    const appValue = settings[definition.key];
    const desired = valueFromAppSetting(definition.key, appValue);
    if (desired === undefined) return { status: "unset" };
    if (!isTargetCurrent()) return { status: "target-changed" };
    try {
      const current = await execute(queryFor(definition.field));
      const currentValue = readValue(current, definition);
      if (currentValue === null) return { status: "unsupported" };
      if (!isTargetCurrent()) return { status: "target-changed" };
      if (currentValue === desired) return { status: "unchanged" };
      await execute(mutationFor(definition), { value: desired });
      return { status: "updated" };
    } catch {
      return { status: "failed" };
    }
  }));
  return {
    saveChaptersAsCbz: results[0],
    downloadNewChapters: results[1],
    autoBackupSchedule: results[2],
  };
}

/* How many sites download (and update) side by side. Suwayomi keeps it in its own config and
   allows 1 to 20; each site still takes its chapters one at a time. The app keeps no copy: the row
   reads and writes the connected server directly. */
export const DOWNLOADS_AT_ONCE_MIN = 1;
export const DOWNLOADS_AT_ONCE_MAX = 20;

export async function readDownloadsAtOnce(execute: SuwayomiSettingsExecutor): Promise<SuwayomiSettingRead<number>> {
  try {
    const data = await execute("query ReadSuwayomiParallel { settings { maxSourcesInParallel } }");
    const value = (data as { settings?: { maxSourcesInParallel?: unknown } } | null)?.settings?.maxSourcesInParallel;
    return typeof value === "number" && Number.isInteger(value) ? { status: "available", value } : { status: "unavailable" };
  } catch {
    return { status: "failed" };
  }
}

export async function writeDownloadsAtOnce(execute: SuwayomiSettingsExecutor, value: number): Promise<number> {
  const next = Math.min(DOWNLOADS_AT_ONCE_MAX, Math.max(DOWNLOADS_AT_ONCE_MIN, Math.round(value)));
  await execute(
    "mutation SetSuwayomiParallel($value: Int!) { setSettings(input: { settings: { maxSourcesInParallel: $value } }) { settings { maxSourcesInParallel } } }",
    { value: next },
  );
  return next;
}
