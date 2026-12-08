export const BUILTIN_THEME_IDS = [
  "nocturne",
  "dark",
  "amoled",
  "midnight",
  "slate",
  "forest",
  "ocean",
  "rosewood",
  "dusk",
  "warm",
  "high-contrast",
  "light",
  "mist",
  "sepia",
  "light-contrast",
] as const;

export type BuiltinTheme = (typeof BUILTIN_THEME_IDS)[number];
export type Theme = BuiltinTheme | string;
export type ThemeMotionPreset = "minimal" | "soft" | "expressive";
export const DEFAULT_BUILTIN_THEME_ID: BuiltinTheme = "nocturne";

export interface ThemeTokens {
  "bg-void": string;
  "bg-base": string;
  "bg-surface": string;
  "bg-raised": string;
  "bg-overlay": string;
  "bg-subtle": string;
  "border-dim": string;
  "border-base": string;
  "border-strong": string;
  "border-focus": string;
  "text-primary": string;
  "text-secondary": string;
  "text-muted": string;
  "text-faint": string;
  "text-disabled": string;
  "text-tertiary": string;
  "text-inverse": string;
  "accent": string;
  "accent-dim": string;
  "accent-muted": string;
  "accent-fg": string;
  "accent-bright": string;
  "color-error": string;
  "color-error-bg": string;
  "color-success": string;
  "color-success-bg": string;
  "color-warning": string;
  "color-warning-bg": string;
  "color-danger": string;
  "color-danger-bg": string;
  "color-info": string;
  "color-info-bg": string;
  "color-background": string;
  "color-background-void": string;
  "color-surface": string;
  "color-surface-secondary": string;
  "color-elevated": string;
  "color-card": string;
  "color-modal": string;
  "color-popover": string;
  "color-menu": string;
  "color-overlay": string;
  "color-border": string;
  "color-outline": string;
  "color-divider": string;
  "color-accent": string;
  "color-accent-muted": string;
  "color-shadow-source": string;
  "color-highlight-source": string;
}

export interface HudThemeTokens {
  "hud-control-height": string;
  "hud-icon-button-size": string;
  "hud-control-radius": string;
  "hud-chip-radius": string;
  "hud-popover-radius": string;
  "hud-status-radius": string;
  "hud-toast-radius": string;
  "hud-chapter-row-radius": string;
  "hud-surface-opacity": string;
  "hud-sidebar-width": string;
  "hud-toolbar-gap": string;
  "hud-reader-chrome-opacity": string;
  "hud-selection-bg": string;
  "hud-selection-border": string;
  "hud-progress-height": string;
}

export interface EpThemeTokens {
  "ep-bg-base": string;
  "ep-bg-canvas": string;
  "ep-bg-lift": string;
  "ep-bg-overlay": string;
  "ep-ink-1": string;
  "ep-ink-2": string;
  "ep-ink-3": string;
  "ep-line": string;
  "ep-hover": string;
  "ep-pressed": string;
  "ep-track": string;
  "ep-accent": string;
  "ep-accent-deep": string;
  "ep-accent-soft": string;
  "ep-on-accent": string;
  "ep-ok": string;
  "ep-warn": string;
  "ep-danger": string;
  "ep-danger-soft": string;
  "ep-on-danger": string;
  "ep-shadow-cover": string;
  "ep-shadow-overlay": string;
  "ep-win-fill": string;
  "ep-win-frost": string;
  "ep-win-hair": string;
  "ep-win-stars": string;
  "ep-win-shadow": string;
  "ep-star": string;
  "ep-star-glow": string;
  "ep-sky-wash": string;
  "ep-sky-opacity": string;
  "ep-canvas-glow": string;
  "ep-canvas-rim": string;
  "ep-lit-shadow": string;
  "ep-lit-title": string;
  "ep-lit-dlg-glow": string;
  "ep-band-scrim": string;
  "ep-band-ink": string;
  "ep-band-ring": string;
  "ep-reader-frost": string;
  "ep-scrim": string;
  "ep-cal-0": string;
  "ep-cal-1": string;
  "ep-cal-2": string;
  "ep-cal-3": string;
  "ep-cover-ring": string;
  "ep-fr-sky-a": string;
  "ep-fr-sky-b": string;
  "ep-fr-sky-c": string;
  "ep-fr-vig": string;
}

export interface LegacyCustomTheme {
  id: string;
  name: string;
  tokens: ThemeTokens;
  version?: 1 | 2 | 3;
  hud?: Partial<HudThemeTokens>;
  motion?: ThemeMotionPreset;
  description?: string;
  preview?: string;
}

export type ThemePrimitiveTokens = Partial<Pick<ThemeTokens,
  | "bg-void" | "bg-base" | "bg-surface" | "bg-raised" | "bg-overlay" | "bg-subtle"
  | "border-dim" | "border-base" | "border-strong" | "border-focus"
  | "text-primary" | "text-secondary" | "text-muted" | "text-faint" | "text-disabled" | "text-tertiary" | "text-inverse"
  | "accent" | "accent-dim" | "accent-muted" | "accent-fg" | "accent-bright"
>>;

export type ThemeSemanticTokens = Pick<ThemeTokens,
  | "color-error" | "color-error-bg" | "color-success" | "color-success-bg"
  | "color-warning" | "color-warning-bg" | "color-danger" | "color-danger-bg"
  | "color-info" | "color-info-bg" | "color-background" | "color-background-void"
  | "color-surface" | "color-surface-secondary" | "color-elevated" | "color-card"
  | "color-modal" | "color-popover" | "color-menu" | "color-overlay"
  | "color-border" | "color-outline" | "color-divider" | "color-accent" | "color-accent-muted"
  | "color-shadow-source" | "color-highlight-source"
>;

export interface ThemeDocumentV4 {
  version: 4;
  id: `custom:${string}`;
  name: string;
  base: BuiltinTheme;
  primitives: ThemePrimitiveTokens;
  semanticOverrides?: Partial<ThemeSemanticTokens>;
  hud?: Partial<HudThemeTokens>;
  motion: ThemeMotionPreset;
}

export interface ThemeDocumentV5 {
  version: 5;
  id: `custom:${string}`;
  name: string;
  base: BuiltinTheme;
  primitives: ThemePrimitiveTokens;
  semanticOverrides?: Partial<ThemeSemanticTokens>;
  hud?: Partial<HudThemeTokens>;
  motion: ThemeMotionPreset;
}

export type CustomTheme = LegacyCustomTheme | ThemeDocumentV4 | ThemeDocumentV5;

export interface BuiltinThemeMetadata {
  id: BuiltinTheme;
  label: string;
  description: string;
  swatches: readonly [string, string, string, string];
}

