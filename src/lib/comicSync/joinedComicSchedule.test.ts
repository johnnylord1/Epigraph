import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({ invoke: vi.fn(), listener: null as null | (() => void) }));

vi.mock("../bridge", () => ({
  isTauri: () => true,
  invoke: bridge.invoke,
  listen: vi.fn(async (_name: string, handler: () => void) => { bridge.listener = handler; return () => {}; }),
}));
vi.mock("../client", () => ({ gql: vi.fn(), gqlUpload: vi.fn() }));
vi.mock("../../store/state.svelte", () => ({
  store: { runtimeResolvedLocalProfileId: "main", runtimeServerUrl: "http://localhost" },
  bumpContentSetupVersion: vi.fn(),
}));

import { COMIC_LOCAL_EDIT_EVENT, startJoinedComicSync } from "./desktopComicBridge";

/** Each run asks once whether another computer hosts the comics. */
const runs = () => bridge.invoke.mock.calls.filter(([name]) => name === "syncd_comic_bridge_available").length;
let stop = () => {};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  bridge.invoke.mockReset().mockResolvedValue(false);
  stop = await startJoinedComicSync({ readWorks: vi.fn(), readLibrary: vi.fn() });
  await vi.advanceTimersByTimeAsync(0);
  bridge.invoke.mockClear();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("joined comic sync schedule", () => {
  it("runs a second after the other computer announces a change, and once more for a late one", async () => {
    await vi.advanceTimersByTimeAsync(4_000);
    bridge.listener?.();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(runs()).toBe(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(runs()).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs()).toBe(2);
  });

  it("sends an edit made here a second later, with nothing left to look for after it", async () => {
    await vi.advanceTimersByTimeAsync(4_000);
    window.dispatchEvent(new Event(COMIC_LOCAL_EDIT_EVENT));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(runs()).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs()).toBe(1);
  });

  it("is not put off by changes that keep coming", async () => {
    for (let second = 0; second < 12; second += 1) {
      bridge.listener?.();
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(runs()).toBe(3);
  });

  it("rests after a long run before it answers the next change", async () => {
    bridge.invoke.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(false), 5_000)));
    bridge.listener?.();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(runs()).toBe(1);
    bridge.listener?.();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(runs()).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(runs()).toBe(2);
  });
});
