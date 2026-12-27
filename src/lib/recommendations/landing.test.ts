import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLanding } from "./landing";

describe("answers landing together", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("lands the first answer at once and the ones right behind it together", async () => {
    const land = createLanding(100);
    const landed: string[] = [];
    const answer = (name: string) => land().then(() => landed.push(name));

    await answer("first");
    expect(landed).toEqual(["first"]);

    void answer("second");
    await vi.advanceTimersByTimeAsync(60);
    void answer("third");
    expect(landed).toEqual(["first"]);
    await vi.advanceTimersByTimeAsync(40);
    expect(landed).toEqual(["first", "second", "third"]);
  });

  it("does not hold an answer that comes after a quiet moment", async () => {
    const land = createLanding(100);
    await land();
    await vi.advanceTimersByTimeAsync(100);
    let landed = false;
    void land().then(() => (landed = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(landed).toBe(true);
  });
});