export const BUILTIN_THEMES: readonly BuiltinThemeMetadata[] = [
  { id: "nocturne", label: "Nocturne", description: "Night graphite with a violet cast", swatches: ["#0d0b14", "#171420", "#b8a6eb", "#f1eefc"] },
  { id: "dark", label: "Dark", description: "Near-black neutral graphite", swatches: ["#080809", "#0e0e11", "#9f8ed9", "#e9e7ed"] },
  { id: "amoled", label: "AMOLED", description: "True black with neutral dark-gray layers", swatches: ["#000000", "#000000", "#a88bd8", "#eeeeee"] },
  { id: "midnight", label: "Midnight", description: "Blue-black with muted periwinkle", swatches: ["#0c0f1a", "#161b2d", "#92a3dc", "#eceef8"] },
  { id: "slate", label: "Slate", description: "Cool stone graphite with steel blue", swatches: ["#1a1d24", "#242831", "#9ab9d9", "#edf0f5"] },
  { id: "forest", label: "Forest", description: "Deep moss dark with sage green", swatches: ["#0b130f", "#14201a", "#8dc9a4", "#ebf3ee"] },
  { id: "ocean", label: "Ocean", description: "Abyssal navy with clear cyan-blue", swatches: ["#09121a", "#121f2b", "#86bfd9", "#eaf2f7"] },
  { id: "rosewood", label: "Rosewood", description: "Warm dark burgundy with dusty rose", swatches: ["#160d0f", "#231619", "#d698a0", "#f5eced"] },
  { id: "dusk", label: "Dusk", description: "Twilight plum with warm amber", swatches: ["#150d18", "#221626", "#d9b485", "#f3edf5"] },
  { id: "warm", label: "Warm", description: "Deep umber with muted amber", swatches: ["#12100d", "#1e1a14", "#c9a45f", "#f0e9dd"] },
  { id: "high-contrast", label: "High Contrast", description: "Dark surfaces with explicit boundaries", swatches: ["#070707", "#141414", "#b49cf0", "#ffffff"] },
  { id: "light", label: "Light", description: "Cool off-white with restrained violet", swatches: ["#f3f2f5", "#ffffff", "#6750a4", "#242127"] },
  { id: "mist", label: "Mist", description: "Soft lavender paper with deep violet", swatches: ["#ece9f3", "#f8f7fc", "#6c52b3", "#262130"] },
  { id: "sepia", label: "Sepia", description: "Warm parchment with burnt ochre", swatches: ["#eee7da", "#f8f4eb", "#916236", "#2e271e"] },
  { id: "light-contrast", label: "Light Contrast", description: "Cool light surfaces with stronger boundaries", swatches: ["#eceaf0", "#ffffff", "#4f378b", "#17141b"] },
] as const;

export const EP_THEME_TOKEN_KEYS = [
  "ep-bg-base", "ep-bg-canvas", "ep-bg-lift", "ep-bg-overlay",
  "ep-ink-1", "ep-ink-2", "ep-ink-3",
  "ep-line", "ep-hover", "ep-pressed", "ep-track",
  "ep-accent", "ep-accent-deep", "ep-accent-soft", "ep-on-accent",
  "ep-ok", "ep-warn", "ep-danger", "ep-danger-soft", "ep-on-danger",
  "ep-shadow-cover", "ep-shadow-overlay",
  "ep-win-fill", "ep-win-frost", "ep-win-hair", "ep-win-stars", "ep-win-shadow",
  "ep-star", "ep-star-glow", "ep-sky-wash", "ep-sky-opacity",
  "ep-canvas-glow", "ep-canvas-rim", "ep-lit-shadow", "ep-lit-title", "ep-lit-dlg-glow",
  "ep-band-scrim", "ep-band-ink", "ep-band-ring", "ep-reader-frost", "ep-scrim",
  "ep-cal-0", "ep-cal-1", "ep-cal-2", "ep-cal-3", "ep-cover-ring",
] as const satisfies readonly (keyof EpThemeTokens)[];

export const THEME_TOKEN_KEYS = [
  "bg-void", "bg-base", "bg-surface", "bg-raised", "bg-overlay", "bg-subtle",
  "border-dim", "border-base", "border-strong", "border-focus",
  "text-primary", "text-secondary", "text-muted", "text-faint", "text-disabled", "text-tertiary", "text-inverse",
  "accent", "accent-dim", "accent-muted", "accent-fg", "accent-bright",
  "color-error", "color-error-bg", "color-success", "color-success-bg", "color-warning", "color-warning-bg",
  "color-danger", "color-danger-bg", "color-info", "color-info-bg", "color-background", "color-background-void",
  "color-surface", "color-surface-secondary", "color-elevated", "color-card", "color-modal", "color-popover",
  "color-menu", "color-overlay", "color-border", "color-outline", "color-divider", "color-accent", "color-accent-muted",
  "color-shadow-source", "color-highlight-source",
] as const satisfies readonly (keyof ThemeTokens)[];

export const THEME_PRIMITIVE_TOKEN_KEYS = [
  "bg-void", "bg-base", "bg-surface", "bg-raised", "bg-overlay", "bg-subtle",
  "border-dim", "border-base", "border-strong", "border-focus",
  "text-primary", "text-secondary", "text-muted", "text-faint", "text-disabled", "text-tertiary", "text-inverse",
  "accent", "accent-dim", "accent-muted", "accent-fg", "accent-bright",
] as const satisfies readonly (keyof ThemePrimitiveTokens)[];

export const THEME_SEMANTIC_TOKEN_KEYS = [
  "color-error", "color-error-bg", "color-success", "color-success-bg", "color-warning", "color-warning-bg",
  "color-danger", "color-danger-bg", "color-info", "color-info-bg", "color-background", "color-background-void",
  "color-surface", "color-surface-secondary", "color-elevated", "color-card", "color-modal", "color-popover",
  "color-menu", "color-overlay", "color-border", "color-outline", "color-divider", "color-accent", "color-accent-muted",
  "color-shadow-source", "color-highlight-source",
] as const satisfies readonly (keyof ThemeSemanticTokens)[];

export const HUD_THEME_TOKEN_KEYS = [
  "hud-control-height", "hud-icon-button-size", "hud-control-radius", "hud-chip-radius",
  "hud-popover-radius", "hud-status-radius", "hud-toast-radius", "hud-chapter-row-radius",
  "hud-surface-opacity", "hud-sidebar-width", "hud-toolbar-gap", "hud-reader-chrome-opacity",
  "hud-selection-bg", "hud-selection-border", "hud-progress-height",
] as const satisfies readonly (keyof HudThemeTokens)[];

