<script lang="ts" generics="Id extends string | number">
  import { Check, MagnifyingGlass } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { rankLinkCandidates, type LinkCandidate } from "../../lib/library/linkCandidates";
  import { fadeWhileClipped } from "../pages/migrationFade";
  import Cover from "../ui/Cover.svelte";
  import Dialog from "../ui/Dialog.svelte";

  interface Props {
    title: string;
    lede: string;
    placeholder: string;
    /** The work being linked: its title fills the search, and likely copies of it lead the list. */
    work: { title: string; author: string | null };
    candidates: LinkCandidate<Id>[];
    linkedIds: readonly Id[];
    loading?: boolean;
    error?: string | null;
    /** What to say when the library has nothing else to link. */
    emptyLabel: string;
    ontoggle: (id: Id) => void;
    onretry?: () => void;
    onclose: () => void;
  }

  let {
    title,
    lede,
    placeholder,
    work,
    candidates,
    linkedIds,
    loading = false,
    error = null,
    emptyLabel,
    ontoggle,
    onretry,
    onclose,
  }: Props = $props();

  // The initial title ranks editions. Editing it switches to an explicit search.
  let typed = $state<string | null>(null);
  let typedOrTitle = $derived(typed ?? work.title);
  // Links made while the window is open do not move their row.
  // svelte-ignore state_referenced_locally
  const linkedAtOpen = new Set(linkedIds);

  const rows = $derived(rankLinkCandidates(work, candidates, typed ?? "", linkedAtOpen));
  const otherWorksStart = $derived(typed === null
    ? rows.findIndex((row) => !linkedAtOpen.has(row.id) && row.likeness === 0)
    : -1);

  function metaOf(row: LinkCandidate<Id>) {
    const parts = [row.source];
    if (row.chapterCount) parts.push(row.chapterCount === 1 ? $_("preview_chapterCountOne") : $_("detail_chapterCount", { count: row.chapterCount }));
    return parts.filter(Boolean).join(" · ");
  }

  function focusField(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
</script>

<Dialog {title} {lede} size="m" {onclose}>
  <label class="search">
    <MagnifyingGlass size={14} aria-hidden="true" />
    <input
      type="search"
      value={typedOrTitle}
      {placeholder}
      aria-label={placeholder}
      autocomplete="off"
      spellcheck="false"
      {@attach focusField}
      oninput={(event) => { typed = event.currentTarget.value; }}
    />
  </label>

  {#if error}
    <p class="note is-error" role="alert">{$_("library_error_title")}</p>
    {#if onretry}<button type="button" class="ep-link ep-link--accent retry" onclick={onretry}>{$_("library_error_retry")}</button>{/if}
  {:else if loading}
    <p class="note" role="status">{$_("ui_loadingLibrary")}</p>
  {:else if rows.length === 0}
    <p class="note" role="status">{candidates.length === 0 ? emptyLabel : $_("detail_link_noMatch")}</p>
  {:else}
    <div class="rows" {@attach fadeWhileClipped}>
      {#each rows as row, index (row.id)}
        {@const linked = linkedIds.includes(row.id)}
        {@const meta = metaOf(row)}
        {#if index === otherWorksStart}
          <h3 class="other-works">{$_("detail_link_otherWorks")}</h3>
        {/if}
        <button type="button" class="row" aria-pressed={linked} onclick={() => ontoggle(row.id)}>
          <span class="cover"><Cover src={row.coverUrl} size="sm" /></span>
          <span class="copy">
            <strong class="ep-trunc">{row.title}</strong>
            <small class="ep-trunc">
              {meta}{#if row.likeness >= 2}{meta ? " · " : ""}<b>{$_(row.likeness === 3 ? "detail_link_sameTitleAuthor" : "detail_link_sameTitle")}</b>{/if}
            </small>
          </span>
          <span class="state">
            {#if linked}<Check size={14} aria-hidden="true" />{$_("detail_link_linked")}{:else}{$_("detail_link_link")}{/if}
          </span>
        </button>
      {/each}
    </div>
  {/if}

  {#snippet footer()}
    <p class="ep-dlg__note" role="status">
      {#if linkedIds.length > 0}<span class="count">{$_("detail_link_count", { count: linkedIds.length })}</span>{:else}{$_("detail_link_none")}{/if}
    </p>
  {/snippet}
</Dialog>

<style>
  .other-works { margin: 12px 0 4px; color: var(--ep-ink-2); font: 500 12px/16px var(--ep-font-ui); }

  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    margin-top: 20px;
    padding: 0 12px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-hover);
    color: var(--ep-ink-3);
  }

  .search:focus-within { box-shadow: 0 0 0 2px var(--ep-accent); }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ep-ink-1);
    font: 400 13px/18px var(--ep-font-ui);
  }

  .search input::-webkit-search-cancel-button { display: none; }

  .rows {
    overflow-y: auto;
    max-height: min(380px, 46vh);
    margin: 12px -32px 0;
    padding: 0 22px;
  }

  .rows:global(.is-clipped) { mask-image: var(--component-migration-list-fade); }

  .row {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    width: 100%;
    padding: 8px 10px;
    border-radius: 10px;
    text-align: left;
    transition: background-color 140ms var(--ep-ease-out);
  }

  .row:hover { background: var(--ep-hover); }
  .row:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: -2px; }

  .cover { width: 34px; height: 51px; }
  .cover :global(.ep-cover) { border-radius: 5px; }

  .copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .copy strong { color: var(--ep-ink-1); font-size: 13px; font-weight: 500; line-height: 18px; }
  .copy small { color: var(--ep-ink-3); font-size: 12px; line-height: 18px; }
  .copy b { color: var(--ep-warn); font-weight: 400; }

  .state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--ep-ink-2);
    font-size: 12.5px;
    font-weight: 500;
  }

  .row[aria-pressed="true"] .state { color: var(--ep-accent); }

  .note { margin: 20px 0 0; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .note.is-error { color: var(--ep-danger); }
  .retry { margin-top: 10px; }
  .count { color: var(--ep-ink-1); font-weight: 500; }
</style>
