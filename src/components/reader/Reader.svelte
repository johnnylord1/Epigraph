<script lang="ts">
  import { _, translate } from "../../lib/i18n/runtime";
  import { onMount, onDestroy, untrack, tick, flushSync } from "svelte";
  import {
    X, CaretLeft, CaretRight, ArrowLeft, ArrowRight,
    Square, Rows, Download, ArrowsLeftRight,
    CircleNotch, MagnifyingGlassMinus, MagnifyingGlassPlus,
    Bookmark, BookOpen, MonitorPlay, GlobeHemisphereWest, ArrowSquareOut,
    SlidersHorizontal,
  } from "phosphor-svelte";
  import { invoke, listen, openExternal as open } from "../../lib/bridge";
  import { getServerAuthHeader, getServerUrl, gql, thumbUrl } from "../../lib/client";
  import { acquireResolvedMediaUrl, preloadBlobUrls, resetImageCache, resolvedImage, warmResolvedMediaUrl } from "../../lib/imageCache";
  import { ENQUEUE_DOWNLOAD, ENQUEUE_CHAPTERS_DOWNLOAD } from "../../lib/queries";
  import { fetchSourceChapterPages } from "../../lib/manga/runtime";
  import { toSuwayomiWebViewUrl } from "../../lib/suwayomiWebView";
  import { openChapterPage } from "../../lib/reader/chapterPage";
  import { classifySourceAccessError } from "../../lib/sourceAccess";
  import { store, closeReader, openReader, addHistory, updateSettings, checkAndMarkCompleted, setSettingsOpen, addBookmark, removeBookmark, addToast } from "../../store/state.svelte";
  import { matchesKeybind, toggleFullscreen, DEFAULT_KEYBINDS } from "../../lib/keybinds";
  import { loadOfflineMangaChapter } from "../../lib/reader/offlineManga";
  import { isReaderControlKeyboardTarget, registerReaderCommandHandler } from "../../lib/reader/commands";
  import { registerReaderCloseGuard } from "../../lib/reader/runtime";
  import type { MangaChapterProgress } from "../../lib/reader/mangaProgress";
  import { getMangaProgressForScope } from "../../lib/reader/mangaProgressRuntime";
  import { isDetachedReaderWindow } from "../../lib/reader/detachedChannel";
  import { storedChapterPage } from "../../lib/reader/storedChapterPage";
  import { setReading } from "../../lib/discord";
  import { canResolveDiscordCover, canRunDiscordCoverImprovement } from "../../lib/discord/coverImprovementGate";
  import { isDiscordPublicImageUrl } from "../../lib/discord/coverResolver";
  import { discordCoverService, type DiscordCoverSource } from "../../lib/discord/discordCoverService";
  import { discordPublicCoverResolver } from "../../lib/discord/discordPublicCoverResolver";
  import { resolveTrackedMangaDiscordCover } from "../../lib/discord/trackerCoverResolver";
  import type { FitMode } from "../../store/state.svelte";
  import type { Manga } from "../../lib/types";
  import NocturneState from "../shared/NocturneState.svelte";
  import ReaderHud from "./ReaderHud.svelte";
  import Switch from "../ui/Switch.svelte";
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
  const PRELOAD_FORWARD_PAGES = 2;
  const PRELOAD_BACKWARD_PAGES = 1;
  const EMPTY_PAGES_RETRY_MS = 800;

  const PAGE_STYLES = ["single", "fade", "double", "longstrip"] as const;
  type PageStyle = typeof PAGE_STYLES[number];

  const pageCache = new Map<number, string[]>();
  const inflight  = new Map<number, Promise<string[]>>();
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
      : fetchSourceChapterPages({ chapterId }).then((d) => d.fetchChapterPages.pages.map(thumbUrl)));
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
            void preloadBlobUrls(urls.slice(0, 2), 0).catch(() => {});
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
      throw new Error("No pages returned for this chapter. The source may still be preparing the chapter or blocking image fetches.");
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

  let containerEl: HTMLDivElement;
  let containerWidth = $state(0);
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
  let activeSubPanel   = $state<"main" | "reading" | "display" | "behavior" | "downloads">("main");
  let inspectorTab = $state("reader");
  let chapterEndScreen = $state(false);
  let uiVisible        = $state(true);
  let pageReady        = $state(false);
  let pageGroups: number[][] = $state([]);
  let stripChapters: StripChapter[] = $state([]);
  let visibleChapterId: number | null = $state(null);
  let nextN            = $state(5);
  let dlBusy           = $state(false);
  let hideTimer:       ReturnType<typeof setTimeout> | null = null;
  let markedRead       = new Set<number>();
  let appending        = false;
  let abortCtrl:       AbortController | null = null;
  let hasNavigated     = false;
  let previousInspectorTab = "reader";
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
  let autoAppendedChapterIds = new Set<number>();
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

  const rtl         = $derived(store.settings.readingDirection === "rtl");
  const fit         = $derived((store.settings.fitMode ?? "width") as FitMode);
  const style       = $derived((store.settings.pageStyle ?? "single") as PageStyle);
  const zoom        = $derived(store.settings.readerZoom ?? 1.0);
  const autoNext    = $derived(store.settings.autoNextChapter ?? false);
  const markOnNext  = $derived(store.settings.markReadOnNext ?? true);
  const overlayBars = $derived(store.settings.overlayBars ?? false);
  const lastPage    = $derived(store.pageUrls.length);
  const effectiveWidth = $derived(containerWidth > 0 ? Math.round(containerWidth * zoom) : undefined);
  const zoomPct = $derived(Math.round(zoom * 100));

  const displayChapter = $derived(
    style === "longstrip" && visibleChapterId
      ? (store.activeChapterList.find(c => c.id === visibleChapterId) ?? store.activeChapter)
      : store.activeChapter
  );
  const currentBookmark = $derived(displayChapter ? store.bookmarks.find(b => b.chapterId === displayChapter!.id) : undefined);
  const isBookmarked = $derived(!!currentBookmark && currentBookmark.pageNumber === store.pageNumber);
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
    return {
      id: chapter.id,
      title: chapter.name,
      percent: total > 0 ? (chapter.isRead ? 100 : Math.min(100, (readPages / total) * 100)) : undefined,
      current: chapter.id === displayChapter?.id,
      read: chapter.isRead,
      detail: chapter.isDownloaded ? $_("ui_alreadyDownloaded") : undefined,
    };
  }));

  const showResumeBanner = $derived(
    resumeVisible && resumePage > 1 &&
    (style === "longstrip" ? stripResumeReady : store.pageNumber === resumePage)
  );

  const adjacent = $derived.by(() => {
    const ref = displayChapter ?? store.activeChapter;
    if (!ref || !store.activeChapterList.length) return { prev: null, next: null, remaining: [] };
    const idx = store.activeChapterList.findIndex(c => c.id === ref.id);
    return {
      prev:      idx > 0                                   ? store.activeChapterList[idx - 1] : null,
      next:      idx < store.activeChapterList.length - 1 ? store.activeChapterList[idx + 1] : null,
      remaining: store.activeChapterList.slice(idx + 1),
    };
  });

  $effect(() => {
    const tab = inspectorTab;
    if (tab !== previousInspectorTab) {
      previousInspectorTab = tab;
      activeSubPanel = "main";
    }
  });

  $effect(() => {
    const chapterId = store.activeChapter?.id ?? null;
    if (chapterId !== previousEndScreenChapterId) {
      previousEndScreenChapterId = chapterId;
      chapterEndScreen = false;
    }
    if (style === "longstrip") chapterEndScreen = false;
  });

  function selectComicChapter(id: string | number) {
    const chapter = store.activeChapterList.find((entry) => entry.id === Number(id));
    if (!chapter) return;
    chapterEndScreen = false;
    openReader(chapter, store.activeChapterList);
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
    chapterEndScreen = true;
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

  const fitLabel = $derived({ width: $_("reader_fitWidthShort"), height: $_("reader_fitHeightShort"), screen: $_("reader_fitScreenShort"), original: "1:1" }[fit]);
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

  const currentGroup = $derived(
    style === "double" && pageGroups.length
      ? (pageGroups.find(g => g.includes(store.pageNumber)) ?? [store.pageNumber])
      : [store.pageNumber]
  );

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
    const chapter = store.activeChapter;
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
    readerSessionGeneration += 1;
    abortCtrl?.abort();
    const ctrl = new AbortController();
    abortCtrl  = ctrl;
    hasNavigated     = false;
    appending        = false;
    markedRead       = new Set();
    preloadedChapterIds = new Set();
    autoAppendedChapterIds = new Set();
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
    const bookmark  = store.bookmarks.find(b => b.chapterId === id);
    const persistedResumePage = (lastPageRead: number | null | undefined) =>
      typeof lastPageRead === "number" && lastPageRead > 0 ? Math.trunc(lastPageRead) + 1 : 0;
    // A finished chapter opens from the start (re-reading, or picking it again from the list), like Mihon.
    const finished  = chapterProgress?.isRead === true || savedProgress?.isRead === true;
    const resumeTo  = Math.max(
      bookmark?.pageNumber ?? 0,
      finished ? 0 : persistedResumePage(chapterProgress?.lastPageRead),
      finished ? 0 : persistedResumePage(savedProgress?.lastPageRead),
    );
    resumePage      = resumeTo > 1 ? resumeTo : 0;
    resumeDismissed  = false;
    resumeVisible    = resumeTo > 1;
    if (resumeTo > 1) scheduleResumeDismiss();
    stripResumeReady = false;

    store.pageNumber = 1;
    // Suwayomi drops a page another device restored while it does not know the chapter's page count; Core keeps it.
    const storedPage = finished || resumeTo > 1 ? null : storedChapterPage(id);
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
      store.pageUrls = urls;
      if (resumeAt > 1) store.pageNumber = Math.min(resumeAt, urls.length || resumeAt);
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
      const targetPg = untrack(() => resumePage);
      appending        = false;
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
              target.scrollIntoView({ block: "start" });
              stripResumeReady = true;
            };
            if (target.complete && target.naturalHeight > 0) { doScroll(); }
            else { target.loading = "eager"; target.addEventListener("load", doScroll, { once: true }); }
          };
          if (resumeRafId !== null) cancelAnimationFrame(resumeRafId);
          scrollToResumePage();
          return;
        }
        containerEl.scrollTop = 0;
      });
    }
  });

  function pruneStripWindow(anchorChapterId: number | null) {
    if (style !== "longstrip" || !anchorChapterId || stripChapters.length <= (STRIP_WINDOW_RADIUS * 2 + 1)) return;
    const list = store.activeChapterList;
    const anchorIndex = list.findIndex((chapter) => chapter.id === anchorChapterId);
    if (anchorIndex < 0) return;

    const keepIds = new Set(
      list
        .slice(Math.max(0, anchorIndex - STRIP_WINDOW_RADIUS), anchorIndex + STRIP_WINDOW_RADIUS + 1)
        .map((chapter) => chapter.id),
    );

    const removed = stripChapters.filter((chunk) => !keepIds.has(chunk.chapterId));
    if (!removed.length) return;

    stripChapters = stripChapters.filter((chunk) => keepIds.has(chunk.chapterId));
    for (const chunk of removed) {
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

  $effect(() => { if (style !== "longstrip" && containerEl) containerEl.scrollTop = 0; });

  $effect(() => {
    const chId = visibleChapterId;
    if (!chId || style !== "longstrip") return;
    if (chId === store.activeChapter?.id) return;
    // Only resume if this chapter was opened directly, not auto-appended while reading
    const wasAppended = untrack(() => stripChapters.findIndex(c => c.chapterId === chId)) > 0;
    if (wasAppended) { untrack(() => { resumePage = 0; resumeVisible = false; }); return; }
    const bookmark = store.bookmarks.find(b => b.chapterId === chId);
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
    const list      = store.activeChapterList;
    const lastIdx   = list.findIndex(c => c.id === lastChunk.chapterId);
    if (lastIdx < 0 || lastIdx >= list.length - 1) return;
    const next = list[lastIdx + 1];
    if (
      !next
      || stripChapters.some(c => c.chapterId === next.id)
      || autoAppendedChapterIds.has(next.id)
    ) return;
    const generation = readerSessionGeneration;
    appending = true;
    fetchPages(next.id)
      .then(urls => {
        urls.slice(0, PRELOAD_FORWARD_PAGES).forEach(preloadImage);
        return urls;
      })
      .then(urls => {
        if (generation !== readerSessionGeneration || !autoNext) {
          appending = false;
          return;
        }
        if (stripChapters.some(c => c.chapterId === next.id)) { appending = false; return; }
        autoAppendedChapterIds.add(next.id);
        stripChapters = [...stripChapters, { chapterId: next.id, chapterName: next.name, urls }];
        pruneStripWindow(visibleChapterId ?? next.id);
        appending = false;
      })
      .catch(() => { appending = false; });
  }

  function preloadNextChapter() {
    if (!stripChapters.length) return;
    const lastChunk = stripChapters[stripChapters.length - 1];
    const list = store.activeChapterList;
    const lastIndex = list.findIndex((chapter) => chapter.id === lastChunk.chapterId);
    const next = lastIndex >= 0 ? list[lastIndex + 1] : null;
    if (!next || preloadedChapterIds.has(next.id)) return;
    const generation = readerSessionGeneration;
    preloadedChapterIds.add(next.id);
    void fetchPages(next.id)
      .then((urls) => {
        if (generation !== readerSessionGeneration) return;
        urls.slice(0, PRELOAD_FORWARD_PAGES).forEach(preloadImage);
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
    await closeReaderWebView();
    try { await flushReaderProgress(); }
    catch (saveError) { reportProgressSaveError(saveError); return; }
    closeReader();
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
      const chapter = $state.snapshot(store.activeChapter);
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
      anchor = {
        img: activeImg,
        fraction: box.height > 0 ? (lineY - box.top) / box.height : 0,
        width: scrollEl.clientWidth,
        height: scrollEl.clientHeight,
      };
      if (loading || !hasNavigated) return;
      const activePage = Number(activeImg.dataset.localPage);
      const activeChId = Number(activeImg.dataset.chapter);
      store.pageNumber = activePage;
      if (activeChId && activeChId !== visibleChapterId) visibleChapterId = activeChId;
      if (store.settings.autoMarkRead && activeChId) {
        const chunk = stripChaptersRef.find(c => c.chapterId === activeChId);
        const total = chunk ? chunk.urls.length : store.pageUrls.length;
        if (total > 0 && activePage >= total) markChapterRead(activeChId);
      }
      const atChapterEnd = scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 40;
      if (atChapterEnd) {
        const last = stripChaptersRef[stripChaptersRef.length - 1];
        if (last && store.settings.autoMarkRead) markChapterRead(last.chapterId);
        if (autoNext) appendNextChapter();
      }
      const pct = (scrollEl.scrollTop + scrollEl.clientHeight) / scrollEl.scrollHeight;
      if (pct >= 0.80) preloadNextChapter();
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
        const groups: number[][] = [[1]];
        if (offset) groups.push([2]);
        let i = offset ? 3 : 2;
        while (i <= snap.length) {
          const a = aspects[i - 1];
          if (a > 1.2 || i === snap.length) { groups.push([i++]); }
          else { groups.push(rtl ? [i + 1, i] : [i, i + 1]); i += 2; }
        }
        pageGroups = groups;
      });
      return () => { cancelled = true; };
    } else { pageGroups = []; }
  });

  $effect(() => {
    for (let i = 1; i <= PRELOAD_FORWARD_PAGES; i++) {
      const url = store.pageUrls[store.pageNumber - 1 + i];
      if (url) preloadImage(url);
    }
    for (let i = 1; i <= PRELOAD_BACKWARD_PAGES; i++) {
      const url = store.pageUrls[store.pageNumber - 1 - i];
      if (url) preloadImage(url);
    }
  });

  $effect(() => {
    if (style !== "longstrip") return;
    pruneStripWindow(visibleChapterId ?? store.activeChapter?.id ?? null);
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
          addBookmark({ mangaId, mangaTitle, thumbnailUrl: thumb, chapterId, chapterName, pageNumber: pageNum });
        }
        if (style !== "longstrip" && store.settings.autoMarkRead && atLast) markChapterRead(chapterId);
      });
    }
  });

  function markChapterRead(id: number) {
    if (markedRead.has(id)) return;
    const chapter = store.activeChapterList.find(c => c.id === id) ?? store.activeChapter;
    if (!chapter || chapter.isRead) return;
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
    progressPersister.flush(id)
      .then(async () => {
        if (store.activeManga) {
          await checkAndMarkCompleted(store.activeManga.id, store.activeChapterList);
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
      else if (adjacent.prev) openReader(adjacent.prev, store.activeChapterList);
    }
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
    hasNavigated = true;
    if (chapterEndScreen) {
      advancePastChapterEnd();
      return;
    }
    if (style === "longstrip") {
      if (adjacent.next) { maybeMarkCurrentRead(); openReader(adjacent.next, store.activeChapterList); }
      return;
    }
    if (style === "double" && pageGroups.length) { advanceGroup(true); return; }
    if (!store.pageUrls.length) return;
    if (store.pageNumber < lastPage) {
      if (style === "fade") { animateFade(() => { store.pageNumber++; }); }
      else { store.pageNumber++; }
    } else showChapterEnd();
  }

  function goBack() {
    if (loading) return;
    hasNavigated = true;
    if (chapterEndScreen) {
      chapterEndScreen = false;
      return;
    }
    if (style === "longstrip") {
      if (adjacent.prev) openReader(adjacent.prev, store.activeChapterList);
      return;
    }
    if (style === "double" && pageGroups.length) { advanceGroup(false); return; }
    if (!store.pageUrls.length) return;
    if (store.pageNumber > 1) {
      if (style === "fade") { animateFade(() => { store.pageNumber--; }); }
      else { store.pageNumber--; }
    } else if (adjacent.prev) { openReader(adjacent.prev, store.activeChapterList); }
  }

  const goNext = $derived(rtl ? goBack    : goForward);
  const goPrev = $derived(rtl ? goForward : goBack);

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
    if (style === "longstrip") {
      const chId = visibleChapterId ?? store.activeChapter?.id;
      const target = containerEl?.querySelector<HTMLImageElement>(`img[data-local-page="${page}"][data-chapter="${chId}"]`);
      target?.scrollIntoView({ block: "start" });
      return;
    }
    if (style === "double" && pageGroups.length) {
      const group = pageGroups[page - 1];
      if (group) store.pageNumber = group[0];
    } else {
      store.pageNumber = Math.max(1, Math.min(lastPage, page));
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

  function toggleBookmark() {
    const ch    = displayChapter;
    const manga = store.activeManga;
    if (!ch || !manga) return;
    if (isBookmarked) {
      removeBookmark(ch.id);
      resumeVisible = false;
    } else {
      addBookmark({ mangaId: manga.id, mangaTitle: manga.title, thumbnailUrl: manga.thumbnailUrl, chapterId: ch.id, chapterName: ch.name, pageNumber: store.pageNumber });
    }
  }

  function cycleStyle() {
    const idx = PAGE_STYLES.indexOf(style);
    updateSettings({ pageStyle: PAGE_STYLES[(idx + 1) % PAGE_STYLES.length] });
  }

  function cycleFit() {
    const opts: FitMode[] = ["width", "height", "screen", "original"];
    updateSettings({ fitMode: opts[(opts.indexOf(fit) + 1) % opts.length] });
  }

  function showUi() {
    uiVisible = true;
    if (hideTimer) clearTimeout(hideTimer);
    if (toolsOpen) return;
    hideTimer = setTimeout(() => {
      if (!toolsOpen && !pointerInsideHud) uiVisible = false;
    }, 3000);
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
      activeSubPanel = "main";
      showUi();
    }
  });

  // Ctrl + wheel zoom belongs to the HUD, which drives setZoom.
  function onWheel(e: WheelEvent) {
    if (!loading && !e.ctrlKey && !e.shiftKey && containerEl?.contains(e.target as Node)) hasNavigated = true;
  }

  function noteScrollIntent() {
    if (!loading) hasNavigated = true;
  }

  function onSliderInput(e: Event) {
    jumpToPage(Number((e.currentTarget as HTMLInputElement).value));
  }

  function onKey(e: KeyboardEvent) {
    if (isReaderControlKeyboardTarget(e.target)) return;
    const kb = store.settings.keybinds ?? DEFAULT_KEYBINDS;
    const r  = store.settings.readingDirection === "rtl";
    if (e.key === "Escape") {
      e.preventDefault();
      if (zoomOpen) { zoomOpen = false; return; }
      if (dlOpen)   { dlOpen   = false; return; }
      exitReader(); return;
    }
    if (e.ctrlKey && (e.key === "=" || e.key === "+")) { e.preventDefault(); adjustZoom(ZOOM_STEP * 2); return; }
    if (e.ctrlKey && e.key === "-")                    { e.preventDefault(); adjustZoom(-ZOOM_STEP * 2); return; }
    if (e.ctrlKey && e.key === "0")                    { e.preventDefault(); resetZoom(); return; }
    if      (matchesKeybind(e, kb.exitReader))             { e.preventDefault(); exitReader(); }
    else if (matchesKeybind(e, kb.pageRight))              { e.preventDefault(); goForward(); }
    else if (matchesKeybind(e, kb.pageLeft))               { e.preventDefault(); goBack(); }
    else if (matchesKeybind(e, kb.firstPage))              { e.preventDefault(); jumpToPage(1); }
    else if (matchesKeybind(e, kb.lastPage))               { e.preventDefault(); jumpToPage(style === "double" ? pageGroups.length : lastPage); }
    else if (matchesKeybind(e, kb.chapterRight)) {
      e.preventDefault();
      const list = store.activeChapterList;
      const idx  = list.findIndex(c => c.id === store.activeChapter?.id);
      const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
      if (next) { maybeMarkCurrentRead(); openReader(next, list); }
    }
    else if (matchesKeybind(e, kb.chapterLeft)) {
      e.preventDefault();
      const list = store.activeChapterList;
      const idx  = list.findIndex(c => c.id === store.activeChapter?.id);
      const prev = idx > 0 ? list[idx - 1] : null;
      if (prev) openReader(prev, list);
    }
    else if (matchesKeybind(e, kb.togglePageStyle))        { e.preventDefault(); cycleStyle(); }
    else if (matchesKeybind(e, kb.toggleReadingDirection)) { e.preventDefault(); updateSettings({ readingDirection: r ? "ltr" : "rtl" }); }
    else if (matchesKeybind(e, kb.toggleFullscreen))       { e.preventDefault(); toggleFullscreen().catch(console.error); }
    else if (matchesKeybind(e, kb.openSettings))           { e.preventDefault(); setSettingsOpen(true); }
    else if (matchesKeybind(e, kb.toggleBookmark))         { e.preventDefault(); toggleBookmark(); }
  }

  function handleTap(e: MouseEvent) {
    if (style === "longstrip") return;
    // measured on the page area, which gives way to docked comments
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = box.width > 0 ? (e.clientX - box.left) / box.width : 0.5;
    if (!rtl) {
      if (x > 0.6) { e.stopPropagation(); goForward(); }
      else if (x < 0.4) { e.stopPropagation(); goBack(); }
    }
    else {
      if (x < 0.4) { e.stopPropagation(); goForward(); }
      else if (x > 0.6) { e.stopPropagation(); goBack(); }
    }
  }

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

    const ro = new ResizeObserver(entries => { containerWidth = entries[0].contentRect.width; });
    ro.observe(containerEl);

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

<ReaderHud
  bind:toolsOpen={toolsOpen}
  bind:inspectorTab
  inspectorTabs={[{ id: "reader", label: $_("ui_reader") }, { id: "view", label: "View" }]}
  inspectorActionLabel={inspectorTab === "view" ? "Reset" : "All titles"}
  oninspectoraction={inspectorTab === "view" ? resetReaderViewSettings : undefined}
  readerKind="manga"
  scrollable={style === "longstrip"}
  scrollContainer={containerEl}
  actionHandlers={{ download: () => { dlOpen = true; } }}
  zoom={{ value: zoom, min: ZOOM_MIN, max: ZOOM_MAX, step: ZOOM_STEP, label: `${zoomPct}%`, set: setZoom }}
  title={store.activeManga?.title}
  chapterTitle={displayChapter?.name}
  progressLabel={loading ? "..." : `${sliderPage} / ${sliderMax}`}
  sliderValue={sliderPage}
  sliderMax={sliderMax}
  sliderPct={sliderPct}
  bookmarkPct={isBookmarked && currentBookmark ? (sliderMax > 1 ? ((currentBookmark.pageNumber - 1) / (sliderMax - 1)) * 100 : 0) : null}
  isBookmarked={isBookmarked}
  prevDisabled={loading || (chapterEndScreen ? false : style === "longstrip" ? !adjacent.prev : (store.pageNumber === 1 && !adjacent.prev))}
  nextDisabled={loading || (style === "longstrip" ? !adjacent.next : (!store.pageUrls.length || (chapterEndScreen && !adjacent.next)))}
  prevChapterLabel={adjacent.prev?.name}
  nextChapterLabel={adjacent.next?.name}
  prevChapterDisabled={loading || !adjacent.prev}
  nextChapterDisabled={loading || !adjacent.next}
  chapterItems={chapterSheetItems}
  chapterFooterLabel={`${store.activeChapterList.filter((chapter) => chapter.isRead).length} / ${store.activeChapterList.length} ${$_("ui_chapters")}`}
  onchapterselect={selectComicChapter}
  uiVisible={uiVisible}
  rtl={rtl}
  onMouseMove={(e) => { if (e.clientY < 60 || window.innerHeight - e.clientY < 60) showUi(); }}
  onclose={exitReader}
  ondetach={inDetachedWindow ? undefined : detachReader}
  onopenpage={inDetachedWindow ? undefined : openChapterPageFromMore}
  comments={commentsTarget}
  onprev={goPrev}
  onnext={goNext}
  onprevchapter={goToPreviousChapter}
  onnextchapter={goToNextChapter}
  onjump={jumpToPage}
  onbookmark={toggleBookmark}
  onHudMouseEnter={keepHudVisible}
  onHudMouseLeave={releaseHudVisibility}
>
  {#snippet settingsPopover()}
    {#if inspectorTab === "view"}
      <dl>
        <div class="rp-layer">
          <div class="rp-row">
            <span class="rp-k">Background</span>
            <div class="rp-bg" role="radiogroup" aria-label="Background">
              {#each [
                { id: "black", label: "Black" },
                { id: "gray", label: "Gray" },
                { id: "white", label: "White" },
                { id: "auto", label: "Auto" },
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
            <span class="rp-k">Filter</span>
            <div class="rp-seg" role="radiogroup" aria-label="Filter">
              {#each [
                { id: "off", label: "Off" },
                { id: "gray", label: "Gray" },
                { id: "invert", label: "Invert" },
                { id: "sepia", label: "Sepia" },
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
          <div class="rp-row">
            <span class="rp-k">Optimize contrast</span>
            <Switch checked={Boolean(store.settings.optimizeContrast)} label={$_("ui_toggleContrastOptimization")} onchange={(v) => updateSettings({ optimizeContrast: v })} />
          </div>
        </div>
        <p class="rp-note">Ctrl + wheel zooms · Shift + wheel dims</p>
        <button type="button" class="rp-all" onclick={() => { inspectorTab = "reader"; activeSubPanel = "behavior"; }}>
          All reader settings ›
        </button>
      </dl>
    {:else}
    <dl>
      {#if activeSubPanel === "main"}
        <div class="rp-modes" role="radiogroup" aria-label={$_("ui_style")}>
          <button type="button" class="rp-mode" class:on={style === "single"} onclick={() => updateSettings({ pageStyle: "single" })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="6" y="3.5" width="12" height="17" rx="1.8" /></svg>
            <span>{$_("ui_single")}</span>
          </button>
          <button type="button" class="rp-mode" class:on={style === "double"} onclick={() => updateSettings({ pageStyle: "double" })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="4.5" width="8" height="15" rx="1.5" /><rect x="13" y="4.5" width="8" height="15" rx="1.5" /></svg>
            <span>{$_("ui_double")}</span>
          </button>
          <button type="button" class="rp-mode" class:on={style === "longstrip"} onclick={() => updateSettings({ pageStyle: "longstrip" })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="8" rx="1.4" /><rect x="6.5" y="13.5" width="11" height="8" rx="1.4" /></svg>
            <span>{$_("ui_strip")}</span>
          </button>
          <button type="button" class="rp-mode" class:on={style === "fade"} onclick={() => updateSettings({ pageStyle: "fade" })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5" y="4" width="10" height="16" rx="1.5" opacity="0.45" /><rect x="9" y="4" width="10" height="16" rx="1.5" /></svg>
            <span>{$_("ui_fade")}</span>
          </button>
        </div>

        <div class="rp-layer">
          {#if style !== "longstrip"}
            <div class="rp-row">
              <span class="rp-k">{$_("ui_direction")}</span>
              <div class="rp-seg">
                <button type="button" class:on={!rtl} onclick={() => updateSettings({ readingDirection: "ltr" })}>Left to right</button>
                <button type="button" class:on={rtl} onclick={() => updateSettings({ readingDirection: "rtl" })}>Right to left</button>
              </div>
            </div>
          {/if}
          <div class="rp-row">
            <span class="rp-k">Fit</span>
            <div class="rp-seg">
              <button type="button" class:on={fit === "width"} onclick={() => updateSettings({ fitMode: "width" })}>Width</button>
              <button type="button" class:on={fit === "height"} onclick={() => updateSettings({ fitMode: "height" })}>Height</button>
              <button type="button" class:on={fit === "screen"} onclick={() => updateSettings({ fitMode: "screen" })}>Screen</button>
              <button type="button" class:on={fit === "original"} onclick={() => updateSettings({ fitMode: "original" })}>1:1</button>
            </div>
          </div>
        </div>

        <div class="rp-layer">
          {#if style === "double"}
            <div class="rp-row">
              <span class="rp-k">{$_("ui_spreadOffset")}</span>
              <Switch checked={Boolean(store.settings.offsetDoubleSpreads)} label={$_("ui_toggleOffsetSpreads")} onchange={(v) => updateSettings({ offsetDoubleSpreads: v })} />
            </div>
          {/if}
          {#if style === "longstrip"}
            <div class="rp-row">
              <span class="rp-k">{$_("ui_pageGap")}</span>
              <Switch checked={Boolean(store.settings.pageGap)} label={$_("ui_togglePageGap")} onchange={(v) => updateSettings({ pageGap: v })} />
            </div>
          {/if}
          <div class="rp-row">
            <span class="rp-k">Optimize contrast</span>
            <Switch checked={Boolean(store.settings.optimizeContrast)} label={$_("ui_toggleContrastOptimization")} onchange={(v) => updateSettings({ optimizeContrast: v })} />
          </div>
        </div>

        <button type="button" class="rp-all" onclick={() => activeSubPanel = "behavior"}>
          All reader settings ›
        </button>
      {:else if activeSubPanel === "reading"}
        <div class="popover-tts-row" role="button" tabindex="0" onclick={() => activeSubPanel = "main"} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") activeSubPanel = "main"; }}>
          <dt>{$_("ui_back_f13dfaca")}</dt>
          <dd>{$_("ui_reading")}</dd>
        </div>
        <div>
          <dt>{$_("ui_style")}</dt>
          <dd>
            <div class="popover-segmented">
              <button class="popover-segment" class:active={style === "single"} onclick={() => updateSettings({ pageStyle: "single" })}>{$_("ui_single")}</button>
              <button class="popover-segment" class:active={style === "double"} onclick={() => updateSettings({ pageStyle: "double" })}>{$_("ui_double")}</button>
              <button class="popover-segment" class:active={style === "longstrip"} onclick={() => updateSettings({ pageStyle: "longstrip" })}>{$_("ui_strip")}</button>
              <button class="popover-segment" class:active={style === "fade"} onclick={() => updateSettings({ pageStyle: "fade" })}>{$_("ui_fade")}</button>
            </div>
          </dd>
        </div>
        <div>
          <dt>{$_("ui_direction")}</dt>
          <dd>
            <div class="popover-segmented">
              <button class="popover-segment" class:active={!rtl} onclick={() => updateSettings({ readingDirection: "ltr" })} title={$_("settings_reader_leftToRight")}>{$_("settings_reader_ltrShort")}</button>
              <button class="popover-segment" class:active={rtl} onclick={() => updateSettings({ readingDirection: "rtl" })} title={$_("settings_reader_rightToLeft")}>{$_("settings_reader_rtlShort")}</button>
            </div>
          </dd>
        </div>
      {:else if activeSubPanel === "display"}
        <div class="popover-tts-row" role="button" tabindex="0" onclick={() => activeSubPanel = "main"} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") activeSubPanel = "main"; }}>
          <dt>{$_("ui_back_f13dfaca")}</dt>
          <dd>{$_("library_display_title")}</dd>
        </div>
        <div>
          <dt>{$_("ui_fitMode")}</dt>
          <dd>
            <button class="popover-btn" onclick={cycleFit}>{fitLabel}</button>
          </dd>
        </div>
        <div>
          <dt>{$_("ui_zoom")}</dt>
          <dd>
            <div class="popover-stepper">
              <button class="popover-step-btn" onclick={() => adjustZoom(-ZOOM_STEP)} disabled={zoom <= ZOOM_MIN}>-</button>
              <span class="popover-step-val">{zoomPct}%</span>
              <button class="popover-step-btn" onclick={() => adjustZoom(ZOOM_STEP)} disabled={zoom >= ZOOM_MAX}>+</button>
            </div>
          </dd>
        </div>
        <div>
          <dt>{$_("ui_contrast")}</dt>
          <dd>
            <button class="popover-toggle" type="button" aria-label={$_("ui_toggleContrastOptimization")} title={$_("ui_toggleContrastOptimization")} class:active={store.settings.optimizeContrast} onclick={() => updateSettings({ optimizeContrast: !store.settings.optimizeContrast })}></button>
          </dd>
        </div>
        {#if style === "double"}
          <div>
            <dt>{$_("ui_spreadOffset")}</dt>
            <dd>
              <button class="popover-toggle" type="button" aria-label={$_("ui_toggleOffsetSpreads")} title={$_("ui_toggleOffsetSpreads")} class:active={store.settings.offsetDoubleSpreads} onclick={() => updateSettings({ offsetDoubleSpreads: !store.settings.offsetDoubleSpreads })}></button>
            </dd>
          </div>
        {/if}
        {#if style === "longstrip"}
          <div>
            <dt>{$_("ui_pageGap")}</dt>
            <dd>
              <button class="popover-toggle" type="button" aria-label={$_("ui_togglePageGap")} title={$_("ui_togglePageGap")} class:active={store.settings.pageGap} onclick={() => updateSettings({ pageGap: !store.settings.pageGap })}></button>
            </dd>
          </div>
        {/if}
      {:else if activeSubPanel === "behavior"}
        <div class="popover-tts-row" role="button" tabindex="0" onclick={() => activeSubPanel = "main"} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") activeSubPanel = "main"; }}>
          <dt>{$_("ui_back_f13dfaca")}</dt>
          <dd>{$_("ui_behavior")}</dd>
        </div>
        <div>
          <dt>{$_("ui_preloadPages")}</dt>
          <dd>
            <div class="popover-stepper">
              <button class="popover-step-btn" onclick={() => updateSettings({ preloadPages: Math.max(0, (store.settings.preloadPages ?? 2) - 1) })} disabled={(store.settings.preloadPages ?? 2) <= 0}>-</button>
              <span class="popover-step-val">{store.settings.preloadPages ?? 2}</span>
              <button class="popover-step-btn" onclick={() => updateSettings({ preloadPages: Math.min(10, (store.settings.preloadPages ?? 2) + 1) })} disabled={(store.settings.preloadPages ?? 2) >= 10}>+</button>
            </div>
          </dd>
        </div>
      {:else if activeSubPanel === "downloads"}
        <div class="popover-tts-row" role="button" tabindex="0" onclick={() => activeSubPanel = "main"} onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") activeSubPanel = "main"; }}>
          <dt>{$_("ui_back_f13dfaca")}</dt>
          <dd>{$_("downloads_eyebrow")}</dd>
        </div>
        <div>
          <dt>{$_("ui_manager")}</dt>
          <dd>
            <button class="popover-btn" onclick={() => dlOpen = true}>{$_("ui_openManager")}</button>
          </dd>
        </div>
      {:else if false}
      <div>
        <dt>{$_("library_display_layout")}</dt>
        <dd>
          <div class="popover-segmented">
            <button class="popover-segment" class:active={style === "single"} onclick={() => updateSettings({ pageStyle: "single" })}>{$_("ui_single")}</button>
            <button class="popover-segment" class:active={style === "double"} onclick={() => updateSettings({ pageStyle: "double" })}>{$_("ui_double")}</button>
            <button class="popover-segment" class:active={style === "longstrip"} onclick={() => updateSettings({ pageStyle: "longstrip" })}>{$_("ui_strip")}</button>
            <button class="popover-segment" class:active={style === "fade"} onclick={() => updateSettings({ pageStyle: "fade" })}>{$_("ui_fade")}</button>
          </div>
        </dd>
      </div>
      <div>
        <dt>{$_("ui_fitMode")}</dt>
        <dd>
          <button class="popover-btn" onclick={cycleFit}>{fitLabel}</button>
        </dd>
      </div>
      <div>
        <dt>{$_("ui_zoom")}</dt>
        <dd>
          <div class="popover-stepper">
            <button class="popover-step-btn" onclick={() => adjustZoom(-ZOOM_STEP)} disabled={zoom <= ZOOM_MIN}>−</button>
            <span class="popover-step-val">{Math.round(zoom * 100)}%</span>
            <button class="popover-step-btn" onclick={() => adjustZoom(ZOOM_STEP)} disabled={zoom >= ZOOM_MAX}>+</button>
          </div>
        </dd>
      </div>
      <div>
        <dt>{$_("ui_direction")}</dt>
        <dd>
          <div class="popover-segmented">
            <button class="popover-segment" class:active={!rtl} onclick={() => updateSettings({ readingDirection: "ltr" })} title={$_("settings_reader_leftToRight")}>{$_("settings_reader_ltrShort")}</button>
            <button class="popover-segment" class:active={rtl} onclick={() => updateSettings({ readingDirection: "rtl" })} title={$_("settings_reader_rightToLeft")}>{$_("settings_reader_rtlShort")}</button>
          </div>
        </dd>
      </div>
      <div>
        <dt>{$_("ui_contrast")}</dt>
        <dd>
          <button class="popover-toggle" type="button" aria-label={$_("ui_toggleContrastOptimization")} title={$_("ui_toggleContrastOptimization")} class:active={store.settings.optimizeContrast} onclick={() => updateSettings({ optimizeContrast: !store.settings.optimizeContrast })}></button>
        </dd>
      </div>
      {#if style === "double"}
        <div>
          <dt>{$_("ui_offsetSpreads")}</dt>
          <dd>
            <button class="popover-toggle" type="button" aria-label={$_("ui_toggleOffsetSpreads")} title={$_("ui_toggleOffsetSpreads")} class:active={store.settings.offsetDoubleSpreads} onclick={() => updateSettings({ offsetDoubleSpreads: !store.settings.offsetDoubleSpreads })}></button>
          </dd>
        </div>
      {/if}
      {#if style === "longstrip"}
        <div>
          <dt>{$_("ui_pageGap")}</dt>
          <dd>
            <button class="popover-toggle" type="button" aria-label={$_("ui_togglePageGap")} title={$_("ui_togglePageGap")} class:active={store.settings.pageGap} onclick={() => updateSettings({ pageGap: !store.settings.pageGap })}></button>
          </dd>
        </div>
      {/if}
      <div>
        <dt>{$_("ui_preloadPages")}</dt>
        <dd>
          <div class="popover-stepper">
            <button class="popover-step-btn" onclick={() => updateSettings({ preloadPages: Math.max(0, (store.settings.preloadPages ?? 2) - 1) })} disabled={(store.settings.preloadPages ?? 2) <= 0}>−</button>
            <span class="popover-step-val">{store.settings.preloadPages ?? 2}</span>
            <button class="popover-step-btn" onclick={() => updateSettings({ preloadPages: Math.min(10, (store.settings.preloadPages ?? 2) + 1) })} disabled={(store.settings.preloadPages ?? 2) >= 10}>+</button>
          </div>
        </dd>
      </div>
      <div>
        <dt>{$_("downloads_eyebrow")}</dt>
        <dd>
          <button class="popover-btn" onclick={() => dlOpen = true}>{$_("ui_openManager")}</button>
        </dd>
      </div>
      {/if}
    </dl>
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
    data-reader-bg={readerBackground}
    data-reader-filter={readerColorFilter}
    style={effectiveWidth != null ? `--effective-width:${effectiveWidth}px` : ""}
    role="presentation"
    tabindex="-1"
    onclick={handleTap}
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
              icon: "plug",
              onClick: toggleReaderWebView,
            },
            {
              label: $_("ui_openInBrowser"),
              kind: "secondary",
              icon: "info",
              onClick: openExternalWebView,
            },
          ] : [
            { label: $_("reader_retryChapter"), kind: "primary", icon: "retry", onClick: () => void retryChapter() },
            ...(canOpenWebView ? [{ label: $_("ui_tryWebView"), kind: "secondary" as const, icon: "plug" as const, onClick: toggleReaderWebView }] : []),
          ]}
        />
      </div>
    {/if}

    {#if chapterEndScreen}
      <section class="chapter-end-screen" aria-label="Chapter complete">
        <div class="chapter-end-content">
          <BookOpen size={24} weight="light" aria-hidden="true" />
          <p class="chapter-end-kicker">{$_("reader_chapterFallback")}</p>
          <h2>Chapter complete</h2>
          <p class="chapter-end-copy">
            {#if adjacent.next}
              Next up: {adjacent.next.name}
            {:else}
              You have reached the end of the available chapters.
            {/if}
          </p>
          {#if adjacent.next}
            <button class="reader-end-action" onclick={advancePastChapterEnd}>
              <span>Next chapter</span>
              <CaretRight size={16} weight="regular" />
            </button>
          {:else}
            <button class="reader-end-action" onclick={advancePastChapterEnd}>{$_("ui_back")}</button>
          {/if}
          <button class="reader-end-secondary" onclick={() => chapterEndScreen = false}>{$_("ui_previous")}</button>
        </div>
      </section>
    {:else if style === "longstrip"}
      {#each stripToRender as chunk, chunkIndex}
        {#if chunkIndex > 0}
          <div class="strip-chapter-seam" aria-label={chunk.chapterName}>
            <span>{chunk.chapterName}</span>
          </div>
        {/if}
        {#each chunk.urls as url, i}
          <img
            use:resolvedImage={url}
            alt="{chunk.chapterName} – Page {i + 1}"
            data-local-page={i + 1}
            data-chapter={chunk.chapterId}
            data-total={chunk.urls.length}
            class="{imgCls}{store.settings.pageGap ? ' strip-gap' : ''}"
            loading={i < 5 ? "eager" : "lazy"}
            decoding="async"
          />
        {/each}
      {/each}
      <div style="height:1px;flex-shrink:0"></div>

    {:else if style === "fade" && pageReady}
      <img
        use:resolvedImage={store.pageUrls[store.pageNumber - 1]}
        alt="Page {store.pageNumber}"
        class={imgCls}
        decoding="async"
        style="opacity: {fadingOut ? 'var(--component-reader-core-fade-hidden-opacity)' : 'var(--component-reader-core-fade-visible-opacity)'}; transition: opacity var(--component-reader-core-fade-transition);"
      />

    {:else if style === "double" && pageReady}
      {#if pageGroups.length}
        <div class="double-wrap">
          {#each currentGroup as pg, i}
            <img
              use:resolvedImage={store.pageUrls[pg - 1]}
              alt="Page {pg}"
              class="{imgCls} page-half {i === 0 ? 'gap-left' : 'gap-right'}"
              decoding="async"
            />
          {/each}
        </div>
      {:else}
        <div class="center-overlay"><CircleNotch size={20} weight="light" class="anim-spin" style="color:var(--text-faint)" /></div>
      {/if}

    {:else if pageReady}
      <img use:resolvedImage={store.pageUrls[store.pageNumber - 1]} alt="Page {store.pageNumber}" class={imgCls} decoding="async" />
    {/if}
  </div>

  {#if dlOpen && store.activeChapter}
    {@const queueable = adjacent.remaining.filter(c => !c.isDownloaded)}
    <div class="dl-backdrop" role="presentation" data-reader-dialog onclick={() => dlOpen = false}>
      <div class="dl-modal" role="presentation" onclick={(e) => e.stopPropagation()}>
        <p class="dl-title">{$_("detail_actions_download")}</p>
        <button class="dl-option" disabled={dlBusy || !!store.activeChapter.isDownloaded}
          onclick={() => runDl(() => gql(ENQUEUE_DOWNLOAD, { chapterId: store.activeChapter!.id }))}>
          {$_("ui_thisChapter")}
          <span class="dl-sub">{store.activeChapter.isDownloaded ? $_("ui_alreadyDownloaded") : store.activeChapter.name}</span>
        </button>
        <div class="dl-row">
          <button class="dl-option" disabled={dlBusy || queueable.length === 0}
            onclick={() => runDl(() => gql(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds: queueable.slice(0, nextN).map(c => c.id) }))}>
            {$_("ui_nextChapters")}
            <span class="dl-sub">{Math.min(nextN, queueable.length)} {$_("ui_notYetDownloaded")}</span>
          </button>
          <div class="dl-stepper" role="presentation" onclick={(e) => e.stopPropagation()}>
            <button class="dl-step-btn" onclick={() => nextN = Math.max(1, nextN - 1)} disabled={nextN <= 1}>−</button>
            <span class="dl-step-val">{nextN}</span>
            <button class="dl-step-btn" onclick={() => nextN = Math.min(queueable.length || 1, nextN + 1)} disabled={nextN >= queueable.length}>+</button>
          </div>
        </div>
        <button class="dl-option" disabled={dlBusy || queueable.length === 0}
          onclick={() => runDl(() => gql(ENQUEUE_CHAPTERS_DOWNLOAD, { chapterIds: queueable.map(c => c.id) }))}>
          {$_("ui_allRemaining")}
          <span class="dl-sub">{queueable.length} {$_("ui_notYetDownloaded")}</span>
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
  .viewer[data-reader-bg="gray"] { background: var(--ep-reader-bg-gray); }
  .viewer[data-reader-bg="white"] { background: var(--ep-reader-bg-white); }
  .viewer[data-reader-bg="auto"] { background: var(--ep-bg-base); }
  .viewer[data-reader-filter="gray"] .img { filter: grayscale(1); }
  .viewer[data-reader-filter="invert"] .img { filter: invert(1); }
  .viewer[data-reader-filter="sepia"] .img { filter: sepia(0.65); }
  .viewer.strip { justify-content: flex-start; padding: 0; }
  .viewer:focus { outline: none; }

  .img { display: block; user-select: none; image-rendering: auto; }
  .img.optimize-contrast { image-rendering: -webkit-optimize-contrast; }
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

  .double-wrap { display: flex; align-items: flex-start; justify-content: center; max-width: calc(var(--effective-width, 100%) * 2); width: 100%; }
  .page-half { flex: 1; min-width: 0; object-fit: contain; }
  .gap-left  { margin-right: 2px; }
  .gap-right { margin-left: 2px; }

  .center-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }

  .resume-banner { position: fixed; top: var(--component-reader-core-resume-top); left: 50%; display: flex; align-items: center; gap: var(--sp-2); background: var(--component-reader-core-resume-bg); border: var(--component-reader-core-resume-border); border-radius: var(--component-reader-core-resume-radius); padding: var(--component-reader-core-resume-padding); font-family: var(--component-reader-core-action-font); font-size: var(--component-reader-core-resume-font-size); font-weight: var(--component-reader-core-resume-font-weight); color: var(--component-reader-core-resume-fg); z-index: var(--component-reader-core-resume-z-index); box-shadow: var(--component-reader-core-resume-shadow); backdrop-filter: var(--component-reader-core-resume-blur); animation: bannerIn var(--component-reader-core-resume-in-animation); white-space: nowrap; cursor: pointer; }
  .resume-banner.fading { animation: bannerOut var(--component-reader-core-resume-out-animation); }
  @keyframes bannerIn  { from { opacity: var(--component-reader-core-fade-hidden-opacity); transform: var(--component-reader-core-banner-in-from-transform); } to { opacity: var(--component-reader-core-fade-visible-opacity); transform: var(--component-reader-core-banner-in-to-transform); } }
  @keyframes bannerOut { from { opacity: var(--component-reader-core-fade-visible-opacity); transform: var(--component-reader-core-banner-out-from-transform); } to { opacity: var(--component-reader-core-fade-hidden-opacity); transform: var(--component-reader-core-banner-out-to-transform); } }
  .resume-jump { font-family: var(--component-reader-core-action-font); font-size: var(--component-reader-core-action-font-size); font-weight: var(--component-reader-core-action-font-weight); letter-spacing: var(--component-reader-core-action-letter-spacing); color: var(--component-reader-core-action-fg); background: var(--component-reader-core-action-bg); border: var(--component-reader-core-action-border); border-radius: var(--component-reader-core-action-radius); padding: var(--component-reader-core-resume-jump-padding); cursor: pointer; transition: var(--component-reader-core-resume-jump-transition); }
  .resume-jump:hover { background: var(--component-reader-core-action-hover-bg); border-color: var(--component-reader-core-action-hover-border); transform: var(--component-reader-core-action-hover-transform); }

  .dl-backdrop { position: fixed; inset: 0; z-index: var(--component-reader-core-download-z-index); display: flex; align-items: flex-start; justify-content: flex-end; padding: var(--component-reader-core-download-backdrop-padding); }
  .dl-modal {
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
    font-size: var(--component-reader-core-action-font-size);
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
  .dl-sub { font-size: var(--component-reader-core-download-sub-font-size); color: var(--component-reader-core-download-sub-fg); letter-spacing: var(--component-reader-core-download-sub-letter-spacing); }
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

  .chapter-end-screen {
    display: grid;
    flex: 1;
    place-items: center;
    min-height: 100%;
    padding: var(--sp-6) var(--sp-5);
    background: var(--component-reader-bg-layer);
    color: var(--component-reader-fg);
    text-align: center;
  }

  .chapter-end-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
    width: min(100%, 26rem);
  }

  .chapter-end-content :global(svg) {
    color: var(--component-reader-core-download-title-fg);
  }

  .chapter-end-kicker {
    margin: 0;
    color: var(--component-reader-core-download-sub-fg);
    font-size: var(--component-reader-core-download-sub-font-size);
    letter-spacing: var(--component-reader-core-download-sub-letter-spacing);
    text-transform: uppercase;
  }

  .chapter-end-content h2 {
    margin: 0;
    font-size: clamp(1.25rem, 3vw, 1.75rem);
    font-weight: 500;
    line-height: 1.2;
  }

  .chapter-end-copy {
    margin: 0;
    color: var(--component-reader-core-download-sub-fg);
  }

  .reader-end-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--component-reader-core-action-gap);
    min-height: var(--component-reader-core-action-min-height);
    margin-top: var(--sp-2);
    padding: var(--component-reader-core-action-padding);
    border: var(--component-reader-core-action-border);
    border-radius: var(--component-reader-core-action-radius);
    background: var(--component-reader-core-action-bg);
    color: var(--component-reader-core-action-fg);
    font: var(--component-reader-core-action-font-weight) var(--component-reader-core-action-font-size) var(--component-reader-core-action-font);
    letter-spacing: var(--component-reader-core-action-letter-spacing);
    cursor: pointer;
    transition: var(--component-reader-core-action-transition);
  }

  .reader-end-action:hover {
    border: var(--component-reader-core-action-hover-border);
    background: var(--component-reader-core-action-hover-bg);
    transform: var(--component-reader-core-action-hover-transform);
  }

  .reader-end-secondary {
    min-height: var(--component-reader-core-action-min-height);
    padding: var(--component-reader-core-action-padding);
    border: var(--component-reader-core-action-subtle-border);
    border-radius: var(--component-reader-core-action-radius);
    background: var(--component-reader-core-action-subtle-bg);
    color: var(--component-reader-core-action-subtle-fg);
    font: inherit;
    cursor: pointer;
  }

  .reader-end-secondary:hover {
    border: var(--component-reader-core-action-subtle-hover-border);
    color: var(--component-reader-core-action-subtle-hover-fg);
  }

  .strip-chapter-seam {
    align-self: stretch;
    display: flex;
    align-items: center;
    min-height: var(--sp-8);
    margin: var(--sp-4) var(--sp-5) var(--sp-3);
    padding-top: var(--sp-3);
    border-top: var(--component-reader-core-download-title-border);
    color: var(--component-reader-core-download-sub-fg);
    font-size: var(--component-reader-core-download-sub-font-size);
    letter-spacing: var(--component-reader-core-download-sub-letter-spacing);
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
    display: grid !important;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    width: 100%;
    padding: 0 !important;
    border: 0 !important;
  }

  .rp-mode {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 62px;
    padding: 0 4px;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    cursor: default;
    transition: background-color 140ms var(--ep-ease-out), color 140ms var(--ep-ease-out);
  }

  .rp-mode:hover {
    background: var(--ep-hover);
    color: var(--ep-ink-2);
  }

  .rp-mode.on {
    background: var(--ep-accent-soft);
    color: var(--ep-ink-1);
  }

  .rp-mode.on svg {
    color: var(--ep-accent);
  }

  .rp-mode svg {
    width: 24px;
    height: 24px;
  }

  .rp-layer {
    display: flex !important;
    flex-direction: column !important;
    align-items: stretch !important;
    gap: 4px;
    width: 100%;
    margin-top: 22px;
    padding: 0 !important;
    border: 0 !important;
  }

  .rp-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    min-height: 36px;
  }

  .rp-k {
    font-size: 13px;
    line-height: 18px;
    color: var(--ep-ink-2);
    white-space: nowrap;
  }

  .rp-seg {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    flex: none;
  }

  .rp-seg button {
    position: relative;
    padding: 2px 0 6px;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: default;
    transition: color 140ms var(--ep-ease-out);
  }

  .rp-seg button:hover {
    color: var(--ep-ink-2);
  }

  .rp-seg button.on {
    color: var(--ep-ink-1);
  }

  .rp-seg button.on::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 0;
    width: 14px;
    height: 2px;
    transform: translateX(-50%);
    border-radius: var(--ep-radius-sm);
    background: var(--ep-accent);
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
    cursor: default;
  }

  .rp-bg-dot--black { background: var(--ep-reader-bg-black); }
  .rp-bg-dot--gray { background: var(--ep-reader-bg-gray); }
  .rp-bg-dot--white { background: var(--ep-reader-bg-white); }
  .rp-bg-dot--auto { background: var(--ep-reader-bg-auto); }

  .rp-bg-dot.on {
    box-shadow: var(--ep-reader-dot-ring);
  }

  .rp-note {
    margin: 14px 0 0;
    padding: 0;
    border: 0;
    font-size: 11.5px;
    line-height: 16px;
    color: var(--ep-ink-3);
  }

  .rp-all {
    display: inline-flex;
    align-items: center;
    margin-top: 18px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    cursor: default;
    transition: color 140ms var(--ep-ease-out);
  }

  .rp-all:hover {
    color: var(--ep-ink-1);
  }
</style>
