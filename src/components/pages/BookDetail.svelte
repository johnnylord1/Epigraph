<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import {
    ArrowsLeftRight,
    BookOpen,
    BookmarkSimple,
    CaretDown,
    Check,
    CheckCircle,
    FolderOpen,
    FolderSimplePlus,
    DotsThree,
    MagnifyingGlass,
    Play,
    Target,
    Trash,
    X,
  } from "phosphor-svelte";
  import {
    addToast,
    getBookProgress,
    openBookReader,
    removeBook,
    replaceBookProgress,
    setActiveBookId,
    store,
    updateSettings,
    upsertBook,
  } from "../../store/state.svelte";
  import { _, translate as t } from "../../lib/i18n/runtime";
  import { currentAppLocale, formatAppDate } from "../../lib/i18n/format";
  import type { BooksCategory } from "../../store/state.svelte";
  import {
    getBookSectionCount,
    getBookSectionsSummary,
    findBookSectionIndex,
  } from "../../lib/books/summary";
  import type { BookEntry, BookProgress, BookSectionSummaryItem } from "../../lib/books/types";
  import { createPdfPageHref, parsePdfPageHref } from "../../lib/books/pdf";
  import { BookAssetResolver } from "../../lib/books/assets";
  import { getBookProgressPrecision, resolveBookResumeTarget, resolveEpubDisplayTarget } from "../../lib/books/progress";
  import {
    classifyBookRuntimeFailure,
    probeBookRuntimeSource,
    resolveBookRuntimeSource,
    type BookRuntimeProbeEvidence,
    type BookRuntimeRequestKind,
    type BookRuntimeStage,
  } from "../../lib/books/runtime";
  import { hasBookLocalAsset } from "../../lib/books/availability";
  import { presentBook } from "../../lib/books/presentation";
  import { mediaAuditEnabled, traceMediaAudit } from "../../lib/mediaAudit";
  import { peekPersistedBookEntry, peekPersistedBookProgress } from "../../lib/books/libraryState";
  import { removeUnusedBookAssets, revealBookFile } from "../../lib/books/storage";
  import { createBooksCategory, sortBooksCategories, toggleBookCategoryAssignment } from "../../lib/library/domainCategories";
  import NocturneState from "../shared/NocturneState.svelte";
  import NovelTrackingPanel from "../shared/NovelTrackingPanel.svelte";
  import SeriesDetailV3Shell from "../shared/SeriesDetailV3Shell.svelte";
  import { openMigrationDialog } from "./migrationLayer.svelte";
  import { getServerAuthHeader } from "../../lib/client";
  import { requiresAuthenticatedMediaFetch } from "../../lib/imageCache";

  const SECTIONS_PER_PAGE = 25;
  let epubFactoryPromise: Promise<typeof import("epubjs").default> | null = null;

  function loadEpubFactory() {
    epubFactoryPromise ??= import("epubjs").then((module) => module.default);
    return epubFactoryPromise;
  }

  type SectionFilter = "all" | "unread" | "read" | "bookmarked" | "current";
  type BookSectionView = BookSectionSummaryItem & {
    sectionNumber: number;
    progressPercent: number;
    pageNumber: number | null;
    isRead: boolean;
    isCurrent: boolean;
    isBookmarked: boolean;
  };

  let previewing = $state(false);
  let previewLoading = $state(false);
  let previewError: string | null = $state(null);
  let previewHost = $state<HTMLDivElement | null>(null);
  let currentBookRef: any = null;
  let currentRendition: any = null;
  let currentPreviewObjectUrl: string | null = null;
  let currentPreviewStage = $state<BookRuntimeStage>("idle");
  let currentPreviewSourceUrl = $state<string | null>(null);
  let currentPreviewProbe = $state<BookRuntimeProbeEvidence | null>(null);
  let sectionPage = $state(1);
  let coverBroken = $state(false);
  let trackingOpen = $state(false);
  let sectionSortDir: "asc" | "desc" = $state("asc");
  let contentsMenuOpen = $state(false);
  let contentsMenuHost: HTMLDivElement | undefined = $state(undefined);

  function closeContentsMenu(event: MouseEvent | KeyboardEvent) {
    if (!contentsMenuOpen) return;
    if (event instanceof KeyboardEvent) {
      if (event.key === "Escape") contentsMenuOpen = false;
      return;
    }
    if (event.target instanceof Node && !contentsMenuHost?.contains(event.target)) contentsMenuOpen = false;
  }
  let showSectionSearch = $state(false);
  let sectionSearchInput: HTMLInputElement | undefined = $state(undefined);
  let sectionSearchButton: HTMLButtonElement | undefined = $state(undefined);

  async function openSectionSearch() {
    showSectionSearch = true;
    await tick();
    sectionSearchInput?.focus();
  }

  async function closeSectionSearch(event: KeyboardEvent) {
    if (event.key !== "Escape" || !showSectionSearch) return;
    const restoreFocus = filteredSections.length === 0;
    const closingBookId = activeBook?.id;
    event.stopPropagation();
    sectionQuery = "";
    sectionPage = 1;
    showSectionSearch = false;
    if (!restoreFocus) return;

    await tick();
    if (!showSectionSearch && activeBook?.id === closingBookId && sectionSearchButton?.isConnected) {
      sectionSearchButton.focus();
    }
  }
  let folderPickerOpen = $state(false);
  let folderCreating = $state(false);
  let folderNewName = $state("");
  let folderPickerRef: HTMLDivElement | undefined = $state();
  let sectionFilter: SectionFilter = $state("all");
  let sectionQuery = $state("");
  let viewMode: "list" | "grid" = $state("list");
  const booksLibraryReady = $derived(store.booksLibraryHydrated);

  const activeBook = $derived(
    store.activeBookId
      ? store.books.find((book) => book.id === store.activeBookId)
        ?? peekPersistedBookEntry(store.activeBookId)
      : null,
  );
  const activeProgress = $derived(
    activeBook
      ? getBookProgress(activeBook.id) ?? peekPersistedBookProgress(activeBook.id)
      : null,
  );
  const activePresentation = $derived(activeBook ? presentBook(activeBook, activeProgress) : null);
  const detailSections = $derived(activeBook ? getBookSectionsSummary(activeBook) : []);
  const readPercent = $derived(activePresentation?.readPercent ?? Math.max(0, Math.min(1, activeProgress?.progressPercent ?? 0)));
  const fallbackPdfSections = $derived.by(() => {
    if (!activeBook || activeBook.subtype !== "pdf" || detailSections.length > 0) return [];
    const pageCount = Math.max(1, activeBook.pageCount ?? activeProgress?.totalPages ?? 1);
    return Array.from({ length: pageCount }, (_, index) => {
      const pageNumber = index + 1;
      return {
        id: `pdf-page:${pageNumber}`,
        label: t("detail.pageNumber", { value: pageNumber }),
        href: createPdfPageHref(pageNumber),
        depth: 0,
      } satisfies BookSectionSummaryItem;
    });
  });
  const baseSections = $derived(detailSections.length > 0 ? detailSections : fallbackPdfSections);
  const totalSectionCount = $derived(activePresentation?.sectionCount ?? (activeBook ? getBookSectionCount(activeBook) : 0));
  const displaySectionCount = $derived(Math.max(totalSectionCount, baseSections.length));
  const readSectionCount = $derived(activePresentation?.readSectionCount ?? (
    displaySectionCount > 0 ? Math.min(displaySectionCount, Math.round(readPercent * displaySectionCount)) : 0
  ));
  const showProgress = $derived(activePresentation?.showProgress ?? (displaySectionCount > 0 || !!activeProgress));
  const usesPagesLabel = $derived(activeBook?.subtype === "pdf" && detailSections.length === 0);
  const previewHeading = $derived(previewing ? t("bookDetail.preview") : (usesPagesLabel ? t("bookDetail.pages") : t("detail.stats.chapters")));
  const coverSrc = $derived(activePresentation?.coverSrc ?? (activeBook ? BookAssetResolver.resolveCoverSrc(activeBook) : null));
  const bookFileAvailable = $derived(activeBook ? hasBookLocalAsset(activeBook) : false);
  const bookBookmarks = $derived(store.bookBookmarks.filter((bookmark) => bookmark.bookId === activeBook?.id));
  const currentEpubSectionIndex = $derived.by(() => {
    if (activeBook?.subtype !== "epub" || !baseSections.length) return -1;
    const hrefIndex = findBookSectionIndex(baseSections, activeProgress?.href);
    if (hrefIndex >= 0) return hrefIndex;
    if (activeProgress?.sectionLabel) {
      const labelIndex = baseSections.findIndex((item) => item.label === activeProgress.sectionLabel);
      if (labelIndex >= 0) return labelIndex;
    }
    if (typeof activeProgress?.progressPercent === "number" && activeProgress.progressPercent > 0) {
      return Math.max(0, Math.min(baseSections.length - 1, Math.floor(activeProgress.progressPercent * baseSections.length)));
    }
    return -1;
  });
  const bookmarkedSectionsByIndex = $derived.by(() => {
    const indices = new Set<number>();
    if (activeBook?.subtype !== "epub" || !baseSections.length) return indices;
    for (const bookmark of bookBookmarks) {
      const hrefIndex = findBookSectionIndex(baseSections, bookmark.href);
      if (hrefIndex >= 0) indices.add(hrefIndex);
      else if (bookmark.progressPercent > 0) {
        indices.add(Math.min(baseSections.length - 1, Math.floor(bookmark.progressPercent * baseSections.length)));
      }
    }
    return indices;
  });
  const sectionViews = $derived.by<BookSectionView[]>(() => {
    if (!activeBook) return [];
    const count = Math.max(1, baseSections.length);
    return baseSections.map((item, index) => {
      const pageNumber = activeBook.subtype === "pdf" ? parsePdfPageHref(item.href) : null;
      const progressPercent = activeBook.subtype === "pdf"
        ? (pageNumber && (activeBook.pageCount ?? activeProgress?.totalPages ?? 0) > 1
          ? (pageNumber - 1) / Math.max(1, (activeBook.pageCount ?? activeProgress?.totalPages ?? 1) - 1)
          : 0)
        : (count > 1 ? index / count : 0);
      const isCurrent = activeBook.subtype === "pdf"
        ? !!pageNumber && activeProgress?.pageIndex === pageNumber
        : currentEpubSectionIndex === index;
      const isBookmarked = activeBook.subtype === "pdf"
        ? !!pageNumber && bookBookmarks.some((bookmark) => bookmark.pageIndex === pageNumber)
        : bookmarkedSectionsByIndex.has(index);
      const isRead = activeBook.subtype === "pdf"
        ? !!pageNumber && typeof activeProgress?.pageIndex === "number" && activeProgress.pageIndex >= pageNumber
        : index + 1 <= readSectionCount;
      return {
        ...item,
        sectionNumber: index + 1,
        progressPercent,
        pageNumber,
        isRead,
        isCurrent,
        isBookmarked,
      };
    });
  });
  const bookmarkedSections = $derived(sectionViews.filter((section) => section.isBookmarked).length);
  const filteredSections = $derived.by(() => {
    const query = sectionQuery.trim().toLocaleLowerCase();
    const filtered = sectionViews.filter((item) => {
      if (query && !item.label.toLocaleLowerCase().includes(query)
        && String(item.pageNumber ?? item.sectionNumber) !== query) return false;
      if (sectionFilter === "read") return item.isRead;
      if (sectionFilter === "unread") return !item.isRead;
      if (sectionFilter === "bookmarked") return item.isBookmarked;
      if (sectionFilter === "current") return item.isCurrent;
      return true;
    });
    return [...filtered].sort((left, right) => sectionSortDir === "asc"
      ? left.sectionNumber - right.sectionNumber
      : right.sectionNumber - left.sectionNumber);
  });
  const totalSectionPages = $derived(Math.max(1, Math.ceil(filteredSections.length / SECTIONS_PER_PAGE)));
  const visibleSections = $derived(
    filteredSections.slice((sectionPage - 1) * SECTIONS_PER_PAGE, sectionPage * SECTIONS_PER_PAGE),
  );
  const currentSectionView = $derived(sectionViews.find((item) => item.isCurrent) ?? null);
  const allBookCategories = $derived(sortBooksCategories(store.settings.booksCategories ?? []));
  const assignedBookCategoryIds = $derived(activeBook ? store.settings.booksCategoryAssignments[activeBook.id] ?? [] : []);
  const assignedBookCategories = $derived(allBookCategories.filter((category) => assignedBookCategoryIds.includes(category.id)));
  const hasFolders = $derived(assignedBookCategories.length > 0);
  // A book marked unread keeps its record, at its start.
  const readingStarted = $derived(!!activeProgress && readPercent > 0);
  const primaryActionLabel = $derived.by(() => {
    if (previewLoading) return t("novelSources.loading.opening");
    if (!readingStarted) return t("detail.actions.startReading");
    if (currentSectionView) {
      if (usesPagesLabel) return t("bookDetail.continuePage", { page: currentSectionView.pageNumber ?? currentSectionView.sectionNumber });
      const title = sectionTitle(currentSectionView);
      const chapterMatch = title.match(/^chapter\s+(\d+(?:\.\d+)?)/i);
      return chapterMatch ? t("detail.actions.continueChapter", { chapter: chapterMatch[1], page: "" }) : t("bookDetail.continueSection", { section: title });
    }
    return t("bookDetail.continueReading");
  });
  // The ribbon names the section the reader stopped in, or where an unread book starts.
  const ribbonSection = $derived(currentSectionView ?? (readingStarted ? null : sectionViews[0] ?? null));
  // A PDF's contents point at start pages, so each entry runs until the next one begins.
  const pdfSectionPageCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    if (activeBook?.subtype !== "pdf" || usesPagesLabel) return counts;
    const totalPages = activePresentation?.pageCount ?? 0;
    sectionViews.forEach((item, index) => {
      const start = item.pageNumber;
      if (!start) return;
      const next = sectionViews.slice(index + 1).find((other) => (other.pageNumber ?? 0) > start)?.pageNumber
        ?? (totalPages >= start ? totalPages + 1 : null);
      if (next && next > start) counts[item.id] = next - start;
    });
    return counts;
  });
  const fileFact = $derived.by(() => {
    if (!activeBook) return "";
    const pages = activeBook.subtype === "pdf" && (activePresentation?.pageCount ?? 0) > 0 ? activePresentation?.pageCountLabel : null;
    return [activePresentation?.subtypeLabel ?? activeBook.subtype.toUpperCase(), pages, formatFileSize(activeBook.byteSize)]
      .filter(Boolean)
      .join(" · ");
  });
  const addedLabel = $derived(activeBook?.createdAt ? formatAppDate(activeBook.createdAt, { month: "long", year: "numeric" }) : "");
  const progressCaption = $derived.by(() => {
    if (!activeBook) return null;
    const totalPages = activeProgress?.totalPages ?? activeBook.pageCount ?? 0;
    if (activeBook.subtype === "pdf" && activeProgress?.pageIndex && totalPages > 0) {
      return t("detail_progress_pageOf", { page: activeProgress.pageIndex, total: totalPages });
    }
    if (currentSectionView && !usesPagesLabel) {
      return t("detail_progress_chapterOf", { chapter: currentSectionView.sectionNumber, total: displaySectionCount });
    }
    return null;
  });

  function revokeObjectUrl(url: string | null | undefined) {
    if (!url?.startsWith("blob:")) return;
    URL.revokeObjectURL(url);
  }

  function tracePreview(event: string, payload: Record<string, unknown> = {}) {
    if (!activeBook) return;
    traceMediaAudit({
      event,
      bookId: activeBook.id,
      title: activeBook.title,
      subtype: activeBook.subtype,
      stage: currentPreviewStage,
      sourceUrl: currentPreviewSourceUrl,
      ...payload,
    });
  }

  function setPreviewStage(stage: BookRuntimeStage) {
    currentPreviewStage = stage;
  }

  function logPreviewFetchProbeEvent(
    phase: "started" | "succeeded" | "failed",
    requestKind: BookRuntimeRequestKind,
    payload: Record<string, unknown>,
  ) {
    tracePreview(`books.preview.fetch.${phase}`, {
      requestKind,
      ...payload,
    });
    setPreviewStage(phase === "failed" ? "fetch.failed" : phase === "succeeded" ? "fetch.succeeded" : "fetch.started");
  }

  let lastDetailAuditSignature = $state("");

  function auditDetailState(reason: string) {
    if (!activeBook || !activePresentation) return;
    const precision = getBookProgressPrecision(activeProgress);
    const signature = JSON.stringify({
      reason,
      bookId: activeBook.id,
      location: activeProgress?.location ?? null,
      href: activeProgress?.href ?? null,
      progressPercent: activeProgress?.progressPercent ?? 0,
      sectionLabel: activeProgress?.sectionLabel ?? null,
      precision,
      progressSummary: activePresentation.progressSummary,
      readPercentLabel: activePresentation.readPercentLabel,
    });
    if (signature === lastDetailAuditSignature) return;
    lastDetailAuditSignature = signature;
    tracePreview("books.detail.state", {
      reason,
      precision,
      location: activeProgress?.location ?? null,
      href: activeProgress?.href ?? null,
      progressPercent: activeProgress?.progressPercent ?? 0,
      sectionLabel: activeProgress?.sectionLabel ?? null,
      progressSummary: activePresentation.progressSummary,
      readPercentLabel: activePresentation.readPercentLabel,
      showProgress,
    });
  }

  function closeDetail() {
    closePreview();
    setActiveBookId(null);
  }

  function disposePreview() {
    try {
      currentRendition?.destroy?.();
    } catch {}
    try {
      currentBookRef?.destroy?.();
    } catch {}
    currentRendition = null;
    currentBookRef = null;
    revokeObjectUrl(currentPreviewObjectUrl);
    currentPreviewObjectUrl = null;
    if (previewHost) previewHost.innerHTML = "";
  }

  function goToSectionPage(nextPage: number) {
    sectionPage = Math.max(1, Math.min(totalSectionPages, nextPage));
  }

  function setSortDir(next: "asc" | "desc") {
    sectionSortDir = next;
    sectionPage = 1;
    contentsMenuOpen = false;
  }

  function setFilter(next: SectionFilter) {
    sectionFilter = next;
    sectionPage = 1;
    contentsMenuOpen = false;
  }



  function handleFolderOutside(event: MouseEvent) {
    if (folderPickerRef && !folderPickerRef.contains(event.target as Node)) {
      folderPickerOpen = false;
      folderCreating = false;
      folderNewName = "";
    }
  }

  function createFolder() {
    const name = folderNewName.trim();
    if (!activeBook || !name) return;
    const category = createBooksCategory(allBookCategories, name);
    updateSettings({
      booksCategories: sortBooksCategories([...allBookCategories, category]),
      booksCategoryAssignments: toggleBookCategoryAssignment(
        store.settings.booksCategoryAssignments,
        activeBook.id,
        category.id,
      ),
    });
    folderNewName = "";
    folderCreating = false;
  }

  function toggleFolder(category: BooksCategory) {
    if (!activeBook) return;
    updateSettings({
      booksCategoryAssignments: toggleBookCategoryAssignment(
        store.settings.booksCategoryAssignments,
        activeBook.id,
        category.id,
      ),
    });
  }

  function splitChapterLabel(label: string) {
    const normalized = label.trim().replace(/\s+/g, " ");
    const match = normalized.match(/^(chapter\s+\d+(?:\.\d+)?|chapters?\s+[ivxlcdm]+|prologue|epilogue|cover|information|appendix)(?:\s*[:\-–—]\s+(.+))$/i);
    if (!match) return { title: normalized, subtitle: "" };
    return {
      title: match[1] ?? normalized,
      subtitle: match[2]?.trim() ?? "",
    };
  }

  function sectionTitle(item: BookSectionView) {
    if (usesPagesLabel) return item.label;
    return splitChapterLabel(item.label).title;
  }

  function ribbonSectionLabel(item: BookSectionView) {
    if (usesPagesLabel) return t("bookDetail.pageNumber", { number: item.pageNumber ?? item.sectionNumber });
    const { title, subtitle } = splitChapterLabel(item.label);
    if (subtitle) return `${title} · ${subtitle}`;
    // Front and back matter, and entries that already carry a number, read fine on their own.
    if (activeBook?.subtype === "pdf" || /\d|^(prologue|epilogue|preface|foreword|afterword|introduction|interlude|appendix|cover|contents|copyright|acknowledg|part\b)/i.test(title)) return title;
    return `${t("detail_chapterNumber", { value: item.sectionNumber })} · ${title}`;
  }

  function formatFileSize(bytes: number | null | undefined) {
    if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
    const units = ["B", "KB", "MB", "GB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    const digits = unit > 0 && value < 10 ? 1 : 0;
    return `${new Intl.NumberFormat(currentAppLocale(), { maximumFractionDigits: digits }).format(value)} ${units[unit]}`;
  }

  function sectionPagesLabel(count: number) {
    return count === 1 ? t("books_pageCountOne") : t("bookDetail_pageCount", { count });
  }

  async function showBookFile() {
    const assetPath = activeBook?.assetPath;
    if (!assetPath) return;
    try {
      await revealBookFile(assetPath);
    } catch (error) {
      addToast({
        kind: "error",
        title: t("detail_showFileFailed"),
        body: error instanceof Error ? error.message : String(error),
      });
    }
  }

  function sectionSubtitle(item: BookSectionView) {
    if (usesPagesLabel) return t("bookDetail.pageNumber", { number: item.pageNumber ?? item.sectionNumber });
    return splitChapterLabel(item.label).subtitle;
  }

  function openBookSection(section: BookSectionView) {
    if (!activeBook || !bookFileAvailable) return;
    closePreview();
    const pageNumber = activeBook.subtype === "pdf" ? section.pageNumber : null;
    const picked: BookProgress = {
      bookId: activeBook.id,
      location: null,
      href: activeBook.subtype === "epub" ? section.href : null,
      progressPercent: section.progressPercent,
      lastReadAt: Date.now(),
      pageIndex: pageNumber,
      totalPages: activeBook.subtype === "pdf" ? activeBook.pageCount ?? activeProgress?.totalPages ?? null : null,
      sectionLabel: section.label,
      renderer: activeBook.subtype,
    };
    // An earlier chapter opens there, but the book stays at the furthest place reached.
    if (section.progressPercent < (activeProgress?.progressPercent ?? 0)) {
      openBookReader(activeBook.id, picked);
      return;
    }
    replaceBookProgress(picked);
    openBookReader(activeBook.id);
  }

  function markBookUnread() {
    contentsMenuOpen = false;
    if (!activeBook) return;
    const now = Date.now();
    replaceBookProgress({
      bookId: activeBook.id,
      location: null,
      href: null,
      progressPercent: 0,
      lastReadAt: now,
      pageIndex: activeBook.subtype === "pdf" ? 1 : null,
      totalPages: activeBook.subtype === "pdf" ? activeBook.pageCount ?? activeProgress?.totalPages ?? null : null,
      renderer: activeBook.subtype,
      resetAt: now,
    });
  }

  async function waitForPreviewHost() {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await tick();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
      if (previewHost) return previewHost;
      const fallbackHost = document.querySelector(".preview-host");
      if (fallbackHost instanceof HTMLDivElement) {
        previewHost = fallbackHost;
        return fallbackHost;
      }
    }

    throw new Error("Preview surface is not ready.");
  }

  async function openPreview() {
    if (!activeBook) return;
    previewing = true;
    previewLoading = true;
    previewError = null;
    currentPreviewStage = "idle";
    currentPreviewSourceUrl = null;
    currentPreviewProbe = null;
    disposePreview();

    try {
      const host = await waitForPreviewHost();
      const source = resolveBookRuntimeSource(activeBook);
      currentPreviewSourceUrl = source.sourceUrl;
      setPreviewStage("source.resolved");
      tracePreview("books.preview.source.resolved", {
        origin: source.origin,
      });

      if (mediaAuditEnabled()) {
        currentPreviewProbe = await probeBookRuntimeSource(source, {
          expectRange: activeBook.subtype === "pdf",
          onEvent: ({ phase, requestKind, payload }) => {
            logPreviewFetchProbeEvent(phase, requestKind, {
              origin: source.origin,
              status: payload.status,
              headers: payload.headers,
              finalUrl: payload.finalUrl,
              error: payload.error,
            });
          },
        });
      }

      if (activeBook.subtype === "pdf") {
        setPreviewStage("pdf.open.started");
        tracePreview("books.preview.pdf.open.started", {
          origin: source.origin,
          classification: currentPreviewProbe?.classification ?? null,
        });
        const frame = document.createElement("iframe");
        frame.src = `${source.sourceUrl}#toolbar=0&navpanes=0`;
        frame.title = activeBook.title;
        frame.style.width = "100%";
        frame.style.height = "100%";
        frame.style.border = "0";
        host.innerHTML = "";
        host.appendChild(frame);
        tracePreview("books.preview.loaded", {
          renderer: "iframe",
        });
        return;
      }

      setPreviewStage("epub.open.started");
      tracePreview("books.preview.epub.open.started", {
        origin: source.origin,
        classification: currentPreviewProbe?.classification ?? null,
      });
      const ePub = await loadEpubFactory();
      const ePubOptions: any = {};
      if (requiresAuthenticatedMediaFetch(source.sourceUrl)) {
        const authHeader = getServerAuthHeader();
        if (authHeader) {
          ePubOptions.requestHeaders = {
            Authorization: authHeader,
          };
        }
      }
      const book = ePub(source.sourceUrl, ePubOptions);
      const rendition = book.renderTo(host, {
        width: "100%",
        height: "100%",
        flow: "paginated",
        spread: "none",
      });

      currentBookRef = book;
      currentRendition = rendition;

      // The preview is read-only. Chapter seeks and the full reader own saved progress.
      await book.ready;
      setPreviewStage("epub.ready");
      tracePreview("books.preview.epub.ready");
      const targetLocation = resolveEpubDisplayTarget(book.spine, resolveBookResumeTarget(activeProgress, book.spine));
      await rendition.display(targetLocation);
      setPreviewStage("epub.displayed");
      tracePreview("books.preview.epub.displayed", {
        restoredLocation: targetLocation ?? null,
      });
      void (async () => {
        try {
          setPreviewStage("epub.locations.started");
          tracePreview("books.preview.epub.locations.started");
          if (typeof book.locations?.pause === "number") {
            book.locations.pause = 0;
          }
          await book.locations.generate(1000);
          setPreviewStage("epub.locations.ready");
          tracePreview("books.preview.epub.locations.ready", {
            totalLocations: typeof book.locations?.length === "function" ? book.locations.length() : null,
          });
        } catch (locationError) {
          tracePreview("books.preview.error", {
            message: locationError instanceof Error ? locationError.message : "Could not generate EPUB locations.",
            classification: classifyBookRuntimeFailure(currentPreviewProbe, "epub.locations.ready", locationError),
          });
        }
      })();
      tracePreview("books.preview.loaded", {
        renderer: "epubjs",
        restoredLocation: targetLocation ?? null,
      });
    } catch (error) {
      disposePreview();
      previewError = error instanceof Error ? error.message : t("bookDetail.errors.couldNotOpen");
      tracePreview("books.preview.error", {
        message: previewError,
        classification: classifyBookRuntimeFailure(currentPreviewProbe, currentPreviewStage, error),
      });
    } finally {
      previewLoading = false;
    }
  }

  function openFullscreenReader() {
    if (!activeBook || !bookFileAvailable) return;
    closePreview();
    openBookReader(activeBook.id);
  }

  function closePreview() {
    previewing = false;
    previewLoading = false;
    previewError = null;
    disposePreview();
  }

  async function handleRemove() {
    if (!activeBook) return;
    const removed = activeBook;
    closeDetail();
    removeBook(removed.id);

    try {
      await removeUnusedBookAssets(removed, store.books);
      addToast({
        kind: "info",
        title: t("ui_removedFromLibrary"),
        body: removed.title,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("bookDetail.removeFilesFailed");
      addToast({
        kind: "info",
        title: t("ui_removedFromLibrary"),
        body: `${removed.title} (${message})`,
      });
    }
  }

  function updateBookHardcoverLink(link: { hardcoverBookId: number | null; hardcoverCoverUrl: string | null }) {
    const book = activeBook;
    if (!book) return;
    const next: BookEntry = {
      ...book,
      hardcoverBookId: link.hardcoverBookId,
      hardcoverCoverUrl: link.hardcoverCoverUrl,
      updatedAt: Date.now(),
    };
    upsertBook(next);
  }

  $effect(() => {
    activeBook?.id;
    sectionPage = 1;
    coverBroken = false;
    trackingOpen = false;
    contentsMenuOpen = false;
    showSectionSearch = false;
    folderPickerOpen = false;
    folderCreating = false;
    folderNewName = "";
    sectionFilter = "all";
    sectionQuery = "";
    sectionSortDir = "asc";
    viewMode = "list";
    untrack(() => {
      closePreview();
    });
  });

  $effect(() => {
    if (sectionPage > totalSectionPages) sectionPage = totalSectionPages;
    if (sectionPage < 1) sectionPage = 1;
  });

  $effect(() => {
    if (folderPickerOpen) {
      setTimeout(() => document.addEventListener("mousedown", handleFolderOutside, true), 0);
    } else {
      document.removeEventListener("mousedown", handleFolderOutside, true);
    }
    return () => document.removeEventListener("mousedown", handleFolderOutside, true);
  });

  $effect(() => {
    if (!store.activeBookId) {
      untrack(() => {
        closePreview();
      });
    }
  });

  $effect(() => {
    if (!activeBook || !activePresentation) return;
    activeBook.id;
    activeProgress?.location;
    activeProgress?.href;
    activeProgress?.progressPercent;
    activeProgress?.sectionLabel;
    activePresentation.progressSummary;
    activePresentation.readPercentLabel;
    showProgress;
    untrack(() => {
      auditDetailState("state.changed");
    });
  });

  onDestroy(() => {
    disposePreview();
  });
</script>

<svelte:window onclick={closeContentsMenu} onkeydown={closeContentsMenu} />

{#if activeBook}
  <SeriesDetailV3Shell
    mediaKind="book"
    title={activePresentation?.title ?? activeBook.title}
    subtitle={activePresentation?.authorLabel ?? activeBook.author ?? $_("bookDetail.unknownAuthor")}
    coverUrl={coverSrc && !coverBroken ? coverSrc : null}
    fallbackLabel={activePresentation?.subtypeLabel ?? activeBook.subtype.toUpperCase()}
    statusLabel={activePresentation?.subtypeLabel ?? activeBook.subtype.toUpperCase()}
    sourceLabel={$_("common.books")}
    sourceLine={[
      $_("ui_book"),
      activePresentation?.subtypeLabel ?? activeBook.subtype.toUpperCase(),
      (activePresentation?.pageCount ?? 0) > 0 ? activePresentation?.pageCountLabel : null,
    ].filter(Boolean).join(" · ")}
    description={activePresentation?.description ?? activeBook.description}
    tags={activeBook.genres ?? []}
    progressLabel={showProgress && activeProgress && readPercent > 0 ? (activePresentation?.progressSummary ?? $_("bookDetail.progressRead", { read: readSectionCount, total: displaySectionCount })) : null}
    progressPercent={readPercent * 100}
    summaryLabel={displaySectionCount > 0 ? activePresentation?.sectionCountLabel ?? null : null}
    chapterHeading={usesPagesLabel ? $_("bookDetail.pages") : $_("detail_contents")}
    {progressCaption}
    continueEyebrow={readingStarted ? $_("home_whereYouStopped") : $_("library_status_notStarted")}
    continueDetail={ribbonSection
      ? ribbonSectionLabel(ribbonSection)
      : activeBook.subtype === "pdf" && activeProgress?.pageIndex ? $_("bookDetail_pageNumber", { number: activeProgress.pageIndex }) : ""}
    continueActionLabel={previewLoading ? primaryActionLabel : readingStarted ? $_("home_continueReading") : $_("detail_actions_startReading")}
    onContinue={bookFileAvailable && !previewLoading ? openFullscreenReader : undefined}
  >
    {#snippet primaryAction()}
      <button class="series-primary" onclick={openFullscreenReader} disabled={previewLoading || !bookFileAvailable}>
        <Play size={13} weight="fill" />
        {#if !bookFileAvailable}
          {$_("bookDetail.fileMissing")}
        {:else}
          {primaryActionLabel}
        {/if}
      </button>
    {/snippet}

    {#snippet secondaryActions()}
      <!-- Removing a book deletes its file, so this states membership instead of toggling it (Remove sits under More). -->
      <span class="series-action active book-library-state"><Check size={14} weight="bold" />{$_("detail_status_inLibrary")}</span>
      <button class="series-action" type="button" onclick={() => trackingOpen = true} title={$_("detail.actions.tracking")} aria-label={$_("detail.actions.tracking")}>
        <Target size={14} weight="regular" />
        {$_("detail.actions.tracking")}
      </button>
      <button class="series-action" type="button" onclick={showBookFile} disabled={!bookFileAvailable} title={bookFileAvailable ? $_("detail_actions_showFile") : $_("bookDetail_fileMissing")}>
        <FolderOpen size={14} weight="regular" />
        {$_("detail_actions_showFile")}
      </button>
    {/snippet}

    {#snippet utilityActions()}
      <div class="fp-wrap" bind:this={folderPickerRef}>
        <button class="series-utility" class:active={hasFolders} type="button" onclick={() => folderPickerOpen = !folderPickerOpen} title={$_("detail.actions.folders")}>
          <FolderSimplePlus size={14} weight="regular" />
          {$_("detail.actions.folder")}
        </button>
        {#if folderPickerOpen}
          <div class="fp-menu">
            {#if allBookCategories.length === 0 && !folderCreating}
              <NocturneState layout="compact" tone="info" icon="folder" eyebrow={$_("detail.actions.folders")} title={$_("detail.folders.emptyTitle")} body={$_("bookDetail.folders.emptyBody")} />
            {/if}
            {#each allBookCategories as category (category.id)}
              {@const isIn = assignedBookCategoryIds.includes(category.id)}
              <button class="fp-item" class:fp-item-active={isIn} type="button" onclick={() => toggleFolder(category)}>
                <span class="fp-check" aria-hidden="true">{isIn ? "✓" : ""}</span>
                {category.name}
              </button>
            {/each}
            <div class="fp-div"></div>
            {#if folderCreating}
              <div class="fp-create">
                <input
                  class="fp-input"
                  placeholder={$_("detail.folders.namePlaceholder")}
                  bind:value={folderNewName}
                  onkeydown={(event) => {
                    if (event.key === "Enter") createFolder();
                    if (event.key === "Escape") {
                      folderCreating = false;
                      folderNewName = "";
                    }
                  }}
                />
                <button class="fp-confirm" type="button" onclick={createFolder} disabled={!folderNewName.trim()}>{$_("detail.folders.add")}</button>
                <button class="fp-cancel" type="button" onclick={() => { folderCreating = false; folderNewName = ""; }} aria-label={$_("detail.folders.cancelCreation")}>
                  <X size={12} weight="light" />
                </button>
              </div>
            {:else}
              <button class="fp-new" type="button" onclick={() => folderCreating = true}><span class="fp-check" aria-hidden="true"><FolderSimplePlus size={15} weight="light" /></span>{$_("ui_newFolder")}</button>
            {/if}
          </div>
        {/if}
      </div>
      <button class="series-utility" type="button" onclick={() => openMigrationDialog({ kind: "book", book: activeBook, progress: activeProgress ?? null, coverSrc })} title={$_("bookToNovel_actionTitle")} aria-label={$_("bookToNovel_actionTitle")} data-book-to-novel-open>
        <ArrowsLeftRight size={14} weight="light" />
        {$_("bookToNovel_action")}
      </button>
      <button class="series-utility series-danger" type="button" onclick={handleRemove} title={$_("bookDetail.removeFromLibrary")} aria-label={$_("bookDetail.removeFromLibrary")}>
        <Trash size={14} weight="light" />
        {$_("bookDetail.removeFromLibrary")}
      </button>
    {/snippet}

    {#snippet detailsExtra()}
      <div class="v3-details-stack">
        {#if hasFolders}<div class="detail-row"><span class="detail-key">{$_("detail.actions.folders")}</span><span class="detail-val">{assignedBookCategories.map((category) => category.name).join(", ")}</span></div>{/if}
        <div class="detail-row"><span class="detail-key">{$_("detail_facts_file")}</span><span class="detail-val" title={activeBook.importPath || undefined}>{bookFileAvailable ? fileFact : $_("bookDetail_fileMissing")}</span></div>
        {#if addedLabel}<div class="detail-row"><span class="detail-key">{$_("detail_facts_added")}</span><span class="detail-val">{addedLabel}</span></div>{/if}
      </div>
    {/snippet}

    {#snippet chapterControls()}
      <div class="list-header-right book-contents-actions">
        {#if !previewing && sectionViews.length > 0}
          {#if showSectionSearch}
            <label class="series-toolbar-btn section-search">
              <MagnifyingGlass size={14} aria-hidden="true" />
              <input type="search" bind:this={sectionSearchInput} bind:value={sectionQuery} oninput={() => (sectionPage = 1)}
                aria-label={$_("ui_search")} placeholder={$_("ui_search")} onkeydown={closeSectionSearch} />
            </label>
          {:else}
            <button class="series-toolbar-btn" type="button" bind:this={sectionSearchButton} onclick={openSectionSearch} aria-label={$_("shell_search")}><MagnifyingGlass size={13} /> <span class="chapter-control-label">{$_("shell_search")}</span></button>
          {/if}
          <button class="series-toolbar-btn" class:active={sectionFilter === "bookmarked"} type="button"
            aria-pressed={sectionFilter === "bookmarked"}
            aria-label={`${$_("bookDetail.filter.bookmarks")} (${bookmarkedSections})`}
            onclick={() => setFilter(sectionFilter === "bookmarked" ? "all" : "bookmarked")}>
            <BookmarkSimple size={13} weight={sectionFilter === "bookmarked" ? "fill" : "light"} />
            <span class="chapter-control-label">{$_("bookDetail.filter.bookmarks")}</span><span>{bookmarkedSections}</span>
          </button>
          <div class="sort-wrap" bind:this={contentsMenuHost}>
            <button class="series-toolbar-btn contents-options" type="button" aria-expanded={contentsMenuOpen}
              aria-label={$_("detail.contentsOptions")} onclick={() => (contentsMenuOpen = !contentsMenuOpen)}><DotsThree size={16} /></button>
            {#if contentsMenuOpen}
              <div class="sort-menu" role="presentation">
                <p class="sort-section-label">{usesPagesLabel ? $_("bookDetail.pageOrder") : $_("bookDetail.chapterOrder")}</p>
                <button class="sort-option" class:active={sectionSortDir === "asc"} onclick={() => setSortDir("asc")}>{$_("library.sort.ascending")}</button>
                <button class="sort-option" class:active={sectionSortDir === "desc"} onclick={() => setSortDir("desc")}>{$_("library.sort.descending")}</button>
                <p class="sort-section-label">{$_("library.filter")}</p>
                <button class="sort-option" class:active={sectionFilter === "all"} onclick={() => setFilter("all")}>{usesPagesLabel ? $_("bookDetail.allPages") : $_("bookDetail.allChapters")}</button>
                <button class="sort-option" class:active={sectionFilter === "unread"} onclick={() => setFilter("unread")}>{$_("detail.stats.unread")}</button>
                <button class="sort-option" class:active={sectionFilter === "read"} onclick={() => setFilter("read")}>{$_("bookDetail.filter.read")}</button>
                <button class="sort-option" class:active={sectionFilter === "current"} onclick={() => setFilter("current")}>{$_("bookDetail.filter.current")}</button>
                <p class="sort-section-label">{$_("bookDetail.sectionView", { section: previewHeading })}</p>
                <button class="sort-option" class:active={viewMode === "list"} onclick={() => { viewMode = "list"; contentsMenuOpen = false; }}>{$_("detail.view.list")}</button>
                <button class="sort-option" class:active={viewMode === "grid"} onclick={() => { viewMode = "grid"; contentsMenuOpen = false; }}>{$_("detail.view.grid")}</button>
                {#if readPercent > 0}
                  <button class="sort-option" onclick={markBookUnread}>{$_("detail_markAllUnread")}</button>
                {/if}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {/snippet}

    {#snippet chapterList()}
      {#if !bookFileAvailable}
        <p class="book-missing-notice">{$_("bookDetail_fileMissingBody")}</p>
      {/if}
      {#if previewing}
        {#if previewError}
          <NocturneState
            layout="compact"
            tone="danger"
            icon="info"
            eyebrow={$_("bookDetail.readerPreview")}
            title={$_("bookDetail.errors.couldNotOpen")}
            body={previewError}
          />
        {:else}
          <div class="preview-frame" class:is-loading={previewLoading}>
            <div class="preview-host" bind:this={previewHost}></div>
            {#if previewLoading}
              <div class="preview-loading">{$_("bookDetail.openingType", { type: activePresentation?.subtypeLabel ?? activeBook.subtype.toUpperCase() })}</div>
            {/if}
          </div>
        {/if}
      {:else if sectionViews.length > 0 && filteredSections.length === 0}
        {#if sectionFilter === "bookmarked" && !sectionQuery.trim()}
          <NocturneState layout="compact" tone="info" icon="info" eyebrow={$_("bookDetail.filter.bookmarks")} title={$_("bookDetail_empty_noBookmarks")} body={$_("bookDetail_empty_bookmarksHint")} />
        {:else}
          <NocturneState layout="compact" tone="info" icon="search" eyebrow={usesPagesLabel ? $_("bookDetail.pages") : $_("detail.stats.chapters")} title={usesPagesLabel ? $_("bookDetail.empty.noPagesMatch") : $_("bookDetail.empty.noChaptersMatch")} body={$_("bookDetail.empty.tryAnotherStatusFilter")} />
        {/if}
      {:else if filteredSections.length > 0}
        <div class={viewMode === "grid" ? "ch-grid v3-ch-grid" : "ch-list v3-ch-list"}>
          {#if viewMode === "grid"}
            {#each filteredSections as item (item.id)}
              <button class="grid-cell book-grid-cell" class:read={item.isRead} class:in-progress={item.isCurrent} onclick={() => openBookSection(item)} title={item.label}>
                <span class="grid-cell-title">{sectionTitle(item)}</span>
                {#if sectionSubtitle(item)}<span class="grid-cell-sub">{sectionSubtitle(item)}</span>{/if}
                <span class="chapter-progress" class:is-empty={!item.isRead}><span class="chapter-progress__fill" style={`width: ${item.isRead ? 100 : 0}%`}></span></span>
                {#if item.isCurrent}<span class="grid-cell-mark" title={$_("bookDetail.filter.current")}></span>{/if}
                {#if item.isBookmarked}<span class="grid-cell-dot" title={$_("bookDetail.filter.bookmarked")}></span>{/if}
              </button>
            {/each}
          {:else}
            {#each visibleSections as item (item.id)}
              <button class="ch-row v3-ch-row book-contents-row" class:read={item.isRead && !item.isCurrent} class:is-current={item.isCurrent} style={`--toc-depth:${item.depth};`} onclick={() => openBookSection(item)}>
                <div class="ch-left">
                  <span class="ch-number">{item.pageNumber ?? item.sectionNumber}</span>
                  <span class="ch-title">
                    <span class="ch-name">{sectionTitle(item)}</span>
                    {#if item.isBookmarked}<span class="ch-bookmark" role="img" title={$_("bookDetail.filter.bookmarked")} aria-label={$_("bookDetail.filter.bookmarked")}><BookmarkSimple size={12} weight="fill" /></span>{/if}
                  </span>
                </div>
                <span class="ch-provider"></span>
                {#if pdfSectionPageCounts[item.id]}<span class="ch-pages">{sectionPagesLabel(pdfSectionPageCounts[item.id])}</span>{/if}
                <span class="ch-date"></span>
                <div class="ch-status ch-status-downloading-row" class:ch-status-read-row={item.isRead}>
                  <span class="ch-status-read">
                    {#if item.isRead}
                      <Check size={14} weight="bold" class="ch-check-read" title={$_("bookDetail.filter.read")} />
                    {/if}
                  </span>
                </div>
              </button>
            {/each}
          {/if}
        </div>
      {:else}
        <NocturneState
          layout="compact"
          tone="info"
          icon="books"
          eyebrow={$_("bookDetail.contents")}
          title={$_("bookDetail.empty.noReadableSections")}
          body={activeBook.subtype === "pdf" ? $_("bookDetail.empty.pdfNoReadablePages") : $_("bookDetail.empty.epubNoReadableMetadata")}
        />
      {/if}
    {/snippet}

    {#snippet chapterFooter()}
      {#if !previewing && viewMode === "list" && filteredSections.length > 0 && totalSectionPages > 1}
        <div class="pagination-bottom v3-pagination">
          <button class="series-page-btn" onclick={() => goToSectionPage(sectionPage - 1)} disabled={sectionPage === 1}>{$_("library.pagination.prev")}</button>
          <span class="page-num">{sectionPage} / {totalSectionPages}</span>
          <button class="series-page-btn" onclick={() => goToSectionPage(sectionPage + 1)} disabled={sectionPage === totalSectionPages}>{$_("library.pagination.next")}</button>
        </div>
      {/if}
    {/snippet}
  </SeriesDetailV3Shell>
  {#if trackingOpen}
    <NovelTrackingPanel
      title={activePresentation?.title ?? activeBook.title}
      author={activeBook.author}
      libraryTitle={activeBook.title}
      sourceNovelId={activeBook.id}
      coverUrl={coverSrc && !coverBroken ? coverSrc : null}
      progressLabel={showProgress && activeProgress && readPercent > 0 ? (activePresentation?.progressSummary ?? $_("home.inLibraryProgress", { read: readSectionCount, total: displaySectionCount })) : null}
      progressPercent={readPercent * 100}
      onHardcoverLinkChanged={updateBookHardcoverLink}
      onClose={() => trackingOpen = false}
    />
  {/if}
{:else if store.activeBookId && !booksLibraryReady}
  <div class="root root--loading">
    <div class="loading-shell">
      <BookOpen size={28} weight="duotone" />
      <p>{$_("ui_loadingBookLibrary")}</p>
    </div>
  </div>
{:else if store.activeBookId}
  <div class="root root--missing">
    <div class="loading-shell">
      <BookOpen size={28} weight="duotone" />
      <p>{$_("ui_bookCouldNotBeResolvedYet")}</p>
    </div>
  </div>
{/if}

<style>
  .book-missing-notice {
    margin: 0 0 12px;
    color: var(--ep-ink-2);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .section-search { min-width: 0; }
  .book-contents-actions .contents-options { opacity: 0; transition: opacity 120ms; }
  .book-contents-actions:hover .contents-options, .contents-options:focus-visible, .contents-options[aria-expanded="true"] { opacity: 1; }
  .book-contents-row.read :global(.ch-name) { color: var(--ep-ink-3) !important; }
  .book-library-state { pointer-events: none; }
  .section-search input {
    width: clamp(62px, 10vw, 148px);
    border: 0;
    outline: 0;
    background: transparent;
    color: inherit;
    font: inherit;
  }
  .section-search:focus-within { outline: 1px solid currentColor; }

  .grid-cell-mark,
  .grid-cell-dot {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 5px;
    height: 5px;
    border-radius: var(--component-detail-grid-cell-dot-border-radius);
    background: var(--component-detail-grid-cell-dot-background);
  }

  .grid-cell-dot {
    right: 18px;
    opacity: var(--component-detail-grid-cell-dot-opacity);
  }

  .root {
    display: flex;
    height: 100%;
    overflow: hidden;
    animation: fadeIn 0.14s ease both;
  }

  .root--loading,
  .root--missing {
    align-items: center;
    justify-content: center;
    background: var(--bg-base);
  }

  .loading-shell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
    letter-spacing: 0;
    text-transform: none;
  }

  .ch-left {
    padding-left: calc(var(--toc-depth, 0) * 12px);
  }

  .preview-loading {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    font-size: var(--text-sm);
    padding: var(--sp-5);
    text-align: center;
  }

  .preview-frame {
    position: relative;
    flex: 1;
    overflow: hidden;
    background: var(--component-detail-preview-frame-background);
  }

  .preview-host {
    position: absolute;
    inset: 0;
  }

  .preview-frame.is-loading .preview-host {
    opacity: var(--component-detail-preview-frame-is-loading-preview-host-opacity);
  }

  @keyframes fadeIn {
    from { opacity: var(--component-detail-keyframes-fadein-from-opacity); }
    to { opacity: var(--component-detail-to-opacity); }
  }

  @media (max-width: 980px) {
    .root {
      flex-direction: column;
    }
  }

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
