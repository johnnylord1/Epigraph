// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAnimationPreference } from "./motion";
import { pressFeedback } from "./press";

type FakeAnimation = {
  target: Element;
  options: KeyframeAnimationOptions;
  keyframes: Keyframe[];
  playState: string;
  onfinish?: () => void;
  cancel: ReturnType<typeof vi.fn>;
};

describe("pressFeedback", () => {
  let stop: () => void;
  let animations: FakeAnimation[];

  const pointer = (type: string, target: Element, init: MouseEventInit = {}) =>
    target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, ...init }), { isPrimary: true, pointerId: 1 }));
  const mount = (html: string) => {
    document.body.innerHTML = html;
    return document.body.firstElementChild as HTMLElement;
  };

  beforeEach(() => {
    animations = [];
    Element.prototype.animate = function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      const animation: FakeAnimation = { target: this, options, keyframes, playState: "running", cancel: vi.fn() };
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
    expect(animations[0].keyframes[1]).toEqual({ opacity: 0.82 });
  });

  it("finishes the press of a quick click before it settles", () => {
    const button = mount("<button></button>");
    pointer("pointerdown", button);
    pointer("pointerup", button);
    expect(animations).toHaveLength(1);
    animations[0].onfinish!();
    expect(animations).toHaveLength(2);
    expect(animations[1].keyframes[0]).toEqual(animations[0].keyframes[1]);
    expect(animations.map((a) => a.options.duration)).toEqual([54, 155]);
    expect(animations[0].cancel).toHaveBeenCalled();
  });

  it("lets go when the pointer leaves the control", () => {
    const button = mount("<button></button>");
    pointer("pointerdown", button);
    animations[0].playState = "finished";
    pointer("pointermove", button);
    expect(animations).toHaveLength(1);
    pointer("pointermove", document.body);
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(animations).toHaveLength(1);
  });

  it("leaves alone what cannot be pressed", () => {
    pointer("pointerdown", mount("<p></p>"));
    pointer("pointerdown", mount("<button disabled></button>"));
    pointer("pointerdown", mount('<button aria-disabled="true"></button>'));
    pointer("pointerdown", mount('<button data-press="off"></button>'));
    pointer("pointerdown", mount('<input type="range">'));
    pointer("pointerdown", mount('<div role="button" data-reader-surface></div>'));
    pointer("pointerdown", mount("<button></button>"), { button: 2 });
    expect(animations).toHaveLength(0);
  });

  it("only dims under reduced motion", () => {
    setAnimationPreference(false);
    pointer("pointerdown", mount('<button class="fr-btn--primary"><svg></svg></button>'));
    expect(animations[0].keyframes[1]).toEqual({ opacity: expect.any(Number) });
    expect(animations[0].options.duration).toBe(0);
    expect(animations).toHaveLength(1);
  });

  it.each([
    ["<svg></svg>", "0.92"],
    ['<span class="ep-side__ic"></span>', "0.92"],
    ['<span class="entry-scene"></span>', "0.983"],
    ['<span class="theme-slab"></span>', "0.983"],
    ['<span class="settings-theme-art"></span>', "0.983"],
  ])("moves only the artwork in %s", (art, scale) => {
    const button = mount(`<button>${art}<span>Label</span></button>`);
    pointer("pointerdown", button);
    expect(animations).toHaveLength(2);
    expect(animations[0].keyframes[1]).not.toHaveProperty("scale");
    expect(animations[1].target).toBe(button.firstElementChild);
    expect(animations[1].keyframes[1].scale).toBe(scale);
  });

  it("applies the window control's theme transform to its glyph only", () => {
    const button = mount('<button class="window-controls-inline__btn"><svg></svg></button>');
    pointer("pointerdown", button);
    expect(animations[0].keyframes[1]).toEqual({ opacity: 0.82 });
    expect(animations[1].target).toBe(button.firstElementChild);
    expect(animations[1].keyframes[1]).toEqual({ transform: "var(--component-window-inline-button-active-transform)" });
  });

  it("compresses a switch knob without moving the track", () => {
    pointer("pointerdown", mount('<button role="switch" class="settings-toggle"></button>'));
    expect(animations[1].options.pseudoElement).toBe("::after");
    expect(animations[1].keyframes[1]).toEqual({ scale: "0.84 1" });
    const button = mount('<button role="switch"><span><i class="fr-switch-knob"></i></span></button>');
    pointer("pointerdown", button);
    expect(animations[3].target).toBe(button.querySelector("i"));
  });

  it("cancels both an unfinished tap and a return before another press", () => {
    const button = mount("<button></button>");
    pointer("pointerdown", button);
    pointer("pointerup", button);
    const stale = animations[0].onfinish!;
    pointer("pointerdown", button);
    stale();
    expect(animations).toHaveLength(2);
    expect(animations[0].cancel).toHaveBeenCalled();
    animations[1].playState = "finished";
    pointer("pointerup", button);
    pointer("pointerdown", button);
    expect(animations[2].cancel).toHaveBeenCalled();
    expect(animations[3].keyframes[1]).toEqual({ opacity: 0.82 });
  });

  it.each(["Enter", " "])("answers %s without firing clicks or reacting to repeat", (key) => {
    const button = mount("<button></button>");
    const click = vi.fn();
    button.addEventListener("click", click);
    for (const repeat of [false, true]) button.dispatchEvent(new KeyboardEvent("keydown", { key, repeat }));
    expect(animations).toHaveLength(1);
    button.dispatchEvent(new KeyboardEvent("keyup", { key }));
    expect(animations[0].onfinish).toBeTypeOf("function");
    expect(click).not.toHaveBeenCalled();
  });

  it("keeps the new press through a focus change and cleans up on cancellation and disposal", () => {
    const button = mount("<button></button><button></button>");
    button.focus();
    pointer("pointerdown", button.nextElementSibling!);
    button.blur();
    expect(animations[0].cancel).not.toHaveBeenCalled();
    pointer("pointercancel", button.nextElementSibling!);
    expect(animations[0].cancel).toHaveBeenCalled();
    pointer("pointerdown", button);
    stop();
    expect(animations[1].cancel).toHaveBeenCalled();
    pointer("pointerdown", button);
    expect(animations).toHaveLength(2);
  });
});
