import type { Manga } from "../types";
import { translate } from "../i18n/runtime";
import { mangaLibraryTimes } from "./sortTimes";

/** Suwayomi's local source; its works are files on this computer. */
export const LOCAL_COMIC_SOURCE_ID = "0";

export interface ComicSourceOption {
  id: string;
  name: string;
  count: number;
}

export function comicSourceId(manga: Pick<Manga, "sourceId" | "source">): string {
  return String(manga.sourceId ?? manga.source?.id ?? "");
}

/** The source's name as shown to the user; Suwayomi names its own local source only in English. */
export function comicSourceName(source: { id?: string | number | null; displayName?: string | null; name?: string | null } | null | undefined): string {
  if (!source) return "";
  if (String(source.id ?? "") === LOCAL_COMIC_SOURCE_ID) return translate("ui_localSource");
  return source.displayName || source.name || "";
}

/** The name to show for a work's source. Without the extension only its number is known, which says nothing. */
export function comicSourceLabel(manga: Pick<Manga, "source"> | null | undefined): string {
  return comicSourceName(manga?.source) || translate("libraryUpdate.sourceNotInstalled");
}

/** The sources the works come from, the largest first; works with no known source are left out. */
export function comicSourceOptions(mangas: readonly Pick<Manga, "sourceId" | "source">[], localName: string): ComicSourceOption[] {
  const byId = new Map<string, ComicSourceOption>();
  for (const manga of mangas) {
    const id = comicSourceId(manga);
    if (!id) continue;
    const entry = byId.get(id);
    if (entry) entry.count += 1;
    else byId.set(id, { id, name: id === LOCAL_COMIC_SOURCE_ID ? localName : comicSourceLabel(manga), count: 1 });
  }
  return [...byId.values()].sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
}

/** When each work was last read on this computer, from its history. */
export function lastReadByManga(history: readonly { mangaId: number; readAt: number }[]): Map<number, number> {
  const byManga = new Map<number, number>();
  for (const entry of history) byManga.set(entry.mangaId, Math.max(byManga.get(entry.mangaId) ?? 0, entry.readAt));
  return byManga;
}

/**
 * New chapters arrived after the reader last opened the work: it has unread chapters and the newest one was fetched
 * after the last read, here or on any device Suwayomi knows of. A work never opened has nothing "new" yet.
 */
export function comicHasNewChapters(
  manga: Pick<Manga, "unreadCount" | "inLibraryAt" | "chaptersLastFetchedAt" | "latestFetchedChapter" | "latestUploadedChapter" | "lastReadChapter">,
  localLastReadAt = 0,
): boolean {
  if ((manga.unreadCount ?? 0) <= 0) return false;
  const times = mangaLibraryTimes(manga);
  const lastReadAt = Math.max(times.lastReadAt, localLastReadAt);
  return lastReadAt > 0 && times.latestFetchedAt > lastReadAt;
}
