import { mockChapter, mockSourceIcon, MOCK_PAGE_COUNT, MOCK_CATEGORIES, MOCK_DOWNLOAD_QUEUE, MOCK_MANGAS, MOCK_SOURCES } from "./fixtures";

const warnedOps = new Set<string>();

const MOCK_EXTENSIONS = [
  {
    pkgName: "eu.kanade.tachiyomi.extension.en.mangadex",
    name: "MangaDex",
    lang: "en",
    versionName: "1.4.2",
    versionCode: 10402,
    isInstalled: true,
    isObsolete: false,
    hasUpdate: true,
    iconUrl: mockSourceIcon("M", "#e8742f"),
    repo: "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
    apkName: "tachiyomi-en.mangadex-v1.4.2.apk",
  },
  {
    pkgName: "eu.kanade.tachiyomi.extension.en.asurascans",
    name: "Asura Scans",
    lang: "en",
    versionName: "1.3.8",
    versionCode: 10308,
    isInstalled: true,
    isObsolete: false,
    hasUpdate: false,
    iconUrl: mockSourceIcon("A", "#5a3fa8"),
    repo: "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
    apkName: "tachiyomi-en.asurascans-v1.3.8.apk",
  },
  {
    pkgName: "eu.kanade.tachiyomi.extension.en.comick",
    name: "Comick",
    lang: "en",
    versionName: "1.2.1",
    versionCode: 10201,
    isInstalled: false,
    isObsolete: false,
    hasUpdate: false,
    iconUrl: mockSourceIcon("C", "#2c8a8a"),
    repo: "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
    apkName: "tachiyomi-en.comick-v1.2.1.apk",
  },
  {
    pkgName: "eu.kanade.tachiyomi.extension.en.webtoon",
    name: "WEBTOON",
    lang: "en",
    versionName: "1.1.0",
    versionCode: 10100,
    isInstalled: false,
    isObsolete: false,
    hasUpdate: false,
    iconUrl: mockSourceIcon("W", "#1fae58"),
    repo: "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
    apkName: "tachiyomi-en.webtoon-v1.1.0.apk",
  },
  ...MOCK_SOURCES.slice(2).map((source) => ({
    pkgName: source.pkgName,
    name: source.name,
    lang: source.lang,
    versionName: "1.4.0",
    versionCode: 10400,
    isInstalled: true,
    isObsolete: false,
    hasUpdate: false,
    iconUrl: source.iconUrl,
    repo: "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
    apkName: `${source.pkgName}-v1.4.0.apk`,
  })),
];

const ANILIST_STATUSES = [
  { value: 1, name: "Reading" },
  { value: 2, name: "Completed" },
  { value: 3, name: "On hold" },
  { value: 4, name: "Dropped" },
  { value: 5, name: "Plan to read" },
  { value: 6, name: "Rereading" },
];
const ANILIST_SCORES = ["", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];

// AniList records for the library, so Taste has scores, finished months and drops to show.
// Remote ids are not numbers on purpose: the browser mock never asks AniList for profiles.
const MOCK_TRACK_RECORDS = MOCK_MANGAS.map((manga, index) => {
  const total = manga.chapters?.totalCount ?? 0;
  const read = Math.max(0, total - (manga.unreadCount ?? 0));
  const dropped = index === 8 || index === 19;
  const finished = !dropped && (manga.unreadCount ?? 0) === 0;
  const status = dropped ? 4 : finished ? 2 : index % 7 === 3 ? 3 : 1;
  const score = index % 6 === 5 ? 0 : [9, 8, 7, 10, 8, 6, 9, 7, 5, 8, 9, 7, 6, 8, 10, 7, 8, 4, 9, 6, 8, 7, 9, 3][index % 24];
  const day = 86_400_000;
  const finishedAt = Date.now() - ((index * 11) % 170 + 3) * day;
  return {
    id: 900 + index,
    trackerId: 1,
    remoteId: `mock-anilist-${manga.id}`,
    title: manga.title,
    status,
    score,
    displayScore: score > 0 ? String(score) : "",
    lastChapterRead: dropped ? Math.max(1, Math.floor(read / 3)) : read,
    totalChapters: total,
    remoteUrl: `https://anilist.co/manga/mock-${manga.id}`,
    startDate: String(finishedAt - 40 * day),
    finishDate: finished ? String(finishedAt) : "0",
    private: false,
    manga: {
      id: manga.id,
      title: manga.title,
      thumbnailUrl: manga.thumbnailUrl,
      inLibrary: true,
      genre: manga.genre,
      status: manga.status,
      source: manga.source,
    },
  };
});

