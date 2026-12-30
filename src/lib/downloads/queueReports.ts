import type { DownloadQueueItem } from "../types";

type Listener = (queue: DownloadQueueItem[], askedAt: number) => void;
let listener: Listener | null = null;

/**
 * Pages that start a download, or look at the queue, hand it to the shell. The shell only watches the queue
 * once it knows something is in it, so without this a download started elsewhere ends unannounced.
 * `askedAt` is when the server was asked: an older answer that arrives late is ignored.
 */
export function reportDownloadQueue(queue: DownloadQueueItem[], askedAt: number) {
  listener?.(queue, askedAt);
}

export function onDownloadQueueReport(next: Listener): () => void {
  listener = next;
  return () => { if (listener === next) listener = null; };
}
