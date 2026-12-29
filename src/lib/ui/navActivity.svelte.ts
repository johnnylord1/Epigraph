import type { Source } from "../types";
import type { ActiveDownload, Toast } from "../../store/state.svelte";

/** The two library analyses report here: comics on AniList, novels and books on the novel trackers. */
export const ANILIST_LOOKUP_TOAST_ID = "anilist-library-lookup";
export const NOVEL_LOOKUP_TOAST_ID = "novel-library-lookup";

/** Extensions with an update ready, as the page that last read the list counted them. */
export const extensionUpdates = $state({ count: 0 });

/** The sources Home last listed, for surfaces that name how many a search will reach. */
export const knownSources = $state<{ list: Source[] }>({ list: [] });

export interface DownloadBatch {
  /** Chapters that left the queue since it was last empty. */
  done: number;
  total: number;
  percent: number;
}

/** Follows the download queue as one batch, which starts over when the queue empties. */
export function createDownloadBatch(): (waiting: readonly ActiveDownload[]) => DownloadBatch {
  const seen = new Set<number>();
  return (waiting) => {
    if (!waiting.length) seen.clear();
    for (const item of waiting) seen.add(item.chapterId);
    const total = seen.size;
    if (!total) return { done: 0, total: 0, percent: 0 };
    const done = total - new Set(waiting.map((item) => item.chapterId)).size;
    const partial = waiting.reduce((sum, item) => sum + (Number(item.progress) || 0), 0);
    return { done, total, percent: Math.max(8, Math.min(100, Math.round(((done + partial) / total) * 100))) };
  };
}

export interface NavProgress {
  /** Null while a task runs without saying how far it is. */
  percent: number | null;
}

/** How far the running tasks with these ids are, averaged; null when none runs. */
export function navProgress(toasts: readonly Toast[], ids: readonly string[]): NavProgress | null {
  const running = toasts.filter((toast) => ids.includes(toast.id) && toast.progress?.active);
  if (!running.length) return null;
  const known = running.flatMap(({ progress }) =>
    typeof progress?.percent === "number" && Number.isFinite(progress.percent) ? [progress.percent] : [],
  );
  if (!known.length) return { percent: null };
  const average = known.reduce((sum, percent) => sum + percent, 0) / known.length;
  // Before the first percent a still bar at 0% looks stuck; the moving one says it is working.
  if (average < 1) return { percent: null };
  return { percent: Math.max(0, Math.min(100, Math.round(average))) };
}
