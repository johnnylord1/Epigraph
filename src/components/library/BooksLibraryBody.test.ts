import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { BooksSectionVM } from "../../lib/library/contracts";
import type { BookEntry } from "../../lib/books/types";
import type { PersistedNovelLibraryEntry } from "../../lib/novels/domain";
import { store } from "../../store/state.svelte";

let dragHandler: ((event: { payload: { type: string; paths: string[] } }) => void) | undefined;

const importMocks = vi.hoisted(() => ({
  openDialog: vi.fn(async (_options?: unknown): Promise<string | string[] | null> => null),
  importLocalBookFile: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: importMocks.openDialog }));

vi.mock("../../lib/books/importFile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/books/importFile")>()),
  importLocalBookFile: importMocks.importLocalBookFile,
}));

vi.mock("@tauri-apps/api/window", () => ({
  availableMonitors: async () => [],
  currentMonitor: async () => null,
  getCurrentWindow: () => ({
    onDragDropEvent: async (callback: typeof dragHandler) => {
      dragHandler = callback;
      return () => {
        dragHandler = undefined;
      };
    },
  }),
}));

describe("BooksLibraryBody", () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    store.activeBookId = null;
    store.libraryScrollTop = 0;
    dragHandler = undefined;
  });

  test("keeps drag-and-drop overlay and book-open ownership outside the shared grid", async () => {
    const { default: BooksLibraryBody } = await import("./BooksLibraryBody.svelte");

    const book: BookEntry = {
      id: "book-1",
      title: "Chrysalis",
      author: "RinoZ",
      description: null,
      coverPath: null,
      subtype: "epub",
      createdAt: 1,
      updatedAt: 1,
      importPath: "C:/books/chrysalis.epub",
      assetPath: "C:/books/library/chrysalis.epub",
      sectionsSummary: [],
      sectionCount: 12,
      tocCount: 12,
      spineCount: 12,
    };

    const vm: BooksSectionVM = {
      kind: "books",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search books",
        sortMode: "recentlyAdded",
        sortDir: "desc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [{
        id: "book:book-1",
        title: "Chrysalis",
        subtitle: "RinoZ",
        coverSrc: null,
        coverFit: "contain",
        badges: [{ kind: "subtype", label: "EPUB" }],
        metaChips: ["12 sections"],
        progress: { primaryLabel: "0 / 12 read", secondaryLabel: "0%", percent: 0 },
        selectable: false,
        selected: false,
        disabled: false,
      }],
      typeOptions: [],
      activeCategoryId: null,
      activeType: "all",
      activeStatus: "all",
      dragDropEnabled: true,
      importing: false,
      dropActive: false,
    };

    render(BooksLibraryBody, {
      props: {
        vm,
        books: [book],
        totalBooks: 1,
        viewKey: "all",
      },
    });

    expect(dragHandler).toBeTypeOf("function");
    dragHandler?.({ payload: { type: "enter", paths: ["C:/books/chrysalis.epub"] } });
    expect(await screen.findByText(/Drop EPUB or PDF files here/i)).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: /Chrysalis/i }));
    expect(store.activeBookId).toBe("book-1");
  });

  test("renders large book shelves through the virtual grid lazy resolver", async () => {
    const { default: BooksLibraryBody } = await import("./BooksLibraryBody.svelte");

    const books: BookEntry[] = Array.from({ length: 240 }, (_, index) => ({
      id: `book-${index}`,
      title: `Book ${index}`,
      author: null,
      description: null,
      coverPath: null,
      subtype: "epub",
      createdAt: index,
      updatedAt: index,
      importPath: `C:/books/book-${index}.epub`,
      assetPath: `C:/books/library/book-${index}.epub`,
      sectionsSummary: [],
      sectionCount: 1,
      tocCount: 1,
      spineCount: 1,
    }));

    const vm: BooksSectionVM = {
      kind: "books",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search books",
        sortMode: "recentlyAdded",
        sortDir: "desc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      typeOptions: [],
      activeCategoryId: null,
      activeType: "all",
      activeStatus: "all",
      dragDropEnabled: false,
      importing: false,
      dropActive: false,
    };

    const { container } = render(BooksLibraryBody, {
      props: {
        vm,
        books,
        totalBooks: books.length,
        viewKey: "large",
        viewMode: "grid",
        preferredColumns: "auto",
        showProgress: true,
        showOutline: true,
      },
    });

    expect(container.querySelector(".virtual-grid")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Book 0" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Book 0" }));
    expect(store.activeBookId).toBe("book-0");
  });

  test("keeps a broken source novel cover on the placeholder and allows sharing without plugin metadata", async () => {
    const { default: BooksLibraryBody } = await import("./BooksLibraryBody.svelte");

    // A cover that loads: an address that fails on its own could break before the test looks.
    const coverUrl = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
    const novel: PersistedNovelLibraryEntry = {
      id: "novel-1",
      title: "Source Novel",
      author: "Author",
      description: null,
      coverUrl,
      path: "/novel/1",
      status: "Ongoing",
      tags: [],
      chapterCount: 4,
      addedAt: 1,
      updatedAt: 2,
      source: {
        repositoryUrl: "https://example.test/plugins.json",
        repositoryName: "Test",
        pluginId: null,
        pluginName: null,
        pluginVersion: "1.0.0",
        sourceId: null,
        sourceName: null,
        lang: null,
      },
    };

    const vm: BooksSectionVM = {
      kind: "books",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search books",
        sortMode: "recentlyAdded",
        sortDir: "desc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      typeOptions: [],
      activeCategoryId: null,
      activeType: "all",
      activeStatus: "all",
      dragDropEnabled: false,
      importing: false,
      dropActive: false,
    };

    const { container } = render(BooksLibraryBody, {
      props: {
        vm,
        books: [],
        totalBooks: 0,
        novelEntries: [novel],
        viewKey: "novels",
        viewMode: "grid",
        preferredColumns: "auto",
        showProgress: true,
        showOutline: true,
      },
    });

    const img = await screen.findByAltText("Source Novel");
    expect(img).toHaveAttribute("src", coverUrl);

    await fireEvent.error(img);

    expect(container.querySelector("img.cover")).toBeNull();
    expect(container.querySelector(".cover-fallback")).toBeTruthy();

    const cardBtn = await screen.findByRole("button", { name: /Source Novel/i });
    await fireEvent.contextMenu(cardBtn);
    expect(screen.getByText("Select this work")).toBeTruthy();
    await fireEvent.keyDown(cardBtn, { key: "Escape" });
    await fireEvent.pointerDown(cardBtn, { button: 0 });
    await screen.findByText("1 selected");
    await fireEvent.pointerUp(cardBtn, { button: 0 });
    await fireEvent.click(cardBtn);

    await fireEvent.click(screen.getByRole("button", { name: "Share" }));
    const shareDialog = await screen.findByRole("dialog");
    expect(shareDialog.querySelector("pre")?.textContent).toBe("- Source Novel");
  });

  test("renders large source novel shelves through the virtual grid lazy resolver", async () => {
    const { default: BooksLibraryBody } = await import("./BooksLibraryBody.svelte");

    const novels: PersistedNovelLibraryEntry[] = Array.from({ length: 320 }, (_, index) => ({
      id: `novel-${index}`,
      title: `Novel ${index}`,
      author: index % 2 === 0 ? "Author" : null,
      description: null,
      coverUrl: null,
      path: `/novel/${index}`,
      status: index % 3 === 0 ? "Ongoing" : "Completed",
      tags: ["Fantasy"],
      chapterCount: 12,
      addedAt: index,
      updatedAt: index,
      source: {
        repositoryUrl: "https://example.test/plugins.json",
        repositoryName: "Test",
        pluginId: "plugin-1",
        pluginName: "Plugin One",
        pluginVersion: "1.0.0",
        sourceId: "source-1",
        sourceName: "Source One",
        lang: "en",
      },
    }));

    const vm: BooksSectionVM = {
      kind: "books",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search books",
        sortMode: "recentlyAdded",
        sortDir: "desc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      typeOptions: [],
      activeCategoryId: null,
      activeType: "all",
      activeStatus: "all",
      dragDropEnabled: false,
      importing: false,
      dropActive: false,
    };
    const onOpenNovel = vi.fn();
    const target = document.createElement("div");
    target.style.cssText = "display:flex;width:1280px;height:720px;min-height:0;";
    document.body.appendChild(target);

    const { container } = render(BooksLibraryBody, {
      target,
      props: {
        vm,
        books: [],
        totalBooks: 0,
        novelEntries: novels,
        onOpenNovel,
        viewKey: "large-novels",
        viewMode: "grid",
        preferredColumns: "auto",
        showProgress: true,
        showOutline: true,
      },
    });

    expect(container.querySelector(".virtual-grid")).toBeTruthy();
    expect(container.querySelectorAll("[data-card-id]").length).toBeLessThan(100);
    expect(await screen.findByRole("button", { name: /Novel 0/i })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: /Novel 0/i }));

    expect(onOpenNovel).toHaveBeenCalledWith("novel-0");
    expect(store.activeBookId).toBeNull();
  });

  test("imports the EPUB and PDF files chosen in the file picker from the empty shelf", async () => {
    const { default: BooksLibraryBody } = await import("./BooksLibraryBody.svelte");
    const imported: BookEntry = {
      id: "book-picked",
      title: "Picked",
      author: null,
      description: null,
      coverPath: null,
      subtype: "epub",
      createdAt: 1,
      updatedAt: 1,
      importPath: "C:/books/picked.epub",
      assetPath: "C:/books/library/picked.epub",
      sectionsSummary: [],
      sectionCount: 1,
      tocCount: 1,
      spineCount: 1,
    };
    importMocks.openDialog.mockResolvedValueOnce(["C:/books/picked.epub", "C:/books/notes.txt"]);
    importMocks.importLocalBookFile.mockResolvedValueOnce({ entry: imported, existing: null, subtype: "epub" });

    render(BooksLibraryBody, {
      props: {
        vm: {
          kind: "books",
          sectionTabs: [],
          collections: [],
          toolbar: {
            searchValue: "",
            searchPlaceholder: "Search books",
            sortMode: "recentlyAdded",
            sortDir: "desc",
            sortOptions: [],
            filterValue: "ALL",
            filterOptions: [],
          },
          loading: false,
          error: null,
          emptyMessage: "Empty",
          cards: [],
          typeOptions: [],
          activeCategoryId: null,
          activeType: "all",
          activeStatus: "all",
          dragDropEnabled: true,
          importing: false,
          dropActive: false,
        },
        books: [],
        totalBooks: 0,
        viewKey: "all",
      },
    });

    await fireEvent.click(screen.getByRole("button", { name: "Import books" }));

    await vi.waitFor(() => expect(importMocks.importLocalBookFile).toHaveBeenCalledTimes(1));
    expect(importMocks.openDialog).toHaveBeenCalledWith(expect.objectContaining({
      multiple: true,
      directory: false,
      filters: [expect.objectContaining({ extensions: ["epub", "pdf"] })],
    }));
    expect(importMocks.importLocalBookFile.mock.calls[0]?.[0]).toBe("C:/books/picked.epub");
    await vi.waitFor(() => expect(store.books.some((book) => book.id === "book-picked")).toBe(true));
  });

  test("removes a selected novel from the library after asking", async () => {
    const { default: BooksLibraryBody } = await import("./BooksLibraryBody.svelte");
    const onRemoveNovels = vi.fn(async () => {});

    const novel: PersistedNovelLibraryEntry = {
      id: "novel-1",
      title: "Source Novel",
      author: "Author",
      description: null,
      coverUrl: "https://example.test/cover.jpg",
      path: "/novel/1",
      status: "Ongoing",
      tags: [],
      chapterCount: 4,
      addedAt: 1,
      updatedAt: 2,
      source: {
        repositoryUrl: "https://example.test/plugins.json",
        repositoryName: "Test",
        pluginId: null,
        pluginName: null,
        pluginVersion: "1.0.0",
        sourceId: null,
        sourceName: null,
        lang: null,
      },
    };

    const vm: BooksSectionVM = {
      kind: "books",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search books",
        sortMode: "recentlyAdded",
        sortDir: "desc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      typeOptions: [],
      activeCategoryId: null,
      activeType: "all",
      activeStatus: "all",
      dragDropEnabled: false,
      importing: false,
      dropActive: false,
    };

    render(BooksLibraryBody, {
      props: {
        vm,
        books: [],
        totalBooks: 0,
        novelEntries: [novel],
        viewKey: "novels",
        viewMode: "grid",
        preferredColumns: "auto",
        showProgress: true,
        showOutline: true,
        onRemoveNovels,
      },
    });

    const cardBtn = await screen.findByRole("button", { name: /Source Novel/i });
    await fireEvent.pointerDown(cardBtn, { button: 0 });
    await screen.findByText("1 selected");
    await fireEvent.pointerUp(cardBtn, { button: 0 });
    await fireEvent.click(cardBtn);
    await fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Your place and bookmarks in it are deleted too.");
    await fireEvent.click(within(dialog).getByRole("button", { name: /^Remove/ }));
    await waitFor(() => expect(onRemoveNovels).toHaveBeenCalledWith(["novel-1"]));
  });

  test("supports multi-selection and sharing local books without external links", async () => {
    const { default: BooksLibraryBody } = await import("./BooksLibraryBody.svelte");

    const book: BookEntry = {
      id: "book-local-share",
      title: "Omniscient Reader's Viewpoint",
      author: "Sing Shong",
      description: null,
      coverPath: null,
      subtype: "epub",
      createdAt: 1,
      updatedAt: 1,
      importPath: "C:/books/orv.epub",
      assetPath: "C:/books/library/orv.epub",
      sectionsSummary: [],
      sectionCount: 15,
      tocCount: 15,
      spineCount: 15,
    };

    const vm: BooksSectionVM = {
      kind: "books",
      sectionTabs: [],
      collections: [],
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search books",
        sortMode: "recentlyAdded",
        sortDir: "desc",
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      loading: false,
      error: null,
      emptyMessage: "Empty",
      cards: [],
      typeOptions: [],
      activeCategoryId: null,
      activeType: "all",
      activeStatus: "all",
      dragDropEnabled: false,
      importing: false,
      dropActive: false,
    };

    const { container } = render(BooksLibraryBody, {
      props: {
        vm,
        books: [book],
        totalBooks: 1,
        viewKey: "all",
      },
    });

    const cardBtn = await screen.findByRole("button", { name: /Omniscient Reader's Viewpoint/i });
    await fireEvent.contextMenu(cardBtn);
    expect(screen.getByText("Select this work")).toBeTruthy();
    await fireEvent.keyDown(cardBtn, { key: "Escape" });
    await fireEvent.pointerDown(cardBtn, { button: 0 });
    await screen.findByText("1 selected");
    await fireEvent.pointerUp(cardBtn, { button: 0 });
    await fireEvent.click(cardBtn);

    expect(container.querySelector(".select-bar")).toBeTruthy();
    const shareBtn = screen.getByRole("button", { name: "Share" });
    await fireEvent.click(shareBtn);

    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("pre")?.textContent).toBe("- Omniscient Reader's Viewpoint");
  });
});
