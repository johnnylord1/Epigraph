import type { Manga } from "../types";

const SOURCE_PAUSE_MS = 250;
const MAX_SOURCE_CONCURRENCY = 3;
const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 30 * 60_000;
const failures = new Map<string, { count: number; at: number }>();
const successes = new Map<string, number>();
/** On-demand priority queue of manga IDs requested by user navigation (e.g. opened detail/card). */
const priorityQueue: number[] = [];
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function prioritizeSyncedWorkHydration(mangaId: number): void {
  if (!Number.isFinite(mangaId) || mangaId <= 0) return;
  const existing = priorityQueue.indexOf(mangaId);
  if (existing !== -1) priorityQueue.splice(existing, 1);
  priorityQueue.unshift(mangaId);
  if (priorityQueue.length > 64) priorityQueue.length = 64;
}

export function getPrioritizedSyncedWorkIds(): readonly number[] {
  return priorityQueue;
}

export function resetSyncedWorkHydrationStateForTest(): void {
  failures.clear();
  successes.clear();
  priorityQueue.length = 0;
}

export interface SyncedWorkHydrationOperations {
  fetchManga: (id: number, sourceId: string) => Promise<Manga>;
  fetchChapters: (id: number, sourceId: string) => Promise<unknown>;
  onManga: (manga: Manga) => void | Promise<void>;
  scopeKey?: string;
  isCurrent?: () => boolean;
  now?: () => number;
  pauseMs?: number;
  /** Optional explicit priority IDs to hydrate ahead of background works. */
  priorityIds?: readonly number[];
  /** Optional cap on works hydrated in one pass so large libraries yield cleanly. */
  maxWorksPerPass?: number;
}

function retryKey(scopeKey: string, manga: Manga): string {
  return `${scopeKey}\u0000${manga.sourceId ?? manga.source?.id ?? ""}\u0000${manga.id}`;
}

function mayRetry(key: string, now: number): boolean {
  if (now - (successes.get(key) ?? Number.NEGATIVE_INFINITY) < 60 * 60_000) return false;
  const failure = failures.get(key);
  if (!failure) return true;
  const wait = Math.min(RETRY_BASE_MS * 2 ** (failure.count - 1), RETRY_MAX_MS);
  return now - failure.at >= wait;
}

/**
 * Hydrates only entries whose source is installed locally. Prioritized on-demand works run first,
 * requests stay sequential per source, and optional `maxWorksPerPass` keeps large libraries bounded.
 */
export async function hydrateSyncedWorks(
  works: readonly Manga[],
  installedSourceIds: ReadonlySet<string>,
  operations: SyncedWorkHydrationOperations,
): Promise<{ hydrated: number; failed: number; remaining: number }> {
  const now = operations.now ?? Date.now;
  const isCurrent = operations.isCurrent ?? (() => true);
  const scopeKey = operations.scopeKey ?? "";
  const priorityOrder = new Map<number, number>();
  const combinedPriority = [...(operations.priorityIds ?? []), ...priorityQueue];
  for (const id of combinedPriority) {
    if (!priorityOrder.has(id)) priorityOrder.set(id, priorityOrder.size);
  }

  const eligible: Array<{ manga: Manga; sourceId: string; priority: number; index: number }> = [];
  for (let index = 0; index < works.length; index++) {
    const manga = works[index];
    const sourceId = manga.sourceId || manga.source?.id || "";
    const initialized = (manga as Manga & { initialized?: boolean }).initialized;
    if ((initialized && Boolean(manga.thumbnailUrl)) || !sourceId || !installedSourceIds.has(sourceId) || !mayRetry(retryKey(scopeKey, manga), now())) continue;
    eligible.push({
      manga,
      sourceId,
      priority: priorityOrder.get(manga.id) ?? Number.MAX_SAFE_INTEGER,
      index,
    });
  }

  eligible.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.index - b.index));
  const passCap = operations.maxWorksPerPass && operations.maxWorksPerPass > 0
    ? Math.min(operations.maxWorksPerPass, eligible.length)
    : eligible.length;
  const selected = eligible.slice(0, passCap);
  const deferredCount = eligible.length - selected.length;

  const groups = new Map<string, Manga[]>();
  for (const item of selected) {
    groups.set(item.sourceId, [...(groups.get(item.sourceId) ?? []), item.manga]);
  }
  const sources = [...groups.entries()];
  let cursor = 0;
  let hydrated = 0;
  let failed = 0;
  let processed = 0;
  const worker = async () => {
    while (cursor < sources.length) {
      const [sourceId, mangas] = sources[cursor++];
      for (let index = 0; index < mangas.length; index++) {
        const manga = mangas[index];
        if (index > 0) await sleep(operations.pauseMs ?? SOURCE_PAUSE_MS);
        if (!isCurrent()) return;
        const key = retryKey(scopeKey, manga);
        try {
          const details = await operations.fetchManga(manga.id, sourceId);
          if (!isCurrent()) return;
          await operations.onManga({ ...manga, ...details, id: manga.id, sourceId });
          if (!isCurrent()) return;
          if ((manga.chapterCount ?? manga.chapters?.totalCount ?? 0) === 0) {
            await operations.fetchChapters(manga.id, sourceId);
          }
          failures.delete(key);
          successes.set(key, now());
          const qIndex = priorityQueue.indexOf(manga.id);
          if (qIndex !== -1) priorityQueue.splice(qIndex, 1);
          hydrated++;
          processed++;
        } catch {
          if (!isCurrent()) return;
          const previous = failures.get(key);
          failures.set(key, { count: (previous?.count ?? 0) + 1, at: now() });
          failed++;
          processed++;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_SOURCE_CONCURRENCY, sources.length) }, worker));
  const remaining = deferredCount + Math.max(0, selected.length - processed);
  return { hydrated, failed, remaining };
}
