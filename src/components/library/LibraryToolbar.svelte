<script lang="ts">
  import { onMount } from "svelte";
  import { fitVerticalMenu } from "../../lib/ui/fitVerticalMenu";
  import { ArrowsClockwise, CaretDown, MagnifyingGlass, Check, DownloadSimple, FunnelSimple, GridFour, Warning, X } from "phosphor-svelte";
  import type { BooksTypeOptionVM, LibraryDisplaySettings, LibraryToolbarVM } from "../../lib/library/contracts";
  import { LOCAL_COMIC_SOURCE_ID, type ComicSourceOption } from "../../lib/library/comicFilters";
  import { _ } from "../../lib/i18n/runtime";
  import { naturalSortDir, sortOrderLabelKeys } from "../../lib/library/sortOrder";
  import SegmentTrack from "../ui/SegmentTrack.svelte";
  import Switch from "../ui/Switch.svelte";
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
    /** How many works the current filters leave on the wall. */
    filterShownCount?: number;
    downloadedOnly?: boolean;
    onDownloadedOnlyChange?: (value: boolean) => void;
    /** Comics: the sources the works come from; the list shows when there is more than one. */
    sourceOptions?: ComicSourceOption[];
    sourceValue?: string | null;
    onSourceChange?: (value: string | null) => void;
    newChaptersOnly?: boolean;
    onNewChaptersOnlyChange?: (value: boolean) => void;
    onFilterReset?: () => void;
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
    updateIssueCount?: number;
    onReviewIssues?: () => void;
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
    filterShownCount,
    downloadedOnly = false,
    onDownloadedOnlyChange,
    sourceOptions = [],
    sourceValue = null,
    onSourceChange = () => {},
    newChaptersOnly = false,
    onNewChaptersOnlyChange,
    onFilterReset,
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
    updateIssueCount = 0,
    onReviewIssues,
    refreshPhase = "idle",
    refreshOutcome = false,
    onImport,
    importLabel = "",
  }: Props = $props();

  let toolbarActions = $state<HTMLDivElement>();
  let sortPanelOpen = $state(false);
  let filterPanelOpen = $state(false);
  let displayPanelOpen = $state(false);
  const effectiveRefreshLabel = $derived(refreshLabel || "Refresh library");
  // While checking, the count ("96 of 142") is the part to read, so it carries the weight.
  const refreshCountAt = $derived(refreshPhase === "checking" ? effectiveRefreshLabel.search(/\d/) : -1);
  const currentSortLabel = $derived(toolbar.sortOptions.find((option) => option.id === toolbar.sortMode)?.label ?? sortLabel);
  const orderOptions = $derived.by(() => {
    const natural = naturalSortDir(toolbar.sortMode);
    const keys = sortOrderLabelKeys(toolbar.sortMode);
    return [
      { id: natural, label: $_(keys.natural) },
      { id: natural === "asc" ? "desc" : "asc", label: $_(keys.reversed) },
    ];
  });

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
        // Closing unmounts the focused control. Only return focus if it is still in this toolbar's panel.
        const focusedPanel = document.activeElement?.closest(".dropdown-panel");
        if (focusedPanel && toolbarActions?.contains(focusedPanel)) {
          toolbarActions.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus({ preventScroll: true });
        }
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
  const showSources = $derived(!bookTypeOptions.length && sourceOptions.length > 1);
  const sourceTotal = $derived(sourceOptions.reduce((total, option) => total + option.count, 0));
  // A source keeps its hue however the list is sorted or filtered: the hue follows the id, not the row.
  // Ids are hashed in id order and a taken hue moves to the next free one, so up to seven sources never share.
  const SOURCE_HUES = [293, 200, 75, 250, 25, 160, 0] as const;
  const sourceHues = $derived.by(() => {
    const hues = new Map<string, number>();
    const taken = new Set<number>();
    for (const id of sourceOptions.map((option) => option.id).sort()) {
      let hash = 0;
      for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
      let slot = hash % SOURCE_HUES.length;
      for (let tries = 0; tries < SOURCE_HUES.length && taken.has(slot); tries += 1) slot = (slot + 1) % SOURCE_HUES.length;
      taken.add(slot);
      hues.set(id, SOURCE_HUES[slot]);
    }
    return hues;
  });
  // Comics list every publication status; the empty ones only lengthen the menu, so they show only when picked.
  const comicStatusOptions = $derived(
    toolbar.filterOptions.filter((option) => option.count !== 0 || option.id === filterDefaultValue || option.id === toolbar.filterValue),
  );
</script>

