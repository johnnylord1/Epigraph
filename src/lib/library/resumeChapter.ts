/** The fields a resume choice needs; comics and tests pass anything that carries them. */
export interface ResumeCandidate {
  id: number;
  isRead: boolean;
  /** Counted from zero, as Suwayomi keeps it. */
  lastPageRead?: number | null;
  pageCount?: number | null;
}

/**
 * How much of a chapter has to be behind the reader before it counts as being read. Opening one far ahead and
 * scrolling a little is only a look at it.
 */
export const STARTED_CHAPTER = 0.25;
/** Stands in for the share while a chapter's page count is unknown. */
const STARTED_PAGES = 5;

export interface ReadingPlaces {
  isRead(index: number): boolean;
  /** How far an unread chapter was read, 0 to 1; null when nothing tells. */
  fraction(index: number): number | null;
}

/** The furthest chapter read or being read, first chapter first; -1 when there is none. */
export function furthestReadIndex(count: number, places: ReadingPlaces): number {
  for (let index = count - 1; index >= 0; index -= 1) {
    if (places.isRead(index) || (places.fraction(index) ?? 0) >= STARTED_CHAPTER) return index;
  }
  return -1;
}

/**
 * The chapter "Continue reading" opens, the same on Home, in the Library and on the work's page: the furthest one
 * being read, else the one after the furthest read, else a skipped one, else the furthest again. Before anything is
 * read it is the first one, unless the last opened one cannot say how far it was read. -1 without chapters.
 */
export function resumeIndex(count: number, places: ReadingPlaces, lastOpenedIndex: number): number {
  const furthest = furthestReadIndex(count, places);
  if (furthest < 0) return lastOpenedIndex >= 0 && places.fraction(lastOpenedIndex) === null ? lastOpenedIndex : Math.min(0, count - 1);
  if (!places.isRead(furthest)) return furthest;
  if (furthest + 1 < count) return furthest + 1;
  for (let index = 0; index < count; index += 1) if (!places.isRead(index)) return index;
  return furthest;
}

function pagesReadFraction({ lastPageRead, pageCount }: ResumeCandidate): number | null {
  if (lastPageRead == null) return null;
  if (lastPageRead <= 0) return 0;
  if (pageCount && pageCount > 0) return Math.min(1, (lastPageRead + 1) / pageCount);
  return lastPageRead + 1 >= STARTED_PAGES ? STARTED_CHAPTER : 0;
}

/** `readingOrder` runs from the first chapter to the last. Null when there is nothing to read. */
export function resumeChapterInReadingOrder<T extends ResumeCandidate>(
  readingOrder: readonly T[],
  lastOpenedChapterId: number | null | undefined,
): T | null {
  const lastOpened = lastOpenedChapterId == null
    ? -1
    : readingOrder.findIndex((chapter) => chapter.id === lastOpenedChapterId);
  return readingOrder[resumeIndex(readingOrder.length, {
    isRead: (index) => readingOrder[index].isRead,
    fraction: (index) => pagesReadFraction(readingOrder[index]),
  }, lastOpened)] ?? null;
}

/**
 * The chapter to name beside "Continue reading" when it is not where the last opened one leads, such as after a
 * look far ahead. Null when it is that chapter or the one after it, which the page already names.
 */
export function resumeElsewhere<T extends ResumeCandidate>(
  readingOrder: readonly T[],
  target: T | null,
  lastOpenedChapterId: number | null | undefined,
): T | null {
  const lastOpened = readingOrder.findIndex((chapter) => chapter.id === lastOpenedChapterId);
  if (!target || lastOpened < 0) return null;
  const step = readingOrder.indexOf(target) - lastOpened;
  return step === 0 || step === 1 ? null : target;
}

/** The newest history entry of a work, whatever order the history is kept in. */
export function latestHistoryEntry<T extends { mangaId: number; readAt: number }>(
  history: readonly T[],
  mangaId: number,
): T | null {
  let latest: T | null = null;
  for (const entry of history) {
    if (entry.mangaId === mangaId && (!latest || entry.readAt > latest.readAt)) latest = entry;
  }
  return latest;
}
