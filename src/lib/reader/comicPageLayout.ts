import type { ReadingDirection } from "../../store/state.svelte";

export type ComicHalf = "left" | "right";
export type ComicPageTurnDirection = "forward" | "backward";
export type ComicSplitTurn = { pageNumber: number; halfStep: 0 | 1; result: "half" | "page" | "chapter-end" | "chapter-start" };

export function isWideComicPage(aspectRatio: number): boolean {
  return Number.isFinite(aspectRatio) && aspectRatio > 1.2;
}

export function buildComicPageGroups(aspectRatios: number[], readingDirection: ReadingDirection, offsetFirstSpread: boolean): number[][] {
  if (!aspectRatios.length) return [];
  const groups: number[][] = [[1]];
  if (offsetFirstSpread && aspectRatios.length > 1) groups.push([2]);
  let page = offsetFirstSpread ? 3 : 2;
  while (page <= aspectRatios.length) {
    const aspect = aspectRatios[page - 1] ?? 0.67;
    if (isWideComicPage(aspect) || page === aspectRatios.length) {
      groups.push([page++]);
    } else {
      groups.push(readingDirection === "rtl" ? [page + 1, page] : [page, page + 1]);
      page += 2;
    }
  }
  return groups;
}

export function getComicSplitHalfSide(
  halfStep: 0 | 1,
  readingDirection: ReadingDirection,
  rightHalfFirst: boolean,
): ComicHalf {
  const firstHalf: ComicHalf = rightHalfFirst || readingDirection === "rtl" ? "right" : "left";
  if (halfStep === 0) return firstHalf;
  return firstHalf === "left" ? "right" : "left";
}

export function resolveWideComicScrollLeft(
  zoomStart: "auto" | "left" | "center" | "right",
  readingDirection: ReadingDirection,
  scrollWidth: number,
  clientWidth: number,
): number {
  const max = Math.max(0, scrollWidth - clientWidth);
  const side = zoomStart === "auto"
    ? readingDirection === "rtl" ? "right" : "left"
    : zoomStart;
  if (side === "right") return max;
  if (side === "center") return max / 2;
  return 0;
}

export function resolveComicSplitTurn(
  pageNumber: number,
  lastPage: number,
  halfStep: 0 | 1,
  direction: ComicPageTurnDirection,
  splitEnabled: boolean,
  currentPageIsWide: boolean,
  adjacentPageIsWide = false,
): ComicSplitTurn {
  const hasSplitHalves = splitEnabled && currentPageIsWide;
  if (direction === "forward") {
    if (hasSplitHalves && halfStep === 0) return { pageNumber, halfStep: 1, result: "half" };
    if (pageNumber >= lastPage) return { pageNumber, halfStep: 0, result: "chapter-end" };
    return { pageNumber: pageNumber + 1, halfStep: 0, result: "page" };
  }
  if (hasSplitHalves && halfStep === 1) return { pageNumber, halfStep: 0, result: "half" };
  if (pageNumber <= 1) return { pageNumber: 1, halfStep: 0, result: "chapter-start" };
  return {
    pageNumber: pageNumber - 1,
    halfStep: splitEnabled && adjacentPageIsWide ? 1 : 0,
    result: "page",
  };
}
