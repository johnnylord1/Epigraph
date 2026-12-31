import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { Category, Manga } from "../../lib/types";
import type { ComicsSectionVM } from "../../lib/library/contracts";
import {
  cacheLibraryCoverFromServer,
  cacheSyncedComicCover,
  clearSessionLibraryCoverUrl,
  findUncachedLibraryCovers,
  getCachedLibraryCoverUrl,
  getLibraryCoverProblem,
  isLibraryCoverMissing,
  getSessionLibraryCoverUrl,
  libraryCoverCacheKey,
  setSessionLibraryCoverUrl,
} from "../../lib/library/coverCache";
import { store } from "../../store/state.svelte";
import { getSyncedComicCoverHints } from "../../lib/library/comicCoverHints";
import { renderShareImage } from "../../lib/library/shareImage";
import ComicsLibraryBody from "./ComicsLibraryBody.svelte";

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  invoke: vi.fn(),
}));

vi.mock("../../lib/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/client")>(),
  gql: vi.fn(async () => null),
}));

vi.mock("../../lib/library/shareImage", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/library/shareImage")>(),
  loadShareCovers: vi.fn(async () => []),
  renderShareImage: vi.fn(),
}));

vi.mock("../../lib/library/coverCache", () => ({
  cacheLibraryCoverFromServer: vi.fn(async () => null),
  cacheSyncedComicCover: vi.fn(async () => "app-cover://synced-cover.jpg"),
  clearSessionLibraryCoverUrl: vi.fn(),
  findUncachedLibraryCovers: vi.fn(async (): Promise<Manga[]> => []),
  getCachedLibraryCoverUrl: vi.fn(async () => null),
  getLibraryCoverProblem: vi.fn(() => null),
  isLibraryCoverMissing: vi.fn(() => false),
  getSessionLibraryCoverUrl: vi.fn(() => null),
  promoteLibraryCover: vi.fn(),
  libraryCoverCacheKey: vi.fn((_scope, manga: Manga) => `test-cover:${manga.id}`),
  setSessionLibraryCoverUrl: vi.fn(),
}));

vi.mock("../../lib/library/comicCoverHints", () => ({
  comicCoverHintIdentity: (manga: Manga) => manga.sourceId || manga.source?.id
    ? `${manga.sourceId || manga.source?.id}:${manga.url ?? ""}`
    : null,
  getSyncedComicCoverHints: vi.fn(async () => new Map()),
}));

const originalImageDecode = HTMLImageElement.prototype.decode;

function manga(overrides: Partial<Manga> & Pick<Manga, "id" | "title">): Manga {
  return {
    thumbnailUrl: "",
    inLibrary: true,
    source: {
      id: "source-1",
      name: "source-one",
      displayName: "Source One",
      lang: "en",
    },
    ...overrides,
  };
}

