<script lang="ts">
  import { onDestroy, onMount, tick, untrack, type Snippet } from "svelte";
  import { subpageBack } from "../../lib/shell/subpageBack.svelte";
  import { PANE_WIDE_MIN, shellPane } from "../../lib/shell/shellPane.svelte";
  import { _ } from "../../lib/i18n/runtime";
  import {
    closeActivityPanel,
    hadPersistedStoreAtStartup,
    openSearchBrowseFeatured,
    openSearchPalette,
    openSearchSources,
    setNavPage,
    setRuntimeSettingsTab,
    setSettingsOpen,
    store,
    updateSettings,
  } from "../../store/state.svelte";
  import type { EpigraphRestorePlan } from "../../lib/backup/epigraphRestorePlanner";
  import type { BackupLaunchIntent } from "../../lib/backup/backupRollout";
  import {
    syncdGetSessionCatalog,
    syncdGetSyncProgressIfRunning,
    syncdListPairedDevicesIfRunning,
    syncdPauseReplication,
    syncdResumeReplication,
    type SyncdPairedDeviceView,
    type SyncdReplicationSnapshot,
    type SyncdSyncProgress,
  } from "../../lib/syncdDesktop";
  import { syncdJoinedDevice, syncdLastSyncAtMs, type SyncdJoinedStatus } from "../../lib/syncdDeviceStatus";
  import { loadNotFoundWorks, type NotFoundWorkView } from "../../lib/syncdNotFoundWorks";
  import Sidebar from "./Sidebar.svelte";
  import ShellTitleBar from "./ShellTitleBar.svelte";
  import SyncDetailsModal from "../settings/SyncDetailsModal.svelte";
  import MigrationDialogLayer from "../pages/MigrationDialogLayer.svelte";
  import { endMigrationPeek, migrationLayer } from "../pages/migrationLayer.svelte";
  import SkyField from "../ui/SkyField.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import { isEditableKeyboardTarget } from "../../lib/keybinds";
  import { peekPersistedBookEntry } from "../../lib/books/libraryState";
  import type { NavPage } from "../../store/state.svelte";
  import { FIRST_RUN_COMPLETED_EVENT, FIRST_RUN_REOPENED_EVENT, readFirstRunPathChosen, readFirstRunPending as readFirstRunMarker, readFirstRunReopenedByUser, writeCompletedFirstRunMarker } from "../../lib/firstRun";
  import { mirrorFirstRunMarker, restoreDurableFirstRunCompletion } from "../../lib/firstRunDurable";
  import FirstRun from "../firstRun/FirstRun.svelte";
  import { announceServerWhenReady, SERVER_READY_EVENT } from "../../lib/serverLifecycle";
  import { isUntouchedInstall } from "../../lib/untouchedInstall";
  import { firstRunLaunch } from "../firstRun/firstRunLaunch.svelte";
  import { hasDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";
  import { cubicIn } from "svelte/easing";
  import type { TransitionConfig } from "svelte/transition";
  import { afterPaint, handOver, playRouteArrival, playShellEntrance, playShellPageEntrance, prefersReducedMotion, startHandOver } from "../../lib/motion/motion";

  interface Props {
    returningFromReader?: boolean;
    onOpenThemeEditor?: (id?: string | null, importFile?: File, modal?: boolean) => void;
    themeEditor?: Snippet<[embedded: boolean]>;
    onCloseThemeEditor?: () => void;
    onPreviewTheme?: (id: string) => void;
    onSelectSystemTheme?: () => void;
    themePreview?: Snippet;
    onCloseThemePreview?: (apply?: boolean) => void;
    onCheckUpdates?: () => void;
    onStopUpdates?: () => void;
    onRetrySource?: (sourceId: string, issueIds: string[], contentKind: "manga" | "novel") => Promise<boolean>;
    backupAuditPlan?: EpigraphRestorePlan | null;
    backupRestoreLaunchIntent?: BackupLaunchIntent | null;
  }

  let {
    returningFromReader = false,
    onOpenThemeEditor,
    themeEditor,
    onCloseThemeEditor,
    onPreviewTheme,
    onSelectSystemTheme,
    themePreview,
    onCloseThemePreview,
    onCheckUpdates,
    onStopUpdates,
    onRetrySource,
    backupAuditPlan = null,
    backupRestoreLaunchIntent = null,
  }: Props = $props();

  let syncDetailsOpen = $state(false);
  let syncDetailsDevice = $state<SyncdPairedDeviceView | null>(null);
  /** Set when the device shown is the computer this one joined. */
  let syncDetailsJoined = $state.raw<SyncdJoinedStatus | null>(null);
  let syncDetailsProgress = $state<SyncdSyncProgress | null>(null);
  let syncDetailsWaitingWorks = $state.raw<NotFoundWorkView[]>([]);
  let syncDetailsReplication = $state.raw<SyncdReplicationSnapshot | null>(null);
  const SYNC_DETAILS_REFRESH_MS = 3000;
  const SYNC_DETAILS_FIRST_READ_MS = 500;

  async function refreshSyncDetailsData() {
    const profile = store.runtimeResolvedLocalProfileId;
    const [devices, progress, waitingWorks, catalog] = await Promise.all([
      syncdListPairedDevicesIfRunning().catch(() => [] as SyncdPairedDeviceView[]),
      syncdGetSyncProgressIfRunning().catch(() => null),
      loadNotFoundWorks().catch(() => [] as NotFoundWorkView[]),
      profile ? syncdGetSessionCatalog(profile).catch(() => null) : null,
    ]);
    const active = devices.find((d) => !d.inactive);
    const joined = active ? null : syncdJoinedDevice(catalog);
    syncDetailsDevice = active ?? joined?.device ?? devices[0] ?? null;
    syncDetailsJoined = joined?.status ?? null;
    syncDetailsProgress = progress;
    syncDetailsWaitingWorks = waitingWorks;
    syncDetailsReplication = catalog?.replication ?? null;
  }

  // A reader takes the whole window, dialogs included.
  $effect(() => {
    if (store.readerOpen) syncDetailsOpen = false;
  });

  // The dialog shows live progress, so it keeps asking while it is open.
  $effect(() => {
    if (!syncDetailsOpen) return;
    const timer = setInterval(() => void refreshSyncDetailsData(), SYNC_DETAILS_REFRESH_MS);
    return () => clearInterval(timer);
  });

  async function toggleSyncDetails() {
    if (syncDetailsOpen) {
      syncDetailsOpen = false;
      return;
    }
    closeActivityPanel();
    const loaded = refreshSyncDetailsData();
    // The first opening waits a moment for the device, so it does not start as "No device paired".
    if (!syncDetailsDevice) await Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, SYNC_DETAILS_FIRST_READ_MS))]);
    syncDetailsOpen = true;
  }

  function openSyncPairingFromDetails() {
    syncDetailsOpen = false;
    setRuntimeSettingsTab("sync-pair");
    setSettingsOpen(true);
  }

  function openSyncDeviceDetails() {
    syncDetailsOpen = false;
    setRuntimeSettingsTab("sync-device");
    setSettingsOpen(true);
  }

  async function toggleSyncDetailsPause() {
    const profile = store.runtimeResolvedLocalProfileId;
    if (!profile) return;
    const paused = syncDetailsReplication?.paused ?? false;
    syncDetailsReplication = await (paused ? syncdResumeReplication(profile) : syncdPauseReplication(profile))
      .catch(() => syncDetailsReplication);
  }

  function findWaitingWork(work: NotFoundWorkView) {
    syncDetailsOpen = false;
    openSearchSources("browse");
    openSearchPalette("browse", work.title, { browseContentType: "manga" });
  }

  const firstRunPendingAtLaunch = readFirstRunPending();
  let firstRunPending = $state(firstRunPendingAtLaunch);
  // Setup pending at launch waits until the app is known to be empty: an app that already holds
  // works, sources or repositories opens as it is, and setup is marked done without showing it.
  let firstRunLaunchCheck = $state(firstRunPendingAtLaunch && !readFirstRunReopenedByUser());
  // Setup plays its entrance once, so it also waits for the launch screen to start leaving.
  const firstRunHeld = $derived(firstRunLaunchCheck || firstRunLaunch.covered);
  // A slow server keeps the check open for seconds: the launch screen stays instead of an empty window.
  $effect(() => {
    firstRunLaunch.checking = firstRunPending && firstRunLaunchCheck;
    return () => { firstRunLaunch.checking = false; };
  });
  // The check could not reach the server: setup opens with a way to skip it, and the check goes
  // on in the background until the server answers. The notice joins only if that takes long.
  let firstRunServerUnavailable = $state(false);
  let firstRunServerNotice = $state(false);
  // Setup opened over a new install while its server starts; nothing is wrong unless it stays silent.
  let firstRunServerStarting = $state(false);
  // The server answered later with data while the user was already working through a setup path:
  // setup stays, but can be left.
  let firstRunSkippable = $state(false);
  // The shell that replaces a finished setup arrives as it does behind the splash.
  let firstRunShown = false;
  $effect(() => {
    if (firstRunPending && !firstRunHeld) firstRunShown = true;
  });
  function arriveAfterFirstRun(node: HTMLElement) {
    if (!firstRunShown) return;
    firstRunShown = false;
    playShellEntrance(node);
    if (waitingPages.length > 0) afterPaint(() => void mountPagesAfterFirstRun(node));
  }
  // Mounting the shell and every kept page in one go froze the click that ends setup. The shell comes
  // with the click, the front page after that frame has painted, and the pages behind it at rest.
  const PAGES_BEHIND_WAIT_MS = 1200;
  let waitingPages = $state.raw<readonly KeepAlivePage[]>([]);
  let pagesBehindTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(pagesBehindTimer));
  async function mountPagesAfterFirstRun(node: HTMLElement) {
    waitingPages = KEEP_ALIVE_PAGES.filter((key) => key !== navPage);
    await tick();
    if (!node.isConnected) return;
    playShellPageEntrance(node);
    clearTimeout(pagesBehindTimer);
    pagesBehindTimer = setTimeout(() => { waitingPages = []; }, PAGES_BEHIND_WAIT_MS);
  }

  function readFirstRunPending() {
    return readFirstRunMarker(hadPersistedStoreAtStartup);
  }

  const FIRST_RUN_LAUNCH_CHECK_TIMEOUT_MS = 15000;
  const FIRST_RUN_SERVER_RETRY_MS = 5000;
  // The very first start prepares the server's database and can take most of a minute, which is
  // no fault to report; only a server still silent after this gets the notice.
  const FIRST_RUN_SERVER_NOTICE_MS = 60000;

  async function probeInstallContent(profileId: string, serverUrl: string) {
    const { createProductionCleanInstallProbe, readInstallContent } = await import("../../lib/firstRunCleanInstall");
    return readInstallContent(createProductionCleanInstallProbe({ profileId, serverUrl }));
  }

  async function skipFirstRunForContent(profileId: string, serverUrl: string) {
    const { rememberProfileContent } = await import("../../lib/firstRunCleanInstall");
    try {
      writeCompletedFirstRunMarker(localStorage);
      rememberProfileContent(localStorage, profileId);
      cleanInstallCheckedScope = `${profileId}::${serverUrl}`;
    } catch {}
    void mirrorFirstRunMarker({ profileId, serverUrl });
    firstRunPending = readFirstRunPending();
    window.dispatchEvent(new Event(FIRST_RUN_COMPLETED_EVENT));
  }

  // The click only starts setup's exit; the shell mounts under it once that frame is drawn.
  let setupLeaving = false;
  function finishFirstRun() {
    if (setupLeaving) return;
    if (!startHandOver(firstRunElement)) {
      openShellAfterFirstRun();
      return;
    }
    setupLeaving = true;
    afterPaint(() => {
      setupLeaving = false;
      openShellAfterFirstRun();
    });
  }

  function openShellAfterFirstRun() {
    // Only the arrival after a setup that was on screen brings the pages back in.
    if (firstRunShown && !prefersReducedMotion()) waitingPages = KEEP_ALIVE_PAGES;
    firstRunPending = false;
    window.dispatchEvent(new Event(FIRST_RUN_COMPLETED_EVENT));
  }

  $effect(() => {
    if (!firstRunLaunchCheck) return;
    if (!firstRunPending || backupAuditPlan || backupRestoreLaunchIntent) {
      firstRunLaunchCheck = false;
      return;
    }
    const profileId = store.runtimeResolvedLocalProfileId;
    const serverUrl = store.runtimeServerUrl;
    if (!profileId || !serverUrl) return;
    let cancelled = false;
    void (async () => {
      // A new install is known to be empty from the disk, before its server ever answered.
      if (await isUntouchedInstall(profileId, serverUrl)) {
        if (cancelled) return;
        firstRunServerStarting = true;
        firstRunLaunchCheck = false;
        return;
      }
      if (cancelled) return;
      const probe = probeInstallContent(profileId, serverUrl).catch(() => "unknown" as const);
      if (await restoreDurableFirstRunCompletion({ profileId, serverUrl })) {
        if (cancelled) return;
        firstRunLaunchCheck = false;
        finishFirstRun();
        return;
      }
      // A server that does not answer in time opens setup with a way to skip it; the probe keeps going.
      const content = await Promise.race([
        probe,
        new Promise<"unknown">((resolve) => setTimeout(() => resolve("unknown"), FIRST_RUN_LAUNCH_CHECK_TIMEOUT_MS)),
      ]);
      if (cancelled) return;
      if (content === "content") await skipFirstRunForContent(profileId, serverUrl);
      firstRunServerUnavailable = content === "unknown";
      firstRunLaunchCheck = false;
    })();
    return () => { cancelled = true; };
  });

  $effect(() => {
    if (!firstRunServerStarting || !firstRunPending) return;
    const ready = () => { firstRunServerStarting = false; };
    const timer = setTimeout(() => {
      firstRunServerStarting = false;
      firstRunServerUnavailable = true;
      firstRunServerNotice = true;
    }, FIRST_RUN_SERVER_NOTICE_MS);
    window.addEventListener(SERVER_READY_EVENT, ready, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener(SERVER_READY_EVENT, ready);
    };
  });

  // Keeps checking while the server is silent, through the app's own background server watch.
  // Once the server answers, the notice goes away; an app that holds data leaves setup, unless the
  // user already picked a path, where it can be skipped.
  $effect(() => {
    if (!firstRunServerUnavailable || !firstRunPending) return;
    const profileId = store.runtimeResolvedLocalProfileId;
    const serverUrl = store.runtimeServerUrl;
    if (!profileId || !serverUrl) return;
    let cancelled = false;
    const stop = announceServerWhenReady(serverUrl, async () => {
      const content = await probeInstallContent(profileId, serverUrl).catch(() => "unknown" as const);
      if (cancelled || content === "unknown") return false;
      if (content === "content") {
        if (readFirstRunPathChosen()) firstRunSkippable = true;
        else await skipFirstRunForContent(profileId, serverUrl);
      }
      firstRunServerUnavailable = false;
      return true;
    }, { intervalMs: FIRST_RUN_SERVER_RETRY_MS });
    const noticeTimer = setTimeout(() => { firstRunServerNotice = true; }, FIRST_RUN_SERVER_NOTICE_MS);
    return () => {
      cancelled = true;
      clearTimeout(noticeTimer);
      firstRunServerNotice = false;
      stop();
    };
  });

  // Setup also opens again when a profile that held works or sources since setup now holds
  // nothing at all, as after its data was cleared. It never repeats for an app left empty.
  let cleanInstallCheckedScope: string | null = null;
  $effect(() => {
    const profileId = store.runtimeResolvedLocalProfileId;
    const serverUrl = store.runtimeServerUrl;
    if (firstRunPending || backupAuditPlan || backupRestoreLaunchIntent || !profileId || !serverUrl) return;
    const scopeKey = `${profileId}::${serverUrl}`;
    if (cleanInstallCheckedScope === scopeKey) return;
    cleanInstallCheckedScope = scopeKey;
    let cancelled = false;
    void import("../../lib/firstRunCleanInstall").then(async ({
      createProductionCleanInstallProbe, readInstallContent, rememberProfileContent, reopenFirstRun, shouldReopenEmptyProfile,
    }) => {
      const content = await readInstallContent(createProductionCleanInstallProbe({ profileId, serverUrl }));
      if (cancelled) return;
      try {
        if (content === "content") {
          rememberProfileContent(localStorage, profileId);
          return;
        }
        if (content !== "empty" || !shouldReopenEmptyProfile(localStorage, profileId)) return;
        reopenFirstRun(localStorage);
      } catch { return; }
      void mirrorFirstRunMarker({ profileId, serverUrl });
      firstRunPending = true;
      window.dispatchEvent(new Event(FIRST_RUN_REOPENED_EVENT));
    }).catch((error) => console.warn("Could not check whether the app is empty.", error));
    return () => { cancelled = true; };
  });

  const hasActiveBook = $derived(
    !!store.activeBookId && (
      !store.booksLibraryHydrated
      || store.books.some((book) => book.id === store.activeBookId)
      || !!peekPersistedBookEntry(store.activeBookId)
    ),
  );
  const navPage = $derived(store.navPage);
  // The shell stays mounted while a reader covers it, so closing the reader shows it instead of rebuilding it.
  const readerActive = $derived(store.readerOpen);

  // Responsive sidebar rail: remembers explicit user choice; defaults collapsed below 1180px.
  let viewportNarrow = $state(typeof window !== "undefined" ? window.innerWidth < 1180 : false);
  let manualRailChoice = $state<boolean | null>(null);
  const sidebarRail = $derived(
    manualRailChoice !== null
      ? manualRailChoice
      : store.settings.compactSidebar || viewportNarrow,
  );

  function toggleSidebarRail() {
    const next = !sidebarRail;
    manualRailChoice = next;
    updateSettings({ compactSidebar: next });
  }

  // Lightweight navigation history for TitleBar Back / Forward controls.
  // A reload stays on the page it was on. Settings replaces the sidebar, so there Back needs somewhere to go.
  let navHistory = $state<NavPage[]>(
    untrack(() => (store.navPage === "settings" ? [store.lastPrimaryNavPage, "settings"] : [store.navPage])),
  );
  let navHistoryIndex = $state(untrack(() => navHistory.length - 1));
  let navigatingFromHistory = false;

  $effect(() => {
    const page = navPage;
    if (navigatingFromHistory) {
      navigatingFromHistory = false;
      return;
    }
    if (navHistory[navHistoryIndex] === page) return;
    navHistory = [...navHistory.slice(0, navHistoryIndex + 1), page].slice(-24);
    navHistoryIndex = navHistory.length - 1;
  });

  // The chrome keeps this shape under a reader, so opening or closing one never swaps the sky or the sidebar.
  const detailChrome = $derived(
    navPage !== "settings"
      && navPage !== "downloads"
      && (Boolean(store.activeManga) || Boolean(store.activeNovelDetail) || hasActiveBook),
  );
  const hasDetailLayer = $derived(detailChrome && !readerActive);
  const canGoBack = $derived(Boolean(themeEditor) || hasDetailLayer || Boolean(subpageBack.handler) || navHistoryIndex > 0);
  const canGoForward = $derived(!themeEditor && !hasDetailLayer && navHistoryIndex < navHistory.length - 1);
  const settingsFullscreen = $derived(navPage === "settings" && !hasDetailLayer);
  // The docked side pane belongs to the front page; full-screen Settings and readers unmount it,
  // while work details cover it from above so opening or closing a detail never shifts the canvas.
  const paneHosted = $derived(
    !!shellPane.content && shellPane.owner === navPage && !settingsFullscreen && !readerActive,
  );
  const paneOpen = $derived(paneHosted && shellPane.open);
  const detailBreadcrumb = $derived.by(() => {
    if (!hasDetailLayer) return "";
    if (navPage === "home") return $_("shell.navigation.home");
    if (navPage === "library") return $_("shell.navigation.library");
    if (navPage === "search") return $_(store.searchSection === "sources" ? "home.sections.sources" : "shell.navigation.browse");
    if (navPage === "downloads") return $_("shell.navigation.downloads");
    return "";
  });
  // A work opened from a migration dialog names the migration and the extension it was found on.
  const detailCrumbTrail = $derived.by(() => {
    const peek = migrationLayer.peek;
    if (!peek || !hasDetailLayer || !peek.trail.migration) return null;
    return { parent: peek.trail.migration, current: peek.trail.source, iconSrc: peek.trail.sourceIconSrc ?? null };
  });

  // Something other than Back closed the work's page (a link elsewhere, a reader that ended on
  // nothing): the dialog comes back over whatever is showing now.
  $effect(() => {
    if (!migrationLayer.peek) return;
    const showingWork = Boolean(store.activeManga || store.activeNovelDetail || store.activeBookId);
    const reading = readerActive;
    if (!showingWork && !reading) untrack(() => endMigrationPeek({ restore: false }));
  });

  /** What Escape closes on a work's page before it leaves the page. */
  const DETAIL_ESCAPE_LAYERS = '[role="menu"], [role="listbox"], [role="dialog"], [aria-haspopup][aria-expanded="true"], .fp-menu, .ch-selected';

  /** The palette and the pages under the work stay in the document while hidden, so only what shows counts. */
  function detailLayerOpen(): boolean {
    return [...document.querySelectorAll<HTMLElement>(DETAIL_ESCAPE_LAYERS)]
      .some((layer) => !layer.closest("[inert], [aria-hidden=\"true\"]") && layer.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  }

  function handleNavBack() {
    if (themeEditor) {
      onCloseThemeEditor?.();
      return;
    }
    if (!hasDetailLayer && subpageBack.handler) {
      subpageBack.handler();
      return;
    }
    if (hasDetailLayer && migrationLayer.peek) {
      endMigrationPeek();
      return;
    }
    if (hasDetailLayer) {
      store.activeManga = null;
      store.activeNovelDetail = null;
      store.activeBookId = null;
      return;
    }
    if (navHistoryIndex <= 0) return;
    navHistoryIndex -= 1;
    routeMotionDirection = -1;
    navigatingFromHistory = true;
    setNavPage(navHistory[navHistoryIndex]);
  }

  function handleNavForward() {
    if (navHistoryIndex >= navHistory.length - 1) return;
    navHistoryIndex += 1;
    routeMotionDirection = 1;
    navigatingFromHistory = true;
    setNavPage(navHistory[navHistoryIndex]);
  }

  let activitySeenBeforeOpen = $state(0);
  let activityAnchorRight = $state(152);
  let activityPanelMounted = $state(false);
  let activityPanelClosing = $state(false);
  let ActivityPopoverComponent = $state<any>(null);
  let activityOverlayPromise: Promise<any> | null = null;
  let activityOverlayError = $state<string | null>(null);

  function ensureActivityOverlay() {
    activityOverlayError = null;
    activityOverlayPromise ??= import("./ActivityPopover.svelte")
      .then((module) => module.default)
      .catch((error) => {
        activityOverlayPromise = null;
        activityOverlayError = error instanceof Error ? error.message : String(error);
        console.error("Failed to load the activity overlay:", error);
        return null;
      });
    return activityOverlayPromise;
  }

  $effect(() => {
    if (activityPanelMounted && !ActivityPopoverComponent && !activityOverlayError) {
      void ensureActivityOverlay().then((component) => {
        ActivityPopoverComponent = component;
      });
    }
  });

  $effect(() => {
    const shouldBeOpen = store.activityPanelOpen && !readerActive;
    if (shouldBeOpen) {
      activityPanelMounted = true;
      activityPanelClosing = false;
      return;
    }
    if (!activityPanelMounted) return;
    // When motion is reduced, don't retain an invisible panel and its keyboard listener.
    if (prefersReducedMotion()) {
      activityPanelMounted = false;
      activityPanelClosing = false;
      return;
    }
    activityPanelClosing = true;
    const timer = window.setTimeout(() => {
      activityPanelMounted = false;
      activityPanelClosing = false;
    }, 140);
    return () => window.clearTimeout(timer);
  });

  function handleBellOpen(seenBeforeAt: number, anchorRight: number) {
    activitySeenBeforeOpen = seenBeforeAt;
    activityAnchorRight = anchorRight;
  }

  type PageKey = NavPage;
  type DetailKey = "book" | "novel" | "series";
  type PageModule = { default: any };

  const pageLoaders: Record<PageKey, () => Promise<PageModule>> = {
    home: () => import("../pages/Home.svelte"),
    library: () => import("../pages/Library.svelte"),
    search: () => import("../pages/Search.svelte"),
    downloads: () => import("../pages/Downloads.svelte"),
    settings: () => import("../settings/Settings.svelte"),
  };

  const detailLoaders: Record<DetailKey, () => Promise<PageModule>> = {
    book: () => import("../pages/BookDetail.svelte"),
    novel: () => import("../pages/NovelDetail.svelte"),
    series: () => import("../pages/SeriesDetail.svelte"),
  };

  const pageComponentPromises = new Map<PageKey, Promise<any>>();
  const detailComponentPromises = new Map<DetailKey, Promise<any>>();
  const pageComponentCache = new Map<PageKey, any>();
  const detailComponentCache = new Map<DetailKey, any>();
  // Pages that stay mounted once visited: switching back to them is a visibility change, not a
  // rebuild of thousands of nodes and a refetch of their data. Downloads (global Escape handler and
  // polling) and Settings are still mounted on demand.
  const KEEP_ALIVE_PAGES = ["home", "library", "search"] as const;
  type KeepAlivePage = (typeof KEEP_ALIVE_PAGES)[number];
  function isKeepAlivePage(page: PageKey | null): page is KeepAlivePage {
    return page !== null && (KEEP_ALIVE_PAGES as readonly string[]).includes(page);
  }
  let keptPages = $state<Partial<Record<KeepAlivePage, any>>>({});
  let previousNavPage: PageKey | null = null;
  const libraryComponent = $derived(keptPages.library ?? null);
  let pageComponent = $state<any>(null);
  let pageKey = $state<PageKey | null>(null);
  let pageLoadedKey = $state<PageKey | null>(null);
  let pageError = $state<string | null>(null);
  let pageLoadRequestId = 0;
  let detailComponent = $state<any>(null);
  let detailKey = $state<DetailKey | null>(null);
  let detailLoadedKey = $state<DetailKey | null>(null);
  let detailCacheVersion = $state(0);
  let detailPendingVisible = $state(false);
  let detailSettled = $state(false);
  let rootElement = $state<HTMLDivElement>();
  let firstRunElement = $state<HTMLDivElement>();
  let mainElement = $state<HTMLDivElement>();
  // A page that was loaded before renders in the same frame as the switch, so no loading state
  // flashes between two cached pages (the load effect only runs after that first render).
  const cachedPageForNav = $derived.by(() => {
    const page = navPage;
    return pageLoadedKey === page || pageComponentCache.has(page) ? pageComponentCache.get(page) ?? null : null;
  });
  const activeDetailKey = $derived<DetailKey | null>(
    navPage === "settings" || navPage === "downloads" || readerActive
      ? null
      : store.activeManga ? "series"
      : store.activeNovelDetail ? "novel"
      : hasActiveBook ? "book"
      : null,
  );
  // Mirror cachedPageForNav for work details so a preloaded or visited detail opens in the same frame as the click.
  const resolvedDetailComponent = $derived.by(() => {
    detailCacheVersion;
    const key = activeDetailKey;
    if (!key) return null;
    if (detailComponent && detailLoadedKey === key) return detailComponent;
    return detailComponentCache.get(key) ?? null;
  });
  let routeMotionPage: PageKey | null = null;
  let routeMotionRequest: PageKey | null = null;
  let routeMotionDirection: -1 | 1 | null = null;
  let routeSharesCanvas = false;
  let routeMotion: Animation | null = null;
  let routeFade: Animation | null = null;
  let leavingRoute: HTMLElement | null = null;
  let arrivingRoute: HTMLElement | null = null;
  const routeOrder: PageKey[] = ["home", "library", "search", "downloads", "settings"];

  function clearLeavingRoute() {
    routeFade?.cancel();
    routeFade = null;
    leavingRoute?.removeAttribute("data-route-outgoing");
    leavingRoute = null;
  }

  // `inert` would keep Tab out of the outgoing page too, but it is inherited: every card of the page was
  // restyled before the first frame of the arrival. Ending the fade on Tab costs nothing until Tab is pressed.
  function endFadeOnTab(event: KeyboardEvent) {
    if (event.key === "Tab" && leavingRoute) clearLeavingRoute();
  }

  function cancelRouteMotion() {
    routeMotion?.cancel();
    routeMotion = null;
    arrivingRoute?.removeAttribute("data-route-arriving");
    arrivingRoute = null;
    clearLeavingRoute();
  }

  function routeSurface(canvas: HTMLElement, page: PageKey) {
    return canvas.querySelector<HTMLElement>(isKeepAlivePage(page)
      ? ':scope > [data-keepalive-page="' + page + '"]'
      : page === "settings" ? ":scope > .epigraph-port--settings" : ":scope > .epigraph-port--downloads");
  }

  onDestroy(cancelRouteMotion);
  $effect(() => {
    const page = navPage;
    const canvas = mainElement;
    if (readerActive) {
      // Coming back from the reader arrives like a first page.
      cancelRouteMotion();
      routeMotionPage = null;
      routeMotionRequest = null;
      routeMotionDirection = null;
      return;
    }
    const allowRouteMotion = !hasDetailLayer;
    const previous = routeMotionPage;
    const oldSurface = canvas && previous && previous !== page ? routeSurface(canvas, previous) : null;
    // An interrupted arrival should leave from its current pose, not flash back to full strength.
    const interrupted = oldSurface && oldSurface === arrivingRoute ? getComputedStyle(oldSurface) : null;
    const oldOpacity = interrupted ? Number(interrupted.opacity) : 1;
    const oldTransform = interrupted?.transform ?? "none";
    const ready = isKeepAlivePage(page) ? !!keptPages[page] : pageLoadedKey === page || !!cachedPageForNav;
    if (page !== routeMotionRequest || !allowRouteMotion) {
      cancelRouteMotion();
      routeMotionRequest = page;
      routeSharesCanvas = ready && allowRouteMotion;
    }
    if (!canvas || !ready || page === previous) return;
    routeMotionPage = page;
    const direction = routeMotionDirection ?? (previous && routeOrder.indexOf(page) < routeOrder.indexOf(previous) ? -1 : 1);
    routeMotionDirection = null;
    if ((!previous && !returningFromReader) || !allowRouteMotion || prefersReducedMotion()) return;

    const routeBody = routeSurface(canvas, page);
    if (!routeBody) return;

    // Both views can share a canvas only when the shell doesn't change its column geometry.
    // The outgoing page is presentation only; the new route (including keyboard input) is live now.
    const shareCanvas = routeSharesCanvas && oldSurface && isKeepAlivePage(previous)
      && page !== "settings";
    const translate = (x: number) => "translate3d(" + (x * direction) + "px, 0, 0)";
    if (shareCanvas) {
      leavingRoute = oldSurface;
      oldSurface.setAttribute("data-route-outgoing", "");
      const exit = oldSurface.animate([
        { opacity: oldOpacity, transform: oldTransform },
        { opacity: 0, transform: translate(-18) },
      ], { duration: 180, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "both" });
      routeFade = exit;
      exit.id = "epigraph-route-exit";
      exit.onfinish = () => { if (routeFade === exit) clearLeavingRoute(); };
    }

    arrivingRoute = routeBody;
    routeBody.setAttribute("data-route-arriving", "");
    const entrance = playRouteArrival(routeBody, {
      direction: previous ? direction : -1,
      opacity: 0,
      distance: shareCanvas ? 30 : 24,
      duration: 280,
    });
    if (!entrance) {
      cancelRouteMotion();
      return;
    }
    routeMotion = entrance;
    const clearEntrance = () => {
      if (routeMotion !== entrance) return;
      routeMotion = null;
      routeBody.removeAttribute("data-route-arriving");
      arrivingRoute = null;
    };
    entrance.onfinish = clearEntrance;
    entrance.oncancel = clearEntrance;
  });
  let enteredDetail = "";
  let detailMotion: Animation | null = null;
  let lastDetailPage: PageKey | null = null;
  // The work page a reader returns to arrives backwards; every other one arrives forwards.
  let detailReturns = untrack(() => returningFromReader);
  onDestroy(() => detailMotion?.cancel());

  // Focus screens use the same arrival without moving the shell titlebar or reviving an outgoing view.
  const detailIdentity = $derived(
    !resolvedDetailComponent || !activeDetailKey ? ""
      : activeDetailKey === "series" && store.activeManga ? `series:${store.activeManga.id}`
      : activeDetailKey === "novel" && store.activeNovelDetail ? `novel:${store.activeNovelDetail.novel.id}`
      : activeDetailKey === "book" && hasActiveBook ? `book:${store.activeBookId}`
      : "",
  );
  $effect(() => {
    if (!activeDetailKey || resolvedDetailComponent || detailError) {
      detailPendingVisible = false;
      return;
    }
    const timer = window.setTimeout(() => { detailPendingVisible = true; }, 180);
    return () => window.clearTimeout(timer);
  });
  $effect(() => {
    const identity = detailIdentity;
    const page = navPage;
    const canvas = mainElement;
    const detailHost = rootElement ?? firstRunElement;
    const hasLayer = hasDetailLayer;
    const reading = readerActive;
    const priorPage = lastDetailPage;
    lastDetailPage = page;
    if (reading) detailReturns = true;
    else if (!hasLayer) detailReturns = false;
    if (!hasLayer) detailSettled = false;
    if (identity === enteredDetail) return;
    enteredDetail = identity;
    detailMotion?.cancel();
    detailMotion = null;
    // A module can finish loading after Back or another item was chosen; never animate that stale node.
    if (identity) {
      const direction = detailReturns ? -1 : 1;
      detailReturns = false;
      detailSettled = false;
      const entrance = playRouteArrival(detailHost?.querySelector(":scope > .detail-layer:not([inert])"), {
        direction,
        distance: 32,
        duration: 260,
      });
      if (!entrance) {
        detailSettled = true;
        return;
      }
      detailMotion = entrance;
      const settle = () => {
        if (detailMotion !== entrance) return;
        detailMotion = null;
        if (hasDetailLayer) detailSettled = true;
      };
      entrance.onfinish = settle;
      entrance.oncancel = settle;
    } else if (!hasLayer && page === priorPage && !reading) {
      detailMotion = playRouteArrival(canvas?.querySelector(":scope > .page-keepalive.is-front"), {
        direction: -1,
        opacity: 1,
        distance: 12,
        duration: 220,
      });
    }
  });

  // Svelte keeps the layer `inert` while it leaves (styled below) and undoes that by itself if the work is reopened.
  function detailExit(_node: HTMLElement): TransitionConfig {
    if (readerActive || navPage === "settings" || navPage === "downloads" || prefersReducedMotion()) {
      return { duration: 0 };
    }
    return {
      duration: 180,
      easing: cubicIn,
      css: (t, u) => `opacity:${t};transform:translate3d(${(u * 32).toFixed(2)}px, 0, 0)`,
    };
  }
  let detailError = $state<string | null>(null);
  let detailLoadRequestId = 0;

  function getCachedComponent<Key extends string>(
    cache: Map<Key, Promise<any>>,
    key: Key,
    loader: () => Promise<PageModule>,
  ) {
    let pending = cache.get(key);
    if (!pending) {
      pending = loader()
        .then((module) => module.default)
        .catch((error) => {
          cache.delete(key);
          throw error;
        });
      cache.set(key, pending);
    }
    return pending;
  }

  async function loadPage(nextKey: PageKey) {
    const requestId = ++pageLoadRequestId;
    pageKey = nextKey;
    pageError = null;

    const cachedComponent = pageComponentCache.get(nextKey);
    if (cachedComponent) {
      if (isKeepAlivePage(nextKey)) keptPages[nextKey] = cachedComponent;
      pageComponent = cachedComponent;
      pageLoadedKey = nextKey;
      return;
    }

    pageComponent = null;
    pageLoadedKey = null;

    try {
      const component = await getCachedComponent(pageComponentPromises, nextKey, pageLoaders[nextKey]);
      if (requestId !== pageLoadRequestId) return;
      pageComponentCache.set(nextKey, component);
      if (isKeepAlivePage(nextKey)) keptPages[nextKey] = component;
      pageComponent = component;
      pageLoadedKey = nextKey;
    } catch (error) {
      if (requestId !== pageLoadRequestId) return;
      pageComponent = null;
      pageLoadedKey = null;
      pageError = error instanceof Error ? error.message : String(error);
      console.error(`Failed to load page "${nextKey}":`, error);
    }
  }

  async function loadDetail(nextKey: DetailKey) {
    const requestId = ++detailLoadRequestId;
    detailKey = nextKey;
    detailError = null;

    const cachedComponent = detailComponentCache.get(nextKey);
    if (cachedComponent) {
      detailComponent = cachedComponent;
      detailLoadedKey = nextKey;
      return;
    }

    detailComponent = null;
    detailLoadedKey = null;

    try {
      const component = await getCachedComponent(detailComponentPromises, nextKey, detailLoaders[nextKey]);
      if (requestId !== detailLoadRequestId) return;
      detailComponentCache.set(nextKey, component);
      detailCacheVersion += 1;
      detailComponent = component;
      detailLoadedKey = nextKey;
    } catch (error) {
      if (requestId !== detailLoadRequestId) return;
      detailComponent = null;
      detailLoadedKey = null;
      detailError = error instanceof Error ? error.message : String(error);
      console.error(`Failed to load detail page "${nextKey}":`, error);
    }
  }

  $effect(() => {
    const nextPage = navPage;
    void loadPage(nextPage);
    // Moving on before the pages behind have mounted brings them all in, so none unmounts again.
    if (untrack(() => waitingPages.length < KEEP_ALIVE_PAGES.length && waitingPages.some((key) => key === nextPage))) waitingPages = [];
  });

  // Selection and input update immediately; mounted pages keep their scroll position.
  $effect(() => {
    const page = navPage;
    const previous = previousNavPage;
    previousNavPage = page;
    if (previous === null || previous === page) return;
    // A cached page uses content-visibility to stay out of the Tab order; Tab ends the brief outro first.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.closest(`[data-keepalive-page="${previous}"]`)) focused.blur();
  });

  // The browser drops focus from a page it stops rendering; give it back when the work page over it closes.
  let coveredFocus: HTMLElement | null = null;
  $effect(() => {
    if (detailChrome) {
      const focused = document.activeElement;
      coveredFocus = focused instanceof HTMLElement && focused.closest(".page-keepalive.is-front") ? focused : null;
      return;
    }
    if (coveredFocus?.isConnected && (!document.activeElement || document.activeElement === document.body)) {
      coveredFocus.focus({ preventScroll: true });
    }
    coveredFocus = null;
  });

  $effect(() => {
    if (navPage === "settings" || navPage === "downloads") {
      detailKey = null;
      detailComponent = null;
      detailLoadedKey = null;
      detailError = null;
      return;
    }

    if (store.activeManga) {
      void loadDetail("series");
      return;
    }

    if (store.activeNovelDetail) {
      void loadDetail("novel");
      return;
    }

    if (hasActiveBook) {
      void loadDetail("book");
      return;
    }

    detailKey = null;
    detailComponent = null;
    detailLoadedKey = null;
  });

  onMount(() => {
    const onResize = () => {
      viewportNarrow = window.innerWidth < 1180;
      shellPane.wide = window.innerWidth >= PANE_WIDE_MIN;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (readerActive || hasDialogFocusBoundary(document)) return;
      // A search field keeps its keys, but Ctrl+1..5, Ctrl+B and Ctrl+, are not text.
      if (isEditableKeyboardTarget(event.target) && !(event.target instanceof HTMLInputElement && (event.ctrlKey || event.metaKey))) return;
      if (themePreview && (event.key === "Escape" || (event.key === "Enter" && event.target === document.body))) {
        event.preventDefault();
        onCloseThemePreview?.(event.key === "Enter");
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      // Escape leaves a work's page, once nothing smaller on it is open.
      if (event.key === "Escape" && !mod && !event.altKey && !event.shiftKey && hasDetailLayer) {
        if (event.defaultPrevented || detailLayerOpen()) return;
        event.preventDefault();
        handleNavBack();
        return;
      }
      if (mod && !event.altKey && !event.shiftKey) {
        const key = event.key.toLowerCase();
        if (key === "b") {
          event.preventDefault();
          toggleSidebarRail();
          return;
        }
        if (key === ",") {
          event.preventDefault();
          setSettingsOpen(true);
          return;
        }
        if (key === "1") { event.preventDefault(); setNavPage("home"); return; }
        if (key === "2") { event.preventDefault(); setNavPage("library"); return; }
        if (key === "3") { event.preventDefault(); openSearchBrowseFeatured(); return; }
        if (key === "4") { event.preventDefault(); openSearchSources("browse"); return; }
        if (key === "5") { event.preventDefault(); setNavPage("downloads"); return; }
      }
      if (event.altKey && !mod && !event.shiftKey) {
        if (event.key === "ArrowLeft" && canGoBack) {
          event.preventDefault();
          handleNavBack();
          return;
        }
        if (event.key === "ArrowRight" && canGoForward) {
          event.preventDefault();
          handleNavForward();
        }
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", endFadeOnTab, true);
    const syncFirstRunPending = () => {
      firstRunLaunchCheck = false;
      firstRunPending = readFirstRunPending();
    };
    window.addEventListener(FIRST_RUN_COMPLETED_EVENT, syncFirstRunPending);
    window.addEventListener(FIRST_RUN_REOPENED_EVENT, syncFirstRunPending);
    queueMicrotask(() => {
      void getCachedComponent(pageComponentPromises, "library", pageLoaders.library)
        .then((component) => {
          pageComponentCache.set("library", component);
          keptPages.library = component;
        })
        .catch((error) => {
          console.warn("Library preload did not complete; navigation will retry it.", error);
        });
      void getCachedComponent(pageComponentPromises, "home", pageLoaders.home)
        .catch((error) => {
          console.warn("Home preload did not complete; navigation will retry it.", error);
        });
    });
    // Downloads, Settings, Browse and work details have a first visit that would wait on the chunk.
    // Preloading them as soon as the shell goes idle lets that visit render in the same frame as the click.
    const runIdlePreload = () => {
      for (const key of ["series", "novel", "book"] as const) {
        void getCachedComponent(detailComponentPromises, key, detailLoaders[key])
          .then((component) => {
            detailComponentCache.set(key, component);
            detailCacheVersion += 1;
          })
          .catch(() => {});
      }
      for (const key of ["downloads", "settings", "search"] as const) {
        void getCachedComponent(pageComponentPromises, key, pageLoaders[key])
          .then((component) => { pageComponentCache.set(key, component); })
          .catch(() => {});
      }
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, options?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let preloadIdleId: number | null = null;
    let preloadTimer: number | null = null;
    if (typeof idleWindow.requestIdleCallback === "function") {
      preloadIdleId = idleWindow.requestIdleCallback(runIdlePreload, { timeout: 1200 });
    } else {
      preloadTimer = window.setTimeout(runIdlePreload, 700);
    }
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", endFadeOnTab, true);
      if (preloadIdleId !== null) idleWindow.cancelIdleCallback?.(preloadIdleId);
      if (preloadTimer !== null) window.clearTimeout(preloadTimer);
      window.removeEventListener(FIRST_RUN_COMPLETED_EVENT, syncFirstRunPending);
      window.removeEventListener(FIRST_RUN_REOPENED_EVENT, syncFirstRunPending);
    };
  });
</script>

{#snippet detailSurface()}
  {#if navPage !== "settings" && navPage !== "downloads" && !readerActive}
    {#if resolvedDetailComponent && activeDetailKey}
      {@const DetailPage = resolvedDetailComponent}
      <div class="detail-layer" out:detailExit>
        <DetailPage />
      </div>
    {:else if detailError}
      <div class="detail-layer detail-layer--state">
        <NocturneState
          layout="center"
          tone="danger"
          icon="warning"
          eyebrow={$_("shell.detailState.status")}
          title={$_("shell.detailState.failedTitle")}
          body={$_("shell.detailState.failedBody")}
          actions={[{
            label: $_("shell.detailState.retry"),
            kind: "primary",
            onClick: () => detailKey && void loadDetail(detailKey),
          }]}
        />
      </div>
    {:else if activeDetailKey && detailPendingVisible}
      <div class="detail-layer detail-layer--state">
        <NocturneState
          layout="center"
          busy
          tone="info"
          eyebrow={$_("shell.detailState.status")}
          title={$_("shell.detailState.openingTitle")}
          body={$_("shell.detailState.openingBody")}
        />
      </div>
    {/if}
  {/if}
{/snippet}

{#if firstRunPending && firstRunHeld}
  <div class="first-run-layout" aria-busy="true"></div>
{:else if firstRunPending}
  <div class="first-run-layout" out:handOver bind:this={firstRunElement}>
    <FirstRun serverUnavailable={firstRunServerUnavailable} serverNotice={firstRunServerNotice} skippable={firstRunSkippable} onComplete={finishFirstRun} />
    {@render detailSurface()}
  </div>
{:else}
<div
  class="root epigraph-app-shell ep-shell"
  class:is-rail={sidebarRail}
  class:is-full={settingsFullscreen}
  class:has-pane={paneOpen}
  class:pane-glide={shellPane.gliding}
  bind:this={rootElement}
  use:arriveAfterFirstRun
>
  {#if !detailChrome}
    <SkyField count={70} seed={21} />
  {/if}
  {#if !readerActive}
    <ShellTitleBar
      rail={sidebarRail}
      fullScreen={hasDetailLayer}
      breadcrumb={detailBreadcrumb}
      crumbTrail={detailCrumbTrail}
      {canGoBack}
      {canGoForward}
      {syncDetailsOpen}
      {themePreview}
      onToggleRail={toggleSidebarRail}
      onBack={handleNavBack}
      onForward={handleNavForward}
      onBellOpen={handleBellOpen}
      onToggleSyncDetails={toggleSyncDetails}
    />
  {/if}
  {#if !settingsFullscreen}
    <Sidebar rail={sidebarRail} covered={detailChrome} />
  {/if}
  <div class="main ep-canvas" class:main--settings={navPage === "settings"} data-selected-route={navPage} inert={detailChrome} bind:this={mainElement}>
    {#each KEEP_ALIVE_PAGES as key (key)}
      {#if keptPages[key] && !waitingPages.includes(key)}
        {@const KeptPage = keptPages[key]}
        <div
          class="page-keepalive"
          class:is-front={navPage === key}
          class:is-covered={detailSettled}
          data-keepalive-page={key}
          aria-hidden={navPage !== key}
        >
          <KeptPage
            {onOpenThemeEditor}
            {onCheckUpdates}
            {onStopUpdates}
            {backupAuditPlan}
            {backupRestoreLaunchIntent}
          />
        </div>
      {/if}
    {/each}

    {#if isKeepAlivePage(navPage) && !keptPages[navPage]}
      {#if pageError}
        <div class="page-state">
          <NocturneState
            layout="center"
            tone="danger"
            icon="warning"
            eyebrow={$_("shell.pageState.status")}
            title={$_("shell.pageState.failedTitle")}
            body={$_("shell.pageState.failedBody")}
            actions={[{
              label: $_("shell.pageState.retry"),
              kind: "primary",
              onClick: () => void loadPage(navPage),
            }]}
          />
        </div>
      {:else}
        <div class="page-state">
          <NocturneState
            layout="center"
            busy
            tone="info"
            eyebrow={$_("shell.pageState.loading")}
            title={$_("shell.pageState.openingTitle")}
            body={$_("shell.pageState.openingBody")}
          />
        </div>
      {/if}
    {:else if !isKeepAlivePage(navPage) && !readerActive}
      {#key navPage}
        {#if pageError}
          <div class="page-state">
            <NocturneState
              layout="center"
              tone="danger"
              icon="warning"
              eyebrow={$_("shell.pageState.status")}
              title={$_("shell.pageState.failedTitle")}
              body={$_("shell.pageState.failedBody")}
              actions={[{
                label: $_("shell.pageState.retry"),
                kind: "primary",
                onClick: () => void loadPage(navPage),
              }]}
            />
          </div>
        {:else if cachedPageForNav || (pageComponent && pageLoadedKey === navPage)}
          {@const Page = cachedPageForNav ?? pageComponent}
          <Page
            {onOpenThemeEditor}
            {themeEditor}
            {onCloseThemeEditor}
            {onPreviewTheme}
            {onSelectSystemTheme}
            systemThemeSelected={store.settings.themeFollowsSystem === true}
            {onCheckUpdates}
            {onStopUpdates}
            {backupAuditPlan}
            {backupRestoreLaunchIntent}
          />
        {:else}
          <div class="page-state">
            <NocturneState
              layout="center"
              busy
              tone="info"
              eyebrow={$_("shell.pageState.loading")}
              title={$_("shell.pageState.openingTitle")}
              body={$_("shell.pageState.openingBody")}
            />
          </div>
        {/if}
      {/key}
    {/if}

  </div>

  {#if paneHosted && shellPane.content}
    <aside class="shell-pane" class:is-open={paneOpen} aria-label={shellPane.label} inert={!paneOpen || detailChrome}>
      <div class="shell-pane__in">{@render shellPane.content()}</div>
    </aside>
  {/if}

  {@render detailSurface()}

  {#if activityPanelMounted}
    {#if ActivityPopoverComponent}
      {@const ActivityPopoverView = ActivityPopoverComponent}
      <ActivityPopoverView
        seenBeforeAt={activitySeenBeforeOpen}
        anchorRight={activityAnchorRight}
        closing={activityPanelClosing}
        {onRetrySource}
      />
    {:else if activityOverlayError}
      <div class="activity-overlay-pending">
        <NocturneState
          layout="center"
          tone="danger"
          icon="warning"
          eyebrow={$_("shell.detailState.status")}
          title={$_("shell.pageState.failedTitle")}
          body={activityOverlayError}
          actions={[{
            label: $_("shell.pageState.retry"),
            kind: "primary",
            onClick: () => void ensureActivityOverlay().then((component) => { ActivityPopoverComponent = component; }),
          }]}
        />
      </div>
    {/if}
  {/if}

  {#if syncDetailsOpen}
    <SyncDetailsModal
      device={syncDetailsDevice}
      joined={syncDetailsJoined}
      progress={syncDetailsProgress}
      waitingWorks={syncDetailsWaitingWorks}
      paused={syncDetailsReplication?.paused ?? false}
      lastSyncAtMs={syncdLastSyncAtMs(syncDetailsReplication, syncDetailsDevice && !syncDetailsJoined ? [syncDetailsDevice] : [])}
      onClose={() => { syncDetailsOpen = false; }}
      onPairAgain={openSyncPairingFromDetails}
      onAllDetails={openSyncDeviceDetails}
      onTogglePause={syncDetailsReplication?.activeSessionKey ? toggleSyncDetailsPause : undefined}
      onFind={findWaitingWork}
    />
  {/if}

  {#if !readerActive}
    <MigrationDialogLayer />
  {/if}
</div>
{/if}

<style>
  .first-run-layout {
    position: relative;
    height: 100%;
  }

  .root {
    position: relative;
    height: 100%;
    display: grid;
    --shell-pane-w: 256px;
    /* Hiding or showing the pane: the column and the canvas edge glide, the pane's content fades. */
    --shell-pane-glide-columns: grid-template-columns 0.28s var(--ep-ease-out);
    --shell-pane-glide-edge: margin-right 0.28s var(--ep-ease-out);
    --shell-pane-glide-hide: visibility 0s 0.28s;
    --shell-pane-glide-fade: opacity 0.16s;
    grid-template-columns: var(--ep-side-w) minmax(0, 1fr) 0px;
    grid-template-rows: var(--ep-tb-h) minmax(0, 1fr);
    background: var(--ep-bg-base);
    overflow: hidden;
  }

  .root.is-rail {
    grid-template-columns: var(--ep-rail-w) minmax(0, 1fr) 0px;
  }

  .root.has-pane {
    grid-template-columns: var(--ep-side-w) minmax(0, 1fr) var(--shell-pane-w);
  }

  .root.is-rail.has-pane {
    grid-template-columns: var(--ep-rail-w) minmax(0, 1fr) var(--shell-pane-w);
  }

  .root.is-full {
    grid-template-columns: minmax(0, 1fr);
  }

  .main {
    grid-column: 2;
    grid-row: 2;
    container: canvas / inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    height: auto;
    min-width: 0;
    min-height: 0;
    margin: 0 var(--ep-canvas-gap) var(--ep-canvas-gap) 0;
    border-radius: var(--ep-radius-sheet);
    overflow: hidden;
    background: var(--ep-canvas-glow), var(--ep-bg-canvas);
    box-shadow: var(--ep-canvas-rim);
    overscroll-behavior: contain;
    z-index: var(--ep-z-canvas);
  }

  .root.has-pane .main {
    margin-right: 0;
  }

  /* Hiding or showing the pane glides the column and the canvas edge; every other column change stays instant. */
  .root.pane-glide {
    transition: var(--shell-pane-glide-columns);
  }

  .root.pane-glide .main {
    transition: var(--shell-pane-glide-edge);
  }

  /* The pane sits on the window, outside the canvas. Its content keeps its width while the column opens, so it is
     uncovered from the canvas edge rather than reflowed. */
  .shell-pane {
    grid-column: 3;
    grid-row: 2;
    position: relative;
    display: flex;
    justify-content: flex-end;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    visibility: hidden;
  }

  .shell-pane.is-open {
    visibility: visible;
  }

  .pane-glide .shell-pane:not(.is-open) {
    transition: var(--shell-pane-glide-hide);
  }

  .shell-pane__in {
    flex: none;
    display: flex;
    flex-direction: column;
    width: var(--shell-pane-w);
    padding: 37px 20px 16px 18px;
    overflow-y: auto;
    scrollbar-width: none;
    opacity: 0;
  }

  .shell-pane.is-open .shell-pane__in {
    opacity: 1;
  }

  .pane-glide .shell-pane__in {
    transition: var(--shell-pane-glide-fade);
  }

  .root.is-full .main.main--settings {
    background: transparent;
    box-shadow: none;
    border-radius: var(--component-layout-main-radius, 0);
  }

  .root.is-full .main {
    grid-column: 1;
    grid-row: 2;
    margin: 0;
    border-radius: var(--component-layout-main-radius, 0);
    background: var(--ep-bg-base);
  }

  /* ShellTitleBar owns the persistent window chrome (brand, nav buttons, Sync, Activity, caption).
     Legacy page-level .n-topbar stays hidden, also while the Command Palette is open: the palette
     carries its own field, as in the palette mockup. */
  .main :global(.window-controls-inline),
  .main :global(.n-topbar .activity-btn),
  .main :global(.n-topbar__left),
  .main :global(.n-topbar__right),
  .detail-layer :global(.window-controls-inline),
  .detail-layer :global(.n-topbar .activity-btn),
  .detail-layer :global(.n-topbar__left),
  .detail-layer :global(.n-topbar__right) {
    display: none;
  }

  .main :global(.n-topbar),
  .detail-layer :global(.n-topbar) {
    display: none;
  }

  .main :global(.n-content),
  .detail-layer :global(.n-content) {
    margin-top: 0;
    height: 100%;
  }

  .main--settings {
    isolation: isolate;
  }

  /* Standalone screens keep their Svelte outro lifecycle without joining the content crossfade.
     Downloads has its own animation; Settings also changes the shell width. */
  .main:not([data-selected-route="downloads"]) > :global(.epigraph-port--downloads),
  .main:not([data-selected-route="settings"]) > :global(.epigraph-port--settings) {
    display: none;
  }
  .page-keepalive {
    /* The shell reduced-motion rule otherwise gives the default opacity transition 1ms. */
    transition-property: none;
    flex: 1;
    min-width: 0;
    min-height: 0;
    position: relative;
    /* Pages scroll inside themselves. Without the clip, a page rising in overflowed .main for the length of
       its entrance: a scrollbar came and went, narrowing the Library grid and re-laying out every card twice. */
    overflow: clip;
  }

  /* `is-front` rather than the shared `is-active`: rules such as `.n-icon-btn.is-active svg` made every switch
     re-check each icon inside both pages. */
  .page-keepalive:not(.is-front) {
    position: absolute;
    inset: 0;
    z-index: var(--component-app-keepalive-hidden-z-index);
    /* content-visibility instead of visibility: toggling an inherited visibility left WebView2 holding a
       stale `hidden` style on blocks that were animating in, so parts of a returning page stayed blank.
       It also skips rendering the hidden pages altogether. */
    content-visibility: hidden;
    opacity: 0;
    /* No `pointer-events: none`: it is inherited, so each switch restyled every card of the page. A skipped
       page takes no hits, and an outgoing one sits under the page that arrives. */
    overflow: hidden;
    contain: layout paint style;
  }

  /* Once a detail surface finishes covering the shell, hide the kept-alive page underneath so
     scrolling chapters doesn't pay paint cost for the hidden grid. */
  .page-keepalive.is-covered {
    content-visibility: hidden;
  }

  .page-keepalive:not(.is-front):global([data-route-outgoing]) {
    content-visibility: visible;
    z-index: calc(var(--component-app-leaving-page-z-index) - 1);
  }

  /* A page root on its way out (`leaveView`). */
  :global(:root [data-leaves][inert]) {
    position: absolute;
    inset: 0;
    z-index: var(--component-app-leaving-page-z-index);
  }

  .main > :global([data-route-arriving]) {
    z-index: var(--component-app-leaving-page-z-index);
  }

  /* Work details live above Sidebar, canvas and side pane so entering/exiting never resizes or
     reflows the shell underneath, and stay below ShellTitleBar (25) and ActivityPopover (40). */
  .detail-layer {
    position: absolute;
    inset: 0;
    container: canvas / inline-size;
    overflow: hidden;
    z-index: calc(var(--ep-z-canvas) + 18);
    background: var(--ep-bg-base, var(--component-detail-layer-bg));
  }

  .root > .detail-layer:global([inert]) {
    z-index: calc(var(--ep-z-canvas) + 17);
  }
  .root > .detail-layer {
    top: var(--ep-tb-h);
  }

  .detail-layer > :global(.series-v3-root.detail-focus) {
    /* The route arrival owns the full-page entrance instead of stacking the old mount fade. */
    animation-name: none;
  }
  .detail-layer--state {
    display: grid;
    place-items: center;
    padding: 32px;
  }

  .page-state {
    flex: 1;
    min-height: 0;
    display: grid;
    place-items: center;
    padding: 32px;
    /* A lazy route gets a readable loading/error state immediately, not a delayed blank canvas. */
    animation: none;
  }

</style>
