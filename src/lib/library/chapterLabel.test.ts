import { describe, expect, test } from "vitest";
import { translate } from "../i18n/runtime";
import { chapterLabel, chapterLabelParts, splitChapterLabel } from "./chapterLabel";

// The number follows the app's language, whichever one the test run uses.
const numbered = (value: number) => translate("detail.chapterNumber", { value });

describe("chapterLabel", () => {
  test("a numbered name without a title is just its number", () => {
    expect(chapterLabel("Chapter 03")).toBe(numbered(3));
    expect(chapterLabel("Ch. 12.5")).toBe(numbered(12.5));
    expect(chapterLabel("", 4)).toBe(numbered(4));
  });

  test("a title stands beside the number", () => {
    expect(chapterLabel("Chapter 7: Salt in the Receiver")).toBe(`${numbered(7)} · Salt in the Receiver`);
    expect(chapterLabel("1: Quicksave", 1)).toBe(`${numbered(1)} · Quicksave`);
    expect(chapterLabelParts("Lamplighters", 89)).toEqual({ eyebrow: numbered(89), title: "Lamplighters" });
  });

  test("a name without a number is kept", () => {
    expect(chapterLabel("Epilogue")).toBe("Epilogue");
    expect(chapterLabel(null)).toBe("");
  });

  test("a line reads back into its number and title", () => {
    expect(splitChapterLabel(chapterLabel("Chapter 12.5"))).toEqual({ number: "12.5", title: "" });
    expect(splitChapterLabel(chapterLabel("Chapter 7: Salt"))).toEqual({ number: "7", title: "Salt" });
    expect(splitChapterLabel("Epilogue")).toBeNull();
    expect(splitChapterLabel(`${numbered(7)} and a half`)).toBeNull();
  });
});
