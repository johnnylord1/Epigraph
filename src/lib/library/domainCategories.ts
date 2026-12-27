import type { BooksCategory } from "../../store/state.svelte";
import { normalizeBooksCategoryUpdateRule } from "./bookUpdateExclusions";
import type { LibraryCollectionVM } from "./contracts";

export {
  getBooksUpdateExcludedBookIds,
  normalizeBooksCategoryUpdateRule,
} from "./bookUpdateExclusions";

export type LibraryCategoryDomain = "comics" | "books";

export const BOOKS_ALL_CATEGORY_ID = "all";

export interface BooksCategoryMutationResult {
  categories: BooksCategory[];
  assignments: Record<string, string[]>;
}

export function sortBooksCategories(categories: BooksCategory[]): BooksCategory[] {
  return [...categories].sort((left, right) => {
    if (left.order !== right.order) return left.order - right.order;
    return left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
  });
}

export function normalizeBooksCategoryAssignments(
  assignments: Record<string, string[]>,
  validCategoryIds: Iterable<string>,
): Record<string, string[]> {
  const valid = new Set(validCategoryIds);
  return Object.fromEntries(
    Object.entries(assignments).map(([bookId, ids]) => [
      bookId,
      [...new Set((ids ?? []).filter((id) => valid.has(id)))],
    ]),
  );
}

/** Count each assigned book once per shelf, including older profiles with duplicate links. */
export function countBooksByCategory(assignments: Record<string, string[]>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const ids of Object.values(assignments)) {
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (ids.indexOf(id) === i) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

export function isBookAssignedToCategory(
  bookId: string,
  categoryId: string,
  assignments: Record<string, string[]>,
): boolean {
  return (assignments[bookId] ?? []).includes(categoryId);
}

export function filterBookIdsByCategory(
  bookIds: string[],
  activeCategoryId: string | null,
  assignments: Record<string, string[]>,
): string[] {
  if (!activeCategoryId) return bookIds;
  return bookIds.filter((bookId) => isBookAssignedToCategory(bookId, activeCategoryId, assignments));
}

export function toggleBookCategoryAssignment(
  assignments: Record<string, string[]>,
  bookId: string,
  categoryId: string,
): Record<string, string[]> {
  const current = new Set(assignments[bookId] ?? []);
  if (current.has(categoryId)) current.delete(categoryId);
  else current.add(categoryId);

  return {
    ...assignments,
    [bookId]: [...current],
  };
}

export function createBooksCategory(
  categories: BooksCategory[],
  name: string,
): BooksCategory {
  const trimmed = name.trim();
  const order = (sortBooksCategories(categories).at(-1)?.order ?? 0) + 1;
  return {
    id: `books-category:${crypto.randomUUID()}`,
    name: trimmed,
    order,
    includeInUpdate: "UNSET",
  };
}

export function renameBooksCategory(
  categories: BooksCategory[],
  categoryId: string,
  name: string,
): BooksCategory[] {
  return sortBooksCategories(
    categories.map((category) =>
      category.id === categoryId ? { ...category, name: name.trim() } : category,
    ),
  );
}

export function toggleBooksCategoryUpdateRule(
  categories: BooksCategory[],
  categoryId: string,
): BooksCategory[] {
  return sortBooksCategories(
    categories.map((category) =>
      category.id === categoryId
        ? {
            ...category,
            includeInUpdate: normalizeBooksCategoryUpdateRule(category.includeInUpdate) === "EXCLUDE"
              ? "UNSET"
              : "EXCLUDE",
          }
        : category,
    ),
  );
}

export function deleteBooksCategory(
  categories: BooksCategory[],
  assignments: Record<string, string[]>,
  categoryId: string,
): BooksCategoryMutationResult {
  const nextCategories = sortBooksCategories(
    categories.filter((category) => category.id !== categoryId)
      .map((category, index) => ({ ...category, order: index + 1 })),
  );

  const nextAssignments = Object.fromEntries(
    Object.entries(assignments).map(([bookId, ids]) => [
      bookId,
      ids.filter((id) => id !== categoryId),
    ]),
  );

  return {
    categories: nextCategories,
    assignments: nextAssignments,
  };
}

export function moveBooksCategory(
  categories: BooksCategory[],
  categoryId: string,
  direction: -1 | 1,
): BooksCategory[] {
  const sortable = sortBooksCategories(categories);
  const index = sortable.findIndex((category) => category.id === categoryId);
  if (index < 0) return sortable;

  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= sortable.length) return sortable;

  const reordered = [...sortable];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(nextIndex, 0, moved);

  return reordered.map((category, orderIndex) => ({
    ...category,
    order: orderIndex + 1,
  }));
}

/** Mirrors buildVisibleComicsCategories: hidden categories drop out, the default leads. */
export function buildVisibleBooksCategories(
  categories: BooksCategory[],
  defaultCategoryId: string | null = null,
  hiddenCategoryIds: readonly string[] = [],
): BooksCategory[] {
  return sortBooksCategories(categories)
    .filter((category) => !hiddenCategoryIds.includes(category.id))
    .sort((left, right) => {
      if (left.id === defaultCategoryId) return -1;
      if (right.id === defaultCategoryId) return 1;
      return 0;
    });
}

export function buildBooksCategoryCollections(
  categories: BooksCategory[],
  assignments: Record<string, string[]>,
  activeCategoryId: string | null,
  allCount: number,
  defaultCategoryId: string | null = null,
  hiddenCategoryIds: readonly string[] = [],
): LibraryCollectionVM[] {
  const sorted = buildVisibleBooksCategories(categories, defaultCategoryId, hiddenCategoryIds);
  const counts = sorted.length ? countBooksByCategory(assignments) : null;

  return [
    {
      id: BOOKS_ALL_CATEGORY_ID,
      label: "All",
      count: allCount,
      icon: "stack",
      active: activeCategoryId === null,
      reorderable: false,
      isDefault: false,
    },
    ...sorted.map((category) => ({
      id: category.id,
      label: category.name,
      count: counts?.get(category.id) ?? 0,
      icon: "folder" as const,
      active: activeCategoryId === category.id,
      reorderable: true,
      isDefault: category.id === defaultCategoryId,
    })),
  ];
}
