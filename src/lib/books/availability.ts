import type { BookEntry } from "./types";

export function hasBookLocalAsset(book: Pick<BookEntry, "assetPath"> | null | undefined): boolean {
  return typeof book?.assetPath === "string" && book.assetPath.trim().length > 0;
}
