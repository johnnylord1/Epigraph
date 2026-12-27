import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchPages: vi.fn(),
  generation: { value: 0 },
  warm: vi.fn(async (_url: string) => {}),
  store: {
    runtimeResolvedLocalProfileId: "p1",
    openDetachedReaderCount: 0,
    bookmarks: [] as { chapterId: number; pageNumber: number; auto?: boolean }[],
    settings: { serverAuthEnabled: true } as Record<string, unknown>,
  },
}));

vi.mock("../manga/runtime", () => ({ fetchSourceChapterPages: mocks.fetchPages }));
vi.mock("../manga/runtime/managed", () => ({ managedSourceGeneration: () => mocks.generation.value }));
vi.mock("../imageCache", () => ({ warmResolvedMediaUrl: mocks.warm }));
vi.mock("../client", () => ({ getServerUrl: () => "http://server", thumbUrl: (path: string) => path }));
vi.mock("../../store/state.svelte", () => ({ store: mocks.store }));
vi.mock("../runtimeSettings", () => ({
  resolvePerformanceSettings: (settings: { preloadPages?: number }) => ({ preloadPages: settings.preloadPages ?? 3 }),
}));

import { PAGE_LIST_REUSE_MS, prepareChapter, prepareChapterSoon, prepareResumeSoon, readChapterPages } from "./chapterReadahead";

const pagesOf = (id: number) => [`${id}/1`, `${id}/2`, `${id}/3`, `${id}/4`];
const chapter = (id: number, over = {}) => ({ id, isRead: false, isDownloaded: false, lastPageRead: 0, ...over });
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal("document", { hidden: false, hasFocus: () => true });
  // Each test starts from a runtime that knows nothing yet.
  mocks.generation.value += 1;
  mocks.store.bookmarks = [];
  mocks.store.settings = { serverAuthEnabled: true };
  mocks.fetchPages.mockImplementation(async ({ chapterId }: { chapterId: number }) => ({ fetchChapterPages: { pages: pagesOf(chapterId) } }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("chapter page lists", () => {
  test("reuses a recent list, then asks again once it is old", async () => {
    await readChapterPages({ chapterId: 1 });
    await expect(readChapterPages({ chapterId: 1 })).resolves.toEqual(pagesOf(1));
    expect(mocks.fetchPages).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PAGE_LIST_REUSE_MS);
    await readChapterPages({ chapterId: 1 });
    expect(mocks.fetchPages).toHaveBeenCalledTimes(2);
  });

  test("a retry, a runtime reset and another profile ask the source again", async () => {
    await readChapterPages({ chapterId: 1 });
    await readChapterPages({ chapterId: 1 }, { fresh: true });
    expect(mocks.fetchPages).toHaveBeenLastCalledWith({ chapterId: 1, fresh: true });
    mocks.generation.value += 1;
    await readChapterPages({ chapterId: 1 });
    mocks.store.runtimeResolvedLocalProfileId = "p2";
    await readChapterPages({ chapterId: 1 });
    expect(mocks.fetchPages).toHaveBeenCalledTimes(4);
  });

  test("never keeps an empty list or a failure", async () => {
    mocks.fetchPages.mockResolvedValueOnce({ fetchChapterPages: { pages: [] } }).mockRejectedValueOnce(new Error("down"));
    await expect(readChapterPages({ chapterId: 1 })).resolves.toEqual([]);
    await expect(readChapterPages({ chapterId: 1 })).rejects.toThrow("down");
    await expect(readChapterPages({ chapterId: 1 })).resolves.toEqual(pagesOf(1));
  });
});

describe("preparing a chapter", () => {
  test("warms the page the chapter opens at and the next one, and the open needs no request", async () => {
    prepareChapter(chapter(1, { lastPageRead: 1 }));
    await settle();
    expect(mocks.warm.mock.calls.map(([url]) => url)).toEqual(["1/2", "1/3"]);
    await readChapterPages({ chapterId: 1 });
    expect(mocks.fetchPages).toHaveBeenCalledTimes(1);
  });

  test("follows the bookmark, starts a finished chapter over and stays inside the chapter", async () => {
    mocks.store.bookmarks = [{ chapterId: 1, pageNumber: 3, auto: true }, { chapterId: 3, pageNumber: 40 }];
    prepareChapter(chapter(1));
    await settle();
    prepareChapter(chapter(2, { isRead: true, lastPageRead: 3 }));
    await settle();
    prepareChapter(chapter(3));
    await settle();
    expect(mocks.warm.mock.calls.map(([url]) => url)).toEqual(["1/3", "1/4", "2/1", "2/2", "3/4"]);
  });

  test("leaves downloaded chapters and turned off preloading alone", async () => {
    prepareChapter(chapter(1, { isDownloaded: true }));
    mocks.store.settings = { serverAuthEnabled: true, preloadPages: 0 };
    prepareChapter(chapter(2));
    await settle();
    expect(mocks.fetchPages).not.toHaveBeenCalled();
  });

  test("asks for one chapter at a time and only the latest waits", async () => {
    let answer!: () => void;
    mocks.fetchPages.mockImplementationOnce(() => new Promise((resolve) => {
      answer = () => resolve({ fetchChapterPages: { pages: pagesOf(1) } });
    }));
    for (const id of [1, 2, 3, 4]) prepareChapter(chapter(id));
    expect(mocks.fetchPages).toHaveBeenCalledTimes(1);
    answer();
    await settle();
    expect(mocks.fetchPages.mock.calls.map(([input]) => input.chapterId)).toEqual([1, 4]);
  });

  test("a failure is silent and does not block the next chapter", async () => {
    mocks.fetchPages.mockRejectedValueOnce(new Error("down"));
    prepareChapter(chapter(1));
    await settle();
    prepareChapter(chapter(2));
    await settle();
    expect(mocks.warm).toHaveBeenCalledWith("2/1");
  });

  test("passing over a chapter prepares nothing", async () => {
    const cancel = prepareChapterSoon(chapter(1), 120);
    vi.advanceTimersByTime(100);
    cancel();
    await vi.advanceTimersByTimeAsync(200);
    expect(mocks.fetchPages).not.toHaveBeenCalled();
    prepareChapterSoon(chapter(2), 120);
    await vi.advanceTimersByTimeAsync(120);
    expect(mocks.fetchPages).toHaveBeenCalledTimes(1);
  });
});

describe("preparing what Continue reading opens", () => {
  test("looks the chapter up once the page has settled", async () => {
    const find = vi.fn(async () => chapter(1));
    prepareResumeSoon(find);
    expect(find).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(mocks.warm).toHaveBeenCalledWith("1/1");
  });

  test("leaving the page calls it off, also while the chapter is looked up", async () => {
    const find = vi.fn(async () => chapter(1));
    prepareResumeSoon(find)();
    let found!: (value: ReturnType<typeof chapter>) => void;
    const cancel = prepareResumeSoon(() => new Promise((resolve) => { found = resolve; }));
    await vi.advanceTimersByTimeAsync(2000);
    cancel();
    found(chapter(2));
    await settle();
    expect(find).not.toHaveBeenCalled();
    expect(mocks.fetchPages).not.toHaveBeenCalled();
  });
});
