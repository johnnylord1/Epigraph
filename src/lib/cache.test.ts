import { beforeEach, describe, expect, it, vi } from "vitest";
import { cache } from "./cache";

describe("cache diagnostics and trimming", () => {
  beforeEach(() => {
    vi.useRealTimers();
    cache.clearAll();
  });

  it("trims expired entries and reports cache groups", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);

    await cache.get("short", () => Promise.resolve("value"), 100, "group-a");
    await cache.get("long", () => Promise.resolve("kept"), 5_000, "group-a");

    vi.setSystemTime(1_200);
    expect(cache.stats().expiredEntryCount).toBe(1);

    cache.trimExpired();

    const stats = cache.stats();
    expect(stats.entryCount).toBe(1);
    expect(stats.expiredEntryCount).toBe(0);
    expect(stats.keysByGroup["group-a"]).toEqual(["long"]);
    expect(cache.has("short")).toBe(false);
    expect(cache.has("long")).toBe(true);
  });

  it("keeps direct set entries pinned for the session", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);

    cache.set("manual", { ok: true }, "manual-group");
    vi.setSystemTime(10_000_000);
    cache.trimExpired();

    expect(cache.has("manual")).toBe(true);
    expect(cache.stats().keysByGroup["manual-group"]).toEqual(["manual"]);
  });

  it("sweeps expired entries opportunistically before a write", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    for (let index = 0; index < 128; index += 1) {
      await cache.get(`expired-${index}`, () => Promise.resolve(index), 10);
    }
    vi.setSystemTime(1_020);
    cache.set("fresh", true);
    expect(cache.stats().entryCount).toBe(1);
    expect(cache.has("expired-0")).toBe(false);
  });

  it("bounds unobserved entries while preserving pinned and subscribed entries", async () => {
    for (let index = 0; index < 256; index += 1) {
      await cache.get(`entry-${index}`, () => Promise.resolve(index), 60_000);
    }
    const unsubscribe = cache.subscribe("entry-0", () => {});
    cache.set("pinned", "session");
    await cache.get("overflow", () => Promise.resolve("overflow"), 60_000);

    expect(cache.has("entry-0")).toBe(true);
    expect(cache.has("pinned")).toBe(true);
    expect(cache.has("entry-1")).toBe(false);
    expect(cache.has("overflow")).toBe(true);
    unsubscribe();
  });

  it("promotes a cache hit before evicting the least recently used entry", async () => {
    for (let index = 0; index < 256; index += 1) {
      await cache.get(`lru-${index}`, () => Promise.resolve(index), 60_000);
    }
    await cache.get("lru-0", () => Promise.resolve(-1), 60_000);
    await cache.get("lru-overflow", () => Promise.resolve(-1), 60_000);
    expect(cache.has("lru-0")).toBe(true);
    expect(cache.has("lru-1")).toBe(false);

    const unsubscribe = cache.subscribe("temporary", () => {});
    unsubscribe();
    expect(cache.stats().entryCount).toBe(256);
  });

  it("does not notify subscribers on passive trimExpired or write-time expiry sweeps", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);

    await cache.get("library", () => Promise.resolve(["a"]), 100, "g:library");
    const onLibrary = vi.fn();
    const unsub = cache.subscribe("library", onLibrary);

    vi.setSystemTime(1_200);
    cache.trimExpired();
    expect(cache.has("library")).toBe(false);
    expect(onLibrary).not.toHaveBeenCalled();

    // Explicit clear still notifies subscribers.
    cache.set("library", ["b"], "g:library");
    expect(onLibrary).toHaveBeenCalledTimes(1);
    cache.clear("library");
    expect(onLibrary).toHaveBeenCalledTimes(2);
    unsub();
  });

  it("tells whether a value is in memory or still loading", async () => {
    let finish = (_value: string) => {};
    const loading = cache.get("settled", () => new Promise<string>((resolve) => { finish = resolve; }), 1_000);
    expect(cache.settled("settled")).toBe(false);

    finish("ready");
    await loading;
    expect(cache.settled("settled")).toBe(true);
    expect(cache.settled("never-read")).toBe(false);

    vi.setSystemTime(Date.now() + 2_000);
    expect(cache.settled("settled")).toBe(false);
  });

  it("evicts a rejected AbortError promise silently without poisoning subsequent reads", async () => {
    const onKey = vi.fn();
    const unsub = cache.subscribe("aborted", onKey);

    await expect(
      cache.get("aborted", () => Promise.reject(new DOMException("Aborted", "AbortError")), 60_000),
    ).rejects.toThrow("Aborted");

    expect(cache.has("aborted")).toBe(false);
    expect(onKey).not.toHaveBeenCalled();

    await expect(cache.get("aborted", () => Promise.resolve("recovered"), 60_000)).resolves.toBe("recovered");
    unsub();
  });
});
