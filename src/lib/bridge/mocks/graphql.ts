import { MOCK_CATEGORIES, MOCK_DOWNLOAD_QUEUE, MOCK_MANGAS, MOCK_SOURCES } from "./fixtures";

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
    iconUrl: "",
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
    iconUrl: "",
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
    iconUrl: "",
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
    iconUrl: "",
    repo: "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json",
    apkName: "tachiyomi-en.webtoon-v1.1.0.apk",
  },
];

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

function mockSource(sourceId: unknown) {
  const mockIndex = sourceId === "2" || sourceId === "mock-source-2" ? 1 : 0;
  const source = MOCK_SOURCES[mockIndex];
  return {
    ...source,
    id: String(mockIndex + 1),
    isConfigurable: true,
    extension: { pkgName: "eu.kanade.tachiyomi.extension.en.mangadex" },
  };
}

function mockDiscoverManga(sourceId: unknown, page: unknown, query?: unknown) {
  const normalizedQuery = typeof query === "string" ? query.trim().toLocaleLowerCase() : "";
  const sid = String(sourceId ?? "1");
  const sourcePool = sid === "2" || sid === "mock-source-2"
    ? MOCK_MANGAS.filter((_, idx) => idx % 2 === 1)
    : sid === "1" || sid === "mock-source-1"
      ? MOCK_MANGAS.filter((_, idx) => idx % 2 === 0)
      : MOCK_MANGAS;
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
    const pages = Array.from({ length: 12 }, (_, idx) => {
      const pageNum = idx + 1;
      const alt = idx % 3;
      const panelArt = alt === 0
        ? `
          <rect x="38" y="38" width="824" height="510" fill="#18181b" stroke="#09090b" stroke-width="5"/>
          <path d="M38 390 Q240 270 480 350 T862 300 L862 548 L38 548 Z" fill="#0d0d10"/>
          <circle cx="670" cy="186" r="74" fill="#e5e5e7" opacity="0.92"/>
          <path d="M120 548 L215 260 L265 548 Z" fill="#27272a"/>
          <path d="M290 548 L410 190 L495 548 Z" fill="#1f1f23"/>
          <rect x="38" y="574" width="398" height="738" fill="#e4e4e7" stroke="#09090b" stroke-width="5"/>
          <path d="M38 1060 Q200 940 436 1040 L436 1312 L38 1312 Z" fill="#18181b"/>
          <circle cx="240" cy="830" r="96" fill="#27272a"/>
          <ellipse cx="148" cy="684" rx="76" ry="52" fill="#fafafa" stroke="#09090b" stroke-width="3.5"/>
          <rect x="464" y="574" width="398" height="356" fill="#d4d4d8" stroke="#09090b" stroke-width="5"/>
          <line x1="464" y1="574" x2="862" y2="930" stroke="#09090b" stroke-width="2" opacity="0.22"/>
          <line x1="862" y1="574" x2="464" y2="930" stroke="#09090b" stroke-width="2" opacity="0.22"/>
          <rect x="464" y="956" width="398" height="356" fill="#18181b" stroke="#09090b" stroke-width="5"/>
          <path d="M464 1140 L862 1060 L862 1312 L464 1312 Z" fill="#fafafa" opacity="0.1"/>
        `
        : alt === 1
          ? `
            <rect x="38" y="38" width="490" height="610" fill="#d4d4d8" stroke="#09090b" stroke-width="5"/>
            <path d="M38 460 Q280 340 528 480 L528 648 L38 648 Z" fill="#18181b"/>
            <rect x="554" y="38" width="308" height="610" fill="#18181b" stroke="#09090b" stroke-width="5"/>
            <circle cx="708" cy="240" r="64" fill="#f4f4f5"/>
            <rect x="38" y="674" width="824" height="638" fill="#e4e4e7" stroke="#09090b" stroke-width="5"/>
            <path d="M38 1030 L320 820 L580 990 L862 790 L862 1312 L38 1312 Z" fill="#27272a"/>
            <path d="M38 1150 Q420 1010 862 1170 L862 1312 L38 1312 Z" fill="#09090b"/>
            <ellipse cx="690" cy="805" rx="92" ry="56" fill="#fafafa" stroke="#09090b" stroke-width="3.5"/>
          `
          : `
            <rect x="38" y="38" width="824" height="380" fill="#e4e4e7" stroke="#09090b" stroke-width="5"/>
            <path d="M38 260 Q450 140 862 290 L862 418 L38 418 Z" fill="#18181b"/>
            <rect x="38" y="444" width="824" height="440" fill="#111114" stroke="#09090b" stroke-width="5"/>
            <circle cx="450" cy="664" r="142" fill="#f4f4f5" opacity="0.9"/>
            <circle cx="478" cy="648" r="122" fill="#111114"/>
            <rect x="38" y="910" width="400" height="402" fill="#d4d4d8" stroke="#09090b" stroke-width="5"/>
            <rect x="462" y="910" width="400" height="402" fill="#27272a" stroke="#09090b" stroke-width="5"/>
          `;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1350" viewBox="0 0 900 1350"><defs><pattern id="tone" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#09090b" opacity="0.14"/></pattern></defs><rect width="900" height="1350" fill="#f4f4f5"/><rect width="900" height="1350" fill="url(#tone)"/>${panelArt}<text x="862" y="1338" text-anchor="end" fill="#52525b" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="600">${pageNum}</text></svg>`;
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });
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

  const result: Record<string, unknown> = {};

  if (query.includes("manga(") && !query.includes("mangas(")) {
    const mangaId = typeof variables?.id === "number" ? variables.id : Number(variables?.id ?? 101);
    const matched = MOCK_MANGAS.find((m) => m.id === mangaId) ?? MOCK_MANGAS[0];
    result.manga = opName === "GetMangaTrackRecords"
      ? { trackRecords: { nodes: [{
        id: 1, trackerId: 1, status: 1, lastChapterRead: Math.max(0, (matched.chapters?.totalCount ?? 0) - (matched.unreadCount ?? 0)),
        displayScore: "84",
      }] } }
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
            .filter((manga) => manga.categories?.nodes.some((entry) => entry.id === category.id))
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
      nodes: MOCK_SOURCES.map((source, index) => ({
        ...source,
        id: String(index + 1),
        isConfigurable: true,
        extension: { pkgName: "eu.kanade.tachiyomi.extension.en.mangadex" },
      })),
    };
  }

  if (opName.includes("Trackers") || query.includes("trackers(") || query.includes("trackers {")) {
    result.trackers = {
      nodes: [
        { id: 1, name: "AniList", icon: "", isLoggedIn: true, isTokenExpired: false, authUrl: "https://anilist.co/api/v2/oauth/authorize", supportsPrivateTracking: true, supportsTrackDeletion: true, scores: [], statuses: [{ value: 1, name: "Reading" }] },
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
      extensionRepos: ["https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json"],
    };
  }

  if (opName.includes("Chapters") || query.includes("chapters(") || query.includes("chapters {")) {
    const mangaId = typeof variables?.mangaId === "number" ? variables.mangaId : Number(variables?.mangaId ?? 101) || 101;
    const manga = MOCK_MANGAS.find((m) => m.id === mangaId);
    const totalCount = Math.max(12, manga?.chapters?.totalCount ?? 24);
    const unreadCount = Math.min(totalCount, Math.max(2, manga?.unreadCount ?? 6));
    const readThrough = Math.max(0, totalCount - unreadCount);
    const count = Math.min(totalCount, 24);
    const startNumber = totalCount - count + 1;
    const chapterTitles = [
      "First Light",
      "Quiet Canals",
      "Glass and Ember",
      "The Lamplighter's Oath",
      "Tidewater",
      "A Ledger of Flames",
      "The Drowned Square",
      "Lamp Oil",
      "Small Mercies",
      "Fog Over Tsukiji",
      "The Keeper's Debt",
      "Embers, Counted",
      "Salt on the Threshold",
      "The Long Corridor",
      "Paper Boats",
      "Night Ledger",
      "The Moth Choir",
      "Second Wick",
      "Where the Ferryman Waits",
      "A Map of Unlit Streets",
      "Ash in the Lantern Glass",
      "The Bell Beneath the River",
      "Winter Harbour",
      "Lanterns at Dawn",
    ];
    const now = Date.now();
    const nodes = Array.from({ length: count }, (_, idx) => {
      const chNum = startNumber + idx;
      const isRead = chNum < readThrough;
      const isCurrent = chNum === readThrough;
      const daysAgo = totalCount - chNum === 0 ? 0 : totalCount - chNum === 1 ? 1 : (totalCount - chNum) * 2;
      return {
        id: mangaId * 1000 + chNum,
        mangaId,
        name: chapterTitles[(chNum - 1) % chapterTitles.length],
        chapterNumber: chNum,
        sourceOrder: chNum,
        isRead,
        isDownloaded: chNum <= readThrough + 2 && chNum >= Math.max(1, readThrough - 5),
        isBookmarked: chNum === readThrough + 1 || chNum === readThrough - 1,
        lastPageRead: isCurrent ? 11 : 0,
        pageCount: 22 + ((chNum * 5) % 14),
        scanlator: chNum > totalCount - 4 ? "Lumen Scans" : "Moonrise Team",
        realUrl: `https://lamplight.example/series/${mangaId}/chapter-${chNum}`,
        uploadDate: String(now - daysAgo * 86400000),
      };
    });
    result.chapters = { nodes };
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
