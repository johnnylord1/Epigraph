import { describe, expect, it } from "vitest";
import type { Source } from "./types";
import { createNsfwFilter, filterBrowseLanguages, dedupeSources, matchPreferredLanguage, preferredSourceLanguage, shouldHideNsfw, visibleManga } from "./util";

const source = (id: string, name: string, lang: string): Source => ({
  id,
  name,
  lang,
  displayName: `${name} (${lang})`,
  iconUrl: "",
  isNsfw: false,
});

it("limits Browse by language only after a choice, without changing the installed list", () => {
  const sources = [source("1", "A", "pt-br"), source("2", "A", "en"), source("3", "B", "all")];
  expect(filterBrowseLanguages(sources)).toEqual(sources);
  expect(filterBrowseLanguages(sources, ["pt-BR", "all"])).toEqual([sources[0], sources[2]]);
  expect(filterBrowseLanguages(sources, [])).toEqual([]);
  expect(sources).toHaveLength(3);
});

describe("dedupeSources", () => {
  const sources = [
    source("mp-en", "MANGA Plus", "en"),
    source("mp-es", "MANGA Plus", "es"),
    source("mp-pt", "MANGA Plus", "pt-BR"),
    source("other", "Other", "en"),
  ];

  it("keeps one source per extension", () => {
    expect(dedupeSources(sources, "en").map((entry) => entry.id)).toEqual(["mp-en", "other"]);
  });

  it("matches a regional variant by its base language", () => {
    expect(dedupeSources(sources, "pt").map((entry) => entry.id)).toEqual(["mp-pt", "other"]);
    expect(dedupeSources(sources, "pt-BR").map((entry) => entry.id)).toEqual(["mp-pt", "other"]);
  });

  it("prefers an exact regional match ignoring case over a bare base-language source", () => {
    const regional = [
      source("md-pt", "MangaDex", "pt"),
      source("md-pt-br", "MangaDex", "pt-br"),
      source("md-en", "MangaDex", "en"),
    ];
    expect(dedupeSources(regional, "pt-BR").map((entry) => entry.id)).toEqual(["md-pt-br"]);
  });
});

describe("matchPreferredLanguage", () => {
  it("matches exact codes ignoring case before falling back to base language", () => {
    expect(matchPreferredLanguage(["en", "pt", "pt-br"], "pt-BR")).toBe("pt-br");
    expect(matchPreferredLanguage(["en", "pt"], "pt-BR")).toBe("pt");
    expect(matchPreferredLanguage(["en", "ja"], "pt-BR")).toBeNull();
  });
});

describe("preferredSourceLanguage", () => {
  it("lets the app language decide while the setting keeps its default", () => {
    expect(preferredSourceLanguage("en", "pt-BR")).toBe("pt-BR");
    expect(preferredSourceLanguage("", "pt-BR")).toBe("pt-BR");
    expect(preferredSourceLanguage("en", null)).toBe("en");
  });

  it("keeps a language the reader picked", () => {
    expect(preferredSourceLanguage("ja", "pt-BR")).toBe("ja");
  });
});

describe("createNsfwFilter", () => {
  const settings = {
    showNsfw: false,
    adultContentTags: ["hentai", "adult"],
    filterBlockedTags: true,
    nsfwFilteredTags: ["gore"],
    nsfwAllowedSourceIds: ["allowed"],
    nsfwBlockedSourceIds: ["blocked"],
  };
  const works = [
    { genre: ["Drama"], source: { id: "plain", isNsfw: false } },
    { genre: [" Adult Cast "], source: { id: "plain", isNsfw: false } },
    { genre: ["Drama"], source: { id: "plain", isNsfw: true } },
    { genre: ["Drama"], source: { id: "allowed", isNsfw: true } },
    { genre: ["Hentai"], source: { id: "allowed", isNsfw: true } },
    { genre: ["Drama"], source: { id: "blocked", isNsfw: false } },
    { genre: ["Extreme Gore"], source: { id: "allowed", isNsfw: false } },
    { genre: null, source: null },
  ] as unknown as Parameters<typeof shouldHideNsfw>[0][];

  it("gives a list the same verdicts as the single check", () => {
    const hidden = createNsfwFilter(settings);
    expect(works.map(hidden)).toEqual([false, true, true, false, true, true, true, false]);
    expect(works.map(hidden)).toEqual(works.map((work) => shouldHideNsfw(work, settings)));
    expect(works.filter(visibleManga(settings))).toEqual([works[0], works[3], works[7]]);
  });

  it("keeps source blocks and personal tags when adult works are shown", () => {
    const hidden = createNsfwFilter({ ...settings, showNsfw: true });
    expect(works.map(hidden)).toEqual([false, false, false, false, false, true, true, false]);
    const withoutTags = createNsfwFilter({ ...settings, showNsfw: true, filterBlockedTags: false });
    expect(withoutTags(works[6])).toBe(false);
  });
});
