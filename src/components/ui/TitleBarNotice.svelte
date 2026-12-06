<script lang="ts">
  import { onDestroy } from "svelte";
  import { Check, Info, WarningCircle, DownloadSimple, X } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { store, dismissToast, type Toast, type ToastAction } from "../../store/state.svelte";

  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const timerVersions = new Map<string, number>();

  const visibleToasts = $derived(store.toasts.filter((toast) => !toast.hidden));
  // Show at most one quiet notice in the title bar at a time (prefer non-progress confirmations, else latest).
  const activeNotice = $derived.by(() => {
    if (visibleToasts.length === 0) return null;
    for (let i = visibleToasts.length - 1; i >= 0; i -= 1) {
      if (!visibleToasts[i].progress?.active) return visibleToasts[i];
    }
    return visibleToasts[visibleToasts.length - 1];
  });

  function schedule(t: Toast) {
    const version = t.updatedAt ?? 0;
    if (timers.has(t.id) && timerVersions.get(t.id) === version) return;
    const existing = timers.get(t.id);
    if (existing) clearTimeout(existing);
    const dur = t.duration ?? 3500;
    if (dur === 0) return;
    timerVersions.set(t.id, version);
    timers.set(t.id, setTimeout(() => dismissToast(t.id), dur));
  }

  $effect(() => {
    store.toasts.forEach(schedule);
    for (const id of timers.keys()) {
      if (!store.toasts.some((t) => t.id === id)) {
        clearTimeout(timers.get(id));
        timers.delete(id);
        timerVersions.delete(id);
      }
    }
  });

  onDestroy(() => {
    timers.forEach(clearTimeout);
    timers.clear();
    timerVersions.clear();
  });

  function runAction(t: Toast, action: ToastAction, event: MouseEvent) {
    event.stopPropagation();
    action.run();
    if (!t.progress?.active) dismissToast(t.id);
  }

  const primaryAction = $derived(activeNotice?.action ?? activeNotice?.actions?.[0] ?? null);
</script>

{#if activeNotice}
  <div
    class="ep-notice"
    class:ep-notice--error={activeNotice.kind === "error"}
    class:ep-notice--info={activeNotice.kind === "info" || activeNotice.kind === "download"}
    role={activeNotice.kind === "error" ? "alert" : "status"}
    aria-live="polite"
    data-no-window-drag
    style:--notice-duration={`${activeNotice.duration ?? 3500}ms`}
  >
    <span class="ep-notice__icon" aria-hidden="true">
      {#if activeNotice.kind === "error"}
        <WarningCircle size={15} weight="regular" />
      {:else if activeNotice.kind === "download"}
        <DownloadSimple size={15} weight="regular" />
      {:else if activeNotice.kind === "info"}
        <Info size={15} weight="regular" />
      {:else}
        <Check size={15} weight="bold" />
      {/if}
    </span>
    <span class="ep-notice__text ep-trunc">
      {activeNotice.title}
      {#if activeNotice.body}
        <span class="ep-notice__sub"> · {activeNotice.body}</span>
      {/if}
    </span>
    {#if primaryAction}
      <button
        type="button"
        class="ep-notice__act"
        onclick={(event) => runAction(activeNotice, primaryAction, event)}
      >
        {primaryAction.label}
      </button>
    {/if}
    <button
      type="button"
      class="ep-notice__x"
      aria-label={$_("ui_dismissNotification")}
      onclick={() => dismissToast(activeNotice.id)}
    >
      <X size={13} weight="regular" aria-hidden="true" />
    </button>
    {#if (activeNotice.duration ?? 3500) > 0}
      {#key activeNotice.updatedAt}
        <span class="ep-notice__cd" aria-hidden="true"><i></i></span>
      {/key}
    {:else if typeof activeNotice.progress?.percent === "number"}
      <span class="ep-notice__cd ep-notice__cd--static" aria-hidden="true">
        <i style:width={`${Math.max(0, Math.min(100, activeNotice.progress.percent))}%`}></i>
      </span>
    {/if}
  </div>
{/if}

<style>
  .ep-notice {
    position: absolute;
    left: 50%;
    top: calc((var(--ep-tb-h, 44px) - 28px) / 2);
    transform: translateX(-50%);
    max-width: min(520px, calc(100% - 260px));
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 28px;
    padding: 0 12px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-hover);
    font-size: 13px;
    line-height: 18px;
    color: var(--ep-ink-1);
    white-space: nowrap;
    overflow: hidden;
    animation: ep-notice-in 180ms var(--ep-ease-out) both;
  }

  .ep-notice:has(.ep-notice__act, .ep-notice__x) {
    padding-right: 4px;
  }

  .ep-notice__icon {
    display: grid;
    place-items: center;
    flex: none;
    color: var(--ep-ok);
  }

  .ep-notice--error .ep-notice__icon {
    color: var(--ep-danger);
  }

  .ep-notice--info .ep-notice__icon {
    color: var(--ep-accent);
  }

  .ep-notice__text {
    min-width: 0;
    font-weight: 500;
  }

  .ep-notice__sub {
    color: var(--ep-ink-3);
    font-weight: 400;
  }

  .ep-notice__act {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-accent);
    font-size: 12.5px;
    font-weight: 500;
    flex: none;
    transition: background-color 120ms var(--ep-ease-out), color 120ms var(--ep-ease-out);
  }

  .ep-notice__act:hover {
    background: var(--ep-hover);
    color: var(--ep-ink-1);
  }

  .ep-notice__x {
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-3);
    flex: none;
    transition: color 120ms var(--ep-ease-out), background-color 120ms var(--ep-ease-out);
  }

  .ep-notice__x:hover {
    color: var(--ep-ink-1);
    background: var(--ep-hover);
  }

  .ep-notice__cd {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    pointer-events: none;
  }

  .ep-notice__cd i {
    display: block;
    width: 100%;
    height: 100%;
    background: var(--ep-accent);
    opacity: 0.7;
    transform-origin: left;
    animation: ep-notice-life var(--notice-duration, 3500ms) linear forwards;
  }

  .ep-notice__cd--static i {
    animation: none;
    transition: width 200ms var(--ep-ease-out);
  }

  @keyframes ep-notice-in {
    from {
      opacity: 0;
      transform: translate(-50%, -4px);
    }
  }

  @keyframes ep-notice-life {
    from { transform: scaleX(1); }
    to { transform: scaleX(0); }
  }
</style>
