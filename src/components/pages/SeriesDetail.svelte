<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { currentAppLocale, formatAppDate, formatWorkStatus } from "../../lib/i18n/format";
  import { genreDisplayLabel } from "../../lib/recommendations/genreLabels";
  import { onMount, untrack } from "svelte";
  import { BookmarkSimple, Check, Download, CheckCircle, Circle, ArrowSquareOut, CircleNotch, Play, CaretDown, ArrowsClockwise, ArrowsLeftRight, FolderSimplePlus, Target, Trash, DownloadSimple, X, LinkSimpleHorizontalBreak } from "phosphor-svelte";
  import { gql, LIBRARY_GQL_TIMEOUT_MS } from "../../lib/client";
  import { _ } from "../../lib/i18n/runtime";
  import { GET_MANGA, GET_MANGA_ADDRESS, GET_CHAPTERS, ENQUEUE_DOWNLOAD, UPDATE_MANGA, MARK_CHAPTERS_READ, UPDATE_CHAPTERS_PROGRESS, DELETE_DOWNLOADED_CHAPTERS, ENQUEUE_CHAPTERS_DOWNLOAD, GET_ALL_MANGA, GET_LIBRARY_CHAPTER_COUNTS, GET_CATEGORIES_WITH_MANGA_IDS, CREATE_CATEGORY, UPDATE_MANGA_CATEGORIES, GET_DOWNLOAD_STATUS, START_DOWNLOADER, GET_TRACKERS, GET_MANGA_TRACK_RECORDS } from "../../lib/queries";
  import { fetchSourceMangaChapters } from "../../lib/manga/runtime";
  import { cache, CACHE_GROUPS, CACHE_KEYS, recordSourceAccess } from "../../lib/cache";
  import { getCategoryDisplayName, isCompletedCategory, normalizeCategories, withCategoryMember } from "../../lib/library/categories";
  import { dedupeMangaById, dedupeMangaByTitle } from "../../lib/util";
  import { buildReaderChapterList, effectiveScanlator, listScanlators, normalizeMangaReaderPreference, resolveReaderChapterTarget } from "../../lib/reader/scanlator";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { hasSettledSeriesDownload } from "../../lib/manga/downloadQueue";
  import { reportDownloadQueue } from "../../lib/downloads/queueReports";
  import { nextChaptersInReadingOrder } from "../../lib/library/nextChapters";
  import { store, addToast, updateSettings, openReader, setActiveManga, setCategories, setSettingsOpen, openSearchBrowseFeatured, linkManga, unlinkManga, removeBookmark, checkAndMarkCompleted as storeCheckAndMarkCompleted, syncLibraryMangaFromDetail } from "../../store/state.svelte";
  import type { Manga, Chapter, Category, DownloadStatus, Tracker, TrackRecord } from "../../lib/types";
  import { mangaLibraryTimes } from "../../lib/library/sortTimes";
  import ContextMenu from "../shared/ContextMenu.svelte";
  import CopyLinkItem from "../shared/CopyLinkItem.svelte";
  import DetailLibraryAction from "../shared/DetailLibraryAction.svelte";
  import { migrationPeekFor, openMigrationDialog } from "./migrationLayer.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import LinkWorksDialog from "../shared/LinkWorksDialog.svelte";
  import type { LinkCandidate } from "../../lib/library/linkCandidates";
  import TrackingPanel from "../shared/TrackingPanel.svelte";
  import { trackerStatusLabel } from "../../lib/tracking/trackerDialog";
  import SeriesDetailV3Shell from "../shared/SeriesDetailV3Shell.svelte";
  import DetailDownloadMenu from "../shared/DetailDownloadMenu.svelte";
  import ChapterListOptions, { EMPTY_CHAPTER_FILTERS, type ChapterStatusFilters } from "../shared/ChapterListOptions.svelte";
  import { isConfirmedAntibotChallengeMessage, sourceAccessErrorMessage } from "../../lib/sourceAccess";
  import { waitForSuwayomiGraphqlReady } from "../../lib/suwayomiReadiness";
  import { requestProgressMirror } from "../../lib/syncdProgressMirror";
  import { listenSyncdComicLibraryChanged, syncdBringWorkFirst } from "../../lib/syncdDesktop";
  import { normalizeLocalProfileId } from "../../lib/localProfiles";
  import { afterChaptersRead } from "../../lib/reader/afterChaptersRead";
  import { comicSourceName, LOCAL_COMIC_SOURCE_ID } from "../../lib/library/comicFilters";
  import { chapterLabel, chapterLabelParts } from "../../lib/library/chapterLabel";
  import { latestHistoryEntry, resumeChapterInReadingOrder } from "../../lib/library/resumeChapter";
  import { prepareChapterSoon } from "../../lib/reader/chapterReadahead";
  import { libraryLookupGate } from "../../lib/recommendations/libraryLookupGate.svelte";

  type MenuEntry = any;

  const CHAPTERS_PER_PAGE = 25;
  const MANGA_TTL_MS      = 5 * 60 * 1000;
  const CHAPTER_TTL_MS    = 2 * 60 * 1000;
  const DOWNLOAD_POLL_ATTEMPTS = 10;
  const DOWNLOAD_POLL_MS = 800;

  const CHAPTER_RECONNECT_MS = 5000;

  let manga:           Manga | null     = $state(null);
  let chapters:        Chapter[]        = $state([]);
  // Set while Suwayomi cannot list the chapters. The list keeps its last known chapters (or offers a retry when it has
  // none) and reloads on its own once Suwayomi answers again.
  let chaptersUnavailable = $state(false);
  let chapterReconnect: ReturnType<typeof setTimeout> | null = null;
  let loadingManga:    boolean          = $state(false);
  let loadingChapters: boolean          = $state(true);
  let enqueueing:      Set<number>      = $state(new Set());
  let downloadQueueItems: DownloadStatus["queue"] = $state([]);
  let downloadStatusPoll: ReturnType<typeof setTimeout> | null = null;
  let downloadStatusRefreshInFlight = false;
  let dlOpen:          boolean          = $state(false);
  let togglingLibrary: boolean          = $state(false);
  let chapterPage:     number           = $state(1);
  let ctx: { x: number; y: number; chapter: Chapter; idx: number } | null = $state(null);
  let jumpOpen:        boolean          = $state(false);
  let jumpInput:       string           = $state("");
  let viewMode = $state<"list" | "grid">("list");
  let deletingAll:     boolean          = $state(false);
  let refreshing:      boolean          = $state(false);
  let downloadErroredAt: number         = $state(0);
  let genresExpanded:  boolean          = $state(false);
  let folderPickerOpen: boolean         = $state(false);
  let folderCreating:  boolean          = $state(false);
  let folderNewName:   string           = $state("");
  let mangaCategories: Category[]       = $state([]);
  let allCategories:   Category[]       = $state([]);
  let catsLoading:     boolean          = $state(false);
  let folderPickerRef: HTMLDivElement | undefined = $state();
  // Series link
  let linkPickerOpen:   boolean   = $state(false);
  let allMangaForLink:  Manga[]   = $state([]);
  let linkChapterCounts: Map<number, number> = $state.raw(new Map());
  let loadingLinkList:  boolean   = $state(false);
  let linkListError:    string | null = $state(null);

  // Tracking modal
  let trackingOpen: boolean = $state(false);

  // Multi-select
  let selectedIds: Set<number> = $state(new Set());
  const hasSelection = $derived(selectedIds.size > 0);

  function toggleSelect(id: number, e: MouseEvent | KeyboardEvent) {
    e.stopPropagation();
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    selectedIds = next;
  }

  function clearSelection() { selectedIds = new Set(); }
  // Escape drops the chapter selection first; the next one leaves the page (Layout).
  function clearSelectionOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape" && hasSelection && !(event.target as HTMLElement | null)?.closest?.("input, textarea, [role=menu], [role=dialog]")) clearSelection();
  }

  // Chapters stay marked as downloaded unless Suwayomi deleted them, and either outcome is shown.
  async function deleteDownloadedChapters(ids: number[]) {
    try {
      await gql(DELETE_DOWNLOADED_CHAPTERS, { ids });
    } catch (error) {
      console.error(error);
      addToast({ kind: "error", title: translate("detail_download_deleteFailed"), body: error instanceof Error ? error.message : String(error) });
      return;
    }
    const single = ids.length === 1 ? chapters.find(c => c.id === ids[0]) : undefined;
    chapters = chapters.map(c => ids.includes(c.id) ? { ...c, isDownloaded: false } : c);
    if (store.activeManga) chapterStore.set(store.activeManga.id, { data: chapters, fetchedAt: Date.now() });
    // The Library card counts this series' downloads too.
    const currentManga = manga ?? store.activeManga;
    if (currentManga) syncLibraryMangaFromDetail(currentManga, chapters);
    addToast({ kind: "info", title: translate("detail_download_deletedTitle"), body: single?.name ?? store.activeManga?.title ?? "" });
  }

  async function deleteSelected() {
    const ids = [...selectedIds].filter(id => chapters.find(c => c.id === id)?.isDownloaded);
    if (ids.length) await deleteDownloadedChapters(ids);
    clearSelection();
  }

  async function downloadSelected() {
    const ids = [...selectedIds].filter(id => !chapters.find(c => c.id === id)?.isDownloaded);
    await enqueueMultiple(ids);
    clearSelection();
  }

  async function markSelectedRead(isRead: boolean) {
    await markBulk([...selectedIds], isRead);
    clearSelection();
  }

  async function toggleAllRead() {
    const isRead = unreadCount > 0;
    const ids = chapters.filter((chapter) => chapter.isRead !== isRead).map((chapter) => chapter.id);
    await markBulk(ids, isRead);
  }

  let mangaAbort:  AbortController | null = null;
  let chapterAbort: AbortController | null = null;
  let loadingFor:  number | null = null;
  let loadingChaptersFor: number | null = null;
  let loadedMangaId: number | null = $state(null);

  function formatDate(ts: string | null | undefined): string {
    if (!ts) return "";
    const n = Number(ts);
    const d = new Date(n > 1e10 ? n : n * 1000);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayDiff = Math.round((startOfToday - startOfDay) / 86400000);
    if (dayDiff === 0) return $_("time_today");
    if (dayDiff === 1) return $_("time_yesterday");
    if (d.getFullYear() === now.getFullYear()) {
      return formatAppDate(d, { month: "short", day: "numeric" });
    }
    return formatAppDate(d, { year: "numeric", month: "short", day: "numeric" });
  }

  function mangaChapterNumericValue(chapter: Chapter, fallbackOrder = 1): number {
    if (Number.isFinite(chapter.chapterNumber) && chapter.chapterNumber >= 0) return chapter.chapterNumber;
    if (Number.isFinite(chapter.sourceOrder) && chapter.sourceOrder > 0) return chapter.sourceOrder;
    return fallbackOrder;
  }

  function mangaChapterDisplayNumber(chapter: Chapter, fallbackOrder = 1): string {
    return String(mangaChapterNumericValue(chapter, fallbackOrder));
  }

  function mangaChapterTitle(chapter: Chapter): string {
    return chapterLabel(chapter.name, mangaChapterNumericValue(chapter));
  }

  // A name that only repeats the number has no title of its own.
  function mangaChapterPrimaryLabel(chapter: Chapter): string {
    const { eyebrow, title } = chapterLabelParts(chapter.name, mangaChapterNumericValue(chapter));
    return eyebrow || title;
  }

  function mangaChapterSecondaryLabel(chapter: Chapter): string {
    const { eyebrow, title } = chapterLabelParts(chapter.name, mangaChapterNumericValue(chapter));
    return eyebrow ? title : "";
  }

  function updateScanlatorPrefs(next: Partial<{ preferredScanlator: string; scanlatorFilter: string[] }>) {
    const mangaId = store.activeManga?.id;
    if (!mangaId) return;

    const current = normalizeMangaReaderPreference(store.settings.mangaReaderPrefs[String(mangaId)]);
    updateSettings({
      mangaReaderPrefs: {
        ...store.settings.mangaReaderPrefs,
        [String(mangaId)]: normalizeMangaReaderPreference({
          ...current,
          ...next,
        }),
      },
    });
    chapterPage = 1;
    clearSelection();
  }

  function toggleScanlatorFilter(name: string) {
    const current = new Set(mangaReaderPrefs.scanlatorFilter);
    if (current.has(name)) {
      current.delete(name);
    } else {
      current.add(name);
    }
    updateScanlatorPrefs({ scanlatorFilter: [...current] });
  }

  function openChapterReader(chapter: Chapter) {
    const target = resolveReaderChapterTarget(chapter, chaptersAsc);
    if (target) {
      openReader(target, chaptersAsc);
      return;
    }

    const fallbackChapters = [...chapters].sort((left, right) => left.sourceOrder - right.sourceOrder);
    const fallbackTarget = resolveReaderChapterTarget(chapter, fallbackChapters);
    if (!fallbackTarget) return;
    openReader(fallbackTarget, fallbackChapters);
  }

  function applyChapters(nodes: Chapter[]) {
    chapters = nodes;
    const currentManga = manga ?? store.activeManga;
    if (currentManga && nodes.length > 0) syncLibraryMangaFromDetail(currentManga, nodes);
    if (store.activeManga && nodes.length > 0) checkAndMarkCompleted(store.activeManga.id, nodes);
  }

  function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function setEnqueueing(ids: number[], enabled: boolean) {
    const next = new Set(enqueueing);
    for (const id of ids) {
      if (enabled) next.add(id);
      else next.delete(id);
    }
    enqueueing = next;
  }

  function downloadErrorBody(error?: unknown) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    if (!message) return $_("detail.errors.checkSourceRetry");
    const challenge = isConfirmedAntibotChallengeMessage(message);
    if (challenge) return store.settings.flareSolverrEnabled ? $_("detail.errors.checkFlareSolverrRetry") : $_("detail.errors.sourceNeedsFlareSolverr");
    if (/http|network|fetch/i.test(message)) return $_("detail.errors.couldNotReachSuwayomi");
    return $_("detail.errors.checkSourceRetry");
  }

  function showDownloadFailure(error?: unknown) {
    const body = downloadErrorBody(error);
    const needsFlareSolverr = /FlareSolverr/i.test(body);
    addToast({
      kind: "error",
      title: $_("detail.download.failed"),
      body,
      duration: needsFlareSolverr ? 6000 : undefined,
      action: needsFlareSolverr ? { label: $_("detail.actions.openSettings"), run: () => setSettingsOpen(true) } : undefined,
    });
  }

  function queuedLabel(count: number, fallback?: string) {
    if (count === 1) return chapterLabel(fallback) || $_("preview_chapterCountOne");
    return $_("detail.chapterCount", { count });
  }

  function shouldKeepDownloadQueueWarm() {
    return dlOpen || enqueueing.size > 0 || downloadQueueItems.length > 0 || activeSeriesDownloadCount > 0;
  }

  function clearDownloadQueuePoll() {
    if (downloadStatusPoll) {
      clearTimeout(downloadStatusPoll);
      downloadStatusPoll = null;
    }
  }

  function scheduleDownloadQueueRefresh(delayMs = shouldKeepDownloadQueueWarm() ? 1800 : 15000) {
    clearDownloadQueuePoll();
    downloadStatusPoll = setTimeout(() => {
      void refreshDownloadQueue({ reschedule: true });
    }, delayMs);
  }

  // A chapter of this series that stops downloading has finished or was dropped, so the list reloads to show
  // what is on disk; the enqueue only waits a few seconds, and a longer download would otherwise stay stale.
  function applyDownloadQueue(queue: DownloadStatus["queue"], askedAt: number) {
    reportDownloadQueue(queue, askedAt);
    const settled = hasSettledSeriesDownload(downloadQueueItems, queue, currentChapterIds);
    downloadQueueItems = queue;
    if (settled && store.activeManga) void reloadChapters(store.activeManga.id).catch(() => {});
  }

  async function refreshDownloadQueue(options: { reschedule?: boolean } = {}) {
    if (downloadStatusRefreshInFlight) return;
    downloadStatusRefreshInFlight = true;
    const askedAt = Date.now();
    try {
      const status = await gql<{ downloadStatus: DownloadStatus }>(GET_DOWNLOAD_STATUS).catch(() => null);
      if (status) applyDownloadQueue(status.downloadStatus.queue ?? [], askedAt);
    } finally {
      downloadStatusRefreshInFlight = false;
      if (options.reschedule) scheduleDownloadQueueRefresh();
    }
  }

  async function waitForDownloadFailure(chapterIds: number[]) {
    const watched = new Set(chapterIds);
    for (let attempt = 0; attempt < DOWNLOAD_POLL_ATTEMPTS; attempt += 1) {
      await sleep(DOWNLOAD_POLL_MS);
      const askedAt = Date.now();
      const status = await gql<{ downloadStatus: DownloadStatus }>(GET_DOWNLOAD_STATUS).catch(() => null);
      const queue = status?.downloadStatus.queue ?? [];
      if (status) applyDownloadQueue(queue, askedAt);
      const watchedItems = queue.filter(item => watched.has(item.chapter.id));
      if (watchedItems.some(item => item.state === "ERROR")) return true;
      if (watchedItems.length === 0) return false;
    }
    return false;
  }

  async function enqueueChapterIds(chapterIds: number[], label?: string) {
    const ids = [...new Set(chapterIds)].filter(id => !chapters.find(c => c.id === id)?.isDownloaded);
    if (!ids.length) return false;

    setEnqueueing(ids, true);
    try {
      if (ids.length === 1) await gql(ENQUEUE_DOWNLOAD, { chapterId: ids[0] });
      else await gql(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds: ids });

      const askedAt = Date.now();
      const started = await gql<{ startDownloader: { downloadStatus: DownloadStatus } }>(START_DOWNLOADER);
      reportDownloadQueue(started.startDownloader.downloadStatus.queue, askedAt);
      void refreshDownloadQueue();
      scheduleDownloadQueueRefresh(800);
      addToast({ kind: "download", title: translate("ui_downloadStarted"), body: queuedLabel(ids.length, label) });

      const failed = await waitForDownloadFailure(ids);
      if (failed) {
        downloadErroredAt = Date.now();
        showDownloadFailure();
      }
      return !failed;
    } catch (error) {
      downloadErroredAt = Date.now();
      showDownloadFailure(error);
      return false;
    } finally {
      setEnqueueing(ids, false);
      if (store.activeManga) reloadChapters(store.activeManga.id);
    }
  }

  const sortDir        = $derived(store.settings.chapterSortDir);
  const sortMode       = $derived(store.settings.chapterSortMode ?? "source");
  let chapterFilters = $state<ChapterStatusFilters>({ ...EMPTY_CHAPTER_FILTERS });
  let chapterOrder = $state<"source" | "chapterNumber">(store.settings.chapterSortMode === "chapterNumber" ? "chapterNumber" : "source");

  function setChapterSort(direction: "asc" | "desc", mode = chapterOrder) {
    chapterOrder = mode;
    updateSettings({ chapterSortDir: direction, chapterSortMode: mode });
    chapterPage = 1;
  }

  function resetChapterOptions() {
    chapterFilters = { ...EMPTY_CHAPTER_FILTERS };
    setChapterSort("desc", "source");
    if (mangaReaderPrefs.scanlatorFilter.length) updateScanlatorPrefs({ scanlatorFilter: [] });
  }

  const displayedManga = $derived(resolveDisplayedManga(manga, store.activeManga));
  const sourceScanlatorFallback = $derived(displayedManga?.source && displayedManga.source.id !== LOCAL_COMIC_SOURCE_ID ? displayedManga.source.displayName : "");
  const scanlatorOptions = $derived(listScanlators(chapters, sourceScanlatorFallback));
  const mangaReaderPrefs = $derived.by(() => {
    const activeMangaId = store.activeManga?.id;
    if (!activeMangaId) return normalizeMangaReaderPreference(null);
    return normalizeMangaReaderPreference(store.settings.mangaReaderPrefs[String(activeMangaId)]);
  });
  const hasScanlatorPreference = $derived(
    mangaReaderPrefs.scanlatorFilter.length > 0 || !!mangaReaderPrefs.preferredScanlator,
  );
  const scanlatorButtonText = $derived.by(() => {
    if (mangaReaderPrefs.scanlatorFilter.length === 1) return mangaReaderPrefs.scanlatorFilter[0];
    if (mangaReaderPrefs.scanlatorFilter.length > 1) return $_("detail.scanlators.selected", { count: mangaReaderPrefs.scanlatorFilter.length });
    if (mangaReaderPrefs.preferredScanlator) return $_("detail.scanlators.prefer", { name: mangaReaderPrefs.preferredScanlator });
    return $_("detail.scanlators.all");
  });
  const filteredChaptersAsc = $derived(buildReaderChapterList(chapters, mangaReaderPrefs, sourceScanlatorFallback));

  // Chapters with a page marker placed in the reader, shown as a bookmark glyph beside the title.
  const bookmarkedChapterIds = $derived(new Set(store.bookmarks.filter((entry) => !entry.auto && entry.mangaId === manga?.id).map((entry) => entry.chapterId)));
  const downloadQueueByChapterId = $derived(new Map(downloadQueueItems.map((item) => [item.chapter.id, item])));
  const sortedChapters = $derived.by(() => {
    const base = [...filteredChaptersAsc];
    if (sortMode === "chapterNumber") {
      base.sort((a, b) => a.chapterNumber - b.chapterNumber);
    } else if (sortMode === "uploadDate") {
      base.sort((a, b) => Number(a.uploadDate ?? 0) - Number(b.uploadDate ?? 0));
    } else {
      base.sort((a, b) => a.sourceOrder - b.sourceOrder);
    }
    return sortDir === "desc" ? base.reverse() : base;
  });

  /**
   * Chapter list in canonical reading order (ch1 -> ch2 -> ch3).
   * Always passed to openReader so the Reader's idx-based prev/next
   * navigation is direction-independent of the user's display sort.
   */
  const chaptersAsc = $derived(filteredChaptersAsc);
  const visibleChapters = $derived(sortedChapters.filter((chapter) =>
    (!chapterFilters.unread || !chapter.isRead) &&
    (!chapterFilters.downloaded || chapter.isDownloaded) &&
    (!chapterFilters.bookmarked || chapter.isBookmarked || bookmarkedChapterIds.has(chapter.id)),
  ));
  const sortedIndexById = $derived(new Map(sortedChapters.map((chapter, index) => [chapter.id, index])));
  const totalPages = $derived(Math.ceil(visibleChapters.length / CHAPTERS_PER_PAGE));
  const pageChapters = $derived(visibleChapters.slice((chapterPage - 1) * CHAPTERS_PER_PAGE, chapterPage * CHAPTERS_PER_PAGE));
  // Chapters named only by number: the title already says it, so the list drops its number column.
  const untitledList = $derived(pageChapters.length > 0 && pageChapters.every((ch) => !mangaChapterSecondaryLabel(ch)));
  $effect(() => {
    if (chapterPage > Math.max(1, totalPages)) chapterPage = Math.max(1, totalPages);
  });

  function countValue(value: number | null | undefined): number {
    return Number.isFinite(value) && Number(value) > 0 ? Number(value) : 0;
  }

  function optionalCountValue(value: number | null | undefined): number | null {
    return Number.isFinite(value) && Number(value) >= 0 ? Number(value) : null;
  }

  function resolveDisplayedManga(loadedManga: Manga | null, activeManga: Manga | null): Manga | null {
    return loadedManga ?? activeManga;
  }

  // Without chapters or a summary from Suwayomi the counts are unknown, not zero.
  function metricValue(count: number): string {
    return chaptersUnavailable && chapters.length === 0 && count === 0 ? "—" : String(count);
  }

  const summaryChapterCount = $derived(countValue(displayedManga?.chapterCount));
  const summaryUnreadCount = $derived(optionalCountValue(displayedManga?.unreadCount));
  const summaryDownloadedCount = $derived(countValue(displayedManga?.downloadCount));
  const totalCount     = $derived(chapters.length > 0 ? chapters.length : summaryChapterCount);
  const unreadCount    = $derived(chapters.length > 0 ? chapters.filter(c => !c.isRead).length : Math.min(summaryUnreadCount ?? totalCount, totalCount));
  const readCount      = $derived(Math.max(0, totalCount - unreadCount));
  const progressPct    = $derived(totalCount > 0 ? (readCount / totalCount) * 100 : 0);
  const downloadedCount = $derived(chapters.length > 0 ? chapters.filter(c => c.isDownloaded).length : Math.min(summaryDownloadedCount, totalCount));
  const currentChapterIds = $derived(new Set(chapters.map(c => c.id)));
  const seriesDownloadItems = $derived(downloadQueueItems.filter(item => currentChapterIds.has(item.chapter.id)));
  const seriesDownloadErrorCount = $derived(seriesDownloadItems.filter(item => item.state === "ERROR").length);
  const activeSeriesDownloadIds = $derived.by(() => {
    const ids = new Set<number>();
    for (const item of seriesDownloadItems) {
      if (item.state === "QUEUED" || item.state === "DOWNLOADING") ids.add(item.chapter.id);
    }
    for (const ch of chapters) {
      if (enqueueing.has(ch.id) && !ch.isDownloaded) ids.add(ch.id);
    }
    return ids;
  });
  const activeSeriesDownloadCount = $derived(activeSeriesDownloadIds.size);
  const downloadButtonState = $derived.by(() => {
    if (activeSeriesDownloadCount > 0) return "active";
    if (seriesDownloadErrorCount > 0 || Date.now() - downloadErroredAt < 5000) return "error";
    if (downloadedCount > 0) return "downloaded";
    return "idle";
  });

  const continueChapter = $derived((() => {
    if (!chaptersAsc.length) return null;
    const asc     = chaptersAsc;
    const lastRead = store.activeManga ? latestHistoryEntry(store.history, store.activeManga.id) : null;
    // The chapter Home and the Library send you back to.
    const chapter = resumeChapterInReadingOrder(asc, lastRead?.chapterId);
    if (!chapter || chapter.isRead) return { chapter: asc[0], type: "reread" as const };
    const started = lastRead?.chapterId === chapter.id || (chapter.lastPageRead ?? 0) > 0 || asc.some(c => c.isRead);
    return { chapter, type: started ? "continue" as const : "start" as const };
  })());

  // The chapter most likely to be opened from here is ready before the click, and so is the row under the pointer.
  const PREPARE_CONTINUE_MS = 400;
  const PREPARE_ROW_MS = 120;
  const continueId = $derived(store.activeChapter ? null : continueChapter?.chapter.id ?? null);
  $effect(() => {
    if (continueId === null) return;
    const chapter = untrack(() => continueChapter?.chapter);
    if (chapter) return prepareChapterSoon(chapter, PREPARE_CONTINUE_MS);
  });

  let forgetRow: (() => void) | null = null;
  function leaveRow() {
    forgetRow?.();
    forgetRow = null;
  }
  function enterRow(chapter: Chapter) {
    leaveRow();
    forgetRow = prepareChapterSoon(chapter, PREPARE_ROW_MS);
  }

  // The ribbon says where you stopped; an untitled chapter leaves room for the page as well.
  const resumeEyebrow = $derived.by(() => {
    const ch = continueChapter?.chapter;
    const lastPage = ch?.lastPageRead ?? 0;
    if (!ch || lastPage <= 0 || mangaChapterSecondaryLabel(ch)) return $_("home_whereYouStopped");
    const where = ch.pageCount > 0
      ? $_("detail_ribbon_pageOf", { page: lastPage + 1, total: ch.pageCount })
      : $_("detail_ribbon_page", { page: lastPage + 1 });
    return `${$_("home_whereYouStopped")} · ${where}`;
  });

  const statusLabel     = $derived.by(() => manga?.status && manga.status.toUpperCase() !== "UNKNOWN" ? formatWorkStatus(manga.status) : null);
  const assignedFolders = $derived(normalizeCategories(mangaCategories).filter(c => c.id !== 0));
  const hasFolders      = $derived(assignedFolders.length > 0);

  function loadCategories(mangaId: number) {
    catsLoading = true;
    gql<{ categories: { nodes: Category[] } }>(GET_CATEGORIES_WITH_MANGA_IDS, undefined, undefined, LIBRARY_GQL_TIMEOUT_MS)
      .then(d => {
        allCategories   = normalizeCategories(d.categories.nodes.filter(c => c.id !== 0));
        mangaCategories = normalizeCategories(allCategories.filter(c => c.mangas?.nodes.some(m => m.id === mangaId)));
      })
      .catch(console.error)
      .finally(() => { catsLoading = false; });
  }

  async function checkAndMarkCompleted(mangaId: number, chaps: Chapter[]) {
    await storeCheckAndMarkCompleted(mangaId, chaps, allCategories, gql, UPDATE_MANGA_CATEGORIES, UPDATE_MANGA);
    // Sync local mangaCategories state after the mutation
    if (chaps.length) {
      const allRead   = chaps.every(c => c.isRead);
      const completed = allCategories.find(isCompletedCategory);
      if (completed) {
        const inCompleted = mangaCategories.some(c => c.id === completed.id);
        if (allRead && !inCompleted)  mangaCategories = normalizeCategories([...mangaCategories, completed]);
        else if (!allRead && inCompleted) mangaCategories = mangaCategories.filter(c => c.id !== completed.id);
      }
    }
  }

  function loadManga(id: number) {
    mangaAbort?.abort();
    const ctrl = new AbortController();
    mangaAbort = ctrl;
    loadingFor = id;
    const cached = mangaStore.get(id);
    if (cached) {
      manga = cached.data; loadingManga = false;
      syncLibraryMangaFromDetail(cached.data, chapters.length > 0 ? chapters : undefined);
      if (Date.now() - cached.fetchedAt < MANGA_TTL_MS) return;
      gql<{ manga: Manga }>(GET_MANGA, { id }, ctrl.signal).then(d => {
        if (ctrl.signal.aborted || loadingFor !== id) return;
        mangaStore.set(id, { data: d.manga, fetchedAt: Date.now() });
        manga = d.manga;
        syncLibraryMangaFromDetail(d.manga, chapters.length > 0 ? chapters : undefined);
        if (d.manga.source?.id) recordSourceAccess(d.manga.source.id);
      }).catch(() => {});
      return;
    }
    loadingManga = true;
    gql<{ manga: Manga }>(GET_MANGA, { id }, ctrl.signal).then(d => {
      if (ctrl.signal.aborted || loadingFor !== id) return;
      mangaStore.set(id, { data: d.manga, fetchedAt: Date.now() });
      manga = d.manga;
      syncLibraryMangaFromDetail(d.manga, chapters.length > 0 ? chapters : undefined);
      if (d.manga.source?.id) recordSourceAccess(d.manga.source.id);
    }).catch(() => {}).finally(() => { if (!ctrl.signal.aborted && loadingFor === id) loadingManga = false; });
  }

  function clearChapterReconnect() {
    if (chapterReconnect) clearTimeout(chapterReconnect);
    chapterReconnect = null;
  }

  // Suwayomi restarting or dropping out is transient: check quietly until it answers, then reload the list.
  function scheduleChapterReconnect(id: number) {
    clearChapterReconnect();
    chapterReconnect = setTimeout(async () => {
      chapterReconnect = null;
      if (store.activeManga?.id !== id) return;
      const ready = await waitForSuwayomiGraphqlReady("graphql", { attempts: 1, timeoutMs: 4000 }).catch(() => false);
      if (store.activeManga?.id !== id || chapterReconnect || !chaptersUnavailable) return;
      if (ready) loadChapters(id); else scheduleChapterReconnect(id);
    }, CHAPTER_RECONNECT_MS);
  }

  function loadChapters(id: number) {
    chapterAbort?.abort();
    clearChapterReconnect();
    const ctrl = new AbortController();
    chapterAbort = ctrl;
    if (loadingChaptersFor !== id) chaptersUnavailable = false;
    loadingChaptersFor = id;
    const loadCachedChapters = () => gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: id }, ctrl.signal);
    const markUnavailable = () => {
      if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
      loadingChapters = false;
      chaptersUnavailable = true;
      scheduleChapterReconnect(id);
    };
    const cached = chapterStore.get(id);
    if (cached) {
      // The reader replaces this page, so coming back shows the cached list at once. Suwayomi's copy is read again
      // because the reader changed read state behind the cache; only the source fetch waits for the TTL.
      chapters = cached.data; loadingChapters = false;
      loadCachedChapters().then(d => {
        if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
        chaptersUnavailable = false;
        chapterStore.set(id, { data: d.chapters.nodes, fetchedAt: cached.fetchedAt });
        applyChapters(d.chapters.nodes);
        if (Date.now() - cached.fetchedAt < CHAPTER_TTL_MS) return;
        return fetchSourceMangaChapters({ mangaId: id, sourceId: manga?.source?.id }, ctrl.signal)
          .then(() => loadCachedChapters())
          .then(fresh => {
            if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
            chapterStore.set(id, { data: fresh.chapters.nodes, fetchedAt: Date.now() });
            applyChapters(fresh.chapters.nodes);
          }).catch(() => {});
      }, markUnavailable);
      return;
    }
    chapters = []; loadingChapters = true;
    loadCachedChapters().then(d => {
      if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
      chaptersUnavailable = false;
      // Kept even when the source fetch below fails, so a later outage still has this list to show.
      chapterStore.set(id, { data: d.chapters.nodes, fetchedAt: 0 });
      applyChapters(d.chapters.nodes); loadingChapters = false;
      return fetchSourceMangaChapters({ mangaId: id, sourceId: manga?.source?.id }, ctrl.signal)
        .then(() => gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: id }, ctrl.signal))
        .then(fresh => {
          if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
          chapterStore.set(id, { data: fresh.chapters.nodes, fetchedAt: Date.now() });
          applyChapters(fresh.chapters.nodes);
        });
    }).catch(async () => {
      if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
      const ready = await waitForSuwayomiGraphqlReady("graphql", {
        attempts: 6,
        delayMs: 800,
        timeoutMs: 5000,
        signal: ctrl.signal,
      }).catch(() => false);
      if (!ready) { markUnavailable(); return; }
      if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
      try {
        const retry = await loadCachedChapters();
        if (ctrl.signal.aborted || loadingChaptersFor !== id) return;
        chapterStore.set(id, { data: retry.chapters.nodes, fetchedAt: 0 });
        applyChapters(retry.chapters.nodes);
      } catch {
        // Summary counts remain visible if Suwayomi still cannot read chapters.
        markUnavailable();
      } finally {
        if (!ctrl.signal.aborted && loadingChaptersFor === id) loadingChapters = false;
      }
    });
  }

  const activeMangaId = $derived(store.activeManga?.id ?? null);

  $effect(() => {
    const id = activeMangaId;
    if (!id) {
      loadedMangaId = null;
      return;
    }
    if (loadedMangaId === id) return;
    loadedMangaId = id;
    chapterFilters = { ...EMPTY_CHAPTER_FILTERS };
    chapterPage = 1;
    clearSelection();
    ctx = null;
    untrack(() => { loadManga(id); loadChapters(id); loadCategories(id); });
  });

  let prevChapterId: number | null = null;
  $effect(() => {
    const wasOpen = prevChapterId !== null;
    prevChapterId = store.activeChapter?.id ?? null;
    if (wasOpen && !store.activeChapter && store.activeManga) {
      const id = store.activeManga.id;
      untrack(() => { loadChapters(id); });
    }
  });

  // A reader in its own window leaves this page open; its closing is when the chapters it read are read again.
  let seenDetachedClosures = store.detachedReaderClosures;
  $effect(() => {
    const closures = store.detachedReaderClosures;
    if (closures === seenDetachedClosures) return;
    seenDetachedClosures = closures;
    if (store.activeManga) {
      const id = store.activeManga.id;
      untrack(() => { loadChapters(id); });
    }
  });

  let libraryAction = $state<DetailLibraryAction>();

  async function setInLibrary(next: boolean): Promise<boolean> {
    if (!manga || togglingLibrary) return false;
    const work = manga;
    togglingLibrary = true;
    try {
      await gql(UPDATE_MANGA, { id: work.id, inLibrary: next });
    } catch (error) {
      addToast({ kind: "error", title: translate(next ? "library_toasts_addTitleFailed" : "library_toasts_removeTitleFailed"), body: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      togglingLibrary = false;
    }
    const updated = { ...work, inLibrary: next };
    const entry = mangaStore.get(work.id);
    if (entry) mangaStore.set(work.id, { ...entry, data: { ...entry.data, inLibrary: next } });
    syncLibraryMangaFromDetail(updated, manga?.id === work.id && chapters.length > 0 ? chapters : undefined);
    cache.clear(CACHE_KEYS.LIBRARY);
    // The page may have moved to another work meanwhile.
    if (manga?.id !== work.id) return false;
    manga = updated;
    return true;
  }

  /** Another device may have added or removed the work while its page is open. */
  async function reloadLibraryState(id: number) {
    const before = manga?.inLibrary;
    const { manga: read } = await gql<{ manga: Manga }>(GET_MANGA, { id });
    // An answer older than an edit made here meanwhile would undo it on the page.
    if (togglingLibrary || manga?.id !== id || manga.inLibrary !== before || read.inLibrary === before) return;
    const updated = { ...manga, inLibrary: read.inLibrary };
    const entry = mangaStore.get(id);
    if (entry) mangaStore.set(id, { ...entry, data: { ...entry.data, inLibrary: read.inLibrary } });
    syncLibraryMangaFromDetail(updated, chapters.length > 0 ? chapters : undefined);
    manga = updated;
  }

  async function reloadChapters(id: number) {
    const d = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: id });
    chapterStore.set(id, { data: d.chapters.nodes, fetchedAt: Date.now() });
    // The page may have moved to another work meanwhile.
    if (store.activeManga?.id === id) applyChapters(d.chapters.nodes);
  }

  async function enqueue(ch: Chapter, e: MouseEvent) {
    e.stopPropagation();
    await enqueueChapterIds([ch.id], ch.name);
  }

  async function enqueueMultiple(chapterIds: number[]) {
    await enqueueChapterIds(chapterIds);
  }

  /** Marked unread, a chapter starts over from its first page; the page left behind would still count as reading it. */
  const saveRead = (ids: number[], isRead: boolean) => isRead
    ? gql(MARK_CHAPTERS_READ, { ids, isRead })
    : gql(UPDATE_CHAPTERS_PROGRESS, { ids, isRead, lastPageRead: 0 });

  async function markRead(chapterId: number, isRead: boolean) {
    const mangaId = store.activeManga?.id;
    const marked = await saveRead([chapterId], isRead).then(() => true, (error) => { console.error(error); return false; });
    if (!marked) return;
    requestProgressMirror({ mangaIds: mangaId ? [mangaId] : [], chapterIds: [chapterId], byHand: true });
    chapters = chapters.map(c => c.id === chapterId ? { ...c, isRead, ...(isRead ? {} : { lastPageRead: 0 }) } : c);
    if (mangaId) {
      if (isRead) afterChaptersRead(mangaId, [chapterId]);
      chapterStore.set(mangaId, { data: chapters, fetchedAt: Date.now() });
      await checkAndMarkCompleted(mangaId, chapters);
    }
  }

  async function toggleChapterBookmark(ch: Chapter) {
    const mangaId = store.activeManga?.id;
    const isBookmarked = !(ch.isBookmarked || bookmarkedChapterIds.has(ch.id));
    const saved = await gql(UPDATE_CHAPTERS_PROGRESS, { ids: [ch.id], isBookmarked }).then(() => true, (error) => { console.error(error); return false; });
    if (!saved) return;
    if (!isBookmarked) removeBookmark(ch.id);
    requestProgressMirror({ mangaIds: mangaId ? [mangaId] : [], chapterIds: [ch.id], byHand: true });
    chapters = chapters.map(c => c.id === ch.id ? { ...c, isBookmarked } : c);
    if (mangaId) {
      chapterStore.set(mangaId, { data: chapters, fetchedAt: Date.now() });
    }
  }

  async function markBulk(ids: number[], isRead: boolean) {
    if (!ids.length) return;
    const mangaId = store.activeManga?.id;
    const marked = await saveRead(ids, isRead).then(() => true, (error) => { console.error(error); return false; });
    if (!marked) return;
    requestProgressMirror({ mangaIds: mangaId ? [mangaId] : [], chapterIds: ids, byHand: true });
    const idSet = new Set(ids);
    chapters = chapters.map(c => idSet.has(c.id) ? { ...c, isRead, ...(isRead ? {} : { lastPageRead: 0 }) } : c);
    if (mangaId) {
      if (isRead) afterChaptersRead(mangaId, ids);
      chapterStore.set(mangaId, { data: chapters, fetchedAt: Date.now() });
      await checkAndMarkCompleted(mangaId, chapters);
    }
  }

  // Marking unread also takes back a chapter read only in part.
  const wasRead         = (c: Chapter) => c.isRead || (c.lastPageRead ?? 0) > 0;
  const markAboveRead   = (i: number) => markBulk(sortedChapters.slice(0, i + 1).filter(c => !c.isRead).map(c => c.id), true);
  const markBelowRead   = (i: number) => markBulk(sortedChapters.slice(i).filter(c => !c.isRead).map(c => c.id), true);
  const markAboveUnread = (i: number) => markBulk(sortedChapters.slice(0, i + 1).filter(wasRead).map(c => c.id), false);
  const markBelowUnread = (i: number) => markBulk(sortedChapters.slice(i).filter(wasRead).map(c => c.id), false);

  async function deleteDownloaded(chapterId: number) {
    await deleteDownloadedChapters([chapterId]);
  }

  async function deleteAllDownloads() {
    const ids = chapters.filter(c => c.isDownloaded).map(c => c.id);
    if (!ids.length) return;
    deletingAll = true;
    try {
      await deleteDownloadedChapters(ids);
    } finally {
      deletingAll = false;
    }
  }

  async function refreshChapters() {
    if (!store.activeManga || refreshing) return;
    refreshing = true;
    chapterStore.delete(store.activeManga.id);
    fetchSourceMangaChapters({ mangaId: store.activeManga.id, sourceId: store.activeManga.source?.id })
      .then(() => reloadChapters(store.activeManga!.id))
      .then(() => addToast({ kind: "success", title: translate("ui_chaptersRefreshed") }))
      .catch((error) => {
        const message = sourceAccessErrorMessage(error);
        const challenge = isConfirmedAntibotChallengeMessage(message);
        addToast({
          kind: "error",
          title: translate("ui_refreshFailed"),
          body: challenge
            ? store.settings.flareSolverrEnabled
              ? translate("ui_checkFlaresolverrAndRetryThisSource")
              : translate("novelSources_errors_blockedFlareDisabled")
            : message,
          duration: challenge ? 7000 : undefined,
      action: challenge ? { label: $_("detail.actions.openSettings"), run: () => setSettingsOpen(true) } : undefined,
        });
      })
      .finally(() => refreshing = false);
  }

  function buildCtxItems(ch: Chapter, idx: number): MenuEntry[] {
    const above = sortedChapters.slice(0, idx + 1), below = sortedChapters.slice(idx), last = sortedChapters.length - 1;
    const bookmarked = ch.isBookmarked || bookmarkedChapterIds.has(ch.id);
    return [
      { label: ch.isRead ? translate("ui_markAsUnread") : translate("ui_markAsRead"), icon: ch.isRead ? Circle : CheckCircle, onClick: () => markRead(ch.id, !ch.isRead) },
      { label: bookmarked ? translate("detail_actions_removeBookmark") : translate("reader_more_bookmarkChapter"), icon: BookmarkSimple, onClick: () => toggleChapterBookmark(ch) },
      { separator: true },
      { label: translate("ui_markAboveAsRead"),   icon: CheckCircle, onClick: () => markAboveRead(idx),   disabled: above.filter(c => !c.isRead).length === 0 },
      { label: translate("ui_markAboveAsUnread"), icon: Circle,      onClick: () => markAboveUnread(idx), disabled: !above.some(wasRead) },
      { separator: true },
      { label: translate("ui_markBelowAsRead"),   icon: CheckCircle, onClick: () => markBelowRead(idx),   disabled: idx === last || below.filter(c => !c.isRead).length === 0 },
      { label: translate("ui_markBelowAsUnread"), icon: Circle,      onClick: () => markBelowUnread(idx), disabled: idx === last || !below.some(wasRead) },
      { separator: true },
      { label: ch.isDownloaded ? translate("detail_download_delete") : translate("detail_actions_download"), icon: ch.isDownloaded ? Trash : Download, danger: ch.isDownloaded, onClick: () => ch.isDownloaded ? deleteDownloaded(ch.id) : enqueueChapterIds([ch.id], ch.name) },
      { separator: true },
      { label: translate("ui_downloadNext5FromHere"), icon: DownloadSimple, onClick: () => enqueueMultiple(sortedChapters.slice(idx, idx + 5).filter(c => !c.isDownloaded).map(c => c.id)) },
      { label: translate("ui_downloadAllFromHere"),    icon: DownloadSimple, onClick: () => enqueueMultiple(sortedChapters.slice(idx).filter(c => !c.isDownloaded).map(c => c.id)) },
      { separator: true },
      // The row checkboxes only show once something is selected, so this is where a selection starts.
      { label: translate("detail_selection_select"), icon: CheckCircle, onClick: () => { selectedIds = new Set([...selectedIds, ch.id]); } },
    ];
  }

  function handleFolderOutside(e: MouseEvent) { if (folderPickerRef && !folderPickerRef.contains(e.target as Node)) { folderPickerOpen = false; folderCreating = false; folderNewName = ""; } }

  $effect(() => {
    if (dlOpen) scheduleDownloadQueueRefresh(0);
  });
  $effect(() => {
    if (folderPickerOpen) { setTimeout(() => document.addEventListener("mousedown", handleFolderOutside, true), 0); }
    else document.removeEventListener("mousedown", handleFolderOutside, true);
  });

  function enqueueNext(n: number) {
    const next = nextChaptersInReadingOrder(chaptersAsc, continueChapter?.chapter, n);
    if (next.length) enqueueMultiple(next.filter(c => !c.isDownloaded).map(c => c.id));
  }

  const downloadNextOptions = $derived.by(() => {
    if (!continueChapter || !chaptersAsc.includes(continueChapter.chapter)) return [];
    return [5, 10, 25].map((amount) => ({
      amount,
      available: nextChaptersInReadingOrder(chaptersAsc, continueChapter.chapter, amount).filter(c => !c.isDownloaded).length,
    }));
  });

  function enqueueRange(fromText: string, toText: string) {
    const from = parseFloat(fromText), to = parseFloat(toText);
    if (isNaN(from) || isNaN(to)) return;
    const lo = Math.min(from, to), hi = Math.max(from, to);
    enqueueMultiple(sortedChapters.filter(c => c.chapterNumber >= lo && c.chapterNumber <= hi && !c.isDownloaded).map(c => c.id));
  }

  async function createCategory() {
    const name = folderNewName.trim();
    if (!name || !store.activeManga) return;
    try {
      const res = await gql<{ createCategory: { category: Category } }>(CREATE_CATEGORY, { name });
      const cat = res.createCategory.category;
      await gql(UPDATE_MANGA_CATEGORIES, { mangaId: store.activeManga.id, addTo: [cat.id], removeFrom: [] });
      allCategories   = normalizeCategories([...allCategories, cat]);
      mangaCategories = normalizeCategories([...mangaCategories, cat]);
      syncShelves([...store.categories, cat], cat.id, true);
    } catch (e) { console.error(e); }
    folderNewName = ""; folderCreating = false;
  }

  async function toggleCategory(cat: Category) {
    if (!store.activeManga) return;
    const inCat = mangaCategories.some(c => c.id === cat.id);
    try {
      await gql(UPDATE_MANGA_CATEGORIES, {
        mangaId:    store.activeManga.id,
        addTo:      inCat ? [] : [cat.id],
        removeFrom: inCat ? [cat.id] : [],
      });
      mangaCategories = normalizeCategories(
        inCat
          ? mangaCategories.filter(c => c.id !== cat.id)
          : [...mangaCategories, cat]
      );
      syncShelves(store.categories, cat.id, !inCat);
    } catch (e) { console.error(e); }
  }

  /** The sidebar and the Library count the works of each shelf from the shared list. */
  function syncShelves(categories: Category[], categoryId: number, member: boolean) {
    if (!manga) return;
    setCategories(normalizeCategories(withCategoryMember(categories, categoryId, manga, member)));
    cache.clearGroup(CACHE_GROUPS.LIBRARY);
  }

  // Paired devices change read state through Core while this page is open; coming back to the window shows it.
  function reloadChaptersOnFocus() {
    if (store.activeManga && chapters.length > 0) void reloadChapters(store.activeManga.id).catch(() => {});
  }

  // While a library arrives from a paired device its works come first, so a list still empty is not the last word.
  const chaptersOnTheWay = $derived.by(() => loadingChapters || (libraryLookupGate.syncing && Boolean(manga?.inLibrary)));

  // Its page is open, so its chapters are saved before those of the other works still arriving.
  const workAwaitingChapters = $derived.by(() =>
    chaptersOnTheWay && !loadingChapters && chapters.length === 0 ? manga?.id ?? null : null,
  );
  $effect(() => {
    const id = workAwaitingChapters;
    if (id !== null) untrack(() => void bringChaptersFirst(id).catch(() => {}));
  });

  async function bringChaptersFirst(id: number) {
    const profileId = normalizeLocalProfileId(store.runtimeResolvedLocalProfileId);
    if (!profileId) return;
    const { manga: work } = await gql<{ manga: { sourceId: string; url: string } }>(GET_MANGA_ADDRESS, { id });
    const landed = await syncdBringWorkFirst(profileId, work.sourceId, work.url);
    if (landed && store.activeManga?.id === id) await reloadChapters(id);
  }

  function reloadAfterSync() {
    // A work opened before its chapters arrived has none on screen yet, and those are what just landed.
    if (store.activeManga) void reloadChapters(store.activeManga.id).catch(() => {});
    if (manga) void reloadLibraryState(manga.id).catch(() => {});
  }

  onMount(() => {
    void refreshDownloadQueue({ reschedule: true });
    window.addEventListener("focus", reloadChaptersOnFocus);
    // A change that was only received reaches Suwayomi a moment later, and says so again then. What
    // already landed is read at once, and a later notice never puts off a reload already planned.
    let syncedReloadTimer: ReturnType<typeof setTimeout> | null = null;
    let syncedReloadDue = 0;
    const syncedUnlisten = listenSyncdComicLibraryChanged(({ localProfileId, landedWorks, libraryReloaded }) => {
      if (localProfileId !== normalizeLocalProfileId(store.runtimeResolvedLocalProfileId)) return;
      if (landedWorks && !landedWorks.includes(store.activeManga?.id ?? -1)) return;
      const delayMs = landedWorks || libraryReloaded ? 50 : 3000;
      if (syncedReloadTimer) {
        if (syncedReloadDue <= Date.now() + delayMs) return;
        clearTimeout(syncedReloadTimer);
      }
      syncedReloadDue = Date.now() + delayMs;
      syncedReloadTimer = setTimeout(() => { syncedReloadTimer = null; reloadAfterSync(); }, delayMs);
    }).catch(() => null);
    return () => {
      window.removeEventListener("focus", reloadChaptersOnFocus);
      if (syncedReloadTimer) clearTimeout(syncedReloadTimer);
      void syncedUnlisten.then((unlisten) => unlisten?.());
      mangaAbort?.abort();
      chapterAbort?.abort();
      clearChapterReconnect();
      clearDownloadQueuePoll();
      leaveRow();
    };
  });

  // Series link

  const linkedIds = $derived(
    store.activeManga ? (store.settings.mangaLinks?.[store.activeManga.id] ?? []) : []
  );
  // "Same series" fact: the linked works the app already knows by name (library snapshot or the picker list).
  const linkedWorks = $derived(linkedIds.map((id) => {
    const work = allMangaForLink.find((m) => m.id === id) ?? store.libraryMangaSnapshot.find((m) => m.id === id);
    return { id, title: work?.title ?? null, source: comicSourceName(work?.source) || null };
  }));

  // About column: the trackers you are signed in to, with this work's status and score where it is linked.
  let trackers = $state.raw<Tracker[]>([]);
  let trackRecords = $state.raw<TrackRecord[]>([]);
  let trackingLoadedFor: number | null = null;

  function loadTracking(id: number) {
    trackingLoadedFor = id;
    void Promise.all([
      gql<{ trackers?: { nodes?: Tracker[] | null } | null }>(GET_TRACKERS),
      gql<{ manga?: { trackRecords?: { nodes?: TrackRecord[] | null } | null } | null }>(GET_MANGA_TRACK_RECORDS, { mangaId: id }),
    ]).then(([trackerData, recordData]) => {
      if (trackingLoadedFor !== id) return;
      trackers = trackerData?.trackers?.nodes ?? [];
      trackRecords = recordData?.manga?.trackRecords?.nodes ?? [];
    }).catch(() => {
      if (trackingLoadedFor !== id) return;
      trackers = [];
      trackRecords = [];
    });
  }

  $effect(() => {
    const id = activeMangaId;
    if (!id || trackingOpen) return;
    untrack(() => loadTracking(id));
  });

  const trackRows = $derived(trackers
    .filter((tracker) => tracker.isLoggedIn)
    .map((tracker) => {
      const record = trackRecords.find((entry) => entry.trackerId === tracker.id) ?? null;
      const statusName = record ? tracker.statuses?.find((entry) => entry.value === record.status)?.name ?? null : null;
      const status = statusName ? trackerStatusLabel(statusName, $_) : null;
      const score = record && record.displayScore && Number(record.score ?? record.displayScore) !== 0 ? record.displayScore : null;
      return { id: tracker.id, name: tracker.name, record, status, score };
    }));

  const latestUploadAt = $derived(chapters.reduce((latest, ch) => Math.max(latest, Number(ch.uploadDate) || 0), 0));
  const addedAt = $derived(store.activeManga?.inLibrary === false ? 0 : mangaLibraryTimes(store.activeManga ?? {}).addedAt);
  // Opened from a migration dialog: a match on another extension, shown as that extension has it
  // until it is added (no tracking, no read counts; Back returns to the dialog).
  const migrationPeek = $derived(migrationPeekFor("manga", store.activeManga?.id));
  const peekNotInLibrary = $derived.by(() => Boolean(migrationPeek) && !(manga?.inLibrary ?? store.activeManga?.inLibrary));
  const shownSourceName = $derived.by(() => comicSourceName(manga?.source) || comicSourceName(store.activeManga?.source));
  const peekSourceName = $derived.by(() => migrationPeek?.trail.source || shownSourceName);

  function openMigration() {
    if (!manga) return;
    openMigrationDialog({
      kind: "manga",
      manga,
      currentChapters: chapters,
      onMigrated: (newManga) => {
        setActiveManga(newManga);
        cache.clear(CACHE_KEYS.LIBRARY);
      },
    });
  }
  const scanlatorFact = $derived(scanlatorOptions.length > 3
    ? `${scanlatorOptions.slice(0, 3).join(", ")} +${scanlatorOptions.length - 3}`
    : scanlatorOptions.join(", "));

  // Works come from the library; one linked from elsewhere stays listed so it can be unlinked.
  const linkCandidates = $derived<LinkCandidate<number>[]>(allMangaForLink
    .filter((work) => work.id !== store.activeManga?.id && (work.inLibrary || linkedIds.includes(work.id)))
    .map((work) => ({
      id: work.id,
      title: work.title,
      author: work.author ?? null,
      coverUrl: resolveMangaCoverUrl(work, { context: "detail", persistence: "persistent", cacheGeneration: store.libraryCoverCacheGeneration }),
      source: comicSourceName(work.source) || null,
      chapterCount: linkChapterCounts.get(work.id) ?? null,
    })));

  function openLinkPicker() {
    linkPickerOpen = true;
    if (!allMangaForLink.length && !loadingLinkList) loadLinkList();
  }

  function loadLinkList() {
    loadingLinkList = true;
    linkListError = null;
    linkChapterCounts = new Map(store.libraryMangaSnapshot.flatMap((work) => {
      const count = work.chapters?.totalCount ?? work.chapterCount;
      return count === undefined ? [] : [[work.id, count] as const];
    }));
    gql<{ mangas: { nodes: Manga[] } }>(GET_ALL_MANGA)
      .then(d => {
        allMangaForLink = d.mangas.nodes;
        if (allMangaForLink.some((work) => work.inLibrary && !linkChapterCounts.has(work.id))) loadLinkChapterCounts();
      })
      // A failed load is not an empty library: say so and let the user retry.
      .catch((error) => { linkListError = error instanceof Error ? error.message : String(error); })
      .finally(() => { loadingLinkList = false; });
  }

  // The counts only add a detail to each row, so the list never waits for them or fails with them.
  // Suwayomi goes through every chapter for them, so it is only asked when the library here does not know one.
  function loadLinkChapterCounts() {
    gql<{ mangas?: { nodes: Array<{ id: number; chapters?: { totalCount: number } | null }> } }>(GET_LIBRARY_CHAPTER_COUNTS)
      .then((d) => { linkChapterCounts = new Map((d.mangas?.nodes ?? []).map((work) => [work.id, work.chapters?.totalCount ?? 0])); })
      .catch(() => {});
  }

  // Link as same series in the Browse quick preview opens this work with its picker up.
  $effect(() => {
    const id = store.activeManga?.id;
    if (id === undefined || store.seriesLinkPickerFor !== id) return;
    untrack(() => {
      store.seriesLinkPickerFor = null;
      openLinkPicker();
    });
  });

  function toggleLink(otherId: number) {
    if (!store.activeManga) return;
    if (linkedIds.includes(otherId)) unlinkManga(store.activeManga.id, otherId);
    else linkManga(store.activeManga.id, otherId);
  }
