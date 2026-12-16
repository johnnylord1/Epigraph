import { describe, expect, test, vi } from "vitest";
import { ENQUEUE_CHAPTERS_DOWNLOAD, GET_DOWNLOAD_STATUS, START_DOWNLOADER } from "../queries";
import { queueReadingAheadDownloads, selectReadingAheadChapterIds } from "./readingDownloads";

describe("reading ahead downloads", () => {
  const chapters = [
    { id: 1 },
    { id: 2, isDownloaded: true },
    { id: 3 },
    { id: 4 },
    { id: 5 },
  ];

  test("keeps to the next N chapters, leaving out the ones downloaded or queued", () => {
    expect(selectReadingAheadChapterIds(chapters, 1, 2)).toEqual([3]);
    expect(selectReadingAheadChapterIds(chapters, 1, 2, [3])).toEqual([]);
    expect(selectReadingAheadChapterIds(chapters, 1, 10, [3])).toEqual([4, 5]);
    expect(selectReadingAheadChapterIds(chapters, 5, 3)).toEqual([]);
    expect(selectReadingAheadChapterIds(chapters, 99, 3)).toEqual([]);
  });

  test("queries the server queue, enqueues only missing IDs, then starts the downloader", async () => {
    const execute = vi.fn(async (query: string) => query === GET_DOWNLOAD_STATUS
      ? { downloadStatus: { queue: [{ chapter: { id: 3 } }] } }
      : query.includes("GetReadingAheadDownloadFlags")
        ? { chapters: { nodes: [{ id: 4, isDownloaded: false }, { id: 5, isDownloaded: false }] } }
        : {});
    const requested = new Set<number>();
    await expect(queueReadingAheadDownloads(execute, {
      mangaId: 7,
      chapters,
      currentChapterId: 1,
      count: 4,
      requestedChapterIds: requested,
    })).resolves.toEqual([4, 5]);
    expect(execute).toHaveBeenCalledWith(GET_DOWNLOAD_STATUS);
    expect(execute).toHaveBeenCalledWith(expect.stringContaining("GetReadingAheadDownloadFlags"), { mangaId: 7 });
    expect(execute).toHaveBeenCalledWith(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds: [4, 5] });
    expect(execute).toHaveBeenCalledWith(START_DOWNLOADER);
    expect(requested).toEqual(new Set([4, 5]));
  });

  test("does not leave local reservations when enqueueing fails", async () => {
    const execute = vi.fn(async (query: string) => {
      if (query === GET_DOWNLOAD_STATUS) return { downloadStatus: { queue: [] } };
      if (query.includes("GetReadingAheadDownloadFlags")) return { chapters: { nodes: [] } };
      if (query === ENQUEUE_CHAPTERS_DOWNLOAD) throw new Error("offline");
      return {};
    });
    const requested = new Set<number>();
    await expect(queueReadingAheadDownloads(execute, {
      mangaId: 7,
      chapters,
      currentChapterId: 1,
      count: 2,
      requestedChapterIds: requested,
    })).resolves.toEqual([]);
    expect(requested.size).toBe(0);
  });

  test("uses fresh downloaded flags so completed downloads are not queued again", async () => {
    const execute = vi.fn(async (query: string) => {
      if (query === GET_DOWNLOAD_STATUS) return { downloadStatus: { queue: [] } };
      if (query.includes("GetReadingAheadDownloadFlags")) {
        return { chapters: { nodes: [{ id: 3, isDownloaded: true }, { id: 4, isDownloaded: false }] } };
      }
      return {};
    });
    await expect(queueReadingAheadDownloads(execute, { mangaId: 7, chapters, currentChapterId: 1, count: 4 })).resolves.toEqual([4, 5]);
  });
});