describe("ComicsLibraryBody", () => {
  afterEach(() => {
    cleanup();
    if (originalImageDecode) {
      HTMLImageElement.prototype.decode = originalImageDecode;
    } else {
      delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode;
    }
  });

  beforeEach(() => {
    if (typeof HTMLImageElement.prototype.decode !== "function") {
      Object.defineProperty(HTMLImageElement.prototype, "decode", {
        configurable: true,
        writable: true,
        value: vi.fn(async () => undefined),
      });
    }

    store.navPage = "home";
    store.librarySection = "books";
    store.activeManga = null;
    store.activeBookId = null;
    store.activeBookReaderId = null;
    store.activeNovelDetail = null;
    store.activeNovelReader = null;
    store.activeChapter = null;
    store.activeChapterList = [];
    store.libraryScrollTop = 0;
    store.libraryVisibleCount = 0;
    store.libraryReturnToMangaId = null;
    store.runtimeServerUrl = null;
    store.runtimeResolvedLocalProfileId = null;
    vi.mocked(cacheLibraryCoverFromServer).mockReset();
    vi.mocked(cacheLibraryCoverFromServer).mockResolvedValue(null);
    vi.mocked(cacheSyncedComicCover).mockReset();
    vi.mocked(cacheSyncedComicCover).mockResolvedValue("app-cover://synced-cover.jpg");
    vi.mocked(clearSessionLibraryCoverUrl).mockReset();
    vi.mocked(getCachedLibraryCoverUrl).mockReset();
    vi.mocked(getCachedLibraryCoverUrl).mockResolvedValue(null);
    vi.mocked(getLibraryCoverProblem).mockReset();
    vi.mocked(getLibraryCoverProblem).mockReturnValue(null);
    vi.mocked(isLibraryCoverMissing).mockReset();
    vi.mocked(isLibraryCoverMissing).mockImplementation((scope, work) =>
      ["refused", "slow"].includes(getLibraryCoverProblem(scope, work) ?? ""));
    vi.mocked(getSessionLibraryCoverUrl).mockReset();
    vi.mocked(getSessionLibraryCoverUrl).mockReturnValue(null);
    vi.mocked(libraryCoverCacheKey).mockReset();
    vi.mocked(libraryCoverCacheKey).mockImplementation((_scope, manga: Manga) => `test-cover:${manga.id}`);
    vi.mocked(setSessionLibraryCoverUrl).mockReset();
    vi.mocked(getSyncedComicCoverHints).mockReset();
    vi.mocked(getSyncedComicCoverHints).mockResolvedValue(new Map());
  });

  test("shows a profile cover hint for a visible comic whose server has no thumbnail URL", async () => {
    store.runtimeResolvedLocalProfileId = "main";
    const targetManga = manga({
      id: 88,
      title: "Synced cover",
      sourceId: "2499283573021220255",
      url: "/manga/series/synced-cover",
    });
    vi.mocked(getSyncedComicCoverHints).mockResolvedValue(new Map([
      ["2499283573021220255:/manga/series/synced-cover", "https://covers.example.com/synced-cover.jpg"],
    ]));
    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "", searchPlaceholder: "Search", sortMode: "az", sortDir: "asc",
        sortOptions: [], filterValue: "ALL", filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    const { container } = render(ComicsLibraryBody, {
      props: {
        vm,
        mangas: [targetManga],
        categories: [],
        categoryMangaMap: new Map(),
        renderLimit: 48,
        viewKey: "library",
      },
    });

    await waitFor(() => expect(container.querySelector("img.cover")?.getAttribute("src"))
      .toBe("app-cover://synced-cover.jpg"));
    expect(getSyncedComicCoverHints).toHaveBeenCalledWith("main", [targetManga], null);
    expect(cacheSyncedComicCover).toHaveBeenCalledWith(expect.objectContaining({ profileId: "main" }), targetManga,
      "2499283573021220255:/manga/series/synced-cover", "https://covers.example.com/synced-cover.jpg");
    expect(cacheLibraryCoverFromServer).not.toHaveBeenCalled();
  });

  test("uses the shared centered state design when the comics view is empty", () => {
    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "No manga saved to library. Browse sources to add some.",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    const { container } = render(ComicsLibraryBody, {
      props: {
        vm,
        mangas: [],
        categories: [],
        categoryMangaMap: new Map(),
        renderLimit: 48,
        viewKey: "library",
      },
    });

    expect(screen.getByRole("status", { name: "Library" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "No comics here yet" })).toBeTruthy();
    expect(screen.getByText(vm.emptyMessage)).toBeTruthy();
    expect(container.querySelector(".library-state .n-state--page")).toBeTruthy();
  });

  test("keeps selection and context menu ownership outside the shared grid", async () => {
    const targetManga = manga({
      id: 1,
      title: "Sample Manga",
      downloadCount: 2,
      unreadCount: 4,
    });
    const category: Category = {
      id: 10,
      name: "Finished",
      order: 1,
      default: false,
      includeInUpdate: "GLOBAL",
      includeInDownload: "GLOBAL",
      mangas: { nodes: [targetManga] },
    };

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [{
        id: "comic:1",
        title: "Sample Manga",
        subtitle: undefined,
        coverSrc: null,
        coverFit: "cover",
        badges: [{ kind: "unread", label: "4" }],
        metaChips: [],
        progress: null,
        selectable: true,
        selected: false,
        disabled: false,
      }],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    render(ComicsLibraryBody, {
      props: {
        vm,
        mangas: [targetManga],
        categories: [category],
        categoryMangaMap: new Map([[10, [targetManga]]]),
        renderLimit: 48,
        viewKey: "library",
        onRemoveFromLibrary: vi.fn(),
        onAddToLibrary: vi.fn(),
        onDeleteAllDownloads: vi.fn(),
        onToggleCategory: vi.fn(),
        onCreateAndAssign: vi.fn(),
        onCreateCategory: vi.fn(),
      },
    });

    const card = screen.getByRole("button", { name: /Sample Manga/i });
    await fireEvent.click(card, { ctrlKey: true });
    expect(await screen.findByText(/1 selected/i)).toBeTruthy();
    await fireEvent.click(screen.getByTitle(/Cancel \(Esc\)/i));

    await fireEvent.contextMenu(card);
    expect(await screen.findByText(/Select this work/i)).toBeTruthy();
  });

  test("renders clickable cards from manga data when the section vm omits card VMs", async () => {
    const targetManga = manga({
      id: 7,
      title: "Returned From Reader",
      downloadCount: 0,
      unreadCount: 3,
      chapterCount: 10,
      status: "ONGOING",
    });

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    render(ComicsLibraryBody, {
      props: {
        vm,
        mangas: [targetManga],
        categories: [],
        categoryMangaMap: new Map(),
        renderLimit: 48,
        viewKey: "library",
        onRemoveFromLibrary: vi.fn(),
        onAddToLibrary: vi.fn(),
        onDeleteAllDownloads: vi.fn(),
        onToggleCategory: vi.fn(),
        onCreateAndAssign: vi.fn(),
        onCreateCategory: vi.fn(),
      },
    });

    const card = screen.getByRole("button", { name: /Returned From Reader/i });
    expect(card.getAttribute("data-card-id")).toBe("comic:7");
    expect(card.textContent).toContain("3");
    expect(card.textContent).not.toContain("🌐");
    expect(card.textContent).toContain("Source One");
    expect(card.textContent).not.toContain("Ongoing");
    expect(card.textContent).not.toContain("Unknown");

    store.navPage = "library";
    await fireEvent.click(card);
    expect(store.navPage).toBe("library");
    expect(store.librarySection).toBe("comics");
    expect(store.activeManga?.id).toBe(7);
  });

  test("uses session cover memory after remounting the comics section", async () => {
    vi.mocked(getSessionLibraryCoverUrl).mockReturnValue("cover://session-cover");
    const targetManga = manga({
      id: 17,
      title: "Remembered Cover",
      thumbnailUrl: "/api/v1/manga/17/thumbnail",
      downloadCount: 0,
      unreadCount: 0,
      chapterCount: 4,
    });

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    const { container } = render(ComicsLibraryBody, {
      props: {
        vm,
        mangas: [targetManga],
        categories: [],
        categoryMangaMap: new Map(),
        renderLimit: 48,
        viewKey: "library",
      },
    });

    await waitFor(() => expect(container.querySelector("img.cover")?.getAttribute("src")).toBe("cover://session-cover"));
    expect(getCachedLibraryCoverUrl).not.toHaveBeenCalled();
  });

  test("uses the direct thumbnail URL while visible covers are not cached yet", async () => {
    store.runtimeServerUrl = "http://127.0.0.1:4567";
    vi.mocked(getSessionLibraryCoverUrl).mockReturnValue(null);
    vi.mocked(getCachedLibraryCoverUrl).mockResolvedValue(null);
    vi.mocked(cacheLibraryCoverFromServer).mockResolvedValue(null);

    const targetManga = manga({
      id: 18,
      title: "Uncached Visible Cover",
      thumbnailUrl: "/api/v1/manga/18/thumbnail",
      downloadCount: 0,
      unreadCount: 0,
      chapterCount: 4,
    });

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    const { container } = render(ComicsLibraryBody, {
      props: {
        vm,
        mangas: [targetManga],
        categories: [],
        categoryMangaMap: new Map(),
        renderLimit: 48,
        viewKey: "library",
      },
    });

    await waitFor(() => {
      const src = container.querySelector("img.cover")?.getAttribute("src") ?? "";
      expect(src).toContain("/api/v1/manga/18/thumbnail");
      expect(src).toContain("epigraph_cover_generation=");
      expect(src).toContain("epigraph_cover_recovery=0");
    });
  });

  test("keeps inline data: covers free of cache-busting params", async () => {
    store.runtimeServerUrl = "http://127.0.0.1:4567";
    vi.mocked(getSessionLibraryCoverUrl).mockReturnValue(null);
    vi.mocked(getCachedLibraryCoverUrl).mockResolvedValue(null);
    vi.mocked(cacheLibraryCoverFromServer).mockResolvedValue(null);

    const targetManga = manga({
      id: 28,
      title: "Uncached Visible Cover",
      thumbnailUrl: "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E",
      downloadCount: 0,
      unreadCount: 0,
      chapterCount: 4,
    });

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    const { container } = render(ComicsLibraryBody, {
      props: {
        vm,
        mangas: [targetManga],
        categories: [],
        categoryMangaMap: new Map(),
        renderLimit: 48,
        viewKey: "library",
      },
    });

    await waitFor(() => {
      const src = container.querySelector("img.cover")?.getAttribute("src") ?? "";
      expect(src).toMatch(/^data:image\/svg\+xml/);
      expect(src).not.toContain("epigraph_cover_recovery");
      expect(src).not.toContain("epigraph_cover_generation");
    });
  });

  test("keeps the direct thumbnail when a cached cover cannot decode", async () => {
    store.runtimeServerUrl = "http://127.0.0.1:4567";
    vi.mocked(getSessionLibraryCoverUrl).mockReturnValue(null);
    vi.mocked(getCachedLibraryCoverUrl).mockResolvedValue("cover://bad-cache");
    vi.mocked(cacheLibraryCoverFromServer).mockResolvedValue(null);
    const decodeSpy = vi
      .spyOn(HTMLImageElement.prototype, "decode")
      .mockRejectedValue(new Error("decode failed"));

    const directThumbnail = `${window.location.origin}/__vitest__/favicon.svg`;
    const targetManga = manga({
      id: 19,
      title: "Bad Cached Cover",
      thumbnailUrl: directThumbnail,
      downloadCount: 0,
      unreadCount: 0,
      chapterCount: 4,
    });

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    try {
      const { container } = render(ComicsLibraryBody, {
        props: {
          vm,
          mangas: [targetManga],
          categories: [],
          categoryMangaMap: new Map(),
          renderLimit: 48,
          viewKey: "library",
        },
      });

      await waitFor(() => expect(getCachedLibraryCoverUrl).toHaveBeenCalled());
      await waitFor(() => {
        const src = container.querySelector("img.cover")?.getAttribute("src") ?? "";
        expect(src).toContain(directThumbnail);
        expect(src).not.toBe("cover://bad-cache");
      }, { timeout: 3000 });
      expect(setSessionLibraryCoverUrl).not.toHaveBeenCalledWith(expect.anything(), targetManga, "cover://bad-cache");
    } finally {
      decodeSpy.mockRestore();
    }
  });

  test("renders comics through the virtual grid without a manual load-more gate", async () => {
    const mangas = Array.from({ length: 5 }, (_, index) => manga({
      id: index + 1,
      title: `Paged Manga ${index + 1}`,
      unreadCount: index + 1,
      chapterCount: 10,
    }));

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    render(ComicsLibraryBody, {
      props: {
        vm,
        mangas,
        categories: [],
        categoryMangaMap: new Map(),
        renderLimit: 2,
        viewKey: "library",
        onRemoveFromLibrary: vi.fn(),
        onAddToLibrary: vi.fn(),
        onDeleteAllDownloads: vi.fn(),
        onToggleCategory: vi.fn(),
        onCreateAndAssign: vi.fn(),
        onCreateCategory: vi.fn(),
      },
    });

    expect(screen.getByRole("button", { name: /Paged Manga 1/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Paged Manga 2/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Paged Manga 3/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Paged Manga 4/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Load 2 more/i })).toBeNull();

    store.navPage = "library";
    await fireEvent.click(screen.getByRole("button", { name: /Paged Manga 3/i }));
    expect(store.navPage).toBe("library");
    expect(store.librarySection).toBe("comics");
    expect(store.activeManga?.id).toBe(3);
  });

  test("keeps a broken cover on the placeholder after one recovery attempt", async () => {
    const targetManga = manga({
      id: 55,
      title: "Broken Cover Manga",
      thumbnailUrl: "/covers/broken.jpg",
      unreadCount: 0,
      chapterCount: 10,
    });
    const onCoverErrorDetected = vi.fn();

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    const props = {
      vm,
      mangas: [targetManga],
      categories: [],
      categoryMangaMap: new Map<number, Manga[]>(),
      renderLimit: 48,
      viewKey: "library",
      onCoverErrorDetected,
      coverRecoveryVersions: new Map<number, number>(),
    };

    vi.mocked(getCachedLibraryCoverUrl).mockResolvedValue("cover://broken-cover.jpg");

    const { container, rerender } = render(ComicsLibraryBody, { props });

    await waitFor(() => expect(container.querySelector("img.cover")).toBeTruthy());
    await fireEvent.error(container.querySelector("img.cover")!);

    expect(onCoverErrorDetected).toHaveBeenCalledTimes(1);
    await rerender({
      ...props,
      coverRecoveryVersions: new Map([[55, 1]]),
    });

    expect(onCoverErrorDetected).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      const src = container.querySelector("img.cover")?.getAttribute("src") ?? "";
      expect(src).toContain("/covers/broken.jpg");
      expect(src).toContain("epigraph_cover_retry=1");
      expect(src).not.toBe("cover://broken-cover.jpg");
    });

    await fireEvent.error(container.querySelector("img.cover")!);
    expect(onCoverErrorDetected).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(container.querySelector("img.cover")).toBeNull());

    await rerender({
      ...props,
      coverRecoveryVersions: new Map([[55, 2]]),
    });

    await waitFor(() => expect(container.querySelector("img.cover")).toBeNull());
  });

  test("shows a refused cover as missing at once, asks the source once, and takes the cover when it comes", async () => {
    store.runtimeServerUrl = "http://127.0.0.1:4567";
    const target = manga({
      id: 71, title: "Moved Cover", thumbnailUrl: "/covers/moved.jpg", unreadCount: 0, chapterCount: 1,
      source: { id: "9", name: "Source", lang: "en", displayName: "Source" },
    });
    const cached = `${window.location.origin}/__vitest__/favicon.svg?moved`;
    let answer: (path: string | null) => void = () => {};
    vi.mocked(cacheLibraryCoverFromServer).mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const onCoverErrorDetected = vi.fn();
    const vm: ComicsSectionVM = {
      kind: "comics", sectionTabs: [], collections: [],
      toolbar: { searchValue: "", searchPlaceholder: "Search", sortMode: "az", sortDir: "asc", sortOptions: [], filterValue: "ALL", filterOptions: [] },
      loading: false, error: null, emptyMessage: "Empty", cards: [],
      selectionEnabled: true, selectedIds: new Set(), showBulkBar: false,
    };
    const props = {
      vm, mangas: [target], categories: [], categoryMangaMap: new Map<number, Manga[]>(), renderLimit: 48, viewKey: "library",
      onCoverErrorDetected, coverRecoveryVersions: new Map<number, number>(),
    };
    const { container, rerender } = render(ComicsLibraryBody, { props });

    // While the app fetches it the frame waits, and the page itself asks the server for nothing.
    await waitFor(() => expect(cacheLibraryCoverFromServer).toHaveBeenCalledTimes(1));
    expect(container.querySelector(".cover-waiting")).toBeTruthy();
    expect(container.querySelector("img.cover")).toBeNull();

    vi.mocked(getLibraryCoverProblem).mockReturnValue("refused");
    answer(null);
    await waitFor(() => expect(container.querySelector(".cover-fallback")).toBeTruthy());
    expect(container.querySelector(".cover-waiting")).toBeNull();
    expect(onCoverErrorDetected).toHaveBeenCalledTimes(1);

    await rerender({ ...props, coverRecoveryVersions: new Map([[71, 1]]) });
    await waitFor(() => expect(cacheLibraryCoverFromServer).toHaveBeenCalledTimes(2));
    expect(container.querySelector(".cover-fallback")).toBeTruthy();
    vi.mocked(getLibraryCoverProblem).mockReturnValue(null);
    answer(cached);
    await waitFor(() => expect(container.querySelector("img.cover")?.getAttribute("src")).toBe(cached));
    expect(onCoverErrorDetected).toHaveBeenCalledTimes(1);
  });

  test("keeps a cover waiting while the server starts and asks for it natively again", async () => {
    const target = manga({ id: 72, title: "Early Cover", thumbnailUrl: "/covers/early.jpg", unreadCount: 0, chapterCount: 1 });
    const cached = `${window.location.origin}/__vitest__/favicon.svg?early`;
    vi.mocked(cacheLibraryCoverFromServer).mockResolvedValueOnce(null).mockResolvedValue(cached);
    vi.mocked(getLibraryCoverProblem).mockReturnValue("offline");
    const onCoverErrorDetected = vi.fn();
    const vm: ComicsSectionVM = {
      kind: "comics", sectionTabs: [], collections: [],
      toolbar: { searchValue: "", searchPlaceholder: "Search", sortMode: "az", sortDir: "asc", sortOptions: [], filterValue: "ALL", filterOptions: [] },
      loading: false, error: null, emptyMessage: "Empty", cards: [],
      selectionEnabled: true, selectedIds: new Set(), showBulkBar: false,
    };
    const props = {
      vm, mangas: [target], categories: [], categoryMangaMap: new Map<number, Manga[]>(), renderLimit: 48, viewKey: "library",
      onCoverErrorDetected, coverRecoveryVersions: new Map<number, number>(),
    };
    const { container, rerender } = render(ComicsLibraryBody, { props });

    await waitFor(() => expect(onCoverErrorDetected).toHaveBeenCalledWith(72, true));
    expect(container.querySelector(".cover-waiting")).toBeTruthy();

    // Something else asked again meanwhile, so the problem is already forgotten when the retry comes.
    vi.mocked(getLibraryCoverProblem).mockReturnValue(null);
    await rerender({ ...props, coverRecoveryVersions: new Map([[72, 1]]) });
    expect(container.querySelector("img.cover")).toBeNull();
    await waitFor(() => expect(container.querySelector("img.cover")?.getAttribute("src")).toBe(cached));
  });

  test("keeps showing a work's cover until its new one is here", async () => {
    const before = `${window.location.origin}/__vitest__/favicon.svg?before`;
    const after = `${window.location.origin}/__vitest__/favicon.svg?after`;
    const target = manga({ id: 73, title: "New Cover", thumbnailUrl: "/covers/new.jpg", unreadCount: 0, chapterCount: 1 });
    vi.mocked(libraryCoverCacheKey).mockImplementation((_scope, work: Manga) => `test-cover:${work.id}:${work.thumbnailUrlLastFetched ?? 0}`);
    let answer: (path: string | null) => void = () => {};
    vi.mocked(cacheLibraryCoverFromServer).mockReset()
      .mockResolvedValueOnce(before)
      .mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const vm: ComicsSectionVM = {
      kind: "comics", sectionTabs: [], collections: [],
      toolbar: { searchValue: "", searchPlaceholder: "Search", sortMode: "az", sortDir: "asc", sortOptions: [], filterValue: "ALL", filterOptions: [] },
      loading: false, error: null, emptyMessage: "Empty", cards: [],
      selectionEnabled: true, selectedIds: new Set(), showBulkBar: false,
    };
    const props = { vm, mangas: [target], categories: [], categoryMangaMap: new Map<number, Manga[]>(), renderLimit: 48, viewKey: "library" };
    const { container, rerender } = render(ComicsLibraryBody, { props });
    const shown = () => container.querySelector("img.cover")?.getAttribute("src");
    await waitFor(() => expect(shown()).toBe(before));

    await rerender({ ...props, mangas: [{ ...target, thumbnailUrlLastFetched: "1798000000" }] });
    await waitFor(() => expect(cacheLibraryCoverFromServer).toHaveBeenCalledTimes(2));
    expect(shown()).toBe(before);
    expect(container.querySelector(".cover-waiting")).toBeNull();
    answer(after);
    await waitFor(() => expect(shown()).toBe(after));
  });

  test("shows a cover missing since the last run as its icon at once and still asks for it, in case it is back", async () => {
    const target = manga({ id: 74, title: "Remembered Dead Cover", thumbnailUrl: "/covers/dead.jpg", unreadCount: 0, chapterCount: 1 });
    vi.mocked(isLibraryCoverMissing).mockReturnValue(true);
    let answer: (path: string | null) => void = () => {};
    vi.mocked(cacheLibraryCoverFromServer).mockReset().mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const vm: ComicsSectionVM = {
      kind: "comics", sectionTabs: [], collections: [],
      toolbar: { searchValue: "", searchPlaceholder: "Search", sortMode: "az", sortDir: "asc", sortOptions: [], filterValue: "ALL", filterOptions: [] },
      loading: false, error: null, emptyMessage: "Empty", cards: [],
      selectionEnabled: true, selectedIds: new Set(), showBulkBar: false,
    };
    const props = {
      vm, mangas: [target], categories: [], categoryMangaMap: new Map<number, Manga[]>(), renderLimit: 48, viewKey: "library",
    };
    const { container } = render(ComicsLibraryBody, { props });

    await waitFor(() => expect(cacheLibraryCoverFromServer).toHaveBeenCalledTimes(1));
    expect(container.querySelector(".cover-fallback")).toBeTruthy();
    expect(container.querySelector(".cover-waiting")).toBeNull();

    const healed = `${window.location.origin}/__vitest__/favicon.svg?healed`;
    vi.mocked(isLibraryCoverMissing).mockReturnValue(false);
    answer(healed);
    await waitFor(() => expect(container.querySelector("img.cover")?.getAttribute("src")).toBe(healed));
  });

  test("library update retry only fetches visible covers immediately and lets off-screen ones retry when shown", async () => {
    const work = manga({ id: 75, title: "Hidden Failed Cover", thumbnailUrl: "/covers/hidden.jpg", unreadCount: 0, chapterCount: 1 });
    vi.mocked(getLibraryCoverProblem).mockReturnValue("refused");
    const vm: ComicsSectionVM = {
      kind: "comics", sectionTabs: [], collections: [],
      toolbar: { searchValue: "", searchPlaceholder: "Search", sortMode: "az", sortDir: "asc", sortOptions: [], filterValue: "ALL", filterOptions: [] },
      loading: false, error: null, emptyMessage: "Empty", cards: [],
      selectionEnabled: true, selectedIds: new Set(), showBulkBar: false,
    };
    const props = {
      vm, active: false, mangas: [work], categories: [], categoryMangaMap: new Map<number, Manga[]>(), renderLimit: 48, viewKey: "library",
    };
    const { container, rerender } = render(ComicsLibraryBody, { props });
    expect(cacheLibraryCoverFromServer).not.toHaveBeenCalled();

    // Update ran while Library was inactive (e.g. from Home): failure is forgotten without immediate network traffic.
    vi.mocked(getLibraryCoverProblem).mockReturnValue(null);
    store.requestLibraryCoverRetry([75]);
    await Promise.resolve();
    expect(cacheLibraryCoverFromServer).not.toHaveBeenCalled();

    // Once the user opens Library, the forgotten cover is fetched fresh.
    const recovered = `${window.location.origin}/__vitest__/favicon.svg?recovered`;
    vi.mocked(cacheLibraryCoverFromServer).mockResolvedValueOnce(recovered);
    await rerender({ ...props, active: true });
    await waitFor(() => expect(container.querySelector("img.cover")?.getAttribute("src")).toBe(recovered));
  });

  test("ignores stale cached cover responses after the cover cache generation changes", async () => {
    let resolveOldCover: (value: string | null) => void = () => {};
    vi.mocked(getCachedLibraryCoverUrl).mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveOldCover = resolve;
      }),
    );
    vi.mocked(libraryCoverCacheKey).mockImplementation(
      (scope, manga: Manga) => `test-cover:${manga.id}:${scope.coverCacheGeneration ?? 0}`,
    );

    store.runtimeResolvedLocalProfileId = "main";
    store.runtimeServerUrl = "http://127.0.0.1:4567";

    const targetManga = manga({
      id: 77,
      title: "Race Cover Manga",
      thumbnailUrl: "/api/v1/manga/77/thumbnail",
      unreadCount: 0,
      chapterCount: 10,
    });

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    const baseProps = {
      vm,
      mangas: [targetManga],
      categories: [],
      categoryMangaMap: new Map<number, Manga[]>(),
      renderLimit: 48,
      viewKey: "library",
      coverCacheGeneration: 0,
    };

    const { container, rerender } = render(ComicsLibraryBody, { props: baseProps });

    await waitFor(() => expect(getCachedLibraryCoverUrl).toHaveBeenCalledTimes(1));
    await rerender({ ...baseProps, coverCacheGeneration: 1 });

    resolveOldCover("cover://old-generation");
    await Promise.resolve();

    expect(container.querySelector("img.cover")?.getAttribute("src")).not.toBe("cover://old-generation");
  });

  test("looks up the whole window's covers in one native call and sends only the missing ones to the server", async () => {
    store.runtimeServerUrl = "http://127.0.0.1:4567";
    vi.mocked(getSessionLibraryCoverUrl).mockReturnValue(null);
    vi.mocked(cacheLibraryCoverFromServer).mockReset();
    vi.mocked(cacheLibraryCoverFromServer).mockResolvedValue(null);
    vi.mocked(findUncachedLibraryCovers).mockClear();
    vi.mocked(findUncachedLibraryCovers).mockImplementation(async (_scope, asked) => [...asked]);
    const mangas = [1, 2, 3, 4, 5, 6].map((index) => manga({
      id: 900 + index,
      title: `Missing ${index}`,
      thumbnailUrl: `/api/v1/manga/${900 + index}/thumbnail`,
      downloadCount: 0,
      unreadCount: 0,
      chapterCount: 1,
    }));
    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    try {
      render(ComicsLibraryBody, {
        props: { vm, mangas, categories: [], categoryMangaMap: new Map(), renderLimit: 48, viewKey: "library" },
      });

      await waitFor(() => expect(cacheLibraryCoverFromServer).toHaveBeenCalledTimes(mangas.length));
      // Each batch of answers reruns the prewarm; it must not ask again for covers it already missed.
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(vi.mocked(findUncachedLibraryCovers).mock.calls.flatMap(([, asked]) => asked)).toHaveLength(mangas.length);
      expect(cacheLibraryCoverFromServer).toHaveBeenCalledTimes(mangas.length);
      expect(getCachedLibraryCoverUrl).not.toHaveBeenCalled();
    } finally {
      vi.mocked(findUncachedLibraryCovers).mockImplementation(async () => []);
    }
  });

  test("copies a folder's list and hosted image in one clipboard write, with local copy available on failure", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const png = new Uint8Array([137, 80, 78, 71]).buffer;
    const imageUrl = "https://litter.catbox.moe/abc123.png";
    const NativeURL = URL;
    vi.stubGlobal("URL", class extends NativeURL {
      static createObjectURL = vi.fn(() => "blob:epigraph-share");
      static revokeObjectURL = vi.fn();
    });
    vi.mocked(renderShareImage).mockResolvedValue(
      Object.assign(new Blob([], { type: "image/png" }), { arrayBuffer: async () => png }),
    );
    vi.mocked(invoke).mockReset().mockRejectedValueOnce("upload_failed").mockResolvedValueOnce(imageUrl);

    const works = [
      manga({ id: 1, title: "One Piece", sourceId: "42", url: "/manga/one-piece", realUrl: "https://example.com/manga/one-piece" }),
      manga({ id: 2, title: "[Oshi] no Ko", sourceId: "42", url: "/manga/oshi-no-ko", realUrl: "https://example.com/manga/oshi-no-ko" }),
      manga({ id: 3, title: "Local Comic", realUrl: null }),
    ];

    const vm: ComicsSectionVM = {
      kind: "comics",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search",
        sortMode: "az",
        sortDir: "asc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      selectionEnabled: true,
      selectedIds: new Set(),
      showBulkBar: false,
    };

    try {
      render(ComicsLibraryBody, {
        props: {
          vm,
          mangas: works,
          categories: [],
          categoryMangaMap: new Map(),
          renderLimit: 48,
          viewKey: "library",
        },
      });

      await fireEvent.click(screen.getByRole("button", { name: /One Piece/i }), { ctrlKey: true });
      await fireEvent.click(screen.getByRole("button", { name: /Select all/i }));
      expect(await screen.findByText(/3 selected/i)).toBeTruthy();

      await fireEvent.click(screen.getByRole("button", { name: /^Share$/i }));
      const dialog = await screen.findByRole("dialog", { name: /Share 3 works/i });
      const expectedList = [
        "- [One Piece](<https://example.com/manga/one-piece>)",
        "- [\\[Oshi\\] no Ko](<https://example.com/manga/oshi-no-ko>)",
        "- Local Comic",
      ].join("\n");
      expect(dialog.textContent).toContain(expectedList);

      expect(invoke).not.toHaveBeenCalled();
      await screen.findByRole("img", { name: /cover collage/i });
      const copyAll = screen.getByRole("button", { name: /Copy all/i });
      await fireEvent.click(copyAll);
      expect((await screen.findByRole("alert")).textContent).toMatch(/upload/i);
      expect(writeText).not.toHaveBeenCalled();

      await fireEvent.click(screen.getByRole("button", { name: /Copy list/i }));
      expect(writeText).toHaveBeenCalledWith(expectedList);
      writeText.mockClear();

      await fireEvent.click(copyAll);
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledTimes(1);
        const copiedText = writeText.mock.calls[0]?.[0] as string;
        expect(copiedText).not.toContain("- [One Piece]");
        expect(copiedText).toMatch(
          /^\[Add all in Epigraph\]\(<https:\/\/johnnylord1\.github\.io\/Epigraph\/share\/#d\.[A-Za-z0-9_-]+&img=l\.abc123>\) · \[View list\]\(<https:\/\/johnnylord1\.github\.io\/Epigraph\/share\/#d\.[A-Za-z0-9_-]+&img=l\.abc123&view=1>\)\n\n\[Previews\]\(https:\/\/litter\.catbox\.moe\/abc123\.png\)$/,
        );
      });
      expect(invoke).toHaveBeenLastCalledWith("plugin:library-share|upload_card", new Uint8Array(png));

      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog", { name: /Share 3 works/i })).toBeNull());
      // Closing the Share modal keeps the library selection active.
      expect(screen.getByText(/3 selected/i)).toBeTruthy();
    } finally {
      cleanup();
      vi.unstubAllGlobals();
      vi.mocked(invoke).mockReset();
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: originalClipboard,
      });
    }
  });
});
