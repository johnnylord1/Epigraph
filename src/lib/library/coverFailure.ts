import type { Manga } from "../types";

const failedCoverKeys = new Set<string>();

/** Tells a work's covers apart: Suwayomi serves every one of them at the same address. Empty for a first cover. */
export function libraryCoverVersion(manga: Pick<Manga, "thumbnailUrlLastFetched">): string {
  const fetched = `${manga.thumbnailUrlLastFetched ?? ""}`.trim();
  return Number(fetched) > 0 ? fetched : "";
}

export function createLibraryCoverStateKey(
  manga: Pick<Manga, "id" | "thumbnailUrl" | "thumbnailUrlLastFetched" | "title" | "source">,
  scopeKey = "",
): string {
  const sourceId = typeof manga.source?.id === "string" ? manga.source.id : "";
  return [
    scopeKey,
    manga.id,
    sourceId,
    manga.thumbnailUrl ?? "",
    libraryCoverVersion(manga),
    typeof manga.title === "string" ? manga.title.trim().toLowerCase() : "",
  ].join("::");
}

export function hasLibraryCoverFailed(key: string): boolean {
  return failedCoverKeys.has(key);
}

export function markLibraryCoverFailed(key: string): void {
  failedCoverKeys.add(key);
}

export function clearLibraryCoverFailed(key: string): void {
  failedCoverKeys.delete(key);
}

