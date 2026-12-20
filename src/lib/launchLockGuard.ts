// While a PIN lock screen is up, the app under it must not take any key. The shell, the palette and
// many panels listen for keys on `window`, so the guard listens there too, in the capture phase and
// before anything else (main.ts installs it first): it stops every keydown and hands it to the lock.
// Default actions are left alone, so Enter or Space still press the lock screen's own buttons.

export interface LaunchLockHolder {
  onKeydown: (event: KeyboardEvent) => void;
  /** The lock screen's own elements; Tab cycles only through what they hold. */
  roots: () => (HTMLElement | null | undefined)[];
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const holders: LaunchLockHolder[] = [];
let installedOn: Window | null = null;

export function installLaunchLockGuard(target: Window = window): void {
  if (installedOn === target) return;
  installedOn?.removeEventListener("keydown", guardKeydown, true);
  installedOn = target;
  target.addEventListener("keydown", guardKeydown, true);
}

export function holdLaunchLock(holder: LaunchLockHolder): () => void {
  if (typeof window !== "undefined" && !installedOn) installLaunchLockGuard(window);
  holders.push(holder);
  const active = document.activeElement;
  if (active instanceof HTMLElement && !lockRoots(holder).some((root) => root.contains(active))) active.blur();
  return () => {
    const index = holders.indexOf(holder);
    if (index >= 0) holders.splice(index, 1);
  };
}

export function isLaunchLocked(): boolean {
  return holders.length > 0;
}

function lockRoots(holder: LaunchLockHolder): HTMLElement[] {
  return holder.roots().filter((root): root is HTMLElement => root instanceof HTMLElement);
}

function guardKeydown(event: KeyboardEvent): void {
  const holder = holders.at(-1);
  if (!holder) return;
  event.stopImmediatePropagation();
  if (event.key === "Tab") {
    event.preventDefault();
    moveFocus(lockRoots(holder), event.shiftKey);
    return;
  }
  holder.onKeydown(event);
}

function moveFocus(roots: HTMLElement[], backwards: boolean): void {
  const items = roots
    .flatMap((root) => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)])
    .filter((item) => item.getClientRects().length > 0 && !item.closest("[inert]"));
  if (items.length === 0) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  const next = backwards
    ? (index <= 0 ? items.length - 1 : index - 1)
    : (index + 1) % items.length;
  items[next].focus();
}
