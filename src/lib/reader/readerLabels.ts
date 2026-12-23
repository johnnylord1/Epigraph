/** Message keys for reader setting values shown in HUD summaries; values without a key are proper names. */
export const PROSE_THEME_LABEL_KEYS: Readonly<Record<string, string>> = {
  nocturne: "ui_nocturne",
  dark: "ui_dark",
  sepia: "ui_sepia",
  light: "ui_light",
  oled: "ui_oled",
  slate: "settings_reader_themeSlate",
  forest: "settings_reader_themeForest",
  warm: "settings_reader_themeWarm",
};

export const PDF_FIT_LABEL_KEYS: Readonly<Record<string, string>> = {
  width: "ui_width",
  height: "settings_reader_pdfFitHeight",
  page: "settings_reader_pdfFitPage",
  actual: "settings_reader_pdfFitActual",
};

/** Localized label for a reader setting value, falling back to the value itself (e.g. "Nord"). */
export function readerValueLabel(
  keys: Readonly<Record<string, string>>,
  value: string,
  translate: (key: string) => string,
): string {
  const key = keys[value];
  return key ? translate(key) : value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * How a chapter transition names the chapter it leads to, as in reader-end.html: "Chapter 89 · Lamplighters".
 * A name that already carries its number ("Chapter 6: The Lantern Keeper") stands alone, a chapter
 * without a name falls back to "Chapter 89", and one without a usable number keeps just its name.
 */
export function chapterHeading(
  name: string | null | undefined,
  number: number | null | undefined,
  numberLabel: (value: number) => string,
): string {
  const title = name?.trim() ?? "";
  if (typeof number !== "number" || !Number.isFinite(number) || number < 0) return title;
  if (!title) return numberLabel(number);
  const digits = String(number).replace(".", "\\.");
  if (new RegExp(`(?:^|\\D)${digits}(?!\\.?\\d)`).test(title)) return title;
  return `${numberLabel(number)} · ${title}`;
}

export type ChapterHeadingParts = { eyebrow: string; title: string };

const CHAPTER_WORD = String.raw`(?:chapter|chap\.?|ch\.?|episode|ep\.?|cap[ií]tulo|cap\.?)`;
const CHAPTER_SEPARATOR = String.raw`[:.\-–—·|)]`;

/**
 * How a novel chapter's page opens, as in reader-text.html: a "Chapter 7" eyebrow over the title
 * "Salt in the Receiver". A name that starts with its own number ("Chapter 7: Salt…", "Ch. 7 - Salt…",
 * "7. Salt…") gives that number to the eyebrow; a name that carries the number elsewhere stands alone;
 * a chapter without a name is titled by its number.
 */
export function chapterHeadingParts(
  name: string | null | undefined,
  number: number | null | undefined,
  numberLabel: (value: number) => string,
): ChapterHeadingParts {
  const title = name?.trim() ?? "";
  if (typeof number !== "number" || !Number.isFinite(number) || number < 0) return { eyebrow: "", title };
  const label = numberLabel(number);
  if (!title) return { eyebrow: "", title: label };
  const digits = String(number).replace(".", "\\.");
  const prefixes = [
    new RegExp(String.raw`^${CHAPTER_WORD}\s*#?0*${digits}(?!\.?\d)\s*(?:${CHAPTER_SEPARATOR}\s*)?`, "i"),
    new RegExp(String.raw`^#?0*${digits}(?!\.?\d)\s*${CHAPTER_SEPARATOR}\s*`),
  ];
  for (const prefix of prefixes) {
    const match = prefix.exec(title);
    if (!match) continue;
    const rest = title.slice(match[0].length).trim();
    return rest ? { eyebrow: label, title: rest } : { eyebrow: "", title: label };
  }
  if (new RegExp(`(?:^|\\D)${digits}(?!\\.?\\d)`).test(title)) return { eyebrow: "", title };
  return { eyebrow: label, title };
}

/** The top bar's one-line chapter name: "Chapter 7 · Salt in the Receiver". */
export function chapterHeadingLine(parts: ChapterHeadingParts): string {
  return parts.eyebrow ? `${parts.eyebrow} · ${parts.title}` : parts.title;
}

const headingKey = (text: string) => text.toLowerCase().replace(/[\s:.\-–—·|#)]+/g, " ").trim();

/** Whether a line at the top of a chapter's text only repeats the heading the reader already draws. */
export function repeatsChapterHeading(text: string, name: string | null | undefined, parts: ChapterHeadingParts): boolean {
  const key = headingKey(text);
  if (!key) return false;
  return [name ?? "", parts.title, parts.eyebrow, `${parts.eyebrow} ${parts.title}`]
    .some((candidate) => headingKey(candidate) === key);
}

/**
 * Minutes left in a chapter's text at the reader's place: about 230 words a minute, and 450 characters a minute
 * for Chinese, Japanese and Korean, which do not space their words. Null when the text is read.
 */
export function chapterMinutesLeft(text: string, fraction: number): number | null {
  const cjk = text.match(/[぀-ヿ㐀-鿿가-힯豈-﫿]/g)?.length ?? 0;
  const words = text.replace(/[぀-ヿ㐀-鿿가-힯豈-﫿]/g, " ").match(/\S+/g)?.length ?? 0;
  const left = (words / 230 + cjk / 450) * (1 - Math.max(0, Math.min(1, fraction)));
  return left < 0.25 ? null : Math.ceil(left);
}
