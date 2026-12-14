<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { onMount } from "svelte";
  import { getCurrentWindow, type TauriWindow as Window } from "../../lib/bridge";

  let { variant = "inline" }: { variant?: "inline" | "titlebar" } = $props();
  let win: Window | null = null;
  let maximized = $state(false);
  const maximizeLabel = $derived(maximized ? $_("ui_restoreWindow") : $_("ui_maximize"));

  onMount(() => {
    try {
      win = getCurrentWindow();
    } catch {
      return;
    }
    // Legacy page-level controls are hidden underneath the persistent title bar.
    if (variant !== "titlebar") return;
    let request = 0;
    const refresh = async () => {
      const id = ++request;
      const value = await win?.isMaximized?.().catch(() => undefined);
      if (id === request && value !== undefined) maximized = value;
    };
    void refresh();
    const listener = win.onResized?.(refresh).catch(() => undefined);
    return () => {
      request++;
      void listener?.then((unlisten) => unlisten?.());
    };
  });

  async function minimizeWindow() {
    if (!win) return;
    await win.minimize().catch(() => {});
  }

  async function toggleMaximizeWindow() {
    if (!win) return;
    await win.toggleMaximize().catch(() => {});
  }

  async function closeWindow() {
    if (!win) return;
    await win.close().catch(() => {});
  }
</script>

<div class="window-controls-inline" class:window-controls-inline--titlebar={variant === "titlebar"} data-no-window-drag aria-label={$_("ui_windowControls")}>
  <button type="button" class="window-controls-inline__btn" onclick={minimizeWindow} title={$_("ui_minimize")} aria-label={$_("ui_minimize")}>
    {#if variant === "titlebar"}<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5h10" /></svg>{:else}<span class="material-symbols-outlined" aria-hidden="true">remove</span>{/if}
  </button>

  <button type="button" class="window-controls-inline__btn" onclick={toggleMaximizeWindow} title={maximizeLabel} aria-label={maximizeLabel}>
    {#if variant === "titlebar"}
      <svg viewBox="0 0 14 14" aria-hidden="true">
        <path d={maximized ? "M4.5 4.5v-3h8v8h-3M1.5 4.5h8v8h-8z" : "M2.5 2.5h9v9h-9z"} />
      </svg>
    {:else}
      <span class="material-symbols-outlined" aria-hidden="true">crop_square</span>
    {/if}
  </button>

  <button
    type="button"
    class="window-controls-inline__btn window-controls-inline__btn--close"
    onclick={closeWindow}
    title={$_("ui_close_bbfa773e")}
    aria-label={$_("ui_close_bbfa773e")}
  >
    {#if variant === "titlebar"}<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12" /></svg>{:else}<span class="material-symbols-outlined" aria-hidden="true">close</span>{/if}
  </button>
</div>

<style>
  .window-controls-inline {
    display: inline-flex;
    align-items: center;
    gap: var(--component-window-inline-gap);
  }

  .window-controls-inline__btn {
    width: var(--component-window-inline-button-size);
    height: var(--component-window-inline-button-size);
    min-width: var(--component-window-inline-button-size);
    padding: 0;
    line-height: 0;
    border: none;
    border-radius: var(--component-window-inline-button-radius);
    background: transparent;
    color: var(--component-window-control-fg);
    cursor: default;
    transition: var(--component-window-inline-button-transition);
  }

  .window-controls-inline__btn:hover {
    color: var(--component-window-control-fg-hover);
    background: var(--component-window-control-bg-hover);
  }

  .window-controls-inline__btn:active {
    transform: var(--component-window-inline-button-active-transform);
  }

  .window-controls-inline__btn:focus-visible {
    outline: none;
    box-shadow: var(--component-window-inline-focus-ring);
  }

  .window-controls-inline__btn .material-symbols-outlined {
    font-size: var(--component-window-inline-icon-size);
    line-height: 1;
  }

  .window-controls-inline__btn--close:hover {
    color: var(--component-window-control-close-fg-hover);
    background: var(--component-window-control-close-bg-hover);
  }
  .window-controls-inline--titlebar {
    --component-window-inline-button-radius: 0;
    --component-window-inline-button-active-transform: none;
    --component-window-control-fg: var(--ep-ink-2);
    --component-window-control-fg-hover: var(--ep-ink-1);
    --component-window-control-bg-hover: var(--ep-hover);
    --component-window-control-close-bg-hover: var(--ep-danger);
    --component-window-control-close-fg-hover: var(--ep-on-danger);
    gap: 0;
    flex: 0 0 auto;
  }
  .window-controls-inline--titlebar svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
    pointer-events: none;
  }
  .window-controls-inline--titlebar .window-controls-inline__btn {
    display: grid;
    place-items: center;
    width: var(--ep-caption-w, 46px);
    min-width: var(--ep-caption-w, 46px);
    height: var(--ep-tb-h, 44px);
  }
</style>
