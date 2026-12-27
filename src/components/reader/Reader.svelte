<script lang="ts" module>
  // The chapter opened by going back from the next one opens at its last page. The reader remounts for
  // every chapter, so the request is kept here, outside the instance that made it.
  let openAtEndChapterId: number | null = null;
</script>

<script lang="ts">
  import { _, translate } from "../../lib/i18n/runtime";
  import { onMount, onDestroy, untrack, tick, flushSync } from "svelte";
  import {
    X, CaretLeft, ArrowLeft, ArrowRight,
    Square, Rows, Download, ArrowsLeftRight,
    CircleNotch, MagnifyingGlassMinus, MagnifyingGlassPlus,
    Bookmark, MonitorPlay, GlobeHemisphereWest, ArrowSquareOut, CaretDown, CaretUp,
    SlidersHorizontal, Copy, DownloadSimple,
  } from "phosphor-svelte";
  import { invoke, listen, openExternal as open } from "../../lib/bridge";
  import { getCurrentWindow } from "../../lib/bridge/window";
  import { getServerAuthHeader, getServerUrl, gql, thumbUrl } from "../../lib/client";
  import { acquireResolvedMediaUrl, preloadBlobUrls, resetImageCache, resolvedImage, warmResolvedMediaUrl } from "../../lib/imageCache";
  import { ENQUEUE_DOWNLOAD, ENQUEUE_CHAPTERS_DOWNLOAD, UPDATE_CHAPTERS_PROGRESS } from "../../lib/queries";
  import { requestProgressMirror } from "../../lib/syncdProgressMirror";
  import { prepareChapter, readChapterPages } from "../../lib/reader/chapterReadahead";
  import { toSuwayomiWebViewUrl } from "../../lib/suwayomiWebView";
  import { openChapterPage } from "../../lib/reader/chapterPage";
  import { classifySourceAccessError } from "../../lib/sourceAccess";
  import { store, closeReader, openReader, openMangaDetail, addHistory, updateSettings, checkAndMarkCompleted, setRuntimeSettingsTab, setSettingsOpen, addBookmark, removeBookmark, addToast } from "../../store/state.svelte";
  import { matchesKeybind, toggleFullscreen, DEFAULT_KEYBINDS } from "../../lib/keybinds";
  import { loadOfflineMangaChapter } from "../../lib/reader/offlineManga";
  import { isReaderControlKeyboardTarget, registerReaderCommandHandler } from "../../lib/reader/commands";
  import { registerReaderCloseGuard } from "../../lib/reader/runtime";
  import type { MangaChapterProgress } from "../../lib/reader/mangaProgress";
  import { getMangaProgressForScope } from "../../lib/reader/mangaProgressRuntime";
  import { resolveReaderRuntimeSettings } from "../../lib/reader/readerRuntimeSettings";
  import { bindReaderScreenWakeLock } from "../../lib/reader/readerScreenWakeLock";
  import { retainReaderFullscreen } from "../../lib/reader/readerFullscreenLease";
  import { cropComicPageBorders } from "../../lib/reader/comicCropAction";
  import { adjacentReaderChapter } from "../../lib/reader/chapterSkip";
  import { resolveClickZone } from "../../lib/reader/clickZones";
  import { resolveComicPan } from "../../lib/reader/comicPan";
  import { copyComicPage, saveComicPage } from "../../lib/reader/comicPageExport";
  import {
    resolveComicReaderSettings,
    setComicReaderTitlePreferences,
    setComicTitleViewScope,
  } from "../../lib/reader/comicReaderSettings";
  import {
    buildComicPageGroups,
    getComicSplitHalfSide,
    isWideComicPage,
    resolveComicSplitTurn,
    resolveWideComicScrollLeft,
  } from "../../lib/reader/comicPageLayout";
  import { isDetachedReaderWindow } from "../../lib/reader/detachedChannel";
  import { settleReaderOperation } from "../../lib/reader/closeOperation";
  import { storedChapterPage } from "../../lib/reader/storedChapterPage";
  import { chapterHeadingLine, chapterHeadingParts } from "../../lib/reader/readerLabels";
  import { setReading } from "../../lib/discord";
  import { resolvePerformanceSettings } from "../../lib/runtimeSettings";
  import { queueReadingAheadDownloads } from "../../lib/downloads/readingDownloads";
  import { afterChaptersRead } from "../../lib/reader/afterChaptersRead";
  import { canResolveDiscordCover, canRunDiscordCoverImprovement } from "../../lib/discord/coverImprovementGate";
  import { isDiscordPublicImageUrl } from "../../lib/discord/coverResolver";
  import { discordCoverService, type DiscordCoverSource } from "../../lib/discord/discordCoverService";
  import { discordPublicCoverResolver } from "../../lib/discord/discordPublicCoverResolver";
  import { resolveTrackedMangaDiscordCover } from "../../lib/discord/trackerCoverResolver";
  import type { FitMode, Settings } from "../../store/state.svelte";
  import type { Chapter, Manga } from "../../lib/types";
  import NocturneState from "../shared/NocturneState.svelte";
  import ReaderHud from "./ReaderHud.svelte";
  import ReaderDebugTiles from "./ReaderDebugTiles.svelte";
  import Switch from "../ui/Switch.svelte";
  import ContextMenu, { type MenuEntry } from "../shared/ContextMenu.svelte";
  import type { ReaderChapterItem } from "./ReaderChapterSheet.svelte";

  /** Page URLs the main window already fetched for the chapter it handed to this detached window. */
  let { initialPages = null }: { initialPages?: { chapterId: number; urls: string[] } | null } = $props();

  const AVG_MIN_PER_PAGE = 0.33;
  const READ_LINE_PCT    = 0.20;
  const ZOOM_STEP        = 0.05;
  const ZOOM_MIN         = 0.1;
  const ZOOM_MAX         = 1.0;
  const STRIP_WINDOW_RADIUS = 1;
  const MAX_ASPECT_CACHE_ENTRIES = 500;
  const PRELOAD_BACKWARD_PAGES = 1;
  const EMPTY_PAGES_RETRY_MS = 800;

  const PAGE_STYLES = ["single", "fade", "double", "longstrip"] as const;
  type PageStyle = typeof PAGE_STYLES[number];

  const pageCache = new Map<number, string[]>();
  const inflight  = new Map<number, Promise<string[]>>();
  /** Chapters whose pages failed or came back empty: their next load asks the source again. */
  const askAgain  = new Set<number>();
  // Used by the first load only; every later load fetches its own page list.
  let handedOverPages = untrack(() => initialPages);

  function isCloudflareLikeError(message: string | null): boolean {
    if (!message) return false;
    const normalized = message.toLowerCase();
    return normalized.includes("cloudflare")
      || normalized.includes("captcha")
      || normalized.includes("challenge")
      || normalized.includes("just a moment")
      || normalized.includes("bypass");
  }

  // The overlay speaks the user's language; the raw source/Suwayomi error only goes to the console.
  function readerErrorBody(message: string) {
    if (message === translate("reader_progressSaveFailed")) return message;
    if (isCloudflareLikeError(message)) return translate("detail_errors_sourceMayNeedFlareSolverr");
    const kind = classifySourceAccessError(message).errorType;
    if (kind === "network" || kind === "timeout") return translate("reader_sourceUnreachable");
    return translate("detail_errors_checkSourceRetry");
  }

  async function retryChapter() {
    const chapter = store.activeChapter;
    if (!chapter) return;
    clearChapterPageCache(chapter.id);
    await loadChapter(chapter.id);
  }

  function clearChapterPageCache(chapterId: number) {
    pageCache.delete(chapterId);
    inflight.delete(chapterId);
    askAgain.add(chapterId);
  }

  function downloadedChapterInput(chapterId: number) {
    const chapter = store.activeChapterList.find((entry) => entry.id === chapterId)
      ?? (store.activeChapter?.id === chapterId ? store.activeChapter : null);
    const manga = store.activeManga;
    if (!chapter?.isDownloaded || !manga?.source?.displayName) return null;
    return {
      downloadsPath: store.settings.serverDownloadsPath ?? "",
      sourceName: manga.source.displayName,
      mangaTitle: manga.title,
      chapterName: chapter.name,
      scanlator: chapter.scanlator,
      profileId: store.runtimeResolvedLocalProfileId ?? null,
    };
  }

  // Downloaded chapters are read from disk first, as Mihon does, so opening one never waits on the server, which
  // is asked only when the chapter's archive is not found. Pages are read one by one as the reader shows them.
  function loadChapterPages(chapterId: number): Promise<string[]> {
    const downloaded = downloadedChapterInput(chapterId);
    const local = downloaded
      ? loadOfflineMangaChapter(downloaded).catch((error) => {
        console.warn("Downloaded chapter could not be opened:", error);
        return [] as string[];
      })
      : Promise.resolve([] as string[]);
    return local.then((urls) => urls.length
      ? urls
      : readChapterPages({ chapterId }, { fresh: askAgain.delete(chapterId) }).then((pages) => pages.map(thumbUrl)));
  }

  function fetchPages(chapterId: number, signal?: AbortSignal): Promise<string[]> {
    const cached = pageCache.get(chapterId);
    if (cached?.length) return Promise.resolve(cached);
    if (cached && cached.length === 0) pageCache.delete(chapterId);
    if (signal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
    if (!inflight.has(chapterId)) {
      const p = loadChapterPages(chapterId)
        .then(urls => {
          if (urls.length) {
            void preloadBlobUrls(urls.slice(0, comicSettings.preloadPages), 0).catch(() => {});
            pageCache.set(chapterId, urls);
          }
          return urls;
        })
        .finally(() => inflight.delete(chapterId));
      inflight.set(chapterId, p);
    }
    const base = inflight.get(chapterId)!;
    if (!signal) return base;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      base.then(resolve, reject);
    });
  }

  function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function fetchPagesWithEmptyRetry(id: number, signal: AbortSignal): Promise<string[]> {
    let urls = await fetchPages(id, signal);
    if (urls.length > 0 || signal.aborted) return urls;

    clearChapterPageCache(id);
    await sleep(EMPTY_PAGES_RETRY_MS);
    if (signal.aborted) return [];

    urls = await fetchPages(id, signal);
    if (urls.length === 0) {
      throw new Error(translate("reader_noPagesReturned"));
    }
    return urls;
  }

  const aspectCache = new Map<string, number>();
  function rememberAspect(url: string, aspect: number) {
    if (aspectCache.has(url)) aspectCache.delete(url);
    aspectCache.set(url, aspect);
    while (aspectCache.size > MAX_ASPECT_CACHE_ENTRIES) {
      const oldest = aspectCache.keys().next().value;
      if (!oldest) break;
      aspectCache.delete(oldest);
    }
  }

  function preloadImage(url: string) {
    if (!url) return;
    if (store.settings.serverAuthEnabled) {
      void warmResolvedMediaUrl(url).catch(() => {});
      return;
    }
    new Image().src = url;
  }

  function measureAspect(url: string): Promise<number> {
    if (aspectCache.has(url)) return Promise.resolve(aspectCache.get(url)!);
    return new Promise(res => {
      const img = new Image();
      let release: (() => void) | null = null;
      let resolved = false;
      const finish = (value: number) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timeoutId);
        release?.();
        release = null;
        res(value);
      };

      const timeoutId = setTimeout(() => {
        finish(0.67);
      }, 4000);

      img.onload  = () => {
        const r = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 0.67;
        rememberAspect(url, r);
        finish(r);
      };
      img.onerror = () => finish(0.67);
      acquireResolvedMediaUrl(url)
        .then((lease) => {
          if (resolved) { lease.release(); return; }
          release = lease.release;
          img.src = lease.resolvedUrl;
        })
        .catch(() => {
          if (resolved) return;
          img.src = url;
        });
    });
  }

  interface StripChapter { chapterId: number; chapterName: string; urls: string[]; }

  let containerEl = $state<HTMLDivElement>();
  let containerWidth = $state(0);
  let windowWidth = $state(typeof window === "undefined" ? 0 : window.innerWidth);
  let windowHeight = $state(typeof window === "undefined" ? 0 : window.innerHeight);
  let currentPageAspect = $state(0.67);
  /** The size of the wide page on screen as drawn, after its borders are cropped. */
  let wideImageSize = $state.raw<{ pageKey: string; width: number; height: number } | null>(null);
  let currentSplitHalfStep = $state<0 | 1>(0);
  let zoomAnchorEl:     HTMLElement | null = null;
  let zoomAnchorOffset: number             = 0;
  let zoomRestoreRafId: number | null = null;

  function captureZoomAnchor() {
    if (!containerEl || style !== "longstrip") return;
    const imgs = containerEl.querySelectorAll<HTMLElement>("img[data-local-page]");
    const containerTop = containerEl.getBoundingClientRect().top;
    for (const img of imgs) {
      const rect = img.getBoundingClientRect();
      if (rect.bottom > containerTop) {
        zoomAnchorEl     = img;
        zoomAnchorOffset = rect.top - containerTop;
        return;
      }
    }
  }

  function restoreZoomAnchor() {
    if (!zoomAnchorEl || !containerEl) return;
    const el = zoomAnchorEl;
    zoomAnchorEl = null;
    if (zoomRestoreRafId !== null) cancelAnimationFrame(zoomRestoreRafId);
    zoomRestoreRafId = requestAnimationFrame(() => {
      zoomRestoreRafId = null;
      if (!containerEl || !el.isConnected) return;
      const containerTop = containerEl.getBoundingClientRect().top;
      const newRect      = el.getBoundingClientRect();
      containerEl.scrollTop += (newRect.top - containerTop) - zoomAnchorOffset;
    });
  }

  let loading          = $state(true);
  let error: string | null = $state(null);
  let dlOpen           = $state(false);
  let zoomOpen         = $state(false);
  let toolsOpen        = $state(false);
  let inspectorTab = $state("reader");
  let chapterEndScreen = $state(false);
  // Going back from a chapter's first page: the start page names the chapter before it (or says there is none).
  let chapterStartScreen = $state(false);
  let stripOpenAtEnd = false;
  let openAtPage: { chapterId: number; page: number } | null = null;
  let uiVisible        = $state(true);
  let pageReady        = $state(false);
  let pageGroups: number[][] = $state([]);
  let stripChapters: StripChapter[] = $state([]);
  let visibleChapterId: number | null = $state(null);
  /** Long strip: the reader last moved back up the pages, so the seams read from the bottom up. */
  let stripScrollingUp = $state(false);
  let nextN            = $state(5);
  let dlBusy           = $state(false);
  let hideTimer:       ReturnType<typeof setTimeout> | null = null;
  let markedRead       = new Set<number>();
  let appending        = $state(false);
  /** The next chapter whose pages did not arrive: the seam offers another try instead of asking again on every scroll. */
  let appendFailedId: number | null = $state(null);
  let abortCtrl:       AbortController | null = null;
  let hasNavigated     = false;
  let previousEndScreenChapterId: number | null = null;
  let resumePage        = $state(0);
  let resumeDismissed   = $state(false);
  let resumeTimer:      ReturnType<typeof setTimeout> | null = null;
  let resumeFadeTimer:  ReturnType<typeof setTimeout> | null = null;
  let resumeFading      = $state(false);
  let resumeVisible     = $state(false);
  let webViewWindowOpen = $state(false);
  let retryingAfterWebViewClose = false;
  let emptyReaderRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
  let pointerInsideHud = false;
  let readerSessionGeneration = 0;
  let resumeRafId: number | null = null;
  let scrollTrackingRafId: number | null = null;
  let preloadedChapterIds = new Set<number>();
  let requestedReadingAheadChapterIds = new Set<number>();
  let requestedReadingAheadMangaId: number | null = null;
  let prependedChapterIds = new Set<number>();
  let prepending = false;
  let loadedProgressChapterId: number | null = null;
  const seededProgressChapters = new Set<number>();
  const activeChapterId = $derived(store.activeChapter?.id ?? null);

  const progressPersister = getMangaProgressForScope(
    store.runtimeResolvedLocalProfileId ? `profile:${store.runtimeResolvedLocalProfileId}` : `server:${getServerUrl()}`,
  );

  function applyLocalChapterProgress(progress: MangaChapterProgress) {
    const patch = (chapter: typeof store.activeChapter) => chapter && chapter.id === progress.chapterId
      && ((chapter.lastPageRead ?? 0) < progress.lastPageRead || (!chapter.isRead && progress.isRead))
      ? {
          ...chapter,
          lastPageRead: Math.max(chapter.lastPageRead ?? 0, progress.lastPageRead),
          isRead: chapter.isRead || progress.isRead,
        }
      : chapter;
    const nextList = store.activeChapterList.map((chapter) => patch(chapter)!);
    if (nextList.some((chapter, index) => chapter !== store.activeChapterList[index])) store.activeChapterList = nextList;
    store.activeChapter = patch(store.activeChapter);
  }

  function recordChapterProgress(chapterId: number, visiblePage: number, completed = false) {
    const chapter = store.activeChapterList.find((entry) => entry.id === chapterId)
      ?? (store.activeChapter?.id === chapterId ? store.activeChapter : null);
    if (!seededProgressChapters.has(chapterId)) {
      progressPersister.seed(chapterId, chapter?.lastPageRead ?? 0, chapter?.isRead ?? false);
      seededProgressChapters.add(chapterId);
    }
    // Mihon/Suwayomi persist Page.index (zero-based), while the Epigraph HUD and
    // bookmarks intentionally display human page numbers (one-based).
    const progress = progressPersister.record(chapterId, Math.max(0, Math.trunc(visiblePage) - 1), Boolean(chapter?.isRead || completed));
    applyLocalChapterProgress(progress);
    return progress;
  }

  function scheduleResumeDismiss() {
    if (resumeTimer)     clearTimeout(resumeTimer);
    if (resumeFadeTimer) clearTimeout(resumeFadeTimer);
    resumeFading  = false;
    resumeFadeTimer = setTimeout(() => { resumeFading = true; },  1500);
    resumeTimer     = setTimeout(() => { resumeVisible = false; resumeFading = false; }, 2500);
  }
  let stripResumeReady  = $state(false);
  let fadingOut         = $state(false);
  let sliderDragging    = $state(false);
  let sliderHover       = $state(false);

  const baseComicSettings = $derived(resolveComicReaderSettings(
    store.settings,
    store.activeManga?.id,
    { width: windowWidth, height: windowHeight },
  ));
  const comicSettings = $derived({
    ...baseComicSettings,
    preloadPages: resolvePerformanceSettings(store.settings, baseComicSettings.preloadPages).preloadPages,
  });
  const rtl         = $derived(comicSettings.readingDirection === "rtl");
  const fit         = $derived(comicSettings.fitMode as FitMode);
  const style       = $derived(comicSettings.pageStyle as PageStyle);
  const splitWideCurrentPage = $derived(style === "single" && comicSettings.splitWidePages && isWideComicPage(currentPageAspect));
  const zoomWideCurrentPage = $derived(style !== "longstrip" && comicSettings.zoomWidePages && isWideComicPage(currentPageAspect));
  const currentSplitHalfSide = $derived(getComicSplitHalfSide(currentSplitHalfStep, comicSettings.readingDirection, comicSettings.splitRightFirst));
  const zoom        = $derived(store.settings.readerZoom ?? 1.0);
  const autoNext    = $derived(store.settings.autoNextChapter ?? false);
  const markOnNext  = $derived(store.settings.markReadOnNext ?? true);
  const overlayBars = $derived(store.settings.overlayBars ?? false);

  const keepAwake = $derived(resolveReaderRuntimeSettings(store.settings).keepAwake);
  $effect(() => bindReaderScreenWakeLock(keepAwake));

  $effect(() => {
    const manga = store.activeManga;
    const chapterId = displayChapter?.id;
    const count = store.settings.downloadWhileReading === undefined || store.settings.downloadWhileReading === "off"
      ? 0
      : Number(store.settings.downloadWhileReading);
    if (!manga?.inLibrary || chapterId === undefined || count <= 0) return;
    if (requestedReadingAheadMangaId !== manga.id) {
      requestedReadingAheadMangaId = manga.id;
      requestedReadingAheadChapterIds.clear();
    }
    void queueReadingAheadDownloads(gql, {
      mangaId: manga.id,
      chapters: store.activeChapterList,
      currentChapterId: chapterId,
      count,
      requestedChapterIds: requestedReadingAheadChapterIds,
    });
  });

  const openFullscreen = $derived(resolveReaderRuntimeSettings(store.settings).openFullscreen);
  $effect(() => {
    if (openFullscreen) return retainReaderFullscreen(getCurrentWindow());
  });
  const lastPage    = $derived(store.pageUrls.length);
  const effectiveWidth = $derived(containerWidth > 0 ? Math.round(containerWidth * zoom) : undefined);
  const zoomPct = $derived(Math.round(zoom * 100));

  const displayChapter = $derived(
    style === "longstrip" && visibleChapterId
      ? (store.activeChapterList.find(c => c.id === visibleChapterId) ?? store.activeChapter)
      : store.activeChapter
  );

  function updateComicViewPreferences(patch: Partial<Pick<Settings, "pageStyle" | "readingDirection" | "fitMode">>) {
    const titleId = store.activeManga?.id;
    if (comicSettings.ownTitleView && titleId !== undefined) {
      updateSettings({
        comicReaderTitlePreferences: setComicReaderTitlePreferences(
          titleId,
          patch,
          store.settings.comicReaderTitlePreferences,
        ),
      });
      return;
    }
    updateSettings(patch);
  }

  function toggleTitleViewScope() {
    updateSettings({
      comicReaderTitlePreferences: setComicTitleViewScope(
        store.activeManga?.id,
        !comicSettings.ownTitleView,
        { pageStyle: comicSettings.requestedPageStyle, readingDirection: comicSettings.readingDirection, fitMode: comicSettings.fitMode },
        store.settings.comicReaderTitlePreferences,
      ),
    });
  }

  const currentBookmark = $derived(displayChapter ? store.bookmarks.find(b => !b.auto && b.chapterId === displayChapter!.id) : undefined);
  const isBookmarked = $derived(currentBookmark ? currentBookmark.pageNumber === store.pageNumber : Boolean(displayChapter?.isBookmarked));
  // the chapter in view (in a strip, the one on screen) and its page on the source site, for the comments panel
  const commentsTarget = $derived.by(() => {
    const chapter = displayChapter;
    if (!chapter) return undefined;
    const chapterId = style === "longstrip" ? visibleChapterId ?? chapter.id : chapter.id;
    const url = chapter.id === chapterId ? chapter.realUrl ?? null : null;
    return { kind: "manga" as const, id: chapterId, title: chapter.id === chapterId ? chapter.name : "", resolve: async () => url };
  });
  const chapterSheetItems = $derived.by<ReaderChapterItem[]>(() => store.activeChapterList.map((chapter) => {
    const total = chapter.pageCount ?? 0;
    const readPages = chapter.id === displayChapter?.id ? store.pageNumber : (chapter.lastPageRead ?? 0);
    // The number has its own column when the source also gives a title; alone, it reads "Chapter 48".
    const { eyebrow, title } = chapterParts(chapter.name, chapter.chapterNumber);
    return {
      id: chapter.id,
      title,
      number: eyebrow ? chapter.chapterNumber : null,
      downloaded: chapter.isDownloaded,
      percent: total > 0 && !chapter.isRead && readPages > 0 ? Math.min(100, (readPages / total) * 100) : undefined,
      current: chapter.id === displayChapter?.id,
      read: chapter.isRead,

    };
  }));

  const showResumeBanner = $derived(
    resumeVisible && resumePage > 1 &&
    (style === "longstrip" ? stripResumeReady : store.pageNumber === resumePage)
  );

  /** The chapter before or after one, passing over read chapters and other groups' copies when set. */
  function neighbourOf(chapterId: number | null | undefined, step: 1 | -1): Chapter | null {
    const list = store.activeChapterList;
    const index = chapterId === null || chapterId === undefined ? -1 : list.findIndex((chapter) => chapter.id === chapterId);
    return adjacentReaderChapter(
      list,
      index,
      step,
      { skipRead: comicSettings.skipRead, skipDuplicates: comicSettings.skipDuplicates },
      (chapter) => ({ number: chapter.chapterNumber, read: chapter.isRead, group: chapter.scanlator }),
    );
  }

  const adjacent = $derived.by(() => {
    const ref = displayChapter ?? store.activeChapter;
    if (!ref || !store.activeChapterList.length) return { prev: null, next: null, remaining: [] };
    const idx = store.activeChapterList.findIndex(c => c.id === ref.id);
    return {
      prev:      neighbourOf(ref.id, -1),
      next:      neighbourOf(ref.id, 1),
      remaining: store.activeChapterList.slice(idx + 1),
    };
  });


  $effect(() => {
    const chapterId = store.activeChapter?.id ?? null;
    if (chapterId !== previousEndScreenChapterId) {
      previousEndScreenChapterId = chapterId;
      chapterEndScreen = false;
      chapterStartScreen = false;
    }
    if (style === "longstrip") { chapterEndScreen = false; chapterStartScreen = false; }
  });

  function selectComicChapter(id: string | number) {
    const chapter = store.activeChapterList.find((entry) => entry.id === Number(id));
    if (!chapter) return;
    chapterEndScreen = false;
    chapterStartScreen = false;
    openReader(chapter, store.activeChapterList);
  }

  /** Opens the chapter before this one at its last page, as if reading on backwards. */
  function openPreviousAtEnd() {
    const prev = adjacent.prev;
    chapterStartScreen = false;
    if (!prev) return;
    openAtEndChapterId = prev.id;
    openReader(prev, store.activeChapterList);
  }

  function showChapterStart() {
    // "Chapter end page" off: go straight back when there is a chapter before; the first chapter still says so.
    if ((store.settings.readerChapterEndPage ?? true) === false && adjacent.prev) {
      openPreviousAtEnd();
      return;
    }
    chapterStartScreen = true;
  }

  function advancePastChapterEnd() {
    chapterEndScreen = false;
    if (adjacent.next) {
      store.pageNumber = 1;
      openReader(adjacent.next, store.activeChapterList);
    } else {
      exitReader();
    }
  }

  function showChapterEnd() {
    maybeMarkCurrentRead();
    // "Chapter end page" off: go straight on when there is a next chapter.
    if ((store.settings.readerChapterEndPage ?? true) === false && adjacent.next) {
      store.pageNumber = 1;
      openReader(adjacent.next, store.activeChapterList);
      return;
    }
    autoNextLeft = AUTO_NEXT_SECONDS;
    chapterEndScreen = true;
  }

  // With Auto next chapter on, the end page counts down and opens the next chapter by itself.
  const AUTO_NEXT_SECONDS = 5;
  let autoNextLeft = $state(AUTO_NEXT_SECONDS);

  $effect(() => {
    if (!chapterEndScreen || !autoNext || !adjacent.next) return;
    const timer = setInterval(() => {
      autoNextLeft -= 1;
      if (autoNextLeft <= 0) {
        clearInterval(timer);
        advancePastChapterEnd();
      }
    }, 1000);
    return () => clearInterval(timer);
  });

  /** A chapter's number for reader labels, or null when the source has none. */
  function readerChapterNumber(id: number | undefined): number | null {
    const number = store.activeChapterList.find((chapter) => chapter.id === id)?.chapterNumber;
    return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : null;
  }

  const endFinishedLabel = $derived(chapterEndLabel((displayChapter ?? store.activeChapter)?.id));

  function chapterEndLabel(id: number | undefined) {
    const number = readerChapterNumber(id);
    return number === null ? $_("reader_end_finishedUnnumbered") : $_("reader_end_finished", { number });
  }

  function chapterStartLabel(id: number | undefined) {
    const number = readerChapterNumber(id);
    return number === null ? $_("reader_start_ofUnnumbered") : $_("reader_start_of", { number });
  }

  function chapterParts(name: string | null | undefined, number: number | null | undefined) {
    return chapterHeadingParts(name, number, (value) => $_("detail_chapterNumber", { value }));
  }

  /** The bar's one-line chapter name, as in the novel reader: "Chapter 88 · Night Ledger". */
  function chapterBarTitle(chapter: { name?: string | null; chapterNumber?: number | null }) {
    return chapterHeadingLine(chapterParts(chapter.name, chapter.chapterNumber));
  }

  /** The seam already numbers both chapters, so it only adds a title; a name that is just its number adds nothing. */
  function seamTitle(name: string, number: number | null) {
    const { title } = chapterParts(name, number);
    return number !== null && title === $_("detail_chapterNumber", { value: number }) ? "" : title;
  }

  /** A chapter's display name, falling back to its number. */
  function chapterTitle(chapter: { name?: string | null; chapterNumber?: number | null }) {
    return chapter.name || $_("detail_chapterNumber", { value: chapter.chapterNumber });
  }

  /** The chapter a transition screen leads to, named as in the bar: "Chapter 46 · The Bell Beneath the River". */
  function chapterHeadingOf(chapter: { name?: string | null; chapterNumber?: number | null }) {
    return chapterBarTitle(chapter) || $_("reader_chapterFallback");
  }

  const visibleChunkLastPage = $derived.by(() => {
    if (style !== "longstrip") return lastPage;
    const chId  = visibleChapterId ?? store.activeChapter?.id;
    const chunk = stripChapters.find(c => c.chapterId === chId);
    return chunk?.urls.length ?? lastPage;
  });

  const imgCls = $derived([
    "img",
    fit === "width"    && "fit-width",
    fit === "height"   && "fit-height",
    fit === "screen"   && "fit-screen",
    fit === "original" && "fit-original",
    store.settings.optimizeContrast && "optimize-contrast",
  ].filter(Boolean).join(" "));

  const webViewUrl = $derived(displayChapter?.realUrl ?? store.activeChapter?.realUrl ?? null);
  // The web view shows a page through the reading server's own browser, so a challenge solved there lets it read too.
  function serverWebViewUrl(url: string) {
    try {
      return toSuwayomiWebViewUrl(getServerUrl(), url);
    } catch {
      return url;
    }
  }
  const suwayomiWebViewUrl = $derived(webViewUrl ? serverWebViewUrl(webViewUrl) : null);
  // Only the main window may open the app's own web view window or the system browser.
  const inDetachedWindow = isDetachedReaderWindow();
  const canOpenWebView = $derived(!!webViewUrl && !inDetachedWindow);

  const stripToRender = $derived(
    style === "longstrip"
      ? (stripChapters.length > 0
          ? stripChapters
          : [{ chapterId: store.activeChapter?.id ?? 0, chapterName: store.activeChapter?.name ?? "", urls: store.pageUrls }])
      : []
  );

  // Long strip: the chapters just before the first chunk and just after the last one, for the seams at its two ends.
  const stripEdges = $derived.by(() => {
    if (style !== "longstrip" || !stripToRender.length) return { before: null, after: null };
    return {
      before: neighbourOf(stripToRender[0].chapterId, -1),
      after: neighbourOf(stripToRender[stripToRender.length - 1].chapterId, 1),
    };
  });

  const currentGroup = $derived(
    style === "double" && pageGroups.length
      ? (pageGroups.find(g => g.includes(store.pageNumber)) ?? [store.pageNumber])
      : [store.pageNumber]
  );
  const pageNumberLabel = $derived(style === "double" && currentGroup.length > 1
    ? `${Math.min(...currentGroup)}–${Math.max(...currentGroup)}`
    : String(store.pageNumber));

  const sliderPage = $derived.by(() => {
    if (style === "double" && pageGroups.length) {
      return pageGroups.findIndex(g => g.includes(store.pageNumber)) + 1;
    }
    return store.pageNumber;
  });

  const sliderMax = $derived.by(() => {
    if (style === "double" && pageGroups.length) return pageGroups.length;
    if (style === "longstrip") return visibleChunkLastPage || 1;
    return lastPage || 1;
  });

  const sliderPct = $derived(sliderMax > 1 ? ((sliderPage - 1) / (sliderMax - 1)) * 100 : 0);
  let lastDiscordMangaId: number | null = null;
  let lastDiscordChapterId: number | null = null;
  let lastDiscordPrivacySignature: string | null = null;
  let mangaTrackerStateVersion = $state(0);
  let discordCoverMangaId: number | null = null;
  let discordCoverLookupKey: string | null = null;
  let discordCoverLookupVersion = 0;
  let discordPublicCoverUrl: string | null = null;

  $effect(() => {
    const handleTrackerStateChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: string; mangaId?: number | string | null }>).detail;
      if (detail?.kind && detail.kind !== "comic") return;
      const changedMangaId = detail?.mangaId == null ? null : Number(detail.mangaId);
      if (Number.isFinite(changedMangaId) && store.activeManga?.id !== changedMangaId) return;
      mangaTrackerStateVersion += 1;
    };
    globalThis.addEventListener?.("epigraph-tracker-state-changed", handleTrackerStateChanged);
    return () => {
      globalThis.removeEventListener?.("epigraph-tracker-state-changed", handleTrackerStateChanged);
    };
  });

  function canResolveDiscordExternalCover() {
    return canResolveDiscordCover(store.settings);
  }

  function absoluteServerMediaUrl(path: string): string | null {
    try {
      return new URL(path, `${getServerUrl()}/`).toString();
    } catch {
      return null;
    }
  }

  function mangaDiscordCoverSource(manga: Manga): DiscordCoverSource | null {
    const thumbnail = typeof manga.thumbnailUrl === "string" ? manga.thumbnailUrl.trim() : "";
    if (!thumbnail) return null;
    if (isDiscordPublicImageUrl(thumbnail)) return { type: "public-url", value: thumbnail };
    const trustedUrl = absoluteServerMediaUrl(thumbnail);
    if (!trustedUrl) return null;
    return {
      type: "trusted-thumbnail",
      value: trustedUrl,
      trustedLocalBaseUrl: getServerUrl(),
      authHeader: getServerAuthHeader(),
    };
  }

  function coverSourceKey(source: DiscordCoverSource | null): string | null {
    if (!source?.value) return null;
    if (source.type === "trusted-thumbnail") {
      return `${source.type}:${source.value}:${source.trustedLocalBaseUrl ?? ""}`;
    }
    return `${source.type}:${source.value}`;
  }

  function publishResolvedDiscordCover(manga: Manga, coverUrl: string, lookupVersion: number) {
    if (lookupVersion !== discordCoverLookupVersion) return;
    if (store.activeManga?.id !== manga.id || !canResolveDiscordExternalCover()) return;
    const chapter = displayChapter;
    if (!chapter) return;
    discordPublicCoverUrl = coverUrl;
    void setReading(manga, chapter, {
      progressPercent: sliderPct,
      publicCoverUrl: coverUrl,
      settings: store.settings,
      reason: "work-change",
    });
  }

  function refreshDiscordCoverForManga(manga: Manga) {
    const publicThumbnail = isDiscordPublicImageUrl(manga.thumbnailUrl) ? manga.thumbnailUrl : null;
    const shouldImproveCover = canRunDiscordCoverImprovement(store.settings);
    if (manga.id !== discordCoverMangaId) {
      discordCoverMangaId = manga.id;
      discordCoverLookupKey = null;
      discordPublicCoverUrl = publicThumbnail;
      discordCoverLookupVersion += 1;
    }

    if (!canResolveDiscordExternalCover()) {
      discordPublicCoverUrl = null;
      return;
    }

    const source = mangaDiscordCoverSource(manga);
    const key = [
      "tracker-first",
      publicThumbnail ?? "",
      mangaTrackerStateVersion,
      coverSourceKey(source) ?? "",
    ].join(":");
    if (discordCoverLookupKey === key) return;
    const lookupVersion = ++discordCoverLookupVersion;
    discordCoverLookupKey = key;
    void discordPublicCoverResolver.resolve({
      settings: store.settings,
      workKind: "comic",
      workId: manga.id,
      existingPublicCoverUrl: publicThumbnail,
      trackerKey: `manga-track-records:${mangaTrackerStateVersion}`,
      resolveTrackerCover: () => resolveTrackedMangaDiscordCover(manga.id),
      workerSource: shouldImproveCover ? source : null,
      resolveWorkerCover: shouldImproveCover && source
        ? (candidate) => discordCoverService.resolveOptimizedCover({
            settings: store.settings,
            workKind: "comic",
            workId: manga.id,
            source: candidate,
          })
        : null,
    }).then((result) => {
      if (result?.url) publishResolvedDiscordCover(manga, result.url, lookupVersion);
    });
  }

  $effect(() => {
    mangaTrackerStateVersion;
    const chapter = displayChapter;
    const manga   = store.activeManga;
    if (!store.settings.discordRpc || !chapter || !manga) {
      lastDiscordPrivacySignature = null;
      return;
    }
    refreshDiscordCoverForManga(manga);
    const privacySignature = JSON.stringify({
      privateMode: store.settings.discordRpcPrivateMode,
      showCover: store.settings.discordRpcShowCover,
      improveCovers: store.settings.discordRpcImproveCovers,
      showProgress: store.settings.discordRpcShowProgress,
      showTitle: store.settings.discordRpcShowTitle,
    });
    const reason = manga.id !== lastDiscordMangaId
      ? "work-change"
      : chapter.id !== lastDiscordChapterId
        ? "chapter-change"
        : privacySignature !== lastDiscordPrivacySignature
          ? "privacy-change"
          : "progress";
    lastDiscordMangaId = manga.id;
    lastDiscordChapterId = chapter.id;
    lastDiscordPrivacySignature = privacySignature;
    void setReading(manga, chapter, {
      progressPercent: sliderPct,
      publicCoverUrl: discordPublicCoverUrl,
      settings: store.settings,
      reason,
    });
  });

  // The strip scrolls on through later chapters while the opened one stays the active one. Leaving it
  // opens the chapter in view at its page; before the page effects run, so none records the old one.
  let wasStrip = false;
  $effect.pre(() => {
    const strip = style === "longstrip";
    const leftStrip = wasStrip && !strip;
    wasStrip = strip;
    if (!leftStrip) return;
    untrack(() => {
      const chapter = store.activeChapterList.find((entry) => entry.id === visibleChapterId);
      if (!chapter || chapter.id === store.activeChapter?.id) return;
      // Only network URLs live in this cache; offline pages are read again.
      const urls = pageCache.get(chapter.id) ?? [];
      openAtPage = { chapterId: chapter.id, page: store.pageNumber };
      handedOverPages = { chapterId: chapter.id, urls };
      openReader(chapter, store.activeChapterList);
    });
  });

  $effect(() => {
    const id = activeChapterId;
    if (id != null) untrack(() => loadChapter(id));
  });

  $effect(() => {
    const ch = store.activeChapter;
    const hasPages = store.pageUrls.length > 0;
    if (!ch || loading || error || hasPages) {
      if (emptyReaderRecoveryTimer) {
        clearTimeout(emptyReaderRecoveryTimer);
        emptyReaderRecoveryTimer = null;
      }
      return;
    }

    emptyReaderRecoveryTimer = setTimeout(() => {
      emptyReaderRecoveryTimer = null;
      const current = store.activeChapter;
      if (current && current.id === ch.id && !loading && !error && store.pageUrls.length === 0) {
        void loadChapter(current.id);
      }
    }, 250);

    return () => {
      if (emptyReaderRecoveryTimer) {
        clearTimeout(emptyReaderRecoveryTimer);
        emptyReaderRecoveryTimer = null;
      }
    };
  });

  async function loadChapter(id: number) {
    if (loadedProgressChapterId != null && loadedProgressChapterId !== id) {
      await progressPersister.flush(loadedProgressChapterId).catch(console.error);
    }
    loadedProgressChapterId = id;
    // Kept until the pages arrive: a second load of the same chapter (the empty-reader retry) must still open at the end.
    const openAtEnd = openAtEndChapterId === id;
    if (!openAtEnd) openAtEndChapterId = null;
    const askedPage = openAtPage?.chapterId === id ? openAtPage.page : null;
    openAtPage = null;
    stripOpenAtEnd = false;
    readerSessionGeneration += 1;
    abortCtrl?.abort();
    const ctrl = new AbortController();
    abortCtrl  = ctrl;
    hasNavigated     = false;
    appending        = false;
    markedRead       = new Set();
    preloadedChapterIds = new Set();
    appendFailedId   = null;
    prependedChapterIds = new Set();
    prepending       = false;
    loading          = true;
    error            = null;
    pageGroups       = [];
    pageReady        = false;
    resetReaderSessionCaches();
    if (handedOverPages?.chapterId === id && handedOverPages.urls.length) pageCache.set(id, handedOverPages.urls);
    handedOverPages = null;
    store.pageUrls   = [];
    fadingOut        = false;
    closeReaderWebView().catch(() => {});

    const chapterProgress = store.activeChapterList.find((chapter) => chapter.id === id)
      ?? (store.activeChapter?.id === id ? store.activeChapter : null);
    if (!seededProgressChapters.has(id)) {
      progressPersister.seed(id, chapterProgress?.lastPageRead ?? 0, chapterProgress?.isRead ?? false);
      seededProgressChapters.add(id);
    }
    const savedProgress = progressPersister.peek(id);
    if (savedProgress) applyLocalChapterProgress(savedProgress);
    const bookmark  = resumeBookmark(id);
    const persistedResumePage = (lastPageRead: number | null | undefined) =>
      typeof lastPageRead === "number" && lastPageRead > 0 ? Math.trunc(lastPageRead) + 1 : 0;
    // A finished chapter opens from the start (re-reading, or picking it again from the list), like Mihon.
    const finished  = chapterProgress?.isRead === true || savedProgress?.isRead === true;
    // Opened by going back from the next chapter: start at its end, not at a saved page.
    const resumeTo  = openAtEnd ? 0 : askedPage ?? Math.max(
      bookmark?.pageNumber ?? 0,
      finished ? 0 : persistedResumePage(chapterProgress?.lastPageRead),
      finished ? 0 : persistedResumePage(savedProgress?.lastPageRead),
    );
    resumePage      = resumeTo > 1 ? resumeTo : 0;
    resumeDismissed  = false;
    resumeVisible    = resumeTo > 1 && askedPage === null;
    if (resumeVisible) scheduleResumeDismiss();
    stripResumeReady = false;

    store.pageNumber = 1;
    // Suwayomi drops a page another device restored while it does not know the chapter's page count; Core keeps it.
    const storedPage = finished || openAtEnd || askedPage !== null || resumeTo > 1 ? null : storedChapterPage(id);
    try {
      const urls = await fetchPagesWithEmptyRetry(id, ctrl.signal);
      if (ctrl.signal.aborted) return;
      let resumeAt = resumeTo;
      if (storedPage) {
        const lastPageRead = await storedPage;
        if (ctrl.signal.aborted) return;
        const restored = persistedResumePage(lastPageRead);
        if (restored > 1 && restored <= urls.length) {
          resumeAt = restored;
          resumePage = restored;
          resumeVisible = true;
          scheduleResumeDismiss();
          applyLocalChapterProgress({ chapterId: id, lastPageRead, isRead: false });
        }
      }
      if (openAtEnd) openAtEndChapterId = null;
      stripOpenAtEnd = openAtEnd && style === "longstrip";
      store.pageUrls = urls;
      if (openAtEnd && urls.length) store.pageNumber = urls.length;
      else if (resumeAt > 1) store.pageNumber = Math.min(resumeAt, urls.length || resumeAt);
      pageReady = true;
      loading   = false;
    } catch (e: any) {
      if (ctrl.signal.aborted) return;
      error   = e instanceof Error ? e.message : String(e);
      console.warn("Chapter pages could not be loaded:", error);
      loading = false;
    }
  }

  $effect(() => {
    if (style === "longstrip" && store.pageUrls.length && activeChapterId !== null) {
      const ch       = untrack(() => store.activeChapter!);
      const urls     = store.pageUrls;
      const atEnd    = stripOpenAtEnd;
      stripOpenAtEnd = false;
      const targetPg = atEnd ? urls.length : untrack(() => store.pageNumber);
      appending        = false;
      appendFailedId   = null;
      stripChapters    = [{ chapterId: ch.id, chapterName: ch.name, urls }];
      visibleChapterId = ch.id;
      tick().then(() => {
        if (!containerEl) return;
        if (targetPg > 1) {
          const chId = ch.id;
          const generation = readerSessionGeneration;
          let attempts = 0;
          const scrollToResumePage = () => {
            resumeRafId = null;
            if (
              generation !== readerSessionGeneration
              || store.activeChapter?.id !== chId
              || style !== "longstrip"
              || !containerEl
            ) return;
            const target = containerEl.querySelector<HTMLImageElement>(`img[data-local-page="${targetPg}"][data-chapter="${chId}"]`);
            if (!target) {
              attempts += 1;
              if (attempts < 120) resumeRafId = requestAnimationFrame(scrollToResumePage);
              return;
            }
            containerEl.querySelectorAll<HTMLImageElement>(`img[data-chapter="${chId}"]`).forEach((img, i) => { if (i < targetPg) img.loading = "eager"; });
            const doScroll = () => {
              if (generation !== readerSessionGeneration || !target.isConnected) return;
              target.scrollIntoView({ block: atEnd ? "end" : "start" });
              stripResumeReady = true;
            };
            if (target.complete && target.naturalHeight > 0) { doScroll(); }
            else { target.loading = "eager"; target.addEventListener("load", doScroll, { once: true }); }
          };
          if (resumeRafId !== null) cancelAnimationFrame(resumeRafId);
          scrollToResumePage();
          return;
        }
        // The seam above the first page stays just out of view until the reader scrolls back into it.
        const firstPage = containerEl.querySelector<HTMLElement>(`img[data-chapter="${ch.id}"]`);
        containerEl.scrollTop = firstPage ? firstPage.offsetTop : 0;
      });
    }
  });

  /** Changes what sits in the strip while the page in view stays where it is on screen. */
  function keepStripInPlace(chapterId: number, change: () => void) {
    const scroller = containerEl;
    const pages = scroller ? [...scroller.querySelectorAll<HTMLElement>(`img[data-chapter="${chapterId}"]`)] : [];
    const top = scroller?.getBoundingClientRect().top ?? 0;
    const page = pages.find((img) => img.getBoundingClientRect().bottom > top) ?? pages[0];
    const before = page?.getBoundingClientRect().top ?? 0;
    change();
    flushSync();
    // The browser may have anchored the page already; only what it still moved is put back.
    if (scroller && page?.isConnected) {
      const moved = page.getBoundingClientRect().top - before;
      if (Math.abs(moved) > 0.5) scroller.scrollTop += moved;
    }
  }

  /** Keeps the chapter in view and its neighbours in the strip; the rest leave and load again when reached. */
  function pruneStripWindow(anchorChapterId: number) {
    if (style !== "longstrip") return;
    // By place in the strip, not in the chapter list: a chapter just read can be one the list now skips.
    const at = stripChapters.findIndex((chunk) => chunk.chapterId === anchorChapterId);
    if (at < 0) return;
    const from = Math.max(0, at - STRIP_WINDOW_RADIUS);
    const kept = stripChapters.slice(from, at + STRIP_WINDOW_RADIUS + 1);
    const removed = stripChapters.filter((chunk) => !kept.includes(chunk));
    if (!removed.length) return;
    keepStripInPlace(anchorChapterId, () => { stripChapters = kept; });
    for (const chunk of removed) {
      preloadedChapterIds.delete(chunk.chapterId);
      clearChapterPageCache(chunk.chapterId);
    }
  }

  function resetReaderSessionCaches() {
    if (resumeRafId !== null) {
      cancelAnimationFrame(resumeRafId);
      resumeRafId = null;
    }
    if (scrollTrackingRafId !== null) {
      cancelAnimationFrame(scrollTrackingRafId);
      scrollTrackingRafId = null;
    }
    if (zoomRestoreRafId !== null) {
      cancelAnimationFrame(zoomRestoreRafId);
      zoomRestoreRafId = null;
    }
    pageCache.clear();
    inflight.clear();
    aspectCache.clear();
    stripChapters = [];
    visibleChapterId = null;
    resetImageCache();
  }

  // A turned page starts at its top; the wide-page effect sets the side it opens on.
  const pageLocationKey = $derived(`${style}:${store.activeChapter?.id ?? ""}:${store.pageNumber}:${currentSplitHalfStep}`);
  $effect(() => {
    void pageLocationKey;
    if (style !== "longstrip" && containerEl) containerEl.scrollTop = 0;
  });

  // Page turns slide in from the side the reader is heading to, when "Animate page turns" is on.
  let pendingTurn: { direction: 1 | -1; at: number } | null = null;
  $effect(() => {
    void pageLocationKey;
    const turn = pendingTurn;
    pendingTurn = null;
    if (!turn || performance.now() - turn.at > 600 || !containerEl) return;
    if (!comicSettings.animateTurns || (style !== "single" && style !== "double")) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fromRight = (turn.direction === 1) !== pagesRtl;
    const viewer = containerEl;
    void tick().then(() => {
      for (const image of viewer.querySelectorAll<HTMLElement>(".img")) {
        image.animate([{ transform: `translateX(${fromRight ? 40 : -40}px)` }, { transform: "translateX(0)" }], { duration: 180, easing: "ease-out", composite: "add" });
        image.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
      }
    });
  });

  // Double-click zoom: a passing close look, dropped when the page, chapter, mode or zoom changes.
  let magnified = $state(false);
  let magnifySize = $state(0);
  $effect(() => {
    // the strip counts pages while it scrolls, so only its mode and zoom drop the close look
    void (style === "longstrip" ? style : pageLocationKey);
    void zoom;
    void fit;
    untrack(() => { magnified = false; });
  });

  $effect(() => {
    const chId = visibleChapterId;
    if (!chId || style !== "longstrip") return;
    if (chId === store.activeChapter?.id) return;
    // Only resume if this chapter was opened directly, not auto-appended (or put back above) while reading
    const wasAppended = untrack(() => prependedChapterIds.has(chId) || stripChapters.findIndex(c => c.chapterId === chId) > 0);
    if (wasAppended) { untrack(() => { resumePage = 0; resumeVisible = false; }); return; }
    const bookmark = resumeBookmark(chId);
    if (bookmark && bookmark.pageNumber > 1) {
      untrack(() => {
        resumePage = bookmark.pageNumber; resumeDismissed = false; resumeVisible = true; stripResumeReady = true;
        scheduleResumeDismiss();
      });
    } else {
      untrack(() => { resumePage = 0; resumeDismissed = false; resumeVisible = false; stripResumeReady = false; });
    }
  });

  function appendNextChapter() {
    if (appending || !stripChapters.length) return;
    const lastChunk = stripChapters[stripChapters.length - 1];
    const next = neighbourOf(lastChunk.chapterId, 1);
    if (!next || appendFailedId === next.id || stripChapters.some(c => c.chapterId === next.id)) return;
    const generation = readerSessionGeneration;
    appending = true;
    fetchPages(next.id)
      .then(urls => {
        if (generation !== readerSessionGeneration || !autoNext || style !== "longstrip") return;
        if (!urls.length) { appendFailedId = next.id; return; }
        if (stripChapters[stripChapters.length - 1]?.chapterId !== lastChunk.chapterId) return;
        urls.slice(0, comicSettings.preloadPages).forEach(preloadImage);
        stripChapters = [...stripChapters, { chapterId: next.id, chapterName: next.name, urls }];
      })
      .catch(() => { if (generation === readerSessionGeneration) appendFailedId = next.id; })
      .finally(() => { if (generation === readerSessionGeneration) appending = false; });
  }

  /** Whether a chapter's last page has its image (or gave up on it), so the strip's end is where it looks. */
  function stripPageSettled(scroller: HTMLElement, chunk: StripChapter) {
    return !!scroller.querySelector<HTMLElement>(`img[data-chapter="${chunk.chapterId}"][data-local-page="${chunk.urls.length}"]`)?.dataset.pageState;
  }

  function retryAppend() {
    if (appendFailedId !== null) clearChapterPageCache(appendFailedId);
    appendFailedId = null;
    appendNextChapter();
  }

  /** Auto next chapter: scrolling back above a strip's first chapter puts the chapter before it there. */
  function prependPreviousChapter() {
    if (prepending || appending || !autoNext || !stripChapters.length || !containerEl) return;
    const first = stripChapters[0];
    // one chapter at a time: the one above loads only once the reader is in the first chapter
    if ((visibleChapterId ?? first.chapterId) !== first.chapterId) return;
    const prev = neighbourOf(first.chapterId, -1);
    if (!prev || stripChapters.some((chunk) => chunk.chapterId === prev.id)) return;
    const generation = readerSessionGeneration;
    prepending = true;
    fetchPages(prev.id)
      .then((urls) => {
        if (generation !== readerSessionGeneration || style !== "longstrip" || !urls.length) return;
        if (stripChapters.some((chunk) => chunk.chapterId === prev.id) || stripChapters[0]?.chapterId !== first.chapterId) return;
        prependedChapterIds.add(prev.id);
        keepStripInPlace(first.chapterId, () => {
          stripChapters = [{ chapterId: prev.id, chapterName: prev.name, urls }, ...stripChapters];
        });
        pruneStripWindow(visibleChapterId ?? first.chapterId);
      })
      .catch(() => {})
      .finally(() => {
        if (generation === readerSessionGeneration) prepending = false;
      });
  }

  function preloadNextChapter() {
    if (!stripChapters.length) return;
    const lastChunk = stripChapters[stripChapters.length - 1];
    const next = neighbourOf(lastChunk.chapterId, 1);
    if (!next || appendFailedId === next.id || preloadedChapterIds.has(next.id)) return;
    const generation = readerSessionGeneration;
    preloadedChapterIds.add(next.id);
    void fetchPages(next.id)
      .then((urls) => {
        if (generation !== readerSessionGeneration) return;
        urls.slice(0, comicSettings.preloadPages).forEach(preloadImage);
      })
      .catch(() => {
        if (generation === readerSessionGeneration) preloadedChapterIds.delete(next.id);
      });
  }

  let stripChaptersRef: StripChapter[] = [];
  $effect(() => { stripChaptersRef = stripChapters; });

  async function openExternalWebView() {
    if (!webViewUrl) return;
    await open(webViewUrl).catch((err) => {
      error = err instanceof Error ? err.message : String(err);
    });
  }

  async function closeReaderWebView(options: { retryAfterClose?: boolean } = {}) {
    await invoke("close_reader_webview").catch(() => {});
    webViewWindowOpen = false;
    if (options.retryAfterClose) {
      await retryAfterSuwayomiWebViewClose();
    }
  }

  async function retryAfterSuwayomiWebViewClose() {
    const chapter = store.activeChapter;
    if (!chapter || !isCloudflareLikeError(error) || retryingAfterWebViewClose) return;
    retryingAfterWebViewClose = true;
    try {
      clearChapterPageCache(chapter.id);
      await loadChapter(chapter.id);
    } finally {
      retryingAfterWebViewClose = false;
    }
  }

  async function refreshReaderWebViewState() {
    webViewWindowOpen = await invoke<boolean>("reader_webview_is_open").catch(() => false);
  }

  async function openReaderWebView() {
    if (!webViewUrl || !suwayomiWebViewUrl) return;
    const windowTitle = [store.activeManga?.title, displayChapter?.name].filter(Boolean).join(" - ") || translate("reader_webViewTitle");
    try {
      await invoke("open_reader_webview", { url: suwayomiWebViewUrl, title: windowTitle });
      webViewWindowOpen = true;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      webViewWindowOpen = false;
    }
  }

  /** More's "Open WebView" and "Open in browser": the chapter's page, in the server's web view or the system browser. */
  async function openChapterPageFromMore(url: string, where: "webview" | "browser") {
    const title = [store.activeManga?.title, displayChapter?.name].filter(Boolean).join(" - ") || translate("reader_webViewTitle");
    const opened = await openChapterPage(where === "webview" ? serverWebViewUrl(url) : url, where, title);
    if (opened && where === "webview") webViewWindowOpen = true;
  }

  async function toggleReaderWebView() {
    await refreshReaderWebViewState();
    if (webViewWindowOpen) {
      await closeReaderWebView({ retryAfterClose: true });
      return;
    }
    await openReaderWebView();
  }

  async function exitReader() {
    if (isDetachedReaderWindow()) {
      await settleReaderOperation(closeReaderWebView(), 250);
      const flushed = await settleReaderOperation(flushReaderProgress(), 1500);
      if (flushed.status !== "fulfilled") console.warn("Detached manga progress could not be fully flushed before close.", flushed);
      closeReader();
      return;
    }
    await closeReaderWebView();
    try { await flushReaderProgress(); }
    catch (saveError) { reportProgressSaveError(saveError); return; }
    // A back-turn whose chapter never loaded must not make a later, unrelated open start at the end.
    openAtEndChapterId = null;
    closeReader();
  }

  /** More > Title details: leave the reader for the title's page. */
  async function openTitleDetails() {
    const manga = store.activeManga;
    await exitReader();
    if (manga && !store.activeChapter) openMangaDetail(manga);
  }

  async function flushReaderProgress() {
    try { await progressPersister.flushAll(); }
    catch { progressPersister.checkpoint(); }
  }

  let detaching = false;

  async function detachReader() {
    if (detaching || !store.activeChapter) return;
    detaching = true;
    try {
      try { await flushReaderProgress(); }
      catch (saveError) { reportProgressSaveError(saveError); return; }
      // Taken after the flush so the new window resumes from the page just saved.
      const chapter = $state.snapshot(displayChapter);
      if (!chapter) return;
      const title = [store.activeManga?.title, displayChapter?.name].filter(Boolean).join(" - ") || "Epigraph";
      try {
        const { openDetachedReader } = await import("../../lib/reader/detachedReaderHost");
        await openDetachedReader({
          kind: "manga",
          chapter,
          chapterList: $state.snapshot(store.activeChapterList),
          manga: $state.snapshot(store.activeManga) ?? null,
          // Only network URLs live in this cache; offline pages are blob URLs of this window.
          pageUrls: pageCache.get(chapter.id),
        }, title);
      } catch (detachError) {
        console.error("Could not open the reader in a new window:", detachError);
        addToast({ kind: "error", title: translate("reader_detachFailed") });
        return;
      }
      await closeReaderWebView();
      closeReader();
    } finally {
      detaching = false;
    }
  }

  function reportProgressSaveError(saveError: unknown) {
    error = translate("reader_progressSaveFailed");
    console.error(saveError);
  }

  function setupScrollTracking(): () => void {
    if (!containerEl || style !== "longstrip") return () => {};
    const scrollEl = containerEl;
    // The page under the read line and how far into it the line falls. Entering or leaving fullscreen
    // reflows the strip; putting the same spot back under the line keeps the page and its counter.
    let anchor: { img: HTMLElement; fraction: number; width: number; height: number } | null = null;

    function readLineY() {
      return scrollEl.getBoundingClientRect().top + scrollEl.clientHeight * READ_LINE_PCT;
    }

    function restoreAnchor() {
      if (!anchor) return;
      if (anchor.img.isConnected) {
        const box = anchor.img.getBoundingClientRect();
        scrollEl.scrollTop += box.top + anchor.fraction * box.height - readLineY();
      }
      anchor.width  = scrollEl.clientWidth;
      anchor.height = scrollEl.clientHeight;
    }

    function resized() {
      return !!anchor && (anchor.width !== scrollEl.clientWidth || anchor.height !== scrollEl.clientHeight);
    }

    function processScroll() {
      scrollTrackingRafId = null;
      if (resized()) restoreAnchor();
      const imgs = scrollEl.querySelectorAll<HTMLElement>("img[data-local-page]");
      if (!imgs.length) return;
      const lineY = readLineY();
      let activeImg = imgs[0];
      for (const img of imgs) {
        if (img.getBoundingClientRect().top <= lineY) activeImg = img;
        else break;
      }
      const box = activeImg.getBoundingClientRect();
      const fraction = box.height > 0 ? (lineY - box.top) / box.height : 0;
      // The way through the pages, not scrollTop: that also jumps when a chapter is put in above.
      if (anchor?.img.isConnected) {
        const order = activeImg.compareDocumentPosition(anchor.img);
        const movedUp = anchor.img === activeImg ? fraction < anchor.fraction - 0.01 : !!(order & Node.DOCUMENT_POSITION_FOLLOWING);
        const movedDown = anchor.img === activeImg ? fraction > anchor.fraction + 0.01 : !!(order & Node.DOCUMENT_POSITION_PRECEDING);
        if (movedUp) stripScrollingUp = true;
        else if (movedDown) stripScrollingUp = false;
      }
      anchor = {
        img: activeImg,
        fraction,
        width: scrollEl.clientWidth,
        height: scrollEl.clientHeight,
      };
      if (loading || !hasNavigated) return;
      const activePage = Number(activeImg.dataset.localPage);
      const activeChId = Number(activeImg.dataset.chapter);
      store.pageNumber = activePage;
      if (activeChId && activeChId !== visibleChapterId) {
        visibleChapterId = activeChId;
        pruneStripWindow(activeChId);
      }
      if (store.settings.autoMarkRead && activeChId) {
        const chunk = stripChaptersRef.find(c => c.chapterId === activeChId);
        const total = chunk ? chunk.urls.length : store.pageUrls.length;
        if (total > 0 && activePage >= total) markChapterRead(activeChId);
      }
      const last = stripChaptersRef[stripChaptersRef.length - 1];
      const room = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
      if (last) {
        // A chapter shorter than the window never crosses the read line, so it ends once its last page is on screen.
        const atEnd = room <= 40 && stripPageSettled(scrollEl, last);
        if (atEnd && store.settings.autoMarkRead) markChapterRead(last.chapterId);
        // One chapter at a time: the next one goes in below while the last pages of this one are still ahead.
        const nearEnd = activeChId === last.chapterId && room <= scrollEl.clientHeight * 1.5;
        if (autoNext && (nearEnd || atEnd)) appendNextChapter();
      }
      const pct = (scrollEl.scrollTop + scrollEl.clientHeight) / scrollEl.scrollHeight;
      if (pct >= 0.80) preloadNextChapter();
      // back up to the seam above the first chapter: the chapter before it continues there
      const firstPage = imgs[0];
      if (autoNext && firstPage.getBoundingClientRect().top > scrollEl.getBoundingClientRect().top + 1) prependPreviousChapter();
    }

    function onScroll() {
      if (scrollTrackingRafId !== null) return;
      scrollTrackingRafId = requestAnimationFrame(processScroll);
    }

    const resizeObserver = new ResizeObserver((entries) => {
      if (!resized()) return;
      // Apply the new width first so the strip is laid out at its final size before the anchor goes back.
      containerWidth = entries[0].contentRect.width;
      flushSync();
      restoreAnchor();
      onScroll();
    });

    scrollEl.addEventListener("scroll", onScroll, { passive: true });
    resizeObserver.observe(scrollEl);
    return () => {
      resizeObserver.disconnect();
      scrollEl.removeEventListener("scroll", onScroll);
      if (scrollTrackingRafId !== null) {
        cancelAnimationFrame(scrollTrackingRafId);
        scrollTrackingRafId = null;
      }
    };
  }

  let cleanupScroll: () => void = () => {};

  $effect(() => {
    void style;
    if (!containerEl) return;
    untrack(() => { cleanupScroll(); cleanupScroll = setupScrollTracking(); });
  });

  $effect(() => {
    if (style === "double" && store.pageUrls.length) {
      let cancelled = false;
      const snap = store.pageUrls;
      Promise.all(snap.map(measureAspect)).then(aspects => {
        if (cancelled || snap !== store.pageUrls) return;
        const offset = store.settings.offsetDoubleSpreads;
        pageGroups = buildComicPageGroups(aspects, rtl ? "rtl" : "ltr", Boolean(offset));
      });
      return () => { cancelled = true; };
    } else { pageGroups = []; }
  });

  $effect(() => {
    const ahead = comicSettings.preloadPages;
    for (let i = 1; i <= ahead; i++) {
      const url = store.pageUrls[store.pageNumber - 1 + i];
      if (url) preloadImage(url);
    }
    for (let i = 1; i <= PRELOAD_BACKWARD_PAGES; i++) {
      const url = store.pageUrls[store.pageNumber - 1 - i];
      if (url) preloadImage(url);
    }
  });

  // Turning past the last page opens the next chapter; the strip gets its own ready while it scrolls.
  const nextToPrepare = $derived(
    style !== "longstrip" && store.pageUrls.length > 0 && store.pageNumber / store.pageUrls.length >= 0.8
      ? adjacent.next
      : null,
  );
  $effect(() => {
    if (nextToPrepare) prepareChapter(nextToPrepare);
  });

  $effect(() => {
    const pageUrl = store.pageUrls[store.pageNumber - 1];
    const pageNumber = store.pageNumber;
    const chapterId = store.activeChapter?.id;
    const shouldMeasure = style === "double" || comicSettings.zoomWidePages || comicSettings.splitWidePages;
    if (!pageUrl || !shouldMeasure) {
      currentPageAspect = 0.67;
      return;
    }
    currentPageAspect = aspectCache.get(pageUrl) ?? 0.67;
    let cancelled = false;
    const current = measureAspect(pageUrl).then((aspect) => {
      if (!cancelled && store.pageUrls[pageNumber - 1] === pageUrl && store.activeChapter?.id === chapterId) {
        currentPageAspect = aspect;
      }
    });
    const previousUrl = store.pageUrls[pageNumber - 2];
    const nextUrl = store.pageUrls[pageNumber];
    void Promise.all([current, ...(previousUrl ? [measureAspect(previousUrl)] : []), ...(nextUrl ? [measureAspect(nextUrl)] : [])]);
    return () => { cancelled = true; };
  });

  let splitLocationKey = "";
  let pendingSplitHalfStep: 0 | 1 = 0;
  $effect(() => {
    const locationKey = `${store.activeChapter?.id ?? ""}:${store.pageNumber}`;
    if (locationKey === splitLocationKey) return;
    const sameChapter = splitLocationKey.startsWith(`${store.activeChapter?.id ?? ""}:`);
    splitLocationKey = locationKey;
    currentSplitHalfStep = sameChapter ? pendingSplitHalfStep : 0;
    pendingSplitHalfStep = 0;
  });

  $effect(() => {
    const scrollWide = zoomWideCurrentPage && !splitWideCurrentPage;
    const scrollStart = comicSettings.zoomStart;
    const direction = comicSettings.readingDirection;
    const page = store.pageNumber;
    void wideImageSize;
    if (!scrollWide || !containerEl) return;
    void tick().then(() => {
      if (!containerEl || store.pageNumber !== page || !zoomWideCurrentPage || splitWideCurrentPage) return;
      containerEl.scrollLeft = resolveWideComicScrollLeft(
        scrollStart,
        direction,
        containerEl.scrollWidth,
        containerEl.clientWidth,
      );
    });
  });

  $effect(() => {
    const ch = displayChapter ?? store.activeChapter;
    if (!loading && ch && lastPage && store.activeManga) {
      const chapterId   = ch.id;
      const chapterName = ch.name;
      const mangaId     = store.activeManga.id;
      const mangaTitle  = store.activeManga.title;
      const thumb       = store.activeManga.thumbnailUrl;
      const pageNum     = style === "double"
        ? Math.max(...(pageGroups.find((group) => group.includes(store.pageNumber)) ?? [store.pageNumber]))
        : store.pageNumber;
      const atLast      = pageNum >= lastPage;
      untrack(() => {
        if (!hasNavigated) return;
        if (style === "longstrip" && visibleChapterId && chapterId !== visibleChapterId) return;
        addHistory({ mangaId, mangaTitle, thumbnailUrl: thumb, chapterId, chapterName, readAt: Date.now() });
        recordChapterProgress(chapterId, pageNum);
        // Read untracked: a detached window replaces its settings each time another window persists state,
        // and re-running here would relay history and bookmarks back to it in an endless loop.
        if (store.settings.autoBookmark ?? true) {
          addBookmark({ mangaId, mangaTitle, thumbnailUrl: thumb, chapterId, chapterName, pageNumber: pageNum, auto: true });
        }
        if (style !== "longstrip" && store.settings.autoMarkRead && atLast) markChapterRead(chapterId);
      });
    }
  });

  function markChapterRead(id: number) {
    if (markedRead.has(id)) return;
    const chapter = store.activeChapterList.find(c => c.id === id) ?? store.activeChapter;
    if (!chapter || chapter.isRead) return;
    const manga = store.activeManga;
    markedRead.add(id);
    const pages   = chapter?.pageCount ?? store.pageUrls.length ?? 15;
    const minutes = Math.max(1, Math.round(pages * AVG_MIN_PER_PAGE));
    if (store.activeManga && chapter) {
      addHistory(
        { mangaId: store.activeManga.id, mangaTitle: store.activeManga.title, thumbnailUrl: store.activeManga.thumbnailUrl, chapterId: id, chapterName: chapter.name, readAt: Date.now() },
        true, minutes,
      );
    }
    const lastVisiblePage = Math.max(
      (chapter.lastPageRead ?? 0) > 0 ? (chapter.lastPageRead ?? 0) + 1 : 0,
      chapter.pageCount ?? 0,
      id === (displayChapter ?? store.activeChapter)?.id ? store.pageNumber : 0,
    );
    recordChapterProgress(id, lastVisiblePage, true);
    // Read after recording, so this chapter counts as read when the work is checked for completion.
    const chapterList = store.activeChapterList;
    progressPersister.flush(id)
      .then(async () => {
        if (manga) {
          afterChaptersRead(manga.id);
          await checkAndMarkCompleted(manga.id, chapterList);
        }
      })
      .catch(e => { markedRead.delete(id); console.error(e); });
  }

  function maybeMarkCurrentRead() {
    const ch = displayChapter ?? store.activeChapter;
    const visiblePage = style === "double"
      ? Math.max(...(pageGroups.find((group) => group.includes(store.pageNumber)) ?? [store.pageNumber]))
      : store.pageNumber;
    if (ch && markOnNext && store.settings.autoMarkRead && !loading && hasNavigated && visiblePage >= lastPage) markChapterRead(ch.id);
  }

  function advanceGroup(forward: boolean) {
    if (!pageGroups.length) return;
    const gi = pageGroups.findIndex(g => g.includes(store.pageNumber));
    if (forward) {
      if (gi < pageGroups.length - 1) store.pageNumber = pageGroups[gi + 1][0];
      else showChapterEnd();
    } else {
      if (gi > 0) store.pageNumber = pageGroups[gi - 1][0];
      else showChapterStart();
    }
  }

  function isWideComicPageAt(pageNumber: number): boolean {
    const url = store.pageUrls[pageNumber - 1];
    return url ? isWideComicPage(aspectCache.get(url) ?? 0.67) : false;
  }

  function setComicPagePosition(pageNumber: number, halfStep: 0 | 1 = 0) {
    if (pageNumber === store.pageNumber) {
      currentSplitHalfStep = halfStep;
      pendingSplitHalfStep = 0;
      return;
    }
    pendingSplitHalfStep = halfStep;
    store.pageNumber = pageNumber;
  }

  function turnSplitComicPage(direction: "forward" | "backward"): boolean {
    if (style !== "single" || !comicSettings.splitWidePages) return false;
    const nextPage = store.pageNumber + (direction === "forward" ? 1 : -1);
    const turn = resolveComicSplitTurn(
      store.pageNumber,
      lastPage,
      currentSplitHalfStep,
      direction,
      true,
      isWideComicPage(currentPageAspect),
      isWideComicPageAt(nextPage),
    );
    if (turn.result === "half") {
      currentSplitHalfStep = turn.halfStep;
      return true;
    }
    if (turn.result === "page") {
      setComicPagePosition(turn.pageNumber, turn.halfStep);
      return true;
    }
    if (turn.result === "chapter-end") showChapterEnd();
    else showChapterStart();
    return true;
  }

  async function animateFade(fn: () => void) {
    const generation = readerSessionGeneration;
    fadingOut = true;
    await new Promise(r => setTimeout(r, 100));
    if (generation !== readerSessionGeneration) return;
    fn();
    fadingOut = false;
  }

  function goForward() {
    if (loading) return;
    pendingTurn = { direction: 1, at: performance.now() };
    hasNavigated = true;
    stepAway();
    if (chapterEndScreen) {
      advancePastChapterEnd();
      return;
    }
    if (chapterStartScreen) {
      chapterStartScreen = false;
      return;
    }
    if (style === "longstrip") {
      if (adjacent.next) { maybeMarkCurrentRead(); openReader(adjacent.next, store.activeChapterList); }
      return;
    }
    if (style === "double" && pageGroups.length) { advanceGroup(true); return; }
    if (turnSplitComicPage("forward")) return;
    if (!store.pageUrls.length) return;
    if (store.pageNumber < lastPage) {
      if (style === "fade") { animateFade(() => { store.pageNumber++; }); }
      else { store.pageNumber++; }
    } else showChapterEnd();
  }

  function goBack() {
    if (loading) return;
    pendingTurn = { direction: -1, at: performance.now() };
    hasNavigated = true;
    stepAway();
    if (chapterEndScreen) {
      chapterEndScreen = false;
      return;
    }
    if (chapterStartScreen) {
      if (adjacent.prev) openPreviousAtEnd();
      return;
    }
    if (style === "longstrip") {
      openPreviousAtEnd();
      return;
    }
    if (style === "double" && pageGroups.length) { advanceGroup(false); return; }
    if (turnSplitComicPage("backward")) return;
    if (!store.pageUrls.length) return;
    if (store.pageNumber > 1) {
      if (style === "fade") { animateFade(() => { store.pageNumber--; }); }
      else { store.pageNumber--; }
    } else showChapterStart();
  }

  // The long strip runs top to bottom, so a right-to-left setting left over from paged reading does not turn it round.
  const pagesRtl = $derived(rtl && style !== "longstrip");
  const goNext = $derived(pagesRtl ? goBack    : goForward);
  const goPrev = $derived(pagesRtl ? goForward : goBack);

  function goToPreviousChapter() {
    if (loading || !adjacent.prev) return;
    openReader(adjacent.prev, store.activeChapterList);
  }

  function goToNextChapter() {
    if (loading || !adjacent.next) return;
    maybeMarkCurrentRead();
    openReader(adjacent.next, store.activeChapterList);
  }

  function jumpToPage(page: number) {
    if (loading) return;
    hasNavigated = true;
    chapterEndScreen = false;
    chapterStartScreen = false;
    if (style === "longstrip") {
      const chId = visibleChapterId ?? store.activeChapter?.id;
      const target = containerEl?.querySelector<HTMLImageElement>(`img[data-local-page="${page}"][data-chapter="${chId}"]`);
      target?.scrollIntoView({ block: "start" });
      return;
    }
    if (style === "double" && pageGroups.length) {
      const group = pageGroups[page - 1];
      if (group) setComicPagePosition(group[0]);
    } else {
      setComicPagePosition(Math.max(1, Math.min(lastPage, page)));
    }
  }

  function clampZoom(z: number): number {
    return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 1000) / 1000;
  }

  function setZoom(value: number) {
    captureZoomAnchor();
    updateSettings({ readerZoom: clampZoom(value) });
    restoreZoomAnchor();
  }

  function adjustZoom(delta: number) {
    setZoom(zoom + delta);
  }

  function resetZoom() {
    captureZoomAnchor();
    updateSettings({ readerZoom: 1.0 });
    restoreZoomAnchor();
  }

  /** Where a chapter picks up: the page the reader kept, or the user's own bookmark when it kept none. */
  function resumeBookmark(chapterId: number) {
    const placed = store.bookmarks.filter((bookmark) => bookmark.chapterId === chapterId);
    return placed.find((bookmark) => bookmark.auto) ?? placed[0];
  }

  const notDownloadedLabel = (count: number) => count === 1 ? $_("ui_notYetDownloadedOne") : $_("ui_notYetDownloaded", { count });

  function applyLocalChapterBookmark(chapterId: number, bookmarked: boolean) {
    const patch = (chapter: typeof store.activeChapter) => chapter && chapter.id === chapterId && chapter.isBookmarked !== bookmarked
      ? { ...chapter, isBookmarked: bookmarked }
      : chapter;
    const nextList = store.activeChapterList.map((chapter) => patch(chapter)!);
    if (nextList.some((chapter, index) => chapter !== store.activeChapterList[index])) store.activeChapterList = nextList;
    store.activeChapter = patch(store.activeChapter);
  }

  function toggleBookmark() {
    const ch    = displayChapter;
    const manga = store.activeManga;
    if (!ch || !manga) return;
    const nextBookmarked = !isBookmarked;
    if (!nextBookmarked) {
      removeBookmark(ch.id);
      resumeVisible = false;
    } else {
      addBookmark({ mangaId: manga.id, mangaTitle: manga.title, thumbnailUrl: manga.thumbnailUrl, chapterId: ch.id, chapterName: ch.name, pageNumber: store.pageNumber });
    }
    applyLocalChapterBookmark(ch.id, nextBookmarked);
    if (ch.id > 0) {
      void gql(UPDATE_CHAPTERS_PROGRESS, { ids: [ch.id], isBookmarked: nextBookmarked })
        .then(() => {
          if (!isDetachedReaderWindow()) {
            requestProgressMirror({ mangaIds: [manga.id], chapterIds: [ch.id], byHand: true });
          }
        })
        .catch(console.error);
    }
  }

  function cycleStyle() {
    const idx = PAGE_STYLES.indexOf(comicSettings.requestedPageStyle);
    updateComicViewPreferences({ pageStyle: PAGE_STYLES[(idx + 1) % PAGE_STYLES.length] });
  }

  async function openReaderSettings() {
    await exitReader();
    if (store.activeChapter) return;
    setRuntimeSettingsTab("reader");
    setSettingsOpen(true);
  }

  function showUi() {
    uiVisible = true;
    if (hideTimer) clearTimeout(hideTimer);
    if (toolsOpen) return;
    hideTimer = setTimeout(() => {
      if (!toolsOpen && !pointerInsideHud) uiVisible = false;
    }, 3000);
  }

  /** Reading on (a page turn, a scrolled strip) lets the bars go at once; the next mouse move brings them back. */
  function stepAway() {
    if (toolsOpen || pointerInsideHud) return;
    if (hideTimer) clearTimeout(hideTimer);
    uiVisible = false;
  }

  function keepHudVisible() {
    pointerInsideHud = true;
    uiVisible = true;
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function releaseHudVisibility() {
    pointerInsideHud = false;
    if (!toolsOpen) showUi();
  }

  $effect(() => {
    if (toolsOpen) {
      uiVisible = true;
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    } else {
      showUi();
    }
  });

  // Ctrl + wheel zoom belongs to the HUD, which drives setZoom.
  function onWheel(e: WheelEvent) {
    if (loading || e.ctrlKey || e.shiftKey || !containerEl?.contains(e.target as Node)) return;
    hasNavigated = true;
    if (style === "longstrip") stepAway();
  }

  function noteScrollIntent() {
    if (!loading) hasNavigated = true;
  }

  function onSliderInput(e: Event) {
    jumpToPage(Number((e.currentTarget as HTMLInputElement).value));
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (toolsOpen) { toolsOpen = false; return; }
      if (zoomOpen) { zoomOpen = false; return; }
      if (dlOpen)   { dlOpen   = false; return; }
      exitReader(); return;
    }
    if (isReaderControlKeyboardTarget(e.target)) return;
    const kb = store.settings.keybinds ?? DEFAULT_KEYBINDS;
    const r  = rtl;
    if (e.ctrlKey && (e.key === "=" || e.key === "+")) { e.preventDefault(); adjustZoom(ZOOM_STEP * 2); return; }
    if (e.ctrlKey && e.key === "-")                    { e.preventDefault(); adjustZoom(-ZOOM_STEP * 2); return; }
    if (e.ctrlKey && e.key === "0")                    { e.preventDefault(); resetZoom(); return; }
    if      (matchesKeybind(e, kb.exitReader))             { e.preventDefault(); exitReader(); }
    // "Turn page right/left" go the way the pages lie, like the tap zones and the bottom bar: right to left, left moves on.
    else if (matchesKeybind(e, kb.pageRight))              { e.preventDefault(); if (!scrollStrip(true)) goNext(); }
    else if (matchesKeybind(e, kb.pageLeft))               { e.preventDefault(); if (!scrollStrip(false)) goPrev(); }
    else if (matchesKeybind(e, kb.firstPage))              { e.preventDefault(); jumpToPage(1); }
    else if (matchesKeybind(e, kb.lastPage))               { e.preventDefault(); jumpToPage(style === "double" ? pageGroups.length : lastPage); }
    else if (matchesKeybind(e, kb.chapterRight)) {
      e.preventDefault();
      const next = adjacent.next;
      if (next) { maybeMarkCurrentRead(); openReader(next, store.activeChapterList); }
    }
    else if (matchesKeybind(e, kb.chapterLeft)) {
      e.preventDefault();
      const prev = adjacent.prev;
      if (prev) openReader(prev, store.activeChapterList);
    }
    else if (matchesKeybind(e, kb.togglePageStyle))        { e.preventDefault(); cycleStyle(); }
    else if (matchesKeybind(e, kb.toggleReadingDirection)) { e.preventDefault(); updateComicViewPreferences({ readingDirection: r ? "ltr" : "rtl" }); }
    else if (matchesKeybind(e, kb.toggleFullscreen))       { e.preventDefault(); toggleFullscreen().catch(console.error); }
    else if (matchesKeybind(e, kb.openSettings))           { e.preventDefault(); setSettingsOpen(true); }
    else if (matchesKeybind(e, kb.toggleBookmark))         { e.preventDefault(); toggleBookmark(); }
  }

  function clickZoneAt(e: MouseEvent) {
    // measured on the page area, which gives way to docked comments
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return null;
    const layout = style === "longstrip" ? comicSettings.stripClick : comicSettings.clickZones;
    return resolveClickZone(layout, comicSettings.invertClicks, (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
  }

  function smoothScroll(): ScrollBehavior {
    return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  }

  /** On a page bigger than the window, a click shows the rest of it before turning. */
  function panComicPage(forward: boolean): boolean {
    const el = containerEl;
    if (!el) return false;
    const target = resolveComicPan({
      left: el.scrollLeft,
      top: el.scrollTop,
      maxLeft: el.scrollWidth - el.clientWidth,
      maxTop: el.scrollHeight - el.clientHeight,
      width: el.clientWidth,
      height: el.clientHeight,
    }, forward, pagesRtl);
    if (!target) return false;
    hasNavigated = true;
    stepAway();
    el.scrollTo({ left: target.left, top: target.top, behavior: smoothScroll() });
    return true;
  }

  /** Moves the strip most of a window. False when it is not a strip, or already at that end of it. */
  function scrollStrip(down: boolean): boolean {
    const el = containerEl;
    if (style !== "longstrip" || !el || loading) return false;
    const room = down ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop;
    if (room <= 1) return false;
    hasNavigated = true;
    stepAway();
    el.scrollBy({ top: (down ? 1 : -1) * el.clientHeight * 0.85, behavior: smoothScroll() });
    return true;
  }

  function handleTap(e: MouseEvent) {
    if (pageMenu) return;
    const zone = clickZoneAt(e);
    if (!zone) return;
    e.stopPropagation();
    if (style === "longstrip") {
      scrollStrip(zone === "next" || zone === "right");
      return;
    }
    // next and prev follow the reading order; the sides follow how the pages lie
    const forward = zone === "next" || (zone === "right" && !pagesRtl) || (zone === "left" && pagesRtl);
    if (comicSettings.panBeforeTurn && !chapterEndScreen && !chapterStartScreen && panComicPage(forward)) return;
    if (forward) goForward();
    else goBack();
  }

  /** Doubles the pages around the clicked point, keeping that point under the mouse. */
  function handleDoubleClick(e: MouseEvent) {
    if (!comicSettings.doubleClickZoom || loading || chapterEndScreen || chapterStartScreen || !containerEl) return;
    if (clickZoneAt(e) || zoomWideCurrentPage || splitWideCurrentPage) return;
    const viewer = containerEl;
    const images = [...viewer.querySelectorAll<HTMLImageElement>(".img")];
    const anchor = (e.target as Element | null)?.closest<HTMLImageElement>(".img")
      ?? images.find((image) => {
        const rect = image.getBoundingClientRect();
        return e.clientY >= rect.top && e.clientY <= rect.bottom;
      });
    if (!anchor) return;
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();
    const before = anchor.getBoundingClientRect();
    if (before.width <= 0 || before.height <= 0) return;
    const fx = Math.min(1, Math.max(0, (e.clientX - before.left) / before.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - before.top) / before.height));
    if (magnified) magnified = false;
    else {
      // the strip grows by width; paged spreads by height, so both pages of a spread stay level
      magnifySize = style === "longstrip"
        ? before.width * 2
        : Math.max(...images.map((image) => image.getBoundingClientRect().height)) * 2;
      magnified = true;
    }
    flushSync();
    const after = anchor.getBoundingClientRect();
    viewer.scrollLeft += after.left + fx * after.width - e.clientX;
    viewer.scrollTop += after.top + fy * after.height - e.clientY;
  }

  // Right-click on a page: save or copy the picture under the mouse.
  let pageMenu = $state<{ x: number; y: number; source: string; page: number; chapter: string } | null>(null);

  function handleContextMenu(e: MouseEvent) {
    if (!comicSettings.pageMenu) return;
    const image = (e.target as Element | null)?.closest<HTMLImageElement>("img.img");
    const source = image?.currentSrc || image?.src;
    if (!image || !source) return;
    e.preventDefault();
    e.stopPropagation();
    const chapterId = Number(image.dataset.chapter ?? store.activeChapter?.id);
    const chapter = store.activeChapterList.find((entry) => entry.id === chapterId) ?? store.activeChapter;
    pageMenu = {
      x: e.clientX,
      y: e.clientY,
      source,
      page: Number(image.dataset.localPage ?? image.dataset.page ?? store.pageNumber),
      chapter: chapter ? chapterHeadingOf(chapter) : "",
    };
  }

  const pageMenuItems = $derived.by<MenuEntry[]>(() => {
    const menu = pageMenu;
    if (!menu) return [];
    const title = store.activeManga?.title ?? "";
    return [
      {
        label: $_("reader_pageMenu_save"),
        icon: DownloadSimple,
        onClick: () => {
          saveComicPage(menu.source, title, menu.chapter, menu.page).catch((error) => {
            console.error(error);
            addToast({ kind: "error", title: translate("reader_pageMenu_saveFailed") });
          });
        },
      },
      {
        label: $_("reader_pageMenu_copy"),
        icon: Copy,
        onClick: () => {
          copyComicPage(menu.source).catch((error) => {
            console.error(error);
            addToast({ kind: "error", title: translate("reader_pageMenu_copyFailed") });
          });
        },
      },
    ];
  });

  async function runDl(fn: () => Promise<unknown>) {
    dlBusy = true;
    try { await fn(); } catch (e: any) { console.error(e); }
    dlBusy = false; dlOpen = false;
  }

  onMount(() => {
    showUi();
    const unregisterCommands = registerReaderCommandHandler("manga", onKey);
    const unregisterCloseGuard = registerReaderCloseGuard(flushReaderProgress, reportProgressSaveError);
    window.addEventListener("wheel", onWheel, { passive: false });
    const flushProgress = () => { void progressPersister.flushAll().catch(console.error); };
    flushProgress();
    window.addEventListener("online", flushProgress);
    window.addEventListener("pagehide", flushProgress);
    window.addEventListener("beforeunload", flushProgress);
    containerEl?.focus({ preventScroll: true });
    refreshReaderWebViewState().catch(() => {});

    let readerWebViewUnlisten: (() => void) | null = null;
    let cleanedUp = false;
    listen<boolean>("reader-webview-state", (event) => {
      const wasOpen = webViewWindowOpen;
      webViewWindowOpen = !!event.payload;
      if (wasOpen && !webViewWindowOpen) {
        void retryAfterSuwayomiWebViewClose();
      }
    }).then((unlisten) => {
      if (cleanedUp) {
        unlisten();
        return;
      }
      readerWebViewUnlisten = unlisten;
    });

    const updateWindowSize = () => {
      windowWidth = window.innerWidth;
      windowHeight = window.innerHeight;
    };
    updateWindowSize();
    window.addEventListener("resize", updateWindowSize);
    const ro = new ResizeObserver(entries => {
      containerWidth = entries[0].contentRect.width;
    });
    if (containerEl) ro.observe(containerEl);

    return () => {
      cleanedUp = true;
      readerSessionGeneration += 1;
      readerWebViewUnlisten?.();
      abortCtrl?.abort();
      if (hideTimer) clearTimeout(hideTimer);
      if (emptyReaderRecoveryTimer) clearTimeout(emptyReaderRecoveryTimer);
      if (resumeTimer) clearTimeout(resumeTimer);
      if (resumeFadeTimer) clearTimeout(resumeFadeTimer);
      unregisterCommands();
      unregisterCloseGuard();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("pagehide", flushProgress);
      window.removeEventListener("beforeunload", flushProgress);
      window.removeEventListener("online", flushProgress);
      window.removeEventListener("resize", updateWindowSize);
      cleanupScroll();
      ro.disconnect();
      resetReaderSessionCaches();
    };
  });

  onDestroy(() => {
    void progressPersister.flushAll().catch(console.error);
    closeReaderWebView().catch(() => {});
    resetReaderSessionCaches();
  });
  const readerBackground = $derived(store.settings.readerBackground ?? "black");
  const readerColorFilter = $derived(store.settings.readerColorFilter ?? "off");

  function resetReaderViewSettings() {
    setZoom(1);
    updateSettings({
      readerBrightness: 1,
      readerBackground: "black",
      readerColorFilter: "off",
      optimizeContrast: false,
    });
  }
</script>

<!-- reader-end.html (strip): the seam between two chapters. Scrolling down it reads "Finished 47 ↓ Next 48";
     scrolling back up the same seam reads from the bottom: "Start of 48 ↑ Previous 47". -->
{#snippet stripSeam(aboveId: number, aboveName: string, belowId: number, belowName: string)}
  {@const aboveNumber = readerChapterNumber(aboveId)}
  {@const belowNumber = readerChapterNumber(belowId)}
  <div class="strip-chapter-seam" class:strip-gap={store.settings.pageGap} class:is-up={stripScrollingUp} aria-label={stripScrollingUp ? aboveName : belowName}>
    <div class="strip-seam-above">
      <span class="strip-seam-n">
        {#if stripScrollingUp}
          {aboveNumber === null ? $_("reader_seam_previousUnnumbered") : $_("reader_seam_previous", { number: aboveNumber })}
        {:else}
          {aboveNumber === null ? $_("reader_seam_finishedUnnumbered") : $_("reader_seam_finished", { number: aboveNumber })}
        {/if}
      </span>
      {#if seamTitle(aboveName, aboveNumber)}<span class="strip-seam-t">{seamTitle(aboveName, aboveNumber)}</span>{/if}
    </div>
    <span class="strip-seam-ar" aria-hidden="true">
      {#if stripScrollingUp}<CaretUp size={11} weight="bold" />{:else}<CaretDown size={11} weight="bold" />{/if}
    </span>
    <div class="strip-seam-below">
      <span class="strip-seam-n">
        {#if stripScrollingUp}
          {chapterStartLabel(belowId)}
        {:else}
          {belowNumber === null ? $_("reader_seam_nextUnnumbered") : $_("reader_seam_next", { number: belowNumber })}
        {/if}
      </span>
      {#if seamTitle(belowName, belowNumber)}<span class="strip-seam-t">{seamTitle(belowName, belowNumber)}</span>{/if}
    </div>
  </div>
{/snippet}

{#snippet comicPageImage(url: string, pageNumber: number, pageKey: string, className: string, splitPage: boolean, zoomWidePage: boolean, styleAttribute = "")}
  {@const wideSize = wideImageSize?.pageKey === pageKey ? wideImageSize : null}
  <div
    class="comic-page-window"
    class:zoomed-wide-page={zoomWidePage && !splitPage}
    class:split-wide-page={splitPage}
    data-fit={fit}
    style:--comic-half-ratio={(wideSize ? wideSize.width / wideSize.height : aspectCache.get(url) ?? currentPageAspect) / 2}
    style:--comic-half-natural={wideSize ? `${wideSize.width / 2}px` : "100%"}
  >
    <img
      use:resolvedImage={url}
      use:cropComicPageBorders={{ pageKey, enabled: comicSettings.cropBorders }}
      alt={$_("reader.pageAlt", { page: pageNumber })}
      data-page={pageNumber}
      class="{imgCls} {className}{splitPage || zoomWidePage ? ' wide-page-image' : ''}"
      style={`--comic-half-offset:${splitPage && currentSplitHalfSide === "right" ? "-50%" : "0"};${styleAttribute}`}
      onload={(event) => {
        const { naturalWidth: width, naturalHeight: height } = event.currentTarget as HTMLImageElement;
        if (isWideComicPage(width / height)) wideImageSize = { pageKey, width, height };
      }}
      decoding="async"
    />
  </div>
{/snippet}

<ReaderHud
  bottomBarHidden={chapterEndScreen || chapterStartScreen}
  bind:toolsOpen={toolsOpen}
  bind:inspectorTab
  inspectorTabs={[{ id: "reader", label: $_("ui_reader") }, { id: "view", label: $_("reader_panel_view") }]}
  inspectorActionLabel={inspectorTab === "view" ? $_("ui_reset") : comicSettings.ownTitleView ? $_("reader_panel_thisTitle") : $_("reader_panel_allTitles")}
  inspectorActionTitle={inspectorTab === "view" ? undefined : $_("reader_panel_thisTitleHint")}
  inspectorActionActive={inspectorTab !== "view" && comicSettings.ownTitleView}
  inspectorActionQuiet={inspectorTab !== "view"}
  oninspectoraction={inspectorTab === "view" ? resetReaderViewSettings : toggleTitleViewScope}
  onallsettings={inDetachedWindow ? undefined : openReaderSettings}
  readerKind="manga"
  scrollable={style === "longstrip"}
  scrollContainer={containerEl}
  actionHandlers={{ download: () => { dlOpen = true; } }}
  zoom={{ value: zoom, min: ZOOM_MIN, max: ZOOM_MAX, step: ZOOM_STEP, label: `${zoomPct}%`, set: setZoom }}
  title={store.activeManga?.title}
  chapterTitle={displayChapter ? chapterBarTitle(displayChapter) : undefined}
  progressLabel={loading ? "..." : `${sliderPage} / ${sliderMax}`}
  sliderValue={sliderPage}
  sliderMax={sliderMax}
  sliderPct={sliderPct}
  showPageNumber={comicSettings.showPageNumber}
  pageNumberLabel={pageNumberLabel}
  pageCountTotal={lastPage}
  bookmarkPct={isBookmarked && currentBookmark ? (sliderMax > 1 ? ((currentBookmark.pageNumber - 1) / (sliderMax - 1)) * 100 : 0) : null}
  isBookmarked={isBookmarked}
  prevChapterLabel={adjacent.prev ? chapterBarTitle(adjacent.prev) : undefined}
  nextChapterLabel={adjacent.next ? chapterBarTitle(adjacent.next) : undefined}
  prevChapterDisabled={loading || !adjacent.prev}
  nextChapterDisabled={loading || !adjacent.next}
  chapterItems={chapterSheetItems}
  onchapterselect={selectComicChapter}
  uiVisible={uiVisible || chapterEndScreen || chapterStartScreen}
  rtl={pagesRtl}
  onMouseMove={showUi}
  onclose={exitReader}
  ondetach={inDetachedWindow ? undefined : detachReader}
  ondetails={inDetachedWindow ? undefined : openTitleDetails}
  onopenpage={inDetachedWindow ? undefined : openChapterPageFromMore}
  comments={commentsTarget}
  onprevchapter={goToPreviousChapter}
  onnextchapter={goToNextChapter}
  onjump={jumpToPage}
  onbookmark={toggleBookmark}
  onHudMouseEnter={keepHudVisible}
  onHudMouseLeave={releaseHudVisibility}
>
  {#snippet settingsPopover()}
    {#if inspectorTab === "view"}
      <div class="rp-panel">
        <div class="rp-rows">
          <div class="rp-row">
            <span class="rp-k">{$_("reader_panel_background")}</span>
            <div class="rp-bg" role="group" aria-label={$_("reader_panel_background")}>
              {#each [
                { id: "black", label: $_("reader_panel_black") },
                { id: "gray", label: $_("reader_panel_gray") },
                { id: "white", label: $_("reader_panel_white") },
                { id: "auto", label: $_("library_display_auto") },
              ] as bg (bg.id)}
                <button
                  type="button"
                  class={`rp-bg-dot rp-bg-dot--${bg.id}`}
                  class:on={readerBackground === bg.id}
                  aria-label={bg.label}
                  aria-pressed={readerBackground === bg.id}
                  title={bg.label}
                  onclick={() => updateSettings({ readerBackground: bg.id as "black" | "gray" | "white" | "auto" })}
                ></button>
              {/each}
            </div>
          </div>
          <div class="rp-row">
            <span class="rp-k">{$_("library_filter")}</span>
            <div class="rp-seg" role="group" aria-label={$_("library_filter")}>
              {#each [
                { id: "off", label: $_("common_off") },
                { id: "gray", label: $_("reader_panel_gray") },
                { id: "invert", label: $_("reader_panel_invert") },
                { id: "sepia", label: $_("ui_sepia") },
              ] as flt (flt.id)}
                <button
                  type="button"
                  class:on={readerColorFilter === flt.id}
                  aria-pressed={readerColorFilter === flt.id}
                  onclick={() => updateSettings({ readerColorFilter: flt.id as "off" | "gray" | "invert" | "sepia" })}
                >{flt.label}</button>
              {/each}
            </div>
          </div>
        </div>
        <p class="rp-note is-keys">{$_("reader_panel_wheelHint")}</p>
      </div>
    {:else}
      <div class="rp-panel">
        <div class="rp-modes" role="group" aria-label={$_("ui_style")}>
          <button type="button" class="rp-mode" class:on={style === "single"} aria-pressed={style === "single"} onclick={() => updateComicViewPreferences({ pageStyle: "single" })}>
            <svg viewBox="0 0 38 28" fill="none" aria-hidden="true"><rect x="12" y="2.5" width="14" height="23" rx="2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.35" /><path d="M15.5 8h7M15.5 11.5h7M15.5 15h4.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.55" /></svg>
            <span>{$_("ui_single")}</span>
          </button>
          <button type="button" class="rp-mode" class:on={style === "double"} aria-pressed={style === "double"} onclick={() => updateComicViewPreferences({ pageStyle: "double" })}>
            <svg viewBox="0 0 38 28" fill="none" aria-hidden="true"><rect x="4.5" y="3" width="13.5" height="22" rx="1.8" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.35" /><rect x="20" y="3" width="13.5" height="22" rx="1.8" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.35" /></svg>
            <span>{$_("ui_double")}</span>
          </button>
          <button type="button" class="rp-mode" class:on={style === "longstrip"} aria-pressed={style === "longstrip"} onclick={() => updateComicViewPreferences({ pageStyle: "longstrip" })}>
            <svg viewBox="0 0 38 28" fill="none" aria-hidden="true"><rect x="12" y="1" width="14" height="10" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3" /><rect x="12" y="13.5" width="14" height="13.5" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3" /></svg>
            <span>{$_("ui_strip")}</span>
          </button>
          <button type="button" class="rp-mode" class:on={style === "fade"} aria-pressed={style === "fade"} onclick={() => updateComicViewPreferences({ pageStyle: "fade" })}>
            <svg viewBox="0 0 38 28" fill="none" aria-hidden="true"><rect x="16.5" y="4.5" width="13.5" height="21" rx="1.8" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.2" opacity="0.45" /><rect x="8" y="2.5" width="14" height="22" rx="1.8" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.35" /></svg>
            <span>{$_("ui_fade")}</span>
          </button>
        </div>

        <div class="rp-rows">
          {#if style !== "longstrip"}
            <div class="rp-row">
              <span class="rp-k">{$_("ui_direction")}</span>
              <div class="rp-seg">
                <button type="button" class:on={!rtl} aria-pressed={!rtl} onclick={() => updateComicViewPreferences({ readingDirection: "ltr" })}>{$_("settings_reader_leftToRight")}</button>
                <button type="button" class:on={rtl} aria-pressed={rtl} onclick={() => updateComicViewPreferences({ readingDirection: "rtl" })}>{$_("settings_reader_rightToLeft")}</button>
              </div>
            </div>
          {/if}
          <div class="rp-row">
            <span class="rp-k">{$_("reader_panel_fit")}</span>
            <div class="rp-seg">
              <button type="button" class:on={fit === "width"} aria-pressed={fit === "width"} onclick={() => updateComicViewPreferences({ fitMode: "width" })}>{$_("ui_width")}</button>
              <button type="button" class:on={fit === "height"} aria-pressed={fit === "height"} onclick={() => updateComicViewPreferences({ fitMode: "height" })}>{$_("reader_panel_height")}</button>
              <button type="button" class:on={fit === "screen"} aria-pressed={fit === "screen"} onclick={() => updateComicViewPreferences({ fitMode: "screen" })}>{$_("reader_panel_screen")}</button>
              <button type="button" class:on={fit === "original"} aria-pressed={fit === "original"} onclick={() => updateComicViewPreferences({ fitMode: "original" })}>1:1</button>
            </div>
          </div>
        </div>

        <div class="rp-rows">
          {#if style === "double"}
            <div class="rp-row">
              <span class="rp-k">{$_("ui_spreadOffset")}</span>
              <Switch checked={Boolean(store.settings.offsetDoubleSpreads)} label={$_("ui_toggleOffsetSpreads")} onchange={(v) => updateSettings({ offsetDoubleSpreads: v })} />
            </div>
            <div class="rp-row" title={$_("reader_panel_swapPagesHint")}>
              <span class="rp-k">{$_("reader_panel_swapPages")}</span>
              <Switch checked={comicSettings.swapPages} label={$_("reader_panel_swapPages")} onchange={(readerSwapPages) => updateSettings({ readerSwapPages })} />
            </div>
          {/if}
          {#if style === "single"}
            <div class="rp-row" title={$_("settings_readerPane_splitWideHint")}>
              <span class="rp-k">{$_("settings_readerPane_splitWide")}</span>
              <Switch checked={comicSettings.splitWidePages} label={$_("settings_readerPane_splitWide")} onchange={(v) => updateSettings({ readerSplitWidePages: v })} />
            </div>
          {/if}
          {#if style === "longstrip"}
            <div class="rp-row">
              <span class="rp-k">{$_("ui_pageGap")}</span>
              <Switch checked={Boolean(store.settings.pageGap)} label={$_("ui_togglePageGap")} onchange={(v) => updateSettings({ pageGap: v })} />
            </div>
          {/if}
          <div class="rp-row" title={$_("settings_readerPane_cropHint")}>
            <span class="rp-k">{$_("settings_readerPane_crop")}</span>
            <Switch checked={comicSettings.cropBorders} label={$_("settings_readerPane_crop")} onchange={(v) => updateSettings({ readerCropBorders: v })} />
          </div>
          <div class="rp-row">
            <span class="rp-k">{$_("ui_optimizeContrast")}</span>
            <Switch checked={Boolean(store.settings.optimizeContrast)} label={$_("ui_toggleContrastOptimization")} onchange={(v) => updateSettings({ optimizeContrast: v })} />
          </div>
        </div>

      </div>
    {/if}
  {/snippet}

  {#if showResumeBanner}
    <button
      type="button"
      class="resume-banner"
      class:fading={resumeFading}
      aria-label={$_("reader_dismissResume", { page: resumePage })}
      onclick={() => { resumeVisible = false; resumeFading = false; }}
    >
      <span>{$_("ui_bookmarkAtPage")} {resumePage}</span>
    </button>
  {/if}

  <div
    bind:this={containerEl}
    class="viewer"
    class:strip={style === "longstrip"}
    class:wide-page={zoomWideCurrentPage && !splitWideCurrentPage}
    class:magnified
    data-reader-bg={readerBackground}
    data-reader-filter={readerColorFilter}
    style={`${effectiveWidth != null ? `--effective-width:${effectiveWidth}px;` : ""}${magnified ? `--magnify-size:${magnifySize}px;` : ""}`}
    role="presentation"
    tabindex="-1"
    onclick={handleTap}
    ondblclick={handleDoubleClick}
    oncontextmenu={handleContextMenu}
    onpointerdown={noteScrollIntent}
    onwheel={(e) => { if (e.ctrlKey) e.preventDefault(); }}
    onkeydown={(e) => {
      if (style === "longstrip" && [" ", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(e.key)) noteScrollIntent();
      if (e.key === " " && style === "longstrip") { e.preventDefault(); containerEl?.scrollBy({ top: containerEl.clientHeight * 0.85, behavior: "smooth" }); }
    }}
  >
    {#if loading}
      <div class="center-overlay"><CircleNotch size={20} weight="light" class="anim-spin" style="color:var(--text-faint)" /></div>
    {/if}
    {#if error}
      <div class="center-overlay error-stack">
        <NocturneState
          layout="center"
          tone="danger"
          icon="warning"
          eyebrow={$_("ui_reader")}
          title={$_("ui_couldNotLoadChapterPages")}
          body={readerErrorBody(error)}
          actions={canOpenWebView && isCloudflareLikeError(error) ? [
            {
              label: webViewWindowOpen ? $_("ui_closeWebView") : $_("ui_tryWebView"),
              kind: "primary",
              onClick: toggleReaderWebView,
            },
            {
              label: $_("ui_openInBrowser"),
              kind: "secondary",
              onClick: openExternalWebView,
            },
          ] : [
            { label: $_("reader_retryChapter"), kind: "primary", onClick: () => void retryChapter() },
            ...(canOpenWebView ? [{ label: $_("ui_tryWebView"), kind: "secondary" as const, onClick: toggleReaderWebView }] : []),
          ]}
        />
      </div>
    {/if}

    {#if chapterEndScreen}
      <section class="chapter-end" aria-label={endFinishedLabel}>
        <div class="chapter-end-in">
          <p class="chapter-end-was">{endFinishedLabel}</p>
          <h2 class="chapter-end-t">
            {#if adjacent.next}
              {chapterHeadingOf(adjacent.next)}
            {:else}
              {$_("reader_end_noNext")}
            {/if}
          </h2>
          {#if adjacent.next}
            <button class="ep-btn ep-btn--primary chapter-end-go" type="button" onclick={advancePastChapterEnd}>
              {#if rtl}<ArrowLeft size={15} weight="bold" aria-hidden="true" />{/if}{$_("reader_end_continue")}{#if !rtl}<ArrowRight size={15} weight="bold" aria-hidden="true" />{/if}
            </button>
            {#if autoNext}
              <div class="chapter-end-auto">
                <span class="chapter-end-line"><i></i></span>
                <span>{$_("reader_end_autoIn", { seconds: autoNextLeft })}</span>
              </div>
            {/if}
          {:else}
            <button class="ep-btn ep-btn--primary chapter-end-go" type="button" onclick={advancePastChapterEnd}>{$_("ui_back")}</button>
          {/if}
        </div>
      </section>
    {:else if chapterStartScreen}
      {@const startLabel = chapterStartLabel(store.activeChapter?.id)}
      <section class="chapter-end" aria-label={startLabel}>
        <div class="chapter-end-in">
          <p class="chapter-end-was">{startLabel}</p>
          <h2 class="chapter-end-t">{adjacent.prev ? chapterHeadingOf(adjacent.prev) : $_("reader_start_noPrev")}</h2>
          {#if adjacent.prev}
            <button class="ep-btn ep-btn--primary chapter-end-go" type="button" onclick={openPreviousAtEnd}>
              {#if !rtl}<ArrowLeft size={15} weight="bold" aria-hidden="true" />{/if}{$_("reader_start_previous")}{#if rtl}<ArrowRight size={15} weight="bold" aria-hidden="true" />{/if}
            </button>
          {:else}
            <button class="ep-btn ep-btn--primary chapter-end-go" type="button" onclick={() => { chapterStartScreen = false; }}>
              {#if rtl}<ArrowLeft size={15} weight="bold" aria-hidden="true" />{/if}{$_("reader_end_continue")}{#if !rtl}<ArrowRight size={15} weight="bold" aria-hidden="true" />{/if}
            </button>
          {/if}
        </div>
      </section>
    {:else if style === "longstrip"}
      {@const stripReady = !loading && !!stripToRender[0]?.urls.length}
      {#if stripReady}
        {@const first = stripToRender[0]}
        {#if stripEdges.before && autoNext}
          {@render stripSeam(stripEdges.before.id, chapterTitle(stripEdges.before), first.chapterId, first.chapterName)}
        {:else}
          <!-- The strip's first chapter: what comes before it, or that there is nothing before. -->
          <div class="strip-chapter-edge strip-chapter-edge--start" aria-label={chapterStartLabel(first.chapterId)}>
            <span class="strip-seam-n">{chapterStartLabel(first.chapterId)}</span>
            <span class="strip-seam-t">{stripEdges.before ? chapterHeadingOf(stripEdges.before) : $_("reader_start_noPrev")}</span>
            {#if stripEdges.before}
              <button class="ep-btn ep-btn--ghost strip-edge-go" type="button" onclick={openPreviousAtEnd}>
                <ArrowLeft size={14} weight="bold" aria-hidden="true" />{$_("reader_start_previous")}
              </button>
            {/if}
          </div>
        {/if}
      {/if}
      {#each stripToRender as chunk, chunkIndex (chunk.chapterId)}
        {#if chunkIndex > 0}
          {@const prevChunk = stripToRender[chunkIndex - 1]}
          {@render stripSeam(prevChunk.chapterId, prevChunk.chapterName, chunk.chapterId, chunk.chapterName)}
        {/if}
        {#each chunk.urls as url, i}
          <img
            use:resolvedImage={url}
            alt={$_("reader.chapterPageAlt", { chapter: chunk.chapterName, page: i + 1 })}
            data-local-page={i + 1}
            data-chapter={chunk.chapterId}
            data-total={chunk.urls.length}
            class="{imgCls}{store.settings.pageGap ? ' strip-gap' : ''}"
            use:cropComicPageBorders={{ pageKey: `${store.activeManga?.id ?? ""}:${chunk.chapterId}:${i + 1}:${url}`, enabled: comicSettings.cropBorders }}
            loading={i < 5 ? "eager" : "lazy"}
            decoding="async"
            onload={(event) => { (event.currentTarget as HTMLImageElement).dataset.pageState = "loaded"; }}
            onerror={(event) => { (event.currentTarget as HTMLImageElement).dataset.pageState = "failed"; }}
          />
        {/each}
      {/each}
      {#if stripReady}
        {@const last = stripToRender[stripToRender.length - 1]}
        {#if stripEdges.after && autoNext}
          {@render stripSeam(last.chapterId, last.chapterName, stripEdges.after.id, chapterTitle(stripEdges.after))}
          <!-- Always here, so its words come and go without moving the seam. -->
          <div class="strip-seam-status" role="status">
            {#if appendFailedId === stripEdges.after.id}
              <span class="strip-seam-n">{$_("reader_seam_failed")}</span>
              <button class="ep-btn ep-btn--ghost" type="button" onclick={retryAppend}>{$_("reader_comments_retry")}</button>
            {:else if appending}
              <span class="strip-seam-n">{$_("reader_seam_loading")}</span>
            {/if}
          </div>
        {:else}
          <!-- The strip's last chapter: the next one waits for a click, or there is none yet. -->
          <div class="strip-chapter-edge strip-chapter-edge--end" aria-label={chapterEndLabel(last.chapterId)}>
            <span class="strip-seam-n">{chapterEndLabel(last.chapterId)}</span>
            <span class="strip-seam-t">{stripEdges.after ? chapterHeadingOf(stripEdges.after) : $_("reader_end_noNext")}</span>
            {#if stripEdges.after}
              <button class="ep-btn ep-btn--ghost strip-edge-go" type="button" onclick={goToNextChapter}>
                {$_("reader_end_continue")}<ArrowRight size={14} weight="bold" aria-hidden="true" />
              </button>
            {/if}
          </div>
        {/if}
      {/if}
      <div style="height:1px;flex-shrink:0"></div>

    {:else if style === "fade" && pageReady}
      {@render comicPageImage(
        store.pageUrls[store.pageNumber - 1],
        store.pageNumber,
        `${store.activeManga?.id ?? ""}:${store.activeChapter?.id ?? ""}:${store.pageNumber}:${store.pageUrls[store.pageNumber - 1]}`,
        "",
        false,
        zoomWideCurrentPage,
        `opacity:${fadingOut ? "var(--component-reader-core-fade-hidden-opacity)" : "var(--component-reader-core-fade-visible-opacity)"};transition:opacity var(--component-reader-core-fade-transition);`,
      )}

    {:else if style === "double" && pageReady}
      {#if pageGroups.length}
        <div class="double-wrap">
          {#each comicSettings.swapPages ? [...currentGroup].reverse() : currentGroup as pg, i}
            {@const pageUrl = store.pageUrls[pg - 1]}
            {@const zoomWidePage = comicSettings.zoomWidePages && isWideComicPage(aspectCache.get(pageUrl) ?? 0.67)}
            {@render comicPageImage(
              pageUrl,
              pg,
              `${store.activeManga?.id ?? ""}:${store.activeChapter?.id ?? ""}:${pg}:${pageUrl}`,
              `page-half ${i === 0 ? "gap-left" : "gap-right"}`,
              false,
              zoomWidePage,
            )}
          {/each}
        </div>
      {:else}
        <div class="center-overlay"><CircleNotch size={20} weight="light" class="anim-spin" style="color:var(--text-faint)" /></div>
      {/if}

    {:else if pageReady}
      {@render comicPageImage(
        store.pageUrls[store.pageNumber - 1],
        store.pageNumber,
        `${store.activeManga?.id ?? ""}:${store.activeChapter?.id ?? ""}:${store.pageNumber}:${store.pageUrls[store.pageNumber - 1]}`,
        "",
        splitWideCurrentPage,
        zoomWideCurrentPage,
      )}
    {/if}
  </div>

  {#if store.settings.readerDebug}
    <ReaderDebugTiles container={containerEl} />
  {/if}

  {#if pageMenu}
    <ContextMenu x={pageMenu.x} y={pageMenu.y} items={pageMenuItems} onClose={() => (pageMenu = null)} />
  {/if}

  {#if dlOpen && displayChapter}
    {@const current = displayChapter}
    {@const queueable = adjacent.remaining.filter(c => !c.isDownloaded)}
    <div class="dl-backdrop" role="presentation" data-reader-dialog onclick={(event) => { if (event.target === event.currentTarget) dlOpen = false; }}>
      <div class="dl-modal" role="group" aria-label={$_("detail_actions_download")}>
        <p class="dl-title">{$_("detail_actions_download")}</p>
        <button class="dl-option" disabled={dlBusy || !!current.isDownloaded}
          onclick={() => runDl(() => gql(ENQUEUE_DOWNLOAD, { chapterId: current.id }))}>
          {$_("ui_thisChapter")}
          <span class="dl-sub">{current.isDownloaded ? $_("ui_alreadyDownloaded") : chapterHeadingOf(current)}</span>
        </button>
        <div class="dl-row">
          <button class="dl-option" disabled={dlBusy || queueable.length === 0}
            onclick={() => runDl(() => gql(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds: queueable.slice(0, nextN).map(c => c.id) }))}>
            {$_("ui_nextChapters")}
            <span class="dl-sub">{notDownloadedLabel(Math.min(nextN, queueable.length))}</span>
          </button>
          <div class="dl-stepper">
            <button class="dl-step-btn" aria-label={$_("ui_nextChapters") + " −"} onclick={() => nextN = Math.max(1, nextN - 1)} disabled={nextN <= 1}>−</button>
            <span class="dl-step-val">{nextN}</span>
            <button class="dl-step-btn" aria-label={$_("ui_nextChapters") + " +"} onclick={() => nextN = Math.min(queueable.length || 1, nextN + 1)} disabled={nextN >= queueable.length}>+</button>
          </div>
        </div>
        <button class="dl-option" disabled={dlBusy || queueable.length === 0}
          onclick={() => runDl(() => gql(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds: queueable.map(c => c.id) }))}>
          {$_("ui_allRemaining")}
          <span class="dl-sub">{notDownloadedLabel(queueable.length)}</span>
        </button>
      </div>
    </div>
  {/if}
</ReaderHud>

<style>
  .error-stack { display: flex; flex-direction: column; align-items: center; gap: var(--component-reader-core-error-stack-gap); }
  .reader-error-actions { display: flex; align-items: center; gap: var(--component-reader-core-error-actions-gap); flex-wrap: wrap; justify-content: center; }
  .reader-error-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--component-reader-core-action-gap);
    min-height: var(--component-reader-core-action-min-height);
    padding: var(--component-reader-core-action-padding);
    border-radius: var(--component-reader-core-action-radius);
    border: var(--component-reader-core-action-border);
    background: var(--component-reader-core-action-bg);
    color: var(--component-reader-core-action-fg);
    font-family: var(--component-reader-core-action-font);
    font-size: var(--component-reader-core-action-font-size);
    font-weight: var(--component-reader-core-action-font-weight);
    letter-spacing: var(--component-reader-core-action-letter-spacing);
    cursor: pointer;
    transition: var(--component-reader-core-action-transition);
  }
  .reader-error-btn:hover {
    border-color: var(--component-reader-core-action-hover-border);
    background: var(--component-reader-core-action-hover-bg);
    transform: var(--component-reader-core-action-hover-transform);
  }
  .reader-error-btn.subtle {
    border-color: var(--component-reader-core-action-subtle-border);
    background: var(--component-reader-core-action-subtle-bg);
    color: var(--component-reader-core-action-subtle-fg);
  }
  .reader-error-btn.subtle:hover {
    border-color: var(--component-reader-core-action-subtle-hover-border);
    color: var(--component-reader-core-action-subtle-hover-fg);
  }

  /* `safe` keeps a page taller than the viewer scrollable from its top instead of centering it past the top edge. */
  .viewer { flex: 1; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; align-items: center; justify-content: safe center; -webkit-overflow-scrolling: touch; position: relative; background: var(--ep-reader-bg-black); }
  .viewer.wide-page { overflow-x: auto; scrollbar-width: none; }
  .viewer.wide-page::-webkit-scrollbar { display: none; }
  .viewer[data-reader-bg="gray"] { background: var(--ep-reader-bg-gray); }
  .viewer[data-reader-bg="white"] { background: var(--ep-reader-bg-white); }
  .viewer[data-reader-bg="auto"] { background: var(--ep-bg-base); }
  .viewer[data-reader-filter="gray"] .img { filter: grayscale(1); }
  .viewer[data-reader-filter="invert"] .img { filter: invert(1); }
  .viewer[data-reader-filter="sepia"] .img { filter: sepia(0.65); }
  .viewer.strip { justify-content: flex-start; padding: 0; }
  /* Double-click zoom: the pages grow past the window and scroll both ways. */
  .viewer.magnified { overflow: auto; align-items: safe center; scrollbar-width: none; }
  .viewer.magnified::-webkit-scrollbar { display: none; }
  .viewer.magnified .double-wrap { width: max-content; max-width: none; }
  .viewer.magnified:not(.strip) .img { height: var(--magnify-size); width: auto; max-width: none; max-height: none; flex: none; }
  /* A page still on its way holds its place, so a chapter just added never collapses and skips ahead. */
  .viewer.strip .img:not(:global([data-page-state="loaded"])) {
    width: 100%;
    max-width: min(var(--effective-width, 720px), 720px);
    aspect-ratio: 2 / 3;
    flex: none;
    background: var(--ep-hover);
    color: transparent;
  }
  .viewer.strip.magnified .img { width: var(--magnify-size); max-width: none; height: auto; max-height: none; flex: none; }
  .viewer:focus { outline: none; }

  .img { display: block; user-select: none; image-rendering: auto; }
  .img.optimize-contrast { image-rendering: -webkit-optimize-contrast; }
  .comic-page-window { display: contents; }
  /* Each half of a wide page takes the room the fit gives a single page: split shows one half, zoom shows both. */
  .comic-page-window.split-wide-page,
  .comic-page-window.zoomed-wide-page { --comic-half-width: min(100%, var(--effective-width, 100%)); display: block; flex: none; margin-inline: auto; }
  .comic-page-window[data-fit="height"],
  .comic-page-window[data-fit="screen"] { --comic-half-width: min(100%, var(--effective-width, 100%), var(--comic-half-natural), (100vh - var(--cm-b, 0px)) * var(--comic-half-ratio)); }
  .comic-page-window[data-fit="original"] { --comic-half-width: min(100%, var(--comic-half-natural)); }
  .comic-page-window.split-wide-page { width: var(--comic-half-width); overflow: hidden; }
  .comic-page-window.zoomed-wide-page { width: calc(2 * var(--comic-half-width)); }
  .img.wide-page-image { width: 200%; max-width: none; max-height: none; height: auto; transform: translateX(var(--comic-half-offset, 0)); }
  .comic-page-window.zoomed-wide-page .img.wide-page-image { width: 100%; }
  .fit-width    { max-width: var(--effective-width, 100%); width: 100%; height: auto; }
  .viewer.strip .fit-width { max-width: min(var(--effective-width, 720px), 720px); }
  .fit-height   { max-height: calc(100vh - var(--cm-b, 0px)); width: auto; max-width: var(--effective-width, 100%); height: auto; }
  .fit-screen   { max-width: var(--effective-width, 100%); max-height: calc(100vh - var(--cm-b, 0px)); object-fit: contain; height: auto; }
  .fit-original { max-width: 100%; width: auto; height: auto; }
  /* A strip page is one slice of a continuous image: capping each slice to the viewport height
     shrank the tall ones to a narrower width than their neighbours. Cap the width only. */
  .viewer.strip .fit-height,
  .viewer.strip .fit-screen { max-height: none; }
  .strip-gap { margin-bottom: var(--component-reader-core-strip-gap); }

  .double-wrap { display: flex; align-items: flex-start; justify-content: safe center; max-width: calc(var(--effective-width, 100%) * 2); width: 100%; }
  .page-half { flex: 1; min-width: 0; object-fit: contain; }
  /* each half hugs the spine, so a narrow page leaves its slack on the outer edge, not in the middle */
  .gap-left  { margin-right: 1px; object-position: right center; }
  .gap-right { margin-left: 1px; object-position: left center; }
  .comic-page-window:only-child > .page-half { object-position: center; }

  .center-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }

  .resume-banner { position: fixed; top: var(--component-reader-core-resume-top); left: 50%; display: flex; align-items: center; gap: var(--sp-2); background: var(--component-reader-core-resume-bg); border: var(--component-reader-core-resume-border); border-radius: var(--component-reader-core-resume-radius); padding: var(--component-reader-core-resume-padding); font-family: var(--ep-font-ui); font-size: var(--component-reader-core-resume-font-size); font-weight: var(--component-reader-core-resume-font-weight); color: var(--component-reader-core-resume-fg); z-index: var(--component-reader-core-resume-z-index); box-shadow: var(--component-reader-core-resume-shadow); backdrop-filter: var(--component-reader-core-resume-blur); animation: bannerIn var(--component-reader-core-resume-in-animation); white-space: nowrap; cursor: default; }
  .resume-banner.fading { animation: bannerOut var(--component-reader-core-resume-out-animation); }
  @keyframes bannerIn  { from { opacity: var(--component-reader-core-fade-hidden-opacity); transform: var(--component-reader-core-banner-in-from-transform); } to { opacity: var(--component-reader-core-fade-visible-opacity); transform: var(--component-reader-core-banner-in-to-transform); } }
  @keyframes bannerOut { from { opacity: var(--component-reader-core-fade-visible-opacity); transform: var(--component-reader-core-banner-out-from-transform); } to { opacity: var(--component-reader-core-fade-hidden-opacity); transform: var(--component-reader-core-banner-out-to-transform); } }
  .resume-jump { font-family: var(--component-reader-core-action-font); font-size: var(--component-reader-core-action-font-size); font-weight: var(--component-reader-core-action-font-weight); letter-spacing: var(--component-reader-core-action-letter-spacing); color: var(--component-reader-core-action-fg); background: var(--component-reader-core-action-bg); border: var(--component-reader-core-action-border); border-radius: var(--component-reader-core-action-radius); padding: var(--component-reader-core-resume-jump-padding); cursor: pointer; transition: var(--component-reader-core-resume-jump-transition); }
  .resume-jump:hover { background: var(--component-reader-core-action-hover-bg); border-color: var(--component-reader-core-action-hover-border); transform: var(--component-reader-core-action-hover-transform); }

  .dl-backdrop { position: fixed; inset: 0; z-index: var(--component-reader-core-download-z-index); display: flex; align-items: flex-start; justify-content: flex-end; padding: var(--component-reader-core-download-backdrop-padding); }
  .dl-modal {
    width: 332px;
    max-height: calc(100% - 16px);
    overflow-y: auto;
    background: var(--component-reader-core-download-panel-bg);
    border: var(--component-reader-core-download-panel-border);
    border-radius: var(--component-reader-core-download-panel-radius);
    padding: var(--component-reader-core-download-panel-padding);
    min-width: var(--component-reader-core-download-panel-min-width);
    display: flex;
    flex-direction: column;
    gap: var(--component-reader-core-download-panel-gap);
    box-shadow: var(--component-reader-core-download-panel-shadow);
    backdrop-filter: var(--component-reader-core-download-panel-blur);
    animation: scaleIn var(--t-fast) both;
    transform-origin: top right;
  }
  .dl-title {
    margin: 0;
    line-height: 18px;
    font-family: var(--component-reader-core-action-font);
    font-size: var(--component-reader-core-download-title-font-size);
    font-weight: var(--component-reader-core-action-font-weight);
    color: var(--component-reader-core-download-title-fg);
    letter-spacing: var(--component-reader-core-download-title-letter-spacing);
    text-transform: none;
    padding: var(--component-reader-core-download-title-padding);
    border-bottom: var(--component-reader-core-download-title-border);
    margin-bottom: var(--component-reader-core-download-title-margin-bottom);
  }
  .dl-option {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--component-reader-core-download-option-gap);
    width: 100%;
    padding: var(--component-reader-core-download-option-padding);
    border-radius: var(--component-reader-core-download-option-radius);
    font-family: var(--component-reader-core-action-font);
    font-size: 13px;
    font-weight: var(--component-reader-core-download-option-font-weight);
    color: var(--component-reader-core-download-option-fg);
    background: var(--component-reader-core-download-option-bg);
    border: var(--component-reader-core-download-option-border);
    cursor: pointer;
    text-align: left;
    transition: var(--component-reader-core-download-option-transition);
  }
  .dl-option:hover:not(:disabled) {
    background: var(--component-reader-core-download-option-hover-bg);
    border-color: var(--component-reader-core-download-option-hover-border);
    color: var(--component-reader-core-download-option-fg);
    transform: var(--component-reader-core-action-hover-transform);
  }
  .dl-option:disabled {
    opacity: var(--component-reader-core-download-option-disabled-opacity);
    background: var(--component-reader-core-download-option-disabled-bg);
    border-color: var(--component-reader-core-download-option-disabled-border);
    cursor: default;
  }
  .dl-sub { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--component-reader-core-download-sub-font-size); color: var(--component-reader-core-download-sub-fg); letter-spacing: var(--component-reader-core-download-sub-letter-spacing); }
  .dl-row { display: flex; align-items: stretch; gap: var(--component-reader-core-download-row-gap); width: 100%; }
  .dl-row .dl-option { flex: 1; min-width: 0; }
  .dl-stepper {
    display: flex;
    align-items: center;
    background: var(--component-reader-core-download-stepper-bg);
    border: var(--component-reader-core-download-stepper-border);
    border-radius: var(--component-reader-core-download-stepper-radius);
    overflow: hidden;
    flex-shrink: 0;
  }
  .dl-step-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--component-reader-core-download-step-size);
    height: 100%;
    min-height: var(--component-reader-core-download-step-min-height);
    font-size: var(--component-reader-core-download-step-font-size);
    color: var(--component-reader-core-download-step-fg);
    background: transparent;
    border: none;
    cursor: pointer;
    line-height: 1;
    transition: color var(--t-fast), background var(--t-fast);
  }
  .dl-step-btn:hover:not(:disabled) {
    color: var(--component-reader-core-download-option-fg);
    background: var(--component-reader-core-download-option-hover-bg);
  }
  .dl-step-btn:disabled { opacity: var(--component-reader-core-download-step-disabled-opacity); cursor: default; }
  .dl-step-val {
    font-family: var(--component-reader-core-action-font);
    font-size: var(--component-reader-core-download-title-font-size);
    font-weight: var(--component-reader-core-action-font-weight);
    color: var(--component-reader-core-download-option-fg);
    min-width: var(--component-reader-core-download-step-size);
    text-align: center;
    letter-spacing: var(--component-reader-core-action-letter-spacing);
    border-inline: var(--component-reader-core-download-step-val-border);
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* reader-end.html: the chapter's end page reads on its own, centred under the top bar. */
  .chapter-end {
    display: grid;
    flex: 1;
    align-self: stretch;
    place-items: center;
    min-height: 100%;
    padding: 24px;
    text-align: center;
  }

  .chapter-end-in {
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .chapter-end-was {
    margin: 0;
    font-size: 12px;
    line-height: 18px;
    color: var(--ep-ink-3);
  }

  .chapter-end-t {
    margin: 8px 0 0;
    font-family: var(--ep-font-ui);
    font-size: 20px;
    line-height: 26px;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: var(--ep-ink-1);
  }

  .chapter-end-go {
    margin-top: 28px;
  }

  /* Auto next chapter: a hairline fills under the button while the next chapter counts down. */
  .chapter-end-auto {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    width: 120px;
    margin-top: 16px;
    white-space: nowrap;
    font-size: 11.5px;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .chapter-end-line {
    display: block;
    width: 100%;
    height: 2px;
    border-radius: var(--radius-xs);
    background: var(--ep-track);
    overflow: hidden;
  }

  .chapter-end-line i {
    display: block;
    height: 100%;
    border-radius: var(--radius-xs);
    background: var(--ep-accent);
    animation: chapter-end-count 5s linear both;
  }

  @keyframes chapter-end-count { from { width: 0; } to { width: 100%; } }

  @media (prefers-reduced-motion: reduce) {
    .chapter-end-line i { animation: none; width: 60%; }
  }

  /* reader-end.html (strip): the seam between two chapters is a quiet centred stack, no rule or box. */
  .strip-chapter-seam {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 36px 0 40px;
    text-align: center;
    line-height: 18px;
  }

  .strip-seam-above,
  .strip-seam-below {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
  }

  .strip-seam-n {
    font-size: 12px;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .strip-seam-t {
    font-size: 18px;
    line-height: 24px;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: var(--ep-ink-1);
  }

  /* The chapter being left is the quieter one; the chapter ahead in the scroll direction leads. */
  .strip-chapter-seam:not(.is-up) .strip-seam-above .strip-seam-t,
  .strip-chapter-seam.is-up .strip-seam-below .strip-seam-t {
    font-size: 15px;
    line-height: 20px;
    color: var(--ep-ink-2);
  }

  /* The strip's two ends: the same quiet stack, with a quiet button when the next step waits for a click. */
  .strip-chapter-edge {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 40px 0 44px;
    text-align: center;
    line-height: 18px;
  }

  .strip-seam-status {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    height: 112px;
    flex: none;
    line-height: 18px;
  }

  .strip-edge-go {
    margin-top: 14px;
  }

  /* Clear of the reader bars, so the label and button stay readable and clickable while the HUD shows. */
  .strip-chapter-edge--start { padding-top: 96px; }
  .strip-chapter-edge--end { padding-bottom: 112px; }

  .strip-seam-ar {
    display: grid;
    place-items: center;
    width: 16px;
    height: 20px;
    padding-bottom: 4px;
    color: var(--ep-ink-3);
  }

  @keyframes scaleIn { from { opacity: var(--component-reader-core-fade-hidden-opacity); transform: var(--component-reader-core-scale-in-from-transform) } to { opacity: var(--component-reader-core-fade-visible-opacity); transform: var(--component-reader-core-scale-in-to-transform) } }
  @keyframes readerToolsIn { from { opacity: var(--component-reader-core-fade-hidden-opacity); transform: var(--component-reader-core-tools-in-from-transform) } to { opacity: var(--component-reader-core-fade-visible-opacity); transform: var(--component-reader-core-tools-in-to-transform) } }

  @media (max-width: 900px) {
    .reader-tools-panel {
      display: none;
    }
  }

  /* Reader frosted sheet inline controls (3 layers separated by 22px whitespace) */
  .rp-modes {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    width: calc(100% + 12px);
    margin: 0 -6px;
    padding: 0;
    border: 0;
  }

  .rp-mode {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 10px 6px 8px;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms var(--ep-ease-out), color 140ms var(--ep-ease-out);
  }

  .rp-mode:hover {
    color: var(--ep-ink-1);
  }

  .rp-mode:not(.on):hover svg {
    color: var(--ep-ink-2);
  }

  .rp-mode.on {
    color: var(--ep-ink-1);
  }

  .rp-mode.on svg {
    color: var(--ep-accent);
  }

  /* reader-options.html: a 38 x 28 picture of the page layout, faint until lit */
  .rp-mode svg {
    display: block;
    width: 38px;
    height: 28px;
    color: var(--ep-ink-3);
    transition: color 140ms var(--ep-ease-out);
  }

  .rp-mode span {
    line-height: 18px;
  }

  .rp-bg {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .rp-bg-dot {
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: var(--component-reader-pill-radius);
    box-shadow: var(--ep-reader-dot-border);
    cursor: pointer;
  }

  .rp-bg-dot--black { background: var(--ep-reader-bg-black); }
  .rp-bg-dot--gray { background: var(--ep-reader-bg-gray); }
  .rp-bg-dot--white { background: var(--ep-reader-bg-white); }
  .rp-bg-dot--auto { background: var(--ep-reader-bg-auto); }

  .rp-bg-dot.on {
    box-shadow: var(--ep-reader-dot-ring);
  }

</style>
