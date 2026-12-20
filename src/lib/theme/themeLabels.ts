import type { BuiltinThemeMetadata } from "./contract";

/** Message keys for builtin theme names; Nocturne and AMOLED are proper names and stay as authored. */
const BUILTIN_THEME_LABEL_KEYS: Readonly<Record<string, string>> = {
  dark: "theme_name_dark",
  "high-contrast": "theme_name_highContrast",
  light: "theme_name_light",
  "light-contrast": "theme_name_lightContrast",
  midnight: "theme_name_midnight",
  slate: "theme_name_slate",
  forest: "theme_name_forest",
  ocean: "theme_name_ocean",
  rosewood: "theme_name_rosewood",
  dusk: "theme_name_dusk",
  mist: "theme_name_mist",
  sepia: "theme_name_sepia",
  warm: "theme_name_warm",
};

export function builtinThemeLabel(theme: Pick<BuiltinThemeMetadata, "id" | "label">, translate: (key: string) => string): string {
  const key = BUILTIN_THEME_LABEL_KEYS[theme.id];
  return key ? translate(key) : theme.label;
}

/** Message keys for the one-line look of each builtin theme (Settings theme row, first-run Theme step). */
const BUILTIN_THEME_SHORT_KEYS: Readonly<Record<string, string>> = {
  nocturne: "theme_short_nocturne",
  dark: "theme_short_dark",
  amoled: "theme_short_amoled",
  midnight: "theme_short_midnight",
  slate: "theme_short_slate",
  forest: "theme_short_forest",
  ocean: "theme_short_ocean",
  rosewood: "theme_short_rosewood",
  dusk: "theme_short_dusk",
  warm: "theme_short_warm",
  "high-contrast": "theme_short_highContrast",
  light: "theme_short_light",
  mist: "theme_short_mist",
  sepia: "theme_short_sepia",
  "light-contrast": "theme_short_lightContrast",
};

export function builtinThemeDescription(theme: Pick<BuiltinThemeMetadata, "id" | "description">, translate: (key: string) => string): string {
  const key = BUILTIN_THEME_SHORT_KEYS[theme.id];
  return key ? translate(key) : theme.description;
}
