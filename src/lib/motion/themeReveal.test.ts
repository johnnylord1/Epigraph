// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAnimationPreference } from "./motion";
import { finishThemeReveal, revealThemeChange } from "./themeReveal";

describe("revealThemeChange", () => {
  let theme = "nocturne";
  let growths: { onfinish?: () => void }[] = [];
  const page = document.createElement("div");
  const choose = (next: string) =>
    revealThemeChange(() => { theme = next; }, { theme: next, page, origin: { x: 10, y: 10 } });
  const circles = () => [...document.querySelectorAll<HTMLElement>(".theme-reveal")];

  beforeEach(() => {
    vi.useFakeTimers();
    theme = "nocturne";
    growths = [];
    page.innerHTML = '<p id="title">Page</p>';
    document.body.append(page);
    Element.prototype.animate = vi.fn(() => {
      const animation: { onfinish?: () => void } = {};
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

  it("keeps one circle and the last choice through a burst", () => {
    choose("light");
    vi.advanceTimersByTime(50);
    choose("amoled");
    choose("warm");
    vi.advanceTimersByTime(50);
    expect(circles()).toHaveLength(1);
    expect(circles()[0].dataset.theme).toBe("warm");
    // The older circles must not put their theme back.
    for (const growth of growths) growth.onfinish?.();
    expect(theme).toBe("warm");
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
