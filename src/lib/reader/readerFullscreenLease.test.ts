import { describe, expect, it, vi } from "vitest";
import { createReaderFullscreenLease, retainReaderFullscreen } from "./readerFullscreenLease";

function fullscreenWindow(initial = false) {
  let fullscreen = initial;
  const setFullscreen = vi.fn(async (enabled: boolean) => { fullscreen = enabled; });
  return {
    label: "main",
    isFullscreen: vi.fn(async () => fullscreen),
    setFullscreen,
    fullscreen: () => fullscreen,
  };
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("reader fullscreen lease", () => {
  it("restores windowed mode only when the reader entered fullscreen", async () => {
    const appWindow = fullscreenWindow();
    const lease = createReaderFullscreenLease(appWindow);
    await lease.ready;
    expect(appWindow.fullscreen()).toBe(true);
    await lease.release();
    expect(appWindow.fullscreen()).toBe(false);
    expect(appWindow.setFullscreen.mock.calls).toEqual([[true], [false]]);
  });

  it("leaves pre-existing fullscreen and a user's manual exit alone", async () => {
    const initiallyFullscreen = fullscreenWindow(true);
    const existingLease = createReaderFullscreenLease(initiallyFullscreen);
    await existingLease.ready;
    await existingLease.release();
    expect(initiallyFullscreen.fullscreen()).toBe(true);
    expect(initiallyFullscreen.setFullscreen).not.toHaveBeenCalled();

    const userExitWindow = fullscreenWindow();
    const userExitLease = createReaderFullscreenLease(userExitWindow);
    await userExitLease.ready;
    await userExitWindow.setFullscreen(false);
    await userExitLease.release();
    expect(userExitWindow.setFullscreen.mock.calls).toEqual([[true], [false]]);
  });

  it("keeps fullscreen across the comic reader's keyed chapter remount", async () => {
    const appWindow = fullscreenWindow();
    const releaseFirst = retainReaderFullscreen(appWindow);
    await Promise.resolve();
    await Promise.resolve();
    expect(appWindow.fullscreen()).toBe(true);
    releaseFirst();
    const releaseNext = retainReaderFullscreen(appWindow);
    await nextTask();
    expect(appWindow.fullscreen()).toBe(true);

    releaseNext();
    await nextTask();
    expect(appWindow.fullscreen()).toBe(false);
    expect(appWindow.setFullscreen.mock.calls).toEqual([[true], [false]]);
  });
});
