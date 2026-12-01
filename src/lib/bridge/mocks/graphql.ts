import { MOCK_CATEGORIES, MOCK_DOWNLOAD_QUEUE, MOCK_MANGAS, MOCK_SOURCES } from "./fixtures";

const warnedOps = new Set<string>();

export async function mockGraphql<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const opMatch = /(?:query|mutation)\s+([A-Za-z0-9_]+)/.exec(query);
  const opName = opMatch?.[1] ?? "AnonymousOperation";

  if (opName === "EpigraphStartupReady" || query.trim().endsWith("{ __typename }")) {
    return { __typename: "Query" } as unknown as T;
  }

  const result: Record<string, unknown> = {};

  if (opName.includes("Library") || query.includes("mangas(") || query.includes("mangas {")) {
    result.mangas = {
      nodes: MOCK_MANGAS,
      totalCount: MOCK_MANGAS.length,
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
    };
  }

  if (opName.includes("Categories") || query.includes("categories(") || query.includes("categories {")) {
    result.categories = {
      nodes: MOCK_CATEGORIES,
      totalCount: MOCK_CATEGORIES.length,
    };
  }

  if (opName.includes("DownloadStatus") || query.includes("downloadStatus")) {
    result.downloadStatus = {
      state: "STARTED",
      queue: MOCK_DOWNLOAD_QUEUE,
    };
  }

  if (opName.includes("Sources") || query.includes("sources(") || query.includes("sources {")) {
    result.sources = {
      nodes: MOCK_SOURCES,
    };
  }

  if (opName.includes("Trackers") || query.includes("trackers(") || query.includes("trackers {")) {
    result.trackers = {
      nodes: [],
    };
  }

  if (opName.includes("Extensions") || query.includes("extensions(") || query.includes("extensions {")) {
    result.extensions = {
      nodes: [],
    };
  }

  if (opName.includes("Settings") || query.includes("settings {") || query.includes("downloadsPath")) {
    result.settings = {
      downloadsPath: "C:/EpigraphMock/Downloads",
    };
  }

  if (opName.includes("Chapters") || query.includes("chapters(") || query.includes("chapters {")) {
    const mangaId = typeof variables?.mangaId === "number" ? variables.mangaId : 101;
    result.chapters = {
      nodes: [
        { id: mangaId * 100 + 1, name: "Chapter 1", chapterNumber: 1, isRead: true, isDownloaded: true, pageCount: 24, uploadDate: Date.now() - 86400000 * 7 },
        { id: mangaId * 100 + 2, name: "Chapter 2", chapterNumber: 2, isRead: false, isDownloaded: false, pageCount: 22, uploadDate: Date.now() - 86400000 * 2 },
      ],
    };
  }

  if (Object.keys(result).length > 0) {
    return result as unknown as T;
  }

  if (!warnedOps.has(opName)) {
    warnedOps.add(opName);
    console.warn(`[bridge:mock] Unhandled GraphQL operation "${opName}", returning empty data`);
  }
  return {} as T;
}
