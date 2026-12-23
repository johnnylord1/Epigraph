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
  it("runs at once when the other computer announces a change, and twice more for a late one", async () => {
    await vi.advanceTimersByTimeAsync(4_000);
    bridge.listener?.();
    await vi.advanceTimersByTimeAsync(100);
    expect(runs()).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(runs()).toBe(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(runs()).toBe(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs()).toBe(3);
  });

  it("sends an edit made here at once, with nothing left to look for after it", async () => {
    await vi.advanceTimersByTimeAsync(4_000);
    window.dispatchEvent(new Event(COMIC_LOCAL_EDIT_EVENT));
    await vi.advanceTimersByTimeAsync(100);
    expect(runs()).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs()).toBe(1);
  });

  it("rests between runs but is not put off by changes that keep coming", async () => {
    for (let tenth = 0; tenth < 100; tenth += 1) {
      bridge.listener?.();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(runs()).toBeGreaterThanOrEqual(20);
    expect(runs()).toBeLessThanOrEqual(34);
  });

  it("takes a few changes in a row at once, then uses a fifth of the time at most", async () => {
    bridge.invoke.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(false), 500)));
    const announce = async (seconds: number) => {
      for (let tenth = 0; tenth < seconds * 10; tenth += 1) {
        bridge.listener?.();
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    await announce(4);
    expect(runs()).toBeGreaterThanOrEqual(4);
    await announce(26);
    const settled = runs();
    await announce(50);
    expect(runs() - settled).toBeGreaterThanOrEqual(18);
    expect(runs() - settled).toBeLessThanOrEqual(21);
  });

  it("rests after a long run before it answers the next change", async () => {
    bridge.invoke.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(false), 5_000)));
    bridge.listener?.();
    // It took 5 s, so 20 s of rest are owed and 10 s of them are taken.
    await vi.advanceTimersByTimeAsync(6_000);
    expect(runs()).toBe(1);
    bridge.listener?.();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(runs()).toBe(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(runs()).toBe(2);
  });
});
