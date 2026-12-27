import { expect, test } from "vitest";
import type { BookEntry, BookProgress } from "../books/types";
import { recentBooks } from "./recentBooks";

const books = Array.from({ length: 8 }, (_, i) => ({ id: String(i) } as BookEntry));
const read = (id: number, lastReadAt: number): BookProgress => ({
  bookId: String(id), lastReadAt, progressPercent: 0.5, location: null, href: null,
});

test("keeps library order across ties at the four-work cutoff and ignores missing books", () => {
  const progress = [read(3, 8), read(2, 8), read(1, 8), read(0, 0), read(9, 99), read(4, 5), read(6, 9), read(7, 10)];
  expect(recentBooks(books, progress).map(({ book }) => book.id)).toEqual(["7", "6", "1", "2"]);
});

test("uses the last saved entry per book and skips unread or empty libraries", () => {
  const latest = read(1, 5);
  expect(recentBooks(books, [read(1, 9), read(2, 0), latest])).toEqual([{ book: books[1], progress: latest }]);
  expect(recentBooks(books, [])).toEqual([]);
  expect(recentBooks([], [latest])).toEqual([]);
});
