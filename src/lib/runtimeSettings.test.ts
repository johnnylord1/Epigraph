import { describe, expect, it } from "vitest";
import { applyAppearanceSettings, resolvePerformanceSettings, type AppearanceRoot } from "./runtimeSettings";

function makeRoot() {
  const properties = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const root = {
    style: {
      setProperty: (name: string, value: string) => properties.set(name, value),
      removeProperty: (name: string) => properties.delete(name),
    },
    dataset,
  } as unknown as AppearanceRoot;
  return { root, properties, dataset };
}

describe("applyAppearanceSettings", () => {
  it("applies saved values with the same live values as the settings controls", () => {
    const { root, properties, dataset } = makeRoot();

    applyAppearanceSettings({
      theme: "nocturne",
      accentHue: 250,
      titleFont: "literata",
      coverGlow: false,
      blurDialogs: false,
    }, root);

    expect(properties.get("--ep-accent")).toBe("var(--ep-accent-swatch-250)");
    expect(properties.get("--ep-accent-soft")).toContain("ep-accent-swatch-250");
    expect(properties.get("--ep-font-display")).toBe('"Literata", "Newsreader", Georgia, serif');
    expect(dataset.epigraphCoverGlow).toBe("false");
    expect(dataset.epigraphBlurDialogs).toBe("false");
  });

  it("clears inline overrides and attributes when the theme owns the unset values", () => {
    const { root, properties, dataset } = makeRoot();
    applyAppearanceSettings({ theme: "nocturne", accentHue: 250, titleFont: "inter", coverGlow: false, blurDialogs: false }, root);

    applyAppearanceSettings({ theme: "custom:test", accentHue: null, titleFont: undefined, coverGlow: undefined, blurDialogs: undefined }, root);

    expect(properties.has("--ep-accent")).toBe(false);
    expect(properties.has("--ep-accent-soft")).toBe(false);
    expect(properties.has("--ep-font-display")).toBe(false);
    expect(dataset.epigraphCoverGlow).toBeUndefined();
    expect(dataset.epigraphBlurDialogs).toBeUndefined();
  });

  it("uses the theme's accent when the explicit hue is 293", () => {
    const { root, properties } = makeRoot();
    applyAppearanceSettings({ theme: "nocturne", accentHue: 293, titleFont: undefined, coverGlow: undefined, blurDialogs: undefined }, root);
    expect(properties.has("--ep-accent")).toBe(false);
    expect(properties.has("--ep-accent-soft")).toBe(false);
  });
});

describe("resolvePerformanceSettings", () => {
  it("preserves today's settings in unset and balanced modes", () => {
    expect(resolvePerformanceSettings({ performanceMode: undefined, preloadPages: 4, uiAnimations: undefined }))
      .toEqual({ preloadPages: 4, uiAnimations: null });
    expect(resolvePerformanceSettings({ performanceMode: "balanced", preloadPages: 4, uiAnimations: true }))
      .toEqual({ preloadPages: 4, uiAnimations: true });
  });

  it("caps eco preloads and reduces motion only when the user left motion unset", () => {
    expect(resolvePerformanceSettings({ performanceMode: "eco", preloadPages: 7, uiAnimations: undefined }))
      .toEqual({ preloadPages: 1, uiAnimations: false });
    expect(resolvePerformanceSettings({ performanceMode: "eco", preloadPages: 0, uiAnimations: true }))
      .toEqual({ preloadPages: 0, uiAnimations: true });
    expect(resolvePerformanceSettings({ performanceMode: "eco", preloadPages: 7, uiAnimations: false }))
      .toEqual({ preloadPages: 1, uiAnimations: false });
  });

  it("raises fast preloads to six without changing the saved input", () => {
    const settings = { performanceMode: "fast" as const, preloadPages: 2, uiAnimations: undefined };
    expect(resolvePerformanceSettings(settings)).toEqual({ preloadPages: 6, uiAnimations: null });
    expect(settings.preloadPages).toBe(2);
  });

  it("clamps the effective preload count to the reader's supported range", () => {
    expect(resolvePerformanceSettings({ performanceMode: "fast", preloadPages: 14, uiAnimations: undefined }).preloadPages).toBe(10);
    expect(resolvePerformanceSettings({ performanceMode: "eco", preloadPages: -3, uiAnimations: undefined }).preloadPages).toBe(0);
  });
});
