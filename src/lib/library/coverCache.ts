import { convertFileSrc } from "../bridge";
import { invoke } from "../tauri/invoke";
import { getServerAuthHeader, getServerUrl } from "../client";
import { resolveMangaCoverUrl } from "../manga/coverResolver";
import type { Manga } from "../types";
import { libraryCoverVersion } from "./coverFailure";
import { createCoverRequestQueue } from "./coverRequestQueue";

type CoverCacheScope = {
  profileId?: string | null;
  serverUrl?: string | null;
  coverCacheGeneration?: number | string | null;
};

const LIBRARY_COVER_CACHE_VARIANT = "thumb-v2-edge420";
const COVER_LOOKUP_BATCH = 200;
const REFUSED_COVER_RETRY_MS = 400;
const COVER_PROBLEMS_STORAGE_KEY = "epigraph_library_cover_problems_v1";
const COVER_PROBLEMS_MAX_ENTRIES = 2000;
const REFUSED_PROBLEM_TTL_MS = 24 * 60 * 60 * 1000;
const SLOW_PROBLEM_TTL_MS = 6 * 60 * 60 * 1000;

const stableCoverUrls = new Map<string, string>();
const sessionCoverUrls = new Map<string, string>();

/** Why a cover did not come: the server has none to give, took too long, or does not answer yet. */
export type LibraryCoverProblem = "refused" | "slow" | "offline";
type PersistedCoverProblem = { problem: "refused" | "slow"; expiresAt: number };
const coverRequests = createCoverRequestQueue();
const coverProblems = new Map<string, LibraryCoverProblem>();
const syncedCoverRequests = new Map<string, Promise<string | null>>();
/** The covers that were already missing when the app opened. */
const missingAtLaunch = new Set<string>();
let persistedCoverProblems: Map<string, PersistedCoverProblem> | null = null;
let persistedCoverProblemsTimer: ReturnType<typeof setTimeout> | null = null;

function readPersistedCoverProblems(): Map<string, PersistedCoverProblem> {
  if (persistedCoverProblems) return persistedCoverProblems;
  const map = new Map<string, PersistedCoverProblem>();
  persistedCoverProblems = map;
  try {
    if (typeof localStorage === "undefined") return map;
    const raw = localStorage.getItem(COVER_PROBLEMS_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return map;
    const now = Date.now();
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object") continue;
      const entry = value as Record<string, unknown>;
      const problem = entry.problem;
      const expiresAt = Number(entry.expiresAt);
      if ((problem === "refused" || problem === "slow") && Number.isFinite(expiresAt) && expiresAt > now) {
        map.set(key, { problem, expiresAt });
        missingAtLaunch.add(key);
      }
    }
  } catch {
    // Unreadable negative cache only means dead covers will be checked again.
  }
  return map;
}

/** Many covers fail together, and each write holds all of them. */
function writePersistedCoverProblems() {
  persistedCoverProblemsTimer ??= setTimeout(flushPersistedCoverProblems, 500);
}

function flushPersistedCoverProblems() {
  if (persistedCoverProblemsTimer !== null) clearTimeout(persistedCoverProblemsTimer);
  persistedCoverProblemsTimer = null;
  if (!persistedCoverProblems) return;
  try {
    if (typeof localStorage === "undefined") return;
    const now = Date.now();
    for (const [key, entry] of persistedCoverProblems) {
      if (entry.expiresAt <= now) persistedCoverProblems.delete(key);
    }
    if (persistedCoverProblems.size > COVER_PROBLEMS_MAX_ENTRIES) {
      const oldest = [...persistedCoverProblems.entries()]
        .sort((left, right) => left[1].expiresAt - right[1].expiresAt)
        .slice(0, persistedCoverProblems.size - COVER_PROBLEMS_MAX_ENTRIES);
      for (const [key] of oldest) persistedCoverProblems.delete(key);
    }
    if (persistedCoverProblems.size === 0) {
      localStorage.removeItem(COVER_PROBLEMS_STORAGE_KEY);
      return;
    }
    localStorage.setItem(COVER_PROBLEMS_STORAGE_KEY, JSON.stringify(Object.fromEntries(persistedCoverProblems)));
  } catch {
    // Storage quota errors must never break cover loading.
  }
}

