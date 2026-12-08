<script lang="ts">
  import { Trash } from "phosphor-svelte";
  import { onMount } from "svelte";
  import { createDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";

  type Props = { title: string; onConfirm: () => void; onClose: () => void };
  let { title, onConfirm, onClose }: Props = $props();
  let overlayEl = $state<HTMLDivElement | null>(null);
  let modalEl = $state<HTMLDivElement | null>(null);
  let cancelButtonEl = $state<HTMLButtonElement | null>(null);

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") onClose();
  }

  $effect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  onMount(() => {
    if (!overlayEl || !modalEl) return;
    return createDialogFocusBoundary({ dialog: modalEl, isolationRoot: overlayEl, initialFocus: cancelButtonEl });
  });
</script>

<div bind:this={overlayEl} class="removal-overlay" data-library-confirm>
  <button class="removal-backdrop" type="button" aria-label="Close removal dialog" onclick={onClose}></button>
  <div bind:this={modalEl} class="removal-dialog" role="dialog" aria-modal="true" aria-labelledby="removal-title" tabindex="-1">
    <div class="removal-heading"><Trash size={16} weight="regular" aria-hidden="true" /><h2 id="removal-title">Remove {title}?</h2></div>
    <p>{title} will leave your library. Your reading progress and downloads stay on this device.</p>
    <footer>
      <button bind:this={cancelButtonEl} type="button" class="removal-cancel" onclick={onClose}>Cancel</button>
      <button type="button" class="removal-confirm" onclick={onConfirm}>Remove from library</button>
    </footer>
  </div>
</div>

<style>
  .removal-overlay { position: fixed; inset: 0; z-index: var(--component-library-modal-z-index, 1000); display: grid; place-items: center; padding: 24px; }
  .removal-backdrop { position: absolute; inset: 0; background: var(--ep-scrim); }
  .removal-dialog {
    position: relative;
    width: min(440px, 100%);
    padding: 22px 24px 18px;
    color: var(--ep-ink-1);
    background: var(--ep-win-fill);
    background-color: var(--ep-bg-canvas);
    border-top: 1px solid var(--ep-line);
    border-radius: var(--ep-radius-lg);
    animation: removal-in 160ms var(--ep-ease-out) both;
  }
  .removal-dialog:focus { outline: none; }
  .removal-heading { display: flex; align-items: center; gap: 9px; }
  .removal-heading :global(svg) { flex: none; color: var(--ep-danger); }
  .removal-heading h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 20px; }
  .removal-dialog > p { margin: 10px 0 0; color: var(--ep-ink-2); font-size: 12.5px; line-height: 18px; }
  .removal-dialog footer { display: flex; justify-content: flex-end; gap: 18px; margin-top: 22px; }
  .removal-dialog footer button { min-height: 28px; padding: 0 2px; color: var(--ep-ink-2); background: transparent; font-size: 12.5px; font-weight: 500; }
  .removal-dialog footer button:hover { color: var(--ep-ink-1); }
  .removal-dialog footer .removal-confirm { color: var(--ep-danger); }
  .removal-dialog footer button:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: 3px; }
  @keyframes removal-in { from { opacity: 0; translate: 0 4px; } to { opacity: 1; translate: 0 0; } }
  @media (prefers-reduced-motion: reduce) { .removal-dialog { animation-duration: 1ms; } }
</style>
