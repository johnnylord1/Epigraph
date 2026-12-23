import { describe, expect, it } from "vitest";
import { findSettings, type FinderEntry } from "../components/settings/settingsFinder";

const entries: FinderEntry[] = [
  { id: "p/security", section: "security", page: "", label: "Segurança" },
  { id: "p/library", section: "library", page: "", label: "Biblioteca", words: ["capas"] },
  { id: "covers", section: "library", page: "Biblioteca", label: "Tamanho das capas", hint: "Quantas cabem por linha" },
  { id: "flare", section: "security", page: "Segurança", label: "Usar FlareSolverr", words: ["cloudflare"] },
];
const labels = (query: string) => findSettings(entries, query).map((entry) => entry.label);

describe("findSettings", () => {
  it("ignores accents and case and puts the page first", () => {
    expect(labels("SEGURANCA")[0]).toBe("Segurança");
  });

  it("finds a row by words out of order and by another name for it", () => {
    expect(labels("capas tamanho")).toContain("Tamanho das capas");
    expect(labels("cloudflare")).toEqual(["Usar FlareSolverr"]);
  });

  it("marks the match in the label's own letters", () => {
    expect(findSettings(entries, "seguranc")[0].parts).toEqual([{ text: "Seguranç", match: true }, { text: "a", match: false }]);
  });

  it("returns nothing for an empty or unknown query", () => {
    expect(labels("  ")).toEqual([]);
    expect(labels("zzz")).toEqual([]);
  });
});
