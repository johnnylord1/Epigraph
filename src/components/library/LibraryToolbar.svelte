<script lang="ts">
  import { onMount } from "svelte";
  import { fitVerticalMenu } from "../../lib/ui/fitVerticalMenu";
  import { ArrowsClockwise, CaretDown, CaretUp, Funnel, GridFour, UploadSimple, X } from "phosphor-svelte";
  import type { BooksTypeOptionVM, LibraryDisplaySettings, LibraryToolbarVM } from "../../lib/library/contracts";
  import { _ } from "../../lib/i18n/runtime";
  import BooksTypeSelector from "./BooksTypeSelector.svelte";
  import LibraryDisplayPopover from "./LibraryDisplayPopover.svelte";
  import { disengageSearch, engageSearch, openSearchPalette, setSearchQuery, store } from "../../store/state.svelte";

  type Props = {
    toolbar: LibraryToolbarVM;
    displaySettings: LibraryDisplaySettings;
    sortDefaultMode: string;
    sortDefaultDir: "asc" | "desc";
    filterDefaultValue: string;
    showSearch?: boolean;
    showActions?: boolean;
    bookTypeOptions?: BooksTypeOptionVM[];
    sortLabel?: string;
    filterLabel?: string;
    filterActive?: boolean;
    onSearchChange?: (value: string) => void;
    onSortModeChange?: (mode: string) => void;
    onSortDirToggle?: () => void;
    onFilterChange?: (value: string) => void;
    onBookTypeChange?: (value: BooksTypeOptionVM["id"]) => void;
    onViewModeChange?: (mode: LibraryDisplaySettings["viewMode"]) => void;
    onPreferredColumnsChange?: (value: LibraryDisplaySettings["preferredColumns"]) => void;
    onShowProgressChange?: (value: boolean) => void;
    onShowOutlineChange?: (value: boolean) => void;
    onRefresh?: () => void;
    onStopRefresh?: () => void;
    refreshPending?: boolean;
    refreshLabel?: string;
    refreshPhase?: "idle" | "checking" | "result";
    refreshOutcome?: boolean;
    onImport?: () => void;
    importLabel?: string;
  };

  let {
    toolbar,
    displaySettings = { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: true },
    sortDefaultMode,
    sortDefaultDir,
    filterDefaultValue,
    showSearch = true,
    showActions = true,
    sortLabel = "Sort by",
    filterLabel = "Filter",
    filterActive = false,
    onSearchChange = () => {},
    onSortModeChange = () => {},
    onSortDirToggle = () => {},
    onFilterChange = () => {},
    bookTypeOptions = [],
    onBookTypeChange = () => {},
    onViewModeChange = () => {},
    onPreferredColumnsChange = () => {},
    onShowProgressChange = () => {},
    onShowOutlineChange = () => {},
    onRefresh,
    onStopRefresh,
    refreshPending = false,
    refreshLabel = "",
    refreshPhase = "idle",
    refreshOutcome = false,
    onImport,
    importLabel = "",
  }: Props = $props();

  let sortPanelOpen = $state(false);
  let filterPanelOpen = $state(false);
  let displayPanelOpen = $state(false);
  const effectiveRefreshLabel = $derived(refreshLabel || "Refresh library");
  const currentSortLabel = $derived(toolbar.sortOptions.find((option) => option.id === toolbar.sortMode)?.label ?? sortLabel);

  function openSortPanel() {
    sortPanelOpen = !sortPanelOpen;
    filterPanelOpen = false;
    displayPanelOpen = false;
  }

  function openFilterPanel() {
    filterPanelOpen = !filterPanelOpen;
    sortPanelOpen = false;
    displayPanelOpen = false;
  }

  function openDisplayPanel() {
    displayPanelOpen = !displayPanelOpen;
    sortPanelOpen = false;
    filterPanelOpen = false;
  }

  $effect(() => {
    if (store.searchContext === "library" && toolbar.searchValue !== store.searchQuery) onSearchChange(store.searchQuery);
  });

  onMount(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        sortPanelOpen = false;
        filterPanelOpen = false;
        displayPanelOpen = false;
      }
    }
    function onMouseDown(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (sortPanelOpen && !target.closest(".sort-panel-wrap, .sort-panel")) sortPanelOpen = false;
      if (filterPanelOpen && !target.closest(".filter-panel-wrap, .filter-panel")) filterPanelOpen = false;
      if (displayPanelOpen && !target.closest(".display-panel-wrap, .display-panel")) displayPanelOpen = false;
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown, true);
      document.body.classList.remove("epigraph-library-search-engaged");
    };
  });
</script>

