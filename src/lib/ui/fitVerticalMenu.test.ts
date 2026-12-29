// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { fitVerticalMenu } from "./fitVerticalMenu";

/** A trigger at `top` in a 768px window, with a menu `height` tall. */
function open(top: number, height: number, css = "") {
  const anchor = document.createElement("div");
  const menu = document.createElement("div");
  menu.style.cssText = css;
  anchor.append(menu);
  document.body.append(anchor);
  anchor.getBoundingClientRect = () => new DOMRect(0, top, 100, 30);
  Object.defineProperty(menu, "scrollHeight", { value: height });
  fitVerticalMenu(menu);
  return menu.style;
}

describe("fitVerticalMenu", () => {
  afterEach(() => { document.body.replaceChildren(); });

  it("opens downwards while the menu fits", () => {
    const style = open(100, 200);
    expect([style.top, style.bottom, style.overflowY]).toEqual(["", "", ""]);
  });

  it("opens upwards near the bottom of the window", () => {
    const style = open(700, 200);
    expect([style.top, style.bottom]).toEqual(["auto", "calc(100% + 8px)"]);
  });

  it("keeps the menu's own limit and scrolls inside it", () => {
    const style = open(100, 1700, "max-height: 320px");
    expect([style.top, style.maxHeight, style.overflowY]).toEqual(["", "320px", "auto"]);
  });
});
