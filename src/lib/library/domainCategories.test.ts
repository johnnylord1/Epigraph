import { describe, expect, it } from "vitest";

import {
  buildBooksCategoryCollections,
  buildVisibleBooksCategories,
  countBooksByCategory,
  getBooksUpdateExcludedBookIds,
  toggleBooksCategoryUpdateRule,
} from "./domainCategories";
import type { BooksCategory } from "../../store/state.svelte";

function category(id: string, includeInUpdate?: BooksCategory["includeInUpdate"]): BooksCategory {
  return {
    id,
    name: id,
    order: id === "blocked" ? 1 : 2,
    includeInUpdate,
  };
}

describe("books category update rules", () => {
  it("collects every book assigned to an excluded folder", () => {
    const excluded = getBooksUpdateExcludedBookIds(
      [category("blocked", "EXCLUDE"), category("saved", "UNSET")],
      {
        "novel-a": ["blocked", "saved"],
        "novel-b": ["saved"],
        "novel-c": ["blocked"],
      },
    );

    expect([...excluded].sort()).toEqual(["novel-a", "novel-c"]);
  });

  it("toggles a folder between normal updates and skipped updates", () => {
    const [blocked] = toggleBooksCategoryUpdateRule([category("blocked", "UNSET")], "blocked");
    expect(blocked?.includeInUpdate).toBe("EXCLUDE");

    const [included] = toggleBooksCategoryUpdateRule([blocked!], "blocked");
    expect(included?.includeInUpdate).toBe("UNSET");
  });

  it("keeps old categories updateable when they do not have an explicit rule", () => {
    const excluded = getBooksUpdateExcludedBookIds(
      [category("legacy")],
      { "novel-a": ["legacy"] },
    );

    expect(excluded.size).toBe(0);
  });
});

describe("books default and hidden categories", () => {
  it("counts a book once per shelf even with duplicate assignments or special IDs", () => {
    const counts = countBooksByCategory({ a: ["one", "two", "one"], b: ["two", "__proto__"], c: [] });
    expect([...counts]).toEqual([["one", 1], ["two", 2], ["__proto__", 1]]);
  });

  const shelves: BooksCategory[] = [
    { id: "reading", name: "Reading", order: 1 },
    { id: "next", name: "Next up", order: 2 },
    { id: "done", name: "Finished", order: 3 },
  ];

  it("leaves hidden categories out and leads with the default, like comics", () => {
    expect(buildVisibleBooksCategories(shelves, "next", ["done"]).map((entry) => entry.id)).toEqual(["next", "reading"]);
    expect(buildVisibleBooksCategories(shelves).map((entry) => entry.id)).toEqual(["reading", "next", "done"]);
  });

  it("marks only the default category as default in the collections", () => {
    const collections = buildBooksCategoryCollections(shelves, { "book-1": ["next"] }, "next", 3, "next", ["done"]);
    expect(collections.slice(1).map((entry) => entry.id)).toEqual(["next", "reading"]);
    expect(collections.filter((entry) => entry.isDefault).map((entry) => entry.id)).toEqual(["next"]);
    expect(collections.find((entry) => entry.id === "next")?.count).toBe(1);
  });
});
