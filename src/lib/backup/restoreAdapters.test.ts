import { describe, expect, it, vi } from "vitest";
import { createNovelRestoreAdapter, preserveNovelCategoriesForBooksRestore } from "./restoreAdapters";
import { mergeNovelCategories } from "./novelsStateBridge";
import type { RestoredEpigraphNovelsSnapshot } from "./novelsBackup";
import type { PersistedNovelLibraryState } from "../novels/domain";
import { loadNovelLibraryStateForRestore, resetNovelLibraryStateCacheForTests, saveNovelLibraryState } from "../novels/libraryState";
import type { BooksCategory } from "../../store/state.svelte";

const { fixtureInvoke } = vi.hoisted(() => ({ fixtureInvoke: vi.fn() }));
vi.mock("../tauri/invoke", () => ({ invoke: fixtureInvoke }));

describe("production Novel adapter contract", () => {
  it("preserves empty destination categories when Books follows Novel restore", () => {
    const next = preserveNovelCategoriesForBooksRestore({ categories: [{ id: "empty", name: "To discover", order: 0 }], assignments: {} },
      { booksCategories: [] as BooksCategory[], booksCategoryAssignments: {} }, []);
    expect(next.booksCategories.map(category => category.name)).toEqual(["To discover"]);
  });
  it("a later Books restore preserves restored Novel memberships even when category IDs collide", () => {
    const current = { categories: [{ id: "4", name: "Novel favorites", order: 0 }], assignments: { destination: ["4"] } };
    const restored: { booksCategories: BooksCategory[]; booksCategoryAssignments: Record<string, string[]> } = { booksCategories: [{ id: "4", name: "Books", order: 0 }], booksCategoryAssignments: { book: ["4"] } };
    const next = preserveNovelCategoriesForBooksRestore(current, restored, ["destination"]);
    const novelCategory = next.booksCategories.find(category => category.name === "Novel favorites")!;
    expect(novelCategory.id).not.toBe("4");
    expect(next.booksCategoryAssignments.destination).toEqual([novelCategory.id]);
    expect(next.booksCategoryAssignments.book).toEqual(["4"]);
    const retry = preserveNovelCategoriesForBooksRestore({ categories: next.booksCategories, assignments: next.booksCategoryAssignments }, next, ["destination"]);
    expect(retry).toEqual(next);
  });
  it("awaits category persistence using the destination Novel ID after the library commit", async () => {
    const events: string[] = [];
    const source = { pluginId: "provider", sourceId: "provider", repositoryUrl: null };
    const entry = { id: "destination", title: "Novel", path: "/novel", source, tags: [], addedAt: 1, updatedAt: 1 };
    const state = { version: 1, scopeKey: "test", entries: [entry], chapters: [], progress: [], bookmarks: [], history: [], updatedAtMs: 1 };
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const adapter = createNovelRestoreAdapter({
      prepareReader: async () => ({ ok: true }), validateTarget: () => {}, load: async () => state as any,
      save: async () => { events.push("library"); },
      saveCategories: async (_categories, ids) => {
        expect(ids.get("backup-id")).toBe("destination");
        events.push("categories"); await pending;
      },
    });
    let completed = false;
    const run = adapter.restore({ ...state, entries: [{ ...entry, id: "backup-id" }], categories: [{ id: "4", name: "Favorites", order: 0, novelIds: ["backup-id"] }] } as any).then(() => { completed = true; });
    await vi.waitFor(() => expect(events).toEqual(["library", "categories"]));
    expect(completed).toBe(false);
    finish(); await run;
  });
  it("rehydrates a committed Novel library and repairs only missing category content after interruption", async () => {
    const scope = { profileId: "test" };
    let libraryOnDisk: string | null = null;
    const mountIpc = () => fixtureInvoke.mockReset().mockImplementation(async (command: string, args: { profileId: string; contents?: string }) => {
      expect(args.profileId).toBe(scope.profileId);
      if (command === "read_novel_library_state") return libraryOnDisk;
      if (command === "write_novel_library_state" && typeof args.contents === "string") {
        libraryOnDisk = args.contents;
        return "fixture.sqlite3";
      }
      throw Error("Unexpected fixture IPC");
    });
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    mountIpc();
    const provider = { pluginId: "fixture", sourceId: "fixture", repositoryUrl: null };
    const entry = { id: "local-novel", title: "Paper Observatory", path: "/observatory", source: provider, tags: [], addedAt: 1, updatedAt: 1, chapterCount: 1, author: null, coverUrl: null, status: null, description: null };
    const chapter = { id: "local-chapter", novelId: entry.id, path: "/arrival", title: "Arrival", order: 0, releaseTime: null, unread: false };
    const current: PersistedNovelLibraryState = {
      version: 1, scopeKey: "profile:test", updatedAtMs: 200, entries: [entry], chapters: [chapter],
      progress: [{ novelId: entry.id, chapterId: chapter.id, progressPercent: 0.7, locator: "scroll:local-chapter:0.700000", updatedAt: 200 }],
      bookmarks: [], history: [],
    };
    const backup: RestoredEpigraphNovelsSnapshot = {
      entries: [{ ...entry, id: "backup-novel" }, { ...entry, id: "backup-new", title: "Ink and Sundials", path: "/sundials" }],
      chapters: [{ ...chapter, id: "backup-chapter", novelId: "backup-novel", unread: true }],
      progress: [{ novelId: "backup-novel", chapterId: "backup-chapter", progressPercent: 0.2, locator: "backup-chapter", updatedAt: 100 }],
      categories: [{ id: "backup-folder", name: "Revisit", order: 0, novelIds: ["backup-novel", "backup-new"] }],
      bookmarks: [], history: [], exportMode: "metadata-only", classifications: [], issues: [],
      summary: { totalEntries: 2, restoredUsableCount: 0, restoredNeedsRepositoryCount: 0, restoredNeedsPluginCount: 0, restoredMetadataOnlyCount: 2 },
    };
    const originalFolders = { categories: [{ id: "reading", name: "Reading", order: 0 }], assignments: { "unrelated-book": ["reading"] } };
    let foldersOnDisk = JSON.stringify(originalFolders);
    const adapter = (saveCategories: Parameters<typeof createNovelRestoreAdapter>[0]["saveCategories"]) => createNovelRestoreAdapter({
      prepareReader: async () => ({ ok: true }),
      validateTarget: () => {},
      load: () => loadNovelLibraryStateForRestore(scope),
      save: state => saveNovelLibraryState(state, scope),
      saveCategories,
    });
    const content = ({ updatedAtMs: _savedAt, ...state }: PersistedNovelLibraryState) => state;

    try {
      await saveNovelLibraryState(current, scope);
      await expect(adapter(async () => { throw Error("fixture interrupted before category write"); }).restore(backup)).rejects.toThrow("fixture interrupted");
      const committed = await loadNovelLibraryStateForRestore(scope);
      expect(committed.entries.map(novel => novel.title)).toEqual(["Paper Observatory", "Ink and Sundials"]);
      const restoredId = committed.entries[1].id;
      expect(committed.progress[0]).toMatchObject({ novelId: entry.id, chapterId: chapter.id, progressPercent: 0.7, updatedAt: 200 });
      expect(foldersOnDisk).toBe(JSON.stringify(originalFolders));

      // New in-memory caches and a new adapter get only the serialized destination state.
      resetNovelLibraryStateCacheForTests();
      mountIpc();
      const replay = adapter(async (backupCategories, novelIdMap) => {
        const folders = JSON.parse(foldersOnDisk) as typeof originalFolders;
        const merged = mergeNovelCategories({ ...folders, backupCategories, novelIdMap });
        expect(merged.warnings).toEqual([]);
        foldersOnDisk = JSON.stringify({ categories: merged.categories, assignments: merged.assignments });
      });
      await replay.restore(backup);

      expect(content(await loadNovelLibraryStateForRestore(scope))).toEqual(content(committed));
      const repaired = JSON.parse(foldersOnDisk) as { categories: BooksCategory[]; assignments: Record<string, string[]> };
      const revisit = repaired.categories.find(category => category.name === "Revisit");
      expect(revisit).toBeDefined();
      expect(repaired.assignments).toEqual({ "unrelated-book": ["reading"], [entry.id]: [revisit!.id], [restoredId]: [revisit!.id] });
      await replay.restore(backup);
      expect(JSON.parse(foldersOnDisk)).toEqual(repaired);
      expect(content(await loadNovelLibraryStateForRestore(scope))).toEqual(content(committed));
    } finally {
      resetNovelLibraryStateCacheForTests();
      fixtureInvoke.mockReset();
      vi.unstubAllGlobals();
    }
  });
  it("refuses before reading or mutation when reader preparation fails", async () => {
    const load = vi.fn(), save = vi.fn();
    const adapter = createNovelRestoreAdapter({ prepareReader: async () => ({ ok: false, code: "RESTORE_REFUSED_READER_NOT_FLUSHED", reason: "timeout" }), validateTarget: () => {}, load, save });
    await expect(adapter.restore({} as any)).rejects.toThrow("RESTORE_REFUSED_READER_NOT_FLUSHED");
    expect(load).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled();
  });
  it("waits for reader preparation and commit acknowledgement in order", async () => {
    const events: string[] = [];
    let prepare!: () => void, commit!: () => void;
    const barrier = new Promise<void>(resolve => { prepare = resolve; });
    const persistence = new Promise<void>(resolve => { commit = resolve; });
    const state = { version: 1, scopeKey: "test", updatedAtMs: 1, entries: [], chapters: [], progress: [], bookmarks: [], history: [] };
    const adapter = createNovelRestoreAdapter({
      prepareReader: async () => { await barrier; events.push("prepared"); return { ok: true }; },
      validateTarget: () => {}, load: async () => { events.push("load"); return state as any; },
      save: async () => { events.push("save"); await persistence; events.push("persisted"); },
    });
    const result = adapter.restore({ ...state } as any).then(value => { events.push("done"); return value; });
    expect(events).toEqual([]); prepare();
    await vi.waitFor(() => expect(events).toEqual(["prepared", "load", "save"]));
    commit(); await result;
    expect(events).toEqual(["prepared", "load", "save", "persisted", "done"]);
  });
  it("checks frozen target again after the asynchronous reader barrier", async () => {
    let changed = false;
    const save = vi.fn();
    const adapter = createNovelRestoreAdapter({ prepareReader: async () => { changed = true; return { ok: true }; }, validateTarget: () => { if (changed) throw Error("RESTORE_TARGET_CHANGED"); }, load: vi.fn(), save });
    await expect(adapter.restore({} as any)).rejects.toThrow("RESTORE_TARGET_CHANGED");
    expect(save).not.toHaveBeenCalled();
  });
});
