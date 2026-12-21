import type { Category, DownloadQueueItem, Manga } from "../../types";
import { generateMockCoverDataUri } from "./covers";

// Invented works with generated covers: the demo catalog stays offline and never ships
// copyrighted art (AGENTS.md, Tauri bridge). Data URIs bypass the server's thumbnail prefix.
function sampleWork(id: string | number, title: string, author: string, kind: "comic" | "novel" | "book" = "comic") {
  return { title, author, coverUrl: generateMockCoverDataUri(id, title, kind) };
}

const category = (id: number, name: string, order: number, includeInUpdate: Category["includeInUpdate"] = "UNSET"): Category => ({
  id,
  name,
  order,
  default: id === 0,
  includeInUpdate,
  includeInDownload: "UNSET",
});

// The shelves of settings-categories.html: Reading is the default (seeded in bootstrap.ts),
// Completed is skipped by updates and Rereads is hidden from Saved.
export const MOCK_CATEGORIES: Category[] = [
  category(0, "Default", 0),
  category(1, "Reading", 1),
  category(3, "Plan to read", 2),
  category(4, "Weekly", 3),
  category(2, "Completed", 4, "EXCLUDE"),
  category(5, "On hold", 5),
  category(6, "Rereads", 6),
];

const COMIC_SPECS: Array<{
  id: number;
  title: string;
  author: string;
  coverUrl: string;
  unread: number;
  downloaded: number;
  total: number;
  categoryIds: number[];
}> = [
  { id: 101, ...sampleWork(101, "The Lamplighter's Debt", "Ren Aoki"), unread: 4, downloaded: 12, total: 48, categoryIds: [1] },
  { id: 102, ...sampleWork(102, "Glass Harbor", "Mina Seo"), unread: 0, downloaded: 24, total: 24, categoryIds: [2] },
  { id: 103, ...sampleWork(103, "Ninefold Lantern", "Haru Ishikawa"), unread: 11, downloaded: 5, total: 63, categoryIds: [1] },
  { id: 104, ...sampleWork(104, "Ashfall Academy", "Kaito Mori"), unread: 2, downloaded: 8, total: 19, categoryIds: [1, 4] },
  { id: 105, ...sampleWork(105, "Paper Moon Courier", "Sora Yagi"), unread: 0, downloaded: 0, total: 35, categoryIds: [3] },
  { id: 106, ...sampleWork(106, "After the Last Spell", "Yuna Kade"), unread: 7, downloaded: 14, total: 42, categoryIds: [1] },
  { id: 107, ...sampleWork(107, "Tower of Quiet Stairs", "Jiwon Han"), unread: 1, downloaded: 10, total: 28, categoryIds: [1, 4] },
  { id: 108, ...sampleWork(108, "Saltwind", "Daichi Kuro"), unread: 0, downloaded: 30, total: 30, categoryIds: [2] },
  { id: 109, ...sampleWork(109, "The Long Voyage of the Kestrel Crew", "Toma Ise"), unread: 15, downloaded: 0, total: 54, categoryIds: [3] },
  { id: 110, ...sampleWork(110, "Hollow Crown", "Seojun Park"), unread: 3, downloaded: 6, total: 22, categoryIds: [5] },
  { id: 111, ...sampleWork(111, "Monolith", "Akira Nanase"), unread: 0, downloaded: 18, total: 18, categoryIds: [2, 6] },
  { id: 112, ...sampleWork(112, "The Fox Who Kept House", "Tae Endo"), unread: 9, downloaded: 3, total: 41, categoryIds: [1] },
  { id: 113, ...sampleWork(113, "Lower Ward", "Shin Oda"), unread: 0, downloaded: 0, total: 16, categoryIds: [3] },
  { id: 114, ...sampleWork(114, "Northbound Oars", "Makoto Hayase"), unread: 6, downloaded: 20, total: 50, categoryIds: [1] },
  { id: 115, ...sampleWork(115, "The Wandering Blade", "Ken Inaba"), unread: 0, downloaded: 40, total: 40, categoryIds: [2] },
  { id: 116, ...sampleWork(116, "Static Spirits", "Yuki Tamura"), unread: 12, downloaded: 0, total: 37, categoryIds: [3] },
  { id: 117, ...sampleWork(117, "Room 1408 Is Still Open", "Minho Kang"), unread: 2, downloaded: 11, total: 29, categoryIds: [1, 4] },
  { id: 118, ...sampleWork(118, "The Promised Orchard", "Kai Shiraishi"), unread: 0, downloaded: 25, total: 25, categoryIds: [2] },
  { id: 119, ...sampleWork(119, "Iron Eclipse", "Ren Miura"), unread: 8, downloaded: 4, total: 33, categoryIds: [5] },
  { id: 120, ...sampleWork(120, "Seventh Dan", "Jae Yoon"), unread: 0, downloaded: 0, total: 14, categoryIds: [3] },
  { id: 121, ...sampleWork(121, "Hero Licence Pending", "Kou Hori"), unread: 5, downloaded: 9, total: 44, categoryIds: [1, 4] },
  { id: 122, ...sampleWork(122, "Behind the Walls of Sorrel", "Hana Isa"), unread: 0, downloaded: 32, total: 32, categoryIds: [2, 6] },
  { id: 123, ...sampleWork(123, "Paradise of Thorns", "Yu Kaga"), unread: 19, downloaded: 0, total: 61, categoryIds: [3] },
  { id: 124, ...sampleWork(124, "Blades of the Ember Moon", "Koyo Gai"), unread: 0, downloaded: 0, total: 21, categoryIds: [3] },
];

