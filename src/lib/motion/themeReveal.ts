import { prefersReducedMotion } from "./motion";

const REVEAL_MS = 900;
/** Time for the page under the copy to be drawn in its new theme before the copy leaves. */
const SETTLE_MS = 150;
/** On the page while it takes the theme under the copy: no transitions (firstRun.css). Nobody sees them there,
 * and each of their frames styled the whole page again. */
const LANDING_CLASS = "theme-landing";
const FADE_MS = 160;
const MAX_CIRCLES = 3;
const EASING = "cubic-bezier(.16,1,.3,1)";

export type ThemeReveal = {
  /** The builtin theme the circle shows. */
  theme: string;
  /** The page the circle draws in that theme. It fills the window. */
  page: HTMLElement;
  origin: { x: number; y: number };
  /** Selects the controls that choose a theme: a press on one leaves the circle growing. */
  choices?: string;
};

/** On screen, oldest first: each choice opens over the ones before it. */
const circles: { circle: HTMLElement; growth: Animation; surround: HTMLElement }[] = [];
let finishReveal: (() => void) | null = null;
/** Lets go of the running reveal without its theme: the next one takes its place. */
let supersedeReveal: (() => void) | null = null;

/** Ends the running reveal at once: its theme lands whole. */
export function finishThemeReveal(): void {
  finishReveal?.();
}

/** A still copy of the page: same scroll positions, same moment of every running animation. */
function copyPage(page: HTMLElement, host: HTMLElement): void {
  const copy = page.cloneNode(true) as HTMLElement;
  copy.classList.remove(LANDING_CLASS);
  const originals = [page, ...page.querySelectorAll<HTMLElement>("*")];
  const copies = [copy, ...copy.querySelectorAll<HTMLElement>("*")];
  const copyOf = new Map<Element, Element>(originals.map((element, index) => [element, copies[index]]));
  const scrolled = originals.flatMap((element, index) =>
    element.scrollLeft || element.scrollTop ? [{ copy: copies[index], left: element.scrollLeft, top: element.scrollTop }] : []);
  for (const element of copies) element.removeAttribute("id");

  host.append(copy);

  for (const { copy: element, left, top } of scrolled) element.scrollTo({ left, top, behavior: "instant" });
  for (const [index, element] of originals.entries()) {
    if (!(element instanceof HTMLCanvasElement) || element.width === 0 || element.height === 0) continue;
    const canvas = copies[index] as HTMLCanvasElement;
    const context = canvas.getContext("2d");
    if (!context) continue;
    context.drawImage(element, 0, 0);
    // The canvases of a themed page are drawn in one color, their `color`.
    context.globalCompositeOperation = "source-in";
    context.fillStyle = getComputedStyle(canvas).color;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  const key = (animation: CSSAnimation, target: Element) => {
    const effect = animation.effect as KeyframeEffect;
    return `${copies.indexOf(target as HTMLElement)} ${effect.pseudoElement ?? ""} ${animation.animationName}`;
  };
  const isCssAnimation = (animation: Animation): animation is CSSAnimation =>
    "animationName" in animation && (animation.effect as KeyframeEffect | null)?.target != null;
  const times = new Map<string, CSSNumberish | null>();
  for (const animation of page.getAnimations({ subtree: true })) {
    if (!isCssAnimation(animation)) continue;
    const target = copyOf.get((animation.effect as KeyframeEffect).target!);
    if (target) times.set(key(animation, target), animation.currentTime);
  }
  for (const animation of copy.getAnimations({ subtree: true })) {
    if (!isCssAnimation(animation)) continue;
    const time = times.get(key(animation, (animation.effect as KeyframeEffect).target!));
    if (time != null) animation.currentTime = time;
  }
}

/**
 * Puts a copy of the page, already in its new theme, over `host` and opens it as a circle from the pointer.
 * Only the clip moves: a circle that grew by `scale`, with the page scaled back inside it, made the browser
 * draw the page again at each new size.
 */
function growCircle({ theme, page, origin }: ThemeReveal, host: HTMLElement): { circle: HTMLElement; growth: Animation } {
  const { x, y } = origin;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const circle = document.createElement("div");
  circle.className = "theme-reveal";
  circle.dataset.theme = theme;
  circle.inert = true;
  circle.setAttribute("aria-hidden", "true");
  host.append(circle);
  copyPage(page, circle);
  const growth = circle.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
    { duration: REVEAL_MS, easing: EASING, fill: "both" },
  );
  return { circle, growth };
}