export const DEFAULT_THEME_TOKENS: ThemeTokens = {
  "bg-void": "#040405", "bg-base": "#080809", "bg-surface": "#0b0b0d", "bg-raised": "#0e0e11", "bg-overlay": "#111115", "bg-subtle": "#15151a",
  "border-dim": "#111114", "border-base": "#1b1b20", "border-strong": "#29292f", "border-focus": "#8373c2",
  "text-primary": "#e9e7ed", "text-secondary": "#c3bfc9", "text-muted": "#89838f", "text-faint": "#59545f", "text-disabled": "#3a363f", "text-tertiary": "#89838f", "text-inverse": "#060607",
  "accent": "#9f8ed9", "accent-dim": "#493e63", "accent-muted": "rgba(159, 142, 217, 0.11)", "accent-fg": "#d9d1f2", "accent-bright": "#b4a6e3",
  "color-error": "#c47a7a", "color-error-bg": "#1f1212", "color-success": "#7aab7a", "color-success-bg": "rgba(122, 171, 122, 0.12)",
  "color-warning": "#c0a66a", "color-warning-bg": "rgba(192, 166, 106, 0.12)", "color-danger": "#c47a7a", "color-danger-bg": "#1f1212",
  "color-info": "#7a9ec4", "color-info-bg": "#0d1418", "color-background": "#080809", "color-background-void": "#040405",
  "color-surface": "#0b0b0d", "color-surface-secondary": "#15151a", "color-elevated": "#0e0e11", "color-card": "#0e0e11",
  "color-modal": "#111115", "color-popover": "#111115", "color-menu": "#111115", "color-overlay": "rgba(0, 0, 0, 0.8)",
  "color-border": "#1b1b20", "color-outline": "#8373c2", "color-divider": "#111114", "color-accent": "#9f8ed9", "color-accent-muted": "rgba(159, 142, 217, 0.11)",
  "color-shadow-source": "#000000", "color-highlight-source": "#ffffff",
};

export const THEME_PRIMITIVE_DERIVATIONS = {
  "text-tertiary": "text-muted",
  "text-inverse": "bg-void",
} as const satisfies Partial<Record<keyof ThemePrimitiveTokens, keyof ThemeTokens>>;

export const THEME_SEMANTIC_DERIVATIONS = {
  "color-background": "bg-base",
  "color-background-void": "bg-void",
  "color-surface": "bg-surface",
  "color-surface-secondary": "bg-subtle",
  "color-elevated": "bg-raised",
  "color-card": "bg-raised",
  "color-modal": "bg-overlay",
  "color-popover": "bg-overlay",
  "color-menu": "bg-overlay",
  "color-border": "border-base",
  "color-outline": "border-focus",
  "color-divider": "border-dim",
  "color-accent": "accent",
  "color-accent-muted": "accent-muted",
} as const satisfies Partial<Record<keyof ThemeSemanticTokens, keyof ThemePrimitiveTokens>>;

export const THEME_SEMANTIC_DEPENDENCIES = {
  "color-danger": "color-error",
  "color-danger-bg": "color-error-bg",
} as const satisfies Partial<Record<keyof ThemeSemanticTokens, keyof ThemeSemanticTokens>>;

