import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import RecentActivity from "./RecentActivity.svelte";
import ActivityPopover from "./ActivityPopover.svelte";
import Sidebar from "./Sidebar.svelte";
import { store } from "../../store/state.svelte";
import { closeLibraryRecent, libraryRecent } from "../../lib/library/openRecent.svelte";
import type { BookEntry, BookProgress } from "../../lib/books/types";

function makeBook(overrides: Partial<BookEntry> = {}): BookEntry {
  return {
    id: "book-epub-1",
    subtype: "epub",
    title: "Dune",
    author: "Frank Herbert",
    description: null,
    coverPath: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    importPath: "C:/books/dune.epub",
    assetPath: "C:/books/dune.epub",
    ...overrides,
  };
}

function makeProgress(overrides: Partial<BookProgress> = {}): BookProgress {
  return {
    bookId: "book-epub-1",
    location: null,
    href: null,
    progressPercent: 0.42,
    lastReadAt: Date.now() - 60_000,
    ...overrides,
  };
}

describe("RecentActivity books integration", () => {
  const original = {
    history: store.history,
    historyClearedAt: store.historyClearedAt,
    books: store.books,
    bookProgress: store.bookProgress,
    libraryUpdateNotifications: store.libraryUpdateNotifications,
    libraryUpdateIssues: store.libraryUpdateIssues,
    systemNotifications: store.systemNotifications,
    activeBookId: store.activeBookId,
    activeBookReaderId: store.activeBookReaderId,
    activityPanelOpen: store.activityPanelOpen,
  };

  beforeEach(() => {
    if (!HTMLElement.prototype.scrollTo) {
      HTMLElement.prototype.scrollTo = () => {};
    }
    store.history = [];
    store.historyClearedAt = 0;
    store.books = [];
    store.bookProgress = [];
    store.libraryUpdateNotifications = [];
    store.libraryUpdateIssues = [];
    store.systemNotifications = [];
    store.activeBookId = null;
    store.activeBookReaderId = null;
    store.activityPanelOpen = true;
  });

  afterEach(() => {
    cleanup();
    store.history = original.history;
    store.historyClearedAt = original.historyClearedAt;
    store.books = original.books;
    store.bookProgress = original.bookProgress;
    store.libraryUpdateNotifications = original.libraryUpdateNotifications;
    store.libraryUpdateIssues = original.libraryUpdateIssues;
    store.systemNotifications = original.systemNotifications;
    store.activeBookId = original.activeBookId;
    store.activeBookReaderId = original.activeBookReaderId;
    store.activityPanelOpen = original.activityPanelOpen;
  });

  it("includes read EPUB/PDF books in All and History tabs and skips unread books", async () => {
    const readBook = makeBook({ id: "book-read", title: "Dune" });
    const readPdf = makeBook({ id: "book-pdf", title: "Read PDF", subtype: "pdf" });
    const unreadBook = makeBook({ id: "book-unread", title: "Unread Book" });
    store.books = [readBook, readPdf, unreadBook];
    store.bookProgress = [
      makeProgress({ bookId: "book-read", progressPercent: 0.35, lastReadAt: Date.now() - 30_000 }),
      makeProgress({ bookId: "book-pdf", progressPercent: 0.8 }),
    ];

    render(RecentActivity);

    expect(screen.getByText("Dune")).toBeTruthy();
    expect(screen.getByText("Read PDF")).toBeTruthy();
    expect(screen.queryByText("Unread Book")).toBeNull();

    const historyTab = screen.getByRole("tab", { name: /History/i });
    await fireEvent.click(historyTab);

    expect(screen.getByText("Dune")).toBeTruthy();
    expect(screen.getByText("Read PDF")).toBeTruthy();
    expect(screen.queryByText("Unread Book")).toBeNull();
  });

  it("hides books read before the history was cleared and preserves their progress", () => {
    store.books = [makeBook(), makeBook({ id: "book-reread", title: "Foundation" })];
    store.bookProgress = [
      makeProgress({ lastReadAt: 1_000 }),
      makeProgress({ bookId: "book-reread", lastReadAt: 3_000 }),
    ];
    store.historyClearedAt = 2_000;

    render(RecentActivity);

    expect(screen.queryByText("Dune")).toBeNull();
    expect(screen.getByText("Foundation")).toBeTruthy();
    expect(store.bookProgress).toHaveLength(2);
  });

  it("opens the book reader when clicking a recent book entry", async () => {
    store.books = [makeBook({ id: "book-click", title: "Foundation" })];
    store.bookProgress = [makeProgress({ bookId: "book-click", progressPercent: 0.5 })];

    render(RecentActivity);

    const button = screen.getByText("Foundation").closest("button");
    expect(button).toBeTruthy();
    await fireEvent.click(button!);

    expect(store.activeBookId).toBe("book-click");
    expect(store.activeBookReaderId).toBe("book-click");
    expect(store.activityPanelOpen).toBe(false);
  });

  it("shows only the source beneath an update title", () => {
    store.libraryUpdateNotifications = [{
      id: "update-source-only",
      kind: "comics",
      mangaId: 101,
      mangaTitle: "The Lantern Keeper",
      thumbnailUrl: "",
      sourceName: "Northstar Press",
      chapterDelta: 2,
      previousChapterCount: 90,
      nextChapterCount: 92,
      createdAt: Date.now(),
      chapterTitles: ["Chapter 92 · The Quiet Shore"],
    } as any];

    render(ActivityPopover);

    expect(screen.getByText("Northstar Press")).toBeTruthy();
    expect(screen.queryByText("Chapter 92 · The Quiet Shore")).toBeNull();
  });

  it("uses a distinct empty state for the selected Activity tab", async () => {
    render(ActivityPopover);

    await fireEvent.click(screen.getByRole("tab", { name: "Updates" }));
    expect(screen.getByText("No new chapters.")).toBeTruthy();
    expect(screen.getByText("Library checks run every 12 hours.")).toBeTruthy();

    await fireEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getByText("No reading history yet.")).toBeTruthy();
  });

  it("offers recovery actions and the approved clear confirmation copy", async () => {
    store.libraryUpdateIssues = [{
      id: "issue-cloudflare",
      runId: "run-cloudflare",
      profileId: "default",
      contentKind: "manga",
      title: "The Lantern Keeper",
      itemId: "101",
      sourceId: "northstar",
      retrySourceId: "northstar",
      sourceName: "Northstar Press",
      extensionName: "Northstar Press",
      message: "The source returned a Cloudflare challenge.",
      errorType: "source-challenge",
      recoveryHint: "flaresolverr",
      actionUrl: "https://northstar.example/work/101",
      createdAt: Date.now(),
    } as any];
    store.systemNotifications = [{
      id: "system-ready",
      profileId: "default",
      kind: "info",
      title: "Server ready",
      body: "Sources are ready.",
      createdAt: Date.now(),
    } as any];

    render(ActivityPopover);

    expect(screen.getByRole("button", { name: "Start FlareSolverr" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open source" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("button", { name: "Confirm clear" })).toBeTruthy();
  });
});

describe("Activity popover motion", () => {
  it("morphs its height across tabs and removes the motion for reduced-motion users", async () => {
    const { readFile } = await import("node:fs/promises");
    const source = await readFile("src/components/layout/ActivityPopover.svelte", "utf8");

    expect(source).toMatch(/transition:\s*height\s+220ms\s+var\(--ep-ease-out\)/);
    expect(source).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?transition-duration:\s*0ms/);
  });
});

describe("Activity source recovery", () => {
  it("removes the failed source issue and inserts the refreshed work after retry", async () => {
    const issueId = "issue-retry-source";
    const sourceIssue = {
      id: issueId,
      runId: "run-retry-source",
      profileId: "default",
      contentKind: "manga",
      title: "The Lantern Keeper",
      itemId: "101",
      sourceId: "northstar",
      retrySourceId: "northstar",
      sourceName: "Northstar Press",
      extensionName: "Northstar Press",
      message: "The source could not be reached.",
      errorType: "source-error",
      createdAt: Date.now(),
    };
    store.libraryUpdateIssues = [sourceIssue as any];
    const onRetrySource = async (sourceId: string, issueIds: string[], contentKind: "manga" | "novel") => {
      expect(sourceId).toBe("northstar");
      expect(issueIds).toEqual([issueId]);
      expect(contentKind).toBe("manga");
      store.libraryUpdateNotifications = [{
        id: "update-after-retry",
        kind: "comics",
        mangaId: 101,
        mangaTitle: "The Lantern Keeper",
        thumbnailUrl: "",
        sourceName: "Northstar Press",
        chapterDelta: 2,
        previousChapterCount: 90,
        nextChapterCount: 92,
        createdAt: Date.now(),
        chapterTitles: ["Chapter 92"],
      } as any];
      return true;
    };

    render(ActivityPopover, { props: { onRetrySource } });
    await fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Back online")).toBeTruthy();
    expect(screen.getByText("The Lantern Keeper")).toBeTruthy();
    expect(store.libraryUpdateIssues).toHaveLength(0);
  });
});

describe("Sidebar library navigation", () => {
  const original = {
    navPage: store.navPage,
    libraryFilter: store.libraryFilter,
    librarySection: store.librarySection,
    categories: store.categories,
    libraryUpdateNotifications: store.libraryUpdateNotifications,
    libraryTabSort: store.settings.libraryTabSort,
  };

  beforeEach(() => {
    store.navPage = "library";
    store.libraryFilter = "library";
    store.librarySection = "comics";
    store.settings.libraryTabSort = {
      ...store.settings.libraryTabSort,
      library: { mode: "alphabetical", dir: "asc" },
    };
    store.categories = [
      { id: 11, name: "Reading", order: 1, default: false, includeInUpdate: "ALL", includeInDownload: "ALL", mangas: { nodes: [] } },
      { id: 12, name: "Completed", order: 2, default: false, includeInUpdate: "ALL", includeInDownload: "ALL", mangas: { nodes: [] } },
      { id: 13, name: "Plan to read", order: 3, default: false, includeInUpdate: "ALL", includeInDownload: "ALL", mangas: { nodes: [] } },
    ];
    store.libraryUpdateNotifications = [];
  });

  afterEach(() => {
    cleanup();
    store.navPage = original.navPage;
    store.libraryFilter = original.libraryFilter;
    store.librarySection = original.librarySection;
    store.categories = original.categories;
    store.libraryUpdateNotifications = original.libraryUpdateNotifications;
    store.settings.libraryTabSort = original.libraryTabSort;
    closeLibraryRecent();
  });

  it("shows and selects the number of unread update notifications on Updates", async () => {
    const profileId = store.runtimeResolvedLocalProfileId;
    store.libraryUpdateNotifications = [
      { id: "comic-update-1", kind: "comics", profileId },
      { id: "comic-update-2", kind: "comics", profileId },
      { id: "novel-update", kind: "novels", profileId },
    ] as any;

    render(Sidebar);

    const updates = screen.getByRole("button", { name: "Updates 2" });
    expect(updates.classList.contains("is-active")).toBe(false);
    await fireEvent.click(updates);
    expect(updates.classList.contains("is-active")).toBe(true);
    expect(libraryRecent.id).toBe("updates");
    expect(store.navPage).toBe("library");
    expect(store.libraryFilter).toBe("library");

    await fireEvent.click(updates);
    expect(libraryRecent.id).toBeNull();
    expect(updates.classList.contains("is-active")).toBe(false);
  });

  it("counts works with new chapters once however many checks found them", () => {
    const profileId = store.runtimeResolvedLocalProfileId;
    store.libraryUpdateNotifications = [
      { id: "comic-update-1", kind: "comics", mangaId: 7, profileId },
      { id: "comic-update-2", kind: "comics", mangaId: 7, profileId },
      { id: "comic-update-3", kind: "comics", mangaId: 8, profileId },
    ] as any;

    render(Sidebar);

    expect(screen.getByRole("button", { name: "Updates 2" })).toBeTruthy();
  });

  it("closes the open recent when a shelf is picked", async () => {
    render(Sidebar);

    await fireEvent.click(screen.getByRole("button", { name: "History" }));
    expect(libraryRecent.id).toBe("history");
    await fireEvent.click(screen.getByRole("button", { name: "Reading" }));
    expect(libraryRecent.id).toBeNull();
    expect(store.libraryFilter).toBe("11");
  });

  it("activates the selected shelf and updates the library filter", async () => {
    render(Sidebar);

    const reading = screen.getByRole("button", { name: "Reading" });
    await fireEvent.click(reading);

    expect(store.libraryFilter).toBe("11");
    expect(reading.classList.contains("is-active")).toBe(true);
    expect(screen.getByRole("button", { name: "Completed" }).classList.contains("is-active")).toBe(false);
  });
});
