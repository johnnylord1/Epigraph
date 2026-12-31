import { SvelteMap } from "svelte/reactivity";
import { gql } from "../client";

const STORAGE_KEY = "epigraph-synopses";
const WORK_LIMIT = 8;
const LENGTH_LIMIT = 700;

const GET_SYNOPSIS = `
  query GetSynopsis($id: Int!) {
    manga(id: $id) {
      id
      description
    }
  }
`;

// The library is read without its synopses, which are long; only the featured work needs one. Kept between runs, so
// it is there when the page draws.
const synopses = new SvelteMap<string, string>(stored());
const keyOf = (scope: string, mangaId: number) => `${scope}|${mangaId}`;

function stored(): [string, string][] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((entry): entry is [string, string] => Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string")
      : [];
  } catch {
    return [];
  }
}

/**
 * A source's synopsis as one plain paragraph: no tags, link addresses or site numbers ("Rank: #24 • Rating: 9.75"), and
 * nothing from a drawn line or the list of other titles on, where the story is over.
 */
export function plainSynopsis(text: string | null | undefined): string {
  return (text ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*(?:-{3,}|_{3,}|\*{3,})\s*(?:\n|$)/)[0]
    .replace(/<br\s*\/?>|<\/p>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .split(/^\W*(?:alternative|associated|other)\s+(?:titles?|names?)\b/im)[0]
    .replace(/^\W*(?:rank|rating|score|bookmarks|views|followers)\s*:.*$/gim, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LENGTH_LIMIT);
}

/** The synopsis of a comic, or "" until it is known. `scope` tells one server and profile from another. */
export function synopsisOf(scope: string, mangaId: number): string {
  return synopses.get(keyOf(scope, mangaId)) ?? "";
}

export async function loadSynopsis(scope: string, mangaId: number): Promise<void> {
  const data = await gql<{ manga: { description?: string | null } | null }>(GET_SYNOPSIS, { id: mangaId });
  const text = plainSynopsis(data.manga?.description);
  const key = keyOf(scope, mangaId);
  if (!text || synopses.get(key) === text) return;
  synopses.delete(key);
  synopses.set(key, text);
  while (synopses.size > WORK_LIMIT) synopses.delete(synopses.keys().next().value!);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...synopses]));
  } catch { /* Without room for it, it is asked for again. */ }
}