function hasOwnToken(object: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export function resolveThemeTokenLayers(
  base: ThemeTokens,
  primitives: ThemePrimitiveTokens = {},
  semanticOverrides: Partial<ThemeSemanticTokens> = {},
): ThemeTokens {
  const resolved: ThemeTokens = { ...base, ...primitives };

  for (const [target, source] of Object.entries(THEME_PRIMITIVE_DERIVATIONS) as [keyof ThemePrimitiveTokens, keyof ThemeTokens][]) {
    if (hasOwnToken(primitives, target)) continue;
    if (hasOwnToken(primitives, source)) resolved[target] = resolved[source];
  }
  for (const [target, source] of Object.entries(THEME_SEMANTIC_DERIVATIONS) as [keyof ThemeSemanticTokens, keyof ThemePrimitiveTokens][]) {
    if (hasOwnToken(primitives, source)) resolved[target] = resolved[source];
  }

  Object.assign(resolved, semanticOverrides);

  for (const [target, source] of Object.entries(THEME_SEMANTIC_DEPENDENCIES) as [keyof ThemeSemanticTokens, keyof ThemeSemanticTokens][]) {
    if (hasOwnToken(semanticOverrides, target)) continue;
    if (hasOwnToken(semanticOverrides, source)) resolved[target] = resolved[source];
  }
  return resolved;
}

function deriveBuiltinThemeTokens(overrides: Partial<ThemeTokens>): ThemeTokens {
  const primitives = Object.fromEntries(
    THEME_PRIMITIVE_TOKEN_KEYS
      .filter((key) => hasOwnToken(overrides, key))
      .map((key) => [key, overrides[key]]),
  ) as ThemePrimitiveTokens;
  const semanticOverrides = Object.fromEntries(
    THEME_SEMANTIC_TOKEN_KEYS
      .filter((key) => hasOwnToken(overrides, key))
      .map((key) => [key, overrides[key]]),
  ) as Partial<ThemeSemanticTokens>;
  return resolveThemeTokenLayers(DEFAULT_THEME_TOKENS, primitives, semanticOverrides);
}

export const DEFAULT_HUD_THEME_TOKENS: HudThemeTokens = {
  "hud-control-height": "28px", "hud-icon-button-size": "28px", "hud-control-radius": "8px", "hud-chip-radius": "9999px",
  "hud-popover-radius": "12px", "hud-status-radius": "9999px", "hud-toast-radius": "12px", "hud-chapter-row-radius": "9px",
  "hud-surface-opacity": "0.96", "hud-sidebar-width": "56px", "hud-toolbar-gap": "6px", "hud-reader-chrome-opacity": "0.92",
  "hud-selection-bg": "rgba(159, 142, 217, 0.11)", "hud-selection-border": "#493e63", "hud-progress-height": "2px",
};

export const NOCTURNE_THEME_TOKENS: ThemeTokens = {
  "bg-void": "#08080b", "bg-base": "#131313", "bg-surface": "#1c1b1b", "bg-raised": "#201f1f", "bg-overlay": "#2a2a2a", "bg-subtle": "#353534",
  "border-dim": "#1b1a20", "border-base": "#2a2733", "border-strong": "#48454f", "border-focus": "#8173d6",
  "text-primary": "#e5e2e1", "text-secondary": "#cac4d0", "text-muted": "rgba(202, 196, 208, 0.62)", "text-faint": "rgba(202, 196, 208, 0.38)",
  "text-disabled": "rgba(202, 196, 208, 0.24)", "text-tertiary": "rgba(202, 196, 208, 0.62)", "text-inverse": "#08080b",
  "accent": "#d3c4ff", "accent-dim": "#4f4279", "accent-muted": "rgba(184, 167, 234, 0.12)", "accent-fg": "#d7d0ff", "accent-bright": "#b8a7ea",
  "color-error": "#cf8aa0", "color-error-bg": "#24121b", "color-success": "#8acfa6", "color-success-bg": "rgba(138, 207, 166, 0.12)",
  "color-warning": "#d6c09a", "color-warning-bg": "rgba(214, 192, 154, 0.12)", "color-danger": "#cf8aa0", "color-danger-bg": "#24121b",
  "color-info": "#91a7e8", "color-info-bg": "#12172c", "color-background": "#131313", "color-background-void": "#08080b",
  "color-surface": "#1c1b1b", "color-surface-secondary": "#353534", "color-elevated": "#201f1f", "color-card": "#201f1f",
  "color-modal": "#2a2a2a", "color-popover": "#2a2a2a", "color-menu": "#2a2a2a", "color-overlay": "rgba(0, 0, 0, 0.68)",
  "color-border": "#2a2733", "color-outline": "#8173d6", "color-divider": "#1b1a20", "color-accent": "#d3c4ff", "color-accent-muted": "rgba(184, 167, 234, 0.12)",
  "color-shadow-source": "#000000", "color-highlight-source": "#ffffff",
};

export const NOCTURNE_HUD_THEME_TOKENS: HudThemeTokens = {
  "hud-control-height": "28px", "hud-icon-button-size": "28px", "hud-control-radius": "8px", "hud-chip-radius": "9999px",
  "hud-popover-radius": "12px", "hud-status-radius": "9999px", "hud-toast-radius": "12px", "hud-chapter-row-radius": "9px",
  "hud-surface-opacity": "0.96", "hud-sidebar-width": "56px", "hud-toolbar-gap": "6px", "hud-reader-chrome-opacity": "0.92",
  "hud-selection-bg": "#211b3b", "hud-selection-border": "#4c4078", "hud-progress-height": "2px",
};

function deriveBuiltinHudThemeTokens(tokens: ThemeTokens): HudThemeTokens {
  return {
    ...DEFAULT_HUD_THEME_TOKENS,
    "hud-selection-bg": tokens["accent-muted"],
    "hud-selection-border": tokens["accent-dim"],
  };
}

export interface BuiltinThemeContract {
  tokens: ThemeTokens;
  hud: HudThemeTokens;
  ep: EpThemeTokens;
  motion: ThemeMotionPreset;
}

type EpThemeTone = "dark" | "slate" | "black" | "hc" | "light" | "lc";

interface EpThemeSpec {
  tone: EpThemeTone;
  hue: number;
  chroma: number;
  accent: string;
  accentDeep?: string;
  levels?: readonly [number, number, number, number];
  inkHue?: number;
}

function buildEpThemeTokens(spec: EpThemeSpec): EpThemeTokens {
  const { tone, hue, chroma, accent } = spec;
  const lite = tone === "light" || tone === "lc";
  const c2 = Number((chroma * 1.2).toFixed(3));
  const defaultLevels: Record<EpThemeTone, readonly [number, number, number, number]> = {
    dark: [0.15, 0.19, 0.24, 0.23],
    slate: [0.22, 0.27, 0.32, 0.31],
    black: [0, 0.07, 0.14, 0.13],
    hc: [0.1, 0.13, 0.2, 0.19],
    light: [0.92, 0.975, 1, 0.99],
    lc: [0.88, 0.995, 1, 0.99],
  };
  const L = spec.levels ?? defaultLevels[tone];
  const inkHue = spec.inkHue ?? hue;
  const inkBase = lite
    ? `${tone === "lc" ? 0.15 : 0.27} ${tone === "lc" ? 0.02 : Number(Math.max(chroma * 1.6, 0.015).toFixed(3))} ${inkHue}`
    : `${tone === "hc" ? 1 : 0.95} ${tone === "hc" ? 0 : 0.012} ${inkHue}`;
  const [a2, a3, al] = tone === "hc" || tone === "lc" ? [0.86, 0.72, 0.24] : lite ? [0.7, 0.55, 0.1] : [0.68, 0.5, 0.07];
  const lay = (l: number, c = chroma) => `oklch(${l} ${c} ${hue})`;
  const star = lite
    ? `oklch(0.52 ${Number(Math.max(chroma * 6, 0.09).toFixed(3))} ${hue})`
    : `oklch(0.96 0.025 ${hue})`;
  const starGlow = lite
    ? `oklch(0.6 0.1 ${hue} / 0.35)`
    : `oklch(0.88 0.07 ${hue} / 0.8)`;
  const ok = lite ? "oklch(0.52 0.11 160)" : "oklch(0.80 0.09 160)";
  const warn = lite ? "oklch(0.58 0.12 65)" : "oklch(0.83 0.09 75)";
  const danger = lite ? "oklch(0.54 0.14 10)" : "oklch(0.74 0.11 0)";
  const wash = lite
    ? `color-mix(in oklch, ${accent} 16%, ${lay(L[0])})`
    : lay(Number(Math.min(0.32, L[0] + 0.12).toFixed(3)), Number(Math.max(chroma * 3, 0.03).toFixed(3)));
  const washHi = lite
    ? `color-mix(in oklch, ${accent} 22%, ${lay(L[1])})`
    : lay(Number(Math.min(0.35, L[0] + 0.15).toFixed(3)), Number(Math.max(chroma * 4, 0.04).toFixed(3)));
  const wash2 = lite
    ? `color-mix(in oklch, ${accent} 10%, ${lay(L[0])})`
    : lay(Number(Math.min(0.28, L[0] + 0.09).toFixed(3)), Number(Math.max(chroma * 2, 0.02).toFixed(3)));
  const coverShadow = lite
    ? "0 1px 2px oklch(0 0 0 / 0.14), 0 8px 20px -6px oklch(0 0 0 / 0.18)"
    : "0 1px 2px oklch(0 0 0 / 0.35), 0 8px 24px -6px oklch(0 0 0 / 0.55)";

  return {
    "ep-bg-base": lay(L[0]),
    "ep-bg-canvas": lay(L[1]),
    "ep-bg-lift": lay(L[2], c2),
    "ep-bg-overlay": lay(L[3], c2),
    "ep-ink-1": `oklch(${inkBase})`,
    "ep-ink-2": `oklch(${inkBase} / ${a2})`,
    "ep-ink-3": `oklch(${inkBase} / ${a3})`,
    "ep-line": `oklch(${inkBase} / ${al})`,
    "ep-hover": `oklch(${inkBase} / 0.055)`,
    "ep-pressed": `oklch(${inkBase} / 0.09)`,
    "ep-track": lite ? `oklch(${inkBase} / 0.12)` : "oklch(1 0 0 / 0.09)",
    "ep-accent": accent,
    "ep-accent-deep": spec.accentDeep ?? accent,
    "ep-accent-soft": `color-mix(in oklch, ${accent} ${lite ? 12 : 14}%, transparent)`,
    "ep-on-accent": lite ? "oklch(0.99 0 0)" : `oklch(0.20 0.05 ${hue})`,
    "ep-ok": ok,
    "ep-warn": warn,
    "ep-danger": danger,
    "ep-danger-soft": `color-mix(in oklch, ${danger} 16%, transparent)`,
    "ep-on-danger": lite ? "oklch(0.99 0 0)" : "oklch(0.20 0.05 0)",
    "ep-shadow-cover": coverShadow,
    "ep-shadow-overlay": lite
      ? "0 0 0 1px oklch(0 0 0 / 0.08), 0 20px 48px -12px oklch(0 0 0 / 0.22), 0 4px 12px oklch(0 0 0 / 0.1)"
      : "0 0 0 1px oklch(1 0 0 / 0.06), 0 24px 64px -12px oklch(0 0 0 / 0.7), 0 4px 12px oklch(0 0 0 / 0.3)",
    "ep-win-fill": lite
      ? `linear-gradient(180deg, oklch(1 0 0), ${lay(0.985)})`
      : `linear-gradient(180deg, ${lay(L[3], c2)}, ${lay(Number(Math.max(0, L[3] - 0.02).toFixed(3)))})`,
    "ep-win-frost": `oklch(${L[1]} ${chroma} ${hue} / 0.92)`,
    "ep-win-hair": `linear-gradient(90deg, transparent 8%, color-mix(in oklch, ${accent} 50%, transparent) 50%, transparent 92%) top / 100% 1px no-repeat`,
    "ep-win-stars": [
      `radial-gradient(circle, color-mix(in oklch, ${star} 50%, transparent) 0 0.9px, transparent 1.4px) right 64px top 7px / 4px 4px no-repeat`,
      `radial-gradient(circle, color-mix(in oklch, ${star} 30%, transparent) 0 0.7px, transparent 1.2px) right 112px top 11px / 4px 4px no-repeat`,
      `radial-gradient(circle, color-mix(in oklch, ${starGlow} 70%, transparent) 0 1px, transparent 1.6px) right 146px top 5px / 5px 5px no-repeat`,
    ].join(", "),
    "ep-win-shadow": lite
      ? "0 0 0 1px oklch(0 0 0 / 0.08), 0 24px 60px -24px oklch(0 0 0 / 0.3)"
      : "inset 0 1px 0 oklch(1 0 0 / 0.055), 0 0 0 1px oklch(1 0 0 / 0.06), 0 28px 72px -22px oklch(0 0 0 / 0.75), 0 8px 24px -10px oklch(0 0 0 / 0.5)",
    "ep-star": star,
    "ep-star-glow": starGlow,
    "ep-sky-wash": `radial-gradient(70% 55% at -10% 108%, color-mix(in oklch, ${wash} 40%, transparent), transparent 70%), radial-gradient(45% 50% at 108% -12%, color-mix(in oklch, ${wash} 32%, transparent), transparent 70%)`,
    "ep-sky-opacity": lite ? "1" : "0.7",
    "ep-canvas-glow": `radial-gradient(120% 70% at 75% 0%, color-mix(in oklch, ${washHi} ${lite ? 18 : 58}%, transparent), transparent 60%)`,
    "ep-canvas-rim": lite ? "inset 0 1px 0 oklch(1 0 0 / 0.75), 0 0 0 1px oklch(0 0 0 / 0.04)" : "inset 0 1px 0 oklch(1 0 0 / 0.045)",
    "ep-lit-shadow": `${coverShadow}, 0 24px 48px -16px oklch(${lite ? "0.52 0.11" : "0.6 0.12"} var(--ep-lit-hue, ${hue}) / ${lite ? 0.28 : 0.42})`,
    "ep-lit-title": `linear-gradient(100deg, oklch(${lite ? "0.42 0.07" : "0.88 0.045"} var(--ep-lit-hue, ${hue})) 0%, oklch(${inkBase}) 80%)`,
    "ep-lit-dlg-glow": `radial-gradient(closest-side, oklch(${lite ? "0.55 0.1" : "0.62 0.09"} var(--ep-lit-hue, ${hue}) / ${lite ? 0.11 : 0.13}), transparent)`,
    "ep-band-scrim": "linear-gradient(to top, oklch(0.13 0.01 290 / 0.82), oklch(0.13 0.01 290 / 0))",
    "ep-band-ink": "oklch(0.98 0 0)",
    "ep-band-ring": "oklch(0.13 0.01 290 / 0.55)",
    "ep-reader-frost": lite ? "oklch(0.97 0.008 287 / 0.84)" : "oklch(0.155 0.012 287 / 0.8)",
    "ep-scrim": lite ? "oklch(0.16 0.01 287 / 0.32)" : "oklch(0.09 0.012 287 / 0.64)",
    "ep-cal-0": lite ? `oklch(${inkBase} / 0.08)` : "oklch(1 0 0 / 0.07)",
    "ep-cal-1": `color-mix(in oklch, ${accent} 30%, transparent)`,
    "ep-cal-2": `color-mix(in oklch, ${accent} 60%, transparent)`,
    "ep-cal-3": accent,
    "ep-cover-ring": lite ? "oklch(0 0 0 / 0.08)" : "oklch(1 0 0 / 0.08)",
    "ep-fr-sky-a": !lite && hue === 287 && chroma === 0.016
      ? "oklch(0.45 0.16 292)"
      : `color-mix(in oklch, ${accent} 52%, ${lay(L[0])})`,
    "ep-fr-sky-b": !lite && hue === 287 && chroma === 0.016
      ? "oklch(0.36 0.12 262)"
      : `color-mix(in oklch, ${accent} 30%, ${lay(L[0])})`,
    "ep-fr-sky-c": !lite && hue === 287 && chroma === 0.016
      ? "oklch(0.38 0.12 335)"
      : `color-mix(in oklch, ${accent} 40%, oklch(0.42 0.12 335))`,
    "ep-fr-vig": lite
      ? "none"
      : "radial-gradient(ellipse 80% 70% at 50% 45%, transparent 40%, oklch(0.08 0.01 287 / 0.7))",
  };
}

export const NOCTURNE_EP_THEME_TOKENS: EpThemeTokens = buildEpThemeTokens({
  tone: "dark",
  hue: 287,
  chroma: 0.016,
  accent: "oklch(0.80 0.105 293)",
  accentDeep: "oklch(0.70 0.14 290)",
  levels: [0.145, 0.185, 0.235, 0.225],
  inkHue: 300,
});

const HIGH_CONTRAST_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#000000", "bg-base": "#070707", "bg-surface": "#0d0d0d", "bg-raised": "#141414", "bg-overlay": "#1b1b1b", "bg-subtle": "#222222",
  "border-dim": "#292929", "border-base": "#404040", "border-strong": "#666666", "border-focus": "#b49cf0",
  "text-primary": "#ffffff", "text-secondary": "#ebe8ef", "text-muted": "#bbb6c1", "text-faint": "#817b88", "text-disabled": "#55505a",
  "accent": "#b49cf0", "accent-dim": "#604f89", "accent-muted": "rgba(180, 156, 240, 0.18)", "accent-fg": "#f3edff", "accent-bright": "#d1c0fa",
});

