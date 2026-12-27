import type { BookEntry, BookProgress } from "../books/types";

// Only four books can survive the final merge with comics. Keep library order on
// equal timestamps, as the previous stable sort did, without resolving every cover.
export function recentBooks(books: readonly BookEntry[], progress: readonly BookProgress[]) {
  const top: { book: BookEntry; progress: BookProgress }[] = [];
  if (!books.length || !progress.length) return top;
  const byId = new Map<string, BookProgress>();
  for (const entry of progress) byId.set(entry.bookId, entry);
  for (const book of books) {
    const entry = byId.get(book.id);
    if (!entry?.lastReadAt || (top.length === 4 && entry.lastReadAt <= top[3].progress.lastReadAt)) continue;
    let index = top.length;
    while (index && top[index - 1].progress.lastReadAt < entry.lastReadAt) index--;
    top.splice(index, 0, { book, progress: entry });
    if (top.length > 4) top.pop();
  }
  return top;
}
