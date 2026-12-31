import { sameData } from "../sameData";
import type { Category, Manga } from "../types";
import {
  LIBRARY_SNAPSHOT_KEY,
  librarySnapshotScopeKey,
  pendingLibrarySnapshots,
  type LibrarySnapshotScope,
} from "./snapshotPresence";

const LIBRARY_SNAPSHOT_VERSION = 1 as const;
export { hasLibrarySnapshot, librarySnapshotScopeKey } from "./snapshotPresence";
export type { LibrarySnapshotScope } from "./snapshotPresence";

export interface PersistedLibrarySnapshot {
  version: typeof LIBRARY_SNAPSHOT_VERSION;
  scopeKey: string;
  mangas: Manga[];
  categories: Category[];
  categoryMembers: Record<string, number[]>;
  trackingSummary: unknown[];
  updatedAt: number;
}

export function resolveLibrarySnapshotCategoryState(
  previous: PersistedLibrarySnapshot | null,
  categories: Category[],
  categoryMembers: Record<string, number[]>,
  allowEmptyCategories = false,
) {
  if (!allowEmptyCategories && categories.length === 0 && (previous?.categories.length ?? 0) > 0) {
    return {
      categories: previous!.categories,
      categoryMembers: previous!.categoryMembers,
    };
  }
  return { categories, categoryMembers };
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function storageOrNull(): StorageLike | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function normalizeNumber(value: unknown): number | null {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function normalizeString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeTimeString(value: unknown): string | null {
  const numberValue = normalizeNumber(value);
  return numberValue !== null && numberValue > 0 ? String(numberValue) : null;
}

function normalizeChapterTime<K extends string>(value: unknown, key: K): Record<K, string> | null {
  if (!value || typeof value !== "object") return null;
  const time = normalizeTimeString((value as Record<string, unknown>)[key]);
  return time ? { [key]: time } as Record<K, string> : null;
}

function normalizeManga(value: unknown): Manga | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = normalizeNumber(record.id);
  const title = normalizeString(record.title);
  if (id === null || !title) return null;
  const sourceValue = record.source;
  const sourceRecord = sourceValue && typeof sourceValue === "object"
    ? sourceValue as Record<string, unknown>
    : null;

  return {
    id,
    // The only trace of the source once it is not installed: `source` is null then.
    sourceId: normalizeString(record.sourceId),
    title,
    thumbnailUrl: normalizeString(record.thumbnailUrl) ?? "",
    thumbnailUrlLastFetched: normalizeTimeString(record.thumbnailUrlLastFetched),
    inLibrary: record.inLibrary !== false,
    downloadCount: normalizeNumber(record.downloadCount) ?? undefined,
    unreadCount: normalizeNumber(record.unreadCount) ?? undefined,
    chapterCount: normalizeNumber(record.chapterCount) ?? undefined,
    inLibraryAt: normalizeTimeString(record.inLibraryAt),
    chaptersLastFetchedAt: normalizeTimeString(record.chaptersLastFetchedAt),
    latestFetchedChapter: normalizeChapterTime(record.latestFetchedChapter, "fetchedAt"),
    latestUploadedChapter: normalizeChapterTime(record.latestUploadedChapter, "uploadDate"),
    lastReadChapter: normalizeChapterTime(record.lastReadChapter, "lastReadAt"),
    status: normalizeString(record.status),
    genre: Array.isArray(record.genre)
      ? record.genre.filter((entry): entry is string => typeof entry === "string")
      : [],
    source: sourceRecord
      ? {
          id: String(sourceRecord.id ?? ""),
          name: normalizeString(sourceRecord.name) ?? "",
          lang: normalizeString(sourceRecord.lang),
          displayName: normalizeString(sourceRecord.displayName) ?? normalizeString(sourceRecord.name) ?? "",
        }
      : null,
  };
}

function normalizeCategory(value: unknown): Category | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = normalizeNumber(record.id);
  const name = normalizeString(record.name);
  if (id === null || !name) return null;
  const nodes = record.mangas && typeof record.mangas === "object" && Array.isArray((record.mangas as any).nodes)
    ? (record.mangas as any).nodes.map((manga: unknown) => normalizeManga(manga)).filter(Boolean) as Manga[]
    : undefined;

  return {
    id,
    name,
    order: normalizeNumber(record.order) ?? 0,
    default: record.default === true,
    includeInUpdate: normalizeString(record.includeInUpdate) ?? "GLOBAL",
    includeInDownload: normalizeString(record.includeInDownload) ?? "GLOBAL",
    ...(nodes ? { mangas: { nodes } } : {}),
  };
}

function normalizeCategoryMembers(value: unknown): Record<string, number[]> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([categoryId, ids]) => [
      String(categoryId),
      Array.isArray(ids)
        ? [...new Set(ids.map(normalizeNumber).filter((id): id is number => id !== null))]
        : [],
    ]),
  );
}

export function buildCategoryMembers(categories: Category[]): Record<string, number[]> {
  return Object.fromEntries(
    categories
      .filter((category) => category.mangas?.nodes)
      .map((category) => [
        String(category.id),
        [...new Set((category.mangas?.nodes ?? []).map((manga) => manga.id))],
      ]),
  );
}

