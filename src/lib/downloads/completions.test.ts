import { expect, test, vi } from "vitest";
import type { DownloadQueueItem } from "../types";
import { finishedDownloads } from "./completions";

const item = (id: number, state: DownloadQueueItem["state"] = "DOWNLOADING") =>
  ({ progress: 0.14, state, chapter: { id, name: `Chapter ${id}`, mangaId: 1, pageCount: 10 } }) as DownloadQueueItem;

test("announces a chapter that left the queue only when it is on disk", async () => {
  const gql = vi.fn(async () => ({ chapters: { nodes: [{ id: 1, isDownloaded: true }, { id: 2, isDownloaded: false }] } })) as never;
  // 1 finished, 2 was paused or removed, 3 is still there, 4 never started.
  const finished = await finishedDownloads([item(1), item(2), item(3), item(4, "QUEUED")], [item(3)], gql);
  expect(finished.map((entry) => entry.chapter.id)).toEqual([1]);
  expect(gql).toHaveBeenCalledWith(expect.any(String), { ids: [1, 2] });
});

test("stays quiet when nothing left the queue or the server does not answer", async () => {
  const gql = vi.fn(async () => { throw new Error("offline"); }) as never;
  expect(await finishedDownloads([item(1)], [item(1)], gql)).toEqual([]);
  expect(gql).not.toHaveBeenCalled();
  expect(await finishedDownloads([item(1)], [], gql)).toEqual([]);
});
