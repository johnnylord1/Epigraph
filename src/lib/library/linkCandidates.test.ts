import { describe, expect, test } from "vitest";
import { linkLikeness, rankLinkCandidates, type LinkCandidate } from "./linkCandidates";

const WORK = { title: "The Lantern Keeper", author: "Aoi Kurosawa" };
const work = (id: number, title: string, author: string | null = null): LinkCandidate<number> =>
  ({ id, title, author, coverUrl: null, source: null, chapterCount: null });

describe("link candidates", () => {
  test("tells the same work from one that only shares part of the title", () => {
    expect(linkLikeness(WORK, work(1, "the lantern-keeper", "Aoi Kurosawa"))).toBe(3);
    expect(linkLikeness(WORK, work(1, "The Lantern Keeper", "Someone Else"))).toBe(2);
    expect(linkLikeness({ ...WORK, author: null }, work(1, "The Lantern Keeper"))).toBe(2);
    expect(linkLikeness(WORK, work(1, "The Lantern Keeper: Side Stories"))).toBe(1);
    expect(linkLikeness(WORK, work(1, "Veil of Lanterns"))).toBe(0);
  });

  test("puts linked works first, then the likely copies, then the rest by title", () => {
    const list = [
      work(1, "Zebra"),
      work(2, "Ash"),
      work(3, "The Lantern Keeper: Side Stories"),
      work(4, "The Lantern Keeper", "Aoi Kurosawa"),
      work(5, "Moth Choir"),
    ];
    expect(rankLinkCandidates(WORK, list, "", new Set([5])).map((row) => row.id)).toEqual([5, 4, 3, 2, 1]);
  });

  test("searches titles and authors, linked works included", () => {
    const list = [work(1, "Zebra"), work(2, "Ash", "Aoi Kurosawa"), work(3, "Kurosawa Nights")];
    expect(rankLinkCandidates(WORK, list, " kuro ", new Set([1])).map((row) => row.id)).toEqual([2, 3]);
  });
});
