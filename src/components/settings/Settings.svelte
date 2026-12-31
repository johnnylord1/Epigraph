<script lang="ts">
  import { createProductionRestoreWorkflow, type MangaRestoreData } from "../../lib/backup/productionRestoreWorkflow";
  import { fitVerticalMenu } from "../../lib/ui/fitVerticalMenu";
  import { restoreStageProgress, type RestoreInstallProgress } from "../../lib/backup/restoreStageProgress";
  import { loadKeepReachable, saveKeepReachable } from "../../lib/keepReachable";
  import { subpageBack } from "../../lib/shell/subpageBack.svelte";
  import type { BackupWorkflowFile } from "../../lib/backup/backupWorkflow";
  import FirstRunDependencies from "../firstRun/FirstRunDependencies.svelte";
  import { novelRestoreRuntimeState } from "../../lib/backup/novelsRestoreProvisioning";
  import { mount, onDestroy, onMount, tick, unmount, untrack, type Snippet } from "svelte";
  import { enterOnChange, routeArrivalOnChange, leaveView, prefersReducedMotion, systemPrefersReducedMotion } from "../../lib/motion/motion";
  import { slide } from "svelte/transition";
  import { _, appliedAppLanguage, translate } from "../../lib/i18n/runtime";
  import { ArrowsClockwise, BookOpen, Cloud, Copy, Desktop, DotsSixVertical, DotsThree, Export, MagnifyingGlass, Palette, SlidersHorizontal, Target } from "phosphor-svelte";
  import ContextMenu, { type MenuEntry } from "../shared/ContextMenu.svelte";
  import { migrateThemeDocument, resolveThemeDocument, serializeThemeDocument } from "../../lib/theme/document";
  import type { CustomTheme } from "../../lib/theme/contract";
  import { requestLibraryAnalysis } from "../../lib/recommendations/libraryLookupGate.svelte";
  import { currentAppLocale, formatAppDate, formatRelativeTime, formatRelativeTimeInline } from "../../lib/i18n/format";
  import { trackerLogoUrl } from "../../lib/tracking/trackerLogo";
  import { operationFailure, presentOperationFailure, restoreNote, restorePayloadSummary, type OperationFailure } from "../../lib/i18n/operationPresentation";
  import "../../lib/i18n/runtime";
  import { SETTINGS_SEARCH_KEYWORDS as SHARED_SETTINGS_SEARCH_KEYWORDS, settingsSearchWords } from "../../lib/search/settingsCatalog";
  import { Book, Image, Info, Keyboard, Gear, HardDrives, FolderSimple, Plus, Pencil, Trash, Wrench, Lock, Eye, EyeSlash, Star, ShieldCheck, CheckCircle, PuzzlePiece, CircleNotch, Tag, CaretDown, CaretLeft, CaretRight, DownloadSimple, GitBranch, X, Check, GithubLogo, DeviceMobile, HardDrive, Pause, Play, ArrowSquareOut } from "phosphor-svelte";
  import {
    getVersion,
    invoke,
    isGpuAccelerationSettingSupported,
    listen,
    openDialog,
    openExternal as openUrl,
    saveDialog,
    setGpuAccelerationSetting,
    tauriFetch,
  } from "../../lib/bridge";
  import {
    completeEpigraphMyAnimeListLogin,
    epigraphMyAnimeListAuthUrl,
    isEpigraphMyAnimeListCallback,
    publishTrackerLogin,
    publishTrackerLogout,
  } from "../../lib/syncdTrackerCredentials";
  import { readLibraryWorks } from "../../lib/library/readLibrary";
  import { gql, gqlUpload, getServerAuthHeader, getServerUrl, serverFileUrl } from "../../lib/client";
  import {
    readDownloadsAtOnce,
    readSuwayomiSettings,
    writeDownloadsAtOnce,
    writeSuwayomiSetting,
    type SuwayomiSettingKey,
    type SuwayomiSettingsSnapshot,
    type SuwayomiSettingValues,
  } from "../../lib/settings/suwayomiSettings";
  import { buildDeleteAfterReadingPatch, type DeleteAfterReading } from "../../lib/downloads/readChapterCleanup";
  import { withSuwayomiOperationLease } from "../../lib/suwayomiUpdateLock.svelte";
  import { cache, CACHE_KEYS } from "../../lib/cache";
  import { setMigrationPresence } from "../../lib/discord";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import {
    createCustomLocalProfile,
    LocalProfileInputError,
    DEFAULT_LOCAL_PROFILE_ID,
    getAllLocalProfiles,
    getLocalProfileMeta,
    isBuiltInLocalProfileId,
    localProfileDisplayName,
    normalizeCustomLocalProfiles,
    normalizeLocalProfileId,
    type LocalProfileId,
  } from "../../lib/localProfiles";
  import { getEffectiveServerUrl } from "../../lib/serverTarget";
  import { getMangaProgressForScope } from "../../lib/reader/mangaProgressRuntime";
  import type { EpigraphBackupPayloadBuildInput } from "../../lib/backup/epigraphBackup";
  import { preflightEpigraphRestorePayloads } from "../../lib/backup/epigraphRestorePreflight";
  import type {
    EpigraphPayloadRestorePlan,
    EpigraphRestorePlan,
    EpigraphRestorePlannerRuntime,
  } from "../../lib/backup/epigraphRestorePlanner";
  import {
    buildRestoreRelaunchArgs,
    currentProfileSupportsOtherLocalTarget,
    defaultExecutionSelection,
    detectBackupImportKind,
    executionBlockedReasonForProfile,
    hasAnyExecutableSelection,
    isPayloadExecutable,
    normalizeBackupSavePath,
    resolveOtherLocalProfileId,
    selectedExecutablePayloadKinds,
    type BackupExecutionSelection,
    type BackupExportMode,
    type BackupImportKind,
    type BackupLaunchIntent,
    type RestoreTargetMode,
  } from "../../lib/backup/backupRollout";
  import type { EpigraphNovelRuntimeState } from "../../lib/novels/snapshotNormalization";
  import { buildBackupDependencyPreview, type BackupDependencyPreview } from "../../lib/backup/dependencyPreview";
  import { getManagedSourceRuntime } from "../../lib/manga/runtime";
  import { normalizeCategories } from "../../lib/library/categories";
  import { repositoryLabel } from "../../lib/repositoryIdentity";
  import { GET_CATEGORIES_WITH_MANGA_IDS, CREATE_CATEGORY, UPDATE_CATEGORY, UPDATE_CATEGORY_UPDATE_RULE, DELETE_CATEGORY, UPDATE_CATEGORY_ORDER, GET_LIBRARY_TRACKING_SUMMARY, GET_SOURCES } from "../../lib/queries";
  import { GET_DOWNLOADS_PATH, SET_DOWNLOADS_PATH, SET_LOCAL_SOURCE_PATH, GET_TRACKERS, LOGIN_TRACKER_OAUTH, LOGIN_TRACKER_CREDENTIALS, LOGOUT_TRACKER, GET_TRACKER_RECORDS, GET_SERVER_SECURITY, SET_SERVER_AUTH, SET_SOCKS_PROXY, SET_FLARESOLVERR, CREATE_BACKUP, RESTORE_BACKUP, GET_RESTORE_STATUS } from "../../lib/queries";
  import { buildRestoreReadiness, withSuggestions } from "../../lib/reconciliation/readiness";
  import { normalizeTrackerOAuthInput, trackerOAuthParamName } from "../../lib/trackerOAuth";
  import {
    connectHardcover,
    disconnectHardcover,
    loadHardcoverState,
    type HardcoverTrackingState,
  } from "../../lib/novels/hardcover";
  import type { Category, Source, Extension } from "../../lib/types";
  import { BOOKS_FILTER_OPTIONS } from "../../lib/library/booksSection";
  import { setAskBeforeLibraryRefresh, shouldAskBeforeLibraryRefresh } from "../../lib/library/refreshPrompt";
  import { BUILTIN_THEMES } from "../../lib/theme/contract";
  import { builtinThemeDescription, builtinThemeLabel } from "../../lib/theme/themeLabels";
  import {
    countBooksByCategory,
    createBooksCategory,
    deleteBooksCategory,
    getBooksUpdateExcludedBookIds,
    moveBooksCategory,
    normalizeBooksCategoryUpdateRule,
    normalizeBooksCategoryAssignments,
    renameBooksCategory,
    sortBooksCategories,
    toggleBooksCategoryUpdateRule,
  } from "../../lib/library/domainCategories";
  import hardcoverLogo from "../../assets/service-icons/hardcover.png";
  import AppTopbar from "../layout/AppTopbar.svelte";
  import ActivityButton from "../layout/ActivityButton.svelte";
  import WindowControlsInline from "../layout/WindowControlsInline.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import { isTransientSuwayomiError } from "../../lib/suwayomiReadiness";
  import SyncdConnectionPanel from "./SyncdConnectionPanel.svelte";
  import ThemeDeleteDialog from "./ThemeDeleteDialog.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import {
    syncdDisconnectPersistedSession,
    syncdGetReplicationState,
    syncdGetSessionCatalog,
    syncdListPairedDevicesIfRunning,
    listenSyncdReplicationState,
    syncdPauseReplication,
    syncdResumeReplication,
    syncdRevokePairedDevice,
    type PersistedSyncSessionView,
    type SyncdPairedDeviceView,
    type SyncdReplicationSnapshot,
  } from "../../lib/syncdDesktop";
  import { syncdDeviceStatus, syncdJoinedName, syncdJoinedStatus, syncdLastSyncAtMs, syncdPlatformLabel, syncdWhen } from "../../lib/syncdDeviceStatus";
  import SettingsSidebarContent from "./SettingsSidebarContent.svelte";
  import { loadNovelLibraryState } from "../../lib/novels/libraryState";
  import { shouldRefreshNovelEntry } from "../../lib/novels/libraryRefresh";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import Cover from "../ui/Cover.svelte";
  import { excludedMangaIdsFromCategories } from "../../lib/library/updateRuntime";
  import ReaderChromeSettings from "./ReaderChromeSettings.svelte";
  import ReaderSettings from "./ReaderSettings.svelte";
  import { FINDER_ROW_LABELS, finderLabel, findSettings, readFinderRows, type FinderEntry, type FinderResult } from "./settingsFinder";
  import NovelCustomizationSettings from "./NovelCustomizationSettings.svelte";
  import SettingsPreviewStage from "./SettingsPreviewStage.svelte";
  import { readTtsPreferences } from "../../lib/reader/ttsPreferences";
  import LangFlag from "../ui/LangFlag.svelte";
  import SuwayomiUpdatePanel from "./SuwayomiUpdatePanel.svelte";
  import { store, updateSettings, resetSettings, resetKeybinds, clearHistory, wipeAllData, setSettingsOpen, setRuntimeSettingsTab, engageSearch, disengageSearch, openSearchPalette, setSearchQuery, deleteCustomTheme, toggleHiddenCategory, toggleHiddenBooksCategory, setCategories, setLibraryMangaSnapshot, setLibraryTrackingSummarySnapshot, addToast, replaceAppReadingState, replaceBooksState, flushBookLibraryPersistence, DEFAULT_READING_STATS, setNavPage } from "../../store/state.svelte";
  import { assignKeybind, KEYBIND_LABELS, DEFAULT_KEYBINDS, eventToKeybind, isAppKeybind, setKeybindRecording } from "../../lib/keybinds";
  import type { HistoryEntry, ReadLogEntry, ReadingStats, Settings, BooksCategory, BooksLibraryStatusFilter, BooksLibraryTypeFilter, RuntimeSettingsTab } from "../../store/state.svelte";
  import type { Keybinds } from "../../lib/keybinds";
  import type { Tracker } from "../../lib/types";
  import type { AvailableExtensionEntry, NativeSourceRestoreChoice, OverlayEntry, ParsedBackup, ReconciliationAnalysis, ReconciliationClusterResult, RestoreReadinessSummary, SourceInventoryEntry } from "../../lib/reconciliation/types";
  import { SETTINGS_EPIGRAPH_BACKUP_EXTENSION, loadSettingsStorageRuntime } from "./settingsStorageRuntime";
  import { APP_LANGUAGE_OPTIONS, appLanguageLabel, resolveAppLocale, type AppLanguageCode } from "../../lib/i18n/languages";
  import {
    desktopReleaseNotes,
    releaseHeadline,
    formatEpigraphDisplayVersion,
    isAuthorizedEpigraphUpdate,
    normalizeEpigraphVersion,
    sortEpigraphReleaseHistory,
    type EpigraphReleaseInfo,
    type EpigraphUpdateStatus,
  } from "../../lib/epigraphUpdater";
  import { normalizeSocksProxyInput, parseSocksAddress } from "../../lib/proxySettings";
  import {
    enableBuiltinCloudflareSolver,
    isBuiltinCloudflareSolverUrl,
    startDockerFlareSolverrAndEnable,
    startLocalFlareSolverrAndEnable,
  } from "../../lib/flaresolverr";
  import { FIRST_RUN_REOPENED_EVENT } from "../../lib/firstRun";
  import { reopenFirstRun } from "../../lib/firstRunCleanInstall";
  import { mirrorFirstRunMarker } from "../../lib/firstRunDurable";

  // The switch shows what the app does now: the user's choice, or the system setting until one is made.
  const animationsOn = $derived(
    typeof store.settings.uiAnimations === "boolean" ? store.settings.uiAnimations : !systemPrefersReducedMotion(),
  );
  // Performance › Animations: no choice follows the system, as App.svelte does.
  const animationsChoice = $derived(
    store.settings.uiAnimations === true ? "on" : store.settings.uiAnimations === false ? "reduced" : "system",
  );
  interface Props {
    onOpenThemeEditor?: (id?: string | null, importFile?: File, modal?: boolean) => void;
    themeEditor?: Snippet<[embedded: boolean]>;
    onCloseThemeEditor?: () => void;
    onPreviewTheme?: (id: string) => void;
    onSelectSystemTheme?: () => void;
    systemThemeSelected?: boolean;
    navigationMode?: "embedded" | "external";
    backupAuditPlan?: EpigraphRestorePlan | null;
    backupRestoreLaunchIntent?: BackupLaunchIntent | null;
    firstRunPane?: "tracking" | null;
  }
  let {
    onOpenThemeEditor,
    themeEditor,
    onCloseThemeEditor,
    onPreviewTheme = () => {},
    onSelectSystemTheme = () => {},
    systemThemeSelected = false,
    navigationMode = "embedded",
    backupAuditPlan = null,
    backupRestoreLaunchIntent = null,
    firstRunPane = null,
  }: Props = $props();
  let themeImportInput = $state<HTMLInputElement>();
  let savedThemeMenu = $state<{ theme: CustomTheme; x: number; y: number; trigger: HTMLButtonElement }>();
  let themeToDelete = $state<{ id: string; name: string }>();
  let syncDialog = $state<"pairing" | "details" | null>(null);
  let syncDevices = $state<SyncdPairedDeviceView[]>([]);
  /** Cores this desktop joined (it is the client there), listed with the devices that joined it. */
  let syncJoined = $state.raw<PersistedSyncSessionView[]>([]);
  let syncDevice = $state<SyncdPairedDeviceView>();
  let syncReplication = $state.raw<SyncdReplicationSnapshot | null>(null);
  let syncDeviceMenu = $state<{ device: SyncdPairedDeviceView; x: number; y: number }>();
  let syncJoinedMenu = $state<{ session: PersistedSyncSessionView; x: number; y: number }>();
  let syncForgetAskId = $state<string | null>(null);
  let syncDialogTrigger: HTMLElement | null = null;
  let syncDialogTriggerByKeyboard = false;
  const syncPaused = $derived(syncReplication?.paused ?? false);
  const syncLastAtMs = $derived(syncdLastSyncAtMs(syncReplication, syncDevices));
  const syncPreviewDevice = $derived(syncDevices.find((device) => !syncdDeviceStatus(device).inactive));
  const syncPreviewJoined = $derived.by(() => {
    const session = syncJoined[0];
    return session ? { name: syncdJoinedName(session), live: !syncPaused && syncdJoinedStatus(session, syncReplication).tone === "ok" } : undefined;
  });

  async function loadSyncDevices(profile: string) {
    const [devices, replication, catalog] = await Promise.all([
      syncdListPairedDevicesIfRunning().catch(() => null),
      syncdGetReplicationState(profile).catch(() => null),
      syncdGetSessionCatalog(profile).catch(() => null),
    ]);
    if (profile !== currentRuntimeProfileId) return;
    if (devices) syncDevices = devices.filter((device) => device.profileId === profile);
    syncReplication = replication;
    syncJoined = catalog?.sessions ?? [];
  }

  async function forgetJoinedSession(session: PersistedSyncSessionView) {
    syncForgetAskId = null;
    try {
      await syncdDisconnectPersistedSession(session.sessionKey);
      syncJoined = syncJoined.filter((candidate) => candidate.sessionKey !== session.sessionKey);
    } catch {
      addToast({ kind: "error", title: translate("ui_syncActionFailed") });
    }
  }

  /** The title bar's "All details": the first device in use, or the pane when nothing is paired. */
  async function openFirstSyncDevice() {
    if (!currentRuntimeProfileId) return;
    await loadSyncDevices(currentRuntimeProfileId);
    const device = syncPreviewDevice ?? syncDevices[0];
    if (device && tab === "sync" && !syncDialog) openSyncDialog("details", undefined, device);
  }

  function openSyncDeviceMenu(event: MouseEvent, device: SyncdPairedDeviceView) {
    const { right, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect();
    syncDeviceMenu = { device, x: right - 238, y: bottom + 6 };
  }

  function openSyncJoinedMenu(event: MouseEvent, session: PersistedSyncSessionView) {
    const { right, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect();
    syncJoinedMenu = { session, x: right - 238, y: bottom + 6 };
  }

  async function toggleSyncPaused() {
    const profile = currentRuntimeProfileId;
    if (!profile) return;
    try {
      syncReplication = await (syncPaused ? syncdResumeReplication(profile) : syncdPauseReplication(profile));
    } catch {
      addToast({ kind: "error", title: translate("ui_syncActionFailed") });
    }
  }

  async function forgetSyncDevice(device: SyncdPairedDeviceView) {
    syncForgetAskId = null;
    try {
      await syncdRevokePairedDevice(device.deviceId);
      syncDevices = syncDevices.filter((candidate) => candidate.deviceId !== device.deviceId);
    } catch {
      addToast({ kind: "error", title: translate("ui_syncActionFailed") });
    }
  }

  function openSyncDialog(view: "pairing" | "details", trigger?: HTMLElement, device?: SyncdPairedDeviceView) {
    syncDevice = device;
    syncDialogTrigger = trigger ?? null;
    syncDialogTriggerByKeyboard = trigger?.matches(":focus-visible") ?? false;
    syncDialog = view;
  }

  function closeSyncDialog() {
    syncDialog = null;
    const trigger = syncDialogTrigger;
    syncDialogTrigger = null;
    if (!trigger) return;
    // Focus goes back either way; after a click, Esc would otherwise draw the keyboard focus mark on the row.
    if (!syncDialogTriggerByKeyboard) {
      trigger.dataset.quietFocus = "";
      trigger.addEventListener("blur", () => delete trigger.dataset.quietFocus, { once: true });
    }
    trigger.focus();
  }

  function pickThemeFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) onOpenThemeEditor?.(null, file);
  }

  function openSavedThemeMenu(event: MouseEvent, theme: CustomTheme) {
    const trigger = event.currentTarget as HTMLButtonElement;
    const { left, bottom } = trigger.getBoundingClientRect();
    savedThemeMenu = { theme, x: left + 2, y: bottom + 6, trigger };
  }

  function confirmThemeDelete() {
    const theme = themeToDelete;
    themeToDelete = undefined;
    if (theme) deleteCustomTheme(theme.id);
  }

  /** A saved theme's card: the theme it starts from and its four thumbnail colors, in the order of the built-in swatches. */
  function savedThemeCard(theme: CustomTheme) {
    const result = migrateThemeDocument(theme);
    if (!result.ok) return { description: $_("settings_appearance_saved"), art: "" };
    const { tokens } = resolveThemeDocument(result.document);
    const base = BUILTIN_THEMES.find((builtin) => builtin.id === result.document.base);
    return {
      description: base ? $_("settings_appearance_fromTheme", { theme: builtinThemeLabel(base, $_) }) : $_("settings_appearance_saved"),
      art: `--ep-bg-canvas:${tokens["bg-base"]};--ep-bg-base:${tokens["bg-surface"]};--ep-accent:${tokens.accent};--ep-ink-1:${tokens["text-primary"]}`,
    };
  }

  function editSavedTheme(menu: NonNullable<typeof savedThemeMenu>) {
    menu.trigger.focus({ preventScroll: true });
    onOpenThemeEditor?.(menu.theme.id);
  }

  function duplicateSavedTheme(theme: CustomTheme) {
    const result = migrateThemeDocument(theme);
    const id = `custom:${crypto.randomUUID()}` as const;
    if (result.ok && store.saveCustomTheme({ ...result.document, id, name: `${theme.name.slice(0, 33)} (copy)` })) {
      onOpenThemeEditor?.(id);
    } else {
      addToast({ kind: "error", title: $_("themeEditor_saveFailed") });
    }
  }

  function exportSavedTheme(theme: CustomTheme) {
    const result = migrateThemeDocument(theme);
    if (!result.ok) {
      addToast({ kind: "error", title: $_("themeEditor_exportFailed") });
      return;
    }
    const url = URL.createObjectURL(new Blob([serializeThemeDocument(result.document)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${theme.name.replace(/[^a-z0-9]/gi, "-").toLowerCase()}-theme.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  const DEFAULT_EPIGRAPH_GITHUB_REPO = "johnnylord1/Epigraph";
  const EPIGRAPH_GITHUB_REPO = (import.meta.env.VITE_EPIGRAPH_GITHUB_REPO ?? "").trim() || DEFAULT_EPIGRAPH_GITHUB_REPO;
  const EPIGRAPH_GITHUB_URL = `https://github.com/${EPIGRAPH_GITHUB_REPO}`;
  type Tab = "general" | "appearance" | "reader" | "library" | "performance" | "keybinds" | "storage" | "categories" | "tracking" | "security" | "sync" | "content" | "about" | "devtools";
  type SettingsGroupId = "app" | "reader-library" | "content" | "system" | "advanced";
  type SettingsNavItem = { id: Tab; labelKey: string; descKey: string; icon: any; keywords?: string[] };
  type SettingsNavGroup = { id: SettingsGroupId; labelKey: string; icon: any; items: SettingsNavItem[] };
  type FlareTestState = "idle" | "testing" | "ready" | "not-reachable" | "check-url";
  type DockerFlareSolverrStatus = {
    installed: boolean;
    daemon: boolean;
    running: boolean;
    version: string | null;
    message: string | null;
  };
  type FlareInstance = "builtin" | "local" | "docker" | "custom";
  type LocalFlareSolverrStatus = {
    installed: boolean;
    running: boolean;
    path: string | null;
    message: string | null;
  };
  const SETTINGS_GROUPS: SettingsNavGroup[] = [
    {
      id: "app",
      labelKey: "settings.nav.app",
      icon: Gear,
      items: [
        { id: "general",    labelKey: "settings.nav.general",    descKey: "settings.desc.general",    icon: Gear       },
        { id: "appearance", labelKey: "settings.nav.appearance", descKey: "settings.desc.appearance", icon: Palette    },
        { id: "keybinds",   labelKey: "settings.nav.keybinds",   descKey: "settings.desc.keybinds",   icon: Keyboard   },
      ],
    },
    {
      id: "reader-library",
      labelKey: "settings.nav.readerLibrary",
      icon: Book,
      items: [
        { id: "reader",     labelKey: "settings.nav.reader",     descKey: "settings.desc.reader",     icon: BookOpen     },
        { id: "library",    labelKey: "settings.nav.library",    descKey: "settings.desc.library",    icon: Image        },
        { id: "categories", labelKey: "settings.nav.categories", descKey: "settings.desc.categories", icon: FolderSimple },
      ],
    },
    {
      id: "content",
      labelKey: "settings.nav.contentIntegrations",
      icon: ShieldCheck,
      items: [
        { id: "content",    labelKey: "settings.nav.content",  descKey: "settings.desc.content",  icon: ShieldCheck },
        { id: "tracking",   labelKey: "settings.nav.tracking", descKey: "settings.desc.tracking", icon: Target      },
      ],
    },
    {
      id: "system",
      labelKey: "settings.nav.system",
      icon: HardDrives,
      items: [
        { id: "sync", labelKey: "settings.sidebar.sync", descKey: "settings.sidebar.syncDesc", icon: Cloud, keywords: ["phone", "pairing", "desktop", "replication"] },
        { id: "storage",     labelKey: "settings.nav.storage",     descKey: "settings.desc.storage",     icon: HardDrive  },
        { id: "performance", labelKey: "settings.nav.performance", descKey: "settings.desc.performance", icon: SlidersHorizontal },
        { id: "security",    labelKey: "settings.nav.security",    descKey: "settings.desc.security",    icon: Lock       },
      ],
    },
    {
      id: "advanced",
      labelKey: "settings.nav.advanced",
      icon: Wrench,
      items: [
        { id: "about",      labelKey: "settings.nav.about",    descKey: "settings.desc.about",    icon: Info   },
        { id: "devtools",   labelKey: "settings.nav.devtools", descKey: "settings.desc.devtools", icon: Wrench },
      ],
    },
  ];
  const TAB_LABEL_KEYS: Record<Tab, string> = Object.fromEntries(
    SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => [item.id, item.labelKey] as const))
  ) as Record<Tab, string>;
  const TAB_DESCRIPTION_KEYS: Record<Tab, string> = Object.fromEntries(
    SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => [item.id, item.descKey] as const))
  ) as Record<Tab, string>;
  const TAB_TO_GROUP: Record<Tab, SettingsGroupId> = Object.fromEntries(
    SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => [item.id, group.id] as const))
  ) as Record<Tab, SettingsGroupId>;
  const DEFAULT_TAB_BY_GROUP: Record<SettingsGroupId, Tab> = {
    app: "general",
    "reader-library": "reader",
    content: "content",
    system: "storage",
    advanced: "about",
  };
  const settingsNavGroups = $derived(SETTINGS_GROUPS.map((group) => ({
    id: group.id,
    label:
      group.id === "reader-library"
        ? $_("settings_sidebar_reading")
        : group.id === "content"
          ? $_("settings_sidebar_sources")
          : group.id === "advanced"
            ? ""
            : $_(group.labelKey),
    items: group.items.map((item) => ({
      id: item.id,
      label: $_(item.labelKey),
      description: $_(item.descKey),
      keywords: item.keywords ?? SETTINGS_SEARCH_KEYWORDS[item.id],
      icon: item.icon,
    })),
  })));
  let readerSubtab = $state<"comics" | "novels" | "books">("comics");
  let readerTts = $state(readTtsPreferences());
  let readerPage = $state<"main" | "controls" | "presets" | "replace" | "code">("main");
  let novelCustomizationPane: { startPreset: () => void; startRule: () => void; chooseImportFile: () => void } | undefined = $state(undefined);
  const readerPageTitle = $derived(({ main: "", controls: $_("settings_readerPane_controls"), presets: $_("settings_readerPane_presets"), replace: $_("settings_readerPane_replace"), code: $_("settings_readerPane_code") })[readerPage]);
  const readerPageDescription = $derived(({ main: "", controls: $_("settings_controls_page_controls"), presets: $_("settings_controls_page_presets"), replace: $_("settings_controls_page_replace"), code: $_("settings_controls_page_code") })[readerPage]);
  const readerKind = $derived(readerSubtab === "comics" ? "manga" : readerSubtab === "novels" ? "novel" : "book");
  $effect(() => { if (tab !== "reader") readerPage = "main"; });
  $effect(() => {
    if (readerPage === "main") return;
    const handler = () => openReaderPage("main");
    subpageBack.handler = handler;
    return () => { if (subpageBack.handler === handler) subpageBack.handler = null; };
  });
  function openReaderPage(page: typeof readerPage) {
    if (readerPage === "main") rememberPaneScroll();
    readerPage = page;
    if (page === "main") restorePaneScroll("reader");
    else if (contentBodyEl) contentBodyEl.scrollTop = 0;
  }
  const APP_SHORTCUT_ROWS: readonly { label: string; keys: readonly string[] }[] = [
    { label: "settings.shortcut.searchEverything", keys: ["Ctrl", "K"] },
    { label: "settings.shortcut.collapseSidebar", keys: ["Ctrl", "B"] },
    { label: "settings.shortcut.openSettings", keys: ["Ctrl", ","] },
    { label: "library_toolbar_refresh", keys: ["Ctrl", "R"] },
    { label: "settings.shortcut.goHome", keys: ["Ctrl", "1"] },
    { label: "settings.shortcut.goLibrary", keys: ["Ctrl", "2"] },
    { label: "settings.shortcut.goBrowse", keys: ["Ctrl", "3"] },
    { label: "settings.shortcut.goSources", keys: ["Ctrl", "4"] },
    { label: "settings.shortcut.goDownloads", keys: ["Ctrl", "5"] },
  ];
  const sourceLanguages = $derived.by(() => {
    const codes = new Set(["en", "pt-br", "ja", "es", "ko", "fr"]);
    for (const source of contentSources) if (source.lang) codes.add(source.lang.toLowerCase());
    const locale = appliedAppLanguage() ?? resolveAppLocale(store.settings.appLanguage);
    return [...codes].map(code => ({
      code,
      label: code === "all" ? $_("ui_allLanguages") : appLanguageLabel(code, locale, ""),
    }));
  });
  // An empty preference follows the app's language.
  const preferredLanguage = $derived((store.settings.preferredExtensionLang ?? "").trim().toLowerCase());
  const preferredLanguages = $derived.by(() => {
    const known = sourceLanguages.filter((lang) => lang.code !== "all").sort((a, b) => a.label.localeCompare(b.label));
    if (preferredLanguage && !known.some((lang) => lang.code === preferredLanguage)) {
      const locale = appliedAppLanguage() ?? resolveAppLocale(store.settings.appLanguage);
      known.push({ code: preferredLanguage, label: appLanguageLabel(preferredLanguage, locale, "") });
    }
    return [{ code: "", label: $_("settings_readerPane_automatic") }, ...known];
  });
  const enabledLanguages = $derived(store.settings.contentSourceLanguages?.map(code => code.toLowerCase())
    ?? sourceLanguages.map(lang => lang.code));
  function toggleSourceLanguage(code: string) {
    const next = enabledLanguages.includes(code)
      ? enabledLanguages.filter(item => item !== code)
      : [...enabledLanguages, code];
    updateSettings({ contentSourceLanguages: next });
  }
  const SETTINGS_SEARCH_KEYWORDS: Record<Tab, string[]> = {
    general: SHARED_SETTINGS_SEARCH_KEYWORDS.general,
    appearance: SHARED_SETTINGS_SEARCH_KEYWORDS.appearance,
    keybinds: SHARED_SETTINGS_SEARCH_KEYWORDS.keybinds,
    reader: SHARED_SETTINGS_SEARCH_KEYWORDS.reader,
    library: SHARED_SETTINGS_SEARCH_KEYWORDS.library,
    categories: SHARED_SETTINGS_SEARCH_KEYWORDS.folders,
    content: SHARED_SETTINGS_SEARCH_KEYWORDS.content,
    tracking: SHARED_SETTINGS_SEARCH_KEYWORDS.tracking,
    storage: SHARED_SETTINGS_SEARCH_KEYWORDS.storage,
    performance: SHARED_SETTINGS_SEARCH_KEYWORDS.performance,
    security: SHARED_SETTINGS_SEARCH_KEYWORDS.security,
    sync: ["pairing", "devices", "phone", "desktop", "replication", "join"],
    about: SHARED_SETTINGS_SEARCH_KEYWORDS.about,
    devtools: SHARED_SETTINGS_SEARCH_KEYWORDS.devtools,
  };
  const SETTINGS_SEARCHABLE_SELECTOR = [
    ".section-title",
    ".toggle-label",
    ".toggle-desc",
    ".kb-label",
    ".folder-row-name",
    ".folder-row-count",
    ".tracker-label",
    ".tracker-status-pill",
    ".about-line",
    ".theme-card-label",
    ".theme-card-desc",
    ".profile-status-label",
    ".profile-status-value",
    ".profile-status-meta",
    ".content-source-name",
    ".content-source-lang",
    ".content-tag",
    ".settings-mini-row__label",
    ".settings-mini-row__hint",
  ].join(", ");
  const INITIAL_PANE_SCROLL_TOP: Record<Tab, number> = {
    general: 0,
    appearance: 0,
    keybinds: 0,
    reader: 0,
    library: 0,
    categories: 0,
    content: 0,
    tracking: 0,
    storage: 0,
    performance: 0,
    security: 0,
    sync: 0,
    about: 0,
    devtools: 0,
  };
  function idleTimeoutLabel(value: number | null | undefined): string {
    const minutes = Number(value ?? 5);
    if (minutes <= 0) return $_("common.never");
    return $_(minutes === 1 ? "common.minute" : "common.minutes", {
      values: { count: minutes },
    });
  }

  function analyzeLibraryNow() {
    requestLibraryAnalysis();
    addToast({
      kind: "success",
      title: translate("settings.inline.analyzeLibraryToastTitle"),
      body: translate("settings.inline.analyzeLibraryToastBody"),
    });
  }

  function libraryUpdateIntervalLabel(value: number | null | undefined): string {
    const hours = Number(value ?? 12);
    return hours === 1 ? translate("settings_inline_everyHour") : translate("settings_inline_everyHours", { hours });
  }

  function libraryUpdateIntensityLabel(value: Settings["libraryUpdateIntensity"] | null | undefined): string {
    if (value === "eco") return translate("settings_inline_eco");
    if (value === "fast") return translate("settings_inline_fast");
    return translate("settings_inline_balanced");
  }

  function libraryUpdateIntensityHint(value: Settings["libraryUpdateIntensity"] | null | undefined): string {
    if (value === "eco") return translate("settings_inline_ecoHint");
    if (value === "fast") return translate("settings_inline_fastHint");
    return translate("settings_inline_balancedHint");
  }

  type UiDensityMode = "compact" | "default" | "comfort";

  function uiDensityMode(value: number | null | undefined): UiDensityMode {
    const zoom = value ?? 1.0;
    if (zoom <= 0.95) return "compact";
    if (zoom >= 1.05) return "comfort";
    return "default";
  }

  const APPEARANCE_ACCENT_HUES = [293, 250, 200, 160, 75, 25, 0] as const;
  const APPEARANCE_TITLE_FONTS: Array<{ id: "newsreader" | "literata" | "inter"; label: string; stack: string }> = [
    { id: "newsreader", label: "Newsreader", stack: '"Newsreader", "Literata", Georgia, serif' },
    { id: "literata", label: "Literata", stack: '"Literata", "Newsreader", Georgia, serif' },
    { id: "inter", label: "Inter", stack: '"Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' },
  ];

  const activeAccentHue = $derived(store.settings.accentHue ?? 293);
  const activeTitleFont = $derived(store.settings.titleFont ?? "newsreader");
  const activeTitleFontLabel = $derived(
    APPEARANCE_TITLE_FONTS.find((font) => font.id === activeTitleFont)?.label ?? "Newsreader",
  );
  const coverGlowOn = $derived(store.settings.coverGlow ?? true);
  const blurDialogsOn = $derived(store.settings.blurDialogs ?? true);
  const interfaceSizePct = $derived(Math.round((store.settings.uiZoom ?? 1) * 100));

  function applyUiDensity(mode: UiDensityMode) {
    updateSettings({
      uiZoom: mode === "compact" ? 0.9 : mode === "comfort" ? 1.1 : 1.0,
    });
  }

  function libraryDensityLabel(value: Settings["libraryPreferredGridColumns"]): string {
    return value === "auto" ? $_("library_display_auto") : $_("settings_library_columns", { count: value });
  }
  const LIBRARY_DENSITY_OPTIONS: Settings["libraryPreferredGridColumns"][] = ["auto", 4, 5, 6, 7, 8, 9, 10];
  function libraryDensityOptionLabel(value: Settings["libraryPreferredGridColumns"]): string {
    return value === "auto" ? $_("library_display_auto") : String(value);
  }
  function getLibraryDensityOptionIndex(value: Settings["libraryPreferredGridColumns"]): number {
    return Math.max(0, LIBRARY_DENSITY_OPTIONS.findIndex((option) => option === value));
  }
  function libraryDensityOptionFromIndex(index: number): Settings["libraryPreferredGridColumns"] {
    const clampedIndex = Math.max(0, Math.min(LIBRARY_DENSITY_OPTIONS.length - 1, index));
    return LIBRARY_DENSITY_OPTIONS[clampedIndex];
  }
  function getLibraryDensitySliderProgress(value: Settings["libraryPreferredGridColumns"]): string {
    const maxIndex = Math.max(1, LIBRARY_DENSITY_OPTIONS.length - 1);
    return String(getLibraryDensityOptionIndex(value) / maxIndex);
  }

  function renderLimitLabel(value: number | null | undefined): string {
    return translate("settings_inline_renderLimitCount", { count: value ?? 48 });
  }

  function themeLabel(value: string | null | undefined): string {
    const normalized = value ?? "nocturne";
    const builtIn = BUILTIN_THEMES.find((theme) => theme.id === normalized);
    if (builtIn) return builtinThemeLabel(builtIn, $_);
    const custom = (store.settings.customThemes ?? []).find((theme) => theme.id === normalized);
    return custom?.name ?? "Nocturne";
  }
  // short card lines from the Appearance mockup; the long ones stay for first run
  let tab = $state<Tab>(untrack(() => firstRunPane ?? "general"));
  let activeGroup: SettingsGroupId = $state("app");
  let askBeforeLibraryRefresh = $state(true);
  $effect(() => {
    if (tab === "library") {
      askBeforeLibraryRefresh = shouldAskBeforeLibraryRefresh(store.runtimeResolvedLocalProfileId);
    }
  });
  $effect(() => {
    if (firstRunPane === "tracking") {
      tab = "tracking";
      activeGroup = "content";
    }
  });
  let contentBodyEl: HTMLElement;
  let settingsSearchInputEl: HTMLInputElement | null = $state(null);
  let themeGalleryEl: HTMLDivElement | null = $state(null);
  let backupSectionEl: HTMLDivElement | undefined = $state();
  let backupSectionScrollKey = $state<string | null>(null);
  let paneScrollTop = $state<Record<Tab, number>>({ ...INITIAL_PANE_SCROLL_TOP });
  // Keep visited controls and their drafts alive, but skip every unseen pane on entry.
  let visited = $state<Partial<Record<Tab, boolean>>>({});
  let settingsSearchQuery = $state("");
  let settingsNavQuery = $state("");
  let systemThemeChoice = $state(false);
  let previewThemeId = $state<string | null>(null);
  let settingsSearchAnnouncement = $state("");
  let activeSettingsSearchHit: HTMLElement | null = null;
  let contentSourceRulesMode = $state<"allowed" | "blocked">("blocked");
  let pinEditing = $state(false);
  let authDraftOpen = $state(false);
  let socksAdvancedOpen = $state(false);
  const currentGroup = $derived.by(
    () => SETTINGS_GROUPS.find((group) => group.id === activeGroup) ?? SETTINGS_GROUPS[0]
  );
  $effect(() => {
    systemThemeChoice = systemThemeSelected;
  });
  function previewTheme(id: string) {
    previewThemeId = id;
    onPreviewTheme(id);
  }
  function scrollThemeGallery(direction: -1 | 1) {
    if (!themeGalleryEl) return;
    // A page of cards; the 16px gap lines the next page up with the edge.
    themeGalleryEl.scrollBy({ left: direction * (themeGalleryEl.clientWidth + 16), behavior: "smooth" });
  }
  let themeGalleryAtStart = $state(true);
  let themeGalleryAtEnd = $state(false);
  function readThemeGalleryEnds() {
    if (!themeGalleryEl) return;
    const { scrollLeft, scrollWidth, clientWidth } = themeGalleryEl;
    themeGalleryAtStart = scrollLeft <= 4;
    themeGalleryAtEnd = scrollLeft >= scrollWidth - clientWidth - 4;
  }
  // Open the gallery on the theme in use, so a light or saved theme is not scrolled out of view.
  $effect(() => {
    const gallery = themeGalleryEl;
    if (!gallery || tab !== "appearance") return;
    const frame = requestAnimationFrame(() => {
      const picked = gallery.querySelector<HTMLElement>(".settings-theme-select.is-selected");
      const card = picked?.closest<HTMLElement>(".settings-theme-choice") ?? picked;
      if (card) {
        const box = gallery.getBoundingClientRect();
        const at = card.getBoundingClientRect();
        if (at.left < box.left - 1 || at.right > box.right + 1) {
          gallery.scrollTo({ left: gallery.scrollLeft + at.left - box.left, behavior: "instant" });
        }
      }
      readThemeGalleryEnds();
    });
    return () => cancelAnimationFrame(frame);
  });
  function selectBuiltinTheme(id: string) {
    systemThemeChoice = false;
    previewThemeId = null;
    updateSettings({ theme: id });
  }
  function formatKeybindParts(combo: string): string[] {
    if (combo === " " || combo?.endsWith("+ ")) combo = combo.slice(0, -1) + "Space";
    const raw = (combo || "").trim();
    if (!raw) return ["—"];
    return raw.split("+").map((part) => {
      const p = part.trim();
      const lower = p.toLowerCase();
      if (lower === "ctrl" || lower === "control") return "Ctrl";
      if (lower === "shift") return "Shift";
      if (lower === "alt") return "Alt";
      if (lower === "meta") return "Win";
      if (lower === "arrowright") return "→";
      if (lower === "arrowleft") return "←";
      if (lower === "arrowup") return "↑";
      if (lower === "arrowdown") return "↓";
      if (lower === "escape") return "Esc";
      if (lower === "space") return "Space";
      return p.length === 1 ? p.toUpperCase() : p;
    });
  }
  const currentGroupLabel = $derived.by(() => $_(currentGroup.labelKey));
  const currentTabMeta = $derived.by(
    () => {
      const item = currentGroup.items.find((entry) => entry.id === tab) ?? currentGroup.items[0];
      return {
        ...item,
        label: $_(item.labelKey),
        desc: $_(item.descKey),
      };
    }
  );
  function normalizeRuntimeSettingsTab(requestedTab: RuntimeSettingsTab | null): Tab | null {
    if (!requestedTab) return null;
    if (requestedTab.startsWith("reader-")) return "reader";
    if (requestedTab === "folders") return "categories";
    if (requestedTab === "sync-pair" || requestedTab === "sync-device") return "sync";
    return requestedTab as Tab;
  }
  function rememberPaneScroll() {
    if (!contentBodyEl || (tab === "reader" && readerPage !== "main")) return;
    paneScrollTop = { ...paneScrollTop, [tab]: contentBodyEl.scrollTop };
  }
  function restorePaneScroll(nextTab: Tab) {
    tick().then(() => contentBodyEl?.scrollTo({ top: paneScrollTop[nextTab] ?? 0 }));
  }
  function openTab(nextTab: Tab) {
    savedThemeMenu = undefined;
    syncDeviceMenu = undefined;
    syncJoinedMenu = undefined;
    syncForgetAskId = null;
    clearAsk = null;
    if (themeEditor) onCloseThemeEditor?.();
    if (nextTab === tab) return;
    if (tab === "sync" && syncDialog !== null) closeSyncDialog();
    rememberPaneScroll();
    visited[tab] = true;
    if (nextTab === "library" && !catsLoading && !pendingComicUpdates.size &&
      (!updateComicCategories.length || updateComicCategories.some((category) => !category.mangas))) {
      void loadCategories();
    }
    tab = nextTab;
    activeGroup = TAB_TO_GROUP[nextTab];
    selectOpen = null;
    restorePaneScroll(nextTab);
  }
  function shouldRenderPane(nextTab: Tab) {
    return tab === nextTab || visited[nextTab];
  }
  $effect(() => { activeGroup = TAB_TO_GROUP[tab]; });
  $effect(() => {
    const request = store.runtimeSettingsTab;
    const requestedTab = normalizeRuntimeSettingsTab(request);
    if (!requestedTab) return;
    openTab(requestedTab);
    if (request === "reader-novels" || request === "reader-books" || request === "reader-presets") {
      readerSubtab = request === "reader-books" ? "books" : "novels";
      openReaderPage(request === "reader-presets" ? "presets" : "main");
    }
    if (request === "sync-pair") openSyncDialog("pairing");
    if (request === "sync-device") void openFirstSyncDevice();
    setRuntimeSettingsTab(null);
  });
  $effect(() => {
    const profile = currentRuntimeProfileId;
    if (tab !== "sync" || syncDialog || !profile) return;
    void untrack(() => loadSyncDevices(profile));
  });
  // The joined row follows its worker live: connecting, synced, out of reach.
  $effect(() => {
    const profile = currentRuntimeProfileId;
    if (tab !== "sync" || !profile) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void listenSyncdReplicationState((snapshot) => {
      if (snapshot.localProfileId === profile) syncReplication = snapshot;
    }).then((unlisten) => (gone ? unlisten() : (stop = unlisten)), () => {});
    return () => {
      gone = true;
      stop?.();
    };
  });
  function openGroup(groupId: SettingsGroupId) {
    activeGroup = groupId;
    if (TAB_TO_GROUP[tab] !== groupId) openTab(DEFAULT_TAB_BY_GROUP[groupId]);
  }
  function handleLibraryDensitySliderInput(event: Event) {
    const nextIndex = Number((event.currentTarget as HTMLInputElement).value);
    updateSettings({ libraryPreferredGridColumns: libraryDensityOptionFromIndex(nextIndex) });
  }
  const logProfileId = $derived.by(() => currentRuntimeProfileId ?? persistedDefaultProfileId);
  let logTail = $state.raw<{ time: string; level: string; message: string }[]>([]);
  $effect(() => {
    if (tab !== "devtools") return;
    const profileId = logProfileId;
    let current = true;
    invoke<{ time: string; level: string; message: string }[]>("read_app_log_tail", { profileId })
      .then((lines) => { if (current) logTail = Array.isArray(lines) ? lines : []; })
      .catch(() => { if (current) logTail = []; });
    return () => { current = false; };
  });
  async function openAppLogs() {
    try {
      await invoke("open_app_logs", { profileId: logProfileId });
    } catch (error) {
      console.error("Failed to open app logs:", error);
      addToast({ kind: "error", title: translate("ui_couldnTOpenTheAppLogs") });
    }
  }
  function clearSettingsSearchHighlight() {
    if (!activeSettingsSearchHit) return;
    activeSettingsSearchHit.classList.remove("is-search-hit");
    activeSettingsSearchHit = null;
  }
  // The sidebar's finder. It reads the settings from the pages themselves when its field gets the focus:
  // the pages not opened yet are drawn hidden, and the reader's other tabs off screen for a moment.
  let finderEntries = $state.raw<FinderEntry[]>([]);
  const finderResults = $derived(settingsNavQuery.trim() ? findSettings(finderEntries, settingsNavQuery) : []);
  let finderRun = 0;
  onDestroy(() => { finderRun = -1; });
  // Drawing every page at once held the window right as the person started typing. The pages' names are there at
  // once, so a quick Enter still opens one, and their settings fill in one page per turn.
  async function indexSettings() {
    const run = ++finderRun;
    const nextTurn = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      return run === finderRun;
    };
    const pages = settingsNavGroups.flatMap((group) => group.items).map((item) => {
      const section = item.id as Tab;
      return [{
        id: section, section, page: "", label: item.label, hint: item.description,
        words: [...item.keywords, ...settingsSearchWords(section === "categories" ? "folders" : section, translate)],
      }] as FinderEntry[];
    });
    // A second visit to the field keeps the full list until the new one is as long.
    const publish = () => {
      const entries = pages.flat();
      if (entries.length >= finderEntries.length) finderEntries = entries;
    };
    publish();
    if (!await nextTurn()) return;
    for (const entries of pages) {
      const section = entries[0].section as Tab;
      if (section === "reader") {
        for (const rows of readReaderRows()) {
          entries.push(...rows);
          if (!await nextTurn()) return;
        }
      } else {
        visited[section] = true;
        await tick();
        const pane = getSettingsPaneElement(section);
        if (pane) entries.push(...readFinderRows(pane, section, entries[0].label));
        if (!await nextTurn()) return;
      }
      publish();
    }
    finderEntries = pages.flat();
  }
  function* readReaderRows(): Generator<FinderEntry[]> {
    const tabs = [
      ["comics", "manga", translate("library.sections.comics")],
      ["novels", "novel", translate("ui.novels")],
      ["books", "book", translate("common.books")],
    ] as const;
    const read = (place: string, name: string, draw: (target: HTMLElement) => Record<string, unknown>) => {
      const target = document.createElement("div");
      const component = draw(target);
      const rows = readFinderRows(target, "reader", name, place);
      void unmount(component);
      return rows;
    };
    for (const [reader, , name] of tabs) {
      yield read(reader, name, (target) =>
        mount(ReaderSettings, { target, props: { reader, tts: readTtsPreferences(), openPage: () => {} } }));
    }
    const controls = translate("settings_readerPane_controls");
    const known = new Set<string>();
    for (const [reader, kind] of tabs) {
      const rows = read(`controls:${reader}`, controls, (target) => mount(ReaderChromeSettings, { target, props: { kind } }))
        .filter((row) => !known.has(row.label));
      for (const row of rows) known.add(row.label);
      yield rows;
    }
  }
  async function openFinderResult(result: FinderResult) {
    openTab(result.section as Tab);
    if (result.section === "reader") {
      const [page, reader] = result.place?.startsWith("controls:") ? ["controls", result.place.slice(9)] : ["main", result.place];
      if (reader) readerSubtab = reader as typeof readerSubtab;
      if (readerPage !== page) openReaderPage(page as typeof readerPage);
    }
    if (!result.page) return;
    // Past the page's own scroll restore, which waits one tick.
    await tick();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const label = [...getSettingsPaneElement(result.section as Tab)?.querySelectorAll<HTMLElement>(FINDER_ROW_LABELS) ?? []]
      .find((element) => finderLabel(element) === result.label);
    if (!label) return;
    label.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "instant" : "smooth" });
    label.classList.remove("is-finder-hit");
    void label.offsetWidth;
    label.classList.add("is-finder-hit");
    label.addEventListener("animationend", () => label.classList.remove("is-finder-hit"), { once: true });
  }
  function normalizeSearchText(value: string | null | undefined) {
    return value?.replace(/\s+/g, " ").trim().toLowerCase() ?? "";
  }
  function getSettingsPaneElement(targetTab: Tab) {
    return document.querySelector(`.settings-pane[data-settings-pane="${targetTab}"]`) as HTMLElement | null;
  }
  function findSettingsSearchHit(targetTab: Tab, query: string) {
    const pane = getSettingsPaneElement(targetTab);
    if (!pane) return null;
    const candidates = Array.from(pane.querySelectorAll<HTMLElement>(SETTINGS_SEARCHABLE_SELECTOR));
    return candidates.find((candidate) => normalizeSearchText(candidate.textContent).includes(query)) ?? null;
  }
  const settingsSearchMatches = $derived.by(() => {
    const query = normalizeSearchText(settingsSearchQuery);
    if (!query) return [] as Array<{ tab: Tab; score: number }>;
    return (Object.keys(TAB_LABEL_KEYS) as Tab[])
      .map((candidate) => {
        const label = translate(TAB_LABEL_KEYS[candidate]);
        const description = translate(TAB_DESCRIPTION_KEYS[candidate]);
        const haystack = [
          label,
          description,
          SETTINGS_SEARCH_KEYWORDS[candidate].join(" "),
          TAB_TO_GROUP[candidate],
        ].join(" ");
        const normalizedHaystack = normalizeSearchText(haystack);
        const exactBoost = normalizedHaystack.includes(query) ? 10 : 0;
        const startsBoost = normalizeSearchText(label).startsWith(query) ? 8 : 0;
        const keywordBoost = SETTINGS_SEARCH_KEYWORDS[candidate].some((term) => normalizeSearchText(term).includes(query)) ? 4 : 0;
        return { tab: candidate, score: exactBoost + startsBoost + keywordBoost };
      })
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score);
  });
  function focusSettingsSearch() {
    settingsSearchInputEl?.focus();
    settingsSearchInputEl?.select();
  }
  function clearSettingsSearch() {
    settingsSearchQuery = "";
    settingsSearchAnnouncement = "";
    clearSettingsSearchHighlight();
    focusSettingsSearch();
  }
  function handleSettingsSearchFocusIn() {
    if (store.isSearchFocusRestoreInProgress) return;
    engageSearch();
  }
  function handleSettingsSearchFocusOut() {
    disengageSearch();
  }
  // Clearing data asks once on its own row; only one row asks at a time.
  let clearAsk = $state<"history" | "wipe" | "settings" | null>(null);

  function confirmClear(run: () => void) {
    clearAsk = null;
    run();
  }

  function resetAllSettingsToDefaults() {
    resetSettings();
    listeningKey = null;
    selectOpen = null;
    settingsSearchQuery = "";
    settingsSearchAnnouncement = translate("settings.search.resetAnnouncement");
    clearSettingsSearchHighlight();
    catMenu = undefined; catDeleteAsk = null;
    contentSourceRulesMode = "blocked";
    sourceSearch = "";
    pinEditing = false;
    authDraftOpen = false;
    socksAdvancedOpen = false;
    advStorageOpen = false;
    storageAdvancedSource = null;
    flareAdvancedOpen = false;
    flareInstanceChoice = null;
    backupError = null;
    backupSectionScrollKey = null;
    visited = {};
    paneScrollTop = { ...INITIAL_PANE_SCROLL_TOP };
    addToast({
      kind: "success",
      title: translate("settings.search.resetToastTitle"),
      body: translate("settings.search.resetToastBody"),
    });
  }
  function handleSettingsSearchInput() {
    if (settingsSearchQuery.trim()) return;
    settingsSearchAnnouncement = "";
    clearSettingsSearchHighlight();
  }
  function handleSettingsSearchKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !settingsSearchQuery.trim()) return;
    event.preventDefault();
    event.stopPropagation();
    clearSettingsSearch();
  }
  async function submitSettingsSearch(event: SubmitEvent) {
    event.preventDefault();
    const query = normalizeSearchText(settingsSearchQuery);
    clearSettingsSearchHighlight();
    if (!query) {
      settingsSearchAnnouncement = "";
      return;
    }
    const directMatch = findSettingsSearchHit(tab, query);
    const targetTab = directMatch
      ? tab
      : settingsSearchMatches[0]?.tab ?? null;
    if (!targetTab) {
      settingsSearchAnnouncement = translate("settings.search.noMatch", { query: settingsSearchQuery });
      return;
    }
    if (targetTab !== tab) openTab(targetTab);
    await tick();
    const hit = findSettingsSearchHit(targetTab, query);
    if (hit) {
      hit.classList.add("is-search-hit");
      activeSettingsSearchHit = hit;
      hit.scrollIntoView({ block: "center", behavior: "smooth" });
      settingsSearchAnnouncement = translate("settings.search.openedFor", { tab: translate(TAB_LABEL_KEYS[targetTab]), query: settingsSearchQuery });
      return;
    }
    contentBodyEl?.scrollTo({ top: 0, behavior: "smooth" });
    settingsSearchAnnouncement = translate("settings.search.opened", { tab: translate(TAB_LABEL_KEYS[targetTab]) });
  }
  $effect(() => {
    if (store.searchContext === "settings" && settingsSearchQuery !== store.searchQuery) {
      settingsSearchQuery = store.searchQuery;
      handleSettingsSearchInput();
    }
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const engaged = store.navPage === "settings"
      && store.searchOpen
      && store.searchContext === "settings";
    document.body.classList.toggle("epigraph-settings-search-engaged", engaged);
    return () => {
      document.body.classList.remove("epigraph-settings-search-engaged");
    };
  });
  async function getStorageRuntime() {
    return loadSettingsStorageRuntime();
  }
  let profileCreateLabel = $state("");
  let profileCreatePort = $state("");
  let profileCreateError: OperationFailure | null = $state(null);
  let profileCreateOpen = $state(false);
  let profileCreateButton: HTMLButtonElement | null = $state(null);
  let profileResetError: { id: LocalProfileId; failure: OperationFailure } | null = $state(null);
  let profileDataDeleteConfirmId: LocalProfileId | null = $state(null);
  let profileDataDeleteBusy: LocalProfileId | null = $state(null);
  const profileOptions = $derived.by(() => getAllLocalProfiles(store.settings.customLocalProfiles));

  function setDefaultLocalProfile(profileId: LocalProfileId) {
    const profile = getLocalProfileMeta(profileId, store.settings.customLocalProfiles);
    if (!profile) return;
    updateSettings({ defaultLocalProfileId: profile.id, serverUrl: profile.serverUrl });
  }

  /** Leaves Settings and walks through setup again; library, sources and settings stay as they are. */
  function redoFirstRun() {
    try { reopenFirstRun(localStorage, { cancellable: true }); } catch { return; }
    void mirrorFirstRunMarker({ profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl });
    setSettingsOpen(false);
    window.dispatchEvent(new Event(FIRST_RUN_REOPENED_EVENT));
  }

  function createLocalProfileFromSettings() {
    profileCreateError = null;
    try {
      const profile = createCustomLocalProfile(
        {
          label: profileCreateLabel,
          port: Number(profileCreatePort),
          fallbackLabel: translate("profiles_defaultLabel", { port: Number(profileCreatePort) }),
        },
        store.settings.customLocalProfiles,
      );
      const customLocalProfiles = [
        ...normalizeCustomLocalProfiles(store.settings.customLocalProfiles),
        profile,
      ];
      const meta = getLocalProfileMeta(profile.id, customLocalProfiles);
      updateSettings({
        customLocalProfiles,
        defaultLocalProfileId: profile.id,
        serverUrl: meta?.serverUrl ?? `http://127.0.0.1:${profile.port}`,
      });
      closeProfileCreate();
    } catch (error) {
      profileCreateError = error instanceof LocalProfileInputError
        ? operationFailure(null, error.code === "port-in-use" ? "profiles_portInUse" : "profiles_portOutOfRange")
        : operationFailure(error, "outcomes.failed");
    }
  }

  function closeProfileCreate() {
    profileCreateLabel = "";
    profileCreatePort = "";
    profileCreateError = null;
    profileCreateOpen = false;
    void tick().then(() => profileCreateButton?.focus());
  }

  // Enter submits and Esc only closes the form; Settings closes on Esc too.
  function onProfileCreateKey(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") {
      event.preventDefault();
      if (profileCreatePort.trim()) createLocalProfileFromSettings();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeProfileCreate();
    }
  }

  function askProfileReset(profileId: LocalProfileId) {
    profileResetError = null;
    profileDataDeleteConfirmId = profileId;
  }

  function deleteLocalProfileFromSettings(profileId: LocalProfileId) {
    const normalized = normalizeLocalProfileId(profileId);
    if (!normalized || isBuiltInLocalProfileId(normalized)) return;
    if (currentRuntimeProfileId === normalized) {
      profileCreateError = operationFailure(null, "outcomes.closeProfileFirst");
      return;
    }
    const customLocalProfiles = normalizeCustomLocalProfiles(store.settings.customLocalProfiles)
      .filter((profile) => profile.id !== normalized);
    const deletedDefault = persistedDefaultProfileId === normalized;
    const fallback = getLocalProfileMeta(DEFAULT_LOCAL_PROFILE_ID, customLocalProfiles);
    updateSettings({
      customLocalProfiles,
      ...(deletedDefault
        ? {
            defaultLocalProfileId: DEFAULT_LOCAL_PROFILE_ID,
            serverUrl: fallback?.serverUrl ?? "http://127.0.0.1:4567",
          }
        : {}),
    });
    profileCreateError = null;
    if (profileDataDeleteConfirmId === normalized) profileDataDeleteConfirmId = null;
  }

  async function resetLocalProfileDataFromSettings(profileId: LocalProfileId) {
    const normalized = normalizeLocalProfileId(profileId);
    if (!normalized || profileDataDeleteConfirmId !== normalized) return;

    profileDataDeleteBusy = normalized;
    profileResetError = null;
    try {
      await invoke<boolean>("reset_local_profile_data", { profileId: normalized });
      addToast({
        kind: "success",
        title: translate("ui_profileDataReset"),
        body: currentRuntimeProfileId === normalized
          ? translate("settings_profile_resetRestartHint")
          : translate("settings_profile_resetNextStartHint"),
      });
    } catch (error) {
      profileResetError = { id: normalized, failure: operationFailure(error, "outcomes.failed") };
    } finally {
      profileDataDeleteConfirmId = null;
      profileDataDeleteBusy = null;
    }
  }
  function close() { setSettingsOpen(false); }
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented || listeningKey || themeEditor || syncDialog || themeToDelete || (advStorageOpen && storageAdvancedSource === "backup")) return;
    if (selectOpen) {
      e.preventDefault();
      // The option that had the focus goes away with its list.
      document.activeElement?.closest(".select-wrap")?.querySelector<HTMLElement>("button")?.focus();
      selectOpen = null;
      return;
    }
    if (tab === "reader" && readerPage !== "main") {
      e.preventDefault();
      openReaderPage("main");
      return;
    }
    close();
  }
  $effect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  let listeningKey: keyof Keybinds | null = $state(null);
  let previewKeys = $state<readonly string[]>([]);
  const boundKeys = $derived(tab === "keybinds" ? [
    ...APP_SHORTCUT_ROWS.flatMap((row) => row.keys),
    ...Object.values(store.settings.keybinds).flatMap(formatKeybindParts),
  ] : []);
  let keybindNote = $state<{ key: keyof Keybinds; text: string; warn: boolean } | null>(null);
  function setKeybind(key: keyof Keybinds, bind: string) {
    const keys = formatKeybindParts(bind).join(" + ");
    if (isAppKeybind(bind)) {
      keybindNote = { key, text: translate("settings_keybind_reserved", { keys }), warn: true };
      return;
    }
    const { keybinds, swappedWith } = assignKeybind(store.settings.keybinds, key, bind);
    updateSettings({ keybinds });
    keybindNote = swappedWith
      ? { key, text: translate("settings_keybind_swapped", { keys, action: translate(KEYBIND_LABEL_KEYS[swappedWith]) }), warn: false }
      : null;
    previewKeys = formatKeybindParts(bind);
  }
  function startListen(key: keyof Keybinds) {
    keybindNote = null;
    listeningKey = listeningKey === key ? null : key;
  }
  function onKeyCapture(e: KeyboardEvent) {
    if (!listeningKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === "Escape") {
      listeningKey = null;
      return;
    }
    const bind = eventToKeybind(e);
    if (!bind) return;
    setKeybind(listeningKey, bind);
    listeningKey = null;
  }
  $effect(() => {
    if (tab === "keybinds" && listeningKey) {
      setKeybindRecording(true);
      window.addEventListener("keydown", onKeyCapture, true);
      return () => {
        setKeybindRecording(false);
        window.removeEventListener("keydown", onKeyCapture, true);
      };
    }
  });
  interface DownloadedWorkUsage { source: string; title: string; bytes: number; chapters: number; }
  interface StorageInfo { manga_bytes: number; total_bytes: number; free_bytes: number; path: string; largest_downloads?: DownloadedWorkUsage[]; }
  let storageAttempted = $state(false);
  const largestDownloads = $derived.by(() => {
    const byTitle = new Map<string, typeof store.libraryMangaSnapshot>();
    for (const manga of store.libraryMangaSnapshot) {
      const title = storageNameKey(manga.title);
      const entries = byTitle.get(title) ?? [];
      entries.push(manga);
      byTitle.set(title, entries);
    }
    return (storageInfo?.largest_downloads ?? []).map((work) => {
      const candidates = byTitle.get(storageNameKey(work.title)) ?? [];
      const source = storageNameKey(work.source);
      const manga = candidates.find((entry) => [entry.source?.displayName, entry.source?.name]
        .some((name) => name && storageNameKey(name) === source));
      return { ...work, manga };
    });
  });

  function storageNameKey(value: string) {
    return value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  }

  function openDownloadsFromStorage() {
    setSettingsOpen(false);
    setNavPage("downloads");
  }
  let storageInfo: StorageInfo | null = $state(null);
  let keepReachable = $state(false);
  // Busy until the stored value is read, so a click cannot be overwritten by the late read.
  let keepReachableSaving = $state(true);
  let keepReachableError = $state(false);
  onMount(() => {
    void loadKeepReachable()
      .then((value) => {
        keepReachable = value;
      })
      .finally(() => {
        keepReachableSaving = false;
      });
  });

  async function toggleKeepReachable() {
    if (keepReachableSaving) return;
    const next = !keepReachable;
    keepReachable = next;
    keepReachableSaving = true;
    keepReachableError = false;
    try {
      await saveKeepReachable(next);
    } catch (error) {
      console.warn("Keep-reachable preference failed:", error);
      keepReachable = !next;
      keepReachableError = true;
    } finally {
      keepReachableSaving = false;
    }
  }
  let storageLoading = $state(false);
  let storageError: OperationFailure | null = $state(null);
  let clearing = $state(false);
  let cleared  = $state(false);

  // Ã¢â€â‚¬Ã¢â€â‚¬ External server detection Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  // A server is "external" if its URL doesn't point to localhost Ã¢â‚¬â€ in that case we
  // cannot invoke Tauri commands against its filesystem (path validation, disk usage,
  // migration). We can still read the server's paths via GraphQL, but we must never
  // overwrite the server's download directory config without the user explicitly asking.
  const currentRuntimeServerUrl = $derived.by(() => getEffectiveServerUrl());
  const currentRuntimeProfileId = $derived.by(
    () => getLocalProfileMeta(normalizeLocalProfileId(store.runtimeResolvedLocalProfileId), store.settings.customLocalProfiles)?.id ?? null
  );
  const persistedDefaultProfileId = $derived.by(
    () => getLocalProfileMeta(normalizeLocalProfileId(store.settings.defaultLocalProfileId), store.settings.customLocalProfiles)?.id ?? DEFAULT_LOCAL_PROFILE_ID
  );
  const profileName = (label: string | null | undefined) => localProfileDisplayName(label, $_);
  const currentProfileMeta = $derived.by(() => store.runtimeResolvedLocalProfileMeta);
  const nextLaunchProfileMeta = $derived.by(() => getLocalProfileMeta(persistedDefaultProfileId, store.settings.customLocalProfiles));
  const currentSessionProfileLabel = $derived.by(() => {
    const label = currentProfileMeta?.label ?? store.runtimeServerLabel?.trim().toUpperCase();
    return label && label.length ? label : "CUSTOM";
  });
  const currentSessionProfileSummary = $derived.by(
    () => store.runtimeIsOverrideSession
      ? $_("settings.general.profiles.launchOverride", { profile: profileName(currentSessionProfileLabel) })
      : profileName(currentSessionProfileLabel)
  );
  const nextLaunchProfileSummary = $derived.by(
    () => profileName(nextLaunchProfileMeta?.label ?? currentSessionProfileLabel)
  );
  const otherLocalProfileId = $derived.by(
    () => resolveOtherLocalProfileId(currentRuntimeProfileId)
  );
  const otherLocalProfileMeta = $derived.by(
    () => getLocalProfileMeta(otherLocalProfileId)
  );
  const backupExecutionBlockedReason = $derived.by(
    () => executionBlockedReasonForProfile(currentRuntimeProfileId)
  );
  const isExternalServer = $derived.by(() => {
    const url = currentRuntimeServerUrl.toLowerCase().trim();
    try {
      const host = new URL(url).hostname;
      return host !== "localhost" && host !== "127.0.0.1" && host !== "::1";
    } catch { return false; }
  });
  const serverUrlManagedByProfile = $derived.by(() => Boolean(currentProfileMeta));

  // Ã¢â€â‚¬Ã¢â€â‚¬ Download path editing Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  let downloadsPathInput    = $state(store.settings.serverDownloadsPath ?? "");
  let localSourcePathInput  = $state(store.settings.serverLocalSourcePath ?? "");
  let pathsSaving           = $state(false);
  let pathsError: OperationFailure | null = $state(null);
  let pathsFieldError: { dl?: OperationFailure; loc?: OperationFailure } = $state({});
  let pathsSaved            = $state(false);

  // The actual resolved default path from Rust Ã¢â‚¬â€ shown as placeholder + scanned when dl path is empty.
  // Only meaningful for local servers Ã¢â‚¬â€ Tauri can't stat a remote filesystem.
  // Re-fetches reactively when the server URL changes (e.g. user switches to local).
  let defaultDownloadsPath  = $state("");
  $effect(() => {
    if (!isExternalServer) {
      invoke<string>("get_default_downloads_path", { profileId: currentRuntimeProfileId }).then(p => { defaultDownloadsPath = p; });
    } else {
      defaultDownloadsPath = "";
    }
  });

  // The last confirmed server paths Ã¢â‚¬â€ used to detect a change requiring migration
  let confirmedDownloadsPath   = $state(store.settings.serverDownloadsPath ?? "");
  let confirmedLocalSourcePath = $state(store.settings.serverLocalSourcePath ?? "");

  // Ã¢â€â‚¬Ã¢â€â‚¬ Migration state Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  type ServerPaths = { downloadsPath: string | null; localSourcePath: string | null };
  type PathTarget = { url: string; profileId: string | null };
  type DownloadsMove = PathTarget & { from: string; to: string; path: string };
  let pathsReadTarget: PathTarget | null = $state(null);
  let pathChangeVersion = 0;
  let pathsRead = $derived(pathsReadTarget !== null && samePathTarget(pathsReadTarget));
  let pendingDownloadsMove: DownloadsMove | null = $state(null);
  let migrateProgress: { done: number; total: number; current: string } | null = $state(null);
  let migrateError: OperationFailure | null = $state(null);

  // Ã¢â€â‚¬Ã¢â€â‚¬ Extra scan directories (local-only, stored in app settings) Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  let extraScanDirs: string[]   = $state([...(store.settings.extraScanDirs ?? [])]);
  let newScanDir                = $state("");
  let multiStorageInfos: (StorageInfo & { label: string })[] = $state([]);
  type StorageAdvancedSource = "limit" | "paths" | "backup" | "advanced";
  let advStorageOpen            = $state(false);
  let storageAdvancedSource     = $state<StorageAdvancedSource | null>(null);
  function toggleStorageAdvanced(source: StorageAdvancedSource) {
    if (advStorageOpen && storageAdvancedSource === source) {
      advStorageOpen = false;
      storageAdvancedSource = null;
      return;
    }
    advStorageOpen = true;
    storageAdvancedSource = source;
  }
  function openStorageAdvanced() {
    toggleStorageAdvanced("advanced");
  }
  function openStorageLimit() {
    toggleStorageAdvanced("limit");
  }
  function openStoragePaths() {
    toggleStorageAdvanced("paths");
  }
  let backupViewMode = $state<"create" | "restore" | null>(null);
  let backupRestorePage = $state<"main" | "sources" | "confirm">("main");
  function openStorageBackupPanel() {
    backupViewMode = "create";
    advStorageOpen = true;
    storageAdvancedSource = "backup";
  }
  function openStorageRestore() {
    backupViewMode = "restore";
    advStorageOpen = true;
    storageAdvancedSource = "backup";
    // The row already says "Choose file", so it asks for one right away.
    if (!backupSelectedFileLabel) void triggerBackupImport();
  }
  function closeStorageBackupPanel() {
    if (!backupRestoring && backupRestoreResults) resetBackupImportState();
    backupViewMode = null;
    advStorageOpen = false;
    storageAdvancedSource = null;
    backupRestorePage = "main";
  }
  const storageLimitBytes = $derived.by(() =>
    store.settings.storageLimitGb === null ? null : store.settings.storageLimitGb * 1024 ** 3
  );
  // A failure the reading server causes by not answering reads as "away", not as a broken setting.
  const serverAway = (failure: OperationFailure | null) => !!failure && isTransientSuwayomiError(failure.cause);
  // The usage headline speaks only once a scan finished: a failed or running one has no number to give.
  const storageHeadlineShown = $derived(
    !storageError && !isExternalServer && !(storageLoading && !storageInfo && multiStorageInfos.length === 0),
  );
  const storageUsageSummary = $derived.by(() => {
    const infos = multiStorageInfos.length > 0
      ? multiStorageInfos
      : storageInfo
        ? [{ ...storageInfo, label: translate("shell_navigation_downloads") }]
        : [];

    if (infos.length === 0) {
      return {
        usedBytes: 0,
        capBytes: 0,
        pct: 0,
        usageLabel: "No storage path configured.",
        pathLabel: null as string | null,
        freeLabel: null as string | null,
      };
    }

    const usedBytes = infos.reduce((sum, info) => sum + (Number(info.manga_bytes) || 0), 0);
    const capBytes = infos.reduce((sum, info) => {
      const available = (Number(info.manga_bytes) || 0) + (Number(info.free_bytes) || 0);
      return sum + (storageLimitBytes === null ? available : Math.min(storageLimitBytes, available));
    }, 0);
    const freeBytes = infos.reduce((sum, info) => sum + (Number(info.free_bytes) || 0), 0);
    return {
      usedBytes,
      capBytes,
      pct: capBytes > 0 ? Math.min(100, (usedBytes / capBytes) * 100) : 0,
      usageLabel: capBytes > 0 ? `${fmtBytes(usedBytes)} / ${fmtBytes(capBytes)}` : fmtBytes(usedBytes),
      pathLabel: infos[0]?.path ?? null,
      freeLabel: freeBytes > 0 ? $_("settings_storage_freeSpace", { size: fmtBytes(freeBytes) }) : null,
    };
  });

  // The usage bar names what each scanned folder holds: the downloads folder keeps chapters, the local source keeps books.
  const storageSegments = $derived.by(() => {
    const tones = ["dl", "books", "cache", "backups"];
    return multiStorageInfos.map((info, index) => {
      const isLocal = info.label === translate("ui_localSource");
      const isDownloads = index === 0 && !isLocal;
      return {
        key: `${index}:${info.label}`,
        label: isDownloads ? translate("settings_storage_downloadedChapters") : isLocal ? translate("settings_storage_books") : info.label,
        bytes: Number(info.manga_bytes) || 0,
        tone: isDownloads ? "dl" : isLocal ? "books" : tones[Math.min(index, tones.length - 1)],
      };
    }).filter((segment) => segment.bytes > 0);
  });

  // Suwayomi owns these three. A choice made here is also kept by the app, which sends it again to the
  // next server it connects to; until then the rows show the server's own value.
  let serverSettings = $state.raw<SuwayomiSettingsSnapshot | null>(null);
  function serverValue<K extends SuwayomiSettingKey>(key: K) {
    const read = serverSettings?.[key];
    return read?.status === "available" ? (read.value as Extract<SuwayomiSettingsSnapshot[K], { status: "available" }>["value"]) : undefined;
  }
  const saveAsCbz = $derived(store.settings.saveChaptersAsCbz ?? serverValue("saveChaptersAsCbz") ?? true);
  const downloadNewChapters = $derived.by((): "never" | "always" => {
    const chosen = store.settings.downloadNewChapters;
    // "wifi" is an old choice that never did anything.
    if (chosen === "never" || chosen === "always") return chosen;
    return serverValue("downloadNewChapters") ? "always" : "never";
  });
  const BACKUP_DAYS = { off: 0, daily: 1, weekly: 7 } as const;
  const backupDays = $derived(
    store.settings.autoBackupSchedule ? BACKUP_DAYS[store.settings.autoBackupSchedule] : serverValue("autoBackupSchedule") ?? 1,
  );

  function backupDaysLabel(days: number): string {
    if (days === 0) return $_("common_off");
    if (days === 1) return $_("settings_storagePane_daily");
    if (days === 7) return $_("settings_storagePane_weekly");
    return $_("settings_storagePane_everyDays", { days });
  }

  /* Read from and written to the server only; an older server without the field hides the row. */
  let downloadsAtOnce = $state<number | null>(null);
  const downloadsAtOnceOptions = $derived(
    [...new Set([1, 2, 3, 4, 6, 8, 12, 20, ...(downloadsAtOnce === null ? [] : [downloadsAtOnce])])].sort((a, b) => a - b),
  );
  function saveDownloadsAtOnce(value: number) {
    const previous = downloadsAtOnce;
    downloadsAtOnce = value;
    void writeDownloadsAtOnce(gql, value).then((saved) => { downloadsAtOnce = saved; }, () => { downloadsAtOnce = previous; });
  }

  function saveServerSetting<K extends SuwayomiSettingKey>(key: K, value: SuwayomiSettingValues[K]) {
    updateSettings({ [key]: value } as Partial<Settings>);
    void writeSuwayomiSetting(gql, key, value).catch(() => {});
  }

  const downloadAhead = $derived(store.settings.downloadWhileReading ?? "off");
  const deleteAfterReading = $derived<DeleteAfterReading>(store.settings.deleteChaptersAfterReading ?? "never");
  const DELETE_AFTER_KEYS: Record<DeleteAfterReading, string> = {
    never: "settings_storagePane_never",
    immediately: "settings_storagePane_immediately",
    "7d": "settings_storagePane_after7",
    "30d": "settings_storagePane_after30",
  };

  let gpuSettingSupported = $state(false);
  onMount(() => {
    void isGpuAccelerationSettingSupported().then((supported) => { gpuSettingSupported = supported; }).catch(() => {});
  });
  function toggleGpuAcceleration() {
    const next = !store.settings.gpuAcceleration;
    updateSettings({ gpuAcceleration: next });
    void setGpuAccelerationSetting(next).catch(() => {});
  }

  async function fetchStorage(confirmedPaths?: ServerPaths) {
    void readSuwayomiSettings(gql).then((values) => { serverSettings = values; });
    void readDownloadsAtOnce(gql).then((read) => { downloadsAtOnce = read.status === "available" ? read.value : null; });
    storageAttempted = true;
    storageLoading = true; storageError = null;
    try {
      // Always pull the current paths from the server via GQL Ã¢â‚¬â€ works for local and external.
      const target = pathTarget();
      const version = pathChangeVersion;
      const current = confirmedPaths ?? (await gql<{ settings: ServerPaths }>(GET_DOWNLOADS_PATH)).settings;
      if (!samePathTarget(target) || version !== pathChangeVersion ||
          (!confirmedPaths && (pathsSaving || pendingDownloadsMove))) return;
      const dl = current.downloadsPath ?? "";
      const loc = current.localSourcePath ?? "";

      downloadsPathInput = pendingDownloadsMove?.path ?? dl;
      localSourcePathInput = loc;
      confirmedDownloadsPath = dl;
      confirmedLocalSourcePath = loc;
      pathsReadTarget = target;
      updateSettings({ serverDownloadsPath: dl, serverLocalSourcePath: loc });

      // Disk usage scanning uses Tauri invoke Ã¢â‚¬â€ only possible when the server is local.
      // For external servers we display the paths pulled above but skip the filesystem scan.
      if (isExternalServer) {
        multiStorageInfos = []; storageInfo = null; return;
      }

      // When dl is empty the server uses the default path Ã¢â‚¬â€ scan that instead
      const effectiveDl = dl || defaultDownloadsPath ||
        await invoke<string>("get_default_downloads_path", { profileId: currentRuntimeProfileId });

      const dirsToScan: { path: string; label: string }[] = [];
      if (effectiveDl) dirsToScan.push({ path: effectiveDl, label: dl ? translate("shell_navigation_downloads") : translate("ui_downloadsDefault") });
      if (loc && loc !== effectiveDl) dirsToScan.push({ path: loc, label: translate("ui_localSource") });
      for (const p of extraScanDirs) {
        if (p && !dirsToScan.find(d => d.path === p)) dirsToScan.push({ path: p, label: p });
      }

      if (dirsToScan.length === 0) {
        multiStorageInfos = []; storageInfo = null; return;
      }

      const results = await Promise.allSettled(
        dirsToScan.map(d =>
          invoke<StorageInfo>("get_storage_info", { downloadsPath: d.path, profileId: currentRuntimeProfileId })
            .then(info => ({ ...info, label: d.label }))
        )
      );

      multiStorageInfos = results
        .filter((r): r is PromiseFulfilledResult<StorageInfo & { label: string }> => r.status === "fulfilled")
        .map(r => r.value);
      const downloadsResult = results[0];
      storageInfo = effectiveDl && downloadsResult?.status === "fulfilled" ? downloadsResult.value : null;
      if (results.length && !multiStorageInfos.length) {
        throw results[0]?.status === "rejected" ? results[0].reason : new Error("Unable to scan storage.");
      }
    } catch (e: any) {
      storageError = operationFailure(e, "outcomes.failed");
    } finally {
      storageLoading = false;
    }
  }

  /** Validate a path exists on disk. Returns a presentation error or null.
   *  Only runs for local servers Ã¢â‚¬â€ we can't stat a remote filesystem via Tauri. */
  async function validatePath(path: string): Promise<OperationFailure | null> {
    if (!path.trim()) return null; // empty = use default, always valid
    if (isExternalServer) return null; // can't check remote paths locally
    try {
      const exists = await invoke<boolean>("check_path_exists", { path: path.trim() });
      return exists ? null : operationFailure(null, "outcomes.missingDirectory");
    } catch {
      return operationFailure(null, "outcomes.pathCheckFailed");
    }
  }

  /** Create a directory on disk via Tauri. Only valid for local servers. */
  async function createDirectory(path: string): Promise<void> {
    if (isExternalServer) throw new Error("Cannot create directories on an external server");
    await invoke("create_directory", { path });
  }

  function pathTarget(): PathTarget {
    return { url: currentRuntimeServerUrl, profileId: currentRuntimeProfileId };
  }

  function samePathTarget(target: PathTarget): boolean {
    return target.url === currentRuntimeServerUrl && target.profileId === currentRuntimeProfileId;
  }

  function copyFailure(error: unknown, fallback: string) {
    const detail = error instanceof Error ? error.message : String(error);
    const conflict = "DOWNLOADS_MOVE_CONFLICT: ";
    if (detail.startsWith(conflict)) {
      return operationFailure(error, "settings_inline_migrationConflict", { path: detail.slice(conflict.length) });
    }
    return operationFailure(error, fallback);
  }

  function clearDownloadsMove() {
    pendingDownloadsMove = null;
    migrateError = null;
    migrateProgress = null;
  }

  function cancelDownloadsMove() {
    downloadsPathInput = confirmedDownloadsPath;
    clearDownloadsMove();
  }

  async function reportPathsSaved(current: ServerPaths) {
    pathsSaved = true;
    setTimeout(() => pathsSaved = false, 2000);
    await fetchStorage(current);
  }

  async function commitDownloadsPath(path: string, target: PathTarget) {
    if (!samePathTarget(target)) throw "PROFILE_CHANGED";
    try {
      await gql(SET_DOWNLOADS_PATH, { path });
      if (!samePathTarget(target)) throw "PROFILE_CHANGED";
      const { settings } = await gql<{ settings: ServerPaths }>(GET_DOWNLOADS_PATH);
      if (!samePathTarget(target) || (settings?.downloadsPath === null ? "" : settings?.downloadsPath) !== path) {
        throw new Error("Downloads path not confirmed");
      }
      clearDownloadsMove();
      await reportPathsSaved(settings);
    } catch (error) {
      // A lost response is not proof the server rejected the setting. Do not guess or
      // issue another mutation; keep displaying the last verified path until refreshed.
      pathsReadTarget = null;
      clearDownloadsMove();
      pathsError = operationFailure(error, "settings_inline_migrationSaveUnconfirmed");
    }
  }

  async function refreshStoragePaths() {
    if (pathsSaving) return;
    clearDownloadsMove();
    await fetchStorage();
    if (pathsRead) pathsError = null;
  }

  async function savePaths(kind: "downloads" | "local") {
    if (pathsSaving || !pathsRead) return;
    const target = pathTarget();
    const path = (kind === "downloads" ? downloadsPathInput : localSourcePathInput).trim();
    pathsSaving = true;
    pathChangeVersion += 1;
    pathsSaved = false;
    pathsError = null;
    pathsFieldError = {};
    if (kind === "downloads") clearDownloadsMove();

    try {
      const error = await validatePath(path);
      if (error) {
        pathsFieldError = kind === "downloads" ? { dl: error } : { loc: error };
        return;
      }
      if (!samePathTarget(target)) throw "PROFILE_CHANGED";

      if (kind === "local") {
        if (path) await gql(SET_LOCAL_SOURCE_PATH, { path });
        const { settings } = await gql<{ settings: ServerPaths }>(GET_DOWNLOADS_PATH);
        if (!samePathTarget(target)) throw "PROFILE_CHANGED";
        await reportPathsSaved(settings);
        return;
      }

      if (path === confirmedDownloadsPath) return;
      if (!isExternalServer) {
        const defaultPath = confirmedDownloadsPath && path ? "" :
          await invoke<string>("get_default_downloads_path", { profileId: target.profileId });
        const from = confirmedDownloadsPath || defaultPath;
        const to = path || defaultPath;
        if (!from || !to || !samePathTarget(target)) {
          pathsFieldError = { dl: operationFailure(null, "outcomes.pathCheckFailed") };
          return;
        }
        if (from !== to) {
          try {
            await invoke("check_downloads_move", { src: from, dst: to });
          } catch (error) {
            pathsFieldError = { dl: copyFailure(error, "outcomes.pathCheckFailed") };
            return;
          }
          if (!samePathTarget(target)) throw "PROFILE_CHANGED";
          pendingDownloadsMove = { ...target, from, to, path };
          return;
        }
      }
      await commitDownloadsPath(path, target);
    } catch (error) {
      pathsError = operationFailure(error, "settings.storage.pathSaveError");
    } finally {
      pathsSaving = false;
    }
  }

  async function browseSettingsPath(kind: "downloads" | "local") {
    if (isExternalServer || pathsSaving || !pathsRead) return;
    const target = pathTarget();
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath:
        kind === "downloads"
          ? (downloadsPathInput.trim() || defaultDownloadsPath || undefined)
          : (localSourcePathInput.trim() || undefined),
    });
    if (pathsSaving || !samePathTarget(target) || typeof selected !== "string" || !selected.trim()) return;
    if (kind === "downloads") {
      downloadsPathInput = selected;
    } else {
      localSourcePathInput = selected;
    }
    await savePaths(kind);
    // Open the editor when the picker needs attention or offers to copy files.
    if (pathsFieldError.dl || pathsFieldError.loc || pathsError || pendingDownloadsMove) {
      advStorageOpen = true;
      storageAdvancedSource = "paths";
    }
  }

  async function applyDownloadsMove(copy: boolean) {
    const move = pendingDownloadsMove;
    if (!move || pathsSaving || !pathsRead) return;
    pathsSaving = true;
    pathChangeVersion += 1;
    migrateError = null;
    try {
      if (!samePathTarget(move)) throw "PROFILE_CHANGED";
      if (copy) {
        migrateProgress = { done: 0, total: 0, current: "" };
        void setMigrationPresence(true, store.settings, "settings");
        try {
          const unlisten = await listen<{ done: number; total: number; current: string }>(
            "migrate_progress",
            (e) => { migrateProgress = e.payload; }
          );
          try {
            if (!samePathTarget(move)) throw "PROFILE_CHANGED";
            await invoke("migrate_downloads", { src: move.from, dst: move.to });
          } finally {
            unlisten();
          }
        } catch (error) {
          migrateError = copyFailure(error, "settings_inline_pathMigrationFailed");
          return;
        } finally {
          void setMigrationPresence(false, store.settings, "settings");
          migrateProgress = null;
        }
      }
      // Copying does not commit anything. Only save after a successful copy or
      // a separate, explicit choice to use the folder without copying.
      await commitDownloadsPath(move.path, move);
    } catch (error) {
      migrateError = operationFailure(error, "settings.storage.pathSaveError");
    } finally {
      pathsSaving = false;
    }
  }

  function addExtraScanDir() {
    const dir = newScanDir.trim();
    if (!dir || extraScanDirs.includes(dir)) return;
    extraScanDirs = [...extraScanDirs, dir];
    updateSettings({ extraScanDirs });
    newScanDir = "";
    fetchStorage();
  }

  function removeExtraScanDir(path: string) {
    extraScanDirs = extraScanDirs.filter(d => d !== path);
    updateSettings({ extraScanDirs });
    fetchStorage();
  }
  $effect(() => { if (tab === "storage" && !storageAttempted) void fetchStorage(); });
  function handleClearCache() {
    clearing = true;
    caches.keys().then((names) => Promise.all(names.map((n) => caches.delete(n)))).catch(() => {})
      .finally(() => { clearing = false; cleared = true; setTimeout(() => cleared = false, 2500); fetchStorage(); });
  }
  const restoreWorkflows = new Map<string, ReturnType<typeof createProductionRestoreWorkflow>>();
  let activeRestoreWorkflow = $state<ReturnType<typeof createProductionRestoreWorkflow> | null>(null);
  let restoreCancellationRequested = $state(false);
  onDestroy(() => { activeRestoreWorkflow?.detach(); });
  function cancelRestore() {
    activeRestoreWorkflow?.requestCancel();
    restoreCancellationRequested = true;
  }
  let backupFileInput = $state<HTMLInputElement | undefined>(undefined);
  let backupExporting = $state(false);
  let backupValidating = $state(false);
  let backupRestoring = $state(false);
  let backupError: OperationFailure | null = $state(null);
  let backupSelectedFile: File | null = $state(null);
  let backupParsed: ParsedBackup | null = $state(null);
  let backupAnalysis: ReconciliationAnalysis | null = $state(null);
  // Replacements the dependency list found after the file was opened.
  let backupSuggestions = $state.raw<ReconciliationClusterResult[]>([]);
  let backupRestoreId: string | null = $state(null);
  let backupInstalls = $state.raw<RestoreInstallProgress | null>(null);
  let backupAvailableExtensions = $state<AvailableExtensionEntry[]>([]);
  let backupInventory = $state<SourceInventoryEntry[]>([]);
  let backupReviewSelections = $state<Record<string, NativeSourceRestoreChoice>>({});
  let backupSelectedFilePath: string | null = $state(null);
  let backupImportKind = $state<BackupImportKind | null>(null);
  let backupUnifiedIncludeManga = $state(true);
  let backupUnifiedIncludeBooks = $state(true);
  let backupUnifiedIncludeNovels = $state(true);
  let backupUnifiedIncludeApp = $state(true);
  let backupBooksOnlyMetadataOnly = $state(false);
  let backupMangaNativeFormat = $state(false);
  // One list of what to include; the Mihon .tachibk format only fits when comics are all there is.
  const backupOnlyMangaSelected = $derived(backupUnifiedIncludeManga && !backupUnifiedIncludeBooks && !backupUnifiedIncludeNovels && !backupUnifiedIncludeApp);
  const backupNothingSelected = $derived(!backupUnifiedIncludeManga && !backupUnifiedIncludeBooks && !backupUnifiedIncludeNovels && !backupUnifiedIncludeApp);
  const backupExportDisabled = $derived(backupExporting || backupValidating || backupRestoring || backupNothingSelected);
  const backupExportMode = $derived<BackupExportMode>(backupOnlyMangaSelected && backupMangaNativeFormat ? "manga" : "unified");
  let backupUnifiedPlan = $state<EpigraphRestorePlan | null>(null);
  let backupUnifiedSelection = $state<BackupExecutionSelection>({});
  let backupRestoreTargetMode = $state<RestoreTargetMode>("current-profile");
  let backupRestoreCurrentProfileConfirmed = $state(false);
  let backupRestoreHandoffSession = $state(false);
  let backupRestoreSourceProfileId = $state<LocalProfileId | null>(null);
  let backupRestoreResults = $state<Array<{ kind: string; status: "success" | "warning" | "failed" | "skipped"; outcome: string; warnings: string[]; summary: string; detail?: string | null }> | null>(null);
  let backupLaunchIntentKey = $state<string | null>(null);
  let backupAuditPlanKey = $state<string | null>(null);
  let backupLastLegacyAnalysisPath: string | null = $state(null);
  let backupDependencyPreview = $state<BackupDependencyPreview | null>(null);
  let backupDependenciesConfirmed = $state(false);
  // The file as First Run reads it: one inspection feeds the counts, the dependency list and the restore.
  let backupInspectedEntry = $state<BackupWorkflowFile | null>(null);
  const backupRestoredFraction = $derived(backupInspectedEntry?.restoreProgress ?? 0);
  const backupRestorePercent = $derived(Math.round(restoreStageProgress(backupInstalls, backupRestoredFraction) * 100));
  let backupDependencies = $state<ReturnType<typeof FirstRunDependencies>>();
  // What that list shows once checked against what is installed; null while it checks.
  let backupDependencyCounts = $state<{ repositories: number; extensions: number } | null>(null);

  const backupReadiness = $derived.by<RestoreReadinessSummary | null>(() =>
    backupAnalysis
      ? buildRestoreReadiness(withSuggestions(backupAnalysis, backupSuggestions), backupReviewSelections, backupInventory, backupAvailableExtensions)
      : null,
  );
  const backupRestoreBlocked = $derived(
    !backupSelectedFile
      || !backupParsed
      || !backupAnalysis
      || !!backupReadiness?.blocksRestore
      || backupValidating
      || backupRestoring,
  );
  const backupCanUseOtherProfileTarget = $derived.by(
    () => currentProfileSupportsOtherLocalTarget(currentRuntimeProfileId) && !backupRestoreHandoffSession
  );
  const backupExecutablePayloadKinds = $derived.by(
    () => backupUnifiedPlan ? selectedExecutablePayloadKinds(backupUnifiedPlan, backupUnifiedSelection) : []
  );
  const backupHasExecutableSelection = $derived.by(
    () => backupUnifiedPlan ? hasAnyExecutableSelection(backupUnifiedPlan, backupUnifiedSelection) : false
  );
  const backupCurrentTargetSummary = $derived.by(
    () => backupRestoreTargetMode === "current-profile"
      ? profileName(currentProfileMeta?.label ?? currentSessionProfileLabel)
      : otherLocalProfileMeta
        ? profileName(otherLocalProfileMeta.label)
        : $_("settings_inline_otherLocalProfile")
  );
  const backupCurrentProfileGateRequired = $derived.by(
    () => backupRestoreTargetMode === "current-profile" && !backupRestoreHandoffSession
  );
  const backupSelectedFileLabel = $derived.by(
    () => backupSelectedFile?.name ?? backupPathLabel(backupSelectedFilePath)
  );
  const backupUnifiedBlockedCount = $derived.by(
    () => backupUnifiedPlan?.payloads.filter((payload) => payload.status === "blocked").length ?? 0
  );
  const backupUnifiedUnsupportedCount = $derived.by(
    () => backupUnifiedPlan?.payloads.filter((payload) => payload.status === "unsupported").length ?? 0
  );
  const backupUnifiedWarningCount = $derived.by(
    () => backupUnifiedPlan?.payloads.filter((payload) => payload.status === "warning-only").length ?? 0
  );
  const backupResolvedExecutionBlockedReason = $derived.by(
    () => backupUnifiedPlan?.executionBlockedReason ?? backupExecutionBlockedReason
  );
  const backupDependencyConfirmationRequired = $derived.by(() => {
    const preview = backupDependencyPreview as BackupDependencyPreview | null;
    return preview?.requiresConfirmation === true && !backupDependenciesConfirmed;
  });
  function computeBackupRestoreDisabled(ignoreConfirmations: boolean): boolean {
    if (backupResolvedExecutionBlockedReason) return true;
    if (!ignoreConfirmations && backupCurrentProfileGateRequired && !backupRestoreCurrentProfileConfirmed) return true;
    if (!ignoreConfirmations && backupRestoreTargetMode === "current-profile" && backupDependencyConfirmationRequired) return true;
    if (backupRestoreTargetMode === "other-local-profile") {
      return !backupSelectedFilePath || !backupCanUseOtherProfileTarget || backupRestoring || backupValidating;
    }
    if (backupImportKind === "epigraph") {
      return !backupUnifiedPlan || !backupHasExecutableSelection || backupRestoring || backupValidating;
    }
    if (backupImportKind === "novels-lnreader") {
      return (!backupSelectedFilePath && !backupSelectedFile) || backupRestoring || backupValidating;
    }
    return backupRestoreBlocked;
  }
  const backupExecuteDisabled = $derived(computeBackupRestoreDisabled(false));
  const backupStartDisabled = $derived(computeBackupRestoreDisabled(true));

  function backupPathLabel(path: string | null | undefined): string | null {
    const trimmed = typeof path === "string" ? path.trim() : "";
    if (!trimmed) return null;
    return trimmed.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? trimmed;
  }

  function bytesToBase64(bytes: Uint8Array | ArrayBuffer): string {
    const normalized = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (typeof Buffer !== "undefined") {
      return Buffer.from(normalized).toString("base64");
    }
    let binary = "";
    for (const byte of normalized) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  function browserPlatform(): string | null {
    const maybeData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
    return maybeData ?? navigator.platform ?? null;
  }

  function backupPayloadKindLabel(kind: string): string {
    switch (kind) {
      case "manga":
        return translate("settings_backup_includeComics");
      case "books":
        return translate("settings_backup_includeBooks");
      case "novels":
        return translate("settings_backup_includeNovels");
      case "app":
        return translate("settings_backup_includeHistory");
      case "repositories":
        return translate("settings_backup_repositoriesFound");
      default:
        return kind;
    }
  }

  function backupPayloadStatusLabel(status: EpigraphPayloadRestorePlan["status"] | "success" | "warning" | "failed" | "unknown"): string {
    switch (status) {
      case "restorable":
        return translate("settings_inline_restorable");
      case "warning-only":
        return translate("settings_inline_warningOnly");
      case "blocked":
        return translate("settings_inline_blocked");
      case "unsupported":
        return translate("settings_inline_unsupported");
      case "skipped":
        return translate("settings_inline_skipped");
      case "success":
        return translate("settings_inline_success");
      case "warning":
        return translate("settings_inline_completedWithWarnings");
      case "unknown":
        return translate("settings_inline_unresolved");
      case "failed":
        return translate("settings_inline_failed");
      default:
        return status;
    }
  }

  function backupRestoreButtonLabel(): string {
    if (backupRestoreTargetMode === "other-local-profile") {
      return otherLocalProfileMeta
        ? translate("settings_profile_continueIn", { profile: profileName(otherLocalProfileMeta.label) })
        : translate("settings_inline_continueInOtherProfile");
    }
    return translate(backupRestoring ? "settings_inline_restoring" : "common_restore");
  }

  function resetLegacyBackupState() {
    backupSelectedFile = null;
    backupSelectedFilePath = null;
    backupLastLegacyAnalysisPath = null;
    backupParsed = null;
    backupAnalysis = null;
    backupInventory = [];
    backupReviewSelections = {};
    backupRestoreId = null;
    backupInstalls = null;
    backupAvailableExtensions = [];
    backupInspectedEntry = null;
    backupDependencyCounts = null;
  }

  function resetUnifiedBackupState() {
    backupUnifiedPlan = null;
    backupUnifiedSelection = {};
    backupRestoreResults = null;
  }

  function resetBackupImportState() {
    backupError = null;
    backupImportKind = null;
    backupRestoreCurrentProfileConfirmed = false;
    backupRestoreHandoffSession = false;
    backupRestoreSourceProfileId = null;
    backupRestoreTargetMode = "current-profile";
    backupDependencyPreview = null;
    backupDependenciesConfirmed = false;
    backupRestorePage = "main";
    resetLegacyBackupState();
    resetUnifiedBackupState();
  }

  async function loadNovelRuntimeState(): Promise<EpigraphNovelRuntimeState> {
    const storageRuntime = await getStorageRuntime();
    const state = await storageRuntime.loadNovelRepositoryState({
      profileId: currentRuntimeProfileId,
      serverUrl: currentRuntimeServerUrl,
    });

    return novelRestoreRuntimeState(state);
  }

  async function loadEpigraphRestoreRuntime(): Promise<EpigraphRestorePlannerRuntime> {
    const storageRuntime = await getStorageRuntime();
    const [inventory, trackersData, novelsRuntime, overlay] = await Promise.all([
      storageRuntime.loadSourceInventory(),
      gql<{ trackers: { nodes: Tracker[] } }>(GET_TRACKERS),
      loadNovelRuntimeState(),
      storageRuntime.readOverlayFile(),
    ]);

    return {
      activeProfileId: currentRuntimeProfileId,
      manga: {
        supported: true,
        repositoryUrls: inventory.repoUrls,
        inventory: inventory.inventory,
        availableExtensions: inventory.availableExtensions,
        trackers: trackersData.trackers.nodes ?? [],
        overlay,
      },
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

  function backupFilenameFromUrl(path: string): string {
    const cleaned = path.split("?")[0];
    const file = cleaned.split("/").pop()?.trim();
    return file || `epigraph-backup-${new Date().toISOString().slice(0, 10)}.tachibk`;
  }

  function defaultExportFilename(): string {
    const stamp = new Date().toISOString().slice(0, 10);
    if (backupExportMode === "manga") return `epigraph-manga-${stamp}.tachibk`;
    const parts = [
      backupUnifiedIncludeManga && "manga",
      backupUnifiedIncludeBooks && "books",
      backupUnifiedIncludeNovels && "novels",
      backupUnifiedIncludeApp && "profile",
    ].filter(Boolean);
    return `epigraph-${parts.length === 1 ? parts[0] : "unified"}-${stamp}${SETTINGS_EPIGRAPH_BACKUP_EXTENSION}`;
  }

  async function saveBytesToPath(path: string, bytes: Uint8Array | ArrayBuffer): Promise<string> {
    return invoke<string>("write_file_base64", {
      path,
      bytesBase64: bytesToBase64(bytes),
    });
  }

  async function fetchCurrentMangaBackup(): Promise<{ bytes: Uint8Array; sourceFilename: string }> {
    await getMangaProgressForScope(store.runtimeResolvedLocalProfileId
      ? `profile:${store.runtimeResolvedLocalProfileId}` : `server:${getServerUrl()}`).flushAll();
    const res = await gql<{ createBackup: { url: string } }>(CREATE_BACKUP, {
      includeCategories: true,
      includeChapters: true,
    });
    const url = serverFileUrl(res.createBackup.url);
    const response = await fetch(url, {
      headers: getServerAuthHeader()
        ? { Authorization: getServerAuthHeader()! }
        : undefined,
    });
    if (!response.ok) {
      throw new Error(`Manga backup export failed with HTTP ${response.status}.`);
    }
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sourceFilename: backupFilenameFromUrl(res.createBackup.url),
    };
  }

  async function buildSelectedExportBytes(): Promise<{ bytes: Uint8Array; defaultPath: string }> {
    const storageRuntime = await getStorageRuntime();
    const appVersion = await getVersion().catch(() => null);
    const sourceProfileId = currentRuntimeProfileId ?? null;

    if (backupExportMode === "unified" && backupUnifiedIncludeBooks) {
      await flushBookLibraryPersistence();
    }

    if (backupExportMode === "manga") {
      const manga = await fetchCurrentMangaBackup();
      const mangaRuntime = await getManagedSourceRuntime();
      const stores = await mangaRuntime.listStores();
      return {
        bytes: storageRuntime.embedMihonExtensionStores(manga.bytes, stores.map((store) => ({
          indexUrl: store.indexUrl,
          name: store.name,
          badgeLabel: store.badgeLabel,
          signingKey: store.signingFingerprint,
          contactWebsite: store.contactWebsite,
        }))),
        defaultPath: defaultExportFilename(),
      };
    }

    const payloads: EpigraphBackupPayloadBuildInput[] = [];
    if (backupUnifiedIncludeManga) {
      const manga = await fetchCurrentMangaBackup();
      const mangaRuntime = await getManagedSourceRuntime();
      const repositoryUrls = (await mangaRuntime.listStores()).map((entry) => entry.indexUrl);
      payloads.push(await storageRuntime.buildEpigraphMangaPayload(manga.bytes, {
        sourceFilename: manga.sourceFilename,
        repositoryUrls,
      }));
    }
    if (backupUnifiedIncludeBooks) {
      const booksLibraryState = await storageRuntime.loadBookLibraryState({ profileId: currentRuntimeProfileId });
      payloads.push(await storageRuntime.buildEpigraphBooksPayload(
        storageRuntime.buildEpigraphBooksSnapshotFromLibraryState(booksLibraryState),
        {
          exportMode: backupBooksOnlyMetadataOnly ? "metadata-only" : "full",
        },
      ));
    }
    if (backupUnifiedIncludeNovels) {
      const [novelLibraryState, novelRepositoryState] = await Promise.all([
        storageRuntime.loadNovelLibraryState({
          profileId: currentRuntimeProfileId,
          serverUrl: currentRuntimeServerUrl,
        }),
        storageRuntime.loadNovelRepositoryState({
          profileId: currentRuntimeProfileId,
          serverUrl: currentRuntimeServerUrl,
        }),
      ]);
      payloads.push(
        await storageRuntime.buildEpigraphNovelsPayload(
          storageRuntime.buildEpigraphNovelsSnapshotFromAuthoritativeState({
            libraryState: novelLibraryState,
            repositoryState: novelRepositoryState,
          }),
        ),
      );
    }
    if (backupUnifiedIncludeApp) {
      payloads.push(storageRuntime.buildEpigraphAppPayload({
        defaultLocalProfileId: persistedDefaultProfileId,
        history: store.history,
        readLog: store.readLog,
        readingStats: store.readingStats,
      }));
    }

    if (payloads.length === 0) {
      throw new Error("Select at least one payload to export.");
    }

    const built = await storageRuntime.buildEpigraphBackupContainer({
      appVersion,
      platform: browserPlatform(),
      sourceSurface: "desktop",
      sourceProfileId,
      payloads,
    });
    return {
      bytes: built.bytes,
      defaultPath: defaultExportFilename(),
    };
  }

  async function triggerBackupImport() {
    backupError = null;
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        { name: translate("settings_backup_fileTypeEpigraphWithLegacy"), extensions: ["epigraphbk", "aethonbk"] },
        { name: translate("settings_backup_fileTypeManga"), extensions: ["tachibk", "proto", "gz"] },
        { name: translate("settings_backup_fileTypeLnreader"), extensions: ["zip"] },
      ],
    });
    if (typeof selected !== "string" || !selected.trim()) return;
    try {
      await loadSelectedBackupPath(selected);
    } catch (error) {
      backupError = operationFailure(error, "firstRun.backup.restoreError");
    }
  }

  async function fileFromPath(path: string): Promise<File> {
    const storageRuntime = await getStorageRuntime();
    const buffer = await storageRuntime.readFileAsArrayBuffer(path);
    return new File([buffer], backupPathLabel(path) ?? "backup.tachibk", {
      type: "application/octet-stream",
    });
  }

  async function loadUnifiedBackupPlan(path: string) {
    const storageRuntime = await getStorageRuntime();
    const bytes = await storageRuntime.readFileAsArrayBuffer(path);
    await loadUnifiedBackupPlanBytes(bytes);
  }

  async function loadUnifiedBackupPlanBytes(bytes: ArrayBuffer, inspectedPlan?: EpigraphRestorePlan | null) {
    const storageRuntime = await getStorageRuntime();
    const plan = inspectedPlan ?? await storageRuntime.buildEpigraphRestorePlan(bytes, await loadEpigraphRestoreRuntime());
    backupUnifiedPlan = plan;
    backupUnifiedSelection = defaultExecutionSelection(plan);
    const repositories: Array<{ url: string; name?: string | null }> = [];
    const plugins: Array<{ id: string; name?: string | null; repositoryUrl?: string | null }> = [];
    try {
      const manga = await storageRuntime.parseEpigraphMangaPayload(bytes);
      repositories.push(...(manga.payloadManifest.requiresRepositories ?? []).map((url) => ({ url })));
    } catch {
      // The container may intentionally omit the manga payload.
    }
    try {
      const novels = await storageRuntime.parseEpigraphNovelsPayload(bytes);
      repositories.push(...(novels.snapshot.repositories ?? []));
      plugins.push(...(novels.snapshot.plugins ?? []));
    } catch {
      // The container may intentionally omit the novels payload.
    }
    const titleCount = plan.payloads.reduce((sum, payload) => {
      const count = payload.metadata.mangaCount ?? payload.metadata.bookCount ?? payload.metadata.entryCount;
      return sum + (typeof count === "number" ? count : 0);
    }, 0);
    const chapterCount = plan.payloads.reduce((sum, payload) => {
      const count = payload.metadata.chapterCount;
      return sum + (typeof count === "number" ? count : 0);
    }, 0);
    backupDependencyPreview = buildBackupDependencyPreview({
      titleCount,
      chapterCount,
      repositories,
      plugins,
    });
  }

  function backupPayloadIcon(kind: string) {
    if (kind === "manga") return Image;
    if (kind === "books" || kind === "novels") return Book;
    return Gear;
  }

  // The restore list follows the same order as the create list.
  const BACKUP_PAYLOAD_ORDER = ["manga", "books", "novels", "app"];
  function backupPayloadsInCreateOrder<T extends { kind: string }>(payloads: T[]): T[] {
    const rank = (kind: string) => { const index = BACKUP_PAYLOAD_ORDER.indexOf(kind); return index < 0 ? BACKUP_PAYLOAD_ORDER.length : index; };
    return [...payloads].sort((a, b) => rank(a.kind) - rank(b.kind));
  }

  function backupPayloadCount(payload: EpigraphPayloadRestorePlan): string | null {
    const count = payload.metadata.mangaCount
      ?? payload.metadata.bookCount
      ?? payload.metadata.entryCount;
    return typeof count === "number"
      ? (count === 1 ? translate("settings_backup_titleCountOne") : translate("settings_backup_titleCount", { count }))
      : null;
  }

  function isZipContainer(bytes: ArrayBuffer): boolean {
    const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 4));
    return header.length >= 4
      && header[0] === 0x50
      && header[1] === 0x4b
      && (header[2] === 0x03 || header[2] === 0x05 || header[2] === 0x07)
      && (header[3] === 0x04 || header[3] === 0x06 || header[3] === 0x08);
  }

  async function loadLegacyBackupPath(path: string) {
    backupLastLegacyAnalysisPath = path;
    const file = await fileFromPath(path);
    backupSelectedFile = file;
    backupSelectedFilePath = path;
    await analyzeSelectedBackupFile(file);
  }

  async function loadSelectedBackupPath(
    path: string,
    forcedKind: BackupImportKind | null = null,
    options: {
      handoff?: boolean;
      sourceProfileId?: LocalProfileId | null;
    } = {},
  ) {
    resetBackupImportState();
    backupSelectedFilePath = path;
    backupImportKind = forcedKind ?? detectBackupImportKind(path);
    backupRestoreHandoffSession = Boolean(options.handoff);
    backupRestoreSourceProfileId = options.sourceProfileId ?? null;
    backupRestoreTargetMode = options.handoff
      ? "current-profile"
      : backupImportKind === "epigraph"
        ? "current-profile"
        : "current-profile";

    if (!backupImportKind) {
      backupError = operationFailure(null, "settings_inline_chooseBackupFileError");
      return;
    }

    // Android's native protobuf backup now uses the canonical .epigraphbk suffix too.
    // Classify by bytes so a mobile backup is still accepted by the desktop manga restore,
    // while the ZIP container keeps the richer cross-surface restore planner.
    if (!forcedKind && backupImportKind === "epigraph") {
      const storageRuntime = await getStorageRuntime();
      const bytes = await storageRuntime.readFileAsArrayBuffer(path);
      if (!isZipContainer(bytes)) backupImportKind = "manga";
    }

    if (backupImportKind === "epigraph") {
      await loadUnifiedBackupPlan(path);
      backupSelectedFile = await fileFromPath(path);
      await inspectBackupEntry(backupSelectedFile);
      return;
    }

    if (backupImportKind === "novels-lnreader") {
      backupValidating = true;
      try {
        const storageRuntime = await getStorageRuntime();
        const bytes = await storageRuntime.readFileAsArrayBuffer(path);
        if (!(await storageRuntime.isLnReaderBackupZip(bytes))) {
          throw new Error("This ZIP is not a supported LNReader backup.");
        }
        const snapshot = await storageRuntime.parseLnReaderNovelsBackup(bytes);
        backupDependencyPreview = buildBackupDependencyPreview({
          titleCount: snapshot.entries.length,
          chapterCount: snapshot.chapters.length,
          repositories: snapshot.repositories ?? [],
          plugins: snapshot.plugins ?? [],
        });
        backupSelectedFile = await fileFromPath(path);
        await inspectBackupEntry(backupSelectedFile);
      } finally {
        backupValidating = false;
      }
      return;
    }

    if (backupRestoreTargetMode === "current-profile") {
      await loadLegacyBackupPath(path);
    } else {
      backupSelectedFile = await fileFromPath(path);
    }
  }

  $effect(() => {
    const plan = backupAuditPlan;
    if (!plan) {
      backupAuditPlanKey = null;
      return;
    }
    const key = `${plan.summary.summaryLabel}|${plan.payloads.map((payload) => `${payload.kind}:${payload.status}:${restorePayloadSummary(payload, $_)}`).join("|")}`;
    if (key === backupAuditPlanKey) return;
    backupAuditPlanKey = key;
    backupUnifiedPlan = plan;
    backupUnifiedSelection = defaultExecutionSelection(plan);
    backupImportKind = "epigraph";
    backupViewMode = "restore";
    advStorageOpen = true;
    storageAdvancedSource = "backup";
  });

  $effect(() => {
    const intent = backupRestoreLaunchIntent;
    const key = intent ? `${intent.kind}:${intent.path}:${intent.handoff ? "handoff" : "direct"}` : null;
    if (!intent || !key || key === backupLaunchIntentKey) return;
    backupLaunchIntentKey = key;
    void loadSelectedBackupPath(intent.path, intent.kind, {
      handoff: intent.handoff,
      sourceProfileId: intent.sourceProfileId ?? null,
    }).catch((error) => {
      backupError = operationFailure(error, "firstRun.backup.restoreError");
    });
  });

  $effect(() => {
    if (tab !== "storage") {
      backupSectionScrollKey = null;
      return;
    }
    const focusBackupSection = Boolean(backupRestoreLaunchIntent || backupSelectedFilePath || backupUnifiedPlan);
    if (!focusBackupSection) {
      backupSectionScrollKey = null;
      return;
    }
    const nextKey = [
      backupRestoreLaunchIntent ? `${backupRestoreLaunchIntent.kind}:${backupRestoreLaunchIntent.path}:${backupRestoreLaunchIntent.handoff ? "handoff" : "direct"}` : "no-intent",
      backupSelectedFilePath ?? "no-path",
      backupImportKind ?? "no-import-kind",
      backupUnifiedPlan ? String(backupUnifiedPlan.payloads.length) : "no-plan",
    ].join("|");
    if (nextKey === backupSectionScrollKey) return;
    backupSectionScrollKey = nextKey;
    void tick().then(() => {
      backupSectionEl?.scrollIntoView({ block: "start" });
    });
  });

  $effect(() => {
    const shouldAnalyze = backupImportKind === "manga"
      && backupRestoreTargetMode === "current-profile"
      && !!backupSelectedFilePath
      && backupSelectedFilePath !== backupLastLegacyAnalysisPath
      && !backupValidating
      && !backupRestoring;
    if (!shouldAnalyze) return;
    void loadLegacyBackupPath(backupSelectedFilePath!).catch((error) => {
      backupError = operationFailure(error, "settings_inline_prepareMangaRestoreFailed");
    });
  });

  async function exportBackup() {
    backupExporting = true;
    backupError = null;
    try {
      const built = await buildSelectedExportBytes();
      const savePath = await saveDialog({
        defaultPath: defaultExportFilename(),
        filters: backupExportMode === "manga"
          ? [{ name: translate("settings_backup_fileTypeManga"), extensions: ["tachibk"] }]
          : [{ name: translate("settings_backup_fileTypeEpigraph"), extensions: ["epigraphbk"] }],
      });
      if (typeof savePath !== "string" || !savePath.trim()) return;
      const normalizedPath = normalizeBackupSavePath(
        savePath,
        backupExportMode === "manga" ? ".tachibk" : SETTINGS_EPIGRAPH_BACKUP_EXTENSION,
      );
      const savedPath = await saveBytesToPath(normalizedPath, built.bytes);
      addToast({
        kind: "success",
        title: translate("ui_backupSaved"),
        body: savedPath,
      });
      // The notice says where the file went; the dialog has nothing left to decide.
      if (backupViewMode === "create") closeStorageBackupPanel();
    } catch (e: any) {
      backupError = operationFailure(e, "firstRun.backup.restoreError");
    } finally {
      backupExporting = false;
    }
  }

  async function onBackupFileSelected(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (!file) return;
    resetBackupImportState();
    backupImportKind = detectBackupImportKind(file.name);
    backupSelectedFile = file;
    backupSelectedFilePath = null;

    if (!backupImportKind) {
      backupError = operationFailure(null, "settings_inline_chooseBackupFileError");
      return;
    }

    const bytes = await file.arrayBuffer();
    if (backupImportKind === "epigraph") {
      if (isZipContainer(bytes)) {
        await loadUnifiedBackupPlanBytes(bytes, (await inspectBackupEntry(file)).plan);
        return;
      }
      backupImportKind = "manga";
    }

    if (backupImportKind === "novels-lnreader") {
      backupValidating = true;
      try {
        const storageRuntime = await getStorageRuntime();
        if (!(await storageRuntime.isLnReaderBackupZip(bytes))) {
          throw new Error("This ZIP is not a supported LNReader backup.");
        }
        const snapshot = await storageRuntime.parseLnReaderNovelsBackup(bytes);
        backupDependencyPreview = buildBackupDependencyPreview({
          titleCount: snapshot.entries.length,
          chapterCount: snapshot.chapters.length,
          repositories: snapshot.repositories ?? [],
          plugins: snapshot.plugins ?? [],
        });
        await inspectBackupEntry(file);
      } finally {
        backupValidating = false;
      }
      return;
    }

    if (backupRestoreTargetMode === "current-profile") {
      await analyzeSelectedBackupFile(file);
    }
  }

  async function inspectBackupEntry(file: File): Promise<BackupWorkflowFile> {
    const [entry] = await createProductionRestoreWorkflow({ mangaChoices: backupReviewSelections })
      .inspectFiles([file]);
    if (entry?.status !== "ready") throw entry?.cause ?? Error(entry?.error ?? "RESTORE_INPUT_INVALID");
    backupDependencyCounts = null;
    backupSuggestions = [];
    backupInspectedEntry = entry;
    return entry;
  }

  async function analyzeSelectedBackupFile(file: File) {
    backupValidating = true;
    try {
      const entry = await inspectBackupEntry(file);
      const { parsed, analysis, inventory, availableExtensions } = entry.restoreData as MangaRestoreData;
      backupParsed = parsed;
      backupDependencyPreview = buildBackupDependencyPreview({
        titleCount: entry.workCount,
        chapterCount: entry.chapterCount,
        mangaStores: parsed.extensionStores,
      });
      backupInventory = inventory;
      backupAnalysis = analysis;
      backupAvailableExtensions = availableExtensions;
    } catch (e: any) {
      backupError = operationFailure(e, "firstRun.backup.restoreError");
    } finally {
      backupValidating = false;
    }
  }

  const backupNeedsConfirmPage = $derived(
    backupRestoreTargetMode === "current-profile"
      && (backupCurrentProfileGateRequired || backupDependencyPreview?.requiresConfirmation === true),
  );

  const backupShowsSourcesRow = $derived(
    Boolean(backupSelectedFile) && backupRestoreTargetMode === "current-profile" && (
      backupImportKind === "manga" || backupImportKind === "novels-lnreader"
      || Boolean(backupUnifiedPlan?.payloads.some(payload => payload.kind === "manga" || payload.kind === "novels"))
    ),
  );

  // Empty while the file or what is installed is still being read.
  const backupSourcesStatus = $derived.by(() => {
    if (backupValidating) return "";
    // Novels have no Manga readiness: the row agrees with the list it opens, which knows what is installed.
    if (!backupReadiness && backupInspectedEntry && !backupInspectedEntry.libraryKinds.includes("manga")) {
      if (!backupDependencyCounts) return "";
      if (backupDependencyCounts.repositories + backupDependencyCounts.extensions === 0) return translate("settings_backup_sourcesReady");
    }
    if (!backupReadiness) return translate("settings_backup_sourcesReview");
    if (backupReadiness.requiresInstallCount > 0) return translate("settings_backup_sourcesNeedInstall", { count: backupReadiness.requiresInstallCount });
    if (backupReadiness.unresolvedCount > 0) return translate("settings_backup_sourcesUnmatched", { count: backupReadiness.unresolvedCount });
    return translate("settings_backup_sourcesReady");
  });

  async function startSelectedRestore() {
    if (backupNeedsConfirmPage) {
      backupRestorePage = "confirm";
      return;
    }
    await executeSelectedRestore();
  }

  async function confirmSelectedRestore() {
    backupRestoreCurrentProfileConfirmed = true;
    if (backupDependencyPreview?.requiresConfirmation) backupDependenciesConfirmed = true;
    backupRestorePage = "main";
    await tick();
    await executeSelectedRestore();
  }

  async function relaunchRestoreIntoOtherProfile() {
    if (!backupImportKind || !backupSelectedFilePath) {
      throw new Error("Select a backup file before continuing to the other local profile.");
    }
    if (!otherLocalProfileId) {
      throw new Error("Sandbox restore is only available when the current session is already running on TEST or MAIN.");
    }

    const args = buildRestoreRelaunchArgs({
      targetProfileId: otherLocalProfileId,
      intent: {
        kind: backupImportKind,
        path: backupSelectedFilePath,
        handoff: true,
        sourceProfileId: currentRuntimeProfileId ?? null,
      },
    });
    await invoke("relaunch_with_args", { args });
  }

  async function refreshHomeRestoreSnapshots() {
    try {
      const [mangaResult, categoryResult, trackingResult] = await Promise.all([
        readLibraryWorks({ exact: true }),
        gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_WITH_MANGA_IDS),
        gql(GET_LIBRARY_TRACKING_SUMMARY),
      ]);
      setLibraryMangaSnapshot(
        mangaResult.map((manga) => ({
          ...manga,
          chapterCount: manga.chapters?.totalCount ?? manga.chapterCount ?? 0,
        })),
      );
      setCategories(normalizeCategories(categoryResult.categories.nodes));
      setLibraryTrackingSummarySnapshot((trackingResult as any).trackers.nodes ?? []);
    } catch (error) {
      console.warn("Could not refresh Home snapshots after restore:", error);
    }
  }

  function normalizeImportedReadingKey(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function legacyMangaLookupKey(sourceId: string, title: string): string {
    return `${sourceId}|${normalizeImportedReadingKey(title)}`;
  }

  function legacyChapterLookupKey(url: string): string {
    return normalizeImportedReadingKey(url);
  }

  function historyDateKey(ts: number): string {
    const date = new Date(ts);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function computeImportedReadingStats(entries: Array<{
    manga: { source?: unknown; title?: string };
    history: { url?: string; lastRead?: number | string; readDuration?: number | string };
  }>): ReadingStats {
    if (entries.length === 0) return { ...DEFAULT_READING_STATS };

    const uniqueChapters = new Set(entries.map((entry) => `${String(entry.manga.source ?? "")}|${normalizeImportedReadingKey(entry.manga.title ?? "")}|${normalizeImportedReadingKey(entry.history.url ?? "")}`));
    const uniqueManga = new Set(entries.map((entry) => `${String(entry.manga.source ?? "")}|${normalizeImportedReadingKey(entry.manga.title ?? "")}`));
    const totalMinutes = entries.reduce((sum, entry) => {
      const raw = Number(entry.history.readDuration ?? 0);
      const minutes = raw > 0 ? Math.max(1, Math.round(raw / 60000)) : 5;
      return sum + minutes;
    }, 0);
    const orderedDays = [...new Set(entries.map((entry) => historyDateKey(Number(entry.history.lastRead ?? 0) || Date.now())))].sort();
    const lastStreakDate = orderedDays[orderedDays.length - 1] ?? "";

    let currentStreakDays = 0;
    let longestStreakDays = 0;
    let streak = 0;
    let previous = "";
    for (const day of orderedDays) {
      if (!previous) {
        streak = 1;
      } else {
        const prevDate = new Date(`${previous}T00:00:00`);
        prevDate.setDate(prevDate.getDate() + 1);
        const expected = historyDateKey(prevDate.getTime());
        streak = expected === day ? streak + 1 : 1;
      }
      longestStreakDays = Math.max(longestStreakDays, streak);
      previous = day;
    }

    if (lastStreakDate) {
      const latest = new Date(`${lastStreakDate}T00:00:00`);
      let cursor = historyDateKey(latest.getTime());
      let count = 0;
      const byDay = new Set(orderedDays);
      while (byDay.has(cursor)) {
        count += 1;
        latest.setDate(latest.getDate() - 1);
        cursor = historyDateKey(latest.getTime());
      }
      currentStreakDays = count;
    }

    return {
      totalChaptersRead: uniqueChapters.size,
      totalMangaRead: uniqueManga.size,
      totalMinutesRead: totalMinutes,
      firstReadAt: Math.min(...entries.map((entry) => Number(entry.history.lastRead ?? 0) || 0)),
      lastReadAt: Math.max(...entries.map((entry) => Number(entry.history.lastRead ?? 0) || 0)),
      currentStreakDays,
      longestStreakDays,
      lastStreakDate,
    };
  }

  async function hydrateAppReadingStateFromImportedMangaBackup(): Promise<boolean> {
    if (!backupParsed || !Array.isArray(backupParsed.mangaMessages)) return false;

    type ImportedBackupManga = {
      source?: unknown;
      title?: string;
      thumbnailUrl?: string;
      url?: string;
      chapters?: Array<{ url?: string; name?: string; chapterNumber?: number }>;
      history?: Array<{ url?: string; lastRead?: number | string; readDuration?: number | string }>;
    };

    type LiveManga = {
      id: number;
      title: string;
      thumbnailUrl?: string | null;
      source?: { id?: string | null } | null;
    };

    type LiveChapter = {
      id: number;
      name?: string | null;
      chapterNumber?: number | null;
      realUrl?: string | null;
    };

    const backupMangaMessages = backupParsed.mangaMessages as ImportedBackupManga[];
    const importedRows = backupMangaMessages.flatMap((manga) => {
      const mangaHistory = Array.isArray(manga.history) ? manga.history : [];
      return mangaHistory.map((history) => ({
        manga,
        history,
      }));
    });

    if (importedRows.length === 0) {
      replaceAppReadingState({
        history: [],
        readLog: [],
        readingStats: { ...DEFAULT_READING_STATS },
      });
      return false;
    }

    importedRows.sort((left, right) => Number(right.history.lastRead ?? 0) - Number(left.history.lastRead ?? 0));
    const historyRows = importedRows.slice(0, 300);
    const readLogRows = importedRows.slice(0, 5000);

    const libraryWorks = (await readLibraryWorks({ exact: true })) as LiveManga[];
    const liveMangaByKey = new Map<string, LiveManga>();
    for (const manga of libraryWorks) {
      const sourceId = String(manga.source?.id ?? "");
      liveMangaByKey.set(legacyMangaLookupKey(sourceId, manga.title), manga);
    }

    const resolvedMangaIds = [...new Set(
      historyRows
        .map((row) => {
          const sourceId = String(row.manga.source ?? "");
          const liveManga = liveMangaByKey.get(legacyMangaLookupKey(sourceId, row.manga.title ?? ""));
          return liveManga?.id ?? null;
        })
        .filter((value): value is number => typeof value === "number" && Number.isFinite(value)),
    )];

    const liveChapterByMangaId = new Map<number, LiveChapter[]>();
    const batchSize = 20;
    for (let index = 0; index < resolvedMangaIds.length; index += batchSize) {
      const batch = resolvedMangaIds.slice(index, index + batchSize);
      const aliases: string[] = [];
      const variables: Record<string, number> = {};

      batch.forEach((mangaId, batchIndex) => {
        const variableName = `m${batchIndex}`;
        variables[variableName] = mangaId;
        aliases.push(`
          c${batchIndex}: chapters(condition: { mangaId: $${variableName} }) {
            nodes {
              id
              name
              chapterNumber
              realUrl
            }
          }
        `);
      });

      const query = `query ImportedBackupChapters(${batch.map((_, batchIndex) => `$m${batchIndex}: Int!`).join(", ")}) {
        ${aliases.join("\n")}
      }`;
      const response = await gql<Record<string, { nodes: LiveChapter[] }>>(query, variables);
      batch.forEach((mangaId, batchIndex) => {
        liveChapterByMangaId.set(mangaId, response[`c${batchIndex}`]?.nodes ?? []);
      });
    }

    const historyEntries: HistoryEntry[] = [];
    const readLogEntries: ReadLogEntry[] = [];

    for (const row of historyRows) {
      const sourceId = String(row.manga.source ?? "");
      const liveManga = liveMangaByKey.get(legacyMangaLookupKey(sourceId, row.manga.title ?? ""));
      if (!liveManga) continue;

      const backupChapter = Array.isArray(row.manga.chapters)
        ? row.manga.chapters.find((chapter) => legacyChapterLookupKey(chapter.url ?? "") === legacyChapterLookupKey(row.history.url ?? ""))
        : null;
      const liveChapters = liveChapterByMangaId.get(liveManga.id) ?? [];
      const matchedLiveChapter = liveChapters.find((chapter) => legacyChapterLookupKey(chapter.realUrl ?? "") === legacyChapterLookupKey(row.history.url ?? ""))
        ?? (backupChapter?.chapterNumber !== undefined
          ? liveChapters.find((chapter) => Number(chapter.chapterNumber ?? Number.NaN) === Number(backupChapter.chapterNumber ?? Number.NaN))
          : null)
        ?? liveChapters[0]
        ?? null;

      const readAt = Number(row.history.lastRead ?? 0) || Date.now();
      const chapterId = matchedLiveChapter?.id ?? 0;
      const chapterName = matchedLiveChapter?.name
        ?? backupChapter?.name
        ?? row.history.url?.split("/").pop()
        ?? translate("settings_backup_chapterFallback");
      const thumbnailUrl = typeof liveManga.thumbnailUrl === "string" && liveManga.thumbnailUrl.length > 0
        ? liveManga.thumbnailUrl
        : (typeof row.manga.thumbnailUrl === "string" ? row.manga.thumbnailUrl : "");

      historyEntries.push({
        mangaId: liveManga.id,
        mangaTitle: liveManga.title,
        thumbnailUrl,
        chapterId,
        chapterName,
        readAt,
      });

      const rawReadDuration = Number(row.history.readDuration ?? 0);
      readLogEntries.push({
        mangaId: liveManga.id,
        chapterId,
        readAt,
        minutes: rawReadDuration > 0 ? Math.max(1, Math.round(rawReadDuration / 60000)) : 5,
      });
    }

    if (historyEntries.length === 0 && readLogEntries.length === 0) {
      return false;
    }

    replaceAppReadingState({
      history: historyEntries,
      readLog: readLogEntries,
      readingStats: computeImportedReadingStats(importedRows),
    });

    return true;
  }

  async function executeSelectedRestore() {
    if (backupRestoring || backupValidating) return;
    backupError = null;
    backupRestoreResults = null;
    backupInstalls = null;
    if (backupInspectedEntry) backupInspectedEntry.restoreProgress = 0;

    if (backupResolvedExecutionBlockedReason) {
      backupError = operationFailure(null, backupUnifiedPlan?.executionBlockedReason ? "outcomes.dependencies" : "settings_inline_restoreExecutionProfileHint");
      return;
    }

    backupRestoring = true;
    try {
    if (backupRestoreTargetMode === "other-local-profile") {
      await relaunchRestoreIntoOtherProfile();
      return;
    }

    if (!backupRestoreHandoffSession && !backupRestoreCurrentProfileConfirmed) {
      backupError = operationFailure(null, "settings_inline_confirmAdvancedRestoreFirst");
      return;
    }

    if (backupDependencyConfirmationRequired) {
      backupError = operationFailure(null, "outcomes.approval");
      return;
    }

    if (!backupSelectedFilePath && !backupSelectedFile) throw Error(translate("settings_inline_chooseBackupFileError"));
    const runtime = await getStorageRuntime();
    const file = backupSelectedFilePath
      ? new File([await runtime.readFileAsArrayBuffer(backupSelectedFilePath)], backupPathLabel(backupSelectedFilePath) ?? "backup.epigraphbk")
      : backupSelectedFile!;
    // As in First Run: install what the backup needs, then restore the file as it was inspected.
    await backupDependencies?.installAll();
    const candidate = createProductionRestoreWorkflow({
      selection: backupImportKind === "epigraph" ? backupUnifiedSelection : undefined,
      mangaChoices: backupReviewSelections,
    });
    const entries = [backupInspectedEntry ?? await inspectBackupEntry(file)];
    const key = JSON.stringify([entries.map(entry => entry.key), currentRuntimeProfileId, store.runtimeServerUrl, backupUnifiedSelection, backupReviewSelections]);
    const workflow = restoreWorkflows.get(key) ?? candidate;
    workflow.resumeCancelled();
    restoreWorkflows.set(key, workflow);
    activeRestoreWorkflow = workflow;
    restoreCancellationRequested = workflow.snapshot().cancelled;
    try {
      await workflow.restoreFiles(entries);
    } finally {
      const warnings = workflow.warnings();
      backupRestoreResults = Object.entries(workflow.snapshot().units).map(([id, status]) => ({
        kind: id.slice(id.lastIndexOf(":") + 1),
        status: status === "succeeded" ? (warnings[id]?.length ? "warning" : "success") : status === "cancelled" ? "skipped" : "failed",
        outcome: status, warnings: warnings[id] ?? [],
        summary: status === "succeeded" ? (warnings[id]?.join("; ") || translate("outcomes_succeeded"))
          : status === "unknown" ? translate("settings_backup_resultUnresolved")
          : status === "cancelled" ? translate("settings_backup_resultCancelled") : translate("settings_backup_resultFailed"),
      }));
      // Kept only to resume what did not finish. Restoring the file again applies it again, as Mihon does.
      if (Object.values(workflow.snapshot().units).every(status => status === "succeeded")) restoreWorkflows.delete(key);
    }
    } catch (error) {
      backupError = operationFailure(error, "firstRun.backup.restoreError");
    } finally {
      backupRestoring = false;
      activeRestoreWorkflow = null;
      if (backupRestoreResults || backupError) {
        await tick();
        backupSectionEl?.querySelector("[data-backup-results], .backup-error")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }
  }

  function setBackupClusterSelection(clusterId: string, choice: NativeSourceRestoreChoice) {
    backupReviewSelections = { ...backupReviewSelections, [clusterId]: choice };
  }

  function isBackupSourceMapped(clusterId: string, sourceId: string): boolean {
    const choice = backupReviewSelections[clusterId];
    return choice?.mode === "map" && choice.sourceId === sourceId;
  }

  function clusterConfidenceLabel(cluster: ReconciliationClusterResult): string {
    const confidence = cluster.selectedCandidate?.confidence ?? cluster.candidates[0]?.confidence ?? 0;
    return `${Math.round(confidence * 100)}%`;
  }

  function clusterReasonLabel(cluster: ReconciliationClusterResult): string {
    return translate(cluster.status === "exact_resolved" ? "outcomes.ready" : "restoreDeps.mangaPreserveHint");
  }

  function clusterReadinessLabel(cluster: ReconciliationClusterResult): string {
    const item = backupReadiness?.items.find((entry) => entry.orphanSourceId === cluster.orphanSourceId);
    switch (item?.status) {
      case "ready_now":
        return translate("settings_inline_readyNow");
      case "requires_install":
        return translate("settings_inline_requiresInstall");
      case "unavailable":
        return translate("settings_inline_unavailable");
      default:
        return translate("settings_inline_needsReviewStatus");
    }
  }

  function clusterReadinessDetail(cluster: ReconciliationClusterResult): string | null {
    const item = backupReadiness?.items.find((entry) => entry.orphanSourceId === cluster.orphanSourceId);
    if (!item) return null;
    const choice = backupReviewSelections[cluster.orphanSourceId];
    return translate(choice?.mode === "skip" ? "outcomes.skipped" : choice?.mode === "preserve" || item.status === "unresolved" ? "restoreDeps.mangaPreserveHint"
      : item.status === "ready_now" ? "outcomes.ready" : item.status === "requires_install" ? "outcomes.dependencies" : "outcomes.preservedSources");
  }

  function extensionForPkg(pkgName: string | null): AvailableExtensionEntry | null {
    if (!pkgName) return null;
    return backupAvailableExtensions.find((extension) => extension.pkgName === pkgName) ?? null;
  }

  function fmtBytes(bytes: number): string {
    if (bytes === 0) return "0 B";
    const units = ["B","KB","MB","GB","TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    const digits = i >= 2 ? 1 : 0;
    const size = new Intl.NumberFormat(currentAppLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return `${size.format(bytes / Math.pow(1024, i))} ${units[i]}`;
  }
  interface PerfSnapshot {
    cacheEntries: number;
    cacheKeys:    string[];
    oldestEntryMs: number | null;
    newestEntryMs: number | null;
  }
  let perfSnapshot: PerfSnapshot | null = $state(null);
  function refreshPerfMetrics() {
    const knownPrefixes = ["library", "sources", "popular", "genre:", "manga:", "chapters:", "page:", "pages:"];
    let entries = 0;
    let oldest: number | null = null;
    let newest: number | null = null;
    const foundKeys: string[] = [];
    const checkKey = (k: string) => {
      const age = cache.ageOf(k);
      if (age !== undefined) {
        entries++;
        foundKeys.push(k);
        const ts = Date.now() - age;
        if (oldest === null || ts < oldest) oldest = ts;
        if (newest === null || ts > newest) newest = ts;
      }
    };
    ["library", "sources", "popular"].forEach(checkKey);
    ["Action","Romance","Fantasy","Comedy","Drama","Horror","Sci-Fi","Adventure","Thriller",
     "Isekai","Supernatural","Historical","Psychological","Sports","Mystery","Mecha",
     "Slice of Life","School Life","Martial Arts","Magic","Military"].forEach(g => checkKey(`genre:${g}`));
    perfSnapshot = { cacheEntries: entries, cacheKeys: foundKeys, oldestEntryMs: oldest, newestEntryMs: newest };
  }
  $effect(() => { if (tab === "performance") refreshPerfMetrics(); });
  function fmtAge(ts: number | null): string {
    if (ts === null) return "-";
    return formatRelativeTime(ts);
  }
  let storageLimitInput = $state(String(store.settings.storageLimitGb ?? ""));
  function applyStorageLimit() {
    const v = storageLimitInput.trim();
    if (v === "" || v === "0") { updateSettings({ storageLimitGb: null }); return; }
    const n = parseFloat(v);
    if (!isNaN(n) && n > 0) updateSettings({ storageLimitGb: n });
  }
  const BOOKS_TYPE_OPTIONS: { id: BooksLibraryTypeFilter; label: string }[] = [
    { id: "all", label: "library_books_types_all" },
    { id: "epub", label: "library_books_types_epub" },
    { id: "pdf", label: "library_books_types_pdf" },
    { id: "sources", label: "library_books_types_sources" },
  ];
  const LIBRARY_START_OPTIONS: { id: Settings["defaultLibrarySection"]; label: string }[] = [
    { id: "last-used", label: "ui_lastUsed" },
    { id: "comics", label: "common_comics" },
    { id: "books", label: "common_books" },
  ];
  const BOOKS_FILTER_LABEL_KEYS: Record<string, string> = {
    all: "library_filter_allBooks",
    unopened: "library_filter_unopened",
    in_progress: "library_filter_inProgress",
    finished: "library_filter_finished",
  };
  let catsLoading:    boolean      = $state(false);
  let catsError: OperationFailure | null  = $state(null);
  let catsLoadFailed = $state(false);
  let catNameTaken = $state<{ domain: "comics" | "books"; name: string } | null>(null);
  /** The server refuses a second comic shelf with the same name, and two equal names tell nobody apart. */
  function refuseTakenShelfName(name: string, exceptId: string | number | null = null): boolean {
    const shelves: { id: string | number; name: string }[] = categoryDomain === "books"
      ? store.settings.booksCategories
      : store.categories.filter((c) => c.id !== 0);
    const key = name.trim().toLocaleLowerCase();
    const taken = shelves.some((c) => c.id !== exceptId && c.name.trim().toLocaleLowerCase() === key);
    catNameTaken = taken ? { domain: categoryDomain, name: name.trim() } : null;
    return taken;
  }
  let categoryDomain: "comics" | "books" = $state("comics");
  let newFolderName   = $state("");
  let editingId: string | number | null = $state(null);
  let editingName     = $state("");
  const sortedBooksCategories = $derived(sortBooksCategories(store.settings.booksCategories));
  const updateComicCategories = $derived(store.categories.filter((category) => category.id !== 0));
  let pendingComicUpdates = $state<Set<number>>(new Set());
  const comicsPreviewCategories = $derived(store.categories.filter((cat) => cat.id !== 0).slice(0, 5));
  const booksPreviewCategories = $derived(sortedBooksCategories.slice(0, 5));
  const categoryPreviewChips = $derived.by(() => {
    const seen = new Set<string>();
    const chips: string[] = [];
    for (const category of [...comicsPreviewCategories, ...booksPreviewCategories]) {
      const name = category.name.trim();
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      chips.push(name);
      if (chips.length >= 5) break;
    }
    return chips;
  });
  const booksCategoryCounts = $derived(countBooksByCategory(store.settings.booksCategoryAssignments));
  let refreshableNovels = $state<Awaited<ReturnType<typeof loadNovelLibraryState>>["entries"] | null>(null);
  $effect(() => {
    if (tab !== "library") return;
    const scope = { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
    let active = true;
    refreshableNovels = null;
    void loadNovelLibraryState(scope).then((result) => {
      if (active) refreshableNovels = result.entries;
    }).catch(() => {});
    return () => { active = false; };
  });

  const libraryRefreshSummary = $derived.by(() => {
    if (tab !== "library") return undefined;
    const excludedComics = excludedMangaIdsFromCategories(store.categories);
    const excludedBooks = getBooksUpdateExcludedBookIds(sortedBooksCategories, store.settings.booksCategoryAssignments);
    return {
      comicCount: new Set(store.libraryMangaSnapshot.filter((manga) => manga.inLibrary && !excludedComics.has(manga.id)).map((manga) => manga.id)).size,
      bookCount: refreshableNovels?.filter((entry) => !excludedBooks.has(entry.id)
        && shouldRefreshNovelEntry(entry, { onlyOngoing: store.settings.onlyUpdateOngoingNovels })).length ?? null,
      skipped: [
        ...updateComicCategories.filter((category) => category.includeInUpdate === "EXCLUDE").map((category) => category.name),
        ...sortedBooksCategories.filter((category) => normalizeBooksCategoryUpdateRule(category.includeInUpdate) === "EXCLUDE").map((category) => category.name),
      ],
    };
  });
  async function loadCategories() {
    catsLoading = true; catsError = null; catsLoadFailed = false;
    try {
      const res = await gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_WITH_MANGA_IDS);
      const zeroCat = store.categories.filter(c => c.id === 0);
      const fresh = res.categories.nodes.filter(c => c.id !== 0);
      const merged = fresh.map(f => {
        const existing = store.categories.find(c => c.id === f.id);
        return existing ? { ...existing, ...f } : f;
      });
      setCategories([...zeroCat, ...merged]);
    } catch (e: any) {
      catsLoadFailed = true;
      catsError = operationFailure(e, "outcomes.failed");
    } finally { catsLoading = false; }
  }
  async function createFolder() {
    const name = newFolderName.trim();
    if (!name || refuseTakenShelfName(name)) return;
    if (categoryDomain === "books") {
      const nextCategory = createBooksCategory(store.settings.booksCategories, name);
      updateSettings({
        booksCategories: sortBooksCategories([...store.settings.booksCategories, nextCategory]),
      });
      newFolderName = "";
      return;
    }
    try {
      const res = await gql<{ createCategory: { category: Category } }>(CREATE_CATEGORY, { name });
      setCategories([...store.categories, res.createCategory.category]);
      newFolderName = "";
    } catch (e: any) { catsError = operationFailure(e, "outcomes.failed"); }
  }
  function startEdit(id: string | number, name: string) { editingId = id; editingName = name; }
  async function commitEdit() {
    // A refused name keeps the old one, with the reason under the list.
    if (editingId !== null && editingName.trim() && !refuseTakenShelfName(editingName, editingId)) {
      if (categoryDomain === "books") {
        updateSettings({
          booksCategories: renameBooksCategory(
            store.settings.booksCategories,
            String(editingId),
            editingName.trim(),
          ),
        });
        editingId = null; editingName = "";
        return;
      }
      try {
        await gql(UPDATE_CATEGORY, { id: editingId, name: editingName.trim() });
        setCategories(store.categories.map(c => c.id === editingId ? { ...c, name: editingName.trim() } : c));
      } catch (e: any) { catsError = operationFailure(e, "outcomes.failed"); }
    }
    editingId = null; editingName = "";
  }
  async function toggleComicFolderUpdates(category: Category) {
    if (pendingComicUpdates.has(category.id)) return;
    pendingComicUpdates = new Set([...pendingComicUpdates, category.id]);
    catsError = null;
    const nextIncludeInUpdate = category.includeInUpdate === "EXCLUDE" ? "UNSET" : "EXCLUDE";
    setCategories(store.categories.map((entry) => (
      entry.id === category.id
        ? { ...entry, includeInUpdate: nextIncludeInUpdate }
        : entry
    )));
    try {
      const res = await gql<{ updateCategory: { category: Category } }>(UPDATE_CATEGORY_UPDATE_RULE, {
        id: category.id,
        includeInUpdate: nextIncludeInUpdate,
      });
      setCategories(store.categories.map((entry) => (
        entry.id === category.id
          ? { ...entry, ...res.updateCategory.category }
          : entry
      )));
    } catch (e: any) {
      setCategories(store.categories.map((entry) => (
        entry.id === category.id ? { ...entry, includeInUpdate: category.includeInUpdate } : entry
      )));
      catsError = operationFailure(e, "outcomes.failed");
    } finally {
      pendingComicUpdates = new Set([...pendingComicUpdates].filter((id) => id !== category.id));
    }
  }
  function toggleBooksFolderUpdates(category: BooksCategory) {
    const nextCategories = toggleBooksCategoryUpdateRule(store.settings.booksCategories, category.id);
    updateSettings({ booksCategories: nextCategories });
  }
  async function deleteFolder(id: string | number) {
    if (categoryDomain === "books") {
      const result = deleteBooksCategory(
        store.settings.booksCategories,
        store.settings.booksCategoryAssignments,
        String(id),
      );
      updateSettings({
        booksCategories: result.categories,
        booksCategoryAssignments: normalizeBooksCategoryAssignments(
          result.assignments,
          result.categories.map((category) => category.id),
        ),
        booksLibraryUi: {
          ...store.settings.booksLibraryUi,
          activeCategoryId:
            store.settings.booksLibraryUi.activeCategoryId === id
              ? null
              : store.settings.booksLibraryUi.activeCategoryId,
        },
        defaultBooksCategoryId: store.settings.defaultBooksCategoryId === id ? null : store.settings.defaultBooksCategoryId ?? null,
        hiddenBooksCategoryIds: (store.settings.hiddenBooksCategoryIds ?? []).filter((hiddenId) => hiddenId !== id),
      });
      return;
    }
    try {
      await gql(DELETE_CATEGORY, { id });
      setCategories(store.categories.filter(c => c.id !== id));
    } catch (e: any) { catsError = operationFailure(e, "outcomes.failed"); }
  }
  let catDrag = $state<{ domain: "comics" | "books"; id: string | number; from: number; over: number } | null>(null);
  async function moveCategoryTo(domain: "comics" | "books", id: string | number, toIndex: number) {
    if (domain === "books") {
      const sortable = sortBooksCategories(store.settings.booksCategories);
      const from = sortable.findIndex((c) => c.id === id);
      if (from < 0 || toIndex < 0 || toIndex >= sortable.length || from === toIndex) return;
      const reordered = [...sortable];
      const [moved] = reordered.splice(from, 1);
      reordered.splice(toIndex, 0, moved);
      updateSettings({ booksCategories: reordered.map((c, i) => ({ ...c, order: i + 1 })) });
      return;
    }
    const sortable = store.categories.filter((c) => c.id !== 0).sort((a, b) => a.order - b.order);
    const from = sortable.findIndex((c) => c.id === id);
    if (from < 0 || toIndex < 0 || toIndex >= sortable.length || from === toIndex) return;
    await moveCategory(id, 0, toIndex, "comics");
  }
  async function moveCategory(id: string | number, direction: -1 | 0 | 1, absoluteIndex?: number, domain: "comics" | "books" = categoryDomain) {
    if (domain === "books") {
      updateSettings({
        booksCategories: moveBooksCategory(store.settings.booksCategories, String(id), direction === 0 ? 1 : direction),
      });
      return;
    }
    const zeroCat  = store.categories.filter(c => c.id === 0);
    const sortable = store.categories
      .filter(c => c.id !== 0)
      .sort((a, b) => a.order - b.order);
    const idx = sortable.findIndex(c => c.id === id);
    if (idx < 0) return;
    const target = absoluteIndex ?? idx + direction;
    const newPos = target + 1; // 1-based server position
    if (newPos < 1 || newPos > sortable.length || target === idx) return;
    const reordered = [...sortable];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(target, 0, moved);
    setCategories([...zeroCat, ...reordered.map((c, i) => ({ ...c, order: i + 1 }))]);
    try {
      const res = await gql<{ updateCategoryOrder: { categories: Category[] } }>(UPDATE_CATEGORY_ORDER, { id, position: newPos });
      const updated = res.updateCategoryOrder.categories.filter(c => c.id !== 0);
      setCategories([
        ...zeroCat,
        ...updated
          .sort((a, b) => a.order - b.order)
          .map(fresh => {
            const existing = store.categories.find(c => c.id === fresh.id);
            return existing ? { ...existing, ...fresh } : fresh;
          }),
      ]);
    } catch (e: any) {
      catsError = operationFailure(e, "outcomes.failed");
      await loadCategories();
    }
  }

  $effect(() => {
    if (tab === "categories" && categoryDomain === "comics" && !store.categories.length && !catsLoading) loadCategories();
  });
  function resetCategoryEditor() {
    editingId = null;
    editingName = "";
    newFolderName = "";
  }
  let catMenu = $state<{ domain: "comics" | "books"; id: string | number; name: string; x: number; y: number }>();
  let catDeleteAsk = $state<{ domain: "comics" | "books"; id: string | number } | null>(null);
  let catNewName = $state<Record<"comics" | "books", string>>({ comics: "", books: "" });
  function openCatMenu(event: MouseEvent, domain: "comics" | "books", id: string | number, name: string) {
    const { right, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect();
    catMenu = { domain, id, name, x: right - 238, y: bottom + 6 };
  }
  function startCategoryRename(domain: "comics" | "books", id: string | number, name: string) {
    catDeleteAsk = null;
    categoryDomain = domain;
    startEdit(id, name);
  }
  async function addCategory(domain: "comics" | "books") {
    const name = catNewName[domain].trim();
    if (!name) return;
    categoryDomain = domain;
    newFolderName = name;
    await createFolder();
    if (!newFolderName) catNewName[domain] = "";
  }
  async function confirmCategoryDelete() {
    const ask = catDeleteAsk;
    catDeleteAsk = null;
    if (!ask) return;
    categoryDomain = ask.domain;
    await deleteFolder(ask.id);
  }
  function categoryMenuItems(menu: NonNullable<typeof catMenu>): MenuEntry[] {
    const close = (run: () => void) => () => { catMenu = undefined; run(); };
    if (menu.domain === "comics") {
      const cat = store.categories.find((c) => c.id === menu.id);
      const isDefault = (store.settings.defaultLibraryCategoryId ?? null) === menu.id;
      const hidden = (store.settings.hiddenCategoryIds ?? []).includes(menu.id as number);
      const skipped = cat?.includeInUpdate === "EXCLUDE";
      return [
        { label: $_("ui_rename"), icon: Pencil, onClick: close(() => startCategoryRename("comics", menu.id, menu.name)) },
        { label: isDefault ? $_("settings_inline_removeDefaultCategory") : $_("settings_inline_setDefaultCategory"), icon: Star, onClick: close(() => updateSettings({ defaultLibraryCategoryId: isDefault ? null : (menu.id as number) })) },
        { label: hidden ? $_("settings_inline_showInSavedTab") : $_("settings_inline_hideFromSavedTab"), icon: hidden ? Eye : EyeSlash, onClick: close(() => toggleHiddenCategory(menu.id as number)) },
        ...(cat ? [{ label: skipped ? $_("settings_category_includeUpdates") : $_("settings_inline_skipUpdates"), icon: ArrowsClockwise, onClick: close(() => void toggleComicFolderUpdates(cat)) }] : []),
        { separator: true },
        { label: $_("common_delete"), icon: Trash, danger: true, onClick: close(() => (catDeleteAsk = { domain: "comics", id: menu.id })) },
      ];
    }
    const cat = (store.settings.booksCategories ?? []).find((c) => c.id === menu.id);
    const isDefault = (store.settings.defaultBooksCategoryId ?? null) === menu.id;
    const hidden = (store.settings.hiddenBooksCategoryIds ?? []).includes(String(menu.id));
    const skipped = normalizeBooksCategoryUpdateRule(cat?.includeInUpdate) === "EXCLUDE";
    return [
      { label: $_("ui_rename"), icon: Pencil, onClick: close(() => startCategoryRename("books", menu.id, menu.name)) },
      { label: isDefault ? $_("settings_inline_removeDefaultCategory") : $_("settings_inline_setDefaultCategory"), icon: Star, onClick: close(() => updateSettings({ defaultBooksCategoryId: isDefault ? null : String(menu.id) })) },
      { label: hidden ? $_("settings_inline_showInSavedTab") : $_("settings_inline_hideFromSavedTab"), icon: hidden ? Eye : EyeSlash, onClick: close(() => toggleHiddenBooksCategory(String(menu.id))) },
      ...(cat ? [{ label: skipped ? $_("settings_category_includeUpdates") : $_("settings_inline_skipUpdates"), icon: ArrowsClockwise, onClick: close(() => toggleBooksFolderUpdates(cat)) }] : []),
      { separator: true },
      { label: $_("common_delete"), icon: Trash, danger: true, onClick: close(() => (catDeleteAsk = { domain: "books", id: menu.id })) },
    ];
  }
  let selectOpen: string | null = $state(null);
  function toggleSelect(id: string) { selectOpen = selectOpen === id ? null : id; }
  const KEYBIND_LABEL_KEYS: Record<keyof Keybinds, string> = {
    pageRight: "settings_keybind_pageRight",
    pageLeft: "settings_keybind_pageLeft",
    firstPage: "settings_keybind_firstPage",
    lastPage: "settings_keybind_lastPage",
    chapterRight: "settings_keybind_chapterRight",
    chapterLeft: "settings_keybind_chapterLeft",
    exitReader: "settings_keybind_exitReader",
    toggleReadingDirection: "settings_keybind_toggleReadingDirection",
    togglePageStyle: "settings_keybind_togglePageStyle",
    toggleFullscreen: "settings_keybind_toggleFullscreen",
    openSettings: "settings_keybind_openSettings",
    toggleBookmark: "settings_keybind_toggleBookmark",
  };
  function appLanguageOptionLabel(code: AppLanguageCode, systemLabel: string) {
    return appLanguageLabel(code, resolveAppLocale(store.settings.appLanguage), systemLabel);
  }
  function onSelectOutside(e: MouseEvent) {
    if (selectOpen && !(e.target as HTMLElement).closest(".select-wrap")) selectOpen = null;
  }
  $effect(() => {
    document.addEventListener("mousedown", onSelectOutside);
    return () => document.removeEventListener("mousedown", onSelectOutside);
  });
  let splashTriggered = $state(false);
  let showAuthPass     = $state(false);
  let showSocksPass    = $state(false);
  let pinInput         = $state("");
  let pinError = $state<OperationFailure | null>(null);
  let secLoading       = $state(false);
  let secError         = $state<OperationFailure | null>(null);
  let secSaved         = $state<string | null>(null);
  let authUsername     = $state(store.settings.serverAuthUser ?? "");
  let authPassword     = $state(store.settings.serverAuthPass ?? "");
  let socksEnabled     = $state(store.settings.socksProxyEnabled ?? false);
  let socksHost        = $state(store.settings.socksProxyHost ?? "");
  let socksPort        = $state(store.settings.socksProxyPort ?? "1080");
  let socksVersion     = $state(store.settings.socksProxyVersion ?? 5);
  let socksUsername    = $state(store.settings.socksProxyUsername ?? "");
  let socksPassword    = $state(store.settings.socksProxyPassword ?? "");
  let flareEnabled     = $state(store.settings.flareSolverrEnabled ?? false);
  let flareUrl         = $state(store.settings.flareSolverrUrl ?? "http://localhost:8191");
  let flareTimeout     = $state(store.settings.flareSolverrTimeout ?? 60);
  let flareSession     = $state(store.settings.flareSolverrSessionName ?? "epigraph");
  let flareTtl         = $state(store.settings.flareSolverrSessionTtl ?? 15);
  let flareFallback    = $state(store.settings.flareSolverrFallback ?? false);
  let flareLocalAutoStart = $state(store.settings.flareSolverrLocalAutoStart ?? false);
  let flareTestState   = $state<FlareTestState>("idle");
  let flareLocalStatus = $state<LocalFlareSolverrStatus | null>(null);
  let flareLocalBusy   = $state(false);
  let flareDockerStatus = $state<DockerFlareSolverrStatus | null>(null);
  let flareDockerBusy  = $state(false);
  let flareAdvancedOpen = $state(false);
  let flareInstanceChoice = $state<FlareInstance | null>(null);
  const flareTimeoutOptions = $derived([...new Set([10, 20, 30, 60, 90, 120, 180, 300, flareTimeout])].sort((a, b) => a - b));
  // An address on another machine is always a custom instance, whatever is installed here.
  const flareUrlIsHere = $derived(/^(https?:\/\/)?(localhost|127\.0\.0\.1)(:8191)?(\/|$)/i.test(flareUrl.trim() || "localhost"));
  const flareUrlIsBuiltin = $derived(isBuiltinCloudflareSolverUrl(flareUrl));
  const flareInstance = $derived<FlareInstance>(
    flareInstanceChoice
      ?? (flareUrlIsBuiltin ? "builtin" : !flareUrlIsHere ? "custom" : flareDockerStatus?.running ? "docker" : "local"),
  );
  const flareInstanceLabel = $derived($_(
    flareInstance === "builtin" ? "settings_security_flareBuiltin" : flareInstance === "docker" ? "settings_security_flareDocker" : flareInstance === "local" ? "settings_security_flareLocal" : "settings_security_flareCustom",
  ));
  // Epigraph's own solver runs with the app and has no test of its own.
  const flareReady = $derived(flareInstance === "builtin" ? flareUrlIsBuiltin : flareTestState === "ready");
  const flareVersion = $derived(flareInstance === "docker" ? flareDockerStatus?.version?.trim().replace(/^v/i, "") : "");
  const flareMeta = $derived(flareReady
    ? [$_("settings_inline_running"), flareVersion && `v${flareVersion}`].filter(Boolean).join(" · ")
    : flareTestState === "testing" ? $_("settings_inline_testing")
    : flareTestState === "not-reachable" ? $_("settings_inline_notReachable")
    : flareTestState === "check-url" ? $_("settings_inline_checkUrl")
    : "");
  let flareAutoChecked = $state(false);
  function showSaved(key: string) {
    secSaved = key; secError = null;
    setTimeout(() => { if (secSaved === key) secSaved = null; }, 2000);
  }
  let secLoaded        = $state(false);
  async function loadServerSecurity() {
    try {
      const res = await gql<{ settings: {
        authMode: string; authUsername: string;
        socksProxyEnabled: boolean; socksProxyHost: string; socksProxyPort: string;
        socksProxyVersion: number; socksProxyUsername: string;
        flareSolverrEnabled: boolean; flareSolverrUrl: string; flareSolverrTimeout: number;
        flareSolverrSessionName: string; flareSolverrSessionTtl: number;
        flareSolverrAsResponseFallback: boolean;
      }}>(GET_SERVER_SECURITY);
      const s = res.settings;
      const authOn = s.authMode === "BASIC_AUTH";
      updateSettings({ serverAuthEnabled: authOn, serverAuthUser: s.authUsername });
      authUsername  = s.authUsername;
      socksEnabled  = s.socksProxyEnabled;  socksHost    = s.socksProxyHost ?? "";
      socksPort     = s.socksProxyPort ?? "1080"; socksVersion = s.socksProxyVersion;
      socksUsername = s.socksProxyUsername ?? "";
      flareEnabled  = s.flareSolverrEnabled; flareUrl    = s.flareSolverrUrl ?? "";
      flareTimeout  = s.flareSolverrTimeout; flareSession = s.flareSolverrSessionName;
      flareTtl      = s.flareSolverrSessionTtl; flareFallback = s.flareSolverrAsResponseFallback;
      updateSettings({
        socksProxyEnabled: socksEnabled, socksProxyHost: socksHost, socksProxyPort: socksPort,
        socksProxyVersion: socksVersion, socksProxyUsername: socksUsername,
        flareSolverrEnabled: flareEnabled, flareSolverrUrl: flareUrl,
        flareSolverrTimeout: flareTimeout, flareSolverrSessionName: flareSession,
        flareSolverrSessionTtl: flareTtl, flareSolverrFallback: flareFallback,
      });
      secLoaded = true;
    } catch {}
  }
  $effect(() => { if (tab === "security" && !secLoaded) loadServerSecurity(); });
  $effect(() => {
    if (tab === "security" && flareLocalStatus === null && !flareLocalBusy) {
      refreshFlareLocalStatus();
    }
    if (tab === "security" && flareDockerStatus === null && !flareDockerBusy) {
      refreshFlareDockerStatus();
    }
  });
  $effect(() => {
    if (tab !== "security") {
      flareAutoChecked = false;
      return;
    }
    if (!flareEnabled || flareUrlIsBuiltin || flareAutoChecked || flareTestState !== "idle") return;
    flareAutoChecked = true;
    void testFlareSolverr();
  });
  async function enableAuth() {
    if (!authUsername.trim() || !authPassword.trim()) {
      secError = operationFailure(null, "settings_inline_usernamePasswordRequired"); return;
    }
    secLoading = true; secError = null;
    updateSettings({ serverAuthEnabled: true, serverAuthUser: authUsername, serverAuthPass: authPassword });
    try {
      await gql(SET_SERVER_AUTH, { authMode: "BASIC_AUTH", authUsername: authUsername.trim(), authPassword: authPassword.trim() });
      showSaved("auth");
    } catch (e: any) {
      updateSettings({ serverAuthEnabled: false });
      secError = operationFailure(e, "settings_inline_enableAuthFailed");
    } finally { secLoading = false; }
  }
  const authDirty = $derived(authUsername !== (store.settings.serverAuthUser ?? "") || authPassword !== (store.settings.serverAuthPass ?? ""));
  async function toggleAuth() {
    if (store.settings.serverAuthEnabled) await disableAuth();
    else authDraftOpen = !authDraftOpen;
  }
  async function disableAuth() {
    secLoading = true; secError = null;
    try {
      await gql(SET_SERVER_AUTH, { authMode: "NONE", authUsername: "", authPassword: "" });
      updateSettings({ serverAuthEnabled: false, serverAuthUser: "", serverAuthPass: "" });
      authUsername = ""; authPassword = "";
      authDraftOpen = false;
      showSaved("auth");
    } catch (e: any) {
      secError = operationFailure(e, "settings_inline_disableAuthFailed");
    } finally { secLoading = false; }
  }
  function socksAddressText() {
    return socksHost.trim() ? `${socksHost.trim()}:${socksPort.trim() || "1080"}` : "";
  }
  let socksAddressEdit = $state<string | null>(null);
  let socksAddressInvalid = $state(false);
  function readSocksAddress(value: string) {
    const address = parseSocksAddress(value);
    socksHost = address?.host ?? "";
    socksPort = address?.port ?? "1080";
  }
  async function toggleSocksProxy() {
    const next = !socksEnabled;
    socksEnabled = next;
    // Without an address there is nothing to turn on yet: the field opens and saving it enables the proxy.
    if (next && !socksHost.trim()) return;
    if (!next && !store.settings.socksProxyEnabled) return;
    if (!(await saveSocksProxy())) socksEnabled = !next;
  }
  async function commitSocksAddress() {
    if (socksAddressEdit === null) return;
    // What was typed stays in the field to be fixed; the address in use does not change.
    socksAddressInvalid = Boolean(socksAddressEdit.trim()) && parseSocksAddress(socksAddressEdit) === null;
    if (socksAddressInvalid) return;
    readSocksAddress(socksAddressEdit);
    socksAddressEdit = null;
    if (socksHost.trim()) await saveSocksProxy();
  }
  async function saveSocksVersion(version: number) {
    socksVersion = version;
    if (socksHost.trim()) await saveSocksProxy();
  }
  async function saveSocksCredentials() {
    // The server takes the username and the password together, or neither.
    if (Boolean(socksUsername.trim()) !== Boolean(socksPassword.trim()) || !socksHost.trim()) return;
    await saveSocksProxy();
  }
  async function saveSocksProxy(): Promise<boolean> {
    secLoading = true; secError = null;
    try {
      const normalized = normalizeSocksProxyInput({
        enabled: socksEnabled,
        host: socksHost,
        port: socksPort,
        version: socksVersion,
        username: socksUsername,
        password: socksPassword,
      });
      await gql(SET_SOCKS_PROXY, {
        socksProxyEnabled: normalized.enabled, socksProxyHost: normalized.host,
        socksProxyPort: normalized.port, socksProxyVersion: normalized.version,
        socksProxyUsername: normalized.username, socksProxyPassword: normalized.password,
      });
      updateSettings({
        socksProxyEnabled: normalized.enabled, socksProxyHost: normalized.host,
        socksProxyPort: normalized.port, socksProxyVersion: normalized.version,
        socksProxyUsername: normalized.username, socksProxyPassword: normalized.password,
      });
      showSaved("socks");
      return true;
    } catch (e: any) {
      secError = operationFailure(e, "settings_inline_saveSocksFailed");
      return false;
    } finally { secLoading = false; }
  }
  async function saveFlareSolverr(): Promise<boolean> {
    secLoading = true; secError = null;
    try {
      await gql(SET_FLARESOLVERR, {
        flareSolverrEnabled: flareEnabled, flareSolverrUrl: flareUrl.trim(),
        flareSolverrTimeout: flareTimeout, flareSolverrSessionName: flareSession.trim(),
        flareSolverrSessionTtl: flareTtl, flareSolverrAsResponseFallback: flareFallback,
      });
      updateSettings({
        flareSolverrEnabled: flareEnabled, flareSolverrUrl: flareUrl,
        flareSolverrTimeout: flareTimeout, flareSolverrSessionName: flareSession,
        flareSolverrSessionTtl: flareTtl, flareSolverrFallback: flareFallback,
        flareSolverrLocalAutoStart: flareLocalAutoStart,
      });
      showSaved("flare");
      return true;
    } catch (e: any) {
      secError = operationFailure(e, "settings_inline_saveFlareFailed");
      return false;
    } finally { secLoading = false; }
  }
  async function changeFlareTimeout(seconds: number) {
    const previous = flareTimeout;
    selectOpen = null;
    flareTimeout = seconds;
    if (!(await saveFlareSolverr())) flareTimeout = previous;
  }
  async function changeFlareTtl(minutes: number) {
    const previous = flareTtl;
    flareTtl = Math.min(60, Math.max(1, minutes));
    if (flareTtl !== previous && !(await saveFlareSolverr())) flareTtl = previous;
  }
  async function toggleFlareFallback() {
    flareFallback = !flareFallback;
    if (!(await saveFlareSolverr())) flareFallback = !flareFallback;
  }
  async function checkFlare() {
    if (flareInstance === "local") await refreshFlareLocalStatus();
    else if (flareInstance === "docker") await refreshFlareDockerStatus();
    await testFlareSolverr();
  }
  async function commitFlareUrl() {
    if (await saveFlareSolverr()) void testFlareSolverr();
  }
  async function chooseFlareInstance(next: FlareInstance) {
    flareInstanceChoice = next;
    if (next !== "builtin" || flareUrlIsBuiltin) return;
    secLoading = true; secError = null;
    try {
      if (!(await enableBuiltinCloudflareSolver({ replaceConfigured: true }))) throw new Error("built-in solver unavailable");
      flareUrl = store.settings.flareSolverrUrl ?? "";
      flareFallback = false;
      setFlareLocalAutoStart(false);
    } catch (e) {
      flareInstanceChoice = null;
      secError = operationFailure(e, "settings_inline_saveFlareFailed");
    } finally { secLoading = false; }
  }
  function flareDockerStateLabel() {
    if (flareDockerBusy) return translate("settings_inline_checking");
    if (!flareDockerStatus?.installed) return translate("settings_inline_dockerNotFound");
    if (!flareDockerStatus.daemon) return translate("settings_inline_dockerUnavailable");
    return flareDockerStatus.running ? translate("settings_inline_running") : translate("settings_inline_available");
  }
  function setFlareLocalAutoStart(next: boolean) {
    flareLocalAutoStart = next;
    updateSettings({ flareSolverrLocalAutoStart: next });
  }
  function normalizedFlareUrl() {
    const raw = flareUrl.trim() || "http://localhost:8191";
    const url = new URL(raw);
    return `${url.origin}/v1`;
  }
  async function testFlareSolverr({ saveOnReady = false } = {}) {
    flareTestState = "testing";
    let endpoint: string;
    try {
      endpoint = normalizedFlareUrl();
    } catch {
      flareTestState = "check-url";
      return false;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6000);
    try {
      const response = await tauriFetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: "sessions.list" }),
        signal: controller.signal,
      });
      if (!response.ok) {
        flareTestState = "check-url";
        return false;
      }
      const body = await response.json().catch(() => null) as { status?: string } | null;
      flareTestState = body?.status === "ok" ? "ready" : "check-url";
      if (flareTestState === "ready" && saveOnReady) {
        flareEnabled = true;
        await saveFlareSolverr();
      }
      return flareTestState === "ready";
    } catch {
      flareTestState = "not-reachable";
      return false;
    } finally {
      window.clearTimeout(timeout);
    }
  }
  async function refreshFlareLocalStatus() {
    flareLocalBusy = true;
    try {
      flareLocalStatus = await invoke<LocalFlareSolverrStatus>("get_flaresolverr_local_status");
    } catch {
      flareLocalStatus = { installed: false, running: false, path: null, message: translate("settings_inline_notInstalled") };
    } finally {
      flareLocalBusy = false;
    }
  }
  async function startFlareLocal() {
    flareLocalBusy = true;
    try {
      await startLocalFlareSolverrAndEnable({
        timeout: flareTimeout,
        sessionName: flareSession,
        sessionTtl: flareTtl,
        fallback: flareFallback,
      });
      flareUrl = "http://localhost:8191";
      flareEnabled = true;
      flareTestState = "ready";
      await refreshFlareLocalStatus();
    } catch {
      flareTestState = "not-reachable";
      await refreshFlareLocalStatus();
    } finally {
      flareLocalBusy = false;
    }
  }
  async function stopFlareLocal() {
    flareLocalBusy = true;
    try {
      flareLocalStatus = await invoke<LocalFlareSolverrStatus>("stop_flaresolverr_local");
      void testFlareSolverr();
    } catch {
      flareTestState = "check-url";
    } finally {
      flareLocalBusy = false;
    }
  }
  async function openFlareLocalFolder() {
    try {
      await invoke("open_flaresolverr_local_folder");
    } catch {
      addToast({
        kind: "error",
        title: translate("ui_folderUnavailable"),
        body: translate("ui_couldNotOpenTheLocalFlaresolverrFolder"),
      });
    }
  }
  async function openFlareLocalLogs() {
    try {
      await invoke("open_flaresolverr_local_logs");
    } catch {
      addToast({
        kind: "error",
        title: translate("ui_logsUnavailable"),
        body: translate("ui_couldNotOpenTheLocalFlaresolverrLogs"),
      });
    }
  }
  async function refreshFlareDockerStatus() {
    flareDockerBusy = true;
    try {
      flareDockerStatus = await invoke<DockerFlareSolverrStatus>("get_flaresolverr_docker_status");
    } catch {
      flareDockerStatus = { installed: false, daemon: false, running: false, version: null, message: translate("settings_inline_dockerNotFound") };
    } finally {
      flareDockerBusy = false;
    }
  }
  async function startFlareDocker() {
    flareDockerBusy = true;
    try {
      await startDockerFlareSolverrAndEnable({
        timeout: flareTimeout,
        sessionName: flareSession,
        sessionTtl: flareTtl,
        fallback: flareFallback,
      });
      flareUrl = "http://localhost:8191";
      flareEnabled = true;
      flareTestState = "ready";
      await refreshFlareDockerStatus();
    } catch {
      flareTestState = "not-reachable";
      await refreshFlareDockerStatus();
    } finally {
      flareDockerBusy = false;
    }
  }
  async function stopFlareDocker() {
    flareDockerBusy = true;
    try {
      flareDockerStatus = await invoke<DockerFlareSolverrStatus>("stop_flaresolverr_docker");
      void testFlareSolverr();
    } catch {
      flareTestState = "check-url";
    } finally {
      flareDockerBusy = false;
    }
  }
  function startPinEdit() {
    pinInput = store.settings.appLockPin ?? "";
    pinError = null;
    pinEditing = true;
  }
  function togglePinLock() {
    if (store.settings.appLockEnabled || pinEditing) {
      pinEditing = false;
      updateSettings({ appLockEnabled: false });
    } else if ((store.settings.appLockPin?.length ?? 0) >= 4) {
      updateSettings({ appLockEnabled: true });
    } else {
      startPinEdit();
    }
  }
  function onPinKey(event: KeyboardEvent) {
    if (event.key === "Enter") {
      commitPin();
      if (!pinError) pinEditing = false;
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      pinError = null;
      pinEditing = false;
    }
  }
  function onPinBlur() {
    if (!pinEditing) return;
    if (pinInput.length >= 4) commitPin();
    pinError = null;
    pinEditing = false;
  }
  function focusPin(node: HTMLInputElement) { node.focus(); node.select(); }
  function commitPin() {
    const cleaned = pinInput.replace(/\D/g, "").slice(0, 8);
    pinInput = cleaned;
    if (cleaned.length >= 4) {
      updateSettings({ appLockPin: cleaned, appLockEnabled: true }); pinError = null;
    } else {
      pinError = operationFailure(null, "settings_inline_pinHint");
    }
  }
  let trackers:        Tracker[]    = $state([]);
  const trackerPreviewRows = $derived(trackers.map((tracker) => ({
    id: tracker.id,
    name: tracker.name,
    icon: trackerLogoUrl(tracker.name, tracker.icon),
    linked: tracker.isLoggedIn,
    chapter: 12,
  })));
  let trackersLoading: boolean      = $state(false);
  let trackersLoadAttempted: boolean = $state(false);
  let trackersError: OperationFailure | null  = $state(null);
  /** A sign-in or sign-out that failed, shown under its own tracker; the list itself is fine. */
  let trackerFailure = $state.raw<{ trackerId: number; failure: OperationFailure } | null>(null);
  let oauthTrackerId:  number|null  = $state(null);
  let oauthCallbackInput: string    = $state("");
  let oauthSubmitting: boolean      = $state(false);
  let oauthAutoCapturing: boolean   = $state(false);
  let oauthAutoUnlisten: (() => void) | null = null;
  let oauthSessionId: string | null = null;
  let oauthWindowStateUnlisten: (() => void) | null = null;
  let credsTrackerId:  number|null  = $state(null);
  let credsUsername:   string       = $state("");
  let credsPassword:   string       = $state("");
  let credsSubmitting: boolean      = $state(false);
  let loggingOut:      number|null  = $state(null); // trackerId being logged out
  let hardcoverState: HardcoverTrackingState = $state(loadHardcoverState({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  }));
  let hardcoverTokenInput = $state("");
  let hardcoverSubmitting = $state(false);
  let hardcoverError: OperationFailure | null = $state(null);
  let hardcoverAuthOpen = $state(false);
  const connectedTrackerCount = $derived(
    trackers.filter((t) => t.isLoggedIn).length + (hardcoverState.auth.connected ? 1 : 0),
  );
  const activeTrackerDetail = $derived.by(
    () => trackers.find((candidate) => candidate.id === oauthTrackerId || candidate.id === credsTrackerId) ?? null,
  );
  const activeTrackerDetailMode = $derived.by(
    () => (oauthTrackerId !== null ? "oauth" : credsTrackerId !== null ? "credentials" : null),
  );
  async function loadTrackers() {
    trackersLoadAttempted = true;
    trackersLoading = true; trackersError = null; trackerFailure = null;
    try {
      const res = await gql<{ trackers: { nodes: Tracker[] } }>(GET_TRACKERS);
      trackers = res.trackers.nodes;
      cache.set(CACHE_KEYS.TRACKERS, trackers);
    } catch (e: any) {
      trackersError = operationFailure(e, "firstRun.trackers.loadError");
    } finally {
      trackersLoading = false;
    }
  }
  $effect(() => {
    if (tab === "tracking" && !trackersLoadAttempted && !trackersLoading) {
      void loadTrackers();
    }
  });
  $effect(() => {
    if (tab === "tracking") {
      hardcoverState = loadHardcoverState({
        profileId: currentRuntimeProfileId,
        serverUrl: currentRuntimeServerUrl,
      });
    }
  });
  async function submitHardcoverToken() {
    if (!hardcoverTokenInput.trim()) return;
    hardcoverSubmitting = true;
    hardcoverError = null;
    try {
      hardcoverState = await connectHardcover({
        profileId: currentRuntimeProfileId,
        serverUrl: currentRuntimeServerUrl,
      }, hardcoverTokenInput);
      hardcoverTokenInput = "";
      hardcoverAuthOpen = false;
      addToast({ kind: "success", title: translate("ui_hardcoverConnected"), body: hardcoverState.auth.username ?? translate("feedback.novelTrackingReady") });
    } catch (error: any) {
      hardcoverError = operationFailure(error, "settings_inline_couldNotConnectHardcover");
    } finally {
      hardcoverSubmitting = false;
    }
  }
  function disconnectHardcoverAccount() {
    hardcoverState = disconnectHardcover({
      profileId: currentRuntimeProfileId,
      serverUrl: currentRuntimeServerUrl,
    });
    hardcoverTokenInput = "";
    hardcoverError = null;
    hardcoverAuthOpen = false;
    addToast({ kind: "info", title: translate("ui_hardcoverDisconnected") });
  }
  function startHardcoverAuth() {
    closeTrackerDetail();
    hardcoverError = null;
    hardcoverTokenInput = "";
    hardcoverAuthOpen = true;
  }
  function cancelHardcoverAuth() {
    hardcoverTokenInput = "";
    hardcoverError = null;
    hardcoverAuthOpen = false;
  }
  /** Ends the wait for the login window's answer and closes that window if it is still open. */
  function closeOAuthWindow() {
    oauthAutoUnlisten?.();
    oauthAutoUnlisten = null;
    const sessionId = oauthSessionId;
    oauthSessionId = null;
    if (sessionId) void invoke("close_tracker_oauth_window", { sessionId }).catch(() => {});
  }
  async function startOAuth(tracker: Tracker) {
    if (!tracker.authUrl) return;
    const authUrl = (await epigraphMyAnimeListAuthUrl(tracker)) ?? tracker.authUrl;
    trackerFailure = null;
    hardcoverAuthOpen = false;
    credsTrackerId = null;
    credsUsername = "";
    credsPassword = "";
    oauthTrackerId     = tracker.id;
    oauthCallbackInput = "";
    oauthAutoCapturing = true;
    closeOAuthWindow();
    // Only the login window opened here may complete it; other webviews can emit this event too.
    const sessionId = crypto.randomUUID();
    oauthSessionId = sessionId;
    oauthAutoUnlisten = await listen<{ url: string; sessionId?: string }>("tracker-oauth-callback", async (event) => {
      if (oauthTrackerId !== tracker.id || event.payload?.sessionId !== sessionId) return;
      oauthCallbackInput = event.payload.url;
      await submitOAuth();
      closeOAuthWindow();
      oauthAutoCapturing = false;
    });

    try {
      await invoke("open_tracker_oauth_window", { url: authUrl, sessionId });
      // Cancelled while the window was still opening.
      if (oauthSessionId !== sessionId) await invoke("close_tracker_oauth_window", { sessionId }).catch(() => {});
    } catch (error) {
      oauthAutoCapturing = false;
      closeOAuthWindow();
      await openUrl(authUrl);
      trackerFailure = { trackerId: tracker.id, failure: operationFailure(null, "firstRun.trackers.automaticUnavailable") };
    }
  }
  async function submitOAuth() {
    if (!oauthTrackerId || !oauthCallbackInput.trim()) return;
    oauthSubmitting = true;
    trackerFailure = null;
    try {
      const tracker = trackers.find((candidate) => candidate.id === oauthTrackerId) ?? null;
      if (isEpigraphMyAnimeListCallback(oauthCallbackInput)) {
        const trackerId = oauthTrackerId;
        const confirmed = await completeEpigraphMyAnimeListLogin(oauthCallbackInput, async () => {
          const res = await gql<{ trackers: { nodes: Tracker[] } }>(GET_TRACKERS);
          return res.trackers.nodes.some((candidate) => candidate.id === trackerId && candidate.isLoggedIn);
        });
        cache.clear(CACHE_KEYS.TRACKERS);
        await loadTrackers();
        if (!confirmed) trackerFailure = { trackerId, failure: operationFailure(null, "firstRun.trackers.connectionError") };
        oauthTrackerId     = null;
        oauthCallbackInput = "";
        oauthAutoCapturing = false;
        closeOAuthWindow();
        return;
      }
      const callbackUrl = normalizeTrackerOAuthInput(tracker, oauthCallbackInput);
      if (!callbackUrl) {
        trackerFailure = { trackerId: oauthTrackerId, failure: operationFailure(null, "settings_inline_callbackUrlHint") };
        return;
      }
      await gql(LOGIN_TRACKER_OAUTH, {
        trackerId:   oauthTrackerId,
        callbackUrl,
      });
      publishTrackerLogin({ id: oauthTrackerId, name: tracker?.name }, callbackUrl);
      await loadTrackers();
      oauthTrackerId     = null;
      oauthCallbackInput = "";
      oauthAutoCapturing = false;
      closeOAuthWindow();
    } catch (e: any) {
      if (oauthTrackerId) trackerFailure = { trackerId: oauthTrackerId, failure: operationFailure(e, "firstRun.trackers.connectionError") };
    } finally {
      oauthSubmitting = false;
    }
  }
  function cancelOAuth() {
    trackerFailure = null;
    oauthTrackerId = null;
    oauthCallbackInput = "";
    oauthAutoCapturing = false;
    closeOAuthWindow();
  }
  function startCredentials(tracker: Tracker) {
    trackerFailure = null;
    hardcoverAuthOpen = false;
    oauthTrackerId = null;
    oauthCallbackInput = "";
    oauthAutoCapturing = false;
    closeOAuthWindow();
    credsTrackerId = tracker.id;
    credsUsername  = "";
    credsPassword  = "";
  }
  async function submitCredentials() {
    if (!credsTrackerId || !credsUsername.trim() || !credsPassword.trim()) return;
    credsSubmitting = true;
    trackerFailure = null;
    try {
      await gql(LOGIN_TRACKER_CREDENTIALS, {
        trackerId: credsTrackerId,
        username:  credsUsername.trim(),
        password:  credsPassword.trim(),
      });
      await loadTrackers();
      credsTrackerId = null;
      credsUsername  = "";
      credsPassword  = "";
    } catch (e: any) {
      if (credsTrackerId) trackerFailure = { trackerId: credsTrackerId, failure: operationFailure(e, "settings_inline_credentialsRefused") };
    } finally {
      credsSubmitting = false;
    }
  }
  function cancelCredentials() { trackerFailure = null; credsTrackerId = null; credsUsername = ""; credsPassword = ""; }
  async function logoutTracker(trackerId: number) {
    loggingOut = trackerId;
    try {
      await gql(LOGOUT_TRACKER, { trackerId });
      publishTrackerLogout({ id: trackerId, name: trackers.find((candidate) => candidate.id === trackerId)?.name });
      await loadTrackers();
    } catch (e: any) {
      trackerFailure = { trackerId, failure: operationFailure(e, "firstRun.trackers.disconnectError") };
    } finally {
      loggingOut = null;
    }
  }
  function closeTrackerDetail() {
    trackerFailure = null;
    hardcoverAuthOpen = false;
    oauthTrackerId = null;
    oauthCallbackInput = "";
    oauthAutoCapturing = false;
    closeOAuthWindow();
    credsTrackerId = null;
    credsUsername = "";
    credsPassword = "";
  }
  function usesOAuth(t: Tracker): boolean { return !!t.authUrl; }
  type ReleaseInfo = EpigraphReleaseInfo;
  type UpdatePhase =
    | "idle"
    | "downloading"
    | "ready"      // downloaded, awaiting restart
    | "error";
  const IS_WINDOWS = navigator.userAgent.includes("Windows");
  let appVersion      = $state("...");
  let releases        = $state<ReleaseInfo[]>([]);
  let releasesLoading = $state(false);
  let releasesError   = $state<OperationFailure | null>(null);
  let updateCheck     = $state<EpigraphUpdateStatus | null>(null);
  let updateCheckError = $state<OperationFailure | null>(null);
  let updateCheckedAt = $state<number | null>(null);
  let expandedTag     = $state<string | null>(null);
  let updatePhase     = $state<UpdatePhase>("idle");
  let updateError     = $state<OperationFailure | null>(null);
  let dlBytes         = $state(0);
  let dlTotal         = $state<number | null>(null);
  let targetTag       = $state<string | null>(null); // tag being installed
  let releasesLoaded = false; // plain var, not $state, so effect does not re-run on change
  onMount(() => {
    getVersion().then(v => appVersion = v).catch(() => appVersion = "unknown");
  });
  $effect(() => {
    if (tab !== "about") {
      releasesLoaded = false;
      return;
    }
    getVersion().then(v => appVersion = v).catch(() => appVersion = "unknown");
    if (!releasesLoaded) { releasesLoaded = true; loadReleases(); }
  });
  function openUpdatesPanel() {
    openTab("about");
    releasesError = null;
    void loadReleases();
  }
  async function openProjectGithub() {
    await openUrl(EPIGRAPH_GITHUB_URL);
  }
  onMount(() => {
    let disposed = false;
    void listen<{ open: boolean; sessionId?: string }>("tracker-oauth-window-state", (event) => {
      // A login window replaced by another one also closes; only the current one ends the wait.
      if (event.payload.open || event.payload.sessionId !== oauthSessionId) return;
      if (oauthAutoCapturing) {
        oauthAutoCapturing = false;
        closeOAuthWindow();
      }
    }).then((unlisten) => {
      if (disposed) {
        unlisten();
        return;
      }
      oauthWindowStateUnlisten = unlisten;
    });

    return () => {
      disposed = true;
      closeOAuthWindow();
      oauthWindowStateUnlisten?.();
      oauthWindowStateUnlisten = null;
    };
  });
  async function loadReleases() {
    releasesLoading = true; releasesError = null; updateCheckError = null;
    try {
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Request timed out after 10s")), 10_000)
      );
      const [historyResult, updateResult] = await Promise.race([
        Promise.allSettled([
          invoke<ReleaseInfo[]>("list_releases"),
          invoke<EpigraphUpdateStatus>("check_epigraph_update"),
        ]),
        timeout,
      ]);
      if (historyResult.status === "fulfilled") {
        releases = sortEpigraphReleaseHistory(historyResult.value);
      } else {
        releasesError = operationFailure(historyResult.reason, "settings_inline_couldNotFetchReleases");
      }
      if (updateResult.status === "fulfilled") {
        updateCheck = updateResult.value;
        updateCheckedAt = Date.now();
      } else {
        updateCheck = null;
        updateCheckError = operationFailure(updateResult.reason, "settings_inline_couldNotFetchReleases");
      }
    } catch (e: any) {
      releasesError = operationFailure(e, "settings_inline_couldNotFetchReleases");
      updateCheckError = releasesError;
    } finally {
      releasesLoading = false;
    }
  }
  function stripV(v: string) { return v.replace(/^(?:desktop-)?v/, ""); }
  function isCurrentVersion(tag: string) {
    const normalizedTag = normalizeEpigraphVersion(tag);
    const normalizedApp = normalizeEpigraphVersion(appVersion);
    if (normalizedTag && normalizedApp) return normalizedTag === normalizedApp;
    return stripV(tag) === appVersion;
  }
  let onLatestVersion = $derived(updateCheck !== null && !updateCheck.update_available);
  let availableUpdateRelease = $derived.by(() => {
    const matched = releases.find((release) => isAuthorizedEpigraphUpdate(release, updateCheck));
    if (matched) return matched;
    if (!updateCheck?.update_available || !updateCheck.version) return null;
    const normalizedVersion = normalizeEpigraphVersion(updateCheck.version);
    if (!normalizedVersion) return null;
    return {
      tag_name: `desktop-v${normalizedVersion}`,
      name: `v${normalizedVersion}`,
      body: updateCheck.body ?? "",
      published_at: updateCheck.published_at ?? "",
      html_url: `${EPIGRAPH_GITHUB_URL}/releases/tag/desktop-v${normalizedVersion}`,
    };
  });
  function fmtDate(iso: string): string {
    const date = new Date(iso);
    if (!iso || Number.isNaN(date.getTime())) return "";
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return formatAppDate(date, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
  }
  $effect(() => {
    // The listener registers asynchronously; a teardown that wins the race must still release it.
    let disposed = false;
    let unlistenProgress: (() => void) | undefined;
    void listen<{ downloaded: number; total: number | null }>("update-progress", (e) => {
      dlBytes = e.payload.downloaded;
      dlTotal = e.payload.total ?? null;
    }).then((fn) => {
      if (disposed) fn();
      else unlistenProgress = fn;
    }).catch(() => {});
    return () => {
      disposed = true;
      unlistenProgress?.();
    };
  });
  $effect(() => {
    const onUpdateStatus = (event: Event) => {
      const detail = (event as CustomEvent<EpigraphUpdateStatus>).detail;
      if (!detail) return;
      updateCheck = detail;
      updateCheckError = null;
    };
    window.addEventListener("epigraph-update-status", onUpdateStatus);
    return () => window.removeEventListener("epigraph-update-status", onUpdateStatus);
  });
  async function installUpdate(release: ReleaseInfo) {
    if (updatePhase === "downloading") return;
    if (IS_WINDOWS && !isAuthorizedEpigraphUpdate(release, updateCheck)) {
      await openUrl(release.html_url);
      return;
    }
    targetTag   = formatEpigraphDisplayVersion(release.tag_name);
    updatePhase = "downloading";
    updateError = null;
    dlBytes     = 0;
    dlTotal     = null;
    try {
      if (IS_WINDOWS) {
        // The native handoff stops the runtime itself, only after the signed download succeeded.
        await invoke("download_and_install_update", { expectedVersion: updateCheck?.version ?? release.tag_name });
        updatePhase = "ready";
      } else {
        await openUrl(release.html_url);
        updatePhase = "idle";
        targetTag   = null;
      }
    } catch (e: any) {
      updateError = operationFailure(e, "settings_inline_updateFailed");
      updatePhase = "error";
    }
  }
  async function restartNow() {
    await invoke("restart_app");
  }
  function cancelUpdate() {
    updatePhase = "idle";
    updateError = null;
    targetTag   = null;
    dlBytes     = 0;
    dlTotal     = null;
  }
  function triggerSplash() {
    splashTriggered = true;
    setTimeout(() => splashTriggered = false, 200);
    (window as any).__epigraphShowSplash?.();
  }
  let contentSources:        Source[] = $state([]);
  let contentSourcesLoading: boolean  = $state(false);
  let newTagInput:           string   = $state("");
  let sourceSearch:          string   = $state("");
  $effect(() => {
    if (tab === "content") void loadContentSources();
  });
  async function loadContentSources() {
    contentSourcesLoading = true;
    try {
      const d = await gql<{ sources: { nodes: Source[] } }>(GET_SOURCES);
      contentSources = d.sources.nodes.filter(s => s.id !== "0");
    } catch (e) { console.error(e); }
    finally { contentSourcesLoading = false; }
  }
  function addTag() {
    const t = newTagInput.trim().toLowerCase();
    if (!t) return;
    const tags = store.settings.nsfwFilteredTags ?? [];
    if (!tags.includes(t)) updateSettings({ nsfwFilteredTags: [...tags, t] });
    newTagInput = "";
  }
  function removeTag(tag: string) {
    updateSettings({ nsfwFilteredTags: (store.settings.nsfwFilteredTags ?? []).filter(t => t !== tag) });
  }
  function resetTags() {
    updateSettings({ nsfwFilteredTags: [] });
  }
  function toggleSourceAllowed(ids: string[]) {
    const allowed = store.settings.nsfwAllowedSourceIds ?? [];
    const blocked = store.settings.nsfwBlockedSourceIds ?? [];
    const allAllowed = ids.every(id => allowed.includes(id));
    if (allAllowed) {
      updateSettings({ nsfwAllowedSourceIds: allowed.filter(x => !ids.includes(x)) });
    } else {
      updateSettings({
        nsfwAllowedSourceIds: [...allowed.filter(x => !ids.includes(x)), ...ids],
        nsfwBlockedSourceIds: blocked.filter(x => !ids.includes(x)),
      });
    }
  }
  function toggleSourceBlocked(ids: string[]) {
    const allowed = store.settings.nsfwAllowedSourceIds ?? [];
    const blocked = store.settings.nsfwBlockedSourceIds ?? [];
    const allBlocked = ids.every(id => blocked.includes(id));
    if (allBlocked) {
      updateSettings({ nsfwBlockedSourceIds: blocked.filter(x => !ids.includes(x)) });
    } else {
      updateSettings({
        nsfwBlockedSourceIds: [...blocked.filter(x => !ids.includes(x)), ...ids],
        nsfwAllowedSourceIds: allowed.filter(x => !ids.includes(x)),
      });
    }
  }
  interface ContentSourceGroup {
    name:    string;
    iconUrl: string;
    isNsfw:  boolean;
    sources: Source[];
  }
  const contentSourceGroups = $derived.by(() => {
    const map = new Map<string, ContentSourceGroup>();
    for (const s of contentSources) {
      const key = s.name;
      if (!map.has(key)) map.set(key, { name: s.name, iconUrl: s.iconUrl, isNsfw: s.isNsfw, sources: [] });
      map.get(key)!.sources.push(s);
    }
    return Array.from(map.values());
  });
  function sourceRuleGroups(ruleIds: readonly string[] | undefined) {
    const ids = new Set(ruleIds ?? []);
    return contentSourceGroups.filter((group) => group.sources.every((source) => ids.has(source.id)));
  }
  const blockedSourceGroups = $derived(sourceRuleGroups(store.settings.nsfwBlockedSourceIds));
  const allowedSourceGroups = $derived(sourceRuleGroups(store.settings.nsfwAllowedSourceIds));
  const sourceRuleQuery = $derived(sourceSearch.trim().toLowerCase());
  function sourceMatches(group: ContentSourceGroup) {
    return !sourceRuleQuery || group.sources.some((source) =>
      source.displayName.toLowerCase().includes(sourceRuleQuery) || source.lang.toLowerCase().includes(sourceRuleQuery));
  }
  const activeRuleGroups = $derived(contentSourceRulesMode === "blocked" ? blockedSourceGroups : allowedSourceGroups);
  const shownRuleGroups = $derived(activeRuleGroups.filter(sourceMatches));
  const addableRuleGroups = $derived(sourceRuleQuery
    ? contentSourceGroups.filter((group) => !activeRuleGroups.includes(group) && sourceMatches(group))
    : []);
  function toggleSourceRule(group: ContentSourceGroup) {
    const ids = group.sources.map((source) => source.id);
    if (contentSourceRulesMode === "blocked") toggleSourceBlocked(ids);
    else toggleSourceAllowed(ids);
  }
  function sourceGroupLanguage(group: ContentSourceGroup) {
    return group.sources.length > 1 ? "multi" : group.sources[0].lang;
  }
  function sourceLanguageCount(code: string) {
    return contentSources.filter((source) => source.lang.toLowerCase() === code.toLowerCase()).length;
  }
</script>
<main class="settings-page n-shell epigraph-port--settings" class:settings-page--first-run={firstRunPane !== null} class:settings-page--external-nav={navigationMode === "external"} out:leaveView|global>
  {#if firstRunPane !== null}<AppTopbar className="n-topbar--settings">
    {#snippet center()}
      <form
        class="n-search n-search--settings"
        role="search"
        aria-label={$_("settings_inline_searchSettings")}
        onsubmit={submitSettingsSearch}
        onfocusin={handleSettingsSearchFocusIn}
        onfocusout={handleSettingsSearchFocusOut}
      >
        <span class="n-search__icon" aria-hidden="true"><MagnifyingGlass size={16} /></span>
        <input
          class="n-search__input"
          role="combobox"
          aria-expanded={store.searchOpen}
          aria-controls="epigraph-search-results"
          aria-activedescendant={store.searchOpen ? store.searchActiveResultId ?? undefined : undefined}
          aria-autocomplete="list"
          aria-label={$_("settings_inline_searchSettings")}
          placeholder={$_("settings_inline_searchSettingsPlaceholder")}
          bind:this={settingsSearchInputEl}
          value={settingsSearchQuery}
          autocomplete="off"
          spellcheck="false"
          onclick={handleSettingsSearchFocusIn}
          oninput={(event) => {
            settingsSearchQuery = (event.currentTarget as HTMLInputElement).value;
            setSearchQuery(settingsSearchQuery);
            handleSettingsSearchInput();
            if (settingsSearchQuery.trim()) openSearchPalette("settings", settingsSearchQuery);
          }}
          onkeydown={handleSettingsSearchKeydown}
        />
      </form>
      <span class="settings-search-live" aria-live="polite">{settingsSearchAnnouncement}</span>
    {/snippet}
    {#snippet right()}
      <ActivityButton />
      <button class="n-icon-btn" aria-label={$_("settings_inline_openAboutSettings")} type="button" onclick={() => openTab("about")}>
        <Info size={16} weight="light" />
      </button>
      <WindowControlsInline />
    {/snippet}
  </AppTopbar>{/if}
  {#if firstRunPane === null && navigationMode === "embedded"}
    <SettingsSidebarContent
      groups={settingsNavGroups}
      activeSection={tab}
      bind:query={settingsNavQuery}
      results={finderResults}
      onFind={indexSettings}
      onOpenResult={openFinderResult}
      themeName={themeLabel(previewThemeId ?? (systemThemeChoice ? "system" : store.settings.theme))}
      appVersion={appVersion}
      updateMessage={updateCheck?.update_available ? $_("settings_sidebar_updateAvailable", { version: updateCheck.version }) : ""}
      onSelect={(section) => openTab(section as Tab)}
      onCheckUpdates={openUpdatesPanel}
      onOpenProject={openProjectGithub}
    />
  {/if}

  <div
    class="settings-workbench"
    class:settings-workbench--first-run={firstRunPane !== null}
    use:routeArrivalOnChange={{
      key: tab + (themeEditor ? "/theme" : tab === "reader" && readerPage !== "main" ? "/" + readerPage : ""),
      order: settingsNavGroups.flatMap((group) => group.items).findIndex((entry) => entry.id === tab),
      enabled: firstRunPane === null,
    }}
  >
    {#if themeEditor}
      {@render themeEditor(true)}
    {/if}
    <section class="settings-pane-shell" hidden={Boolean(themeEditor)} bind:this={contentBodyEl} onscroll={rememberPaneScroll}>
      {#if firstRunPane === null}<header class="settings-pane-header" class:settings-pane-header--appearance={tab === "appearance"}>
        <div>
          <h1 class="settings-pane-header__title" id="settingsPaneTitle">{tab === "reader" && readerPageTitle ? readerPageTitle : currentTabMeta.label}</h1>
          {#if tab !== "about"}<p class="settings-pane-header__desc" id="settingsPaneDesc">{tab === "reader" && readerPageDescription ? readerPageDescription : currentTabMeta.desc}</p>{/if}
        </div>
        {#if tab === "appearance"}
          <div class="settings-appearance-actions">
            <button class="settings-appearance-action settings-appearance-action--accent" type="button" onclick={() => onOpenThemeEditor?.(null)}>
              <Plus size={15} aria-hidden="true" />{$_("settings_inline_newTheme")}
            </button>
            <input type="file" accept=".json,application/json" hidden bind:this={themeImportInput} onchange={pickThemeFile} data-testid="settings-theme-import-file" />
            <button class="settings-appearance-action settings-appearance-action--quiet settings-appearance-action--import" type="button" onclick={() => themeImportInput?.click()}>
              <DownloadSimple size={15} aria-hidden="true" />{$_("settings_appearance_importTheme")}
            </button>
            <div class="settings-theme-gallery-controls">
              <button class="settings-theme-gallery-arrow" class:is-end={themeGalleryAtStart} type="button" aria-label={$_("settings_appearance_previousThemes")} onclick={() => scrollThemeGallery(-1)}>
                <CaretLeft size={15} weight="bold" aria-hidden="true" />
              </button>
              <button class="settings-theme-gallery-arrow" class:is-end={themeGalleryAtEnd} type="button" aria-label={$_("settings_appearance_nextThemes")} onclick={() => scrollThemeGallery(1)}>
                <CaretRight size={15} weight="bold" aria-hidden="true" />
              </button>
            </div>
          </div>
        {:else if tab === "reader" && readerPage !== "main"}
          <div class="settings-appearance-actions">
            {#if readerPage === "presets"}
              <button type="button" class="settings-appearance-action settings-appearance-action--accent" onclick={() => novelCustomizationPane?.startPreset()}><Plus size={14} aria-hidden="true" />{$_("settings_novelStyle_saveLook")}</button>
            {:else if readerPage === "replace"}
              <button type="button" class="settings-appearance-action settings-appearance-action--accent" onclick={() => novelCustomizationPane?.startRule()}><Plus size={14} aria-hidden="true" />{$_("settings_novelStyle_addRule")}</button>
            {:else if readerPage === "code"}
              <button type="button" class="settings-appearance-action settings-appearance-action--quiet" onclick={() => novelCustomizationPane?.chooseImportFile()}>{$_("settings_novelStyle_importFile")}</button>
            {/if}
          </div>
        {:else if tab === "keybinds"}
          <div class="settings-appearance-actions">
            <button class="settings-appearance-action settings-appearance-action--quiet" type="button" onclick={resetKeybinds}>
              {$_("settings_inline_resetAll")}
            </button>
          </div>
        {/if}
      </header>{/if}

      <div
        class="settings-main-columns"
        class:settings-main-columns--first-run={firstRunPane !== null}
      >
      <div class="settings-pane-body content-body" use:enterOnChange={firstRunPane === null ? null : tab}>
        <section
          class="settings-pane"
          class:is-active={tab === "general"}
          data-settings-pane="general"
          hidden={tab !== "general"}
          aria-hidden={tab !== "general"}
        >
          {#if shouldRenderPane("general")}
          <div class="settings-grid">
            <div class="settings-card" data-preview-anchor="startup">
              <p class="settings-card__title">{$_("settings.general.startup.title")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.appLanguage.label")}</p>
                  </div>
                  <div class="select-wrap" id="general-app-language">
                    <button class="select-btn select-btn--wide" type="button" onclick={() => toggleSelect("general-app-language")}>
                      <span>{appLanguageOptionLabel(store.settings.appLanguage, $_("settings.general.appLanguage.system"))}</span>
                      <svg class="select-caret" class:open={selectOpen === "general-app-language"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "general-app-language"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each APP_LANGUAGE_OPTIONS as option}
                          <button
                            class="select-option"
                            class:active={(store.settings.appLanguage ?? "system") === option.code}
                            type="button"
                            onclick={() => {
                              updateSettings({ appLanguage: option.code });
                              selectOpen = null;
                            }}
                          >
                            {appLanguageOptionLabel(option.code, $_("settings.general.appLanguage.system"))}
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.launchLibrary")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.launchLibraryHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.launchIntoLibrary}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.launchIntoLibrary}
                    aria-label={$_("settings.general.startup.launchLibrary")}
                    onclick={() => updateSettings({ launchIntoLibrary: !store.settings.launchIntoLibrary })}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.closeToBackground")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.closeToBackgroundHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.closeToBackground}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.closeToBackground}
                    aria-label={$_("settings.general.startup.closeToBackground")}
                    onclick={() => updateSettings({ closeToBackground: !store.settings.closeToBackground })}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.keepReachable")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.keepReachableHint")}</p>
                    {#if keepReachableError}
                      <p class="settings-mini-row__hint" role="alert">{$_("settings.general.startup.keepReachableError")}</p>
                    {/if}
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={keepReachable}
                    type="button"
                    role="switch"
                    aria-checked={keepReachable}
                    aria-label={$_("settings.general.startup.keepReachable")}
                    disabled={keepReachableSaving}
                    onclick={() => void toggleKeepReachable()}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.autoStartServer")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.autoStartServerHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.autoStartServer}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.autoStartServer}
                    aria-label={$_("settings.general.startup.autoStartServer")}
                    onclick={() => updateSettings({ autoStartServer: !store.settings.autoStartServer })}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.serverStandby")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.serverStandbyHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.localServerStandbyEnabled}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.localServerStandbyEnabled}
                    aria-label={$_("settings.general.startup.serverStandby")}
                    onclick={() => updateSettings({ localServerStandbyEnabled: !store.settings.localServerStandbyEnabled })}
                  ></button>
                </div>
                <div class="settings-subgroup" class:is-disabled={!store.settings.localServerStandbyEnabled}>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.startup.standbyAfter")}</p>
                    </div>
                    <div class="select-wrap" id="general-server-standby-idle">
                      <button class="select-btn" type="button" onclick={() => toggleSelect("general-server-standby-idle")}>
                        <span>{idleTimeoutLabel(store.settings.localServerStandbyIdleMin)}</span>
                        <svg class="select-caret" class:open={selectOpen === "general-server-standby-idle"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                      </button>
                      {#if selectOpen === "general-server-standby-idle"}
                        <div class="select-menu" {@attach fitVerticalMenu}>
                          {#each [5, 10, 15, 30] as minutes}
                            <button
                              class="select-option"
                              class:active={(store.settings.localServerStandbyIdleMin ?? 10) === minutes}
                              type="button"
                              onclick={() => {
                                updateSettings({ localServerStandbyIdleMin: minutes });
                                selectOpen = null;
                              }}
                            >
                              {idleTimeoutLabel(minutes)}
                            </button>
                          {/each}
                        </div>
                      {/if}
                    </div>
                  </div>
                </div>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.startup.idleTimeout")}</p>
                      <p class="settings-mini-row__hint">{$_("settings.general.startup.idleTimeoutHint")}</p>
                    </div>
                    <div class="select-wrap" id="general-idle-timeout">
                      <button class="select-btn" type="button" onclick={() => toggleSelect("general-idle-timeout")}>
                        <span>{idleTimeoutLabel(store.settings.idleTimeoutMin)}</span>
                        <svg class="select-caret" class:open={selectOpen === "general-idle-timeout"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                      </button>
                      {#if selectOpen === "general-idle-timeout"}
                        <div class="select-menu" {@attach fitVerticalMenu}>
                          {#each [0, 1, 2, 5, 10, 15, 30] as value}
                            <button
                              class="select-option"
                              class:active={Number(store.settings.idleTimeoutMin ?? 5) === value}
                              type="button"
                              onclick={() => {
                                updateSettings({ idleTimeoutMin: value });
                                selectOpen = null;
                              }}
                            >
                              {idleTimeoutLabel(value)}
                            </button>
                          {/each}
                        </div>
                      {/if}
                    </div>
                  </div>
              </div>
            </div>

            <div class="settings-card" data-preview-anchor="notifications">
              <p class="settings-card__title">{$_("ui_notifications")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.notifyLibrary")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.notifyLibraryHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.notifyLibraryUpdates}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.notifyLibraryUpdates}
                    aria-label={$_("settings.general.startup.notifyLibrary")}
                    onclick={() => updateSettings({ notifyLibraryUpdates: !store.settings.notifyLibraryUpdates })}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.notifyExtensions")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.notifyExtensionUpdates}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.notifyExtensionUpdates}
                    aria-label={$_("settings.general.startup.notifyExtensions")}
                    onclick={() => updateSettings({ notifyExtensionUpdates: !store.settings.notifyExtensionUpdates })}
                  ></button>
                </div>
              </div>
            </div>

            <div class="settings-card" data-preview-anchor="discord">
              <p class="settings-card__title">{$_("settings.general.startup.discord")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.showReadingActivity")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.discordHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.discordRpc}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.discordRpc}
                    aria-label={$_("settings.general.startup.discord")}
                    onclick={() => updateSettings({ discordRpc: !store.settings.discordRpc })}
                  ></button>
                </div>
                <div class="settings-subgroup" class:is-disabled={!store.settings.discordRpc} aria-label={$_("settings.general.startup.discord")} role="group">
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.startup.discordPrivateMode")}</p>
                      <p class="settings-mini-row__hint">{$_("settings.general.startup.discordPrivateModeHint")}</p>
                    </div>
                    <button
                      class="settings-toggle"
                      class:is-on={store.settings.discordRpcPrivateMode}
                      type="button"
                      role="switch"
                      aria-checked={store.settings.discordRpcPrivateMode}
                      aria-label={$_("settings.general.startup.discordPrivateMode")}
                      disabled={!store.settings.discordRpc}
                      onclick={() => updateSettings({ discordRpcPrivateMode: !store.settings.discordRpcPrivateMode })}
                    ></button>
                  </div>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.startup.discordShowTitle")}</p>
                    </div>
                    <button
                      class="settings-toggle"
                      class:is-on={store.settings.discordRpcShowTitle}
                      type="button"
                      role="switch"
                      aria-checked={store.settings.discordRpcShowTitle}
                      aria-label={$_("settings.general.startup.discordShowTitle")}
                      disabled={!store.settings.discordRpc}
                      onclick={() => updateSettings({ discordRpcShowTitle: !store.settings.discordRpcShowTitle })}
                    ></button>
                  </div>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.startup.discordShowCover")}</p>
                      <p class="settings-mini-row__hint">{$_("settings.general.startup.discordShowCoverHint")}</p>
                    </div>
                    <button
                      class="settings-toggle"
                      class:is-on={store.settings.discordRpcShowCover}
                      type="button"
                      role="switch"
                      aria-checked={store.settings.discordRpcShowCover}
                      aria-label={$_("settings.general.startup.discordShowCover")}
                      disabled={!store.settings.discordRpc}
                      onclick={() => updateSettings({ discordRpcShowCover: !store.settings.discordRpcShowCover })}
                    ></button>
                  </div>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.startup.discordImproveCovers")}</p>
                      <p class="settings-mini-row__hint">{$_("settings.general.startup.discordImproveCoversHint")}</p>
                    </div>
                    <button
                      class="settings-toggle"
                      class:is-on={store.settings.discordRpcImproveCovers}
                      type="button"
                      role="switch"
                      aria-checked={store.settings.discordRpcImproveCovers}
                      aria-label={$_("settings.general.startup.discordImproveCovers")}
                      disabled={!store.settings.discordRpc}
                      onclick={() => updateSettings({ discordRpcImproveCovers: !store.settings.discordRpcImproveCovers })}
                    ></button>
                  </div>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.startup.discordShowProgress")}</p>
                    </div>
                    <button
                      class="settings-toggle"
                      class:is-on={store.settings.discordRpcShowProgress}
                      type="button"
                      role="switch"
                      aria-checked={store.settings.discordRpcShowProgress}
                      aria-label={$_("settings.general.startup.discordShowProgress")}
                      disabled={!store.settings.discordRpc}
                      onclick={() => updateSettings({ discordRpcShowProgress: !store.settings.discordRpcShowProgress })}
                    ></button>
                  </div>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings.general.profiles.title")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.profiles.active")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.profiles.activeHint")}</p>
                  </div>
                    <div class="select-wrap" id="general-profile">
                      <button class="select-btn" type="button" onclick={() => toggleSelect("general-profile")}>
                        <span>{nextLaunchProfileSummary}</span>
                        <svg class="select-caret" class:open={selectOpen === "general-profile"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                      </button>
                      {#if selectOpen === "general-profile"}
                        <div class="select-menu" {@attach fitVerticalMenu}>
                          {#each profileOptions as profile (profile.id)}
                            <button
                              class="select-option"
                              class:active={persistedDefaultProfileId === profile.id}
                              type="button"
                              onclick={() => {
                                setDefaultLocalProfile(profile.id);
                                selectOpen = null;
                              }}
                            >
                              {profileName(profile.label)} :{profile.port}
                            </button>
                          {/each}
                        </div>
                      {/if}
                    </div>
                </div>
                {#if normalizeCustomLocalProfiles(store.settings.customLocalProfiles).length > 0}
                  <div class="settings-card__stack settings-profile-list" data-testid="custom-profile-list">
                    {#each normalizeCustomLocalProfiles(store.settings.customLocalProfiles) as profile (profile.id)}
                      {@const meta = getLocalProfileMeta(profile.id, store.settings.customLocalProfiles)}
                      {#if meta}
                        <div class="settings-row settings-mini-row">
                          <div class="settings-mini-row__body">
                            <p class="settings-mini-row__label">{meta.label}</p>
                            {@render profileResetHint(meta.id, meta.serverUrl)}
                          </div>
                          <div class="settings-profile-actions">
                            {#if profileDataDeleteConfirmId !== meta.id}
                              <button
                                class="n-btn n-btn--sm n-btn-ghost"
                                type="button"
                                disabled={currentRuntimeProfileId === meta.id}
                                title={currentRuntimeProfileId === meta.id ? $_("settings.general.profiles.deleteActiveTitle") : $_("settings.general.profiles.deleteTitle")}
                                onclick={() => deleteLocalProfileFromSettings(meta.id)}
                              >
                                {$_("common.delete")}
                              </button>
                            {/if}
                            {@render profileResetButtons(meta.id, meta.label)}
                          </div>
                        </div>
                      {/if}
                    {/each}
                  </div>
                {/if}

                <div class="settings-row settings-mini-row" class:settings-row--stacked={profileCreateOpen} data-testid="create-local-profile">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.profiles.create")}</p>
                    {#if profileCreateOpen}<p class="settings-mini-row__hint">{$_("settings.general.profiles.createHint")}</p>{/if}
                  </div>
                  {#if profileCreateOpen}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div class="settings-profile-form" onkeydown={onProfileCreateKey}>
                      <input
                        class="settings-text-input settings-input-line__grow"
                        bind:value={profileCreateLabel}
                        placeholder={$_("settings.general.profiles.namePlaceholder")}
                        aria-label={$_("settings.general.profiles.namePlaceholder")}
                        spellcheck="false"
                        use:focusInput
                      />
                      <input
                        class="settings-text-input settings-text-input--short"
                        value={profileCreatePort}
                        inputmode="numeric"
                        placeholder="4867"
                        aria-label={$_("settings.general.profiles.port")}
                        oninput={(event) => {
                          profileCreatePort = event.currentTarget.value.replace(/\D/g, "").slice(0, 5);
                          event.currentTarget.value = profileCreatePort;
                        }}
                      />
                      <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={closeProfileCreate}>{$_("ui_cancel")}</button>
                      <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={createLocalProfileFromSettings} disabled={!profileCreatePort.trim()}>
                        {$_("common.create")}
                      </button>
                    </div>
                  {:else}
                    <button class="n-btn n-btn--sm n-btn-ghost" type="button" bind:this={profileCreateButton} onclick={() => (profileCreateOpen = true)}>
                      <Plus size={15} aria-hidden="true" />{$_("settings.general.profiles.new")}
                    </button>
                  {/if}
                  {#if profileCreateError}
                    <p class="settings-mini-row__hint settings-mini-row__hint--bad" role="alert">{presentOperationFailure(profileCreateError, $_)}</p>
                  {/if}
                </div>

                <div class="settings-row settings-mini-row" data-testid="reset-local-profile">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.profiles.reset")}</p>
                    {@render profileResetHint(persistedDefaultProfileId, $_("settings.general.profiles.resetHint"))}
                  </div>
                  <div class="settings-profile-actions">
                    {@render profileResetButtons(persistedDefaultProfileId, "")}
                  </div>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings.general.startup.redoSetup")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.general.startup.redoSetupAction")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.general.startup.redoSetupHint")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={redoFirstRun}>
                    {$_("settings.general.startup.redoSetupStart")}
                  </button>
                </div>
              </div>
            </div>
            <div class="settings-card settings-card--wide settings-desktop-defaults">
              <p class="settings-card__title">{$_("settings.general.desktop.title")}</p>
                <div class="settings-card__stack">
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.desktop.serverUrl")}</p>
                      <p class="settings-mini-row__hint">
                        {serverUrlManagedByProfile
                          ? $_("settings.general.desktop.serverManagedHint")
                          : $_("settings.general.desktop.serverBaseHint")}
                      </p>
                    </div>
                    <input
                      class="settings-text-input"
                      value={currentRuntimeServerUrl}
                      oninput={(event) => {
                        if (!serverUrlManagedByProfile) updateSettings({ serverUrl: event.currentTarget.value });
                      }}
                      placeholder="http://localhost:4567"
                      spellcheck="false"
                      readonly={serverUrlManagedByProfile}
                    />
                  </div>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings.general.desktop.sourceLanguage")}</p>
                      <p class="settings-mini-row__hint">{$_("settings.general.desktop.sourceLanguageHint")}</p>
                    </div>
                    <div class="select-wrap" id="source-language">
                      <button class="select-btn" type="button" onclick={() => toggleSelect("source-language")}>
                        <span>{preferredLanguages.find((lang) => lang.code === preferredLanguage)?.label}</span>
                        <svg class="select-caret" class:open={selectOpen === "source-language"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                      </button>
                      {#if selectOpen === "source-language"}
                        <div class="select-menu" {@attach fitVerticalMenu}>
                          {#each preferredLanguages as lang (lang.code)}
                            <button class="select-option" class:active={preferredLanguage === lang.code} type="button" onclick={() => { updateSettings({ preferredExtensionLang: lang.code }); selectOpen = null; }}>{lang.label}</button>
                          {/each}
                        </div>
                      {/if}
                    </div>
                  </div>
                </div>
                <div class="settings-card__footer settings-card__footer--split" style="margin-top:16px">
                  <div class="settings-meta-card">
                    <span class="settings-meta-card__label">{$_("settings.general.desktop.currentSession")}</span>
                    <span class="settings-meta-card__value">{currentSessionProfileSummary}</span>
                    <span class="settings-meta-card__hint">{currentRuntimeServerUrl}</span>
                  </div>
                  <div class="settings-meta-card">
                    <span class="settings-meta-card__label">{$_("settings.general.desktop.nextLaunch")}</span>
                    <span class="settings-meta-card__value">{nextLaunchProfileSummary}</span>
                    <span class="settings-meta-card__hint">{nextLaunchProfileMeta?.serverUrl ?? currentRuntimeServerUrl}</span>
                  </div>
                </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "appearance"}
          data-settings-pane="appearance"
          hidden={tab !== "appearance"}
          aria-hidden={tab !== "appearance"}
        >
          {#if shouldRenderPane("appearance")}
          <div class="settings-grid">
            <div class="settings-card settings-card--wide">
              <div class="settings-theme-gallery" aria-label={$_("settings_appearance_themeChoices")} onscroll={readThemeGalleryEnds} bind:this={themeGalleryEl}>
                {#each BUILTIN_THEMES as theme (theme.id)}
                  {@const themeName = builtinThemeLabel(theme, $_)}
                  <article class="settings-theme-choice" data-testid="settings-theme-card">
                    <button
                      class="settings-theme-select"
                      class:is-selected={!systemThemeChoice && (store.settings.theme ?? "nocturne") === theme.id}
                      type="button"
                      aria-pressed={!systemThemeChoice && (store.settings.theme ?? "nocturne") === theme.id}
                      onclick={() => selectBuiltinTheme(theme.id)}
                    >
                      <span class="settings-theme-art" style={`--ep-bg-canvas:${theme.swatches[0]};--ep-bg-base:${theme.swatches[1]};--ep-accent:${theme.swatches[2]};--ep-ink-1:${theme.swatches[3]}`} aria-hidden="true">
                        <span class="pv-sb"></span><span class="pv-dt pv-dt--1"></span><span class="pv-dt pv-dt--2"></span><span class="pv-dt pv-dt--3"></span><span class="pv-ln pv-ln--1"></span><span class="pv-ln pv-ln--2"></span><span class="pv-ac"></span>
                      </span>
                      <span class="settings-theme-name">{themeName}{#if !systemThemeChoice && (store.settings.theme ?? "nocturne") === theme.id}<Check class="settings-theme-check" size={12} weight="bold" aria-hidden="true" />{/if}</span>
                      <span class="settings-theme-description">{builtinThemeDescription(theme, $_)}</span>
                    </button>
                    <button class="settings-theme-preview-action" type="button" aria-label={`${$_("settings_inline_preview")} ${themeName}`} onclick={() => previewTheme(theme.id)}><Eye size={14} aria-hidden="true" />{$_("settings_inline_preview")}</button>
                  </article>
                {/each}
                <article class="settings-theme-choice" data-testid="settings-theme-card">
                  <button
                    class="settings-theme-select"
                    class:is-selected={systemThemeChoice}
                    type="button"
                    aria-pressed={systemThemeChoice}
                    onclick={() => { systemThemeChoice = true; previewThemeId = null; onSelectSystemTheme(); }}
                  >
                    <span class="settings-theme-art settings-theme-art--system" aria-hidden="true"><span class="pv-sb"></span><span class="pv-dt pv-dt--1"></span><span class="pv-dt pv-dt--2"></span><span class="pv-dt pv-dt--3"></span><span class="pv-ln pv-ln--1"></span><span class="pv-ln pv-ln--2"></span><span class="pv-ac"></span></span>
                    <span class="settings-theme-name">{$_("ui_system")}</span>
                    <span class="settings-theme-description">{$_("settings_appearance_followsWindows")}</span>
                  </button>
                  <button class="settings-theme-preview-action" type="button" aria-label={`${$_("settings_inline_preview")} ${$_("ui_system")}`} onclick={() => previewTheme("system")}><Eye size={14} aria-hidden="true" />{$_("settings_inline_preview")}</button>
                </article>
                {#each store.settings.customThemes ?? [] as custom (custom.id)}
                  {@const card = savedThemeCard(custom)}
                  <article class="settings-theme-choice" data-testid="settings-theme-card">
                    <button
                      class="settings-theme-select"
                      class:is-selected={!systemThemeChoice && store.settings.theme === custom.id}
                      type="button"
                      aria-pressed={!systemThemeChoice && store.settings.theme === custom.id}
                      onclick={() => selectBuiltinTheme(custom.id)}
                    >
                      <span class="settings-theme-art" style={card.art} aria-hidden="true"><span class="pv-sb"></span><span class="pv-dt pv-dt--1"></span><span class="pv-dt pv-dt--2"></span><span class="pv-dt pv-dt--3"></span><span class="pv-ln pv-ln--1"></span><span class="pv-ln pv-ln--2"></span><span class="pv-ac"></span></span>
                      <span class="settings-theme-name">{custom.name}</span>
                      <span class="settings-theme-description">{card.description}</span>
                    </button>
                    <button class="settings-theme-preview-action" type="button" aria-label={`${$_("settings_inline_preview")} ${custom.name}`} onclick={() => previewTheme(custom.id)}><Eye size={14} aria-hidden="true" />{$_("settings_inline_preview")}</button>
                    <button
                      class="settings-theme-menu-action"
                      type="button"
                      aria-label={$_("settings_appearance_options", { theme: custom.name })}
                      aria-haspopup="menu"
                      aria-expanded={savedThemeMenu?.theme.id === custom.id}
                      onclick={(event) => openSavedThemeMenu(event, custom)}
                    ><DotsThree size={16} weight="bold" aria-hidden="true" /></button>
                  </article>
                {/each}
                <article class="settings-theme-choice settings-theme-choice--new">
                  <button
                    class="settings-theme-select"
                    type="button"
                    aria-label={$_("settings_appearance_createTheme")}
                    onclick={() => onOpenThemeEditor?.(null)}
                  >
                    <span class="settings-theme-art settings-theme-art--new" aria-hidden="true"><Plus size={22} /></span>
                    <span class="settings-theme-name">{$_("settings_inline_newTheme")}</span>
                    <span class="settings-theme-description">{$_("settings_appearance_newThemeHint")}</span>
                  </button>
                </article>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_appearance_color")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_appearance_accent")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_appearance_accentHint")}</p>
                  </div>
                  <div class="settings-accent-dots" role="radiogroup" aria-label={$_("settings_appearance_accentColor")}>
                    {#each APPEARANCE_ACCENT_HUES as hue (hue)}
                      <button
                        type="button"
                        class="settings-accent-dot"
                        class:is-selected={activeAccentHue === hue}
                        aria-label={$_("settings_appearance_accentHue", { hue })}
                        aria-pressed={activeAccentHue === hue}
                        style={`--swatch: var(--ep-accent-swatch-${hue})`}
                        onclick={() => updateSettings({ accentHue: hue })}
                      ></button>
                    {/each}
                  </div>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_appearance_text")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_appearance_interfaceSize")}</p>
                  </div>
                  <div class="settings-scale-slider">
                    <input
                      type="range"
                      min="85"
                      style:--fill={(interfaceSizePct - 85) / 30}
                      max="115"
                      step="5"
                      value={interfaceSizePct}
                      aria-label={$_("settings_appearance_interfaceSize")}
                      oninput={(event) => updateSettings({ uiZoom: Number(event.currentTarget.value) / 100 })}
                    />
                    <span class="settings-scale-val">{interfaceSizePct}%</span>
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_appearance_titleFont")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_appearance_titleFontHint")}</p>
                  </div>
                  <div class="select-wrap" id="appearance-title-font">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("appearance-title-font")}>
                      <span>{activeTitleFontLabel}</span>
                      <svg class="select-caret" class:open={selectOpen === "appearance-title-font"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "appearance-title-font"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each APPEARANCE_TITLE_FONTS as font (font.id)}
                          <button
                            class="select-option"
                            class:active={activeTitleFont === font.id}
                            type="button"
                            onclick={() => {
                              updateSettings({ titleFont: font.id });
                              selectOpen = null;
                            }}
                          >
                            {font.label}
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_appearance_motion")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_appearance_reduceMotion")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_appearance_reduceMotionHint")}</p>
                  </div>
                  <button
                    role="switch"
                    aria-checked={!animationsOn}
                    aria-label={$_("settings_appearance_reduceMotion")}
                    class="settings-toggle"
                    class:is-on={!animationsOn}
                    type="button"
                    onclick={() => updateSettings({ uiAnimations: !animationsOn })}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_appearance_coverGlow")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_appearance_coverGlowHint")}</p>
                  </div>
                  <button
                    role="switch"
                    aria-checked={coverGlowOn}
                    aria-label={$_("settings_appearance_coverGlow")}
                    class="settings-toggle"
                    class:is-on={coverGlowOn}
                    type="button"
                    onclick={() => updateSettings({ coverGlow: !coverGlowOn })}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_appearance_blurDialogs")}</p>
                  </div>
                  <button
                    role="switch"
                    aria-checked={blurDialogsOn}
                    aria-label={$_("settings_appearance_blurDialogs")}
                    class="settings-toggle"
                    class:is-on={blurDialogsOn}
                    type="button"
                    onclick={() => updateSettings({ blurDialogs: !blurDialogsOn })}
                  ></button>
                </div>
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "reader"}
          data-settings-pane="reader"
          hidden={tab !== "reader"}
          aria-hidden={tab !== "reader"}
        >
          {#if shouldRenderPane("reader")}
          {#if readerPage === "main" || readerPage === "controls"}
          <div class="settings-subtabs" role="tablist" aria-label={$_("settings_readerPane_tabs")}>
            <button type="button" role="tab" aria-selected={readerSubtab === "comics"} class="settings-subtab" class:is-active={readerSubtab === "comics"} onclick={() => { if (readerPage !== "controls") readerPage = "main"; readerSubtab = "comics"; }}>{$_("library_sections_comics")}</button>
            <button type="button" role="tab" aria-selected={readerSubtab === "novels"} class="settings-subtab" class:is-active={readerSubtab === "novels"} onclick={() => (readerSubtab = "novels")}>{$_("ui_novels")}</button>
            <button type="button" role="tab" aria-selected={readerSubtab === "books"} class="settings-subtab" class:is-active={readerSubtab === "books"} onclick={() => { if (readerPage !== "controls") readerPage = "main"; readerSubtab = "books"; }}>{$_("common_books")}</button>
          </div>
          {/if}
          {#if readerPage === "controls"}
            <ReaderChromeSettings kind={readerKind} />
          {:else if readerPage !== "main" && readerSubtab === "novels"}
            <NovelCustomizationSettings bind:this={novelCustomizationPane} page={readerPage} />
          {:else}
            <ReaderSettings reader={readerSubtab} bind:tts={readerTts} openPage={openReaderPage} />
          {/if}
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "library"}
          data-settings-pane="library"
          hidden={tab !== "library"}
          aria-hidden={tab !== "library"}
        >
          {#if shouldRenderPane("library")}
          <div class="settings-grid">
            <div class="settings-card" data-preview-anchor="library-display">
              <p class="settings-card__title">{$_("settings_inline_display")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_defaultLayout")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_defaultLayoutHint")}</p>
                  </div>
                  <div class="n-inline-segmented">
                    {#each [["grid", "library_display_grid"], ["compact_grid", "library_display_compact"], ["list", "library_display_list"]] as [mode, label]}
                      <button class="n-inline-segment" class:is-selected={store.settings.libraryViewMode === mode} type="button" onclick={() => updateSettings({ libraryViewMode: mode as Settings["libraryViewMode"] })}>{$_(label)}</button>
                    {/each}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_density")}</p>
                  </div>
                  <div class="n-inline-segmented">
                    {#each [["compact", $_("settings_inline_compact")], ["default", $_("settings_inline_default")], ["comfort", $_("settings_inline_comfort")]] as [preset, label] (preset)}
                      <button class="n-inline-segment" class:is-selected={(store.settings.libraryDensityPreset ?? "default") === preset} type="button" onclick={() => updateSettings({ libraryDensityPreset: preset as any })}>{label}</button>
                    {/each}
                  </div>
                </div>
                <div class="settings-row settings-mini-row settings-mini-row--density-inline">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_preferredItemsPerRow")}</p>
                  </div>
                  <div
                    class="settings-density-slider settings-density-slider--inline"
                    class:is-disabled={store.settings.libraryViewMode === "list"}
                    style={`--settings-density-progress:${getLibraryDensitySliderProgress(store.settings.libraryPreferredGridColumns)};`}
                  >
                    <div class="scale-row settings-density-slider__controls">
                      <div class="settings-density-slider__track">
                        <div class="settings-density-slider__line" aria-hidden="true"></div>
                        <div class="settings-density-slider__steps" aria-hidden="true">
                          {#each LIBRARY_DENSITY_OPTIONS as option}
                            <span
                              class="settings-density-slider__step"
                              class:is-active={store.settings.libraryPreferredGridColumns === option}
                            ></span>
                          {/each}
                        </div>
                        <div class="settings-density-slider__knob" aria-hidden="true"></div>
                        <input
                          type="range"
                          min="0"
                          max={LIBRARY_DENSITY_OPTIONS.length - 1}
                          step="1"
                          value={getLibraryDensityOptionIndex(store.settings.libraryPreferredGridColumns)}
                          oninput={handleLibraryDensitySliderInput}
                          class="scale-slider settings-density-slider__range"
                          disabled={store.settings.libraryViewMode === "list"}
                          aria-label={$_("settings_inline_preferredItemsPerRow")}
                        />
                      </div>
                      <div class="settings-density-slider__readout" aria-hidden="true">
                        {libraryDensityOptionLabel(store.settings.libraryPreferredGridColumns)}
                      </div>
                    </div>
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_libraryStart")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_libraryStartHint")}</p>
                  </div>
                  <div class="n-inline-segmented">
                    {#each LIBRARY_START_OPTIONS as option}
                      <button class="n-inline-segment" class:is-selected={store.settings.defaultLibrarySection === option.id} type="button" onclick={() => updateSettings({ defaultLibrarySection: option.id })}>{$_(option.label)}</button>
                    {/each}
                  </div>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_inline_metadataOverlays")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_showProgress")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_showProgressHint")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.libraryShowProgress ?? true} aria-label={$_("settings_inline_showProgress")} class="settings-toggle" class:is-on={store.settings.libraryShowProgress ?? true} type="button" onclick={() => updateSettings({ libraryShowProgress: !(store.settings.libraryShowProgress ?? true) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_showCounts")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.libraryShowCounts ?? true} aria-label={$_("settings_inline_showCounts")} class="settings-toggle" class:is-on={store.settings.libraryShowCounts ?? true} type="button" onclick={() => updateSettings({ libraryShowCounts: !(store.settings.libraryShowCounts ?? true) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_showOutlines")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.libraryShowCardOutline ?? false} aria-label={$_("settings_inline_showOutlines")} class="settings-toggle" class:is-on={store.settings.libraryShowCardOutline ?? false} type="button" onclick={() => updateSettings({ libraryShowCardOutline: !(store.settings.libraryShowCardOutline ?? false) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_cropCovers")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_cropCoversHint")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.libraryCropCovers ?? true} aria-label={$_("settings_inline_cropCovers")} class="settings-toggle" class:is-on={store.settings.libraryCropCovers ?? true} type="button" onclick={() => updateSettings({ libraryCropCovers: !(store.settings.libraryCropCovers ?? true) })}></button>
                </div>
              </div>
            </div>

            <div class="settings-card" data-preview-anchor="library-updates">
              <p class="settings-card__title">{$_("settings_inline_libraryUpdates")}</p>
              <p class="settings-card__intro settings-card__intro--quiet">{$_("settings_library_updatesSkipNote")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_automaticUpdates")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_automaticUpdatesHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.autoLibraryUpdatesEnabled}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.autoLibraryUpdatesEnabled}
                    aria-label={$_("settings_inline_automaticLibraryUpdates")}
                    onclick={() => updateSettings({ autoLibraryUpdatesEnabled: !store.settings.autoLibraryUpdatesEnabled })}
                  ></button>
                </div>
                <div class="settings-subgroup">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_updateInterval")}</p>
                  </div>
                  <div class="select-wrap" id="library-update-interval">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("library-update-interval")}>
                      <span>{libraryUpdateIntervalLabel(store.settings.libraryUpdateIntervalHours)}</span>
                      <svg class="select-caret" class:open={selectOpen === "library-update-interval"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "library-update-interval"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each [6, 12, 24, 48] as hours}
                          <button
                            class="select-option"
                            class:active={(store.settings.libraryUpdateIntervalHours ?? 12) === hours}
                            type="button"
                            onclick={() => {
                              updateSettings({ libraryUpdateIntervalHours: hours });
                              selectOpen = null;
                            }}
                          >
                            {libraryUpdateIntervalLabel(hours)}
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_comicsIntensity")}</p>
                    <p class="settings-mini-row__hint">{libraryUpdateIntensityHint(store.settings.libraryUpdateIntensity)}</p>
                  </div>
                  <div class="select-wrap" id="library-update-intensity">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("library-update-intensity")}>
                      <span>{libraryUpdateIntensityLabel(store.settings.libraryUpdateIntensity)}</span>
                      <svg class="select-caret" class:open={selectOpen === "library-update-intensity"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "library-update-intensity"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each ["eco", "balanced", "fast"] as intensity}
                          <button
                            class="select-option"
                            class:active={(store.settings.libraryUpdateIntensity ?? "balanced") === intensity}
                            type="button"
                            onclick={() => {
                              updateSettings({ libraryUpdateIntensity: intensity as Settings["libraryUpdateIntensity"] });
                              selectOpen = null;
                            }}
                          >
                            {libraryUpdateIntensityLabel(intensity as Settings["libraryUpdateIntensity"])}
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_onlyUpdateOngoingNovels")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.onlyUpdateOngoingNovels}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.onlyUpdateOngoingNovels}
                    aria-label={$_("settings_inline_onlyUpdateOngoingNovels")}
                    onclick={() => updateSettings({ onlyUpdateOngoingNovels: !store.settings.onlyUpdateOngoingNovels })}
                  ></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_downloadNewNovelChapters")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.downloadNewNovelChapters}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.downloadNewNovelChapters}
                    aria-label={$_("settings_inline_downloadNewNovelChapters")}
                    onclick={() => updateSettings({ downloadNewNovelChapters: !store.settings.downloadNewNovelChapters })}
                  ></button>
                </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_askBeforeLibraryRefresh")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_askBeforeLibraryRefreshHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={askBeforeLibraryRefresh}
                    type="button"
                    role="switch"
                    aria-checked={askBeforeLibraryRefresh}
                    aria-label={$_("settings_inline_askBeforeLibraryRefresh")}
                    onclick={() => {
                      const profileId = store.runtimeResolvedLocalProfileId;
                      setAskBeforeLibraryRefresh(profileId, !askBeforeLibraryRefresh);
                      askBeforeLibraryRefresh = shouldAskBeforeLibraryRefresh(profileId);
                    }}
                  ></button>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_inline_booksDefaults")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_defaultBooksTypeFilter")}</p>
                  </div>
                  <div class="select-wrap" id="books-type-filter">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("books-type-filter")}>
                      <span>{$_(BOOKS_TYPE_OPTIONS.find((option) => option.id === store.settings.booksLibraryUi.typeFilter)?.label ?? BOOKS_TYPE_OPTIONS[0].label)}</span>
                      <svg class="select-caret" class:open={selectOpen === "books-type-filter"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "books-type-filter"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each BOOKS_TYPE_OPTIONS as option}
                          <button
                            class="select-option"
                            class:active={store.settings.booksLibraryUi.typeFilter === option.id}
                            type="button"
                            onclick={() => {
                              updateSettings({ booksLibraryUi: { ...store.settings.booksLibraryUi, typeFilter: option.id as BooksLibraryTypeFilter } });
                              selectOpen = null;
                            }}
                          >
                            {$_(option.label)}
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_defaultBooksReadingStatus")}</p>
                  </div>
                  <div class="select-wrap" id="books-status-filter">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("books-status-filter")}>
                      <span>{$_(BOOKS_FILTER_LABEL_KEYS[store.settings.booksLibraryUi.statusFilter] ?? "library_filter_allBooks")}</span>
                      <svg class="select-caret" class:open={selectOpen === "books-status-filter"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "books-status-filter"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each BOOKS_FILTER_OPTIONS as option}
                          <button
                            class="select-option"
                            class:active={store.settings.booksLibraryUi.statusFilter === option.id}
                            onclick={() => {
                              updateSettings({
                                booksLibraryUi: { ...store.settings.booksLibraryUi, statusFilter: option.id as BooksLibraryStatusFilter },
                              });
                              selectOpen = null;
                            }}
                          >
                            {$_(BOOKS_FILTER_LABEL_KEYS[option.id] ?? option.label)}
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
              </div>
            </div>

            <section class="settings-card" data-preview-anchor="library-refresh-scope" aria-labelledby="settings-library-comics-update">
              <h2 class="settings-card__title" id="settings-library-comics-update">{$_("settings_library_comics_to_update")}</h2>
              {#if catsError}
                <p class="settings-card__intro" role="alert">{presentOperationFailure(catsError, $_)}</p>
              {/if}
              {#each updateComicCategories as category (category.id)}
                {@const included = category.includeInUpdate !== "EXCLUDE"}
                {@const count = category.mangas?.nodes.filter((manga) => manga.inLibrary).length}
                <button class="settings-update-category" type="button" role="checkbox" aria-checked={included}
                  aria-label={category.name} disabled={catsLoading || pendingComicUpdates.has(category.id)}
                  onclick={() => void toggleComicFolderUpdates(category)}>
                  <span class="settings-update-category__check" aria-hidden="true">{#if included}<Check size={13} weight="bold" />{/if}</span>
                  <span>{category.name}</span>
                  {#if count !== undefined}<span class="settings-cat-inline-row__count">{count === 1 ? $_("settings_library_workOne") : $_("settings_library_worksCount", { count })}</span>{/if}
                </button>
              {:else}
                {#if !catsLoading && !catsError}<p class="settings-card__intro">{$_("settings_inline_noCategoriesYet")}</p>{/if}
              {/each}
            </section>

            <section class="settings-card" aria-labelledby="settings-library-books-update">
              <h2 class="settings-card__title" id="settings-library-books-update">{$_("settings_library_books_to_update")}</h2>
              {#each sortedBooksCategories as category (category.id)}
                {@const included = normalizeBooksCategoryUpdateRule(category.includeInUpdate) !== "EXCLUDE"}
                {@const count = booksCategoryCounts.get(category.id) ?? 0}
                <button class="settings-update-category" type="button" role="checkbox" aria-checked={included}
                  aria-label={category.name} onclick={() => toggleBooksFolderUpdates(category)}>
                  <span class="settings-update-category__check" aria-hidden="true">{#if included}<Check size={13} weight="bold" />{/if}</span>
                  <span>{category.name}</span>
                  <span class="settings-cat-inline-row__count">{count === 1 ? $_("settings_library_workOne") : $_("settings_library_worksCount", { count })}</span>
                </button>
              {:else}
                <p class="settings-card__intro">{$_("settings_inline_noCategoriesYet")}</p>
              {/each}
            </section>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_inline_history")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_readingHistory")}</p>
                    <p class="settings-mini-row__hint">{clearAsk === "history" ? $_("settings_inline_clearHistoryQuestion") : $_("settings_inline_historyEntriesHint", { count: store.history.length })}</p>
                  </div>
                  {@render clearButtons("history", $_("settings_inline_clear"), clearHistory, store.history.length === 0)}
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_wipeAllData")}</p>
                    <p class="settings-mini-row__hint">{$_(clearAsk === "wipe" ? "settings_inline_wipeAllDataQuestion" : "settings_inline_wipeAllDataHint")}</p>
                  </div>
                  {@render clearButtons("wipe", $_("settings_inline_wipe"), wipeAllData)}
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_inline_analyzeLibrary")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_library_tasteProfile")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_analyzeLibraryHint")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={analyzeLibraryNow}>
                    {$_("settings_inline_analyzeLibraryAction")}
                  </button>
                </div>
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "performance"}
          data-settings-pane="performance"
          hidden={tab !== "performance"}
          aria-hidden={tab !== "performance"}
        >
          {#if shouldRenderPane("performance")}
          <div class="settings-grid">
            <div class="settings-card" data-preview-anchor="performance-mode">
              <p class="settings-card__title">{$_("settings.mode")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.performanceMode")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.ecoDescription")}</p>
                  </div>
                  <div class="n-inline-segmented">
                    {#each [["eco","settings_inline_eco"],["balanced","ui_balanced"],["fast","settings_inline_fast"]] as [v, l]}
                      <button class="n-inline-segment" class:is-selected={(store.settings.performanceMode ?? "balanced") === v} type="button" onclick={() => updateSettings({ performanceMode: v as any })}>{$_(l)}</button>
                    {/each}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_animations")}</p>
                    <p class="settings-mini-row__hint">{animationsChoice === "system" ? $_("settings_inline_animationsSystem") : animationsChoice === "on" ? $_("settings.animations.alwaysOn") : $_("settings.animations.pageTransitionsOff")}</p>
                  </div>
                  <div class="n-inline-segmented">
                    {#each [["system","ui_system"],["on","common_on"],["reduced","settings.animations.reduced"]] as const as [v, l] (v)}
                      <button class="n-inline-segment" class:is-selected={animationsChoice === v} type="button" onclick={() => updateSettings({ uiAnimations: v === "system" ? undefined : v === "on" })}>{$_(l)}</button>
                    {/each}
                  </div>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_inline_rendering")}</p>
              <div class="settings-card__stack">
                {#if gpuSettingSupported}
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_gpuAcceleration")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_gpuAccelerationHint")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.gpuAcceleration} aria-label={$_("settings_inline_gpuAcceleration")} class="settings-toggle" class:is-on={store.settings.gpuAcceleration} type="button" onclick={toggleGpuAcceleration}></button>
                </div>
                {/if}
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_renderLimit")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.pagesDecodedInMemory")}</p>
                  </div>
                  <div class="select-wrap" id="perf-render-limit">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("perf-render-limit")}>
                      <span>{(store.settings.renderLimit ?? 48) === 48 ? $_("library_display_auto") : `${store.settings.renderLimit}`}</span>
                      <svg class="select-caret" class:open={selectOpen === "perf-render-limit"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "perf-render-limit"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each [[48,"library_display_auto"],[12,"12"],[24,"24"],[96,"96"],[200,"200"]] as [v, l]}
                          <button class="select-option" class:active={(store.settings.renderLimit ?? 48) === v} type="button" onclick={() => { updateSettings({ renderLimit: Number(v) }); selectOpen = null; }}>{v === 48 ? $_("library_display_auto") : l}</button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_animatedSplashCards")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.splashCards ?? true} aria-label={$_("settings_inline_animatedSplashCards")} class="settings-toggle" class:is-on={store.settings.splashCards ?? true} type="button" onclick={() => updateSettings({ splashCards: !(store.settings.splashCards ?? true) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("ui_compactSidebar")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.compactSidebar ?? false} aria-label={$_("ui_compactSidebar")} class="settings-toggle" class:is-on={store.settings.compactSidebar ?? false} type="button" onclick={() => updateSettings({ compactSidebar: !(store.settings.compactSidebar ?? false) })}></button>
                </div>
              </div>
            </div>

            <div class="settings-card" data-testid="settings-session-cache" data-preview-anchor="session-cache">
              <div class="settings-card__head">
                <p class="settings-card__title">{$_("settings_inline_sessionCache")}</p>
                <button class="n-btn n-btn--sm n-btn-ghost settings-quiet-head-action" type="button" onclick={refreshPerfMetrics}>{$_("common_refresh")}</button>
              </div>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_cacheEntries")}</p>
                  </div>
                  <span class="perf-stat">{perfSnapshot?.cacheEntries ?? 0}</span>
                </div>
                {#if perfSnapshot && perfSnapshot.cacheEntries > 0}
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings_inline_oldestEntry")}</p>
                    </div>
                    <span class="perf-stat">{fmtAge(perfSnapshot.oldestEntryMs).toLocaleLowerCase()}</span>
                  </div>
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings_inline_newestEntry")}</p>
                    </div>
                    <span class="perf-stat">{fmtAge(perfSnapshot.newestEntryMs).toLocaleLowerCase()}</span>
                  </div>
                {/if}
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings.clearCache")}</p>
                    <p class="settings-mini-row__hint">{$_("settings.cacheRegenerated")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={handleClearCache}>{$_("settings_inline_clear")}</button>
                </div>
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "keybinds"}
          data-settings-pane="keybinds"
          hidden={tab !== "keybinds"}
          aria-hidden={tab !== "keybinds"}
        >
          {#if shouldRenderPane("keybinds")}
          <div class="settings-grid">
            <div class="settings-card settings-card--wide" data-preview-anchor="shortcuts">
              <p class="settings-card__title">{$_("settings_nav_app")}</p>
              <div class="settings-card__stack">
                {#each APP_SHORTCUT_ROWS as item (item.label)}
                  <div class="settings-row settings-mini-row" role="group" aria-label={$_(item.label)}
                    onpointerenter={() => previewKeys = item.keys} onpointerleave={() => previewKeys = []}>
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_(item.label)}</p>
                    </div>
                    <span class="settings-shortcut-text">
                      {#each item.keys as part, idx (idx)}
                        {#if idx > 0}<span class="settings-shortcut-plus">+</span>{/if}
                        <span>{part}</span>
                      {/each}
                    </span>
                  </div>
                {/each}
              </div>
            </div>
            <div class="settings-card settings-card--wide">
              <p class="settings-card__title">{$_("settings_nav_reader")}</p>
              <div class="settings-card__stack">
                {#each Object.keys(KEYBIND_LABELS) as key (key)}
                  {@const k = key as keyof Keybinds}
                  {@const isListening = listeningKey === k}
                  {@const isDefault   = store.settings.keybinds[k] === DEFAULT_KEYBINDS[k]}
                  {@const parts = formatKeybindParts(store.settings.keybinds[k])}
                  <div class="settings-row settings-mini-row" role="group" aria-label={$_(KEYBIND_LABEL_KEYS[k])}
                    onpointerenter={() => previewKeys = parts} onpointerleave={() => previewKeys = []}>
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_(KEYBIND_LABEL_KEYS[k])}</p>
                      {#if keybindNote?.key === k}
                        <p class="settings-mini-row__hint settings-keybind-note" class:is-warn={keybindNote.warn} role="status">{keybindNote.text}</p>
                      {/if}
                    </div>
                    <div class="settings-keybind-actions">
                      <button class="settings-shortcut-button" class:listening={isListening} type="button"
                        onfocus={() => previewKeys = parts} onblur={() => { previewKeys = []; if (isListening) listeningKey = null; }}
                        onclick={() => startListen(k)}>
                        {#if isListening}
                          {$_("ui_pressKey")}
                        {:else}
                          <span class="settings-shortcut-text">
                            {#each parts as part, idx (idx)}
                              {#if idx > 0}<span class="settings-shortcut-plus">+</span>{/if}
                              <span>{part}</span>
                            {/each}
                          </span>
                        {/if}
                      </button>
                      {#if !isDefault}
                        <button class="n-btn n-btn--sm n-btn-ghost settings-mini-action" type="button" onclick={() => setKeybind(k, DEFAULT_KEYBINDS[k])} title={$_("settings_inline_reset")}>{$_("settings_inline_reset")}</button>
                      {/if}
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "storage"}
          data-settings-pane="storage"
          hidden={tab !== "storage"}
          aria-hidden={tab !== "storage"}
        >
          {#if shouldRenderPane("storage")}
          <div class="settings-grid settings-storage-grid">

            <!-- Ã¢â€â‚¬Ã¢â€â‚¬ Migration banner Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ -->
            <!-- Ã¢â€â‚¬Ã¢â€â‚¬ Disk Usage Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ -->
            <div class="settings-card settings-card--wide">
              <div class="settings-card__head">
                <div class="settings-storage-headline">
                  <span class="sr-only">{$_("settings.storage.usage")}</span>
                  {#if storageHeadlineShown}
                    <strong>{storageUsageSummary.usedBytes > 0 ? fmtBytes(storageUsageSummary.usedBytes) : "0 B"}</strong>
                    <span>{storageUsageSummary.freeLabel ? $_("settings.storage.used", { free: storageUsageSummary.freeLabel }) : (storageUsageSummary.usageLabel === "No storage path configured." ? $_("settings.storage.noPath") : storageUsageSummary.usageLabel)}</span>
                  {/if}
                </div>
                <button class="n-btn n-btn--sm n-btn-ghost settings-storage-quiet-link" type="button" onclick={openStorageLimit}>
                  {advStorageOpen && storageAdvancedSource === "limit" ? $_("settings_about_hide") : store.settings.storageLimitGb === null ? $_("settings.storage.setLimit") : $_("settings.storage.editLimit")}
                </button>
              </div>
              {#if storageError}
                <div class="settings-state">
                  {#if serverAway(storageError)}
                    <NocturneState layout="compact" tone="warning" icon="plug" title={$_("firstRun_shell_serverUnavailable")} body={$_("settings_storage_serverAwayBody")} actions={[{ label: $_("setup_retry"), onClick: () => void refreshStoragePaths() }]} />
                  {:else}
                    <NocturneState layout="compact" tone="danger" icon="warning" title={$_("settings.storage.loadError")} body={presentOperationFailure(storageError, $_)} actions={[{ label: $_("setup_retry"), onClick: () => void refreshStoragePaths() }]} />
                  {/if}
                </div>
              {:else if isExternalServer}
                <div class="settings-state">
                  <NocturneState layout="compact" tone="info" icon="info" eyebrow={$_("settings.nav.storage")} title={$_("settings.storage.unavailable")} body={$_("settings.storage.externalUnavailableBody")} />
                </div>
              {:else}
                {#if storageUsageSummary.capBytes > 0}
                  <div class="settings-storage-seg" role="meter" aria-label={$_("settings.storage.scanned")}
                    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(storageUsageSummary.pct)}>
                    {#each storageSegments as segment (segment.key)}
                      <i class="seg-{segment.tone}" style:flex={segment.bytes}></i>
                    {/each}
                    <i class="seg-free" style:flex={Math.max(0, storageUsageSummary.capBytes - storageUsageSummary.usedBytes)}></i>
                  </div>
                  <div class="settings-storage-legend">
                    {#each storageSegments as segment (segment.key)}
                      <span><i class="dot dot--{segment.tone}"></i>{segment.label}<b>{fmtBytes(segment.bytes)}</b></span>
                    {/each}
                  </div>
                {/if}
                {#if advStorageOpen && storageAdvancedSource === "limit"}
                <div class="settings-reveal" data-testid="settings-storage-limit">
                  <p class="settings-reveal__label">{$_("settings.storage.warnWhenReached")}</p>
                  <div class="settings-reveal__field">
                    <input
                      class="settings-text-input settings-text-input--short"
                      bind:value={storageLimitInput}
                      inputmode="decimal"
                      placeholder="GB"
                      spellcheck="false"
                      aria-label={$_("settings.storage.warnWhenReached")}
                      onkeydown={(event) => event.key === "Enter" && applyStorageLimit()}
                      use:focusEl
                    />
                    <button class="ep-link ep-link--accent" type="button" onclick={applyStorageLimit}>{$_("common.save")}</button>
                  </div>
                  <p class="settings-reveal__note">{$_("settings.storage.warnWhenReachedHint")}</p>
                  <p class="settings-reveal__label">{$_("settings.storage.extraScanPaths")}</p>
                  {#each extraScanDirs as dir (dir)}
                    <div class="settings-reveal__line">
                      <span class="settings-reveal__path" title={dir}>{dir}</span>
                      <button class="ep-link ep-link--danger" type="button" onclick={() => removeExtraScanDir(dir)}>{$_("common.remove")}</button>
                    </div>
                  {/each}
                  <div class="settings-reveal__field">
                    <input
                      class="settings-text-input settings-reveal__grow"
                      bind:value={newScanDir}
                      placeholder={$_("ui_pathToDir")}
                      spellcheck="false"
                      aria-label={$_("settings.storage.additionalScanPath")}
                      onkeydown={(event) => event.key === "Enter" && addExtraScanDir()}
                    />
                    <button class="ep-link ep-link--accent" type="button" onclick={addExtraScanDir} disabled={!newScanDir.trim() || extraScanDirs.includes(newScanDir.trim())}>{$_("common.add")}</button>
                  </div>
                  <p class="settings-reveal__note">{$_("settings.storage.additionalScanPathHint")}</p>
                </div>
                {/if}
              {/if}
            </div>

            <div class="settings-card">
              <div class="settings-card__head settings-storage-group-head">
                <p class="settings-card__title">{$_("settings.storage.locations")}</p>
                <button class="n-btn n-btn--sm n-btn-ghost settings-storage-quiet-link" type="button" onclick={openStoragePaths}>
                  {advStorageOpen && storageAdvancedSource === "paths" ? $_("settings_about_hide") : $_("settings.storage.editPaths")}
                </button>
              </div>
              {#if isExternalServer}
                <p class="settings-card__intro">{$_("settings.storage.externalPathsHint")}</p>
              {/if}
              <div class="settings-card__stack">
                {#each [
                  { kind: "downloads" as const, label: $_("shell.navigation.downloads"), path: confirmedDownloadsPath || defaultDownloadsPath, empty: $_("settings.storage.notConfigured") },
                  { kind: "local" as const, label: $_("settings.storage.books"), path: confirmedLocalSourcePath, empty: $_("settings_storage_notChosen") },
                ] as location (location.kind)}
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{location.label}</p>
                      <p class="settings-mini-row__hint" class:settings-storage-path={!!location.path}>{location.path || location.empty}</p>
                    </div>
                    <div class="settings-storage-location-actions">
                      {#if location.path && !isExternalServer}
                        <button class="settings-storage-folder" type="button" title={$_("settings.storage.openFolder")} aria-label={$_("settings.storage.openFolder")} onclick={() => void openUrl(location.path).catch(() => {})}>
                          <FolderSimple size={15} />
                        </button>
                      {/if}
                      <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => isExternalServer ? openStoragePaths() : browseSettingsPath(location.kind)} disabled={pathsSaving || !pathsRead}>{$_("settings.storage.change")}</button>
                    </div>
                  </div>
                {/each}
              </div>
              {#if pathsError}
                <p class="settings-mini-row__hint settings-storage-path-status" role="alert" style="color:var(--ep-danger)">{presentOperationFailure(pathsError, $_)}</p>
              {:else if pathsSaved}
                <p class="settings-mini-row__hint settings-storage-path-status" style="color:var(--ep-accent)">{$_("settings.storage.pathsSaved")}</p>
              {/if}
              {#if !pathsRead && !storageLoading && !storageError}
                <button class="ep-link" type="button" onclick={refreshStoragePaths}>{$_("common_refresh")}</button>
              {/if}
              
              {#if advStorageOpen && storageAdvancedSource === "paths"}
                <div class="settings-reveal" data-testid="settings-storage-paths">
                  <p class="settings-reveal__label">{$_("settings.storage.downloadsPath")}</p>
                  <div class="settings-reveal__field">
                    <input
                      class="settings-text-input settings-reveal__grow"
                      class:path-input-error={!!pathsFieldError.dl}
                      bind:value={downloadsPathInput}
                      placeholder={isExternalServer ? $_("settings.storage.serverDefault") : (defaultDownloadsPath || $_("settings.storage.defaultLocation"))}
                      spellcheck="false"
                      aria-label={$_("settings.storage.downloadsPath")}
                      disabled={pathsSaving || !pathsRead}
                      onkeydown={(event) => event.key === "Enter" && savePaths("downloads")}
                      oninput={() => { clearDownloadsMove(); pathsFieldError = { ...pathsFieldError, dl: undefined }; }}
                    />
                    {#if !isExternalServer}
                    <button class="ep-link" type="button" onclick={() => browseSettingsPath("downloads")} disabled={pathsSaving || !pathsRead}>{$_("common.browse")}</button>
                    {/if}
                    <button class="ep-link ep-link--accent" type="button" onclick={() => savePaths("downloads")} disabled={pathsSaving || !pathsRead}>
                      {pathsSaved ? $_("common.saved") : pathsSaving ? $_("common.saving") : $_("common.save")}
                    </button>
                  </div>
                  {#if pathsFieldError.dl}
                  <p class="settings-reveal__note settings-reveal__note--error" role="alert">{presentOperationFailure(pathsFieldError.dl, $_)}</p>
                  {:else}
                  <p class="settings-reveal__note">{$_("settings.storage.downloadsPathEditHint")}</p>
                  {/if}
                  <p class="settings-reveal__label">{$_("settings.storage.localSourcePath")}</p>
                  <div class="settings-reveal__field">
                    <input
                      class="settings-text-input settings-reveal__grow"
                      class:path-input-error={!!pathsFieldError.loc}
                      bind:value={localSourcePathInput}
                      placeholder={$_("common.optional")}
                      spellcheck="false"
                      aria-label={$_("settings.storage.localSourcePath")}
                      disabled={pathsSaving || !pathsRead}
                      onkeydown={(event) => event.key === "Enter" && savePaths("local")}
                      oninput={() => { pathsFieldError = { ...pathsFieldError, loc: undefined }; }}
                    />
                    {#if !isExternalServer}
                    <button class="ep-link" type="button" onclick={() => browseSettingsPath("local")} disabled={pathsSaving || !pathsRead}>{$_("common.browse")}</button>
                    {/if}
                    <button class="ep-link ep-link--accent" type="button" onclick={() => savePaths("local")} disabled={pathsSaving || !pathsRead}>
                      {pathsSaved ? $_("common.saved") : pathsSaving ? $_("common.saving") : $_("common.save")}
                    </button>
                  </div>
                  {#if pathsFieldError.loc}
                  <p class="settings-reveal__note settings-reveal__note--error" role="alert">{presentOperationFailure(pathsFieldError.loc, $_)}</p>
                  {:else}
                  <p class="settings-reveal__note">{$_("settings.storage.localSourcePathHint")}</p>
                  {/if}
                  {#if pendingDownloadsMove && !isExternalServer}
                    <p class="settings-reveal__label">{$_("settings_inline_migration")}</p>
                    <p class="settings-reveal__note settings-reveal__note--lead">{$_("settings_inline_migrationHint")}</p>
                    <p class="settings-reveal__path settings-reveal__path--block" title={`${pendingDownloadsMove.from} → ${pendingDownloadsMove.to}`}>{pendingDownloadsMove.from} → {pendingDownloadsMove.to}</p>
                    {#if migrateProgress && migrateProgress.total > 0}
                      <div class="settings-reveal__bar" role="progressbar" aria-valuemin={0} aria-valuemax={migrateProgress.total} aria-valuenow={migrateProgress.done}>
                        <i style:width="{Math.round((migrateProgress.done / migrateProgress.total) * 100)}%"></i>
                      </div>
                    {/if}
                    <div class="settings-reveal__line">
                      <button class="ep-link ep-link--accent" type="button" onclick={() => applyDownloadsMove(true)} disabled={pathsSaving}>
                        {migrateProgress && migrateProgress.total > 0 ? $_("settings_storage_moving", { done: migrateProgress.done, total: migrateProgress.total }) : migrateProgress ? $_("settings_storage_starting") : pathsSaving ? $_("common.saving") : $_("settings_inline_migrationCopy")}
                      </button>
                      <button class="ep-link" type="button" onclick={() => applyDownloadsMove(false)} disabled={pathsSaving}>{$_("settings_inline_migrationKeep")}</button>
                      <button class="ep-link" type="button" onclick={cancelDownloadsMove} disabled={pathsSaving}>{$_("ui_cancel")}</button>
                    </div>
                    {#if migrateError}
                      <p class="settings-reveal__note settings-reveal__note--error" role="alert">{presentOperationFailure(migrateError, $_)}</p>
                    {/if}
                  {/if}
                </div>
              {/if}
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("shell_navigation_downloads")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_cbz")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_storagePane_cbzHint")}</p>
                  </div>
                  <button role="switch" aria-checked={saveAsCbz} aria-label={$_("settings_storagePane_cbz")} class="settings-toggle" class:is-on={saveAsCbz} type="button" onclick={() => saveServerSetting("saveChaptersAsCbz", !saveAsCbz)}></button>
                </div>
                {#if downloadsAtOnce !== null}
                  <div class="settings-row settings-mini-row">
                    <div class="settings-mini-row__body">
                      <p class="settings-mini-row__label">{$_("settings_storagePane_atOnce")}</p>
                      <p class="settings-mini-row__hint">{$_("settings_storagePane_atOnceHint")}</p>
                    </div>
                    <div class="select-wrap" id="storage-dl-at-once">
                      <button class="select-btn" type="button" aria-label={$_("settings_storagePane_atOnce")} onclick={() => toggleSelect("storage-dl-at-once")}>
                        <span>{downloadsAtOnce}</span>
                        <svg class="select-caret" class:open={selectOpen === "storage-dl-at-once"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                      </button>
                      {#if selectOpen === "storage-dl-at-once"}
                        <div class="select-menu" {@attach fitVerticalMenu}>
                          {#each downloadsAtOnceOptions as option (option)}
                            <button class="select-option" class:active={downloadsAtOnce === option} type="button" onclick={() => { saveDownloadsAtOnce(option); selectOpen = null; }}>{option}</button>
                          {/each}
                        </div>
                      {/if}
                    </div>
                  </div>
                {/if}
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_newChapters")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_storagePane_newChaptersHint")}</p>
                  </div>
                  <div class="select-wrap" id="storage-dl-new">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("storage-dl-new")}>
                      <span>{downloadNewChapters === "always" ? $_("settings_storagePane_always") : $_("settings_storagePane_never")}</span>
                      <svg class="select-caret" class:open={selectOpen === "storage-dl-new"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "storage-dl-new"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each ["never", "always"] as const as option (option)}
                          <button class="select-option" class:active={downloadNewChapters === option} type="button" onclick={() => { saveServerSetting("downloadNewChapters", option); selectOpen = null; }}>{option === "always" ? $_("settings_storagePane_always") : $_("settings_storagePane_never")}</button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_whileReading")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_storagePane_whileReadingHint")}</p>
                  </div>
                  <div class="select-wrap" id="storage-dl-reading">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("storage-dl-reading")}>
                      <span>{downloadAhead === "off" ? $_("common_off") : $_("settings_storagePane_nextChapters", { count: downloadAhead })}</span>
                      <svg class="select-caret" class:open={selectOpen === "storage-dl-reading"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "storage-dl-reading"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each ["off", "2", "3", "5", "10"] as const as option (option)}
                          <button class="select-option" class:active={downloadAhead === option} type="button" onclick={() => { updateSettings({ downloadWhileReading: option }); selectOpen = null; }}>{option === "off" ? $_("common_off") : $_("settings_storagePane_nextChapters", { count: option })}</button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_storagePane_cleanup")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_deleteAfter")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_storagePane_deleteAfterHint")}</p>
                  </div>
                  <div class="select-wrap" id="storage-delete-after">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("storage-delete-after")}>
                      <span>{$_(DELETE_AFTER_KEYS[deleteAfterReading])}</span>
                      <svg class="select-caret" class:open={selectOpen === "storage-delete-after"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "storage-delete-after"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each ["never", "immediately", "7d", "30d"] as const as option (option)}
                          <button class="select-option" class:active={deleteAfterReading === option} type="button" onclick={() => { updateSettings(buildDeleteAfterReadingPatch(store.settings, option)); selectOpen = null; }}>{$_(DELETE_AFTER_KEYS[option])}</button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_markedRead")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_storagePane_markedReadHint")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.deleteChaptersWhenMarkedRead ?? false} aria-label={$_("settings_storagePane_markedRead")} class="settings-toggle" class:is-on={store.settings.deleteChaptersWhenMarkedRead ?? false} type="button" onclick={() => updateSettings({ deleteChaptersWhenMarkedRead: !(store.settings.deleteChaptersWhenMarkedRead ?? false) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_keepBookmarked")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.keepBookmarkedChapters ?? true} aria-label={$_("settings_storagePane_keepBookmarked")} class="settings-toggle" class:is-on={store.settings.keepBookmarkedChapters ?? true} type="button" onclick={() => updateSettings({ keepBookmarkedChapters: !(store.settings.keepBookmarkedChapters ?? true) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_imageCache")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_storagePane_imageCacheHint")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={handleClearCache} disabled={clearing}>
                    {cleared ? $_("settings.storage.cleared") : clearing ? $_("settings.storage.clearing") : $_("settings.storage.clear")}
                  </button>
                </div>
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings.storage.backups")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_storagePane_autoBackup")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_storagePane_autoBackupHint")}</p>
                  </div>
                  <div class="select-wrap" id="storage-auto-backup">
                    <button class="select-btn" type="button" onclick={() => toggleSelect("storage-auto-backup")}>
                      <span>{backupDaysLabel(backupDays)}</span>
                      <svg class="select-caret" class:open={selectOpen === "storage-auto-backup"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                    </button>
                    {#if selectOpen === "storage-auto-backup"}
                      <div class="select-menu" {@attach fitVerticalMenu}>
                        {#each ["off", "daily", "weekly"] as const as option (option)}
                          <button class="select-option" class:active={backupDays === BACKUP_DAYS[option]} type="button" onclick={() => { saveServerSetting("autoBackupSchedule", option); selectOpen = null; }}>{backupDaysLabel(BACKUP_DAYS[option])}</button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("common_restore")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_backup_includesSummary")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={openStorageRestore}>
                    {$_("settings.storage.chooseFile")}
                  </button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_backup_backUpNow")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost settings-link-accent" type="button" onclick={openStorageBackupPanel}>
                    {$_("settings.storage.backUp")}
                  </button>
                </div>
              </div>
            </div>

            <section class="settings-card settings-card--wide" aria-labelledby="largest-downloads">
              <div class="settings-card__head">
                <h2 class="settings-card__title" id="largest-downloads">{$_("settings_storagePane_mostRoom")} <span class="settings-card__meta">{$_("settings_storagePane_downloadedChapters")}</span></h2>
                <button class="n-btn n-btn--sm n-btn-ghost settings-storage-quiet-link" type="button" onclick={openDownloadsFromStorage}>{$_("settings_storagePane_manageDownloads")}</button>
              </div>
              <div class="settings-storage-works">
                {#each largestDownloads as work (`${work.source}/${work.title}`)}
                  {@const chapterCount = work.manga?.chapterCount ?? work.manga?.chapters?.totalCount}
                  {@const readCount = chapterCount != null && work.manga?.unreadCount != null ? Math.max(0, chapterCount - work.manga.unreadCount) : null}
                  <div class="settings-storage-work">
                    {#if work.manga}
                      <Cover src={resolveMangaCoverUrl(work.manga.thumbnailUrl, { context: "library" })} alt="" size="sm" className="settings-storage-cover" />
                    {/if}
                    <div class="settings-storage-work__copy">
                      <p class="settings-storage-work__title ep-work-title ep-trunc">{work.manga?.title ?? work.title}</p>
                      <p class="settings-mini-row__hint">{work.chapters === 1 ? $_("settings_storagePane_oneDownloaded") : $_("settings_storagePane_countDownloaded", { count: work.chapters })}{readCount != null ? ` \u00b7 ${$_("settings_storagePane_readInSeries", { count: readCount })}` : ""}</p>
                    </div>
                    <strong class="settings-storage-work-size" style:--work-share={`${(work.bytes / Math.max(1, largestDownloads[0]?.bytes ?? 1)) * 100}%`}>{fmtBytes(work.bytes)}<i aria-hidden="true"></i></strong>
                  </div>
                {:else}
                  <p class="settings-card__intro">{storageLoading ? $_("settings_storagePane_scanning") : storageInfo ? $_("settings_storagePane_noDownloads") : $_("settings_storagePane_sizesUnavailable")}</p>
                {/each}
              </div>
            </section>

          </div>
          {/if}
        </section>
        {#snippet catRow(domain: "comics" | "books", id: string | number, name: string, index: number, count: number | null, isDefault: boolean, skipped: boolean, hidden = false)}
          <div
            class="settings-row settings-mini-row settings-cat-inline-row"
            class:is-drop-before={catDrag?.domain === domain && catDrag.over === index && catDrag.from > index}
            class:is-drop-after={catDrag?.domain === domain && catDrag.over === index && catDrag.from < index}
            class:is-dragging={catDrag?.domain === domain && catDrag.from === index}
            role="listitem"
            draggable={!(editingId === id && categoryDomain === domain)}
            ondragstart={(event) => { catDrag = { domain, id, from: index, over: index }; event.dataTransfer?.setData("text/plain", String(id)); if (event.dataTransfer) event.dataTransfer.effectAllowed = "move"; }}
            ondragover={(event) => { if (catDrag?.domain !== domain) return; event.preventDefault(); catDrag.over = index; }}
            ondrop={(event) => { event.preventDefault(); const drag = catDrag; catDrag = null; if (drag && drag.domain === domain) void moveCategoryTo(domain, drag.id, index); }}
            ondragend={() => (catDrag = null)}
          >
            <button
              class="settings-cat-handle"
              type="button"
              aria-label={$_("settings_category_moveLabel", { name })}
              onkeydown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); void moveCategoryTo(domain, id, index + (event.key === "ArrowUp" ? -1 : 1)); } }}
            ><DotsSixVertical size={15} weight="bold" aria-hidden="true" /></button>
            {#if catDeleteAsk?.domain === domain && catDeleteAsk.id === id}
              <p class="settings-cat-inline-row__ask" role="status">{$_("settings_category_deleteConfirm", { name })}</p>
              <div class="settings-cat-inline-row__acts">
                <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => (catDeleteAsk = null)}>{$_("ui_cancel")}</button>
                <button class="n-btn n-btn--sm n-btn-ghost n-btn-danger" type="button" onclick={() => void confirmCategoryDelete()}>{$_("common_delete")}</button>
              </div>
            {:else}
              <div class="settings-cat-inline-row__lead">
                {#if editingId === id && categoryDomain === domain}
                  <input
                    class="settings-cat-inline-row__input"
                    aria-label={$_("ui_rename")}
                    bind:value={editingName}
                    onkeydown={(event) => { if (event.key === "Enter") void commitEdit(); if (event.key === "Escape") { event.stopPropagation(); editingId = null; } }}
                    onblur={() => void commitEdit()}
                    use:focusInput
                  />
                {:else}
                  <span class="settings-cat-inline-row__name">{name}</span>
                {/if}
                {#if count !== null}<span class="settings-cat-inline-row__count">{count}</span>{/if}
                {#if isDefault}<span class="settings-cat-inline-row__meta is-accent">{$_("ui_default")}</span>{/if}
                {#if skipped}<span class="settings-cat-inline-row__meta">{$_("settings_category_skippedByUpdates")}</span>{/if}
                {#if hidden}<span class="settings-cat-inline-row__meta">{$_("settings_category_hiddenFromSaved")}</span>{/if}
              </div>
              <div class="settings-cat-inline-row__acts">
                {#if !(editingId === id && categoryDomain === domain)}
                  <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" onclick={() => startCategoryRename(domain, id, name)}>{$_("ui_rename")}</button>
                  <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" aria-label={$_("library_hero_moreFor", { title: name })} aria-haspopup="menu" onclick={(event) => openCatMenu(event, domain, id, name)}><DotsThree size={16} weight="bold" aria-hidden="true" /></button>
                {/if}
              </div>
            {/if}
          </div>
        {/snippet}
        {#snippet catAddRow(domain: "comics" | "books")}
          <label class="settings-row settings-mini-row settings-cat-inline-row settings-cat-inline-row--add">
            <span class="settings-cat-handle" aria-hidden="true"><Plus size={14} /></span>
            <input
              class="settings-cat-inline-row__input"
              placeholder={$_("settings_category_namePlaceholder")}
              bind:value={catNewName[domain]}
              aria-invalid={catNameTaken?.domain === domain || undefined}
              oninput={() => { if (catNameTaken?.domain === domain) catNameTaken = null; }}
              onkeydown={(event) => { if (event.key === "Enter") void addCategory(domain); if (event.key === "Escape" && catNewName[domain]) { event.stopPropagation(); catNewName[domain] = ""; catNameTaken = null; } }}
            />
          </label>
          {#if catNameTaken?.domain === domain}
            <p class="settings-mini-row__hint settings-cat-taken" role="alert">{$_("settings_category_nameTaken", { name: catNameTaken.name })}</p>
          {/if}
        {/snippet}
        <section
          class="settings-pane"
          class:is-active={tab === "categories"}
          data-settings-pane="categories"
          hidden={tab !== "categories"}
          aria-hidden={tab !== "categories"}
        >
          {#if shouldRenderPane("categories")}
          <div class="settings-grid">
            <div class="settings-card settings-card--wide" data-preview-anchor="categories">
              <div class="settings-card__head">
                <p class="settings-card__title">{$_("settings_inline_comicsCategories")} {#if !catsLoading || store.categories.some((c) => c.id !== 0)}<span class="settings-card__meta">{store.categories.filter((c) => c.id !== 0).length}</span>{/if}</p>
              </div>
              <div class="settings-card__stack">
                {#if catsError && serverAway(catsError)}
                  <NocturneState layout="compact" tone="warning" icon="plug" title={$_("firstRun_shell_serverUnavailable")} body={$_("settings_categories_serverAwayBody")} actions={[{ label: $_("setup_retry"), onClick: () => void loadCategories() }]} />
                {:else if catsError}
                  <NocturneState layout="compact" tone="danger" icon="warning" title={catsLoadFailed ? $_("settings_categories_loadError") : $_("settings_categories_changeError")} body={presentOperationFailure(catsError, $_)} actions={[{ label: $_("setup_retry"), onClick: () => void loadCategories() }]} />
                {:else if catsLoading && !store.categories.some((c) => c.id !== 0)}
                  <p class="settings-card__intro" role="status">{$_("settings_inline_loadingCategories")}</p>
                {/if}
                {#each store.categories.filter((c) => c.id !== 0).sort((a, b) => a.order - b.order) as cat, i (cat.id)}
                  {@render catRow("comics", cat.id, cat.name, i, cat.mangas?.nodes?.filter((manga) => manga.inLibrary).length ?? 0, (store.settings.defaultLibraryCategoryId ?? null) === cat.id, cat.includeInUpdate === "EXCLUDE", (store.settings.hiddenCategoryIds ?? []).includes(cat.id))}
                {/each}
                {@render catAddRow("comics")}
              </div>
            </div>

            <div class="settings-card settings-card--wide">
              <div class="settings-card__head">
                <p class="settings-card__title">{$_("settings_inline_booksCategories")} <span class="settings-card__meta">{(store.settings.booksCategories ?? []).length}</span></p>
              </div>
              <div class="settings-card__stack">
                {#each sortedBooksCategories as bcat, i (bcat.id)}
                  {@render catRow("books", bcat.id, bcat.name, i, booksCategoryCounts.get(bcat.id) ?? 0, (store.settings.defaultBooksCategoryId ?? null) === bcat.id, normalizeBooksCategoryUpdateRule(bcat.includeInUpdate) === "EXCLUDE", (store.settings.hiddenBooksCategoryIds ?? []).includes(bcat.id))}
                {/each}
                {@render catAddRow("books")}
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "tracking"}
          data-settings-pane="tracking"
          hidden={tab !== "tracking"}
          aria-hidden={tab !== "tracking"}
        >
          {#if shouldRenderPane("tracking")}
          <div class="settings-grid">
            <div class="settings-card" data-preview-anchor="trackers">
              <p class="settings-card__title">{$_("settings_inline_connectedServices")} <span class="settings-card__meta">{$_("shell_navigation_downloadsProgress", { done: connectedTrackerCount, total: trackers.length + 1 })}</span></p>
              {#if trackersError}
                {@const trackersErrorTitle = $_("settings_inline_couldNotLoadTrackers")}
                {@const trackersErrorBody = presentOperationFailure(trackersError, $_)}
                <div class="settings-state">
                  <NocturneState
                    layout="compact"
                    tone="danger"
                    icon="warning"
                    eyebrow={$_("feedback.trackers")}
                    title={trackersErrorTitle}
                    body={trackersErrorBody.replace(/\.$/, "") === trackersErrorTitle.replace(/\.$/, "") ? undefined : trackersErrorBody}
                    actions={[{
                      label: $_("library_error_retry"),
                      onClick: () => void loadTrackers(),
                    }]}
                  />
                </div>
              {/if}
              {#if trackersLoading}
                <NocturneState layout="compact" busy tone="info" eyebrow={$_("feedback.trackers")} title={$_("settings_inline_loadingTrackers")} />
              {:else}
                <div class="settings-card__stack">
                  {#each trackers as tracker}
                    <div class="settings-row settings-mini-row settings-mini-row--tracker" class:tracker-row-active={tracker.isLoggedIn}>
                      <div class="tracker-identity">
                        <img src={resolveServiceIconUrl(tracker, { kind: "tracker" })} alt={tracker.name} class="tracker-logo" onerror={(event) => applyServiceIconFallback(event, "tracker")} />
                        <div class="tracker-name-block">
                          <span class="tracker-label">{tracker.name}</span>
                          <span class="tracker-status-pill" class:pill-on={tracker.isLoggedIn}>
                            {tracker.isLoggedIn ? $_("settings_inline_connected") : $_("settings_inline_notConnected")}
                          </span>
                        </div>
                      </div>
                      <div class="tracker-action">
                        {#if tracker.isLoggedIn}
                          <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => logoutTracker(tracker.id)} disabled={loggingOut === tracker.id}>
                            {loggingOut === tracker.id ? $_("settings_inline_disconnecting") : $_("settings_inline_disconnect")}
                          </button>
                        {:else if activeTrackerDetail?.id === tracker.id}
                          <button class="ep-link" type="button" onclick={closeTrackerDetail}>{$_("settings_inline_cancel")}</button>
                        {:else}
                          <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => usesOAuth(tracker) ? startOAuth(tracker) : startCredentials(tracker)}>
                            {$_("settings_inline_connect")}
                          </button>
                        {/if}
                      </div>
                    </div>
                    {#if activeTrackerDetail?.id === tracker.id && activeTrackerDetailMode === "oauth"}
                      <div class="settings-reveal settings-reveal--tracker" data-testid="settings-tracker-login">
                        <p class="settings-reveal__note settings-reveal__note--lead">{oauthAutoCapturing ? $_("settings_inline_finishTrackerLogin") : $_("settings_inline_trackerOauthWindowHint")}</p>
                        <div class="settings-reveal__field">
                          <input
                            class="settings-text-input settings-reveal__grow"
                            placeholder="https://suwayomi.org/tracker-oauth#access_token=..."
                            aria-label={$_("settings_inline_callbackUrl")}
                            bind:value={oauthCallbackInput}
                            onkeydown={(e) => { if (e.key === "Enter") submitOAuth(); if (e.key === "Escape") cancelOAuth(); }}
                            use:focusEl
                          />
                          <button class="ep-link ep-link--accent" type="button" onclick={submitOAuth} disabled={oauthSubmitting || !oauthCallbackInput.trim()}>
                            {oauthSubmitting ? $_("settings_inline_connecting") : $_("settings_inline_connect")}
                          </button>
                        </div>
                        <p class="settings-reveal__note">{$_("settings_inline_callbackUrlHint")}</p>
                      </div>
                    {:else if activeTrackerDetail?.id === tracker.id && activeTrackerDetailMode === "credentials"}
                      <div class="settings-reveal settings-reveal--tracker" data-testid="settings-tracker-login">
                        <div class="settings-reveal__field">
                          <input
                            class="settings-text-input settings-reveal__grow"
                            placeholder={$_("settings_inline_usernameEmail")}
                            aria-label={$_("settings_inline_usernameOrEmail")}
                            autocomplete="username"
                            bind:value={credsUsername}
                            onkeydown={(e) => e.key === "Escape" && cancelCredentials()}
                            use:focusEl
                          />
                        </div>
                        <div class="settings-reveal__field">
                          <input
                            class="settings-text-input settings-reveal__grow"
                            class:path-input-error={trackerFailure?.trackerId === tracker.id}
                            type="password"
                            placeholder={$_("settings_inline_password")}
                            aria-label={$_("settings_inline_password")}
                            autocomplete="current-password"
                            bind:value={credsPassword}
                            onkeydown={(e) => { if (e.key === "Enter") submitCredentials(); if (e.key === "Escape") cancelCredentials(); }}
                          />
                          <button class="ep-link ep-link--accent" type="button" onclick={submitCredentials} disabled={credsSubmitting || !credsUsername.trim() || !credsPassword.trim()}>
                            {credsSubmitting ? $_("settings_inline_connecting") : $_("settings_inline_connect")}
                          </button>
                        </div>
                      </div>
                    {/if}
                    {#if trackerFailure?.trackerId === tracker.id}
                      <div class="settings-reveal settings-reveal--tracker">
                        <p class="settings-reveal__note settings-reveal__note--error" role="alert">{presentOperationFailure(trackerFailure.failure, $_)}</p>
                      </div>
                    {/if}
                  {/each}
                  <div class="settings-row settings-mini-row settings-mini-row--tracker" class:tracker-row-active={hardcoverState.auth.connected}>
                    <div class="tracker-identity">
                      <img src={hardcoverLogo} alt="Hardcover" class="tracker-logo" />
                      <div class="tracker-name-block">
                        <span class="tracker-label">Hardcover</span>
                        <span class="tracker-status-pill" class:pill-on={hardcoverState.auth.connected}>
                          {hardcoverState.auth.connected ? $_("settings_inline_connected") : $_("settings_inline_notConnected")}
                        </span>
                      </div>
                    </div>
                    <div class="tracker-action">
                      {#if hardcoverState.auth.connected}
                        <button class="n-btn n-btn--sm n-btn-ghost n-btn-danger" type="button" onclick={disconnectHardcoverAccount}>
                          {$_("settings_inline_disconnect")}
                        </button>
                      {:else if hardcoverAuthOpen}
                        <button class="ep-link ep-link--accent" type="button" onclick={() => void openUrl("https://hardcover.app/account/api").catch(() => {})}>{$_("settings_inline_getApiKey")}</button>
                        <button class="ep-link" type="button" onclick={cancelHardcoverAuth}>{$_("settings_inline_cancel")}</button>
                      {:else}
                        <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={startHardcoverAuth}>
                          {$_("settings_inline_login")}
                        </button>
                      {/if}
                    </div>
                  </div>
                  {#if hardcoverAuthOpen && !hardcoverState.auth.connected}
                    <div class="settings-reveal settings-reveal--tracker" data-testid="settings-hardcover-login">
                      <div class="settings-reveal__field">
                        <input
                          class="settings-text-input settings-reveal__grow"
                          class:path-input-error={!!hardcoverError}
                          type="password"
                          placeholder={$_("settings_inline_hardcoverApiKey")}
                          aria-label={$_("settings_inline_hardcoverApiKey")}
                          bind:value={hardcoverTokenInput}
                          oninput={() => (hardcoverError = null)}
                          onkeydown={(e) => { if (e.key === "Enter") submitHardcoverToken(); if (e.key === "Escape") cancelHardcoverAuth(); }}
                          use:focusEl
                        />
                        <button class="ep-link ep-link--accent" type="button" onclick={submitHardcoverToken} disabled={hardcoverSubmitting || !hardcoverTokenInput.trim()}>
                          {hardcoverSubmitting ? $_("settings_inline_connecting") : $_("settings_inline_connect")}
                        </button>
                      </div>
                      {#if hardcoverError}
                        <p class="settings-reveal__note settings-reveal__note--error" role="alert">{[...new Set([$_("settings_inline_couldNotConnectHardcover"), presentOperationFailure(hardcoverError, $_)])].join(" · ")}</p>
                      {:else}
                        <p class="settings-reveal__note">{$_("settings_inline_hardcoverApiKeyHint")}</p>
                      {/if}
                    </div>
                  {/if}
                </div>
              {/if}
            </div>

            <div class="settings-card settings-card--wide" data-preview-anchor="tracking-sync">
              <p class="settings-card__title">{$_("ui_syncBehavior")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("ui_updateProgressAutomatically")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_sendChapterToTrackers")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.trackAutoUpdate ?? true} aria-label={$_("ui_updateProgressAutomatically")} class="settings-toggle" class:is-on={store.settings.trackAutoUpdate ?? true} type="button" onclick={() => updateSettings({ trackAutoUpdate: !(store.settings.trackAutoUpdate ?? true) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_privateByDefault")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_privateProfileDescription")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.trackPrivateByDefault ?? false} aria-label={$_("settings_privateByDefault")} class="settings-toggle" class:is-on={store.settings.trackPrivateByDefault ?? false} type="button" onclick={() => updateSettings({ trackPrivateByDefault: !(store.settings.trackPrivateByDefault ?? false) })}></button>
                </div>
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "sync"}
          data-settings-pane="sync"
          hidden={tab !== "sync"}
          aria-hidden={tab !== "sync"}
        >
          {#if shouldRenderPane("sync")}
            <div class="settings-grid settings-sync-page">
              <div class="settings-card" data-preview-anchor="devices">
                <p class="settings-card__title">{$_("syncd_pane_devices")}</p>
                <div class="settings-card__stack settings-sync-devices">
                  <div class="settings-sync-dev">
                    <HardDrive size={18} aria-hidden="true" />
                    <div class="settings-sync-dev__body">
                      <p class="settings-sync-dev__name">{$_("syncd_pane_thisDesktop")}</p>
                      <p class="settings-sync-dev__meta">{IS_WINDOWS ? "Windows 11" : $_("syncd_pane_desktop")}</p>
                    </div>
                  </div>
                  {#each syncDevices as device (device.deviceId)}
                    {@const status = syncdDeviceStatus(device, syncPaused)}
                    <div class="settings-sync-dev" class:is-inactive={status.inactive} class:is-paused={syncPaused}>
                      {#if /android|ios|phone|tablet/i.test(device.platform)}<DeviceMobile size={18} aria-hidden="true" />{:else}<HardDrive size={18} aria-hidden="true" />{/if}
                      <div class="settings-sync-dev__body">
                        {#if syncForgetAskId === device.deviceId}
                        <p class="settings-sync-dev__name" role="status">{$_("syncd_pane_forgetConfirm", { name: device.deviceName })}</p>
                        {:else}
                        <p class="settings-sync-dev__name">{device.deviceName}</p>
                        <p class="settings-sync-dev__meta">{syncdPlatformLabel(device.platform)}{status.inactive ? ` · ${$_("syncd_pane_unused", { count: status.unusedDays })}` : ""}</p>
                        {/if}
                      </div>
                      <div class="settings-sync-dev__acts">
                        {#if syncForgetAskId === device.deviceId}
                        <button class="settings-sync-dev__link settings-sync-dev__link--danger" type="button" onclick={() => void forgetSyncDevice(device)}>{$_("syncd_action_forget")}</button>
                        <button class="settings-sync-dev__link" type="button" onclick={() => (syncForgetAskId = null)}>{$_("ui_cancel")}</button>
                        {:else}
                        <span class="settings-sync-dev__st"><span class={["ep-dot", status.tone !== "off" && `ep-dot--${status.tone}`]} aria-hidden="true"></span>{status.row}</span>
                        {#if status.inactive}
                          <button class="settings-sync-dev__link settings-sync-dev__link--again" type="button" onclick={(event) => openSyncDialog("pairing", event.currentTarget)}>{$_("syncd_pairAgain")}</button>
                        {:else}
                          <button class="settings-sync-dev__link" type="button" onclick={(event) => openSyncDialog("details", event.currentTarget, device)}>{$_("syncd_pane_details")}</button>
                        {/if}
                        <button class="ep-ib ep-ib--sm settings-sync-dev__more" type="button" aria-haspopup="menu" aria-expanded={syncDeviceMenu?.device.deviceId === device.deviceId} aria-label={$_("syncd_pane_more", { name: device.deviceName })} onclick={(event) => openSyncDeviceMenu(event, device)}><DotsThree size={16} weight="bold" aria-hidden="true" /></button>
                        {/if}
                      </div>
                    </div>
                  {/each}
                  {#each syncJoined as session (session.sessionKey)}
                    {@const status = syncdJoinedStatus(session, syncReplication)}
                    {@const askId = `session:${session.sessionKey}`}
                    <div class="settings-sync-dev" class:is-paused={syncPaused} class:is-noted={!!status.hint && syncForgetAskId !== askId} data-testid="settings-sync-joined">
                      <HardDrive size={18} aria-hidden="true" />
                      <div class="settings-sync-dev__body">
                        {#if syncForgetAskId === askId}
                        <p class="settings-sync-dev__name" role="status">{$_("syncd_pane_forgetConfirm", { name: syncdJoinedName(session) })}</p>
                        {:else}
                        <p class="settings-sync-dev__name">{syncdJoinedName(session)}</p>
                        <p class="settings-sync-dev__meta">{status.hint || $_("syncd_pane_joined")}</p>
                        {/if}
                      </div>
                      <div class="settings-sync-dev__acts">
                        {#if syncForgetAskId === askId}
                        <button class="settings-sync-dev__link settings-sync-dev__link--danger" type="button" onclick={() => void forgetJoinedSession(session)}>{$_("syncd_action_forget")}</button>
                        <button class="settings-sync-dev__link" type="button" onclick={() => (syncForgetAskId = null)}>{$_("ui_cancel")}</button>
                        {:else}
                        <span class="settings-sync-dev__st" data-testid="settings-sync-joined-status"><span class={["ep-dot", status.tone !== "off" && `ep-dot--${status.tone}`]} aria-hidden="true"></span>{status.row}</span>
                        {#if status.reauth}
                        <button class="settings-sync-dev__link settings-sync-dev__link--again" type="button" onclick={(event) => openSyncDialog("pairing", event.currentTarget)}>{$_("syncd_pairAgain")}</button>
                        {/if}
                        <button class="ep-ib ep-ib--sm settings-sync-dev__more" type="button" data-testid="settings-sync-joined-more" aria-haspopup="menu" aria-expanded={syncJoinedMenu?.session.sessionKey === session.sessionKey} aria-label={$_("syncd_pane_more", { name: syncdJoinedName(session) })} onclick={(event) => openSyncJoinedMenu(event, session)}><DotsThree size={16} weight="bold" aria-hidden="true" /></button>
                        {/if}
                      </div>
                    </div>
                  {/each}
                  <button class="settings-sync-dev settings-sync-dev--add" type="button" onclick={(event) => openSyncDialog("pairing", event.currentTarget)}>
                    <Plus size={16} aria-hidden="true" />
                    <span>{$_("syncd_modal_pairDesktop")}</span>
                  </button>
                </div>
              </div>
              <div class="settings-card">
                <p class="settings-card__title">{$_("ui_diagnostics")}</p>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("syncd_pane_replicationCheck")}</p>
                    <p class="settings-mini-row__hint">{syncLastAtMs ? $_("syncd_live_lastSync", { when: syncdWhen(syncLastAtMs) }) : $_("syncd_modal_connectionDetails")}</p>
                  </div>
                  <button class="settings-sync-open" type="button" onclick={(event) => openSyncDialog("details", event.currentTarget)}>{$_("syncd_pane_open")}</button>
                </div>
              </div>
              {#if tab === "sync" && syncDialog}
                <SyncdConnectionPanel
                  profileId={currentRuntimeProfileId}
                  scopeLabel={currentSessionProfileSummary}
                  selectedDevice={syncDevice}
                  initialView={syncDialog}
                  autoStartHost={syncDialog === "pairing"}
                  onClose={closeSyncDialog}
                />
              {/if}
            </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "security"}
          data-settings-pane="security"
          hidden={tab !== "security"}
          aria-hidden={tab !== "security"}
        >
          {#if shouldRenderPane("security")}
          <div class="settings-grid">
            {#if secError}
              <div class="settings-card settings-card--wide">
                <p class="settings-card__title">{$_("settings_inline_securityStatus")}</p>
                <div class="settings-state">
                  <NocturneState layout="compact" tone="danger" icon="warning" eyebrow={$_("ui_security")} title={$_("settings_inline_securitySettingFailed")} body={presentOperationFailure(secError, $_)} />
                </div>
              </div>
            {/if}

            <div class="settings-card" data-preview-anchor="app-lock">
              <p class="settings-card__title">{$_("settings_security_appLock")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_requirePinOnLaunch")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_requirePinOnLaunchHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={pinEditing || !!store.settings.appLockEnabled}
                    type="button"
                    role="switch"
                    aria-checked={pinEditing || !!store.settings.appLockEnabled}
                    aria-label={$_("settings_inline_requirePinOnLaunch")}
                    onclick={togglePinLock}
                  ></button>
                </div>
                {#if pinEditing || store.settings.appLockEnabled}
                  <div class="settings-subgroup">
                    <div class="settings-row settings-mini-row">
                      <div class="settings-mini-row__body">
                        <p class="settings-mini-row__label">PIN</p>
                        <p class="settings-mini-row__hint" class:settings-mini-row__hint--bad={Boolean(pinError)}>
                          {pinError || pinEditing ? $_("settings_inline_pinHint") : (store.settings.appLockPin?.length ?? 0) >= 4 ? $_("settings_inline_pinConfigured") : $_("settings_security_pinMissingHint")}
                        </p>
                      </div>
                      {#if pinEditing}
                        <label class="settings-line-field settings-line-field--pin">
                          <input class="settings-line-field__input" type="password" inputmode="numeric" maxlength={8} value={pinInput} placeholder="••••" autocomplete="off" aria-label="PIN"
                            oninput={(event) => { pinInput = event.currentTarget.value.replace(/\D/g, "").slice(0, 8); event.currentTarget.value = pinInput; pinError = null; }}
                            onkeydown={onPinKey} onblur={onPinBlur} use:focusPin />
                        </label>
                      {:else}
                        <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={startPinEdit}>{$_("ui_change")}</button>
                      {/if}
                    </div>
                  </div>
                {/if}
              </div>
            </div>

            <div class="settings-card" data-preview-anchor="local-server">
              <p class="settings-card__title">{$_("settings_stage_server")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_serverAuth")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_serverAuthHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.serverAuthEnabled}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.serverAuthEnabled}
                    aria-label={$_("settings_inline_serverAuth")}
                    disabled={secLoading}
                    onclick={toggleAuth}
                  ></button>
                </div>
                {#if store.settings.serverAuthEnabled || authDraftOpen}
                  <div class="settings-subgroup">
                    <div class="settings-row settings-mini-row">
                      <p class="settings-mini-row__label">{$_("settings_inline_username")}</p>
                      <label class="settings-line-field">
                        <input class="settings-line-field__input" type="text" bind:value={authUsername} placeholder="admin" spellcheck="false" autocomplete="off" aria-label={$_("settings_inline_username")} onkeydown={(event) => event.key === "Enter" && enableAuth()} />
                      </label>
                    </div>
                    <div class="settings-row settings-mini-row">
                      <p class="settings-mini-row__label">{$_("settings_inline_password")}</p>
                      <label class="settings-line-field">
                        <input class="settings-line-field__input" type={showAuthPass ? "text" : "password"} bind:value={authPassword} placeholder="••••••••" autocomplete="new-password" aria-label={$_("settings_inline_password")} onkeydown={(event) => event.key === "Enter" && enableAuth()} />
                        <button class="settings-line-field__eye" type="button" onclick={() => (showAuthPass = !showAuthPass)} title={showAuthPass ? $_("settings_security_hidePassword") : $_("settings_security_showPassword")} aria-label={showAuthPass ? $_("settings_security_hidePassword") : $_("settings_security_showPassword")}>
                          {#if showAuthPass}<EyeSlash size={15} aria-hidden="true" />{:else}<Eye size={15} aria-hidden="true" />{/if}
                        </button>
                      </label>
                    </div>
                    {#if !store.settings.serverAuthEnabled || authDirty}
                      <div class="settings-subgroup__actions">
                        <button class="n-btn n-btn--sm n-btn-primary" type="button" onclick={enableAuth} disabled={secLoading || !authUsername.trim() || !authPassword.trim()}>{secLoading ? $_("common_saving") : store.settings.serverAuthEnabled ? $_("settings_inline_update") : $_("sources_actions_enable")}</button>
                      </div>
                    {/if}
                  </div>
                {/if}
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_desktopSyncPairing")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_desktopSyncTrustHint")}</p>
                  </div>
                  <button
                    class="n-btn n-btn--sm n-btn-ghost"
                    type="button"
                    data-testid="settings-security-syncd-manage"
                    onclick={() => openTab("sync")}
                  >
                    {$_("ui_manage")}
                  </button>
                </div>
              </div>
            </div>

            <div class="settings-card" data-preview-anchor="flare-solverr">
              <div class="settings-card__head">
                <p class="settings-card__title">FlareSolverr <span class="settings-card__meta settings-card__meta--status">
                  {#if !flareEnabled}{$_("common_off")}{:else if flareMeta}
                    <i class="settings-sync-dot" data-tone={flareReady ? "ok" : flareTestState === "testing" ? "idle" : "warn"} aria-hidden="true"></i>{flareMeta}
                  {/if}
                </span></p>
                {#if flareEnabled}
                  {@const status = flareInstance === "local" ? flareLocalStatus : flareInstance === "docker" && flareDockerStatus?.daemon ? flareDockerStatus : null}
                  <div class="settings-inline-actions">
                    {#if flareInstance !== "builtin"}<button class="n-btn n-btn--sm n-btn-ghost settings-quiet-head-action" type="button" onclick={checkFlare} disabled={flareTestState === "testing" || secLoading}>{$_("settings_inline_test")}</button>{/if}
                    {#if status?.installed}
                      <button class="n-btn n-btn--sm n-btn-ghost" class:settings-quiet-head-action={status.running} type="button" disabled={flareLocalBusy || flareDockerBusy}
                        onclick={flareInstance === "local" ? (status.running ? stopFlareLocal : startFlareLocal) : (status.running ? stopFlareDocker : startFlareDocker)}>{status.running ? $_("settings_inline_stop") : $_("settings_inline_start")}</button>
                    {/if}
                  </div>
                {/if}
              </div>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_useFlareSolverr")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_flareSolverrDescription")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={flareEnabled}
                    type="button"
                    role="switch"
                    aria-checked={flareEnabled}
                    aria-label={$_("settings_inline_enableFlareSolverr")}
                    disabled={secLoading}
                    onclick={async () => {
                      const next = !flareEnabled;
                      flareEnabled = next;
                      if (!(await saveFlareSolverr())) flareEnabled = !next;
                    }}
                  ></button>
                </div>
                {#if flareEnabled}
                  <div class="settings-subgroup">
                    <div class="settings-row settings-mini-row">
                      <div class="settings-mini-row__body">
                        <p class="settings-mini-row__label">{$_("settings_inline_flareInstance")}</p>
                        {#if flareInstance === "builtin"}<p class="settings-mini-row__hint">{$_("settings_security_flareBuiltinHint")}</p>{:else if flareInstance === "docker" && !flareDockerStatus?.running}<p class="settings-mini-row__hint">{flareDockerStateLabel()}</p>{/if}
                      </div>
                      <div class="n-inline-segmented" role="group" aria-label={$_("settings_inline_flareInstance")}>
                        {#each [["builtin", "settings_security_flareBuiltin"], ["local", "settings_security_flareLocal"], ["docker", "settings_security_flareDocker"], ["custom", "settings_security_flareCustom"]] as const as [id, labelKey] (id)}
                          <button class="n-inline-segment" class:is-selected={flareInstance === id} aria-pressed={flareInstance === id} type="button" disabled={secLoading} onclick={() => void chooseFlareInstance(id)}>{$_(labelKey)}</button>
                        {/each}
                      </div>
                    </div>
                    {#if flareInstance === "local"}
                      <div class="settings-row settings-mini-row">
                        <div class="settings-mini-row__body">
                          <p class="settings-mini-row__label">{$_("settings_inline_startWithEpigraph")}</p>
                          {#if flareLocalStatus && !flareLocalStatus.installed}<p class="settings-mini-row__hint">{$_("settings_security_flareInstallHint")}</p>{/if}
                        </div>
                        <button
                          class="settings-toggle"
                          class:is-on={flareLocalAutoStart}
                          type="button"
                          role="switch"
                          aria-checked={flareLocalAutoStart}
                          aria-label={$_("settings_inline_startFlareSolverrOnLaunch")}
                          title={flareLocalStatus?.path ?? undefined}
                          onclick={() => setFlareLocalAutoStart(!flareLocalAutoStart)}
                          disabled={!flareLocalStatus?.installed}
                        ></button>
                      </div>
                    {:else if flareInstance === "custom"}
                      <div class="settings-row settings-mini-row">
                        <p class="settings-mini-row__label">{$_("settings_inline_address")}</p>
                        <label class="settings-line-field">
                          <input class="settings-line-field__input" type="text" value={flareUrlIsBuiltin ? "" : flareUrl} oninput={(event) => (flareUrl = event.currentTarget.value)} placeholder="http://127.0.0.1:8191" spellcheck="false" aria-label={$_("settings_inline_address")} onchange={commitFlareUrl} />
                        </label>
                      </div>
                    {/if}
                    <div class="settings-row settings-mini-row">
                      <p class="settings-mini-row__label">{$_("settings_inline_timeout")}</p>
                      <div class="select-wrap" id="flare-timeout">
                        <button class="select-btn" type="button" onclick={() => toggleSelect("flare-timeout")}>
                          <span>{flareTimeout} s</span>
                          <svg class="select-caret" class:open={selectOpen === "flare-timeout"} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>
                        </button>
                        {#if selectOpen === "flare-timeout"}
                          <div class="select-menu" {@attach fitVerticalMenu}>
                            {#each flareTimeoutOptions as seconds (seconds)}
                              <button class="select-option" class:active={flareTimeout === seconds} type="button" onclick={() => changeFlareTimeout(seconds)}>{seconds} s</button>
                            {/each}
                          </div>
                        {/if}
                      </div>
                    </div>
                    <div class="settings-row settings-mini-row">
                      <div class="settings-mini-row__body">
                        <p class="settings-mini-row__label">{$_("settings_inline_responseFallback")}</p>
                        <p class="settings-mini-row__hint">{$_("settings_inline_responseFallbackHint")}</p>
                      </div>
                      <button
                        class="settings-toggle"
                        class:is-on={flareFallback}
                        type="button"
                        role="switch"
                        aria-checked={flareFallback}
                        aria-label={$_("settings_inline_useFlareResponseFallback")}
                        onclick={toggleFlareFallback}
                      ></button>
                    </div>
                    <button class="settings-fold" type="button" aria-expanded={flareAdvancedOpen} onclick={() => (flareAdvancedOpen = !flareAdvancedOpen)}>
                      {$_("settings_inline_advanced")}<CaretDown size={12} aria-hidden="true" />
                    </button>
                    {#if flareAdvancedOpen}
                      <div class="settings-row settings-mini-row">
                        <p class="settings-mini-row__label">{$_("settings_inline_sessionName")}</p>
                        <label class="settings-line-field">
                          <input class="settings-line-field__input" type="text" bind:value={flareSession} placeholder="epigraph" spellcheck="false" aria-label={$_("settings_inline_sessionName")} onchange={() => void saveFlareSolverr()} />
                        </label>
                      </div>
                      <div class="settings-row settings-mini-row">
                        <p class="settings-mini-row__label">{$_("settings_inline_sessionTtl")}</p>
                        <label class="settings-line-field settings-line-field--short">
                          <input class="settings-line-field__input" type="number" min="1" max="60" value={flareTtl} aria-label={$_("settings_inline_sessionTtl")} onchange={(event) => { void changeFlareTtl(Math.round(Number(event.currentTarget.value)) || flareTtl); event.currentTarget.value = String(flareTtl); }} />
                          min
                        </label>
                      </div>
                    {/if}
                  </div>
                {/if}
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_proxy")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("ui_socksProxy")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_enableProxyHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={socksEnabled}
                    type="button"
                    role="switch"
                    aria-checked={socksEnabled}
                    aria-label={$_("ui_socksProxy")}
                    disabled={secLoading}
                    onclick={toggleSocksProxy}
                  ></button>
                </div>
                {#if socksEnabled}
                  <div class="settings-subgroup">
                    <div class="settings-row settings-mini-row">
                      <div class="settings-mini-row__body">
                        <p class="settings-mini-row__label">{$_("settings_inline_address")}</p>
                        {#if socksAddressInvalid}<p class="settings-mini-row__hint" role="alert">{$_("settings_security_socksAddressInvalid")}</p>{/if}
                      </div>
                      <label class="settings-line-field" class:is-invalid={socksAddressInvalid}>
                        <!-- Turned on with no address yet: the field is the next step, and it may be below the fold. -->
                        <input class="settings-line-field__input" type="text" value={socksAddressEdit ?? socksAddressText()} placeholder="127.0.0.1:1080" spellcheck="false" aria-label={$_("settings_inline_address")} aria-invalid={socksAddressInvalid}
                          {@attach (node) => { if (untrack(() => !socksHost.trim())) node.focus(); }}
                          oninput={(event) => { socksAddressEdit = event.currentTarget.value; socksAddressInvalid = false; }} onchange={commitSocksAddress} />
                      </label>
                    </div>
                    <button class="settings-fold" type="button" aria-expanded={socksAdvancedOpen} onclick={() => (socksAdvancedOpen = !socksAdvancedOpen)}>
                      {$_("settings_inline_advanced")}<CaretDown size={12} aria-hidden="true" />
                    </button>
                    {#if socksAdvancedOpen}
                      <div class="settings-row settings-mini-row">
                        <p class="settings-mini-row__label">{$_("settings_inline_version")}</p>
                        <div class="n-inline-segmented">
                          {#each [{ id: 4, label: "SOCKS4" }, { id: 5, label: "SOCKS5" }] as option (option.id)}
                            <button class="n-inline-segment" class:is-selected={socksVersion === option.id} type="button" onclick={() => saveSocksVersion(option.id)}>{option.label}</button>
                          {/each}
                        </div>
                      </div>
                      <div class="settings-row settings-mini-row">
                        <p class="settings-mini-row__label">{$_("settings_inline_username")}</p>
                        <label class="settings-line-field">
                          <input class="settings-line-field__input" type="text" bind:value={socksUsername} placeholder={$_("common_optional")} spellcheck="false" autocomplete="off" aria-label={$_("settings_inline_username")} onchange={saveSocksCredentials} />
                        </label>
                      </div>
                      <div class="settings-row settings-mini-row">
                        <p class="settings-mini-row__label">{$_("settings_inline_password")}</p>
                        <label class="settings-line-field">
                          <input class="settings-line-field__input" type={showSocksPass ? "text" : "password"} bind:value={socksPassword} placeholder={$_("common_optional")} autocomplete="new-password" aria-label={$_("settings_inline_password")} onchange={saveSocksCredentials} />
                          <button class="settings-line-field__eye" type="button" onclick={() => (showSocksPass = !showSocksPass)} title={showSocksPass ? $_("settings_security_hidePassword") : $_("settings_security_showPassword")} aria-label={showSocksPass ? $_("settings_security_hideSocksPassword") : $_("settings_security_showSocksPassword")}>
                          {#if showSocksPass}<EyeSlash size={15} aria-hidden="true" />{:else}<Eye size={15} aria-hidden="true" />{/if}
                        </button>
                        </label>
                      </div>
                    {/if}
                  </div>
                {/if}
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "content"}
          data-settings-pane="content"
          hidden={tab !== "content"}
          aria-hidden={tab !== "content"}
        >
          {#if shouldRenderPane("content")}
          <div class="settings-grid">
            <div class="settings-card" data-preview-anchor="content-filters">
              <p class="settings-card__title">{$_("settings_inline_contentFilters")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_showAdultContent")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.showNsfw} aria-label={$_("settings_inline_showAdultContent")} class="settings-toggle" class:is-on={store.settings.showNsfw} type="button" onclick={() => updateSettings({ showNsfw: !store.settings.showNsfw })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_filterByBlockedTags")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_filterByBlockedTagsHint")}</p>
                  </div>
                  <button
                    class="settings-toggle"
                    class:is-on={store.settings.filterBlockedTags}
                    type="button"
                    role="switch"
                    aria-checked={store.settings.filterBlockedTags}
                    aria-label={$_("settings_inline_filterByBlockedTags")}
                    onclick={() => updateSettings({ filterBlockedTags: !store.settings.filterBlockedTags })}
                  ></button>
                </div>
                {#if store.settings.filterBlockedTags}
                {#each (store.settings.nsfwFilteredTags ?? []) as tag}
                  <div class="settings-list-row">
                    <span class="settings-list-row__name">{tag}</span>
                    <button class="settings-list-row__act" type="button" onclick={() => removeTag(tag)} title={$_("settings_inline_removeTag")} aria-label={`${$_("settings_inline_removeTag")}: ${tag}`}><X size={13} aria-hidden="true" /></button>
                  </div>
                {/each}
                <label class="settings-line-field settings-line-field--wide">
                  <Plus size={15} aria-hidden="true" />
                  <input
                    class="settings-line-field__input"
                    type="text"
                    placeholder={$_("settings_addTagSubstring")}
                    aria-label={$_("settings_inline_blockedTags")}
                    bind:value={newTagInput}
                    onkeydown={(e) => { if (e.key === "Enter") addTag(); }}
                  />
                  {#if newTagInput.trim()}
                    <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={addTag}>{$_("common_add")}</button>
                  {:else if (store.settings.nsfwFilteredTags ?? []).length > 0}
                    <button class="n-btn n-btn--sm n-btn-ghost settings-quiet-head-action" type="button" onclick={resetTags}>{$_("settings_inline_reset")}</button>
                  {/if}
                </label>
                {/if}
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_content_languages")}</p>
              <p class="settings-card__intro settings-card__intro--quiet settings-list-intro">{$_("settings_content_languagesHint")}</p>
              <div class="settings-card__stack">
                {#each sourceLanguages as lang (lang.code)}
                  {@const count = sourceLanguageCount(lang.code)}
                  {@const enabled = enabledLanguages.includes(lang.code)}
                  <button
                    type="button"
                    class="settings-list-row settings-lang-row"
                    class:is-on={enabled}
                    aria-pressed={enabled}
                    onclick={() => toggleSourceLanguage(lang.code)}
                  >
                    <span class="settings-lang-row__check" aria-hidden="true">
                      {#if enabled}<Check size={13} weight="bold" />{/if}
                    </span>
                    <span class="settings-lang-row__label">{lang.label}</span>
                    <span class="settings-lang-row__count">{#if contentSources.length > 0}{$_(count === 1 ? "sources_count_source" : "sources_count_sources", { count })}{/if}</span>
                  </button>
                {/each}
              </div>
            </div>

            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_inline_sourceRules")}</p>
              <div class="settings-subtabs settings-source-tabs">
                {#each [["blocked", "settings_inline_blockedTab", blockedSourceGroups.length], ["allowed", "settings_inline_allowedTab", allowedSourceGroups.length]] as const as [mode, labelKey, count] (mode)}
                  <button class="settings-subtab" class:is-active={contentSourceRulesMode === mode} aria-pressed={contentSourceRulesMode === mode} type="button" onclick={() => (contentSourceRulesMode = mode)}>{$_(labelKey)}<b>{count}</b></button>
                {/each}
              </div>
              <div class="settings-card__stack">
                {#each shownRuleGroups as group (group.name)}
                  <div class="settings-list-row">
                    <LangFlag lang={sourceGroupLanguage(group)} />
                    <span class="settings-list-row__name content-source-name">{group.name}</span>
                    <button class="settings-list-row__act" type="button" onclick={() => toggleSourceRule(group)} aria-label={`${$_("common_remove")}: ${group.name}`}>{$_("common_remove")}</button>
                  </div>
                {/each}
                {#if activeRuleGroups.length === 0 && !sourceRuleQuery}
                  <p class="settings-list-note">{$_(contentSourceRulesMode === "blocked" ? "settings_inline_blockedSourcesEmpty" : "settings_inline_allowedSourcesEmpty")}</p>
                {/if}
                <label class="settings-line-field settings-line-field--wide">
                  <MagnifyingGlass size={15} aria-hidden="true" />
                  <input class="settings-line-field__input" type="text" placeholder={$_("settings_inline_filterSources")} aria-label={$_("settings_inline_filterSources")} bind:value={sourceSearch} />
                </label>
                {#if sourceRuleQuery}
                  {#each addableRuleGroups as group (group.name)}
                    <div class="settings-list-row">
                      <LangFlag lang={sourceGroupLanguage(group)} />
                      <span class="settings-list-row__name content-source-name">{group.name}</span>
                      <span class="settings-list-row__meta">{group.isNsfw ? "NSFW · " : ""}{group.sources.length > 1 ? $_("settings_content_languagesCount", { count: group.sources.length }) : group.sources[0].lang.toUpperCase()}</span>
                      <button class="settings-list-row__act settings-list-row__act--shown" type="button" onclick={() => toggleSourceRule(group)}>{$_(contentSourceRulesMode === "blocked" ? "settings_inline_block" : "settings_inline_allow")}</button>
                    </div>
                  {:else}
                    {#if shownRuleGroups.length === 0}
                      <p class="settings-list-note">{$_(contentSourcesLoading ? "settings_inline_loadingSources" : "settings_inline_noSourcesFound")}</p>
                    {/if}
                  {/each}
                {/if}
              </div>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "about"}
          data-settings-pane="about"
          hidden={tab !== "about"}
          aria-hidden={tab !== "about"}
        >
          {#if shouldRenderPane("about")}
          <div class="settings-grid">
            <div class="settings-card">
              <p class="settings-card__title">{$_("settings_about_thisBuild")}</p>
              <div class="settings-card__stack">
                <div
                  class="settings-row settings-mini-row"
                  aria-live="polite"
                  data-testid={availableUpdateRelease && updatePhase === "idle" ? "epigraph-update-available" : undefined}
                >
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("suwayomi.update.versionLabel", { version: appVersion })}</p>
                    <p class="settings-mini-row__hint">
                      {#if updatePhase === "downloading"}
                        {$_("settings_about_downloading", { version: stripV(targetTag ?? "") })}{" \u00b7 "}<b>{dlTotal ? $_("settings_about_downloaded", { done: fmtBytes(dlBytes), total: fmtBytes(dlTotal) }) : fmtBytes(dlBytes)}</b>
                      {:else if updatePhase === "ready"}
                        {$_("settings_about_ready", { version: stripV(targetTag ?? "") })}
                      {:else if updatePhase === "error"}
                        <span class="settings-about-bad">{$_("settings_inline_updateFailed")}</span>{" \u00b7 "}{presentOperationFailure(updateError, $_)}
                      {:else if releasesLoading}
                        <span class="settings-about-spin anim-spin" aria-hidden="true"></span>{$_("settings_about_checking")}
                      {:else if availableUpdateRelease}
                        {@const headline = releaseHeadline(desktopReleaseNotes(availableUpdateRelease.body))}
                        <span class="settings-about-new">{$_("settings_about_updateAvailable", { version: stripV(availableUpdateRelease.tag_name) })}</span>{headline ? ` \u00b7 ${headline}` : ""}
                      {:else if onLatestVersion}
                        <span class="settings-about-ok">{$_("settings_inline_latestVersion")}</span>{#if updateCheckedAt}{" \u00b7 "}<span class="settings-about-when">{$_("settings_about_checkedAt", { when: formatRelativeTimeInline(updateCheckedAt) })}</span>{/if}
                      {:else if updateCheckError}
                        <span class="settings-about-warn">{$_("feedback.signedUpdatesTitle")}</span>
                      {:else}
                        {$_("settings_inline_currentBuild")}
                      {/if}
                    </p>
                    {#if updatePhase === "downloading"}
                      <div class="ep-line settings-about-line" role="progressbar" aria-label={$_("settings_about_downloading", { version: stripV(targetTag ?? "") })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={dlTotal ? Math.round((dlBytes / dlTotal) * 100) : undefined}>
                        <div class="ep-line__fill" style:width={`${dlTotal ? (dlBytes / dlTotal) * 100 : 0}%`}></div>
                      </div>
                    {/if}
                  </div>
                  {#if updatePhase === "ready"}
                    <button class="ep-btn ep-btn--primary" type="button" onclick={restartNow}>{$_("settings_inline_restartNow")}</button>
                  {:else if updatePhase === "error"}
                    <button class="ep-btn" type="button" onclick={() => { cancelUpdate(); void loadReleases(); }}>{$_("firstRun_sync_tryAgain")}</button>
                  {:else if updatePhase === "idle" && !releasesLoading}
                    {#if availableUpdateRelease}
                      <button class="ep-btn ep-btn--primary" type="button" onclick={() => installUpdate(availableUpdateRelease)}>
                        {IS_WINDOWS ? $_("settings_inline_install") : $_("settings_inline_openOnGithub")}
                      </button>
                    {:else}
                      <button class="ep-link settings-about-check" type="button" onclick={() => void loadReleases()}>
                        {updateCheckError ? $_("firstRun_sync_tryAgain") : $_("suwayomi_update_checkForUpdates")}
                      </button>
                    {/if}
                  {/if}
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body"><p class="settings-mini-row__label">{$_("settings_about_platform")}</p></div>
                  <span class="settings-about-value">{IS_WINDOWS ? "Windows \u00b7 x64" : $_("settings_about_desktop")}</span>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body"><p class="settings-mini-row__label">{$_("settings_about_buildMode")}</p></div>
                  <span class="settings-about-value">{import.meta.env.MODE === "production" ? $_("settings_about_release") : $_("settings_about_development")}</span>
                </div>
              </div>
            </div>
            <div class="settings-card settings-card--suwayomi">
              <p class="settings-card__title">{$_("settings_about_suwayomi")}</p>
              <p class="settings-suwayomi-intro">{$_("settings_about_suwayomiHint")}</p>
              <SuwayomiUpdatePanel />
            </div>
            <div class="settings-card" data-testid="epigraph-release-history">
              <p class="settings-card__title">{$_("settings_inline_releaseHistory")}</p>
              <div class="settings-card__stack">
                {#each releases.slice(0, 4) as release (release.tag_name)}
                  {@const notes = desktopReleaseNotes(release.body)}
                  {@const headline = releaseHeadline(notes)}
                  {@const version = $_("suwayomi.update.versionLabel", { version: stripV(release.tag_name) })}
                  {@const isExpanded = expandedTag === release.tag_name}
                  <div class="settings-row settings-mini-row settings-release">
                    <button
                      class="settings-release__head"
                      type="button"
                      disabled={!notes}
                      aria-expanded={notes ? isExpanded : undefined}
                      onclick={() => (expandedTag = isExpanded ? null : release.tag_name)}
                    >
                      <span class="settings-mini-row__body">
                        <span class="settings-mini-row__label">{headline || version}</span>
                        <span class="settings-mini-row__hint">{[headline ? version : "", isCurrentVersion(release.tag_name) ? $_("ui_installed") : ""].filter(Boolean).join(" \u00b7 ")}</span>
                      </span>
                      <span class="settings-about-value">{fmtDate(release.published_at)}</span>
                    </button>
                    {#if isExpanded && notes}
                      <pre class="settings-release__notes">{notes}</pre>
                    {/if}
                  </div>
                {:else}
                  <p class="settings-suwayomi-intro">
                    {releasesLoading ? $_("settings_inline_fetchingReleases") : releasesError ? $_("settings_inline_couldNotFetchReleases") : $_("settings_inline_noReleasesFound")}
                  </p>
                {/each}
              </div>
              <button class="ep-link ep-link--accent settings-about-changelog" type="button" onclick={() => void openUrl(`${EPIGRAPH_GITHUB_URL}/releases`)}>
                {$_("settings_about_changelog")}<ArrowSquareOut size={13} weight="regular" aria-hidden="true" />
              </button>
            </div>
          </div>
          {/if}
        </section>
        <section
          class="settings-pane"
          class:is-active={tab === "devtools"}
          data-settings-pane="devtools"
          hidden={tab !== "devtools"}
          aria-hidden={tab !== "devtools"}
        >
          {#if shouldRenderPane("devtools")}
          <div class="settings-grid">
            <div class="settings-card" data-preview-anchor="devtools">
              <p class="settings-card__title">{$_("settings_inline_devTools")}</p>
              <div class="settings-card__stack">
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_previewIdleScreen")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_previewIdleScreenHint")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={triggerSplash} style={splashTriggered ? "background:var(--accent-fg);color:var(--bg-base);border-color:var(--accent-fg);transition:all 0.15s ease" : ""}>
                    {$_("settings_inline_showIdle")}
                  </button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_logs")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_inline_openLogsHint")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={openAppLogs}>{$_("settings_inline_openLogs")}</button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_themeTokens")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_themeTokensDescription")}</p>
                  </div>
                  <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => onOpenThemeEditor?.(null, undefined, true)}>{$_("settings_inline_inspect")}</button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_readerDebug")}</p>
                    <p class="settings-mini-row__hint">{$_("settings_readerDebugDescription")}</p>
                  </div>
                  <button role="switch" aria-checked={store.settings.readerDebug ?? false} aria-label={$_("settings_readerDebug")} class="settings-toggle" class:is-on={store.settings.readerDebug ?? false} type="button" onclick={() => updateSettings({ readerDebug: !(store.settings.readerDebug ?? false) })}></button>
                </div>
                <div class="settings-row settings-mini-row">
                  <div class="settings-mini-row__body">
                    <p class="settings-mini-row__label">{$_("settings_inline_buildMode")}</p>
                  </div>
                  <span class="settings-about-value">{import.meta.env.MODE === "production" ? $_("settings_about_release") : $_("settings_about_development")}</span>
                </div>
              </div>
            </div>
            <div class="settings-card settings-reset-card">
              <p class="settings-card__title">{$_("settings_inline_resetSettings")}</p>
              <div class="settings-row settings-mini-row">
                <div class="settings-mini-row__body">
                  <p class="settings-mini-row__label">{$_("settings_inline_resetAllConfigsToDefault")}</p>
                  <p class="settings-mini-row__hint">{$_(clearAsk === "settings" ? "settings_inline_resetAllConfigsQuestion" : "settings_inline_resetAllConfigsHint")}</p>
                </div>
                {@render clearButtons("settings", $_("settings_inline_reset"), resetAllSettingsToDefaults)}
              </div>
            </div>
          </div>
          {/if}
        </section>
      </div>
      {#if firstRunPane === null && tab !== "appearance" && tab !== "storage" && tab !== "about" && !(tab === "reader" && readerPage !== "main")}
        <SettingsPreviewStage {tab} logLines={logTail} tts={readerTts} syncDevice={syncPreviewDevice} syncJoined={syncPreviewJoined} {flareInstanceLabel} {boundKeys} {previewKeys} {readerSubtab} {trackerPreviewRows}
          refreshSummary={libraryRefreshSummary} selectedThemeId={previewThemeId ?? (systemThemeChoice ? "system" : store.settings.theme)} />
      {/if}
      </div>
    </section>
  </div>
  {#if advStorageOpen && storageAdvancedSource === "backup" && backupViewMode === "create"}
    {#snippet partRow(label: string, hint: string, checked: boolean, toggle: () => void, sub = false)}
      <button type="button" class={["ep-dlg-check backup-part", sub && "is-sub"]} role="checkbox" aria-checked={checked} aria-label={label}
        disabled={backupExporting} onclick={toggle}>
        <span class="ep-check">{#if checked}<Check weight="bold" aria-hidden="true" />{/if}</span>
        <span class="backup-part__copy"><strong>{label}</strong><small>{hint}</small></span>
      </button>
    {/snippet}
    <Dialog title={$_("settings_backup_createTitle")} lede={$_("settings_backup_createIntro")}
      onconfirm={() => { if (!backupExportDisabled) void exportBackup(); }} onclose={closeStorageBackupPanel}>
      <div class="backup-parts">
        {@render partRow($_("settings_backup_includeComics"), $_("settings_backup_includeComicsHint"), backupUnifiedIncludeManga, () => (backupUnifiedIncludeManga = !backupUnifiedIncludeManga))}
        {#if backupOnlyMangaSelected}
          {@render partRow($_("settings_backup_mihonFormat"), $_("settings_backup_mihonFormatHint"), backupMangaNativeFormat, () => (backupMangaNativeFormat = !backupMangaNativeFormat), true)}
        {/if}
        {@render partRow($_("settings_backup_includeBooks"), $_("settings_backup_includeBooksHint"), backupUnifiedIncludeBooks, () => (backupUnifiedIncludeBooks = !backupUnifiedIncludeBooks))}
        {#if backupUnifiedIncludeBooks}
          {@render partRow($_("settings_backup_booksWithoutFiles"), $_("settings_backup_booksWithoutFilesHint"), backupBooksOnlyMetadataOnly, () => (backupBooksOnlyMetadataOnly = !backupBooksOnlyMetadataOnly), true)}
        {/if}
        {@render partRow($_("settings_backup_includeNovels"), $_("settings_backup_includeNovelsHint"), backupUnifiedIncludeNovels, () => (backupUnifiedIncludeNovels = !backupUnifiedIncludeNovels))}
        {@render partRow($_("settings_backup_includeHistory"), $_("settings_backup_includeHistoryHint"), backupUnifiedIncludeApp, () => (backupUnifiedIncludeApp = !backupUnifiedIncludeApp))}
      </div>
      {#if backupError}
        <p class="backup-note is-warn" role="alert">{presentOperationFailure(backupError, $_)}</p>
      {/if}
      {#snippet footer()}
        <button type="button" class="ep-btn ep-btn--ghost" onclick={closeStorageBackupPanel}>{$_("ui_cancel")}<kbd aria-hidden="true">Esc</kbd></button>
        <button type="button" class="ep-btn ep-btn--primary" onclick={exportBackup} disabled={backupExportDisabled}>
          {backupExporting ? $_("settings_inline_exporting") : $_("settings_inline_exportBackup")}<kbd aria-hidden="true">Enter</kbd>
        </button>
      {/snippet}
    </Dialog>
  {:else if advStorageOpen && storageAdvancedSource === "backup" && backupViewMode === "restore"}
    {@const page = backupRestorePage === "main" && backupRestoreResults && !backupRestoring && !backupError ? "results" : backupRestorePage}
    {@const installs = (backupDependencyCounts?.repositories ?? 0) + (backupDependencyCounts?.extensions ?? 0) > 0}
    {#snippet restoreFooter()}
      {#if page === "main" && backupRestoring && activeRestoreWorkflow}
        <button type="button" class="ep-btn ep-btn--ghost" disabled={restoreCancellationRequested} onclick={cancelRestore}>{$_("ui_cancel")}</button>
      {:else if page === "main"}
        <button type="button" class="ep-btn ep-btn--ghost" onclick={closeStorageBackupPanel}>{$_("ui_cancel")}<kbd aria-hidden="true">Esc</kbd></button>
      {:else}
        <button type="button" class="ep-btn ep-btn--ghost" onclick={() => (backupRestorePage = "main")}>{$_("ui_back")}<kbd aria-hidden="true">Esc</kbd></button>
      {/if}
      <button type="button" class="ep-btn ep-btn--primary" onclick={page === "confirm" ? confirmSelectedRestore : startSelectedRestore} disabled={!backupImportKind || backupStartDisabled}>
        {backupRestoreButtonLabel()}<kbd aria-hidden="true">Enter</kbd>
      </button>
    {/snippet}
    <Dialog footer={page === "results" ? undefined : restoreFooter} size={page === "sources" ? "l" : "m"}
      title={page === "sources" ? $_(installs ? "settings_backup_sourcesInstallTitle" : "settings_backup_sourcesTitle")
        : page === "confirm" ? $_("settings_backup_confirmTarget", { target: backupCurrentTargetSummary })
        : page === "results" ? $_("settings_backup_resultTitle") : $_("settings_backup_restoreTitle")}
      lede={page === "sources" ? (installs ? $_("settings_backup_sourcesInstallNote") : undefined)
        : page === "confirm" ? (backupDependencyPreview?.requiresConfirmation ? $_("settings_backup_confirmRepositories") : undefined)
        : page === "results" ? undefined : $_("settings_backup_restoreIntro")}
      onescape={() => { if (backupRestorePage === "main") return false; backupRestorePage = "main"; return true; }}
      onconfirm={() => {
        if (page === "results" || !backupImportKind || backupStartDisabled) return;
        void (page === "confirm" ? confirmSelectedRestore() : startSelectedRestore());
      }}
      onclose={closeStorageBackupPanel}>
      <div class="backup-restore" bind:this={backupSectionEl}>
        <input bind:this={backupFileInput} type="file" accept=".epigraphbk,.aethonbk,.tachibk,.proto.gz,.proto,.zip,*/*" style="display:none" onchange={onBackupFileSelected} />
        {#if backupInspectedEntry && backupRestoreTargetMode === "current-profile" && backupInspectedEntry.libraryKinds.some(kind => kind === "manga" || kind === "novels")}
          <!-- First Run's list, kept mounted so "Restore" installs exactly what it shows. -->
          <div class="backup-dependencies" class:is-hidden={page !== "sources"}>
            {#key backupInspectedEntry}
              <FirstRunDependencies bind:this={backupDependencies} entries={[backupInspectedEntry]} heading={false}
                choices={{ [backupInspectedEntry.key]: backupReviewSelections }}
                disabled={backupRestoring || backupValidating}
                onChoices={(_key, choices) => backupReviewSelections = choices}
                onCounts={(counts) => backupDependencyCounts = counts}
                onSuggestions={(_key, sources) => backupSuggestions = sources}
                onProgress={(progress) => backupInstalls = progress} />
            {/key}
          </div>
        {/if}
        {#if page === "results"}
          <div class="backup-parts" data-backup-results>
            {#each backupRestoreResults ?? [] as result (result.kind)}
              {@const status = result.outcome === "unknown" ? "unknown" : result.status}
              <div class="backup-result">
                <span class="backup-result__name">{backupPayloadKindLabel(result.kind)}</span>
                <span class="backup-result__status"><span class={["ep-dot", status === "success" ? "ep-dot--ok" : status === "failed" ? "ep-dot--danger" : status !== "skipped" && "ep-dot--warn"]}></span>{backupPayloadStatusLabel(status)}</span>
                {#if result.kind === "repositories"}
                  <small>{result.summary}</small>
                  <ul class="backup-skipped-repos">
                    {#each result.warnings as url (url)}<li title={url}>{repositoryLabel(url)}</li>{/each}
                  </ul>
                {:else}
                  {#each [...new Set([...(status === "failed" || status === "unknown" ? [result.outcome] : []), ...result.warnings, ...(result.detail ? [result.detail] : [])].map(note => restoreNote(note, $_)))] as note (note)}<small>{note}</small>{/each}
                {/if}
              </div>
            {/each}
          </div>
        {:else if page === "main"}
          <div class="backup-file-row">
            <span class={["backup-file", !backupSelectedFileLabel && "is-empty", backupValidating && "is-reading"]} title={backupSelectedFileLabel ?? undefined}>{backupSelectedFileLabel ?? $_("settings_backup_noFile")}</span>
            <button type="button" class="ep-btn" onclick={triggerBackupImport} disabled={backupExporting || backupValidating || backupRestoring}>
              {backupSelectedFileLabel ? $_("settings_backup_change") : $_("settings_storage_chooseFile")}
            </button>
            {#if backupValidating}
              <span class="backup-file-reading" role="status" aria-label={$_("settings_inline_inspecting")}><CircleNotch size={16} weight="bold" class="anim-spin" /></span>
              <!-- Keeps the line of the counts, so the dialog does not grow when they arrive. -->
              <small aria-hidden="true">&nbsp;</small>
            {:else if backupDependencyPreview?.titleCount != null}
              <small>{backupDependencyPreview.titleCount} {$_("ui_titles")}{#if backupDependencyPreview.chapterCount}{" · "}{backupDependencyPreview.chapterCount} {$_("ui_chapters")}{/if}</small>
            {/if}
          </div>
          {#if backupRestoring}
            <div class="backup-progress" role="status" aria-live="polite">
              <div class="ep-line">
                {#if backupRestorePercent > 0}
                  <span class="ep-line__fill" style:width={`${backupRestorePercent}%`}></span>
                {:else}
                  <span class="ep-line__fill is-waiting"></span>
                {/if}
              </div>
              <p>
                {backupInstalls?.current && backupRestoredFraction === 0 ? $_("firstRun.backup.installingItem", { name: backupInstalls.current, current: Math.min(backupInstalls.done + 1, backupInstalls.total), total: backupInstalls.total })
                  : $_("settings_inline_restoring")}
                {#if backupRestorePercent > 0}· {backupRestorePercent}%{/if}
              </p>
            </div>
          {/if}
          {#if backupRestoreHandoffSession}
            <p class="backup-note">{$_("settings_inline_restoreHandoffActive")}</p>
          {:else if backupRestoreSourceProfileId}
            <p class="backup-note">{$_("settings_inline_originSession", { session: getLocalProfileMeta(backupRestoreSourceProfileId)?.label ?? backupRestoreSourceProfileId.toUpperCase() })}</p>
          {/if}
          {#if backupImportKind === "epigraph" && backupUnifiedPlan}
            <h3 class="backup-label">{$_("settings_backup_restoreParts")}</h3>
            <div data-backup-review>
              {#each backupPayloadsInCreateOrder(backupUnifiedPlan.payloads) as payload (payload.kind)}
                {@const on = Boolean(backupUnifiedSelection[payload.kind])}
                {@const about = backupPayloadCount(payload) ?? (payload.kind === "app" ? $_("settings_backup_includeHistoryHint") : restorePayloadSummary(payload, $_))}
                {#if isPayloadExecutable(payload)}
                  <button type="button" class="ep-dlg-check backup-part" role="checkbox" aria-checked={on} aria-label={backupPayloadKindLabel(payload.kind)}
                    disabled={!payload.canExecuteRestore || !payload.canRestoreNow || backupRestoring}
                    onclick={() => { backupUnifiedSelection = { ...backupUnifiedSelection, [payload.kind]: !on }; }}>
                    <span class="ep-check">{#if on}<Check weight="bold" aria-hidden="true" />{/if}</span>
                    <span class="backup-part__copy"><strong>{backupPayloadKindLabel(payload.kind)}</strong><small>{about}</small></span>
                  </button>
                {:else}
                  <div class="ep-dlg-check backup-part is-off">
                    <span class="backup-part__copy"><strong>{backupPayloadKindLabel(payload.kind)}</strong><small>{about}</small></span>
                  </div>
                {/if}
              {/each}
            </div>
          {:else if backupImportKind === "manga" && backupRestoreTargetMode === "other-local-profile" && otherLocalProfileMeta}
            <p class="backup-note">{$_("outcomes.restoreHandoff", { profile: profileName(otherLocalProfileMeta.label) })}</p>
          {/if}
          {#if backupShowsSourcesRow}
            <button class="ep-dlg-check backup-nav-row" type="button" onclick={() => (backupRestorePage = "sources")} disabled={backupRestoring}>
              {$_("settings_backup_sourcesTitle")}
              <span class="ep-dlg-check__n">{#if backupSourcesStatus}{backupSourcesStatus}{:else if !backupValidating}<CircleNotch size={14} weight="bold" class="anim-spin" />{/if}</span>
              <CaretRight size={14} weight="bold" aria-hidden="true" />
            </button>
          {/if}
          {#if backupImportKind && backupCanUseOtherProfileTarget}
            <h3 class="backup-label" id="backup-target-label">{$_("settings_inline_restoreTarget")}</h3>
            <div role="radiogroup" aria-labelledby="backup-target-label">
              {#each [["current-profile", $_("settings_inline_currentProfile")], ["other-local-profile", otherLocalProfileMeta ? profileName(otherLocalProfileMeta.label) : $_("settings_inline_otherLocalProfile")]] as [mode, label] (mode)}
                <button type="button" class="ep-dlg-check" role="radio" aria-checked={backupRestoreTargetMode === mode} disabled={backupRestoring}
                  onclick={() => {
                    backupRestoreTargetMode = mode as typeof backupRestoreTargetMode;
                    if (mode === "other-local-profile") backupRestoreCurrentProfileConfirmed = false;
                  }}>
                  <span class="ep-check">{#if backupRestoreTargetMode === mode}<Check weight="bold" aria-hidden="true" />{/if}</span>
                  {label}
                </button>
              {/each}
            </div>
          {/if}
          {#if backupImportKind && backupResolvedExecutionBlockedReason}
            <p class="backup-note is-warn" role="alert">{$_(backupUnifiedPlan?.executionBlockedReason ? "settings_inline_restoreBlocked" : "settings_inline_restoreTargetNeedsAttention")}</p>
          {/if}
          {#if backupError}
            <p class="backup-note is-warn backup-error" role="alert">{presentOperationFailure(backupError, $_)}</p>
          {/if}
        {/if}
      </div>
    </Dialog>
  {/if}
</main>

{#if savedThemeMenu}
  {@const menu = savedThemeMenu}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    onClose={() => (savedThemeMenu = undefined)}
    items={[
      { label: $_("settings_appearance_editTheme"), icon: Palette, onClick: () => editSavedTheme(menu) },
      { label: $_("settings_appearance_duplicate"), icon: Copy, onClick: () => duplicateSavedTheme(menu.theme) },
      { label: $_("settings_inline_exportAsFile"), icon: Export, onClick: () => exportSavedTheme(menu.theme) },
      { separator: true },
      { label: $_("common_delete"), icon: Trash, danger: true, onClick: () => (themeToDelete = { id: menu.theme.id, name: menu.theme.name }) },
    ]}
  />
{/if}
{#if catMenu}
  {@const menu = catMenu}
  <ContextMenu x={menu.x} y={menu.y} onClose={() => (catMenu = undefined)} items={categoryMenuItems(menu)} />
{/if}
{#if themeToDelete}
  <ThemeDeleteDialog name={themeToDelete.name} onClose={() => (themeToDelete = undefined)} onConfirm={confirmThemeDelete} />
{/if}
{#if syncDeviceMenu}
  {@const menu = syncDeviceMenu}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    onClose={() => (syncDeviceMenu = undefined)}
    items={[
      ...(syncReplication?.activeSessionKey && !syncdDeviceStatus(menu.device).inactive
        ? [{ label: syncPaused ? $_("syncd_pane_resume") : $_("syncd_pane_pause"), icon: syncPaused ? Play : Pause, onClick: () => void toggleSyncPaused() }]
        : []),
      { label: $_("syncd_pane_forget"), icon: Trash, danger: true, onClick: () => (syncForgetAskId = menu.device.deviceId) },
    ]}
  />
{/if}
{#if syncJoinedMenu}
  {@const menu = syncJoinedMenu}
  {@const reauth = syncdJoinedStatus(menu.session, syncReplication).reauth}
  <ContextMenu
    x={menu.x}
    y={menu.y}
    onClose={() => (syncJoinedMenu = undefined)}
    items={[
      ...(reauth ? [] : [{ label: syncPaused ? $_("syncd_pane_resume") : $_("syncd_pane_pause"), icon: syncPaused ? Play : Pause, onClick: () => void toggleSyncPaused() }]),
      { label: $_("syncd_pane_forget"), icon: Trash, danger: true, onClick: () => (syncForgetAskId = `session:${menu.session.sessionKey}`) },
    ]}
  />
{/if}
<script module lang="ts">
  function focusInput(node: HTMLElement) { node.focus(); }
  function focusEl(node: HTMLElement) { setTimeout(() => node.focus(), 0); }
</script>

{#snippet clearButtons(id: "history" | "wipe" | "settings", label: string, run: () => void, disabled = false)}
  <div class="settings-profile-actions">
    {#if clearAsk === id}
      <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => (clearAsk = null)}>{$_("ui_cancel")}</button>
      <button class="n-btn n-btn--sm n-btn-ghost n-btn-danger" type="button" onclick={() => confirmClear(run)}>{label}</button>
    {:else}
      <button class="n-btn n-btn--sm n-btn-ghost n-btn-danger" type="button" {disabled} onclick={() => (clearAsk = id)}>{label}</button>
    {/if}
  </div>
{/snippet}

{#snippet profileResetHint(id: LocalProfileId, rest: string)}
  {#if profileResetError?.id === id}
    <p class="settings-mini-row__hint settings-mini-row__hint--bad" role="alert">{presentOperationFailure(profileResetError.failure, $_)}</p>
  {:else}
    <p class="settings-mini-row__hint">{profileDataDeleteConfirmId === id ? $_("settings.general.profiles.resetQuestion") : rest}</p>
  {/if}
{/snippet}

{#snippet profileResetButtons(id: LocalProfileId, name: string)}
  {#if profileDataDeleteBusy === id}
    <span class="settings-profile-busy" role="status">{$_("common.resetting")}</span>
  {:else if profileDataDeleteConfirmId === id}
    <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => (profileDataDeleteConfirmId = null)}>{$_("ui_cancel")}</button>
    <button class="n-btn n-btn--sm n-btn-ghost n-btn-danger" type="button" onclick={() => resetLocalProfileDataFromSettings(id)}>{$_("common.confirmReset")}</button>
  {:else}
    <button
      class="n-btn n-btn--sm n-btn-ghost n-btn-danger"
      type="button"
      disabled={profileDataDeleteBusy !== null}
      aria-label={name ? `${$_("settings.general.profiles.reset")}: ${name}` : undefined}
      onclick={() => askProfileReset(id)}
    >{$_("settings.general.profiles.resetAction")}</button>
  {/if}
{/snippet}
<style>

  .settings-storage-works { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: 6px var(--settings-group-gap, 40px); margin-top: 8px; }
  .settings-storage-work {
    display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 14px;
    min-height: 51px; padding: 9px 0; border-bottom: 1px solid var(--ep-line);
  }
  .settings-storage-work__copy { grid-column: 2; min-width: 0; }
  .settings-storage-work__copy:first-child { grid-column: 1 / span 2; }
  .settings-storage-work__title { margin: 0; font-size: 14px; line-height: 18px; }
  .settings-storage-work .settings-mini-row__hint { margin-top: 2px; }
  :global(.settings-storage-cover) { width: 34px; height: 51px; flex-shrink: 0; border-radius: var(--ep-radius-cover); }
  .settings-storage-work-size { color: var(--ep-ink-1); font: 500 13px/18px var(--ep-font-ui); font-variant-numeric: tabular-nums; text-align: right; }
  .settings-storage-work-size i { display: block; width: 64px; height: 2px; margin-top: 6px; overflow: hidden; border-radius: var(--radius-full); background: var(--ep-track); }
  .settings-storage-work-size i::before { content: ""; display: block; width: var(--work-share, 0%); height: 100%; background: var(--ep-accent); }
  .settings-storage-grid { align-items: start; }
  .settings-storage-grid > .settings-card--wide { grid-column: 1 / -1; }
  .settings-page [data-settings-pane="tracking"] .settings-grid { padding-top: 12px; }
  .settings-page:not(.settings-page--first-run) [data-settings-pane="appearance"] .settings-grid > .settings-card--wide { grid-column: 1 / -1; }
  .settings-page [data-settings-pane="tracking"] .settings-mini-row--tracker { min-height: 48px; border-top: 0; align-items: center; }
  .settings-page [data-settings-pane="tracking"] .tracker-logo { display: none; }
  .settings-page [data-settings-pane="tracking"] .tracker-name-block { display: flex; flex-direction: row; align-items: baseline; gap: 10px; }
  .settings-page [data-settings-pane="tracking"] .tracker-label { font-size: 13px; }
  .settings-page [data-settings-pane="tracking"] .tracker-status-pill { font-size: 12px; }
  .settings-page [data-settings-pane="tracking"] .tracker-status-pill.pill-on::before {
    content: "";
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-inline-end: 4px;
    border-radius: var(--radius-full);
    background: var(--ep-ok);
    vertical-align: 1px;
  }
  .settings-page .settings-grid.settings-storage-grid .settings-card__title { font-size: 14px; font-weight: 600; line-height: 20px; }
  .settings-page .settings-grid.settings-storage-grid .settings-mini-row__label { font-size: 13px; line-height: 18px; }
  .settings-page .settings-grid.settings-storage-grid .settings-mini-row__hint { font-size: 12px; line-height: 16px; }
  .settings-storage-grid > .settings-card:not(.settings-card--wide) > .settings-card__stack > .settings-row {
    border-top: 0;
    padding-block: 7px;
    min-height: 50px;
  }

  .settings-update-category {
    display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; align-items: center; gap: 10px;
    width: 100%; min-height: 40px; padding: 0; border: 0; border-radius: var(--ep-radius-sm);
    background: transparent; color: var(--ep-ink-1); text-align: start; font: inherit; font-size: 13px; cursor: pointer;
  }
  .settings-update-category:hover:not(:disabled) { color: var(--ep-accent); }
  .settings-update-category:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 2px; }
  .settings-update-category__check { display: grid; place-items: center; color: var(--ep-accent); }
  .select-wrap { position: relative; flex-shrink: 0; }
  .settings-subgroup { display: grid; margin-left: 14px; padding-left: 12px; border-left: 2px solid var(--component-settings-border-dim); transition: opacity 120ms ease; }
  .settings-subgroup.is-disabled { opacity: 0.55; }

  .select-btn { display: flex; align-items: center; gap: var(--sp-2); min-height: 32px; font-size: 12px; font-weight: 600; color: var(--component-settings-text-primary); background: var(--component-settings-input-bg); border: 1px solid var(--component-settings-input-border); border-radius: var(--component-settings-select-button-radius); padding: 0 12px; cursor: pointer; min-width: 130px; transition: background 250ms ease, transform 450ms var(--ui-spring); }
  .select-btn:hover { background: var(--component-settings-surface-overlay); }
  .select-btn--wide { min-width: 190px; }
  .select-caret { color: var(--text-faint); transition: transform var(--t-base); flex-shrink: 0; margin-left: auto; }
  .select-caret.open { transform: rotate(180deg); }
  .select-menu { position: absolute; top: calc(100% + 4px); right: 0; width: max-content; min-width: 100%; max-width: 280px; max-height: 320px; overflow-y: auto; overscroll-behavior: contain; background: var(--component-settings-select-menu-bg); border: 1px solid var(--component-settings-select-menu-border); border-radius: var(--radius-md); padding: var(--sp-1); z-index: var(--component-settings-select-menu-z-index); box-shadow: var(--component-settings-select-menu-shadow); animation: scaleIn 320ms var(--ui-spring) both; transform-origin: top right; }
  .select-option { display: block; width: 100%; padding: 6px var(--sp-3); border-radius: var(--radius-sm); font-size: var(--text-sm); color: var(--text-secondary); background: none; border: none; cursor: pointer; text-align: left; transition: background var(--t-fast), color var(--t-fast); }
  .select-option:hover { background: var(--bg-overlay); color: var(--text-primary); }
  .select-option.active { color: var(--accent-fg); background: var(--accent-muted); }
  .scale-row { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); }
  .scale-slider { flex: 1; }
  .scale-val-input {
    font-family: var(--font-ui); font-size: var(--text-xs); color: var(--text-secondary);
    width: 42px; text-align: center; padding: 3px 4px;
    background: var(--component-settings-input-bg); border: 1px solid transparent;
    border-radius: var(--radius-sm); outline: none;
    transition: border-color var(--t-base);
    appearance: textfield;
    -moz-appearance: textfield;
  }
  .scale-val-input::-webkit-inner-spin-button,
  .scale-val-input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  .scale-val-input:focus { border-color: var(--border-strong); }
  .scale-pct { font-family: var(--font-ui); font-size: var(--text-xs); color: var(--text-faint); margin-left: calc(var(--sp-1) * -1); }
  .settings-mini-action {
    min-height: 28px;
    padding: 0 10px;
    border-radius: var(--component-settings-mini-action-radius);
    font-size: 11px;
    line-height: 1;
  }
  .settings-state {
    margin-top: 12px;
  }
  .settings-state:first-child {
    margin-top: 0;
  }
  .settings-state--spaced {
    margin-top: 14px;
  }
  .settings-storage-meter {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: var(--sp-4);
    margin-top: 20px;
  }
  .settings-storage-meter__text {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .settings-storage-meter__value {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    color: var(--text-muted);
    line-height: var(--leading-snug);
    white-space: nowrap;
    text-align: right;
  }
  .settings-storage-meter__value.is-empty {
    font-family: var(--font-ui);
    color: var(--text-faint);
  }
  .storage-bar {
    width: 100%;
    height: 5px;
    margin-top: 14px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--component-settings-meter-track-bg);
    box-shadow: var(--component-settings-meter-track-shadow);
  }
  .storage-bar-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--component-settings-meter-fill-bg);
    transition: width 220ms ease;
  }
  .storage-bar-fill.warn {
    background: var(--component-settings-meter-warn-bg);
  }
  .storage-bar-fill.critical {
    background: var(--component-settings-meter-critical-bg);
  }
  .settings-storage-footer {
    margin-top: 18px;
    justify-content: space-between;
    gap: var(--sp-3);
  }
  .settings-storage-footer .settings-card__footer-status {
    min-width: 0;
    white-space: nowrap;
  }
  .settings-storage-action-group {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--sp-2);
    flex-wrap: wrap;
    margin-left: auto;
  }
  .path-input-error {
    border-color: var(--component-settings-border-focus) !important;
    box-shadow: var(--component-focus-ring);
  }
  .settings-release { display: block; }
  .settings-release__head {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 24px;
    width: 100%; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: start; cursor: pointer;
  }
  .settings-release__head:not(:disabled) { cursor: pointer; }
  .settings-release__head:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 4px; border-radius: var(--ep-radius-sm); }
  .settings-release__head .settings-mini-row__label,
  .settings-release__head .settings-mini-row__hint { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .settings-release__head:not(:disabled):hover .settings-mini-row__label { color: var(--ep-accent); }
  .settings-release__notes {
    max-height: 260px; margin: 8px 0 6px; overflow-y: auto;
    color: var(--ep-ink-2); font: 400 12px/18px var(--ep-font-ui); white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .settings-about-value { color: var(--ep-ink-2); font: 400 13px/18px var(--ep-font-ui); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .settings-about-line { width: min(260px, 100%); margin-top: 10px; }
  .settings-about-check { font-size: 13px; white-space: nowrap; }
  .settings-about-changelog { display: inline-flex; align-items: center; gap: 6px; justify-self: start; align-self: flex-start; margin-top: 10px; font-size: 13px; }
  .settings-about-spin {
    display: inline-block; width: 10px; height: 10px; margin-inline-end: 8px; vertical-align: -1px;
    border: 1.5px solid var(--ep-track); border-top-color: var(--ep-accent); border-radius: var(--radius-full);
  }
  .tracker-identity { display: flex; align-items: center; gap: var(--sp-3); flex-shrink: 0; }
  .tracker-logo { width: 28px; height: 28px; border-radius: var(--radius-sm); object-fit: contain; flex-shrink: 0; }
  .tracker-name-block { display: flex; flex-direction: column; gap: 3px; }
  .tracker-label { font-size: var(--text-sm); color: var(--text-secondary); font-weight: var(--weight-medium); }
  .tracker-status-pill { font-family: var(--font-ui); font-size: var(--text-2xs); letter-spacing: 0; text-transform: none; padding: 2px 8px; border-radius: var(--radius-full); border: 0; color: var(--text-faint); background: var(--ui-surface); width: fit-content; }
  .tracker-status-pill.pill-on { color: var(--accent-fg); background: var(--accent-muted); }
  .tracker-action { display: flex; align-items: center; justify-content: flex-end; gap: 18px; flex: 1; min-width: 0; }
  .sec-status-pill { font-family: var(--font-ui); font-size: var(--text-2xs); letter-spacing: 0; text-transform: none; padding: 2px 8px; border-radius: var(--radius-full); border: 0; color: var(--text-faint); background: var(--ui-surface); flex-shrink: 0; cursor: default; }
  .sec-pill-on { color: var(--accent-fg); background: var(--accent-muted); }
  @keyframes fadeIn  { from { opacity: 0 }           to { opacity: 1 } }
  @keyframes scaleIn { from { transform: scale(0.97); opacity: 0 } to { transform: scale(1); opacity: 1 } }
  .backup-parts { margin-top: 16px; }
  .backup-part { align-items: flex-start; padding: 8px 0; }
  .backup-part.is-sub { width: calc(100% - 28px); margin-left: 28px; }
  .backup-part.is-off { color: var(--ep-ink-3); }
  .backup-part > .ep-check { margin-top: 2px; }
  .backup-part__copy { display: grid; min-width: 0; }
  .backup-part__copy strong { font-weight: 500; }
  .backup-part__copy small { color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .backup-label { margin: 24px 0 6px; color: var(--ep-ink-3); font-size: 13px; font-weight: 500; line-height: 18px; }
  .backup-note { margin: 16px 0 0; color: var(--ep-ink-3); font-size: 13px; line-height: 19px; overflow-wrap: anywhere; }
  .backup-note.is-warn { color: var(--ep-warn); }
  .backup-note .ep-dot { margin-right: 8px; }
  .backup-file-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 22px; margin-top: 20px; }
  .backup-file-row small { grid-column: 1 / -1; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .backup-file-row .ep-btn { height: 36px; font-size: 14px; }
  .backup-file, .backup-file-reading { grid-area: 1 / 1; }
  .backup-file { overflow: hidden; height: 36px; box-shadow: var(--ep-field-line); color: var(--ep-ink-1); font-size: 14px; line-height: 36px; text-overflow: ellipsis; white-space: nowrap; }
  .backup-file.is-empty { color: var(--ep-ink-3); }
  .backup-file.is-reading { padding-right: 28px; }
  .backup-file-reading { display: grid; align-self: center; justify-self: end; color: var(--ep-accent); }
  .backup-progress { margin-top: 16px; }
  .backup-progress p { margin: 8px 0 0; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .backup-progress .is-waiting { width: 38%; animation: backupProgress 1.2s ease-in-out infinite; }
  @keyframes backupProgress { from { transform: translateX(-110%); } to { transform: translateX(290%); } }
  .backup-dependencies.is-hidden { display: none; }
  .backup-nav-row { margin-top: 10px; font-weight: 500; }
  .backup-nav-row :global(svg) { flex: none; color: var(--ep-ink-3); }
  .backup-result { display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 8px 0; }
  .backup-result__name { font-size: 14px; font-weight: 500; line-height: 20px; }
  .backup-result__status { display: inline-flex; align-items: center; gap: 8px; color: var(--ep-ink-2); font-size: 13px; line-height: 20px; }
  .backup-result small, .backup-skipped-repos { grid-column: 1 / -1; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; overflow-wrap: anywhere; }
  .backup-skipped-repos { margin: 4px 0 0; padding: 0; list-style: none; }
  /* Approved boxless Settings shell: the shared Sidebar can take over navigation by passing navigationMode="external". */
  .settings-page:not(.settings-page--first-run) {
    display: grid;
    grid-template-columns: var(--ep-side-w, 236px) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    height: 100%;
    min-height: 0;
    overflow: hidden;
    color: var(--ep-ink-1);
    background: transparent;
  }
  .settings-page:not(.settings-page--first-run).settings-page--external-nav { grid-template-columns: minmax(0, 1fr); }
  :global(.epigraph-app-shell.is-rail) .settings-page:not(.settings-page--first-run, .settings-page--external-nav) {
    grid-template-columns: var(--ep-rail-w) minmax(0, 1fr);
  }
  :global(.settings-page:not(.settings-page--first-run) > .settings-navigator) { grid-column: 1; grid-row: 1; }
  .settings-page:not(.settings-page--first-run) > .settings-workbench {
    grid-column: 2;
    grid-row: 1;
    min-width: 0;
    min-height: 0;
    display: block;
    margin: 0 var(--ep-canvas-gap, 8px) var(--ep-canvas-gap, 8px) 0;
    border-radius: var(--ep-radius-sheet, 14px);
    overflow: hidden;
    background: var(--ep-canvas-glow), var(--ep-bg-canvas);
    box-shadow: var(--ep-canvas-rim);
  }
  .settings-page:not(.settings-page--first-run).settings-page--external-nav > .settings-workbench { grid-column: 1; }
  .settings-page .settings-pane-shell[hidden] { display: none; }
  .settings-pane-shell {
    --settings-preview-width: clamp(300px, 30cqw, 380px);
    --settings-preview-gap: clamp(40px, 5cqw, 80px);
    --settings-group-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
    --settings-group-gap: clamp(40px, 4cqw, 72px);
    min-width: 0;
    min-height: 0;
    height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    container: settings-appearance / inline-size;
  }
  .settings-page:not(.settings-page--first-run) .settings-pane-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 16px;
    flex: none;
    padding: 32px clamp(28px, 3.4cqw, 56px) 18px;
    border: 0;
  }
  .settings-page:not(.settings-page--first-run) .settings-pane-header--appearance { padding-bottom: 22px; }
  .settings-page:not(.settings-page--first-run) .settings-pane-header > div:first-child { display: flex; align-items: baseline; gap: 16px; min-width: 0; }
  .settings-page:not(.settings-page--first-run) .settings-pane-header .settings-pane-header__desc { margin: 0; color: var(--ep-ink-2); }
  .settings-page:not(.settings-page--first-run) .settings-pane-header__title {
    margin: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.022em;
    line-height: 30px;
  }
  .settings-page:not(.settings-page--first-run) .settings-pane-header__desc {
    max-width: 48rem;
    margin-top: var(--sp-1);
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 13px;
    font-weight: var(--weight-normal);
    line-height: 18px;
  }
  .settings-main-columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: var(--settings-preview-gap);
    flex: 1;
    min-width: 0;
    min-height: 0;
    padding: 0 clamp(28px, 3.4cqw, 56px) 36px;
  }
  .settings-page:not(.settings-page--first-run) select,
  .settings-page:not(.settings-page--first-run) .settings-select,
  .settings-page:not(.settings-page--first-run) .select-input,
  .settings-page:not(.settings-page--first-run) .select-btn {
    border: 0 !important;
    border-radius: var(--radius-none, 0) !important;
    background: transparent !important;
    box-shadow: none !important;
    color: var(--ep-ink-1) !important;
    font-weight: 500;
    min-width: 0 !important;
    width: auto !important;
    height: auto !important;
    padding: 2px 0 !important;
    gap: 6px;
  }
  .settings-page:not(.settings-page--first-run) .select-menu {
    border: 0 !important;
    border-radius: var(--ep-radius-layer) !important;
    background: var(--ep-win-hair), var(--ep-win-fill) !important;
    box-shadow: var(--ep-win-shadow) !important;
    padding: 6px !important;
  }
  .settings-page:not(.settings-page--first-run) input[type="text"],
  .settings-page:not(.settings-page--first-run) input[type="number"],
  .settings-page:not(.settings-page--first-run) input[type="url"],
  .settings-page:not(.settings-page--first-run) input[type="password"] {
    border: 0;
    border-bottom: 1px solid var(--ep-line);
    border-radius: var(--radius-none, 0);
    background: transparent;
    box-shadow: none;
  }
  .settings-page:not(.settings-page--first-run) input[type="text"]:focus,
  .settings-page:not(.settings-page--first-run) input[type="number"]:focus,
  .settings-page:not(.settings-page--first-run) input[type="url"]:focus,
  .settings-page:not(.settings-page--first-run) input[type="password"]:focus {
    border-bottom-color: var(--ep-accent);
  }
  .settings-main-columns--first-run { padding: 0; }
  .settings-page:not(.settings-page--first-run) .settings-pane-body.content-body { min-width: 0; min-height: 0; height: auto; padding: 0; overflow: visible; }
  /* Groups fill the width like the mockups' `.groups`: two columns on laptop screens, more on wide monitors. */
  .settings-page:not(.settings-page--first-run) .settings-grid {
    grid-template-columns: var(--settings-group-columns);
    gap: var(--sp-6) var(--settings-group-gap);
    align-items: start;
  }
  /* In the two-column layout, stack Notifications and Discord beside Startup.
     Keep the DOM order and let narrow panes return to the normal single column. */
  .settings-pane[data-settings-pane="general"] { container: general-pane / inline-size; }
  @container general-pane (min-width: 752px) and (max-width: 1099px) {
    .settings-grid > [data-preview-anchor="startup"] { grid-row: span 2; }
  }

  /* The old wide cards are ordinary groups in that grid; only the theme row and Storage's lists span it. */
  .settings-page:not(.settings-page--first-run) .settings-pane:not([data-settings-pane="appearance"]) .settings-grid:not(.settings-storage-grid) > .settings-card--wide { grid-column: auto; }
  .settings-page:not(.settings-page--first-run) .settings-subtabs {
    display: flex;
    align-items: center;
    gap: 22px;
    margin-bottom: 10px;
  }
  .settings-page:not(.settings-page--first-run) .settings-subtab {
    position: relative;
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-2);
    transition: color 150ms;
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  .settings-page:not(.settings-page--first-run) .settings-subtab:hover { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-subtab.is-active { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-subtab.is-active::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 1px;
    width: 16px;
    height: 2px;
    margin-left: -8px;
    border-radius: var(--radius-full);
    background: var(--ep-accent);
  }
  .settings-page:not(.settings-page--first-run) .settings-card__meta {
    margin-left: 8px;
    font-size: 12px;
    font-weight: 400;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }
  .settings-page:not(.settings-page--first-run) .settings-shortcut-text {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .settings-page:not(.settings-page--first-run) .settings-shortcut-plus { color: var(--ep-ink-3); font-weight: 400; }
  .settings-shortcut-button {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-width: 0;
    min-height: 0;
    height: 24px;
    padding: 0;
    border: 0;
    background: none;
    box-shadow: none;
    justify-content: flex-end;
    font: 500 13px/1 var(--ep-font-ui);
    color: var(--ep-ink-1);
    cursor: pointer;
  }
  .settings-shortcut-button.listening { color: var(--ep-accent); }
  .settings-shortcut-button.listening::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 1px;
    height: 1.5px;
    background: var(--ep-accent);
    animation: settings-key-blink 1s steps(1) infinite;
  }
  .settings-page:not(.settings-page--first-run) .settings-keybind-note.is-warn { color: var(--ep-warn); }
  :global(.settings-pane .is-finder-hit) { animation: settings-finder-hit 1.8s var(--ep-ease-out); }
  @keyframes -global-settings-finder-hit { 0%, 60% { color: var(--ep-accent); } }
  @keyframes settings-key-blink { 50% { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) {
    .settings-shortcut-button.listening::after { animation: none; }
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-headline {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-headline strong {
    font-size: 24px;
    line-height: 30px;
    font-weight: 600;
    color: var(--ep-ink-1);
    font-variant-numeric: tabular-nums;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-headline span {
    font-size: 13px;
    line-height: 18px;
    color: var(--ep-ink-3);
  }
  /* the usage bar: one segment per folder, the free space as the track (mock .bar) */
  .settings-page:not(.settings-page--first-run) .settings-storage-seg {
    display: flex;
    gap: 2px;
    height: 6px;
    margin-top: 12px;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-seg > i {
    border-radius: var(--radius-xs);
    transform-origin: left;
    animation: settings-storage-grow 240ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-seg .seg-dl { background: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-storage-seg .seg-books { background: var(--ep-ok); }
  .settings-page:not(.settings-page--first-run) .settings-storage-seg .seg-cache { background: var(--ep-warn); }
  .settings-page:not(.settings-page--first-run) .settings-storage-seg .seg-backups { background: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .settings-storage-seg .seg-free { background: var(--ep-track); }
  @keyframes settings-storage-grow { from { transform: scaleX(0); } }
  @media (prefers-reduced-motion: reduce) {
    .settings-page:not(.settings-page--first-run) .settings-storage-seg > i { animation: none; }
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 22px;
    margin-top: 12px;
    font-size: 12px;
    line-height: 18px;
    color: var(--ep-ink-2);
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend span {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend b {
    margin-left: 2px;
    color: var(--ep-ink-1);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend .dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    display: inline-block;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend .dot--dl { background: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend .dot--books { background: var(--ep-ok); }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend .dot--cache { background: var(--ep-warn); }
  .settings-page:not(.settings-page--first-run) .settings-storage-legend .dot--backups { background: var(--ep-ink-3); }
  /* Locations: the folder in mono under its name, an open-folder icon and Change (mock .set .path) */
  .settings-page:not(.settings-page--first-run) .settings-storage-path {
    font: 400 12px/16px var(--ep-font-mono);
    color: var(--ep-ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-location-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-folder {
    width: 26px;
    height: 26px;
    display: inline-grid;
    place-items: center;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--ep-ink-3);
    cursor: pointer;
    transition: color 150ms, background-color 150ms;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-folder:hover { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-storage-folder:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 1px; }
  .settings-page:not(.settings-page--first-run) .settings-storage-group-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }
  .settings-page:not(.settings-page--first-run) .settings-storage-path-status { margin-top: 8px; }
  .settings-page:not(.settings-page--first-run) .settings-link-accent { color: var(--ep-accent) !important; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__lead {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    min-width: 0;
  }
  /* A row with several tags wraps whole tags, never the words inside one. */
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__lead > span { white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__name { color: var(--ep-ink-1); font-size: 13px; font-weight: 500; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__count { color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__meta { color: var(--ep-ink-3); font-size: 12px; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__meta.is-accent { color: var(--ep-accent); }
  /* rows like the mockup's list: drag handle, no hairlines, Rename and ⋯ on hover */
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row.settings-cat-inline-row { display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 0; border: 0; box-shadow: none; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row.is-dragging { opacity: 0.45; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row.is-drop-before { box-shadow: inset 0 1.5px 0 var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row.is-drop-after { box-shadow: var(--ep-field-line-focus); }
  .settings-page:not(.settings-page--first-run) .settings-cat-handle { display: inline-grid; place-items: center; width: 15px; height: 24px; padding: 0; border: 0; background: none; color: var(--ep-ink-3); cursor: grab; flex: none; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row:hover .settings-cat-handle,
  .settings-page:not(.settings-page--first-run) .settings-cat-handle:focus-visible { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__acts { margin-left: auto; display: flex; align-items: center; gap: 6px; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row:not(:hover):not(:focus-within) .settings-cat-inline-row__acts .quiet-row-action.n-btn.n-btn--sm { visibility: hidden; }
  /* rename and new category type in the row itself, underlined in the accent while focused */
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__input { flex: 1 1 auto; min-width: 0; height: 26px; padding: 0; border: 0; outline: 0; background: none; color: var(--ep-ink-1); font: inherit; font-size: 13px; font-weight: 500; margin: 0; box-shadow: var(--ep-field-line-focus); }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__lead .settings-cat-inline-row__input { flex: 0 1 240px; width: 240px; margin: 0; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__input::placeholder { color: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row--add.settings-cat-inline-row { margin-top: 4px; box-shadow: var(--ep-field-line); cursor: text; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row--add.settings-cat-inline-row:focus-within { box-shadow: var(--ep-field-line-focus); }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row--add .settings-cat-handle { cursor: text; }
  .settings-page:not(.settings-page--first-run) .settings-cat-taken { margin: 6px 0 0 27px; color: var(--ep-danger); }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row--add .settings-cat-inline-row__input { height: 100%; box-shadow: none; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row__ask { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ep-ink-2); font-size: 12.5px; }
  .settings-page:not(.settings-page--first-run) .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  /* list rows like the mockup's: 40px, no hairlines, the action shows on hover */
  .settings-page:not(.settings-page--first-run) .settings-list-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    color: var(--ep-ink-1);
    font-size: 13px;
    line-height: 18px;
  }
  .settings-page:not(.settings-page--first-run) .settings-list-row :global(.ep-flag) { width: 14px; height: 14px; }
  .settings-page:not(.settings-page--first-run) .settings-list-row__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-list-row__meta { color: var(--ep-ink-3); font-size: 12px; white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-list-row__act {
    display: inline-flex;
    align-items: center;
    margin-left: auto;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ep-ink-2);
    font: 500 12px/18px var(--ep-font-ui);
    cursor: pointer;
    transition: color 150ms;
  }
  .settings-page:not(.settings-page--first-run) .settings-list-row:not(:hover):not(:focus-within) .settings-list-row__act:not(.settings-list-row__act--shown) { opacity: 0; }
  .settings-page:not(.settings-page--first-run) .settings-list-row__act:hover { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-list-note { margin: 0; padding: 8px 0; color: var(--ep-ink-3); font-size: 12px; line-height: 17px; }
  /* fields in the pane: only the line under the value */
  .settings-page:not(.settings-page--first-run) .settings-line-field {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
    width: 180px;
    height: 30px;
    box-shadow: var(--ep-field-line);
    color: var(--ep-ink-3);
    font-size: 12px;
  }
  .settings-page:not(.settings-page--first-run) .settings-line-field:focus-within { box-shadow: var(--ep-field-line-focus); }
  .settings-page:not(.settings-page--first-run) .settings-line-field.is-invalid { box-shadow: inset 0 -1px 0 var(--ep-danger); }
  .settings-page:not(.settings-page--first-run) .settings-line-field--wide { width: auto; margin-top: 8px; }
  .settings-page:not(.settings-page--first-run) .settings-line-field--pin { width: 90px; }
  .settings-page:not(.settings-page--first-run) .settings-line-field--short { width: 64px; }
  .settings-page:not(.settings-page--first-run) .settings-line-field > :global(svg) { flex: none; }
  .settings-page:not(.settings-page--first-run) .settings-line-field input.settings-line-field__input {
    flex: 1;
    min-width: 0;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    outline: 0;
    background: none;
    box-shadow: none;
    color: var(--ep-ink-1);
    font: 400 12px/18px var(--ep-font-ui);
  }
  .settings-page:not(.settings-page--first-run) .settings-line-field input[type="password"].settings-line-field__input:not(:placeholder-shown) { letter-spacing: 0.12em; }
  .settings-page:not(.settings-page--first-run) .settings-line-field input.settings-line-field__input::placeholder { color: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .settings-line-field__eye { display: grid; place-items: center; padding: 0; border: 0; background: none; color: var(--ep-ink-3); cursor: pointer; transition: color 150ms; }
  .settings-page:not(.settings-page--first-run) .settings-line-field__eye:hover { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-line-field:not(:hover):not(:focus-within) .settings-line-field__eye { opacity: 0; }
  .settings-page:not(.settings-page--first-run) .settings-card:not(:hover):not(:focus-within) .settings-quiet-head-action { opacity: 0; }
  .settings-page:not(.settings-page--first-run) .settings-mini-row__hint--bad { color: var(--ep-danger); }
  .settings-page:not(.settings-page--first-run) .settings-fold {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    gap: 6px;
    height: 32px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ep-ink-3);
    font: 500 12px/18px var(--ep-font-ui);
    cursor: pointer;
    transition: color 150ms;
  }
  .settings-page:not(.settings-page--first-run) .settings-fold:hover { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-fold > :global(svg) { transition: transform 200ms; }
  .settings-page:not(.settings-page--first-run) .settings-fold[aria-expanded="true"] > :global(svg) { transform: rotate(180deg); }
  .settings-page:not(.settings-page--first-run) .settings-subgroup__actions { display: flex; justify-content: flex-end; padding: 8px 0; }
  .settings-page:not(.settings-page--first-run) .settings-source-tabs { margin: 2px 0 4px; }
  .settings-page:not(.settings-page--first-run) .settings-source-tabs b { margin-left: 6px; color: var(--ep-ink-3); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
  .settings-page:not(.settings-page--first-run) .settings-card__meta--status { display: inline-flex; align-items: center; gap: 6px; margin-left: 6px; }
  .settings-page:not(.settings-page--first-run) .settings-card__meta--status .settings-sync-dot[data-tone="idle"] { background: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) [data-settings-pane="performance"] .perf-stat { color: var(--ep-ink-2); font: 500 13px/18px var(--ep-font-ui); font-variant-numeric: tabular-nums; }
  .settings-page:not(.settings-page--first-run) .settings-theme-name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .settings-page:not(.settings-page--first-run) .settings-subgroup {
    padding-left: 18px;
    border: 0;
    margin: 0;
  }
  .settings-page:not(.settings-page--first-run) .settings-subgroup::before { display: none; }
  /* sub rows read as children of the switch above: quieter label, same 44px row */
  .settings-page:not(.settings-page--first-run) .settings-subgroup .settings-mini-row { min-height: 44px; }
  .settings-page:not(.settings-page--first-run) .settings-subgroup .settings-mini-row__label { font-weight: 400; color: var(--ep-ink-2); }
  .settings-page:not(.settings-page--first-run) [data-settings-pane="security"] .settings-subgroup > .settings-row:first-child,
  .settings-page:not(.settings-page--first-run) [data-settings-pane="security"] .settings-subgroup + .settings-row { border-top: 1px solid var(--ep-line); }
  .settings-page:not(.settings-page--first-run) [data-settings-pane="security"] .settings-card__head .settings-inline-actions { gap: 14px; }
  .settings-page:not(.settings-page--first-run) .settings-card__intro--quiet { margin: 2px 0 4px; max-width: 60ch; color: var(--ep-ink-3); font-size: 12px; font-weight: 400; line-height: 16px; }
  /* The label keeps one line; the rail gives way first. */
  .settings-page:not(.settings-page--first-run) .settings-mini-row--density-inline .settings-mini-row__label { white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-density-slider--inline {
    width: 200px;
    flex: 0 1 200px;
    max-width: 100%;
    padding: 0;
    background: transparent;
    border: 0;
    box-shadow: none;
  }
  .settings-page:not(.settings-page--first-run) .settings-density-slider--inline .settings-density-slider__readout {
    flex: 0 0 auto;
    width: auto;
    min-width: 56px;
    white-space: nowrap;
    text-transform: none;
    letter-spacing: normal;
    padding: 0;
    background: transparent;
    border: 0;
    border-radius: var(--radius-none, 0);
    text-align: right;
    font-size: 12px;
    font-weight: 400;
    color: var(--ep-ink-2);
    font-variant-numeric: tabular-nums;
  }
  .settings-page:not(.settings-page--first-run) .settings-card__intro.settings-list-intro { margin: 0; font-size: 12px; font-weight: 400; line-height: 17px; }
  .settings-page:not(.settings-page--first-run) .settings-lang-row {
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    font-family: inherit;
    text-align: left;
    cursor: pointer;
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
  }
  .settings-page:not(.settings-page--first-run) .settings-lang-row__check { display: grid; place-items: center; color: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-lang-row__label { color: var(--ep-ink-3); font-size: 13px; }
  .settings-page:not(.settings-page--first-run) .settings-lang-row.is-on .settings-lang-row__label { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-lang-row__count { color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }
  .settings-page:not(.settings-page--first-run) .settings-about-ok { color: var(--ep-ok); }
  .settings-page:not(.settings-page--first-run) .settings-about-warn { color: var(--ep-warn); }
  .settings-page:not(.settings-page--first-run) .settings-about-bad { color: var(--ep-danger); }
  .settings-page:not(.settings-page--first-run) .settings-about-new { color: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-card--suwayomi {
    --component-updater-pill-border: transparent;
    --component-updater-pill-radius: var(--radius-none, 0);
    --component-updater-pill-bg: transparent;
    --component-updater-pill-fg: var(--ep-ok);
    --component-updater-pill-padding: 0;
    --component-updater-pill-danger-bg: transparent;
    --component-updater-pill-danger-border: transparent;
    --component-updater-pill-danger-fg: var(--ep-danger);
    --component-updater-pill-available-bg: transparent;
    --component-updater-pill-available-border: transparent;
  }
  .settings-page:not(.settings-page--first-run) .settings-card--suwayomi :global(.suwayomi-update-panel) {
    border: 0;
    background: transparent;
    padding: 0;
    box-shadow: none;
  }
  .settings-page:not(.settings-page--first-run) .settings-suwayomi-intro { margin: -2px 0 4px; max-width: 64ch; color: var(--ep-ink-3); font-size: 12px; line-height: 1.5; }
  .settings-page:not(.settings-page--first-run) .settings-card--suwayomi :global(.suwayomi-update-summary) { margin: 0; padding-inline: 0; }
  .settings-page:not(.settings-page--first-run) .settings-card--suwayomi :global(.suwayomi-update-pill:is([data-state="upToDate"], [data-state="updateAvailable"])) { display: none; }
  .settings-page:not(.settings-page--first-run) .settings-card--suwayomi :global(.suwayomi-update-pill) {
    align-self: center;
  }
  .settings-page:not(.settings-page--first-run) .settings-card--suwayomi :global(.suwayomi-update-pill[data-state="readyToInstall"]) {
    color: var(--ep-warn);
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-select .settings-theme-art--new {
    display: grid;
    place-items: center;
    background: var(--ep-hover);
    box-shadow: none;
    color: var(--ep-ink-2);
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-choice--new .settings-theme-select .settings-theme-art--new { opacity: 1; }
  .settings-page:not(.settings-page--first-run) .settings-accent-dots {
    display: inline-flex;
    align-items: center;
    gap: 12px;
  }
  .settings-page:not(.settings-page--first-run) .settings-accent-dot {
    width: 14px;
    height: 14px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
    background: var(--swatch, var(--ep-accent));
    cursor: pointer;
    transition: transform 160ms var(--ep-ease-out);
  }
  .settings-page:not(.settings-page--first-run) .settings-accent-dot.is-selected {
    transform: scale(1.2);
    box-shadow: 0 0 0 2px var(--ep-bg-canvas), 0 0 0 3.2px var(--swatch, var(--ep-accent));
  }
  .settings-page:not(.settings-page--first-run) .settings-scale-slider {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }
  .settings-page:not(.settings-page--first-run) .settings-scale-slider input {
    appearance: none;
    width: 140px;
    height: 18px;
    margin: 0;
    background: transparent;
    cursor: pointer;
  }
  .settings-page:not(.settings-page--first-run) .settings-scale-slider input::-webkit-slider-runnable-track {
    height: 2px;
    border-radius: var(--radius-full);
    /* the fill ends under the knob's middle at every step */
    background: linear-gradient(var(--ep-accent), var(--ep-accent)) 0 0 / calc(6px + (100% - 12px) * var(--fill)) 100% no-repeat var(--ep-track);
  }
  .settings-page:not(.settings-page--first-run) .settings-scale-slider input::-webkit-slider-thumb {
    appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -5px;
    border-radius: var(--radius-full);
    background: var(--ep-ink-1);
  }
  .settings-page:not(.settings-page--first-run) .settings-profile-actions,
  .settings-page:not(.settings-page--first-run) .settings-profile-form { display: flex; align-items: center; gap: 18px; flex: none; }
  .settings-page:not(.settings-page--first-run) .settings-profile-form { flex-wrap: wrap; row-gap: 10px; width: 100%; }
  .settings-page:not(.settings-page--first-run) .settings-profile-busy { color: var(--ep-ink-3); font-size: 12px; }
  .settings-page:not(.settings-page--first-run) .settings-scale-val {
    min-width: 34px;
    text-align: right;
    font-size: var(--text-xs);
    color: var(--ep-ink-2);
    font-variant-numeric: tabular-nums;
  }
  .settings-page:not(.settings-page--first-run) .settings-card,
  .settings-page:not(.settings-page--first-run) .settings-card__surface,
  .settings-page:not(.settings-page--first-run) .settings-meta-card {
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .settings-page:not(.settings-page--first-run) .settings-card { gap: var(--sp-3); }
  .settings-page:not(.settings-page--first-run) .settings-card__stack { gap: 0; }
  .settings-page:not(.settings-page--first-run) .settings-card__title {
    margin: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 14px;
    font-weight: 600;
    letter-spacing: var(--tracking-normal);
    text-transform: none;
  }
  .settings-page:not(.settings-page--first-run) .settings-about-when { white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-card__intro { color: var(--ep-ink-3); font-size: 12px; font-weight: 400; line-height: 16px; }
  .settings-page:not(.settings-page--first-run) .settings-row,
  .settings-page:not(.settings-page--first-run) .settings-mini-row {
    min-height: 50px;
    margin: 0;
    padding: 7px 0;
    border: 0;
    border-radius: var(--radius-none, 0);
    background: transparent;
    box-shadow: none;
  }
  .settings-page:not(.settings-page--first-run) .settings-row + .settings-row { border-top: 1px solid var(--ep-line); }
  .settings-page:not(.settings-page--first-run) [data-settings-pane="appearance"] .settings-row + .settings-row { border-top: 0; }
  .settings-page:not(.settings-page--first-run) .settings-cat-inline-row + .settings-cat-inline-row { border-top: 0; }
  .settings-page:not(.settings-page--first-run) .settings-mini-row__label { color: var(--ep-ink-1); font-size: 13px; font-weight: var(--weight-medium); letter-spacing: var(--tracking-normal); text-transform: none; }
  .settings-page:not(.settings-page--first-run) .settings-mini-row__hint { color: var(--ep-ink-3); font-size: 12px; line-height: 16px; }
  /* Category manager rows keep their summary on one line next to the actions; the full text is in the tooltip. */
  /* A link's content opens right under its row, indented, with no box: the mockups' Inspect pattern. */
  .settings-page:not(.settings-page--first-run) .settings-reveal { display: grid; justify-items: start; padding: 2px 0 14px 18px; }
  .settings-page:not(.settings-page--first-run) .settings-reveal--tracker { padding-left: 0; }
  .settings-page:not(.settings-page--first-run) .settings-reveal--tracker .settings-reveal__field { max-width: none; }
  /* Fields in a reveal are a line, not a box: the mockups' accent-underline input. */
  .settings-page:not(.settings-page--first-run) .settings-text-input { height: 34px; padding: 0; border: 0; border-bottom: 1px solid var(--ep-line); border-radius: var(--radius-none, 0); background: transparent; box-shadow: none; transition: border-color 140ms var(--ep-ease-out); }
  .settings-page:not(.settings-page--first-run) .settings-text-input:focus,
  .settings-page:not(.settings-page--first-run) .settings-text-input:focus-visible { border-bottom-color: var(--ep-accent); outline: none; box-shadow: none; }
  /* On a row the value ends on the content edge, like every other control. */
  .settings-page:not(.settings-page--first-run) .settings-mini-row > .settings-text-input { text-align: right; }
  .settings-page:not(.settings-page--first-run) .settings-text-input.path-input-error { border-bottom-color: var(--ep-danger); }
  .settings-page:not(.settings-page--first-run) .settings-reveal + .settings-row { border-top: 1px solid var(--ep-line); }
  .settings-page:not(.settings-page--first-run) .settings-reveal__label { margin: 12px 0 6px; color: var(--ep-ink-1); font-size: 13px; font-weight: var(--weight-medium); }
  .settings-page:not(.settings-page--first-run) .settings-reveal__label:first-child { margin-top: 6px; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__field,
  .settings-page:not(.settings-page--first-run) .settings-reveal__line { display: flex; align-items: center; gap: 14px; width: 100%; max-width: 560px; min-height: 34px; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__field + .settings-reveal__field { margin-top: 8px; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__grow { flex: 1 1 auto; width: auto; min-width: 0; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__path { flex: 1 1 auto; min-width: 0; overflow: hidden; color: var(--ep-ink-2); font: 12px/18px var(--font-mono); text-overflow: ellipsis; white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__path--block { flex: none; max-width: 560px; margin: 6px 0 4px; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__note { max-width: 60ch; margin: 6px 0 0; color: var(--ep-ink-3); font-size: 12px; line-height: 17px; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__note--lead { margin: 4px 0 10px; }
  .settings-page:not(.settings-page--first-run) .settings-reveal__note--error { color: var(--ep-danger); }
  .settings-page:not(.settings-page--first-run) .settings-reveal__bar { width: 100%; max-width: 560px; height: 3px; margin: 6px 0; overflow: hidden; border-radius: var(--radius-xs); background: var(--ep-line); }
  .settings-page:not(.settings-page--first-run) .settings-reveal__bar i { display: block; height: 100%; background: var(--ep-accent); transition: width 240ms var(--ep-ease-out); }
  @media (prefers-reduced-motion: no-preference) {
    .settings-page:not(.settings-page--first-run) .settings-reveal { animation: settings-reveal-in 240ms var(--ep-ease-out) both; }
  }
  @keyframes settings-reveal-in { from { opacity: 0; transform: translateY(-4px); } }
  .settings-page:not(.settings-page--first-run) .settings-card__footer { padding: var(--sp-3) 0 0; border-top: 1px solid var(--ep-line); }
  .settings-page:not(.settings-page--first-run) .settings-meta-card { display: grid; gap: var(--sp-1); }
  /* Sentence-case labels in the three inks, never a tracked eyebrow (DESIGN: Case). */
  .settings-page:not(.settings-page--first-run) .settings-meta-card__label { color: var(--ep-ink-3); font: 500 12px/16px var(--ep-font-ui); letter-spacing: normal; text-transform: none; }
  .settings-page:not(.settings-page--first-run) .settings-meta-card__value { color: var(--ep-ink-1); font: 500 13px/18px var(--ep-font-ui); }
  .settings-page:not(.settings-page--first-run) .settings-meta-card__hint { color: var(--ep-ink-3); font: 12px/16px var(--font-mono); }
  .settings-page:not(.settings-page--first-run) .tracker-status-pill,
  .settings-page:not(.settings-page--first-run) .sec-status-pill { padding: 0; border: 0; background: transparent; color: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .tracker-status-pill.pill-on,
  .settings-page:not(.settings-page--first-run) .sec-pill-on { color: var(--ep-ok); }
  .settings-page:not(.settings-page--first-run) .settings-appearance-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-3); }
  .settings-page:not(.settings-page--first-run) .settings-appearance-action {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    padding: var(--sp-1) 0;
    color: var(--ep-accent);
    background: transparent;
    border: 0;
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
  }
  .settings-page:not(.settings-page--first-run) .settings-appearance-action--quiet { color: var(--ep-ink-2); }
  .settings-page:not(.settings-page--first-run) .settings-appearance-action:hover { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-theme-gallery-controls { display: flex; gap: 4px; align-self: center; }
  .settings-page:not(.settings-page--first-run) .settings-theme-gallery-arrow {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: none;
    color: var(--ep-ink-2);
    cursor: pointer;
    transition: background-color 120ms var(--ep-ease-out), color 120ms var(--ep-ease-out);
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-gallery-arrow:hover:not(.is-end) { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-theme-gallery-arrow.is-end { background: none; color: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .settings-appearance-action--import { margin: 0 18px 0 27px; }
  .settings-page:not(.settings-page--first-run) .settings-appearance-action--import > :global(svg) { color: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .settings-theme-gallery {
    --per: 6;
    display: flex;
    gap: 16px;
    overflow-x: auto;
    padding: 0 0 6px;
    scrollbar-width: none;
    scroll-snap-type: x mandatory;
    scroll-behavior: smooth;
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-gallery::-webkit-scrollbar { display: none; }
  .settings-page:not(.settings-page--first-run) .settings-theme-choice { position: relative; display: grid; flex: 0 0 calc((100% - (var(--per) - 1) * 16px) / var(--per)); align-content: start; gap: var(--sp-1); min-width: 0; scroll-snap-align: start; }
  .settings-page:not(.settings-page--first-run) .settings-theme-preview-action {
    position: absolute;
    --settings-theme-preview-blur: blur(8px);
    top: 0;
    left: 50%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    margin-top: 28.125%; /* the middle of the 16:9 thumbnail */
    translate: -50% -50%;
    padding: 0 10px 0 8px;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: var(--ep-win-frost);
    color: var(--ep-ink-1);
    backdrop-filter: var(--settings-theme-preview-blur);
    font: 500 12px/18px var(--ep-font-ui);
    opacity: 0;
    pointer-events: none;
    cursor: pointer;
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-choice:hover .settings-theme-preview-action,
  .settings-page:not(.settings-page--first-run) .settings-theme-choice:focus-within .settings-theme-preview-action { opacity: 1; pointer-events: auto; }
  .settings-page:not(.settings-page--first-run) .settings-theme-preview-action:hover { color: var(--ep-accent); }
  .settings-theme-menu-action {
    position: absolute;
    top: 6px;
    right: 6px;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: var(--ep-win-frost);
    color: var(--ep-ink-1);
    opacity: 0;
    cursor: pointer;
    transition: opacity var(--t-fast);
  }
  .settings-theme-choice:hover .settings-theme-menu-action,
  .settings-theme-menu-action:focus-visible,
  .settings-theme-menu-action[aria-expanded="true"] { opacity: 1; }
  .settings-page:not(.settings-page--first-run) .settings-theme-select { display: grid; width: 100%; gap: var(--sp-1); min-width: 0; padding: 0; color: var(--ep-ink-2); text-align: left; background: transparent; border: 0; font: inherit; cursor: pointer; }
  .settings-page:not(.settings-page--first-run) .settings-theme-art {
    position: relative;
    display: block;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-radius: var(--ep-radius-md);
    background: var(--ep-bg-canvas);
    box-shadow: inset 0 0 0 1px var(--ep-line);
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-select:not(.is-selected) .settings-theme-art { opacity: 0.82; transition: opacity 200ms; }
  .settings-page:not(.settings-page--first-run) .settings-theme-choice:hover .settings-theme-art,
  .settings-page:not(.settings-page--first-run) .settings-theme-choice:focus-within .settings-theme-art { opacity: 1; }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-sb {
    position: absolute;
    inset: 0 auto 0 0;
    width: 28%;
    background: var(--ep-bg-base);
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-dt {
    position: absolute;
    left: 7%;
    width: 14%;
    height: 4px;
    border-radius: var(--radius-full);
    background: var(--ep-ink-1);
    opacity: 0.35;
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-dt--1 { top: 16%; }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-dt--2 { top: 30%; }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-dt--3 { top: 44%; }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-ln {
    position: absolute;
    left: 36%;
    height: 5px;
    border-radius: var(--radius-full);
    background: var(--ep-ink-1);
    opacity: 0.5;
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-ln--1 { top: 16%; width: 44%; }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-ln--2 { top: 32%; width: 30%; }
  .settings-page:not(.settings-page--first-run) .settings-theme-art .pv-ac {
    position: absolute;
    left: 36%;
    bottom: 18%;
    width: 24%;
    height: 2px;
    background: var(--ep-accent);
  }
  .settings-page:not(.settings-page--first-run) .settings-theme-art--system .pv-sb { background: var(--ep-bg-lift); }
  .settings-page:not(.settings-page--first-run) .settings-theme-name { margin-top: 4px; line-height: 18px; overflow: hidden; color: var(--ep-ink-1); font-size: 13px; font-weight: var(--weight-medium); text-overflow: ellipsis; white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-theme-description { margin-top: -4px; overflow: hidden; color: var(--ep-ink-3); font-size: 12px; line-height: 17px; text-overflow: ellipsis; white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-theme-select.is-selected .settings-theme-name { color: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-theme-select:focus-visible .settings-theme-art { outline: 1px solid var(--ep-accent); outline-offset: 2px; }
  .settings-page:not(.settings-page--first-run) .settings-sync-page > .settings-card { gap: var(--sp-1); }
  .settings-page:not(.settings-page--first-run) .settings-sync-devices { gap: 0; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; column-gap: 14px; align-items: center; min-height: 58px; padding: 0 8px; margin: 0 -8px; border: 0; border-radius: var(--radius-control); background: transparent; color: var(--ep-ink-2); font: inherit; text-align: left; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev:hover > :global(svg) { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev > :global(svg) { color: var(--ep-ink-2); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__body { min-width: 0; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__name { margin: 0; color: var(--ep-ink-1); font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__meta { margin: 2px 0 0; overflow: hidden; color: var(--ep-ink-3); font-size: 12px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }
  /* What went wrong takes its own line, and the name keeps its room: when they do not fit, the actions wrap. */
  .settings-page:not(.settings-page--first-run) .settings-sync-dev.is-noted { grid-template-columns: 22px minmax(min-content, 1fr) minmax(0, auto); align-content: center; padding-block: 8px; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev.is-noted .settings-sync-dev__body { display: contents; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev.is-noted .settings-sync-dev__name { max-width: 24ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev.is-noted .settings-sync-dev__meta { grid-column: 2 / -1; grid-row: 2; white-space: normal; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev.is-noted .settings-sync-dev__acts { flex-wrap: wrap; justify-content: flex-end; row-gap: 2px; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__acts { display: flex; align-items: center; gap: 8px; font-size: 12px; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__st { display: inline-flex; align-items: center; gap: 6px; color: var(--ep-ink-2); white-space: nowrap; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dot { width: 6px; height: 6px; border-radius: var(--radius-full); background: var(--ep-ok); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dot[data-tone="warn"] { background: var(--ep-warn); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__link { margin-left: 8px; padding: 0; border: 0; background: transparent; color: var(--ep-ink-2); font: 500 12px/18px var(--ep-font-ui); white-space: nowrap; cursor: pointer; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__link--again { color: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__link--danger { color: var(--ep-danger); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__link:not(.settings-sync-dev__link--danger):hover { color: var(--ep-ink-1); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev__more { margin-right: -8px; color: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev:is(.is-inactive, .is-paused) .settings-sync-dev__name { color: var(--ep-ink-2); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev.is-inactive > :global(svg) { color: var(--ep-ink-3); }
  .settings-page:not(.settings-page--first-run) .settings-sync-open { padding: 0; border: 0; background: transparent; color: var(--ep-ink-1); font: 500 13px/18px var(--ep-font-ui); cursor: pointer; }
  .settings-page:not(.settings-page--first-run) .settings-sync-open:hover { color: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add { min-height: 48px; cursor: pointer; color: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add > :global(svg) { justify-self: center; color: var(--ep-accent); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add > span { grid-column: 2 / -1; font-size: 13px; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add:hover { color: color-mix(in oklch, var(--ep-accent) 65%, var(--ep-ink-1)); }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add:hover > :global(svg) { color: inherit; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add:focus-visible { outline: none; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add:focus-visible > span { text-decoration: underline; text-underline-offset: 3px; }
  .settings-page:not(.settings-page--first-run) .settings-sync-dev--add:global([data-quiet-focus]) > span { text-decoration: none; }
  .settings-page :global([data-quiet-focus]:focus-visible) { outline: none; }

  @container settings-appearance (width < 1100px) {
    .settings-page:not(.settings-page--first-run) .settings-theme-gallery { --per: 4; }
  }
  @container settings-appearance (width < 900px) {
    .settings-page:not(.settings-page--first-run) .settings-theme-gallery { --per: 3; }
    .settings-page:not(.settings-page--first-run) .settings-pane-header--appearance { align-items: flex-start; flex-direction: column; gap: var(--sp-2); }
    .settings-page:not(.settings-page--first-run) .settings-pane-header--appearance > div:first-child { flex-wrap: wrap; }
    .settings-page:not(.settings-page--first-run) .settings-appearance-actions { justify-content: flex-start; }
  }

  /* Mockup control parity (2026-12-08): actions and choices read as words, not chips. */
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-mini-row__hint) { font-weight: 400; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .select-btn) {
    min-width: 0; min-height: 0; padding: 0 !important; gap: 6px;
    font: 500 13px/18px var(--ep-font-ui); color: var(--ep-ink-1);
  }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .select-caret) { color: var(--ep-ink-3); margin-left: 0; transition: transform 200ms, color 150ms; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .select-btn:hover .select-caret) { color: var(--ep-ink-1); }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .select-caret.open) { color: var(--ep-accent); transform: rotate(180deg); }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action)),
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-appearance-action) {
    height: auto; min-height: 0; padding: 0; gap: 6px;
    border: 0; border-radius: unset; background: none; box-shadow: none;
    font: 500 13px/20px var(--ep-font-ui); letter-spacing: normal; text-transform: none;
    color: var(--ep-ink-1); transition: color 150ms;
  }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action)::before),
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action)::after) { display: none; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action):hover:not(:disabled)),
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-appearance-action:hover) { color: var(--ep-accent); background: none; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action):disabled) { opacity: 0.45; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-appearance-action--quiet) { color: var(--ep-ink-2); }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-appearance-action--accent) { color: var(--ep-accent); }
  /* the words share the title's baseline; the icon only sits beside them */
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-appearance-action) { align-items: baseline; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-appearance-action > svg) { align-self: center; }
  /* groups sit where the mock puts them: 32px under the title, 30px between groups, rows 2px under a group title */
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-grid) { row-gap: 30px; padding-top: 14px; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) [data-settings-pane="appearance"] .settings-grid) { padding-top: 0; }
  /* checklist groups stack 40px rows with no gap, like the mock list */
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-grid > section.settings-card:has(> .settings-update-category)) { gap: 0; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-grid > section.settings-card:has(> .settings-update-category) > .settings-card__title) { margin-bottom: 4px; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) [data-settings-pane="tracking"] .settings-mini-row--tracker) { min-height: 48px; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-grid > .settings-card) { gap: 4px; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-storage-grid) { padding-top: 4px; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .settings-storage-grid > .settings-card--wide) { gap: 0; margin-bottom: 2px; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm.settings-storage-quiet-link:not(.settings-rail-action)) { flex: none; color: var(--ep-ink-2); font-size: 12px; line-height: 16px; }  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm.settings-storage-quiet-link:not(.settings-rail-action):hover) { color: var(--ep-accent); }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action).n-btn-primary),
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action).settings-link-accent) { color: var(--ep-accent); font-weight: 600; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action).n-btn-danger) { color: var(--ep-danger); }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-btn.n-btn--sm:not(.settings-rail-action).n-btn-danger:hover:not(:disabled)) { color: var(--ep-danger); opacity: 0.8; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-inline-segmented:not(:has(> .n-segmented__thumb))) { gap: 18px; }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-inline-segmented:not(:has(> .n-segmented__thumb)) > .n-inline-segment) {
    height: 28px; min-height: 28px; padding: 0; border-radius: unset;
    font: 500 12px/18px var(--ep-font-ui); color: var(--ep-ink-2); transition: color 150ms;
  }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-inline-segmented:not(:has(> .n-segmented__thumb)) > .n-inline-segment:hover),
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-inline-segmented:not(:has(> .n-segmented__thumb)) > .n-inline-segment.is-selected) { color: var(--ep-ink-1); }
  :global(.settings-page.epigraph-port--settings.n-shell:not(.settings-page--first-run) .n-inline-segmented:not(:has(> .n-segmented__thumb)) > .n-inline-segment::after) {
    left: 50%; right: auto; width: 16px; margin-left: -8px; bottom: 1px; height: 2px;
    background: var(--ep-accent); transition: transform 240ms cubic-bezier(.2,.8,.2,1);
  }

  @media (width > 960px) {
    .settings-main-columns:has(> :global(.ep-spv)) {
      grid-template-columns: minmax(0, 1fr) var(--settings-preview-width);
    }
  }
  @media (width <= 960px) {
    :global(.settings-page:not(.settings-page--first-run) .ep-spv) { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    .settings-page:not(.settings-page--first-run) .settings-theme-gallery { scroll-behavior: auto; }
  }
  @media (max-width: 720px) {
    .settings-page:not(.settings-page--first-run) { grid-template-columns: minmax(0, 1fr); }
    :global(.settings-page:not(.settings-page--first-run) > .settings-navigator) { display: none; }
    .settings-page:not(.settings-page--first-run) > .settings-workbench { grid-column: 1; }
    .settings-main-columns { padding-inline: var(--sp-3); }
    .settings-page:not(.settings-page--first-run) .settings-pane-header { padding: var(--sp-3) var(--sp-3); }
    .settings-page:not(.settings-page--first-run) .settings-pane-header__title { font-size: var(--text-xl); }
  }
</style>




