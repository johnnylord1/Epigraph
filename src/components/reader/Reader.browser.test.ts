/// <reference types="@vitest/browser/matchers" />
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "@vitest/browser/context";
import { DEFAULT_SETTINGS, store } from "../../store/state.svelte";
import type { Chapter, Manga } from "../../lib/types";
import { resetMangaProgressRuntimeForTests } from "../../lib/reader/mangaProgressRuntime";
import { resetManagedSourceRuntime } from "../../lib/manga/runtime/managed";

const { fetchPages, writes, storedPage, preloadBlobUrls, warmResolvedMediaUrl, imageDelay } = vi.hoisted(() => ({
  imageDelay: { ms: 0 },
  fetchPages: vi.fn(),
  storedPage: vi.fn(async (_chapterId: number) => 0),
  writes: [] as Array<{ ids: number[]; lastPageRead?: number; isRead?: boolean; isBookmarked?: boolean }>,
  preloadBlobUrls: vi.fn(async (_urls: string[], _priorityIndex?: number) => [] as string[]),
  warmResolvedMediaUrl: vi.fn(async () => ""),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null), convertFileSrc: (path: string) => path }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("../../lib/manga/runtime", () => ({ fetchSourceChapterPages: fetchPages }));
vi.mock("../../lib/client", () => ({
  getServerUrl: () => "http://127.0.0.1:0",
  getServerAuthHeader: () => ({}),
  serverFileUrl: (url: string) => url,
  gql: vi.fn(async (query: string, variables: any) => {
    if (query.includes("GetChapterProgress")) return { chapter: { id: variables.id, lastPageRead: 0, isRead: false } };
    if (query.includes("UpdateChaptersProgress")) writes.push({ ...variables });
    return {};
  }),
  thumbUrl: (url: string) => url,
}));
vi.mock("../../lib/imageCache", () => ({
  acquireResolvedMediaUrl: vi.fn(async (url: string) => ({ url, resolvedUrl: url, release: () => {} })),
  preloadBlobUrls, resetImageCache: vi.fn(),
  resolvedImage: (node: HTMLImageElement, input: string) => { if (imageDelay.ms) setTimeout(() => { node.src = input; }, imageDelay.ms); else node.src = input; return { update(next: string) { node.src = next; }, destroy() {} }; }, warmResolvedMediaUrl,
}));
vi.mock("../../lib/reader/storedChapterPage", () => ({ storedChapterPage: storedPage }));
vi.mock("../../lib/discord", () => ({ setReading: vi.fn(async () => {}), clearActivity: vi.fn(async () => {}) }));

import Reader from "./Reader.svelte";

function key(key: string) {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

function clickViewer(viewer: HTMLElement, fx: number, fy = 0.5) {
  const box = viewer.getBoundingClientRect();
  return fireEvent.click(viewer, { clientX: box.left + box.width * fx, clientY: box.top + box.height * fy });
}

describe("manga reader progress lifecycle", () => {
  beforeEach(() => {
    imageDelay.ms = 0;
    localStorage.clear();
    resetMangaProgressRuntimeForTests();
    // Drops the page lists kept from the test before.
    resetManagedSourceRuntime();
    writes.length = 0;
    preloadBlobUrls.mockClear();
    warmResolvedMediaUrl.mockClear();
    fetchPages.mockReset();
    storedPage.mockReset();
    storedPage.mockResolvedValue(0);
    const page = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: Array.from({ length: 10 }, () => page) } });
    store.settings = { ...DEFAULT_SETTINGS, pageStyle: "single", readingDirection: "ltr", autoMarkRead: true, autoBookmark: false, discordRpc: false };
    store.activeManga = { id: 91, title: "Reader certification", thumbnailUrl: "", inLibrary: true } as Manga;
    store.activeChapter = { id: 81, mangaId: 91, name: "Chapter 1", pageCount: 10, lastPageRead: 0, isRead: false } as Chapter;
    store.activeChapterList = [store.activeChapter];
    store.pageUrls = [];
    store.pageNumber = 1;
    store.bookmarks = [];
    store.history = [];
    store.readLog = [];
  });
  afterEach(async () => { cleanup(); store.activeChapter = null; store.activeManga = null; await page.viewport(1280, 800); });

  test.each(["single", "fade"] as const)("advances to page four without reloading and saves partial progress in %s", async (style) => {
    store.settings.pageStyle = style;
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(2));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(3));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(4));
    await waitFor(() => expect(writes.at(-1)).toEqual({ ids: [81], lastPageRead: 3, isRead: false }));
    expect(fetchPages).toHaveBeenCalledTimes(1);
    expect(store.readLog).toHaveLength(0);
  });

  test("gets the next chapter ready near the end, so turning into it asks the source nothing", async () => {
    store.activeChapterList = [store.activeChapter!, { id: 82, mangaId: 91, name: "Chapter 2", chapterNumber: 2, pageCount: 10, lastPageRead: 0, isRead: false } as Chapter];
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    for (let turned = 2; turned <= 7; turned += 1) {
      key("ArrowRight");
      await waitFor(() => expect(store.pageNumber).toBe(turned));
    }
    expect(fetchPages).toHaveBeenCalledTimes(1);
    key("ArrowRight");
    await waitFor(() => expect(fetchPages).toHaveBeenLastCalledWith({ chapterId: 82 }));
    store.activeChapter = store.activeChapterList[1];
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    await waitFor(() => expect(store.pageNumber).toBe(1));
    expect(fetchPages).toHaveBeenCalledTimes(2);
  });

  test("opens at the page Core kept when Suwayomi shows the chapter unopened", async () => {
    storedPage.mockResolvedValue(6);
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    await waitFor(() => expect(store.pageNumber).toBe(7));
    expect(storedPage).toHaveBeenCalledWith(81);
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(8));
    await waitFor(() => expect(writes.at(-1)).toEqual({ ids: [81], lastPageRead: 7, isRead: false }));
  });

  test("does not ask Core when Suwayomi already has a page or the chapter is finished", async () => {
    store.activeChapter = { ...store.activeChapter!, lastPageRead: 4 };
    store.activeChapterList = [store.activeChapter];
    render(Reader);
    await waitFor(() => expect(store.pageNumber).toBe(5));
    expect(storedPage).not.toHaveBeenCalled();
    cleanup();
    store.activeChapter = { ...store.activeChapter!, lastPageRead: 0, isRead: true };
    store.activeChapterList = [store.activeChapter];
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    expect(storedPage).not.toHaveBeenCalled();
    expect(store.pageNumber).toBe(1);
  });

  test("ignores a kept page past the chapter's end", async () => {
    storedPage.mockResolvedValue(40);
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(store.pageNumber).toBe(1);
  });

  test("turns pages from keys pressed while the page viewer has focus", async () => {
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    viewer.focus();
    expect(document.activeElement).toBe(viewer);
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await waitFor(() => expect(store.pageNumber).toBe(2));
  });

  test("right to left, the left arrow moves on and the chapter screens point that way", async () => {
    store.settings.readingDirection = "rtl";
    store.settings.autoNextChapter = false;
    store.activeChapter = { ...store.activeChapter!, chapterNumber: 1 } as Chapter;
    const next = { id: 82, mangaId: 91, name: "Quiet Canals", chapterNumber: 2, pageCount: 10, lastPageRead: 0, isRead: false } as Chapter;
    store.activeChapterList = [store.activeChapter, next];
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    key("ArrowLeft");
    await waitFor(() => expect(store.pageNumber).toBe(2));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(1));
    store.pageNumber = 10;
    key("ArrowLeft");
    const go = await waitFor(() => {
      const button = container.querySelector<HTMLButtonElement>(".chapter-end .chapter-end-go");
      expect(button?.textContent).toContain("Continue");
      return button!;
    });
    // The arrow leads the label, on the side the next pages lie.
    expect(go.firstElementChild?.tagName.toLowerCase()).toBe("svg");
    expect(go.lastElementChild).toBe(go.firstElementChild);
    key("ArrowRight");
    await waitFor(() => expect(container.querySelector(".chapter-end")).toBeNull());
    expect(store.pageNumber).toBe(10);
  });

  test("records history and bookmarks once per page, not again when settings are re-adopted", async () => {
    store.settings.autoBookmark = true;
    const history = vi.spyOn(store, "addHistory");
    const bookmark = vi.spyOn(store, "addBookmark");
    try {
      render(Reader);
      await waitFor(() => expect(store.pageUrls).toHaveLength(10));
      key("ArrowRight");
      await waitFor(() => expect(store.pageNumber).toBe(2));
      await waitFor(() => expect(bookmark).toHaveBeenCalled());
      const calls = [history.mock.calls.length, bookmark.mock.calls.length];

      // A detached window replaces its settings whenever another window persists state.
      store.settings = { ...store.settings };
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect([history.mock.calls.length, bookmark.mock.calls.length]).toEqual(calls);
    } finally {
      history.mockRestore();
      bookmark.mockRestore();
    }
  });

  test("keeps longstrip images and scroll position stable after saving a page", async () => {
    store.settings.pageStyle = "longstrip";
    store.settings.autoNextChapter = false;
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelectorAll("img[data-local-page]")).toHaveLength(10));
    const images = [...container.querySelectorAll<HTMLImageElement>("img[data-local-page]")];
    await waitFor(() => expect(images[3].complete && images[3].naturalHeight > 0).toBe(true));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    await fireEvent.pointerDown(viewer);
    images[3].scrollIntoView({ block: "start" });
    await waitFor(() => expect(writes.at(-1)?.lastPageRead).toBe(3));
    const savedTop = viewer.scrollTop;
    expect(savedTop).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(container.querySelector('img[data-local-page="4"]')).toBe(images[3]);
    expect(viewer.scrollTop).toBe(savedTop);
  });

  test("reads a longstrip seam the other way round once the reader scrolls back up", async () => {
    store.settings.pageStyle = "longstrip";
    store.settings.autoNextChapter = true;
    store.activeChapter = { ...store.activeChapter!, chapterNumber: 1 } as Chapter;
    const next = { id: 82, mangaId: 91, name: "Quiet Canals", chapterNumber: 2, pageCount: 10, lastPageRead: 0, isRead: false } as Chapter;
    store.activeChapterList = [store.activeChapter, next];
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelectorAll("img[data-local-page]")).toHaveLength(10));
    const images = [...container.querySelectorAll<HTMLImageElement>("img[data-local-page]")];
    await waitFor(() => expect(images.slice(0, 7).every((img) => img.complete && img.naturalHeight > 0)).toBe(true));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    const seam = () => container.querySelector<HTMLElement>(".strip-chapter-seam")!;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 80));
    await fireEvent.pointerDown(viewer);

    images[3].scrollIntoView({ block: "start" });
    await settle();
    images[5].scrollIntoView({ block: "start" });
    await waitFor(() => expect(seam().textContent).toContain("Finished · Chapter 1"));
    expect(seam().textContent).toContain("Next · Chapter 2");
    expect(seam()).not.toHaveClass("is-up");

    images[2].scrollIntoView({ block: "start" });
    await waitFor(() => expect(seam().textContent).toContain("Previous · Chapter 1"));
    expect(seam().textContent).toContain("Start of chapter 2");
    expect(seam()).toHaveClass("is-up");

    images[4].scrollIntoView({ block: "start" });
    await waitFor(() => expect(seam().textContent).toContain("Finished · Chapter 1"));
  });

  const stripChapterList = () => [81, 82, 83, 84, 85].map((id, i) => ({ id, mangaId: 91, name: `Quiet Canals ${i}`, chapterNumber: i + 1, pageCount: 10, lastPageRead: 0, isRead: false }) as Chapter);

  test("reads on through every chapter of the strip while its images are still arriving", async () => {
    store.settings.pageStyle = "longstrip";
    store.settings.fitMode = "width";
    store.settings.autoNextChapter = true;
    imageDelay.ms = 250;
    store.activeChapterList = stripChapterList();
    store.activeChapter = store.activeChapterList[0];
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelectorAll("img[data-local-page]")).toHaveLength(10));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    await fireEvent.pointerDown(viewer);
    const seen = new Set<string>();
    const order: number[] = [];
    let early: string | null = null;
    for (let step = 0; step < 220 && !seen.has("85/10"); step += 1) {
      viewer.scrollTop += 500;
      await new Promise((resolve) => setTimeout(resolve, 60));
      const view = viewer.getBoundingClientRect();
      for (const img of container.querySelectorAll<HTMLImageElement>("img[data-local-page]")) {
        const box = img.getBoundingClientRect();
        if (box.bottom <= view.top || box.top >= view.bottom) continue;
        seen.add(`${img.dataset.chapter}/${img.dataset.localPage}`);
        if (order.at(-1) !== Number(img.dataset.chapter)) order.push(Number(img.dataset.chapter));
      }
      for (const chapter of store.activeChapterList) {
        if (chapter.isRead && !seen.has(`${chapter.id}/10`)) early ??= `chapter ${chapter.id} was marked read before its last page`;
      }
      const inStrip = new Set([...container.querySelectorAll<HTMLElement>("img[data-chapter]")].map((img) => img.dataset.chapter));
      expect(inStrip.size).toBeLessThanOrEqual(3);
    }
    expect(early).toBeNull();
    // Every page of every chapter passed by: none was skipped, and the strip never got stuck.
    expect(seen.size).toBe(50);
    expect([...new Set(order)]).toEqual([81, 82, 83, 84, 85]);
  }, 40000);

  test("offers another try at the end of the strip when the next chapter does not load", async () => {
    store.settings.pageStyle = "longstrip";
    store.settings.fitMode = "width";
    store.settings.autoNextChapter = true;
    store.activeChapterList = stripChapterList();
    store.activeChapter = store.activeChapterList[0];
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelectorAll("img[data-local-page]")).toHaveLength(10));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    await waitFor(() => expect(container.querySelector("img[data-local-page='1']")).toHaveAttribute("data-page-state", "loaded"));
    const loadPages = fetchPages.getMockImplementation();
    fetchPages.mockRejectedValue(new Error("offline"));
    await fireEvent.pointerDown(viewer);
    const toEnd = async () => { viewer.scrollTop = viewer.scrollHeight; await new Promise((resolve) => setTimeout(resolve, 80)); };
    await waitFor(async () => {
      await toEnd();
      expect(container.querySelector(".strip-seam-status")?.textContent).toContain("The next chapter did not load.");
    }, { timeout: 5000 });
    const calls = fetchPages.mock.calls.length;
    viewer.scrollTop -= 200;
    await toEnd();
    expect(fetchPages.mock.calls.length).toBe(calls);

    if (loadPages) fetchPages.mockImplementation(loadPages);
    else fetchPages.mockResolvedValue({ fetchChapterPages: { pages: Array.from({ length: 10 }, (_, i) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><text>${i}</text></svg>`)}`) } });
    await fireEvent.click(container.querySelector<HTMLButtonElement>(".strip-seam-status button")!);
    await waitFor(() => expect(container.querySelectorAll('img[data-chapter="82"]')).toHaveLength(10));
  }, 20000);

  test("keeps the longstrip page under the read line when the viewer is resized, as fullscreen does", async () => {
    store.settings.pageStyle = "longstrip";
    store.settings.fitMode = "width";
    store.settings.autoNextChapter = false;
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelectorAll("img[data-local-page]")).toHaveLength(10));
    const images = [...container.querySelectorAll<HTMLImageElement>("img[data-local-page]")];
    await waitFor(() => expect(images.slice(0, 5).every((img) => img.complete && img.naturalHeight > 0)).toBe(true));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    const readLine = () => viewer.getBoundingClientRect().top + viewer.clientHeight * 0.2;
    const pageUnderLine = () => images.findLast((img) => img.getBoundingClientRect().top <= readLine())!;
    const depthIntoPage = (img: HTMLElement) => {
      const box = img.getBoundingClientRect();
      return (readLine() - box.top) / box.height;
    };

    await fireEvent.pointerDown(viewer);
    const page4 = images[3].getBoundingClientRect();
    viewer.scrollTop += page4.top + page4.height * 0.6 - readLine();
    await waitFor(() => expect(store.pageNumber).toBe(4));

    try {
      // Leaving and entering fullscreen: the strip reflows to the new width and height.
      for (const [width, height] of [[900, 600], [1280, 800]]) {
        const before = viewer.clientWidth;
        await page.viewport(width, height);
        await waitFor(() => expect(viewer.clientWidth).not.toBe(before));
        await new Promise((resolve) => setTimeout(resolve, 150));
        expect(pageUnderLine()).toBe(images[3]);
        expect(depthIntoPage(images[3])).toBeCloseTo(0.6, 1);
        expect(store.pageNumber).toBe(4);
      }
    } finally {
      await page.viewport(1280, 800);
    }
  });

  test.each(["height", "screen"] as const)("keeps longstrip slices of one width aligned when fitting to %s", async (fitMode) => {
    const slice = (height: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${height}"><rect width="400" height="${height}" fill="white"/></svg>`)}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [slice(600), slice(3000), slice(600), slice(3000)] } });
    store.settings.pageStyle = "longstrip";
    store.settings.fitMode = fitMode;
    store.settings.autoNextChapter = false;
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelectorAll("img[data-local-page]")).toHaveLength(4));
    const images = [...container.querySelectorAll<HTMLImageElement>("img[data-local-page]")];
    await waitFor(() => expect(images.every((img) => img.complete && img.naturalHeight > 0)).toBe(true));
    // A slice taller than the viewer used to be capped to its height and shrink narrower.
    await waitFor(() => expect(new Set(images.map((img) => Math.round(img.getBoundingClientRect().width)))).toEqual(new Set([400])));
  });

  test("opens a page taller than the viewer at its top", async () => {
    const tall = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="3000"><rect width="400" height="3000" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [tall, tall] } });
    store.settings.fitMode = "original";
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(2));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    const image = await waitFor(() => {
      const img = viewer.querySelector<HTMLImageElement>("img")!;
      expect(img.complete && img.naturalHeight > 0).toBe(true);
      return img;
    });
    viewer.scrollTop = 0;
    // Centering alone pushed the top of the page above the viewer, out of scroll reach.
    expect(image.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewer.getBoundingClientRect().top - 1);
  });

  test("opening an unread chapter at its saved final page does not complete it", async () => {
    store.activeChapter = { ...store.activeChapter!, lastPageRead: 9 };
    store.activeChapterList = [store.activeChapter];
    render(Reader);
    await waitFor(() => expect(store.pageNumber).toBe(10));
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(writes).toEqual([]);
    expect(store.activeChapter?.isRead).toBe(false);
    expect(store.readLog).toHaveLength(0);
  });

  test("persists the zero-based final page and completion exactly once after real navigation", async () => {
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));

    for (let page = 2; page <= 10; page += 1) {
      key("ArrowRight");
      await waitFor(() => expect(store.pageNumber).toBe(page));
    }

    await waitFor(() => expect(writes.at(-1)).toEqual({ ids: [81], lastPageRead: 9, isRead: true }));
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(writes.filter((entry) => entry.isRead)).toHaveLength(1);
    expect(store.readLog).toHaveLength(1);
  });

  test("a detached window opens on the page list the main window handed over, once", async () => {
    const handedOver = Array.from({ length: 3 }, (_, index) => `http://127.0.0.1:0/api/v1/manga/91/chapter/1/page/${index}`);
    render(Reader, { props: { initialPages: { chapterId: 81, urls: handedOver } } });
    await waitFor(() => expect(store.pageUrls).toEqual(handedOver));
    expect(fetchPages).not.toHaveBeenCalled();
    cleanup();

    store.pageUrls = [];
    render(Reader, { props: { initialPages: { chapterId: 999, urls: handedOver } } });
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    expect(fetchPages).toHaveBeenCalledTimes(1);
  });

  test("a detached comics reader can switch chapters and close with Escape", async () => {
    const original = `${location.pathname}${location.search}${location.hash}`;
    history.replaceState(history.state, "", `${location.pathname}${location.search ? `${location.search}&` : "?"}detachedReader=1${location.hash}`);
    const next = { id: 82, mangaId: 91, name: "Chapter 2", pageCount: 10, lastPageRead: 0, isRead: false } as Chapter;
    store.activeChapterList = [store.activeChapter!, next];
    try {
      const { container } = render(Reader);
      await waitFor(() => expect(store.pageUrls).toHaveLength(10));
      for (let pageNumber = 2; pageNumber <= 10; pageNumber += 1) {
        key("ArrowRight");
        await waitFor(() => expect(store.pageNumber).toBe(pageNumber));
      }
      key("ArrowRight");
      await waitFor(() => expect(container.querySelector(".chapter-end")).not.toBeNull());
      key("ArrowRight");
      await waitFor(() => expect(store.activeChapter?.id).toBe(82));
      key("Escape");
      await waitFor(() => expect(store.activeChapter).toBeNull());
    } finally {
      history.replaceState(history.state, "", original);
    }
  });

  test("a chapter the source cannot reach is explained without the raw exception and retried on request", async () => {
    fetchPages.mockRejectedValueOnce(new Error("Exception while fetching data (/fetchChapterPages) : Connection refused: getsockopt\r\n\r\njava.io.IOException: Connection refused: getsockopt"));
    const { container, getByRole } = render(Reader);
    await waitFor(() => expect(container.textContent).toContain("The source did not respond."));
    expect(container.textContent).not.toContain("java.io.IOException");

    await fireEvent.click(getByRole("button", { name: "Retry chapter" }));
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    expect(fetchPages).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("The source did not respond.");
  });

  test("zooms a wide page to its first half and opens on the configured side", async () => {
    await page.viewport(1280, 800);
    const wide = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="700"><rect width="1600" height="700" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [wide, wide] } });
    store.settings.readerZoomWidePages = true;
    store.settings.readerZoomStart = "right";
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(2));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    const window = await waitFor(() => {
      const node = container.querySelector<HTMLElement>(".zoomed-wide-page");
      expect(node).toBeTruthy();
      return node!;
    });
    const image = window.querySelector<HTMLImageElement>("img")!;
    await waitFor(() => expect(image.complete && image.naturalWidth > 0).toBe(true));
    await waitFor(() => expect(window.getBoundingClientRect().width).toBeGreaterThan(viewer.clientWidth));
    await waitFor(() => expect(viewer.scrollLeft).toBeGreaterThan(0));
  });

  test.each([
    ["ltr", 0],
    ["rtl", 1],
  ] as const)("automatic wide-page zoom starts at the %s reading edge", async (direction, edge) => {
    await page.viewport(1280, 800);
    const wide = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="700"><rect width="1600" height="700" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [wide, wide] } });
    store.settings.readerZoomWidePages = true;
    store.settings.readerZoomStart = "auto";
    store.settings.readingDirection = direction;
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelector<HTMLImageElement>(".zoomed-wide-page img")?.naturalWidth).toBeGreaterThan(0));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    await waitFor(() => {
      if (edge === 0) expect(viewer.scrollLeft).toBe(0);
      else expect(viewer.scrollLeft).toBeGreaterThan(0);
    });
  });

  test("leaves wide-page zoom off when unset", async () => {
    const wide = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="700"><rect width="1600" height="700" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [wide] } });
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(1));
    await waitFor(() => expect(document.querySelector<HTMLImageElement>(".comic-page-window img")?.naturalWidth).toBeGreaterThan(0));
    expect(document.querySelector(".zoomed-wide-page")).toBeNull();
  });

  test("trims uniform image borders asynchronously and restores the original when switched off", async () => {
    const scan = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="white"/><rect x="40" y="24" width="720" height="352" fill="#404040"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [scan, scan] } });
    store.settings.readerCropBorders = true;
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(2));
    const image = await waitFor(() => {
      const current = container.querySelector<HTMLImageElement>(".comic-page-window img")!;
      expect(current.src.startsWith("blob:")).toBe(true);
      expect(current.complete && current.naturalWidth > 0).toBe(true);
      return current;
    });
    expect(image.naturalWidth).toBeLessThan(800);
    expect(image.naturalHeight).toBeLessThan(400);
    store.settings.readerCropBorders = false;
    await waitFor(() => expect(image.naturalWidth).toBe(800));
  });

  test("shows the next page, cropped, after a turn from a cropped page", async () => {
    const bordered = (fill: string, width: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="400"><rect width="${width}" height="400" fill="white"/><rect x="80" y="50" width="${width - 160}" height="300" fill="${fill}"/></svg>`)}`;
    const pages = [bordered("red", 800), bordered("blue", 1000)];
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages } });
    store.settings.pageStyle = "single";
    store.settings.readerCropBorders = true;
    const { container } = render(Reader);
    const croppedWidth = async (below: number, above: number) => waitFor(() => {
      const image = container.querySelector<HTMLImageElement>(".comic-page-window img")!;
      expect(image.src.startsWith("blob:")).toBe(true);
      expect(image.naturalWidth).toBeGreaterThan(above);
      expect(image.naturalWidth).toBeLessThan(below);
      return image;
    });
    await croppedWidth(800, 600);
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(2));
    const image = await croppedWidth(1000, 810);
    store.settings.readerCropBorders = false;
    await waitFor(() => expect(image.src).toBe(pages[1]));
  });

  test("split and zoomed wide pages keep their shape in every fit", async () => {
    await page.viewport(1200, 800);
    const wide = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="2100" height="1400"><rect width="2100" height="1400" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [wide, wide] } });
    store.settings.pageStyle = "single";
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelector<HTMLImageElement>(".comic-page-window img")?.naturalWidth).toBe(2100));
    for (const readerZoom of [1, 0.5]) {
      store.settings.readerZoom = readerZoom;
      for (const fitMode of ["width", "height", "screen", "original"] as const) {
        store.settings.fitMode = fitMode;
        for (const split of [true, false]) {
          store.settings.readerSplitWidePages = split;
          store.settings.readerZoomWidePages = !split;
          await waitFor(() => {
            const frame = container.querySelector<HTMLElement>(split ? ".split-wide-page" : ".zoomed-wide-page")!;
            const picture = frame.querySelector("img")!.getBoundingClientRect();
            const shown = frame.getBoundingClientRect();
            expect(picture.width / picture.height).toBeCloseTo(1.5, 1);
            expect(shown.width).toBeCloseTo(split ? picture.width / 2 : picture.width, 0);
            if (fitMode === "height" || fitMode === "screen") expect(picture.height).toBeLessThanOrEqual(801);
            if (fitMode === "width") expect(shown.width).toBeCloseTo(1200 * readerZoom * (split ? 1 : 2), 0);
            if (fitMode === "original") expect(shown.width).toBeCloseTo(split ? 1050 : 2100, 0);
          });
        }
      }
    }
  });

  test("switches requested Single to Double only in a landscape window when enabled", async () => {
    await page.viewport(1280, 800);
    store.settings.pageStyle = "single";
    store.settings.readerDoubleInWideWindows = true;
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelector(".double-wrap")).toBeTruthy());
    expect(store.settings.pageStyle).toBe("single");
    await page.viewport(800, 900);
    await waitFor(() => expect(container.querySelector(".double-wrap")).toBeNull());
    expect(store.pageNumber).toBe(1);
  });

  test("split wide pages into two Single turns without adding a progress page", async () => {
    const wide = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="700"><rect width="1600" height="700" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [wide, wide] } });
    const chapter = { ...store.activeChapter!, id: 181, pageCount: 2 };
    store.activeChapter = chapter;
    store.activeChapterList = [chapter];
    store.settings.readerSplitWidePages = true;
    store.settings.readerSplitRightFirst = true;
    store.settings.autoBookmark = true;
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelector<HTMLImageElement>(".split-wide-page img")?.naturalWidth).toBeGreaterThan(0));
    const image = container.querySelector<HTMLImageElement>(".split-wide-page img")!;
    expect(image.style.getPropertyValue("--comic-half-offset")).toBe("-50%");
    key("ArrowRight");
    await waitFor(() => expect(image.style.getPropertyValue("--comic-half-offset")).toBe("0"));
    expect(store.pageNumber).toBe(1);
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(2));
    await waitFor(() => expect(writes.at(-1)?.lastPageRead).toBe(1));
    expect(store.bookmarks.some((bookmark) => bookmark.pageNumber === 2)).toBe(true);
  });

  test("does not split wide pages when the setting is unset", async () => {
    const wide = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="700"><rect width="1600" height="700" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [wide, wide] } });
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(2));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(2));
  });

  test("shows real source-page numbers by default and hides them when disabled", async () => {
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    await waitFor(() => expect(container.querySelector(".reader-page-count")?.textContent).toContain("1 / 10"));
    store.settings.readerShowPageNumber = false;
    await waitFor(() => expect(container.querySelector(".reader-page-count")).toBeNull());
    store.settings.readerShowPageNumber = undefined;
    await waitFor(() => expect(container.querySelector(".reader-page-count")?.textContent).toContain("1 / 10"));
  });

  test("labels a double-page spread with its real source page numbers", async () => {
    const page = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1000"><rect width="600" height="1000" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [page, page, page, page] } });
    store.settings.pageStyle = "double";
    store.settings.readerShowPageNumber = true;
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelector<HTMLImageElement>(".double-wrap img")?.naturalHeight).toBeGreaterThan(0));
    await waitFor(() => expect(container.querySelector(".reader-page-count")?.textContent).toContain("1 / 4"));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(2));
    await waitFor(() => expect(container.querySelector(".reader-page-count")?.textContent).toContain("2–3 / 4"));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(4));
    await waitFor(() => expect(container.querySelector(".reader-page-count")?.textContent).toContain("4 / 4"));
  });

  test.each([
    [0, 0],
    [4, 4],
  ])("preloads the stored count of pages ahead (%i)", async (configured, expected) => {
    store.settings.serverAuthEnabled = true;
    store.settings.preloadPages = configured;
    render(Reader);
    await waitFor(() => expect(preloadBlobUrls).toHaveBeenCalled());
    expect(preloadBlobUrls.mock.calls[0][0]).toHaveLength(expected);
  });

  test("the options panel keeps the view for this title and turns splitting and cropping on", async () => {
    store.settings.pageStyle = "single";
    store.settings.readingDirection = "ltr";
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    await fireEvent.click(container.querySelectorAll(".reader-top-actions button")[1]!);
    await waitFor(() => expect(container.querySelector(".rp-panel")).toBeTruthy());
    await fireEvent.click(within(container).getByRole("switch", { name: "Split wide pages" }));
    await fireEvent.click(within(container).getByRole("switch", { name: "Crop borders" }));
    expect(store.settings.readerSplitWidePages).toBe(true);
    expect(store.settings.readerCropBorders).toBe(true);

    await fireEvent.click(within(container).getByRole("button", { name: "All titles" }));
    await fireEvent.click(within(container).getByRole("button", { name: "Right to left" }));
    expect(store.settings.readingDirection).toBe("ltr");
    expect(store.settings.comicReaderTitlePreferences["91"]).toMatchObject({ own: true, pageStyle: "single", readingDirection: "rtl" });

    await fireEvent.click(within(container).getByRole("button", { name: "This title" }));
    await waitFor(() => expect(within(container).getByRole("button", { name: "Left to right" }).getAttribute("aria-pressed")).toBe("true"));
  });

  test("stores changed style and direction per title only while remember-per-title is enabled", async () => {
    store.settings.readerRememberPerTitle = true;
    store.settings.pageStyle = "single";
    store.settings.readingDirection = "ltr";
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    key("d");
    key("q");
    expect(store.settings.readingDirection).toBe("ltr");
    expect(store.settings.pageStyle).toBe("single");
    expect(store.settings.comicReaderTitlePreferences["91"]).toMatchObject({ readingDirection: "rtl", pageStyle: "fade" });
    store.settings.readerRememberPerTitle = false;
    key("d");
    expect(store.settings.readingDirection).toBe("rtl");
    expect(store.settings.comicReaderTitlePreferences["91"]).toMatchObject({ readingDirection: "rtl", pageStyle: "fade" });
  });

  test("clicks on the page sides turn pages, follow the chosen layout and can be inverted", async () => {
    store.settings.fitMode = "screen";
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    await clickViewer(viewer, 0.9);
    await waitFor(() => expect(store.pageNumber).toBe(2));
    await clickViewer(viewer, 0.1);
    await waitFor(() => expect(store.pageNumber).toBe(1));
    store.settings.readerClickZones = "edges";
    await clickViewer(viewer, 0.1);
    await waitFor(() => expect(store.pageNumber).toBe(2));
    store.settings.readerClickZones = "sides";
    store.settings.readerInvertClicks = "horizontal";
    await clickViewer(viewer, 0.1);
    await waitFor(() => expect(store.pageNumber).toBe(3));
    store.settings.readerClickZones = "off";
    await clickViewer(viewer, 0.9);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(store.pageNumber).toBe(3);
  });

  test("a click shows the rest of a tall page before turning it, unless told not to", async () => {
    const tall = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="3000"><rect width="400" height="3000" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [tall, tall, tall] } });
    store.settings.fitMode = "original";
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(3));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    await waitFor(() => expect(viewer.scrollHeight).toBeGreaterThan(viewer.clientHeight + 100));
    await clickViewer(viewer, 0.9);
    await waitFor(() => expect(viewer.scrollTop).toBeGreaterThan(0));
    expect(store.pageNumber).toBe(1);
    store.settings.readerPanBeforeTurn = false;
    await clickViewer(viewer, 0.9);
    await waitFor(() => expect(store.pageNumber).toBe(2));
  });

  test("the next chapter passes over the same chapter from another group and, when asked, read ones", async () => {
    const chapter = (id: number, number: number, scanlator: string, isRead = false) =>
      ({ id, mangaId: 91, name: `Chapter ${number}`, chapterNumber: number, scanlator, pageCount: 10, lastPageRead: 0, isRead }) as Chapter;
    store.activeChapter = chapter(81, 1, "Alpha");
    store.activeChapterList = [store.activeChapter, chapter(82, 2, "Beta"), chapter(83, 2, "Alpha"), chapter(84, 3, "Alpha", true), chapter(85, 4, "Alpha")];
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    key("]");
    await waitFor(() => expect(store.activeChapter?.id).toBe(83));
    await waitFor(() => expect(fetchPages).toHaveBeenCalledTimes(2));
    store.settings.readerSkipRead = true;
    key("]");
    await waitFor(() => expect(store.activeChapter?.id).toBe(85));
  });

  test("swap pages flips the order of a double-page spread", async () => {
    const page = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1000"><rect width="600" height="1000" fill="white"/></svg>')}`;
    fetchPages.mockResolvedValue({ fetchChapterPages: { pages: [page, page, page, page] } });
    store.settings.pageStyle = "double";
    const { container } = render(Reader);
    await waitFor(() => expect(container.querySelector<HTMLImageElement>(".double-wrap img")?.naturalHeight).toBeGreaterThan(0));
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(2));
    const order = () => [...container.querySelectorAll<HTMLImageElement>(".double-wrap img")].map((image) => image.dataset.page);
    await waitFor(() => expect(order()).toEqual(["2", "3"]));
    store.settings.readerSwapPages = true;
    await waitFor(() => expect(order()).toEqual(["3", "2"]));
  });

  test("double-clicking the middle of a page magnifies it and a page turn puts it back", async () => {
    store.settings.fitMode = "screen";
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    const viewer = container.querySelector<HTMLElement>(".viewer")!;
    const image = await waitFor(() => {
      const img = viewer.querySelector<HTMLImageElement>("img")!;
      expect(img.complete && img.naturalHeight > 0).toBe(true);
      return img;
    });
    const before = image.getBoundingClientRect().height;
    const box = viewer.getBoundingClientRect();
    const middle = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
    await fireEvent.dblClick(image, middle);
    await waitFor(() => expect(viewer.classList.contains("magnified")).toBe(true));
    expect(image.getBoundingClientRect().height).toBeGreaterThan(before * 1.8);
    key("ArrowRight");
    await waitFor(() => expect(store.pageNumber).toBe(2));
    await waitFor(() => expect(viewer.classList.contains("magnified")).toBe(false));
    store.settings.readerDoubleClickZoom = false;
    await fireEvent.dblClick(viewer, middle);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(viewer.classList.contains("magnified")).toBe(false);
  });

  test("right-clicking a page offers to save or copy it, unless the page menu is off", async () => {
    const { container } = render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));
    const image = await waitFor(() => {
      const img = container.querySelector<HTMLImageElement>(".viewer img")!;
      expect(img.src).not.toBe("");
      return img;
    });
    await fireEvent.contextMenu(image, { clientX: 300, clientY: 300 });
    const menu = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[role="menu"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(within(menu).getByText("Save page")).toBeTruthy();
    expect(within(menu).getByText("Copy page")).toBeTruthy();
    await fireEvent.mouseDown(document.body);
    await waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    store.settings.readerPageMenu = false;
    await fireEvent.contextMenu(image, { clientX: 300, clientY: 300 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  test("toggling a bookmark in the comic reader persists isBookmarked to Suwayomi both ways", async () => {
    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));

    key("m");
    await waitFor(() => expect(writes.some((w) => w.ids.includes(81) && w.isBookmarked === true)).toBe(true));
    expect(store.activeChapter?.isBookmarked).toBe(true);

    key("m");
    await waitFor(() => expect(writes.some((w) => w.ids.includes(81) && w.isBookmarked === false)).toBe(true));
    expect(store.activeChapter?.isBookmarked).toBe(false);
  });

  test("recognizes a remote chapter bookmark placed on another device and removes it on toggle", async () => {
    store.activeChapter = { ...store.activeChapter!, isBookmarked: true };
    store.activeChapterList = store.activeChapterList.map((ch) => ch.id === 81 ? { ...ch, isBookmarked: true } : ch);

    render(Reader);
    await waitFor(() => expect(store.pageUrls).toHaveLength(10));

    key("m");
    await waitFor(() => expect(writes.some((w) => w.ids.includes(81) && w.isBookmarked === false)).toBe(true));
    expect(store.activeChapter?.isBookmarked).toBe(false);
  });
});
