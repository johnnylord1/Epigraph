import { isTauri } from "../bridge";
import { isStaleLibraryWrite, LIBRARY_STATE_STALE, mergeLocalRows } from "../library/localEdits";
import { furthestReadIndex, resumeIndex, type ReadingPlaces } from "../library/resumeChapter";
import { invoke } from "../tauri/invoke";

import {
  type EpigraphNovelBookmarkEntry,
  type EpigraphNovelHistoryEntry,
  type EpigraphNovelProgressEntry,
  type EpigraphNovelSourceIdentity,
} from "./snapshotNormalization";
import { resolveNovelsProfileScope } from "../backup/novelsProfileState";
import { DEFAULT_LOCAL_PROFILE_ID, normalizeLocalProfileId, normalizeServerUrl } from "../localProfiles";
import type { NovelRepositoryScopeInput } from "./repositoryState";
import {
  type NovelMigrationChapterSnapshot,
  type NovelMigrationEntrySnapshot,
  type NovelMigrationStateSlice,
} from "../migration/types";
import {
  createNovelChapterId,
  createNovelLibraryId,
  findNovelEntryByIdentity,
  normalizeNovelPath,
  normalizeNovelCoverUrl,
  normalizeStringArray,
  normalizeText,
  novelWorkIdentity,
  type ActiveNovelReaderState,
  type NovelDetailRecord,
  type PersistedNovelChapterEntry,
  type PersistedNovelLibraryEntry,
  type PersistedNovelLibraryState,
} from "./domain";

const NOVEL_LIBRARY_STATE_KEY = "epigraph-novels-library-state";
const NOVEL_LIBRARY_STATE_VERSION = 1 as const;
const novelLibraryStateCache = new Map<string, PersistedNovelLibraryState>();
const novelLibraryStateRevisions = new Map<string, number>();

function recordNovelLibraryRevision(scopeKey: string, parsed: unknown) {
  if (
    parsed
    && typeof parsed === "object"
    && typeof (parsed as { __diskRevision?: unknown }).__diskRevision === "number"
    && Number.isFinite((parsed as { __diskRevision: number }).__diskRevision)
  ) {
    novelLibraryStateRevisions.set(scopeKey, (parsed as { __diskRevision: number }).__diskRevision);
  }
}
/** Pages opening together share one read: the file can be megabytes, and each read is parsed again. */
const novelLibraryStateLoads = new Map<string, Promise<PersistedNovelLibraryState>>();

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

function canUseDesktopNovelStorage(): boolean {
  if (typeof window === "undefined") return false;
  return isTauri();
}

function normalizeScopeInput(input: NovelRepositoryScopeInput = {}): { profileId: string | null; serverUrl: string | null } {
  const profileId = normalizeLocalProfileId(input.profileId);
  const serverUrl = normalizeServerUrl(input.serverUrl);
  return {
    profileId: profileId ?? (serverUrl ? null : DEFAULT_LOCAL_PROFILE_ID),
    serverUrl,
  };
}

function normalizeChapterEntry(value: unknown): PersistedNovelChapterEntry | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const novelId = normalizeText(record.novelId);
  const path = normalizeText(record.path);
  const title = normalizeText(record.title);
  if (!novelId || !path || !title) return null;

  return {
    id: normalizeText(record.id) ?? createNovelChapterId(novelId, path),
    novelId,
    path,
    title,
    order: typeof record.order === "number" ? record.order : 0,
    ...(typeof record.chapterNumber === "number" && Number.isFinite(record.chapterNumber)
      ? { chapterNumber: record.chapterNumber }
      : {}),
    ...(typeof record.progress === "number" && Number.isFinite(record.progress)
      ? { progress: Math.max(0, Math.min(1, record.progress)) }
      : {}),
    releaseTime: typeof record.releaseTime === "number" ? record.releaseTime : null,
    unread: record.unread !== false,
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : null,
    ...(typeof record.resetAt === "number" ? { resetAt: record.resetAt } : {}),
  };
}

function normalizeProgressEntry(value: unknown): EpigraphNovelProgressEntry | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const novelId = normalizeText(record.novelId);
  if (!novelId) return null;

  return {
    novelId,
    chapterId: normalizeText(record.chapterId),
    chapterTitle: normalizeText(record.chapterTitle),
    progressPercent: typeof record.progressPercent === "number"
      ? Math.max(0, Math.min(1, record.progressPercent))
      : 0,
    locator: normalizeText(record.locator),
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : Date.now(),
  };
}

function normalizeBookmarkEntry(value: unknown): EpigraphNovelBookmarkEntry | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const novelId = normalizeText(record.novelId);
  if (!novelId) return null;

  return {
    novelId,
    chapterId: normalizeText(record.chapterId),
    chapterTitle: normalizeText(record.chapterTitle),
    locator: normalizeText(record.locator),
    label: normalizeText(record.label),
    savedAt: typeof record.savedAt === "number" ? record.savedAt : Date.now(),
    ...(normalizeText(record.syncId) ? { syncId: normalizeText(record.syncId) } : {}),
  };
}

function normalizeHistoryEntry(value: unknown): EpigraphNovelHistoryEntry | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const novelId = normalizeText(record.novelId);
  if (!novelId) return null;

  return {
    novelId,
    chapterId: normalizeText(record.chapterId),
    chapterTitle: normalizeText(record.chapterTitle),
    locator: normalizeText(record.locator),
    readAt: typeof record.readAt === "number" ? record.readAt : Date.now(),
    ...(normalizeText(record.historyId) ? { historyId: normalizeText(record.historyId) } : {}),
  };
}

function normalizeSourceIdentity(value: unknown): EpigraphNovelSourceIdentity {
  const record = value && typeof value === "object"
    ? value as Record<string, unknown>
    : {};
  return {
    repositoryUrl: normalizeText(record.repositoryUrl),
    repositoryName: normalizeText(record.repositoryName),
    pluginId: normalizeText(record.pluginId),
    pluginName: normalizeText(record.pluginName),
    pluginVersion: normalizeText(record.pluginVersion),
    sourceId: normalizeText(record.sourceId),
    sourceName: normalizeText(record.sourceName),
    lang: normalizeText(record.lang),
  };
}

function normalizeLibraryEntry(value: unknown): PersistedNovelLibraryEntry | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = normalizeText(record.id);
  const title = normalizeText(record.title);
  const path = normalizeText(record.path);
  if (!id || !title || !path) return null;

  return {
    id,
    title,
    author: normalizeText(record.author),
    description: normalizeText(record.description),
    coverUrl: normalizeNovelCoverUrl(record.coverUrl),
    path,
    status: normalizeText(record.status),
    tags: normalizeStringArray(Array.isArray(record.tags) ? record.tags : []),
    source: normalizeSourceIdentity(record.source),
    chapterCount: typeof record.chapterCount === "number" ? record.chapterCount : 0,
    addedAt: typeof record.addedAt === "number" ? record.addedAt : Date.now(),
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : Date.now(),
    ...(record.chaptersPending === true ? { chaptersPending: true } : {}),
  };
}

function createEmptyState(scopeInput: NovelRepositoryScopeInput = {}): PersistedNovelLibraryState {
  return {
    version: NOVEL_LIBRARY_STATE_VERSION,
    scopeKey: resolveNovelsProfileScope(normalizeScopeInput(scopeInput)),
    entries: [],
    chapters: [],
    progress: [],
    bookmarks: [],
    history: [],
    updatedAtMs: null,
  };
}

