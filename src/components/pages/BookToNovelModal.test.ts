import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { InstalledNovelSourceDescriptor, NovelDetailChapter, NovelDetailRecord, NovelSourceSearchResult } from "../../lib/novels/domain";

const {
  classifySourcesMock,
  searchSourceMock,
  loadSourcesMock,
  readDetailsMock,
  loadLibraryMock,
  copyBookMock,
} = vi.hoisted(() => ({
  classifySourcesMock: vi.fn(async () => false),
  searchSourceMock: vi.fn(),
  loadSourcesMock: vi.fn(),
  readDetailsMock: vi.fn(),
  loadLibraryMock: vi.fn(async () => ({
    version: 1,
    scopeKey: "profile:main",
    entries: [],
    chapters: [],
    categories: [],
    progress: [],
    bookmarks: [],
    history: [],
    updatedAtMs: null,
  })),
  copyBookMock: vi.fn(async () => undefined),
}));

vi.mock("../../lib/novels/automaticClassification", () => ({
  classifyUnclassifiedNovelSources: classifySourcesMock,
}));
vi.mock("../../lib/novels/sourceClassificationState", () => ({
  loadNovelSourceClassificationState: vi.fn(async () => ({ version: 1, scopeKey: "profile:main", updatedAtMs: 1, records: [] })),
  peekNovelSourceClassificationState: () => ({ version: 1, scopeKey: "profile:main", updatedAtMs: 1, records: [] }),
}));
vi.mock("../../lib/novels/migrationSafe", () => ({ isNovelSourceMigrationSafe: () => true }));
vi.mock("../../lib/novels/sources", () => ({
  loadTrustedInstalledNovelSources: loadSourcesMock,
  readInstalledNovelDetails: readDetailsMock,
  searchInstalledNovelSource: searchSourceMock,
}));
vi.mock("../../lib/novels/libraryState", async () => {
  const actual = await vi.importActual<typeof import("../../lib/novels/libraryState")>("../../lib/novels/libraryState");
  return { ...actual, loadNovelLibraryState: loadLibraryMock };
});
vi.mock("../../lib/migration/bookToNovel", async () => {
  const actual = await vi.importActual<typeof import("../../lib/migration/bookToNovel")>("../../lib/migration/bookToNovel");
  return { ...actual, copyBookToNovelLibrary: copyBookMock };
});
vi.mock("../../lib/assets/serviceIconResolver", () => ({
  applyServiceIconFallback: vi.fn(),
  resolveServiceIconUrl: vi.fn(() => ""),
}));
vi.mock("../../store/state.svelte", async () => {
  const actual = await vi.importActual<typeof import("../../store/state.svelte")>("../../store/state.svelte");
  return {
    ...actual,
    addToast: vi.fn(),
    bumpContentSetupVersion: vi.fn(),
    setActiveNovelDetail: vi.fn(),
    store: {
      ...actual.store,
      runtimeResolvedLocalProfileId: "main",
      runtimeServerUrl: "http://127.0.0.1:4567",
    },
  };
});

import BookToNovelModal from "./BookToNovelModal.svelte";

function installed(pluginId: string, name: string): InstalledNovelSourceDescriptor {
  return {
    pluginId,
    repositoryId: "repo-1",
    repositoryUrl: "https://example.invalid/plugins.json",
    trustState: "trusted",
    name,
    lang: "en",
    site: `https://${pluginId}.example.invalid`,
    version: "1.0.0",
    iconUrl: null,
    artifactUrl: `https://example.invalid/${pluginId}.js`,
    artifactPath: `${pluginId}.js`,
    enabled: true,
  } as InstalledNovelSourceDescriptor;
}

function novel(sourceId: string, sourceName: string, titles: string[]): NovelDetailRecord {
  const id = `${sourceId}::/fiction/1`;
  const chapters: NovelDetailChapter[] = titles.map((title, order) => ({
    id: `${sourceId}-chapter-${order + 1}`,
    novelId: id,
    path: `/chapter/${order + 1}`,
    title,
    order,
    releaseTime: null,
    unread: true,
  }));
  return {
    id,
    sourceId,
    title: "Salt & Static",
    path: "/fiction/1",
    coverUrl: null,
    author: "A. Writer",
    description: null,
    status: null,
    tags: [],
    chapterCount: chapters.length,
    chapters,
    source: { repositoryUrl: null, pluginId: sourceId, sourceId, sourceName, lang: "en" },
  } as NovelDetailRecord;
}

