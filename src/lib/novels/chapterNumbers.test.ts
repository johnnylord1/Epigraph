import { expect, it } from "vitest";
import { withWrittenChapterNumbers } from "./chapterNumbers";

const chapters = (titles: string[], number: (order: number) => number | null = (order) => order) =>
  titles.map((title, order) => ({ title, order, chapterNumber: number(order) }));
const numbers = (list: readonly { chapterNumber?: number | null }[]) => list.map((chapter) => chapter.chapterNumber);

it("takes the written number when the source only gives the place counted from zero", () => {
  expect(numbers(withWrittenChapterNumbers(chapters(["1. Good Morning", "2. Problems", "Interlude", "3. The Truth", "Epilogue"]))))
    .toEqual([1, 2, 3, 3, 5]);
  const newestFirst = [...chapters(["1. Good Morning", "2. Problems"])].reverse();
  expect(numbers(withWrittenChapterNumbers(newestFirst))).toEqual([2, 1]);
});

it("leaves real numbers alone", () => {
  for (const list of [
    chapters(["Prologue", "Chapter 1", "Chapter 2"]),
    chapters(["Chapter 1", "Chapter 2"], (order) => order + 1),
    chapters(["Chapter 1", "Chapter 2"], () => null),
    chapters(["Dawn", "Dusk"]),
    [],
  ]) expect(withWrittenChapterNumbers(list)).toBe(list);
});
