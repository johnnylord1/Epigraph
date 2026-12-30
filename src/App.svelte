<script lang="ts">
  import { createDownloadWatcher } from "./lib/downloads/completions";
  import { onDownloadQueueReport } from "./lib/downloads/queueReports";
  import { ANILIST_LOOKUP_TOAST_ID, NOVEL_LOOKUP_TOAST_ID } from "./lib/ui/navActivity.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { playRouteArrival } from "./lib/motion/motion";
  import { createNovelReaderPreparation, registerNovelReaderPreparation, type NovelReaderPreparation } from "./lib/reader/restorePreparation";
  import {
    getCurrentWebviewWindow,
    getCurrentWindow,
    getVersion,
    invoke,
    setGpuAccelerationSetting,
    listen,
    serverFetch,
    type TauriWindow,
  } from "./lib/bridge";
  import { enableBuiltinCloudflareSolver } from "./lib/flaresolverr";
  import { notifyInBackground, syncCloseToBackground } from "./lib/backgroundNotifications";
  import { mainWindowTitle } from "./lib/appTitle";
  import { sameData } from "./lib/sameData";
  import { learnLibraryWorks, onLibraryWorksOutdated, readLibraryWorks } from "./lib/library/readLibrary";
  import { getServerAuthHeader, gql, LIBRARY_GQL_TIMEOUT_MS } from "./lib/startupClient";
  import { getServerTargetInfo } from "./lib/serverTarget";
  import {
    SNAPSHOT_BOOT_FALLBACK_MS,
    shouldAutoStartManagedServer,
    shouldBootFromLibrarySnapshot,
  } from "./lib/serverBootPolicy";
  import {
    configureBuiltInLocalServerPorts,
    fallbackBuiltInServerPorts,
    DEFAULT_LOCAL_PROFILE_ID,
    type LocalProfileId,
    localProfileDisplayName,
    normalizeLocalProfileId as normalizeLocalProfileIdFromSession,
    normalizeServerUrl as normalizeServerUrlFromSession,
    resolveSessionProfile as resolveSessionProfileFromLocalProfiles,
    type LaunchTargetProfileOverrides,
  } from "./lib/localProfiles";
  import {
    GET_CHAPTERS,
    GET_CATEGORIES_SUMMARY,
    GET_DOWNLOAD_STATUS,
    GET_LIBRARY_TRACKING_SUMMARY,
    GET_LIBRARY_WORKS,
    GET_RESTORE_STATUS,
    GET_TRACKERS,
    RESTORE_BACKUP,
    UPDATE_EXTENSION,
  } from "./lib/startupQueries";
  import {
    store,
    addToast,
    showProgressToast,
    finishProgressToast,
    clearProgressToast,
    isProgressToastActive,
    LIBRARY_UPDATE_TOAST_ID,
    openBookReader,
    replaceBooksState,
    reloadBooksStateFromDisk,
    updateSettings,
    setActiveDownloads,
    setActiveBookId,
    setLibraryBootstrap,
    setCategories,
    setLibrarySection,
    setLibraryMangaSnapshot,
    setLibraryTrackingSummarySnapshot,
    setLibraryUpdateInFlight,
    requestLibraryCoverRetry,
    recordComicsUpdateNotifications,
    recordNovelUpdateNotifications,
    recordLibraryUpdateIssues,
    dismissLibraryUpdateIssues,
    recordLibraryRunResult,
    refreshAppReadingStateFromPersistence,
    setRuntimeSettingsTab,
    setSettingsOpen,
    hadPersistedStoreAtStartup,
  } from "./store/state.svelte";
  import { applyCustomTheme, clearCustomThemeProperties } from "./lib/theme/provider";
  import { applyAppearanceSettings, resolvePerformanceSettings } from "./lib/runtimeSettings";
  import type { EpigraphRestorePlan, EpigraphRestorePlannerRuntime } from "./lib/backup/epigraphRestorePlanner";
  import type { BackupLaunchIntent } from "./lib/backup/backupRollout";
  import type { EpigraphNovelRuntimeState } from "./lib/novels/snapshotNormalization";
  import type { RestoreReadinessSummary } from "./lib/reconciliation/types";
  import type { AniListLibraryLookupProgress } from "./lib/recommendations/anilistLibraryLookup";
  import { cache, CACHE_GROUPS, CACHE_KEYS, DEFAULT_TTL_MS } from "./lib/cache";
  import { normalizeCategories } from "./lib/library/categories";
  import { comicSourceLabel } from "./lib/library/comicFilters";
  import { affectedWorkCount, libraryUpdateFailureText } from "./lib/library/updateIssuePresentation";
  import { chapterLabel } from "./lib/library/chapterLabel";
  import { createShareImportCompletion } from "./lib/library/shareImportCompletion";
  import type { PersistedLibrarySnapshot } from "./lib/library/snapshot";
  import { hasLibrarySnapshot } from "./lib/library/snapshotPresence";
  import { setLibraryMotionEnvironment } from "./lib/library/motionGate";
  import { getLibraryVisibilityRegistryStats } from "./lib/library/visibilityRegistry";
  import { eventToKeybind, isEditableKeyboardTarget, isKeybindRecording } from "./lib/keybinds";
  import { hasActiveReaderCommandScope } from "./lib/reader/commands";
  import {
    announceServerWhenReady,
    configureLocalServerRuntime,
    ensureServerAwakeFor,
    isLoopbackServerUrl,
    maybeStandbyLocalServer,
    notifyServerReady,
    prepareManagedServerStartup,
    SERVER_READY_EVENT,
    serverProbeDelay,
  } from "./lib/serverLifecycle";
  import { isUntouchedInstall } from "./lib/untouchedInstall";
  import { firstRunLaunch } from "./components/firstRun/firstRunLaunch.svelte";
  import type { SyncdReplicationSnapshot } from "./lib/syncdDesktop";
  import type { TrackerCompletionTracker } from "./lib/library/completion";
  import { getBooksUpdateExcludedBookIds } from "./lib/library/bookUpdateExclusions";
  import type { Category, Chapter, DownloadStatus, DownloadQueueItem, Manga, Tracker } from "./lib/types";
  import type { ActiveDownload } from "./store/state.svelte";
  import { traceMediaAudit } from "./lib/mediaAudit";
  import { getImageCacheStats, trimImageCacheIfLoaded } from "./lib/imageCacheMetrics";
  import {
    UPDATE_FOCUS_COOLDOWN_MS,
    UPDATE_POLL_INTERVAL_MS,
    canRunFocusUpdateCheck,
    shouldNotifyUpdateVersion,
    type EpigraphUpdateStatus,
  } from "./lib/epigraphUpdater";
  import { _, applyAppLanguage, translate } from "./lib/i18n/runtime";
  import { operationFailure, presentOperationFailure, restorePlanSummary, type OperationFailure } from "./lib/i18n/operationPresentation";
  import { BUILTIN_THEMES, DEFAULT_BUILTIN_THEME_ID, normalizeThemeSelection } from "./lib/theme/contract";
  import { builtinThemeLabel } from "./lib/theme/themeLabels";
  import { CaretLeft, CaretRight, Eye } from "phosphor-svelte";
  import SplashScreen from "./components/layout/SplashScreen.svelte";
  import FirstRunEffectWarmup from "./components/firstRun/FirstRunEffectWarmup.svelte";
  import { playShellEntrance, pointerEffects, setAnimationPreference, SPLASH_EXIT_EVENT } from "./lib/motion/motion";
  import { NOVEL_RUNTIME_HOST_LABEL } from "./lib/novels/runtimeConstants";
  import { FIRST_RUN_COMPLETED_EVENT, FIRST_RUN_REOPENED_EVENT, readFirstRunPending, writeCompletedFirstRunMarker } from "./lib/firstRun";
  import { resumeFirstRunBackgroundSync } from "./lib/setup/firstRunBackgroundSync.svelte";
  import { createLibraryArrivalTracker, libraryLookupGate, libraryLookupsWaitForSync, setLibraryWorksArriving } from "./lib/recommendations/libraryLookupGate.svelte";
  import { patchLibraryWorks } from "./lib/library/landedWorks";
  import { downloadStatusPollIntervalMs } from "./lib/manga/downloadQueue";

  const onShareImportCompleted = createShareImportCompletion({
    addToast,
    translate,
    clearLibraryCache: () => cache.clearGroup(CACHE_GROUPS.LIBRARY),
    announceServerReady: () => window.dispatchEvent(new CustomEvent(SERVER_READY_EVENT)),
  });

  type DiscordRuntime = typeof import("./lib/discord");
  let discordRuntimePromise: Promise<DiscordRuntime> | null = null;

  function loadDiscordRuntime() {
    discordRuntimePromise ??= import("./lib/discord");
    return discordRuntimePromise;
  }

  async function initRpc(...args: Parameters<DiscordRuntime["initRpc"]>) {
    return (await loadDiscordRuntime()).initRpc(...args);
  }

  async function setNavigationPresence(...args: Parameters<DiscordRuntime["setNavigationPresence"]>) {
    return (await loadDiscordRuntime()).setNavigationPresence(...args);
  }

  async function setDownloadPresence(...args: Parameters<DiscordRuntime["setDownloadPresence"]>) {
    return (await loadDiscordRuntime()).setDownloadPresence(...args);
  }

  async function destroyRpc() {
    if (!discordRuntimePromise) return;
    return (await discordRuntimePromise).destroyRpc();
  }

  let themePreviewId = $state<string | null>(null);
  let systemLight = $state(false);
  const previewThemeIds = $derived([...BUILTIN_THEMES.map((theme) => theme.id), "system", ...store.settings.customThemes.map((theme) => theme.id)]);

  onMount(() => {
    const colorScheme = window.matchMedia("(prefers-color-scheme: light)");
    const updateScheme = () => (systemLight = colorScheme.matches);
    updateScheme();
    colorScheme.addEventListener("change", updateScheme);
    return () => colorScheme.removeEventListener("change", updateScheme);
  });

  onMount(() => {
    void setGpuAccelerationSetting(store.settings.gpuAcceleration !== false).catch(() => {});
  });

  onMount(() => {
    // Downloads kept "7 days after reading" fall due while the app is open or closed, so look on connecting and now and then.
    const sweepReadDownloads = () => {
      if ((store.settings.deleteChaptersAfterReading ?? "never") === "never") return;
      void import("./lib/reader/afterChaptersRead")
        .then(({ sweepReadDownloadsNow }) => sweepReadDownloadsNow())
        .catch(() => {});
    };
    const readDownloadSweep = setInterval(sweepReadDownloads, 6 * 60 * 60 * 1000);
    const applyServerSettingsAfterConnection = (event: Event) => {
      const serverUrl = (event as CustomEvent<{ serverUrl?: string }>).detail?.serverUrl;
      const profileId = store.runtimeResolvedLocalProfileId;
      if (!serverUrl || !profileId || serverUrl !== store.runtimeServerUrl) return;
      const profileServerUrl = store.runtimeResolvedLocalProfileMeta?.serverUrl;
      if (profileServerUrl && normalizeServerUrlFromSession(profileServerUrl) !== normalizeServerUrlFromSession(serverUrl)) return;

      const target = { serverUrl, profileId };
      const isTargetCurrent = () => store.runtimeServerUrl === target.serverUrl
        && store.runtimeResolvedLocalProfileId === target.profileId
        && (!store.runtimeResolvedLocalProfileMeta?.serverUrl
          || normalizeServerUrlFromSession(store.runtimeResolvedLocalProfileMeta.serverUrl) === normalizeServerUrlFromSession(target.serverUrl));
      const chosenSettings = {
        saveChaptersAsCbz: store.settings.saveChaptersAsCbz,
        downloadNewChapters: store.settings.downloadNewChapters,
        autoBackupSchedule: store.settings.autoBackupSchedule,
      };
      void import("./lib/settings/suwayomiSettings")
        .then(({ applyExplicitSuwayomiSettings }) => applyExplicitSuwayomiSettings(gql, chosenSettings, isTargetCurrent))
        .catch(() => {});
      sweepReadDownloads();
    };

    window.addEventListener(SERVER_READY_EVENT, applyServerSettingsAfterConnection);
    return () => {
      clearInterval(readDownloadSweep);
      window.removeEventListener(SERVER_READY_EVENT, applyServerSettingsAfterConnection);
    };
  });

  function resolvePreviewTheme(id: string) {
    return id === "system" ? (systemLight ? "light" : "nocturne") : id;
  }

  function selectSystemTheme() {
    updateSettings({ theme: systemLight ? "light" : "nocturne", themeFollowsSystem: true });
  }

  function previewThemeLabel(id: string) {
    const builtin = BUILTIN_THEMES.find((theme) => theme.id === id);
    if (builtin) return builtinThemeLabel(builtin, $_);
    return store.settings.customThemes.find((theme) => theme.id === id)?.name ?? "System";
  }

  function openThemePreview(id: string) {
    themePreviewId = id;
    store.setNavPage("library");
  }

  function stepThemePreview(direction: number) {
    if (!themePreviewId) return;
    const current = previewThemeIds.indexOf(themePreviewId);
    themePreviewId = previewThemeIds[(current + direction + previewThemeIds.length) % previewThemeIds.length];
  }

  function closeThemePreview(apply = false) {
    const theme = themePreviewId && resolvePreviewTheme(themePreviewId);
    if (apply && themePreviewId === "system") selectSystemTheme();
    else if (apply && theme) updateSettings({ theme: normalizeThemeSelection(theme, store.settings.customThemes) });
    themePreviewId = null;
    setRuntimeSettingsTab("appearance");
    setSettingsOpen(true);
  }

  $effect(() => {
    if (!themePreviewId || store.navPage === "library") return;
    if (store.navPage === "settings") setRuntimeSettingsTab("appearance");
    themePreviewId = null;
  });

  // Every setting saved replaces the settings, but only another theme may restyle the page and redraw the sky.
  const selected = $derived(resolvePreviewTheme(themePreviewId ?? (store.settings.themeFollowsSystem ? "system" : store.settings.theme)));
  const themeId = $derived(normalizeThemeSelection(selected, store.settings.customThemes ?? []));
  $effect(() => {
    const isCustom = themeId.startsWith("custom:");
    const root = document.documentElement;

    if (!isCustom) {
      clearCustomThemeProperties(root);
      root.setAttribute("data-theme", themeId);
      return;
    }

    const custom = store.settings.customThemes?.find(t => t.id === themeId);
    if (!custom || !applyCustomTheme(root, custom)) {
      clearCustomThemeProperties(root);
      root.setAttribute("data-theme", DEFAULT_BUILTIN_THEME_ID);
      return;
    }
  });

  $effect(() => {
    applyAppearanceSettings(store.settings, document.documentElement);
  });

  // Library works are matched to AniList in the background from start, so recommendations already
  // know their genres and other names when the search page opens. Each work is looked up once; a
  // library change only queues the works that were added.
  // Novels and books are looked up apart, on the novel trackers. Nothing is tracked: a recognised
  // work only feeds the recommendations and the tracking panel's suggestion.
  function lookupProgressToast(toastId: string, titles: { running: string; done: string }) {
    // The lookup goes on in the background; closing its toast hides it until the run ends.
    return (progress: AniListLibraryLookupProgress) => {
      if (progress.phase === "paused") {
        clearProgressToast(toastId);
        return;
      }
      if (progress.phase === "done") {
        finishProgressToast(toastId, {
          kind: "success",
          title: $_(titles.done),
          // Only the counts that are not zero, so the notice fits the title bar.
          body: [
            progress.matched > 0 ? $_("feedback_lookupRecognized", { count: progress.matched }) : "",
            progress.uncertain > 0 ? $_("feedback_lookupToReview", { count: progress.uncertain }) : "",
            progress.missed > 0 ? $_("feedback_lookupNotFound", { count: progress.missed }) : "",
          ].filter(Boolean).join(" · ") || undefined,
          duration: 6000,
        });
        return;
      }
      const checked = Math.max(0, progress.total - progress.remaining);
      showProgressToast(toastId, {
        kind: "info",
        title: $_(titles.running),
        body: $_("feedback.aniListLookupRunningBody", { remaining: progress.remaining, total: progress.total }),
        progress: progress.total > 0
          ? { current: checked, total: progress.total, percent: Math.floor((checked / progress.total) * 100) }
          : undefined,
      });
    };
  }
  const showAniListLookupProgress = lookupProgressToast(ANILIST_LOOKUP_TOAST_ID, {
    running: "feedback.aniListLookupRunning",
    done: "feedback.aniListLookupDone",
  });
  const showNovelLookupProgress = lookupProgressToast(NOVEL_LOOKUP_TOAST_ID, {
    running: "feedback.novelLookupRunning",
    done: "feedback.novelLookupDone",
  });
  // A restored or synced library arrives during setup; its lookups and their toasts wait until
  // setup is done, so they do not cover setup's own buttons, and until a sync setup left running
  // (or any later sync from a paired device) has brought every work here, so they read the whole
  // library. Settings can ask for them sooner.
  let firstRunOpen = $state(readFirstRunPending(hadPersistedStoreAtStartup));
  const libraryLookupsWait = $derived(firstRunOpen || libraryLookupsWaitForSync());
  // Bumped once a requested analysis has cleared the lookups, so both start over on the library.
  let libraryAnalysisRun = $state(0);
  $effect(() => {
    const requested = libraryLookupGate.requested;
    if (requested === 0) return;
    void import("./lib/recommendations/anilistLibraryLookup").then((lookup) => {
      lookup.stopAniListLibraryLookup();
      libraryAnalysisRun = requested;
    });
  });
  onMount(() => resumeFirstRunBackgroundSync());
  $effect(() => {
    const syncFirstRunOpen = () => { firstRunOpen = readFirstRunPending(hadPersistedStoreAtStartup); };
    window.addEventListener(FIRST_RUN_COMPLETED_EVENT, syncFirstRunOpen);
    window.addEventListener(FIRST_RUN_REOPENED_EVENT, syncFirstRunOpen);
    return () => {
      window.removeEventListener(FIRST_RUN_COMPLETED_EVENT, syncFirstRunOpen);
      window.removeEventListener(FIRST_RUN_REOPENED_EVENT, syncFirstRunOpen);
    };
  });
  $effect(() => {
    if (libraryLookupsWait) return;
    void libraryAnalysisRun;
    const works = store.libraryMangaSnapshot;
    if (works.length === 0) return;
    void import("./lib/recommendations/anilistLibraryLookup").then((lookup) => {
      lookup.syncLibraryAniListLookup(works, showAniListLookupProgress);
    });
  });
  $effect(() => {
    // Novels are read from their saved library state, again on each page change so added novels
    // are queued; books follow the store. A tracked work is already known for certain by the entry the
    // user picked on the tracker, so it is not looked up.
    if (libraryLookupsWait) return;
    void store.navPage;
    void libraryAnalysisRun;
    const books = store.books.map((book) => ({ id: book.id, key: `book:${book.id}`, title: book.title, author: book.author, genres: book.genres }));
    const scope = { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
    void Promise.all([
      import("./lib/novels/libraryState").then((novels) => novels.loadNovelLibraryState(scope)).catch(() => null),
      import("./lib/recommendations/anilistLibraryLookup"),
      import("./lib/tracking/providerInventory"),
      import("./lib/tracking/trackedNovels"),
    ]).then(([state, lookup, providers, trackedNovels]) => {
      const tracked = providers.loadNativeTrackedNovels(scope);
      const novels = (state?.entries ?? []).map((entry) => ({ id: entry.id, key: `novel:${entry.id}`, title: entry.title, author: entry.author, genres: entry.tags }));
      const untracked = [...novels, ...books]
        .filter((work) => !trackedNovels.findTrackedNovel(tracked, { novelId: work.id, title: work.title }))
        .map(({ id: _id, ...work }) => work);
      lookup.syncLibraryNovelLookup(untracked, scope, showNovelLookupProgress);
    });
  });

  let themeEditorOpen   = $state(false);
  let themeEditorModal = $state(false);
  let themeEditorEditId = $state<string | null>(null);
  let themeEditorImportFile = $state<File>();
  let themeEditorTrigger: HTMLElement | null = null;
  let pendingShareImportLink = $state<string | null>(null);
  const activeReaderChapter = $derived(store.activeChapter);
  const activeReaderChapterId = $derived(store.activeChapter?.id ?? null);
  const readerRenderKey = $derived(activeReaderChapterId === null ? null : `${activeReaderChapterId}:${store.readerSessionId}`);

  type LazyModule = { default: any };
  type LazyKey =
    | "novelRuntimeHost"
    | "layout"
    | "toaster"
    | "mangaReader"
    | "bookReader"
    | "novelReader"
    | "themeEditor"
    | "searchPalette"
    | "libraryImport";

  const lazyLoaders: Record<LazyKey, () => Promise<LazyModule>> = {
    novelRuntimeHost: () => import("./components/novels/NovelRuntimeHost.svelte"),
    layout: () => import("./components/layout/Layout.svelte"),
    toaster: () => import("./components/ui/TitleBarNotice.svelte"),
    mangaReader: () => import("./components/reader/Reader.svelte"),
    bookReader: () => import("./components/reader/BookReader.svelte"),
    novelReader: () => import("./components/reader/NovelReader.svelte"),
    themeEditor: () => import("./components/settings/ThemeEditor.svelte"),
    searchPalette: () => import("./components/search/SearchPalette.svelte"),
    libraryImport: () => import("./components/library/LibraryImportModal.svelte"),
  };

  let NovelRuntimeHostComponent = $state<any>(null);
  let LayoutComponent = $state<any>(null);
  let ToasterComponent = $state<any>(null);
  let MangaReaderComponent = $state<any>(null);
  let BookReaderComponent = $state<any>(null);
  let NovelReaderComponent = $state<any>(null);
  let novelReaderInstance = $state<NovelReaderPreparation | null>(null);
  let appContent = $state<HTMLDivElement>();
  const readerSurface = $derived(activeReaderChapter ? "comics" : store.activeBookReaderId ? "book" : store.activeNovelReader ? "novel" : null);
  let previousReaderSurface: "comics" | "book" | "novel" | null = null;
  let returningFromReader = $state(false);
  $effect.pre(() => {
    const next = readerSurface;
    if (next === previousReaderSurface) return;
    returningFromReader = next === null;
    previousReaderSurface = next;
    // The covered shell leaves the Tab order; the control that opened the reader must not keep the keys.
    const focused = document.activeElement;
    if (next && focused instanceof HTMLElement && focused.closest(".shell-host")) focused.blur();
  });
  // Launching straight into a reader leaves the shell for when it is first needed.
  let shellMounted = $state(false);
  $effect.pre(() => {
    if (readerSurface === null) shellMounted = true;
  });
  let enteredReaderSurface: "comics" | "book" | "novel" | null = null;
  $effect(() => {
    const kind = readerSurface;
    const content = appContent;
    const ready = kind === "comics" ? MangaReaderComponent : kind === "book" ? BookReaderComponent : kind === "novel" ? NovelReaderComponent : null;
    if (!kind) enteredReaderSurface = null;
    if (!kind || !content || !ready || kind === enteredReaderSurface) return;
    enteredReaderSurface = kind;
    let canceled = false;
    let motion: Animation | null = null;
    void tick().then(() => {
      if (!canceled) motion = playRouteArrival(content.querySelector(".reader-viewport-wrapper"));
    });
    return () => { canceled = true; motion?.cancel(); };
  });

  const prepareNovelReader = createNovelReaderPreparation(
    () => novelReaderInstance,
    () => store.activeNovelReader !== null,
  );
  onMount(() => registerNovelReaderPreparation(prepareNovelReader));
  let ThemeEditorComponent = $state<any>(null);
  let SearchPaletteComponent = $state<any>(null);
  let LibraryImportComponent = $state<any>(null);
  let lazyRetryEpoch = $state(0);
  const lazyComponentPromises = new Map<LazyKey, Promise<any>>();
  const lazyComponentRetryTimers = new Map<LazyKey, ReturnType<typeof setTimeout>>();
  const lazyComponentRetryCounts = new Map<LazyKey, number>();

  function scheduleLazyComponentRetry(key: LazyKey) {
    if (lazyComponentRetryTimers.has(key)) return;
    const retryCount = (lazyComponentRetryCounts.get(key) ?? 0) + 1;
    if (retryCount > 4) return;
    lazyComponentRetryCounts.set(key, retryCount);
    const timer = setTimeout(() => {
      lazyComponentRetryTimers.delete(key);
      lazyRetryEpoch += 1;
    }, 1_500 * (2 ** (retryCount - 1)));
    lazyComponentRetryTimers.set(key, timer);
  }

  async function ensureLazyComponent(key: LazyKey) {
    let pending = lazyComponentPromises.get(key);
    if (!pending) {
      pending = lazyLoaders[key]()
        .then((module) => {
          lazyComponentRetryCounts.delete(key);
          return module.default;
        })
        .catch(async (firstError) => {
          console.warn(`Retrying lazy component "${key}" after load failure:`, firstError);
          await new Promise((resolve) => setTimeout(resolve, 300));
          return lazyLoaders[key]().then((module) => {
            lazyComponentRetryCounts.delete(key);
            return module.default;
          });
        })
        .catch((error) => {
          console.error(`Failed to load lazy component "${key}":`, error);
          lazyComponentPromises.delete(key);
          scheduleLazyComponentRetry(key);
          return null;
        });
      lazyComponentPromises.set(key, pending);
    }
    return pending;
  }

  function openThemeEditor(id?: string | null, importFile?: File, modal = false) {
    themeEditorTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    themeEditorEditId = id ?? null;
    themeEditorImportFile = importFile;
    themeEditorModal = modal;
    themeEditorOpen   = true;
  }

  function closeThemeEditor() {
    const trigger = themeEditorTrigger;
    themeEditorTrigger = null;
    themeEditorOpen   = false;
    themeEditorEditId = null;
    themeEditorImportFile = undefined;
    if (trigger) void tick().then(() => {
      if (trigger.isConnected && store.navPage === "settings" && !themeEditorOpen) trigger.focus({ preventScroll: true });
    });
  }

  $effect(() => {
    if (store.navPage !== "settings" && themeEditorOpen) closeThemeEditor();
  });

  const STARTUP_FAILSAFE_MS = 300_000;
  let win: TauriWindow | null = null;
  let isNovelRuntimeHostWindow = $state(false);
  let runtimeWindowClassified = $state(false);


  let serverProbeOk = $state(false);
  let shellReady    = $state(false);
  let startupSplashVisible = $state(true);
  // Setup is next and what it draws first would freeze it, so the launch screen stays until that is drawn
  // and until the app knows whether setup is needed at all.
  const drawingFirstRun = $derived(firstRunOpen && (!firstRunLaunch.drawn || firstRunLaunch.checking));
  firstRunLaunch.covered = untrack(() => firstRunOpen);
  $effect(() => { if (!startupSplashVisible) firstRunLaunch.covered = false; });
  let startupLandingApplied = $state(false);
  let failed        = $state(false);
  let startupStillPreparing = $state(false);
  let notConfigured = $state(false);
  let startupFailureTitle = $state(translate("startup.couldNotStartProfile", { profile: localProfileDisplayName("MAIN", translate) }));
  let startupFailureDetail = $state<string | OperationFailure>(translate("startup.profileUnavailable", {
    profile: localProfileDisplayName("MAIN", translate),
    serverUrl: "http://127.0.0.1:4567",
  }));
  let startupStatusText = $state(translate("startup.initializingProfile", { profile: localProfileDisplayName("MAIN", translate) }));
  let startupHealthWatchInFlight = false;
  let startupFailsafeTimer: number | null = null;
  let idle          = $state(false);
  let uiMotionActive = $state(true);
  let systemReducedMotion = $state(false);
  // Settings › Appearance › Animations wins; without a choice the system setting applies.
  const effectivePerformanceSettings = $derived(resolvePerformanceSettings(store.settings));
  const animationsEnabled = $derived(effectivePerformanceSettings.uiAnimations ?? !systemReducedMotion);
  let devSplash     = $state(false);
  let bootReadyNotified = false;
  let lastSyncdRevalidatedProfileId = $state<string | null>(null);
  let syncdRevalidationInFlightProfileId = $state<string | null>(null);
  // A failed revalidation (Core not running yet) waits before trying again; releasing the guard at once
  // re-ran the effect immediately and retried in a tight loop.
  const SYNCD_REVALIDATION_RETRY_MS = 30_000;
  const lockEnabled = $derived(
    store.settings.appLockEnabled && (store.settings.appLockPin?.length ?? 0) >= 4,
  );
  const showIdleSplash = $derived(
    idle
      && lockEnabled
      && !store.activeChapter
      && !store.activeBookReaderId
      && !store.activeNovelReader
      && store.navPage !== "downloads",
  );

  let platformScale = $state(1.0);
  let _appliedZoom = -1;
  let _vhRafId: number | null = null;
  let uiMotionIdleTimer: number | null = null;
  const HUD_BASE_WIDTH = 1440;
  const HUD_BASE_HEIGHT = 900;
  const HUD_MIN_SCALE = 0.82;
  const HUD_MAX_SCALE = 1.08;

  function computeHudScale(uiZoom: number) {
    const visualWidth = window.innerWidth / uiZoom;
    const visualHeight = window.innerHeight / uiZoom;
    const scale = Math.min(visualWidth / HUD_BASE_WIDTH, visualHeight / HUD_BASE_HEIGHT);
    return Math.min(HUD_MAX_SCALE, Math.max(HUD_MIN_SCALE, scale));
  }

  function scheduleViewportMetrics(uiZoom = store.settings.uiZoom ?? 1.0) {
    if (_vhRafId !== null) cancelAnimationFrame(_vhRafId);
    _vhRafId = requestAnimationFrame(() => {
      _vhRafId = null;
      const visualWidth = window.innerWidth / uiZoom;
      const visualHeight = window.innerHeight / uiZoom;
      const hudScaleNumeric = computeHudScale(uiZoom);
      const shellVisualWidth = Math.max(320, visualWidth - (88 * hudScaleNumeric));
      const hudScale = hudScaleNumeric.toFixed(4);
      const contentScale = (1 + (hudScaleNumeric - 1) * 0.6).toFixed(4);
      const resolutionTier =
        shellVisualWidth <= 760 ? "compact" :
        shellVisualWidth <= 1220 ? "cozy" :
        "full";
      document.documentElement.style.setProperty("--visual-vh", `${visualHeight}px`);
      document.documentElement.style.setProperty("--visual-vw", `${visualWidth}px`);
      document.documentElement.style.setProperty("--app-shell-visual-width", `${shellVisualWidth}px`);
      document.documentElement.style.setProperty("--hud-scale", hudScale);
      document.documentElement.style.setProperty("--app-resolution-scale", contentScale);
      document.documentElement.setAttribute("data-app-resolution-tier", resolutionTier);
    });
  }

  function applyZoom() {
    const uiZoom = store.settings.uiZoom ?? 1.0;
    if (uiZoom === _appliedZoom) return;
    _appliedZoom = uiZoom;

    const pct = uiZoom * 100;
    document.documentElement.style.setProperty("--ui-zoom", String(uiZoom));
    document.documentElement.style.setProperty("--ui-scale", String(uiZoom));
    document.documentElement.style.zoom = `${pct}%`;
    scheduleViewportMetrics(uiZoom);
  }

  $effect(() => {
    applyAppLanguage(store.settings.appLanguage);
  });

  $effect(() => {
    if (isNovelRuntimeHostWindow) return;
    void syncCloseToBackground(store.settings.closeToBackground, {
      open: $_("tray.open"),
      quit: $_("tray.quit"),
    });
  });

  $effect(() => {
    const isReaderSurface = !!store.activeChapter || !!store.activeBookReaderId || !!store.activeNovelReader;
    document.body.dataset.appShellMode = isReaderSurface ? "reader" : "standard";
    return () => {
      delete document.body.dataset.appShellMode;
    };
  });

  $effect(() => {
    lazyRetryEpoch;
    if (isNovelRuntimeHostWindow && !NovelRuntimeHostComponent) {
      void ensureLazyComponent("novelRuntimeHost").then((component) => {
        if (component) NovelRuntimeHostComponent = component;
      });
    }
  });

  $effect(() => {
    lazyRetryEpoch;
    if (activeReaderChapter && !MangaReaderComponent) {
      void ensureLazyComponent("mangaReader").then((component) => {
        if (component) MangaReaderComponent = component;
      });
    }
  });

  $effect(() => {
    lazyRetryEpoch;
    if (runtimeWindowClassified && !isNovelRuntimeHostWindow && !LayoutComponent) {
      void ensureLazyComponent("layout").then((component) => {
        if (component) LayoutComponent = component;
      });
    }
  });

  $effect(() => {
    lazyRetryEpoch;
    if (store.toasts.length && !ToasterComponent) {
      void ensureLazyComponent("toaster").then((component) => {
        if (component) ToasterComponent = component;
      });
    }
  });

  $effect(() => {
    lazyRetryEpoch;
    if (store.activeBookReaderId && !BookReaderComponent) {
      void ensureLazyComponent("bookReader").then((component) => {
        if (component) BookReaderComponent = component;
      });
    }
  });

  $effect(() => {
    lazyRetryEpoch;
    if (store.activeNovelReader && !NovelReaderComponent) {
      void ensureLazyComponent("novelReader").then((component) => {
        if (component) NovelReaderComponent = component;
      });
    }
  });

  $effect(() => {
    lazyRetryEpoch;
    if (themeEditorOpen && !ThemeEditorComponent) {
      void ensureLazyComponent("themeEditor").then((component) => {
        if (component) ThemeEditorComponent = component;
      });
    }
  });

  let discordRpcStarted = false;
  let discordDownloadsActive = false;
  let lastDiscordPrivacySignature = "";
  let lastDiscordContextKey: string | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let pollInterval: ReturnType<typeof setInterval> | null = null;
  let libraryUpdateInterval: ReturnType<typeof setInterval> | null = null;
  let lastInteractionAt = Date.now();
  let unlistenDownload: (() => void) | undefined;
  let unlistenSyncdReplicationState: (() => void) | undefined;
  let unlistenSyncdReplicationError: (() => void) | undefined;
  let syncdListenersAttached = false;
  let syncdListenersPromise: Promise<void> | null = null;
  const syncdAppliedMarks = new Map<string, number>();
  let pageHidden = $state(false);
  // Minimized or hidden in the tray. WebView2 keeps `document.hidden` false for both, so this asks the
  // window itself. Only decorations nobody can see pause on it; a window that only lost focus is still on screen.
  let windowOutOfSight = $state(false);
  let windowOutOfSightCheck = 0;
  let appWindowFocused = true;
  let bootStartedAt = Date.now();
  let shellReadyAt = $state<number | null>(null);
  let lastDownloadEventAt = $state(Date.now());
  let lastRuntimeTrimAt = 0;
  let libraryBootstrapScopeKey: string | null = null;
  let libraryBootstrapInFlight: Promise<void> | null = null;
  let automaticLibraryUpdateInFlight: Promise<boolean> | null = null;
  let standbyInFlight = false;
  let standbyRetryAt = 0;
  let staleLibraryUpdateCheckTimer: ReturnType<typeof setTimeout> | null = null;
  let libraryUpdateRuntimePromise: Promise<typeof import("./lib/library/updateRuntime")> | null = null;

  function loadLibraryUpdateRuntime() {
    libraryUpdateRuntimePromise ??= import("./lib/library/updateRuntime");
    return libraryUpdateRuntimePromise;
  }

  async function clearStaleLibraryUpdateInFlight() {
    return (await loadLibraryUpdateRuntime()).clearStaleLibraryUpdateInFlight();
  }

  onMount(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    void listen<{ profileId: string; domain: "books" | "novels" }>("epigraph:v4-library-updated", (event) => {
      if (!active) return;
      const payload = event.payload;
      const currentProfileId = normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId)
        ?? normalizeLocalProfileIdFromSession(store.settings.defaultLocalProfileId);
      const appliedProfileId = normalizeLocalProfileIdFromSession(payload.profileId);
      if (!currentProfileId || currentProfileId !== appliedProfileId) return;
      if (payload.domain === "books") {
        void reloadBooksStateFromDisk(currentProfileId)
          .catch((error) => console.warn("Failed to refresh books after Sync V4 apply:", error));
        return;
      }

      void import("./lib/novels/libraryState")
        .then(async ({ reloadNovelLibraryState }) => {
          await reloadNovelLibraryState({ profileId: currentProfileId });
          if (active) store.bumpContentSetupVersion();
        })
        .catch((error) => console.warn("Failed to refresh novels after Sync V4 apply:", error));
    }).then((dispose) => {
      if (!active) dispose();
      else unlisten = dispose;
    }).catch((error) => console.warn("Failed to listen for Sync V4 library updates:", error));

    return () => {
      active = false;
      unlisten?.();
    };
  });

  async function handleReplicationState(payload: SyncdReplicationSnapshot) {
    if (!payload.lastAppliedAtMs || payload.lastAppliedScopes.length === 0) return;
    if (syncdAppliedMarks.get(payload.localProfileId) === payload.lastAppliedAtMs) return;
    syncdAppliedMarks.set(payload.localProfileId, payload.lastAppliedAtMs);

    const currentProfileId =
      normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId)
      ?? normalizeLocalProfileIdFromSession(store.settings.defaultLocalProfileId);

    const novelsApplied = payload.lastAppliedScopes.some((scope) => scope.startsWith("novels:profile:"));
    // Novel categories and memberships live in the shared Books category list.
    if (payload.lastAppliedScopes.includes("books:global") || novelsApplied) {
      try {
        await reloadBooksStateFromDisk(currentProfileId ?? store.runtimeResolvedLocalProfileId);
      } catch (error) {
        console.warn("Failed to refresh books after syncd replication apply:", error);
      }
    }

    if (novelsApplied) {
      const currentProfileId =
        normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId)
        ?? normalizeLocalProfileIdFromSession(store.settings.defaultLocalProfileId);
      if (currentProfileId && payload.localProfileId === currentProfileId) {
        try {
          const { reloadNovelLibraryState } = await import("./lib/novels/libraryState");
          await reloadNovelLibraryState({ profileId: currentProfileId });
          const { reloadNovelSourceClassificationState } = await import("./lib/novels/sourceClassificationState");
          await reloadNovelSourceClassificationState({ profileId: currentProfileId });
        } catch (error) {
          console.warn("Failed to refresh novels after syncd replication apply:", error);
        }
        store.bumpContentSetupVersion();
      }
    }
  }

  const novelDependencyAppliedMarks = new Map<string, number>();

  // Runs on every page, unlike the listener behind handleReplicationState: an apply missed here
  // leaves a repository both devices held unrecorded, so its later delete would never arrive.
  function reconcileNovelDependenciesAfterApply(payload: SyncdReplicationSnapshot) {
    if (!payload.lastAppliedAtMs) return;
    if (!payload.lastAppliedScopes.some((scope) => scope.startsWith("novels:profile:"))) return;
    if (novelDependencyAppliedMarks.get(payload.localProfileId) === payload.lastAppliedAtMs) return;
    novelDependencyAppliedMarks.set(payload.localProfileId, payload.lastAppliedAtMs);
    const currentProfileId =
      normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId)
      ?? normalizeLocalProfileIdFromSession(store.settings.defaultLocalProfileId);
    if (!currentProfileId || payload.localProfileId !== currentProfileId) return;
    // Plugins the other device uses are installed here from their declared repository.
    void import("./lib/novels/syncedDependencies")
      .then(async ({ reconcileSyncedNovelDependencies, hydrateSyncedNovelChapters }) => {
        await reconcileSyncedNovelDependencies(currentProfileId)
          .catch((error) => console.warn("Failed to install synced novel dependencies:", error));
        // With the plugins in place, synced novels list their full chapters from them.
        await hydrateSyncedNovelChapters({ profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl });
      })
      .catch((error) => console.warn("Failed to list synced novel chapters:", error));
  }

  const AUTOMATIC_LIBRARY_UPDATE_SETTLE_MS = 3 * 60 * 1000;

  type RuntimeDiagnosticsSnapshot = {
    bootMs: number | null;
    shellReady: boolean;
    navPage: string;
    pageHidden: boolean;
    activeDownloads: number;
    lastDownloadEventAgeMs: number;
    cache: ReturnType<typeof cache.stats>;
    imageCache: ReturnType<typeof getImageCacheStats>;
    libraryVisibility: ReturnType<typeof getLibraryVisibilityRegistryStats>;
    serverStandbyEligibleReason: string;
  };

  type RuntimeDiagnosticsBridge = {
    getSnapshot: () => RuntimeDiagnosticsSnapshot;
    getBackendSnapshot: () => Promise<unknown>;
  };

  function getRuntimeDiagnosticsSnapshot(): RuntimeDiagnosticsSnapshot {
    return {
      bootMs: shellReadyAt === null ? null : Math.max(0, shellReadyAt - bootStartedAt),
      shellReady,
      navPage: store.navPage,
      pageHidden,
      activeDownloads: store.activeDownloads.length,
      lastDownloadEventAgeMs: Math.max(0, Date.now() - lastDownloadEventAt),
      cache: cache.stats(),
      imageCache: getImageCacheStats(),
      libraryVisibility: getLibraryVisibilityRegistryStats(),
      serverStandbyEligibleReason: serverStandbyEligibilityReason(),
    };
  }

  function attachKnownCategoryMembers(
    categories: Category[],
    mangas: Manga[],
    persistedSnapshot: PersistedLibrarySnapshot | null,
  ): Category[] {
    const mangaById = new Map(mangas.map((manga) => [manga.id, manga]));
    const currentById = new Map(store.categories.map((category) => [category.id, category]));

    return normalizeCategories(categories).map((category) => {
      const currentNodes = currentById.get(category.id)?.mangas?.nodes;
      const memberIds = currentNodes
        ? currentNodes.map((manga) => manga.id)
        : persistedSnapshot?.categoryMembers[String(category.id)];
      if (!memberIds) return category;

      return {
        ...category,
        mangas: {
          nodes: memberIds
            .map((id) => mangaById.get(id))
            .filter((manga): manga is Manga => Boolean(manga)),
        },
      };
    });
  }

  async function preloadLibrarySnapshot(force = false) {
    if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return null;

    const { loadLibrarySnapshot, saveLibrarySnapshot } = await import("./lib/library/snapshot");

    const scopeKey = `${store.runtimeResolvedLocalProfileId}::${store.runtimeServerUrl}`;
    if (libraryBootstrapScopeKey === scopeKey && libraryBootstrapInFlight && store.libraryMangaSnapshot.length > 0) {
      return libraryBootstrapInFlight;
    }
    const persistedSnapshot = loadLibrarySnapshot({
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    });
    if (
      persistedSnapshot
      && store.libraryMangaSnapshot.length === 0
      && store.categories.length === 0
    ) {
      setLibraryMangaSnapshot(persistedSnapshot.mangas.map((manga: any) => ({
        ...manga,
        chapterCount: manga.chapters?.totalCount ?? manga.chapterCount ?? 0,
      })));
      setCategories(attachKnownCategoryMembers(
        persistedSnapshot.categories,
        persistedSnapshot.mangas,
        persistedSnapshot,
      ));
      // The persisted snapshot is only a warm start. Do not let setCategories()
      // pin its category list and bypass the live profile reconciliation below.
      cache.clear(CACHE_KEYS.CATEGORIES);
      setLibraryTrackingSummarySnapshot(persistedSnapshot.trackingSummary as TrackerCompletionTracker[]);
      setLibraryBootstrap("ready", scopeKey, persistedSnapshot.trackingSummary as TrackerCompletionTracker[]);
    }

    if (libraryBootstrapScopeKey === scopeKey && libraryBootstrapInFlight) {
      return libraryBootstrapInFlight;
    }
    if (
      !force
      && libraryBootstrapScopeKey === scopeKey
      && store.libraryBootstrapScopeKey === scopeKey
      && store.libraryBootstrapStatus === "ready"
      && store.libraryMangaSnapshot.length > 0
      && store.categories.length > 0
    ) {
      return null;
    }

    if (
      libraryBootstrapScopeKey === scopeKey
      && libraryBootstrapInFlight
    ) {
      return libraryBootstrapInFlight;
    }

    libraryBootstrapScopeKey = scopeKey;
    setLibraryBootstrap("loading", scopeKey);
    libraryBootstrapInFlight = (async () => {
      let [mangas, categories, trackingSummary] = await Promise.all([
        cache.get(
          CACHE_KEYS.LIBRARY,
          () => readLibraryWorks(),
          DEFAULT_TTL_MS,
          CACHE_GROUPS.LIBRARY,
        ),
        cache.get(
          CACHE_KEYS.CATEGORIES,
          () => gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_SUMMARY, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS).then((d) => normalizeCategories(d.categories.nodes)),
          DEFAULT_TTL_MS,
          CACHE_GROUPS.LIBRARY,
        ),
        cache.get(
          CACHE_KEYS.LIBRARY_TRACKING_SUMMARY,
          () => gql(GET_LIBRARY_TRACKING_SUMMARY, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS).then((data: any) => data.trackers.nodes as TrackerCompletionTracker[]),
          DEFAULT_TTL_MS,
          CACHE_GROUPS.LIBRARY,
        ),
      ]);

      if (mangas.length === 0) {
        cache.clear(CACHE_KEYS.LIBRARY);
        const liveMangas = await readLibraryWorks()
          .catch(() => mangas);
        if (liveMangas.length > 0) {
          mangas = liveMangas;
          cache.set(CACHE_KEYS.LIBRARY, liveMangas, CACHE_GROUPS.LIBRARY);
        }
      }

      const previousChapterCountById = new Map(store.libraryMangaSnapshot.map((manga) => [manga.id, manga.chapterCount]));
      const normalizedMangas = mangas.map((manga: any) => ({
        ...manga,
        chapterCount: manga.chapters?.totalCount ?? manga.chapterCount ?? previousChapterCountById.get(manga.id) ?? 0,
      }));
      const normalizedCategories = attachKnownCategoryMembers(
        categories,
        normalizedMangas,
        persistedSnapshot,
      );
      if (!sameData(store.libraryMangaSnapshot, normalizedMangas)) {
        setLibraryMangaSnapshot(normalizedMangas);
      }
      if (!sameData(store.categories, normalizedCategories)) {
        setCategories(normalizedCategories);
      }
      if (!sameData(store.libraryTrackingSummarySnapshot, trackingSummary)) {
        setLibraryTrackingSummarySnapshot(trackingSummary);
      }
      setLibraryBootstrap("ready", scopeKey, trackingSummary);
      saveLibrarySnapshot(
        {
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        },
        {
          mangas: normalizedMangas,
          categories: normalizedCategories,
          trackingSummary,
        },
      );
    })()
      .catch((error) => {
        const isAbort = (error instanceof DOMException && error.name === "AbortError")
          || (error instanceof Error && /abort/i.test(error.message));
        if (!isAbort) console.error("Library preload failed:", error);
        setLibraryBootstrap("error", scopeKey);
      })
      .finally(() => {
        libraryBootstrapInFlight = null;
      });

    return libraryBootstrapInFlight;
  }

  let syncedComicHydrationRunning = false;
  let syncedComicHydrationPending = false;
  let syncedComicHydrationChunkTimer: ReturnType<typeof setTimeout> | null = null;
  const SYNCED_COMIC_HYDRATION_MAX_WORKS_PER_PASS = 12;
  const SYNCED_COMIC_HYDRATION_CHUNK_PAUSE_MS = 2_500;
  function shouldPauseSyncedComicHydration() {
    return Boolean(store.activeChapter) || store.openDetachedReaderCount > 0 || pageHidden;
  }

  function clearSyncedComicHydrationChunkTimer() {
    if (syncedComicHydrationChunkTimer !== null) {
      clearTimeout(syncedComicHydrationChunkTimer);
      syncedComicHydrationChunkTimer = null;
    }
  }

  async function hydrateSyncedComicsFromLocalSources(priorityId?: number) {
    const profileId = store.runtimeResolvedLocalProfileId;
    const serverUrl = store.runtimeServerUrl;
    if (!profileId || !serverUrl) return;
    if (shouldPauseSyncedComicHydration()) return;
    clearSyncedComicHydrationChunkTimer();
    const scope = { profileId, serverUrl };
    const scopeKey = `${profileId}::${serverUrl}`;
    const isScopeCurrent = () => store.runtimeResolvedLocalProfileId === profileId
      && store.runtimeServerUrl === serverUrl
      && store.libraryBootstrapScopeKey === scopeKey;
    const isCurrent = () => isScopeCurrent() && !shouldPauseSyncedComicHydration();
    if (!isCurrent()) return;
    if (syncedComicHydrationRunning) {
      syncedComicHydrationPending = true;
      return;
    }
    if (store.libraryBootstrapStatus !== "ready" || store.libraryMangaSnapshot.length === 0) return;
    const needsHydration = store.libraryMangaSnapshot.some((manga) => {
      const initialized = (manga as typeof manga & { initialized?: boolean }).initialized;
      return !(initialized && Boolean(manga.thumbnailUrl));
    });
    if (!needsHydration) return;
    syncedComicHydrationRunning = true;
    const hydratedPatches = new Map<number, (typeof store.libraryMangaSnapshot)[number]>();
    let loadLibrarySnapshotFn: ((scope: { profileId: string; serverUrl: string }) => ReturnType<typeof import("./lib/library/snapshot").loadLibrarySnapshot>) | null = null;
    let saveLibrarySnapshotFn: typeof import("./lib/library/snapshot").saveLibrarySnapshot | null = null;
    let remainingAfterPass = 0;
    try {
      const [
        { hydrateSyncedWorks, prioritizeSyncedWorkHydration },
        { getManagedSourceRuntime },
        { fetchSourceMangaDetails, fetchSourceMangaChapters },
        { loadLibrarySnapshot, saveLibrarySnapshot },
      ] = await Promise.all([
        import("./lib/manga/syncedWorkHydration"),
        import("./lib/manga/runtime/managed"),
        import("./lib/manga/runtime/sourceOperations"),
        import("./lib/library/snapshot"),
      ]);
      if (priorityId) prioritizeSyncedWorkHydration(priorityId);
      loadLibrarySnapshotFn = loadLibrarySnapshot;
      saveLibrarySnapshotFn = saveLibrarySnapshot;
      if (!isCurrent()) return;
      const runtime = await getManagedSourceRuntime();
      const sources = await runtime.listSources();
      if (!isCurrent()) return;
      const sourceIds = new Set(sources.map((source) => source.id));
      const { hydrated, remaining } = await hydrateSyncedWorks([...store.libraryMangaSnapshot], sourceIds, {
        scopeKey,
        isCurrent,
        priorityIds: store.activeManga?.id ? [store.activeManga.id] : undefined,
        maxWorksPerPass: SYNCED_COMIC_HYDRATION_MAX_WORKS_PER_PASS,
        fetchManga: async (id, sourceId) => (await fetchSourceMangaDetails({ id, sourceId })).fetchManga.manga,
        fetchChapters: async (id, sourceId) => { await fetchSourceMangaChapters({ mangaId: id, sourceId }); },
        onManga: (details) => {
          hydratedPatches.set(details.id, details);
        },
      });
      remainingAfterPass = remaining;
      if (hydratedPatches.size > 0 && isScopeCurrent()) {
        const next = store.libraryMangaSnapshot.map((manga) => {
          const details = hydratedPatches.get(manga.id);
          return details
            ? { ...manga, ...details, source: details.source ?? manga.source, inLibrary: manga.inLibrary }
            : manga;
        });
        hydratedPatches.clear();
        setLibraryMangaSnapshot(next);
        cache.set(CACHE_KEYS.LIBRARY, next, CACHE_GROUPS.LIBRARY);
        const saved = loadLibrarySnapshot(scope);
        if (saved) saveLibrarySnapshot(scope, { ...saved, mangas: next, updatedAt: undefined });
      }
      // Chapter hydration is performed through Suwayomi's local mutation; refresh its counts only
      // when at least one work hydrated and no reader took focus, avoiding a reload loop.
      if (hydrated > 0 && isCurrent()) {
        await preloadLibrarySnapshot(true);
      }
    } catch (error) {
      console.warn("Synced comics could not be hydrated from installed sources:", error);
    } finally {
      if (hydratedPatches.size > 0 && isScopeCurrent() && loadLibrarySnapshotFn && saveLibrarySnapshotFn) {
        const next = store.libraryMangaSnapshot.map((manga) => {
          const details = hydratedPatches.get(manga.id);
          return details
            ? { ...manga, ...details, source: details.source ?? manga.source, inLibrary: manga.inLibrary }
            : manga;
        });
        setLibraryMangaSnapshot(next);
        cache.set(CACHE_KEYS.LIBRARY, next, CACHE_GROUPS.LIBRARY);
        const saved = loadLibrarySnapshotFn(scope);
        if (saved) saveLibrarySnapshotFn(scope, { ...saved, mangas: next, updatedAt: undefined });
      }
      syncedComicHydrationRunning = false;
      if (shouldPauseSyncedComicHydration()) {
        syncedComicHydrationPending = false;
        clearSyncedComicHydrationChunkTimer();
      } else if (syncedComicHydrationPending) {
        syncedComicHydrationPending = false;
        queueMicrotask(() => void hydrateSyncedComicsFromLocalSources());
      } else if (remainingAfterPass > 0 && isCurrent()) {
        syncedComicHydrationChunkTimer = setTimeout(() => {
          syncedComicHydrationChunkTimer = null;
          void hydrateSyncedComicsFromLocalSources();
        }, SYNCED_COMIC_HYDRATION_CHUNK_PAUSE_MS);
      }
    }
  }

  $effect(() => {
    store.libraryMangaSnapshot;
    store.contentSetupVersion;
    store.activeChapter;
    store.openDetachedReaderCount;
    const activeMangaId = store.activeManga?.id;
    pageHidden;
    if (shouldPauseSyncedComicHydration()) {
      clearSyncedComicHydrationChunkTimer();
      return;
    }
    if (
      store.libraryBootstrapStatus === "ready"
      && store.libraryMangaSnapshot.length > 0
    ) {
      void hydrateSyncedComicsFromLocalSources(activeMangaId);
    }
  });

  $effect(() => {
    store.contentSetupVersion;
    const profileId = store.runtimeResolvedLocalProfileId;
    const serverUrl = store.runtimeServerUrl;
    if (!shellReady || !profileId || !serverUrl || isNovelRuntimeHostWindow) return;
    void import("./lib/novels/syncedDependencies")
      .then(({ hydrateSyncedNovelChapters }) => hydrateSyncedNovelChapters({ profileId, serverUrl }))
      .catch((error) => console.warn("Synced novels could not be hydrated from installed plugins:", error));
  });

  function shouldKeepServerAwake() {
    return (
      store.navPage === "search"
      || store.navPage === "downloads"
      || Boolean(store.activeManga)
      || Boolean(store.activeChapter)
      || store.activeDownloads.length > 0
      || Boolean(store.activeSource)
    );
  }

  function serverStandbyEligibilityReason() {
    if (!store.settings.localServerStandbyEnabled) return "standby disabled";
    if (!idle) return "app is active";
    const standbyIdleMin = Math.max(1, Number(store.settings.localServerStandbyIdleMin ?? 10));
    if (Date.now() - lastInteractionAt < standbyIdleMin * 60 * 1000) return "waiting for idle timeout";
    if (msUntilNextLibraryUpdate() <= 5 * 60 * 1000) return "next library update is due soon";
    if (!store.runtimeServerUrl || !isLoopbackServerUrl(store.runtimeServerUrl)) return "server is external or missing";
    if (shouldKeepServerAwake()) return "server-backed surface is active";
    if (automaticLibraryUpdateInFlight || store.libraryUpdateInFlight) return "library update is running";
    return "eligible";
  }

  function nextLibraryUpdateDue(now = Date.now()) {
    if (!store.settings.autoLibraryUpdatesEnabled) return false;
    const intervalHours = Math.max(1, Number(store.settings.libraryUpdateIntervalHours ?? 12));
    const last = Number(store.settings.lastLibraryUpdateAt ?? 0);
    return !last || now - last >= intervalHours * 60 * 60 * 1000;
  }

  function msUntilNextLibraryUpdate(now = Date.now()) {
    if (!store.settings.autoLibraryUpdatesEnabled) return Number.POSITIVE_INFINITY;
    const intervalHours = Math.max(1, Number(store.settings.libraryUpdateIntervalHours ?? 12));
    const last = Number(store.settings.lastLibraryUpdateAt ?? 0);
    if (!last) return 0;
    return Math.max(0, (last + intervalHours * 60 * 60 * 1000) - now);
  }

  async function maybeStandbyAfterIdle(reason: string) {
    if (standbyInFlight) return;
    if (Date.now() < standbyRetryAt) return;
    if (!idle) return;
    if (!store.settings.localServerStandbyEnabled) return;
    const standbyIdleMin = Math.max(1, Number(store.settings.localServerStandbyIdleMin ?? 10));
    if (Date.now() - lastInteractionAt < standbyIdleMin * 60 * 1000) return;
    if (msUntilNextLibraryUpdate() <= 5 * 60 * 1000) return;
    if (!store.runtimeServerUrl || !isLoopbackServerUrl(store.runtimeServerUrl)) return;
    if (shouldKeepServerAwake()) return;
    if (automaticLibraryUpdateInFlight || store.libraryUpdateInFlight) return;

    standbyInFlight = true;
    try {
      if (await maybeStandbyLocalServer({ serverUrl: store.runtimeServerUrl })) {
        console.info(`Suwayomi entered standby after ${reason}.`);
      }
    } catch (error) {
      // Any change in the store runs this again, so a failure must not be retried on the next one.
      standbyRetryAt = Date.now() + 5 * 60 * 1000;
      console.warn("Could not put Suwayomi in standby:", error);
    } finally {
      standbyInFlight = false;
    }
  }

  function canRunAutomaticLibraryUpdateNow(reason: "startup" | "focus" | "interval") {
    // Automatic updates should never compete with active navigation or Library menus.
    // Manual updates still use the user's selected intensity and can be started on demand.
    if (!pageHidden && !idle) return false;
    if (Date.now() - bootStartedAt < AUTOMATIC_LIBRARY_UPDATE_SETTLE_MS) {
      return false;
    }
    if (!pageHidden && Date.now() - lastInteractionAt < AUTOMATIC_LIBRARY_UPDATE_SETTLE_MS) {
      return false;
    }
    return true;
  }

  async function retryFailedLibraryCovers() {
    const scope = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
      coverCacheGeneration: store.libraryCoverCacheGeneration,
    };
    const { forgetLibraryCoverProblems, getLibraryCoverProblem } = await import("./lib/library/coverCache");
    // Works whose source is not installed have nowhere to come from until the extension is installed.
    const retriable = store.libraryMangaSnapshot.filter((manga) => manga.source && getLibraryCoverProblem(scope, manga));
    if (!retriable.length) return;
    forgetLibraryCoverProblems(scope, retriable);
    requestLibraryCoverRetry(retriable.map((manga) => manga.id));
  }

  async function runAutomaticLibraryUpdate(reason: "startup" | "focus" | "interval" | "manual", sourceIds?: string[]) {
    if (automaticLibraryUpdateInFlight) return automaticLibraryUpdateInFlight;
    const updateRuntime = await loadLibraryUpdateRuntime();
    if (store.libraryUpdateInFlight) {
      await updateRuntime.clearStaleLibraryUpdateInFlight();
    }
    if (store.libraryUpdateInFlight) return null;
    if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return null;
    // Setup is still open: no source traffic (and no Cloudflare solves) until the user finishes it.
    if (readFirstRunPending(hadPersistedStoreAtStartup)) return null;
    if (reason !== "manual" && !nextLibraryUpdateDue()) return null;
    if (reason !== "manual" && !canRunAutomaticLibraryUpdateNow(reason)) return null;
    if (reason !== "manual" && shouldKeepServerAwake() && reason !== "startup") return null;

    setLibraryUpdateInFlight(true);
    const stopSignal = updateRuntime.beginLibraryUpdateSession();
    automaticLibraryUpdateInFlight = (async () => {
      const beforeUpdate = [...store.libraryMangaSnapshot];
      const updateRun = await updateRuntime.runSharedLibraryUpdate({
        reason: reason === "manual" ? "manual-library-update" : "auto-library-update",
        sourceIds,
      });
      const updatedAt = updateRun.updatedAt;
      updateSettings({ lastLibraryUpdateAt: updatedAt });
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
      await preloadLibrarySnapshot(true);
      await retryFailedLibraryCovers();
      if (updateRun.cancelled) {
        updateRuntime.finishLibraryUpdateToast({
          kind: "info",
          body: translate("libraryUpdate.stoppedPlain"),
          progress: updateRuntime.libraryUpdateProgressNumbers(updateRun.jobsInfo),
        });
        return false;
      }
      updateRuntime.showLibraryUpdateProgress(translate("libraryUpdate.reconciling"));
      const comicsReconcile = await reconcileLibrarySnapshotChaptersAfterUpdate(
        beforeUpdate,
        updateRun.changedMangaIds,
        updatedAt,
        updateRun.preloadedChapters,
      );
      const entries = recordComicsUpdateNotifications(comicsReconcile.notifications, updatedAt);
      const {
        groupRefreshedNovelChaptersForNotifications,
        refreshNovelLibraryFromSources,
      } = await import("./lib/novels/libraryRefresh");
      // A stop during the reconcile step skips the books; one during the books keeps what they refreshed.
      if (!stopSignal.aborted) updateRuntime.showLibraryUpdateProgress(translate("libraryUpdate.refreshingBooks"));
      const novelsResult = stopSignal.aborted ? null : await refreshNovelLibraryFromSources({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }, {
        concurrency: 1,
        downloadNewChapters: store.settings.downloadNewNovelChapters,
        excludedNovelIds: Array.from(getBooksUpdateExcludedBookIds(
          store.settings.booksCategories,
          store.settings.booksCategoryAssignments,
        )),
        onlyOngoing: store.settings.onlyUpdateOngoingNovels,
        pauseMs: 800,
        onProgress: updateRuntime.showNovelLibraryRefreshProgress,
        signal: stopSignal,
      });
      const novelNotifications = recordNovelUpdateNotifications(
        groupRefreshedNovelChaptersForNotifications(novelsResult?.newChapterEntries ?? []),
        updatedAt,
      );
      const comicsReconcileIssues = comicsReconcile.failedIds.map((mangaId) => {
        const manga = store.libraryMangaSnapshot.find((entry) => entry.id === mangaId) ?? beforeUpdate.find((entry) => entry.id === mangaId);
        const sourceName = comicSourceLabel(manga);
        return {
          runId: `comics-reconcile:${updatedAt}`,
          contentKind: "manga" as const,
          title: manga?.title ?? translate("library_hero_mangaFallback", { id: mangaId }),
          itemId: String(mangaId),
          sourceId: String(manga?.source?.id ?? manga?.sourceId ?? "unknown"),
          sourceName,
          extensionName: sourceName,
          message: translate("libraryUpdate.chapterListUnverified"),
          errorType: "unknown" as const,
        };
      });
      const novelIssues = (novelsResult?.failures ?? []).map((failure) => ({
        runId: `books-update:${updatedAt}`,
        contentKind: "novel" as const,
        title: failure.title,
        itemId: failure.novelId,
        sourceId: failure.sourceId,
        sourceName: failure.sourceName,
        extensionName: failure.sourceName,
        message: libraryUpdateFailureText(failure.error),
        errorType: failure.error.match(/timeout|timed out|abort/i) ? "timeout" as const
          : failure.error.match(/429|rate.?limit/i) ? "rate-limit" as const
            : failure.error.match(/missing source|source id/i) ? "missing-source" as const
              : "source-error" as const,
      }));
      const updateIssues = recordLibraryUpdateIssues([
        ...updateRun.issues,
        ...comicsReconcileIssues,
        ...novelIssues,
      ], updatedAt);
      const comicsIssueCount = affectedWorkCount([...updateRun.issues, ...comicsReconcileIssues]);
      const totalNewChapters = entries.reduce((sum, entry) => sum + entry.chapterDelta, 0)
        + novelNotifications.reduce((sum, entry) => sum + entry.chapterDelta, 0);
      const totalUpdatedTitles = entries.length + novelNotifications.length;
      // Only a run with something to report leaves a summary; a stopped run keeps the last one.
      if (!stopSignal.aborted) {
        recordLibraryRunResult("all", updateIssues.length > 0 || totalUpdatedTitles > 0 ? {
          kind: updateIssues.length > 0 ? "info" : "success",
          title: updateIssues.length > 0 ? $_("feedback.librarySyncIssues") : $_("ui_newChaptersFound"),
          body: updateIssues.length > 0
            ? $_("feedback.libraryIssuesBody", { issues: affectedWorkCount(updateIssues), sources: new Set(updateIssues.map((issue) => issue.sourceId)).size })
            : $_("feedback.newChaptersBody", { chapters: totalNewChapters, titles: totalUpdatedTitles }),
          createdAt: updatedAt,
        } : null);
      }
      // The update's toast ends with the run's result instead of a second toast beside it.
      const progress = updateRuntime.libraryUpdateProgressNumbers(updateRun.jobsInfo);
      if (stopSignal.aborted) {
        updateRuntime.finishLibraryUpdateToast({ kind: "info", body: translate("libraryUpdate.stoppedPlain"), progress });
      } else if (totalUpdatedTitles > 0) {
        const title = $_("ui_newChaptersFound");
        const body = $_("feedback.newChaptersBody", { chapters: totalNewChapters, titles: totalUpdatedTitles });
        if (updateIssues.length > 0) updateRuntime.finishLibraryUpdateWithIssues(affectedWorkCount(updateIssues), { body, progress });
        else updateRuntime.finishLibraryUpdateToast({ kind: "success", title, body, progress });
        void notifyInBackground("library", title, body);
      } else if (updateIssues.length > 0) {
        const title = $_("feedback.libraryUpdatedIssues");
        const body = $_("feedback.libraryUpdatedIssuesBody", { count: affectedWorkCount(updateIssues) });
        updateRuntime.finishLibraryUpdateWithIssues(affectedWorkCount(updateIssues), { progress });
        void notifyInBackground("library", title, body);
      } else {
        updateRuntime.finishLibraryUpdateToast({
          kind: "success",
          body: updateRuntime.formatLibraryUpdateFinalSummary($_("feedback.comicsLibrary"), updateRun.jobsInfo, comicsIssueCount),
          progress,
        });
      }
      await maybeStandbyAfterIdle("auto-library-update");
      return !stopSignal.aborted;
    })()
      .catch((error) => {
        console.warn("Automatic library update failed:", error);
        recordLibraryRunResult("all", {
          kind: "error",
          title: $_("feedback.automaticLibraryUpdateFailed"),
          body: error instanceof Error ? error.message : $_("feedback.libraryRefreshFailed"),
        });
        updateRuntime.finishLibraryUpdateToast({
          kind: "error",
          title: $_("feedback.automaticLibraryUpdateFailed"),
          body: error instanceof Error ? error.message : $_("feedback.libraryRefreshFailed"),
        });
        void notifyInBackground("library", $_("feedback.automaticLibraryUpdateFailed"), $_("feedback.libraryRefreshFailed"));
        return false;
      })
      .finally(() => {
        updateRuntime.endLibraryUpdateSession(stopSignal);
        automaticLibraryUpdateInFlight = null;
        setLibraryUpdateInFlight(false);
      });

    return automaticLibraryUpdateInFlight;
  }

  function checkLibraryUpdatesFromHome() {
    void runAutomaticLibraryUpdate("manual");
  }

  async function stopLibraryUpdatesFromHome() {
    const updateRuntime = await loadLibraryUpdateRuntime();
    await updateRuntime.stopSharedLibraryUpdate();
  }

  async function retryLibrarySourceFromActivity(
    sourceId: string,
    previousIssueIds: string[],
    contentKind: "manga" | "novel",
  ) {
    // The retry run records its own issues under new ids, so the rows it was started from go away.
    const dismissPreviousIssues = () => {
      const previousIds = new Set(previousIssueIds);
      dismissLibraryUpdateIssues(store.libraryUpdateIssues.filter((issue) => (
        previousIds.has(issue.id) && store.matchesRuntimeProfile(issue)
      )));
    };
    if (contentKind === "novel") {
      if (store.libraryUpdateInFlight) return false;
      const updateRuntime = await loadLibraryUpdateRuntime();
      if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return false;
      setLibraryUpdateInFlight(true);
      const stopSignal = updateRuntime.beginLibraryUpdateSession();
      const updatedAt = Date.now();
      try {
        const { groupRefreshedNovelChaptersForNotifications, refreshNovelLibraryFromSources } = await import("./lib/novels/libraryRefresh");
        updateRuntime.showLibraryUpdateProgress(translate("libraryUpdate.refreshingBooks"));
        const result = await refreshNovelLibraryFromSources({
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        }, {
          sourceIds: [sourceId],
          concurrency: 1,
          downloadNewChapters: store.settings.downloadNewNovelChapters,
          onlyOngoing: store.settings.onlyUpdateOngoingNovels,
          pauseMs: 800,
          onProgress: updateRuntime.showNovelLibraryRefreshProgress,
          signal: stopSignal,
        });
        recordNovelUpdateNotifications(groupRefreshedNovelChaptersForNotifications(result.newChapterEntries), updatedAt);
        const retriedIssues = recordLibraryUpdateIssues(result.failures.map((failure) => ({
          runId: `activity-novel-retry:${updatedAt}:${sourceId}`,
          contentKind: "novel" as const,
          title: failure.title,
          itemId: failure.novelId,
          sourceId: failure.sourceId,
          sourceName: failure.sourceName,
          extensionName: failure.sourceName,
          message: libraryUpdateFailureText(failure.error),
          errorType: failure.errorType ?? "source-error" as const,
          actionUrl: failure.actionUrl,
          retrySourceId: failure.retrySourceId,
          retryKind: failure.retryKind,
          recoveryHint: failure.recoveryHint,
        })), updatedAt);
        updateSettings({ lastLibraryUpdateAt: updatedAt });
        const previousIds = new Set(previousIssueIds);
        const remainingIssues = retriedIssues.filter((issue) => (
          store.matchesRuntimeProfile(issue)
          && !previousIds.has(issue.id)
          && ((issue.retrySourceId || issue.sourceId) === sourceId || issue.sourceId === sourceId)
        ));
        dismissPreviousIssues();
        updateRuntime.finishLibraryUpdateToast({
          kind: remainingIssues.length > 0 ? "info" : "success",
          title: remainingIssues.length > 0 ? translate("ui_sourceRetryFinishedWithIssues") : translate("ui_sourceRetryFinished"),
          body: translate("activity.novelRetryBody", {
            updated: result.updated,
            checked: result.checked,
            newChapters: result.newChapters,
          }),
        });
        return !result.stopped && remainingIssues.length === 0;
      } catch (error) {
        updateRuntime.finishLibraryUpdateToast({
          kind: "error",
          title: translate("ui_couldNotRetrySource"),
          body: error instanceof Error ? error.message : translate("ui_epigraphCouldNotRetryThisSource"),
        });
        return false;
      } finally {
        updateRuntime.endLibraryUpdateSession(stopSignal);
        setLibraryUpdateInFlight(false);
      }
    }

    const completed = await runAutomaticLibraryUpdate("manual", [sourceId]);
    if (!completed) return false;
    const previousIds = new Set(previousIssueIds);
    const remainingIssues = store.libraryUpdateIssues.filter((issue) => (
      store.matchesRuntimeProfile(issue)
      && !previousIds.has(issue.id)
      && ((issue.retrySourceId || issue.sourceId) === sourceId || issue.sourceId === sourceId)
    ));
    dismissPreviousIssues();
    return remainingIssues.length === 0;
  }

  $effect(() => {
    const hasVisibleLibraryUpdateProgress = store.libraryUpdateInFlight || isProgressToastActive(LIBRARY_UPDATE_TOAST_ID);
    if (!hasVisibleLibraryUpdateProgress) {
      if (staleLibraryUpdateCheckTimer) {
        clearTimeout(staleLibraryUpdateCheckTimer);
        staleLibraryUpdateCheckTimer = null;
      }
      return;
    }

    if (staleLibraryUpdateCheckTimer) clearTimeout(staleLibraryUpdateCheckTimer);
    staleLibraryUpdateCheckTimer = setTimeout(() => {
      staleLibraryUpdateCheckTimer = null;
      void clearStaleLibraryUpdateInFlight();
    }, 5_000);
  });

  async function reconcileLibrarySnapshotChaptersAfterUpdate(
    beforeUpdate: Manga[],
    candidateMangaIds: Iterable<number>,
    updatedAt: number,
    preloadedChapters?: Map<number, Chapter[]>,
  ) {
    const current = store.libraryMangaSnapshot;
    if (!current.length) return { changedIds: [] as number[], failedIds: [] as number[], notifications: [] };

    const { reconcileComicsChapterSnapshot } = await import("./lib/library/comicsChapterSnapshot");
    const result = await reconcileComicsChapterSnapshot({
      scope: {
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      },
      beforeMangas: beforeUpdate,
      afterMangas: current,
      candidateMangaIds,
      createdAt: updatedAt,
      concurrency: 3,
      preloadedChapters,
      fetchChapters: async (mangaId) => {
        const data = await gql<{ chapters: { nodes: Chapter[] } }>(
          GET_CHAPTERS,
          { mangaId },
          undefined,
          12000,
        );
        return data.chapters.nodes;
      },
    });

    if (result.changedIds.length > 0) {
      setLibraryMangaSnapshot(result.mangas);
      cache.set(CACHE_KEYS.LIBRARY, result.mangas, CACHE_GROUPS.LIBRARY);
      const { saveLibrarySnapshot } = await import("./lib/library/snapshot");
      saveLibrarySnapshot(
        {
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        },
        {
          mangas: result.mangas,
          categories: normalizeCategories(store.categories),
          trackingSummary: store.libraryTrackingSummarySnapshot,
        },
      );
    }

    if (result.failedIds.length > 0) {
      console.warn(`Could not reconcile chapter counts for ${result.failedIds.length} library titles.`);
    }

    return result;
  }

  function updateRuntimeDiagnosticsBridge() {
    (globalThis as typeof globalThis & { __EPIGRAPH_DIAGNOSTICS__?: RuntimeDiagnosticsBridge }).__EPIGRAPH_DIAGNOSTICS__ = {
      getSnapshot: getRuntimeDiagnosticsSnapshot,
      getBackendSnapshot: () => invoke("get_runtime_diagnostics"),
    };
  }

  type EpigraphAuditBridge = {
    showSplash: () => void;
    hideSplash: () => void;
    toggleSplash: () => void;
    bypassStartupSplash: () => void;
    bypassFirstRun: () => Promise<void>;
    openSettings: () => void;
    closeSettings: () => void;
    openLibrary: () => void;
    prepareLibrary: () => Promise<void>;
    openBooksLibrary: () => void;
    openFirstManga: () => void;
    openFirstReader: () => Promise<void>;
    openFirstBook: () => Promise<void>;
    openFirstBookReader: () => Promise<void>;
    openFirstPdfBook: () => Promise<void>;
    openFirstNovel: () => Promise<void>;
    getState: () => {
      navPage: string;
      librarySection: string;
      activeMangaId: number | null;
      activeChapterId: number | null;
      activeBookId: string | null;
      activeBookReaderId: string | null;
      settingsOpen: boolean;
      splashVisible: boolean;
      shellReady: boolean;
      profileId: string | null;
      serverUrl: string | null;
    };
    getSyncdPanelDiagnostics: () => {
      panelReady: string | null;
      hostStatus: string | null;
      hostStatusLive: string | null;
      hostStartStage: string | null;
      hostError: string | null;
      panelError: string | null;
      connectStatus: string | null;
      connectError: string | null;
      connectStateText: string | null;
      persistedCount: number;
    };
    readNovelLibraryPersistence: () => Promise<{
      storageRoot: string | null;
      rawState: string | null;
      state: unknown;
    }>;
    readBookLibraryPersistence: () => Promise<{
      storageRoot: string | null;
      rawState: string | null;
      state: unknown;
    }>;
    importBookFromPath: (sourcePath: string) => Promise<{
      id: string;
      title: string;
      subtype: string;
      categoryId: string;
    } | null>;
    setBookReadingState: (input: {
      bookId: string;
      progressPercent: number;
      bookmarkLabel: string;
    }) => Promise<{ bookId: string; progressCount: number; bookmarkCount: number }>;
    exportBooksBackupToPath: (path: string) => Promise<{
      path: string;
      sha256: string;
      bookCount: number;
      progressCount: number;
      bookmarkCount: number;
    }>;
    restoreBooksBackupFromPath: (path: string) => Promise<{
      bookCount: number;
      progressCount: number;
      bookmarkCount: number;
      issueCount: number;
    }>;
    mutateSyncdAuditBookFixture: (input?: {
      mode?: "progress" | "bookmark" | "clear_bookmarks";
      marker?: string | null;
      progressPercent?: number | null;
    }) => Promise<{
      bookId: string;
      progressPercent: number | null;
      bookmarkLabel: string | null;
      bookmarkCount: number;
    }>;
    mutateSyncdAuditNovelFixture: (input?: {
      mode?: "progress" | "bookmark" | "clear_bookmarks";
      marker?: string | null;
      progressPercent?: number | null;
    }) => Promise<{
      profileId: string | null;
      novelId: string;
      chapterId: string;
      progressPercent: number | null;
      bookmarkLabel: string | null;
      bookmarkCount: number;
    }>;
    enableMediaAudit: () => void;
    disableMediaAudit: () => void;
    showPerformanceToast: () => Promise<void>;
  };

  type EpigraphAuditWindow = globalThis.Window & {
    __epigraphShowSplash?: () => void;
    __epigraphAudit?: EpigraphAuditBridge;
    __epigraphMediaAudit?: boolean;
  };

  function showAuditSplash() {
    devSplash = true;
  }

  function hideAuditSplash() {
    devSplash = false;
  }

  function toggleAuditSplash() {
    devSplash = !devSplash;
  }

  function bypassAuditStartupSplash() {
    handleBypass();
  }

  async function bypassAuditFirstRun() {
    const enabled = await invoke<boolean>("is_webdriver_automation").catch(() => false);
    if (!enabled) throw new Error("WebDriver automation required.");
    writeCompletedFirstRunMarker(localStorage);
    window.dispatchEvent(new Event(FIRST_RUN_COMPLETED_EVENT));
  }

  function openAuditSettings(tab: "security" | "storage" | null | undefined = undefined) {
    if (tab !== undefined) {
      setRuntimeSettingsTab(tab);
    }
    setSettingsOpen(true);
  }

  function closeAuditSettings() {
    setSettingsOpen(false);
  }

  function openAuditLibrary() {
    store.setNavPage("library");
    closeAuditSettings();
    hideAuditSplash();
  }

  function openAuditBooksLibrary() {
    openAuditLibrary();
    setLibrarySection("books");
    updateSettings({
      booksLibraryUi: {
        ...store.settings.booksLibraryUi,
        activeCategoryId: null,
        typeFilter: "all",
        search: "",
      },
    });
  }

  function applyStartupLandingPage() {
    if (startupLandingApplied) return;
    startupLandingApplied = true;
    if (!store.settings.launchIntoLibrary) return;

    store.setNavPage("library");
    if (store.settings.defaultLibrarySection === "books") {
      setLibrarySection("books");
    } else if (store.settings.defaultLibrarySection === "comics") {
      setLibrarySection("comics");
    }
  }

  async function resolveAuditFirstManga(mangaId?: number | null): Promise<Manga | null> {
    if (mangaId && store.activeManga?.id === mangaId) return store.activeManga;
    if (!mangaId && store.activeManga) return store.activeManga;

    const snapshotMatch = mangaId
      ? store.libraryMangaSnapshot.find((manga) => manga.id === mangaId)
      : store.libraryMangaSnapshot[0];
    if (snapshotMatch) return snapshotMatch;

    const mangas = await readLibraryWorks().catch(() => []);
    if (mangas.length) store.setLibraryMangaSnapshot(mangas);
    return mangaId
      ? mangas.find((manga) => manga.id === mangaId) ?? null
      : mangas[0] ?? null;
  }

  async function openAuditFirstManga() {
    const manga = await resolveAuditFirstManga();
    if (manga) store.setActiveManga(manga);
  }

  async function openAuditFirstReader(mangaId?: number | null, chapterId?: number | null) {
    const manga = await resolveAuditFirstManga(mangaId);
    if (!manga) {
      return;
    }

    const data = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: manga.id }).catch(() => null);
    const chapters = [...(data?.chapters.nodes ?? [])]
      .sort((left, right) => (left.sourceOrder ?? 0) - (right.sourceOrder ?? 0));
    const chapter = (chapterId ? chapters.find((candidate) => candidate.id === chapterId) : null)
      ?? chapters.find((candidate) => candidate.isDownloaded)
      ?? chapters[0]
      ?? null;
    if (!chapter) {
      return;
    }

    store.openReader(chapter, chapters, manga);
  }

  async function resolveAuditFirstBook(bookId?: string | null) {
    openAuditBooksLibrary();
    const target = typeof bookId === "string" && bookId.trim()
      ? store.books.find((book) => book.id === bookId.trim()) ?? null
      : store.books[0] ?? null;
    return target;
  }

  async function openAuditFirstBook(bookId?: string | null) {
    const book = await resolveAuditFirstBook(bookId);
    if (!book) return;
    setActiveBookId(book.id);
  }

  async function openAuditFirstPdfBook() {
    const pdfBook = store.books.find((book) => book.subtype === "pdf") ?? null;
    await openAuditFirstBook(pdfBook?.id ?? null);
  }

  async function openAuditFirstBookReader(bookId?: string | null) {
    const book = await resolveAuditFirstBook(bookId);
    if (!book) return;
    setActiveBookId(book.id);
    openBookReader(book.id);
  }

  async function openAuditFirstNovel(novelId?: string | null) {
    openAuditBooksLibrary();
    updateSettings({
      booksLibraryUi: {
        ...store.settings.booksLibraryUi,
        activeCategoryId: null,
        typeFilter: "all",
        search: "",
      },
    });

    const { resolveAuditSyncScope } = await import("./lib/release/appAuditDataBridge");
    const scope = resolveAuditSyncScope();
    const { reloadNovelLibraryState, getNovelLibraryChapters, buildNovelDetailRecordFromLibrary } = await import("./lib/novels/libraryState");
    const state = await reloadNovelLibraryState(scope);
    const target = typeof novelId === "string" && novelId.trim()
      ? state.entries.find((entry) => entry.id === novelId.trim()) ?? null
      : state.entries[0] ?? null;
    if (!target) return;

    store.setActiveNovelDetail({
      novel: buildNovelDetailRecordFromLibrary(target, getNovelLibraryChapters(state, target.id)),
      inLibrary: true,
    });
  }

  function getAuditState() {
    return {
      navPage: store.navPage,
      librarySection: store.librarySection,
      activeMangaId: store.activeManga?.id ?? null,
      activeChapterId: store.activeChapter?.id ?? null,
      activeBookId: store.activeBookId,
      activeBookReaderId: store.activeBookReaderId,
      settingsOpen: store.settingsOpen,
      splashVisible: devSplash || startupSplashVisible,
      shellReady,
      profileId: normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId),
      serverUrl: normalizeServerUrlFromSession(store.runtimeServerUrl),
    };
  }

  function getSyncdPanelDiagnostics() {
    const textByTestId = (testId: string): string | null => {
      const node = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      return node?.innerText?.trim() || node?.textContent?.trim() || null;
    };

    return {
      panelReady: document.querySelector("[data-testid='syncd-panel-grid']")?.getAttribute("data-panel-ready") ?? null,
      hostStatus: textByTestId("syncd-host-status"),
      hostStatusLive: textByTestId("syncd-host-status-live"),
      hostStartStage: textByTestId("syncd-host-start-stage"),
      hostError: textByTestId("syncd-host-error"),
      panelError: textByTestId("syncd-panel-error"),
      connectStatus: textByTestId("syncd-connect-status"),
      connectError: textByTestId("syncd-connect-error"),
      connectStateText: textByTestId("syncd-connect-state"),
      persistedCount: document.querySelectorAll("[data-testid='syncd-persisted-session-item']").length,
    };
  }

  function enableMediaAudit() {
    (window as EpigraphAuditWindow).__epigraphMediaAudit = true;
  }

  function disableMediaAudit() {
    (window as EpigraphAuditWindow).__epigraphMediaAudit = false;
  }

  async function showPerformanceToast() {
    const enabled = await invoke<boolean>("is_webdriver_automation").catch(() => false);
    if (!enabled) throw new Error("WebDriver automation required.");
    addToast({
      id: "release-performance-toast",
      kind: "info",
      title: $_("feedback.performanceCheck"),
      body: $_("feedback.performanceCheckBody"),
      duration: 6_000,
    });
  }

  type AuditDataBridge = ReturnType<(typeof import("./lib/release/appAuditDataBridge"))["createAuditDataBridge"]>;
  let auditDataBridgePromise: Promise<AuditDataBridge> | null = null;

  function loadAuditDataBridge() {
    auditDataBridgePromise ??= import("./lib/release/appAuditDataBridge")
      .then(({ createAuditDataBridge }) => createAuditDataBridge());
    return auditDataBridgePromise;
  }

  function installAuditBridge() {
    const auditWindow = window as EpigraphAuditWindow;
    auditWindow.__epigraphShowSplash = showAuditSplash;
    auditWindow.__epigraphAudit = {
      showSplash: showAuditSplash,
      hideSplash: hideAuditSplash,
      toggleSplash: toggleAuditSplash,
      bypassStartupSplash: bypassAuditStartupSplash,
      bypassFirstRun: bypassAuditFirstRun,
      openSettings: openAuditSettings,
      closeSettings: closeAuditSettings,
      openLibrary: openAuditLibrary,
      prepareLibrary: async () => {
        await preloadLibrarySnapshot(true);
      },
      openBooksLibrary: openAuditBooksLibrary,
      openFirstManga: openAuditFirstManga,
      openFirstReader: openAuditFirstReader,
      openFirstBook: openAuditFirstBook,
      openFirstBookReader: openAuditFirstBookReader,
      openFirstPdfBook: openAuditFirstPdfBook,
      openFirstNovel: openAuditFirstNovel,
      getState: getAuditState,
      getSyncdPanelDiagnostics,
      readNovelLibraryPersistence: () => loadAuditDataBridge().then((bridge) => bridge.readNovelLibraryPersistence()),
      readBookLibraryPersistence: () => loadAuditDataBridge().then((bridge) => bridge.readBookLibraryPersistence()),
      importBookFromPath: (sourcePath) => loadAuditDataBridge().then((bridge) => bridge.importBookFromPath(sourcePath)),
      setBookReadingState: (input) => loadAuditDataBridge().then((bridge) => bridge.setBookReadingState(input)),
      exportBooksBackupToPath: (path) => loadAuditDataBridge().then((bridge) => bridge.exportBooksBackupToPath(path)),
      restoreBooksBackupFromPath: (path) => loadAuditDataBridge().then((bridge) => bridge.restoreBooksBackupFromPath(path)),
      mutateSyncdAuditBookFixture: (input) => loadAuditDataBridge().then((bridge) => bridge.mutateSyncdAuditBookFixture(input)),
      mutateSyncdAuditNovelFixture: (input) => loadAuditDataBridge().then((bridge) => bridge.mutateSyncdAuditNovelFixture(input)),
      enableMediaAudit,
      disableMediaAudit,
      showPerformanceToast,
    };
  }

  function uninstallAuditBridge() {
    const auditWindow = window as EpigraphAuditWindow;
    delete auditWindow.__epigraphShowSplash;
    delete auditWindow.__epigraphAudit;
  }

  function handleAuditShortcut(event: KeyboardEvent) {
    if (!(event.ctrlKey && event.altKey && event.shiftKey)) return;

    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      event.stopPropagation();
      toggleAuditSplash();
      return;
    }

    if (key === "o") {
      event.preventDefault();
      event.stopPropagation();
      openAuditSettings();
      return;
    }

    if (key === "x") {
      event.preventDefault();
      event.stopPropagation();
      hideAuditSplash();
      closeAuditSettings();
      return;
    }

    if (key === "d") {
      event.preventDefault();
      event.stopPropagation();
      void openAuditFirstManga();
      return;
    }

    if (key === "r") {
      event.preventDefault();
      event.stopPropagation();
      void openAuditFirstReader();
      return;
    }

    if (key === "b") {
      event.preventDefault();
      event.stopPropagation();
      openAuditBooksLibrary();
      return;
    }

    if (key === "n") {
      event.preventDefault();
      event.stopPropagation();
      void openAuditFirstBook();
      return;
    }

    if (key === "p") {
      event.preventDefault();
      event.stopPropagation();
      void openAuditFirstPdfBook();
      return;
    }

    if (key === "k") {
      event.preventDefault();
      event.stopPropagation();
      void openAuditFirstBookReader();
      return;
    }

    if (key === "v") {
      event.preventDefault();
      event.stopPropagation();
      void openAuditFirstNovel();
      return;
    }

    if (key === "l") {
      event.preventDefault();
      event.stopPropagation();
      openAuditLibrary();
    }
  }

  const watchDownloads = createDownloadWatcher(gql, announceDownloads);

  function announceDownloads(finished: DownloadQueueItem[]) {
    if (finished.length > 1) {
      const titles = new Set(finished.map((item) => item.chapter.manga?.title));
      const count = $_("detail.chapterCount", { count: finished.length });
      const title = titles.size === 1 ? [...titles][0] : null;
      addToast({ kind: "success", title: $_("settings.storage.downloadedChapters"), body: title ? `${title} — ${count}` : count, duration: 4000 });
      return;
    }
    const { manga, name } = finished[0].chapter;
    addToast({ kind: "success", title: $_("feedback.chapterDownloaded"),
      body: manga ? `${manga.title} — ${chapterLabel(name)}` : chapterLabel(name),
      duration: 4000 });
  }

  function mergePausedDownloads(next: ActiveDownload[]): ActiveDownload[] {
    const merged = new Map<number, ActiveDownload>();
    next.forEach((item) => merged.set(item.chapterId, item));
    store.pausedDownloads.forEach((item) => {
      if (!merged.has(item.chapterId)) {
        merged.set(item.chapterId, {
          chapterId: item.chapterId,
          mangaId: item.mangaId,
          progress: item.progress,
          state: "PAUSED",
        });
      }
    });
    return Array.from(merged.values());
  }

  function sameActiveDownloads(left: ActiveDownload[], right: ActiveDownload[]) {
    if (left.length !== right.length) return false;
    return left.every((entry, index) => {
      const other = right[index];
      return !!other
        && entry.chapterId === other.chapterId
        && entry.mangaId === other.mangaId
        && entry.progress === other.progress
        && entry.state === other.state;
    });
  }

  function commitActiveDownloads(next: ActiveDownload[]) {
    if (sameActiveDownloads(next, store.activeDownloads)) return;
    setActiveDownloads(next);
  }

  function applyQueue(next: DownloadQueueItem[], askedAt: number) {
      if (!watchDownloads(next, askedAt)) return;
      commitActiveDownloads(mergePausedDownloads(next.map(item => ({
        chapterId: item.chapter.id, mangaId: item.chapter.mangaId, progress: item.progress, state: item.state,
      }))));
  }

  function resetIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    lastInteractionAt = Date.now();
    idle = false;
    if (store.navPage === "downloads") return;
    const ms = (store.settings.idleTimeoutMin ?? 5) * 60 * 1000;
    if (ms === 0) return;
    idleTimer = setTimeout(() => idle = true, ms);
  }

  const idleEvents = ["mousemove", "mousedown", "keydown", "touchstart", "wheel"] as const;

  function trimRuntimeMemory(options: { minIntervalMs?: number } = {}) {
    const now = Date.now();
    const minIntervalMs = options.minIntervalMs ?? 15_000;
    if (now - lastRuntimeTrimAt < minIntervalMs) return;
    lastRuntimeTrimAt = now;

    cache.trimExpired(now);
    trimImageCacheIfLoaded(false);

  }

  function scheduleUiMotionPause() {
    if (uiMotionIdleTimer) {
      clearTimeout(uiMotionIdleTimer);
      uiMotionIdleTimer = null;
    }

    uiMotionActive = true;
    if (pageHidden) return;

    // Idle only pauses the few looping decorations (theme preview, branch lines). It never
    // re-styles the whole shell, and caches are trimmed when the window goes to the background,
    // not every few seconds, so returning to a page does not refetch its covers.
    uiMotionIdleTimer = window.setTimeout(() => {
      if (!pageHidden) uiMotionActive = false;
    }, 5_000);
  }

  $effect(() => {
    if (!shellReady) return;
    if (store.navPage === "downloads") {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      idle = false;
      scheduleUiMotionPause();
      return;
    }
    const handleFocus = () => {
      scheduleUiMotionPause();
    };
    idleEvents.forEach(e => window.addEventListener(e, resetIdle, { passive: true }));
    idleEvents.forEach(e => window.addEventListener(e, scheduleUiMotionPause, { passive: true }));
    window.addEventListener("focus", handleFocus, { passive: true });
    resetIdle();
    scheduleUiMotionPause();
    return () => {
      idleEvents.forEach(e => window.removeEventListener(e, resetIdle));
      idleEvents.forEach(e => window.removeEventListener(e, scheduleUiMotionPause));
      window.removeEventListener("focus", handleFocus);
      if (uiMotionIdleTimer) {
        clearTimeout(uiMotionIdleTimer);
        uiMotionIdleTimer = null;
      }
    };
  });

  $effect(() => {
    void store.settings.uiZoom;
    applyZoom();
  });

  $effect(() => onDownloadQueueReport(applyQueue));

  // Only poll when downloads are actually queued/running (not paused or errored entries).
  // Derived, so that progress alone does not restart the poll below.
  const activeDownloadCount = $derived(store.activeDownloads.filter(
    (item) => item.state === "QUEUED" || item.state === "DOWNLOADING" || !item.state,
  ).length);

  $effect(() => {
    if (!shellReady) return;
    const poll = () => {
      const askedAt = Date.now();
      return gql<{ downloadStatus: DownloadStatus }>(GET_DOWNLOAD_STATUS)
        .then(d => applyQueue(d.downloadStatus.queue, askedAt)).catch(console.error);
    };
    const readingActive = store.openDetachedReaderCount > 0 || Boolean(store.activeChapter);
    const intervalMs = downloadStatusPollIntervalMs({
      onDownloadsPage: store.navPage === "downloads",
      pageHidden: pageHidden || readingActive,
      activeDownloadCount,
    });
    if (intervalMs <= 0) return;
    poll();
    pollInterval = setInterval(() => {
      const shouldPollAggressively = store.navPage === "downloads";
      const eventAgeMs = Date.now() - lastDownloadEventAt;
      if (!shouldPollAggressively && eventAgeMs < 5000 && activeDownloadCount > 0) {
        return;
      }
      void poll();
    }, intervalMs);
    return () => {
      if (pollInterval) clearInterval(pollInterval);
      pollInterval = null;
    };
  });

  let silentUpdateCheckInFlight = false;
  let lastSilentUpdateCheckAt = 0;
  let lastNotifiedUpdateVersion: string | null = null;

  async function checkForUpdateSilently() {
    if (silentUpdateCheckInFlight) return;
    silentUpdateCheckInFlight = true;
    lastSilentUpdateCheckAt = Date.now();
    try {
      const status = await invoke<EpigraphUpdateStatus>("check_epigraph_update");
      window.dispatchEvent(new CustomEvent<EpigraphUpdateStatus>("epigraph-update-status", { detail: status }));
      if (status.update_available && status.version && shouldNotifyUpdateVersion(status.version, lastNotifiedUpdateVersion)) {
        const version = status.version;
        lastNotifiedUpdateVersion = version;
        addToast({
          kind: "info",
          title: $_("feedback.updateAvailableVersion", { version }),
          duration: 15000,
          actions: [
            { label: $_("feedback.updateNow"), run: () => void installUpdateFromToast(version) },
            { label: $_("feedback.updateWhatsNew"), run: openAboutSettings },
          ],
        });
      }
    } catch {
    } finally {
      silentUpdateCheckInFlight = false;
    }
  }

  function openAboutSettings() {
    setRuntimeSettingsTab("about");
    setSettingsOpen(true);
  }

  let toastUpdateInFlight = false;

  /** Installs the offered version from the toast itself; About stays the place for notes and other platforms. */
  async function installUpdateFromToast(version: string) {
    if (!navigator.userAgent.includes("Windows")) {
      openAboutSettings();
      return;
    }
    if (toastUpdateInFlight) return;
    toastUpdateInFlight = true;
    const toastId = "app-update-install";
    const title = $_("feedback.updateDownloading", { version });
    const body = $_("feedback.updateDownloadingBody");
    showProgressToast(toastId, { kind: "download", title, body });
    // The download reports the bytes received so far; the bar follows them when the size is known.
    const unlistenProgress = await listen<{ downloaded: number; total: number | null }>("update-progress", ({ payload }) => {
      const percent = payload.total ? Math.min(100, Math.floor((payload.downloaded / payload.total) * 100)) : undefined;
      showProgressToast(toastId, { kind: "download", title, body, progress: percent === undefined ? undefined : { percent } });
    }).catch(() => () => {});
    try {
      // On success the installer takes over and closes Epigraph; the restart action is a fallback.
      await invoke("download_and_install_update", { expectedVersion: version });
      finishProgressToast(toastId, {
        kind: "success",
        title: $_("feedback.updateReady"),
        duration: 0,
        actions: [{ label: $_("settings_inline_restartNow"), run: () => void invoke("restart_app") }],
      });
    } catch (error) {
      finishProgressToast(toastId, {
        kind: "error",
        title: $_("settings_inline_updateFailed"),
        body: error instanceof Error ? error.message : String(error),
        duration: 10000,
        actions: [
          { label: $_("feedback.updateNow"), run: () => void installUpdateFromToast(version) },
          { label: $_("feedback.updateWhatsNew"), run: openAboutSettings },
        ],
      });
    } finally {
      unlistenProgress();
      toastUpdateInFlight = false;
    }
  }

  let cancelProbe = false;
  /** This launch started the managed server without an error, so it is on its way. */
  let managedServerStarted = false;
  let startupProbeRun = 0;
  let stopSnapshotServerWatch = () => {};
  let pendingAuditOpen: LaunchTargetProfileOverrides["auditOpenOverride"] = null;
  let pendingAuditMangaId: number | null = null;
  let pendingAuditChapterId: number | null = null;
  let pendingAuditBookId: string | null = null;
  let pendingAuditMangaBackupPath: string | null = null;
  let pendingAuditBooksBackupPath: string | null = null;
  let pendingAuditNovelsBackupPath: string | null = null;
  let pendingAuditEpigraphBackupPath: string | null = null;
  let pendingRestoreMangaBackupPath: string | null = null;
  let pendingRestoreEpigraphBackupPath: string | null = null;
  let pendingRestoreHandoff = false;
  let pendingRestoreSourceProfileId: LocalProfileId | null = null;
  let backupAuditPlan = $state<EpigraphRestorePlan | null>(null);
  let backupRestoreLaunchIntent = $state<BackupLaunchIntent | null>(null);
  let runtimeAttachOnly = $state(false);

  interface LaunchTargetInfo extends LaunchTargetProfileOverrides {
    serverAuthEnabledOverride?: boolean | null;
    serverAuthUserOverride?: string | null;
    serverAuthPassOverride?: string | null;
    auditMangaBackupOverride?: string | null;
    auditBooksBackupOverride?: string | null;
    auditNovelsBackupOverride?: string | null;
    auditEpigraphBackupOverride?: string | null;
    restoreMangaBackupOverride?: string | null;
    restoreEpigraphBackupOverride?: string | null;
    restoreHandoffOverride?: boolean | null;
    restoreSourceProfileOverride?: string | null;
  }

  function activeProfileLabel(): string {
    return localProfileDisplayName(
      store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
      translate,
    );
  }

  function startupUnavailableDetail() {
    return translate("startup.profileUnavailable", {
      profile: activeProfileLabel(),
      serverUrl: store.runtimeServerUrl ?? getServerTargetInfo().url,
    });
  }

  function setStartupStatusCopy() {
    const prefix = activeProfileLabel();
    startupStatusText = runtimeAttachOnly
      ? translate("startup.attachingProfile", { profile: prefix })
      : translate("startup.initializingProfile", { profile: prefix });
    startupFailureTitle = translate("startup.couldNotStartProfile", { profile: prefix });
    startupStillPreparing = false;
    startupFailureDetail = startupUnavailableDetail();
  }

  function applyLaunchTarget(launchTarget: LaunchTargetInfo | null) {
    pendingAuditOpen = launchTarget?.auditOpenOverride ?? null;
    pendingAuditMangaId = launchTarget?.auditMangaIdOverride ?? null;
    pendingAuditChapterId = launchTarget?.auditChapterIdOverride ?? null;
    pendingAuditBookId = launchTarget?.auditBookIdOverride ?? null;
    pendingAuditMangaBackupPath = launchTarget?.auditMangaBackupOverride ?? null;
    pendingAuditBooksBackupPath = launchTarget?.auditBooksBackupOverride ?? null;
    pendingAuditNovelsBackupPath = launchTarget?.auditNovelsBackupOverride ?? null;
    pendingAuditEpigraphBackupPath = launchTarget?.auditEpigraphBackupOverride ?? null;
    pendingRestoreMangaBackupPath = launchTarget?.restoreMangaBackupOverride ?? null;
    pendingRestoreEpigraphBackupPath = launchTarget?.restoreEpigraphBackupOverride ?? null;
    pendingRestoreHandoff = Boolean(launchTarget?.restoreHandoffOverride);
    pendingRestoreSourceProfileId = normalizeLocalProfileIdFromSession(launchTarget?.restoreSourceProfileOverride);
    runtimeAttachOnly = Boolean(launchTarget?.attachOnlyOverride);
    (window as EpigraphAuditWindow).__epigraphMediaAudit = Boolean(launchTarget?.auditOpenOverride);

    const resolved = resolveSessionProfileFromLocalProfiles(
      launchTarget,
      store.settings.defaultLocalProfileId,
      store.settings.serverUrl,
      store.settings.customLocalProfiles,
    );

    store.runtimeResolvedLocalProfileId = resolved.profileId;
    store.runtimeResolvedLocalProfileMeta = resolved.profileMeta;
    store.runtimeProfileResolutionSource = resolved.resolutionSource;
    store.runtimeLaunchProfileOverride = resolved.launchProfileOverride;
    store.runtimeIsOverrideSession = resolved.isOverrideSession;
    updateSettings({});
    store.runtimeServerUrl = resolved.effectiveServerUrl;
    store.runtimeServerLabel = resolved.displayLabel;

    if (!resolved.isOverrideSession && normalizeLocalProfileIdFromSession(store.settings.defaultLocalProfileId) == null) {
      updateSettings({ defaultLocalProfileId: DEFAULT_LOCAL_PROFILE_ID });
    }

    if (typeof launchTarget?.serverAuthEnabledOverride === "boolean") {
      updateSettings({
        serverAuthEnabled: launchTarget.serverAuthEnabledOverride,
        serverAuthUser: launchTarget.serverAuthUserOverride ?? store.settings.serverAuthUser,
        serverAuthPass: launchTarget.serverAuthPassOverride ?? store.settings.serverAuthPass,
      });
    }

    setStartupStatusCopy();
  }

  function getProbeBases(): string[] {
    const primary = normalizeServerUrlFromSession(
      store.runtimeServerUrl
      ?? store.runtimeResolvedLocalProfileMeta?.serverUrl
      ?? store.settings.serverUrl
    );
    return primary ? [primary] : [];
  }

  async function readFileAsArrayBuffer(path: string): Promise<ArrayBuffer> {
    const storage = await import("./lib/books/storage");
    return storage.readFileAsArrayBuffer(path);
  }

  async function applyPendingAuditBooksRestore() {
    const path = pendingAuditBooksBackupPath?.trim();
    if (!path) return;
    pendingAuditBooksBackupPath = null;

    traceMediaAudit({
      event: "books.restore.audit.started",
      path,
    });

    try {
      const { restoreEpigraphBooksPayload } = await import("./lib/backup/booksBackup");
      const bytes = await readFileAsArrayBuffer(path);
      const restored = await restoreEpigraphBooksPayload(bytes);
      replaceBooksState({
        books: restored.books,
        bookProgress: restored.bookProgress,
        bookBookmarks: restored.bookBookmarks,
        booksCategories: restored.booksCategories,
        booksCategoryAssignments: restored.booksCategoryAssignments,
      });

      traceMediaAudit({
        event: "books.restore.audit.applied",
        path,
        exportMode: restored.exportMode,
        bookCount: restored.books.length,
        progressCount: restored.bookProgress.length,
        bookmarkCount: restored.bookBookmarks.length,
        issueCount: restored.issues.length,
        issues: restored.issues.map((issue) => ({
          code: issue.code,
          bookId: issue.bookId ?? null,
          path: issue.path ?? null,
        })),
        bookPaths: restored.books.map((book) => ({
          id: book.id,
          subtype: book.subtype,
          assetPath: book.assetPath,
          importPath: book.importPath,
          coverPath: book.coverPath ?? null,
        })),
      });

      addToast({
        kind: restored.issues.length ? "info" : "success",
        title: restored.issues.length ? $_("feedback.booksRestoreLoadedWithWarnings") : $_("feedback.booksRestoreLoaded"),
        body: $_("feedback.booksRestoredCount", { count: restored.books.length }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Books restore audit failed.";
      traceMediaAudit({
        event: "books.restore.audit.failed",
        path,
        message,
      });
      addToast({
        kind: "error",
        title: $_("feedback.booksRestoreAuditFailed"),
        body: message,
      });
      throw error;
    }
  }

  type BackupRestoreProgress = {
    mangaProgress: number;
    state: string;
    totalManga: number;
  };

  function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function pollAuditRestoreStatus(id: string): Promise<BackupRestoreProgress | null> {
    while (true) {
      const res = await gql<{ restoreStatus: BackupRestoreProgress | null }>(GET_RESTORE_STATUS, { id });
      const status = res.restoreStatus;
      const state = (status?.state ?? "").toUpperCase();
      if (!status || ["SUCCESS", "COMPLETED", "FAILED", "ERROR", "CANCELLED"].includes(state)) {
        return status ?? null;
      }
      await sleep(1200);
    }
  }

  async function installAuditRestoreExtensions(pkgNames: string[]) {
    for (const pkgName of pkgNames) {
      traceMediaAudit({
        event: "manga.restore.audit.extension.installing",
        pkgName,
      });
      await gql(UPDATE_EXTENSION, { id: pkgName, install: true });
    }
  }

  function mangaRestoreBlockedMessage(readiness: RestoreReadinessSummary): string {
    if (readiness.requiresInstallCount > 0) {
      return "Required manga source extensions are not usable on this server yet.";
    }
    if (readiness.unavailableCount > 0) {
      return "Some manga sources in the backup are unavailable on this server.";
    }
    return "Unified manga backup still needs manual source reconciliation before restore.";
  }

  function describeAuditError(error: unknown): string {
    if (error instanceof Error) {
      return error.message || error.name || "Manga restore audit failed.";
    }
    if (typeof error === "string" && error.trim()) {
      return error.trim();
    }
    try {
      const json = JSON.stringify(error);
      if (json && json !== "{}") return json;
    } catch {}
    return String(error || "Manga restore audit failed.");
  }

  async function loadNovelAuditRuntimeState(): Promise<EpigraphNovelRuntimeState> {
    const { loadNovelRepositoryState } = await import("./lib/novels/repositoryState");
    const state = await loadNovelRepositoryState({
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeResolvedLocalProfileMeta?.serverUrl ?? store.runtimeServerUrl,
    });

    return {
      repositoryUrls: state.repositories.map((repository) => repository.normalizedUrl),
      installedPluginIds: state.installedPlugins
        .filter((plugin) => plugin.enabled)
        .map((plugin) => plugin.pluginId),
      availableSourceIds: [...new Set(state.catalogEntries.map((entry) => entry.pluginId))],
    };
  }

  async function loadRestorePlannerRuntime(): Promise<EpigraphRestorePlannerRuntime> {
    const [{ loadSourceInventory }, { readOverlayFile }] = await Promise.all([
      import("./lib/reconciliation/sourceInventory"),
      import("./lib/reconciliation/overlay"),
    ]);
    const [inventory, trackersData, novelsRuntime, overlay] = await Promise.all([
      loadSourceInventory(),
      gql<{ trackers: { nodes: Tracker[] } }>(GET_TRACKERS),
      loadNovelAuditRuntimeState(),
      readOverlayFile(),
    ]);

    return {
      manga: {
        supported: true,
        inventory: inventory.inventory,
        availableExtensions: inventory.availableExtensions,
        trackers: trackersData.trackers.nodes ?? [],
        overlay,
      },
      activeProfileId: store.runtimeResolvedLocalProfileId,
      books: {
        supported: true,
      },
      novels: {
        ...novelsRuntime,
        supported: true,
      },
      app: {
        supported: true,
      },
    };
  }

  function novelsAuditSummaryBody(summary: {
    totalEntries: number;
    restoredUsableCount: number;
    restoredNeedsRepositoryCount: number;
    restoredNeedsPluginCount: number;
    restoredMetadataOnlyCount: number;
  }): string {
    return $_("feedback.novelsRestoreSummary", {
      total: summary.totalEntries,
      usable: summary.restoredUsableCount,
      repository: summary.restoredNeedsRepositoryCount,
      plugin: summary.restoredNeedsPluginCount,
      metadata: summary.restoredMetadataOnlyCount,
    });
  }

  async function applyPendingAuditEpigraphBackupPlan() {
    const path = pendingAuditEpigraphBackupPath?.trim();
    if (!path) return;
    pendingAuditEpigraphBackupPath = null;

    traceMediaAudit({
      event: "backup.plan.audit.started",
      path,
    });

    try {
      const { buildEpigraphRestorePlan } = await import("./lib/backup/epigraphRestorePlanner");
      const rawBytes = await readFileAsArrayBuffer(path);
      const runtime = await loadRestorePlannerRuntime();
      const plan = await buildEpigraphRestorePlan(rawBytes, runtime);
      backupAuditPlan = plan;
      setRuntimeSettingsTab("storage");

      traceMediaAudit({
        event: "backup.plan.audit.summarized",
        path,
        defaultTarget: plan.defaultTarget,
        canProceedWithRecommendedSelection: plan.canProceedWithRecommendedSelection,
        hasBlockedPayloads: plan.hasBlockedPayloads,
        hasUnsupportedPayloads: plan.hasUnsupportedPayloads,
        recommendedSelection: plan.recommendedSelection,
        summary: plan.summary,
        payloads: plan.payloads.map((payload) => ({
          kind: payload.kind,
          status: payload.status,
          canRestoreNow: payload.canRestoreNow,
          needsUserAction: payload.needsUserAction,
          selectedByDefault: payload.selectedByDefault,
          summaryLabel: payload.summaryLabel,
          reasons: payload.reasons,
          warnings: payload.warnings,
        })),
        topLevelSkipped: plan.topLevelSkipped,
      });

      addToast({
        kind: plan.hasBlockedPayloads || plan.hasUnsupportedPayloads
          ? "error"
          : plan.recommendedSelection.length > 0
            ? "success"
            : "info",
        title: $_("feedback.unifiedRestorePlanLoaded"),
        body: restorePlanSummary(plan.summary, $_),
        duration: 20000,
      });
    } catch (error) {
      backupAuditPlan = null;
      const message = describeAuditError(error);
      traceMediaAudit({
        event: "backup.plan.audit.failed",
        path,
        message,
        detail: String(error),
      });
      addToast({
        kind: "error",
        title: $_("feedback.unifiedBackupPlanningFailed"),
        body: message,
        duration: 15000,
      });
      throw error;
    }
  }

  function applyPendingRestoreLaunchIntent() {
    const epigraphPath = pendingRestoreEpigraphBackupPath?.trim();
    const mangaPath = pendingRestoreMangaBackupPath?.trim();
    if (!epigraphPath && !mangaPath) return;

    backupRestoreLaunchIntent = {
      kind: epigraphPath ? "epigraph" : "manga",
      path: epigraphPath ?? mangaPath!,
      handoff: pendingRestoreHandoff,
      sourceProfileId: pendingRestoreSourceProfileId,
    };

    pendingRestoreEpigraphBackupPath = null;
    pendingRestoreMangaBackupPath = null;
    pendingRestoreHandoff = false;
    pendingRestoreSourceProfileId = null;
    setRuntimeSettingsTab("storage");
    setSettingsOpen(true);
  }

  $effect(() => {
    if (!backupRestoreLaunchIntent) return;
    setRuntimeSettingsTab("storage");
    if (!store.settingsOpen) {
      setSettingsOpen(true);
    }
  });

  async function applyPendingAuditNovelsRestore() {
    const path = pendingAuditNovelsBackupPath?.trim();
    if (!path) return;
    pendingAuditNovelsBackupPath = null;

    traceMediaAudit({
      event: "novels.restore.audit.started",
      path,
    });

    try {
      const [{ restoreEpigraphNovelsPayload }, { isLnReaderBackupZip, restoreLnReaderNovelsBackup }] = await Promise.all([
        import("./lib/backup/novelsBackup"),
        import("./lib/backup/lnreaderBackup"),
      ]);
      const rawBytes = await readFileAsArrayBuffer(path);
      const runtime = await loadNovelAuditRuntimeState();
      const restored = await isLnReaderBackupZip(rawBytes)
        ? await restoreLnReaderNovelsBackup(rawBytes, runtime)
        : await restoreEpigraphNovelsPayload(rawBytes, runtime);

      traceMediaAudit({
        event: "novels.restore.audit.classified",
        path,
        exportMode: restored.exportMode,
        runtime: {
          repositoryCount: runtime.repositoryUrls.length,
          installedPluginCount: runtime.installedPluginIds.length,
          availableSourceCount: runtime.availableSourceIds.length,
        },
        summary: restored.summary,
        classifications: restored.classifications.map((item) => ({
          novelId: item.novelId,
          title: item.title,
          outcome: item.outcome,
          requiredRepositoryUrl: item.requiredRepositoryUrl,
          requiredPluginId: item.requiredPluginId,
          requiredSourceId: item.requiredSourceId,
        })),
        issues: restored.issues,
      });

      const hasBlocked = restored.summary.restoredNeedsRepositoryCount > 0 || restored.summary.restoredNeedsPluginCount > 0;
      const toastKind = hasBlocked
        ? "error"
        : restored.summary.restoredMetadataOnlyCount > 0
          ? "info"
          : "success";

      addToast({
        kind: toastKind,
        title: hasBlocked ? $_("feedback.novelsRestoreClassifiedWithRequirements") : $_("feedback.novelsRestoreClassified"),
        body: novelsAuditSummaryBody(restored.summary),
        duration: 20000,
      });
    } catch (error) {
      const message = describeAuditError(error);
      traceMediaAudit({
        event: "novels.restore.audit.failed",
        path,
        message,
        detail: String(error),
      });
      addToast({
        kind: "error",
        title: $_("feedback.novelsRestoreAuditFailed"),
        body: message,
        duration: 15000,
      });
      throw error;
    }
  }

  async function applyPendingAuditMangaRestore() {
    const path = pendingAuditMangaBackupPath?.trim();
    if (!path) return;
    pendingAuditMangaBackupPath = null;

    traceMediaAudit({
      event: "manga.restore.audit.started",
      path,
    });

    try {
      const [
        { analyzeBackupReconciliation, overlayEntryFromAnalysis },
        { readOverlayFile, upsertOverlayEntry },
        { buildRestoreReadiness },
        { buildReconciledBackupFile },
        { loadSourceInventory },
      ] = await Promise.all([
        import("./lib/reconciliation/analyze"),
        import("./lib/reconciliation/overlay"),
        import("./lib/reconciliation/readiness"),
        import("./lib/reconciliation/restore"),
        import("./lib/reconciliation/sourceInventory"),
      ]);
      const rawBytes = await readFileAsArrayBuffer(path);
      const backupName = path.split(/[\\/]/).pop()?.trim() || "manga-backup.tachibk";
      const extractedBackup = new File([rawBytes], backupName, { type: "application/octet-stream" });
      const trackersData = await gql<{ trackers: { nodes: Tracker[] } }>(GET_TRACKERS);

      let inventory = await loadSourceInventory();
      let overlay = await readOverlayFile();
      let restoreBytes = await extractedBackup.arrayBuffer();
      let parsed = await analyzeBackupReconciliation(
        restoreBytes,
        inventory.inventory,
        trackersData.trackers.nodes ?? [],
        overlay,
      );

      await upsertOverlayEntry(overlayEntryFromAnalysis(parsed.analysis));
      let readiness = buildRestoreReadiness(parsed.analysis, {}, inventory.inventory, inventory.availableExtensions);

      traceMediaAudit({
        event: "manga.restore.audit.analysis",
        path,
        exactMatches: parsed.analysis.exactMatches.length,
        autoReconciled: parsed.analysis.autoReconciled.length,
        needsReview: parsed.analysis.needsReview.length,
        unresolved: parsed.analysis.unresolved.length,
        warnings: parsed.analysis.warnings.length,
        readiness: {
          readyNowCount: readiness.readyNowCount,
          requiresInstallCount: readiness.requiresInstallCount,
          unavailableCount: readiness.unavailableCount,
          unresolvedCount: readiness.unresolvedCount,
          blocksRestore: readiness.blocksRestore,
        },
      });

      if (readiness.installableExtensions.length > 0) {
        await installAuditRestoreExtensions(readiness.installableExtensions.map((extension) => extension.pkgName));

        for (let attempt = 0; attempt < 10; attempt += 1) {
          await sleep(1500);
          inventory = await loadSourceInventory();
          overlay = await readOverlayFile();
          restoreBytes = await extractedBackup.arrayBuffer();
          parsed = await analyzeBackupReconciliation(
            restoreBytes,
            inventory.inventory,
            trackersData.trackers.nodes ?? [],
            overlay,
          );
          await upsertOverlayEntry(overlayEntryFromAnalysis(parsed.analysis));
          readiness = buildRestoreReadiness(parsed.analysis, {}, inventory.inventory, inventory.availableExtensions);
          traceMediaAudit({
            event: "manga.restore.audit.analysis.refresh",
            path,
            attempt: attempt + 1,
            exactMatches: parsed.analysis.exactMatches.length,
            autoReconciled: parsed.analysis.autoReconciled.length,
            needsReview: parsed.analysis.needsReview.length,
            unresolved: parsed.analysis.unresolved.length,
            warnings: parsed.analysis.warnings.length,
            readiness: {
              readyNowCount: readiness.readyNowCount,
              requiresInstallCount: readiness.requiresInstallCount,
              unavailableCount: readiness.unavailableCount,
              unresolvedCount: readiness.unresolvedCount,
              blocksRestore: readiness.blocksRestore,
            },
          });
          if (readiness.requiresInstallCount === 0) {
            break;
          }
        }
      }

      if (readiness.blocksRestore) {
        throw new Error(mangaRestoreBlockedMessage(readiness));
      }

      const reconciledFile = buildReconciledBackupFile(
        parsed.parsedBackup,
        parsed.analysis,
        {},
        extractedBackup.name,
      );
      const { gqlUpload } = await import("./lib/client");
      const restoreResponse = await gqlUpload<{
        restoreBackup: { id: string; status: BackupRestoreProgress | null };
      }>(
        RESTORE_BACKUP,
        { backup: null },
        { "variables.backup": reconciledFile },
      );
      const finalStatus = await pollAuditRestoreStatus(restoreResponse.restoreBackup.id);
      const finalState = (finalStatus?.state ?? "").toUpperCase();

      if (!["SUCCESS", "COMPLETED"].includes(finalState)) {
        throw new Error(`Manga restore finished with state: ${finalStatus?.state ?? "unknown"}`);
      }

      traceMediaAudit({
        event: "manga.restore.audit.applied",
        path,
        extractedFilename: extractedBackup.name,
        mangaCount: parsed.parsedBackup.backupManga.length,
        sourceCount: parsed.parsedBackup.backupSources.length,
        trackerCount: parsed.parsedBackup.trackerIds.length,
        restoreId: restoreResponse.restoreBackup.id,
        restoreState: finalStatus?.state ?? null,
        totalManga: finalStatus?.totalManga ?? null,
        mangaProgress: finalStatus?.mangaProgress ?? null,
        readiness: {
          readyNowCount: readiness.readyNowCount,
          requiresInstallCount: readiness.requiresInstallCount,
          unavailableCount: readiness.unavailableCount,
          unresolvedCount: readiness.unresolvedCount,
        },
      });

      addToast({
        kind: "success",
        title: $_("feedback.mangaRestoreLoaded"),
        body: $_("feedback.mangaRestoredCount", { count: finalStatus?.totalManga ?? parsed.parsedBackup.backupManga.length }),
      });
    } catch (error) {
      const message = describeAuditError(error);
      traceMediaAudit({
        event: "manga.restore.audit.failed",
        path,
        message,
        detail: String(error),
      });
      addToast({
        kind: "error",
        title: $_("feedback.mangaRestoreAuditFailed"),
        body: message,
      });
      throw error;
    }
  }

  async function finishStartupAfterProbe(serverReady = true) {
    clearStartupFailsafe();
    failed = false;
    serverProbeOk = true;
    shellReady = true;
    shellReadyAt = Date.now();
    releaseStartupSplash();
    if (serverReady) notifyServerReady(store.runtimeServerUrl, true);
    applyStartupLandingPage();
    await applyPendingAuditEpigraphBackupPlan().catch((error) => {
      console.warn("Unified backup planning audit failed:", error);
    });
    await applyPendingAuditBooksRestore().catch((error) => {
      console.warn("Books restore audit failed:", error);
    });
    await applyPendingAuditMangaRestore().catch((error) => {
      console.warn("Manga restore audit failed:", error);
    });
    await applyPendingAuditNovelsRestore().catch((error) => {
      console.warn("Novels restore audit failed:", error);
    });
    applyPendingRestoreLaunchIntent();
    if (pendingAuditOpen) {
      const target = pendingAuditOpen;
      const auditMangaId = pendingAuditMangaId;
      const auditChapterId = pendingAuditChapterId;
      const auditBookId = pendingAuditBookId;
      pendingAuditOpen = null;
      pendingAuditMangaId = null;
      pendingAuditChapterId = null;
      pendingAuditBookId = null;
      setTimeout(() => {
        if (target === "settings") openAuditSettings();
        if (target === "settings-security") openAuditSettings("security");
        if (target === "library") openAuditLibrary();
        if (target === "manga") void openAuditFirstManga();
        if (target === "reader") void openAuditFirstReader(auditMangaId, auditChapterId);
        if (target === "books") openAuditBooksLibrary();
        if (target === "book") void openAuditFirstBook(auditBookId);
        if (target === "book-reader") void openAuditFirstBookReader(auditBookId);
      }, 250);
    }
  }

  function clearStartupFailsafe() {
    if (startupFailsafeTimer === null) return;
    window.clearTimeout(startupFailsafeTimer);
    startupFailsafeTimer = null;
  }

  function armStartupFailsafe() {
    clearStartupFailsafe();
    startupFailsafeTimer = window.setTimeout(() => {
      startupFailsafeTimer = null;
      if (shellReady || failed || notConfigured || !startupSplashVisible || isNovelRuntimeHostWindow) return;
      failed = true;
      startupStillPreparing = !runtimeAttachOnly;
      startupFailureTitle = runtimeAttachOnly
        ? translate("startup.couldNotAttachProfile", { profile: activeProfileLabel() })
        : translate("startup.couldNotStartProfile", { profile: activeProfileLabel() });
      startupFailureDetail = runtimeAttachOnly
        ? translate("startup.attachOnlyUnavailable", {
            profile: activeProfileLabel(),
            serverUrl: store.runtimeServerUrl ?? getServerTargetInfo().url,
          })
        : translate("startup.profileStillPreparing", {
            profile: activeProfileLabel(),
            serverUrl: store.runtimeServerUrl ?? getServerTargetInfo().url,
          });
    }, STARTUP_FAILSAFE_MS);
  }

  async function probeServerReady(base: string) {
    const healthy = await invoke<boolean>("probe_server_health", { serverUrl: base }).catch(() => false);
    if (healthy) return true;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2500);
    try {
      const authHeader = getServerAuthHeader();
      const response = await serverFetch(`${base.replace(/\/$/, "")}/api/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body: JSON.stringify({ query: "query EpigraphStartupReady { __typename }" }),
        signal: controller.signal,
      });
      if (!response.ok) return false;
      const json = await response.json();
      return json?.data?.__typename === "Query";
    } catch {
      return false;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function reconcileStartupSplashWithHealthyServer() {
    if (startupHealthWatchInFlight || shellReady || failed || notConfigured || !startupSplashVisible) return;
    const bases = getProbeBases();
    if (!bases.length) return;
    startupHealthWatchInFlight = true;
    try {
      for (const base of bases) {
        const healthy = await probeServerReady(base);
        if (healthy && !shellReady && !failed && !notConfigured && startupSplashVisible) {
          await finishStartupAfterProbe();
          return;
        }
      }
    } finally {
      startupHealthWatchInFlight = false;
    }
  }

  function canBootFromLibrarySnapshot() {
    if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return false;
    return shouldBootFromLibrarySnapshot({
      standbyEnabled: store.settings.localServerStandbyEnabled,
      attachOnly: runtimeAttachOnly,
      updateDue: nextLibraryUpdateDue(),
      waitedMs: Date.now() - bootStartedAt,
      hasSnapshot: hasLibrarySnapshot({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }),
    });
  }

  function startProbe() {
    const run = ++startupProbeRun;
    cancelProbe = false;
    // A managed start that just failed keeps its error screen (Retry resets it); the probe below
    // still watches, so a server that comes up anyway leaves the error by itself.
    shellReadyAt = null;
    bootStartedAt = Date.now();
    stopSnapshotServerWatch();
    setStartupStatusCopy();
    armStartupFailsafe();

    const stillWaiting = () => !cancelProbe && run === startupProbeRun && !shellReady && !failed && !notConfigured;

    async function bootFromLibrarySnapshot() {
      if (!stillWaiting() || !canBootFromLibrarySnapshot()) return false;
      return bootAheadOfServer(() => void preloadLibrarySnapshot());
    }

    /* The first start of the server is the slowest one, and setup over a new install needs nothing
       from it yet: setup opens now, and the steps that use the server wait for it themselves. */
    async function bootNewInstall() {
      if (!firstRunOpen || !managedServerStarted || runtimeAttachOnly) return false;
      const untouched = await isUntouchedInstall(store.runtimeResolvedLocalProfileId, store.runtimeServerUrl);
      return untouched && stillWaiting() ? bootAheadOfServer() : false;
    }

    async function bootAheadOfServer(onOpen: () => void = () => {}) {
      cancelProbe = true;
      await finishStartupAfterProbe(false);
      onOpen();
      // Suwayomi is still starting or asleep; pages that need it load as soon as it answers.
      stopSnapshotServerWatch = announceServerWhenReady(store.runtimeServerUrl, async () => {
        for (const base of getProbeBases()) {
          if (await probeServerReady(base)) return true;
        }
        return false;
      });
      return true;
    }

    async function probe() {
      if (cancelProbe || run !== startupProbeRun) return;
      if (await bootFromLibrarySnapshot() || await bootNewInstall()) return;
      for (const base of getProbeBases()) {
        const healthy = await probeServerReady(base);
        if (healthy && !cancelProbe && run === startupProbeRun) {
          failed = false;
          await finishStartupAfterProbe();
          return;
        }
      }

      if (!cancelProbe && run === startupProbeRun) setTimeout(probe, serverProbeDelay(bootStartedAt));
    }

    setTimeout(probe, 1250);
    // One probe round can take seconds while Suwayomi hangs, so the fallback keeps its own clock.
    setTimeout(() => void bootFromLibrarySnapshot(), SNAPSHOT_BOOT_FALLBACK_MS + 50);
  }

  onMount(() => {
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateReducedMotion = () => {
      systemReducedMotion = reducedMotionQuery.matches;
    };
    updateReducedMotion();
    reducedMotionQuery.addEventListener("change", updateReducedMotion);
    try {
      win = getCurrentWindow();
    } catch (error) {
      console.warn("Unable to access current window during startup:", error);
      win = null;
    }

    try {
      isNovelRuntimeHostWindow = getCurrentWebviewWindow().label === NOVEL_RUNTIME_HOST_LABEL;
    } catch (error) {
      console.warn("Unable to inspect current webview during startup:", error);
      isNovelRuntimeHostWindow = false;
    }
    runtimeWindowClassified = true;

    if (isNovelRuntimeHostWindow) {
      startupSplashVisible = false;
      shellReady = false;
      return () => {
        reducedMotionQuery.removeEventListener("change", updateReducedMotion);
      };
    }

    void import("./lib/migration/coordinator")
      .then(({ recoverInterruptedMigrationOperations }) => recoverInterruptedMigrationOperations())
      .catch((error) => {
        console.error("Migration recovery inspection failed:", error);
      });

    const refreshWindowOutOfSight = () => {
      const check = ++windowOutOfSightCheck;
      if (document.hidden || !win) {
        windowOutOfSight = document.hidden;
        return;
      }
      void Promise.all([win.isMinimized(), win.isVisible()])
        .then(([minimized, visible]) => {
          if (check === windowOutOfSightCheck) windowOutOfSight = minimized || !visible;
        })
        .catch(() => {
          if (check === windowOutOfSightCheck) windowOutOfSight = false;
        });
    };

    const updatePageBackgroundState = () => {
      refreshWindowOutOfSight();
      const webviewFocused = document.hasFocus();
      pageHidden = document.hidden || !(appWindowFocused || webviewFocused);
      uiMotionActive = !pageHidden;
      if (pageHidden) {
        trimRuntimeMemory({ minIntervalMs: 5_000 });
      }
      scheduleUiMotionPause();
      updateRuntimeDiagnosticsBridge();
    };

    const handleVisibilityChange = () => {
      updatePageBackgroundState();
    };
    const handleWindowFocusStateChange = () => {
      updatePageBackgroundState();
    };

    if (win) {
      void win.isFocused()
        .then((focused) => {
          appWindowFocused = focused;
          updatePageBackgroundState();
        })
        .catch((error) => {
          console.warn("Unable to inspect window focus during startup:", error);
        });
    }
    updatePageBackgroundState();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocusStateChange, { passive: true });
    window.addEventListener("blur", handleWindowFocusStateChange, { passive: true });
    window.addEventListener("storage", refreshAppReadingStateFromPersistence, { passive: true });
    // The server restarts on a new port or after a slow boot, so the built-in solver endpoint of
    // this launch is applied again whenever it becomes ready.
    const reapplyBuiltinCloudflareSolver = () => {
      void enableBuiltinCloudflareSolver().catch(() => {});
    };
    window.addEventListener(SERVER_READY_EVENT, reapplyBuiltinCloudflareSolver);
    libraryUpdateInterval = setInterval(() => {
      void runAutomaticLibraryUpdate("interval");
      void maybeStandbyAfterIdle("periodic-idle-check");
      trimRuntimeMemory({ minIntervalMs: 60_000 });
    }, 60_000);

    let cancelled = false;
    let unlistenResize = () => {};
    let unlistenScale = () => {};
    let unlistenFocus = () => {};
    let probeStarted = false;
    const ensureProbeStarted = () => {
      if (probeStarted || cancelled) return;
      probeStarted = true;
      startProbe();
    };
    document.addEventListener("contextmenu", e => e.preventDefault());
    void (async () => {
      const [launchTarget, builtInPorts] = await Promise.all([
        invoke<LaunchTargetInfo>("get_launch_target").catch(() => null),
        invoke<{ main: number; test: number }>("get_builtin_server_ports").catch(() => null),
      ]);
      if (cancelled) return;
      configureBuiltInLocalServerPorts(builtInPorts ?? fallbackBuiltInServerPorts(import.meta.env.MODE));
      applyLaunchTarget(launchTarget);
      const initialTarget = getServerTargetInfo();
      document.title = mainWindowTitle(initialTarget.title);
      if (win) {
        await win.setTitle(mainWindowTitle(initialTarget.title)).catch(() => {});
      }
      if (cancelled) return;
      installAuditBridge();
      window.addEventListener("keydown", handleAuditShortcut, true);

      platformScale = await invoke<number>("get_platform_ui_scale").catch(() => 1.0);
      if (cancelled) return;
      applyZoom();

      store.isFullscreen = win ? await win.isFullscreen().catch(() => false) : false;
      if (cancelled) return;

      const resizeUnlisten = win
        ? await win.onResized(async () => {
            refreshWindowOutOfSight();
            store.isFullscreen = win ? await win.isFullscreen().catch(() => store.isFullscreen) : store.isFullscreen;
            scheduleViewportMetrics();
          }).catch((error) => {
            console.warn("Window resize listener failed during startup:", error);
            return () => {};
          })
        : () => {};
      if (cancelled) {
        resizeUnlisten();
        return;
      }
      unlistenResize = resizeUnlisten;

      const scaleUnlisten = win
        ? await win.onScaleChanged(async (event) => {
            platformScale = event.payload.scaleFactor;
            applyZoom();
          }).catch((error) => {
            console.warn("Window scale listener failed during startup:", error);
            return () => {};
          })
        : () => {};
      if (cancelled) {
        scaleUnlisten();
        return;
      }
      unlistenScale = scaleUnlisten;

      const focusUnlisten = win
        ? await win.onFocusChanged((event) => {
            appWindowFocused = event.payload;
            updatePageBackgroundState();
            if (event.payload) {
              resetIdle();
              void runAutomaticLibraryUpdate("focus");
            }
          }).catch((error) => {
            console.warn("Window focus listener failed during startup:", error);
            return () => {};
          })
        : () => {};
      if (cancelled) {
        focusUnlisten();
        return;
      }
      unlistenFocus = focusUnlisten;

        const effectiveServerUrl = normalizeServerUrlFromSession(store.runtimeServerUrl ?? store.settings.serverUrl)
          ?? store.runtimeResolvedLocalProfileMeta?.serverUrl
          ?? "http://127.0.0.1:4667";
        let shouldAutoStartServer = false;
        try {
          const parsed = new URL(effectiveServerUrl);
          const host = parsed.hostname.toLowerCase();
          const isLoopback = host === "127.0.0.1" || host === "localhost";
          const hasSnapshot = hasLibrarySnapshot({
            profileId: store.runtimeResolvedLocalProfileId,
            serverUrl: effectiveServerUrl,
          });
          shouldAutoStartServer = shouldAutoStartManagedServer({
            attachOnly: runtimeAttachOnly,
            isLoopback,
            autoStartServer: store.settings.autoStartServer,
            standbyEnabled: store.settings.localServerStandbyEnabled,
            hasSnapshot,
            updateDue: nextLibraryUpdateDue(),
          });
        } catch {
          shouldAutoStartServer = false;
        }

      if (store.settings.flareSolverrLocalAutoStart) {
        invoke("start_flaresolverr_local").catch(() => {});
      }

      if (shouldAutoStartServer) {
        try {
          await prepareManagedServerStartup({
            binary: store.settings.serverBinary,
            serverUrl: effectiveServerUrl,
            profileId: store.runtimeResolvedLocalProfileId,
            profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
            updateIntensity: store.settings.libraryUpdateIntensity,
          });
          managedServerStarted = true;
        } catch (err: any) {
          if (err?.kind === "NotConfigured") {
            notConfigured = true;
            startupFailureTitle = translate("startup.profileNotConfigured", { profile: activeProfileLabel() });
            startupFailureDetail = translate("startup.profileNotConfiguredBody");
          } else if (err?.kind === "AttachOnlyTarget") {
            console.info("Attach-only target skipped local server spawn.");
          } else {
            failed = true;
            startupFailureTitle = translate("startup.couldNotStartProfile", { profile: activeProfileLabel() });
            startupStillPreparing = false;
            startupFailureDetail = operationFailure(err, "outcomes.runtimeUnavailable");
            console.warn("Could not start server:", err);
          }
        }
      }
      void (async () => {
        // The server may still be booting; the built-in solver is re-applied every launch, and
        // again on every server-ready event for a boot slower than these attempts.
        for (let attempt = 0; attempt < 6; attempt += 1) {
          try {
            await enableBuiltinCloudflareSolver();
            return;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 5000));
          }
        }
      })();
      void runAutomaticLibraryUpdate("startup");

      ensureProbeStarted();

      type P = { chapterId: number; mangaId: number; progress: number }[];
        const downloadUnlisten = await listen<P>("download-progress", e => {
          lastDownloadEventAt = Date.now();
          commitActiveDownloads(mergePausedDownloads(e.payload));
        }).catch((error) => {
        console.warn("Download progress listener failed during startup:", error);
        return () => {};
      });
      if (cancelled) {
        downloadUnlisten();
        return;
      }
      unlistenDownload = downloadUnlisten;
    })().catch((error) => {
      console.error("App startup bootstrap failed before profile probe settled:", error);
      if (!cancelled) {
        ensureProbeStarted();
      }
    });

    return () => {
      cancelled = true;
      cancelProbe = true;
      stopSnapshotServerWatch();
      clearStartupFailsafe();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocusStateChange);
      window.removeEventListener("blur", handleWindowFocusStateChange);
      reducedMotionQuery.removeEventListener("change", updateReducedMotion);
      window.removeEventListener("storage", refreshAppReadingStateFromPersistence);
      window.removeEventListener(SERVER_READY_EVENT, reapplyBuiltinCloudflareSolver);
      unlistenResize();
      unlistenScale();
      unlistenFocus();
      destroyRpc();
      if (idleTimer) clearTimeout(idleTimer);
      if (pollInterval) clearInterval(pollInterval);
      if (libraryUpdateInterval) clearInterval(libraryUpdateInterval);
      unlistenDownload?.();
      unlistenSyncdReplicationState?.();
      unlistenSyncdReplicationError?.();
      window.removeEventListener("keydown", handleAuditShortcut, true);
      uninstallAuditBridge();
      delete (globalThis as typeof globalThis & { __EPIGRAPH_DIAGNOSTICS__?: unknown }).__EPIGRAPH_DIAGNOSTICS__;
    };
  });

  $effect(() => {
    updateRuntimeDiagnosticsBridge();
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    let active = true;
    let unlistenImport: (() => void) | null = null;
    const openLink = (link: string | null | undefined) => {
      if (!active || !link?.trim()) return;
      pendingShareImportLink = link.trim();
      void import("./components/library/LibraryImportModal.svelte").then((mod) => {
        if (active) LibraryImportComponent = mod.default;
      });
    };
    void invoke<string | null>("plugin:library-share|take_pending_import_link")
      .then((link) => openLink(link))
      .catch(() => {});
    void listen<string>("epigraph:share-import-link", (event) => {
      openLink(event.payload);
    }).then((unlisten) => {
      if (!active) unlisten();
      else unlistenImport = unlisten;
    }).catch(() => {});
    return () => {
      active = false;
      unlistenImport?.();
    };
  });

  // As text, so a profile read again with the same values does not configure again: each time drops what the
  // source runtime already learned.
  const localServerRuntime = $derived(JSON.stringify({
    serverUrl: store.runtimeServerUrl,
    updateIntensity: store.settings.libraryUpdateIntensity,
    profileId: store.runtimeResolvedLocalProfileId,
    profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
  }));
  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    void configureLocalServerRuntime(JSON.parse(localServerRuntime)).catch((error) => {
      console.warn("Could not apply local Suwayomi runtime profile:", error);
    });
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow || !store.runtimeServerUrl) return;
    const profileId = store.runtimeResolvedLocalProfileId;
    void import("./lib/reader/mangaProgressRuntime").then(({ resumePendingMangaProgress }) => resumePendingMangaProgress(profileId));
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    if (!store.runtimeServerUrl) return;
    const needsServer =
      store.navPage === "search"
      || store.navPage === "downloads"
      || Boolean(store.activeManga)
      || Boolean(store.activeChapter)
      || Boolean(store.activeSource);
    if (!needsServer) return;
    const reason = store.activeChapter
      ? "reader"
      : store.activeManga
        ? "series-detail"
        : store.navPage === "downloads"
          ? "downloads"
          : "browse";
    void ensureServerAwakeFor(reason, {
      serverUrl: store.runtimeServerUrl,
      binary: store.settings.serverBinary,
      updateIntensity: store.settings.libraryUpdateIntensity,
      profileId: store.runtimeResolvedLocalProfileId,
      profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
    }).catch((error) => {
      console.warn("Could not wake Suwayomi for active surface:", error);
    });
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    if (!idle) return;
    void maybeStandbyAfterIdle("ui-idle");
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) {
      return;
    }

    const shouldListenToSyncdReplication =
      store.navPage === "settings" ||
      store.navPage === "home" ||
      store.librarySection === "books" ||
      !!store.activeBookReaderId ||
      !!store.activeNovelReader ||
      !!store.activeNovelDetail;

    if (shouldListenToSyncdReplication) {
      if (!syncdListenersAttached && !syncdListenersPromise) {
        syncdListenersPromise = (async () => {
          const {
            listenSyncdReplicationError,
            listenSyncdReplicationState,
            syncdGetReplicationState,
          } = await import("./lib/syncdDesktop");
          const replicationStateUnlisten = await listenSyncdReplicationState((payload) => {
            void handleReplicationState(payload);
          }).catch((error) => {
            console.warn("syncd replication state listener failed during startup:", error);
            return () => {};
          });
          if (replicationStateUnlisten) {
            unlistenSyncdReplicationState = replicationStateUnlisten;
          }

          const replicationErrorUnlisten = await listenSyncdReplicationError((payload) => {
            console.warn("syncd replication runtime warning:", payload);
          }).catch((error) => {
            console.warn("syncd replication error listener failed during startup:", error);
            return () => {};
          });
          if (replicationErrorUnlisten) {
            unlistenSyncdReplicationError = replicationErrorUnlisten;
          }

          syncdListenersAttached = true;

          // Changes applied while nothing was listening (e.g. a phone sync while Home was open)
          // only reach the store through this catch-up.
          const profileId = store.runtimeResolvedLocalProfileId;
          if (profileId) {
            await syncdGetReplicationState(profileId)
              .then((snapshot) => handleReplicationState(snapshot))
              .catch((error) => {
                console.warn("syncd replication catch-up failed:", error);
              });
          }
        })().finally(() => {
          syncdListenersPromise = null;
        });
      }
    } else {
      unlistenSyncdReplicationState?.();
      unlistenSyncdReplicationError?.();
      unlistenSyncdReplicationState = undefined;
      unlistenSyncdReplicationError = undefined;
      syncdListenersAttached = false;
    }
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { listenSyncdReplicationState, syncdGetReplicationState } = await import("./lib/syncdDesktop");
      const stop = await listenSyncdReplicationState(reconcileNovelDependenciesAfterApply);
      if (disposed) {
        stop();
        return;
      }
      unlisten = stop;
      // Changes applied before this listener started.
      const profileId = store.runtimeResolvedLocalProfileId;
      if (profileId) reconcileNovelDependenciesAfterApply(await syncdGetReplicationState(profileId));
    })().catch((error) => console.warn("syncd novel dependency listener failed:", error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  });

  async function announceLibraryRead(localProfileId: string, detail: { libraryReloaded: boolean; landedWorks?: number[] }) {
    const { COMIC_LIBRARY_RECONCILED_EVENT } = await import("./lib/comicSync/desktopComicBridge");
    window.dispatchEvent(new CustomEvent(COMIC_LIBRARY_RECONCILED_EVENT, { detail: { localProfileId, ...detail } }));
  }

  async function reloadLibraryAfterSyncLanded() {
    const profileId = normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId);
    if (!profileId || !store.runtimeServerUrl) return;
    cache.clearGroup(CACHE_GROUPS.LIBRARY);
    cache.clear(CACHE_KEYS.CATEGORIES);
    await preloadLibrarySnapshot(true);
    const libraryReloaded = store.libraryBootstrapStatus === "ready";
    if (!libraryReloaded) throw new Error(translate("library.syncReadAfterChangesFailed"));
    await announceLibraryRead(profileId, { libraryReloaded: true });
  }

  async function readLandedLibraryWorks(ids: number[]) {
    const profileId = normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId);
    if (!profileId || !store.runtimeServerUrl) return;
    if (libraryBootstrapInFlight) await libraryBootstrapInFlight;
    const libraryRead = store.libraryBootstrapStatus === "ready";
    // A few works are no library: with nothing to add them to, the full read is what is missing.
    if (!libraryRead && store.libraryMangaSnapshot.length === 0) throw new Error(translate("library.syncReadNotReady"));
    const data = await gql<{ mangas: { nodes: Manga[] } }>(GET_LIBRARY_WORKS, { ids }, undefined, LIBRARY_GQL_TIMEOUT_MS);
    learnLibraryWorks(data.mangas.nodes);
    const works = patchLibraryWorks(store.libraryMangaSnapshot, ids, data.mangas.nodes);
    setLibraryMangaSnapshot(works);
    // A list saved from the last session must not answer the full read still to come.
    if (libraryRead) cache.set(CACHE_KEYS.LIBRARY, works, CACHE_GROUPS.LIBRARY);
    const { loadLibrarySnapshot, saveLibrarySnapshot } = await import("./lib/library/snapshot");
    const scope = { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
    const saved = loadLibrarySnapshot(scope);
    if (saved) saveLibrarySnapshot(scope, { ...saved, mangas: works, updatedAt: undefined });
    await announceLibraryRead(profileId, { libraryReloaded: true, landedWorks: ids });
    // Counted in the pause before the next read: showing them is most of what they cost.
    await tick();
  }

  // A large library is read as what changed since last time; the few works that changed without a trace
  // are read again once the background comparison finds them.
  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    return onLibraryWorksOutdated((ids) => {
      void readLandedLibraryWorks(ids).catch((error) => console.warn("Could not refresh outdated works:", error));
    });
  });

  // Phones and other computers reach Suwayomi through Core's projection, outside this window, so
  // the works they changed are read again once their changes land there.
  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import("./lib/comicSync/syncLandingWatch")
      .then(({ startSyncLandingWatch, isWindowOutOfSight }) => startSyncLandingWatch({
        // Pause while minimized/hidden, or while the user is actively reading in a detached reader
        // window with the main window unfocused, so background library reloads do not contend with reading.
        isPaused: async () => (store.openDetachedReaderCount > 0 && pageHidden) || await isWindowOutOfSight(win),
        profileId: () => normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId),
        readWorks: readLandedLibraryWorks,
        readLibrary: reloadLibraryAfterSyncLanded,
        catalogChanged: () => {
          const profileId = normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId);
          if (profileId) void announceLibraryRead(profileId, { libraryReloaded: true });
        },
        arriving: createLibraryArrivalTracker(),
        onArriving: setLibraryWorksArriving,
        // Wake on demand from syncd replication/comic events or when returning focus to the main
        // window; while completely idle, drop from 5s polling to the 60s safety fallback.
        subscribeWake: async (wake) => {
          const { listenSyncdComicLibraryChanged, listenSyncdReplicationState } = await import("./lib/syncdDesktop");
          const [unlistenComic, unlistenRepl] = await Promise.all([
            listenSyncdComicLibraryChanged((payload) => {
              if (payload.replicated) wake();
            }),
            listenSyncdReplicationState(() => wake()),
          ]);
          const onFocus = () => wake();
          const onVisibility = () => {
            if (!document.hidden) wake();
          };
          window.addEventListener("focus", onFocus);
          document.addEventListener("visibilitychange", onVisibility);
          return () => {
            unlistenComic();
            unlistenRepl();
            window.removeEventListener("focus", onFocus);
            document.removeEventListener("visibilitychange", onVisibility);
          };
        },
      }))
      .then((started) => {
        if (disposed) started();
        else stop = started;
      })
      .catch((error) => console.warn("Synced change watch could not start:", error));
    return () => {
      disposed = true;
      stop?.();
    };
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import("./lib/comicSync/desktopComicBridge")
      .then(({ startJoinedComicSync }) => startJoinedComicSync({
        readWorks: readLandedLibraryWorks,
        readLibrary: reloadLibraryAfterSyncLanded,
      }))
      .then((started) => {
        if (disposed) started();
        else stop = started;
      })
      .catch((error) => console.warn("Comic sync with the other computer could not start:", error));
    return () => {
      disposed = true;
      stop?.();
    };
  });

  $effect(() => {
    const target = getServerTargetInfo();
    const title = mainWindowTitle(target.title);
    document.title = title;
    if (win) {
      void win.setTitle(title).catch(() => {});
    }
  });

  $effect(() => {
    if (!shellReady) return;
    const timer = setTimeout(() => {
      if (lastSilentUpdateCheckAt === 0) void checkForUpdateSilently();
    }, 5_000);
    const pollInterval = setInterval(() => {
      if (!document.hidden) void checkForUpdateSilently();
    }, UPDATE_POLL_INTERVAL_MS);
    const onFocusOrVisible = () => {
      if (canRunFocusUpdateCheck(lastSilentUpdateCheckAt, Date.now(), silentUpdateCheckInFlight, document.hidden, UPDATE_FOCUS_COOLDOWN_MS)) {
        void checkForUpdateSilently();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      clearTimeout(timer);
      clearInterval(pollInterval);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  });

  $effect(() => {
    lazyRetryEpoch;
    if ((shellReady || store.searchEngaged) && !SearchPaletteComponent) {
      void ensureLazyComponent("searchPalette").then((component) => {
        if (component) SearchPaletteComponent = component;
      });
    }
  });

  // The first chapter opened in a session should not wait for the reader's code. The book reader
  // stays on demand: it brings the EPUB and PDF engines with it.
  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    const timer = setTimeout(() => {
      void ensureLazyComponent("mangaReader").then(() => ensureLazyComponent("novelReader"));
    }, 3_500);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    const timer = setTimeout(() => {
      void import("./lib/suwayomiUpdateUx.svelte")
        .then(({ refreshSuwayomiUpdateUx }) => refreshSuwayomiUpdateUx({ notify: true }))
        .catch(() => {});
    }, 7_000);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!shellReady || isNovelRuntimeHostWindow) return;
    if (store.navPage !== "home" && store.navPage !== "library") return;
    if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return;
    void preloadLibrarySnapshot();
  });

  $effect(() => {
    if (!shellReady) return;
    if (store.navPage !== "home") return;
  });

  // When the splash starts dissolving, the app arrives beneath it instead of simply being uncovered.
  onMount(() => {
    const handleSplashExit = () => {
      firstRunLaunch.covered = false;
      playShellEntrance(document.getElementById("app-shell"));
    };
    window.addEventListener(SPLASH_EXIT_EVENT, handleSplashExit);
    return () => window.removeEventListener(SPLASH_EXIT_EVENT, handleSplashExit);
  });

  $effect(() => {
    setAnimationPreference(effectivePerformanceSettings.uiAnimations);
    document.documentElement.dataset.epigraphReducedMotion = animationsEnabled ? "false" : "true";
  });

  $effect(() => {
    document.documentElement.dataset.epigraphMotion = uiMotionActive ? "active" : "idle";
    document.body.dataset.epigraphMotion = uiMotionActive ? "active" : "idle";
    document.documentElement.dataset.epigraphIdle = idle ? "true" : "false";
    document.body.dataset.epigraphIdle = idle ? "true" : "false";
    document.documentElement.dataset.epigraphBackground = pageHidden ? "true" : "false";
    document.documentElement.dataset.epigraphOutOfSight = windowOutOfSight ? "true" : "false";
  });

  $effect(() => {
    const webviewFocused = typeof document === "undefined" ? true : document.hasFocus();
    setLibraryMotionEnvironment({
      libraryVisible: store.navPage === "library",
      windowFocused: !pageHidden || webviewFocused,
      shellIdle: idle,
      motionEnabled: animationsEnabled,
    });
  });

  $effect(() => {
    if (isNovelRuntimeHostWindow || !shellReady) return;

    const profileId =
          normalizeLocalProfileIdFromSession(store.runtimeResolvedLocalProfileId)
          ?? normalizeLocalProfileIdFromSession(store.settings.defaultLocalProfileId);

    if (!profileId) return;
    if (lastSyncdRevalidatedProfileId === profileId) return;
    if (syncdRevalidationInFlightProfileId === profileId) return;

    syncdRevalidationInFlightProfileId = profileId;
    let failed = false;
    void invoke("syncd_revalidate_persisted_sync_sessions", { profileId })
      .then(() => {
        if (syncdRevalidationInFlightProfileId === profileId) {
          lastSyncdRevalidatedProfileId = profileId;
        }
      })
      .catch((error) => {
        failed = true;
        console.warn("syncd desktop session revalidation failed:", error);
      })
      .finally(() => {
        const release = () => {
          if (syncdRevalidationInFlightProfileId === profileId) {
            syncdRevalidationInFlightProfileId = null;
          }
        };
        if (failed) window.setTimeout(release, SYNCD_REVALIDATION_RETRY_MS);
        else release();
      });
  });

  $effect(() => {
    if (store.settings.discordRpc) {
      if (!discordRpcStarted) {
        discordRpcStarted = true;
        void initRpc(store.settings).then(() => {
          const hasActiveReader = Boolean(store.activeChapter || store.activeBookReaderId || store.activeNovelReader);
          if (!hasActiveReader) void setNavigationPresence(store.navPage, store.settings, "app-open");
        });
      }
    } else {
      discordRpcStarted = false;
      void destroyRpc();
    }
  });

  $effect(() => {
    const signature = [
      store.settings.discordRpcPrivateMode,
      store.settings.discordRpcShowTitle,
      store.settings.discordRpcShowCover,
      store.settings.discordRpcImproveCovers,
      store.settings.discordRpcShowProgress,
    ].join(":");
    if (!store.settings.discordRpc || !discordRpcStarted) {
      lastDiscordPrivacySignature = signature;
      return;
    }
    const hasActiveReader = Boolean(store.activeChapter || store.activeBookReaderId || store.activeNovelReader);
    if (lastDiscordPrivacySignature && lastDiscordPrivacySignature !== signature && !hasActiveReader) {
      void setNavigationPresence(store.navPage, store.settings, "privacy-change");
    }
    lastDiscordPrivacySignature = signature;
  });

  $effect(() => {
    const navPage = store.navPage;
    const hasActiveReader = Boolean(store.activeChapter || store.activeBookReaderId || store.activeNovelReader);
    const contextKey = hasActiveReader ? "reader" : `nav:${navPage}`;
    const reason = lastDiscordContextKey && lastDiscordContextKey !== contextKey ? "context-change" : "navigation";
    lastDiscordContextKey = contextKey;
    if (!hasActiveReader && store.settings.discordRpc) {
      void setNavigationPresence(navPage, store.settings, reason);
    }
  });

  $effect(() => {
    const activeDownloadCount = store.activeDownloads.filter((item) => item.state === "QUEUED" || item.state === "DOWNLOADING" || !item.state).length;
    const active = activeDownloadCount > 0;
    const hasActiveReader = Boolean(store.activeChapter || store.activeBookReaderId || store.activeNovelReader);
    if (store.settings.discordRpc && !hasActiveReader && active !== discordDownloadsActive) {
      void setDownloadPresence(activeDownloadCount, store.settings, active ? "download-start" : "download-stop");
    }
    discordDownloadsActive = active;
  });

  function handleZoomKey(e: KeyboardEvent) {
    if (hasActiveReaderCommandScope()) return;
    if (!e.ctrlKey) return;
    if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      updateSettings({ uiZoom: Math.min(2.0, Math.round(((store.settings.uiZoom ?? 1.0) + 0.1) * 10) / 10) });
    } else if (e.key === "-") {
      e.preventDefault();
      updateSettings({ uiZoom: Math.max(0.5, Math.round(((store.settings.uiZoom ?? 1.0) - 0.1) * 10) / 10) });
    } else if (e.key === "0") {
      e.preventDefault();
      updateSettings({ uiZoom: 1.0 });
    }
  }

  // Ctrl+K (Cmd+K on macOS) opens the command/search palette, or focuses an active inline search field.
  function handleSearchShortcut(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
    if (hasActiveReaderCommandScope() || document.querySelector('[aria-modal="true"]')) return;
    const input = [...document.querySelectorAll<HTMLInputElement>(".n-search__input")]
      .find((field) => field.getClientRects().length > 0 && !field.closest("[inert]"));
    e.preventDefault();
    // Without an inline field the search palette, which listens in the capture phase, has already
    // opened itself empty; the store cannot open it without a query.
    if (input) {
      input.focus();
      input.select();
    }
  }

  async function exitFullscreen() {
    if (!win) return;
    await win.setFullscreen(false).catch((error) => {
      console.warn("Could not exit fullscreen:", error);
    });
    store.isFullscreen = await win.isFullscreen().catch(() => false);
  }

  async function toggleAppFullscreen() {
    if (!win) return;
    const next = !(await win.isFullscreen().catch(() => store.isFullscreen));
    await win.setFullscreen(next).catch((error) => {
      console.warn("Could not toggle fullscreen:", error);
    });
    store.isFullscreen = await win.isFullscreen().catch(() => next);
  }

  function handleGlobalFullscreenKey(e: KeyboardEvent) {
    if (isKeybindRecording()) return;
    if (isEditableKeyboardTarget(e.target)) return;
    if (e.key === "Escape" && store.isFullscreen) {
      e.preventDefault();
      e.stopPropagation();
      void exitFullscreen();
      return;
    }
    if (hasActiveReaderCommandScope()) return;
    const bind = store.settings.keybinds?.toggleFullscreen ?? "f";
    if (eventToKeybind(e).toLowerCase() === bind.toLowerCase()) {
      e.preventDefault();
      void toggleAppFullscreen();
    }
  }

  $effect(() => {
    window.addEventListener("keydown", handleZoomKey);
    return () => window.removeEventListener("keydown", handleZoomKey);
  });

  $effect(() => {
    if (/mac/i.test(navigator.platform)) {
      document.documentElement.style.setProperty("--shell-search-shortcut-label", '"⌘ K"');
    }
    window.addEventListener("keydown", handleSearchShortcut);
    return () => window.removeEventListener("keydown", handleSearchShortcut);
  });

  $effect(() => {
    window.addEventListener("keydown", handleGlobalFullscreenKey, true);
    return () => window.removeEventListener("keydown", handleGlobalFullscreenKey, true);
  });

  async function handleRetry() {
    clearStartupFailsafe();
    startupProbeRun += 1;
    cancelProbe = true;
    failed        = false;
    notConfigured = false;
    serverProbeOk = false;
    shellReady    = false;
    startupLandingApplied = false;
    startupSplashVisible = true;
    setStartupStatusCopy();
    if (!runtimeAttachOnly) {
      try {
        await prepareManagedServerStartup({
          binary: store.settings.serverBinary,
          serverUrl: store.runtimeServerUrl ?? store.settings.serverUrl,
          profileId: store.runtimeResolvedLocalProfileId,
          profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
          updateIntensity: store.settings.libraryUpdateIntensity,
        });
      } catch (error) {
        failed = true;
        startupFailureTitle = translate("startup.couldNotStartProfile", { profile: activeProfileLabel() });
        startupStillPreparing = false;
        startupFailureDetail = operationFailure(error, "outcomes.runtimeUnavailable");
        return;
      }
    }
    startProbe();
  }

  // A ready server lets the splash finish on its own: it dwells, asks for the PIN when the app is
  // locked, then dissolves while the app arrives (onReady hides it). Removing it here would skip
  // both the handoff and the lock. The fallback only covers an unlocked splash that never reports.
  let startupSplashFallback: ReturnType<typeof setTimeout> | null = null;
  function releaseStartupSplash() {
    if (lockEnabled || startupSplashFallback) return;
    const release = () => {
      startupSplashFallback = null;
      if (shellReady && !failed && !notConfigured) startupSplashVisible = false;
    };
    startupSplashFallback = setTimeout(() => {
      // The check for existing data gives up by itself after 15 s; leaving before it shows an empty window.
      if (firstRunOpen && firstRunLaunch.checking) startupSplashFallback = setTimeout(release, 9000);
      else release();
    }, firstRunOpen ? 9000 : 2500);
  }

  function handleBypass() {
    clearStartupFailsafe();
    startupProbeRun += 1;
    cancelProbe   = true;
    serverProbeOk = true;
    shellReady    = true;
    startupSplashVisible = false;
  }

  $effect(() => {
    if (isNovelRuntimeHostWindow || shellReady || failed || notConfigured || !startupSplashVisible) return;
    void reconcileStartupSplashWithHealthyServer();
    const interval = window.setInterval(() => {
      void reconcileStartupSplashWithHealthyServer();
    }, 1500);
    return () => window.clearInterval(interval);
  });

  $effect(() => {
    if (isNovelRuntimeHostWindow || bootReadyNotified || !shellReady) {
      return;
    }

    bootReadyNotified = true;
    if (!failed && !notConfigured) {
      releaseStartupSplash();
    }
    queueMicrotask(() => {
      window.dispatchEvent(new CustomEvent("epigraph:boot-ready"));
    });
  });
</script>

{#snippet renderThemeEditor(embedded: boolean)}
  {#if ThemeEditorComponent}
    {@const ThemeEditorView = ThemeEditorComponent}
    <ThemeEditorView
      bind:editingId={themeEditorEditId}
      initialImport={themeEditorImportFile}
      {embedded}
      onClose={closeThemeEditor}
    />
  {:else}
    <div class="page-loading" aria-busy="true" aria-live="polite">{$_("ui_loading")}</div>
  {/if}
{/snippet}

{#snippet themePreviewNotice()}
  {#if themePreviewId}
    <div class="epigraph-theme-preview-notice" data-no-window-drag>
      <Eye size={15} aria-hidden="true" />
      <span role="status">{$_("appThemePreview.previewing")} <b>{previewThemeLabel(themePreviewId)}</b></span>
      <span class="epigraph-theme-preview-notice__steps">
        <button type="button" aria-label={$_("appThemePreview.previousTheme")} onclick={() => stepThemePreview(-1)}><CaretLeft size={14} /></button>
        <button type="button" aria-label={$_("appThemePreview.nextTheme")} onclick={() => stepThemePreview(1)}><CaretRight size={14} /></button>
      </span>
      <button type="button" class="is-accent" onclick={() => closeThemePreview(true)}>{$_("appThemePreview.useTheme")} <kbd>Enter</kbd></button>
      <button type="button" onclick={() => closeThemePreview()}>{$_("ui_back")} <kbd>Esc</kbd></button>
    </div>
  {/if}
{/snippet}

  {#if isNovelRuntimeHostWindow}
    {#if NovelRuntimeHostComponent}
      {@const NovelRuntimeHostView = NovelRuntimeHostComponent}
      <NovelRuntimeHostView />
    {:else}
      <SplashScreen mode="idle" showCards={store.settings.splashCards ?? true} />
    {/if}
  {:else}
    <div id="app-shell" class="root epigraph-app-shell" class:epigraph-motion-idle={!uiMotionActive} use:pointerEffects>
      {#if showIdleSplash}
        <SplashScreen mode="idle" showCards={store.settings.splashCards ?? true}
          onDismiss={() => { idle = false; resetIdle(); }} />
      {/if}
      <div class="content" bind:this={appContent}>
        {#if activeReaderChapter}
          {#if MangaReaderComponent}
            {@const MangaReaderView = MangaReaderComponent}
            {#key readerRenderKey}
              <MangaReaderView />
            {/key}
          {:else}
            <div class="page-loading" aria-busy="true" aria-live="polite">{$_("ui_loadingChapters")}</div>
          {/if}
        {:else if store.activeBookReaderId}
          {#if BookReaderComponent}
            {@const BookReaderView = BookReaderComponent}
            <BookReaderView />
          {:else}
            <div class="page-loading" aria-busy="true" aria-live="polite">{$_("ui_loadingBook")}</div>
          {/if}
        {:else if store.activeNovelReader}
          {#if NovelReaderComponent}
            {@const NovelReaderView = NovelReaderComponent}
            <NovelReaderView bind:this={novelReaderInstance} />
          {:else}
            <div class="page-loading" aria-busy="true" aria-live="polite">{$_("ui_loadingNovel")}</div>
          {/if}
        {/if}
        {#if shellMounted}
          <!-- The shell stays mounted while a reader covers it: closing the reader shows it as it was. -->
          <div class="shell-host" class:is-covered={!!readerSurface}>
            {#if LayoutComponent}
              {@const LayoutView = LayoutComponent}
              <LayoutView
                {returningFromReader}
                onOpenThemeEditor={openThemeEditor}
                themeEditor={themeEditorOpen && !themeEditorModal ? renderThemeEditor : undefined}
                onCloseThemeEditor={closeThemeEditor}
                onPreviewTheme={openThemePreview}
                onSelectSystemTheme={selectSystemTheme}
                themePreview={themePreviewId ? themePreviewNotice : undefined}
                onCloseThemePreview={closeThemePreview}
                onCheckUpdates={checkLibraryUpdatesFromHome}
                onStopUpdates={stopLibraryUpdatesFromHome}
                onRetrySource={retryLibrarySourceFromActivity}
                {backupAuditPlan}
                {backupRestoreLaunchIntent}
              />
            {:else}
              <div class="page-loading" aria-busy="true" aria-live="polite">{$_("ui_loading")}</div>
            {/if}
          </div>
        {/if}
      </div>
      <button
        class="epigraph-search-dim-layer"
        type="button"
        tabindex="-1"
        aria-label={$_("ui_close")}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => {
          const activeElement = document.activeElement;
          store.closeSearchPalette(false);
          if (activeElement instanceof HTMLElement) activeElement.blur();
        }}
      ></button>
      {#if SearchPaletteComponent}
        {@const SearchPaletteView = SearchPaletteComponent}
        <SearchPaletteView />
      {/if}
      {#if store.isFullscreen}
        <button
          type="button"
          class="fullscreen-exit-btn"
          title={$_("ui_exitFullscreen")}
          aria-label={$_("ui_exitFullscreen")}
          onclick={() => void exitFullscreen()}
        >
          {$_("ui_exitFullscreen")}
        </button>
      {/if}
      {#if themeEditorOpen && themeEditorModal}
        {@render renderThemeEditor(false)}
      {/if}
      {#if pendingShareImportLink && LibraryImportComponent}
        {@const LibraryImportView = LibraryImportComponent}
        <LibraryImportView
          rawLink={pendingShareImportLink}
          onClose={() => pendingShareImportLink = null}
          onImported={onShareImportCompleted}
        />
      {/if}
      {#if ToasterComponent && (activeReaderChapter || store.activeBookReaderId || store.activeNovelReader || firstRunOpen)}
        <!-- No shell title bar here: the same single title-bar notice floats where that bar sits. -->
        {@const NoticeView = ToasterComponent}
        <div class="floating-notice" class:is-below-header={firstRunOpen && !activeReaderChapter && !store.activeBookReaderId && !store.activeNovelReader}><NoticeView /></div>
      {/if}
    </div>

  {#if firstRunOpen && !devSplash}
    <FirstRunEffectWarmup />
  {/if}
  {#if devSplash}
    <SplashScreen mode="idle" showFps showCards={store.settings.splashCards ?? true}
      onDismiss={() => setTimeout(() => devSplash = false, 340)} />
  {:else if startupSplashVisible}
    <SplashScreen mode="loading" interactive={!shellReady || drawingFirstRun} ringFull={serverProbeOk && !drawingFirstRun} {failed} {notConfigured}
      stillPreparing={startupStillPreparing}
      failureTitle={startupFailureTitle}
      failureDetail={typeof startupFailureDetail === "string" ? startupFailureDetail : presentOperationFailure(startupFailureDetail, $_)}
      statusText={startupStatusText}
      showCards={store.settings.splashCards ?? true}
      onReady={() => startupSplashVisible = false}
      onRetry={handleRetry}
      onBypass={handleBypass} />
  {/if}
  {#if import.meta.env.DEV}
    <div class="dev-build-badge" aria-hidden="true">DEV</div>
  {/if}
{/if}

<style>
  /* The single title-bar notice, for screens that draw their own top bar. */
  /* A full-width strip the height of the bar: the notice centres itself in it. */
  .floating-notice {
    position: fixed;
    inset: 0 0 auto;
    height: var(--ep-tb-h, 44px);
    z-index: var(--z-toast);
    pointer-events: none;
  }
  /* First run keeps its step rail in the bar, so the notice sits just under it. */
  .floating-notice.is-below-header { top: 52px; }
  /* No bar sits behind it here, so the open pill needs a solid fill; with no dock it folds where it stands. */
  .floating-notice :global(.ep-notice:not(.is-cmp)) { background: var(--ep-bg-lift); }
  .epigraph-theme-preview-notice {
    position: absolute;
    top: 7px;
    left: 50%;
    translate: -50% 0;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 30px;
    color: var(--ep-ink-1);
    font: 400 13px/18px var(--ep-font-ui);
    white-space: nowrap;
  }
  .epigraph-theme-preview-notice > :global(svg) { flex: none; color: var(--ep-accent); }
  .epigraph-theme-preview-notice b { font-weight: 600; }
  .epigraph-theme-preview-notice__steps { display: flex; gap: 2px; }
  .epigraph-theme-preview-notice button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-2);
    font: 500 13px/18px var(--ep-font-ui);
    cursor: pointer;
  }
  .epigraph-theme-preview-notice__steps button { width: 24px; padding: 0; }
  .epigraph-theme-preview-notice button:hover { color: var(--ep-ink-1); }
  .epigraph-theme-preview-notice button.is-accent { color: var(--ep-accent); font-weight: 600; }
  .epigraph-theme-preview-notice kbd { color: var(--ep-ink-3); font: 500 11px/14px var(--ep-font-ui); }
  /* Too narrow to center beside the back and forward buttons: follow them instead. */
  @media (max-width: 1120px) {
    .epigraph-theme-preview-notice { position: static; translate: none; margin-left: 12px; }
  }
  @media (max-width: 850px) {
    .epigraph-theme-preview-notice kbd { display: none; }
  }
  .dev-build-badge {
    position: fixed;
    left: 16px;
    bottom: 2px;
    z-index: 2147483000;
    padding: 0 5px;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-3);
    font: 600 9px/12px var(--ep-font-ui);
    letter-spacing: 0.08em;
    pointer-events: none;
    opacity: 0.45;
  }

  .root {
    position: relative;
    height: 100%;
    overflow: hidden;
    background: var(--bg-void);
  }

  .content {
    position: relative;
    min-width: 0;
    min-height: 0;
    height: 100%;
    overflow: hidden;
  }

  .shell-host {
    position: absolute;
    inset: 0;
  }

  /* Skips style, layout, paint and CSS animations inside, but keeps every scroll position. */
  .shell-host.is-covered {
    content-visibility: hidden;
  }

  @supports not (content-visibility: hidden) {
    .shell-host.is-covered {
      visibility: hidden;
    }
  }

  .page-loading {
    display: grid;
    place-items: center;
    min-height: 100%;
    color: var(--component-app-loading-fg);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .fullscreen-exit-btn {
    position: fixed;
    top: 14px;
    right: 14px;
    z-index: var(--component-app-fullscreen-exit-z-index);
    min-height: var(--component-app-fullscreen-exit-min-height);
    padding: var(--component-app-fullscreen-exit-padding);
    border-radius: var(--component-app-fullscreen-exit-radius);
    border: var(--component-app-fullscreen-exit-border);
    background: var(--component-app-fullscreen-exit-bg);
    color: var(--component-app-fullscreen-exit-fg);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-weight: var(--weight-bold);
    letter-spacing: var(--tracking-wide);
    text-transform: uppercase;
    box-shadow: var(--component-app-fullscreen-exit-shadow);
    cursor: pointer;
  }

  .fullscreen-exit-btn:hover,
  .fullscreen-exit-btn:focus-visible {
    color: var(--component-app-fullscreen-exit-hover-fg);
    border-color: var(--component-app-fullscreen-exit-hover-border);
    background: var(--component-app-fullscreen-exit-hover-bg);
  }

  :global([data-epigraph-motion="idle"] .epigraph-app-shell .settings-theme-preview__tile),
  :global([data-epigraph-motion="idle"] .epigraph-app-shell .settings-theme-preview__glow),
  :global([data-epigraph-motion="idle"] .epigraph-app-shell .anim-branch) {
    animation-play-state: paused !important;
  }

  :global([data-epigraph-motion="idle"] .epigraph-app-shell .settings-theme-preview__glow) {
    filter: none !important;
  }
</style>
