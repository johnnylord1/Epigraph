import { describe, expect, it } from "vitest";
import { normalizeClickInvert, normalizeClickLayout, resolveClickZone } from "./clickZones";

describe("resolveClickZone", () => {
  it("sides turns by the visual side and leaves the middle for the bars", () => {
    expect(resolveClickZone("sides", "off", 0.1, 0.5)).toBe("left");
    expect(resolveClickZone("sides", "off", 0.9, 0.5)).toBe("right");
    expect(resolveClickZone("sides", "off", 0.5, 0.9)).toBeNull();
  });

  it("edges goes forward on both sides and back at the bottom middle", () => {
    expect(resolveClickZone("edges", "off", 0.1, 0.1)).toBe("next");
    expect(resolveClickZone("edges", "off", 0.9, 0.9)).toBe("next");
    expect(resolveClickZone("edges", "off", 0.5, 0.9)).toBe("prev");
    expect(resolveClickZone("edges", "off", 0.5, 0.5)).toBeNull();
    expect(resolveClickZone("edges", "off", 0.5, 0.1)).toBeNull();
  });

  it("L shape goes back on the top and left, forward on the bottom and right", () => {
    expect(resolveClickZone("lshape", "off", 0.9, 0.1)).toBe("prev");
    expect(resolveClickZone("lshape", "off", 0.1, 0.5)).toBe("prev");
    expect(resolveClickZone("lshape", "off", 0.9, 0.5)).toBe("next");
    expect(resolveClickZone("lshape", "off", 0.1, 0.9)).toBe("next");
    expect(resolveClickZone("lshape", "off", 0.5, 0.5)).toBeNull();
  });

  it("off never turns", () => {
    expect(resolveClickZone("off", "off", 0.05, 0.5)).toBeNull();
  });

  it("inverting mirrors the zones", () => {
    expect(resolveClickZone("sides", "horizontal", 0.1, 0.5)).toBe("right");
    expect(resolveClickZone("lshape", "vertical", 0.5, 0.1)).toBe("next");
    expect(resolveClickZone("lshape", "both", 0.1, 0.1)).toBe("next");
    expect(resolveClickZone("edges", "vertical", 0.5, 0.1)).toBe("prev");
  });

  it("ignores unreadable positions and values", () => {
    expect(resolveClickZone("sides", "off", Number.NaN, 0.5)).toBeNull();
    expect(normalizeClickLayout("weird", "sides")).toBe("sides");
    expect(normalizeClickLayout("lshape", "sides")).toBe("lshape");
    expect(normalizeClickInvert(undefined)).toBe("off");
  });
});