function readLegacyStateMap(storage = storageOrNull()): Record<string, PersistedNovelLibraryState> {
  if (!storage) return {};
  const raw = storage.getItem(NOVEL_LIBRARY_STATE_KEY);
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed).map(([scopeKey, state]) => [
        scopeKey,
        normalizeNovelLibraryState(state, { profileId: null, serverUrl: null }, scopeKey),
      ]),
    );
  } catch {
    return {};
  }
}

function writeLegacyStateMap(next: Record<string, PersistedNovelLibraryState>, storage = storageOrNull()) {
  if (!storage) return;
  storage.setItem(NOVEL_LIBRARY_STATE_KEY, JSON.stringify(next));
}

function deleteLegacyStateScope(scopeKey: string, storage = storageOrNull()) {
  if (!storage) return;
  const next = readLegacyStateMap(storage);
  if (!(scopeKey in next)) return;
  delete next[scopeKey];
  if (Object.keys(next).length === 0) {
    storage.removeItem?.(NOVEL_LIBRARY_STATE_KEY);
    return;
  }
  writeLegacyStateMap(next, storage);
}

function readLegacyNovelLibraryState(scopeInput: NovelRepositoryScopeInput = {}): PersistedNovelLibraryState | null {
  const scopeKey = resolveNovelsProfileScope(normalizeScopeInput(scopeInput));
  const legacy = readLegacyStateMap()[scopeKey];
  return legacy ? normalizeNovelLibraryState(legacy, scopeInput, scopeKey) : null;
}

function persistNovelLibraryStateCache(state: PersistedNovelLibraryState): PersistedNovelLibraryState {
  novelLibraryStateCache.set(state.scopeKey, state);
  return state;
}

export function normalizeNovelLibraryState(
  value: unknown,
  scopeInput: NovelRepositoryScopeInput = {},
  fallbackScopeKey = resolveNovelsProfileScope(normalizeScopeInput(scopeInput)),
): PersistedNovelLibraryState {
  if (!value || typeof value !== "object") {
    return createEmptyState(scopeInput);
  }

  const record = value as Record<string, unknown>;
  const normalized: PersistedNovelLibraryState = {
    version: NOVEL_LIBRARY_STATE_VERSION,
    scopeKey: normalizeText(record.scopeKey) ?? fallbackScopeKey,
    entries: Array.isArray(record.entries)
      ? record.entries.map((entry) => normalizeLibraryEntry(entry)).filter((entry): entry is PersistedNovelLibraryEntry => Boolean(entry))
      : [],
    chapters: Array.isArray(record.chapters)
      ? record.chapters.map((entry) => normalizeChapterEntry(entry)).filter((entry): entry is PersistedNovelChapterEntry => Boolean(entry))
      : [],
    progress: Array.isArray(record.progress)
      ? record.progress.map((entry) => normalizeProgressEntry(entry)).filter((entry): entry is EpigraphNovelProgressEntry => Boolean(entry))
      : [],
    bookmarks: Array.isArray(record.bookmarks)
      ? record.bookmarks.map((entry) => normalizeBookmarkEntry(entry)).filter((entry): entry is EpigraphNovelBookmarkEntry => Boolean(entry))
      : [],
    history: Array.isArray(record.history)
      ? record.history.map((entry) => normalizeHistoryEntry(entry)).filter((entry): entry is EpigraphNovelHistoryEntry => Boolean(entry))
      : [],
    updatedAtMs: typeof record.updatedAtMs === "number" ? record.updatedAtMs : null,
  };
  return repairReceivedNovelPercent(repairNovelProgressFromHistory(repairOrphanedNovelChapterReferences(normalized)));
}

/** One pass over every chapter; filtering them again for each novel took seconds in a large library. */
function groupChaptersByNovel(chapters: readonly PersistedNovelChapterEntry[]): Map<string, PersistedNovelChapterEntry[]> {
  const groups = new Map<string, PersistedNovelChapterEntry[]>();
  for (const chapter of chapters) {
    const group = groups.get(chapter.novelId);
    if (group) group.push(chapter);
    else groups.set(chapter.novelId, [chapter]);
  }
  return groups;
}

function repairOrphanedNovelChapterReferences(state: PersistedNovelLibraryState): PersistedNovelLibraryState {
  const chapterIdsByNovelAndPath = new Map<string, string>();
  const chapterIdsByCanonicalKey = new Map<string, string>();
  const referencedNovelIds = new Set<string>();
  const referencedWorkKeys = new Set<string>();
  for (const rows of [state.progress, state.bookmarks, state.history]) {
    for (const { novelId, chapterId } of rows) {
      if (!chapterId) continue;
      referencedNovelIds.add(novelId);
      const separator = chapterId.indexOf("|");
      if (separator > 0) referencedWorkKeys.add(chapterId.slice(0, separator));
    }
  }
  const chaptersByNovel = groupChaptersByNovel(state.chapters);
  for (const novel of state.entries) {
    const pluginId = novel.source.pluginId ?? novel.source.sourceId;
    const workKey = novelWorkIdentity(pluginId, novel.path);
    if (!referencedNovelIds.has(novel.id) && !(workKey && referencedWorkKeys.has(workKey))) continue;
    for (const chapter of chaptersByNovel.get(novel.id) ?? []) {
      const path = normalizeNovelPath(chapter.path);
      chapterIdsByNovelAndPath.set(`${novel.id}\u0000${path}`, chapter.id);
      if (workKey) chapterIdsByCanonicalKey.set(`${workKey}|${path}`, chapter.id);
    }
  }

  const remap = <T extends { novelId: string; chapterId?: string | null }>(items: T[]): T[] => items.map((item) => {
    if (!item.chapterId) return item;
    const separator = item.chapterId.indexOf("|");
    const canonical = separator > 0
      ? chapterIdsByCanonicalKey.get(`${item.chapterId.slice(0, separator)}|${normalizeNovelPath(item.chapterId.slice(separator + 1))}`)
      : undefined;
    const direct = chapterIdsByNovelAndPath.get(`${item.novelId}\u0000${normalizeNovelPath(item.chapterId)}`);
    const replacement = canonical ?? direct;
    return replacement && replacement !== item.chapterId ? { ...item, chapterId: replacement } : item;
  });

  const progress = remap(state.progress);
  const bookmarks = remap(state.bookmarks);
  const history = remap(state.history);
  return progress === state.progress && bookmarks === state.bookmarks && history === state.history
    ? state
    : { ...state, progress, bookmarks, history };
}

