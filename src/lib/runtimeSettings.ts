import type { Settings } from "../store/state.svelte";

export type AppearanceSettings = Pick<
  Settings,
  "theme" | "accentHue" | "titleFont" | "coverGlow" | "blurDialogs"
>;

export interface AppearanceRoot {
  style: Pick<CSSStyleDeclaration, "setProperty" | "removeProperty">;
  dataset: DOMStringMap;
}

const DISPLAY_FONTS: Record<NonNullable<Settings["titleFont"]>, string> = {
  newsreader: '"Newsreader", "Literata", Georgia, serif',
  literata: '"Literata", "Newsreader", Georgia, serif',
  inter: '"Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
};

const ACCENT_HUES = new Set([293, 250, 200, 160, 75, 25, 0]);

/** Applies saved appearance overrides; unset values return control to the active theme. */
export function applyAppearanceSettings(settings: AppearanceSettings, root: AppearanceRoot) {
  // Reading the theme makes callers' reactive effects rerun when the theme changes.
  void settings.theme;

  const hue = settings.accentHue;
  if (typeof hue !== "number" || hue === 293 || !ACCENT_HUES.has(hue)) {
    root.style.removeProperty("--ep-accent");
    root.style.removeProperty("--ep-accent-soft");
  } else {
    root.style.setProperty("--ep-accent", `var(--ep-accent-swatch-${hue})`);
    root.style.setProperty(
      "--ep-accent-soft",
      `color-mix(in oklch, var(--ep-accent-swatch-${hue}) 14%, transparent)`,
    );
  }

  const titleFont = settings.titleFont ? DISPLAY_FONTS[settings.titleFont] : undefined;
  if (titleFont) root.style.setProperty("--ep-font-display", titleFont);
  else root.style.removeProperty("--ep-font-display");

  if (typeof settings.coverGlow === "boolean") root.dataset.epigraphCoverGlow = String(settings.coverGlow);
  else delete root.dataset.epigraphCoverGlow;

  if (typeof settings.blurDialogs === "boolean") root.dataset.epigraphBlurDialogs = String(settings.blurDialogs);
  else delete root.dataset.epigraphBlurDialogs;
}

export type PerformanceSettings = Pick<Settings, "performanceMode" | "preloadPages" | "uiAnimations">;

export interface ResolvedPerformanceSettings {
  /** Page count used by the comics reader; the stored value is never changed. */
  preloadPages: number;
  /** `null` means follow the operating system's reduced-motion preference. */
  uiAnimations: boolean | null;
}

export function resolvePerformanceSettings(
  settings: PerformanceSettings,
  basePreloadPages = settings.preloadPages,
): ResolvedPerformanceSettings {
  const mode = settings.performanceMode ?? "balanced";
  const savedPreloadPages = Number.isFinite(basePreloadPages)
    ? Math.max(0, Math.min(10, Math.trunc(basePreloadPages ?? 3)))
    : 3;

  const preloadPages = mode === "eco"
    ? Math.min(savedPreloadPages, 1)
    : mode === "fast"
      ? Math.max(savedPreloadPages, 6)
      : savedPreloadPages;

  const uiAnimations = typeof settings.uiAnimations === "boolean"
    ? settings.uiAnimations
    : mode === "eco"
      ? false
      : null;

  return { preloadPages, uiAnimations };
}
