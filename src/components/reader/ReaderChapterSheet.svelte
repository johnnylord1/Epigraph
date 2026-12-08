<script lang="ts" module>
  type ChapterItemId = string | number;

  export type ReaderChapterItem = {
    id: ChapterItemId;
    title: string;
    detail?: string;
    percent?: number;
    current?: boolean;
    read?: boolean;
    level?: 0 | 1 | 2;
  };
</script>

<script lang="ts">
  type Props = {
    items?: ReaderChapterItem[];
    onselect?: (id: ChapterItemId) => void;
    oncurrent?: () => void;
    footerLabel?: string;
    searchLabel?: string;
    currentLabel?: string;
    emptyLabel?: string;
  };

  let {
    items = [],
    onselect = () => {},
    oncurrent,
    footerLabel = "",
    searchLabel = "Filter chapters",
    currentLabel = "Jump to current",
    emptyLabel = "No chapters available",
  }: Props = $props();

  let query = $state("");
  const filteredItems = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return items;
    return items.filter((item) => `${item.title} ${item.detail ?? ""}`.toLocaleLowerCase().includes(normalized));
  });
</script>

<div class="chapter-sheet-body">
  <label class="chapter-filter">
    <input type="search" bind:value={query} placeholder={searchLabel} aria-label={searchLabel} />
  </label>

  <div class="chapter-list" role="list" aria-label={searchLabel}>
    {#each filteredItems as item (item.id)}
      <button
        type="button"
        class="chapter-row"
        class:current={item.current}
        class:read={item.read}
        class:indented={!!item.level}
        aria-current={item.current ? "true" : undefined}
        onclick={() => onselect(item.id)}
      >
        <span class="chapter-title">{item.title}</span>
        {#if item.percent !== undefined}
          <span class="chapter-meta">{Math.round(Math.min(100, Math.max(0, item.percent)))}%</span>
        {:else if item.detail}
          <span class="chapter-meta">{item.detail}</span>
        {/if}
      </button>
    {:else}
      <p class="chapter-empty">{query ? "No matching chapters" : emptyLabel}</p>
    {/each}
  </div>

  <footer class="chapter-sheet-footer">
    <span>{footerLabel}</span>
    {#if oncurrent}
      <button type="button" onclick={oncurrent}>{currentLabel}</button>
    {/if}
  </footer>
</div>

<style>
  .chapter-sheet-body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
  }

  .chapter-filter {
    display: block;
    padding: 0 16px 12px;
  }

  .chapter-filter input {
    width: 100%;
    height: 34px;
    border: 0;
    border-bottom: 1px solid var(--reader-line);
    border-radius: var(--component-reader-control-radius);
    outline: 0;
    background: transparent;
    color: var(--reader-text);
    font: inherit;
  }

  .chapter-filter input::placeholder {
    color: var(--reader-faint);
  }

  .chapter-filter input:focus-visible {
    border-color: var(--reader-accent);
    box-shadow: var(--reader-focus-ring);
  }

  .chapter-list {
    min-height: 0;
    flex: 1;
    overflow: auto;
    padding: 0 8px;
    overscroll-behavior: contain;
  }

  .chapter-row {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    width: 100%;
    min-height: 38px;
    padding: 7px 10px;
    border: 0;
    border-left: 2px solid transparent;
    background: transparent;
    color: var(--reader-muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: color var(--component-reader-transition-fast), background var(--component-reader-transition-fast);
  }

  .chapter-row.indented {
    padding-left: 22px;
  }

  .chapter-row:hover,
  .chapter-row:focus-visible {
    outline: 0;
    background: var(--reader-control-hover-bg);
    color: var(--reader-text);
  }

  .chapter-row.current {
    border-left-color: var(--reader-accent);
    color: var(--reader-text);
  }

  .chapter-row.read .chapter-title {
    color: var(--reader-faint);
  }

  .chapter-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chapter-meta {
    flex: none;
    color: var(--reader-faint);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .chapter-empty {
    padding: 18px 10px;
    color: var(--reader-faint);
    text-align: center;
  }

  .chapter-sheet-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 10px 16px 0;
    padding-top: 10px;
    border-top: 1px solid var(--reader-divider);
    color: var(--reader-faint);
    font-size: 11px;
  }

  .chapter-sheet-footer button {
    padding: 4px 0;
    border: 0;
    background: transparent;
    color: var(--reader-accent-bright);
    font: inherit;
    cursor: pointer;
  }

  .chapter-sheet-footer button:focus-visible {
    outline: 0;
    box-shadow: var(--reader-focus-ring);
  }

</style>
