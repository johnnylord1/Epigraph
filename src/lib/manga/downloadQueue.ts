import type { DownloadQueueItem } from "../types";

export function isActiveDownload(item: DownloadQueueItem) {
  return item.state === "QUEUED" || item.state === "DOWNLOADING";
}

/** True when a chapter of the series was downloading and no longer is: it finished or was dropped. */
export function hasSettledSeriesDownload(previous: DownloadQueueItem[], next: DownloadQueueItem[], seriesChapterIds: Set<number>) {
  const stillActive = new Set(next.filter(isActiveDownload).map(item => item.chapter.id));
  return previous.some(item => isActiveDownload(item) && seriesChapterIds.has(item.chapter.id) && !stillActive.has(item.chapter.id));
}

/**
 * Computes the GraphQL download-status polling interval in milliseconds.
 * Returns 0 when idle (no active downloads and not viewing the Downloads page),
 * even while hidden/minimized, so background WebView2 + Suwayomi stay idle.
 */
export function downloadStatusPollIntervalMs(options: {
  onDownloadsPage: boolean;
  pageHidden: boolean;
  activeDownloadCount: number;
}): number {
  if (options.onDownloadsPage) return options.pageHidden ? 30_000 : 2_000;
  if (options.activeDownloadCount > 0) return options.pageHidden ? 30_000 : 12_000;
  return 0;
}
