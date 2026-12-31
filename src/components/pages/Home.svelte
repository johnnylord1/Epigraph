<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { ArrowsClockwise, Check, X } from "phosphor-svelte";
  import { _, appliedAppLanguage, translate } from "../../lib/i18n/runtime";
  import { formatRelativeTime } from "../../lib/i18n/format";
  import { dateFormatter, numberFormatter } from "../../lib/i18n/intlCache";
  import { gql, LIBRARY_GQL_TIMEOUT_MS } from "../../lib/client";
  import { readLibraryWorks } from "../../lib/library/readLibrary";
  import {
    GET_CATEGORIES_SUMMARY,
    GET_CHAPTERS,
    GET_DOWNLOAD_STATUS,
    GET_EXTENSIONS,
    GET_LIBRARY_TRACKING_SUMMARY,
    GET_SOURCES,
    GET_TRACKERS,
  } from "../../lib/queries";
  import { cache, CACHE_GROUPS, CACHE_KEYS, DEFAULT_TTL_MS } from "../../lib/cache";
  import {
    buildCompletedLibraryIds,
    collectTrackedChapterTotalsByMangaId,
    collectTrackedCompletedMangaIds,
    collectTrackedMangaIds,
    type TrackerCompletionTracker,
  } from "../../lib/library/completion";
  import { comicSourceName } from "../../lib/library/comicFilters";
  import { chapterLabel } from "../../lib/library/chapterLabel";
  import { continueName, keepContinueNames } from "../../lib/library/continueNames.svelte";
  import { loadSynopsis, plainSynopsis, synopsisOf } from "../../lib/library/synopses.svelte";
  import { resumeChapterInReadingOrder } from "../../lib/library/resumeChapter";
  import { prepareResumeSoon } from "../../lib/reader/chapterReadahead";
  import { isCompletedCategory, keepKnownCategoryMembers, normalizeCategories } from "../../lib/library/categories";
  import { dedupeSources, preferredSourceLanguage, shouldHideSource } from "../../lib/util";
  import { sameData } from "../../lib/sameData";
  import { presentBook } from "../../lib/books/presentation";
  import { isBookFinished, isBookInProgress } from "../../lib/books/progress";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import {
    cacheLibraryCoverFromServer,
    findUncachedLibraryCovers,
    getLibraryCoverProblem,
    getSessionLibraryCoverUrl,
    libraryCoverCacheKey,
    wasLibraryCoverMissingAtLaunch,
  } from "../../lib/library/coverCache";
  import { fetchSyncedComicHistory } from "../../lib/history/syncedComicHistory";
  import { summarizeReadingWeek } from "../../lib/history/week";
  import { summarizeArchive } from "../../lib/history/archive";
  import {
    buildNovelDetailRecordFromLibrary,
    getNovelLibraryChapters,
    getNovelReaderTarget,
    getNovelResumeChapter,
    getNovelReadingHistory,
    loadNovelLibraryState,
    type NovelReadingHistoryItem,
  } from "../../lib/novels/libraryState";
  import type { PersistedNovelLibraryState } from "../../lib/novels/domain";
  import { loadNovelRepositoryState } from "../../lib/novels/repositoryState";
  import { novelRestoreRuntimeState } from "../../lib/backup/novelsRestoreProvisioning";
  import {
    loadNativeTrackedTitleKeys,
    loadTrackingProviderInventory,
    TRACKING_PROVIDER_STATE_EVENTS,
  } from "../../lib/tracking/providerInventory";
  import { SERVER_READY_EVENT } from "../../lib/serverLifecycle";
  import {
    store,
    mergeSyncedHistory,
    openBookReader,
    openMangaDetail,
    openReader,
    openSearchSources,
    setActiveBookId,
    setActiveDownloads,
    setActiveNovelDetail,
    setActiveNovelReader,
    setCategories,
    setLibraryFilter,
    setLibraryMangaSnapshot,
    setLibrarySection,
    setNavPage,
    setRuntimeSettingsTab,
    setSettingsOpen,
    updateSettings,
    LIBRARY_UPDATE_TOAST_ID,
  } from "../../store/state.svelte";
  import { extensionUpdates, knownSources } from "../../lib/ui/navActivity.svelte";
  import type { HistoryEntry, LibrarySortDir, LibrarySortMode } from "../../store/state.svelte";
  import type { BookEntry, BookProgress } from "../../lib/books/types";
  import type { Category, Chapter, DownloadStatus, Extension, Manga, Source, Tracker } from "../../lib/types";
  import Cover from "../ui/Cover.svelte";
  import CoverLight from "../ui/CoverLight.svelte";
  import ContinueRibbon from "../ui/ContinueRibbon.svelte";
  import WorkAbout from "../ui/WorkAbout.svelte";
  import { peekCoverHue, resolveCoverHue } from "../../lib/ui/coverHue";

  interface Props {
    onCheckUpdates?: () => void;
    onStopUpdates?: () => void;
  }

  let { onCheckUpdates, onStopUpdates }: Props = $props();

  function formatReadTime(mins: number): string {
    if (mins < 1) return "0m";
    if (mins < 60) return `${Math.round(mins)}m`;
    const h = Math.floor(mins / 60);
    const r = Math.round(mins % 60);
    if (h < 24) return r === 0 ? `${h}h` : `${h}h ${r}m`;
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return rh === 0 ? `${d}d` : `${d}d ${rh}h`;
  }

  let trackedCompletedIds = $state.raw<Set<number>>(new Set());
  let trackedMangaIds = $state.raw<Set<number>>(new Set());
  let trackedChapterTotalsByMangaId = $state.raw<Map<number, number>>(new Map());
  let homeSources = $state.raw<Source[]>([]);
  let homeTrackers = $state.raw<Tracker[]>([]);
  let homeExtensions = $state.raw<Extension[]>([]);
  let trackingProviderVersion = $state(0);
  let novelLibraryState = $state.raw<PersistedNovelLibraryState | null>(null);
  let novelSourceCount = $state(0);
  /** The server gave this Home its library, so it can be asked for more. */
  let libraryAnswered = $state(false);
  let loadLibraryRequest: Promise<void> | null = null;
  let loadHomeMetaRequest: Promise<void> | null = null;
  let appliedLibrary: { mangas: unknown; snapshot: unknown; trackingSummary: unknown } | null = null;
  let componentActive = true;
  let pendingLibraryReload = false;
  let pendingHomeMetaReload = false;
  let scheduledHomeMetaLoad: number | null = null;

  function isHomeForeground(): boolean {
    if (store.frontPage !== "home") return false;
    if (typeof document !== "undefined" && document.hidden) return false;
    // When the user is reading in a detached reader window, yield background Home refetches until focus returns.
    if (store.openDetachedReaderCount > 0 && typeof document !== "undefined" && !document.hasFocus()) return false;
    return true;
  }

  function requestHomeLibraryReload() {
    if (isHomeForeground()) {
      pendingLibraryReload = false;
      void loadLibrary();
    } else {
      pendingLibraryReload = true;
    }
  }

  function requestHomeMetaReload() {
    if (isHomeForeground()) {
      pendingHomeMetaReload = false;
      void loadHomeMeta();
    } else {
      pendingHomeMetaReload = true;
    }
  }

  function loadSyncedComicHistory() {
    if (store.runtimeServerUrl) {
      void fetchSyncedComicHistory().then(mergeSyncedHistory).catch(() => {});
    }
  }

  function flushPendingHomeReloads() {
    if (!isHomeForeground()) return;
    if (pendingLibraryReload) {
      pendingLibraryReload = false;
      void loadLibrary();
      loadSyncedComicHistory();
    }
    if (pendingHomeMetaReload) {
      pendingHomeMetaReload = false;
      scheduleHomeMetaLoad();
    }
  }
  const libraryManga = $derived(store.libraryMangaSnapshot);
  const mangaById = $derived(new Map(libraryManga.map((m) => [m.id, m] as const)));
  const libraryBooks = $derived(store.books);
  const bookProgressById = $derived(new Map(store.bookProgress.map((p) => [p.bookId, p] as const)));
  const homeCoverScope = $derived({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
    coverCacheGeneration: store.libraryCoverCacheGeneration,
  });
  let homeCachedCovers = $state(new Map<string, string>());
  /** Covers asked for while the server was still starting are asked for again once it answers. */
  let homeCoverServerStarts = $state(0);

  function resolveHomeMangaCover(manga: Manga | undefined, fallbackThumb = ""): string {
    void store.libraryCoverRetry.version;
    if (manga) {
      const key = libraryCoverCacheKey(homeCoverScope, manga);
      const cached = homeCachedCovers.get(key) ?? getSessionLibraryCoverUrl(homeCoverScope, manga);
      if (cached) return cached;
      if (wasLibraryCoverMissingAtLaunch(homeCoverScope, manga)) return "";
      return resolveMangaCoverUrl(
        fallbackThumb
          ? { thumbnailUrl: fallbackThumb, thumbnailUrlLastFetched: manga.thumbnailUrlLastFetched }
          : manga,
        {
          context: "home",
          persistence: "persistent",
          cacheGeneration: store.libraryCoverCacheGeneration,
        },
      );
    }
    return fallbackThumb
      ? resolveMangaCoverUrl(fallbackThumb, {
          context: "home",
          persistence: "persistent",
          cacheGeneration: store.libraryCoverCacheGeneration,
        })
      : "";
  }

  onMount(() => {
    const handleServerReady = () => {
      homeCoverServerStarts += 1;
      if (isHomeForeground()) {
        pendingLibraryReload = false;
        pendingHomeMetaReload = false;
        void loadLibrary();
        loadSyncedComicHistory();
        scheduleHomeMetaLoad();
      } else {
        pendingLibraryReload = true;
        pendingHomeMetaReload = true;
      }
    };
    const handleResumeForeground = () => {
      flushPendingHomeReloads();
    };
    window.addEventListener(SERVER_READY_EVENT, handleServerReady);
    window.addEventListener("focus", handleResumeForeground, { passive: true });
    document.addEventListener("visibilitychange", handleResumeForeground);
    const unsubLibrary = cache.subscribe(CACHE_KEYS.LIBRARY, () => requestHomeLibraryReload());
    const unsubTracking = cache.subscribe(CACHE_KEYS.LIBRARY_TRACKING_SUMMARY, () => requestHomeLibraryReload());
    const unsubSources = cache.subscribe(CACHE_KEYS.SOURCES, () => requestHomeMetaReload());
    const unsubTrackers = cache.subscribe(CACHE_KEYS.TRACKERS, () => requestHomeMetaReload());
    const onTrackingChanged = () => { trackingProviderVersion += 1; };
    for (const eventName of TRACKING_PROVIDER_STATE_EVENTS) {
      window.addEventListener(eventName, onTrackingChanged);
    }
    return () => {
      componentActive = false;
      cancelScheduledHomeMetaLoad();
      window.removeEventListener(SERVER_READY_EVENT, handleServerReady);
      window.removeEventListener("focus", handleResumeForeground);
      document.removeEventListener("visibilitychange", handleResumeForeground);
      unsubLibrary();
      unsubTracking();
      unsubSources();
      unsubTrackers();
      for (const eventName of TRACKING_PROVIDER_STATE_EVENTS) {
        window.removeEventListener(eventName, onTrackingChanged);
      }
    };
  });

  $effect(() => {
    if (store.frontPage !== "home") return;
    store.contentSetupVersion;
    store.runtimeServerUrl;
    untrack(() => {
      if (!isHomeForeground()) {
        pendingLibraryReload = true;
        pendingHomeMetaReload = true;
        return;
      }
      pendingLibraryReload = false;
      pendingHomeMetaReload = false;
      void loadLibrary();
      // Continue reading also covers chapters read on paired devices.
      loadSyncedComicHistory();
      scheduleHomeMetaLoad();
    });
  });

  // Reading changes progress and history. Home refreshes once it is in front again, not behind the reader.
  let refreshedReaderSession = 0;
  $effect(() => {
    const sessionId = store.readerSessionId;
    if (store.frontPage !== "home" || sessionId === refreshedReaderSession) return;
    refreshedReaderSession = sessionId;
    cache.clear(CACHE_KEYS.LIBRARY);
    void loadLibrary();
  });

  $effect(() => {
    const scope = { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
    store.contentSetupVersion;
    if (store.activeNovelReader) return;
    void loadNovelLibraryState(scope).then((state) => { novelLibraryState = state; }).catch(() => {});
    void loadNovelRepositoryState(scope)
      .then((state) => { novelSourceCount = novelRestoreRuntimeState(state).installedPluginIds.length; })
      .catch(() => { novelSourceCount = 0; });
  });

  function cancelScheduledHomeMetaLoad() {
    if (scheduledHomeMetaLoad === null) return;
    const idleWindow = window as Window & { cancelIdleCallback?: (handle: number) => void };
    if (idleWindow.cancelIdleCallback) idleWindow.cancelIdleCallback(scheduledHomeMetaLoad);
    else window.clearTimeout(scheduledHomeMetaLoad);
    scheduledHomeMetaLoad = null;
  }

  function scheduleHomeMetaLoad() {
    if (loadHomeMetaRequest || scheduledHomeMetaLoad !== null || store.frontPage !== "home") return;
    const run = () => {
      scheduledHomeMetaLoad = null;
      void loadHomeMeta();
    };
    const idleWindow = window as Window & { requestIdleCallback?: (cb: IdleRequestCallback, opts?: IdleRequestOptions) => number };
    if (idleWindow.requestIdleCallback) scheduledHomeMetaLoad = idleWindow.requestIdleCallback(run, { timeout: 1200 });
    else scheduledHomeMetaLoad = window.setTimeout(run, 120);
  }

  function loadHomeMeta() {
    if (loadHomeMetaRequest) return loadHomeMetaRequest;
    cancelScheduledHomeMetaLoad();
    loadHomeMetaRequest = Promise.all([
      cache.get(
        CACHE_KEYS.SOURCES,
        () => gql<{ sources: { nodes: Source[] } }>(GET_SOURCES).then((d) => d.sources.nodes),
        DEFAULT_TTL_MS,
        CACHE_GROUPS.SOURCES,
      ).catch(() => []),
      cache.get(
        "home_extensions",
        () => gql<{ extensions: { nodes: Extension[] } }>(GET_EXTENSIONS).then((d) => d.extensions.nodes),
        DEFAULT_TTL_MS,
        CACHE_GROUPS.SOURCES,
      ).catch(() => []),
      cache.get(
        CACHE_KEYS.TRACKERS,
        () => gql<{ trackers: { nodes: Tracker[] } }>(GET_TRACKERS).then((d) => d.trackers.nodes),
        DEFAULT_TTL_MS,
      ).catch(() => []),
      gql<{ downloadStatus: DownloadStatus }>(GET_DOWNLOAD_STATUS)
        .then((d) => d.downloadStatus?.queue ?? [])
        .catch(() => []),
    ])
      .then(([sources, extensions, trackers, queue]) => {
        if (!componentActive) return;
        homeSources = sources.filter((source) => !shouldHideSource(source, store.settings));
        knownSources.list = sources;
        homeExtensions = extensions;
        extensionUpdates.count = extensions.filter((extension) => extension.hasUpdate).length;
        homeTrackers = trackers;
        if (store.activeDownloads.length === 0 && queue.length > 0) {
          setActiveDownloads(queue.map((item) => ({
            chapterId: item.chapter.id,
            mangaId: item.chapter.mangaId,
            progress: item.progress,
            state: item.state,
          })));
        }
      })
      .finally(() => { loadHomeMetaRequest = null; });
    return loadHomeMetaRequest;
  }

  function loadLibrary() {
    if (loadLibraryRequest) return loadLibraryRequest;
    const libraryP = cache.get(
      CACHE_KEYS.LIBRARY,
      () => readLibraryWorks(),
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    );
    const categoriesP = cache.get(
      CACHE_KEYS.CATEGORIES,
      () => gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_SUMMARY, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS).then((d) => normalizeCategories(d.categories.nodes)),
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    ).catch(() => store.categories);
    const trackingSummaryP = cache.get(
      CACHE_KEYS.LIBRARY_TRACKING_SUMMARY,
      () => gql<{ trackers: { nodes: TrackerCompletionTracker[] } }>(GET_LIBRARY_TRACKING_SUMMARY, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS).then((d) => d.trackers.nodes),
      DEFAULT_TTL_MS,
      CACHE_GROUPS.LIBRARY,
    ).catch(() => []);

    let appliedMangas: Manga[] | null = null;
    loadLibraryRequest = libraryP
      .then((mangas) => {
        if (!componentActive) return;
        if (!appliedLibrary || appliedLibrary.mangas !== mangas || appliedLibrary.snapshot !== store.libraryMangaSnapshot) {
          const prevCount = new Map(store.libraryMangaSnapshot.map((m) => [m.id, m.chapterCount]));
          const nextMangas = mangas.map((m: any) => ({
            ...m,
            chapterCount: m.chapters?.totalCount ?? m.chapterCount ?? prevCount.get(m.id) ?? 0,
          }));
          if (!sameData(store.libraryMangaSnapshot, nextMangas)) {
            setLibraryMangaSnapshot(nextMangas);
          }
        }
        appliedMangas = mangas;
        libraryAnswered = true;
        return Promise.all([categoriesP, trackingSummaryP] as const);
      })
      .then((rest) => {
        if (!componentActive || !rest || !appliedMangas) return;
        const [categories, trackingSummary] = rest;
        const nextCategories = keepKnownCategoryMembers(normalizeCategories(categories), store.categories);
        if (!sameData(store.categories, nextCategories)) {
          setCategories(nextCategories);
        }
        if (appliedLibrary?.trackingSummary !== trackingSummary) {
          trackedCompletedIds = collectTrackedCompletedMangaIds(trackingSummary);
          trackedMangaIds = collectTrackedMangaIds(trackingSummary);
          trackedChapterTotalsByMangaId = collectTrackedChapterTotalsByMangaId(trackingSummary);
        }
        appliedLibrary = { mangas: appliedMangas, snapshot: store.libraryMangaSnapshot, trackingSummary };
        scheduleHomeMetaLoad();
      })
      .catch(() => {})
      .finally(() => { loadLibraryRequest = null; });
    return loadLibraryRequest;
  }

  // ── Header greeting & date ──
  const formattedDate = $derived.by(() => {
    const locale = appliedAppLanguage() || undefined;
    try {
      const raw = dateFormatter(locale, { weekday: "long", month: "long", day: "numeric" }).format(new Date());
      return raw.charAt(0).toUpperCase() + raw.slice(1);
    } catch {
      return new Date().toDateString();
    }
  });

  const greetingLine = $derived.by(() => {
    const hour = new Date().getHours();
    if (hour < 12) return $_("home_greeting_morning");
    if (hour < 18) return $_("home_greeting_afternoon");
    return $_("home_greeting_evening");
  });

  const unreadChapterTotal = $derived(
    libraryManga.reduce((sum, manga) => sum + Math.max(0, manga.unreadCount ?? 0), 0),
  );
  const unreadSeriesCount = $derived(
    libraryManga.filter((manga) => (manga.unreadCount ?? 0) > 0).length,
  );

  const updateNotifications = $derived(
    (store.libraryUpdateNotifications ?? []).filter((entry) => store.matchesRuntimeProfile(entry)),
  );
  const isCheckingUpdates = $derived(Boolean(store.libraryUpdateInFlight));
  // The run's result takes the link's place for a moment ("Checked just now"), then the link comes back.
  let justChecked = $state(false);
  let wasCheckingUpdates = false;
  $effect(() => {
    if (isCheckingUpdates) {
      wasCheckingUpdates = true;
      justChecked = false;
      return;
    }
    if (!wasCheckingUpdates) return;
    wasCheckingUpdates = false;
    const result = untrack(() => store.toasts.find((toast) => toast.id === LIBRARY_UPDATE_TOAST_ID));
    if (result?.kind !== "success") return;
    justChecked = true;
    const timer = window.setTimeout(() => { justChecked = false; }, 6000);
    return () => window.clearTimeout(timer);
  });
  const libraryUpdateProgress = $derived(
    store.toasts.find((toast) => toast.id === LIBRARY_UPDATE_TOAST_ID)?.progress ?? null,
  );
  // The count reads bold ink-1 inside a quieter "Checking" (home-working mockup: Checking <b>96 of 142</b>).
  const libraryUpdateProgressLabel = $derived.by((): { before: string; count: string; after: string } => {
    const current = libraryUpdateProgress?.current;
    const total = libraryUpdateProgress?.total;
    if (typeof current !== "number" || typeof total !== "number" || total <= 0) {
      return { before: $_("home_checkingUpdates"), count: "", after: "" };
    }
    const language = (appliedAppLanguage() || "en").toLowerCase().split("-")[0];
    const formattedCurrent = numberFormatter(appliedAppLanguage() || undefined).format(current);
    const formattedTotal = numberFormatter(appliedAppLanguage() || undefined).format(total);
    if (language === "pt") return { before: "Verificando ", count: `${formattedCurrent} de ${formattedTotal}`, after: "" };
    if (language === "es") return { before: "Comprobando ", count: `${formattedCurrent} de ${formattedTotal}`, after: "" };
    if (language === "ja") return { before: "", count: `${formattedCurrent}/${formattedTotal}`, after: " 件を確認中" };
    if (language === "zh") return { before: "正在检查 ", count: `${formattedCurrent}/${formattedTotal}`, after: " 项" };
    return { before: "Checking ", count: `${formattedCurrent} of ${formattedTotal}`, after: "" };
  });

  // ── Featured work ("Continue reading") ──
  const novelHistory = $derived(novelLibraryState ? getNovelReadingHistory(novelLibraryState) : []);
  const latestNovelReads = $derived.by(() => {
    const map = new Map<string, NovelReadingHistoryItem>();
    for (const item of novelHistory) {
      if (!map.has(item.novel.id)) map.set(item.novel.id, item);
    }
    return [...map.values()];
  });

  interface FeaturedWork {
    kind: "manga" | "book" | "novel";
    id: string;
    title: string;
    author: string;
    coverUrl: string;
    eyebrow: string;
    /** Share read, 0 to 1; null while the work has no chapters to count. */
    progress: number | null;
    chapterLabel: string;
    actionLabel: string;
    genres: readonly string[];
    /** A comic's comes apart, from `synopsisOf`. */
    synopsis?: string;
    ts: number;
    manga?: Manga;
    historyEntry?: HistoryEntry;
    book?: BookEntry;
    bookProgress?: BookProgress;
    novelId?: string;
  }

  const featuredWork = $derived.by((): FeaturedWork | null => {
    const candidates: FeaturedWork[] = [];

    const seenManga = new Set<number>();
    for (const entry of store.history ?? []) {
      if (seenManga.has(entry.mangaId)) continue;
      seenManga.add(entry.mangaId);
      const manga = mangaById.get(entry.mangaId);
      if (!manga) continue;
      const total = manga.chapterCount ?? manga.chapters?.totalCount ?? 0;
      const read = total > 0 ? Math.max(0, total - (manga.unreadCount ?? 0)) : 0;
      candidates.push({
        kind: "manga",
        id: `m:${manga.id}`,
        title: manga.title,
        author: manga.author || manga.artist || "",
        coverUrl: resolveHomeMangaCover(manga, entry.thumbnailUrl || manga.thumbnailUrl),
        eyebrow: total > 0 ? $_("home_inLibraryProgress", { values: { read, total } }) : "",
        progress: total > 0 ? read / total : null,
        chapterLabel: chapterLabel(entry.chapterName),
        actionLabel: $_("home_continueReading"),
        genres: manga.genre ?? [],
        ts: entry.readAt,
        manga,
        historyEntry: entry,
      });
      if (candidates.length >= 4) break;
    }

    for (const book of libraryBooks) {
      const progress = bookProgressById.get(book.id);
      if (!progress || !isBookInProgress(progress)) continue;
      const presented = presentBook(book, progress);
      candidates.push({
        kind: "book",
        id: `b:${book.id}`,
        title: presented.title,
        author: presented.authorLabel || "",
        coverUrl: presented.coverSrc ?? "",
        eyebrow: $_("books_percentRead", { values: { percent: `${Math.round(presented.readPercent * 100)}%` } }),
        progress: presented.readPercent,
        // The same place the Library hero names: the page of a PDF, else the section the reader is in.
        chapterLabel: book.subtype === "pdf" && progress.pageIndex && progress.totalPages
          ? $_("detail_progress_pageOf", { page: progress.pageIndex, total: progress.totalPages })
          : progress.sectionLabel || presented.progressSummary || presented.title,
        actionLabel: $_("home_continueReading"),
        genres: book.genres ?? [],
        synopsis: plainSynopsis(book.description),
        ts: progress.lastReadAt || book.updatedAt || book.createdAt,
        book,
        bookProgress: progress,
      });
    }

    for (const item of latestNovelReads.slice(0, 3)) {
      const chapters = novelLibraryState ? getNovelLibraryChapters(novelLibraryState, item.novel.id) : [];
      const read = chapters.filter((ch) => !ch.unread).length;
      candidates.push({
        kind: "novel",
        id: `n:${item.novel.id}`,
        title: item.novel.title,
        author: item.novel.author || "",
        coverUrl: item.novel.coverUrl
          ? resolveMangaCoverUrl(item.novel.coverUrl, {
              context: "home",
              persistence: "persistent",
              cacheGeneration: store.libraryCoverCacheGeneration,
            })
          : "",
        eyebrow: chapters.length > 0 ? $_("home_inLibraryProgress", { values: { read, total: chapters.length } }) : "",
        progress: chapters.length > 0 ? read / chapters.length : null,
        chapterLabel: chapterLabel((novelLibraryState && getNovelResumeChapter(novelLibraryState, item.novel.id)?.title) || item.entry.chapterTitle),
        actionLabel: $_("home_continueReading"),
        genres: item.novel.tags ?? [],
        synopsis: plainSynopsis(item.novel.description),
        ts: item.entry.readAt,
        novelId: item.novel.id,
      });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.ts - a.ts);
      return candidates[0];
    }

    // Fallback when library has works but no reading history yet
    const firstManga = libraryManga.find((m) => (m.unreadCount ?? 0) > 0) ?? libraryManga[0];
    if (firstManga) {
      const total = firstManga.chapterCount ?? firstManga.chapters?.totalCount ?? 0;
      const read = total > 0 ? Math.max(0, total - (firstManga.unreadCount ?? 0)) : 0;
      return {
        kind: "manga",
        id: `m:${firstManga.id}`,
        title: firstManga.title,
        author: firstManga.author || firstManga.artist || "",
        coverUrl: resolveHomeMangaCover(firstManga),
        eyebrow: total > 0
          ? $_("home_inLibraryProgress", { values: { read, total } })
          : $_("home_inYourLibrary"),
        progress: total > 0 ? read / total : null,
        chapterLabel: firstManga.unreadCount ? $_("home_summary_newMany", { values: { count: firstManga.unreadCount } }) : "",
        actionLabel: $_("home_startReading"),
        genres: firstManga.genre ?? [],
        ts: 0,
        manga: firstManga,
      };
    }

    return null;
  });

  // ── Reading habit stats + 22-week dot calendar ──
  function weekStartMs(): number {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);
    return start.getTime();
  }

  const thisWeekReading = $derived(summarizeReadingWeek(store.readLog ?? [], store.history, weekStartMs()));
  const thisWeekChapterCount = $derived(thisWeekReading.chapterCount);
  const thisWeekMinutes = $derived(thisWeekReading.minutes);
  const prevWeekMinutes = $derived.by(() => {
    const endMs = weekStartMs();
    const startMs = endMs - 7 * 24 * 60 * 60 * 1000;
    const prevLog = (store.readLog ?? []).filter((entry) => entry.readAt >= startMs && entry.readAt < endMs);
    const prevHist = (store.history ?? []).filter((entry) => entry.readAt >= startMs && entry.readAt < endMs);
    return summarizeReadingWeek(prevLog, prevHist, startMs).minutes;
  });
  const readingTimeDeltaPct = $derived.by(() => {
    if (prevWeekMinutes < 10 || thisWeekMinutes <= prevWeekMinutes) return null;
    const pct = Math.round(((thisWeekMinutes - prevWeekMinutes) / prevWeekMinutes) * 100);
    return pct >= 5 && pct <= 999 ? pct : null;
  });
  const libraryUpdatePercent = $derived.by(() => {
    const progressToast = store.toasts.find((toast) => toast.id === LIBRARY_UPDATE_TOAST_ID);
    const pct = progressToast?.progress?.percent;
    return typeof pct === "number" && Number.isFinite(pct) ? Math.max(4, Math.min(100, Math.round(pct))) : null;
  });

  function dayKey(ts: number): string {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const dailyCounts = $derived.by(() => {
    const counts = new Map<string, number>();
    const bump = (ts: number) => {
      if (!ts || !Number.isFinite(ts)) return;
      const key = dayKey(ts);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    const log = store.readLog ?? [];
    if (log.length > 0) {
      for (const entry of log) bump(entry.readAt);
    } else {
      for (const entry of store.history ?? []) bump(entry.readAt);
    }
    for (const progress of store.bookProgress) {
      if (progress.lastReadAt) bump(progress.lastReadAt);
    }
    return counts;
  });

  const readingStreakDays = $derived.by(() => {
    let streak = 0;
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    // Allow today or yesterday as streak start so morning doesn't zero yesterday's streak.
    if (!dailyCounts.get(dayKey(cursor.getTime()))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (dailyCounts.get(dayKey(cursor.getTime()))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
      if (streak > 365) break;
    }
    return streak;
  });

  const calendarGrid = $derived.by(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayDow = (today.getDay() + 6) % 7; // Monday = 0 .. Sunday = 6
    const totalWeeks = 22;
    const startMonday = new Date(today);
    startMonday.setDate(today.getDate() - todayDow - (totalWeeks - 1) * 7);

    const rows: Array<{
      label: string;
      cells: Array<{ key: string; level: number | null; isToday: boolean; count: number }>;
    }> = [];
    const locale = appliedAppLanguage() || undefined;
    const dayLabels = [0, 1, 2, 3, 4, 5, 6].map((d) => {
      if (d !== 0 && d !== 2 && d !== 4) return "";
      const refMonday = new Date(2024, 0, 1 + d); // 2024-01-01 is Monday
      try {
        return dateFormatter(locale, { weekday: "narrow" }).format(refMonday).toUpperCase();
      } catch {
        return d === 0 ? "M" : d === 2 ? "W" : "F";
      }
    });

    for (let d = 0; d < 7; d += 1) {
      const cells: Array<{ key: string; level: number | null; isToday: boolean; count: number }> = [];
      for (let w = 0; w < totalWeeks; w += 1) {
        const cellDate = new Date(startMonday);
        cellDate.setDate(startMonday.getDate() + w * 7 + d);
        if (cellDate.getTime() > today.getTime()) {
          cells.push({ key: `${w}:${d}`, level: null, isToday: false, count: 0 });
          continue;
        }
        const count = dailyCounts.get(dayKey(cellDate.getTime())) ?? 0;
        const level = count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : 3;
        const isToday = w === totalWeeks - 1 && d === todayDow;
        cells.push({ key: `${w}:${d}`, level, isToday, count });
      }
      rows.push({ label: dayLabels[d], cells });
    }

    // Each month is named under the first week that starts in it. A month too
    // short to hold its name (a cut one at either end) goes unnamed.
    const monthStarts: Array<{ week: number; month: number; date: Date }> = [];
    for (let w = 0; w < totalWeeks; w += 1) {
      const dt = new Date(startMonday);
      dt.setDate(startMonday.getDate() + w * 7);
      if (monthStarts.at(-1)?.month !== dt.getMonth()) monthStarts.push({ week: w, month: dt.getMonth(), date: dt });
    }
    const monthMarks = monthStarts.flatMap(({ week, date }, index) => {
      const span = (monthStarts[index + 1]?.week ?? totalWeeks) - week;
      if (span < 2) return [];
      try {
        const name = dateFormatter(locale, { month: "short" }).format(date).replace(/\.$/, "");
        return [{ week, span, name: name.charAt(0).toUpperCase() + name.slice(1) }];
      } catch {
        return [];
      }
    });

    return { rows, monthMarks };
  });

  // ── Band 2: New chapters, In progress, Downloads ──
  interface FreshRow {
    key: string;
    title: string;
    subtitle: string;
    delta: number;
    /** Came in with an update; otherwise these are just chapters left to read. */
    arrived: boolean;
    coverUrl: string;
    manga?: Manga;
    mangaId?: number;
  }

  const freshRows = $derived.by((): FreshRow[] => {
    const out: FreshRow[] = [];
    const seen = new Set<number>();

    for (const notif of updateNotifications) {
      if (notif.mangaId) seen.add(notif.mangaId);
      const manga = notif.mangaId ? mangaById.get(notif.mangaId) : undefined;
      out.push({
        key: `u:${notif.id}`,
        title: notif.mangaTitle,
        subtitle: `${chapterLabel(notif.chapterTitles?.[0]) || notif.sourceName || $_("library_refresh_updated")} · ${formatRelativeTime(notif.createdAt)}`,
        delta: Math.max(1, notif.chapterDelta),
        arrived: true,
        coverUrl: resolveHomeMangaCover(manga, notif.thumbnailUrl || manga?.thumbnailUrl || ""),
        manga,
        mangaId: notif.mangaId,
      });
      if (out.length >= 4) return out;
    }

    const unreadMangas = [...libraryManga]
      .filter((m) => (m.unreadCount ?? 0) > 0 && !seen.has(m.id))
      .sort((a, b) => (b.unreadCount ?? 0) - (a.unreadCount ?? 0));

    for (const manga of unreadMangas) {
      const total = manga.chapterCount ?? manga.chapters?.totalCount ?? 0;
      out.push({
        key: `m:${manga.id}`,
        title: manga.title,
        subtitle: total > 0
          ? $_("home.chapterAtSource", { chapter: total, source: comicSourceName(manga.source) || $_("shell.navigation.library") })
          : manga.unreadCount === 1 ? $_("commandPalette.unreadOne") : $_("commandPalette.unreadMany", { count: manga.unreadCount }),
        delta: manga.unreadCount ?? 0,
        arrived: false,
        coverUrl: resolveHomeMangaCover(manga),
        manga,
        mangaId: manga.id,
      });
      if (out.length >= 4) break;
    }
    return out;
  });

  interface InProgressRow {
    key: string;
    kind: "manga" | "book";
    title: string;
    subtitle: string;
    remaining: string;
    remainingUnit: string;
    coverUrl: string;
    manga?: Manga;
    historyEntry?: HistoryEntry;
    book?: BookEntry;
  }

  const continueScope = $derived(`${store.runtimeServerUrl}|${store.runtimeResolvedLocalProfileId ?? ""}`);

  const inProgressRows = $derived.by((): InProgressRow[] => {
    const rows: InProgressRow[] = [];
    const seenManga = new Set<number>();

    for (const entry of store.history ?? []) {
      if (seenManga.has(entry.mangaId)) continue;
      seenManga.add(entry.mangaId);
      const manga = mangaById.get(entry.mangaId);
      if (!manga) continue;
      if (featuredWork?.kind === "manga" && featuredWork.manga?.id === manga.id && libraryManga.length > 4) continue;
      const unread = manga.unreadCount ?? 0;
      // Read to the last chapter: there is nothing to go back to until a new one comes out.
      if (unread <= 0) continue;
      rows.push({
        key: `hm:${manga.id}`,
        kind: "manga",
        title: manga.title,
        subtitle: chapterLabel(continueName(continueScope, entry) ?? entry.chapterName) || $_("home_inProgress"),
        remaining: String(unread),
        remainingUnit: $_(unread === 1 ? "home_leftUnitOne" : "home_leftUnit"),
        coverUrl: resolveHomeMangaCover(manga, entry.thumbnailUrl || manga.thumbnailUrl),
        manga,
        historyEntry: entry,
      });
      if (rows.length >= 4) break;
    }

    if (rows.length < 4) {
      for (const book of libraryBooks) {
        const progress = bookProgressById.get(book.id);
        if (!progress || !isBookInProgress(progress)) continue;
        if (featuredWork?.kind === "book" && featuredWork.book?.id === book.id) continue;
        const presented = presentBook(book, progress);
        const percentRead = Math.round(presented.readPercent * 100);
        rows.push({
          key: `hb:${book.id}`,
          kind: "book",
          title: presented.title,
          subtitle: presented.authorLabel || $_("ui_book"),
          remaining: `${percentRead}%`,
          remainingUnit: $_("home_readUnit"),
          coverUrl: presented.coverSrc ?? "",
          book,
        });
        if (rows.length >= 4) break;
      }
    }

    if (rows.length < 4) {
      for (const manga of libraryManga) {
        if (seenManga.has(manga.id)) continue;
        if (featuredWork?.kind === "manga" && featuredWork.manga?.id === manga.id) continue;
        const unread = manga.unreadCount ?? 0;
        const total = manga.chapterCount ?? manga.chapters?.totalCount ?? 0;
        if (unread <= 0 || unread >= total) continue;
        seenManga.add(manga.id);
        rows.push({
          key: `lm:${manga.id}`,
          kind: "manga",
          title: manga.title,
          subtitle: $_("detail.chapterNumber", { value: total - unread + 1 }),
          remaining: String(unread),
          remainingUnit: $_(unread === 1 ? "home_leftUnitOne" : "home_leftUnit"),
          coverUrl: resolveHomeMangaCover(manga),
          manga,
        });
        if (rows.length >= 4) break;
      }
    }

    return rows;
  });

  const homeDisplayedMangas = $derived.by(() => {
    const unique = new Map<number, Manga>();
    const add = (manga: Manga | undefined) => {
      if (manga?.thumbnailUrl && !unique.has(manga.id)) unique.set(manga.id, manga);
    };
    add(featuredWork?.manga);
    for (const row of freshRows) add(row.manga);
    for (const row of inProgressRows) add(row.manga);
    return [...unique.values()];
  });

  const homeDisplayedCoverSignature = $derived(
    `${store.libraryCoverRetry.version}::${homeCoverServerStarts}::${homeDisplayedMangas.map((manga) => libraryCoverCacheKey(homeCoverScope, manga)).join("|")}`,
  );

  // Read Home's few comic covers from the same on-disk cache as the Library so they appear even
  // while the local server is still starting up, and save any missing ones for next launch.
  $effect(() => {
    const signature = homeDisplayedCoverSignature;
    if (!signature) return;
    const scope = untrack(() => homeCoverScope);
    const works = untrack(() => homeDisplayedMangas);
    let cancelled = false;
    void findUncachedLibraryCovers(scope, works).then(async (missing) => {
      if (cancelled) return;
      const found = new Map<string, string>();
      for (const manga of works) {
        const url = getSessionLibraryCoverUrl(scope, manga);
        if (url) found.set(libraryCoverCacheKey(scope, manga), url);
      }
      if (found.size) {
        const next = new Map(untrack(() => homeCachedCovers));
        let changed = false;
        for (const [key, url] of found) {
          if (next.get(key) !== url) {
            next.set(key, url);
            changed = true;
          }
        }
        if (changed) homeCachedCovers = next;
      }
      // All at once: a cover whose site is gone takes a while to say so, and must not hold back the others.
      await Promise.all(missing.map(async (manga) => {
        const problem = getLibraryCoverProblem(scope, manga);
        if (problem === "refused" || problem === "slow") return;
        const cached = await cacheLibraryCoverFromServer(scope, manga, true);
        if (cancelled || !cached) return;
        const key = libraryCoverCacheKey(scope, manga);
        const current = untrack(() => homeCachedCovers);
        if (current.get(key) !== cached) {
          const next = new Map(current);
          next.set(key, cached);
          homeCachedCovers = next;
        }
      }));
    });
    return () => { cancelled = true; };
  });

  const downloadRows = $derived(
    store.activeDownloads.slice(0, 3).map((item, idx) => {
      const pct = Math.round(Math.max(0, Math.min(1, Number(item.progress) || 0)) * 100);
      const isError = item.state === "ERROR";
      const isDownloading = item.state === "DOWNLOADING";
      const manga = mangaById.get(item.mangaId);
      const title = manga?.title || $_("home_downloadingChapter");
      const subtitle = isError
        ? $_("home_downloadFailedDetail")
        : isDownloading
          ? $_("home_downloadingChapter")
          : $_("home_downloadQueuedDetail");
      return {
        key: `${item.chapterId ?? idx}:${item.mangaId}`,
        title,
        subtitle,
        percent: pct,
        statusLabel: isError ? $_("home_statusFailed") : isDownloading ? `${pct}%` : $_("home_statusQueued"),
        isError,
        isDownloading,
      };
    }),
  );

  // ── Band 3: Quiet system status row ──
  const completedCategory = $derived(normalizeCategories(store.categories).find(isCompletedCategory) ?? null);
  const finishedIds = $derived(
    buildCompletedLibraryIds(
      libraryManga,
      completedCategory?.mangas?.nodes ?? [],
      trackedCompletedIds,
      trackedChapterTotalsByMangaId,
    ),
  );
  const completedBooksCount = $derived(
    libraryBooks.filter((b) => isBookFinished(bookProgressById.get(b.id))).length,
  );
  const archive = $derived(summarizeArchive({
    manga: libraryManga,
    finishedMangaIds: finishedIds,
    bookCount: libraryBooks.length,
    finishedBookCount: completedBooksCount,
    novels: novelLibraryState,
    loggedChaptersRead: store.readingStats.totalChaptersRead,
  }));

  const dedupedSources = $derived(
    dedupeSources(homeSources, preferredSourceLanguage(store.settings.preferredExtensionLang, appliedAppLanguage())),
  );
  const totalSourceCount = $derived(dedupedSources.length + novelSourceCount);
  const updatableExtensionsCount = $derived(homeExtensions.filter((e) => e.hasUpdate).length);

  const displayTrackers = $derived.by(() => {
    trackingProviderVersion;
    return loadTrackingProviderInventory(homeTrackers, {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    });
  });
  const connectedTrackers = $derived(displayTrackers.filter((t) => t.isLoggedIn));
  const trackedTitleCount = $derived.by(() => {
    trackingProviderVersion;
    const nativeKeys = loadNativeTrackedTitleKeys({
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    });
    return trackedMangaIds.size + nativeKeys.length;
  });
  const novelCount = $derived(novelLibraryState?.entries.length ?? 0);

  // ── Actions ──
  async function resumeTarget(entry: HistoryEntry) {
    const data = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: entry.mangaId });
    const chapters = [...data.chapters.nodes].sort((a, b) => a.sourceOrder - b.sourceOrder);
    return { chapters, target: resumeChapterInReadingOrder(chapters, entry.chapterId) };
  }

  // Continue reading is the likeliest click here, so its chapter is ready before it.
  const continueEntry = $derived(featuredWork?.kind === "manga" ? featuredWork.historyEntry ?? null : null);
  const continueKey = $derived(
    libraryAnswered && continueEntry && store.frontPage === "home" && !store.activeChapter
      ? `${continueEntry.mangaId}:${continueEntry.chapterId}`
      : null,
  );
  $effect(() => {
    if (!continueKey) return;
    const entry = untrack(() => continueEntry);
    if (entry) return prepareResumeSoon(async () => (await resumeTarget(entry)).target);
  });

  const featuredComicId = $derived(featuredWork?.manga?.id ?? null);
  $effect(() => {
    if (!libraryAnswered || store.frontPage !== "home" || featuredComicId === null) return;
    // Without the server, the one kept from last time stays.
    void loadSynopsis(continueScope, featuredComicId).catch(() => {});
  });

  // After a look at another chapter, the hero and the rows name the one they open instead.
  const continueLabel = $derived(chapterLabel(continueName(continueScope, continueEntry)) || featuredWork?.chapterLabel);
  const continueShown = $derived(
    libraryAnswered && store.frontPage === "home" && !store.activeChapter
      ? JSON.stringify([continueEntry, ...inProgressRows.map((row) => row.historyEntry)]
        .flatMap((entry) => entry ? [{ mangaId: entry.mangaId, chapterId: entry.chapterId, readAt: entry.readAt }] : []))
      : null,
  );
  $effect(() => {
    if (continueShown) return keepContinueNames(continueScope, JSON.parse(continueShown));
  });

  async function resumeMangaEntry(entry: HistoryEntry, manga?: Manga) {
    try {
      const { chapters, target } = await resumeTarget(entry);
      if (target) {
        openReader(target, chapters, (manga ?? {
          id: entry.mangaId,
          title: entry.mangaTitle,
          thumbnailUrl: entry.thumbnailUrl,
        }) as any);
        return;
      }
    } catch {
      // Fallback to detail page.
    }
    openMangaDetail((manga ?? { id: entry.mangaId, title: entry.mangaTitle, thumbnailUrl: entry.thumbnailUrl }) as any);
  }

  function openFeatured(item: FeaturedWork) {
    if (item.kind === "book" && item.book) {
      setActiveBookId(item.book.id);
      openBookReader(item.book.id);
      return;
    }
    if (item.kind === "novel" && item.novelId && novelLibraryState) {
      const target = getNovelReaderTarget(novelLibraryState, item.novelId);
      if (target) setActiveNovelReader(target);
      else openFeaturedDetail(item);
      return;
    }
    if (item.historyEntry) {
      void resumeMangaEntry(item.historyEntry, item.manga);
      return;
    }
    if (item.manga) openMangaDetail(item.manga);
  }

  function openFeaturedDetail(item: FeaturedWork) {
    if (item.kind === "book" && item.book) {
      setActiveBookId(item.book.id);
      return;
    }
    if (item.kind === "novel" && item.novelId && novelLibraryState) {
      const novel = novelLibraryState.entries.find((n) => n.id === item.novelId);
      if (novel) {
        setActiveNovelDetail({
          novel: buildNovelDetailRecordFromLibrary(novel, getNovelLibraryChapters(novelLibraryState, novel.id)),
          inLibrary: true,
        });
      }
      return;
    }
    if (item.manga) openMangaDetail(item.manga);
  }

  function openFreshRow(row: FreshRow) {
    if (row.manga) {
      openMangaDetail(row.manga);
      return;
    }
    if (row.mangaId) {
      openMangaDetail({ id: row.mangaId, title: row.title, thumbnailUrl: row.coverUrl } as any);
    }
  }

  function openInProgressRow(row: InProgressRow) {
    if (row.kind === "book" && row.book) {
      setActiveBookId(row.book.id);
      openBookReader(row.book.id);
      return;
    }
    if (row.historyEntry) {
      void resumeMangaEntry(row.historyEntry, row.manga);
      return;
    }
    if (row.manga) openMangaDetail(row.manga);
  }

  function openLibrarySorted(sortMode: LibrarySortMode, sortDir: LibrarySortDir) {
    updateSettings({
      libraryTabSort: {
        ...store.settings.libraryTabSort,
        library: { mode: sortMode, dir: sortDir },
      },
      libraryTabStatus: {
        ...store.settings.libraryTabStatus,
        library: "ALL",
      },
    });
    setLibrarySection("comics");
    setLibraryFilter("library");
    setNavPage("library");
  }

  let homeRootEl = $state<HTMLDivElement | null>(null);
  let heroCoverEl = $state<HTMLButtonElement | null>(null);
  let featuredHue = $state<number>(293);

  $effect(() => {
    const work = featuredWork;
    if (!work?.coverUrl) {
      featuredHue = 293;
      return;
    }
    featuredHue = peekCoverHue(work.coverUrl, work.id);
    let cancelled = false;
    void resolveCoverHue(work.coverUrl, work.id).then((hue) => {
      if (!cancelled) featuredHue = hue;
    });
    return () => {
      cancelled = true;
    };
  });

  function handleCheckUpdates() {
    if (isCheckingUpdates) return;
    onCheckUpdates?.();
  }

  function openTrackingSettings() {
    setSettingsOpen(true);
    setRuntimeSettingsTab("tracking");
  }
