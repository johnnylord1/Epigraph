import { afterEach, describe, expect, it, vi } from "vitest";
import { loadComicRepositoryName, repositoryAvatar, repositoryDisplayName, repositoryLabel } from "./repositoryIdentity";

describe("repository identity", () => {
  it("names GitHub repositories by owner and repo", () => {
    expect(repositoryLabel("https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json")).toBe("keiyoushi/extensions");
    expect(repositoryLabel("https://github.com/yuzono/manga-repo")).toBe("yuzono/manga-repo");
  });

  it("falls back to the host, or the text when it is not a URL", () => {
    expect(repositoryLabel("https://cdn.example.test/repo/index.json")).toBe("cdn.example.test/repo");
    expect(repositoryLabel("not a url")).toBe("not a url");
  });

  it("derives a GitHub repository identity from GitHub Pages and jsDelivr URLs", () => {
    expect(repositoryLabel("https://owner.github.io/novel-repo/plugins.min.json")).toBe("owner/novel-repo");
    expect(repositoryLabel("https://owner.github.io/index.min.json")).toBe("owner/owner.github.io");
    expect(repositoryLabel("https://cdn.example.test/novels/plugins.min.json")).toBe("cdn.example.test/novels");
    expect(repositoryLabel("https://cdn.jsdelivr.net/gh/owner/repo@v2/index.min.json")).toBe("owner/repo");
    expect(repositoryAvatar("https://owner.github.io/novel-repo/"))
      .toBe("https://github.com/owner.png?size=64");
    expect(repositoryAvatar("https://cdn.jsdelivr.net/gh/owner/repo@v2/index.min.json"))
      .toBe("https://github.com/owner.png?size=64");
  });

  it("keeps a repository's readable catalog name and replaces URL-shaped names", () => {
    expect(repositoryDisplayName("https://raw.githubusercontent.com/a/b/repo/index.json", "Keiyoushi"))
      .toBe("Keiyoushi");
    expect(repositoryDisplayName("https://raw.githubusercontent.com/a/b/repo/index.json", "https://raw.githubusercontent.com/a/b/repo/index.json"))
      .toBe("a/b");
  });

  it("uses the GitHub owner's avatar only when an owner can be derived", () => {
    expect(repositoryAvatar("https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json")).toBe("https://github.com/keiyoushi.png?size=64");
    expect(repositoryAvatar("https://cdn.example.test/repo/index.json")).toBeNull();
    expect(repositoryAvatar("https://github.com/")).toBeNull();
    expect(repositoryAvatar("not a url")).toBeNull();
  });

  it("loads a Comic repo.json name once per normalized repository base", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ name: "Readable Comics" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(loadComicRepositoryName("https://raw.githubusercontent.com/owner/repo/repo/index.pb"))
      .resolves.toBe("Readable Comics");
    await expect(loadComicRepositoryName("https://raw.githubusercontent.com/owner/repo/repo/"))
      .resolves.toBe("Readable Comics");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://raw.githubusercontent.com/owner/repo/repo/repo.json",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("loads Mihon meta.name from repo.json and retries after transient offline errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await expect(loadComicRepositoryName("https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json"))
      .resolves.toBeNull();

    const onlineFetch = vi.fn(async () => new Response(JSON.stringify({
      meta: { name: "Keiyoushi", website: "https://keiyoushi.github.io" },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", onlineFetch);

    await expect(loadComicRepositoryName("https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json"))
      .resolves.toBe("Keiyoushi");
    await expect(loadComicRepositoryName("https://github.com/keiyoushi/extensions/raw/repo/index.pb"))
      .resolves.toBe("Keiyoushi");
    await expect(loadComicRepositoryName("https://raw.githubusercontent.com/keiyoushi/extensions/repo/"))
      .resolves.toBe("Keiyoushi");
    expect(onlineFetch).toHaveBeenCalledTimes(1);
  });

  it("returns no repo.json name for offline or malformed metadata", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await expect(loadComicRepositoryName("https://offline.example/repo/index.json")).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await expect(loadComicRepositoryName("https://empty.example/repo/index.json")).resolves.toBeNull();
  });

  it("does not treat a URL stored as repo.json name as a display name", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      name: "https://raw.githubusercontent.com/owner/repo-name-test/repo/index.pb",
    }), { status: 200 })));
    await expect(loadComicRepositoryName("https://raw.githubusercontent.com/owner/repo-name-test/repo/index.pb"))
      .resolves.toBe("owner/repo-name-test");
  });
});

afterEach(() => vi.unstubAllGlobals());
