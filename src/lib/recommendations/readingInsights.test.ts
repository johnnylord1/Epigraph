import { describe, expect, it } from "vitest";
import { DROPPED_AFTER_MS, dropPoint, finishedPerMonth, lastReadByWork, type InsightWork } from "./readingInsights";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 17);
const work = (patch: Partial<InsightWork>): InsightWork => ({
  id: 1, total: 50, unread: 0, finished: false, genres: ["Action"], lastReadAt: NOW - DAY, ...patch,
});

describe("reading insights", () => {
  it("keeps the latest read of each work", () => {
    expect([...lastReadByWork([{ mangaId: 1, readAt: 5 }, { mangaId: 1, readAt: 9 }, { mangaId: 2, readAt: 3 }])]).toEqual([[1, 9], [2, 3]]);
  });

  it("counts a finished work in the month of its last read", () => {
    const starts = [Date.UTC(2026, 9, 1), Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 1)];
    const counts = finishedPerMonth([
      work({ id: 1, finished: true, lastReadAt: Date.UTC(2026, 10, 20) }),
      work({ id: 2, finished: true, lastReadAt: Date.UTC(2026, 11, 2) }),
      work({ id: 3, finished: false, lastReadAt: Date.UTC(2026, 11, 3) }),
      work({ id: 4, finished: true, lastReadAt: Date.UTC(2026, 5, 1) }),
    ], starts);
    expect(counts).toEqual([0, 1, 1]);
  });

  it("names the genre left most often and the median chapter it stops at", () => {
    const idle = NOW - DROPPED_AFTER_MS - DAY;
    const dropped = [12, 30, 31, 40].map((read, index) => work({ id: index + 1, total: 80, unread: 80 - read, lastReadAt: idle }));
    expect(dropPoint([
      ...dropped,
      work({ id: 9, total: 80, unread: 70, lastReadAt: NOW - DAY }),
      work({ id: 10, total: 80, unread: 0, lastReadAt: idle }),
    ], NOW)).toEqual({ genre: "Action", chapter: 31 });
    expect(dropPoint(dropped.slice(0, 3), NOW)).toBeNull();
  });
});
