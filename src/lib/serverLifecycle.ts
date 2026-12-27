import { invoke } from "./bridge";
import type { LibraryUpdateIntensity } from "../store/state.svelte";

export const SERVER_READY_EVENT = "epigraph:server-ready";

const SERVER_READY_NOTIFY_DEBOUNCE_MS = 10_000;
const WAKE_GIVE_UP_MS = 90_000;

let lastReadyNotification: { serverUrl: string; at: number } | null = null;
// Servers already announced since they were last seen down. A wake that finds one of them still answering
// has nothing new to announce: re-announcing made every visit to Browse reload its whole catalog.
const serversKnownReady = new Set<string>();

async function resetManagedSourceRuntimeCache() {
  const { resetManagedSourceRuntime } = await import("./manga/runtime/managed");
  resetManagedSourceRuntime();
}

export type ServerWakeReason =
  | "startup"
  | "manual-library-update"
  | "auto-library-update"
  | "library-category-members"
  | "library-covers"
  | "browse"
  | "downloads"
  | "reader"
  | "series-detail"
  | "backup-restore";

export interface ServerLifecycleInput {
  serverUrl: string | null | undefined;
  binary?: string | null;
  updateIntensity?: LibraryUpdateIntensity | null;
  profileId?: string | null;
  profileLabel?: string | null;
}

export function notifyServerReady(serverUrl: string | null | undefined, force = false) {
  if (!serverUrl || typeof window === "undefined") return;
  serversKnownReady.add(serverUrl);
  const now = Date.now();
  if (
    lastReadyNotification?.serverUrl === serverUrl
    && now - lastReadyNotification.at < SERVER_READY_NOTIFY_DEBOUNCE_MS
    && !force
  ) {
    return;
  }
  lastReadyNotification = { serverUrl, at: now };
  window.dispatchEvent(new CustomEvent(SERVER_READY_EVENT, {
    detail: {
      serverUrl,
      at: now,
    },
  }));
}

/** A server that is starting is asked often, so the app joins it as it answers; one that stays down, seldom. */
export function serverProbeDelay(waitingSince: number) {
  return Date.now() - waitingSince < 60_000 ? 200 : 2000;
}

/**
 * A start that opened the saved library stops waiting for Suwayomi, but the pages that need it should still
 * load as soon as it answers, so keep probing in the background and announce it once.
 */
export function announceServerWhenReady(
  serverUrl: string | null | undefined,
  isReady: () => Promise<boolean>,
  { intervalMs, giveUpAfterMs = 10 * 60_000 }: { intervalMs?: number; giveUpAfterMs?: number } = {},
) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const startedAt = Date.now();
  const deadline = startedAt + giveUpAfterMs;
  const check = async () => {
    timer = null;
    if (stopped || !serverUrl) return;
    if (await isReady().catch(() => false)) {
      if (!stopped) notifyServerReady(serverUrl, true);
      return;
    }
    if (!stopped && Date.now() < deadline) timer = setTimeout(check, intervalMs ?? serverProbeDelay(startedAt));
  };
  void check();
  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
  };
}

export function isLoopbackServerUrl(serverUrl: string | null | undefined) {
  if (!serverUrl) return false;
  try {
    const parsed = new URL(serverUrl);
    const host = parsed.hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

export async function probeServerHealth(serverUrl: string | null | undefined) {
  if (!serverUrl) return false;
  try {
    return await invoke<boolean>("probe_server_health", { serverUrl });
  } catch {
    return false;
  }
}

// Callers that ask while a wake is already running for the same server share it instead of probing on their own.
const wakesInFlight = new Map<string, Promise<boolean>>();

export function ensureServerAwakeFor(
  reason: ServerWakeReason,
  input: ServerLifecycleInput,
) {
  const serverUrl = input.serverUrl ?? null;
  if (!serverUrl) return Promise.resolve(false);
  const key = `${serverUrl}|${input.profileId ?? ""}`;
  const running = wakesInFlight.get(key);
  if (running) return running;
  const wake = wakeServer(reason, serverUrl, input).finally(() => wakesInFlight.delete(key));
  wakesInFlight.set(key, wake);
  return wake;
}

async function wakeServer(
  reason: ServerWakeReason,
  serverUrl: string,
  input: ServerLifecycleInput,
) {
  if (await probeServerHealth(serverUrl)) {
    if (!serversKnownReady.has(serverUrl)) notifyServerReady(serverUrl, true);
    return true;
  }
  serversKnownReady.delete(serverUrl);
  if (!isLoopbackServerUrl(serverUrl)) return false;

  await invoke<void>("spawn_server", {
    binary: input.binary ?? "",
    serverUrl,
    profileId: input.profileId ?? null,
    profileLabel: input.profileLabel ?? null,
    updateIntensity: input.updateIntensity ?? "balanced",
  });
  await resetManagedSourceRuntimeCache();

  const wakingSince = Date.now();
  while (Date.now() - wakingSince < WAKE_GIVE_UP_MS) {
    if (await probeServerHealth(serverUrl)) {
      notifyServerReady(serverUrl, true);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, serverProbeDelay(wakingSince)));
  }

  console.warn(`Suwayomi did not wake for ${reason}.`);
  return false;
}

export async function configureLocalServerRuntime(input: ServerLifecycleInput) {
  const serverUrl = input.serverUrl ?? null;
  if (!isLoopbackServerUrl(serverUrl)) return false;
  await invoke<void>("configure_local_server_runtime", {
    serverUrl,
    profileId: input.profileId ?? null,
    profileLabel: input.profileLabel ?? null,
    updateIntensity: input.updateIntensity ?? "balanced",
  });
  await resetManagedSourceRuntimeCache();
  return true;
}

export async function prepareManagedServerStartup(input: ServerLifecycleInput) {
  const serverUrl = input.serverUrl ?? null;
  if (!isLoopbackServerUrl(serverUrl)) return false;

  const commandInput = {
    binary: input.binary ?? "",
    serverUrl,
    profileId: input.profileId ?? null,
    profileLabel: input.profileLabel ?? null,
    updateIntensity: input.updateIntensity ?? "balanced",
  };
  await invoke<void>("prepare_managed_server_startup", commandInput);
  await resetManagedSourceRuntimeCache();
  return true;
}

// A restore can outlast the idle timeout with nobody touching the app; while one holds the server, standby waits.
const standbyHolds = new Set<symbol>();

export function holdServerAwake() {
  const hold = Symbol("standby-hold");
  standbyHolds.add(hold);
  return () => { standbyHolds.delete(hold); };
}

// Servers the Core keeps running for paired devices. Who owns a server does not change while the app
// runs, so one answer is enough.
const serversKeptByCore = new Set<string>();

export async function maybeStandbyLocalServer(input: ServerLifecycleInput) {
  if (standbyHolds.size) return false;
  const serverUrl = input.serverUrl ?? null;
  if (!serverUrl || !isLoopbackServerUrl(serverUrl)) return false;
  if (serversKeptByCore.has(serverUrl)) return false;
  if (!(await probeServerHealth(serverUrl))) return false;
  if (!(await invoke<boolean>("kill_server", { serverUrl }))) {
    serversKeptByCore.add(serverUrl);
    return false;
  }
  serversKnownReady.delete(serverUrl);
  await resetManagedSourceRuntimeCache();
  return true;
}
