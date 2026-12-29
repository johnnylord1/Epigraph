import { convertFileSrc } from "../bridge";
import { invoke } from "../tauri/invoke";
import { getServerAuthHeader, getServerUrl } from "../client";
import { resolveMangaCoverUrl } from "../manga/coverResolver";
import type { Manga } from "../types";
import { createCoverRequestQueue } from "./coverRequestQueue";

type CoverCacheScope = {
  profileId?: string | null;
  serverUrl?: string | null;
  coverCacheGeneration?: number | string | null;
};

const LIBRARY_COVER_CACHE_VARIANT = "thumb-v2-edge420";
const COVER_LOOKUP_BATCH = 200;
const REFUSED_COVER_RETRY_MS = 400;

const stableCoverUrls = new Map<string, string>();
const sessionCoverUrls = new Map<string, string>();

/** Why a cover did not come: the server has none to give, took too long, or does not answer yet. */
export type LibraryCoverProblem = "refused" | "slow" | "offline";
const coverRequests = createCoverRequestQueue();
const coverProblems = new Map<string, LibraryCoverProblem>();
const syncedCoverRequests = new Map<string, Promise<string | null>>();

function scopeProfileId(scope: CoverCacheScope) {
  return scope.profileId?.trim() || "default";
}

function scopeServerUrl(scope: CoverCacheScope) {
  return scope.serverUrl?.trim() || getServerUrl();
}

function cacheThumbnailUrl(scope: CoverCacheScope, manga: Manga) {
  const generation = `${scope.coverCacheGeneration ?? ""}`.trim();
  const thumbnailUrl = manga.thumbnailUrl ?? "";
  const separator = thumbnailUrl.includes("?") ? "&" : "?";
  const marker = generation
    ? `epigraph_cover_generation=${encodeURIComponent(generation)}&epigraph_cover_variant=${LIBRARY_COVER_CACHE_VARIANT}`
    : `epigraph_cover_variant=${LIBRARY_COVER_CACHE_VARIANT}`;
  return `${thumbnailUrl}${separator}${marker}`;
}

function cacheLookupKey(scope: CoverCacheScope, manga: Manga) {
  return [
    scopeProfileId(scope).toLowerCase(),
    scopeServerUrl(scope).toLowerCase(),
    manga.id,
    cacheThumbnailUrl(scope, manga),
  ].join("::");
}

function coverPathAsUrl(path: string) {
  const cached = stableCoverUrls.get(path);
  if (cached) return cached;
  const url = convertFileSrc(path, "cover");
  stableCoverUrls.set(path, url);
  return url;
}

export async function getCachedLibraryCoverUrl(
  scope: CoverCacheScope,
  manga: Manga,
): Promise<string | null> {
  if (!manga.thumbnailUrl) return null;
  const lookupKey = cacheLookupKey(scope, manga);
  const sessionUrl = sessionCoverUrls.get(lookupKey);
  if (sessionUrl) return sessionUrl;
  const path = await invoke<string | null>("get_cached_library_cover", {
    profileId: scopeProfileId(scope),
    serverUrl: scopeServerUrl(scope),
    mangaId: manga.id,
    thumbnailUrl: cacheThumbnailUrl(scope, manga),
  }).catch(() => null);

  if (!path) return null;
  const url = coverPathAsUrl(path);
  sessionCoverUrls.set(lookupKey, url);
  return url;
}

/** Finds the titles whose cover is not on disk yet, with one native call per batch of titles. */
export async function findUncachedLibraryCovers(
  scope: CoverCacheScope,
  mangas: readonly Manga[],
): Promise<Manga[]> {
  const pending = mangas.filter((manga) => (
    manga.thumbnailUrl && !sessionCoverUrls.has(cacheLookupKey(scope, manga))
  ));
  const uncached: Manga[] = [];
  for (let start = 0; start < pending.length; start += COVER_LOOKUP_BATCH) {
    const batch = pending.slice(start, start + COVER_LOOKUP_BATCH);
    const paths = await invoke<(string | null)[]>("get_cached_library_covers", {
      profileId: scopeProfileId(scope),
      serverUrl: scopeServerUrl(scope),
      items: batch.map((manga) => ({ mangaId: manga.id, thumbnailUrl: cacheThumbnailUrl(scope, manga) })),
    }).catch(() => null);
    batch.forEach((manga, index) => {
      const path = paths?.[index];
      if (path) sessionCoverUrls.set(cacheLookupKey(scope, manga), coverPathAsUrl(path));
      else uncached.push(manga);
    });
  }
  return uncached;
}

