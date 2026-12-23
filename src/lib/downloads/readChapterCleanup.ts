import { DELETE_DOWNLOADED_CHAPTERS } from "../queries";

export type DeleteAfterReading = "never" | "immediately" | "7d" | "30d";

export interface ReadChapterCleanupSettings {
  deleteChaptersAfterReading?: DeleteAfterReading;
  /** When deleting after reading was switched on: chapters read before it are never deleted. */
  deleteChaptersAfterReadingSince?: number;
  deleteChaptersWhenMarkedRead?: boolean;
  keepBookmarkedChapters?: boolean;
}

/** The change to save when "Delete after reading" changes: switching it on starts counting from now. */
export function buildDeleteAfterReadingPatch(
  current: ReadChapterCleanupSettings,
  deleteChaptersAfterReading: DeleteAfterReading,
  now = Date.now(),
): Pick<ReadChapterCleanupSettings, "deleteChaptersAfterReading" | "deleteChaptersAfterReadingSince"> {
  const alreadyOn = (current.deleteChaptersAfterReading ?? "never") !== "never";
  const since = deleteChaptersAfterReading === "never"
    ? undefined
    : (alreadyOn ? current.deleteChaptersAfterReadingSince : undefined) ?? now;
  return { deleteChaptersAfterReading, deleteChaptersAfterReadingSince: since };
}

export interface DownloadedReadChapter {
  id: number;
  isRead: boolean;
  isDownloaded: boolean;
  isBookmarked?: boolean;
  lastReadAt?: string | number | null;
  chapterNumber?: number | null;
  sourceOrder?: number | null;
}

type CleanupGraphqlExecutor = (query: string, variables?: Record<string, unknown>) => Promise<unknown>;

const GET_READ_CHAPTER_DOWNLOADS = `
  query GetReadChapterDownloads($mangaId: Int!) {
    chapters(condition: { mangaId: $mangaId }) {
      nodes { id isRead isDownloaded isBookmarked chapterNumber sourceOrder lastReadAt }
    }
  }
`;

const GET_WORKS_WITH_READ_DOWNLOADS = `
  query GetWorksWithReadDownloads {
    chapters(condition: { isRead: true, isDownloaded: true }) {
      nodes { mangaId lastReadAt }
    }
  }
`;

const DAY_MS = 24 * 60 * 60 * 1000;
const CHAPTERS_ALWAYS_KEPT = 2;

/** Suwayomi sends seconds since 1970 as text; "0" means never opened in a reader. */
function readAtMs(value: string | number | null | undefined): number | null {
  const seconds = Number(value ?? 0);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}

function delayFor(settings: ReadChapterCleanupSettings): number | null {
  switch (settings.deleteChaptersAfterReading ?? "never") {
    case "immediately": return 0;
    case "7d": return 7 * DAY_MS;
    case "30d": return 30 * DAY_MS;
    default: return null;
  }
}

/** Whether a chapter read at this time is old enough to delete; chapters read before the option was on never are. */
function isDue(lastReadAt: string | number | null | undefined, settings: ReadChapterCleanupSettings, now: number): boolean {
  const delay = delayFor(settings);
  const since = settings.deleteChaptersAfterReadingSince;
  const readAt = readAtMs(lastReadAt);
  if (delay === null || !since || readAt === null) return false;
  // The server drops the fraction of a second, so the chapter being read when the option went on still counts.
  return readAt >= since - 1000 && now >= readAt + delay;
}

function lastReadChapterIds(chapters: readonly DownloadedReadChapter[]): Set<number> {
  const order = (chapter: DownloadedReadChapter) => Number(chapter.chapterNumber ?? chapter.sourceOrder ?? 0);
  const read = chapters
    .filter((chapter) => chapter.isRead && readAtMs(chapter.lastReadAt) !== null)
    .sort((left, right) => readAtMs(right.lastReadAt)! - readAtMs(left.lastReadAt)! || order(right) - order(left) || right.id - left.id);
  return new Set(read.slice(0, CHAPTERS_ALWAYS_KEPT).map((chapter) => chapter.id));
}

/**
 * The downloads of one work that may go. Deleting after reading keeps the two chapters read last, to go back to.
 * Chapters marked read by hand go at once when that option is on: marking does not change when they were read.
 */
export function selectDownloadedReadChapterIds(
  chapters: readonly DownloadedReadChapter[],
  settings: ReadChapterCleanupSettings,
  input: { now?: number; markedReadChapterIds?: Iterable<number>; bookmarkedChapterIds?: Iterable<number> } = {},
): number[] {
  const now = input.now ?? Date.now();
  const marked = new Set(settings.deleteChaptersWhenMarkedRead === true ? input.markedReadChapterIds : []);
  const bookmarks = new Set(input.bookmarkedChapterIds);
  const keepBookmarked = settings.keepBookmarkedChapters !== false;
  const kept = lastReadChapterIds(chapters);

  return chapters.filter((chapter) => {
    if (!chapter.isRead || !chapter.isDownloaded) return false;
    if (keepBookmarked && (chapter.isBookmarked === true || bookmarks.has(chapter.id))) return false;
    return marked.has(chapter.id) || (!kept.has(chapter.id) && isDue(chapter.lastReadAt, settings, now));
  }).map((chapter) => chapter.id);
}

export interface CleanupContext {
  execute: CleanupGraphqlExecutor;
  getSettings: () => ReadChapterCleanupSettings;
  getBookmarkedChapterIds: (mangaId: number) => Iterable<number>;
  /** The server and profile in use. A cleanup that finds it changed deletes nothing. */
  getScope: () => string;
  now?: () => number;
}

/** Run only after the read state is saved. Failures are left for the next sweep. */
export async function cleanReadDownloadsOfWork(
  context: CleanupContext,
  mangaId: number,
  markedReadChapterIds: Iterable<number> = [],
): Promise<number[]> {
  const before = context.getSettings();
  if (delayFor(before) === null && before.deleteChaptersWhenMarkedRead !== true) return [];
  const scope = context.getScope();
  try {
    const result = await context.execute(GET_READ_CHAPTER_DOWNLOADS, { mangaId }) as {
      chapters?: { nodes?: DownloadedReadChapter[] | null } | null;
    } | null;
    if (context.getScope() !== scope) return [];
    const ids = selectDownloadedReadChapterIds(result?.chapters?.nodes ?? [], context.getSettings(), {
      now: context.now?.(),
      markedReadChapterIds,
      bookmarkedChapterIds: context.getBookmarkedChapterIds(mangaId),
    });
    if (ids.length) await context.execute(DELETE_DOWNLOADED_CHAPTERS, { ids });
    return ids;
  } catch {
    return [];
  }
}

/** Looks through every work for downloads whose time is up, so "After 7 days" also holds for works left alone. */
export async function sweepReadDownloads(context: CleanupContext): Promise<void> {
  if (delayFor(context.getSettings()) === null) return;
  const scope = context.getScope();
  let works: Set<number>;
  try {
    const result = await context.execute(GET_WORKS_WITH_READ_DOWNLOADS) as {
      chapters?: { nodes?: Array<{ mangaId: number; lastReadAt?: string | null }> | null } | null;
    } | null;
    const now = context.now?.() ?? Date.now();
    const settings = context.getSettings();
    works = new Set((result?.chapters?.nodes ?? [])
      .filter((chapter) => isDue(chapter.lastReadAt, settings, now))
      .map((chapter) => chapter.mangaId));
  } catch {
    return;
  }
  for (const mangaId of works) {
    if (context.getScope() !== scope) return;
    await cleanReadDownloadsOfWork(context, mangaId);
  }
}
