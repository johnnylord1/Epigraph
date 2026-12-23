import type { DownloadQueueItem } from "../types";

const CHAPTERS_DOWNLOADED = `
  query ChaptersDownloaded($ids: [Int!]) {
    chapters(filter: { id: { in: $ids } }) {
      nodes { id isDownloaded }
    }
  }
`;

/**
 * Chapters that were downloading and are now on disk. One that left the queue may just as well have been
 * paused or removed, so the server is asked; without an answer nothing is announced.
 */
export async function finishedDownloads(
  previous: DownloadQueueItem[],
  next: DownloadQueueItem[],
  gql: <T>(query: string, variables: Record<string, unknown>) => Promise<T>,
): Promise<DownloadQueueItem[]> {
  const queued = new Set(next.map((item) => item.chapter.id));
  const gone = previous.filter((item) => item.state === "DOWNLOADING" && !queued.has(item.chapter.id));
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
