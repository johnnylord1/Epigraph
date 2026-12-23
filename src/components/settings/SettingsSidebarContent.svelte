<script lang="ts">
  import { MagnifyingGlass } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import EpigraphMark from "../ui/EpigraphMark.svelte";

  type NavItem = { id: string; label: string; description?: string; icon: any; keywords?: string[] };
  import type { FinderResult } from "./settingsFinder";

  type NavGroup = { id: string; label: string; items: NavItem[] };

  let {
    groups,
    activeSection,
    query = $bindable(""),
    results = [],
    themeName = "Nocturne",
    appVersion = "…",
    updateMessage = "",
    onSelect,
    onFind,
    onOpenResult,
    onCheckUpdates,
    onOpenProject,
  }: {
    groups: NavGroup[];
    activeSection: string;
    query?: string;
    /** What the finder found for `query`, best first. */
    results?: readonly FinderResult[];
    themeName?: string;
    appVersion?: string;
    updateMessage?: string;
    onSelect: (section: string) => void;
    /** The finder's field got the focus: time to gather the settings. */
    onFind?: () => void;
    onOpenResult?: (result: FinderResult) => void;
    onCheckUpdates: () => void;
    onOpenProject?: () => void;
  } = $props();

  /** a nightly tag is longer than the row; the whole one is in the tooltip. */
  const shortVersion = $derived(appVersion.replace(/^(\d+(?:\.\d+)*)-.*$/, "$1-…"));
  const finding = $derived(query.trim().length > 0);
  let picked = $state(0);
  const current = $derived(Math.min(picked, results.length - 1));
  let resultsEl = $state<HTMLElement>();

  function openResult(result: FinderResult) {
    query = "";
    onOpenResult?.(result);
  }

  function handleSearchKeydown(event: KeyboardEvent) {
    if (!finding) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      query = "";
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results[current]) openResult(results[current]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      picked = Math.max(0, Math.min(results.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)));
      resultsEl?.children[picked]?.scrollIntoView({ block: "nearest" });
    }
  }
</script>

