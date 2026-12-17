<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import type { LibrarySectionKind } from "../../lib/library/contracts";

  type Props = {
    active: LibrarySectionKind;
    comicsCount: number;
    booksCount: number;
    onSelect: (section: LibrarySectionKind) => void;
  };

  let { active, comicsCount, booksCount, onSelect }: Props = $props();
</script>

<div class="kind" role="tablist" aria-label={$_("browse_contentType")}>
  <button type="button" role="tab" aria-label={comicsCount === 1 ? $_("library.kind.comicsOne") : $_("library.kind.comicsMany", { count: comicsCount })} aria-selected={active === "comics"} class:is-active={active === "comics"} onclick={() => onSelect("comics")}>
    <span>{$_("common_comics")}</span><span class="kind-count">{comicsCount}</span>
  </button>
  <button type="button" role="tab" aria-label={booksCount === 1 ? $_("library.kind.booksOne") : $_("library.kind.booksMany", { count: booksCount })} aria-selected={active === "books"} class:is-active={active === "books"} onclick={() => onSelect("books")}>
    <span>{$_("common_books")}</span><span class="kind-count">{booksCount}</span>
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
    font-size: 17px;
    font-weight: 600;
    line-height: 22px;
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
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
  }
</style>
