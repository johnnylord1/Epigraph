import { describe, expect, it } from "vitest";
import { chapterHeadingLine, chapterHeadingParts, chapterMinutesLeft, repeatsChapterHeading } from "./readerLabels";

const label = (value: number) => `Chapter ${value}`;

describe("chapterHeadingParts", () => {
  it("moves the chapter's own number into the eyebrow", () => {
    expect(chapterHeadingParts("Chapter 7: Salt in the Receiver", 7, label)).toEqual({ eyebrow: "Chapter 7", title: "Salt in the Receiver" });
    expect(chapterHeadingParts("Ch. 12.5 - Interlude", 12.5, label)).toEqual({ eyebrow: "Chapter 12.5", title: "Interlude" });
    expect(chapterHeadingParts("Capítulo 3 — A Ponte", 3, label)).toEqual({ eyebrow: "Chapter 3", title: "A Ponte" });
    expect(chapterHeadingParts("7. Salt in the Receiver", 7, label)).toEqual({ eyebrow: "Chapter 7", title: "Salt in the Receiver" });
  });

  it("puts the number over a plain name", () => {
    expect(chapterHeadingParts("Salt in the Receiver", 7, label)).toEqual({ eyebrow: "Chapter 7", title: "Salt in the Receiver" });
    expect(chapterHeadingParts("1984", 98, label)).toEqual({ eyebrow: "Chapter 98", title: "1984" });
  });

  it("titles a bare number, and keeps a name with the number elsewhere whole", () => {
    expect(chapterHeadingParts("Chapter 7", 7, label)).toEqual({ eyebrow: "", title: "Chapter 7" });
    expect(chapterHeadingParts("", 7, label)).toEqual({ eyebrow: "", title: "Chapter 7" });
    expect(chapterHeadingParts("Volume 2, Chapter 7", 7, label)).toEqual({ eyebrow: "", title: "Volume 2, Chapter 7" });
    expect(chapterHeadingParts("7 Days of Rain", 7, label)).toEqual({ eyebrow: "", title: "7 Days of Rain" });
    expect(chapterHeadingParts("Chapter 16", 6, label)).toEqual({ eyebrow: "Chapter 6", title: "Chapter 16" });
    expect(chapterHeadingParts("Prologue", null, label)).toEqual({ eyebrow: "", title: "Prologue" });
  });

  it("joins the parts for the top bar", () => {
    expect(chapterHeadingLine(chapterHeadingParts("Chapter 7: Salt in the Receiver", 7, label))).toBe("Chapter 7 · Salt in the Receiver");
    expect(chapterHeadingLine(chapterHeadingParts("Prologue", null, label))).toBe("Prologue");
    expect(chapterHeadingLine(chapterHeadingParts("Ch.2", 2, label))).toBe("Chapter 2");
  });
});

describe("repeatsChapterHeading", () => {
  const parts = chapterHeadingParts("Chapter 7: Salt in the Receiver", 7, label);

  it("matches the name, the title, the number or both", () => {
    expect(repeatsChapterHeading("Salt in the Receiver", "Chapter 7: Salt in the Receiver", parts)).toBe(true);
    expect(repeatsChapterHeading("CHAPTER 7 - Salt in the Receiver", "Chapter 7: Salt in the Receiver", parts)).toBe(true);
    expect(repeatsChapterHeading("Chapter 7", "Chapter 7: Salt in the Receiver", parts)).toBe(true);
  });

  it("leaves the chapter's text alone", () => {
    expect(repeatsChapterHeading("The receiver had been warm for an hour.", "Chapter 7: Salt in the Receiver", parts)).toBe(false);
    expect(repeatsChapterHeading("   ", "Chapter 7: Salt in the Receiver", parts)).toBe(false);
  });
});

describe("chapterMinutesLeft", () => {
  const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");

  it("counts what is left at about 230 words a minute", () => {
    expect(chapterMinutesLeft(words(2300), 0)).toBe(10);
    expect(chapterMinutesLeft(words(2300), 0.41)).toBe(6);
  });

  it("counts characters for unspaced scripts", () => {
    expect(chapterMinutesLeft("字".repeat(4500), 0)).toBe(10);
  });

  it("says nothing once the chapter is read", () => {
    expect(chapterMinutesLeft(words(2300), 1)).toBeNull();
    expect(chapterMinutesLeft("", 0)).toBeNull();
  });
});
