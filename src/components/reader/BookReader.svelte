<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import { PDF_FIT_LABEL_KEYS, chapterMinutesLeft, readerValueLabel } from "../../lib/reader/readerLabels";
  import { PROSE_READER_SETTING_KEYS } from "../../lib/reader/readerSettingsScope";
  import ProsePanel from "./ProsePanel.svelte";
  import ReaderPanelSlider from "./ReaderPanelSlider.svelte";
  import AutoScrollControls from "./AutoScrollControls.svelte";
  import Switch from "../ui/Switch.svelte";
  import { nightLook } from "../../lib/reader/novelCustomization";
  import { setRuntimeSettingsTab, setSettingsOpen as showSettings } from "../../store/state.svelte";
  import { readerChromeSettings } from "../../lib/reader/readerChrome";
  import { panelPatch } from "../../lib/reader/prosePanel";
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import {
    ArrowLeft,
    ArrowRight,
    Bookmark,
    BookOpen,
    CircleNotch,
    MagnifyingGlass,
    MagnifyingGlassMinus,
    MagnifyingGlassPlus,
    SlidersHorizontal,
    X,
  } from "phosphor-svelte";
  import {
    configurePdfJsWorker,
    createPdfDocumentInit,
    resolvePdfSectionLabel,
  } from "../../lib/books/pdf";
  import {
    extractReflowedPage,
    getReflowElementKey,
    pruneReflowedPages,
    type ReflowedPage,
  } from "../../lib/books/pdfReflow";
  import {
    classifyBookRuntimeFailure,
    probeBookRuntimeSource,
    resolveBookRuntimeSource,
    type BookRuntimeProbeEvidence,
    type BookRuntimeRequestKind,
    type BookRuntimeStage,
  } from "../../lib/books/runtime";
  import {
    findBookSectionIndex,
    getBookSectionsSummary,
    resolveBookSectionHrefFromProgress,
    resolveBookSectionLabel,
    resolveBookSectionProgress,
  } from "../../lib/books/summary";
  import { parseReadiumLocator, resolveBookResumeTarget, resolveEpubDisplayTarget, resolveFurthestEpubPercent } from "../../lib/books/progress";
  import { hasBookLocalAsset } from "../../lib/books/availability";
  import { mediaAuditEnabled, traceMediaAudit } from "../../lib/mediaAudit";
  import type { BookBookmarkEntry, BookEntry, BookProgress, BookSectionSummaryItem } from "../../lib/books/types";
  import { peekPersistedBookEntry, peekPersistedBookProgress } from "../../lib/books/libraryState";
  import {
    addBookBookmark,
    addToast,
    closeBookReader,
    flushBookLibraryPersistence,
    removeBookBookmark,
    setBookProgress,
    store,
    updateSettings,
  } from "../../store/state.svelte";
  import type { PdfFitMode } from "../../store/state.svelte";
  import { getServerAuthHeader, getServerUrl } from "../../lib/client";
  import { requiresAuthenticatedMediaFetch } from "../../lib/imageCache";
  import NocturneState from "../shared/NocturneState.svelte";
  import ReaderHud from "./ReaderHud.svelte";
  import type { ReaderChapterItem } from "./ReaderChapterSheet.svelte";
  import { isDetachedReaderWindow } from "../../lib/reader/detachedChannel";
  import { settleReaderOperation } from "../../lib/reader/closeOperation";
  import { createDomTtsTextProvider, createTtsController, pagedScrollPosition } from "../../lib/reader/tts";
  import { captureScrollAnchor, restoreScrollAnchor, type ScrollAnchor } from "../../lib/reader/scrollAnchor";
  import { clampReaderPage, registerReaderCloseGuard, selectDominantReaderPage, type VisibleReaderPage } from "../../lib/reader/runtime";
  import { resolveReaderRuntimeSettings } from "../../lib/reader/readerRuntimeSettings";
  import { bindReaderScreenWakeLock } from "../../lib/reader/readerScreenWakeLock";
  import {
    groupPdfPageNumbers,
    resolveAdjacentPdfPage,
    resolveBookReaderSettings,
    resolvePdfFitScale,
    resolvePdfProgressPage,
    type PdfFlowMode,
    resolvePdfSpreadStartPage,
  } from "../../lib/reader/bookReaderSettings";
  import { resolveBookReaderLook } from "../../lib/reader/novelReaderSettings";
  import { setGenericReading, setTtsPresence } from "../../lib/discord";
  import { canResolveDiscordCover, canRunDiscordCoverImprovement } from "../../lib/discord/coverImprovementGate";
  import { isDiscordPublicImageUrl } from "../../lib/discord/coverResolver";
  import { discordCoverService, type DiscordCoverSource } from "../../lib/discord/discordCoverService";
  import { discordPublicCoverResolver } from "../../lib/discord/discordPublicCoverResolver";
  import { createOpenLibraryBookDiscordTrackerKey, resolveOpenLibraryBookDiscordCover } from "../../lib/discord/openLibraryCoverResolver";
  import { createHardcoverBookDiscordTrackerKey, resolveHardcoverBookDiscordCover } from "../../lib/discord/trackerCoverResolver";
  import { matchesKeybind, toggleFullscreen, DEFAULT_KEYBINDS } from "../../lib/keybinds";
  import { isReaderControlKeyboardTarget, registerReaderCommandHandler } from "../../lib/reader/commands";
  import TtsControls from "./TtsControls.svelte";
  import {
    resolveProseReaderPalette,
  } from "../../lib/reader/prosePalette";

  const ZOOM_STEP = 0.1;
  const ZOOM_MIN = 0.5;
  const ZOOM_MAX = 4;

  const bookReaderSettings = $derived(resolveBookReaderSettings(store.settings));
  const bookLook = $derived(resolveBookReaderLook(store.settings));
  const bookTextSettings = $derived(bookReaderSettings.text);
  const pdfFlowMode = $derived(bookReaderSettings.pdfFlowMode);
  const pdfTwoPages = $derived(bookReaderSettings.pdfTwoPages);
  const keepAwake = $derived(resolveReaderRuntimeSettings(store.settings).keepAwake);
  $effect(() => bindReaderScreenWakeLock(keepAwake));
  const MAX_PDF_CANVAS_PIXELS = 16_000_000;
  let epubFactoryPromise: Promise<typeof import("epubjs").default> | null = null;
  let pdfJsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

  function loadEpubFactory() {
    epubFactoryPromise ??= import("epubjs").then((module) => module.default);
    return epubFactoryPromise;
  }

  async function loadPdfJs() {
    const pdfjsLib = await (pdfJsPromise ??= import("pdfjs-dist"));
    configurePdfJsWorker(pdfjsLib);
    return pdfjsLib;
  }

  const activeBook = $derived(
    store.activeBookReaderId
      ? store.books.find((book) => book.id === store.activeBookReaderId)
        ?? peekPersistedBookEntry(store.activeBookReaderId)
      : null,
  );
  const furthestProgress = $derived(
    activeBook
      ? store.bookProgress.find((progress) => progress.bookId === activeBook.id)
        ?? peekPersistedBookProgress(activeBook.id)
      : null,
  );
  // An earlier chapter can be open while the book keeps the furthest place reached.
  const activeProgress = $derived(
    activeBook && store.bookReaderPlace?.bookId === activeBook.id ? store.bookReaderPlace : furthestProgress,
  );
  const booksLibraryReady = $derived(store.booksLibraryHydrated);
  const waitingForBookHydration = $derived(
    !!store.activeBookReaderId && !activeBook && !booksLibraryReady,
  );
  const currentBookmark = $derived(
    activeBook ? store.bookBookmarks.find((bookmark) => bookmark.bookId === activeBook.id) ?? null : null,
  );
  const isBookmarked = $derived(!!currentBookmark);
  const zoom = $derived(store.settings.bookReaderZoom ?? 1);
  const zoomPct = $derived(Math.round(zoom * 100));
  const proseTheme = $derived(bookTextSettings.theme);
  const proseFontSize = $derived(bookTextSettings.fontSize);
  const proseLineHeight = $derived(bookTextSettings.lineHeight);
  const proseParagraphSpacing = $derived(bookTextSettings.paragraphSpacing);
  const proseContentWidth = $derived(bookTextSettings.contentWidth);
  const proseFontFamily = $derived(bookTextSettings.fontFamily);
  const proseTextAlign = $derived(bookTextSettings.textAlign);
  const pdfFitMode = $derived(bookReaderSettings.pdfFitMode);
  const pdfDarkMode = $derived(store.settings.pdfDarkMode ?? false);
  const pdfReflowMode = $derived(store.settings.pdfReflowMode ?? false);
  const pdfReflowCleanBackgrounds = $derived(store.settings.pdfReflowCleanBackgrounds ?? true);
  const pdfReflowIllustrationScale = $derived(store.settings.pdfReflowIllustrationScale ?? 1);
  const reflowPageNumbers = $derived.by(() => {
    const loaded = reflowedPages.map((entry) => entry.pageNumber);
    const loading = Array.from(reflowLoadingPages);
    return Array.from(new Set([...loaded, ...loading])).sort((left, right) => left - right);
  });
  const prosePalette = $derived.by(() => {
    return resolveProseReaderPalette(
      proseTheme,
      bookTextSettings.textColor,
      bookTextSettings.backgroundColor,
    );
  });
  const pdfSections = $derived(
    activeBook?.subtype === "pdf" ? getBookSectionsSummary(activeBook) : [],
  );
  const epubSections = $derived(
    activeBook?.subtype === "epub" ? getBookSectionsSummary(activeBook) : [],
  );

  let hostEl: HTMLDivElement | null = $state(null);
  let canvasEl: HTMLCanvasElement | null = $state(null);
  let canvasSecondaryEl: HTMLCanvasElement | null = $state(null);
  let loading = $state(false);
  let error: string | null = $state(null);
  let uiVisible = $state(true);
  let zoomOpen = $state(false);
  let toolsOpen = $state(false);
  let inspectorTab = $state("text");
  let autoScrolling = $state(false);
  const tts = createTtsController();
  let ttsStateVersion = $state(0);
  let spokenDocument: Document | null = null;
  let continueAtHref: string | null = null;
  tts.onFinish(() => {
    if (loading || !currentRendition || !epubNextHref) return;
    const target = epubNextHref;
    const rendition = currentRendition;
    continueAtHref = target;
    epubAwaitingMovement = false;
    void rendition.display(target).catch(() => {
      if (rendition === currentRendition && continueAtHref === target) continueAtHref = null;
    });
  });
  /** In page flow the paragraph's page comes up whole; centering it would leave the column between two pages. */
  function showEpubParagraph(node: HTMLElement) {
    const container = hostEl?.querySelector<HTMLElement>(".epub-container");
    const frame = node.ownerDocument.defaultView?.frameElement;
    if (store.settings.bookReaderFlow !== "paginated" || !container || !frame) {
      node.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    // A pixel in, so rounding never picks the page before.
    const offset = container.scrollLeft + frame.getBoundingClientRect().left - container.getBoundingClientRect().left
      + node.getBoundingClientRect().left + 1;
    container.scrollLeft = pagedScrollPosition(offset, container.clientWidth);
  }

  let lastDiscordTtsPlaying = false;
  let lastDiscordBookId: string | null = null;
  let lastDiscordPrivacySignature: string | null = null;
  let hardcoverStateVersion = $state(0);
  let discordCoverBookId: string | null = null;
  let discordCoverLookupKey: string | null = null;
  let discordCoverLookupVersion = 0;
  let discordPublicCoverUrl: string | null = null;
  let pageNumber = $state(1);
  const REFLOWED_PAGE_RETAIN_RADIUS = 8;

  $effect(() => {
    const unsubscribe = tts.subscribe(() => {
      ttsStateVersion += 1;
      if (spokenDocument?.body && spokenDocument.body.dataset.mark !== tts.state.mark) {
        spokenDocument.body.dataset.mark = tts.state.mark;
      }
    });
    return unsubscribe;
  });

  $effect(() => {
    const handleHardcoverStateChanged = () => {
      hardcoverStateVersion += 1;
    };
    globalThis.addEventListener?.("epigraph-hardcover-state-changed", handleHardcoverStateChanged);
    return () => {
      globalThis.removeEventListener?.("epigraph-hardcover-state-changed", handleHardcoverStateChanged);
    };
  });

  $effect(() => {
    hardcoverStateVersion;
    const bookId = activeBook?.id ?? null;
    const title = activeBook?.title;
    if (!store.settings.discordRpc || !bookId || !title) {
      lastDiscordBookId = bookId;
      lastDiscordPrivacySignature = null;
      return;
    }
    refreshDiscordCoverForBook(activeBook);
    const privacySignature = discordPrivacySignature();
    const reason = bookId !== lastDiscordBookId
      ? "work-change"
      : privacySignature !== lastDiscordPrivacySignature
        ? "privacy-change"
        : "progress";
    lastDiscordBookId = bookId;
    lastDiscordPrivacySignature = privacySignature;
    void setGenericReading(
      title,
      store.settings,
      reason,
      bookDiscordState(),
      discordPublicCoverUrl,
      bookDiscordProgressPercent(),
    );
  });

  $effect(() => {
    ttsStateVersion;
    const playing = tts.state.isPlaying;
    const title = activeBook?.title;
    if (store.settings.discordRpc && title && playing !== lastDiscordTtsPlaying) {
      void setTtsPresence(title, playing, store.settings, discordPublicCoverUrl);
    }
    lastDiscordTtsPlaying = playing;
  });

  function bookDiscordCoverSource(book: BookEntry): DiscordCoverSource | null {
    if (isDiscordPublicImageUrl(book.coverUrl)) return { type: "public-url", value: book.coverUrl };
    const coverPath = typeof book.coverPath === "string" ? book.coverPath.trim() : "";
    if (coverPath) return { type: "trusted-local-path", value: coverPath };
    return null;
  }

  function coverSourceKey(source: DiscordCoverSource | null): string | null {
    if (!source?.value) return null;
    return `${source.type}:${source.value}`;
  }

  function refreshDiscordCoverForBook(book: BookEntry) {
    const canShowCover = canResolveDiscordCover(store.settings);
    const shouldImproveCover = canRunDiscordCoverImprovement(store.settings);
    const fallbackCover = isDiscordPublicImageUrl(book.coverUrl) ? book.coverUrl : null;
    if (!canShowCover) {
      discordCoverLookupKey = null;
      discordPublicCoverUrl = null;
      return;
    }
    if (book.id !== discordCoverBookId) {
      discordCoverBookId = book.id;
      discordCoverLookupKey = null;
      discordPublicCoverUrl = fallbackCover;
      discordCoverLookupVersion += 1;
    }

    const source = bookDiscordCoverSource(book);
    const scopeInput = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl ?? getServerUrl(),
    };
    const trackerKey = [
      createHardcoverBookDiscordTrackerKey({ book, scopeInput }),
      createOpenLibraryBookDiscordTrackerKey(book),
      scopeInput.profileId ?? "",
      scopeInput.serverUrl ?? "",
    ].join(":");
    const key = [
      "tracker-first",
      fallbackCover ?? "",
      trackerKey,
      coverSourceKey(source) ?? "",
    ].join(":");
    if (discordCoverLookupKey === key) return;

    const lookupVersion = ++discordCoverLookupVersion;
    discordCoverLookupKey = key;
    void discordPublicCoverResolver.resolve({
      settings: store.settings,
      workKind: "book",
      workId: book.id,
      existingPublicCoverUrl: fallbackCover,
      trackerKey,
      resolveTrackerCover: async () => resolveHardcoverBookDiscordCover({
        book,
        scopeInput,
      }) ?? resolveOpenLibraryBookDiscordCover(book),
      workerSource: shouldImproveCover ? source : null,
      resolveWorkerCover: shouldImproveCover && source
        ? (candidate) => discordCoverService.resolveOptimizedCover({
            settings: store.settings,
            workKind: "book",
            workId: book.id,
            source: candidate,
          })
        : null,
    }).then((result) => {
      const coverUrl = result?.url ?? null;
      if (!coverUrl || lookupVersion !== discordCoverLookupVersion) return;
      if (activeBook?.id !== book.id || !canResolveDiscordCover(store.settings)) return;
      discordPublicCoverUrl = coverUrl;
      void setGenericReading(
        book.title,
        store.settings,
        "work-change",
        bookDiscordState(),
        coverUrl,
        bookDiscordProgressPercent(),
      );
      if (tts.state.isPlaying) void setTtsPresence(book.title, true, store.settings, coverUrl);
    });
  }

  $effect(() => {
    const bookType = activeBook?.subtype;
    const reflow = pdfReflowMode;
    const loadedPageCount = reflowedPages.length;
    if (bookType === "pdf" && reflow && loadedPageCount > 0) {
      untrack(() => {
        void refreshPdfReflowTtsProvider();
      });
    } else if (bookType === "pdf") {
      untrack(() => tts.setProvider(null));
    }
  });
  let totalPages = $state(1);
  let progressPercent = $state(0);
  let currentLocation: string | null = $state(null);
  let currentHref: string | null = $state(null);
  let currentSectionProgression: number | null = null;
  let currentSectionLabel: string | null = $state(null);
  // The spine documents either side of the one on screen: the bar's arrows step a whole chapter, like the other readers.
  let epubPrevHref: string | null = $state(null);
  let epubNextHref: string | null = $state(null);
  let epubMinutesLeft: number | null = $state(null);
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let pointerInsideHud = false;
  let loadToken = 0;
  let currentBookRef: any = null;
  let currentRendition: any = null;
  let currentPdfDoc: any = null;
  let currentPdfJsLib: typeof import("pdfjs-dist") | null = null;
  let pdfRenderTask: any = null;
  // Set before the page is fetched so a second render cannot start on the same canvas meanwhile.
  let pdfRenderBusy = false;
  let pdfDocumentGeneration = $state(0);
  /** The first page's own size, which stands in for pages not drawn yet. */
  let pdfPageSize: { width: number; height: number } | null = null;
  let pendingPdfPage: number | null = null;
  let reflowedPages = $state<ReflowedPage[]>([]);
  let reflowLoadingPages = $state<Set<number>>(new Set());
  let suspendReflowProgressUntil = 0;
  let lastProgressSignature: string | null = null;
  // Opening and reflow can move the viewport without the user changing their reading position.
  let epubRestoring = false;
  // Layout-only viewport changes are not new reading until the reader moves again.
  let epubAwaitingMovement = false;
  let epubProgressExact = false;
  /** The CFI this reader showed for a stored spot that carries none, such as one the phone saved. */
  let epubFurthestShown: { progress: BookProgress; cfi: string } | null = null;
  let epubBackTurn: { rendition: any } | null = null;
  let epubBackIntermediateCfi: string | null = null;
  let epubBackTask: Promise<void> | null = null;
  let epubBackCloseTimedOut = false;
  // Zoom and type changes reflow the EPUB; the spot shown before the change is shown again after it.
  let epubLayoutKey = "";
  let epubReflowAnchor: string | null = null;
  let epubReflowToken = 0;
  // Layout changes in a row all go back to the spot last read; taking it from each new layout would drift.
  let epubHeldPlace: string | null = null;
  // Zooming a PDF resizes its pages; the passage that was on screen is put back as they are redrawn.
  let pdfZoomAnchor: ScrollAnchor | null = null;
  let pdfZoomAnchorUntil = 0;
  let pdfLayoutKey = "";
  // Counts the window sizes the pages were fitted to; a new one draws them again.
  let pdfViewportGeneration = $state(0);
  let visiblePdfPages = new Map<number, VisibleReaderPage>();
  let visiblePdfProgressRafId: number | null = null;
  let reflowAnchorRafId: number | null = null;
  let resolveReflowAnchorFrame: (() => void) | null = null;
  let auditOpenBookId: string | null = null;
  let auditCloseSent = false;
  let currentStage: BookRuntimeStage = $state("idle");
  let currentSourceUrl: string | null = $state(null);
  let currentProbe: BookRuntimeProbeEvidence | null = $state(null);

  const progressLabel = $derived.by(() => {
    if (!activeBook) return "";
    if (activeBook.subtype === "pdf") return `${pageNumber} / ${totalPages || 1}`;
    return `${Math.max(0, Math.min(100, Math.round(progressPercent * 100)))}%`;
  });

  const sliderMax = $derived(activeBook?.subtype === "pdf" ? Math.max(1, totalPages) : 100);
  const sliderValue = $derived(activeBook?.subtype === "pdf" ? pageNumber : Math.max(1, Math.min(100, Math.round(progressPercent * 100))));
  const sliderPct = $derived(sliderMax > 1 ? ((sliderValue - 1) / (sliderMax - 1)) * 100 : 0);
  const bookmarkPct = $derived.by(() => {
    if (!currentBookmark) return 0;
    if (activeBook?.subtype === "pdf" && currentBookmark.pageIndex && totalPages > 1) {
      return ((clampReaderPage(currentBookmark.pageIndex, totalPages) - 1) / (totalPages - 1)) * 100;
    }
    return Math.max(0, Math.min(100, currentBookmark.progressPercent * 100));
  });

  type BookFindMatch = { location: number | string; label: string; excerpt: string };
  let findQuery = $state("");
  let findMatches = $state<BookFindMatch[]>([]);
  let findStatus = $state<"idle" | "searching" | "done" | "error">("idle");
  let findRun = 0;
  $effect(() => {
    activeBook?.id;
    findRun += 1;
    findQuery = "";
    findMatches = [];
    findStatus = "idle";
  });

  async function findInBook() {
    const query = findQuery.trim();
    if (!query || loading || (!currentBookRef && !currentPdfDoc)) return;
    const run = ++findRun;
    const token = loadToken;
    const active = () => run === findRun && token === loadToken;
    findMatches = [];
    findStatus = "searching";
    const results: BookFindMatch[] = [];
    try {
      const pdf = currentPdfDoc;
      const book = currentBookRef;
      if (pdf) {
        const needle = query.toLocaleLowerCase();
        for (let number = 1; number <= pdf.numPages && active() && results.length < 50; number += 1) {
          const page = await pdf.getPage(number);
          const content = await page.getTextContent();
          const text = content.items.map((item: { str?: string }) => item.str ?? "").join(" ");
          const at = text.toLocaleLowerCase().indexOf(needle);
          if (at >= 0) results.push({
            location: number,
            label: $_("bookDetail_pageNumber", { number }),
            excerpt: text.slice(Math.max(0, at - 40), at + query.length + 65),
          });
        }
      } else if (book) {
        await book.ready;
        const request = book.load.bind(book);
        const sectionLabel = (index: number) => epubSections.find((item) => {
          const target = resolveEpubDisplayTarget(book.spine, item.href);
          return target !== undefined && book.spine.get(target)?.index === index;
        })?.label ?? `Section ${index + 1}`;
        for (const section of book.spine.spineItems) {
          if (!active() || results.length >= 50) break;
          const wasLoaded = Boolean(section.contents);
          try {
            await section.load(request);
            for (const match of section.find(query).slice(0, 50 - results.length)) {
              results.push({
                location: match.cfi,
                label: sectionLabel(section.index),
                excerpt: match.excerpt,
              });
            }
          } finally {
            if (!wasLoaded) section.unload();
          }
        }
      }
      if (active()) { findMatches = results; findStatus = "done"; }
    } catch {
      if (active()) findStatus = "error";
    }
  }

  function openSearchMatch(match: BookFindMatch) {
    if (typeof match.location === "number") jumpToSliderValue(match.location);
    else {
      epubAwaitingMovement = false;
      void currentRendition?.display(match.location).catch(console.error);
    }
    toolsOpen = false;
  }

  const isPdf = $derived(activeBook?.subtype === "pdf");
  const isReflow = $derived(isPdf && pdfReflowMode);
  const isScrolled = $derived(isReflow || (isPdf ? pdfFlowMode !== "page" : store.settings.bookReaderFlow === "scrolled"));
  const isSidewaysPdf = $derived(isPdf && !pdfReflowMode && pdfFlowMode === "sideways");
  const pdfPageGroups = $derived(groupPdfPageNumbers(totalPages, pdfTwoPages));
  const pdfSpreadStartPage = $derived(resolvePdfSpreadStartPage(pageNumber, totalPages, pdfTwoPages));
  const speaking = $derived(ttsStateVersion >= 0 && tts.state.isPlaying);
  const bookInspectorTabs = $derived(isPdf
    ? [...(isReflow ? [{ id: "text", label: $_("ui_text") }] : []), { id: "page", label: $_("bookDetail_page") }, { id: "reading", label: $_("ui_reading") }, { id: "voice", label: $_("ui_voice") }]
    : [{ id: "text", label: $_("ui_text") }, { id: "layout", label: $_("library_display_layout") }, { id: "reading", label: $_("ui_reading") }, { id: "voice", label: $_("ui_voice") }]);

  function editBook(patch: Partial<typeof store.settings>) {
    if (isReflow) updateAnchoredReaderSettings(patch);
    else updateSettings(patch);
  }

  async function openPanelSettings(presets = false) {
    tts.stop();
    try {
      await flushAndCloseBookReader();
      setRuntimeSettingsTab(presets ? "reader-presets" : "reader-books");
      showSettings(true);
    } catch (err) {
      reportProgressSaveError(err);
    }
  }

  const bookSectionItems = $derived.by<ReaderChapterItem[]>(() => {
    const sections = activeBook?.subtype === "pdf" ? pdfSections : epubSections;
    const pdfPageForSection = (href: string) => {
      const match = /^page:(\d+)$/i.exec(href);
      return match ? Number(match[1]) : null;
    };
    return sections.map((section, index) => {
      const page = activeBook?.subtype === "pdf" ? pdfPageForSection(section.href) : null;
      const nextPage = activeBook?.subtype === "pdf" ? pdfPageForSection(sections[index + 1]?.href ?? "") : null;
      const current = activeBook?.subtype === "pdf"
        ? page !== null && pageNumber >= page && (nextPage === null || pageNumber < nextPage)
        : currentSectionLabel === section.label;
      return {
        id: section.id,
        title: section.label,
        detail: page === null ? undefined : translate("bookDetail_pageNumber", { number: page }),
        percent: activeBook?.subtype === "epub" && sections.length > 1 ? (index / sections.length) * 100 : undefined,
        current,
        level: Math.min(2, Math.max(0, section.depth)) as 0 | 1 | 2,
      };
    });
  });

  function selectBookSection(id: string | number) {
    if (!activeBook) return;
    const sections = activeBook.subtype === "pdf" ? pdfSections : epubSections;
    const section = sections.find((entry) => entry.id === String(id));
    if (!section) return;
    if (activeBook.subtype === "epub") {
      epubAwaitingMovement = false;
      const target = resolveEpubDisplayTarget(currentBookRef?.spine, section.href);
      if (target) void currentRendition?.display?.(target);
      return;
    }
    const match = /^page:(\d+)$/i.exec(section.href);
    if (match) jumpToSliderValue(Number(match[1]));
  }

  type BookChapterStep = { label?: string; go: () => void };

  // The bar's arrows step a chapter as in the other readers: the next spine document of an EPUB, the next outline entry of a PDF.
  const adjacentBookChapters = $derived.by<{ prev: BookChapterStep | null; next: BookChapterStep | null }>(() => {
    if (activeBook?.subtype === "epub") {
      const step = (href: string | null): BookChapterStep | null => {
        if (!href) return null;
        const index = findBookSectionIndex(epubSections, href);
        return { label: index >= 0 ? epubSections[index].label : undefined, go: () => {
          epubAwaitingMovement = false;
          void currentRendition?.display?.(href);
        } };
      };
      return { prev: step(epubPrevHref), next: step(epubNextHref) };
    }
    if (activeBook?.subtype !== "pdf") return { prev: null, next: null };
    const starts = new Map<number, string>();
    for (const section of pdfSections) {
      const page = Number(/^page:(\d+)$/i.exec(section.href)?.[1]);
      if (Number.isFinite(page) && !starts.has(page)) starts.set(page, section.label);
    }
    const pages = [...starts.keys()].sort((a, b) => a - b);
    const current = pages.filter((page) => page <= pageNumber).at(-1);
    const prevPage = current === undefined ? undefined : pages.filter((page) => page < current).at(-1);
    const nextPage = pages.find((page) => page > pageNumber);
    const step = (page: number | undefined): BookChapterStep | null =>
      page === undefined ? null : { label: starts.get(page), go: () => jumpToSliderValue(page) };
    return { prev: step(prevPage), next: step(nextPage) };
  });

  // A nested contents entry names the part it sits in: "Part Two · The Long Night".
  const bookChapterTitle = $derived.by(() => {
    if (!currentSectionLabel) return activeBook?.subtype.toUpperCase() ?? $_("ui_book").toLocaleUpperCase();
    const sections = activeBook?.subtype === "pdf" ? pdfSections : epubSections;
    const index = activeBook?.subtype === "pdf"
      ? sections.findIndex((section) => section.label === currentSectionLabel)
      : findBookSectionIndex(sections, currentHref);
    const section = sections[index];
    if (!section || section.depth <= 0) return currentSectionLabel;
    const parent = sections.slice(0, index).findLast((entry) => entry.depth < section.depth);
    return parent ? `${parent.label} · ${currentSectionLabel}` : currentSectionLabel;
  });

  const progressNote = $derived(activeBook?.subtype === "epub" && epubMinutesLeft !== null
    ? $_("reader_minLeftInChapter", { count: epubMinutesLeft })
    : "");

  function discordPrivacySignature() {
    const settings = store.settings;
    return JSON.stringify({
      privateMode: settings.discordRpcPrivateMode,
      showCover: settings.discordRpcShowCover,
      improveCovers: settings.discordRpcImproveCovers,
      showProgress: settings.discordRpcShowProgress,
      showTitle: settings.discordRpcShowTitle,
    });
  }

  function isGenericDiscordBookLabel(value: string | null | undefined): boolean {
    const label = (value ?? "").trim().toLowerCase();
    return !label || label === "epub" || label === "pdf" || label === "cover" || label === "information" || label === "untitled";
  }

  function normalizeDiscordBookLabel(value: string | null | undefined): string | null {
    const label = (value ?? "").trim().replace(/\s+/g, " ");
    return isGenericDiscordBookLabel(label) ? null : label;
  }

  function resolveDiscordSectionFromProgress(sections: BookSectionSummaryItem[], progress: number): string | null {
    if (!sections.length) return null;
    const index = Math.max(0, Math.min(sections.length - 1, Math.floor(progress * sections.length)));
    for (let i = index; i < sections.length; i += 1) {
      const label = normalizeDiscordBookLabel(sections[i]?.label);
      if (label) return label;
    }
    for (let i = index - 1; i >= 0; i -= 1) {
      const label = normalizeDiscordBookLabel(sections[i]?.label);
      if (label) return label;
    }
    return null;
  }

  function bookDiscordState(): string | undefined {
    if (!activeBook) return undefined;
    const persistedLabel = normalizeDiscordBookLabel(activeProgress?.sectionLabel);
    const currentLabel = normalizeDiscordBookLabel(currentSectionLabel);

    if (activeBook.subtype === "pdf") {
      const pageLabel = normalizeDiscordBookLabel(resolvePdfSectionLabel(pdfSections, pageNumber));
      const progressLabel = resolveDiscordSectionFromProgress(pdfSections, activeProgress?.progressPercent ?? progressPercent);
      return currentLabel ?? persistedLabel ?? pageLabel ?? progressLabel ?? translate("detail_chapterNumber", { value: pageNumber });
    }

    const hrefLabel = normalizeDiscordBookLabel(resolveBookSectionLabel(epubSections, currentHref));
    const progressLabel = resolveDiscordSectionFromProgress(epubSections, activeProgress?.progressPercent ?? progressPercent);
    return currentLabel ?? persistedLabel ?? hrefLabel ?? progressLabel ?? translate("reader_chapterFallback");
  }

  function bookDiscordProgressPercent(): number | undefined {
    if (!activeBook) return undefined;
    const sourceProgress = Number.isFinite(progressPercent) && progressPercent > 0
      ? progressPercent
      : activeProgress?.progressPercent ?? progressPercent;
    const percent = sourceProgress * 100;
    if (Number.isFinite(percent)) return percent;
    if (activeBook.subtype === "pdf" && totalPages > 1) return ((pageNumber - 1) / (totalPages - 1)) * 100;
    return undefined;
  }

  function clampZoom(value: number) {
    return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value)) * 100) / 100;
  }

  function resolveEpubApproxProgress(href: string | null | undefined) {
    return resolveBookSectionProgress(epubSections, href);
  }

  function resolveEpubHrefFromPercentage(pct: number) {
    return resolveBookSectionHrefFromProgress(epubSections, pct);
  }

  function cfiAtSectionProgression(rendition: any, progression: number, target: string, sectionIndex: number | undefined): string | null {
    // Scrolled flow may keep earlier spine documents in the same rendition.
    if (sectionIndex === undefined) return null;
    const contents = rendition.getContents?.()?.find((entry: { sectionIndex: number }) => entry.sectionIndex === sectionIndex);
    const doc: Document | undefined = contents?.document;
    if (!contents || !doc?.body) return null;
    const hash = target.indexOf("#");
    if (hash !== -1 && doc.getElementById(target.slice(hash + 1))) return null;
    const blocks = [...doc.body.querySelectorAll("p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, figure")];
    if (!blocks.length) return null;
    const element = blocks[Math.min(blocks.length - 1, Math.floor(progression * blocks.length))];
    try {
      return contents.cfiFromNode(element) ?? null;
    } catch {
      return null;
    }
  }

  // Pages leave the margins to epub.js's column gap; a scrolled book has no columns, so each chapter carries them.
  const EPUB_PAGE_GAP = 140;
  const margin = $derived(bookTextSettings.margin);
  const indent = $derived(bookTextSettings.indent);
  const bookStyles = $derived(store.settings.bookStyles ?? true);
  const spread = $derived(Boolean(store.settings.bookTwoPages && store.settings.bookReaderFlow === "paginated"));
  const epubBodyPadding = $derived(store.settings.bookReaderFlow === "scrolled" ? `92px ${margin ?? 70}px 96px` : "0");

  function applyEpubTheme() {
    const rendition = currentRendition;
    if (!rendition || activeBook?.subtype !== "epub") return;
    const epubLinkColor = getComputedStyle(document.documentElement)
      .getPropertyValue("--component-reader-core-epub-link-fg")
      .trim() || prosePalette.text;
    const themeCss = `
      html,
      body {
        background: ${prosePalette.surface} !important;
        color: ${prosePalette.text} !important;
        font-family: ${proseFontFamily} !important;
        font-size: ${proseFontSize}px !important;
        line-height: ${proseLineHeight} !important;
        text-align: ${proseTextAlign} !important;
      }

      body {
        padding: ${epubBodyPadding} !important;
      }

      html[data-reader-calm],
      html[data-reader-calm] * { cursor: none !important; }

      h1,
      h2,
      h3,
      h4,
      h5,
      h6 {
        line-height: 1.25;
      }

      body:has(.tts-active-segment)[data-mark="dim"] :is(p, li, blockquote, h1, h2, h3, h4, h5, h6):not(.tts-active-segment, :has(.tts-active-segment)) { opacity: 0.5; }
      body[data-mark="underline"] .tts-active-segment { text-decoration: underline !important; }
      body[data-mark="highlight"] .tts-active-segment { background: ${getComputedStyle(document.documentElement).getPropertyValue("--ep-accent-soft")} !important; }

      body,
      body * {
        color: ${prosePalette.text} !important;
        font-family: ${proseFontFamily} !important;
      }

      p,
      li,
      blockquote,
      div {
        font-family: ${proseFontFamily} !important;
        font-size: ${proseFontSize}px !important;
        line-height: ${proseLineHeight} !important;
      }

      p {
        margin-bottom: ${proseParagraphSpacing}em !important;
        ${indent !== undefined ? `text-indent: ${indent}em !important;` : bookStyles ? "" : "text-indent: 0 !important;"}
        ${bookStyles && proseTextAlign === "left" ? "" : `text-align: ${proseTextAlign} !important;`}
      }

      a {
        color: ${epubLinkColor} !important;
      }
    `;
    rendition.themes.default({
      "html, body": {
        "background": prosePalette.surface,
        "color": prosePalette.text,
        "font-family": proseFontFamily,
        "font-size": `${proseFontSize}px`,
        "line-height": String(proseLineHeight),
        "text-align": proseTextAlign,
      },
      body: {
        "font-family": proseFontFamily,
        "font-size": `${proseFontSize}px`,
        "line-height": String(proseLineHeight),
        "text-align": proseTextAlign,
        "color": prosePalette.text,
        "background": prosePalette.surface,
        "padding": epubBodyPadding,
      },
      p: {
        "color": prosePalette.text,
        "margin-bottom": `${proseParagraphSpacing}em`,
      },
      a: {
        "color": epubLinkColor,
      },
    });
    rendition.themes.fontSize(`${zoomPct}%`);
    for (const content of rendition.getContents?.() ?? []) {
      const doc = content.document;
      if (!doc) continue;
      let style = doc.getElementById("epigraph-epub-reader-theme");
      if (!style) {
        style = doc.createElement("style");
        style.id = "epigraph-epub-reader-theme";
        doc.head.appendChild(style);
      }
      style.textContent = themeCss;
      doc.body.dataset.mark = tts.state.mark;
    }
  }

  /** Applies the reader stylesheet and, when it changed the text layout, shows the same spot again. */
  async function applyEpubThemeKeepingPlace() {
    const rendition = currentRendition;
    if (!rendition || activeBook?.subtype !== "epub") return;
    const layoutKey = `${indent}|${margin}|${bookStyles}|${proseContentWidth}|${bookTextSettings.fullWidth}|${zoomPct}|${proseFontSize}|${proseLineHeight}|${proseParagraphSpacing}|${proseFontFamily}|${proseTextAlign}`;
    const layoutChanged = epubLayoutKey !== "" && epubLayoutKey !== layoutKey;
    epubLayoutKey = layoutKey;
    // While the book is opening it settles on the saved spot by itself.
    const opening = epubRestoring && epubReflowAnchor === null;
    const cfi = keptEpubPlace() ?? rendition.currentLocation?.()?.start?.cfi ?? currentLocation;
    applyEpubTheme();
    if (!layoutChanged || opening || !cfi) return;
    await showEpubPlaceAgain(rendition, cfi);
  }

  function keptEpubPlace(): string | null {
    return epubReflowAnchor ?? (epubAwaitingMovement ? epubHeldPlace : null);
  }

  /** Shows a spot again once the text has settled into a changed layout; the latest call wins. */
  async function showEpubPlaceAgain(rendition: any, cfi: string, settleMs = 0) {
    const token = loadToken;
    epubHeldPlace = cfi;
    const reflowToken = ++epubReflowToken;
    epubReflowAnchor = cfi;
    epubAwaitingMovement = true;
    epubRestoring = true;
    if (settleMs) {
      await new Promise((resolve) => setTimeout(resolve, settleMs));
      if (reflowToken !== epubReflowToken || token !== loadToken || currentRendition !== rendition) return;
    }
    await Promise.all((rendition.getContents?.() ?? []).map((contents: any) => contents.document?.fonts?.ready));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (reflowToken !== epubReflowToken || token !== loadToken || currentRendition !== rendition) return;
    try {
      await rendition.display(cfi);
      // epub.js reports relocation on an animation frame after display resolves.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    } catch {}
    if (reflowToken !== epubReflowToken || token !== loadToken || currentRendition !== rendition) return;
    epubReflowAnchor = null;
    epubRestoring = false;
  }

  function pdfZoomAnchorCandidates(viewer: HTMLElement): HTMLElement[] {
    if (pdfFlowMode !== "page") {
      return Array.from(viewer.querySelectorAll<HTMLElement>(".pdf-page-wrapper"));
    }
    return canvasEl ? [canvasEl] : [];
  }

  function capturePdfZoomAnchor() {
    if (activeBook?.subtype !== "pdf" || pdfReflowMode) return;
    const viewer = document.querySelector(".book-viewer") as HTMLElement | null;
    if (!viewer) return;
    // Repeated zoom steps keep the passage chosen by the first one instead of drifting.
    if (!pdfZoomAnchor || Date.now() > pdfZoomAnchorUntil) {
      pdfZoomAnchor = captureScrollAnchor(viewer, pdfZoomAnchorCandidates(viewer));
    }
    pdfZoomAnchorUntil = Date.now() + 1200;
  }

  function reapplyPdfZoomAnchor() {
    if (!pdfZoomAnchor) return;
    if (Date.now() > pdfZoomAnchorUntil) {
      pdfZoomAnchor = null;
      return;
    }
    const viewer = document.querySelector(".book-viewer") as HTMLElement | null;
    if (viewer) restoreScrollAnchor(viewer, pdfZoomAnchor);
  }

  function cycleProseTheme() {
    const themes = ["nocturne", "dark", "sepia", "light", "oled", "slate", "forest", "nord", "warm"] as const;
    const current = themes.findIndex((theme) => theme === proseTheme);
    const keys = PROSE_READER_SETTING_KEYS[bookReaderSettings.ownTextSettings ? "book" : "novel"];
    updateSettings({ [keys.theme]: themes[(current + 1) % themes.length] });
  }

  function updateIllustrationScale(delta: number) {
    updateAnchoredReaderSettings({
      pdfReflowIllustrationScale: Math.round(Math.max(0.5, Math.min(2, pdfReflowIllustrationScale + delta)) * 100) / 100,
    });
  }

  function getReflowScrollAnchor() {
    if (!pdfReflowMode || activeBook?.subtype !== "pdf") return null;
    const viewer = document.querySelector(".book-viewer") as HTMLElement | null;
    if (!viewer) return null;
    const viewerRect = viewer.getBoundingClientRect();
    const elements = Array.from(document.querySelectorAll<HTMLElement>('.pdf-reflow-page [id^="pdf-page:"]'));
    const anchor = elements.find((element) => element.getBoundingClientRect().bottom > viewerRect.top + 96) ?? elements[0];
    if (!anchor) return null;
    return {
      id: anchor.id,
      offset: anchor.getBoundingClientRect().top - viewerRect.top,
      scrollTop: viewer.scrollTop,
    };
  }

  async function preserveReflowScroll(anchor: ReturnType<typeof getReflowScrollAnchor>) {
    if (!anchor) return;
    const token = loadToken;
    await tick();
    if (reflowAnchorRafId !== null) {
      cancelAnimationFrame(reflowAnchorRafId);
      resolveReflowAnchorFrame?.();
    }
    await new Promise<void>((resolve) => {
      resolveReflowAnchorFrame = resolve;
      reflowAnchorRafId = requestAnimationFrame(() => {
        reflowAnchorRafId = null;
        resolveReflowAnchorFrame = null;
        resolve();
      });
    });
    if (token !== loadToken) return;
    const viewer = document.querySelector(".book-viewer") as HTMLElement | null;
    const element = document.getElementById(anchor.id);
    if (!viewer || !element) return;
    const viewerTop = viewer.getBoundingClientRect().top;
    const nextOffset = element.getBoundingClientRect().top - viewerTop;
    viewer.scrollTop += nextOffset - anchor.offset;
    if (!Number.isFinite(viewer.scrollTop)) viewer.scrollTop = anchor.scrollTop;
  }

  function updateAnchoredReaderSettings(patch: Partial<typeof store.settings>) {
    const anchor = getReflowScrollAnchor();
    suspendReflowProgressUntil = Date.now() + 900;
    updateSettings(patch);
    void preserveReflowScroll(anchor);
  }

  function cyclePdfFit() {
    const modes = ["width", "page", "actual"] as const;
    const current = modes.indexOf(pdfFitMode as any);
    updateSettings({ pdfFitMode: modes[(current + 1) % modes.length] });
  }

  function auditReader(event: string, payload: Record<string, unknown> = {}) {
    if (!activeBook) return;
    traceMediaAudit({
      event,
      bookId: activeBook.id,
      title: activeBook.title,
      subtype: activeBook.subtype,
      renderer: activeBook.subtype,
      pageNumber,
      totalPages,
      progressPercent,
      sectionLabel: currentSectionLabel,
      bookmarked: isBookmarked,
      ...payload,
    });
  }

  function showUi() {
    uiVisible = true;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (pointerInsideHud || zoomOpen) {
        hideTimer = null;
        return;
      }
      uiVisible = false;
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
    showUi();
  }

  function disposeReader() {
    spokenDocument = null;
    continueAtHref = null;
    tts.stop();
    tts.setProvider(null);
    try {
      pdfRenderTask?.cancel?.();
    } catch {}
    try {
      currentRendition?.destroy?.();
    } catch {}
    try {
      currentBookRef?.destroy?.();
    } catch {}
    try {
      currentPdfDoc?.destroy?.();
    } catch {}
    pdfRenderTask = null;
    pdfRenderBusy = false;
    pendingPdfPage = null;
    lastProgressSignature = null;
    epubRestoring = false;
    epubAwaitingMovement = false;
    epubBackTurn = null;
    epubBackIntermediateCfi = null;
    epubBackTask = null;
    epubBackCloseTimedOut = false;
    epubLayoutKey = "";
    epubReflowAnchor = null;
    epubHeldPlace = null;
    epubReflowToken += 1;
    pdfZoomAnchor = null;
    pdfLayoutKey = "";
    visiblePdfPages.clear();
    if (visiblePdfProgressRafId !== null) {
      cancelAnimationFrame(visiblePdfProgressRafId);
      visiblePdfProgressRafId = null;
    }
    if (reflowAnchorRafId !== null) {
      cancelAnimationFrame(reflowAnchorRafId);
      reflowAnchorRafId = null;
      resolveReflowAnchorFrame?.();
      resolveReflowAnchorFrame = null;
    }
    currentRendition = null;
    currentBookRef = null;
    currentPdfDoc = null;
    currentPdfJsLib = null;
    reflowedPages = [];
    reflowLoadingPages = new Set();
    hostEl?.replaceChildren();
  }

  function setStage(stage: BookRuntimeStage) {
    currentStage = stage;
  }

  function logFetchProbeEvent(
    phase: "started" | "succeeded" | "failed",
    requestKind: BookRuntimeRequestKind,
    payload: Record<string, unknown>,
  ) {
    auditReader(`books.reader.fetch.${phase}`, {
      stage: phase === "failed" ? "fetch.failed" : phase === "succeeded" ? "fetch.succeeded" : "fetch.started",
      requestKind,
      sourceUrl: currentSourceUrl,
      ...payload,
    });
    setStage(phase === "failed" ? "fetch.failed" : phase === "succeeded" ? "fetch.succeeded" : "fetch.started");
  }

  /** `furthest` is how far the place counts for the book; null when it is behind the furthest one. */
  function persistProgress(patch: Partial<BookProgress>, furthest: number | null = patch.progressPercent ?? progressPercent) {
    if (!activeBook) return;
    const nextProgress = {
      bookId: activeBook.id,
      location: currentLocation,
      href: currentHref,
      progressPercent,
      pageIndex: activeBook.subtype === "pdf" ? pageNumber : null,
      totalPages: activeBook.subtype === "pdf" ? totalPages : null,
      sectionLabel: currentSectionLabel,
      renderer: activeBook.subtype,
      ...patch,
    };
    const signature = JSON.stringify(nextProgress);
    if (signature === lastProgressSignature) return;
    lastProgressSignature = signature;
    const place = { ...nextProgress, lastReadAt: Date.now() };
    store.bookReaderPlace = place;
    setBookProgress(furthest === null && furthestProgress
      ? { ...furthestProgress, lastReadAt: place.lastReadAt }
      : { ...place, progressPercent: furthest ?? place.progressPercent });
    auditReader("books.reader.progress", {
      location: patch.location ?? currentLocation,
      href: patch.href ?? currentHref,
      pageIndex: patch.pageIndex ?? (activeBook.subtype === "pdf" ? pageNumber : null),
    });
  }

  function syncPdfProgress(nextPage = pageNumber, elementIndex = 0) {
    if (!activeBook || activeBook.subtype !== "pdf") return;
    pageNumber = resolvePdfProgressPage(clampReaderPage(nextPage, totalPages), totalPages, pdfTwoPages && !pdfReflowMode);
    progressPercent = totalPages > 1 ? (pageNumber - 1) / (totalPages - 1) : 1;
    currentLocation = pdfReflowMode ? getReflowElementKey(pageNumber, elementIndex) : null;
    currentHref = null;
    currentSectionLabel = resolvePdfSectionLabel(pdfSections, pageNumber);
    if (!loading) {
      persistProgress({
        location: currentLocation,
        href: null,
        progressPercent,
        pageIndex: pageNumber,
        totalPages,
        sectionLabel: currentSectionLabel,
        renderer: "pdf",
      });
    }
  }

  function getReflowPage(pageNum: number) {
    return reflowedPages.find((entry) => entry.pageNumber === pageNum) ?? null;
  }

  async function loadReflowPage(pageNum: number) {
    if (!currentPdfDoc || !currentPdfJsLib || pageNum < 1 || pageNum > totalPages) return;
    if (getReflowPage(pageNum) || reflowLoadingPages.has(pageNum)) return;
    const token = loadToken;
    const documentRef = currentPdfDoc;
    const pdfJsRef = currentPdfJsLib;
    const bookId = activeBook?.id ?? null;
    reflowLoadingPages = new Set(reflowLoadingPages).add(pageNum);
    try {
      const page = await documentRef.getPage(pageNum);
      if (token !== loadToken || documentRef !== currentPdfDoc || bookId !== activeBook?.id) return;
      const reflowed = await extractReflowedPage(page, pageNum, pdfJsRef, {
        removeDecorativeBackgrounds: pdfReflowCleanBackgrounds,
      });
      if (token !== loadToken || documentRef !== currentPdfDoc || bookId !== activeBook?.id) return;
      if (!getReflowPage(pageNum)) {
        reflowedPages = pruneReflowedPages(
          [...reflowedPages, reflowed],
          pageNumber,
          REFLOWED_PAGE_RETAIN_RADIUS,
        );
      }
    } catch (err) {
      if (token !== loadToken) return;
      console.error("Failed to reflow PDF page", pageNum, err);
    } finally {
      if (token !== loadToken) return;
      const next = new Set(reflowLoadingPages);
      next.delete(pageNum);
      reflowLoadingPages = next;
    }
  }

  async function loadReflowPagesAround(centerPage = pageNumber) {
    const end = Math.min(totalPages, centerPage + 2);
    await loadReflowPage(centerPage);
    for (let offset = 1; offset <= 2; offset += 1) {
      const next = centerPage + offset;
      if (next <= end) void loadReflowPage(next);
    }
    void refreshPdfReflowTtsProvider();
  }

  async function refreshPdfReflowTtsProvider() {
    if (activeBook?.subtype !== "pdf" || !pdfReflowMode) return;
    await tick();
    const stage = document.querySelector(".pdf-reflow-stage") as HTMLElement | null;
    tts.setProvider(stage ? createDomTtsTextProvider(stage, "h1, h2, h3, p") : null);
  }

  async function loadPreviousReflowPages() {
    if (!pdfReflowMode || !currentPdfDoc || reflowLoadingPages.size > 0) return;
    const firstLoaded = reflowPageNumbers[0] ?? pageNumber;
    if (firstLoaded <= 1) return;
    const viewer = document.querySelector(".book-viewer") as HTMLElement | null;
    const previousPages = [firstLoaded - 2, firstLoaded - 1].filter((entry) => entry >= 1);
    const beforeHeight = viewer?.scrollHeight ?? 0;
    const beforeTop = viewer?.scrollTop ?? 0;
    await Promise.all(previousPages.map((entry) => loadReflowPage(entry)));
    await tick();
    if (viewer) {
      viewer.scrollTop = beforeTop + Math.max(0, viewer.scrollHeight - beforeHeight);
    }
  }

  function loadNextReflowPages() {
    if (!pdfReflowMode || !currentPdfDoc) return;
    const lastLoaded = reflowPageNumbers[reflowPageNumbers.length - 1] ?? pageNumber;
    for (let page = lastLoaded + 1; page <= Math.min(totalPages, lastLoaded + 2); page += 1) {
      void loadReflowPage(page);
    }
  }

  function scrollToPdfPage(targetPage = pageNumber, behavior: ScrollBehavior = "smooth") {
    const selector = pdfReflowMode ? ".pdf-reflow-page" : ".pdf-page-wrapper";
    const scrollPage = pdfTwoPages && !pdfReflowMode
      ? resolvePdfSpreadStartPage(targetPage, totalPages, true)
      : targetPage;
    const el = document.querySelector(`${selector}[data-page="${scrollPage}"]`);
    el?.scrollIntoView({ behavior, block: isSidewaysPdf ? "nearest" : "start", inline: isSidewaysPdf ? "start" : "nearest" });
  }

  function updateEpubProgress(location: any, persist = true) {
    if (!activeBook) return;
    const start = location?.start ?? {};
    const nextLocation = start.cfi ?? null;
    const nextHref = start.href ?? null;
    const moved = (nextLocation !== null || nextHref !== null) &&
      (nextLocation !== currentLocation || nextHref !== currentHref);
    currentLocation = nextLocation;
    currentHref = nextHref;
    currentSectionLabel = resolveBookSectionLabel(epubSections, currentHref);
    const displayed = start.displayed;
    currentSectionProgression = displayed?.total > 0
      ? Math.max(0, Math.min(1, (Math.max(1, displayed.page) - 1) / displayed.total))
      : null;

    // The last page counts as the end of the book, so it is marked read even when that page starts before 98%.
    const percentage = location?.atStart ? 0 : location?.atEnd ? 1 :
      typeof location?.percentage === "number"
        ? location.percentage
        : currentBookRef?.locations && currentLocation && currentBookRef.locations.length()
          ? currentBookRef.locations.percentageFromCfi(currentLocation)
          : resolveEpubApproxProgress(currentHref);

    epubProgressExact = Boolean(location?.atStart || location?.atEnd || typeof location?.percentage === "number"
      || currentBookRef?.locations?.length?.());
    progressPercent = Math.max(0, Math.min(1, percentage || 0));
    pageNumber = Math.max(1, Math.min(100, Math.round(progressPercent * 100)));
    totalPages = 100;
    const spineItem = typeof start.index === "number" ? currentBookRef?.spine?.get?.(start.index) : null;
    epubPrevHref = spineItem?.prev?.()?.href ?? null;
    epubNextHref = spineItem?.next?.()?.href ?? null;
    epubMinutesLeft = epubChapterMinutesLeft(start);
    if (persist && moved) persistEpubProgress();
  }

  // What is left of the spine document on screen, from the page shown to its end.
  function epubChapterMinutesLeft(start: any): number | null {
    const displayed = start?.displayed;
    if (!displayed?.total) return null;
    const contents = (currentRendition?.getContents?.() ?? []) as any[];
    const section = contents.find((entry) => entry?.sectionIndex === start.index) ?? contents[0];
    const text = section?.document?.body?.textContent ?? "";
    return chapterMinutesLeft(text, (Math.max(1, displayed.page) - 1) / displayed.total);
  }

  /** Where the page shown lies against the furthest stored spot: negative is before it, null is unknown. */
  function epubOrderAgainstFurthest(): number | null {
    const stored = furthestProgress;
    const reference = stored?.location?.startsWith("epubcfi(") ? stored.location
      : stored && epubFurthestShown && epubFurthestShown.progress.bookId === stored.bookId
        && epubFurthestShown.progress.location === stored.location && epubFurthestShown.progress.href === stored.href
        ? epubFurthestShown.cfi : null;
    if (!reference || !currentLocation) return null;
    try {
      return currentRendition?.epubcfi?.compare(currentLocation, reference) ?? null;
    } catch {
      return null;
    }
  }

  function persistEpubProgress() {
    persistProgress({
      location: currentLocation,
      href: currentHref,
      progressPercent,
      pageIndex: null,
      totalPages: null,
      sectionLabel: currentSectionLabel,
      sectionProgression: currentSectionProgression,
      renderer: "epub",
    }, resolveFurthestEpubPercent(furthestProgress, progressPercent, epubProgressExact, epubOrderAgainstFurthest()));
  }

  async function generateEpubLocationsInBackground(book: any, token: number, sourceUrl: string) {
    try {
      setStage("epub.locations.started");
      auditReader("books.reader.epub.locations.started", {
        stage: currentStage,
        sourceUrl,
      });
      if (typeof book.locations?.pause === "number") {
        book.locations.pause = 0;
      }
      await book.locations.generate(1000);
      if (token !== loadToken || currentBookRef !== book) return;
      setStage("epub.locations.ready");
      auditReader("books.reader.epub.locations.ready", {
        stage: currentStage,
        sourceUrl,
        totalLocations: typeof book.locations?.length === "function" ? book.locations.length() : null,
      });
      if (currentLocation && typeof book.locations?.percentageFromCfi === "function") {
        const shown = currentRendition?.currentLocation?.();
        progressPercent = shown?.atStart ? 0 : shown?.atEnd ? 1
          : Math.max(0, Math.min(1, book.locations.percentageFromCfi(currentLocation) || 0));
        // Update the display, not the time the user last moved through the book.
        pageNumber = Math.max(1, Math.min(100, Math.round(progressPercent * 100)));
      }
    } catch (err) {
      if (token !== loadToken || currentBookRef !== book) return;
      auditReader("books.reader.error", {
        message: err instanceof Error ? err.message : "Could not generate EPUB locations.",
        stage: "epub.locations.ready",
        sourceUrl,
        classification: classifyBookRuntimeFailure(currentProbe, "epub.locations.ready", err),
      });
    }
  }

  async function loadEpub(token: number) {
    if (!activeBook || !hostEl) return;
    const source = resolveBookRuntimeSource(activeBook);
    const sourceUrl = source.sourceUrl;
    if (token !== loadToken || activeBook.subtype !== "epub") return;
    currentSourceUrl = sourceUrl;
    currentProbe = null;
    setStage("source.resolved");
    auditReader("books.reader.source.resolved", {
      stage: currentStage,
      origin: source.origin,
      sourceUrl,
    });

    if (mediaAuditEnabled()) {
      currentProbe = await probeBookRuntimeSource(source, {
        expectRange: false,
        onEvent: ({ phase, requestKind, payload }) => {
          logFetchProbeEvent(phase, requestKind, {
            origin: source.origin,
            sourceUrl,
            status: payload.status,
            headers: payload.headers,
            finalUrl: payload.finalUrl,
            error: payload.error,
          });
        },
      });
    }

    setStage("epub.open.started");
    auditReader("books.reader.epub.open.started", {
      stage: currentStage,
      origin: source.origin,
      sourceUrl,
      classification: currentProbe?.classification ?? null,
    });
    const ePub = await loadEpubFactory();
    if (token !== loadToken || activeBook.subtype !== "epub") return;
    const ePubOptions: any = {};
    if (requiresAuthenticatedMediaFetch(sourceUrl)) {
      const authHeader = getServerAuthHeader();
      if (authHeader) {
        ePubOptions.requestHeaders = {
          Authorization: authHeader,
        };
      }
    }
    const book = ePub(sourceUrl, ePubOptions);
    // epub.js swallows a failed open and only emits openFailed, so book.ready alone would never settle.
    const openFailed = new Promise<never>((_, reject) => {
      book.on("openFailed", () => reject(new Error(translate("reader_bookFileUnreadable"))));
    });
    openFailed.catch(() => {});
    const rendition = book.renderTo(hostEl, {
      width: "100%",
      height: "100%",
      flow: store.settings.bookReaderFlow === "scrolled" ? "scrolled" : "paginated",
      manager: store.settings.bookReaderFlow === "scrolled" ? "continuous" : "default",
      spread: spread ? "both" : "none",
      minSpreadWidth: 1, // The reader already sizes the host to the chosen column width.
      // epub.js pads each page by half the column gap: 70px a side keeps the text in the 620px column the novel reader uses.
      gap: margin === undefined ? EPUB_PAGE_GAP : margin * 2,
    });

    rendition.hooks.content.register((contents: any) => {
      const doc = contents.document;
      doc.addEventListener("click", (e: MouseEvent) => {
        if (!e.isTrusted || token !== loadToken || currentRendition !== rendition) return;
        const link = (e.target as Element | null)?.closest?.("a[href]");
        const href = link?.getAttribute("href");
        if (href && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) epubAwaitingMovement = false;
      }, true);
      doc.addEventListener("click", (e: MouseEvent) => {
        if (token !== loadToken || currentRendition !== rendition) return;
        if ((e.target as HTMLElement).closest("a, button")) return;
        const width = doc.documentElement.clientWidth;
        const x = e.clientX;
        if (store.settings.bookReaderFlow === "scrolled") {
          showUi();
          return;
        }
        if (x < width * 0.3) {
          goPrev();
        } else if (x > width * 0.7) {
          goNext();
        } else {
          showUi();
        }
      });
      const noteViewScroll = (event: WheelEvent | TouchEvent) => {
        if (token === loadToken && currentRendition === rendition) noteEpubScrollInput(event);
      };
      doc.addEventListener("wheel", noteViewScroll, { passive: true });
      doc.addEventListener("touchmove", noteViewScroll, { passive: true });
      // The page is a document of its own: hand its mouse moves to the reader, so the bars come back from anywhere.
      doc.addEventListener("mousemove", (e: MouseEvent) => {
        const frame = doc.defaultView?.frameElement;
        if (!frame) return;
        const { left, top } = frame.getBoundingClientRect();
        frame.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: left + e.clientX, clientY: top + e.clientY }));
      });
      doc.addEventListener("keydown", (e: KeyboardEvent) => {
        if (token !== loadToken || currentRendition !== rendition) return;
        onKey(e);
      });
    });

    currentBookRef = book;
    currentRendition = rendition;
    applyEpubTheme();
    epubRestoring = true;
    // epub.js redisplays its own anchor after each resize, before the text settles, so the page walks away
    // from the spot being read. Show that spot again when the window stops changing size.
    rendition.on("resized", () => {
      if (token !== loadToken || currentRendition !== rendition) return;
      const opening = epubRestoring && epubReflowAnchor === null;
      const cfi = keptEpubPlace() ?? currentLocation;
      epubAwaitingMovement = true;
      if (!opening && cfi) void showEpubPlaceAgain(rendition, cfi, 120);
    });
    rendition.on("relocated", (location: any) => {
      if (token !== loadToken || currentRendition !== rendition) return;
      // epub.js may echo the pre-settle page after the live viewport already moved.
      if (epubBackIntermediateCfi && location.start?.cfi === epubBackIntermediateCfi) {
        const liveCfi = rendition.currentLocation?.()?.start?.cfi;
        if (liveCfi && liveCfi !== epubBackIntermediateCfi) return;
        epubBackIntermediateCfi = null;
      }
      updateEpubProgress(location, !epubRestoring && !epubAwaitingMovement
        && !epubBackCloseTimedOut && epubBackTurn?.rendition !== rendition);
      // Scrolled books preload neighbouring documents. Only bind speech to the visible chapter.
      const contents = rendition.getContents().find((item: { sectionIndex: number }) => item.sectionIndex === location.start.index);
      const doc = contents?.document;
      if (!doc?.body || doc === spokenDocument) return;
      spokenDocument = doc;
      const provider = createDomTtsTextProvider(doc.body, undefined, showEpubParagraph);
      tts.setProvider({
        ...provider,
        highlightSegment(index, scroll = true) {
          if (scroll && index >= 0 && index < provider.getSegmentCount()
            && token === loadToken && rendition === currentRendition && !epubRestoring) {
            epubAwaitingMovement = false;
          }
          provider.highlightSegment(index, scroll);
        },
      });
      const resume = continueAtHref && continueAtHref === currentHref;
      continueAtHref = null;
      if (resume) tts.play(0);
    });
    rendition.on("rendered", applyEpubTheme);

    await Promise.race([book.ready, openFailed]);
    setStage("epub.ready");
    auditReader("books.reader.epub.ready", {
      stage: currentStage,
      sourceUrl,
    });
    const savedProgress = activeProgress;
    epubAwaitingMovement = Boolean(savedProgress);
    let target = resolveEpubDisplayTarget(book.spine, resolveBookResumeTarget(savedProgress, book.spine));
    if (target) await rendition.display(target);
    else await rendition.display();
    applyEpubTheme();
    const phonePosition = parseReadiumLocator(savedProgress?.location);
    if (target && !target.startsWith("epubcfi(") && phonePosition?.progression) {
      // Approximate only in the requested chapter, and only without a usable fragment.
      const cfi = cfiAtSectionProgression(rendition, phonePosition.progression, target, book.spine.get(target)?.index);
      if (cfi) target = cfi;
    }
    if (target) {
      // epub.js picks the page before the reader stylesheet lands, and the reflow can push the
      // saved spot onto the next page; show it again once the text has settled so reopening does not step back.
      await Promise.all((rendition.getContents?.() ?? []).map((contents: any) => contents.document?.fonts?.ready));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (token !== loadToken || currentRendition !== rendition) return;
      await rendition.display(target);
    }
    // Keep the relocation from opening or reflowing the saved position from looking like new reading.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (token !== loadToken || currentRendition !== rendition) return;
    epubRestoring = false;
    const shownCfi = rendition.currentLocation?.()?.start?.cfi;
    if (savedProgress && savedProgress === furthestProgress && shownCfi) {
      epubFurthestShown = { progress: savedProgress, cfi: shownCfi };
    }
    if (!savedProgress && !activeProgress) persistEpubProgress();
    setStage("epub.displayed");
    auditReader("books.reader.epub.displayed", {
      stage: currentStage,
      restoredLocation: target ?? null,
      sourceUrl,
    });
    void generateEpubLocationsInBackground(book, token, sourceUrl);
    auditReader("books.reader.loaded", {
      engine: "epubjs",
      restoredLocation: target ?? null,
    });
  }

  async function renderPdfPage(nextPage = pageNumber) {
    const targetPage = clampReaderPage(nextPage, totalPages);
    if (pdfReflowMode) {
      syncPdfProgress(targetPage);
      await loadReflowPagesAround(targetPage);
      await tick();
      scrollToPdfPage(targetPage, "auto");
      setStage("pdf.reflow.ready");
      return;
    }
    if (pdfFlowMode !== "page" || !currentPdfDoc || !activeBook) return;
    if (pdfRenderBusy) {
      pendingPdfPage = targetPage;
      try {
        pdfRenderTask?.cancel();
      } catch {}
      return;
    }

    pdfRenderBusy = true;
    let rendered = false;
    try {
      await tick();
      const spreadStart = resolvePdfSpreadStartPage(targetPage, totalPages, pdfTwoPages);
      const pages = pdfTwoPages && spreadStart < totalPages ? [spreadStart, spreadStart + 1] : [spreadStart];
      rendered = !!canvasEl;
      for (const [index, target] of pages.entries()) {
        const canvas = index === 0 ? canvasEl : canvasSecondaryEl;
        if (!canvas) {
          rendered = false;
          break;
        }
        rendered = await drawPdfPage(target, canvas);
        if (!rendered) break;
      }
    } finally {
      pdfRenderBusy = false;
      pdfRenderTask = null;
    }
    const queuedPage = pendingPdfPage;
    pendingPdfPage = null;
    if (queuedPage !== null) {
      await renderPdfPage(queuedPage);
      return;
    }
    if (!rendered) return;
    reapplyPdfZoomAnchor();
    syncPdfProgress(targetPage);
    setStage("pdf.page.rendered");
    auditReader("books.reader.pdf.page.rendered", {
      stage: currentStage,
      sourceUrl: currentSourceUrl,
      pageNumber: targetPage,
      totalPages,
      sectionLabel: currentSectionLabel,
    });
  }

  /** Draws one page on the canvas; false when it was cancelled or the book changed meanwhile. */
  async function drawPdfPage(targetPage: number, canvas: HTMLCanvasElement): Promise<boolean> {
    const token = loadToken;
    const documentRef = currentPdfDoc;
    const bookId = activeBook?.id;
    if (!documentRef || !bookId) return false;
    const page = await documentRef.getPage(targetPage);
    if (token !== loadToken || documentRef !== currentPdfDoc || bookId !== activeBook?.id || !canvas.isConnected) return false;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    const nativeViewport = page.getViewport({ scale: 1 });
    const stage = canvas.parentElement;
    const availableWidth = Math.max(320, (stage?.clientWidth ?? window.innerWidth) - 48);
    const availableHeight = Math.max(320, window.innerHeight - 150);
    let fitWidth = nativeViewport.width;
    let fitHeight = nativeViewport.height;
    const spreadStart = resolvePdfSpreadStartPage(targetPage, totalPages, pdfTwoPages);
    const pairedPageNumber = pdfTwoPages && pdfFlowMode === "page"
      ? targetPage === spreadStart ? spreadStart + 1 : spreadStart
      : null;
    if (pairedPageNumber !== null && pairedPageNumber <= totalPages) {
      const pairedPage = await documentRef.getPage(pairedPageNumber);
      if (token !== loadToken || documentRef !== currentPdfDoc || bookId !== activeBook?.id || !canvas.isConnected) return false;
      const pairedViewport = pairedPage.getViewport({ scale: 1 });
      fitWidth += pairedViewport.width;
      fitHeight = Math.max(fitHeight, pairedViewport.height);
    }
    const pageGap = pdfTwoPages && pdfFlowMode === "page" && stage
      ? Number.parseFloat(getComputedStyle(stage).columnGap) || 0
      : 0;
    const fitScale = resolvePdfFitScale(pdfFitMode, fitWidth + pageGap, fitHeight, availableWidth, availableHeight);
    const baseScale = Math.max(0.1, zoom) * Math.max(0.1, fitScale);
    const baseViewport = page.getViewport({ scale: baseScale });
    const dpr = window.devicePixelRatio || 1;
    const pixelRatio = dpr * dpr;
    const requestedPixels = baseViewport.width * baseViewport.height * pixelRatio;
    const pixelClamp = requestedPixels > MAX_PDF_CANVAS_PIXELS
      ? Math.sqrt(MAX_PDF_CANVAS_PIXELS / requestedPixels)
      : 1;
    const viewport = page.getViewport({ scale: baseScale * pixelClamp });
    canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
    canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const renderTask = page.render({ canvasContext: ctx, viewport });
    pdfRenderTask = renderTask;
    try {
      await renderTask.promise;
    } catch (err: any) {
      if (err?.name === "RenderingCancelledException") return false;
      throw err;
    }
    return token === loadToken && documentRef === currentPdfDoc && bookId === activeBook?.id;
  }

  async function loadPdf(token: number) {
    if (!activeBook) return;
    const source = resolveBookRuntimeSource(activeBook);
    const sourceUrl = source.sourceUrl;
    if (token !== loadToken || activeBook.subtype !== "pdf") return;
    currentSourceUrl = sourceUrl;
    currentProbe = null;
    setStage("source.resolved");
    auditReader("books.reader.source.resolved", {
      stage: currentStage,
      origin: source.origin,
      sourceUrl,
    });

    if (mediaAuditEnabled()) {
      currentProbe = await probeBookRuntimeSource(source, {
        expectRange: true,
        onEvent: ({ phase, requestKind, payload }) => {
          logFetchProbeEvent(phase, requestKind, {
            origin: source.origin,
            sourceUrl,
            status: payload.status,
            headers: payload.headers,
            finalUrl: payload.finalUrl,
            error: payload.error,
          });
        },
      });
    }

    setStage("pdf.open.started");
    auditReader("books.reader.pdf.open.started", {
      stage: currentStage,
      origin: source.origin,
      sourceUrl,
      classification: currentProbe?.classification ?? null,
    });
    const pdfjsLib = await loadPdfJs();
    currentPdfJsLib = pdfjsLib;
    if (token !== loadToken || activeBook.subtype !== "pdf") return;
    const authHeader = requiresAuthenticatedMediaFetch(sourceUrl) ? getServerAuthHeader() : null;
    const pdf = await pdfjsLib.getDocument(createPdfDocumentInit(sourceUrl, authHeader)).promise;
    if (token !== loadToken) {
      await pdf.destroy();
      return;
    }

    const firstViewport = (await pdf.getPage(1)).getViewport({ scale: 1 });
    if (token !== loadToken) {
      await pdf.destroy();
      return;
    }

    currentPdfDoc = pdf;
    pdfPageSize = { width: firstViewport.width, height: firstViewport.height };
    pdfDocumentGeneration += 1;
    setStage("pdf.ready");
    auditReader("books.reader.pdf.ready", {
      stage: currentStage,
      sourceUrl,
      totalPages: pdf.numPages || 1,
    });
    totalPages = pdf.numPages || 1;
    pageNumber = clampReaderPage(activeProgress?.pageIndex ?? 1, totalPages);
    if (pdfReflowMode) {
      await loadReflowPagesAround(pageNumber);
      await tick();
      scrollToPdfPage(pageNumber, "auto");
      syncPdfProgress(pageNumber);
      setStage("pdf.reflow.ready");
    } else if (pdfFlowMode !== "page") {
      syncPdfProgress(pageNumber);
      await tick();
      scrollToPdfPage(pageNumber, "auto");
    } else {
      await tick();
      await renderPdfPage(pageNumber);
    }
    auditReader("books.reader.loaded", {
      engine: "pdfjs-dist",
      restoredPageIndex: pageNumber,
      totalPages,
    });
  }

  async function loadActiveBook() {
    const book = activeBook;
    if (!book) return;
    const token = ++loadToken;
    loading = true;
    error = null;
    currentStage = "idle";
    currentSourceUrl = null;
    currentProbe = null;
    pageNumber = 1;
    totalPages = 1;
    progressPercent = 0;
    currentLocation = null;
    currentHref = null;
    currentSectionLabel = null;
    currentSectionProgression = null;
    epubPrevHref = null;
    epubNextHref = null;
    epubMinutesLeft = null;
    disposeReader();
    await tick();

    if (!hasBookLocalAsset(book)) {
      if (token === loadToken) {
        error = translate("bookDetail_fileMissingBody");
        auditReader("books.reader.error", {
          message: error,
          stage: "idle",
          sourceUrl: null,
          classification: null,
        });
        loading = false;
      }
      return;
    }

    try {
      if (book.subtype === "epub") await loadEpub(token);
      else await loadPdf(token);
    } catch (err) {
      if (token === loadToken) {
        error = err instanceof Error ? err.message : translate("reader_openBookFailed");
        auditReader("books.reader.error", {
          message: error,
          stage: currentStage,
          sourceUrl: currentSourceUrl,
          classification: classifyBookRuntimeFailure(currentProbe, currentStage, err),
        });
      }
    } finally {
      if (token === loadToken) loading = false;
    }
  }

  function animateTurn() {
    if (!store.settings.bookAnimateTurns || isScrolled || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    (isPdf ? canvasEl : hostEl)?.animate([{ opacity: 0.65 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
  }

  function goPrev() {
    if (!activeBook || loading || error) return;
    animateTurn();
    tts.stop();
    if (activeBook.subtype === "epub") {
      const previousTurn = epubBackTurn;
      const task = turnEpubBack(currentRendition);
      if (epubBackTurn !== previousTurn) epubBackTask = task;
      void task.catch(console.error).finally(() => {
        if (epubBackTask === task) epubBackTask = null;
      });
      return;
    }
    const previousPage = resolveAdjacentPdfPage(pageNumber, totalPages, pdfTwoPages && !pdfReflowMode, -1);
    if (previousPage < pageNumber) {
      pageNumber = previousPage;
      if (pdfReflowMode) {
        loadReflowPagesAround(pageNumber);
        scrollToPdfPage(pageNumber);
        syncPdfProgress(pageNumber);
      } else if (pdfFlowMode !== "page") {
        scrollToPdfPage(pageNumber);
      } else {
        pdfZoomAnchor = null;
        const viewer = document.querySelector<HTMLElement>(".book-viewer");
        if (viewer) viewer.scrollTop = 0;
        void renderPdfPage(pageNumber);
      }
    }
  }

  // A paginated back turn can first land before reflow, then move to the previous chapter's last page.
  // Keep both relocations visible, but commit only the settled page, once.
  async function turnEpubBack(rendition: any) {
    if (!rendition) return;
    const origin = rendition.currentLocation?.()?.start ?? rendition.location?.start;
    if (!origin?.cfi || typeof origin.index !== "number" || epubRestoring
      || store.settings.bookReaderFlow === "scrolled") {
      if (!epubRestoring) epubAwaitingMovement = false;
      await rendition.prev();
      return;
    }
    const turn = { rendition };
    epubBackTurn = turn;
    const token = loadToken;
    const reflowToken = epubReflowToken;
    const stillCurrent = () => epubBackTurn === turn && currentRendition === rendition
      && token === loadToken && reflowToken === epubReflowToken && !epubRestoring && !epubBackCloseTimedOut;
    const liveLocation = () => rendition.currentLocation?.() ?? rendition.location;
    const twoFrames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try {
      const moved = await settleReaderOperation(Promise.resolve(rendition.prev()), 1500);
      if (moved.status !== "fulfilled" || !stillCurrent()) return;
      // With the paginated manager the live snapshot is updated before the RAF callback.
      const landed = liveLocation()?.start;
      if (landed?.cfi && landed.index < origin.index) {
        const contents = rendition.getContents?.()?.find((item: { sectionIndex: number }) => item.sectionIndex === landed.index);
        const doc: Document | undefined = contents?.document;
        if (doc?.body) {
          const fonts = await settleReaderOperation(Promise.resolve(doc.fonts?.ready), 1500);
          await twoFrames();
          if (!stillCurrent()) return;
          // Another navigation superseded the turn. Use the live page instead of seeking back.
          if (liveLocation()?.start?.cfi === landed.cfi) {
            if (fonts.status !== "fulfilled") return;
            const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
            let last: Text | null = null;
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (node.textContent?.trim()) last = node as Text;
            }
            if (last) {
              const range = doc.createRange();
              range.setStart(last, Math.max(0, last.length - 1));
              range.setEnd(last, last.length);
              const cfi = contents.cfiFromRange?.(range);
              if (cfi) {
                const result = await settleReaderOperation(rendition.display(cfi), 1500);
                if (result.status !== "fulfilled") return;
                await twoFrames();
                if (!stillCurrent()) return;
                if (liveLocation()?.start?.cfi !== landed.cfi) epubBackIntermediateCfi = landed.cfi;
              }
            }
          }
        }
      }
      const final = liveLocation();
      if (final?.start?.cfi && (final.start.cfi !== origin.cfi || final.start.href !== origin.href)) {
        epubAwaitingMovement = false;
        updateEpubProgress(final, false);
        persistEpubProgress();
      }
    } finally {
      if (epubBackTurn === turn) epubBackTurn = null;
    }
  }

  // [ and ] move between the book's contents entries, each opening at its start.
  function openRelativeSection(direction: -1 | 1) {
    const index = bookSectionItems.findIndex((item) => item.current);
    const target = index >= 0 ? bookSectionItems[index + direction] : null;
    if (target) selectBookSection(target.id);
  }

  function goNext() {
    if (!activeBook || loading || error) return;
    animateTurn();
    tts.stop();
    if (activeBook.subtype === "epub") {
      if (!currentRendition?.currentLocation?.()?.atEnd) epubAwaitingMovement = false;
      void currentRendition?.next?.();
      return;
    }
    const nextPage = resolveAdjacentPdfPage(pageNumber, totalPages, pdfTwoPages && !pdfReflowMode, 1);
    if (nextPage > pageNumber) {
      pageNumber = nextPage;
      if (pdfReflowMode) {
        loadReflowPagesAround(pageNumber);
        scrollToPdfPage(pageNumber);
        syncPdfProgress(pageNumber);
      } else if (pdfFlowMode !== "page") {
        scrollToPdfPage(pageNumber);
      } else {
        pdfZoomAnchor = null;
        const viewer = document.querySelector<HTMLElement>(".book-viewer");
        if (viewer) viewer.scrollTop = 0;
        void renderPdfPage(pageNumber);
      }
    }
  }

  function jumpToSliderValue(value: number) {
    if (!activeBook || loading || error) return;
    tts.stop();
    if (activeBook.subtype === "epub") {
      const pct = Math.max(0, Math.min(1, value / 100));
      const cfi = currentBookRef?.locations?.length?.() ? currentBookRef?.locations?.cfiFromPercentage?.(pct) : null;
      if (cfi) {
        epubAwaitingMovement = false;
        void currentRendition?.display?.(cfi);
        return;
      }
      const href = resolveEpubDisplayTarget(currentBookRef?.spine, resolveEpubHrefFromPercentage(pct));
      if (href) {
        epubAwaitingMovement = false;
        void currentRendition?.display?.(href);
      }
      return;
    }
    pageNumber = Math.max(1, Math.min(totalPages, value));
    if (pdfReflowMode) {
      loadReflowPagesAround(pageNumber);
      scrollToPdfPage(pageNumber);
      syncPdfProgress(pageNumber);
    } else if (pdfFlowMode !== "page") {
      scrollToPdfPage(pageNumber);
    } else {
      void renderPdfPage(pageNumber);
    }
  }

  function setZoom(value: number) {
    const next = clampZoom(value);
    if (next === zoom) return;
    capturePdfZoomAnchor();
    updateSettings({ bookReaderZoom: next });
    void tick().then(reapplyPdfZoomAnchor);
  }

  function adjustZoom(delta: number) {
    setZoom(zoom + delta);
  }

  function resetZoom() {
    setZoom(1);
  }

  function toggleBookmark() {
    if (!activeBook) return;
    if (isBookmarked) {
      removeBookBookmark(activeBook.id);
      auditReader("books.reader.bookmark.removed");
      return;
    }

    const entry: Omit<BookBookmarkEntry, "savedAt"> = {
      bookId: activeBook.id,
      location: currentLocation,
      href: currentHref,
      pageIndex: activeBook.subtype === "pdf" ? pageNumber : null,
      progressPercent,
      label: currentSectionLabel ?? undefined,
    };
    addBookBookmark(entry);
    auditReader("books.reader.bookmark.added", {
      location: entry.location,
      href: entry.href,
      pageIndex: entry.pageIndex,
      label: entry.label ?? null,
    });
  }

  function flushBookProgress() {
    return flushBookLibraryPersistence();
  }

  async function flushBookProgressAfterBackTurn() {
    // Keep the rendition alive long enough to save the final page. If it never settles,
    // keep the last saved spot, never a speculative pre-layout anchor.
    const deadline = performance.now() + 1500;
    for (let task = epubBackTask; task; task = epubBackTask) {
      const result = await settleReaderOperation(task, Math.max(0, deadline - performance.now()));
      if (result.status === "timeout") {
        epubBackCloseTimedOut = true;
        break;
      }
      if (epubBackTask === task) break;
    }
    await flushBookProgress();
  }

  async function flushAndCloseBookReader() {
    if (inDetachedWindow) {
      const flushed = await settleReaderOperation(flushBookLibraryPersistence(), 1500);
      if (flushed.status === "rejected") reportProgressSaveError(flushed.error);
      else if (flushed.status === "timeout") reportProgressSaveError(new Error("Book progress relay timed out."));
      closeBookReader();
      return;
    }
    await flushBookProgressAfterBackTurn();
    closeBookReader();
  }

  function reportProgressSaveError(error: unknown) {
    epubBackCloseTimedOut = false;
    console.error(error);
    addToast({
      kind: "error",
      title: translate("feedback_readingProgressNotSaved"),
      body: translate("feedback_readingProgressRetryBody"),
    });
  }

  const inDetachedWindow = isDetachedReaderWindow();
  let detaching = false;

  async function detachReader() {
    const bookId = activeBook?.id ?? store.activeBookReaderId;
    if (detaching || !bookId) return;
    detaching = true;
    try {
      try { await flushBookLibraryPersistence(); }
      catch (error) { reportProgressSaveError(error); return; }
      try {
        const { openDetachedReader } = await import("../../lib/reader/detachedReaderHost");
        await openDetachedReader({ kind: "book", bookId }, activeBook?.title || "Epigraph");
      } catch (error) {
        console.error("Could not open the reader in a new window:", error);
        addToast({ kind: "error", title: translate("reader_detachFailed") });
        return;
      }
      requestClose("detached");
    } finally {
      detaching = false;
    }
  }

  function requestClose(reason = "user") {
    tts.stop();
    if (!auditCloseSent) {
      auditReader("books.reader.closed", { reason });
      auditCloseSent = true;
    }
    void flushAndCloseBookReader().catch(reportProgressSaveError);
  }

  $effect(() => {
    if (!autoScrolling || loading || error || !activeBook) return;
    const speed = store.settings.bookAutoScrollSpeed ?? 2;
    if (!isScrolled) {
      const timer = setInterval(() => {
        if (isPdf ? pageNumber >= totalPages : currentRendition?.currentLocation?.()?.atEnd) autoScrolling = false;
        else goNext();
      }, [60000, 45000, 30000, 20000, 10000][speed] ?? 30000);
      return () => clearInterval(timer);
    }
    const viewer = isPdf ? document.querySelector(".book-viewer") : hostEl?.querySelector(".epub-container");
    if (!viewer) return;
    let last = performance.now();
    let distance = 0;
    let frame = requestAnimationFrame(move);
    function move(now: number) {
      if (!viewer) return;
      distance += Math.min(now - last, 100) * ([12, 22, 35, 55, 85][speed] ?? 35) / 1000;
      last = now;
      if (distance >= 1) {
        const before = viewer.scrollTop;
        if (isSidewaysPdf) viewer.scrollLeft += Math.floor(distance);
        else viewer.scrollTop += Math.floor(distance);
        if (!isPdf && viewer.scrollTop !== before && !epubRestoring) epubAwaitingMovement = false;
        distance %= 1;
      }
      const reachedEnd = isSidewaysPdf
        ? viewer.scrollLeft + viewer.clientWidth >= viewer.scrollWidth - 1
        : viewer.scrollTop + viewer.clientHeight >= viewer.scrollHeight - 1;
      if (reachedEnd) autoScrolling = false;
      else frame = requestAnimationFrame(move);
    }
    return () => cancelAnimationFrame(frame);
  });

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (toolsOpen) { toolsOpen = false; return; }
      requestClose("keyboard");
      return;
    }
    if (isReaderControlKeyboardTarget(event.target)) return;
    noteEpubScrollInput(event);
    focusBookScroller(event);
    if (event.key === " " && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) autoScrolling = !autoScrolling;
      return;
    }
    const keybinds = store.settings.keybinds ?? DEFAULT_KEYBINDS;
    showUi();
    if (!isScrolled && isPlainScrollKey(event) && event.key.startsWith("Page")) {
      // A PDF page taller than the window is read to its end before the next one.
      const page = isPdf ? document.querySelector<HTMLElement>(".book-viewer") : null;
      const unread = !page ? 0 : event.key === "PageDown" ? page.scrollHeight - page.clientHeight - page.scrollTop : page.scrollTop;
      if (unread > 1) return;
      event.preventDefault();
      if (event.key === "PageDown") goNext();
      else goPrev();
      return;
    }
    if (event.key === "Backspace") {
      event.preventDefault();
      requestClose("keyboard");
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (isScrolled && activeBook?.subtype === "pdf") {
        const viewerEl = document.querySelector(".book-viewer");
        viewerEl?.scrollBy({ left: isSidewaysPdf ? -viewerEl.clientWidth * 0.85 : 0, top: isSidewaysPdf ? 0 : -viewerEl.clientHeight * 0.85, behavior: "smooth" });
      } else {
        goPrev();
      }
      return;
    }
    if (event.key === "ArrowRight" || event.key === " ") {
      event.preventDefault();
      if (isScrolled && activeBook?.subtype === "pdf") {
        const viewerEl = document.querySelector(".book-viewer");
        viewerEl?.scrollBy({ left: isSidewaysPdf ? viewerEl.clientWidth * 0.85 : 0, top: isSidewaysPdf ? 0 : viewerEl.clientHeight * 0.85, behavior: "smooth" });
      } else {
        goNext();
      }
      return;
    }
    if (event.ctrlKey && (event.key === "=" || event.key === "+")) {
      event.preventDefault();
      adjustZoom(ZOOM_STEP);
      return;
    }
    if (event.ctrlKey && event.key === "-") {
      event.preventDefault();
      adjustZoom(-ZOOM_STEP);
      return;
    }
    if (event.ctrlKey && event.key === "0") {
      event.preventDefault();
      resetZoom();
      return;
    }
    if (matchesKeybind(event, keybinds.toggleFullscreen)) {
      event.preventDefault();
      void toggleFullscreen();
      return;
    }
    if (matchesKeybind(event, keybinds.toggleBookmark)) {
      event.preventDefault();
      toggleBookmark();
      return;
    }
    if (matchesKeybind(event, keybinds.chapterLeft) || matchesKeybind(event, keybinds.chapterRight)) {
      event.preventDefault();
      openRelativeSection(matchesKeybind(event, keybinds.chapterLeft) ? -1 : 1);
    }
  }

  // Sync and library reloads hand back a fresh copy of the same book; only a different book or
  // file means reopening it, or the reader would jump back on every reload.
  const activeBookLoadKey = $derived(
    activeBook ? `${activeBook.id}|${activeBook.subtype}|${activeBook.assetPath}` : null,
  );
  // Settings are replaced as a whole on many unrelated changes; only the flow itself matters here.
  const activeBookReaderFlow = $derived(
    activeBook?.subtype === "pdf" && !pdfReflowMode
      ? pdfFlowMode === "page" ? "paginated" : "scrolled"
      : store.settings.bookReaderFlow,
  );

  $effect(() => {
    const key = activeBookLoadKey;
    const flow = activeBookReaderFlow;
    if (activeBook?.subtype === "epub") {
      spread;
      margin;
    }
    const host = hostEl;
    const canvas = canvasEl;
    const reflow = pdfReflowMode;
    if (!key) return;
    untrack(() => {
      const book = activeBook;
      if (!book) return;
      if (auditOpenBookId !== book.id) {
        auditOpenBookId = book.id;
        auditCloseSent = false;
        traceMediaAudit({
          event: "books.reader.opened",
          bookId: book.id,
          title: book.title,
          subtype: book.subtype,
        });
      }
      if (book.subtype === "epub" && !host) return;
      if (
        book.subtype === "pdf"
        && !canvas
        && !reflow
        && flow !== "scrolled"
      ) return;
      void loadActiveBook();
    });
  });

  $effect(() => {
    const book = activeBook;
    const rendition = currentRendition;
    const pdf = currentPdfDoc;
    const nextZoom = zoom;
    pdfReflowMode;
    if (book?.subtype === "epub" && rendition) {
      untrack(() => void applyEpubThemeKeepingPlace());
      return;
    }
    if (book?.subtype === "pdf" && pdf) {
      untrack(() => {
        const layoutKey = `${pdfDocumentGeneration}|${pdfReflowMode}|${pdfFlowMode}|${pdfTwoPages}`;
        const zoomOnly = pdfLayoutKey === layoutKey;
        pdfLayoutKey = layoutKey;
        if (pdfReflowMode) {
          // Reflowed text follows the type size, not the page zoom; stay where the reader is.
          if (zoomOnly) return;
          loadReflowPagesAround(pageNumber);
          void tick().then(() => scrollToPdfPage(pageNumber, "auto"));
          syncPdfProgress(pageNumber);
        } else {
          void renderPdfPage(pageNumber);
        }
      });
    }
  });

  $effect(() => {
    bookStyles;
    indent;
    proseContentWidth;
    bookTextSettings.fullWidth;
    proseTheme;
    proseFontSize;
    proseLineHeight;
    proseParagraphSpacing;
    proseFontFamily;
    proseTextAlign;
    prosePalette.text;
    prosePalette.surface;
    if (activeBook?.subtype === "epub" && currentRendition) {
      untrack(() => void applyEpubThemeKeepingPlace());
    }
  });

  $effect(() => {
    pdfFitMode;
    pdfDarkMode;
    pdfReflowMode;
    pdfReflowCleanBackgrounds;
    if (activeBook?.subtype === "pdf" && currentPdfDoc && pdfReflowMode) {
      untrack(() => {
        reflowedPages = [];
        reflowLoadingPages = new Set();
        loadReflowPagesAround(pageNumber);
      });
      return;
    }
    if (activeBook?.subtype === "pdf" && currentPdfDoc && !pdfReflowMode) {
      pdfFlowMode;
      pdfTwoPages;
      untrack(() => {
        if (pdfFlowMode === "page") void renderPdfPage(pageNumber);
        else void tick().then(() => scrollToPdfPage(pageNumber, "auto"));
      });
    }
  });

  $effect(() => {
    if (store.activeBookReaderId && !activeBook && booksLibraryReady) {
      requestClose("missing-book");
    }
  });

  onMount(() => {
    showUi();
    const unregisterCommands = registerReaderCommandHandler("book", onKey);
    const unregisterCloseGuard = registerReaderCloseGuard(flushBookProgressAfterBackTurn, reportProgressSaveError);
    window.addEventListener("pagehide", flushBookProgress);
    window.addEventListener("beforeunload", flushBookProgress);
    return () => {
      unregisterCommands();
      unregisterCloseGuard();
      window.removeEventListener("pagehide", flushBookProgress);
      window.removeEventListener("beforeunload", flushBookProgress);
      if (hideTimer) clearTimeout(hideTimer);
      void flushBookProgress();
      disposeReader();
    };
  });

  function handleViewerClick(e: MouseEvent) {
    if ((e.target as HTMLElement).closest("button, input, select, a")) return;

    if (isScrolled) return;

    const width = window.innerWidth;
    const x = e.clientX;
    if (x < width * 0.3) {
      e.stopPropagation();
      goPrev();
    } else if (x > width * 0.7) {
      e.stopPropagation();
      goNext();
    }
  }

  /** Keys scroll whatever has focus, and the book's scrolling box never gets it by itself. Hand it over before the browser acts on the key. */
  function focusBookScroller(event: KeyboardEvent) {
    if (!(isScrolled || isPdf) || event.shiftKey || !isPlainScrollKey(event)) return;
    const scroller = isPdf
      ? document.querySelector<HTMLElement>(".book-viewer")
      : hostEl?.querySelector<HTMLElement>(".epub-container");
    if (!scroller || document.activeElement === scroller) return;
    scroller.tabIndex = -1;
    scroller.focus({ preventScroll: true });
  }

  function isPlainScrollKey(event: KeyboardEvent): boolean {
    return !event.altKey && !event.ctrlKey && !event.metaKey
      && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key);
  }

  function noteEpubScrollInput(event: WheelEvent | TouchEvent | KeyboardEvent) {
    if (!event.isTrusted || epubRestoring || activeBook?.subtype !== "epub"
      || store.settings.bookReaderFlow !== "scrolled") return;
    if (event.type === "wheel") {
      const wheel = event as WheelEvent;
      if (wheel.ctrlKey || (!wheel.deltaX && !wheel.deltaY)) return;
    } else if (event.type === "touchmove") {
      if ((event as TouchEvent).touches.length !== 1) return;
    } else if (!isPlainScrollKey(event as KeyboardEvent)) return;
    epubAwaitingMovement = false;
  }

  function handleViewerWheel(event: WheelEvent) {
    if (activeBook?.subtype === "epub") {
      noteEpubScrollInput(event);
      return;
    }
    if (activeBook?.subtype !== "pdf") return;
    const viewer = event.currentTarget as HTMLElement;
    if (isSidewaysPdf) {
      if (!event.deltaX && event.deltaY) {
        event.preventDefault();
        viewer.scrollBy({ left: event.deltaY, behavior: "auto" });
      }
      return;
    }
    if (!pdfReflowMode) return;
    if (event.deltaY < 0 && viewer.scrollTop < 96) {
      void loadPreviousReflowPages();
      return;
    }
    if (event.deltaY > 0 && viewer.scrollHeight - viewer.scrollTop - viewer.clientHeight < 720) {
      loadNextReflowPages();
    }
  }

  function scheduleDominantPdfProgress() {
    if (visiblePdfProgressRafId !== null) return;
    visiblePdfProgressRafId = requestAnimationFrame(() => {
      visiblePdfProgressRafId = null;
      if (loading || Date.now() < suspendReflowProgressUntil) return;
      const dominantPage = selectDominantReaderPage(visiblePdfPages.values());
      if (dominantPage !== null) syncPdfProgress(dominantPage);
    });
  }

  function trackPdfPageVisibility(pageNum: number, entry: IntersectionObserverEntry) {
    const viewerRect = (entry.target as Element).closest(".book-viewer")?.getBoundingClientRect();
    const rect = entry.boundingClientRect;
    const rootStart = isSidewaysPdf
      ? Math.max(0, viewerRect?.left ?? 0)
      : Math.max(0, viewerRect?.top ?? 0);
    const rootEnd = isSidewaysPdf
      ? Math.min(window.innerWidth, viewerRect?.right ?? window.innerWidth)
      : Math.min(window.innerHeight, viewerRect?.bottom ?? window.innerHeight);
    const pageStart = isSidewaysPdf ? rect.left : rect.top;
    const pageEnd = isSidewaysPdf ? rect.right : rect.bottom;
    const pageSize = isSidewaysPdf ? rect.width : rect.height;
    const visiblePixels = Math.max(0, Math.min(pageEnd, rootEnd) - Math.max(pageStart, rootStart));
    const denominator = Math.max(1, Math.min(pageSize, rootEnd - rootStart));
    if (visiblePixels <= 0) {
      visiblePdfPages.delete(pageNum);
    } else {
      visiblePdfPages.set(pageNum, {
        pageNumber: pageNum,
        visibleRatio: visiblePixels / denominator,
        centerDistance: Math.abs(((pageStart + pageEnd) / 2) - ((rootStart + rootEnd) / 2)),
      });
    }
    scheduleDominantPdfProgress();
  }

  function forgetPdfPageVisibility(pageNum: number) {
    visiblePdfPages.delete(pageNum);
    if (visiblePdfPages.size === 0) {
      if (visiblePdfProgressRafId !== null) {
        cancelAnimationFrame(visiblePdfProgressRafId);
        visiblePdfProgressRafId = null;
      }
      return;
    }
    scheduleDominantPdfProgress();
  }

  type PdfPageParams = {
    pageNum: number;
    zoom: number;
    pdfFitMode: PdfFitMode;
    pdfFlowMode: PdfFlowMode;
    viewportGeneration: number;
    documentGeneration: number;
  };

  /** Fits the PDF pages to the reader again once it has settled on a new size, on the passage being read. */
  function refitPdfOnResize(node: HTMLElement) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // The outer width: a scrollbar that comes and goes with the page size must not start another fit.
    const measure = () => ({ width: node.offsetWidth, height: window.innerHeight });
    let fitted = measure();

    const observer = new ResizeObserver(() => {
      const size = measure();
      // A minimized window reports a sliver; the pages keep the size they come back to.
      if (size.width < 240 || size.height < 160) return;
      if (timer) clearTimeout(timer);
      timer = null;
      const refit = activeBook?.subtype === "pdf" && !pdfReflowMode && (
        (pdfFitMode !== "actual" && pdfFitMode !== "height" && size.width !== fitted.width)
        || ((pdfFitMode === "page" || pdfFitMode === "height") && size.height !== fitted.height)
      );
      if (!refit) {
        fitted = size;
        return;
      }
      capturePdfZoomAnchor();
      timer = setTimeout(() => {
        timer = null;
        fitted = measure();
        capturePdfZoomAnchor();
        pdfViewportGeneration += 1;
        if (pdfFlowMode === "page") void renderPdfPage(pageNumber);
        else void tick().then(reapplyPdfZoomAnchor);
      }, 140);
    });
    observer.observe(node);
    return {
      destroy() {
        observer.disconnect();
        if (timer) clearTimeout(timer);
      },
    };
  }

  function lazyRenderPdfPage(
    node: HTMLElement,
    params: PdfPageParams,
  ) {
    let observer: IntersectionObserver | null = null;
    let localRenderTask: any = null;
    let canvas: HTMLCanvasElement | null = null;
    let isIntersecting = false;
    let pageNum = params.pageNum;
    let renderGeneration = 0;

    // A page not drawn yet (or let go again) holds the height it will have, so the pages after it stay put.
    function reserveHeight(size = pdfPageSize) {
      if (!size || isSidewaysPdf) {
        node.style.minHeight = "";
        return;
      }
      const availableWidth = Math.max(320, (node.clientWidth || window.innerWidth) - 48);
      const availableHeight = Math.max(320, window.innerHeight - 150);
      const fitScale = resolvePdfFitScale(pdfFitMode, size.width, size.height, availableWidth, availableHeight);
      node.style.minHeight = `${size.height * Math.max(0.1, zoom) * Math.max(0.1, fitScale)}px`;
    }

    async function render() {
      if (!currentPdfDoc || canvas) return;
      const generation = ++renderGeneration;
      const token = loadToken;
      const documentRef = currentPdfDoc;
      const targetPage = pageNum;

      canvas = document.createElement("canvas");
      node.appendChild(canvas);

      try {
        const page = await documentRef.getPage(targetPage);
        if (
          generation !== renderGeneration
          || token !== loadToken
          || documentRef !== currentPdfDoc
          || !canvas?.isConnected
        ) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const nativeViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(320, (node.clientWidth || window.innerWidth) - 48);
        const availableHeight = Math.max(320, window.innerHeight - 150);
        const fitScale = resolvePdfFitScale(
          pdfFitMode,
          nativeViewport.width,
          nativeViewport.height,
          availableWidth,
          availableHeight,
        );
        const baseScale = Math.max(0.1, zoom) * Math.max(0.1, fitScale);
        const baseViewport = page.getViewport({ scale: baseScale });
        const dpr = window.devicePixelRatio || 1;
        const pixelRatio = dpr * dpr;
        const requestedPixels = baseViewport.width * baseViewport.height * pixelRatio;
        const pixelClamp = requestedPixels > MAX_PDF_CANVAS_PIXELS
          ? Math.sqrt(MAX_PDF_CANVAS_PIXELS / requestedPixels)
          : 1;
        const viewport = page.getViewport({ scale: baseScale * pixelClamp });

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        if (!isSidewaysPdf) node.style.minHeight = `${viewport.height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // The canvas has its new size now; keep the zoomed passage in view while the pages around it resize.
        reapplyPdfZoomAnchor();
        const renderTask = page.render({ canvasContext: ctx, viewport });
        localRenderTask = renderTask;
        await renderTask.promise;
      } catch (err: any) {
        if (err?.name !== "RenderingCancelledException") {
          console.error(err);
        }
      } finally {
        if (generation === renderGeneration) localRenderTask = null;
      }
    }

    function cleanup() {
      renderGeneration += 1;
      if (localRenderTask) {
        try {
          localRenderTask.cancel();
        } catch {}
        localRenderTask = null;
      }
      if (canvas) {
        canvas.remove();
        canvas = null;
      }
    }

    reserveHeight();
    observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        isIntersecting = entry.isIntersecting;
        trackPdfPageVisibility(pageNum, entry);
        if (isIntersecting) {
          void render();
        } else {
          cleanup();
        }
      });
    }, {
      rootMargin: "80% 80% 80% 80%",
      threshold: 0.05
    });

    observer.observe(node);

    return {
      update(nextParams: PdfPageParams) {
        forgetPdfPageVisibility(pageNum);
        params = nextParams;
        pageNum = nextParams.pageNum;
        cleanup();
        reserveHeight();
        if (isIntersecting) {
          void render();
        }
      },
      destroy() {
        observer?.disconnect();
        forgetPdfPageVisibility(pageNum);
        cleanup();
      }
    };
  }

  function lazyRenderReflowPage(node: HTMLElement, pageNum: number) {
    let observer: IntersectionObserver | null = null;

    observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        trackPdfPageVisibility(pageNum, entry);
        if (!entry.isIntersecting) return;
        if (pageNum >= (reflowPageNumbers[reflowPageNumbers.length - 1] ?? pageNum)) {
          loadNextReflowPages();
        }
      });
    }, {
      rootMargin: "45% 0px 65% 0px",
      threshold: 0.05,
    });

    observer.observe(node);

    return {
      update(nextPage: number) {
        forgetPdfPageVisibility(pageNum);
        pageNum = nextPage;
      },
      destroy() {
        observer?.disconnect();
        forgetPdfPageVisibility(pageNum);
      },
    };
  }

  function renderReflowImage(node: HTMLCanvasElement, objectId: string) {
    let cancelled = false;

    async function render() {
      if (!currentPdfDoc || objectId.startsWith("inline:")) return;
      const token = loadToken;
      const documentRef = currentPdfDoc;
      const sourcePage = Number(node.closest("[data-page]")?.getAttribute("data-page") ?? pageNumber);
      const page = await documentRef.getPage(sourcePage);
      if (cancelled || token !== loadToken || documentRef !== currentPdfDoc) return;
      const image = await new Promise<any>((resolve) => {
        try {
          if (page.objs?.has?.(objectId)) {
            resolve(page.objs.get(objectId));
            return;
          }
          page.objs?.get?.(objectId, resolve);
        } catch {
          resolve(null);
        }
      });
      if (cancelled || token !== loadToken || documentRef !== currentPdfDoc || !image) return;
      const width = Number(image.width ?? image.bitmap?.width ?? node.width);
      const height = Number(image.height ?? image.bitmap?.height ?? node.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
      const ctx = node.getContext("2d");
      if (!ctx) return;
      node.width = width;
      node.height = height;
      node.style.aspectRatio = `${width} / ${height}`;

      if (image.bitmap) {
        ctx.drawImage(image.bitmap, 0, 0, width, height);
        return;
      }

      const data = image.data;
      if (!data || typeof data.length !== "number") return;
      const rgba = new Uint8ClampedArray(width * height * 4);
      if (data.length >= width * height * 4) {
        rgba.set(data.slice(0, rgba.length));
      } else {
        for (let source = 0, target = 0; source < data.length && target < rgba.length; source += 3, target += 4) {
          rgba[target] = data[source] ?? 0;
          rgba[target + 1] = data[source + 1] ?? rgba[target];
          rgba[target + 2] = data[source + 2] ?? rgba[target];
          rgba[target + 3] = 255;
        }
      }
      ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
    }

    void render();

    return {
      update(nextObjectId: string) {
        objectId = nextObjectId;
        void render();
      },
      destroy() {
        cancelled = true;
      },
    };
  }

  onDestroy(() => {
    void flushBookProgress();
    tts.destroy();
    if (auditOpenBookId && !auditCloseSent) {
      auditReader("books.reader.closed", { reason: translate("ui_destroy") });
      auditCloseSent = true;
    }
    ++loadToken;
    disposeReader();
  });
</script>

{#snippet flowControl()}
  <div class="rp-row">
    <span class="rp-k">{$_("ui_flow")}</span>
    <div class="rp-seg">
      {#each ["paginated", "scrolled"] as const as flow (flow)}
        {@const on = isPdf ? (pdfFlowMode === "page") === (flow === "paginated") : store.settings.bookReaderFlow === flow}
        <button type="button" class:on aria-pressed={on}
          onclick={() => updateSettings(isPdf && store.settings.pdfFlowMode
            ? { pdfFlowMode: flow === "paginated" ? "page" : "scroll" }
            : { bookReaderFlow: flow })}>
          {flow === "paginated" ? $_("bookDetail_page") : $_("ui_scroll")}
        </button>
      {/each}
    </div>
  </div>
{/snippet}

<ReaderHud
  bind:toolsOpen={toolsOpen}
  bind:inspectorTab
  inspectorTabs={bookInspectorTabs}
  readerKind="book"
  scrollable={isScrolled}
  {autoScrolling}
  inspectorActionPlaying={inspectorTab === "voice" && speaking}
  inspectorActionLabel={inspectorTab === "voice" && speaking ? $_("reader_panel_playing")
    : inspectorTab === "text" ? $_("ui_reset")
    : inspectorTab === "layout" ? "EPUB"
    : inspectorTab === "page" ? (totalPages === 1 ? $_("books_pageCountOne") : $_("bookDetail_pageCount", { count: totalPages }))
    : ""}
  oninspectoraction={inspectorTab === "text" ? () => editBook(panelPatch(bookReaderSettings.ownTextSettings ? "book" : "novel", nightLook)) : undefined}
  onallsettings={inDetachedWindow ? undefined : () => openPanelSettings()}
  speechPlaying={ttsStateVersion >= 0 && tts.state.isPlaying}
  speechActive={ttsStateVersion >= 0 && (tts.state.isPlaying || tts.state.isPaused)}
  zoom={{ value: zoom, min: ZOOM_MIN, max: ZOOM_MAX, step: ZOOM_STEP, label: `${zoomPct}%`, set: setZoom }}
  title={activeBook?.title ?? $_("ui_book")}
  chapterTitle={bookChapterTitle}
  progressLabel={progressLabel}
  {progressNote}
  scrubTip={activeBook?.subtype === "epub" ? (value) => `${value}%` : undefined}
  sliderValue={sliderValue}
  sliderMax={sliderMax}
  sliderPct={sliderPct}
  bookmarkPct={currentBookmark ? bookmarkPct : null}
  isBookmarked={isBookmarked}
  prevChapterLabel={adjacentBookChapters.prev?.label}
  nextChapterLabel={adjacentBookChapters.next?.label}
  prevChapterDisabled={loading || !adjacentBookChapters.prev}
  nextChapterDisabled={loading || !adjacentBookChapters.next}
  uiVisible={uiVisible}
  chapterActionLabel={$_("detail_contents")}
  chapterCountLabel={progressLabel}
  chapterEmptyLabel={activeBook?.subtype === "pdf" ? $_("reader_panel_noOutline") : $_("reader_panel_noContents")}
  chapterItems={bookSectionItems}
  chapterFooterLabel={$_("reader_panel_sections", { count: bookSectionItems.length })}
  onchapterselect={selectBookSection}
  onMouseMove={showUi}
  onHudMouseEnter={keepHudVisible}
  onHudMouseLeave={releaseHudVisibility}
  onclose={() => requestClose("toolbar")}
  ondetach={inDetachedWindow ? undefined : detachReader}
  onprevchapter={() => adjacentBookChapters.prev?.go()}
  onnextchapter={() => adjacentBookChapters.next?.go()}
  onjump={jumpToSliderValue}
  onbookmark={toggleBookmark}
>
  {#snippet bottomAction()}
    <TtsControls controller={tts} inline />
  {/snippet}
  {#snippet settingsLead()}
    <AutoScrollControls book bind:active={autoScrolling} speed={store.settings.bookAutoScrollSpeed ?? 2}
      setSpeed={bookAutoScrollSpeed => updateSettings({ bookAutoScrollSpeed })} />
  {/snippet}
  {#snippet settingsPopover()}
    {#if inspectorTab === "search"}
      <section class="reader-book-search" aria-label={$_("reader_panel_searchBook")}>
        <form onsubmit={(event) => { event.preventDefault(); void findInBook(); }}>
          <label class="rp-field">
            <MagnifyingGlass size={13} />
            <input type="search" aria-label={$_("reader_panel_searchBook")} placeholder={$_("reader_panel_searchBook")} bind:value={findQuery} maxlength={180}
              {@attach (field: HTMLInputElement) => field.focus({ preventScroll: true })}
              oninput={() => { findRun += 1; findStatus = "idle"; findMatches = []; }} />
          </label>
          <button class="rp-field-go" type="submit" disabled={!findQuery.trim() || loading}>{$_("shell_search")}</button>
        </form>
        {#if findStatus === "searching"}<p role="status">{$_("reader_panel_searching")}</p>{/if}
        {#if findStatus === "error"}<p role="alert">{$_("reader_panel_searchError")}</p>{/if}
        {#if findStatus === "done" && !findMatches.length}<p role="status">{$_("ui_noResults")}</p>{/if}
        {#each findMatches as match, index (index)}
          <button class="reader-book-match" type="button" onclick={() => openSearchMatch(match)}>
            <strong>{match.label}</strong><span>{match.excerpt}</span>
          </button>
        {/each}
      </section>
    {:else if inspectorTab === "voice"}
      {#if isPdf && !isReflow}
        <div class="rp-panel">
          <p class="rp-note">{$_("reader_panel_pdfTextHint")}</p>
          <div class="rp-row"><span class="rp-k">{$_("ui_reflow")}</span>
            <Switch label={$_("ui_reflow")} checked={false} onchange={pdfReflowMode => updateSettings({ pdfReflowMode })} />
          </div>
        </div>
      {:else}
        <TtsControls controller={tts} nextTip={$_("reader_panel_nextChapterBookHint")} showNext={!isPdf && Boolean(adjacentBookChapters.next)} />
      {/if}
    {:else if inspectorTab === "reading"}
      <div class="rp-panel">
        <div class="rp-rows">
          <div class="rp-row"><span class="rp-k">{$_("reader_panel_pageNumber")}</span>
            <Switch label={$_("reader_panel_pageNumber")} checked={store.settings.readerChrome?.book?.numbers ?? true}
              onchange={numbers => updateSettings({ readerChrome: { ...store.settings.readerChrome, book: readerChromeSettings("book", { ...store.settings.readerChrome?.book, numbers }) } })} />
          </div>
          {#if !isScrolled}
            <div class="rp-row"><span class="rp-k">{$_("reader_panel_animateTurns")}</span>
              <Switch label={$_("reader_panel_animateTurns")} checked={store.settings.bookAnimateTurns ?? false} onchange={bookAnimateTurns => updateSettings({ bookAnimateTurns })} />
            </div>
          {/if}
        </div>
      </div>
    {:else if inspectorTab === "page" || (isPdf && !isReflow)}
      <div class="rp-panel">
        <div class="rp-rows">
          <div class="rp-row"><span class="rp-k">{$_("ui_reflow")}</span>
            <Switch label={$_("ui_reflow")} checked={pdfReflowMode} onchange={pdfReflowMode => updateSettings({ pdfReflowMode })} />
          </div>
          {#if isReflow}
            <div class="rp-row"><span class="rp-k">{$_("reader_panel_cleanBackground")}</span>
              <Switch label={$_("reader_panel_cleanBackground")} checked={pdfReflowCleanBackgrounds} onchange={pdfReflowCleanBackgrounds => updateSettings({ pdfReflowCleanBackgrounds })} />
            </div>
          {:else}
            <div class="rp-row"><span class="rp-k">{$_("ui_darkPdf")}</span>
              <Switch label={$_("ui_darkPdf")} checked={pdfDarkMode} onchange={pdfDarkMode => updateSettings({ pdfDarkMode })} />
            </div>
          {/if}
        </div>
        {#if isReflow}
          <ReaderPanelSlider label={$_("ui_imageSize")} valueLabel={Math.round(pdfReflowIllustrationScale * 100) + "%"} value={pdfReflowIllustrationScale}
            min={0.5} max={2} step={0.1} oninput={n => updateIllustrationScale(n - pdfReflowIllustrationScale)} />
        {:else}
          <!-- how the page sits: fit, zoom and flow in one group (reader-panels mockup, PDF Page tab) -->
          <div class="rp-rows">
            <div class="rp-row"><span class="rp-k">{$_("reader_panel_fit")}</span>
              <div class="rp-seg">
                {#each pdfFitMode === "height" ? ["width", "height", "page", "actual"] : ["width", "page", "actual"] as fit (fit)}
                  <button type="button" class:on={pdfFitMode === fit} aria-pressed={pdfFitMode === fit} onclick={() => updateSettings({ pdfFitMode: fit as PdfFitMode })}>{readerValueLabel(PDF_FIT_LABEL_KEYS, fit, $_)}</button>
                {/each}
              </div>
            </div>
            <div class="rp-row" title={$_("reader.zoomScrollHint", { label: $_("ui_zoom") })}><span class="rp-k">{$_("ui_zoom")}</span>
              <div class="rp-num">
                <button type="button" aria-label={$_("ui_zoom") + " −"} disabled={zoom <= ZOOM_MIN} onclick={() => adjustZoom(-ZOOM_STEP)}>−</button>
                <b>{zoomPct}%</b>
                <button type="button" aria-label={$_("ui_zoom") + " +"} disabled={zoom >= ZOOM_MAX} onclick={() => adjustZoom(ZOOM_STEP)}>+</button>
              </div>
            </div>
            {@render flowControl()}
          </div>
        {/if}
      </div>
    {:else}
      <ProsePanel kind="book" novelText={!bookReaderSettings.ownTextSettings} tab={inspectorTab} change={editBook} reflow={isReflow} openSettings={inDetachedWindow ? undefined : openPanelSettings} />
    {/if}
  {/snippet}

  <div
    class="viewer book-viewer"
    data-mark={ttsStateVersion >= 0 ? tts.state.mark : undefined}
    data-reader-filter={bookLook.colorFilter}
    class:pdf={activeBook?.subtype === "pdf"}
    class:pdf-dark={pdfDarkMode}
    class:pdf-reflow={pdfReflowMode}
    class:pdf-sideways={isSidewaysPdf}
    class:spread
    class:epub-scrolled={store.settings.bookReaderFlow === "scrolled"}
    class:full-width-panel={bookTextSettings.fullWidth}
    style={`--book-indent:${indent ?? 0}em;--book-margin:${margin ?? 0}px;--prose-page-bg:${prosePalette.bg};--prose-bg:${prosePalette.surface};--prose-text:${prosePalette.text};--prose-content-width:${proseContentWidth}px;--prose-font-family:${proseFontFamily};--prose-font-size:${proseFontSize}px;--prose-line-height:${proseLineHeight};--prose-paragraph-spacing:${proseParagraphSpacing}em;--prose-text-align:${proseTextAlign};--pdf-reflow-image-scale:${pdfReflowIllustrationScale};`}
    onclick={handleViewerClick}
    onwheel={handleViewerWheel}
    ontouchmove={noteEpubScrollInput}
    use:refitPdfOnResize
    role="presentation"
  >
    {#if waitingForBookHydration}
      <div class="center-overlay">
        <CircleNotch size={20} weight="light" class="anim-spin" style="color:var(--text-faint)" />
      </div>
    {/if}

    {#if activeBook?.subtype === "epub"}
      <div class="epub-host" bind:this={hostEl}></div>
    {:else if activeBook?.subtype === "pdf"}
      {#if pdfReflowMode}
        <div class="pdf-reflow-stage">
          {#each reflowPageNumbers as pageNum (pageNum)}
            {@const page = getReflowPage(pageNum)}
            <section class="pdf-reflow-page" data-page={pageNum} use:lazyRenderReflowPage={pageNum}>
              {#if page}
                {#if page.elements.length}
                  {#each page.elements as element, index (getReflowElementKey(pageNum, index))}
                    {#if element.type === "heading"}
                      <svelte:element this={`h${element.level}`} id={getReflowElementKey(pageNum, index)}>{element.text}</svelte:element>
                    {:else if element.type === "paragraph"}
                      <p id={getReflowElementKey(pageNum, index)}>{element.text}</p>
                    {:else if element.type === "image"}
                      <figure class="pdf-reflow-figure" id={getReflowElementKey(pageNum, index)}>
                        <canvas
                          aria-label={$_("reader_illustrationFromPage", { page: pageNum })}
                          width={element.width}
                          height={element.height}
                          style={`aspect-ratio:${element.width}/${element.height}`}
                          use:renderReflowImage={element.objectId}
                        ></canvas>
                      </figure>
                    {/if}
                  {/each}
                {:else}
                  <div class="pdf-reflow-empty" aria-label={$_("reader.blankPdfPage", { page: pageNum })}></div>
                {/if}
              {:else}
                <div class="pdf-reflow-placeholder">
                  <CircleNotch size={18} weight="light" class="anim-spin" />
                </div>
              {/if}
            </section>
          {/each}
        </div>
      {:else if pdfFlowMode !== "page"}
        <div class="pdf-scroll-stage" class:sideways={isSidewaysPdf}>
          {#if pdfTwoPages}
            {#each pdfPageGroups as pages (pages[0])}
              <div class="pdf-page-spread">
                {#each pages as pageNum (pageNum)}
                  <div class="pdf-page-wrapper" data-page={pageNum} use:lazyRenderPdfPage={{ pageNum, zoom, pdfFitMode, pdfFlowMode, viewportGeneration: pdfViewportGeneration, documentGeneration: pdfDocumentGeneration }}>
                    <!-- Canvas is dynamically appended in the lazyRenderPdfPage action -->
                  </div>
                {/each}
              </div>
            {/each}
          {:else}
            {#each Array.from({ length: totalPages }, (_, i) => i + 1) as pageNum (pageNum)}
              <div class="pdf-page-wrapper" data-page={pageNum} use:lazyRenderPdfPage={{ pageNum, zoom, pdfFitMode, pdfFlowMode, viewportGeneration: pdfViewportGeneration, documentGeneration: pdfDocumentGeneration }}>
                <!-- Canvas is dynamically appended in the lazyRenderPdfPage action -->
              </div>
            {/each}
          {/if}
        </div>
      {:else}
        <div class="pdf-stage" class:two-pages={pdfTwoPages}>
          <canvas bind:this={canvasEl}></canvas>
          {#if pdfTwoPages && pdfSpreadStartPage < totalPages}
            <canvas bind:this={canvasSecondaryEl}></canvas>
          {/if}
        </div>
      {/if}
    {/if}

    {#if loading}
      <div class="center-overlay">
        <CircleNotch size={20} weight="light" class="anim-spin" style="color:var(--text-faint)" />
      </div>
    {/if}
    {#if error}
      <div class="center-overlay error-stack">
        <NocturneState
          layout="center"
          tone="danger"
          icon="warning"
          eyebrow={$_("ui_reader")}
          title={$_("bookDetail_errors_couldNotOpen")}
          body={error}
          actions={[{ label: $_("downloads_actions_retry"), kind: "primary", onClick: loadActiveBook }]}
        />
      </div>
    {/if}
  </div>
  {#if bookLook.customTint}
    <div
      class="book-tint"
      aria-hidden="true"
      style:background={bookLook.customTintColor}
      style:--tint-opacity={bookLook.customTintOpacity}
      style:mix-blend-mode={bookLook.customTintBlend}
    ></div>
  {/if}
</ReaderHud>

<style>
  /* the chapter list's hairline field and quiet rows: the field opens 18px under the head, where every tab's first row
     starts, and each match keeps the rows' 10px inset */
  .reader-book-search { padding-top: 14px; }
  .reader-book-search form { display: flex; gap: 12px; align-items: center; margin: 0 0 8px; }
  .reader-book-search .reader-book-match {
    display: grid; gap: 2px; width: calc(100% + 20px); margin-inline: -10px; padding: 8px 10px; border: 0; border-radius: var(--ep-radius-md);
    background: transparent; font: inherit; text-align: start; overflow-wrap: anywhere; cursor: default;
  }
  .reader-book-match strong { color: var(--ep-ink-1); font-size: 13px; font-weight: 500; line-height: 18px; }
  .reader-book-match span { color: var(--ep-ink-2); font-size: 12px; line-height: 17px; }
  .reader-book-search p { margin: 0; padding: 8px 0; color: var(--ep-ink-3); font-size: 12px; }
  .reader-book-search .reader-book-match:hover strong { color: var(--ep-accent); }

  .book-viewer {
    flex: 1;
    overflow: hidden;
    display: flex;
    align-items: stretch;
    justify-content: center;
    position: relative;
    background: var(--component-reader-core-prose-panel-bg);
    color: var(--component-reader-core-book-viewer-fg);
    outline: none; /* focused only so the arrow and page keys scroll it */
  }

  /* The page changes with the ink, as in the novel reader; the tint stays put over it. */
  .book-viewer[data-reader-filter="gray"] { filter: grayscale(1); }
  .book-viewer[data-reader-filter="invert"] { filter: invert(1); }
  .book-viewer[data-reader-filter="sepia"] { filter: sepia(0.65); }
  .book-tint { position: absolute; inset: 0; pointer-events: none; opacity: var(--tint-opacity); }

  .book-viewer.pdf {
    overflow: auto;
    align-items: flex-start;
    padding: var(--sp-5) 0;
  }

  .book-viewer.pdf.pdf-sideways {
    scroll-snap-type: x proximity;
  }

  /* the page itself, as in the novel reader: no card, the text set 92px down in the 760px column */
  .epub-host {
    box-sizing: border-box;
    width: min(var(--prose-content-width, 760px), 100%);
    height: 100%;
    margin: 0;
    padding: 92px 0 96px;
    color: var(--component-reader-core-epub-fg);
    overflow: hidden;
  }

  .book-viewer.spread .epub-host {
    width: min(calc(2 * var(--prose-content-width, 760px)), 100%);
  }

  .book-viewer.epub-scrolled .epub-host {
    padding: 0;
  }

  /* epub.js scrolls its own container; the reader's rail already shows where you are */
  .epub-host :global(.epub-container) {
    scrollbar-width: none;
    outline: none; /* focused only so the arrow and page keys scroll it */
    /* epub.js moves the scroll itself when a chapter loads above; the browser doing it too skipped half a chapter */
    overflow-anchor: none;
  }

  .pdf-stage {
    display: flex;
    justify-content: center;
    min-width: 100%;
  }

  .pdf-stage canvas {
    display: block;
    background: var(--component-reader-core-pdf-page-bg);
    border-radius: var(--component-reader-core-pdf-page-radius);
  }

  /* Inverted with the page in dark mode, the page shadow would glow gray around the canvas. */
  .book-viewer:not(.pdf-dark) .pdf-stage canvas {
    box-shadow: var(--component-reader-core-pdf-page-shadow);
  }

  .pdf-stage.two-pages {
    align-items: flex-start;
    gap: var(--sp-4);
  }

  .book-viewer.pdf-dark .pdf-stage canvas,
  .book-viewer.pdf-dark :global(.pdf-page-wrapper canvas) {
    filter: invert(1) hue-rotate(180deg) contrast(0.92);
  }

  .center-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }

  .error-stack {
    pointer-events: auto;
    flex-direction: column;
    gap: var(--sp-3);
    background: var(--component-reader-core-error-overlay-bg);
  }

  /* Full Width Reading Panel */
  .book-viewer.full-width-panel .epub-host {
    width: 100%;
    max-width: 100%;
  }

  .book-viewer.full-width-panel .pdf-scroll-stage,
  .book-viewer.full-width-panel .pdf-stage,
  .book-viewer.full-width-panel .pdf-reflow-stage {
    width: 100%;
    max-width: 100%;
    padding: 0;
  }

  .pdf-reflow-stage {
    width: min(var(--prose-content-width, 760px), calc(100% - 32px));
    margin: 0 auto;
    padding-block: clamp(64px, 7vw, 84px) clamp(48px, 6vw, 72px);
    padding-inline: var(--book-margin);
    color: var(--component-reader-core-pdf-reflow-fg);
    font-family: var(--prose-font-family, Georgia, serif);
  }

  .pdf-reflow-page {
    min-height: 48px;
    padding: 0;
    scroll-margin-top: 72px;
  }

  .pdf-reflow-page + .pdf-reflow-page {
    margin-top: var(--prose-paragraph-spacing, 1.1em);
  }

  .pdf-reflow-page :is(h1, h2, h3) {
    max-width: 100%;
    margin: 1.7em 0 0.75em;
    color: var(--component-reader-core-pdf-reflow-fg);
    font-family: var(--prose-font-family, Georgia, serif);
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0;
    text-align: var(--prose-text-align, left);
  }

  .pdf-reflow-page h1 {
    font-size: calc(var(--prose-font-size, 18px) * 1.75);
  }

  .pdf-reflow-page h2,
  .pdf-reflow-page h3 {
    font-size: calc(var(--prose-font-size, 18px) * 1.28);
  }

  .book-viewer[data-mark="dim"]:has(:global(.tts-active-segment)) .pdf-reflow-page :global(:is(p, h1, h2, h3):not(.tts-active-segment)) { opacity: var(--component-reader-core-disabled-step-opacity); }
  .book-viewer[data-mark="highlight"] :global(.tts-active-segment) { background: var(--ep-accent-soft); }
  .book-viewer[data-mark="underline"] :global(.tts-active-segment) { text-decoration: underline; }

  .pdf-reflow-page p {
    text-indent: var(--book-indent);
    margin: 0 0 var(--prose-paragraph-spacing, 1.1em);
    color: var(--component-reader-core-pdf-reflow-fg);
    font-family: var(--prose-font-family, Georgia, serif);
    font-size: var(--prose-font-size, 18px);
    line-height: var(--prose-line-height, 1.75);
    letter-spacing: 0;
    text-align: var(--prose-text-align, left);
    overflow-wrap: anywhere;
  }

  .pdf-reflow-figure {
    display: flex;
    justify-content: center;
    width: min(calc(100vw - 40px), calc(min(var(--prose-content-width, 760px), 760px) * var(--pdf-reflow-image-scale, 1)));
    margin: clamp(18px, 4vw, 40px) 0;
    margin-left: 50%;
    transform: translateX(-50%);
  }

  .pdf-reflow-figure canvas {
    display: block;
    width: 100%;
    height: auto;
    max-height: calc(86vh * var(--pdf-reflow-image-scale, 1));
    object-fit: contain;
    background: transparent;
    border-radius: var(--component-reader-core-pdf-figure-radius);
  }

  .pdf-reflow-placeholder,
  .pdf-reflow-empty {
    min-height: 64px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--component-reader-core-pdf-placeholder-fg);
  }

  /* PDF Scrolled Continuous Reading Mode */
  .pdf-scroll-stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-4);
    width: 100%;
    height: auto;
    padding: var(--sp-4) 0;
  }

  .pdf-scroll-stage.sideways {
    flex-direction: row;
    align-items: stretch;
    width: 100%;
    min-width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: var(--sp-4);
  }

  .pdf-scroll-stage.sideways > .pdf-page-wrapper,
  .pdf-scroll-stage.sideways > .pdf-page-spread {
    flex: 0 0 100%;
    width: 100%;
    max-width: 100%;
    height: 100%;
    min-height: 0;
    scroll-snap-align: start;
  }

  .pdf-page-spread {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-4);
    width: 100%;
    min-height: 500px;
  }

  .pdf-page-spread .pdf-page-wrapper {
    box-sizing: border-box;
    flex: 0 1 calc(50% - var(--sp-2));
    width: calc(50% - var(--sp-2));
    min-width: 0;
  }

  /* facing pages meet at the middle of the window, as they do in page mode */
  .pdf-page-spread .pdf-page-wrapper:first-child:not(:only-child) {
    justify-content: flex-end;
  }

  .pdf-page-spread .pdf-page-wrapper:last-child:not(:only-child) {
    justify-content: flex-start;
  }

  .pdf-scroll-stage.sideways .pdf-page-spread {
    min-height: 0;
  }

  .pdf-scroll-stage.sideways > .pdf-page-wrapper {
    min-height: 0;
  }

  .pdf-scroll-stage.sideways .pdf-page-spread .pdf-page-wrapper {
    min-height: 0;
    height: 100%;
  }

  .pdf-page-wrapper {
    display: flex;
    justify-content: center;
    align-items: center;
    width: 100%;
    min-height: 500px;
    /* Reduced motion gives everything a tiny transition; the reserved height has to count at once. */
    transition-property: none;
    position: relative;
  }

  :global(.pdf-page-wrapper canvas) {
    display: block;
    background: var(--component-reader-core-pdf-page-bg);
    border-radius: var(--component-reader-core-pdf-page-radius);
  }

  .book-viewer:not(.pdf-dark) :global(.pdf-page-wrapper canvas) {
    box-shadow: var(--component-reader-core-pdf-page-compact-shadow);
  }
</style>