</script>

<svelte:window onkeydown={clearSelectionOnEscape} />

{#if store.activeManga}
  <SeriesDetailV3Shell
    mediaKind="manga"
    title={manga?.title ?? store.activeManga.title}
    subtitle={[manga?.author, manga?.artist].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" / ") || null}
    coverUrl={resolveMangaCoverUrl(manga ?? store.activeManga, {
      context: "detail",
      persistence: store.activeManga.inLibrary ? "persistent" : "memory",
      cacheGeneration: store.libraryCoverCacheGeneration,
    })}
    fallbackLabel={$_("detail.fallbackManga")}
    statusLabel={statusLabel}
    sourceLabel={comicSourceName(manga?.source) || null}
    sourceLine={shownSourceName ? $_("detail.sourceLine", { source: shownSourceName }) : null}
    description={manga?.description ?? null}
    tags={manga?.genre ?? []}
    tagLabel={(tag) => genreDisplayLabel(tag, currentAppLocale())}
    loading={loadingManga}
    progressLabel={!peekNotInLibrary && totalCount > 0 && readCount > 0 ? $_("detail.progressRead", { read: readCount, total: totalCount }) : null}
    progressPercent={progressPct}
    onTagClick={(g) => { openSearchBrowseFeatured(g); setActiveManga(null); }}
    continueEyebrow={peekNotInLibrary
      ? peekSourceName ? $_("detail.ribbon.notInLibrary", { source: peekSourceName }) : $_("detail.ribbon.notInLibraryPlain")
      : continueChapter?.type === "continue" ? resumeEyebrow : continueChapter?.type === "reread" ? $_("detail.actions.readAgain") : $_("library_status_notStarted")}
    continueDetail={continueChapter ? mangaChapterTitle(continueChapter.chapter) : ""}
    continueActionLabel={continueChapter
      ? continueChapter.type === "continue"
        ? $_("home_continueReading")
        : continueChapter.type === "reread" ? $_("detail.actions.readAgain") : $_("detail.actions.startReading")
      : $_(chaptersOnTheWay ? "ui_loadingChapters" : "detail.empty.noChapters")}
    onContinue={continueChapter ? () => openChapterReader(continueChapter.chapter) : undefined}
    metrics={peekNotInLibrary ? [] : [
      { label: $_("detail.stats.chapters"), value: metricValue(totalCount) },
      { label: unreadCount === 1 ? $_("books_unread") : $_("detail.stats.unread"), value: metricValue(unreadCount) },
      { label: downloadedCount === 1 ? $_("detail_stats_downloadedOne") : $_("detail.stats.downloaded"), value: metricValue(downloadedCount) },
    ]}
    summaryLabel={peekNotInLibrary && totalCount > 0
      ? totalCount === 1 ? $_("preview.chapterCountOne") : $_("detail.chapterCount", { count: totalCount })
      : null}
  >
    {#snippet topbarActions()}
      {#if manga?.realUrl}
        <a href={manga.realUrl} target="_blank" rel="noreferrer" class="series-utility" title={$_("detail.actions.openInBrowser")} aria-label={$_("detail.actions.openInBrowser")}>
          <ArrowSquareOut size={14} weight="light" />
          {$_("detail.actions.openInBrowser")}
        </a>
      {/if}
      <button class="series-utility" type="button" onclick={refreshChapters} disabled={refreshing} title={$_("detail.actions.refreshChapters")}>
        <ArrowsClockwise size={14} weight="light" class={refreshing ? "anim-spin" : ""} />
        {$_("detail.actions.refreshChapters")}
      </button>
    {/snippet}

    {#snippet primaryAction()}
      <button class="series-primary" disabled={!continueChapter} onclick={() => continueChapter && openChapterReader(continueChapter.chapter)}>
        <Play size={13} weight="fill" />
        {#if continueChapter}
          {continueChapter.type === "continue"
            ? $_("detail.actions.continueChapter", { chapter: continueChapter.chapter.chapterNumber, page: (continueChapter.chapter.lastPageRead ?? 0) > 0 ? $_("detail.pageSuffix", { page: (continueChapter.chapter.lastPageRead ?? 0) + 1 }) : "" })
            : continueChapter.type === "reread" ? $_("detail.actions.readAgain") : $_("detail.actions.startReading")}
        {:else}
          {$_(chaptersOnTheWay ? "ui_loadingChapters" : "detail.empty.noChapters")}
        {/if}
      </button>
    {/snippet}

    {#snippet secondaryActions()}
      <DetailLibraryAction bind:this={libraryAction} workId={manga?.id} inLibrary={Boolean(manga?.inLibrary)} disabled={togglingLibrary || loadingManga} onadd={() => setInLibrary(true)} onremove={() => setInLibrary(false)} />
      <button class="series-action" onclick={() => trackingOpen = true} disabled={!store.activeManga} title={$_("detail.actions.tracking")} aria-label={$_("detail.actions.tracking")}>
        <Target size={14} weight="regular" />
        {$_("detail.actions.tracking")}
      </button>
      {#if chapters.length > 0}
        <div class="dl-wrap">
          <button class="series-action dl-unified-btn" class:active={dlOpen} class:dl-has-count={downloadedCount > 0} class:dl-downloading={downloadButtonState === "active"} class:dl-error={downloadButtonState === "error"} onclick={() => dlOpen = !dlOpen} title={$_("detail.download.options")} aria-label={$_("detail.actions.download")}>
            {#if downloadButtonState === "active"}<CircleNotch size={14} weight="regular" class="anim-spin" />{:else}<DownloadSimple size={14} weight="regular" />{/if}
            {$_("detail.actions.download")}
            {#if downloadButtonState === "error" || activeSeriesDownloadCount > 0}
              <span class="dl-unified-count" class:dl-unified-alert={downloadButtonState === "error"}>
                {downloadButtonState === "error" ? "!" : activeSeriesDownloadCount}
              </span>
            {/if}
          </button>
          {#if dlOpen}
            <DetailDownloadMenu
              downloaded={downloadedCount}
              total={totalCount}
              status={activeSeriesDownloadCount > 0 ? $_("detail.downloadsActive", { count: activeSeriesDownloadCount }) : null}
              nextFrom={continueChapter?.chapter.chapterNumber ?? null}
              nextOptions={downloadNextOptions}
              unreadCount={sortedChapters.filter(c => !c.isRead && !c.isDownloaded).length}
              notDownloadedCount={sortedChapters.filter(c => !c.isDownloaded).length}
              deleting={deletingAll}
              onNext={enqueueNext}
              onRange={enqueueRange}
              onUnread={() => enqueueMultiple(sortedChapters.filter(c => !c.isRead && !c.isDownloaded).map(c => c.id))}
              onAll={() => enqueueMultiple(sortedChapters.filter(c => !c.isDownloaded).map(c => c.id))}
              onDeleteAll={() => void deleteAllDownloads()}
              onClose={() => dlOpen = false}
            />
          {/if}
        </div>
      {/if}
    {/snippet}

    {#snippet utilityActions(closeMenu)}
      <div class="fp-wrap" bind:this={folderPickerRef}>
        <button class="series-utility" class:active={hasFolders} onclick={() => folderPickerOpen = !folderPickerOpen} title={$_("detail.actions.folders")}><FolderSimplePlus size={14} weight="regular" /> {$_("detail.actions.folder")}</button>
        {#if folderPickerOpen}
          <div class="fp-menu">
            {#if catsLoading}
              <NocturneState layout="compact" busy tone="info" eyebrow={$_("detail.actions.folders")} title={$_("detail.folders.loading")} />
            {:else if allCategories.length === 0 && !folderCreating}
              <NocturneState layout="compact" tone="info" icon="folder" eyebrow={$_("detail.actions.folders")} title={$_("detail.folders.emptyTitle")} body={$_("detail.folders.emptyBody")} />
            {/if}
            {#each allCategories as cat (cat.id)}
              {@const isIn = mangaCategories.some(c => c.id === cat.id)}
              <button class="fp-item" class:fp-item-active={isIn} onclick={() => toggleCategory(cat)}><span class="fp-check" aria-hidden="true">{isIn ? "✓" : ""}</span>{getCategoryDisplayName(cat)}</button>
            {/each}
            <div class="fp-div"></div>
            {#if folderCreating}
              <div class="fp-create"><input class="fp-input" placeholder={$_("detail_folders_namePlaceholder")} bind:value={folderNewName} onkeydown={(e) => { if (e.key === "Enter") createCategory(); if (e.key === "Escape") { folderCreating = false; folderNewName = ""; } }} use:focusOnMount /><button class="fp-confirm" onclick={createCategory} disabled={!folderNewName.trim()}>{$_("detail_folders_add")}</button><button class="fp-cancel" onclick={() => { folderCreating = false; folderNewName = ""; }}><X size={12} weight="light" /></button></div>
            {:else}
              <button class="fp-new" onclick={() => folderCreating = true}><span class="fp-check" aria-hidden="true"><FolderSimplePlus size={15} weight="light" /></span>{$_("ui_newFolder")}</button>
            {/if}
          </div>
        {/if}
      </div>
      <button class="series-utility" class:active={linkedIds.length > 0} onclick={openLinkPicker} title={$_("ui_linkAsSameSeries")} aria-label={`${$_("ui_linkAsSameSeries")}${linkedIds.length > 0 ? ` (${linkedIds.length})` : ""}`}>
        <LinkSimpleHorizontalBreak size={13} weight={linkedIds.length > 0 ? "fill" : "light"} />
        {$_("ui_linkAsSameSeries")}{linkedIds.length > 0 ? ` (${linkedIds.length})` : ""}
      </button>
      {#if !migrationPeek}
        <!-- The chapters carry the read progress the migration moves, so it waits for them. -->
        <button class="series-utility" onclick={openMigration} disabled={!manga || loadingChapters} title={$_("detail.actions.switchSource")} aria-label={$_("detail.actions.switchSource")}>
          <ArrowsLeftRight size={15} weight="light" />
          {$_("detail.actions.migrate")}
        </button>
      {/if}
      {#if manga?.realUrl}
        <CopyLinkItem url={manga.realUrl} onclose={closeMenu} />
      {/if}
      {#if manga?.inLibrary}
        <button class="series-utility series-danger" type="button" disabled={togglingLibrary} onclick={() => { closeMenu(); void libraryAction?.remove(); }}>
          <Trash size={14} weight="light" />
          {$_("ui_removeFromLibrary")}
        </button>
      {/if}
    {/snippet}

    {#snippet detailsExtra()}
      {#if trackRows.length > 0 && !peekNotInLibrary}
        <div class="v3-track">
          {#each trackRows as row (row.id)}
            <div class="v3-track-row">
              <span class={["v3-track-dot", row.record && "is-bound"]}></span>
              <span class="v3-track-name">{row.name}</span>
              {#if row.status}<span class="v3-track-status">{row.status}</span>{/if}
              {#if row.score}
                <span class="v3-track-end">{$_("detail_tracking_score", { score: row.score })}</span>
              {:else if !row.record}
                <button type="button" class="v3-track-end" onclick={() => trackingOpen = true}>{$_("detail_tracking_link")}</button>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
      <div class="v3-details-stack">
        {#each linkedWorks as work (work.id)}
          <div class="detail-row">
            <span class="detail-key">{$_("detail_facts_sameSeries")}</span>
            <span class="detail-val detail-val-link">
              <span class="detail-link-title">{work.title ?? $_("detail.link.linked")}</span>
              {#if work.source}<span class="detail-link-source">{$_("detail_facts_onSource", { source: work.source })}</span>{/if}
              <button type="button" class="detail-link-unlink" onclick={() => store.activeManga && unlinkManga(store.activeManga.id, work.id)}>{$_("ui_unlink")}</button>
            </span>
          </div>
        {/each}
        {#if hasFolders}<div class="detail-row"><span class="detail-key">{$_("detail_actions_folders")}</span><span class="detail-val">{assignedFolders.map(getCategoryDisplayName).join(", ")}</span></div>{/if}
        {#if statusLabel}<div class="detail-row"><span class="detail-key">{$_("detail_table_status")}</span><span class="detail-val">{statusLabel}</span></div>{/if}
        {#if scanlatorFact}<div class="detail-row"><span class="detail-key">{$_("preview_scanlators")}</span><span class="detail-val">{scanlatorFact}</span></div>{/if}
        {#if latestUploadAt > 0}<div class="detail-row"><span class="detail-key">{$_("detail_facts_updated")}</span><span class="detail-val">{formatDate(String(latestUploadAt))}</span></div>{/if}
        {#if addedAt > 0}<div class="detail-row"><span class="detail-key">{$_("detail_facts_added")}</span><span class="detail-val">{formatAppDate(addedAt, { month: "long", year: "numeric" })}</span></div>{/if}
      </div>
    {/snippet}

    {#snippet chapterControls()}
      <div class="list-header-left">
        {#if hasSelection}
          <span class="sel-count">{$_("detail.selection.selected", { count: selectedIds.size })}</span>
          <button class="series-select-btn" onclick={downloadSelected} title={$_("detail.selection.downloadSelected")}><Download size={13} weight="light" /></button>
          <button class="series-select-btn sel-action-danger" onclick={deleteSelected} title={$_("detail.selection.deleteSelectedDownloads")}><Trash size={13} weight="light" /></button>
          <button class="series-select-btn" onclick={() => markSelectedRead(true)} title={$_("detail.selection.markSelectedRead")}><CheckCircle size={13} weight="light" /></button>
          <button class="series-select-btn" onclick={() => markSelectedRead(false)} title={$_("detail.selection.markSelectedUnread")}><Circle size={13} weight="light" /></button>
          <button class="series-select-btn" onclick={clearSelection} title={$_("detail.selection.clear")}><X size={13} weight="light" /></button>
        {:else}
          <button class="series-toolbar-btn" onclick={toggleAllRead} aria-label={unreadCount > 0 ? $_("detail_markAllRead") : $_("detail_markAllUnread")} title={unreadCount > 0 ? $_("detail_markAllRead") : $_("detail_markAllUnread")}>
            <Check size={14} weight="bold" />
            <span class="chapter-control-label">{unreadCount > 0 ? $_("detail_markAllRead") : $_("detail_markAllUnread")}</span>
          </button>
          <ChapterListOptions direction={sortDir} dateSort={sortMode === "uploadDate"} dateLabel={$_("ui_uploadDate")}
            sourceActive={hasScanlatorPreference} filters={chapterFilters}
            onDirection={(next) => setChapterSort(next)}
            onDateSort={() => {
              updateSettings({ chapterSortMode: "uploadDate", chapterSortDir: sortMode === "uploadDate" && sortDir === "desc" ? "asc" : "desc" });
              chapterPage = 1;
            }}
            onFilter={(key, checked) => { chapterFilters[key] = checked; chapterPage = 1; }}
            onReset={resetChapterOptions}>
            {#snippet options()}
              {#if scanlatorOptions.length > 1}
                <p class="chapter-scanlator-label">{$_("preview_scanlator")}</p>
                <details class="chapter-scanlators">
                  <summary title={scanlatorButtonText}><span>{scanlatorButtonText}</span><CaretDown size={14} aria-hidden="true" /></summary>
                  <div>
                    <button type="button" aria-pressed={mangaReaderPrefs.scanlatorFilter.length === 0}
                      onclick={() => updateScanlatorPrefs({ scanlatorFilter: [] })}>{$_("ui_anyScanlator")}</button>
                    {#each scanlatorOptions as scanlator (scanlator)}
                      <button type="button" aria-pressed={mangaReaderPrefs.scanlatorFilter.includes(scanlator)}
                        onclick={() => toggleScanlatorFilter(scanlator)}>{scanlator}</button>
                    {/each}
                  </div>
                </details>
              {/if}
              <!-- Not in the mockup: the order basis sits in the row list, beside the filters. -->
              <label class="chapter-list-field">
                <span>{$_("chapter_list_order_basis")}</span>
                <span class="chapter-list-select">
                  <select value={chapterOrder} disabled={sortMode === "uploadDate"}
                    onchange={(event) => setChapterSort(sortDir, event.currentTarget.value === "chapterNumber" ? "chapterNumber" : "source")}>
                    <option value="source">{$_("ui_sourceOrder")}</option>
                    <option value="chapterNumber">{$_("ui_chapterNumber")}</option>
                  </select>
                  <CaretDown size={14} aria-hidden="true" />
                </span>
              </label>
            {/snippet}
          </ChapterListOptions>
        {/if}
      </div>
      <div class="list-header-right"></div>
    {/snippet}

    {#snippet chapterList()}
      {#if chaptersUnavailable && chapters.length > 0}
        <NocturneState layout="compact" tone="warning" icon="plug" eyebrow={$_("detail.stats.chapters")} title={$_("setup.serverOfflineTitle")} body={$_("detail.chapters.showingLastKnown")} actions={[{ label: $_("shell.detailState.retry"), kind: "secondary", onClick: () => { if (store.activeManga) loadChapters(store.activeManga.id); } }]} />
      {/if}
      <div class={viewMode === "grid" ? "ch-grid v3-ch-grid" : ["ch-list v3-ch-list", untitledList && "is-untitled"]}>
        {#if chaptersOnTheWay && chapters.length === 0}
          {#if viewMode === "grid"}{#each Array(24) as _, i (i)}<div class="grid-cell-skeleton skeleton"></div>{/each}{:else}{#each Array(8) as _, i (i)}<div class="row-skeleton"><div class="skeleton sk-line" style="width:55%;height:12px"></div><div class="skeleton sk-line" style="width:25%;height:11px"></div></div>{/each}{/if}
        {:else if chaptersUnavailable && chapters.length === 0}
          <NocturneState layout="compact" tone="warning" icon="plug" eyebrow={$_("detail.stats.chapters")} title={$_("detail.empty.chaptersUnavailable")} body={$_("detail.errors.couldNotReachSuwayomi")} actions={[{ label: $_("shell.detailState.retry"), kind: "primary", onClick: () => { if (store.activeManga) loadChapters(store.activeManga.id); } }]} />
        {:else if visibleChapters.length === 0}
          <NocturneState layout="compact" tone="info" icon="search" eyebrow={$_("detail.stats.chapters")} title={$_("detail.empty.noChaptersMatch")} body={$_("detail.empty.tryAnotherScanlator")} />
        {:else if viewMode === "grid"}
          {#each visibleChapters as ch (ch.id)}
            {@const i = sortedIndexById.get(ch.id) ?? -1}
            {@const secondaryLabel = mangaChapterSecondaryLabel(ch)}
            {@const inProgress = !ch.isRead && (ch.lastPageRead ?? 0) > 0}
            {@const gridProgress = ch.isRead ? 100 : (ch.pageCount > 0 ? Math.min(100, ((ch.lastPageRead ?? 0) / ch.pageCount) * 100) : 0)}
            <button class="grid-cell" class:read={ch.isRead} class:in-progress={inProgress} onpointerenter={() => enterRow(ch)} onpointerleave={leaveRow} onclick={() => openChapterReader(ch)} oncontextmenu={(e) => { e.preventDefault(); ctx = { x: e.clientX, y: e.clientY, chapter: ch, idx: i }; }} title={mangaChapterTitle(ch)}>
              <span class="grid-cell-title">{mangaChapterPrimaryLabel(ch)}</span>
              {#if secondaryLabel}<span class="grid-cell-sub">{secondaryLabel}</span>{/if}
              <span class="chapter-progress" class:is-empty={gridProgress <= 0}><span class="chapter-progress__fill" style={`width: ${gridProgress}%`}></span></span>
              {#if ch.isDownloaded}<span class="grid-cell-dl" title={$_("detail.stats.downloaded")}></span>{/if}
              {#if ch.isRead}<span class="grid-cell-dot"></span>{/if}
              {#if enqueueing.has(ch.id)}<span class="grid-cell-spinner"><CircleNotch size={10} weight="light" class="anim-spin" /></span>{/if}
            </button>
          {/each}
        {:else}
          {#each pageChapters as ch (ch.id)}
            {@const idxInSorted = sortedIndexById.get(ch.id) ?? -1}{@const isSelected = selectedIds.has(ch.id)}{@const rowProgress = ch.isRead ? 100 : (ch.pageCount > 0 ? Math.min(100, ((ch.lastPageRead ?? 0) / ch.pageCount) * 100) : 0)}{@const secondaryLabel = mangaChapterSecondaryLabel(ch)}{@const hasDistinctTitle = Boolean(secondaryLabel)}{@const isResumeChapter = continueChapter?.type === "continue" && continueChapter.chapter.id === ch.id}{@const activeDownload = downloadQueueByChapterId.get(ch.id)}{@const isDownloading = Boolean(activeDownload && activeDownload.state !== "ERROR" && activeDownload.state !== "FINISHED") || enqueueing.has(ch.id)}{@const downloadPct = activeDownload && activeDownload.state === "DOWNLOADING" && activeDownload.progress > 0 ? Math.min(99, Math.max(1, Math.round(activeDownload.progress * 100))) : null}
            <div role="button" tabindex="0" class="ch-row v3-ch-row" class:read={ch.isRead} class:ch-selected={isSelected} class:has-chapter-title={hasDistinctTitle} class:is-current={isResumeChapter} onpointerenter={() => enterRow(ch)} onpointerleave={leaveRow} onclick={(e) => hasSelection ? toggleSelect(ch.id, e) : openChapterReader(ch)} onkeydown={(e) => e.key === "Enter" && (hasSelection ? toggleSelect(ch.id, e) : openChapterReader(ch))} oncontextmenu={(e) => { e.preventDefault(); ctx = { x: e.clientX, y: e.clientY, chapter: ch, idx: idxInSorted }; }}>
              <div class="ch-left">
                <button class="ch-check" class:ch-check-visible={hasSelection} onclick={(e) => toggleSelect(ch.id, e)} title={$_("detail.selection.select")}>{#if isSelected}<CheckCircle size={15} weight="fill" />{:else}<Circle size={15} weight="light" />{/if}</button>
                <span class="ch-number">{mangaChapterDisplayNumber(ch, idxInSorted + 1)}</span>
                <span class="ch-title">
                  <span class="ch-name">{hasDistinctTitle ? secondaryLabel : mangaChapterPrimaryLabel(ch)}</span>
                  {#if !ch.isRead && !peekNotInLibrary}<span class="ch-unread-dot" title={$_("ui_markAsUnread")}></span>{/if}
                  {#if ch.isBookmarked || bookmarkedChapterIds.has(ch.id)}<span class="ch-bookmark" role="img" title={$_("bookDetail_filter_bookmarked")} aria-label={$_("bookDetail_filter_bookmarked")}><BookmarkSimple size={12} weight="fill" /></span>{/if}
                </span>
                <div class="chapter-progress" class:is-empty={rowProgress <= 0}><div class="chapter-progress__fill" style={`width: ${rowProgress}%`}></div></div>
              </div>
              {#if isResumeChapter}<span class="rp" style={`--row-progress: ${rowProgress}%`} aria-hidden="true"></span>{/if}
              <span class="ch-provider" class:is-page={Boolean(ch.lastPageRead && ch.lastPageRead > 0 && !ch.isRead)}>
                {ch.lastPageRead && ch.lastPageRead > 0 && !ch.isRead ? $_("detail_pageNumber", { value: ch.lastPageRead + 1 }) : effectiveScanlator(ch, sourceScanlatorFallback)}
              </span>
              <span class="ch-pages">{(ch.pageCount ?? 0) > 0 ? $_("bookDetail_pageCount", { count: ch.pageCount }) : ""}</span>
              <span class="ch-date">{ch.uploadDate ? formatDate(ch.uploadDate) : ""}</span>
              <div class="ch-status" class:ch-status-downloaded-row={ch.isDownloaded} class:ch-status-downloading-row={isDownloading} class:ch-status-read-row={ch.isRead}>
                <span class="ch-status-read">
                  {#if ch.isRead}
                    <Check size={14} weight="bold" class="ch-check-read" title={$_("bookDetail_filter_read")} />
                  {/if}
                </span>
                <span class="ch-status-dl">
                  <span class="ch-status-rest">
                    {#if downloadPct !== null}
                      <span class="ch-dl-pct">{downloadPct}%</span>
                    {:else if isDownloading}
                      <CircleNotch size={14} weight="regular" class="anim-spin enqueue-icon" />
                    {:else if ch.isDownloaded}
                      <DownloadSimple size={14} weight="fill" class="ch-check-dl" title={$_("detail.stats.downloaded")} />
                    {/if}
                  </span>
                  <span class="ch-status-hover">
                    {#if ch.isDownloaded}
                      <button class="dl-btn dl-btn-delete" onclick={(e) => { e.stopPropagation(); deleteDownloaded(ch.id); }} title={$_("detail.download.delete")}><Trash size={14} weight="regular" /></button>
                    {:else if !isDownloading}
                      <button class="dl-btn" onclick={(e) => { e.stopPropagation(); enqueue(ch, e); }} title={$_("detail.actions.download")}><DownloadSimple size={14} weight="regular" /></button>
                    {/if}
                  </span>
                </span>
              </div>
            </div>
          {/each}
        {/if}
      </div>
    {/snippet}

    {#snippet chapterFooter()}
      {#if totalPages > 1}<div class="pagination-bottom v3-pagination"><button class="series-page-btn" onclick={() => chapterPage = Math.max(1, chapterPage - 1)} disabled={chapterPage === 1}>{$_("library_pagination_prev")}</button><span class="page-num">{chapterPage} / {totalPages}</span><button class="series-page-btn" onclick={() => chapterPage = Math.min(totalPages, chapterPage + 1)} disabled={chapterPage === totalPages}>{$_("library_pagination_next")}</button></div>{/if}
    {/snippet}
  </SeriesDetailV3Shell>

  {#if ctx}<ContextMenu x={ctx.x} y={ctx.y} items={buildCtxItems(ctx.chapter, ctx.idx)} onClose={() => ctx = null} />{/if}
  {#if trackingOpen && store.activeManga}<TrackingPanel
    mangaId={store.activeManga.id}
    mangaTitle={store.activeManga.title}
    coverUrl={resolveMangaCoverUrl(manga ?? store.activeManga, { context: "detail", persistence: store.activeManga.inLibrary ? "persistent" : "memory", cacheGeneration: store.libraryCoverCacheGeneration })}
    progressLabel={totalCount > 0 ? $_("home.inLibraryProgress", { read: readCount, total: totalCount }) : null}
    progressPercent={progressPct}
    onClose={() => trackingOpen = false}
  />{/if}

  {#if linkPickerOpen}
    <LinkWorksDialog
      title={$_("ui_linkAsSameSeries")}
      lede={$_("ui_markTwoMangaAsTheSameSeriesSo")}
      placeholder={$_("ui_searchYourLibrary")}
      work={{ title: store.activeManga.title, author: store.activeManga.author ?? null }}
      candidates={linkCandidates}
      {linkedIds}
      loading={loadingLinkList}
      error={linkListError}
      emptyLabel={$_("detail_link_empty")}
      ontoggle={toggleLink}
      onretry={loadLinkList}
      onclose={() => { linkPickerOpen = false; }}
    />
  {/if}
{/if}
<style>
  /* The window's Scanlator label and select (shell .vl / .select), then 36px rows like the filters below. */
  .chapter-scanlator-label { margin: 0 0 8px; color: var(--ep-ink-3); font-size: 12px; font-weight: 500; line-height: normal; }
  .chapter-scanlators { margin-bottom: 12px; }
  .chapter-scanlators summary {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 32px; padding: 0 8px 0 10px;
    border-radius: var(--ep-radius-md); background: transparent; color: var(--ep-ink-1);
    font-size: 13px; font-weight: 500; list-style: none; cursor: pointer;
  }
  .chapter-scanlators summary > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chapter-scanlators summary :global(svg), .chapter-list-select :global(svg) { flex: none; color: var(--ep-ink-3); }
  .chapter-scanlators summary::-webkit-details-marker { display: none; }
  .chapter-scanlators > div { display: grid; padding: 3px 0; }
  .chapter-scanlators button {
    min-height: 30px; padding: 0 10px; border: 0; border-radius: var(--ep-radius-sm);
    background: transparent; color: var(--ep-ink-2); text-align: start; font: inherit; font-size: 12px; cursor: pointer;
  }
  .chapter-scanlators button[aria-pressed="true"] { color: var(--ep-accent); }
  .chapter-list-select select:hover:not(:disabled), .chapter-scanlators summary:hover, .chapter-scanlators button:hover { color: var(--ep-accent); }
  .chapter-list-field { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; color: var(--ep-ink-1); font-size: 13px; }
  .chapter-list-select { position: relative; display: inline-flex; align-items: center; min-width: 0; }
  .chapter-list-select select {
    appearance: none; max-width: 150px; height: 30px; padding: 0 20px 0 0; border: 0; border-radius: var(--ep-radius-md);
    background: transparent; color: var(--ep-ink-1); font: inherit; font-size: 13px; font-weight: 500; text-overflow: ellipsis; cursor: pointer;
  }
  .chapter-list-select select:disabled { color: var(--ep-ink-3); }
  .chapter-list-select :global(svg) { position: absolute; right: 0; pointer-events: none; }
  .chapter-list-select select:focus-visible, .chapter-scanlators summary:focus-visible, .chapter-scanlators button:focus-visible {
    outline: 2px solid var(--ep-accent); outline-offset: 2px;
  }
  .sort-menu,
  .fp-menu { display: flex; flex-direction: column; gap: 6px; color: var(--component-detail-dl-dropdown-color); }
  .sort-option, .fp-item, .fp-new {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 34px;
    width: 100%;
    padding: 0 10px;
    border: 0;
    border-radius: var(--component-detail-dl-next-btn-border-radius);
    color: var(--component-detail-dl-next-btn-color);
    background: transparent;
    font: var(--component-detail-dl-next-btn-font);
    letter-spacing: 0.03em;
    text-align: left;
    cursor: pointer;
    transition: background 140ms ease, color 140ms ease, transform 140ms ease;
  }
  .sort-option:hover, .sort-option.active, .fp-item:hover, .fp-item-active, .fp-new:hover {
    color: var(--component-detail-dl-next-btn-color-2);
    background: var(--component-detail-dl-next-btn-background);
  }
  .sort-section-label {
    margin: 5px 8px;
    color: var(--component-detail-dl-next-sub-color);
    font: var(--component-detail-dl-next-sub-font);
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .sort-divider, .fp-div { height: 1px; margin: 7px 2px; background: var(--component-detail-fp-div-background); }
  .fp-create { display: flex; align-items: center; gap: 6px; padding: 0; }
  .fp-input {
    min-width: 0;
    height: 32px;
    padding: 0 10px;
    border: var(--component-detail-dl-range-input-border);
    border-radius: var(--component-detail-dl-range-input-border-radius);
    color: var(--component-detail-dl-range-input-color);
    background: var(--component-detail-dl-range-input-background);
    font-size: 11px;
    outline: none;
  }
  .fp-input:focus { border-color: var(--component-detail-dl-range-input-border-color); box-shadow: var(--component-detail-dl-range-input-box-shadow); }
  .fp-confirm, .fp-cancel {
    min-height: 32px;
    padding: 0 10px;
    border: var(--component-detail-dl-range-go-border);
    border-radius: var(--component-detail-dl-range-go-border-radius);
    color: var(--component-detail-dl-range-go-color);
    background: var(--component-detail-dl-range-go-background);
    cursor: pointer;
    transition: background 140ms ease, color 140ms ease, transform 140ms ease;
  }
  .fp-confirm:hover, .fp-cancel:hover { color: var(--component-detail-dl-range-go-color-2); background: var(--component-detail-dl-range-go-background-2); }
  .dl-unified-btn { min-width: 0; }
  .dl-unified-count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: var(--component-detail-dl-unified-count-border-radius); background: var(--component-detail-dl-unified-count-background); font-size: 9px; font-variant-numeric: tabular-nums; }
  .dl-unified-count-empty { display: none; }
  .dl-unified-alert, .sel-action-danger { color: var(--component-detail-sel-action-danger-color); }
  .grid-cell, .grid-cell-skeleton { cursor: pointer; }
  .grid-cell-skeleton { min-height: 74px; border: var(--component-detail-grid-cell-skeleton-border); border-radius: var(--component-detail-grid-cell-skeleton-border-radius); background: var(--component-detail-grid-cell-skeleton-background); }
  .grid-cell-dl, .grid-cell-dot { width: 5px; height: 5px; border-radius: var(--component-detail-grid-cell-dot-border-radius); background: var(--component-detail-grid-cell-dot-background); }
  .grid-cell-dl, .grid-cell-dot, .grid-cell-spinner { position: absolute; top: 8px; right: 8px; }
  .grid-cell-dot { right: 18px; opacity: var(--component-detail-grid-cell-dot-opacity); }
  .grid-cell-spinner { color: var(--component-detail-grid-cell-spinner-color); }
  .row-skeleton { min-height: 54px; padding: 14px 56px; border-bottom: var(--component-detail-row-skeleton-border-bottom); }
  .skeleton, .sk-line { border-radius: var(--component-detail-sk-line-border-radius); background: var(--component-detail-sk-line-background); background-size: 220% 100%; animation: shimmer 1.2s ease infinite; }
  :global(.anim-spin) { animation: spin 0.85s steps(12) infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes shimmer { from { background-position: 120% 0; } to { background-position: -120% 0; } }

  /* Work detail redesign styles */

  :global(.series-v3-root.detail-focus .series-primary) {
    min-height: 38px;
    padding: 0;
    border: 0;
    color: var(--ep-accent);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-weight: 600;
  }
  :global(.series-v3-root.detail-focus .series-primary:hover:not(:disabled)) { color: var(--ep-accent-hover); background: transparent; }
  :global(.series-v3-root.detail-focus .series-primary:disabled) { color: var(--ep-ink-3); background: transparent; }
</style>
<script module lang="ts">
  import type { Chapter as CachedChapter, Manga as CachedManga } from "../../lib/types";

  // The reader replaces the detail page while it is open, so these caches outlive the component: coming back while
  // Suwayomi is unreachable still shows the last known series and chapters. The oldest series drop out past the limit.
  const DETAIL_CACHE_LIMIT = 30;
  class RecentCache extends Map {
    set(key: number, value: unknown) {
      super.delete(key);
      super.set(key, value);
      if (this.size > DETAIL_CACHE_LIMIT) super.delete(this.keys().next().value);
      return this;
    }
  }
  const mangaStore: Map<number, { data: CachedManga; fetchedAt: number }> = new RecentCache();
  const chapterStore: Map<number, { data: CachedChapter[]; fetchedAt: number }> = new RecentCache();

  /** Test hook: forgets every cached series between cases. */
  export function resetSeriesDetailCacheForTests() { mangaStore.clear(); chapterStore.clear(); }

  function focusOnMount(node: HTMLElement) { node.focus(); }
</script>
