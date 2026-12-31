import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import "../../lib/i18n/runtime";
import type { Chapter, Manga } from "../../lib/types";

const { gqlMock, readyMock, fetchSourceChaptersMock } = vi.hoisted(() => ({
  gqlMock: vi.fn(),
  readyMock: vi.fn(async () => true),
  fetchSourceChaptersMock: vi.fn(async () => ({})),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null), convertFileSrc: (path: string) => path }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }));
vi.mock("../../lib/client", () => ({
  gql: gqlMock,
  LIBRARY_GQL_TIMEOUT_MS: 60_000,
  getServerUrl: () => "http://127.0.0.1:0",
  getServerAuthHeader: () => ({}),
  serverFileUrl: (url: string) => url,
  thumbUrl: (url: string) => url,
}));
// Each query is its own name, so the mock can answer per operation.
vi.mock("../../lib/queries", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("../../lib/queries");
  return Object.fromEntries(Object.keys(actual).map((name) => [name, name]));
});
vi.mock("../../lib/suwayomiReadiness", () => ({ waitForSuwayomiGraphqlReady: readyMock }));
vi.mock("../../lib/manga/runtime", () => ({ fetchSourceMangaChapters: fetchSourceChaptersMock }));
vi.mock("../../lib/manga/coverResolver", () => ({ resolveMangaCoverUrl: vi.fn(() => "") }));

import { invoke } from "@tauri-apps/api/core";
import { setLibraryWorksArriving } from "../../lib/recommendations/libraryLookupGate.svelte";
import { store } from "../../store/state.svelte";
import SeriesDetail from "./SeriesDetail.svelte";
import * as seriesDetailModule from "./SeriesDetail.svelte";

// The ambient *.svelte typings only declare the component, not module-script exports.
const { resetSeriesDetailCacheForTests } = seriesDetailModule as unknown as { resetSeriesDetailCacheForTests: () => void };

const MANGA = { id: 7, title: "Offline series", thumbnailUrl: "", inLibrary: true, chapterCount: 2, source: { id: "1", displayName: "Local" } } as unknown as Manga;

function chapter(id: number, name: string, isRead = false): Chapter {
  return { id, mangaId: 7, name, chapterNumber: id, sourceOrder: id, isRead, isDownloaded: false, isBookmarked: false, lastPageRead: 0, pageCount: 10, scanlator: null, uploadDate: "0" } as unknown as Chapter;
}

let suwayomiOnline = true;
let chapterList: Chapter[] = [];

function answer(query: string) {
  if (!suwayomiOnline) return Promise.reject(new Error("Failed to fetch"));
  switch (query) {
    case "GET_MANGA": return Promise.resolve({ manga: MANGA });
    case "GET_CHAPTERS": return Promise.resolve({ chapters: { nodes: chapterList } });
    case "GET_CATEGORIES": return Promise.resolve({ categories: { nodes: [] } });
    case "GET_DOWNLOAD_STATUS": return Promise.resolve({ downloadStatus: { state: "STOPPED", queue: [] } });
    case "GET_TRACKERS": return Promise.resolve({ trackers: { nodes: [] } });
    case "GET_MANGA_TRACK_RECORDS": return Promise.resolve({ manga: {} });
    default: return Promise.resolve({});
  }
}

