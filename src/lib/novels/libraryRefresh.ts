import { translate } from "../i18n/runtime";
import type { NovelRepositoryScopeInput } from "./repositoryState";
import {
  loadNovelLibraryState,
  reloadNovelLibraryState,
  saveNovelLibraryState,
} from "./libraryState";
import { saveCachedNovelChapter } from "./offlineChapters";
import { readInstalledNovelChapter, readInstalledNovelDetails } from "./sources";
import { classifySourceAccessError, sourceAccessErrorMessage } from "../sourceAccess";
import {
  createNovelChapterId,
  findNovelEntryByIdentity,
  normalizeNovelPath,
  normalizeNovelCoverUrl,
  novelWorkIdentity,
  type NovelDetailRecord,
  type PersistedNovelChapterEntry,
  type PersistedNovelLibraryEntry,
  type PersistedNovelLibraryState,
} from "./domain";

export interface RefreshedNovelChapter {
  novelId: string;
  novelTitle: string;
  sourceId: string;
  sourceName: string;
  coverUrl: string | null;
  chapterId: string;
  chapterPath: string;
  chapterTitle: string;
  releaseTime: number | null;
  previousChapterCount: number;
  nextChapterCount: number;
  createdAt: number;
}

export interface NovelRefreshNotificationGroup {
  novelId: string;
  novelTitle: string;
  thumbnailUrl: string | null;
  sourceName: string;
  chapterTitles: string[];
  previousChapterCount: number;
  nextChapterCount: number;
}

export interface RefreshNovelLibraryFailure {
  novelId: string;
  title: string;
  sourceId: string;
  sourceName: string;
  error: string;
  errorType?: ReturnType<typeof classifySourceAccessError>["errorType"];
  actionUrl?: string;
  retrySourceId?: string;
  retryKind?: "novels-source";
  recoveryHint?: "flaresolverr" | "webview" | "external-browser";
}

export interface RefreshNovelLibraryProgress {
  checked: number;
  total: number;
  currentTitle: string | null;
  newChapters: number;
  failed: number;
}

export interface RefreshNovelLibraryResult {
  state: PersistedNovelLibraryState;
  checked: number;
  total: number;
  updated: number;
  failed: number;
  newChapters: number;
  newChapterEntries: RefreshedNovelChapter[];
  failures: RefreshNovelLibraryFailure[];
  /** The signal stopped the run before every novel was checked. */
  stopped: boolean;
}

export interface RefreshNovelLibraryOptions {
  categoryNovelIds?: readonly string[] | null;
  concurrency?: number;
  downloadNewChapters?: boolean;
  excludedNovelIds?: readonly string[] | null;
  onlyOngoing?: boolean;
  pauseMs?: number;
  /** Background source hydration updates this device's cache without publishing a V4 delta. */
  publishToV4?: boolean;
  sourceIds?: readonly string[] | null;
  onProgress?: (progress: RefreshNovelLibraryProgress) => void;
  /** Stops the run before the next novel; what was already refreshed is kept and saved. */
  signal?: AbortSignal;
}

let activeNovelUpdate: Promise<RefreshNovelLibraryResult> | null = null;

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function errorMessage(error: unknown): string {
  return sourceAccessErrorMessage(error);
}

function sourceIdForNovelEntry(entry: PersistedNovelLibraryEntry): string | null {
  return entry.source?.pluginId ?? entry.source?.sourceId ?? null;
}

function sourceNameForNovelEntry(entry: PersistedNovelLibraryEntry): string {
  return entry.source?.sourceName ?? entry.source?.pluginName ?? sourceIdForNovelEntry(entry) ?? translate("libraryUpdate_unknownSource");
}

function sourceScopedNovelEntries(entries: PersistedNovelLibraryEntry[], sourceIds?: readonly string[] | null) {
  if (!sourceIds?.length) return entries;
  const allowed = new Set(sourceIds.map(String));
  return entries.filter((entry) => {
    const sourceId = sourceIdForNovelEntry(entry);
    return sourceId ? allowed.has(sourceId) : false;
  });
}

export function isNovelUpdateOngoingStatus(status: string | null | undefined): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  return normalized === "ongoing" || normalized === "releasing";
}

