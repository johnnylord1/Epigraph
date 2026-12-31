<script lang="ts">
  import { notifyInBackground } from "../../lib/backgroundNotifications";
  import { translate } from "../../lib/i18n/runtime";
  import { onDestroy, onMount, untrack } from "svelte";
  import { gql, LIBRARY_GQL_TIMEOUT_MS } from "../../lib/client";
  import { readLibraryWorks } from "../../lib/library/readLibrary";
  import { cache, CACHE_GROUPS, CACHE_KEYS, DEFAULT_TTL_MS } from "../../lib/cache";
  import {
    buildBooksSectionState,
    createBooksLibraryActions,
    isBooksStandardCollectionActive,
    selectBooksCategoryCollection,
    selectBooksStandardCollection,
    type BooksLibrarySortMode,
    normalizeBooksCategorySelection,
  } from "../../lib/library/booksSection";
  import { orderBooksWall } from "../../lib/library/booksWallOrder";
  import { buildNovelShelf } from "../../lib/novels/libraryShelf";
  import { getHardcoverUserBooks, loadHardcoverState, type HardcoverNovelTrackRecord } from "../../lib/novels/hardcover";
  import type { BookEntry } from "../../lib/books/types";
  import type { PersistedNovelLibraryEntry } from "../../lib/novels/domain";
  import { hasBookLocalAsset } from "../../lib/books/availability";
  import {
    buildNovelDetailRecordFromLibrary,
    getNovelLibraryChapters,
    getNovelLibraryEntry,
    getNovelReaderTarget,
    getNovelResumeChapter,
    loadNovelLibraryState,
    peekNovelLibraryState,
    removeNovelFromLibraryState,
    saveNovelLibraryState,
  } from "../../lib/novels/libraryState";
  import {
    groupRefreshedNovelChaptersForNotifications,
    refreshNovelLibraryFromSources,
  } from "../../lib/novels/libraryRefresh";
  import { collectTrackedChapterTotalsByMangaId, collectTrackedCompletedMangaIds } from "../../lib/library/completion";
  import {
    completedCategoryCleanupPlan,
    getCategoryDisplayName,
    isCompletedCategory,
    keepKnownCategoryMembers,
    loadCategoriesWithMembers,
    normalizeCategories,
  } from "../../lib/library/categories";
  import { getBooksUpdateExcludedBookIds, sortBooksCategories } from "../../lib/library/domainCategories";
  import { reconcileMangaCountsFromChapters } from "../../lib/library/chapterCounts";
  import { reconcileComicsChapterSnapshot } from "../../lib/library/comicsChapterSnapshot";
  import { setAskBeforeLibraryRefresh, shouldAskBeforeLibraryRefresh } from "../../lib/library/refreshPrompt";
  import {
    beginLibraryUpdateSession,
    clearStaleLibraryUpdateInFlight,
    endLibraryUpdateSession,
    finishLibraryUpdateToast,
    finishLibraryUpdateWithIssues,
    libraryUpdateProgressNumbers,
    runSharedLibraryUpdate,
    showLibraryUpdateProgress as showSharedLibraryUpdateProgress,
    showNovelLibraryRefreshProgress,
    stopSharedLibraryUpdate,
  } from "../../lib/library/updateRuntime";
  import {
    buildComicsSectionState,
    buildComicsShelves,
    createComicsLibraryActions,
    isComicsBaseLibraryFilter,
  } from "../../lib/library/comicsSection";
  import type {
    BooksTypeFilterId,
    BooksTypeOptionVM,
    LibraryCollectionVM,
    LibraryCollectionsReorderApi,
    LibrarySectionKind,
    LibrarySectionTabVM,
    LibrarySectionVM,
    LibraryToolbarVM,
  } from "../../lib/library/contracts";
  import type { LibraryPreferredGridColumns, LibraryViewMode } from "../../lib/libraryDisplay";
  import { _ } from "../../lib/i18n/runtime";
  import { currentAppLocale } from "../../lib/i18n/format";
  import { genreDisplayLabel } from "../../lib/recommendations/genreLabels";
  import { dedupeMangaById, shouldHideSource } from "../../lib/util";
  import { createBookLibraryCardId, createComicLibraryCardId } from "../../lib/library/cardIdentity";
  import {
    GET_CATEGORIES_SUMMARY,
    GET_CATEGORIES_WITH_MANGA_IDS,
    GET_CHAPTERS,
    GET_LIBRARY_CHAPTER_COUNTS,
    GET_LIBRARY_TRACKING_SUMMARY,
    GET_SOURCES,
    UPDATE_MANGA,
    DELETE_DOWNLOADED_CHAPTERS,
    ENQUEUE_CHAPTERS_DOWNLOAD,
    START_DOWNLOADER,
    CREATE_CATEGORY,
    DELETE_CATEGORY,
    UPDATE_MANGA_CATEGORIES,
    UPDATE_CATEGORY_ORDER,
  } from "../../lib/queries";
  import type { Category, Chapter, DownloadStatus, Manga, Source } from "../../lib/types";
  import {
    addToast,
    checkAndMarkCompleted as storeCheckAndMarkCompleted,
    setActiveNovelDetail,
    setActiveNovelReader,
    setActiveBookId,
    setCategories,
    setLibraryFilter,
    setLibrarySection,
    setLibraryMangaSnapshot,
    setSearchNovelLibrarySnapshot,
    setSearchQuery,
    setLibraryUpdateInFlight,
    requestLibraryCoverRetry,
    recordComicsUpdateNotifications,
    recordNovelUpdateNotifications,
    recordLibraryUpdateIssues,
    recordLibraryRunResult,
    addSystemNotification,
    openMangaDetail,
    openReader,
    openSearchSources,
    setNavPage,
    setRuntimeSettingsTab,
    setSettingsOpen,
    bumpContentSetupVersion,
    LIBRARY_UPDATE_TOAST_ID,
    store,
    updateSettings,
    type BooksLibraryStatusFilter,
    type BooksLibraryTypeFilter,
    type BooksLibraryUiState,
    type LibrarySortDir,
    type LibrarySortMode,
    type LibraryStatusFilter,
    type HistoryEntry,
    mergeSyncedHistory,
  } from "../../store/state.svelte";
  import {
    buildCategoryMembers,
    loadLibrarySnapshot,
    resolveLibrarySnapshotCategoryState,
    saveLibrarySnapshot,
    type PersistedLibrarySnapshot,
  } from "../../lib/library/snapshot";
  import { ensureServerAwakeFor, probeServerHealth, SERVER_READY_EVENT } from "../../lib/serverLifecycle";
  import { BookAssetResolver } from "../../lib/books/assets";
  import { normalizeLocalProfileId } from "../../lib/localProfiles";
  import { listenSyncdComicLibraryChanged } from "../../lib/syncdDesktop";
  import { fetchSourceMangaDetails } from "../../lib/manga/runtime/sourceOperations";
  import BooksLibraryBody from "../library/BooksLibraryBody.svelte";
  import ComicsLibraryBody from "../library/ComicsLibraryBody.svelte";
  import LibraryToolbar from "../library/LibraryToolbar.svelte";
  import { comicHasNewChapters, comicSourceId, comicSourceLabel, comicSourceOptions, lastReadByManga } from "../../lib/library/comicFilters";
  import LibraryShell from "../library/LibraryShell.svelte";
  import { fadeOutView } from "../../lib/motion/motion";
  import LibraryRefreshModal from "../library/LibraryRefreshModal.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import { forgetLibraryCoverProblems, getLibraryCoverProblem } from "../../lib/library/coverCache";
  import { warmAllLibraryCovers, warmLibraryCovers } from "../../lib/library/backgroundCoverWarm";
  import LibraryKindSwitch from "../library/LibraryKindSwitch.svelte";
  import LibraryFeaturedHero from "../library/LibraryFeaturedHero.svelte";
  import { ArrowSquareOut, ArrowsLeftRight, BookOpenText, DownloadSimple, FolderOpen, ShareNetwork, Trash, X } from "phosphor-svelte";
  import type { MenuEntry } from "../shared/ContextMenu.svelte";
  import { openMigrationDialog } from "./migrationLayer.svelte";
  import { openExternal } from "../../lib/bridge/shell";
  import { revealBookFile } from "../../lib/books/storage";
  import { getNovelMigrationBlockerKind } from "../../lib/novels/migrationSafe";
  import { loadNovelSourceClassificationState, peekNovelSourceClassificationState } from "../../lib/novels/sourceClassificationState";
  import { nextChaptersInReadingOrder } from "../../lib/library/nextChapters";
  import { closeLibraryRecent, libraryRecent } from "../../lib/library/openRecent.svelte";
  import {
    buildLibraryTimeline,
    groupRecentUpdates,
    libraryRecentOrderLabel,
    libraryRecentPlace,
    type LibraryRecentCandidate,
    type LibraryTimeline,
  } from "../../lib/library/recents";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { reportDownloadQueue } from "../../lib/downloads/queueReports";
  import { lastReadManga, mangaLibraryTimes } from "../../lib/library/sortTimes";
  import { affectedWorkCount, libraryUpdateFailureText } from "../../lib/library/updateIssuePresentation";
  import { fetchSyncedComicHistory } from "../../lib/history/syncedComicHistory";
  import { chapterLabel } from "../../lib/library/chapterLabel";
  import { continueName, keepContinueNames } from "../../lib/library/continueNames.svelte";
  import { loadSynopsis, plainSynopsis, synopsisOf } from "../../lib/library/synopses.svelte";
  import { latestHistoryEntry, resumeChapterInReadingOrder } from "../../lib/library/resumeChapter";
  import { prepareResumeSoon } from "../../lib/reader/chapterReadahead";
  import { naturalSortDir } from "../../lib/library/sortOrder";
  import LibraryEmptyState from "../library/LibraryEmptyState.svelte";
  import LibraryConfirmRemovalModal from "../library/LibraryConfirmRemovalModal.svelte";

  const DT_TAB = "application/x-epigraph-tab";
  const CATEGORY_MEMBERS_CACHE_KEY = `${CACHE_KEYS.CATEGORIES}:members`;
  const LEGACY_CATEGORIES_WITH_MANGA_CACHE_KEY = `${CACHE_KEYS.CATEGORIES}:with-manga`;
  const LIBRARY_CHAPTER_COUNTS_CACHE_KEY = `${CACHE_KEYS.LIBRARY}:chapter-counts`;

  function isAbortError(error: unknown): boolean {
    return (
      (error instanceof DOMException && error.name === "AbortError") ||
      (typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError")
    );
  }

  let hydrateCategoriesInFlight: Promise<Category[]> | null = null;
  let libraryChapterCountsInFlight: Promise<void> | null = null;
  let liveLibrarySnapshotRefreshInFlight: Promise<Manga[]> | null = null;
  let lastLiveLibrarySnapshotRefreshAt = 0;
  let trackedCompletedIds: Set<number> = $state(new Set());
  let trackedChapterTotalsByMangaId: Map<number, number> = $state(new Map());
  let allSources: Source[] = $state([]);
  function hasWarmLibrarySnapshot() {
    return store.libraryMangaSnapshot.length > 0 || store.categories.length > 0;
  }

  let loading = $state(!hasWarmLibrarySnapshot());
  let error: string | null = $state(null);
  let retryCount = $state(0);
  let comicsSearch = $state("");
  let activeLibraryGenre: string | null = $state(null);
  let activeBooksStandardFilter: "saved" | "downloaded" | "finished" = $state("saved");
  let downloadedOnly = $state(false);
  let comicSourceFilter = $state<string | null>(null);
  let newChaptersOnly = $state(false);
  let settledLibrarySection: LibrarySectionKind = $state(store.librarySection);
  let genreScrollEl: HTMLDivElement | null = $state(null);
  let booksLibraryBody: ReturnType<typeof BooksLibraryBody> | undefined = $state();
  let comicsLibraryBody: ReturnType<typeof ComicsLibraryBody> | undefined = $state();
  let genreDragStartX = 0;
  let genreDragStartScrollLeft = 0;
  let genreDragActive = $state(false);
  let suppressNextGenreClick = false;
  let pendingGenreClickLabel: string | null = null;
  let activeDragKind: "tab" | null = $state(null);
  let dragInsertIdx = $state<number | null>(null);
  let dragTabId = $state<string | null>(null);
  let dropTargetTabId = $state<string | null>(null);
  let loadDataInFlight = false;
  let manualRefreshInFlight = $state(false);
  let refreshDialogOpen = $state(false);
  let refreshDialogBusy = $state<{ comics: boolean; books: boolean } | null>(null);
  let refreshResultLabel = $state("");
  let refreshResultTimer: ReturnType<typeof setTimeout> | null = null;
  let featuredRemovalManga = $state<Manga | null>(null);
  onDestroy(() => {
    if (refreshResultTimer) clearTimeout(refreshResultTimer);
  });
  let coverWakeInFlight: Promise<void> | null = null;
  let coverRecoveryVersions = $state(new Map<number, number>());
  const pendingCoverRecoveryIds = new Set<number>();
  const coversAwaitingServer = new Set<number>();
  const coverMetadataRefreshedIds = new Set<number>();
  let libraryLoadRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let libraryLoadRetryCount = 0;
  let categoryLoadRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let categoryLoadRetryCount = 0;
  let recoveredEmptyStartupCategory = false;
  let categoryMembersHydrating = $state(false);
  const categoryMemberRefreshAttempts = new Set<number>();
  let lastLoadedScopeKey: string | null = null;
  const libraryLoadRetryLimit = 8;
  const categoryLoadRetryLimit = 5;

  function isLibraryBackgroundBlocked(): boolean {
    if (typeof document !== "undefined" && document.hidden) return true;
    if (store.openDetachedReaderCount > 0 && typeof document !== "undefined" && !document.hasFocus()) return true;
    return false;
  }
  // Replaced as a whole, never mutated: a deep proxy made every read of the chapter list slow.
  let novelsLibraryState = $state.raw(peekNovelLibraryState({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  }));
  let novelSourceClassification = $state.raw(peekNovelSourceClassificationState({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  }));
  let hardcoverTrackingRecords: HardcoverNovelTrackRecord[] = $state(
    loadHardcoverState({
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    }).records,
  );
  let hardcoverRecordsRefreshInFlight = false;
  const libraryRuntimeReady = $derived(
    !!store.runtimeResolvedLocalProfileId && !!store.runtimeServerUrl,
  );
  const libraryBootstrapScopeKey = $derived(
    `${store.runtimeResolvedLocalProfileId ?? ""}::${store.runtimeServerUrl ?? ""}`,
  );
  const activeLibraryBootstrapStatus = $derived(
    store.libraryBootstrapScopeKey === libraryBootstrapScopeKey
      ? store.libraryBootstrapStatus
      : "idle",
  );

  $effect(() => {
    libraryBootstrapScopeKey;
    categoryMemberRefreshAttempts.clear();
  });

  $effect(() => {
    settledLibrarySection = store.librarySection;
  });

  const allManga = $derived(store.libraryMangaSnapshot);
  // Layout keeps Library mounted behind Home. Defer filtering and rebuilding the
  // hidden grid until we return, but keep mutations and background jobs on live data.
  const gridManga = $derived.by(() => {
    void libraryBootstrapScopeKey;
    return store.frontPage === "library" ? allManga : untrack(() => allManga);
  });
  const gridCategories = $derived.by(() => {
    void libraryBootstrapScopeKey;
    return store.frontPage === "library" ? store.categories : untrack(() => store.categories);
  });
  // Once per session, after startup settles (and the built-in Cloudflare solver is enabled),
  // every library cover is cached so paired phones get covers for titles never shown here.
  let coverWarmTimer: ReturnType<typeof setTimeout> | null = null;
  $effect(() => {
    if (coverWarmTimer || allManga.length === 0) return;
    if (store.activeChapter || store.openDetachedReaderCount > 0) return;
    const scope = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
      coverCacheGeneration: store.libraryCoverCacheGeneration,
    };
    const mangas = [...allManga];
    coverWarmTimer = setTimeout(() => {
      if (store.activeChapter || store.openDetachedReaderCount > 0) {
        coverWarmTimer = null;
        return;
      }
      void warmAllLibraryCovers(scope, mangas).catch((warmError) => {
        console.warn("Could not warm library covers:", warmError);
      });
    }, 30_000);
  });
  // The covers the Library opens with are fetched while the reader is still on Home, once per session.
  const FIRST_COVERS = 48;
  let firstCoversWarmed = false;
  $effect(() => {
    if (firstCoversWarmed || wallComicsManga.length === 0) return;
    const serverUrl = store.runtimeServerUrl;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const warmSoon = () => {
      if (stopped || timer !== null) return;
      // Home's own covers go first.
      timer = setTimeout(() => {
        firstCoversWarmed = true;
        if (store.activeChapter || store.openDetachedReaderCount > 0) return;
        void warmLibraryCovers({
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl,
          coverCacheGeneration: store.libraryCoverCacheGeneration,
        }, wallComicsManga.slice(0, FIRST_COVERS)).catch((warmError) => {
          console.warn("Could not warm the first library covers:", warmError);
        });
      }, 1000);
    };
    window.addEventListener(SERVER_READY_EVENT, warmSoon);
    void probeServerHealth(serverUrl).then((ready) => { if (ready) warmSoon(); });
    return () => {
      stopped = true;
      window.removeEventListener(SERVER_READY_EVENT, warmSoon);
      if (timer !== null) clearTimeout(timer);
    };
  });
  const visualLibrarySection = $derived(settledLibrarySection);
  // The section being left fades out over the next one, which is already in place underneath.
  const sectionPanels: Partial<Record<LibrarySectionKind, HTMLElement>> = $state({});
  let shownPanelSection = untrack(() => visualLibrarySection);
  $effect.pre(() => {
    const section = visualLibrarySection;
    if (section === shownPanelSection) return;
    const from = shownPanelSection;
    untrack(() => fadeOutView(sectionPanels[from], sectionPanels[section]));
    shownPanelSection = section;
  });
  const booksUi = $derived(store.settings.booksLibraryUi);
  const bookActiveCategoryId = $derived(booksUi.activeCategoryId);
  const bookTypeFilter = $derived(booksUi.typeFilter);
  const booksSearch = $derived(booksUi.search);
  const bookSortMode = $derived(booksUi.sortMode);
  const bookSortDir = $derived(booksUi.sortDir);
  const bookStatusFilter = $derived(booksUi.statusFilter);

  const tabSortMode = $derived(
    store.settings.libraryTabSort[store.libraryFilter]?.mode ?? "az" as LibrarySortMode,
  );
  const tabSortDir = $derived(
    store.settings.libraryTabSort[store.libraryFilter]?.dir ?? "asc" as LibrarySortDir,
  );
  const tabStatus = $derived(
    store.settings.libraryTabStatus[store.libraryFilter] ?? "ALL" as LibraryStatusFilter,
  );

  function updateBooksLibraryUi(patch: Partial<BooksLibraryUiState>) {
    updateSettings({
      booksLibraryUi: {
        ...store.settings.booksLibraryUi,
        ...patch,
      },
    });
  }

  // Like the comics default, the default books category opens once per Library visit.
  // Book shelves load from disk after mount, so this waits until the default exists.
  let booksDefaultApplied = false;
  $effect(() => {
    const defaultId = store.settings.defaultBooksCategoryId ?? null;
    if (booksDefaultApplied || !defaultId) return;
    if (!store.settings.booksCategories.some((category) => category.id === defaultId)) return;
    booksDefaultApplied = true;
    untrack(() => {
      if (bookActiveCategoryId === null) updateBooksLibraryUi({ activeCategoryId: defaultId });
    });
  });

  // Comics shelves load from Suwayomi after mount, so wait until the default exists before applying it.
  let comicsDefaultApplied = false;
  $effect(() => {
    const defaultId = store.settings.defaultLibraryCategoryId ?? null;
    if (comicsDefaultApplied || !defaultId) return;
    if (store.librarySection !== "comics") return;
    if (!comicsSectionState.visibleCategories.some((category) => category.id === defaultId)) return;
    comicsDefaultApplied = true;
    untrack(() => {
      if (store.libraryFilter === "library") setLibraryFilter(String(defaultId));
    });
  });

  function setTabSort(mode: LibrarySortMode, dir?: LibrarySortDir) {
    const prev = store.settings.libraryTabSort[store.libraryFilter];
    updateSettings({
      libraryTabSort: {
        ...store.settings.libraryTabSort,
        [store.libraryFilter]: {
          mode,
          dir: dir ?? prev?.dir ?? "asc",
        },
      },
    });
  }

  function toggleTabSortDir() {
    setTabSort(tabSortMode, tabSortDir === "asc" ? "desc" : "asc");
  }

  function setTabStatus(status: LibraryStatusFilter) {
    updateSettings({
      libraryTabStatus: {
        ...store.settings.libraryTabStatus,
        [store.libraryFilter]: status,
      },
    });
  }

  function setBookSort(mode: BooksLibrarySortMode, dir?: LibrarySortDir) {
    updateBooksLibraryUi({
      sortMode: mode,
      ...(dir ? { sortDir: dir } : {}),
    });
  }

  function toggleBookSortDir() {
    updateBooksLibraryUi({ sortDir: bookSortDir === "asc" ? "desc" : "asc" });
  }

  function setBookStatusFilterValue(next: BooksLibraryStatusFilter) {
    updateBooksLibraryUi({ statusFilter: next });
  }

  function normalizeLoadedLibrary(nodes: Manga[], previous: Manga[] = store.libraryMangaSnapshot): Manga[] {
    const previousChapterCountById = new Map(previous.map((manga) => [manga.id, manga.chapterCount]));
    return dedupeMangaById(nodes.map((manga: any) => ({
      ...manga,
      chapterCount: manga.chapters?.totalCount ?? manga.chapterCount ?? previousChapterCountById.get(manga.id) ?? 0,
    })));
  }

  function mergeLibraryChapterCounts(mangas: Manga[], counts: Manga[]): Manga[] {
    const chapterCountById = new Map(
      counts.map((manga: any) => [manga.id, manga.chapters?.totalCount ?? manga.chapterCount]),
    );
    return mangas.map((manga) => {
      const chapterCount = chapterCountById.get(manga.id);
      return typeof chapterCount === "number" && Number.isFinite(chapterCount)
        ? { ...manga, chapterCount }
        : manga;
    });
  }

  async function cleanupCompletedDuplicates(cats: Category[]): Promise<Category[]> {
    const { keep, duplicates } = completedCategoryCleanupPlan(cats);
    if (!keep || duplicates.length === 0) return normalizeCategories(cats);

    await Promise.all(
      duplicates.map((cat) => gql(DELETE_CATEGORY, { id: cat.id }).catch(console.error)),
    );

    const refreshed = await gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_SUMMARY)
      .then((data) => data.categories.nodes)
      .catch(() => cats.filter((cat) => cat.id === keep.id || !isCompletedCategory(cat)));

    return normalizeCategories(refreshed);
  }

  async function ensureCompletedCategory(cats: Category[]): Promise<Category[]> {
    return cleanupCompletedDuplicates(cats);
  }

  function loadCategoriesSnapshot() {
    return cache.get(
      CACHE_KEYS.CATEGORIES,
      async () => {
        await ensureServerAwakeFor("library-category-members", {
          serverUrl: store.runtimeServerUrl,
          binary: store.settings.serverBinary,
          updateIntensity: store.settings.libraryUpdateIntensity,
          profileId: store.runtimeResolvedLocalProfileId,
          profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
        });
        return ensureCompletedCategory(
          (await gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_SUMMARY, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS)).categories.nodes,
        );
      },
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    );
  }

  function currentSnapshotScope() {
    return {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };
  }

  function reloadHardcoverTrackingRecords() {
    hardcoverTrackingRecords = loadHardcoverState(currentSnapshotScope()).records;
  }

  async function refreshHardcoverTrackingRecords() {
    const scope = currentSnapshotScope();
    const state = loadHardcoverState(scope);
    hardcoverTrackingRecords = state.records;
    if (!state.auth.connected || !state.auth.token || hardcoverRecordsRefreshInFlight) return;

    hardcoverRecordsRefreshInFlight = true;
    try {
      hardcoverTrackingRecords = await getHardcoverUserBooks(scope);
    } catch (refreshError) {
      console.warn("Could not refresh Hardcover tracking records for Books library.", refreshError);
      hardcoverTrackingRecords = loadHardcoverState(scope).records;
    } finally {
      hardcoverRecordsRefreshInFlight = false;
    }
  }

  function categoriesWithSnapshotMembers(snapshot: PersistedLibrarySnapshot) {
    const mangaById = new Map(snapshot.mangas.map((manga) => [manga.id, manga]));
    return snapshot.categories.map((category) => {
      const ids = snapshot.categoryMembers[String(category.id)] ?? [];
      if (!ids.length) return category;
      return {
        ...category,
        mangas: {
          nodes: ids.map((id) => mangaById.get(id)).filter((manga): manga is Manga => Boolean(manga)),
        },
      };
    });
  }

  function hydrateFromPersistedSnapshot() {
    const snapshot = loadLibrarySnapshot(currentSnapshotScope());
    if (!snapshot) return false;
    setLibraryMangaSnapshot(normalizeLoadedLibrary(snapshot.mangas));
    setCategories(normalizeCategories(categoriesWithSnapshotMembers(snapshot)));
    store.setLibraryTrackingSummarySnapshot(snapshot.trackingSummary as any);
    return true;
  }

  function persistCurrentLibrarySnapshot(
    categories = store.categories,
    options: { allowEmptyCategories?: boolean } = {},
  ) {
    if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return;
    const previous = loadLibrarySnapshot(currentSnapshotScope());
    const normalizedCategories = normalizeCategories(categories);
    const nextCategoryState = resolveLibrarySnapshotCategoryState(
      previous,
      normalizeCategories(normalizedCategories.map((category) => {
        const { mangas: _mangas, ...summary } = category;
        return summary;
      })),
      buildCategoryMembers(normalizedCategories),
      options.allowEmptyCategories,
    );

    saveLibrarySnapshot(currentSnapshotScope(), {
      mangas: store.libraryMangaSnapshot,
      categories: nextCategoryState.categories,
      categoryMembers: nextCategoryState.categoryMembers,
      trackingSummary: store.libraryTrackingSummarySnapshot,
    });
  }

  function loadCategoryMembersSnapshot() {
    return cache.get(
      CATEGORY_MEMBERS_CACHE_KEY,
      async () => {
        await ensureServerAwakeFor("library-category-members", {
          serverUrl: store.runtimeServerUrl,
          binary: store.settings.serverBinary,
          updateIntensity: store.settings.libraryUpdateIntensity,
      profileId: store.runtimeResolvedLocalProfileId,
      profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
        });
        return loadCategoriesWithMembers(
          async () => (await gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_WITH_MANGA_IDS, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS)).categories.nodes,
          ensureCompletedCategory,
        );
      },
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    );
  }

  function categoriesHaveMangaMembers(categories = store.categories) {
    return categories.some((category) => Array.isArray(category.mangas?.nodes));
  }

  function categoryHasMangaMembers(categoryId: number, categories = store.categories) {
    const category = categories.find((entry) => entry.id === categoryId);
    return Array.isArray(category?.mangas?.nodes);
  }

  async function hydrateCategoryMembers(force = false) {
    if (hydrateCategoriesInFlight) return hydrateCategoriesInFlight;
    categoryMembersHydrating = true;
    hydrateCategoriesInFlight = (async () => {
      try {
        if (force) cache.clear(CATEGORY_MEMBERS_CACHE_KEY);
        cache.clear(LEGACY_CATEGORIES_WITH_MANGA_CACHE_KEY);
        const categories = normalizeCategories(await loadCategoryMembersSnapshot());
        setCategories(categories);
        persistCurrentLibrarySnapshot(categories, { allowEmptyCategories: true });
        return categories;
      } finally {
        hydrateCategoriesInFlight = null;
        categoryMembersHydrating = false;
      }
    })();
    return hydrateCategoriesInFlight;
  }

  async function reloadCategories(force = true) {
    try {
      if (force) cache.clear(CACHE_KEYS.CATEGORIES);
      if (force) cache.clear(CATEGORY_MEMBERS_CACHE_KEY);
      cache.clear(LEGACY_CATEGORIES_WITH_MANGA_CACHE_KEY);
      const categories = await loadCategoriesSnapshot();
      setCategories(keepKnownCategoryMembers(categories, store.categories));
      if (!categoriesHaveMangaMembers(categories)) {
        const hydrated = await hydrateCategoryMembers(force);
        categoryLoadRetryCount = 0;
        return hydrated;
      }
      categoryLoadRetryCount = 0;
      return categories;
    } catch (reloadError) {
      if (!isAbortError(reloadError)) console.error(reloadError);
      return store.categories;
    }
  }

  function clearCategoryLoadRetry() {
    categoryLoadRetryCount = 0;
    if (categoryLoadRetryTimer) {
      clearTimeout(categoryLoadRetryTimer);
      categoryLoadRetryTimer = null;
    }
  }

  function scheduleCategoryLoadRetry() {
    if (categoryLoadRetryTimer || categoryLoadRetryCount >= categoryLoadRetryLimit) return;
    if (store.frontPage !== "library" || (typeof document !== "undefined" && document.hidden)) return;
    categoryLoadRetryCount += 1;
    const delayMs = Math.min(60_000, 2000 * (2 ** (categoryLoadRetryCount - 1)));
    categoryLoadRetryTimer = setTimeout(() => {
      categoryLoadRetryTimer = null;
      if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return;
      if (store.frontPage !== "library" || (typeof document !== "undefined" && document.hidden)) return;
      void reloadCategories(true).then((categories) => {
        if (categories.length > 0) {
          clearCategoryLoadRetry();
          return;
        }
        scheduleCategoryLoadRetry();
      });
    }, delayMs);
  }

  async function loadLibrary() {
    const nodes = await cache.get(
      CACHE_KEYS.LIBRARY,
      () => readLibraryWorks(),
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    );
    if (nodes.length > 0) return nodes;

    cache.clear(CACHE_KEYS.LIBRARY);
    const live = await readLibraryWorks()
      .catch(() => nodes);
    if (live.length > 0) cache.set(CACHE_KEYS.LIBRARY, live, CACHE_GROUPS.LIBRARY);
    return live;
  }

  function loadLibraryChapterCounts() {
    return cache.get(
      LIBRARY_CHAPTER_COUNTS_CACHE_KEY,
      () => gql<{ mangas: { nodes: Manga[] } }>(GET_LIBRARY_CHAPTER_COUNTS, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS).then((data) => data.mangas.nodes),
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    );
  }

  async function refreshLibraryChapterCounts() {
    if (libraryChapterCountsInFlight) return libraryChapterCountsInFlight;
    libraryChapterCountsInFlight = (async () => {
    try {
      const counts = await loadLibraryChapterCounts();
      const merged = mergeLibraryChapterCounts(store.libraryMangaSnapshot, counts);
      setLibraryMangaSnapshot(merged);
      cache.set(CACHE_KEYS.LIBRARY, merged, CACHE_GROUPS.LIBRARY);
      persistCurrentLibrarySnapshot(store.categories);
    } catch (countsError) {
      console.warn("Could not refresh Comics chapter counts:", countsError);
    } finally {
      libraryChapterCountsInFlight = null;
    }
    })();
    return libraryChapterCountsInFlight;
  }

  async function refreshLibrarySnapshotLive() {
    const now = Date.now();
    if (liveLibrarySnapshotRefreshInFlight) return liveLibrarySnapshotRefreshInFlight;
    if (now - lastLiveLibrarySnapshotRefreshAt < 10_000) return store.libraryMangaSnapshot;
    lastLiveLibrarySnapshotRefreshAt = now;
    liveLibrarySnapshotRefreshInFlight = (async () => {
    const works = await readLibraryWorks();
    const normalized = normalizeLoadedLibrary(works);
    setLibraryMangaSnapshot(normalized);
    cache.set(CACHE_KEYS.LIBRARY, normalized, CACHE_GROUPS.LIBRARY);
    persistCurrentLibrarySnapshot(store.categories);
    if (works.some((manga: any) => typeof manga.chapters?.totalCount !== "number")) {
      void refreshLibraryChapterCounts();
    }
    return normalized;
    })();
    try {
      return await liveLibrarySnapshotRefreshInFlight;
    } finally {
      liveLibrarySnapshotRefreshInFlight = null;
    }
  }

  function loadLibraryTrackingSummary() {
    return cache.get(
      CACHE_KEYS.LIBRARY_TRACKING_SUMMARY,
      () => gql(GET_LIBRARY_TRACKING_SUMMARY, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS).then((data: any) => data.trackers.nodes),
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    );
  }

  function loadSourcesSnapshot() {
    return cache.get(
      CACHE_KEYS.SOURCES,
      () => gql<{ sources: { nodes: Source[] } }>(GET_SOURCES).then((d) => d.sources.nodes),
      DEFAULT_TTL_MS,
      CACHE_GROUPS.SOURCES,
    );
  }

  async function loadData() {
    if (!libraryRuntimeReady) return;
    if (loadDataInFlight) return;
    loadDataInFlight = true;
    const shouldBlockForLoad = store.libraryMangaSnapshot.length === 0
      && store.categories.length === 0
      && activeLibraryBootstrapStatus !== "ready";
    if (shouldBlockForLoad) loading = true;
    try {
      let categoriesLoadFailed = false;
      const [nodes, categories, trackingSummary, sources] = await Promise.all([
        loadLibrary().catch((libraryError) => {
          if (!isAbortError(libraryError)) console.error(libraryError);
          return store.libraryMangaSnapshot;
        }),
        loadCategoriesSnapshot().catch((categoryError) => {
          if (!isAbortError(categoryError)) console.error(categoryError);
          categoriesLoadFailed = true;
          return store.categories;
        }),
        loadLibraryTrackingSummary().catch((trackingError) => {
          if (!isAbortError(trackingError)) console.error(trackingError);
          return store.libraryTrackingSummarySnapshot;
        }),
        loadSourcesSnapshot().catch((sourcesError) => {
          if (!isAbortError(sourcesError)) console.error(sourcesError);
          return [];
        }),
      ]);

      allSources = sources;
      setLibraryMangaSnapshot(normalizeLoadedLibrary(nodes));
      const nextCategories = keepKnownCategoryMembers(normalizeCategories(categories), store.categories);
      setCategories(nextCategories);
      if (categoriesLoadFailed) {
        scheduleCategoryLoadRetry();
      } else {
        clearCategoryLoadRetry();
      }
      store.setLibraryTrackingSummarySnapshot(trackingSummary);
      persistCurrentLibrarySnapshot(nextCategories, {
        allowEmptyCategories: !categoriesLoadFailed,
      });
      if (nodes.some((manga: any) => typeof manga.chapters?.totalCount !== "number" && typeof manga.chapterCount !== "number")) {
        void refreshLibraryChapterCounts();
      }
      void hydrateCategoryMembers(false).catch(console.error);
      error = null;
      if (nodes.length > 0 || categories.length > 0 || hasWarmLibrarySnapshot()) {
        if (libraryLoadRetryTimer) {
          clearTimeout(libraryLoadRetryTimer);
          libraryLoadRetryTimer = null;
        }
        libraryLoadRetryCount = 0;
      } else if (
        libraryLoadRetryCount < libraryLoadRetryLimit
        && !libraryLoadRetryTimer
        && store.frontPage === "library"
        && !isLibraryBackgroundBlocked()
      ) {
        libraryLoadRetryCount += 1;
        const delayMs = Math.min(30_000, 1000 * (2 ** Math.min(libraryLoadRetryCount - 1, 5)));
        libraryLoadRetryTimer = setTimeout(() => {
          libraryLoadRetryTimer = null;
          if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return;
          if (store.frontPage !== "library" || isLibraryBackgroundBlocked()) return;
          cache.clearGroup(CACHE_GROUPS.LIBRARY);
          void loadData();
        }, delayMs);
      }

    } catch (loadError: any) {
      if (hydrateFromPersistedSnapshot()) {
        error = null;
        return;
      }
      trackedCompletedIds = new Set();
      trackedChapterTotalsByMangaId = new Map();
      error = null;
      if (!isAbortError(loadError)) console.error(loadError);
      if (
        store.runtimeResolvedLocalProfileId
        && store.runtimeServerUrl
        && libraryLoadRetryCount < libraryLoadRetryLimit
        && !libraryLoadRetryTimer
        && store.frontPage === "library"
        && !isLibraryBackgroundBlocked()
      ) {
        libraryLoadRetryCount += 1;
        const delayMs = Math.min(30_000, 1000 * (2 ** Math.min(libraryLoadRetryCount - 1, 5)));
        libraryLoadRetryTimer = setTimeout(() => {
          libraryLoadRetryTimer = null;
          if (store.frontPage !== "library" || isLibraryBackgroundBlocked()) return;
          cache.clearGroup(CACHE_GROUPS.LIBRARY);
          void loadData();
        }, delayMs);
      }
    } finally {
      loading = false;
      loadDataInFlight = false;
    }
  }

  async function waitForLibraryLoadIdle(timeoutMs = 12000) {
    const startedAt = Date.now();
    while (loadDataInFlight && Date.now() - startedAt < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async function reconcileCurrentLibraryCountsFromChapters(mangaIds?: Iterable<number>) {
    const onlyIds = mangaIds ? new Set([...mangaIds].map(Number).filter(Number.isFinite)) : null;
    const current = onlyIds
      ? store.libraryMangaSnapshot.filter((manga) => onlyIds.has(manga.id))
      : store.libraryMangaSnapshot;
    if (!current.length) return { changedIds: [] as number[], failedIds: [] as number[] };

    const result = await reconcileMangaCountsFromChapters(
      current,
      async (mangaId) => {
        const data = await gql<{ chapters: { nodes: Chapter[] } }>(
          GET_CHAPTERS,
          { mangaId },
          undefined,
          12000,
        );
        return data.chapters.nodes;
      },
      { concurrency: 6 },
    );

    if (result.changedIds.length > 0) {
      const nextMangas = onlyIds
        ? store.libraryMangaSnapshot.map((manga) => result.mangas.find((entry) => entry.id === manga.id) ?? manga)
        : result.mangas;
      setLibraryMangaSnapshot(nextMangas);
      cache.set(CACHE_KEYS.LIBRARY, nextMangas, CACHE_GROUPS.LIBRARY);
      persistCurrentLibrarySnapshot(store.categories);
    }

    if (result.failedIds.length > 0) {
      console.warn(`Could not reconcile chapter counts for ${result.failedIds.length} library titles.`);
    }

    return { changedIds: result.changedIds, failedIds: result.failedIds };
  }

  async function reconcileCurrentLibraryChaptersAfterUpdate(
    beforeUpdate: Manga[],
    candidateMangaIds: Iterable<number>,
    updatedAt: number,
    preloadedChapters?: Map<number, Chapter[]>,
  ) {
    const current = store.libraryMangaSnapshot;
    if (!current.length) return { changedIds: [] as number[], failedIds: [] as number[], notifications: [] };

    const result = await reconcileComicsChapterSnapshot({
      scope: currentSnapshotScope(),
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
      persistCurrentLibrarySnapshot(store.categories);
    }

    if (result.failedIds.length > 0) {
      console.warn(`Could not reconcile chapter updates for ${result.failedIds.length} library titles.`);
    }

    return result;
  }

  $effect(() => {
    const trackingSummary = store.libraryTrackingSummarySnapshot;
    trackedCompletedIds = collectTrackedCompletedMangaIds(trackingSummary);
    trackedChapterTotalsByMangaId = collectTrackedChapterTotalsByMangaId(trackingSummary);
  });

  $effect(() => {
    const scopeKey = libraryBootstrapScopeKey;
    if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return;
    if (store.libraryMangaSnapshot.length > 0 || store.categories.length > 0) return;
    scopeKey;
    untrack(() => {
      hydrateFromPersistedSnapshot();
    });
  });

  $effect(() => {
    retryCount;
    if (retryCount <= 0) return;
    loading = true;
    error = null;
    cache.clearGroup(CACHE_GROUPS.LIBRARY);
    untrack(() => loadData());
  });

  $effect(() => {
    const scopeKey = libraryBootstrapScopeKey;
    const bootstrapStatus = activeLibraryBootstrapStatus;
    const warmSnapshot = hasWarmLibrarySnapshot();
    if (!store.runtimeResolvedLocalProfileId || !store.runtimeServerUrl) return;
    if (scopeKey === lastLoadedScopeKey && retryCount <= 0) {
      if (bootstrapStatus === "ready" && !warmSnapshot && !loadDataInFlight) {
        untrack(() => loadData());
        return;
      }
      if (!loadDataInFlight) loading = !warmSnapshot && bootstrapStatus === "loading";
      return;
    }
    lastLoadedScopeKey = scopeKey;
    libraryLoadRetryCount = 0;
    clearCategoryLoadRetry();
    if (libraryLoadRetryTimer) {
      clearTimeout(libraryLoadRetryTimer);
      libraryLoadRetryTimer = null;
    }
    error = null;
    if (!loadDataInFlight) loading = !warmSnapshot && bootstrapStatus === "loading";
    if (bootstrapStatus === "ready" && !warmSnapshot) {
      untrack(() => loadData());
    }
  });

  $effect(() => {
    const filter = store.libraryFilter;
    if (store.librarySection !== "comics") return;
    if (isComicsBaseLibraryFilter(filter)) return;
    if (store.categories.length === 0) return;

    const id = Number(filter);
    if (!store.categories.some((category) => category.id === id)) {
      untrack(() => setLibraryFilter("library"));
    }
  });

  // Shelves that arrive while this page is away, as from a restored backup, come without their works, and the
  // sidebar counts them.
  $effect(() => {
    if (!libraryRuntimeReady || store.frontPage !== "library") return;
    const unread = store.categories
      .filter((category) => !Array.isArray(category.mangas?.nodes) && !categoryMemberRefreshAttempts.has(category.id))
      .map((category) => category.id);
    if (unread.length === 0) return;
    for (const id of unread) categoryMemberRefreshAttempts.add(id);
    untrack(() => {
      void hydrateCategoryMembers(true).catch((memberError) => {
        for (const id of unread) categoryMemberRefreshAttempts.delete(id);
        console.warn("Could not read the shelves' works:", memberError);
      });
    });
  });

  $effect(() => {
    const filter = store.libraryFilter;
    if (store.librarySection !== "comics") return;
    if (isComicsBaseLibraryFilter(filter)) return;

    const id = Number(filter);
    if (!Number.isFinite(id) || id <= 0) return;
    if (!store.categories.some((category) => category.id === id)) return;
    const category = store.categories.find((entry) => entry.id === id);
    if ((category?.mangas?.nodes.length ?? 0) > 0) return;
    if (categoryMemberRefreshAttempts.has(id)) return;
    categoryMemberRefreshAttempts.add(id);

    untrack(() => {
      void hydrateCategoryMembers(true).catch((memberError) => {
        categoryMemberRefreshAttempts.delete(id);
        console.warn("Could not hydrate category members:", memberError);
      });
    });
  });

  $effect(() => {
    store.runtimeResolvedLocalProfileId;
    store.runtimeServerUrl;
    store.contentSetupVersion;
    // Runs again when a novel closes: the reader saved new progress.
    if (store.librarySection !== "books" || store.activeNovelReader) return;

    untrack(() => {
      void refreshHardcoverTrackingRecords();
      void loadNovelLibraryState({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }).then((state) => {
        novelsLibraryState = state;
      });
      void loadNovelSourceClassificationState({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }).then((state) => {
        novelSourceClassification = state;
      }).catch(() => {});
    });
  });

  const comicsShelves = $derived(
    buildComicsShelves({
      mangas: gridManga,
      categories: gridCategories,
      defaultCategoryId: store.settings.defaultLibraryCategoryId ?? null,
      hiddenCategoryIds: store.settings.hiddenCategoryIds ?? [],
      trackedCompletedIds,
      trackedChapterTotalsByMangaId,
    }),
  );
  const comicsSectionState = $derived(
    buildComicsSectionState({
      librarySection: "comics",
      libraryFilter: store.libraryFilter,
      profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? null,
      mangas: gridManga,
      categories: gridCategories,
      defaultCategoryId: store.settings.defaultLibraryCategoryId ?? null,
      hiddenCategoryIds: store.settings.hiddenCategoryIds ?? [],
      search: comicsSearch,
      sortMode: tabSortMode,
      sortDir: tabSortDir,
      statusFilter: tabStatus,
      recentReads: store.history,
      trackedCompletedIds,
      trackedChapterTotalsByMangaId,
      settings: {
        showNsfw: store.settings.showNsfw,
        nsfwFilteredTags: store.settings.nsfwFilteredTags,
        nsfwAllowedSourceIds: store.settings.nsfwAllowedSourceIds,
        nsfwBlockedSourceIds: store.settings.nsfwBlockedSourceIds,
        libraryCropCovers: store.settings.libraryCropCovers,
      },
      // The view model gets these below: a load starting or ending must not refilter the library.
      loading: false,
      error: null,
      buildCards: false,
    }, comicsShelves),
  );

  const novelEntriesForActiveCategory = $derived(
    bookActiveCategoryId
      ? novelsLibraryState.entries.filter((entry) => (store.settings.booksCategoryAssignments[entry.id] ?? []).includes(bookActiveCategoryId))
      : novelsLibraryState.entries,
  );
  const booksSectionState = $derived(
    buildBooksSectionState({
      librarySection: "books",
      profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? null,
      books: store.books,
      sourceCount: novelEntriesForActiveCategory.length,
      progressByBookId: new Map(store.bookProgress.map((progress) => [progress.bookId, progress])),
      categories: store.settings.booksCategories,
      categoryAssignments: store.settings.booksCategoryAssignments,
      activeCategoryId: bookActiveCategoryId,
      defaultCategoryId: store.settings.defaultBooksCategoryId ?? null,
      hiddenCategoryIds: store.settings.hiddenBooksCategoryIds ?? [],
      typeFilter: bookTypeFilter,
      search: booksSearch,
      sortMode: bookSortMode,
      sortDir: bookSortDir,
      statusFilter: bookStatusFilter,
      loading: false,
      error: null,
      buildCards: false,
    }),
  );
  const novelsShelf = $derived(
    buildNovelShelf({
      entries: novelEntriesForActiveCategory,
      chapters: novelsLibraryState.chapters,
      progress: novelsLibraryState.progress,
      search: booksSearch,
      sortMode: bookSortMode,
      sortDir: bookSortDir,
      statusFilter: bookStatusFilter,
      hardcoverRecords: hardcoverTrackingRecords,
    }),
  );

  $effect(() => {
    if (store.frontPage !== "library" || recoveredEmptyStartupCategory) return;
    if (store.librarySection !== "comics") return;
    if (loading || categoryMembersHydrating || comicsSearch.trim() || activeLibraryGenre) return;
    const filter = store.libraryFilter;
    if (filter === "library" || filter === "downloaded") return;
    if (allManga.length === 0) return;

    const category = comicsSectionState.visibleCategories.find((entry) => String(entry.id) === filter);
    if (!category) return;
    if (!categoryHasMangaMembers(category.id)) return;
    const count = comicsSectionState.counts[filter] ?? 0;
    if (count > 0) return;

    recoveredEmptyStartupCategory = true;
    untrack(() => setLibraryFilter("library"));
  });
  const visibleNovelEntries = $derived(
    (bookTypeFilter === "all" || bookTypeFilter === "sources")
      ? novelsShelf.entries
      : [],
  );
  const bookProgressByBookId = $derived(new Map(store.bookProgress.map((progress) => [progress.bookId, progress])));
  const novelProgressByNovelId = $derived(new Map(novelsLibraryState.progress.map((progress) => [progress.novelId, progress])));

  function localizeSectionTabs(tabs: LibrarySectionTabVM[]): LibrarySectionTabVM[] {
    return tabs.map((tab) => ({
      ...tab,
      label: tab.id === "books" ? $_("library.sections.books") : $_("library.sections.comics"),
    }));
  }

  function localizeCollection(collection: LibraryCollectionVM): LibraryCollectionVM {
    const keyById: Record<string, string> = {
      all: "library.collections.all",
      library: "library.collections.saved",
      downloaded: "library.collections.downloaded",
      finished: "library.collections.finished",
      "books:saved": "library.collections.saved",
      "books:downloaded": "library.collections.downloaded",
      "books:finished": "library.collections.finished",
    };
    const key = keyById[collection.id.toLowerCase()];
    return key ? { ...collection, label: $_(key) } : collection;
  }

  function localizeSortOptionLabel(id: string, section: LibrarySectionKind): string {
    const keyById: Record<string, string> = section === "books"
      ? {
          az: "library.sort.az",
          author: "library.sort.author",
          recentlyAdded: "library.sort.recentlyAdded",
          recentlyRead: "library.sort.recentlyRead",
          sectionCount: "library.sort.bookContents",
        }
      : {
          az: "library.sort.az",
          unreadCount: "library.sort.unreadChapters",
          totalChapters: "library.sort.totalChapters",
          recentlyAdded: "library.sort.recentlyAdded",
          recentlyRead: "library.sort.recentlyRead",
          latestFetched: "library.sort.latestFetchedChapter",
          latestUploaded: "library.sort.latestUploadedChapter",
        };
    return keyById[id] ? $_(keyById[id]) : id;
  }

  function localizeFilterOptionLabel(id: string, section: LibrarySectionKind): string {
    const keyById: Record<string, string> = section === "books"
      ? {
          all: "library.filter.all",
          unopened: "library.filter.unread",
          in_progress: "library.filter.reading",
          finished: "library.filter.read",
        }
      : {
          ALL: "library.status.all",
          UNOPENED: "library.status.unopened",
          ONGOING: "library.status.ongoing",
          COMPLETED: "library.status.completed",
          CANCELLED: "library.status.cancelled",
          HIATUS: "library.status.hiatus",
          UNKNOWN: "library.status.unknown",
        };
    return keyById[id] ? $_(keyById[id]) : id;
  }

  function localizeToolbar(toolbar: LibraryToolbarVM, section: LibrarySectionKind): LibraryToolbarVM {
    return {
      ...toolbar,
      searchPlaceholder: section === "books" ? $_("library.search.books") : $_("library.search.comics"),
      sortOptions: toolbar.sortOptions.map((option) => ({
        ...option,
        label: localizeSortOptionLabel(option.id, section),
      })),
      filterOptions: toolbar.filterOptions.map((option) => ({
        ...option,
        label: localizeFilterOptionLabel(option.id, section),
      })),
    };
  }

  function localizeBookTypeOptions(options: BooksTypeOptionVM[]): BooksTypeOptionVM[] {
    const keyById: Record<BooksTypeOptionVM["id"], string> = {
      all: "library.filter.allFormats",
      epub: "library.books.types.epub",
      pdf: "library.books.types.pdf",
      sources: "library.filter.fromSources",
    };
    return options.map((option) => ({
      ...option,
      label: $_(keyById[option.id]),
    }));
  }

  function localizeSectionVm<T extends LibrarySectionVM>(vm: T): T {
    return {
      ...vm,
      sectionTabs: localizeSectionTabs(vm.sectionTabs),
      collections: vm.collections.map(localizeCollection),
      toolbar: localizeToolbar(vm.toolbar, vm.kind),
    };
  }

  const localizedBooksSectionVm = $derived(localizeSectionVm(booksSectionState.vm));
  const localizedComicsSectionVm = $derived(localizeSectionVm({ ...comicsSectionState.vm, loading, error }));
  const displaySectionVm = $derived(
    visualLibrarySection === "books"
      ? localizedBooksSectionVm
      : localizedComicsSectionVm,
  );
  const activeSortDefaultMode = $derived(visualLibrarySection === "books" ? "recentlyAdded" : "az");
  const activeSortDefaultDir = $derived(visualLibrarySection === "books" ? "desc" as const : "asc" as const);
  const activeFilterDefaultValue = $derived(visualLibrarySection === "books" ? "all" : "ALL");
  const activeSortLabel = $derived($_("library.sort.by"));
  // The source list counts the works the status and search leave, so its numbers match the wall it opens.
  const comicSourceChoices = $derived(comicSourceOptions(comicsSectionState?.filteredManga ?? [], $_("library_card_local")));
  const activeComicSource = $derived(
    comicSourceFilter && comicSourceChoices.some((option) => option.id === comicSourceFilter) ? comicSourceFilter : null,
  );
  const activeFilterLabel = $derived(visualLibrarySection === "books" ? $_("library.filter.format") : $_("library.filter.status"));
  const comicsViewKey = $derived(`${store.libraryFilter}|${comicsSearch}|${tabSortMode}|${tabSortDir}|${tabStatus}|downloaded:${downloadedOnly}|source:${activeComicSource ?? "all"}|new:${newChaptersOnly}|genre:${activeLibraryGenre ?? "all"}|recent:${libraryRecent.id ?? "none"}`);
  const booksViewKey = $derived(`${bookActiveCategoryId ?? "all"}|${bookTypeFilter}|${booksSearch}|${bookSortMode}|${bookSortDir}|${bookStatusFilter}|downloaded:${downloadedOnly}|genre:${activeLibraryGenre ?? "all"}`);
  const displaySettings = $derived({
    viewMode: store.settings.libraryViewMode,
    preferredColumns: store.settings.libraryPreferredGridColumns,
    showProgress: store.settings.libraryShowProgress,
    showOutline: store.settings.libraryShowCardOutline,
  });

  type GenreChipVM = { label: string; count: number; active: boolean };

  function normalizeGenreKey(value: string): string {
    return value.trim().toLowerCase();
  }

  function collectGenreCounts(values: Iterable<string | null | undefined>): Map<string, { label: string; count: number }> {
    const counts = new Map<string, { label: string; count: number }>();
    for (const rawGenre of values) {
      const label = rawGenre?.trim();
      if (!label) continue;
      const key = normalizeGenreKey(label);
      const current = counts.get(key);
      if (current) {
        current.count += 1;
      } else {
        counts.set(key, { label, count: 1 });
      }
    }
    return counts;
  }

  function genreListMatches(genres: readonly string[] | null | undefined, selectedGenre: string | null): boolean {
    if (!selectedGenre) return true;
    const selectedKey = normalizeGenreKey(selectedGenre);
    return (genres ?? []).some((genre) => {
      const genreKey = normalizeGenreKey(genre);
      return genreKey === selectedKey || genreKey.includes(selectedKey);
    });
  }

  function genreChipsFromCounts(counts: Map<string, { label: string; count: number }>): GenreChipVM[] {
    const activeKey = activeLibraryGenre ? normalizeGenreKey(activeLibraryGenre) : null;
    return Array.from(counts.entries())
      .sort((left, right) => right[1].count - left[1].count || left[1].label.localeCompare(right[1].label))
      .map(([key, value]) => ({
        label: value.label,
        count: value.count,
        active: key === activeKey,
      } satisfies GenreChipVM));
  }

  const comicsGenreChips = $derived(
    genreChipsFromCounts(collectGenreCounts(gridManga.flatMap((manga) => manga.genre ?? []))),
  );
  const booksGenreChips = $derived(
    genreChipsFromCounts(collectGenreCounts([
      ...(booksSectionState?.filteredBooks ?? []).flatMap((book) => book.genres ?? []),
      ...visibleNovelEntries.flatMap((entry) => entry.tags ?? []),
    ])),
  );
  const activeGenreChips = $derived(visualLibrarySection === "books" ? booksGenreChips : comicsGenreChips);
  // Chips are as wide as their label, so whether more genres sit past the edge is measured, not counted.
  let hasScrollableGenreChips = $state(false);

  function updateGenreOverflow() {
    const el = genreScrollEl;
    hasScrollableGenreChips = !!el && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
  }

  $effect(() => {
    void activeGenreChips;
    const el = genreScrollEl;
    if (!el) return;
    updateGenreOverflow();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateGenreOverflow);
    observer?.observe(el);
    return () => observer?.disconnect();
  });
  // Reads on this computer count before Suwayomi hears of them.
  const localLastReadByManga = $derived(lastReadByManga(store.history));
  const genreFilteredComicsManga = $derived.by(() => {
    let mangas = comicsSectionState?.filteredManga ?? [];
    if (activeComicSource) mangas = mangas.filter((manga) => comicSourceId(manga) === activeComicSource);
    if (activeLibraryGenre) mangas = mangas.filter((manga) => genreListMatches(manga.genre, activeLibraryGenre));
    if (newChaptersOnly) mangas = mangas.filter((manga) => comicHasNewChapters(manga, localLastReadByManga.get(manga.id)));
    return downloadedOnly ? mangas.filter((manga) => (manga.downloadCount ?? 0) > 0) : mangas;
  });
  function isFinishedBook(bookId: string): boolean {
    return (bookProgressByBookId.get(bookId)?.progressPercent ?? 0) >= 0.98;
  }

  function isFinishedNovel(novelId: string): boolean {
    return (novelProgressByNovelId.get(novelId)?.progressPercent ?? 0) >= 0.98;
  }

  const standardFilteredBooks = $derived.by(() => {
    const filtered = booksSectionState?.filteredBooks ?? [];
    const books = downloadedOnly ? filtered.filter(hasBookLocalAsset) : filtered;
    if (activeBooksStandardFilter === "downloaded") return books.filter(hasBookLocalAsset);
    if (activeBooksStandardFilter === "finished") return books.filter((book) => isFinishedBook(book.id));
    return books;
  });
  const standardFilteredNovelEntries = $derived.by(() => {
    if (downloadedOnly || activeBooksStandardFilter === "downloaded") return [];
    if (activeBooksStandardFilter === "finished") return visibleNovelEntries.filter((entry) => isFinishedNovel(entry.id));
    return visibleNovelEntries;
  });
  const genreFilteredBooks = $derived(
    activeLibraryGenre
      ? standardFilteredBooks.filter((book) => genreListMatches(book.genres, activeLibraryGenre))
      : standardFilteredBooks,
  );
  const genreFilteredNovelEntries = $derived(
    activeLibraryGenre
      ? standardFilteredNovelEntries.filter((entry) => genreListMatches(entry.tags, activeLibraryGenre))
      : standardFilteredNovelEntries,
  );
  // One kind alone already comes in order.
  const booksWallOrder = $derived(
    genreFilteredBooks.length > 0 && genreFilteredNovelEntries.length > 0
      ? orderBooksWall({
          books: genreFilteredBooks,
          novels: genreFilteredNovelEntries,
          progressByBookId: bookProgressByBookId,
          progressByNovelId: novelProgressByNovelId,
          sortMode: bookSortMode,
          sortDir: bookSortDir,
        })
      : null,
  );
  const genreFilteredBooksTotal = $derived(genreFilteredBooks.length + genreFilteredNovelEntries.length);
  const booksBodyViewKey = $derived(
    `${booksViewKey}|standard:${activeBooksStandardFilter}|novels:${novelsLibraryState.updatedAtMs ?? 0}:${genreFilteredNovelEntries.length}|recent:${libraryRecent.id ?? "none"}`,
  );

  $effect(() => {
    const selectedGenre = activeLibraryGenre;
    if (!selectedGenre) return;
    if (activeGenreChips.some((chip) => normalizeGenreKey(chip.label) === normalizeGenreKey(selectedGenre))) return;
    untrack(() => {
      activeLibraryGenre = null;
    });
  });

  function toggleLibraryGenre(label: string) {
    activeLibraryGenre = activeLibraryGenre && normalizeGenreKey(activeLibraryGenre) === normalizeGenreKey(label)
      ? null
      : label;
  }

  // A plain mouse wheel only scrolls vertically, so over the genre row it moves the row sideways;
  // at either end the wheel goes back to scrolling the page.
  function handleGenreWheel(event: WheelEvent) {
    const el = genreScrollEl;
    if (!el || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 0) return;
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * el.clientWidth : event.deltaY;
    if ((delta < 0 && el.scrollLeft <= 0) || (delta > 0 && el.scrollLeft >= max - 1)) return;
    event.preventDefault();
    el.scrollLeft = Math.min(max, Math.max(0, el.scrollLeft + delta));
  }

  function handleGenrePointerDown(event: PointerEvent) {
    if (!genreScrollEl) return;
    genreDragActive = true;
    suppressNextGenreClick = false;
    pendingGenreClickLabel = getGenreButtonLabel(event.target);
    genreDragStartX = event.clientX;
    genreDragStartScrollLeft = genreScrollEl.scrollLeft;
  }

  function handleGenrePointerMove(event: PointerEvent) {
    if (!genreDragActive || !genreScrollEl) return;
    // Released outside the row before a drag started (no capture yet): drop the stale press.
    if (event.buttons === 0) {
      genreDragActive = false;
      pendingGenreClickLabel = null;
      return;
    }
    const delta = event.clientX - genreDragStartX;
    if (Math.abs(delta) > 4) {
      suppressNextGenreClick = true;
      pendingGenreClickLabel = null;
      // Capture only once a drag begins, so a plain press keeps the chip's hover and pressed look.
      if (!genreScrollEl.hasPointerCapture(event.pointerId)) genreScrollEl.setPointerCapture(event.pointerId);
    }
    genreScrollEl.scrollLeft = genreDragStartScrollLeft - delta;
  }

  function handleGenrePointerUp(event: PointerEvent) {
    if (!genreScrollEl) return;
    if (!suppressNextGenreClick && pendingGenreClickLabel) {
      toggleLibraryGenre(pendingGenreClickLabel);
      suppressNextGenreClick = true;
    }
    pendingGenreClickLabel = null;
    genreDragActive = false;
    if (genreScrollEl.hasPointerCapture(event.pointerId)) {
      genreScrollEl.releasePointerCapture(event.pointerId);
    }
  }

  function handleGenreClick(label: string, event: MouseEvent) {
    if (suppressNextGenreClick) {
      suppressNextGenreClick = false;
      return;
    }
    if (event.detail > 0) return;
    toggleLibraryGenre(label);
  }

  function getGenreButtonLabel(target: EventTarget | null): string | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLButtonElement>("[data-library-genre]")?.dataset.genreLabel ?? null;
  }

  const booksStandardCollections = $derived<LibraryCollectionVM[]>([
    {
      id: "books:saved",
      label: $_("library.collections.saved"),
      count: store.books.length + novelsLibraryState.entries.length,
      icon: "books",
      active: isActiveBooksStandardFilter("saved"),
      reorderable: false,
      isDefault: true,
    },
    {
      id: "books:downloaded",
      label: $_("library.collections.downloaded"),
      count: store.books.filter(hasBookLocalAsset).length,
      icon: "download",
      active: isActiveBooksStandardFilter("downloaded"),
      reorderable: false,
      isDefault: false,
    },
    {
      id: "books:finished",
      label: $_("library.collections.finished"),
      count: store.books.filter((book) => isFinishedBook(book.id)).length
        + novelsLibraryState.entries.filter((entry) => isFinishedNovel(entry.id)).length,
      icon: "folder",
      active: isActiveBooksStandardFilter("finished"),
      reorderable: false,
      isDefault: false,
    },
  ]);

  function isActiveBooksStandardFilter(filter: typeof activeBooksStandardFilter): boolean {
    return isBooksStandardCollectionActive(activeBooksStandardFilter, bookActiveCategoryId, filter);
  }
  const activeBookTypeOptions = $derived(
    visualLibrarySection === "books" ? localizeBookTypeOptions(booksSectionState?.vm?.typeOptions ?? []) : [],
  );

  /** The server answers with a path of its own, so it needs the host the wall's covers already use. */
  function featuredCoverSrc(manga: Manga): string | null {
    return resolveMangaCoverUrl(manga.thumbnailUrl, {
      context: "library",
      persistence: "persistent",
      cacheGeneration: store.libraryCoverCacheGeneration,
    }) || null;
  }

  // Reads kept on the server, as after a restore or on a paired device, decide the large cover here too.
  $effect(() => {
    if (!libraryRuntimeReady || store.frontPage !== "library") return;
    store.contentSetupVersion;
    store.runtimeServerUrl;
    const load = () => void fetchSyncedComicHistory().then(mergeSyncedHistory).catch(() => {});
    load();
    window.addEventListener(SERVER_READY_EVENT, load);
    return () => window.removeEventListener(SERVER_READY_EVENT, load);
  });

  const continueScope = $derived(`${store.runtimeServerUrl}|${store.runtimeResolvedLocalProfileId ?? ""}`);

  const featuredComic = $derived.by(() => {
    const latestHistory = [...store.history].sort((left, right) => right.readAt - left.readAt);
    const comicById = new Map(genreFilteredComicsManga.map((manga) => [manga.id, manga]));
    const remembered = latestHistory
      .map((entry) => ({ entry, manga: comicById.get(entry.mangaId) }))
      .find((item) => item.manga);
    // History can still be on its way, or not reach back to this shelf's works; the library knows when each was read.
    const manga = remembered?.manga ?? lastReadManga(genreFilteredComicsManga, store.historyClearedAt) ?? genreFilteredComicsManga[0] ?? null;
    if (!manga) return null;
    const history = remembered?.entry ?? latestHistory.find((entry) => entry.mangaId === manga.id) ?? null;
    const alsoReading = latestHistory
      .filter((entry, index, entries) => entry.mangaId !== manga.id && entries.findIndex((candidate) => candidate.mangaId === entry.mangaId) === index)
      .map((entry) => comicById.get(entry.mangaId))
      .filter((candidate): candidate is Manga => Boolean(candidate))
      .slice(0, 3)
      .map((candidate) => {
        const entry = latestHistory.find((historyEntry) => historyEntry.mangaId === candidate.id);
        return {
          id: `comic:${candidate.id}`,
          mangaId: candidate.id,
          title: candidate.title,
          coverSrc: featuredCoverSrc(candidate),
          chapterLabel: chapterLabel(continueName(continueScope, entry) ?? entry?.chapterName) || $_("home_continueReading"),
          unreadLabel: !candidate.unreadCount ? undefined
            : candidate.unreadCount === 1 ? $_("shell_recentNewOne") : $_("activity_newCount", { values: { count: candidate.unreadCount } }),
          onOpen: () => openMangaDetail(candidate),
        };
      });
    // The ribbon names the chapter, so this says only how far that is, as on Home.
    const total = manga.chapterCount ?? manga.chapters?.totalCount ?? 0;
    const read = Math.max(0, total - (manga.unreadCount ?? 0));
    const stopped = total > 0 ? $_("home_inLibraryProgress", { values: { read, total } }) : "";
    const started = Boolean(history) || read > 0;
    return {
      id: manga.id,
      title: manga.title,
      author: manga.author ?? manga.artist ?? "",
      coverSrc: featuredCoverSrc(manga),
      eyebrow: started ? stopped : $_("home.inYourLibrary"),
      progress: total > 0 ? read / total : null,
      detail: chapterLabel(continueName(continueScope, history) ?? history?.chapterName),
      genres: manga.genre ?? [],
      synopsis: synopsisOf(continueScope, manga.id),
      started,
      alsoReading,
      onResume: () => void resumeComic(manga),
      onDetails: () => openMangaDetail(manga),
      moreItems: comicMoreItems(manga),
    };
  });

  // Continue reading is the likeliest click here, so its chapter is ready before it.
  const continueComicId = $derived(
    libraryRuntimeReady && store.frontPage === "library" && !store.activeManga && !store.activeChapter && visualLibrarySection === "comics"
      ? featuredComic?.id ?? null
      : null,
  );
  $effect(() => {
    const mangaId = continueComicId;
    if (mangaId === null) return;
    const manga = untrack(() => genreFilteredComicsManga.find((entry) => entry.id === mangaId));
    if (manga) return prepareResumeSoon(async () => (await comicResume(manga)).target);
  });

  // After a look at another chapter, the hero and Also reading name the one Continue opens instead.
  const continueShown = $derived.by(() => {
    if (continueComicId === null || !featuredComic) return null;
    const mangaIds = [featuredComic.id, ...featuredComic.alsoReading.map((row) => row.mangaId)];
    return JSON.stringify(mangaIds.flatMap((mangaId) => {
      const entry = latestHistoryEntry(store.history, mangaId);
      return entry ? [{ mangaId, chapterId: entry.chapterId, readAt: entry.readAt }] : [];
    }));
  });
  $effect(() => {
    if (continueShown) return keepContinueNames(continueScope, JSON.parse(continueShown));
  });

  function openSettingsAt(tab: "storage" | "sync-pair" | "library") {
    setRuntimeSettingsTab(tab);
    setSettingsOpen(true);
  }

  /** Where a book was left: "Page 62 of 340" in a PDF, the section's name in an EPUB. */
  function bookPlaceLabel(book: BookEntry): string {
    const progress = bookProgressByBookId.get(book.id);
    if (book.subtype === "pdf" && progress?.pageIndex && progress.totalPages) {
      return $_("detail_progress_pageOf", { page: progress.pageIndex, total: progress.totalPages });
    }
    if (progress?.sectionLabel) return progress.sectionLabel;
    if (progress?.lastReadAt) return $_("books_percentRead", { percent: Math.round(progress.progressPercent * 100) + "%" });
    return $_("detail_actions_startReading");
  }

  /** When a book in progress was last read; 0 at its start, as after it is marked unread. */
  function bookReadAt(bookId: string): number {
    const progress = bookProgressByBookId.get(bookId);
    return progress && progress.progressPercent > 0 ? progress.lastReadAt : 0;
  }

  const featuredBook = $derived.by(() => {
    const local = [...genreFilteredBooks].sort((left, right) => bookReadAt(right.id) - bookReadAt(left.id))[0];
    const novel = [...genreFilteredNovelEntries].sort((left, right) => (novelProgressByNovelId.get(right.id)?.updatedAt ?? 0) - (novelProgressByNovelId.get(left.id)?.updatedAt ?? 0))[0];
    const localAt = local ? bookReadAt(local.id) : 0;
    const novelAt = novel ? novelProgressByNovelId.get(novel.id)?.updatedAt ?? 0 : 0;
    const buildAlsoReading = (excludeBookId: string | null, excludeNovelId: string | null) => {
      const candidates = [
        ...genreFilteredBooks
          .filter((book) => book.id !== excludeBookId && !isFinishedBook(book.id) && bookReadAt(book.id) > 0)
          .map((book) => ({
            readAt: bookReadAt(book.id),
            item: {
              id: `book:${book.id}`,
              title: book.title,
              coverSrc: BookAssetResolver.resolveCoverSrc(book),
              chapterLabel: bookPlaceLabel(book),
              unreadLabel: undefined,
              onOpen: () => { setActiveBookId(book.id); },
            },
          })),
        ...genreFilteredNovelEntries
          .filter((entry) => entry.id !== excludeNovelId && (novelProgressByNovelId.get(entry.id)?.updatedAt ?? 0) > 0)
          .map((entry) => ({
            readAt: novelProgressByNovelId.get(entry.id)?.updatedAt ?? 0,
            item: {
              id: `novel:${entry.id}`,
              title: entry.title,
              coverSrc: entry.coverUrl,
              chapterLabel: chapterLabel(getNovelResumeChapter(novelsLibraryState, entry.id)?.title) || $_("home_continueReading"),
              unreadLabel: undefined,
              onOpen: () => openNovelCard(entry.id),
            },
          })),
      ];
      return candidates
        .sort((left, right) => right.readAt - left.readAt)
        .slice(0, 3)
        .map((candidate) => candidate.item);
    };
    if (novel && (!local || novelAt > localAt)) {
      const chapter = getNovelResumeChapter(novelsLibraryState, novel.id);
      const { total = 0, read = 0 } = novelsShelf.cardContext.readCounts.get(novel.id) ?? {};
      const stopped = total > 0 ? $_("home_inLibraryProgress", { values: { read, total } }) : "";
      return {
        id: novel.id,
        title: novel.title,
        author: novel.author ?? "",
        coverSrc: novel.coverUrl,
        eyebrow: novelAt > 0 ? stopped : $_("home.inYourLibrary"),
        progress: total > 0 ? read / total : null,
        detail: novelAt > 0 ? chapterLabel(chapter?.title) : "",
        genres: novel.tags ?? [],
        synopsis: plainSynopsis(novel.description),
        started: novelAt > 0,
        alsoReading: buildAlsoReading(null, novel.id),
        onResume: () => resumeNovel(novel.id),
        onDetails: () => openNovelCard(novel.id),
        moreItems: novelMoreItems(novel),
      };
    }
    if (!local) return null;
    const localProgress = bookProgressByBookId.get(local.id);
    const localRead = localProgress?.progressPercent ?? 0;
    // Without a section or a page, the place itself is already the percentage.
    const localPlaced = Boolean(localProgress?.sectionLabel || localProgress?.pageIndex);
    return {
      id: local.id,
      title: local.title,
      author: local.author ?? "",
      coverSrc: BookAssetResolver.resolveCoverSrc(local),
      eyebrow: localAt <= 0 ? $_("home.inYourLibrary") : localPlaced ? $_("books_percentRead", { values: { percent: `${Math.round(localRead * 100)}%` } }) : "",
      progress: localRead,
      detail: localAt > 0 ? bookPlaceLabel(local) : "",
      genres: local.genres ?? [],
      synopsis: plainSynopsis(local.description),
      started: localAt > 0,
      alsoReading: buildAlsoReading(local.id, null),
      onResume: () => { setActiveBookId(local.id); store.openBookReader(local.id); },
      onDetails: () => { setActiveBookId(local.id); },
      moreItems: bookMoreItems(local),
    };
  });

  const featuredWork = $derived(visualLibrarySection === "books" ? featuredBook : featuredComic);

  const featuredComicId = $derived(featuredComic?.id ?? null);
  $effect(() => {
    if (!libraryRuntimeReady || store.frontPage !== "library" || featuredComicId === null) return;
    // Without the server, the one kept from last time stays.
    void loadSynopsis(continueScope, featuredComicId).catch(() => {});
  });
  const entireLibraryEmpty = $derived(allManga.length === 0 && store.books.length === 0 && novelsLibraryState.entries.length === 0);

  // A library already read at startup never loads its sources here, and the empty page names them.
  $effect(() => {
    if (!libraryRuntimeReady || !entireLibraryEmpty || allSources.length > 0) return;
    void loadSourcesSnapshot()
      .then((sources) => { if (sources.length > 0) allSources = sources; })
      .catch((sourcesError) => { if (!isAbortError(sourcesError)) console.error(sourcesError); });
  });
  const activeShelfLabel = $derived.by(() => {
    if (visualLibrarySection === "books") {
      const category = store.settings.booksCategories.find((item) => item.id === bookActiveCategoryId);
      if (category) return category.name;
      return activeBooksStandardFilter === "saved" ? "" : activeBooksStandardFilter === "downloaded" ? $_("detail_stats_downloaded") : $_("library_collections_finished");
    }
    if (store.libraryFilter === "library") return "";
    if (store.libraryFilter === "downloaded") return $_("detail_stats_downloaded");
    if (store.libraryFilter === "finished") return $_("library_collections_finished");
    return store.categories.find((category) => String(category.id) === store.libraryFilter)?.name ?? "";
  });
  // The sidebar recents keep this wall: they filter it to the works they are about and order it by time.
  // A shelf picked afterwards wins, so the two never stack.
  const openRecent = $derived(libraryRecent.id && !activeShelfLabel ? libraryRecent.id : null);

  $effect(() => {
    if (!libraryRecent.id) return;
    untrack(() => {
      if (activeBooksStandardFilter !== "saved") activeBooksStandardFilter = "saved";
      if (bookActiveCategoryId != null) updateBooksLibraryUi({ activeCategoryId: null });
    });
  });

  const comicsTimeline = $derived.by((): LibraryTimeline | null => {
    if (!openRecent) return null;
    const now = Date.now();
    if (openRecent === "updates") {
      const updates = groupRecentUpdates(
        store.libraryUpdateNotifications.filter((notice) => notice.kind !== "novels" && store.matchesRuntimeProfile(notice)),
        (notice) => (notice.mangaId != null ? createComicLibraryCardId(notice.mangaId) : null),
      );
      return buildLibraryTimeline("updates", genreFilteredComicsManga.flatMap((manga): LibraryRecentCandidate[] => {
        const cardId = createComicLibraryCardId(manga.id);
        const update = updates.get(cardId);
        if (update) return [{ cardId, at: update.at, newCount: update.newCount }];
        // A cleared Activity list, or chapters fetched by another device, still leave new chapters to read.
        if (!comicHasNewChapters(manga, localLastReadByManga.get(manga.id))) return [];
        return [{ cardId, at: mangaLibraryTimes(manga).latestFetchedAt, newCount: manga.unreadCount ?? 0 }];
      }), now);
    }
    const latestByMangaId = new Map<number, HistoryEntry>();
    for (const entry of store.history) {
      const current = latestByMangaId.get(entry.mangaId);
      if (!current || entry.readAt > current.readAt) latestByMangaId.set(entry.mangaId, entry);
    }
    return buildLibraryTimeline("history", genreFilteredComicsManga.flatMap((manga): LibraryRecentCandidate[] => {
      const entry = latestByMangaId.get(manga.id);
      const at = Math.max(entry?.readAt ?? 0, mangaLibraryTimes(manga).lastReadAt);
      return at > 0 ? [{ cardId: createComicLibraryCardId(manga.id), at, place: libraryRecentPlace(entry?.chapterName) }] : [];
    }), now);
  });

  const booksTimeline = $derived.by((): LibraryTimeline | null => {
    if (!openRecent) return null;
    const now = Date.now();
    if (openRecent === "updates") {
      const updates = groupRecentUpdates(
        store.libraryUpdateNotifications.filter((notice) => notice.kind === "novels" && store.matchesRuntimeProfile(notice)),
        (notice) => (notice.novelId ? `novel-card:${notice.novelId}` : null),
      );
      return buildLibraryTimeline("updates", genreFilteredNovelEntries.flatMap((entry): LibraryRecentCandidate[] => {
        const cardId = `novel-card:${entry.id}`;
        const update = updates.get(cardId);
        return update ? [{ cardId, at: update.at, newCount: update.newCount }] : [];
      }), now);
    }
    const books = genreFilteredBooks.flatMap((book): LibraryRecentCandidate[] => {
      const progress = bookProgressByBookId.get(book.id);
      return progress?.lastReadAt
        ? [{ cardId: createBookLibraryCardId(book.id), at: progress.lastReadAt, place: progress.sectionLabel || "" }]
        : [];
    });
    const novels = genreFilteredNovelEntries.flatMap((entry): LibraryRecentCandidate[] => {
      const progress = novelProgressByNovelId.get(entry.id);
      return progress?.updatedAt
        ? [{
            cardId: `novel-card:${entry.id}`,
            at: progress.updatedAt,
            place: libraryRecentPlace(getNovelResumeChapter(novelsLibraryState, entry.id)?.title),
          }]
        : [];
    });
    return buildLibraryTimeline("history", [...books, ...novels], now);
  });

  const wallComicsManga = $derived.by(() => {
    if (!comicsTimeline) return genreFilteredComicsManga;
    const byCardId = new Map(genreFilteredComicsManga.map((manga) => [createComicLibraryCardId(manga.id), manga]));
    return comicsTimeline.entries.flatMap((entry) => byCardId.get(entry.cardId) ?? []);
  });

  // What is open names itself at the right of the tools: the recent and its order, or the shelf and its size.
  const filterChip = $derived.by(() => {
    if (openRecent) {
      return {
        name: $_(openRecent === "updates" ? "activity.tabs.updates" : "activity.tabs.history"),
        detail: libraryRecentOrderLabel(openRecent),
        clear: closeLibraryRecent,
      };
    }
    if (!activeShelfLabel) return null;
    const count = visualLibrarySection === "books" ? genreFilteredBooksTotal : genreFilteredComicsManga.length;
    return {
      name: activeShelfLabel,
      detail: count === 1 ? $_("settings.library.workOne") : $_("settings.library.worksCount", { count }),
      clear: clearActiveShelf,
    };
  });

  const refreshToast = $derived(store.toasts.find((toast) => toast.id === LIBRARY_UPDATE_TOAST_ID));
  const libraryChecking = $derived(manualRefreshInFlight || store.libraryUpdateInFlight);
  const refreshProgressLabel = $derived.by(() => {
    const progress = refreshToast?.progress;
    return libraryChecking && progress?.total
      ? $_("library.refresh.checkingProgress", { current: progress.current ?? 0, total: progress.total })
      : $_("library_toolbar_refresh");
  });

  function clearActiveShelf() {
    if (visualLibrarySection === "books") {
      activeBooksStandardFilter = "saved";
      updateBooksLibraryUi({ activeCategoryId: null });
      return;
    }
    setLibraryFilter("library");
  }

  const comicsByCardId = $derived(new Map(gridManga.map((manga) => [createComicLibraryCardId(manga.id), manga])));
  const booksByCardId = $derived(new Map(store.books.map((book) => [createBookLibraryCardId(book.id), book])));

  const comicsActions = $derived(createComicsLibraryActions({
    openSection: (section) => switchLibrarySection(section),
    selectCollection: (id) => setLibraryFilter(id),
    setSearch: (value) => { comicsSearch = value; },
    setSortMode: (mode) => setTabSort(mode as LibrarySortMode, naturalSortDir(mode)),
    setSortDir: (dir) => setTabSort(tabSortMode, dir),
    setFilter: (value) => setTabStatus(value as LibraryStatusFilter),
    onOpen: (id) => {
      const manga = comicsByCardId.get(id);
      if (manga) openMangaDetail(manga);
    },
  }));

  $effect(() => {
    setSearchNovelLibrarySnapshot(novelsLibraryState.entries, novelsLibraryState.chapters);
  });

  const booksActions = $derived(createBooksLibraryActions({
    openSection: (section) => switchLibrarySection(section),
    selectCollection: (id) => updateBooksLibraryUi({
      activeCategoryId: normalizeBooksCategorySelection(id),
    }),
    selectType: (id) => updateBooksLibraryUi({ typeFilter: id as BooksLibraryUiState["typeFilter"] }),
    setSearch: (value) => updateBooksLibraryUi({ search: value }),
    setSortMode: (mode) => setBookSort(mode as BooksLibrarySortMode, naturalSortDir(mode)),
    setSortDir: (dir) => updateBooksLibraryUi({ sortDir: dir }),
    setFilter: (value) => setBookStatusFilterValue(value as BooksLibraryStatusFilter),
    onOpen: (id) => {
      const book = booksByCardId.get(id);
      if (book) setActiveBookId(book.id);
    },
  }));

  const booksFiltersActive = $derived(
    Boolean(booksSearch.trim()) || bookTypeFilter !== "all" || bookStatusFilter !== "all" || downloadedOnly || Boolean(activeLibraryGenre) || activeBooksStandardFilter !== "saved",
  );
  const comicsFiltersActive = $derived(
    Boolean(comicsSearch.trim()) || tabStatus !== "ALL" || downloadedOnly || Boolean(activeComicSource) || newChaptersOnly || Boolean(activeLibraryGenre),
  );

  function clearBooksFilters() {
    activeLibraryGenre = null;
    downloadedOnly = false;
    activeBooksStandardFilter = "saved";
    if (store.searchContext === "library") setSearchQuery("");
    updateBooksLibraryUi({ activeCategoryId: null, search: "", typeFilter: "all", statusFilter: "all" });
  }

  function clearComicsFilters() {
    activeLibraryGenre = null;
    downloadedOnly = false;
    comicSourceFilter = null;
    newChaptersOnly = false;
    if (store.searchContext === "library") setSearchQuery("");
    comicsSearch = "";
    setTabStatus("ALL");
  }

  async function removeNovelsFromLibrary(novelIds: string[]) {
    const scope = { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
    let state = await loadNovelLibraryState(scope);
    for (const novelId of novelIds) state = removeNovelFromLibraryState(state, novelId);
    novelsLibraryState = await saveNovelLibraryState(state, scope);
  }

  function novelDetailFor(novelId: string) {
    const entry = getNovelLibraryEntry(novelsLibraryState, novelId);
    return entry ? {
      novel: buildNovelDetailRecordFromLibrary(entry, getNovelLibraryChapters(novelsLibraryState, novelId)),
      inLibrary: true,
    } : null;
  }

  function openNovelCard(novelId: string) {
    const detail = novelDetailFor(novelId);
    if (detail) setActiveNovelDetail(detail);
  }

  const FEATURED_DOWNLOAD_COUNT = 5;

  function comicMoreItems(manga: Manga): MenuEntry[] {
    const site = manga.realUrl;
    return [
      { label: $_("detail_download_nextAmount", { count: FEATURED_DOWNLOAD_COUNT }), icon: DownloadSimple, onClick: () => void downloadNextChapters(manga, FEATURED_DOWNLOAD_COUNT) },
      { label: $_("detail_actions_switchSource"), icon: ArrowsLeftRight, onClick: () => void switchComicSource(manga) },
      { separator: true },
      { label: $_("library_share_action"), icon: ShareNetwork, onClick: () => comicsLibraryBody?.shareWork(manga) },
      ...(site ? [{ label: $_("ui_openInBrowser"), icon: ArrowSquareOut, onClick: () => void openWorkSite(site) }] : []),
      { separator: true },
      ...((manga.downloadCount ?? 0) > 0 ? [{ label: $_("ui_deleteAllDownloads"), icon: Trash, danger: true, onClick: () => void deleteAllDownloads(manga) }] : []),
      { label: $_("ui_removeFromLibrary"), icon: X, danger: true, onClick: () => { featuredRemovalManga = manga; } },
    ];
  }

  function novelMoreItems(novel: PersistedNovelLibraryEntry): MenuEntry[] {
    const site = /^https?:\/\//i.test(novel.path) ? novel.path : null;
    // A source that cannot be migrated safely explains why on the novel's own page.
    const canMigrate = !!novel.source.sourceId && !getNovelMigrationBlockerKind(novel.source.sourceId, novelSourceClassification);
    return [
      ...(canMigrate ? [{ label: $_("detail_actions_switchSource"), icon: ArrowsLeftRight, onClick: () => switchNovelSource(novel.id) }] : []),
      { label: $_("library_share_action"), icon: ShareNetwork, onClick: () => booksLibraryBody?.shareWork(`novel-card:${novel.id}`) },
      ...(site ? [{ label: $_("ui_openInBrowser"), icon: ArrowSquareOut, onClick: () => void openWorkSite(site) }] : []),
      { separator: true },
      { label: $_("ui_removeFromLibrary"), icon: X, danger: true, onClick: () => booksLibraryBody?.askRemoval({ books: [], novels: [novel] }) },
    ];
  }

  function bookMoreItems(book: BookEntry): MenuEntry[] {
    return [
      { label: $_("detail_actions_showFile"), icon: FolderOpen, onClick: () => void showBookFile(book) },
      { label: $_("bookToNovel_action"), icon: BookOpenText, onClick: () => openMigrationDialog({ kind: "book", book, progress: bookProgressByBookId.get(book.id) ?? null, coverSrc: BookAssetResolver.resolveCoverSrc(book) }) },
      { label: $_("library_share_action"), icon: ShareNetwork, onClick: () => booksLibraryBody?.shareWork(createBookLibraryCardId(book.id)) },
      { separator: true },
      { label: $_("ui_removeFromLibrary"), icon: X, danger: true, onClick: () => booksLibraryBody?.askRemoval({ books: [book], novels: [] }) },
    ];
  }

  async function openWorkSite(url: string) {
    try {
      await openExternal(url);
    } catch (openError) {
      addToast({ kind: "error", title: translate("ui_couldNotOpenSource"), body: openError instanceof Error ? openError.message : String(openError) });
    }
  }

  async function showBookFile(book: BookEntry) {
    try {
      await revealBookFile(book.assetPath);
    } catch (revealError) {
      addToast({ kind: "error", title: translate("detail_showFileFailed"), body: revealError instanceof Error ? revealError.message : String(revealError) });
    }
  }

  async function comicChaptersInReadingOrder(manga: Manga): Promise<Chapter[]> {
    const data = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: manga.id });
    return [...data.chapters.nodes].sort((left, right) => left.sourceOrder - right.sourceOrder);
  }

  /** The chapter to read next and those after it, skipping the ones already on this computer. */
  async function downloadNextChapters(manga: Manga, count: number) {
    try {
      const chapters = await comicChaptersInReadingOrder(manga);
      const start = resumeChapterInReadingOrder(chapters, latestHistoryEntry(store.history, manga.id)?.chapterId);
      const chapterIds = nextChaptersInReadingOrder(chapters, start, chapters.length)
        .filter((chapter) => !chapter.isDownloaded)
        .slice(0, count)
        .map((chapter) => chapter.id);
      if (!chapterIds.length) {
        addToast({ kind: "info", title: translate("ui_alreadyDownloaded"), body: manga.title });
        return;
      }
      await gql(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds });
      const askedAt = Date.now();
      const started = await gql<{ startDownloader: { downloadStatus: DownloadStatus } }>(START_DOWNLOADER);
      reportDownloadQueue(started.startDownloader.downloadStatus.queue, askedAt);
      addToast({ kind: "download", title: translate("ui_downloadStarted"), body: translate("detail_chapterCount", { count: chapterIds.length }) });
    } catch (downloadError) {
      console.error("Could not download the next chapters from the Library:", downloadError);
      addToast({ kind: "error", title: translate("detail_download_failed"), body: manga.title });
    }
  }

  async function switchComicSource(manga: Manga) {
    try {
      const currentChapters = await comicChaptersInReadingOrder(manga);
      openMigrationDialog({
        kind: "manga",
        manga,
        currentChapters,
        onMigrated: () => {
          cache.clearGroup(CACHE_GROUPS.LIBRARY);
          void loadData();
        },
      });
    } catch (migrateError) {
      console.error("Could not read the chapters to migrate from the Library:", migrateError);
      addToast({ kind: "error", title: translate("library.toasts.openChapterFailed"), body: manga.title });
    }
  }

  function switchNovelSource(novelId: string) {
    const active = novelDetailFor(novelId);
    if (active) openMigrationDialog({ kind: "novel", active, onMigrated: () => bumpContentSetupVersion() });
  }

  async function comicResume(manga: Manga) {
    const recent = latestHistoryEntry(store.history, manga.id);
    const chapters = await comicChaptersInReadingOrder(manga);
    return { chapters, target: resumeChapterInReadingOrder(chapters, recent?.chapterId) };
  }

  async function resumeComic(manga: Manga) {
    try {
      const { chapters, target } = await comicResume(manga);
      if (target) openReader(target, chapters, manga);
      else openMangaDetail(manga);
    } catch (resumeError) {
      console.error("Could not resume comic from the Library:", resumeError);
      addToast({ kind: "error", title: translate("library.toasts.openChapterFailed"), body: manga.title });
    }
  }

  function resumeNovel(novelId: string) {
    const target = getNovelReaderTarget(novelsLibraryState, novelId);
    if (target) setActiveNovelReader(target);
    else openNovelCard(novelId);
  }

  function createCollectionsReorderApi(): LibraryCollectionsReorderApi | null {
    const domain = store.librarySection;
    if (domain !== "comics" && domain !== "books") return null;

    return {
      activeId: dragTabId,
      targetId: dropTargetTabId,
      insertIndex: dragInsertIdx,
      onDragStart: (id, event) => {
        activeDragKind = "tab";
        dragTabId = id;
        event.dataTransfer!.effectAllowed = "move";
        event.dataTransfer!.setData(DT_TAB, id);
        event.dataTransfer!.setData("text/plain", `tab:${id}`);
      },
      onDragOver: (id, index, event) => {
        if (activeDragKind !== "tab") return;
        if (dragTabId === null || dragTabId === id) return;
        event.preventDefault();
        event.dataTransfer!.dropEffect = "move";
        dropTargetTabId = id;
        dragInsertIdx = index;
      },
      onDragLeave: (id) => {
        if (dropTargetTabId === id) {
          dropTargetTabId = null;
        }
      },
      onDrop: async (id, _index, event) => {
        event.preventDefault();
        dropTargetTabId = null;
        dragInsertIdx = null;

        if (activeDragKind !== "tab") return;
        if (dragTabId === null || dragTabId === id) {
          dragTabId = null;
          return;
        }

        const dragId = dragTabId;
        const dropId = id;
        dragTabId = null;
        activeDragKind = null;

        if (domain === "comics") {
          const numericDragId = Number(dragId);
          const numericDropId = Number(dropId);

          const sorted = [...store.categories]
            .filter((category) => category.id !== 0)
            .sort((left, right) => left.order - right.order);

          const fromIdx = sorted.findIndex((category) => category.id === numericDragId);
          const toIdx = sorted.findIndex((category) => category.id === numericDropId);
          if (fromIdx < 0 || toIdx < 0) return;

          const reordered = [...sorted];
          const [moved] = reordered.splice(fromIdx, 1);
          reordered.splice(toIdx, 0, moved);
          const withNewOrder = reordered.map((category, index) => ({ ...category, order: index + 1 }));
          setCategories(store.categories.map((category) => withNewOrder.find((updated) => updated.id === category.id) ?? category));

          try {
            await gql<{ updateCategoryOrder: { categories: Category[] } }>(
              UPDATE_CATEGORY_ORDER,
              { id: numericDragId, position: toIdx + 1 },
            );
          } catch (reorderError) {
            console.error("Tab reorder failed:", reorderError);
            await reloadCategories();
          }
          return;
        }

        const sorted = sortBooksCategories(store.settings.booksCategories);
        const fromIdx = sorted.findIndex((category) => category.id === dragId);
        const toIdx = sorted.findIndex((category) => category.id === dropId);
        if (fromIdx < 0 || toIdx < 0) return;

        const reordered = [...sorted];
        const [moved] = reordered.splice(fromIdx, 1);
        reordered.splice(toIdx, 0, moved);
        updateSettings({
          booksCategories: reordered.map((category, index) => ({
            ...category,
            order: index + 1,
          })),
        });
      },
      onDragEnd: () => {
        activeDragKind = null;
        dragTabId = null;
        dropTargetTabId = null;
        dragInsertIdx = null;
      },
    };
  }

  const collectionsReorderApi = $derived(createCollectionsReorderApi());

  function switchLibrarySection(section: string) {
    if (section !== "comics" && section !== "books") return;
    activeLibraryGenre = null;
    if (section === "books") activeBooksStandardFilter = "saved";
    settledLibrarySection = section;
    setLibrarySection(section);
  }

  function handleSectionChange(section: string) {
    if (visualLibrarySection === section) return;
    switchLibrarySection(section);
  }

  function handleCollectionSelect(id: string) {
    closeLibraryRecent();
    if (visualLibrarySection === "books") {
      const selection = selectBooksCategoryCollection(normalizeBooksCategorySelection(id));
      activeBooksStandardFilter = selection.activeStandardFilter;
      booksActions.selectCollection(id);
    } else {
      comicsActions.selectCollection(id);
    }
  }

  function handleHeroSystemCollectionSelect(id: string) {
    closeLibraryRecent();
    if (visualLibrarySection !== "books") {
      comicsActions.selectCollection(id);
      return;
    }

    const nextFilter =
      id === "books:downloaded"
        ? "downloaded"
        : id === "books:finished"
          ? "finished"
          : "saved";

    const selection = selectBooksStandardCollection(nextFilter);
    activeBooksStandardFilter = selection.activeStandardFilter;
    updateBooksLibraryUi({
      activeCategoryId: selection.activeCategoryId,
      typeFilter: "all",
      statusFilter: "all",
    });
  }

  function handleSearchChange(value: string) {
    if (visualLibrarySection === "books") booksActions.setSearch(value);
    else comicsActions.setSearch(value);
  }

  function handleSortModeChange(mode: string) {
    if (visualLibrarySection === "books") booksActions.setSortMode(mode);
    else comicsActions.setSortMode(mode);
  }

  function handleSortDirToggle() {
    if (visualLibrarySection === "books") toggleBookSortDir();
    else toggleTabSortDir();
  }

  function handleFilterChange(value: string) {
    if (visualLibrarySection === "books") booksActions.setFilter(value);
    else comicsActions.setFilter(value);
  }

  function handleBookTypeChange(id: BooksTypeFilterId) {
    booksActions.selectType(id);
  }

  function handleViewModeChange(mode: LibraryViewMode) {
    updateSettings({ libraryViewMode: mode });
  }

  function handlePreferredColumnsChange(value: LibraryPreferredGridColumns) {
    updateSettings({ libraryPreferredGridColumns: value });
  }

  function handleShowProgressChange(value: boolean) {
    updateSettings({ libraryShowProgress: value });
  }

  function handleShowOutlineChange(value: boolean) {
    updateSettings({ libraryShowCardOutline: value });
  }

  function manualUpdateCategoryIds() {
    return undefined;
  }

  function currentRefreshSelection() {
    return {
      comics: store.librarySection === "comics",
      books: store.librarySection === "books",
    };
  }

  function refreshCategoryInfo(kind: "comics" | "books") {
    if (kind === "comics") {
      const categories = store.categories.filter((category) => category.id !== 0);
      return {
        count: comicsSectionState.counts.library,
        updated: categories.filter((category) => String(category.includeInUpdate).toUpperCase() !== "EXCLUDE").map((category) => category.name),
        skipped: categories.filter((category) => String(category.includeInUpdate).toUpperCase() === "EXCLUDE").map((category) => category.name),
      };
    }
    const categories = store.settings.booksCategories;
    return {
      count: store.books.length + novelsLibraryState.entries.length,
      updated: categories.filter((category) => category.includeInUpdate !== "EXCLUDE").map((category) => category.name),
      skipped: categories.filter((category) => category.includeInUpdate === "EXCLUDE").map((category) => category.name),
    };
  }

  async function openLibraryRefreshDialog() {
    if (store.libraryUpdateInFlight) {
      await clearStaleLibraryUpdateInFlight();
    }
    if (manualRefreshInFlight || store.libraryUpdateInFlight) {
      addToast({
        kind: "info",
        title: translate("ui_libraryUpdateAlreadyRunning"),
        body: translate("ui_epigraphIsAlreadyCheckingYourLibrary"),
        duration: 2400,
      });
      return;
    }
    if (!shouldAskBeforeLibraryRefresh(store.runtimeResolvedLocalProfileId)) {
      void runLibraryRefresh(currentRefreshSelection());
      return;
    }
    refreshDialogOpen = true;
  }

  function handleLibraryRefreshKey(event: KeyboardEvent) {
    if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.key.toLowerCase() !== "r") return;
    if (store.frontPage !== "library" || store.settingsOpen || refreshDialogOpen || error) return;
    if (store.activeChapter || store.activeBookReaderId || store.activeNovelReader) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    if (!event.repeat) void openLibraryRefreshDialog();
  }

  function closeLibraryRefreshDialog() {
    if (manualRefreshInFlight || store.libraryUpdateInFlight || refreshDialogBusy) return;
    refreshDialogOpen = false;
  }

  // `finalStep` is false when the books update follows on the same toast.
  async function refreshComicsLibrary({ finalStep = true, stopSignal }: { finalStep?: boolean; stopSignal?: AbortSignal } = {}) {
    const beforeUpdate = [...store.libraryMangaSnapshot];
    const updateRun = await runSharedLibraryUpdate({
      reason: "manual-library-update",
      categories: manualUpdateCategoryIds(),
      onLiveRefresh: async () => {
        await refreshLibrarySnapshotLive();
      },
    });
    const updatedAt = updateRun.updatedAt;
    updateSettings({ lastLibraryUpdateAt: updatedAt });
    showSharedLibraryUpdateProgress(translate("libraryUpdate.refreshingComics"));
    cache.clearGroup(CACHE_GROUPS.LIBRARY);
    await waitForLibraryLoadIdle();
    await loadData();
    retryMissingCovers();
    if (updateRun.cancelled) {
      finishLibraryUpdateToast({
        kind: "info",
        title: translate("ui_comicsUpdateStopped"),
        body: translate("ui_epigraphKeptTheTitlesThatSuwayomiAlreadyRefreshed"),
        progress: libraryUpdateProgressNumbers(updateRun.jobsInfo),
      });
      return { ...updateRun, issueCount: 0 };
    }
    if (updateRun.changedMangaIds.length > 0) {
      showSharedLibraryUpdateProgress(translate("libraryUpdate.reconciling"));
    }
    const comicsReconcile = await reconcileCurrentLibraryChaptersAfterUpdate(
      beforeUpdate,
      updateRun.changedMangaIds,
      updatedAt,
      updateRun.preloadedChapters,
    );
    const entries = recordComicsUpdateNotifications(comicsReconcile.notifications, updatedAt);
    const reconcileIssues = comicsReconcile.failedIds.map((mangaId) => {
      const manga = store.libraryMangaSnapshot.find((entry) => entry.id === mangaId) ?? beforeUpdate.find((entry) => entry.id === mangaId);
      const sourceName = comicSourceLabel(manga);
      return {
        runId: `comics-reconcile:${updatedAt}`,
        contentKind: "manga" as const,
        title: manga?.title ?? $_("library.hero.mangaFallback", { id: mangaId }),
        itemId: String(mangaId),
        sourceId: String(manga?.source?.id ?? manga?.sourceId ?? "unknown"),
        sourceName,
        extensionName: sourceName,
        message: translate("libraryUpdate.chapterListUnverified"),
        errorType: "unknown" as const,
      };
    });
    const issues = recordLibraryUpdateIssues([...updateRun.issues, ...reconcileIssues], updatedAt);
    // Only a run with something to report leaves a summary in the activity center.
    if (!stopSignal?.aborted) {
      recordLibraryRunResult("comics", issues.length > 0 || entries.length > 0 ? {
        kind: issues.length > 0 ? "info" : "success",
        title: issues.length > 0 ? translate("ui_comicsLibraryRefreshedWithIssues") : translate("ui_newChaptersFound"),
        body: issues.length > 0
          ? translate("libraryUpdate.comicsIssuesBody", { count: affectedWorkCount(issues), sources: new Set(issues.map((issue) => issue.sourceId)).size })
          : translate("libraryUpdate.newChaptersBody", { chapters: entries.reduce((sum, entry) => sum + entry.chapterDelta, 0), titles: entries.length }),
        createdAt: updatedAt,
      } : null);
    }
    const summary = {
      kind: issues.length > 0 ? "info" as const : "success" as const,
      title: issues.length > 0 ? translate("ui_comicsUpdatedWithIssues") : entries.length > 0 ? translate("ui_newChaptersFound") : translate("ui_comicsLibraryUpdated"),
      body: issues.length > 0
        ? translate("libraryUpdate.issuesSeeActivity", { count: affectedWorkCount(issues) })
        : entries.length > 0
          ? translate("libraryUpdate.newChaptersBody", { chapters: entries.reduce((sum, entry) => sum + entry.chapterDelta, 0), titles: entries.length })
          : translate("ui_epigraphRefreshedYourComicsLibrary"),
    };
    // The update's toast carries the result; when books follow, the comics result is its own note.
    // A stop during the reconcile step ends the update here, before the books.
    // Comics that did not update are counted in the notice at the very end, together with the books.
    const progress = libraryUpdateProgressNumbers(updateRun.jobsInfo);
    const newChaptersBody = entries.length > 0
      ? translate("libraryUpdate.newChaptersBody", { chapters: entries.reduce((sum, entry) => sum + entry.chapterDelta, 0), titles: entries.length })
      : undefined;
    if (finalStep && !stopSignal?.aborted && issues.length > 0) finishLibraryUpdateWithIssues(affectedWorkCount(issues), { progress, body: newChaptersBody });
    else if (finalStep || stopSignal?.aborted) finishLibraryUpdateToast({ ...summary, progress });
    else if (issues.length === 0) addToast(summary);
    else if (newChaptersBody) addToast({ kind: "success", title: translate("ui_newChaptersFound"), body: newChaptersBody });
    if (finalStep && !stopSignal?.aborted) void notifyInBackground("library", summary.title, summary.body);
    return { ...updateRun, issueCount: affectedWorkCount(issues) };
  }

  function manualUpdateNovelIds() {
    if (!bookActiveCategoryId) return null;
    return novelsLibraryState.entries
      .filter((entry) => (store.settings.booksCategoryAssignments[entry.id] ?? []).includes(bookActiveCategoryId))
      .map((entry) => entry.id);
  }

  function updateExcludedNovelIds() {
    return Array.from(getBooksUpdateExcludedBookIds(
      store.settings.booksCategories,
      store.settings.booksCategoryAssignments,
    ));
  }

  async function refreshBooksLibrary(options: { categoryNovelIds?: readonly string[] | null; stopSignal?: AbortSignal; comicIssues?: number } = {}) {
    showSharedLibraryUpdateProgress(translate("libraryUpdate.refreshingBooks"));
    const updatedAt = Date.now();
    updateSettings({ lastLibraryUpdateAt: updatedAt });
    const result = await refreshNovelLibraryFromSources({
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    }, {
      categoryNovelIds: options.categoryNovelIds ?? null,
      concurrency: 1,
      downloadNewChapters: store.settings.downloadNewNovelChapters,
      excludedNovelIds: updateExcludedNovelIds(),
      onlyOngoing: store.settings.onlyUpdateOngoingNovels,
      pauseMs: 800,
      onProgress: showNovelLibraryRefreshProgress,
      signal: options.stopSignal,
    });
    novelsLibraryState = result.state;
    const novelNotifications = recordNovelUpdateNotifications(groupRefreshedNovelChaptersForNotifications(result.newChapterEntries), updatedAt);
    const novelIssues = recordLibraryUpdateIssues(result.failures.map((failure) => ({
      runId: `books-update:${updatedAt}`,
      contentKind: "novel" as const,
      title: failure.title,
      itemId: failure.novelId,
      sourceId: failure.sourceId,
      sourceName: failure.sourceName,
      extensionName: failure.sourceName,
      message: libraryUpdateFailureText(failure.error),
      errorType: failure.errorType ?? (failure.error.match(/timeout|timed out|abort/i) ? "timeout" as const
        : failure.error.match(/429|rate.?limit/i) ? "rate-limit" as const
          : failure.error.match(/missing source|source id/i) ? "missing-source" as const
            : "source-error" as const),
      actionUrl: failure.actionUrl,
      retrySourceId: failure.retrySourceId,
      retryKind: failure.retryKind,
      recoveryHint: failure.recoveryHint,
    })), updatedAt);
    const title = result.failed > 0 ? translate("libraryUpdate.booksWarningsTitle") : translate("libraryUpdate.booksUpdatedTitle");
    const body = result.checked > 0
      ? translate("libraryUpdate.booksSummary", {
        updated: result.updated,
        checked: result.checked,
        newChapters: result.newChapters > 0 ? translate("libraryUpdate.booksNewChaptersPart", { count: result.newChapters }) : "",
        failed: result.failed > 0 ? translate("libraryUpdate.failedPart", { count: result.failed }) : "",
      })
      : translate("libraryUpdate.booksNothing");
    if (!result.stopped) {
      recordLibraryRunResult("books", novelNotifications.length > 0 || novelIssues.length > 0 || result.failed > 0 ? {
        kind: result.failed > 0 ? "info" : "success",
        title: novelNotifications.length > 0 ? translate("ui_newNovelChaptersFound") : title,
        body: novelIssues.length > 0
          ? translate("libraryUpdate.issuesSaved", { body, count: novelIssues.length })
          : body,
        createdAt: updatedAt,
      } : null);
    }
    if (result.stopped) {
      finishLibraryUpdateToast({
        kind: "info",
        body: translate("libraryUpdate.stoppedPlain"),
        progress: { current: result.checked, total: result.total, percent: Math.floor((result.checked / result.total) * 100) },
      });
      return;
    }
    const progress = result.total > 0 ? { current: result.checked, total: result.total, percent: 100 } : undefined;
    const issueCount = novelIssues.length + (options.comicIssues ?? 0);
    if (issueCount > 0) finishLibraryUpdateWithIssues(issueCount, { progress });
    else finishLibraryUpdateToast({ kind: result.failed > 0 ? "info" : "success", title, body, progress });
    void notifyInBackground("library", title, body);
  }

  async function runLibraryRefresh(selection: { comics: boolean; books: boolean; dontAskAgain?: boolean }) {
    if (store.libraryUpdateInFlight) {
      await clearStaleLibraryUpdateInFlight();
    }
    if (manualRefreshInFlight || store.libraryUpdateInFlight) {
      addToast({
        kind: "info",
        title: translate("ui_libraryUpdateAlreadyRunning"),
        body: translate("ui_epigraphIsAlreadyCheckingYourLibrary"),
        duration: 2400,
      });
      return;
    }
    if (!selection.comics && !selection.books) return;
    if (selection.dontAskAgain !== undefined) {
      setAskBeforeLibraryRefresh(store.runtimeResolvedLocalProfileId, !selection.dontAskAgain);
    }
    manualRefreshInFlight = true;
    refreshDialogBusy = { comics: selection.comics, books: selection.books };
    setLibraryUpdateInFlight(true);
    const stopSignal = beginLibraryUpdateSession();
    const previousChapterTotal = store.libraryUpdateNotifications.reduce((total, entry) => total + entry.chapterDelta, 0);
    try {
      refreshDialogOpen = false;
      if (selection.comics && selection.books) {
        const comicsRun = await refreshComicsLibrary({ finalStep: false, stopSignal });
        if (comicsRun.cancelled || stopSignal.aborted) return;
        await refreshBooksLibrary({ stopSignal, comicIssues: comicsRun.issueCount });
      } else if (selection.comics) {
        await refreshComicsLibrary({ stopSignal });
      } else {
        await refreshBooksLibrary({ categoryNovelIds: manualUpdateNovelIds(), stopSignal });
      }
    } catch (refreshError) {
      console.error(refreshError);
      finishLibraryUpdateToast({
        kind: "error",
        title: translate("ui_couldNotUpdateLibrary"),
        body: refreshError instanceof Error ? refreshError.message : translate("ui_epigraphCouldNotReachSuwayomi"),
      });
      addSystemNotification({
        kind: "error",
        title: translate("ui_couldNotUpdateLibrary"),
        body: refreshError instanceof Error ? refreshError.message : translate("ui_epigraphCouldNotReachSuwayomi"),
      });
      void notifyInBackground("library", translate("ui_couldNotUpdateLibrary"));
    } finally {
      endLibraryUpdateSession(stopSignal);
      manualRefreshInFlight = false;
      refreshDialogBusy = null;
      setLibraryUpdateInFlight(false);
      const newChapters = Math.max(0, store.libraryUpdateNotifications.reduce((total, entry) => total + entry.chapterDelta, 0) - previousChapterTotal);
      if (!stopSignal.aborted && newChapters > 0) {
        refreshResultLabel = `+${translate("activity.newCount", { count: newChapters })}`;
        if (refreshResultTimer) clearTimeout(refreshResultTimer);
        refreshResultTimer = setTimeout(() => {
          refreshResultLabel = "";
          refreshResultTimer = null;
        }, 2600);
      }
    }
  }

  function bumpCoverRecoveryVersions(mangaIds: Iterable<number>) {
    const next = new Map(coverRecoveryVersions);
    for (const mangaId of mangaIds) {
      next.set(mangaId, (next.get(mangaId) ?? 0) + 1);
    }
    coverRecoveryVersions = next;
  }

  // A library update asks once more for covers whose source is installed; works without an extension
  // have nowhere to come from until it is installed, and off-screen works retry when scrolled to.
  function retryMissingCovers() {
    const scope = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
      coverCacheGeneration: store.libraryCoverCacheGeneration,
    };
    const retriable = allManga.filter((manga) => manga.source && getLibraryCoverProblem(scope, manga));
    if (!retriable.length) return;
    forgetLibraryCoverProblems(scope, retriable);
    requestLibraryCoverRetry(retriable.map((manga) => manga.id));
  }

  function ensureServerAwakeForCovers() {
    return ensureServerAwakeFor("library-covers", {
      serverUrl: store.runtimeServerUrl,
      binary: store.settings.serverBinary,
      updateIntensity: store.settings.libraryUpdateIntensity,
      profileId: store.runtimeResolvedLocalProfileId,
      profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
    });
  }

  // Covers asked for while the server was starting: all of them again, together, once it answers.
  function retryCoversWhenServerAnswers(mangaId: number) {
    const waiting = coversAwaitingServer.size > 0;
    coversAwaitingServer.add(mangaId);
    if (waiting) return;
    void ensureServerAwakeForCovers()
      .catch((wakeError) => {
        console.warn("Could not wake Suwayomi for library covers:", wakeError);
        return false;
      })
      .then((awake) => {
        const mangaIds = [...coversAwaitingServer];
        coversAwaitingServer.clear();
        if (awake) bumpCoverRecoveryVersions(mangaIds);
      });
  }

  function wakeServerForLibraryCovers(mangaId: number, serverOnly = false) {
    if (store.librarySection !== "comics") return;
    if (serverOnly) {
      retryCoversWhenServerAnswers(mangaId);
      return;
    }
    pendingCoverRecoveryIds.add(mangaId);
    if (coverWakeInFlight) return;
    coverWakeInFlight = (async () => {
      if (!await ensureServerAwakeForCovers()) return;
      while (pendingCoverRecoveryIds.size) {
        const mangaIds = [...pendingCoverRecoveryIds];
        pendingCoverRecoveryIds.clear();
        await refreshCoverMetadata(mangaIds);
      }
    })()
      .catch((coverError) => {
        console.warn("Could not wake Suwayomi for library covers:", coverError);
      })
      .finally(() => {
        coverWakeInFlight = null;
      });
  }

  // Restored backups keep thumbnail URLs on hosts the source has since abandoned, so a failed
  // cover refreshes the title's metadata once before retrying. A few at a time, each cover retried as
  // soon as its own title answered: one source that is down must not hold back the others.
  async function refreshCoverMetadata(mangaIds: number[]) {
    const queue = [...mangaIds];
    const worker = async () => {
      for (let mangaId = queue.shift(); mangaId !== undefined; mangaId = queue.shift()) {
        const id = mangaId;
        if (!coverMetadataRefreshedIds.has(id)) {
          coverMetadataRefreshedIds.add(id);
          const manga = allManga.find((entry) => entry.id === id);
          // Without its source installed there is nobody to ask.
          if (manga?.source !== null) {
            const refreshed = await fetchSourceMangaDetails({ id, sourceId: manga?.source?.id }).catch((refreshError) => {
              console.warn("Could not refresh metadata for library cover:", refreshError);
              return null;
            });
            const updated = refreshed?.fetchManga?.manga;
            if (updated) {
              const current = store.libraryMangaSnapshot;
              const index = current.findIndex((entry) => entry.id === id);
              if (index >= 0) {
                const prev = current[index];
                const nextThumb = updated.thumbnailUrl || prev.thumbnailUrl;
                const nextVersion = updated.thumbnailUrlLastFetched ?? prev.thumbnailUrlLastFetched;
                if (nextThumb !== prev.thumbnailUrl || nextVersion !== prev.thumbnailUrlLastFetched) {
                  const next = [...current];
                  next[index] = {
                    ...prev,
                    thumbnailUrl: nextThumb,
                    thumbnailUrlLastFetched: nextVersion,
                  };
                  setLibraryMangaSnapshot(next);
                }
              }
            }
          }
        }
        bumpCoverRecoveryVersions([id]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  }

  async function addToLibrary(manga: Manga) {
    await gql(UPDATE_MANGA, { id: manga.id, inLibrary: true }).catch(console.error);
    setLibraryMangaSnapshot(allManga.map((entry) => (entry.id === manga.id ? { ...entry, inLibrary: true } : entry)));
    cache.clear(CACHE_KEYS.LIBRARY);
  }

  async function removeFromLibrary(manga: Manga, { deleteDownloads = false } = {}) {
    const before = [...store.libraryMangaSnapshot];
    const originalIndex = before.findIndex((entry) => entry.id === manga.id);
    try {
      await gql(UPDATE_MANGA, { id: manga.id, inLibrary: false });
    } catch (removeError) {
      console.error("Could not remove comic from the Library:", removeError);
      addToast({ kind: "error", title: translate("library.toasts.removeTitleFailed"), body: manga.title });
      return;
    }
    setLibraryMangaSnapshot(store.libraryMangaSnapshot.filter((entry) => entry.id !== manga.id));
    cache.clearGroup(CACHE_GROUPS.LIBRARY);
    await reloadCategories();
    if (deleteDownloads) await deleteAllDownloads(manga);
    addToast({
      kind: "success",
      title: translate("ui_removedFromLibrary"),
      body: manga.title,
      duration: 6000,
      undo: true,
      action: {
        label: translate("ui_undo"),
        run: () => {
          void (async () => {
            try {
              await gql(UPDATE_MANGA, { id: manga.id, inLibrary: true });
              const current = store.libraryMangaSnapshot.filter((entry) => entry.id !== manga.id);
              current.splice(Math.max(0, Math.min(originalIndex, current.length)), 0, { ...manga, inLibrary: true });
              setLibraryMangaSnapshot(current);
              cache.clearGroup(CACHE_GROUPS.LIBRARY);
              await reloadCategories();
              addToast({ kind: "info", title: $_("library.hero.restoredTitle", { title: manga.title }), duration: 2200 });
            } catch (undoError) {
              console.error("Could not restore comic to the Library:", undoError);
              addToast({ kind: "error", title: translate("library.toasts.undoRemoveFailed"), body: manga.title });
            }
          })();
        },
      },
    });
  }

  async function bulkRemoveFromLibrary(mangaIds: number[], { deleteDownloads = false } = {}) {
    const ids = Array.from(new Set(mangaIds.filter((id) => Number.isFinite(id))));
    if (!ids.length) return;
    const idSet = new Set(ids);
    const results = await Promise.allSettled(ids.map((id) => gql(UPDATE_MANGA, { id, inLibrary: false })));
    const failedIds = ids.filter((_, index) => results[index]?.status === "rejected");
    const successfulIds = ids.filter((id) => !failedIds.includes(id));
    if (successfulIds.length) {
      const successSet = new Set(successfulIds);
      const removedWithDownloads = allManga.filter((entry) => successSet.has(entry.id) && (entry.downloadCount ?? 0) > 0);
      setLibraryMangaSnapshot(allManga.filter((entry) => !successSet.has(entry.id)));
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
      await reloadCategories();
      if (deleteDownloads) {
        for (const manga of removedWithDownloads) await deleteAllDownloads(manga);
      }
    }
    if (failedIds.length) {
      addToast({
        kind: "error",
        title: translate("ui_couldNotRemoveEveryTitle"),
        body: translate("libraryUpdate.removeSelectedFailed", { failed: failedIds.length, total: idSet.size }),
      });
    }
  }

  async function deleteAllDownloads(manga: Manga) {
    try {
      const data = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: manga.id });
      const ids = data.chapters.nodes.filter((chapter) => chapter.isDownloaded).map((chapter) => chapter.id);
      if (!ids.length) return;
      await gql(DELETE_DOWNLOADED_CHAPTERS, { ids });
      setLibraryMangaSnapshot(allManga.map((entry) => entry.id === manga.id ? { ...entry, downloadCount: 0 } : entry));
      addToast({ kind: "info", title: translate("detail_download_deletedTitle"), body: manga.title });
    } catch (deleteError) {
      console.error(deleteError);
      addToast({
        kind: "error",
        title: translate("detail_download_deleteFailed"),
        body: deleteError instanceof Error ? deleteError.message : String(deleteError),
      });
    }
  }

  async function toggleMangaCategory(manga: Manga, category: Category) {
    const categories = categoriesHaveMangaMembers()
      ? store.categories
      : await hydrateCategoryMembers(false).catch(() => store.categories);
    const currentCategory = categories.find((entry) => entry.id === category.id);
    const inCategory = (currentCategory?.mangas?.nodes ?? []).some((entry) => entry.id === manga.id);
    setCategories(categories.map((entry) => {
      if (entry.id !== category.id || !entry.mangas) return entry;
      const nodes = inCategory
        ? entry.mangas.nodes.filter((node) => node.id !== manga.id)
        : [...entry.mangas.nodes, manga];
      return { ...entry, mangas: { nodes } };
    }));

    try {
      await gql(UPDATE_MANGA_CATEGORIES, {
        mangaId: manga.id,
        addTo: inCategory ? [] : [category.id],
        removeFrom: inCategory ? [category.id] : [],
      });
      await reloadCategories();
    } catch (toggleError) {
      console.error(toggleError);
      await reloadCategories();
    }
  }

  async function bulkToggleMangaCategory(mangaIds: number[], category: Category) {
    const ids = Array.from(new Set(mangaIds.filter((id) => Number.isFinite(id))));
    if (!ids.length) return;
    const categories = categoriesHaveMangaMembers()
      ? store.categories
      : await hydrateCategoryMembers(false).catch(() => store.categories);
    const currentCategory = categories.find((entry) => entry.id === category.id);
    const currentIds = new Set((currentCategory?.mangas?.nodes ?? []).map((entry) => entry.id));
    const addIds = ids.filter((id) => !currentIds.has(id));
    const removeIds = ids.filter((id) => currentIds.has(id));
    const mangaById = new Map(allManga.map((entry) => [entry.id, entry]));

    setCategories(categories.map((entry) => {
      if (entry.id !== category.id || !entry.mangas) return entry;
      const removeSet = new Set(removeIds);
      const nodes = [
        ...entry.mangas.nodes.filter((node) => !removeSet.has(node.id)),
        ...addIds.map((id) => mangaById.get(id)).filter((manga): manga is Manga => Boolean(manga)),
      ];
      return { ...entry, mangas: { nodes } };
    }));

    const mutations = [
      ...addIds.map((mangaId) => gql(UPDATE_MANGA_CATEGORIES, { mangaId, addTo: [category.id], removeFrom: [] })),
      ...removeIds.map((mangaId) => gql(UPDATE_MANGA_CATEGORIES, { mangaId, addTo: [], removeFrom: [category.id] })),
    ];
    const results = await Promise.allSettled(mutations);
    await reloadCategories();
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed) {
      addToast({
        kind: "error",
        title: translate("ui_couldNotUpdateEveryFolderItem"),
        body: translate("libraryUpdate.updateSelectedFailed", { failed, total: ids.length }),
      });
    }
  }

  async function createAndAssign(manga: Manga) {
    const name = prompt("Folder name:");
    if (!name?.trim()) return;

    try {
      const response = await gql<{ createCategory: { category: Category } }>(CREATE_CATEGORY, { name: name.trim() });
      const category = response.createCategory.category;
      await gql(UPDATE_MANGA_CATEGORIES, { mangaId: manga.id, addTo: [category.id], removeFrom: [] });
      await reloadCategories();
    } catch (createError) {
      console.error(createError);
    }
  }

  async function createCategoryOnly() {
    const name = prompt("Folder name:");
    if (!name?.trim()) return;

    try {
      await gql(CREATE_CATEGORY, { name: name.trim() });
      await reloadCategories();
    } catch (createError) {
      console.error(createError);
    }
  }

  onMount(() => {
    const handleHardcoverStateChanged = () => {
      reloadHardcoverTrackingRecords();
    };
    globalThis.addEventListener?.("epigraph-hardcover-state-changed", handleHardcoverStateChanged);

    // The window reads the works that landed by itself, so only what it could not read and changes
    // to categories are left here. A change that was only received has not landed yet.
    let comicLibraryRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let comicLibraryNeedsRead = false;
    let pendingComicLibraryRefresh = false;
    const runComicLibraryRefresh = () => {
      if (isLibraryBackgroundBlocked()) {
        pendingComicLibraryRefresh = true;
        return;
      }
      pendingComicLibraryRefresh = false;
      // Reading the library is expensive: after a reload only the category members are left.
      if (!comicLibraryNeedsRead) {
        void hydrateCategoryMembers(true).catch(console.error);
        return;
      }
      comicLibraryNeedsRead = false;
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
      cache.clear(CACHE_KEYS.CATEGORIES);
      cache.clear(CATEGORY_MEMBERS_CACHE_KEY);
      void loadData();
    };
    const handleLibraryResumeForeground = () => {
      if (!pendingComicLibraryRefresh || isLibraryBackgroundBlocked()) return;
      runComicLibraryRefresh();
    };
    window.addEventListener("focus", handleLibraryResumeForeground, { passive: true });
    document.addEventListener("visibilitychange", handleLibraryResumeForeground);
    const comicLibraryUnlisten = listenSyncdComicLibraryChanged(({ localProfileId, replicated, libraryReloaded, landedWorks }) => {
      if (localProfileId !== normalizeLocalProfileId(store.runtimeResolvedLocalProfileId)) return;
      if (replicated || landedWorks) return;
      if (comicLibraryRefreshTimer) clearTimeout(comicLibraryRefreshTimer);
      comicLibraryNeedsRead ||= !libraryReloaded;
      comicLibraryRefreshTimer = setTimeout(() => {
        comicLibraryRefreshTimer = null;
        runComicLibraryRefresh();
      }, 3000);
    }).catch((listenError) => {
      console.warn("Failed to listen for synced comic library changes:", listenError);
      return null;
    });

    if (store.settings.defaultLibrarySection !== "last-used") {
      setLibrarySection(store.settings.defaultLibrarySection);
    }

    return () => {
      globalThis.removeEventListener?.("epigraph-hardcover-state-changed", handleHardcoverStateChanged);
      window.removeEventListener("focus", handleLibraryResumeForeground);
      document.removeEventListener("visibilitychange", handleLibraryResumeForeground);
      if (comicLibraryRefreshTimer) clearTimeout(comicLibraryRefreshTimer);
      void comicLibraryUnlisten.then((unlisten) => unlisten?.());
      if (libraryLoadRetryTimer) {
        clearTimeout(libraryLoadRetryTimer);
        libraryLoadRetryTimer = null;
      }
      if (categoryLoadRetryTimer) {
        clearTimeout(categoryLoadRetryTimer);
        categoryLoadRetryTimer = null;
      }
    };
  });

  export async function checkAndMarkCompleted(mangaId: number, chapters: Chapter[]) {
    await storeCheckAndMarkCompleted(mangaId, chapters, store.categories, gql, UPDATE_MANGA_CATEGORIES, UPDATE_MANGA);
    await reloadCategories();
  }
