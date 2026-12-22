import { describe, expect, test } from "vitest";
import { latestHistoryEntry, resumeChapterInReadingOrder } from "./resumeChapter";

const chapters = (...read: boolean[]) => read.map((isRead, index) => ({ id: index + 1, isRead }));

describe("resumeChapterInReadingOrder", () => {
  test("stays on the last opened chapter while it is unfinished, even past older half-read ones", () => {
    expect(resumeChapterInReadingOrder(chapters(true, false, false, false), 3)?.id).toBe(3);
  });

  test("moves to the next unread once the last one is read", () => {
    expect(resumeChapterInReadingOrder(chapters(true, true, true, false), 2)?.id).toBe(4);
  });

  test("goes back to a skipped chapter when nothing after the last one is unread", () => {
    expect(resumeChapterInReadingOrder(chapters(false, true, true), 3)?.id).toBe(1);
  });

  test("keeps the last chapter when everything is read", () => {
    expect(resumeChapterInReadingOrder(chapters(true, true, true), 2)?.id).toBe(2);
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
