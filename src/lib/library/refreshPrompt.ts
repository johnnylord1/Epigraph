import { normalizeLocalProfileId } from "../localProfiles";

function refreshPromptKey(profileId: string | null | undefined) {
  return `epigraph.library.refresh.ask-before-run.${normalizeLocalProfileId(profileId) ?? "default"}`;
}

export function shouldAskBeforeLibraryRefresh(profileId: string | null | undefined): boolean {
  try {
    return localStorage.getItem(refreshPromptKey(profileId)) !== "never";
  } catch {
    return true;
  }
}

export function setAskBeforeLibraryRefresh(profileId: string | null | undefined, ask: boolean): void {
  try {
    const key = refreshPromptKey(profileId);
    if (ask) localStorage.removeItem(key);
    else localStorage.setItem(key, "never");
  } catch {
    // The default prompt is available when storage is unavailable.
  }
}
