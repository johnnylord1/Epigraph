import type { LibrarySortDir } from "../../store/state.svelte";
import { getBookSectionCount } from "../books/summary";
import type { BookEntry, BookProgress } from "../books/types";
import type { PersistedNovelLibraryEntry } from "../novels/domain";
import type { EpigraphNovelProgressEntry } from "../novels/snapshotNormalization";
import type { BooksLibrarySortMode } from "./booksSection";
import { createBookLibraryCardId } from "./cardIdentity";
import { compareTitles } from "./titleOrder";

interface WallRow {
  cardId: string;
  title: string;
  author: string;
  addedAt: number;
  readAt: number;
  sections: number;
}

function compareRows(left: WallRow, right: WallRow, mode: BooksLibrarySortMode): number {
  switch (mode) {
    case "az":
      return compareTitles(left.title, right.title);
    case "author":
      return compareTitles(left.author, right.author) || compareTitles(left.title, right.title);
    case "recentlyAdded":
      return left.addedAt - right.addedAt;
    case "recentlyRead":
      return left.readAt - right.readAt;
    case "sectionCount":
      return left.sections - right.sections;
  }
}

/**
 * Card ids of the Books wall: file books and novels are sorted apart, and this joins the two
 * lists into the one order the sort label promises.
 */
export function orderBooksWall(input: {
  books: readonly BookEntry[];
  novels: readonly PersistedNovelLibraryEntry[];
  progressByBookId: ReadonlyMap<string, BookProgress | undefined>;
  progressByNovelId: ReadonlyMap<string, EpigraphNovelProgressEntry | undefined>;
  sortMode: BooksLibrarySortMode;
  sortDir: LibrarySortDir;
}): string[] {
  const books = input.books.map((book): WallRow => ({
    cardId: createBookLibraryCardId(book.id),
    title: book.title,
    author: book.author ?? "",
    addedAt: book.createdAt,
    readAt: input.progressByBookId.get(book.id)?.lastReadAt ?? 0,
    sections: getBookSectionCount(book),
  }));
  const novels = input.novels.map((novel): WallRow => ({
    cardId: `novel-card:${novel.id}`,
    title: novel.title,
    author: novel.author ?? "",
    addedAt: novel.addedAt,
    readAt: input.progressByNovelId.get(novel.id)?.updatedAt ?? 0,
    sections: novel.chapterCount,
  }));

  const ordered: string[] = [];
  let bookIndex = 0;
  let novelIndex = 0;
  while (bookIndex < books.length || novelIndex < novels.length) {
    const book = books[bookIndex];
    const novel = novels[novelIndex];
    const difference = book && novel ? compareRows(book, novel, input.sortMode) : book ? -1 : 1;
    const bookFirst = !book || !novel || difference === 0
      ? Boolean(book)
      : (input.sortDir === "asc" ? difference : -difference) < 0;
    if (bookFirst && book) {
      ordered.push(book.cardId);
      bookIndex += 1;
    } else if (novel) {
      ordered.push(novel.cardId);
      novelIndex += 1;
    }
  }
  return ordered;
}
