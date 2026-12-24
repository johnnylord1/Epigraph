import { describe, expect, it } from "vitest";
import { isStaleLibraryWrite, mergeLocalRecord, mergeLocalRows } from "./localEdits";

type Row = { id: string; title?: string; cover?: string };
const merge = (base: Row[], local: Row[], remote: Row[], added?: "first" | "last") =>
  mergeLocalRows(base, local, remote, { key: (row) => row.id, added });

describe("mergeLocalRows", () => {
  it("keeps a row added here that the file never had", () => {
    expect(merge([{ id: "a" }], [{ id: "b" }, { id: "a" }], [{ id: "a", cover: "x" }]))
      .toEqual([{ id: "b" }, { id: "a", cover: "x" }]);
    expect(merge([], [{ id: "b" }], [{ id: "a" }], "last")).toEqual([{ id: "a" }, { id: "b" }]);
  });

  it("takes the file's version of rows untouched here, removals and additions included", () => {
    const base = [{ id: "a" }, { id: "gone" }];
    expect(merge(base, base, [{ id: "new" }, { id: "a", title: "Remote" }]))
      .toEqual([{ id: "new" }, { id: "a", title: "Remote" }]);
  });

  it("does not bring back a row removed here", () => {
    expect(merge([{ id: "a" }, { id: "b" }], [{ id: "a" }], [{ id: "a" }, { id: "b", cover: "x" }])).toEqual([{ id: "a" }]);
  });

  it("combines fields when both sides changed the same row", () => {
    expect(merge([{ id: "a", title: "Old" }], [{ id: "a", title: "Mine" }], [{ id: "a", title: "Old", cover: "x" }]))
      .toEqual([{ id: "a", title: "Mine", cover: "x" }]);
  });

  it("lets the caller resolve a row changed on both sides", () => {
    const merged = mergeLocalRows([{ id: "a", at: 1 }], [{ id: "a", at: 3 }], [{ id: "a", at: 5 }], {
      key: (row) => row.id,
      both: (local, remote) => (local.at > remote.at ? local : remote),
    });
    expect(merged).toEqual([{ id: "a", at: 5 }]);
  });
});

it("mergeLocalRecord keeps local changes and removals over the file's other entries", () => {
  expect(mergeLocalRecord(
    { a: ["x"], b: ["x"], c: ["x"] },
    { a: ["y"], c: ["x"], d: ["z"] },
    { a: ["x"], b: ["x"], c: ["remote"], e: ["remote"] },
  )).toEqual({ a: ["y"], c: ["remote"], d: ["z"], e: ["remote"] });
});

it("recognizes a stale write whatever shape the error arrives in", () => {
  expect(isStaleLibraryWrite("LIBRARY_STATE_STALE")).toBe(true);
  expect(isStaleLibraryWrite(new Error("LIBRARY_STATE_STALE"))).toBe(true);
  expect(isStaleLibraryWrite(new Error("disk full"))).toBe(false);
});
