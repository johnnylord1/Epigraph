import { describe, expect, it } from "vitest";
import type { Toast } from "../../store/state.svelte";
import { ANILIST_LOOKUP_TOAST_ID, createDownloadBatch, navProgress, NOVEL_LOOKUP_TOAST_ID } from "./navActivity.svelte";

const IDS = [ANILIST_LOOKUP_TOAST_ID, NOVEL_LOOKUP_TOAST_ID];
const task = (id: string, percent: number | undefined, active = true) =>
  ({ id, kind: "info", title: id, progress: { percent, active } }) as Toast;

describe("navProgress", () => {
  it("is null when nothing runs, and ignores finished and unrelated toasts", () => {
    expect(navProgress([], IDS)).toBeNull();
    expect(navProgress([task(ANILIST_LOOKUP_TOAST_ID, 100, false), task("other", 40)], IDS)).toBeNull();
  });

  it("averages the running tasks", () => {
    expect(navProgress([task(ANILIST_LOOKUP_TOAST_ID, 40), task(NOVEL_LOOKUP_TOAST_ID, 91)], IDS)).toEqual({ percent: 66 });
  });

  it("says a task runs even without a percentage", () => {
    expect(navProgress([task(ANILIST_LOOKUP_TOAST_ID, undefined)], IDS)).toEqual({ percent: null });
    expect(navProgress([task(ANILIST_LOOKUP_TOAST_ID, 0)], IDS)).toEqual({ percent: null });
  });
});

describe("createDownloadBatch", () => {
  const item = (chapterId: number, progress = 0) => ({ chapterId, mangaId: 1, progress });

  it("counts what left the queue, grows with it, and starts over once it empties", () => {
    const follow = createDownloadBatch();
    expect(follow([item(1), item(2)])).toMatchObject({ done: 0, total: 2 });
    expect(follow([item(2, 0.5), item(3)])).toEqual({ done: 1, total: 3, percent: 50 });
    expect(follow([])).toEqual({ done: 0, total: 0, percent: 0 });
    expect(follow([item(9)])).toMatchObject({ done: 0, total: 1 });
  });
});
