import type { TransitionConfig } from "svelte/transition";
import { prefersReducedMotion } from "../../lib/motion/firstRunMotion";

const ENTER_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";

// Keep the mockup's word animations on their own CSS timeline.
export function enterScene(node: HTMLElement, { direction = 1 } = {}) {
  if (prefersReducedMotion()) return;
  const elements = node.querySelectorAll<HTMLElement>("[data-enter]:not(.fr-title):not(:has(.fr-title))");
  for (const [index, element] of [...elements].entries()) {
    if (typeof element.animate !== "function") continue;
    const order = Number(element.style.getPropertyValue("--enter-index") || index);
    element.animate(
      [
        { opacity: 0, transform: direction < 0 ? "translateX(-24px)" : "translateY(16px)", filter: "blur(8px)" },
        { opacity: 1, transform: "none", filter: "blur(0)" },
      ],
      { duration: 850, delay: 450 + order * 70, easing: ENTER_EASING, fill: "backwards" },
    );
  }
}

export function leaveScene(node: HTMLElement, { direction }: { direction: number }): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  const page = node.dataset.page;
  const duration = page === "welcome" ? 560 : page === "sync" ? 480 : page === "theme" ? 500 : 520;
  return {
    duration,
    css: (t, u) => {
      const transform = page === "welcome" ? `scale(${1 + 0.07 * u})`
        : page === "sync" ? `scale(${1 - 0.06 * u})`
        : page === "theme" || page === "discover" ? `translateY(${-28 * u}px) scale(${1 - 0.02 * u})`
        : `translateX(${-48 * u * direction}px)`;
      const blur = page === "welcome" || page === "sync" ? 14 : 10;
      return `opacity:${t};transform:${transform};filter:blur(${blur * u}px);pointer-events:none`;
    },
  };
}