export function normalizeLibrarySnapshot(
  value: unknown,
  scope: LibrarySnapshotScope = {},
): PersistedLibrarySnapshot | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const scopeKey = normalizeString(record.scopeKey) ?? librarySnapshotScopeKey(scope);
  const mangas = Array.isArray(record.mangas)
    ? record.mangas.map(normalizeManga).filter((manga): manga is Manga => Boolean(manga))
    : [];
  const categories = Array.isArray(record.categories)
    ? record.categories.map(normalizeCategory).filter((category): category is Category => Boolean(category))
    : [];
  const updatedAt = normalizeNumber(record.updatedAt);
  if (!mangas.length && !categories.length) return null;

  return {
    version: LIBRARY_SNAPSHOT_VERSION,
    scopeKey,
    mangas,
    categories,
    categoryMembers: normalizeCategoryMembers(record.categoryMembers),
    trackingSummary: Array.isArray(record.trackingSummary) ? record.trackingSummary : [],
    updatedAt: updatedAt ?? Date.now(),
  };
}

type SnapshotMap = Record<string, PersistedLibrarySnapshot>;

/** The parsed form of the stored text, reused for as long as that exact text is what storage holds. */
let storedCache: { raw: string; map: SnapshotMap } | null = null;
let cancelScheduledWrite: (() => void) | null = null;

const WRITE_DELAY_MS = 1_000;
const WRITE_IDLE_TIMEOUT_MS = 5_000;

function readStoredMap(storage: StorageLike | null): SnapshotMap {
  const raw = storage?.getItem(LIBRARY_SNAPSHOT_KEY);
  if (!raw) {
    storedCache = null;
    return {};
  }
  if (storedCache?.raw === raw) return storedCache.map;
  let map: SnapshotMap = {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === "object") {
      map = Object.fromEntries(
        Object.entries(parsed)
          .map(([scopeKey, snapshot]) => [scopeKey, normalizeLibrarySnapshot(snapshot, {})])
          .filter((entry): entry is [string, PersistedLibrarySnapshot] => Boolean(entry[1])),
      );
    }
  } catch { /* An unreadable snapshot is only a missing warm start. */ }
  storedCache = { raw, map };
  return map;
}

/** Writes any snapshot still waiting for a quiet moment (window close, tests). */
export function flushLibrarySnapshots() {
  cancelScheduledWrite?.();
  cancelScheduledWrite = null;
  if (pendingLibrarySnapshots.size === 0) return;
  const storage = storageOrNull();
  if (!storage) return;
  const map = {
    ...readStoredMap(storage),
    ...Object.fromEntries(pendingLibrarySnapshots) as SnapshotMap,
  };
  pendingLibrarySnapshots.clear();
  const raw = JSON.stringify(map);
  try {
    storage.setItem(LIBRARY_SNAPSHOT_KEY, raw);
    storedCache = { raw, map };
  } catch (error) {
    storedCache = null;
    console.warn("Could not save the library snapshot:", error);
  }
}

/**
 * Serializing a whole library blocks the page for a noticeable moment, and saves come while a page is
 * opening. Nothing on screen waits for the write, so it is left for when the window is idle.
 */
function scheduleWrite() {
  if (cancelScheduledWrite) return;
  const timer = setTimeout(() => {
    if (typeof requestIdleCallback !== "function") {
      flushLibrarySnapshots();
      return;
    }
    const idle = requestIdleCallback(() => flushLibrarySnapshots(), { timeout: WRITE_IDLE_TIMEOUT_MS });
    cancelScheduledWrite = () => cancelIdleCallback(idle);
  }, WRITE_DELAY_MS);
  cancelScheduledWrite = () => clearTimeout(timer);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushLibrarySnapshots);
  window.addEventListener("beforeunload", flushLibrarySnapshots);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushLibrarySnapshots();
  });
}

export function loadLibrarySnapshot(scope: LibrarySnapshotScope = {}): PersistedLibrarySnapshot | null {
  const scopeKey = librarySnapshotScopeKey(scope);
  const pending = pendingLibrarySnapshots.get(scopeKey) as PersistedLibrarySnapshot | undefined;
  return pending ?? readStoredMap(storageOrNull())[scopeKey] ?? null;
}

/** Membership is kept as ids in categoryMembers; the works themselves are already in `mangas`. */
function withoutMembers(category: Category): Category {
  if (!category.mangas) return category;
  const { mangas: _mangas, ...summary } = category;
  return summary;
}

function sameJson(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export function saveLibrarySnapshot(
  scope: LibrarySnapshotScope,
  snapshot: Pick<PersistedLibrarySnapshot, "mangas" | "categories" | "trackingSummary"> & {
    categoryMembers?: Record<string, number[]>;
    updatedAt?: number;
  },
) {
  const scopeKey = librarySnapshotScopeKey(scope);
  const nextSnapshot: PersistedLibrarySnapshot = {
    version: LIBRARY_SNAPSHOT_VERSION,
    scopeKey,
    mangas: snapshot.mangas,
    categories: snapshot.categories.map(withoutMembers),
    categoryMembers: snapshot.categoryMembers ?? buildCategoryMembers(snapshot.categories),
    trackingSummary: snapshot.trackingSummary,
    updatedAt: snapshot.updatedAt ?? Date.now(),
  };
  // Every visit to the Library saves; most bring back the lists already saved.
  const saved = loadLibrarySnapshot(scope);
  if (
    saved
    && snapshot.updatedAt === undefined
    && sameJson(saved.categories, nextSnapshot.categories)
    && sameJson(saved.categoryMembers, nextSnapshot.categoryMembers)
    && sameData(saved.trackingSummary, nextSnapshot.trackingSummary)
    && sameData(saved.mangas, nextSnapshot.mangas)
  ) {
    return saved;
  }
  pendingLibrarySnapshots.set(scopeKey, nextSnapshot);
  scheduleWrite();
  return nextSnapshot;
}
