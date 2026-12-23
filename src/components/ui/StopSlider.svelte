<script lang="ts">
  interface Props {
    stops: readonly (string | number)[];
    value: string | number;
    label: string;
    disabled?: boolean;
    className?: string;
    onchange?: (value: string | number) => void;
  }

  let {
    stops,
    value,
    label,
    disabled = false,
    className = "",
    onchange,
  }: Props = $props();

  const index = $derived(Math.max(0, stops.indexOf(value)));
  const maxIndex = $derived(Math.max(1, stops.length - 1));
  const percent = $derived((index / maxIndex) * 100);

  function selectIndex(next: number) {
    if (disabled || stops.length === 0) return;
    const clamped = Math.max(0, Math.min(stops.length - 1, next));
    if (stops[clamped] !== value) onchange?.(stops[clamped]);
  }

  function handleWheel(event: WheelEvent) {
    if (disabled) return;
    event.preventDefault();
    const delta = event.deltaY < 0 || event.deltaX > 0 ? 1 : -1;
    selectIndex(index + delta);
  }
</script>

<div
  class={`ep-rng ${className}`.trim()}
  class:is-disabled={disabled}
  style={`--ep-rng-pct:${percent}%;`}
  onwheel={handleWheel}
>
  <input
    class="ep-rng__input"
    type="range"
    min="0"
    max={maxIndex}
    step="1"
    value={index}
    {disabled}
    aria-label={label}
    aria-valuetext={String(value)}
    oninput={(e) => selectIndex(Number((e.currentTarget as HTMLInputElement).value))}
  />
  <span class="ep-rng__track" aria-hidden="true">
    <span class="ep-rng__fill"></span>
    {#each stops as stop, i (stop)}
      <span
        class="ep-rng__dot"
        class:is-filled={i <= index}
        style={`left:${(i / maxIndex) * 100}%;`}
      ></span>
    {/each}
    <span class="ep-rng__thumb"></span>
  </span>
</div>

<style>
  .ep-rng {
    position: relative;
    width: 100%;
    height: 20px;
    display: flex;
    align-items: center;
  }

  .ep-rng.is-disabled {
    opacity: 0.38;
    pointer-events: none;
  }

  .ep-rng__input {
    position: absolute;
    inset: 0;
    z-index: 2;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: default;
  }

  .ep-rng__track {
    position: relative;
    width: 100%;
    margin: 0 6px;
    height: 2px;
    border-radius: var(--ep-radius-sm);
    background: var(--ep-track);
    pointer-events: none;
  }

  .ep-rng__fill {
    position: absolute;
    inset: 0 auto 0 0;
    width: var(--ep-rng-pct, 0%);
    border-radius: inherit;
    background: var(--ep-accent);
    transition: width 200ms var(--ep-ease-out);
  }

  .ep-rng__dot {
    position: absolute;
    top: 50%;
    width: 4px;
    height: 4px;
    margin: -2px 0 0 -2px;
    border-radius: var(--radius-full);
    background: var(--ep-ink-3);
    opacity: 0.55;
  }

  .ep-rng__dot.is-filled {
    background: var(--ep-accent);
    opacity: 0.9;
  }

  .ep-rng__thumb {
    position: absolute;
    top: 50%;
    left: var(--ep-rng-pct, 0%);
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    border-radius: var(--radius-full);
    background: var(--ep-ink-1);
    box-shadow: var(--ep-shadow-cover);
    transition: left 200ms var(--ep-ease-out), transform 140ms var(--ep-ease-out);
  }

  .ep-rng:hover .ep-rng__thumb {
    transform: scale(1.15);
  }

  .ep-rng:has(.ep-rng__input:focus-visible) .ep-rng__thumb {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
  }
</style>
