import { cacheLibraryCoverFromServer, findUncachedLibraryCovers, getLibraryCoverProblem } from "./coverCache";
import type { Manga } from "../types";

type CoverCacheScope = Parameters<typeof findUncachedLibraryCovers>[0];

const WORKERS = 4;
const PAUSE_MS = 100;
const warmedScopes = new Set<string>();

/**
 * Fetches every library cover once per session, not only the cards scrolled into view. Fetching
 * through the server also fills the server's thumbnail cache, which is the only place paired
 * phones read covers from, so titles never opened on the desktop get covers there too.
 */
export async function warmAllLibraryCovers(scope: CoverCacheScope, mangas: readonly Manga[]): Promise<number> {
  const scopeKey = `${scope.profileId ?? ""}::${scope.serverUrl ?? ""}::${scope.coverCacheGeneration ?? ""}`;
  if (warmedScopes.has(scopeKey)) return 0;
  warmedScopes.add(scopeKey);
  return warmLibraryCovers(scope, mangas, { workers: WORKERS, pauseMs: PAUSE_MS });
}

/** Fetches the covers of these works that are not on disk yet, behind any cover that is on screen. */
export async function warmLibraryCovers(
  scope: CoverCacheScope,
  mangas: readonly Manga[],
  { workers = 16, pauseMs = 0 }: { workers?: number; pauseMs?: number } = {},
): Promise<number> {
  const missing = (await findUncachedLibraryCovers(scope, mangas)).filter((manga) => {
    const problem = getLibraryCoverProblem(scope, manga);
    return problem !== "refused" && problem !== "slow";
  });
  // Without its source installed a cover often has nowhere to come from, and waiting for it is slow.
  const queue = [...missing.filter((manga) => manga.source), ...missing.filter((manga) => !manga.source)];
  let next = 0;
  let fetched = 0;
  const worker = async () => {
    while (next < queue.length) {
      const manga = queue[next++];
      if (await cacheLibraryCoverFromServer(scope, manga)) fetched += 1;
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, worker));
  return fetched;
}
