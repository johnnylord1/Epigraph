<script lang="ts" module>
  export interface SectionKindOption {
    id: string;
    label: string;
    count?: number;
  }

  export interface SectionTabOption {
    id: string;
    label: string;
    count?: number;
  }
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    kinds: readonly SectionKindOption[];
    activeKind: string;
    onSelectKind: (id: string) => void;
    tabs?: readonly SectionTabOption[];
    activeTab?: string;
    onSelectTab?: (id: string) => void;
    kindAriaLabel?: string;
    tabsAriaLabel?: string;
    right?: Snippet;
    className?: string;
  }

  let {
    kinds,
    activeKind,
    onSelectKind,
    tabs = [],
    activeTab = "",
    onSelectTab,
    kindAriaLabel = "Content type",
    tabsAriaLabel = "Views",
    right,
    className = "",
  }: Props = $props();
</script>

<header class={`ep-bhead ${className}`.trim()}>
  <div class="ep-kind" role="tablist" aria-label={kindAriaLabel}>
    {#each kinds as kind (kind.id)}
      <button
        type="button"
        role="tab"
        aria-selected={activeKind === kind.id}
        class="ep-kind__btn"
        class:is-on={activeKind === kind.id}
        onclick={() => onSelectKind(kind.id)}
      >
        <span>{kind.label}</span>
        {#if kind.count !== undefined}
          <b class="ep-kind__count">{kind.count}</b>
        {/if}
      </button>
    {/each}
  </div>

  {#if tabs.length > 0 || right}
    <div class="ep-bhead__bar">
      {#if tabs.length > 0}
        <div class="ep-bhead__tabs" role="tablist" aria-label={tabsAriaLabel}>
          {#each tabs as tab (tab.id)}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              class="ep-bhead__tab"
              class:is-on={activeTab === tab.id}
              onclick={() => onSelectTab?.(tab.id)}
            >
              <span>{tab.label}</span>
              {#if tab.count !== undefined}
                <b class="ep-bhead__count">{tab.count}</b>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
      {#if right}
        <div class="ep-bhead__right">
          {@render right()}
        </div>
      {/if}
    </div>
  {/if}
</header>

<style>
  .ep-bhead {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ep-kind {
    display: flex;
    align-items: center;
    gap: 18px;
  }

  .ep-kind__btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: 0;
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 24px;
    font-weight: 600;
    line-height: 30px;
    letter-spacing: -0.022em;
    color: var(--ep-ink-3);
    cursor: default;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-kind__btn:hover,
  .ep-kind__btn.is-on {
    color: var(--ep-ink-1);
  }

  .ep-kind__count {
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    letter-spacing: 0;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ep-bhead__bar {
    display: flex;
    align-items: flex-end;
    gap: 20px;
    min-height: 34px;
    box-shadow: inset 0 -1px 0 var(--ep-line);
  }

  .ep-bhead__tabs {
    display: flex;
    align-items: stretch;
    gap: 22px;
  }

  .ep-bhead__tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0;
    border: 0;
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    color: var(--ep-ink-3);
    cursor: default;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-bhead__tab:hover,
  .ep-bhead__tab.is-on {
    color: var(--ep-ink-1);
  }

  .ep-bhead__tab.is-on::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--ep-accent);
  }

  .ep-bhead__count {
    font-size: 12px;
    font-weight: 500;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ep-bhead__right {
    margin-left: auto;
    padding-bottom: 5px;
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .ep-kind__btn:focus-visible,
  .ep-bhead__tab:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 3px;
    border-radius: var(--ep-radius-sm);
  }
</style>
