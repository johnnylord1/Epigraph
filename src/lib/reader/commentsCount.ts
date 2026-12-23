import { readerCommentsCount, type ReaderCommentsCount } from "../bridge/readerComments";
import { commentPageUrl, type ReaderCommentsTarget } from "./comments";
import { isDetachedReaderWindow } from "./detachedChannel";

/** The chapter's public page on its site, or null when it has none. A detached reader names the chapter and the
 * main window looks up its page, so there it is always null. */
export async function chapterPageUrl(target: ReaderCommentsTarget): Promise<string | null> {
  if (isDetachedReaderWindow()) return null;
  try {
    return commentPageUrl(await target.resolve());
  } catch {
    return null;
  }
}

/** How many comments the chapter's source reports, or null when it cannot say. Manga and novel chapters both
 * count: the app reads the number from the source's API or from the comment system on the chapter's page, and
 * keeps answers for a few minutes, so turning back to a chapter does not ask again. `url` is the chapter's page
 * from `chapterPageUrl`. */
export async function chapterCommentsCount(target: ReaderCommentsTarget, url: string | null): Promise<ReaderCommentsCount | null> {
  try {
    if (!url && !isDetachedReaderWindow()) return null;
    return await readerCommentsCount({ kind: target.kind, chapterId: target.id, url });
  } catch {
    return null;
  }
}