/** Includes whether the work's source is installed so installing an extension retries its dead cover at once. */
function persistedProblemKey(scope: CoverCacheScope, manga: Manga) {
  const sourceId = typeof manga.source?.id === "string" ? manga.source.id : "";
  return `${cacheLookupKey(scope, manga)}::src=${sourceId}`;
}

function rememberCoverProblem(scope: CoverCacheScope, manga: Manga, lookupKey: string, problem: LibraryCoverProblem) {
  coverProblems.set(lookupKey, problem);
  if (problem === "offline") return;
  const persisted = readPersistedCoverProblems();
  const ttl = problem === "refused" ? REFUSED_PROBLEM_TTL_MS : SLOW_PROBLEM_TTL_MS;
  persisted.set(persistedProblemKey(scope, manga), { problem, expiresAt: Date.now() + ttl });
  writePersistedCoverProblems();
}

function clearCoverProblem(scope: CoverCacheScope, manga: Manga, lookupKey: string) {
  coverProblems.delete(lookupKey);
  const persisted = readPersistedCoverProblems();
  const key = persistedProblemKey(scope, manga);
  missingAtLaunch.delete(key);
  if (persisted.delete(key)) writePersistedCoverProblems();
}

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
  const version = libraryCoverVersion(manga);
  return `${thumbnailUrl}${separator}${marker}${version ? `&epigraph_cover_version=${encodeURIComponent(version)}` : ""}`;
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
  clearCoverProblem(scope, manga, lookupKey);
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
      if (path) {
        const lookupKey = cacheLookupKey(scope, manga);
        sessionCoverUrls.set(lookupKey, coverPathAsUrl(path));
        clearCoverProblem(scope, manga, lookupKey);
      } else uncached.push(manga);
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
    let url = await fetchLibraryCover(scope, manga, lookupKey);
    if (!url && coverProblems.get(lookupKey) === "refused") {
      // The server also refuses a good cover while another page (Home, a phone) is asking for the same one.
      await new Promise((resolve) => setTimeout(resolve, REFUSED_COVER_RETRY_MS));
      url = await fetchLibraryCover(scope, manga, lookupKey);
    }
    if (url) {
      clearCoverProblem(scope, manga, lookupKey);
    } else {
      const problem = coverProblems.get(lookupKey);
      if (problem) rememberCoverProblem(scope, manga, lookupKey, problem);
    }
    return url;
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
  clearCoverProblem(scope, manga, lookupKey);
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

/** What went wrong the last time this cover was asked for since the app opened, or null when nothing did. */
export function getLibraryCoverProblem(scope: CoverCacheScope, manga: Manga): LibraryCoverProblem | null {
  return coverProblems.get(cacheLookupKey(scope, manga)) ?? null;
}

/**
 * Whether a card shows its icon at once instead of waiting: the cover did not come now, or the last time the
 * app was open. An earlier failure only decides that. The cover is still asked for again, as every cover
 * fails while the computer is without internet.
 */
export function isLibraryCoverMissing(scope: CoverCacheScope, manga: Manga): boolean {
  const problem = getLibraryCoverProblem(scope, manga);
  if (problem === "refused" || problem === "slow") return true;
  const entry = readPersistedCoverProblems().get(persistedProblemKey(scope, manga));
  return entry !== undefined && entry.expiresAt > Date.now();
}

/** The same, but only from before: a page that shows a cover by itself must not lose it to a failure now. */
export function wasLibraryCoverMissingAtLaunch(scope: CoverCacheScope, manga: Manga): boolean {
  readPersistedCoverProblems();
  return missingAtLaunch.has(persistedProblemKey(scope, manga));
}

/** Forgets remembered cover problems so those works are asked of the server again next time they are shown. */
export function forgetLibraryCoverProblems(scope: CoverCacheScope, mangas: readonly Manga[]): void {
  const persisted = readPersistedCoverProblems();
  let changed = false;
  for (const manga of mangas) {
    coverProblems.delete(cacheLookupKey(scope, manga));
    const key = persistedProblemKey(scope, manga);
    missingAtLaunch.delete(key);
    if (persisted.delete(key)) changed = true;
  }
  if (changed) writePersistedCoverProblems();
}

/** Leaves the module as it is when the app opens again. */
export function reopenCoverProblemsForTests(): void {
  flushPersistedCoverProblems();
  coverProblems.clear();
  missingAtLaunch.clear();
  persistedCoverProblems = null;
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
