<script lang="ts" module>
  import { readableErrorText } from "../../lib/i18n/networkErrorText";
  import type { MigrationResultOption } from "./MigrationResultList.svelte";

  export interface MigrationSourceGroup {
    id: string;
    name: string;
    iconSrc?: string | null;
    status: "searching" | "done" | "failed";
    results: MigrationResultOption[];
  }
</script>

<script lang="ts">
  import { ArrowRight, ArrowsLeftRight, BookOpen, CircleNotch, DotsThreeVertical, MagnifyingGlass, Plugs, Plus, X } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { formatAppList } from "../../lib/i18n/format";
  import { applyServiceIconFallback } from "../../lib/assets/serviceIconResolver";
  import { popIn, popOut } from "../../lib/motion/motion";
  import { floatMenu } from "./migrationMenu";

  // The search step across every source: each source gets one line the moment it answers, the
  // source on the left and its closest title on the right, like the mass migration queue. The line's
  // menu searches that source by hand, drops it, or applies its closest title right away, while the
  // sources still searching wait below. Sources with nothing to offer fold into one line.
  interface Props {
    query: string;
    groups: MigrationSourceGroup[];
    pendingId?: string | null;
    error?: string | null;
    placeholder?: string;
    onSearch: () => void;
    onPick: (groupId: string, resultId: string) => void;
    onSearchManually: (groupId: string) => void;
    onDismiss: (groupId: string) => void;
    onApplyNow: (groupId: string, mode: "migrate" | "copy") => void;
    onPeek?: (groupId: string, resultId: string) => void;
  }

  let { query = $bindable(), groups, pendingId = null, error = null, placeholder, onSearch, onPick, onSearchManually, onDismiss, onApplyNow, onPeek }: Props = $props();

  let openMenuId: string | null = $state(null);

  const withResults = $derived(groups.filter((group) => group.status === "done" && group.results.length > 0));
  const searchingGroups = $derived(groups.filter((group) => group.status === "searching"));
  const emptyNames = $derived(groups.filter((group) => group.status === "done" && group.results.length === 0).map((group) => group.name));
  const failedNames = $derived(groups.filter((group) => group.status === "failed").map((group) => group.name));
  const answered = $derived(groups.length - searchingGroups.length);
  const searching = $derived(searchingGroups.length > 0);

  function markBrokenImage(event: Event) {
    (event.currentTarget as HTMLImageElement).dataset.broken = "true";
  }

  function focusOnMount(node: HTMLElement) {
    node.focus();
  }

  function closeMenu() {
    openMenuId = null;
  }

  function runFromMenu(action: () => void) {
    openMenuId = null;
    action();
  }

  function menuKey(event: KeyboardEvent, group: MigrationSourceGroup) {
    if (openMenuId !== group.id) return;
    if (event.key === "Escape") {
      // Escape closes the menu first; the dialog only closes on the next one.
      event.stopPropagation();
      const wrap = event.currentTarget as HTMLElement;
      openMenuId = null;
      wrap.querySelector<HTMLElement>(".mg-icon-btn")?.focus();
      return;
    }
    // The open menu answers its letters: O opens the closest title's page, S searches by hand.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "o" && onPeek && group.results[0]) {
      event.preventDefault();
      runFromMenu(() => onPeek(group.id, group.results[0].id));
    } else if (key === "s") {
      event.preventDefault();
      runFromMenu(() => onSearchManually(group.id));
    }
  }
</script>

