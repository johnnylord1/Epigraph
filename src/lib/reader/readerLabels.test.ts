import { describe, expect, it } from "vitest";
import { chapterHeading } from "./readerLabels";

const label = (value: number) => `Chapter ${value}`;

describe("chapterHeading", () => {
  it("puts the number before a plain chapter name", () => {
    expect(chapterHeading("Lamplighters", 89, label)).toBe("Chapter 89 · Lamplighters");
    expect(chapterHeading("Interlude", 12.5, label)).toBe("Chapter 12.5 · Interlude");
  });

  it("keeps a name that already carries its number", () => {
    expect(chapterHeading("Chapter 6: The Lantern Keeper", 6, label)).toBe("Chapter 6: The Lantern Keeper");
    expect(chapterHeading("Ch. 12.5 - Interlude", 12.5, label)).toBe("Ch. 12.5 - Interlude");
    expect(chapterHeading("第6話", 6, label)).toBe("第6話");
  });

  it("does not mistake another number for the chapter's", () => {
    expect(chapterHeading("Chapter 16", 6, label)).toBe("Chapter 6 · Chapter 16");
    expect(chapterHeading("Chapter 6.5", 6, label)).toBe("Chapter 6 · Chapter 6.5");
    expect(chapterHeading("1984", 98, label)).toBe("Chapter 98 · 1984");
  });

  it("falls back to the number, or to the name alone", () => {
    expect(chapterHeading("", 46, label)).toBe("Chapter 46");
    expect(chapterHeading(null, 46, label)).toBe("Chapter 46");
    expect(chapterHeading("  Quiet Canals  ", null, label)).toBe("Quiet Canals");
    expect(chapterHeading("Quiet Canals", -1, label)).toBe("Quiet Canals");
  });
});
