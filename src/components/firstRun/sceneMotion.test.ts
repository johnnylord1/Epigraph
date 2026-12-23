import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/motion/firstRunMotion", () => ({ prefersReducedMotion: () => false }));

import { enterScene, joinScene } from "./sceneMotion";

let now = 0;
const animate = vi.fn();

function rows(count: number) {
  const list = document.createElement("div");
  for (let index = 0; index < count; index += 1) list.append(Object.assign(document.createElement("div"), { animate }));
  list.childNodes.forEach((row) => (row as HTMLElement).setAttribute("data-enter", ""));
  return list;
}

const delays = () => animate.mock.calls.map(([, options]) => options.delay);

describe("joinScene", () => {
  beforeEach(() => {
    animate.mockClear();
    now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    enterScene(document.createElement("div"));
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("keeps a list that loads during the entrance hidden until its turn", () => {
    now += 100;
    joinScene(rows(3), { order: 1 });
    expect(delays()).toEqual([420, 490, 560]);
  });

  it("lets a list that loads after the entrance simply appear", () => {
    now += 2_000;
    joinScene(rows(3));
    expect(animate).not.toHaveBeenCalled();
  });
});
