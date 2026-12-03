export type ReaderKind = "manga" | "novel" | "book";

/** Comics brightness stays isolated; novels and books share the prose brightness keys. */
export const READER_BRIGHTNESS_SETTING_KEY = {
  manga: "readerBrightness",
  novel: "novelReaderBrightness",
  book: "novelReaderBrightness",
} as const satisfies Record<ReaderKind, string>;

/** Zoom is only meaningful for image readers; manga and PDF clamp to different ranges. */
export const READER_ZOOM_SETTING_KEY = {
  manga: "readerZoom",
  book: "bookReaderZoom",
} as const;

/** Prose typography keys are shared by web novels and EPUB/PDF-reflow books. */
export const PROSE_READER_SETTING_KEYS = {
  novel: {
    fontSize: "proseReaderFontSize",
    fontFamily: "proseReaderFontFamily",
    lineHeight: "proseReaderLineHeight",
    paragraphSpacing: "proseReaderParagraphSpacing",
    contentWidth: "proseReaderContentWidth",
    textColor: "proseReaderTextColor",
    backgroundColor: "proseReaderBackgroundColor",
    theme: "proseReaderTheme",
    textAlign: "proseReaderTextAlign",
    fullWidth: "proseReaderFullWidth",
  },
  book: {
    fontSize: "proseReaderFontSize",
    fontFamily: "proseReaderFontFamily",
    lineHeight: "proseReaderLineHeight",
    paragraphSpacing: "proseReaderParagraphSpacing",
    contentWidth: "proseReaderContentWidth",
    textColor: "proseReaderTextColor",
    backgroundColor: "proseReaderBackgroundColor",
    theme: "proseReaderTheme",
    textAlign: "proseReaderTextAlign",
    fullWidth: "proseReaderFullWidth",
  },
} as const;

const BOOK_PROSE_SETTING_ALIASES: Readonly<Record<string, string>> = {
  proseReaderFontSize: "bookProseReaderFontSize",
  proseReaderFontFamily: "bookProseReaderFontFamily",
  proseReaderLineHeight: "bookProseReaderLineHeight",
  proseReaderParagraphSpacing: "bookProseReaderParagraphSpacing",
  proseReaderContentWidth: "bookProseReaderContentWidth",
  proseReaderTextColor: "bookProseReaderTextColor",
  proseReaderBackgroundColor: "bookProseReaderBackgroundColor",
  proseReaderTheme: "bookProseReaderTheme",
  proseReaderTextAlign: "bookProseReaderTextAlign",
  proseReaderFullWidth: "bookProseReaderFullWidth",
};

/** Mirrors either legacy prose key family and brightness key onto the shared values. */
export function syncSharedProseReaderSettings<T extends object>(record: T): T {
  const source = record as Record<string, unknown>;
  let next: Record<string, unknown> | null = null;
  for (const [sharedKey, bookKey] of Object.entries(BOOK_PROSE_SETTING_ALIASES)) {
    if (sharedKey in source && bookKey in source && Object.is(source[sharedKey], source[bookKey])) continue;
    const key = sharedKey in source ? sharedKey : bookKey in source ? bookKey : null;
    if (!key) continue;
    next ??= { ...source };
    next[sharedKey] = source[key];
    next[bookKey] = source[key];
  }
  const brightnessKey = "novelReaderBrightness" in source
    ? "novelReaderBrightness"
    : "bookReaderBrightness" in source
      ? "bookReaderBrightness"
      : null;
  if (brightnessKey && !("novelReaderBrightness" in source && "bookReaderBrightness" in source
    && Object.is(source.novelReaderBrightness, source.bookReaderBrightness))) {
    next ??= { ...source };
    next.novelReaderBrightness = source[brightnessKey];
    next.bookReaderBrightness = source[brightnessKey];
  }
  return (next ?? record) as T;
}

/**
 * Legacy book keys are seeded from the shared prose keys when only the newer key exists.
 */
export const SPLIT_READER_SETTING_SEEDS = {
  novelReaderBrightness: "readerBrightness",
  bookReaderBrightness: "readerBrightness",
  bookReaderZoom: "readerZoom",
  ...Object.fromEntries(
    Object.entries(BOOK_PROSE_SETTING_ALIASES).map(([sharedKey, legacyKey]) => [legacyKey, sharedKey]),
  ),
} as Readonly<Record<string, string>>;

/** Fills missing per-reader keys from their legacy shared value; never overwrites. */
export function seedSplitReaderSettings<T extends object>(record: T): T {
  const source = record as Record<string, unknown>;
  let seeded: Record<string, unknown> | null = null;
  for (const [key, legacyKey] of Object.entries(SPLIT_READER_SETTING_SEEDS)) {
    if (key in source || !(legacyKey in source)) continue;
    if ((key === "novelReaderBrightness" || key === "bookReaderBrightness")
      && ("novelReaderBrightness" in source || "bookReaderBrightness" in source)) continue;
    seeded ??= { ...source };
    seeded[key] = source[legacyKey];
  }
  return syncSharedProseReaderSettings((seeded ?? record) as T);
}
