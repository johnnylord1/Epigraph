import { expect, test, vi } from "vitest";
import type { DownloadQueueItem } from "../types";
import { createDownloadWatcher, finishedDownloads } from "./completions";

const item = (id: number, state: DownloadQueueItem["state"] = "DOWNLOADING") =>
  ({ progress: 0.14, state, chapter: { id, name: `Chapter ${id}`, mangaId: 1, pageCount: 10 } }) as DownloadQueueItem;

test("announces a chapter that left the queue only when it is on disk", async () => {
  const gql = vi.fn(async () => ({ chapters: { nodes: [{ id: 1, isDownloaded: true }, { id: 2, isDownloaded: false }, { id: 4, isDownloaded: true }] } })) as never;
  // 1 finished, 2 was paused or removed, 3 is still there, 4 was only seen waiting, 5 had failed.
  const finished = await finishedDownloads([item(1), item(2), item(3), item(4, "QUEUED"), item(5, "ERROR")], [item(3)], gql);
  expect(finished.map((entry) => entry.chapter.id)).toEqual([1, 4]);
  expect(gql).toHaveBeenCalledWith(expect.any(String), { ids: [1, 2, 4] });
});

test("stays quiet when nothing left the queue or the server does not answer", async () => {
  const gql = vi.fn(async () => { throw new Error("offline"); }) as never;
  expect(await finishedDownloads([item(1)], [item(1)], gql)).toEqual([]);
  expect(gql).not.toHaveBeenCalled();
  expect(await finishedDownloads([item(1)], [], gql)).toEqual([]);
});

test("announces a run once, when nothing of it is left, and refuses an older answer", async () => {
  const gql = vi.fn(async (_query: string, { ids }: { ids: number[] }) =>
    ({ chapters: { nodes: ids.map((id) => ({ id, isDownloaded: true })) } })) as never;
  const announce = vi.fn();
  const watch = createDownloadWatcher(gql, announce);
  watch([item(1, "QUEUED"), item(2, "QUEUED")], 10);
  watch([item(2)], 20);
  await vi.waitFor(() => expect(gql).toHaveBeenCalledTimes(1));
  expect(announce).not.toHaveBeenCalled();
  expect(watch([], 30)).toBe(true);
  await vi.waitFor(() => expect(announce).toHaveBeenCalledTimes(1));
  expect(announce.mock.calls[0][0].map((entry: DownloadQueueItem) => entry.chapter.id)).toEqual([1, 2]);
  expect(watch([item(2)], 25)).toBe(false);
  watch([], 40);
  await Promise.resolve();
  expect(announce).toHaveBeenCalledTimes(1);
});