export function shouldRefreshNovelEntry(
  entry: PersistedNovelLibraryEntry,
  options: Pick<RefreshNovelLibraryOptions, "categoryNovelIds" | "excludedNovelIds" | "onlyOngoing"> = {},
): boolean {
  if (options.excludedNovelIds && options.excludedNovelIds.length > 0) {
    const excluded = new Set(options.excludedNovelIds);
    if (excluded.has(entry.id)) return false;
  }
  if (options.categoryNovelIds && options.categoryNovelIds.length > 0) {
    const allowed = new Set(options.categoryNovelIds);
    if (!allowed.has(entry.id)) return false;
  }
  if (options.onlyOngoing && !isNovelUpdateOngoingStatus(entry.status)) return false;
  return true;
}

export function groupRefreshedNovelChaptersForNotifications(
  chapters: readonly RefreshedNovelChapter[],
): NovelRefreshNotificationGroup[] {
  return Array.from(
    chapters.reduce((map, chapter) => {
      const current = map.get(chapter.novelId) ?? {
        novelId: chapter.novelId,
        novelTitle: chapter.novelTitle,
        thumbnailUrl: chapter.coverUrl,
        sourceName: chapter.sourceName,
        chapterTitles: [] as string[],
        previousChapterCount: chapter.previousChapterCount,
        nextChapterCount: chapter.nextChapterCount,
      };
      current.chapterTitles.push(chapter.chapterTitle);
      current.previousChapterCount = Math.min(current.previousChapterCount, chapter.previousChapterCount);
      current.nextChapterCount = Math.max(current.nextChapterCount, chapter.nextChapterCount);
      map.set(chapter.novelId, current);
      return map;
    }, new Map<string, NovelRefreshNotificationGroup>()),
  ).map(([, value]) => value);
}

function remapNovelReferences<T extends { novelId: string; chapterId?: string | null }>(
  items: T[],
  novelIds: ReadonlySet<string>,
  novelId: string,
  chapterIdMap: ReadonlyMap<string, string>,
  workIdentity: string | null,
  chapterIdByPath: ReadonlyMap<string, string>,
): T[] {
  return items.map((item) => {
    let chapterId = item.chapterId;
    if (chapterId) {
      const direct = chapterIdMap.get(chapterId);
      if (direct) chapterId = direct;
      else if (workIdentity && chapterId.includes("|")) {
        const [workKey, ...pathParts] = chapterId.split("|");
        if (workKey === workIdentity) {
          const healed = chapterIdByPath.get(normalizeNovelPath(pathParts.join("|")));
          if (healed) chapterId = healed;
        }
      }
    }
    if (!novelIds.has(item.novelId) && chapterId === item.chapterId) return item;
    return {
      ...item,
      novelId: novelIds.has(item.novelId) ? novelId : item.novelId,
      ...(chapterId !== item.chapterId ? { chapterId } : {}),
    };
  });
}

