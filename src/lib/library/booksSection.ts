import { createBookLibraryCardId } from "./cardIdentity";
import { translate } from "../i18n/runtime";
import type {
  BooksLibraryActions,
  BooksSectionVM,
  BooksStatusFilterId,
  BooksTypeFilterId,
  BooksTypeOptionVM,
  LibraryCardVM,
  LibraryFilterOptionVM,
  LibrarySectionKind,
  LibrarySortOptionVM,
} from "./contracts";
import {
  BOOKS_ALL_CATEGORY_ID,
  buildBooksCategoryCollections,
  filterBookIdsByCategory,
} from "./domainCategories";
import { hasBookLocalAsset } from "../books/availability";
import { presentBookWithCoverSrc } from "../books/presentation";
import { getBookSectionCount } from "../books/summary";
import type { BookEntry, BookProgress } from "../books/types";
import { isBookFinished, isBookInProgress } from "../books/progress";
import type {
  BooksCategory,
  BooksLibraryStatusFilter,
  BooksLibraryTypeFilter,
  LibrarySortDir,
} from "../../store/state.svelte";

export type BooksLibrarySortMode = "az" | "author" | "recentlyAdded" | "recentlyRead" | "sectionCount";

export interface BuildBooksSectionInput {
  librarySection: LibrarySectionKind;
  profileLabel?: string | null;
  books: BookEntry[];
  sourceCount?: number;
  progressByBookId: ReadonlyMap<string, BookProgress | undefined>;
  coverSrcByBookId?: ReadonlyMap<string, string | null>;
  categories: BooksCategory[];
  categoryAssignments: Record<string, string[]>;
  activeCategoryId: string | null;
  defaultCategoryId?: string | null;
  hiddenCategoryIds?: readonly string[];
  typeFilter: BooksLibraryTypeFilter;
  search: string;
  sortMode: BooksLibrarySortMode;
  sortDir: LibrarySortDir;
  statusFilter: BooksLibraryStatusFilter;
  loading: boolean;
  error: string | null;
  importing?: boolean;
  dropActive?: boolean;
  buildCards?: boolean;
}

export interface BooksSectionState {
  typeCounts: Record<BooksTypeFilterId, number>;
  filteredBooks: BookEntry[];
  vm: BooksSectionVM;
}

export const BOOKS_SORT_OPTIONS: LibrarySortOptionVM[] = [
  { id: "az", label: "A-Z" },
  { id: "author", label: "Author" },
  { id: "recentlyAdded", label: "Recently added" },
  { id: "recentlyRead", label: "Recently read" },
  { id: "sectionCount", label: "Chapter count" },
];

export const BOOKS_FILTER_OPTIONS: LibraryFilterOptionVM[] = [
  { id: "all", label: "All books" },
  { id: "unopened", label: "Unopened" },
  { id: "in_progress", label: "In progress" },
  { id: "finished", label: "Finished" },
];

function buildSectionTabs(librarySection: LibrarySectionKind) {
  return [
    { id: "comics" as const, label: "Comics", icon: "stack" as const, active: librarySection === "comics" },
    { id: "books" as const, label: "Books", icon: "book" as const, active: librarySection === "books" },
  ];
}

function buildStatusFilteredBooks(
  books: BookEntry[],
  progressByBookId: ReadonlyMap<string, BookProgress | undefined>,
  statusFilter: BooksLibraryStatusFilter,
): BookEntry[] {
  if (statusFilter === "all") return books;

  return books.filter((book) => {
    const progress = progressByBookId.get(book.id);
    const pct = progress?.progressPercent ?? 0;
    switch (statusFilter) {
      case "unopened":
        return !isBookOpened(progress);
      case "in_progress":
        return isBookOpened(progress) && !isBookFinished({ progressPercent: pct });
      case "finished":
        return isBookFinished({ progressPercent: pct });
      default:
        return true;
    }
  });
}

function buildTypeCounts(
  categoryScopedBooks: BookEntry[],
  sourceCount = 0,
): Record<BooksTypeFilterId, number> {
  const epub = categoryScopedBooks.filter((book) => book.subtype === "epub").length;
  const pdf = categoryScopedBooks.filter((book) => book.subtype === "pdf").length;
  return {
    all: categoryScopedBooks.length + sourceCount,
    epub,
    pdf,
    sources: sourceCount,
  };
}

function buildTypeOptions(
  activeType: BooksLibraryTypeFilter,
  typeCounts: Record<BooksTypeFilterId, number>,
): BooksTypeOptionVM[] {
  return [
    { id: "all", label: "All", count: typeCounts.all, active: activeType === "all" },
    { id: "epub", label: "EPUB", count: typeCounts.epub, active: activeType === "epub" },
    { id: "pdf", label: "PDF", count: typeCounts.pdf, active: activeType === "pdf" },
    { id: "sources", label: "Sources", count: typeCounts.sources, active: activeType === "sources" },
  ];
}

