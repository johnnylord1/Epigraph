import type { Settings } from "../../store/state.svelte";
import { captureNovelLook, nightLook, type NovelLook } from "./novelCustomization";
import { PROSE_READER_SETTING_KEYS } from "./readerSettingsScope";

type Kind = "novel" | "book";
const { novel, book } = PROSE_READER_SETTING_KEYS;
const fields = Object.keys(novel) as (keyof typeof novel)[];

// Presets use novel keys. Only transfer typography and layout, never source or script permissions.
export function panelLook(kind: Kind, settings: Settings): NovelLook {
  if (kind === "novel") return captureNovelLook(settings);
  return {
    ...nightLook,
    ...Object.fromEntries(fields.map(key => [novel[key], settings[book[key]]])),
    proseReaderMargin: settings.bookProseReaderMargin,
    novelFirstLineIndent: settings.bookFirstLineIndent,
  };
}

export function panelPatch(kind: Kind, patch: Partial<NovelLook>): Partial<Settings> {
  if (kind === "novel") {
    // New colors, typed in or from a preset, show again after custom colors were switched off.
    const recolors = "proseReaderTextColor" in patch || "proseReaderBackgroundColor" in patch;
    return recolors ? { ...patch, novelCustomColors: undefined } : patch;
  }
  return {
    ...Object.fromEntries(fields.filter(key => novel[key] in patch).map(key => [book[key], patch[novel[key]]])),
    ...("proseReaderMargin" in patch && { bookProseReaderMargin: patch.proseReaderMargin }),
    ...("novelFirstLineIndent" in patch && { bookFirstLineIndent: patch.novelFirstLineIndent }),
  };
}
