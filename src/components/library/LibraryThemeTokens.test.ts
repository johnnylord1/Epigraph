import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ACTIVE_LIBRARY_FILES = [
  "src/components/pages/Library.svelte",
  "src/components/library/BooksLibraryBody.svelte",
  "src/components/library/ComicsLibraryBody.svelte",
  "src/components/library/BooksTypeSelector.svelte",
  "src/components/library/LibraryCard.svelte",
  "src/components/library/LibraryCardGrid.svelte",
  "src/components/library/LibraryCollectionsBar.svelte",
  "src/components/library/LibraryDensityRail.svelte",
  "src/components/library/LibraryDisplayPopover.svelte",
  "src/components/library/LibraryConfirmRemovalModal.svelte",
  "src/components/library/LibraryEmptyState.svelte",
  "src/components/library/LibraryFeaturedHero.svelte",
  "src/components/library/LibraryKindSwitch.svelte",
  "src/components/library/LibraryRecentsTimeline.svelte",
  "src/components/library/LibraryRefreshModal.svelte",
  "src/components/library/LibraryHeader.svelte",
  "src/components/library/LibraryShell.svelte",
  "src/components/library/LibraryToolbar.svelte",
  "src/components/library/VirtualLibraryCardGrid.svelte",
] as const;

const TOKEN_SOURCE_FILES = [
  "src/styles/tokens.css",
  "src/styles/nocturne-theme.css",
] as const;

// Shared theme sources still define these tokens, but the redesigned Library no longer consumes them.
const RETAINED_LIBRARY_TOKEN_DEFINITIONS = new Set([
  "--component-library-chip-divider-bg",
  "--component-library-overflow-indicator-active-fg",
  "--component-library-overflow-indicator-fg",
  "--component-library-toolbar-divider",
  "--component-library-popover-switch-bg",
  "--component-library-popover-switch-border",
  "--component-library-popover-switch-blur",
  "--component-library-popover-switch-thumb-bg",
  "--component-library-popover-switch-thumb-shadow",
  "--component-library-popover-switch-selected-fg",
  "--component-library-popover-toggle-bg",
  "--component-library-popover-toggle-knob-bg",
  "--component-library-popover-toggle-on-bg",
  "--component-library-popover-toggle-on-knob-bg",
  "--component-library-fg",
  "--component-library-muted-fg",
  "--component-library-faint-fg",
  "--component-library-popover-toggle-shadow",
  "--component-library-popover-toggle-hover-shadow",
  "--component-library-density-track-bg",
  "--component-library-density-fill-bg",
  "--component-library-density-fill-shadow",
  "--component-library-density-thumb-bg",
  "--component-library-density-thumb-border",
  "--component-library-density-label-fg",
]);

function read(file: string): string {
  return readFileSync(file, "utf8");
}

function stripAllowedAssetPayloads(css: string): string {
  return css.replace(/url\("data:image\/svg\+xml,[^)]+\"\)/g, "url(--asset)");
}

describe("Library theme token contract", () => {
  it("uses the same search glyph contract as the other app topbars", () => {
    const source = read("src/components/library/LibraryToolbar.svelte");

    expect(source).toContain('<span class="n-search__icon material-symbols-outlined" aria-hidden="true">search</span>');
    expect(source).not.toContain("MagnifyingGlass");
  });

  it("keeps active Library components free of direct color functions and Nocturne internals", () => {
    const directColorPattern = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(/i;
    const nocturneInternalPrefix = "--" + "n-";
    const violations = ACTIVE_LIBRARY_FILES.flatMap((file) => {
      const contents = stripAllowedAssetPayloads(read(file));
      return contents
        .split(/\r?\n/)
        .map((line, index) => ({ file, line: index + 1, text: line }))
        .filter(({ text }) => directColorPattern.test(text) || text.includes(nocturneInternalPrefix));
    });

    expect(violations).toEqual([]);
  });

  it("uses a cover-hugging Library cover light and the approved hero proportions", () => {
    const hero = read("src/components/library/LibraryFeaturedHero.svelte");

    expect(hero).toContain("<CoverLight");
    expect(hero).toContain("resolveCoverHue");
    expect(hero).toContain("var(--ep-lit-shadow)");
    expect(hero).toContain("var(--ep-lit-title)");
    expect(hero).toContain("width: 152px;");
    expect(hero).toContain("height: 228px;");
    expect(hero).toContain("gap: 32px;");
    expect(hero).toContain("font-size: 38px;");
    expect(hero).toContain("line-height: 42px;");
    expect(hero).toContain("gap: 22px;");
  });

  it("keeps the display popover on shared track, stop slider, and switch primitives", () => {
    const popover = read("src/components/library/LibraryDisplayPopover.svelte");

    expect(popover).toContain("<SegmentTrack");
    expect(popover).toContain("<StopSlider");
    expect(popover).toContain("<Switch");
    expect(popover).not.toContain("n-mini-switch-thumb");
    expect(popover).not.toContain("n-popover-note");
    expect(popover).not.toMatch(/text-transform:\s*uppercase/);
  });

  it("keeps card covers crisp with an inset edge, a three-pixel progress line, and a bare resume link", () => {
    const card = read("src/components/library/LibraryCard.svelte");

    expect(card).toContain("inset 0 0 0 1px var(--ep-cover-ring)");
    expect(card).toContain("height: 3px;");
    expect(card).toContain("border-radius: var(--ep-radius-cover-progress);");
    expect(card).toContain("var(--ep-shadow-cover)");
    expect(card).toContain("background: linear-gradient(to bottom, var(--ep-scrim), transparent);");
    expect(card).toContain('class="resume-link"');
    expect(card).toContain(".card-shell:hover .resume-link");
  });

  it("consumes every component Library token defined for the milestone", () => {
    const definitions = new Set<string>();
    for (const file of TOKEN_SOURCE_FILES) {
      const contents = read(file);
      for (const match of contents.matchAll(/--component-library-[A-Za-z0-9_-]+\s*:/g)) {
        definitions.add(match[0].slice(0, -1).trim());
      }
    }

    const componentContents = ACTIVE_LIBRARY_FILES.map(read).join("\n");
    const unused = [...definitions].filter((token) => {
      if (RETAINED_LIBRARY_TOKEN_DEFINITIONS.has(token)) return false;
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return !new RegExp(`var\\(${escaped}(?:[,)]|\\s)`).test(componentContents);
    });

    expect(unused).toEqual([]);
  });
});
