<script lang="ts" module>
  export type DialogSize = "s" | "m" | "l" | "wide";
</script>

<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { createDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";
  import { _ } from "../../lib/i18n/runtime";
  import { glideHeight } from "../../lib/motion/motion";
  import { fadeWhileClipped } from "../pages/migrationFade";

  interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "children"> {
    title: string;
    /** One line under the title, in ink 2. */
    lede?: string | Snippet;
    size?: DialogSize;
    /** Replaces the plain title block, for a dialog about one work. Give its heading `titleId`. */
    header?: Snippet<[titleId: string]>;
    /** A centred question about one or more works. */
    ask?: boolean;
    /** The work's cover hue, which lights the corner behind its cover. */
    litHue?: number | null;
    /** Blocks Esc, Enter and the click outside while work that must not be cut short is running. */
    busy?: boolean;
    closeLabel?: string;
    /** Returns true when Esc only closed something inside the dialog, such as an open menu. */
    onescape?: () => boolean;
    /** The dialog's one decision. Enter runs it unless a button, link or field has the focus. */
    onconfirm?: () => void;
    onclose: () => void;
    footer?: Snippet;
    children?: Snippet;
  }

  let {
    title,
    lede,
    size = "m",
    header,
    ask = false,
    litHue = null,
    busy = false,
    closeLabel,
    onescape,
    onconfirm,
    onclose,
    footer,
    children,
    ...overlayAttributes
  }: Props = $props();

  const titleId = $props.id();
  let overlayElement: HTMLDivElement;
  let dialogElement: HTMLDivElement;

  function close() {
    if (!busy) onclose();
  }

  function enterConfirms(target: EventTarget | null) {
    if (!(target instanceof HTMLElement) || target === document.body || target === dialogElement) return true;
    return target.matches("[role='checkbox'], input[type='checkbox']");
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (onescape?.()) return;
      close();
    } else if (event.key === "Enter" && onconfirm && !event.repeat && !event.isComposing && enterConfirms(event.target)) {
      event.preventDefault();
      if (!busy) onconfirm();
    }
  }

  // The page canvas is its own stacking context under the sidebar and title bar,
  // so the scrim moves to <body> to cover the whole window.
  function portalToBody(node: HTMLElement) {
    document.body.append(node);
    return () => node.remove();
  }

  onMount(() => createDialogFocusBoundary({ dialog: dialogElement, isolationRoot: overlayElement, focusDialog: true }));
</script>

<svelte:window onkeydown={onKeydown} />

<div class="dlgAnchor">
  <div {...overlayAttributes} bind:this={overlayElement} {@attach portalToBody} class={["ep-dlg-overlay", overlayAttributes.class]}>
    <button
      class="ep-dlg-backdrop"
      type="button"
      tabindex="-1"
      aria-label={closeLabel ?? $_("common.close")}
      disabled={busy}
      onclick={close}
    ></button>
    <div
      bind:this={dialogElement}
      use:glideHeight
      class={["ep-dlg ep-layer--dlg", `ep-dlg--${size}`, ask && "is-ask", litHue !== null && "is-lit"]}
      style:--ep-lit-hue={litHue === null ? undefined : Math.round(litHue)}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabindex="-1"
    >
      <header class="ep-dlg__head">
        {#if header}
          {@render header(titleId)}
        {:else}
          <h2 id={titleId}>{title}</h2>
          {#if typeof lede === "string"}
            <p class="ep-dlg__lede">{lede}</p>
          {:else if lede}
            <p class="ep-dlg__lede">{@render lede()}</p>
          {/if}
        {/if}
      </header>
      {#if children}
        <div class="ep-dlg__body" {@attach fadeWhileClipped}>{@render children()}</div>
      {/if}
      {#if footer}
        <footer class="ep-dlg__foot">{@render footer()}</footer>
      {/if}
    </div>
  </div>
</div>

<style>
  .dlgAnchor { display: contents; }
</style>
