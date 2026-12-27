import { prefersReducedMotion } from "./motion";

/** Everything a person can press. Fields and sliders answer in their own way. */
const PRESSABLE = [
  "button", "a[href]", "summary",
  ...["button", "tab", "switch", "option", "menuitem", "menuitemradio", "menuitemcheckbox", "checkbox", "radio"].map((role) => `[role="${role}"]`),
  'input[type="checkbox"]', 'input[type="radio"]', 'label:has(input[type="checkbox"], input[type="radio"])',
].join(", ");

const PRESS_MS = 54;
const SETTLE_MS = 155;
const PRESS_EASING = "cubic-bezier(.16,.7,.28,1)";
const SETTLE_EASING = "cubic-bezier(.2,.8,.3,1)";

interface Part {
  target: Element;
  pressed: Keyframe;
  pseudoElement?: string;
}

/** Keep the hit target still, even during an edge click. Only decorative parts move. */
function pressParts(control: HTMLElement, reduced: boolean): Part[] {
  const art = control.querySelector(":scope > :is(.theme-slab, .settings-theme-art, .entry-scene)");
  const opacity = Number(getComputedStyle(control).opacity || 1);
  const parts: Part[] = [{ target: control, pressed: { opacity: opacity * (art ? 0.91 : 0.82) } }];
  if (reduced) return parts;

  if (control.matches(".fr-btn--primary, .ep-btn--primary, .n-btn-primary")) {
    // Add a shallow inner shadow without replacing the button's own glow.
    parts.push({ target: control, pressed: {
      boxShadow: "inset 0 2px 3px color-mix(in srgb, var(--color-shadow-source) 18%, transparent)",
      composite: "add",
    } });
  }

  if (art) {
    parts.push({ target: art, pressed: { scale: "0.983" } });
  } else if (control.matches('[role="switch"]')) {
    const knob = control.querySelector(".fr-switch-knob");
    const pressed = { scale: "0.84 1" };
    if (knob) parts.push({ target: knob, pressed });
    else if (control.matches(".ep-sw, .settings-toggle")) {
      parts.push({ target: control, pressed, pseudoElement: "::after" });
    }
  } else if (!control.matches('[role="tab"]')) {
    const icon = control.querySelector(":scope > :is(svg, .ep-side__ic, .material-symbols-outlined)");
    if (icon) {
      const pressed = control.classList.contains("window-controls-inline__btn")
        ? { transform: "var(--component-window-inline-button-active-transform)" }
        : { scale: "0.92" };
      parts.push({ target: icon, pressed });
    }
  }
  return parts;
}

function activationKey(event: KeyboardEvent, control: HTMLElement) {
  if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return false;
  if (event.target !== control || control.matches("label, [contenteditable=true]")) return false;
  if (event.key === " ") return !control.matches("a[href]");
  return event.key === "Enter" && !control.matches("input");
}

/** Delegated feedback only. The browser and the component still own activation and focus. */
export function pressFeedback(root: Document = document): () => void {
  const listeners = new AbortController();
  const options = { capture: true, passive: true, signal: listeners.signal };
  const effects = new Map<HTMLElement, Animation[]>();
  let held: { control: HTMLElement; input: number | string; release: () => void } | null = null;

  function cancel(control: HTMLElement) {
    for (const animation of effects.get(control) ?? []) {
      animation.onfinish = null;
      animation.cancel();
    }
    effects.delete(control);
  }

  function abort() {
    if (held) cancel(held.control);
    held = null;
    root.removeEventListener("pointermove", onMove, true);
  }

  function onDown(event: PointerEvent | KeyboardEvent) {
    const candidate = (event.target as Element | null)?.closest?.<HTMLElement>(PRESSABLE);
    if (!candidate || typeof candidate.animate !== "function") return;
    const control = candidate;
    if ("key" in event ? !activationKey(event, control) : event.button !== 0 || !event.isPrimary) return;
    if (control.matches(':disabled, [aria-disabled="true"], [data-press="off"], [data-reader-surface]') ||
        control.querySelector(":scope > input:disabled") || (control.offsetWidth > 700 && control.offsetHeight > 350)) return;

    abort();
    // Sample the resting opacity, never a previous tap's unfinished return.
    cancel(control);
    const reduced = prefersReducedMotion();
    const parts = pressParts(control, reduced);
    const animate = (down: boolean) => parts.map(({ target, pressed, pseudoElement }) =>
      target.animate(down ? [{}, pressed] : [pressed, {}], {
        duration: reduced ? 0 : down ? PRESS_MS : SETTLE_MS,
        easing: down ? PRESS_EASING : SETTLE_EASING,
        fill: down ? "forwards" : "none",
        pseudoElement,
      }));
    const press = animate(true);
    effects.set(control, press);

    function settle() {
      if (effects.get(control) !== press) return;
      cancel(control);
      if (reduced || !control.isConnected) return;
      const back = animate(false);
      effects.set(control, back);
      back[0].onfinish = () => {
        if (effects.get(control) === back) effects.delete(control);
      };
    }

    function release() {
      // A short tap still reaches full depth. Dragging out or cancelling skips it.
      if (reduced || press[0].playState === "finished") settle();
      else press[0].onfinish = settle;
    }

    held = { control, input: "key" in event ? event.key : event.pointerId, release };
    if (!("key" in event)) root.addEventListener("pointermove", onMove, options);
  }

  function onMove(event: PointerEvent) {
    if (held && held.input === event.pointerId && !held.control.contains(event.target as Node)) abort();
  }

  function onUp(event: PointerEvent | KeyboardEvent) {
    if (!held || held.input !== ("key" in event ? event.key : event.pointerId)) return;
    root.removeEventListener("pointermove", onMove, true);
    held.release();
    held = null;
  }

  root.addEventListener("pointerdown", onDown, options);
  root.addEventListener("pointerup", onUp, options);
  root.addEventListener("pointercancel", (event) => {
    if (held?.input === event.pointerId) abort();
  }, options);
  root.addEventListener("keydown", onDown, options);
  root.addEventListener("keyup", onUp, options);
  root.addEventListener("focusout", (event) => {
    if (typeof held?.input === "string" && event.target === held.control) abort();
  }, options);
  root.addEventListener("dragstart", abort, options);
  // A pointerdown often blurs the previously focused button. Only a window blur cancels it.
  window.addEventListener("blur", abort, { signal: listeners.signal });
  return () => {
    listeners.abort();
    abort();
    for (const control of effects.keys()) cancel(control);
  };
}
