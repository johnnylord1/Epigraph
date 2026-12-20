import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const source = readFileSync(resolve(process.cwd(), "src/components/search/SearchPalette.svelte"), "utf8");
const stateSource = readFileSync(resolve(process.cwd(), "src/store/state.svelte.ts"), "utf8");
const portSource = readFileSync(resolve(process.cwd(), "src/styles/nocturne-port.css"), "utf8");
const appSource = readFileSync(resolve(process.cwd(), "src/App.svelte"), "utf8");
const downloadsSource = readFileSync(resolve(process.cwd(), "src/components/pages/Downloads.svelte"), "utf8");
describe("SearchPalette contract", () => {
  test("exposes the keyboard and screen-reader search contract", () => {
    expect(downloadsSource).toContain('role="combobox"');
    expect(downloadsSource).toContain('aria-expanded={store.searchOpen}');
    expect(downloadsSource).toContain('aria-controls="epigraph-search-results"');
    expect(downloadsSource).toContain("aria-activedescendant={store.searchOpen ? store.searchActiveResultId ?? undefined : undefined}");
    expect(source).toContain('role="listbox"');
    expect(source).toContain('role="option"');
    expect(source).toContain('event.key === "ArrowDown"');
    expect(source).toContain('event.key === "ArrowUp"');
    expect(source).toContain('event.key === "Enter"');
    expect(source).toContain('event.key === "Escape"');
    expect(source).toContain("event.stopImmediatePropagation()");
    expect(source).toContain("event.stopPropagation()");
  });

  test("keeps the shared palette free of direct colors and Nocturne internals", () => {
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|linear-gradient\(|radial-gradient\(/i);
    expect(source).not.toContain("--component-");
    expect(source).toContain("var(--ep-win-fill)");
    expect(source).toContain("var(--ep-ink-1)");
  });

  test("restores only a connected opener in the original search context", () => {
    expect(source).toContain("function dismissSearchPalette()");
    expect(source).toContain("store.closeSearchPalette(true)");
    expect(source).toContain("store.closeSearchPalette(false)");
    expect(source).toContain("canRestoreSearchFocus(previousFocus)");
    expect(source).toContain("focusOriginNavPage !== store.navPage");
    expect(source).toContain("focusOriginLibrarySection !== store.librarySection");
    expect(stateSource).toContain("this.closeSearchPalette(false)");
    expect(stateSource).toContain("if (this.searchFocusRestoreInProgress) return");
    expect(stateSource).toContain("restoreSearchFocus(target: HTMLElement)");
    expect(source.indexOf('setNavPage("library")')).toBeLessThan(source.indexOf("setActiveBookId(result.action.bookId)"));
    expect(source.indexOf('setNavPage("library")')).toBeLessThan(source.indexOf("setLibraryFilter(result.action.collectionId)"));
  });

  test("keeps keyboard selection inside internal result scrollers", () => {
    expect(source).toContain("function keepWithinContainer");
    expect(source).toContain("function moveActiveResult");
    expect(source).toContain("container.scrollLeft");
    expect(source).toContain("container.scrollTop");
    expect(source).toContain('".search-palette__results"');
    expect(source).toContain('".search-palette__group-results.is-work-grid"');
    expect(source).not.toContain("activeItem.scrollIntoView");
  });

  test("uses one stable polite region for empty, no-results, and error feedback", () => {
    expect(source).toContain("const liveStatusMessage = $derived.by");
    expect(source).toContain('class="search-palette__live-status"');
    expect(source).toContain('role="status"');
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('aria-atomic="true"');
    expect(source.match(/role="status"/g)).toHaveLength(1);
  });

  test("does not repeat duplicate global queries or publish stale Browse responses", () => {
    const runQuery = source.slice(
      source.indexOf("function runQuery(value: string)"),
      source.indexOf("function keepWithinContainer"),
    );
    expect(runQuery.indexOf("if (queryKey === lastQueryKey) return")).toBeLessThan(
      runQuery.indexOf("activeController?.cancel()"),
    );
    expect(source).toContain("requestId !== browseRequestId");
    expect(source).toContain("browseAbortController?.abort()");
  });

  test("bounds remote work and keeps novel source search in its explicit domain", () => {
    expect(source).toContain("Math.min(6, items.length)");
    expect(source).toContain("8000");
    expect(source).toContain("}, 250)");
    expect(source).toContain("loaded.filter((source) => source.enabled)");
    expect(source).toContain("preferredLanguageSources");
  });

  test("keeps remote source search behind the explicit Browse scope action", () => {
    expect(source).toContain("const browseSearchAction: SearchResult | null = $derived.by");
    expect(source).toContain('id: "action:search-in-browse"');
    expect(source).toContain('if (!query || renderedContext === "browse" || paletteView === "browse") return null');
    expect(source).toContain('paletteView = "browse"');
    expect(source).toContain("void runBrowseSubviewSearch(result.action.query)");
    expect(source).toContain('paletteView === "browse" ? browseDisplayResults : globalDisplayResults');
    expect(source).not.toContain("openSearchKeyword()");
    expect(source).not.toContain("setSearchPrefill(result.action.query)");
    expect(source).not.toContain('from "../../lib/client"');
    expect(source).not.toContain("GET_SOURCES");
    expect(source).toContain("getManagedSourceRuntime");
    expect(source).toContain("runtime.listSources(controller.signal)");
  });

  test("keeps Browse source results in a modal subview with a reversible local state", () => {
    expect(source).toContain('type PaletteView = "global" | "browse"');
    expect(source).toContain("function returnToGlobalSearch()");
    expect(source).toContain('data-browse-source={group.id}');
    expect(source).toContain('data-browse-source-row={group.id}');
    expect(source).toContain('data-browse-result-key={result.id}');
    expect(source).toContain('$_("browse.search.backToGlobal")');
    expect(source).toContain('$_("browse.search.resultsTitle")');
    expect(source).toContain('key === "ArrowLeft"');
    expect(source).toContain('key === "ArrowRight"');
  });

  test("keeps the opener expanded while the palette owns search focus", () => {
    expect(portSource).toContain("body.epigraph-search-engaged .n-topbar .n-search");
    expect(portSource).toContain("width: var(--shell-search-width-focus)");
    expect(portSource).toContain("box-shadow: var(--component-search-shadow-focus)");
    expect(portSource).toContain(".n-search:focus-within");
    expect(portSource).toContain(".n-search:focus-within:not(.is-search-focus-restored)");
    expect(portSource).toContain(".n-search.is-search-focus-restored .n-search__input:focus-visible");
    expect(portSource).toMatch(/is-search-focus-restored[\s\S]*outline: none/);
  });

  test("requires a non-empty query before rendering the palette", () => {
    expect(stateSource).toContain("if (!query.trim()) return");
    expect(stateSource).toContain("searchEngaged:");
    expect(stateSource).toContain("engageSearch()");
    expect(source).toContain("if (!value.trim())");
    expect(source).toContain("dismissSearchPalette()");
    expect(source).toContain('event.key.toLowerCase() === "k"');
    expect(source).toContain("paletteRequested = true");
    expect(appSource).toContain('ensureLazyComponent("searchPalette")');
    expect(appSource).toContain("shellReady || store.searchEngaged");
    // Idle motion only pauses looping decorations, so the palette never freezes mid-entrance.
    expect(appSource).not.toContain('[data-epigraph-motion="idle"] .epigraph-app-shell *:not(');
  });

  test("keeps the Downloads topbar input controlled without a bind-value race", () => {
    expect(downloadsSource).toContain("value={searchQuery}");
    expect(downloadsSource).not.toContain("bind:value={searchQuery}");
  });

  test("renders work results as rows beside a responsive detail preview", () => {
    expect(source).toContain("function isWorkResult");
    expect(source).toContain("class:is-work-grid={group.entries.every(isWorkResult)}");
    expect(source).toContain("class:is-work-card={isWorkResult(result)}");
    expect(source).toContain("grid-template-columns: minmax(0, 1fr) 236px");
    expect(source).toContain("width: 760px");
    expect(source).toContain("width: 600px");
    expect(source).toContain(".search-palette__preview-cover");
    expect(source).toContain("box-shadow: var(--ep-shadow-cover)");
    expect(source).toContain("border-radius: var(--ep-radius-cover)");
    expect(source).toContain("resultWorkSource(result)");
    expect(source).toContain("resultWorkStatus(result)");
    expect(source).toContain("search-palette__result-work-meta");
    expect(source).toContain('title={resultWorkSource(result)}');
    expect(source).toContain('title={resultWorkStatus(result)}');
    expect(source).toContain("width: 22px;");
    expect(source).toContain("color: var(--ep-ink-1)");
  });

  test("lifts the palette with a tokenized scrim and styles the active row and preview actions", () => {
    expect(source).toContain("background: var(--ep-scrim);");
    expect(source).toContain("backdrop-filter: blur(3px);");
    expect(source).toContain(".search-palette__result.is-active {");
    expect(source).toContain("background: var(--ep-accent-soft);");
    expect(source).toContain('class="search-palette__preview-synopsis"');
    expect(source).toContain("-webkit-line-clamp: 4;");
    expect(source).toContain("background: var(--ep-accent);");
    expect(source).toContain("color: var(--ep-on-accent);");
    expect(source).toContain("background: var(--ep-hover);");
    expect(source).toContain("height: 32px;");
    expect(source).toContain("padding: 0 14px;");
    expect(source).toContain("border-radius: var(--ep-radius-md);");
  });

  test("provides command scopes, recent queries, and Browse handoff", () => {
    expect(source).toContain("const SEARCH_SCOPES");
    expect(source).toContain('role="tablist" aria-label={$_("commandPalette_searchScope")}');
    expect(source).toContain('RECENT_SEARCHES_KEY = "epigraph.search.recents.v1"');
    expect(source).toContain('aria-label={$_("commandPalette_recentSearches")}');
    expect(source).toContain("function rememberSearch");
    expect(source).toContain("event.key === \"Enter\" && (event.ctrlKey || event.metaKey) && browseSearchAction");
  });

  test("keeps source states compact and avoids duplicate structured language labels", () => {
    expect(source).toContain("function sourceLabelAlreadyIncludesLanguage");
    expect(source).toContain("lastIndexOf(\"(\")");
    expect(source).toContain("!sourceLabelAlreadyIncludesLanguage(group.label, group.lang)");
    expect(source).toContain("class:is-compact={groupIsCompact}");
    expect(source).toContain("search-palette__source-state is-empty");
    expect(source).toContain('import NocturneState from "../shared/NocturneState.svelte"');
    expect(source).toContain('eyebrow={group.label} title={$_("ui_searchFailed")} body={group.error}');
    expect(source).not.toContain("{:else if group.results.length === 0}");
    expect(source).toContain("border-top: 1px solid var(--ep-line)");
  });

  test("matches loading geometry to the final compact work card", () => {
    expect(source).toContain("search-palette__skeleton-card");
    expect(source).toContain("search-palette__skeleton-cover");
    expect(source).toContain("search-palette__skeleton-copy");
    expect(source).toContain("search-palette__skeleton-title");
    expect(source).toContain("search-palette__skeleton-meta");
    expect(source).toContain("{#each Array(5)");
    expect(source).toContain("width: 22px;");
    expect(source).toContain("height: 33px;");
    expect(source).toContain("background: var(--ep-hover)");
  });

  test("highlights the active result with the accent tint and tracks keyboard navigation", () => {
    expect(source).toContain("let keyboardNavigationStarted = $state(false)");
    expect(source).toContain("keyboardNavigationStarted = true");
    expect(source).toContain("class:is-active={result.id === activeResult()?.id}");
    expect(source).toContain("background: var(--ep-accent-soft)");
  });

  test("keeps hover subordinate to the active keyboard result", () => {
    expect(source).toContain(".search-palette__result:hover {");
    expect(source).toContain("background: var(--ep-hover)");
    expect(source).toContain(".search-palette__result.is-active:hover");
    expect(source).toContain("background: var(--ep-accent-soft)");
  });

  test("uses the search accent for the Browse scope action", () => {
    expect(source).toContain(
      ".search-palette__scope-action .search-palette__result-copy strong",
    );
    expect(source).toContain("color: var(--ep-accent)");
  });

  test("keeps the modal geometry stable while opening Browse results", () => {
    expect(source).toContain("browseStartHeight = paletteRoot?.getBoundingClientRect().height ?? 0");
    expect(source).toContain("class:is-browse-view={paletteView === \"browse\"}");
    expect(source).toContain("class:is-browse-expanded={browseViewExpanded}");
    expect(source).toContain("height: var(--search-palette-start-height)");
    expect(source).toContain("height 200ms var(--ep-ease-out)");
    expect(source).toContain("height: var(--search-palette-max-height)");
    expect(source).toContain("paletteRoot?.getBoundingClientRect()");
    expect(source).toContain("requestAnimationFrame(() => {");
  });

  test("keeps local modal scrollbars visible but visually subordinate", () => {
    expect(source).toContain(".search-palette__results::-webkit-scrollbar");
    expect(source).toContain(".search-palette__group-results.is-work-grid {");
    expect(source).toContain("overflow: visible");
    expect(source).toContain("scrollbar-color: var(--ep-ink-3) transparent");
    expect(source).toContain("background: var(--ep-line)");
    expect(source).toContain("background: var(--ep-ink-3)");
    expect(source).not.toContain("*::-webkit-scrollbar");
  });

  test("reserves the narrow viewport for the shell sidebar and honors reduced motion", () => {
    expect(source).toContain("@media (max-width: 1099px)");
    expect(source).toContain("width: 600px;");
    expect(source).toContain(".search-palette__preview {\n      display: none;");
    expect(source).toContain(".search-palette.is-open {");
    // Reduced motion follows Settings › Appearance › Animations, then the system.
    expect(source).toContain(':global(html[data-epigraph-reduced-motion="true"]) .search-palette-backdrop,');
    expect(source).toContain(':global(html[data-epigraph-reduced-motion="true"]) .search-palette,');
    expect(source).toMatch(/data-epigraph-reduced-motion="true"\]\) \.search-palette__result\.is-work-card \{[^}]*animation: none;[^}]*transition: none;/);
  });

  test("renders a self-contained search field in the palette header", () => {
    expect(source).toMatch(/\.search-palette__input-shell:has\(> input:focus-visible\)\s*\{[^}]*outline: 2px solid var\(--ep-accent\)/);
    expect(source).toContain('class="search-palette__input"');
    expect(source).toContain('placeholder={$_("commandPalette_searchInput")}');
    expect(source).toContain("value={store.searchQuery}");
    expect(source).toContain("oninput={handlePaletteInput}");
    expect(source).toContain("bind:this={paletteInput}");
    expect(source).toContain('aria-label={$_("ui_clearSearch")}');
    expect(source).toContain('aria-label={$_("commandPalette_closeSearch")}');
    expect(source).toContain("search-palette__actions");
  });

  test("keeps the topbar search above the dim even inside isolated Settings", () => {
    expect(portSource).toContain("body.epigraph-search-engaged .epigraph-search-dim-layer");
    expect(portSource).toContain("pointer-events: auto");
    expect(portSource).toContain(".main > .root");
    expect(portSource).toContain("animation-fill-mode: none !important");
    expect(portSource).toContain("body.epigraph-search-engaged .main--settings");
    expect(portSource).toContain("body.epigraph-search-engaged .settings-page");
    expect(portSource).toContain("isolation: auto !important");
    expect(portSource).toContain("z-index: var(--component-topbar-search-z-index) !important");
  });

  test("closes without tearing down results or invalidating the whole palette tree", () => {
    expect(source).toContain("class:is-open={paletteOpen}");
    expect(source).toContain("inert={!paletteOpen}");
    expect(source).toContain("contain: layout paint style");
    expect(source).not.toContain("{#if store.searchOpen}");
    expect(source).not.toContain("visibility: hidden");
    // Clearing the query while open must clear both lists. Closing only cancels work.
    const closeBranch = source.match(/const open = paletteOpen;[\s\S]*?\n    \} else \{\r?\n([\s\S]*?)\n    \}/)?.[1];
    expect(closeBranch).toContain("activeController?.cancel()");
    expect(closeBranch).not.toMatch(/(?:local|remote)Results\s*=\s*\[\]/);
    expect(source).toContain("catalogUnchanged");
    expect(source).toContain("controllerCatalogDependencies");
  });
});
