import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCoverRequestQueue } from "./coverRequestQueue";

describe("cover request queue", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function setup() {
    const queue = createCoverRequestQueue();
    const started: string[] = [];
    const answers = new Map<string, (value: string) => void>();
    const ask = (key: string, visible: boolean) => queue.ask(key, visible, () => {
      started.push(key);
      return new Promise<string>((resolve) => { answers.set(key, resolve); });
    });
    const answer = async (key: string) => {
      answers.get(key)!("ok");
      await vi.advanceTimersByTimeAsync(0);
    };
    return { queue, ask, answer, started };
  }

  it("asks for every cover on screen at once and for the others only after them", async () => {
    const { ask, answer, started } = setup();
    void ask("a", true);
    void ask("b", true);
    void ask("below", false);
    expect(started).toEqual(["a", "b"]);
    await answer("a");
    expect(started).toEqual(["a", "b"]);
    await answer("b");
    expect(started).toEqual(["a", "b", "below"]);
  });

  it("stops waiting for a cover on screen whose site does not answer", async () => {
    const { ask, started } = setup();
    void ask("dead", true);
    void ask("below", false);
    await vi.advanceTimersByTimeAsync(1999);
    expect(started).toEqual(["dead"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(started).toEqual(["dead", "below"]);
  });

  it("keeps a few of the others running and moves one that comes on screen ahead", async () => {
    const { queue, ask, answer, started } = setup();
    for (let index = 0; index < 20; index += 1) void ask(`c${index}`, false);
    expect(started).toHaveLength(16);
    queue.promote("c19");
    expect(started.at(-1)).toBe("c19");
    await answer("c19");
    expect(started).toHaveLength(17);
    await answer("c0");
    expect(started.at(-1)).toBe("c16");
  });

  it("shares one request between everyone who asks for the same cover", async () => {
    const { ask, answer, started } = setup();
    const first = ask("a", false);
    const second = ask("a", true);
    expect(started).toEqual(["a"]);
    await answer("a");
    await expect(Promise.all([first, second])).resolves.toEqual(["ok", "ok"]);
  });
});
