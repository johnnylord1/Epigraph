import type { Category, DownloadQueueItem, Manga } from "../../types";
import { generateMockCoverDataUri } from "./covers";

const category = (id: number, name: string): Category => ({
  id,
  name,
  order: id,
  default: id === 0,
  includeInUpdate: "UNSET",
  includeInDownload: "UNSET",
});

export const MOCK_CATEGORIES: Category[] = [
  category(0, "Default"),
  category(1, "Reading"),
  category(2, "Completed"),
  category(3, "Plan to Read"),
];

const COMIC_SPECS: Array<{
  id: number;
  title: string;
  author: string;
  unread: number;
  downloaded: number;
  total: number;
  categoryIds: number[];
}> = [
  { id: 101, title: "Ironbound Meridian", author: "K. Vance", unread: 4, downloaded: 12, total: 48, categoryIds: [1] },
  { id: 102, title: "Glass Harbor Chronicles", author: "M. Sato", unread: 0, downloaded: 24, total: 24, categoryIds: [2] },
  { id: 103, title: "The Seventh Cartographer of the Northern Wastes", author: "E. Lindqvist", unread: 11, downloaded: 5, total: 63, categoryIds: [1] },
  { id: 104, title: "Salt & Copper", author: "R. Almeida", unread: 2, downloaded: 8, total: 19, categoryIds: [1] },
  { id: 105, title: "Nightshift at Station Nine", author: "T. Takahashi", unread: 0, downloaded: 0, total: 35, categoryIds: [3] },
  { id: 106, title: "Vespera", author: "L. Moreau", unread: 7, downloaded: 14, total: 42, categoryIds: [1] },
  { id: 107, title: "A Quiet Geometry of Falling Ash and Distant Bells", author: "H. Kurosawa", unread: 1, downloaded: 10, total: 28, categoryIds: [1] },
  { id: 108, title: "Cinderwake", author: "D. Okafor", unread: 0, downloaded: 30, total: 30, categoryIds: [2] },
  { id: 109, title: "Redwood Signal", author: "J. Mercer", unread: 15, downloaded: 0, total: 54, categoryIds: [3] },
  { id: 110, title: "Paper Lanterns Over Oakhaven", author: "S. Lin", unread: 3, downloaded: 6, total: 22, categoryIds: [1] },
  { id: 111, title: "Hollow Kiln", author: "N. Petrov", unread: 0, downloaded: 18, total: 18, categoryIds: [2] },
  { id: 112, title: "Clockwork Alibi", author: "A. Sterling", unread: 9, downloaded: 3, total: 41, categoryIds: [1] },
  { id: 113, title: "The Long Winter of the Silver Foundry", author: "P. Novak", unread: 0, downloaded: 0, total: 16, categoryIds: [3] },
  { id: 114, title: "Driftline", author: "C. Reyes", unread: 6, downloaded: 20, total: 50, categoryIds: [1] },
  { id: 115, title: "Cobalt Orchard", author: "Y. Watanabe", unread: 0, downloaded: 40, total: 40, categoryIds: [2] },
  { id: 116, title: "Bramble & Brass", author: "F. Hale", unread: 12, downloaded: 0, total: 37, categoryIds: [3] },
  { id: 117, title: "Subway to Paleochora", author: "G. Papadopoulos", unread: 2, downloaded: 11, total: 29, categoryIds: [1] },
  { id: 118, title: "Starlight Ledger", author: "B. Chen", unread: 0, downloaded: 25, total: 25, categoryIds: [2] },
  { id: 119, title: "Notes from an Unfinished Archipelago", author: "I. Solberg", unread: 8, downloaded: 4, total: 33, categoryIds: [1] },
  { id: 120, title: "Tin Roof Monsoon", author: "V. Nair", unread: 0, downloaded: 0, total: 14, categoryIds: [3] },
  { id: 121, title: "Kestrel", author: "O. Wright", unread: 5, downloaded: 9, total: 44, categoryIds: [1] },
  { id: 122, title: "Ambergris & Smoke", author: "Z. Al-Mansoor", unread: 0, downloaded: 32, total: 32, categoryIds: [2] },
  { id: 123, title: "The Porcelain Observatory", author: "W. Cho", unread: 19, downloaded: 0, total: 61, categoryIds: [3] },
  { id: 124, title: "Low Tide at Mariner's Point", author: "K. Gallagher", unread: 0, downloaded: 0, total: 21, categoryIds: [3] },
];

