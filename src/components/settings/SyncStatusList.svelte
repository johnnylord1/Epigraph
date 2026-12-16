<script lang="ts">
  import { untrack } from "svelte";
  import { BookOpen, Check } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { syncdDeviceStatus } from "../../lib/syncdDeviceStatus";
  import type { SyncdPairedDeviceView, SyncdSyncProgress } from "../../lib/syncdDesktop";
  import type { NotFoundWorkView } from "../../lib/syncdNotFoundWorks";
  import { store } from "../../store/state.svelte";

  /* What one paired device is exchanging right now: the total, one row per kind of data and the
     works this computer has no source for. Shared by the title bar's Sync details and Settings. */
  let { device, progress, waitingWorks = [], paused = false, onFind }: {
    device: SyncdPairedDeviceView;
    progress: SyncdSyncProgress | null;
    waitingWorks?: NotFoundWorkView[];
    paused?: boolean;
    onFind?: (work: NotFoundWorkView) => void;
  } = $props();

  type RowState = "ok" | "busy" | "wait" | "off";

  const inactive = $derived(syncdDeviceStatus(device).inactive);
  const apply = $derived(progress?.pendingProjections ?? 0);
  const send = $derived(progress?.pendingUploads ?? 0);
  const fetching = $derived(progress?.pendingDetails ?? 0);
  const logins = $derived(progress?.pendingTrackerLogins ?? 0);
  const pending = $derived(apply + send + fetching + logins);
  const waitingChanges = $derived(waitingWorks.reduce((total, work) => total + work.changes, 0));

  /* The Core reports what is left, not the size of the batch, so the line fills from the largest
     backlog seen while this list is open. */
  const libraryLeft = $derived(apply + send + fetching);
  let peak = $state(0);
  let libraryPeak = $state(0);
  $effect.pre(() => {
    const [left, library] = [pending, libraryLeft];
    untrack(() => {
      peak = left === 0 ? 0 : Math.max(peak, left);
      libraryPeak = library === 0 ? 0 : Math.max(libraryPeak, library);
    });
  });
  const libraryShare = $derived(libraryPeak > 0 ? Math.max(0.06, 1 - libraryLeft / libraryPeak) : 0.06);
  const done = $derived(Math.max(0, peak - pending));
  const busy = $derived(!inactive && !paused && pending > 0);

  const headline = $derived(
    inactive ? $_("syncd_live_notSyncing")
      : paused ? $_("syncd_live_paused")
        : !progress ? $_("syncd_live_unavailable")
          : pending > 0 ? (done > 0 ? $_("syncd_live_syncingOf", { done, total: peak })
            : pending === 1 ? $_("syncd_live_syncingOne") : $_("syncd_live_syncing", { count: pending }))
            : progress.pendingUploads == null ? $_("syncd_live_waitingDevice", { name: device.deviceName })
              : $_("syncd_live_synced"),
  );
  const fill = $derived(busy ? Math.max(0.04, done / peak) : inactive || paused || !progress || progress.pendingUploads == null ? 0 : 1);

  function row(label: string, enabled: boolean, left: number | null, busyDetail: string, { warning = "", ring = 0 } = {}) {
    const waiting = left === null || left > 0;
    if (!enabled && !left) return { label, state: "off" as RowState, detail: $_("syncd_live_off"), value: $_("common_off"), warning: "", ring: 0 };
    if (inactive) return { label, state: "wait" as RowState, detail: $_("syncd_live_resumes"), value: $_("syncd_live_waiting"), warning: "", ring: 0 };
    if (!progress) return { label, state: "wait" as RowState, detail: $_("syncd_live_unavailable"), value: "", warning: "", ring: 0 };
    if (!waiting) return { label, state: "ok" as RowState, detail: $_("syncd_live_upToDate"), value: "", warning, ring: 0 };
    return {
      label,
      state: (ring > 0 && !paused ? "busy" : "wait") as RowState,
      detail: busyDetail,
      value: left ? $_("syncd_live_waitingCount", { count: left }) : $_("syncd_live_waiting"),
      warning,
      ring,
    };
  }

  const libraryDetail = $derived([
    apply > 0 ? $_("syncd_live_toReceive", { count: apply }) : "",
    send > 0 ? $_("syncd_live_toSend", { count: send }) : "",
    fetching > 0 ? $_("syncd_live_toFetch", { count: fetching }) : "",
  ].filter(Boolean).join(" · "));

  /* Categories, extensions and settings have no count of their own in the Core's report. They
     travel with the library changes, so they wait while those are pending. */
  const catalogLeft = $derived((progress?.pendingCatalogProjections ?? apply) > 0 ? null : 0);
  const rows = $derived([
    row($_("syncd_cat_categories"), store.settings.syncScopeCategories ?? true, catalogLeft, $_("syncd_live_withLibrary")),
    row($_("syncd_cat_library"), store.settings.syncScopeLibrary ?? true, libraryLeft, libraryDetail, {
      warning: waitingChanges > 0 ? $_("syncd_live_waitingSource", { count: waitingChanges }) : "",
      ring: libraryShare,
    }),
    row($_("syncd_cat_trackers"), store.settings.syncScopeTrackers ?? true, logins, $_("syncd_live_accounts")),
    row($_("syncd_cat_extensions"), store.settings.syncScopeExtensions ?? true, catalogLeft, $_("syncd_live_withLibrary")),
    row($_("syncd_cat_settings"), store.settings.syncScopeSettings ?? false, 0, ""),
  ]);
