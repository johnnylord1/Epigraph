import { describe, expect, it, vi } from "vitest";
import { rememberFor, rememberForText, rememberWith } from "./memory";

describe("recommendation memory", () => {
  it("asks once per object, and again for another object with the same content", () => {
    const compute = vi.fn((work: { title: string }) => work.title.length);
    const length = rememberFor(compute);
    const work = { title: "Salt" };

    expect([length(work), length(work), length({ title: "Salt" })]).toEqual([4, 4, 4]);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("remembers an empty answer too", () => {
    const compute = vi.fn((_work: object) => null);
    const answer = rememberFor(compute);
    const work = {};
    answer(work);
    expect(answer(work)).toBeNull();
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("asks again when what the answer depends on is another value", () => {
    const compute = vi.fn((work: { title: string }, suffix: string | undefined) => work.title + (suffix ?? ""));
    const name = rememberWith(compute);
    const work = { title: "Salt" };

    expect([name(work, undefined), name(work, undefined), name(work, "!"), name(work, "!"), name(work, undefined)])
      .toEqual(["Salt", "Salt", "Salt!", "Salt!", "Salt"]);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it("keeps the text answers bounded", () => {
    const compute = vi.fn((text: string) => text.toUpperCase());
    const upper = rememberForText(compute, 2);

    expect([upper("a"), upper("b"), upper("a")]).toEqual(["A", "B", "A"]);
    expect(compute).toHaveBeenCalledTimes(2);
    upper("c");
    expect(upper("a")).toBe("A");
    expect(compute).toHaveBeenCalledTimes(4);
  });
});
