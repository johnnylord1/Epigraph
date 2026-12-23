const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled]):not([type=\"hidden\"])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[contenteditable=\"true\"]",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

interface DialogFocusBoundaryOptions {
  dialog: HTMLElement;
  isolationRoot: HTMLElement;
  initialFocus?: HTMLElement | null;
  /** The dialog itself takes the first focus, so no control looks active and Enter reaches the dialog's own keys. */
  focusDialog?: boolean;
}

interface FocusEntry {
  dialog: HTMLElement;
  isolationRoot: HTMLElement;
  previousFocus: HTMLElement | null;
  openerBoundary: FocusEntry | null;
  initialFocus: HTMLElement | null;
  focusDialog: boolean;
}

interface FocusStack {
  entries: FocusEntry[];
  ownedInert: Set<HTMLElement>;
}

const stacks = new WeakMap<Document, FocusStack>();

function activeEntry(stack: FocusStack | undefined): FocusEntry | undefined {
  return stack?.entries.findLast((entry) => entry.dialog.isConnected);
}

export function isTopDialogFocusBoundary(dialog: HTMLElement | undefined): boolean {
  return Boolean(dialog && activeEntry(stacks.get(dialog.ownerDocument))?.dialog === dialog);
}

export function hasDialogFocusBoundary(ownerDocument: Document): boolean {
  return Boolean(activeEntry(stacks.get(ownerDocument)));
}

function isFocusable(element: HTMLElement): boolean {
  return element.tabIndex >= 0
    && !element.hidden
    && element.getClientRects().length > 0
    && element.ownerDocument.defaultView?.getComputedStyle(element).visibility !== "hidden"
    && element.getAttribute("aria-disabled") !== "true"
    && !element.closest("[hidden], [inert], [aria-hidden=\"true\"]");
}

function focusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isFocusable);
}

function focusIfAvailable(element: HTMLElement | null): boolean {
  if (!element?.isConnected || element.closest("[hidden], [inert], [aria-hidden=\"true\"]")) return false;
  element.focus({ preventScroll: true });
  return element.ownerDocument.activeElement === element;
}

function focusEntry(entry: FocusEntry): void {
  const next = entry.focusDialog
    ? entry.dialog
    : entry.initialFocus && isFocusable(entry.initialFocus)
      ? entry.initialFocus
      : focusableElements(entry.dialog)[0] ?? entry.dialog;
  focusIfAvailable(next);
}

function updateIsolation(stack: FocusStack): void {
  const desired = new Set<HTMLElement>();
  let branch = activeEntry(stack)?.isolationRoot;
  while (branch?.parentElement) {
    const parent: HTMLElement = branch.parentElement;
    for (const sibling of parent.children) {
      if (sibling !== branch && sibling instanceof HTMLElement) desired.add(sibling);
    }
    branch = parent;
    if (parent === parent.ownerDocument.body) break;
  }

  // Release only inert attributes that this stack itself set.
  for (const element of stack.ownedInert) {
    if (desired.has(element)) continue;
    element.inert = false;
    stack.ownedInert.delete(element);
  }
  for (const element of desired) {
    if (element.inert) continue;
    element.inert = true;
    stack.ownedInert.add(element);
  }
}

export function createDialogFocusBoundary({
  dialog,
  isolationRoot,
  initialFocus = null,
  focusDialog = false,
}: DialogFocusBoundaryOptions): () => void {
  const ownerDocument = dialog.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const stack: FocusStack = stacks.get(ownerDocument) ?? { entries: [], ownedInert: new Set<HTMLElement>() };
  stacks.set(ownerDocument, stack);
  const previousFocus = ownerDocument.activeElement instanceof HTMLElement ? ownerDocument.activeElement : null;
  const entry: FocusEntry = {
    dialog,
    isolationRoot,
    previousFocus,
    openerBoundary: stack.entries.findLast((candidate) => candidate.dialog.contains(previousFocus)) ?? null,
    initialFocus,
    focusDialog,
  };
  stack.entries.push(entry);
  updateIsolation(stack);

  const initialFocusTimer = ownerWindow.setTimeout(() => {
    if (activeEntry(stack) === entry) focusEntry(entry);
  });

  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== "Tab" || activeEntry(stack) !== entry) return;

    const items = focusableElements(dialog);
    const active = ownerDocument.activeElement;
    const index = items.findIndex((item) => item === active);
    if (!items.length) {
      event.preventDefault();
      focusIfAvailable(dialog);
    } else if (event.shiftKey && index <= 0) {
      event.preventDefault();
      focusIfAvailable(items[items.length - 1]);
    } else if (!event.shiftKey && (index < 0 || index === items.length - 1)) {
      event.preventDefault();
      focusIfAvailable(items[0]);
    }
  }

  ownerDocument.addEventListener("keydown", handleKeydown, true);
  return () => {
    ownerWindow.clearTimeout(initialFocusTimer);
    ownerDocument.removeEventListener("keydown", handleKeydown, true);

    const index = stack.entries.indexOf(entry);
    if (index < 0) return;
    // Svelte may detach the node before its disposer runs. Use stack order, not DOM liveness.
    const wasTop = index === stack.entries.length - 1;
    stack.entries.splice(index, 1);
    updateIsolation(stack);
    const next = activeEntry(stack);
    if (!stack.entries.length) stacks.delete(ownerDocument);
    if (!wasTop) return;

    // A lower modal can be closed by its owner before the top one. Follow the original
    // opener chain through removed layers rather than focusing a detached button.
    let previous = entry.previousFocus;
    let opener = entry.openerBoundary;
    while (opener && !stack.entries.includes(opener)) {
      previous = opener.previousFocus;
      opener = opener.openerBoundary;
    }
    if (next) {
      if (!next.dialog.contains(previous) || !focusIfAvailable(previous)) focusEntry(next);
    } else {
      focusIfAvailable(previous);
    }
  };
}
