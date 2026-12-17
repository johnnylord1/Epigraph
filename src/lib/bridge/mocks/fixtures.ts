import type { Category, DownloadQueueItem, Manga } from "../../types";
import { setupCovers } from "../../../components/firstRun/setupCovers";

// Keep the demo catalog offline. Absolute URLs bypass the server's thumbnail prefix.
function sampleWork(key: keyof typeof setupCovers, author: string) {
  const { title, src } = setupCovers[key];
  return { title, author, coverUrl: new URL(src, import.meta.url).href };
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
  { id: 101, ...sampleWork("chainsaw", "Tatsuki Fujimoto"), unread: 4, downloaded: 12, total: 48, categoryIds: [1] },
  { id: 102, ...sampleWork("sololeveling", "Chugong"), unread: 0, downloaded: 24, total: 24, categoryIds: [2] },
  { id: 103, ...sampleWork("hunterxhunter", "Yoshihiro Togashi"), unread: 11, downloaded: 5, total: 63, categoryIds: [1] },
  { id: 104, ...sampleWork("jujutsu", "Gege Akutami"), unread: 2, downloaded: 8, total: 19, categoryIds: [1, 4] },
  { id: 105, ...sampleWork("naruto", "Masashi Kishimoto"), unread: 0, downloaded: 0, total: 35, categoryIds: [3] },
  { id: 106, ...sampleWork("frieren", "Kanehito Yamada"), unread: 7, downloaded: 14, total: 42, categoryIds: [1] },
  { id: 107, ...sampleWork("towerofgod", "SIU"), unread: 1, downloaded: 10, total: 28, categoryIds: [1, 4] },
  { id: 108, ...sampleWork("bleach", "Tite Kubo"), unread: 0, downloaded: 30, total: 30, categoryIds: [2] },
  { id: 109, ...sampleWork("onepiece", "Eiichiro Oda"), unread: 15, downloaded: 0, total: 54, categoryIds: [3] },
  { id: 110, ...sampleWork("bastard", "Carnby Kim"), unread: 3, downloaded: 6, total: 22, categoryIds: [5] },
  { id: 111, ...sampleWork("monster", "Naoki Urasawa"), unread: 0, downloaded: 18, total: 18, categoryIds: [2, 6] },
  { id: 112, ...sampleWork("spyfamily", "Tatsuya Endo"), unread: 9, downloaded: 3, total: 41, categoryIds: [1] },
  { id: 113, ...sampleWork("tokyoghoul", "Sui Ishida"), unread: 0, downloaded: 0, total: 16, categoryIds: [3] },
  { id: 114, ...sampleWork("vinland", "Makoto Yukimura"), unread: 6, downloaded: 20, total: 50, categoryIds: [1] },
  { id: 115, ...sampleWork("vagabond", "Takehiko Inoue"), unread: 0, downloaded: 40, total: 40, categoryIds: [2] },
  { id: 116, ...sampleWork("dandadan", "Yukinobu Tatsu"), unread: 12, downloaded: 0, total: 37, categoryIds: [3] },
  { id: 117, ...sampleWork("sweethome", "Carnby Kim"), unread: 2, downloaded: 11, total: 29, categoryIds: [1, 4] },
  { id: 118, ...sampleWork("neverland", "Kaiu Shirai"), unread: 0, downloaded: 25, total: 25, categoryIds: [2] },
  { id: 119, ...sampleWork("berserk", "Kentaro Miura"), unread: 8, downloaded: 4, total: 33, categoryIds: [5] },
  { id: 120, ...sampleWork("godofhighschool", "Yongje Park"), unread: 0, downloaded: 0, total: 14, categoryIds: [3] },
  { id: 121, ...sampleWork("heroacademia", "Kohei Horikoshi"), unread: 5, downloaded: 9, total: 44, categoryIds: [1, 4] },
  { id: 122, ...sampleWork("aot", "Hajime Isayama"), unread: 0, downloaded: 32, total: 32, categoryIds: [2, 6] },
  { id: 123, ...sampleWork("hellsparadise", "Yuji Kaku"), unread: 19, downloaded: 0, total: 61, categoryIds: [3] },
  { id: 124, ...sampleWork("demonslayer", "Koyoharu Gotouge"), unread: 0, downloaded: 0, total: 21, categoryIds: [3] },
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
const DAY_MS = 86_400_000;
const MOCK_NOW = Date.now();

export const MOCK_MANGAS: Manga[] = COMIC_SPECS.map((spec, index) => ({
  id: spec.id,
  title: spec.title,
  thumbnailUrl: spec.coverUrl,
  inLibrary: true,
  unreadCount: spec.unread,
  downloadCount: spec.downloaded,
  author: spec.author,
  status: spec.unread === 0 ? "COMPLETED" : "ONGOING",
  description: `Mock synopsis for ${spec.title} by ${spec.author}.`,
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
    id: "mock-source-1",
    name: "Epigraph Mock Press",
    lang: "en",
    displayName: "Epigraph Mock Press",
  },
}));

export const MOCK_NOVELS = [
  { id: "novel-1", ...sampleWork("omniscient", "singNsong"), unreadCount: 3, totalChapters: 24 },
  { id: "novel-2", ...sampleWork("estatedev", "BK_Moon"), unreadCount: 0, totalChapters: 18 },
  { id: "novel-3", ...sampleWork("sssclass", "Sinnoa"), unreadCount: 7, totalChapters: 42 },
  { id: "novel-4", ...sampleWork("nanomachine", "Hanjung Wolya"), unreadCount: 1, totalChapters: 15 },
  { id: "novel-5", ...sampleWork("pickmeup", "Hermod"), unreadCount: 12, totalChapters: 36 },
  { id: "novel-6", ...sampleWork("blossomingblade", "Biga"), unreadCount: 0, totalChapters: 20 },
  { id: "novel-7", ...sampleWork("villains", "Gwon Gyeoeul"), unreadCount: 5, totalChapters: 29 },
  { id: "novel-8", ...sampleWork("princess", "Plutus"), unreadCount: 2, totalChapters: 31 },
];

export const MOCK_BOOKS = [
  { id: "book-1", ...sampleWork("silentvoice", "Yoshitoki Oima"), format: "epub", progress: 0.42 },
  { id: "book-2", ...sampleWork("deathnote", "Tsugumi Ohba"), format: "pdf", progress: 0.15 },
  { id: "book-3", ...sampleWork("komi", "Tomohito Oda"), format: "epub", progress: 0.88 },
  { id: "book-4", ...sampleWork("kaguya", "Aka Akasaka"), format: "pdf", progress: 0.0 },
  { id: "book-5", ...sampleWork("bluelock", "Muneyuki Kaneshiro"), format: "epub", progress: 0.65 },
  { id: "book-6", ...sampleWork("haikyu", "Haruichi Furudate"), format: "epub", progress: 1.0 },
  { id: "book-7", ...sampleWork("kaiju8", "Naoya Matsumoto"), format: "pdf", progress: 0.27 },
  { id: "book-8", ...sampleWork("sakamoto", "Yuto Suzuki"), format: "epub", progress: 0.51 },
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
