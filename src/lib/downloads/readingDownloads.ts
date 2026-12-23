import { ENQUEUE_CHAPTERS_DOWNLOAD, GET_DOWNLOAD_STATUS, START_DOWNLOADER } from "../queries";

export interface ReadingAheadChapter {
  id: number;
  isDownloaded?: boolean;
}

type DownloadGraphqlExecutor = (query: string, variables?: Record<string, unknown>) => Promise<unknown>;
const queueRuns = new WeakMap<Set<number>, Promise<number[]>>();

const GET_READING_AHEAD_DOWNLOAD_FLAGS = `
  query GetReadingAheadDownloadFlags($mangaId: Int!) {
    chapters(condition: { mangaId: $mangaId }) {
      nodes { id isDownloaded }
    }
  }
`;

function asQueuedIds(status: unknown): number[] {
  const queue = (status as { downloadStatus?: { queue?: Array<{ chapter?: { id?: number } }> } } | null)?.downloadStatus?.queue;
  return (queue ?? []).map((item) => item.chapter?.id).filter((id): id is number => Number.isSafeInteger(id));
}

/** Of the next `count` chapters after the open one, those still to download. Always the same window, so it never runs ahead. */
export function selectReadingAheadChapterIds(
  chapters: readonly ReadingAheadChapter[],
  currentChapterId: number,
  count: number,
  queuedChapterIds: Iterable<number> = [],
): number[] {
  const currentIndex = chapters.findIndex((chapter) => chapter.id === currentChapterId);
  const limit = Math.trunc(count);
  if (currentIndex < 0 || !Number.isFinite(count) || limit <= 0) return [];
  const queued = new Set(queuedChapterIds);
  return chapters
    .slice(currentIndex + 1, currentIndex + 1 + limit)
    .filter((chapter) => !chapter.isDownloaded && !queued.has(chapter.id))
    .map((chapter) => chapter.id);
}

/** Queues what is missing of the next N chapters, consulting Suwayomi's live queue before enqueueing. */
export async function queueReadingAheadDownloads(
  execute: DownloadGraphqlExecutor,
  input: {
    mangaId: number;
    chapters: readonly ReadingAheadChapter[];
    currentChapterId: number;
    count: number;
    requestedChapterIds?: Set<number>;
  },
): Promise<number[]> {
  const requested = input.requestedChapterIds;
  const active = requested ? queueRuns.get(requested) : undefined;
  if (active) {
    await active;
    return queueReadingAheadDownloads(execute, input);
  }
  const operation = queueReadingAheadDownloadsOnce(execute, input);
  if (!requested) return operation;
  const tracked = operation.finally(() => {
    if (queueRuns.get(requested) === tracked) queueRuns.delete(requested);
  });
  queueRuns.set(requested, tracked);
  return tracked;
}

async function queueReadingAheadDownloadsOnce(
  execute: DownloadGraphqlExecutor,
  input: {
    mangaId: number;
    chapters: readonly ReadingAheadChapter[];
    currentChapterId: number;
    count: number;
    requestedChapterIds?: Set<number>;
  },
): Promise<number[]> {
  try {
    const [status, chapterStatus] = await Promise.all([
      execute(GET_DOWNLOAD_STATUS),
      execute(GET_READING_AHEAD_DOWNLOAD_FLAGS, { mangaId: input.mangaId }),
    ]);
    const latestChapterStatus = (chapterStatus as { chapters?: { nodes?: Array<{ id: number; isDownloaded: boolean }> | null } } | null)?.chapters?.nodes ?? [];
    const downloadedIds = new Set(latestChapterStatus.filter((chapter) => chapter.isDownloaded).map((chapter) => chapter.id));
    const chapters = input.chapters.map((chapter) => ({ ...chapter, isDownloaded: chapter.isDownloaded || downloadedIds.has(chapter.id) }));
    const queuedIds = new Set([...asQueuedIds(status), ...(input.requestedChapterIds ?? [])]);
    const ids = selectReadingAheadChapterIds(chapters, input.currentChapterId, input.count, queuedIds);
    if (!ids.length) return [];
    for (const id of ids) input.requestedChapterIds?.add(id);
    try {
      await execute(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds: ids });
      await execute(START_DOWNLOADER);
      return ids;
    } catch {
      for (const id of ids) input.requestedChapterIds?.delete(id);
      return [];
    }
  } catch {
    return [];
  }
}
