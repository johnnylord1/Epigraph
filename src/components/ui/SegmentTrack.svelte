<script lang="ts" module>
  import type { Component } from "svelte";
  import type { IconComponentProps } from "phosphor-svelte";

  export interface SegmentOption {
    id: string;
    label: string;
    icon?: Component<IconComponentProps>;
  }
</script>

<script lang="ts">
  interface Props {
    options: readonly SegmentOption[];
    value: string;
    ariaLabel: string;
    variant?: "underline" | "track";
    className?: string;
    onchange?: (id: string) => void;
  }

  let {
    options,
    value,
    ariaLabel,
    variant = "underline",
    className = "",
    onchange,
  }: Props = $props();

  const activeIndex = $derived(Math.max(0, options.findIndex((o) => o.id === value)));
</script>

<div
  class={`ep-seg ep-seg--${variant} ${className}`.trim()}
  role="tablist"
  aria-label={ariaLabel}
  style={`--ep-seg-count:${Math.max(1, options.length)};--ep-seg-idx:${activeIndex};`}
>
  {#if variant === "track"}
    <span class="ep-seg__pill" aria-hidden="true"></span>
  {/if}
  {#each options as option (option.id)}
    {@const selected = option.id === value}
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      class="ep-seg__item"
      class:is-selected={selected}
      onclick={() => onchange?.(option.id)}
    >
      {#if option.icon}
        {@const Icon = option.icon}
        <Icon size={15} weight="regular" />
      {/if}
      <span>{option.label}</span>
    </button>
  {/each}
</div>

<style>
  .ep-seg--underline {
    display: inline-flex;
    align-items: center;
    gap: 18px;
    flex: none;
  }

  .ep-seg--underline .ep-seg__item {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
    cursor: default;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-seg--underline .ep-seg__item:hover,
  .ep-seg--underline .ep-seg__item.is-selected {
    color: var(--ep-ink-1);
  }

  .ep-seg--underline .ep-seg__item::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 0;
    width: 16px;
    height: 2px;
    margin-left: -8px;
    border-radius: var(--ep-radius-sm);
    background: var(--ep-accent);
    transform: scaleX(0);
    opacity: 0;
    transition: transform 220ms var(--ep-ease-out), opacity 160ms var(--ep-ease-out);
  }

  .ep-seg--underline .ep-seg__item.is-selected::after {
    transform: scaleX(1);
    opacity: 1;
  }

  /* Sliding track variant (e.g. Library View Layout & Sort Order) */
  .ep-seg--track {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--ep-seg-count, 3), minmax(0, 1fr));
    padding: 3px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-hover);
  }

  .ep-seg__pill {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc((100% - 6px) / var(--ep-seg-count, 3));
    border-radius: var(--ep-radius-cover);
    background: var(--ep-bg-lift);
    box-shadow: inset 0 0 0 1px var(--ep-line);
    transform: translateX(calc(var(--ep-seg-idx, 0) * 100%));
    transition: transform 220ms var(--ep-ease-out);
    pointer-events: none;
  }

  .ep-seg--track .ep-seg__item {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 30px;
    padding: 0 8px;
    border: 0;
    background: transparent;
    color: var(--ep-ink-2);
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: default;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-seg--track .ep-seg__item:hover,
  .ep-seg--track .ep-seg__item.is-selected {
    color: var(--ep-ink-1);
  }

  .ep-seg__item:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
    border-radius: var(--ep-radius-sm);
  }
</style>
