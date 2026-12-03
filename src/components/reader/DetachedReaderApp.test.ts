import { cleanup, render } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../lib/i18n/runtime";

const { win, closeRequested, flushAllMangaProgress } = vi.hoisted(() => {
  const closeRequested: Array<(event: { preventDefault(): void }) => void> = [];
  return {
    closeRequested,
    // Suwayomi is away: saving the last page never finishes.
    flushAllMangaProgress: vi.fn(() => new Promise<void>(() => {})),
    win: {
      isFullscreen: vi.fn(async () => false),
      setFullscreen: vi.fn(async () => {}),
      setTitle: vi.fn(async () => {}),
      onResized: vi.fn(async () => () => {}),
      onCloseRequested: vi.fn(async (handler: (event: { preventDefault(): void }) => void) => {
        closeRequested.push(handler);
        return () => {};
      }),
      destroy: vi.fn(async () => {}),
    },
  };
});

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));
// The window closes while it is still loading, before any reader opened.
vi.mock("../../lib/books/libraryState", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/books/libraryState")>(),
  reloadBookLibraryState: () => new Promise(() => {}),
}));
vi.mock("../../lib/reader/mangaProgressRuntime", () => ({
  configureDetachedMangaProgress: vi.fn(),
  flushAllMangaProgress,
}));

import { store, openBookReader } from "../../store/state.svelte";
import DetachedReaderApp from "./DetachedReaderApp.svelte";

describe("DetachedReaderApp", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    closeRequested.splice(0);
    store.activeNovelReader = null;
    store.activeChapter = null;
    store.activeBookReaderId = null;
  });

  it("closes without waiting for Suwayomi to save reading progress", async () => {
    const client = {
      label: "detached-reader-test",
      context: {
        runtimeServerUrl: "http://127.0.0.1:4567",
        runtimeServerLabel: null,
        runtimeResolvedLocalProfileId: null,
        runtimeResolvedLocalProfileMeta: null,
        target: { kind: "book", bookId: "book-1" },
      },
      notify: vi.fn(),
      request: vi.fn(async () => null),
      drain: vi.fn(async () => {}),
    };
    render(DetachedReaderApp, { props: { client: client as never } });
    await vi.waitFor(() => expect(closeRequested).toHaveLength(1));

    vi.useFakeTimers();
    const preventDefault = vi.fn();
    closeRequested[0]({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(flushAllMangaProgress).toHaveBeenCalledTimes(1);
    expect(win.destroy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(400);
    expect(client.request).toHaveBeenCalledWith("flushBookLibraryPersistence", []);
    expect(client.drain).toHaveBeenCalledTimes(1);
    expect(win.destroy).toHaveBeenCalledTimes(1);
  });

  it("destroys a novel reader when the native close arrives before the client is ready", async () => {
    render(DetachedReaderApp, { props: { client: null } });
    store.activeNovelReader = {
      novelId: "novel-1", chapterId: "chapter-1", chapterPath: "/chapter-1", chapterTitle: "Chapter 1", sourceId: "source-1",
    };
    await vi.waitFor(() => expect(closeRequested).toHaveLength(1));

    const preventDefault = vi.fn();
    closeRequested[0]({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    await vi.waitFor(() => expect(store.activeNovelReader).toBeNull());
    await vi.waitFor(() => expect(win.destroy).toHaveBeenCalledTimes(1));
  });

  it("bounds a book relay that never settles before destroying the window", async () => {
    win.destroy.mockClear();
    const client = {
      label: "detached-reader-test",
      context: {
        runtimeServerUrl: null, runtimeServerLabel: null, runtimeResolvedLocalProfileId: null,
        runtimeResolvedLocalProfileMeta: null, target: { kind: "book", bookId: "book-1" },
      },
      notify: vi.fn(),
      request: vi.fn(() => new Promise(() => {})),
      drain: vi.fn(async () => {}),
    };
    render(DetachedReaderApp, { props: { client: client as never } });
    await vi.waitFor(() => expect(closeRequested).toHaveLength(1));
    vi.useFakeTimers();
    openBookReader("book-1");
    closeRequested[0]({ preventDefault: vi.fn() });

    await vi.advanceTimersByTimeAsync(2200);
    expect(client.request).toHaveBeenCalledWith("flushBookLibraryPersistence", []);
    expect(win.destroy).toHaveBeenCalledTimes(1);
  });
});
