import { describe, expect, it } from "vitest";
import type { BookEntry, BookProgress } from "../books/types";
import type { PersistedNovelLibraryEntry } from "../novels/domain";
import type { EpigraphNovelProgressEntry } from "../novels/snapshotNormalization";
import { orderBooksWall } from "./booksWallOrder";

const book = (id: string, title: string, createdAt: number) => ({ id, title, createdAt, author: null }) as unknown as BookEntry;
const novel = (id: string, title: string, addedAt: number) =>
  ({ id, title, addedAt, author: null, chapterCount: 10 }) as unknown as PersistedNovelLibraryEntry;

const none = {
  progressByBookId: new Map<string, BookProgress | undefined>(),
  progressByNovelId: new Map<string, EpigraphNovelProgressEntry | undefined>(),
};

describe("orderBooksWall", () => {
  it("puts a novel added last before older books", () => {
    expect(orderBooksWall({
      ...none, books: [book("b", "Birch", 20), book("a", "Ash", 10)], novels: [novel("n", "Cedar", 30), novel("m", "Dogwood", 15)],
      sortMode: "recentlyAdded", sortDir: "desc",
    })).toEqual(["novel-card:n", "book:b", "novel-card:m", "book:a"]);
  });

  it("runs titles A to Z across books and novels", () => {
    expect(orderBooksWall({
      ...none, books: [book("a", "Ash", 1), book("d", "Dogwood", 2)], novels: [novel("b", "Birch", 3), novel("e", "Elm", 4)],
      sortMode: "az", sortDir: "asc",
    })).toEqual(["book:a", "novel-card:b", "book:d", "novel-card:e"]);
  });

  it("mixes last reads of both kinds", () => {
    expect(orderBooksWall({
      books: [book("a", "Ash", 1), book("b", "Birch", 2)], novels: [novel("n", "Cedar", 3)],
      progressByBookId: new Map([["a", { lastReadAt: 50 } as BookProgress]]),
      progressByNovelId: new Map([["n", { updatedAt: 40 } as EpigraphNovelProgressEntry]]),
      sortMode: "recentlyRead", sortDir: "desc",
    })).toEqual(["book:a", "novel-card:n", "book:b"]);
  });
});
