import { flip, type AnimationConfig } from "svelte/animate";
import { cubicOut } from "svelte/easing";
import { fade, fly, type FadeParams, type FlyParams, type TransitionConfig } from "svelte/transition";

/**
 * Epigraph motion. Everything here is decoration: it never gates navigation or state changes, and
 * all of it is skipped when the user asks for less motion or the Web Animations API is missing.
 */

/**
 * The app's own animation setting. `null` follows the system (Windows "Animation effects", which
 * WebView2 reports as `prefers-reduced-motion`); `true`/`false` is the user's explicit choice in
 * Settings › Appearance and wins over the system.
 */
let animationPreference: boolean | null = null;

export function setAnimationPreference(enabled: boolean | null | undefined) {
  animationPreference = typeof enabled === "boolean" ? enabled : null;
  if (typeof document !== "undefined") {
    if (animationPreference === true) {
      document.documentElement.dataset.epigraphReducedMotion = "false";
    } else if (animationPreference === false) {
      document.documentElement.dataset.epigraphReducedMotion = "true";
    } else {
      delete document.documentElement.dataset.epigraphReducedMotion;
    }
  }
}

/** True when the system asks for less motion, regardless of the app setting. */
export function systemPrefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** True when motion should be skipped: the app setting, then the system, or no Web Animations API. */
export function prefersReducedMotion(): boolean {
  if (typeof Element === "undefined" || typeof Element.prototype.animate !== "function") return true;
  if (animationPreference !== null) return !animationPreference;
  return systemPrefersReducedMotion();
}

/** Svelte's fade and fly, skipped entirely when motion is reduced. */
export function motionFade(node: Element, params?: FadeParams): TransitionConfig {
  return prefersReducedMotion() ? { duration: 0 } : fade(node, params);
}

export function motionFly(node: Element, params?: FlyParams): TransitionConfig {
  return prefersReducedMotion() ? { duration: 0 } : fly(node, params);
}

/** Soft spring (about 4% overshoot) for arrivals. */
export function spring(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.exp(-7 * t) * Math.cos(7 * t);
}

const EASE_IN = (t: number) => t * t * t;
const OUT_EASING = "cubic-bezier(.16,1,.3,1)";
/** Unhurried deceleration for views: half the way at a fifth of the time, settled by two thirds. */
const SETTLE_EASING = "cubic-bezier(.33,1,.68,1)";
/** CSS equivalent of {@link spring}, sampled for the Web Animations API. */
export const SPRING_EASING = `linear(${Array.from({ length: 21 }, (_, index) => spring(index / 20).toFixed(3)).join(",")})`;

