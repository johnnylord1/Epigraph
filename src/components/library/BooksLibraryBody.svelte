<script lang="ts" module>
  const sessionStableBookCoverSrc = new Map<string, string>();
  const sessionStableNovelCoverSrc = new Map<string, string>();
</script>

<script lang="ts">
  import { _, translate } from "../../lib/i18n/runtime";
  import { onMount, type ComponentProps } from "svelte";
  import { getCurrentWindow, openDialog as openFileDialog } from "../../lib/bridge";
  import { Books, CheckSquare, Folder, FolderSimplePlus, ShareNetwork, Trash, UploadSimple, X } from "phosphor-svelte";
  import { addToast, openBookReader, removeBook, setActiveBookId, setLibraryScrollTop, store, updateSettings, upsertBook } from "../../store/state.svelte";
  import { hasBookLocalAsset } from "../../lib/books/availability";
  import { BookAssetResolver } from "../../lib/books/assets";
  import { removeUnusedBookAssets } from "../../lib/books/storage";
  import { BOOK_IMPORT_EXTENSIONS, importLocalBookFile, isSupportedBookImportPath } from "../../lib/books/importFile";
  import type { BookEntry, BookProgress } from "../../lib/books/types";
  import { isBookFinished } from "../../lib/books/progress";
  import { presentBookWithCoverSrc } from "../../lib/books/presentation";
  import { getBookSectionCount } from "../../lib/books/summary";
  import { buildBookReadingMark } from "../../lib/library/booksSection";
  import { createBookLibraryCardId } from "../../lib/library/cardIdentity";
  import {
    createBooksCategory,
    isBookAssignedToCategory,
    sortBooksCategories,
    toggleBookCategoryAssignment,
  } from "../../lib/library/domainCategories";
  import { computeLibraryLayout, measureListViewportHeight, type LibraryPreferredGridColumns, type LibraryViewMode } from "../../lib/libraryDisplay";
  import type { BooksSectionVM, LibraryCardVM } from "../../lib/library/contracts";
  import { libraryRecentEmptyCopy, libraryTimelineDayLabels, type LibraryTimeline } from "../../lib/library/recents";
  import {
    buildNovelShelfCard,
    type NovelShelfCard,
    type NovelShelfCardContext,
  } from "../../lib/novels/libraryShelf";
  import type { PersistedNovelLibraryEntry } from "../../lib/novels/domain";
  import type { Manga } from "../../lib/types";
  import ContextMenu from "../shared/ContextMenu.svelte";
  import LibraryConfirmRemovalModal from "./LibraryConfirmRemovalModal.svelte";
  import LibraryShareModal from "./LibraryShareModal.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import VirtualLibraryCardGrid from "./VirtualLibraryCardGrid.svelte";

  type MenuEntry = ComponentProps<typeof ContextMenu>["items"][number];

  type Props = {
    vm: BooksSectionVM;
    active?: boolean;
    books: BookEntry[];
    totalBooks: number;
    renderLimit?: number;
    viewKey: string;
    viewMode?: LibraryViewMode;
    preferredColumns?: LibraryPreferredGridColumns;
    showProgress?: boolean;
    showOutline?: boolean;
    novelEntries?: PersistedNovelLibraryEntry[];
    novelCardContext?: NovelShelfCardContext;
    onOpenNovel?: (novelId: string) => void;
    /** Takes novels out of the library with their place, bookmarks and chapter list. */
    onRemoveNovels?: (novelIds: string[]) => Promise<void>;
    /** True when search, status, genre or shelf filters hide titles that exist. */
    filtersActive?: boolean;
    onClearFilters?: () => void;
    /** An open recent: shows its books and novels in its order, with day rails and captions. */
    timeline?: LibraryTimeline | null;
    /** Card ids of books and novels in the order the sort asks for; without it books come first. */
    cardOrder?: string[] | null;
  };

  let {
    vm,
    active = true,
    books,
    totalBooks,
    renderLimit = 48,
    viewKey,
    viewMode = "grid",
    preferredColumns = "auto",
    showProgress = true,
    showOutline = true,
    novelEntries = [],
    novelCardContext = {
      readCounts: new Map(),
      progressByNovelId: new Map(),
      hardcoverRecordByNovelId: new Map(),
    },
    onOpenNovel = () => {},
    onRemoveNovels = async () => {},
    filtersActive = false,
    onClearFilters,
    timeline = null,
    cardOrder = null,
  }: Props = $props();

  const win = getCurrentWindow();
  let contentEl: HTMLDivElement | null = $state(null);
  // The list's real position, kept from its scroll events.
  let contentScrollTop = 0;
  let dropActive = $state(false);
  let importingDrop = $state(false);
  let brokenCoverKeys = $state(new Set<string>());
  let stableBookCoverSrc = $state(new Map<string, string>(sessionStableBookCoverSrc));
  let stableNovelCoverSrc = $state(new Map<string, string>(sessionStableNovelCoverSrc));
  let prewarmStartIndex = $state(0);
  let prewarmEndIndex = $state(0);
  let contentWidth = $state(0);
  let contentHeight = $state(0);
  let ctx: { x: number; y: number; cardId: string } | null = $state(null);
  let selectMode = $state(false);
  let selectedCardIds = $state(new Set<string>());
  let bulkWorking = $state(false);
  let bulkMoveOpen = $state(false);
  let shareMangas = $state<Manga[] | null>(null);
  let pendingRemoval = $state.raw<{ books: BookEntry[]; novels: PersistedNovelLibraryEntry[] } | null>(null);
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let longPressedCardId: string | null = null;
  let scrollReady = false;
  let viewStateReady = false;
  let previousViewKey: string | null = null;
  let scrollPersistTimer: ReturnType<typeof setTimeout> | null = null;
  let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingScrollTop = 0;
  let isScrolling = $state(false);
  const pendingStableBookCoverSrc = new Map<string, string>();
  const pendingStableNovelCoverSrc = new Map<string, string>();
  const coverPrewarmInflight = new Set<string>();
  let coverPrewarmQueue: Array<{ id: string; src: string; kind: "book" | "novel" }> = [];
  let coverPrewarmHandle: ReturnType<typeof setTimeout> | number | null = null;
  let coverPrewarmUsesIdleCallback = false;
  let coverFlushTimer: ReturnType<typeof setTimeout> | null = null;
  const lazyVirtualizeAfter = 48;

  const bookByCardId = $derived(
    new Map(books.map((book) => [createBookLibraryCardId(book.id), book])),
  );
  const novelByCardId = $derived(
    new Map(novelEntries.map((entry) => [`novel-card:${entry.id}`, entry])),
  );

  const bookProgressById = $derived(
    new Map(store.bookProgress.map((progress: BookProgress) => [progress.bookId, progress])),
  );

  function getBookChapterCount(book: BookEntry): number {
    const sectionCount = getBookSectionCount(book);
    if (sectionCount > 0) return sectionCount;
    return book.subtype === "pdf" && typeof book.pageCount === "number" && book.pageCount > 0 ? 1 : 0;
  }

  function getBookReadChapterCount(book: BookEntry, progress: BookProgress | null | undefined): number {
    const chapterCount = getBookChapterCount(book);
    if (chapterCount <= 0) return 0;
    if (isBookFinished(progress)) return chapterCount;
    // Only chapters wholly behind the reader count; a PDF is one chapter, so page 2 of 3 is not done.
    const pct = Math.max(0, Math.min(1, progress?.progressPercent ?? 0));
    return Math.max(0, Math.min(chapterCount - 1, Math.floor(pct * chapterCount)));
  }

  function formatBookFileSource(book: BookEntry): string {
    return book.subtype.toUpperCase();
  }

  function buildBookWorkStatus(hasLocalAsset: boolean, isReadFinished: boolean, hasStarted: boolean): string {
    if (!hasLocalAsset) return "Missing file";
    if (isReadFinished) return "Finished";
    return hasStarted ? "In progress" : "Not started";
  }

  // In a recent the cards follow its order instead of the sort's.
  const timelineCardIds = $derived(
    timeline
      ? timeline.entries.map((entry) => entry.cardId).filter((cardId) => bookByCardId.has(cardId) || novelByCardId.has(cardId))
      : null,
  );
  const orderedCardIds = $derived(timelineCardIds ?? cardOrder);
  const timelineEntryByCardId = $derived(
    timeline ? new Map(timeline.entries.map((entry) => [entry.cardId, entry])) : null,
  );
  const timelineDayLabels = $derived(timeline && timelineCardIds ? libraryTimelineDayLabels(timelineCardIds, timeline) : null);
  const timelineEmptyCopy = $derived(timeline ? libraryRecentEmptyCopy(timeline.recent, store.settings) : null);
  const totalCardCount = $derived(orderedCardIds ? orderedCardIds.length : books.length + novelEntries.length);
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

  function bookCoverKey(book: Pick<BookEntry, "id" | "coverPath" | "updatedAt">): string {
    return `${book.id}:${book.coverPath ?? "none"}:${book.updatedAt}`;
  }

  function novelCoverKey(entry: Pick<PersistedNovelLibraryEntry, "id" | "coverUrl">): string {
    return `novel-card:${entry.id}:${entry.coverUrl ?? "none"}`;
  }

  function buildRawBookCard(book: BookEntry): LibraryCardVM {
    const progress = bookProgressById.get(book.id);
    const coverSrc = brokenCoverKeys.has(bookCoverKey(book))
      ? null
      : BookAssetResolver.resolveCoverSrc(book);
    const presented = presentBookWithCoverSrc(book, progress, coverSrc);
    const hasLocalAsset = hasBookLocalAsset(book);
    const chapterCount = getBookChapterCount(book);
    const readCount = getBookReadChapterCount(book, progress);
    const unreadCount = Math.max(0, chapterCount - readCount);
    const badges = !hasLocalAsset
      ? [{ kind: "status" as const, label: translate("ui_missingFile") }]
      : [];
    const metaChips = [buildBookWorkStatus(hasLocalAsset, readCount >= chapterCount && chapterCount > 0, (progress?.progressPercent ?? 0) > 0 || (progress?.lastReadAt ?? 0) > 0)];
    if (!hasLocalAsset) metaChips.push("Metadata only");

    const cardId = createBookLibraryCardId(book.id);
    return {
      id: cardId,
      title: presented.title,
      readingMark: buildBookReadingMark(progress),
      // Caption "Mirela Duarte · EPUB": the author, then the file type as the quiet source part.
      subtitle: book.author?.trim() || formatBookFileSource(book),
      coverSrc: presented.coverSrc,
      coverFit: "cover",
      badges,
      metaChips,
      progress: presented.showProgress
        ? {
            primaryLabel: String(readCount),
            secondaryLabel: chapterCount > 0 ? translate("library.card.ofChapters", { count: chapterCount }) : undefined,
            percent: presented.readPercent,
          }
        : null,
      selectable: selectMode,
      selected: selectedCardIds.has(cardId),
      disabled: !hasLocalAsset,
      sourceMetricBanner: {
        flagLabel: "",
        downloadedCount: 0,
        newCount: unreadCount,
        sourceName: book.author?.trim() ? formatBookFileSource(book) : null,
      },
    };
  }

  function buildRawNovelCard(entry: PersistedNovelLibraryEntry): NovelShelfCard {
    const raw = buildNovelShelfCard(entry, novelCardContext);
    const author = entry.author?.trim();
    return {
      ...raw,
      // Same caption as file books, "Clara Noor · Royal Road"; the list row keeps the source.
      subtitle: viewMode !== "list" && author ? author : raw.subtitle,
      selectable: selectMode,
      selected: selectedCardIds.has(raw.id),
    };
  }

  function getRawCardAt(index: number): LibraryCardVM | null {
    if (orderedCardIds) {
      const cardId = orderedCardIds[index];
      const timedBook = cardId ? bookByCardId.get(cardId) : undefined;
      const timedNovel = cardId && !timedBook ? novelByCardId.get(cardId) : undefined;
      const card = timedBook ? buildRawBookCard(timedBook) : timedNovel ? buildRawNovelCard(timedNovel) : null;
      const entry = card ? timelineEntryByCardId?.get(card.id) : undefined;
      return card && entry ? { ...card, timelineCaption: { lead: entry.lead, detail: entry.detail, note: entry.note } } : card;
    }
    const book = books[index];
    if (book) return buildRawBookCard(book);
    const novel = novelEntries[index - books.length];
    return novel ? buildRawNovelCard(novel) : null;
  }

  function getVisibleCardAt(index: number): LibraryCardVM | null {
    const card = getRawCardAt(index);
    if (!card) return null;
    if (card.id.startsWith("novel-card:")) {
      const cachedCoverSrc = stableNovelCoverSrc.get(card.id);
      return cachedCoverSrc && cachedCoverSrc === card.coverSrc ? card : { ...card, coverSrc: null };
    }
    const stable = stableBookCoverSrc.get(card.id);
    return stable && stable === card.coverSrc ? card : { ...card, coverSrc: null };
  }

  function getCardIdAt(index: number): string {
    if (orderedCardIds) return orderedCardIds[index] ?? String(index);
    const book = books[index];
    if (book) return createBookLibraryCardId(book.id);
    const novel = novelEntries[index - books.length];
    return novel ? `novel-card:${novel.id}` : String(index);
  }

  function fileBasename(path: string): string {
    return path.split(/[\\/]/).pop() ?? translate("library.import.fallbackName");
  }

  function fileStem(path: string): string {
    return fileBasename(path).replace(/\.[^.]+$/i, "");
  }

  function setsEqual<T>(left: Set<T>, right: Set<T>): boolean {
    if (left.size !== right.size) return false;
    for (const value of left) {
      if (!right.has(value)) return false;
    }
    return true;
  }

  $effect(() => {
    const liveKeys = new Set([
      ...books.map(bookCoverKey),
      ...novelEntries.map(novelCoverKey),
    ]);
    const next = new Set([...brokenCoverKeys].filter((key) => liveKeys.has(key)));
    if (!setsEqual(brokenCoverKeys, next)) {
      brokenCoverKeys = next;
    }
  });

  $effect(() => {
    const nextViewKey = viewKey;
    if (!viewStateReady) {
      viewStateReady = true;
      previousViewKey = nextViewKey;
      scrollReady = true;
      if (active) setLibraryScrollTop(0);
      return;
    }
    if (nextViewKey === previousViewKey) return;
    previousViewKey = nextViewKey;
    exitSelectMode();
    prewarmStartIndex = 0;
    prewarmEndIndex = Math.min(totalCardCount, Math.max(1, renderLimit || 48));

    if (active) {
      setLibraryScrollTop(0);
      // Scrolling lays out the whole new list on the spot, so skip it when already at the top.
      if (contentScrollTop !== 0 && contentEl) contentEl.scrollTo({ top: 0 });
    }
  });

  $effect(() => {
    books.length;
    scrollReady;
  });

  async function importBookFile(sourcePath: string): Promise<BookEntry> {
    const imported = await importLocalBookFile(sourcePath, { existingBooks: store.books });
    const entry = imported.entry;
    upsertBook(entry);
    addToast({
      kind: "success",
      title: imported.existing
        ? translate("library.import.updatedTitle", { type: entry.subtype.toUpperCase() })
        : translate("library.import.importedTitle", { type: entry.subtype.toUpperCase() }),
      body: entry.title,
    });
    return entry;
  }

  async function importDroppedPaths(paths: string[]) {
    const deduped = [...new Set(paths)];
    const supported = deduped.filter(isSupportedBookImportPath);
    const skipped = deduped.filter((path) => !isSupportedBookImportPath(path));

    if (!supported.length) {
      addToast({
        kind: "info",
        title: translate("ui_noSupportedBooksDetected"),
        body: translate("ui_dropEpubOrPdfFilesIntoTheBooks"),
      });
      return;
    }

    if (skipped.length) {
      addToast({
        kind: "info",
        title: translate("ui_someFilesWereSkipped"),
        body: translate("ui_onlyEpubAndPdfFilesCanBeImported"),
      });
    }

    importingDrop = true;
    try {
      for (const path of supported) {
        try {
          await importBookFile(path);
        } catch (error) {
          console.error("Book import failed:", error);
          addToast({
            kind: "error",
            title: translate("library.import.failedTitle", { file: fileBasename(path) }),
            body: translate("library.import.failedBody"),
          });
        }
      }
    } finally {
      importingDrop = false;
    }
  }

  /** Opens the Share dialog for one card, for the featured work's menu above the grid. */
  export function shareWork(cardId: string) {
    const works = buildShareWorksForSelection(new Set([cardId]));
    if (works.length) shareMangas = works;
  }

  /** Asks before removing, for the featured work's menu above the grid. */
  export function askRemoval(removal: { books: BookEntry[]; novels: PersistedNovelLibraryEntry[] }) {
    pendingRemoval = removal;
  }

  /** Imports books chosen in the system file picker, for people who do not drag files in. */
  export async function pickBooksToImport() {
    if (importingDrop) return;
    const picked = await openFileDialog({
      multiple: true,
      directory: false,
      filters: [{ name: translate("library.import.pickerFilter"), extensions: [...BOOK_IMPORT_EXTENSIONS] }],
    });
    const paths = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
    if (paths.length) await importDroppedPaths(paths);
  }

  function enterSelectMode(cardId?: string) {
    selectMode = true;
    if (cardId !== undefined) selectedCardIds = new Set([cardId]);
  }

  function exitSelectMode() {
    selectMode = false;
    selectedCardIds = new Set();
    bulkMoveOpen = false;
    clearLongPress();
    longPressedCardId = null;
  }

  function toggleSelect(cardId: string) {
    const next = new Set(selectedCardIds);
    if (next.has(cardId)) next.delete(cardId);
    else next.add(cardId);
    selectedCardIds = next;
    if (next.size === 0) exitSelectMode();
  }

  function selectAll() {
    selectedCardIds = new Set(Array.from({ length: totalCardCount }, (_, index) => getCardIdAt(index)));
  }

  function onCardPointerDown(cardId: string, event: PointerEvent) {
    clearLongPress();
    longPressedCardId = null;
    if (selectMode) return;
    if ((!bookByCardId.has(cardId) && !novelByCardId.has(cardId)) || event.button !== 0) return;
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      longPressedCardId = cardId;
      enterSelectMode(cardId);
    }, 500);
  }

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function openBook(cardId: string, event?: MouseEvent | KeyboardEvent) {
    clearLongPress();
    if (event instanceof MouseEvent && longPressedCardId === cardId) {
      longPressedCardId = null;
      return;
    }
    if (selectMode) {
      toggleSelect(cardId);
      return;
    }
    if (event instanceof MouseEvent && (event.metaKey || event.ctrlKey || event.shiftKey)) {
      event.preventDefault();
      enterSelectMode(cardId);
      return;
    }

    const novel = novelByCardId.get(cardId);
    if (novel) {
      onOpenNovel(novel.id);
      return;
    }

    const book = bookByCardId.get(cardId);
    if (!book) return;
    if (!hasBookLocalAsset(book)) {
      addToast({
        kind: "info",
        title: translate("bookDetail_fileMissing"),
        body: translate("bookDetail_fileMissingBody"),
      });
      return;
    }
    setActiveBookId(book.id);
  }

  function resumeBook(cardId: string) {
    const novel = novelByCardId.get(cardId);
    if (novel) {
      onOpenNovel(novel.id);
      return;
    }
    const book = bookByCardId.get(cardId);
    if (!book || !hasBookLocalAsset(book)) return;
    setActiveBookId(book.id);
    openBookReader(book.id);
  }

  function openBookContext(cardId: string, event: MouseEvent) {
    if (!bookByCardId.has(cardId) && !novelByCardId.has(cardId)) return;
    if (selectMode) {
      toggleSelect(cardId);
      return;
    }
    event.preventDefault();
    ctx = { x: event.clientX, y: event.clientY, cardId };
  }

  function entityIdForCard(cardId: string): string | null {
    const book = bookByCardId.get(cardId);
    if (book) return book.id;
    const novel = novelByCardId.get(cardId);
    return novel ? novel.id : null;
  }

  function toggleCategoryByEntityId(entityId: string, categoryId: string) {
    updateSettings({
      booksCategoryAssignments: toggleBookCategoryAssignment(
        store.settings.booksCategoryAssignments,
        entityId,
        categoryId,
      ),
    });
  }

  function createCategoryAndAssignEntity(entityId: string) {
    const name = prompt(translate("library.category.namePrompt"));
    if (!name?.trim()) return;

    const nextCategory = createBooksCategory(store.settings.booksCategories, name);
    updateSettings({
      booksCategories: sortBooksCategories([...store.settings.booksCategories, nextCategory]),
      booksCategoryAssignments: toggleBookCategoryAssignment(
        store.settings.booksCategoryAssignments,
        entityId,
        nextCategory.id,
      ),
    });
  }

  async function removeSingleLocalBook(book: BookEntry) {
    removeBook(book.id);
    try {
      await removeUnusedBookAssets(book, store.books);
    } catch {
      // Asset cleanup is best-effort.
    }
  }

  async function bulkMoveToCategory(categoryId: string) {
    bulkWorking = true;
    bulkMoveOpen = false;
    try {
      let nextAssignments = store.settings.booksCategoryAssignments;
      for (const cardId of selectedCardIds) {
        const entityId = entityIdForCard(cardId);
        if (!entityId) continue;
        nextAssignments = toggleBookCategoryAssignment(nextAssignments, entityId, categoryId);
      }
      updateSettings({ booksCategoryAssignments: nextAssignments });
    } finally {
      bulkWorking = false;
      exitSelectMode();
    }
  }

  function askBulkRemoval() {
    const books = [...selectedCardIds].flatMap((cardId) => bookByCardId.get(cardId) ?? []);
    const novels = [...selectedCardIds].flatMap((cardId) => novelByCardId.get(cardId) ?? []);
    if (books.length || novels.length) pendingRemoval = { books, novels };
  }

  async function removePending() {
    const removal = pendingRemoval;
    pendingRemoval = null;
    if (!removal) return;
    bulkWorking = true;
    try {
      for (const book of removal.books) await removeSingleLocalBook(book);
      if (removal.novels.length) await onRemoveNovels(removal.novels.map((novel) => novel.id));
    } catch (error) {
      addToast({ kind: "error", title: translate("ui_couldNotRemoveEveryTitle"), body: error instanceof Error ? error.message : String(error) });
    } finally {
      bulkWorking = false;
      exitSelectMode();
    }
  }

  function buildShareWorksForSelection(ids: ReadonlySet<string> = selectedCardIds): Manga[] {
    const selected: Manga[] = [];
    let syntheticId = -1;
    for (let i = 0; i < totalCardCount; i += 1) {
      const cardId = getCardIdAt(i);
      if (!ids.has(cardId)) continue;
      const book = bookByCardId.get(cardId);
      if (book) {
        const progress = bookProgressById.get(book.id);
        const coverSrc = brokenCoverKeys.has(bookCoverKey(book)) ? null : BookAssetResolver.resolveCoverSrc(book);
        const presented = presentBookWithCoverSrc(book, progress, coverSrc);
        selected.push({
          id: syntheticId--,
          title: presented.title,
          thumbnailUrl: presented.coverSrc ?? "",
          inLibrary: true,
          unreadCount: 0,
          downloadCount: 0,
          chapterCount: getBookChapterCount(book),
          sourceId: "",
          url: "",
          realUrl: null,
          source: {
            id: "",
            name: formatBookFileSource(book),
            lang: "",
            displayName: formatBookFileSource(book),
          },
        });
        continue;
      }
      const novel = novelByCardId.get(cardId);
      if (novel) {
        const coverSrc = brokenCoverKeys.has(novelCoverKey(novel)) ? "" : (novel.coverUrl ?? "");
        const webUrl = /^https?:\/\//i.test(novel.path) ? novel.path : null;
        selected.push({
          id: syntheticId--,
          title: novel.title,
          thumbnailUrl: coverSrc,
          inLibrary: true,
          unreadCount: 0,
          downloadCount: 0,
          chapterCount: novel.chapterCount,
          sourceId: "",
          url: novel.path,
          realUrl: webUrl,
          source: {
            id: novel.source.pluginId ?? "",
            name: novel.source.sourceName ?? novel.source.pluginName ?? "",
            lang: novel.source.lang ?? "",
            displayName: novel.source.sourceName ?? novel.source.pluginName ?? "",
          },
        });
      }
    }
    return selected;
  }

  function buildContextItems(cardId: string): MenuEntry[] {
    const entityId = entityIdForCard(cardId);
    if (!entityId) return [];
    const book = bookByCardId.get(cardId);
    const novel = book ? undefined : novelByCardId.get(cardId);

    const categoryItems: MenuEntry[] = store.settings.booksCategories.map((category) => {
      const assigned = isBookAssignedToCategory(
        entityId,
        category.id,
        store.settings.booksCategoryAssignments,
      );

      return {
        label: assigned
          ? translate("library.category.removeFrom", { name: category.name })
          : translate("library.category.addTo", { name: category.name }),
        icon: Folder,
        onClick: () => toggleCategoryByEntityId(entityId, category.id),
      };
    });

    // Remove from library closes the menu, as in every other menu.
    return [
      {
        label: translate("ui_selectThisWork"),
        icon: CheckSquare,
        onClick: () => enterSelectMode(cardId),
      },
      {
        label: translate("library.share.action"),
        icon: ShareNetwork,
        onClick: () => (shareMangas = buildShareWorksForSelection(new Set([cardId]))),
      },
      ...(categoryItems.length ? ([{ separator: true } as MenuEntry, ...categoryItems]) : []),
      { separator: true },
      {
        label: translate("ui_newFolder"),
        icon: FolderSimplePlus,
        onClick: () => createCategoryAndAssignEntity(entityId),
      },
      ...(book || novel
        ? [
            { separator: true } as MenuEntry,
            {
              label: translate("ui_removeFromLibrary"),
              icon: Books,
              danger: true,
              onClick: () => (pendingRemoval = { books: book ? [book] : [], novels: novel ? [novel] : [] }),
            } as MenuEntry,
          ]
        : []),
    ];
  }

  function handleCoverError(cardId: string) {
    const novel = novelByCardId.get(cardId);
    if (novel) {
      const key = novelCoverKey(novel);
      const nextStable = new Map(stableNovelCoverSrc);
      nextStable.delete(cardId);
      stableNovelCoverSrc = nextStable;
      sessionStableNovelCoverSrc.delete(cardId);
      brokenCoverKeys = new Set([...brokenCoverKeys, key]);
      return;
    }

    const book = bookByCardId.get(cardId);
    if (!book) return;

    BookAssetResolver.dropCoverSrc(book.coverPath);
    const nextStable = new Map(stableBookCoverSrc);
    nextStable.delete(cardId);
    stableBookCoverSrc = nextStable;
    sessionStableBookCoverSrc.delete(cardId);
    brokenCoverKeys = new Set([...brokenCoverKeys, bookCoverKey(book)]);
  }

  function handleCoverLoad(cardId: string) {
    const novel = novelByCardId.get(cardId);
    if (!novel?.coverUrl) {
      const book = bookByCardId.get(cardId);
      const coverSrc = book ? BookAssetResolver.resolveCoverSrc(book) : null;
      if (!coverSrc) return;
      const nextBooks = new Map(stableBookCoverSrc);
      nextBooks.set(cardId, coverSrc);
      stableBookCoverSrc = nextBooks;
      sessionStableBookCoverSrc.set(cardId, coverSrc);
      return;
    }

    const nextCovers = new Map(stableNovelCoverSrc);
    nextCovers.set(cardId, novel.coverUrl);
    stableNovelCoverSrc = nextCovers;
    sessionStableNovelCoverSrc.set(cardId, novel.coverUrl);

    const key = novelCoverKey(novel);
    if (brokenCoverKeys.has(key)) {
      const nextBroken = new Set(brokenCoverKeys);
      nextBroken.delete(key);
      brokenCoverKeys = nextBroken;
    }
  }

  async function decodeCoverUrl(url: string) {
    if (typeof Image === "undefined") return;
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    if (typeof image.decode !== "function") return;
    try {
      await image.decode();
    } catch {
      await new Promise<void>((resolve) => {
        image.onload = () => resolve();
        image.onerror = () => resolve();
        setTimeout(resolve, 1200);
      });
    }
  }

  function clearCoverPrewarmSchedule() {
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

  function scheduleCoverFlush() {
    if (coverFlushTimer !== null) return;
    coverFlushTimer = setTimeout(flushCoverUpdates, isScrolling ? 220 : 80);
  }

  function flushCoverUpdates() {
    coverFlushTimer = null;
    if (isScrolling) {
      scheduleCoverFlush();
      return;
    }

    if (pendingStableBookCoverSrc.size) {
      const nextBooks = new Map(stableBookCoverSrc);
      for (const [cardId, src] of pendingStableBookCoverSrc) nextBooks.set(cardId, src);
      pendingStableBookCoverSrc.clear();
      stableBookCoverSrc = nextBooks;
    }

    if (pendingStableNovelCoverSrc.size) {
      const nextNovels = new Map(stableNovelCoverSrc);
      for (const [cardId, src] of pendingStableNovelCoverSrc) nextNovels.set(cardId, src);
      pendingStableNovelCoverSrc.clear();
      stableNovelCoverSrc = nextNovels;
    }
  }

  async function prewarmCover(entry: { id: string; src: string; kind: "book" | "novel" }) {
    const key = `${entry.kind}:${entry.id}:${entry.src}`;
    if (coverPrewarmInflight.has(key)) return;
    coverPrewarmInflight.add(key);
    try {
      await decodeCoverUrl(entry.src);
      if (entry.kind === "book") {
        pendingStableBookCoverSrc.set(entry.id, entry.src);
        sessionStableBookCoverSrc.set(entry.id, entry.src);
      } else {
        pendingStableNovelCoverSrc.set(entry.id, entry.src);
        sessionStableNovelCoverSrc.set(entry.id, entry.src);
      }
      scheduleCoverFlush();
    } finally {
      coverPrewarmInflight.delete(key);
    }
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
      for (const entry of batch) void prewarmCover(entry);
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

  function scheduleCoverPrewarm(entries: Array<{ id: string; src: string; kind: "book" | "novel" }>) {
    coverPrewarmQueue = entries;
    clearCoverPrewarmSchedule();
    scheduleNextCoverPrewarmBatch();
  }

  function handleVisibleRangeChange(startIndex: number, endIndex: number) {
    if (prewarmStartIndex === startIndex && prewarmEndIndex === endIndex) return;
    prewarmStartIndex = startIndex;
    prewarmEndIndex = endIndex;
  }

  function handleContentScroll() {
    if (!contentEl) return;
    contentScrollTop = contentEl.scrollTop;
    if (!active) return;
    isScrolling = true;
    pendingScrollTop = contentScrollTop;

    if (scrollIdleTimer !== null) clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => {
      scrollIdleTimer = null;
      isScrolling = false;
    }, 160);

    if (Math.abs(pendingScrollTop - store.libraryScrollTop) < 24) return;
    if (scrollPersistTimer !== null) clearTimeout(scrollPersistTimer);
    scrollPersistTimer = setTimeout(() => {
      scrollPersistTimer = null;
      setLibraryScrollTop(pendingScrollTop);
    }, 180);
  }

  $effect(() => {
    if (!active) {
      coverPrewarmQueue = [];
      clearCoverPrewarmSchedule();
      return;
    }

    const prewarmLimit = Math.max(1, renderLimit || 48);
    const visibleEnd = Math.max(prewarmEndIndex, Math.min(totalCardCount, prewarmLimit));
    const entries: Array<{ id: string; src: string; kind: "book" | "novel" }> = [];
    for (let index = prewarmStartIndex; index < visibleEnd; index += 1) {
      const card = getRawCardAt(index);
      if (!card) continue;
      if (!card.coverSrc) continue;
      if (card.id.startsWith("novel-card:")) {
        if (stableNovelCoverSrc.get(card.id) === card.coverSrc) continue;
        entries.push({ id: card.id, src: card.coverSrc, kind: "novel" });
      } else {
        if (stableBookCoverSrc.get(card.id) === card.coverSrc) continue;
        entries.push({ id: card.id, src: card.coverSrc, kind: "book" });
      }
    }
    scheduleCoverPrewarm(entries);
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
    let unlisten: (() => void) | undefined;

    function onKeyDown(event: KeyboardEvent) {
      if (!active || shareMangas) return;
      if (event.key === "Escape" && selectMode && !pendingRemoval && !shareMangas) exitSelectMode();
      if (event.key === "a" && (event.metaKey || event.ctrlKey) && selectMode) {
        event.preventDefault();
        selectAll();
      }
    }

    window.addEventListener("keydown", onKeyDown);

    void (async () => {
      unlisten = await win.onDragDropEvent((event) => {
        if (event.payload.type === "enter") {
          dropActive = event.payload.paths.some(isSupportedBookImportPath);
          return;
        }

        if (event.payload.type === "leave") {
          dropActive = false;
          return;
        }

        if (event.payload.type === "drop") {
          dropActive = false;
          void importDroppedPaths(event.payload.paths);
        }
      });
    })();

    return () => {
      clearLongPress();
      window.removeEventListener("keydown", onKeyDown);
      dropActive = false;
      if (scrollPersistTimer !== null) {
        clearTimeout(scrollPersistTimer);
        scrollPersistTimer = null;
        setLibraryScrollTop(pendingScrollTop);
      }
      if (scrollIdleTimer !== null) {
        clearTimeout(scrollIdleTimer);
        scrollIdleTimer = null;
      }
      coverPrewarmQueue = [];
      pendingStableBookCoverSrc.clear();
      pendingStableNovelCoverSrc.clear();
      coverPrewarmInflight.clear();
      if (coverFlushTimer !== null) {
        clearTimeout(coverFlushTimer);
        coverFlushTimer = null;
      }
      clearCoverPrewarmSchedule();
      unlisten?.();
    };
  });
</script>

{#if selectMode}
  <div class="select-bar">
    <div class="select-bar-left">
      <button type="button" class="sel-btn sel-cancel" onclick={exitSelectMode} title={$_("ui_cancelEsc")}>
        <X size={13} weight="bold" />
      </button>
      <span class="sel-count">{$_("library.selection.count", { count: selectedCardIds.size })}</span>
      <button type="button" class="sel-btn sel-all" onclick={selectAll} title={$_("ui_selectAll")}>
        {$_("ui_selectAll")}
      </button>
    </div>
    <div class="select-bar-right">
      <button
        type="button"
        class="sel-btn"
        disabled={selectedCardIds.size === 0}
        onclick={() => (shareMangas = buildShareWorksForSelection())}
      >
        <ShareNetwork size={13} weight="bold" />
        {$_("library.share.action")}
      </button>
      {#if store.settings.booksCategories.length}
        <div class="bulk-move-wrap">
          <button
            type="button"
            class="sel-btn sel-move"
            disabled={selectedCardIds.size === 0 || bulkWorking}
            onclick={() => (bulkMoveOpen = !bulkMoveOpen)}
          >
            <Folder size={13} weight="bold" />
            {$_("ui_moveToFolder")}
          </button>
          {#if bulkMoveOpen}
            <div class="bulk-folder-list">
              {#each store.settings.booksCategories as category (category.id)}
                <button type="button" class="bulk-folder-item" onclick={() => bulkMoveToCategory(category.id)}>
                  <Folder size={11} weight="bold" />
                  {category.name}
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
      {#if [...selectedCardIds].some((id) => bookByCardId.has(id) || novelByCardId.has(id))}
        <button
          type="button"
          class="sel-btn sel-remove"
          disabled={selectedCardIds.size === 0 || bulkWorking}
          onclick={askBulkRemoval}
        >
          <Trash size={13} weight="bold" />
          {$_("ui_remove")}
        </button>
      {/if}
    </div>
  </div>
{/if}

<div class="content" class:library-scroll-active={isScrolling} bind:this={contentEl} onscroll={handleContentScroll}>
  {#if totalCardCount === 0 && timelineEmptyCopy}
    <div class="library-state" data-library-empty="recent">
      <NocturneState
        tone="info"
        icon="books"
        eyebrow=""
        title={timelineEmptyCopy.title}
        body={timelineEmptyCopy.body}
      />
    </div>
  {:else if totalCardCount === 0 && filtersActive && onClearFilters}
    <div class="library-state" data-library-empty="filtered">
      <NocturneState
        tone="info"
        icon="search"
        eyebrow={$_("library.eyebrow")}
        title={$_("library_empty_noMatchesTitle")}
        body={vm.emptyMessage}
        actions={[{ label: $_("library_empty_clear"), kind: "link", onClick: onClearFilters }]}
      />
    </div>
  {:else if totalCardCount === 0}
    <div class="library-state" data-library-empty="shelf">
      <NocturneState
        tone="info"
        icon="books"
        eyebrow={$_("library.eyebrow")}
        title={$_("ui_noBooksHereYet")}
        body={vm.emptyMessage}
        actions={vm.dragDropEnabled
          ? [{ label: $_("library.import.pick"), kind: "primary", disabled: importingDrop, onClick: () => void pickBooksToImport() }]
          : []}
      />
    </div>
  {:else}
    <VirtualLibraryCardGrid
      itemCount={totalCardCount}
      getItem={getVisibleCardAt}
      getItemId={getCardIdAt}
      {viewMode}
      effectiveColumns={layout.effectiveColumns}
      listRowHeight={layout.listRowHeight}
      scrollElement={contentEl}
      {showProgress}
      {showOutline}
      showSelectableState={selectMode}
      onOpen={(cardId, event) => openBook(cardId, event)}
      onResume={resumeBook}
      onContextMenu={openBookContext}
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

  {#if vm.dragDropEnabled && (dropActive || importingDrop)}
    <div class="book-drop-overlay" aria-hidden="true">
      <div class="book-drop-panel">
        <UploadSimple size={22} weight="bold" />
        <div class="book-drop-copy">
          <strong>{importingDrop ? $_("ui_importingBooks") : $_("ui_dropEpubOrPdfFilesHere")}</strong>
          <span>{importingDrop ? $_("ui_epigraphIsAddingThemToTheBooksShelf") : $_("ui_importedBooksStaySeparateFromComics")}</span>
        </div>
      </div>
    </div>
  {/if}
</div>

{#if ctx}
  <ContextMenu x={ctx.x} y={ctx.y} items={buildContextItems(ctx.cardId)} onClose={() => (ctx = null)} />
{/if}

{#if shareMangas}
  <LibraryShareModal
    mangas={shareMangas}
    coverScope={{
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
      coverCacheGeneration: 0,
    }}
    onClose={() => (shareMangas = null)}
  />
{/if}
{#if pendingRemoval}
  <LibraryConfirmRemovalModal
    kind={pendingRemoval.books.length ? "books" : "novels"}
    works={[
      ...pendingRemoval.books.map((book) => ({
        title: book.title,
        coverSrc: brokenCoverKeys.has(bookCoverKey(book)) ? null : BookAssetResolver.resolveCoverSrc(book),
      })),
      ...pendingRemoval.novels.map((novel) => ({
        title: novel.title,
        coverSrc: brokenCoverKeys.has(novelCoverKey(novel)) ? null : (novel.coverUrl ?? null),
      })),
    ]}
    onConfirm={() => void removePending()}
    onClose={() => (pendingRemoval = null)}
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
    will-change: scroll-position;
    -webkit-overflow-scrolling: touch;
  }
  .content::-webkit-scrollbar { display: none; }

  .library-state {
    padding-top: 24px;
  }

  .book-drop-overlay {
    position: absolute;
    inset: 0;
    background: var(--component-library-drop-overlay-bg);
    backdrop-filter: var(--component-library-drop-overlay-blur);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: var(--component-library-header-z-index);
  }

  .book-drop-panel {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-4) var(--sp-5);
    border: 1px solid var(--component-library-accent-border);
    border-radius: var(--radius-lg);
    background: var(--component-library-drop-panel-bg);
    box-shadow: var(--component-library-drop-panel-shadow);
    color: var(--component-library-accent-fg);
  }

  .book-drop-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .book-drop-copy strong {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text-primary);
  }

  .book-drop-copy span {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-muted);
    letter-spacing: var(--tracking-wide);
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
    cursor: default;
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
