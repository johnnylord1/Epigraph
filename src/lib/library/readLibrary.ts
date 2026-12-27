import { store } from "../../store/state.svelte";
import { getServerUrl, gql, LIBRARY_GQL_TIMEOUT_MS } from "../startupClient";
import {
  GET_LIBRARY,
  GET_LIBRARY_CHANGED_CHAPTERS,
  GET_LIBRARY_CHAPTER_NUMBERS,
  GET_LIBRARY_DETAILS,
  GET_LIBRARY_DOWNLOADED,
} from "../startupQueries";
import type { Manga } from "../types";
import {
  loadChapterNumbers,
  notedChapterEdits,
  saveChapterNumbers,
  settleChapterEdits,
  type ChapterNumbers,
  type KnownChapterNumbers,
} from "./chapterNumbers";

/**
 * Reads the library the way Suwayomi answers fastest. Its totals and dates per work make it go through every
 * chapter once per field, seconds for a couple of thousand works, during which nothing else is answered:
 *
 * - up to `WHOLE_LIBRARY_WORKS` works, everything comes in one request;
 * - past that, the works come without those numbers, which are read in small groups, and only for the works
 *   that changed since they were last read. The rest are compared with the server a little later, a group at
 *   a time, and works that turn out different are handed to `onLibraryWorksOutdated`.
 */
export const WHOLE_LIBRARY_WORKS = 200;
const GROUP_WORKS = 100;
const GROUPS_AT_ONCE = 2;
/** After a library update every work reads as fetched; past this many, the later comparison covers them. */
const REFETCHED_WORKS_READ_AT_ONCE = 300;
const COMPARE_DELAY_MS = 8_000;
const COMPARE_PAUSE_MS = 250;
/** Suwayomi reads an empty list of ids as no filter at all. */
const NO_CHAPTERS = [-1];
/** Room for this computer's clock and the server's to differ. */
const CLOCK_MARGIN_SECONDS = 120;

type NumberFields = Pick<Manga,
  "id" | "unreadCount" | "chapters" | "latestFetchedChapter" | "latestUploadedChapter" | "lastReadChapter">;
interface ListedChapter { mangaId: number; isDownloaded: boolean }
interface ChangedChapter extends ListedChapter { id: number; lastReadAt: string | null; fetchedAt: string | null }

const outdatedListeners = new Set<(ids: number[]) => void>();
const comparedScopes = new Set<string>();
let compareTimer: ReturnType<typeof setTimeout> | null = null;

/** Works whose numbers had changed on the server without a trace the quick read could follow. */
export function onLibraryWorksOutdated(listener: (ids: number[]) => void) {
  outdatedListeners.add(listener);
  return () => {
    outdatedListeners.delete(listener);
  };
}

function currentScope() {
  return `${store.runtimeResolvedLocalProfileId ?? "default"}::${getServerUrl()}`;
}

const seconds = (value: unknown) => Math.max(0, Number(value) || 0);

function toNumbers(work: Pick<Manga, "url" | "chaptersLastFetchedAt">, row: NumberFields): ChapterNumbers {
  return {
    url: work.url ?? "",
    fetchedAt: seconds(work.chaptersLastFetchedAt),
    total: row.chapters?.totalCount ?? 0,
    unread: row.unreadCount ?? 0,
    latestFetched: seconds(row.latestFetchedChapter?.fetchedAt),
    latestUploaded: seconds(row.latestUploadedChapter?.uploadDate),
    lastRead: row.lastReadChapter ? seconds(row.lastReadChapter.lastReadAt) : -1,
  };
}

function withNumbers(work: Manga, numbers: ChapterNumbers | undefined, downloadCount: number): Manga {
  if (!numbers) return { ...work, downloadCount };
  return {
    ...work,
    downloadCount,
    unreadCount: numbers.unread,
    chapters: { totalCount: numbers.total },
    latestFetchedChapter: numbers.total > 0 ? { fetchedAt: String(numbers.latestFetched) } : null,
    latestUploadedChapter: numbers.total > 0 ? { uploadDate: String(numbers.latestUploaded) } : null,
    lastReadChapter: numbers.lastRead >= 0 ? { lastReadAt: String(numbers.lastRead) } : null,
  };
}

