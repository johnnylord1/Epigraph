import { gql } from "../client";
import { CREATE_CATEGORY, GET_CATEGORIES_WITH_MANGA_IDS, GET_CHAPTERS, GET_MANGA, UPDATE_MANGA_CATEGORIES } from "../queries";
import type { Category, Chapter, Manga } from "../types";

// Server reads and writes for one work outside the library pages (the Browse quick preview):
// its stored details and chapters, and the folders it is filed in.

export async function fetchStoredManga(id: number, signal?: AbortSignal): Promise<Manga | null> {
  const response = await gql<{ manga: Manga }>(GET_MANGA, { id }, signal);
  return response?.manga ?? null;
}

export async function fetchStoredChapters(mangaId: number, signal?: AbortSignal): Promise<Chapter[]> {
  const response = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId }, signal);
  return response?.chapters?.nodes ?? [];
}

export async function fetchFoldersWithMangaIds(): Promise<Category[] | null> {
  const response = await gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_WITH_MANGA_IDS);
  const nodes = response?.categories?.nodes;
  return Array.isArray(nodes) ? nodes : null;
}

export async function setMangaFolders(mangaId: number, addTo: number[], removeFrom: number[]): Promise<void> {
  await gql(UPDATE_MANGA_CATEGORIES, { mangaId, addTo, removeFrom });
}

export async function createFolder(name: string): Promise<Category> {
  const response = await gql<{ createCategory: { category: Category } }>(CREATE_CATEGORY, { name });
  return response.createCategory.category;
}
