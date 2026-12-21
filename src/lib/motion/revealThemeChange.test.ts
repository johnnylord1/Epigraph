// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revealThemeChange, setAnimationPreference } from "./motion";

type Update = () => void | Promise<void>;

const transitions: { skipTransition: () => void }[] = [];

/** A view transition whose update runs on the next microtask, as the browser runs it after its snapshot. */
function fakeViewTransitions() {
  const started: { update: Update; skipTransition: ReturnType<typeof vi.fn> }[] = [];
  (document as unknown as { startViewTransition?: unknown }).startViewTransition = (update: Update) => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const skipTransition = vi.fn(() => finish());
    started.push({ update, skipTransition });
    transitions.push({ skipTransition });
    const ready = Promise.resolve().then(() => update());
    void ready.then(() => new Promise((resolve) => setTimeout(resolve, 900))).then(finish);
    return { ready, finished, skipTransition };
  };
  return started;
}

describe("revealThemeChange", () => {
  let theme = "nocturne";
  const choose = (next: string) => revealThemeChange(() => { theme = next; }, { x: 10, y: 10 });

  beforeEach(() => {
    theme = "nocturne";
    Element.prototype.animate = vi.fn() as unknown as Element["animate"];
    setAnimationPreference(true);
  });

  afterEach(async () => {
    // Reveal state lives in the module: end every transition so the next test starts with none running.
    for (const transition of transitions.splice(0)) transition.skipTransition();
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.restoreAllMocks();
    setAnimationPreference(null);
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
  });

  it("reveals a single choice through a view transition", async () => {
    const started = fakeViewTransitions();
    choose("light");
    expect(started).toHaveLength(1);
    await Promise.resolve();
    expect(theme).toBe("light");
  });

  it("ends the running reveal and reveals the latest choice from its own click", async () => {
    const started = fakeViewTransitions();
    choose("light");
    choose("amoled");
    choose("warm");
    // One transition at a time: the burst waits for the first to end, then only the last choice plays.
    expect(started).toHaveLength(1);
    expect(started[0].skipTransition).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(started).toHaveLength(2));
    await vi.waitFor(() => expect(theme).toBe("warm"));
    expect(started[1].skipTransition).not.toHaveBeenCalled();
  });

  it("keeps a skipped reveal from bringing back its older theme when the next swaps at once", async () => {
    const started = fakeViewTransitions();
    choose("light");
    setAnimationPreference(false);
    revealThemeChange(() => { theme = "warm"; }, { x: 10, y: 10 });
    expect(started).toHaveLength(1);
    expect(theme).toBe("warm");
    await Promise.resolve();
    await Promise.resolve();
    expect(theme).toBe("warm");
  });

  it("reveals the next choice after the previous reveal ends on its own", async () => {
    const started = fakeViewTransitions();
    choose("light");
    await vi.waitFor(() => expect(theme).toBe("light"));
    await new Promise((resolve) => setTimeout(resolve, 950));
    choose("amoled");
    expect(started).toHaveLength(2);
    expect(started[0].skipTransition).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(theme).toBe("amoled");
  });
});