describe("SeriesDetail while Suwayomi is unreachable", () => {
  beforeEach(() => {
    resetSeriesDetailCacheForTests();
    suwayomiOnline = true;
    chapterList = [chapter(1, "Arrival"), chapter(2, "Departure")];
    gqlMock.mockReset().mockImplementation((query: string) => answer(query));
    readyMock.mockReset().mockImplementation(async () => suwayomiOnline);
    fetchSourceChaptersMock.mockClear();
    store.activeChapter = null;
    store.activeManga = MANGA;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    store.activeManga = null;
  });

  test("opening a work keeps the covers the Library already has", async () => {
    // GET_MANGA only reads Suwayomi's database, so an open must not make every cover load again.
    gqlMock.mockImplementation((query: string) => query === "GET_MANGA"
      ? Promise.resolve({ manga: { ...MANGA, thumbnailUrl: "/api/v1/manga/7/thumbnail" } })
      : answer(query));
    const generation = store.libraryCoverCacheGeneration;
    render(SeriesDetail);
    await screen.findByText("Arrival", { selector: ".ch-name" });
    cleanup();
    render(SeriesDetail);
    await screen.findByText("Arrival", { selector: ".ch-name" });
    expect(store.libraryCoverCacheGeneration).toBe(generation);
  });

  test("coming back from the reader keeps the last known chapters and reloads them once Suwayomi answers", async () => {
    render(SeriesDetail);
    await screen.findByText("Arrival", { selector: ".ch-name" });
    cleanup();

    // The reader replaced the page; Suwayomi dropped out meanwhile and the reader marked chapter 1 as read.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    suwayomiOnline = false;
    render(SeriesDetail);
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText("Arrival", { selector: ".ch-name" })).toBeTruthy();
    expect(screen.getByText("Departure", { selector: ".ch-name" })).toBeTruthy();
    expect(screen.getByText(/Showing the last chapters loaded/)).toBeTruthy();
    expect(screen.queryByText(/No chapters match/i)).toBeNull();

    // Still offline at the next check: nothing is thrown away.
    await vi.advanceTimersByTimeAsync(5000);
    expect(screen.getByText("Arrival", { selector: ".ch-name" })).toBeTruthy();
    expect(screen.getByText(/Showing the last chapters loaded/)).toBeTruthy();

    suwayomiOnline = true;
    chapterList = [chapter(1, "Arrival", true), chapter(2, "Departure"), chapter(3, "Return")];
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByText("Return")).toBeTruthy());
    expect(screen.queryByText(/Showing the last chapters loaded/)).toBeNull();
  });

  test("with nothing loaded yet it offers a retry instead of an empty filter result, then recovers on its own", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    suwayomiOnline = false;
    render(SeriesDetail);
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText(/Chapters could not be loaded/i)).toBeTruthy();
    expect(screen.queryByText(/No chapters match/i)).toBeNull();

    suwayomiOnline = true;
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByText("Arrival", { selector: ".ch-name" })).toBeTruthy());
  });

  test("stops checking once the page is closed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    suwayomiOnline = false;
    render(SeriesDetail);
    await vi.advanceTimersByTimeAsync(0);
    cleanup();
    readyMock.mockClear();
    await vi.advanceTimersByTimeAsync(15000);
    expect(readyMock).not.toHaveBeenCalled();
  });
});

describe("SeriesDetail deleting downloaded chapters", () => {
  beforeEach(() => {
    resetSeriesDetailCacheForTests();
    suwayomiOnline = true;
    chapterList = [{ ...chapter(1, "Arrival"), isDownloaded: true }, chapter(2, "Departure")];
    gqlMock.mockReset().mockImplementation((query: string) => answer(query));
    readyMock.mockReset().mockImplementation(async () => suwayomiOnline);
    store.activeChapter = null;
    store.activeManga = MANGA;
    store.toasts = [];
  });
  afterEach(() => {
    cleanup();
    store.activeManga = null;
    store.toasts = [];
  });

  test("keeps a chapter it could not delete and says so", async () => {
    gqlMock.mockImplementation((query: string) => query === "DELETE_DOWNLOADED_CHAPTERS"
      ? Promise.reject(new Error("Suwayomi HTTP 500"))
      : answer(query));
    render(SeriesDetail);
    await fireEvent.click(await screen.findByTitle("Delete download"));

    await waitFor(() => expect(store.toasts.map(({ kind, title, body }) => ({ kind, title, body }))).toEqual([
      { kind: "error", title: "Could not delete the downloads", body: "Suwayomi HTTP 500" },
    ]));
    expect(screen.getByTitle("Delete download")).toBeTruthy();
  });

  test("confirms a deleted chapter", async () => {
    render(SeriesDetail);
    await fireEvent.click(await screen.findByTitle("Delete download"));

    await waitFor(() => expect(store.toasts.map(({ kind, title, body }) => ({ kind, title, body }))).toEqual([
      { kind: "info", title: "Downloads deleted", body: "Arrival" },
    ]));
    expect(gqlMock).toHaveBeenCalledWith("DELETE_DOWNLOADED_CHAPTERS", { ids: [1] });
    expect(screen.queryByTitle("Delete download")).toBeNull();
  });

  test("updates the Library card's download count after deleting a chapter", async () => {
    chapterList = [{ ...chapter(1, "Arrival"), isDownloaded: true }, { ...chapter(2, "Departure"), isDownloaded: true }];
    const previousSnapshot = store.libraryMangaSnapshot;
    store.libraryMangaSnapshot = [{ ...MANGA, downloadCount: 2 }];
    try {
      render(SeriesDetail);
      const arrival = (await screen.findByText("Arrival", { selector: ".ch-name" })).closest(".ch-row") as HTMLElement;
      await fireEvent.click(within(arrival).getByTitle("Delete download"));

      await waitFor(() => expect(store.libraryMangaSnapshot.find((entry) => entry.id === MANGA.id)?.downloadCount).toBe(1));
    } finally {
      store.libraryMangaSnapshot = previousSnapshot;
    }
  });

  test("starts a selection from a chapter's menu and deletes the selected downloads", async () => {
    chapterList = [{ ...chapter(1, "Arrival"), isDownloaded: true }, { ...chapter(2, "Departure"), isDownloaded: true }];
    render(SeriesDetail);
    for (const name of ["Arrival", "Departure"]) {
      await fireEvent.contextMenu((await screen.findByText(name, { selector: ".ch-name" })).closest(".ch-row")!);
      await fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Select" }));
    }
    expect(screen.getByText("2 selected")).toBeTruthy();

    await fireEvent.click(screen.getByTitle("Delete selected downloads"));

    await waitFor(() => expect(store.toasts.map(({ kind, title, body }) => ({ kind, title, body }))).toEqual([
      { kind: "info", title: "Downloads deleted", body: "Offline series" },
    ]));
    expect(gqlMock).toHaveBeenCalledWith("DELETE_DOWNLOADED_CHAPTERS", { ids: [1, 2] });
    expect(screen.queryByTitle("Delete download")).toBeNull();
  });
});

