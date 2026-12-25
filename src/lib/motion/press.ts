import { prefersReducedMotion } from "./motion";

/** Everything a person can press. Fields and sliders answer in their own way. */
const PRESSABLE = [
  "button", "a[href]", "summary",
  ...["button", "tab", "switch", "option", "menuitem", "menuitemradio", "menuitemcheckbox", "checkbox", "radio"].map((role) => `[role="${role}"]`),
  'input[type="checkbox"]', 'input[type="radio"]', 'label:has(input[type="checkbox"], input[type="radio"])',
].join(", ");

const PRESS_MS = 70;
const SETTLE_MS = 280;
const PRESS_EASING = "cubic-bezier(.2,0,.4,1)";
const SETTLE_EASING = "cubic-bezier(.22,1,.36,1)";
/** Up to this size a control is an icon, and needs a deeper press to show it. */
const ICON_PX = 48;
/** A reader page or another surface this big is not a control that moves under the finger. */
const SURFACE_PX = 700;

/** How far a control of this size gives: 10% for an icon, 4% for a button, and at most 6px for a wide row. */
export function pressDepth(width: number, height: number): number {
  if (Math.max(width, height) <= ICON_PX) return 0.9;
  return 1 - Math.min(0.04, 6 / Math.max(width, height));
}

/** How much light a pressed control loses: a picture less than a line of text. */
const pressDim = (width: number, height: number) => (width * height > 20_000 ? 0.86 : 0.72);

/**
 * One press for the whole app: a control sinks and dims under the pointer, and settles when it is let go.
 * It is delegated from the document, so no control has to ask for it and a new one cannot be forgotten.
 * A press always gets to its full depth before it settles: with `:active` alone a quick click let go
 * halfway and showed next to nothing. `data-press="off"` leaves a control out.
 */
export function pressFeedback(root: Document = document): () => void {
  let release: (() => void) | null = null;

  const onDown = (event: PointerEvent) => {
    release?.();
    if (event.button !== 0 || !event.isPrimary) return;
    const control = (event.target as Element | null)?.closest?.<HTMLElement>(PRESSABLE);
    if (!control || control.dataset.press === "off" || typeof control.animate !== "function") return;
    if (control.matches(':disabled, [aria-disabled="true"]') || control.querySelector(":scope > input:disabled")) return;
    const { offsetWidth: width, offsetHeight: height } = control;
    if (width > SURFACE_PX && height > SURFACE_PX / 2) return;

    const pressed: Keyframe = { opacity: Number(getComputedStyle(control).opacity || 1) * pressDim(width, height) };
    if (!prefersReducedMotion()) pressed.scale = String(pressDepth(width, height));
    // The missing keyframe is the control's own style, also while a transition of its own changes it.
    const press = control.animate([{}, pressed], { duration: PRESS_MS, easing: PRESS_EASING, fill: "forwards" });

    const settle = () => {
      control.animate([pressed, {}], { duration: SETTLE_MS, easing: SETTLE_EASING });
      press.cancel();
    };
    const letGo = () => {
      if (release !== letGo) return;
      release = null;
      root.removeEventListener("pointermove", onMove, true);
      if (press.playState === "finished") settle();
      else press.onfinish = settle;
    };
    const onMove = (move: PointerEvent) => {
      if (!control.contains(move.target as Node | null)) letGo();
    };
    release = letGo;
    root.addEventListener("pointermove", onMove, { capture: true, passive: true });
  };
  const onUp = () => release?.();

  const ends = ["pointerup", "pointercancel", "dragstart"] as const;
  root.addEventListener("pointerdown", onDown, { capture: true, passive: true });
  for (const type of ends) root.addEventListener(type, onUp, { capture: true, passive: true });
  window.addEventListener("blur", onUp);
  return () => {
    onUp();
    root.removeEventListener("pointerdown", onDown, true);
    for (const type of ends) root.removeEventListener(type, onUp, true);
    window.removeEventListener("blur", onUp);
  };
}
