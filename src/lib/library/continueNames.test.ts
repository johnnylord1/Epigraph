import { beforeEach, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("../client", () => ({ gql: request.gql }));

import { continueName, refreshContinueNames } from "./continueNames.svelte";

const chapter = (mangaId: number, number: number, isRead: boolean, lastPageRead = 0) =>
  ({ id: mangaId * 10 + number, mangaId, name: `Chapter ${number}`, sourceOrder: number, isRead, lastPageRead, pageCount: 40 });

beforeEach(() => request.gql.mockReset());

it("names the chapter Continue opens after a look far ahead, with one request for every work", async () => {
  request.gql.mockResolvedValue({ chapters: { nodes: [
    chapter(1, 3, false, 2), chapter(1, 2, false), chapter(1, 1, true),
    chapter(2, 1, true), chapter(2, 2, false),
  ] } });
  const look = { mangaId: 1, chapterId: 13 };
  const finished = { mangaId: 2, chapterId: 21 };
  expect(continueName("a", look)).toBeNull();
  await refreshContinueNames("a", [look, finished]);

  expect(request.gql).toHaveBeenCalledTimes(1);
  expect(request.gql.mock.calls[0][1]).toEqual({ mangaIds: [1, 2] });
  expect(continueName("a", look)).toBe("Chapter 2");
  expect(continueName("a", finished)).toBeNull();
  expect(continueName("b", look)).toBeNull();
});

it("forgets the other name once the chapter is really being read", async () => {
  const entry = { mangaId: 3, chapterId: 33 };
  const answer = (lastPageRead: number) => ({ chapters: { nodes: [chapter(3, 1, true), chapter(3, 2, false), chapter(3, 3, false, lastPageRead)] } });
  request.gql.mockResolvedValueOnce(answer(1)).mockResolvedValueOnce(answer(20));
  await refreshContinueNames("a", [entry]);
  expect(continueName("a", entry)).toBe("Chapter 2");
  await refreshContinueNames("a", [entry]);
  expect(continueName("a", entry)).toBeNull();
});

it("asks nothing without works", async () => {
  await refreshContinueNames("a", []);
  expect(request.gql).not.toHaveBeenCalled();
});