const AMOLED_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#000000", "bg-base": "#000000", "bg-surface": "#000000", "bg-raised": "#000000", "bg-overlay": "#070707", "bg-subtle": "#0d0d0d",
  "border-dim": "#101010", "border-base": "#1a1a1a", "border-strong": "#292929", "border-focus": "#9b83d6",
  "text-primary": "#eeeeee", "text-secondary": "#c7c7c7", "text-muted": "#808080", "text-faint": "#505050", "text-disabled": "#333333",
  "accent": "#a88bd8", "accent-dim": "#4a3b60", "accent-muted": "rgba(168, 139, 216, 0.12)", "accent-fg": "#dfd3f2", "accent-bright": "#c0a7e5",
  "color-overlay": "rgba(0, 0, 0, 0.86)",
});

const LIGHT_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#e9e8ec", "bg-base": "#f3f2f5", "bg-surface": "#f8f7fa", "bg-raised": "#ffffff", "bg-overlay": "#ffffff", "bg-subtle": "#efedf2",
  "border-dim": "#e3e0e7", "border-base": "#d4d0da", "border-strong": "#bcb6c4", "border-focus": "#6750a4",
  "text-primary": "#242127", "text-secondary": "#454048", "text-muted": "#6d6671", "text-faint": "#9b949f", "text-disabled": "#c4bec8",
  "accent": "#6750a4", "accent-dim": "#c7b8e8", "accent-muted": "rgba(103, 80, 164, 0.10)", "accent-fg": "#4c3588", "accent-bright": "#7962b7",
  "color-error": "#9f3447", "color-error-bg": "#f8e9ed", "color-success": "#356b4c", "color-success-bg": "#e8f3ec",
  "color-warning": "#7b5d24", "color-warning-bg": "#f5efe1", "color-danger": "#9f3447", "color-danger-bg": "#f8e9ed",
  "color-info": "#3e5f91", "color-info-bg": "#e9eef7", "color-overlay": "rgba(21, 17, 28, 0.36)",
});