function repairNovelProgressFromHistory(state: PersistedNovelLibraryState): PersistedNovelLibraryState {
  let progressEntries = state.progress;
  let changed = false;
  const novelIds = new Set(state.entries.map((entry) => entry.id));
  const latestHistoryByNovel = new Map<string, EpigraphNovelHistoryEntry>();
  for (const row of state.history) {
    const novelId = resolveHistoryNovelId(novelIds, row);
    if (!novelId) continue;
    const latest = latestHistoryByNovel.get(novelId);
    if (!latest || row.readAt > latest.readAt) latestHistoryByNovel.set(novelId, row);
  }
  const chaptersByNovel = groupChaptersByNovel(state.chapters);
  for (const entry of state.entries) {
    const progress = progressEntries.find((candidate) => candidate.novelId === entry.id) ?? null;
    const latestHistory = latestHistoryByNovel.get(entry.id);
    if (!latestHistory?.chapterId) continue;
    if (progress?.locator?.trim() && progress.updatedAt >= latestHistory.readAt) continue;

    const chapters = sortNovelChaptersInReadingOrder(chaptersByNovel.get(entry.id) ?? []);
    const chapterIndex = chapters.findIndex((chapter) => chapter.id === latestHistory.chapterId);
    if (chapterIndex < 0 || chapters.length === 0) continue;
    const chapterFraction = chapters[chapterIndex].progress;
    const fraction = parseNovelScrollLocator(latestHistory.locator, latestHistory.chapterId) ?? chapterFraction ?? 0;
    const nextProgress: EpigraphNovelProgressEntry = {
      novelId: entry.id,
      chapterId: latestHistory.chapterId,
      chapterTitle: latestHistory.chapterTitle,
      progressPercent: (chapterIndex + fraction) / chapters.length,
      locator: latestHistory.locator
        ?? (chapterFraction == null ? null : createNovelScrollLocator(latestHistory.chapterId, fraction)),
      updatedAt: latestHistory.readAt,
    };
    progressEntries = [
      ...progressEntries.filter((candidate) => candidate.novelId !== entry.id),
      nextProgress,
    ];
    changed = true;
  }
  return changed ? { ...state, progress: progressEntries } : state;
}

/**
 * A position from another device can arrive with how far its chapter was read in place of how far the
 * novel was, so finishing one chapter there showed the whole novel as read here. A look at a chapter far
 * ahead did the same, and goes back to the furthest chapter really read.
 */
function repairReceivedNovelPercent(state: PersistedNovelLibraryState): PersistedNovelLibraryState {
  if (state.progress.length === 0) return state;
  const chaptersByNovel = groupChaptersByNovel(state.chapters);
  const novelIds = new Set(state.entries.map((entry) => entry.id));
  const historyByNovel = new Map<string, EpigraphNovelHistoryEntry[]>();
  for (const row of state.history) {
    const novelId = resolveHistoryNovelId(novelIds, row);
    if (!novelId) continue;
    const rows = historyByNovel.get(novelId);
    if (rows) rows.push(row);
    else historyByNovel.set(novelId, [row]);
  }
  let changed = false;
  const progress = state.progress.map((entry) => {
    const group = chaptersByNovel.get(entry.novelId);
    if (group) {
      const chapters = sortNovelChaptersInReadingOrder(group);
      const places = novelReadingPlaces(chapters, entry, historyByNovel.get(entry.novelId) ?? []);
      const reach = novelReach(chapters, places);
      const saved = chapters.findIndex((chapter) => chapter.id === entry.chapterId);
      const known = saved >= 0 && (places.isRead(saved) || places.fraction(saved) !== null);
      if (known && reach.chapterId !== entry.chapterId) {
        if (Math.abs(reach.percent - entry.progressPercent) < 1e-6) return entry;
        changed = true;
        return { ...entry, progressPercent: reach.percent };
      }
    }
    const chapter = group && entry.progressPercent > 0 && group.find((candidate) => candidate.id === entry.chapterId);
    if (!chapter) return entry;
    const fractions = [parseNovelScrollLocator(entry.locator, chapter.id), chapter.progress, chapter.unread ? null : 1];
    const fraction = fractions.find((value) => value != null && Math.abs(value - entry.progressPercent) < 1e-6);
    if (fraction == null) return entry;
    const progressPercent = (sortNovelChaptersInReadingOrder(group).indexOf(chapter) + fraction) / group.length;
    if (Math.abs(progressPercent - entry.progressPercent) < 1e-6) return entry;
    changed = true;
    return { ...entry, progressPercent };
  });
  return changed ? { ...state, progress } : state;
}

export function peekNovelLibraryState(
  scopeInput: NovelRepositoryScopeInput = {},
): PersistedNovelLibraryState {
  const scopeKey = resolveNovelsProfileScope(normalizeScopeInput(scopeInput));
  return novelLibraryStateCache.get(scopeKey)
    ?? readLegacyNovelLibraryState(scopeInput)
    ?? createEmptyState(scopeInput);
}

/** A detached reader window keeps the state it read and changed here; the main window writes the file. */
export function rememberNovelLibraryState(
  state: PersistedNovelLibraryState,
  scopeInput: NovelRepositoryScopeInput = {},
): PersistedNovelLibraryState {
  return persistNovelLibraryStateCache(normalizeNovelLibraryState(state, scopeInput));
}

export function resetNovelLibraryStateCacheForTests() {
  novelLibraryStateCache.clear();
  novelLibraryStateRevisions.clear();
  novelLibraryStateLoads.clear();
}

/** Puts what this window changed since `base` on top of `remote`, the file as it is now. */
export function mergeLocalNovelEdits(
  base: PersistedNovelLibraryState,
  local: PersistedNovelLibraryState,
  remote: PersistedNovelLibraryState,
): PersistedNovelLibraryState {
  const entries = mergeLocalRows(base.entries, local.entries, remote.entries, { key: (entry) => entry.id });
  const entryIds = new Set(entries.map((entry) => entry.id));
  const known = new Set([...base.entries, ...local.entries].map((entry) => entry.id));
  // Everything about a novel follows it when either side removed it.
  const stays = (row: { novelId: string }) => entryIds.has(row.novelId) || !known.has(row.novelId);
  return {
    ...remote,
    entries,
    chapters: mergeLocalRows(base.chapters, local.chapters, remote.chapters, {
      key: (chapter) => `${chapter.novelId}|${chapter.id}`,
      added: "last",
    }).filter(stays),
    progress: mergeLocalRows(base.progress, local.progress, remote.progress, {
      key: (progress) => progress.novelId,
      // The most advanced position wins, as it does between devices.
      both: (mine, theirs) => (theirs.progressPercent > mine.progressPercent ? theirs : mine),
      added: "last",
    }).filter(stays),
    bookmarks: mergeLocalRows(base.bookmarks, local.bookmarks, remote.bookmarks, {
      key: (bookmark) => `${bookmark.novelId}|${bookmark.chapterId}|${bookmark.savedAt}`,
    }).filter(stays),
    history: mergeLocalRows(base.history, local.history, remote.history, {
      key: (entry) => `${entry.novelId}|${entry.chapterId}`,
      both: (mine, theirs) => (theirs.readAt > mine.readAt ? theirs : mine),
    }).filter(stays),
  };
}

const STALE_WRITE_RETRIES = 5;

