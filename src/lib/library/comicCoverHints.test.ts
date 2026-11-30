import { describe, expect, test } from "vitest";
import { comicCoverHintIdentity, safeSyncedComicCoverUrl } from "./comicCoverHints";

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