const LIGHT_CONTRAST_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#dfdce4", "bg-base": "#eceaf0", "bg-surface": "#f5f3f7", "bg-raised": "#ffffff", "bg-overlay": "#ffffff", "bg-subtle": "#e7e4eb",
  "border-dim": "#d1ccd7", "border-base": "#aaa3b2", "border-strong": "#756e7d", "border-focus": "#4f378b",
  "text-primary": "#17141b", "text-secondary": "#302b35", "text-muted": "#544d5b", "text-faint": "#7c7484", "text-disabled": "#aaa3b2",
  "accent": "#4f378b", "accent-dim": "#bba9df", "accent-muted": "rgba(79, 55, 139, 0.13)", "accent-fg": "#372363", "accent-bright": "#62499d",
  "color-error": "#871f35", "color-error-bg": "#f6e2e7", "color-success": "#245c3d", "color-success-bg": "#e0efe6",
  "color-warning": "#694b13", "color-warning-bg": "#f4ead5", "color-danger": "#871f35", "color-danger-bg": "#f6e2e7",
  "color-info": "#2d5184", "color-info-bg": "#e2e9f4", "color-overlay": "rgba(16, 12, 22, 0.42)",
});

const MIDNIGHT_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#070912", "bg-base": "#0c0f1a", "bg-surface": "#111524", "bg-raised": "#161b2d", "bg-overlay": "#1c2237", "bg-subtle": "#222a42",
  "border-dim": "#1b2134", "border-base": "#293149", "border-strong": "#3b4663", "border-focus": "#8294d1",
  "text-primary": "#eceef8", "text-secondary": "#c4c9dc", "text-muted": "#8790aa", "text-faint": "#555e76", "text-disabled": "#343c52",
  "accent": "#92a3dc", "accent-dim": "#3d496d", "accent-muted": "rgba(146, 163, 220, 0.12)", "accent-fg": "#d8def5", "accent-bright": "#aab8e7",
  "color-error": "#d2879e", "color-error-bg": "#25141e", "color-success": "#79b59a", "color-success-bg": "rgba(121, 181, 154, 0.12)",
  "color-warning": "#c6ae78", "color-warning-bg": "rgba(198, 174, 120, 0.12)", "color-danger": "#d2879e", "color-danger-bg": "#25141e",
  "color-info": "#88a7df", "color-info-bg": "#151d35",
});

const WARM_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#0c0a08", "bg-base": "#12100d", "bg-surface": "#181510", "bg-raised": "#1e1a14", "bg-overlay": "#252019", "bg-subtle": "#2b261e",
  "border-dim": "#211d17", "border-base": "#302a20", "border-strong": "#463c2c", "border-focus": "#aa8951",
  "text-primary": "#f0e9dd", "text-secondary": "#d2c7b6", "text-muted": "#928674", "text-faint": "#5f5547", "text-disabled": "#3d352a",
  "accent": "#c9a45f", "accent-dim": "#5e4927", "accent-muted": "rgba(201, 164, 95, 0.12)", "accent-fg": "#ead4a8", "accent-bright": "#dab975",
  "color-error": "#c98278", "color-error-bg": "#241613", "color-success": "#8eaa78", "color-success-bg": "rgba(142, 170, 120, 0.12)",
  "color-warning": "#d0ad69", "color-warning-bg": "rgba(208, 173, 105, 0.12)", "color-danger": "#c98278", "color-danger-bg": "#241613",
  "color-info": "#839eb6", "color-info-bg": "#151d23",
});

const SLATE_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#13161c", "bg-base": "#1a1d24", "bg-surface": "#20242c", "bg-raised": "#262b35", "bg-overlay": "#2c323d", "bg-subtle": "#343b48",
  "border-dim": "#282d37", "border-base": "#373e4c", "border-strong": "#4c5567", "border-focus": "#85a8cc",
  "text-primary": "#edf0f5", "text-secondary": "#c5ccd8", "text-muted": "#8c96a8", "text-faint": "#606a7c", "text-disabled": "#3d4554",
  "accent": "#9ab9d9", "accent-dim": "#3c5268", "accent-muted": "rgba(154, 185, 217, 0.13)", "accent-fg": "#d7e6f5", "accent-bright": "#b2cbe5",
  "color-error": "#d48a94", "color-error-bg": "#2b191d", "color-success": "#83c0a0", "color-success-bg": "rgba(131, 192, 160, 0.12)",
  "color-warning": "#d1b87e", "color-warning-bg": "rgba(209, 184, 126, 0.12)", "color-danger": "#d48a94", "color-danger-bg": "#2b191d",
  "color-info": "#8ab2db", "color-info-bg": "#182433",
});

