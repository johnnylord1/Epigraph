<script lang="ts" module>
  export interface ManualSearchWork {
    title: string;
    coverSrc: string | null;
    sourceName: string;
    sourceIconSrc: string | null;
    meta?: string;
  }

  export interface ManualSearchResult {
    id: string;
    title: string;
    coverSrc: string | null;
  }
</script>

<script lang="ts">
  import { ArrowRight, Check, CircleNotch, MagnifyingGlass } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { applyServiceIconFallback, type ServiceIconKind } from "../../lib/assets/serviceIconResolver";
  import NocturneState from "../shared/NocturneState.svelte";
  import { listFlip } from "../../lib/motion/motion";
  import { fadeWhileClipped } from "./migrationFade";

  // A mass migration's search by hand, laid out as the single-work dialog: the work now, an arrow
  // and the result picked, then one field and the results with a check. The dialog's footer uses it.
  interface Props {
    work: ManualSearchWork;
    targetName: string;
    targetIconSrc: string | null;
    iconFallback: ServiceIconKind;
    query: string;
    pickedId: string | null;
    searching: boolean;
    results: ManualSearchResult[];
    pendingId?: string | null;
    error?: string | null;
    onSearch: () => void;
    // Opens a result's page; without it a press on the result picks it.
    onOpen?: (id: string) => void;
  }

  let {
    work,
    targetName,
    targetIconSrc,
    iconFallback,
    query = $bindable(),
    pickedId = $bindable(),
    searching,
    results,
    pendingId = null,
    error = null,
    onSearch,
    onOpen,
  }: Props = $props();

  const picked = $derived(results.find((result) => result.id === pickedId) ?? null);
  const busy = $derived(pendingId !== null);
  const ownTitle = $derived(normalizeTitle(work.title));

  function normalizeTitle(title: string): string {
    return title.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  function markBrokenImage(event: Event) {
    (event.currentTarget as HTMLImageElement).dataset.broken = "true";
  }

  function focusField(node: HTMLInputElement) {
    node.focus({ preventScroll: true });
  }
</script>

{#snippet badge(src: string | null)}
  {#if src}<img class="mgd-badge" {src} alt="" onerror={(event) => applyServiceIconFallback(event, iconFallback)} />{/if}
{/snippet}

{#snippet cover(src: string | null, kind: "ent" | "card")}
  <span class="mgd-{kind}-cover">{#if src}<img {src} alt="" onerror={markBrokenImage} />{/if}</span>
{/snippet}

{#snippet mark(result: ManualSearchResult)}
  {#if pendingId === result.id}<CircleNotch size={16} weight="bold" class="anim-spin" />{:else}<Check size={16} weight="bold" />{/if}
{/snippet}

{#snippet resultCopy(result: ManualSearchResult)}
  {@render cover(result.coverSrc, "card")}
  <span class="mgd-tx">
    <span class="mgd-card-title" title={result.title}>{result.title}</span>
    {#if normalizeTitle(result.title) === ownTitle}<span class="mgd-meta"><em class="mgd-em is-good">{$_("migrate.filterSameTitle")}</em></span>{/if}
  </span>
{/snippet}

<div class="mgd-pair">
  <div class="mgd-ent">
    {@render cover(work.coverSrc, "ent")}
    <span class="mgd-ent-copy">
      <span class="mgd-ent-title" title={work.title}>{work.title}</span>
      <span class="mgd-ent-src">{@render badge(work.sourceIconSrc)}{work.sourceName}</span>
      {#if work.meta}<span class="mgd-ent-meta">{work.meta}</span>{/if}
    </span>
  </div>
  <span class="mgd-go" aria-hidden="true"><ArrowRight size={14} weight="bold" /></span>
  {#if picked}
    {#snippet pickedCopy(result: ManualSearchResult)}
      {@render cover(result.coverSrc, "ent")}
      <span class="mgd-ent-copy">
        <span class="mgd-ent-title" title={result.title}>{result.title}</span>
        <span class="mgd-ent-src">{@render badge(targetIconSrc)}{targetName}</span>
      </span>
    {/snippet}
    {#if onOpen}
      <button class="mgd-ent mgd-ent--to" type="button" onclick={() => onOpen(picked.id)} aria-label={`${$_("migrate.openDetails")}: ${picked.title}`} data-migration-picked={picked.id}>
        {@render pickedCopy(picked)}
      </button>
    {:else}
      <div class="mgd-ent mgd-ent--to" data-migration-picked={picked.id}>{@render pickedCopy(picked)}</div>
    {/if}
  {:else}
    <div class="mgd-ent is-empty">
      <span class="mgd-ent-cover mgd-ph" class:is-wait={searching}>{#if !searching}<MagnifyingGlass size={18} />{/if}</span>
      <span class="mgd-ent-copy">
        <span class="mgd-ent-title is-quiet">{searching ? $_("migrate.findingMatch") : $_("migrate.noMatch")}</span>
      </span>
    </div>
  {/if}
</div>

<form class="mgd-find" onsubmit={(event) => { event.preventDefault(); if (query.trim() && !searching) onSearch(); }}>
  <label class="mgd-field">
    <MagnifyingGlass size={15} />
    <input bind:value={query} type="search" aria-label={$_("migrate.searchTitle")} placeholder={$_("migrate.searchTitle")} disabled={busy} {@attach focusField} />
    {#if searching}<CircleNotch size={14} weight="bold" class="anim-spin" />{/if}
  </label>
  <!-- The search runs on the source the works move to; it is fixed for the whole migration. -->
  <span class="mgd-scope is-fixed">{@render badge(targetIconSrc)}<span class="mgd-scope-label">{targetName}</span></span>
</form>

<div class="mgd-list mgd-list--manual" role="radiogroup" aria-label={$_("migrate.matchesLabel")} aria-busy={searching} {@attach fadeWhileClipped}>
  {#if error}
    <div class="mgd-empty">
      <NocturneState
        layout="compact"
        tone="danger"
        icon="warning"
        eyebrow={$_("ui_migration")}
        title={$_("ui_searchFailed")}
        body={error}
        actions={[{ label: $_("massMigration.retry"), kind: "primary", icon: "retry", onClick: onSearch }]}
      />
    </div>
  {:else if searching}
    {#each [0, 1, 2, 3] as slot (slot)}
      <div class="mgd-card is-wait" aria-hidden="true">
        <span class="mgd-radio"></span>
        <span class="mgd-card-cover mgd-ph is-wait"></span>
        <span class="mgd-tx"><span class="mgd-bar"></span><span class="mgd-bar is-short"></span></span>
      </div>
    {/each}
  {:else if results.length === 0}
    <p class="mgd-empty">{query.trim() ? $_("ui_noResultsTryADifferentTitle") : $_("massMigration.noManualResults")}</p>
  {:else if onOpen}
    {#each results as result, index (result.id)}
      {@const on = result.id === pickedId}
      <div class="mgd-card" class:is-on={on} style:--mg-i={index} data-migration-result={result.id} animate:listFlip>
        <button class="mgd-radio" type="button" role="radio" aria-checked={on} aria-label={result.title} onclick={() => pickedId = result.id} disabled={busy}>
          {@render mark(result)}
        </button>
        <button class="mgd-peek" type="button" onclick={() => onOpen(result.id)} aria-label={`${$_("migrate.openDetails")}: ${result.title}`}>
          {@render resultCopy(result)}
        </button>
      </div>
    {/each}
  {:else}
    <!-- No page to open here, so the whole result is the pick. -->
    {#each results as result, index (result.id)}
      {@const on = result.id === pickedId}
      <button class="mgd-card mgd-card--pick" class:is-on={on} type="button" role="radio" aria-checked={on} style:--mg-i={index} data-migration-result={result.id} onclick={() => pickedId = result.id} disabled={busy} animate:listFlip>
        <span class="mgd-radio">{@render mark(result)}</span>
        {@render resultCopy(result)}
      </button>
    {/each}
  {/if}
</div>
