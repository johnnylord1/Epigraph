<script module lang="ts">
  export type ChapterStatusFilters = {
    unread: boolean;
    downloaded: boolean;
    bookmarked: boolean;
  };

  export const EMPTY_CHAPTER_FILTERS: Readonly<ChapterStatusFilters> = {
    unread: false,
    downloaded: false,
    bookmarked: false,
  };
</script>

<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { CaretDown, SortAscending, SortDescending } from "phosphor-svelte";
  import Switch from "../ui/Switch.svelte";
  import { _ } from "../../lib/i18n/runtime";

  let {
    direction,
    dateSort = false,
    dateLabel,
    sourceActive = false,
    filters,
    options,
    onDirection,
    onDateSort,
    onFilter,
    onReset,
  }: {
    direction: "asc" | "desc";
    dateSort?: boolean;
    dateLabel: string;
    sourceActive?: boolean;
    filters: Readonly<ChapterStatusFilters>;
    options?: Snippet;
    onDirection: (direction: "asc" | "desc") => void;
    onDateSort: () => void;
    onFilter: (filter: keyof ChapterStatusFilters, checked: boolean) => void;
    onReset: () => void;
  } = $props();

  const listId = $props.id();
  let open = $state(false);
  let root: HTMLDivElement;
  let panel: HTMLDivElement;
  let trigger: HTMLButtonElement;
  const active = $derived(sourceActive || filters.unread || filters.downloaded || filters.bookmarked);
  const statusRows = [
    ["unread", "chapter_list_unread_only"],
    ["downloaded", "chapter_list_downloaded_only"],
    ["bookmarked", "chapter_list_bookmarked_only"],
  ] as const;

  async function toggle() {
    open = !open;
    if (open) {
      await tick();
      panel?.focus();
    }
  }

  function dismissOutside(event: PointerEvent) {
    if (open && event.target instanceof Node && !root.contains(event.target)) open = false;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (!open || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    open = false;
    trigger.focus();
  }
</script>

<svelte:window onpointerdown={dismissOutside} />

<div class="chapter-options" bind:this={root} role="presentation"
  onkeydown={handleKeydown}
  onfocusout={(event) => {
    if (event.relatedTarget instanceof Node && !root.contains(event.relatedTarget)) open = false;
  }}>
  <button class="series-toolbar-btn" class:active={open || active} type="button"
    bind:this={trigger} aria-label={$_("chapter_list_title")} title={$_("chapter_list_title")}
    aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? listId : undefined} onclick={toggle}>
    {#if direction === "asc"}<SortAscending size={14} aria-hidden="true" />{:else}<SortDescending size={14} aria-hidden="true" />{/if}
    <span class="chapter-control-label">{dateSort ? dateLabel : direction === "asc" ? $_("chapter_list_oldest_first") : $_("chapter_list_newest_first")}</span>
    <CaretDown size={11} aria-hidden="true" />
  </button>

  {#if open}
    <div class="chapter-options-panel" bind:this={panel} id={listId} role="dialog" tabindex="-1" aria-label={$_("chapter_list_title")}>
      <header class="chapter-options-head">
        <h3>{$_("chapter_list_title")}</h3>
        <button class="chapter-reset" type="button" onclick={onReset}>{$_("ui_reset")}</button>
      </header>
      <p class="chapter-options-label">{$_("library_sort")}</p>
      <div class="chapter-segments" role="group" aria-label={$_("library_sort")}>
        <button type="button" aria-pressed={!dateSort && direction === "desc"} onclick={() => onDirection("desc")}>{$_("chapter_list_newest")}</button>
        <button type="button" aria-pressed={!dateSort && direction === "asc"} onclick={() => onDirection("asc")}>{$_("chapter_list_oldest")}</button>
        <button type="button" aria-pressed={dateSort} onclick={onDateSort}>{dateLabel}</button>
      </div>
      {@render options?.()}
      {#each statusRows as [key, label] (key)}
        <div class="chapter-filter">
          <span>{$_(label)}</span>
          <Switch label={$_(label)} checked={filters[key]} onchange={(checked) => onFilter(key, checked)} />
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .chapter-options { position: relative; }
  .chapter-options-panel {
    position: absolute;
    z-index: var(--component-detail-series-v3-root-dl-dropdown-z-index);
    top: calc(100% + 8px);
    right: 0;
    width: min(300px, calc(100vw - 32px));
    max-height: min(420px, calc(100dvh - 120px));
    overflow: auto;
    padding: 16px 18px 12px;
    border-radius: var(--ep-radius-layer);
    color: var(--ep-ink-1);
    background: var(--ep-win-hair), var(--ep-win-fill), var(--ep-bg-overlay);
    box-shadow: var(--ep-win-shadow);
  }
  .chapter-options-panel:focus { outline: none; }
  .chapter-options-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
  .chapter-options-head h3 { margin: 0; font-size: 14px; font-weight: 600; }
  .chapter-options-label { margin: 0 0 8px; color: var(--ep-ink-3); font-size: 12px; }
  .chapter-segments { display: flex; gap: 3px; margin-bottom: 12px; padding: 3px; background: var(--ep-hover); border-radius: var(--ep-radius-md); }
  .chapter-segments button, .chapter-reset { border: 0; background: transparent; color: var(--ep-ink-2); font: inherit; font-size: 12px; cursor: default; }
  .chapter-segments button { flex: 1; min-height: 30px; padding: 4px; border-radius: var(--ep-radius-sm); }
  .chapter-segments button[aria-pressed="true"] { color: var(--ep-ink-1); background: var(--ep-pressed); }
  .chapter-reset { min-height: 28px; padding: 0 4px; color: var(--ep-accent); }
  .chapter-segments button:focus-visible, .chapter-reset:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 2px; }
  .chapter-filter { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 38px; font-size: 13px; }
</style>