function buildTypeFilteredBooks(
  books: BookEntry[],
  typeFilter: BooksLibraryTypeFilter,
): BookEntry[] {
  if (typeFilter === "all") return books;
  if (typeFilter === "sources") return [];
  return books.filter((book) => book.subtype === typeFilter);
}

function buildSearchFilteredBooks(books: BookEntry[], search: string): BookEntry[] {
  const query = search.trim().toLowerCase();
  if (!query) return books;

  return books.filter((book) => {
    const title = book.title.toLowerCase();
    const author = book.author?.toLowerCase() ?? "";
    return title.includes(query) || author.includes(query);
  });
}

function getBookChapterCount(book: BookEntry): number {
  const sectionCount = getBookSectionCount(book);
  if (sectionCount > 0) return sectionCount;
  return book.subtype === "pdf" && typeof book.pageCount === "number" && book.pageCount > 0 ? 1 : 0;
}

function getBookReadChapterCount(book: BookEntry, progress: BookProgress | null | undefined): number {
  const chapterCount = getBookChapterCount(book);
  if (chapterCount <= 0) return 0;
  if (isBookFinished(progress)) return chapterCount;
  // Only chapters wholly behind the reader count; a PDF is one chapter, so page 2 of 3 is not done.
  const pct = Math.max(0, Math.min(1, progress?.progressPercent ?? 0));
  return Math.max(0, Math.min(chapterCount - 1, Math.floor(pct * chapterCount)));
}

/** A book opened at its first page has no percent yet, but it has been read. */
function isBookOpened(progress: BookProgress | null | undefined): boolean {
  return isBookInProgress(progress) || isBookFinished(progress) || (progress?.lastReadAt ?? 0) > 0;
}

function buildBookWorkStatus(hasLocalAsset: boolean, isReadFinished: boolean, hasStarted: boolean): string {
  if (!hasLocalAsset) return "Missing file";
  if (isReadFinished) return "Finished";
  return hasStarted ? "In progress" : "Not started";
}

function formatBookFileSource(book: BookEntry): string {
  return book.subtype.toUpperCase();
}

function sortBooks(
  books: BookEntry[],
  progressByBookId: ReadonlyMap<string, BookProgress | undefined>,
  sortMode: BooksLibrarySortMode,
  sortDir: LibrarySortDir,
): BookEntry[] {
  return [...books].sort((left, right) => {
    const leftProgress = progressByBookId.get(left.id);
    const rightProgress = progressByBookId.get(right.id);
    let cmp = 0;

    switch (sortMode) {
      case "az":
        cmp = left.title.localeCompare(right.title, undefined, { sensitivity: "base" });
        break;
      case "author":
        cmp = (left.author ?? "").localeCompare(right.author ?? "", undefined, { sensitivity: "base" });
        if (cmp === 0) {
          cmp = left.title.localeCompare(right.title, undefined, { sensitivity: "base" });
        }
        break;
      case "recentlyAdded":
        cmp = left.createdAt - right.createdAt;
        break;
      case "recentlyRead":
        cmp = (leftProgress?.lastReadAt ?? 0) - (rightProgress?.lastReadAt ?? 0);
        break;
      case "sectionCount":
        cmp = getBookSectionCount(left) - getBookSectionCount(right);
        break;
    }

    return sortDir === "asc" ? cmp : -cmp;
  });
}

/** What a file book's caption says about reading: how far, done, or nothing before it is opened. */
export function buildBookReadingMark(progress: BookProgress | null | undefined): LibraryCardVM["readingMark"] {
  if (isBookFinished(progress)) return { label: translate("library.filter.read"), done: true };
  if (!isBookInProgress(progress)) return null;
  return { label: `${Math.max(1, Math.round((progress?.progressPercent ?? 0) * 100))}%`, done: false };
}

function buildBooksEmptyMessage(
  input: BuildBooksSectionInput,
  filteredBooks: BookEntry[],
): string {
  if (input.typeFilter === "sources" && input.books.length >= 0) {
    return translate("library.empty.booksSources");
  }
  if (input.books.length === 0 && (input.sourceCount ?? 0) === 0) {
    return translate("library.empty.booksImport");
  }
  if (filteredBooks.length === 0) {
    return translate("library.empty.booksFiltered");
  }
  return "";
}

function buildCategoryScopedBooks(input: BuildBooksSectionInput): BookEntry[] {
  const ids = filterBookIdsByCategory(
    input.books.map((book) => book.id),
    input.activeCategoryId,
    input.categoryAssignments,
  );
  const allowedIds = new Set(ids);
  return input.activeCategoryId ? input.books.filter((book) => allowedIds.has(book.id)) : [...input.books];
}

export function buildFilteredBooks(input: BuildBooksSectionInput): BookEntry[] {
  const categoryScoped = buildCategoryScopedBooks(input);
  const typeFiltered = buildTypeFilteredBooks(categoryScoped, input.typeFilter);
  const statusFiltered = buildStatusFilteredBooks(typeFiltered, input.progressByBookId, input.statusFilter);
  const searched = buildSearchFilteredBooks(statusFiltered, input.search);
  return sortBooks(searched, input.progressByBookId, input.sortMode, input.sortDir);
}

