import type { Category, Manga } from "../types";

export const COMPLETED_CATEGORY_NAME = "Completed";
export const COMPLETED_CATEGORY_LABEL = "Finished";

function normalizeCategoryToken(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase();
}

export function isCompletedCategory(category: Pick<Category, "name"> | null | undefined): boolean {
  return normalizeCategoryToken(category?.name) === normalizeCategoryToken(COMPLETED_CATEGORY_NAME);
}

/** Each shelf once, in the order the user gave them: the server lists them by id. */
export function normalizeCategories<T extends Category>(cats: T[]): T[] {
  const seenIds = new Set<number>();
  let sawCompleted = false;

  return cats.filter((cat) => {
    if (seenIds.has(cat.id)) return false;
    seenIds.add(cat.id);

    if (!isCompletedCategory(cat)) return true;
    if (sawCompleted) return false;

    sawCompleted = true;
    return true;
  }).sort((a, b) => a.order - b.order);
}

/** How many works a shelf shows. The server also lists works that left the library, such as after a backup. */
export function categoryWorkCount(category: Pick<Category, "mangas">): number {
  return (category.mangas?.nodes ?? []).filter((manga) => manga.inLibrary !== false).length;
}

/** The shelf list after a work went into a shelf or out of it, so counts change without another read. */
export function withCategoryMember(categories: Category[], categoryId: number, manga: Manga, member: boolean): Category[] {
  return categories.map((category) => {
    if (category.id !== categoryId) return category;
    const others = (category.mangas?.nodes ?? []).filter((node) => node.id !== manga.id);
    return { ...category, mangas: { nodes: member ? [...others, { ...manga, inLibrary: true }] : others } };
  });
}

/** A summary list carries no works; the ones already known stay until the members are read again. */
export function keepKnownCategoryMembers(next: Category[], current: Category[]): Category[] {
  const known = new Map(current.map((category) => [category.id, category.mangas]));
  return next.map((category) => {
    const mangas = category.mangas ?? known.get(category.id);
    return !mangas || category.mangas ? category : { ...category, mangas };
  });
}

export function completedCategoryCleanupPlan<T extends Category>(
  cats: T[],
): { keep: T | null; duplicates: T[] } {
  const completed = cats.filter(isCompletedCategory);
  if (completed.length === 0) return { keep: null, duplicates: [] };

  const sorted = [...completed].sort((a, b) => {
    if (a.default !== b.default) return a.default ? -1 : 1;
    if (a.order !== b.order) return a.order - b.order;
    return a.id - b.id;
  });
  return { keep: sorted[0] ?? null, duplicates: sorted.slice(1) };
}

// Duplicate cleanup uses a summary refetch with no members, so reload membership when needed.
export async function loadCategoriesWithMembers<T extends Category>(
  fetchWithMembers: () => Promise<T[]>,
  ensureCompleted: (categories: T[]) => Promise<T[]>,
): Promise<T[]> {
  const categories = await ensureCompleted(await fetchWithMembers());
  if (categories.some((category) => Array.isArray(category.mangas?.nodes))) return categories;
  return normalizeCategories(await fetchWithMembers());
}

export function getCategoryDisplayName(category: Pick<Category, "name"> | null | undefined): string {
  if (!category) return "";
  return isCompletedCategory(category) ? COMPLETED_CATEGORY_LABEL : category.name;
}
