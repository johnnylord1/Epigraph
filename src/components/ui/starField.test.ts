import { describe, expect, it } from "vitest";
import { sparkAt, starField, twinkleAt } from "./starField";

describe("starField", () => {
  it("places the same stars for the same seed, all inside the sky", () => {
    const field = starField(70, 21);
    expect(starField(70, 21)).toEqual(field);
    expect(field.dots).toHaveLength(70);
    expect(field.sparkles).toHaveLength(2);
    for (const { x, y } of [...field.dots, ...field.sparkles]) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
    }
  });

  it("twinkles from full to a quarter and back, then runs the other way without a jump", () => {
    const star = { duration: 10, delay: 2 };
    expect(twinkleAt(1, star)).toEqual({ opacity: 1, scale: 1 });
    expect(twinkleAt(8, star).opacity).toBeCloseTo(0.25);
    expect(twinkleAt(11.999, star).scale).toBeCloseTo(1.25);
    expect(twinkleAt(12.001, star).scale).toBeCloseTo(1.25);
    expect(twinkleAt(22, star)).toEqual({ opacity: 1, scale: 1 });
  });

  it("opens a sparkle halfway through its round", () => {
    const spark = { duration: 4, delay: 0 };
    expect(sparkAt(0, spark)).toEqual({ opacity: 0.2, scale: 0.55, turn: 0 });
    expect(sparkAt(2, spark).opacity).toBeCloseTo(0.9);
    expect(sparkAt(4, spark).scale).toBeCloseTo(0.55);
  });
});
