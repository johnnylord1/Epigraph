import { beforeEach, describe, expect, test } from "vitest";
import { addBookmark, getBookmark, removeBookmark, store } from "./state.svelte";

const entry = (chapterId: number, pageNumber: number, auto?: boolean) => ({
  mangaId: 1, mangaTitle: "The Lantern Keeper", thumbnailUrl: "", chapterId, chapterName: `Chapter ${chapterId}`, pageNumber, auto,
});

describe("bookmarks the user places and the ones reading leaves", () => {
  beforeEach(() => { store.bookmarks = []; });

  test("reading on never replaces a bookmark the user placed", () => {
    addBookmark(entry(5, 12));
    addBookmark(entry(5, 20, true));
    addBookmark(entry(6, 3, true));

    expect(getBookmark(5)?.pageNumber).toBe(12);
    expect(getBookmark(6)).toBeUndefined();
    expect(store.bookmarks.filter((bookmark) => bookmark.auto)).toHaveLength(1);
    expect(store.bookmarks.find((bookmark) => bookmark.auto)?.chapterId).toBe(6);
  });

  test("removing the user's bookmark keeps the place reading left", () => {
    addBookmark(entry(5, 12));
    addBookmark(entry(5, 20, true));
    removeBookmark(5);

    expect(getBookmark(5)).toBeUndefined();
    expect(store.bookmarks).toHaveLength(1);
  });

  test("one bookmark per chapter, several per work", () => {
    addBookmark(entry(5, 12));
    addBookmark(entry(5, 14));
    addBookmark(entry(8, 2));
    expect(store.bookmarks.map((bookmark) => [bookmark.chapterId, bookmark.pageNumber])).toEqual([[8, 2], [5, 14]]);
  });
});
