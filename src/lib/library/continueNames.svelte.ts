import { SvelteMap } from "svelte/reactivity";
import { gql } from "../client";
import { GET_CONTINUE_CHAPTERS } from "../queries";
import { resumeChapterInReadingOrder, resumeElsewhere, type ResumeCandidate } from "./resumeChapter";

/** The last chapter opened of a work, as history keeps it. */
export interface LastOpened {
  mangaId: number;
  chapterId: number;
}

interface ContinueChapter extends ResumeCandidate {
  mangaId: number;
  name: string;
  sourceOrder: number;
}

const STORAGE_KEY = "epigraph-continue-names";
const NAME_LIMIT = 24;
/** The reader's last page can still be on its way to the server when the page behind it comes back. */
const SETTLED_MS = 1500;

// Kept between visits and runs, so the right name is there before the server answers again.
const names = new SvelteMap<string, string>(storedNames());
const keyOf = (scope: string, entry: LastOpened) => `${scope}|${entry.mangaId}:${entry.chapterId}`;

function storedNames(): [string, string][] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter((entry): entry is [string, string] => Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string")
      : [];
  } catch {
    return [];
  }
}

function storeNames() {
  while (names.size > NAME_LIMIT) names.delete(names.keys().next().value!);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...names]));
  } catch { /* Without room for it, the names are asked for again. */ }
}

/**
 * The chapter to name beside a work whose Continue leads elsewhere than the last opened one, such as after a look
 * far ahead. Null when history already names the right one. `scope` tells one server and profile from another.
 */
export function continueName(scope: string, entry: LastOpened | null | undefined): string | null {
  return entry ? names.get(keyOf(scope, entry)) ?? null : null;
}

/** Asks once for all of `entries`. */
export async function refreshContinueNames(scope: string, entries: readonly LastOpened[]): Promise<void> {
  if (entries.length === 0) return;
  const data = await gql<{ chapters: { nodes: ContinueChapter[] } }>(GET_CONTINUE_CHAPTERS, {
    mangaIds: entries.map((entry) => entry.mangaId),
  });
  let changed = false;
  for (const entry of entries) {
    const chapters = data.chapters.nodes
      .filter((chapter) => chapter.mangaId === entry.mangaId)
      .sort((left, right) => left.sourceOrder - right.sourceOrder);
    const target = resumeChapterInReadingOrder(chapters, entry.chapterId);
    const name = resumeElsewhere(chapters, target, entry.chapterId)?.name;
    const key = keyOf(scope, entry);
    if (names.get(key) === name) continue;
    changed = true;
    if (name) names.set(key, name);
    else names.delete(key);
  }
  if (changed) storeNames();
}

/** Refreshes the names a page shows, now and once the reader's last page is saved. The returned function calls it off. */
export function keepContinueNames(scope: string, entries: readonly LastOpened[]): () => void {
  // A server that is away leaves the names as they were.
  const refresh = () => void refreshContinueNames(scope, entries).catch(() => {});
  refresh();
  const timer = setTimeout(refresh, SETTLED_MS);
  return () => clearTimeout(timer);
}
