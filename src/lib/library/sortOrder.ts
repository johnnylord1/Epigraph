export type SortDirection = "asc" | "desc";

/** A sort starts in the direction people expect from it: titles A to Z, counts and dates highest first. */
export function naturalSortDir(mode: string): SortDirection {
  return mode === "az" || mode === "author" ? "asc" : "desc";
}

/** The two names of a sort's directions, natural one first, so the order reads as words instead of an arrow. */
export function sortOrderLabelKeys(mode: string): { natural: string; reversed: string } {
  if (mode === "az" || mode === "author") return { natural: "library.sort.aToZ", reversed: "library.sort.zToA" };
  if (mode === "unreadCount" || mode === "totalChapters" || mode === "sectionCount") {
    return { natural: "library.sort.mostFirst", reversed: "library.sort.fewestFirst" };
  }
  return { natural: "chapter_list_newest_first", reversed: "chapter_list_oldest_first" };
}