const GENRE_SETS = [
  ["Action", "Horror", "Supernatural"],
  ["Action", "Fantasy", "Adventure"],
  ["Adventure", "Fantasy", "Mystery"],
  ["Action", "Supernatural", "Drama"],
  ["Action", "Adventure", "Comedy"],
  ["Fantasy", "Drama", "Slice of Life"],
  ["Fantasy", "Mystery", "Drama"],
  ["Action", "Comedy", "Supernatural"],
  ["Psychological", "Mystery", "Thriller"],
  ["Historical", "Drama", "Action"],
  ["Comedy", "Romance", "Slice of Life"],
  ["Horror", "Psychological", "Thriller"],
];
// Invented blurbs of varied length, so the preview's "Show more" and clamps get exercised.
const SYNOPSES = [
  "A lamplighter who owes the city one light for every life he saved walks the canals at night, counting.",
  "When the harbor freezes for the first time in a century, a ferry girl finds a door under the ice and a debt older than the town.",
  "Nine lanterns keep the dead from the valley. One has gone out, and the boy sent to relight it has never left his village.",
  "Students of the last academy on the ash plains learn to fight fires that think. Most of them do not graduate. This year, one of them is the fire.",
  "A courier who delivers only on moonless nights takes a parcel addressed to herself.",
  "The war is over and the mage who ended it has nothing left to do but learn how ordinary people live, one season at a time.",
];
const DAY_MS = 86_400_000;
const MOCK_NOW = Date.now();

export const MOCK_MANGAS: Manga[] = COMIC_SPECS.map((spec, index) => ({
  id: spec.id,
  title: spec.title,
  thumbnailUrl: spec.coverUrl,
  initialized: true,
  inLibrary: true,
  unreadCount: spec.unread,
  downloadCount: spec.downloaded,
  author: spec.author,
  status: spec.unread === 0 ? "COMPLETED" : "ONGOING",
  description: SYNOPSES[index % SYNOPSES.length],
  genre: GENRE_SETS[index % GENRE_SETS.length],
  chapters: { totalCount: spec.total },
  // Seconds, as the server sends them: added over the last year, newest first.
  inLibraryAt: String(Math.floor((MOCK_NOW - (index * 13 + 2) * DAY_MS) / 1000)),
  realUrl: `https://lamplight.example/series/${spec.id}`,
  categories: {
    nodes: spec.categoryIds.map((cid) => ({
      id: cid,
      name: MOCK_CATEGORIES.find((c) => c.id === cid)?.name ?? "Default",
    })),
  },
  source: {
    id: "1",
    name: "Epigraph Mock Press",
    lang: "en",
    displayName: "Epigraph Mock Press",
  },
}));

