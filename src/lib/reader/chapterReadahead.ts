import { store } from "../../store/state.svelte";
import { getServerUrl, thumbUrl } from "../client";
import { warmResolvedMediaUrl } from "../imageCache";
import { fetchSourceChapterPages } from "../manga/runtime";
import { managedSourceGeneration } from "../manga/runtime/managed";
import { resolvePerformanceSettings } from "../runtimeSettings";
import type { Chapter } from "../types";

/** A page list stands this long: well inside the time sources keep the addresses behind one valid. */
export const PAGE_LIST_REUSE_MS = 5 * 60_000;
const PAGE_LIST_LIMIT = 24;

interface PageList { pages: string[]; at: number }

const pageLists = new Map<string, PageList>();

// Chapter ids belong to one server and profile, and a reset can hand them out again.
const scopedKey = (chapterId: number) =>
  `${getServerUrl()}|${store.runtimeResolvedLocalProfileId ?? ""}|${managedSourceGeneration()}|${chapterId}`;

/**
 * A chapter's page list, from the source or from the last few minutes. Asking the source again takes a round
 * trip to its site, which was most of the wait of opening a chapter. `fresh` asks anyway, for a retry.
 */
export async function readChapterPages(
  input: { chapterId: number; mangaId?: number },
  { fresh = false }: { fresh?: boolean } = {},
): Promise<string[]> {
  const key = scopedKey(input.chapterId);
  const known = pageLists.get(key);
  if (!fresh && known && Date.now() - known.at < PAGE_LIST_REUSE_MS) return [...known.pages];
  pageLists.delete(key);
  const at = Date.now();
  const { fetchChapterPages } = await fetchSourceChapterPages(fresh ? { ...input, fresh } : input);
  const pages = fetchChapterPages.pages;
  if (pages.length) {
    pageLists.set(key, { pages: [...pages], at });
    while (pageLists.size > PAGE_LIST_LIMIT) pageLists.delete(pageLists.keys().next().value!);
  }
  return pages;
}

type ReadaheadChapter = Pick<Chapter, "id" | "isRead" | "isDownloaded"> & { lastPageRead?: number | null };

/** Zero-based page the reader opens the chapter at, by the rules of the reader's own resume. */
function openingPage(chapter: ReadaheadChapter): number {
  const placed = store.bookmarks.filter((bookmark) => bookmark.chapterId === chapter.id);
  const bookmark = placed.find((entry) => entry.auto) ?? placed[0];
  return Math.max((bookmark?.pageNumber ?? 1) - 1, chapter.isRead ? 0 : chapter.lastPageRead ?? 0, 0);
}

// Held so the browser keeps the decoded pages until the reader draws them.
let heldPages: HTMLImageElement[] = [];
let active: number | null = null;
let waiting: ReadaheadChapter | null = null;

function warmPage(url: string) {
  if (store.settings.serverAuthEnabled) {
    void warmResolvedMediaUrl(url).catch(() => {});
    return;
  }
  const image = new Image();
  image.src = url;
  void image.decode?.().catch(() => {});
  heldPages = [...heldPages, image].slice(-4);
}

/**
 * Gets a chapter ready before it is opened: its page list and the page it opens at, so the click finds both here.
 * One chapter at a time and only the latest asked for waits, so moving over a list never floods the source.
 */
export function prepareChapter(chapter: ReadaheadChapter): void {
  // A downloaded chapter opens from disk. Preloading turned off covers this too.
  if (chapter.isDownloaded || resolvePerformanceSettings(store.settings).preloadPages <= 0) return;
  if (active !== null) {
    waiting = active === chapter.id ? null : chapter;
    return;
  }
  active = chapter.id;
  void readChapterPages({ chapterId: chapter.id })
    .then((pages) => {
      const first = Math.min(openingPage(chapter), pages.length - 1);
      for (const page of pages.slice(Math.max(0, first), first + 2)) warmPage(thumbUrl(page));
    })
    // Nobody asked to read it yet: a source that is away says so when the chapter is opened.
    .catch(() => {})
    .finally(() => {
      active = null;
      const next = waiting;
      waiting = null;
      if (next) prepareChapter(next);
    });
}

const PREPARE_RESUME_MS = 1500;

/**
 * Prepares the chapter behind a page's Continue reading, once the page has settled and is still in front.
 * `find` looks up the chapter only then. The returned function calls it off.
 */
export function prepareResumeSoon(find: () => Promise<ReadaheadChapter | null>): () => void {
  let wanted = true;
  const timer = setTimeout(() => {
    if (document.hidden || (store.openDetachedReaderCount > 0 && !document.hasFocus())) return;
    void find()
      .then((chapter) => { if (wanted && chapter) prepareChapter(chapter); })
      .catch(() => {});
  }, PREPARE_RESUME_MS);
  return () => {
    wanted = false;
    clearTimeout(timer);
  };
}

/** Prepares the chapter once interest in it lasted `delayMs`; the returned function calls it off before that. */
export function prepareChapterSoon(chapter: ReadaheadChapter, delayMs: number): () => void {
  const timer = setTimeout(() => prepareChapter(chapter), delayMs);
  return () => clearTimeout(timer);
}
