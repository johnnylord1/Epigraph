/** Small reading statistics for Taste insights, worked out from what the app already keeps. */

export interface InsightWork {
  id: number;
  /** Chapters the work has. */
  total: number;
  unread: number;
  /** Every chapter read and the series itself has ended. */
  finished: boolean;
  genres: readonly string[];
  /** Epoch ms of the latest read, 0 when unknown. */
  lastReadAt: number;
}

export interface InsightRead {
  mangaId: number;
  readAt: number;
}

/** A series counts as dropped once nothing in it has been read for this long while chapters wait. */
export const DROPPED_AFTER_MS = 90 * 24 * 60 * 60 * 1000;
const MIN_DROPPED_PER_GENRE = 4;

export function lastReadByWork(reads: readonly InsightRead[]): Map<number, number> {
  const latest = new Map<number, number>();
  for (const entry of reads) {
    if (entry.readAt > (latest.get(entry.mangaId) ?? 0)) latest.set(entry.mangaId, entry.readAt);
  }
  return latest;
}

/** Finished works per month, each counted in the month of its last read. `starts` are ascending month starts. */
export function finishedPerMonth(works: readonly InsightWork[], starts: readonly number[]): number[] {
  const counts = starts.map(() => 0);
  for (const work of works) {
    if (!work.finished || work.lastReadAt <= 0) continue;
    const index = starts.findLastIndex((start) => start <= work.lastReadAt);
    if (index >= 0) counts[index] += 1;
  }
  return counts;
}

/**
 * The genre whose series you leave most often, with the chapter you usually stop at (the median of
 * chapters read). Null until one genre has a few dropped series, so a single stray work says nothing.
 */
export function dropPoint(works: readonly InsightWork[], now: number): { genre: string; chapter: number } | null {
  const byGenre = new Map<string, number[]>();
  for (const work of works) {
    const read = work.total - work.unread;
    if (work.unread <= 0 || read <= 0 || work.lastReadAt <= 0 || now - work.lastReadAt < DROPPED_AFTER_MS) continue;
    for (const genre of new Set(work.genres.map((value) => value.trim()).filter(Boolean))) {
      const list = byGenre.get(genre) ?? [];
      list.push(read);
      byGenre.set(genre, list);
    }
  }
  const [genre, reads] = [...byGenre.entries()]
    .filter(([, list]) => list.length >= MIN_DROPPED_PER_GENRE)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0] ?? [];
  if (!genre || !reads) return null;
  const sorted = [...reads].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const median = sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { genre, chapter: Math.max(1, Math.round(median)) };
}
