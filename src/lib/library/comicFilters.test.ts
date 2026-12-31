import { describe, expect, it } from "vitest";
import { translate } from "../i18n/runtime";
import { comicHasNewChapters, comicSourceName, comicSourceOptions } from "./comicFilters";

describe("comic library filters", () => {
  it("lists sources by size and names the local source", () => {
    const options = comicSourceOptions([
      { sourceId: "7", source: { id: "7", name: "mangadex", displayName: "MangaDex (EN)" } },
      { sourceId: "0", source: { id: "0", name: "Local source", displayName: "Local source" } },
      { sourceId: "7", source: { id: "7", name: "mangadex", displayName: "MangaDex (EN)" } },
      { sourceId: null, source: null },
    ], "Local");
    expect(options).toEqual([
      { id: "7", name: "MangaDex (EN)", count: 2 },
      { id: "0", name: "Local", count: 1 },
    ]);
  });

  it("does not name a source whose extension is not installed by its number", () => {
    expect(comicSourceOptions([{ sourceId: "9", source: null }], "Local")).toEqual([
      { id: "9", name: translate("libraryUpdate.sourceNotInstalled"), count: 1 },
    ]);
  });

  it("names the local source in the app's language and other sources as they name themselves", () => {
    expect(comicSourceName({ id: "0", displayName: "Local source" })).toBe(translate("ui_localSource"));
    expect(comicSourceName({ id: "7", name: "mangadex", displayName: "MangaDex (EN)" })).toBe("MangaDex (EN)");
    expect(comicSourceName({ id: "7", name: "mangadex" })).toBe("mangadex");
    expect(comicSourceName(null)).toBe("");
  });

  it("counts chapters fetched after the last read as new", () => {
    const read = { lastReadChapter: { lastReadAt: "1000" } };
    expect(comicHasNewChapters({ ...read, unreadCount: 2, latestFetchedChapter: { fetchedAt: "2000" } })).toBe(true);
    expect(comicHasNewChapters({ ...read, unreadCount: 2, latestFetchedChapter: { fetchedAt: "900" } })).toBe(false);
    expect(comicHasNewChapters({ ...read, unreadCount: 0, latestFetchedChapter: { fetchedAt: "2000" } })).toBe(false);
    // never opened: nothing is new yet
    expect(comicHasNewChapters({ unreadCount: 5, latestFetchedChapter: { fetchedAt: "2000" } })).toBe(false);
    // read on this device after the fetch, before Suwayomi heard of it
    expect(comicHasNewChapters({ ...read, unreadCount: 2, latestFetchedChapter: { fetchedAt: "2000" } }, 2_500_000)).toBe(false);
  });
});
