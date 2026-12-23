import type { LibraryRecentId } from "./recents";

/**
 * The recent open on the library wall (sidebar Updates or History), or none. It lasts for the session:
 * a second click on the open recent, its ×, a shelf or the sidebar's Library brings the whole library back.
 */
export const libraryRecent = $state<{ id: LibraryRecentId | null }>({ id: null });

export function openLibraryRecent(id: LibraryRecentId): void {
  libraryRecent.id = id;
}

export function toggleLibraryRecent(id: LibraryRecentId): void {
  libraryRecent.id = libraryRecent.id === id ? null : id;
}

export function closeLibraryRecent(): void {
  libraryRecent.id = null;
}
