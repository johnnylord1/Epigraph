import type { Manga } from "../types";

const SOURCE_PAUSE_MS = 250;
const MAX_SOURCE_CONCURRENCY = 3;
const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 30 * 60_000;
const failures = new Map<string, { count: number; at: number }>();
const successes = new Map<string, number>();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface SyncedWorkHydrationOperations {
  fetchManga: (id: number, sourceId: string) => Promise<Manga>;
  fetchChapters: (id: number, sourceId: string) => Promise<unknown>;
  onManga: (manga: Manga) => void | Promise<void>;
  scopeKey?: string;
  isCurrent?: () => boolean;
  now?: () => number;
  pauseMs?: number;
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

/** Hydrates only entries whose source is installed locally. Requests are sequential per source. */
export async function hydrateSyncedWorks(
  works: readonly Manga[],
  installedSourceIds: ReadonlySet<string>,
  operations: SyncedWorkHydrationOperations,
): Promise<{ hydrated: number; failed: number }> {
  const now = operations.now ?? Date.now;
  const isCurrent = operations.isCurrent ?? (() => true);
  const scopeKey = operations.scopeKey ?? "";
  const groups = new Map<string, Manga[]>();
  for (const manga of works) {
    const sourceId = manga.sourceId || manga.source?.id || "";
    const initialized = (manga as Manga & { initialized?: boolean }).initialized;
    if ((initialized && Boolean(manga.thumbnailUrl)) || !sourceId || !installedSourceIds.has(sourceId) || !mayRetry(retryKey(scopeKey, manga), now())) continue;
    groups.set(sourceId, [...(groups.get(sourceId) ?? []), manga]);
  }
  const sources = [...groups.entries()];
  let cursor = 0;
  let hydrated = 0;
  let failed = 0;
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
          hydrated++;
        } catch {
          if (!isCurrent()) return;
          const previous = failures.get(key);
          failures.set(key, { count: (previous?.count ?? 0) + 1, at: now() });
          failed++;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_SOURCE_CONCURRENCY, sources.length) }, worker));
  return { hydrated, failed };
}
