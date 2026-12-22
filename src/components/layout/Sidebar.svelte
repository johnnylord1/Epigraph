<script lang="ts">
  import { flushSync, onMount } from "svelte";
  import {
    ArrowClockwise,
    ArrowLineDown,
    Books,
    Clock,
    Compass,
    GearSix,
    House,
    MagnifyingGlass,
    Gear,
    PuzzlePiece,
    Warning,
  } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { normalizeCategories } from "../../lib/library/categories";
  import { buildVisibleBooksCategories, countBooksForCategory } from "../../lib/library/domainCategories";
  import {
    closeLibraryRecent,
    libraryRecent,
    openLibraryRecent,
    toggleLibraryRecent,
  } from "../../lib/library/openRecent.svelte";
  import type { LibraryRecentId } from "../../lib/library/recents";
  import { comicHasNewChapters, lastReadByManga } from "../../lib/library/comicFilters";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { extractedChapterNumber } from "../../lib/migration/chapterMapping";
  import { presentBook } from "../../lib/books/presentation";
  import { swapPage } from "../../lib/motion/motion";
  import { ANILIST_LOOKUP_TOAST_ID, createDownloadBatch, extensionUpdates, navProgress, NOVEL_LOOKUP_TOAST_ID } from "../../lib/ui/navActivity.svelte";
  import {
    LIBRARY_UPDATE_TOAST_ID,
    store,
    openBookReader,
    openMangaDetail,
    openSearchBrowseFeatured,
    openSearchSources,
    setLibraryFilter,
    setNavPage,
    setSearchTabHint,
    setSettingsOpen,
    setRuntimeSettingsTab,
    updateSettings,
  } from "../../store/state.svelte";
  import type { NavPage } from "../../store/state.svelte";
  import Cover from "../ui/Cover.svelte";

  interface Props {
    rail?: boolean;
    covered?: boolean;
  }

  let { rail = false, covered = false }: Props = $props();

  const isMac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
  const searchShortcut = isMac ? "⌘ K" : "Ctrl K";
  const settingsShortcut = isMac ? "⌘ ," : "Ctrl ,";

  type SidebarTabId = "home" | "library" | "search" | "sources" | "downloads";

  const MAIN_TABS: Array<{ id: SidebarTabId; labelKey: string; fallback: string }> = [
    { id: "home", labelKey: "shell.navigation.home", fallback: "Home" },
    { id: "library", labelKey: "shell.navigation.library", fallback: "Library" },
    { id: "search", labelKey: "shell.navigation.browse", fallback: "Browse" },
    { id: "sources", labelKey: "home.sections.sources", fallback: "Sources" },
    { id: "downloads", labelKey: "shell.navigation.downloads", fallback: "Downloads" },
  ];

  let showAllShelves = $state(false);
  let pendingNav = $state<NavPage | null>(null);
  let activeSearchView = $state<"browse" | "sources">("browse");
  const shownNav = $derived(pendingNav ?? store.navPage);
  const activeTabId = $derived.by((): SidebarTabId | "settings" => {
    if (shownNav === "search") {
      if (store.searchTabHint === "sources" || activeSearchView === "sources") return "sources";
      return "search";
    }
    return shownNav;
  });

  const libraryCount = $derived(store.libraryMangaSnapshot.length + store.books.length);
  const activeDownloads = $derived(
    store.activeDownloads.filter((item) => item.state === "QUEUED" || item.state === "DOWNLOADING" || !item.state),
  );
  const activeDownloadCount = $derived(activeDownloads.length);
  const failedDownloadCount = $derived(
    store.activeDownloads.filter((item) => item.state === "ERROR").length,
  );
  const hasDownloadActivity = $derived(activeDownloadCount > 0);
  const hasDownloadError = $derived(!hasDownloadActivity && failedDownloadCount > 0);
  const followDownloads = createDownloadBatch();
  const downloadBatch = $derived(followDownloads(activeDownloads));

  const libraryUpdateBusy = $derived(Boolean(store.libraryUpdateInFlight));
  const libraryUpdatePercent = $derived(navProgress(store.toasts, [LIBRARY_UPDATE_TOAST_ID])?.percent ?? null);
  const libraryAnalysis = $derived(navProgress(store.toasts, [ANILIST_LOOKUP_TOAST_ID, NOVEL_LOOKUP_TOAST_ID]));
  const libraryUpdateIssues = $derived(
    (store.libraryUpdateIssues ?? []).filter((entry) => store.matchesRuntimeProfile(entry)),
  );
  const libraryUpdateIssueCount = $derived(libraryUpdateIssues.length);
  // Works with new chapters, not notices: two checks that found chapters for one work count it once. Comics that
  // got chapters since the last read count too, so the number is the works Updates lists.
  const libraryUnreadUpdateCount = $derived.by(() => {
    const books = store.librarySection === "books";
    const works = new Set(
      (store.libraryUpdateNotifications ?? [])
        .filter((entry) => store.matchesRuntimeProfile(entry) && (entry.kind === "novels") === books)
        .map((entry) => (entry.kind === "novels" ? `novel:${entry.novelId ?? entry.id}` : `comic:${entry.mangaId ?? entry.id}`)),
    );
    if (!books) {
      const lastRead = lastReadByManga(store.history ?? []);
      for (const manga of store.libraryMangaSnapshot ?? []) {
        if (comicHasNewChapters(manga, lastRead.get(manga.id))) works.add(`comic:${manga.id}`);
      }
    }
    return works.size;
  });

  const categories = $derived(
    normalizeCategories(store.categories).filter((cat) => cat.id !== 0 && !store.settings.hiddenCategoryIds?.includes(cat.id)),
  );

  // Shelves follow the library's section: Books lists the book shelves, Comics the comic categories.
  const shelves = $derived.by(() => {
    if (store.librarySection === "books") {
      const assignments = store.settings.booksCategoryAssignments ?? {};
      const activeId = store.settings.booksLibraryUi?.activeCategoryId ?? null;
      // Like the comic shelves: categories hidden from Saved stay out of the sidebar.
      return buildVisibleBooksCategories(store.settings.booksCategories ?? [], null, store.settings.hiddenBooksCategoryIds ?? []).map((cat) => ({
        key: `book:${cat.id}`,
        name: cat.name,
        count: countBooksForCategory(cat.id, assignments),
        active: activeId === cat.id,
        open: () => openBookShelf(cat.id),
      }));
    }
    return categories.map((cat) => ({
      key: `comic:${cat.id}`,
      name: cat.name,
      count: cat.mangas?.nodes?.length ?? 0,
      active: store.libraryFilter === String(cat.id),
      open: () => openShelf(cat.id),
    }));
  });

  // A recent or shelf open in the Library is where the reader is, so only that row reads as current.
  const libraryPlaceOpen = $derived(
    activeTabId === "library" && (libraryRecent.id !== null || shelves.some((shelf) => shelf.active)),
  );

  interface RecentSidebarItem {
    key: string;
    kind: "comic" | "book";
    title: string;
    subtitle: string;
    /** The chapter's number when its name carries one, shown as "Chapter 88". */
    chapter: string | null;
    coverUrl: string;
    unread: number;
    readAt: number;
    mangaId?: number;
    bookId?: string;
  }

  const recentlyRead = $derived.by((): RecentSidebarItem[] => {
    const items: RecentSidebarItem[] = [];
    const seenManga = new Set<number>();
    for (const entry of store.history ?? []) {
      if (seenManga.has(entry.mangaId)) continue;
      seenManga.add(entry.mangaId);
      const manga = store.libraryMangaSnapshot.find((m) => m.id === entry.mangaId);
      items.push({
        key: `m:${entry.mangaId}`,
        kind: "comic",
        title: entry.mangaTitle,
        subtitle: entry.chapterName,
        chapter: extractedChapterNumber(entry.chapterName),
        coverUrl: resolveMangaCoverUrl(entry.thumbnailUrl, {
          context: "home",
          persistence: "persistent",
          cacheGeneration: store.libraryCoverCacheGeneration,
        }),
        unread: manga?.unreadCount ?? 0,
        readAt: entry.readAt,
        mangaId: entry.mangaId,
      });
      if (items.length >= 6) break;
    }

    const progressById = new Map(store.bookProgress.map((p) => [p.bookId, p] as const));
    for (const book of store.books) {
      const progress = progressById.get(book.id);
      if (!progress || !progress.lastReadAt) continue;
      const presented = presentBook(book, progress);
      items.push({
        key: `b:${book.id}`,
        kind: "book",
        title: presented.title,
        subtitle: presented.progressSummary,
        chapter: null,
        coverUrl: presented.coverSrc ?? "",
        unread: 0,
        readAt: progress.lastReadAt,
        bookId: book.id,
      });
    }

    // DESIGN.md Sidebar: the four last works read.
    return items.sort((a, b) => b.readAt - a.readAt).slice(0, 4);
  });

  // A shortcut, Back or programmatic route may commit while the sidebar is waiting to paint.
  // The older click must not overwrite that newer navigation (including reselecting the same route).
  onMount(() => {
    const unsubscribe = store.subscribeNavigation(() => { pendingNav = null; });
    return () => { pendingNav = null; unsubscribe(); };
  });

  function commitNav(id: NavPage, commit: () => void) {
    if (pendingNav === id || (pendingNav === null && store.navPage === id)) {
      commit();
      return;
    }
    pendingNav = id;
    swapPage(() => {
      if (pendingNav !== id) return;
      pendingNav = null;
      commit();
      flushSync();
    });
  }

  function navigate(id: SidebarTabId) {
    if (id === "sources") {
      activeSearchView = "sources";
      commitNav("search", () => openSearchSources("browse"));
      return;
    }
    if (id === "search") {
      activeSearchView = "browse";
      commitNav("search", () => {
        setSearchTabHint("keyword");
        setNavPage("search");
      });
      return;
    }
    commitNav(id, () => {
      if (id === "library") showWholeLibrary();
      setNavPage(id);
    });
  }

  /** Library in the nav is the whole library: it leaves the recent or shelf that was open. */
  function showWholeLibrary() {
    closeLibraryRecent();
    if (categories.some((category) => String(category.id) === store.libraryFilter)) setLibraryFilter("library");
    if (store.settings.booksLibraryUi?.activeCategoryId != null) {
      updateSettings({ booksLibraryUi: { ...store.settings.booksLibraryUi, activeCategoryId: null } });
    }
  }

  function openRecent(item: RecentSidebarItem) {
    if (item.kind === "book" && item.bookId) {
      openBookReader(item.bookId);
      return;
    }
    if (item.mangaId) {
      const manga = store.libraryMangaSnapshot.find((m) => m.id === item.mangaId);
      openMangaDetail(manga ?? ({ id: item.mangaId, title: item.title, thumbnailUrl: item.coverUrl } as any));
    }
  }

  function openBookShelf(categoryId: string) {
    closeLibraryRecent();
    const activeId = store.settings.booksLibraryUi?.activeCategoryId ?? null;
    updateSettings({
      booksLibraryUi: { ...store.settings.booksLibraryUi, activeCategoryId: activeId === categoryId ? null : categoryId },
    });
    if (store.navPage !== "library") setNavPage("library");
  }

  function openShelf(categoryId: number) {
    closeLibraryRecent();
    const idStr = String(categoryId);
    setLibraryFilter(store.libraryFilter === idStr ? "library" : idStr);
    if (store.navPage !== "library") setNavPage("library");
  }

  // A recent filters the library wall in place; clicking the open one again shows the whole library.
  function showRecent(id: LibraryRecentId, toggle = true) {
    if (toggle && store.navPage === "library") toggleLibraryRecent(id);
    else openLibraryRecent(id);
    if (libraryRecent.id && store.libraryFilter !== "library") setLibraryFilter("library");
    if (store.navPage !== "library") setNavPage("library");
  }

  function shelfSwatchClass(index: number): string {
    const tones = ["accent", "ok", "warn", "danger"] as const;
    return `ep-shelf-dot--${tones[index % tones.length]}`;
  }

  function percentLabel(percent: number | null): string {
    return percent === null ? "…" : `${percent}%`;
  }

  /** A running tab's hairline: how far it is, null when the task does not say, undefined at rest. */
  function tabProgress(id: SidebarTabId): number | null | undefined {
    if (id === "downloads" && hasDownloadActivity) return downloadBatch.percent;
    if (id === "library" && libraryUpdateBusy) return libraryUpdatePercent;
    if (id === "search" && libraryAnalysis) return libraryAnalysis.percent;
    return undefined;
  }

  function tabCount(id: SidebarTabId): string {
    if (id === "library") {
      if (libraryUpdateBusy) return percentLabel(libraryUpdatePercent);
      if (libraryUpdateIssueCount > 0) return String(libraryUpdateIssueCount);
      return "";
    }
    if (id === "search") return libraryAnalysis ? percentLabel(libraryAnalysis.percent) : "";
    if (id === "sources") return extensionUpdates.count > 0 ? String(extensionUpdates.count) : "";
    if (id === "downloads") {
      if (hasDownloadActivity) {
        // The rail's corner only fits what is left.
        if (rail || downloadBatch.total < 2) return String(activeDownloadCount);
        return $_("shell_navigation_downloadsProgress", { values: { done: downloadBatch.done, total: downloadBatch.total } });
      }
      if (hasDownloadError) return "!";
      return "";
    }
    return "";
  }
