import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

import {
  createNovelLibraryId,
  type PersistedNovelLibraryState,
} from "./domain";
import {
  getNovelBookmarkEntries,
  getNovelLibraryChapters,
  getNovelReadStats,
  getNovelReaderTarget,
  getNovelResumeChapter,
  loadNovelLibraryState,
  reloadNovelLibraryState,
  loadNovelLibraryStateForRestore,
  markNovelChapterRead,
  normalizeNovelLibraryState,
  removeNovelFromLibraryState,
  restoreNovelToLibraryState,
  parseNovelScrollLocator,
  peekNovelLibraryState,
  resetNovelLibraryStateCacheForTests,
  saveNovelLibraryState,
  setNovelChaptersRead,
  toggleNovelChapterBookmark,
  updateNovelReadingProgress,
  upsertNovelInLibrary,
} from "./libraryState";

const SCOPE = { profileId: "test" } as const;
const SCOPE_KEY = "profile:test";

describe("restore destination validation", () => {
  it("distinguishes an absent destination from an existing empty file", async () => {
    (globalThis as any).window = { __TAURI_INTERNALS__: {} };
    invokeMock.mockResolvedValueOnce(null);
    expect((await loadNovelLibraryStateForRestore(SCOPE)).entries).toEqual([]);
    invokeMock.mockResolvedValueOnce("");
    await expect(loadNovelLibraryStateForRestore(SCOPE)).rejects.toThrow("RESTORE_DESTINATION_CORRUPT");
  });
  it("preserves malformed destination evidence by refusing instead of returning an empty library", async () => {
    (globalThis as any).window = { __TAURI_INTERNALS__: {} };
    invokeMock.mockResolvedValueOnce("{broken");
    await expect(loadNovelLibraryStateForRestore(SCOPE)).rejects.toThrow("RESTORE_DESTINATION_CORRUPT");
  });
  it("rejects incomplete destination snapshots", async () => {
    (globalThis as any).window = { __TAURI_INTERNALS__: {} };
    invokeMock.mockResolvedValueOnce(JSON.stringify({ version: 1, entries: [] }));
    await expect(loadNovelLibraryStateForRestore(SCOPE)).rejects.toThrow("RESTORE_DESTINATION_CORRUPT");
  });
  it("accepts a library sync created without a scope key but not one of another scope", async () => {
    (globalThis as any).window = { __TAURI_INTERNALS__: {} };
    const file = (scopeKey: string | null) => JSON.stringify({
      version: 1, scopeKey, updatedAtMs: null, entries: [], chapters: [], progress: [], bookmarks: [], history: [],
    });
    invokeMock.mockResolvedValueOnce(file(null));
    expect((await loadNovelLibraryStateForRestore(SCOPE)).scopeKey).toBe(SCOPE_KEY);
    invokeMock.mockResolvedValueOnce(file("profile:other"));
    await expect(loadNovelLibraryStateForRestore(SCOPE)).rejects.toThrow("RESTORE_DESTINATION_CORRUPT");
  });
});

function createState(): PersistedNovelLibraryState {
  return {
    version: 1,
    scopeKey: SCOPE_KEY,
    entries: [{
      id: createNovelLibraryId("archiveofourown", "/works/1"),
      title: "MANACLED",
      author: "senlinyu",
      description: null,
      coverUrl: null,
      path: "/works/1",
      status: "ONGOING",
      tags: ["drama"],
      source: {
        repositoryUrl: "https://example.com/plugins.min.json",
        repositoryName: "Official",
        pluginId: "archiveofourown",
        pluginName: "Archive Of Our Own",
        pluginVersion: "1.0.0",
        sourceId: "archiveofourown",
        sourceName: "Archive Of Our Own",
        lang: "en",
      },
      chapterCount: 2,
      addedAt: 1,
      updatedAt: 1,
    }],
    chapters: [{
      id: "chapter:1",
      novelId: createNovelLibraryId("archiveofourown", "/works/1"),
      path: "/works/1/chapters/1",
      title: "Chapter 1",
      order: 0,
      releaseTime: null,
      unread: true,
    }],
    progress: [],
    bookmarks: [],
    history: [],
    updatedAtMs: 1,
  };
}