<form class="mg-field" onsubmit={(event) => { event.preventDefault(); if (query.trim()) onSearch(); }}>
  <MagnifyingGlass size={16} weight="bold" />
  <input bind:value={query} placeholder={placeholder ?? $_("ui_searchTitle")} aria-label={placeholder ?? $_("ui_searchTitle")} use:focusOnMount />
  {#if searching}<CircleNotch size={15} weight="bold" class="anim-spin" />{/if}
</form>

{#if groups.length > 0}
  <p class="mg-note" aria-live="polite">{$_("migrate.sourcesSearched", { values: { done: answered, total: groups.length } })}</p>
{/if}

{#if error}
  <p class="mg-note is-warn" role="alert">{readableErrorText(error)}</p>
{/if}

<div class="mg-list">
  {#each withResults as group, i (group.id)}
    {@const best = group.results[0]}
    {@const pending = pendingId !== null && group.results.some((result) => result.id === pendingId)}
    <section style:--mg-i={i} class="mg-group mg-source-match" aria-label={group.name} data-migration-source-group={group.id}>
      <span class="mg-side">
        <span class="mg-mark">
          {#if group.iconSrc}<img src={group.iconSrc} alt="" onerror={(event) => applyServiceIconFallback(event, "source")} />{:else}<Plugs size={16} weight="duotone" />{/if}
        </span>
        <span class="mg-row-copy">
          <strong title={group.name}>{group.name}</strong>
          {#if group.results.length > 1}<small>{$_("migrate.resultCount", { count: group.results.length })}</small>{/if}
        </span>
      </span>
      <span class="mg-queue-arrow" aria-hidden="true"><ArrowRight size={14} weight="bold" /></span>
      <button
        class="mg-row"
        class:is-best={best.best}
        type="button"
        data-migration-result
        disabled={pendingId !== null}
        onclick={() => onPick(group.id, best.id)}
      >
        <span class="mg-cover">
          {#if best.coverSrc}<img src={best.coverSrc} alt="" onerror={markBrokenImage} />{:else}<BookOpen size={18} weight="duotone" />{/if}
        </span>
        <span class="mg-row-copy">
          <strong title={best.title}>{best.title}</strong>
          {#if best.hint}<small>{best.hint}</small>{/if}
        </span>
        <span class="mg-row-end">
          {#if pending}<CircleNotch size={16} weight="bold" class="anim-spin" />{:else}<ArrowRight size={16} weight="bold" />{/if}
        </span>
      </button>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="mg-menu-wrap" onkeydown={(event) => menuKey(event, group)}>
        <button
          class="mg-icon-btn"
          type="button"
          disabled={pendingId !== null}
          onclick={() => { openMenuId = openMenuId === group.id ? null : group.id; }}
          aria-haspopup="menu"
          aria-expanded={openMenuId === group.id}
          aria-label={$_("migrate.actionsFor", { source: group.name })}
        >
          <DotsThreeVertical size={18} weight="bold" />
        </button>
        {#if openMenuId === group.id}
          <!-- Grouped as the mockup has it: look, act, drop. -->
          <div class="mg-menu" role="menu" use:floatMenu={closeMenu} in:popIn out:popOut>
            {#if onPeek && group.results[0]}
              <button type="button" role="menuitem" aria-keyshortcuts="O" onclick={() => runFromMenu(() => onPeek(group.id, group.results[0].id))}><BookOpen size={16} weight="light" />{$_("migrate.openDetails")}<kbd class="mg-menu-key" aria-hidden="true">O</kbd></button>
            {/if}
            <button type="button" role="menuitem" aria-keyshortcuts="S" onclick={() => runFromMenu(() => onSearchManually(group.id))}><MagnifyingGlass size={16} weight="light" />{$_("migrate.searchManually")}<kbd class="mg-menu-key" aria-hidden="true">S</kbd></button>
            <div class="mg-menu-sep" role="separator"></div>
            <button type="button" role="menuitem" onclick={() => runFromMenu(() => onApplyNow(group.id, "migrate"))}><ArrowsLeftRight size={16} weight="light" />{$_("massMigration.migrateNow")}</button>
            <button type="button" role="menuitem" onclick={() => runFromMenu(() => onApplyNow(group.id, "copy"))}><Plus size={16} weight="light" />{$_("massMigration.copyNow")}</button>
            <div class="mg-menu-sep" role="separator"></div>
            <button class="is-danger" type="button" role="menuitem" onclick={() => runFromMenu(() => onDismiss(group.id))}><X size={16} weight="light" />{$_("migrate.dontMigrate")}</button>
          </div>
        {/if}
      </div>
    </section>
  {/each}
</div>

{#if searchingGroups.length > 0}
  <div class="mg-list" aria-busy="true">
    {#each searchingGroups as group (group.id)}
      <div class="mg-group-pending" data-migration-source-searching={group.id}>
        <span class="mg-mark mg-mark--small">
          {#if group.iconSrc}<img src={group.iconSrc} alt="" onerror={(event) => applyServiceIconFallback(event, "source")} />{:else}<Plugs size={13} weight="duotone" />{/if}
        </span>
        <span class="mg-group-pending-name">{group.name}</span>
        <span class="mg-group-pending-state"><CircleNotch size={13} weight="bold" class="anim-spin" /> {$_("ui_searching")}</span>
      </div>
    {/each}
  </div>
{/if}

{#if emptyNames.length > 0}
  <p class="mg-note">{$_("migrate.noResultsIn", { values: { sources: formatAppList(emptyNames) } })}</p>
{/if}
{#if failedNames.length > 0}
  <p class="mg-note is-warn">{$_("migrate.couldNotSearch", { values: { sources: formatAppList(failedNames) } })}</p>
{/if}
