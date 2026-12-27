import { describe, expect, test } from "vitest";
import { latestHistoryEntry, resumeChapterInReadingOrder, resumeElsewhere } from "./resumeChapter";

const chapters = (...read: boolean[]) => read.map((isRead, index) => ({ id: index + 1, isRead }));

describe("resumeChapterInReadingOrder", () => {
  /** Twenty-page chapters; `pages` says how many of each unread one are behind the reader. */
  const started = (read: number, ...pages: number[]) => [
    ...chapters(...Array<boolean>(read).fill(true)),
    ...pages.map((count, index) => ({ id: read + index + 1, isRead: false, lastPageRead: Math.max(0, count - 1), pageCount: 20 })),
  ];

  test("a chapter opened far ahead and scrolled a little is not the one to continue", () => {
    expect(resumeChapterInReadingOrder(started(3, 0, 0, 0, 2), 7)?.id).toBe(4);
    expect(resumeChapterInReadingOrder(started(0, 0, 0, 3), 3)?.id).toBe(1);
  });

  test("continues the furthest chapter being read, whichever was opened last", () => {
    expect(resumeChapterInReadingOrder(started(3, 0, 0, 0, 5), 7)?.id).toBe(7);
    expect(resumeChapterInReadingOrder(started(3, 10, 0, 0, 12), 2)?.id).toBe(7);
  });

  test("goes by a few pages while the number of pages is unknown", () => {
    const ahead = (lastPageRead: number) => [...chapters(true, false), { id: 3, isRead: false, lastPageRead, pageCount: -1 }];
    expect(resumeChapterInReadingOrder(ahead(2), 3)?.id).toBe(2);
    expect(resumeChapterInReadingOrder(ahead(4), 3)?.id).toBe(3);
  });

  test("names the chapter only when it is not where the last opened one leads", () => {
    const list = started(3, 0, 0, 0, 2);
    const target = resumeChapterInReadingOrder(list, 7);
    expect(resumeElsewhere(list, target, 7)?.id).toBe(4);
    expect(resumeElsewhere(list, target, 3)).toBeNull();
    expect(resumeElsewhere(list, target, 4)).toBeNull();
    expect(resumeElsewhere(list, target, null)).toBeNull();
  });

  test("moves to the next unread once the last one is read", () => {
    expect(resumeChapterInReadingOrder(chapters(true, true, true, false), 2)?.id).toBe(4);
  });

  test("goes back to a skipped chapter when nothing after the last one is unread", () => {
    expect(resumeChapterInReadingOrder(chapters(false, true, true), 3)?.id).toBe(1);
  });

  test("keeps the furthest chapter when everything is read", () => {
    expect(resumeChapterInReadingOrder(chapters(true, true, true), 2)?.id).toBe(3);
  });

  test("starts at the first unread without history or when the chapter is gone", () => {
    expect(resumeChapterInReadingOrder(chapters(true, false), null)?.id).toBe(2);
    expect(resumeChapterInReadingOrder(chapters(true, false), 99)?.id).toBe(2);
    expect(resumeChapterInReadingOrder([], 1)).toBeNull();
  });
});

test("latestHistoryEntry picks the newest entry of the work", () => {
  const history = [
    { mangaId: 1, readAt: 10, chapterId: 1 },
    { mangaId: 2, readAt: 90, chapterId: 7 },
    { mangaId: 1, readAt: 30, chapterId: 3 },
  ];
  expect(latestHistoryEntry(history, 1)?.chapterId).toBe(3);
  expect(latestHistoryEntry(history, 5)).toBeNull();
});