describe("SeriesDetail reading progress", () => {
  beforeEach(() => {
    resetSeriesDetailCacheForTests();
    suwayomiOnline = true;
    // Suwayomi keeps the index of the last page read, so 4 is the fifth page.
    chapterList = [chapter(1, "Arrival", true), { ...chapter(2, "Departure"), lastPageRead: 4 }];
    gqlMock.mockReset().mockImplementation((query: string) => answer(query));
    readyMock.mockReset().mockImplementation(async () => suwayomiOnline);
    store.activeChapter = null;
    store.activeManga = MANGA;
  });
  afterEach(() => {
    cleanup();
    store.activeManga = null;
  });

  test("keeps a prologue numbered zero even when its source position is one", async () => {
    chapterList = [{ ...chapter(1, "Prologue"), chapterNumber: 0 }];
    render(SeriesDetail);

    const row = (await screen.findByText("Prologue", { selector: ".ch-name" })).closest<HTMLElement>(".ch-row")!;
    expect(within(row).getByText("0", { selector: ".ch-number" })).toBeTruthy();
  });

  test("counts the page a chapter stopped at from one, like the reader does", async () => {
    render(SeriesDetail);

    expect(await screen.findByRole("button", { name: "Continue reading" })).toBeTruthy();
    expect(await screen.findByText("Page 5")).toBeTruthy();
  });

  test("names the page in the ribbon when the chapter has no title of its own", async () => {
    chapterList = [chapter(1, "Arrival", true), { ...chapter(2, "Chapter 2"), lastPageRead: 11, pageCount: 34 }];
    render(SeriesDetail);

    expect(await screen.findByText("Where you stopped · page 12 of 34")).toBeTruthy();
  });

  test("shows named chapters in a number column and marks the current resume row", async () => {
    chapterList = [{ ...chapter(1, "Arrival"), lastPageRead: 4 }, chapter(2, "Chapter 2")];
    const { container } = render(SeriesDetail);

    await screen.findByText("Arrival", { selector: ".ch-name" });
    await waitFor(() => expect(container.querySelectorAll(".ch-row")).toHaveLength(2));

    const rows = Array.from(container.querySelectorAll<HTMLElement>(".ch-row"));
    const namedRow = rows.find((row) => row.querySelector(".ch-name")?.textContent?.trim() === "Arrival");
    const plainRow = rows.find((row) => row.querySelector(".ch-name")?.textContent?.trim() === "Chapter 2");

    expect(namedRow?.classList.contains("is-current")).toBe(true);
    expect(namedRow?.querySelector(".ch-number")?.textContent?.trim()).toBe("1");
    expect(namedRow?.querySelector(".ch-unread-dot")?.previousElementSibling?.classList.contains("ch-name")).toBe(true);
    expect(namedRow?.querySelector(".rp")).toBeTruthy();
    expect(plainRow?.querySelector(".ch-number")?.textContent?.trim()).toBe("2");
  });

  test("reads the chapters again when a reader window of its own closes", async () => {
    chapterList = [chapter(1, "Arrival", true), chapter(2, "Departure")];
    render(SeriesDetail);
    expect(await screen.findByRole("button", { name: "Continue reading" })).toBeTruthy();
    expect(screen.queryByText("Page 5")).toBeNull();

    // The window saved its progress to Suwayomi before closing; this page never saw the reader.
    chapterList = [chapter(1, "Arrival", true), { ...chapter(2, "Departure"), lastPageRead: 4 }];
    store.noteDetachedReaderClosed();

    expect(await screen.findByText("Page 5")).toBeTruthy();
  });
});

