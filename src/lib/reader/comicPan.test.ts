import { describe, expect, it } from "vitest";
import { resolveComicPan } from "./comicPan";

const view = (left: number, top: number, maxLeft = 0, maxTop = 0) => ({ left, top, maxLeft, maxTop, width: 100, height: 200 });

describe("resolveComicPan", () => {
  it("turns at once when the page fits", () => {
    expect(resolveComicPan(view(0, 0), true, false)).toBeNull();
  });

  it("scrolls down a tall page before turning", () => {
    expect(resolveComicPan(view(0, 0, 0, 400), true, false)).toEqual({ left: 0, top: 170 });
    expect(resolveComicPan(view(0, 400, 0, 400), true, false)).toBeNull();
    expect(resolveComicPan(view(0, 400, 0, 400), false, false)).toEqual({ left: 0, top: 230 });
    expect(resolveComicPan(view(0, 0, 0, 400), false, false)).toBeNull();
  });

  it("reads a wide page across, then down from the row start", () => {
    expect(resolveComicPan(view(0, 0, 150, 300), true, false)).toEqual({ left: 85, top: 0 });
    expect(resolveComicPan(view(150, 0, 150, 300), true, false)).toEqual({ left: 0, top: 170 });
    expect(resolveComicPan(view(150, 300, 150, 300), true, false)).toBeNull();
  });

  it("reads right-to-left rows from the right", () => {
    expect(resolveComicPan(view(150, 0, 150, 300), true, true)).toEqual({ left: 65, top: 0 });
    expect(resolveComicPan(view(0, 0, 150, 300), true, true)).toEqual({ left: 150, top: 170 });
    expect(resolveComicPan(view(150, 0, 150, 300), false, true)).toBeNull();
  });
});
