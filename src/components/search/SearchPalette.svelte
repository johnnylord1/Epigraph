<script lang="ts">
  import { innerWidth } from "svelte/reactivity/window";
  import { onMount, tick } from "svelte";
  import { ArrowClockwise, ArrowLeft, ArrowRight, Book, BookOpen, ClockCounterClockwise, Cloud, Compass, DownloadSimple, FolderSimple, Gear, HardDrive, Image, Info, Keyboard, Lock, MagnifyingGlass, Palette, Play, ShieldCheck, SidebarSimple, SlidersHorizontal, Target, UploadSimple, Wrench, X } from "phosphor-svelte";
  import { _ , translate } from "../../lib/i18n/runtime";
  import { formatWorkStatus } from "../../lib/i18n/format";
  import { getManagedSourceRuntime, type SourceRef } from "../../lib/manga/runtime";
  import { fetchSourceMangaSearchWithFallback } from "../../lib/manga/sourceSearch";
  import { resolveMangaCoverUrl, type MangaCoverContext } from "../../lib/manga/coverResolver";
  import { BookAssetResolver } from "../../lib/books/assets";
  import { getSessionLibraryCoverUrl } from "../../lib/library/coverCache";
  import { visibleManga, shouldHideSource } from "../../lib/util";
  import { isConfirmedAntibotChallengeMessage, isSourceChallengeMessage, sourceAccessErrorMessage } from "../../lib/sourceAccess";
  import {
    loadTrustedInstalledNovelSources,
    readInstalledNovelDetails,
    searchInstalledNovelSource,
  } from "../../lib/novels/sources";
  import { createNovelLibraryId } from "../../lib/novels/domain";
  import {
    buildNovelDetailRecordFromLibrary,
    isNovelInLibrary,
    peekNovelLibraryState,
  } from "../../lib/novels/libraryState";
  import { normalizeSearchText } from "../../lib/search/normalize";
  import { extractedChapterNumber } from "../../lib/migration/chapterMapping";
  import { getCategoryDisplayName } from "../../lib/library/categories";
  import { chapterLabel } from "../../lib/library/chapterLabel";
  import { isKeybindRecording } from "../../lib/keybinds";
  import { knownSources } from "../../lib/ui/navActivity.svelte";
  import { rankSearchResults } from "../../lib/search/ranking";
  import {
    createBrowseNovelResult,
    createBrowseResult,
    createCatalogProvider,
  } from "../../lib/search/providers";
  import { SearchController } from "../../lib/search/controller";
  import { SETTINGS_SEARCH_CATALOG, settingsSearchWords } from "../../lib/search/settingsCatalog";
  import { prefersReducedMotion } from "../../lib/motion/motion";
  import type { SearchBrowseContentType, SearchCatalog, SearchContext, SearchResult } from "../../lib/search/types";
  import type { Manga, Source } from "../../lib/types";
  import NocturneState from "../shared/NocturneState.svelte";
  import {
    addToast,
    openMangaDetail,
    setActiveBookId,
    setActiveNovelDetail,
    setLibraryFilter,
    setLibrarySection,
    setNavPage,
    setRuntimeSettingsTab,
    setSearchQuery,
    setSearchTabHint,
    store,
    updateSettings,
  } from "../../store/state.svelte";

  type PaletteView = "global" | "browse";
  type SearchScope = "all" | "library" | "downloads" | "settings" | "actions";
  type RecentSearch = { query: string; context: SearchContext };
  const PALETTE_OVERLAY_MS = 160;
  const RECENT_SEARCHES_KEY = "epigraph.search.recents.v1";
  const SEARCH_SCOPES: Array<{ id: SearchScope; key: string }> = [
    { id: "all", key: "browse_search_all" },
    { id: "library", key: "shell.navigation.library" },
    { id: "downloads", key: "shell.navigation.downloads" },
    { id: "settings", key: "shell.navigation.settings" },
    { id: "actions", key: "sources.table.actions" },
  ];
  // The same glyphs the Settings navigator shows for each tab.
  type Glyph = typeof Gear;
  const SETTINGS_ICONS: Record<string, Glyph> = {
    general: Gear,
    appearance: Palette,
    keybinds: Keyboard,
    reader: BookOpen,
    library: Image,
    folders: FolderSimple,
    categories: FolderSimple,
    content: ShieldCheck,
    tracking: Target,
    sync: Cloud,
    storage: HardDrive,
    performance: SlidersHorizontal,
    security: Lock,
    about: Info,
    devtools: Wrench,
  };
  type BrowseSourceGroup = {
    id: string;
    label: string;
    lang: string;
    results: SearchResult[];
    loading: boolean;
    error: string | null;
  };

  // The sidebar collapses on its own below 1180px unless the user chose otherwise (Layout.svelte).
  const sidebarCollapsed = $derived(Boolean(store.settings.compactSidebar) || (innerWidth.current ?? 1280) < 1180);
  let activeResultId = $state<string | null>(null);
  let keyboardNavigationStarted = $state(false);
  let localResults = $state.raw<SearchResult[]>([]);
  let remoteResults = $state.raw<SearchResult[]>([]);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let previousFocus: HTMLElement | null = null;
  let focusOriginContext: SearchContext | null = null;
  let focusOriginNavPage: string | null = null;
  let focusOriginLibrarySection: string | null = null;
  let paletteRoot = $state<HTMLElement | null>(null);
  let paletteRequested = $state(false);
  let activeScope = $state<SearchScope>("all");
  let recentSearches = $state<RecentSearch[]>([]);
  /** The chosen row before anything is typed: the works to resume, then the recent searches. */
  let activeHomeIndex = $state(0);
  let paletteInput = $state<HTMLInputElement | null>(null);
  let localSearchTimer: ReturnType<typeof setTimeout> | null = null;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let lastQueryKey = "";
  let activeController: SearchController | null = null;
  let controllerScopeKey = "";
  let controllerCatalogDependencies: unknown[] = [];
  let queryRequestId = 0;
  let renderedQuery = $state("");
  let renderedContext = $state<SearchContext>("home");
  let failedImages = $state(new Set<string>());
  let retriedImages = $state(new Set<string>());
  let paletteView = $state<PaletteView>("global");
  let browseCanGoBack = $state(false);
  let browseQuery = $state("");
  let browseContentType = $state<SearchBrowseContentType>("manga");
  let browseGroups = $state.raw<BrowseSourceGroup[]>([]);
  let browseLoadingSources = $state(false);
  let browseLoadError = $state<string | null>(null);
  let browseAbortController: AbortController | null = null;
  let browseRequestId = 0;
  let browseStartHeight = $state(0);
  let browseViewExpanded = $state(false);
  let searchWasOpen = false;
  const paletteOpen = $derived(store.searchOpen || paletteRequested);

  function resolveWithin<T>(
    promise: Promise<T>,
    fallback: T,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<T> {
    return new Promise((resolve) => {
      if (signal.aborted) {
        resolve(fallback);
        return;
      }
      let settled = false;
      const finish = (value: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        resolve(value);
      };
      const abort = () => finish(fallback);
      const timer = setTimeout(() => finish(fallback), timeoutMs);
      signal.addEventListener("abort", abort, { once: true });
      void promise.then(finish, () => finish(fallback));
    });
  }

  function currentContext(): SearchContext {
    if (store.searchOpen) return store.searchContext;
    // Ctrl+K searches the whole app from every page; a page's own field searches only that page.
    return "home";
  }

  function scopeLabel(scope: { key: string }) {
    return $_(scope.key);
  }

  function resultScope(result: SearchResult): SearchScope {
    if (["comic", "book", "collection", "browse-item", "novel-library", "novel-source"].includes(result.type)) return "library";
    if (result.type === "download") return "downloads";
    if (["setting", "settings-page"].includes(result.type)) return "settings";
    return "actions";
  }

  function setScope(scope: SearchScope) {
    activeScope = scope;
    activeResultId = null;
    keyboardNavigationStarted = false;
  }

  function scopeCount(scope: SearchScope) {
    if (scope === "all") return rankedResults.length + (browseSearchAction ? 1 : 0);
    return rankedResults.filter((result) => resultScope(result) === scope).length
      + (scope === "actions" && browseSearchAction ? 1 : 0);
  }

  function loadRecentSearches() {
    try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(RECENT_SEARCHES_KEY) ?? "[]");
      if (!Array.isArray(parsed)) return;
      const contexts: SearchContext[] = ["home", "library", "browse", "settings", "downloads"];
      recentSearches = parsed
        .filter((entry): entry is RecentSearch => !!entry && typeof entry.query === "string" && contexts.includes(entry.context))
        .map((entry) => ({ query: entry.query.trim(), context: recentContext(entry.context) }))
        .filter((entry) => entry.query.length > 0)
        .slice(0, 5);
    } catch {
      recentSearches = [];
    }
  }

  // Searches kept from a single page run again over the whole app.
  function recentContext(context: SearchContext): SearchContext {
    return context === "browse" ? "browse" : "home";
  }

  function rememberSearch(query: string, context: SearchContext) {
    const cleanQuery = query.trim();
    if (!cleanQuery) return;
    const normalized = normalizeSearchText(cleanQuery);
    recentSearches = [
      { query: cleanQuery, context: recentContext(context) },
      ...recentSearches.filter((entry) => normalizeSearchText(entry.query) !== normalized),
    ].slice(0, 5);
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(recentSearches));
    } catch {
      // Recent searches are a convenience; storage can be unavailable in private contexts.
    }
  }

  function runRecentSearch(entry: RecentSearch) {
    paletteRequested = false;
    activeScope = "all";
    store.openSearchPalette(entry.context, entry.query);
  }

  function clearRecentSearches() {
    recentSearches = [];
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // Keep the current palette usable even when storage is unavailable.
    }
  }

  function buildCatalog(): SearchCatalog {
    const chaptersByNovelId = new Map<string, typeof store.searchNovelLibraryChapters>();
    for (const chapter of store.searchNovelLibraryChapters) {
      const chapters = chaptersByNovelId.get(chapter.novelId) ?? [];
      chapters.push(chapter);
      chaptersByNovelId.set(chapter.novelId, chapters);
    }
    return {
      libraryManga: store.libraryMangaSnapshot,
      books: store.books,
      bookProgress: store.bookProgress,
      novels: store.searchNovelLibraryEntries.map((entry) => ({
        entry,
        chapters: chaptersByNovelId.get(entry.id) ?? [],
      })),
      collections: [
        ...store.categories.map((category) => ({
          id: String(category.id),
          title: category.name,
          librarySection: "comics" as const,
        })),
        ...store.settings.booksCategories.map((category) => ({
          id: category.id,
          title: category.name,
          librarySection: "books" as const,
        })),
      ],
      settings: SETTINGS_SEARCH_CATALOG.map((entry) => ({
        ...entry,
        keywords: [...(entry.keywords ?? []), ...settingsSearchWords(entry.tab, translate)],
        title: translate(entry.titleKey),
        description: translate(entry.descriptionKey),
        groupLabel: translate(entry.groupKey),
      })),
      downloads: store.searchDownloads,
      pages: [
        { id: "page:library", title: translate("library.eyebrow"), description: translate("library.search.comics"), action: { kind: "navigate", page: "library" } },
        { id: "page:browse", title: translate("browse.tabs.search"), description: translate("browse.search.placeholderKeyword"), action: { kind: "navigate", page: "browse", searchTab: "keyword" } },
        { id: "page:downloads", title: translate("downloads.title"), description: translate("downloads.searchPlaceholder"), action: { kind: "navigate", page: "downloads" } },
        { id: "page:settings", title: translate("settings.nav.general"), description: translate("settings_inline.searchSettings"), action: { kind: "navigate", page: "settings" } },
      ],
    };
  }

  function browseErrorMessage(cause: unknown, contentKind: "manga" | "novels") {
    const message = sourceAccessErrorMessage(cause);
    const challenge = contentKind === "manga"
      ? isConfirmedAntibotChallengeMessage(message)
      : isSourceChallengeMessage(message);
    if (!challenge) return message;
    return store.settings.flareSolverrEnabled
      ? translate("novelSources.errors.blockedFlareEnabled")
      : translate("novelSources.errors.blockedFlareDisabled");
  }

  function preferredLanguageSources<T extends { lang: string }>(sources: T[]): T[] {
    const preferred = store.settings.preferredExtensionLang?.trim().toLowerCase();
    if (preferred && sources.some((source) => source.lang.toLowerCase() === preferred)) {
      return sources.filter((source) => source.lang.toLowerCase() === preferred);
    }
    const firstLanguage = [...new Set(sources.map((source) => source.lang))].sort()[0];
    return firstLanguage ? sources.filter((source) => source.lang === firstLanguage) : sources;
  }

  function withMangaSource(manga: Manga, source: Source): Manga {
    return {
      ...manga,
      sourceId: manga.sourceId ?? source.id,
      source: manga.source ?? source,
    };
  }

  function runtimeSourceToSource(source: SourceRef): Source {
    return {
      id: source.id,
      name: source.name,
      lang: source.language,
      displayName: source.displayName,
      iconUrl: source.iconUrl ?? "",
      isNsfw: source.isNsfw,
      extension: source.extensionPackageName
        ? {
            pkgName: source.extensionPackageName,
            name: source.displayName,
            lang: source.language,
          }
        : null,
    };
  }

  async function runBrowseConcurrent<T>(
    items: T[],
    signal: AbortSignal,
    work: (item: T) => Promise<void>,
  ) {
    let index = 0;
    async function worker() {
      while (index < items.length && !signal.aborted) {
        const item = items[index++];
        await work(item).catch(() => {});
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, items.length) }, worker));
  }

  function updateBrowseGroup(
    id: string,
    next: Partial<Pick<BrowseSourceGroup, "results" | "loading" | "error">>,
    requestId: number,
  ) {
    if (requestId !== browseRequestId) return;
    browseGroups = browseGroups.map((group) => group.id === id ? { ...group, ...next } : group);
  }

  async function searchBrowseManga(query: string, controller: AbortController, requestId: number) {
    const runtime = await getManagedSourceRuntime();
    const sourceRefs = await runtime.listSources(controller.signal);
    if (controller.signal.aborted || requestId !== browseRequestId) return;
    const sources = preferredLanguageSources(
      sourceRefs
        .map(runtimeSourceToSource)
        .filter((source) => source.id !== "0")
        .filter((source) => !shouldHideSource(source, store.settings)),
    );
    browseGroups = sources.map((source) => ({
      id: source.id,
      label: source.displayName,
      lang: source.lang,
      results: [],
      loading: true,
      error: null,
    }));
    browseLoadingSources = false;
    await runBrowseConcurrent(sources, controller.signal, async (source) => {
      try {
        const mangas = await fetchSourceMangaSearchWithFallback({
          sourceId: source.id,
          query,
          signal: controller.signal,
          timeoutMs: 8000,
        });
        if (controller.signal.aborted) return;
        const results = mangas
          .filter(visibleManga(store.settings))
          .map((manga) => createBrowseResult(withMangaSource(manga, source)));
        updateBrowseGroup(source.id, { results, loading: false }, requestId);
      } catch (cause) {
        if (controller.signal.aborted || (cause as { name?: string })?.name === "AbortError") return;
        updateBrowseGroup(source.id, {
          loading: false,
          error: browseErrorMessage(cause, "manga"),
        }, requestId);
      }
    });
  }

  async function searchBrowseNovels(query: string, controller: AbortController, requestId: number) {
    const scope = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };
    const loaded = await resolveWithin(
      loadTrustedInstalledNovelSources(scope),
      [],
      controller.signal,
      3000,
    );
    if (controller.signal.aborted || requestId !== browseRequestId) return;
    const enabled = loaded.filter((source) => source.enabled);
    const sources = preferredLanguageSources(enabled);
    browseGroups = sources.map((source) => ({
      id: source.pluginId,
      label: source.name,
      lang: source.lang,
      results: [],
      loading: true,
      error: null,
    }));
    browseLoadingSources = false;
    await runBrowseConcurrent(sources, controller.signal, async (source) => {
      try {
        const novels = await resolveWithin(
          searchInstalledNovelSource(scope, source.pluginId, query, 1),
          [],
          controller.signal,
          8000,
        );
        if (controller.signal.aborted) return;
        updateBrowseGroup(source.pluginId, {
          results: novels.map((novel) => createBrowseNovelResult({ source, novel })),
          loading: false,
        }, requestId);
      } catch (cause) {
        if (controller.signal.aborted || (cause as { name?: string })?.name === "AbortError") return;
        updateBrowseGroup(source.pluginId, {
          loading: false,
          error: browseErrorMessage(cause, "novels"),
        }, requestId);
      }
    });
  }

  function scopeKey() {
    return [
      currentContext(),
      store.librarySection,
      store.searchBrowseContentType,
      store.searchBrowseSurface,
    ].join(":");
  }

  function catalogDependencies(): unknown[] {
    return [
      $_("browse_search_all"),
      store.libraryMangaSnapshot,
      store.books,
      store.bookProgress,
      store.searchNovelLibraryEntries,
      store.searchNovelLibraryChapters,
      store.categories,
      store.settings,
      store.searchDownloads,
    ];
  }

  function controllerForContext() {
    const nextScopeKey = scopeKey();
    const nextDependencies = catalogDependencies();
    const catalogUnchanged =
      controllerCatalogDependencies.length === nextDependencies.length
      && nextDependencies.every((dependency, index) => dependency === controllerCatalogDependencies[index]);
    if (activeController && controllerScopeKey === nextScopeKey && catalogUnchanged) {
      return activeController;
    }
    activeController?.cancel();
    controllerScopeKey = nextScopeKey;
    controllerCatalogDependencies = nextDependencies;
    activeController = new SearchController([
      createCatalogProvider(buildCatalog()),
    ]);
    return activeController;
  }

  function resultIdentity(result: SearchResult) {
    if (["comic", "browse-item"].includes(result.type)) {
      return `comic:${normalizeSearchText(result.title)}`;
    }
    if (["book", "novel-library", "novel-source"].includes(result.type)) {
      return `book:${normalizeSearchText(result.title)}`;
    }
    return result.id;
  }

  const rankedResults = $derived.by(() => {
    const ranked = rankSearchResults(
      [...localResults, ...remoteResults],
      renderedQuery,
      renderedContext,
    );
    const seen = new Set<string>();
    return ranked.filter((result) => {
      const identity = resultIdentity(result);
      if (!identity || seen.has(identity)) return false;
      seen.add(identity);
      return true;
    }).slice(0, 40);
  });

  const scopedResults = $derived(activeScope === "all"
    ? rankedResults
    : rankedResults.filter((result) => resultScope(result) === activeScope));
  const groupedResults = $derived.by(() => {
    const groups = new Map<string, SearchResult[]>();
    for (const result of scopedResults) {
      const entries = groups.get(result.group) ?? [];
      entries.push(result);
      groups.set(result.group, entries);
    }
    return [...groups.entries()].map(([key, entries]) => ({ key, label: entries[0].groupLabel, entries }));
  });

  const browseDisplayResults = $derived(browseGroups.flatMap((group) => group.results));
  const browseSearching = $derived(
    browseLoadingSources || browseGroups.some((group) => group.loading),
  );
  const browseSearchAction: SearchResult | null = $derived.by(() => {
    const query = renderedQuery.trim();
    if (!query || renderedContext === "browse" || paletteView === "browse") return null;
    return {
      id: "action:search-in-browse",
      type: "action",
      title: $_("browse.search.searchInBrowse"),
      description: $_("browse.search.placeholderKeyword"),
      group: "browse-scope",
      groupLabel: $_("browse.tabs.search"),
      action: {
        kind: "browse",
        query,
        contentType: store.librarySection === "books" ? "novels" : "manga",
      },
    };
  });
  // The same sources the handoff searches; unknown until Home has listed them.
  const browseSourceCount = $derived(store.librarySection === "books" ? 0 : preferredLanguageSources(
    knownSources.list.filter((source) => source.id !== "0" && !shouldHideSource(source, store.settings)),
  ).length);
  const globalDisplayResults = $derived.by(() => [
    ...groupedResults.flatMap((group) => group.entries),
    ...(browseSearchAction && (activeScope === "all" || activeScope === "actions") ? [browseSearchAction] : []),
  ]);
  const displayResults = $derived(
    paletteView === "browse" ? browseDisplayResults : globalDisplayResults,
  );
  function highlightParts(text: string, query: string): Array<{ text: string; hit: boolean }> {
    const trimmed = query.trim();
    if (!trimmed) return [{ text, hit: false }];
    const lowerText = text.toLowerCase();
    const lowerQuery = trimmed.toLowerCase();
    const idx = lowerText.indexOf(lowerQuery);
    if (idx < 0) return [{ text, hit: false }];
    const parts: Array<{ text: string; hit: boolean }> = [];
    if (idx > 0) parts.push({ text: text.slice(0, idx), hit: false });
    parts.push({ text: text.slice(idx, idx + trimmed.length), hit: true });
    if (idx + trimmed.length < text.length) parts.push({ text: text.slice(idx + trimmed.length), hit: false });
    return parts;
  }

  const jumpBackInResults = $derived.by((): SearchResult[] => {
    const out: SearchResult[] = [];
    const seen = new Set<number>();
    for (const entry of store.history ?? []) {
      if (seen.has(entry.mangaId)) continue;
      seen.add(entry.mangaId);
      const manga = store.libraryMangaSnapshot.find((m) => m.id === entry.mangaId);
      if (!manga) continue;
      out.push({
        id: `jump:manga:${manga.id}`,
        type: "comic",
        title: manga.title,
        description: chapterLabel(entry.chapterName),
        group: "jump",
        groupLabel: $_("commandPalette_jumpBackIn"),
        metadata: {
          cover: resolveMangaCoverUrl(entry.thumbnailUrl || manga.thumbnailUrl, {
            context: "library",
            persistence: "persistent",
            cacheGeneration: store.libraryCoverCacheGeneration,
          }),
          unread: manga.unreadCount ?? 0,
        },
        action: { kind: "manga", manga },
      });
      if (out.length >= 3) break;
    }
    if (out.length === 0) {
      for (const manga of store.libraryMangaSnapshot.slice(0, 3)) {
        out.push({
          id: `jump:manga:${manga.id}`,
          type: "comic",
          title: manga.title,
          description: manga.unreadCount
            ? manga.unreadCount === 1
              ? $_("commandPalette_unreadOne")
              : $_("commandPalette_unreadMany", { count: manga.unreadCount })
            : "",
          group: "jump",
          groupLabel: $_("commandPalette_jumpBackIn"),
          metadata: {
            cover: resolveMangaCoverUrl(manga.thumbnailUrl, {
              context: "library",
              persistence: "persistent",
              cacheGeneration: store.libraryCoverCacheGeneration,
            }),
            unread: manga.unreadCount ?? 0,
          },
          action: { kind: "manga", manga },
        });
      }
    }
    return out;
  });

  const selectedResult = $derived(
    displayResults.find((result) => result.id === activeResultId)
      ?? displayResults[0]
      ?? (!renderedQuery.trim() ? jumpBackInResults[activeHomeIndex] ?? jumpBackInResults[0] ?? null : null),
  );
  const liveStatusMessage = $derived.by(() => {
    if (!store.searchEngaged) return "";
    if (paletteView === "browse") {
      if (browseLoadError) return browseLoadError;
      if (browseSearching) return $_("ui_loading");
      if (browseDisplayResults.length === 0) return $_("ui_noResults");
      return "";
    }
    if (error) return error;
    if (!store.searchQuery.trim()) return $_("ui_typeATitleToSearch");
    if (paletteOpen && renderedQuery.trim() && scopedResults.length === 0 && !loading) return $_("ui_noResults");
    return "";
  });

  function isWorkResult(result: SearchResult): boolean {
    return ["comic", "browse-item", "book", "novel-library", "novel-source"].includes(result.type);
  }

  function resultWorkSynopsis(result: SearchResult): string {
    const metadataSynopsis = result.metadata?.synopsis;
    if (typeof metadataSynopsis === "string" && metadataSynopsis.trim()) return metadataSynopsis.trim();

    const action = result.action;
    if (action.kind === "manga") return action.manga.description?.trim() ?? "";
    if (action.kind === "book") {
      return store.books.find((book) => String(book.id) === action.bookId)?.description?.trim() ?? "";
    }
    if (action.kind === "novel-library") return action.entry.description?.trim() ?? "";
    return "";
  }

  function resultWorkProgress(result: SearchResult): { percent: number; label: string } | null {
    if (result.metadata?.progress !== undefined) {
      const pct = Math.max(0, Math.min(100, Number(result.metadata.progress)));
      return { percent: pct, label: `${pct}%` };
    }
    if (result.action.kind === "manga") {
      const manga = result.action.manga;
      const total = manga.chapterCount ?? manga.chapters?.totalCount ?? 0;
      if (total > 0) {
        const read = Math.max(0, total - (manga.unreadCount ?? 0));
        const pct = Math.max(0, Math.min(100, Math.round((read / total) * 100)));
        return { percent: pct, label: $_("commandPalette_chapterProgress", { read, total }) };
      }
    }
    return null;
  }

  function resultWorkAuthor(result: SearchResult): string {
    if (result.action.kind === "manga") {
      return result.action.manga.author?.trim() || result.action.manga.artist?.trim() || "";
    }
    if (result.action.kind === "book") {
      const { bookId } = result.action;
      return store.books.find((book) => String(book.id) === bookId)?.author?.trim() ?? "";
    }
    if (result.action.kind === "novel-library") {
      return result.action.entry.author?.trim() ?? "";
    }
    return "";
  }

  function resultIcon(result: SearchResult): Glyph {
    if (result.action.kind === "setting") return SETTINGS_ICONS[result.action.tab] ?? SlidersHorizontal;
    if (result.type === "download") return DownloadSimple;
    if (["book", "novel-library", "novel-source"].includes(result.type)) return Book;
    if (["comic", "browse-item"].includes(result.type)) return BookOpen;
    return ArrowRight;
  }

  /** Where a saved comic stands: its shelf and the last chapter opened ("Reading · Chapter 88"). */
  function resultWorkStanding(result: SearchResult): string {
    if (result.type !== "comic" || result.action.kind !== "manga") return "";
    const mangaId = result.action.manga.id;
    const shelf = store.categories.find((category) =>
      category.id !== 0 && category.mangas?.nodes.some((manga) => manga.id === mangaId));
    const chapterName = store.history.find((entry) => entry.mangaId === mangaId)?.chapterName?.trim() ?? "";
    const chapterNumber = extractedChapterNumber(chapterName);
    return [
      getCategoryDisplayName(shelf),
      chapterNumber ? $_("detail.chapterNumber", { value: chapterNumber }) : chapterName,
    ].filter(Boolean).join(" · ");
  }

  function resultWorkSource(result: SearchResult): string {
    const source = result.metadata?.source;
    return typeof source === "string" && source.trim() ? source : $_("ui_source");
  }

  /** Empty when the source does not say: "Unknown" under a title tells the reader nothing. */
  function resultWorkStatus(result: SearchResult): string {
    const status = result.metadata?.status;
    if (typeof status !== "string" || !status.trim()) return "";
    const label = formatWorkStatus(status);
    return label === $_("library.status.unknown") ? "" : label;
  }

  function sourceLabelAlreadyIncludesLanguage(label: string, language: string): boolean {
    const normalizedLanguage = language.trim().toLocaleUpperCase();
    const trimmedLabel = label.trim();
    if (!normalizedLanguage || !trimmedLabel.endsWith(")")) return false;
    const markerStart = trimmedLabel.lastIndexOf("(");
    if (markerStart < 0) return false;
    return trimmedLabel.slice(markerStart + 1, -1).trim().toLocaleUpperCase() === normalizedLanguage;
  }

  function canRestoreSearchFocus(target: HTMLElement): boolean {
    if (
      !target.isConnected
      || focusOriginContext !== store.searchContext
      || focusOriginNavPage !== store.navPage
      || focusOriginLibrarySection !== store.librarySection
      || target.closest("[inert]")
      || target.matches(":disabled")
    ) {
      return false;
    }
    const style = getComputedStyle(target);
    return style.display !== "none" && style.visibility !== "hidden";
  }

  function dismissSearchPalette() {
    if (renderedQuery.trim()) rememberSearch(renderedQuery, renderedContext);
    paletteRequested = false;
    store.closeSearchPalette(true);
  }

  function activeResult() {
    return selectedResult;
  }

  function previewResult(result: SearchResult) {
    activeResultId = result.id;
  }

  function mangaCoverContext(): MangaCoverContext {
    if (paletteView === "browse") return "browse";
    const context = renderedContext;
    if (context === "browse") return "browse";
    if (context === "downloads") return "downloads";
    if (context === "library") return "library";
    return "home";
  }

  // The Library may have recovered a cover after the search index captured the title, so reuse the
  // URL its grid already loaded, and retry a failed cover once with a fresh URL before the icon.
  function resultImageUrl(result: SearchResult): string {
    const url = baseResultImageUrl(result);
    if (!url || !retriedImages.has(result.id)) return url;
    return `${url}${url.includes("?") ? "&" : "?"}epigraph_cover_retry=1`;
  }

  function handleResultImageError(result: SearchResult) {
    if (!retriedImages.has(result.id)) {
      retriedImages = new Set(retriedImages).add(result.id);
      return;
    }
    failedImages = new Set(failedImages).add(result.id);
  }

  function baseResultImageUrl(result: SearchResult): string {
    if (result.action.kind === "manga") {
      const manga = result.action.manga;
      const libraryUrl = manga.inLibrary
        ? getSessionLibraryCoverUrl({
            profileId: store.runtimeResolvedLocalProfileId,
            serverUrl: store.runtimeServerUrl,
            coverCacheGeneration: store.libraryCoverCacheGeneration,
          }, manga)
        : null;
      if (libraryUrl) return libraryUrl;
      return resolveMangaCoverUrl(manga, {
        context: mangaCoverContext(),
        persistence: result.action.manga.inLibrary ? "persistent" : "memory",
        cacheGeneration: store.libraryCoverCacheGeneration,
      });
    }
    if (result.action.kind === "download" && "chapterId" in result.action) {
      return resolveMangaCoverUrl(result.image, {
        context: "downloads",
        persistence: "persistent",
        cacheGeneration: store.libraryCoverCacheGeneration,
      });
    }
    if (result.action.kind === "book") {
      const bookId = result.action.bookId;
      const book = store.books.find((entry) => entry.id === bookId);
      return book ? BookAssetResolver.resolveCoverSrc(book) ?? book.hardcoverCoverUrl ?? book.coverUrl ?? "" : "";
    }
    return result.image?.trim() ?? "";
  }

  async function runBrowseSubviewSearch(query: string) {
    const trimmed = query.trim();
    if (!trimmed) return;
    browseAbortController?.abort();
    const controller = new AbortController();
    browseAbortController = controller;
    const requestId = ++browseRequestId;
    browseQuery = trimmed;
    browseGroups = [];
    browseLoadError = null;
    browseLoadingSources = true;
    activeResultId = null;
    keyboardNavigationStarted = false;
    failedImages = new Set();
    retriedImages = new Set();
    try {
      if (browseContentType === "novels") {
        await searchBrowseNovels(trimmed, controller, requestId);
      } else {
        await searchBrowseManga(trimmed, controller, requestId);
      }
    } catch (cause) {
      if (controller.signal.aborted || requestId !== browseRequestId) return;
      browseLoadError = browseErrorMessage(cause, browseContentType);
    } finally {
      if (requestId === browseRequestId) browseLoadingSources = false;
    }
  }

  function openBrowseSubview(result: SearchResult) {
    if (result.action.kind !== "browse" || paletteView === "browse") return;
    browseStartHeight = paletteRoot?.getBoundingClientRect().height ?? 0;
    browseViewExpanded = false;
    browseContentType = result.action.contentType
      ?? (store.librarySection === "books" ? "novels" : "manga");
    browseCanGoBack = renderedContext !== "browse";
    paletteView = "browse";
    void tick().then(() => {
      if (paletteView !== "browse" || !store.searchOpen) return;
      paletteRoot?.getBoundingClientRect();
      requestAnimationFrame(() => {
        if (paletteView === "browse" && store.searchOpen) browseViewExpanded = true;
      });
    });
    void runBrowseSubviewSearch(result.action.query);
  }

  async function returnToGlobalSearch() {
    browseAbortController?.abort();
    browseRequestId += 1;
    browseGroups = [];
    browseLoadError = null;
    browseLoadingSources = false;
    paletteView = "global";
    browseCanGoBack = false;
    browseViewExpanded = false;
    browseStartHeight = 0;
    lastQueryKey = "";
    runQuery(renderedQuery);
    activeResultId = "action:search-in-browse";
    keyboardNavigationStarted = true;
    await tick();
    paletteInput?.focus({ preventScroll: true });
  }

  async function selectResult(result: SearchResult | null) {
    if (!result) return;
    rememberSearch(renderedQuery, renderedContext);
    if (result.action.kind === "browse") {
      openBrowseSubview(result);
      return;
    }
    browseAbortController?.abort();
    paletteRequested = false;
    store.closeSearchPalette(false);
    switch (result.action.kind) {
      case "collection":
        setLibrarySection(result.action.librarySection);
        setNavPage("library");
        if (result.action.librarySection === "books") {
          updateSettings({
            booksLibraryUi: {
              ...store.settings.booksLibraryUi,
              activeCategoryId: result.action.collectionId,
            },
          });
        } else {
          setLibraryFilter(result.action.collectionId);
        }
        break;
      case "manga":
        openMangaDetail(result.action.manga);
        break;
      case "book":
        setLibrarySection("books");
        setNavPage("library");
        setActiveBookId(result.action.bookId);
        break;
      case "novel-library":
        setLibrarySection("books");
        setNavPage("library");
        setActiveNovelDetail({
          novel: buildNovelDetailRecordFromLibrary(result.action.entry, result.action.chapters),
          inLibrary: true,
        });
        break;
      case "novel-source":
        try {
          const scope = {
            profileId: store.runtimeResolvedLocalProfileId,
            serverUrl: store.runtimeServerUrl,
          };
          const detail = await readInstalledNovelDetails(
            scope,
            result.action.source.pluginId,
            result.action.novel.path,
            {
              title: result.action.novel.title,
              coverUrl: result.action.novel.coverUrl,
            },
          );
          const libraryState = peekNovelLibraryState(scope);
          setActiveNovelDetail({
            novel: detail,
            inLibrary: isNovelInLibrary(
              libraryState,
              createNovelLibraryId(result.action.novel.sourceId, result.action.novel.path),
            ),
          });
        } catch (cause) {
          addToast({
            kind: "error",
            title: translate("novelSources_errors_openDetailTitle"),
            body: cause instanceof Error ? cause.message : translate("ui_epigraphCouldnTOpenThisNovel"),
          });
        }
        break;
      case "setting":
        store.setSettingsOpen(true);
        setRuntimeSettingsTab(result.action.tab);
        if (result.action.targetId) {
          const targetId = result.action.targetId;
          void tick().then(() => {
            const target = document.getElementById(targetId);
            target?.scrollIntoView({ block: "center" });
            target?.focus({ preventScroll: true });
          });
        }
        break;
      case "download":
        const downloadRow = "novelId" in result.action
          ? `[data-download-novel-id="${CSS.escape(result.action.novelId)}"]`
          : `[data-download-chapter-id="${result.action.chapterId}"]`;
        setNavPage("downloads");
        void tick().then(() => {
          const target = document.querySelector<HTMLElement>(downloadRow);
          target?.scrollIntoView({ block: "center" });
          target?.focus({ preventScroll: true });
        });
        break;
      case "navigate":
        if (result.action.librarySection) setLibrarySection(result.action.librarySection);
        if (result.action.searchTab) setSearchTabHint(result.action.searchTab);
        setNavPage(result.action.page === "browse" ? "search" : result.action.page);
        break;
    }
  }

  function updateQuery(value: string, keepPaletteOpen = false) {
    renderedQuery = value;
    renderedContext = currentContext();
    setSearchQuery(value);
    if (!value.trim()) {
      if (localSearchTimer) clearTimeout(localSearchTimer);
      localSearchTimer = null;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = null;
      lastQueryKey = "";
      localResults = [];
      remoteResults = [];
      activeResultId = null;
      activeHomeIndex = 0;
      error = null;
      loading = false;
      if (keepPaletteOpen) return;
      // Erasing the query while still typing keeps the search engaged, like Escape does, so the dim
      // stays put instead of fading out and back in on the next keystroke.
      const typing = document.activeElement instanceof HTMLInputElement
        && document.activeElement.matches(".n-search__input, .search-palette__input");
      if (typing) clearFocusedQuery();
      else dismissSearchPalette();
      return;
    }
    if (paletteView === "browse") {
      browseQuery = value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        void runBrowseSubviewSearch(value);
      }, 250);
      return;
    }
    if (localSearchTimer) clearTimeout(localSearchTimer);
    localSearchTimer = setTimeout(() => {
      localSearchTimer = null;
      runQuery(value);
    }, 180);
  }

  function handlePaletteInput(event: Event) {
    const value = (event.currentTarget as HTMLInputElement).value;
    if (value.trim() && !store.searchOpen) {
      store.openSearchPalette(renderedContext || currentContext(), value);
      paletteRequested = false;
    }
    updateQuery(value, true);
  }

  function clearPaletteQuery() {
    updateQuery("", true);
    paletteInput?.focus({ preventScroll: true });
  }

  function clearFocusedQuery() {
    const restoreTarget = previousFocus;
    if (!(restoreTarget instanceof HTMLInputElement && restoreTarget.matches(".n-search__input"))) {
      // Opened from a button (the sidebar's Search, Ctrl K), there is no field to keep typing in:
      // a cleared query goes back to the just-opened palette instead of a dim with nothing on it.
      store.clearSearchPaletteQuery();
      paletteRequested = true;
      void tick().then(() => paletteInput?.focus({ preventScroll: true }));
      return;
    }
    store.clearSearchPaletteQuery();
    if (restoreTarget && canRestoreSearchFocus(restoreTarget)) restoreTarget.focus({ preventScroll: true });
  }

  function runQuery(value: string) {
    const queryKey = `${scopeKey()}:${normalizeSearchText(value)}`;
    if (queryKey === lastQueryKey) return;
    lastQueryKey = queryKey;
    activeResultId = null;
    keyboardNavigationStarted = false;
    error = null;
    failedImages = new Set();
    retriedImages = new Set();
    queryRequestId += 1;
    activeController?.cancel();
    const controller = controllerForContext();
    localResults = controller.searchLocal(
      currentContext(),
      value,
      store.librarySection,
      store.searchBrowseContentType,
      store.searchBrowseSurface,
    );
    remoteResults = [];
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    loading = false;
  }

  function keepWithinContainer(
    container: HTMLElement,
    item: HTMLElement,
    axis: "horizontal" | "vertical",
  ) {
    const containerRect = container.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (axis === "horizontal") {
      if (itemRect.left < containerRect.left) {
        container.scrollLeft -= containerRect.left - itemRect.left;
      } else if (itemRect.right > containerRect.right) {
        container.scrollLeft += itemRect.right - containerRect.right;
      }
      return;
    }
    if (itemRect.top < containerRect.top) {
      container.scrollTop -= containerRect.top - itemRect.top;
    } else if (itemRect.bottom > containerRect.bottom) {
      container.scrollTop += itemRect.bottom - containerRect.bottom;
    }
  }

  async function moveActiveResult(nextId: string | null) {
    keyboardNavigationStarted = true;
    activeResultId = nextId;
    await tick();
    if (!nextId || activeResultId !== nextId || !paletteRoot) return;
    const activeItem = paletteRoot.querySelector<HTMLElement>(
      '[role="option"][aria-selected="true"]',
    );
    const resultsContainer = paletteRoot.querySelector<HTMLElement>(".search-palette__results");
    if (!activeItem || !resultsContainer) return;
    const horizontalContainer = activeItem.closest<HTMLElement>(
      ".search-palette__group-results.is-work-grid",
    );
    if (horizontalContainer) {
      keepWithinContainer(horizontalContainer, activeItem, "horizontal");
    }
    keepWithinContainer(resultsContainer, activeItem, "vertical");
  }

  function moveHomeRow(delta: 1 | -1) {
    const last = Math.max(jumpBackInResults.length + recentSearches.length - 1, 0);
    activeHomeIndex = Math.max(0, Math.min(activeHomeIndex + delta, last));
  }

  function moveBrowseResult(key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown") {
    const rows = browseGroups.filter((group) => group.results.length > 0);
    if (rows.length === 0) return;
    const currentId = activeResult()?.id;
    let rowIndex = rows.findIndex((group) => group.results.some((result) => result.id === currentId));
    if (rowIndex < 0) rowIndex = 0;
    let itemIndex = Math.max(0, rows[rowIndex].results.findIndex((result) => result.id === currentId));
    if (key === "ArrowLeft") itemIndex = Math.max(0, itemIndex - 1);
    if (key === "ArrowRight") itemIndex = Math.min(rows[rowIndex].results.length - 1, itemIndex + 1);
    if (key === "ArrowUp") rowIndex = Math.max(0, rowIndex - 1);
    if (key === "ArrowDown") rowIndex = Math.min(rows.length - 1, rowIndex + 1);
    const target = rows[rowIndex].results[Math.min(itemIndex, rows[rowIndex].results.length - 1)];
    if (target) void moveActiveResult(target.id);
  }

  // A modal opened over the page (migration, sync, preview...) owns Escape until it closes. The
  // engaged search underneath must not swallow that key and clear the user's library filter.
  function otherModalIsOpen(): boolean {
    return [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')]
      .some((dialog) => !paletteRoot?.contains(dialog));
  }

  function handleKeydown(event: KeyboardEvent) {
    if (isKeybindRecording()) return;
    const searchInputTarget = event.target instanceof HTMLInputElement
      && event.target.matches(".n-search__input, .search-palette__input");
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !event.altKey) {
      if (otherModalIsOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      if (!paletteOpen) {
        renderedContext = currentContext();
        renderedQuery = store.searchQuery;
        activeScope = "all";
        activeHomeIndex = 0;
        if (store.searchQuery.trim()) {
          store.openSearchPalette(renderedContext, store.searchQuery);
        } else {
          paletteRequested = true;
          store.searchContext = renderedContext;
          store.searchRestoreFocusOnClose = true;
          store.engageSearch();
        }
      }
      void tick().then(() => paletteInput?.focus({ preventScroll: true }));
      return;
    }
    if (event.key === "Escape" && !store.searchOpen && otherModalIsOpen()) return;
    if (event.key === "Escape" && store.searchEngaged && !store.searchOpen) {
      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();
      dismissSearchPalette();
      if (searchInputTarget) event.target.blur();
      return;
    }
    if (!paletteOpen) return;
    // Enter on a button of the palette presses that button, not the chosen row.
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && event.target instanceof HTMLButtonElement && paletteRoot?.contains(event.target)) return;
    const scopeButton = event.target instanceof HTMLElement && event.target.matches(".search-palette__scope");
    if (scopeButton && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      event.stopPropagation();
      const index = SEARCH_SCOPES.findIndex((scope) => scope.id === activeScope);
      const delta = event.key === "ArrowLeft" ? -1 : 1;
      const next = (index + delta + SEARCH_SCOPES.length) % SEARCH_SCOPES.length;
      setScope(SEARCH_SCOPES[next].id);
      paletteRoot?.querySelectorAll<HTMLButtonElement>(".search-palette__scope")[next]?.focus();
      return;
    }
    if (event.key === "Tab") {
      const focusable = [...(paletteRoot?.querySelectorAll<HTMLElement>(
        'input, button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [])].filter((element) => element.tabIndex >= 0 && !element.hidden && element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const current = focusable.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey
        ? (current <= 0 ? focusable.length - 1 : current - 1)
        : (current < 0 || current === focusable.length - 1 ? 0 : current + 1);
      event.preventDefault();
      event.stopPropagation();
      focusable[next].focus();
    } else if (paletteView === "global" && !renderedQuery.trim() && event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      moveHomeRow(1);
    } else if (paletteView === "global" && !renderedQuery.trim() && event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      moveHomeRow(-1);
    } else if (paletteView === "global" && !renderedQuery.trim() && event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const work = jumpBackInResults[activeHomeIndex];
      const entry = recentSearches[activeHomeIndex - jumpBackInResults.length];
      if (work) selectResult(work);
      else if (entry) runRecentSearch(entry);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();
      if (paletteView === "browse" && browseCanGoBack && searchInputTarget) {
        void returnToGlobalSearch();
        return;
      }
      if (store.searchQuery.trim() && searchInputTarget) {
        clearFocusedQuery();
        return;
      }
      dismissSearchPalette();
    } else if (
      paletteView === "browse"
      && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      event.preventDefault();
      event.stopPropagation();
      moveBrowseResult(event.key as "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown");
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const current = displayResults.findIndex((result) => result.id === activeResult()?.id);
      void moveActiveResult(
        displayResults[Math.min(current + 1, Math.max(displayResults.length - 1, 0))]?.id ?? null,
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const current = displayResults.findIndex((result) => result.id === activeResult()?.id);
      void moveActiveResult(displayResults[Math.max(current - 1, 0)]?.id ?? null);
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && browseSearchAction) {
      event.preventDefault();
      event.stopPropagation();
      selectResult(browseSearchAction);
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      selectResult(activeResult());
    }
  }

  $effect(() => {
    const recent = !renderedQuery.trim() ? activeHomeIndex - jumpBackInResults.length : -1;
    store.searchActiveResultId = !paletteOpen ? null
      : recent >= 0 && recent < recentSearches.length ? `search-result-recent-${recent}`
        : activeResult() ? `search-result-${activeResult()?.id}` : null;
  });

  $effect(() => {
    const open = paletteOpen;
    const justOpened = open && !searchWasOpen;
    searchWasOpen = open;
    if (open) {
      if (store.searchOpen) paletteRequested = false;
      if (!previousFocus) {
        previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        focusOriginContext = store.searchContext;
        focusOriginNavPage = store.navPage;
        focusOriginLibrarySection = store.librarySection;
      }
      if (currentContext() === "browse" && paletteView === "global") {
        paletteView = "browse";
        browseCanGoBack = false;
        browseContentType = store.searchBrowseContentType;
        // Opened straight into Browse (Ctrl K over the Browse page) there is no global view to grow from.
        browseStartHeight = 0;
        browseViewExpanded = true;
      }
      document.body.classList.add("epigraph-search-engaged");
      if (justOpened || store.searchQuery !== renderedQuery) {
        if (store.searchQuery.trim() || !paletteRequested) {
          updateQuery(store.searchQuery);
        } else {
          renderedQuery = "";
          renderedContext = currentContext();
          localResults = [];
          remoteResults = [];
          activeResultId = null;
        }
      } else if (!store.searchQuery.trim() && paletteRequested) {
        renderedQuery = "";
        renderedContext = currentContext();
        localResults = [];
        remoteResults = [];
        activeResultId = null;
      }
    } else {
      if (localSearchTimer) clearTimeout(localSearchTimer);
      if (searchTimer) clearTimeout(searchTimer);
      queryRequestId += 1;
      activeController?.cancel();
      browseAbortController?.abort();
      browseRequestId += 1;
      lastQueryKey = "";
      keyboardNavigationStarted = false;
      loading = false;
      browseGroups = [];
      browseLoadError = null;
      browseLoadingSources = false;
      paletteView = "global";
      browseCanGoBack = false;
      browseViewExpanded = false;
      browseStartHeight = 0;
      if (
        store.searchRestoreFocusOnClose
        && previousFocus
        && canRestoreSearchFocus(previousFocus)
      ) {
        store.restoreSearchFocus(previousFocus);
      }
      previousFocus = null;
      focusOriginContext = null;
      focusOriginNavPage = null;
      focusOriginLibrarySection = null;
    }
  });

  $effect(() => {
    const input = paletteInput;
    if (!paletteOpen || paletteView !== "global" || !input) return;
    void tick().then(() => {
      if (paletteOpen && paletteView === "global") input.focus({ preventScroll: true });
    });
  });

  // The palette follows its results: when they land or change it glides to the new height instead
  // of jumping. The browse view animates its own height, so it is left alone.
  let paletteSettledHeight = 0;
  let paletteResize: Animation | null = null;
  let paletteWasOpen = false;

  $effect(() => {
    const root = paletteRoot;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (paletteResize) return;
      const next = root.offsetHeight;
      const from = paletteSettledHeight;
      paletteSettledHeight = next;
      if (!from || Math.abs(next - from) < 2) return;
      if (!root.classList.contains("is-open") || root.classList.contains("is-browse-view") || prefersReducedMotion()) return;
      paletteResize = root.animate([{ height: `${from}px` }, { height: `${next}px` }], {
        duration: 420,
        easing: "cubic-bezier(.16, 1, .3, 1)",
      });
      paletteResize.finished.catch(() => {}).finally(() => { paletteResize = null; });
    });
    observer.observe(root);
    return () => {
      observer.disconnect();
      paletteResize?.cancel();
    };
  });

  // Closing clears the query before the palette has faded out; hold its height through the fade so
  // it lifts away whole instead of collapsing first.
  $effect.pre(() => {
    const open = paletteOpen;
    const root = paletteRoot;
    if (root && paletteWasOpen && !open && !prefersReducedMotion()) {
      const height = `${root.offsetHeight}px`;
      paletteResize?.cancel();
      root.animate([{ height }, { height }], { duration: PALETTE_OVERLAY_MS });
    }
    paletteWasOpen = open;
  });

  // A fresh open starts from whatever it first shows; only later changes glide.
  $effect(() => {
    if (paletteOpen && paletteRoot) paletteSettledHeight = paletteRoot.offsetHeight;
  });

  onMount(() => {
    loadRecentSearches();
    window.addEventListener("keydown", handleKeydown, true);
    return () => {
      window.removeEventListener("keydown", handleKeydown, true);
      if (localSearchTimer) clearTimeout(localSearchTimer);
      if (searchTimer) clearTimeout(searchTimer);
      activeController?.cancel();
      browseAbortController?.abort();
      document.body.classList.remove("epigraph-search-engaged");
    };
  });
</script>

{#snippet glyph(result: SearchResult, size: number)}
  {@const Icon = resultIcon(result)}
  <Icon {size} />
{/snippet}

<div
  class="search-palette__live-status"
  role="status"
  aria-live="polite"
  aria-atomic="true"
>{liveStatusMessage}</div>
<button
  class="search-palette-backdrop"
  class:is-open={paletteOpen}
  type="button"
  aria-label={$_("ui_close")}
  aria-hidden={!paletteOpen}
  disabled={!paletteOpen}
  onclick={dismissSearchPalette}
></button>
<div
  class="search-palette"
  class:is-open={paletteOpen}
  class:is-browse-view={paletteView === "browse"}
  class:is-browse-expanded={browseViewExpanded}
  style={`--search-palette-start-height: ${browseStartHeight}px; --search-palette-overlay-ms: ${PALETTE_OVERLAY_MS}ms;`}
  role="dialog"
  aria-label={$_("ui_searchTitles")}
  aria-hidden={!paletteOpen}
  inert={!paletteOpen}
  tabindex="-1"
  bind:this={paletteRoot}
>
    <div class="search-palette__actions" class:is-browse={paletteView === "browse"}>
      {#if paletteView === "browse"}
        {#if browseCanGoBack}
          <button
            class="ep-ib search-palette__back"
            type="button"
            aria-label={$_("browse.search.backToGlobal")}
            title={$_("browse.search.backToGlobal")}
            onclick={returnToGlobalSearch}
          >
            <ArrowLeft size={16} weight="bold" aria-hidden="true" />
          </button>
        {/if}
        <div class="search-palette__context">
          <strong>{$_("browse.search.resultsTitle")}</strong>
          <small>{browseContentType === "novels" ? $_("common.books") : $_("common.comics")}</small>
        </div>
      {:else}
        <div class="search-palette__input-shell">
          <span class="search-palette__input-icon" aria-hidden="true"><MagnifyingGlass size={18} /></span>
          <input
            class="search-palette__input"
            type="text"
            role="combobox"
            aria-label={$_("commandPalette_searchInput")}
            aria-expanded={paletteOpen}
            aria-controls="epigraph-search-results"
            aria-activedescendant={paletteOpen ? store.searchActiveResultId ?? undefined : undefined}
            aria-autocomplete="list"
            placeholder={$_("commandPalette_searchInput")}
            autocomplete="off"
            spellcheck="false"
            value={store.searchQuery}
            bind:this={paletteInput}
            oninput={handlePaletteInput}
          />
          {#if store.searchQuery}
            <button class="search-palette__input-clear" type="button" aria-label={$_("ui_clearSearch")} onclick={clearPaletteQuery}>
              <X size={15} weight="bold" aria-hidden="true" />
            </button>
          {/if}
        </div>
      {/if}
      {#if loading || browseSearching}<span class="search-palette__status" aria-live="polite">{$_("ui_loading")}</span>{/if}
      <button class="search-palette__close" type="button" aria-label={$_("commandPalette_closeSearch")} onclick={dismissSearchPalette}>
        <span>Esc</span>
      </button>
    </div>
    {#if paletteView !== "browse" && renderedQuery.trim().length > 0}
      <div class="search-palette__scopes" role="tablist" aria-label={$_("commandPalette_searchScope")}>
        {#each SEARCH_SCOPES as scope (scope.id)}
          <button
            class="search-palette__scope"
            class:is-selected={activeScope === scope.id}
            type="button"
            role="tab"
            aria-selected={activeScope === scope.id}
            tabindex={activeScope === scope.id ? 0 : -1}
            onclick={() => setScope(scope.id)}
          >
            <span>{scopeLabel(scope)}</span><small>{scopeCount(scope.id)}</small>
          </button>
        {/each}
      </div>
    {/if}
    <div class="search-palette__body" class:is-browse-body={paletteView === "browse"}>
    <div id="epigraph-search-results" class="search-palette__results" role="listbox" aria-label={$_("ui_searchTitles")}>
      {#if paletteView === "browse"}
        {#if browseLoadError}
          <NocturneState layout="compact" tone="danger" icon="warning" eyebrow={$_("browse.search.eyebrow")} title={$_("ui_searchFailed")} body={browseLoadError} />
        {:else if browseLoadingSources}
          <div class="search-palette__state">{$_("ui_loading")}</div>
        {:else if browseGroups.length === 0}
          <div class="search-palette__state">
            {browseContentType === "novels" ? $_("browse.search.noNovelData") : $_("browse.search.noMangaData")}
          </div>
        {:else}
          {#each browseGroups as group (group.id)}
            {@const groupIsCompact = Boolean(group.error) || (!group.loading && group.results.length === 0)}
            <section
              class="search-palette__group search-palette__browse-group"
              class:is-compact={groupIsCompact}
              data-browse-source={group.id}
            >
              <div class="search-palette__group-label">
                <span class="search-palette__source-label">
                  <strong>{group.label}</strong>
                  {#if !sourceLabelAlreadyIncludesLanguage(group.label, group.lang)}
                    <small>{group.lang.toUpperCase()}</small>
                  {/if}
                </span>
                {#if group.loading}
                  <span class="search-palette__source-state">{$_("ui_loading")}</span>
                {:else if group.results.length > 0}
                  <span class="search-palette__source-state">{group.results.length === 1 ? $_("browse_search_resultCountOne") : $_("browse_search_resultCount", { count: group.results.length })}</span>
                {:else if !group.error}
                  <span class="search-palette__source-state is-empty">
                    {$_("browse.source.noResultsFor", { query: browseQuery })}
                  </span>
                {/if}
              </div>
              {#if group.error}
                <NocturneState layout="compact" tone="danger" icon="warning" eyebrow={group.label} title={$_("ui_searchFailed")} body={group.error} />
              {:else if group.loading}
                <div class="search-palette__browse-loading" aria-hidden="true">
                  {#each Array(5) as _, index (index)}
                    <span class="search-palette__skeleton-card">
                      <span class="search-palette__skeleton-cover"></span>
                      <span class="search-palette__skeleton-copy">
                        <span class="search-palette__skeleton-title">
                          <i></i>
                          <i></i>
                        </span>
                        <span class="search-palette__skeleton-meta">
                          <i></i>
                          <i></i>
                        </span>
                      </span>
                    </span>
                  {/each}
                </div>
              {:else if group.results.length > 0}
                <div
                  class="search-palette__group-results is-work-grid"
                  data-browse-source-row={group.id}
                >
                  {#each group.results.slice(0, store.settings.renderLimit ?? 48) as result (result.id)}
                    {@const imageUrl = resultImageUrl(result)}
                    <button
                      class="search-palette__result is-work-card"
                      class:is-active={result.id === activeResult()?.id}
                      id={`search-result-${result.id}`}
                      data-browse-result-key={result.id}
                      role="option"
                      aria-selected={result.id === activeResult()?.id}
                      type="button"
                      onclick={() => selectResult(result)}
                    >
                      <span class="search-palette__result-media">
                        {#if imageUrl && !failedImages.has(result.id)}
                          <img
                            src={imageUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            onerror={() => handleResultImageError(result)}
                          />
                        {:else}
                          <span class="search-palette__result-icon" aria-hidden="true">{@render glyph(result, 17)}</span>
                        {/if}
                      </span>
                      <span class="search-palette__result-copy">
                        <strong>{#each highlightParts(result.title, renderedQuery) as part}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</strong>
                        <small class="search-palette__result-work-meta">
                          <span title={resultWorkSource(result)}>{resultWorkSource(result)}</span>
                          {#if resultWorkStatus(result)}<span title={resultWorkStatus(result)}>{resultWorkStatus(result)}</span>{/if}
                        </small>
                      </span>
                    </button>
                  {/each}
                </div>
              {/if}
            </section>
          {/each}
        {/if}
      {:else if !renderedQuery.trim()}
        {#if jumpBackInResults.length > 0}
          <section class="search-palette__group" aria-label={$_("commandPalette_jumpBackIn")}>
            <div class="search-palette__group-label"><span>{$_("commandPalette_jumpBackIn")}</span></div>
            {#each jumpBackInResults as item, idx (item.id)}
              {@const imageUrl = resultImageUrl(item)}
              <button
                class="search-palette__result is-work-card"
                class:is-active={activeHomeIndex === idx}
                id={`search-result-${item.id}`}
                role="option"
                aria-selected={activeHomeIndex === idx}
                type="button"
                onmouseenter={() => { activeHomeIndex = idx; }}
                onclick={() => selectResult(item)}
              >
                <span class="search-palette__result-media">
                  {#if imageUrl && !failedImages.has(item.id)}
                    <img src={imageUrl} alt="" loading="lazy" decoding="async" onerror={() => handleResultImageError(item)} />
                  {:else}
                    <span class="search-palette__result-icon" aria-hidden="true"><BookOpen size={17} /></span>
                  {/if}
                </span>
                <span class="search-palette__result-copy">
                  <strong>{item.title}</strong>
                  {#if item.description}<small>{item.description}</small>{/if}
                </span>
                {#if Number(item.metadata?.unread ?? 0) > 0}
                  <span class="search-palette__result-hint">
                    <span class="search-palette__fresh">{Number(item.metadata?.unread) === 1 ? $_("shell_recentNewOne") : $_("activity_newCount", { count: item.metadata?.unread })}</span>
                    {#if activeHomeIndex === idx}<kbd>Enter</kbd>{/if}
                  </span>
                {:else if activeHomeIndex === idx}
                  <span class="search-palette__result-hint"><kbd>Enter</kbd></span>
                {/if}
              </button>
            {/each}
          </section>
        {/if}
        {#if recentSearches.length > 0}
          <section class="search-palette__recent" aria-label={$_("commandPalette_recentSearches")}>
            <div class="search-palette__group-label">
              <span>{$_("commandPalette_recentSearches")}</span>
              <button class="search-palette__clear-recent" type="button" onclick={clearRecentSearches}>{$_("ui_clear")}</button>
            </div>
            {#each recentSearches as entry, index (entry.query + entry.context)}
              <button
                class="search-palette__result search-palette__recent-search"
                class:is-active={activeHomeIndex === jumpBackInResults.length + index}
                id={`search-result-recent-${index}`}
                role="option"
                aria-selected={activeHomeIndex === jumpBackInResults.length + index}
                type="button"
                aria-label={$_("commandPalette_searchFor", { query: entry.query })}
                onmouseenter={() => { activeHomeIndex = jumpBackInResults.length + index; }}
                onclick={() => runRecentSearch(entry)}
              >
                <span class="search-palette__result-icon" aria-hidden="true"><ClockCounterClockwise size={17} /></span>
                <span class="search-palette__result-copy"><strong>{entry.query}</strong></span>
                <small>{scopeLabel(SEARCH_SCOPES.find((scope) => scope.id === entry.context) ?? SEARCH_SCOPES[0])}</small>
              </button>
            {/each}
          </section>
        {/if}
        <section class="search-palette__group" aria-label={$_("commandPalette_quickActions")}>
          <div class="search-palette__group-label"><span>{$_("sources_table_actions")}</span></div>
          <button
            class="search-palette__result"
            type="button"
            onclick={() => { dismissSearchPalette(); window.dispatchEvent(new CustomEvent("epigraph:refresh-library")); }}
          >
            <span class="search-palette__result-icon" aria-hidden="true"><ArrowClockwise size={17} /></span>
            <span class="search-palette__result-copy"><strong>{$_("library_toolbar_refresh")}</strong></span>
            <span class="search-palette__result-hint"><kbd>Ctrl R</kbd></span>
          </button>
          <button
            class="search-palette__result"
            type="button"
            onclick={() => { dismissSearchPalette(); setRuntimeSettingsTab("storage"); setNavPage("settings"); }}
          >
            <span class="search-palette__result-icon" aria-hidden="true"><UploadSimple size={17} /></span>
            <span class="search-palette__result-copy"><strong>{$_("commandPalette_importLibraryBackup")}</strong></span>
          </button>
          <button
            class="search-palette__result"
            type="button"
            onclick={() => { dismissSearchPalette(); window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true })); }}
          >
            <span class="search-palette__result-icon" aria-hidden="true"><SidebarSimple size={17} /></span>
            <span class="search-palette__result-copy"><strong>{$_(sidebarCollapsed ? "shell_expandSidebar" : "shell_collapseSidebar")}</strong></span>
            <span class="search-palette__result-hint"><kbd>Ctrl B</kbd></span>
          </button>
        </section>
      {:else if error && scopedResults.length === 0}
        <NocturneState layout="compact" tone="danger" icon="warning" eyebrow={$_("browse.search.eyebrow")} title={$_("ui_searchFailed")} body={error} />
      {:else if scopedResults.length === 0 && !loading && !browseSearchAction}
        <div class="search-palette__state">{$_("ui_noResults")}</div>
      {:else}
        {#if error}
          <NocturneState layout="compact" tone="warning" icon="warning" eyebrow={$_("browse.search.eyebrow")} title={$_("ui_searchFailed")} body={error} />
        {/if}
        {#if scopedResults.length === 0 && !loading}
          <div class="search-palette__state search-palette__state--compact">{$_("ui_noResults")}</div>
        {/if}
        {#each groupedResults as group}
          <div class="search-palette__group" data-search-group={group.key}>
            <div class="search-palette__group-label">{group.label}</div>
            <div
              class="search-palette__group-results"
              class:is-work-grid={group.entries.every(isWorkResult)}
            >
              {#each group.entries as result}
                {@const imageUrl = resultImageUrl(result)}
                <button
                  class="search-palette__result"
                  class:is-work-card={isWorkResult(result)}
                  class:is-active={result.id === activeResult()?.id}
                  id={`search-result-${result.id}`}
                  role="option"
                  aria-selected={result.id === activeResult()?.id}
                  type="button"
                  onmouseenter={() => previewResult(result)}
                  onclick={() => selectResult(result)}
                >
                  <span class="search-palette__result-media">
                    {#if imageUrl && !failedImages.has(result.id)}
                      <img
                        src={imageUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onerror={() => handleResultImageError(result)}
                      />
                    {:else}
                      <span class="search-palette__result-icon" aria-hidden="true">{@render glyph(result, 17)}</span>
                    {/if}
                  </span>
                  <span class="search-palette__result-copy">
                    <strong>{#each highlightParts(result.title, renderedQuery) as part}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</strong>
                    {#if isWorkResult(result)}
                      {@const standing = resultWorkStanding(result)}
                      <small class="search-palette__result-work-meta">
                        {#if standing}
                          <span title={standing}>{standing}</span>
                        {:else}
                          <span title={resultWorkSource(result)}>{resultWorkSource(result)}</span>
                          {#if resultWorkStatus(result)}<span title={resultWorkStatus(result)}>{resultWorkStatus(result)}</span>{/if}
                        {/if}
                      </small>
                    {:else if result.type === "setting"}
                      <small>{result.metadata?.page ?? result.description}</small>
                    {:else}
                      <small>{result.description ?? result.breadcrumb ?? result.groupLabel}</small>
                    {/if}
                  </span>
                  {#if result.metadata?.progress !== undefined}
                    <span class="search-palette__result-meta">{result.metadata.progress}%</span>
                  {:else if isWorkResult(result) && result.id === activeResult()?.id}
                    <span class="search-palette__result-hint">{$_("home_continue_resume")} <kbd>Enter</kbd></span>
                  {/if}
                </button>
              {/each}
            </div>
          </div>
        {/each}
        {#if browseSearchAction}
          <div class="search-palette__group search-palette__scope-action-wrap">
            <div class="search-palette__group-label">{$_("home.sections.sources")}</div>
            <button
              class="search-palette__result search-palette__scope-action"
              class:is-active={browseSearchAction.id === activeResult()?.id}
              id={`search-result-${browseSearchAction.id}`}
              aria-label={browseSearchAction.title}
              role="option"
              aria-selected={browseSearchAction.id === activeResult()?.id}
              type="button"
              onmouseenter={() => previewResult(browseSearchAction)}
              onclick={() => selectResult(browseSearchAction)}
            >
              <span class="search-palette__result-media">
                <span class="search-palette__result-icon" aria-hidden="true"><Compass size={17} /></span>
              </span>
              <span class="search-palette__result-copy">
                <strong>{browseSourceCount > 1
                  ? translate("commandPalette.searchInSources", { query: renderedQuery.trim(), count: browseSourceCount })
                  : translate("commandPalette.searchInBrowse", { query: renderedQuery.trim() })}</strong>
                <small>{translate("commandPalette.opensInBrowse")}</small>
              </span>
              <span class="search-palette__result-hint"><kbd>Ctrl Enter</kbd></span>
            </button>
          </div>
        {/if}
      {/if}
    </div>
    {#if paletteView !== "browse"}
      <aside class="search-palette__preview" aria-label={$_("commandPalette_resultPreview")}>
        {#if selectedResult}
          {@const imageUrl = resultImageUrl(selectedResult)}
          {@const synopsis = resultWorkSynopsis(selectedResult)}
          {@const progress = resultWorkProgress(selectedResult)}
          {@const author = resultWorkAuthor(selectedResult)}
          {#if imageUrl && !failedImages.has(selectedResult.id)}
            <img class="search-palette__preview-cover" src={imageUrl} alt="" onerror={() => handleResultImageError(selectedResult)} />
          {:else}
            <span class="search-palette__preview-icon" aria-hidden="true">{@render glyph(selectedResult, 24)}</span>
          {/if}
          <h2 class:is-work={isWorkResult(selectedResult)}>{selectedResult.title}</h2>
          <p class="search-palette__preview-meta" class:is-work={isWorkResult(selectedResult)}>{author || selectedResult.description || selectedResult.breadcrumb || selectedResult.groupLabel}</p>
          {#if progress}
            <div class="search-palette__preview-progress">
              <span class="ep-line"><span class="ep-line__fill" style:width={`${progress.percent}%`}></span></span>
              <small>{progress.label}</small>
            </div>
          {/if}
          {#if isWorkResult(selectedResult) && synopsis}
            <p class="search-palette__preview-synopsis">{synopsis}</p>
          {/if}
          {#if isWorkResult(selectedResult)}
            <div class="search-palette__preview-actions">
              <button class="search-palette__preview-open" type="button" onclick={() => selectResult(selectedResult)}>
                <Play size={13} weight="fill" aria-hidden="true" />{$_("home_continue_resume")}
              </button>
              <button class="search-palette__preview-details" type="button" onclick={() => selectResult(selectedResult)}>{$_("syncd_modal_details")}</button>
            </div>
          {:else}
            <button class="search-palette__preview-open" type="button" onclick={() => selectResult(selectedResult)}>{$_("ui_open")}<ArrowRight size={15} weight="bold" aria-hidden="true" /></button>
          {/if}
        {:else}
          <p class="search-palette__preview-empty">{$_("commandPalette_previewHint")}</p>
        {/if}
      </aside>
    {/if}
    </div>
    <footer class="search-palette__shortcuts" aria-label={$_("commandPalette_keyboardShortcuts")}>
      <span><kbd>↑↓</kbd>{$_("commandPalette_move")}</span>
      <span><kbd>Enter</kbd>{$_("ui_open")}</span>
      {#if paletteView !== "browse" && renderedQuery.trim()}<span><kbd>← →</kbd>{$_("commandPalette_changeScope")}</span>{/if}
      <span><kbd>Ctrl Enter</kbd>{$_("commandPalette_searchBrowse")}</span>
    </footer>
</div>

<style>
  .search-palette-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-popover);
    border: 0;
    background: transparent;
    pointer-events: none;
  }

  .search-palette-backdrop.is-open {
    background: var(--ep-scrim);
    backdrop-filter: blur(3px);
    pointer-events: auto;
  }

  .search-palette__live-status {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .search-palette {
    --search-palette-max-height: min(80vh, calc(100vh - 80px));
    --search-palette-overlay-transition: opacity var(--search-palette-overlay-ms) var(--ep-ease-out),
      transform var(--search-palette-overlay-ms) var(--ep-ease-out);
    position: fixed;
    top: 11%;
    left: 50%;
    z-index: calc(var(--z-popover) + 1);
    display: flex;
    flex-direction: column;
    width: 760px;
    max-width: calc(100vw - 48px);
    max-height: var(--search-palette-max-height);
    overflow: hidden;
    padding: 4px 8px 8px;
    border-radius: 14px;
    background: var(--ep-win-hair), var(--ep-win-fill);
    box-shadow: var(--ep-win-shadow);
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    opacity: 0;
    pointer-events: none;
    transform: translate(-50%, -10px) scale(0.985);
    transform-origin: top center;
    transition: var(--search-palette-overlay-transition);
    contain: layout paint style;
  }

  .search-palette.is-open {
    opacity: 1;
    pointer-events: auto;
    transform: translate(-50%, 0);
  }

  .search-palette.is-browse-view {
    --search-palette-height-transition: height 200ms var(--ep-ease-out);
    height: var(--search-palette-start-height);
    transition: var(--search-palette-overlay-transition), var(--search-palette-height-transition);
  }

  .search-palette.is-browse-view.is-browse-expanded {
    height: var(--search-palette-max-height);
  }

  .search-palette__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    min-height: 38px;
    padding: 4px 8px 0;
  }

  .search-palette__actions:not(.is-browse) {
    justify-content: stretch;
  }

  /* Esc lines up with the row hints; its hover pad sits in the panel's own padding. */
  .search-palette__actions:not(.is-browse) .search-palette__close {
    margin-right: -8px;
  }

  .search-palette__input-shell {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
    color: var(--ep-ink-3);
  }

  /* The palette is open to be typed in: the lit glass says the field has the keyboard, with no ring around it. */
  .search-palette__input-shell:has(> input:focus-visible) .search-palette__input-icon { color: var(--ep-accent); }

  .search-palette__input-icon {
    flex: none;
    font-size: 18px;
  }

  .search-palette__input {
    min-width: 0;
    flex: 1;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ep-ink-1);
    font: inherit;
    font-size: 15px;
  }

  .search-palette__input::placeholder { color: var(--ep-ink-3); opacity: 1; }

  .search-palette__input-clear,
  .search-palette__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    cursor: pointer;
  }

  .search-palette__input-clear {
    width: 28px;
    height: 28px;
    border-radius: var(--ep-radius-sm);
  }

  .search-palette__input-clear:hover,
  .search-palette__close:hover { color: var(--ep-ink-1); }

  .search-palette__close {
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--ep-radius-sm);
    font: inherit;
    font-size: 11px;
    font-weight: 500;
  }

  .search-palette__actions.is-browse {
    justify-content: flex-start;
    border-bottom: 1px solid var(--ep-line);
    padding-bottom: 8px;
  }

  .search-palette__actions:not(.is-browse) {
    border-bottom: 0;
    min-height: 52px;
    padding: 0 10px;
  }

  .search-palette__actions.is-browse > .ep-ib:last-child {
    margin-left: auto;
  }

  .search-palette__context {
    display: grid;
    min-width: 0;
    gap: 2px;
    flex: 1;
  }

  .search-palette__context strong {
    color: var(--ep-ink-1);
    font-size: 13px;
  }

  .search-palette__context small,
  .search-palette__status {
    color: var(--ep-ink-3);
    font-size: 11px;
  }

  .search-palette__scopes {
    display: flex;
    align-items: stretch;
    gap: 22px;
    flex: none;
    min-height: 28px;
    margin: 0 0 4px;
    border-bottom: 0;
  }

  .search-palette__scope {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    color: var(--ep-ink-2);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }

  .search-palette__scope small {
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
    font-variant-numeric: tabular-nums;
  }

  .search-palette__scope:hover,
  .search-palette__scope.is-selected {
    color: var(--ep-ink-1);
  }

  .search-palette__scope.is-selected::after {
    position: absolute;
    bottom: 1px;
    left: 50%;
    width: 16px;
    height: 2px;
    border-radius: 1px;
    transform: translateX(-50%);
    background: var(--ep-accent);
    content: "";
  }

  .search-palette__body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 236px;
    column-gap: 28px;
    flex: 1 1 auto;
    min-height: min(350px, 52vh);
    padding: 0;
  }

  .search-palette__body.is-browse-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .search-palette__results {
    min-width: 0;
    min-height: 0;
    overflow: auto;
    padding: 0 0 8px;
    scrollbar-color: var(--ep-ink-3) transparent;
    scrollbar-width: thin;
  }

  .search-palette__group-label {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 12px 10px 4px;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
  }

  .search-palette__group-label > span:not(:first-child) {
    margin-left: auto;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .search-palette__clear-recent {
    margin-left: auto;
    color: var(--ep-ink-2);
    font-size: 12px;
  }

  .search-palette__clear-recent:hover {
    color: var(--ep-accent);
  }

  .search-palette__browse-group + .search-palette__browse-group {
    margin-top: 8px;
    border-top: 1px solid var(--ep-line);
    padding-top: 8px;
  }

  .search-palette__browse-group.is-compact + .search-palette__browse-group {
    margin-top: 4px;
    padding-top: 4px;
  }

  .search-palette__browse-group .search-palette__group-label {
    justify-content: space-between;
  }

  .search-palette__source-label {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: 8px;
  }

  .search-palette__source-label strong {
    overflow: hidden;
    color: var(--ep-ink-2);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .search-palette__source-label small,
  .search-palette__source-state {
    color: var(--ep-ink-3);
    font-size: 11px;
  }

  .search-palette__source-state.is-empty {
    font-weight: 400;
  }

  .search-palette__group-results.is-work-grid {
    display: flex;
    flex-direction: column;
    overflow: visible;
  }

  .search-palette__result {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 42px;
    padding: 4px 10px;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: transparent;
    color: var(--ep-ink-1);
    text-align: left;
    transition: color 140ms var(--ep-ease-out);
  }

  /* One lit row: the one Enter opens. The pointer only brightens the row under it. */
  .search-palette__result.is-active {
    box-shadow: inset 2px 0 var(--ep-accent);
  }

  .search-palette__result-media {
    display: grid;
    place-items: center;
    width: 22px;
    height: 33px;
    flex: 0 0 auto;
    overflow: hidden;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-3);
  }

  .search-palette__result-media img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .search-palette__result-icon {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    flex: none;
    color: var(--ep-ink-3);
    font-size: 17px;
  }

  .search-palette__result-copy {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }

  .search-palette__result-copy strong,
  .search-palette__result-copy small {
    line-height: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .search-palette__result-copy strong {
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: 500;
  }

  .search-palette__result-copy strong mark {
    background: none;
    color: var(--ep-accent);
    font-weight: 500;
  }

  .search-palette__fresh {
    color: var(--ep-accent);
    font-weight: 500;
  }

  .search-palette__result-copy small,
  .search-palette__result-work-meta {
    color: var(--ep-ink-3);
    font-size: 12px;
  }

  .search-palette__result-work-meta {
    display: flex;
    min-width: 0;
    gap: 12px;
  }

  .search-palette__result-work-meta span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .search-palette__result-meta {
    flex: none;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .search-palette__result-hint {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: none;
    color: var(--ep-ink-3);
    font-size: 12px;
    white-space: nowrap;
  }

  .search-palette__result.is-active .search-palette__result-hint {
    color: var(--ep-ink-2);
  }

  .search-palette__result-hint kbd {
    color: var(--ep-ink-3);
    font: 500 11px/14px var(--ep-font-ui);
  }

  .search-palette__scope-action-wrap {
    margin-top: 8px;
    padding-top: 0;
  }

  .search-palette__recent-search > small {
    color: var(--ep-ink-3);
    font-size: 11px;
  }

  .search-palette__scope-action .search-palette__result-copy strong {
    color: var(--ep-ink-1);
  }

  .search-palette__preview {
    min-width: 0;
    overflow: auto;
    padding: 14px 4px 16px 0;
    scrollbar-color: var(--ep-ink-3) transparent;
    scrollbar-width: thin;
  }

  .search-palette__preview-cover {
    display: block;
    width: 112px;
    height: 168px;
    border-radius: var(--ep-radius-cover);
    object-fit: cover;
    box-shadow: var(--ep-shadow-cover);
  }

  .search-palette__preview-icon {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    color: var(--ep-accent);
    font-size: 24px;
  }

  .search-palette__preview h2 {
    margin: 16px 0 0;
    color: var(--ep-ink-1);
    font-size: 15px;
    font-weight: 600;
    line-height: 20px;
  }

  /* Serif belongs to works only: a setting or an action keeps the UI face. */
  .search-palette__preview h2.is-work {
    font-family: var(--ep-font-display);
    font-size: 19px;
    font-weight: 500;
    line-height: 24px;
  }

  .search-palette__preview-meta,
  .search-palette__preview-empty {
    margin: 4px 0 0;
    color: var(--ep-ink-2);
    font-size: 12px;
    line-height: 18px;
  }

  .search-palette__preview-meta.is-work {
    margin-top: 2px;
    font-family: var(--ep-font-display);
    font-style: italic;
    font-size: 14px;
    line-height: 20px;
    color: var(--ep-ink-2);
  }

  .search-palette__preview-synopsis {
    display: -webkit-box;
    margin: 12px 0 0;
    overflow: hidden;
    color: var(--ep-ink-2);
    font-size: 12px;
    line-height: 18px;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
  }

  .search-palette__preview-progress {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 14px;
    color: var(--ep-ink-2);
  }

  .search-palette__preview-progress .ep-line {
    min-width: 0;
    flex: 1;
  }

  .search-palette__preview-progress .ep-line__fill {
    width: var(--ep-preview-progress, 0%);
  }

  .search-palette__preview-progress small {
    color: var(--ep-ink-2);
    font-size: 12px;
    white-space: nowrap;
  }

  .search-palette__preview-open {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 18px;
    color: var(--ep-accent);
    font-size: 13px;
    font-weight: 500;
  }

  .search-palette__preview-actions {
    display: flex;
    align-items: center;
    gap: 22px;
    margin-top: 18px;
  }

  .search-palette__preview-actions .search-palette__preview-open { margin-top: 0; }

  .search-palette__preview-actions .search-palette__preview-open,
  .search-palette__preview-actions .search-palette__preview-details {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
  }

  .search-palette__preview-actions .search-palette__preview-open {
    gap: 8px;
    color: var(--ep-accent);
  }

  .search-palette__preview-actions .search-palette__preview-details { color: var(--ep-ink-2); font-weight: 500; }
  .search-palette__preview-actions .search-palette__preview-details:hover { color: var(--ep-ink-1); }

  .search-palette__preview-open:hover {
    color: var(--ep-ink-1);
  }

  .search-palette__preview-actions .search-palette__preview-open:hover {
    color: var(--ep-accent-hover);
  }

  .search-palette__browse-loading {
    display: flex;
    gap: 14px;
    overflow: hidden;
    padding: 4px 10px 8px;
  }

  .search-palette__skeleton-card {
    display: flex;
    flex: 0 0 170px;
    gap: 10px;
    min-width: 0;
    padding: 6px 0;
  }

  .search-palette__skeleton-cover {
    width: 22px;
    height: 33px;
    flex: none;
    border-radius: var(--ep-radius-sm);
    background: var(--ep-hover);
  }

  .search-palette__skeleton-copy {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }

  .search-palette__skeleton-title,
  .search-palette__skeleton-meta {
    display: grid;
    gap: 4px;
  }

  .search-palette__skeleton-title i,
  .search-palette__skeleton-meta i {
    display: block;
    height: 4px;
    border-radius: var(--ep-radius-sm);
    background: var(--ep-hover);
  }

  .search-palette__skeleton-title i:first-child { width: 88%; }
  .search-palette__skeleton-title i:last-child { width: 60%; }
  .search-palette__skeleton-meta i:first-child { width: 72%; }
  .search-palette__skeleton-meta i:last-child { width: 44%; }

  .search-palette__shortcuts {
    display: flex;
    align-items: center;
    gap: 18px;
    flex: none;
    padding: 10px 10px 2px;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 18px;
  }

  .search-palette__shortcuts span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }

  .search-palette__shortcuts kbd {
    color: var(--ep-ink-2);
    font: 500 12px/1 var(--ep-font-ui);
  }

  .search-palette__state {
    padding: 28px 12px;
    color: var(--ep-ink-2);
    font-size: 12px;
  }

  .search-palette__state--compact {
    padding-block: 16px;
  }

  .search-palette__results::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }

  .search-palette__results::-webkit-scrollbar-track {
    background: transparent;
  }

  .search-palette__results::-webkit-scrollbar-thumb {
    border-radius: var(--ep-radius-sm);
    background: var(--ep-line);
  }

  .search-palette__results::-webkit-scrollbar-thumb:hover {
    background: var(--ep-ink-3);
  }

  .search-palette :global(button:focus-visible) {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
  }

  @keyframes search-palette-group-in {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: none; }
  }

  @media (max-width: 1099px) {
    .search-palette {
      width: 600px;
    }

    .search-palette__body {
      grid-template-columns: minmax(0, 1fr);
    }

    .search-palette__preview {
      display: none;
    }
  }

  @media (max-width: 720px) {
    .search-palette {
      top: 12px;
      width: calc(100vw - 24px);
      max-width: none;
      max-height: calc(100vh - 24px);
    }

    .search-palette__scopes {
      gap: 14px;
      overflow-x: auto;
    }

    .search-palette__shortcuts {
      flex-wrap: wrap;
      gap: 8px 14px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .search-palette-backdrop,
    .search-palette,
    .search-palette *,
    .search-palette *::before,
    .search-palette *::after {
      animation: none;
      transition: none;
    }
  }

  :global(html[data-epigraph-reduced-motion="true"]) .search-palette-backdrop,
  :global(html[data-epigraph-reduced-motion="true"]) .search-palette,
  :global(html[data-epigraph-reduced-motion="true"]) .search-palette__result.is-work-card {
    animation: none;
    transition: none;
  }
</style>
