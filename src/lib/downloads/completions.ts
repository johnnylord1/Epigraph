import { isActiveDownload } from "../manga/downloadQueue";
import type { DownloadQueueItem } from "../types";

const CHAPTERS_DOWNLOADED = `
  query ChaptersDownloaded($ids: [Int!]) {
    chapters(filter: { id: { in: $ids } }) {
      nodes { id isDownloaded }
    }
  }
`;

/**
 * Chapters that were in the queue and are now on disk. A short one can go from queued to finished between
 * two looks at the queue. One that left may just as well have been paused or removed, so the server is
 * asked; without an answer nothing is announced.
 */
export async function finishedDownloads(
  previous: DownloadQueueItem[],
  next: DownloadQueueItem[],
  gql: <T>(query: string, variables: Record<string, unknown>) => Promise<T>,
): Promise<DownloadQueueItem[]> {
  const queued = new Set(next.map((item) => item.chapter.id));
  const gone = previous.filter((item) => isActiveDownload(item) && !queued.has(item.chapter.id));
  if (gone.length === 0) return [];
  try {
    const data = await gql<{ chapters: { nodes: { id: number; isDownloaded: boolean }[] } }>(
      CHAPTERS_DOWNLOADED,
      { ids: gone.map((item) => item.chapter.id) },
    );
    const onDisk = new Set(data.chapters.nodes.filter((chapter) => chapter.isDownloaded).map((chapter) => chapter.id));
    return gone.filter((item) => onDisk.has(item.chapter.id));
  } catch {
    return [];
  }
}

/**
 * Follows the queue from one look to the next and announces a run once, when nothing of it is left to
 * download. Looks come from several places, so an answer older than the last one is refused.
 */
export function createDownloadWatcher(
  gql: Parameters<typeof finishedDownloads>[2],
  announce: (finished: DownloadQueueItem[]) => void,
) {
  let previous: DownloadQueueItem[] = [];
  let previousAskedAt = 0;
  let unannounced: DownloadQueueItem[] = [];
  let checking = 0;
  /** False when `next` is older than what is already known. */
  return (next: DownloadQueueItem[], askedAt: number): boolean => {
    if (askedAt < previousAskedAt) return false;
    const before = previous;
    previous = next;
    previousAskedAt = askedAt;
    checking += 1;
    void finishedDownloads(before, next, gql).then((finished) => {
      checking -= 1;
      unannounced.push(...finished);
      if (checking > 0 || !unannounced.length || previous.some(isActiveDownload)) return;
      const run = unannounced;
      unannounced = [];
      announce(run);
    });
    return true;
  };
}
