import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(new URL("../../App.svelte", import.meta.url), "utf8");
const librarySource = readFileSync(new URL("../../components/pages/Library.svelte", import.meta.url), "utf8");

describe("Library warm snapshot reconciliation", () => {
  it("does not let persisted categories bypass the live profile fetch", () => {
    const hydrationStart = appSource.indexOf("setCategories(attachKnownCategoryMembers(");
    const hydrationEnd = appSource.indexOf("setLibraryTrackingSummarySnapshot", hydrationStart);
    const hydration = appSource.slice(hydrationStart, hydrationEnd);

    expect(hydrationStart).toBeGreaterThanOrEqual(0);
    expect(hydrationEnd).toBeGreaterThan(hydrationStart);
    expect(hydration).toContain("setCategories(attachKnownCategoryMembers(");
    expect(hydration).toContain("cache.clear(CACHE_KEYS.CATEGORIES)");
  });

  it("uses the redesigned boxless kind switch and in-wall recents without legacy genre chip pills", () => {
    expect(librarySource).toContain("LibraryKindSwitch");
    expect(librarySource).toContain("libraryRecent");
    expect(librarySource).not.toContain("LibraryRecentsTimeline");
    expect(librarySource).not.toContain("library-genre-chip");
    expect(librarySource).not.toContain('class="chip-divider"');
  });
});
