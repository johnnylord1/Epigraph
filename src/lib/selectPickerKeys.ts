/**
 * While a select's list is open the focus is on one of its options, and the list answers the keys by
 * itself. Nothing else may hear them: Escape would also close the dialog behind the list, and the
 * arrows would turn the reader's page.
 */
export function installSelectPickerKeyGuard(target: Window = window): () => void {
  const guard = (event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest("option")) event.stopImmediatePropagation();
  };
  target.addEventListener("keydown", guard, true);
  target.addEventListener("keyup", guard, true);
  return () => {
    target.removeEventListener("keydown", guard, true);
    target.removeEventListener("keyup", guard, true);
  };
}
