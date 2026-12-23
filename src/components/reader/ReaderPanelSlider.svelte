<script lang="ts">
  /**
   * The reader panels' slider: a label and its value on one line, a thin track under it. A bipolar slider
   * fills from a center tick (pitch, contrast), and a neutral value is shown quieter.
   */
  type Props = {
    label: string;
    valueLabel: string;
    value: number;
    min: number;
    max: number;
    step: number;
    oninput: (value: number) => void;
    bipolar?: boolean;
    neutral?: boolean;
    title?: string;
    ariaLabel?: string;
    disabled?: boolean;
    class?: string;
  };

  let {
    label,
    valueLabel,
    value,
    min,
    max,
    step,
    oninput,
    bipolar = false,
    neutral = false,
    title,
    ariaLabel,
    disabled = false,
    class: className = "",
  }: Props = $props();

  const pct = $derived(max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0);
  const fillLeft = $derived(bipolar ? Math.min(50, pct) : 0);
  const fillWidth = $derived(bipolar ? Math.abs(pct - 50) : pct);
</script>

<div class={["rp-sl", className, disabled && "is-disabled"]} {title}>
  <div class="hd">
    <span>{label}</span>
    <b class:zero={neutral}>{valueLabel}</b>
  </div>
  <div class="tr">
    {#if bipolar}<span class="mid" aria-hidden="true"></span>{/if}
    <i aria-hidden="true" style:left="{fillLeft}%" style:width="{fillWidth}%"></i>
    <input
      type="range"
      {min}
      {max}
      {step}
      {value}
      {disabled}
      aria-label={ariaLabel ?? label}
      oninput={(event) => oninput(Number(event.currentTarget.value))}
    />
  </div>
</div>

<style>
  .rp-sl {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 2px 0 4px;
  }

  .hd {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
    line-height: 18px;
    color: var(--ep-ink-2);
  }

  .hd b {
    font-size: 12px;
    line-height: 18px;
    font-weight: 600;
    color: var(--ep-ink-1);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hd b.zero {
    color: var(--ep-ink-3);
    font-weight: 500;
  }

  .tr {
    position: relative;
    height: 3px;
    border-radius: var(--component-reader-pill-radius);
    background: var(--ep-track);
  }

  .mid {
    position: absolute;
    left: 50%;
    top: -3px;
    width: 1px;
    height: 9px;
    background: var(--ep-ink-3);
    pointer-events: none;
  }

  i {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 2px;
    background: var(--ep-accent);
    pointer-events: none;
  }

  /* the input reaches half a thumb past both ends so its thumb's center lands exactly on the value, as drawn */
  input {
    position: absolute;
    top: -6px;
    left: calc(var(--component-reader-range-thumb-size) / -2);
    width: calc(100% + var(--component-reader-range-thumb-size));
    height: 15px;
    margin: 0;
    padding: 0;
    background: transparent;
    appearance: none;
    -webkit-appearance: none;
    cursor: default;
  }

  input::-webkit-slider-runnable-track {
    height: 15px;
    background: transparent;
  }

  input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: var(--component-reader-range-thumb-size);
    height: var(--component-reader-range-thumb-size);
    margin-top: calc((15px - var(--component-reader-range-thumb-size)) / 2);
    border-radius: var(--ep-radius-control-thumb);
    background: var(--ep-ink-1);
    box-shadow: var(--reader-control-shadow);
  }

  .rp-sl .tr input:focus-visible {
    outline: 0;
    box-shadow: none;
  }

  .rp-sl .tr input:focus-visible::-webkit-slider-thumb {
    box-shadow: var(--reader-focus-ring);
  }

  .is-disabled {
    opacity: 0.4;
  }
</style>
