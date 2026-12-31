<script lang="ts">
  import type { Snippet } from "svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { splitChapterLabel } from "../../lib/library/chapterLabel";

  interface Props {
    /** How far the reader is: "12 of 40 read", "page 12 of 34". */
    eyebrow?: string;
    /** The place the action opens, as `chapterLabel` writes it, or a book's section or page. */
    detail?: string;
    quote?: string;
    /** The reader goes back to a place, so the action can name it. */
    resuming?: boolean;
    actionLabel: string;
    onAction: () => void;
    className?: string;
    afterAction?: Snippet;
  }

  let {
    eyebrow = "",
    detail = "",
    quote = "",
    resuming = false,
    actionLabel,
    onAction,
    className = "",
    afterAction,
  }: Props = $props();

  // "Continue from chapter 72" says both what it does and where; only a place without a number needs its own line.
  const chapter = $derived(resuming ? splitChapterLabel(detail) : null);
  const label = $derived(chapter ? $_("home.continueChapter", { number: chapter.number }) : actionLabel);
  const place = $derived(chapter ? chapter.title : detail);
</script>

<div class={`ep-rib ${className}`.trim()}>
  <div class="ep-rib__row">
    <button type="button" class="ep-rib__go" onclick={onAction}>{label}</button>
    {@render afterAction?.()}
  </div>
  {#if quote}<blockquote class="ep-rib__quote">{quote}</blockquote>{/if}
  {#if place || eyebrow}
    <div class="ep-rib__more">
      {#if place}<span class="ep-rib__at" title={place}>{place}</span>{/if}
      {#if eyebrow}<span class="ep-rib__status">{eyebrow}</span>{/if}
    </div>
  {/if}
</div>

<style>
  /* One action in words, with what is worth knowing about it below. Nothing is drawn around or beside it. */
  .ep-rib {
    min-width: 0;
    font-family: var(--ep-font-ui);
  }

  .ep-rib__row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 30px;
  }

  .ep-rib__go {
    min-width: 0;
    padding: 3px 0;
    font-weight: 600;
    font-size: 17px;
    line-height: 24px;
    text-align: left;
    color: var(--ep-accent);
    background: transparent;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-rib__go:hover {
    color: var(--ep-accent-hover);
  }

  .ep-rib__go:active {
    color: var(--ep-accent-deep);
  }

  .ep-rib__go:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 4px;
    border-radius: 4px;
  }

  .ep-rib__more {
    display: flex;
    gap: 12px;
    font-size: 13px;
    line-height: 20px;
  }

  .ep-rib__at {
    overflow: hidden;
    color: var(--ep-ink-2);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ep-rib__quote {
    margin: 4px 0;
    font-family: var(--ep-font-display);
    font-style: italic;
    font-weight: 400;
    font-size: 16px;
    line-height: 23px;
    color: var(--ep-ink-1);
    text-wrap: pretty;
  }

  .ep-rib__status {
    flex: none;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }
</style>
