<script lang="ts">
  import { ArrowRight } from "phosphor-svelte";

  interface Props {
    eyebrow: string;
    detail?: string;
    quote?: string;
    actionLabel: string;
    onAction: () => void;
    className?: string;
  }

  let {
    eyebrow,
    detail = "",
    quote = "",
    actionLabel,
    onAction,
    className = "",
  }: Props = $props();
</script>

<div class={`ep-rib ${className}`.trim()}>
  <div class="ep-rib__eyebrow">{eyebrow}</div>
  {#if quote}
    <blockquote class="ep-rib__quote">{quote}</blockquote>
  {:else if detail}
    <div class="ep-rib__at">{detail}</div>
  {/if}
  <button type="button" class="ep-rib__go" onclick={onAction}>
    <span>{actionLabel}</span>
    <ArrowRight size={17} weight="regular" aria-hidden="true" />
  </button>
</div>

<style>
  .ep-rib {
    position: relative;
    padding: 0 0 2px var(--ep-rib-pad, 20px);
  }

  .ep-rib::before {
    content: "";
    position: absolute;
    left: 0;
    top: 2px;
    bottom: 0;
    width: 2px;
    border-radius: 2px;
    background: var(--ep-accent);
    opacity: 0.75;
  }

  .ep-rib__eyebrow {
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    color: var(--ep-ink-3);
  }

  .ep-rib__quote {
    margin: 10px 0 0;
    font-family: var(--ep-font-display);
    font-style: italic;
    font-weight: 400;
    font-size: 17px;
    line-height: 25px;
    color: var(--ep-ink-1);
    text-wrap: pretty;
  }

  .ep-rib__at {
    margin-top: 6px;
    font-family: var(--ep-font-ui);
    font-weight: 600;
    font-size: var(--ep-rib-detail-size, 17px);
    line-height: 1.3;
    color: var(--ep-ink-1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ep-rib__go {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: var(--ep-rib-go-gap, 12px);
    padding: 0 0 7px;
    white-space: nowrap;
    font-family: var(--ep-font-display);
    font-weight: 500;
    font-size: var(--ep-rib-go-size, 19.5px);
    line-height: 1.24;
    letter-spacing: -0.005em;
    color: var(--ep-accent);
    background: transparent;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-rib__go:hover {
    color: var(--ep-ink-1);
  }

  .ep-rib__go:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 4px;
    border-radius: 4px;
  }

  .ep-rib__go :global(svg) {
    flex: none;
    transform: translateY(1px);
    transition: transform 160ms var(--ep-ease-out);
  }

  .ep-rib__go:hover :global(svg) {
    transform: translate(3px, 1px);
  }

  .ep-rib__go::after {
    content: "";
    position: absolute;
    left: 0;
    bottom: 0;
    width: 44px;
    height: 2px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--ep-accent), transparent);
    transition: width 180ms var(--ep-ease-out);
  }

  .ep-rib__go:hover::after {
    width: 64px;
  }
</style>
