import { formatRelativeTime } from "./i18n/format";
import { translate } from "./i18n/runtime";
import type { PersistedSyncSessionView, SyncdPairedDeviceView, SyncdReplicationSnapshot, SyncdSessionCatalog } from "./syncdDesktop";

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

/** A computer this one joined: here it is the client, so the other one is not among the paired devices. */
export interface SyncdJoinedStatus extends SyncdDeviceStatus {
  /** What the status means and what happens next; empty when all is well. */
  hint: string;
  /** The other computer no longer accepts this one. */
  reauth: boolean;
}

export function syncdJoinedName(session: PersistedSyncSessionView): string {
  if (session.remoteDeviceName) return session.remoteDeviceName;
  try {
    return new URL(session.canonicalOrigin).host;
  } catch {
    return session.canonicalOrigin;
  }
}

/** A joined computer's status, from the worker that syncs this one with it. */
export function syncdJoinedStatus(session: PersistedSyncSessionView, replication: SyncdReplicationSnapshot | null, paused = replication?.paused ?? false): SyncdJoinedStatus {
  const replicating = replication?.activeSessionKey === session.sessionKey;
  const status = replicating ? replication?.replicationStatus : session.replicationStatus;
  const say = (tone: SyncdDeviceStatus["tone"], row: string, hint = "", reauth = false): SyncdJoinedStatus =>
    ({ tone, row, detail: row, hint, reauth, inactive: reauth, unusedDays: 0 });
  if (paused) return say("off", translate("syncd_pane_paused"));
  if (status === "live") return { ...say("ok", translate("syncd_pane_syncedNow")), detail: translate("syncd_live_connected") };
  if (status === "needs_reauth") return say("danger", translate("syncd_status_needs_reauth"), translate("syncd_pane_joinedReauthHint"), true);
  if (status === "offline") return say("warn", translate("syncd_status_unreachable"), translate("syncd_pane_joinedOfflineHint"));
  if (status === "degraded") {
    return /\b426\b|upgrade required/i.test(replication?.lastError ?? "")
      ? say("warn", translate("syncd_pane_joinedUpdate"), translate("syncd_pane_joinedUpdateHint"))
      : say("warn", translate("syncd_status_degraded"), translate("syncd_pane_joinedRetryHint"));
  }
  return say("ok", translate(replicating ? "syncd_status_connecting" : "syncd_pane_paired"));
}

/** The computer this one joined, shaped as a paired device for the title bar and Sync details. */
export function syncdJoinedDevice(catalog: SyncdSessionCatalog | null): { device: SyncdPairedDeviceView; status: SyncdJoinedStatus } | null {
  if (!catalog?.sessions.length) return null;
  const session = catalog.sessions.find((candidate) => candidate.sessionKey === catalog.activeSessionKey) ?? catalog.sessions[0];
  const status = syncdJoinedStatus(session, catalog.replication);
  return {
    status,
    device: {
      deviceId: session.sessionKey,
      deviceName: syncdJoinedName(session),
      platform: "desktop",
      profileId: session.localProfileId,
      grantedScopes: [],
      lastSeenAtMs: catalog.replication.lastConnectedAtMs,
      inactive: status.reauth,
    },
  };
}

/**
 * When this computer was last in step with another: a live connection to the one it joined is in step now,
 * and a device that joined this one was in step at its last contact.
 */
export function syncdLastSyncAtMs(replication: SyncdReplicationSnapshot | null, devices: readonly SyncdPairedDeviceView[] = [], now = Date.now()): number | null {
  if (replication?.replicationStatus === "live" && !replication.paused) return now;
  const last = Math.max(replication?.lastAppliedAtMs ?? replication?.lastConnectedAtMs ?? 0, ...devices.map((device) => device.lastSeenAtMs ?? 0));
  return last || null;
}

export function syncdPlatformLabel(platform: string | null | undefined): string {
  const value = platform?.trim() ?? "";
  const known: Record<string, string> = { android: "Android", ios: "iOS", windows: "Windows", macos: "macOS", linux: "Linux" };
  if (value.toLowerCase() === "desktop") return translate("syncd_pane_desktop");
  return known[value.toLowerCase()] ?? value;
}
