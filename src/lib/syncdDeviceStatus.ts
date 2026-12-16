import { formatRelativeTime } from "./i18n/format";
import { translate } from "./i18n/runtime";
import type { SyncdPairedDeviceView } from "./syncdDesktop";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export interface SyncdDeviceStatus {
  tone: "ok" | "warn" | "danger" | "off";
  /** Short text for a device row: "Synced just now", "Last seen 3 days ago", "Inactive". */
  row: string;
  /** The same status under a dialog title: "Connected", "Inactive · unused for 41 days". */
  detail: string;
  inactive: boolean;
  unusedDays: number;
}

/** A relative time that reads inside a sentence: "Last sync just now", not "Last sync Just now". */
export function syncdWhen(atMs: number, now = Date.now()): string {
  return now - atMs < MINUTE_MS ? translate("time.justNow").toLocaleLowerCase() : formatRelativeTime(atMs, now);
}

/** What the last contact with a paired device says about it. Access stops after 30 unused days. */
export function syncdDeviceStatus(device: SyncdPairedDeviceView, paused = false, now = Date.now()): SyncdDeviceStatus {
  const age = device.lastSeenAtMs == null ? null : Math.max(0, now - device.lastSeenAtMs);
  const unusedDays = age === null ? 30 : Math.floor(age / DAY_MS);
  const inactive = device.inactive || (age !== null && unusedDays >= 30);
  const base = { inactive, unusedDays };
  if (inactive) {
    return { ...base, tone: "danger", row: translate("syncd_modal_pairedDeviceInactive"), detail: translate("syncd_live_inactive", { count: unusedDays }) };
  }
  if (paused) {
    const label = translate("syncd_pane_paused");
    return { ...base, tone: "off", row: label, detail: label };
  }
  if (age === null) {
    const label = translate("syncd_pane_paired");
    return { ...base, tone: "ok", row: label, detail: label };
  }
  if (age < 10 * MINUTE_MS) {
    return { ...base, tone: "ok", row: translate("syncd_pane_syncedNow"), detail: translate("syncd_live_connected") };
  }
  const when = syncdWhen(device.lastSeenAtMs!, now);
  const lastSeen = translate("syncd_pane_lastSeen", { when });
  return age > DAY_MS
    ? { ...base, tone: "warn", row: lastSeen, detail: lastSeen }
    : { ...base, tone: "ok", row: translate("syncd_pane_synced", { when }), detail: lastSeen };
}

export function syncdPlatformLabel(platform: string | null | undefined): string {
  const value = platform?.trim() ?? "";
  const known: Record<string, string> = { android: "Android", ios: "iOS", windows: "Windows", macos: "macOS", linux: "Linux" };
  if (value.toLowerCase() === "desktop") return translate("syncd_pane_desktop");
  return known[value.toLowerCase()] ?? value;
}
