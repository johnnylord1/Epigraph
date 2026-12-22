<script lang="ts">
  interface Props {
    checked?: boolean;
    disabled?: boolean;
    label: string;
    className?: string;
    onchange?: (checked: boolean) => void;
  }

  let {
    checked = false,
    disabled = false,
    label,
    className = "",
    onchange,
  }: Props = $props();

  function toggle(event: MouseEvent) {
    event.stopPropagation();
    if (disabled) return;
    onchange?.(!checked);
  }
</script>

<button
  type="button"
  role="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  class={`ep-sw ${className}`.trim()}
  class:is-on={checked}
  onclick={toggle}
></button>

<style>
  /* A line with a dot, like the app's sliders: no filled track to read as a box or a pill. */
  .ep-sw {
    position: relative;
    display: inline-block;
    flex: none;
    width: 30px;
    height: 18px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: default;
    transition: opacity 140ms var(--ep-ease-out);
  }

  .ep-sw::before {
    content: "";
    position: absolute;
    top: 8px;
    left: 0;
    right: 0;
    height: 2px;
    background: color-mix(in oklch, var(--ep-ink-1) 22%, transparent);
    transition: background-color 160ms var(--ep-ease-out);
  }

  .ep-sw::after {
    content: "";
    position: absolute;
    top: 4px;
    left: 0;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    /* Opaque, so the line never shows through the dot. */
    background: color-mix(in oklch, var(--ep-ink-1) 58%, var(--ep-bg-canvas));
    transition: transform 180ms var(--ep-ease-out), background-color 160ms var(--ep-ease-out);
  }

  .ep-sw.is-on::before {
    background: var(--ep-accent);
  }

  .ep-sw.is-on::after {
    transform: translateX(20px);
    background: var(--ep-accent);
  }

  .ep-sw:hover::after {
    background: color-mix(in oklch, var(--ep-ink-1) 85%, var(--ep-bg-canvas));
  }

  .ep-sw.is-on:hover::before,
  .ep-sw.is-on:hover::after {
    background: color-mix(in oklch, var(--ep-accent) 70%, var(--ep-ink-1));
  }

  .ep-sw:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
  }

  .ep-sw:disabled {
    opacity: 0.38;
    pointer-events: none;
  }
</style>