<aside class="settings-navigator" aria-label={$_("shell_navigation_settings")}>
  <header class="settings-navigator__header">
    <h2>{$_("shell_navigation_settings")}</h2>
    <label class="settings-navigator__search">
      <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
      <input bind:value={query} type="search" placeholder={$_("settings_sidebar_find")} aria-label={$_("settings_sidebar_find")} role="combobox" aria-expanded={finding} aria-controls="settings-finder-results" aria-activedescendant={finding && results.length ? `settings-finder-${current}` : undefined} onfocus={onFind} oninput={() => (picked = 0)} onkeydown={handleSearchKeydown} />
    </label>
  </header>

  <nav class="settings-navigator__sections" aria-label={$_("settings_sidebar_sections")}>
    {#if finding}
      {#if results.length}
        <div class="settings-navigator__results" id="settings-finder-results" role="listbox" aria-label={$_("settings_sidebar_find")} bind:this={resultsEl}>
          {#each results as result, index (result.id)}
            <button
              class="settings-navigator__result"
              class:is-current={index === current}
              id={`settings-finder-${index}`}
              type="button"
              role="option"
              aria-selected={index === current}
              tabindex="-1"
              title={result.page ? `${result.label} · ${result.page}` : result.label}
              onclick={() => openResult(result)}
            >
              <span>{#each result.parts as part, at (at)}{#if part.match}<b>{part.text}</b>{:else}{part.text}{/if}{/each}</span>
              {#if result.page}<em>{result.page}</em>{/if}
            </button>
          {/each}
        </div>
      {:else}
        <p class="settings-navigator__empty" role="status">{$_("settings_sidebar_empty")}</p>
      {/if}
    {:else}
      {#each groups as group (group.id)}
        <section class="settings-navigator__group" aria-label={group.label || $_("home_calendarMore")}>
          {#if group.label}<h3>{group.label}</h3>{/if}
          {#each group.items as item (item.id)}
            <button
              class="settings-navigator__item"
              class:is-active={activeSection === item.id}
              type="button"
              aria-label={item.label}
              aria-current={activeSection === item.id ? "page" : undefined}
              title={item.label}
              onclick={() => onSelect(item.id)}
            >
              <item.icon size={16} weight="regular" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          {/each}
        </section>
      {/each}
    {/if}
  </nav>

  <footer class="settings-navigator__footer">
    <div class="settings-navigator__brand">
      <EpigraphMark size={26} />
      <span class="settings-navigator__brand-copy">
        <span class="settings-navigator__brand-head">
          <strong>Epigraph</strong>
          <small title={appVersion}>{shortVersion}</small>
        </span>
        <button class="settings-navigator__update-line" type="button" onclick={onCheckUpdates}>
          <span class="settings-navigator__status-dot" aria-hidden="true"></span>
          <span>{updateMessage || $_("suwayomi_update_state_upToDate")}</span>
        </button>
      </span>
      <div class="settings-navigator__brand-actions">
        <button class="settings-navigator__icon-btn" type="button" aria-label={$_("settings_sidebar_github")} title={$_("settings_sidebar_github")} onclick={onOpenProject}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" /></svg>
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
    padding: 8px 14px 16px;
    color: var(--ep-ink-1);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 13px;
    line-height: 18px;
  }
  .settings-navigator__header { display: grid; }
  .settings-navigator__header h2 {
    margin: 2px 0 17px;
    padding: 0 12px 0 14px;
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
    gap: 15.5px;
    min-width: 0;
    height: 26px;
    margin: 0 12px 8px;
    padding: 0 0 0 1.5px;
    color: var(--ep-ink-3);
    background: transparent;
    border: 0;
    border-radius: 0;
    box-shadow: inset 0 -1px 0 var(--ep-line);
    transition: box-shadow 140ms var(--ep-ease-out);
  }
  .settings-navigator__search :global(svg) { flex: none; }
  .settings-navigator__search:focus-within { box-shadow: inset 0 -1.5px 0 var(--ep-accent); }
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
  .settings-navigator__sections { flex: 1; min-height: 0; overflow: auto; scrollbar-width: none; padding: 0 0 12px; }
  .settings-navigator__item + .settings-navigator__item { margin-top: 1px; }
  .settings-navigator__group { padding-top: 16px; }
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
  .settings-navigator__item :global(svg) { flex: none; margin: 0 1px; }
  .settings-navigator__item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .settings-navigator__item:hover { color: var(--ep-ink-1); background: transparent; }
  .settings-navigator__item.is-active { color: var(--ep-ink-1); font-weight: 400; background: transparent; }
  .settings-navigator__item.is-active :global(svg) { color: var(--ep-accent); }
  .settings-navigator__results { display: flex; flex-direction: column; }
  .settings-navigator__result {
    display: flex;
    align-items: baseline;
    gap: 10px;
    width: 100%;
    min-height: 34px;
    padding: 7px 12px 7px 14px;
    border: 0;
    border-radius: var(--ep-radius-md);
    color: var(--ep-ink-2);
    background: transparent;
    font: 400 13px/18px var(--ep-font-ui);
    text-align: left;
    cursor: default;
    transition: color var(--t-fast);
  }
  .settings-navigator__result span { flex: 1; min-width: 0; }
  .settings-navigator__result b { color: var(--ep-accent); font-weight: 600; }
  .settings-navigator__result em { flex: none; max-width: 45%; overflow: hidden; color: var(--ep-ink-3); font-size: 11px; font-style: normal; text-overflow: ellipsis; white-space: nowrap; }
  .settings-navigator__result:hover, .settings-navigator__result.is-current { color: var(--ep-ink-1); }
  .settings-navigator__empty { padding: 8px 12px 8px 14px; color: var(--ep-ink-3); font-size: var(--text-sm); }

  :global(.epigraph-app-shell.is-rail) .settings-navigator { align-items: stretch; padding: 4px 12px 12px; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__header { position: relative; z-index: 1; padding: 0; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__header h2,
  :global(.epigraph-app-shell.is-rail) .settings-navigator__group h3,
  :global(.epigraph-app-shell.is-rail) .settings-navigator__item span,
  :global(.epigraph-app-shell.is-rail) .settings-navigator__footer { display: none; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__search {
    justify-content: center;
    height: 28px;
    margin: 0 0 6px;
    padding: 0;
    border: 0;
    box-shadow: none;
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
  :global(.epigraph-app-shell.is-rail) .settings-navigator__results {
    position: absolute;
    z-index: 2;
    width: 260px;
    max-height: calc(100% - 60px);
    margin-top: 6px;
    padding: 6px;
    overflow: auto;
    border-radius: 12px;
    background: var(--ep-bg-overlay);
    box-shadow: var(--ep-shadow-overlay);
  }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__sections { padding: 0; scrollbar-width: none; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__group { padding-top: 0; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__group + .settings-navigator__group { margin-top: 2px; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__item { justify-content: center; padding: 0; }
  :global(.epigraph-app-shell.is-rail) .settings-navigator__item:focus-visible { outline-offset: -2px; }
  .settings-navigator__footer {
    flex: none;
    margin: auto 2px 0 6px;
    padding: 18px 4px 4px 6px;
    border: 0;
    border-radius: 0;
    background: linear-gradient(90deg, var(--ep-line), transparent) top / 100% 1px no-repeat;
    box-shadow: none;
  }
  .settings-navigator__brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .settings-navigator__brand-copy { display: grid; flex: 1; min-width: 0; gap: 2px; }
  .settings-navigator__brand-head { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
  .settings-navigator__brand-head strong { color: var(--ep-ink-1); font-size: 13px; font-weight: var(--weight-semibold); line-height: 17px; white-space: nowrap; }
  .settings-navigator__brand-head small { color: var(--ep-ink-3); font-size: 11px; line-height: 15px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .settings-navigator__update-line {
    display: inline-flex;
    align-items: center;
    gap: 7px;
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
  .settings-navigator__update-line:hover { color: var(--ep-accent); }
  .settings-navigator__status-dot {
    width: 5px;
    height: 5px;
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
    transition: color var(--t-fast);
  }
  .settings-navigator__icon-btn:hover { color: var(--ep-ink-1); }
  @media (max-width: 720px) {
    .settings-navigator { padding: var(--sp-3); }
    .settings-navigator__header h2 { font-size: var(--text-md); }
  }
</style>
