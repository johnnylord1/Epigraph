/** Where a click on a comic page leads; the same thirds the phone uses. */
export type ComicClickLayout = "edges" | "lshape" | "sides" | "off";
export type ComicClickInvert = "off" | "horizontal" | "vertical" | "both";
/** next/prev follow reading order; left/right are the visual sides of the window. */
export type ComicClickAction = "next" | "prev" | "left" | "right" | null;

export const COMIC_CLICK_LAYOUTS: readonly ComicClickLayout[] = ["sides", "edges", "lshape", "off"];
export const COMIC_CLICK_INVERTS: readonly ComicClickInvert[] = ["off", "horizontal", "vertical", "both"];

export function normalizeClickLayout(value: unknown, fallback: ComicClickLayout): ComicClickLayout {
  return COMIC_CLICK_LAYOUTS.includes(value as ComicClickLayout) ? (value as ComicClickLayout) : fallback;
}

export function normalizeClickInvert(value: unknown): ComicClickInvert {
  return COMIC_CLICK_INVERTS.includes(value as ComicClickInvert) ? (value as ComicClickInvert) : "off";
}

/** x and y are fractions of the page area, 0 at the top left. */
export function resolveClickZone(layout: ComicClickLayout, invert: ComicClickInvert, x: number, y: number): ComicClickAction {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const fx = invert === "horizontal" || invert === "both" ? 1 - x : x;
  const fy = invert === "vertical" || invert === "both" ? 1 - y : y;
  const left = fx < 1 / 3;
  const right = fx > 2 / 3;
  const top = fy < 1 / 3;
  const bottom = fy > 2 / 3;
  switch (layout) {
    case "sides":
      return left ? "left" : right ? "right" : null;
    case "edges":
      if (left || right) return "next";
      return bottom ? "prev" : null;
    case "lshape":
      if (top) return "prev";
      if (bottom) return "next";
      return left ? "prev" : right ? "next" : null;
    default:
      return null;
  }
}
