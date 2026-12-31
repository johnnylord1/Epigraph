import { describe, expect, it, vi } from "vitest";
import type { Category, Manga } from "../types";
import { categoryWorkCount, completedCategoryCleanupPlan, loadCategoriesWithMembers, normalizeCategories, withCategoryMember } from "./categories";

function category(id: number, name: string, memberIds?: number[]): Category {
  return {
    id,
    name,
    order: id,
    default: id === 0,
    ...(memberIds ? { mangas: { nodes: memberIds.map((mangaId) => ({ id: mangaId, inLibrary: true })) } } : {}),
  } as Category;
}

describe("categoryWorkCount", () => {
  it("leaves out works that are on the shelf but no longer in the library", () => {
    const shelf = category(3, "Dropped", [1, 2, 3]);
    shelf.mangas!.nodes[1].inLibrary = false;
    expect(categoryWorkCount(shelf)).toBe(2);
    expect(categoryWorkCount(category(4, "Empty"))).toBe(0);
  });
});

describe("completedCategoryCleanupPlan", () => {
  it("finds duplicate Completed folders before display normalization hides them", () => {
    const plan = completedCategoryCleanupPlan([
      category(8, "Completed"),
      category(4, "completed"),
      category(2, "Reading"),
      category(0, "COMPLETED"),
    ]);

    expect(plan.keep?.id).toBe(0);
    expect(plan.duplicates.map(({ id }) => id)).toEqual([4, 8]);
  });

  it("returns no keeper when Completed does not exist", () => {
    expect(completedCategoryCleanupPlan([category(1, "Reading")])).toEqual({
      keep: null,
      duplicates: [],
    });
  });
});

describe("the shelf list", () => {
  it("follows the order the user set, not the ids the server lists by", () => {
    const shelves = [category(0, "Default"), { ...category(1, "Favorites"), order: 2 }, { ...category(2, "To read"), order: 1 }];
    expect(normalizeCategories(shelves).map(({ name }) => name)).toEqual(["Default", "To read", "Favorites"]);
  });

  it("counts a work once when it goes into a shelf, and drops it when it leaves", () => {
    const work = { id: 10, inLibrary: true } as Manga;
    const ids = (categories: Category[]) => categories.map((entry) => entry.mangas?.nodes.map(({ id }) => id));
    const shelves = [category(1, "Favorites", [10, 11]), category(2, "To read")];

    expect(ids(withCategoryMember(shelves, 2, work, true))).toEqual([[10, 11], [10]]);
    expect(ids(withCategoryMember(shelves, 1, work, true))).toEqual([[11, 10], undefined]);
    expect(ids(withCategoryMember(shelves, 1, work, false))).toEqual([[11], undefined]);
  });
});

describe("loadCategoriesWithMembers", () => {
  it("keeps the membership when the Completed category already exists", async () => {
    const withMembers = [category(1, "Brabos", [10, 11]), category(2, "Completed", [])];
    const fetchWithMembers = vi.fn(async () => withMembers);

    const result = await loadCategoriesWithMembers(fetchWithMembers, async (categories) => categories);

    expect(result).toBe(withMembers);
    expect(fetchWithMembers).toHaveBeenCalledTimes(1);
  });

  it("fetches membership again when the ensure callback returns a summary", async () => {
    // A restored backup has user categories but no Completed category yet.
    const beforeCreate = [category(1, "Brabos", [10, 11])];
    const afterCreate = [category(1, "Brabos", [10, 11]), category(2, "Completed", [])];
    const fetchWithMembers = vi.fn()
      .mockResolvedValueOnce(beforeCreate)
      .mockResolvedValueOnce(afterCreate);
    const summary = [category(1, "Brabos"), category(2, "Completed")];

    const result = await loadCategoriesWithMembers(fetchWithMembers, async () => summary);

    expect(fetchWithMembers).toHaveBeenCalledTimes(2);
    expect(result.map((entry) => entry.mangas?.nodes.map((manga) => manga.id))).toEqual([[10, 11], []]);
  });
});
