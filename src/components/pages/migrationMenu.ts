// A migration row menu floats over the dialog instead of taking room in the list, so opening it
// never grows or scrolls the dialog. It opens under its button, or above it when the dialog ends
// first, and closes on a press outside it, or when the list scrolls or the window resizes rather
// than drifting from its button. It lines up with its button's right edge, or with the left one when
// it would hang out of the dialog. Works inside the migration windows and inside `ui/Dialog`.
export function floatMenu(menu: HTMLElement, onClose: () => void) {
  let close = onClose;
  const trigger = menu.parentElement?.querySelector<HTMLButtonElement>(":scope > button[aria-expanded]");
  const body = menu.closest<HTMLElement>(".mg-body, .mgm-rows, .ep-dlg__body");
  if (!trigger) return;
  const anchor = trigger.getBoundingClientRect();
  const bounds = menu.closest<HTMLElement>(".mg-modal, .ep-dlg")?.getBoundingClientRect();
  const floor = Math.min(bounds?.bottom ?? window.innerHeight, window.innerHeight) - 8;
  menu.style.left = "0px";
  menu.style.top = "0px";
  // Where (0, 0) lands, so the placement stays right even under a transformed ancestor.
  const origin = menu.getBoundingClientRect();
  // A shared dialog zooms a tenth on wide windows: the measures are in screen pixels, the offsets are not.
  const zoom = (menu as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
  const below = anchor.bottom + 6;
  const above = anchor.top - 6 - origin.height;
  const opensUp = below + origin.height > floor && above >= 8;
  menu.dataset.side = opensUp ? "top" : "bottom";
  const alignedRight = anchor.right - origin.width;
  const left = alignedRight >= (bounds?.left ?? 0) + 8 ? alignedRight : Math.max(8, anchor.left);
  menu.style.left = `${(left - origin.left) / zoom}px`;
  menu.style.top = `${((opensUp ? above : below) - origin.top) / zoom}px`;
  const onDismiss = () => close();
  const closeOutside = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (target && !menu.contains(target) && !trigger.contains(target)) close();
  };
  body?.addEventListener("scroll", onDismiss, { passive: true });
  window.addEventListener("resize", onDismiss);
  document.addEventListener("pointerdown", closeOutside, true);
  return {
    update(next: () => void) { close = next; },
    destroy() {
      body?.removeEventListener("scroll", onDismiss);
      window.removeEventListener("resize", onDismiss);
      document.removeEventListener("pointerdown", closeOutside, true);
    },
  };
}
