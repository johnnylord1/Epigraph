import { describe, expect, test } from "vitest";
import { sameSnapshotData, store } from "./state.svelte";

describe("library snapshot writes", () => {
  test("compares snapshot data by value", () => {
    expect(sameSnapshotData([{ id: 1, tags: ["a"] }], [{ id: 1, tags: ["a"] }])).toBe(true);
    expect(sameSnapshotData([{ id: 1, tags: ["a"] }], [{ id: 1, tags: ["b"] }])).toBe(false);
    expect(sameSnapshotData([{ id: 1 }], [{ id: 1, title: undefined }])).toBe(false);
    expect(sameSnapshotData([{ id: 1 }], [{ id: 1 }, { id: 2 }])).toBe(false);
    expect(sameSnapshotData({ at: new Date(1) }, { at: new Date(1) })).toBe(false);
  });

  test("publishes the catalog without wrapping every comic and replaces changed detail rows", () => {
    const rows = [{ id: 7, title: "Original", thumbnailUrl: "", inLibrary: true }];
    store.setLibraryMangaSnapshot(rows);
    expect(store.libraryMangaSnapshot[0]).toBe(rows[0]);
    store.syncLibraryMangaFromDetail({ ...rows[0], title: "Updated" });
    expect(store.libraryMangaSnapshot).not.toBe(rows);
    expect(rows[0].title).toBe("Original");
    expect(store.libraryMangaSnapshot[0]?.title).toBe("Updated");
  });

  test("keeps the current snapshot when a reload brings back the same manga", () => {
    store.setLibraryMangaSnapshot([{ id: 7, title: "Same", thumbnailUrl: "" } as never]);
    const current = store.libraryMangaSnapshot;

    store.setLibraryMangaSnapshot([{ id: 7, title: "Same", thumbnailUrl: "" } as never]);
    expect(store.libraryMangaSnapshot).toBe(current);

    store.setLibraryMangaSnapshot([{ id: 7, title: "Renamed", thumbnailUrl: "" } as never]);
    expect(store.libraryMangaSnapshot).not.toBe(current);
    expect(store.libraryMangaSnapshot[0]?.title).toBe("Renamed");
  });
});
