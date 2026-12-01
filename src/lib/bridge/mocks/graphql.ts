import { MOCK_CATEGORIES, MOCK_DOWNLOAD_QUEUE, MOCK_MANGAS, MOCK_SOURCES } from "./fixtures";

const warnedOps = new Set<string>();

export async function mockGraphql<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const opMatch = /(?:query|mutation)\s+([A-Za-z0-9_]+)/.exec(query);
  const opName = opMatch?.[1] ?? "AnonymousOperation";

  if (opName.includes("Library") || query.includes("mangas(")) {
    return {
      mangas: {
        nodes: MOCK_MANGAS,
        totalCount: MOCK_MANGAS.length,
      },
    } as unknown as T;
  }

  if (opName.includes("Categories") || query.includes("categories(")) {
    return {
      categories: {
        nodes: MOCK_CATEGORIES,
      },
    } as unknown as T;
  }

  if (opName.includes("DownloadStatus") || query.includes("downloadStatus")) {
    return {
      downloadStatus: {
        state: "STARTED",
        queue: MOCK_DOWNLOAD_QUEUE,
      },
    } as unknown as T;
  }

  if (opName.includes("Sources") || query.includes("sources(")) {
    return {
      sources: {
        nodes: MOCK_SOURCES,
      },
    } as unknown as T;
  }

  if (opName.includes("Trackers") || query.includes("trackers(")) {
    return {
      trackers: {
        nodes: [],
      },
    } as unknown as T;
  }

  if (opName.includes("Chapters") || query.includes("chapters(")) {
    const mangaId = typeof variables?.mangaId === "number" ? variables.mangaId : 101;
    return {
      chapters: {
        nodes: [
          { id: mangaId * 100 + 1, name: "Chapter 1", chapterNumber: 1, isRead: true, isDownloaded: true, pageCount: 24, uploadDate: Date.now() - 86400000 * 7 },
          { id: mangaId * 100 + 2, name: "Chapter 2", chapterNumber: 2, isRead: false, isDownloaded: false, pageCount: 22, uploadDate: Date.now() - 86400000 * 2 },
        ],
      },
    } as unknown as T;
  }

  if (!warnedOps.has(opName)) {
    warnedOps.add(opName);
    console.warn(`[bridge:mock] Unhandled GraphQL operation "${opName}", returning empty data`);
  }
  return {} as T;
}
