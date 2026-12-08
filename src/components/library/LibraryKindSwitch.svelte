<script lang="ts">
  import type { LibrarySectionKind } from "../../lib/library/contracts";

  type Props = {
    active: LibrarySectionKind;
    comicsCount: number;
    booksCount: number;
    onSelect: (section: LibrarySectionKind) => void;
  };

  let { active, comicsCount, booksCount, onSelect }: Props = $props();
</script>

<div class="kind" role="tablist" aria-label="Content type">
  <button type="button" role="tab" aria-label={`Comics ${comicsCount}`} aria-selected={active === "comics"} class:is-active={active === "comics"} onclick={() => onSelect("comics")}>
    <span>Comics</span><span class="kind-count">{comicsCount}</span>
  </button>
  <button type="button" role="tab" aria-label={`Books ${booksCount}`} aria-selected={active === "books"} class:is-active={active === "books"} onclick={() => onSelect("books")}>
    <span>Books</span><span class="kind-count">{booksCount}</span>
  </button>
</div>

<style>
  .kind {
    display: inline-flex;
    align-items: baseline;
    gap: 18px;
    min-width: 0;
  }

  .kind button {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    padding: 0;
    color: var(--ep-ink-3);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 15px;
    font-weight: 600;
    line-height: 20px;
    letter-spacing: -0.015em;
    white-space: nowrap;
    transition: color 120ms var(--ep-ease-out);
  }

  .kind button:hover,
  .kind button.is-active {
    color: var(--ep-ink-1);
  }

  .kind button:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 4px;
    border-radius: 2px;
  }

  .kind-count {
    color: var(--ep-ink-3);
    font-size: 11.5px;
    font-weight: 500;
    line-height: 15px;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
  }
</style>
