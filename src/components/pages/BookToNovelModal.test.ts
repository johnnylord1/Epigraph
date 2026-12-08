import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { NovelDetailRecord } from "../../lib/novels/domain";

const {
  classifySourcesMock,
  searchSourceMock,
  loadSourcesMock,
  readDetailsMock,
  loadLibraryMock,
  previewBookMock,
} = vi.hoisted(() => ({
  classifySourcesMock: vi.fn(async () => false),
  searchSourceMock: vi.fn(async () => [{ sourceId: "royalroad", title: "Salt & Static", path: "/fiction/1", coverUrl: null }]),
  loadSourcesMock: vi.fn(async () => [{
    pluginId: "royalroad",
    repositoryId: "repo-1",
    repositoryUrl: "https://example.invalid/plugins.json",
    trustState: "trusted",
    name: "Royal Road",
    lang: "en",
    site: "https://royalroad.example.invalid",
    version: "1.0.0",
    iconUrl: null,
    artifactUrl: "https://example.invalid/royalroad.js",
    artifactPath: "royalroad.js",
    enabled: true,
  }]),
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
  previewBookMock: vi.fn(),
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
vi.mock("../../lib/novels/libraryState", () => ({ loadNovelLibraryState: loadLibraryMock }));
vi.mock("../../lib/migration/bookToNovel", () => ({
  copyBookToNovelLibrary: vi.fn(async () => undefined),
  previewBookToNovel: previewBookMock,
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

const target = {
  id: "royalroad::/fiction/1",
  sourceId: "royalroad",
  title: "Salt & Static",
  path: "/fiction/1",
  coverUrl: null,
  author: "A. Writer",
  description: null,
  status: null,
  tags: [],
  chapterCount: 1,
  chapters: [{ id: "chapter-1", novelId: "royalroad::/fiction/1", path: "/chapter/1", title: "Chapter 1", order: 0, releaseTime: null, unread: true }],
  source: { sourceId: "royalroad", sourceName: "Royal Road", sourceLang: "en", sourceSite: "https://royalroad.example.invalid" },
} as NovelDetailRecord;

describe("BookToNovelModal", () => {
  beforeEach(() => {
    classifySourcesMock.mockClear();
    searchSourceMock.mockClear();
    loadSourcesMock.mockClear();
    readDetailsMock.mockReset().mockResolvedValue(target);
    loadLibraryMock.mockClear();
    previewBookMock.mockReset().mockReturnValue({
      match: { chapter: target.chapters[0], reason: "section-title" },
      confidence: 1,
      alreadyInLibrary: false,
      keepsExistingProgress: false,
      readCount: 1,
    });
  });

  afterEach(() => cleanup());

  test("peeks at a novel candidate and returns to the selected book migration", async () => {
    const onPeek = vi.fn((_target: unknown, _returnToMigration: () => void) => {});
    render(BookToNovelModal, {
      props: {
        book: { id: "book-1", title: "Salt & Static", author: "A. Writer", subtype: "epub" } as never,
        progress: { sectionLabel: "Chapter 1", progressPercent: 0.4 } as never,
        coverSrc: null,
        onClose: vi.fn(),
        onPeek,
      },
    });

    await fireEvent.click(await screen.findByRole("button", { name: /Royal Road/ }));
    const candidate = await screen.findByRole("button", { name: /Salt & Static/ });
    await fireEvent.click(candidate);
    const peekButton = await screen.findByRole("button", { name: "Preview" });
    await fireEvent.click(peekButton);

    expect(onPeek).toHaveBeenCalledTimes(1);
    expect(onPeek.mock.calls[0][0]).toEqual({ kind: "novel", novel: target });
    expect(screen.queryByRole("dialog")).toBeNull();

    const returnToMigration = onPeek.mock.calls[0][1];
    returnToMigration();
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Add novel" })).toBeTruthy();
  });
});
