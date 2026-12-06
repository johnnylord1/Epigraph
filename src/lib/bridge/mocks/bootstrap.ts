import { MOCK_MANGAS } from "./fixtures";

function buildMockReadingSeed() {
  const now = Date.now();
  const hour = 3_600_000;
  const day = 86_400_000;

  const history = [
    {
      mangaId: MOCK_MANGAS[0].id,
      mangaTitle: MOCK_MANGAS[0].title,
      thumbnailUrl: MOCK_MANGAS[0].thumbnailUrl,
      chapterId: MOCK_MANGAS[0].id * 100 + 44,
      chapterName: "Chapter 44 · Night Ledger",
      readAt: now - 25 * 60_000,
    },
    {
      mangaId: MOCK_MANGAS[2].id,
      mangaTitle: MOCK_MANGAS[2].title,
      thumbnailUrl: MOCK_MANGAS[2].thumbnailUrl,
      chapterId: MOCK_MANGAS[2].id * 100 + 52,
      chapterName: "Chapter 52 · Northern Crossing",
      readAt: now - 3 * hour,
    },
    {
      mangaId: MOCK_MANGAS[5].id,
      mangaTitle: MOCK_MANGAS[5].title,
      thumbnailUrl: MOCK_MANGAS[5].thumbnailUrl,
      chapterId: MOCK_MANGAS[5].id * 100 + 35,
      chapterName: "Chapter 35 · Ash & Glass",
      readAt: now - 1 * day - 2 * hour,
    },
    {
      mangaId: MOCK_MANGAS[3].id,
      mangaTitle: MOCK_MANGAS[3].title,
      thumbnailUrl: MOCK_MANGAS[3].thumbnailUrl,
      chapterId: MOCK_MANGAS[3].id * 100 + 17,
      chapterName: "Chapter 17 · Salt Harbor",
      readAt: now - 2 * day,
    },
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
        chapterId: m.id * 100 + c + 1,
        readAt: now - d * day - c * 15 * 60_000,
        minutes: 7,
      });
    }
  }

  return {
    history,
    readLog,
    libraryUpdateNotifications: [
      {
        id: "mock-upd-1",
        kind: "comics",
        mangaId: MOCK_MANGAS[2].id,
        mangaTitle: MOCK_MANGAS[2].title,
        thumbnailUrl: MOCK_MANGAS[2].thumbnailUrl,
        sourceName: "Epigraph Mock Press",
        chapterDelta: 3,
        previousChapterCount: 60,
        nextChapterCount: 63,
        createdAt: now - 14 * 60_000,
        chapterTitles: ["Chapter 63 · White Meridian"],
      },
      {
        id: "mock-upd-2",
        kind: "comics",
        mangaId: MOCK_MANGAS[5].id,
        mangaTitle: MOCK_MANGAS[5].title,
        thumbnailUrl: MOCK_MANGAS[5].thumbnailUrl,
        sourceName: "Northern Folio",
        chapterDelta: 2,
        previousChapterCount: 40,
        nextChapterCount: 42,
        createdAt: now - 2 * hour,
        chapterTitles: ["Chapter 42 · Quiet Harbor"],
      },
    ],
  };
}

if (typeof localStorage !== "undefined") {
  if (!localStorage.getItem("epigraph-store")) {
    localStorage.setItem("epigraph-store", JSON.stringify(buildMockReadingSeed()));
  }
  if (!localStorage.getItem("epigraph-first-run")) {
    localStorage.setItem(
      "epigraph-first-run",
      JSON.stringify({ version: 1, status: "complete", step: "complete", path: "fresh" }),
    );
  }
}

export {};
