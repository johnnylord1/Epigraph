<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { afterPaint, arrive, enterView, playEnter } from "../../lib/motion/motion";
  import { gql } from "../../lib/client";
  import { resumeLibraryAniListLookup } from "../../lib/recommendations/anilistLibraryLookup";
  import { libraryLookupsWaitForSync } from "../../lib/recommendations/libraryLookupGate.svelte";
  import { railScroll } from "../../lib/railScroll";
  import { cachedLibraryTitleMatch, cachedLibraryTitleMatches } from "../../lib/recommendations/titleProviders";
  import { ANILIST_PRIORITY, requestAniList } from "../../lib/recommendations/anilistGate";
  import { _ } from "../../lib/i18n/runtime";
  import { currentAppLocale, formatAppList, formatWorkStatus } from "../../lib/i18n/format";
  import { tasteTagLabel } from "../../lib/recommendations/genreLabels";
  import { recommendationTagTokens } from "../../lib/recommendations/metadata";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { GET_SOURCES, GET_TRACKERS, SEARCH_TRACKER, GET_LIBRARY_SEARCH_SNAPSHOT, GET_ALL_TRACKER_RECORDS, GET_CHAPTERS, UPDATE_MANGA } from "../../lib/queries";
  import { fetchSourceMangaSearchWithFallback } from "../../lib/manga/sourceSearch";
  import { fetchSourceFilters, searchSourceManga, type SourceFilter, type SourceFilterChange } from "../../lib/manga/runtime";
  import { setNavigationPresence, setSearchingPresence } from "../../lib/discord";
  import { cache, CACHE_KEYS, getPageSet } from "../../lib/cache";
  import { loadLibrarySnapshot } from "../../lib/library/snapshot";
  import { dedupeSources, dedupeMangaById, dedupeMangaByTitle, shouldHideNsfw, shouldHideSource } from "../../lib/util";
  import { store, updateSettings, setSearchPrefill, engageSearch, disengageSearch, openSearchPalette, setSearchQuery, setExtensionsPanelHint, addToast, setSearchTabHint, setSearchBrowseHint, setSearchSourcesPaneHint, setActiveNovelDetail, setActiveBookId, setActiveManga, openMangaDetail, openReader, setNavPage } from "../../store/state.svelte";
  import type { Chapter, Manga, Source, Tracker, TrackRecord, TrackSearch } from "../../lib/types";
  import NocturneState from "../shared/NocturneState.svelte";
  import SetupStatusCard from "../shared/SetupStatusCard.svelte";
  import SourcesView from "./SourcesView.svelte";
  import BrowseQuickPreviewModal from "./BrowseQuickPreviewModal.svelte";
  import TasteInsightsModal from "./TasteInsightsModal.svelte";
  import { detectSetupState, isSuwayomiSchemaInitializingError, type SetupState } from "../../lib/setupState";
  import { SERVER_READY_EVENT } from "../../lib/serverLifecycle";
  import AppTopbar from "../layout/AppTopbar.svelte";
  import ActivityButton from "../layout/ActivityButton.svelte";
  import WindowControlsInline from "../layout/WindowControlsInline.svelte";
  import { browseInstalledNovelSource, loadTrustedInstalledNovelSources, readInstalledNovelDetails, readInstalledNovelSourceFilters, searchInstalledNovelSource, shutdownInstalledNovelSourcesRuntime } from "../../lib/novels/sources";
  import { createNovelLibraryId, type ActiveNovelDetailState, type InstalledNovelSourceDescriptor, type NovelDetailRecord, type NovelSourceSearchResult } from "../../lib/novels/domain";
  import { isNovelInLibrary, loadNovelLibraryState, peekNovelLibraryState } from "../../lib/novels/libraryState";
  import { NOVEL_TITLE_ALIAS_VERSION, canonicalNovelTitleCandidates } from "../../lib/novels/titleAliases";
  import {
    discoverKitsuNovels,
    kitsuNovelToProvider,
    kitsuNovelToRecommendationCandidate,
    matchKitsuNovel,
    searchKitsuNovels,
    type KitsuNovel,
  } from "../../lib/recommendations/kitsuNovels";
  import { classifySourceAccessError, isConfirmedAntibotChallengeMessage, isSourceChallengeMessage, sourceAccessErrorMessage } from "../../lib/sourceAccess";
  import {
    getHardcoverUserBooks,
    getHardcoverRateLimitRemainingMs,
    hardcoverBookToProvider,
    hardcoverRecordToRecommendationCandidate,
    hardcoverRecordToTasteProfileSeed,
    isHardcoverRateLimitError,
    loadHardcoverState,
    matchHardcoverBook,
    searchHardcoverBooks,
    type HardcoverBookSearchResult,
    type HardcoverNovelTrackRecord,
  } from "../../lib/novels/hardcover";
  import { loadNativeTrackedNovels, TRACKING_PROVIDER_STATE_EVENTS } from "../../lib/tracking/providerInventory";
  import { findTrackedNovel } from "../../lib/tracking/trackedNovels";
  import type { TrackedOpinion } from "../../lib/recommendations/engine";
  import {
    buildSearchRecommendations,
    comicOriginKey,
    comicTypeFromCountry,
    dedupeRecommendationItems,
    aniListAlternativeTitles,
    aniListTitleMatchKey,
    comicFormatCountries,
    explorationGenres,
    sourceGenreFilterChange,
    novelSourceGenreFilters,
    tasteCatalogRequests,
    fetchAniListMediaProfiles,
    fetchAniListMediaProfilesByMalId,
    inferMangaRecommendationContentType,
    withAniListGenres,
    mangaToRecommendationCandidate,
    novelSourceResultToRecommendationCandidate,
    recommendationTitleKey,
    recommendationTrackerRemoteKey,
    trackRecordSeedStatus,
    trackerSeedsOutsideLibrary,
    type AniListMediaProfile,
    type ComicContentType,
    type ComicCountry,
    type ExplorationGenres,
    type TasteCatalogRequest,
    type RecommendationCandidate,
    type RecommendationItem,
    type RecommendationProviderSignal,
    type TasteProfileSeedItem,
  } from "../../lib/recommendations";
  import hardcoverLogo from "../../assets/service-icons/hardcover.png";

  // Switching between search, discover and sources (or comics and novels) plays the view arrival;
  // the first render is left to the page transition.
  let browseRoot = $state<HTMLDivElement>();
  let enteredBrowseView = "";
  $effect(() => {
    const view = `${activeBrowseTab}:${activeContentType}`;
    if (view === enteredBrowseView) return;
    const first = enteredBrowseView === "";
    enteredBrowseView = view;
    if (first) return;
    void tick().then(() => enterView(browseRoot, { y: 8 }));
  });

  // Section copy lives in the catalogs; the ranking only decides which sections exist.
  const RECOMMENDATION_SECTION_COPY: Record<string, { title: string; reason: string }> = {
    highConfidence: { title: "recommendations.sections.confidence.title", reason: "recommendations.sections.confidence.reason" },
    becauseYouRatedHighly: { title: "recommendations.sections.profile.title", reason: "recommendations.sections.profile.reason" },
    trendingNearYourTaste: { title: "recommendations.sections.trending.title", reason: "recommendations.sections.trending.reason" },
    freshInYourSources: { title: "recommendations.sections.fresh.title", reason: "recommendations.sections.fresh.reason" },
    outsideYourUsualReads: { title: "recommendations.sections.outside.title", reason: "recommendations.sections.outside.reason" },
  };
  function recommendationSectionTitle(section: { key: string; title: string }) {
    const copy = RECOMMENDATION_SECTION_COPY[section.key];
    return copy ? $_(copy.title) : section.title;
  }
  function recommendationSectionReason(section: { key: string; reason: string }) {
    const copy = RECOMMENDATION_SECTION_COPY[section.key];
    return copy ? $_(copy.reason) : section.reason;
  }

  let { presentation = "page" }: { presentation?: "page" | "embedded" } = $props();

  type SearchTab  = "keyword" | "browse" | "source";
  type BrowseTab  = "featured" | "tag";
  type TagMode    = "AND" | "OR";
  type CatalogFeed = "all" | "popular" | "latest";

  interface SourceResult {
    source:  Source;
    mangas:  Manga[];
    loading: boolean;
    error:   string | null;
  }

  interface NovelSourceResult {
    source: InstalledNovelSourceDescriptor;
    novels: NovelSourceSearchResult[];
    loading: boolean;
    error: string | null;
  }

  interface BrowseSourceEntry {
    id: string;
    name: string;
    displayName: string;
    lang: string;
    iconUrl: string | null;
    isNsfw: boolean;
    contentKind: "manga" | "novels" | "hardcover";
    mangaSource?: Source;
    novelSource?: InstalledNovelSourceDescriptor;
  }

  interface AniListTrackerMedia {
    id: number | string;
    title?: {
      romaji?: string | null;
      english?: string | null;
      native?: string | null;
    } | null;
    synonyms?: string[] | null;
    coverImage?: {
      large?: string | null;
      extraLarge?: string | null;
    } | null;
    siteUrl?: string | null;
    status?: string | null;
    format?: string | null;
    countryOfOrigin?: string | null;
    chapters?: number | null;
    averageScore?: number | null;
    meanScore?: number | null;
    popularity?: number | null;
    trending?: number | null;
    genres?: string[] | null;
    startDate?: {
      year?: number | null;
      month?: number | null;
      day?: number | null;
    } | null;
  }

  interface MalTrackerMedia {
    mal_id: number;
    type?: string | null;
    title?: string | null;
    title_english?: string | null;
    title_japanese?: string | null;
    images?: {
      webp?: { large_image_url?: string | null } | null;
      jpg?: {
        large_image_url?: string | null;
        image_url?: string | null;
      } | null;
    } | null;
    synopsis?: string | null;
    status?: string | null;
    score?: number | null;
    rank?: number | null;
    members?: number | null;
    scored_by?: number | null;
    genres?: Array<{ name?: string | null }> | null;
    themes?: Array<{ name?: string | null }> | null;
    demographics?: Array<{ name?: string | null }> | null;
    published?: { from?: string | null } | null;
    chapters?: number | null;
    url?: string | null;
  }

  interface AniListTrackerResponse {
    data?: {
      Page?: {
        media?: AniListTrackerMedia[];
      };
    };
  }

  interface AniListTrackerBatchResponse {
    data?: Record<string, { media?: AniListTrackerMedia[] }>;
  }

  interface MalTrackerResponse {
    data?: MalTrackerMedia[];
  }

  type BrowseTrackerEntry = Tracker;

  const loggedSearchRecommendationSourceIssues = new Set<string>();

  function browseTabLabel(tab: SearchTab) {
    if (tab === "keyword") return $_("browse.tabs.search");
    if (tab === "browse") return $_("browse.tabs.discover");
    return $_("browse.tabs.sources");
  }

  function browseSearchPlaceholder() {
    if (activeBrowseTab === "keyword") return $_("browse.search.placeholderKeyword");
    if (activeBrowseTab === "browse") return $_("browse.search.placeholderDiscover");
    return activeContentType === "novels"
      ? $_("browse.search.placeholderNovelSources")
      : $_("browse.search.placeholderExtensions");
  }

  function catalogFeedLabel(feed: CatalogFeed) {
    if (feed === "latest") return $_("ui_latest");
    if (feed === "popular") return $_("ui_popular");
    return $_("downloads_filter_all");
  }

  // Same names as the Comics/Books switch above the page.
  function activeContentTypeLabel() {
    return activeContentType === "novels" ? $_("common_books") : $_("common_comics");
  }

  function sourceSearchPlaceholder() {
    if (src_activeSource) return $_("browse.source.searchPlaceholderNamed", { name: src_activeSource.displayName });
    if (src_activeNovelSource) return $_("browse.source.searchPlaceholderNamed", { name: src_activeNovelSource.name });
    return $_("browse.source.searchPlaceholder");
  }

  function logSearchRecommendationSourceIssue(context: string, sourceName: string, error: unknown) {
    const message = sourceAccessErrorMessage(error);
    const rawClassification = classifySourceAccessError(error);
    const classification = rawClassification.errorType === "source-challenge"
      && !isConfirmedAntibotChallengeMessage(message)
      ? { ...rawClassification, errorType: "source-error" as const, sourceWide: false, recoveryHint: null }
      : rawClassification;
    const key = `${context}:${sourceName}:${classification.errorType}:${message}`;
    if (loggedSearchRecommendationSourceIssues.has(key)) return;
    loggedSearchRecommendationSourceIssues.add(key);

    const detail = `${context} for ${sourceName}: ${classification.errorType} - ${message}`;
    if (classification.errorType === "unknown") {
      console.warn(`Search recommendations source issue: ${detail}`, error);
      return;
    }
    console.info(`Search recommendations skipped source: ${detail}`);
  }

  function safePeekNovelLibraryState() {
    try {
      return peekNovelLibraryState({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      });
    } catch {
      return null;
    }
  }

  const CONCURRENCY = 6;
  const SEARCH_SEED_SOURCE_LIMIT_MANGA = 8;
  const SEARCH_SEED_SOURCE_LIMIT_NOVELS = 6;
  const SEARCH_RECOMMENDATION_BASE_LIMIT = 18;
  const SEARCH_RECOMMENDATION_LIMIT_STEP = 7;
  const SEARCH_RECOMMENDATION_MAX_LIMIT = 420;
  const SEARCH_RECOMMENDATION_MIN_SECTION_FILL = 6;
  const SEARCH_RECOMMENDATION_AUTOFILL_TARGET = 32;
  const SEARCH_RECOMMENDATION_AUTOFILL_PAGE_LIMIT = 3;
  const SEARCH_RECOMMENDATION_PER_SOURCE_CAP = 60;
  const SEARCH_RECOMMENDATION_MANGA_SEED_CAP = 240;
  const SEARCH_RECOMMENDATION_NOVEL_SEED_CAP = 180;
  // Two trending pages per tracker plus AniList's Korean and Chinese pages.
  const SEARCH_RECOMMENDATION_PROVIDER_RESULT_CAP = 168;
  const SEARCH_RECOMMENDATION_SCROLL_THROTTLE_MS = 160;
  const SEARCH_RECOMMENDATION_DUPLICATE_PAGE_RETRY_LIMIT = 18;
  const SEARCH_RECOMMENDATION_MANGA_AUTOFILL_DUPLICATE_RETRY_LIMIT = 3;
  const TRACKER_SCORE_ENRICHMENT_LIMIT = 32;
  // AniList answers each title with up to five works, and every page the rows load adds titles.
  const SEARCH_TRACKER_SCORE_RESULT_CAP = 1500;
  // Extensions searched by the reader's genres, with their own filters: the popular pages hold
  // mostly what a heavy reader already has, and none of them carries a genre.
  const SEARCH_GENRE_SOURCE_LIMIT = 12;
  const SEARCH_GENRE_SOURCE_CONCURRENCY = 4;
  // Exploring genres are searched two at a time; the rest wait for the row to be scrolled.
  const SEARCH_GENRE_SOURCE_INITIAL_EXPLORE = 2;
  // Searches one scroll of a row runs, the least read pages first.
  const SEARCH_GENRE_SOURCE_SCROLL_SEARCHES = 8;
  const SEARCH_GENRE_SOURCE_RESULT_CAP = 600;
  // Titles of each genre page looked up on the trackers for their ratings and genres.
  const SEARCH_GENRE_SCORE_TITLE_LIMIT = 36;
  // Works the trackers found in the reader's genres, looked up by title in the extensions that
  // cannot search by that genre themselves.
  const SEARCH_TRACKER_SOURCE_INITIAL_TITLES = 8;
  const SEARCH_TRACKER_SOURCE_SCROLL_TITLES = 8;
  const SEARCH_TRACKER_SOURCE_CONCURRENCY = 3;
  // Novel sources run their plugins for every list, and the rows' popular pages and details load
  // through the same plugins at the same time: as long as the runtime gives a request.
  const SEARCH_NOVEL_GENRE_SOURCE_TIMEOUT_MS = 15_000;
  // A source that fails or times out this many times in a row is not asked again.
  const SEARCH_NOVEL_GENRE_SOURCE_MAX_MISSES = 3;
  const TRACKER_SCORE_BATCH_SIZE = 12;
  const TRACKER_SCORE_MAL_FALLBACK_LIMIT = 3;
  const TRACKER_SCORE_MAL_RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
  // Jikan stalls for the full connect timeout (~21s) when it is down; give up well before that.
  const JIKAN_REQUEST_TIMEOUT_MS = 6000;
  const SEARCH_EXPLORE_PER_GENRE = 16;
  // A scroll of "outside your usual reads" reads the next page of a few of its searches, one request
  // after another; the row keeps more than the other tracker feeds since it has no other supply.
  const SEARCH_EXPLORE_SCROLL_SEARCHES = 3;
  const SEARCH_EXPLORE_RESULT_CAP = 480;
  const SEARCH_EXPLORE_COUNTRY_FORMAT: Record<ComicCountry, "manga" | "manhwa" | "manhua"> = {
    JP: "manga",
    KR: "manhwa",
    CN: "manhua",
  };
  const SEARCH_EXPLORE_MIN_POPULARITY = 4000;
  // Manhwa and manhua have far fewer AniList readers; outside the popular genres few pass 4000.
  const SEARCH_EXPLORE_MIN_POPULARITY_BY_COUNTRY: Record<ComicCountry, number> = { JP: SEARCH_EXPLORE_MIN_POPULARITY, KR: 1000, CN: 1000 };
  const SEARCH_EXPLORE_DEBOUNCE_MS = 1500;
  // Korean and Chinese comics have smaller AniList audiences than Japanese ones.
  const SEARCH_TASTE_MIN_POPULARITY = 1500;
  // The best rated pages are mostly what a heavy reader already has; look a few pages further.
  const SEARCH_TASTE_EXTRA_PAGES = 3;
  const SEARCH_TASTE_NEW_PER_PAGE = 12;
  const SEARCH_TASTE_MAX_REQUESTS = 18;
  const SEARCH_TASTE_RETRY_MS = 60_000;
  const SEARCH_TASTE_MAX_RETRIES = 2;
  // Recommendation catalogs kept across sessions: what is trending moves within hours, the best
  // rated works of a genre within days.
  const SEARCH_TRENDING_PERSIST_MS = 3 * 60 * 60_000;
  const SEARCH_CATALOG_PERSIST_MS = 12 * 60 * 60_000;
  // Short aliases ("Hero", "Ruler") name too many works to hide a recommendation by.
  const SEARCH_KNOWN_ALIAS_MIN_LENGTH = 6;
  // Kitsu's novel catalogue is public: novels are rated and discovered there with no account, the way
  // AniList serves comics. Hardcover adds its own ratings on top once it is connected.
  const KITSU_NOVEL_SCORE_LIMIT = 16;
  const KITSU_NOVEL_SCORE_CONCURRENCY = 2;
  const KITSU_NOVEL_SEARCH_RESULTS = 5;
  const KITSU_NOVEL_TASTE_CATEGORY_LIMIT = 3;
  // Kitsu answers at most 20 a page; a large library already holds many of the best known.
  const KITSU_NOVEL_TASTE_PER_CATEGORY = 20;
  const KITSU_NOVEL_TASTE_PAGES = 2;
  const KITSU_NOVEL_EXPLORE_GENRE_LIMIT = 2;
  // Kitsu cannot leave genres out, so most of a genre's novels also carry the reader's usual ones
  // and are dropped here; read further to keep enough.
  const KITSU_NOVEL_EXPLORE_PER_GENRE = 20;
  const KITSU_NOVEL_EXPLORE_PAGES = 3;
  // A scroll of a row reads the next page of each of its genres, and rates a few more source novels.
  const KITSU_NOVEL_SCROLL_SCORES = 8;
  const KITSU_NOVEL_DISCOVERY_CAP = 480;
  const KITSU_NOVEL_TIMEOUT_MS = 9000;
  const KITSU_NOVEL_DEBOUNCE_MS = 1500;
  const HARDCOVER_SCORE_ENRICHMENT_LIMIT = 6;
  const HARDCOVER_SCORE_ENRICHMENT_CONCURRENCY = 1;
  const HARDCOVER_SCORE_ENRICHMENT_TIMEOUT_MS = 750;
  const HARDCOVER_DISCOVERY_QUERY_LIMIT = 2;
  const HARDCOVER_DISCOVERY_RESULTS_PER_QUERY = 7;
  const HARDCOVER_DISCOVERY_TIMEOUT_MS = 950;
  const HARDCOVER_DISCOVERY_MIN_RATING = 3.25;
  const HARDCOVER_RECORD_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;
  const HARDCOVER_BACKGROUND_ENRICHMENT_ENABLED = true;
  const HARDCOVER_BACKGROUND_ENRICHMENT_DELAY_MS = 4500;
  const HARDCOVER_BACKGROUND_ENRICHMENT_MIN_GAP_MS = 15 * 60 * 1000;
  const HARDCOVER_BACKGROUND_ENRICHMENT_ERROR_COOLDOWN_MS = 10 * 60 * 1000;
  // A popular page from a working LNReader source takes about 1-2.5 s. Results are shown as each source
  // answers, so this only bounds how long a slow source can hold up its batch.
  const NOVEL_SOURCE_REQUEST_TIMEOUT_MS = 4_000;
  // Source lists carry no genres; a details page does, and it is about as slow as a list page.
  const NOVEL_DETAIL_ENRICHMENT_LIMIT = 8;
  const NOVEL_DETAIL_ENRICHMENT_CONCURRENCY = 2;
  const NOVEL_DETAIL_ENRICHMENT_TIMEOUT_MS = 2_500;
  const trackerScoreSearchCache = new Map<string, TrackSearch[]>();
  let malTrackerPausedUntil = 0;
  const hardcoverScoreSearchCache = new Map<string, RecommendationProviderSignal | null>();
  let searchHardcoverRecordsRefreshInFlight = false;
  let searchHardcoverRecordsRefreshFailedAt = 0;
  let searchHardcoverRecordsRefreshScopeKey = "";
  let searchHardcoverOnline = $state(false);
  let searchHardcoverAutoPausedUntil = 0;
  let searchHardcoverBackgroundTimer: ReturnType<typeof setTimeout> | null = null;
  const searchHardcoverBackgroundStartedAtByKey = new Map<string, number>();

  function capMangaRecommendationSeeds(items: Manga[]) {
    return items.slice(0, SEARCH_RECOMMENDATION_MANGA_SEED_CAP);
  }

  function capNovelRecommendationSeeds(items: NovelSourceSearchResult[]) {
    return items.slice(0, SEARCH_RECOMMENDATION_NOVEL_SEED_CAP);
  }

  function capProviderResults<T>(items: T[]) {
    return items.slice(0, SEARCH_RECOMMENDATION_PROVIDER_RESULT_CAP);
  }

  // Newest first: lookups for the pages a row just loaded must not be the ones left out.
  function mergeTrackerScoreResults(incoming: TrackSearch[]) {
    return dedupeTrackSearches([...incoming, ...searchTrackerScoreResults]).slice(0, SEARCH_TRACKER_SCORE_RESULT_CAP);
  }

  function isUsefulHardcoverDiscoveryTag(tag: string) {
    const normalized = tag.trim().toLowerCase();
    if (normalized.length < 4) return false;
    if (!/[a-z]/i.test(normalized)) return false;
    if (/^\d+$/.test(normalized)) return false;
    return ![
      "book",
      "books",
      "novel",
      "novels",
      "webnovel",
      "web novel",
      "light novel",
      "epub",
      "pdf",
      "hardcover",
      "syncd",
      "audit",
      "unknown",
      "source",
      "sources",
      "reading",
      "ongoing",
      "completed",
    ].includes(normalized);
  }

  function capProviderSignalMap(map: Map<string, RecommendationProviderSignal>) {
    return new Map([...map].slice(0, SEARCH_RECOMMENDATION_PROVIDER_RESULT_CAP));
  }

  function clearHardcoverBackgroundTimer() {
    if (!searchHardcoverBackgroundTimer) return;
    clearTimeout(searchHardcoverBackgroundTimer);
    searchHardcoverBackgroundTimer = null;
  }

  function hardcoverScopeInput() {
    return {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };
  }

  function hardcoverAutoCooldownRemainingMs() {
    const localRemaining = Math.max(0, searchHardcoverAutoPausedUntil - Date.now());
    let remoteRemaining = 0;
    try {
      remoteRemaining = getHardcoverRateLimitRemainingMs(hardcoverScopeInput());
    } catch {
      remoteRemaining = 0;
    }
    return Math.max(localRemaining, remoteRemaining);
  }

  function pauseHardcoverBackgroundEnrichment(error?: unknown) {
    const cooldownMs = isHardcoverRateLimitError(error)
      ? HARDCOVER_BACKGROUND_ENRICHMENT_ERROR_COOLDOWN_MS
      : Math.min(HARDCOVER_BACKGROUND_ENRICHMENT_ERROR_COOLDOWN_MS, HARDCOVER_RECORD_REFRESH_COOLDOWN_MS);
    searchHardcoverAutoPausedUntil = Date.now() + cooldownMs;
    searchHardcoverOnline = false;
    clearHardcoverBackgroundTimer();
  }

  const COMMON_GENRES = [
    "Action","Adventure","Comedy","Drama","Fantasy","Romance",
    "Sci-Fi","Slice of Life","Horror","Mystery","Thriller","Sports",
    "Supernatural","Mecha","Historical","Psychological","School Life",
    "Shounen","Seinen","Josei","Shoujo","Isekai","Martial Arts",
    "Magic","Music","Cooking","Medical","Military","Harem","Ecchi","Doujinshi","Yaoi","Yuri",
  ];

  const ADULT_GENRES = [
    "Adult","Suggestive","Hentai","Mature","Smut","Erotica",
  ];

  function genreMatchesBlockedTag(genre: string, blockedTags: string[]): boolean {
    const normalizedGenre = genre.toLowerCase().trim();
    return blockedTags.some((tag) => {
      const normalizedTag = tag.toLowerCase().trim();
      return normalizedTag.length > 0
        && (normalizedGenre === normalizedTag || normalizedGenre.includes(normalizedTag));
    });
  }

  const TRACKER_CATALOG_PAGE_SIZE = 24;

  const GENRE_ALIASES: Record<string, string[]> = {
    Adult: ["Adult", "Mature", "18+", "Smut", "Erotica", "Explicit", "Pornographic"],
    Suggestive: ["Suggestive", "Fanservice", "Mature", "Smut"],
    Hentai: ["Hentai", "Adult", "Erotica", "Pornographic"],
    Mature: ["Mature", "Adult", "18+", "Seinen"],
    Smut: ["Smut", "Adult", "Erotica"],
    Erotica: ["Erotica", "Erotic", "Adult", "Smut"],
    Doujinshi: ["Doujinshi", "Doujin", "Fan Comic"],
    Yaoi: ["Yaoi", "Boys Love", "BL"],
    Yuri: ["Yuri", "Girls Love", "GL"],
  };

  function getGenreAliases(tag: string): string[] {
    return GENRE_ALIASES[tag] ?? [tag];
  }

  function getGenreSearchTerm(tag: string): string {
    return getGenreAliases(tag)[0] ?? tag;
  }
  async function runConcurrent<T>(items: T[], fn: (item: T) => Promise<void>, signal: AbortSignal): Promise<void> {
    let i = 0;
    async function worker() {
      while (i < items.length) {
        if (signal.aborted) return;
        const item = items[i++];
        await fn(item).catch(() => {});
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  }

  async function runConcurrentLimited<T>(
    items: T[],
    limit: number,
    fn: (item: T) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void> {
    let i = 0;
    async function worker() {
      while (i < items.length) {
        if (signal.aborted) return;
        const item = items[i++];
        await fn(item).catch(() => {});
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  }

  function withSoftTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
    return new Promise((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(fallback);
      }, timeoutMs);
      promise.then((value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(value);
      }).catch(() => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(fallback);
      });
    });
  }

  function normalizeBrowseSourceName(value: string) {
    return value
      .toLowerCase()
      .replace(/\s*\([^)]*\)\s*/g, " ")
      .replace(/\b(novel|novels|source|sources|lnreader|extension)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function interleaveNovelRecommendationSources(sources: BrowseSourceEntry[]) {
    const buckets = new Map<string, BrowseSourceEntry[]>();
    for (const source of sources) {
      if (!source.novelSource) continue;
      const nameKey = normalizeBrowseSourceName(source.displayName || source.name) || source.id;
      const bucket = buckets.get(nameKey) ?? [];
      bucket.push(source);
      buckets.set(nameKey, bucket);
    }

    const preferredLanguageRank = (source: BrowseSourceEntry) => {
      if (src_selectedLang !== "all") return source.lang === src_selectedLang ? 0 : 1;
      if (source.lang === preferredLang) return 0;
      if (source.lang === "en") return 1;
      if (source.lang === "pt" || source.lang === "pt-BR") return 2;
      return 3;
    };

    for (const bucket of buckets.values()) {
      bucket.sort((left, right) =>
        (preferredLanguageRank(left) - preferredLanguageRank(right))
        || left.displayName.localeCompare(right.displayName)
        || left.id.localeCompare(right.id),
      );
    }

    const orderedBuckets = [...buckets.entries()]
      .sort((a, b) => {
        const left = a[1][0];
        const right = b[1][0];
        if (!left || !right) return 0;
        return (preferredLanguageRank(left) - preferredLanguageRank(right))
          || a[0].localeCompare(b[0]);
      })
      .map(([, bucket]) => bucket);

    const interleaved: BrowseSourceEntry[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const bucket of orderedBuckets) {
        const next = bucket.shift();
        if (!next) continue;
        interleaved.push(next);
        added = true;
      }
    }
    return interleaved;
  }

  function novelRecommendationFallbackTerms() {
    const genericTerms = ["fantasy", "romance", "adventure", "action"];
    const profileTerms = activeContentType === "novels"
      ? searchNovelProfileOnly.topTags
        .map((tag) => formatTasteTag(tag).trim())
        .filter((tag) => tag.length > 2)
        .filter((tag) => !["book", "novel", "webnovel", "epub", "pdf", "hardcover"].includes(tag.toLowerCase()))
      : [];
    const seen = new Set<string>();
    const terms: string[] = [];
    for (const term of [...profileTerms, ...genericTerms]) {
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      terms.push(term);
      if (terms.length >= 4) break;
    }
    return terms;
  }

  function novelSourceLocalizedFallbackTerms(source: BrowseSourceEntry, baseTerms: string[]) {
    const lang = `${source.lang} ${source.name} ${source.displayName}`.toLowerCase();
    const localized = lang.includes("portugu")
      || lang.includes("pt")
      || lang.includes("br")
      ? ["fantasia", "romance", "ação", "aventura"]
      : lang.includes("中文") || lang.includes("汉语") || lang.includes("漢語") || lang.includes("chinese")
        ? ["玄幻", "都市", "仙侠", "奇幻"]
        : [];
    const seen = new Set<string>();
    const terms: string[] = [];
    for (const term of [...localized, ...baseTerms]) {
      const normalized = term.trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      terms.push(normalized);
      if (terms.length >= 5) break;
    }
    return terms;
  }

  function matchesAllTags(m: Manga, tags: string[]): boolean {
    const genres = (m.genre ?? []).map((g: string) => g.toLowerCase());
    return tags.every((tag) =>
      getGenreAliases(tag).some((alias) => {
        const normalized = alias.toLowerCase();
        return genres.some((genre) => genre === normalized || genre.includes(normalized));
      }),
    );
  }

  function buildGenreFilter(tags: string[], mode: TagMode): Record<string, unknown> {
    if (tags.length === 0) return {};
    const filters = tags.map((tag) => {
      const aliases = getGenreAliases(tag);
      return aliases.length === 1
        ? { genre: { includesInsensitive: aliases[0] } }
        : { or: aliases.map((alias) => ({ genre: { includesInsensitive: alias } })) };
    });
    if (mode === "AND") return { and: filters };
    return { or: filters };
  }

  const MANGAS_BY_GENRE = `
    query MangasByGenre($filter: MangaFilterInput, $first: Int, $offset: Int) {
      mangas(filter: $filter, first: $first, offset: $offset, orderBy: IN_LIBRARY_AT, orderByType: DESC) {
        nodes {
          id title thumbnailUrl inLibrary genre status
          source { id name lang displayName }
        }
        pageInfo { hasNextPage }
        totalCount
      }
    }
  `;

  let browseTab: BrowseTab = $state("featured");
  let activeContentType = $state<"manga" | "novels">("manga");
  let activeBrowseTab = $state<SearchTab>("keyword");
  let searchRecommendationsReady = $state(false);
  const SEARCH_RECOMMENDATIONS_BOOT_DELAY_MS = 450;
  let searchQuery = $state("");
  let browseSearchInput: HTMLInputElement | null = $state(null);
  let selectedSource = $state("");
  let discoverSelectedSource = $state("");
  let discoverSelectedTracker = $state<number | null>(null);
  let genreMode = $state<TagMode>("AND");
  let selectedGenres = $state<string[]>([]);
  let preferredLang = store.settings?.preferredExtensionLang ?? "";
  let catalogFeed: CatalogFeed = $state("all");
  const includeNsfwSources = $derived(store.settings.showNsfw);
  let includeInLibrary = $state(true);
  let catalogGenresOpen = $state(false);
  let catalogSourcePickerOpen = $state(false);
  let catalogLanguagePickerOpen = $state(false);
  let catalogTrackingPickerOpen = $state(false);
  let catalogMoreOpen = $state(false);
  let consumedGenreHint = $state("");
  let setupState: SetupState | null = $state(null);
  let setupLoading = $state(true);
  let discoverLoading = $state(false);
  let discoverLoadedKey = $state("");
  let discoverMangaResults: Manga[] = $state([]);
  let discoverNovelResults: NovelSourceSearchResult[] = $state([]);
  let discoverError = $state("");
  let discoverAbortCtrl: AbortController | null = null;
  let discoverCurrentPage = $state(1);
  let discoverHasNextPage = $state(false);
  let discoverLoadingMore = $state(false);

  let allSources:  Source[] = $state([]);
  let allNovelSources: InstalledNovelSourceDescriptor[] = $state([]);
  let allTrackers: BrowseTrackerEntry[] = $state([]);
  let loadingSources         = $state(false);
  let sourcesRefreshCompleted = $state(false);
  let loadingTrackers        = $state(false);
  let trackerCatalogResults = $state<TrackSearch[]>([]);
  let trackerCatalogLoading = $state(false);
  let trackerCatalogLoadingMore = $state(false);
  let trackerCatalogPage = $state(1);
  let trackerCatalogLoadedKey = $state("");
  let trackerCatalogError = $state("");
  let searchTrackerScoreResults = $state<TrackSearch[]>([]);
  let searchTrackerTrendingResults = $state<TrackSearch[]>([]);
  let searchTrackerTrendingLoading = $state(false);
  let searchTrackerTrendingKey = $state("");
  let searchTrackerExploreResults = $state<TrackSearch[]>([]);
  let searchTrackerExploreKey = $state("");
  const searchTrackerExploreCache = new Map<string, TrackSearch[]>();
  let searchTrackerExploreAbortCtrl: AbortController | null = null;
  // Where each search of the rarely read genres stands, so a scroll reads its next page.
  let searchTrackerExploreCursors: {
    key: string;
    tracker: BrowseTrackerEntry;
    exclude: string[];
    searches: Array<{ genre: string; country: ComicCountry; page: number; done: boolean }>;
    // The other rarely read genres, one at a time once every search of the earlier ones ran out.
    later: Array<Array<{ genre: string; country: ComicCountry; page: number; done: boolean }>>;
    loading: boolean;
  } | null = null;
  const searchTrackerExploreRetries = new Map<string, number>();
  let searchTrackerTasteResults = $state<TrackSearch[]>([]);
  let searchTrackerTasteKey = $state("");
  const searchTrackerTasteCache = new Map<string, TrackSearch[]>();
  let searchTrackerTasteAbortCtrl: AbortController | null = null;
  const searchTrackerTasteRetries = new Map<string, number>();
  let searchTrackerTrendingPage = $state(2);
  let searchTrackerScoreLoading = $state(false);
  let searchTrackerScoreKey = $state("");
  let searchTrackerScoreAbortCtrl: AbortController | null = null;
  let pendingPrefill         = $state("");
  let novelLibraryState = $state(safePeekNovelLibraryState());
  let searchLibraryManga: Manga[] = $state([]);
  let searchTrackRecordsByMangaId: Map<number, TrackRecord[]> = $state(new Map());
  let searchTrackRecords: TrackRecord[] = $state([]);
  // libraryMangaId: set when the tracked work is in the library, which already seeds the profile.
  let searchTrackerSeedItems: Array<TasteProfileSeedItem & { libraryMangaId?: number }> = $state([]);
  let searchTrackRecordsLoading = $state(false);
  // Country-of-origin format per tracker entry ("trackerId:remoteId"), from AniList.
  let searchComicOrigins: Map<string, ComicContentType> = $state(new Map());
  let searchTrackRecordsLoaded = $state(false);
  // AniList genres, titles and country per AniList tracker entry ("trackerId:remoteId").
  let searchAniListProfiles: Map<string, AniListMediaProfile> = $state(new Map());
  // Library works with no AniList entry, matched to AniList by title (manga id -> profile).
  let searchAniListTitleMatches: Map<number, AniListMediaProfile> = $state(new Map());
  let searchTitleMatchLoadedKey = "";
  let searchTrackerRecordCandidates: RecommendationCandidate[] = $state([]);
  let searchSourceSeedResults: Manga[] = $state([]);
  let searchFreshSourceSeedResults: Manga[] = $state([]);
  // Works an extension listed under one of the reader's genres, and those genres per manga id.
  let searchGenreSourceResults: Manga[] = $state([]);
  let searchGenreSourceTags: Map<number, string[]> = $state(new Map());
  let searchGenreSourceKey = $state("");
  let searchGenreSourceAbortCtrl: AbortController | null = null;
  interface SearchGenreSourceCursor {
    source: BrowseSourceEntry;
    genre: string;
    change: SourceFilterChange;
    page: number;
    done: boolean;
  }
  interface SearchGenreSourceFeed {
    key: string;
    taste: SearchGenreSourceCursor[];
    explore: SearchGenreSourceCursor[];
    tasteGenres: string[];
    exploreGenres: string[];
    sources: BrowseSourceEntry[];
    // Tracker works already looked up in the extensions, and the extensions whose search fails.
    lookedUp: Set<string>;
    failedSources: Set<string>;
    lookingUp: Set<"taste" | "explore">;
    lookedUpCount: { taste: number; explore: number };
  }
  // Where each search by genre stands, so a scroll reads its next page.
  let searchGenreSourceCursors: SearchGenreSourceFeed | null = null;
  let searchGenreSourceReadyKey = $state("");
  // The trackers' entries under the title an extension gives the same work, so the two are one.
  let searchTrackerSourceLinks: TrackSearch[] = $state([]);
  let searchGenreSourceScrollInFlight = false;
  // The same for novels: works a novel source listed under one of the reader's genres, with those
  // genres per result, and Kitsu's entry for the works found in a source by their Kitsu title.
  interface SearchNovelGenreSourceCursor {
    source: BrowseSourceEntry;
    genre: string;
    filters: Record<string, unknown>;
    page: number;
    done: boolean;
  }
  interface SearchNovelGenreSourceFeed {
    key: string;
    taste: SearchNovelGenreSourceCursor[];
    explore: SearchNovelGenreSourceCursor[];
    tasteGenres: string[];
    exploreGenres: string[];
    sources: BrowseSourceEntry[];
    // Each source's first page per genre: two genres listing the same page mean the source ignores
    // its genre filter.
    firstPages: Map<string, Map<string, string>>;
    ignoringSources: Set<string>;
    // Failed or too slow requests in a row, per use and source.
    misses: Map<string, number>;
    // Kitsu works already looked up in the sources, and the results that were found that way.
    lookedUp: Set<string>;
    linkedKeys: Set<string>;
    lookingUp: Set<"taste" | "explore">;
    lookedUpCount: { taste: number; explore: number };
  }
  let searchNovelGenreSourceResults: NovelSourceSearchResult[] = $state([]);
  let searchNovelGenreSourceTags: Map<string, string[]> = $state(new Map());
  let searchNovelGenreSourceKey = $state("");
  let searchNovelGenreSourceReadyKey = $state("");
  let searchNovelGenreSourceAbortCtrl: AbortController | null = null;
  let searchNovelGenreSourceFeed: SearchNovelGenreSourceFeed | null = null;
  let searchNovelGenreSourceScrollInFlight = false;
  // Kitsu's entry and genres for a source novel found by its Kitsu title, by the source title's key.
  let searchNovelKitsuSourceLinks: Map<string, { provider: RecommendationProviderSignal; tags: string[] }> = $state(new Map());
  const searchNovelSourceFilterCache = new Map<string, Promise<Record<string, unknown>>>();
  const searchSourceFilterCache = new Map<string, Promise<readonly SourceFilter[]>>();
  let searchSourceSeedFetchedAt: number | null = $state(null);
  let searchNovelSourceSeedResults: NovelSourceSearchResult[] = $state([]);
  let searchHardcoverRecords: HardcoverNovelTrackRecord[] = $state([]);
  let searchHardcoverDiscoveryResults: RecommendationCandidate[] = $state([]);
  let searchHardcoverDiscoveryLoading = $state(false);
  let searchHardcoverDiscoveryKey = $state("");
  let searchHardcoverDiscoveryRun = 0;
  let searchHardcoverScoreResults: Map<string, RecommendationProviderSignal> = $state(new Map());
  let searchHardcoverScoreLoading = $state(false);
  let searchHardcoverScoreKey = $state("");
  let searchHardcoverScoreRun = 0;
  let searchKitsuNovelScoreResults: Map<string, RecommendationProviderSignal> = $state(new Map());
  // Genres of the source novels Kitsu recognised, by title key: the catalogue's genres stand in for the
  // ones a source does not list, the way AniList's do for comics.
  let searchKitsuNovelTagsByTitleKey: Map<string, string[]> = $state(new Map());
  let searchKitsuNovelDiscoveryResults: RecommendationCandidate[] = $state([]);
  let searchKitsuNovelLoading = $state(false);
  let searchKitsuNovelKey = $state("");
  let searchKitsuNovelRun = 0;
  let searchKitsuNovelAbortCtrl: AbortController | null = null;
  interface KitsuNovelFeed {
    category: string;
    limit: number;
    offset: number;
    done: boolean;
  }
  // Where each genre feed stands, so a scroll reads its next page, and which source novels were rated.
  let searchKitsuNovelCursors: {
    key: string;
    feedKey: string;
    taste: KitsuNovelFeed[];
    explore: KitsuNovelFeed[];
    later: string[];
    usualGenres: Set<string>;
    discovered: Map<number, RecommendationCandidate>;
    rated: Set<string>;
    loading: Set<"taste" | "explore">;
  } | null = null;
  let searchNovelDetailTagsByKey: Map<string, string[]> = $state(new Map());
  let searchNovelDetailUpdatedAtByKey: Map<string, number> = $state(new Map());
  let searchNovelDetailTagsKey = $state("");
  let searchNovelDetailTagsRun = 0;
  let searchSourceSeedLoading = $state(false);
  let searchSourceSeedKey = $state("");
  let searchSourceSeedAbortCtrl: AbortController | null = null;
  let searchMangaSeedAutofillKey = $state("");
  let searchMangaSeedAutofillPage = $state(1);
  let searchMangaSeedAutofillLoading = $state(false);
  let searchMangaSeedAutofillExhausted = $state(false);
  let searchNovelSeedAutofillKey = $state("");
  let searchNovelSeedAutofillPage = $state(1);
  let searchNovelSeedAutofillLoading = $state(false);
  let searchNovelSeedAutofillExhausted = $state(false);
  let searchIncludeLibrary = $state(false);
  let failedSearchCoverKeys: Set<string> = $state(new Set());
  let searchRecommendationVisibleLimits: Map<string, number> = $state(new Map());
  let searchRecommendationMoreLoadingKeys: Set<string> = $state(new Set());
  let searchRecommendationMoreExhaustedKeys: Set<string> = $state(new Set());
  let searchRecommendationMorePages: Map<string, number> = $state(new Map());
  let searchRecommendationMoreTriggeredAt: Map<string, number> = $state(new Map());
  let searchRecommendationMoreRequestedWidths: Map<string, number> = $state(new Map());
  let searchRecommendationSectionOrder: Map<string, string[]> = $state(new Map());
  let lastSearchRuntimeScopeKey = $state("");

  $effect(() => {
    const tab = activeBrowseTab;
    if (!store.settings.discordRpc) return;
    if (tab === "keyword") void setSearchingPresence(store.settings);
    else void setNavigationPresence("search", store.settings, "navigation");
  });

  const searchRuntimeScopeKey = $derived([
    store.runtimeResolvedLocalProfileId ?? "default",
    store.runtimeServerUrl ?? "",
  ].join("::"));

  refreshSetupState();

  async function refreshSetupState() {
    setupLoading = true;
    const nextState = await detectSetupState(store.settings);
    setupState = nextState;
    setupLoading = false;
    return nextState;
  }

  function openRepoManagerFlow() {
    activeBrowseTab = "source";
    setExtensionsPanelHint("repos");
  }

  // The switch thumb moves in the click's frame; the catalogue swap renders after it paints.
  let pendingContentType = $state<"manga" | "novels" | null>(null);
  const shownContentType = $derived(pendingContentType ?? activeContentType);

  // Set once the user or another screen picks Comics or Books, so the first-load default never overrides it.
  let contentTypeChosen = false;

  function pickContentType(next: "manga" | "novels") {
    contentTypeChosen = true;
    if (shownContentType === next) return;
    pendingContentType = next;
    afterPaint(() => {
      selectContentType(next);
      if (pendingContentType === next) pendingContentType = null;
    });
  }

  function selectContentType(next: "manga" | "novels") {
    if (activeContentType === next) return;
    if (store.searchOpen) store.closeSearchPalette(false);
    releaseSearchRecommendationTransientState();
    activeContentType = next;
    resetContentTypeTransientState();
    if (activeBrowseTab !== "keyword") {
      searchQuery = "";
    }
    if (activeBrowseTab === "keyword" && kw_submitted) {
      const hasCachedResults = next === "novels" ? kw_novelResults.length > 0 : kw_results.length > 0;
      if (!hasCachedResults) void kwDoSearch(kw_submitted);
    }
  }

  function resetSourceBrowseState() {
    src_abortCtrl?.abort();
    selectedSource = "";
    src_activeSource = null;
    src_activeNovelSource = null;
    src_browseResults = [];
    src_novelBrowseResults = [];
    src_submitted = "";
    src_browseQuery = "";
    src_hasNextPage = false;
    src_currentPage = 1;
    src_loadingBrowse = false;
  }

  function resetSearchRecommendationSeedState() {
    searchSourceSeedAbortCtrl?.abort();
    searchSourceSeedAbortCtrl = null;
    searchSourceSeedResults = [];
    searchFreshSourceSeedResults = [];
    resetSearchGenreSourceFeed();
    searchNovelSourceSeedResults = [];
    searchNovelDetailTagsByKey = new Map();
    searchNovelDetailUpdatedAtByKey = new Map();
    searchNovelDetailTagsKey = "";
    searchSourceSeedKey = "";
    searchSourceSeedLoading = false;
    searchTrackerTrendingResults = [];
    searchTrackerExploreResults = [];
    searchTrackerExploreKey = "";
    searchTrackerExploreCursors = null;
    searchTrackerTasteResults = [];
    searchTrackerTasteKey = "";
    searchTrackerTrendingLoading = false;
    searchTrackerTrendingKey = "";
    searchTrackerTrendingPage = 2;
    searchMangaSeedAutofillKey = "";
    searchMangaSeedAutofillPage = 1;
    searchMangaSeedAutofillLoading = false;
    searchMangaSeedAutofillExhausted = false;
    searchNovelSeedAutofillKey = "";
    searchNovelSeedAutofillPage = 1;
    searchNovelSeedAutofillLoading = false;
    searchNovelSeedAutofillExhausted = false;
    searchRecommendationVisibleLimits = new Map();
    searchRecommendationMoreLoadingKeys = new Set();
    searchRecommendationMoreExhaustedKeys = new Set();
    searchRecommendationMorePages = new Map();
    searchRecommendationMoreTriggeredAt = new Map();
    searchRecommendationMoreRequestedWidths = new Map();
    searchRecommendationSectionOrder = new Map();
  }

  function releaseSearchRecommendationTransientState() {
    clearHardcoverBackgroundTimer();
    stopSearchAniListTitleMatching();
    searchTrackerExploreAbortCtrl?.abort();
    searchTrackerTasteAbortCtrl?.abort();
    searchTrackerScoreAbortCtrl?.abort();
    searchSourceSeedAbortCtrl?.abort();
    searchTrackerScoreAbortCtrl = null;
    searchSourceSeedAbortCtrl = null;

    searchTrackerScoreResults = [];
    searchTrackerTrendingResults = [];
    searchTrackerExploreResults = [];
    searchTrackerExploreKey = "";
    searchTrackerExploreCursors = null;
    searchTrackerTasteResults = [];
    searchTrackerTasteKey = "";
    searchTrackerRecordCandidates = [];
    searchTrackerSeedItems = [];
    searchSourceSeedResults = [];
    searchFreshSourceSeedResults = [];
    resetSearchGenreSourceFeed();
    searchNovelSourceSeedResults = [];
    searchHardcoverRecords = [];
    searchHardcoverDiscoveryResults = [];
    searchHardcoverScoreResults = new Map();
    searchKitsuNovelScoreResults = new Map();
    searchKitsuNovelTagsByTitleKey = new Map();
    searchKitsuNovelDiscoveryResults = [];
    searchKitsuNovelKey = "";
    searchKitsuNovelCursors = null;
    searchNovelDetailTagsByKey = new Map();
    searchNovelDetailUpdatedAtByKey = new Map();
    failedSearchCoverKeys = new Set();
    searchRecommendationVisibleLimits = new Map();
    searchRecommendationMoreLoadingKeys = new Set();
    searchRecommendationMoreExhaustedKeys = new Set();
    searchRecommendationMorePages = new Map();
    searchRecommendationMoreTriggeredAt = new Map();
    searchRecommendationMoreRequestedWidths = new Map();
    searchRecommendationSectionOrder = new Map();

    searchTrackerScoreLoading = false;
    searchTrackerTrendingLoading = false;
    searchHardcoverDiscoveryLoading = false;
    searchHardcoverScoreLoading = false;
    searchKitsuNovelLoading = false;
    searchSourceSeedLoading = false;
    searchMangaSeedAutofillLoading = false;
    searchNovelSeedAutofillLoading = false;
    searchMangaSeedAutofillKey = "";
    searchMangaSeedAutofillPage = 1;
    searchMangaSeedAutofillExhausted = false;
    searchNovelSeedAutofillKey = "";
    searchNovelSeedAutofillPage = 1;
    searchNovelSeedAutofillExhausted = false;
  }

  function releaseBrowseTransientState() {
    clearHardcoverBackgroundTimer();
    stopSearchAniListTitleMatching();
    kw_abortCtrl?.abort();
    tag_abortLocal?.abort();
    tag_abortSource?.abort();
    src_abortCtrl?.abort();
    discoverAbortCtrl?.abort();
    searchTrackerScoreAbortCtrl?.abort();
    searchSourceSeedAbortCtrl?.abort();

    kw_abortCtrl = null;
    tag_abortLocal = null;
    tag_abortSource = null;
    src_abortCtrl = null;
    discoverAbortCtrl = null;
    searchTrackerScoreAbortCtrl = null;
    searchSourceSeedAbortCtrl = null;

    kw_results = [];
    kw_novelResults = [];
    tag_localResults = [];
    tag_sourceResults = [];
    tag_srcNextPage = new Map();
    src_browseResults = [];
    src_novelBrowseResults = [];
    discoverMangaResults = [];
    discoverNovelResults = [];
    trackerCatalogResults = [];
    searchTrackerScoreResults = [];
    searchTrackerTrendingResults = [];
    searchTrackerExploreResults = [];
    searchTrackerExploreKey = "";
    searchTrackerExploreCursors = null;
    searchTrackerTasteResults = [];
    searchTrackerTasteKey = "";
    searchTrackerRecordCandidates = [];
    searchTrackerSeedItems = [];
    searchSourceSeedResults = [];
    searchFreshSourceSeedResults = [];
    resetSearchGenreSourceFeed();
    searchNovelSourceSeedResults = [];
    searchHardcoverRecords = [];
    searchHardcoverDiscoveryResults = [];
    searchHardcoverScoreResults = new Map();
    searchKitsuNovelScoreResults = new Map();
    searchKitsuNovelTagsByTitleKey = new Map();
    searchKitsuNovelDiscoveryResults = [];
    searchKitsuNovelKey = "";
    searchKitsuNovelCursors = null;
    searchNovelDetailTagsByKey = new Map();
    searchNovelDetailUpdatedAtByKey = new Map();
    failedSearchCoverKeys = new Set();
    searchRecommendationVisibleLimits = new Map();
    searchRecommendationMoreLoadingKeys = new Set();
    searchRecommendationMoreExhaustedKeys = new Set();
    searchRecommendationMorePages = new Map();
    searchRecommendationMoreTriggeredAt = new Map();
    searchRecommendationMoreRequestedWidths = new Map();
    searchRecommendationSectionOrder = new Map();

    discoverLoading = false;
    discoverLoadingMore = false;
    trackerCatalogLoading = false;
    trackerCatalogLoadingMore = false;
    searchTrackerScoreLoading = false;
    searchTrackerTrendingLoading = false;
    searchHardcoverDiscoveryLoading = false;
    searchHardcoverScoreLoading = false;
    searchKitsuNovelLoading = false;
    searchSourceSeedLoading = false;
    searchMangaSeedAutofillLoading = false;
    searchNovelSeedAutofillLoading = false;
    tag_loadingLocal = false;
    tag_loadingMoreLocal = false;
    tag_loadingSourceSearch = false;
    tag_loadingMoreSource = false;
    src_loadingBrowse = false;
  }

  $effect(() => {
    const scopeKey = searchRuntimeScopeKey;
    if (!scopeKey || scopeKey === lastSearchRuntimeScopeKey) return;
    const previousScopeKey = lastSearchRuntimeScopeKey;
    lastSearchRuntimeScopeKey = scopeKey;
    if (!previousScopeKey) return;

    untrack(() => {
      releaseBrowseTransientState();
      setupState = null;
      setupLoading = true;
      allSources = [];
      allNovelSources = [];
      allTrackers = [];
      searchLibraryManga = [];
      searchTrackRecords = [];
      searchTrackRecordsByMangaId = new Map();
      novelLibraryState = null;
      void refreshSetupState();
      void refreshSources();
      void refreshTrackers();
      void refreshSearchProfileLibrary();
      void refreshSearchTrackRecords();
      void refreshSearchHardcoverRecords();
      void loadNovelLibraryState({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }).then((state) => {
        novelLibraryState = state;
      }).catch(() => {});
    });
  });

  function resetContentTypeTransientState() {
    src_abortCtrl?.abort();
    src_activeSource = null;
    src_activeNovelSource = null;
    src_browseQuery = "";
    src_submitted = "";
    src_loadingBrowse = false;
    selectedSource = "";
    discoverSelectedSource = "";
    discoverSelectedTracker = null;
    discoverMangaResults = [];
    discoverNovelResults = [];
    discoverLoadedKey = "";
    discoverError = "";
    discoverCurrentPage = 1;
    discoverHasNextPage = false;
    discoverLoading = false;
    discoverLoadingMore = false;
    catalogSourcePickerOpen = false;
    catalogLanguagePickerOpen = false;
    catalogTrackingPickerOpen = false;
    tag_loadingSourceSearch = false;
    tag_loadingMoreSource = false;
    if (searchSourceSeedLoading) {
      searchSourceSeedAbortCtrl?.abort();
      searchSourceSeedAbortCtrl = null;
      searchSourceSeedLoading = false;
      searchSourceSeedKey = "";
    }
    searchMangaSeedAutofillKey = "";
    searchMangaSeedAutofillPage = 1;
    searchMangaSeedAutofillLoading = false;
    searchMangaSeedAutofillExhausted = false;
    searchNovelSeedAutofillKey = "";
    searchNovelSeedAutofillPage = 1;
    searchNovelSeedAutofillLoading = false;
    searchNovelSeedAutofillExhausted = false;
    searchTrackerTrendingResults = [];
    searchTrackerExploreResults = [];
    searchTrackerExploreKey = "";
    searchTrackerExploreCursors = null;
    searchTrackerTasteResults = [];
    searchTrackerTasteKey = "";
    searchTrackerTrendingLoading = false;
    searchTrackerTrendingKey = "";
    searchTrackerTrendingPage = 2;
  }

  function selectBrowseTab(next: SearchTab) {
    if (store.searchOpen) store.closeSearchPalette(false);
    if (activeBrowseTab === "keyword" && next !== "keyword") {
      releaseSearchRecommendationTransientState();
    }
    activeBrowseTab = next;
    if (next === "keyword") {
      searchQuery = kw_query || kw_submitted;
    } else if (next === "browse") {
      searchQuery = tag_tagFilter;
    } else {
      searchQuery = "";
    }
    if (next === "browse") {
      resetSourceBrowseState();
    }
  }

  function handleSearch(query: string) {
    const normalized = query.trim();
    searchQuery = normalized;

    if (activeBrowseTab === "keyword") {
      kw_query = normalized;
      if (normalized) kwDoSearch(normalized);
      return;
    }

    if (activeBrowseTab === "browse") {
      tag_tagFilter = normalized;
      return;
    }

    searchQuery = normalized;
  }

  function handleTopbarSearchInput(query: string) {
    // The field is the source of truth: a stale copy here would be synced back into kw_query
    // and resurface a cleared search the next time the Search tab is shown.
    searchQuery = query;
    setSearchQuery(query);
    if (activeBrowseTab === "keyword") {
      kw_query = query;
      if (!query.trim()) {
        kw_abortCtrl?.abort();
        pendingPrefill = "";
        kw_submitted = "";
        kw_results = [];
        kw_novelResults = [];
      }
      return;
    }

    if (activeBrowseTab === "browse") {
      tag_tagFilter = query;
    }
  }

  function handleBrowseSearchFocus() {
    if (store.isSearchFocusRestoreInProgress) return;
    engageSearch();
  }

  function openBrowseSearchPalette(query: string) {
    if (activeBrowseTab !== "keyword" || !query.trim()) return;
    openSearchPalette("browse", query, {
      browseContentType: activeContentType,
      browseSurface: "keyword",
    });
  }

  function handleBrowseSearchBlur() {
    disengageSearch();
  }

  $effect(() => {
    if (store.searchContext === "browse" && searchQuery !== store.searchQuery) {
      searchQuery = store.searchQuery;
      handleTopbarSearchInput(store.searchQuery);
    }
  });

  $effect(() => {
    if (activeBrowseTab === "browse" && (src_activeSource || src_activeNovelSource)) {
      resetSourceBrowseState();
    }
  });

  function loadMore() {
    if (activeBrowseTab === "browse") {
      if (!tag_hasActiveTags && discoverFocusedTracker) {
        void loadTrackerCatalogMore();
        return;
      }
      if (tag_hasActiveTags && tag_sourceHasMore) {
        void tagLoadMoreSource();
        return;
      }
      if (tag_hasActiveTags && tag_localHasNext) {
        void tagLoadMoreLocal();
        return;
      }
      if (!tag_hasActiveTags && !discoverFocusedTracker && discoverHasNextPage && !discoverLoadingMore && !discoverLoading) {
        void loadDiscoverMore();
      }
    }
  }

  function handleCatalogGridScroll(event: Event) {
    const target = event.currentTarget as HTMLElement;
    if (target.scrollHeight - target.scrollTop - target.clientHeight < 420) {
      loadMore();
    }
  }

  $effect(() => {
    if (store.searchTabHint) {
      activeBrowseTab = store.searchTabHint === "sources" ? "source" : store.searchTabHint;
      setSearchTabHint(null);
    }
    if (store.searchBrowseHint) {
      browseTab = store.searchBrowseHint === "tags" ? "tag" : "featured";
      catalogFeed = "all";
      if (store.searchBrowseHint === "tags") catalogGenresOpen = true;
      setSearchBrowseHint(null);
    }
    if (store.searchSourcesPaneHint) setSearchSourcesPaneHint(null);
  });

  $effect(() => {
    const hintedGenre = store.genreFilter?.trim() ?? "";
    if (!hintedGenre || hintedGenre === consumedGenreHint) return;
    if (!tag_activeTags.includes(hintedGenre)) {
      tag_srcNextPage = new Map();
      tag_sourceResults = [];
      tag_activeTags = [hintedGenre];
    }
    activeBrowseTab = "browse";
    browseTab = "tag";
    catalogFeed = "all";
    catalogGenresOpen = true;
    consumedGenreHint = hintedGenre;
  });

  $effect(() => {
    if (store.searchPrefill) {
      const prefill = store.searchPrefill;
      const nextContentType = store.searchBrowseContentType;
      untrack(() => {
        contentTypeChosen = true;
        if (activeContentType !== nextContentType) {
          activeContentType = nextContentType;
          resetContentTypeTransientState();
        }
        searchQuery = prefill;
        pendingPrefill = prefill;
        activeBrowseTab = "keyword";
        setSearchPrefill("");
        void tick().then(() => {
          browseSearchInput?.focus({ preventScroll: true });
          disengageSearch();
        });
      });
    }
  });

  async function refreshSources() {
    loadingSources = true;
    try {
      const [mangaSources, novelSources] = await Promise.allSettled([
        gql<{ sources: { nodes: Source[] } }>(GET_SOURCES),
        loadTrustedInstalledNovelSources({
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        }),
      ]);
      if (mangaSources.status === "fulfilled") {
        allSources = mangaSources.value.sources.nodes.filter((src: Source) => src.id !== "0");
      } else {
        if (!isSuwayomiSchemaInitializingError(mangaSources.reason)) {
          console.warn("Could not refresh manga sources for Browse.", mangaSources.reason);
        }
        allSources = [];
      }
      if (novelSources.status === "fulfilled") {
        allNovelSources = novelSources.value;
      } else {
        console.warn("Could not refresh novel sources for Browse.", novelSources.reason);
        allNovelSources = [];
      }
      // A setup with novel plugins and no comic source opens on Novels instead of an empty Comics tab.
      if (
        !sourcesRefreshCompleted
        && !contentTypeChosen
        && activeContentType === "manga"
        && mangaSources.status === "fulfilled"
        && allSources.length === 0
        && allNovelSources.some((source) => source.enabled)
      ) {
        selectContentType("novels");
      }
    } catch (error) {
      console.error(error);
    } finally {
      loadingSources = false;
      sourcesRefreshCompleted = true;
    }
  }

  async function refreshTrackers() {
    loadingTrackers = true;
    try {
      const d = await gql<{ trackers: { nodes: BrowseTrackerEntry[] } }>(GET_TRACKERS);
      allTrackers = d.trackers.nodes ?? [];
    } catch (error) {
      if (!isSuwayomiSchemaInitializingError(error)) console.error(error);
      allTrackers = [];
    } finally {
      loadingTrackers = false;
    }
  }

  async function refreshSearchProfileLibrary() {
    const scope = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };
    const persistedSnapshot = loadLibrarySnapshot(scope);
    const snapshot = persistedSnapshot?.mangas ?? [];
    if (snapshot.length > 0) {
      searchLibraryManga = snapshot;
    } else {
      searchLibraryManga = [];
    }

    try {
      const data = await gql<{ mangas?: { nodes?: Manga[] } }>(GET_LIBRARY_SEARCH_SNAPSHOT);
      const previousChapterCountById = new Map(snapshot.map((manga) => [manga.id, manga.chapterCount]));
      searchLibraryManga = (data.mangas?.nodes ?? []).map((manga) => ({
        ...manga,
        chapterCount: manga.chapters?.totalCount ?? manga.chapterCount ?? previousChapterCountById.get(manga.id) ?? 0,
      }));
      store.setLibraryMangaSnapshot(searchLibraryManga);
    } catch (error) {
      if (!isSuwayomiSchemaInitializingError(error)) console.error(error);
      searchLibraryManga = snapshot;
    }
  }

  async function refreshSearchTrackRecords() {
    searchTrackRecordsLoading = true;
    try {
      const data = await gql<{
        trackers: {
          nodes: Array<BrowseTrackerEntry & {
            trackRecords?: { nodes: Array<TrackRecord & { manga?: Manga | null }> };
          }>;
        };
      }>(GET_ALL_TRACKER_RECORDS);
      const aniListProfiles = await resolveSearchAniListProfiles(data.trackers.nodes ?? []);
      const comicOrigins = new Map<string, ComicContentType>();
      for (const [key, profile] of aniListProfiles) {
        const type = comicTypeFromCountry(profile.country);
        if (type) comicOrigins.set(key, type);
      }

      const byMangaId = new Map<number, TrackRecord[]>();
      const candidateByMangaId = new Map<number, RecommendationCandidate>();
      const allRecords: TrackRecord[] = [];
      const trackerSeeds: Array<TasteProfileSeedItem & { libraryMangaId?: number }> = [];
      for (const tracker of data.trackers.nodes ?? []) {
        for (const record of tracker.trackRecords?.nodes ?? []) {
          const normalizedRecord: TrackRecord = {
            ...record,
            trackerId: record.trackerId ?? tracker.id,
            remoteId: record.remoteId ?? "",
            score: Number.isFinite(record.score) ? record.score : 0,
            displayScore: record.displayScore ?? "",
            startDate: record.startDate ?? null,
            finishDate: record.finishDate ?? null,
          };
          allRecords.push(normalizedRecord);
          trackerSeeds.push({
            ...trackRecordToTasteProfileSeed(normalizedRecord, record.manga ?? null, tracker, comicOrigins, aniListProfiles),
            libraryMangaId: record.manga?.inLibrary ? record.manga.id : undefined,
          });

          const mangaId = record.manga?.id;
          if (typeof mangaId !== "number") continue;
          const next = byMangaId.get(mangaId) ?? [];
          next.push(normalizedRecord);
          byMangaId.set(mangaId, next);

          const manga = record.manga;
          if (manga && !manga.inLibrary) {
            candidateByMangaId.set(mangaId, trackerRecordToRecommendationCandidate(normalizedRecord, manga, tracker, comicOrigins, aniListProfiles));
          }
        }
      }
      searchComicOrigins = comicOrigins;
      searchAniListProfiles = aniListProfiles;
      searchTrackRecordsLoaded = true;
      searchTrackRecordsByMangaId = byMangaId;
      searchTrackRecords = allRecords;
      searchTrackerSeedItems = trackerSeeds;
      searchTrackerRecordCandidates = [...candidateByMangaId.values()];
    } catch (error) {
      console.error(error);
      searchComicOrigins = new Map();
      searchAniListProfiles = new Map();
      searchTrackRecordsByMangaId = new Map();
      searchTrackRecords = [];
      searchTrackerSeedItems = [];
      searchTrackerRecordCandidates = [];
    } finally {
      searchTrackRecordsLoading = false;
    }
  }

  /**
   * AniList profiles of the tracked works: the country of origin (sources and tags alone call most
   * aggregator manhwa "manga"), the standard genres (many sources list none) and every title the
   * work goes by. A tracked work is the one the user picked, so its profile is certain: AniList
   * entries by their id, MyAnimeList entries by the AniList entry linked to them. Cached ids resolve
   * instantly; new ones get a short budget so the rows are never held back for long.
   */
  async function resolveSearchAniListProfiles(
    trackers: Array<BrowseTrackerEntry & { trackRecords?: { nodes: TrackRecord[] } }>,
  ): Promise<Map<string, AniListMediaProfile>> {
    const entries: Array<{ key: string; id: number; kind: "anilist" | "mal" }> = [];
    for (const tracker of trackers) {
      const kind = trackerProviderKind(tracker);
      if (kind === "generic") continue;
      for (const record of tracker.trackRecords?.nodes ?? []) {
        const id = Number(record.remoteId);
        if (!Number.isInteger(id) || id <= 0) continue;
        entries.push({ key: comicOriginKey(record.trackerId ?? tracker.id, record.remoteId), id, kind });
      }
    }
    const profiles = new Map<string, AniListMediaProfile>();
    if (entries.length === 0) return profiles;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);
    const idsOf = (kind: "anilist" | "mal") => entries.filter((entry) => entry.kind === kind).map((entry) => entry.id);
    try {
      const [byAniListId, byMalId] = await Promise.all([
        fetchAniListMediaProfiles(idsOf("anilist"), { signal: controller.signal }),
        fetchAniListMediaProfilesByMalId(idsOf("mal"), { signal: controller.signal }),
      ]);
      for (const entry of entries) {
        const profile = (entry.kind === "anilist" ? byAniListId : byMalId).get(entry.id);
        if (profile) profiles.set(entry.key, profile);
      }
    } finally {
      clearTimeout(timeout);
    }
    return profiles;
  }

  function searchTrackerIdsOfKind(kind: "anilist" | "mal") {
    return new Set(allTrackers.filter((tracker) => trackerProviderKind(tracker) === kind).map((tracker) => tracker.id));
  }

  // Library works with no AniList entry, the ones with fewest genres first: they gain the most.
  function searchAniListTitleMatchEntries() {
    const aniListTrackerIds = searchTrackerIdsOfKind("anilist");
    return searchLibraryManga
      .filter((manga) => manga.title?.trim()
        && !(searchTrackRecordsByMangaId.get(manga.id) ?? []).some((record) => aniListTrackerIds.has(record.trackerId)))
      .map((manga) => ({
        key: String(manga.id),
        title: manga.title,
        genres: (manga.genre ?? []).filter((genre) => genre.trim()).length,
      }))
      .sort((a, b) => a.genres - b.genres)
      .map(({ key, title }) => ({ key, title }));
  }

  function stopSearchAniListTitleMatching() {
    searchTitleMatchLoadedKey = "";
  }

  /**
   * Matches found so far (on AniList or a fallback provider) apply at once. Unknown titles are looked
   * up by the app-wide background lookup and shape the rows on the next visit instead of reshuffling
   * the ones on screen; a visit asks again the providers that stopped answering.
   */
  function refreshSearchAniListTitleMatches(entries: Array<{ key: string; title: string }>) {
    const known = cachedLibraryTitleMatches(entries);
    searchAniListTitleMatches = new Map([...known].map(([key, profile]) => [Number(key), profile]));
    // A sync still bringing works here would leave some out; the lookup starts once it has everything.
    if (!libraryLookupsWaitForSync()) resumeLibraryAniListLookup();
  }

  async function refreshSearchHardcoverRecords() {
    const scopeInput = hardcoverScopeInput();
    const scopeKey = `${scopeInput.profileId ?? ""}:${scopeInput.serverUrl ?? ""}`;
    if (scopeKey !== searchHardcoverRecordsRefreshScopeKey) {
      searchHardcoverRecordsRefreshScopeKey = scopeKey;
      searchHardcoverRecordsRefreshFailedAt = 0;
      searchHardcoverOnline = false;
    }
    let state;
    try {
      state = loadHardcoverState(scopeInput);
    } catch (error) {
      console.warn("Could not read Hardcover cache for search recommendations.", error);
      searchHardcoverRecords = [];
      return;
    }
    if (!state.auth.connected) {
      searchHardcoverRecords = state.records;
      searchHardcoverOnline = false;
      return;
    }
    if (hardcoverAutoCooldownRemainingMs() > 0) {
      searchHardcoverRecords = state.records;
      searchHardcoverOnline = false;
      return;
    }
    if (searchHardcoverRecordsRefreshInFlight) return;
    if (searchHardcoverRecordsRefreshFailedAt > 0 && Date.now() - searchHardcoverRecordsRefreshFailedAt < HARDCOVER_RECORD_REFRESH_COOLDOWN_MS) {
      searchHardcoverRecords = state.records;
      return;
    }

    try {
      searchHardcoverRecordsRefreshInFlight = true;
      searchHardcoverRecords = await getHardcoverUserBooks(scopeInput);
      searchHardcoverRecordsRefreshFailedAt = 0;
      searchHardcoverOnline = true;
    } catch (error) {
      console.warn("Could not refresh Hardcover user books; using cached novel tracking.", error);
      searchHardcoverRecordsRefreshFailedAt = Date.now();
      pauseHardcoverBackgroundEnrichment(error);
      searchHardcoverRecords = state.records;
    } finally {
      searchHardcoverRecordsRefreshInFlight = false;
    }
  }

  $effect(() => {
    store.contentSetupVersion;
    store.runtimeResolvedLocalProfileId;
    store.runtimeServerUrl;
    untrack(() => {
      refreshSetupState();
      refreshSources();
      refreshTrackers();
      refreshSearchProfileLibrary();
      refreshSearchTrackRecords();
      refreshSearchHardcoverRecords();
      loadNovelLibraryState({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }).then((state) => {
        novelLibraryState = state;
      }).catch(() => {});
    });
  });

  const availableLangs   = $derived(Array.from(new Set<string>(allSources.map((s) => s.lang))).sort());
  const hasMultipleLangs = $derived(availableLangs.length > 1);

  let kw_query        = $state("");
  let kw_submitted    = $state("");
  let kw_results:     SourceResult[] = $state([]);
  let kw_novelResults: NovelSourceResult[] = $state([]);
  let kw_selectedLangs: Set<string>  = $state(new Set());
  let kw_abortCtrl:   AbortController | null  = null;

  $effect(() => {
    if (allSources.length) {
      const available = new Set(allSources.map((s) => s.lang));
      kw_selectedLangs = available.has(preferredLang)
        ? new Set([preferredLang])
        : new Set(availableLangs.slice(0, 1));
    }
  });

  $effect(() => {
    if (sourcesRefreshCompleted && !loadingSources && pendingPrefill && !kw_submitted) {
      const q = pendingPrefill;
      pendingPrefill = "";
      kw_query = q;
      kwDoSearch(q);
    }
  });

  function kwGetVisibleSources(): Source[] {
    let filtered = allSources;
    if (kw_selectedLangs.size > 0)
      filtered = filtered.filter((s) => kw_selectedLangs.has(s.lang));
    if (!store.settings.showNsfw)
      filtered = filtered.filter((s) => !shouldHideSource(s, store.settings));
    return filtered;
  }

  function kwGetVisibleNovelSources(): InstalledNovelSourceDescriptor[] {
    let filtered = allNovelSources.filter((source) => source.enabled);
    const hasSelectedNovelLang = filtered.some((source) => kw_selectedLangs.has(source.lang));
    if (kw_selectedLangs.size > 0 && hasSelectedNovelLang) {
      filtered = filtered.filter((source) => kw_selectedLangs.has(source.lang));
    }
    return filtered;
  }

  async function kwDoSearch(q: string) {
    if (setupState?.kind && setupState.kind !== "ready") return;
    const trimmed = q.trim();
    if (!trimmed) return;
    if (activeContentType === "novels") {
      await kwDoNovelSearch(trimmed);
      return;
    }
    const visible = kwGetVisibleSources();
    kw_abortCtrl?.abort();
    const ctrl = new AbortController();
    kw_abortCtrl = ctrl;
    kw_submitted = trimmed;
    kw_novelResults = [];
    kw_results = visible.map((src) => ({ source: src, mangas: [], loading: true, error: null }));
    if (!visible.length) return;
    await runConcurrent(visible, async (src) => {
      if (ctrl.signal.aborted) return;
      try {
        const mangas = await fetchSourceMangaSearchWithFallback({
          sourceId: src.id,
          query: trimmed,
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        const visibleMangas = withMangaSourceMetadata(
          mangas.filter((m) => !shouldHideNsfw(m, store.settings)),
          src,
        );
        kw_results = kw_results.map((r) =>
          r.source.id === src.id ? { ...r, mangas: visibleMangas, loading: false } : r,
        );
      } catch (e: any) {
        if (ctrl.signal.aborted || e?.name === "AbortError") return;
        kw_results = kw_results.map((r) =>
          r.source.id === src.id ? { ...r, loading: false, error: e.message ?? translate("outcomes_failed") } : r,
        );
      }
    }, ctrl.signal);
  }

  async function kwDoNovelSearch(trimmed: string) {
    const visible = kwGetVisibleNovelSources();
    kw_abortCtrl?.abort();
    const ctrl = new AbortController();
    kw_abortCtrl = ctrl;
    kw_submitted = trimmed;
    kw_results = [];
    if (!visible.length) {
      kw_novelResults = [];
      return;
    }
    kw_novelResults = visible.map((source) => ({ source, novels: [], loading: true, error: null }));
    await runConcurrent(visible, async (source) => {
      if (ctrl.signal.aborted) return;
      try {
        // Some plugins repeat a path (e.g. a login link), which would break the keyed card list.
        const novels = dedupeNovelSourceResults(await searchInstalledNovelSource({
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        }, source.pluginId, trimmed, 1));
        if (ctrl.signal.aborted) return;
        kw_novelResults = kw_novelResults.map((result) =>
          result.source.pluginId === source.pluginId ? { ...result, novels, loading: false } : result,
        );
      } catch (error: any) {
        if (ctrl.signal.aborted || error?.name === "AbortError") return;
        kw_novelResults = kw_novelResults.map((result) =>
          result.source.pluginId === source.pluginId ? { ...result, loading: false, error: sourceBrowseErrorBody(error, "novels") } : result,
        );
      }
    }, ctrl.signal);
  }

  const kw_hasResults   = $derived(kw_results.some((r) => r.mangas.some(shouldShowCatalogManga)));
  const kw_hasNovelResults = $derived(kw_novelResults.some((r) => r.novels.length > 0));
  const kw_allDone      = $derived(
    activeContentType === "novels"
      ? kw_novelResults.length > 0 && kw_novelResults.every((r) => !r.loading)
      : kw_results.length > 0 && kw_results.every((r) => !r.loading),
  );
  const kw_visibleMangaSourceCount = $derived(kwGetVisibleSources().length);
  const kw_visibleNovelSourceCount = $derived(kwGetVisibleNovelSources().length);
  const kw_contentVisibleSources = $derived(allSources.filter((source) => !shouldHideSource(source, store.settings)));

  function keepKeywordCardVisible(row: HTMLElement, item: HTMLElement) {
    const rowRect = row.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.left < rowRect.left) {
      row.scrollLeft -= rowRect.left - itemRect.left;
    } else if (itemRect.right > rowRect.right) {
      row.scrollLeft += itemRect.right - rowRect.right;
    }
  }

  function handleKeywordResultKeydown(event: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    const current = event.currentTarget;
    if (!(current instanceof HTMLButtonElement)) return;
    const currentRow = current.closest<HTMLElement>("[data-keyword-source-row]");
    if (!currentRow) return;
    const rows = [...document.querySelectorAll<HTMLElement>("[data-keyword-source-row]")]
      .filter((row) => row.querySelector(".n-library-card:not(:disabled)"));
    const rowIndex = rows.indexOf(currentRow);
    const currentItems = [...currentRow.querySelectorAll<HTMLButtonElement>(".n-library-card:not(:disabled)")];
    const itemIndex = currentItems.indexOf(current);
    let targetRow = currentRow;
    let targetIndex = itemIndex;

    if (event.key === "ArrowLeft") targetIndex = Math.max(0, itemIndex - 1);
    if (event.key === "ArrowRight") targetIndex = Math.min(currentItems.length - 1, itemIndex + 1);
    if (event.key === "ArrowUp") targetRow = rows[Math.max(0, rowIndex - 1)] ?? currentRow;
    if (event.key === "ArrowDown") targetRow = rows[Math.min(rows.length - 1, rowIndex + 1)] ?? currentRow;

    const targetItems = [...targetRow.querySelectorAll<HTMLButtonElement>(".n-library-card:not(:disabled)")];
    const target = targetItems[Math.min(Math.max(targetIndex, 0), targetItems.length - 1)];
    if (!target || target === current) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    keepKeywordCardVisible(targetRow, target);
  }

  function openKeywordMangaResult(manga: Manga) {
    if (store.activeManga?.id === manga.id) return;
    kw_abortCtrl?.abort();
    openMangaDetail(manga);
  }

  let tag_activeTags:       string[] = $state([]);
  let tag_excludedTags:     string[] = $state([]);
  let tag_tagMode:          TagMode  = $state("AND");
  let tag_tagFilter                  = $state("");

  let tag_localResults:     Manga[]  = $state([]);
  let tag_totalCount                 = $state(0);
  let tag_loadingLocal               = $state(false);
  let tag_loadingMoreLocal           = $state(false);
  let tag_localOffset                = $state(0);
  let tag_localHasNext               = $state(false);
  let tag_abortLocal:       AbortController | null = null;

  let tag_searchSources              = $state(false);
  let tag_sourceResults:    Manga[]  = $state([]);
  let tag_loadingSourceSearch        = $state(false);
  let tag_loadingMoreSource          = $state(false);
  let tag_srcNextPage: Map<string, number> = $state(new Map());
  let tag_abortSource: AbortController | null = null;

  const tag_filteredGenres = $derived.by(() => {
    const q = tag_tagFilter.trim().toLowerCase();
    const blockedTags = store.settings.filterBlockedTags ? (store.settings.nsfwFilteredTags ?? []) : [];
    const genres = (includeNsfwSources ? [...COMMON_GENRES, ...ADULT_GENRES] : COMMON_GENRES)
      .filter((genre) => !genreMatchesBlockedTag(genre, blockedTags));
    return q ? genres.filter((g) => g.toLowerCase().includes(q)) : genres;
  });

  function toggleGenre(genre: string) {
    tagToggleTag(genre);
  }

  const tag_hasActiveTags = $derived(tag_activeTags.length > 0 || tag_excludedTags.length > 0);
  const tag_localIds      = $derived(new Set(tag_localResults.map((m) => m.id)));
  const tag_mergedResults = $derived(dedupeMangaByTitle(dedupeMangaById(
    tag_searchSources
      ? [...tag_localResults, ...tag_sourceResults.filter((m) => !tag_localIds.has(m.id))]
      : tag_localResults
  ), store.settings.mangaLinks).filter((manga) => {
    const genres = (manga.genre ?? []).map((genre) => genre.trim().toLowerCase());
    return !tag_excludedTags.some((excluded) => genres.includes(excluded.trim().toLowerCase()));
  }));
  const tag_totalVisible  = $derived(tag_mergedResults.length);
  const tag_sourceHasMore = $derived(tag_searchSources && [...tag_srcNextPage.values()].some((p) => p > 0));

  const searchFallbackCandidates: RecommendationCandidate[] = [
    makeFallbackCandidate("A Returner's Magic Should Be Special", ["Action", "Fantasy", "Regression"], "manga", "https://lh3.googleusercontent.com/aida-public/AB6AXuDYXs83Kw7tM_YZ4Z7DQ1wI_8yfsRvwNQZbkp9vBgnG20lmsGqRSDw4Rfpg_uSkIdNdMBEwxRsSpEcq-_o-xwd9QmPiTIPIcwUbO7k9yfwTKB7tJ1iE0_0gZa5wJLQcPuivhj9_1yaWk2uwzQsN4ew7vVwMjdAAFD27231M40yv_8pL-t3z_24BYoYUWNyl0eSNHSECipCGDUEvMS00OZg9iLXQZkAYb3bKjuyONj3oFbJLJr3k7awUPIvF6rqsWDGP-EM10Ej9VU4", 0.87, 0.72),
    makeFallbackCandidate("The Beginning After the End", ["Action", "Fantasy", "Reincarnation"], "manhwa", "https://lh3.googleusercontent.com/aida-public/AB6AXuBkieSfCi7cZtbEQoZ3OCmtxNtWmbg-fla9hAK2lmx24CveX9qgthQox0F5Us_3l9ftd8-6JdCp0ragSXMDp-zT3jxMy_XbCFjEfw1eZ46oMYf3wR-z3-Qo8rQ0T1G-YmRb-npZLso-zptml2SBoIVLbtjE0ICuQFFygS-GIXxctUKPexMcUs2qBlaET7N_BUe2AtSxYmzLJ_cUvgzaRL6D03kKYkIC7Nb891T0YC_5HAkI32ObGD-HV-hX7bCRdpBv16D5oJ0MWWQ", 0.85, 0.8),
    makeFallbackCandidate("Solo Leveling", ["Action", "Dungeon", "Progression"], "manhwa", "https://lh3.googleusercontent.com/aida-public/AB6AXuCotnl4-ZqJJO75AQby_NTbNPiKXUVmDK-DnXHYAJ-WMm3fsCoSkB4b0yhFFRGsgbhWRpTmfy1UZLBnFusEyNycpgNKlZrNd0z4SA--HxVFDxAQDpScbWvAJPVPMsjnKHg4bklQu1ZN0iHKlZn8jNivMNwS3b1I8adXcuMsouAvISfiFYVEjBesnBmw7XYrKg0tJTcwDw4_u_6BZvE14-HMFP9pDJgigpXR2eKdNOOZoB-upkFNweeqaWY4th6aQsNDKO-IhAnNmyA", 0.83, 0.92),
    makeFallbackCandidate("Omniscient Reader's Viewpoint", ["Action", "Mystery", "Regression"], "manhwa", "https://lh3.googleusercontent.com/aida-public/AB6AXuCAdKiWKcUA0CqpT0OZxS_L0Hc-C3NrtJcziaZqPIDPn79qXLbmIy3SrdEbK2qAoi8Y3Bh3fXSzKVKZeNxDZ2n-a8UjSmisLbsQ5mWPrtl260ZtO0c_4TA1bc-sW70kyRiubYBvBeH8OIjbthrJOZKiuDJg0_Rg9S3C9ss0tS53hSompLHWoOGLqsrcjh4IplGmK6JWSitOyy9yudB-e0g7DxAT5nbxOeBb2K8u9ZiIYrdNJQW4T3Q0uz4DvzWBrZS8EimPvzc287Y", 0.86, 0.86),
    makeFallbackCandidate("Return of the Mount Hua Sect", ["Action", "Martial Arts", "Regression"], "manhwa", "https://lh3.googleusercontent.com/aida-public/AB6AXuCVcnwyahABwgNKK5aVNk54Hn8Pwjc8Z-xosURylm0UU9oqVEYEJ7_lS7K27KpEB2OrsQEIzD-01UuqYGphUEsRTwDJJMHzg5psdto5vRcMjt_oSJZNGxAGtgZpmmHRfVTPnRpuSJuOrmW_EyYCdF6R5Gf_vZpM4cdNIq784Sj-FQD4xLbW5A_9MEKlaLwcj3PkJ9TMYaMRgEsiihQigG9IaLY04aHa_YWzqdeVbEj5CqZLfXeI8PUSG9Jpr_XdchcT4b-8PZ-j7yI", 0.84, 0.76),
    makeFallbackCandidate("Frieren Beyond Journey's End", ["Fantasy", "Adventure", "Slice of Life"], "manga", "https://lh3.googleusercontent.com/aida-public/AB6AXuC_-T33cnj7eyf6Y0_ufVew7JJp1EtRSD5qL7dfG-8srrSuFGjZBVBiedoDFjVMmqLEqZqcovzkuuLycKuATwqfUTuPqr4rDrNk1_A-fMNpPAaRo9dfgpanzrUqOl1di6zjL55IlwqFBZpvU7-FFYxRrjNXud_re0E1eUU-PaquIqk4Nbt2UDGGJmoMXLPjGeRAPOPrJN44pJk5RtGaFdRCqMzWKIK_q5Eki1IDbwTKdntT9J0t42UaOuhJmG8EZa-Hu-OcsVaBelU", 0.81, 0.36),
    makeFallbackCandidate("Vagabond", ["Historical", "Martial Arts", "Seinen"], "manga", "https://lh3.googleusercontent.com/aida-public/AB6AXuCNzuwHTnUkbUR3TGIgHNyRDX1XOOuGWu7sPNbEYYfkc8hN0VSeR5jsQgf_uIzS_1KvMwGN1LbTKIS-CMoyqguU8oapUsKGL8Zk2h5TnlmhalLfCt7GNlg_EPEwGuKOeZuxfk_y2Mh8dflZJ9-k_QdFT9I-K41-u5BsI3TkBEB5xy_t9IcSzMUOuH25q7HQRb9n-p1j6qH4FUrmg8txZ0UCRew3BcyIi6J2R72WlPWaOGzvWQ9eG9O9m3lbNF0jCXq1Z5ftLQ50F8s", 0.9, 0.22),
    makeFallbackCandidate("Monster", ["Mystery", "Psychological", "Seinen"], "manga", "https://lh3.googleusercontent.com/aida-public/AB6AXuDvlXvAPmD_YsRB6QKgR663fq2mYeW4x1Xz5NXZ6vzyEwzPj_fDr4_5dr5mMyp3VdiWwcIw1pkgBacP-YrGP_9uR0B6WpRq2FLrNDIjquEh-8ZkygP5h1BsvV58OjvjipXn9OFI4P9R5pCQggoFWusahHTvxvY64yo4S2ympvS0XMDkB7eTaZ9gy5tbDx5M41Q20YVbF7y8E2FBDpViJhp4citSkj9YU8Wpa70-m20hPiij5UxrwJ5w4YU0wHGxAqNg51lx3qjZnX8", 0.88, 0.2),
    makeFallbackCandidate("Lord of the Mysteries", ["Mystery", "Fantasy", "Progression"], "novel", "https://lh3.googleusercontent.com/aida-public/AB6AXuChEAKCeRq0CvkaGb6xFlIJ0cip1D9s1jB-TbS_93qUxxjolXUXjNAxop8XMZ_J3Vv_vWlsP-EZYqvU0dgFNoMBt-VponmxURMsId7QxosU8MePUlbFZJixA_SXdaB4ocYgC4yBVJG9UZI4cCrpRxrv816AeILt8VpIXeJ9HjOS8_WTjufDUMvVdwfDeERSR3Scqxv-4lo8lnzJ9XQKJfrmCJCU47ibBzvUiFlszCsqOSLntwMTdAYHUCpEBzzwYdPqtIcfXPVCgLA", 0.86, 0.55),
  ];

  const searchFallbackSeeds = searchFallbackCandidates.map((candidate, index) => ({
    id: `seed:${candidate.id}`,
    title: candidate.title,
    tags: candidate.tags,
    contentType: candidate.contentType,
    sourceId: candidate.providers[0]?.providerId ?? "mockup",
    userRating: index < 5 ? 8.5 : null,
    userRatingMax: 10,
    implicitWeight: index < 5 ? 0.8 : 0.35,
    status: index < 5 ? "reading" as const : "completed" as const,
  }));

  const searchSourceMangaPool = $derived.by(() => {
    const visible = (manga: Manga) => searchIncludeLibrary || !manga.inLibrary;
    const seeds = balanceMangaBySource(
      dedupeMangaByTitle(
        dedupeMangaById([
          ...searchSourceSeedResults,
          ...searchFreshSourceSeedResults,
        ]).filter(visible),
        store.settings.mangaLinks,
      ),
    );
    if (searchGenreSourceResults.length === 0) return seeds;
    // Searched by genre: their own share per source, so full popular pages do not push them out.
    // The scroll's latest pages come last, so the feed's own cap is the only one.
    const byGenre = balanceMangaBySource(searchGenreSourceResults.filter(visible), SEARCH_GENRE_SOURCE_RESULT_CAP);
    return dedupeMangaByTitle(
      dedupeMangaById([...seeds, ...byGenre]).map((manga) => {
        const genres = searchGenreSourceTags.get(manga.id);
        if (!genres) return manga;
        const known = manga.genre ?? [];
        return { ...manga, genre: [...known, ...genres.filter((genre) => !known.includes(genre))] };
      }),
      store.settings.mangaLinks,
    );
  });

  const searchFreshSourceMangaCandidates = $derived.by(() =>
    searchFreshSourceSeedResults
      .filter((manga) => searchIncludeLibrary || !manga.inLibrary)
      .map((manga, index) => {
        const candidate = mangaToRecommendationCandidate(manga, { nowMs: searchSourceSeedFetchedAt ?? undefined });
        const rankRatio = searchFreshSourceSeedResults.length <= 1
          ? 1
          : 1 - ((index / (searchFreshSourceSeedResults.length - 1)) * 0.8);
        return {
          ...candidate,
          updatedAtMs: null,
          providers: candidate.providers.map((provider) => provider.kind === "source"
            ? {
                ...provider,
                recency: {
                  value: Math.max(0.2, rankRatio),
                  confidence: 0.84,
                  method: "source-latest-feed-rank",
                  sourceValue: String(index + 1),
                },
              }
            : provider),
        };
      }),
  );

  const searchNovelSourceById = $derived.by(() =>
    new Map(allNovelSources.map((source) => [source.pluginId, source])),
  );

  const searchNovelSourcePool = $derived.by(() => {
    // Some plugins read a site's sign-in and menu links as works; those come without a cover.
    const seeds = balanceNovelSourceResults(dedupeNovelSourceResults([
      ...searchNovelSourceSeedResults,
    ]).filter((result) => result.coverUrl));
    if (searchNovelGenreSourceResults.length === 0) return seeds;
    // Listed by genre: their own share per source, so full popular pages do not push them out.
    // The scroll's latest pages come last, so the feed's own cap is the only one.
    return dedupeNovelSourceResults([...seeds, ...balanceNovelSourceResults(searchNovelGenreSourceResults, SEARCH_GENRE_SOURCE_RESULT_CAP)]);
  });

  const searchHardcoverProviderByTitleKey = $derived.by(() => {
    const providers = new Map<string, RecommendationProviderSignal>();
    for (const record of searchHardcoverRecords) {
      const candidate = hardcoverRecordToRecommendationCandidate(record);
      const provider = candidate.providers.find((entry) => entry.providerId === "hardcover");
      if (provider) providers.set(recommendationTitleKey(record.title, "novel"), provider);
    }
    for (const [key, provider] of searchHardcoverScoreResults) {
      providers.set(key, provider);
    }
    return providers;
  });

  const searchNovelSourceCandidates = $derived.by(() =>
    searchNovelSourcePool.map((result) => {
      const candidate = novelSourceResultToRecommendationCandidate(result, searchNovelSourceById.get(result.sourceId));
      const titleKey = recommendationTitleKey(result.title, "novel");
      // A work found by its Kitsu title is that Kitsu entry; a rating found by the source's title may not be.
      const kitsuLink = searchNovelKitsuSourceLinks.get(titleKey);
      const trackerProviders = [searchHardcoverProviderByTitleKey.get(titleKey), kitsuLink?.provider ?? searchKitsuNovelScoreResults.get(titleKey)]
        .filter((provider): provider is RecommendationProviderSignal => Boolean(provider));
      const detailTags = [
        ...(searchNovelDetailTagsByKey.get(novelSourceResultKey(result)) ?? []),
        ...(kitsuLink?.tags ?? searchKitsuNovelTagsByTitleKey.get(titleKey) ?? []),
        ...(searchNovelGenreSourceTags.get(novelSourceResultKey(result)) ?? []),
      ];
      const detailUpdatedAtMs = searchNovelDetailUpdatedAtByKey.get(novelSourceResultKey(result));
      return {
        ...candidate,
        tags: mergeRecommendationTags(candidate.tags, detailTags),
        updatedAtMs: detailUpdatedAtMs ?? candidate.updatedAtMs,
        providers: [...candidate.providers, ...trackerProviders],
        inLibrary: novelLibraryState ? isNovelInLibrary(novelLibraryState, createNovelLibraryId(result.sourceId, result.path)) : false,
      };
    }),
  );

  const searchHardcoverCandidateResults = $derived.by(() =>
    searchHardcoverRecords.map(hardcoverRecordToRecommendationCandidate),
  );

  const searchBookProgressById = $derived.by(() =>
    new Map((store.bookProgress ?? []).map((progress) => [progress.bookId, progress])),
  );

  // Every novel the user tracks, from each native novel tracker; re-read whenever a tracker's state
  // changes, so a work tracked from its page counts at once.
  let trackingProviderVersion = $state(0);
  $effect(() => {
    const handleTrackingProviderStateChanged = () => {
      trackingProviderVersion += 1;
    };
    for (const eventName of TRACKING_PROVIDER_STATE_EVENTS) {
      window.addEventListener(eventName, handleTrackingProviderStateChanged);
    }
    return () => {
      for (const eventName of TRACKING_PROVIDER_STATE_EVENTS) {
        window.removeEventListener(eventName, handleTrackingProviderStateChanged);
      }
    };
  });
  const searchTrackedNovels = $derived.by(() => {
    void searchHardcoverRecords;
    void trackingProviderVersion;
    return loadNativeTrackedNovels(hardcoverScopeInput());
  });

  // Library novels and books recognised for certain: tracked ones by the entry the user picked on the
  // tracker, the rest by the background analysis (on Kitsu, Open Library or Hardcover). Their genres
  // shape the recommendations and their other names and ids are known.
  const searchRecognisedNovels = $derived.by(() => {
    const novels = (novelLibraryState?.entries ?? []).map((entry) => {
      const tracked = findTrackedNovel(searchTrackedNovels, { novelId: entry.id, title: entry.title });
      return { entry, tracked, profile: tracked?.profile ?? cachedLibraryTitleMatch(entry.title, "novel") };
    });
    const books = (Array.isArray(store.books) ? store.books : []).map((book) => {
      const tracked = findTrackedNovel(searchTrackedNovels, { novelId: book.id, title: book.title });
      return { book, tracked, profile: tracked?.profile ?? cachedLibraryTitleMatch(book.title, "novel") };
    });
    return { novels, books };
  });
  // The user's rating and status on the tracker are their opinion of the library work they tracked.
  const searchTrackedOpinions = $derived.by(() => {
    const opinions = new Map<string, TrackedOpinion>();
    for (const { entry, tracked } of searchRecognisedNovels.novels) {
      if (tracked) opinions.set(`novel:${entry.id}`, tracked);
    }
    for (const { book, tracked } of searchRecognisedNovels.books) {
      if (tracked) opinions.set(`book:${book.id}`, tracked);
    }
    return opinions;
  });
  // Tracker seeds of works outside the library; a tracked library work is already seeded as itself.
  const searchHardcoverSeedItems = $derived.by(() => {
    const linked = new Set([...searchRecognisedNovels.novels, ...searchRecognisedNovels.books]
      .map(({ tracked }) => tracked?.key)
      .filter(Boolean));
    return searchHardcoverRecords.map(hardcoverRecordToTasteProfileSeed).filter((seed) => !linked.has(seed.id));
  });
  const searchLibraryNovelsWithGenres = $derived(searchRecognisedNovels.novels.map(({ entry, profile }) =>
    profile ? { ...entry, tags: withAniListGenres(entry.tags, profile) } : entry));
  const searchLibraryBooksWithGenres = $derived(searchRecognisedNovels.books.map(({ book, profile }) =>
    profile ? { ...book, genres: withAniListGenres(book.genres, profile) } : book));
  const searchRecognisedNovelProfiles = $derived([
    ...searchRecognisedNovels.novels.map(({ profile }) => profile),
    ...searchRecognisedNovels.books.map(({ profile }) => profile),
  ].filter((profile): profile is NonNullable<typeof profile> => Boolean(profile)));

  const searchNovelProfileOnly = $derived.by(() => buildSearchRecommendations({
    libraryNovels: searchLibraryNovelsWithGenres,
    libraryBooks: searchLibraryBooksWithGenres,
    progressByBookId: searchBookProgressById,
    trackedOpinions: searchTrackedOpinions,
    extraSeeds: searchHardcoverSeedItems,
  }, {
    includeInLibrary: true,
    includeNsfw: includeNsfwSources,
    blockedTags: store.settings.filterBlockedTags ? store.settings.nsfwFilteredTags ?? [] : [],
    limitPerSection: SEARCH_RECOMMENDATION_MAX_LIMIT,
  }).profile);

  const searchHardcoverDiscoveryQueries = $derived.by(() => {
    if (activeContentType !== "novels") return [];
    const tags = searchNovelProfileOnly.topTags
      .map((tag) => formatTasteTag(tag).trim())
      .filter(isUsefulHardcoverDiscoveryTag);
    const queries = tags.slice(0, HARDCOVER_DISCOVERY_QUERY_LIMIT).map((tag) => `${tag} novel`);
    return queries.slice(0, HARDCOVER_DISCOVERY_QUERY_LIMIT);
  });

  const searchHardcoverScoreTitles = $derived.by(() => {
    if (activeContentType !== "novels") return [];
    const state = loadHardcoverState({
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    });
    if (!state.auth.connected) return [];
    const seen = new Set<string>();
    for (const record of searchHardcoverRecords) {
      seen.add(recommendationTitleKey(record.title, "novel"));
    }
    return dedupeScoreTitles(searchNovelSourcePool.map((result) => result.title?.trim()))
      .filter((title): title is string => Boolean(title))
      .filter((title) => {
        const key = recommendationTitleKey(title, "novel");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, HARDCOVER_SCORE_ENRICHMENT_LIMIT);
  });

  const searchHardcoverScoreExpectedKey = $derived.by(() => JSON.stringify({
    titles: searchHardcoverScoreTitles,
    aliasVersion: NOVEL_TITLE_ALIAS_VERSION,
    profile: store.runtimeResolvedLocalProfileId,
    server: store.runtimeServerUrl,
  }));

  const searchHardcoverDiscoveryExpectedKey = $derived.by(() => JSON.stringify({
    queries: searchHardcoverDiscoveryQueries,
    profile: store.runtimeResolvedLocalProfileId,
    server: store.runtimeServerUrl,
    includeNsfw: includeNsfwSources,
  }));

  $effect(() => {
    if (!HARDCOVER_BACKGROUND_ENRICHMENT_ENABLED) return;
    if (!searchRecommendationsReady) return;
    if (!searchHardcoverOnline) return;
    if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted) return;
    if (hardcoverAutoCooldownRemainingMs() > 0) return;

    const scoreKey = searchHardcoverScoreExpectedKey;
    const discoveryKey = searchHardcoverDiscoveryExpectedKey;
    const titles = searchHardcoverScoreTitles;
    const queries = searchHardcoverDiscoveryQueries;
    const shouldScore = titles.length > 0 && scoreKey !== searchHardcoverScoreKey;
    const shouldDiscover = queries.length > 0 && discoveryKey !== searchHardcoverDiscoveryKey;
    if (!shouldScore && !shouldDiscover) return;

    const backgroundKey = JSON.stringify({
      scoreKey: shouldScore ? scoreKey : "",
      discoveryKey: shouldDiscover ? discoveryKey : "",
    });
    const lastStartedAt = searchHardcoverBackgroundStartedAtByKey.get(backgroundKey) ?? 0;
    if (Date.now() - lastStartedAt < HARDCOVER_BACKGROUND_ENRICHMENT_MIN_GAP_MS) return;

    clearHardcoverBackgroundTimer();
    searchHardcoverBackgroundTimer = setTimeout(() => {
      searchHardcoverBackgroundTimer = null;
      void (async () => {
        if (!searchHardcoverOnline || hardcoverAutoCooldownRemainingMs() > 0) return;
        if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted) return;
        searchHardcoverBackgroundStartedAtByKey.set(backgroundKey, Date.now());
        if (shouldScore) {
          await refreshSearchHardcoverScores(scoreKey, titles);
        }
        if (searchHardcoverOnline && shouldDiscover) {
          await refreshSearchHardcoverDiscovery(discoveryKey, queries);
        }
      })();
    }, HARDCOVER_BACKGROUND_ENRICHMENT_DELAY_MS);

    return clearHardcoverBackgroundTimer;
  });

  // Novels get the same feeds comics get from AniList, from Kitsu's public novel catalogue: ratings for
  // the source novels, well read novels in the reader's genres, and novels in genres they rarely read
  // for "outside your usual reads". No account is needed.
  const searchKitsuNovelRequest = $derived.by(() => {
    if (activeContentType !== "novels") return null;
    const titles = dedupeScoreTitles(searchNovelSourcePool.map((result) => result.title?.trim()))
      .slice(0, KITSU_NOVEL_SCORE_LIMIT);
    const tasteCategories = searchNovelProfileOnly.topTags
      .map((tag) => formatTasteTag(tag).trim())
      .filter(isUsefulHardcoverDiscoveryTag)
      .slice(0, KITSU_NOVEL_TASTE_CATEGORY_LIMIT);
    const day = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
    const explore = explorationGenres(searchNovelProfileOnly, { rotation: day, limit: KITSU_NOVEL_EXPLORE_GENRE_LIMIT });
    if (titles.length === 0 && tasteCategories.length === 0 && !explore) return null;
    return {
      key: JSON.stringify({ titles: [...titles].sort(), tasteCategories, explore, aliasVersion: NOVEL_TITLE_ALIAS_VERSION, nsfw: includeNsfwSources }),
      titles,
      tasteCategories,
      explore,
    };
  });

  // The request object is rebuilt on every profile update; only a change of its contents matters.
  const searchKitsuNovelRequestKey = $derived(searchKitsuNovelRequest?.key ?? "");

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted) return;
    const key = searchKitsuNovelRequestKey;
    if (!key || key === searchKitsuNovelKey) return;
    // The sources and the library profile can still shift while they load; wait for them to settle.
    const timer = window.setTimeout(() => {
      untrack(() => {
        const request = searchKitsuNovelRequest;
        if (request?.key === key) void refreshSearchKitsuNovels(key, request.titles, request.tasteCategories, request.explore);
      });
    }, KITSU_NOVEL_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  // The genres Kitsu is asked for, asked of the novel sources with their own filters: the reader's
  // strongest genres feed the rows that follow their taste, the rarely read ones "outside your usual
  // reads". The Kitsu novels of those genres are looked up by title in the sources that cannot list
  // them, so the reader can open them there.
  const searchNovelGenreSourceRequest = $derived.by(() => {
    if (activeContentType !== "novels") return null;
    const profile = searchNovelProfileOnly;
    const taste = [...new Set(profile.topTags
      .map((tag) => formatTasteTag(tag).trim())
      .filter(isUsefulHardcoverDiscoveryTag)
      .slice(0, KITSU_NOVEL_TASTE_CATEGORY_LIMIT))];
    const day = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
    // Every rarely read genre, in the order Kitsu reads them: the first ones now, the rest on scroll.
    const explore = explorationGenres(profile, { rotation: day, limit: Number.MAX_SAFE_INTEGER })?.include ?? [];
    if (taste.length + explore.length === 0) return null;
    const sources = searchRecommendationSourcePool
      .filter((entry) => entry.novelSource)
      .slice(0, SEARCH_GENRE_SOURCE_LIMIT);
    if (sources.length === 0) return null;
    return {
      key: JSON.stringify({
        scope: searchRuntimeScopeKey,
        sources: sources.map((source) => source.id),
        taste,
        explore,
      }),
      taste,
      explore,
      sources,
    };
  });

  const searchNovelGenreSourceRequestKey = $derived(searchNovelGenreSourceRequest?.key ?? "");

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted) return;
    const key = searchNovelGenreSourceRequestKey;
    if (!key || key === searchNovelGenreSourceKey) return;
    const timer = window.setTimeout(() => {
      untrack(() => {
        const request = searchNovelGenreSourceRequest;
        if (request?.key === key) void refreshSearchNovelGenreSourceFeed(request);
      });
    }, SEARCH_EXPLORE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  // Kitsu's genre feeds arrive on their own time; their first novels are looked up in the sources
  // as they do.
  $effect(() => {
    const ready = searchNovelGenreSourceReadyKey;
    const arrived = searchKitsuNovelDiscoveryResults.length;
    if (!ready || ready !== searchNovelGenreSourceKey || arrived === 0) return;
    untrack(() => {
      void topUpSearchNovelKitsuSourceLookups("taste");
      void topUpSearchNovelKitsuSourceLookups("explore");
    });
  });

  const searchTrackerScoreTitles = $derived.by(() => {
    if (activeContentType !== "manga") return [];
    const seen = new Set<string>();
    return dedupeScoreTitles(searchSourceMangaPool.map((manga) => manga.title?.trim()))
      .filter((title): title is string => Boolean(title))
      .filter((title) => {
        const key = recommendationTitleKey(title, "manga");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, TRACKER_SCORE_ENRICHMENT_LIMIT);
  });

  const searchScoreTrackers = $derived.by(() =>
    allTrackers.filter((tracker) => {
      const provider = trackerProviderKind(tracker);
      return provider === "anilist" || provider === "mal";
    }),
  );

  function usableSearchTrackers(trackers = searchScoreTrackers) {
    return trackers
      .filter((tracker) => {
        const provider = trackerProviderKind(tracker);
        return provider === "anilist" || provider === "mal";
      })
      .slice(0, 2);
  }

  const searchTrackerScoreExpectedKey = $derived.by(() => JSON.stringify({
      titles: searchTrackerScoreTitles,
      trackers: searchScoreTrackers.map((tracker) => tracker.id),
      nsfw: includeNsfwSources,
      profile: store.runtimeResolvedLocalProfileId,
      server: store.runtimeServerUrl,
  }));

  $effect(() => {
    if (activeContentType !== "manga") return;
    if (searchTrackerScoreExpectedKey === searchTrackerScoreKey) return;
    untrack(() => {
      void refreshSearchTrackerScores(searchTrackerScoreExpectedKey, searchTrackerScoreTitles, searchScoreTrackers);
    });
  });

  $effect(() => {
    const librarySnapshot = store.libraryMangaSnapshot;
    if (activeBrowseTab !== "keyword") return;
    untrack(() => {
      searchLibraryManga = Array.isArray(librarySnapshot) ? librarySnapshot : [];
    });
  });

  const searchTrackerTrendingExpectedKey = $derived.by(() => JSON.stringify({
    scope: searchRuntimeScopeKey,
    contentType: activeContentType,
    tab: activeBrowseTab,
    submitted: Boolean(kw_submitted),
    trackers: searchScoreTrackers.map((tracker) => tracker.id),
    nsfw: includeNsfwSources,
  }));

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "manga" || activeBrowseTab !== "keyword" || kw_submitted) return;
    if (searchTrackerTrendingExpectedKey === searchTrackerTrendingKey) return;
    untrack(() => {
      void refreshSearchTrackerTrendingFeed(searchTrackerTrendingExpectedKey, searchScoreTrackers);
    });
  });

  const searchTrackerScoreReady = $derived.by(() => {
    if (activeContentType !== "manga") return true;
    if (searchTrackerScoreTitles.length === 0) return true;
    if (searchScoreTrackers.length === 0) return true;
    return searchTrackerScoreKey === searchTrackerScoreExpectedKey && !searchTrackerScoreLoading;
  });

  // AniList profile per manga id: its tracked entry (AniList or MyAnimeList) first, a title match otherwise.
  const searchAniListByMangaId = $derived.by(() => {
    const byMangaId = new Map<number, AniListMediaProfile>(searchAniListTitleMatches);
    for (const [mangaId, records] of searchTrackRecordsByMangaId) {
      for (const record of records) {
        const profile = searchAniListProfiles.get(comicOriginKey(record.trackerId, record.remoteId));
        if (profile) {
          byMangaId.set(mangaId, profile);
          break;
        }
      }
    }
    return byMangaId;
  });

  const searchKnownAniListProfiles = $derived([
    ...searchAniListProfiles.values(),
    ...searchAniListTitleMatches.values(),
  ]);

  const searchTitleMatchRequest = $derived.by(() => {
    if (!searchTrackRecordsLoaded || activeContentType !== "manga" || searchLibraryManga.length === 0) return null;
    const entries = searchAniListTitleMatchEntries();
    return entries.length > 0 ? { key: entries.map((entry) => entry.key).join(","), entries } : null;
  });
  // The request is rebuilt on every library or record update; only a change of works matters.
  const searchTitleMatchKey = $derived(searchTitleMatchRequest?.key ?? "");

  $effect(() => {
    const key = searchTitleMatchKey;
    if (!key || key === searchTitleMatchLoadedKey) return;
    untrack(() => {
      const request = searchTitleMatchRequest;
      if (request?.key !== key) return;
      refreshSearchAniListTitleMatches(request.entries);
      searchTitleMatchLoadedKey = key;
    });
  });

  const searchKnownTitleKeys = $derived.by(() => {
    const keys = new Set<string>();
    for (const manga of searchLibraryManga) {
      addKnownComicRecommendationTitle(keys, manga.title);
    }
    const books = Array.isArray(store.books) ? store.books : [];
    for (const book of books) {
      addKnownRecommendationTitle(keys, book.title, "book");
    }
    for (const record of searchTrackRecords) {
      addKnownComicRecommendationTitle(keys, record.title);
    }
    // The same work under its other names (romaji, English, synonyms) is not a new recommendation.
    for (const profile of searchKnownAniListProfiles) {
      for (const title of profile.titles) {
        if (aniListTitleMatchKey(title).replace(/ /g, "").length >= SEARCH_KNOWN_ALIAS_MIN_LENGTH) {
          addKnownComicRecommendationTitle(keys, title);
        }
      }
    }
    for (const novel of novelLibraryState?.entries ?? []) {
      addKnownRecommendationTitle(keys, novel.title, "novel");
    }
    for (const record of searchHardcoverRecords) {
      addKnownRecommendationTitle(keys, record.title, "novel");
    }
    for (const profile of searchRecognisedNovelProfiles) {
      for (const title of profile.titles) {
        if (aniListTitleMatchKey(title).replace(/ /g, "").length >= SEARCH_KNOWN_ALIAS_MIN_LENGTH) {
          addKnownRecommendationTitle(keys, title, "novel");
        }
      }
    }
    return keys;
  });

  const searchKnownProviderKeys = $derived.by(() => {
    const keys = new Set<string>();
    for (const record of searchTrackRecords) {
      const key = recommendationTrackerRemoteKey(record.trackerId, record.remoteId);
      if (key) keys.add(key);
    }
    // A recognised library work is known to every AniList and MyAnimeList feed, and to the feed of
    // the tracker it was found on.
    const aniListTrackerIds = searchTrackerIdsOfKind("anilist");
    const malTrackerIds = searchTrackerIdsOfKind("mal");
    for (const profile of searchKnownAniListProfiles) {
      if (profile.trackerRemote) {
        const key = recommendationTrackerRemoteKey(profile.trackerRemote.trackerId, profile.trackerRemote.remoteId);
        if (key) keys.add(key);
      }
      for (const trackerId of profile.id > 0 ? aniListTrackerIds : []) {
        const key = recommendationTrackerRemoteKey(trackerId, profile.id);
        if (key) keys.add(key);
      }
      if (!profile.idMal) continue;
      for (const trackerId of malTrackerIds) {
        const key = recommendationTrackerRemoteKey(trackerId, profile.idMal);
        if (key) keys.add(key);
      }
    }
    for (const record of searchHardcoverRecords) {
      const key = recommendationTrackerRemoteKey("hardcover", record.bookId);
      if (key) keys.add(key);
    }
    // A recognised library novel is known to the feed of the catalogue it was found in.
    for (const profile of searchRecognisedNovelProfiles) {
      const hardcover = profile.hardcoverId ? recommendationTrackerRemoteKey("hardcover", profile.hardcoverId) : null;
      const kitsu = profile.kitsuId ? recommendationTrackerRemoteKey("kitsu", profile.kitsuId) : null;
      if (hardcover) keys.add(hardcover);
      if (kitsu) keys.add(kitsu);
    }
    return keys;
  });

  const searchMangaByCandidateId = $derived.by(() => new Map(
    dedupeMangaById([
      ...searchLibraryManga,
      ...searchSourceMangaPool,
    ])
      .map((manga) => [`manga:${manga.id}`, manga]),
  ));

  const searchNovelByCandidateId = $derived.by(() => new Map(
    (novelLibraryState?.entries ?? []).map((entry) => [`novel:${entry.id}`, entry]),
  ));

  const searchNovelSourceByCandidateId = $derived.by(() => new Map(
    searchNovelSourcePool.map((result) => [
      `novel-source:${result.sourceId}:${encodeURIComponent(result.path)}`,
      result,
    ]),
  ));

  const searchBookByCandidateId = $derived.by(() => new Map(
    (store.books ?? []).map((entry) => [`book:${entry.id}`, entry]),
  ));

  const searchFallbackNovelCandidates = $derived(searchFallbackCandidates.filter((candidate) =>
    candidate.contentType === "novel" || candidate.contentType === "book",
  ));

  const searchFallbackNovelSeeds = $derived(searchFallbackSeeds.filter((seed) =>
    seed.contentType === "novel" || seed.contentType === "book",
  ));

  const searchHasLiveMangaRecommendationData = $derived.by(() =>
    searchSourceMangaPool.length > 0
      || trackerCatalogResults.length > 0
      || searchTrackerTrendingResults.length > 0
      || searchTrackerScoreResults.length > 0
      || searchTrackerRecordCandidates.length > 0,
  );

  const searchHasLiveNovelRecommendationData = $derived.by(() =>
    searchNovelSourceCandidates.length > 0
      || searchHardcoverCandidateResults.length > 0
      || searchHardcoverDiscoveryResults.length > 0
      || searchKitsuNovelDiscoveryResults.length > 0,
  );

  function searchTrackerSeedsOutsideLibrary(): TasteProfileSeedItem[] {
    return trackerSeedsOutsideLibrary(searchTrackerSeedItems, new Set(searchLibraryManga.map((manga) => manga.id)));
  }

  const searchRecommendationResult = $derived.by(() => {
    if (activeContentType === "novels") {
      return buildSearchRecommendations({
        libraryNovels: searchLibraryNovelsWithGenres,
        libraryBooks: searchLibraryBooksWithGenres,
        progressByBookId: searchBookProgressById,
        trackedOpinions: searchTrackedOpinions,
        extraCandidates: searchHasLiveNovelRecommendationData
          ? [...searchNovelSourceCandidates, ...searchKitsuNovelDiscoveryResults, ...searchHardcoverDiscoveryResults, ...searchHardcoverCandidateResults]
          : [],
        extraSeeds: searchHasLiveNovelRecommendationData ? searchHardcoverSeedItems : [],
      }, {
        includeInLibrary: searchIncludeLibrary,
        knownTitleKeys: searchKnownTitleKeys,
        knownProviderKeys: searchKnownProviderKeys,
        includeNsfw: includeNsfwSources,
        blockedTags: store.settings.filterBlockedTags ? store.settings.nsfwFilteredTags ?? [] : [],
        limitPerSection: SEARCH_RECOMMENDATION_MAX_LIMIT,
      });
    }

    return buildSearchRecommendations({
      libraryManga: searchLibraryManga,
      sourceResults: searchSourceMangaPool,
      trackerResults: [
        ...dedupeTrackSearches([
          ...searchTrackerTrendingResults,
          ...trackerCatalogResults,
          ...searchTrackerScoreResults,
          ...searchTrackerExploreResults,
          ...searchTrackerTasteResults,
        ]),
        // Kept apart from the dedupe: under the extension's title they join the two entries.
        ...searchTrackerSourceLinks,
      ],
      trackers: allTrackers,
      trackRecordsByMangaId: searchTrackRecordsByMangaId,
      comicOrigins: searchComicOrigins,
      aniListByMangaId: searchAniListByMangaId,
      extraCandidates: searchHasLiveMangaRecommendationData
        ? [...searchTrackerRecordCandidates, ...searchFreshSourceMangaCandidates]
        : [],
      extraSeeds: searchHasLiveMangaRecommendationData ? searchTrackerSeedsOutsideLibrary() : [],
    }, {
      includeInLibrary: searchIncludeLibrary,
      knownTitleKeys: searchKnownTitleKeys,
      knownProviderKeys: searchKnownProviderKeys,
      includeNsfw: includeNsfwSources,
      blockedTags: store.settings.filterBlockedTags ? store.settings.nsfwFilteredTags ?? [] : [],
      limitPerSection: SEARCH_RECOMMENDATION_MAX_LIMIT,
    });
  });

  // Catalog feeds follow what is popular, which for a heavy reader is mostly what they already
  // read. This search feeds "outside your usual reads" with well rated works in genres the reader
  // skips, rotating daily through those genres.
  const searchExploreRequest = $derived.by(() => {
    if (activeContentType !== "manga") return null;
    const tracker = usableSearchTrackers(searchScoreTrackers).find((entry) => trackerProviderKind(entry) === "anilist");
    if (!tracker) return null;
    const day = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
    const genres = explorationGenres(searchRecommendationResult.profile, { rotation: day });
    if (!genres) return null;
    const countries = comicFormatCountries(searchRecommendationResult.profile);
    if (countries.length === 0) return null;
    // The other rarely read genres, for the row's scroll once the first ones run out.
    const later = (explorationGenres(searchRecommendationResult.profile, { rotation: day, limit: Number.MAX_SAFE_INTEGER })?.include ?? [])
      .filter((genre) => !genres.include.includes(genre));
    return {
      key: JSON.stringify({ tracker: tracker.id, nsfw: includeNsfwSources, ...genres, later, countries }),
      tracker,
      genres,
      later,
      countries,
    };
  });

  // The request object is rebuilt on every profile update; only a change of genres matters.
  const searchExploreKey = $derived(searchExploreRequest?.key ?? "");

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "manga" || activeBrowseTab !== "keyword" || kw_submitted) return;
    const key = searchExploreKey;
    if (!key || key === searchTrackerExploreKey) return;
    // The genres can still shift while the library and tracker records load; wait for them to settle.
    const timer = window.setTimeout(() => {
      untrack(() => {
        const request = searchExploreRequest;
        if (request?.key === key) {
          void refreshSearchTrackerExploreFeed(key, request.tracker, request.genres, request.countries, request.later);
        }
      });
    }, SEARCH_EXPLORE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  // Trending catalogs are mostly Japanese and mostly what a heavy reader already has. This search
  // looks for well rated works in the reader's strongest genres, per comic format in the library's
  // proportions, so a manhwa reader is offered manhwa too.
  const searchTasteRequest = $derived.by(() => {
    if (activeContentType !== "manga") return null;
    const tracker = usableSearchTrackers(searchScoreTrackers).find((entry) => trackerProviderKind(entry) === "anilist");
    if (!tracker) return null;
    const requests = tasteCatalogRequests(searchRecommendationResult.profile);
    if (requests.length === 0) return null;
    return {
      key: JSON.stringify({ tracker: tracker.id, nsfw: includeNsfwSources, requests }),
      tracker,
      requests,
    };
  });

  const searchTasteKey = $derived(searchTasteRequest?.key ?? "");

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "manga" || activeBrowseTab !== "keyword" || kw_submitted) return;
    const key = searchTasteKey;
    if (!key || key === searchTrackerTasteKey) return;
    const timer = window.setTimeout(() => {
      untrack(() => {
        const request = searchTasteRequest;
        if (request?.key === key) void refreshSearchTrackerTasteFeed(key, request.tracker, request.requests);
      });
    }, SEARCH_EXPLORE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  // The trackers' genre searches arrive on their own time; their first works are looked up in the
  // extensions as they do.
  $effect(() => {
    const ready = searchGenreSourceReadyKey;
    const arrived = searchTrackerTasteResults.length + searchTrackerExploreResults.length;
    if (!ready || ready !== searchGenreSourceKey || arrived === 0) return;
    untrack(() => {
      void topUpSearchTrackerSourceLookups("taste");
      void topUpSearchTrackerSourceLookups("explore");
    });
  });

  // The same genres the tracker searches use, asked of the extensions with their own filters: the
  // reader's strongest genres feed the rows that follow their taste, the rarely read ones the
  // "outside your usual reads" row. The works carry the genre they were found under, and their
  // ratings come from the trackers like any other source work.
  const searchGenreSourceRequest = $derived.by(() => {
    if (activeContentType !== "manga") return null;
    const profile = searchRecommendationResult.profile;
    const taste = [...new Set(tasteCatalogRequests(profile).map((request) => request.genre))];
    const day = Math.floor(Date.now() / (24 * 60 * 60 * 1000));
    const explore = explorationGenres(profile, { rotation: day })?.include ?? [];
    if (taste.length + explore.length === 0) return null;
    const sources = searchRecommendationSourcePool
      .filter((entry) => entry.mangaSource)
      .slice(0, SEARCH_GENRE_SOURCE_LIMIT);
    if (sources.length === 0) return null;
    return {
      key: JSON.stringify({
        scope: searchRuntimeScopeKey,
        nsfw: includeNsfwSources,
        sources: sources.map((source) => source.id),
        taste,
        explore,
      }),
      taste,
      explore,
      sources,
    };
  });

  const searchGenreSourceRequestKey = $derived(searchGenreSourceRequest?.key ?? "");

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "manga" || activeBrowseTab !== "keyword" || kw_submitted) return;
    const key = searchGenreSourceRequestKey;
    if (!key || key === searchGenreSourceKey) return;
    const timer = window.setTimeout(() => {
      untrack(() => {
        const request = searchGenreSourceRequest;
        if (request?.key === key) void refreshSearchGenreSourceFeed(request);
      });
    }, SEARCH_EXPLORE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  const searchRecommendationCompositionKey = $derived.by(() => JSON.stringify({
    scope: searchRuntimeScopeKey,
    contentType: activeContentType,
    includeLibrary: searchIncludeLibrary,
    profile: [...searchRecommendationResult.profile.contentTypeWeights.entries()],
    sourceScope: searchRecommendationSourcePool.slice(0, activeContentType === "novels" ? SEARCH_SEED_SOURCE_LIMIT_NOVELS : SEARCH_SEED_SOURCE_LIMIT_MANGA).map((source) => source.id),
    lang: src_selectedLang,
    nsfw: includeNsfwSources,
  }));

  $effect(() => {
    searchRecommendationCompositionKey;
    untrack(() => {
      searchRecommendationSectionOrder = new Map();
      searchRecommendationVisibleLimits = new Map();
      searchRecommendationMoreRequestedWidths = new Map();
    });
  });

  $effect(() => {
    // The recommendation engine can receive tracker/source enrichment after the
    // first render. Always adopt its current order so a late score update cannot
    // leave a section stuck with the order from an earlier, less-informed pass.
    const nextOrders = new Map<string, string[]>();
    for (const section of searchRecommendationResult.sections) {
      const key = searchRecommendationMoreKey(section.key);
      nextOrders.set(key, section.items.map((item) => item.candidate.id));
    }
    untrack(() => {
      searchRecommendationSectionOrder = nextOrders;
    });
  });

  const searchRecommendationSections = $derived.by(() => {
    return searchRecommendationResult.sections.map((section) => {
      const itemById = new Map(section.items.map((item) => [item.candidate.id, item]));
      const orderedItems = (searchRecommendationSectionOrder.get(searchRecommendationMoreKey(section.key)) ?? [])
        .map((id) => itemById.get(id))
        .filter((item): item is RecommendationItem => Boolean(item));
      const baseItems = orderedItems.length > 0 ? orderedItems : section.items;
      const visibleItems = dedupeRecommendationItems(baseItems)
        .slice(0, searchRecommendationVisibleLimit(section.key));
      return {
        ...section,
        items: visibleItems,
      };
    });
  });

  let searchSectionFilter = $state<string | null>(null);
  const searchViewSections = $derived(
    Object.keys(RECOMMENDATION_SECTION_COPY)
      .map((key) => searchRecommendationSections.find((section) => section.key === key))
      .filter((section) => section !== undefined),
  );
  const activeSearchSection = $derived(searchViewSections.find((section) => section.key === searchSectionFilter));
  const filledSearchSections = $derived(searchViewSections.filter((section) => section.items.length > 0));
  const visibleSearchSections = $derived(activeSearchSection
    ? [activeSearchSection]
    : filledSearchSections.length > 0 ? filledSearchSections : searchViewSections.slice(0, 1));


  const searchRecommendationItems = $derived.by(() =>
    searchRecommendationSections.flatMap((section) => section.items),
  );

  const searchDisplayedRecommendationCount = $derived(searchRecommendationItems.length);

  let isInsightsOpen = $state(false);
  const tasteActivity = $derived.by(() => {
    if (activeContentType === "novels") {
      return {
        chaptersRead: novelLibraryState?.history.length ?? 0,
        minutesRead: null,
        streakDays: null,
      };
    }
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return {
      chaptersRead: store.readingStats.totalChaptersRead,
      minutesRead: store.readingStats.totalMinutesRead,
      streakDays: store.readingStats.currentStreakDays,
      recentChapters: store.readLog.filter((entry) => entry.readAt >= thirtyDaysAgo).length,
    };
  });
  let quickPreviewManga = $state<Manga | null>(null);
  let quickPreviewBusy = $state(false);

  function showQuickPreview(manga: Manga) {
    quickPreviewManga = manga;
  }

  async function addQuickPreviewToLibrary() {
    const manga = quickPreviewManga;
    if (!manga || quickPreviewBusy || manga.inLibrary) return;
    quickPreviewBusy = true;
    try {
      await gql(UPDATE_MANGA, { id: manga.id, inLibrary: true });
      quickPreviewManga = { ...manga, inLibrary: true };
      cache.clear(CACHE_KEYS.LIBRARY);
      addToast({ kind: "success", title: translate("ui_addedToLibrary") });
    } catch (error) {
      addToast({
        kind: "info",
        title: translate("outcomes_failed"),
        body: error instanceof Error ? error.message : String(error),
      });
    } finally {
      quickPreviewBusy = false;
    }
  }

  async function readQuickPreview() {
    const manga = quickPreviewManga;
    if (!manga || quickPreviewBusy) return;
    quickPreviewBusy = true;
    try {
      const response = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: manga.id });
      const chapters = [...response.chapters.nodes].sort((left, right) => left.sourceOrder - right.sourceOrder);
      const firstChapter = chapters.find((chapter) => chapter.chapterNumber === 1) ?? chapters[0];
      if (!firstChapter) {
        addToast({ kind: "info", title: translate("detail_empty_noChapters") });
        return;
      }
      quickPreviewManga = null;
      openReader(firstChapter, chapters, manga);
    } catch (error) {
      addToast({
        kind: "info",
        title: translate("outcomes_failed"),
        body: error instanceof Error ? error.message : String(error),
      });
    } finally {
      quickPreviewBusy = false;
    }
  }

  const searchHasAnyRecommendationCandidates = $derived.by(() =>
    activeContentType === "novels"
      ? searchHasLiveNovelRecommendationData
      : searchHasLiveMangaRecommendationData,
  );

  const searchRecommendationHydrating = $derived.by(() => {
    if (activeBrowseTab !== "keyword" || kw_submitted) return false;
    if (searchDisplayedRecommendationCount > 0) return false;
    if (activeContentType === "novels") {
      const waitingForNovelSeeds = searchSourceSeedLoading
        || loadingSources
        || (searchRecommendationSourcePool.length > 0 && !searchSourceSeedKey && searchNovelSourcePool.length === 0);
      return waitingForNovelSeeds;
    }

    // Tracker scores and statuses weigh every library seed; ranking before they arrive shows rows built
    // from a flat, rating-blind profile that reshuffle a moment later.
    const waitingForMangaSeeds = searchSourceSeedLoading
      || loadingSources
      || loadingTrackers
      || searchTrackRecordsLoading
      || searchTrackerTrendingLoading
      || (searchRecommendationSourcePool.length > 0 && !searchSourceSeedKey && searchSourceMangaPool.length === 0);
    return waitingForMangaSeeds;
  });

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "manga" || activeBrowseTab !== "keyword" || kw_submitted) return;
    if (searchRecommendationHydrating || searchSourceSeedLoading || searchMangaSeedAutofillLoading || searchMangaSeedAutofillExhausted) return;
    const underfilledSection = searchRecommendationSections.find((section) =>
      (section.key === "highConfidence"
        || section.key === "trendingNearYourTaste"
        || section.key === "outsideYourUsualReads")
      && section.items.length > 0
      && section.items.length < SEARCH_RECOMMENDATION_BASE_LIMIT
    );
    const needsCandidateDepth = searchSourceMangaPool.length > 0
      && (
        searchSourceMangaPool.length < SEARCH_RECOMMENDATION_AUTOFILL_TARGET
        || underfilledSection?.key === "outsideYourUsualReads"
      );
    if (!underfilledSection && !needsCandidateDepth) return;
    const key = [
      "search-source-seeds",
      searchRuntimeScopeKey,
      activeContentType,
      includeNsfwSources ? "nsfw" : "safe",
      src_selectedLang,
      searchRecommendationSourcePool.map((source) => source.id).join(","),
    ].join("|");
    window.setTimeout(() => {
      if (activeContentType !== "manga" || activeBrowseTab !== "keyword" || kw_submitted) return;
      if (searchSourceSeedLoading || searchMangaSeedAutofillLoading || searchMangaSeedAutofillExhausted) return;
      void loadMangaSearchSeedAutofill(key);
    }, 280);
  });

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted) return;
    if (searchRecommendationHydrating || searchSourceSeedLoading || searchNovelSeedAutofillLoading || searchNovelSeedAutofillExhausted) return;
    const underfilled = searchDisplayedRecommendationCount === 0
      || searchRecommendationSections.some((section) =>
        (section.key === "highConfidence" || section.key === "trendingNearYourTaste" || section.key === "freshInYourSources")
        && section.items.length > 0
        && section.items.length < SEARCH_RECOMMENDATION_MIN_SECTION_FILL,
      );
    const needsCandidateDepth = searchNovelSourcePool.length > 0
      && searchNovelSourcePool.length < SEARCH_RECOMMENDATION_AUTOFILL_TARGET;
    if (!underfilled && !needsCandidateDepth) return;
    const key = [
      "search-source-seeds",
      searchRuntimeScopeKey,
      activeContentType,
      includeNsfwSources ? "nsfw" : "safe",
      src_selectedLang,
      searchRecommendationSourcePool.map((source) => source.id).join(","),
    ].join("|");
    window.setTimeout(() => {
      if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted) return;
      if (searchSourceSeedLoading || searchNovelSeedAutofillLoading || searchNovelSeedAutofillExhausted) return;
      void loadNovelSearchSeedAutofill(key);
    }, 360);
  });

  const searchHeroStatusText = $derived.by(() => {
    if (setupState?.kind && setupState.kind !== "ready") {
      return setupState.kind === "server_offline"
        ? $_("browse.search.suwayomiOffline")
        : $_("browse.search.finishSetup");
    }
    if (searchRecommendationHydrating) {
      return activeContentType === "novels"
        ? $_("browse.search.hydratingNovels")
        : $_("browse.search.hydratingManga");
    }
    if (!searchHasAnyRecommendationCandidates) {
      return activeContentType === "novels"
        ? $_("browse.search.noNovelData")
        : $_("browse.search.noMangaData");
    }
    return activeContentType === "novels"
      ? $_("browse.search.recommendationsSummaryNovels", { count: searchDisplayedRecommendationCount })
      : $_("browse.search.recommendationsSummaryManga", { count: searchDisplayedRecommendationCount });
  });

  const searchEmptyStateMessage = $derived.by(() => {
    if (setupState?.kind && setupState.kind !== "ready") {
      return setupState.kind === "server_offline"
        ? $_("browse.search.suwayomiOffline")
        : $_("browse.search.finishSetup");
    }
    if (searchRecommendationHydrating) return "";
    if (!searchHasAnyRecommendationCandidates) {
      return activeContentType === "novels"
        ? $_("browse.search.noNovelSourceResults")
        : $_("browse.search.noMangaSourceResults");
    }
    if (searchDisplayedRecommendationCount === 0) {
      return searchIncludeLibrary
        ? $_("browse.search.noRecommendationMatches")
        : $_("browse.search.noNewRecommendations");
    }
    return "";
  });

  const searchNovelItems = $derived.by(() => searchRecommendationItems
    .filter((item) => item.candidate.contentType === "novel" || item.candidate.contentType === "book")
    .slice(0, 3));

  const searchCandidateTags = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const item of searchRecommendationItems) {
      for (const tag of item.candidate.tags) {
        const normalized = tag.trim();
        if (!normalized) continue;
        counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag);
  });

  const searchTasteTags = $derived.by(() =>
    searchRecommendationResult.profile.topTags.slice(0, 6).map((tag) => tasteTagLabel(tag, currentAppLocale())),
  );

  const searchDiversityValue = $derived.by(() => {
    const items = searchRecommendationItems;
    if (!items.length) return 50;
    const divergent = items.filter((item) => item.breakdown.diversityBucket === "divergent").length;
    const adjacent = items.filter((item) => item.breakdown.diversityBucket === "adjacent").length;
    return Math.round(Math.min(100, Math.max(18, ((divergent * 1.2 + adjacent * 0.65) / items.length) * 100)));
  });

  const searchInsightLines = $derived.by(() => {
    const tags = formatAppList(searchTasteTags.slice(0, 2)).toLocaleLowerCase(currentAppLocale());
    const trackerBacked = searchRecommendationItems.filter((item) => item.badge).length;
    const novelTrackerBacked = searchRecommendationItems.filter((item) =>
      item.candidate.providers.some((provider) => provider.kind === "tracker" && provider.score),
    ).length;
    const sourceBacked = searchRecommendationItems.filter((item) => item.candidate.providers.some((provider) => provider.kind === "source")).length;
    const providerLine = activeContentType === "novels"
      ? $_("browse.search.sourcePicksNovels", { count: sourceBacked })
      : $_("browse.search.sourcePicksManga", { count: sourceBacked });
    return [
      tags ? $_("browse.search.strongestProfileSignal", { tags }) : $_("browse.search.profileWarming"),
      activeContentType === "novels"
        ? $_("browse.search.novelTrackerSignals", { count: novelTrackerBacked })
        : $_("browse.search.trackerSignals", { count: trackerBacked }),
      providerLine,
    ];
  });

  function addKnownRecommendationTitle(
    keys: Set<string>,
    title: string | null | undefined,
    contentType: RecommendationCandidate["contentType"],
  ) {
    if (!title?.trim()) return;
    const key = recommendationTitleKey(title, contentType);
    if (!key.endsWith(":")) keys.add(key);
  }

  function addKnownComicRecommendationTitle(keys: Set<string>, title: string | null | undefined) {
    addKnownRecommendationTitle(keys, title, "manga");
    addKnownRecommendationTitle(keys, title, "manhwa");
    addKnownRecommendationTitle(keys, title, "manhua");
  }

  function makeFallbackCandidate(
    title: string,
    tags: string[],
    contentType: RecommendationCandidate["contentType"],
    coverUrl: string,
    score: number,
    trending: number,
  ): RecommendationCandidate {
    return {
      id: `fallback:${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      title,
      tags,
      contentType,
      coverUrl,
      status: contentType === "novel" ? "ONGOING" : "ONGOING",
      inLibrary: false,
      safety: "safe",
      providers: [
        {
          providerId: "mockup-source",
          providerName: contentType === "novel" ? "WebNovel" : "Flame Comics",
          kind: "source",
          availability: { value: 0.88, confidence: 0.7, method: "mockup" },
        },
        {
          providerId: score >= 0.85 ? "anilist" : "mal",
          providerName: score >= 0.85 ? "AniList" : "MAL",
          kind: "tracker",
          iconKey: score >= 0.85 ? "AL" : "MAL",
          score: { value: score, confidence: 0.72, method: "mockup" },
          trending: { value: trending, confidence: 0.58, method: "mockup" },
        },
      ],
    };
  }

  function trackerRecordToRecommendationCandidate(
    record: TrackRecord,
    manga: Manga,
    tracker: BrowseTrackerEntry,
    comicOrigins?: ReadonlyMap<string, ComicContentType>,
    aniListProfiles?: ReadonlyMap<string, AniListMediaProfile>,
  ): RecommendationCandidate {
    const aniList = aniListProfiles?.get(comicOriginKey(record.trackerId, record.remoteId));
    const tags = withAniListGenres(manga.genre, aniList);
    const scoreMax = record.score > 10 ? 100 : 10;
    const normalizedScore = scoreMax > 0 ? Math.max(0, Math.min(1, record.score / scoreMax)) : 0;
    const timestamp = trackRecordTimestamp(record.finishDate) ?? trackRecordTimestamp(record.startDate);
    const trackerName = tracker.name || `Tracker ${tracker.id}`;
    return {
      id: `manga:${manga.id}`,
      title: manga.title || record.title,
      coverUrl: manga.thumbnailUrl,
      alternativeTitles: [...new Set([
        ...(record.title && record.title !== manga.title ? [record.title] : []),
        ...aniListAlternativeTitles(manga.title || record.title, aniList),
      ])],
      tags,
      contentType: comicOrigins?.get(comicOriginKey(record.trackerId, record.remoteId))
        ?? inferMangaRecommendationContentType(manga, record.title),
      status: manga.status ?? null,
      inLibrary: false,
      safety: inferRecommendationSafety(tags),
      updatedAtMs: timestamp,
      providers: [
        {
          providerId: String(tracker.id),
          providerName: trackerName,
          kind: "tracker",
          remoteId: record.remoteId,
          iconKey: trackerIconKey(trackerName),
          score: normalizedScore > 0 ? { value: normalizedScore, confidence: 0.9, method: `track-record/${scoreMax}`, sourceValue: record.displayScore || String(record.score) } : undefined,
        },
        ...(manga.source ? [{
          providerId: String(manga.source.id),
          providerName: manga.source.displayName ?? translate("ui_source"),
          kind: "source" as const,
          availability: { value: 0.72, confidence: 0.52, method: "linked-source" },
        }] : []),
      ],
    };
  }

  function trackRecordToTasteProfileSeed(
    record: TrackRecord,
    manga: Manga | null | undefined,
    tracker: BrowseTrackerEntry,
    comicOrigins?: ReadonlyMap<string, ComicContentType>,
    aniListProfiles?: ReadonlyMap<string, AniListMediaProfile>,
  ): TasteProfileSeedItem {
    return {
      id: `tracker:${record.trackerId}:${record.remoteId || record.id}`,
      title: manga?.title || record.title,
      tags: withAniListGenres(manga?.genre, aniListProfiles?.get(comicOriginKey(record.trackerId, record.remoteId))),
      contentType: comicOrigins?.get(comicOriginKey(record.trackerId, record.remoteId))
        ?? inferMangaRecommendationContentType(manga, record.title),
      sourceId: `tracker:${tracker.id}`,
      userRating: record.score > 0 ? record.score : null,
      userRatingMax: record.score > 10 ? 100 : 10,
      implicitWeight: record.score > 0 ? null : 0.42,
      status: trackRecordSeedStatus(
        record,
        tracker.statuses?.find((status) => status.value === record.status)?.name,
      ),
    };
  }

  function withMangaSourceMetadata(mangas: Manga[], source: Source | BrowseSourceEntry): Manga[] {
    return mangas.map((manga) => {
      const mangaSource = "mangaSource" in source ? source.mangaSource : source;
      const id = manga.source?.id ?? mangaSource?.id ?? source.id;
      const name = manga.source?.name ?? mangaSource?.name ?? source.name;
      const displayName = manga.source?.displayName ?? mangaSource?.displayName ?? source.displayName;
      const lang = manga.source?.lang ?? mangaSource?.lang ?? source.lang;
      return {
        ...manga,
        source: {
          id,
          name,
          displayName,
          lang,
        },
      };
    });
  }

  function trackRecordTimestamp(value: string | null | undefined) {
    if (!value || value === "0") return null;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function trackerIconKey(name: string) {
    const normalized = name.toLowerCase();
    if (normalized.includes("anilist")) return "anilist";
    if (normalized.includes("myanimelist") || normalized === "mal") return "myanimelist";
    return "tracker";
  }

  function inferRecommendationSafety(tags: string[]): RecommendationCandidate["safety"] {
    const normalized = tags.join(" ").toLowerCase();
    if (normalized.includes("hentai") || normalized.includes("pornographic")) return "explicit";
    if (normalized.includes("adult") || normalized.includes("erotica")) return "adult";
    if (normalized.includes("suggestive") || normalized.includes("ecchi")) return "suggestive";
    return "safe";
  }

  function formatTasteTag(tag: string) {
    return tag
      .split(/[\s_-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  function getRecommendationBannerInfo(item: RecommendationItem) {
    if (activeContentType === "novels") {
      const hardcoverScore = recommendationHardcoverScore(item);
      if (hardcoverScore && hardcoverScore.value > 0) {
        return {
          tracker: "hardcover",
          score: formatHardcoverBadgeScore(hardcoverScore.value)
        };
      }
      const kitsuScore = item.candidate.providers
        .find((provider) => provider.providerId === "kitsu" && provider.score && provider.score.confidence > 0)?.score;
      if (kitsuScore && kitsuScore.value > 0) {
        return {
          tracker: "kitsu",
          score: formatSourceBadgeScore(kitsuScore.value)
        };
      }
      const sourceScore = item.candidate.providers
        .filter((provider) => provider.kind === "source" && provider.score && provider.score.confidence > 0)
        .map((provider) => ({ provider, score: provider.score! }))
        .sort((a, b) => b.score.confidence - a.score.confidence)[0];
      if (sourceScore) {
        return {
          tracker: "source",
          score: formatSourceBadgeScore(sourceScore.score.value)
        };
      }
      return null;
    }

    if (item.badge) {
      const key = item.badge.iconKeys[0]?.toLowerCase() ?? "";
      let trackerType = "tracker";
      if (key.includes("mal") || key.includes("myanimelist")) {
        trackerType = "myanimelist";
      } else if (key.includes("ani") || key.includes("anilist")) {
        trackerType = "anilist";
      } else if (key.includes("kitsu")) {
        trackerType = "kitsu";
      } else if (key.includes("bangumi")) {
        trackerType = "bangumi";
      } else if (key.includes("mangaupdates")) {
        trackerType = "mangaupdates";
      } else if (key.includes("hardcover")) {
        trackerType = "hardcover";
      }
      return {
        tracker: trackerType,
        score: item.badge.displayScore
      };
    }
    return null;
  }

  function getTrackerBgColor(tracker: string): string {
    switch (tracker) {
      case "anilist": return "#0b1622";
      case "myanimelist": return "#2e51a2";
      case "kitsu": return "#ef5a3a";
      case "mangaupdates": return "#2f6e91";
      case "bangumi": return "#ff3599";
      case "hardcover": return "#ff9f43";
      default: return "#4c4078";
    }
  }


  function recommendationHardcoverScore(item: RecommendationItem) {
    return item.candidate.providers
      .find((provider) => provider.providerId === "hardcover" && provider.score && provider.score.confidence > 0)
      ?.score ?? null;
  }

  function formatSourceBadgeScore(value: number) {
    return (Math.round(value * 100) / 10).toFixed(1);
  }

  function formatHardcoverBadgeScore(value: number) {
    return (Math.round(value * 50) / 10).toFixed(1);
  }

  function recommendationProviderLabel(item: RecommendationItem) {
    const provider = item.candidate.providers.find((entry) => entry.kind === "source") ?? item.candidate.providers[0];
    return provider?.providerName ?? "Epigraph";
  }

  function recommendationStatusLabel(item: RecommendationItem) {
    if (activeContentType === "novels") {
      const hardcoverScore = recommendationHardcoverScore(item);
      if (hardcoverScore && hardcoverScore.value > 0) {
        return `HC ${formatHardcoverBadgeScore(hardcoverScore.value)}`;
      }
    }
    if (item.candidate.status) return formatWorkStatus(item.candidate.status);
    return item.candidate.inLibrary ? $_("firstRun_discover_inLibrary") : $_("library_status_ongoing");
  }

  function scrollSearchSection(sectionKey: string, direction: -1 | 1) {
    const row = document.querySelector<HTMLElement>(`[data-search-row="${sectionKey}"]`);
    if (!row) return;
    row.scrollBy({
      left: direction * Math.max(320, row.clientWidth * 0.78),
      behavior: "smooth",
    });
    if (direction > 0) {
      window.setTimeout(() => {
        if (row.scrollLeft + row.clientWidth >= row.scrollWidth - 128) {
          requestSearchSectionMore(sectionKey, row);
        }
      }, 240);
    }
  }

  function advanceSearchSection(sectionKey: string) {
    scrollSearchSection(sectionKey, 1);
  }

  function searchCoverKey(candidate: RecommendationCandidate) {
    return `${candidate.id}:${candidate.coverUrl ?? ""}`;
  }

  function hasSearchCover(candidate: RecommendationCandidate) {
    return Boolean(candidate.coverUrl?.trim()) && !failedSearchCoverKeys.has(searchCoverKey(candidate));
  }

  const SEARCH_SKELETON_SECTION_COUNT = 3;
  const SEARCH_SKELETON_CARD_COUNT = 8;
  const SEARCH_LOADING_MORE_CARD_COUNT = 3;
  const SEARCH_CARD_STAGGER_BATCH = 8;
  const SEARCH_CARD_STAGGER_MS = 40;
  // Sections that replace the loading skeleton rise in; a later mount (tab switch) is left to enterView.
  const SEARCH_SKELETON_HANDOFF_MS = 400;
  let searchSkeletonHiddenAt = Number.NEGATIVE_INFINITY;

  function trackSearchSkeleton(_node: HTMLElement) {
    return {
      destroy() {
        searchSkeletonHiddenAt = performance.now();
      },
    };
  }

  function arriveAfterSearchSkeleton(node: HTMLElement, index: number) {
    if (performance.now() - searchSkeletonHiddenAt > SEARCH_SKELETON_HANDOFF_MS) return;
    playEnter(node, { y: 16, blur: 6, duration: 760, delay: index * 80, scale: 0.99 });
  }

  /** The cover stays transparent over its shimmer until the image has decoded. */
  function revealSearchCover(node: HTMLImageElement) {
    const reveal = () => node.setAttribute("data-cover-state", "ready");
    if (node.complete && node.naturalWidth > 0) {
      reveal();
      return;
    }
    node.addEventListener("load", reveal);
    node.addEventListener("error", reveal);
    return {
      destroy() {
        node.removeEventListener("load", reveal);
        node.removeEventListener("error", reveal);
      },
    };
  }

  function isSearchSectionLoadingMore(sectionKey: string) {
    return searchRecommendationMoreLoadingKeys.has(searchRecommendationMoreKey(sectionKey))
      || (sectionKey === "trendingNearYourTaste" && activeContentType === "manga" && searchTrackerTrendingLoading);
  }

  function markSearchCoverFailed(candidate: RecommendationCandidate) {
    if (!candidate.coverUrl?.trim()) return;
    failedSearchCoverKeys = new Set([...failedSearchCoverKeys, searchCoverKey(candidate)]);
  }

  function searchRecommendationMoreKey(sectionKey: string) {
    const sourceIds = searchRecommendationSourcePool
      .slice(0, activeContentType === "novels" ? SEARCH_SEED_SOURCE_LIMIT_NOVELS : SEARCH_SEED_SOURCE_LIMIT_MANGA)
      .map((source) => source.id)
      .join(",");
    return [
      "search-more",
      searchRuntimeScopeKey,
      activeContentType,
      sectionKey,
      searchIncludeLibrary ? "include-known" : "new-only",
      includeNsfwSources ? "nsfw" : "safe",
      src_selectedLang,
      sourceIds,
    ].join("|");
  }

  function searchRecommendationVisibleLimit(sectionKey: string) {
    return searchRecommendationVisibleLimits.get(searchRecommendationMoreKey(sectionKey)) ?? SEARCH_RECOMMENDATION_BASE_LIMIT;
  }

  function setSearchRecommendationVisibleLimit(sectionKey: string, limit: number) {
    const key = searchRecommendationMoreKey(sectionKey);
    searchRecommendationVisibleLimits = new Map([
      ...searchRecommendationVisibleLimits,
      [key, Math.min(SEARCH_RECOMMENDATION_MAX_LIMIT, Math.max(SEARCH_RECOMMENDATION_BASE_LIMIT, limit))],
    ]);
  }

  function canLoadSearchSectionMore(sectionKey: string) {
    const key = searchRecommendationMoreKey(sectionKey);
    return activeBrowseTab === "keyword"
      && !kw_submitted
      && !discoverFocusedTracker
      && searchRecommendationSourcePool.length > 0
      && !searchRecommendationMoreLoadingKeys.has(key)
      && !searchRecommendationMoreExhaustedKeys.has(key);
  }

  function sectionFetchType(sectionKey: string): "POPULAR" | "LATEST" {
    return sectionKey === "freshInYourSources" ? "LATEST" : "POPULAR";
  }

  function requestSearchSectionMore(sectionKey: string, row: HTMLElement) {
    const key = searchRecommendationMoreKey(sectionKey);
    const fullSection = searchRecommendationResult.sections.find((section) => section.key === sectionKey);
    const visibleLimit = searchRecommendationVisibleLimit(sectionKey);
    const hasHiddenItems = Boolean(fullSection && visibleLimit < fullSection.items.length);
    if (!hasHiddenItems && searchRecommendationMoreExhaustedKeys.has(key)) return;
    searchRecommendationMoreRequestedWidths = new Map([
      ...searchRecommendationMoreRequestedWidths,
      [key, row.scrollWidth],
    ]);
    void loadMoreSearchRecommendations(sectionKey);
  }

  function handleSearchRailScroll(sectionKey: string, event: Event) {
    const row = event.currentTarget as HTMLElement;
    if (row.scrollLeft + row.clientWidth < row.scrollWidth - 96) return;
    requestSearchSectionMore(sectionKey, row);
  }

  async function loadMoreSearchRecommendations(sectionKey: string) {
    if (activeBrowseTab !== "keyword" || kw_submitted || discoverFocusedTracker) return;
    const key = searchRecommendationMoreKey(sectionKey);
    if (searchRecommendationMoreLoadingKeys.has(key)) return;
    const now = Date.now();
    if (now - (searchRecommendationMoreTriggeredAt.get(key) ?? 0) < SEARCH_RECOMMENDATION_SCROLL_THROTTLE_MS) return;
    searchRecommendationMoreTriggeredAt = new Map([...searchRecommendationMoreTriggeredAt, [key, now]]);

    const currentLimit = searchRecommendationVisibleLimit(sectionKey);
    const fullSection = searchRecommendationResult.sections.find((section) => section.key === sectionKey);
    const nextLimit = Math.min(SEARCH_RECOMMENDATION_MAX_LIMIT, currentLimit + SEARCH_RECOMMENDATION_LIMIT_STEP);
    const startingSectionCount = fullSection?.items.length ?? 0;

    if (fullSection && currentLimit < fullSection.items.length) {
      setSearchRecommendationVisibleLimit(sectionKey, nextLimit);
      return;
    }

    if (searchRecommendationMoreExhaustedKeys.has(key)) {
      return;
    }

    if (activeContentType === "manga" && sectionKey === "trendingNearYourTaste") {
      setSearchRecommendationVisibleLimit(sectionKey, nextLimit);
      void loadSearchTrackerTrendingMore();
      return;
    }

    if (activeContentType === "manga" && sectionKey === "highConfidence") {
      setSearchRecommendationVisibleLimit(sectionKey, nextLimit);
      void loadMoreSearchGenreSources("taste");
      void prefetchHighConfidenceSearchRecommendations(key);
      return;
    }

    // Popular pages hold few works of the reader's genres and none outside them; the genre searches
    // (the extensions' own, and the trackers' for the rarely read genres) go first, and the popular
    // pages only once those stop growing the row.
    if (activeContentType === "manga" && (sectionKey === "becauseYouRatedHighly" || sectionKey === "outsideYourUsualReads")) {
      searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys, key]);
      try {
        await Promise.all(sectionKey === "outsideYourUsualReads"
          ? [loadMoreSearchGenreSources("explore"), loadMoreSearchTrackerExplore()]
          : [loadMoreSearchGenreSources("taste")]);
      } finally {
        searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys].filter((entry) => entry !== key));
      }
      // A work found again in an extension joins the tracker's entry and does not grow the row.
      const grown = (searchRecommendationResult.sections.find((section) => section.key === sectionKey)?.items.length ?? 0)
        > startingSectionCount;
      if (grown) {
        setSearchRecommendationVisibleLimit(sectionKey, nextLimit);
        return;
      }
    }

    // Novel rows read their genres on Kitsu and in the sources' genre lists the way comic rows read
    // them on AniList and the extensions, and the sources' popular pages only once those stop growing
    // the row. "Fresh" follows the sources alone.
    if (activeContentType === "novels" && sectionKey !== "freshInYourSources") {
      searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys, key]);
      const kind = sectionKey === "outsideYourUsualReads" ? "explore" : "taste";
      try {
        await Promise.all([loadMoreSearchKitsuNovels(kind), loadMoreSearchNovelGenreSources(kind)]);
      } finally {
        searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys].filter((entry) => entry !== key));
      }
      await tick();
      const grown = (searchRecommendationResult.sections.find((section) => section.key === sectionKey)?.items.length ?? 0)
        > startingSectionCount;
      if (grown) {
        setSearchRecommendationVisibleLimit(sectionKey, nextLimit);
        return;
      }
    }

    const page = (searchRecommendationMorePages.get(key) ?? 1) + 1;
    const request = searchRecommendationSourceRequest(page);
    const sources = request.sources;
    if (sources.length === 0) return;
    searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys, key]);

    try {
      if (activeContentType === "novels") {
        const scopeInput = {
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        };
        const fallbackTerms = novelRecommendationFallbackTerms();
        const maxAttempts = 4;
        let attemptPage = page;
        let loadedAnyIncoming = false;
        let addedVisibleItems = false;

        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          const attemptRequest = searchRecommendationSourceRequest(attemptPage);
          const attemptSources = attemptRequest.sources;
          if (attemptSources.length === 0) break;
          const previousCount = searchNovelSourceSeedResults.length;
          const settled = await Promise.allSettled(attemptSources.map(async (entry) => {
            if (!entry.novelSource) return [] as NovelSourceSearchResult[];
            return fetchNovelRecommendationSourcePage(entry, attemptRequest.sourcePage, scopeInput, fallbackTerms);
          }));
          const incoming = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
          searchRecommendationMorePages = new Map([...searchRecommendationMorePages, [key, attemptPage]]);
          if (incoming.length === 0) {
            attemptPage += 1;
            continue;
          }

          loadedAnyIncoming = true;
          const nextResults = capNovelRecommendationSeeds(balanceNovelSourceResults(dedupeNovelSourceResults([
            ...searchNovelSourceSeedResults,
            ...incoming,
          ])));
          searchNovelSourceSeedResults = nextResults;
          await tick();

          const updatedCount = searchRecommendationResult.sections.find((section) => section.key === sectionKey)?.items.length ?? 0;
          if (nextResults.length > previousCount || updatedCount > startingSectionCount) {
            addedVisibleItems = true;
            break;
          }
          attemptPage += 1;
        }

        if (!loadedAnyIncoming || !addedVisibleItems) {
          if ((searchRecommendationMorePages.get(key) ?? page) >= SEARCH_RECOMMENDATION_DUPLICATE_PAGE_RETRY_LIMIT) {
            searchRecommendationMoreExhaustedKeys = new Set([...searchRecommendationMoreExhaustedKeys, key]);
          }
          if (!addedVisibleItems) return;
        }
      } else {
        const fetchType = sectionFetchType(sectionKey);
        const maxAttempts = sectionKey === "highConfidence" ? 1 : 4;
        let attemptPage = page;
        let addedVisibleItems = false;
        let loadedAnyIncoming = false;
        const startingSourceSeedCount = searchSourceSeedResults.length;
        const startingFreshSeedCount = searchFreshSourceSeedResults.length;

        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          const attemptRequest = searchRecommendationSourceRequest(attemptPage);
          const attemptSources = attemptRequest.sources;
          if (attemptSources.length === 0) break;

          const settled = await Promise.allSettled(attemptSources.map(async (entry) => {
            if (!entry.mangaSource) return [] as Manga[];
            const data = await searchSourceManga(
              { source: entry.mangaSource.id, type: fetchType, page: attemptRequest.sourcePage, query: null },
            );
            return withMangaSourceMetadata(
              data.fetchSourceManga.mangas.filter((manga) => !shouldHideNsfw(manga, browseVisibilitySettings)),
              entry,
            );
          }));
          const incoming = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
          if (incoming.length === 0) {
            searchRecommendationMorePages = new Map([...searchRecommendationMorePages, [key, attemptPage]]);
            attemptPage += 1;
            continue;
          }
          loadedAnyIncoming = true;
          if (sectionKey === "highConfidence") {
            void loadSearchTrackerScoresForTitles(incoming.map((manga) => manga.title));
          }

          const nextSectionResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
            dedupeMangaById([
              ...(fetchType === "LATEST" ? searchFreshSourceSeedResults : searchSourceSeedResults),
              ...incoming,
            ]),
            store.settings.mangaLinks,
          )));
          const nextCombinedResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
            dedupeMangaById([
              ...searchSourceSeedResults,
              ...(fetchType === "LATEST" ? nextSectionResults : incoming),
            ]),
            store.settings.mangaLinks,
          )));
          if (fetchType === "LATEST") {
            searchFreshSourceSeedResults = nextSectionResults;
          }
          searchSourceSeedResults = nextCombinedResults;
          searchSourceSeedFetchedAt = searchSourceSeedFetchedAt ?? Date.now();
          searchRecommendationMorePages = new Map([...searchRecommendationMorePages, [key, attemptPage]]);
          await tick();

          const updatedCount = searchRecommendationResult.sections.find((section) => section.key === sectionKey)?.items.length ?? 0;
          const grewCandidatePool = fetchType === "LATEST"
            ? searchFreshSourceSeedResults.length > startingFreshSeedCount
            : searchSourceSeedResults.length > startingSourceSeedCount;
          if (grewCandidatePool || updatedCount > startingSectionCount) {
            addedVisibleItems = true;
            break;
          }
          attemptPage += 1;
        }

        if (!loadedAnyIncoming || !addedVisibleItems) {
          if ((searchRecommendationMorePages.get(key) ?? page) >= SEARCH_RECOMMENDATION_DUPLICATE_PAGE_RETRY_LIMIT) {
            searchRecommendationMoreExhaustedKeys = new Set([...searchRecommendationMoreExhaustedKeys, key]);
          }
          if (loadedAnyIncoming && sectionKey === "highConfidence") {
            setSearchRecommendationVisibleLimit(sectionKey, nextLimit);
          }
          if (!addedVisibleItems) return;
        }
      }

      setSearchRecommendationVisibleLimit(sectionKey, nextLimit);
    } catch (error) {
      console.warn("Could not load more search recommendations.", error);
    } finally {
      searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys].filter((entry) => entry !== key));
    }
  }

  async function prefetchHighConfidenceSearchRecommendations(key: string) {
    if (searchRecommendationMoreLoadingKeys.has(key)) return;
    const page = (searchRecommendationMorePages.get(key) ?? 1) + 1;
    const request = searchRecommendationSourceRequest(page);
    const sources = request.sources;
    if (sources.length === 0) return;

    searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys, key]);
    try {
      const settled = await Promise.allSettled(sources.map(async (entry) => {
        if (!entry.mangaSource) return [] as Manga[];
        const data = await searchSourceManga(
          { source: entry.mangaSource.id, type: "POPULAR", page: request.sourcePage, query: null },
        );
        return withMangaSourceMetadata(
          data.fetchSourceManga.mangas.filter((manga) => !shouldHideNsfw(manga, browseVisibilitySettings)),
          entry,
        );
      }));
      const incoming = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      searchRecommendationMorePages = new Map([...searchRecommendationMorePages, [key, page]]);
      if (incoming.length === 0) {
        if (page >= SEARCH_RECOMMENDATION_DUPLICATE_PAGE_RETRY_LIMIT) {
          searchRecommendationMoreExhaustedKeys = new Set([...searchRecommendationMoreExhaustedKeys, key]);
        }
        return;
      }

      searchSourceSeedResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
        dedupeMangaById([...searchSourceSeedResults, ...incoming]),
        store.settings.mangaLinks,
      )));
      searchSourceSeedFetchedAt = searchSourceSeedFetchedAt ?? Date.now();
      void loadSearchTrackerScoresForTitles(incoming.map((manga) => manga.title));
    } catch (error) {
      console.warn("Could not prefetch high-confidence recommendations.", error);
    } finally {
      searchRecommendationMoreLoadingKeys = new Set([...searchRecommendationMoreLoadingKeys].filter((entry) => entry !== key));
    }
  }

  async function openSearchRecommendation(item: RecommendationItem) {
    const manga = searchMangaByCandidateId.get(item.candidate.id);
    if (manga) {
      if (manga.inLibrary) {
        setNavPage("library");
        setActiveManga(manga);
      } else {
        showQuickPreview(manga);
      }
      return;
    }

    const novel = searchNovelByCandidateId.get(item.candidate.id);
    if (novel && novelLibraryState) {
      const chapters = novelLibraryState.chapters
        .filter((chapter) => chapter.novelId === novel.id)
        .sort((a, b) => a.order - b.order)
        .map((chapter) => ({ ...chapter, id: chapter.id, novelId: novel.id }));
      setActiveNovelDetail({
        novel: {
          ...novel,
          sourceId: novel.source.sourceId ?? novel.source.pluginId ?? "unknown",
          chapters,
        },
        inLibrary: true,
      });
      return;
    }

    const novelSourceResult = searchNovelSourceByCandidateId.get(item.candidate.id);
    if (novelSourceResult) {
      const source = searchNovelSourceById.get(novelSourceResult.sourceId);
      if (!source) return;
      await openNovelSourceResult(source, novelSourceResult);
      return;
    }

    const book = searchBookByCandidateId.get(item.candidate.id);
    if (book) {
      setNavPage("library");
      setActiveBookId(book.id);
      return;
    }

    const hardcoverProvider = item.candidate.providers.find((provider) => provider.providerId === "hardcover" && provider.remoteId);
    if (hardcoverProvider) {
      const titleKey = recommendationTitleKey(item.candidate.title, "novel");
      const sourceResult = searchNovelSourcePool.find((result) => recommendationTitleKey(result.title, "novel") === titleKey);
      if (sourceResult) {
        const source = searchNovelSourceById.get(sourceResult.sourceId);
        if (source) {
          await openNovelSourceResult(source, sourceResult);
          return;
        }
      }

      const hardcoverRecord = searchHardcoverRecords.find((record) => String(record.bookId) === hardcoverProvider.remoteId);
      const linkedNovelId = hardcoverRecord?.sourceNovelId ?? null;
      const linkedNovel = linkedNovelId
        ? novelLibraryState?.entries.find((entry) => entry.id === linkedNovelId)
        : null;
      if (linkedNovel && novelLibraryState) {
        const chapters = novelLibraryState.chapters
          .filter((chapter) => chapter.novelId === linkedNovel.id)
          .sort((a, b) => a.order - b.order)
          .map((chapter) => ({ ...chapter, id: chapter.id, novelId: linkedNovel.id }));
        setActiveNovelDetail({
          novel: {
            ...linkedNovel,
            sourceId: linkedNovel.source.sourceId ?? linkedNovel.source.pluginId ?? "unknown",
            chapters,
          },
          inLibrary: true,
        });
        return;
      }

      const metadataOnlyDetail: ActiveNovelDetailState = {
        novel: {
          id: `hardcover:${hardcoverProvider.remoteId}`,
          sourceId: "hardcover",
          title: item.candidate.title,
          path: `hardcover:${hardcoverProvider.remoteId}`,
          coverUrl: item.candidate.coverUrl ?? null,
          author: item.candidate.alternativeTitles?.join(", ") || null,
          description: null,
          status: item.candidate.status ?? null,
          tags: item.candidate.tags,
          chapterCount: 0,
          chapters: [],
          source: {
            repositoryUrl: "https://hardcover.app",
            repositoryName: "Hardcover",
            pluginId: "hardcover",
            pluginName: "Hardcover",
            pluginVersion: null,
            sourceId: "hardcover",
            sourceName: "Hardcover",
            lang: null,
          },
        },
        inLibrary: false,
        metadataOnly: true,
      };
      setActiveNovelDetail(metadataOnlyDetail);
      return;
    }

    // The Kitsu catalog is not a readable source, so its novels go to the title search below.
    const sourceProvider = item.candidate.providers.find((provider) => provider.kind === "source" && provider.providerId !== "kitsu-catalog");
    if (sourceProvider) {
      activeBrowseTab = "source";
      src_browseQuery = item.candidate.title;
      src_submitted = "";
      addToast({ kind: "info", title: translate("ui_openItFromItsSource"), body: translate("ui_searchIsReadyInSourcesForThisRecommendation") });
      return;
    }

    searchQuery = item.candidate.title;
    kw_query = item.candidate.title;
    activeBrowseTab = "keyword";
    void kwDoSearch(item.candidate.title);
  }

  $effect(() => {
    const _activeTags = tag_activeTags;
    const _tagMode    = tag_tagMode;
    untrack(() => tagFetchLocal(_activeTags, _tagMode));
  });

  let tag_autoSearchFired = $state(false);
  $effect(() => {
    if (!tag_loadingLocal && tag_activeTags.length > 0 && !tag_autoSearchFired && !tag_searchSources && !loadingSources) {
      if (tag_localResults.length < 20) {
        untrack(() => { tag_autoSearchFired = true; tag_searchSources = true; });
      }
    }
  });
  $effect(() => { const _ = tag_activeTags; untrack(() => { tag_autoSearchFired = false; }); });
  $effect(() => {
    const blockedTags = store.settings.filterBlockedTags ? (store.settings.nsfwFilteredTags ?? []) : [];
    if (blockedTags.length === 0 || tag_activeTags.length === 0) return;
    const visibleTags = tag_activeTags.filter((tag) => !genreMatchesBlockedTag(tag, blockedTags));
    if (visibleTags.length !== tag_activeTags.length) {
      untrack(() => {
        tag_srcNextPage = new Map();
        tag_sourceResults = [];
        tag_activeTags = visibleTags;
      });
    }
  });
  $effect(() => {
    if (tag_searchSources && tag_activeTags.length > 0 && !loadingSources) {
      const tags = tag_activeTags;
      untrack(() => tagFetchSources(tags));
    }
  });

  async function tagFetchLocal(activeTags: string[], tagMode: TagMode) {
    if (activeTags.length === 0) {
      tag_localResults = []; tag_totalCount = 0; tag_localHasNext = false; tag_localOffset = 0;
      return;
    }
    tag_abortLocal?.abort();
    const ctrl = new AbortController();
    tag_abortLocal = ctrl;
    tag_localResults = []; tag_totalCount = 0; tag_localOffset = 0; tag_localHasNext = false;
    tag_loadingLocal = true;
    gql<{ mangas: { nodes: Manga[]; pageInfo: { hasNextPage: boolean }; totalCount: number } }>(
      MANGAS_BY_GENRE,
      { filter: buildGenreFilter(activeTags, tagMode), first: (store.settings.renderLimit ?? 48), offset: 0 },
      ctrl.signal,
    ).then((d) => {
      if (ctrl.signal.aborted) return;
      const nsfwFilter = (m: Manga) => !shouldHideNsfw(m, store.settings);
      tag_localResults  = d.mangas.nodes.filter(nsfwFilter);
      tag_totalCount    = d.mangas.totalCount;
      tag_localHasNext  = d.mangas.pageInfo.hasNextPage;
      tag_localOffset   = (store.settings.renderLimit ?? 48);
    }).catch((e: any) => {
      if (e?.name !== "AbortError") console.error(e);
    }).finally(() => {
      if (!ctrl.signal.aborted) tag_loadingLocal = false;
    });
  }

  async function tagFetchSources(activeTags: string[]) {
    tag_abortSource?.abort();
    const ctrl = new AbortController();
    tag_abortSource = ctrl;
    tag_srcNextPage       = new Map();
    tag_loadingSourceSearch = true;
    const sources    = dedupeSources(allSources, preferredLang);
    const primaryTag = getGenreSearchTerm(activeTags[0]);
    for (const src of sources) tag_srcNextPage.set(src.id, -1);
    runConcurrent(sources, async (src) => {
      if (ctrl.signal.aborted) return;
      const ps      = getPageSet(src.id, "SEARCH", activeTags);
      const pageKey = CACHE_KEYS.sourceMangaPage(src.id, "SEARCH", 1, activeTags);
      const result = await cache
        .get<{ mangas: Manga[]; hasNextPage: boolean }>(
          pageKey,
            () => searchSourceManga(
              { source: src.id, type: "SEARCH", page: 1, query: primaryTag }, ctrl.signal,
            ).then((d) => d.fetchSourceManga),
        )
        .catch((e: any) => { if (e?.name !== "AbortError") console.error(e); return null; });
      if (!result || ctrl.signal.aborted) return;
      ps.add(1);
      tag_srcNextPage.set(src.id, result.hasNextPage ? 2 : -1);
      tag_srcNextPage = new Map(tag_srcNextPage);
      const matching = withMangaSourceMetadata((activeTags.length > 1
        ? result.mangas.filter((m) => matchesAllTags(m, activeTags))
        : result.mangas
      ).filter((m) => !shouldHideNsfw(m, store.settings)), src);
      if (matching.length > 0) {
        tag_sourceResults = dedupeMangaByTitle(dedupeMangaById([...tag_sourceResults, ...matching]), store.settings.mangaLinks);
        tag_loadingSourceSearch = false;
      }
    }, ctrl.signal).finally(() => {
      if (!ctrl.signal.aborted) tag_loadingSourceSearch = false;
    });
  }

  async function tagLoadMoreLocal() {
    if (tag_loadingMoreLocal || !tag_localHasNext) return;
    tag_loadingMoreLocal = true;
    tag_abortLocal?.abort();
    const ctrl = new AbortController();
    tag_abortLocal = ctrl;
    try {
      const d = await gql<{ mangas: { nodes: Manga[]; pageInfo: { hasNextPage: boolean } } }>(
        MANGAS_BY_GENRE,
        { filter: buildGenreFilter(tag_activeTags, tag_tagMode), first: (store.settings.renderLimit ?? 48), offset: tag_localOffset },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      const nsfwFilter = (m: Manga) => !shouldHideNsfw(m, store.settings);
      tag_localResults = dedupeMangaByTitle(
        dedupeMangaById([...tag_localResults, ...d.mangas.nodes.filter(nsfwFilter)]),
        store.settings.mangaLinks,
      );
      tag_localHasNext  = d.mangas.pageInfo.hasNextPage;
      tag_localOffset  += (store.settings.renderLimit ?? 48);
    } catch (e: any) {
      if (e?.name !== "AbortError") console.error(e);
    } finally {
      if (!ctrl.signal.aborted) tag_loadingMoreLocal = false;
    }
  }

  async function tagLoadMoreSource() {
    if (tag_loadingMoreSource || !tag_sourceHasMore) return;
    tag_loadingMoreSource = true;
    tag_abortSource?.abort();
    const ctrl = new AbortController();
    tag_abortSource = ctrl;
    const sources    = dedupeSources(allSources, preferredLang).filter((src) => (tag_srcNextPage.get(src.id) ?? -1) > 0);
    const primaryTag = getGenreSearchTerm(tag_activeTags[0]);
    try {
      await runConcurrent(sources, async (src) => {
        const page    = tag_srcNextPage.get(src.id)!;
        if (ctrl.signal.aborted) return;
        const ps      = getPageSet(src.id, "SEARCH", tag_activeTags);
        const pageKey = CACHE_KEYS.sourceMangaPage(src.id, "SEARCH", page, tag_activeTags);
        const result = await cache
          .get<{ mangas: Manga[]; hasNextPage: boolean }>(
            pageKey,
            () => searchSourceManga(
              { source: src.id, type: "SEARCH", page, query: primaryTag }, ctrl.signal,
            ).then((d) => d.fetchSourceManga),
          )
          .catch((e: any) => { if (e?.name !== "AbortError") tag_srcNextPage.set(src.id, -1); return null; });
        if (!result || ctrl.signal.aborted) return;
        ps.add(page);
        tag_srcNextPage.set(src.id, result.hasNextPage ? page + 1 : -1);
        tag_srcNextPage = new Map(tag_srcNextPage);
        const matching = withMangaSourceMetadata((tag_activeTags.length > 1
          ? result.mangas.filter((m) => matchesAllTags(m, tag_activeTags))
          : result.mangas
        ).filter((m) => !shouldHideNsfw(m, store.settings)), src);
        if (matching.length > 0) {
          tag_sourceResults = dedupeMangaByTitle(dedupeMangaById([...tag_sourceResults, ...matching]), store.settings.mangaLinks);
        }
      }, ctrl.signal);
    } finally {
      if (!ctrl.signal.aborted) tag_loadingMoreSource = false;
    }
  }

  function tagToggleTag(tag: string) {
    tag_srcNextPage   = new Map();
    tag_sourceResults = [];
    tag_activeTags    = tag_activeTags.includes(tag)
      ? tag_activeTags.filter((t) => t !== tag)
      : [...tag_activeTags, tag];
  }

  function cycleDiscoverGenre(tag: string) {
    tag_srcNextPage = new Map();
    tag_sourceResults = [];
    if (tag_activeTags.includes(tag)) {
      tag_activeTags = tag_activeTags.filter((genre) => genre !== tag);
      tag_excludedTags = [...tag_excludedTags, tag];
    } else if (tag_excludedTags.includes(tag)) {
      tag_excludedTags = tag_excludedTags.filter((genre) => genre !== tag);
    } else {
      tag_activeTags = [...tag_activeTags, tag];
    }
  }

  function tagToggleSearchSources() {
    tag_searchSources = !tag_searchSources;
    if (tag_searchSources && tag_activeTags.length > 0 && !loadingSources) {
      tagFetchSources(tag_activeTags);
    }
  }

  function selectCatalogFeed(feed: CatalogFeed) {
    catalogFeed = feed;
    browseTab = "featured";
  }

  function resetBrowseSidebarFilters() {
    catalogFeed = "all";
    includeInLibrary = true;
    discoverSelectedSource = "";
    discoverSelectedTracker = null;
    resetTrackerCatalogState();
    src_selectedLang = "all";
    tag_activeTags = [];
    tag_excludedTags = [];
    tag_tagFilter = "";
    catalogGenresOpen = false;
    catalogSourcePickerOpen = false;
    catalogLanguagePickerOpen = false;
    catalogTrackingPickerOpen = false;
    catalogMoreOpen = false;
  }

  function closeCatalogPickers() {
    catalogGenresOpen = false;
    catalogSourcePickerOpen = false;
    catalogLanguagePickerOpen = false;
    catalogTrackingPickerOpen = false;
    catalogMoreOpen = false;
  }

  function resetTrackerCatalogState() {
    trackerCatalogResults = [];
    trackerCatalogLoading = false;
    trackerCatalogLoadingMore = false;
    trackerCatalogPage = 1;
    trackerCatalogLoadedKey = "";
    trackerCatalogError = "";
  }

  function handleBrowsePointerDown(event: PointerEvent) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.closest(".browsePickerField")) {
      closeCatalogPickers();
      return;
    }
    if (!target.closest(".browseLanguageField")) catalogLanguagePickerOpen = false;
    if (!target.closest(".browseSourceField")) catalogSourcePickerOpen = false;
    if (!target.closest(".browseTrackingField")) catalogTrackingPickerOpen = false;
    if (!target.closest(".browseGenresField")) catalogGenresOpen = false;
    if (!target.closest(".browseMoreField")) catalogMoreOpen = false;
  }

  onMount(() => {
    const recommendationsTimer = window.setTimeout(() => {
      searchRecommendationsReady = true;
    }, SEARCH_RECOMMENDATIONS_BOOT_DELAY_MS);
    const handleServerReady = () => {
      void refreshSetupState();
      void refreshSources();
      void refreshTrackers();
      void refreshSearchProfileLibrary();
      void refreshSearchTrackRecords();
      void refreshSearchHardcoverRecords();
      void loadNovelLibraryState({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }).then((state) => {
        novelLibraryState = state;
      }).catch(() => {});
    };
    window.addEventListener(SERVER_READY_EVENT, handleServerReady);
    document.addEventListener("pointerdown", handleBrowsePointerDown);
    return () => {
      window.clearTimeout(recommendationsTimer);
      window.removeEventListener(SERVER_READY_EVENT, handleServerReady);
      document.removeEventListener("pointerdown", handleBrowsePointerDown);
    };
  });

  const browseVisibilitySettings = $derived(
    includeNsfwSources ? { ...store.settings, showNsfw: true } : store.settings,
  );
  function toggleIncludeNsfwSources() {
    const nextShowNsfw = !store.settings.showNsfw;
    updateSettings({ showNsfw: nextShowNsfw });
    if (!nextShowNsfw) {
      const adultGenres = new Set(ADULT_GENRES.map((genre) => genre.toLowerCase()));
      tag_activeTags = tag_activeTags.filter((tag) => !adultGenres.has(tag.toLowerCase()));
    }
  }

  function shouldShowCatalogManga(manga: Manga) {
    return includeInLibrary || !manga.inLibrary;
  }

  const catalogActiveSummary = $derived.by(() => {
    if (!tag_activeTags.length) return $_("library_collections_all");
    if (tag_activeTags.length === 1) return tag_activeTags[0];
    return $_("browse_tagsSummary", { count: tag_activeTags.length, mode: tag_tagMode });
  });

  let src_selectedLang  = $state("all");
  let src_activeSource: Source | null = $state(null);
  let src_activeNovelSource: InstalledNovelSourceDescriptor | null = $state(null);
  let src_browseResults: Manga[]       = $state([]);
  let src_novelBrowseResults: NovelSourceSearchResult[] = $state([]);
  let src_loadingBrowse                = $state(false);
  let src_browseError: string | null   = $state(null);
  let src_browseQuery                  = $state("");
  let src_submitted                    = $state("");
  let src_hasNextPage                  = $state(false);
  let src_currentPage                  = $state(1);
  let src_abortCtrl: AbortController | null = null;
  let src_openingNovelPath: string | null = $state(null);

  const src_mangaSources = $derived.by<BrowseSourceEntry[]>(() =>
    allSources.map((source) => ({
      id: source.id,
      name: source.name,
      displayName: source.displayName,
      lang: source.lang,
      iconUrl: source.iconUrl,
      isNsfw: source.isNsfw,
      contentKind: "manga" as const,
      mangaSource: source,
    })),
  );

  function sourceBrowseErrorBody(error: unknown, contentKind: "manga" | "novels") {
    const message = sourceAccessErrorMessage(error);
    const challenge = contentKind === "manga"
      ? isConfirmedAntibotChallengeMessage(message)
      : isSourceChallengeMessage(message);
    if (!challenge) return message;
    return store.settings.flareSolverrEnabled
      ? translate("browse_challengeStillBlocked")
      : translate("browse_challengeNeedsFlaresolverr");
  }

  const src_novelSources = $derived.by<BrowseSourceEntry[]>(() =>
    [
      ...allNovelSources.filter((source) => source.enabled).map((source) => ({
      id: source.pluginId,
      name: source.name,
      displayName: source.name,
      lang: source.lang,
      iconUrl: source.iconUrl,
      isNsfw: false,
      contentKind: "novels" as const,
      novelSource: source,
      })),
      {
        id: "hardcover",
        name: "Hardcover",
        displayName: "Hardcover",
        lang: "all",
        iconUrl: hardcoverLogo,
        isNsfw: false,
        contentKind: "hardcover" as const,
      },
    ],
  );

  const src_catalogSources = $derived<BrowseSourceEntry[]>(
    activeContentType === "novels" ? src_novelSources : src_mangaSources,
  );

  const src_availableLangs = $derived(Array.from(new Set<string>(
    src_catalogSources.map((s) => s.lang).filter((lang) => lang && lang !== "all"),
  )).sort());

  $effect(() => {
    if (!src_catalogSources.length) return;
    const langs = new Set(src_catalogSources.map((s) => s.lang));
    if (src_selectedLang !== "all" && !langs.has(src_selectedLang)) {
      src_selectedLang = langs.has(preferredLang) ? preferredLang : "all";
    }
  });

  const src_visibleSources = $derived.by<BrowseSourceEntry[]>(() => {
    let sources = activeContentType === "novels"
      ? src_novelSources.filter((entry) => entry.contentKind === "novels" || entry.contentKind === "hardcover")
      : src_mangaSources.filter((entry) =>
          entry.contentKind === "manga"
          && entry.mangaSource
          && !shouldHideSource(entry.mangaSource, browseVisibilitySettings),
        );
    if (src_selectedLang !== "all") {
      return sources.filter((s) => s.lang === src_selectedLang || s.contentKind === "hardcover");
    }
    const map = new Map<string, BrowseSourceEntry>();
    for (const source of sources) {
      const key = source.name;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, source);
        continue;
      }
      if (source.lang === preferredLang || (existing.lang !== preferredLang && source.lang < existing.lang)) {
        map.set(key, source);
      }
    }
    return Array.from(map.values());
  });
  const discoverFocusedSource = $derived(src_visibleSources.find((source) => source.id === discoverSelectedSource));
  const trackingFilterOptions = $derived.by(() => allTrackers.filter((tracker) => tracker.isLoggedIn));
  const discoverFocusedTracker = $derived(
    trackingFilterOptions.find((tracker) => tracker.id === discoverSelectedTracker),
  );
  const discoverFeedSources = $derived.by<BrowseSourceEntry[]>(() => {
    const limit = activeContentType === "novels" ? 4 : 12;
    if (!discoverFocusedSource) return src_visibleSources.slice(0, limit);
    return [
      discoverFocusedSource,
      ...src_visibleSources.filter((source) => source.id !== discoverFocusedSource.id),
    ].slice(0, limit);
  });
  const searchRecommendationSourcePool = $derived.by<BrowseSourceEntry[]>(() => {
    if (activeBrowseTab === "keyword" && activeContentType === "novels") {
      const sources = src_novelSources.filter((source) =>
        source.contentKind === "novels"
        && source.novelSource
        && (src_selectedLang === "all" || source.lang === src_selectedLang),
      );
      return interleaveNovelRecommendationSources(sources);
    }

    const sources = activeBrowseTab === "keyword"
      ? src_visibleSources.filter((source) => source.contentKind !== "hardcover")
      : src_visibleSources;
    if (activeBrowseTab === "keyword" || !discoverFocusedSource) return sources;
    return [
      discoverFocusedSource,
      ...sources.filter((source) => source.id !== discoverFocusedSource.id),
    ];
  });

  function searchRecommendationSourceRequest(logicalPage: number) {
    const batchSize = activeContentType === "novels" ? SEARCH_SEED_SOURCE_LIMIT_NOVELS : SEARCH_SEED_SOURCE_LIMIT_MANGA;
    const pool = searchRecommendationSourcePool;
    if (pool.length <= batchSize) {
      return { sources: pool, sourcePage: Math.max(1, logicalPage) };
    }

    const batchCount = Math.ceil(pool.length / batchSize);
    const safePage = Math.max(1, logicalPage);
    const batchIndex = (safePage - 1) % batchCount;
    const sourcePage = Math.floor((safePage - 1) / batchCount) + 1;
    const start = batchIndex * batchSize;
    return {
      sources: pool.slice(start, start + batchSize),
      sourcePage,
    };
  }

  async function refreshSearchSourceSeeds(key: string, sources: BrowseSourceEntry[]) {
    searchSourceSeedAbortCtrl?.abort();
    const ctrl = new AbortController();
    const visibilitySettings = browseVisibilitySettings;
    const mangaLinks = store.settings.mangaLinks;
    untrack(() => {
      searchSourceSeedAbortCtrl = ctrl;
      searchSourceSeedKey = key;
      searchSourceSeedLoading = true;
      searchSourceSeedFetchedAt = Date.now();
      searchFreshSourceSeedResults = [];
      searchMangaSeedAutofillKey = key;
      searchMangaSeedAutofillPage = 1;
      searchMangaSeedAutofillLoading = false;
      searchMangaSeedAutofillExhausted = false;
    });
    const fallbackTerms = ["action", "fantasy", "adventure", "romance"];

    try {
      let collected: Manga[] = [];
      const publishPartial = (incoming: Manga[]) => {
        if (searchSourceSeedKey !== key || ctrl.signal.aborted || incoming.length === 0) return;
        collected = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
          dedupeMangaById([...collected, ...incoming]),
          mangaLinks,
        )));
        untrack(() => {
          searchSourceSeedResults = collected;
        });
      };

      const settled = await Promise.allSettled(sources.map(async (entry) => {
        if (!entry.mangaSource || ctrl.signal.aborted) return [] as Manga[];
        try {
          const data = await searchSourceManga(
            { source: entry.mangaSource.id, type: "POPULAR", page: 1, query: null },
            ctrl.signal,
          );
          const popular = withMangaSourceMetadata(
            data.fetchSourceManga.mangas.filter((manga) => !shouldHideNsfw(manga, visibilitySettings)),
            entry,
          );
          if (popular.length > 0) {
            publishPartial(popular);
            return popular;
          }
        } catch (error) {
          if (ctrl.signal.aborted) return [] as Manga[];
          logSearchRecommendationSourceIssue("popular recommendations", entry.displayName, error);
        }

        for (const term of fallbackTerms) {
          if (ctrl.signal.aborted) return [] as Manga[];
          const fallback = await fetchSourceMangaSearchWithFallback({
            sourceId: entry.mangaSource.id,
            query: term,
            signal: ctrl.signal,
          });
          const visible = withMangaSourceMetadata(
            fallback.filter((manga) => !shouldHideNsfw(manga, visibilitySettings)),
            entry,
          );
          if (visible.length > 0) {
            publishPartial(visible);
            return visible;
          }
        }

        return [] as Manga[];
      }));

      if (searchSourceSeedKey !== key || ctrl.signal.aborted) return;
      const incoming = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      const nextResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
        dedupeMangaById([...collected, ...incoming]),
        mangaLinks,
      )));
      untrack(() => {
        searchSourceSeedResults = nextResults;
      });

      const latestSources = sources;
      const latestSettled = await Promise.allSettled(latestSources.map(async (entry) => {
        if (!entry.mangaSource || ctrl.signal.aborted) return [] as Manga[];
        const data = await searchSourceManga(
          { source: entry.mangaSource.id, type: "LATEST", page: 1, query: null },
          ctrl.signal,
        );
        return withMangaSourceMetadata(
          data.fetchSourceManga.mangas.filter((manga) => !shouldHideNsfw(manga, visibilitySettings)),
          entry,
        );
      }));
      if (searchSourceSeedKey !== key || ctrl.signal.aborted) return;
      const latestIncoming = latestSettled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      const nextFreshResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
        dedupeMangaById(latestIncoming),
        mangaLinks,
      )));
      const nextCombinedResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
        dedupeMangaById([...nextResults, ...nextFreshResults]),
        mangaLinks,
      )));
      untrack(() => {
        searchFreshSourceSeedResults = nextFreshResults;
        searchSourceSeedResults = nextCombinedResults;
      });
    } catch (error) {
      if (searchSourceSeedKey !== key || ctrl.signal.aborted) return;
      console.error(error);
      untrack(() => {
        searchSourceSeedResults = [];
        searchFreshSourceSeedResults = [];
      });
    } finally {
      if (searchSourceSeedKey === key && searchSourceSeedAbortCtrl === ctrl) {
        untrack(() => {
          searchSourceSeedLoading = false;
        });
      }
    }
  }

  async function loadMangaSearchSeedAutofill(key: string) {
    if (activeContentType !== "manga" || activeBrowseTab !== "keyword" || kw_submitted || discoverFocusedTracker) return;
    if (searchSourceSeedLoading || searchMangaSeedAutofillLoading || searchMangaSeedAutofillExhausted) return;

    if (searchMangaSeedAutofillKey !== key) {
      searchMangaSeedAutofillKey = key;
      searchMangaSeedAutofillPage = 1;
      searchMangaSeedAutofillExhausted = false;
    }

    const nextPage = searchMangaSeedAutofillPage + 1;
    if (nextPage > SEARCH_RECOMMENDATION_AUTOFILL_PAGE_LIMIT) {
      searchMangaSeedAutofillExhausted = true;
      return;
    }

    const request = searchRecommendationSourceRequest(nextPage);
    const sources = request.sources;
    if (sources.length === 0) {
      searchMangaSeedAutofillExhausted = true;
      return;
    }

    const visibilitySettings = browseVisibilitySettings;
    const mangaLinks = store.settings.mangaLinks;
    const previousSeedCount = searchSourceSeedResults.length;
    const previousFreshCount = searchFreshSourceSeedResults.length;
    searchMangaSeedAutofillLoading = true;

    const fetchSourcePage = async (entry: BrowseSourceEntry, type: "POPULAR" | "LATEST") => {
      if (!entry.mangaSource) return [] as Manga[];
      try {
        const data = await searchSourceManga(
          { source: entry.mangaSource.id, type, page: request.sourcePage, query: null },
        );
        const visible = withMangaSourceMetadata(
          data.fetchSourceManga.mangas.filter((manga) => !shouldHideNsfw(manga, visibilitySettings)),
          entry,
        );
        if (visible.length > 0 || type === "LATEST") return visible;
      } catch (error) {
        logSearchRecommendationSourceIssue(`${type.toLowerCase()} recommendations page ${request.sourcePage}`, entry.displayName, error);
      }

      return [] as Manga[];
    };

    try {
      const [popularSettled, latestSettled] = await Promise.all([
        Promise.allSettled(sources.map((entry) => fetchSourcePage(entry, "POPULAR"))),
        Promise.allSettled(sources.map((entry) => fetchSourcePage(entry, "LATEST"))),
      ]);
      if (searchMangaSeedAutofillKey !== key) return;

      const popularIncoming = popularSettled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      const latestIncoming = latestSettled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      if (popularIncoming.length === 0 && latestIncoming.length === 0) {
        searchMangaSeedAutofillPage = nextPage;
        if (nextPage >= SEARCH_RECOMMENDATION_MANGA_AUTOFILL_DUPLICATE_RETRY_LIMIT) {
          searchMangaSeedAutofillExhausted = true;
        }
        return;
      }

      const nextFreshResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
        dedupeMangaById([...searchFreshSourceSeedResults, ...latestIncoming]),
        mangaLinks,
      )));
      const nextSeedResults = capMangaRecommendationSeeds(balanceMangaBySource(dedupeMangaByTitle(
        dedupeMangaById([...searchSourceSeedResults, ...popularIncoming, ...nextFreshResults]),
        mangaLinks,
      )));

      searchFreshSourceSeedResults = nextFreshResults;
      searchSourceSeedResults = nextSeedResults;
      searchSourceSeedFetchedAt = searchSourceSeedFetchedAt ?? Date.now();
      searchMangaSeedAutofillPage = nextPage;

      if (nextSeedResults.length <= previousSeedCount && nextFreshResults.length <= previousFreshCount) {
        if (nextPage >= SEARCH_RECOMMENDATION_MANGA_AUTOFILL_DUPLICATE_RETRY_LIMIT) {
          searchMangaSeedAutofillExhausted = true;
        }
      }
    } catch (error) {
      console.warn("Could not autofill manga search recommendations.", error);
      searchMangaSeedAutofillPage = nextPage;
    } finally {
      searchMangaSeedAutofillLoading = false;
    }
  }

  async function fetchNovelRecommendationSourcePage(
    entry: BrowseSourceEntry,
    pageNo: number,
    scopeInput: { profileId: string | null; serverUrl: string | null },
    fallbackTerms: string[],
  ): Promise<NovelSourceSearchResult[]> {
    if (!entry.novelSource) return [];
    const popular = await withSoftTimeout(
      browseInstalledNovelSource(scopeInput, entry.novelSource.pluginId, pageNo),
      NOVEL_SOURCE_REQUEST_TIMEOUT_MS,
      [] as NovelSourceSearchResult[],
    );
    let collected = dedupeNovelSourceResults(popular);
    if (collected.length >= SEARCH_RECOMMENDATION_LIMIT_STEP) return collected;

    if (pageNo === 1) {
      const nextPageSettled = await Promise.allSettled([2, 3].map((nextPage) =>
        withSoftTimeout(
          browseInstalledNovelSource(scopeInput, entry.novelSource!.pluginId, nextPage),
          NOVEL_SOURCE_REQUEST_TIMEOUT_MS,
          [] as NovelSourceSearchResult[],
        ),
      ));
      collected = dedupeNovelSourceResults([
        ...collected,
        ...nextPageSettled.flatMap((result) => result.status === "fulfilled" ? result.value : []),
      ]);
      if (collected.length >= SEARCH_RECOMMENDATION_LIMIT_STEP) return collected;
    }

    const terms = novelSourceLocalizedFallbackTerms(entry, fallbackTerms);
    const fallbackSettled = await Promise.allSettled(terms.map((term) =>
      withSoftTimeout(
        searchInstalledNovelSource(scopeInput, entry.novelSource!.pluginId, term, pageNo),
        NOVEL_SOURCE_REQUEST_TIMEOUT_MS,
        [] as NovelSourceSearchResult[],
      ),
    ));
    const fallbackResults = fallbackSettled.flatMap((result) =>
      result.status === "fulfilled" ? result.value : [],
    );
    return dedupeNovelSourceResults([
      ...collected,
      ...fallbackResults,
    ]).slice(0, Math.max(SEARCH_RECOMMENDATION_LIMIT_STEP, collected.length));
  }

  async function loadNovelSearchSeedAutofill(key: string) {
    if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted || discoverFocusedTracker) return;
    if (searchSourceSeedLoading || searchNovelSeedAutofillLoading || searchNovelSeedAutofillExhausted) return;

    if (searchNovelSeedAutofillKey !== key) {
      searchNovelSeedAutofillKey = key;
      searchNovelSeedAutofillPage = 1;
      searchNovelSeedAutofillExhausted = false;
    }

    const nextPage = searchNovelSeedAutofillPage + 1;
    if (nextPage > SEARCH_RECOMMENDATION_AUTOFILL_PAGE_LIMIT) {
      searchNovelSeedAutofillExhausted = true;
      return;
    }

    const request = searchRecommendationSourceRequest(nextPage);
    const sources = request.sources;
    if (sources.length === 0) {
      searchNovelSeedAutofillExhausted = true;
      return;
    }

    const scopeInput = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };
    const fallbackTerms = novelRecommendationFallbackTerms();
    const previousCount = searchNovelSourceSeedResults.length;
    searchNovelSeedAutofillLoading = true;

    const fetchNovelSourcePage = (entry: BrowseSourceEntry) =>
      fetchNovelRecommendationSourcePage(entry, request.sourcePage, scopeInput, fallbackTerms);

    try {
      const settled = await Promise.allSettled(sources.map(fetchNovelSourcePage));
      if (searchNovelSeedAutofillKey !== key) return;
      const incoming = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      searchNovelSeedAutofillPage = nextPage;

      if (incoming.length === 0) {
        if (nextPage >= SEARCH_RECOMMENDATION_DUPLICATE_PAGE_RETRY_LIMIT) {
          searchNovelSeedAutofillExhausted = true;
        }
        return;
      }

      const nextResults = capNovelRecommendationSeeds(balanceNovelSourceResults(dedupeNovelSourceResults([
        ...searchNovelSourceSeedResults,
        ...incoming,
      ])));
      searchNovelSourceSeedResults = nextResults;

      if (nextResults.length <= previousCount && nextPage >= SEARCH_RECOMMENDATION_DUPLICATE_PAGE_RETRY_LIMIT) {
        searchNovelSeedAutofillExhausted = true;
      }
    } catch (error) {
      console.warn("Could not autofill novel search recommendations.", error);
      searchNovelSeedAutofillPage = nextPage;
    } finally {
      searchNovelSeedAutofillLoading = false;
    }
  }

  async function refreshSearchNovelSourceSeeds(key: string, sources: BrowseSourceEntry[]) {
    searchSourceSeedAbortCtrl?.abort();
    const ctrl = new AbortController();
    untrack(() => {
      searchSourceSeedAbortCtrl = ctrl;
      searchSourceSeedKey = key;
      searchSourceSeedLoading = true;
    });
    const fallbackTerms = novelRecommendationFallbackTerms();
    const scopeInput = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };

    try {
      let collected: NovelSourceSearchResult[] = [];
      const publishPartial = (incoming: NovelSourceSearchResult[]) => {
        if (searchSourceSeedKey !== key || ctrl.signal.aborted || incoming.length === 0) return;
        collected = capNovelRecommendationSeeds(balanceNovelSourceResults(dedupeNovelSourceResults([
          ...collected,
          ...incoming,
        ])));
        untrack(() => {
          searchNovelSourceSeedResults = collected;
          searchSourceSeedLoading = false;
        });
      };

      const incoming: NovelSourceSearchResult[] = [];
      for (let start = 0; start < sources.length; start += SEARCH_SEED_SOURCE_LIMIT_NOVELS) {
        if (searchSourceSeedKey !== key || ctrl.signal.aborted) return;
        const batch = sources.slice(start, start + SEARCH_SEED_SOURCE_LIMIT_NOVELS);
        const settled = await Promise.allSettled(batch.map(async (entry) => {
          if (!entry.novelSource || ctrl.signal.aborted) return [] as NovelSourceSearchResult[];
          const popular = await fetchNovelRecommendationSourcePage(entry, 1, scopeInput, fallbackTerms);
          if (ctrl.signal.aborted) return [] as NovelSourceSearchResult[];
          if (popular.length > 0) {
            publishPartial(popular);
            return popular;
          }

          return [] as NovelSourceSearchResult[];
        }));
        incoming.push(...settled.flatMap((result) => result.status === "fulfilled" ? result.value : []));
        if (incoming.length >= SEARCH_RECOMMENDATION_NOVEL_SEED_CAP) break;
      }

      if (searchSourceSeedKey !== key || ctrl.signal.aborted) return;
      if (incoming.length === 0) {
        for (let start = 0; start < sources.length; start += SEARCH_SEED_SOURCE_LIMIT_NOVELS) {
          if (searchSourceSeedKey !== key || ctrl.signal.aborted) return;
          const batch = sources.slice(start, start + SEARCH_SEED_SOURCE_LIMIT_NOVELS);
          const fallbackSettled = await Promise.allSettled(batch.map(async (entry) => {
            if (!entry.novelSource || ctrl.signal.aborted) return [] as NovelSourceSearchResult[];
            const sourceFallbacks: NovelSourceSearchResult[] = [];
            for (const term of fallbackTerms) {
              if (ctrl.signal.aborted) return sourceFallbacks;
              const fallback = await withSoftTimeout(
                searchInstalledNovelSource(scopeInput, entry.novelSource.pluginId, term, 1),
                NOVEL_SOURCE_REQUEST_TIMEOUT_MS,
                [] as NovelSourceSearchResult[],
              );
              if (fallback.length > 0) {
                sourceFallbacks.push(...fallback);
                publishPartial(fallback);
              }
              if (sourceFallbacks.length >= SEARCH_RECOMMENDATION_LIMIT_STEP) break;
            }
            return sourceFallbacks;
          }));
          incoming.push(...fallbackSettled.flatMap((result) => result.status === "fulfilled" ? result.value : []));
          if (incoming.length > 0) break;
        }
      }
      untrack(() => {
        searchNovelSourceSeedResults = capNovelRecommendationSeeds(balanceNovelSourceResults(dedupeNovelSourceResults([
          ...collected,
          ...incoming,
        ])));
      });
    } catch (error) {
      if (searchSourceSeedKey !== key || ctrl.signal.aborted) return;
      console.error(error);
      untrack(() => {
        searchNovelSourceSeedResults = [];
      });
    } finally {
      if (searchSourceSeedKey === key && searchSourceSeedAbortCtrl === ctrl) {
        untrack(() => {
          searchSourceSeedLoading = false;
        });
      }
    }
  }

  function novelDetailTags(detail: NovelDetailRecord) {
    return mergeRecommendationTags(detail.tags ?? [], [
      detail.status ?? "",
    ]);
  }

  function novelDetailUpdatedAtMs(detail: NovelDetailRecord) {
    const chapterTimes = (detail.chapters ?? [])
      .map((chapter) => normalizeTimestampMs(chapter.releaseTime))
      .filter((value): value is number => Number.isFinite(value ?? NaN) && (value ?? 0) > 0);
    return Math.max(0, ...chapterTimes) || null;
  }

  function normalizeTimestampMs(value: number | null | undefined) {
    if (!Number.isFinite(value ?? NaN) || !value) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }

  async function refreshSearchNovelDetailTags(key: string, results: NovelSourceSearchResult[]) {
    const runId = ++searchNovelDetailTagsRun;
    const missing = results.filter((result) => !searchNovelDetailTagsByKey.has(novelSourceResultKey(result)));
    if (missing.length === 0) {
      searchNovelDetailTagsKey = key;
      return;
    }

    searchNovelDetailTagsKey = key;
    const scopeInput = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };
    const ctrl = new AbortController();
    const nextTags = new Map<string, string[]>();
    const nextUpdatedAt = new Map<string, number>();
    await runConcurrentLimited(missing, NOVEL_DETAIL_ENRICHMENT_CONCURRENCY, async (result) => {
      if (searchNovelDetailTagsRun !== runId) {
        ctrl.abort();
        return;
      }
      const source = searchNovelSourceById.get(result.sourceId);
      if (!source) return;
      const detail = await withSoftTimeout(
        readInstalledNovelDetails(scopeInput, source.pluginId, result.path, {
          title: result.title,
          coverUrl: result.coverUrl,
        }),
        NOVEL_DETAIL_ENRICHMENT_TIMEOUT_MS,
        null as NovelDetailRecord | null,
      );
      if (!detail || searchNovelDetailTagsRun !== runId) return;
      const tags = novelDetailTags(detail);
      const updatedAtMs = novelDetailUpdatedAtMs(detail);
      const resultKey = novelSourceResultKey(result);
      if (tags.length > 0) nextTags.set(resultKey, tags);
      if (updatedAtMs) nextUpdatedAt.set(resultKey, updatedAtMs);
    }, ctrl.signal);
    if (searchNovelDetailTagsRun !== runId) return;
    if (nextTags.size > 0) {
      searchNovelDetailTagsByKey = new Map([
        ...searchNovelDetailTagsByKey,
        ...nextTags,
      ]);
    }
    if (nextUpdatedAt.size > 0) {
      searchNovelDetailUpdatedAtByKey = new Map([
        ...searchNovelDetailUpdatedAtByKey,
        ...nextUpdatedAt,
      ]);
    }
  }

  $effect(() => {
    if (!searchRecommendationsReady) return;
    const key = [
      "search-source-seeds",
      searchRuntimeScopeKey,
      activeContentType,
      includeNsfwSources ? "nsfw" : "safe",
      src_selectedLang,
      searchRecommendationSourcePool.map((source) => source.id).join(","),
    ].join("|");

    if (activeBrowseTab !== "keyword" || kw_submitted || discoverFocusedTracker) return;
    const seedSources = activeContentType === "novels"
      ? searchRecommendationSourcePool.slice(0, SEARCH_SEED_SOURCE_LIMIT_NOVELS * 2)
      : searchRecommendationSourceRequest(1).sources;
    if (seedSources.length === 0) {
      untrack(() => {
        resetSearchRecommendationSeedState();
      });
      return;
    }
    if (searchSourceSeedKey === key || searchSourceSeedLoading) return;
    window.setTimeout(() => {
      if (activeContentType === "novels") {
        void refreshSearchNovelSourceSeeds(key, seedSources);
      } else {
        void refreshSearchSourceSeeds(key, seedSources);
      }
    }, activeContentType === "novels" ? 220 : 80);
  });

  $effect(() => {
    if (!searchRecommendationsReady) return;
    if (activeContentType !== "novels" || activeBrowseTab !== "keyword" || kw_submitted) return;
    const candidates = searchNovelSourcePool.slice(0, NOVEL_DETAIL_ENRICHMENT_LIMIT);
    if (candidates.length === 0) return;
    const key = [
      "novel-detail-tags",
      store.runtimeResolvedLocalProfileId,
      store.runtimeServerUrl,
      ...candidates.map(novelSourceResultKey),
    ].join("|");
    if (key === searchNovelDetailTagsKey) return;
    window.setTimeout(() => {
      void refreshSearchNovelDetailTags(key, candidates);
    }, 1800);
  });

  const discoverResultCount = $derived(
    discoverFocusedTracker
      ? trackerCatalogResults.length
      : activeContentType === "novels" ? discoverNovelResults.length : discoverMangaResults.length,
  );
  const discoverSourceLabel = $derived(
    discoverFocusedTracker
      ? $_("browse_trackerCatalog", { name: discoverFocusedTracker.name })
      : discoverFocusedSource
      ? discoverFocusedSource.name
      : discoverFeedSources.length > 1
        ? $_("browse_sourceCount", { count: discoverFeedSources.length })
        : discoverFeedSources[0]?.name ?? $_("ui_allSources"),
  );

  function sourceNameWithoutLanguage(entry: BrowseSourceEntry) {
    const langSuffix = `(${entry.lang.toUpperCase()})`;
    return entry.displayName.endsWith(langSuffix)
      ? entry.displayName.slice(0, -langSuffix.length).trim()
      : entry.displayName;
  }

  function discoverMangaCaption(manga: Manga) {
    const sourceName = manga.source?.displayName ?? $_("ui_source");
    const status = manga.chapterCount
      ? $_("browse_chapterShort", { count: manga.chapterCount })
      : manga.status
        ? formatWorkStatus(manga.status)
        : "";
    return status ? `${sourceName} · ${status}` : sourceName;
  }

  function selectDiscoverSourceFilter(entry: BrowseSourceEntry) {
    discoverSelectedSource = discoverSelectedSource === entry.id ? "" : entry.id;
    if (discoverSelectedSource) {
      discoverSelectedTracker = null;
      resetTrackerCatalogState();
    }
    catalogSourcePickerOpen = false;
  }

  function selectDiscoverTrackerFilter(tracker: BrowseTrackerEntry) {
    discoverSelectedTracker = discoverSelectedTracker === tracker.id ? null : tracker.id;
    if (discoverSelectedTracker !== null) discoverSelectedSource = "";
    resetTrackerCatalogState();
    catalogTrackingPickerOpen = false;
  }

  function dedupeTrackSearches(items: TrackSearch[]) {
    const seen = new Set<string>();
    const next: TrackSearch[] = [];
    for (const item of items) {
      const key = item.remoteId ? `${item.trackerId}:${item.remoteId}` : `${item.trackerId}:${item.title.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      next.push(item);
    }
    return next;
  }

  function dedupeNovelSourceResults(items: NovelSourceSearchResult[]) {
    const seen = new Set<string>();
    const next: NovelSourceSearchResult[] = [];
    for (const item of items) {
      const key = item.sourceId && item.path
        ? `${item.sourceId}:${item.path}`
        : item.title.toLowerCase().trim();
      if (!key) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      next.push(item);
    }
    return next;
  }

  function novelSourceResultKey(result: NovelSourceSearchResult) {
    return `${result.sourceId}:${result.path}`;
  }

  function mergeRecommendationTags(primary: string[], secondary: string[]) {
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const tag of [...primary, ...secondary]) {
      const normalized = tag.trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(normalized);
    }
    return tags;
  }

  function dedupeScoreTitles(items: Array<string | null | undefined>) {
    const seen = new Set<string>();
    const titles: string[] = [];
    for (const item of items) {
      const title = item?.trim();
      if (!title) continue;
      const key = recommendationTitleKey(title, "manga");
      if (seen.has(key)) continue;
      seen.add(key);
      titles.push(title);
    }
    return titles;
  }

  function mangaRecommendationSourceKey(manga: Manga) {
    return String(manga.source?.id ?? manga.source?.displayName ?? manga.source?.name ?? "unknown");
  }

  function balanceMangaBySource(items: Manga[], perSourceCap = SEARCH_RECOMMENDATION_PER_SOURCE_CAP) {
    const buckets = new Map<string, Manga[]>();
    for (const item of items) {
      const key = mangaRecommendationSourceKey(item);
      const bucket = buckets.get(key) ?? [];
      if (bucket.length < perSourceCap) bucket.push(item);
      buckets.set(key, bucket);
    }

    const balanced: Manga[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const bucket of buckets.values()) {
        const next = bucket.shift();
        if (!next) continue;
        balanced.push(next);
        added = true;
      }
    }
    return balanced;
  }

  function novelRecommendationSourceKey(result: NovelSourceSearchResult) {
    return String(result.sourceId || "unknown");
  }

  function balanceNovelSourceResults(items: NovelSourceSearchResult[], perSourceCap = SEARCH_RECOMMENDATION_PER_SOURCE_CAP) {
    const buckets = new Map<string, NovelSourceSearchResult[]>();
    for (const item of items) {
      const key = novelRecommendationSourceKey(item);
      const bucket = buckets.get(key) ?? [];
      if (bucket.length < perSourceCap) bucket.push(item);
      buckets.set(key, bucket);
    }

    const balanced: NovelSourceSearchResult[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const bucket of buckets.values()) {
        const next = bucket.shift();
        if (!next) continue;
        balanced.push(next);
        added = true;
      }
    }
    return balanced;
  }

  function trackerProviderKind(tracker: BrowseTrackerEntry) {
    const name = tracker.name.toLowerCase();
    if (name.includes("anilist")) return "anilist";
    if (name.includes("myanimelist") || name === "mal") return "mal";
    return "generic";
  }

  function anilistSortForFeed() {
    if (catalogFeed === "popular") return ["POPULARITY_DESC"];
    if (catalogFeed === "latest") return ["START_DATE_DESC"];
    return ["TRENDING_DESC", "POPULARITY_DESC"];
  }

  function trackerScoreSearchKey(tracker: BrowseTrackerEntry, title: string, contentType: "manga" | "novel" = "manga") {
    return `${tracker.id}:${recommendationTitleKey(title, contentType)}`;
  }

  function isMalTrackerPaused() {
    return Date.now() < malTrackerPausedUntil;
  }

  function pauseMalTrackerRequests() {
    malTrackerPausedUntil = Date.now() + TRACKER_SCORE_MAL_RATE_LIMIT_COOLDOWN_MS;
  }

  // Jikan is a volunteer MyAnimeList mirror that goes down or rate limits for minutes at a time.
  // Every MAL feed waits on it, so a stalled or failing request backs all of them off instead of
  // holding the recommendations for the full network timeout. Null means "skip MAL for now".
  async function fetchJikan(url: string, signal?: AbortSignal): Promise<Response | null> {
    if (isMalTrackerPaused()) return null;
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    const timer = setTimeout(abort, JIKAN_REQUEST_TIMEOUT_MS);
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const response = await fetch(url, { headers: { Accept: "application/json" }, signal: ctrl.signal });
      if (response.status === 429 || response.status >= 500) {
        pauseMalTrackerRequests();
        return null;
      }
      return response;
    } catch (error) {
      if (signal?.aborted) throw error;
      pauseMalTrackerRequests();
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }

  function comparableRecommendationTitle(title: string) {
    return recommendationTitleKey(title, "manga")
      .replace(/^comic:/, "")
      .replace(/\b(the|a|an)\b/g, "")
      .replace(/\s+/g, "");
  }

  function trackerTitleMatchScore(queryTitle: string, resultTitle: string | null | undefined) {
    const query = comparableRecommendationTitle(queryTitle);
    const result = comparableRecommendationTitle(resultTitle ?? "");
    if (!query || !result) return 0;
    if (query === result) return 1;
    if (query.length >= 10 && result.length >= 10 && (query.includes(result) || result.includes(query))) return 0.82;
    return 0;
  }

  // Each of a work's names, so an extension's title matches whichever one it uses: many manhwa
  // have no English title on AniList, and extensions often use a synonym.
  function aniListTitleCandidates(media: AniListTrackerMedia[]) {
    return media.flatMap((item) => [
      item.title?.english,
      item.title?.romaji,
      item.title?.native,
      ...(item.synonyms ?? []),
    ].filter((title): title is string => Boolean(title)).map((title) => ({ item, title })));
  }

  function bestTrackerTitleMatch<T extends { title: string }>(title: string, results: T[]) {
    return results
      .map((result) => ({ result, score: trackerTitleMatchScore(title, result.title) }))
      .filter((entry) => entry.score >= 0.8)
      .sort((a, b) => b.score - a.score)[0]?.result ?? null;
  }

  function mapAniListMediaToTrackSearch(item: AniListTrackerMedia, tracker: BrowseTrackerEntry, sourceTitle?: string, forceNovel = false): TrackSearch {
    return {
      id: Number(item.id),
      trackerId: tracker.id,
      remoteId: String(item.id),
      title: sourceTitle || item.title?.english || item.title?.romaji || item.title?.native || translate("ui_untitled"),
      coverUrl: item.coverImage?.extraLarge ?? item.coverImage?.large ?? null,
      summary: null,
      publishingStatus: item.status ?? null,
      publishingType: forceNovel ? "NOVEL" : inferAniListPublishingType(item),
      format: item.format ?? null,
      score: item.averageScore ?? item.meanScore ?? null,
      scoreMax: 100,
      popularity: item.popularity ?? null,
      trending: item.trending ?? null,
      genres: item.genres ?? null,
      startDate: item.startDate?.year
        ? `${item.startDate.year}-${String(item.startDate.month ?? 1).padStart(2, "0")}-${String(item.startDate.day ?? 1).padStart(2, "0")}`
        : null,
      totalChapters: item.chapters ?? 0,
      trackingUrl: item.siteUrl ?? null,
    };
  }

  function inferAniListPublishingType(item: AniListTrackerMedia) {
    const country = String(item.countryOfOrigin ?? "").toUpperCase();
    if (country === "KR") return "MANHWA";
    if (country === "CN") return "MANHUA";
    if (country === "JP") return "MANGA";
    return item.format ?? null;
  }

  function mapMalMediaToTrackSearch(item: MalTrackerMedia, tracker: BrowseTrackerEntry, sourceTitle?: string, forceNovel = false): TrackSearch {
    return {
      id: Number(item.mal_id),
      trackerId: tracker.id,
      remoteId: String(item.mal_id),
      title: sourceTitle || item.title_english || item.title || item.title_japanese || translate("ui_untitled"),
      coverUrl: item.images?.webp?.large_image_url ?? item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url ?? null,
      summary: item.synopsis ?? null,
      publishingStatus: item.status ?? null,
      publishingType: forceNovel ? "NOVEL" : item.type ?? null,
      score: item.score ?? null,
      scoreMax: 10,
      rank: item.rank ?? null,
      popularity: item.members ?? item.scored_by ?? null,
      trending: item.scored_by ?? null,
      genres: [...(item.genres ?? []), ...(item.themes ?? []), ...(item.demographics ?? [])]
        .map((entry) => entry.name)
        .filter((name): name is string => Boolean(name)),
      startDate: item.published?.from ?? null,
      totalChapters: item.chapters ?? 0,
      trackingUrl: item.url ?? `https://myanimelist.net/manga/${item.mal_id}`,
    };
  }

  async function fetchAniListTrackerCatalog(tracker: BrowseTrackerEntry, page: number) {
    const adultFilter = includeNsfwSources ? "" : ", isAdult: false";
    const query = `
      query BrowseTrackerCatalog($page: Int!, $perPage: Int!, $sort: [MediaSort]) {
        Page(page: $page, perPage: $perPage) {
          media(type: MANGA, sort: $sort${adultFilter}) {
            id
            title { romaji english native }
            coverImage { large extraLarge }
            siteUrl
            status
            format
            countryOfOrigin
            chapters
            averageScore
            meanScore
            popularity
            trending
            genres
            startDate { year month day }
          }
        }
      }
    `;
    const data = await requestAniList<AniListTrackerResponse["data"]>({
      query,
      variables: {
        page,
        perPage: TRACKER_CATALOG_PAGE_SIZE,
        sort: anilistSortForFeed(),
      },
    }, { priority: ANILIST_PRIORITY.feed });
    const media = data?.Page?.media ?? [];
    return media.map((item) => mapAniListMediaToTrackSearch(item, tracker));
  }

  async function fetchMalTrackerCatalog(tracker: BrowseTrackerEntry, page: number) {
    if (isMalTrackerPaused()) return [];
    const url = catalogFeed === "latest"
      ? `https://api.jikan.moe/v4/manga?page=${page}&limit=${TRACKER_CATALOG_PAGE_SIZE}&order_by=start_date&sort=desc`
      : `https://api.jikan.moe/v4/top/manga?page=${page}&limit=${TRACKER_CATALOG_PAGE_SIZE}${catalogFeed === "popular" ? "&filter=bypopularity" : ""}`;
    const response = await fetchJikan(url);
    if (!response) return [];
    if (!response.ok) throw new Error(`MyAnimeList catalog failed (${response.status})`);
    const data: MalTrackerResponse = await response.json();
    const items = (data.data ?? []).filter((item) => item.mal_id && item.type !== "Anime");
    return items.map((item) => mapMalMediaToTrackSearch(item, tracker));
  }

  const ANILIST_SEARCH_MEDIA_FIELDS = `
            id
            title { romaji english native }
            coverImage { large extraLarge }
            siteUrl
            status
            format
            countryOfOrigin
            chapters
            averageScore
            meanScore
            popularity
            trending
            genres
            startDate { year month day }
  `;

  // Highest rated works in one genre the reader rarely reads, leaving out the reader's core genres.
  // AniList's genre_in requires every listed genre, so each genre is its own request.
  async function fetchSearchExploreAniListCatalog(
    tracker: BrowseTrackerEntry,
    genre: string,
    excludedGenres: string[],
    country: ComicCountry,
    signal: AbortSignal,
    page = 1,
  ) {
    const adultFilter = includeNsfwSources ? "" : ", isAdult: false";
    const query = `
      query SearchExploreTrackerCatalog($genre: String!, $excluded: [String], $country: CountryCode!, $page: Int!, $perPage: Int!, $minPopularity: Int!) {
        Page(page: $page, perPage: $perPage) {
          media(type: MANGA, format_not_in: [NOVEL], genre: $genre, genre_not_in: $excluded, countryOfOrigin: $country, popularity_greater: $minPopularity, sort: [SCORE_DESC, POPULARITY_DESC]${adultFilter}) {
            ${ANILIST_SEARCH_MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await requestAniList<AniListTrackerResponse["data"]>({
      query,
      variables: {
        genre,
        excluded: excludedGenres.length > 0 ? excludedGenres : null,
        country,
        page,
        perPage: SEARCH_EXPLORE_PER_GENRE,
        minPopularity: SEARCH_EXPLORE_MIN_POPULARITY_BY_COUNTRY[country],
      },
    }, { priority: ANILIST_PRIORITY.extra, signal, persistMs: SEARCH_CATALOG_PERSIST_MS });
    const media = data?.Page?.media ?? [];
    return media.map((item) => mapAniListMediaToTrackSearch(item, tracker));
  }

  // Highest rated works of one comic format in one of the reader's strongest genres.
  async function fetchSearchTasteAniListCatalog(
    tracker: BrowseTrackerEntry,
    request: TasteCatalogRequest,
    page: number,
    signal: AbortSignal,
  ) {
    const adultFilter = includeNsfwSources ? "" : ", isAdult: false";
    const query = `
      query SearchTasteTrackerCatalog($genre: String!, $country: CountryCode!, $page: Int!, $perPage: Int!, $minPopularity: Int!) {
        Page(page: $page, perPage: $perPage) {
          media(type: MANGA, format_not_in: [NOVEL], genre: $genre, countryOfOrigin: $country, popularity_greater: $minPopularity, sort: [SCORE_DESC, POPULARITY_DESC]${adultFilter}) {
            ${ANILIST_SEARCH_MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await requestAniList<AniListTrackerResponse["data"]>({
      query,
      variables: {
        genre: request.genre,
        country: request.country,
        page,
        perPage: TRACKER_CATALOG_PAGE_SIZE,
        minPopularity: SEARCH_TASTE_MIN_POPULARITY,
      },
    }, { priority: ANILIST_PRIORITY.feed, signal, persistMs: SEARCH_CATALOG_PERSIST_MS });
    const media = data?.Page?.media ?? [];
    return media.map((item) => mapAniListMediaToTrackSearch(item, tracker));
  }

  async function fetchSearchTrendingAniListCatalog(tracker: BrowseTrackerEntry, page: number, country?: "KR" | "CN") {
    const adultFilter = includeNsfwSources ? "" : ", isAdult: false";
    const countryFilter = country ? `, countryOfOrigin: ${country}` : "";
    const query = `
      query SearchTrendingTrackerCatalog($page: Int!, $perPage: Int!) {
        Page(page: $page, perPage: $perPage) {
          media(type: MANGA, sort: [TRENDING_DESC, POPULARITY_DESC]${adultFilter}${countryFilter}) {
            ${ANILIST_SEARCH_MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await requestAniList<AniListTrackerResponse["data"]>({
      query,
      variables: {
        page,
        perPage: TRACKER_CATALOG_PAGE_SIZE,
      },
    }, { priority: ANILIST_PRIORITY.feed, persistMs: SEARCH_TRENDING_PERSIST_MS });
    const media = data?.Page?.media ?? [];
    return media.map((item) => mapAniListMediaToTrackSearch(item, tracker));
  }

  async function fetchSearchTrendingMalCatalog(tracker: BrowseTrackerEntry, page: number) {
    if (isMalTrackerPaused()) return [];
    const url = `https://api.jikan.moe/v4/top/manga?page=${page}&limit=${TRACKER_CATALOG_PAGE_SIZE}`;
    const response = await fetchJikan(url);
    if (!response) return [];
    if (!response.ok) throw new Error(`MyAnimeList trending catalog failed (${response.status})`);
    const data: MalTrackerResponse = await response.json();
    const items = (data.data ?? []).filter((item) => item.mal_id && item.type !== "Anime");
    return items.map((item) => mapMalMediaToTrackSearch(item, tracker));
  }

  async function fetchSearchTrendingTrackerCatalog(tracker: BrowseTrackerEntry, page: number) {
    const provider = trackerProviderKind(tracker);
    if (provider === "anilist") return fetchSearchTrendingAniListCatalog(tracker, page);
    if (provider === "mal") return fetchSearchTrendingMalCatalog(tracker, page);
    return [] as TrackSearch[];
  }

  async function fetchGenericTrackerCatalog(tracker: BrowseTrackerEntry, page: number) {
    const query = catalogFeed === "latest" ? "latest manga" : catalogFeed === "popular" ? "popular manga" : "manga";
    const d = await gql<{ searchTracker: { trackSearches: TrackSearch[] } }>(
      SEARCH_TRACKER,
      { trackerId: tracker.id, query: page === 1 ? query : `${query} ${page}` },
    );
    return d.searchTracker.trackSearches ?? [];
  }

  // Novels and comics share AniList's MANGA type; comic scores leave novels out (novels are scored
  // on Hardcover only).
  const ANILIST_COMIC_FILTER = ", format_not: NOVEL";

  /** MyAnimeList lists light novels and web novels ("Novel") apart from comics. */
  function isMalNovelType(type: string | null | undefined) {
    return /novel/i.test(type ?? "");
  }

  async function fetchAniListTrackerScoreByTitle(tracker: BrowseTrackerEntry, title: string, signal: AbortSignal) {
    const adultFilter = `${includeNsfwSources ? "" : ", isAdult: false"}${ANILIST_COMIC_FILTER}`;
    const query = `
      query SearchTrackerScore($search: String!) {
        Page(page: 1, perPage: 5) {
          media(type: MANGA, search: $search${adultFilter}) {
            id
            title { romaji english native }
            synonyms
            coverImage { large extraLarge }
            siteUrl
            status
            format
            countryOfOrigin
            chapters
            averageScore
            meanScore
            popularity
            trending
            genres
            startDate { year month day }
          }
        }
      }
    `;
    let data: AniListTrackerResponse["data"];
    try {
      data = await requestAniList<AniListTrackerResponse["data"]>(
        { query, variables: { search: title } },
        { priority: ANILIST_PRIORITY.lookup, signal },
      );
    } catch (error) {
      if (signal.aborted) throw error;
      return [];
    }
    const media = data?.Page?.media ?? [];
    const candidates = aniListTitleCandidates(media);
    // Only the work the title names: another work's score would be wrong.
    const match = bestTrackerTitleMatch(title, candidates);
    if (!match) return [];
    return [mapAniListMediaToTrackSearch(match.item, tracker, title, activeContentType === "novels")];
  }

  async function fetchAniListTrackerScoresByTitles(tracker: BrowseTrackerEntry, titles: string[], signal: AbortSignal) {
    const contentType = activeContentType === "novels" ? "novel" : "manga";
    const forceNovel = contentType === "novel";
    const missingTitles = titles.filter((title) => !trackerScoreSearchCache.has(trackerScoreSearchKey(tracker, title, contentType)));
    if (missingTitles.length === 0) {
      return titles.flatMap((title) => trackerScoreSearchCache.get(trackerScoreSearchKey(tracker, title, contentType)) ?? []);
    }

    const adultFilter = `${includeNsfwSources ? "" : ", isAdult: false"}${ANILIST_COMIC_FILTER}`;
    for (let start = 0; start < missingTitles.length; start += TRACKER_SCORE_BATCH_SIZE) {
      if (signal.aborted) break;
      const chunk = missingTitles.slice(start, start + TRACKER_SCORE_BATCH_SIZE);
      const variableDefs = chunk.map((_, index) => `$search${index}: String!`).join(", ");
      const pages = chunk.map((_, index) => `
        q${index}: Page(page: 1, perPage: 5) {
          media(type: MANGA, search: $search${index}${adultFilter}) {
            id
            title { romaji english native }
            synonyms
            coverImage { large extraLarge }
            siteUrl
            status
            format
            countryOfOrigin
            chapters
            averageScore
            meanScore
            popularity
            trending
            genres
            startDate { year month day }
          }
        }
      `).join("\n");
      const query = `query SearchTrackerScores(${variableDefs}) { ${pages} }`;
      const variables = Object.fromEntries(chunk.map((title, index) => [`search${index}`, title]));
      try {
        const data = await requestAniList<AniListTrackerBatchResponse["data"]>(
          { query, variables },
          { priority: ANILIST_PRIORITY.lookup, signal },
        );
        chunk.forEach((title, index) => {
          const media = data?.[`q${index}`]?.media ?? [];
          const candidates = aniListTitleCandidates(media);
          const match = bestTrackerTitleMatch(title, candidates);
          const results = match ? [mapAniListMediaToTrackSearch(match.item, tracker, title, forceNovel)] : [];
          trackerScoreSearchCache.set(trackerScoreSearchKey(tracker, title, contentType), results);
        });
      } catch {
        // A stopped search asks again later; a failed one is not asked again this session.
        if (signal.aborted) break;
        for (const title of chunk) {
          if (!trackerScoreSearchCache.has(trackerScoreSearchKey(tracker, title, contentType))) {
            trackerScoreSearchCache.set(trackerScoreSearchKey(tracker, title, contentType), []);
          }
        }
      }
    }

    return titles.flatMap((title) => trackerScoreSearchCache.get(trackerScoreSearchKey(tracker, title, contentType)) ?? []);
  }

  async function fetchMalTrackerScoreByTitle(tracker: BrowseTrackerEntry, title: string, signal: AbortSignal) {
    if (isMalTrackerPaused()) return [];
    const url = `https://api.jikan.moe/v4/manga?q=${encodeURIComponent(title)}&limit=5`;
    const response = await fetchJikan(url, signal);
    if (!response?.ok) return [];
    const data: MalTrackerResponse = await response.json();
    const items = (data.data ?? []).filter((item) => item.mal_id && item.type !== "Anime"
      && !isMalNovelType(item.type));
    const candidates = items.map((item) => ({
      item,
      title: item.title_english ?? item.title ?? item.title_japanese ?? "",
    }));
    const match = bestTrackerTitleMatch(title, candidates);
    if (!match) return [];
    return [mapMalMediaToTrackSearch(match.item, tracker, title, activeContentType === "novels")];
  }

  async function fetchTrackerScoreByTitle(tracker: BrowseTrackerEntry, title: string, signal: AbortSignal) {
    const cacheKey = trackerScoreSearchKey(tracker, title, activeContentType === "novels" ? "novel" : "manga");
    const cached = trackerScoreSearchCache.get(cacheKey);
    if (cached) return cached;

    let results: TrackSearch[] = [];
    const provider = trackerProviderKind(tracker);
    if (provider === "anilist") {
      results = await fetchAniListTrackerScoreByTitle(tracker, title, signal).catch(() => []);
    } else if (provider === "mal") {
      results = await fetchMalTrackerScoreByTitle(tracker, title, signal).catch(() => []);
    }

    trackerScoreSearchCache.set(cacheKey, results);
    return results;
  }

  async function refreshSearchHardcoverScores(key: string, titles: string[]) {
    const scopeInput = hardcoverScopeInput();
    const state = loadHardcoverState(scopeInput);
    const runId = ++searchHardcoverScoreRun;
    untrack(() => {
      searchHardcoverScoreKey = key;
      searchHardcoverScoreLoading = true;
    });

    if (!state.auth.connected || titles.length === 0) {
      searchHardcoverScoreResults = new Map();
      searchHardcoverScoreLoading = false;
      return;
    }

    const providers = new Map<string, RecommendationProviderSignal>();
    const ctrl = new AbortController();
    try {
      await runConcurrentLimited(titles, HARDCOVER_SCORE_ENRICHMENT_CONCURRENCY, async (title) => {
        if (searchHardcoverScoreRun !== runId || searchHardcoverScoreKey !== key) return;
        if (!searchHardcoverOnline) return;
        const titleKey = recommendationTitleKey(title, "novel");
        if (hardcoverScoreSearchCache.has(titleKey)) {
          const cached = hardcoverScoreSearchCache.get(titleKey);
          if (cached) providers.set(titleKey, cached);
          return;
        }

        let provider: RecommendationProviderSignal | null = null;
        for (const searchTitle of canonicalNovelTitleCandidates(title)) {
          if (searchHardcoverScoreRun !== runId || searchHardcoverScoreKey !== key) return;
          if (!searchHardcoverOnline) return;
          const results = await withSoftTimeout(
            searchHardcoverBooks(scopeInput, searchTitle, 5).catch((error) => {
              pauseHardcoverBackgroundEnrichment(error);
              return [];
            }),
            HARDCOVER_SCORE_ENRICHMENT_TIMEOUT_MS,
            [],
          );
          const match = matchHardcoverBook(searchTitle, results);
          if (match && match.rating) {
            provider = hardcoverBookToProvider(match);
            break;
          }
        }
        hardcoverScoreSearchCache.set(titleKey, provider);
        if (provider) providers.set(titleKey, provider);
      }, ctrl.signal);

      if (searchHardcoverScoreRun !== runId || searchHardcoverScoreKey !== key) return;
      searchHardcoverScoreResults = capProviderSignalMap(providers);
    } finally {
      if (searchHardcoverScoreRun === runId && searchHardcoverScoreKey === key) {
        searchHardcoverScoreLoading = false;
      }
    }
  }

  function hardcoverBookToRecommendationCandidate(
    book: HardcoverBookSearchResult,
    queryTags: string[],
  ): RecommendationCandidate {
    const provider = hardcoverBookToProvider(book);
    const ratingConfidence = book.rating == null ? 0 : 0.84;
    const popularityValue = book.ratingsCount && book.ratingsCount > 0
      ? Math.min(1, Math.log10(book.ratingsCount + 1) / 5)
      : 0.38;
    return {
      id: `hardcover-discovery:${book.id}`,
      title: book.title,
      alternativeTitles: book.authors,
      coverUrl: book.coverUrl,
      tags: mergeRecommendationTags(["novel", "book", "hardcover", ...book.genres, ...book.tags, ...book.moods], queryTags),
      contentType: "book",
      status: book.releaseYear ? String(book.releaseYear) : null,
      inLibrary: false,
      safety: "safe",
      publishedAtMs: book.releaseYear ? new Date(book.releaseYear, 0, 1).getTime() : null,
      providers: [{
        ...provider,
        score: provider.score ?? {
          value: book.rating ? Math.min(1, book.rating / 5) : 0,
          confidence: ratingConfidence,
          method: "hardcover-rating",
        },
        popularity: {
          value: popularityValue,
          confidence: book.ratingsCount ? 0.72 : 0.32,
          sourceValue: book.ratingsCount ? `${book.ratingsCount} ratings` : undefined,
          method: "hardcover-ratings-count",
        },
        trending: {
          value: Math.max(0.18, Math.min(0.74, popularityValue * 0.72)),
          confidence: book.ratingsCount ? 0.42 : 0.18,
          method: "hardcover-discovery",
        },
      }, {
        providerId: "hardcover-catalog",
        providerName: "Hardcover",
        kind: "source",
        remoteId: String(book.id),
        availability: { value: 0.76, confidence: 0.62, method: "hardcover-catalog" },
        recency: book.releaseYear ? undefined : { value: 0.18, confidence: 0.16, method: "hardcover-catalog" },
      }],
    };
  }

  async function refreshSearchHardcoverDiscovery(key: string, queries: string[]) {
    const scopeInput = hardcoverScopeInput();
    const state = loadHardcoverState(scopeInput);
    const runId = ++searchHardcoverDiscoveryRun;
    untrack(() => {
      searchHardcoverDiscoveryKey = key;
      searchHardcoverDiscoveryLoading = true;
    });

    if (!state.auth.connected || queries.length === 0) {
      searchHardcoverDiscoveryResults = [];
      searchHardcoverDiscoveryLoading = false;
      return;
    }

    const byId = new Map<number, RecommendationCandidate>();
    const ctrl = new AbortController();
    try {
      await runConcurrentLimited(queries, 1, async (query) => {
        if (searchHardcoverDiscoveryRun !== runId || searchHardcoverDiscoveryKey !== key) return;
        if (!searchHardcoverOnline) return;
        const queryTags = query
          .split(/\s+/)
          .map((part) => part.trim())
          .filter((part) => part.length > 2 && part.toLowerCase() !== "novel");
        const books = await withSoftTimeout((async () => {
          try {
            const weighted = await searchHardcoverBooks(scopeInput, query, HARDCOVER_DISCOVERY_RESULTS_PER_QUERY, 1, {
              fields: "series_names,title,subtitle,description",
              weights: "8,5,4,3",
              sort: "rating:desc",
              cacheGroup: "recommendation-discovery",
            });
            return weighted.filter((book) =>
              typeof book.rating === "number" && book.rating >= HARDCOVER_DISCOVERY_MIN_RATING,
            );
          } catch (error) {
            pauseHardcoverBackgroundEnrichment(error);
            return [];
          }
        })(), HARDCOVER_DISCOVERY_TIMEOUT_MS, []);
        for (const book of books) {
          if (searchHardcoverDiscoveryRun !== runId || searchHardcoverDiscoveryKey !== key) return;
          if (byId.has(book.id)) continue;
          byId.set(book.id, hardcoverBookToRecommendationCandidate(book, queryTags));
        }
        if (byId.size > 0 && searchHardcoverDiscoveryRun === runId && searchHardcoverDiscoveryKey === key) {
          searchHardcoverDiscoveryResults = capProviderResults([...byId.values()]);
        }
      }, ctrl.signal);

      if (searchHardcoverDiscoveryRun !== runId || searchHardcoverDiscoveryKey !== key) return;
      searchHardcoverDiscoveryResults = capProviderResults([...byId.values()]);
    } finally {
      if (searchHardcoverDiscoveryRun === runId && searchHardcoverDiscoveryKey === key) {
        searchHardcoverDiscoveryLoading = false;
      }
    }
  }

  async function refreshSearchKitsuNovels(
    key: string,
    titles: string[],
    tasteCategories: string[],
    explore: ExplorationGenres | null,
  ) {
    const runId = ++searchKitsuNovelRun;
    const current = () => searchKitsuNovelRun === runId && searchKitsuNovelKey === key;
    searchKitsuNovelKey = key;
    searchKitsuNovelLoading = true;
    // A newer request replaces this one; its lookups stop rather than finish for nothing.
    searchKitsuNovelAbortCtrl?.abort();
    const ctrl = new AbortController();
    searchKitsuNovelAbortCtrl = ctrl;
    // The source novels change as their rows are scrolled; the genre feeds and the ratings already
    // read stay, so what the other rows' scroll brought in is not lost.
    const feedKey = JSON.stringify({ tasteCategories, explore, nsfw: includeNsfwSources });
    const previous = searchKitsuNovelCursors?.feedKey === feedKey ? searchKitsuNovelCursors : null;
    const discovered = previous?.discovered ?? new Map<number, RecommendationCandidate>();
    const feed = (category: string, limit: number): KitsuNovelFeed => ({ category, limit, offset: 0, done: false });
    const cursors = previous ? { ...previous, key, loading: new Set<"taste" | "explore">() } : {
      key,
      feedKey,
      taste: tasteCategories.map((category) => feed(category, KITSU_NOVEL_TASTE_PER_CATEGORY)),
      explore: (explore?.include ?? []).map((category) => feed(category, KITSU_NOVEL_EXPLORE_PER_GENRE)),
      // The other rarely read genres, for the row's scroll once the first ones run out.
      later: (explorationGenres(searchNovelProfileOnly, { rotation: Math.floor(Date.now() / (24 * 60 * 60 * 1000)), limit: Number.MAX_SAFE_INTEGER })?.include ?? [])
        .filter((genre) => !(explore?.include ?? []).includes(genre)),
      usualGenres: new Set((explore?.exclude ?? []).flatMap(recommendationTagTokens)),
      discovered,
      rated: new Set<string>(),
      loading: new Set<"taste" | "explore">(),
    };
    searchKitsuNovelCursors = cursors;
    try {
      // Ratings first: they weigh the source novels already on screen.
      const unrated = titles.filter((title) => !cursors.rated.has(recommendationTitleKey(title, "novel")));
      const rated = await rateKitsuNovelTitles(unrated, cursors, ctrl.signal);
      if (!current()) return;
      if (previous) {
        searchKitsuNovelScoreResults = new Map([...searchKitsuNovelScoreResults, ...rated.providers]);
        searchKitsuNovelTagsByTitleKey = new Map([...searchKitsuNovelTagsByTitleKey, ...rated.categories]);
      } else {
        searchKitsuNovelScoreResults = capProviderSignalMap(rated.providers);
        searchKitsuNovelTagsByTitleKey = new Map([...rated.categories].filter(([titleKey]) => searchKitsuNovelScoreResults.has(titleKey)));
      }

      // First pages of every genre before the second ones, so each genre shows up early.
      const reads = [
        ...Array.from({ length: KITSU_NOVEL_TASTE_PAGES }, () => cursors.taste.map((entry) => ({ entry, exploring: false }))).flat(),
        ...Array.from({ length: KITSU_NOVEL_EXPLORE_PAGES }, () => cursors.explore.map((entry) => ({ entry, exploring: true }))).flat(),
      ];
      const firstPagesRead = (entry: KitsuNovelFeed, exploring: boolean) =>
        entry.offset >= entry.limit * (exploring ? KITSU_NOVEL_EXPLORE_PAGES : KITSU_NOVEL_TASTE_PAGES);
      await runConcurrentLimited(reads, 1, async ({ entry, exploring }) => {
        if (!current() || entry.done || firstPagesRead(entry, exploring)) return;
        await readKitsuNovelFeed(entry, exploring, cursors, ctrl.signal);
        // Publish each feed as it lands so one slow category does not hold back the others.
        if (current()) searchKitsuNovelDiscoveryResults = [...discovered.values()].slice(0, KITSU_NOVEL_DISCOVERY_CAP);
      }, ctrl.signal);
    } finally {
      if (current()) searchKitsuNovelLoading = false;
    }
    // Novels the sources listed by genre before Kitsu was ready.
    if (current()) void rateSearchNovelGenreSourceTitles(searchNovelGenreSourceResults.map((result) => result.title));
  }

  // Kitsu's rating and genres for novels the sources listed by genre.
  async function rateSearchNovelGenreSourceTitles(titles: string[]) {
    const cursors = searchKitsuNovelCursors;
    const ctrl = searchKitsuNovelAbortCtrl;
    if (!cursors || !ctrl || cursors.key !== searchKitsuNovelKey) return;
    const unrated = dedupeScoreTitles(titles.map((title) => title?.trim()))
      .filter((title) => !cursors.rated.has(recommendationTitleKey(title, "novel")))
      .slice(0, SEARCH_GENRE_SCORE_TITLE_LIMIT);
    if (unrated.length === 0) return;
    const rated = await rateKitsuNovelTitles(unrated, cursors, ctrl.signal);
    // A newer request keeps the same ratings, so a refresh in between does not lose them.
    if (ctrl.signal.aborted || searchKitsuNovelCursors?.rated !== cursors.rated) return;
    searchKitsuNovelScoreResults = new Map([...searchKitsuNovelScoreResults, ...rated.providers]);
    searchKitsuNovelTagsByTitleKey = new Map([...searchKitsuNovelTagsByTitleKey, ...rated.categories]);
  }

  // Kitsu's rating and genres for each title it recognises.
  async function rateKitsuNovelTitles(
    titles: string[],
    cursors: NonNullable<typeof searchKitsuNovelCursors>,
    signal: AbortSignal,
  ) {
    const providers = new Map<string, RecommendationProviderSignal>();
    const categories = new Map<string, string[]>();
    const finished = new Set<string>();
    for (const title of titles) cursors.rated.add(recommendationTitleKey(title, "novel"));
    await runConcurrentLimited(titles, KITSU_NOVEL_SCORE_CONCURRENCY, async (title) => {
      for (const searchTitle of canonicalNovelTitleCandidates(title)) {
        if (signal.aborted) return;
        const novels = await withSoftTimeout(
          searchKitsuNovels(searchTitle, KITSU_NOVEL_SEARCH_RESULTS, { signal }).catch(() => []),
          KITSU_NOVEL_TIMEOUT_MS,
          [],
        );
        const match = matchKitsuNovel(searchTitle, novels);
        if (match) {
          const titleKey = recommendationTitleKey(title, "novel");
          providers.set(titleKey, kitsuNovelToProvider(match));
          if (match.categories.length > 0) categories.set(titleKey, match.categories);
          finished.add(title);
          return;
        }
      }
      if (!signal.aborted) finished.add(title);
    }, signal);
    // A title whose lookup was cut short is rated by a later round.
    for (const title of titles) {
      if (!finished.has(title)) cursors.rated.delete(recommendationTitleKey(title, "novel"));
    }
    return { providers, categories };
  }

  // Reads a genre feed's next page into the discovered novels. Returns how many were new.
  async function readKitsuNovelFeed(
    entry: KitsuNovelFeed,
    exploring: boolean,
    cursors: NonNullable<typeof searchKitsuNovelCursors>,
    signal: AbortSignal,
  ) {
    const { discovered, usualGenres } = cursors;
    const inUsualGenre = (novel: KitsuNovel) => novel.categories.flatMap(recommendationTagTokens).some((token) => usualGenres.has(token));
    // A read that fails or times out leaves the feed where it was, for the next scroll.
    const page = (from: number) => withSoftTimeout<KitsuNovel[] | null>(
      discoverKitsuNovels(entry.category, entry.limit, { signal }, from).catch(() => null),
      KITSU_NOVEL_TIMEOUT_MS,
      null,
    );
    let novels = await page(entry.offset);
    if (!novels || signal.aborted) return 0;
    entry.offset += entry.limit;
    // Filtered by genre, Kitsu may read page[offset] as where the page ends, so the second page
    // repeats the first. A page with nothing new steps one page further.
    if (entry.offset > entry.limit && novels.length > 0 && novels.every((novel) => discovered.has(novel.id))) {
      const further = await page(entry.offset);
      if (!further || signal.aborted) return 0;
      novels = further;
      entry.offset += entry.limit;
    }
    if (novels.length < entry.limit) entry.done = true;
    let added = 0;
    for (const novel of novels) {
      if (discovered.has(novel.id)) continue;
      if (novel.adult && !includeNsfwSources) continue;
      if (exploring && inUsualGenre(novel)) continue;
      discovered.set(novel.id, kitsuNovelToRecommendationCandidate(novel, [entry.category]));
      added += 1;
    }
    return added;
  }

  // The next page of a row's genres on Kitsu, for a novel row being scrolled: the reader's strongest
  // genres for the rows that follow their taste, the rarely read ones for "outside your usual reads".
  // The rows that follow taste also rate a few more of the source novels. Returns how many were new.
  async function loadMoreSearchKitsuNovels(kind: "taste" | "explore") {
    const cursors = searchKitsuNovelCursors;
    const ctrl = searchKitsuNovelAbortCtrl;
    if (!cursors || !ctrl || cursors.key !== searchKitsuNovelKey || cursors.loading.has(kind)) return 0;
    if (kind === "explore" && cursors.explore.every((entry) => entry.done) && cursors.later.length > 0) {
      cursors.explore.push({ category: cursors.later.shift()!, limit: KITSU_NOVEL_EXPLORE_PER_GENRE, offset: 0, done: false });
    }
    const feeds = cursors[kind].filter((entry) => !entry.done);
    const unrated = kind === "taste"
      ? dedupeScoreTitles(searchNovelSourcePool.map((result) => result.title?.trim()))
        .filter((title) => !cursors.rated.has(recommendationTitleKey(title, "novel")))
        .slice(0, KITSU_NOVEL_SCROLL_SCORES)
      : [];
    if (feeds.length === 0 && unrated.length === 0) return 0;
    const before = cursors.discovered.size + searchKitsuNovelScoreResults.size;
    const live = () => !ctrl.signal.aborted && cursors.key === searchKitsuNovelKey;
    cursors.loading.add(kind);
    try {
      await Promise.all([
        (async () => {
          for (const entry of feeds) {
            if (!live()) return;
            await readKitsuNovelFeed(entry, kind === "explore", cursors, ctrl.signal);
          }
          if (live()) searchKitsuNovelDiscoveryResults = [...cursors.discovered.values()].slice(0, KITSU_NOVEL_DISCOVERY_CAP);
        })(),
        (async () => {
          if (unrated.length === 0) return;
          const rated = await rateKitsuNovelTitles(unrated, cursors, ctrl.signal);
          if (!live()) return;
          searchKitsuNovelScoreResults = new Map([...searchKitsuNovelScoreResults, ...rated.providers]);
          searchKitsuNovelTagsByTitleKey = new Map([...searchKitsuNovelTagsByTitleKey, ...rated.categories]);
        })(),
      ]);
    } finally {
      cursors.loading.delete(kind);
    }
    return cursors.discovered.size + searchKitsuNovelScoreResults.size - before;
  }

  async function refreshSearchTrackerScores(key: string, titles: string[], trackers: BrowseTrackerEntry[]) {
    searchTrackerScoreAbortCtrl?.abort();
    const ctrl = new AbortController();
    untrack(() => {
      searchTrackerScoreAbortCtrl = ctrl;
      searchTrackerScoreKey = key;
      searchTrackerScoreLoading = true;
    });

    const usableTrackers = trackers.filter((tracker) => {
      const provider = trackerProviderKind(tracker);
      return provider === "anilist" || provider === "mal";
    });

    if (titles.length === 0 || usableTrackers.length === 0) {
      searchTrackerScoreResults = [];
      searchTrackerScoreLoading = false;
      return;
    }

    const collected: TrackSearch[] = [];

    try {
      for (const tracker of usableTrackers) {
        if (ctrl.signal.aborted || searchTrackerScoreKey !== key) return;
        const provider = trackerProviderKind(tracker);
        if (provider === "anilist") {
          collected.push(...await fetchAniListTrackerScoresByTitles(tracker, titles, ctrl.signal));
          continue;
        }

        const coveredTitles = new Set(collected.map((result) => recommendationTitleKey(result.title, "manga")));
        const fallbackTitles = titles
          .filter((title) => !coveredTitles.has(recommendationTitleKey(title, "manga")))
          .slice(0, TRACKER_SCORE_MAL_FALLBACK_LIMIT);
        for (const title of fallbackTitles) {
          if (ctrl.signal.aborted || searchTrackerScoreKey !== key) return;
          collected.push(...await fetchTrackerScoreByTitle(tracker, title, ctrl.signal));
        }
      }
      if (ctrl.signal.aborted || searchTrackerScoreKey !== key) return;
      searchTrackerScoreResults = mergeTrackerScoreResults(collected);
    } finally {
      if (searchTrackerScoreKey === key) searchTrackerScoreLoading = false;
    }
  }

  async function loadSearchTrackerScoresForTitles(titles: string[], limit = TRACKER_SCORE_BATCH_SIZE) {
    // AniList and MyAnimeList score comics; novels are scored on Hardcover, their own tracker.
    if (activeContentType === "novels") return false;
    const cleanedTitles = dedupeScoreTitles(titles).slice(0, limit);
    const usableTrackers = usableSearchTrackers(searchScoreTrackers);
    if (cleanedTitles.length === 0 || usableTrackers.length === 0) return false;

    const ctrl = new AbortController();
    const collected: TrackSearch[] = [];
    for (const tracker of usableTrackers) {
      const provider = trackerProviderKind(tracker);
      if (provider === "anilist") {
        collected.push(...await fetchAniListTrackerScoresByTitles(tracker, cleanedTitles, ctrl.signal));
        continue;
      }

      const coveredTitles = new Set(collected.map((result) => recommendationTitleKey(result.title, "manga")));
      const fallbackTitles = cleanedTitles
        .filter((title) => !coveredTitles.has(recommendationTitleKey(title, "manga")))
        .slice(0, TRACKER_SCORE_MAL_FALLBACK_LIMIT);
      for (const title of fallbackTitles) {
        collected.push(...await fetchTrackerScoreByTitle(tracker, title, ctrl.signal));
      }
    }

    if (collected.length === 0) return false;
    searchTrackerScoreResults = mergeTrackerScoreResults(collected);
    return true;
  }

  function resetSearchGenreSourceFeed() {
    searchGenreSourceAbortCtrl?.abort();
    searchGenreSourceAbortCtrl = null;
    searchGenreSourceResults = [];
    searchGenreSourceTags = new Map();
    searchGenreSourceKey = "";
    searchGenreSourceCursors = null;
    searchGenreSourceReadyKey = "";
    searchTrackerSourceLinks = [];
    searchNovelGenreSourceAbortCtrl?.abort();
    searchNovelGenreSourceAbortCtrl = null;
    searchNovelGenreSourceResults = [];
    searchNovelGenreSourceTags = new Map();
    searchNovelGenreSourceKey = "";
    searchNovelGenreSourceReadyKey = "";
    searchNovelGenreSourceFeed = null;
    searchNovelKitsuSourceLinks = new Map();
  }

  function searchNovelSourceScopeInput() {
    return { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
  }

  function novelSourceFiltersFor(entry: BrowseSourceEntry): Promise<Record<string, unknown>> {
    const pluginId = entry.novelSource?.pluginId;
    if (!pluginId) return Promise.resolve({});
    const cacheKey = `${searchRuntimeScopeKey}:${pluginId}`;
    let pending = searchNovelSourceFilterCache.get(cacheKey);
    if (!pending) {
      pending = readInstalledNovelSourceFilters(searchNovelSourceScopeInput(), pluginId);
      // A failed read is tried again by the next search.
      pending.catch(() => searchNovelSourceFilterCache.delete(cacheKey));
      searchNovelSourceFilterCache.set(cacheKey, pending);
    }
    return pending;
  }

  async function searchNovelGenreSourceCursorsFor(
    sources: BrowseSourceEntry[],
    genres: string[],
  ): Promise<SearchNovelGenreSourceCursor[]> {
    const settled = await Promise.allSettled(sources.map(async (source) => ({ source, filters: await novelSourceFiltersFor(source) })));
    const readable = settled.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    // Genre by genre, so the first searches already cover every genre.
    return genres.flatMap((genre) => readable.flatMap(({ source, filters }) => {
      const genreFilters = novelSourceGenreFilters(filters, genre);
      return genreFilters ? [{ source, genre, filters: genreFilters, page: 1, done: false }] : [];
    }));
  }

  async function refreshSearchNovelGenreSourceFeed(request: {
    key: string;
    taste: string[];
    explore: string[];
    sources: BrowseSourceEntry[];
  }) {
    searchNovelGenreSourceAbortCtrl?.abort();
    const ctrl = new AbortController();
    searchNovelGenreSourceAbortCtrl = ctrl;
    const { key } = request;
    searchNovelGenreSourceKey = key;
    searchNovelGenreSourceFeed = null;
    searchNovelGenreSourceReadyKey = "";

    const [taste, explore] = await Promise.all([
      searchNovelGenreSourceCursorsFor(request.sources, request.taste),
      searchNovelGenreSourceCursorsFor(request.sources, request.explore),
    ]);
    if (ctrl.signal.aborted || searchNovelGenreSourceKey !== key) return;
    const feed: SearchNovelGenreSourceFeed = {
      key,
      taste,
      explore,
      tasteGenres: request.taste,
      exploreGenres: request.explore,
      sources: request.sources,
      firstPages: new Map(),
      ignoringSources: new Set(),
      misses: new Map(),
      lookedUp: new Set(),
      linkedKeys: new Set(),
      lookingUp: new Set(),
      lookedUpCount: { taste: 0, explore: 0 },
    };
    searchNovelGenreSourceFeed = feed;
    searchNovelGenreSourceReadyKey = key;
    const firstExplore = new Set(request.explore.slice(0, SEARCH_GENRE_SOURCE_INITIAL_EXPLORE));
    await loadSearchNovelGenreSourcePages(
      [...taste, ...explore.filter((cursor) => firstExplore.has(cursor.genre))],
      feed,
      ctrl.signal,
    );
  }

  // Listing by genre and searching by title fail apart: a plugin may break with filters and still
  // search, or the other way around.
  function searchNovelGenreSourceUsable(feed: SearchNovelGenreSourceFeed, source: BrowseSourceEntry, use: "list" | "search") {
    return (feed.misses.get(`${use}:${source.id}`) ?? 0) < SEARCH_NOVEL_GENRE_SOURCE_MAX_MISSES;
  }

  function missSearchNovelGenreSource(feed: SearchNovelGenreSourceFeed, source: BrowseSourceEntry, use: "list" | "search") {
    const key = `${use}:${source.id}`;
    feed.misses.set(key, (feed.misses.get(key) ?? 0) + 1);
  }

  // A source busy with the rows' other pages misses now and then; only one that keeps failing is left out.
  function answerSearchNovelGenreSource(feed: SearchNovelGenreSourceFeed, source: BrowseSourceEntry, use: "list" | "search") {
    feed.misses.delete(`${use}:${source.id}`);
  }

  // A source that lists the same first page for two genres ignores its genre filter: its lists are
  // dropped, since the genre they carry would be wrong, and its works are looked up by title instead.
  function dropSearchNovelGenreSource(feed: SearchNovelGenreSourceFeed, source: BrowseSourceEntry) {
    feed.ignoringSources.add(source.id);
    for (const cursor of [...feed.taste, ...feed.explore]) {
      if (cursor.source.id === source.id) cursor.done = true;
    }
    const prefix = `${source.novelSource?.pluginId}:`;
    const listed = (key: string) => key.startsWith(prefix) && !feed.linkedKeys.has(key);
    searchNovelGenreSourceResults = searchNovelGenreSourceResults.filter((result) => !listed(novelSourceResultKey(result)));
    searchNovelGenreSourceTags = new Map([...searchNovelGenreSourceTags].filter(([key]) => !listed(key)));
  }

  // Reads the next page of each list, a few at a time. Returns how many works were new.
  async function loadSearchNovelGenreSourcePages(
    cursors: SearchNovelGenreSourceCursor[],
    feed: SearchNovelGenreSourceFeed,
    signal: AbortSignal,
  ) {
    let added = 0;
    const live = () => !signal.aborted && searchNovelGenreSourceFeed === feed;
    for (let start = 0; start < cursors.length; start += SEARCH_GENRE_SOURCE_CONCURRENCY) {
      if (!live()) return added;
      const wave = cursors
        .slice(start, start + SEARCH_GENRE_SOURCE_CONCURRENCY)
        .filter((cursor) => !cursor.done && !feed.ignoringSources.has(cursor.source.id) && searchNovelGenreSourceUsable(feed, cursor.source, "list"));
      if (wave.length === 0) continue;
      const pages = await Promise.all(wave.map((cursor) => withSoftTimeout<NovelSourceSearchResult[] | null>(
        browseInstalledNovelSource(searchNovelSourceScopeInput(), cursor.source.novelSource!.pluginId, cursor.page, cursor.filters)
          .catch(() => null),
        SEARCH_NOVEL_GENRE_SOURCE_TIMEOUT_MS,
        null,
      )));
      if (!live()) return added;
      const incoming: Array<{ result: NovelSourceSearchResult; genre: string; sourceId: string }> = [];
      const known = new Set(searchNovelGenreSourceResults.map(novelSourceResultKey));
      wave.forEach((cursor, index) => {
        const results = pages[index];
        // Failed or too slow (a plugin that breaks with filters, a site behind a challenge): the
        // next scroll asks again, until the source misses too often.
        if (!results) {
          missSearchNovelGenreSource(feed, cursor.source, "list");
          return;
        }
        answerSearchNovelGenreSource(feed, cursor.source, "list");
        if (cursor.page === 1 && results.length > 0) {
          const signature = results.slice(0, 8).map(novelSourceResultKey).join("|");
          const pagesByGenre = feed.firstPages.get(cursor.source.id) ?? new Map<string, string>();
          feed.firstPages.set(cursor.source.id, pagesByGenre);
          if ([...pagesByGenre].some(([genre, page]) => genre !== cursor.genre && page === signature)) {
            dropSearchNovelGenreSource(feed, cursor.source);
            return;
          }
          pagesByGenre.set(cursor.genre, signature);
        }
        cursor.page += 1;
        // A page past the last one comes back empty or repeats one already read.
        if (results.length === 0 || results.every((result) => known.has(novelSourceResultKey(result)))) cursor.done = true;
        incoming.push(...results.map((result) => ({ result, genre: cursor.genre, sourceId: cursor.source.id })));
      });
      added += addSearchNovelGenreSourceResults(incoming.filter((entry) => !feed.ignoringSources.has(entry.sourceId)));
    }
    return added;
  }

  function addSearchNovelGenreSourceResults(incoming: Array<{ result: NovelSourceSearchResult; genre: string }>, rate = true) {
    if (incoming.length === 0) return 0;
    const tags = new Map(searchNovelGenreSourceTags);
    for (const { result, genre } of incoming) {
      const key = novelSourceResultKey(result);
      const genres = tags.get(key) ?? [];
      if (!genres.includes(genre)) tags.set(key, [...genres, genre]);
    }
    const known = new Set(searchNovelGenreSourceResults.map(novelSourceResultKey));
    const fresh = dedupeNovelSourceResults(incoming.map((entry) => entry.result))
      .filter((result) => result.coverUrl && !known.has(novelSourceResultKey(result)));
    searchNovelGenreSourceTags = tags;
    // The latest pages are the ones a row is waiting for.
    searchNovelGenreSourceResults = [...searchNovelGenreSourceResults, ...fresh].slice(-SEARCH_GENRE_SOURCE_RESULT_CAP);
    if (fresh.length > 0 && rate) void rateSearchNovelGenreSourceTitles(fresh.map((result) => result.title));
    return fresh.length;
  }

  // The next pages of the reader's genres in the novel sources, for a row being scrolled.
  async function loadMoreSearchNovelGenreSources(kind: "taste" | "explore") {
    const feed = searchNovelGenreSourceFeed;
    const ctrl = searchNovelGenreSourceAbortCtrl;
    if (!feed || !ctrl || feed.key !== searchNovelGenreSourceKey || searchNovelGenreSourceScrollInFlight) return 0;
    const next = feed[kind]
      .filter((cursor) => !cursor.done && !feed.ignoringSources.has(cursor.source.id) && searchNovelGenreSourceUsable(feed, cursor.source, "list"))
      .sort((a, b) => a.page - b.page)
      .slice(0, SEARCH_GENRE_SOURCE_SCROLL_SEARCHES);
    searchNovelGenreSourceScrollInFlight = true;
    try {
      const [paged, found] = await Promise.all([
        next.length > 0 ? loadSearchNovelGenreSourcePages(next, feed, ctrl.signal) : 0,
        lookUpSearchNovelKitsuWorks(kind, SEARCH_TRACKER_SOURCE_SCROLL_TITLES),
      ]);
      return paged + found;
    } finally {
      searchNovelGenreSourceScrollInFlight = false;
    }
  }

  async function topUpSearchNovelKitsuSourceLookups(kind: "taste" | "explore") {
    const feed = searchNovelGenreSourceFeed;
    if (!feed || feed.key !== searchNovelGenreSourceKey) return;
    const missing = SEARCH_TRACKER_SOURCE_INITIAL_TITLES - feed.lookedUpCount[kind];
    if (missing <= 0) return;
    await lookUpSearchNovelKitsuWorks(kind, missing);
    // Kitsu novels that arrived during the lookup are taken by the next round.
    if (searchNovelGenreSourceFeed !== feed || feed.lookingUp.has(kind)) return;
    if (feed.lookedUpCount[kind] < SEARCH_TRACKER_SOURCE_INITIAL_TITLES && searchNovelKitsuSourcePending(feed, kind).length > 0) {
      void topUpSearchNovelKitsuSourceLookups(kind);
    }
  }

  // Kitsu novels of the reader's genres the sources have not been asked for yet, with the genre that
  // brought them and the sources to ask: those that cannot list that genre themselves.
  function searchNovelKitsuSourcePending(feed: SearchNovelGenreSourceFeed, kind: "taste" | "explore") {
    const genres = kind === "taste" ? feed.tasteGenres : feed.exploreGenres;
    const cursors = feed[kind];
    const present = new Set(searchNovelSourcePool.map((result) => recommendationTitleKey(result.title, "novel")));
    const sourcesFor = (genre: string) => feed.sources.filter((source) =>
      searchNovelGenreSourceUsable(feed, source, "search")
      && (feed.ignoringSources.has(source.id)
        || !cursors.some((cursor) => cursor.source.id === source.id && cursor.genre === genre)),
    );
    return searchKitsuNovelDiscoveryResults
      .filter((candidate) => !feed.lookedUp.has(candidate.id))
      .filter((candidate) => ![candidate.title, ...(candidate.alternativeTitles ?? [])]
        .map((title) => recommendationTitleKey(title, "novel"))
        .some((titleKey) => searchKnownTitleKeys.has(titleKey) || present.has(titleKey)))
      .flatMap((candidate) => {
        const genre = genres.find((entry) => candidate.tags.includes(entry));
        const sources = genre ? sourcesFor(genre) : [];
        return genre && sources.length > 0 ? [{ candidate, genre, sources }] : [];
      });
  }

  // Kitsu novels of the reader's genres, looked up by title in the sources that cannot list those
  // genres: they become novels the reader can open, with Kitsu's rating and genres. Returns how many
  // were new.
  async function lookUpSearchNovelKitsuWorks(kind: "taste" | "explore", limit: number) {
    const feed = searchNovelGenreSourceFeed;
    const ctrl = searchNovelGenreSourceAbortCtrl;
    if (!feed || !ctrl || feed.key !== searchNovelGenreSourceKey || feed.lookingUp.has(kind)) return 0;
    const pending = searchNovelKitsuSourcePending(feed, kind);
    // Genre by genre, each in the order Kitsu gave it.
    const genres = kind === "taste" ? feed.tasteGenres : feed.exploreGenres;
    const byGenre = genres.map((genre) => pending.filter((entry) => entry.genre === genre));
    const next: typeof pending = [];
    for (let index = 0; next.length < limit && byGenre.some((list) => index < list.length); index += 1) {
      for (const list of byGenre) {
        if (list[index] && next.length < limit) next.push(list[index]);
      }
    }
    if (next.length === 0) return 0;
    for (const { candidate } of next) feed.lookedUp.add(candidate.id);
    feed.lookedUpCount[kind] += next.length;

    const live = () => !ctrl.signal.aborted && searchNovelGenreSourceFeed === feed;
    feed.lookingUp.add(kind);
    let added = 0;
    try {
      for (let start = 0; start < next.length; start += SEARCH_TRACKER_SOURCE_CONCURRENCY) {
        if (!live()) return added;
        const wave = next.slice(start, start + SEARCH_TRACKER_SOURCE_CONCURRENCY);
        const matches = await Promise.all(wave.map((entry) =>
          findSearchNovelKitsuWorkInSources(entry.candidate, entry.sources, feed, ctrl.signal),
        ));
        if (!live()) return added;
        const found = wave.flatMap((entry, index) => {
          const result = matches[index];
          return result ? [{ ...entry, result }] : [];
        });
        if (found.length === 0) continue;
        const links = new Map(searchNovelKitsuSourceLinks);
        for (const { candidate, result } of found) {
          const provider = candidate.providers.find((entry) => entry.kind === "tracker");
          if (!provider) continue;
          links.set(recommendationTitleKey(result.title, "novel"), {
            provider,
            tags: candidate.tags.filter((tag) => tag !== "novel"),
          });
          feed.linkedKeys.add(novelSourceResultKey(result));
          // Already Kitsu's entry: the title is not rated again.
          searchKitsuNovelCursors?.rated.add(recommendationTitleKey(result.title, "novel"));
        }
        searchNovelKitsuSourceLinks = links;
        added += addSearchNovelGenreSourceResults(found.map(({ result, genre }) => ({ result, genre })), false);
      }
    } finally {
      feed.lookingUp.delete(kind);
    }
    return added;
  }

  async function findSearchNovelKitsuWorkInSources(
    candidate: RecommendationCandidate,
    sources: BrowseSourceEntry[],
    feed: SearchNovelGenreSourceFeed,
    signal: AbortSignal,
  ): Promise<NovelSourceSearchResult | null> {
    const titles = [candidate.title, ...(candidate.alternativeTitles ?? [])];
    // Kitsu's title and its first other name in Latin letters: the canonical title is often
    // romanised, while the sources list the English one.
    const queries = [...new Map(titles
      .filter((title, index) => index === 0 || /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u.test(title))
      .map((title) => [recommendationTitleKey(title, "novel"), title] as const)).values()].slice(0, 2);
    for (const source of sources) {
      for (const query of queries) {
        if (signal.aborted || searchNovelGenreSourceFeed !== feed) return null;
        if (!searchNovelGenreSourceUsable(feed, source, "search")) break;
        const results = await withSoftTimeout<NovelSourceSearchResult[] | null>(
          searchInstalledNovelSource(searchNovelSourceScopeInput(), source.novelSource!.pluginId, query, 1).catch(() => null),
          SEARCH_NOVEL_GENRE_SOURCE_TIMEOUT_MS,
          null,
        );
        if (signal.aborted) return null;
        if (!results) {
          missSearchNovelGenreSource(feed, source, "search");
          continue;
        }
        answerSearchNovelGenreSource(feed, source, "search");
        for (const title of titles) {
          const match = bestTrackerTitleMatch(title, results);
          if (match) return match;
        }
      }
    }
    return null;
  }

  function sourceFiltersFor(entry: BrowseSourceEntry): Promise<readonly SourceFilter[]> {
    const sourceId = entry.mangaSource?.id;
    if (!sourceId) return Promise.resolve([]);
    const cacheKey = `${searchRuntimeScopeKey}:${sourceId}`;
    let pending = searchSourceFilterCache.get(cacheKey);
    if (!pending) {
      pending = fetchSourceFilters(sourceId);
      // A failed read is tried again by the next search.
      pending.catch(() => searchSourceFilterCache.delete(cacheKey));
      searchSourceFilterCache.set(cacheKey, pending);
    }
    return pending;
  }

  async function searchGenreSourceCursorsFor(
    sources: BrowseSourceEntry[],
    genres: string[],
  ): Promise<SearchGenreSourceCursor[]> {
    const settled = await Promise.allSettled(sources.map(async (source) => ({ source, filters: await sourceFiltersFor(source) })));
    const readable = settled.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    // Genre by genre, so the first searches already cover every genre.
    return genres.flatMap((genre) => readable.flatMap(({ source, filters }) => {
      const change = sourceGenreFilterChange(filters, genre);
      return change ? [{ source, genre, change, page: 1, done: false }] : [];
    }));
  }

  // Reads the next page of each search, a few at a time. Returns how many works were new.
  async function loadSearchGenreSourcePages(cursors: SearchGenreSourceCursor[], key: string, signal: AbortSignal) {
    let added = 0;
    for (let start = 0; start < cursors.length; start += SEARCH_GENRE_SOURCE_CONCURRENCY) {
      if (signal.aborted || searchGenreSourceKey !== key) return added;
      const wave = cursors.slice(start, start + SEARCH_GENRE_SOURCE_CONCURRENCY);
      const settled = await Promise.allSettled(wave.map(async (cursor) => {
        const page = cursor.page;
        cursor.page += 1;
        const data = await searchSourceManga(
          { source: cursor.source.mangaSource!.id, type: "SEARCH", page, query: "", filters: [cursor.change] },
          signal,
        );
        if (!data.fetchSourceManga.hasNextPage || data.fetchSourceManga.mangas.length === 0) cursor.done = true;
        return withMangaSourceMetadata(
          data.fetchSourceManga.mangas.filter((manga) => !shouldHideNsfw(manga, browseVisibilitySettings)),
          cursor.source,
        ).map((manga) => ({ manga, genre: cursor.genre }));
      }));
      settled.forEach((result, index) => {
        // A source whose filtered search fails (one behind a browser challenge) is not asked again.
        if (result.status === "rejected") wave[index]!.done = true;
      });
      if (signal.aborted || searchGenreSourceKey !== key) return added;
      added += addSearchGenreSourceResults(settled.flatMap((result) => result.status === "fulfilled" ? result.value : []));
    }
    return added;
  }

  function addSearchGenreSourceResults(incoming: Array<{ manga: Manga; genre: string }>, lookUpScores = true) {
    if (incoming.length === 0) return 0;
    const tags = new Map(searchGenreSourceTags);
    for (const { manga, genre } of incoming) {
      const genres = tags.get(manga.id) ?? [];
      if (!genres.includes(genre)) tags.set(manga.id, [...genres, genre]);
    }
    const known = new Set(searchGenreSourceResults.map((manga) => manga.id));
    const fresh = dedupeMangaById(incoming.map((entry) => entry.manga)).filter((manga) => !known.has(manga.id));
    searchGenreSourceTags = tags;
    // The latest pages are the ones a row is waiting for.
    searchGenreSourceResults = [...searchGenreSourceResults, ...fresh].slice(-SEARCH_GENRE_SOURCE_RESULT_CAP);
    if (fresh.length > 0 && lookUpScores) {
      void loadSearchTrackerScoresForTitles(
        fresh.filter((manga) => searchIncludeLibrary || !manga.inLibrary).map((manga) => manga.title),
        SEARCH_GENRE_SCORE_TITLE_LIMIT,
      );
    }
    return fresh.length;
  }

  async function refreshSearchGenreSourceFeed(request: {
    key: string;
    taste: string[];
    explore: string[];
    sources: BrowseSourceEntry[];
  }) {
    searchGenreSourceAbortCtrl?.abort();
    const ctrl = new AbortController();
    searchGenreSourceAbortCtrl = ctrl;
    const { key } = request;
    searchGenreSourceKey = key;
    searchGenreSourceCursors = null;
    searchGenreSourceReadyKey = "";

    const [taste, explore] = await Promise.all([
      searchGenreSourceCursorsFor(request.sources, request.taste),
      searchGenreSourceCursorsFor(request.sources, request.explore),
    ]);
    if (ctrl.signal.aborted || searchGenreSourceKey !== key) return;
    searchGenreSourceCursors = {
      key,
      taste,
      explore,
      tasteGenres: request.taste,
      exploreGenres: request.explore,
      sources: request.sources,
      lookedUp: new Set(),
      failedSources: new Set(),
      lookingUp: new Set(),
      lookedUpCount: { taste: 0, explore: 0 },
    };
    searchGenreSourceReadyKey = key;
    const firstExplore = new Set(request.explore.slice(0, SEARCH_GENRE_SOURCE_INITIAL_EXPLORE));
    await loadSearchGenreSourcePages(
      [...taste, ...explore.filter((cursor) => firstExplore.has(cursor.genre))],
      key,
      ctrl.signal,
    );
  }

  // The next pages of the reader's genres for a row being scrolled: their strongest genres for the
  // rows that follow their taste, the rarely read ones for "outside your usual reads".
  async function loadMoreSearchGenreSources(kind: "taste" | "explore") {
    const cursors = searchGenreSourceCursors;
    const ctrl = searchGenreSourceAbortCtrl;
    if (!cursors || !ctrl || cursors.key !== searchGenreSourceKey || searchGenreSourceScrollInFlight) return 0;
    const next = cursors[kind]
      .filter((cursor) => !cursor.done)
      .sort((a, b) => a.page - b.page)
      .slice(0, SEARCH_GENRE_SOURCE_SCROLL_SEARCHES);
    searchGenreSourceScrollInFlight = true;
    try {
      const [paged, found] = await Promise.all([
        next.length > 0 ? loadSearchGenreSourcePages(next, cursors.key, ctrl.signal) : 0,
        lookUpSearchTrackerWorks(kind, SEARCH_TRACKER_SOURCE_SCROLL_TITLES),
      ]);
      return paged + found;
    } finally {
      searchGenreSourceScrollInFlight = false;
    }
  }

  async function topUpSearchTrackerSourceLookups(kind: "taste" | "explore") {
    const feed = searchGenreSourceCursors;
    if (!feed || feed.key !== searchGenreSourceKey) return;
    const missing = SEARCH_TRACKER_SOURCE_INITIAL_TITLES - feed.lookedUpCount[kind];
    if (missing <= 0) return;
    await lookUpSearchTrackerWorks(kind, missing);
    // Tracker works that arrived during the lookup are taken by the next round.
    if (searchGenreSourceCursors !== feed || feed.lookingUp.has(kind)) return;
    if (feed.lookedUpCount[kind] < SEARCH_TRACKER_SOURCE_INITIAL_TITLES && searchTrackerSourcePending(feed, kind).length > 0) {
      void topUpSearchTrackerSourceLookups(kind);
    }
  }

  // Tracker works of the reader's genres the extensions have not been asked for yet, with the genre
  // that brought them and the extensions to ask: those that cannot search by that genre.
  function searchTrackerSourcePending(feed: SearchGenreSourceFeed, kind: "taste" | "explore") {
    const genres = kind === "taste" ? feed.tasteGenres : feed.exploreGenres;
    const cursors = kind === "taste" ? feed.taste : feed.explore;
    const present = new Set(searchSourceMangaPool.map((manga) => recommendationTitleKey(manga.title, "manga")));
    const sourcesFor = (genre: string) => feed.sources.filter((source) =>
      !feed.failedSources.has(source.id)
      && !cursors.some((cursor) => cursor.source.id === source.id && cursor.genre === genre),
    );
    return (kind === "taste" ? searchTrackerTasteResults : searchTrackerExploreResults)
      .filter((item) => !feed.lookedUp.has(`${item.trackerId}:${item.remoteId}`))
      .filter((item) => !isKnownSearchTrackerResult(item) && !present.has(recommendationTitleKey(item.title, "manga")))
      .flatMap((item) => {
        // The later rarely read genres the row's scroll searches are not in the feed's list.
        const genre = genres.find((entry) => item.genres?.includes(entry))
          ?? (kind === "explore" ? item.genres?.find((entry) => !feed.tasteGenres.includes(entry)) : undefined);
        const sources = genre ? sourcesFor(genre) : [];
        return genre && sources.length > 0 ? [{ item, genre, sources }] : [];
      });
  }

  // Works the trackers found in the reader's genres, looked up by title in the extensions that cannot
  // search by those genres: they become works the reader can open, with the tracker's rating and
  // genres. Returns how many works were new.
  async function lookUpSearchTrackerWorks(kind: "taste" | "explore", limit: number) {
    const feed = searchGenreSourceCursors;
    const ctrl = searchGenreSourceAbortCtrl;
    if (!feed || !ctrl || feed.key !== searchGenreSourceKey || feed.lookingUp.has(kind)) return 0;
    const pending = searchTrackerSourcePending(feed, kind);
    // Genre by genre, each in the order the trackers gave it (the most read format first).
    const genres = kind === "taste" ? feed.tasteGenres : feed.exploreGenres;
    const byGenre = [...new Set([...genres, ...pending.map((entry) => entry.genre)])]
      .map((genre) => pending.filter((entry) => entry.genre === genre));
    const next: typeof pending = [];
    for (let index = 0; next.length < limit && byGenre.some((list) => index < list.length); index += 1) {
      for (const list of byGenre) {
        if (list[index] && next.length < limit) next.push(list[index]);
      }
    }
    if (next.length === 0) return 0;
    for (const { item } of next) feed.lookedUp.add(`${item.trackerId}:${item.remoteId}`);
    feed.lookedUpCount[kind] += next.length;

    feed.lookingUp.add(kind);
    let added = 0;
    try {
      for (let start = 0; start < next.length; start += SEARCH_TRACKER_SOURCE_CONCURRENCY) {
        if (ctrl.signal.aborted || feed.key !== searchGenreSourceKey) return added;
        const wave = next.slice(start, start + SEARCH_TRACKER_SOURCE_CONCURRENCY);
        const matches = await Promise.all(wave.map((entry) =>
          findSearchTrackerWorkInSources(entry.item, entry.sources, feed, ctrl.signal),
        ));
        if (ctrl.signal.aborted || feed.key !== searchGenreSourceKey) return added;
        const found = wave.flatMap((entry, index) => {
          const manga = matches[index];
          return manga ? [{ ...entry, manga }] : [];
        });
        if (found.length === 0) continue;
        searchTrackerSourceLinks = [
          ...searchTrackerSourceLinks,
          ...found.map(({ item, manga }) => ({ ...item, title: manga.title })),
        ];
        added += addSearchGenreSourceResults(found.map(({ manga, genre }) => ({ manga, genre })), false);
      }
    } finally {
      feed.lookingUp.delete(kind);
    }
    return added;
  }

  async function findSearchTrackerWorkInSources(
    item: TrackSearch,
    sources: BrowseSourceEntry[],
    feed: SearchGenreSourceFeed,
    signal: AbortSignal,
  ): Promise<Manga | null> {
    for (const source of sources) {
      if (signal.aborted) return null;
      if (feed.failedSources.has(source.id)) continue;
      try {
        const data = await searchSourceManga(
          { source: source.mangaSource!.id, type: "SEARCH", page: 1, query: item.title },
          signal,
        );
        const mangas = withMangaSourceMetadata(
          data.fetchSourceManga.mangas.filter((manga) => !shouldHideNsfw(manga, browseVisibilitySettings)),
          source,
        );
        const match = bestTrackerTitleMatch(item.title, mangas);
        if (match) return match;
      } catch {
        if (signal.aborted) return null;
        // An extension whose search fails (one behind a browser challenge) is not asked again.
        feed.failedSources.add(source.id);
      }
    }
    return null;
  }

  async function refreshSearchTrackerExploreFeed(
    key: string,
    tracker: BrowseTrackerEntry,
    genres: ExplorationGenres,
    countries: ComicCountry[],
    later: string[] = [],
  ) {
    searchTrackerExploreAbortCtrl?.abort();
    const ctrl = new AbortController();
    searchTrackerExploreAbortCtrl = ctrl;
    searchTrackerExploreKey = key;
    // Each genre in every format the library holds, so the row can keep the library's format mix.
    const searches = genres.include.flatMap((genre) => countries.map((country) => ({ genre, country })));
    const cursors = {
      key,
      tracker,
      exclude: genres.exclude,
      searches: searches.map((search) => ({ ...search, page: 1, done: false })),
      later: later.map((genre) => countries.map((country) => ({ genre, country, page: 0, done: false }))),
      loading: false,
    };
    searchTrackerExploreCursors = cursors;

    const cached = searchTrackerExploreCache.get(key);
    if (cached) {
      searchTrackerExploreResults = cached;
      return;
    }

    // One genre at a time, like the taste search: the other feeds load at the same time and a burst
    // is rate limited.
    const results: TrackSearch[] = [];
    let failed = false;
    for (const search of cursors.searches) {
      try {
        const media = await fetchSearchExploreAniListCatalog(tracker, search.genre, genres.exclude, search.country, ctrl.signal);
        // A search that did not fill its first page has no second one for the scroll to read.
        if (media.length < SEARCH_EXPLORE_PER_GENRE) search.done = true;
        results.push(...media);
      } catch {
        failed = true;
        break;
      }
      if (ctrl.signal.aborted || searchTrackerExploreKey !== key) return;
      searchTrackerExploreResults = capProviderResults(dedupeTrackSearches(results));
    }
    if (ctrl.signal.aborted || searchTrackerExploreKey !== key) return;
    if (!failed) {
      searchTrackerExploreCache.set(key, searchTrackerExploreResults);
      return;
    }
    // Rate limited or offline: keep what arrived and try the whole search again a little later.
    const retries = searchTrackerExploreRetries.get(key) ?? 0;
    if (retries >= SEARCH_TASTE_MAX_RETRIES) return;
    searchTrackerExploreRetries.set(key, retries + 1);
    window.setTimeout(() => {
      if (searchTrackerExploreKey === key && !ctrl.signal.aborted) searchTrackerExploreKey = "";
    }, SEARCH_TASTE_RETRY_MS);
  }

  // The next page of a few of the rarely read genres' searches, for "outside your usual reads" being
  // scrolled. Returns how many works were new.
  async function loadMoreSearchTrackerExplore() {
    const cursors = searchTrackerExploreCursors;
    const ctrl = searchTrackerExploreAbortCtrl;
    if (!cursors || !ctrl || cursors.key !== searchTrackerExploreKey || cursors.loading) return 0;
    // The row keeps the library's format mix and ends where its main format runs out, so each
    // format's searches are read in proportion to its share of the library, and the next rarely
    // read genre opens once the main format's searches run out.
    const weights = searchRecommendationResult.profile.contentTypeWeights;
    const share = (country: ComicCountry) =>
      Math.max(0.01, weights.get(SEARCH_EXPLORE_COUNTRY_FORMAT[country]) ?? 0);
    const mainCountry = cursors.searches
      .map((search) => search.country)
      .reduce<ComicCountry | null>((best, country) => (!best || share(country) > share(best) ? country : best), null);
    if (cursors.later.length > 0 && !cursors.searches.some((search) => !search.done && search.country === mainCountry)) {
      cursors.searches.push(...cursors.later.shift()!);
    }
    const next = cursors.searches
      .filter((search) => !search.done)
      .sort((a, b) => (a.page / share(a.country)) - (b.page / share(b.country)))
      .slice(0, SEARCH_EXPLORE_SCROLL_SEARCHES);
    if (next.length === 0) return 0;
    const before = searchTrackerExploreResults.length;
    cursors.loading = true;
    try {
      for (const search of next) {
        let media: TrackSearch[];
        try {
          media = await fetchSearchExploreAniListCatalog(
            cursors.tracker, search.genre, cursors.exclude, search.country, ctrl.signal, search.page + 1,
          );
        } catch {
          // Rate limited or offline: the next scroll asks again.
          break;
        }
        if (ctrl.signal.aborted || searchTrackerExploreKey !== cursors.key) return 0;
        search.page += 1;
        if (media.length < SEARCH_EXPLORE_PER_GENRE) search.done = true;
        searchTrackerExploreResults = dedupeTrackSearches([...searchTrackerExploreResults, ...media])
          .slice(0, SEARCH_EXPLORE_RESULT_CAP);
      }
    } finally {
      cursors.loading = false;
    }
    return searchTrackerExploreResults.length - before;
  }

  function isKnownSearchTrackerResult(item: TrackSearch) {
    const providerKey = recommendationTrackerRemoteKey(item.trackerId, item.remoteId);
    if (providerKey && searchKnownProviderKeys.has(providerKey)) return true;
    return (["manga", "manhwa", "manhua"] as const)
      .some((contentType) => searchKnownTitleKeys.has(recommendationTitleKey(item.title, contentType)));
  }

  // One request at a time: AniList rate limits bursts, and the other feeds load at the same time.
  // Works the reader already has are left out, and a search reads on until it finds enough new ones.
  async function refreshSearchTrackerTasteFeed(key: string, tracker: BrowseTrackerEntry, requests: TasteCatalogRequest[]) {
    searchTrackerTasteAbortCtrl?.abort();
    const ctrl = new AbortController();
    searchTrackerTasteAbortCtrl = ctrl;
    searchTrackerTasteKey = key;

    const cached = searchTrackerTasteCache.get(key);
    if (cached) {
      searchTrackerTasteResults = cached;
      return;
    }

    const collected: TrackSearch[] = [];
    let requestCount = 0;
    let failed = false;
    for (const [index, request] of requests.entries()) {
      // Every search gets its own pages before any reads further.
      const reserved = requests.slice(index + 1).reduce((sum, next) => sum + next.pages, 0);
      let found = 0;
      for (let page = 1; page <= request.pages + SEARCH_TASTE_EXTRA_PAGES; page += 1) {
        if (found >= request.pages * SEARCH_TASTE_NEW_PER_PAGE) break;
        if (page > request.pages && requestCount + reserved >= SEARCH_TASTE_MAX_REQUESTS) break;
        requestCount += 1;
        let results: TrackSearch[];
        try {
          results = await fetchSearchTasteAniListCatalog(tracker, request, page, ctrl.signal);
        } catch {
          failed = true;
          break;
        }
        if (ctrl.signal.aborted || searchTrackerTasteKey !== key) return;
        const fresh = results.filter((item) => !isKnownSearchTrackerResult(item));
        found += fresh.length;
        collected.push(...fresh);
        if (results.length < TRACKER_CATALOG_PAGE_SIZE) break;
      }
      if (ctrl.signal.aborted || searchTrackerTasteKey !== key) return;
      searchTrackerTasteResults = capProviderResults(dedupeTrackSearches(collected));
    }
    if (!failed) {
      searchTrackerTasteCache.set(key, searchTrackerTasteResults);
      return;
    }
    // Rate limited or offline: keep what arrived and try the whole search again a little later.
    const retries = searchTrackerTasteRetries.get(key) ?? 0;
    if (retries >= SEARCH_TASTE_MAX_RETRIES) return;
    searchTrackerTasteRetries.set(key, retries + 1);
    window.setTimeout(() => {
      if (searchTrackerTasteKey === key && !ctrl.signal.aborted) searchTrackerTasteKey = "";
    }, SEARCH_TASTE_RETRY_MS);
  }

  async function refreshSearchTrackerTrendingFeed(key: string, trackers: BrowseTrackerEntry[]) {
    searchTrackerTrendingKey = key;
    searchTrackerTrendingLoading = true;
    const usableTrackers = usableSearchTrackers(trackers);

    if (usableTrackers.length === 0) {
      searchTrackerTrendingResults = [];
      searchTrackerTrendingLoading = false;
      return;
    }

    try {
      const requests = usableTrackers.flatMap((tracker) => [
        fetchSearchTrendingTrackerCatalog(tracker, 1).catch(() => [] as TrackSearch[]),
        fetchSearchTrendingTrackerCatalog(tracker, 2).catch(() => [] as TrackSearch[]),
        // Global trending is almost all Japanese; Korean and Chinese pages give manhwa and manhua
        // readers candidates in their own formats.
        ...(trackerProviderKind(tracker) === "anilist"
          ? (["KR", "CN"] as const).map((country) =>
            fetchSearchTrendingAniListCatalog(tracker, 1, country).catch(() => [] as TrackSearch[]))
          : []),
      ]);
      // Publish each page as it lands so one slow tracker does not hold back the others.
      let collected: TrackSearch[] = [];
      await Promise.all(requests.map(async (request) => {
        const results = await request;
        if (searchTrackerTrendingKey !== key || results.length === 0) return;
        collected = [...collected, ...results];
        searchTrackerTrendingResults = capProviderResults(dedupeTrackSearches(collected));
      }));
      if (searchTrackerTrendingKey !== key) return;
      searchTrackerTrendingPage = 2;
      window.setTimeout(() => {
        if (searchTrackerTrendingKey === key) void prefetchSearchTrackerTrendingPages(3, 2);
      }, 250);
    } finally {
      if (searchTrackerTrendingKey === key) {
        searchTrackerTrendingLoading = false;
      }
    }
  }

  async function loadSearchTrackerTrendingMore() {
    const usableTrackers = usableSearchTrackers(searchScoreTrackers);
    if (usableTrackers.length === 0 || searchTrackerTrendingLoading) return false;

    searchTrackerTrendingLoading = true;
    const nextPage = searchTrackerTrendingPage + 1;
    try {
      const results = (await Promise.all(
        usableTrackers.map((tracker) =>
          fetchSearchTrendingTrackerCatalog(tracker, nextPage).catch(() => [] as TrackSearch[]),
        ),
      )).flat();
      if (results.length === 0) return false;
      searchTrackerTrendingResults = capProviderResults(dedupeTrackSearches([...searchTrackerTrendingResults, ...results]));
      searchTrackerTrendingPage = nextPage;
      return true;
    } finally {
      searchTrackerTrendingLoading = false;
    }
  }

  async function prefetchSearchTrackerTrendingPages(startPage: number, pageCount: number) {
    const usableTrackers = usableSearchTrackers(searchScoreTrackers);
    if (usableTrackers.length === 0) return;
    const expectedKey = searchTrackerTrendingKey;
    const pages = Array.from({ length: pageCount }, (_, index) => startPage + index);
    const results = (await Promise.all(pages.flatMap((page) =>
      usableTrackers.map((tracker) =>
        fetchSearchTrendingTrackerCatalog(tracker, page).catch(() => [] as TrackSearch[]),
      ),
    ))).flat();
    if (searchTrackerTrendingKey !== expectedKey || results.length === 0) return;
    searchTrackerTrendingResults = capProviderResults(dedupeTrackSearches([...searchTrackerTrendingResults, ...results]));
    searchTrackerTrendingPage = Math.max(searchTrackerTrendingPage, startPage + pageCount - 1);
  }

  async function fetchTrackerCatalogPage(tracker: BrowseTrackerEntry, page: number) {
    const provider = trackerProviderKind(tracker);
    if (provider === "anilist") return fetchAniListTrackerCatalog(tracker, page);
    if (provider === "mal") return fetchMalTrackerCatalog(tracker, page);
    return fetchGenericTrackerCatalog(tracker, page);
  }

  async function loadTrackerCatalogFeed(key: string) {
    const tracker = discoverFocusedTracker;
    if (!tracker) return;

    trackerCatalogLoadedKey = key;
    trackerCatalogLoading = true;
    trackerCatalogLoadingMore = false;
    trackerCatalogError = "";
    trackerCatalogResults = [];
    trackerCatalogPage = 1;

    try {
      const incoming = await fetchTrackerCatalogPage(tracker, 1);
      if (trackerCatalogLoadedKey !== key) return;
      trackerCatalogResults = capProviderResults(dedupeTrackSearches(incoming));
    } catch (error) {
      if (trackerCatalogLoadedKey !== key) return;
      trackerCatalogError = error instanceof Error ? error.message : translate("browse_trackerCatalogError");
    } finally {
      if (trackerCatalogLoadedKey === key) trackerCatalogLoading = false;
    }
  }

  async function loadTrackerCatalogMore() {
    const tracker = discoverFocusedTracker;
    if (!tracker || trackerCatalogLoading || trackerCatalogLoadingMore) return;

    const nextPage = trackerCatalogPage + 1;
    trackerCatalogLoadingMore = true;
    try {
      const incoming = await fetchTrackerCatalogPage(tracker, nextPage);
      trackerCatalogResults = capProviderResults(dedupeTrackSearches([...trackerCatalogResults, ...incoming]));
      if (incoming.length > 0) trackerCatalogPage = nextPage;
    } catch (error) {
      console.error(error);
    } finally {
      trackerCatalogLoadingMore = false;
    }
  }

  async function loadDiscoverFeed(key: string) {
    discoverAbortCtrl?.abort();
    const ctrl = new AbortController();
    discoverAbortCtrl = ctrl;
    discoverLoadedKey = key;
    discoverLoading = true;
    discoverError = "";
    discoverMangaResults = [];
    discoverNovelResults = [];
    discoverCurrentPage = 1;
    discoverHasNextPage = false;
    discoverLoadingMore = false;

    try {
      if (activeContentType === "novels") {
        const settled = await Promise.allSettled(discoverFeedSources.map(async (entry) => {
          if (!entry.novelSource || ctrl.signal.aborted) return [] as NovelSourceSearchResult[];
          return browseInstalledNovelSource({
            profileId: store.runtimeResolvedLocalProfileId,
            serverUrl: store.runtimeServerUrl,
          }, entry.novelSource.pluginId, 1);
        }));
        const results = settled.flatMap((result) =>
          result.status === "fulfilled" ? result.value : [],
        );
        if (discoverLoadedKey !== key) return;
        discoverNovelResults = results.slice(0, 48);
        discoverHasNextPage = results.length > 0;
        const failures = settled.filter((result) => result.status === "rejected");
        if (discoverNovelResults.length === 0 && failures.length > 0) {
          const firstFailure = failures[0] as PromiseRejectedResult;
          discoverError = firstFailure.reason instanceof Error
            ? firstFailure.reason.message
            : translate("browse_novelDiscoveryError");
        }
        return;
      }

      const fetchType = catalogFeed === "latest" ? "LATEST" : "POPULAR";
      const fallbackTerms = catalogFeed === "latest"
        ? ["new", "latest", "chapter", "update"]
        : ["action", "romance", "fantasy", "adventure"];
      const settled = await Promise.allSettled(discoverFeedSources.map(async (entry) => {
        if (!entry.mangaSource || ctrl.signal.aborted) return [] as Manga[];
        try {
          const d = await searchSourceManga(
            { source: entry.mangaSource.id, type: fetchType, page: 1, query: null },
            ctrl.signal,
          );
          const popular = withMangaSourceMetadata(
            d.fetchSourceManga.mangas.filter((m) => !shouldHideNsfw(m, browseVisibilitySettings)),
            entry,
          );
          if (popular.length > 0) {
            return popular;
          }
        } catch (error) {
          if (ctrl.signal.aborted) return [] as Manga[];
          console.warn(`Discover ${fetchType} failed for ${entry.displayName}; trying keyword fallback.`, error);
        }

        for (const term of fallbackTerms) {
          if (ctrl.signal.aborted) return [] as Manga[];
          const fallback = await fetchSourceMangaSearchWithFallback({
            sourceId: entry.mangaSource.id,
            query: term,
            signal: ctrl.signal,
          });
          const visible = withMangaSourceMetadata(
            fallback.filter((m) => !shouldHideNsfw(m, browseVisibilitySettings)),
            entry,
          );
          if (visible.length > 0) {
            return visible;
          }
        }
        return [] as Manga[];
      }));
      const results = settled.flatMap((result) =>
        result.status === "fulfilled" ? result.value : [],
      );
      if (discoverLoadedKey !== key) return;
      discoverMangaResults = dedupeMangaByTitle(dedupeMangaById(results), store.settings.mangaLinks).slice(0, 48);
      discoverHasNextPage = settled.some((result) =>
        result.status === "fulfilled" && result.value.length > 0,
      );
      const failures = settled.filter((result) => result.status === "rejected");
      if (discoverMangaResults.length === 0 && failures.length > 0) {
        const firstFailure = failures[0] as PromiseRejectedResult;
        discoverError = firstFailure.reason instanceof Error
          ? firstFailure.reason.message
          : translate("browse_discoveryError");
      }
    } catch (error) {
      if (discoverLoadedKey !== key) return;
      discoverError = error instanceof Error ? error.message : translate("browse_discoveryError");
    } finally {
      if (discoverLoadedKey === key && discoverAbortCtrl === ctrl) discoverLoading = false;
      if (activeContentType === "novels") {
        void shutdownInstalledNovelSourcesRuntime().catch(() => {});
      }
    }
  }

  async function loadDiscoverMore() {
    if (discoverFocusedTracker || discoverLoadingMore || discoverLoading || !discoverHasNextPage || discoverFeedSources.length === 0) return;
    const page = discoverCurrentPage + 1;
    const key = discoverLoadedKey;
    discoverLoadingMore = true;
    try {
      if (activeContentType === "novels") {
        const settled = await Promise.allSettled(discoverFeedSources.map(async (entry) => {
          if (!entry.novelSource) return [] as NovelSourceSearchResult[];
          return browseInstalledNovelSource({
            profileId: store.runtimeResolvedLocalProfileId,
            serverUrl: store.runtimeServerUrl,
          }, entry.novelSource.pluginId, page);
        }));
        if (discoverLoadedKey !== key) return;
        const incoming = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
        discoverNovelResults = capProviderResults([...discoverNovelResults, ...incoming]);
        discoverCurrentPage = page;
        discoverHasNextPage = incoming.length > 0;
        return;
      }

      const fetchType = catalogFeed === "latest" ? "LATEST" : "POPULAR";
      const settled = await Promise.allSettled(discoverFeedSources.map(async (entry) => {
        if (!entry.mangaSource) return { mangas: [] as Manga[], hasNextPage: false };
        const d = await searchSourceManga(
          { source: entry.mangaSource.id, type: fetchType, page, query: null },
        );
        return {
          mangas: withMangaSourceMetadata(
            d.fetchSourceManga.mangas.filter((m) => !shouldHideNsfw(m, browseVisibilitySettings)),
            entry,
          ),
          hasNextPage: d.fetchSourceManga.hasNextPage,
        };
      }));
      if (discoverLoadedKey !== key) return;
      const incoming = settled.flatMap((result) => result.status === "fulfilled" ? result.value.mangas : []);
      discoverMangaResults = capProviderResults(dedupeMangaByTitle(
        dedupeMangaById([...discoverMangaResults, ...incoming]),
        store.settings.mangaLinks,
      ));
      discoverCurrentPage = page;
      discoverHasNextPage = settled.some((result) => result.status === "fulfilled" && result.value.hasNextPage);
    } catch (error) {
      console.error(error);
    } finally {
      discoverLoadingMore = false;
      if (activeContentType === "novels") {
        void shutdownInstalledNovelSourcesRuntime().catch(() => {});
      }
    }
  }

  $effect(() => {
    const key = [
      activeBrowseTab,
      activeContentType,
      catalogFeed,
      includeNsfwSources ? "nsfw" : "safe",
      src_selectedLang,
      discoverSelectedSource,
      discoverSelectedTracker ?? "all-tracking",
      discoverFeedSources.map((source) => source.id).join(","),
      tag_activeTags.join(","),
    ].join("|");

    if (activeBrowseTab !== "browse" || tag_hasActiveTags || discoverFocusedTracker || discoverFeedSources.length === 0) return;
    if (discoverLoadedKey === key) return;
    void loadDiscoverFeed(key);
  });

  $effect(() => {
    const key = [
      activeBrowseTab,
      activeContentType,
      catalogFeed,
      includeNsfwSources ? "nsfw" : "safe",
      discoverSelectedTracker ?? "all-tracking",
    ].join("|");

    if (activeBrowseTab !== "browse" || tag_hasActiveTags || !discoverFocusedTracker) return;
    if (trackerCatalogLoadedKey === key) return;
    void loadTrackerCatalogFeed(key);
  });

  $effect(() => {
    if (genreMode !== tag_tagMode) {
      tag_tagMode = genreMode;
    }
  });

  $effect(() => {
    if (activeBrowseTab === "keyword" && searchQuery !== kw_query) {
      kw_query = searchQuery;
    }
  });

  $effect(() => {
    if (tag_tagMode !== genreMode) {
      genreMode = tag_tagMode;
    }
  });

  $effect(() => {
    if (selectedGenres !== tag_activeTags) {
      selectedGenres = tag_activeTags;
    }
  });
  const src_hiddenByLanguageCount = $derived(
    src_selectedLang === "all"
      ? 0
      : kw_contentVisibleSources.filter((source) => source.lang !== src_selectedLang).length,
  );
  async function srcFetchBrowse(src: Source, type: "POPULAR" | "SEARCH", q?: string, page = 1) {
    src_abortCtrl?.abort();
    const ctrl = new AbortController();
    src_abortCtrl = ctrl;
    src_loadingBrowse = true;
    src_browseError = null;
    if (page === 1) { src_browseResults = []; }
    try {
      const d = await searchSourceManga(
        { source: src.id, type, page, query: q ?? null }, ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      const incoming = withMangaSourceMetadata(
        d.fetchSourceManga.mangas.filter((m) => !shouldHideNsfw(m, browseVisibilitySettings)),
        src,
      );
      src_browseResults = page === 1 ? incoming : [...src_browseResults, ...incoming];
      src_hasNextPage = d.fetchSourceManga.hasNextPage;
      src_currentPage = page;
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        console.error(e);
        src_browseError = sourceBrowseErrorBody(e, "manga");
      }
    } finally {
      if (!ctrl.signal.aborted) src_loadingBrowse = false;
    }
  }

  function srcSelectSource(src: Source | BrowseSourceEntry) {
    if ("contentKind" in src) {
      srcSelectBrowseSource(src);
      return;
    }
    src_activeSource = src; src_browseQuery = ""; src_submitted = "";
    src_activeNovelSource = null;
    src_novelBrowseResults = [];
    selectedSource = src.id;
    srcFetchBrowse(src, "POPULAR");
  }

  async function srcFetchNovelBrowse(src: InstalledNovelSourceDescriptor, type: "POPULAR" | "SEARCH", q?: string, page = 1) {
    src_abortCtrl?.abort();
    const ctrl = new AbortController();
    src_abortCtrl = ctrl;
    src_loadingBrowse = true;
    src_browseError = null;
    if (page === 1) {
      src_novelBrowseResults = [];
    }
    try {
      const incoming = type === "SEARCH" && q
        ? await searchInstalledNovelSource({
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        }, src.pluginId, q, page)
        : await browseInstalledNovelSource({
          profileId: store.runtimeResolvedLocalProfileId,
          serverUrl: store.runtimeServerUrl,
        }, src.pluginId, page);
      if (ctrl.signal.aborted) return;
      src_novelBrowseResults = page === 1 ? incoming : [...src_novelBrowseResults, ...incoming];
      src_hasNextPage = incoming.length > 0;
      src_currentPage = page;
    } catch (e: unknown) {
      if ((e as { name?: string })?.name !== "AbortError") {
        console.error(e);
        src_browseError = sourceBrowseErrorBody(e, "novels");
      }
    } finally {
      await shutdownInstalledNovelSourcesRuntime().catch(() => {});
      if (!ctrl.signal.aborted) src_loadingBrowse = false;
    }
  }

  function srcSelectBrowseSource(entry: BrowseSourceEntry) {
    if (entry.contentKind === "novels" && entry.novelSource) {
      src_activeSource = null;
      src_activeNovelSource = entry.novelSource;
      src_browseResults = [];
      src_browseQuery = "";
      src_submitted = "";
      selectedSource = entry.id;
      void srcFetchNovelBrowse(entry.novelSource, "POPULAR");
      return;
    }
    if (entry.mangaSource) {
      srcSelectSource(entry.mangaSource);
    }
  }

  function srcHandleSearch() {
    if ((!src_activeSource && !src_activeNovelSource) || !src_browseQuery.trim()) return;
    src_submitted = src_browseQuery.trim();
    if (src_activeSource) {
      srcFetchBrowse(src_activeSource, "SEARCH", src_browseQuery.trim());
      return;
    }
    if (src_activeNovelSource) {
      void srcFetchNovelBrowse(src_activeNovelSource, "SEARCH", src_browseQuery.trim());
    }
  }

  function srcClearSearch() {
    src_browseQuery = ""; src_submitted = "";
    if (src_activeSource) srcFetchBrowse(src_activeSource, "POPULAR");
    if (src_activeNovelSource) void srcFetchNovelBrowse(src_activeNovelSource, "POPULAR");
  }

  async function srcOpenNovelDetail(result: NovelSourceSearchResult) {
    if (!src_activeNovelSource) return;
    await openNovelSourceResult(src_activeNovelSource, result);
  }

  async function openNovelSourceResult(source: InstalledNovelSourceDescriptor, result: NovelSourceSearchResult) {
    if (src_openingNovelPath !== null) return;
    kw_abortCtrl?.abort();
    src_openingNovelPath = result.path;
    try {
      const detail = await readInstalledNovelDetails({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }, source.pluginId, result.path, {
        title: result.title,
        coverUrl: result.coverUrl,
      });
      setActiveNovelDetail({
        novel: detail,
        inLibrary: novelLibraryState ? isNovelInLibrary(novelLibraryState, createNovelLibraryId(result.sourceId, result.path)) : false,
      });
    } catch (error) {
      const message = sourceBrowseErrorBody(error, "novels");
      const nextState = await refreshSetupState();
      if (nextState.kind === "server_offline" || nextState.kind === "server_initializing") {
        src_browseError = message || translate("ui_epigraphCouldnTOpenThisNovel");
      } else {
        addToast({
          kind: "error",
          title: translate("novelSources_errors_openDetailTitle"),
          body: message || translate("ui_epigraphCouldnTOpenThisNovel"),
        });
      }
    } finally {
      src_openingNovelPath = null;
    }
  }

  $effect(() => {
    const nextId = src_activeSource?.id ?? src_activeNovelSource?.pluginId ?? "";
    if (selectedSource !== nextId) {
      selectedSource = nextId;
    }
  });

  onDestroy(() => {
    releaseBrowseTransientState();
    void shutdownInstalledNovelSourcesRuntime();
    document.body.classList.remove("epigraph-browse-search-engaged");
  });
</script>

<div class="root" class:root--embedded={presentation === "embedded"} bind:this={browseRoot}>
  <AppTopbar className="browse-topbar">
    {#snippet center()}
      <div class="browse-topbar__center" aria-hidden="true"></div>
    {/snippet}

    {#snippet right()}
      {#if presentation === "page"}
      <div class="browse-topbar__right">
        <ActivityButton />
        <WindowControlsInline />
      </div>
      {/if}
    {/snippet}
  </AppTopbar>

  <div class="browseHeader" class:browseHeaderSource={activeBrowseTab === "source"}>
    <nav class="browseKindSwitch browseKindInline" aria-label={$_("browse.contentType")}>
      <button
        type="button"
        class="browseKindButton"
        class:is-active={shownContentType === "manga"}
        aria-pressed={shownContentType === "manga"}
        onclick={() => pickContentType("manga")}
      >
        {$_("common.comics")}
      </button>
      <button
        type="button"
        class="browseKindButton"
        class:is-active={shownContentType === "novels"}
        aria-pressed={shownContentType === "novels"}
        onclick={() => pickContentType("novels")}
      >
        {$_("common.books")}
      </button>
    </nav>

    {#if activeBrowseTab !== "source"}
      <div class="browseTabRow browseSubtabs">
        <div class="browseTabs" aria-label="Browse views">
          <button class="browseHeaderTab browseSubtab" class:browseSubtabActive={activeBrowseTab === "keyword"} class:is-active={activeBrowseTab === "keyword"} aria-pressed={activeBrowseTab === "keyword"} onclick={() => selectBrowseTab("keyword")}>
            {browseTabLabel("keyword")}
          </button>
          <button class="browseHeaderTab browseSubtab" class:browseSubtabActive={activeBrowseTab === "browse"} class:is-active={activeBrowseTab === "browse"} aria-pressed={activeBrowseTab === "browse"} onclick={() => selectBrowseTab("browse")}>
            {browseTabLabel("browse")}
          </button>
        </div>
        <label class="browseHeaderSearch">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input
            bind:this={browseSearchInput}
            value={searchQuery}
            role="combobox"
            aria-expanded={store.searchOpen}
            aria-controls="epigraph-search-results"
            aria-activedescendant={store.searchOpen ? store.searchActiveResultId ?? undefined : undefined}
            aria-autocomplete="list"
            aria-label={activeBrowseTab === "keyword" ? "Search all sources" : browseSearchPlaceholder()}
            placeholder={activeBrowseTab === "keyword" ? "Search all sources" : browseSearchPlaceholder()}
            oninput={(event) => {
              const value = (event.currentTarget as HTMLInputElement).value;
              handleTopbarSearchInput(value);
              openBrowseSearchPalette(value);
            }}
            onfocus={handleBrowseSearchFocus}
            onclick={handleBrowseSearchFocus}
            onblur={handleBrowseSearchBlur}
            onkeydown={(event) => event.key === "Enter" && handleSearch(searchQuery)}
          />
        </label>
      </div>
    {/if}
  </div>

  {#if activeBrowseTab === "keyword"}
    {#if !kw_submitted}
      <section class="searchLanding">
        <div class="searchCanvas">
          <main class="searchMainColumn">
          <p class="searchSrOnly" role="status">{searchHeroStatusText}</p>
          {#if searchViewSections.length > 0}
            <div class="searchPickFilters" role="group" aria-label={$_("browse.search.title")}>
              <button type="button" aria-pressed={!activeSearchSection} onclick={() => { searchSectionFilter = null; }}>
                {$_("browse.search.allPicks")}
              </button>
              {#each searchViewSections as section (section.key)}
                <button type="button" aria-pressed={activeSearchSection?.key === section.key} onclick={() => { searchSectionFilter = section.key; }}>
                  {recommendationSectionTitle(section)}
                </button>
              {/each}
            </div>
          {/if}

          {#if searchRecommendationHydrating}
            <div class="searchRecommendationSkeleton" role="status" use:trackSearchSkeleton>
              <span class="searchSrOnly">{$_("browse.search.preparingRecommendations")}</span>
              {#each Array(SEARCH_SKELETON_SECTION_COUNT) as _, sectionIndex (sectionIndex)}
                <div class="searchRecommendationSection" aria-hidden="true">
                  <div class="searchRecommendationHeader">
                    <div class="searchSkeletonHeading">
                      <div class="skeleton searchSkeletonTitle"></div>
                      <div class="skeleton searchSkeletonReason"></div>
                    </div>
                  </div>
                  <div class="searchRecommendationRow searchSkeletonRow">
                    {#each Array(SEARCH_SKELETON_CARD_COUNT) as _, cardIndex (cardIndex)}
                      <div class="skCard" style:--sk-index={cardIndex}>
                        <div class="skeleton skCover"></div>
                        <div class="skeleton skTitle"></div>
                      </div>
                    {/each}
                  </div>
                </div>
              {/each}
            </div>
          {:else if searchEmptyStateMessage}
            {#if setupState && setupState.kind !== "ready"}
              <div class="setup-banner">
                <SetupStatusCard
                  state={setupState}
                  surface="search"
                  onAddManually={openRepoManagerFlow}
                  onOpenExtensions={() => { activeBrowseTab = "source"; }}
                  onRetry={refreshSetupState}
                />
              </div>
            {:else}
              <NocturneState
                layout="compact"
                tone="info"
                icon="info"
                eyebrow={$_("browse.search.statusEyebrow")}
                title={$_("browse.search.recommendationsUnavailable")}
                body={searchEmptyStateMessage}
              />
            {/if}
          {:else}
            {#each visibleSearchSections as section, sectionIndex (section.key)}
              <section class="searchRecommendationSection" use:arriveAfterSearchSkeleton={sectionIndex}>
                <div class="searchRecommendationHeader">
                  <div>
                    <h3>{recommendationSectionTitle(section)}</h3>
                    <p>{recommendationSectionReason(section)}</p>
                  </div>
                  {#if section.items.length > 0 || canLoadSearchSectionMore(section.key)}
                    <div class="searchRailControls" aria-label={$_("recommendations.rail.controls", { values: { title: recommendationSectionTitle(section) } })}>
                      <button type="button" aria-label={$_("recommendations.rail.previous", { values: { title: recommendationSectionTitle(section) } })} onclick={() => scrollSearchSection(section.key, -1)}>
                        <span class="material-symbols-outlined" aria-hidden="true">chevron_left</span>
                      </button>
                      <button type="button" aria-label={$_("recommendations.rail.next", { values: { title: recommendationSectionTitle(section) } })} onclick={() => section.items.length > 0 ? advanceSearchSection(section.key) : loadMoreSearchRecommendations(section.key)}>
                        <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                      </button>
                    </div>
                  {/if}
                </div>
                {#if section.items.length > 0}
                  <div
                    class="searchRecommendationRow"
                    class:searchRecommendationRow--grid={Boolean(activeSearchSection)}
                    data-search-row={section.key}
                    use:railScroll
                    aria-busy={isSearchSectionLoadingMore(section.key)}
                    onscroll={(event) => handleSearchRailScroll(section.key, event)}
                    in:arrive={{ y: 10 }}
                  >
                    {#each section.items as item, itemIndex (item.candidate.id)}
                      {@const bannerInfo = getRecommendationBannerInfo(item)}
                      <button
                        class="n-library-card"
                        onclick={() => openSearchRecommendation(item)}
                        in:arrive={{ y: 10, delay: (itemIndex % SEARCH_CARD_STAGGER_BATCH) * SEARCH_CARD_STAGGER_MS }}
                      >
                        <div class="card-cover-container searchRecommendationCard">
                          <div class="n-library-card__cover">
                            {#if hasSearchCover(item.candidate)}
                              <span class="skeleton searchCoverSkeleton" aria-hidden="true"></span>
                              <img
                                src={resolveMangaCoverUrl(item.candidate.coverUrl, { context: "browse", persistence: "memory" })}
                                alt={item.candidate.title}
                                loading="lazy"
                                decoding="async"
                                fetchpriority="low"
                                data-cover-state="loading"
                                use:revealSearchCover
                                onerror={() => markSearchCoverFailed(item.candidate)}
                              />
                            {:else}
                              <div class="searchCoverPlaceholder" aria-hidden="true">
                                <span>{item.candidate.title}</span>
                              </div>
                            {/if}
                          </div>
                          {#if bannerInfo}
                            <div class="source-metric-banner" aria-label={$_("ui_trackerRatingBanner")}>
                              <span
                                class="source-metric-flag"
                                aria-label={bannerInfo.tracker}
                                style="background-color: {getTrackerBgColor(bannerInfo.tracker)};"
                              >
                                {#if bannerInfo.tracker === "anilist"}
                                  <!-- AniList Icon -->
                                  <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M24 17.53v2.421c0 .71-.391 1.101-1.1 1.101h-5l-.057-.165L11.84 3.736c.106-.502.46-.788 1.053-.788h2.422c.71 0 1.1.391 1.1 1.1v12.38H22.9c.71 0 1.1.392 1.1 1.101z" fill="#02a9ff"/>
                                    <path d="M11.034 2.947l6.337 18.104h-4.918l-1.052-3.131H6.019l-1.077 3.131H0L6.361 2.948h4.673zm-.66 10.96-1.69-5.014-1.541 5.015h3.23z" fill="#fff"/>
                                  </svg>
                                {:else if bannerInfo.tracker === "myanimelist"}
                                  <!-- MyAnimeList Icon -->
                                  <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M14.921 6.479c-.82 0-3.683 0-4.947 3.156-.662 1.652-.986 4.812.876 7.886l1.934-1.41s-.767-1.095-1.083-3.191h2.897l.022 3.19h2.604V8.835h-2.581v2.043l-2.46-.023s.413-2.408 2.877-2.336h2.454l-.572-2.04ZM0 6.528v9.624h2.348v-5.84l2.031 2.664 2.047-2.652v5.828h2.336V6.528H6.437L4.368 9.474 2.31 6.528Zm18.447.022v9.583h5.022L24 14.09h-3.232V6.55Z" fill="#fff"/>
                                  </svg>
                                {:else if bannerInfo.tracker === "kitsu"}
                                  <!-- Kitsu Icon -->
                                  <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M1.429 5.441a12.478 12.478 0 0 0 1.916 2.056c.011.011.022.011.022.022.452.387 1.313.947 1.937 1.173 0 0 3.886 1.496 4.091 1.582a1.4 1.4 0 0 0 .237.075.694.694 0 0 0 .808-.549c.011-.065.022-.172.022-.248V5.161c.011-.667-.205-1.679-.398-2.239 0-.011-.011-.022-.011-.032A11.979 11.979 0 0 0 8.824.36L8.781.285a.697.697 0 0 0-.958-.162c-.054.032-.086.075-.129.119L7.608.36a4.743 4.743 0 0 0-.786 3.412 8.212 8.212 0 0 0-.775.463c-.043.032-.42.291-.71.56A4.803 4.803 0 0 0 1.87 4.3c-.043.011-.097.021-.14.032-.054.022-.107.043-.151.076a.702.702 0 0 0-.193.958l.043.075zM8.222 1.07c.366.614.678 1.249.925 1.917-.495.086-.98.215-1.453.388a3.918 3.918 0 0 1 .528-2.305zM4.658 5.463a7.467 7.467 0 0 0-.893 1.216 11.68 11.68 0 0 1-1.453-1.55 3.825 3.825 0 0 1 2.346.334zm13.048-.302a7.673 7.673 0 0 0-2.347-.474 7.583 7.583 0 0 0-3.811.818l-.215.108v3.918c0 .054 0 .258-.032.431a1.535 1.535 0 0 1-.646.98 1.545 1.545 0 0 1-1.152.247 2.618 2.618 0 0 1-.409-.118 747.6 747.6 0 0 1-3.402-1.313 8.9 8.9 0 0 0-.323-.129 30.597 30.597 0 0 0-3.822 3.832l-.075.086a.698.698 0 0 0 .538 1.098.676.676 0 0 0 .42-.118c.011-.011.022-.022.043-.032 1.313-.947 2.756-1.712 4.284-2.325a.7.7 0 0 1 .818.13.704.704 0 0 1 .054.915l-.237.388a20.277 20.277 0 0 0-1.97 4.306l-.032.129a.646.646 0 0 0 .108.538.713.713 0 0 0 .549.301.657.657 0 0 0 .42-.118c.054-.043.108-.086.151-.14l.043-.065a18.95 18.95 0 0 1 1.765-2.153 20.156 20.156 0 0 1 10.797-6.018c.032-.011.065-.011.097-.011.237.011.42.215.409.452a.424.424 0 0 1-.344.398c-3.908.829-10.948 5.469-8.483 12.208.043.108.075.172.129.269a.71.71 0 0 0 .538.301.742.742 0 0 0 .657-.398c.398-.754 1.152-1.593 3.326-2.497 6.061-2.508 7.062-6.093 7.17-8.364v-.129a7.716 7.716 0 0 0-5.016-7.451zm-6.083 17.762c-.56-1.669-.506-3.283.151-4.823 1.26 2.035 3.456 2.207 3.456 2.207-2.25.937-3.133 1.863-3.607 2.616z" fill="#fff"/>
                                  </svg>
                                {:else if bannerInfo.tracker === "mangaupdates"}
                                  <!-- MangaUpdates Icon -->
                                  <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M4.5 0C2.02 0 0 2.02 0 4.5v15C0 21.98 2.02 24 4.5 24h15c2.48 0 4.5-2.02 4.5-4.5v-15C24 2.02 21.98 0 19.5 0Zm0 1.5h15c1.675 0 3 1.325 3 3v15c0 1.675-1.325 3-3 3h-15c-1.675 0-3-1.325-3-3v-15c0-1.675 1.325-3 3-3zm12.791.595c-.475 0-.87.132-1.187.401-.3.253-.552.587-.758 1-.222.443-.39.901-.501 1.376-.111.475-.228.944-.355 1.403-.412 1.568-.84 3.127-1.283 4.68a36.509 36.509 0 0 1-1.64 4.56 35.575 35.575 0 0 1-1.093-5.059 37.104 37.104 0 0 1-.355-5.156c0-.206.015-.402.047-.592.032-.206.047-.412.047-.618a1.385 1.385 0 0 0-.689-1.236 2.084 2.084 0 0 0-.688-.308c-.253-.08-.5-.12-.738-.12-.333 0-.641.071-.926.214a2.9 2.9 0 0 0-.759.547 3.62 3.62 0 0 0-.548.783 3.629 3.629 0 0 0-.307.879 35.408 35.408 0 0 0-.405 2.115c-.095.696-.245 1.4-.45 2.112a51.043 51.043 0 0 1-.786 2.353c-.285.84-.563 1.687-.832 2.543-.27.854-.499 1.708-.689 2.563-.19.84-.284 1.632-.284 2.376 0 .349.023.698.07 1.046.064.333.176.633.335.902.158.27.372.484.641.642.27.174.608.26 1.02.26.443 0 .785-.116 1.022-.354.253-.221.437-.54.548-.952.143-.555.214-1.11.214-1.664.016-.57.061-1.13.14-1.685.096-.76.261-1.496.499-2.209.253-.712.538-1.426.855-2.138.238.903.493 1.789.762 2.66.285.871.53 1.76.735 2.663.08.333.15.671.214 1.02.063.332.15.666.26.999.143.443.365.845.666 1.21.3.364.706.547 1.213.547.316 0 .64-.048.972-.143.349-.08.65-.23.903-.451.11-.095.215-.238.31-.428s.182-.397.261-.618a6.432 6.432 0 0 0 .38-1.187c.096-.364.182-.736.262-1.116.079-.38.173-.752.284-1.116.126-.444.27-.88.427-1.307.175-.443.35-.879.525-1.306.222-.587.428-1.18.618-1.782.19-.602.37-1.206.545-1.807.19.76.317 1.519.38 2.279.064.76.102 1.53.118 2.306l.097 2.302c.047.76.149 1.522.307 2.283.095.459.268.846.522 1.163.269.316.659.474 1.166.474.412 0 .743-.094.996-.284.253-.19.452-.427.595-.712.142-.285.236-.604.284-.952.047-.347.073-.688.073-1.02v-.002c0-1.013-.079-2.008-.237-2.989a39.692 39.692 0 0 0-.548-2.994 39.075 39.075 0 0 1-.642-3.516 29.924 29.924 0 0 1-.214-3.565c0-.253.01-.498.027-.735.031-.254.047-.506.047-.76 0-.347-.08-.633-.238-.855a1.46 1.46 0 0 0-.57-.547 2.233 2.233 0 0 0-.81-.285 3.931 3.931 0 0 0-.855-.093z" fill="#fff"/>
                                  </svg>
                                {:else if bannerInfo.tracker === "bangumi"}
                                  <!-- Bangumi Icon -->
                                  <svg viewBox="0 0 362 410" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M284.083 6.56177C285.982 3.84619 289.723 3.18424 292.438 5.08325C295.154 6.9823 295.816 10.7232 293.917 13.4387L209.476 134.189C209.505 134.201 209.535 134.213 209.564 134.225C216.298 137.014 222.416 141.103 227.569 146.256C229.071 147.758 230.483 149.343 231.798 151H332C348.569 151 362 164.432 362 181V346C362 362.569 348.568 376 332 376H175.275L133.035 407.974C129.358 410.756 124.255 410.665 120.681 407.751C117.107 404.837 115.989 399.856 117.975 395.695L127.37 376H44C19.6996 376 0.000189693 356.301 0 332V181C0 164.432 13.4315 151 30 151H144.853C146.168 149.343 147.579 147.758 149.081 146.256C153.375 141.962 158.338 138.407 163.769 135.728L45.2051 14.1897C42.8914 11.8178 42.9388 8.01922 45.3105 5.70532C47.6826 3.39156 51.481 3.43886 53.7949 5.81079L176.243 131.331C180.2 130.449 184.252 130 188.325 130C191.323 130 194.309 130.243 197.255 130.723L284.083 6.56177ZM127 400L158.707 376H138.449L127 400ZM44 167C36.268 167 30 173.268 30 181V332C30.0002 339.732 36.2681 346 44 346H332C339.732 346 346 339.732 346 332V181C346 173.268 339.732 167 332 167H44Z" fill="#ff3599"/>
                                    <path d="M332 167C339.732 167 346 173.268 346 181V332C346 339.732 339.732 346 332 346H198.34L127 400L152.762 346H44C36.268 346 30 339.732 30 332V181C30 173.268 36.268 167 44 167H332Z" fill="white"/>
                                    <path d="M220 232C221.437 232 222.764 232.771 223.476 234.02C224.187 235.268 224.174 236.803 223.441 238.039L191.441 292.039C190.721 293.255 189.413 294 188 294C186.587 294 185.279 293.255 184.559 292.039L152.559 238.039C151.826 236.803 151.813 235.268 152.524 234.02C153.236 232.771 154.563 232 156 232H220ZM312 279C314.209 279 316 280.791 316 283C316 285.209 314.209 287 312 287H248.5C246.291 287 244.5 285.209 244.5 283C244.5 280.791 246.291 279 248.5 279H312ZM127.5 278.5C129.709 278.5 131.5 280.291 131.5 282.5C131.5 284.709 129.709 286.5 127.5 286.5H64C61.7909 286.5 60 284.709 60 282.5C60 280.291 61.7909 278.5 64 278.5H127.5ZM188 282.153L212.979 240H163.021L188 282.153ZM312 265C314.209 265 316 266.791 316 269C316 271.209 314.209 273 312 273H248.5C246.291 273 244.5 271.209 244.5 269C244.5 266.791 246.291 265 248.5 265H312ZM127.5 264.5C129.709 264.5 131.5 266.291 131.5 268.5C131.5 270.709 129.709 272.5 127.5 272.5H64C61.7909 272.5 60 270.709 60 268.5C60 266.291 61.7909 264.5 64 264.5H127.5ZM310.498 207.793C312.546 206.963 314.877 207.951 315.707 209.998C316.537 212.046 315.549 214.377 313.502 215.207L264.65 235L313.502 254.793C315.549 255.623 316.537 257.954 315.707 260.002C314.877 262.049 312.546 263.037 310.498 262.207L252.498 238.707C250.988 238.095 250 236.629 250 235C250 233.371 250.988 231.905 252.498 231.293L310.498 207.793ZM60.293 209.498C61.1225 207.451 63.4545 206.463 65.502 207.293L123.502 230.793C125.012 231.405 126 232.871 126 234.5C126 236.129 125.012 237.595 123.502 238.207L65.502 261.707C63.4545 262.537 61.1225 261.549 60.293 259.502C59.4634 257.454 60.4506 255.123 62.498 254.293L111.35 234.5L62.498 214.707C60.4506 213.877 59.4634 211.546 60.293 209.498Z" fill="#ff3599"/>
                                  </svg>
                                {:else if bannerInfo.tracker === "hardcover"}
                                  <img src={hardcoverLogo} alt="" class="source-metric-flag-img" />
                                {:else}
                                  <!-- Fallback Icon -->
                                  <svg viewBox="0 0 24 24" class="source-metric-flag-img" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M12 6.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5L12 6.5z" fill="#fff"/>
                                  </svg>
                                {/if}
                              </span>
                              <div class="source-metric-pill has-flag">
                                <span class="source-metric-downloaded has-flag pill-only" aria-label={$_("ui_score")}>
                                  <span class="source-metric-score-val">{bannerInfo.score}</span>
                                  <!-- Golden Star Icon -->
                                  <svg viewBox="0 0 24 24" class="source-metric-star-img" fill="#ffb800" xmlns="http://www.w3.org/2000/svg">
                                    <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>
                                  </svg>
                                </span>
                              </div>
                            </div>
                          {/if}
                        </div>
                        <div class="n-library-card__info">
                          <p class="n-library-card__title">{item.candidate.title}</p>
                          <div class="n-library-card__meta">
                            <span class="n-library-card__author">{recommendationProviderLabel(item)}</span>
                            <span class="n-library-card__vol">{recommendationStatusLabel(item)}</span>
                          </div>
                        </div>
                      </button>
                    {/each}
                    {#if isSearchSectionLoadingMore(section.key)}
                      {#each Array(SEARCH_LOADING_MORE_CARD_COUNT) as _, cardIndex (cardIndex)}
                        <div class="skCard" aria-hidden="true" style:--sk-index={cardIndex}>
                          <div class="skeleton skCover"></div>
                          <div class="skeleton skTitle"></div>
                        </div>
                      {/each}
                    {/if}
                  </div>
                {:else}
                  <NocturneState
                    layout="compact"
                    tone="info"
                    icon="search"
                    eyebrow={recommendationSectionTitle(section)}
                    title={$_("ui_noMatchingPicksYet")}
                    body={activeContentType === "novels" ? $_("browse_noNewMatchesNovels") : $_("browse_noNewMatchesManga")}
                  />
                {/if}
              </section>
            {/each}

          {/if}
          </main>

          <aside class="searchInsightPanel">
            <section class="searchInsightCard searchTasteCard">
              <div class="searchPanelTitle">
                <span>{$_("ui_tasteProfile")}</span>
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
              </div>
              <p class="searchPanelLabel">{$_("ui_topGenres")}</p>
              <div class="searchTastePills">
                {#if searchTasteTags.length > 0}
                  {#each searchTasteTags as tag (tag)}
                    <span>{tag}</span>
                  {/each}
                {:else}
                  <span class="is-muted">{$_("ui_noLibraryGenresYet")}</span>
                {/if}
              </div>

              <div class="searchKnownToggle">
                <button
                  class="browseToggleRow searchPanelToggle"
                  class:is-active={searchIncludeLibrary}
                  type="button"
                  aria-pressed={searchIncludeLibrary}
                  onclick={() => (searchIncludeLibrary = !searchIncludeLibrary)}
                >
                  <span>{activeContentType === "novels" ? $_("ui_includeSavedProseTitles") : $_("ui_includeLibraryTrackerTitles")}</span>
                  <span class="browseSwitch" aria-hidden="true"></span>
                </button>
                <p>{searchIncludeLibrary ? $_("ui_knownTitlesCanAppearForComparison") : activeContentType === "novels" ? $_("ui_onlyNovelsOutsideYourSavedNovelsAndLocal") : $_("ui_onlyTitlesOutsideYourLocalAndTrackerLibraries")}</p>
              </div>

              <div class="searchDiversity">
                <div class="searchDiversityHeader">
                  <span>{$_("ui_diversity")}</span>
                </div>
                <div class="searchDiversityTrack">
                  <span style={`width:${searchDiversityValue}%`}></span>
                  <i style={`left:${searchDiversityValue}%`}></i>
                </div>
                <div class="searchDiversityLabels">
                  <span>{$_("ui_focused")}</span>
                  <span>{$_("ui_balanced")}</span>
                  <span>{$_("ui_diverse")}</span>
                </div>
              </div>

              <div class="searchDivergentNote">
                <span class="material-symbols-outlined" aria-hidden="true">diversity_2</span>
                <p>{$_("ui_includesAFewDivergentPicksToAvoidLoops")}</p>
              </div>

              <div class="searchInsights">
                <div class="searchPanelTitle">
                  <span>{$_("ui_insights")}</span>
                  <span class="material-symbols-outlined" aria-hidden="true">info</span>
                </div>
                {#each searchInsightLines as insight (insight)}
                  <p><span class="material-symbols-outlined" aria-hidden="true">adjust</span>{insight}</p>
                {/each}
              </div>

              <button class="searchInsightsButton" type="button" onclick={() => isInsightsOpen = true}>
                <span class="material-symbols-outlined" aria-hidden="true">bar_chart</span>
                {$_("ui_viewFullInsights")}
              </button>
            </section>
          </aside>
        </div>
      </section>
    {:else}
      <div class="results">
        {#if loadingSources}
          <div class="empty">
            <svg width="20" height="20" viewBox="0 0 256 256" fill="currentColor" class="anim-spin" style="color:var(--text-faint)" aria-hidden="true">
              <path d="M232,128a104,104,0,0,1-208,0c0-41,23.81-78.36,60.66-95.27a8,8,0,0,1,6.68,14.54C60.15,61.59,40,93.27,40,128a88,88,0,0,0,176,0c0-34.73-20.15-66.41-51.34-80.73a8,8,0,0,1,6.68-14.54C208.19,49.64,232,87,232,128Z"/>
            </svg>
          </div>
        {:else if kw_submitted && (
          (activeContentType === "novels" && kw_visibleNovelSourceCount === 0)
          || (activeContentType === "manga" && kw_visibleMangaSourceCount === 0)
        )}
          <NocturneState
            layout="center"
            tone="info"
            icon="search"
            eyebrow={$_("browse.search.keywordEyebrow")}
            title={activeContentType === "novels" ? $_("browse.search.noNovelData") : $_("browse.search.noMangaData")}
            body={$_("browse.search.noKeywordResultsBody")}
          />
        {/if}

        {#if activeContentType === "novels"}
          {#each kw_novelResults as { source, novels, loading, error } (source.pluginId)}
            <div class="sourceSection">
              <div class="sourceHeader">
                {#if source.iconUrl}
                  <img
                    src={resolveServiceIconUrl(source.iconUrl, { kind: "extension" })}
                    onerror={(event) => applyServiceIconFallback(event, "extension")}
                    alt={source.name}
                    class="sourceIcon"
                    loading="lazy"
                    decoding="async"
                  />
                {/if}
                <h3 class="sourceName">{source.name}</h3>
                {#if hasMultipleLangs}
                  <span class="sourceLang">{source.lang.toUpperCase()}</span>
                {/if}
                {#if loading}
                  <svg width="12" height="12" viewBox="0 0 256 256" fill="currentColor" class="anim-spin" style="color:var(--text-faint);margin-left:auto" aria-hidden="true">
                    <path d="M232,128a104,104,0,0,1-208,0c0-41,23.81-78.36,60.66-95.27a8,8,0,0,1,6.68,14.54C60.15,61.59,40,93.27,40,128a88,88,0,0,0,176,0c0-34.73-20.15-66.41-51.34-80.73a8,8,0,0,1,6.68-14.54C208.19,49.64,232,87,232,128Z"/>
                  </svg>
                {:else if novels.length > 0}
                  <span class="resultCount">{novels.length} {$_("ui_results")}</span>
                {/if}
              </div>

              {#if error}
                <NocturneState
                  layout="compact"
                  tone="warning"
                  icon="warning"
                  eyebrow={$_("sources.table.source")}
                  title={$_("ui_couldNotLoadThisNovelSource")}
                  body={error}
                />
              {:else if loading}
                <div class="sourceRow">
                  {#each Array(4) as _, i (i)}
                    <div class="skCard">
                      <div class="skeleton skCover"></div>
                      <div class="skeleton skTitle"></div>
                    </div>
                  {/each}
                </div>
              {:else if novels.length > 0}
                <div class="sourceRow" data-keyword-source-row={source.pluginId} use:railScroll>
                  {#each novels.slice(0, (store.settings.renderLimit ?? 48)) as result (`${result.sourceId}:${result.path}`)}
                    <button
                      class="n-library-card"
                      data-browse-result-key={`${result.sourceId}:${result.path}`}
                      disabled={src_openingNovelPath !== null}
                      onclick={() => openNovelSourceResult(source, result)}
                      onkeydown={handleKeywordResultKeydown}
                    >
                      <div class="n-library-card__cover">
                        {#if result.coverUrl}
                          <img src={resolveMangaCoverUrl(result.coverUrl, { context: "browse", persistence: "memory" })} alt={result.title} loading="lazy" decoding="async" />
                        {:else}
                          <div class="coverFallback">{$_("ui_book")}</div>
                        {/if}
                        {#if novelLibraryState && isNovelInLibrary(novelLibraryState, createNovelLibraryId(result.sourceId, result.path))}
                          <span class="n-library-card__badge">{$_("detail_status_inLibrary")}</span>
                        {/if}
                      </div>
                      <div class="n-library-card__info">
                        <p class="n-library-card__title">{result.title}</p>
                        <div class="n-library-card__meta">
                          <span class="n-library-card__author">{source.name}</span>
                          <span class="n-library-card__vol">{src_openingNovelPath === result.path ? $_("ui_opening") : source.lang.toUpperCase()}</span>
                        </div>
                      </div>
                    </button>
                  {/each}
                </div>
              {:else}
                <NocturneState
                  layout="compact"
                  tone="info"
                  icon="search"
                  eyebrow={source.name}
                  title={$_("browse.source.noResultsFor", { query: kw_submitted })}
                  body={$_("browse.search.noKeywordResultsBody")}
                />
              {/if}
            </div>
          {/each}
        {:else}
        {#each kw_results as { source, mangas, loading, error } (source.id)}
          {@const visibleMangas = mangas.filter(shouldShowCatalogManga)}
          <div class="sourceSection">
            <div class="sourceHeader">
              <img
                src={resolveServiceIconUrl(source.iconUrl, { kind: "source" })}
                onerror={(event) => applyServiceIconFallback(event, "source")}
                alt={source.displayName}
                class="sourceIcon"
                loading="lazy"
                decoding="async"
              />
              <h3 class="sourceName">{source.displayName}</h3>
              {#if hasMultipleLangs}
                <span class="sourceLang">{source.lang.toUpperCase()}</span>
              {/if}
              {#if loading}
                <svg width="12" height="12" viewBox="0 0 256 256" fill="currentColor" class="anim-spin" style="color:var(--text-faint);margin-left:auto" aria-hidden="true">
                  <path d="M232,128a104,104,0,0,1-208,0c0-41,23.81-78.36,60.66-95.27a8,8,0,0,1,6.68,14.54C60.15,61.59,40,93.27,40,128a88,88,0,0,0,176,0c0-34.73-20.15-66.41-51.34-80.73a8,8,0,0,1,6.68-14.54C208.19,49.64,232,87,232,128Z"/>
                </svg>
              {:else if visibleMangas.length > 0}
                <span class="resultCount">{visibleMangas.length} {$_("ui_results")}</span>
              {/if}
            </div>

            {#if error}
              <NocturneState
                layout="compact"
                tone="warning"
                icon="warning"
                eyebrow={$_("sources.table.source")}
                title={$_("ui_couldNotLoadThisMangaSource")}
                body={error}
              />
            {:else if loading}
              
              <div class="sourceRow">
                {#each Array(4) as _, i (i)}
                  <div class="skCard">
                    <div class="skeleton skCover"></div>
                    <div class="skeleton skTitle"></div>
                  </div>
                {/each}
              </div>
            {:else if visibleMangas.length > 0}
              <div class="sourceRow" data-keyword-source-row={source.id} use:railScroll>
                {#each visibleMangas.slice(0, (store.settings.renderLimit ?? 48)) as m (m.id)}
                  <button
                    class="n-library-card"
                    data-browse-result-key={`${source.id}:${m.id}`}
                    onclick={() => openKeywordMangaResult(m)}
                    onkeydown={handleKeywordResultKeydown}
                  >
                    <div class="card-cover-container">
                      <div class="n-library-card__cover">
                        <img
                          src={resolveMangaCoverUrl(m, { context: "browse", persistence: m.inLibrary ? "persistent" : "memory", cacheGeneration: store.libraryCoverCacheGeneration })}
                          alt={m.title}
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                      {#if m.inLibrary}
                        <div class="source-metric-banner" aria-label={$_("detail_status_inLibrary")}>
                          <div class="source-metric-pill">
                            <span class="source-metric-unread pill-only">{$_("detail_status_inLibrary")}</span>
                          </div>
                        </div>
                      {/if}
                    </div>
                    <div class="n-library-card__info">
                      <p class="n-library-card__title">{m.title}</p>
                      <div class="n-library-card__meta">
                        <span class="n-library-card__author">{m.source?.displayName ?? $_("common_browse")}</span>
                        <span class="n-library-card__vol">{m.chapterCount ? $_("browse_chapterShort", { count: m.chapterCount }) : m.status ? formatWorkStatus(m.status) : ""}</span>
                      </div>
                    </div>
                  </button>
                {/each}
              </div>
            {:else}
              <NocturneState
                layout="compact"
                tone="info"
                icon="search"
                eyebrow={source.displayName}
                title={$_("browse.source.noResultsFor", { query: kw_submitted })}
                body={$_("browse.search.noKeywordResultsBody")}
              />
            {/if}
          </div>
        {/each}
        {/if}

        {#if kw_allDone && (activeContentType === "novels" ? !kw_hasNovelResults : !kw_hasResults)}
          <NocturneState
            layout="center"
            tone="info"
            icon="search"
            eyebrow={$_("browse.search.keywordEyebrow")}
            title={$_("browse.source.noResultsFor", { query: kw_submitted })}
            body={$_("browse.search.noKeywordResultsBody")}
          />
        {/if}
      </div>
    {/if}

  

  {:else if activeBrowseTab === "browse"}
    <div class="browseShell">
      <div class="catalogShell">
    <div class="splitRoot catalogRoot">

      <div class="dbar">
        <span class="discoverSrOnly">{$_("ui_filters")}</span>
        <div class="filt browseSegment" role="group" aria-label={$_("browse.tabs.discover")}>
          <button class:is-active={catalogFeed === "all"} type="button" aria-pressed={catalogFeed === "all"} onclick={() => selectCatalogFeed("all")}>{$_("downloads_filter_all")}</button>
          <button class:is-active={catalogFeed === "popular"} type="button" aria-pressed={catalogFeed === "popular"} onclick={() => selectCatalogFeed("popular")}>{$_("ui_popular")}</button>
          <button class:is-active={catalogFeed === "latest"} type="button" aria-pressed={catalogFeed === "latest"} onclick={() => selectCatalogFeed("latest")}>{$_("ui_latest")}</button>
        </div>

        <div class="discoverFilterGroup">
          <div class="discoverFilterField browsePickerField browseSourceField">
            <button
              class="fs"
              class:open={catalogSourcePickerOpen}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={catalogSourcePickerOpen}
              disabled={!!discoverFocusedTracker}
              onclick={() => {
                catalogSourcePickerOpen = !catalogSourcePickerOpen;
                catalogLanguagePickerOpen = false;
                catalogTrackingPickerOpen = false;
                catalogGenresOpen = false;
                catalogMoreOpen = false;
              }}
            >
              <span class="keep">{$_("detail_fields_source")}</span>
              <b>{discoverFocusedTracker ? $_("ui_usingTrackingCatalog") : discoverFocusedSource ? sourceNameWithoutLanguage(discoverFocusedSource) : $_("ui_allSources")}</b>
              <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
            {#if catalogSourcePickerOpen}
              <div class="discoverFilterPopover ep-layer ep-layer--titled sourceFilterPopover" role="dialog" aria-label={$_("detail_fields_source")}>
                <div class="discoverFilterHeader">
                  <strong>{$_("detail_fields_source")}</strong>
                  <button class="ep-ib ep-ib--sm" type="button" aria-label={$_("ui_close")} onclick={() => (catalogSourcePickerOpen = false)}>?</button>
                </div>
                <div class="discoverFilterOptions">
                  <button class="discoverFilterOption" class:is-selected={!discoverSelectedSource} type="button" aria-pressed={!discoverSelectedSource} onclick={() => { discoverSelectedSource = ""; catalogSourcePickerOpen = false; }}>
                    <span>{$_("ui_allSources")}</span>
                    <span class="ep-meta">{src_visibleSources.length}</span>
                  </button>
                  {#each src_visibleSources as source (source.id)}
                    <button class="discoverFilterOption" class:is-selected={discoverSelectedSource === source.id} type="button" aria-pressed={discoverSelectedSource === source.id} onclick={() => selectDiscoverSourceFilter(source)}>
                      <span>{sourceNameWithoutLanguage(source)}</span>
                      <span class="ep-meta">{source.lang.toUpperCase()}</span>
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
          </div>

          <div class="discoverFilterField browsePickerField browseLanguageField">
            <button
              class="fs"
              class:open={catalogLanguagePickerOpen}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={catalogLanguagePickerOpen}
              onclick={() => {
                catalogLanguagePickerOpen = !catalogLanguagePickerOpen;
                catalogSourcePickerOpen = false;
                catalogTrackingPickerOpen = false;
                catalogGenresOpen = false;
                catalogMoreOpen = false;
              }}
            >
              <span class="keep">{$_("sources_table_language")}</span>
              <b class:acc={src_selectedLang !== "all"}>{src_selectedLang === "all" ? $_("ui_allLanguages") : src_selectedLang.toUpperCase()}</b>
              <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
            {#if catalogLanguagePickerOpen}
              <div class="discoverFilterPopover ep-layer ep-layer--titled languageFilterPopover" role="dialog" aria-label={$_("sources_table_language")}>
                <div class="discoverFilterHeader">
                  <strong>{$_("sources_table_language")}</strong>
                  <button class="ep-ib ep-ib--sm" type="button" aria-label={$_("ui_close")} onclick={() => (catalogLanguagePickerOpen = false)}>?</button>
                </div>
                <div class="discoverFilterOptions">
                  <button class="discoverFilterOption" class:is-selected={src_selectedLang === "all"} type="button" aria-pressed={src_selectedLang === "all"} onclick={() => { src_selectedLang = "all"; catalogLanguagePickerOpen = false; }}>{$_("ui_allLanguages")}</button>
                  {#each src_availableLangs as lang (lang)}
                    <button class="discoverFilterOption" class:is-selected={src_selectedLang === lang} type="button" aria-pressed={src_selectedLang === lang} onclick={() => { src_selectedLang = lang; catalogLanguagePickerOpen = false; }}>{lang.toUpperCase()}</button>
                  {/each}
                </div>
              </div>
            {/if}
          </div>

          <div class="discoverFilterField browsePickerField browseGenresField genrePickerField">
            <button
              class="fs"
              class:open={catalogGenresOpen}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={catalogGenresOpen}
              onclick={() => {
                catalogGenresOpen = !catalogGenresOpen;
                catalogLanguagePickerOpen = false;
                catalogSourcePickerOpen = false;
                catalogTrackingPickerOpen = false;
                catalogMoreOpen = false;
              }}
            >
              <span class="keep">{$_("ui_genres")}</span>
              {#if tag_activeTags.length + tag_excludedTags.length}
                <b class="acc">{tag_activeTags.length + tag_excludedTags.length}</b>
              {/if}
              <span class="material-symbols-outlined" aria-hidden="true">{catalogGenresOpen ? "expand_less" : "expand_more"}</span>
            </button>
            {#if catalogGenresOpen}
              <div class="genrePickerPopover discoverFilterPopover ep-layer ep-layer--titled" role="dialog" aria-label={$_("ui_genres")}>
                <div class="discoverFilterHeader genrePickerHeader">
                  <strong>{$_("ui_genres")}</strong>
                  <button class="ep-ib ep-ib--sm" type="button" aria-label={$_("ui_close")} onclick={() => (catalogGenresOpen = false)}>?</button>
                </div>
                <div class="genrePickerModes" aria-label="Genre match mode">
                  <button class:active={tag_tagMode === "AND"} type="button" onclick={() => { tag_tagMode = "AND"; genreMode = "AND"; }}>{$_("ui_all")}</button>
                  <button class:active={tag_tagMode === "OR"} type="button" onclick={() => { tag_tagMode = "OR"; genreMode = "OR"; }}>Any</button>
                </div>
                <div class="genrePickerSearch">
                  <span class="material-symbols-outlined" aria-hidden="true">search</span>
                  <input bind:value={tag_tagFilter} aria-label={$_("ui_filterGenres")} placeholder={$_("ui_filterGenres")} />
                </div>
                <div class="genrePickerList">
                  {#each tag_filteredGenres as tag (tag)}
                    {@const state = tag_activeTags.includes(tag) ? "include" : tag_excludedTags.includes(tag) ? "exclude" : "none"}
                    <button
                      class="genrePickerOption"
                      class:included={state === "include"}
                      class:excluded={state === "exclude"}
                      type="button"
                      aria-label={state === "none" ? tag : `${tag}, ${state}`}
                      aria-pressed={state !== "none"}
                      data-genre-state={state}
                      onclick={() => cycleDiscoverGenre(tag)}
                    >
                      <span>{tag}</span>
                      <span class="genrePickerState" aria-hidden="true">{state === "include" ? "+" : state === "exclude" ? "?" : ""}</span>
                    </button>
                  {/each}
                  {#if tag_filteredGenres.length === 0}<p class="ep-meta">{$_("ui_noMatchingGenres")}</p>{/if}
                </div>
                <div class="genrePickerFooter">
                  <span class="ep-meta">+ include ? ? exclude</span>
                  <button class="ep-link ep-link--accent" type="button" onclick={() => { tag_activeTags = []; tag_excludedTags = []; }}>{$_("ui_reset")}</button>
                </div>
              </div>
            {/if}
          </div>

          <div class="discoverFilterField browsePickerField browseTrackingField">
            <button
              class="fs"
              class:open={catalogTrackingPickerOpen}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={catalogTrackingPickerOpen}
              onclick={() => {
                catalogTrackingPickerOpen = !catalogTrackingPickerOpen;
                catalogLanguagePickerOpen = false;
                catalogSourcePickerOpen = false;
                catalogGenresOpen = false;
                catalogMoreOpen = false;
              }}
            >
              <span class="keep">{$_("home_sections_tracking")}</span>
              <b class:acc={!!discoverFocusedTracker}>{discoverFocusedTracker?.name ?? $_("common_off")}</b>
              <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
            {#if catalogTrackingPickerOpen}
              <div class="discoverFilterPopover ep-layer ep-layer--titled trackingFilterPopover" role="dialog" aria-label={$_("home_sections_tracking")}>
                <div class="discoverFilterHeader">
                  <strong>{$_("home_sections_tracking")}</strong>
                  <button class="ep-ib ep-ib--sm" type="button" aria-label={$_("ui_close")} onclick={() => (catalogTrackingPickerOpen = false)}>?</button>
                </div>
                <div class="discoverFilterOptions">
                  <button class="discoverFilterOption" class:is-selected={discoverSelectedTracker === null} type="button" aria-pressed={discoverSelectedTracker === null} onclick={() => { discoverSelectedTracker = null; resetTrackerCatalogState(); catalogTrackingPickerOpen = false; }}>{$_("ui_trackingOff")}</button>
                  {#if loadingTrackers}
                    <button class="discoverFilterOption" type="button" disabled>{$_("ui_loadingTracking")}</button>
                  {:else if trackingFilterOptions.length === 0}
                    <button class="discoverFilterOption" type="button" disabled>{$_("ui_noTrackingReady")}</button>
                  {:else}
                    {#each trackingFilterOptions as tracker (tracker.id)}
                      <button class="discoverFilterOption" class:is-selected={discoverSelectedTracker === tracker.id} type="button" aria-pressed={discoverSelectedTracker === tracker.id} onclick={() => selectDiscoverTrackerFilter(tracker)}>{tracker.name}</button>
                    {/each}
                  {/if}
                </div>
              </div>
            {/if}
          </div>

          <div class="discoverFilterField browsePickerField browseMoreField">
            <button
              class="fs"
              class:open={catalogMoreOpen}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={catalogMoreOpen}
              onclick={() => {
                catalogMoreOpen = !catalogMoreOpen;
                catalogLanguagePickerOpen = false;
                catalogSourcePickerOpen = false;
                catalogTrackingPickerOpen = false;
                catalogGenresOpen = false;
              }}
            >
              <span class="keep">More</span>
              <span class="material-symbols-outlined" aria-hidden="true">{catalogMoreOpen ? "expand_less" : "expand_more"}</span>
            </button>
            {#if catalogMoreOpen}
              <div class="discoverFilterPopover ep-layer ep-layer--titled moreFilterPopover" role="dialog" aria-label="More filters">
                <div class="discoverFilterHeader">
                  <strong>More filters</strong>
                  <button class="ep-ib ep-ib--sm" type="button" aria-label={$_("ui_close")} onclick={() => (catalogMoreOpen = false)}>?</button>
                </div>
                <button
                  class="browseToggleRow"
                  class:is-active={includeNsfwSources}
                  type="button"
                  aria-pressed={includeNsfwSources}
                  onclick={toggleIncludeNsfwSources}
                >
                  <span>{$_("ui_includeNsfwExtensions")}</span>
                  <span class="browseSwitch" aria-hidden="true"></span>
                </button>
                <button
                  class="browseToggleRow"
                  class:is-active={includeInLibrary}
                  type="button"
                  aria-pressed={includeInLibrary}
                  onclick={() => (includeInLibrary = !includeInLibrary)}
                >
                  <span>{$_("ui_includeInLibrary")}</span>
                  <span class="browseSwitch" aria-hidden="true"></span>
                </button>
                <button class="discoverResetButton ep-link ep-link--accent" type="button" onclick={resetBrowseSidebarFilters}>{$_("ui_reset")}</button>
              </div>
            {/if}
          </div>
        </div>
      </div>


      <div class="splitContent">
        {#if src_activeSource || src_activeNovelSource}
          <div class="splitContentHeader">
            <div class="splitSourceTitle">
              {#if src_activeSource}
                <img
                  src={resolveServiceIconUrl(src_activeSource.iconUrl, { kind: "source" })}
                  onerror={(event) => applyServiceIconFallback(event, "source")}
                  alt=""
                  class="splitSourceIcon"
                  loading="lazy"
                  decoding="async"
                />
                <span class="splitContentTitle">{src_activeSource.displayName}</span>
                {#if src_activeSource.isNsfw}<span class="nsfwBadge">18+</span>{/if}
              {:else if src_activeNovelSource}
                {#if src_activeNovelSource.iconUrl}
                  <img
                    src={resolveServiceIconUrl(src_activeNovelSource.iconUrl, { kind: "extension" })}
                    onerror={(event) => applyServiceIconFallback(event, "extension")}
                    alt=""
                    class="splitSourceIcon"
                    loading="lazy"
                    decoding="async"
                  />
                {/if}
                <span class="splitContentTitle">{src_activeNovelSource.name}</span>
              {/if}
              {#if src_loadingBrowse}
                <svg width="13" height="13" viewBox="0 0 256 256" fill="currentColor" class="anim-spin" style="color:var(--text-faint)" aria-hidden="true">
                  <path d="M232,128a104,104,0,0,1-208,0c0-41,23.81-78.36,60.66-95.27a8,8,0,0,1,6.68,14.54C60.15,61.59,40,93.27,40,128a88,88,0,0,0,176,0c0-34.73-20.15-66.41-51.34-80.73a8,8,0,0,1,6.68-14.54C208.19,49.64,232,87,232,128Z"/>
                </svg>
              {:else if src_activeSource && src_browseResults.length > 0}
                <span class="splitResultCount">{src_browseResults.length} {$_("ui_results")}</span>
              {:else if src_activeNovelSource && src_novelBrowseResults.length > 0}
                <span class="splitResultCount">{src_novelBrowseResults.length} {$_("ui_results")}</span>
              {/if}
            </div>
          </div>

          <div class="sourceBrowseBar">
            <div class="searchBar" style="flex:1">
              <svg width="12" height="12" viewBox="0 0 256 256" fill="currentColor" class="searchIcon" aria-hidden="true">
                <path d="M229.66,218.34l-50.07-50.07a88,88,0,1,0-11.31,11.31l50.06,50.07a8,8,0,0,0,11.32-11.31ZM40,112a72,72,0,1,1,72,72A72.08,72.08,0,0,1,40,112Z"/>
              </svg>
              <input
                bind:value={src_browseQuery}
                class="searchInput"
                placeholder={sourceSearchPlaceholder()}
                onkeydown={(e) => e.key === "Enter" && srcHandleSearch()}
              />
              {#if src_submitted}
                <button class="clearBtn" title={$_("ui_clearSearch")} onclick={srcClearSearch}>x</button>
              {/if}
            </div>
            <button
              class="searchBtn"
              onclick={srcHandleSearch}
              disabled={!src_browseQuery.trim() || src_loadingBrowse}
            >
              {$_("novelSources_actions_search")}
            </button>
          </div>

          {#if src_loadingBrowse && src_browseResults.length === 0 && src_novelBrowseResults.length === 0}
            <div class="tagGrid" onscroll={handleCatalogGridScroll}>
              {#each Array(18) as _, i (i)}
                <div class="skCard">
                  <div class="skeleton skCover"></div>
                  <div class="skeleton skTitle"></div>
                </div>
              {/each}
            </div>
          {:else if src_activeSource && src_browseResults.length > 0}
            <div class="tagGrid" onscroll={handleCatalogGridScroll}>
              {#each src_browseResults.filter(shouldShowCatalogManga) as m (m.id)}
                <button class="n-library-card" onclick={() => showQuickPreview(m)}>
                  <div class="card-cover-container">
                    <div class="n-library-card__cover">
                      <img src={resolveMangaCoverUrl(m, { context: "browse", persistence: m.inLibrary ? "persistent" : "memory", cacheGeneration: store.libraryCoverCacheGeneration })} alt={m.title} loading="lazy" decoding="async" />
                    </div>
                    {#if m.inLibrary}
                      <div class="source-metric-banner" aria-label={$_("detail_status_inLibrary")}>
                        <div class="source-metric-pill">
                          <span class="source-metric-unread pill-only">{$_("detail_status_inLibrary")}</span>
                        </div>
                      </div>
                    {/if}
                  </div>
                  <div class="n-library-card__info">
                    <p class="n-library-card__title">{m.title}</p>
                    <div class="n-library-card__meta">
                      <span class="n-library-card__author">{m.source?.displayName ?? src_activeSource?.displayName ?? $_("ui_source")}</span>
                      <span class="n-library-card__vol">{m.chapterCount ? $_("browse_chapterShort", { count: m.chapterCount }) : m.status ? formatWorkStatus(m.status) : ""}</span>
                    </div>
                  </div>
                </button>
              {/each}
            </div>
            {#if src_hasNextPage}
              <div class="loadMoreRow">
                <button
                  class="showMoreBtn"
                  disabled={src_loadingBrowse}
                  onclick={() => src_activeSource && srcFetchBrowse(
                    src_activeSource,
                    src_submitted ? "SEARCH" : "POPULAR",
                    src_submitted || undefined,
                    src_currentPage + 1,
                  )}
                >
                  {#if src_loadingBrowse}{$_("ui_loading")}{:else}{$_("ui_loadMore")}{/if}
                </button>
              </div>
            {/if}
          {:else if src_activeNovelSource && src_novelBrowseResults.length > 0}
            <div class="tagGrid" onscroll={handleCatalogGridScroll}>
              {#each src_novelBrowseResults as result (result.path)}
                <button class="n-library-card" disabled={src_openingNovelPath !== null} onclick={() => srcOpenNovelDetail(result)}>
                  <div class="n-library-card__cover">
                    {#if result.coverUrl}
                      <img src={resolveMangaCoverUrl(result.coverUrl, { context: "browse", persistence: "memory" })} alt={result.title} loading="lazy" decoding="async" />
                    {:else}
                      <div class="coverFallback">{$_("ui_book")}</div>
                    {/if}
                    {#if novelLibraryState && isNovelInLibrary(novelLibraryState, createNovelLibraryId(result.sourceId, result.path))}
                      <span class="n-library-card__badge">{$_("detail_status_inLibrary")}</span>
                    {/if}
                  </div>
                  <div class="n-library-card__info">
                    <p class="n-library-card__title">{result.title}</p>
                    <div class="n-library-card__meta">
                      <span class="n-library-card__author">{src_activeNovelSource.name}</span>
                      <span class="n-library-card__vol">{src_openingNovelPath === result.path ? $_("ui_opening") : src_activeNovelSource.lang.toUpperCase()}</span>
                    </div>
                  </div>
                </button>
              {/each}
            </div>
            {#if src_hasNextPage}
              <div class="loadMoreRow">
                <button
                  class="showMoreBtn"
                  disabled={src_loadingBrowse}
                  onclick={() => src_activeNovelSource && srcFetchNovelBrowse(
                    src_activeNovelSource,
                    src_submitted ? "SEARCH" : "POPULAR",
                    src_submitted || undefined,
                    src_currentPage + 1,
                  )}
                >
                  {#if src_loadingBrowse}{$_("ui_loading")}{:else}{$_("ui_loadMore")}{/if}
                </button>
              </div>
            {/if}
          {:else if src_browseError}
            <NocturneState
              layout="center"
              tone="warning"
              icon="warning"
              eyebrow={$_("ui_source")}
              title={$_("ui_couldNotLoadThisSource")}
              body={src_browseError}
            />
          {:else if !src_loadingBrowse}
            <NocturneState
              layout="center"
              tone="info"
              icon="search"
              eyebrow={$_("browse.source.searchEyebrow")}
              title={src_submitted ? $_("browse.source.noResultsFor", { query: src_submitted }) : $_("ui_noResults")}
              body={$_("browse.source.noResultsBody")}
            />
          {/if}
        {:else}
          <section class="discoverPanel">
            <div class="discoverCountLine" aria-live="polite">
              <span class="discoverSrOnly">{$_("ui_discoverNewSeries")}</span>
              <span>{tag_hasActiveTags ? tag_totalVisible : discoverResultCount}{tag_hasActiveTags ? (tag_localHasNext || tag_sourceHasMore ? "+" : "") : discoverHasNextPage ? "+" : ""} {$_("ui_titles")} from {$_("browse_sourceCount", { count: discoverFocusedTracker || discoverSelectedSource ? 1 : discoverFeedSources.length })}</span>
              {#if tag_hasActiveTags ? (tag_loadingLocal || tag_loadingSourceSearch) : discoverFocusedTracker ? trackerCatalogLoading : discoverLoading}
                <svg width="13" height="13" viewBox="0 0 256 256" fill="currentColor" class="anim-spin discoverCountSpinner" aria-label={$_("ui_loading")} role="status">
                  <path d="M232,128a104,104,0,0,1-208,0c0-41,23.81-78.36,60.66-95.27a8,8,0,0,1,6.68,14.54C60.15,61.59,40,93.27,40,128a88,88,0,0,0,176,0c0-34.73-20.15-66.41-51.34-80.73a8,8,0,0,1,6.68-14.54C208.19,49.64,232,87,232,128Z"/>
                </svg>
              {/if}
            </div>

            {#if tag_hasActiveTags && tag_loadingLocal}
              <div class="tagGrid" onscroll={handleCatalogGridScroll}>
                {#each Array(18) as _, i (i)}
                  <div class="skCard">
                    <div class="skeleton skCover"></div>
                    <div class="skeleton skTitle"></div>
                  </div>
                {/each}
              </div>
            {:else if tag_hasActiveTags && tag_mergedResults.length > 0}
              <div class="tagGrid" onscroll={handleCatalogGridScroll}>
                {#each tag_mergedResults.filter(shouldShowCatalogManga) as m (m.id)}
                  <button class="n-library-card" onclick={() => showQuickPreview(m)}>
                    <div class="card-cover-container">
                      <div class="n-library-card__cover">
                        <img src={resolveMangaCoverUrl(m, { context: "browse", persistence: m.inLibrary ? "persistent" : "memory", cacheGeneration: store.libraryCoverCacheGeneration })} alt={m.title} loading="lazy" decoding="async" />
                      </div>

                    </div>
                    <div class="n-library-card__info">
                      <p class="n-library-card__title">{m.title}</p>
                      <div class="n-library-card__meta">
                        {#if m.inLibrary}
                          <span class="discoverCaption is-library">{$_("detail_status_inLibrary")}</span>
                        {:else}
                          <span class="discoverCaption">{discoverMangaCaption(m)}</span>
                        {/if}
                      </div>
                    </div>
                  </button>
                {/each}
                {#if tag_loadingSourceSearch}
                  {#each Array(8) as _, i (i)}
                    <div class="skCard">
                      <div class="skeleton skCover"></div>
                      <div class="skeleton skTitle"></div>
                    </div>
                  {/each}
                {/if}
                {#if tag_loadingMoreLocal || tag_loadingMoreSource}
                  <div class="showMoreCell">
                    <span class="inlineLoading">{$_("ui_loadingMore")}</span>
                  </div>
                {/if}
              </div>
            {:else if tag_hasActiveTags}
              <NocturneState
                layout="center"
                tone="info"
                icon="search"
                eyebrow={$_("browse.tabs.discover")}
                title={$_("ui_nothingFoundForThisView")}
                body={$_("browse.discover.noGenreResultsBody")}
              />
            {:else if discoverFocusedTracker && trackerCatalogResults.length > 0}
              <div class="tagGrid" onscroll={handleCatalogGridScroll}>
                {#each trackerCatalogResults as item (`${item.trackerId}:${item.remoteId}`)}
                  <a class="n-library-card" href={item.trackingUrl ?? undefined} target="_blank" rel="noreferrer">
                    <div class="n-library-card__cover">
                      {#if item.coverUrl}
                        <img src={resolveMangaCoverUrl(item.coverUrl, { context: "browse", persistence: "memory" })} alt={item.title} loading="lazy" decoding="async" />
                      {:else}
                        <div class="coverFallback">{$_("ui_manga")}</div>
                      {/if}
                      {#if item.score != null}
                        <div class="discoverScoreBand" aria-label={`${discoverFocusedTracker.name} ${item.score.toFixed(1)}`}>
                          <span class="discoverTrackerMark" aria-hidden="true">{discoverFocusedTracker.name.slice(0, 1).toUpperCase()}</span>
                          <span>{item.score.toFixed(1)}</span>
                        </div>
                      {/if}
                    </div>
                    <div class="n-library-card__info">
                      <p class="n-library-card__title">{item.title}</p>
                      <div class="n-library-card__meta">
                        <span class="discoverCaption">{discoverFocusedTracker.name} ? {item.publishingStatus ?? item.publishingType ?? (item.totalChapters ? $_("browse_chapterShort", { count: item.totalChapters }) : $_("ui_reading"))}</span>
                      </div>
                    </div>
                  </a>
                {/each}
                {#if trackerCatalogLoadingMore}
                  <div class="showMoreCell">
                    <span class="inlineLoading">{$_("ui_loadingMore")}</span>
                  </div>
                {/if}
              </div>
            {:else if discoverFocusedTracker && trackerCatalogError}
              <NocturneState
                layout="center"
                tone="danger"
                icon="warning"
                eyebrow={$_("browse.discover.trackerCatalog")}
                title={$_("ui_couldNotLoadTrackerCatalog")}
                body={trackerCatalogError}
              />
            {:else if discoverFocusedTracker}
              <NocturneState
                layout="center"
                tone="info"
                icon="books"
                eyebrow={$_("browse.discover.trackerCatalog")}
                title={$_("ui_noReadingTitlesFound")}
                body={$_("browse.discover.noTrackerResultsBody")}
              />
            {:else if discoverLoading && discoverResultCount === 0}
              <div class="tagGrid" onscroll={handleCatalogGridScroll}>
                {#each Array(18) as _, i (i)}
                  <div class="skCard">
                    <div class="skeleton skCover"></div>
                    <div class="skeleton skTitle"></div>
                  </div>
                {/each}
              </div>
            {:else if discoverError}
              <NocturneState
                layout="center"
                tone="danger"
                icon="warning"
                eyebrow={$_("browse.tabs.discover")}
                title={$_("ui_couldNotLoadDiscover")}
                body={discoverError}
              />
            {:else if activeContentType === "novels" && discoverNovelResults.length > 0}
              <div class="tagGrid" onscroll={handleCatalogGridScroll}>
                {#each discoverNovelResults as result (`${result.sourceId}:${result.path}`)}
                  {@const inLibrary = Boolean(novelLibraryState && isNovelInLibrary(novelLibraryState, createNovelLibraryId(result.sourceId, result.path)))}
                  <button class="n-library-card" disabled={src_openingNovelPath !== null} onclick={() => srcOpenNovelDetail(result)}>
                    <div class="card-cover-container">
                      <div class="n-library-card__cover">
                        {#if result.coverUrl}
                          <img src={resolveMangaCoverUrl(result.coverUrl, { context: "browse", persistence: "memory" })} alt={result.title} loading="lazy" decoding="async" />
                        {:else}
                          <div class="coverFallback">{$_("ui_book")}</div>
                        {/if}
                      </div>

                    </div>
                    <div class="n-library-card__info">
                      <p class="n-library-card__title">{result.title}</p>
                      <div class="n-library-card__meta">
                        {#if inLibrary}
                          <span class="discoverCaption is-library">{$_("detail_status_inLibrary")}</span>
                        {:else}
                          <span class="discoverCaption">{discoverFocusedSource?.name ?? $_("browse.tabs.discover")} ? {src_openingNovelPath === result.path ? $_("ui_opening") : $_("ui_novel")}</span>
                        {/if}
                      </div>
                    </div>
                  </button>
                {/each}
                {#if discoverLoadingMore}
                  <div class="showMoreCell">
                    <span class="inlineLoading">{$_("ui_loadingMore")}</span>
                  </div>
                {/if}
              </div>
            {:else if activeContentType === "manga" && discoverMangaResults.length > 0}
              <div class="tagGrid" onscroll={handleCatalogGridScroll}>
                {#each discoverMangaResults.filter(shouldShowCatalogManga) as m (m.id)}
                <button class="n-library-card" onclick={() => showQuickPreview(m)}>
                    <div class="card-cover-container">
                      <div class="n-library-card__cover">
                        <img src={resolveMangaCoverUrl(m, { context: "browse", persistence: m.inLibrary ? "persistent" : "memory", cacheGeneration: store.libraryCoverCacheGeneration })} alt={m.title} loading="lazy" decoding="async" />
                      </div>

                    </div>
                    <div class="n-library-card__info">
                      <p class="n-library-card__title">{m.title}</p>
                      <div class="n-library-card__meta">
                        {#if m.inLibrary}
                          <span class="discoverCaption is-library">{$_("detail_status_inLibrary")}</span>
                        {:else}
                          <span class="discoverCaption">{discoverMangaCaption(m)}</span>
                        {/if}
                      </div>
                    </div>
                  </button>
                {/each}
                {#if discoverLoadingMore}
                  <div class="showMoreCell">
                    <span class="inlineLoading">{$_("ui_loadingMore")}</span>
                  </div>
                {/if}
              </div>
            {:else}
              <NocturneState
                layout="center"
                tone="info"
                icon="search"
                eyebrow={$_("browse.tabs.discover")}
                title={$_("ui_nothingFoundForThisView")}
                body={$_("browse.discover.noResultsBody")}
              />
            {/if}
          </section>
        {/if}
      </div>
    </div>
    </div>
    </div>

  {:else if activeBrowseTab === "source"}
    <div class="browseShell browseShell--sources">
      <SourcesView contentType={activeContentType} topbarSearch={searchQuery} />
    </div>
  {/if}

  {#if isInsightsOpen}
    <!-- The profile behind the rows on screen, so the analysis never describes a different taste. -->
    <TasteInsightsModal
      profile={searchRecommendationResult.profile}
      items={searchRecommendationItems}
      contentType={activeContentType}
      activity={tasteActivity}
      onClose={() => isInsightsOpen = false}
    />
  {/if}
  {#if quickPreviewManga}
    <BrowseQuickPreviewModal
      manga={quickPreviewManga}
      busy={quickPreviewBusy}
      onClose={() => (quickPreviewManga = null)}
      onAddToLibrary={addQuickPreviewToLibrary}
      onRead={readQuickPreview}
      onOpenDetails={() => {
        const manga = quickPreviewManga;
        quickPreviewManga = null;
        if (manga) openMangaDetail(manga);
      }}
    />
  {/if}
</div>

<style>
  .root {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    animation: fadeIn 0.14s ease both;
    padding-top: var(--component-browse-root-padding-top);
  }
  .root :global(.browse-topbar) {
    display: grid;
    grid-template-columns: var(--component-browse-root-browse-topbar-grid-template-columns);
    align-items: center;
    gap: var(--component-browse-root-browse-topbar-gap);
  }
  .browse-topbar__center {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    width: 100%;
  }
  .root.root--embedded { padding-top: 0; }
  .root.root--embedded :global(.browse-topbar) {
    position: relative;
    inset: auto;
    width: 100%;
    flex-shrink: 0;
    padding-inline: var(--sp-5);
    grid-template-columns: auto minmax(0, 1fr);
  }
  .root.root--embedded :global(.n-topbar__right) { display: none; }
  .browse-topbar__right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--component-browse-browse-topbar-right-gap);
    width: 100%;
    min-width: 0;
  }
  .root :global(.browse-topbar .n-search) {
    width: var(--component-browse-root-browse-topbar-n-search-width);
    margin: 0;
  }
  .root :global(.browse-topbar .n-search:focus-within) {
    width: var(--component-browse-root-is-search-engaged-browse-topbar-width);
  }
  .browseSubtabs {
    display: flex;
    align-items: center;
    gap: var(--component-browse-browsesubtabs-gap);
    padding: var(--sp-3) var(--sp-5) var(--sp-2);
    flex-shrink: 0;
    border-bottom: var(--component-browse-browsesubtabs-border-bottom);
  }
  .browseSubtabsSpacer {
    flex: 1 1 auto;
  }
  .browseKindInline {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-3);
  }
  .browseSubtab {
    background: none;
    border: none;
    padding: 0;
    font-family: var(--font-ui);
    font-size: var(--component-browse-browsesubtab-font-size);
    font-weight: var(--weight-semibold);
    font-synthesis: none;
    text-rendering: optimizeLegibility;
    letter-spacing: var(--component-browse-browsesubtab-letter-spacing);
    text-transform: none;
    color: var(--component-browse-browsesubtab-color);
    cursor: pointer;
    transition: var(--component-browse-browsesubtab-transition);
  }
  .browseSubtab:hover { color: var(--component-browse-browsesubtab-hover-color); }
  .browseSubtabActive {
    color: var(--component-browse-browsesubtabactive-color);
    padding-bottom: var(--component-browse-browsesubtabactive-padding-bottom);
    border-bottom: var(--component-browse-browsesubtabactive-border-bottom);
  }
  .browseHeader {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    flex-shrink: 0;
    padding: 32px var(--browse-gutter) 0;
    color: var(--ep-ink-1);
  }
  .browseHeader.browseHeaderSource { padding-bottom: var(--sp-4); }
  .browseKindSwitch { align-items: baseline; gap: var(--sp-4); }
  .browseKindButton {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 24px;
    font-weight: 600;
    line-height: 30px;
    letter-spacing: -0.022em;
    transition: color 120ms var(--ep-ease-out);
  }
  .browseKindButton:hover,
  .browseKindButton.is-active { color: var(--ep-ink-1); }
  .browseKindButton:focus-visible,
  .browseHeaderTab:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 4px;
  }
  .browseTabRow.browseSubtabs {
    display: flex;
    align-items: center;
    gap: var(--sp-5);
    min-width: 0;
    height: 26px;
    padding: 0;
    border-bottom: 1px solid var(--ep-line);
  }
  .browseTabs { display: flex; align-self: stretch; align-items: stretch; gap: 22px; }
  .browseHeaderTab {
    position: relative;
    display: flex;
    align-items: flex-start;
    min-height: 100%;
    padding: 0 0 8px;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    letter-spacing: 0;
    transition: color 120ms var(--ep-ease-out);
  }
  .browseHeaderTab:hover,
  .browseHeaderTab.is-active { color: var(--ep-ink-1); }
  .browseHeaderTab.is-active::after {
    position: absolute;
    right: 0;
    bottom: -1px;
    left: 0;
    height: 2px;
    background: var(--ep-accent);
    content: "";
  }
  .browseHeaderSearch {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    width: min(260px, 36vw);
    min-width: 0;
    height: 28px;
    align-self: flex-start;
    margin-top: -4px;
    margin-left: auto;
    padding: 0 10px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-hover);
    color: var(--ep-ink-3);
  }
  .browseHeaderSearch:focus-within { color: var(--ep-ink-1); }
  .browseHeaderSearch .material-symbols-outlined { font-size: 14px; }
  .browseHeaderSearch input {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 12px;
  }
  .browseHeaderSearch input::placeholder { color: var(--ep-ink-3); }
  @container canvas (width < 900px) {
    .browseHeaderSearch { width: min(200px, 32vw); }
  }
  .setup-banner {
    width: 100%;
    padding: var(--component-browse-setup-banner-padding);
  }
  .setup-banner :global(.n-state) {
    max-width: var(--component-browse-setup-banner-n-state-max-width);
    margin: 0;
  }
  .catalogSidebar {
    width: var(--component-browse-catalogsidebar-width);
    gap: var(--component-browse-catalogsidebar-gap);
    padding: var(--component-browse-catalogsidebar-padding);
    overflow-y: auto;
    overflow-x: hidden;
    border-right: var(--component-browse-catalogsidebar-border-right);
    background: var(--component-browse-catalogsidebar-background);
    backdrop-filter: var(--component-browse-catalogsidebar-backdrop-filter);
  }
  .catalogSidebar.splitSidebar {
    overflow-y: auto;
    overflow-x: hidden;
  }
  .browseFilterSection {
    display: flex;
    flex-direction: column;
    gap: var(--component-browse-browsefiltersection-gap);
  }
  .catalogTagList {
    padding: var(--sp-2);
    gap: var(--component-browse-catalogtaglist-gap);
    min-height: 0;
    flex: none;
    overflow: visible;
    display: flex;
    flex-wrap: wrap;
  }
  .searchBar {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: var(--component-browse-searchbar-min-height);
    background: var(--component-browse-searchbar-background);
    border: var(--component-browse-searchbar-border);
    border-radius: var(--component-browse-searchbar-border-radius);
    padding: var(--component-browse-searchbar-padding);
    box-shadow: var(--component-browse-searchbar-box-shadow);
    transition: border-color var(--t-base), background var(--t-base), box-shadow var(--t-base);
  }
  .searchBar:focus-within {
    border-color: var(--component-browse-searchbar-border-color);
    background: var(--component-browse-searchbar-background-2);
    box-shadow: var(--component-browse-searchbar-box-shadow-2);
  }
  .searchIcon { color: var(--text-faint); flex-shrink: 0; }
  .searchInput {
    flex: 1;
    background: none;
    border: none;
    outline: none;
    color: var(--text-primary);
    font-size: var(--text-sm);
    padding: var(--component-browse-searchinput-padding);
  }
  .searchInput::placeholder { color: var(--text-faint); }
  .clearBtn {
    color: var(--text-faint);
    font-size: var(--component-browse-clearbtn-font-size);
    line-height: 1;
    background: none;
    border: none;
    cursor: pointer;
    padding: var(--component-browse-clearbtn-padding);
    transition: color var(--t-base);
  }
  .clearBtn:hover { color: var(--text-muted); }
  .searchBtn {
    font-family: var(--font-ui);
    font-size: var(--component-browse-searchbtn-font-size);
    font-weight: 820;
    letter-spacing: var(--component-browse-searchbtn-letter-spacing);
    text-transform: none;
    min-height: var(--component-browse-searchbtn-min-height);
    padding: var(--component-browse-searchbtn-padding);
    border-radius: var(--component-browse-searchbtn-border-radius);
    background: var(--component-browse-searchbtn-background);
    color: var(--component-browse-searchbtn-color);
    border: var(--component-browse-searchbtn-border);
    cursor: pointer;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    box-shadow: var(--component-browse-searchbtn-box-shadow);
    transition: transform var(--t-base), filter var(--t-base), opacity var(--t-base);
  }
  .searchBtn:hover:not(:disabled) {
    filter: brightness(1.06);
    transform: var(--component-browse-searchbtn-transform);
  }
  .searchBtn:disabled {
    opacity: var(--component-browse-searchbtn-opacity);
    cursor: default;
    filter: var(--component-browse-searchbtn-filter);
    box-shadow: var(--component-browse-searchbtn-disabled-box-shadow);
  }
  .searchLanding {
    flex: 1;
    min-height: 0;
    container-type: size;
    overflow-y: auto;
    padding: var(--component-browse-searchlanding-padding);
    background: var(--component-browse-searchlanding-background);
    scrollbar-width: none;
    scrollbar-color: var(--component-browse-searchlanding-scrollbar-color);
  }
  .searchLanding::-webkit-scrollbar { display: none; }
  .searchCanvas {
    --search-card-width: clamp(120px, 12.2vw, 156px);
    --search-card-gap: 20px;
    --search-rail-width: 100%;
    --search-panel-width: 248px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 248px;
    gap: 56px;
    align-items: start;
  }
  .searchMainColumn {
    min-width: 0;
    width: 100%;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 30px;
  }
  .searchRecommendationHeader h3 {
    margin: 0;
    color: var(--component-browse-searchherocopy-searchrecommendationheader-color);
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .searchRecommendationHeader p {
    margin: 0;
    color: var(--component-browse-searchherocopy-searchrecommendationheader-color-2);
    line-height: 1.45;
  }
  .searchRecommendationSection {
    min-width: 0;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .searchRecommendationHeader {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--component-browse-searchrecommendationheader-gap);
    margin-bottom: var(--component-browse-searchrecommendationheader-margin-bottom);
    width: 100%;
    min-width: 0;
  }
  .searchRecommendationHeader > div:first-child {
    display: flex;
    gap: 10px;
    align-items: baseline;
    min-width: 0;
    padding: 0;
  }
  .searchRecommendationHeader > div:first-child h3 { flex: none; }
  .searchRecommendationHeader > div:first-child p { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .searchRecommendationHeader h3 {
    font-size: var(--component-browse-searchrecommendationheader-font-size);
    line-height: 20px;
  }
  .searchRecommendationHeader p {
    grid-column: 2;
    margin-top: var(--component-browse-searchrecommendationheader-margin-top);
    font-size: var(--component-browse-searchrecommendationheader-font-size-2);
  }
  .searchRailControls {
    display: inline-flex;
    align-items: center;
    gap: var(--component-browse-searchrailcontrols-gap);
    align-self: center;
    flex-shrink: 0;
  }
  .searchRailControls button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--component-browse-searchrailcontrols-width);
    height: var(--component-browse-searchrailcontrols-height);
    border: 0;
    border-radius: var(--component-browse-searchrailcontrols-border-radius);
    background: transparent;
    color: var(--component-browse-searchrailcontrols-color);
    cursor: pointer;
    transition: background var(--t-base), color var(--t-base), transform var(--t-base);
  }
  .searchRailControls button:hover {
    color: var(--component-browse-searchrailcontrols-color-2);
    background: var(--component-browse-searchrailcontrols-background);
    transform: var(--component-browse-searchrailcontrols-transform);
  }
  .searchRailControls button:active {
    transform: translateY(0);
  }
  .searchRailControls .material-symbols-outlined {
    font-size: var(--component-browse-searchrailcontrols-material-symbols-outlined-font-size);
  }
  .searchTastePills span {
    display: inline-flex;
    align-items: center;
    min-height: var(--component-browse-searchtastepills-min-height);
    padding: var(--component-browse-searchtastepills-padding);
    border: var(--component-browse-searchtastepills-border);
    border-radius: var(--component-browse-searchtastepills-border-radius);
    background: var(--component-browse-searchtastepills-background);
    color: var(--component-browse-searchtastepills-color);
    font-family: var(--font-ui);
    font-size: var(--component-browse-searchtastepills-font-size);
    font-weight: 780;
    letter-spacing: var(--component-browse-searchtastepills-letter-spacing);
    text-transform: none;
  }
  .searchRecommendationRow {
    display: flex;
    gap: 20px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-padding-inline: var(--component-browse-searchrecommendationrow-scroll-padding-inline);
    padding: 0;
    scrollbar-width: none;
    scrollbar-color: var(--component-browse-searchrecommendationrow-scrollbar-color);
  }
  .searchRecommendationRow::-webkit-scrollbar { display: none; }
  .searchRecommendationRow[data-search-row],
  .sourceRow[data-keyword-source-row] {
    cursor: grab;
  }
  .searchRecommendationRow[data-rail-dragging],
  .sourceRow[data-rail-dragging] {
    cursor: grabbing;
    user-select: none;
  }
  .searchRecommendationRow[data-rail-dragging] :global(*),
  .sourceRow[data-rail-dragging] :global(*) {
    cursor: grabbing;
  }
  .searchRecommendationRow::-webkit-scrollbar {
    height: var(--component-browse-searchrecommendationrow-height);
  }
  .searchRecommendationRow::-webkit-scrollbar-track {
    background: transparent;
  }
  .searchRecommendationRow::-webkit-scrollbar-thumb {
    border-radius: var(--component-browse-searchrecommendationrow-border-radius);
    background: var(--component-browse-searchrecommendationrow-background);
  }
  .searchRecommendationRow .n-library-card {
    flex: var(--component-browse-searchrecommendationrow-n-library-card-flex);
    width: var(--component-browse-searchrecommendationrow-n-library-card-width);
    height: var(--component-browse-searchrecommendationrow-n-library-card-height);
    min-width: 0;
    padding: 0;
  }
  .searchRecommendationRow .n-library-card__cover {
    flex: 0 0 auto;
    width: 100%;
    aspect-ratio: var(--component-browse-searchrecommendationrow-n-library-card-cover-aspect-ratio);
    border: 0;
    border-radius: var(--ep-radius-cover);
    box-shadow: var(--ep-shadow-cover);
  }
  .searchRecommendationRow .n-library-card__info {
    flex: var(--component-browse-searchrecommendationrow-n-library-card-info-flex);
    margin-top: 9px;
    gap: 2px;
    overflow: hidden;
  }
  .searchRecommendationRow .n-library-card__title {
    min-height: var(--component-browse-searchrecommendationrow-n-library-card-title-min-height);
    max-height: var(--component-browse-searchrecommendationrow-n-library-card-title-max-height);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .searchRecommendationRow .n-library-card__meta {
    min-width: 0;
  }
  .searchRecommendationRow .n-library-card__author,
  .searchRecommendationRow .n-library-card__vol {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .searchCoverPlaceholder {
    display: flex;
    align-items: flex-end;
    width: 100%;
    height: 100%;
    padding: var(--component-browse-searchcoverplaceholder-padding);
    box-sizing: border-box;
    border-radius: inherit;
    background: var(--component-browse-searchcoverplaceholder-background);
    position: relative;
    overflow: hidden;
  }
  .searchCoverPlaceholder::after {
    content: "";
    position: absolute;
    left: 13%;
    right: 18%;
    bottom: 16%;
    height: var(--component-browse-searchcoverplaceholder-height);
    border-radius: var(--component-browse-searchcoverplaceholder-border-radius);
    background: var(--component-browse-searchcoverplaceholder-background-2);
    box-shadow: var(--component-browse-searchcoverplaceholder-box-shadow);
  }
  .searchCoverPlaceholder span {
    position: relative;
    z-index: var(--component-browse-searchcoverplaceholder-span-z-index);
    display: -webkit-box;
    line-clamp: 4;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
    color: var(--component-browse-searchcoverplaceholder-color);
    font-size: var(--component-browse-searchcoverplaceholder-font-size);
    font-weight: 780;
    line-height: 1.15;
    text-align: left;
  }
  .searchInsightPanel {
    position: sticky;
    top: var(--component-browse-searchinsightpanel-top);
    display: flex;
    flex-direction: column;
    gap: var(--component-browse-searchinsightpanel-gap);
    justify-self: center;
    width: var(--search-panel-width);
    min-width: 0;
    height: var(--component-browse-searchinsightpanel-max-height);
    max-height: var(--component-browse-searchinsightpanel-max-height);
  }
  .searchTasteCard {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
  }
  .searchInsightCard {
    min-width: 0;
    box-sizing: border-box;
    padding: var(--component-browse-searchinsightcard-padding);
    border: var(--component-browse-searchinsightcard-border);
    border-radius: var(--component-browse-searchinsightcard-border-radius);
    background: var(--component-browse-searchinsightcard-background);
    box-shadow: var(--component-browse-searchinsightcard-box-shadow);
    font-family: var(--font-sans);
    -webkit-font-smoothing: auto;
    text-rendering: optimizeLegibility;
    font-synthesis: none;
  }
  .searchPanelTitle,
  .searchDiversityHeader,
  .searchDiversityLabels {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--component-browse-searchpaneltitle-searchdiversityheader-searchdiversitylabels-gap);
    font-family: var(--font-sans);
  }
  .searchPanelTitle {
    color: var(--component-browse-searchpaneltitle-color);
    font-size: var(--component-browse-searchpaneltitle-font-size);
    font-weight: 700;
    letter-spacing: var(--component-browse-searchpaneltitle-letter-spacing);
    text-transform: none;
  }
  .searchPanelTitle .material-symbols-outlined {
    font-size: var(--component-browse-searchpaneltitle-material-symbols-outlined-font-size);
    color: var(--component-browse-searchpaneltitle-material-symbols-outlined-color);
  }
  .searchPanelLabel {
    margin: var(--component-browse-searchpanellabel-margin);
    color: var(--component-browse-searchpanellabel-color);
    font-size: var(--component-browse-searchpanellabel-font-size);
    font-weight: 680;
  }
  .searchTastePills {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--component-browse-searchtastepills-gap);
    margin-top: var(--component-browse-searchtastepills-margin-top);
    padding-bottom: var(--component-browse-searchtastepills-padding-bottom);
  }
  .searchTastePills span {
    min-width: 0;
    max-width: 100%;
    min-height: auto;
    padding: var(--component-browse-searchtastepills-padding-2);
    border: 0;
    border-left: var(--component-browse-searchtastepills-border-left);
    border-radius: var(--component-browse-searchtastepills-radius-flat);
    background: transparent;
    color: var(--component-browse-searchtastepills-color-2);
    font-family: var(--font-sans);
    font-size: var(--component-browse-searchtastepills-font-size-2);
    font-weight: 700;
    letter-spacing: var(--component-browse-searchtastepills-letter-spacing-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .searchKnownToggle {
    display: flex;
    flex-direction: column;
    gap: var(--component-browse-searchknowntoggle-gap);
    margin-top: var(--component-browse-searchknowntoggle-margin-top);
    padding-top: var(--component-browse-searchknowntoggle-padding-top);
    border-top: var(--component-browse-searchknowntoggle-border-top);
  }
  .searchPanelToggle {
    min-height: var(--component-browse-searchpaneltoggle-min-height);
    padding: 0;
    border: 0;
    border-radius: var(--component-browse-searchpaneltoggle-radius-flat);
    background: transparent;
    font-family: var(--font-sans);
  }
  .searchPanelToggle span:first-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .searchKnownToggle p {
    margin: 0;
    color: var(--component-browse-searchknowntoggle-color);
    font-family: var(--font-sans);
    font-size: var(--component-browse-searchknowntoggle-font-size);
    line-height: 1.4;
  }
  .searchDiversity,
  .searchInsights {
    display: flex;
    flex-direction: column;
    gap: var(--component-browse-searchdiversity-searchinsights-gap);
    margin-top: var(--component-browse-searchdiversity-searchinsights-margin-top);
    padding-top: var(--component-browse-searchdiversity-searchinsights-padding-top);
    border-top: var(--component-browse-searchdiversity-searchinsights-border-top);
  }
  .searchDiversityHeader span {
    color: var(--component-browse-searchdiversityheader-color);
    font-size: var(--component-browse-searchdiversityheader-font-size);
    font-weight: 700;
  }
  .searchDiversityTrack {
    position: relative;
    height: var(--component-browse-searchdiversitytrack-height);
    border-radius: var(--component-browse-searchdiversitytrack-radius-flat);
    background: var(--component-browse-searchdiversitytrack-background);
  }
  .searchDiversityTrack span {
    display: block;
    height: 100%;
    border-radius: var(--component-browse-searchdiversitytrack-radius-flat);
    background: var(--component-browse-searchdiversitytrack-background-2);
  }
  .searchDiversityTrack i {
    position: absolute;
    top: 50%;
    width: var(--component-browse-searchdiversitytrack-width);
    height: var(--component-browse-searchdiversitytrack-height-2);
    border: var(--component-browse-searchdiversitytrack-border);
    border-radius: var(--component-browse-searchdiversitytrack-thumb-radius);
    background: var(--component-browse-searchdiversitytrack-background-3);
    transform: translate(-50%, -50%);
  }
  .searchDiversityLabels {
    color: var(--component-browse-searchdiversitylabels-color);
    font-family: var(--font-sans);
    font-size: var(--component-browse-searchdiversitylabels-font-size);
  }
  .searchDivergentNote {
    display: grid;
    grid-template-columns: var(--component-browse-searchdivergentnote-grid-template-columns);
    gap: var(--component-browse-searchdivergentnote-gap);
    margin-top: var(--component-browse-searchdivergentnote-margin-top);
    padding: 0;
    border: 0;
    border-radius: var(--component-browse-searchdivergentnote-radius-flat);
    background: transparent;
  }
  .searchDivergentNote .material-symbols-outlined {
    color: var(--component-browse-searchdivergentnote-material-symbols-outlined-color);
    font-size: var(--component-browse-searchdivergentnote-material-symbols-outlined-font-size);
  }
  .searchDivergentNote p,
  .searchInsights p {
    margin: 0;
    color: var(--component-browse-searchdivergentnote-searchinsights-color);
    font-family: var(--font-sans);
    font-size: var(--component-browse-searchdivergentnote-searchinsights-font-size);
    line-height: 1.45;
  }
  .searchInsights p {
    display: grid;
    grid-template-columns: var(--component-browse-searchinsights-grid-template-columns);
    gap: var(--component-browse-searchinsights-gap);
    padding-top: var(--component-browse-searchinsights-padding-top);
    border-top: var(--component-browse-searchinsights-border-top);
  }
  .searchInsights p:first-of-type {
    border-top: 0;
    padding-top: var(--component-browse-root-padding-top);
  }
  .searchInsights p .material-symbols-outlined {
    color: var(--component-browse-searchinsights-material-symbols-outlined-color);
    font-size: var(--component-browse-searchinsights-material-symbols-outlined-font-size);
    margin-top: var(--component-browse-searchinsights-material-symbols-outlined-margin-top);
  }
  .searchInsightsButton {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--component-browse-searchinsightsbutton-gap);
    border: var(--component-browse-searchinsightsbutton-border);
    background: transparent;
    color: var(--component-browse-searchinsightsbutton-color);
    font-family: var(--font-sans);
    font-size: var(--component-browse-searchinsightsbutton-font-size);
    font-weight: 720;
    letter-spacing: var(--component-browse-searchinsightsbutton-letter-spacing);
    text-transform: none;
    cursor: pointer;
    transition: background var(--t-base), border-color var(--t-base), color var(--t-base);
  }
  .searchInsightsButton {
    width: 100%;
    min-height: var(--component-browse-searchinsightsbutton-min-height);
    margin-top: var(--component-browse-searchinsightsbutton-margin-top);
    border-radius: var(--component-browse-searchinsightsbutton-border-radius);
  }
  .searchInsightsButton:hover {
    color: var(--component-browse-searchinsightsbutton-color-2);
    border-color: var(--component-browse-searchinsightsbutton-border-color);
    background: var(--component-browse-searchinsightsbutton-background);
  }
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
  }
  .results {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }
  .sourceSection {
    padding: var(--sp-1) var(--sp-4) var(--sp-3);
    border-bottom: var(--component-browse-sourcesection-border-bottom);
  }
  .sourceSection:last-child { border-bottom: none; }
  .sourceHeader {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-2) 0;
  }
  .sourceIcon {
    width: var(--component-browse-sourceicon-width);
    height: var(--component-browse-sourceicon-height);
    border-radius: var(--radius-sm);
    object-fit: cover;
    flex-shrink: 0;
    background: var(--bg-raised);
  }
  .sourceName {
    margin: 0;
    font-size: var(--text-base);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
  }
  .sourceLang {
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    color: var(--text-faint);
    letter-spacing: var(--tracking-wide);
    background: var(--bg-raised);
    border: var(--component-browse-sourcelang-border);
    border-radius: var(--radius-sm);
    padding: var(--component-browse-sourcelang-padding);
  }
  .resultCount {
    margin-left: auto;
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    color: var(--text-faint);
    letter-spacing: var(--tracking-wide);
  }
  .sourceRow {
    display: flex;
    gap: var(--sp-3);
    overflow-x: auto;
    padding-bottom: var(--sp-1);
    scrollbar-width: none;
  }
  .sourceRow::-webkit-scrollbar { display: none; }
  .skCard {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    flex-shrink: 0;
    width: var(--component-browse-skcard-width);
  }
  .tagGrid .skCard { width: 100%; }
  .skeleton {
    border-radius: var(--radius-sm);
    animation: shimmer 1.6s ease-in-out infinite;
    animation-delay: calc(var(--sk-index, 0) * 90ms);
  }
  .skCover {
    aspect-ratio: 2 / 3;
    width: 100%;
    border-radius: var(--radius-md);
  }
  .skTitle { height: 10px; width: 80%; }
  .searchRecommendationRow .skCard {
    flex: var(--component-browse-searchrecommendationrow-n-library-card-flex);
    width: var(--component-browse-searchrecommendationrow-n-library-card-width);
  }
  .searchRecommendationRow .skCover {
    aspect-ratio: var(--component-browse-searchrecommendationrow-n-library-card-cover-aspect-ratio);
  }
  .searchRecommendationSkeleton,
  .searchRecommendationRow .skCard,
  .n-library-card__cover > .searchCoverSkeleton {
    /* Light themes give raised and overlay the same white; sweep toward subtle so the shimmer shows. */
    --bg-overlay: var(--bg-subtle);
  }
  .searchRecommendationSkeleton {
    display: flex;
    flex-direction: column;
    gap: var(--component-browse-searchmaincolumn-gap);
  }
  .searchSkeletonRow {
    overflow: hidden;
  }
  .searchRecommendationHeader > .searchSkeletonHeading {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--sp-2);
    width: 100%;
  }
  .searchSkeletonTitle { height: 14px; width: 180px; max-width: 60%; }
  .searchSkeletonReason { height: 10px; width: 280px; max-width: 80%; }
  .searchSrOnly {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .n-library-card__cover > .searchCoverSkeleton {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    animation: none;
  }
  .n-library-card__cover:has(> img[data-cover-state="loading"]) > .searchCoverSkeleton {
    animation: shimmer 1.6s ease-in-out infinite;
  }
  .searchRecommendationCard .n-library-card__cover img {
    position: relative;
    transition: opacity 320ms ease, filter 160ms ease, transform 160ms ease;
  }
  .searchRecommendationCard .n-library-card__cover img[data-cover-state="loading"] {
    opacity: 0;
  }
  /* Reduced motion follows the app setting, then the system (motion.ts). */
  :global(html[data-epigraph-reduced-motion="true"]) .skeleton,
  :global(html[data-epigraph-reduced-motion="true"]) .n-library-card__cover:has(> img[data-cover-state="loading"]) > .searchCoverSkeleton {
    animation: none;
  }

  .splitRoot {
    flex: 1;
    display: flex;
    overflow: hidden;
  }
  .splitSidebar {
    width: var(--component-browse-splitsidebar-width);
    flex-shrink: 0;
    border-right: var(--component-browse-splitsidebar-border-right);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .splitSearchWrap {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    padding: var(--sp-2) var(--sp-3);
    border-bottom: var(--component-browse-splitsearchwrap-border-bottom);
    flex-shrink: 0;
  }
  .splitSearchIcon { color: var(--text-faint); flex-shrink: 0; }
  .splitSearchInput {
    flex: 1;
    background: none;
    border: none;
    outline: none;
    font-size: var(--text-xs);
    color: var(--text-primary);
    font-family: var(--font-ui);
    min-width: 0;
  }
  .splitSearchInput::placeholder { color: var(--text-faint); }
  .splitSearchClear {
    color: var(--text-faint);
    font-size: var(--component-browse-splitsearchclear-font-size);
    line-height: 1;
    background: none;
    border: none;
    cursor: pointer;
    padding: var(--component-browse-splitsearchclear-padding);
    transition: color var(--t-base);
  }
  .splitSearchClear:hover { color: var(--text-muted); }
  .splitEmpty {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-faint);
    padding: var(--sp-3);
    margin: 0;
  }
  .splitContent {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .splitContentHeader {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--sp-3) var(--sp-4);
    border-bottom: var(--component-browse-splitcontentheader-border-bottom);
    flex-shrink: 0;
    gap: var(--sp-2);
  }
  .splitSourceTitle {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex: 1;
    min-width: 0;
  }
  .splitContentTitle {
    font-size: var(--text-base);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    letter-spacing: var(--tracking-tight);
  }
  .splitResultCount {
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    color: var(--text-faint);
    letter-spacing: var(--tracking-wide);
    flex-shrink: 0;
  }
  .catalogCountBadge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: var(--component-browse-catalogcountbadge-min-height);
    padding: var(--component-browse-catalogcountbadge-padding);
    border: var(--component-browse-catalogcountbadge-border);
    border-radius: var(--component-browse-catalogcountbadge-border-radius);
    background: var(--component-browse-catalogcountbadge-background);
    color: var(--component-browse-catalogcountbadge-color);
    font-size: var(--component-browse-catalogcountbadge-font-size);
    font-weight: 650;
    letter-spacing: var(--component-browse-catalogcountbadge-letter-spacing);
  }
  .splitSourceIcon {
    width: var(--component-browse-splitsourceicon-width);
    height: var(--component-browse-splitsourceicon-height);
    border-radius: var(--radius-sm);
    object-fit: cover;
    flex-shrink: 0;
    background: var(--bg-raised);
  }
  .tagCheckMark {
    font-size: var(--component-browse-tagcheckmark-font-size);
    color: var(--component-browse-tagcheckmark-color);
    margin-left: auto;
  }
  .catalogOptionActive .tagCheckMark {
    color: var(--component-browse-catalogoptionactive-tagcheckmark-color);
  }
  .tagGrid {
    display: grid;
    grid-template-columns: var(--component-browse-taggrid-grid-template-columns);
    gap: var(--sp-4);
    padding: var(--sp-4);
    overflow-y: auto;
    flex: 1;
    align-content: start;
  }
  .showMoreCell {
    grid-column: 1 / -1;
    display: flex;
    justify-content: center;
    gap: var(--sp-2);
    padding: var(--sp-2) 0;
  }
  .inlineLoading {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-faint);
  }
  .showMoreBtn {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    min-height: var(--component-browse-showmorebtn-min-height);
    padding: var(--component-browse-showmorebtn-padding);
    border-radius: var(--component-browse-showmorebtn-border-radius);
    border: var(--component-browse-showmorebtn-border);
    background: var(--component-browse-showmorebtn-background);
    font-family: var(--font-ui);
    font-size: var(--component-browse-showmorebtn-font-size);
    font-weight: 780;
    letter-spacing: var(--component-browse-showmorebtn-letter-spacing);
    text-transform: none;
    color: var(--component-browse-showmorebtn-color);
    cursor: pointer;
    transition: background var(--t-base), color var(--t-base), border-color var(--t-base);
  }
  .showMoreBtn:hover:not(:disabled) {
    background: var(--component-browse-showmorebtn-background-2);
    color: var(--component-browse-showmorebtn-color-2);
    border-color: var(--component-browse-showmorebtn-border-color);
  }
  .showMoreBtn:disabled { opacity: var(--component-browse-showmorebtn-disabled-opacity); cursor: default; }
  .loadMoreRow {
    display: none;
    justify-content: center;
    padding: var(--sp-3) var(--sp-4);
    flex-shrink: 0;
    border-top: var(--component-browse-loadmorerow-border-top);
  }
  .sourceBrowseBar {
    display: flex;
    align-items: center;
    gap: var(--component-browse-sourcebrowsebar-gap);
    padding: var(--component-browse-sourcebrowsebar-padding);
    border-bottom: var(--component-browse-sourcebrowsebar-border-bottom);
    background: var(--component-browse-sourcebrowsebar-background);
    flex-shrink: 0;
  }
  .nsfwBadge {
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    letter-spacing: var(--tracking-wide);
    color: var(--color-error);
    background: var(--component-browse-nsfwbadge-background);
    border: var(--component-browse-nsfwbadge-border);
    border-radius: var(--radius-sm);
    padding: var(--component-browse-nsfwbadge-padding);
    margin-left: auto;
    flex-shrink: 0;
  }

  .browseShell {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: var(--component-browse-browseshell-padding);
    overflow: hidden;
  }
  .catalogShell {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
    border-radius: var(--component-browse-catalogshell-border-radius);
    border: var(--component-browse-catalogshell-border);
    background: var(--component-browse-catalogshell-background);
    box-shadow: var(--component-browse-catalogshell-box-shadow);
  }
  .catalogRoot {
    flex: 1;
    min-height: 0;
    border-radius: var(--component-browse-catalogroot-border-radius);
    border: var(--component-browse-catalogroot-border);
    background: var(--component-browse-catalogroot-background);
    overflow: hidden;
  }
  .catalogRoot {
    flex-direction: row;
    border: 0;
    border-radius: var(--component-browse-catalogroot-radius-flat);
    background: transparent;
  }
  .catalogSidebar {
    flex: var(--component-browse-catalogsidebar-flex);
    width: var(--component-browse-catalogsidebar-width-2);
    min-width: 0;
    padding: var(--component-browse-catalogsidebar-padding-2);
    border-right: var(--component-browse-catalogsidebar-border-right-2);
    background: var(--component-browse-catalogsidebar-background-2);
    isolation: isolate;
    backdrop-filter: var(--component-browse-catalogsidebar-backdrop-filter);
    -webkit-backdrop-filter: var(--component-browse-catalogsidebar-backdrop-filter);
    -webkit-font-smoothing: auto;
    text-rendering: auto;
    font-family: var(--font-sans);
  }
  .catalogSidebar button,
  .catalogSidebar input {
    font-family: var(--font-sans) !important;
    font-synthesis-weight: none;
  }
  .browseFilterSection {
    position: relative;
    overflow: visible;
    margin-bottom: var(--component-browse-browsefiltersection-margin-bottom);
    padding: var(--component-browse-browsefiltersection-padding);
    border: var(--component-browse-browsefiltersection-border);
    border-radius: var(--component-browse-browsefiltersection-border-radius);
    background: var(--component-browse-browsefiltersection-background);
    box-shadow: var(--component-browse-browsefiltersection-box-shadow);
  }
  .browseCardHeader,
  .browseSectionHeader {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--component-browse-browsecardheader-browsesectionheader-gap);
    margin: var(--component-browse-browsecardheader-browsesectionheader-margin);
  }
  .browseCardTitle {
    margin: 0;
    color: var(--component-browse-browsecardtitle-color);
    font-size: var(--component-browse-browsecardtitle-font-size);
    font-weight: 700;
    letter-spacing: 0;
    text-transform: none;
  }
  .browseResetButton {
    display: inline-flex;
    align-items: center;
    gap: var(--component-browse-browseresetbutton-gap);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--component-browse-browseresetbutton-color);
    font-size: var(--component-browse-browseresetbutton-font-size);
    font-weight: 600;
    cursor: pointer;
  }
  .browseResetButton .material-symbols-outlined {
    font-size: var(--component-browse-browseresetbutton-material-symbols-outlined-font-size);
  }
  .browseField {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--component-browse-browsefield-gap);
    margin-bottom: var(--component-browse-browsefield-margin-bottom);
  }
  .browseField:has(.browseInlinePicker) {
    z-index: var(--component-browse-browsefield-picker-z-index);
  }
  .browseFieldLabel {
    margin: 0;
    color: var(--component-browse-browsefieldlabel-color);
    font-size: var(--component-browse-browsefieldlabel-font-size);
    font-weight: 700;
  }
  .browseFieldHint {
    margin: var(--component-browse-browsefieldhint-margin);
    color: var(--component-browse-browsefieldhint-color);
    font-size: var(--component-browse-browsefieldhint-font-size);
    font-weight: 500;
    line-height: 1.35;
  }
  .browseSegment {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--component-browse-browsesegment-gap);
    min-height: var(--component-browse-browsesegment-min-height);
    padding: var(--component-browse-browsesegment-padding);
    border: var(--component-browse-browsesegment-border);
    border-radius: var(--component-browse-browsesegment-border-radius);
    background: var(--component-browse-browsesegment-background);
    box-shadow: var(--component-browse-browsesegment-box-shadow);
  }
  .browseSegment button {
    min-height: var(--component-browse-browsesegment-min-height-2);
    border: var(--component-browse-browsesegment-border-2);
    border-radius: var(--component-browse-browsesegment-border-radius-2);
    background: transparent;
    color: var(--component-browse-browsesegment-color);
    font-size: var(--component-browse-browsesegment-font-size);
    font-weight: 700;
    cursor: pointer;
    transition: var(--component-browse-browsesegment-transition);
  }
  .browseSegment button:hover:not(.is-active) {
    color: var(--component-browse-browsesegment-is-active-color);
    background: var(--component-browse-browsesegment-is-active-background);
    border-color: var(--component-browse-browsesegment-is-active-border-color);
  }
  .browseSegment button.is-active {
    color: var(--component-browse-browsesegment-is-active-color-2);
    border-color: var(--component-browse-browsesegment-is-active-border-color-2);
    background: var(--component-browse-browsesegment-is-active-background-2);
    box-shadow: var(--component-browse-browsesegment-is-active-box-shadow);
  }
  .browseSegment button:active {
    transform: var(--component-browse-browsesegment-transform);
  }
  .browseSelectRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--component-browse-browseselectrow-min-height);
    padding: var(--component-browse-browseselectrow-padding);
    border: var(--component-browse-browseselectrow-border);
    border-radius: var(--component-browse-browseselectrow-border-radius);
    background: var(--component-browse-browseselectrow-background);
    color: var(--component-browse-browseselectrow-color);
    font-size: var(--component-browse-browseselectrow-font-size);
    font-weight: 600;
    cursor: pointer;
    transition: var(--component-browse-browseselectrow-transition);
  }
  .browseSelectRow .material-symbols-outlined {
    font-size: var(--component-browse-browseselectrow-material-symbols-outlined-font-size);
    color: var(--component-browse-browseselectrow-material-symbols-outlined-color);
  }
  .browseSelectRow:hover {
    border-color: var(--component-browse-browseselectrow-border-color);
    background: var(--component-browse-browseselectrow-background-2);
  }
  .browseSelectRow.is-paused {
    cursor: default;
    color: var(--component-browse-browseselectrow-is-paused-color);
    border-color: var(--component-browse-browseselectrow-is-paused-border-color);
    background: var(--component-browse-browseselectrow-is-paused-background);
  }
  .browseSelectRow.is-paused:hover {
    border-color: var(--component-browse-browseselectrow-is-paused-border-color);
    background: var(--component-browse-browseselectrow-is-paused-background);
  }
  .browseSelectRow.is-paused .material-symbols-outlined {
    opacity: var(--component-browse-browseselectrow-is-paused-material-symbols-outlined-opacity);
  }
  .browseSelectRow.is-open .material-symbols-outlined {
    transform: rotate(180deg);
  }
  .browseField:has(.browseSelectRow.is-open) .browseSelectRow {
    border-color: var(--component-browse-browsefield-browseselectrow-is-open-border-color);
    border-bottom-color: var(--component-browse-browsefield-browseselectrow-is-open-border-bottom-color);
    border-radius: var(--component-browse-browsefield-browseselectrow-is-open-border-radius);
    background: var(--component-browse-browsefield-browseselectrow-is-open-background);
  }
  .browseInlinePicker {
    position: absolute;
    top: var(--component-browse-browseinlinepicker-top);
    left: 0;
    right: 0;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    max-height: var(--component-browse-browseinlinepicker-max-height);
    overflow-y: auto;
  }
  .searchTastePills span.is-muted {
    grid-column: 1 / -1;
    color: var(--component-browse-searchtastepills-is-muted-color);
    font-weight: 620;
    text-transform: none;
  }
  .browseLanguagePicker {
    display: flex;
    flex-direction: column;
  }
  .browseLanguagePicker button {
    justify-content: flex-start;
    text-align: left;
    font-size: var(--component-browse-browselanguagepicker-font-size);
  }
  .browseToggleRow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: var(--component-browse-browsetogglerow-min-height);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--component-browse-browsetogglerow-color);
    font-size: var(--component-browse-browsetogglerow-font-size);
    font-weight: 650;
    text-align: left;
    cursor: pointer;
  }
  .browseSwitch {
    position: relative;
    width: var(--component-browse-browseswitch-width);
    height: var(--component-browse-browseswitch-height);
    border-radius: var(--component-browse-browseswitch-border-radius);
    background: var(--component-browse-browseswitch-background);
    box-shadow: var(--component-browse-browseswitch-box-shadow);
    transition: var(--component-browse-browseswitch-transition);
  }
  .browseSwitch::after {
    content: "";
    position: absolute;
    top: var(--component-browse-browseswitch-top);
    left: var(--component-browse-browseswitch-left);
    width: var(--component-browse-browseswitch-width-2);
    height: var(--component-browse-browseswitch-height-2);
    border-radius: var(--component-browse-browseswitch-border-radius);
    background: var(--component-browse-browseswitch-background-2);
    transition: var(--component-browse-browseswitch-transition-2);
  }
  .browseToggleRow.is-active .browseSwitch {
    background: var(--component-browse-browsetogglerow-is-active-browseswitch-background);
  }
  .browseToggleRow.is-active .browseSwitch::after {
    transform: var(--component-browse-browsetogglerow-is-active-browseswitch-transform);
    background: var(--component-browse-browsetogglerow-is-active-browseswitch-background-2);
  }
  .browseSectionBody {
    max-height: none;
    opacity: 1;
    overflow: visible;
    transition: var(--component-browse-browsesectionbody-transition);
  }
  .splitSourceIcon,
  .sourceIcon {
    width: var(--component-browse-splitsourceicon-sourceicon-width);
    height: var(--component-browse-splitsourceicon-sourceicon-height);
    border-radius: var(--component-browse-splitsourceicon-sourceicon-border-radius);
  }
  .browseGenresSection {
    margin-top: 0;
    margin-bottom: var(--component-browse-browsegenressection-margin-bottom);
    gap: var(--component-browse-browsegenressection-gap);
  }
  .browseGenresSection .browseSectionHeader {
    margin-bottom: 0;
  }
  .browseGenresSection .browseSectionBody {
    margin-top: var(--component-browse-browsegenressection-browsesectionbody-margin-top);
  }
  .catalogTagList {
    max-height: var(--component-browse-catalogtaglist-max-height);
    overflow-y: auto;
    padding: var(--component-browse-catalogtaglist-padding);
    display: flex;
    flex-wrap: wrap;
    gap: var(--component-browse-catalogtaglist-gap-2);
    scrollbar-width: thin;
    scrollbar-color: var(--component-browse-catalogtaglist-scrollbar-color);
  }
  .catalogTagList::-webkit-scrollbar {
    width: var(--component-browse-catalogtaglist-width);
  }
  .catalogTagList::-webkit-scrollbar-track {
    background: transparent;
  }
  .catalogTagList::-webkit-scrollbar-thumb {
    border-radius: var(--component-browse-catalogtaglist-border-radius);
    background: var(--component-browse-catalogtaglist-background);
  }
  .catalogOption {
    display: inline-flex;
    align-items: center;
    gap: var(--component-browse-catalogoption-gap);
    max-width: 100%;
    min-height: var(--component-browse-catalogoption-min-height);
    padding: var(--component-browse-catalogoption-padding);
    border: var(--component-browse-catalogoption-border);
    border-radius: var(--component-browse-catalogoption-border-radius);
    background: var(--component-browse-catalogoption-background);
    color: var(--component-browse-catalogoption-color);
    font-size: var(--component-browse-catalogoption-font-size);
    font-weight: 650;
    letter-spacing: 0;
    cursor: pointer;
    transition: color var(--t-base), background var(--t-base), border-color var(--t-base), transform var(--t-fast);
  }
  .catalogOption:hover {
    color: var(--component-browse-catalogoption-color-2);
    border-color: var(--component-browse-catalogoption-border-color);
    background: var(--component-browse-catalogoption-background-2);
  }
  .catalogOptionActive {
    color: var(--component-browse-catalogoptionactive-color);
    border-color: var(--component-browse-catalogoptionactive-border-color);
    background: var(--component-browse-catalogoptionactive-background);
  }
  .catalogSearchWrap {
    display: flex;
    margin: var(--component-browse-catalogsearchwrap-margin);
    min-height: var(--component-browse-catalogsearchwrap-min-height);
    padding: var(--component-browse-catalogsearchwrap-padding);
    border: var(--component-browse-catalogsearchwrap-border);
    border-radius: var(--component-browse-catalogsearchwrap-border-radius);
    background: var(--component-browse-catalogsearchwrap-background);
  }
  .catalogSearchWrap .splitSearchInput {
    font-size: var(--component-browse-catalogsearchwrap-splitsearchinput-font-size);
    color: var(--component-browse-catalogsearchwrap-splitsearchinput-color);
  }
  .catalogSearchWrap .splitSearchInput::placeholder {
    color: var(--component-browse-catalogsearchwrap-splitsearchinput-color-2);
  }
  .catalogSearchWrap .splitSearchIcon {
    color: var(--component-browse-catalogsearchwrap-splitsearchicon-color);
  }
  .splitContent {
    min-width: 0;
    background: var(--component-browse-splitcontent-background);
  }
  .splitContentHeader,
  .sourceBrowseBar {
    border-bottom-color: var(--component-browse-splitcontentheader-sourcebrowsebar-border-bottom-color);
  }
  .tagGrid {
    grid-template-columns: var(--component-browse-taggrid-grid-template-columns-2);
    gap: var(--component-browse-taggrid-gap);
    padding: var(--component-browse-taggrid-padding);
  }
  .tagGrid :global(.n-library-card),
  .sourceRow :global(.n-library-card) {
    width: 100%;
    min-width: 0;
  }
  .sourceRow :global(.n-library-card) {
    flex: var(--component-browse-sourcerow-n-library-card-flex);
  }
  .sourceSection {
    margin: var(--component-browse-sourcesection-margin);
    padding: var(--component-browse-sourcesection-padding);
    border: var(--component-browse-sourcesection-border);
    border-radius: var(--component-browse-sourcesection-border-radius);
    background: var(--component-browse-sourcesection-background);
  }
  .results {
    padding-top: var(--component-browse-results-padding-top);
  }
  .sourceBrowseBar .searchBar {
    min-height: var(--component-browse-sourcebrowsebar-searchbar-min-height);
    border-color: var(--component-browse-sourcebrowsebar-searchbar-border-color);
    background: var(--component-browse-sourcebrowsebar-searchbar-background);
  }
  .discoverPanel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--component-browse-discoverpanel-gap);
    padding: var(--component-browse-discoverpanel-padding);
    overflow: auto;
  }
  .discoverPanelHeader {
    min-height: var(--component-browse-discoverpanelheader-min-height);
    padding: var(--component-browse-discoverpanelheader-padding);
    border: 0;
    border-bottom: var(--component-browse-discoverpanelheader-border-bottom);
    border-radius: var(--component-browse-discoverpanelheader-radius-flat);
    background: transparent;
    box-shadow: var(--component-browse-discoverpanelheader-box-shadow);
  }
  .catalogHeaderCopy {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: var(--component-browse-catalogheadercopy-gap);
  }
  .catalogHeaderCopy .n-eyebrow {
    color: var(--component-browse-catalogheadercopy-n-eyebrow-color);
    font-size: var(--component-browse-catalogheadercopy-n-eyebrow-font-size);
    font-weight: 760;
    letter-spacing: var(--component-browse-catalogheadercopy-n-eyebrow-letter-spacing);
    line-height: 1;
    text-transform: uppercase;
  }
  .catalogSubtitle {
    margin: 0;
    color: var(--component-browse-catalogsubtitle-color);
    font-size: var(--component-browse-catalogsubtitle-font-size);
    font-weight: 520;
    line-height: 1.25;
  }

  @media (max-width: 900px) {
    .browseShell {
      padding-inline: var(--component-browse-browseshell-padding-inline);
    }
    .searchLanding {
      padding: var(--component-browse-searchlanding-padding-2);
    }
    .searchCanvas {
      --search-card-width: clamp(118px, 21vw, 148px);
      --search-rail-width: 100%;
      --search-panel-width: clamp(168px, 28vw, 220px);
      grid-template-columns: minmax(0, 1fr) minmax(var(--search-panel-width), var(--search-panel-width));
      justify-content: start;
    }
    .searchMainColumn,
    .searchRecommendationSection,
    .searchRecommendationHeader,
    .searchRecommendationRow {
      width: 100%;
      max-width: 100%;
    }
    .searchRecommendationHeader {
      align-items: flex-start;
    }
    .searchInsightPanel {
      position: sticky;
      display: flex;
      justify-self: center;
      width: var(--search-panel-width);
    }
    .searchInsightCard {
      display: block;
      padding: var(--component-browse-searchinsightcard-padding-2);
    }
    .searchPanelTitle {
      grid-column: auto;
    }
    .searchPanelLabel {
      margin-top: var(--component-browse-searchpanellabel-margin-top);
    }
    .searchTastePills {
      grid-template-columns: var(--component-browse-searchtastepills-grid-template-columns);
      gap: var(--component-browse-searchtastepills-gap-2);
    }
    .searchKnownToggle {
      grid-column: auto;
      grid-row: auto;
      margin-top: var(--component-browse-searchknowntoggle-margin-top-2);
      padding-top: var(--component-browse-searchknowntoggle-padding-top-2);
      border-top: var(--component-browse-searchknowntoggle-border-top);
    }
    .searchDiversity {
      grid-column: 1 / -1;
      margin-top: 0;
      padding-top: var(--component-browse-searchdiversity-padding-top);
    }
    .searchDivergentNote,
    .searchInsights,
    .searchInsightsButton {
      display: none;
    }
    .catalogRoot {
      flex-direction: row;
    }
    .catalogSidebar {
      flex: var(--component-browse-catalogsidebar-flex-2);
      width: var(--component-browse-catalogsidebar-width-3);
      max-height: none;
      border-right: var(--component-browse-catalogsidebar-border-right-2);
      border-bottom: 0;
      padding: var(--component-browse-catalogsidebar-padding-3);
    }
    .browseFilterSection {
      padding: var(--component-browse-browsefiltersection-padding-2);
    }
    .browseSegment {
      gap: var(--component-browse-browsesegment-gap-2);
    }
    .browseSegment button {
      min-height: var(--component-browse-browsesegment-min-height-2);
      font-size: var(--component-browse-browsesegment-font-size-2);
    }
    .browseSelectRow {
      min-height: var(--component-browse-browseselectrow-min-height-2);
      font-size: var(--component-browse-browseselectrow-font-size-2);
    }
    .browseToggleRow {
      min-height: var(--component-browse-browsetogglerow-min-height-2);
      font-size: var(--component-browse-browsetogglerow-font-size-2);
    }
    .catalogTagList {
      max-height: var(--component-browse-catalogtaglist-max-height-2);
    }
    .catalogOption {
      min-height: var(--component-browse-catalogoption-min-height-2);
      padding-inline: var(--component-browse-catalogoption-padding-inline);
      font-size: var(--component-browse-catalogoption-font-size-2);
    }
    .tagGrid {
      grid-template-columns: var(--component-browse-taggrid-grid-template-columns-3);
      gap: var(--component-browse-taggrid-gap-2);
      padding: var(--component-browse-taggrid-padding-2);
    }
  }

  @media (max-width: 1740px) {
    .searchCanvas {
      --search-card-width: clamp(142px, 13.5vw, 172px);
      --search-rail-width: calc((var(--search-card-width) * 6) + (var(--search-card-gap) * 5));
    }
  }

  @media (max-width: 1500px) {
    .searchCanvas {
      --search-card-width: clamp(142px, 13.5vw, 172px);
      --search-rail-width: calc((var(--search-card-width) * 5) + (var(--search-card-gap) * 4));
    }
  }

  @media (max-width: 1220px) {
    .searchCanvas {
      --search-card-width: clamp(138px, 18vw, 166px);
      --search-rail-width: calc((var(--search-card-width) * 4) + (var(--search-card-gap) * 3));
    }
  }

  @media (max-width: 900px) {
    .searchCanvas {
      --search-card-width: clamp(118px, 21vw, 148px);
      --search-rail-width: 100%;
    }
  }

  @media (max-width: 520px) {
    .searchCanvas {
      --search-card-width: 132px;
      --search-panel-width: 100%;
      --search-rail-width: 100%;
      grid-template-columns: 1fr;
      justify-content: stretch;
    }
    .searchInsightPanel {
      position: static;
      display: grid;
      grid-template-columns: 1fr;
      justify-self: stretch;
      width: 100%;
    }
  }

  @media (max-width: 700px) {
    .root :global(.browse-topbar) {
      grid-template-columns: minmax(0, auto) minmax(0, 1fr) minmax(0, auto);
      gap: var(--component-browse-root-browse-topbar-gap-2);
    }
    .root :global(.browse-topbar .n-segmented) {
      max-width: var(--component-browse-root-browse-topbar-n-segmented-max-width);
    }
    .root :global(.browse-topbar .n-search) {
      min-width: 0;
      max-width: 100%;
    }
    .browseSubtabs {
      gap: var(--component-browse-browsesubtabs-gap-2);
      padding-inline: var(--component-browse-browsesubtabs-padding-inline);
      overflow-x: auto;
      scrollbar-width: none;
    }
    .browseSubtabs::-webkit-scrollbar {
      display: none;
    }
    .searchLanding {
      padding-inline: var(--component-browse-searchlanding-padding-inline);
    }
    .searchCanvas {
      --search-card-width: clamp(128px, 39vw, 148px);
    }
    .searchRecommendationHeader {
      gap: var(--component-browse-searchrecommendationheader-gap-2);
    }
    .searchRailControls button {
      width: var(--component-browse-searchrailcontrols-width-2);
      height: var(--component-browse-searchrailcontrols-height-2);
    }
    .searchInsightCard {
      grid-template-columns: 1fr;
      row-gap: var(--component-browse-searchinsightcard-row-gap);
      padding: var(--component-browse-searchinsightcard-padding-3);
    }
    .searchKnownToggle,
    .searchDiversity {
      grid-column: auto;
      grid-row: auto;
    }
    .searchKnownToggle {
      padding-top: var(--component-browse-searchknowntoggle-padding-top-2);
      border-top: var(--component-browse-searchknowntoggle-border-top);
    }
    .catalogSidebar {
      flex-basis: var(--component-browse-catalogsidebar-flex-basis);
      width: var(--component-browse-catalogsidebar-width-4);
    }
    .browseCardTitle {
      font-size: var(--component-browse-browsecardtitle-font-size-2);
    }
    .browseResetButton,
    .browseFieldLabel,
    .browseSegment button,
    .browseSelectRow,
    .browseToggleRow,
    .catalogOption {
      font-size: var(--component-browse-browseresetbutton-browsefieldlabel-browsesegment-font-size);
    }
    .tagGrid {
      grid-template-columns: var(--component-browse-taggrid-grid-template-columns-4);
    }
  }

  @media (max-width: 560px) {
    .root :global(.browse-topbar) {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .browse-topbar__center {
      display: none;
    }
    .searchCanvas {
      --search-card-width: min(132px, 42vw);
    }
    .searchRecommendationHeader {
      flex-direction: column;
      align-items: stretch;
    }
    .searchRailControls {
      align-self: flex-start;
    }
    .searchTastePills {
      grid-template-columns: 1fr;
    }
  }
  .root {
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
  }

  .searchLanding { color: var(--ep-ink-1); }
  .searchPickFilters { display: flex; gap: 22px; margin-bottom: -8px; overflow-x: auto; scrollbar-width: none; }
  .searchPickFilters button {
    position: relative;
    flex: none;
    min-height: 28px;
    padding: 0;
    color: var(--ep-ink-2);
    font-weight: 500;
    cursor: default;
  }
  .searchPickFilters button:hover,
  .searchPickFilters button[aria-pressed="true"] { color: var(--ep-ink-1); }
  .searchPickFilters button[aria-pressed="true"]::after {
    position: absolute;
    bottom: 1px;
    left: calc(50% - 8px);
    width: 16px;
    height: 2px;
    border-radius: var(--radius-full);
    background: var(--ep-accent);
    content: "";
  }
  .searchRecommendationRow { --search-card-width: 116px; }
  @supports (width: calc(round(down, (100cqw + 20px) / 136px, 1) * 1px)) {
    .searchRecommendationRow {
      --search-row-count: max(1, round(down, calc((100cqw + 20px) / 136px), 1));
      --search-rail-card-width: calc((100% - (var(--search-row-count) - 1) * 20px) / var(--search-row-count));
    }
  }
  .searchRecommendationRow .n-library-card {
    flex: 0 0 var(--search-rail-card-width, var(--search-card-width));
    width: var(--search-rail-card-width, var(--search-card-width));
  }
  .searchRecommendationRow--grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(116px, 1fr));
    gap: 26px 20px;
  }
  .searchRecommendationRow--grid .n-library-card { width: 100%; }
  .searchRecommendationHeader p { color: var(--ep-ink-3); }
  .searchRecommendationHeader h3 { color: var(--ep-ink-1); }
  .searchInsightPanel { color: var(--ep-ink-1); }
  .searchTasteCard {
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    box-shadow: none;
  }
  .searchPanelTitle,
  .searchPanelLabel,
  .searchInsights p,
  .searchKnownToggle p { color: var(--ep-ink-2); }
  .searchTastePills { display: flex; flex-wrap: wrap; gap: 6px 12px; }
  .searchTastePills span {
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: transparent;
    color: var(--ep-ink-1);
  }
  .searchTastePills span.is-muted { color: var(--ep-ink-3); }
  .searchDiversityTrack { background: var(--ep-track); }
  .searchDiversityTrack span { background: var(--ep-accent); }
  .searchDiversityTrack i { background: var(--ep-ink-1); }
  .searchInsightsButton { color: var(--ep-accent); }

  .browseShell,
  .catalogShell,
  .catalogRoot,
  .splitContent { color: var(--ep-ink-1); }
  .catalogShell {
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .catalogRoot { background: transparent; border: 0; box-shadow: none; }
  .catalogSidebar { border-right: 1px solid var(--ep-line); background: transparent; }
  .browseFilterSection,
  .browseGenresSection {
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .discoverPanel {
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .discoverPanelHeader { border-bottom: 0; }
  .catalogCountBadge {
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
  }
  .browseCardTitle,
  .splitContentTitle { color: var(--ep-ink-1); }
  .browseFieldLabel,
  .browseFieldHint { color: var(--ep-ink-3); }
  .browseSelectRow,
  .browseToggleRow,
  .browseResetButton { color: var(--ep-ink-2); }
  .browseSelectRow { border: 0; }
  .browseSelectRow:hover,
  .browseToggleRow:hover { background: var(--ep-hover); }
  .browseSegment {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 0;
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .browseSegment button {
    min-height: 30px;
    padding: 0 var(--sp-2);
    border: 0;
    border-bottom: 1px solid transparent;
    background: transparent;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
  }
  .browseSegment button:hover:not(.is-active) { background: transparent; color: var(--ep-ink-1); }
  .browseSegment button.is-active {
    border-bottom: 1px solid var(--ep-accent);
    background: transparent;
    color: var(--ep-ink-1);
    box-shadow: none;
  }
  .browseSwitch { border-radius: var(--ep-radius-sm); background: var(--ep-track); }
  .browseToggleRow.is-active .browseSwitch { background: var(--ep-accent); }

  .genrePickerField { position: relative; }
  .genrePickerTrigger { width: 100%; }
  .genrePickerPopover {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    display: grid;
    gap: 12px;
    width: min(360px, calc(100vw - 32px));
    max-height: min(480px, 70vh);
    padding: 16px;
    overflow: hidden;
    border-radius: var(--ep-radius-layer);
    background: var(--ep-win-hair), var(--ep-win-stars), var(--ep-win-fill);
    box-shadow: var(--ep-win-shadow);
  }
  .genrePickerHeader { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .genrePickerHeader h3 { margin: 2px 0 0; color: var(--ep-ink-1); font-size: 15px; font-weight: 600; }
  .genrePickerModes { display: flex; gap: 18px; border-bottom: 1px solid var(--ep-line); }
  .genrePickerModes button { min-height: 30px; border-bottom: 1px solid transparent; color: var(--ep-ink-3); }
  .genrePickerModes button.active { border-bottom-color: var(--ep-accent); color: var(--ep-ink-1); }
  .genrePickerSearch { display: flex; align-items: center; gap: 8px; min-height: 32px; border-bottom: 1px solid var(--ep-line); color: var(--ep-ink-3); }
  .genrePickerSearch input { flex: 1; min-width: 0; color: var(--ep-ink-1); background: transparent; }
  .genrePickerSearch input::placeholder { color: var(--ep-ink-3); }
  .genrePickerList { min-height: 0; overflow-y: auto; }
  .genrePickerOption { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 32px; padding: 0 8px; border-bottom: 1px solid var(--ep-line); color: var(--ep-ink-2); text-align: left; }
  .genrePickerOption:hover { background: var(--ep-hover); color: var(--ep-ink-1); }
  .genrePickerOption.included { color: var(--ep-accent); }
  .genrePickerOption.excluded { color: var(--ep-danger); }
  .genrePickerState { min-width: 18px; text-align: center; }
  .genrePickerFooter { display: flex; align-items: center; justify-content: space-between; gap: 12px; }

  .n-library-card { border: 0; border-radius: var(--ep-radius-cover); background: transparent; box-shadow: none; padding: 0; }
  .n-library-card:hover { background: transparent; }
  .n-library-card__title { color: var(--ep-ink-1); }
  .n-library-card__author,
  .n-library-card__vol { color: var(--ep-ink-3); }

  @container (width < 1100px) {
    .searchCanvas { grid-template-columns: minmax(0, 1fr); }
    .searchInsightPanel { display: none; }
  }

  @media (max-width: 860px) {
    .catalogRoot { flex-direction: column; }
    .catalogSidebar {
      display: flex;
      flex: none;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      width: 100%;
      max-height: none;
      overflow: visible;
      padding: 0;
      border-right: 0;
      border-bottom: 1px solid var(--ep-line);
      padding-bottom: var(--sp-3);
      gap: 8px 12px;
    }
    .catalogSidebar .browseFilterSection {
      display: flex;
      flex: 1 1 100%;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      width: 100%;
      margin: 0;
      padding: 0;
      gap: 8px 12px;
    }
    .browseCardHeader { display: contents; }
    .browseCardTitle,
    .browseFieldLabel,
    .browseFieldHint { display: none; }
    .browseResetButton { order: 99; margin-left: auto; }
    .browseField { flex: 0 1 138px; min-width: 118px; flex-direction: row; align-items: center; gap: 8px; }
    .browseSegment { min-width: 150px; }
    .browseToggleRow { width: auto; flex: 0 1 140px; min-height: 32px; }
    .catalogSidebar .browseGenresSection { display: block; flex: 0 0 128px; margin: 0; }
    .browseSelectRow { min-height: 32px; border: 0; background: transparent; }
    .genrePickerPopover { position: fixed; top: auto; right: 16px; bottom: 16px; left: 16px; width: auto; max-height: min(68vh, 420px); }
  }



  /* Discover follows the mockup's single filter line above a full-width cover wall. */
  .catalogRoot { display: flex; flex-direction: column; overflow: visible; }
  .catalogShell { overflow: visible; }
  .dbar {
    position: relative;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
    margin: 26px -8px 0 0;
  }
  .dbar .browseSegment {
    display: inline-flex;
    align-items: center;
    gap: 18px;
    margin-right: auto;
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .dbar .browseSegment button {
    position: relative;
    min-height: 28px;
    padding: 0 0 6px;
    border: 0;
    border-radius: var(--radius-none, 0);
    background: transparent;
    color: var(--ep-ink-3);
    font-size: 12.5px;
    font-weight: 500;
  }
  .dbar .browseSegment button:hover:not(.is-active) {
    background: transparent;
    border-color: transparent;
    color: var(--ep-ink-1);
  }
  .dbar .browseSegment button.is-active {
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--ep-ink-1);
  }
  .dbar .browseSegment button.is-active::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 0;
    width: 16px;
    height: 2px;
    margin-left: -8px;
    border-radius: var(--radius-full);
    background: var(--ep-accent);
  }
  .discoverFilterGroup { display: flex; align-items: center; gap: 4px; }
  .discoverFilterField { position: relative; flex: none; }
  .fs {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 8px 0 10px;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: transparent;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }
  .fs:hover,
  .fs.open { background: var(--ep-hover); color: var(--ep-ink-1); }
  .fs:disabled { opacity: 0.6; }
  .fs b { color: var(--ep-ink-1); font-weight: 500; }
  .fs b.acc { color: var(--ep-accent); }
  .fs .material-symbols-outlined { color: var(--ep-ink-3); font-size: 16px; }
  .fs.open .material-symbols-outlined { color: var(--ep-ink-1); }
  .discoverFilterPopover {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    display: grid;
    gap: 10px;
    min-width: 220px;
    max-height: min(420px, 68vh);
    padding: 14px;
    overflow: hidden;
    border-radius: var(--ep-radius-layer);
    background: var(--ep-win-hair), var(--ep-win-stars), var(--ep-win-fill);
    box-shadow: var(--ep-win-shadow);
    color: var(--ep-ink-1);
  }
  .discoverFilterHeader { display: flex; align-items: center; gap: 10px; }
  .discoverFilterHeader strong { color: var(--ep-ink-1); font-size: 14px; font-weight: 600; }
  .discoverFilterHeader .ep-ib { margin-left: auto; }
  .discoverFilterOptions { min-height: 0; overflow-y: auto; }
  .discoverFilterOption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 32px;
    gap: 12px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: transparent;
    color: var(--ep-ink-2);
    text-align: left;
  }
  .discoverFilterOption:hover,
  .discoverFilterOption.is-selected { background: var(--ep-hover); color: var(--ep-ink-1); }
  .discoverFilterOption .ep-meta { color: var(--ep-ink-3); }
  .sourceFilterPopover { width: 280px; }
  .languageFilterPopover,
  .trackingFilterPopover { width: 220px; }
  .genrePickerPopover { width: 440px; padding: 18px 18px 14px; gap: 12px; }
  .genrePickerHeader { margin: 0; }
  .genrePickerModes { display: flex; gap: 18px; border-bottom: 1px solid var(--ep-line); }
  .genrePickerModes button { min-height: 30px; border-bottom: 1px solid transparent; color: var(--ep-ink-3); }
  .genrePickerModes button.active { border-bottom-color: var(--ep-accent); color: var(--ep-ink-1); }
  .genrePickerSearch { margin: 0 0 2px; }
  .genrePickerList {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0 12px;
    min-height: 30px;
    padding-left: 19px;
    overflow-y: auto;
  }
  .genrePickerOption { min-height: 30px; padding: 0 2px; border: 0; border-radius: var(--ep-radius-sm); }
  .genrePickerOption.included { color: var(--ep-accent); }
  .genrePickerOption.excluded { color: var(--ep-danger); }
  .genrePickerFooter { display: flex; align-items: center; gap: 10px; }
  .genrePickerFooter .ep-link { margin-left: auto; }
  .moreFilterPopover { width: 280px; }
  .moreFilterPopover .browseToggleRow { min-height: 34px; color: var(--ep-ink-1); font-size: 13px; font-weight: 400; }
  .moreFilterPopover .browseSwitch { flex: none; }
  .discoverResetButton { justify-self: end; min-height: 30px; padding: 0 8px; }
  .splitContent { display: flex; flex: 1; min-height: 0; flex-direction: column; }
  .discoverPanel { gap: 0; padding: 0 0 var(--sp-4); }
  .discoverCountLine {
    position: relative;
    margin-top: 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 18px;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 18px;
  }
  .discoverCountSpinner { color: var(--ep-ink-3); }
  .discoverSrOnly {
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
  .discoverPanel .tagGrid {
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    gap: 28px 22px;
    margin-top: 16px;
    padding: 0;
    overflow-y: auto;
    scrollbar-width: none;
    align-content: start;
  }
  .discoverPanel .tagGrid::-webkit-scrollbar { display: none; }
  .discoverPanel .n-library-card {
    width: 100%;
    min-width: 0;
    padding: 0;
    background: transparent;
    box-shadow: none;
    transition: transform var(--t-fast), box-shadow var(--t-fast);
  }
  .discoverPanel .n-library-card:hover .n-library-card__cover {
    box-shadow: var(--ep-shadow-cover);
  }
  .discoverPanel .n-library-card__cover {
    position: relative;
    width: 100%;
    aspect-ratio: 2 / 3;
    overflow: hidden;
    border: 0;
    border-radius: var(--ep-radius-cover);
    box-shadow: var(--ep-shadow-cover);
  }
  .discoverPanel .n-library-card__cover::after {
    --discover-cover-specular-shadow: inset 0 0 0 1px var(--ep-line);
    position: absolute;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    inset: 0;
    border-radius: inherit;
    box-shadow: var(--discover-cover-specular-shadow);
    content: "";
    pointer-events: none;
  }
  .discoverPanel .n-library-card__info { display: grid; gap: 2px; margin-top: 9px; }
  .discoverPanel .n-library-card__title {
    min-height: 0;
    overflow: hidden;
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .discoverPanel .n-library-card__meta { min-width: 0; }
  .discoverCaption {
    display: block;
    overflow: hidden;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .discoverCaption.is-library { color: var(--ep-accent); }
  .discoverScoreBand {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 30px;
    padding: 6px 8px;
    background: var(--ep-win-frost);
    color: var(--ep-ink-1);
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .discoverTrackerMark {
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border-radius: var(--ep-radius-control-thumb);
    background: var(--ep-accent);
    color: var(--ep-on-accent);
    font-size: 9px;
    font-weight: 700;
  }
  @media (max-width: 1000px) {
    .fs > b,
    .fs > .material-symbols-outlined { display: none; }
  }
  @media (max-width: 860px) {
    .dbar { flex-wrap: wrap; }
    .dbar .browseSegment { margin-right: auto; }
    .discoverFilterGroup { flex-wrap: wrap; }
    .genrePickerPopover { position: fixed; top: auto; right: 16px; bottom: 16px; left: 16px; width: auto; max-height: min(68vh, 420px); }
  }

</style>

<script module lang="ts">
  function focusOnMount(node: HTMLElement) { node.focus(); }
</script>
