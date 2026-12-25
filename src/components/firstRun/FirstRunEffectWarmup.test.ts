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
    render(FirstRunEffectWarmup, { launching: false });
    expect(warmup()?.getAttribute("aria-hidden")).toBe("true");
    expect(drawn()).toBe(0);

    pass(1000);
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
    render(FirstRunEffectWarmup, { launching: false });
    pass(10_000);
    expect(drawn()).toBe(1);
    request.mockRestore();
  });

  it("stops when it is removed halfway", () => {
    const { unmount } = render(FirstRunEffectWarmup, { launching: false });
    pass(1100);
    unmount();
    expect(warmup()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rehearses the first steps behind the launch screen, out of reach, then leaves", () => {
    render(FirstRunEffectWarmup, { launching: true });
    pass(20_000);
    flushSync();
    const pages = new Set<string | undefined>();
    for (let tick = 0; tick < 100; tick += 1) {
      const rehearsal = document.querySelector(".rehearsal");
      if (rehearsal) {
        expect(rehearsal.getAttribute("aria-hidden")).toBe("true");
        expect(rehearsal.hasAttribute("inert")).toBe(true);
        document.querySelectorAll<HTMLElement>(".rehearsal .page").forEach((page) => pages.add(page.dataset.page));
      }
      pass(100);
    }
    expect([...pages]).toEqual(["theme", "entry"]);
    expect(document.querySelector(".rehearsal")).toBeNull();
  });

  it("drops the rehearsal when the launch screen leaves", async () => {
    const { rerender } = render(FirstRunEffectWarmup, { launching: true });
    for (let tick = 0; tick < 400 && !document.querySelector(".rehearsal"); tick += 1) pass(50);
    expect(document.querySelector(".rehearsal")).not.toBeNull();
    await rerender({ launching: false });
    expect(document.querySelector(".rehearsal")).toBeNull();
  });
});
