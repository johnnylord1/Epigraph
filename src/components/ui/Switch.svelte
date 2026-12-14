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
  .ep-sw {
    position: relative;
    display: inline-block;
    flex: none;
    width: 30px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-cover);
    background: var(--ep-track);
    cursor: default;
    transition: background-color 160ms var(--ep-ease-out), opacity 140ms var(--ep-ease-out);
  }

  .ep-sw::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 12px;
    height: 12px;
    border-radius: var(--ep-radius-control-thumb);
    background: color-mix(in oklch, var(--ep-ink-1) 55%, transparent);
    transition: transform 180ms var(--ep-ease-out), background-color 160ms var(--ep-ease-out);
  }

  .ep-sw.is-on {
    background: var(--ep-accent);
  }

  .ep-sw.is-on::after {
    transform: translateX(12px);
    background: var(--ep-on-accent);
  }

  /* controls.html hover: the off thumb brightens, the on track lightens toward ink */
  .ep-sw:hover::after {
    background: color-mix(in oklch, var(--ep-ink-1) 80%, transparent);
  }

  .ep-sw.is-on:hover {
    background: color-mix(in oklch, var(--ep-accent) 70%, var(--ep-ink-1));
  }

  .ep-sw.is-on:hover::after {
    background: var(--ep-on-accent);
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
