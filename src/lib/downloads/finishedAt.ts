import type { DownloadQueueItem } from "../types";

/** When each finished chapter download was first seen finished, by chapter id (local only). */
export const DOWNLOAD_FINISHED_AT_KEY = "epigraph.downloads.finishedAt.v1";

type FinishedAtMap = Record<string, number>;

function readMap(storage: Storage | null): FinishedAtMap {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(DOWNLOAD_FINISHED_AT_KEY) ?? "{}");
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
  now = Date.now(),
  storage: Storage | null = defaultStorage(),
): Map<number, number> {
  const previous = readMap(storage);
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
      storage.setItem(DOWNLOAD_FINISHED_AT_KEY, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the times only live for this session.
    }
  }
  return result;
}
