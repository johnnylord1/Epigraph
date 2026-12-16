<script lang="ts">
  import { onMount } from "svelte";
  import { DeviceMobile, HardDrive } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { syncdDeviceStatus, syncdWhen } from "../../lib/syncdDeviceStatus";
  import type { SyncdPairedDeviceView, SyncdSyncProgress } from "../../lib/syncdDesktop";
  import type { NotFoundWorkView } from "../../lib/syncdNotFoundWorks";
  import SyncStatusList from "./SyncStatusList.svelte";

  let {
    device,
    progress,
    waitingWorks = [],
    paused = false,
    lastSyncAtMs = null,
    onClose,
    onPairAgain,
    onAllDetails,
    onTogglePause,
    onFind,
  }: {
    device: SyncdPairedDeviceView | null;
    progress: SyncdSyncProgress | null;
    waitingWorks?: NotFoundWorkView[];
    paused?: boolean;
    lastSyncAtMs?: number | null;
    onClose: () => void;
    onPairAgain: () => void;
    onAllDetails?: () => void;
    /** Left out when there is no sync session to pause. */
    onTogglePause?: () => void;
    onFind?: (work: NotFoundWorkView) => void;
  } = $props();

  const status = $derived(device ? syncdDeviceStatus(device, paused) : null);
  const isPhone = $derived(/android|ios|phone|tablet/i.test(device?.platform ?? ""));
  let dialogElement: HTMLElement | null = null;

  onMount(() => {
    dialogElement?.focus();
  });

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Tab" && dialogElement) {
      const focusable = Array.from(dialogElement.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        dialogElement.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogElement)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }
</script>

<div class="sync-details-overlay" role="presentation">
  <button class="ep-scrim sync-details-scrim" type="button" tabindex="-1" aria-label={$_("common_close")} onclick={onClose}></button>
  <dialog class="sync-details" open bind:this={dialogElement} aria-modal="true" aria-label={$_("syncd_live_title")} tabindex="-1" onkeydown={handleKeydown}>
    {#if device && status}
      <header class="sync-details__head">
        <span class="sync-details__icon" aria-hidden="true">{#if isPhone}<DeviceMobile size={22} />{:else}<HardDrive size={22} />{/if}</span>
        <div>
          <h2>{device.deviceName}</h2>
          <p><span class={["ep-dot", status.tone !== "off" && `ep-dot--${status.tone}`]} aria-hidden="true"></span>{status.detail}</p>
        </div>
      </header>
      <SyncStatusList {device} {progress} {waitingWorks} {paused} {onFind} />
      <footer class="sync-details__foot">
        {#if !status.inactive && lastSyncAtMs}<span class="sync-details__note">{$_("syncd_live_lastSync", { when: syncdWhen(lastSyncAtMs) })}</span>{/if}
        {#if onAllDetails}<button class="sync-details__link" type="button" onclick={onAllDetails}>{$_("syncd_live_allDetails")}</button>{/if}
        {#if status.inactive}
          <button class="ep-btn sync-details__action" type="button" onclick={onPairAgain}>{$_("syncd_pairAgain")}</button>
        {:else if onTogglePause}
          <button class="sync-details__link" type="button" onclick={onTogglePause}>{paused ? $_("syncd_pane_resume") : $_("syncd_pane_pause")}</button>
        {/if}
      </footer>
    {:else}
      <h2>{$_("syncd_live_noDevice")}</h2>
      <p class="sync-details__hint">{$_("syncd_live_noDeviceHint")}</p>
      <footer class="sync-details__foot">
        <button class="ep-btn ep-btn--primary sync-details__action" type="button" onclick={onPairAgain}>{$_("syncd_live_pairPhone")}</button>
      </footer>
    {/if}
  </dialog>
</div>

<style>
  .sync-details-overlay { position: fixed; z-index: var(--z-modal); inset: 0; display: grid; place-items: center; padding: 32px; }
  .sync-details-scrim { width: 100%; padding: 0; border: 0; cursor: default; }
  .sync-details {
    position: relative;
    z-index: 21;
    box-sizing: border-box;
    width: min(520px, 100%);
    max-height: calc(100vh - 64px);
    margin: 0;
    padding: 30px 32px 26px;
    overflow-y: auto;
    border: 0;
    border-radius: var(--ep-radius-sheet);
    outline: none;
    background: var(--ep-win-hair), var(--ep-win-stars), var(--ep-win-fill);
    box-shadow: var(--ep-win-shadow);
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    animation: sync-details-in .2s var(--ep-ease-out);
  }
  .sync-details__head { display: flex; align-items: center; gap: 14px; }
  .sync-details__icon { display: grid; flex: none; color: var(--ep-ink-2); }
  h2 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -.018em; line-height: 26px; }
  .sync-details__head p { display: flex; align-items: center; gap: 6px; margin: 2px 0 0; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .sync-details__hint { margin: 6px 0 0; color: var(--ep-ink-2); font-size: 14px; line-height: 21px; }
  .sync-details__foot { display: flex; align-items: center; justify-content: flex-end; gap: 38px; min-height: 20px; margin-top: 28px; }
  .sync-details__note { margin-right: auto; color: var(--ep-ink-3); font-size: 13px; line-height: 20px; }
  .sync-details__link { padding: 0; border: 0; background: transparent; color: var(--ep-ink-2); font: 500 14px/20px var(--ep-font-ui); cursor: pointer; }
  .sync-details__link:hover { color: var(--ep-ink-1); }
  .sync-details__action { height: 36px; padding-inline: 18px; border-radius: 9px; font-size: 14px; }
  @media (min-width: 1600px) { .sync-details { zoom: 1.1; max-height: calc((100vh - 64px) / 1.1); } }
  @keyframes sync-details-in { from { opacity: 0; transform: translateY(6px); } }
  :global(html[data-epigraph-reduced-motion="true"]) .sync-details { animation: none; }
</style>