/** Writes a state that is already normalized. */
async function persistNovelLibraryStateToDesktop(
  state: PersistedNovelLibraryState,
  scopeInput: NovelRepositoryScopeInput = {},
  publishToV4 = true,
): Promise<PersistedNovelLibraryState> {
  const scope = normalizeScopeInput(scopeInput);
  let normalized = { ...state, updatedAtMs: Date.now() };
  let base = novelLibraryStateCache.get(normalized.scopeKey) ?? null;

  for (let attempt = 0; ; attempt += 1) {
    const expectedRevision = novelLibraryStateRevisions.get(normalized.scopeKey) ?? null;
    try {
      await invoke("write_novel_library_state", {
        contents: JSON.stringify(normalized, null, 2),
        profileId: scope.profileId,
        serverUrl: scope.serverUrl,
        publishToV4,
        ...(expectedRevision !== null ? { expectedRevision } : {}),
      });
      break;
    } catch (error) {
      if (!isStaleLibraryWrite(error) || attempt >= STALE_WRITE_RETRIES) throw error;
    }
    // Sync wrote the file after this window read it: take its version and save the edits on top.
    const raw = await invoke<string | null>("read_novel_library_state", { profileId: scope.profileId, serverUrl: scope.serverUrl });
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed) throw new Error(LIBRARY_STATE_STALE);
    recordNovelLibraryRevision(normalized.scopeKey, parsed);
    const disk = normalizeNovelLibraryState(parsed, scopeInput, normalized.scopeKey);
    normalized = { ...mergeLocalNovelEdits(base ?? disk, normalized, disk), updatedAtMs: Date.now() };
    base = disk;
  }

  deleteLegacyStateScope(normalized.scopeKey);
  return persistNovelLibraryStateCache(normalized);
}

export async function loadNovelLibraryState(
  scopeInput: NovelRepositoryScopeInput = {},
): Promise<PersistedNovelLibraryState> {
  const scope = normalizeScopeInput(scopeInput);
  const scopeKey = resolveNovelsProfileScope(scope);
  const cached = novelLibraryStateCache.get(scopeKey);
  if (cached) return cached;
  const loading = novelLibraryStateLoads.get(scopeKey);
  if (loading) return loading;
  const load = readStoredNovelLibraryState(scopeInput, scope, scopeKey).finally(() => {
    if (novelLibraryStateLoads.get(scopeKey) === load) novelLibraryStateLoads.delete(scopeKey);
  });
  novelLibraryStateLoads.set(scopeKey, load);
  return load;
}

async function readStoredNovelLibraryState(
  scopeInput: NovelRepositoryScopeInput,
  scope: { profileId: string | null; serverUrl: string | null },
  scopeKey: string,
): Promise<PersistedNovelLibraryState> {
  if (!canUseDesktopNovelStorage()) {
    const legacy = readLegacyNovelLibraryState(scopeInput) ?? createEmptyState(scopeInput);
    return persistNovelLibraryStateCache(legacy);
  }

  const raw = await invoke<string | null>("read_novel_library_state", {
    profileId: scope.profileId,
    serverUrl: scope.serverUrl,
  });

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      recordNovelLibraryRevision(scopeKey, parsed);
      const normalized = normalizeNovelLibraryState(parsed, scopeInput, scopeKey);
      const chapterReferencesRepaired = (["progress", "bookmarks", "history"] as const).some((field) => {
        const rawRows = Array.isArray(parsed?.[field]) ? parsed[field] as Array<Record<string, unknown>> : [];
        const normalizedRows = normalized[field];
        return rawRows.length <= normalizedRows.length && rawRows.some((row, index) =>
          (typeof row?.chapterId === "string" ? row.chapterId : null) !== (normalizedRows[index]?.chapterId ?? null),
        );
      });
      if (chapterReferencesRepaired) {
        return await persistNovelLibraryStateToDesktop(normalized, scopeInput).catch(() => persistNovelLibraryStateCache(normalized));
      }
      return persistNovelLibraryStateCache(normalized);
    } catch {
      return persistNovelLibraryStateCache(createEmptyState(scopeInput));
    }
  }

  const legacy = readLegacyNovelLibraryState(scopeInput);
  if (legacy) {
    return persistNovelLibraryStateToDesktop(legacy, scopeInput);
  }

  return persistNovelLibraryStateCache(createEmptyState(scopeInput));
}

export async function reloadNovelLibraryState(
  scopeInput: NovelRepositoryScopeInput = {},
  options: { strict?: boolean } = {},
): Promise<PersistedNovelLibraryState> {
  if (options.strict) return persistNovelLibraryStateCache(await loadNovelLibraryStateForRestore(scopeInput));
  const scope = normalizeScopeInput(scopeInput);
  const scopeKey = resolveNovelsProfileScope(scope);
  novelLibraryStateCache.delete(scopeKey);
  // Asked for after a change, so a read that started before it does not answer.
  novelLibraryStateLoads.delete(scopeKey);
  return loadNovelLibraryState(scopeInput);
}

/** Restore must not interpret corrupt destination storage as an empty library. */
export async function loadNovelLibraryStateForRestore(scopeInput: NovelRepositoryScopeInput = {}): Promise<PersistedNovelLibraryState> {
  const scope = normalizeScopeInput(scopeInput);
  const key = resolveNovelsProfileScope(scope);
  const raw = canUseDesktopNovelStorage()
    ? await invoke<string | null>("read_novel_library_state", { profileId: scope.profileId, serverUrl: scope.serverUrl })
    : storageOrNull()?.getItem(NOVEL_LIBRARY_STATE_KEY) ?? null;
  if (raw === null) return createEmptyState(scope);
  try {
    const parsed = JSON.parse(raw);
    const value = canUseDesktopNovelStorage() ? parsed : parsed[key];
    if (!value && !canUseDesktopNovelStorage()) return createEmptyState(scope);
    const arrays = ["entries", "chapters", "progress", "bookmarks", "history"] as const;
    // Sync wrote libraries it created without a scope key; the file is already this profile's.
    const scopeMatches = value?.scopeKey === key || (value?.scopeKey === null && canUseDesktopNovelStorage());
    if (!value || value.version !== 1 || !scopeMatches || arrays.some(k => !Array.isArray(value[k]))) throw Error();
    const normalized = normalizeNovelLibraryState(value, scope, key);
    if (arrays.some(k => normalized[k].length !== value[k].length)) throw Error();
    return normalized;
  } catch { throw Error("RESTORE_DESTINATION_CORRUPT"); }
}

export async function saveNovelLibraryState(
  state: PersistedNovelLibraryState,
  scopeInput: NovelRepositoryScopeInput = {},
  options: { publishToV4?: boolean } = {},
): Promise<PersistedNovelLibraryState> {
  const normalized = normalizeNovelLibraryState({
    ...state,
    updatedAtMs: Date.now(),
  }, scopeInput);

  if (!canUseDesktopNovelStorage()) {
    const stateMap = readLegacyStateMap();
    stateMap[normalized.scopeKey] = normalized;
    writeLegacyStateMap(stateMap);
    return persistNovelLibraryStateCache(normalized);
  }

  return persistNovelLibraryStateToDesktop(normalized, scopeInput, options.publishToV4 !== false);
}

