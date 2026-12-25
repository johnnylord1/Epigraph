import { cleanup, render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FirstRunEffectWarmup from "./FirstRunEffectWarmup.svelte";

const warmup = () => document.querySelector(".warmup");
const samples = () => document.querySelectorAll(".warmup > .layer").length;
const pass = (ms: number) => { vi.advanceTimersByTime(ms); flushSync(); };

describe("FirstRunEffectWarmup", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("adds the samples in batches, keeps them until the end, then removes them all", () => {
    render(FirstRunEffectWarmup);
    expect(warmup()).toBeNull();

    pass(900);
    expect(warmup()?.getAttribute("aria-hidden")).toBe("true");
    let shown = samples();
    expect(shown).toBeGreaterThan(0);
    for (let batch = 2; batch <= 4; batch += 1) {
      pass(700);
      expect(samples()).toBeGreaterThan(shown);
      shown = samples();
    }

    pass(3200);
    expect(warmup()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops when it is removed halfway", () => {
    const { unmount } = render(FirstRunEffectWarmup);
    pass(900);
    unmount();
    expect(warmup()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
