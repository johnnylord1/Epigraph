import { afterEach, describe, expect, test, vi } from "vitest";
import { invoke } from "../tauri/invoke";
import { comicCoverHintIdentity, getSyncedComicCoverHints, safeSyncedComicCoverUrl } from "./comicCoverHints";

vi.mock("../tauri/invoke", () => ({ invoke: vi.fn() }));

describe("synced comic cover hints", () => {
  test("uses the source and work URL as the hint identity", () => {
    expect(comicCoverHintIdentity({
      id: 7,
      title: "Example",
      thumbnailUrl: "",
      inLibrary: true,
      sourceId: "source-1",
      url: "/series/example/",
    } as never)).toBe("source-1:/series/example/");
  });

  test("matches the numeric source ID and work URL emitted by Android", () => {
    expect(comicCoverHintIdentity({
      id: 17,
      title: "Synced series",
      thumbnailUrl: "",
      inLibrary: true,
      sourceId: "2499283573021220255",
      url: "/manga/synced-series",
    } as never)).toBe("2499283573021220255:/manga/synced-series");
  });

  test("accepts a source ID that arrives as a number", () => {
    expect(comicCoverHintIdentity({
      id: 1,
      title: "Numeric source",
      thumbnailUrl: "",
      inLibrary: true,
      sourceId: 1,
      source: { id: 1 },
      url: "/manga/numeric",
    } as never)).toBe("1:/manga/numeric");
    expect(comicCoverHintIdentity({ id: 2, title: "No URL", sourceId: 1 } as never)).toBeNull();
  });

  test("rechecks cached misses after a short TTL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    vi.mocked(invoke).mockResolvedValueOnce([]).mockResolvedValueOnce([{
      sourceId: "123",
      workUrl: "/manga/series",
      thumbnailUrl: "https://covers.example.com/cover.jpg",
    }]);
    const manga = { id: 8, sourceId: "123", url: "/manga/series", thumbnailUrl: "", title: "Series", inLibrary: true } as never;
    try {
      expect(await getSyncedComicCoverHints("ttl-profile", [manga])).toEqual(new Map());
      await vi.advanceTimersByTimeAsync(31_000);
      expect(await getSyncedComicCoverHints("ttl-profile", [manga])).toEqual(new Map([
        ["123:/manga/series", "https://covers.example.com/cover.jpg"],
      ]));
      expect(invoke).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test.each([
    "https://covers.example.com/cover.jpg",
    "http://covers.example.com/cover.jpg",
    "https://user:pass@covers.example.com/cover.jpg",
    "https://covers.example.com:8443/cover.jpg",
    "https://127.0.0.1/cover.jpg",
    "https://localhost/cover.jpg",
    "https://covers.local/cover.jpg",
    "https://127.0.0.1.nip.io/cover.jpg",
    "file:///C:/cover.jpg",
  ])("accepts only safe HTTPS cover URL %s", (url) => {
    const expected = url === "https://covers.example.com/cover.jpg" ? url : null;
    expect(safeSyncedComicCoverUrl(url)).toBe(expected);
  });
});

afterEach(() => vi.mocked(invoke).mockReset());
