export type EpigraphNovelsExportMode = "repository-aware" | "metadata-only";
export type EpigraphNovelsRestoreOutcome =
  | "restored-usable"
  | "restored-needs-repository"
  | "restored-needs-plugin"
  | "restored-metadata-only";

export interface EpigraphNovelRepositoryReference {
  url: string;
  name?: string | null;
}

export interface EpigraphNovelPluginReference {
  id: string;
  name?: string | null;
  version?: string | null;
  repositoryUrl?: string | null;
}

export interface EpigraphNovelSourceIdentity {
  repositoryUrl: string | null;
  repositoryName?: string | null;
  pluginId: string | null;
  pluginName?: string | null;
  pluginVersion?: string | null;
  sourceId: string | null;
  sourceName?: string | null;
  lang?: string | null;
}

export interface EpigraphNovelEntry {
  id: string;
  title: string;
  path: string;
  author?: string | null;
  description?: string | null;
  coverUrl?: string | null;
  coverPath?: string | null;
  externalNovelId?: string | null;
  externalUrl?: string | null;
  status?: string | null;
  tags?: string[];
  source: EpigraphNovelSourceIdentity | null;
  addedAt: number;
  updatedAt: number;
}

export interface EpigraphNovelProgressEntry {
  novelId: string;
  chapterId?: string | null;
  chapterTitle?: string | null;
  progressPercent: number;
  locator?: string | null;
  updatedAt: number;
}

export interface EpigraphNovelBookmarkEntry {
  novelId: string;
  chapterId?: string | null;
  chapterTitle?: string | null;
  locator?: string | null;
  label?: string | null;
  savedAt: number;
  /** Its id on the Core when another device created it; devices name the same novel differently. */
  syncId?: string | null;
}

export interface EpigraphNovelHistoryEntry {
  novelId: string;
  chapterId?: string | null;
  chapterTitle?: string | null;
  locator?: string | null;
  readAt: number;
  /** Its id on the Core when another device created it. */
  historyId?: string | null;
}

export interface EpigraphNovelChapterEntry {
  id: string;
  novelId: string;
  path: string;
  title: string;
  order: number;
  chapterNumber?: number | null;
  progress?: number;
  releaseTime: number | null;
  unread: boolean;
  updatedAt?: number | null;
}

export type EpigraphNovelsRestoreIssueCode =
  | "missing-novels-payload"
  | "invalid-novels-payload"
  | "invalid-novel-identity"
  | "invalid-chapter-identity"
  | "invalid-category"
  | "unresolved-category-novel"
  | "missing-required-repository"
  | "missing-required-plugin"
  | "missing-required-source"
  | "metadata-only-novel";

export interface EpigraphNovelsRestoreIssue {
  code: EpigraphNovelsRestoreIssueCode;
  message: string;
  novelId?: string;
}

export interface EpigraphNovelsSnapshot {
  /** Parse diagnostics carried to presentation; never executed as restore state. */
  importIssues?: EpigraphNovelsRestoreIssue[];
  categories?: { id: string; name: string; order: number; novelIds: string[] }[];
  entries: EpigraphNovelEntry[];
  chapters: EpigraphNovelChapterEntry[];
  progress: EpigraphNovelProgressEntry[];
  bookmarks: EpigraphNovelBookmarkEntry[];
  history: EpigraphNovelHistoryEntry[];
  repositories?: EpigraphNovelRepositoryReference[];
  plugins?: EpigraphNovelPluginReference[];
}

export interface EpigraphNovelRuntimeState {
  repositoryUrls: string[];
  installedPluginIds: string[];
  availableSourceIds: string[];
}

export interface EpigraphNovelRestoreClassification {
  novelId: string;
  title: string;
  outcome: EpigraphNovelsRestoreOutcome;
  requiredRepositoryUrl: string | null;
  requiredPluginId: string | null;
  requiredSourceId: string | null;
}

