// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAnimationPreference } from "./motion";
import { pressDepth, pressFeedback } from "./press";

type FakeAnimation = { keyframes: Keyframe[]; playState: string; onfinish?: () => void; cancel: ReturnType<typeof vi.fn> };

describe("pressFeedback", () => {
  let stop: () => void;
  let animations: FakeAnimation[];

  const pointer = (type: string, target: Element, init: MouseEventInit = {}) =>
    target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, ...init }), { isPrimary: true }));
  const mount = (html: string) => {
    document.body.innerHTML = html;
    return document.body.firstElementChild as HTMLElement;
  };

  beforeEach(() => {
    animations = [];
    Element.prototype.animate = function (keyframes: Keyframe[]) {
      const animation: FakeAnimation = { keyframes, playState: "running", cancel: vi.fn() };
      animations.push(animation);
      return animation;
    } as unknown as Element["animate"];
    setAnimationPreference(true);
    stop = pressFeedback();
  });

  afterEach(() => {
    stop();
    setAnimationPreference(null);
    document.body.innerHTML = "";
    delete (Element.prototype as Partial<Element>).animate;
  });

  it.each([
    "<button><i></i></button>", '<a href="#x"><i></i></a>', '<div role="tab"><i></i></div>',
    '<div role="switch"><i></i></div>', '<label><input type="checkbox"><i></i></label>',
  ])("answers a press on %s", (html) => {
    pointer("pointerdown", mount(html).querySelector("i")!);
    expect(animations).toHaveLength(1);
    expect(animations[0].keyframes[1]).toMatchObject({ scale: "0.9" });
  });

  it("finishes the press of a quick click before it settles", () => {
    const button = mount("<button></button>");
    pointer("pointerdown", button);
    pointer("pointerup", button);
    expect(animations).toHaveLength(1);
    animations[0].onfinish!();
    expect(animations).toHaveLength(2);
    expect(animations[1].keyframes[0]).toEqual(animations[0].keyframes[1]);
    expect(animations[0].cancel).toHaveBeenCalled();
  });

  it("lets go when the pointer leaves the control", () => {
    const button = mount("<button></button>");
    pointer("pointerdown", button);
    animations[0].playState = "finished";
    pointer("pointermove", button);
    expect(animations).toHaveLength(1);
    pointer("pointermove", document.body);
    expect(animations).toHaveLength(2);
  });

  it("leaves alone what cannot be pressed", () => {
    pointer("pointerdown", mount("<p></p>"));
    pointer("pointerdown", mount("<button disabled></button>"));
    pointer("pointerdown", mount('<button aria-disabled="true"></button>'));
    pointer("pointerdown", mount('<button data-press="off"></button>'));
    pointer("pointerdown", mount('<input type="range">'));
    pointer("pointerdown", mount("<button></button>"), { button: 2 });
    expect(animations).toHaveLength(0);
  });

  it("only dims under reduced motion", () => {
    setAnimationPreference(false);
    pointer("pointerdown", mount("<button></button>"));
    expect(animations[0].keyframes[1]).toEqual({ opacity: expect.any(Number) });
  });

  it("gives icons more travel and wide rows no more than 6px", () => {
    expect(pressDepth(30, 30)).toBe(0.9);
    expect(pressDepth(95, 34)).toBeCloseTo(0.96);
    expect(pressDepth(480, 42) * 480).toBeCloseTo(474);
  });
});