export function buildBooksSectionState(input: BuildBooksSectionInput): BooksSectionState {
  const categoryScopedBooks = buildCategoryScopedBooks(input);
  const typeCounts = buildTypeCounts(categoryScopedBooks, input.sourceCount ?? 0);
  const filteredBooks = buildFilteredBooks(input);
  const coverSrcByBookId = input.coverSrcByBookId ?? new Map<string, string | null>();

  const vm: BooksSectionVM = {
    kind: "books",
    sectionTabs: buildSectionTabs(input.librarySection),
    collections: buildBooksCategoryCollections(
      input.categories,
      input.categoryAssignments,
      input.activeCategoryId,
      input.books.length,
      input.defaultCategoryId ?? null,
      input.hiddenCategoryIds ?? [],
    ),
    typeOptions: buildTypeOptions(input.typeFilter, typeCounts),
    activeCategoryId: input.activeCategoryId,
    activeType: input.typeFilter,
    activeStatus: input.statusFilter,
    toolbar: {
      searchValue: input.search,
      searchPlaceholder: "Search books",
      sortMode: input.sortMode,
      sortDir: input.sortDir,
      sortOptions: BOOKS_SORT_OPTIONS,
      filterValue: input.statusFilter,
      filterOptions: BOOKS_FILTER_OPTIONS,
    },
    loading: input.loading,
    error: input.error,
    emptyMessage: buildBooksEmptyMessage(input, filteredBooks),
    cards: input.buildCards === false
      ? []
      : filteredBooks.map((book) => {
          const progress = input.progressByBookId.get(book.id);
          const coverSrc = coverSrcByBookId.get(book.id) ?? null;
          const presented = presentBookWithCoverSrc(book, progress, coverSrc);
          const hasLocalAsset = hasBookLocalAsset(book);
          const chapterCount = getBookChapterCount(book);
          const readCount = getBookReadChapterCount(book, progress);
          const unreadCount = Math.max(0, chapterCount - readCount);
          const badges = !hasLocalAsset
            ? [{ kind: "status" as const, label: "Missing file" }]
            : [];
          const metaChips = [buildBookWorkStatus(hasLocalAsset, readCount >= chapterCount && chapterCount > 0, isBookOpened(progress))];
          if (!hasLocalAsset) metaChips.push("Metadata only");

          return {
            id: createBookLibraryCardId(book.id),
            readingMark: buildBookReadingMark(progress),
            title: presented.title,
            // Caption "Mirela Duarte · EPUB": the author, then the file type as the quiet source part.
            subtitle: book.author?.trim() || formatBookFileSource(book),
            coverSrc: presented.coverSrc,
            coverFit: "cover" as const,
            badges,
            metaChips,
            progress: presented.showProgress
              ? {
                  primaryLabel: String(readCount),
                  secondaryLabel: chapterCount > 0 ? translate("library.card.ofChapters", { count: chapterCount }) : undefined,
                  percent: chapterCount > 0 ? Math.max(0, Math.min(1, readCount / chapterCount)) : presented.readPercent,
                }
              : null,
            selectable: false,
            selected: false,
            disabled: !hasLocalAsset,
            sourceMetricBanner: {
              flagLabel: "",
              downloadedCount: 0,
              newCount: unreadCount,
              sourceName: book.author?.trim() ? formatBookFileSource(book) : null,
            },
          };
        }),
    dragDropEnabled: input.typeFilter !== "sources",
    importing: input.importing ?? false,
    dropActive: input.dropActive ?? false,
  };

  return {
    typeCounts,
    filteredBooks,
    vm,
  };
}

export function buildBooksSectionVM(input: BuildBooksSectionInput): BooksSectionVM {
  return buildBooksSectionState(input).vm;
}

export function normalizeBooksCategorySelection(collectionId: string): string | null {
  return collectionId === BOOKS_ALL_CATEGORY_ID ? null : collectionId;
}

export type BooksStandardCollection = "saved" | "downloaded" | "finished";

export function isBooksStandardCollectionActive(
  activeFilter: BooksStandardCollection,
  activeCategoryId: string | null,
  filter: BooksStandardCollection,
): boolean {
  return activeCategoryId === null && activeFilter === filter;
}

export function selectBooksCategoryCollection(categoryId: string | null): {
  activeCategoryId: string | null;
  activeStandardFilter: BooksStandardCollection;
} {
  return { activeCategoryId: categoryId, activeStandardFilter: "saved" };
}

export function selectBooksStandardCollection(filter: BooksStandardCollection): {
  activeCategoryId: null;
  activeStandardFilter: BooksStandardCollection;
} {
  return { activeCategoryId: null, activeStandardFilter: filter };
}

export function createBooksLibraryActions(actions: BooksLibraryActions): BooksLibraryActions {
  return actions;
}