export function mergeNovelDetailIntoLibraryState(
  state: PersistedNovelLibraryState,
  previousEntry: PersistedNovelLibraryEntry,
  detail: NovelDetailRecord,
  createdAt = Date.now(),
): { state: PersistedNovelLibraryState; newChapters: RefreshedNovelChapter[] } {
  const matchedEntry = findNovelEntryByIdentity(state.entries, {
    id: previousEntry.id,
    pluginId: detail.sourceId,
    path: detail.path,
  }) ?? previousEntry;
  const stableNovelId = matchedEntry.id;
  const previousNovelIds = new Set([previousEntry.id, matchedEntry.id, detail.id]);
  const previousChapters = state.chapters.filter((chapter) => previousNovelIds.has(chapter.novelId));
  const previousChapterCount = previousChapters.length;
  const existingByPath = new Map(previousChapters.map((chapter) => [normalizeNovelPath(chapter.path), chapter]));
  const chapterIdByPath = new Map<string, string>();
  const chapterIdMap = new Map<string, string>();
  // An empty chapter list from a source that already listed chapters is a transient or removed page, not a
  // catalog that dropped everything; keep the last-known-good chapters and their read state.
  const keepPreviousChapters = detail.chapters.length === 0 && previousChapterCount > 0;
  const nextChapters: PersistedNovelChapterEntry[] = keepPreviousChapters
    ? previousChapters.map((chapter) => ({ ...chapter, novelId: stableNovelId }))
    : detail.chapters.map((chapter) => {
    const normalizedPath = normalizeNovelPath(chapter.path);
    const existing = existingByPath.get(normalizedPath);
    const id = existing?.id ?? createNovelChapterId(stableNovelId, chapter.path);
    chapterIdByPath.set(normalizedPath, id);
    if (existing && existing.id !== id) chapterIdMap.set(existing.id, id);
    if (chapter.id !== id) chapterIdMap.set(chapter.id, id);
    return {
      id,
      novelId: stableNovelId,
      path: chapter.path,
      title: chapter.title,
      order: chapter.order,
      ...((chapter.chapterNumber ?? existing?.chapterNumber) == null
        ? {}
        : { chapterNumber: chapter.chapterNumber ?? existing?.chapterNumber }),
      ...(existing?.progress == null ? {} : { progress: existing.progress }),
      releaseTime: chapter.releaseTime,
      unread: existing?.unread ?? chapter.unread,
      updatedAt: existing ? (existing.updatedAt ?? null) : createdAt,
    };
  });

  if (keepPreviousChapters) {
    for (const chapter of previousChapters) {
      chapterIdByPath.set(normalizeNovelPath(chapter.path), chapter.id);
      chapterIdMap.set(chapter.id, chapter.id);
    }
  }
  const workIdentity = novelWorkIdentity(detail.sourceId, detail.path);
  if (workIdentity) {
    for (const chapter of nextChapters) {
      chapterIdByPath.set(normalizeNovelPath(chapter.path), chapter.id);
      chapterIdMap.set(`${workIdentity}|${normalizeNovelPath(chapter.path)}`, chapter.id);
    }
  }

  // The first chapter list for a novel (just added or restored) is its catalog, not new releases.
  const newChapterEntries = previousChapterCount === 0 ? [] : nextChapters
    .filter((chapter) => !existingByPath.has(normalizeNovelPath(chapter.path)))
    .map((chapter): RefreshedNovelChapter => ({
      novelId: stableNovelId,
      novelTitle: detail.title,
      sourceId: detail.source?.sourceId ?? detail.source?.pluginId ?? detail.sourceId,
      sourceName: detail.source?.sourceName ?? detail.source?.pluginName ?? "Novels",
      coverUrl: normalizeNovelCoverUrl(detail.coverUrl) ?? normalizeNovelCoverUrl(previousEntry.coverUrl),
      chapterId: chapter.id,
      chapterPath: chapter.path,
      chapterTitle: chapter.title,
      releaseTime: chapter.releaseTime,
      previousChapterCount,
      nextChapterCount: nextChapters.length,
      createdAt,
    }));

  const nextEntry: PersistedNovelLibraryEntry = {
    id: stableNovelId,
    title: detail.title,
    author: detail.author ?? previousEntry.author,
    description: detail.description ?? previousEntry.description,
    coverUrl: normalizeNovelCoverUrl(detail.coverUrl) ?? normalizeNovelCoverUrl(previousEntry.coverUrl),
    path: detail.path,
    status: detail.status ?? previousEntry.status,
    tags: detail.tags.length > 0 ? detail.tags : previousEntry.tags,
    source: detail.source,
    chapterCount: keepPreviousChapters ? Math.max(previousEntry.chapterCount ?? 0, previousChapterCount) : detail.chapterCount,
    addedAt: previousEntry.addedAt,
    updatedAt: createdAt,
  };

  return {
    state: {
      ...state,
      entries: [
        ...state.entries.filter((entry) => !previousNovelIds.has(entry.id)),
        nextEntry,
      ].sort((left, right) => right.updatedAt - left.updatedAt),
      chapters: [
        ...state.chapters.filter((chapter) => !previousNovelIds.has(chapter.novelId)),
        ...nextChapters,
      ].sort((left, right) => left.order - right.order),
      progress: remapNovelReferences(state.progress, previousNovelIds, stableNovelId, chapterIdMap, workIdentity, chapterIdByPath),
      bookmarks: remapNovelReferences(state.bookmarks, previousNovelIds, stableNovelId, chapterIdMap, workIdentity, chapterIdByPath),
      history: remapNovelReferences(state.history, previousNovelIds, stableNovelId, chapterIdMap, workIdentity, chapterIdByPath),
      updatedAtMs: createdAt,
    },
    newChapters: newChapterEntries,
  };
}

