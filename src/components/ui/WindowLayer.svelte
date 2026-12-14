<script lang="ts" module>
  export type WindowLayerVariant =
    | "popover"
    | "titled"
    | "menu"
    | "dialog"
    | "reader-frost";

  export type WindowDialogSize = "s" | "m" | "l" | "preview" | "wide" | "migrate";
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    open?: boolean;
    variant?: WindowLayerVariant;
    size?: WindowDialogSize;
    title?: string;
    subtitle?: string;
    scrim?: boolean;
    litHue?: number | null;
    closeOnEsc?: boolean;
    closeOnOutside?: boolean;
    ariaLabel?: string;
    className?: string;
    onclose?: () => void;
    headerRight?: Snippet;
    children: Snippet;
    footer?: Snippet;
  }

  let {
    open = true,
    variant = "popover",
    size = "m",
    title,
    subtitle,
    scrim = variant === "dialog",
    litHue = null,
    closeOnEsc = true,
    closeOnOutside = true,
    ariaLabel,
    className = "",
    onclose,
    headerRight,
    children,
    footer,
  }: Props = $props();

  let panelEl = $state<HTMLDivElement | null>(null);

  function handleWindowKeydown(event: KeyboardEvent) {
    if (!open || !closeOnEsc || !onclose) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      onclose();
    }
  }

  function handleScrimClick(event: MouseEvent) {
    if (!closeOnOutside || !onclose) return;
    if (event.target === event.currentTarget) {
      onclose();
    }
  }

  const isDialog = $derived(variant === "dialog");
  const isTitled = $derived(variant === "titled");
  const isMenu = $derived(variant === "menu");
  const isReaderFrost = $derived(variant === "reader-frost");
  const litStyle = $derived(
    typeof litHue === "number" && Number.isFinite(litHue)
      ? `--ep-lit-hue: ${Math.round(litHue)};`
      : "",
  );
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
  {#if scrim}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="ep-wl-backdrop" onclick={handleScrimClick}>
      <div
        bind:this={panelEl}
        class="ep-wl ep-wl--dialog ep-wl--{size} ep-layer--dlg {litHue !== null ? 'is-lit' : ''} {className}"
        style={litStyle}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title}
      >
        {@render children()}
        {#if footer}
          <div class="ep-wl__foot">
            {@render footer()}
          </div>
        {/if}
      </div>
    </div>
  {:else}
    <div
      bind:this={panelEl}
      class="ep-wl {isReaderFrost ? 'ep-layer--reader-frost ep-wl--reader' : isDialog ? `ep-layer--dlg ep-wl--dialog ep-wl--${size}` : isTitled ? 'ep-layer ep-layer--titled ep-wl--titled' : 'ep-layer'} {isMenu ? 'ep-wl--menu' : ''} {litHue !== null ? 'is-lit' : ''} {className}"
      style={litStyle}
      role={isMenu ? "menu" : isDialog ? "dialog" : "region"}
      aria-label={ariaLabel ?? title}
    >
      {#if title}
        <div class="ep-wl__head">
          <b class="ep-wl__title">{title}</b>
          {#if subtitle}
            <em class="ep-wl__sub">{subtitle}</em>
          {/if}
          {#if headerRight}
            <div class="ep-wl__right">
              {@render headerRight()}
            </div>
          {/if}
        </div>
      {/if}
      {@render children()}
      {#if footer}
        <div class="ep-wl__foot">
          {@render footer()}
        </div>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .ep-wl-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--ep-scrim);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
  }

  .ep-wl {
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    max-height: calc(100vh - 48px);
    overflow-y: auto;
  }

  .ep-wl--menu {
    width: 238px;
    padding: 6px;
  }

  .ep-wl--titled {
    padding: 18px 20px;
  }

  .ep-wl--reader {
    padding: 20px;
  }

  .ep-wl--dialog {
    position: relative;
    padding: 30px 32px 26px;
    max-width: calc(100vw - 48px);
  }

  .ep-wl--s { width: 440px; }
  .ep-wl--m { width: 520px; }
  .ep-wl--l { width: 600px; }
  .ep-wl--preview { width: 700px; }
  .ep-wl--wide { width: 880px; }
  .ep-wl--migrate { width: 900px; }

  .ep-wl__head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 16px;
  }

  .ep-wl__title {
    font: 600 14px/18px var(--ep-font-ui);
    letter-spacing: -0.012em;
    color: var(--ep-ink-1);
  }

  .ep-wl__sub {
    font-style: normal;
    font-size: 12px;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ep-wl__right {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ep-ink-3);
  }

  .ep-wl__foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 28px;
  }
</style>