export const MOCK_MANGAS: Manga[] = COMIC_SPECS.map((spec) => ({
  id: spec.id,
  title: spec.title,
  thumbnailUrl: generateMockCoverDataUri(spec.id, spec.title, "comic"),
  inLibrary: true,
  unreadCount: spec.unread,
  downloadCount: spec.downloaded,
  author: spec.author,
  artist: spec.author,
  status: spec.unread === 0 ? "COMPLETED" : "ONGOING",
  description: `Mock synopsis for ${spec.title} by ${spec.author}.`,
  genre: ["Drama", "Mystery"],
  chapters: { totalCount: spec.total },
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
  { id: "novel-1", title: "The Quiet Astrolabe", author: "M. Vance", coverUrl: generateMockCoverDataUri("novel-1", "The Quiet Astrolabe", "novel"), unreadCount: 3, totalChapters: 24 },
  { id: "novel-2", title: "Letters to a Lighthouse Keeper", author: "E. Thorne", coverUrl: generateMockCoverDataUri("novel-2", "Letters to a Lighthouse Keeper", "novel"), unreadCount: 0, totalChapters: 18 },
  { id: "novel-3", title: "A Treatise on Clockwork Rain", author: "S. Koyama", coverUrl: generateMockCoverDataUri("novel-3", "A Treatise on Clockwork Rain", "novel"), unreadCount: 7, totalChapters: 42 },
  { id: "novel-4", title: "Harbor of Sunken Bells", author: "R. Delgado", coverUrl: generateMockCoverDataUri("novel-4", "Harbor of Sunken Bells", "novel"), unreadCount: 1, totalChapters: 15 },
  { id: "novel-5", title: "The Glassmakers of Veridia", author: "L. Lindholm", coverUrl: generateMockCoverDataUri("novel-5", "The Glassmakers of Veridia", "novel"), unreadCount: 12, totalChapters: 36 },
  { id: "novel-6", title: "Winter on the Canal", author: "P. Moreau", coverUrl: generateMockCoverDataUri("novel-6", "Winter on the Canal", "novel"), unreadCount: 0, totalChapters: 20 },
  { id: "novel-7", title: "Seven Bridges to Nowhere", author: "A. Okafor", coverUrl: generateMockCoverDataUri("novel-7", "Seven Bridges to Nowhere", "novel"), unreadCount: 5, totalChapters: 29 },
  { id: "novel-8", title: "The Cartographer's Apprentice", author: "J. Mercer", coverUrl: generateMockCoverDataUri("novel-8", "The Cartographer's Apprentice", "novel"), unreadCount: 2, totalChapters: 31 },
];

export const MOCK_BOOKS = [
  { id: "book-1", title: "Elements of Typographic Rhythm", author: "H. Bringhurst", format: "epub", coverUrl: generateMockCoverDataUri("book-1", "Elements of Typographic Rhythm", "book"), progress: 0.42 },
  { id: "book-2", title: "Field Guide to Northern Lichens", author: "A. Lind", format: "pdf", coverUrl: generateMockCoverDataUri("book-2", "Field Guide to Northern Lichens", "book"), progress: 0.15 },
  { id: "book-3", title: "The Architecture of Quiet Rooms", author: "K. Taniguchi", format: "epub", coverUrl: generateMockCoverDataUri("book-3", "The Architecture of Quiet Rooms", "book"), progress: 0.88 },
  { id: "book-4", title: "Practical Celestial Navigation", author: "W. Hayes", format: "pdf", coverUrl: generateMockCoverDataUri("book-4", "Practical Celestial Navigation", "book"), progress: 0.0 },
  { id: "book-5", title: "Essays on Small Press Bookbinding", author: "C. Mercer", format: "epub", coverUrl: generateMockCoverDataUri("book-5", "Essays on Small Press Bookbinding", "book"), progress: 0.65 },
  { id: "book-6", title: "A Brief History of Mechanical Pencils", author: "T. Sato", format: "epub", coverUrl: generateMockCoverDataUri("book-6", "A Brief History of Mechanical Pencils", "book"), progress: 1.0 },
  { id: "book-7", title: "Notes on Coastal Cartography", author: "R. Almeida", format: "pdf", coverUrl: generateMockCoverDataUri("book-7", "Notes on Coastal Cartography", "book"), progress: 0.27 },
  { id: "book-8", title: "The Sound of Falling Snow", author: "N. Petrov", format: "epub", coverUrl: generateMockCoverDataUri("book-8", "The Sound of Falling Snow", "book"), progress: 0.51 },
];

const queuedChapter = (id: number, name: string, mangaId: number, title: string, pageCount: number) => ({
  id,
  name,
  mangaId,
  pageCount,
  manga: { id: mangaId, title, thumbnailUrl: generateMockCoverDataUri(mangaId, title, "comic") },
});

export const MOCK_DOWNLOAD_QUEUE: DownloadQueueItem[] = [
  {
    chapter: queuedChapter(10101, "Chapter 45: The Iron Gate", 101, "Ironbound Meridian", 24),
    state: "DOWNLOADING",
    progress: 0.64,
  },
  {
    chapter: queuedChapter(10102, "Chapter 46: Ash over Harbor", 101, "Ironbound Meridian", 26),
    state: "QUEUED",
    progress: 0,
  },
  {
    chapter: queuedChapter(10301, "Chapter 53: Northern Crossing", 103, "The Seventh Cartographer of the Northern Wastes", 31),
    state: "ERROR",
    progress: 0.2,
  },
  {
    chapter: queuedChapter(10100, "Chapter 44: Night Ledger", 101, "Ironbound Meridian", 24),
    state: "FINISHED",
    progress: 1,
  },
  {
    chapter: queuedChapter(10401, "Chapter 35: Ash & Glass", 104, "Vespera", 22),
    state: "FINISHED",
    progress: 1,
  },
  {
    chapter: queuedChapter(10501, "Chapter 17: Salt Harbor", 105, "Salt & Copper", 20),
    state: "FINISHED",
    progress: 1,
  },
  {
    chapter: queuedChapter(10601, "Chapter 28: Distant Bells", 106, "A Quiet Geometry of Falling Ash and Distant Bells", 28),
    state: "FINISHED",
    progress: 1,
  },
];

export const MOCK_SOURCES = [
  { id: "mock-source-1", name: "Epigraph Mock Press", displayName: "Epigraph Mock Press", lang: "en", iconUrl: "", isNsfw: false, supportsLatest: true },
  { id: "mock-source-2", name: "Northern Folio", displayName: "Northern Folio", lang: "en", iconUrl: "", isNsfw: false, supportsLatest: true },
];