const FOREST_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#070c09", "bg-base": "#0b130f", "bg-surface": "#101a15", "bg-raised": "#15221c", "bg-overlay": "#1b2b23", "bg-subtle": "#22342b",
  "border-dim": "#19261f", "border-base": "#25372d", "border-strong": "#374f42", "border-focus": "#78b590",
  "text-primary": "#ebf3ee", "text-secondary": "#c2d1c8", "text-muted": "#85998d", "text-faint": "#55685d", "text-disabled": "#35453c",
  "accent": "#8dc9a4", "accent-dim": "#335943", "accent-muted": "rgba(141, 201, 164, 0.13)", "accent-fg": "#d4eee0", "accent-bright": "#a6d8b9",
  "color-error": "#d1878e", "color-error-bg": "#241416", "color-success": "#8dc9a4", "color-success-bg": "rgba(141, 201, 164, 0.12)",
  "color-warning": "#ccb47a", "color-warning-bg": "rgba(204, 180, 122, 0.12)", "color-danger": "#d1878e", "color-danger-bg": "#241416",
  "color-info": "#7db2c9", "color-info-bg": "#122128",
});

const OCEAN_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#050b11", "bg-base": "#09121a", "bg-surface": "#0e1a25", "bg-raised": "#132230", "bg-overlay": "#192b3c", "bg-subtle": "#203548",
  "border-dim": "#162534", "border-base": "#23374b", "border-strong": "#34506b", "border-focus": "#71adc9",
  "text-primary": "#eaf2f7", "text-secondary": "#c0cfd9", "text-muted": "#8298a8", "text-faint": "#526878", "text-disabled": "#324452",
  "accent": "#86bfd9", "accent-dim": "#2f5366", "accent-muted": "rgba(134, 191, 217, 0.13)", "accent-fg": "#d2eaf5", "accent-bright": "#a1cfe4",
  "color-error": "#d28796", "color-error-bg": "#25141a", "color-success": "#7ec2a6", "color-success-bg": "rgba(126, 194, 166, 0.12)",
  "color-warning": "#cdb37a", "color-warning-bg": "rgba(205, 179, 122, 0.12)", "color-danger": "#d28796", "color-danger-bg": "#25141a",
  "color-info": "#86bfd9", "color-info-bg": "#11222e",
});

const ROSEWOOD_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#0e0809", "bg-base": "#160d0f", "bg-surface": "#1d1215", "bg-raised": "#25171b", "bg-overlay": "#2d1d22", "bg-subtle": "#36242a",
  "border-dim": "#26181c", "border-base": "#38242a", "border-strong": "#51353e", "border-focus": "#c4828b",
  "text-primary": "#f5eced", "text-secondary": "#d4c3c6", "text-muted": "#9c868b", "text-faint": "#6a555a", "text-disabled": "#453539",
  "accent": "#d698a0", "accent-dim": "#633940", "accent-muted": "rgba(214, 152, 160, 0.13)", "accent-fg": "#f5dce0", "accent-bright": "#e2b0b7",
  "color-error": "#de868c", "color-error-bg": "#2b1518", "color-success": "#8bc29e", "color-success-bg": "rgba(139, 194, 158, 0.12)",
  "color-warning": "#d4b580", "color-warning-bg": "rgba(212, 181, 128, 0.12)", "color-danger": "#de868c", "color-danger-bg": "#2b1518",
  "color-info": "#98a9d6", "color-info-bg": "#181d2c",
});

const DUSK_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#0e0810", "bg-base": "#150d18", "bg-surface": "#1c1220", "bg-raised": "#241729", "bg-overlay": "#2c1d32", "bg-subtle": "#35243c",
  "border-dim": "#26182c", "border-base": "#382441", "border-strong": "#50355c", "border-focus": "#c79e6e",
  "text-primary": "#f3edf5", "text-secondary": "#cfc3d4", "text-muted": "#97869e", "text-faint": "#65556c", "text-disabled": "#423548",
  "accent": "#d9b485", "accent-dim": "#634c31", "accent-muted": "rgba(217, 180, 133, 0.13)", "accent-fg": "#f4e5d0", "accent-bright": "#e5c69e",
  "color-error": "#d68a98", "color-error-bg": "#29151b", "color-success": "#8bc2a2", "color-success-bg": "rgba(139, 194, 162, 0.12)",
  "color-warning": "#d9b485", "color-warning-bg": "rgba(217, 180, 133, 0.12)", "color-danger": "#d68a98", "color-danger-bg": "#29151b",
  "color-info": "#96a9db", "color-info-bg": "#181d30",
});

const MIST_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#e4e0ed", "bg-base": "#ece9f3", "bg-surface": "#f4f2f9", "bg-raised": "#f8f7fc", "bg-overlay": "#ffffff", "bg-subtle": "#e7e3f0",
  "border-dim": "#dcd7e8", "border-base": "#cac2dc", "border-strong": "#b0a6c7", "border-focus": "#6c52b3",
  "text-primary": "#262130", "text-secondary": "#463e54", "text-muted": "#6e657f", "text-faint": "#9a91ab", "text-disabled": "#c3bcd0",
  "accent": "#6c52b3", "accent-dim": "#c8bce8", "accent-muted": "rgba(108, 82, 179, 0.11)", "accent-fg": "#4f3793", "accent-bright": "#7e65c4",
  "color-error": "#9e344b", "color-error-bg": "#f7e8ec", "color-success": "#336c4d", "color-success-bg": "#e6f2eb",
  "color-warning": "#7b5c22", "color-warning-bg": "#f5eee0", "color-danger": "#9e344b", "color-danger-bg": "#f7e8ec",
  "color-info": "#3d5e94", "color-info-bg": "#e7edf7", "color-overlay": "rgba(22, 17, 34, 0.34)",
});

