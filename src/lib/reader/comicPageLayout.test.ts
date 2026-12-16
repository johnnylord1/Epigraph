import { describe, expect, it } from "vitest";
import {
  buildComicPageGroups,
  getComicSplitHalfSide,
  isWideComicPage,
  resolveComicSplitTurn,
  resolveWideComicScrollLeft,
} from "./comicPageLayout";

describe("comic page layout", () => {
  it("preserves real page grouping and reading order for double pages", () => {
    expect(buildComicPageGroups([0.7, 0.7, 0.7, 0.7], "ltr", false)).toEqual([[1], [2, 3], [4]]);
    expect(buildComicPageGroups([0.7, 0.7, 0.7, 0.7], "rtl", false)).toEqual([[1], [3, 2], [4]]);
    expect(buildComicPageGroups([0.7, 0.7, 0.7, 0.7], "ltr", true)).toEqual([[1], [2], [3, 4]]);
    expect(buildComicPageGroups([], "ltr", false)).toEqual([]);
  });

  it("detects the same wide-page threshold used by spread grouping", () => {
    expect(isWideComicPage(1.21)).toBe(true);
    expect(isWideComicPage(1.2)).toBe(false);
    expect(isWideComicPage(Number.NaN)).toBe(false);
  });

  it("chooses a wide-page starting edge from the explicit choice or reading direction", () => {
    expect(resolveWideComicScrollLeft("auto", "ltr", 1600, 800)).toBe(0);
    expect(resolveWideComicScrollLeft("auto", "rtl", 1600, 800)).toBe(800);
    expect(resolveWideComicScrollLeft("left", "rtl", 1600, 800)).toBe(0);
    expect(resolveWideComicScrollLeft("right", "ltr", 1600, 800)).toBe(800);
    expect(resolveWideComicScrollLeft("center", "ltr", 1600, 800)).toBe(400);
    expect(resolveWideComicScrollLeft("right", "ltr", 700, 800)).toBe(0);
  });

  it("sets the first split half to the reading start unless Right half first is on", () => {
    expect(getComicSplitHalfSide(0, "ltr", false)).toBe("left");
    expect(getComicSplitHalfSide(1, "ltr", false)).toBe("right");
    expect(getComicSplitHalfSide(0, "rtl", false)).toBe("right");
    expect(getComicSplitHalfSide(0, "ltr", true)).toBe("right");
    expect(getComicSplitHalfSide(1, "rtl", true)).toBe("left");
  });

  it("turns through split halves while keeping progress on real source pages", () => {
    expect(resolveComicSplitTurn(4, 9, 0, "forward", true, true)).toEqual({ pageNumber: 4, halfStep: 1, result: "half" });
    expect(resolveComicSplitTurn(4, 9, 1, "forward", true, true)).toEqual({ pageNumber: 5, halfStep: 0, result: "page" });
    expect(resolveComicSplitTurn(5, 9, 0, "backward", true, true)).toEqual({ pageNumber: 4, halfStep: 0, result: "page" });
    expect(resolveComicSplitTurn(4, 9, 1, "backward", true, true)).toEqual({ pageNumber: 4, halfStep: 0, result: "half" });
    expect(resolveComicSplitTurn(9, 9, 0, "forward", true, true)).toEqual({ pageNumber: 9, halfStep: 1, result: "half" });
    expect(resolveComicSplitTurn(9, 9, 1, "forward", true, true)).toEqual({ pageNumber: 9, halfStep: 0, result: "chapter-end" });
    expect(resolveComicSplitTurn(1, 9, 0, "backward", true, true)).toEqual({ pageNumber: 1, halfStep: 0, result: "chapter-start" });
    expect(resolveComicSplitTurn(4, 9, 0, "forward", false, true)).toEqual({ pageNumber: 5, halfStep: 0, result: "page" });
    expect(resolveComicSplitTurn(5, 9, 0, "backward", true, false, true)).toEqual({ pageNumber: 4, halfStep: 1, result: "page" });
  });
});
