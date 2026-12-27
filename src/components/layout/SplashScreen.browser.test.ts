/// <reference types="@vitest/browser/matchers" />
/// <reference types="@vitest/browser/providers/playwright" />

import { cdp, page } from "@vitest/browser/context";
import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import { setAnimationPreference } from "../../lib/motion/motion";
import SplashScreen from "./SplashScreen.svelte";
import SkyField from "../ui/SkyField.svelte";

describe("SplashScreen (browser)", () => {
  afterEach(() => setAnimationPreference(null));

  test("keeps the sky twinkling through short pauses and holds it out of sight", async () => {
    const data = document.documentElement.dataset;
    const flags = ["epigraphMotion", "epigraphBackground", "epigraphOutOfSight"] as const;
    const previous = flags.map((key) => data[key]);
    try {
      setAnimationPreference(true);
      data.epigraphOutOfSight = "false";
      const { container } = render(SkyField);
      const moving = () => container.querySelector("canvas")?.dataset.moving;
      expect(moving()).toBe("true");
      data.epigraphMotion = "idle";
      data.epigraphBackground = "true";
      await new Promise(requestAnimationFrame);
      expect(moving()).toBe("true");
      data.epigraphOutOfSight = "true";
      await expect.poll(moving).toBe("false");
      data.epigraphOutOfSight = "false";
      await expect.poll(moving).toBe("true");
      setAnimationPreference(false);
      await expect.poll(moving).toBe("false");
    } finally {
      flags.forEach((key, index) => {
        if (previous[index] === undefined) delete data[key];
        else data[key] = previous[index];
      });
    }
  });

  test("rests the sky after 45 seconds without use and wakes it on the first sign of it", async () => {
    const data = document.documentElement.dataset;
    const previous = data.epigraphOutOfSight;
    const realNow = performance.now.bind(performance);
    let ahead = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => realNow() + ahead);
    try {
      setAnimationPreference(true);
      data.epigraphOutOfSight = "false";
      const { container } = render(SkyField);
      const moving = () => container.querySelector("canvas")?.dataset.moving;
      const pause = () => new Promise((resolve) => setTimeout(resolve, 150));
      ahead += 40_000;
      await pause();
      expect(moving()).toBe("true");
      for (const event of [new PointerEvent("pointermove"), new KeyboardEvent("keydown", { key: "a" }), new WheelEvent("wheel")]) {
        ahead += 46_000;
        await expect.poll(moving).toBe("false");
        window.dispatchEvent(event);
        expect(moving()).toBe("true");
      }
      // Coming back from the tray counts as use, however long the window was away.
      data.epigraphOutOfSight = "true";
      await expect.poll(moving).toBe("false");
      ahead += 600_000;
      data.epigraphOutOfSight = "false";
      await expect.poll(moving).toBe("true");
    } finally {
      clock.mockRestore();
      if (previous === undefined) delete data.epigraphOutOfSight;
      else data.epigraphOutOfSight = previous;
    }
  });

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
    await expect.poll(() => document.querySelector<HTMLElement>(".ep-sky__stars")?.dataset.moving).toBe("false");
  });

  test("lets the sky field twinkle when animations are on", async () => {
    setAnimationPreference(true);
    render(SplashScreen, { props: { mode: "loading", statusText: "Loading", showCards: true } });
    await expect.poll(() => document.querySelector<HTMLElement>(".ep-sky__stars")?.dataset.moving).toBe("true");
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

  test.each([
    { stillPreparing: false, labels: ["Retry", "Enter anyway"] },
    { stillPreparing: true, labels: ["Enter app", "Retry"] },
  ])("puts the primary recovery action first when stillPreparing is $stillPreparing", async ({ stillPreparing, labels }) => {
    await page.viewport(800, 600);
    const onRetry = vi.fn();
    const onBypass = vi.fn();
    const { container } = render(SplashScreen, {
      props: {
        mode: "loading",
        failed: true,
        stillPreparing,
        failureTitle: stillPreparing ? "Still preparing the profile" : "Could not reach the profile",
        showCards: false,
        onRetry,
        onBypass,
      },
    });

    const buttons = [...container.querySelectorAll<HTMLButtonElement>(".launch-actions button")];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(labels);
    expect(buttons[0].classList.contains("launch-button--primary")).toBe(true);
    expect(buttons[1].classList.contains("launch-button--primary")).toBe(false);
    expect(buttons[0].getBoundingClientRect().right).toBeLessThan(buttons[1].getBoundingClientRect().left);
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(innerWidth);
      expect(box.bottom).toBeLessThanOrEqual(innerHeight);
    }

    await page.getByRole("button", { name: labels[0], exact: true }).click();
    expect(stillPreparing ? onBypass : onRetry).toHaveBeenCalledTimes(1);
    expect(stillPreparing ? onRetry : onBypass).not.toHaveBeenCalled();
    await page.getByRole("button", { name: labels[1], exact: true }).click();
    expect(onBypass).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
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

  test.each([
    { width: 800, height: 600, titleSize: "22px" },
    { width: 1024, height: 640, titleSize: "26px" },
  ])("matches the settled failure treatment without losing hit area at $width × $height", async ({ width, height, titleSize }) => {
    await page.viewport(width, height);
    const { container, rerender } = render(SplashScreen, { props: { failed: true, showCards: true } });
    const stars = container.querySelector<HTMLElement>(".ep-sky__stars")!;
    const wash = container.querySelector<HTMLElement>(".ep-sky__wash")!;
    const mark = container.querySelector<HTMLElement>(".failure-mark .brand-mark")!;
    const before = (node: HTMLElement) => getComputedStyle(node, "::before");
    const action = container.querySelector<HTMLButtonElement>(".launch-actions .launch-button--primary")!;

    expect(stars.dataset.stars).toBe("160");
    expect(getComputedStyle(stars).opacity).toBe("0.45");
    expect(before(wash).filter).toBe("blur(110px) saturate(0.3)");
    expect(getComputedStyle(mark).filter).toBe("saturate(0.25)");
    expect(getComputedStyle(mark).opacity).toBe("0.7");
    expect(getComputedStyle(container.querySelector(".launch-error h1")!).fontSize).toBe(titleSize);
    expect(action.getBoundingClientRect().height).toBeGreaterThanOrEqual(36);
    expect(before(action).height).toBe("32px");
    expect(before(action).borderRadius).toBe("8px");
    expect(mark.closest(".failure-mark")!.getAnimations({ subtree: true })).toHaveLength(0);

    await rerender({ failed: false });
    expect(container.querySelector<HTMLElement>(".ep-sky__stars")!.dataset.stars).toBe("180");
    expect(container.querySelector(".failure-mark")).toBeNull();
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