const SEPIA_THEME_TOKENS = deriveBuiltinThemeTokens({
  "bg-void": "#e4dccd", "bg-base": "#eee7da", "bg-surface": "#f4efe4", "bg-raised": "#f8f4eb", "bg-overlay": "#fcf9f2", "bg-subtle": "#e9e0d0",
  "border-dim": "#dfd5c3", "border-base": "#ccc0aa", "border-strong": "#b2a38a", "border-focus": "#916236",
  "text-primary": "#2e271e", "text-secondary": "#4e4437", "text-muted": "#756958", "text-faint": "#9f9280", "text-disabled": "#c7bca9",
  "accent": "#916236", "accent-dim": "#d8be9e", "accent-muted": "rgba(145, 98, 54, 0.12)", "accent-fg": "#6f4722", "accent-bright": "#a57344",
  "color-error": "#9e3b38", "color-error-bg": "#f5e8e6", "color-success": "#3c6b48", "color-success-bg": "#e8f1e8",
  "color-warning": "#825c20", "color-warning-bg": "#f4ebda", "color-danger": "#9e3b38", "color-danger-bg": "#f5e8e6",
  "color-info": "#3e627e", "color-info-bg": "#e7eff4", "color-overlay": "rgba(34, 26, 16, 0.34)",
});

export const BUILTIN_THEME_CONTRACTS: Readonly<Record<BuiltinTheme, BuiltinThemeContract>> = {
  nocturne: {
    tokens: NOCTURNE_THEME_TOKENS,
    hud: NOCTURNE_HUD_THEME_TOKENS,
    ep: NOCTURNE_EP_THEME_TOKENS,
    motion: "soft",
  },
  dark: {
    tokens: DEFAULT_THEME_TOKENS,
    hud: DEFAULT_HUD_THEME_TOKENS,
    ep: buildEpThemeTokens({ tone: "dark", hue: 285, chroma: 0.003, accent: "oklch(0.74 0.08 293)" }),
    motion: "soft",
  },
  amoled: {
    tokens: AMOLED_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(AMOLED_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "black", hue: 300, chroma: 0, accent: "oklch(0.72 0.1 300)" }),
    motion: "soft",
  },
  midnight: {
    tokens: MIDNIGHT_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(MIDNIGHT_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "dark", hue: 265, chroma: 0.03, accent: "oklch(0.74 0.09 268)" }),
    motion: "soft",
  },
  slate: {
    tokens: SLATE_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(SLATE_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "slate", hue: 255, chroma: 0.012, accent: "oklch(0.78 0.08 240)" }),
    motion: "soft",
  },
  forest: {
    tokens: FOREST_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(FOREST_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "dark", hue: 155, chroma: 0.022, accent: "oklch(0.78 0.09 150)" }),
    motion: "soft",
  },
  ocean: {
    tokens: OCEAN_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(OCEAN_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "dark", hue: 225, chroma: 0.03, accent: "oklch(0.78 0.09 210)" }),
    motion: "soft",
  },
  rosewood: {
    tokens: ROSEWOOD_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(ROSEWOOD_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "dark", hue: 10, chroma: 0.022, accent: "oklch(0.76 0.1 10)" }),
    motion: "soft",
  },
  dusk: {
    tokens: DUSK_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(DUSK_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "dark", hue: 310, chroma: 0.035, accent: "oklch(0.80 0.09 50)" }),
    motion: "soft",
  },
  warm: {
    tokens: WARM_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(WARM_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "dark", hue: 65, chroma: 0.015, accent: "oklch(0.76 0.1 78)" }),
    motion: "soft",
  },
  "high-contrast": {
    tokens: HIGH_CONTRAST_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(HIGH_CONTRAST_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "hc", hue: 290, chroma: 0, accent: "oklch(0.80 0.12 293)" }),
    motion: "soft",
  },
  light: {
    tokens: LIGHT_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(LIGHT_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "light", hue: 300, chroma: 0.006, accent: "oklch(0.50 0.14 293)" }),
    motion: "soft",
  },
  mist: {
    tokens: MIST_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(MIST_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "light", hue: 293, chroma: 0.016, accent: "oklch(0.52 0.15 293)" }),
    motion: "soft",
  },
  sepia: {
    tokens: SEPIA_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(SEPIA_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "light", hue: 80, chroma: 0.03, accent: "oklch(0.52 0.11 50)" }),
    motion: "soft",
  },
  "light-contrast": {
    tokens: LIGHT_CONTRAST_THEME_TOKENS,
    hud: deriveBuiltinHudThemeTokens(LIGHT_CONTRAST_THEME_TOKENS),
    ep: buildEpThemeTokens({ tone: "lc", hue: 300, chroma: 0.004, accent: "oklch(0.42 0.15 293)" }),
    motion: "soft",
  },
};

export const THEME_MOTION_PROPERTY_KEYS = [
  "--motion-duration-fast",
  "--motion-duration-normal",
  "--motion-duration-slow",
  "--motion-easing-standard",
  "--motion-easing-emphasized",
] as const;

export type ThemeMotionProperty = (typeof THEME_MOTION_PROPERTY_KEYS)[number];

export const THEME_MOTION_VARS: Record<ThemeMotionPreset, Record<ThemeMotionProperty, string>> = {
  minimal: {
    "--motion-duration-fast": "40ms",
    "--motion-duration-normal": "80ms",
    "--motion-duration-slow": "140ms",
    "--motion-easing-standard": "ease",
    "--motion-easing-emphasized": "ease",
  },
  soft: {
    "--motion-duration-fast": "80ms",
    "--motion-duration-normal": "140ms",
    "--motion-duration-slow": "220ms",
    "--motion-easing-standard": "ease",
    "--motion-easing-emphasized": "cubic-bezier(0.16, 1, 0.3, 1)",
  },
  expressive: {
    "--motion-duration-fast": "120ms",
    "--motion-duration-normal": "200ms",
    "--motion-duration-slow": "320ms",
    "--motion-easing-standard": "cubic-bezier(0.16, 1, 0.3, 1)",
    "--motion-easing-emphasized": "cubic-bezier(0.16, 1, 0.3, 1)",
  },
};

export function isBuiltinTheme(value: string): value is BuiltinTheme {
  return (BUILTIN_THEME_IDS as readonly string[]).includes(value);
}

export function getBuiltinThemeMetadata(id: string): BuiltinThemeMetadata | undefined {
  return BUILTIN_THEMES.find((theme) => theme.id === id);
}

export function getBuiltinThemeFallbackContract(
  base: BuiltinTheme,
): BuiltinThemeContract {
  return BUILTIN_THEME_CONTRACTS[base];
}

export function normalizeThemeSelection(
  value: unknown,
  customThemes: readonly Pick<CustomTheme, "id">[] = [],
): Theme {
  if (typeof value !== "string") return DEFAULT_BUILTIN_THEME_ID;
  const id = value.trim();
  if (isBuiltinTheme(id)) return id;
  if (id.startsWith("custom:") && customThemes.some((theme) => theme.id === id)) return id;
  return DEFAULT_BUILTIN_THEME_ID;
}
