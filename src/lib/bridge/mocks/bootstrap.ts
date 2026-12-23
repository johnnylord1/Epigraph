import { saveBookLibraryState } from "../../books/libraryState";
import { BOOK_METADATA_BACKFILL_VERSION } from "../../books/persisted";
import type { BookEntry, BookProgress } from "../../books/types";
import { mockChapter, MOCK_BOOKS, MOCK_MANGAS, MOCK_NOVELS } from "./fixtures";

function buildMockReadingSeed() {
  const now = Date.now();
  const hour = 3_600_000;
  const day = 86_400_000;

  function recentChapter(index: number, readAt: number) {
    const manga = MOCK_MANGAS[index];
    const total = manga.chapters?.totalCount ?? 0;
    const number = Math.min(total, total - (manga.unreadCount ?? 0) + 1);
    const chapter = mockChapter(manga.id, number);
    return {
      mangaId: manga.id,
      mangaTitle: manga.title,
      thumbnailUrl: manga.thumbnailUrl,
      chapterId: chapter.id,
      chapterName: `Chapter ${number} · ${chapter.name}`,
      readAt,
    };
  }

  function notice(index: number, sourceName: string, nextChapterCount: number, chapterDelta: number, createdAt: number) {
    const manga = MOCK_MANGAS[index];
    return {
      id: `mock-upd-${manga.id}`,
      profileId: "main",
      kind: "comics",
      mangaId: manga.id,
      mangaTitle: manga.title,
      thumbnailUrl: manga.thumbnailUrl,
      sourceName,
      chapterDelta,
      previousChapterCount: nextChapterCount - chapterDelta,
      nextChapterCount,
      createdAt,
      chapterTitles: [`Chapter ${nextChapterCount} · ${mockChapter(manga.id, nextChapterCount).name}`],
    };
  }

  const history = [
    recentChapter(0, now - 25 * 60_000),
    recentChapter(2, now - 3 * hour),
    recentChapter(5, now - day - 2 * hour),
    recentChapter(3, now - 2 * day),
  ];

  // Deterministic 22-week mock read log so Home's habit stats & dot calendar look real in browser dev mode.
  const readLog: Array<{ mangaId: number; chapterId: number; readAt: number; minutes: number }> = [];
  let seed = 17;
  const nextRnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let d = 150; d >= 0; d -= 1) {
    const recency = (150 - d) / 150;
    const active = d < 12 ? true : nextRnd() > 0.34 - recency * 0.14;
    if (!active) continue;
    const count = d < 7 ? Math.max(2, Math.round(nextRnd() * 7)) : Math.max(1, Math.round(nextRnd() * 6));
    for (let c = 0; c < count; c += 1) {
      const m = MOCK_MANGAS[(d + c) % 6];
      readLog.push({
        mangaId: m.id,
        chapterId: mockChapter(m.id, c + 1).id,
        readAt: now - d * day - c * 15 * 60_000,
        minutes: 7,
      });
    }
  }

  return {
    history,
    readLog,
    libraryUpdateNotifications: [
      notice(2, "Epigraph Mock Press", 63, 3, now - 14 * 60_000),
      notice(5, "Northern Folio", 42, 2, now - 2 * hour),
      notice(9, "Lanterna Mangás", 118, 1, now - 5 * hour),
      notice(1, "Yoru Shoten", 77, 4, now - day - 3 * hour),
      notice(14, "Dalbit Toon", 31, 1, now - day - 9 * hour),
      notice(7, "Epigraph Mock Press", 54, 2, now - 4 * day),
    ],
    // Content, categories, storage and the library-update stage of settings-*.html.
    storeVersion: 7,
    settings: {
      contentSourceLanguages: ["en", "pt-br", "ja"],
      filterBlockedTags: true,
      nsfwFilteredTags: ["gore", "body horror", "netorare"],
      nsfwBlockedSourceIds: ["7"],
      nsfwAllowedSourceIds: ["1", "3"],
      defaultLibraryCategoryId: 1,
      hiddenCategoryIds: [6],
      defaultBooksCategoryId: "books-reading",
      hiddenBooksCategoryIds: ["books-finished"],
      serverLocalSourcePath: "C:/EpigraphMock/Books",
      autoLibraryUpdatesEnabled: true,
      libraryUpdateIntervalHours: 12,
      lastLibraryUpdateAt: now - 13 * hour,
      flareSolverrEnabled: true,
    },
  };
}

const BOOK_GENRES = [
  ["Drama", "Slice of life"],
  ["Mystery", "Thriller"],
  ["Comedy", "Romance"],
  ["Romance", "Comedy"],
  ["Sports", "Drama"],
  ["Sports"],
  ["Action", "Science fiction"],
  ["Action", "Comedy"],
];

