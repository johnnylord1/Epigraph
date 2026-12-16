export type ReaderWakeLockSentinel = {
  release: () => Promise<void> | void;
  addEventListener?: (type: "release", listener: () => void, options?: { once?: boolean }) => void;
};

export type ReaderWakeLockApi = {
  request: (type: "screen") => Promise<ReaderWakeLockSentinel>;
};

type VisibilityDocument = {
  visibilityState: string;
  addEventListener: (type: "visibilitychange", listener: () => void) => void;
  removeEventListener: (type: "visibilitychange", listener: () => void) => void;
};

type PageLifecycleTarget = {
  addEventListener: (type: "pagehide", listener: () => void) => void;
  removeEventListener: (type: "pagehide", listener: () => void) => void;
};

export type ReaderWakeLockEnvironment = {
  document?: VisibilityDocument | null;
  pageTarget?: PageLifecycleTarget | null;
  wakeLock?: ReaderWakeLockApi | null;
};

function browserWakeLock(): ReaderWakeLockApi | null {
  try {
    return (navigator as Navigator & { wakeLock?: ReaderWakeLockApi }).wakeLock ?? null;
  } catch {
    return null;
  }
}

/** Holds a screen wake lock only while this mounted reader's document is visible. */
export function bindReaderScreenWakeLock(
  enabled: boolean,
  environment: ReaderWakeLockEnvironment = {},
): () => void {
  const documentRef = environment.document === undefined
    ? (typeof document === "undefined" ? null : document)
    : environment.document;
  const pageTarget = environment.pageTarget === undefined
    ? (typeof window === "undefined" ? null : window)
    : environment.pageTarget;
  const wakeLock = environment.wakeLock === undefined ? browserWakeLock() : environment.wakeLock;
  if (!enabled || !documentRef || !wakeLock) return () => {};

  let live = true;
  let generation = 0;
  let pending = false;
  let retryWhenSettled = false;
  let sentinel: ReaderWakeLockSentinel | null = null;

  const release = () => {
    generation += 1;
    retryWhenSettled = false;
    const held = sentinel;
    sentinel = null;
    if (held) void Promise.resolve(held.release()).catch(() => {});
  };

  const acquire = () => {
    if (!live || documentRef.visibilityState !== "visible" || sentinel) return;
    if (pending) {
      retryWhenSettled = true;
      return;
    }
    pending = true;
    retryWhenSettled = false;
    const requestGeneration = ++generation;
    void wakeLock.request("screen").then((next) => {
      if (!live || requestGeneration !== generation || documentRef.visibilityState !== "visible") {
        void Promise.resolve(next.release()).catch(() => {});
        return;
      }
      sentinel = next;
      next.addEventListener?.("release", () => {
        if (sentinel !== next) return;
        sentinel = null;
        if (live && documentRef.visibilityState === "visible") acquire();
      }, { once: true });
    }).catch(() => {}).finally(() => {
      pending = false;
      if (retryWhenSettled && live && documentRef.visibilityState === "visible" && !sentinel) {
        retryWhenSettled = false;
        acquire();
      }
    });
  };

  const onVisibilityChange = () => {
    if (documentRef.visibilityState === "visible") acquire();
    else release();
  };
  const onPageHide = () => release();

  documentRef.addEventListener("visibilitychange", onVisibilityChange);
  pageTarget?.addEventListener("pagehide", onPageHide);
  acquire();

  return () => {
    live = false;
    documentRef.removeEventListener("visibilitychange", onVisibilityChange);
    pageTarget?.removeEventListener("pagehide", onPageHide);
    release();
  };
}