export interface RestoredEpigraphNovelsSnapshot extends EpigraphNovelsSnapshot {
  exportMode: EpigraphNovelsExportMode;
  classifications: EpigraphNovelRestoreClassification[];
  issues: EpigraphNovelsRestoreIssue[];
  summary: {
    totalEntries: number;
    restoredUsableCount: number;
    restoredNeedsRepositoryCount: number;
    restoredNeedsPluginCount: number;
    restoredMetadataOnlyCount: number;
  };
}

export function normalizeText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function normalizeUrl(value: unknown): string | null {
  const trimmed = normalizeText(value);
  return trimmed ? trimmed.replace(/\/+$/, "") : null;
}

export function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((value) => normalizeText(value)).filter((value): value is string => Boolean(value)))];
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return uniqueStrings(tags as Array<string | null | undefined>);
}

function normalizeRepository(record: EpigraphNovelRepositoryReference): EpigraphNovelRepositoryReference {
  const url = normalizeUrl(record?.url);
  if (!url) {
    throw new Error("Novel repository references must include a URL.");
  }

  return {
    url,
    name: normalizeText(record?.name),
  };
}

function normalizePlugin(record: EpigraphNovelPluginReference): EpigraphNovelPluginReference {
  const id = normalizeText(record?.id);
  if (!id) {
    throw new Error("Novel plugin references must include an id.");
  }

  return {
    id,
    name: normalizeText(record?.name),
    version: normalizeText(record?.version),
    repositoryUrl: normalizeUrl(record?.repositoryUrl),
  };
}

function normalizeSourceIdentity(source: EpigraphNovelSourceIdentity | null | undefined): EpigraphNovelSourceIdentity | null {
  if (!source) return null;

  const repositoryUrl = normalizeUrl(source.repositoryUrl);
  const pluginId = normalizeText(source.pluginId);
  const sourceId = normalizeText(source.sourceId);

  if (!repositoryUrl && !pluginId && !sourceId) {
    return null;
  }

  return {
    repositoryUrl,
    repositoryName: normalizeText(source.repositoryName),
    pluginId,
    pluginName: normalizeText(source.pluginName),
    pluginVersion: normalizeText(source.pluginVersion),
    sourceId,
    sourceName: normalizeText(source.sourceName),
    lang: normalizeText(source.lang),
  };
}

function normalizeEntry(entry: EpigraphNovelEntry, index: number): EpigraphNovelEntry {
  const id = normalizeText(entry?.id) ?? `novel-${index + 1}`;
  const title = normalizeText(entry?.title) ?? `Novel ${index + 1}`;
  const path = normalizeText(entry?.path) ?? "";

  return {
    id,
    title,
    path,
    author: normalizeText(entry?.author),
    description: normalizeText(entry?.description),
    coverUrl: normalizeText(entry?.coverUrl),
    coverPath: normalizeText(entry?.coverPath),
    externalNovelId: normalizeText(entry?.externalNovelId),
    externalUrl: normalizeText(entry?.externalUrl),
    status: normalizeText(entry?.status),
    tags: normalizeTags(entry?.tags),
    source: normalizeSourceIdentity(entry?.source),
    addedAt: Number.isSafeInteger(entry?.addedAt) && entry.addedAt > 0 ? entry.addedAt : 0,
    updatedAt: Number.isSafeInteger(entry?.updatedAt) && entry.updatedAt > 0 ? entry.updatedAt : 0,
  };
}

function normalizeProgress(entry: EpigraphNovelProgressEntry): EpigraphNovelProgressEntry {
  return {
    novelId: normalizeText(entry?.novelId) ?? "",
    chapterId: normalizeText(entry?.chapterId),
    chapterTitle: normalizeText(entry?.chapterTitle),
    progressPercent: typeof entry?.progressPercent === "number"
      ? Math.max(0, Math.min(1, entry.progressPercent))
      : 0,
    locator: normalizeText(entry?.locator),
    updatedAt: Number.isSafeInteger(entry?.updatedAt) && entry.updatedAt > 0 ? entry.updatedAt : 0,
  };
}

