import { gql } from "./client";
import { GET_SOURCES } from "./queries";
import type { Manga } from "./types";
import { store } from "../store/state.svelte";

/** A library work whose source this computer does not have, ready to list. */
export interface NotFoundWorkView {
  key: string;
  title: string;
}

/** Suwayomi's own source for files on this computer, which needs no extension. */
const LOCAL_SOURCE_ID = "0";

/** The works of the library whose source is not among the installed ones, by title. */
export function worksWithoutSource(
  works: readonly Pick<Manga, "id" | "title" | "sourceId" | "source">[],
  installedSourceIds: ReadonlySet<string>,
): NotFoundWorkView[] {
  return works
    .filter((work) => {
      const sourceId = work.sourceId ?? work.source?.id;
      return sourceId != null && String(sourceId) !== LOCAL_SOURCE_ID && !installedSourceIds.has(String(sourceId));
    })
    .map((work) => ({ key: String(work.id), title: work.title }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * The works another device synced that wait on this computer for their source. Sync puts every
 * work in the library with its chapters and reading state, installed source or not, so the library
 * itself tells which ones cannot be opened yet. Rejects when Suwayomi does not say what is installed.
 */
export async function loadNotFoundWorks(): Promise<NotFoundWorkView[]> {
  const works = store.libraryMangaSnapshot;
  if (works.length === 0) return [];
  const response = await gql<{ sources: { nodes: { id: string }[] } }>(GET_SOURCES);
  return worksWithoutSource(works, new Set(response.sources.nodes.map((source) => String(source.id))));
}
