import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Manga } from "../types";
import {
  cacheLibraryCoverFromServer,
  findUncachedLibraryCovers,
  forgetLibraryCoverProblems,
  getCachedLibraryCoverUrl,
  getLibraryCoverProblem,
  isLibraryCoverMissing,
  libraryCoverCacheKey,
  reopenCoverProblemsForTests,
  wasLibraryCoverMissingAtLaunch,
} from "./coverCache";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string, protocol: string) => `${protocol}://${path}`,
  invoke: invokeMock,
}));

vi.mock("../client", () => ({
  getServerAuthHeader: () => "Bearer demo",
  getServerUrl: () => "http://127.0.0.1:4567",
  thumbUrl: (path: string) => `http://127.0.0.1:4567/thumb/${path}`,
}));

describe("library cover cache", () => {
  const manga = {
    id: 42,
    title: "Fresh Cover",
    thumbnailUrl: "/api/v1/manga/42/thumbnail",
    inLibrary: true,
    source: { id: "source-1", displayName: "Source One", name: "source-one" },
  } as Manga;

  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("keys persisted covers by cache generation so stale Suwayomi thumbnails can refresh", async () => {
    invokeMock.mockResolvedValue("C:/covers/fresh.webp");

    const baseScope = { profileId: "MAIN", serverUrl: "http://127.0.0.1:4567" };
    const refreshedScope = { ...baseScope, coverCacheGeneration: 3 };

    expect(libraryCoverCacheKey(baseScope, manga)).not.toBe(libraryCoverCacheKey(refreshedScope, manga));

    await getCachedLibraryCoverUrl(refreshedScope, manga);
    expect(invokeMock).toHaveBeenLastCalledWith("get_cached_library_cover", expect.objectContaining({
      mangaId: 42,
      thumbnailUrl: "/api/v1/manga/42/thumbnail?epigraph_cover_generation=3&epigraph_cover_variant=thumb-v2-edge420",
    }));

    await cacheLibraryCoverFromServer(refreshedScope, manga);
    expect(invokeMock).toHaveBeenLastCalledWith("cache_library_cover", expect.objectContaining({
      mangaId: 42,
      thumbnailUrl: "/api/v1/manga/42/thumbnail?epigraph_cover_generation=3&epigraph_cover_variant=thumb-v2-edge420",
      coverUrl: "http://127.0.0.1:4567/thumb//api/v1/manga/42/thumbnail?epigraph_cover_generation=3",
    }));
  });

  it("tells a refused cover from a slow one and forgets it once the cover comes", async () => {
    const scope = { profileId: "main", serverUrl: "http://127.0.0.1:4567", coverCacheGeneration: 91 };
    expect(getLibraryCoverProblem(scope, manga)).toBeNull();
    invokeMock.mockRejectedValueOnce("library_cover_refused").mockRejectedValueOnce("library_cover_refused");
    expect(await cacheLibraryCoverFromServer(scope, manga)).toBeNull();
    expect(getLibraryCoverProblem(scope, manga)).toBe("refused");
    invokeMock.mockRejectedValueOnce("library_cover_slow");
    await cacheLibraryCoverFromServer(scope, manga);
    expect(getLibraryCoverProblem(scope, manga)).toBe("slow");
    invokeMock.mockResolvedValueOnce("C:/covers/late.jpg");
    expect(await cacheLibraryCoverFromServer(scope, manga)).toBe("cover://C:/covers/late.jpg");
    expect(getLibraryCoverProblem(scope, manga)).toBeNull();
  });

  it("asks once more for a cover the server refused, which it also does to two requests at the same time", async () => {
    const scope = { profileId: "main", serverUrl: "http://127.0.0.1:4567", coverCacheGeneration: 92 };
    invokeMock.mockRejectedValueOnce("library_cover_refused").mockResolvedValueOnce("C:/covers/shared.jpg");
    expect(await cacheLibraryCoverFromServer(scope, manga)).toBe("cover://C:/covers/shared.jpg");
    expect(getLibraryCoverProblem(scope, manga)).toBeNull();
  });

  it("asks for a cover again only when the server took a new one from the source", () => {
    const scope = { profileId: "main", serverUrl: "http://127.0.0.1:4567", coverCacheGeneration: 0 };
    const key = libraryCoverCacheKey(scope, manga);
    // A cover never taken again keeps the address it was saved under before covers had versions.
    expect(libraryCoverCacheKey(scope, { ...manga, thumbnailUrlLastFetched: "0" })).toBe(key);
    const first = libraryCoverCacheKey(scope, { ...manga, thumbnailUrlLastFetched: "1798000000" });
    expect(first).not.toBe(key);
    expect(libraryCoverCacheKey(scope, { ...manga, unreadCount: 9, thumbnailUrlLastFetched: "1798000000" })).toBe(first);
    expect(libraryCoverCacheKey(scope, { ...manga, thumbnailUrlLastFetched: "1798000001" })).not.toBe(first);
  });

  it("reuses session cover urls without invoking the native cache lookup again", async () => {
    invokeMock.mockResolvedValue("C:/covers/session.webp");
    const scope = { profileId: "MAIN", serverUrl: "http://127.0.0.1:4567", coverCacheGeneration: 9 };

    await expect(getCachedLibraryCoverUrl(scope, manga)).resolves.toBe("cover://C:/covers/session.webp");
    await expect(getCachedLibraryCoverUrl(scope, manga)).resolves.toBe("cover://C:/covers/session.webp");

    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("looks a whole library up in batches and remembers what it found", async () => {
    invokeMock.mockImplementation(async (_command: string, args: { items: { mangaId: number }[] }) => (
      args.items.map(({ mangaId }) => (mangaId % 2 ? null : `C:/covers/${mangaId}.jpg`))
    ));
    const scope = { profileId: "BATCH", serverUrl: "http://127.0.0.1:4567" };
    const library = Array.from({ length: 450 }, (_, index) => ({ ...manga, id: index + 1 })) as Manga[];

    const uncached = await findUncachedLibraryCovers(scope, library);

    expect(invokeMock.mock.calls.map(([command]) => command)).toEqual([
      "get_cached_library_covers",
      "get_cached_library_covers",
      "get_cached_library_covers",
    ]);
    expect(uncached.map((item) => item.id)).toEqual(library.filter((item) => item.id % 2).map((item) => item.id));
    invokeMock.mockClear();
    await expect(getCachedLibraryCoverUrl(scope, library[1])).resolves.toBe("cover://C:/covers/2.jpg");
    expect(invokeMock).not.toHaveBeenCalled();
    await findUncachedLibraryCovers(scope, library.filter((item) => item.id % 2 === 0));
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("treats titles as uncached when the batch lookup fails", async () => {
    invokeMock.mockRejectedValue(new Error("bridge closed"));
    const scope = { profileId: "BATCH-FAIL", serverUrl: "http://127.0.0.1:4567" };

    await expect(findUncachedLibraryCovers(scope, [manga])).resolves.toEqual([manga]);
  });

  it("remembers across restarts which covers are missing, but still asks for them again", async () => {
    const storeMap = new Map<string, string>();
    const storage = {
      getItem: (key: string) => storeMap.get(key) ?? null,
      setItem: (key: string, value: string) => { storeMap.set(key, value); },
      removeItem: (key: string) => { storeMap.delete(key); },
    };
    const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
    reopenCoverProblemsForTests();
    try {
      const scope = { profileId: "PERSIST", serverUrl: "http://127.0.0.1:4567", coverCacheGeneration: 0 };
      const orphan = { ...manga, id: 101, source: null } as Manga;
      const slowWork = { ...manga, id: 102 } as Manga;
      const offlineWork = { ...manga, id: 103 } as Manga;

      invokeMock.mockRejectedValueOnce("library_cover_refused").mockRejectedValueOnce("library_cover_refused");
      await cacheLibraryCoverFromServer(scope, orphan);
      invokeMock.mockRejectedValueOnce("library_cover_slow");
      await cacheLibraryCoverFromServer(scope, slowWork);
      invokeMock.mockRejectedValueOnce("library_cover_offline");
      await cacheLibraryCoverFromServer(scope, offlineWork);

      expect(wasLibraryCoverMissingAtLaunch(scope, orphan)).toBe(false);

      // Simulate a fresh restart by clearing in-memory state and reloading from storage.
      reopenCoverProblemsForTests();
      expect(isLibraryCoverMissing(scope, orphan)).toBe(true);
      expect(isLibraryCoverMissing(scope, slowWork)).toBe(true);
      expect(isLibraryCoverMissing(scope, offlineWork)).toBe(false);
      expect(wasLibraryCoverMissingAtLaunch(scope, slowWork)).toBe(true);
      // Nothing asked yet since the app opened, so every page asks: the internet may be back.
      expect(getLibraryCoverProblem(scope, orphan)).toBeNull();
      expect(getLibraryCoverProblem(scope, slowWork)).toBeNull();
      const raw = storeMap.get("epigraph_library_cover_problems_v1") ?? "";
      expect(raw).not.toContain("offline");

      // Installing the missing extension changes the work's source, invalidating the remembered dead cover.
      expect(isLibraryCoverMissing(scope, { ...orphan, source: { id: "source-9", name: "src", displayName: "Src" } })).toBe(false);

      // The server still starting says nothing about the cover, so its icon stays.
      invokeMock.mockRejectedValueOnce("library_cover_offline");
      await cacheLibraryCoverFromServer(scope, orphan);
      expect(isLibraryCoverMissing(scope, orphan)).toBe(true);

      invokeMock.mockResolvedValueOnce("C:/covers/slow.jpg");
      expect(await cacheLibraryCoverFromServer(scope, slowWork)).toBeTruthy();
      expect(isLibraryCoverMissing(scope, slowWork)).toBe(false);
      expect(wasLibraryCoverMissingAtLaunch(scope, slowWork)).toBe(false);
      forgetLibraryCoverProblems(scope, [orphan]);
      reopenCoverProblemsForTests();
      expect(isLibraryCoverMissing(scope, orphan)).toBe(false);
      expect(isLibraryCoverMissing(scope, slowWork)).toBe(false);
    } finally {
      reopenCoverProblemsForTests();
      if (previousDescriptor) Object.defineProperty(globalThis, "localStorage", previousDescriptor);
      else delete (globalThis as Record<string, unknown>).localStorage;
    }
  });
});