describe("re-adding a novel the source no longer serves", () => {
  it("keeps the saved cover and chapters when the detail has none", () => {
    const saved = createState();
    saved.entries[0].coverUrl = "data:image/png;base64,AA";
    const next = upsertNovelInLibrary(saved, {
      ...saved.entries[0],
      sourceId: "archiveofourown",
      coverUrl: null,
      chapterCount: 0,
      chapters: [],
    });
    expect(next.entries[0]?.coverUrl).toBe("data:image/png;base64,AA");
    expect(next.chapters.map((chapter) => chapter.id)).toEqual(["chapter:1"]);
  });

  it("upserts a synced work by source path and preserves its existing work and chapter IDs", () => {
    const saved = createState();
    const syncedId = "archiveofourown:/works/1";
    const chapterId = `${syncedId}|/works/1/chapters/1`;
    saved.entries[0] = { ...saved.entries[0]!, id: syncedId };
    saved.chapters[0] = { ...saved.chapters[0]!, id: chapterId, novelId: syncedId };
    saved.progress = [{ novelId: syncedId, chapterId: "plugin-chapter-id", chapterTitle: "Chapter 1", progressPercent: 0.5, locator: "plugin-chapter-id", updatedAt: 2 }];
    const details = {
      ...saved.entries[0]!,
      id: createNovelLibraryId("archiveofourown", "/works/1"),
      sourceId: "archiveofourown",
      chapters: [{ ...saved.chapters[0]!, id: "plugin-chapter-id", novelId: createNovelLibraryId("archiveofourown", "/works/1") }],
    };

    const next = upsertNovelInLibrary(saved, details);

    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]?.id).toBe(syncedId);
    expect(next.chapters).toHaveLength(1);
    expect(next.chapters[0]?.id).toBe(chapterId);
    expect(next.progress[0]?.chapterId).toBe(chapterId);
  });

  it("undoing a removal brings back the chapters, progress, bookmarks and history", () => {
    const before = createState();
    const id = before.entries[0]!.id;
    const removed = removeNovelFromLibraryState(before, id);
    expect(removed.entries).toEqual([]);

    const restored = restoreNovelToLibraryState(removed, before, id);
    for (const list of ["entries", "chapters", "progress", "bookmarks", "history"] as const) {
      expect(restored[list]).toEqual(before[list]);
    }
    // Twice in a row changes nothing.
    expect(restoreNovelToLibraryState(restored, before, id).chapters).toEqual(before.chapters);
  });

  it("matches a long chapter list to its saved chapters without comparing every pair", () => {
    const saved = createState();
    const count = 400;
    const path = (index: number) => `https://archiveofourown.org/works/1/chapters/${index}`;
    saved.chapters = Array.from({ length: count }, (_, index) => ({ ...saved.chapters[0]!, id: `saved:${index}`, path: path(index), order: index }));
    saved.history = [{ novelId: saved.entries[0]!.id, chapterId: "incoming:7", chapterTitle: "Chapter 7", locator: null, readAt: 2 }];
    const NativeURL = globalThis.URL;
    let parsed = 0;
    vi.stubGlobal("URL", class extends NativeURL {
      constructor(value: string | URL, base?: string | URL) { super(value, base); parsed += 1; }
    });
    const next = upsertNovelInLibrary(saved, {
      ...saved.entries[0]!,
      sourceId: "archiveofourown",
      chapters: saved.chapters.map((chapter, index) => ({ ...chapter, id: `incoming:${index}` })),
    });
    vi.unstubAllGlobals();

    expect(next.chapters.map((chapter) => chapter.id)).toEqual(saved.chapters.map((chapter) => chapter.id));
    expect(next.history[0]?.chapterId).toBe("saved:7");
    expect(parsed).toBeLessThan(count * 20);
  });

  it("normalizes already-orphaned canonical chapter references on load", () => {
    const saved = createState();
    const currentChapterId = "plugin-chapter-id";
    saved.chapters[0] = { ...saved.chapters[0]!, id: currentChapterId };
    const canonicalChapterKey = "archiveofourown:/works/1|/works/1/chapters/1";
    saved.progress = [{ novelId: saved.entries[0]!.id, chapterId: canonicalChapterKey, chapterTitle: "Chapter 1", progressPercent: 0.5, locator: "locator", updatedAt: 2 }];
    saved.bookmarks = [{ novelId: saved.entries[0]!.id, chapterId: canonicalChapterKey, chapterTitle: "Chapter 1", locator: null, label: null, savedAt: 2 }];
    saved.history = [{ novelId: saved.entries[0]!.id, chapterId: canonicalChapterKey, chapterTitle: "Chapter 1", locator: null, readAt: 2 }];

    const normalized = normalizeNovelLibraryState(saved);

    expect(normalized.progress[0]?.chapterId).toBe(currentChapterId);
    expect(normalized.bookmarks[0]?.chapterId).toBe(currentChapterId);
    expect(normalized.history[0]?.chapterId).toBe(currentChapterId);
  });
});

