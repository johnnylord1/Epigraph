import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("../client", () => ({ gql: request.gql }));
const library = vi.hoisted(() => ({ settled: Promise.resolve() as Promise<unknown> }));
vi.mock("../library/readLibrary", () => ({ libraryReadsSettled: () => library.settled }));

import { fetchSyncedComicHistory, toSyncedHistoryEntries } from "./syncedComicHistory";

describe("toSyncedHistoryEntries", () => {
  it("converts Suwayomi seconds to milliseconds and skips unread or orphan chapters", () => {
    const entries = toSyncedHistoryEntries([
      { id: 1, name: "Ch. 1", lastReadAt: "1700000000", manga: { id: 9, title: "A", thumbnailUrl: null } },
      { id: 2, name: "Ch. 2", lastReadAt: "0", manga: { id: 9, title: "A", thumbnailUrl: null } },
      { id: 3, name: "Ch. 3", lastReadAt: 1700000100, manga: null },
    ]);
    expect(entries).toEqual([
      { mangaId: 9, mangaTitle: "A", thumbnailUrl: "", chapterId: 1, chapterName: "Ch. 1", readAt: 1_700_000_000_000 },
    ]);
  });
});

describe("fetchSyncedComicHistory", () => {
  const read = (id: number, inLibrary = true) =>
    ({ id, name: `Ch. ${id}`, lastReadAt: String(1_800_000_000 - id), manga: { id: 9, title: "A", thumbnailUrl: null, inLibrary } });
  const asked = () => request.gql.mock.calls.map(([query]) => /query (\w+)/.exec(query)![1]);

  beforeEach(() => request.gql.mockReset());

  it("is answered by the last weeks when they fill the list, without works outside the library", async () => {
    request.gql.mockResolvedValue({ chapters: { nodes: [read(1), read(2, false), read(3), read(4)] } });
    expect((await fetchSyncedComicHistory(2)).map((entry) => entry.chapterId)).toEqual([1, 3]);
    expect(asked()).toEqual(["GetRecentlyReadChapters"]);
  });

  it("asks for everything read when the last weeks do not fill it", async () => {
    request.gql.mockResolvedValueOnce({ chapters: { nodes: [read(1)] } });
    request.gql.mockResolvedValueOnce({ chapters: { nodes: [read(1), read(8)] } });
    expect((await fetchSyncedComicHistory(2)).map((entry) => entry.chapterId)).toEqual([1, 8]);
    expect(asked()).toEqual(["GetRecentlyReadChapters", "GetReadLibraryChapters"]);
  });

  it("lets a library read finish first", async () => {
    let settle!: () => void;
    library.settled = new Promise<void>((resolve) => { settle = resolve; });
    request.gql.mockResolvedValue({ chapters: { nodes: [read(1)] } });
    const history = fetchSyncedComicHistory(1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(request.gql).not.toHaveBeenCalled();
    settle();
    expect(await history).toHaveLength(1);
  });

  it("answers those who ask during a read with one later read, also after a failure", async () => {
    let fail!: (error: Error) => void;
    request.gql.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    request.gql.mockResolvedValue({ chapters: { nodes: [read(1)] } });
    const first = fetchSyncedComicHistory(1);
    await vi.waitFor(() => expect(request.gql).toHaveBeenCalledTimes(1));
    const later = [fetchSyncedComicHistory(1), fetchSyncedComicHistory(1)];
    expect(request.gql).toHaveBeenCalledTimes(1);
    fail(new Error("away"));
    await expect(first).rejects.toThrow("away");
    expect((await Promise.all(later)).map((entries) => entries.length)).toEqual([1, 1]);
    expect(request.gql).toHaveBeenCalledTimes(2);
    await fetchSyncedComicHistory(1);
    expect(request.gql).toHaveBeenCalledTimes(3);
  });
});
