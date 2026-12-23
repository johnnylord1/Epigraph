import { describe, expect, it, vi } from "vitest";
import type { NovelSourceSearchResult } from "../novels/domain";

vi.mock("../novels/sources", () => ({ searchInstalledNovelSource: vi.fn() }));

import { searchNovelSourcesLive, type NovelSourceSearchOutcome } from "./novelSearch";

function result(sourceId: string, title: string): NovelSourceSearchResult {
  return { sourceId, title, path: `/${title}`, coverUrl: null };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const scopeInput = { profileId: "local", serverUrl: null };

describe("searchNovelSourcesLive", () => {
  it("reports each plugin as soon as it answers, best title first", async () => {
    const pending = new Map<string, ReturnType<typeof deferred<NovelSourceSearchResult[]>>>();
    const search = vi.fn((_scope: unknown, pluginId: string) => {
      const next = deferred<NovelSourceSearchResult[]>();
      pending.set(pluginId, next);
      return next.promise;
    });
    const reports: Array<[string, NovelSourceSearchOutcome]> = [];

    const run = searchNovelSourcesLive({
      scopeInput,
      pluginIds: ["slow", "fast"],
      query: "The Heron Ledger",
      title: "The Heron Ledger",
      search,
      onSourceDone: (pluginId, outcome) => reports.push([pluginId, outcome]),
    });
    await flush();
    pending.get("fast")!.resolve([result("fast", "Heron Tales"), result("fast", "The Heron Ledger")]);
    await flush();

    expect(reports.map(([id]) => id)).toEqual(["fast"]);
    expect(reports[0]![1].results.map((entry) => entry.result.title)).toEqual(["The Heron Ledger", "Heron Tales"]);
    expect(reports[0]![1].results[0]!.similarity).toBe(1);

    pending.get("slow")!.reject(new Error("Cloudflare"));
    await run;
    expect(reports[1]).toEqual(["slow", { results: [], error: "Cloudflare" }]);
  });

  it("reports a plugin that outlives its time as failed", async () => {
    vi.useFakeTimers();
    try {
      const reports: Array<[string, NovelSourceSearchOutcome]> = [];
      const run = searchNovelSourcesLive({
        scopeInput,
        pluginIds: ["stuck"],
        query: "Salt & Static",
        title: "Salt & Static",
        timeoutMs: 1000,
        search: () => new Promise<NovelSourceSearchResult[]>(() => {}),
        onSourceDone: (pluginId, outcome) => reports.push([pluginId, outcome]),
      });
      await vi.advanceTimersByTimeAsync(1000);
      await run;
      expect(reports).toHaveLength(1);
      expect(reports[0]![1].error).toMatch(/too long/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops reporting once the search is cancelled", async () => {
    const controller = new AbortController();
    const reports: string[] = [];
    const run = searchNovelSourcesLive({
      scopeInput,
      pluginIds: ["a", "b"],
      query: "Salt",
      title: "Salt",
      concurrency: 1,
      signal: controller.signal,
      search: async () => { controller.abort(); return []; },
      onSourceDone: (pluginId) => reports.push(pluginId),
    });
    await run;
    expect(reports).toEqual([]);
  });
});