</script>

<div class="sync-live">
  <p class="sync-live__now" role="status">
    <span>{headline}</span>
    {#if inactive}<span class="sync-live__side">{$_("syncd_live_stopped")}</span>{/if}
  </p>
  <span class="sync-live__line" aria-hidden="true"><i data-full={fill === 1} style:transform={`scaleX(${fill})`}></i></span>
  <ul class="sync-live__rows">
    {#each rows as item (item.label)}
      <li data-state={item.state}>
        <span class="sync-live__mark" aria-hidden="true">
          {#if item.state === "ok"}<Check size={15} />{:else if item.state === "busy"}<i class="sync-live__ring" style:--sync-ring={`${Math.round(item.ring * 100)}%`}></i>{:else if item.state === "off"}<i class="sync-live__dash"></i>{:else}<i class="sync-live__wait"></i>{/if}
        </span>
        <span class="sync-live__text">
          <span class="sync-live__name">{item.label}</span>
          <span class="sync-live__detail">{item.detail}{#if item.warning}<em>{item.detail ? " · " : ""}{item.warning}</em>{/if}</span>
        </span>
        <span class="sync-live__value">{item.value}</span>
      </li>
    {/each}
  </ul>
  {#if waitingWorks.length > 0}
    <section data-testid="syncd-not-found-works">
      <h3 class="sync-live__label">{$_("syncd_live_sourceTitle")}</h3>
      <ul class="sync-live__rows">
        {#each waitingWorks as work (work.key)}
          <li data-state="work" data-testid="syncd-not-found-work">
            <span class="sync-live__mark" aria-hidden="true"><BookOpen size={15} /></span>
            <span class="sync-live__text">
              <span class="sync-live__name" title={work.title}>{work.title}</span>
              <span class="sync-live__detail">{work.sourceName ?? $_("syncd_modal_notFoundWorkSourceMissing")} · {work.changes === 1 ? $_("syncd_live_change") : $_("syncd_live_changes", { count: work.changes })}</span>
            </span>
            {#if onFind}<button class="sync-live__find" type="button" data-testid="syncd-not-found-work-find" onclick={() => onFind(work)}>{$_("syncd_live_findSource")}</button>{/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .sync-live { min-width: 0; color: var(--ep-ink-1); font-family: var(--ep-font-ui); }
  .sync-live__now { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin: 24px 0 0; font-size: 14px; font-weight: 500; line-height: 20px; font-variant-numeric: tabular-nums; }
  .sync-live__side { color: var(--ep-ink-3); font-size: 13px; font-weight: 400; }
  .sync-live__line { display: block; height: 2px; margin-top: 9px; overflow: hidden; border-radius: 1px; background: var(--ep-track); }
  .sync-live__line i { display: block; height: 100%; border-radius: inherit; background: var(--ep-accent); transform-origin: left; transition: transform .4s var(--ep-ease-out); }
  .sync-live__line i[data-full="true"] { background: var(--ep-ok); }
  .sync-live__rows { display: grid; margin: 14px 0 0; padding: 0; list-style: none; }
  .sync-live__rows li { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; align-items: center; column-gap: 12px; min-height: 54px; font-size: 14px; }
  .sync-live__mark { display: grid; place-items: center; color: var(--ep-ok); }
  .sync-live__text { display: grid; min-width: 0; }
  .sync-live__name { overflow: hidden; font-weight: 500; line-height: 19px; text-overflow: ellipsis; white-space: nowrap; }
  .sync-live__detail { color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .sync-live__detail em { color: var(--ep-warn); font-style: normal; }
  .sync-live__value { color: var(--ep-ink-2); font-size: 13px; font-variant-numeric: tabular-nums; }
  li[data-state="wait"] .sync-live__name { color: var(--ep-ink-2); }
  li[data-state="wait"] .sync-live__value,
  li[data-state="off"] .sync-live__value { color: var(--ep-ink-3); }
  li[data-state="off"] .sync-live__name { color: var(--ep-ink-3); font-weight: 400; }
  li[data-state="work"] .sync-live__mark { color: var(--ep-ink-3); }
  .sync-live__wait { width: 6px; height: 6px; border-radius: 50%; background: var(--ep-ink-3); opacity: .6; }
  .sync-live__dash { width: 9px; height: 1.5px; background: var(--ep-ink-3); opacity: .7; }
  .sync-live__ring { width: 15px; height: 15px; border-radius: 50%; background: conic-gradient(var(--ep-accent) var(--sync-ring), var(--ep-track) 0); mask: radial-gradient(circle, transparent 4.8px, black 5.3px); }
  .sync-live__label { margin: 24px 0 4px; color: var(--ep-ink-3); font-size: 13px; font-weight: 500; line-height: 18px; }
  .sync-live__label + .sync-live__rows { margin-top: 0; }
  .sync-live__find { padding: 4px 0; border: 0; background: transparent; color: var(--ep-ink-2); font: 500 13px/18px var(--ep-font-ui); cursor: pointer; }
  .sync-live__find:hover { color: var(--ep-ink-1); }
  :global(html[data-epigraph-reduced-motion="true"]) .sync-live__line i { transition: none; }
</style>