</script>

<aside class="ep-side" class:is-rail={rail} inert={covered} aria-hidden={covered} aria-label={$_("shell.navigation.primary")}>
  <button
    type="button"
    class="ep-side__search"
    title={`${$_("home.searchPlaceholder")} (${searchShortcut})`}
    aria-label={$_("home.searchPlaceholder")}
    onclick={() => {
      // The search palette owns Ctrl+K and opens empty from it.
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }));
    }}
  >
    <MagnifyingGlass size={15} weight="regular" aria-hidden="true" />
    {#if !rail}
      <span class="ep-trunc">{$_("shell_search")}</span>
      <kbd>{searchShortcut}</kbd>
    {/if}
  </button>

  <nav class="ep-side__nav" aria-label={$_("shell.navigation.primary")}>
    {#each MAIN_TABS as tab (tab.id)}
      {@const count = tabCount(tab.id)}
      {@const isActive = activeTabId === tab.id}
      {@const isDlBusy = tab.id === "downloads" && hasDownloadActivity}
      {@const isDlErr = tab.id === "downloads" && hasDownloadError}
      {@const progress = tabProgress(tab.id)}
      {@const isLibErr = tab.id === "library" && !libraryUpdateBusy && libraryUpdateIssueCount > 0}
      {@const label = $_(tab.labelKey) === tab.labelKey ? tab.fallback : $_(tab.labelKey)}
      <button
        type="button"
        class="ep-side__item"
        class:is-active={isActive && !(tab.id === "library" && libraryPlaceOpen)}
        class:is-busy={progress !== undefined}
        class:is-ok={isDlBusy}
        class:is-bad={isDlErr || isLibErr}
        data-nav-id={tab.id}
        title={tab.id === "search" && libraryAnalysis ? $_("browse_taste_analyzingLibrary") : undefined}
        aria-label={tab.id === "search" && libraryAnalysis ? [label, $_("browse_taste_analyzingLibrary"), count].join(", ") : label}
        aria-current={isActive ? "page" : undefined}
        onclick={() => navigate(tab.id)}
      >
        <span class="ep-side__ic" aria-hidden="true">
          {#if tab.id === "home"}
            <House size={18} weight="regular" />
          {:else if tab.id === "library"}
            <Books size={18} weight="regular" />
          {:else if tab.id === "search"}
            <Compass size={18} weight="regular" />
          {:else if tab.id === "sources"}
            <PuzzlePiece size={18} weight="regular" />
          {:else}
            <ArrowLineDown size={18} weight="regular" />
          {/if}
        </span>
        {#if !rail}
          <span class="ep-side__label ep-trunc">{label}</span>
        {/if}
        {#if count && !(rail && progress !== undefined)}
          <span class="ep-side__count" class:ep-side__count--fresh={tab.id === "sources"} class:is-corner={rail}>
            {#if (isLibErr || isDlErr) && !rail}
              <Warning size={13} weight="regular" aria-hidden="true" />
            {/if}
            {count}
          </span>
        {/if}
        {#if progress !== undefined}
          <span class="ep-side__hl" class:ep-side__hl--indeterminate={progress === null} aria-hidden="true">
            <i style:width={progress === null ? undefined : `${progress}%`}></i>
          </span>
        {/if}
        {#if rail}
          <span class="ep-side__fly" role="tooltip">
            {label}
            {#if count}<em>{count}</em>{/if}
          </span>
        {/if}
      </button>
    {/each}
  </nav>

  {#if shownNav === "library"}
    {#if !rail}
      <div class="ep-side__sec ep-side__sec--head">
        <span>{$_("shell_recents")}</span>
      </div>
    {/if}
    <div class="ep-side__nav ep-side__shelf">
      <button
        type="button"
        class="ep-side__item ep-side__item--sm"
        class:is-active={libraryRecent.id === "updates"}
        aria-pressed={libraryRecent.id === "updates"}
        aria-label={rail ? $_("activity.tabs.updates") : undefined}
        onclick={() => showRecent("updates")}
      >
        <span class="ep-side__ic ep-side__ic--quiet" aria-hidden="true">
          <ArrowClockwise size={16} weight="regular" />
        </span>
        {#if !rail}
          <span class="ep-side__label ep-trunc">{$_("activity.tabs.updates")}</span>
          {#if libraryUnreadUpdateCount > 0}
            <span class="ep-side__count ep-side__count--fresh">{libraryUnreadUpdateCount}</span>
          {/if}
        {:else}
          <span class="ep-side__fly" role="tooltip">
            {$_("activity.tabs.updates")}
            {#if libraryUnreadUpdateCount > 0}<em>{libraryUnreadUpdateCount}</em>{/if}
          </span>
        {/if}
      </button>
      <button
        type="button"
        class="ep-side__item ep-side__item--sm"
        class:is-active={libraryRecent.id === "history"}
        aria-pressed={libraryRecent.id === "history"}
        aria-label={rail ? $_("activity.tabs.history") : undefined}
        onclick={() => showRecent("history")}
      >
        <span class="ep-side__ic ep-side__ic--quiet" aria-hidden="true">
          <Clock size={16} weight="regular" />
        </span>
        {#if !rail}
          <span class="ep-side__label ep-trunc">{$_("activity.tabs.history")}</span>
        {:else}
          <span class="ep-side__fly" role="tooltip">{$_("activity.tabs.history")}</span>
        {/if}
      </button>
    </div>

    {#if shelves.length > 0}
      {#if !rail}
        <div class="ep-side__sec ep-side__sec--head">
          <span>{$_("shell_shelves")}</span>
          <button type="button" class="ep-side__sec-btn" title={$_("sidebar.manageShelves")} aria-label={$_("sidebar.manageShelves")} onclick={() => { setRuntimeSettingsTab("folders"); setSettingsOpen(true); }}>
            <Gear size={14} weight="regular" aria-hidden="true" />
          </button>
        </div>
      {/if}
      <div class="ep-side__nav ep-side__shelf">
        {#each (rail || showAllShelves ? shelves : shelves.slice(0, 4)) as shelf, index (shelf.key)}
          <button
            type="button"
            class="ep-side__item ep-side__item--sm"
            class:is-active={shelf.active}
            aria-label={rail ? shelf.name : undefined}
            onclick={shelf.open}
          >
            <span class={`ep-shelf-dot ${shelfSwatchClass(index)}`} aria-hidden="true"></span>
            {#if !rail}
              <span class="ep-side__label ep-trunc">{shelf.name}</span>
              {#if shelf.count}
                <span class="ep-side__count">{shelf.count}</span>
              {/if}
            {:else}
              <span class="ep-side__fly" role="tooltip">
                {shelf.name}
                {#if shelf.count}<em>{shelf.count}</em>{/if}
              </span>
            {/if}
          </button>
        {/each}
        {#if !rail && shelves.length > 4}
          <button type="button" class="ep-side__item ep-side__item--sm" aria-expanded={showAllShelves} onclick={() => (showAllShelves = !showAllShelves)}>
            <span class="ep-side__label">{showAllShelves ? $_("ui_showLess") : $_("sources_actions_showMore", { count: shelves.length - 4 })}</span>
          </button>
        {/if}
      </div>
    {/if}
  {:else if !rail && shownNav !== "home" && recentlyRead.length > 0}
    <div class="ep-side__sec">{$_("shell_recentlyRead")}</div>
    <div class="ep-side__recent">
      {#each recentlyRead as item (item.key)}
        <button
          type="button"
          class="ep-side__recent-row"
          onclick={() => openRecent(item)}
        >
          <Cover src={item.coverUrl} alt={item.title} size="sm" className="ep-side__recent-cover" />
          <div class="ep-side__recent-tx">
            <div class="ep-side__recent-t ep-trunc">{item.title}</div>
            <div class="ep-side__recent-m">
              <span class="ep-trunc">{item.chapter ? $_("detail_chapterNumber", { value: item.chapter }) : item.subtitle}</span>
              {#if item.unread > 0}
                <span class="ep-side__recent-new">&nbsp;·&nbsp;<strong>{item.unread === 1 ? $_("shell_recentNewOne") : $_("activity_newCount", { count: item.unread })}</strong></span>
              {/if}
            </div>
          </div>
        </button>
      {/each}
    </div>
  {/if}

  <div class="ep-side__foot">
    <button
      type="button"
      class="ep-side__item"
      class:is-active={shownNav === "settings"}
      data-nav-id="settings"
      title={`${$_("shell.navigation.settings")} (${settingsShortcut})`}
      aria-label={$_("shell.navigation.settings")}
      aria-current={shownNav === "settings" ? "page" : undefined}
      onclick={() => commitNav("settings", () => setSettingsOpen(true))}
    >
      <span class="ep-side__ic" aria-hidden="true">
        <GearSix size={18} weight="regular" />
      </span>
      {#if !rail}
        <span class="ep-side__label ep-trunc">{$_("shell.navigation.settings")}</span>
      {:else}
        <span class="ep-side__fly" role="tooltip">{$_("shell.navigation.settings")}</span>
      {/if}
    </button>
  </div>
</aside>

<style>
  .ep-side {
    grid-column: 1;
    grid-row: 2;
    position: relative;
    z-index: 15;
    display: flex;
    flex-direction: column;
    padding: 8px 14px 16px;
    min-height: 0;
    background: transparent;
    color: var(--ep-ink-1);
    user-select: none;
  }

  .ep-side.is-rail {
    padding: 4px 8px 12px;
    align-items: center;
  }

  /* The same hairline field as the Settings finder, so both sidebars open on one line. */
  .ep-side__search {
    height: 30px;
    display: flex;
    align-items: center;
    gap: 16px;
    margin: 2px 12px 22px;
    padding: 0 0 0 1px;
    white-space: nowrap;
    color: var(--ep-ink-3);
    box-shadow: inset 0 -1px 0 var(--ep-line);
    flex: none;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-side__search:hover {
    color: var(--ep-ink-1);
  }

  .ep-side__search kbd {
    margin-left: auto;
    font-family: var(--ep-font-ui);
    font-size: 11px;
    font-weight: 500;
    line-height: 14px;
    color: var(--ep-ink-3);
    flex: none;
  }

  .ep-side.is-rail .ep-side__search {
    width: var(--ep-rail-item);
    height: calc(var(--ep-rail-item) - 4px);
    margin: 0 0 14px;
    padding: 0;
    box-shadow: none;
    justify-content: center;
  }

  .ep-side__nav {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .ep-side.is-rail .ep-side__nav {
    gap: 2px;
  }

  .ep-side__item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    height: 40px;
    padding: 0 12px;
    border-radius: var(--ep-radius-lg);
    color: var(--ep-ink-2);
    font-size: 13.5px;
    font-weight: 500;
    white-space: nowrap;
    text-align: left;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-side__item:hover,
  .ep-side__item.is-active {
    color: var(--ep-ink-1);
  }

  .ep-side__item.is-active .ep-side__ic {
    color: var(--ep-accent);
  }

  .ep-side__item--sm {
    height: 36px;
    font-weight: 400;
    font-size: 13px;
  }

  .ep-side.is-rail .ep-side__item {
    width: var(--ep-rail-item);
    height: var(--ep-rail-item);
    padding: 0;
    justify-content: center;
  }

  @media (max-width: 960px), (max-height: 680px) {
    .ep-side.is-rail .ep-side__ic :global(svg) {
      width: 16px;
      height: 16px;
    }

    .ep-side.is-rail .ep-side__search :global(svg) {
      width: 14px;
      height: 14px;
    }
  }

  .ep-side__ic {
    display: grid;
    place-items: center;
    flex: none;
    color: inherit;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-side__ic--quiet {
    color: var(--ep-ink-3);
    margin: 0 1px;
  }

  .ep-side__label {
    flex: 1;
    min-width: 0;
  }

  .ep-side__count {
    margin-left: auto;
    font-size: 12px;
    line-height: 18px;
    font-weight: 500;
    color: var(--ep-ink-3);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .ep-side__item.is-busy .ep-side__count {
    color: var(--ep-ink-2);
    font-variant-numeric: tabular-nums;
  }

  .ep-side__count--fresh {
    color: var(--ep-accent);
    font-variant-numeric: tabular-nums;
  }

  .ep-side__item.is-ok .ep-side__count {
    color: var(--ep-ok);
  }

  .ep-side__item.is-bad .ep-side__count {
    color: var(--ep-danger);
  }

  .ep-side__count.is-corner {
    position: absolute;
    top: 3px;
    right: 3px;
    margin: 0;
    font-size: 10px;
    font-weight: 600;
    line-height: 12px;
  }

  .ep-side__hl {
    position: absolute;
    left: 44px;
    right: 12px;
    bottom: 4px;
    height: 2px;
    border-radius: 2px;
    background: var(--ep-track);
    overflow: hidden;
  }

  .ep-side.is-rail .ep-side__hl {
    left: 9px;
    right: 9px;
  }

  .ep-side__hl i {
    display: block;
    height: 100%;
    background: var(--ep-accent);
    transition: width 200ms var(--ep-ease-out);
  }

  .ep-side__item.is-ok .ep-side__hl i {
    background: var(--ep-ok);
  }

  .ep-side__hl--indeterminate i {
    width: 38%;
    animation: ep-side-sweep 1200ms var(--ep-ease-out) infinite;
  }

  @keyframes ep-side-sweep {
    from { transform: translateX(-110%); }
    to { transform: translateX(270%); }
  }

  .ep-side__sec {
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    color: var(--ep-ink-3);
    padding: 0 12px 0 14px;
    margin: 34px 0 10px;
  }

  .ep-side__sec--head {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .ep-side__sec--head > span {
    margin-right: auto;
  }

  .ep-side__sec-btn {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    margin: -3px 0;
    border-radius: 6px;
    color: var(--ep-ink-3);
    transition: background-color 140ms var(--ep-ease-out), color 140ms var(--ep-ease-out);
  }

  /* shell.css .sec.sh i[data-lock]: the last glyph sits on the counts column below it. */
  .ep-side__sec-btn:last-child {
    margin-right: -7.5px;
  }

  .ep-side__sec-btn:hover {
    color: var(--ep-ink-1);
  }

  .ep-shelf-dot {
    width: 8px;
    height: 8px;
    border-radius: 3px;
    flex: none;
    margin: 0 5px;
    background: var(--ep-accent);
  }

  /* shell.css .app.rail .side .shelf: recents and shelves stay as 32px cells under the nav, 18px icons, 10px squares. */
  .ep-side.is-rail .ep-side__shelf .ep-side__item {
    height: 32px;
  }

  .ep-side.is-rail .ep-side__shelf .ep-side__ic :global(svg) {
    width: 18px;
    height: 18px;
  }

  .ep-side.is-rail .ep-shelf-dot {
    width: 10px;
    height: 10px;
    margin: 0;
  }

  .ep-shelf-dot--ok { background: var(--ep-ok); }
  .ep-shelf-dot--warn { background: var(--ep-warn); }
  .ep-shelf-dot--danger { background: var(--ep-danger); }

  /* shell.css .recent: 50px rows stacked without a gap. */
  .ep-side__recent {
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  .ep-side__recent-row {
    display: flex;
    align-items: center;
    gap: 11px;
    height: 50px;
    padding: 0 12px;
    border-radius: var(--ep-radius-lg);
    min-width: 0;
    letter-spacing: inherit;
    text-align: left;
  }

  .ep-side__recent-row:hover .ep-side__recent-t,
  .ep-side__recent-row:focus-visible .ep-side__recent-t {
    color: var(--ep-accent);
  }

  /* shell.css .recent .cover: 24×36, pulled 3px left so the art lines up with the nav icons. */
  .ep-side__recent-row :global(.ep-side__recent-cover) {
    width: 24px;
    height: 36px;
    margin-left: -3px;
    border-radius: 3px;
  }

  .ep-side__recent-tx {
    min-width: 0;
    flex: 1;
  }

  .ep-side__recent-t {
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    color: var(--ep-ink-1);
  }

  .ep-side__recent-m {
    display: flex;
    align-items: baseline;
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-3);
    margin-top: 1px;
    min-width: 0;
  }

  .ep-side__recent-new {
    flex: none;
    white-space: nowrap;
  }

  .ep-side__recent-m strong {
    font-weight: 500;
    color: var(--ep-accent);
  }

  .ep-side__foot {
    margin-top: auto;
    padding-top: 12px;
    display: flex;
    flex-direction: column;
  }

  /* shell.css .app.rail .side .nav.foot a: Settings is a shorter cell under the rail. */
  .ep-side.is-rail .ep-side__foot .ep-side__item {
    height: 36px;
  }

  .ep-side__fly {
    position: absolute;
    left: 50px;
    top: 50%;
    transform: translateY(-50%);
    z-index: 40;
    display: none;
    align-items: center;
    gap: 10px;
    height: 30px;
    padding: 0 10px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-bg-overlay);
    box-shadow: var(--ep-shadow-overlay);
    color: var(--ep-ink-1);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    white-space: nowrap;
    pointer-events: none;
  }

  .ep-side__fly em {
    font-style: normal;
    color: var(--ep-ink-3);
  }

  .ep-side.is-rail .ep-side__item:hover .ep-side__fly,
  .ep-side.is-rail .ep-side__item:focus-visible .ep-side__fly {
    display: flex;
  }
</style>