async function runNovelUpdate(
  scopeInput: NovelRepositoryScopeInput,
  options: RefreshNovelLibraryOptions,
): Promise<RefreshNovelLibraryResult> {
  let state = await loadNovelLibraryState(scopeInput);
  const entries = sourceScopedNovelEntries(
    state.entries.filter((entry) => shouldRefreshNovelEntry(entry, options)),
    options.sourceIds,
  );
  const total = entries.length;
  const pauseMs = options.pauseMs ?? 800;
  const newChapterEntries: RefreshedNovelChapter[] = [];
  const fetchedDetails: Array<{
    entry: PersistedNovelLibraryEntry;
    detail: NovelDetailRecord;
    fetchedAt: number;
  }> = [];
  const failures: RefreshNovelLibraryFailure[] = [];
  let checked = 0;
  let updated = 0;
  let failed = 0;

  options.onProgress?.({ checked, total, currentTitle: null, newChapters: 0, failed: 0 });

  const groupedEntries = new Map<string, PersistedNovelLibraryEntry[]>();
  for (const entry of entries) {
    const sourceId = sourceIdForNovelEntry(entry) ?? "unknown";
    const current = groupedEntries.get(sourceId) ?? [];
    current.push(entry);
    groupedEntries.set(sourceId, current);
  }

  for (const [sourceId, group] of groupedEntries) {
    if (options.signal?.aborted) break;
    for (let index = 0; index < group.length; index += 1) {
      if (options.signal?.aborted) break;
      const entry = group[index];
      const entrySourceId = sourceIdForNovelEntry(entry);
      const sourceName = sourceNameForNovelEntry(entry);
      options.onProgress?.({ checked, total, currentTitle: entry.title, newChapters: newChapterEntries.length, failed });
      if (!entrySourceId) {
        failed += 1;
        checked += 1;
        failures.push({
          novelId: entry.id,
          title: entry.title,
          sourceId: "unknown",
          sourceName: translate("libraryUpdate_unknownSource"),
          error: translate("libraryUpdate_missingSourceId"),
          errorType: "missing-source",
        });
        options.onProgress?.({ checked, total, currentTitle: entry.title, newChapters: newChapterEntries.length, failed });
        continue;
      }

      try {
        const detail = await readInstalledNovelDetails(scopeInput, entrySourceId, entry.path, {
          title: entry.title,
          coverUrl: entry.coverUrl,
        });
        const fetchedAt = Date.now();
        const merged = mergeNovelDetailIntoLibraryState(state, entry, detail, fetchedAt);
        state = merged.state;
        fetchedDetails.push({ entry, detail, fetchedAt });
        newChapterEntries.push(...merged.newChapters);
        if (options.downloadNewChapters && merged.newChapters.length > 0) {
          for (const chapter of merged.newChapters) {
            try {
              const loaded = await readInstalledNovelChapter(scopeInput, chapter.sourceId, chapter.chapterPath);
              await saveCachedNovelChapter(scopeInput, {
                sourceId: chapter.sourceId,
                novelId: chapter.novelId,
                chapterId: chapter.chapterId,
                chapterPath: chapter.chapterPath,
                chapterTitle: chapter.chapterTitle,
                content: loaded.content,
              });
            } catch (downloadError) {
              console.warn("Could not cache new novel chapter for offline reading:", chapter.novelTitle, chapter.chapterTitle, downloadError);
            }
          }
        }
        updated += 1;
        checked += 1;
      } catch (error) {
        const message = errorMessage(error);
        const classification = classifySourceAccessError(error);
        if (classification.sourceWide) {
          const affected = group.length - index;
          failed += affected;
          checked += affected;
          failures.push({
            novelId: `source:${sourceId}`,
            title: sourceName,
            sourceId,
            sourceName,
            error: classification.errorType === "source-challenge"
              ? translate("libraryUpdate_novelChallengeIssue", { count: affected, message })
              : translate("libraryUpdate_novelUnavailableIssue", { count: affected, message }),
            errorType: classification.errorType,
            retrySourceId: sourceId,
            retryKind: "novels-source",
            recoveryHint: classification.errorType === "source-challenge" ? "flaresolverr" : undefined,
          });
          console.warn("Could not refresh source novels:", sourceName, error);
          options.onProgress?.({ checked, total, currentTitle: entry.title, newChapters: newChapterEntries.length, failed });
          break;
        }

        failed += 1;
        checked += 1;
        failures.push({
          novelId: entry.id,
          title: entry.title,
          sourceId: entrySourceId,
          sourceName,
          error: message,
          errorType: classification.errorType,
          retrySourceId: entrySourceId,
          retryKind: "novels-source",
        });
        console.warn("Could not refresh source novel:", entry.title, error);
      } finally {
        options.onProgress?.({ checked, total, currentTitle: entry.title, newChapters: newChapterEntries.length, failed });
        if (checked < total && !options.signal?.aborted) await sleep(pauseMs);
      }
    }
  }

  if (updated > 0) {
    let freshState = await reloadNovelLibraryState(scopeInput);
    let mergedAny = false;
    for (const item of fetchedDetails) {
      const freshEntry = freshState.entries.find((entry) => entry.id === item.entry.id);
      if (!freshEntry) continue;
      freshState = mergeNovelDetailIntoLibraryState(freshState, freshEntry, item.detail, item.fetchedAt).state;
      mergedAny = true;
    }
    state = mergedAny
      ? await saveNovelLibraryState(freshState, scopeInput, { publishToV4: options.publishToV4 })
      : freshState;
  }

  return {
    state,
    checked,
    total,
    updated,
    failed,
    newChapters: newChapterEntries.length,
    newChapterEntries,
    failures,
    stopped: Boolean(options.signal?.aborted) && checked < total,
  };
}

