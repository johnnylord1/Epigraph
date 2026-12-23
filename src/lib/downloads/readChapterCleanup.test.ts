import { describe, expect, test, vi } from "vitest";
import { DELETE_DOWNLOADED_CHAPTERS } from "../queries";
import {
  buildDeleteAfterReadingPatch,
  cleanReadDownloadsOfWork,
  selectDownloadedReadChapterIds,
  sweepReadDownloads,
  type CleanupContext,
  type ReadChapterCleanupSettings,
} from "./readChapterCleanup";

const DAY = 24 * 60 * 60;
const read = (id: number, lastReadAt: number, extra = {}) => ({ id, isRead: true, isDownloaded: true, lastReadAt: String(lastReadAt), ...extra });

function context(settings: ReadChapterCleanupSettings, execute: CleanupContext["execute"], extra: Partial<CleanupContext> = {}): CleanupContext {
  return { execute, getSettings: () => settings, getBookmarkedChapterIds: () => [], getScope: () => "server:main", now: () => 100 * DAY * 1000, ...extra };
}

describe("read chapter download cleanup", () => {
  test("switching it on counts from now, changing the delay keeps that moment and Never clears it", () => {
    expect(buildDeleteAfterReadingPatch({}, "7d", 10_000)).toEqual({ deleteChaptersAfterReading: "7d", deleteChaptersAfterReadingSince: 10_000 });
    const on = { deleteChaptersAfterReading: "30d" as const, deleteChaptersAfterReadingSince: 5_000 };
    expect(buildDeleteAfterReadingPatch(on, "7d", 20_000).deleteChaptersAfterReadingSince).toBe(5_000);
    expect(buildDeleteAfterReadingPatch(on, "never", 20_000).deleteChaptersAfterReadingSince).toBeUndefined();
  });

  test("keeps everything by default, then the two read last, bookmarks and chapters read before it was on", () => {
    const chapters = [
      read(1, 100), read(2, 110, { isBookmarked: true }), read(3, 120), read(4, 130), read(5, 140),
      read(6, 50), read(7, 125, { isRead: false }), read(8, 126, { isDownloaded: false }),
    ];
    const now = 500_000;
    expect(selectDownloadedReadChapterIds(chapters, {}, { now })).toEqual([]);
    const on = { deleteChaptersAfterReading: "immediately" as const, deleteChaptersAfterReadingSince: 100_000 };
    expect(selectDownloadedReadChapterIds(chapters, on, { now })).toEqual([1, 3]);
    expect(selectDownloadedReadChapterIds(chapters, on, { now, bookmarkedChapterIds: [3] })).toEqual([1]);
    expect(selectDownloadedReadChapterIds(chapters, { ...on, keepBookmarkedChapters: false }, { now })).toEqual([1, 2, 3]);
  });

  test("a delay is due only once it has passed", () => {
    const chapters = [read(1, 20), read(2, 10), read(3, 8)];
    const settings = { deleteChaptersAfterReading: "7d" as const, deleteChaptersAfterReadingSince: 5_000 };
    expect(selectDownloadedReadChapterIds(chapters, settings, { now: (8 + 7 * DAY) * 1000 - 1 })).toEqual([]);
    expect(selectDownloadedReadChapterIds(chapters, settings, { now: (8 + 7 * DAY) * 1000 })).toEqual([3]);
  });

  test("chapters marked read by hand go at once, though Suwayomi never gave them a reading time", () => {
    const chapters = [read(1, 0), read(2, 0, { isBookmarked: true }), read(3, 0), read(4, 90)];
    const marked = { markedReadChapterIds: [1, 2, 4] };
    expect(selectDownloadedReadChapterIds(chapters, {}, marked)).toEqual([]);
    expect(selectDownloadedReadChapterIds(chapters, { deleteChaptersWhenMarkedRead: true }, marked)).toEqual([1, 4]);
  });

  test("asks the server nothing while both options are off", async () => {
    const execute = vi.fn(async () => ({}));
    await cleanReadDownloadsOfWork(context({}, execute), 8, [3]);
    await sweepReadDownloads(context({ deleteChaptersWhenMarkedRead: true }, execute));
    expect(execute).not.toHaveBeenCalled();
  });

  test("the sweep cleans only works with a download that is due", async () => {
    const execute = vi.fn(async (query: string, variables?: Record<string, unknown>) => {
      if (query.includes("GetWorksWithReadDownloads")) {
        return { chapters: { nodes: [{ mangaId: 8, lastReadAt: String(90 * DAY) }, { mangaId: 9, lastReadAt: String(99 * DAY) }] } };
      }
      if (query === DELETE_DOWNLOADED_CHAPTERS) return {};
      return { chapters: { nodes: variables?.mangaId === 8 ? [read(1, 90 * DAY), read(2, 91 * DAY), read(3, 92 * DAY)] : [] } };
    });
    await sweepReadDownloads(context({ deleteChaptersAfterReading: "7d", deleteChaptersAfterReadingSince: 1_000 }, execute));
    expect(execute).not.toHaveBeenCalledWith(expect.anything(), { mangaId: 9 });
    expect(execute).toHaveBeenLastCalledWith(DELETE_DOWNLOADED_CHAPTERS, { ids: [1] });
  });

  test("deletes nothing when the server or profile changed meanwhile, and contains failures", async () => {
    const settings = { deleteChaptersWhenMarkedRead: true };
    let scope = "a:main";
    const execute = vi.fn(async () => { scope = "b:main"; return { chapters: { nodes: [read(1, 0)] } }; });
    await expect(cleanReadDownloadsOfWork(context(settings, execute, { getScope: () => scope }), 8, [1])).resolves.toEqual([]);
    expect(execute).toHaveBeenCalledTimes(1);
    const offline = vi.fn(async () => { throw new Error("offline"); });
    await expect(cleanReadDownloadsOfWork(context(settings, offline), 8, [1])).resolves.toEqual([]);
  });
});
