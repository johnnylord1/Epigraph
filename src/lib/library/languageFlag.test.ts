import { describe, expect, it } from "vitest";
import { hasLanguageFlag } from "./languageFlag";

describe("hasLanguageFlag", () => {
  it("has a flag for any source language", () => {
    for (const label of ["en", " PT-br ", "Portuguese", "日本語", "vi", "x"]) {
      expect(hasLanguageFlag(label, null)).toBe(true);
    }
  });

  it("reads the language from the source's name when there is no label", () => {
    expect(hasLanguageFlag("", "Asura Scans (EN)")).toBe(true);
    expect(hasLanguageFlag(null, "Union Mangas")).toBe(true);
    expect(hasLanguageFlag(undefined, "MangaDex")).toBe(false);
    expect(hasLanguageFlag("  ", null)).toBe(false);
  });
});