export interface RefreshNovelDetailResult {
  detail: NovelDetailRecord;
  /** The saved library state when the novel is in the library, otherwise null. */
  state: PersistedNovelLibraryState | null;
  newChapters: number;
}

/**
 * Reloads one novel's details and chapter list from its source. A novel in the library is merged into it
 * (keeping read state, progress and bookmarks) and saved; a running library update finishes first.
 */
export async function refreshNovelDetailFromSource(
  scopeInput: NovelRepositoryScopeInput,
  novel: Pick<NovelDetailRecord, "id" | "sourceId" | "path" | "title" | "coverUrl">,
  inLibrary: boolean,
): Promise<RefreshNovelDetailResult> {
  const detail = await readInstalledNovelDetails(scopeInput, novel.sourceId, novel.path, {
    title: novel.title,
    coverUrl: novel.coverUrl,
  });
  if (!inLibrary) return { detail, state: null, newChapters: 0 };
  if (activeNovelUpdate) await activeNovelUpdate.catch(() => null);
  const state = await loadNovelLibraryState(scopeInput);
  const entry = findNovelEntryByIdentity(state.entries, {
    id: novel.id,
    pluginId: novel.sourceId,
    path: novel.path,
  });
  if (!entry) return { detail, state: null, newChapters: 0 };
  const merged = mergeNovelDetailIntoLibraryState(state, entry, detail, Date.now());
  return {
    detail,
    state: await saveNovelLibraryState(merged.state, scopeInput),
    newChapters: merged.newChapters.length,
  };
}

export function isNovelLibraryUpdateRunning(): boolean {
  return Boolean(activeNovelUpdate);
}

export async function refreshNovelLibraryFromSources(
  scopeInput: NovelRepositoryScopeInput = {},
  options: RefreshNovelLibraryOptions = {},
): Promise<RefreshNovelLibraryResult> {
  if (activeNovelUpdate) return activeNovelUpdate;
  activeNovelUpdate = runNovelUpdate(scopeInput, options).finally(() => {
    activeNovelUpdate = null;
  });
  return activeNovelUpdate;
}