const graphqlScalar = { kind: "SCALAR", name: "String", ofType: null };

function introspectionField(name: string) {
  return { name, isDeprecated: false, args: [], type: graphqlScalar };
}

function introspectionType(name: string, fields: readonly string[]) {
  return {
    kind: "OBJECT",
    name,
    fields: fields.map(introspectionField),
    inputFields: [],
    enumValues: [],
  };
}

const RUNTIME_CONTRACT_INTROSPECTION = {
  __schema: {
    queryType: { name: "Query" },
    mutationType: { name: "Mutation" },
    types: [
      introspectionType("Query", ["aboutServer", "settings", "extensions", "sources"]),
      introspectionType("Mutation", [
        "fetchExtensions",
        "updateExtension",
        "fetchSourceManga",
        "fetchManga",
        "fetchChapters",
        "fetchChapterPages",
        "setSettings",
      ]),
      introspectionType("ExtensionType", [
        "pkgName",
        "name",
        "lang",
        "versionName",
        "versionCode",
        "isInstalled",
        "isObsolete",
        "hasUpdate",
        "iconUrl",
        "repo",
        "apkName",
      ]),
      introspectionType("SourceType", [
        "id",
        "name",
        "lang",
        "displayName",
        "iconUrl",
        "isNsfw",
        "supportsLatest",
        "isConfigurable",
        "extension",
      ]),
    ],
  },
};

function mockSourceIndex(sourceId: unknown) {
  const raw = String(sourceId ?? "1").replace("mock-source-", "");
  const index = Number(raw) - 1;
  return Number.isInteger(index) && index >= 0 && index < MOCK_SOURCES.length ? index : 0;
}

function mockSourceNode(index: number) {
  const { pkgName, ...source } = MOCK_SOURCES[index];
  return {
    ...source,
    id: String(index + 1),
    isConfigurable: true,
    extension: { pkgName },
  };
}

function mockSource(sourceId: unknown) {
  return mockSourceNode(mockSourceIndex(sourceId));
}

function mockDiscoverManga(sourceId: unknown, page: unknown, query?: unknown) {
  const normalizedQuery = typeof query === "string" ? query.trim().toLocaleLowerCase() : "";
  // Each source carries its own slice of the catalog, so Discover rows differ.
  const sourceIndex = mockSourceIndex(sourceId);
  const sourcePool = sourceIndex < 2
    ? MOCK_MANGAS.filter((_, idx) => idx % 2 === sourceIndex)
    : MOCK_MANGAS.slice(sourceIndex * 3).concat(MOCK_MANGAS.slice(0, sourceIndex * 3));
  const matchingMangas = sourcePool.filter((manga) =>
    !normalizedQuery || manga.title.toLocaleLowerCase().includes(normalizedQuery)
  );
  const pageNumber = typeof page === "number" && Number.isFinite(page) ? Math.max(1, page) : 1;
  const pageSize = 12;
  const start = (pageNumber - 1) * pageSize;
  const items = matchingMangas.slice(start, start + pageSize);

  return {
    fetchSourceManga: {
      mangas: items.map((manga) => ({
        id: manga.id,
        title: manga.title,
        thumbnailUrl: manga.thumbnailUrl,
        inLibrary: false,
        status: manga.status,
        author: manga.author,
        genre: manga.genre,
        chapters: manga.chapters,
        source: mockSource(sourceId),
      })),
      hasNextPage: start + pageSize < matchingMangas.length,
    },
  };
}

