<script lang="ts">
  import { ArrowsClockwise, MagnifyingGlass, ArrowUpRight } from "phosphor-svelte";

  type NavItem = { id: string; label: string; description?: string; icon: any; keywords?: string[] };
  type NavGroup = { id: string; label: string; items: NavItem[] };

  let {
    groups,
    activeSection,
    query = $bindable(""),
    brandMark,
    themeName = "Nocturne",
    appVersion = "…",
    updateMessage = "",
    onSelect,
    onCheckUpdates,
    onOpenProject,
  }: {
    groups: NavGroup[];
    activeSection: string;
    query?: string;
    brandMark: string;
    themeName?: string;
    appVersion?: string;
    updateMessage?: string;
    onSelect: (section: string) => void;
    onCheckUpdates: () => void;
    onOpenProject?: () => void;
  } = $props();

  const normalizedQuery = $derived(query.trim().toLocaleLowerCase());
  const filteredGroups = $derived(groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !normalizedQuery || [
        item.label,
        item.description ?? "",
        ...(item.keywords ?? []),
      ].join(" ").toLocaleLowerCase().includes(normalizedQuery)),
    }))
    .filter((group) => group.items.length > 0));

  function selectSection(section: string) {
    query = "";
    onSelect(section);
  }

  function handleSearchKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && query) {
      event.stopPropagation();
      query = "";
    }
    if (event.key === "Enter" && normalizedQuery) {
      const match = filteredGroups[0]?.items[0];
      if (match) selectSection(match.id);
    }
  }
</script>

