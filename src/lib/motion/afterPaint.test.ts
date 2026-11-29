import { afterEach, describe, expect, test, vi } from "vitest";
import { afterPaint } from "./motion";

describe("afterPaint", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("commits once when the window delays an animation frame", () => {
    vi.useFakeTimers();
    const cancelFrame = vi.fn();
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 42));
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);
    const commit = vi.fn();

    afterPaint(commit);

    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(32);
    expect(commit).toHaveBeenCalledOnce();
    expect(cancelFrame).toHaveBeenCalledWith(42);
  });

  test("commits after a timely frame without running the fallback", () => {
    vi.useFakeTimers();
    const requestFrame = vi.fn((_callback: FrameRequestCallback) => 42);
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const commit = vi.fn();

    afterPaint(commit);
    requestFrame.mock.calls[0][0](0);

    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(32);
    expect(commit).toHaveBeenCalledOnce();
  });
});
