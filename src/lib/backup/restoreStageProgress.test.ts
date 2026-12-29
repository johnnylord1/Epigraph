import { describe, expect, it } from "vitest";
import { restoredWorkCount, restoreStageProgress } from "./restoreStageProgress";

describe("restore progress", () => {
  it("moves while extensions install, then keeps going with the works", () => {
    const steps = [
      restoreStageProgress({ done: 0, total: 4, current: "One" }, 0),
      restoreStageProgress({ done: 1, total: 4, current: "Two" }, 0),
      restoreStageProgress({ done: 4, total: 4, current: null }, 0),
      restoreStageProgress({ done: 4, total: 4, current: null }, 0.5),
      restoreStageProgress({ done: 4, total: 4, current: null }, 1),
    ];
    expect(steps[0]).toBe(0);
    expect(steps.every((value, index) => index === 0 || value > steps[index - 1])).toBe(true);
    expect(steps.at(-1)).toBe(1);
  });

  it("is all restore when there is nothing to install", () => {
    expect(restoreStageProgress(null, 0.5)).toBe(0.5);
    expect(restoreStageProgress({ done: 0, total: 0, current: null }, 0.5)).toBe(0.5);
  });

  it("ends full even when an install never reported its end", () => {
    expect(restoreStageProgress({ done: 2, total: 4, current: null }, 1)).toBe(1);
  });

  it("counts works up to the last one, before the closing steps", () => {
    expect(restoredWorkCount(0.475, 294)).toBe(147);
    expect(restoredWorkCount(0.95, 294)).toBe(294);
    expect(restoredWorkCount(1, 294)).toBe(294);
  });
});