describe("SeriesDetail about column", () => {
  beforeEach(() => {
    resetSeriesDetailCacheForTests();
    suwayomiOnline = true;
    chapterList = [chapter(1, "Arrival"), chapter(2, "Departure")];
    gqlMock.mockReset().mockImplementation((query: string) => {
      if (query === "GET_TRACKERS") return Promise.resolve({ trackers: { nodes: [
        { id: 1, name: "AniList", isLoggedIn: true, statuses: [{ value: 1, name: "Reading" }] },
        { id: 2, name: "MyAnimeList", isLoggedIn: true, statuses: [{ value: 1, name: "Reading" }] },
        { id: 3, name: "Kitsu", isLoggedIn: false, statuses: [] },
      ] } });
      if (query === "GET_MANGA_TRACK_RECORDS") return Promise.resolve({ manga: { trackRecords: { nodes: [
        { id: 9, trackerId: 1, status: 1, score: 8.5, displayScore: "8.5" },
      ] } } });
      return answer(query);
    });
    readyMock.mockReset().mockImplementation(async () => suwayomiOnline);
    store.activeChapter = null;
    store.activeManga = MANGA;
  });

  afterEach(() => {
    cleanup();
    store.activeManga = null;
  });

  test("lists the trackers you are signed in to, with this work's status and score", async () => {
    render(SeriesDetail);

    const about = await screen.findByRole("region", { name: "About" });
    expect(await within(about).findByText("AniList")).toBeTruthy();
    expect(within(about).getByText("Reading")).toBeTruthy();
    expect(within(about).getByText("Score 8.5")).toBeTruthy();
    // Signed in but not linked to this work yet: one click away from the tracking panel.
    expect(within(within(about).getByText("MyAnimeList").parentElement!).getByRole("button", { name: "Link" })).toBeTruthy();
    expect(within(about).queryByText("Kitsu")).toBeNull();
  });
});

