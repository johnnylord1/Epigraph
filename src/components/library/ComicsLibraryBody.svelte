<script module lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { createComicsLibraryCardVmCache } from "../../lib/library/comicsSection";

  let sessionComicsScrollTop = 0;
  const comicsCardVmCache = createComicsLibraryCardVmCache();
  const ENABLE_LIBRARY_PERF_LOGS = false;
</script>

<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { onMount, untrack, type ComponentProps } from "svelte";
  import { Books, CheckSquare, Folder, FolderSimplePlus, ShareNetwork, Trash, X } from "phosphor-svelte";
  import { createComicLibraryCardId } from "../../lib/library/cardIdentity";
  import {
    cacheLibraryCoverFromServer,
    findUncachedLibraryCovers,
    cacheSyncedComicCover,
    clearSessionLibraryCoverUrl,
    getCachedLibraryCoverUrl,
    getLibraryCoverProblem,
    promoteLibraryCover,
    getSessionLibraryCoverUrl,
    libraryCoverCacheKey,
    setSessionLibraryCoverUrl,
    type LibraryCoverProblem,
  } from "../../lib/library/coverCache";
  import { comicCoverHintIdentity, getSyncedComicCoverHints } from "../../lib/library/comicCoverHints";
  import {
    clearLibraryCoverFailed,
    createLibraryCoverStateKey,
    hasLibraryCoverFailed,
    markLibraryCoverFailed,
  } from "../../lib/library/coverFailure";
  import { computeLibraryLayout, measureListViewportHeight, type LibraryPreferredGridColumns, type LibraryViewMode } from "../../lib/libraryDisplay";
  import type { ComicsSectionVM, LibraryCardVM } from "../../lib/library/contracts";
  import {
    libraryRecentEmptyCopy,
    libraryTimelineDayLabels,
    type LibraryTimeline,
    type LibraryTimelineEntry,
  } from "../../lib/library/recents";
  import { getCategoryDisplayName } from "../../lib/library/categories";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import type { Category, Manga, Source } from "../../lib/types";
  import {
    openMangaDetail,
    setLibraryReturnToMangaId,
    setLibraryScrollTop,
    store,
  } from "../../store/state.svelte";
  import ContextMenu from "../shared/ContextMenu.svelte";
  import LibraryShareModal from "./LibraryShareModal.svelte";
  import LibraryConfirmRemovalModal from "./LibraryConfirmRemovalModal.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import VirtualLibraryCardGrid from "./VirtualLibraryCardGrid.svelte";
  import { estimateLibraryVirtualRowSize } from "../../lib/library/virtualGrid";

  type MenuEntry = ComponentProps<typeof ContextMenu>["items"][number];

  type Props = {
    vm: ComicsSectionVM;
    active?: boolean;
    mangas: Manga[];
    categories: Category[];
    categoryMangaMap: Map<number, Manga[]>;
    trackedCompletedIds?: ReadonlySet<number>;
    trackedChapterTotalsByMangaId?: ReadonlyMap<number, number>;
    sources?: Source[];
    renderLimit?: number;
    viewKey: string;
    viewMode?: LibraryViewMode;
    preferredColumns?: LibraryPreferredGridColumns;
    showProgress?: boolean;
    showOutline?: boolean;
    onRemoveFromLibrary?: (manga: Manga, options?: { deleteDownloads: boolean }) => Promise<void> | void;
    onResume?: (manga: Manga) => void;
    onAddToLibrary?: (manga: Manga) => Promise<void> | void;
    onDeleteAllDownloads?: (manga: Manga) => Promise<void> | void;
    onToggleCategory?: (manga: Manga, category: Category) => Promise<void> | void;
    onBulkRemoveFromLibrary?: (mangaIds: number[], options?: { deleteDownloads: boolean }) => Promise<void> | void;
    onBulkToggleCategory?: (mangaIds: number[], category: Category) => Promise<void> | void;
    onCreateAndAssign?: (manga: Manga) => Promise<void> | void;
    onCreateCategory?: () => Promise<void> | void;
    /** `serverOnly`: nothing is wrong with the cover, the server just does not answer yet. */
    onCoverErrorDetected?: (mangaId: number, serverOnly?: boolean) => void;
    coverRecoveryVersions?: ReadonlyMap<number, number>;
    coverCacheGeneration?: number;
    /** True when search, status or genre filters hide titles that exist. */
    filtersActive?: boolean;
    onClearFilters?: () => void;
    /** An open recent: `mangas` already holds its works in its order; this adds day rails and captions. */
    timeline?: LibraryTimeline | null;
  };

  let {
    vm,
    active = true,
    mangas,
    categories,
    categoryMangaMap,
    trackedCompletedIds = new Set(),
    trackedChapterTotalsByMangaId = new Map(),
    sources = [],
    renderLimit = 48,
    viewKey,
    viewMode = "grid",
    preferredColumns = "auto",
    showProgress = true,
    showOutline = true,
    onRemoveFromLibrary = async () => {},
    onResume = () => {},
    onAddToLibrary = async () => {},
    onDeleteAllDownloads = async () => {},
    onToggleCategory = async () => {},
    onBulkRemoveFromLibrary = undefined,
    onBulkToggleCategory = undefined,
    onCreateAndAssign = async () => {},
    onCreateCategory = async () => {},
    onCoverErrorDetected = () => {},
    coverRecoveryVersions = new Map(),
    coverCacheGeneration = 0,
    filtersActive = false,
    onClearFilters,
    timeline = null,
  }: Props = $props();

  let contentEl: HTMLDivElement | null = $state(null);
  // The list's real position, kept from its scroll events.
  let contentScrollTop = 0;
  let contentWidth = $state(0);
  let contentHeight = $state(0);
  let ctx: { x: number; y: number; manga: Manga } | null = $state(null);
  let emptyCtx: { x: number; y: number } | null = $state(null);
  let selectMode = $state(false);
  let selectedIds = $state(new Set<number>());
  let bulkWorking = $state(false);
  let bulkMoveOpen = $state(false);
  /** The works the Share dialog shows, in library order; null while it is closed. */
  let shareMangas = $state<Manga[] | null>(null);
  let pendingRemoval = $state.raw<Manga[] | null>(null);

  /** Opens the Share dialog for one work, for the featured work's menu above the grid. */
  export function shareWork(manga: Manga) {
    shareMangas = [manga];
  }

  let failedCoverKeys = $state(new Set<string>());
  let coverRetryCounts = $state(new Map<string, number>());
  let coverWakeAttemptedKeys = $state(new Set<string>());
  let cachedCoverUrls = $state(new Map<string, string>());
  let syncedCoverUrls = $state(new Map<number, string>());
  let coverCacheCheckedKeys = $state(new Set<string>());
  let prewarmStartIndex = $state(0);
  let prewarmEndIndex = $state(0);
  let viewStateReady = false;
  let previousViewKey: string | null = null;
  let previousActive = false;
  let pendingScrollRestore = false;
  let pendingCardRestore = false;
  let prevActiveMangaId: number | null = null;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let longPressedCardId: string | null = null;
  const coverRetryTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const coverRecoveryTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const coverCacheInflight = new Set<string>();
  /** The saved cover each work showed last. */
  const shownCoverUrls = new Map<number, string>();
  const pendingCachedCoverUrls = new Map<string, string>();
  const pendingCheckedCoverKeys = new Set<string>();
  const SLOW_COVER_RETRY_MS = 30_000;
  let coverCacheFlushTimer: ReturnType<typeof setTimeout> | null = null;
  let coverPrewarmQueue: Manga[] = [];
  const coverLookupMissedKeys = new Set<string>();
  let coverPrewarmRequest = 0;
  let coverPrewarmHandle: ReturnType<typeof setTimeout> | number | null = null;
  let coverPrewarmUsesIdleCallback = false;
  let lastCoverRecoveryVersions = new Map<number, number>();
  let lastLibraryCoverRetryVersion = store.libraryCoverRetry.version;
  let lastCoverCacheScopeKey = "";
  let scrollPersistTimer: ReturnType<typeof setTimeout> | null = null;
  let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingScrollTop = 0;
  let isScrolling = $state(false);
  let lastVisibleCardsBuildMs = 0;
  let lastVisibleCardsCount = 0;
  const mountStartedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  const lazyVirtualizeAfter = 48;

  const mangaByCardId = $derived(
    new Map(mangas.map((manga) => [createComicLibraryCardId(manga.id), manga])),
  );
  const sourcesById = $derived(new Map(sources.map((source) => [String(source.id), source])));

  const prewarmLimit = $derived(Math.max(1, renderLimit || 48));
  const layout = $derived(
    computeLibraryLayout({
      availableWidth: contentWidth,
      availableHeight: contentHeight,
      preferredColumns,
      mode: viewMode,
    }),
  );

  function syncContentWidth() {
    if (!contentEl) return;
    const nextWidth = contentEl.clientWidth;
    if (nextWidth > 0 && nextWidth !== contentWidth) contentWidth = nextWidth;
    const nextHeight = measureListViewportHeight(contentEl);
    if (nextHeight > 0 && nextHeight !== contentHeight) contentHeight = nextHeight;
  }
  // Card view models are built lazily by the grid; drop cached ones for titles no longer listed.
  $effect(() => {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    comicsCardVmCache.prune(mangas.map((manga) => manga.id));
    lastVisibleCardsBuildMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - start;
    lastVisibleCardsCount = mangas.length;
  });

  function getComicsCardVm(manga: Manga) {
    const waiting = isCoverPending(manga);
    // A work whose cover changed keeps the one it shows until the new one is here, or for good if it never comes.
    const coverSrc = !waiting && hasUsableCover(manga) ? getCoverSrc(manga) : shownCoverUrls.get(manga.id) ?? null;
    const coverPending = waiting && !coverSrc;
    return comicsCardVmCache.get(manga, {
      cropCovers: store.settings.libraryCropCovers,
      selectedIds,
      trackedCompletedIds,
      trackedChapterTotalsByMangaId,
      sourcesById,
      coverSrcOverride: coverSrc,
      coverPending,
    });
  }

  function getComicsCardAt(index: number) {
    const manga = mangas[index];
    return manga ? withTimelineCaption(getComicsCardVm(manga)) : null;
  }

  const timelineEntryByCardId = $derived(
    timeline ? new Map(timeline.entries.map((entry) => [entry.cardId, entry])) : null,
  );
  const timelineDayLabels = $derived(
    timeline ? libraryTimelineDayLabels(mangas.map((manga) => createComicLibraryCardId(manga.id)), timeline) : null,
  );
  const timelineEmptyCopy = $derived(timeline ? libraryRecentEmptyCopy(timeline.recent, store.settings) : null);
  // The cached card stays the same object while its caption does, so visible cards don't rerender on scroll.
  const timelineCards = new Map<string, { base: LibraryCardVM; entry: LibraryTimelineEntry; card: LibraryCardVM }>();

  function withTimelineCaption(card: LibraryCardVM): LibraryCardVM {
    const entry = timelineEntryByCardId?.get(card.id);
    if (!entry) return card;
    const cached = timelineCards.get(card.id);
    if (cached && cached.base === card && cached.entry === entry) return cached.card;
    const next = { ...card, timelineCaption: { lead: entry.lead, detail: entry.detail, note: entry.note } };
    timelineCards.set(card.id, { base: card, entry, card: next });
    return next;
  }

  function getComicsCardIdAt(index: number) {
    const manga = mangas[index];
    return manga ? createComicLibraryCardId(manga.id) : String(index);
  }

  function logLibraryPerf(label: string, data: Record<string, unknown> = {}) {
    if (!ENABLE_LIBRARY_PERF_LOGS) return;
    console.info(`[LibraryPerf] ${label}`, data);
  }

  function scheduleGridVisiblePerfLog(reason: string) {
    if (!ENABLE_LIBRARY_PERF_LOGS) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        logLibraryPerf(`Comics ${reason}`, {
          cards: lastVisibleCardsCount,
          vmBuildMs: Number(lastVisibleCardsBuildMs.toFixed(2)),
          mountToGridMs: Number((now - mountStartedAt).toFixed(2)),
          domNodes: contentEl?.querySelectorAll("*").length ?? 0,
          scrollTop: contentEl?.scrollTop ?? 0,
        });
      });
    });
  }

  function enterSelectMode(id?: number) {
    selectMode = true;
    if (id !== undefined) selectedIds = new Set([id]);
  }

  function exitSelectMode() {
    selectMode = false;
    selectedIds = new Set();
    bulkMoveOpen = false;
    clearLongPress();
    longPressedCardId = null;
  }

  function toggleSelect(id: number) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedIds = next;
    if (next.size === 0) exitSelectMode();
  }

  function selectAll() {
    selectedIds = new Set(mangas.map((manga) => manga.id));
  }

  function onCardPointerDown(cardId: string, event: PointerEvent) {
    clearLongPress();
    longPressedCardId = null;
    if (selectMode) return;
    const manga = mangaByCardId.get(cardId);
    if (!manga || event.button !== 0) return;
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      longPressedCardId = cardId;
      enterSelectMode(manga.id);
    }, 500);
  }

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function onOpenCard(cardId: string, event: MouseEvent | KeyboardEvent) {
    clearLongPress();
    if (event instanceof MouseEvent && longPressedCardId === cardId) {
      longPressedCardId = null;
      return;
    }
    const manga = mangaByCardId.get(cardId);
    if (!manga) return;

    if (selectMode) {
      toggleSelect(manga.id);
      return;
    }

    if (event instanceof MouseEvent && (event.metaKey || event.ctrlKey || event.shiftKey)) {
      event.preventDefault();
      enterSelectMode(manga.id);
      return;
    }

    openMangaDetail(manga);
  }

  function resumeComicCard(cardId: string) {
    const manga = mangaByCardId.get(cardId);
    if (manga) onResume(manga);
  }

  async function bulkMoveToCategory(category: Category) {
    bulkWorking = true;
    bulkMoveOpen = false;
    try {
      if (onBulkToggleCategory) {
        await onBulkToggleCategory([...selectedIds], category);
      } else {
        for (const id of selectedIds) {
          const manga = mangas.find((entry) => entry.id === id);
          if (manga) await onToggleCategory(manga, category);
        }
      }
    } finally {
      bulkWorking = false;
      exitSelectMode();
    }
  }

  function askBulkRemoval() {
    const selected = mangas.filter((manga) => selectedIds.has(manga.id));
    if (selected.length) pendingRemoval = selected;
  }

  async function removePending(options: { deleteDownloads: boolean }) {
    const removal = pendingRemoval;
    pendingRemoval = null;
    if (!removal) return;
    if (!selectMode) {
      await onRemoveFromLibrary(removal[0], options);
      return;
    }
    bulkWorking = true;
    try {
      if (onBulkRemoveFromLibrary) {
        await onBulkRemoveFromLibrary(removal.map((manga) => manga.id), options);
      } else {
        for (const manga of removal) await onRemoveFromLibrary(manga, options);
      }
    } finally {
      bulkWorking = false;
      exitSelectMode();
    }
  }

  function handleCoverError(cardId: string) {
    const manga = mangaByCardId.get(cardId);
    if (!manga) return;
    const coverKey = getCoverStateKey(manga);
    const wasShown = shownCoverUrls.delete(manga.id);
    if (isCoverFailed(manga)) {
      if (wasShown) showCoverFailed(coverKey);
      return;
    }

    if (cachedCoverUrls.has(coverKey)) {
      const nextCached = new Map(cachedCoverUrls);
      nextCached.delete(coverKey);
      cachedCoverUrls = nextCached;
      clearSessionLibraryCoverUrl(coverCacheScope(), manga);
    }

    if (!coverWakeAttemptedKeys.has(coverKey)) {
      const nextWakeAttempted = new Set(coverWakeAttemptedKeys);
      nextWakeAttempted.add(coverKey);
      coverWakeAttemptedKeys = nextWakeAttempted;
      onCoverErrorDetected(manga.id);
    }

    showCoverFailed(coverKey);
  }

  function showCoverFailed(coverKey: string) {
    markLibraryCoverFailed(coverKey);
    failedCoverKeys = new Set(failedCoverKeys).add(coverKey);
  }

  function clearCoverFailed(coverKey: string) {
    clearLibraryCoverFailed(coverKey);
    if (!failedCoverKeys.has(coverKey)) return;
    const nextFailed = new Set(failedCoverKeys);
    nextFailed.delete(coverKey);
    failedCoverKeys = nextFailed;
  }

  /**
   * A cover the server refused, or never brought, shows as missing right away. It is asked for once
   * more in the background: after the source gave the work's current address, or a while later when
   * the server was only slow.
   */
  function handleCoverProblem(manga: Manga, coverKey: string, problem: LibraryCoverProblem) {
    // Waking the server is not yet asking for this cover, so it does not use up its second try.
    const attemptKey = problem === "offline" ? `${coverKey}::offline` : coverKey;
    const firstTime = !coverWakeAttemptedKeys.has(attemptKey);
    if (firstTime) coverWakeAttemptedKeys = new Set(coverWakeAttemptedKeys).add(attemptKey);
    if (problem === "offline") {
      if (firstTime) onCoverErrorDetected(manga.id, true);
      return;
    }
    showCoverFailed(coverKey);
    pendingCheckedCoverKeys.add(coverKey);
    scheduleCoverCacheFlush();
    if (!firstTime) return;
    if (problem === "slow") {
      coverRetryTimers.set(manga.id, setTimeout(() => {
        coverRetryTimers.delete(manga.id);
        void loadCachedCoverForManga(manga, true, true);
      }, SLOW_COVER_RETRY_MS));
    } else if (manga.source) {
      onCoverErrorDetected(manga.id);
    }
  }

  function handleCoverLoad(cardId: string) {
    const manga = mangaByCardId.get(cardId);
    if (!manga) return;
    const coverKey = getCoverStateKey(manga);

    if (coverRetryTimers.has(manga.id)) {
      clearTimeout(coverRetryTimers.get(manga.id)!);
      coverRetryTimers.delete(manga.id);
    }

    if (isCoverFailed(manga)) clearCoverFailed(coverKey);

    if (coverRecoveryTimers.has(manga.id)) {
      clearTimeout(coverRecoveryTimers.get(manga.id)!);
      coverRecoveryTimers.delete(manga.id);
    }

    if (coverRetryCounts.has(coverKey)) {
      const nextRetries = new Map(coverRetryCounts);
      nextRetries.delete(coverKey);
      coverRetryCounts = nextRetries;
    }

    if (coverWakeAttemptedKeys.has(coverKey)) {
      const nextWakeAttempted = new Set(coverWakeAttemptedKeys);
      nextWakeAttempted.delete(coverKey);
      coverWakeAttemptedKeys = nextWakeAttempted;
    }

  }

  function hasUsableCover(manga: Manga): boolean {
    return (!!manga.thumbnailUrl || syncedCoverUrls.has(manga.id)) && !isCoverFailed(manga);
  }

  /**
   * The app itself fetches the covers and hands the page a local file. The page only asks the server
   * directly once the app could not: it has six connections there, and a few covers whose site is gone
   * held them all for a minute while the good ones waited.
   */
  function isCoverPending(manga: Manga): boolean {
    if (!manga.thumbnailUrl || /^(data|blob):/i.test(manga.thumbnailUrl) || isCoverFailed(manga)) return false;
    const coverKey = getCoverStateKey(manga);
    return !coverCacheCheckedKeys.has(coverKey)
      && !cachedCoverUrls.has(coverKey)
      && !coverRetryCounts.has(coverKey)
      && !getSessionLibraryCoverUrl(coverCacheScope(), manga);
  }

  function getCoverStateKey(manga: Manga): string {
    return createLibraryCoverStateKey(manga, coverScopeKey());
  }

  function isCoverFailed(manga: Manga): boolean {
    const coverKey = getCoverStateKey(manga);
    if (cachedCoverUrls.has(coverKey)) return false;
    if (failedCoverKeys.has(coverKey) || hasLibraryCoverFailed(coverKey)) return true;
    const problem = getLibraryCoverProblem(coverCacheScope(), manga);
    return problem === "refused" || problem === "slow";
  }

  function getCoverSrc(manga: Manga): string {
    if (!manga.thumbnailUrl) return syncedCoverUrls.get(manga.id) ?? "";
    const coverKey = getCoverStateKey(manga);
    const retry = coverRetryCounts.get(coverKey) ?? 0;
    if (retry === 0) {
      const cached = cachedCoverUrls.get(coverKey);
      if (cached) return cached;
      const sessionCached = getSessionLibraryCoverUrl(coverCacheScope(), manga);
      if (sessionCached) return sessionCached;
    }
    const direct = resolveMangaCoverUrl(manga, {
      context: "library",
      persistence: "persistent",
      cacheGeneration: coverCacheGeneration,
    });
    // Inline covers (data:/blob:) cannot carry query params; appending one corrupts the payload.
    if (!direct || /^(data|blob):/i.test(direct)) return direct ?? "";
    const params = [
      `epigraph_cover_recovery=${coverRecoveryVersions.get(manga.id) ?? 0}`,
    ];
    if (retry > 0) params.push(`epigraph_cover_retry=${retry}`);
    return direct ? `${direct}${direct.includes("?") ? "&" : "?"}${params.join("&")}` : "";
  }

  function coverCacheScope() {
    return {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
      coverCacheGeneration,
    };
  }

  function coverScopeKey() {
    return `${store.runtimeResolvedLocalProfileId ?? ""}::${store.runtimeServerUrl ?? ""}::${coverCacheGeneration}`;
  }

  async function loadCachedCoverForManga(manga: Manga, knownMissing = false, askAgain = false, visible = false) {
    const scope = coverCacheScope();
    const key = libraryCoverCacheKey(scope, manga);
    const coverKey = getCoverStateKey(manga);
    if (coverCacheInflight.has(key)) {
      if (visible) promoteLibraryCover(scope, manga);
      return;
    }
    const known = askAgain ? null : getLibraryCoverProblem(scope, manga);
    if (known && known !== "offline") {
      handleCoverProblem(manga, coverKey, known);
      return;
    }
    coverCacheInflight.add(key);
    try {
      const cached = (knownMissing ? null : await getCachedLibraryCoverUrl(scope, manga))
        ?? await cacheLibraryCoverFromServer(scope, manga, visible);
      if (coverKey !== getCoverStateKey(manga)) return;
      if (cached) {
        const decoded = await decodeCoverUrl(cached);
        if (coverKey !== getCoverStateKey(manga)) return;
        if (decoded) {
          pendingCachedCoverUrls.set(coverKey, cached);
          shownCoverUrls.set(manga.id, cached);
          setSessionLibraryCoverUrl(scope, manga, cached);
          clearCoverFailed(coverKey);
        }
      } else {
        const problem = getLibraryCoverProblem(scope, manga);
        if (problem) {
          handleCoverProblem(manga, coverKey, problem);
          return;
        }
      }
      // Asked once: the card still loads its cover by itself, and a new cover or cache generation
      // asks again. Otherwise each batch of covers would ask again for all the missing ones.
      pendingCheckedCoverKeys.add(coverKey);
      scheduleCoverCacheFlush();
    } finally {
      coverCacheInflight.delete(key);
    }
  }

  async function decodeCoverUrl(url: string): Promise<boolean> {
    if (typeof Image === "undefined") return true;
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    if (typeof image.decode !== "function") return true;
    try {
      await image.decode();
      return true;
    } catch {
      return await new Promise<boolean>((resolve) => {
        image.onload = () => resolve(true);
        image.onerror = () => resolve(false);
        setTimeout(() => resolve(false), 1200);
      });
    }
  }

  function scheduleCoverCacheFlush() {
    if (coverCacheFlushTimer !== null) return;
    coverCacheFlushTimer = setTimeout(flushCoverCacheUpdates, isScrolling ? 220 : 80);
  }

  function flushCoverCacheUpdates() {
    coverCacheFlushTimer = null;
    if (isScrolling) {
      scheduleCoverCacheFlush();
      return;
    }
    if (!pendingCachedCoverUrls.size && !pendingCheckedCoverKeys.size) return;

    if (pendingCachedCoverUrls.size) {
      const nextCached = new Map(cachedCoverUrls);
      for (const [coverKey, url] of pendingCachedCoverUrls) nextCached.set(coverKey, url);
      pendingCachedCoverUrls.clear();
      cachedCoverUrls = nextCached;
    }

    if (pendingCheckedCoverKeys.size) {
      const nextChecked = new Set(coverCacheCheckedKeys);
      for (const coverKey of pendingCheckedCoverKeys) nextChecked.add(coverKey);
      pendingCheckedCoverKeys.clear();
      coverCacheCheckedKeys = nextChecked;
    }
  }

  function clearCoverPrewarmSchedule() {
    coverPrewarmRequest += 1;
    if (coverPrewarmHandle === null) return;
    if (
      coverPrewarmUsesIdleCallback
      && typeof window !== "undefined"
      && typeof window.cancelIdleCallback === "function"
    ) {
      window.cancelIdleCallback(coverPrewarmHandle as number);
    } else {
      clearTimeout(coverPrewarmHandle as ReturnType<typeof setTimeout>);
    }
    coverPrewarmHandle = null;
    coverPrewarmUsesIdleCallback = false;
  }

  function scheduleNextCoverPrewarmBatch() {
    if (coverPrewarmHandle !== null || coverPrewarmQueue.length === 0) return;

    const run = () => {
      coverPrewarmHandle = null;
      coverPrewarmUsesIdleCallback = false;
      if (isScrolling) {
        scheduleNextCoverPrewarmBatch();
        return;
      }
      const batch = coverPrewarmQueue.splice(0, 4);
      for (const manga of batch) {
        void loadCachedCoverForManga(manga, coverLookupMissedKeys.has(getCoverStateKey(manga)));
      }
      scheduleNextCoverPrewarmBatch();
    };

    if (
      typeof window !== "undefined"
      && typeof window.requestIdleCallback === "function"
    ) {
      coverPrewarmUsesIdleCallback = true;
      coverPrewarmHandle = window.requestIdleCallback(run, { timeout: 300 });
      return;
    }

    coverPrewarmUsesIdleCallback = false;
    coverPrewarmHandle = setTimeout(run, 32);
  }

  function mangaIdsOnScreen(): Set<number> {
    const ids = new Set<number>();
    if (!contentEl) return ids;
    const view = contentEl.getBoundingClientRect();
    for (const card of contentEl.querySelectorAll<HTMLElement>("[data-card-id]")) {
      const { top, bottom } = card.getBoundingClientRect();
      const manga = bottom > view.top && top < view.bottom ? mangaByCardId.get(card.dataset.cardId ?? "") : undefined;
      if (manga) ids.add(manga.id);
    }
    return ids;
  }

  function scheduleCoverPrewarm(mangasToPrewarm: Manga[]) {
    clearCoverPrewarmSchedule();
    coverPrewarmQueue = [];
    if (!mangasToPrewarm.length) return;
    const start = () => {
      // The covers on screen that the server still has to bring go first, without waiting for idle time.
      const isMissing = (manga: Manga) => coverLookupMissedKeys.has(getCoverStateKey(manga));
      const onScreen = mangasToPrewarm.some(isMissing) ? mangaIdsOnScreen() : null;
      const isNext = (manga: Manga) => onScreen !== null && onScreen.has(manga.id) && isMissing(manga);
      for (const manga of mangasToPrewarm) if (isNext(manga)) void loadCachedCoverForManga(manga, true, false, true);
      coverPrewarmQueue = mangasToPrewarm.filter((manga) => !isNext(manga));
      scheduleNextCoverPrewarmBatch();
    };
    // One native lookup answers for the whole window, once per cover; the covers it finds are then
    // decoded in small idle batches, and only the missing ones go to the server.
    const unasked = mangasToPrewarm.filter((manga) => !coverLookupMissedKeys.has(getCoverStateKey(manga)));
    if (!unasked.length) {
      start();
      return;
    }
    const request = coverPrewarmRequest;
    void findUncachedLibraryCovers(coverCacheScope(), unasked).then((missing) => {
      if (request !== coverPrewarmRequest) return;
      for (const manga of missing) coverLookupMissedKeys.add(getCoverStateKey(manga));
      start();
    });
  }

  function handleContentScroll() {
    if (!contentEl) return;
    contentScrollTop = contentEl.scrollTop;
    if (!active) return;
    scheduleScrollTopPersistence(contentScrollTop);
  }

  function scheduleScrollTopPersistence(scrollTop: number) {
    sessionComicsScrollTop = scrollTop;
    isScrolling = true;
    pendingScrollTop = scrollTop;

    if (scrollIdleTimer !== null) clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => {
      scrollIdleTimer = null;
      isScrolling = false;
    }, 160);

    if (Math.abs(scrollTop - store.libraryScrollTop) < 24) return;
    if (scrollPersistTimer !== null) clearTimeout(scrollPersistTimer);
    scrollPersistTimer = setTimeout(() => {
      scrollPersistTimer = null;
      setLibraryScrollTop(pendingScrollTop);
    }, 180);
  }

  function restoreContentScrollTop(targetTop: number) {
    if (targetTop <= 0) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!active || !contentEl) return;
        if (Math.abs(contentEl.scrollTop - targetTop) < 2) return;
        if (typeof contentEl.scrollTo === "function") {
          contentEl.scrollTo({ top: targetTop });
        } else {
          contentEl.scrollTop = targetTop;
        }
      });
    });
  }

  function scrollToMangaIndex(mangaIndex: number) {
    if (!contentEl || mangaIndex < 0) return;
    const rowIndex = Math.floor(mangaIndex / Math.max(1, layout.effectiveColumns));
    const targetTop = rowIndex * estimateLibraryVirtualRowSize(viewMode, layout.listRowHeight);
    if (typeof contentEl.scrollTo === "function") {
      contentEl.scrollTo({ top: targetTop });
    } else {
      contentEl.scrollTop = targetTop;
    }
  }

  function restoreCardIntoView(targetId: number, attempts = 0) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!active || !contentEl) return;
        const card = contentEl.querySelector<HTMLElement>(`[data-card-id="${createComicLibraryCardId(targetId)}"]`);
        if (card) {
          card.scrollIntoView({ block: "center", inline: "nearest" });
          pendingCardRestore = false;
          return;
        }

        const mangaIndex = mangas.findIndex((entry) => entry.id === targetId);
        if (mangaIndex >= 0 && attempts === 0) {
          scrollToMangaIndex(mangaIndex);
          restoreCardIntoView(targetId, attempts + 1);
          return;
        }

        if (attempts < 6) {
          restoreCardIntoView(targetId, attempts + 1);
          return;
        }

        pendingCardRestore = false;
      });
    });
  }

  function handleVisibleRangeChange(startIndex: number, endIndex: number) {
    if (prewarmStartIndex === startIndex && prewarmEndIndex === endIndex) return;
    prewarmStartIndex = startIndex;
    prewarmEndIndex = endIndex;
  }

  function openCtx(cardId: string, event: MouseEvent) {
    const manga = mangaByCardId.get(cardId);
    if (!manga) return;
    if (selectMode) {
      toggleSelect(manga.id);
      return;
    }
    event.preventDefault();
    ctx = { x: event.clientX, y: event.clientY, manga };
  }

  function buildCtxItems(manga: Manga): MenuEntry[] {
    const categoryEntries: MenuEntry[] = categories.map((category) => {
      const inCategory = (categoryMangaMap.get(category.id) ?? []).some((entry) => entry.id === manga.id);
      return {
        label: inCategory
          ? translate("library.category.removeFrom", { name: getCategoryDisplayName(category) })
          : translate("library.category.addTo", { name: getCategoryDisplayName(category) }),
        icon: Folder,
        onClick: () => onToggleCategory(manga, category),
      };
    });

    // Destructive items close the menu, as in every other menu; Add to library stays first.
    return [
      ...(manga.inLibrary
        ? []
        : ([
            { label: translate("ui_addToLibrary"), icon: Books, onClick: () => void onAddToLibrary(manga) },
            { separator: true },
          ] as MenuEntry[])),
      { label: translate("ui_selectThisWork"), icon: CheckSquare, onClick: () => enterSelectMode(manga.id) },
      ...(categoryEntries.length ? ([{ separator: true } as MenuEntry, ...categoryEntries]) : []),
      { separator: true },
      { label: translate("ui_newFolder"), icon: FolderSimplePlus, onClick: () => onCreateAndAssign(manga) },
      { separator: true },
      {
        label: translate("ui_deleteAllDownloads"),
        icon: Trash,
        danger: true,
        disabled: !(manga.downloadCount && manga.downloadCount > 0),
        onClick: () => onDeleteAllDownloads(manga),
      },
      ...(manga.inLibrary
        ? ([{ label: translate("ui_removeFromLibrary"), icon: Books, danger: true, onClick: () => { pendingRemoval = [manga]; } }] as MenuEntry[])
        : []),
    ];
  }

  function buildEmptyCtx(): MenuEntry[] {
    return [{
      label: translate("ui_newFolder"),
      icon: FolderSimplePlus,
      onClick: () => onCreateCategory(),
    }];
  }

  $effect(() => {
    if (!active) {
      coverPrewarmQueue = [];
      clearCoverPrewarmSchedule();
      return;
    }

    const profileId = store.runtimeResolvedLocalProfileId;
    const serverUrl = store.runtimeServerUrl;
    const scopeKey = `${profileId ?? ""}::${serverUrl ?? ""}::${coverCacheGeneration}`;
    if (lastCoverCacheScopeKey && lastCoverCacheScopeKey !== scopeKey) {
      comicsCardVmCache.clear();
      cachedCoverUrls = new Map();
      shownCoverUrls.clear();
      syncedCoverUrls = new Map();
      coverCacheCheckedKeys = new Set();
      failedCoverKeys = new Set();
      coverRetryCounts = new Map();
      coverWakeAttemptedKeys = new Set();
      coverCacheInflight.clear();
      coverLookupMissedKeys.clear();
      pendingCachedCoverUrls.clear();
      pendingCheckedCoverKeys.clear();
      if (coverCacheFlushTimer !== null) {
        clearTimeout(coverCacheFlushTimer);
        coverCacheFlushTimer = null;
      }
      coverPrewarmQueue = [];
      clearCoverPrewarmSchedule();
    }
    lastCoverCacheScopeKey = scopeKey;
    const visibleEnd = Math.max(prewarmEndIndex, Math.min(mangas.length, prewarmLimit));
    const visiblePrewarmMangas = mangas.slice(prewarmStartIndex, visibleEnd);
    const missingVisibleCovers = visiblePrewarmMangas.filter((manga) => (
      !manga.thumbnailUrl && comicCoverHintIdentity(manga)
    ));
    if (missingVisibleCovers.length) {
      const requestedProfileId = profileId;
      const requestedScopeKey = scopeKey;
      void getSyncedComicCoverHints(requestedProfileId, missingVisibleCovers, serverUrl).then(async (hints) => {
        if (requestedScopeKey !== `${store.runtimeResolvedLocalProfileId ?? ""}::${store.runtimeServerUrl ?? ""}::${coverCacheGeneration}`) return;
        const candidates = missingVisibleCovers.flatMap((manga) => {
          const identity = comicCoverHintIdentity(manga);
          const url = identity ? hints.get(identity) : null;
          return identity && url ? [{ manga, identity, url }] : [];
        });
        for (let start = 0; start < candidates.length; start += 6) {
          const batch = candidates.slice(start, start + 6);
          const cached = await Promise.all(batch.map(({ manga, identity, url }) => cacheSyncedComicCover({
            profileId: requestedProfileId,
            serverUrl,
            coverCacheGeneration,
          }, manga, identity, url)));
          if (requestedScopeKey !== `${store.runtimeResolvedLocalProfileId ?? ""}::${store.runtimeServerUrl ?? ""}::${coverCacheGeneration}`) return;
          const next = new Map(syncedCoverUrls);
          let changed = false;
          batch.forEach(({ manga }, index) => {
            const cachedUrl = cached[index];
            if (cachedUrl && next.get(manga.id) !== cachedUrl) {
              next.set(manga.id, cachedUrl);
              changed = true;
            }
          });
          if (changed) {
            syncedCoverUrls = next;
            comicsCardVmCache.clear();
          }
        }
      });
    }
    const queuedForCache: Manga[] = [];
    for (const manga of visiblePrewarmMangas) {
      const coverKey = getCoverStateKey(manga);
      if (
        !manga.thumbnailUrl
        || isCoverFailed(manga)
        || cachedCoverUrls.has(coverKey)
        || coverCacheCheckedKeys.has(coverKey)
        || (coverRetryCounts.get(coverKey) ?? 0) > 0
      ) continue;
      queuedForCache.push(manga);
    }
    scheduleCoverPrewarm(queuedForCache);
  });

  $effect(() => {
    const changedIds: number[] = [];
    for (const [mangaId, version] of coverRecoveryVersions) {
      if ((lastCoverRecoveryVersions.get(mangaId) ?? 0) !== version) {
        changedIds.push(mangaId);
      }
    }
    lastCoverRecoveryVersions = new Map(coverRecoveryVersions);
    if (!changedIds.length) return;
    const onScreen = mangaIdsOnScreen();

    const nextFailures = new Set(failedCoverKeys);
    const nextRetries = new Map(coverRetryCounts);
    for (const mangaId of changedIds) {
      const manga = mangas.find((entry) => entry.id === mangaId);
      if (!manga) continue;
      const coverKey = getCoverStateKey(manga);
      const retryTimer = coverRetryTimers.get(mangaId);
      if (retryTimer) {
        clearTimeout(retryTimer);
        coverRetryTimers.delete(mangaId);
      }
      const recoveryTimer = coverRecoveryTimers.get(mangaId);
      if (recoveryTimer) {
        clearTimeout(recoveryTimer);
        coverRecoveryTimers.delete(mangaId);
      }
      const scope = coverCacheScope();
      // Asked for natively and maybe already on its way or here; the card's own request would be slower.
      if (getLibraryCoverProblem(scope, manga) || isCoverPending(manga) || getSessionLibraryCoverUrl(scope, manga)) {
        void loadCachedCoverForManga(manga, coverLookupMissedKeys.has(coverKey), true, onScreen.has(mangaId));
        continue;
      }
      const attempts = nextRetries.get(coverKey) ?? 0;
      if (attempts < 1) {
        clearLibraryCoverFailed(coverKey);
        nextFailures.delete(coverKey);
        nextRetries.set(coverKey, attempts + 1);
      }
    }
    failedCoverKeys = nextFailures;
    coverRetryCounts = nextRetries;
  });

  $effect(() => {
    const request = store.libraryCoverRetry;
    if (request.version === lastLibraryCoverRetryVersion) return;
    lastLibraryCoverRetryVersion = request.version;
    if (!request.mangaIds.length) return;

    untrack(() => {
      const onScreen = active ? mangaIdsOnScreen() : new Set<number>();
      let nextFailures: Set<string> | null = null;
      let nextChecked: Set<string> | null = null;
      let nextWake: Set<string> | null = null;

      for (const mangaId of request.mangaIds) {
        const retryTimer = coverRetryTimers.get(mangaId);
        if (retryTimer) {
          clearTimeout(retryTimer);
          coverRetryTimers.delete(mangaId);
        }
        const manga = mangas.find((entry) => entry.id === mangaId);
        if (!manga) continue;
        const coverKey = getCoverStateKey(manga);
        if (onScreen.has(mangaId)) {
          // Visible cards keep their icon steady while retrying; off-screen ones retry lazily when scrolled to.
          void loadCachedCoverForManga(manga, true, true, true);
          continue;
        }
        clearLibraryCoverFailed(coverKey);
        coverLookupMissedKeys.delete(coverKey);
        if (failedCoverKeys.has(coverKey)) {
          nextFailures ??= new Set(failedCoverKeys);
          nextFailures.delete(coverKey);
        }
        if (coverCacheCheckedKeys.has(coverKey)) {
          nextChecked ??= new Set(coverCacheCheckedKeys);
          nextChecked.delete(coverKey);
        }
        if (coverWakeAttemptedKeys.has(coverKey)) {
          nextWake ??= new Set(coverWakeAttemptedKeys);
          nextWake.delete(coverKey);
        }
      }

      if (nextFailures) failedCoverKeys = nextFailures;
      if (nextChecked) coverCacheCheckedKeys = nextChecked;
      if (nextWake) coverWakeAttemptedKeys = nextWake;
    });
  });

  $effect(() => {
    const nextViewKey = viewKey;
    if (!viewStateReady) {
      viewStateReady = true;
      previousViewKey = nextViewKey;
      return;
    }
    if (nextViewKey === previousViewKey) return;
    previousViewKey = nextViewKey;

    exitSelectMode();
    prewarmStartIndex = 0;
    prewarmEndIndex = Math.min(mangas.length, prewarmLimit);
    sessionComicsScrollTop = 0;
    if (active) {
      setLibraryScrollTop(0);
      // Scrolling lays out the whole new list on the spot, so skip it when already at the top.
      if (contentScrollTop !== 0 && typeof contentEl?.scrollTo === "function") contentEl.scrollTo({ top: 0 });
    }
  });

  $effect(() => {
    const activeMangaId = store.activeManga?.id ?? null;

    if (active && activeMangaId !== null && contentEl) {
      clearLongPress();
      // The scroll handler already tracked this; asking the element would lay out the opening page twice.
      setLibraryScrollTop(contentScrollTop);
      setLibraryReturnToMangaId(activeMangaId);
    }

    if (prevActiveMangaId !== null && activeMangaId === null) {
      pendingScrollRestore = store.libraryScrollTop > 0;
      pendingCardRestore = !pendingScrollRestore && store.libraryReturnToMangaId !== null;
    }

    prevActiveMangaId = activeMangaId;
  });

  $effect(() => {
    if (!active || !pendingScrollRestore || vm.loading || !contentEl || store.activeManga) return;

    const targetTop = store.libraryScrollTop > 0 ? store.libraryScrollTop : sessionComicsScrollTop;
    if (targetTop <= 0) {
      pendingScrollRestore = false;
      return;
    }

    restoreContentScrollTop(targetTop);
    pendingScrollRestore = false;
    pendingCardRestore = false;
  });

  $effect(() => {
    if (!active || !pendingCardRestore || vm.loading || !contentEl || store.activeManga) return;

    const targetId = store.libraryReturnToMangaId;
    if (targetId === null) {
      pendingCardRestore = false;
      return;
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        restoreCardIntoView(targetId);
      });
    });
  });

  $effect(() => {
    if (!active || !contentEl) {
      previousActive = false;
      return;
    }
    if (previousActive) return;
    previousActive = true;

    const targetTop = sessionComicsScrollTop > 0 ? sessionComicsScrollTop : store.libraryScrollTop;
    if (targetTop > 0) {
      restoreContentScrollTop(targetTop);
    } else if (store.libraryReturnToMangaId !== null) {
      pendingCardRestore = true;
    }
  });

  $effect(() => {
    if (!active || vm.loading || !contentEl) return;
    mangas.length;
    scheduleGridVisiblePerfLog("grid visible");
  });

  $effect(() => {
    const el = contentEl;
    if (!active || !el) return;

    // The observer reports once on start, after layout and before paint, so nothing is read here.
    if (typeof ResizeObserver !== "undefined") {
      const resizeObserver = new ResizeObserver(syncContentWidth);
      resizeObserver.observe(el);
      return () => resizeObserver.disconnect();
    }

    let firstFrame: number | null = null;
    let secondFrame: number | null = null;
    syncContentWidth();
    window.addEventListener("resize", syncContentWidth, { passive: true });
    window.visualViewport?.addEventListener("resize", syncContentWidth, { passive: true });
    firstFrame = requestAnimationFrame(() => {
      firstFrame = null;
      syncContentWidth();
      secondFrame = requestAnimationFrame(() => {
        secondFrame = null;
        syncContentWidth();
      });
    });

    return () => {
      window.removeEventListener("resize", syncContentWidth);
      window.visualViewport?.removeEventListener("resize", syncContentWidth);
      if (firstFrame !== null) cancelAnimationFrame(firstFrame);
      if (secondFrame !== null) cancelAnimationFrame(secondFrame);
    };
  });

  onMount(() => {
    let longTaskObserver: PerformanceObserver | null = null;
    let longTaskCount = 0;

    function onKeyDown(event: KeyboardEvent) {
      // The Share dialog handles its own keys while it is open.
      if (!active || shareMangas) return;
      if (event.key === "Escape" && selectMode && !pendingRemoval && !shareMangas) exitSelectMode();
      if ((event.key === "a" && (event.metaKey || event.ctrlKey)) && selectMode) {
        event.preventDefault();
        selectAll();
      }
    }

    queueMicrotask(() => {
      if (store.libraryScrollTop > 0) {
        pendingScrollRestore = true;
      } else if (sessionComicsScrollTop > 0) {
        pendingScrollRestore = true;
      }
      if (store.libraryScrollTop <= 0 && store.libraryReturnToMangaId !== null) {
        pendingCardRestore = true;
      }

      scheduleGridVisiblePerfLog("mount");
    });

    if (
      ENABLE_LIBRARY_PERF_LOGS
      && typeof PerformanceObserver !== "undefined"
    ) {
      try {
        longTaskObserver = new PerformanceObserver((list) => {
          longTaskCount += list.getEntries().length;
          logLibraryPerf("Comics long tasks", { count: longTaskCount });
        });
        longTaskObserver.observe({ entryTypes: ["longtask"] });
      } catch {
        longTaskObserver = null;
      }
    }

    logLibraryPerf("Comics mounted", {
      cards: mangas.length,
      active,
      cacheGeneration: coverCacheGeneration,
    });

    window.addEventListener("keydown", onKeyDown);

    return () => {
      clearLongPress();
      for (const timer of coverRetryTimers.values()) clearTimeout(timer);
      coverRetryTimers.clear();
      for (const timer of coverRecoveryTimers.values()) clearTimeout(timer);
      coverRecoveryTimers.clear();
      if (contentEl) sessionComicsScrollTop = contentEl.scrollTop;
      coverPrewarmQueue = [];
      pendingCachedCoverUrls.clear();
      pendingCheckedCoverKeys.clear();
      if (coverCacheFlushTimer !== null) {
        clearTimeout(coverCacheFlushTimer);
        coverCacheFlushTimer = null;
      }
      clearCoverPrewarmSchedule();
      if (scrollPersistTimer !== null) {
        clearTimeout(scrollPersistTimer);
        scrollPersistTimer = null;
        setLibraryScrollTop(pendingScrollTop);
      }
      if (scrollIdleTimer !== null) {
        clearTimeout(scrollIdleTimer);
        scrollIdleTimer = null;
      }
      longTaskObserver?.disconnect();
      logLibraryPerf("Comics unmounted", {
        cards: mangas.length,
        longTasks: longTaskCount,
        lifetimeMs: Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - mountStartedAt).toFixed(2)),
      });
      window.removeEventListener("keydown", onKeyDown);
    };
  });
