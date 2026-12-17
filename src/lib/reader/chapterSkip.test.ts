import { describe, expect, it } from "vitest";
import { adjacentReaderChapter, NO_CHAPTER_SKIPS } from "./chapterSkip";

interface Ch { id: number; n: number; read?: boolean; g?: string }
const view = (c: Ch) => ({ number: c.n, read: Boolean(c.read), group: c.g ?? null });
const pick = (list: Ch[], fromId: number, step: 1 | -1, skipRead: boolean, skipDuplicates: boolean) =>
  adjacentReaderChapter(list, list.findIndex((c) => c.id === fromId), step, { skipRead, skipDuplicates }, view)?.id ?? null;

describe("adjacentReaderChapter", () => {
  const plain: Ch[] = [{ id: 1, n: 1 }, { id: 2, n: 2, read: true }, { id: 3, n: 3 }];

  it("steps by one without skips", () => {
    expect(adjacentReaderChapter(plain, 0, 1, NO_CHAPTER_SKIPS, view)?.id).toBe(2);
    expect(adjacentReaderChapter(plain, 0, -1, NO_CHAPTER_SKIPS, view)).toBeNull();
    expect(adjacentReaderChapter(plain, -1, 1, NO_CHAPTER_SKIPS, view)).toBeNull();
  });

  it("passes over read chapters", () => {
    expect(pick(plain, 1, 1, true, false)).toBe(3);
    expect(pick(plain, 3, -1, true, false)).toBe(1);
    expect(pick([{ id: 1, n: 1 }, { id: 2, n: 2, read: true }], 1, 1, true, false)).toBeNull();
  });

  const groups: Ch[] = [
    { id: 10, n: 1, g: "A" }, { id: 11, n: 1, g: "B" },
    { id: 20, n: 2, g: "B" }, { id: 21, n: 2, g: "A" },
    { id: 30, n: 3, g: "C" },
  ];

  it("passes over other groups' copies and keeps the group being read", () => {
    expect(pick(groups, 10, 1, false, true)).toBe(21);
    expect(pick(groups, 11, 1, false, true)).toBe(20);
    expect(pick(groups, 21, 1, false, true)).toBe(30);
    expect(pick(groups, 30, -1, false, true)).toBe(20);
    expect(pick(groups, 21, -1, false, true)).toBe(10);
  });

  it("shows every copy when duplicates are not skipped", () => {
    expect(pick(groups, 10, 1, false, false)).toBe(11);
  });

  it("prefers an unread copy when read chapters are skipped too", () => {
    const list: Ch[] = [{ id: 1, n: 1, g: "A" }, { id: 2, n: 2, g: "A", read: true }, { id: 3, n: 2, g: "B" }, { id: 4, n: 3 }];
    expect(pick(list, 1, 1, true, true)).toBe(3);
  });

  it("treats unnumbered chapters as distinct", () => {
    const list: Ch[] = [{ id: 1, n: -1 }, { id: 2, n: -1 }, { id: 3, n: Number.NaN }];
    expect(pick(list, 1, 1, false, true)).toBe(2);
    expect(pick(list, 2, 1, false, true)).toBe(3);
  });
});