/** Content that appears inside a page (a new list, a status change) rises in with the spring. */
export function arrive(_node: Element, { delay = 0, y = 14 }: { delay?: number; y?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  return {
    delay,
    duration: 650,
    easing: spring,
    css: (t, u) => `opacity:${Math.min(1, t)};transform:translateY(${u * y}px) scale(${0.97 + 0.03 * t})`,
  };
}

/** Page exit: slides toward the previous side while fading out on the compositor. */
export function depart(_node: Element, { direction = 1, duration = 240 }: { direction?: number; duration?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  return {
    duration,
    easing: EASE_IN,
    css: (t, u) => `opacity:${t};transform:translate3d(${-u * 36 * direction}px,${-u * 6}px,0) scale(${0.98 + 0.02 * t})`,
  };
}

function animate(element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  if (typeof (element as HTMLElement).animate !== "function") return null;
  try {
    return (element as HTMLElement).animate(keyframes, options);
  } catch {
    return (element as HTMLElement).animate(keyframes, { ...options, easing: OUT_EASING });
  }
}

type StaggerOptions = { direction?: number; baseDelay?: number; settle?: boolean };

/**
 * Staggered arrival for the given elements; headings marked `.fr-word` rise word by word. `settle`
 * trades the springy first-run cadence for the slower deceleration that pages use.
 */
export function enterElements(elements: Iterable<Element>, { direction = 1, baseDelay = 140, settle = false }: StaggerOptions = {}) {
  if (prefersReducedMotion()) return;
  let index = 0;
  for (const element of elements) {
    const words = element.querySelectorAll(":scope .fr-word > span");
    if (words.length > 0) {
      words.forEach((word, wordIndex) => animate(word, [
        { transform: "translateY(105%) rotate(4deg)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ], { duration: 900, delay: 60 + wordIndex * 70, easing: OUT_EASING, fill: "backwards" }));
    } else {
      animate(element, [
        { opacity: 0, transform: settle ? "translateY(22px) scale(.985)" : `translate(${28 * direction}px,18px) scale(.965)`, filter: "blur(8px)" },
        { opacity: 1, transform: "none", filter: "blur(0)" },
      ], settle
        ? { duration: 900, delay: baseDelay + index * 90, easing: SETTLE_EASING, fill: "backwards" }
        : { duration: 850, delay: baseDelay + index * 48, easing: SPRING_EASING, fill: "backwards" });
    }
    index += 1;
  }
}

/** Svelte action: children marked `data-enter` arrive in sequence when the node mounts. */
export function staggerIn(node: HTMLElement, options: StaggerOptions = {}) {
  enterElements(node.querySelectorAll("[data-enter]"), options);
}

/** Brief emphasis when something becomes available (a button enabling, a counter changing). */
export function pulse(element: Element | null | undefined, scale = 1.08) {
  if (!element || prefersReducedMotion()) return;
  animate(element, [{ transform: "scale(1)" }, { transform: `scale(${scale})` }, { transform: "scale(1)" }], {
    duration: 600,
    easing: "cubic-bezier(.34,1.56,.64,1)",
  });
}

/** Element whose data attribute equals the value, without building a selector from user data. */
export function findByData(root: ParentNode | null | undefined, attribute: string, value: string): HTMLElement | null {
  if (!root) return null;
  for (const element of root.querySelectorAll<HTMLElement>(`[data-${attribute}]`)) {
    if (element.getAttribute(`data-${attribute}`) === value) return element;
  }
  return null;
}

/** Success tint that fades from a row, used after an install or a connection. */
export function flash(element: Element | null | undefined) {
  if (!element) return;
  element.classList.remove("is-flashing");
  void (element as HTMLElement).offsetWidth;
  element.classList.add("is-flashing");
}

/** Counts from zero to the value once the node mounts, with an ease-out. */
export function countUp(node: HTMLElement, value: number) {
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function run(target: number) {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    if (prefersReducedMotion() || target <= 0) {
      node.textContent = String(target);
      return;
    }
    const start = performance.now() + 250;
    const tick = () => {
      const progress = Math.min(Math.max((performance.now() - start) / 800, 0), 1);
      node.textContent = String(Math.round(target * (1 - Math.pow(1 - progress, 3))));
      // Timers keep the count honest when a background window throttles animation frames.
      if (progress < 1) timer = setTimeout(tick, 16);
    };
    tick();
  }
  run(value);
  return {
    update: run,
    destroy() { cancelAnimationFrame(frame); clearTimeout(timer); },
  };
}

/**
 * Runs `commit` once the current frame has painted. Callers flip a cheap visual state first (a
 * highlight or thumb starting its transform transition) and defer the heavy page change here, so
 * the motion is already on the compositor when the render blocks the main thread.
 */
export function afterPaint(commit: () => void) {
  let committed = false;
  const finish = () => {
    if (committed) return;
    committed = true;
    clearTimeout(deadline);
    cancelAnimationFrame(frame);
    commit();
  };
  const frame = requestAnimationFrame(() => setTimeout(finish, 0));
  // A deferred compositor frame must not hold up the navigation it decorates.
  const deadline = setTimeout(finish, 24);
}

const LEAVE_MS = 220;
const LEAVE_EASING = "cubic-bezier(.33,1,.68,1)";
/** Views fading out over their successor; entrances are skipped meanwhile, since the fade already reveals the new view. */
let leaving = 0;
const leaveFades = new WeakMap<Element, Animation>();

/**
 * Fades a view that stays mounted (a kept-alive page, a library section) out over the view replacing
 * it, which is already live underneath: nothing waits for the fade, and the app background never
 * shows between the two (a fade-out followed by an entrance from transparent flashed it). Call it
 * before the swap renders; the element carries `data-leaving` until the fade ends, and its hidden
 * state must keep it rendered and stacked above its successor while it does. `incoming` stops a fade
 * still running on the view coming back.
 */
export function fadeOutView(outgoing: Element | null | undefined, incoming?: Element | null) {
  if (incoming) leaveFades.get(incoming)?.cancel();
  if (!outgoing || prefersReducedMotion()) return;
  leaveFades.get(outgoing)?.cancel();
  const animation = animate(outgoing, [{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE_MS, easing: LEAVE_EASING });
  if (!animation) return;
  leaveFades.set(outgoing, animation);
  outgoing.setAttribute("data-leaving", "");
  leaving += 1;
  const done = () => {
    leaving -= 1;
    if (leaveFades.get(outgoing) !== animation) return;
    leaveFades.delete(outgoing);
    outgoing.removeAttribute("data-leaving");
  };
  animation.finished.then(done, done);
}

/**
 * Svelte `out:` transition for a page root that unmounts: like {@link fadeOutView}, it lifts out of
 * the flow and fades over the page replacing it.
 */
export function leaveView(node: HTMLElement): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  // The layout styles `[data-leaves][inert]`. Svelte keeps `inert` for the length of the outro and takes it back when
  // the page returns before the fade ends; an inline style stayed on that page and left it dead to the mouse.
  node.setAttribute("data-leaves", "");
  leaving += 1;
  setTimeout(() => (leaving -= 1), LEAVE_MS);
  return { duration: LEAVE_MS, easing: cubicOut, css: (t) => `opacity:${t}` };
}

const HAND_OVER_MS = 620;
const handOverStarts = new WeakMap<HTMLElement, number>();

function liftForHandOver(node: HTMLElement) {
  Object.assign(node.style, { position: "absolute", inset: "0", zIndex: "var(--component-app-leaving-page-z-index)", pointerEvents: "none" });
}

/**
 * Starts {@link handOver} before the shell exists, so the click is answered by the compositor while
 * the shell mounts underneath. Returns false when there is no motion to start.
 */
export function startHandOver(node: HTMLElement | null | undefined): boolean {
  if (!node || prefersReducedMotion()) return false;
  // cubicOut, the easing of the transition it stands in for.
  const leaving = animate(node, [
    { opacity: 1, transform: "none" },
    { opacity: 0, transform: "scale(1.035)" },
  ], { duration: HAND_OVER_MS, easing: "cubic-bezier(0.215, 0.61, 0.355, 1)", fill: "forwards" });
  if (!leaving) return false;
  liftForHandOver(node);
  handOverStarts.set(node, performance.now());
  return true;
}

/**
 * Svelte `out:` transition for the first run handing over to the app: it lifts above the shell
 * arriving underneath and dissolves toward the viewer while the shell plays its entrance.
 */
export function handOver(node: HTMLElement, { duration = HAND_OVER_MS }: { duration?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  const startedAt = handOverStarts.get(node);
  // Already on its way (see startHandOver): Svelte only keeps the node until that animation ends.
  if (startedAt !== undefined) return { duration: Math.max(0, duration - (performance.now() - startedAt)) };
  liftForHandOver(node);
  return {
    duration,
    easing: cubicOut,
    css: (t, u) => `opacity:${t};transform:scale(${(1 + u * 0.035).toFixed(4)})`,
  };
}

let pageSwap: { swap: () => void } | null = null;

/**
 * Runs the page swap once the frame that starts the sidebar highlight's glide has painted; clicks
 * before it runs retarget it.
 */
export function swapPage(swap: () => void) {
  if (pageSwap) {
    pageSwap.swap = swap;
    return;
  }
  const pending = { swap };
  pageSwap = pending;
  afterPaint(() => {
    pageSwap = null;
    pending.swap();
  });
}

/** Controls that answer a press with a ripple. First-run controls answer with their own press and light. */
const PRESSABLE = [
  ".n-btn", ".n-icon-btn", ".n-chip", ".n-pill", ".n-genre-chip", ".n-segmented__btn", ".n-inline-segment",
  ".n-popover-item", ".n-sidebar-btn", "[data-ripple]",
  ".series-primary", ".series-action", ".series-utility", ".series-icon", ".series-toolbar-btn",
].join(", ");
/** Fields whose focus underline grows from the click position. */
const FIELD = ".fr-field, .n-field, .n-search";
/** Nested roots (the first run inside the app shell) handle each pointer event once, innermost first. */
const handledEvents = new WeakSet<Event>();

/**
 * Pointer effects delegated from a root: press ripples and field underlines that grow from the click position.
 * One listener serves the whole subtree, and nothing listens to pointer movement.
 */
export function pointerEffects(root: HTMLElement) {
  const reduced = prefersReducedMotion();
  const onDown = (event: PointerEvent) => {
    if (handledEvents.has(event)) return;
    handledEvents.add(event);
    const target = event.target as Element | null;
    const field = target?.closest<HTMLElement>(FIELD);
    if (field) {
      const rect = field.getBoundingClientRect();
      field.style.setProperty("--fr-origin", `${((event.clientX - rect.left) / rect.width) * 100}%`);
    }
    if (event.button !== 0) return;
    const pressable = target?.closest<HTMLElement>(PRESSABLE);
    if (!pressable || reduced || (pressable as HTMLButtonElement).disabled || pressable.getAttribute("aria-disabled") === "true") return;
    if (!root.contains(pressable) || pressable.dataset.ripple === "off") return;
    const rect = pressable.getBoundingClientRect();
    const ripple = document.createElement("span");
    ripple.className = "fr-ripple";
    ripple.setAttribute("aria-hidden", "true");
    ripple.style.left = `${event.clientX - rect.left}px`;
    ripple.style.top = `${event.clientY - rect.top}px`;
    // The ripple gets a clipping host so the control itself keeps its overflow (badges and focus
    // rings may sit outside its box).
    const host = document.createElement("span");
    host.className = "ui-ripple-host";
    host.setAttribute("aria-hidden", "true");
    pressable.append(host);
    host.append(ripple);
    const animation = animate(ripple, [
      { transform: "scale(0)", opacity: 0.3 },
      { transform: `scale(${Math.max(rect.width, rect.height) / 5})`, opacity: 0 },
    ], { duration: 650, easing: OUT_EASING });
    const remove = () => host.remove();
    if (animation) animation.onfinish = remove;
    setTimeout(remove, 900);
  };
  root.addEventListener("pointerdown", onDown);
  return {
    destroy() {
      root.removeEventListener("pointerdown", onDown);
    },
  };
}

type RouteSurfaceOptions = { direction?: -1 | 1; axis?: "x" | "y"; opacity?: number; distance?: number; duration?: number };

/** Arrivals still on screen. Asking each ancestor with `getAnimations()` would flush style mid-navigation. */
const routeArrivals = new Map<Animation, Element>();

/** The approved desktop page arrival. It does not gate input or move persistent shell chrome. */
export function playRouteArrival(
  node: Element | null | undefined,
  { direction = 1, axis = "x", opacity = 0, distance = 28, duration = 280 }: RouteSurfaceOptions = {},
): Animation | null {
  if (!node || prefersReducedMotion()) return null;
  // Rapid navigation from a shell route into its own subpage uses the new intent's motion,
  // not two inherited transforms/opacity curves applied at once.
  for (const [arrival, element] of [...routeArrivals]) {
    if (arrival.playState !== "running") routeArrivals.delete(arrival);
    else if (element !== node && element.contains(node)) {
      routeArrivals.delete(arrival);
      arrival.cancel();
    }
  }
  const offset = distance * direction;
  const fromTransform = axis === "y"
    ? `translate3d(0, ${offset}px, 0)`
    : `translate3d(${offset}px, 0, 0)`;
  const animation = animate(node, [
    { opacity, transform: fromTransform },
    { opacity: 1, transform: "none" },
  ], { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" });
  if (animation) {
    animation.id = "epigraph-route-arrive";
    routeArrivals.set(animation, node);
    const forget = () => routeArrivals.delete(animation);
    animation.addEventListener?.("finish", forget);
    animation.addEventListener?.("cancel", forget);
  }
  return animation;
}

type RouteSurfaceKey = { key: string; order: number; enabled: boolean };

/** Replace an in-place subpage, not a control inside it. The initial mount belongs to its parent. */
export function routeArrivalOnChange(node: HTMLElement, initial: RouteSurfaceKey) {
  let before = initial;
  let animation: Animation | null = null;
  return {
    update(next: RouteSurfaceKey) {
      const previous = before;
      before = next;
      if (previous.key === next.key && previous.enabled === next.enabled) return;
      animation?.cancel();
      const subpage = previous.key.startsWith(next.key + "/") || next.key.startsWith(previous.key + "/");
      const reverse = previous.key.startsWith(next.key + "/") || next.order < previous.order;
      animation = previous.enabled && next.enabled
        ? playRouteArrival(node, {
            direction: reverse ? -1 : 1,
            axis: subpage ? "x" : "y",
            distance: subpage ? 24 : 16,
            duration: 240,
          })
        : null;
    },
    destroy() { animation?.cancel(); },
  };
}

type EnterOptions = { y?: number; blur?: number; duration?: number; delay?: number; scale?: number; stagger?: number };

/** Arrival of a whole view (a page, a settings section, a tab panel): rises in on the compositor without per-frame blur stalls. */
export function playEnter(node: Element | null | undefined, { y = 10, blur = 0, duration = 640, delay = 0, scale = 1 }: EnterOptions = {}) {
  if (!node || prefersReducedMotion() || leaving > 0) return;
  const from: Keyframe = { opacity: 0, transform: `translate3d(0,${y}px,0) scale(${scale})` };
  const to: Keyframe = { opacity: 1, transform: "none" };
  if (blur > 0) {
    from.filter = `blur(${blur}px)`;
    to.filter = "blur(0)";
  }
  animate(node, [from, to], { duration, delay, easing: SETTLE_EASING, fill: "backwards" });
}

/** Fixed chrome stays put while the content below it arrives. */
const STATIC_CHROME = ".n-topbar, .browseSubtabs, [data-view-static]";

/**
 * Plays the arrival of a page: each content block rises in with a short stagger. The fixed topbar
 * never moves; a wrapper that holds the topbar together with the content is entered one level down.
 */
export function enterView(root: Element | null | undefined, options: EnterOptions = {}) {
  if (!root || prefersReducedMotion()) return;
  let blocks: Element[] = [];
  for (const child of root.children) {
    if (child.matches(STATIC_CHROME)) continue;
    if (child.querySelector(`:scope > :is(${STATIC_CHROME})`)) {
      for (const inner of child.children) if (!inner.matches(STATIC_CHROME)) blocks.push(inner);
    } else {
      blocks.push(child);
    }
  }
  // A page whose content sits in one scroll wrapper cascades through the wrapper's few sections
  // instead (a long list or grid stays one block, so no item is left behind the cascade).
  for (let depth = 0; depth < 3 && blocks.length === 1 && blocks[0].children.length > 0 && blocks[0].children.length <= 8; depth += 1) {
    blocks = [...blocks[0].children].filter((child) => !child.matches(STATIC_CHROME));
  }
  // No scale: on a cover grid a shrunken start reads as the cards resizing in front of the user. No blur
  // either: these blocks are page-sized, and blurring them every frame stalled each page switch.
  const settings = { y: 22, blur: 0, duration: 900, scale: 1, ...options };
  const stagger = options.stagger ?? 90;
  blocks.slice(0, 7).forEach((block, index) => playEnter(block, { ...settings, delay: (settings.delay ?? 0) + index * stagger }));
}

/**
 * Svelte action: plays {@link playEnter} whenever `key` changes (for views that stay mounted, such
 * as a kept-alive page becoming active or a tab panel whose content swaps in place).
 */
export function enterOnChange(node: HTMLElement, key: unknown) {
  let current = key;
  return {
    update(next: unknown) {
      if (Object.is(next, current)) return;
      current = next;
      playEnter(node);
    },
  };
}

/** Svelte action: the node is a view root whose content blocks arrive when it mounts (see {@link enterView}). */
export function enterViewOnMount(node: HTMLElement, options?: EnterOptions) {
  enterView(node, options);
}

/** Svelte action: plays {@link playEnter} once when the node mounts. */
export function enterOnMount(node: HTMLElement, options?: EnterOptions) {
  playEnter(node, options);
}

/** Popovers, menus and dialogs: grow from their anchor with the spring and fade out quickly. */
export function popIn(_node: Element, { y = -6, scale = 0.96, duration = 380 }: { y?: number; scale?: number; duration?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  return {
    duration,
    easing: spring,
    css: (t, u) => `opacity:${Math.min(1, t * 1.6)};transform:translateY(${u * y}px) scale(${scale + (1 - scale) * t})`,
  };
}

export function popOut(_node: Element, { duration = 140 }: { duration?: number } = {}): TransitionConfig {
  if (prefersReducedMotion()) return { duration: 0 };
  return { duration, easing: EASE_IN, css: (t) => `opacity:${t};transform:scale(${0.97 + 0.03 * t})` };
}

/** Svelte animate: keyed rows slide to their new place when a filter removes or reorders rows. */
export function listFlip(node: Element, fromTo: { from: DOMRect; to: DOMRect }): AnimationConfig {
  return flip(node, fromTo, { duration: prefersReducedMotion() ? 0 : 360, easing: cubicOut });
}

/**
 * Svelte action for a box sized by its content (a dialog that grows with its list): each new height
 * is reached with a glide instead of a jump. While it glides the box carries `is-gliding`, so it can
 * hide the overflow it would otherwise scroll for a moment.
 */
export function glideHeight(node: HTMLElement) {
  if (typeof ResizeObserver === "undefined") return;
  let settled = 0;
  let glide: Animation | null = null;
  const run = (from: number, to: number) => {
    const animation = animate(node, [{ height: `${from}px` }, { height: `${to}px` }], { duration: 480, easing: OUT_EASING });
    if (!animation) return;
    glide = animation;
    node.classList.add("is-gliding");
    animation.finished.catch(() => {}).finally(() => {
      if (glide !== animation) return;
      glide = null;
      node.classList.remove("is-gliding");
      // Content that changed during the glide gets its own glide from where this one landed.
      const now = node.offsetHeight;
      const landed = settled;
      settled = now;
      if (Math.abs(now - landed) >= 2 && !prefersReducedMotion()) run(landed, now);
    });
  };
  const observer = new ResizeObserver(() => {
    if (glide) return;
    const next = node.offsetHeight;
    const from = settled;
    settled = next;
    if (!from || Math.abs(next - from) < 2 || prefersReducedMotion()) return;
    run(from, next);
  });
  observer.observe(node);
  return {
    destroy() {
      observer.disconnect();
      const current = glide;
      glide = null;
      current?.cancel();
    },
  };
}

/** Startup handoff: the event the splash dispatches when its exit begins. */
export const SPLASH_EXIT_EVENT = "epigraph:splash-exit";

/**
 * Shared-element flight from the splash mark to the sidebar mark. A detached copy flies above the
 * dissolving splash while the real sidebar mark waits hidden, then takes over where the copy lands.
 * Returns false when there is nothing to fly to (first run, reduced motion).
 */
export function flyBrandMark(source: HTMLElement | null | undefined, target: HTMLElement | null | undefined, duration = 720): boolean {
  if (!source || !target || prefersReducedMotion()) return false;
  const from = source.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (!from.width || !to.width) return false;
  const flyer = source.cloneNode(true) as HTMLElement;
  flyer.removeAttribute("class");
  flyer.setAttribute("aria-hidden", "true");
  Object.assign(flyer.style, {
    position: "fixed",
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: "0",
    objectFit: "contain",
    zIndex: "10000",
    pointerEvents: "none",
    transformOrigin: "0 0",
    filter: getComputedStyle(source).filter,
  });
  document.body.append(flyer);
  source.style.visibility = "hidden";
  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const scale = to.width / from.width;
  const flight = animate(flyer, [
    { transform: "translate(0, 0) scale(1)", opacity: 1 },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.35}px) scale(${0.55 + scale * 0.45}) rotate(-4deg)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 1 },
  ], { duration, easing: OUT_EASING, fill: "forwards" });
  const landing = animate(target, [{ opacity: 0 }, { opacity: 0, offset: 0.88 }, { opacity: 1 }], { duration: duration + 120 });
  const finish = () => flyer.remove();
  if (flight) flight.onfinish = () => {
    animate(flyer, [{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: "forwards" })?.finished.then(finish, finish);
  };
  setTimeout(finish, duration + 600);
  return Boolean(landing || flight);
}

/**
 * The app's arrival behind the dissolving splash: the sidebar slides in, the topbar settles and the
 * page content rises block by block.
 */
export function playShellEntrance(root: ParentNode | null | undefined) {
  if (!root || prefersReducedMotion()) return;
  const sidebar = root.querySelector(".n-sidebar");
  if (sidebar) animate(sidebar, [
    { opacity: 0, transform: "translate3d(-18px,0,0)" },
    { opacity: 1, transform: "none" },
  ], { duration: 760, delay: 60, easing: SPRING_EASING, fill: "backwards" });
  root.querySelectorAll(".n-topbar").forEach((topbar) => {
    // Fixed topbars have no offsetParent; skip the ones inside kept-alive, inert pages instead.
    if (topbar.closest("[inert], [hidden]")) return;
    animate(topbar, [
      { opacity: 0, transform: "translate3d(0,-10px,0)" },
      { opacity: 1, transform: "none" },
    ], { duration: 620, delay: 120, easing: SPRING_EASING, fill: "backwards" });
  });
  playShellPageEntrance(root);
}

/** The page's part of {@link playShellEntrance}, for a shell whose page mounts a frame after it. */
export function playShellPageEntrance(root: ParentNode) {
  const page = root.querySelector(".main > .page-keepalive.is-front > *, .main > :not(.page-keepalive):not(.detail-layer), .first-run-shell");
  enterView(page, { delay: 180, y: 16, blur: 0 });
}

type ViewTransition = { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void };
type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => ViewTransition;
};

/**
 * While a view transition plays, the browser hit-tests the root element instead of the page, so a
 * click on another control would be lost. The transition ends there and the click goes on to the
 * control under the pointer.
 */
function forwardClicksDuring(transition: ViewTransition) {
  const root = document.documentElement;
  const onClick = (event: MouseEvent) => {
    if (event.target !== root) return;
    event.stopPropagation();
    const init: MouseEventInit = { bubbles: true, cancelable: true, composed: true, button: event.button, clientX: event.clientX, clientY: event.clientY };
    transition.skipTransition();
    const forward = () => {
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (!target || target === root || target.closest(":disabled, [inert]")) return;
      target.dispatchEvent(new MouseEvent("click", init));
    };
    transition.finished.then(forward, forward);
  };
  const stop = () => removeEventListener("click", onClick, true);
  addEventListener("click", onClick, true);
  transition.finished.then(stop, stop);
}

const THEME_REVEAL_MS = 900;
type ThemeChoice = { apply: () => void | Promise<void>; origin: { x: number; y: number } };
let themeReveal: { transition: ViewTransition; apply: () => void | Promise<void> } | null = null;
let nextThemeReveal: ThemeChoice | null = null;

/** Plays one reveal; when it ends, early or not, the choice that arrived meanwhile plays from its own click. */
function playThemeReveal(doc: ViewTransitionDocument & { startViewTransition: NonNullable<ViewTransitionDocument["startViewTransition"]> }, { apply, origin }: ThemeChoice) {
  const reveal = { transition: null as unknown as ViewTransition, apply };
  try {
    reveal.transition = doc.startViewTransition(() => reveal.apply());
  } catch {
    themeReveal = null;
    void apply();
    return;
  }
  const { transition } = reveal;
  themeReveal = reveal;
  const settle = () => {
    if (themeReveal !== reveal) return;
    themeReveal = null;
    const next = nextThemeReveal;
    nextThemeReveal = null;
    if (next) playThemeReveal(doc, next);
  };
  transition.finished.then(settle, settle);
  forwardClicksDuring(transition);
  const radius = Math.hypot(Math.max(origin.x, innerWidth - origin.x), Math.max(origin.y, innerHeight - origin.y));
  transition.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0 at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`] },
      { duration: THEME_REVEAL_MS, easing: OUT_EASING, pseudoElement: "::view-transition-new(root)" },
    );
  }).catch(() => {});
}

/**
 * Applies a theme change as a circle that grows from the pointer; falls back to an instant swap.
 * A choice made during a reveal ends that reveal at once (its theme lands whole) and grows from its own
 * click. Only one view transition runs at a time: transitions started on top of each other at click
 * speed piled up, and a burst of them crashed the WebView2 renderer.
 */
export function revealThemeChange(apply: () => void | Promise<void>, origin?: { x: number; y: number }) {
  const doc = document as ViewTransitionDocument;
  if (!doc.startViewTransition || prefersReducedMotion() || !origin) {
    nextThemeReveal = null;
    if (themeReveal) {
      // The skipped reveal still runs its update; it must not put its older choice back afterwards.
      themeReveal.apply = () => {};
      themeReveal.transition.skipTransition();
    }
    void apply();
    return;
  }
  const choice = { apply, origin };
  if (themeReveal) {
    // A later choice replaces one still waiting, so a burst plays at most the current reveal and the last.
    nextThemeReveal = choice;
    themeReveal.transition.skipTransition();
    return;
  }
  playThemeReveal(doc as Parameters<typeof playThemeReveal>[0], choice);
}
