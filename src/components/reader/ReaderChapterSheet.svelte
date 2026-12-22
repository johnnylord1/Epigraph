<script lang="ts" module>
  type ChapterItemId = string | number;

  export type ReaderChapterItem = {
    id: ChapterItemId;
    title: string;
    number?: number | null;
    downloaded?: boolean;
    detail?: string;
    percent?: number;
    current?: boolean;
    read?: boolean;
    level?: 0 | 1 | 2;
  };
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { CaretRight, DownloadSimple, MagnifyingGlass } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";

  type Props = {
    items?: ReaderChapterItem[];
    onselect?: (id: ChapterItemId) => void;
    contents?: boolean;
    footerLabel?: string;
    searchLabel?: string;
    currentLabel?: string;
    emptyLabel?: string;
    /** Lists the newest chapter first, as the head's sort button asks; the items always come oldest first. */
    newestFirst?: boolean;
  };

  let {
    items = [],
    onselect = () => {},
    contents = false,
    footerLabel = "",
    searchLabel = $_("reader_panel_filterChapters"),
    currentLabel = $_("reader_panel_jumpCurrent"),
    emptyLabel = $_("detail_empty_noChapters"),
    newestFirst = false,
  }: Props = $props();

  let query = $state("");
  let list: HTMLDivElement;
  const currentId = $derived(items.find(item => item.current)?.id);
  async function centerCurrent() {
    await tick();
    const row = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || list.scrollHeight <= list.clientHeight || !row.offsetHeight) return;
    const rowsAbove = Math.floor((list.clientHeight / row.offsetHeight - 1) / 2);
    list.scrollTop = row.offsetTop - Math.max(0, rowsAbove) * row.offsetHeight;
  }
  $effect(() => {
    if (currentId != null && !query) void centerCurrent();
  });
  const filteredItems = $derived.by(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const ordered = newestFirst && !contents ? [...items].reverse() : items;
    if (!normalized) return ordered;
    return ordered.filter((item) => `${item.number ?? ""} ${item.title} ${item.detail ?? ""}`.toLocaleLowerCase().includes(normalized));
  });
  /** The number gets its own column unless the title already opens with it ("Chapter 12"). */
  const showNumber = (item: ReaderChapterItem) =>
    item.number != null && item.number >= 0 && !/^(?:chapter|cap[ií]tulo|ch\.?)?\s*\d/i.test(item.title);
</script>

<div class="chapter-sheet-body">
  {#if !contents}
    <div class="chapter-tools">
      <label class="rp-field">
        <MagnifyingGlass size={13} />
        <input type="search" bind:value={query} placeholder={searchLabel} aria-label={searchLabel} />
      </label>
    </div>
  {/if}

  <div class="chapter-list" bind:this={list} class:contents role="group" aria-label={contents ? $_("detail_contents") : searchLabel}>
    {#each filteredItems as item (item.id)}
      <button
        type="button"
        class="chapter-row"
        class:current={item.current}
        class:read={item.read}
        class:numbered={showNumber(item)}
        class:part={contents && !item.level}
        class:level-1={item.level === 1}
        class:level-2={item.level === 2}
        aria-current={item.current ? "true" : undefined}
        onclick={() => onselect(item.id)}
      >
        {#if showNumber(item)}<span class="chapter-number">{item.number}</span>{/if}
        <span class="chapter-title" title={item.title}>{item.title}</span>
        <span class="chapter-meta">
          {#if item.percent !== undefined}
            {Math.round(Math.min(100, Math.max(0, item.percent)))}%
          {:else if item.detail}
            {item.detail}
          {:else if item.downloaded}
            <span class="chapter-downloaded" title={$_("ui_alreadyDownloaded")}><DownloadSimple size={13} /></span>
          {/if}
        </span>
      </button>
    {:else}
      <p class="chapter-empty">{query ? $_("reader_panel_noMatches") : emptyLabel}</p>
    {/each}
  </div>

  {#if items.length}
    <footer class="chapter-sheet-footer">
      {#if currentId != null}
        <button type="button" onclick={() => { query = ""; void centerCurrent(); }}>{currentLabel}<CaretRight size={13} /></button>
      {/if}
      {#if footerLabel}<span>{footerLabel}</span>{/if}
    </footer>
  {/if}
</div>

<style>
  /* reader-panels mockup, chapter inspector: a quiet filter field, rows on a number · title · meta grid, the current
     row marked by an accent bar, and a footer link with its chevron. Every reader shows this one list. */
  .chapter-sheet-body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
  }

  .chapter-tools { flex: none; padding: 8px 18px 4px; }
  .chapter-list {
    position: relative;
    min-height: 0;
    max-height: 340px;
    overflow-y: auto;
    padding: 4px 12px 10px;
    overscroll-behavior: contain;
    scrollbar-width: none;
    -webkit-mask-image: linear-gradient(black 88%, transparent);
    mask-image: linear-gradient(black 88%, transparent);
  }
  .chapter-list::-webkit-scrollbar { display: none; }
  .chapter-list.contents { padding-top: 8px; max-height: 380px; }

  .chapter-row {
    content-visibility: auto;
    contain-intrinsic-block-size: 36px;
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 8px;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    color: var(--ep-ink-1);
    font: inherit;
    font-size: 13px;
    text-align: start;
    cursor: default;
  }
  .chapter-row.numbered { grid-template-columns: 32px minmax(0, 1fr) auto; }
  .chapter-number, .chapter-meta, .chapter-sheet-footer {
    color: var(--ep-ink-3);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .chapter-title { overflow: hidden; color: var(--ep-ink-1); text-overflow: ellipsis; white-space: nowrap; }
  .chapter-meta { display: inline-flex; align-items: center; gap: 5px; }
  .chapter-downloaded { display: inline-flex; color: var(--ep-ok); }
  .chapter-row.read .chapter-title { color: var(--ep-ink-3); }
  .chapter-row:hover .chapter-title, .chapter-row.read:hover .chapter-title { color: var(--ep-accent); }

  /* Contents: no number column; chapters sit under their part */
  .chapter-row.part .chapter-title { font-weight: 500; }
  .chapter-row.part.read .chapter-title { color: var(--ep-ink-2); }
  .chapter-row.level-1 .chapter-title { padding-left: 14px; }
  .chapter-row.level-2 .chapter-title { padding-left: 28px; }

  .chapter-row.current::before {
    content: "";
    position: absolute;
    top: 8px;
    bottom: 8px;
    left: 0;
    width: 2px;
    border-radius: 2px;
    background: var(--ep-accent);
  }
  .current .chapter-number { color: var(--ep-accent); font-weight: 600; }
  .chapter-row.current .chapter-title { color: var(--ep-ink-1); font-weight: 500; }
  .current .chapter-meta { color: var(--ep-accent); font-weight: 500; }
  .chapter-empty { margin: 0; padding: 12px 10px; color: var(--ep-ink-2); font-size: 13px; }

  .chapter-sheet-footer {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    padding: 6px 22px 16px;
  }
  .chapter-sheet-footer span { margin-left: auto; line-height: 16px; }
  .chapter-sheet-footer button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font: inherit;
    font-weight: 500;
    line-height: 18px;
    cursor: default;
    transition: color 140ms var(--ep-ease-out);
  }
  .chapter-sheet-footer button:hover { color: var(--ep-ink-1); }
  .chapter-sheet-body button:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: -2px; }
</style>