// Royal Road names its chapters as the book does, so reading resumes there exactly; Scribble Hub
// numbers its parts differently, so the landing chapter is estimated from how far the book was read.
const royalRoad = novel("royalroad", "Royal Road", ["Prologue", "Static", "Salt", "Signal", "Noise"]);
const scribbleHub = novel("scribblehub", "Scribble Hub", ["Part A", "Part B", "Part C", "Part D"]);

const book = { id: "book-1", title: "Salt & Static", author: "A. Writer", subtype: "epub" } as never;
const progress = { sectionLabel: "Salt", progressPercent: 0.4 } as never;

describe("BookToNovelModal", () => {
  beforeEach(() => {
    classifySourcesMock.mockClear();
    loadLibraryMock.mockClear();
    copyBookMock.mockClear();
    loadSourcesMock.mockReset().mockResolvedValue([installed("royalroad", "Royal Road"), installed("scribblehub", "Scribble Hub")]);
    searchSourceMock.mockReset().mockImplementation(async (_scope: unknown, pluginId: string): Promise<NovelSourceSearchResult[]> => [
      { sourceId: pluginId, title: "Salt & Static", path: "/fiction/1", coverUrl: null } as NovelSourceSearchResult,
    ]);
    readDetailsMock.mockReset().mockImplementation(async (_scope: unknown, pluginId: string) => (pluginId === "royalroad" ? royalRoad : scribbleHub));
  });

  afterEach(() => cleanup());

  test("searches every novel source, says where reading resumes and adds the best match", async () => {
    const onClose = vi.fn();
    const { container } = render(BookToNovelModal, { props: { book, progress, coverSrc: null, onClose } });

    expect(screen.getByRole("heading", { name: "Continue Salt & Static as a novel" })).toBeTruthy();
    await waitFor(() => {
      const resumes = [...container.querySelectorAll("[data-book-to-novel-resume]")].map((node) => node.textContent?.trim());
      expect(resumes).toEqual(["resumes at chapter 3", "about chapter 2"]);
    });
    // The picked match repeats its landing beside its chapter count.
    expect(container.querySelector("[data-book-to-novel-landing]")?.textContent).toContain("5 chapters · resumes at chapter 3");
    expect(searchSourceMock).toHaveBeenCalledTimes(2);
    // The exact landing wins over the estimated one, and the filter counts it.
    expect(container.querySelector("[data-migration-picked]")?.getAttribute("data-migration-picked")).toBe("royalroad::/fiction/1");
    expect(screen.getByRole("button", { name: /Resumes exactly/ }).textContent).toContain("1");
    expect(screen.getByText("The book stays in your library")).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: /Add novel/ }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(copyBookMock).toHaveBeenCalledWith(expect.objectContaining({ progress, target: royalRoad }));
  });

  test("peeks at a match and returns to the same dialog", async () => {
    const onPeek = vi.fn((_target: unknown, _returnToMigration: () => void) => {});
    render(BookToNovelModal, { props: { book, progress, coverSrc: null, onClose: vi.fn(), onPeek } });

    const candidate = await screen.findByRole("button", { name: "Open details: Salt & Static · Royal Road" });
    await fireEvent.click(candidate);

    await waitFor(() => expect(onPeek).toHaveBeenCalledTimes(1));
    expect(onPeek.mock.calls[0][0]).toEqual(expect.objectContaining({
      kind: "novel",
      novel: royalRoad,
      trail: expect.objectContaining({ migration: "Continue Salt & Static as a novel", source: "Royal Road" }),
    }));
    expect(screen.queryByRole("dialog")).toBeNull();

    const returnToMigration = onPeek.mock.calls[0][1];
    returnToMigration();
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    expect(screen.getByRole("button", { name: /Add novel/ })).toBeTruthy();
  });
});
