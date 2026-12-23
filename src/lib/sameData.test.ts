import { describe, expect, it } from "vitest";
import { sameData } from "./sameData";

describe("sameData", () => {
  it("matches separate copies of the same data", () => {
    const work = { id: 1, title: "A", genre: ["x", "y"], source: { id: "s", lang: undefined } };
    expect(sameData([work], [structuredClone(work)])).toBe(true);
  });

  it("sees a change at any depth", () => {
    expect(sameData([{ id: 1, source: { id: "s" } }], [{ id: 1, source: { id: "t" } }])).toBe(false);
    expect(sameData([1, 2], [2, 1])).toBe(false);
    expect(sameData([1], [1, 2])).toBe(false);
    expect(sameData({ a: 1 }, null)).toBe(false);
  });
});
