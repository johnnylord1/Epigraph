// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAnimationPreference } from "./motion";
import { finishThemeReveal, revealThemeChange } from "./themeReveal";

describe("revealThemeChange", () => {
  let theme = "nocturne";
  let growths: { onfinish?: () => void; finish: () => void }[] = [];
  const page = document.createElement("div");
  const choose = (next: string) =>
    revealThemeChange(() => { theme = next; }, { theme: next, page, origin: { x: 10, y: 10 }, choices: ".choice" });
  const circles = () => [...document.querySelectorAll<HTMLElement>(".theme-reveal")];

  beforeEach(() => {
    vi.useFakeTimers();
    theme = "nocturne";
    growths = [];
    page.innerHTML = '<p id="title">Page</p>';
    document.body.append(page);
    Element.prototype.animate = vi.fn(() => {
      const animation: (typeof growths)[number] = { finish: () => animation.onfinish?.() };
      growths.push(animation);
      return animation;
    }) as unknown as Element["animate"];
    Element.prototype.getAnimations = () => [];
    setAnimationPreference(true);
  });

  afterEach(() => {
    finishThemeReveal();
    vi.useRealTimers();
    setAnimationPreference(null);
    page.remove();
    delete (Element.prototype as Partial<Element>).animate;
    delete (Element.prototype as Partial<Element>).getAnimations;
  });

  it("shows the new theme in a copy and changes the page only once the copy covers it", () => {
    choose("light");
    vi.advanceTimersByTime(50);
    expect(circles()).toHaveLength(1);
    expect(circles()[0].dataset.theme).toBe("light");
    expect(circles()[0].inert).toBe(true);
    expect(circles()[0].querySelector("[id]")).toBeNull();
    expect(theme).toBe("nocturne");

    growths[0].onfinish!();
    expect(theme).toBe("light");
    expect(circles()).toHaveLength(1);
    vi.advanceTimersByTime(500);
    growths[1].onfinish!();
    expect(circles()).toHaveLength(0);
  });

  it.each(["pointerdown", "keydown", "wheel", "resize"])("lands the theme whole at once on %s", (type) => {
    choose("light");
    vi.advanceTimersByTime(50);
    window.dispatchEvent(new Event(type));
    expect(theme).toBe("light");
    expect(circles()).toHaveLength(0);
  });

  it("lands the theme when input comes before the circle exists", () => {
    choose("light");
    window.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(50);
    expect(theme).toBe("light");
    expect(circles()).toHaveLength(0);
  });

  const shown = () => circles().map((circle) => circle.dataset.theme);

  it("opens each choice of a burst over the last and gives the page only the final theme", () => {
    choose("light");
    vi.advanceTimersByTime(50);
    choose("warm");
    vi.advanceTimersByTime(50);
    expect(shown()).toEqual(["light", "warm"]);
    // The older circle covers the window, but its theme was left behind.
    growths[0].onfinish!();
    expect(theme).toBe("nocturne");
    growths[1].onfinish!();
    expect(theme).toBe("warm");
    expect(shown()).toEqual(["warm"]);
  });

  it("lets go of the oldest circles in a long burst", () => {
    for (const next of ["light", "warm", "amoled", "forest", "slate"]) {
      choose(next);
      vi.advanceTimersByTime(50);
    }
    expect(shown()).toEqual(["amoled", "forest", "slate"]);
    finishThemeReveal();
    expect(shown()).toEqual([]);
    expect(theme).toBe("slate");
  });

  it("keeps the circle growing when the press is on another theme", () => {
    const card = document.createElement("button");
    card.className = "choice";
    page.append(card);
    choose("light");
    vi.advanceTimersByTime(50);
    card.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(shown()).toEqual(["light"]);
    expect(theme).toBe("nocturne");
  });

  it("sinks the page around the circle until the circle covers it", () => {
    const surrounds = () => document.querySelectorAll(".theme-reveal-surround").length;
    choose("dark");
    vi.advanceTimersByTime(50);
    expect(circles()[0].previousElementSibling?.className).toBe("theme-reveal-surround");
    growths[0].onfinish!();
    expect(surrounds()).toBe(0);
    choose("light");
    vi.advanceTimersByTime(50);
    expect(surrounds()).toBe(1);
    finishThemeReveal();
    expect(surrounds()).toBe(0);
  });

  it("gives the page around the circle the theme that is leaving, also within a burst", () => {
    const leaving = () => [...document.querySelectorAll<HTMLElement>(".theme-reveal-surround")].map((element) => element.dataset.theme);
    document.documentElement.dataset.theme = "nocturne";
    choose("dark");
    vi.advanceTimersByTime(50);
    choose("light");
    vi.advanceTimersByTime(50);
    expect(leaving()).toEqual(["nocturne", "dark"]);
    finishThemeReveal();
    delete document.documentElement.dataset.theme;
  });

  it("holds the page's transitions only while it takes the theme under the copy", () => {
    const landing = () => page.classList.contains("theme-landing");
    choose("light");
    vi.advanceTimersByTime(50);
    expect(landing()).toBe(false);
    growths[0].onfinish!();
    expect(landing()).toBe(true);
    choose("dark");
    expect(landing()).toBe(false);
    vi.advanceTimersByTime(50);
    growths[1].onfinish!();
    expect(landing()).toBe(true);
    vi.advanceTimersByTime(500);
    expect(landing()).toBe(false);
  });

  it("swaps at once without motion or without a pointer", () => {
    revealThemeChange(() => { theme = "light"; });
    expect(theme).toBe("light");
    setAnimationPreference(false);
    choose("warm");
    expect(theme).toBe("warm");
    vi.advanceTimersByTime(50);
    expect(circles()).toHaveLength(0);
  });
});
