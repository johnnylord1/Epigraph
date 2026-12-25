import { cleanup, render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FirstRunEffectWarmup from "./FirstRunEffectWarmup.svelte";

const warmup = () => document.querySelector(".warmup");
const samples = () => Array.from(document.querySelectorAll<HTMLElement>(".warmup > .layer"));
const drawn = () => samples().filter((sample) => sample.style.display === "block").length;
const pass = (ms: number) => { vi.advanceTimersByTime(ms); flushSync(); };

describe("FirstRunEffectWarmup", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("draws the samples one at a time, keeps them until the end, then removes them all", () => {
    render(FirstRunEffectWarmup);
    expect(warmup()?.getAttribute("aria-hidden")).toBe("true");
    expect(drawn()).toBe(0);

    pass(600);
    const total = samples().length;
    let before = drawn();
    expect(before).toBe(1);
    for (let tick = 0; tick < 2000 && drawn() < total; tick += 1) {
      pass(10);
      expect(drawn() - before).toBeGreaterThanOrEqual(0);
      expect(drawn() - before).toBeLessThanOrEqual(1);
      before = drawn();
    }
    expect(drawn()).toBe(total);

    pass(3000);
    expect(warmup()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits for the frames of a busy graphics card before drawing the next sample", () => {
    const request = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    render(FirstRunEffectWarmup);
    pass(10_000);
    expect(drawn()).toBe(1);
    request.mockRestore();
  });

  it("stops when it is removed halfway", () => {
    const { unmount } = render(FirstRunEffectWarmup);
    pass(700);
    unmount();
    expect(warmup()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