function normalizeBookmark(entry: EpigraphNovelBookmarkEntry): EpigraphNovelBookmarkEntry {
  return {
    novelId: normalizeText(entry?.novelId) ?? "",
    chapterId: normalizeText(entry?.chapterId),
    chapterTitle: normalizeText(entry?.chapterTitle),
    locator: normalizeText(entry?.locator),
    label: normalizeText(entry?.label),
    savedAt: Number.isSafeInteger(entry?.savedAt) && entry.savedAt > 0 ? entry.savedAt : 0,
  };
}

function normalizeHistoryEntry(entry: EpigraphNovelHistoryEntry): EpigraphNovelHistoryEntry {
  return {
    novelId: normalizeText(entry?.novelId) ?? "",
    chapterId: normalizeText(entry?.chapterId),
    chapterTitle: normalizeText(entry?.chapterTitle),
    locator: normalizeText(entry?.locator),
    readAt: Number.isSafeInteger(entry?.readAt) && entry.readAt > 0 ? entry.readAt : 0,
  };
}

function normalizeChapterEntry(entry: EpigraphNovelChapterEntry): EpigraphNovelChapterEntry {
  return {
    id: normalizeText(entry?.id) ?? "",
    novelId: normalizeText(entry?.novelId) ?? "",
    path: normalizeText(entry?.path) ?? "",
    title: normalizeText(entry?.title) ?? "",
    order: typeof entry?.order === "number" ? entry.order : 0,
    ...(typeof entry?.chapterNumber === "number" && Number.isFinite(entry.chapterNumber)
      ? { chapterNumber: entry.chapterNumber }
      : {}),
    ...(typeof entry?.progress === "number" && Number.isFinite(entry.progress)
      ? { progress: Math.max(0, Math.min(1, entry.progress)) }
      : {}),
    releaseTime: typeof entry?.releaseTime === "number" ? entry.releaseTime : null,
    unread: entry?.unread !== false,
    updatedAt: typeof entry?.updatedAt === "number" ? entry.updatedAt : null,
  };
}

export function normalizeEpigraphNovelsSnapshot(snapshot: EpigraphNovelsSnapshot): EpigraphNovelsSnapshot {
  return {
    ...(snapshot.categories ? { categories: snapshot.categories.map(category => ({ ...category, novelIds: [...category.novelIds] })) } : {}),
    ...(snapshot.importIssues?.length ? { importIssues: snapshot.importIssues.map(issue => ({ ...issue })) } : {}),
    entries: Array.isArray(snapshot.entries) ? snapshot.entries.map((entry, index) => normalizeEntry(entry, index)) : [],
    chapters: Array.isArray(snapshot.chapters)
      ? snapshot.chapters
        .map((entry) => normalizeChapterEntry(entry))
        .filter((entry) => entry.id && entry.novelId && entry.path && entry.title)
      : [],
    progress: Array.isArray(snapshot.progress)
      ? snapshot.progress.map((entry) => normalizeProgress(entry)).filter((entry) => entry.novelId)
      : [],
    bookmarks: Array.isArray(snapshot.bookmarks)
      ? snapshot.bookmarks.map((entry) => normalizeBookmark(entry)).filter((entry) => entry.novelId)
      : [],
    history: Array.isArray(snapshot.history)
      ? snapshot.history.map((entry) => normalizeHistoryEntry(entry)).filter((entry) => entry.novelId)
      : [],
    repositories: Array.isArray(snapshot.repositories)
      ? snapshot.repositories.map((entry) => normalizeRepository(entry))
      : [],
    plugins: Array.isArray(snapshot.plugins)
      ? snapshot.plugins.map((entry) => normalizePlugin(entry))
      : [],
  };
}
