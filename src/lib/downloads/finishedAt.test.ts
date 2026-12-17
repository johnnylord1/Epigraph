import { describe, expect, it } from "vitest";

import type { DownloadQueueItem } from "../types";
import { DOWNLOAD_FINISHED_AT_KEY, trackFinishedAt } from "./finishedAt";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, String(value)); },
  };
}

const item = (id: number, state: DownloadQueueItem["state"]) =>
  ({ chapter: { id }, state, progress: state === "FINISHED" ? 1 : 0 }) as unknown as DownloadQueueItem;

describe("trackFinishedAt", () => {
  it("stamps newly finished chapters once and keeps the first time", () => {
    const storage = memoryStorage();
    const first = trackFinishedAt([item(1, "FINISHED"), item(2, "DOWNLOADING")], 1_000, storage);
    expect([...first]).toEqual([[1, 1_000]]);

    const second = trackFinishedAt([item(1, "FINISHED"), item(2, "FINISHED")], 5_000, storage);
    expect(second.get(1)).toBe(1_000);
    expect(second.get(2)).toBe(5_000);
  });

  it("forgets chapters that left the queue", () => {
    const storage = memoryStorage({ [DOWNLOAD_FINISHED_AT_KEY]: JSON.stringify({ 1: 100, 2: 200 }) });
    trackFinishedAt([item(2, "FINISHED")], 9_000, storage);
    expect(JSON.parse(storage.getItem(DOWNLOAD_FINISHED_AT_KEY) ?? "{}")).toEqual({ 2: 200 });
  });

  it("ignores a broken saved value", () => {
    const storage = memoryStorage({ [DOWNLOAD_FINISHED_AT_KEY]: "not json" });
    expect(trackFinishedAt([item(3, "FINISHED")], 42, storage).get(3)).toBe(42);
  });
});
