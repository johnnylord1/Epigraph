<script lang="ts">
  import type { BooksTypeOptionVM } from "../../lib/library/contracts";
  import { _ } from "../../lib/i18n/runtime";

  type Props = {
    options: BooksTypeOptionVM[];
    onSelect?: (id: BooksTypeOptionVM["id"]) => void;
  };

  let {
    options,
    onSelect = () => {},
  }: Props = $props();
</script>

<div class="books-type-selector" role="group" aria-label={$_("library.books.type")}>
  {#each options as option}
    <button
      type="button"
      class="books-type-btn"
      class:is-active={option.active}
      aria-pressed={option.active}
      onclick={() => onSelect(option.id)}
    >
      <span class="books-type-label">{option.label}</span>
      <span class="books-type-count">{option.count}</span>
    </button>
  {/each}
</div>

<style>
  .books-type-selector {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    align-self: flex-start;
  }

  .books-type-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 24px;
    padding: 0;
    color: var(--ep-ink-3);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0;
    white-space: nowrap;
  }

  .books-type-btn:hover,
  .books-type-btn.is-active { color: var(--ep-ink-1); }

  .books-type-btn:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 3px;
    border-radius: 2px;
  }

  .books-type-count {
    color: var(--ep-ink-3);
    font-size: 11px;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
</style>