describe("SeriesDetail chapter header", () => {
  beforeEach(() => {
    resetSeriesDetailCacheForTests();
    suwayomiOnline = true;
    chapterList = [chapter(1, "Arrival"), chapter(2, "Departure")];
    gqlMock.mockReset().mockImplementation((query: string) => answer(query));
    readyMock.mockReset().mockImplementation(async () => suwayomiOnline);
    store.activeChapter = null;
    store.activeManga = MANGA;
  });
  afterEach(() => {
    cleanup();
    store.activeManga = null;
  });

  test("hides the legacy header, view switcher, and pagination on a single page", async () => {
    const { container } = render(SeriesDetail);
    await screen.findByText("Arrival", { selector: ".ch-name" });

    expect(container.querySelector(".chapter-table-header")).toBeNull();
    expect(container.querySelector(".view-segmented")).toBeNull();
    expect(container.querySelector(".v3-pagination")).toBeNull();
  });

  test("marks every unread chapter read from the chapter header", async () => {
    const { container } = render(SeriesDetail);
    await screen.findByText("Arrival", { selector: ".ch-name" });
    const markAll = await screen.findByRole("button", { name: "Mark all read" });

    await fireEvent.click(markAll);

    await waitFor(() => expect(gqlMock).toHaveBeenCalledWith("MARK_CHAPTERS_READ", { ids: [1, 2], isRead: true }));
    await waitFor(() => expect(container.querySelectorAll(".ch-row.read")).toHaveLength(2));
    expect(await screen.findByRole("button", { name: "Mark all unread" })).toBeTruthy();
  });

  test("keeps library, tracking, download and More actions in the inline action row", async () => {
    const { container } = render(SeriesDetail);
    await screen.findByText("Arrival", { selector: ".ch-name" });
    const row = container.querySelector<HTMLElement>(".focus-work .focus-action-row");

    expect(within(row!).getByRole("button", { name: /In library/i })).toBeTruthy();
    expect(within(row!).getByRole("button", { name: "Tracking" })).toBeTruthy();
    expect(within(row!).getByRole("button", { name: "Download" })).toBeTruthy();
    expect(within(row!).getByRole("button", { name: "More" })).toBeTruthy();
    expect(container.querySelector(".focus-action-row .view-segmented")).toBeNull();
  });

  test("adding a comic answers on the link itself, and Ctrl Z takes it back", async () => {
    const browsed = { ...MANGA, inLibrary: false };
    store.activeManga = browsed;
    store.setLibraryMangaSnapshot([]);
    gqlMock.mockImplementation((query: string) => (query === "GET_MANGA" ? Promise.resolve({ manga: browsed }) : answer(query)));
    render(SeriesDetail);

    await fireEvent.click(await screen.findByRole("button", { name: "Add to library" }));
    expect(await screen.findByRole("button", { name: "In library" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(gqlMock).toHaveBeenCalledWith("UPDATE_MANGA", { id: 7, inLibrary: true });
    expect(store.libraryMangaSnapshot.map((entry) => entry.id)).toEqual([7]);

    await fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(await screen.findByRole("button", { name: "Add to library" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(gqlMock).toHaveBeenLastCalledWith("UPDATE_MANGA", { id: 7, inLibrary: false });
    expect(store.libraryMangaSnapshot).toEqual([]);
  });

  test("shows that another device removed the work while its page is open", async () => {
    const profile = store.runtimeResolvedLocalProfileId;
    store.runtimeResolvedLocalProfileId = "main";
    store.setLibraryMangaSnapshot([MANGA]);
    render(SeriesDetail);
    await screen.findByText("Arrival", { selector: ".ch-name" });
    expect(screen.getByRole("button", { name: "In library" })).toBeTruthy();
    gqlMock.mockImplementation((query: string) => query === "GET_MANGA"
      ? Promise.resolve({ manga: { ...MANGA, inLibrary: false } })
      : answer(query));
    window.dispatchEvent(new CustomEvent("epigraph-comic-library-reconciled", { detail: { localProfileId: "main", landedWorks: [7] } }));
    expect(await screen.findByRole("button", { name: "Add to library" })).toBeTruthy();
    expect(store.libraryMangaSnapshot).toEqual([]);
    store.runtimeResolvedLocalProfileId = profile;
  });

  test("a work opened before its chapters arrived shows them once they land", async () => {
    const profile = store.runtimeResolvedLocalProfileId;
    store.runtimeResolvedLocalProfileId = "main";
    setLibraryWorksArriving(true);
    const arrived = chapterList;
    chapterList = [];
    try {
      const { container } = render(SeriesDetail);
      await waitFor(() => expect(fetchSourceChaptersMock).toHaveBeenCalled());
      expect(container.querySelector(".row-skeleton")).toBeTruthy();
      expect(screen.queryByText(/No chapters match/i)).toBeNull();

      chapterList = arrived;
      window.dispatchEvent(new CustomEvent("epigraph-comic-library-reconciled", { detail: { localProfileId: "main", libraryReloaded: true } }));
      expect(await screen.findByText("Arrival", { selector: ".ch-name" })).toBeTruthy();
      expect(container.querySelector(".row-skeleton")).toBeNull();
    } finally {
      setLibraryWorksArriving(false);
      store.runtimeResolvedLocalProfileId = profile;
    }
  });

  test("a work opened while its library arrives asks for its chapters first", async () => {
    const profile = store.runtimeResolvedLocalProfileId;
    store.runtimeResolvedLocalProfileId = "main";
    setLibraryWorksArriving(true);
    const arrived = chapterList;
    chapterList = [];
    gqlMock.mockImplementation((query: string) => query === "GET_MANGA_ADDRESS"
      ? Promise.resolve({ manga: { sourceId: "1", url: "/series" } })
      : answer(query));
    let landed = (_: boolean) => {};
    vi.mocked(invoke).mockImplementation(async (command) => command === "syncd_bring_work_first"
      ? new Promise<boolean>((resolve) => { landed = resolve; })
      : null);
    try {
      render(SeriesDetail);
      await waitFor(() => expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "syncd_bring_work_first"))
        .toEqual([["syncd_bring_work_first", expect.objectContaining({ localProfileId: "main", sourceId: "1", url: "/series" })]]));
      chapterList = arrived;
      landed(true);
      expect(await screen.findByText("Arrival", { selector: ".ch-name" })).toBeTruthy();
    } finally {
      setLibraryWorksArriving(false);
      store.runtimeResolvedLocalProfileId = profile;
      vi.mocked(invoke).mockImplementation(async () => null);
    }
  });

  test("a comic that could not be added stays out of the library", async () => {
    const browsed = { ...MANGA, inLibrary: false };
    store.activeManga = browsed;
    gqlMock.mockImplementation((query: string) => {
      if (query === "UPDATE_MANGA") return Promise.reject(new Error("offline"));
      return query === "GET_MANGA" ? Promise.resolve({ manga: browsed }) : answer(query);
    });
    render(SeriesDetail);

    await fireEvent.click(await screen.findByRole("button", { name: "Add to library" }));
    await waitFor(() => expect(store.toasts.some((toast) => toast.title === "Could not add title")).toBe(true));
    expect(screen.getByRole("button", { name: "Add to library" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  test("Share confirms with Copied before the menu closes", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const linked = { ...MANGA, realUrl: "https://example.test/series" } as unknown as Manga;
    gqlMock.mockImplementation((query: string) => (query === "GET_MANGA" ? Promise.resolve({ manga: linked }) : answer(query)));
    try {
      const { container } = render(SeriesDetail);
      await screen.findByText("Arrival", { selector: ".ch-name" });
      await fireEvent.click(screen.getByRole("button", { name: "More" }));
      await fireEvent.click(await screen.findByRole("button", { name: "Share" }));

      expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith("https://example.test/series");
      await waitFor(() => expect(container.querySelector(".focus-more-menu")).toBeNull(), { timeout: 2000 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("shows downloaded and bookmarked indicators alongside the read check without replacing it", async () => {
    chapterList = [
      { ...chapter(1, "Arrival", true), isDownloaded: false },
      { ...chapter(2, "Departure", true), isDownloaded: true, isBookmarked: true },
    ];
    const { container } = render(SeriesDetail);
    await screen.findByText("Departure", { selector: ".ch-name" });

    const rows = Array.from(container.querySelectorAll(".ch-row"));
    const readOnlyRow = rows.find((r) => r.querySelector(".ch-name")?.textContent?.trim() === "Arrival");
    const readDownloadedBookmarkedRow = rows.find((r) => r.querySelector(".ch-name")?.textContent?.trim() === "Departure");

    expect(readOnlyRow?.classList.contains("read")).toBe(true);
    expect(readOnlyRow?.querySelector(".ch-status-read .ch-check-read")).toBeTruthy();
    expect(readOnlyRow?.querySelector(".ch-status-dl .ch-check-dl")).toBeNull();

    expect(readDownloadedBookmarkedRow?.querySelector(".ch-status-read .ch-check-read")).toBeTruthy();
    expect(readDownloadedBookmarkedRow?.querySelector(".ch-status-dl .ch-check-dl")).toBeTruthy();
    expect(readDownloadedBookmarkedRow?.querySelector(".ch-bookmark")).toBeTruthy();
  });

  test("combines chapter filters and restores the full list on reset", async () => {
    chapterList = [
      { ...chapter(1, "Read", true), isDownloaded: true, isBookmarked: true },
      { ...chapter(2, "Unread offline"), isDownloaded: true, isBookmarked: true },
      { ...chapter(3, "Unread online"), isDownloaded: false, isBookmarked: false },
    ];
    render(SeriesDetail);
    await screen.findByText("Unread offline", { selector: ".ch-name" });
    const trigger = screen.getByRole("button", { name: "Chapter list" });
    await fireEvent.click(trigger);
    const panel = await screen.findByRole("dialog", { name: "Chapter list" });
    for (const name of ["Unread only", "Downloaded only", "Bookmarked only"]) {
      await fireEvent.click(within(panel).getByRole("switch", { name }));
    }

    expect(screen.queryByText("Read", { selector: ".ch-name" })).toBeNull();
    expect(screen.queryByText("Unread online", { selector: ".ch-name" })).toBeNull();
    expect(screen.getByText("Unread offline", { selector: ".ch-name" })).toBeTruthy();

    await fireEvent.click(within(panel).getByRole("button", { name: "Reset" }));
    expect(screen.getByText("Read", { selector: ".ch-name" })).toBeTruthy();
    expect(screen.getByText("Unread online", { selector: ".ch-name" })).toBeTruthy();
    await fireEvent.keyDown(panel, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Chapter list" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("SeriesDetail tracking with an empty record response", () => {
  beforeEach(() => {
    resetSeriesDetailCacheForTests();
    suwayomiOnline = true;
    chapterList = [chapter(1, "Arrival")];
    gqlMock.mockReset().mockImplementation((query: string) => answer(query));
    readyMock.mockReset().mockImplementation(async () => suwayomiOnline);
    store.activeChapter = null;
    store.activeManga = MANGA;
    store.toasts = [];
  });
  afterEach(() => {
    cleanup();
    store.activeManga = null;
    store.toasts = [];
  });

  test("opens without a tracking error toast when trackRecords are missing", async () => {
    render(SeriesDetail);
    await fireEvent.click(await screen.findByRole("button", { name: "Tracking" }));

    expect(await screen.findByRole("dialog", { name: "Tracking" })).toBeTruthy();
    expect(store.toasts).toEqual([]);
  });
});

describe("SeriesDetail linking the same series", () => {
  const OTHER = { id: 8, title: "Same series elsewhere", thumbnailUrl: "", inLibrary: true } as unknown as Manga;
  const UNRELATED = { id: 9, title: "Unrelated", thumbnailUrl: "", inLibrary: true } as unknown as Manga;
  let libraryOnline = true;

  beforeEach(() => {
    resetSeriesDetailCacheForTests();
    suwayomiOnline = true;
    libraryOnline = true;
    chapterList = [chapter(1, "Arrival")];
    gqlMock.mockReset().mockImplementation((query: string) => {
      if (query !== "GET_ALL_MANGA") return answer(query);
      if (!libraryOnline) return Promise.reject(new Error("Failed to fetch"));
      return Promise.resolve({ mangas: { nodes: [MANGA, OTHER, UNRELATED] } });
    });
    readyMock.mockReset().mockImplementation(async () => suwayomiOnline);
    store.activeChapter = null;
    store.activeManga = MANGA;
    store.settings = { ...store.settings, mangaLinks: {} };
  });
  afterEach(() => {
    cleanup();
    store.activeManga = null;
    store.settings = { ...store.settings, mangaLinks: {} };
  });

  test("opens the same-series picker from More with the current title in search", async () => {
    render(SeriesDetail);
    await fireEvent.click(await screen.findByRole("button", { name: /more/i }));
    await fireEvent.click(screen.getByRole("button", { name: /link as same series/i }));

    const dialog = await screen.findByRole("dialog", { name: /link as same series/i });
    expect((within(dialog).getByPlaceholderText("Search your library…") as HTMLInputElement).value).toBe("Offline series");
  });

  test("keeps alternate editions visible while the current title is prefilled", async () => {
    const exactTitleEdition = { id: 10, title: "Offline series", thumbnailUrl: "", inLibrary: true } as unknown as Manga;
    gqlMock.mockImplementation((query: string) => {
      if (query !== "GET_ALL_MANGA") return answer(query);
      return Promise.resolve({ mangas: { nodes: [MANGA, exactTitleEdition, OTHER] } });
    });

    render(SeriesDetail);
    await fireEvent.click(await screen.findByRole("button", { name: /more/i }));
    await fireEvent.click(screen.getByRole("button", { name: /link as same series/i }));

    const dialog = await screen.findByRole("dialog", { name: /link as same series/i });
    expect(await within(dialog).findByRole("button", { name: /Offline series/ })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "Other works in your library" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /Same series elsewhere/ })).toBeTruthy();
    await fireEvent.input(within(dialog).getByRole("searchbox"), { target: { value: "Offline" } });
    expect(within(dialog).queryByText("Other works in your library")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /Same series elsewhere/ })).toBeNull();
  });

  test("links and unlinks another entry both ways", async () => {
    render(SeriesDetail);
    await fireEvent.click(await screen.findByRole("button", { name: /more/i }));
    await fireEvent.click(screen.getByRole("button", { name: /link as same series/i }));

    const dialog = await screen.findByRole("dialog", { name: /Link as same series/i });
    const other = await within(dialog).findByRole("button", { name: /Same series elsewhere/ });
    expect(within(dialog).queryByRole("button", { name: /Offline series/ })).toBeNull();
    expect(other.getAttribute("aria-pressed")).toBe("false");

    await fireEvent.click(other);
    expect(store.settings.mangaLinks).toEqual({ 7: [8], 8: [7] });
    expect(other.getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("region", { name: "About" })).getByText("Same series elsewhere")).toBeTruthy();

    await fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Link as same series/i })).toBeNull());
    await fireEvent.click(screen.getByRole("button", { name: /more/i }));
    expect(screen.getByRole("button", { name: /link as same series \(1\)/i })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: /link as same series \(1\)/i }));

    const linkedDialog = await screen.findByRole("dialog", { name: /Link as same series/i });
    await fireEvent.click(within(linkedDialog).getByRole("button", { name: /Same series elsewhere/ }));
    expect(store.settings.mangaLinks).toEqual({});
  });

  test("leads with the copy that has the same title and keeps it in place once linked", async () => {
    const copy = { id: 11, title: "offline series", thumbnailUrl: "", inLibrary: true, source: { displayName: "Comick" } } as unknown as Manga;
    const browsed = { id: 12, title: "Offline series", thumbnailUrl: "", inLibrary: false } as unknown as Manga;
    gqlMock.mockImplementation((query: string) => {
      if (query === "GET_LIBRARY_CHAPTER_COUNTS") return Promise.resolve({ mangas: { nodes: [{ id: 11, chapters: { totalCount: 146 } }] } });
      if (query !== "GET_ALL_MANGA") return answer(query);
      return Promise.resolve({ mangas: { nodes: [MANGA, OTHER, UNRELATED, copy, browsed] } });
    });
    render(SeriesDetail);
    await fireEvent.click(await screen.findByRole("button", { name: /more/i }));
    await fireEvent.click(screen.getByRole("button", { name: /link as same series/i }));

    const dialog = await screen.findByRole("dialog", { name: /Link as same series/i });
    const rows = () => within(dialog).getAllByRole("button").filter((row) => row.hasAttribute("aria-pressed"));
    await within(dialog).findByText(/Comick · 146 chapters/);
    // Works that were only browsed are not offered.
    expect(rows()).toHaveLength(3);
    expect(rows()[0].textContent).toContain("Same title");
    expect(within(dialog).getByText("Nothing linked yet")).toBeTruthy();

    await fireEvent.click(rows()[1]);
    expect(within(dialog).getByText("1 linked")).toBeTruthy();
    expect(rows()[0].textContent).toContain("Same title");
    expect(rows()[1].getAttribute("aria-pressed")).toBe("true");
  });

  test("a library that could not be loaded offers a retry instead of an empty result", async () => {
    libraryOnline = false;
    render(SeriesDetail);
    await fireEvent.click(await screen.findByRole("button", { name: /more/i }));
    await fireEvent.click(screen.getByRole("button", { name: /link as same series/i }));

    const dialog = await screen.findByRole("dialog", { name: /Link as same series/i });
    await within(dialog).findByText("Could not reach Suwayomi");
    expect(within(dialog).queryByText(/No matching series/i)).toBeNull();

    libraryOnline = true;
    await fireEvent.click(within(dialog).getByRole("button", { name: /Retry/ }));
    expect(await within(dialog).findByRole("button", { name: /Same series elsewhere/ })).toBeTruthy();
  });

  test("bookmarks and unbookmarks a chapter from its context menu and clears any local page marker", async () => {
    store.bookmarks = [{
      mangaId: 7,
      mangaTitle: "Offline series",
      thumbnailUrl: "",
      chapterId: 1,
      chapterName: "Arrival",
      pageNumber: 4,
      auto: false,
      savedAt: Date.now(),
    }];
    render(SeriesDetail);
    const row = await screen.findByText("Arrival");
    await fireEvent.contextMenu(row, { clientX: 120, clientY: 120 });

    const menu = await screen.findByRole("menu");
    await fireEvent.click(within(menu).getByRole("menuitem", { name: "Remove bookmark" }));
    await waitFor(() => expect(gqlMock).toHaveBeenCalledWith("UPDATE_CHAPTERS_PROGRESS", { ids: [1], isBookmarked: false }));
    expect(store.bookmarks.some((b) => b.chapterId === 1)).toBe(false);

    await fireEvent.contextMenu(row, { clientX: 120, clientY: 120 });
    const menu2 = await screen.findByRole("menu");
    await fireEvent.click(within(menu2).getByRole("menuitem", { name: "Bookmark chapter" }));
    await waitFor(() => expect(gqlMock).toHaveBeenCalledWith("UPDATE_CHAPTERS_PROGRESS", { ids: [1], isBookmarked: true }));
  });
});