export function upsertNovelInLibrary(
  state: PersistedNovelLibraryState,
  detail: NovelDetailRecord,
): PersistedNovelLibraryState {
  const now = Date.now();
  const existing = findNovelEntryByIdentity(state.entries, {
    id: detail.id,
    pluginId: detail.sourceId,
    path: detail.path,
  });
  const stableNovelId = existing?.id ?? detail.id;
  const previousNovelIds = new Set([detail.id, ...(existing ? [existing.id] : [])]);
  const nextEntry: PersistedNovelLibraryEntry = {
    id: stableNovelId,
    title: detail.title,
    author: detail.author,
    description: detail.description,
    coverUrl: normalizeNovelCoverUrl(detail.coverUrl) ?? normalizeNovelCoverUrl(existing?.coverUrl),
    path: detail.path,
    status: detail.status,
    tags: detail.tags,
    source: detail.source,
    chapterCount: detail.chapterCount,
    addedAt: existing?.addedAt ?? now,
    updatedAt: now,
  };

  // Keep the saved chapter list (and its read state) when the source answers with none.
  const previousChapters = state.chapters.filter((entry) => previousNovelIds.has(entry.novelId));
  const existingByPath = new Map(previousChapters.map((entry) => [normalizeNovelPath(entry.path), entry]));
  const nextChapters = detail.chapters.length === 0 && previousChapters.length > 0
    ? previousChapters.map((chapter) => ({ ...chapter, novelId: stableNovelId }))
    : detail.chapters.map((chapter) => {
    const existingChapter = existingByPath.get(normalizeNovelPath(chapter.path));
    return {
      id: existingChapter?.id ?? createNovelChapterId(stableNovelId, chapter.path),
      novelId: stableNovelId,
      path: chapter.path,
      title: chapter.title,
      order: chapter.order,
      ...((chapter.chapterNumber ?? existingChapter?.chapterNumber) == null
        ? {}
        : { chapterNumber: chapter.chapterNumber ?? existingChapter?.chapterNumber }),
      ...(existingChapter?.progress == null ? {} : { progress: existingChapter.progress }),
      releaseTime: chapter.releaseTime,
      unread: existingChapter?.unread ?? chapter.unread,
      updatedAt: existingChapter?.updatedAt ?? null,
      ...(existingChapter?.resetAt == null ? {} : { resetAt: existingChapter.resetAt }),
    } satisfies PersistedNovelChapterEntry;
  });
  const incomingChapterIds = new Map<string, string>();
  const stableIdByPath = new Map<string, string>();
  for (const chapter of nextChapters) {
    const path = normalizeNovelPath(chapter.path);
    if (!stableIdByPath.has(path)) stableIdByPath.set(path, chapter.id);
  }
  for (const chapter of detail.chapters) {
    const stableId = stableIdByPath.get(normalizeNovelPath(chapter.path));
    if (stableId !== undefined && stableId !== chapter.id) incomingChapterIds.set(chapter.id, stableId);
  }

  return {
    ...state,
    entries: [
      ...state.entries.filter((entry) => !previousNovelIds.has(entry.id)),
      nextEntry,
    ].sort((left, right) => right.updatedAt - left.updatedAt),
    chapters: [
      ...state.chapters.filter((entry) => !previousNovelIds.has(entry.novelId)),
      ...nextChapters,
    ].sort((left, right) => left.order - right.order),
    progress: remapNovelRowsToStableIds(state.progress, previousNovelIds, stableNovelId, previousChapters, nextChapters, detail.sourceId, detail.path, incomingChapterIds),
    bookmarks: remapNovelRowsToStableIds(state.bookmarks, previousNovelIds, stableNovelId, previousChapters, nextChapters, detail.sourceId, detail.path, incomingChapterIds),
    history: remapNovelRowsToStableIds(state.history, previousNovelIds, stableNovelId, previousChapters, nextChapters, detail.sourceId, detail.path, incomingChapterIds),
    updatedAtMs: now,
  };
}

function remapNovelRowsToStableIds<T extends { novelId: string; chapterId?: string | null }>(
  rows: T[],
  previousNovelIds: ReadonlySet<string>,
  stableNovelId: string,
  previousChapters: readonly PersistedNovelChapterEntry[],
  nextChapters: readonly PersistedNovelChapterEntry[],
  pluginId: string,
  novelPath: string,
  incomingChapterIds: ReadonlyMap<string, string>,
): T[] {
  const chapterIds = new Map<string, string>(incomingChapterIds);
  const chapterIdsByPath = new Map(nextChapters.map((chapter) => [normalizeNovelPath(chapter.path), chapter.id]));
  const workIdentity = novelWorkIdentity(pluginId, novelPath);
  for (const oldChapter of previousChapters) {
    const nextId = chapterIdsByPath.get(normalizeNovelPath(oldChapter.path));
    if (nextId) chapterIds.set(oldChapter.id, nextId);
  }
  if (workIdentity) {
    for (const chapter of nextChapters) {
      chapterIds.set(`${workIdentity}|${normalizeNovelPath(chapter.path)}`, chapter.id);
    }
  }
  return rows.map((row) => {
    const chapterId = row.chapterId ? chapterIds.get(row.chapterId) ?? row.chapterId : row.chapterId;
    if (!previousNovelIds.has(row.novelId) && chapterId === row.chapterId) return row;
    return {
      ...row,
      novelId: previousNovelIds.has(row.novelId) ? stableNovelId : row.novelId,
      ...(chapterId !== row.chapterId ? { chapterId } : {}),
    };
  });
}

export function removeNovelFromLibraryState(
  state: PersistedNovelLibraryState,
  novelId: string,
): PersistedNovelLibraryState {
  return {
    ...state,
    entries: state.entries.filter((entry) => entry.id !== novelId),
    chapters: state.chapters.filter((entry) => entry.novelId !== novelId),
    progress: state.progress.filter((entry) => entry.novelId !== novelId),
    bookmarks: state.bookmarks.filter((entry) => entry.novelId !== novelId),
    history: state.history.filter((entry) => entry.novelId !== novelId),
    updatedAtMs: Date.now(),
  };
}

/** Puts back everything removeNovelFromLibraryState took out, as it was in `before`. */
export function restoreNovelToLibraryState(
  state: PersistedNovelLibraryState,
  before: PersistedNovelLibraryState,
  novelId: string,
): PersistedNovelLibraryState {
  const without = removeNovelFromLibraryState(state, novelId);
  return {
    ...without,
    entries: [...without.entries, ...before.entries.filter((entry) => entry.id === novelId)],
    chapters: [...without.chapters, ...before.chapters.filter((entry) => entry.novelId === novelId)],
    progress: [...without.progress, ...before.progress.filter((entry) => entry.novelId === novelId)],
    bookmarks: [...without.bookmarks, ...before.bookmarks.filter((entry) => entry.novelId === novelId)],
    history: [...without.history, ...before.history.filter((entry) => entry.novelId === novelId)],
  };
}

export function getNovelLibraryEntry(
  state: PersistedNovelLibraryState,
  novelId: string,
): PersistedNovelLibraryEntry | null {
  return state.entries.find((entry) => entry.id === novelId) ?? null;
}

export function getNovelLibraryChapters(
  state: PersistedNovelLibraryState,
  novelId: string,
): PersistedNovelChapterEntry[] {
  return sortNovelChaptersInReadingOrder(state.chapters.filter((entry) => entry.novelId === novelId));
}

export function sortNovelChaptersInReadingOrder<T extends { order: number; chapterNumber?: number | null }>(
  chapters: readonly T[],
): T[] {
  const chapterNumbers = chapters.map((chapter) => chapter.chapterNumber);
  const hasUnambiguousChapterNumbers = chapterNumbers.every((number) => typeof number === "number" && Number.isFinite(number) && number >= 0)
    && new Set(chapterNumbers).size === chapters.length;
  return [...chapters].sort(hasUnambiguousChapterNumbers
    ? (left, right) => left.chapterNumber! - right.chapterNumber!
    : (left, right) => left.order - right.order);
}

export function isNovelInLibrary(
  state: PersistedNovelLibraryState,
  novelId: string,
): boolean {
  return state.entries.some((entry) => entry.id === novelId);
}

