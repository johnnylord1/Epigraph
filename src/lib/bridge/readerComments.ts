import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "./invoke";
import { isTauri, shouldUseMocks } from "./runtime";

/** What the embedded comments page reports: it loaded, it failed, or the reader pressed Escape inside it. */
export type ReaderCommentsState = "ready" | "failed" | "close";

/** A rectangle in physical pixels, relative to the window's client area. */
export interface ReaderCommentsBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ReaderCommentsOpenRequest {
  sessionId: string;
  kind: "manga" | "novel";
  chapterId: number | string;
  /** The public chapter page. A detached reader sends null: the main window resolves it from the chapter. */
  url: string | null;
  bounds: ReaderCommentsBounds;
  /** Asks sites that follow the system colour scheme to match the reader. */
  dark: boolean;
}

/** What a chapter's source says about its discussion. `more` marks a first page that only shows part of it. */
export interface ReaderCommentsCount {
  total: number;
  more: boolean;
  /** Where the discussion lives when it is not the chapter page (a MangaDex forum thread). */
  page: string | null;
}

export interface ReaderCommentsCountRequest {
  kind: "manga" | "novel";
  chapterId: number | string;
  /** The public chapter page; null from a detached reader, as for opening. */
  url: string | null;
}

interface ReaderCommentsEvent {
  sessionId: string;
  state: ReaderCommentsState;
  host?: string | null;
}

const mocks = () => import("./mocks/readerComments");

/** The comments page is a native child webview, so it exists only in the desktop app (and in the dev mock). */
export function canShowReaderCommentsWebview(): boolean {
  return isTauri() || shouldUseMocks();
}

export async function openReaderComments(request: ReaderCommentsOpenRequest): Promise<boolean> {
  if (shouldUseMocks()) return (await mocks()).mockOpenReaderComments(request);
  return invoke<boolean>("reader_comments_open", { ...request });
}

/** Asks the chapter's source how many comments it has. Null when the source has no count the app knows how to ask. */
export async function readerCommentsCount(request: ReaderCommentsCountRequest): Promise<ReaderCommentsCount | null> {
  if (shouldUseMocks()) return (await mocks()).mockReaderCommentsCount(request);
  if (!isTauri()) return null;
  return invoke<ReaderCommentsCount | null>("reader_comments_count", { ...request });
}

export async function resizeReaderComments(sessionId: string, bounds: ReaderCommentsBounds): Promise<void> {
  if (shouldUseMocks()) return (await mocks()).mockResizeReaderComments(sessionId, bounds);
  await invoke("reader_comments_resize", { sessionId, bounds });
}

export async function focusReaderComments(sessionId: string): Promise<void> {
  if (shouldUseMocks()) return (await mocks()).mockFocusReaderComments(sessionId);
  await invoke("reader_comments_focus", { sessionId });
}

/** `refocus` hands the keyboard back to the reader, for when the page may have held it (the reader closed it). */
export async function closeReaderComments(sessionId: string, refocus = false): Promise<void> {
  if (shouldUseMocks()) return (await mocks()).mockCloseReaderComments(sessionId);
  await invoke("reader_comments_close", { sessionId, refocus });
}

/** `scheduled`: a comments page was still letting go of the sign-in data, so it is removed the next time comments
 * open; until then they open signed out. */
export type ReaderCommentsClearResult = "cleared" | "scheduled";

/** Signs out of every site shown in reader comments (Disqus, Google, the sources' own accounts, Cloudflare checks).
 * Open comment pages close. Only the comments sign-in data is removed, never library, download or app data. */
export async function clearReaderCommentsSignIns(): Promise<ReaderCommentsClearResult> {
  if (shouldUseMocks()) return (await mocks()).mockClearReaderCommentsSignIns();
  if (!isTauri()) return "cleared";
  return invoke<ReaderCommentsClearResult>("reader_comments_clear_sign_ins");
}

/** Follows one comments session. The event is sent to the reader's own webview, so a detached reader hears its
 * page and nobody else's. */
export async function listenReaderComments(
  sessionId: string,
  listener: (state: ReaderCommentsState, host: string | null) => void,
): Promise<() => void> {
  if (shouldUseMocks()) return (await mocks()).mockListenReaderComments(sessionId, listener);
  if (!isTauri()) return () => {};
  return getCurrentWebview().listen<ReaderCommentsEvent>("reader-comments-state", (event) => {
    if (event.payload.sessionId === sessionId) listener(event.payload.state, event.payload.host ?? null);
  });
}