</script>

<div class="ep-home-root" bind:this={homeRootEl}>
  <CoverLight
    src={featuredWork?.coverUrl ?? ""}
    target={heroCoverEl}
    container={homeRootEl}
  />

  <div class="ep-home-scroll">
    <div class="ep-home">
      <header class="ep-head">
        <div class="ep-head__copy">
          <div class="ep-head__date">{formattedDate}</div>
          <h1 class="ep-head__title">
            <strong class="ep-kkw">
              <span class="ep-kk ep-kk--open">「</span>{greetingLine}<span class="ep-kk">」</span>
            </strong>
            {#if unreadChapterTotal > 0}
              {" "}<em>
                {unreadChapterTotal === 1
                  ? $_("home_summary_newOne")
                  : $_("home_summary_newMany", { values: { count: unreadChapterTotal } })}
              </em>
              {" "}{$_("home_summary_across", { values: { series: unreadSeriesCount } })}
            {:else if archive.titles > 0}
              {" "}{$_("home_summary_caughtUp")}
            {:else}
              {" "}{$_("home_summary_empty")}
            {/if}
          </h1>
        </div>

        <div class="ep-head__acts">
          {#if isCheckingUpdates}
            <span class="ep-link ep-head__run" aria-live="polite">
              <ArrowsClockwise size={15} weight="regular" class="ep-spin" aria-hidden="true" />
              <span>{libraryUpdateProgressLabel.before}{#if libraryUpdateProgressLabel.count}<b>{libraryUpdateProgressLabel.count}</b>{/if}{libraryUpdateProgressLabel.after}</span>
              <button
                type="button"
                class="ep-head__stop"
                aria-label={$_("ui_stop")}
                title={$_("ui_stop")}
                onclick={() => onStopUpdates?.()}
              >
                <X size={12} weight="regular" aria-hidden="true" />
              </button>
              <span class="ep-head__hl" class:is-det={libraryUpdatePercent !== null} aria-hidden="true">
                <i style:width={libraryUpdatePercent !== null ? `${libraryUpdatePercent}%` : undefined}></i>
              </span>
            </span>
          {:else}
            {#if justChecked}
              <button type="button" class="ep-link ep-head__done" onclick={handleCheckUpdates}>
                <Check size={15} weight="regular" aria-hidden="true" />
                <span aria-live="polite">{$_("home_checkedJustNow")}</span>
              </button>
            {:else}
              <button type="button" class="ep-link" onclick={handleCheckUpdates}>
                <ArrowsClockwise size={15} weight="regular" aria-hidden="true" />
                <span>{$_("home_checkUpdates")}</span>
              </button>
            {/if}
          {/if}
        </div>
      </header>

      <section class="ep-g12 ep-band" aria-label={$_("home.continue.title")}>
        <div class="ep-cont ep-cover-lit" style={`--ep-lit-hue: ${featuredHue};`}>
          {#if featuredWork}
            <button
              bind:this={heroCoverEl}
              type="button"
              class="ep-cont__cover-btn"
              aria-label={featuredWork.title}
              onclick={() => openFeaturedDetail(featuredWork)}
            >
              <Cover
                src={featuredWork.coverUrl}
                alt={featuredWork.title}
                size="hero"
                className="ep-cont__cover"
                read={featuredWork.progress}
              />
            </button>
            <div class="ep-cont__meta">
              <h2 class="ep-work-title ep-cont__title">{featuredWork.title}</h2>
              {#if featuredWork.author}
                <div class="ep-author-italic ep-cont__who">{featuredWork.author}</div>
              {/if}
              <WorkAbout
                genres={featuredWork.genres}
                synopsis={featuredWork.manga ? synopsisOf(continueScope, featuredWork.manga.id) : featuredWork.synopsis}
              />
              <ContinueRibbon
                eyebrow={featuredWork.eyebrow}
                resuming={featuredWork.ts > 0}
                detail={continueLabel}
                actionLabel={featuredWork.actionLabel}
                onAction={() => openFeatured(featuredWork)}
                className="ep-cont__rib"
              />
            </div>
          {:else}
            <div class="ep-cont__empty">
              <h2 class="ep-work-title ep-cont__title">{$_("home.continue.emptyTitle")}</h2>
              <p class="ep-cont__empty-body">{$_("home.continue.emptyBody")}</p>
              <button type="button" class="ep-btn ep-btn--primary" onclick={() => openSearchSources("browse")}>
                {$_("home.continue.explore")}
              </button>
            </div>
          {/if}
        </div>

        <div class="ep-habit" aria-label={$_("home.sections.thisWeek")}>
          <div class="ep-nums">
            <div class="ep-num">
              <div class="ep-num__label">{$_("home_thisWeek")}</div>
              <strong class="ep-num__val">
                {thisWeekChapterCount}<small>{thisWeekChapterCount === 1 ? $_("downloads.chapterUnitOne") : $_("home.metrics.chapters").toLowerCase()}</small>
              </strong>
            </div>
            <div class="ep-num">
              <div class="ep-num__label">{$_("home_readingTime")}</div>
              <strong class="ep-num__val">
                {formatReadTime(thisWeekMinutes)}{#if readingTimeDeltaPct !== null}<small class="ep-num__up">+{readingTimeDeltaPct}%</small>{/if}
              </strong>
            </div>
            <div class="ep-num">
              <div class="ep-num__label">{$_("home_streak")}</div>
              <strong class="ep-num__val">
                {readingStreakDays}<small>{readingStreakDays === 1 ? $_("home_dayOne") : $_("home_dayMany")}</small>
              </strong>
            </div>
          </div>

          <div class="ep-cal-wrap">
            <div class="ep-cal" role="img" aria-label={$_("home.calendarLabel", { count: calendarGrid.rows.length })}>
              {#each calendarGrid.rows as row}
                <span class="ep-cal__dl" aria-hidden="true">{row.label}</span>
                {#each row.cells as cell (cell.key)}
                  {#if cell.level === null}
                    <span class="ep-cal__blank" aria-hidden="true"></span>
                  {:else}
                    <i
                      class={`ep-cal__dot ep-cal__dot--${cell.level}`}
                      class:is-today={cell.isToday}
                      title={cell.count === 1 ? $_("home.calendarReadOne") : cell.count > 1 ? $_("home.calendarReadMany", { count: cell.count }) : $_("home.calendarNoReading")}
                    ></i>
                  {/if}
                {/each}
              {/each}
            </div>
            <div class="ep-calfoot">
              {#each calendarGrid.monthMarks as month (month.week)}
                <span style:grid-column={`${month.week + 2} / span ${month.span}`}>{month.name}</span>
              {/each}
            </div>
          </div>
        </div>
      </section>

      <section class="ep-g12 ep-cols">
        <div class="ep-col ep-col--1">
          <div class="ep-col__head">
            <h3 class="ep-h3">{$_("home_newChapters")}</h3>
            <button type="button" class="ep-col__more" onclick={() => openLibrarySorted("unreadCount", "desc")}>
              {$_("home_seeAll")}
            </button>
          </div>
          {#if freshRows.length > 0}
            <div class="ep-items ep-items--th">
              {#each freshRows as row (row.key)}
                <button type="button" class="ep-item" onclick={() => openFreshRow(row)}>
                  <Cover src={row.coverUrl} alt={row.title} size="sm" className="ep-item__cover" />
                  <div class="ep-item__tx">
                    <div class="ep-item__t ep-trunc">{row.title}</div>
                    <div class="ep-item__m ep-trunc">{row.subtitle}</div>
                  </div>
                  {#if row.arrived}
                    <span class="ep-item__plus">+{row.delta}</span>
                  {:else}
                    <span class="ep-item__left">{row.delta}</span>
                  {/if}
                </button>
              {/each}
            </div>
          {:else}
            <p class="ep-empty-note">{$_("home.updates.empty")}</p>
          {/if}
        </div>

        <div class="ep-col ep-col--2">
          <div class="ep-col__head">
            <h3 class="ep-h3">{$_("shell.navigation.downloads")}</h3>
            <button type="button" class="ep-col__more" onclick={() => setNavPage("downloads")}>
              {$_("home_queue")}
            </button>
          </div>
          {#if downloadRows.length > 0}
            <div class="ep-items">
              {#each downloadRows as dl (dl.key)}
                <button type="button" class="ep-item" onclick={() => setNavPage("downloads")}>
                  <div class="ep-item__tx">
                    <div class="ep-item__t ep-trunc">{dl.title}</div>
                    <div class="ep-item__m ep-trunc">{dl.subtitle}</div>
                  </div>
                  <span class="ep-item__pct" class:is-danger={dl.isError}>{dl.statusLabel}</span>
                  {#if dl.isDownloading || dl.percent > 0}
                    <div class="ep-line ep-item__line" class:ep-line--ok={!dl.isError} class:ep-line--danger={dl.isError}>
                      <span class="ep-line__fill" style:width={`${dl.percent}%`}></span>
                    </div>
                  {/if}
                </button>
              {/each}
            </div>
          {:else}
            <p class="ep-empty-note">{$_("home_noActiveDownloads")}</p>
          {/if}
        </div>

        <div class="ep-col ep-col--3">
          <div class="ep-col__head">
            <h3 class="ep-h3">{$_("home_inProgress")}</h3>
            <button type="button" class="ep-col__more" onclick={() => setNavPage("library")}>
              {$_("shell.navigation.library")}
            </button>
          </div>
          {#if inProgressRows.length > 0}
            <div class="ep-items ep-items--th">
              {#each inProgressRows as row (row.key)}
                <button type="button" class="ep-item" onclick={() => openInProgressRow(row)}>
                  <Cover src={row.coverUrl} alt={row.title} size="sm" className="ep-item__cover" />
                  <div class="ep-item__tx">
                    <div class="ep-item__t ep-trunc">{row.title}</div>
                    <div class="ep-item__m ep-trunc">{row.subtitle}</div>
                  </div>
                  <span class="ep-item__left">
                    {row.remaining}<small>{row.remainingUnit}</small>
                  </span>
                </button>
              {/each}
            </div>
          {:else}
            <p class="ep-empty-note">{$_("home_nothingInProgress")}</p>
          {/if}
        </div>
      </section>

      <section class="ep-g12 ep-sys" aria-label={$_("home.systemStatus")}>
        <div class="ep-sys__col ep-sys__col--1">
          <div class="ep-eyebrow">{$_("home.sections.sources")}</div>
          <div class="ep-sys__v">
            <span class="ep-dot" class:ep-dot--ok={totalSourceCount > 0} class:ep-dot--warn={totalSourceCount === 0} aria-hidden="true"></span>
            <span>
              {totalSourceCount === 0
                ? $_("home_noSourcesInstalled")
                : totalSourceCount === 1
                  ? $_("home_sourcesReadyOne")
                  : $_("home_sourcesReadyMany", { values: { count: totalSourceCount } })}
            </span>
          </div>
          <div class="ep-sys__m">
            {#if updatableExtensionsCount > 0}
              <span>
                {updatableExtensionsCount === 1
                  ? $_("home_extensionsCanUpdateOne")
                  : $_("home_extensionsCanUpdateMany", { values: { count: updatableExtensionsCount } })}
              </span>
              <button type="button" class="ep-link ep-link--accent" onclick={() => openSearchSources("extensions")}>
                {$_("home_updateAction")}
              </button>
            {:else}
              <button type="button" class="ep-link ep-link--accent" onclick={() => openSearchSources("browse")}>
                {$_("home_browseSources")}
              </button>
            {/if}
          </div>
        </div>

        <div class="ep-sys__col ep-sys__col--2">
          <div class="ep-eyebrow">{$_("home.sections.tracking")}</div>
          <div class="ep-sys__v">
            <span class="ep-dot" class:ep-dot--ok={connectedTrackers.length > 0} aria-hidden="true"></span>
            <span>
              {connectedTrackers.length > 0
                ? (trackedTitleCount === 1
                  ? $_("home_titlesTrackedOne")
                  : $_("home_titlesTrackedMany", { values: { count: trackedTitleCount } }))
                : $_("home_notConnected")}
            </span>
          </div>
          <div class="ep-sys__m">
            {#if connectedTrackers.length > 0}
              <span>{connectedTrackers.map((t) => t.name).join(" · ")}</span>
            {:else}
              <button type="button" class="ep-link ep-link--accent" onclick={openTrackingSettings}>
                {$_("home.tracking.connect")}
              </button>
            {/if}
          </div>
        </div>

        <div class="ep-sys__col ep-sys__col--3">
          <div class="ep-eyebrow">{$_("shell.navigation.library")}</div>
          <div class="ep-sys__v">
            <span class="ep-dot ep-dot--ok" aria-hidden="true"></span>
            <span>
              {archive.titles === 1
                ? $_("home_titlesCountOne")
                : $_("home_titlesCountMany", { values: { count: archive.titles } })}
            </span>
          </div>
          <div class="ep-sys__m">
            <span>{$_("home_libraryBreakdown", { values: { comics: libraryManga.length, books: libraryBooks.length + novelCount } })}</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</div>

<style>
  .ep-home-root {
    position: relative;
    height: 100%;
    min-height: 0;
    overflow: hidden;
  }

  .ep-home-glow {
    position: absolute;
    inset: 0 0 auto 0;
    height: 420px;
    overflow: hidden;
    opacity: var(--ep-glow-opacity, 0.30);
    mix-blend-mode: var(--ep-glow-blend, screen);
    pointer-events: none;
    -webkit-mask-image: linear-gradient(to bottom, var(--ep-ink-1) 0%, transparent 100%);
    mask-image: linear-gradient(to bottom, var(--ep-ink-1) 0%, transparent 100%);
  }

  .ep-home-glow__img {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center 30%;
    filter: blur(70px) saturate(1.2);
    transform: scale(1.2);
  }

  :global(html[data-epigraph-reduced-motion="true"]) .ep-home-glow {
    display: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .ep-home-glow { display: none; }
  }

  .ep-home-scroll {
    position: relative;
    z-index: var(--z-reader);
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 32px 48px 0;
    scrollbar-width: none;
  }

  .ep-home-scroll::-webkit-scrollbar {
    display: none;
  }

  .ep-home {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding-bottom: clamp(28px, 4.5vh, 56px);
  }

  .ep-home > * + * {
    margin-top: clamp(28px, 4vh, 48px);
  }

  /* Header */
  .ep-head {
    display: flex;
    align-items: flex-end;
    gap: clamp(12px, 1.8cqw, 20px);
  }

  .ep-head__copy {
    min-width: 0;
  }

  .ep-head__date {
    font-size: 12px;
    line-height: 16px;
    font-weight: 500;
    color: var(--ep-ink-3);
  }

  .ep-head__title {
    font-family: var(--ep-font-display);
    font-weight: 400;
    font-size: 34px;
    line-height: 42px;
    letter-spacing: -0.015em;
    margin-top: 4px;
    color: var(--ep-ink-2);
  }

  .ep-head__title strong {
    font-weight: 500;
    color: var(--ep-ink-1);
  }

  .ep-head__title em {
    font-style: italic;
    color: var(--ep-accent);
  }

  .ep-head__acts {
    margin-left: auto;
    padding-bottom: 9px;
    flex: none;
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .ep-head__acts .ep-link {
    line-height: 18px;
  }

  .ep-head__run {
    position: relative;
    color: var(--ep-ink-2);
  }

  .ep-head__run b {
    font-weight: 600;
    color: var(--ep-ink-1);
    font-variant-numeric: tabular-nums;
  }

  .ep-head__done :global(svg) {
    color: var(--ep-ok);
  }

  .ep-head__stop {
    width: 20px;
    height: 20px;
    margin: 0 0 0 -3px;
    display: grid;
    place-items: center;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-3);
    transition: color 120ms var(--ep-ease-out), background-color 120ms var(--ep-ease-out);
  }

  .ep-head__stop:hover {
    color: var(--ep-ink-1);
  }

  .ep-head__stop:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 1px;
  }

  .ep-head__hl {
    position: absolute;
    left: 22px;
    right: 0;
    bottom: -8px;
    height: 2px;
    border-radius: var(--ep-radius-sm);
    background: var(--ep-track);
    overflow: hidden;
  }

  .ep-head__hl i {
    display: block;
    width: 40%;
    height: 100%;
    background: var(--ep-accent);
    animation: ep-home-sweep 1200ms var(--ep-ease-out) infinite;
  }

  .ep-head__hl.is-det i {
    animation: none;
    transition: width 200ms var(--ep-ease-out);
  }

  @keyframes ep-home-sweep {
    from { transform: translateX(-110%); }
    to { transform: translateX(260%); }
  }

  :global(.ep-spin) {
    animation: ep-spin 1.1s linear infinite;
  }

  @keyframes ep-spin {
    to { transform: rotate(360deg); }
  }

  /* 12-column editorial grid */
  .ep-g12 {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    column-gap: 32px;
  }

  /* Band 1: Featured + Habit */
  .ep-band {
    align-items: stretch;
  }

  .ep-cont {
    grid-column: 1 / 8;
    display: flex;
    gap: 26px;
    align-items: flex-start;
    min-width: 0;
  }

  .ep-cont__cover-btn {
    padding: 0;
    flex: none;
    border-radius: var(--ep-radius-cover);
  }

  .ep-cont__cover-btn:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 4px;
  }

  .ep-cont__cover-btn :global(.ep-cont__cover) {
    height: clamp(192px, 28vh, 320px);
    width: auto;
    aspect-ratio: 2 / 3;
    box-shadow: var(--ep-lit-shadow);
  }

  .ep-cont__meta {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    align-self: stretch;
  }

  .ep-cont__title {
    width: fit-content;
    max-width: 100%;
    font-size: 28px;
    line-height: 32px;
    background: var(--ep-lit-title);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .ep-cont__who {
    margin-top: 4px;
    font-size: 15px;
    line-height: 20px;
  }

  .ep-cont :global(.ep-cont__rib) {
    margin-top: 22px;
  }

  /* As in the Library: with a synopsis, the title sits at the cover's top and the way back in at its foot. */
  .ep-cont__meta:has(:global(.ep-about__text)) :global(.ep-cont__rib) {
    margin-top: auto;
    padding-top: 14px;
  }

  /* The cover grows with the window, and the synopsis with it. */
  @media (min-height: 860px) {
    .ep-cont__meta { --ep-about-lines: 4; }
  }

  @media (min-height: 1000px) {
    .ep-cont__meta { --ep-about-lines: 5; }
  }

  .ep-cont__empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 16px 0;
  }

  .ep-cont__empty-body {
    color: var(--ep-ink-2);
    max-width: 44ch;
  }

  /* Habit + 22-week dot calendar */
  .ep-habit {
    grid-column: 8 / 13;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: clamp(10px, 1.8vh, 20px);
    min-width: 0;
  }

  .ep-nums {
    display: flex;
    justify-content: space-between;
    gap: clamp(8px, 1.4cqw, 16px);
  }

  .ep-num__label {
    font-size: 12px;
    line-height: 16px;
    margin-top: -2px;
    color: var(--ep-ink-3);
  }

  .ep-num__val {
    display: block;
    white-space: nowrap;
    font-family: var(--ep-font-ui);
    font-weight: 600;
    font-size: 24px;
    line-height: 30px;
    letter-spacing: -0.025em;
    color: var(--ep-ink-1);
    margin-top: 4px;
  }

  .ep-num__val small {
    font-weight: 400;
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-2);
    letter-spacing: 0;
    margin-left: 4px;
  }

  .ep-num__val small.ep-num__up {
    color: var(--ep-ok);
  }

  .ep-cal {
    display: grid;
    grid-template-columns: 14px repeat(22, minmax(0, 1fr));
    grid-template-rows: repeat(7, 1fr);
    row-gap: clamp(5px, 0.9vh, 10px);
    align-items: center;
    justify-items: center;
  }

  .ep-cal__dl {
    font-size: 10px;
    line-height: 10px;
    color: var(--ep-ink-3);
    justify-self: start;
  }

  .ep-cal__dot {
    width: clamp(9px, 1.1vh, 12px);
    height: clamp(9px, 1.1vh, 12px);
    border-radius: 50%;
    display: block;
    background: var(--ep-cal-0);
  }

  .ep-cal__dot--1 { background: var(--ep-cal-1); }
  .ep-cal__dot--2 { background: var(--ep-cal-2); }
  .ep-cal__dot--3 { background: var(--ep-cal-3); }

  .ep-cal__dot.is-today {
    box-shadow: 0 0 0 2px var(--ep-bg-canvas), 0 0 0 3.5px var(--ep-accent);
  }

  .ep-calfoot {
    display: grid;
    grid-template-columns: 14px repeat(22, minmax(0, 1fr));
    margin-top: 10px;
    margin-bottom: -3px;
    font-size: 11px;
    line-height: 14px;
    color: var(--ep-ink-3);
  }

  .ep-calfoot span {
    padding-left: 25%;
    white-space: nowrap;
  }

  /* Band 2: 3 boxless columns */
  .ep-col {
    min-width: 0;
  }

  .ep-col--1 { grid-column: 1 / 5; }
  .ep-col--2 { grid-column: 5 / 8; }
  .ep-col--3 { grid-column: 8 / 13; }

  .ep-col__head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 6px;
  }

  .ep-col__more {
    margin-left: auto;
    font-size: 12px;
    line-height: 18px;
    font-weight: 500;
    color: var(--ep-ink-3);
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-col__more:hover {
    color: var(--ep-ink-1);
  }

  .ep-items {
    display: flex;
    flex-direction: column;
  }

  .ep-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    height: clamp(52px, 6.6vh, 70px);
    border-radius: var(--ep-radius-sm);
    text-align: left;
  }

  .ep-items--th .ep-item {
    height: clamp(60px, 7.4vh, 78px);
  }

  .ep-item:hover .ep-item__t {
    color: var(--ep-accent);
  }

  .ep-item:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: -2px;
  }

  .ep-item :global(.ep-item__cover) {
    height: clamp(48px, 6vh, 62px);
    width: auto;
    aspect-ratio: 2 / 3;
  }

  .ep-item__tx {
    flex: 1;
    min-width: 0;
  }

  .ep-item__t {
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    color: var(--ep-ink-1);
  }

  .ep-item__m {
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-3);
    margin-top: 2px;
  }

  .ep-item__plus {
    flex: none;
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
    color: var(--ep-accent);
  }

  .ep-item__left {
    flex: none;
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
    color: var(--ep-ink-1);
  }

  .ep-item__left small {
    font-weight: 400;
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-3);
    margin-left: 4px;
  }

  .ep-item__pct {
    flex: none;
    font-size: 12px;
    line-height: 18px;
    color: var(--ep-ink-2);
  }

  .ep-item__pct.is-danger {
    color: var(--ep-danger);
  }

  .ep-item__line {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 2px;
  }

  .ep-empty-note {
    font-size: 12.5px;
    color: var(--ep-ink-3);
    padding: 12px 0;
  }

  /* Band 3: Quiet system status row */
  .ep-sys__col {
    min-width: 0;
  }

  .ep-sys__col--1 { grid-column: 1 / 5; }
  .ep-sys__col--2 { grid-column: 5 / 8; }
  .ep-sys__col--3 { grid-column: 8 / 13; }

  .ep-sys__v {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
    font-size: 13px;
    line-height: 18px;
    font-weight: 500;
    color: var(--ep-ink-1);
    white-space: nowrap;
  }

  .ep-sys__m {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    column-gap: 8px;
    margin-top: 3px;
    padding-left: 14px;
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-3);
  }

  .ep-sys__m .ep-link {
    margin-left: 2px;
    font-size: 12px;
  }

  /* Compact proportions on smaller desktop windows (e.g. 800x600 = ~742x558 canvas) */
  @media (max-width: 960px), (max-height: 680px) {
    .ep-home-scroll {
      padding-inline: 28px;
    }

    .ep-head__title {
      font-size: 28px;
      line-height: 35px;
    }

    .ep-g12 {
      column-gap: 20px;
    }

    .ep-col__head .ep-h3 {
      font-size: 13px;
      white-space: nowrap;
    }

    .ep-col__more {
      font-size: 11.5px;
      white-space: nowrap;
    }

    .ep-cont__cover-btn :global(.ep-cont__cover) {
      height: clamp(150px, 27vh, 192px);
    }

    .ep-cont__title {
      font-size: clamp(18px, 2.3cqw, 21px);
      line-height: 25px;
    }

    .ep-head__acts {
      padding-bottom: 3px;
    }

    .ep-calfoot {
      margin-top: 6px;
      font-size: 10px;
    }

    .ep-item__t {
      font-size: 11.5px;
      line-height: 15px;
    }

    .ep-item__m {
      font-size: 10.5px;
      line-height: 14px;
    }

    .ep-item__plus,
    .ep-item__left {
      font-size: 12px;
      line-height: 16px;
    }

    .ep-item__left small,
    .ep-item__pct {
      font-size: 10.5px;
    }

    .ep-item__tx {
      padding-bottom: 3px;
    }

    .ep-item__line {
      bottom: 1px;
    }

    .ep-sys__v {
      margin-top: 4px;
      font-size: 11.5px;
    }

    .ep-sys__m {
      font-size: 10.5px;
    }
  }

  /* Only stack bands on ultra-narrow viewports below 640px canvas width */
  @container canvas (width < 640px) {
    .ep-head {
      flex-wrap: wrap;
      row-gap: 8px;
    }

    .ep-head__acts {
      margin-left: 0;
      padding-bottom: 0;
    }

    .ep-band {
      row-gap: 18px;
    }

    .ep-cont,
    .ep-habit {
      grid-column: 1 / -1;
    }

    .ep-cols {
      row-gap: 18px;
    }

    .ep-col--1,
    .ep-col--2,
    .ep-col--3,
    .ep-sys__col--1,
    .ep-sys__col--2,
    .ep-sys__col--3 {
      grid-column: 1 / -1;
    }
  }
</style>