export function getNovelProgressEntry(
  state: PersistedNovelLibraryState,
  novelId: string,
): EpigraphNovelProgressEntry | null {
  return state.progress.find((entry) => entry.novelId === novelId) ?? null;
}

export function getNovelBookmarkEntries(
  state: PersistedNovelLibraryState,
  novelId: string,
): EpigraphNovelBookmarkEntry[] {
  return state.bookmarks
    .filter((entry) => entry.novelId === novelId)
    .sort((left, right) => right.savedAt - left.savedAt);
}

export function getNovelHistoryEntries(
  state: PersistedNovelLibraryState,
  novelId: string,
): EpigraphNovelHistoryEntry[] {
  const novelIds = new Set(state.entries.map((entry) => entry.id));
  return state.history
    .filter((entry) => entry.novelId === novelId || resolveHistoryNovelId(novelIds, entry) === novelId)
    .sort((left, right) => right.readAt - left.readAt);
}

/** Synced history carries the portable novel id; its local chapter id still names the library entry. */
export function resolveNovelHistoryNovelId(
  state: PersistedNovelLibraryState,
  entry: EpigraphNovelHistoryEntry,
): string | null {
  return resolveHistoryNovelId(new Set(state.entries.map((candidate) => candidate.id)), entry);
}

function resolveHistoryNovelId(novelIds: ReadonlySet<string>, entry: EpigraphNovelHistoryEntry): string | null {
  if (novelIds.has(entry.novelId)) return entry.novelId;
  const chapterId = entry.chapterId ?? "";
  const separator = chapterId.lastIndexOf(":");
  if (!chapterId.startsWith("chapter:") || separator <= "chapter:".length) return null;
  const novelId = chapterId.slice("chapter:".length, separator);
  return novelIds.has(novelId) ? novelId : null;
}

export interface NovelReadingHistoryItem {
  novel: PersistedNovelLibraryEntry;
  entry: EpigraphNovelHistoryEntry;
}

