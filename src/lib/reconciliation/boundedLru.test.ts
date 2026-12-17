import { describe, expect, it } from "vitest";
import { BoundedLruMap } from "./boundedLru";

describe("BoundedLruMap", () => {
  it("promotes read entries and evicts the oldest entry at capacity", () => {
    const cache = new BoundedLruMap<string, number>(2);
    cache.set("first", 1);
    cache.set("second", 2);
    expect(cache.get("first")).toBe(1);
    cache.set("third", 3);

    expect(cache.has("first")).toBe(true);
    expect(cache.has("second")).toBe(false);
    expect(cache.get("third")).toBe(3);
  });
});
