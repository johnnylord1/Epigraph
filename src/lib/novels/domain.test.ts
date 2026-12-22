import { describe, expect, it } from "vitest";
import { normalizeNovelPath } from "./domain";

describe("normalizeNovelPath", () => {
  it.each([
    ["novel/1/c-2", "/novel/1/c-2"],
    ["/novel/1/c-2/", "/novel/1/c-2"],
    ["  book.html ", "/book.html"],
    ["~user/a_b/v1.5", "/~user/a_b/v1.5"],
    ["https://host.example/novel/1/?utm_source=x&b=2&a=1", "/novel/1?a=1&b=2"],
    ["novel/../other/./1", "/other/1"],
    ["//host.example/novel/1", "/novel/1"],
    ["novel//1", "/novel/1"],
    ["capítulo 1", "/cap%C3%ADtulo%201"],
    ["/", "/"],
    ["", ""],
  ])("maps %j to %j", (value, expected) => {
    expect(normalizeNovelPath(value)).toBe(expected);
  });
});