function sameNumbers(left: ChapterNumbers, right: ChapterNumbers) {
  return left.total === right.total
    && left.unread === right.unread
    && left.latestFetched === right.latestFetched
    && left.latestUploaded === right.latestUploaded
    && left.lastRead === right.lastRead;
}

function groupsOf<T>(items: readonly T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let start = 0; start < items.length; start += size) groups.push(items.slice(start, start + size));
  return groups;
}

async function readNumbers(works: readonly Manga[], signal?: AbortSignal): Promise<Map<number, ChapterNumbers>> {
  const numbers = new Map<number, ChapterNumbers>();
  const groups = groupsOf(works, GROUP_WORKS);
  await Promise.all(Array.from({ length: Math.min(GROUPS_AT_ONCE, groups.length) }, async () => {
    for (let group = groups.shift(); group; group = groups.shift()) {
      const data = await gql<{ mangas: { nodes: NumberFields[] } }>(
        GET_LIBRARY_CHAPTER_NUMBERS,
        { ids: group.map((work) => work.id) },
        signal,
        LIBRARY_GQL_TIMEOUT_MS,
      );
      const rows = new Map(data.mangas.nodes.map((row) => [row.id, row]));
      for (const work of group) {
        const row = rows.get(work.id);
        if (row) numbers.set(work.id, toNumbers(work, row));
      }
    }
  }));
  return numbers;
}

async function readDetails(): Promise<Manga[]> {
  const data = await gql<{ mangas: { nodes: Manga[] } }>(GET_LIBRARY_DETAILS, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS);
  return data.mangas.nodes;
}

async function readChapters<T extends ListedChapter>(query: string, variables?: Record<string, unknown>): Promise<T[]> {
  const data = await gql<{ chapters: { nodes: T[] } }>(query, variables, undefined, LIBRARY_GQL_TIMEOUT_MS);
  return data.chapters.nodes;
}

/** Where the next "what changed since" starts: never ahead of either clock. */
function nextSince(startedAt: number, latestSeen: number) {
  return Math.max(0, Math.min(Math.floor(startedAt / 1000) - CLOCK_MARGIN_SECONDS, latestSeen));
}

function assemble(
  works: readonly Manga[],
  chapters: readonly ListedChapter[],
  numbers: ReadonlyMap<number, ChapterNumbers>,
): Manga[] {
  const downloads = new Map<number, number>();
  for (const { mangaId, isDownloaded } of chapters) {
    if (isDownloaded) downloads.set(mangaId, (downloads.get(mangaId) ?? 0) + 1);
  }
  return works.map((work) => withNumbers(work, numbers.get(work.id), downloads.get(work.id) ?? 0));
}

async function readEverything(scope: string): Promise<Manga[]> {
  const startedAt = Date.now();
  const first = await gql<{ mangas: { totalCount?: number; nodes: Manga[] } }>(
    GET_LIBRARY,
    { first: WHOLE_LIBRARY_WORKS },
    undefined,
    LIBRARY_GQL_TIMEOUT_MS,
  );
  if ((first.mangas.totalCount ?? 0) <= first.mangas.nodes.length) return first.mangas.nodes;

  const edits = notedChapterEdits();
  const [works, downloaded] = await Promise.all([readDetails(), readChapters(GET_LIBRARY_DOWNLOADED)]);
  const numbers = await readNumbers(works);
  if (scope === currentScope()) {
    let latest = 0;
    for (const work of numbers.values()) latest = Math.max(latest, work.latestFetched, work.lastRead);
    saveChapterNumbers({ scope, since: nextSince(startedAt, latest), works: numbers });
    settleChapterEdits(edits);
    comparedScopes.add(scope);
  }
  return assemble(works, downloaded, numbers);
}

