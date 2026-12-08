<script lang="ts">
  import { onMount } from "svelte";
  import { Check, DeviceMobile, Pause, Warning } from "phosphor-svelte";
  import type { SyncdPairedDeviceView, SyncdSyncProgress } from "../../lib/syncdDesktop";
  import type { NotFoundWorkView } from "../../lib/syncdNotFoundWorks";

  let {
    device,
    progress,
    waitingWorks = [],
    onClose,
    onPairAgain,
  }: {
    device: SyncdPairedDeviceView | null;
    progress: SyncdSyncProgress | null;
    waitingWorks?: NotFoundWorkView[];
    onClose: () => void;
    onPairAgain: () => void;
  } = $props();

  const dayMs = 24 * 60 * 60 * 1000;
  const inactiveDays = $derived(device?.lastSeenAtMs == null ? null : Math.max(0, Math.floor((Date.now() - device.lastSeenAtMs) / dayMs)));
  const isInactive = $derived(Boolean(device && (device.inactive || (inactiveDays !== null && inactiveDays >= 30))));
  const pendingCount = $derived((progress?.pendingProjections ?? 0) + (progress?.pendingTrackerLogins ?? 0) + (progress?.pendingDetails ?? 0));
  const hasPending = $derived(pendingCount > 0 || (progress?.pendingUploads ?? 0) > 0 || (progress?.pendingCatalogProjections ?? 0) > 0);
  const status = $derived(
    !device ? "No device paired"
      : isInactive ? `Unused for ${inactiveDays ?? 30} days`
        : !progress ? "Sync status unavailable"
          : hasPending ? "Changes waiting"
            : progress.pendingUploads == null ? "Waiting for device"
              : "Synced and ready",
  );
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
  <button class="sync-details-scrim" type="button" aria-label="Close sync details" onclick={onClose}></button>
  <dialog class="sync-details-dialog" open bind:this={dialogElement} aria-modal="true" aria-labelledby="sync-details-title" tabindex="-1" onkeydown={handleKeydown}>
    <header class="sync-details-dialog__header">
      <span class="sync-details-dialog__icon" aria-hidden="true"><DeviceMobile size={21} weight="regular" /></span>
      <div class="sync-details-dialog__heading">
        <h2 id="sync-details-title">Sync details</h2>
        {#if device}<p>{device.deviceName}</p>{/if}
      </div>
    </header>

    {#if !device}
      <div class="sync-details-dialog__empty">
        <p>No device paired</p>
        <span>Pair your phone to keep reading progress in sync.</span>
      </div>
      <footer class="sync-details-dialog__footer">
        <button class="sync-details-dialog__action" type="button" onclick={onPairAgain}>Pair a phone</button>
      </footer>
    {:else}
      <div class="sync-details-dialog__body">
        <div class="sync-details-dialog__summary">
          <span class="sync-details-dialog__state-icon" class:is-inactive={isInactive}>
            {#if isInactive}<Pause size={15} weight="bold" aria-hidden="true" />{:else if hasPending || !progress || progress.pendingUploads == null}<Warning size={15} weight="regular" aria-hidden="true" />{:else}<Check size={15} weight="bold" aria-hidden="true" />{/if}
          </span>
          <span>{status}</span>
        </div>

        <div class="sync-details-dialog__counts" aria-label="Sync activity">
          <div><strong>{progress?.pendingProjections ?? 0}</strong><span>Library changes</span></div>
          <div><strong>{progress?.pendingUploads == null ? "—" : progress.pendingUploads}</strong><span>Uploads</span></div>
          <div><strong>{progress?.pendingTrackerLogins ?? 0}</strong><span>Trackers</span></div>
          <div><strong>{progress?.pendingDetails ?? 0}</strong><span>Details to fetch</span></div>
        </div>

        {#if waitingWorks.length}
          <section class="sync-details-dialog__waiting" aria-labelledby="sync-details-waiting">
            <h3 id="sync-details-waiting">Waiting for a source</h3>
            {#each waitingWorks as work (work.key)}
              <div class="sync-details-dialog__work">
                <strong>{work.title}</strong>
                <span>{work.sourceName ?? "Source unavailable"} · {work.changes} {work.changes === 1 ? "change" : "changes"}</span>
              </div>
            {/each}
          </section>
        {/if}

        <dl class="sync-details-dialog__device">
          <div><dt>Device</dt><dd>{device.deviceName}</dd></div>
          <div><dt>Platform</dt><dd>{device.platform === "android" ? "Android" : device.platform === "desktop" ? "Desktop" : "Unknown"}</dd></div>
          <div><dt>Profile</dt><dd>{device.profileId}</dd></div>
          <div><dt>Access</dt><dd>{device.grantedScopes.length} permissions</dd></div>
        </dl>
      </div>
      {#if isInactive}<footer class="sync-details-dialog__footer">
        <button class="sync-details-dialog__action" type="button" onclick={onPairAgain}>Pair again</button>
      </footer>{/if}
    {/if}
  </dialog>
</div>

<style>
  .sync-details-overlay { position: fixed; inset: 0; z-index: var(--z-modal); display: grid; place-items: center; padding: var(--sp-4); }
  .sync-details-scrim { position: absolute; inset: 0; border: 0; background: var(--ep-scrim); cursor: default; }
  .sync-details-dialog { position: relative; display: flex; flex-direction: column; width: min(32.5rem, 100%); max-height: min(42rem, 100%); overflow: auto; margin: auto; padding: 0; color: var(--ep-ink-1); background: var(--ep-bg-canvas); border: 1px solid var(--ep-line); border-radius: var(--radius-lg); box-shadow: var(--ep-shadow-overlay); }
  .sync-details-dialog__header { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--ep-line); }
  .sync-details-dialog__icon { display: grid; place-items: center; width: var(--sp-6); height: var(--sp-6); flex: none; color: var(--ep-ink-2); }
  .sync-details-dialog__heading { min-width: 0; flex: 1; }
  .sync-details-dialog__heading h2 { margin: 0; font-size: var(--text-sm); font-weight: var(--weight-semibold); }
  .sync-details-dialog__heading p { margin: var(--sp-1) 0 0; color: var(--ep-ink-3); font-size: var(--text-xs); }
  .sync-details-dialog__body { min-height: 0; overflow: auto; padding: var(--sp-4) var(--sp-5); }
  .sync-details-dialog__empty { display: grid; justify-items: start; gap: var(--sp-1); padding: var(--sp-4) var(--sp-5); color: var(--ep-ink-3); }
  .sync-details-dialog__empty p { margin: 0; color: var(--ep-ink-1); font-size: var(--text-sm); font-weight: var(--weight-medium); }
  .sync-details-dialog__empty span { max-width: 30rem; font-size: var(--text-xs); }
  .sync-details-dialog__summary { display: flex; align-items: center; gap: var(--sp-2); min-height: var(--sp-10); color: var(--ep-ink-2); font-size: var(--text-sm); }
  .sync-details-dialog__state-icon { display: grid; place-items: center; width: var(--sp-6); height: var(--sp-6); color: var(--ep-ok); }
  .sync-details-dialog__state-icon.is-inactive { color: var(--ep-warn); }
  .sync-details-dialog__action { flex: none; padding: var(--sp-1) 0; color: var(--ep-accent); background: transparent; border: 0; font: inherit; font-size: var(--text-sm); cursor: pointer; }
  .sync-details-dialog__action { margin-left: auto; }
  .sync-details-dialog__action:hover { color: var(--ep-ink-1); }
  .sync-details-dialog__counts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-2); padding: var(--sp-3) 0; border-top: 1px solid var(--ep-line); border-bottom: 1px solid var(--ep-line); }
  .sync-details-dialog__counts div { display: grid; gap: var(--sp-1); }
  .sync-details-dialog__counts strong { color: var(--ep-ink-1); font-size: var(--text-lg); font-weight: var(--weight-medium); font-variant-numeric: tabular-nums; }
  .sync-details-dialog__counts span { color: var(--ep-ink-3); font-size: var(--text-xs); }
  .sync-details-dialog__waiting { padding: var(--sp-3) 0; border-bottom: 1px solid var(--ep-line); }
  .sync-details-dialog__waiting h3 { margin: 0 0 var(--sp-2); color: var(--ep-ink-3); font-size: var(--text-xs); font-weight: var(--weight-medium); }
  .sync-details-dialog__work { display: flex; align-items: baseline; gap: var(--sp-3); min-height: var(--sp-8); }
  .sync-details-dialog__work strong { min-width: 0; flex: 1; overflow: hidden; color: var(--ep-ink-1); font-size: var(--text-sm); font-weight: var(--weight-medium); text-overflow: ellipsis; white-space: nowrap; }
  .sync-details-dialog__work span { flex: none; color: var(--ep-ink-3); font-size: var(--text-xs); }
  .sync-details-dialog__device { display: grid; gap: var(--sp-2); margin: 0; padding-top: var(--sp-3); }
  .sync-details-dialog__device div { display: flex; justify-content: space-between; gap: var(--sp-3); }
  .sync-details-dialog__device dt { color: var(--ep-ink-3); font-size: var(--text-xs); }
  .sync-details-dialog__device dd { max-width: 65%; margin: 0; overflow: hidden; color: var(--ep-ink-2); font-size: var(--text-xs); text-overflow: ellipsis; white-space: nowrap; }
  .sync-details-dialog__footer { display: flex; align-items: center; justify-content: flex-end; padding: var(--sp-3) var(--sp-5); border-top: 1px solid var(--ep-line); }
  @media (max-width: 560px) {
    .sync-details-overlay { padding: var(--sp-2); }
    .sync-details-dialog__header,
    .sync-details-dialog__body,
    .sync-details-dialog__footer { padding-inline: var(--sp-3); }
    .sync-details-dialog__work { display: grid; gap: var(--sp-1); padding: var(--sp-1) 0; }
  }
</style>