</script>

<svelte:window onkeydown={handleLibraryRefreshKey} />

{#if error}
  <div class="load-error">
    <NocturneState
      tone="danger"
      icon="plug"
      eyebrow={$_("library.error.eyebrow")}
      title={$_("library.error.title")}
      body={$_("library.error.body")}
      actions={[{ label: $_("library.error.retry"), kind: "primary", onClick: () => retryCount++ }]}
    />
  </div>
{:else}
      <LibraryShell
        sectionTabs={[]}
    collections={[]}
    toolbar={displaySectionVm.toolbar}
    displaySettings={displaySettings}
    branchesEnabled={false}
    sortDefaultMode={activeSortDefaultMode}
    sortDefaultDir={activeSortDefaultDir}
    filterDefaultValue={activeFilterDefaultValue}
    sortLabel={activeSortLabel}
    filterLabel={activeFilterLabel}
        bookTypeOptions={activeBookTypeOptions}
    collectionsReorderApi={collectionsReorderApi}
    onSectionChange={handleSectionChange}
    onCollectionSelect={handleCollectionSelect}
    onSearchChange={handleSearchChange}
    onSortModeChange={handleSortModeChange}
    onSortDirToggle={handleSortDirToggle}
    onFilterChange={handleFilterChange}
    onBookTypeChange={handleBookTypeChange}
    onViewModeChange={handleViewModeChange}
    onPreferredColumnsChange={handlePreferredColumnsChange}
    onShowProgressChange={handleShowProgressChange}
    onShowOutlineChange={handleShowOutlineChange}
  >
    {#snippet hero()}
      {#if !entireLibraryEmpty}
        {#if featuredWork}
          <div class="library-featured-wrap">
            <LibraryFeaturedHero
              title={featuredWork.title}
              author={featuredWork.author}
              coverSrc={featuredWork.coverSrc}
              eyebrow={featuredWork.eyebrow}
              progress={featuredWork.progress}
              genres={featuredWork.genres}
              synopsis={featuredWork.synopsis}
              detail={featuredWork.detail}
              started={featuredWork.started}
              alsoReading={featuredWork.alsoReading}
              onResume={featuredWork.onResume}
              onDetails={featuredWork.onDetails}
              moreItems={featuredWork.moreItems}
            />
          </div>
        {/if}
        <div class="library-tools-row" class:has-chip={Boolean(filterChip)} class:is-recent={Boolean(openRecent)}>
          <LibraryKindSwitch
            active={visualLibrarySection}
            comicsCount={comicsSectionState.counts.library}
            booksCount={store.books.length + novelsLibraryState.entries.length}
            onSelect={switchLibrarySection}
          />
          {#if filterChip}
            <div class="library-filter-chip">
              <span class="library-filter-chip__name">{filterChip.name}</span>
              <em>{filterChip.detail}</em>
              <button
                type="button"
                aria-label={$_("library.recent.showWholeLibrary")}
                title={$_("library.recent.showWholeLibrary")}
                onclick={filterChip.clear}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          {/if}
          <LibraryToolbar
            toolbar={displaySectionVm.toolbar}
            displaySettings={displaySettings}
            sortDefaultMode={activeSortDefaultMode}
            sortDefaultDir={activeSortDefaultDir}
            filterDefaultValue={activeFilterDefaultValue}
            bookTypeOptions={activeBookTypeOptions}
            sortLabel={activeSortLabel}
            filterLabel={activeFilterLabel}
            filterShownCount={visualLibrarySection === "books" ? genreFilteredBooksTotal : genreFilteredComicsManga.length}
            {downloadedOnly}
            onDownloadedOnlyChange={(value) => { downloadedOnly = value; }}
            sourceOptions={visualLibrarySection === "comics" ? comicSourceChoices : []}
            sourceValue={activeComicSource}
            onSourceChange={(value) => { comicSourceFilter = value; }}
            {newChaptersOnly}
            onNewChaptersOnlyChange={visualLibrarySection === "comics" ? (value) => { newChaptersOnly = value; } : undefined}
            onFilterReset={visualLibrarySection === "books" ? (booksFiltersActive ? clearBooksFilters : undefined) : comicsFiltersActive ? clearComicsFilters : undefined}
            filterActive={visualLibrarySection === "books" ? booksFiltersActive : comicsFiltersActive}
            onSearchChange={handleSearchChange}
            onSortModeChange={handleSortModeChange}
            onSortDirToggle={handleSortDirToggle}
            onFilterChange={handleFilterChange}
            onBookTypeChange={handleBookTypeChange}
            onViewModeChange={handleViewModeChange}
            onPreferredColumnsChange={handlePreferredColumnsChange}
            onShowProgressChange={handleShowProgressChange}
            onShowOutlineChange={handleShowOutlineChange}
            onRefresh={openLibraryRefreshDialog}
            onStopRefresh={() => void stopSharedLibraryUpdate()}
            onImport={visualLibrarySection === "books" && localizedBooksSectionVm.dragDropEnabled
              ? () => void booksLibraryBody?.pickBooksToImport()
              : undefined}
            importLabel={$_("library.addFiles")}
            refreshPending={libraryChecking}
            refreshLabel={libraryChecking ? refreshProgressLabel : refreshResultLabel || $_("library_toolbar_refresh")}
            refreshPhase={libraryChecking ? "checking" : refreshResultLabel ? "result" : "idle"}
            refreshOutcome={Boolean(refreshResultLabel)}
            showSearch={false}
          />
        </div>
      {/if}
    {/snippet}
    <div
      class="library-section-panel"
      class:is-active={visualLibrarySection === "books"}
      class:is-library-empty={entireLibraryEmpty}
      bind:this={sectionPanels.books}
      aria-hidden={entireLibraryEmpty || visualLibrarySection !== "books"}
    >
      <BooksLibraryBody
        bind:this={booksLibraryBody}
        vm={localizedBooksSectionVm}
        active={store.frontPage === "library" && visualLibrarySection === "books"}
        books={genreFilteredBooks}
        totalBooks={genreFilteredBooksTotal}
        timeline={booksTimeline}
        cardOrder={booksWallOrder}
        viewKey={booksBodyViewKey}
        viewMode={displaySettings.viewMode}
        preferredColumns={displaySettings.preferredColumns}
        showProgress={displaySettings.showProgress}
        showOutline={displaySettings.showOutline}
        novelEntries={genreFilteredNovelEntries}
        novelCardContext={novelsShelf.cardContext}
        onOpenNovel={openNovelCard}
        onRemoveNovels={removeNovelsFromLibrary}
        filtersActive={booksFiltersActive}
        onClearFilters={clearBooksFilters}
      />
    </div>

    <div
      class="library-section-panel"
      class:is-active={visualLibrarySection === "comics"}
      class:is-library-empty={entireLibraryEmpty}
      bind:this={sectionPanels.comics}
      aria-hidden={entireLibraryEmpty || visualLibrarySection !== "comics"}
    >
      <ComicsLibraryBody
        bind:this={comicsLibraryBody}
        vm={localizedComicsSectionVm}
        active={store.frontPage === "library" && visualLibrarySection === "comics"}
        mangas={wallComicsManga}
        timeline={comicsTimeline}
        categories={comicsSectionState?.visibleCategories ?? []}
        categoryMangaMap={comicsSectionState?.categoryMangaMap ?? new Map()}
        trackedCompletedIds={trackedCompletedIds}
        trackedChapterTotalsByMangaId={trackedChapterTotalsByMangaId}
        sources={allSources}
        renderLimit={store.settings.renderLimit ?? 48}
        viewKey={comicsViewKey}
        viewMode={displaySettings.viewMode}
        preferredColumns={displaySettings.preferredColumns}
        showProgress={displaySettings.showProgress}
        showOutline={displaySettings.showOutline}
        onRemoveFromLibrary={removeFromLibrary}
        onAddToLibrary={addToLibrary}
        onDeleteAllDownloads={deleteAllDownloads}
        onToggleCategory={toggleMangaCategory}
        onBulkRemoveFromLibrary={bulkRemoveFromLibrary}
        onBulkToggleCategory={bulkToggleMangaCategory}
        onCreateAndAssign={createAndAssign}
        onCreateCategory={createCategoryOnly}
        onCoverErrorDetected={wakeServerForLibraryCovers}
        coverRecoveryVersions={coverRecoveryVersions}
        coverCacheGeneration={store.libraryCoverCacheGeneration}
        filtersActive={comicsFiltersActive}
        onClearFilters={clearComicsFilters}
      />
    </div>
    {#if entireLibraryEmpty}
      <section class="library-full-empty" aria-label={$_("library_empty")}>
        <LibraryKindSwitch
          active={visualLibrarySection}
          comicsCount={0}
          booksCount={0}
          onSelect={switchLibrarySection}
        />
        <LibraryEmptyState
          sources={allSources.filter((source) => source.id !== "0" && !shouldHideSource(source, store.settings))}
          onBrowse={() => openSearchSources("browse")}
          onChooseFiles={() => void booksLibraryBody?.pickBooksToImport()}
          onRestore={() => openSettingsAt("storage")}
          onPair={() => openSettingsAt("sync-pair")}
        />
      </section>
    {/if}
  </LibraryShell>
  {#if refreshDialogOpen}
    <LibraryRefreshModal
      section={visualLibrarySection}
      busy={manualRefreshInFlight || store.libraryUpdateInFlight || refreshDialogBusy !== null}
      comics={refreshCategoryInfo("comics")}
      books={refreshCategoryInfo("books")}
      onRun={(selection) => void runLibraryRefresh(selection)}
      onOpenSettings={() => {
        closeLibraryRefreshDialog();
        openSettingsAt("library");
      }}
      onClose={closeLibraryRefreshDialog}
    />
  {/if}
  {#if featuredRemovalManga}
    <LibraryConfirmRemovalModal
      works={[{ title: featuredRemovalManga.title, coverSrc: featuredCoverSrc(featuredRemovalManga) }]}
      downloadedChapters={featuredRemovalManga.downloadCount ?? 0}
      onConfirm={(options) => {
        const manga = featuredRemovalManga;
        featuredRemovalManga = null;
        if (manga) void removeFromLibrary(manga, options);
      }}
      onClose={() => (featuredRemovalManga = null)}
    />
  {/if}
{/if}

<style>
  .library-section-panel {
    position: absolute;
    inset: calc(12px * var(--component-library-scale)) 0 0;
    z-index: var(--component-library-panel-hidden-z-index);
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    overflow: hidden;
    /* Keeps the hidden section's rendering state but skips its style, layout and paint work. */
    content-visibility: hidden;
  }

  .library-section-panel.is-library-empty { display: none; }

  .library-featured-wrap {
    position: relative;
    z-index: var(--component-library-header-z-index);
    padding-top: var(--library-hero-padding-top, 14px);
  }

  .library-tools-row {
    position: relative;
    z-index: var(--component-library-header-z-index);
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px 28px;
    min-width: 0;
    /* Keep the breathing space above the scroll pane so scrolled cards clip cleanly below the bar,
       with the same room as at scroll top (16px here + 4px inside the scroll pane = 20px). */
    padding: 16px var(--library-shell-padding-x, 40px) 16px;
  }

  .library-tools-row :global(.toolbar--actions-only) {
    flex: 1 1 max-content;
    max-width: 100%;
  }

  .library-featured-wrap + .library-tools-row {
    padding-top: 40px;
  }

  .library-tools-row.has-chip :global(.toolbar--actions-only) {
    flex: 0 1 auto;
    width: auto;
  }

  .library-tools-row.is-recent :global(.sort-panel-wrap) {
    display: none;
  }

  /* What is open, named beside the tools; × goes back to the whole library. */
  .library-filter-chip {
    display: flex;
    align-items: center;
    align-self: center;
    flex: 0 1 auto;
    gap: 8px;
    min-width: 0;
    margin-left: auto;
    margin-right: -18px;
    color: var(--ep-ink-1);
    font: 500 12.5px/18px var(--ep-font-ui);
    white-space: nowrap;
  }

  .library-filter-chip__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .library-filter-chip em {
    color: var(--ep-ink-3);
    font-size: 12px;
    font-style: normal;
    font-weight: 400;
  }

  .library-filter-chip button {
    display: grid;
    flex: none;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    color: var(--ep-ink-3);
    background: transparent;
    transition: background-color 0.15s, color 0.15s;
  }

  .library-filter-chip button:hover {
    color: var(--ep-ink-1);
  }

  .library-filter-chip button:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
  }

  .library-full-empty {
    position: absolute;
    z-index: var(--component-library-panel-z-index);
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: clamp(28px, 4.5vh, 56px);
    min-height: 0;
    overflow: auto;
    padding: 40px var(--library-shell-padding-x, 40px) clamp(28px, 4.5vh, 56px);
    container: library / inline-size;
    background: var(--ep-canvas-glow), var(--ep-bg-canvas);
  }

  .library-full-empty > :global(.kind) { flex: none; }
  /* The switch, the title, the ways and the covers share the height as one column (library-empty.html). */
  .library-full-empty > :global(.empty-library) { display: contents; }

  /* A section being left stays drawn above the next one while it fades out (fadeOutView). */
  .library-section-panel:global([data-leaving]):not(.is-active) {
    z-index: calc(var(--component-library-panel-z-index) + 1);
    visibility: visible;
    content-visibility: visible;
  }

  .library-section-panel.is-active {
    position: relative;
    inset: auto;
    z-index: var(--component-library-panel-z-index);
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    overflow: visible;
    content-visibility: visible;
  }

  .library-section-panel.is-active:has(> :global([data-library-share])) {
    z-index: calc(var(--component-library-header-z-index) + 1);
  }

  @container canvas (width < 620px) {
    .library-tools-row :global(.toolbar--actions-only) { flex-basis: 100%; justify-content: flex-start; }
  }

  .load-error {
    padding: 32px 28px;
  }

</style>