async function readChanges(scope: string, known: KnownChapterNumbers): Promise<Manga[]> {
  const startedAt = Date.now();
  const edits = notedChapterEdits();
  const [works, chapters] = await Promise.all([
    readDetails(),
    readChapters<ChangedChapter>(GET_LIBRARY_CHANGED_CHAPTERS, {
      since: String(known.since),
      edited: edits.length > 0 ? edits : NO_CHAPTERS,
    }),
  ]);
  const edited = new Set(edits);
  const changed = new Set<number>();
  let latest = known.since;
  for (const chapter of chapters) {
    const at = Math.max(seconds(chapter.lastReadAt), seconds(chapter.fetchedAt));
    latest = Math.max(latest, at);
    if (at >= known.since || edited.has(chapter.id)) changed.add(chapter.mangaId);
  }

  const outdated: Manga[] = [];
  const refetched: Manga[] = [];
  for (const work of works) {
    const numbers = known.works.get(work.id);
    if (!numbers || numbers.url !== (work.url ?? "") || changed.has(work.id)) outdated.push(work);
    else if (numbers.fetchedAt !== seconds(work.chaptersLastFetchedAt)) refetched.push(work);
  }
  const readNow = refetched.length <= REFETCHED_WORKS_READ_AT_ONCE;
  if (readNow) outdated.push(...refetched);
  else comparedScopes.delete(scope);

  const read = await readNumbers(outdated);
  const numbers = new Map<number, ChapterNumbers>();
  for (const work of works) {
    const latestKnown = read.get(work.id) ?? known.works.get(work.id);
    if (latestKnown) numbers.set(work.id, latestKnown);
  }
  if (scope === currentScope()) {
    saveChapterNumbers({ scope, since: nextSince(startedAt, latest), works: numbers });
    settleChapterEdits(edits);
    scheduleComparison(scope);
  }
  return assemble(works, chapters, numbers);
}

function scheduleComparison(scope: string) {
  if (compareTimer || comparedScopes.has(scope)) return;
  compareTimer = setTimeout(() => {
    compareTimer = null;
    void compareWithServer(scope).catch((error) => {
      console.warn("Could not compare the library's chapter numbers:", error);
    });
  }, COMPARE_DELAY_MS);
}

/** Reads every work's numbers again, unhurried, and reports the works that differ from what was known. */
async function compareWithServer(scope: string) {
  if (scope !== currentScope()) return;
  comparedScopes.add(scope);
  try {
    const ids = [...(loadChapterNumbers(scope)?.works.keys() ?? [])];
    const outdated: number[] = [];
    for (const group of groupsOf(ids, GROUP_WORKS)) {
      const data = await gql<{ mangas: { nodes: Array<NumberFields & Pick<Manga, "url" | "chaptersLastFetchedAt">> } }>(
        GET_LIBRARY_CHAPTER_NUMBERS,
        { ids: group },
        undefined,
        LIBRARY_GQL_TIMEOUT_MS,
      );
      const known = loadChapterNumbers(scope);
      if (scope !== currentScope() || !known) return;
      for (const row of data.mangas.nodes) {
        const before = known.works.get(row.id);
        if (!before) continue;
        const now = toNumbers(row, row);
        if (!sameNumbers(before, now)) outdated.push(row.id);
        known.works.set(row.id, now);
      }
      saveChapterNumbers(known);
      await new Promise((resolve) => setTimeout(resolve, COMPARE_PAUSE_MS));
    }
    if (outdated.length > 0) for (const listener of outdatedListeners) listener(outdated);
  } catch (error) {
    comparedScopes.delete(scope);
    throw error;
  }
}

/** Works read some other way: their numbers are the latest known. */
export function learnLibraryWorks(rows: readonly Manga[]) {
  const known = loadChapterNumbers(currentScope());
  if (!known) return;
  for (const row of rows) if (known.works.has(row.id)) known.works.set(row.id, toNumbers(row, row));
  saveChapterNumbers(known);
}

let reading: Promise<unknown> = Promise.resolve();

/** For reads that can wait: next to another long one, Suwayomi answers the library several times slower. */
export function libraryReadsSettled(): Promise<unknown> {
  return reading;
}

/**
 * Every work in the library as Suwayomi has it now. `exact` reads all numbers again, for when works may have
 * been replaced underneath (a restore).
 */
export function readLibraryWorks({ exact = false } = {}): Promise<Manga[]> {
  const scope = currentScope();
  const known = exact ? null : loadChapterNumbers(scope);
  const read = known ? readChanges(scope, known) : readEverything(scope);
  reading = Promise.allSettled([reading, read]);
  return read;
}