describe("novel library state storage", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    resetNovelLibraryStateCacheForTests();
    const memoryStorage = (() => {
      const data = new Map<string, string>();
      return {
        getItem: vi.fn((key: string) => data.get(key) ?? null),
        setItem: vi.fn((key: string, value: string) => {
          data.set(key, value);
        }),
        removeItem: vi.fn((key: string) => {
          data.delete(key);
        }),
        clear: vi.fn(() => {
          data.clear();
        }),
      };
    })();

    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: memoryStorage,
        __TAURI_INTERNALS__: {},
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  });

  it("shares one read between pages asking at the same time, and reads again when asked to reload", async () => {
    invokeMock.mockResolvedValue(JSON.stringify(createState()));

    const [first, second] = await Promise.all([loadNovelLibraryState(SCOPE), loadNovelLibraryState(SCOPE)]);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);

    await Promise.all([loadNovelLibraryState(SCOPE), reloadNovelLibraryState(SCOPE)]);
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });

  it("reads again after a read that failed", async () => {
    invokeMock.mockRejectedValueOnce(new Error("not ready"));
    await expect(loadNovelLibraryState(SCOPE)).rejects.toThrow("not ready");

    invokeMock.mockResolvedValueOnce(JSON.stringify(createState()));
    expect((await loadNovelLibraryState(SCOPE)).entries[0]?.title).toBe("MANACLED");
  });

  it("loads persisted desktop state from the profile-root file", async () => {
    invokeMock.mockResolvedValueOnce(JSON.stringify(createState()));

    const state = await loadNovelLibraryState(SCOPE);

    expect(invokeMock).toHaveBeenCalledWith("read_novel_library_state", {
      profileId: "test",
      serverUrl: null,
    });
    expect(state.entries[0]?.title).toBe("MANACLED");
    expect(peekNovelLibraryState(SCOPE).entries[0]?.title).toBe("MANACLED");
  });

  it("sanitizes default-cover sentinels from persisted source novels", async () => {
    const persisted = createState();
    persisted.entries[0] = { ...persisted.entries[0]!, coverUrl: "about:blank" };
    invokeMock.mockResolvedValueOnce(JSON.stringify(persisted));

    const state = await loadNovelLibraryState(SCOPE);

    expect(state.entries[0]?.coverUrl).toBeNull();
  });

  it("heals and republishes persisted canonical chapter references during load", async () => {
    const persisted = createState();
    const canonicalChapterKey = "archiveofourown:/works/1|/works/1/chapters/1";
    persisted.chapters[0] = { ...persisted.chapters[0]!, id: "plugin-chapter-id" };
    persisted.progress = [{ novelId: persisted.entries[0]!.id, chapterId: canonicalChapterKey, chapterTitle: "Chapter 1", progressPercent: 0.5, locator: "locator", updatedAt: 2 }];
    persisted.bookmarks = [{ novelId: persisted.entries[0]!.id, chapterId: canonicalChapterKey, chapterTitle: "Chapter 1", locator: null, label: null, savedAt: 2 }];
    persisted.history = [{ novelId: persisted.entries[0]!.id, chapterId: canonicalChapterKey, chapterTitle: "Chapter 1", locator: null, readAt: 2 }];
    invokeMock
      .mockResolvedValueOnce(JSON.stringify(persisted))
      .mockResolvedValueOnce("C:/Profiles/test/novels/library-state.sqlite3");

    const loaded = await loadNovelLibraryState(SCOPE);

    expect(loaded.history[0]?.chapterId).toBe("plugin-chapter-id");
    expect(invokeMock).toHaveBeenNthCalledWith(2, "write_novel_library_state", expect.objectContaining({
      publishToV4: true,
      contents: expect.stringContaining('"chapterId": "plugin-chapter-id"'),
    }));
  });

  it("uses the main local profile for empty desktop scopes", async () => {
    invokeMock.mockResolvedValueOnce(JSON.stringify({
      ...createState(),
      scopeKey: "profile:main",
    }));

    const state = await loadNovelLibraryState();

    expect(invokeMock).toHaveBeenCalledWith("read_novel_library_state", {
      profileId: "main",
      serverUrl: null,
    });
    expect(state.scopeKey).toBe("profile:main");
  });

  it("migrates legacy localStorage novels state into desktop storage when no file exists yet", async () => {
    const legacy = createState();
    localStorage.setItem("epigraph-novels-library-state", JSON.stringify({
      [SCOPE_KEY]: legacy,
    }));

    invokeMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("C:/Profiles/test/novels/library-state.json");

    const state = await loadNovelLibraryState(SCOPE);

    expect(state.entries[0]?.title).toBe("MANACLED");
    expect(invokeMock).toHaveBeenNthCalledWith(1, "read_novel_library_state", {
      profileId: "test",
      serverUrl: null,
    });
    expect(invokeMock).toHaveBeenNthCalledWith(2, "write_novel_library_state", expect.objectContaining({
      profileId: "test",
      serverUrl: null,
      contents: expect.stringContaining("\"title\": \"MANACLED\""),
    }));
    expect(localStorage.getItem("epigraph-novels-library-state")).toBeNull();
  });

  it("persists updated state to desktop storage", async () => {
    invokeMock.mockResolvedValueOnce("C:/Profiles/test/novels/library-state.json");

    const saved = await saveNovelLibraryState(createState(), SCOPE);

    expect(saved.entries).toHaveLength(1);
    expect(invokeMock).toHaveBeenCalledWith("write_novel_library_state", expect.objectContaining({
      profileId: "test",
      serverUrl: null,
      contents: expect.stringContaining("\"scopeKey\": \"profile:test\""),
    }));
  });

  it("saves the edit on top of what sync wrote when the first write is refused as stale", async () => {
    const known = createState();
    const novelId = known.entries[0]!.id;
    const remote = { ...createState(), __diskRevision: 2, bookmarks: [{ novelId, chapterId: "c-remote", chapterTitle: "Remote", locator: null, label: null, savedAt: 9 }] };
    invokeMock.mockResolvedValueOnce(JSON.stringify({ ...known, __diskRevision: 1 }));
    const loaded = await loadNovelLibraryState(SCOPE);
    invokeMock.mockReset();
    invokeMock
      .mockRejectedValueOnce("LIBRARY_STATE_STALE")
      .mockResolvedValueOnce(JSON.stringify(remote))
      .mockResolvedValueOnce("ok");

    const edited = { ...loaded, entries: loaded.entries.map((entry) => ({ ...entry, title: "Renamed here" })) };
    const saved = await saveNovelLibraryState(edited, SCOPE);

    expect(saved.entries[0]?.title).toBe("Renamed here");
    expect(saved.bookmarks).toHaveLength(1);
    expect(invokeMock).toHaveBeenNthCalledWith(3, "write_novel_library_state", expect.objectContaining({ expectedRevision: 2 }));
    expect(JSON.parse(invokeMock.mock.calls[2]![1].contents).bookmarks).toHaveLength(1);
  });

  it("can persist source hydration locally without publishing a V4 delta", async () => {
    invokeMock.mockResolvedValueOnce("C:/Profiles/test/novels/library-state.json");
    await saveNovelLibraryState(createState(), SCOPE, { publishToV4: false });
    expect(invokeMock).toHaveBeenCalledWith("write_novel_library_state", expect.objectContaining({
      profileId: "test",
      publishToV4: false,
    }));
  });

  it("tracks __diskRevision on read, strips it, and passes expectedRevision on write", async () => {
    const seeded = {
      ...createState(),
      __diskRevision: 42,
    };
    invokeMock
      .mockResolvedValueOnce(JSON.stringify(seeded))
      .mockResolvedValueOnce("C:\\Users\\test\\library-state.sqlite3");

    const loaded = await loadNovelLibraryState({ profileId: "test" });
    expect((loaded as unknown as Record<string, unknown>).__diskRevision).toBeUndefined();

    await saveNovelLibraryState(loaded, { profileId: "test" });
    expect(invokeMock).toHaveBeenNthCalledWith(2, "write_novel_library_state", expect.objectContaining({
      profileId: "test",
      expectedRevision: 42,
    }));
    const writtenPayload = JSON.parse(invokeMock.mock.calls[1][1].contents);
    expect(writtenPayload.__diskRevision).toBeUndefined();
  });

  it("derives resume, read stats, and bookmark state from persisted novel entries", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const enriched = {
      ...createState(),
      chapters: [
        {
          id: "chapter:1",
          novelId,
          path: "/works/1/chapters/1",
          title: "Chapter 1",
          order: 0,
          releaseTime: null,
          unread: false,
        },
        {
          id: "chapter:2",
          novelId,
          path: "/works/1/chapters/2",
          title: "Chapter 2",
          order: 1,
          releaseTime: null,
          unread: true,
        },
      ],
      progress: [{
        novelId,
        chapterId: "chapter:2",
        chapterTitle: "Chapter 2",
        progressPercent: 0.5,
        locator: "chapter:2",
        updatedAt: 2,
      }],
      bookmarks: [{
        novelId,
        chapterId: "chapter:2",
        chapterTitle: "Chapter 2",
        locator: "chapter:2",
        label: "Chapter 2",
        savedAt: 2,
      }],
      history: [{
        novelId,
        chapterId: "chapter:2",
        chapterTitle: "Chapter 2",
        locator: "chapter:2",
        readAt: 2,
      }],
    };

    expect(getNovelResumeChapter(enriched, novelId)?.id).toBe("chapter:2");
    expect(getNovelReadStats(enriched, novelId)).toEqual({
      total: 2,
      read: 1,
      unread: 1,
      progressPercent: 0.5,
    });
    expect(getNovelBookmarkEntries(enriched, novelId)).toHaveLength(1);
  });

  it("preserves source chapter numbers separately and orders known chapters by number", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const normalized = normalizeNovelLibraryState({
      ...createState(),
      chapters: [
        { id: "chapter-76", novelId, path: "/76", title: "Chapter 76", order: 916, chapterNumber: 76 },
        { id: "chapter-1", novelId, path: "/1", title: "Chapter 1", order: 991, chapterNumber: 1 },
      ],
    }, SCOPE);

    expect(normalized.chapters.find((chapter) => chapter.id === "chapter-76")).toMatchObject({
      order: 916,
      chapterNumber: 76,
    });
    expect(getNovelLibraryChapters(normalized, novelId).map((chapter) => chapter.id)).toEqual([
      "chapter-1",
      "chapter-76",
    ]);
  });

  it("resumes the latest history visit when imported per-chapter progress has no locator", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const state = normalizeNovelLibraryState({
      ...createState(),
      chapters: [
        { ...createState().chapters[0]!, id: "chapter-100", title: "Chapter 100", order: 892, chapterNumber: 100 },
        { ...createState().chapters[0]!, id: "chapter-992", title: "Chapter 992", order: 0, chapterNumber: 992 },
      ],
      progress: [{ novelId, chapterId: "chapter-992", chapterTitle: "Chapter 992", progressPercent: 1, locator: null, updatedAt: 50 }],
      history: [{ novelId, chapterId: "chapter-100", chapterTitle: "Chapter 100", locator: null, readAt: 60 }],
    }, SCOPE);

    expect(getNovelResumeChapter(state, novelId)?.id).toBe("chapter-100");
  });

  it("repairs legacy per-chapter percent and resume state from persisted chapter numbers and latest history", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const chapters = Array.from({ length: 992 }, (_, index) => {
      const chapterNumber = index + 1;
      return {
        id: `chapter:${chapterNumber}`,
        novelId,
        path: `/works/1/chapters/${chapterNumber}`,
        title: `Chapter ${chapterNumber}`,
        order: 992 - chapterNumber,
        chapterNumber,
        releaseTime: null,
        unread: chapterNumber > 99,
        progress: chapterNumber === 100 ? 0.94 : chapterNumber < 100 ? 1 : 0,
      };
    });
    const normalized = normalizeNovelLibraryState({
      ...createState(),
      chapters,
      progress: [{ novelId, chapterId: "chapter:1", chapterTitle: "Chapter 1", progressPercent: 1, locator: null, updatedAt: 70 }],
      history: [{ novelId, chapterId: "chapter:100", chapterTitle: "Chapter 100", locator: null, readAt: 60 }],
    }, SCOPE);

    expect(normalized.progress[0]).toMatchObject({
      chapterId: "chapter:100",
      progressPercent: (99 + 0.94) / 992,
      locator: "scroll:chapter%3A100:0.940000",
      updatedAt: 60,
    });
    expect(getNovelReadStats(normalized, novelId)).toMatchObject({ read: 99, unread: 893 });
  });

  it("turns a chapter's share received from another device into the novel's", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    // Numbered up to 11 with one missing, as sources often do.
    const chapters = Array.from({ length: 10 }, (_, index) => ({
      ...createState().chapters[0]!,
      id: `chapter:${index + 1}`,
      order: index,
      chapterNumber: index < 5 ? index + 1 : index + 2,
      unread: index !== 1,
      ...(index === 1 ? { progress: 1 } : {}),
    }));
    const receive = (chapterId: string, progressPercent: number, locator: string | null) => normalizeNovelLibraryState({
      ...createState(), chapters, history: [],
      progress: [{ novelId, chapterId, progressPercent, locator, updatedAt: 10 }],
    }, SCOPE).progress[0]!.progressPercent;

    expect(receive("chapter:3", 0.25, "scroll:chapter%3A3:0.250000")).toBeCloseTo(0.225);
    // One chapter finished on the phone is not a finished novel.
    expect(receive("chapter:2", 1, null)).toBeCloseTo(0.2);
    // The novel's own share, and the end of its last chapter, stay as they are.
    expect(receive("chapter:3", 0.225, "scroll:chapter%3A3:0.250000")).toBeCloseTo(0.225);
    expect(receive("chapter:10", 1, "scroll:chapter%3A10:1.000000")).toBe(1);
  });

  it("keeps a newer explicit desktop locator ahead of older imported history", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const state = normalizeNovelLibraryState({
      ...createState(),
      chapters: [
        { ...createState().chapters[0]!, id: "chapter-100", title: "Chapter 100", order: 892, chapterNumber: 100 },
        { ...createState().chapters[0]!, id: "chapter-992", title: "Chapter 992", order: 0, chapterNumber: 992 },
      ],
      progress: [{ novelId, chapterId: "chapter-992", chapterTitle: "Chapter 992", progressPercent: 1, locator: "scroll:chapter-992:0.250000", updatedAt: 70 }],
      history: [{ novelId, chapterId: "chapter-100", chapterTitle: "Chapter 100", locator: null, readAt: 60 }],
    }, SCOPE);

    expect(getNovelResumeChapter(state, novelId)?.id).toBe("chapter-992");
    expect(getNovelReaderTarget(state, novelId)).toMatchObject({ novelId, chapterId: "chapter-992", chapterTitle: "Chapter 992" });
    expect(getNovelReaderTarget({ ...state, chapters: [] }, novelId)).toBeNull();
    expect(state.progress[0]?.locator).toBe("scroll:chapter-992:0.250000");
  });

  it("continues from the furthest chapter read when an earlier one is read again", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const chapters = Array.from({ length: 10 }, (_, index) => ({
      ...createState().chapters[0]!,
      id: `chapter:${index + 1}`,
      title: `Chapter ${index + 1}`,
      order: index,
      chapterNumber: index + 1,
      unread: index >= 6,
    }));
    const read = normalizeNovelLibraryState({ ...createState(), chapters, progress: [], history: [] }, SCOPE);
    const visit = (state: typeof read, chapter: number, chapterProgress: number, updatedAt: number) => updateNovelReadingProgress(state, {
      novelId, chapterId: `chapter:${chapter}`, chapterTitle: `Chapter ${chapter}`, chapterProgress, updatedAt,
    });

    const back = visit(read, 2, 0.5, 100);
    expect(getNovelResumeChapter(back, novelId)?.id).toBe("chapter:7");
    expect(getNovelReadStats(back, novelId).progressPercent).toBeCloseTo(0.6);

    // The chapter that was being read keeps its place as the one to continue.
    const midway = visit(visit(read, 7, 0.4, 90), 2, 0.5, 100);
    expect(getNovelResumeChapter(midway, novelId)?.id).toBe("chapter:7");

    // Marked unread, the novel starts over with the chapter read next.
    const unread = setNovelChaptersRead(midway, novelId, chapters.map((chapter) => chapter.id), false);
    expect(getNovelResumeChapter(visit(unread, 1, 0.3, 200), novelId)?.id).toBe("chapter:1");
    expect(getNovelResumeChapter(visit(unread, 1, 1, 200), novelId)?.id).toBe("chapter:2");
  });

  it("does not take a chapter opened and scrolled a little for one being read", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const chapters = Array.from({ length: 10 }, (_, index) => ({
      ...createState().chapters[0]!,
      id: `chapter:${index + 1}`,
      title: `Chapter ${index + 1}`,
      order: index,
      chapterNumber: index + 1,
      unread: index >= 3,
    }));
    const read = normalizeNovelLibraryState({ ...createState(), chapters, progress: [], history: [] }, SCOPE);
    const visit = (state: typeof read, chapter: number, chapterProgress: number, updatedAt: number) => updateNovelReadingProgress(state, {
      novelId, chapterId: `chapter:${chapter}`, chapterTitle: `Chapter ${chapter}`, chapterProgress, updatedAt,
    });
    const resume = (state: typeof read) => getNovelResumeChapter(state, novelId)?.id;
    const percent = (state: typeof read) => getNovelReadStats(state, novelId).progressPercent;

    // A look at the last chapter neither moves Continue nor shows the novel as read.
    const look = visit(read, 10, 0.02, 100);
    expect(resume(look)).toBe("chapter:4");
    expect(percent(look)).toBeCloseTo(0.3);
    expect(look.progress[0]!.locator).toBe("scroll:chapter%3A10:0.020000");

    // Really reading there does, and going back to an earlier one keeps it.
    const ahead = visit(look, 8, 0.4, 200);
    expect(resume(ahead)).toBe("chapter:8");
    expect(percent(ahead)).toBeCloseTo(0.74);
    const back = visit(ahead, 4, 0.5, 300);
    expect(resume(back)).toBe("chapter:8");
    expect(percent(back)).toBeCloseTo(0.74);

    // Opened again and scrolled from its top, the chapter keeps how far it was read.
    expect(visit(back, 8, 0.05, 400).progress[0]!.locator).toBe("scroll:chapter%3A8:0.400000");

    // Marked unread on another device, it no longer counts.
    const reset = back.chapters.map((chapter) => chapter.id === "chapter:8" ? { ...chapter, progress: 0, updatedAt: 500 } : chapter);
    expect(resume({ ...back, chapters: reset })).toBe("chapter:4");

    // A novel saved with the old share corrects itself.
    const old = { ...look, progress: [{ ...look.progress[0]!, progressPercent: 0.902 }] };
    expect(normalizeNovelLibraryState(old, SCOPE).progress[0]!.progressPercent).toBeCloseTo(0.3);
  });

  it("keeps a valid resume position when newer history refers to a missing chapter", () => {
    const fixture = createState();
    const novelId = fixture.entries[0]!.id;
    const chapter = { ...fixture.chapters[0]!, id: "chapter-148", order: 1 };
    const state = normalizeNovelLibraryState({
      ...fixture,
      chapters: [fixture.chapters[0], chapter],
      progress: [{ novelId, chapterId: chapter.id, locator: "scroll:chapter-148:0.850000", updatedAt: 10 }],
      history: [{ novelId, chapterId: "removed-chapter", locator: null, readAt: 20 }],
    }, SCOPE);

    expect(getNovelResumeChapter(state, novelId)?.id).toBe(chapter.id);
  });

  it("keeps the ids synced bookmarks and history have on the Core when normalized", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const normalized = normalizeNovelLibraryState({
      ...createState(),
      bookmarks: [
        { novelId, chapterId: "chapter:1", savedAt: 1, syncId: "novel-bookmark:phone" },
        { novelId, chapterId: "chapter:2", savedAt: 2 },
      ],
      history: [
        { novelId, chapterId: "chapter:1", readAt: 1, historyId: "novel.history::phone" },
        { novelId, chapterId: "chapter:2", readAt: 2 },
      ],
    }, SCOPE);

    expect(normalized.bookmarks[0].syncId).toBe("novel-bookmark:phone");
    expect(normalized.bookmarks[1]).not.toHaveProperty("syncId");
    expect(normalized.history[0].historyId).toBe("novel.history::phone");
    expect(normalized.history[1]).not.toHaveProperty("historyId");
  });

  it("toggles bookmarks and advances read state for a novel chapter", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const withBookmark = toggleNovelChapterBookmark(createState(), {
      novelId,
      chapterId: "chapter:1",
      chapterTitle: "Chapter 1",
    });
    expect(withBookmark.bookmarks).toHaveLength(1);

    const withoutBookmark = toggleNovelChapterBookmark(withBookmark, {
      novelId,
      chapterId: "chapter:1",
      chapterTitle: "Chapter 1",
    });
    expect(withoutBookmark.bookmarks).toHaveLength(0);

    const readState = markNovelChapterRead(createState(), {
      novelId,
      chapterId: "chapter:1",
      chapterTitle: "Chapter 1",
    });
    expect(readState.chapters[0]?.unread).toBe(false);
    expect(readState.progress[0]?.progressPercent).toBe(1);
    expect(readState.history[0]?.chapterId).toBe("chapter:1");
  });

  it("tracks partial chapter position without marking the chapter read", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const state = createState();
    state.chapters = [
      state.chapters[0]!,
      {
        ...state.chapters[0]!,
        id: "chapter:2",
        path: "/works/1/chapters/2",
        title: "Chapter 2",
        order: 1,
      },
    ];

    const partial = updateNovelReadingProgress(state, {
      novelId,
      chapterId: "chapter:1",
      chapterTitle: "Chapter 1",
      chapterProgress: 0.4,
      updatedAt: 10,
    });

    expect(partial.chapters[0]?.unread).toBe(true);
    expect(partial.progress[0]).toMatchObject({
      chapterId: "chapter:1",
      progressPercent: 0.2,
      locator: "scroll:chapter%3A1:0.400000",
      updatedAt: 10,
    });
    expect(partial.history[0]).toMatchObject({ chapterId: "chapter:1", locator: "scroll:chapter%3A1:0.400000" });
  });

  it("marks a novel chapter read at 95 percent and calculates overall position", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const state = createState();
    state.chapters = [
      state.chapters[0]!,
      {
        ...state.chapters[0]!,
        id: "chapter:2",
        path: "/works/1/chapters/2",
        title: "Chapter 2",
        order: 1,
      },
    ];

    const completed = updateNovelReadingProgress(state, {
      novelId,
      chapterId: "chapter:1",
      chapterTitle: "Chapter 1",
      chapterProgress: 0.95,
      updatedAt: 20,
    });

    expect(completed.chapters[0]?.unread).toBe(false);
    expect(completed.progress[0]?.progressPercent).toBe(0.5);
    expect(parseNovelScrollLocator(completed.progress[0]?.locator, "chapter:1")).toBe(1);

    const nextChapter = updateNovelReadingProgress(completed, {
      novelId,
      chapterId: "chapter:2",
      chapterTitle: "Chapter 2",
      chapterProgress: 0.4,
      updatedAt: 30,
    });
    expect(nextChapter.progress[0]?.progressPercent).toBe(0.7);

    const strict = updateNovelReadingProgress(state, { novelId, chapterId: "chapter:1", chapterTitle: "Chapter 1", chapterProgress: 0.95, markReadAt: 1, updatedAt: 40 });
    expect(strict.chapters[0]?.unread).not.toBe(false);
    const early = updateNovelReadingProgress(state, { novelId, chapterId: "chapter:1", chapterTitle: "Chapter 1", chapterProgress: 0.82, markReadAt: 0.8, updatedAt: 50 });
    expect(early.chapters[0]?.unread).toBe(false);
  });

  it("marks chapters read or unread by hand without touching reading progress", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const state = createState();
    state.chapters = [
      state.chapters[0]!,
      { ...state.chapters[0]!, id: "chapter:2", path: "/works/1/chapters/2", title: "Chapter 2", order: 1 },
    ];

    const read = setNovelChaptersRead(state, novelId, ["chapter:1", "chapter:2"], true);
    expect(read.chapters.map((chapter) => chapter.unread)).toEqual([false, false]);
    expect(read.progress).toEqual(state.progress);
    expect(read.history).toEqual(state.history);

    const unread = setNovelChaptersRead(read, novelId, ["chapter:2"], false);
    expect(unread.chapters.map((chapter) => chapter.unread)).toEqual([false, true]);
    expect(unread.progress).toEqual(state.progress);
    expect(setNovelChaptersRead(unread, novelId, ["chapter:2"], false)).toBe(unread);
    expect(setNovelChaptersRead(unread, "other-novel", ["chapter:2"], true)).toBe(unread);
  });

  it("starts a finished chapter over when it is marked unread, and records that for sync", () => {
    const novelId = createNovelLibraryId("archiveofourown", "/works/1");
    const finished = markNovelChapterRead(createState(), { novelId, chapterId: "chapter:1", chapterTitle: "Chapter 1" });
    expect(finished.chapters[0]?.resetAt).toBeUndefined();

    const unread = setNovelChaptersRead(finished, novelId, ["chapter:1"], false);
    expect(unread.chapters[0]).toMatchObject({ unread: true, progress: 0, resetAt: expect.any(Number) });
    expect(parseNovelScrollLocator(unread.progress[0]?.locator, "chapter:1")).toBe(0);
    expect(unread.history).toEqual(finished.history);

    // Saving, loading and refreshing the source keep the mark until the sync took it.
    expect(normalizeNovelLibraryState(unread, SCOPE).chapters[0]?.resetAt).toBe(unread.chapters[0]?.resetAt);
  });

  it("accepts legacy chapter-only locators", () => {
    expect(parseNovelScrollLocator("chapter:1", "chapter:1")).toBe(0);
    expect(parseNovelScrollLocator("chapter:2", "chapter:1")).toBeNull();
  });
});


describe("B4 strict synchronization refresh", () => {
  it("refuses read failures and corrupt state instead of acknowledging an empty library", async () => {
    (globalThis as any).window = { __TAURI_INTERNALS__: {} };
    invokeMock.mockReset();
    invokeMock.mockRejectedValueOnce(Error("read failed"));
    await expect(reloadNovelLibraryState(SCOPE, { strict: true })).rejects.toThrow("read failed");
    invokeMock.mockResolvedValueOnce("{broken");
    await expect(reloadNovelLibraryState(SCOPE, { strict: true })).rejects.toThrow();
  });
  it("hydrates the domain cache after a successful empty remote read", async () => {
    (globalThis as any).window = { __TAURI_INTERNALS__: {} };
    invokeMock.mockReset().mockResolvedValue(null);
    const value = await reloadNovelLibraryState(SCOPE, { strict: true });
    expect(peekNovelLibraryState(SCOPE)).toEqual(value);
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });
});