// Browser mode keeps books in memory only, so the shelf is seeded again on every load.
function seedBooks(now: number) {
  const day = 86_400_000;
  // Fingerprint, counts and sections are filled in so the app sees processed books and never reads the
  // (absent) files to extract covers or sections.
  const books: BookEntry[] = MOCK_BOOKS.map((book, index) => {
    const sectionCount = 9 + index;
    const sectionsSummary = Array.from({ length: sectionCount }, (_, section) => ({
      id: `${book.id}-s${section + 1}`,
      label: `Chapter ${section + 1}`,
      href: `chapter-${section + 1}.xhtml`,
      depth: 0,
    }));
    return {
      id: book.id,
      title: book.title,
      author: book.author,
      description: `${book.title} by ${book.author}, kept in the mock Books folder.`,
      coverPath: book.coverUrl,
      subtype: book.format as BookEntry["subtype"],
      createdAt: now - (index * 9 + 3) * day,
      updatedAt: now - index * day,
      importPath: `C:/EpigraphMock/Imports/${book.id}.${book.format}`,
      assetPath: `C:/EpigraphMock/Books/${book.id}.${book.format}`,
      pageCount: book.format === "pdf" ? 180 + index * 12 : undefined,
      sectionCount,
      sectionsSummary,
      tocCount: sectionCount,
      spineCount: sectionCount,
      assetFingerprint: `mock-${book.id}`,
      metadataBackfillVersion: BOOK_METADATA_BACKFILL_VERSION,
      genres: BOOK_GENRES[index % BOOK_GENRES.length],
    };
  });
  const bookProgress: BookProgress[] = MOCK_BOOKS.filter((book) => book.progress > 0).map((book, index) => ({
    bookId: book.id,
    location: "",
    href: "",
    progressPercent: book.progress,
    ...(book.format === "pdf" ? {
      totalPages: 180 + MOCK_BOOKS.indexOf(book) * 12,
      pageIndex: Math.ceil(book.progress * (180 + MOCK_BOOKS.indexOf(book) * 12)),
    } : { sectionLabel: "Chapter " + Math.ceil(book.progress * (9 + MOCK_BOOKS.indexOf(book))) }),
    lastReadAt: now - (index * 2 + 1) * 3_600_000,
  }));
  const assign = (ids: string[], categoryId: string): Array<[string, string[]]> => ids.map((id) => [id, [categoryId]]);
  return saveBookLibraryState({
    version: 1,
    books,
    bookProgress,
    bookBookmarks: [],
    booksCategories: [
      { id: "books-reading", name: "Reading", order: 0 },
      { id: "books-next", name: "Next up", order: 1 },
      { id: "books-web-novels", name: "Web novels", order: 2 },
      { id: "books-finished", name: "Completed", order: 3, includeInUpdate: "EXCLUDE" },
    ],
    booksCategoryAssignments: Object.fromEntries([
      ...assign(["book-1", "book-3", "book-5", "book-8"], "books-reading"),
      ...assign(["book-4", "book-7"], "books-next"),
      ...assign(["book-6"], "books-finished"),
      ...assign(MOCK_NOVELS.map((novel) => novel.id), "books-web-novels"),
    ]),
    booksLibraryUi: {
      activeCategoryId: null,
      typeFilter: "all",
      statusFilter: "all",
      search: "",
      sortMode: "recentlyAdded",
      sortDir: "desc",
    },
    updatedAtMs: now,
  });
}

function seedNovels(now: number) {
  const scopeKey = "profile:main";
  const entries = MOCK_NOVELS.map((novel, index) => ({
    ...novel,
    path: `/novel/${novel.id}`,
    source: { pluginId: "mock", sourceName: "Demo", lang: "en" },
    chapterCount: novel.totalChapters,
    addedAt: now - index * 65_000,
  }));
  const chapters = entries.flatMap((novel) =>
    Array.from({ length: novel.totalChapters }, (_, order) => ({
      novelId: novel.id,
      path: `${novel.path}/${order}`,
      title: `Chapter ${order + 1}`,
      order,
      unread: order >= novel.totalChapters - novel.unreadCount,
    })),
  );
  // Every array the real file carries, so strict readers (first-run sync restore) accept the demo library.
  return { [scopeKey]: { version: 1, scopeKey, entries, chapters, progress: [], bookmarks: [], history: [] } };
}

function seedIfAbsent(key: string, value: () => unknown) {
  if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value()));
}

if (typeof localStorage !== "undefined") {
  const now = Date.now();
  seedIfAbsent("epigraph-store", buildMockReadingSeed);
  seedIfAbsent("epigraph-first-run", () => ({ version: 1, status: "complete", step: "complete", path: "fresh" }));
  seedIfAbsent("epigraph-novels-library-state", () => seedNovels(now));
  // Finished times for the done list of downloads.html (see lib/downloads/finishedAt.ts).
  seedIfAbsent("epigraph.downloads.finishedAt.v1", () => ({
    101044: now - 2 * 60_000,
    106035: now - 3 * 60_000,
    104017: now - 3_600_000,
    107027: now - 86_400_000,
  }));
  seedIfAbsent("epigraph.search.recents.v1", () => [
    { query: "veil", context: "library" },
    { query: "theme", context: "settings" },
    { query: "night market", context: "browse" },
  ]);
  await seedBooks(now);
}

export {};
