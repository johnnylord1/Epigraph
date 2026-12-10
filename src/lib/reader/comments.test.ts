import { describe, expect, it } from "vitest";
import {
  clampCommentsSize, commentPageUrl, commentsBadge, commentsHost, commentsPosition, readCommentsPosition, readCommentsSize,
  saveCommentsPosition, saveCommentsSize,
} from "./comments";

function memoryStorage() {
  const preferences = new Map<string, string>();
  return {
    getItem: (key: string) => preferences.get(key) ?? null,
    setItem: (key: string, value: string) => { preferences.set(key, value); },
  };
}

describe("reader comments", () => {
  it("keeps the original public episode identity", () => {
    expect(commentPageUrl("https://www.webtoons.com/en/episode?title_no=15&episode_no=9#old"))
      .toBe("https://www.webtoons.com/en/episode?title_no=15&episode_no=9");
  });

  it.each([
    "https://username:password@reader.example/chapter",
    "https://localhost/chapter",
    "https://127.0.0.1/chapter",
    "https://[::1]/chapter",
    "https://device.local/chapter",
    "http://reader.example/chapter",
    "suwayomi://suwayomi/chapter/71",
  ])("does not open the non-public target %s", (url) => {
    expect(commentPageUrl(url)).toBeNull();
  });

  it("defaults to the right and persists the chosen dock", () => {
    const storage = memoryStorage();
    expect(readCommentsPosition(storage)).toBe("right");
    saveCommentsPosition(storage, "bottom");
    expect(readCommentsPosition(storage)).toBe("bottom");
    expect(commentsPosition("unknown")).toBe("right");
  });

  it("remembers one width for both sides and a separate height for the bottom", () => {
    const storage = memoryStorage();
    expect(readCommentsSize(storage, "left")).toBeNull();
    saveCommentsSize(storage, "right", 452.4);
    saveCommentsSize(storage, "bottom", 260);
    expect(readCommentsSize(storage, "left")).toBe(452);
    expect(readCommentsSize(storage, "bottom")).toBe(260);
    storage.setItem("epigraph.reader.comments.width", "wide");
    expect(readCommentsSize(storage, "right")).toBeNull();
  });

  it("keeps the page readable beside and above the dock", () => {
    const window = { width: 1280, height: 800 };
    expect(clampCommentsSize("right", null, window)).toBe(400);
    expect(clampCommentsSize("right", 2000, window)).toBe(800);
    expect(clampCommentsSize("left", 10, window)).toBe(300);
    expect(clampCommentsSize("bottom", null, window)).toBe(300);
    expect(clampCommentsSize("bottom", 2000, window)).toBe(524);
    const minimum = { width: 800, height: 600 };
    expect(clampCommentsSize("right", null, minimum)).toBe(320);
    expect(clampCommentsSize("bottom", null, minimum)).toBe(240);
  });

  it("shows a comment count only when there is one, compact past a thousand", () => {
    expect(commentsBadge(null)).toBeNull();
    expect(commentsBadge({ total: 0, more: false })).toBeNull();
    expect(commentsBadge({ total: 42, more: false }, "en")).toBe("42");
    expect(commentsBadge({ total: 999, more: false }, "en")).toBe("999");
    expect(commentsBadge({ total: 8138, more: false }, "en")).toBe("8.1K");
    expect(commentsBadge({ total: 9, more: true }, "en")).toBe("9+");
    expect(commentsBadge({ total: 1200, more: false }, "not a locale!")).toBe("1.2K");
  });

  it("names the site without www", () => {
    expect(commentsHost("https://www.webtoons.com/en/episode")).toBe("webtoons.com");
    expect(commentsHost("not a url")).toBeNull();
  });
});
