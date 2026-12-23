import type { Settings } from "../../store/state.svelte";
import {
  DEFAULT_PROSE_READER_BACKGROUND_COLOR,
  DEFAULT_PROSE_READER_TEXT_COLOR,
} from "./prosePalette";

export type NovelTintBlend = NonNullable<Settings["novelCustomTintBlend"]>;

export type NovelReaderSettingsSource = Partial<Pick<Settings,
  | "novelColorFilter"
  | "novelCustomColors"
  | "novelCustomTint"
  | "novelCustomTintColor"
  | "novelCustomTintOpacity"
  | "novelCustomTintBlend"
  | "novelSourceFonts"
  | "proseReaderTextColor"
  | "proseReaderBackgroundColor"
>>;

export type ResolvedNovelReaderSettings = {
  colorFilter: NonNullable<Settings["novelColorFilter"]>;
  customColors: boolean;
  /** True only for old profiles, whose selected theme and custom colors kept their previous interaction. */
  legacyCustomColorBehavior: boolean;
  customTextColor: string;
  customBackgroundColor: string;
  customTint: boolean;
  customTintColor: string;
  customTintOpacity: number;
  customTintBlend: NovelTintBlend;
  sourceFonts: boolean;
};

const DEFAULT_NOVEL_TINT_COLOR = "#E8A23C";
const DEFAULT_NOVEL_TINT_OPACITY = 0.4;
const DEFAULT_NOVEL_TINT_BLEND: NovelTintBlend = "multiply";
const NOVEL_TINT_BLENDS = new Set<NovelTintBlend>(["multiply", "screen", "overlay", "soft-light", "color"]);

function safeTintColor(value: string | undefined): string {
  return value && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)
    ? value
    : DEFAULT_NOVEL_TINT_COLOR;
}

export type ReaderLook = Pick<ResolvedNovelReaderSettings,
  "colorFilter" | "customTint" | "customTintColor" | "customTintOpacity" | "customTintBlend">;

function resolveLook(
  colorFilter: Settings["novelColorFilter"],
  tint: boolean | undefined,
  color: string | undefined,
  opacity: number | undefined,
  blend: NovelTintBlend | undefined,
): ReaderLook {
  return {
    colorFilter: colorFilter === "gray" || colorFilter === "invert" || colorFilter === "sepia" ? colorFilter : "off",
    customTint: tint ?? false,
    customTintColor: safeTintColor(color),
    customTintOpacity: typeof opacity === "number" && Number.isFinite(opacity)
      ? Math.max(0, Math.min(1, opacity))
      : DEFAULT_NOVEL_TINT_OPACITY,
    customTintBlend: blend && NOVEL_TINT_BLENDS.has(blend) ? blend : DEFAULT_NOVEL_TINT_BLEND,
  };
}

/** The book reader's color filter and tint, kept apart from the novel reader's. */
export function resolveBookReaderLook(settings: Partial<Pick<Settings,
  "bookColorFilter" | "bookCustomTint" | "bookCustomTintColor" | "bookCustomTintOpacity" | "bookCustomTintBlend">>): ReaderLook {
  return resolveLook(settings.bookColorFilter, settings.bookCustomTint, settings.bookCustomTintColor,
    settings.bookCustomTintOpacity, settings.bookCustomTintBlend);
}

export function resolveNovelReaderSettings(settings: NovelReaderSettingsSource): ResolvedNovelReaderSettings {
  return {
    ...resolveLook(settings.novelColorFilter, settings.novelCustomTint, settings.novelCustomTintColor,
      settings.novelCustomTintOpacity, settings.novelCustomTintBlend),
    // Existing chapters use stored custom colors when present; disabling this opts back into the selected theme.
    customColors: settings.novelCustomColors ?? true,
    legacyCustomColorBehavior: settings.novelCustomColors === undefined,
    customTextColor: settings.proseReaderTextColor ?? DEFAULT_PROSE_READER_TEXT_COLOR,
    customBackgroundColor: settings.proseReaderBackgroundColor ?? DEFAULT_PROSE_READER_BACKGROUND_COLOR,
    // Source styles currently survive as normal inherited/inline chapter CSS when no setting was saved.
    sourceFonts: settings.novelSourceFonts ?? true,
  };
}
