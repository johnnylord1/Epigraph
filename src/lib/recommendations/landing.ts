/**
 * Lets answers that arrive close together be applied together, so the rows are ranked once for all of them.
 * An answer after a quiet moment lands at once; the ones that follow within `windowMs` share the next landing.
 */
export function createLanding(windowMs: number): () => Promise<void> {
  let lastAt = -Infinity;
  let next: Promise<void> | null = null;
  return () => {
    if (next) return next;
    // The clock can be set back; that must not hold an answer longer than the window.
    const wait = Math.min(lastAt + windowMs - Date.now(), windowMs);
    if (wait <= 0) {
      lastAt = Date.now();
      return Promise.resolve();
    }
    next = new Promise((resolve) => {
      setTimeout(() => {
        next = null;
        lastAt = Date.now();
        resolve();
      }, wait);
    });
    return next;
  };
}
