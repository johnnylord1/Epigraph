import { cleanup, render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FirstRunEffectWarmup from "./FirstRunEffectWarmup.svelte";
import { firstRunLaunch } from "./firstRunLaunch.svelte";

const warmup = () => document.querySelector(".warmup");
const samples = () => Array.from(document.querySelectorAll<HTMLElement>(".warmup > .layer"));
const drawn = () => samples().filter((sample) => sample.style.display === "block").length;
const pass = (ms: number) => { vi.advanceTimersByTime(ms); flushSync(); };

describe("FirstRunEffectWarmup", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); Object.assign(firstRunLaunch, { covered: false, drawn: false, welcome: false }); });
  const covered = () => { Object.assign(firstRunLaunch, { covered: true, drawn: false, welcome: false }); return render(FirstRunEffectWarmup); };

  it("draws the samples one at a time, keeps them until the end, then removes them all", () => {
    render(FirstRunEffectWarmup);
    expect(warmup()).toBeNull();
    for (let tick = 0; tick < 500 && drawn() === 0; tick += 1) pass(10);
    expect(warmup()?.getAttribute("aria-hidden")).toBe("true");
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
    pass(10_000);
    expect(drawn()).toBe(1);
    request.mockRestore();
  });

  it("stops when it is removed halfway", () => {
    const { unmount } = render(FirstRunEffectWarmup);
    for (let tick = 0; tick < 300; tick += 1) pass(10);
    expect(drawn()).toBeGreaterThan(0);
    unmount();
    expect(warmup()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rehearses the first steps behind the launch screen, out of reach, then leaves", () => {
    covered();
    const pages = new Set<string | undefined>();
    for (let tick = 0; tick < 250; tick += 1) {
      const rehearsal = document.querySelector(".rehearsal");
      if (rehearsal) {
        expect(rehearsal.getAttribute("aria-hidden")).toBe("true");
        expect(rehearsal.hasAttribute("inert")).toBe(true);
        document.querySelectorAll<HTMLElement>(".rehearsal .page").forEach((page) => pages.add(page.dataset.page));
      }
      pass(100);
    }
    expect([...pages]).toEqual(["welcome", "theme", "entry"]);
    expect(document.querySelector(".rehearsal")).toBeNull();
  });

  const rehearsing = () => document.querySelector<HTMLElement>(".rehearsal .page")?.dataset.page ?? null;
  const passUntil = (done: () => boolean, ms = 10_000) => {
    for (let spent = 0; spent < ms && !done(); spent += 50) pass(50);
    expect(done()).toBe(true);
  };

  it("lets the launch screen leave once the slow effects are drawn, with the quick ones still to come", () => {
    covered();
    passUntil(() => firstRunLaunch.drawn);
    expect(drawn()).toBeGreaterThanOrEqual(8);
    expect(drawn()).toBeLessThan(samples().length);
  });

  it("does not hold the launch screen on a card that draws nothing", () => {
    const request = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    covered();
    pass(5900);
    expect(firstRunLaunch.drawn).toBe(false);
    pass(200);
    expect(firstRunLaunch.drawn).toBe(true);
    request.mockRestore();
  });

  it("draws nothing while the welcome comes in, then goes on behind it, and drops the rehearsal at the first step", () => {
    covered();
    passUntil(() => firstRunLaunch.drawn);
    Object.assign(firstRunLaunch, { covered: false, welcome: true });
    flushSync();
    pass(50);
    const before = drawn();
    for (let spent = 0; spent < 2000; spent += 50) pass(50);
    expect(drawn()).toBeLessThanOrEqual(before + 1);
    passUntil(() => rehearsing() === "theme");
    firstRunLaunch.welcome = false;
    flushSync();
    expect(rehearsing()).toBeNull();
  });

  it("draws the Library out of reach on a step that is already in, once, then leaves", async () => {
    const library = () => document.querySelector(".library-rehearsal");
    covered();
    passUntil(() => firstRunLaunch.drawn);
    firstRunLaunch.covered = false;
    flushSync();
    passUntil(() => drawn() === 0 && !warmup());
    expect(rehearsing()).toBeNull();
    await vi.dynamicImportSettled();
    flushSync();
    expect(library()?.getAttribute("aria-hidden")).toBe("true");
    expect(library()?.hasAttribute("inert")).toBe(true);
    passUntil(() => !library());
    pass(5000);
    expect(library()).toBeNull();
  });
});