{#snippet filterRow(label: string, count: number | undefined, active: boolean, mark: string, pick: () => void, hue?: number)}
  <button type="button" class="ep-pop-row ep-pop-row--filter" class:is-active={active} role="menuitem" onclick={pick}>
    <span class={`ep-pop-mark ep-pop-mark--${mark}`} style:color={hue === undefined ? undefined : `var(--ep-accent-swatch-${hue})`} aria-hidden="true"></span>
    <span class="ep-pop-label">{label}</span>
    {#if count !== undefined}<span class="ep-pop-count">{count}</span>{/if}
  </button>
{/snippet}

<div class="toolbar" class:toolbar--actions-only={!showSearch && showActions}>
  {#if showSearch}
    <div class="n-search library-search" data-component="search-bar">
      <span class="n-search__icon" aria-hidden="true"><MagnifyingGlass size={16} /></span>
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
    <div class="toolbar-cluster" bind:this={toolbarActions}>
      {#if updateIssueCount > 0 && !refreshPending}
        <button type="button" class="update-issues" onclick={onReviewIssues}>
          <Warning size={15} weight="regular" aria-hidden="true" />
          {$_("home_didNotUpdate", { values: { count: updateIssueCount } })}
          <span>{$_("home_review")}</span>
        </button>
      {/if}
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
          {#key refreshPhase}<span class:refresh-label--running={refreshPhase === "checking"} class:refresh-label--success={refreshOutcome}>{#if refreshCountAt > 0}{effectiveRefreshLabel.slice(0, refreshCountAt)}<b>{effectiveRefreshLabel.slice(refreshCountAt)}</b>{:else}{effectiveRefreshLabel}{/if}</span>{/key}
        </button>
        {#if refreshPending && onStopRefresh}
          <button type="button" class="stop-refresh" aria-label={$_("library.toolbar.stopRefresh")} title={$_("library.toolbar.stopRefresh")} onclick={onStopRefresh}>
            <X size={13} weight="regular" aria-hidden="true" />
          </button>
        {/if}
      {/if}

      {#if onImport}
        <button type="button" class="add-files" title={importLabel} aria-label={importLabel} onclick={onImport}>
          <DownloadSimple size={14} weight="regular" aria-hidden="true" /><span>{importLabel}</span>
        </button>
      {/if}

      <div class="sort-panel-wrap">
        <button type="button" class="sort-label" class:is-active={sortPanelOpen} aria-label={$_("library_sort")} aria-expanded={sortPanelOpen} onclick={openSortPanel}>
          <span>{currentSortLabel}</span><CaretDown size={12} weight="regular" aria-hidden="true" />
        </button>
        {#if sortPanelOpen}
          <div class="dropdown-panel sort-panel ep-layer" role="menu" {@attach fitVerticalMenu}>
            <p class="ep-pop-title">{sortLabel}</p>
            <div class="ep-pop-list">
              {#each toolbar.sortOptions as option (option.id)}
                <button type="button" class="ep-pop-row" class:is-active={toolbar.sortMode === option.id} role="menuitem" onclick={() => onSortModeChange(option.id)}>
                  <span class="ep-pop-label">{option.label}</span>
                  {#if toolbar.sortMode === option.id}<Check size={15} weight="regular" aria-hidden="true" />{/if}
                </button>
              {/each}
            </div>
            <div class="ep-pop-sep" aria-hidden="true"></div>
            <p class="ep-pop-title ep-pop-title--order">{$_("library.sort.order")}</p>
            <SegmentTrack
              className="ep-pop-seg"
              ariaLabel={$_("library.sort.order")}
              options={orderOptions}
              value={toolbar.sortDir}
              onchange={(dir) => { if (dir !== toolbar.sortDir) onSortDirToggle(); }}
            />
          </div>
        {/if}
      </div>

      <div class="filter-panel-wrap">
        <button type="button" class="tool-icon" class:is-active={filterPanelOpen} title={$_("library_filter")} aria-label={$_("library_filter")} aria-expanded={filterPanelOpen} aria-pressed={filterActive} onclick={openFilterPanel}>
          <FunnelSimple size={17} weight="regular" aria-hidden="true" />
          {#if filterActive}<span class="filter-dot" aria-hidden="true"></span>{/if}
        </button>
        {#if filterPanelOpen}
          <div class="dropdown-panel filter-panel ep-layer" role="menu" {@attach fitVerticalMenu}>
            <div class="ep-pop-title ep-pop-head">
              <span>{showSources ? $_("ui_source") : filterLabel}</span>
              {#if filterShownCount !== undefined}<em>{$_("library.filter.shown", { count: filterShownCount })}</em>{/if}
              {#if onFilterReset}<button type="button" class="ep-pop-reset" onclick={onFilterReset}>{$_("ui_reset")}</button>{/if}
            </div>
            {#if bookTypeOptions.length}
              <div class="ep-pop-list">
                {#each bookTypeOptions as option (option.id)}
                  {@render filterRow(option.label, option.count, option.active, option.id, () => onBookTypeChange(option.id))}
                {/each}
              </div>
              <p class="ep-pop-title ep-pop-title--status">{$_("library.filter.status")}</p>
              <SegmentTrack
                className="ep-pop-seg"
                ariaLabel={$_("library.filter.status")}
                options={toolbar.filterOptions}
                value={toolbar.filterValue}
                onchange={onFilterChange}
              />
            {:else}
              {#if showSources}
                <div class="ep-pop-list">
                  {@render filterRow($_("ui_allSources"), sourceTotal, sourceValue === null, "all", () => onSourceChange(null))}
                  {#each sourceOptions as option (option.id)}
                    {@render filterRow(option.name, option.count, sourceValue === option.id, option.id === LOCAL_COMIC_SOURCE_ID ? "all" : "source", () => onSourceChange(option.id), option.id === LOCAL_COMIC_SOURCE_ID ? undefined : sourceHues.get(option.id))}
                  {/each}
                </div>
                <p class="ep-pop-title ep-pop-title--status">{$_("library.filter.status")}</p>
              {/if}
              <div class="ep-pop-list">
                {#each comicStatusOptions as option (option.id)}
                  {@render filterRow(option.label, option.count, toolbar.filterValue === option.id, option.id === filterDefaultValue ? "all" : option.id, () => onFilterChange(option.id))}
                {/each}
              </div>
            {/if}
            {#if onDownloadedOnlyChange}
              <div class="ep-pop-sep ep-pop-sep--toggle" aria-hidden="true"></div>
              <div class="ep-pop-toggle">
                <span>{$_("chapter_list_downloaded_only")}</span>
                <Switch checked={downloadedOnly} label={$_("chapter_list_downloaded_only")} onchange={onDownloadedOnlyChange} />
              </div>
            {/if}
            {#if onNewChaptersOnlyChange && !bookTypeOptions.length}
              <div class="ep-pop-toggle">
                <span>{$_("library_filter_hasNew")}</span>
                <Switch checked={newChaptersOnly} label={$_("library_filter_hasNew")} onchange={onNewChaptersOnlyChange} />
              </div>
            {/if}
          </div>
        {/if}
      </div>

      <div class="display-panel-wrap">
        <button type="button" class="tool-icon" class:is-active={displayPanelOpen} title={$_("library_display_title")} aria-label={$_("library_display_title")} aria-expanded={displayPanelOpen} onclick={openDisplayPanel}>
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
  .refresh-button, .add-files, .sort-label, .stop-refresh, .update-issues { display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 30px; padding: 0 4px; color: var(--ep-ink-2); background: transparent; font-family: var(--ep-font-ui); font-size: 12.5px; font-weight: 500; line-height: 17px; white-space: nowrap; transition: color 120ms var(--ep-ease-out); }
  /* As the mockup's `.rbtn`: the label fills the 30px height, so the row's baseline (shared with
     the Books/Comics switch) is the label's, not the icon's. */
  .refresh-button { align-items: baseline; line-height: 30px; }
  .refresh-button :global(svg) { align-self: center; }
  .refresh-button:hover:not(:disabled), .add-files:hover, .sort-label:hover { color: var(--ep-ink-1); }
  .refresh-button:disabled { cursor: default; }
  .refresh-button--running { font-variant-numeric: tabular-nums; }
  .refresh-label--running b { color: var(--ep-ink-1); font-weight: 600; }
  .refresh-button--success, .refresh-label--success { color: var(--ep-ok); }
  .refresh-button :global(svg), .add-files :global(svg) { flex: none; }
  .refresh-button, .add-files, .update-issues { margin-right: 14px; }
  .add-files { margin: 0 10px 0 11px; }
  .update-issues { color: var(--ep-danger); }
  .update-issues span { color: var(--ep-ink-2); }
  .update-issues:hover span { color: var(--ep-ink-1); }
  .refresh-button:has(+ .stop-refresh) { margin-right: 0; }
  .stop-refresh { width: 16px; padding: 0; margin: 0 14px 0 -2px; color: var(--ep-ink-3); }
  .stop-refresh:hover { color: var(--ep-ink-1); }
  .sort-label { gap: 5px; }
  /* library.html `.sortb.on`: the open Sort label reads in ink; only its caret turns, in accent. */
  .sort-label.is-active { color: var(--ep-ink-1); }
  .sort-label :global(svg) { transition: transform 200ms var(--ep-ease-out), color 120ms var(--ep-ease-out); }
  .sort-label.is-active :global(svg) { color: var(--ep-accent); transform: rotate(180deg); }
  .add-files { gap: 6px; }
  .toolbar--actions-only .toolbar-cluster {
    height: auto;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  @container canvas (width < 900px) {
    .toolbar--actions-only .refresh-button:not(.refresh-button--running, .refresh-button--success) span,
    .toolbar--actions-only .add-files span { display: none; }
    .toolbar--actions-only .refresh-button, .toolbar--actions-only .add-files {
      min-width: 30px;
      margin: 0;
    }
  }
  .tool-icon:focus-visible, .sort-label:focus-visible, .refresh-button:focus-visible, .add-files:focus-visible, .update-issues:focus-visible, .stop-refresh:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: var(--ep-radius-sm); }
  .dropdown-panel { position: absolute; top: calc(100% + 10px); right: 0; z-index: var(--component-library-dropdown-z-index); max-width: calc(100vw - 32px); padding: 16px 18px 12px; }
  .sort-panel { width: min(240px, calc(100vw - 32px)); min-width: min(240px, calc(100vw - 32px)); }
  .filter-panel { width: min(288px, calc(100vw - 32px)); min-width: min(288px, calc(100vw - 32px)); }
  .display-panel { width: min(300px, calc(100vw - 32px)); min-width: min(300px, calc(100vw - 32px)); }
  .filter-panel { padding-bottom: 10px; }
  .ep-pop-title { margin: 0 0 8px; font-size: 12px; font-weight: 500; line-height: 18px; color: var(--ep-ink-3); }
  .ep-pop-title--order { margin: 14px 0 8px; }
  .ep-pop-title--status { margin: 14px 0 8px; }
  .ep-pop-head { display: flex; align-items: baseline; gap: 10px; }
  .ep-pop-head em { margin-left: auto; font-style: normal; font-weight: 400; font-variant-numeric: tabular-nums; }
  .ep-pop-reset { padding: 0; background: transparent; color: var(--ep-accent); font-family: var(--ep-font-ui); font-size: 12px; font-weight: 500; line-height: 18px; }
  .ep-pop-list { display: flex; flex-direction: column; }
  .ep-pop-row { display: flex; align-items: center; justify-content: space-between; width: 100%; height: 32px; padding: 0; border: 0; background: transparent; color: var(--ep-ink-2); font-family: var(--ep-font-ui); font-size: 13px; text-align: left; transition: color 140ms var(--ep-ease-out); }
  .ep-pop-row:hover { color: var(--ep-ink-1); }
  .ep-pop-row.is-active { color: var(--ep-accent); font-weight: 500; }
  .ep-pop-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ep-pop-row--filter { justify-content: flex-start; gap: 10px; }
  .ep-pop-count { margin-left: auto; font-size: 12px; font-weight: 400; font-variant-numeric: tabular-nums; color: var(--ep-ink-3); }
  .ep-pop-row.is-active .ep-pop-count { color: var(--ep-accent); }
  /* A dot per choice, as on the shelves; "all" and "from sources" hold many kinds, so theirs is a ring. */
  .ep-pop-mark { display: grid; place-items: center; flex: none; width: 14px; height: 20px; color: var(--ep-ink-3); }
  .ep-pop-mark::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .ep-pop-mark--epub { color: var(--ep-accent-swatch-293); }
  .ep-pop-mark--pdf { color: var(--ep-accent-swatch-25); }
  .ep-pop-mark--all::before, .ep-pop-mark--sources::before { box-sizing: border-box; width: 8px; height: 8px; border: 1.5px solid currentColor; background: transparent; }
  .ep-pop-row.is-active .ep-pop-mark:not(.ep-pop-mark--epub, .ep-pop-mark--pdf) { color: var(--ep-accent); }
  .ep-pop-sep { height: 1px; margin: 16px 0 4px; background: var(--ep-line); }
  .ep-pop-sep--toggle { margin: 16px 0 4px; }
  .ep-pop-toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; font-size: 13px; line-height: 18px; color: var(--ep-ink-1); }
  .dropdown-panel :global(.ep-seg.ep-pop-seg) { gap: 22px; }
  .dropdown-panel :global(.ep-seg.ep-pop-seg .ep-seg__item) { height: 30px; }
  .dropdown-panel :global(.ep-seg.ep-pop-seg .ep-seg__item:hover:not(.is-selected)) { color: var(--ep-ink-2); }
  .dropdown-panel :global(.ep-seg.ep-pop-seg .ep-seg__item::after) { bottom: 1px; }
  @media (max-width: 520px) { .toolbar, .toolbar--actions-only { justify-content: flex-start; } .toolbar-cluster { justify-self: start; gap: 12px; } }
  @media (prefers-reduced-motion: no-preference) { .refresh-button :global(svg.anim-spin) { animation: refresh-spin 1.1s linear infinite; } @keyframes refresh-spin { to { rotate: 360deg; } } }
</style>
