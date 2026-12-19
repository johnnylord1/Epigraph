/// <reference types="@vitest/browser/matchers" />

import { cdp, page } from "@vitest/browser/context";
import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import { setAnimationPreference } from "../../lib/motion/motion";
import SplashScreen from "./SplashScreen.svelte";

describe("SplashScreen (browser)", () => {
  afterEach(() => setAnimationPreference(null));

  test("keeps the window controls at the screen edge and outside the dismiss action", async () => {
    await page.viewport(1280, 800);
    const { container } = render(SplashScreen, { props: { mode: "idle", onDismiss: () => {} } });
    const buttons = container.querySelectorAll<HTMLButtonElement>(".launch-titlebar button");
    expect(buttons).toHaveLength(3);
    const close = buttons[2];
    expect(close.getBoundingClientRect().right).toBeCloseTo(window.innerWidth, 0);
    expect(document.elementFromPoint(window.innerWidth - 1, 1)).toBe(close);
    expect(close.closest('[role="button"]')).toBeNull();
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    close.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
  });

  test("keeps the sky field still when animations are turned off", async () => {
    setAnimationPreference(false);
    render(SplashScreen, { props: { mode: "loading", statusText: "Loading", showCards: true } });
    await expect.poll(() => document.querySelectorAll(".ep-sky__dot").length).toBeGreaterThan(0);
    expect(getComputedStyle(document.querySelector(".ep-sky__dot")!).animationName).toBe("none");
  });

  test("lets the sky field twinkle when animations are on", async () => {
    setAnimationPreference(true);
    render(SplashScreen, { props: { mode: "loading", statusText: "Loading", showCards: true } });
    await expect.poll(() => document.querySelectorAll(".ep-sky__dot").length).toBeGreaterThan(0);
    expect(getComputedStyle(document.querySelector(".ep-sky__dot")!).animationName).toContain("ep-star-twinkle");
  });

  test("renders the approved splash shell in loading state", async () => {
    render(SplashScreen, {
      props: {
        mode: "loading",
        statusText: "Initializing profile",
        showCards: true,
      },
    });

    const loadingValue = document.querySelector(".launch-opening .launch-status");

    expect(loadingValue).toBeTruthy();
    await expect.element(page.elementLocator(loadingValue!)).toBeVisible();
    expect(document.querySelector(".launch-foot")).toBeTruthy();
    expect(document.querySelector(".brand-mark")).toBeTruthy();
  });

  test("keeps the default palette whatever theme is active", async () => {
    const root = document.documentElement;
    const previousTheme = root.dataset.theme;
    root.dataset.theme = "light";
    root.style.setProperty("--component-splash-ink-source", "rgb(1, 2, 3)");
    root.style.setProperty("--component-splash-background-base-source", "rgb(250, 250, 250)");
    root.style.setProperty("--color-highlight-source", "rgb(4, 5, 6)");
    try {
      render(SplashScreen, { props: { mode: "loading", statusText: "Loading", showCards: false } });
      const stage = document.querySelector<HTMLElement>(".epigraph-port--splash");
      expect(stage).toBeTruthy();
      const style = getComputedStyle(stage!);
      expect(style.getPropertyValue("--component-splash-ink-source").trim()).toBe("#efeaff");
      expect(style.getPropertyValue("--color-highlight-source").trim()).toBe("#ffffff");
      expect(style.getPropertyValue("--component-splash-background-base-source").trim()).toBe("#030306");
    } finally {
      root.style.removeProperty("--component-splash-ink-source");
      root.style.removeProperty("--component-splash-background-base-source");
      root.style.removeProperty("--color-highlight-source");
      if (previousTheme === undefined) delete root.dataset.theme;
      else root.dataset.theme = previousTheme;
    }
  });

  test("renders the error shell with visible runtime actions", async () => {
    render(SplashScreen, {
      props: {
        mode: "loading",
        failed: true,
        failureTitle: "Could not reach server",
        failureDetail: "Epigraph couldn't reach the selected local profile.",
        showCards: false,
      },
    });

    await expect.element(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Enter app" })).toBeVisible();
  });

  test("renders the not-configured failsafe without changing its visual contract", async () => {
    render(SplashScreen, {
      props: {
        mode: "loading",
        notConfigured: true,
        failureTitle: "Server not configured",
        failureDetail: "Choose a profile before retrying.",
        showCards: false,
      },
    });

    await expect.element(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Enter app" })).toBeVisible();
  });

  test("plays the approved profile-failure glitch, then settles the mark and clears the bands", async () => {
    const media = cdp();
    await media.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    const html = document.documentElement;
    delete html.dataset.testReducedMotion;
    try {
      const { container, rerender } = render(SplashScreen, { props: { failed: true, showCards: false } });
      const mark = container.querySelector<HTMLElement>(".launch-error .failure-mark");
      expect(mark).toBeTruthy();
      const layers = [...mark!.querySelectorAll<HTMLElement>(".failure-layer")];
      const bands = [...mark!.querySelectorAll<HTMLElement>(".failure-band")];
      const animations = mark!.getAnimations({ subtree: true });
      expect(layers).toHaveLength(3);
      expect(bands).toHaveLength(5);
      expect(animations.length).toBeGreaterThanOrEqual(9);
      const seek = async (time: number) => {
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = time;
        }
        await Promise.all(animations.map((animation) => animation.ready));
      };
      const visible = (node: HTMLElement) => Number(getComputedStyle(node).opacity) > 0.1;
      await seek(1900);
      expect([...layers, ...bands].some(visible)).toBe(false);
      await seek(2080);
      expect(layers.every(visible)).toBe(true);
      expect(layers.every((layer) => getComputedStyle(layer).clipPath.startsWith("inset("))).toBe(true);
      expect(bands.filter(visible).length).toBeGreaterThanOrEqual(3);
      await seek(3500);
      expect([...layers, ...bands].some(visible)).toBe(false);

      setAnimationPreference(false);
      expect(mark!.getAnimations({ subtree: true })).toHaveLength(0);
      expect([...layers, ...bands].some(visible)).toBe(false);
      setAnimationPreference(null);
      await rerender({ failed: false });
      expect(container.querySelector(".failure-mark")).toBeNull();
      expect(container.querySelector(".launch-opening .brand-mark")).toBeTruthy();
    } finally {
      html.dataset.testReducedMotion = "true";
      await media.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    }
  });

  test("keeps the failed profile mark static when the system requests less motion", () => {
    const { container } = render(SplashScreen, { props: { failed: true, showCards: false } });
    const mark = container.querySelector<HTMLElement>(".failure-mark");
    expect(mark).toBeTruthy();
    expect(mark!.getAnimations({ subtree: true })).toHaveLength(0);
    expect([...mark!.querySelectorAll<HTMLElement>(".failure-layer, .failure-band")]
      .every((element) => Number(getComputedStyle(element).opacity) === 0)).toBe(true);
    expect(mark!.querySelector(".brand-mark")).toBeTruthy();
  });
});
