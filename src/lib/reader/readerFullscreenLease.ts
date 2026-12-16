export type ReaderFullscreenWindow = {
  label?: string;
  isFullscreen: () => Promise<boolean>;
  setFullscreen: (enabled: boolean) => Promise<void>;
};

export type ReaderFullscreenLease = {
  ready: Promise<void>;
  release: () => Promise<void>;
};

/** Enters fullscreen only when needed, then restores windowed mode only if this lease entered it. */
export function createReaderFullscreenLease(window: ReaderFullscreenWindow): ReaderFullscreenLease {
  let disposed = false;
  let enteredFullscreen = false;
  const ready = (async () => {
    try {
      const wasFullscreen = await window.isFullscreen();
      if (disposed || wasFullscreen) return;
      await window.setFullscreen(true);
      enteredFullscreen = true;
    } catch {
      // A denied or unsupported fullscreen request leaves the user's window state alone.
    }
  })();

  return {
    ready,
    async release() {
      disposed = true;
      await ready;
      if (!enteredFullscreen) return;
      enteredFullscreen = false;
      try {
        if (await window.isFullscreen()) await window.setFullscreen(false);
      } catch {
        // Closing the reader must not be blocked by a window-state restoration failure.
      }
    },
  };
}

type RetainedFullscreenLease = ReaderFullscreenLease & {
  references: number;
  releaseTimer: ReturnType<typeof setTimeout> | null;
};

const fullscreenLeases = new Map<string, RetainedFullscreenLease>();

/** Keeps comic fullscreen across the reader's chapter-key remount, then restores it when the reader leaves. */
export function retainReaderFullscreen(window: ReaderFullscreenWindow): () => void {
  const key = window.label ?? "main";
  let entry = fullscreenLeases.get(key);
  if (!entry) {
    const lease = createReaderFullscreenLease(window);
    entry = { ...lease, references: 0, releaseTimer: null };
    fullscreenLeases.set(key, entry);
  }
  if (entry.releaseTimer) {
    clearTimeout(entry.releaseTimer);
    entry.releaseTimer = null;
  }
  entry.references += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry!.references = Math.max(0, entry!.references - 1);
    if (entry!.references || entry!.releaseTimer) return;
    const retainedEntry = entry!;
    retainedEntry.releaseTimer = setTimeout(() => {
      retainedEntry.releaseTimer = null;
      if (retainedEntry.references) return;
      void retainedEntry.release().finally(() => {
        if (retainedEntry.references === 0 && fullscreenLeases.get(key) === retainedEntry) {
          fullscreenLeases.delete(key);
        }
      });
    }, 0);
  };
}
