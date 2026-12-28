import { extractedChapterNumber } from "../migration/chapterMapping";

interface NumberedChapter {
  title?: string | null;
  order: number;
  chapterNumber?: number | null;
}

/**
 * Some sources (Royal Road) give a chapter's place in the list, counted from zero, instead of its number, so
 * "6. Concentrate" came out as chapter 5. Those chapters take the number their title writes, else their place
 * counted from one. Sources that number their chapters, a prologue 0 included, come back as they are.
 */
export function withWrittenChapterNumbers<T extends NumberedChapter>(chapters: T[]): T[] {
  if (chapters.length === 0 || !chapters.every((chapter) => chapter.chapterNumber === chapter.order)) return chapters;
  const written = chapters.map((chapter) => {
    const number = extractedChapterNumber(chapter.title ?? "");
    return number === null ? null : Number(number);
  });
  const first = chapters.reduce((best, chapter, index) =>
    written[index] !== null && (best < 0 || chapter.order < chapters[best].order) ? index : best, -1);
  if (first < 0 || written[first] !== chapters[first].order + 1) return chapters;
  return chapters.map((chapter, index) => ({ ...chapter, chapterNumber: written[index] ?? chapter.order + 1 }));
}
