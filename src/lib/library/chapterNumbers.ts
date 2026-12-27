/**
 * The chapter totals and dates Suwayomi last gave for each work of a large library, so a read of it only
 * has to ask for the works that changed. A disposable copy: without it the numbers are read again.
 */
export interface ChapterNumbers {
  /** The work these belong to; a restored database can give its id to another one. */
  url: string;
  /** The work's `chaptersLastFetchedAt` when they were read. */
  fetchedAt: number;
  total: number;
  unread: number;
  latestFetched: number;
  latestUploaded: number;
  /** -1 when no chapter was read. */
  lastRead: number;
}

export interface KnownChapterNumbers {
  scope: string;
  /** Chapters read or fetched from here on (epoch seconds) are not in the numbers yet. */
  since: number;
  works: Map<number, ChapterNumbers>;
}

const NUMBERS_KEY = "epigraph-library-chapter-numbers";
const EDITS_KEY = "epigraph-library-chapter-edits";
const VERSION = 1;
/** Past this many edits waiting for a read, all the numbers are read again instead. */
const MAX_NOTED_EDITS = 1_000;

let memory: KnownChapterNumbers | null = null;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadChapterNumbers(scope: string): KnownChapterNumbers | null {
  // Another window drops the stored copy when it can no longer be trusted.
  const raw = storage()?.getItem(NUMBERS_KEY);
  if (!raw) {
    memory = null;
    return null;
  }
  if (memory?.scope === scope) return memory;
  try {
    const stored = JSON.parse(raw);
    if (stored?.version !== VERSION || stored.scope !== scope || !Number.isFinite(stored.since)) return null;
    const works = new Map<number, ChapterNumbers>();
    for (const [id, url, fetchedAt, total, unread, latestFetched, latestUploaded, lastRead] of stored.works) {
      if (![id, fetchedAt, total, unread, latestFetched, latestUploaded, lastRead].every(Number.isFinite)) return null;
      works.set(id, { url: String(url), fetchedAt, total, unread, latestFetched, latestUploaded, lastRead });
    }
    if (works.size === 0) return null;
    memory = { scope, since: stored.since, works };
    return memory;
  } catch {
    return null;
  }
}

export function saveChapterNumbers(numbers: KnownChapterNumbers) {
  memory = numbers;
  try {
    storage()?.setItem(NUMBERS_KEY, JSON.stringify({
      version: VERSION,
      scope: numbers.scope,
      since: numbers.since,
      works: [...numbers.works].map(([id, work]) => [
        id, work.url, work.fetchedAt, work.total, work.unread, work.latestFetched, work.latestUploaded, work.lastRead,
      ]),
    }));
  } catch {
    forgetChapterNumbers();
  }
}

export function forgetChapterNumbers() {
  memory = null;
  try {
    storage()?.removeItem(NUMBERS_KEY);
  } catch { /* Nothing was stored. */ }
}

/** Chapters edited from any window since the last read. Marking one read or unread leaves no date to follow. */
export function notedChapterEdits(): number[] {
  try {
    const stored = JSON.parse(storage()?.getItem(EDITS_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(Number.isInteger) : [];
  } catch {
    return [];
  }
}

export function noteChapterEdits(query: string, variables?: Record<string, unknown>) {
  if (!/\bupdateChapters?\s*\(/.test(query)) return;
  const store = storage();
  if (!store?.getItem(NUMBERS_KEY)) return;
  const ids = [variables?.id, ...(Array.isArray(variables?.ids) ? variables.ids : [])].map(Number).filter(Number.isInteger);
  const noted = new Set([...notedChapterEdits(), ...ids]);
  if (ids.length === 0 || noted.size > MAX_NOTED_EDITS) {
    settleChapterEdits(notedChapterEdits());
    forgetChapterNumbers();
    return;
  }
  try {
    store.setItem(EDITS_KEY, JSON.stringify([...noted]));
  } catch {
    forgetChapterNumbers();
  }
}

/** These edits are in the numbers now; any noted meanwhile stay for the next read. */
export function settleChapterEdits(read: readonly number[]) {
  const done = new Set(read);
  const left = notedChapterEdits().filter((id) => !done.has(id));
  try {
    if (left.length > 0) storage()?.setItem(EDITS_KEY, JSON.stringify(left));
    else storage()?.removeItem(EDITS_KEY);
  } catch { /* Read once more next time. */ }
}