/** Draws the circle inside `host`, a layer nobody can see, so the first real one finds its effects ready. */
export function rehearseThemeReveal(reveal: ThemeReveal, host: HTMLElement): void {
  if (prefersReducedMotion() || typeof reveal.page.animate !== "function") return;
  growCircle(reveal, host);
}

/**
 * Lets the page around the circle settle into a deeper shade of the theme it is leaving, so the circle reads as
 * one theme's color giving way to the next. Without it the circle between two themes of nearly the same
 * background (Nocturne and Dark) opens unseen.
 */
function sinkSurround(): HTMLElement {
  const surround = document.createElement("div");
  surround.className = "theme-reveal-surround";
  // In a burst the page still wears the theme from before it: the last circle is what is on screen.
  const leaving = circles.at(-1)?.circle.dataset.theme ?? document.documentElement.dataset.theme;
  if (leaving) surround.dataset.theme = leaving;
  document.body.append(surround);
  return surround;
}

function removeCircles(gone: typeof circles): void {
  for (const { circle, surround } of gone) {
    circle.remove();
    surround.remove();
  }
}

/**
 * Applies a theme change as a circle that grows from the pointer; falls back to an instant swap.
 *
 * The circle is a copy of the page already in the new theme. The page
 * itself changes theme once the copy covers it, so the restyle that costs happens where nobody can see
 * it. A view transition did this before, and froze the whole page to photograph it before and after.
 *
 * Another choice opens its circle over the ones still growing, and the page only ever takes the last
 * theme. Any other input ends the reveal at once, with the theme whole, so a click always acts on a page
 * that shows what it is.
 */
export function revealThemeChange(apply: () => void | Promise<void>, reveal?: ThemeReveal): void {
  if (!reveal || prefersReducedMotion() || typeof reveal.page.animate !== "function") {
    finishThemeReveal();
    void apply();
    return;
  }
  supersedeReveal?.();
  let applied = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  const applyOnce = () => {
    if (applied) return;
    applied = true;
    void apply();
  };
  const inputs = ["pointerdown", "keydown", "wheel", "resize"] as const;
  const release = () => {
    finishReveal = null;
    supersedeReveal = null;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    reveal.page.classList.remove(LANDING_CLASS);
    for (const type of inputs) removeEventListener(type, onInput, true);
  };
  const finish = () => {
    if (finishReveal !== finish) return;
    release();
    applyOnce();
    removeCircles(circles.splice(0));
  };
  const onInput = (event: Event) => {
    if (event.type === "pointerdown" && reveal.choices && event.target instanceof Element && event.target.closest(reveal.choices)) return;
    finish();
  };
  finishReveal = finish;
  supersedeReveal = release;
  for (const type of inputs) addEventListener(type, onInput, { capture: true, passive: true });

  const start = () => {
    const surround = sinkSurround();
    const grown = { ...growCircle(reveal, document.body), surround };
    circles.push(grown);
    grown.growth.onfinish = () => {
      // It covers the window: nothing under it can be seen.
      removeCircles(circles.splice(0, Math.max(0, circles.indexOf(grown))));
      surround.remove();
      if (finishReveal !== finish) return;
      reveal.page.classList.add(LANDING_CLASS);
      applyOnce();
      timer = setTimeout(() => {
        reveal.page.classList.remove(LANDING_CLASS);
        grown.circle.animate({ opacity: 0 }, { duration: FADE_MS, fill: "forwards" }).onfinish = finish;
      }, SETTLE_MS);
    };
    // Each circle is a whole page, so a long burst lets the oldest ones cover the window early.
    if (circles.length > MAX_CIRCLES) circles[1].growth.finish();
  };
  // The click's own answer (the chosen card) is drawn first; the copy is made right after it.
  frame = requestAnimationFrame(() => { timer = setTimeout(start); });
}
