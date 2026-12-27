import { gql } from "../client";
import { libraryReadsSettled } from "../library/readLibrary";
import { GET_READ_LIBRARY_CHAPTERS, GET_RECENTLY_READ_CHAPTERS } from "../queries";
import type { HistoryEntry } from "../../store/state.svelte";

interface RecentlyReadChapter {
  id: number;
  name: string;
  lastReadAt: string | number | null;
  manga: { id: number; title: string; thumbnailUrl: string | null; inLibrary?: boolean } | null;
}

/** Suwayomi stores lastReadAt in epoch seconds; history entries use milliseconds. */
export function toSyncedHistoryEntries(chapters: RecentlyReadChapter[]): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  for (const chapter of chapters) {
    const seconds = Number(chapter.lastReadAt);
    if (!chapter.manga || !Number.isFinite(seconds) || seconds <= 0) continue;
    entries.push({
      mangaId: chapter.manga.id,
      mangaTitle: chapter.manga.title,
      thumbnailUrl: chapter.manga.thumbnailUrl ?? "",
      chapterId: chapter.id,
      chapterName: chapter.name,
      readAt: seconds * 1000,
    });
  }
  return entries;
}

const RECENT_WEEKS_SECONDS = 21 * 24 * 60 * 60;

async function readChapters(query: string, variables: Record<string, unknown>): Promise<RecentlyReadChapter[]> {
  const data = await gql<{ chapters: { nodes: RecentlyReadChapter[] } }>(query, variables);
  return data.chapters?.nodes ?? [];
}

async function readSyncedComicHistory(limit: number): Promise<HistoryEntry[]> {
  // Suwayomi sorts every chapter that matches, so the last weeks are asked first; they usually fill the list.
  const recent = (await readChapters(GET_RECENTLY_READ_CHAPTERS, {
    first: limit * 2,
    after: String(Math.floor(Date.now() / 1000) - RECENT_WEEKS_SECONDS),
  })).filter((chapter) => chapter.manga?.inLibrary);
  return toSyncedHistoryEntries(
    recent.length >= limit ? recent.slice(0, limit) : await readChapters(GET_READ_LIBRARY_CHAPTERS, { first: limit }),
  );
}

let running: Promise<unknown> | null = null;
let next: Promise<HistoryEntry[]> | null = null;

/** Several parts of the app ask at once: those that ask while one read runs share the one after it. */
export function fetchSyncedComicHistory(limit = 100): Promise<HistoryEntry[]> {
  if (next) return next;
  const read = (running ?? Promise.resolve()).then(libraryReadsSettled).then(() => {
    if (next === read) next = null;
    return readSyncedComicHistory(limit);
  });
  next = read;
  const done = read.catch(() => {}).then(() => {
    if (running === done) running = null;
  });
  running = done;
  return read;
}