<div class="toolbar" class:toolbar--actions-only={!showSearch && showActions}>
  {#if showSearch}
    <div class="n-search library-search" data-component="search-bar">
      <span class="n-search__icon material-symbols-outlined" aria-hidden="true">search</span>
      <input
        class="n-search__input"
        role="combobox"
        aria-expanded={store.searchOpen}
        aria-controls="epigraph-search-results"
        aria-activedescendant={store.searchOpen ? store.searchActiveResultId ?? undefined : undefined}
        aria-autocomplete="list"
        placeholder={toolbar.searchPlaceholder}
        value={toolbar.searchValue}
        onfocus={engageSearch}
        onclick={engageSearch}
        onblur={disengageSearch}
        oninput={(event) => {
          const value = (event.currentTarget as HTMLInputElement).value;
          setSearchQuery(value);
          onSearchChange(value);
          if (value.trim()) openSearchPalette("library", value);
        }}
      />
    </div>
  {/if}

  {#if showActions}
    <div class="toolbar-cluster">
      {#if onRefresh}
        <button
          type="button"
          class="refresh-button"
          class:refresh-button--running={refreshPending}
          class:refresh-button--success={refreshOutcome}
          title={effectiveRefreshLabel}
          aria-label={effectiveRefreshLabel}
          aria-busy={refreshPending}
          disabled={refreshPending}
          onclick={onRefresh}
        >
          <ArrowsClockwise size={15} weight="regular" class={refreshPending ? "anim-spin" : ""} aria-hidden="true" />
          {#key refreshPhase}<span class:refresh-label--running={refreshPhase === "checking"} class:refresh-label--success={refreshOutcome}>{effectiveRefreshLabel}</span>{/key}
        </button>
        {#if refreshPending && onStopRefresh}
          <button type="button" class="stop-refresh" aria-label="Stop refresh" title="Stop refresh" onclick={onStopRefresh}>
            <X size={13} weight="regular" aria-hidden="true" />
          </button>
        {/if}
      {/if}

      {#if onImport}
        <button type="button" class="add-files" title={importLabel} aria-label={importLabel} onclick={onImport}>
          <UploadSimple size={14} weight="regular" aria-hidden="true" />{importLabel}
        </button>
      {/if}

      <div class="sort-panel-wrap">
        <button type="button" class="sort-label" class:is-active={sortPanelOpen} aria-label="Sort" aria-expanded={sortPanelOpen} onclick={openSortPanel}>
          <span>{currentSortLabel}</span><CaretDown size={12} weight="regular" aria-hidden="true" />
        </button>
        {#if sortPanelOpen}
          <div class="dropdown-panel sort-panel ep-layer" role="menu" {@attach fitVerticalMenu}>
            <p class="ep-pop-title">{sortLabel}</p>
            <div class="ep-pop-list">
              {#each toolbar.sortOptions as option (option.id)}
                <button type="button" class="ep-pop-row" class:is-active={toolbar.sortMode === option.id} role="menuitem" onclick={() => { onSortModeChange(option.id); sortPanelOpen = false; }}>
                  <span>{option.label}</span>
                  {#if toolbar.sortMode === option.id}
                    {#if toolbar.sortDir === "asc"}<CaretUp size={13} weight="bold" />{:else}<CaretDown size={13} weight="bold" />{/if}
                  {/if}
                </button>
              {/each}
            </div>
            <button type="button" class="ep-pop-row ep-pop-dir" role="menuitem" onclick={onSortDirToggle}>
              <span>{toolbar.sortDir === "asc" ? $_("library.sort.ascending") : $_("library.sort.descending")}</span>
              {#if toolbar.sortDir === "asc"}<CaretUp size={13} weight="bold" />{:else}<CaretDown size={13} weight="bold" />{/if}
            </button>
            {#if bookTypeOptions.length}
              <div class="book-type-section"><p class="ep-pop-title">{$_("library.books.type")}</p><BooksTypeSelector options={bookTypeOptions} onSelect={onBookTypeChange} /></div>
            {/if}
          </div>
        {/if}
      </div>

      <div class="filter-panel-wrap">
        <button type="button" class="tool-icon" class:is-active={filterPanelOpen} title="Filter" aria-label="Filter" aria-expanded={filterPanelOpen} aria-pressed={filterActive} onclick={openFilterPanel}>
          <Funnel size={17} weight={filterPanelOpen ? "fill" : "regular"} aria-hidden="true" />
          {#if filterActive}<span class="filter-dot" aria-hidden="true"></span>{/if}
        </button>
        {#if filterPanelOpen}
          <div class="dropdown-panel filter-panel ep-layer" role="menu" {@attach fitVerticalMenu}>
            <p class="ep-pop-title">{filterLabel}</p>
            <div class="ep-pop-list">
              {#each toolbar.filterOptions as option (option.id)}
                <button type="button" class="ep-pop-row" class:is-active={toolbar.filterValue === option.id} role="menuitem" onclick={() => { onFilterChange(option.id); filterPanelOpen = false; }}>
                  <span>{option.label}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>

      <div class="display-panel-wrap">
        <button type="button" class="tool-icon" class:is-active={displayPanelOpen} title="Display" aria-label="Display" aria-expanded={displayPanelOpen} onclick={openDisplayPanel}>
          <GridFour size={17} weight={displayPanelOpen ? "fill" : "regular"} aria-hidden="true" />
        </button>
        {#if displayPanelOpen}
          <div class="dropdown-panel display-panel ep-layer" role="menu" {@attach fitVerticalMenu}>
            <LibraryDisplayPopover settings={displaySettings} panel="all" {onViewModeChange} {onPreferredColumnsChange} {onShowProgressChange} {onShowOutlineChange} />
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .toolbar { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: var(--library-toolbar-gap, 12px); width: 100%; min-width: 0; min-height: var(--library-toolbar-height, calc(44px * var(--component-library-scale))); }
  .toolbar--actions-only { display: flex; justify-content: flex-end; min-height: auto; }
  .library-search { grid-column: 2; justify-self: center; flex-shrink: 0; z-index: var(--component-topbar-search-z-index); }
  /* library.html `.tools`: 30px targets 2px apart; text buttons keep 4px side padding, so the
     row's last icon hangs 9px past the content edge and the glyph lines up with it. */
  .toolbar-cluster { grid-column: 3; justify-self: end; margin-right: -9px; display: inline-flex; align-items: center; height: 30px; gap: 2px; z-index: var(--component-library-header-z-index); }
  .display-panel-wrap, .sort-panel-wrap, .filter-panel-wrap { position: relative; display: inline-flex; align-items: center; }
  .sort-panel-wrap { margin-right: 8px; }
  .tool-icon { position: relative; display: grid; place-items: center; width: 30px; height: 30px; padding: 0; color: var(--ep-ink-2); background: transparent; flex: none; transition: color 120ms var(--ep-ease-out); }
  .tool-icon:hover { color: var(--ep-ink-1); }
  /* library.html `.tools .fw .ib.on`: an open Filter/Display popover lights its icon in accent. */
  .tool-icon.is-active { color: var(--ep-accent); }
  .tool-icon :global(svg) { pointer-events: none; }
  .filter-dot { position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 2px; background: var(--ep-accent); box-shadow: 0 0 0 2px var(--ep-bg-base); }
  .refresh-button, .add-files, .sort-label, .stop-refresh { display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 30px; padding: 0 4px; color: var(--ep-ink-2); background: transparent; font-family: var(--ep-font-ui); font-size: 12.5px; font-weight: 500; line-height: 17px; white-space: nowrap; transition: color 120ms var(--ep-ease-out); }
  /* As the mockup's `.rbtn`: the label fills the 30px height, so the row's baseline (shared with
     the Books/Comics switch) is the label's, not the icon's. */
  .refresh-button { align-items: baseline; line-height: 30px; }
  .refresh-button :global(svg) { align-self: center; }
  .refresh-button:hover:not(:disabled), .add-files:hover, .sort-label:hover { color: var(--ep-ink-1); }
  .refresh-button:disabled { cursor: default; }
  .refresh-button--running { font-variant-numeric: tabular-nums; }
  .refresh-button--success, .refresh-label--success { color: var(--ep-ok); }
  .refresh-button :global(svg), .add-files :global(svg) { flex: none; }
  .refresh-button, .add-files { margin-right: 14px; }
  .refresh-button:has(+ .stop-refresh) { margin-right: 0; }
  .stop-refresh { width: 16px; padding: 0; margin: 0 14px 0 -2px; color: var(--ep-ink-3); }
  .stop-refresh:hover { color: var(--ep-ink-1); }
  .sort-label { gap: 5px; }
  .sort-label.is-active { color: var(--ep-accent); }
  .add-files { gap: 6px; }
  .tool-icon:focus-visible, .sort-label:focus-visible, .refresh-button:focus-visible, .add-files:focus-visible, .stop-refresh:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: var(--ep-radius-sm); }
  .dropdown-panel { position: absolute; top: calc(100% + 8px); right: 0; z-index: var(--component-library-dropdown-z-index); max-width: calc(100vw - 32px); padding: 16px 18px 12px; }
  .sort-panel { width: min(240px, calc(100vw - 32px)); min-width: min(240px, calc(100vw - 32px)); }
  .filter-panel { width: min(288px, calc(100vw - 32px)); min-width: min(288px, calc(100vw - 32px)); }
  .display-panel { width: min(300px, calc(100vw - 32px)); min-width: min(300px, calc(100vw - 32px)); }
  .ep-pop-title { margin: 0 0 8px; font-size: 12px; font-weight: 500; line-height: 16px; color: var(--ep-ink-3); }
  .ep-pop-list { display: flex; flex-direction: column; }
  .ep-pop-row { display: flex; align-items: center; justify-content: space-between; width: 100%; height: 32px; padding: 0; border: 0; background: transparent; color: var(--ep-ink-2); font-family: var(--ep-font-ui); font-size: 13px; text-align: left; transition: color 140ms var(--ep-ease-out); }
  .ep-pop-row:hover { color: var(--ep-ink-1); }
  .ep-pop-row.is-active { color: var(--ep-accent); font-weight: 500; }
  .ep-pop-dir { margin-top: 8px; color: var(--ep-ink-3); }
  .book-type-section { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
  @media (max-width: 520px) { .toolbar, .toolbar--actions-only { justify-content: flex-start; } .toolbar-cluster { justify-self: start; gap: 12px; } }
  @media (prefers-reduced-motion: no-preference) { .refresh-button :global(svg.anim-spin) { animation: refresh-spin 1.1s linear infinite; } @keyframes refresh-spin { to { rotate: 360deg; } } }
</style>
