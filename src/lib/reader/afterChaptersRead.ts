import { getServerUrl, gql } from "../client";
import { cleanReadDownloadsOfWork, sweepReadDownloads, type CleanupContext } from "../downloads/readChapterCleanup";
import { updateTrackerProgressAfterRead } from "../tracking/automaticTrackerSettings";
import { store } from "../../store/state.svelte";

const cleanup: CleanupContext = {
  execute: gql,
  getSettings: () => store.settings,
  getBookmarkedChapterIds: (mangaId) => store.bookmarks
    .filter((bookmark) => !bookmark.auto && bookmark.mangaId === mangaId)
    .map((bookmark) => bookmark.chapterId),
  getScope: () => `${getServerUrl()}:${store.runtimeResolvedLocalProfileId ?? "main"}`,
};

/**
 * What follows once the server has saved chapters as read: tell the trackers, then remove downloads
 * the Settings page says to remove. `markedChapterIds` are the ones marked by hand, not read here.
 */
export function afterChaptersRead(mangaId: number, markedChapterIds: number[] = []): void {
  void updateTrackerProgressAfterRead(gql, mangaId, store.settings.trackAutoUpdate);
  void cleanReadDownloadsOfWork(cleanup, mangaId, markedChapterIds);
}

/** Runs when the server connects and every few hours. */
export function sweepReadDownloadsNow(): Promise<void> {
  return sweepReadDownloads(cleanup);
}
