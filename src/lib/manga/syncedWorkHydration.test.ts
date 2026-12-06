import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Manga } from "../types";
import {
  hydrateSyncedWorks,
  prioritizeSyncedWorkHydration,
  resetSyncedWorkHydrationStateForTest,
} from "./syncedWorkHydration";

const work = (id: number, sourceId: string, patch: Partial<Manga> = {}) => ({
  id, sourceId, title: `Work ${id}`, thumbnailUrl: "", inLibrary: true, ...patch,
}) as Manga;

describe("hydrateSyncedWorks", () => {
  beforeEach(() => resetSyncedWorkHydrationStateForTest());

  it("discards pending details and stops requesting chapters when the active profile changes", async () => {
    let activeProfile = "main";
    const requested: number[] = [];
    const saved: number[] = [];
    const requestedChapters: number[] = [];

    const result = await hydrateSyncedWorks([work(21, "source"), work(22, "source")], new Set(["source"]), {
      isCurrent: () => activeProfile === "main",
      fetchManga: async (id) => {
        requested.push(id);
        activeProfile = "other";
        return work(id, "source", { thumbnailUrl: `/cover/${id}` });
      },
      fetchChapters: async (id) => { requestedChapters.push(id); },
      onManga: (manga) => { saved.push(manga.id); },
      pauseMs: 0,
    });

    expect(requested).toEqual([21]);
    expect(saved).toEqual([]);
    expect(requestedChapters).toEqual([]);
    expect(result).toEqual({ hydrated: 0, failed: 0, remaining: 2 });
  });

  it("hydrates missing covers from installed sources and fetches chapters only when local count is zero", async () => {
    const fetchManga = vi.fn(async (id: number) => ({ ...work(id, "source"), thumbnailUrl: `/cover/${id}` }));
    const fetchChapters = vi.fn(async () => {});
    const onManga = vi.fn();
    const result = await hydrateSyncedWorks([
      work(1, "source"),
      work(2, "source", { chapterCount: 4 }),
      work(3, "not-installed"),
    ], new Set(["source"]), { fetchManga, fetchChapters, onManga, pauseMs: 0 });
    expect(result).toEqual({ hydrated: 2, failed: 0, remaining: 0 });
    expect(fetchManga).toHaveBeenCalledTimes(2);
    expect(fetchChapters).toHaveBeenCalledTimes(1);
    expect(onManga).toHaveBeenCalledTimes(2);
  });

  it("serializes work for one source and keeps failures out of a tight retry loop", async () => {
    let active = 0;
    let maxActive = 0;
    const fetchManga = vi.fn(async (id: number) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      if (id === 9) throw Error("permanent");
      return work(id, "source");
    });
    const ops = { fetchManga, fetchChapters: vi.fn(async () => {}), onManga: vi.fn(), pauseMs: 0, now: () => 1000 };
    await hydrateSyncedWorks([work(9, "source"), work(10, "source")], new Set(["source"]), ops);
    await hydrateSyncedWorks([work(9, "source")], new Set(["source"]), ops);
    expect(maxActive).toBe(1);
    expect(fetchManga.mock.calls.filter(([id]) => id === 9)).toHaveLength(1);
  });

  it("hydrates on-demand prioritized works first and bounds each background pass", async () => {
    const order: number[] = [];
    prioritizeSyncedWorkHydration(30);
    const works = [
      work(10, "source"),
      work(20, "source"),
      work(30, "source"),
      work(40, "source"),
    ];
    const ops = {
      fetchManga: async (id: number) => {
        order.push(id);
        return work(id, "source", { thumbnailUrl: `/cover/${id}` });
      },
      fetchChapters: async () => {},
      onManga: () => {},
      pauseMs: 0,
      maxWorksPerPass: 2,
    };

    const firstPass = await hydrateSyncedWorks(works, new Set(["source"]), ops);
    expect(firstPass).toEqual({ hydrated: 2, failed: 0, remaining: 2 });
    expect(order).toEqual([30, 10]);

    const secondPass = await hydrateSyncedWorks(works, new Set(["source"]), ops);
    expect(secondPass).toEqual({ hydrated: 2, failed: 0, remaining: 0 });
    expect(order).toEqual([30, 10, 20, 40]);
  });
});