export async function mockGraphql<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const opMatch = /(?:query|mutation)\s+([A-Za-z0-9_]+)/.exec(query);
  const opName = opMatch?.[1] ?? "AnonymousOperation";

  if (opName === "EpigraphRuntimeContract") {
    return RUNTIME_CONTRACT_INTROSPECTION as unknown as T;
  }

  if (opName === "EpigraphStartupReady" || query.trim().endsWith("{ __typename }")) {
    return { __typename: "Query" } as unknown as T;
  }

  if (opName === "EpigraphRuntimeInfo") {
    return {
      aboutServer: {
        name: "Epigraph Mock Server",
        version: "1.0.0",
        revision: "mock",
        buildType: "development",
        buildTime: 0,
      },
    } as unknown as T;
  }

  if (query.includes("fetchSourceManga")) {
    return mockDiscoverManga(variables?.source, variables?.page, variables?.query) as unknown as T;
  }

  if (query.includes("fetchChapterPages")) {
    // The browser reader is a sample gallery, starting with the selected work.
    const mangaId = Math.floor(Number(variables?.chapterId) / 1000);
    const start = Math.max(0, MOCK_MANGAS.findIndex((work) => work.id === mangaId));
    const pages = Array.from({ length: MOCK_PAGE_COUNT }, (_, index) =>
      MOCK_MANGAS[(start + index) % MOCK_MANGAS.length].thumbnailUrl
    );
    return { fetchChapterPages: { pages } } as unknown as T;
  }

  if (opName === "EpigraphRefreshExtensions") {
    return {
      fetchExtensions: { extensions: MOCK_EXTENSIONS },
    } as unknown as T;
  }

  if (opName === "EpigraphInstallExtension" || opName === "EpigraphUpdateExtension" || opName === "EpigraphUninstallExtension") {
    return { updateExtension: { extension: null } } as unknown as T;
  }

  if (opName === "EpigraphSourceDetails") {
    const mangaId = Number(variables?.id ?? 0);
    const manga = MOCK_MANGAS.find((work) => work.id === mangaId) ?? MOCK_MANGAS[0];
    return {
      fetchManga: {
        manga: {
          id: manga.id,
          title: manga.title,
          thumbnailUrl: manga.thumbnailUrl ?? null,
          inLibrary: manga.inLibrary ?? false,
          status: manga.status ?? null,
          description: manga.description ?? null,
          author: manga.author ?? null,
          artist: manga.artist ?? null,
          genre: manga.genre ?? [],
          realUrl: manga.realUrl ?? null,
          source: mockSource(manga.sourceId ?? 1),
        },
      },
    } as unknown as T;
  }

  const result: Record<string, unknown> = {};

  if (query.includes("manga(") && !query.includes("mangas(")) {
    const mangaId = typeof variables?.id === "number" ? variables.id : Number(variables?.id ?? 101);
    const matched = MOCK_MANGAS.find((m) => m.id === mangaId) ?? MOCK_MANGAS[0];
    const record = MOCK_TRACK_RECORDS.find((entry) => entry.manga.id === matched.id);
    result.manga = opName === "GetMangaTrackRecords"
      ? { trackRecords: { nodes: record ? [{ ...record, manga: undefined }] : [] } }
      : matched;
  }

  if (opName.includes("Library") || query.includes("mangas(") || query.includes("mangas {")) {
    result.mangas = {
      nodes: MOCK_MANGAS,
      totalCount: MOCK_MANGAS.length,
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
    };
  }

  if (opName.includes("Categories") || query.includes("categories(") || query.includes("categories {")) {
    result.categories = {
      nodes: MOCK_CATEGORIES.map((category) => ({
        ...category,
        mangas: {
          nodes: MOCK_MANGAS
            // The fixtures carry each work's categories, which the Manga type leaves out.
            .filter((manga) => (manga as { categories?: { nodes: Array<{ id: number }> } }).categories?.nodes
              .some((entry) => entry.id === category.id))
            .map((manga) => ({ id: manga.id, inLibrary: manga.inLibrary })),
        },
      })),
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
      nodes: MOCK_SOURCES.map((_, index) => mockSourceNode(index)),
    };
  }

  if (opName.includes("Trackers") || query.includes("trackers(") || query.includes("trackers {")) {
    result.trackers = {
      nodes: [
        { id: 1, name: "AniList", icon: "", isLoggedIn: true, isTokenExpired: false, authUrl: "https://anilist.co/api/v2/oauth/authorize", supportsPrivateTracking: true, supportsTrackDeletion: true, scores: ANILIST_SCORES, statuses: ANILIST_STATUSES, trackRecords: { nodes: MOCK_TRACK_RECORDS } },
        { id: 2, name: "MyAnimeList", icon: "", isLoggedIn: false, isTokenExpired: false, authUrl: "https://myanimelist.net/v1/oauth2/authorize", supportsPrivateTracking: false, supportsTrackDeletion: true, scores: [], statuses: [] },
        { id: 3, name: "Kitsu", icon: "", isLoggedIn: false, isTokenExpired: false, authUrl: "", supportsPrivateTracking: true, supportsTrackDeletion: true, scores: [], statuses: [] },
        { id: 4, name: "MangaUpdates", icon: "", isLoggedIn: false, isTokenExpired: false, authUrl: "", supportsPrivateTracking: false, supportsTrackDeletion: false, scores: [], statuses: [] },
      ],
    };
  }

  if (opName === "EpigraphExtensions" || query.includes("extensions(") || query.includes("extensions {")) {
    result.extensions = {
      nodes: MOCK_EXTENSIONS,
    };
  }

  if (opName.includes("Settings") || query.includes("settings {") || query.includes("downloadsPath")) {
    result.settings = {
      downloadsPath: "C:/EpigraphMock/Downloads",
      localSourcePath: "C:/EpigraphMock/Books",
      maxSourcesInParallel: 6,
      extensionRepos: ["https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json"],
    };
  }

  if (opName.includes("Chapters") || query.includes("chapters(") || query.includes("chapters {")) {
    const mangaId = typeof variables?.mangaId === "number" ? variables.mangaId : Number(variables?.mangaId ?? 101) || 101;
    const manga = MOCK_MANGAS.find((m) => m.id === mangaId);
    const totalCount = Math.max(12, manga?.chapters?.totalCount ?? 24);
    const unreadCount = Math.min(totalCount, Math.max(0, manga?.unreadCount ?? 6));
    const readThrough = Math.max(0, totalCount - unreadCount);
    const lastDownload = Math.max(readThrough, manga?.downloadCount ?? 0);
    const now = Date.now();
    const nodes = Array.from({ length: totalCount }, (_, idx) => {
      const chNum = idx + 1;
      const isRead = chNum <= readThrough;
      const isCurrent = chNum === readThrough + 1;
      const daysAgo = totalCount - chNum === 0 ? 0 : totalCount - chNum === 1 ? 1 : (totalCount - chNum) * 2;
      return {
        ...mockChapter(mangaId, chNum),
        sourceOrder: chNum,
        isRead,
        isDownloaded: chNum <= lastDownload && chNum > lastDownload - (manga?.downloadCount ?? 0),
        isBookmarked: chNum === readThrough + 1 || chNum === readThrough - 1,
        lastPageRead: isCurrent ? 3 : 0,
        scanlator: chNum > totalCount - 4 ? "Lumen Scans" : "Moonrise Team",
        realUrl: `https://lamplight.example/series/${mangaId}/chapter-${chNum}`,
        uploadDate: String(now - daysAgo * 86400000),
      };
    });
    if (query.includes("fetchChapters")) result.fetchChapters = { chapters: nodes };
    else result.chapters = { nodes };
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
