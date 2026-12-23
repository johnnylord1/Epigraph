/** A zoomed or oversized page: what a click should scroll to before the page turns. */
export interface ComicPanViewport {
  left: number;
  top: number;
  maxLeft: number;
  maxTop: number;
  width: number;
  height: number;
}

export interface ComicPanTarget {
  left: number;
  top: number;
}

const STEP = 0.85;
const SLACK = 1;

/**
 * Forward reads across, then down a screen; right-to-left titles read across from the right.
 * Returns null when the page is already at its end in that direction, so the page can turn.
 */
export function resolveComicPan(view: ComicPanViewport, forward: boolean, rtl: boolean): ComicPanTarget | null {
  const maxLeft = Math.max(0, view.maxLeft);
  const maxTop = Math.max(0, view.maxTop);
  if (maxLeft <= SLACK && maxTop <= SLACK) return null;
  const stepX = Math.max(1, view.width * STEP);
  const stepY = Math.max(1, view.height * STEP);
  // "Across" means towards the reading end of a row; "start" is where a row begins.
  const rowStart = rtl ? maxLeft : 0;
  const rowEnd = rtl ? 0 : maxLeft;
  const towardsEnd = forward ? rowEnd : rowStart;
  const towardsStart = forward ? rowStart : rowEnd;
  if (maxLeft > SLACK && Math.abs(view.left - towardsEnd) > SLACK) {
    const direction = Math.sign(towardsEnd - view.left);
    const left = clamp(view.left + direction * stepX, 0, maxLeft);
    return { left, top: view.top };
  }
  const nextTop = forward ? view.top + stepY : view.top - stepY;
  if (maxTop > SLACK && (forward ? view.top < maxTop - SLACK : view.top > SLACK)) {
    return { left: maxLeft > SLACK ? towardsStart : view.left, top: clamp(nextTop, 0, maxTop) };
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
