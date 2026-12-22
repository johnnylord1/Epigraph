/** The fields a resume choice needs; comics and tests pass anything that carries them. */
export interface ResumeCandidate {
  id: number;
  isRead: boolean;
}

/**
 * The chapter "Continue reading" opens, the same on Home, in the Library and on the work's page: the one read
 * last while it is unfinished, else the next unread after it, else any unread one, else the last read.
 * `readingOrder` runs from the first chapter to the last. Null when there is nothing to read.
 */
export function resumeChapterInReadingOrder<T extends ResumeCandidate>(
  readingOrder: readonly T[],
  lastReadChapterId: number | null | undefined,
): T | null {
  const lastIndex = lastReadChapterId == null
    ? -1
    : readingOrder.findIndex((chapter) => chapter.id === lastReadChapterId);
  const last = lastIndex >= 0 ? readingOrder[lastIndex] : null;
  if (last && !last.isRead) return last;
  return readingOrder.find((chapter, index) => index > lastIndex && !chapter.isRead)
    ?? readingOrder.find((chapter) => !chapter.isRead)
    ?? last
    ?? readingOrder[0]
    ?? null;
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
