import { describe, expect, it } from "vitest";
import { CompatibilityProfileV21 } from "../../manga/runtime/compatibility";
import { evaluateRuntimeContract, INTROSPECTION_OPERATION } from "../../manga/runtime/schema";
import { MOCK_BOOKS, MOCK_DOWNLOAD_QUEUE, MOCK_MANGAS, MOCK_NOVELS, sampleNovelChapter } from "./fixtures";
import { mockGraphql } from "./graphql";

describe("browser development GraphQL mocks", () => {
  it("uses distinct generated covers across all three demo catalogs", () => {
    const covers = [
      ...MOCK_MANGAS.map((work) => work.thumbnailUrl),
      ...MOCK_NOVELS.map((work) => work.coverUrl),
      ...MOCK_BOOKS.map((work) => work.coverUrl),
    ];
    expect(new Set(covers).size).toBe(covers.length);
    for (const cover of covers) expect(cover).toMatch(/^data:image\/svg\+xml;utf8,/);
  });

  it("reserves offline sample prose for existing demo chapters", () => {
    expect(sampleNovelChapter("/novel/novel-1/21")).toContain("<p>");
    expect(sampleNovelChapter("/novel/novel-1/24")).toBeNull();
    expect(sampleNovelChapter("/novel/other/0")).toBeNull();
  });

  it("keeps chapter totals, progress and reader images consistent with the selected series", async () => {
    const { chapters, pages } = new CompatibilityProfileV21().operations;
    for (const manga of MOCK_MANGAS) {
      const list = chapters.decode(await mockGraphql(chapters.document, { mangaId: manga.id }));
      expect(list).toHaveLength(manga.chapters!.totalCount!);
      expect(list.filter((chapter) => !chapter.isRead)).toHaveLength(manga.unreadCount!);
      expect(list.filter((chapter) => chapter.isDownloaded)).toHaveLength(manga.downloadCount!);
      const images = pages.decode(await mockGraphql(pages.document, { chapterId: list[0].id }));
      expect(images).toHaveLength(list[0].pageCount);
      expect(images[0].url).toBe(manga.thumbnailUrl);
    }
  });

  it("identifies each comic's source consistently in the migration picker", async () => {
    const { sources } = await mockGraphql<{ sources: { nodes: { id: string; displayName: string }[] } }>(
      "query Sources { sources { nodes { id displayName } } }", {},
    );
    for (const manga of MOCK_MANGAS) {
      expect(sources.nodes.find((node) => node.id === manga.source?.id)?.displayName).toBe(manga.source?.displayName);
    }
  });

  it("matches downloads to their catalog artwork and chapter list", async () => {
    for (const { chapter } of MOCK_DOWNLOAD_QUEUE) {
      const work = MOCK_MANGAS.find((item) => item.id === chapter.mangaId)!;
      const data = await mockGraphql<{ chapters: { nodes: Array<{ id: number; name: string; pageCount: number }> } }>(
        "query Chapters { chapters { nodes { id name pageCount } } }",
        { mangaId: work.id },
      );
      const listed = data.chapters.nodes.find((node) => node.id === chapter.id);
      expect(listed?.pageCount).toBe(chapter.pageCount);
      expect(chapter.name).toContain(listed!.name);
      expect(chapter.manga).toMatchObject({ title: work.title, thumbnailUrl: work.thumbnailUrl });
    }
  });

  it("returns a valid runtime contract introspection payload", async () => {
    const data = await mockGraphql<Record<string, any>>(INTROSPECTION_OPERATION.document);

    expect(data.__schema.queryType.name).toBe("Query");
    expect(data.__schema.mutationType.name).toBe("Mutation");
    expect(data.__schema.types).not.toEqual([]);

    const schema = INTROSPECTION_OPERATION.decode(data);
    const profile = new CompatibilityProfileV21();
    expect(schema).toMatchObject({ queryType: "Query", mutationType: "Mutation" });
    expect(evaluateRuntimeContract(schema, profile.contract).compatible).toBe(true);
  });

  it("returns mock sources, extensions, and Discover results in Suwayomi shapes", async () => {
    const profile = new CompatibilityProfileV21();
    const sourcesPayload = await mockGraphql<Record<string, any>>(profile.operations.listSources.document);
    const extensionsPayload = await mockGraphql<Record<string, any>>(profile.operations.listExtensions.document);
    const discoverPayload = await mockGraphql<Record<string, any>>(profile.operations.search.document, {
      source: "1",
      type: "POPULAR",
      page: 1,
    });

    expect(profile.operations.listSources.decode(sourcesPayload)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "1", displayName: "Epigraph Mock Press" })]),
    );
    expect(profile.operations.listExtensions.decode(extensionsPayload)).toEqual(
      expect.arrayContaining([expect.objectContaining({ packageName: expect.any(String), name: expect.any(String) })]),
    );
    expect(profile.operations.search.decode(discoverPayload).items).toEqual(
      expect.arrayContaining([expect.objectContaining({ title: "The Lamplighter's Debt", sourceId: "1" })]),
    );
  });
});