export const MOCK_NOVELS = [
  { id: "novel-1", ...sampleWork("novel-1", "The Reader at the World's End", "Sena Lark", "novel"), unreadCount: 3, totalChapters: 24 },
  { id: "novel-2", ...sampleWork("novel-2", "Estate of the Last Heir", "Bo Kyung", "novel"), unreadCount: 0, totalChapters: 18 },
  { id: "novel-3", ...sampleWork("novel-3", "Sixfold Regression", "Ino Sarr", "novel"), unreadCount: 7, totalChapters: 42 },
  { id: "novel-4", ...sampleWork("novel-4", "The Nanoscribe", "Wol Hanjung", "novel"), unreadCount: 1, totalChapters: 15 },
  { id: "novel-5", ...sampleWork("novel-5", "Pick the Gentle Hero", "Hedda Moor", "novel"), unreadCount: 12, totalChapters: 36 },
  { id: "novel-6", ...sampleWork("novel-6", "Blossoming Edge", "Bi Gaon", "novel"), unreadCount: 0, totalChapters: 20 },
  { id: "novel-7", ...sampleWork("novel-7", "Villains Keep Ledgers", "Gyeoul Kwon", "novel"), unreadCount: 5, totalChapters: 29 },
  { id: "novel-8", ...sampleWork("novel-8", "The Princess of Coin", "Ploa Tus", "novel"), unreadCount: 2, totalChapters: 31 },
];

export function sampleNovelChapter(path: string): string | null {
  const match = /^\/novel\/(novel-\d+)\/(\d+)$/.exec(path);
  if (!match) return null;
  const work = MOCK_NOVELS.find((novel) => novel.id === match[1]);
  if (!work || Number(match[2]) >= work.totalChapters) return null;
  return [
    "The ferry had stopped running in October. Still, every morning, someone set a fresh timetable under the glass.",
    "I was waiting there when the first light reached the other bank. From this distance the houses looked like folded letters, each with a red stamp for a door.",
    "An old woman climbed the steps beside me. She carried a small brass bell and two paper tickets.",
    "“I thought you might come,” she said, holding one out. Across the river, a door opened.",
  ].map((paragraph) => "<p>" + paragraph + "</p>").join("");
}

export const MOCK_BOOKS = [
  { id: "book-1", ...sampleWork("book-1", "The Silent Lantern", "Yoko Oima", "book"), format: "epub", progress: 0.42 },
  { id: "book-2", ...sampleWork("book-2", "A Ledger of Names", "Tsugu Oba", "book"), format: "pdf", progress: 0.15 },
  { id: "book-3", ...sampleWork("book-3", "Letters to Nobody", "Tomo Oda", "book"), format: "epub", progress: 0.88 },
  { id: "book-4", ...sampleWork("book-4", "The Moon Court", "Aki Saka", "book"), format: "pdf", progress: 0.0 },
  { id: "book-5", ...sampleWork("book-5", "Offside Blue", "Mune Kane", "book"), format: "epub", progress: 0.65 },
  { id: "book-6", ...sampleWork("book-6", "Volley at Dusk", "Haru Furu", "book"), format: "epub", progress: 1.0 },
  { id: "book-7", ...sampleWork("book-7", "Kaiju Season", "Nao Matsu", "book"), format: "pdf", progress: 0.27 },
  { id: "book-8", ...sampleWork("book-8", "The Retired Courier", "Yuto Suzu", "book"), format: "epub", progress: 0.51 },
];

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

export const MOCK_PAGE_COUNT = 12;

export function mockChapter(mangaId: number, chapterNumber: number) {
  return {
    id: mangaId * 1000 + chapterNumber,
    mangaId,
    chapterNumber,
    name: chapterTitles[(chapterNumber - 1) % chapterTitles.length],
    pageCount: MOCK_PAGE_COUNT,
  };
}

