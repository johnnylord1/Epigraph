import type { TransitionConfig } from "svelte/transition";
import { prefersReducedMotion } from "../../lib/motion/firstRunMotion";

const ENTER_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/* Titles bring their words in by themselves. */
const ENTERING = "[data-enter]:not(.fr-title):not(:has(.fr-title))";
const ENTER_DURATION = 420;
/* The page that leaves has mostly faded by now. A click must show its answer within a blink, so
   both halves stay short and overlap. */
const LEAVE_DURATION = 180;
const ENTER_DELAY = 90;
const ENTER_STEP = 30;

let scene = { startedAt: Number.NEGATIVE_INFINITY, direction: 1 };

function enter(element: HTMLElement, delay: number, direction: number) {
  if (typeof element.animate !== "function") return;
  element.animate(
    [
      { opacity: 0, transform: direction < 0 ? "translateX(-24px)" : "translateY(16px)" },
      { opacity: 1, transform: "none" },
    ],
    { duration: ENTER_DURATION, delay, easing: ENTER_EASING, fill: "backwards" },
  );
}

export function enterScene(node: HTMLElement, { direction = 1 } = {}) {
  if (prefersReducedMotion()) return;
  scene = { startedAt: performance.now(), direction };
  const elements = node.querySelectorAll<HTMLElement>(ENTERING);
  for (const [index, element] of [...elements].entries()) {
    const order = Number(element.style.getPropertyValue("--enter-index") || index);
    enter(element, ENTER_DELAY + order * ENTER_STEP, direction);
  }
}

/**
 * Content that loads while the page is still coming in takes its place in the same entrance
 * instead of showing at once over the page that leaves. Later on it simply appears.
 */
export function joinScene(node: HTMLElement, { order = 0 } = {}) {
  const elapsed = performance.now() - scene.startedAt;
  if (prefersReducedMotion() || elapsed > ENTER_DELAY + ENTER_DURATION) return;
  const inside = node.querySelectorAll<HTMLElement>(ENTERING);
  for (const [index, element] of (inside.length > 0 ? [...inside] : [node]).entries()) {
    enter(element, Math.max(0, ENTER_DELAY + (order + index) * ENTER_STEP - elapsed), scene.direction);
  }
}

/**
 * Keeps a page that is on its way out from taking input. `inert` and `pointer-events` are inherited:
 * either one restyled every element of the page in the frame that answers the click. The next page
 * covers this one, so only a click in the frame before it mounts, or Tab, can still reach it.
 */
function ignoreInput(node: HTMLElement) {
  node.inert = false;
  node.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Tab") node.inert = true; };
  addEventListener("keydown", onKeyDown, true);
  setTimeout(() => removeEventListener("keydown", onKeyDown, true), LEAVE_DURATION);
}

export function leaveScene(node: HTMLElement, { direction }: { direction: number }): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  const page = node.dataset.page;
  ignoreInput(node);
  return {
    duration: LEAVE_DURATION,
    css: (t, u) => {
      const transform = page === "welcome" ? `scale(${1 + 0.07 * u})`
        : page === "sync" ? `scale(${1 - 0.06 * u})`
        : page === "theme" || page === "discover" ? `translateY(${-28 * u}px) scale(${1 - 0.02 * u})`
        : `translateX(${-48 * u * direction}px)`;
      return `opacity:${t};transform:${transform}`;
    },
  };
}