/** Has the app fetch a cover and keep it on disk. `visible`: it is on screen now, so it goes ahead of the others. */
export async function cacheLibraryCoverFromServer(
  scope: CoverCacheScope,
  manga: Manga,
  visible = false,
): Promise<string | null> {
  if (!manga.thumbnailUrl) return null;
  const lookupKey = cacheLookupKey(scope, manga);
  return coverRequests.ask(lookupKey, visible, async () => {
    const url = await fetchLibraryCover(scope, manga, lookupKey);
    if (url || coverProblems.get(lookupKey) !== "refused") return url;
    // The server also refuses a good cover while another page (Home, a phone) is asking for the same one.
    await new Promise((resolve) => setTimeout(resolve, REFUSED_COVER_RETRY_MS));
    return fetchLibraryCover(scope, manga, lookupKey);
  });
}

/** Moves a cover that still waits its turn ahead, because it came on screen. */
export function promoteLibraryCover(scope: CoverCacheScope, manga: Manga) {
  coverRequests.promote(cacheLookupKey(scope, manga));
}

async function fetchLibraryCover(scope: CoverCacheScope, manga: Manga, lookupKey: string): Promise<string | null> {
  const path = await invoke<string | null>("cache_library_cover", {
    profileId: scopeProfileId(scope),
    serverUrl: scopeServerUrl(scope),
    mangaId: manga.id,
    thumbnailUrl: cacheThumbnailUrl(scope, manga),
    coverUrl: resolveMangaCoverUrl(manga, {
      context: "library",
      persistence: "persistent",
      cacheGeneration: scope.coverCacheGeneration,
    }),
    authHeader: getServerAuthHeader(),
  }).catch((error: unknown) => {
    const problem = /library_cover_(refused|slow|offline)/.exec(String(error))?.[1] as LibraryCoverProblem | undefined;
    if (problem) coverProblems.set(lookupKey, problem);
    return undefined;
  });

  if (path !== undefined) coverProblems.delete(lookupKey);
  if (!path) return null;
  const url = coverPathAsUrl(path);
  sessionCoverUrls.set(lookupKey, url);
  return url;
}

export async function cacheSyncedComicCover(
  scope: CoverCacheScope,
  manga: Manga,
  identity: string,
  coverUrl: string,
): Promise<string | null> {
  let safeUrl: URL;
  try {
    safeUrl = new URL(coverUrl);
  } catch {
    return null;
  }
  if (safeUrl.protocol !== "https:" || safeUrl.username || safeUrl.password || (safeUrl.port && safeUrl.port !== "443")) return null;
  const requestKey = `${cacheLookupKey(scope, manga)}::${identity}::${safeUrl.href}`;
  const existing = syncedCoverRequests.get(requestKey);
  if (existing) return existing;
  const request = invoke<string | null>("cache_synced_comic_cover", {
    profileId: scopeProfileId(scope),
    serverUrl: scopeServerUrl(scope),
    mangaId: manga.id,
    identity,
    coverUrl: safeUrl.href,
  }).then((path) => {
    if (!path) return null;
    const url = coverPathAsUrl(path);
    sessionCoverUrls.set(cacheLookupKey(scope, manga), url);
    return url;
  }).catch(() => null).finally(() => syncedCoverRequests.delete(requestKey));
  syncedCoverRequests.set(requestKey, request);
  return request;
}

/** What went wrong the last time this cover was asked for, or null when nothing did. */
export function getLibraryCoverProblem(scope: CoverCacheScope, manga: Manga): LibraryCoverProblem | null {
  return coverProblems.get(cacheLookupKey(scope, manga)) ?? null;
}

export function libraryCoverCacheKey(scope: CoverCacheScope, manga: Manga) {
  return cacheLookupKey(scope, manga);
}

export function getSessionLibraryCoverUrl(scope: CoverCacheScope, manga: Manga): string | null {
  return sessionCoverUrls.get(cacheLookupKey(scope, manga)) ?? null;
}

export function setSessionLibraryCoverUrl(scope: CoverCacheScope, manga: Manga, url: string) {
  sessionCoverUrls.set(cacheLookupKey(scope, manga), url);
}

export function clearSessionLibraryCoverUrl(scope: CoverCacheScope, manga: Manga) {
  sessionCoverUrls.delete(cacheLookupKey(scope, manga));
}