function queuedChapter(mangaId: number, chapterNumber: number) {
  const manga = MOCK_MANGAS.find((work) => work.id === mangaId);
  if (!manga) throw new Error(`Missing download fixture for manga ${mangaId}`);
  const chapter = mockChapter(mangaId, chapterNumber);
  return {
    ...chapter,
    name: `Chapter ${chapterNumber}: ${chapter.name}`,
    manga: { id: mangaId, title: manga.title, thumbnailUrl: manga.thumbnailUrl },
  };
}

export const MOCK_DOWNLOAD_QUEUE: DownloadQueueItem[] = [
  {
    chapter: queuedChapter(101, 45),
    state: "DOWNLOADING",
    progress: 0.64,
  },
  {
    chapter: queuedChapter(101, 46),
    state: "QUEUED",
    progress: 0,
  },
  {
    chapter: queuedChapter(103, 53),
    state: "ERROR",
    progress: 0.2,
  },
  {
    chapter: queuedChapter(101, 44),
    state: "FINISHED",
    progress: 1,
  },
  {
    chapter: queuedChapter(106, 35),
    state: "FINISHED",
    progress: 1,
  },
  {
    chapter: queuedChapter(104, 17),
    state: "FINISHED",
    progress: 1,
  },
  {
    chapter: queuedChapter(107, 27),
    state: "FINISHED",
    progress: 1,
  },
];

/** A small rounded tile with the source's initial, standing in for an extension icon. */
export function mockSourceIcon(letter: string, background: string, ink = "#ffffff") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${background}"/>`
    + `<text x="32" y="43" font-family="Segoe UI, Arial, sans-serif" font-size="30" font-weight="700" text-anchor="middle" fill="${ink}">${letter}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const MOCK_SOURCES = [
  { id: "mock-source-1", name: "Epigraph Mock Press", displayName: "Epigraph Mock Press", lang: "en", iconUrl: mockSourceIcon("E", "#6d5bd0"), isNsfw: false, supportsLatest: true, pkgName: "eu.kanade.tachiyomi.extension.en.mangadex" },
  { id: "mock-source-2", name: "Northern Folio", displayName: "Northern Folio", lang: "en", iconUrl: mockSourceIcon("N", "#2f7d6d"), isNsfw: false, supportsLatest: true, pkgName: "eu.kanade.tachiyomi.extension.en.asurascans" },
  { id: "mock-source-3", name: "Lanterna Mangás", displayName: "Lanterna Mangás (PT-BR)", lang: "pt-BR", iconUrl: mockSourceIcon("L", "#c2702f"), isNsfw: false, supportsLatest: true, pkgName: "eu.kanade.tachiyomi.extension.pt.lanterna" },
  { id: "mock-source-4", name: "Yoru Shoten", displayName: "Yoru Shoten (JA)", lang: "ja", iconUrl: mockSourceIcon("夜", "#b6435a"), isNsfw: false, supportsLatest: true, pkgName: "eu.kanade.tachiyomi.extension.ja.yorushoten" },
  { id: "mock-source-5", name: "Biblioteca Nocturna", displayName: "Biblioteca Nocturna (ES)", lang: "es", iconUrl: mockSourceIcon("B", "#3c6fb0"), isNsfw: false, supportsLatest: false, pkgName: "eu.kanade.tachiyomi.extension.es.nocturna" },
  { id: "mock-source-6", name: "Dalbit Toon", displayName: "Dalbit Toon (KO)", lang: "ko", iconUrl: mockSourceIcon("달", "#8a5cc4"), isNsfw: false, supportsLatest: true, pkgName: "eu.kanade.tachiyomi.extension.ko.dalbittoon" },
  { id: "mock-source-7", name: "Velvet After Dark", displayName: "Velvet After Dark", lang: "en", iconUrl: mockSourceIcon("V", "#7a2e3b"), isNsfw: true, supportsLatest: true, pkgName: "eu.kanade.tachiyomi.extension.en.velvet" },
];
