import { describe, expect, it } from "vitest";

import type { DownloadQueueItem } from "../types";
import { downloadFinishedAtKey, trackFinishedAt } from "./finishedAt";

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

const main = { profileId: "main", serverUrl: "http://127.0.0.1:4567" };
const other = { profileId: "test", serverUrl: "http://127.0.0.1:4667" };

const item = (id: number, state: DownloadQueueItem["state"]) =>
  ({ chapter: { id }, state, progress: state === "FINISHED" ? 1 : 0 }) as unknown as DownloadQueueItem;

describe("trackFinishedAt", () => {
  it("stamps newly finished chapters once and keeps the first time", () => {
    const storage = memoryStorage();
    const first = trackFinishedAt([item(1, "FINISHED"), item(2, "DOWNLOADING")], main, 1_000, storage);
    expect([...first]).toEqual([[1, 1_000]]);

    const second = trackFinishedAt([item(1, "FINISHED"), item(2, "FINISHED")], main, 5_000, storage);
    expect(second.get(1)).toBe(1_000);
    expect(second.get(2)).toBe(5_000);
  });

  it("forgets chapters that left the queue", () => {
    const storage = memoryStorage({ [downloadFinishedAtKey(main)]: JSON.stringify({ 1: 100, 2: 200 }) });
    trackFinishedAt([item(2, "FINISHED")], main, 9_000, storage);
    expect(JSON.parse(storage.getItem(downloadFinishedAtKey(main)) ?? "{}")).toEqual({ 2: 200 });
  });

  it("keeps equal chapter IDs and pruning isolated by the active profile and server", () => {
    const storage = memoryStorage();
    const queue = [item(1, "FINISHED")];
    const secondServer = { ...main, serverUrl: "https://another.invalid" };
    expect(trackFinishedAt(queue, main, 1_000, storage).get(1)).toBe(1_000);
    expect(trackFinishedAt(queue, other, 2_000, storage).get(1)).toBe(2_000);
    expect(trackFinishedAt(queue, secondServer, 3_000, storage).get(1)).toBe(3_000);
    trackFinishedAt([], other, 4_000, storage);
    expect(trackFinishedAt(queue, main, 5_000, storage).get(1)).toBe(1_000);
    expect(trackFinishedAt(queue, secondServer, 6_000, storage).get(1)).toBe(3_000);
    expect(trackFinishedAt(queue, other, 7_000, storage).get(1)).toBe(7_000);
  });

  it("does not persist URL credentials, queries or fragments in storage keys", () => {
    const serverUrl = "https://fixture:secret@example.invalid/reverse-proxy?key=opaque#fragment";
    expect(downloadFinishedAtKey({ serverUrl })).toBe(downloadFinishedAtKey({
      serverUrl: "https://example.invalid/reverse-proxy",
    }));
  });

  it("does not guess which profile owns a legacy timestamp", () => {
    const key = "epigraph.downloads.finishedAt.v1";
    const storage = memoryStorage({ [key]: '{"1":100}' });
    expect(trackFinishedAt([item(1, "FINISHED")], other, 2_000, storage).get(1)).toBe(2_000);
    expect(storage.getItem(key)).toBe('{"1":100}');
  });

  it("ignores a broken saved value", () => {
    const storage = memoryStorage({ [downloadFinishedAtKey(main)]: "not json" });
    expect(trackFinishedAt([item(3, "FINISHED")], main, 42, storage).get(3)).toBe(42);
  });
});
