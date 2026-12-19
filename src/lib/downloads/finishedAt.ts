import type { DownloadQueueItem } from "../types";
import { librarySnapshotScopeKey, type LibrarySnapshotScope } from "../library/snapshotPresence";

/** The v1 map had no server/profile identity; its timestamps cannot be attributed safely. */
export function downloadFinishedAtKey(scope: LibrarySnapshotScope): string {
  let serverUrl: string | null = null;
  try {
    const endpoint = new URL(scope.serverUrl ?? "");
    // Keep the endpoint path, not URL userinfo, query parameters, or fragments.
    if (endpoint.protocol === "http:" || endpoint.protocol === "https:") {
      serverUrl = endpoint.origin + endpoint.pathname;
    }
  } catch {}
  return `epigraph.downloads.finishedAt.v2:${librarySnapshotScopeKey({ ...scope, serverUrl })}`;
}

type FinishedAtMap = Record<string, number>;

function readMap(storage: Storage | null, key: string): FinishedAtMap {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(key) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as FinishedAtMap : {};
  } catch {
    return {};
  }
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Stamps chapters that are finished in `queue` and have no time yet, and drops the ones the
 * queue no longer holds. Returns the times for the queue's finished chapters.
 */
export function trackFinishedAt(
  queue: readonly DownloadQueueItem[],
  scope: LibrarySnapshotScope,
  now = Date.now(),
  storage: Storage | null = defaultStorage(),
): Map<number, number> {
  const key = downloadFinishedAtKey(scope);
  const previous = readMap(storage, key);
  const next: FinishedAtMap = {};
  const result = new Map<number, number>();
  for (const item of queue) {
    if (item.state !== "FINISHED") continue;
    const key = String(item.chapter.id);
    const at = typeof previous[key] === "number" && previous[key] > 0 ? previous[key] : now;
    next[key] = at;
    result.set(item.chapter.id, at);
  }
  const changed = Object.keys(next).length !== Object.keys(previous).length
    || Object.entries(next).some(([key, at]) => previous[key] !== at);
  if (changed && storage) {
    try {
      storage.setItem(key, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the times only live for this session.
    }
  }
  return result;
}
