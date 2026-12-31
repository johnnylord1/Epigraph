import { describe, expect, it } from "vitest";
import { genreDisplayLabel, tasteTagLabel } from "./genreLabels";
import { recommendationTagTokens } from "./metadata";
import { buildTasteProfile } from "./tasteProfile";

describe("taste tags across languages", () => {
  it("folds Portuguese and Spanish genres into the same token", () => {
    expect(recommendationTagTokens("Ação")).toEqual(["action"]);
    expect(recommendationTagTokens("Acción")).toEqual(["action"]);
    expect(recommendationTagTokens("Ficção Científica")).toEqual(["sci fi"]);
  });

  it("does not list a genre twice when sources disagree on language", () => {
    const profile = buildTasteProfile([
      { id: "a", title: "A", contentType: "manga", status: "reading", tags: ["Action", "Adventure"] },
      { id: "b", title: "B", contentType: "manga", status: "reading", tags: ["Ação", "Aventura"] },
    ]);
    expect(profile.topTags).toEqual(["action", "adventure"]);
  });

  it("names tags in the app language", () => {
    expect(tasteTagLabel("action", "pt-BR")).toBe("Ação");
    expect(tasteTagLabel("sci fi", "ja")).toBe("SF");
    expect(tasteTagLabel("sci fi", "en")).toBe("Sci-fi");
    expect(tasteTagLabel("slice of life", "en-US")).toBe("Slice of life");
    expect(tasteTagLabel("isekai", "ja")).toBe("異世界");
    expect(tasteTagLabel("shounen", "pt-BR")).toBe("Shounen");
  });

  it("shows a source's genre names and slugs in the app language", () => {
    expect(genreDisplayLabel("Action", "pt-BR")).toBe("Ação");
    expect(genreDisplayLabel("Sci-Fi", "es")).toBe("Ciencia ficción");
    expect(genreDisplayLabel("Martial Arts", "ja")).toBe("武術");
    expect(genreDisplayLabel("Romance", "zh-CN")).toBe("恋爱");
    expect(genreDisplayLabel("Ação", "ja")).toBe("アクション");
    expect(genreDisplayLabel("slice_of_life", "pt-BR")).toBe("Cotidiano");
    expect(genreDisplayLabel("full_color", "pt-BR")).toBe("Colorido");
  });

  it("keeps names the app does not know, and English ones in English", () => {
    expect(genreDisplayLabel("Sci-Fi", "en")).toBe("Sci-Fi");
    expect(genreDisplayLabel("Slice of Life", "en")).toBe("Slice of Life");
    expect(genreDisplayLabel("martial_arts", "en")).toBe("Martial Arts");
    expect(genreDisplayLabel("Non_human", "en")).toBe("Non Human");
    expect(genreDisplayLabel("time-travel", "en")).toBe("Time Travel");
    expect(genreDisplayLabel("Iyashikei", "pt-BR")).toBe("Iyashikei");
    expect(genreDisplayLabel("Romantic Comedy", "pt-BR")).toBe("Romantic Comedy");
  });
});