<aside class="settings-navigator" aria-label="Settings">
  <header class="settings-navigator__header">
    <h2>Settings</h2>
    <label class="settings-navigator__search">
      <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
      <input bind:value={query} type="search" placeholder="Find a setting" aria-label="Find a setting" onkeydown={handleSearchKeydown} />
    </label>
  </header>

  <nav class="settings-navigator__sections" aria-label="Settings sections">
    {#if filteredGroups.length}
      {#each filteredGroups as group (group.id)}
        <section class="settings-navigator__group" aria-label={group.label || "More"}>
          {#if group.label}<h3>{group.label}</h3>{/if}
          {#each group.items as item (item.id)}
            <button
              class="settings-navigator__item"
              class:is-active={activeSection === item.id}
              type="button"
              aria-label={item.label}
              aria-current={activeSection === item.id ? "page" : undefined}
              title={item.label}
              onclick={() => selectSection(item.id)}
            >
              <item.icon size={16} weight="regular" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          {/each}
        </section>
      {/each}
    {:else}
      <p class="settings-navigator__empty" role="status">No settings found</p>
    {/if}
  </nav>

  <footer class="settings-navigator__footer">
    <div class="settings-navigator__brand">
      <img class="settings-navigator__mark" src={brandMark} alt="" />
      <span class="settings-navigator__brand-copy">
        <span class="settings-navigator__brand-head">
          <strong>Epigraph</strong>
          <small>v{appVersion}</small>
        </span>
        <button class="settings-navigator__update-line" type="button" onclick={onCheckUpdates}>
          <span class="settings-navigator__status-dot" aria-hidden="true"></span>
          <span>{updateMessage || "Up to date"}</span>
        </button>
      </span>
      <div class="settings-navigator__brand-actions">
        <button class="settings-navigator__icon-btn" type="button" aria-label="Open Epigraph on GitHub" title="Open Epigraph on GitHub" onclick={onOpenProject}>
          <ArrowUpRight size={15} weight="regular" aria-hidden="true" />
        </button>
      </div>
    </div>
  </footer>
</aside>

<style>
  .settings-navigator {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    padding: 12px 14px 16px;
    color: var(--ep-ink-1);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 13px;
    line-height: 18px;
  }
  .settings-navigator__header { display: grid; gap: 8px; padding: 0 12px 0 14px; }
  .settings-navigator__header h2 {
    margin: 0;
    padding: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 20px;
    font-weight: 600;
    line-height: 26px;
    letter-spacing: -0.02em;
  }
  .settings-navigator__search {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 34px;
    padding: 0;
    color: var(--ep-ink-3);
    background: transparent;
    border: 0;
    border-bottom: 1px solid var(--ep-line);
    border-radius: 0;
    transition: border-color 140ms var(--ep-ease-out);
  }
  .settings-navigator__search:focus-within { border-bottom-color: var(--ep-accent); box-shadow: none; }
  .settings-navigator__search input {
    width: 100%;
    min-width: 0;
    padding: 0;
    color: var(--ep-ink-1);
    background: transparent;
    border: 0;
    outline: 0;
    font: inherit;
    font-size: 13px;
  }
  .settings-navigator__search input::placeholder { color: var(--ep-ink-3); }
  .settings-navigator__search input::-webkit-search-cancel-button { cursor: pointer; }
  .settings-navigator__sections { flex: 1; min-height: 0; overflow: auto; padding: 10px 0 12px; }
  .settings-navigator__item + .settings-navigator__item { margin-top: 1px; }
  .settings-navigator__group + .settings-navigator__group { margin-top: 16px; }
  .settings-navigator__group h3 {
    margin: 0 0 10px;
    padding-inline: 14px 12px;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
    font-weight: 500;
    letter-spacing: normal;
    text-transform: none;
  }
  .settings-navigator__item {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    height: 36px;
    padding: 0 12px;
    color: var(--ep-ink-3);
    background: transparent;
    border: 0;
    border-radius: var(--ep-radius-md);
    font: inherit;
    font-size: 13px;
    font-weight: 400;
    text-align: left;
    cursor: default;
    transition: color var(--t-fast);
  }
  .settings-navigator__item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .settings-navigator__item:hover { color: var(--ep-ink-1); background: transparent; }
  .settings-navigator__item.is-active { color: var(--ep-ink-1); font-weight: 400; background: transparent; }
  .settings-navigator__item.is-active :global(svg) { color: var(--ep-accent); }
  .settings-navigator__empty { padding: var(--sp-2); color: var(--ep-ink-3); font-size: var(--text-sm); }

  :global(.epigraph-app-shell.is-rail) .settings-navigator { align-items: stretch; padding: 4px 12px 12px; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__header { position: relative; z-index: 1; padding: 0; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__header h2,
  :global(.epigraph-app-shell.is-rail) .settings-navigator__group h3,
  :global(.epigraph-app-shell.is-rail) .settings-navigator__item span,
  :global(.epigraph-app-shell.is-rail) .settings-navigator__footer { display: none; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__search {
    justify-content: center;
    height: 28px;
    margin-bottom: 6px;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-md);
  }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__search input {
    position: absolute;
    width: 1px;
    opacity: 0;
  }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__search:focus-within {
    position: relative;
    justify-content: flex-start;
    width: 224px;
    padding-inline: 10px;
    background: var(--ep-bg-lift);
    box-shadow: 0 0 0 1px var(--ep-accent);
  }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__search:focus-within input {
    position: static;
    width: 100%;
    opacity: 1;
  }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__sections { padding: 0; scrollbar-width: none; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__group + .settings-navigator__group { margin-top: 2px; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__item { justify-content: center; padding: 0; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__item:focus-visible { outline-offset: -2px; }
  .settings-navigator__footer {
    flex: none;
    margin: auto 6px 0 14px;
    padding: 14px 0 2px;
    border: 0;
    border-top: 1px solid var(--ep-line);
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }
  .settings-navigator__brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .settings-navigator__mark {
    display: block;
    width: var(--sp-6);
    height: var(--sp-6);
    flex: none;
    object-fit: contain;
  }
  .settings-navigator__brand-copy { display: grid; flex: 1; min-width: 0; gap: 2px; }
  .settings-navigator__brand-head { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
  .settings-navigator__brand-head strong { color: var(--ep-ink-1); font-size: 13px; font-weight: var(--weight-semibold); line-height: 17px; white-space: nowrap; }
  .settings-navigator__brand-head small { color: var(--ep-ink-3); font-size: 11px; line-height: 15px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .settings-navigator__update-line {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-2);
    font: inherit;
    font-size: 11.5px;
    line-height: 15px;
    text-align: left;
    cursor: default;
  }
  .settings-navigator__update-line:hover { color: var(--ep-ink-1); }
  .settings-navigator__status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ep-ok);
    flex: none;
  }
  .settings-navigator__brand-actions { display: flex; align-items: center; flex: none; }
  .settings-navigator__icon-btn {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-3);
    background: transparent;
    cursor: pointer;
    transition: color var(--t-fast), background var(--t-fast);
  }
  .settings-navigator__icon-btn + .settings-navigator__icon-btn { margin-left: -2px; }
  .settings-navigator__icon-btn:hover { color: var(--ep-ink-1); background: var(--ep-hover); }
  @media (max-width: 720px) {
    .settings-navigator { padding: var(--sp-3); }
    .settings-navigator__header h2 { font-size: var(--text-md); }
  }
</style>
