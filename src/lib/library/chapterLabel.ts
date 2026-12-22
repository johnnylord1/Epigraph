import { translate } from "../i18n/runtime";
import { extractedChapterNumber } from "../migration/chapterMapping";
import { chapterHeadingLine, chapterHeadingParts, type ChapterHeadingParts } from "../reader/readerLabels";

const numberLabel = (value: number) => translate("detail.chapterNumber", { value });

/**
 * One way to name a chapter everywhere: its number in the app's language ("Chapter 3") and, apart from it, the
 * title the source gives. Sources write the number in their own words ("Chapter 03", "Ch.3 - Dawn"), so a
 * name on its own is read for its number first. Without a title, `eyebrow` is empty and `title` is the number.
 */
export function chapterLabelParts(name: string | null | undefined, number?: number | null): ChapterHeadingParts {
  const known = typeof number === "number" && Number.isFinite(number) && number >= 0;
  const value = known ? number : Number(extractedChapterNumber(name ?? "") ?? Number.NaN);
  return chapterHeadingParts(name, value, numberLabel);
}

/** The one-line form: "Chapter 3", or "Chapter 3 · Dawn" when the chapter has a title. */
export function chapterLabel(name: string | null | undefined, number?: number | null): string {
  return chapterHeadingLine(chapterLabelParts(name, number));
}
