import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildCategoryMembers,
  flushLibrarySnapshots,
  librarySnapshotScopeKey,
  loadLibrarySnapshot,
  normalizeLibrarySnapshot,
  resolveLibrarySnapshotCategoryState,
  saveLibrarySnapshot,
} from "./snapshot";
import { hasLibrarySnapshot, LIBRARY_SNAPSHOT_KEY, pendingLibrarySnapshots } from "./snapshotPresence";
import type { Category, Manga } from "../types";

const manga: Manga = {
  id: 7,
  title: "A Library Title",
  thumbnailUrl: "/cover.jpg",
  inLibrary: true,
  chapterCount: 12,
  source: {
    id: "1",
    name: "demo",
    displayName: "Demo",
    lang: "en",
  },
};

const category: Category = {
  id: 3,
  name: "Reading",
  order: 1,
  default: false,
  includeInUpdate: "GLOBAL",
  includeInDownload: "GLOBAL",
  mangas: { nodes: [manga] },
};

describe("library snapshot", () => {
  const storage = new Map<string, string>();
  const main = { profileId: "main", serverUrl: "http://127.0.0.1:4567" };
  const other = { profileId: "test", serverUrl: "http://127.0.0.1:4667" };
  const stored = () => JSON.parse(storage.get(LIBRARY_SNAPSHOT_KEY) ?? "{}");

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    pendingLibrarySnapshots.clear();
    flushLibrarySnapshots();
  });

  beforeEach(() => {
    storage.clear();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
        clear: () => storage.clear(),
      },
    });
  });

  it("stores snapshots per profile and server", () => {
    saveLibrarySnapshot(
      { profileId: "main", serverUrl: "http://127.0.0.1:4567" },
      {
        mangas: [manga],
        categories: [category],
        categoryMembers: buildCategoryMembers([category]),
        trackingSummary: [{ tracker: "demo" }],
        updatedAt: 42,
      },
    );

    expect(loadLibrarySnapshot({ profileId: "main", serverUrl: "http://127.0.0.1:4567" })).toMatchObject({
      scopeKey: librarySnapshotScopeKey({ profileId: "main", serverUrl: "http://127.0.0.1:4567" }),
      updatedAt: 42,
      categoryMembers: { "3": [7] },
    });
    expect(loadLibrarySnapshot({ profileId: "test", serverUrl: "http://127.0.0.1:4667" })).toBeNull();
  });

  it("checks snapshot presence without loading the full snapshot model", () => {
    expect(hasLibrarySnapshot({ profileId: "main", serverUrl: "http://127.0.0.1:4567" })).toBe(false);

    saveLibrarySnapshot(
      { profileId: "main", serverUrl: "http://127.0.0.1:4567" },
      {
        mangas: [manga],
        categories: [],
        categoryMembers: {},
        trackingSummary: [],
      },
    );

    expect(hasLibrarySnapshot({ profileId: "main", serverUrl: "http://127.0.0.1:4567" })).toBe(true);
    expect(hasLibrarySnapshot({ profileId: "test", serverUrl: "http://127.0.0.1:4667" })).toBe(false);
  });

  it("keeps which source a work came from when that source is not installed", () => {
    const work = { ...manga, sourceId: "7537715367149829912", source: null };
    const snapshot = normalizeLibrarySnapshot({ version: 1, mangas: [work], categories: [] });
    expect(snapshot?.mangas[0]).toMatchObject({ sourceId: "7537715367149829912", source: null });
  });

  it("ignores invalid or empty snapshots", () => {
    expect(normalizeLibrarySnapshot({ version: 1, mangas: [], categories: [] })).toBeNull();
    expect(normalizeLibrarySnapshot({ mangas: [{ id: "nope" }], categories: [{ id: null }] })).toBeNull();
  });

  it("preserves folders when a transient category refresh returns no data", () => {
    const previous = saveLibrarySnapshot(
      { profileId: "main", serverUrl: "http://127.0.0.1:4567" },
      {
        mangas: [manga],
        categories: [category],
        categoryMembers: { "3": [7] },
        trackingSummary: [],
      },
    );

    expect(resolveLibrarySnapshotCategoryState(previous, [], {}, false)).toEqual({
      categories: previous.categories,
      categoryMembers: { "3": [7] },
    });
    expect(resolveLibrarySnapshotCategoryState(previous, [], {}, true)).toEqual({
      categories: [],
      categoryMembers: {},
    });
  });

  it("answers from memory at once and writes to storage later", () => {
    vi.useFakeTimers();
    saveLibrarySnapshot(main, { mangas: [manga], categories: [category], trackingSummary: [] });

    expect(storage.has(LIBRARY_SNAPSHOT_KEY)).toBe(false);
    expect(hasLibrarySnapshot(main)).toBe(true);
    expect(loadLibrarySnapshot(main)?.mangas).toEqual([manga]);

    vi.advanceTimersByTime(10_000);
    expect(Object.keys(stored())).toEqual([librarySnapshotScopeKey(main)]);
    expect(loadLibrarySnapshot(main)?.categoryMembers).toEqual({ "3": [7] });
  });

  it("keeps the other profiles already in storage", () => {
    saveLibrarySnapshot(other, { mangas: [manga], categories: [], trackingSummary: [] });
    flushLibrarySnapshots();
    saveLibrarySnapshot(main, { mangas: [manga], categories: [], trackingSummary: [] });
    flushLibrarySnapshots();

    expect(Object.keys(stored()).sort()).toEqual([librarySnapshotScopeKey(main), librarySnapshotScopeKey(other)].sort());
  });

  it("stores membership as ids, without a second copy of each work", () => {
    saveLibrarySnapshot(main, { mangas: [manga], categories: [category], trackingSummary: [] });
    flushLibrarySnapshots();

    const snapshot = stored()[librarySnapshotScopeKey(main)];
    expect(snapshot.categories[0]).not.toHaveProperty("mangas");
    expect(snapshot.categoryMembers).toEqual({ "3": [7] });
  });

  it("does not write again when nothing changed", () => {
    const mangas = [manga];
    const trackingSummary: unknown[] = [];
    const first = saveLibrarySnapshot(main, { mangas, categories: [category], trackingSummary });
    flushLibrarySnapshots();

    expect(saveLibrarySnapshot(main, { mangas, categories: [{ ...category }], trackingSummary })).toBe(first);
    expect(pendingLibrarySnapshots.size).toBe(0);

    saveLibrarySnapshot(main, { mangas, categories: [{ ...category, name: "Later" }], trackingSummary });
    expect(pendingLibrarySnapshots.size).toBe(1);
  });

  it("reads storage again when its text changed", () => {
    saveLibrarySnapshot(main, { mangas: [manga], categories: [], trackingSummary: [] });
    flushLibrarySnapshots();
    storage.set(LIBRARY_SNAPSHOT_KEY, JSON.stringify(stored()).replace("A Library Title", "Renamed"));
    expect(loadLibrarySnapshot(main)?.mangas[0].title).toBe("Renamed");

    storage.clear();
    expect(loadLibrarySnapshot(main)).toBeNull();
  });

  it("survives a full or blocked storage", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    saveLibrarySnapshot(main, { mangas: [manga], categories: [], trackingSummary: [] });
    localStorage.setItem = () => { throw new Error("quota"); };
    expect(() => flushLibrarySnapshots()).not.toThrow();
  });

  it("keeps the library dates the sorts need", () => {
    const dated: Manga = {
      ...manga,
      inLibraryAt: "1676252738",
      chaptersLastFetchedAt: "0",
      latestFetchedChapter: { fetchedAt: "1700000000" },
      latestUploadedChapter: { uploadDate: "1787965269000" },
      lastReadChapter: null,
    };
    const snapshot = normalizeLibrarySnapshot({ scopeKey: "k", mangas: [dated], categories: [], updatedAt: 1 });

    expect(snapshot?.mangas[0]).toMatchObject({
      inLibraryAt: "1676252738",
      chaptersLastFetchedAt: null,
      latestFetchedChapter: { fetchedAt: "1700000000" },
      latestUploadedChapter: { uploadDate: "1787965269000" },
      lastReadChapter: null,
    });
  });
});