/** Newest first, one row per chapter; rows without a read time or a library work are left out. */
export function getNovelReadingHistory(state: PersistedNovelLibraryState): NovelReadingHistoryItem[] {
  const novels = new Map(state.entries.map((entry) => [entry.id, entry] as const));
  const novelIds = new Set(novels.keys());
  const seen = new Set<string>();
  const items: NovelReadingHistoryItem[] = [];
  for (const entry of [...state.history].sort((left, right) => right.readAt - left.readAt)) {
    if (!(entry.readAt > 0)) continue;
    const novelId = resolveHistoryNovelId(novelIds, entry);
    const novel = novelId ? novels.get(novelId) : undefined;
    if (!novel) continue;
    const key = `${novel.id}::${entry.chapterId ?? entry.chapterTitle ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ novel, entry });
  }
  return items;
}

/** What tells how far each chapter of a novel was read, chapters in reading order. */
function novelReadingPlaces(
  chapters: readonly PersistedNovelChapterEntry[],
  progress: EpigraphNovelProgressEntry | null,
  history: readonly EpigraphNovelHistoryEntry[],
): ReadingPlaces {
  const visits = new Map<string, { locator: string | null | undefined; at: number }[]>();
  const visit = (chapterId: string | null | undefined, locator: string | null | undefined, at: number) => {
    if (!chapterId) return;
    const known = visits.get(chapterId);
    if (known) known.push({ locator, at });
    else visits.set(chapterId, [{ locator, at }]);
  };
  if (progress) visit(progress.chapterId, progress.locator, progress.updatedAt);
  for (const entry of history) visit(entry.chapterId, entry.locator, entry.readAt);
  return {
    isRead: (index) => !chapters[index].unread,
    fraction: (index) => {
      const chapter = chapters[index];
      // Marked unread here or on another device, a chapter starts over; what was read before no longer counts.
      const startedOverAt = Math.max(chapter.resetAt ?? 0, chapter.progress === 0 ? chapter.updatedAt ?? 0 : 0);
      let furthest = getNovelPartialChapterFraction(chapter);
      for (const { locator, at } of visits.get(chapter.id) ?? []) {
        // A bare chapter id says where the reader was, not how far.
        const known = locator === chapter.id ? null : parseNovelScrollLocator(locator, chapter.id);
        const fraction = at > startedOverAt ? known : 0;
        if (fraction !== null) furthest = Math.max(furthest ?? 0, fraction);
      }
      return furthest;
    },
  };
}

/**
 * How much of the novel is behind the reader: up to the furthest chapter read or being read. A look at a chapter
 * far ahead, or reading an earlier one again, does not move it.
 */
function novelReach(
  chapters: readonly PersistedNovelChapterEntry[],
  places: ReadingPlaces,
): { chapterId: string | null; percent: number } {
  if (chapters.length === 0) return { chapterId: null, percent: 0 };
  let index = furthestReadIndex(chapters.length, places);
  let fraction = index >= 0 && places.isRead(index) ? 1 : places.fraction(Math.max(0, index)) ?? 0;
  const next = index >= 0 && fraction === 1 && index + 1 < chapters.length ? places.fraction(index + 1) ?? 0 : 0;
  if (next > 0) { index += 1; fraction = next; }
  index = Math.max(0, index);
  return { chapterId: chapters[index].id, percent: (index + fraction) / chapters.length };
}

function novelStateReadingPlaces(
  state: PersistedNovelLibraryState,
  novelId: string,
  chapters: readonly PersistedNovelChapterEntry[],
): ReadingPlaces {
  return novelReadingPlaces(chapters, getNovelProgressEntry(state, novelId), getNovelHistoryEntries(state, novelId));
}

/** How far an unread chapter was read, between 0 and 1; null when it was not started. */
export function getNovelChapterFraction(
  state: PersistedNovelLibraryState,
  novelId: string,
  chapterId: string,
): number | null {
  const chapter = state.chapters.find((entry) => entry.novelId === novelId && entry.id === chapterId);
  const fraction = chapter?.unread ? novelStateReadingPlaces(state, novelId, [chapter]).fraction(0) : null;
  return fraction !== null && fraction > 0 && fraction < 1 ? fraction : null;
}

/** The unread chapters of a novel that were read in part. */
export function getNovelStartedChapterIds(state: PersistedNovelLibraryState, novelId: string): Set<string> {
  const chapters = state.chapters.filter((entry) => entry.novelId === novelId && entry.unread);
  const places = novelStateReadingPlaces(state, novelId, chapters);
  return new Set(chapters.filter((_, index) => (places.fraction(index) ?? 0) > 0).map((entry) => entry.id));
}

/** The chapter "Continue reading" goes by, or null when the novel was never opened. */
export function getNovelLastReadChapterId(
  state: PersistedNovelLibraryState,
  novelId: string,
): string | null {
  const opened = getNovelLatestVisitedChapterId(state, novelId) !== null
    || state.chapters.some((chapter) => chapter.novelId === novelId && !chapter.unread);
  return opened ? getNovelResumeChapter(state, novelId)?.id ?? null : null;
}

function getNovelLatestVisitedChapterId(
  state: PersistedNovelLibraryState,
  novelId: string,
): string | null {
  const chapters = state.chapters.filter((chapter) => chapter.novelId === novelId);
  const chapterIds = new Set(chapters.map((chapter) => chapter.id));
  const progress = getNovelProgressEntry(state, novelId);
  const savedChapterId = progress?.chapterId && chapterIds.has(progress.chapterId) ? progress.chapterId : null;
  const latestHistory = getNovelHistoryEntries(state, novelId)
    .find((entry) => entry.chapterId && chapterIds.has(entry.chapterId));
  if (latestHistory?.chapterId && (!savedChapterId || !progress?.locator || latestHistory.readAt > progress.updatedAt)) {
    return latestHistory.chapterId;
  }
  if (savedChapterId) return savedChapterId;

  // Sync can provide chapter progress before a saved reading position is available.
  const partialChapters = chapters.filter((chapter) => getNovelPartialChapterFraction(chapter) !== null);
  let latestPartial: PersistedNovelChapterEntry | undefined;
  for (const chapter of sortNovelChaptersInReadingOrder(partialChapters)) {
    if (!latestPartial || (chapter.updatedAt ?? 0) >= (latestPartial.updatedAt ?? 0)) latestPartial = chapter;
  }
  return latestPartial?.id ?? null;
}

export function getNovelPartialChapterFraction(chapter: PersistedNovelChapterEntry | undefined): number | null {
  const fraction = chapter?.progress;
  return chapter?.unread && fraction != null && fraction > 0 && fraction < 1 ? fraction : null;
}

export function getNovelResumeChapter(
  state: PersistedNovelLibraryState,
  novelId: string,
): PersistedNovelChapterEntry | null {
  const chapters = getNovelLibraryChapters(state, novelId);
  if (chapters.length === 0) return null;

  const visitedId = getNovelLatestVisitedChapterId(state, novelId);
  const places = novelStateReadingPlaces(state, novelId, chapters);
  return chapters[resumeIndex(chapters.length, places, chapters.findIndex((chapter) => chapter.id === visitedId))] ?? null;
}

/** What the reader needs to open a novel where it was left, or null when the novel cannot be read yet. */
export function getNovelReaderTarget(
  state: PersistedNovelLibraryState,
  novelId: string,
): ActiveNovelReaderState | null {
  const entry = getNovelLibraryEntry(state, novelId);
  const chapter = getNovelResumeChapter(state, novelId);
  const sourceId = entry?.source.sourceId ?? entry?.source.pluginId;
  if (!chapter || !sourceId) return null;
  return { novelId, chapterId: chapter.id, chapterPath: chapter.path, chapterTitle: chapter.title, sourceId };
}

export function getNovelReadStats(
  state: PersistedNovelLibraryState,
  novelId: string,
): {
  total: number;
  read: number;
  unread: number;
  progressPercent: number;
} {
  const chapters = getNovelLibraryChapters(state, novelId);
  const total = chapters.length;
  const read = chapters.filter((entry) => !entry.unread).length;
  const unread = total - read;
  const progress = getNovelProgressEntry(state, novelId);
  return {
    total,
    read,
    unread,
    progressPercent: progress?.progressPercent ?? (total > 0 ? read / total : 0),
  };
}

export function isNovelChapterBookmarked(
  state: PersistedNovelLibraryState,
  input: {
    novelId: string;
    chapterId?: string | null;
    locator?: string | null;
  },
): boolean {
  return state.bookmarks.some((entry) => (
    entry.novelId === input.novelId
    && (
      (input.chapterId && entry.chapterId === input.chapterId)
      || (input.locator && entry.locator === input.locator)
    )
  ));
}

export function toggleNovelChapterBookmark(
  state: PersistedNovelLibraryState,
  input: {
    novelId: string;
    chapterId: string;
    chapterTitle: string;
    locator?: string | null;
    label?: string | null;
  },
): PersistedNovelLibraryState {
  const matchesBookmark = (entry: EpigraphNovelBookmarkEntry) => (
    entry.novelId === input.novelId
    && (
      entry.chapterId === input.chapterId
      || (input.locator ? entry.locator === input.locator : false)
    )
  );

  if (state.bookmarks.some(matchesBookmark)) {
    return {
      ...state,
      bookmarks: state.bookmarks.filter((entry) => !matchesBookmark(entry)),
      updatedAtMs: Date.now(),
    };
  }

  return {
    ...state,
    bookmarks: [
      {
        novelId: input.novelId,
        chapterId: input.chapterId,
        chapterTitle: input.chapterTitle,
        locator: input.locator ?? input.chapterId,
        label: input.label ?? input.chapterTitle,
        savedAt: Date.now(),
      },
      ...state.bookmarks,
    ],
    updatedAtMs: Date.now(),
  };
}

export function markNovelChapterRead(
  state: PersistedNovelLibraryState,
  input: {
    novelId: string;
    chapterId: string;
    chapterTitle: string;
  },
): PersistedNovelLibraryState {
  return updateNovelReadingProgress(state, {
    ...input,
    chapterProgress: 1,
    completed: true,
  });
}

export function createNovelScrollLocator(chapterId: string, chapterProgress: number): string {
  const normalized = Math.max(0, Math.min(1, chapterProgress));
  return `scroll:${encodeURIComponent(chapterId)}:${normalized.toFixed(6)}`;
}

export function parseNovelScrollLocator(
  locator: string | null | undefined,
  chapterId: string,
): number | null {
  if (!locator) return null;
  if (locator === chapterId) return 0;
  if (!locator.startsWith("scroll:")) return null;
  const separator = locator.lastIndexOf(":");
  if (separator <= "scroll:".length) return null;
  try {
    if (decodeURIComponent(locator.slice("scroll:".length, separator)) !== chapterId) return null;
  } catch {
    return null;
  }
  const value = Number(locator.slice(separator + 1));
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : null;
}

export function updateNovelReadingProgress(
  state: PersistedNovelLibraryState,
  input: {
    novelId: string;
    chapterId: string;
    chapterTitle: string;
    chapterProgress: number;
    completed?: boolean;
    updatedAt?: number;
    /** Fraction of the chapter that counts as read (Settings › Reader › Mark read at); 0.95 when unset. */
    markReadAt?: number;
  },
): PersistedNovelLibraryState {
  const chapters = getNovelLibraryChapters(state, input.novelId);
  const chapterIndex = chapters.findIndex((entry) => entry.id === input.chapterId);
  if (chapterIndex < 0 || chapters.length === 0) return state;

  const currentProgress = getNovelProgressEntry(state, input.novelId);
  // Coming back to a chapter left halfway, after another one, does not take it back to where the scroll starts.
  const previousFraction = Math.max(
    currentProgress?.chapterId === input.chapterId ? parseNovelScrollLocator(currentProgress.locator, input.chapterId) ?? 0 : 0,
    getNovelChapterFraction(state, input.novelId, input.chapterId) ?? 0,
  );
  const requestedFraction = Math.max(0, Math.min(1, input.chapterProgress));
  const reachesEnd = input.completed === true || requestedFraction >= (input.markReadAt ?? 0.95);
  const chapterProgress = reachesEnd ? 1 : Math.max(previousFraction, requestedFraction);
  const updatedAt = input.updatedAt ?? Date.now();
  const locator = createNovelScrollLocator(input.chapterId, chapterProgress);
  const nextChapters = state.chapters.map((entry) => entry.id === input.chapterId && reachesEnd
    ? { ...entry, unread: false }
    : entry);
  const historyEntry: EpigraphNovelHistoryEntry = {
    novelId: input.novelId,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    locator,
    readAt: updatedAt,
  };

  const history = [
    historyEntry,
    ...state.history.filter((entry) => !(entry.novelId === input.novelId && entry.chapterId === input.chapterId)),
  ].slice(0, 200);
  const progressEntry: EpigraphNovelProgressEntry = {
    novelId: input.novelId,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    progressPercent: 0,
    locator,
    updatedAt,
  };
  const next = {
    ...state,
    chapters: nextChapters,
    progress: [...state.progress.filter((entry) => entry.novelId !== input.novelId), progressEntry],
    history,
    updatedAtMs: updatedAt,
  };
  const read = reachesEnd
    ? chapters.map((entry, index) => index === chapterIndex ? { ...entry, unread: false } : entry)
    : chapters;
  progressEntry.progressPercent = novelReach(read, novelStateReadingPlaces(next, input.novelId, read)).percent;
  return next;
}

/**
 * Marks chapters read or unread by hand. A read or half-read chapter marked unread starts over from its top;
 * otherwise reading progress and history stay as the reader left them.
 */
export function setNovelChaptersRead(
  state: PersistedNovelLibraryState,
  novelId: string,
  chapterIds: Iterable<string>,
  read: boolean,
): PersistedNovelLibraryState {
  const ids = new Set(chapterIds);
  const now = Date.now();
  const startedIds = read ? new Set<string>() : getNovelStartedChapterIds(state, novelId);
  const changed = new Set<string>();
  const chapters = state.chapters.map((entry) => {
    if (entry.novelId !== novelId || !ids.has(entry.id)) return entry;
    if (entry.unread === !read && (read || !startedIds.has(entry.id))) return entry;
    changed.add(entry.id);
    return read ? { ...entry, unread: false } : { ...entry, unread: true, progress: 0, resetAt: now };
  });
  if (!changed.size) return state;
  const next = { ...state, chapters, updatedAtMs: now };
  const novelChapters = getNovelLibraryChapters(next, novelId);
  const history = getNovelHistoryEntries(state, novelId);
  next.progress = state.progress.map((entry) => {
    if (entry.novelId !== novelId) return entry;
    const { chapterId } = entry;
    const place = !read && chapterId && changed.has(chapterId)
      ? { ...entry, locator: createNovelScrollLocator(chapterId, 0) }
      : entry;
    return { ...place, progressPercent: novelReach(novelChapters, novelReadingPlaces(novelChapters, place, history)).percent };
  });
  return next;
}

export function buildNovelDetailRecordFromLibrary(
  entry: PersistedNovelLibraryEntry,
  chapters: PersistedNovelChapterEntry[],
): NovelDetailRecord {
  return {
    id: entry.id,
    sourceId: entry.source?.sourceId ?? entry.source?.pluginId ?? "unknown",
    title: entry.title,
    path: entry.path,
    coverUrl: entry.coverUrl,
    author: entry.author,
    description: entry.description,
    status: entry.status,
    tags: entry.tags,
    chapterCount: entry.chapterCount,
    chapters: chapters.map((chapter) => ({
      id: chapter.id,
      novelId: chapter.novelId,
      path: chapter.path,
      title: chapter.title,
      order: chapter.order,
      ...(chapter.chapterNumber == null ? {} : { chapterNumber: chapter.chapterNumber }),
      releaseTime: chapter.releaseTime,
      unread: chapter.unread,
    })),
    source: entry.source,
  };
}

export function buildNovelDetailRecordId(sourceId: string, path: string): string {
  return createNovelLibraryId(sourceId, path);
}

export function snapshotNovelLibraryStateSlice(
  state: PersistedNovelLibraryState,
  novelId: string,
): NovelMigrationStateSlice {
  const entry = getNovelLibraryEntry(state, novelId);
  const chapters = getNovelLibraryChapters(state, novelId);
  const snapshotEntry: NovelMigrationEntrySnapshot | null = entry
    ? {
        id: entry.id,
        title: entry.title,
        author: entry.author,
        description: entry.description,
        coverUrl: entry.coverUrl,
        path: entry.path,
        status: entry.status,
        tags: [...entry.tags],
        chapterCount: entry.chapterCount,
        addedAt: entry.addedAt,
        updatedAt: entry.updatedAt,
        source: {
          repositoryUrl: entry.source.repositoryUrl,
          repositoryName: entry.source.repositoryName ?? null,
          pluginId: entry.source.pluginId,
          pluginName: entry.source.pluginName ?? null,
          pluginVersion: entry.source.pluginVersion ?? null,
          sourceId: entry.source.sourceId,
          sourceName: entry.source.sourceName ?? null,
          lang: entry.source.lang ?? null,
        },
      }
    : null;

  const snapshotChapters: NovelMigrationChapterSnapshot[] = chapters.map((chapter) => ({
    id: chapter.id,
    novelId: chapter.novelId,
    path: chapter.path,
    title: chapter.title,
    order: chapter.order,
    ...(chapter.chapterNumber == null ? {} : { chapterNumber: chapter.chapterNumber }),
    releaseTime: chapter.releaseTime,
    unread: chapter.unread,
    updatedAt: chapter.updatedAt ?? null,
  }));

  return {
    scopeKey: state.scopeKey,
    entry: snapshotEntry,
    chapters: snapshotChapters,
    progress: state.progress
      .filter((progress) => progress.novelId === novelId)
      .map((progress) => ({ ...progress })),
    bookmarks: state.bookmarks
      .filter((bookmark) => bookmark.novelId === novelId)
      .map((bookmark) => ({ ...bookmark })),
    history: state.history
      .filter((entryItem) => entryItem.novelId === novelId)
      .map((entryItem) => ({ ...entryItem })),
  };
}

export function restoreNovelLibraryStateSlice(
  state: PersistedNovelLibraryState,
  slice: NovelMigrationStateSlice,
): PersistedNovelLibraryState {
  const novelId = slice.entry?.id
    ?? slice.chapters[0]?.novelId
    ?? normalizeProgressEntry(slice.progress[0])?.novelId
    ?? null;
  if (!novelId) {
    return state;
  }

  const withoutNovel = removeNovelFromLibraryState(state, novelId);
  if (!slice.entry) {
    return withoutNovel;
  }

  return {
    ...withoutNovel,
    entries: [...withoutNovel.entries, {
      ...slice.entry,
      source: normalizeSourceIdentity(slice.entry.source),
      tags: [...slice.entry.tags],
    }].sort((left, right) => right.updatedAt - left.updatedAt),
    chapters: [...withoutNovel.chapters, ...slice.chapters.map((chapter) => ({ ...chapter }))].sort((left, right) => left.order - right.order),
    progress: [
      ...withoutNovel.progress,
      ...slice.progress.map(normalizeProgressEntry).filter((entry): entry is EpigraphNovelProgressEntry => entry !== null),
    ],
    bookmarks: [
      ...withoutNovel.bookmarks,
      ...slice.bookmarks.map(normalizeBookmarkEntry).filter((entry): entry is EpigraphNovelBookmarkEntry => entry !== null),
    ],
    history: [
      ...slice.history.map(normalizeHistoryEntry).filter((entry): entry is EpigraphNovelHistoryEntry => entry !== null),
      ...withoutNovel.history,
    ].slice(0, 200),
    updatedAtMs: Date.now(),
  };
}
