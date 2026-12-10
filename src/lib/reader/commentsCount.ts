import { readerCommentsCount, type ReaderCommentsCount } from "../bridge/readerComments";
import { commentPageUrl, type ReaderCommentsTarget } from "./comments";
import { isDetachedReaderWindow } from "./detachedChannel";

/** How many comments the chapter's source reports, or null when it cannot say. The app keeps answers for a few
 * minutes, so turning back to a chapter does not ask again. */
export async function chapterCommentsCount(target: ReaderCommentsTarget): Promise<ReaderCommentsCount | null> {
  // No novel source the app knows reports a count, and resolving a novel's page runs its plugin.
  if (target.kind !== "manga") return null;
  try {
    // A detached reader names the chapter; the main window looks up its page, as it does for opening.
    const detached = isDetachedReaderWindow();
    const url = detached ? null : commentPageUrl(await target.resolve());
    if (!url && !detached) return null;
    return await readerCommentsCount({ kind: target.kind, chapterId: target.id, url });
  } catch {
    return null;
  }
}
