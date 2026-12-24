import type {
  EpigraphNovelBookmarkEntry,
  EpigraphNovelHistoryEntry,
  EpigraphNovelProgressEntry,
  EpigraphNovelSourceIdentity,
} from "./snapshotNormalization";
import type { NovelTrustState } from "./contracts";

export interface InstalledNovelSourceDescriptor {
  pluginId: string;
  repositoryId: string;
  repositoryUrl: string;
  trustState: NovelTrustState;
  name: string;
  lang: string;
  site: string;
  version: string;
  iconUrl: string | null;
  artifactUrl: string;
  artifactPath: string;
  enabled: boolean;
}

export interface NovelSourceSearchResult {
  sourceId: string;
  title: string;
  path: string;
  coverUrl: string | null;
  rating?: number | null;
  ratingMax?: number | null;
  ratingLabel?: string | null;
}

export interface NovelDetailChapter {
  id: string;
  novelId: string;
  path: string;
  title: string;
  order: number;
  chapterNumber?: number | null;
  releaseTime: number | null;
  unread: boolean;
}

export interface NovelDetailRecord {
  id: string;
  sourceId: string;
  title: string;
  path: string;
  coverUrl: string | null;
  author: string | null;
  description: string | null;
  status: string | null;
  tags: string[];
  chapterCount: number;
  chapters: NovelDetailChapter[];
  source: EpigraphNovelSourceIdentity;
}

export interface PersistedNovelLibraryEntry {
  id: string;
  title: string;
  author: string | null;
  description: string | null;
  coverUrl: string | null;
  path: string;
  status: string | null;
  tags: string[];
  source: EpigraphNovelSourceIdentity;
  chapterCount: number;
  addedAt: number;
  updatedAt: number;
  /** Arrived through sync and not yet listed from its plugin here, so only some chapters are known. */
  chaptersPending?: boolean;
}

export interface PersistedNovelChapterEntry {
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
  /** When the chapter was last marked unread by hand; sync only lets a read chapter go back with it. */
  resetAt?: number;
}

export interface PersistedNovelLibraryState {
  version: 1;
  scopeKey: string;
  entries: PersistedNovelLibraryEntry[];
  chapters: PersistedNovelChapterEntry[];
  progress: EpigraphNovelProgressEntry[];
  bookmarks: EpigraphNovelBookmarkEntry[];
  history: EpigraphNovelHistoryEntry[];
  updatedAtMs: number | null;
}

export interface ActiveNovelDetailState {
  novel: NovelDetailRecord;
  inLibrary: boolean;
  /** True when the record is remote metadata without an installed reading source. */
  metadataOnly?: boolean;
}

export interface ActiveNovelReaderState {
  novelId: string;
  chapterId: string;
  chapterPath: string;
  chapterTitle: string;
  sourceId: string;
}

export function normalizeText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function normalizeNovelCoverUrl(value: unknown): string | null {
  const normalized = normalizeText(value);
  if (!normalized) return null;
  if (/^(?:about:blank|javascript:|data:text\/html)/i.test(normalized)) return null;
  return normalized;
}

export function normalizeStringArray(values: readonly unknown[] | null | undefined): string[] {
  return [...new Set(
    (values ?? [])
      .map((value) => normalizeText(value))
      .filter((value): value is string => Boolean(value)),
  )];
}

export function createNovelLibraryId(sourceId: string, novelPath: string): string {
  return `novel:${sourceId}:${encodeURIComponent(novelPath)}`;
}

const TRANSIENT_NOVEL_QUERY_PARAMS = new Set([
  "style", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "ref",
]);

/** Mirrors the portable URL rules used by Sync V4 when matching local plugin paths. */
/** Relative path the URL parser would hand back unchanged; parsing one costs a thrown error each time. */
const PLAIN_NOVEL_PATH = /^\/?[\w~-][\w.~-]*(?:\/[\w~-][\w.~-]*)*\/?$/;

export function normalizeNovelPath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (PLAIN_NOVEL_PATH.test(trimmed)) {
    const path = trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
    return path.startsWith("/") ? path : `/${path}`;
  }

  let parsed: URL | null = null;
  try {
    parsed = new URL(trimmed);
  } catch {
    try {
      parsed = new URL(trimmed.startsWith("/") ? trimmed : `/${trimmed}`, "https://epigraph.invalid");
    } catch {
      return trimmed.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";
    }
  }

  const path = parsed.pathname.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";
  const params = [...parsed.searchParams.entries()]
    .filter(([key]) => !TRANSIENT_NOVEL_QUERY_PARAMS.has(key.toLowerCase()) && !key.toLowerCase().startsWith("utm_"))
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue));
  if (params.length === 0) return path;
  const query = new URLSearchParams();
  for (const [key, paramValue] of params) query.append(key, paramValue);
  return `${path}?${query.toString()}`;
}

export function novelWorkIdentity(pluginId: string | null | undefined, path: string | null | undefined): string | null {
  const source = normalizeText(pluginId);
  const normalizedPath = normalizeNovelPath(path ?? "");
  return source && normalizedPath ? `${source}:${normalizedPath}` : null;
}

export function findNovelEntryByIdentity<T extends Pick<PersistedNovelLibraryEntry, "id" | "path" | "source">>(
  entries: readonly T[],
  candidate: { id?: string | null; pluginId?: string | null; path: string },
): T | undefined {
  const exact = candidate.id ? entries.find((entry) => entry.id === candidate.id) : undefined;
  if (exact) return exact;
  const candidateIdentity = novelWorkIdentity(candidate.pluginId, candidate.path);
  if (!candidateIdentity) return undefined;
  return entries.find((entry) =>
    novelWorkIdentity(entry.source?.pluginId ?? entry.source?.sourceId, entry.path) === candidateIdentity,
  );
}

/** The title a backup gets when its source name is missing: the last path segment, title-cased. */
export function novelTitleFromPath(path: string): string | null {
  const slug = path.split(/[?#]/, 1)[0]?.split("/").filter(Boolean).pop() ?? "";
  const words = slug.replace(/[-_]+/g, " ").trim();
  return words ? words.replace(/(^|\s)(\p{L})/gu, (_match, space: string, letter: string) => space + letter.toUpperCase()) : null;
}

export function createNovelChapterId(novelId: string, chapterPath: string): string {
  return `chapter:${novelId}:${encodeURIComponent(chapterPath)}`;
}
