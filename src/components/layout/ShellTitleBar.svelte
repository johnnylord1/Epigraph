<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { Bell, CaretLeft, CaretRight, DeviceMobile, SidebarSimple } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { applyServiceIconFallback } from "../../lib/assets/serviceIconResolver";
  import { handleWindowDragMouseDown } from "../../lib/tauri/windowDrag";
  import { groupReadingSessions } from "../../lib/history/sessions";
  import {
    syncdGetSessionCatalog,
    syncdGetSyncProgressIfRunning,
    syncdListPairedDevicesIfRunning,
    type SyncdPairedDeviceView,
    type SyncdSyncProgress,
  } from "../../lib/syncdDesktop";
  import { syncdJoinedDevice } from "../../lib/syncdDeviceStatus";
  import {
    store,
    closeActivityPanel,
    openActivityPanel,
    openHomeDashboard,
    setRuntimeSettingsTab,
    setSettingsOpen,
  } from "../../store/state.svelte";
  import EpigraphMark from "../ui/EpigraphMark.svelte";
  import TitleBarNotice from "../ui/TitleBarNotice.svelte";
  import WindowControlsInline from "./WindowControlsInline.svelte";

  interface Props {
    rail?: boolean;
    fullScreen?: boolean;
    breadcrumb?: string;
    /** A page opened from another place's flow: "Migrate 24 works > [mark] Comick". Wins over breadcrumb. */
    crumbTrail?: { parent: string; current: string; iconSrc?: string | null } | null;
    canGoBack?: boolean;
    canGoForward?: boolean;
    onToggleRail?: () => void;
    onBack?: () => void;
    onForward?: () => void;
    onBellOpen?: (seenBeforeAt: number, anchorRight: number) => void;
    syncDetailsOpen?: boolean;
    onToggleSyncDetails?: () => void;
    themePreview?: Snippet;
  }

  let {
    rail = false,
    fullScreen = false,
    breadcrumb = "",
    crumbTrail = null,
    canGoBack = false,
    canGoForward = false,
    onToggleRail,
    onBack,
    onForward,
    onBellOpen,
    syncDetailsOpen = false,
    onToggleSyncDetails,
    themePreview,
  }: Props = $props();

  const ACTIVITY_SEEN_STORAGE_KEY = "epigraph.home.activity.lastSeenReadAt";
  const ACTIVITY_SEEN_EVENT = "epigraph:activity-seen";

  const interactiveSelector = [
    "button",
    "a",
    "input",
    "select",
    "textarea",
    "label",
    "[role='button']",
    "[data-no-window-drag]",
    ".window-controls-inline",
  ].join(",");

  let bellButton = $state<HTMLButtonElement>();
  // where notices land once they fold, left of sync
  let noticeDock = $state<HTMLElement>();
  let headerEl = $state<HTMLElement>();
  let lastActivitySeenAt = $state(0);
  let bellWiggling = $state(false);
  let pairedDevices = $state<SyncdPairedDeviceView[]>([]);
  /** The computer this one joined, if any: it is not among the devices that joined this one. */
  let joinedComputer = $state.raw<ReturnType<typeof syncdJoinedDevice>>(null);
  let syncProgress = $state<SyncdSyncProgress | null>(null);

  const primaryPairedDevice = $derived.by(() => {
    const active = pairedDevices.find((d) => !d.inactive);
    return active ?? joinedComputer?.device ?? pairedDevices[0] ?? null;
  });

  const syncPendingCount = $derived(
    (syncProgress?.pendingProjections ?? 0) + (syncProgress?.pendingUploads ?? 0),
  );

  const syncState = $derived.by((): {
    mode: "none" | "synced" | "syncing" | "paused" | "inactive";
    title: string;
    subtitle: string;
  } => {
    const dev = primaryPairedDevice;
    if (!dev) {
      return {
        mode: "none",
        title: $_("shell_syncNoDevice"),
        subtitle: $_("shell_syncPairDevice"),
      };
    }
    if (dev.inactive) {
      return {
        mode: "inactive",
        title: dev.deviceName,
        subtitle: $_("shell_syncInactive"),
      };
    }
    if (dev === joinedComputer?.device && joinedComputer.status.tone !== "ok") {
      return { mode: "paused", title: dev.deviceName, subtitle: joinedComputer.status.row };
    }
    if (syncPendingCount > 0) {
      return {
        mode: "syncing",
        title: dev.deviceName,
        subtitle: $_("shell_syncSyncing"),
      };
    }
    return {
      mode: "synced",
      title: dev.deviceName,
      subtitle: $_("shell_syncSynced"),
    };
  });

  const historyEntries = $derived(store.history ?? []);
  const updateNotifications = $derived((store.libraryUpdateNotifications ?? []).filter((e) => store.matchesRuntimeProfile(e)));
  const updateIssues = $derived((store.libraryUpdateIssues ?? []).filter((e) => store.matchesRuntimeProfile(e)));
  const systemNotifications = $derived((store.systemNotifications ?? []).filter((e) => store.matchesRuntimeProfile(e)));
  const activitySeenStorageKey = $derived(`${ACTIVITY_SEEN_STORAGE_KEY}:${store.runtimeResolvedLocalProfileId ?? "pending"}`);

  const latestActivityAt = $derived(Math.max(
    historyEntries.reduce((latest, entry) => Math.max(latest, Number(entry.readAt) || 0), 0),
    updateNotifications.reduce((latest, entry) => Math.max(latest, Number(entry.createdAt) || 0), 0),
    updateIssues.reduce((latest, entry) => Math.max(latest, Number(entry.createdAt) || 0), 0),
    systemNotifications.reduce((latest, entry) => Math.max(latest, Number(entry.createdAt) || 0), 0),
  ));

  const newIssueCount = $derived.by(() => {
    const groups = new Set<string>();
    for (const issue of updateIssues) {
      if ((Number(issue.createdAt) || 0) <= lastActivitySeenAt) continue;
      groups.add(`${issue.runId}:${issue.contentKind}:${issue.sourceId}:${issue.extensionName}`);
    }
    return groups.size;
  });

  const newSessionCount = $derived(groupReadingSessions(
    historyEntries.filter((entry) => (Number(entry.readAt) || 0) > lastActivitySeenAt),
    (entry) => entry.mangaId,
    (entry) => Number(entry.readAt) || 0,
  ).length);

  const newActivityCount = $derived(
    newSessionCount
    + updateNotifications.filter((entry) => (Number(entry.createdAt) || 0) > lastActivitySeenAt).length
    + newIssueCount
    + systemNotifications.filter((entry) => (Number(entry.createdAt) || 0) > lastActivitySeenAt).length,
  );

  const hasIssuePip = $derived(newIssueCount > 0 || updateIssues.length > 0);

  $effect(() => {
    const key = activitySeenStorageKey;
    const profileResolved = Boolean(store.runtimeResolvedLocalProfileId);
    let stored: number | null = null;
    try {
      const raw = localStorage.getItem(key);
      stored = raw === null ? null : Number(raw);
    } catch {
      stored = null;
    }
    if (stored !== null && Number.isFinite(stored)) {
      lastActivitySeenAt = stored;
      return;
    }
    lastActivitySeenAt = profileResolved ? Date.now() : 0;
    if (!profileResolved) return;
    try {
      localStorage.setItem(key, String(lastActivitySeenAt));
    } catch {}
  });

  onMount(() => {
    const syncSeen = (event: Event) => {
      const seenAt = Number((event as CustomEvent<number>).detail);
      if (Number.isFinite(seenAt)) lastActivitySeenAt = Math.max(lastActivitySeenAt, seenAt);
    };
    window.addEventListener(ACTIVITY_SEEN_EVENT, syncSeen);

    const syncTimer = window.setInterval(() => { syncTick += 1; }, 20000);

    return () => {
      window.clearInterval(syncTimer);
      window.removeEventListener(ACTIVITY_SEEN_EVENT, syncSeen);
    };
  });

  // Read again every 20 s, once the profile is known, and when Sync details opens or closes.
  let syncTick = $state(0);
  $effect(() => {
    void [syncTick, syncDetailsOpen, store.runtimeResolvedLocalProfileId];
    let cancelled = false;
    const refreshSync = () => {
      const profile = store.runtimeResolvedLocalProfileId;
      void Promise.all([
        syncdListPairedDevicesIfRunning().catch(() => [] as SyncdPairedDeviceView[]),
        syncdGetSyncProgressIfRunning().catch(() => null),
        profile ? syncdGetSessionCatalog(profile).catch(() => null) : null,
      ]).then(([devices, progress, catalog]) => {
        if (cancelled) return;
        joinedComputer = syncdJoinedDevice(catalog);
        pairedDevices = devices;
        syncProgress = progress;
      });
    };
    refreshSync();
    return () => { cancelled = true; };
  });

  function markActivitySeen() {
    if (latestActivityAt <= 0) return;
    lastActivitySeenAt = latestActivityAt;
    try {
      localStorage.setItem(activitySeenStorageKey, String(latestActivityAt));
    } catch {}
    window.dispatchEvent(new CustomEvent<number>(ACTIVITY_SEEN_EVENT, { detail: latestActivityAt }));
  }

  function toggleActivity() {
    if (store.activityPanelOpen) {
      closeActivityPanel();
      return;
    }
    bellWiggling = true;
    window.setTimeout(() => { bellWiggling = false; }, 240);
    const previousSeen = lastActivitySeenAt;
    let anchorRight = 152;
    if (bellButton && headerEl) {
      const hRect = headerEl.getBoundingClientRect();
      const bRect = bellButton.getBoundingClientRect();
      anchorRight = Math.max(8, Math.round(hRect.right - bRect.right - 6));
    }
    onBellOpen?.(previousSeen, anchorRight);
    openActivityPanel(store.navPage);
    markActivitySeen();
  }

  function openSyncSettings() {
    setRuntimeSettingsTab("sync");
    setSettingsOpen(true);
  }

  function toggleSyncDetails() {
    if (onToggleSyncDetails) {
      onToggleSyncDetails();
      return;
    }
    openSyncSettings();
  }

  function handleMouseDown(event: MouseEvent) {
    handleWindowDragMouseDown(event, interactiveSelector);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions: desktop frameless title bar drag region -->
<header
  class="ep-tb"
  class:is-rail={rail}
  class:is-full={fullScreen}
  data-tauri-drag-region
  onmousedown={handleMouseDown}
  bind:this={headerEl}
>
  {#if fullScreen}
    <button
      type="button"
      class="ep-tb__brand ep-tb__brand--mark-only"
      title={$_("shell.navigation.home")}
      aria-label={$_("shell.navigation.goHome")}
      onclick={() => openHomeDashboard()}
      data-no-window-drag
    >
      <EpigraphMark size={22} />
    </button>
  {:else}
    <button
      type="button"
      class="ep-tb__brand"
      title={$_("shell.navigation.home")}
      aria-label={$_("shell.navigation.goHome")}
      onclick={() => openHomeDashboard()}
      data-no-window-drag
    >
      <EpigraphMark size={22} />
      {#if !rail}
        <span class="ep-tb__wordmark">Epigraph</span>
      {/if}
    </button>
  {/if}

  <div class="ep-tb__nav" data-no-window-drag>
    {#if !fullScreen}
      <button
        type="button"
        class="ep-ib"
        title={$_("shell.titleWithShortcut", { title: $_("shell_toggleSidebar") })}
        aria-label={$_("shell_toggleSidebar")}
        aria-pressed={rail}
        onclick={() => onToggleRail?.()}
      >
        <SidebarSimple size={17} weight="regular" aria-hidden="true" />
      </button>
    {/if}
    <button
      type="button"
      class="ep-ib"
      disabled={!canGoBack}
      title={$_("shell_back")}
      aria-label={$_("shell_back")}
      onclick={() => onBack?.()}
    >
      <CaretLeft size={16} weight="regular" aria-hidden="true" />
    </button>
    {#if !fullScreen}
      <button
        type="button"
        class="ep-ib"
        disabled={!canGoForward}
        title={$_("shell_forward")}
        aria-label={$_("shell_forward")}
        onclick={() => onForward?.()}
      >
        <CaretRight size={16} weight="regular" aria-hidden="true" />
      </button>
    {/if}
    {#if fullScreen && crumbTrail}
      <span class="ep-tb__crumb ep-tb__crumb--trail">
        <span class="ep-trunc">{crumbTrail.parent}</span>
        <CaretRight size={12} weight="regular" aria-hidden="true" />
        <span class="ep-tb__crumb-current">
          {#if crumbTrail.iconSrc}
            <img
              class="ep-tb__crumb-mark"
              src={crumbTrail.iconSrc}
              alt=""
              draggable="false"
              onerror={(event) => applyServiceIconFallback(event, "source")}
            />
          {:else if crumbTrail.current}
            <span class="ep-tb__crumb-mark ep-tb__crumb-mark--glyph" aria-hidden="true">{crumbTrail.current.slice(0, 1)}</span>
          {/if}
          <span class="ep-trunc">{crumbTrail.current}</span>
        </span>
      </span>
    {:else if fullScreen && breadcrumb}
      <span class="ep-tb__crumb ep-trunc">{breadcrumb}</span>
    {/if}
  </div>

  {#if themePreview}
    {@render themePreview()}
  {:else if noticeDock}
    <TitleBarNotice dock={noticeDock} bell={bellButton} left=".ep-tb__brand, .ep-tb__nav" />
  {/if}

  <div class="ep-tb__right" data-no-window-drag>
    <span class="ep-tb__dock" bind:this={noticeDock} data-no-window-drag></span>

    {#if !fullScreen}
      <button
        type="button"
        class="ep-ib ep-tb__sync"
        class:is-active={syncDetailsOpen}
        class:is-syncing={syncState.mode === "syncing"}
        title={`${syncState.title} · ${syncState.subtitle}`}
        aria-label={$_("shell_sync")}
        aria-haspopup="dialog"
        aria-expanded={syncDetailsOpen}
        onclick={toggleSyncDetails}
      >
        <DeviceMobile size={16} weight="regular" aria-hidden="true" />
        {#if syncState.mode !== "none"}
          <span
            class="ep-dot ep-tb__sync-dot"
            class:ep-dot--ok={syncState.mode === "synced"}
            class:ep-dot--accent={syncState.mode === "syncing"}
            class:ep-dot--warn={syncState.mode === "paused" && joinedComputer?.status.tone === "warn"}
            class:ep-dot--danger={syncState.mode === "inactive"}
            aria-hidden="true"
          ></span>
        {/if}
        {#if syncState.mode === "syncing"}
          <span class="ep-tb__sync-hl" aria-hidden="true"><i></i></span>
        {/if}
        <span class="ep-tb__sfly" role="tooltip">
          <strong>{syncState.title}</strong>
          <span>{syncState.subtitle}</span>
        </span>
      </button>
    {/if}

    <button
      bind:this={bellButton}
      type="button"
      class="ep-ib ep-tb__bell"
      class:is-active={store.activityPanelOpen}
      class:is-ding={bellWiggling}
      data-activity-bell
      title={$_("ui_recentActivity")}
      aria-label={newActivityCount > 0 ? $_("activity.buttonLabelNew", { count: newActivityCount }) : $_("ui_recentActivity")}
      aria-expanded={store.activityPanelOpen}
      onclick={toggleActivity}
    >
      <Bell size={17} weight={store.activityPanelOpen ? "fill" : "regular"} aria-hidden="true" />
      <!-- Opening the panel reads everything; open issues bring the pip back once it closes. -->
      {#if !store.activityPanelOpen && (newActivityCount > 0 || hasIssuePip)}
        <span
          class="ep-tb__pip"
          class:ep-tb__pip--danger={hasIssuePip}
          data-pip
          aria-hidden="true"
        ></span>
      {/if}
    </button>

    <div class="ep-tb__caption">
      <WindowControlsInline variant="titlebar" />
    </div>
  </div>
</header>

<style>
  .ep-tb {
    grid-column: 1 / -1;
    grid-row: 1;
    height: var(--ep-tb-h);
    display: flex;
    align-items: center;
    position: relative;
    z-index: 25;
    background: transparent;
    color: var(--ep-ink-1);
    user-select: none;
  }

  /* shell.css .brand: the drop centers on the sidebar icons (x 35), the name starts on their labels (x 58). */
  .ep-tb__brand {
    width: var(--ep-side-w);
    height: var(--ep-tb-h);
    padding-left: 28px;
    display: flex;
    align-items: center;
    gap: 16px;
    flex: none;
    color: var(--ep-ink-1);
    text-align: left;
  }

  .ep-tb.is-rail .ep-tb__brand {
    width: var(--ep-rail-w);
    padding-left: 0;
    justify-content: center;
  }

  .ep-tb__brand--mark-only {
    width: auto;
    padding-left: 22px;
    padding-right: 4px;
  }

  .ep-tb__wordmark {
    font-family: var(--ep-font-ui);
    font-size: 13px;
    font-weight: 600;
    line-height: 18px;
    letter-spacing: -0.005em;
  }

  .ep-tb__nav {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: 8px;
  }

  .ep-tb.is-rail .ep-tb__nav {
    margin-left: 0;
  }

  .ep-tb.is-full .ep-tb__nav {
    margin-left: 12px;
  }

  .ep-tb__crumb {
    margin-left: 6px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ep-ink-2);
    max-width: 220px;
  }

  .ep-tb__crumb--trail {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    max-width: 420px;
  }

  .ep-tb__crumb--trail > :global(svg) {
    flex: none;
    color: var(--ep-ink-3);
  }

  .ep-tb__crumb-current {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--ep-ink-1);
  }

  .ep-tb__crumb-mark {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: 4px;
    object-fit: cover;
  }

  .ep-tb__crumb-mark--glyph {
    display: inline-grid;
    place-items: center;
    font-size: 10px;
    font-weight: 600;
    line-height: 1;
    color: var(--ep-ink-2);
  }

  .ep-tb__sync-hl {
    position: absolute;
    left: 7px;
    right: 7px;
    bottom: 3px;
    height: 2px;
    border-radius: 2px;
    background: var(--ep-track);
    overflow: hidden;
  }

  .ep-tb__sync-hl i {
    display: block;
    width: 45%;
    height: 100%;
    background: var(--ep-accent);
    animation: ep-sync-sweep 1200ms var(--ep-ease-out) infinite;
  }

  @keyframes ep-sync-sweep {
    from { transform: translateX(-110%); }
    to { transform: translateX(240%); }
  }

  .ep-tb__bell.is-ding :global(svg) {
    transform-origin: top center;
    animation: ep-bell-ding 220ms var(--ep-ease-out);
  }

  @keyframes ep-bell-ding {
    0% { transform: rotate(0deg); }
    30% { transform: rotate(12deg); }
    65% { transform: rotate(-9deg); }
    100% { transform: rotate(0deg); }
  }

  .ep-tb__right {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  /* folded notices: one circle per kind, the newest nearest sync */
  .ep-tb__dock {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-right: 2px;
  }

  /* An empty dock stays laid out with no width (its edge is where the open notice must stop) and gives back
     the row's gap, so the icons beside it do not move. */
  .ep-tb__dock:empty {
    margin-right: -4px;
  }

  .ep-tb__sync {
    position: relative;
  }

  .ep-tb__sync-dot {
    position: absolute;
    top: 6px;
    right: 6px;
    box-shadow: 0 0 0 2px var(--ep-bg-base);
  }

  .ep-tb__sfly {
    position: absolute;
    z-index: 40;
    top: calc(100% + 8px);
    right: -4px;
    display: none;
    flex-direction: column;
    gap: 2px;
    padding: 8px 11px;
    border-radius: 9px;
    background: var(--ep-bg-overlay);
    box-shadow: var(--ep-shadow-overlay);
    white-space: nowrap;
    text-align: left;
    pointer-events: none;
  }

  .ep-tb__sfly strong {
    font-size: 12.5px;
    font-weight: 500;
    line-height: 16px;
    color: var(--ep-ink-1);
  }

  .ep-tb__sfly span {
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-2);
  }

  .ep-tb__sync:hover .ep-tb__sfly,
  .ep-tb__sync:focus-visible .ep-tb__sfly {
    display: flex;
  }

  .ep-tb__pip {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ep-accent);
    box-shadow: 0 0 0 2px var(--ep-bg-base);
  }

  .ep-tb__pip--danger {
    background: var(--ep-danger);
  }

  /* 6px plus the row's 4px gap: 10px from the bell, as in the mockup */
  .ep-tb__caption {
    margin-left: 6px;
    display: flex;
    align-items: center;
    height: var(--ep-tb-h);
  }

  @media (max-width: 960px), (max-height: 680px) {
    .ep-tb__brand :global(img),
    .ep-tb__brand :global(svg) {
      width: 19px;
      height: 19px;
    }

    .ep-tb__nav :global(svg),
    .ep-tb__right .ep-ib :global(svg) {
      width: 15px;
      height: 15px;
    }

    .ep-tb__sync-dot,
    .ep-tb__pip {
      top: 4px;
      right: 4px;
    }

    .ep-tb__caption {
      margin-left: 4px;
    }
  }
</style>