</script>

{#if selectMode}
  <div class="select-bar">
    <div class="select-bar-left">
      <button type="button" class="sel-btn sel-cancel" onclick={exitSelectMode} title={$_("ui_cancelEsc")}>
        <X size={13} weight="bold" />
      </button>
      <span class="sel-count">{$_("library.selection.count", { count: selectedIds.size })}</span>
      <button type="button" class="sel-btn sel-all" onclick={selectAll} title={$_("ui_selectAll")}>
        {$_("ui_selectAll")}
      </button>
    </div>
    <div class="select-bar-right">
      <button
        type="button"
        class="sel-btn"
        disabled={selectedIds.size === 0}
        onclick={() => shareMangas = mangas.filter((manga) => selectedIds.has(manga.id))}
      >
        <ShareNetwork size={13} weight="bold" />
        {$_("library.share.action")}
      </button>
      {#if categories.length}
        <div class="bulk-move-wrap">
          <button
            type="button"
            class="sel-btn sel-move"
            disabled={selectedIds.size === 0 || bulkWorking}
            onclick={() => bulkMoveOpen = !bulkMoveOpen}
          >
            <Folder size={13} weight="bold" />
            {$_("ui_moveToFolder")}
          </button>
          {#if bulkMoveOpen}
            <div class="bulk-folder-list">
              {#each categories as category (category.id)}
                <button type="button" class="bulk-folder-item" onclick={() => bulkMoveToCategory(category)}>
                  <Folder size={11} weight="bold" />
                  {getCategoryDisplayName(category)}
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
      <button
        type="button"
        class="sel-btn sel-remove"
        disabled={selectedIds.size === 0 || bulkWorking}
        onclick={askBulkRemoval}
      >
        <Trash size={13} weight="bold" />
        {$_("sources_actions_remove")}
      </button>
    </div>
  </div>
{/if}

<div
  class="content"
  class:library-scroll-active={isScrolling}
  role="presentation"
  bind:this={contentEl}
  onscroll={handleContentScroll}
  oncontextmenu={(event) => {
    if ((event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    emptyCtx = { x: event.clientX, y: event.clientY };
  }}
>
  {#if vm.loading}
    <div class="grid-skeleton">
      {#each Array(12) as _, index (index)}
        <div class="card-skeleton">
          <div class="cover-skeleton skeleton"></div>
          <div class="title-skeleton skeleton"></div>
        </div>
      {/each}
    </div>
  {:else if mangas.length === 0 && timelineEmptyCopy}
    <div class="library-state" data-library-empty="recent">
      <NocturneState
        tone="info"
        icon="books"
        eyebrow=""
        title={timelineEmptyCopy.title}
        body={timelineEmptyCopy.body}
      />
    </div>
  {:else if mangas.length === 0 && filtersActive && onClearFilters}
    <div class="library-state" data-library-empty="filtered">
      <NocturneState
        tone="info"
        icon="search"
        eyebrow={$_("library.eyebrow")}
        title={$_("library_empty_noMatchesTitle")}
        body={$_("library_empty_comicsFiltered")}
        actions={[{ label: $_("library_empty_clear"), kind: "link", onClick: onClearFilters }]}
      />
    </div>
  {:else if mangas.length === 0}
    <div class="library-state" data-library-empty="shelf">
      <NocturneState
        tone="info"
        icon="books"
        eyebrow={$_("library.eyebrow")}
        title={$_("ui_noComicsHereYet")}
        body={vm.emptyMessage}
      />
    </div>
  {:else}
    <!-- One grid instance for every size: crossing the virtualization threshold (a filter going from
         200 to 30 titles) must not swap components and rebuild every card. -->
    <VirtualLibraryCardGrid
      itemCount={mangas.length}
      getItem={getComicsCardAt}
      getItemId={getComicsCardIdAt}
      {viewMode}
      effectiveColumns={layout.effectiveColumns}
      listRowHeight={layout.listRowHeight}
      scrollElement={contentEl}
      {showProgress}
      {showOutline}
      showSelectableState={selectMode}
      onOpen={onOpenCard}
      onResume={resumeComicCard}
      onContextMenu={openCtx}
      onPointerDown={onCardPointerDown}
      onPointerUp={() => clearLongPress()}
      onPointerLeave={() => clearLongPress()}
      onCoverLoad={handleCoverLoad}
      onCoverError={handleCoverError}
      onVisibleRangeChange={handleVisibleRangeChange}
      virtualizeAfter={lazyVirtualizeAfter}
      {active}
      panelMotionEnabled={!isScrolling}
      dayLabels={timelineDayLabels}
    />
  {/if}
</div>

{#if ctx}
  <ContextMenu x={ctx.x} y={ctx.y} items={buildCtxItems(ctx.manga)} onClose={() => ctx = null} />
{/if}
{#if emptyCtx}
  <ContextMenu x={emptyCtx.x} y={emptyCtx.y} items={buildEmptyCtx()} onClose={() => emptyCtx = null} />
{/if}
{#if shareMangas}
  <LibraryShareModal mangas={shareMangas} coverScope={coverCacheScope()} onClose={() => shareMangas = null} />
{/if}
{#if pendingRemoval}
  <LibraryConfirmRemovalModal
    works={pendingRemoval.map((manga) => ({ title: manga.title, coverSrc: hasUsableCover(manga) ? getCoverSrc(manga) : null }))}
    downloadedChapters={pendingRemoval.reduce((total, manga) => total + (manga.downloadCount ?? 0), 0)}
    onConfirm={(options) => void removePending(options)}
    onClose={() => pendingRemoval = null}
  />
{/if}

<style>
  .content {
    position: relative;
    flex: 1;
    overflow-y: auto;
    scrollbar-width: none;
    padding:
      var(--library-content-padding-top, var(--sp-5))
      var(--library-shell-padding-x, var(--sp-6))
      var(--library-content-padding-bottom, var(--sp-6));
    min-height: 0;
    -webkit-overflow-scrolling: touch;
  }
  .content::-webkit-scrollbar { display: none; }

  .grid-skeleton {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
    gap: var(--library-grid-column-gap, var(--sp-4));
  }

  .card-skeleton {
    padding: 0;
  }

  .cover-skeleton {
    aspect-ratio: 2 / 3;
    border-radius: var(--radius-md);
  }

  .title-skeleton {
    height: 12px;
    margin-top: var(--sp-2);
    width: 80%;
    border-radius: var(--radius-sm);
  }

  .library-state {
    padding-top: 24px;
  }

  .select-bar {
    position: relative;
    z-index: var(--component-library-header-z-index);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    padding: var(--sp-2) var(--sp-6);
    background: var(--component-library-select-bar-bg);
    border-bottom: 1px solid var(--component-library-border-dim);
    flex-shrink: 0;
    animation: fadeIn 0.1s ease both;
  }

  .select-bar:focus-within { border-bottom-color: var(--component-library-border-strong); }

  .select-bar-left {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3);
  }

  .select-bar-right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    position: relative;
  }

  .sel-count {
    font: 600 13px/18px var(--ep-font-ui);
    color: var(--ep-ink-1);
  }

  .sel-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: transparent;
    color: var(--ep-ink-2);
    font: 500 13px/18px var(--ep-font-ui);
    cursor: pointer;
    transition: background-color var(--t-base);
  }

  .sel-btn:hover:not(:disabled) { background: var(--component-button-bg); }
  .sel-btn:active:not(:disabled) { background: var(--component-button-bg-hover); }
  .sel-btn:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 2px; }
  .sel-btn:disabled { opacity: var(--component-library-disabled-opacity); }
  .sel-move { color: var(--ep-accent); }
  .sel-remove { color: var(--component-library-danger-fg); }
  .sel-remove:hover:not(:disabled) { background: var(--component-library-danger-bg-hover); }
  .sel-remove:focus-visible { outline-color: var(--component-library-danger-fg); box-shadow: inset 0 0 0 1px var(--component-library-danger-border); }

  .bulk-move-wrap {
    position: relative;
  }

  .bulk-folder-list {
    position: absolute;
    top: calc(100% + 4px);
    right: 0;
    z-index: var(--component-library-dropdown-z-index);
    background: var(--component-library-select-menu-bg);
    border: 1px solid var(--border-dim);
    border-radius: var(--radius-md);
    padding: 4px;
    min-width: 160px;
    box-shadow: var(--component-library-select-menu-shadow);
    animation: fadeIn 0.1s ease both;
  }

  .bulk-folder-item {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    cursor: pointer;
    text-align: left;
    transition: background var(--t-base), color var(--t-base);
  }

  .bulk-folder-item:hover {
    background: var(--bg-hover, var(--bg-base));
    color: var(--text-primary);
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }
</style>
