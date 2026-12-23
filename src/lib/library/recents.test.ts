import { beforeAll, describe, expect, it } from "vitest";
import { applyAppLanguage } from "../i18n/runtime";
import {
  buildLibraryTimeline,
  formatLibraryRecentWhen,
  groupRecentUpdates,
  libraryRecentEmptyCopy,
  libraryRecentOrderLabel,
  libraryRecentPlace,
  libraryTimelineDay,
  libraryTimelineDayLabels,
} from "./recents";

const now = new Date(2026, 11, 6, 12).getTime();
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

describe("library recents", () => {
  beforeAll(() => {
    applyAppLanguage("en");
  });

  it("files a time under today, yesterday, this week or earlier by calendar day", () => {
    expect(libraryTimelineDay(at(6, 0, 5), now)).toBe("today");
    expect(libraryTimelineDay(at(5, 23, 50), now)).toBe("yesterday");
    expect(libraryTimelineDay(at(1, 9), now)).toBe("week");
    expect(libraryTimelineDay(at(29 - 30, 9), now)).toBe("earlier");
    expect(libraryTimelineDay(0, now)).toBe("earlier");
  });

  it("says when in the words of the recents", () => {
    expect(formatLibraryRecentWhen(now - 20_000, now)).toBe("Just now");
    expect(formatLibraryRecentWhen(now - 20 * 60_000, now)).toMatch(/^20\s?m/);
    expect(formatLibraryRecentWhen(at(6, 9), now)).toMatch(/^3\s?h/);
    expect(formatLibraryRecentWhen(at(5, 22), now)).toBe("Yesterday");
    expect(formatLibraryRecentWhen(at(4, 22), now)).toBe("2 days ago");
    expect(formatLibraryRecentWhen(at(6 - 8, 10), now)).toBe("Last week");
    expect(formatLibraryRecentWhen(0, now)).toBe("");
  });

  it("names a numbered chapter by its number and keeps other names", () => {
    expect(libraryRecentPlace("Chapter 89")).toBe("Chapter 89");
    expect(libraryRecentPlace("Vol.2 Ch.14: The Gate")).toBe("Chapter 14");
    expect(libraryRecentPlace("Prologue")).toBe("Prologue");
    expect(libraryRecentPlace("  ")).toBe("");
    expect(libraryRecentPlace(null)).toBe("");
  });

  it("sums new chapters per work and keeps the newest notice time", () => {
    const grouped = groupRecentUpdates(
      [
        { mangaId: 1, chapterDelta: 2, createdAt: at(6, 8) },
        { mangaId: 1, chapterDelta: 1, createdAt: at(6, 10) },
        { mangaId: 2, chapterDelta: 4, createdAt: at(5, 10) },
        { mangaId: null, chapterDelta: 9, createdAt: at(6, 11) },
      ],
      (notice) => (notice.mangaId == null ? null : `comic:${notice.mangaId}`),
    );

    expect([...grouped.entries()]).toEqual([
      ["comic:1", { at: at(6, 10), newCount: 3 }],
      ["comic:2", { at: at(5, 10), newCount: 4 }],
    ]);
  });

  it("orders Updates newest first and leads each card with what is new", () => {
    const timeline = buildLibraryTimeline("updates", [
      { cardId: "a", at: at(5, 9), newCount: 1 },
      { cardId: "b", at: at(6, 9), newCount: 3 },
      { cardId: "c", at: at(6, 11), newCount: 0 },
      { cardId: "b", at: at(6, 11), newCount: 9 },
    ], now);

    expect(timeline.entries.map((entry) => [entry.cardId, entry.day, entry.lead, entry.note])).toEqual([
      ["b", "today", "3 new", ""],
      ["a", "yesterday", "1 new", ""],
    ]);
    expect(timeline.entries[1].detail).toBe("Yesterday");
  });

  it("orders History by last read and puts the chapter before when", () => {
    const timeline = buildLibraryTimeline("history", [
      { cardId: "old", at: at(1, 9) },
      { cardId: "new", at: at(6, 10), place: "Chapter 89" },
      { cardId: "same-a", at: at(5, 9), place: "Part II" },
      { cardId: "same-b", at: at(5, 9) },
    ], now);

    expect(timeline.entries.map((entry) => entry.cardId)).toEqual(["new", "same-a", "same-b", "old"]);
    expect(timeline.entries[0]).toMatchObject({ lead: "", detail: "Chapter 89" });
    expect(timeline.entries[0].note).toMatch(/^2\s?h/);
    expect(timeline.entries[2]).toMatchObject({ detail: "Yesterday", note: "" });
    expect(libraryTimelineDayLabels(["new", "old", "missing"], timeline)).toEqual(["Today", "This week", "Earlier"]);
  });

  it("explains an empty recent and names its order", () => {
    expect(libraryRecentEmptyCopy("updates", { autoLibraryUpdatesEnabled: true, libraryUpdateIntervalHours: 12 })).toEqual({
      title: "No new chapters.",
      body: "Library checks run every 12 hours.",
    });
    expect(libraryRecentEmptyCopy("updates", { autoLibraryUpdatesEnabled: false }).body).toBe(
      "Refresh the library to look for new chapters.",
    );
    expect(libraryRecentEmptyCopy("history", {})).toEqual({
      title: "No reading history yet.",
      body: "Chapters you read appear here.",
    });
    expect(libraryRecentOrderLabel("updates")).toBe("newest first");
    expect(libraryRecentOrderLabel("history")).toBe("last read first");
  });
});
