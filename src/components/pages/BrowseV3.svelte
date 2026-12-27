<script lang="ts">
  import { appliedAppLanguage, translate } from "../../lib/i18n/runtime";
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { SvelteMap } from "svelte/reactivity";
  import { afterPaint, enterView, playRouteArrival, popIn, popOut, prefersReducedMotion } from "../../lib/motion/motion";
  import { ArrowClockwise, Books, CaretDown, CaretLeft, CaretRight, Check, Funnel, FunnelSimple, MagnifyingGlass, Plus, PuzzlePiece, Sparkle, Star, Target, WarningCircle, X } from "phosphor-svelte";
  import { gql, LIBRARY_GQL_TIMEOUT_MS } from "../../lib/client";
  import { resumeLibraryAniListLookup } from "../../lib/recommendations/anilistLibraryLookup";
  import { libraryLookupsWaitForSync, requestLibraryAnalysis } from "../../lib/recommendations/libraryLookupGate.svelte";
  import { hasTasteSignal, preferenceWeight } from "../../lib/recommendations/tasteProfile";
  import type { RecommendationContentType } from "../../lib/recommendations/types";
  import { shellPane } from "../../lib/shell/shellPane.svelte";
  import { railScroll } from "../../lib/railScroll";
  import { cachedLibraryTitleMatch, cachedLibraryTitleMatches } from "../../lib/recommendations/titleProviders";
  import { ANILIST_PRIORITY, requestAniList } from "../../lib/recommendations/anilistGate";
  import { _ } from "../../lib/i18n/runtime";
  import { currentAppLocale, formatAppList, formatRelativeTime, formatWorkStatus } from "../../lib/i18n/format";
  import { tasteTagLabel } from "../../lib/recommendations/genreLabels";
  import { isRecommendationMetadataTag, recommendationTagTokens } from "../../lib/recommendations/metadata";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { GET_SOURCES, GET_TRACKERS, SEARCH_TRACKER, GET_LIBRARY, GET_ALL_TRACKER_RECORDS, GET_CHAPTERS, UPDATE_MANGA } from "../../lib/queries";
  import { fetchSourceMangaSearchWithFallback } from "../../lib/manga/sourceSearch";
  import { fetchSourceFilters, searchSourceManga, type SourceFilter, type SourceFilterChange } from "../../lib/manga/runtime";
  import { setNavigationPresence, setSearchingPresence } from "../../lib/discord";
  import { cache, CACHE_GROUPS, CACHE_KEYS, DEFAULT_TTL_MS, getPageSet } from "../../lib/cache";
  import { loadLibrarySnapshot } from "../../lib/library/snapshot";
  import { filterBrowseLanguages, dedupeSources, dedupeMangaById, dedupeMangaByTitle, matchPreferredLanguage, normalizeTitle, preferredSourceLanguage, visibleManga, shouldHideSource } from "../../lib/util";
  import { store, updateSettings, setSearchPrefill, disengageSearch, setExtensionsPanelHint, addToast, setSearchTabHint, setSearchBrowseHint, setSearchSourcesPaneHint, setActiveNovelDetail, setActiveBookId, setActiveManga, openMangaDetail, openReader, setNavPage, setSettingsOpen, setRuntimeSettingsTab, showProgressToast, finishProgressToast, clearProgressToast } from "../../store/state.svelte";
  import type { Chapter, Manga, Source, Tracker, TrackRecord, TrackSearch } from "../../lib/types";
  import NocturneState from "../shared/NocturneState.svelte";
  import SetupStatusCard from "../shared/SetupStatusCard.svelte";
  import SourcesView from "./SourcesView.svelte";
  import BrowseQuickPreviewModal from "./BrowseQuickPreviewModal.svelte";
  import TasteInsightsModal from "./TasteInsightsModal.svelte";
  import Switch from "../ui/Switch.svelte";
  import SegmentTrack from "../ui/SegmentTrack.svelte";
  import LangFlag from "../ui/LangFlag.svelte";
  import { numberFormatter } from "../../lib/i18n/intlCache";
  import { languageFlagName } from "../../lib/i18n/languageFlags";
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
  import { readableErrorText } from "../../lib/i18n/networkErrorText";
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
    buildSearchTasteProfile,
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
  import { createLanding } from "../../lib/recommendations/landing";
  import hardcoverLogo from "../../assets/service-icons/hardcover.png";

  // Sources is a desktop page even though it shares the Browse keep-alive shell.
  // Keyword/Discover and content type controls retain their separate in-page behavior.
  let browseRoot = $state<HTMLDivElement>();
  let enteredBrowseView = "";
  let sourcePageMotion: Animation | null = null;
  $effect(() => {
    const sources = activeBrowseTab === "source";
    const view = (sources ? "source" : activeBrowseTab) + ":" + activeContentType;
    const previous = enteredBrowseView;
    if (presentation === "page" && store.frontPage !== "search") {
      enteredBrowseView = view;
      sourcePageMotion?.cancel();
      sourcePageMotion = null;
      return;
    }
    if (view === previous) return;
    enteredBrowseView = view;
    if (!previous) return;
    sourcePageMotion?.cancel();
    sourcePageMotion = null;
    void tick().then(() => {
      if (view !== enteredBrowseView) return;
      if (presentation === "page" && sources !== previous.startsWith("source:")) {
        sourcePageMotion = playRouteArrival(browseRoot?.querySelector(":scope > :is(.searchLanding, .kwPanel, .discoverPage, .browseShell--sources)"), { direction: sources ? 1 : -1 });
      } else {
        enterView(browseRoot, { y: 8 });
      }
    });
  });
  onDestroy(() => sourcePageMotion?.cancel());

  // Section copy lives in the catalogs; the ranking only decides which sections exist.
  // `short` names the section in the filter line above the rails ("Library profile"), as in browse.html.
  const RECOMMENDATION_SECTION_COPY: Record<string, { title: string; short: string; reason: string }> = {
    highConfidence: { title: "recommendations.sections.confidence.title", short: "recommendations.sections.confidence.short", reason: "recommendations.sections.confidence.reason" },
    becauseYouRatedHighly: { title: "recommendations.sections.profile.title", short: "recommendations.sections.profile.short", reason: "recommendations.sections.profile.reason" },
    trendingNearYourTaste: { title: "recommendations.sections.trending.title", short: "recommendations.sections.trending.short", reason: "recommendations.sections.trending.reason" },
    freshInYourSources: { title: "recommendations.sections.fresh.title", short: "recommendations.sections.fresh.short", reason: "recommendations.sections.fresh.reason" },
    outsideYourUsualReads: { title: "recommendations.sections.outside.title", short: "recommendations.sections.outside.short", reason: "recommendations.sections.outside.reason" },
  };
  function recommendationSectionTitle(section: { key: string; title: string }) {
    const open = searchOpenSectionCopy?.[section.key];
    if (open) return open.title;
    const copy = RECOMMENDATION_SECTION_COPY[section.key];
    return copy ? $_(copy.title) : section.title;
  }
  function recommendationSectionShort(section: { key: string; title: string }) {
    const open = searchOpenSectionCopy?.[section.key];
    if (open) return open.short;
    const copy = RECOMMENDATION_SECTION_COPY[section.key];
    return copy ? $_(copy.short) : section.title;
  }
  function recommendationSectionReason(section: { key: string; reason: string }) {
    const open = searchOpenSectionCopy?.[section.key];
    if (open) return open.reason;
    const copy = RECOMMENDATION_SECTION_COPY[section.key];
    return copy ? $_(copy.reason) : section.reason;
  }

  let { presentation = "page" }: { presentation?: "page" | "embedded" } = $props();

  type SearchTab  = "keyword" | "browse" | "source";
  type BrowseTab  = "featured" | "tag";
  type TagMode    = "AND" | "OR";
  type CatalogFeed = "popular" | "latest";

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
    idMal?: number | null;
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

  function catalogFeedLabel(feed: CatalogFeed) {
    return feed === "latest" ? $_("ui_latest") : $_("ui_popular");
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
  // The genres offered while the library is empty (browse-nolibrary.html), as taste tokens.
  const SEARCH_SEED_GENRES = ["mystery", "fantasy", "romance", "action", "horror", "slice of life", "sci fi", "historical", "comedy", "sports", "drama", "isekai"];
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

    const preferredLower = preferredLang.toLowerCase();
    const preferredBase = preferredLower.split(/[-_]/)[0];
    const preferredLanguageRank = (source: BrowseSourceEntry) => {
      if (src_selectedLang !== "all") return source.lang === src_selectedLang ? 0 : 1;
      const lang = source.lang.toLowerCase();
      if (lang === preferredLower) return 0;
      if (preferredBase && lang.split(/[-_]/)[0] === preferredBase) return 1;
      if (lang === "en") return 2;
      if (lang === "pt" || lang === "pt-br") return 3;
      return 4;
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
  let searchBootDelayOver = $state(false);
  const SEARCH_RECOMMENDATIONS_BOOT_DELAY_MS = 450;
  // Many sources and trackers answer within moments of each other; ranking for each one held the screen.
  const feedsLandTogether = createLanding(50);
  let searchQuery = $state("");
  let browseSearchInput: HTMLInputElement | null = $state(null);
  // Search searches every source; Sources filters its extension list by kind. Discover has no local search.
  const browseHeaderSearchPlaceholder = $derived(
    activeBrowseTab === "keyword"
      ? $_("browse.search.allSources")
      : activeBrowseTab === "source"
        ? activeContentType === "novels" ? $_("sources.search.bookSources") : $_("sources.search.comicSources")
        : "",
  );
  let selectedSource = $state("");
  let discoverSelectedSource = $state("");
  let discoverSelectedTracker = $state<number | null>(null);
  let genreMode = $state<TagMode>("AND");
  let selectedGenres = $state<string[]>([]);
  const preferredLang = $derived(
    preferredSourceLanguage(store.settings?.preferredExtensionLang, appliedAppLanguage()),
  );
  let catalogFeed: CatalogFeed = $state("popular");
  const includeNsfwSources = $derived(store.settings.showNsfw);
  let includeInLibrary = $state(true);
  /** browse-discover-v2.html: the bar's Source menu, and its Filters window with Language and Genres opening inside it. */
  let discoverSourceMenuOpen = $state(false);
  let discoverFiltersOpen = $state(false);
  let discoverFiltersView = $state<"main" | "lang" | "genres">("main");
  let discoverGroupBySource = $state(false);
  let discoverShowScores = $state(true);
  let discoverScroller: HTMLElement | null = $state(null);
  let consumedGenreHint = $state("");
  let setupState: SetupState | null = $state(null);
  let setupLoading = $state(true);
  let discoverLoading = $state(false);
  let discoverLoadedKey = $state("");
  let discoverMangaResults = $state.raw<Manga[]>([]);
  let discoverNovelResults = $state.raw<NovelSourceSearchResult[]>([]);
  let discoverError = $state("");
  let discoverAbortCtrl: AbortController | null = null;
  let discoverHasNextPage = $state(false);
  let discoverLoadingMore = $state(false);

  /*
   * Discover's feed (browse-discover-v2.html): every source is asked at once and the page shows what answered within
   * the first wave, the sources taking turns by their own rank. A work two sources carry stays one tile that names
   * both; a source that answers late joins after what is on screen. The end of the page asks for more.
   */
  type DiscoverSourceStatus = "loading" | "ready" | "failed";
  type DiscoverWork = Manga | NovelSourceSearchResult;
  interface DiscoverRun {
    entry: BrowseSourceEntry;
    status: DiscoverSourceStatus;
    error: unknown;
    /** Works fetched but not on the page yet, in the source's own order. */
    queue: DiscoverWork[];
    page: number;
    hasNext: boolean;
    fetching: boolean;
    /** How deep into its ranking the page has shown this source. */
    taken: number;
    /** Every work the source sent, so a page that repeats an earlier one ends it. */
    seen: Set<string>;
  }
  const DISCOVER_BATCH = 48;
  const DISCOVER_FEED_CAP = 480;
  const DISCOVER_FIRST_WAVE_MS = 1800;
  const DISCOVER_GROUP_ROW = 16;
  const DISCOVER_QUEUE_LOW = 12;
  const DISCOVER_MORE_WAIT_MS = 4000;
  const DISCOVER_NOTICE_ID = "discover-sources";
  const DISCOVER_MAX_PAGES = 40;
  let discoverRuns: DiscoverRun[] = [];
  let discoverSourceStates = $state.raw<Record<string, DiscoverSourceStatus>>({});
  /** Tile key -> the sources carrying the work, in the order they showed it. */
  let discoverWorkSources = $state.raw(new Map<string, string[]>());
  /** Lookup key (id, linked id, normalized title, novel path) -> tile key. */
  let discoverWorkIndex = new Map<string, string>();
  let discoverFetchingIds = $state.raw<string[]>([]);
  let discoverGroupManga = $state.raw<Record<string, Manga[]>>({});
  let discoverGroupNovels = $state.raw<Record<string, NovelSourceSearchResult[]>>({});
  let discoverWaveTimer: ReturnType<typeof setTimeout> | null = null;
  let discoverWaveElapsed = false;
  let discoverFirstWaveShown = false;
  /** The sort the running feed asked for; later pages keep it. */
  let discoverRunSort: CatalogFeed = "popular";

  // Lists read here are only ever replaced whole, so they stay plain: a deep proxy would make every
  // read of a large library pay for reactivity nothing uses.
  let installedMangaSources: Source[] = $state.raw([]);
  const allSources = $derived(filterBrowseLanguages(installedMangaSources, store.settings.contentSourceLanguages));
  let allNovelSources: InstalledNovelSourceDescriptor[] = $state.raw([]);
  let allTrackers: BrowseTrackerEntry[] = $state.raw([]);
  let loadingSources         = $state(false);
  let sourcesRefreshCompleted = $state(false);
  let loadingTrackers        = $state(false);
  let trackerCatalogResults = $state.raw<TrackSearch[]>([]);
  let trackerCatalogLoading = $state(false);
  let trackerCatalogLoadingMore = $state(false);
  let trackerCatalogPage = $state(1);
  let trackerCatalogLoadedKey = $state("");
  let trackerCatalogError = $state("");
  let searchTrackerScoreResults = $state.raw<TrackSearch[]>([]);
  let searchTrackerTrendingResults = $state.raw<TrackSearch[]>([]);
  let searchTrackerTrendingLoading = $state(false);
  let searchTrackerTrendingKey = $state("");
  let searchTrackerExploreResults = $state.raw<TrackSearch[]>([]);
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
  let searchTrackerTasteResults = $state.raw<TrackSearch[]>([]);
  let searchTrackerTasteKey = $state("");
  const searchTrackerTasteCache = new Map<string, TrackSearch[]>();
  let searchTrackerTasteAbortCtrl: AbortController | null = null;
  const searchTrackerTasteRetries = new Map<string, number>();
  let searchTrackerTrendingPage = $state(2);
  let searchTrackerScoreLoading = $state(false);
  let searchTrackerScoreKey = $state("");
  let searchTrackerScoreAbortCtrl: AbortController | null = null;
  let pendingPrefill         = $state("");
  let novelLibraryState = $state.raw(safePeekNovelLibraryState());
  let searchLibraryManga: Manga[] = $state.raw([]);
  let searchProfileLibraryFetched = $state(false);
  let searchTrackRecordsByMangaId: Map<number, TrackRecord[]> = $state(new Map());
  let searchTrackRecords: TrackRecord[] = $state.raw([]);
  // libraryMangaId: set when the tracked work is in the library, which already seeds the profile.
  let searchTrackerSeedItems: Array<TasteProfileSeedItem & { libraryMangaId?: number }> = $state.raw([]);
  let searchTrackRecordsLoading = $state(false);
  // Country-of-origin format per tracker entry ("trackerId:remoteId"), from AniList.
  let searchComicOrigins: Map<string, ComicContentType> = $state(new Map());
  let searchTrackRecordsLoaded = $state(false);
  // The feeds are asked for once the sources, trackers and records they build on are here, or after the
  // boot delay when one of those is slow.
  const searchRecommendationsReady = $derived(
    searchBootDelayOver || (searchTrackRecordsLoaded && !loadingSources && !loadingTrackers),
  );
  // AniList genres, titles and country per AniList tracker entry ("trackerId:remoteId").
  let searchAniListProfiles: Map<string, AniListMediaProfile> = $state(new Map());
  // Library works with no AniList entry, matched to AniList by title (manga id -> profile).
  let searchAniListTitleMatches: Map<number, AniListMediaProfile> = $state(new Map());
  let searchTitleMatchLoadedKey = "";
  let searchTrackerRecordCandidates: RecommendationCandidate[] = $state.raw([]);
  let searchSourceSeedResults: Manga[] = $state.raw([]);
  let searchFreshSourceSeedResults: Manga[] = $state.raw([]);
  // Works an extension listed under one of the reader's genres, and those genres per manga id.
  let searchGenreSourceResults: Manga[] = $state.raw([]);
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
  let searchTrackerSourceLinks: TrackSearch[] = $state.raw([]);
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
  let searchNovelGenreSourceResults: NovelSourceSearchResult[] = $state.raw([]);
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
  let searchNovelSourceSeedResults: NovelSourceSearchResult[] = $state.raw([]);
  let searchHardcoverRecords: HardcoverNovelTrackRecord[] = $state.raw([]);
  let searchHardcoverDiscoveryResults: RecommendationCandidate[] = $state.raw([]);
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
  let searchKitsuNovelDiscoveryResults: RecommendationCandidate[] = $state.raw([]);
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
    selectBrowseTab("source");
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
    resetKeywordTrackerBands();
    resetDiscoverRuns();
    resetDiscoverTrackerBands();
    clearProgressToast(DISCOVER_NOTICE_ID);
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
      installedMangaSources = [];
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
    discoverAbortCtrl?.abort();
    discoverAbortCtrl = null;
    resetDiscoverRuns();
    resetDiscoverTrackerBands();
    clearProgressToast(DISCOVER_NOTICE_ID);
    discoverMangaResults = [];
    discoverNovelResults = [];
    discoverLoadedKey = "";
    discoverError = "";
    discoverHasNextPage = false;
    discoverLoading = false;
    discoverLoadingMore = false;
    closeDiscoverMenus();
    // Genres are a manga filter; books start without them.
    if (activeContentType === "novels") clearDiscoverGenres();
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

  // The Search field refines in the canvas (DESIGN.md › Browse): it never engages the app-wide search, so focusing it
  // dims nothing and typing opens no palette. The palette, while open over Browse, still hands its query to the field.
  $effect(() => {
    const next = store.searchQuery;
    if (!store.searchOpen || store.searchContext !== "browse") return;
    untrack(() => {
      if (searchQuery !== next) handleTopbarSearchInput(next);
    });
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
      if (!tag_hasActiveTags && !discoverFocusedTracker && !discoverGroupedView && discoverHasNextPage && !discoverLoadingMore && !discoverLoading) {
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
      const tab: SearchTab = store.searchTabHint === "sources" ? "source" : store.searchTabHint;
      setSearchTabHint(null);
      // Sources and Browse share the title line's field, but not what is typed in it.
      if (tab !== activeBrowseTab) untrack(() => selectBrowseTab(tab));
    }
    // The sidebar marks Browse or Sources from this, however the tab was opened (click, shortcut, link).
    if (presentation === "page") store.searchSection = activeBrowseTab === "source" ? "sources" : "browse";
    if (store.searchBrowseHint) {
      browseTab = store.searchBrowseHint === "tags" ? "tag" : "featured";
      catalogFeed = "popular";
      if (store.searchBrowseHint === "tags") openDiscoverFilters("genres");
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
    catalogFeed = "popular";
    openDiscoverFilters("genres");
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
        installedMangaSources = mangaSources.value.sources.nodes.filter((src: Source) => src.id !== "0");
      } else {
        if (!isSuwayomiSchemaInitializingError(mangaSources.reason)) {
          console.warn("Could not refresh manga sources for Browse.", mangaSources.reason);
        }
        installedMangaSources = [];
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
        && installedMangaSources.length === 0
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
    // The saved copy stands in while the server is asked. When the library is already in memory it
    // would only make every recommendation be worked out twice.
    if (!cache.settled(CACHE_KEYS.LIBRARY)) searchLibraryManga = snapshot;

    try {
      const nodes = await cache.get(
        CACHE_KEYS.LIBRARY,
        () => gql<{ mangas?: { nodes?: Manga[] } }>(
          GET_LIBRARY,
          undefined,
          undefined,
          LIBRARY_GQL_TIMEOUT_MS,
        ).then((data) => data.mangas?.nodes ?? []),
        DEFAULT_TTL_MS,
        CACHE_GROUPS.LIBRARY,
      );
      const previousChapterCountById = new Map(snapshot.map((manga) => [manga.id, manga.chapterCount]));
      // Unchanged data keeps the list everyone already holds, so nothing is recomputed for it.
      searchLibraryManga = store.setLibraryMangaSnapshot(nodes.map((manga) => ({
        ...manga,
        chapterCount: manga.chapters?.totalCount ?? manga.chapterCount ?? previousChapterCountById.get(manga.id) ?? 0,
      })));
    } catch (error) {
      if (!isSuwayomiSchemaInitializingError(error)) console.error(error);
      searchLibraryManga = snapshot;
    } finally {
      searchProfileLibraryFetched = true;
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

  let kw_query        = $state("");
  let kw_submitted    = $state("");
  let kw_results:     SourceResult[] = $state.raw([]);
  let kw_novelResults: NovelSourceResult[] = $state.raw([]);
  let kw_selectedLangs: Set<string>  = $state(new Set());
  let kw_abortCtrl:   AbortController | null  = null;
  // browse-search.html: the source filter line narrows the results to one source (its full grid).
  let kw_sourceFilter: string | null = $state(null);
  let kw_addingId:     number | null = $state(null);

  $effect(() => {
    if (allSources.length) {
      const matched = matchPreferredLanguage(availableLangs, preferredLang);
      kw_selectedLangs = matched
        ? new Set([matched])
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

  /** Why no installed source can be browsed: the catalogue is not empty, a filter hides it or nothing is installed. */
  const sourceGap = $derived.by<"adult" | "language" | "novels" | null>(() => {
    if (loadingSources) return null;
    if (activeContentType === "novels") return allNovelSources.some((source) => source.enabled) ? null : "novels";
    if (installedMangaSources.length === 0) return null;
    if (allSources.length === 0) return "language";
    return allSources.every((source) => shouldHideSource(source, store.settings)) && allSources.some((source) => source.isNsfw) && !store.settings.showNsfw
      ? "adult"
      : null;
  });

  function kwGetVisibleSources(): Source[] {
    let filtered = allSources;
    if (kw_selectedLangs.size > 0)
      filtered = filtered.filter((s) => kw_selectedLangs.has(s.lang));
    return filtered.filter((s) => !shouldHideSource(s, store.settings));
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
    kw_sourceFilter = null;
    kw_novelResults = [];
    resetKeywordTrackerBands();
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
          mangas.filter(visibleManga(store.settings)),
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
    kw_sourceFilter = null;
    kw_results = [];
    resetKeywordTrackerBands();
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

  /** Columns of the result rail at rest; a source with more shows "See all". */
  const KW_ROW_COLUMNS = 7;

  interface KeywordGroupSummary {
    key: string;
    name: string;
    count: number;
    loading: boolean;
    error: string | null;
  }

  const kw_groups = $derived.by<KeywordGroupSummary[]>(() =>
    activeContentType === "novels"
      ? kw_novelResults.map(({ source, novels, loading, error }) => ({
        key: source.pluginId,
        name: source.name,
        count: novels.length,
        loading,
        error,
      }))
      : kw_results.map(({ source, mangas, loading, error }) => ({
        key: source.id,
        name: source.displayName,
        count: mangas.filter(shouldShowCatalogManga).length,
        loading,
        error,
      })),
  );
  const kw_scopeGroups = $derived(kw_groups.filter((group) => !kw_sourceFilter || group.key === kw_sourceFilter));
  const kw_scopeCount = $derived(kw_scopeGroups.reduce((sum, group) => sum + group.count, 0));
  const kw_scopeDone = $derived(kw_scopeGroups.length > 0 && kw_scopeGroups.every((group) => !group.loading));
  const kw_pendingNames = $derived(kw_scopeGroups.filter((group) => group.loading).map((group) => group.name));
  const kw_pendingProgress = $derived(
    kw_scopeGroups.length > 0 ? (kw_scopeGroups.length - kw_pendingNames.length) / kw_scopeGroups.length : 0,
  );

  function kwShowsGroup(key: string, loading: boolean, count: number, error: string | null) {
    if (kw_sourceFilter && kw_sourceFilter !== key) return false;
    // Say it once: a source with no results is only its 0 in the filter line.
    return !loading && (count > 0 || !!error);
  }

  function selectKeywordSource(key: string | null) {
    kw_sourceFilter = key === null || kw_sourceFilter === key ? null : key;
  }

  interface TrackerBandInfo {
    tracker: string;
    score: string;
    /** Other trackers that know the title: dimmed tiles behind the scoring mark, "also on", no score. */
    also?: string[];
  }

  /** AniList titles that AniList links to a MyAnimeList entry, by AniList id. */
  const aniListMalIds = new Set<string>();

  function trackerBandName(key: string | null | undefined) {
    const value = (key ?? "").toLowerCase();
    if (value.includes("mal") || value.includes("myanimelist")) return "myanimelist";
    if (value.includes("ani") || value.includes("anilist")) return "anilist";
    if (value.includes("kitsu")) return "kitsu";
    if (value.includes("bangumi")) return "bangumi";
    if (value.includes("mangaupdates")) return "mangaupdates";
    if (value.includes("hardcover")) return "hardcover";
    return "tracker";
  }

  const TRACKER_BAND_NAMES: Record<string, string> = {
    anilist: "AniList",
    myanimelist: "MyAnimeList",
    kitsu: "Kitsu",
    mangaupdates: "MangaUpdates",
    bangumi: "Bangumi",
    hardcover: "Hardcover",
  };

  /** "AniList 86% · Also on MyAnimeList", the band's tooltip. */
  function trackerBandTitle(info: TrackerBandInfo) {
    const name = (tracker: string) => TRACKER_BAND_NAMES[tracker] ?? tracker;
    const head = TRACKER_BAND_NAMES[info.tracker] ? `${name(info.tracker)} ${info.score}` : info.score;
    if (!info.also?.length) return head;
    return `${head} · ${$_("browse_trackerBand_alsoOn", { trackers: info.also.map(name).join(", ") })}`;
  }

  /** browse-search.html band(): up to two other trackers, in tracker order, never the scoring one. */
  function trackerBandAlso(primary: string, names: string[]) {
    return [...new Set(names)].filter((name) => name !== primary && name !== "tracker").slice(0, 2);
  }

  /** Tracker score bands for keyword manga results, keyed by title; filled in the background. */
  let kw_trackerBands = $state.raw(new Map<string, TrackerBandInfo>());
  const kw_trackerBandRequested = new Set<string>();
  let kw_trackerBandQueue: string[] = [];
  let kw_trackerBandSignal: AbortSignal | null = null;

  /** Titles worth a score: the start of each source's row, or a whole source after "See all". */
  const kw_trackerBandTitles = $derived.by(() => {
    if (activeContentType !== "manga") return [];
    const titles: string[] = [];
    for (const { source, mangas, loading } of kw_results) {
      if (loading || (kw_sourceFilter && kw_sourceFilter !== source.id)) continue;
      const limit = kw_sourceFilter ? TRACKER_SCORE_ENRICHMENT_LIMIT : KW_ROW_COLUMNS * 2;
      for (const manga of mangas.filter(shouldShowCatalogManga).slice(0, limit)) titles.push(manga.title);
    }
    return dedupeScoreTitles(titles);
  });

  $effect(() => {
    const titles = kw_trackerBandTitles;
    const trackers = usableSearchTrackers();
    untrack(() => queueKeywordTrackerBands(titles, trackers));
  });

  function resetKeywordTrackerBands() {
    kw_trackerBandQueue = [];
    kw_trackerBandRequested.clear();
    kw_trackerBandSignal = null;
    if (kw_trackerBands.size > 0) kw_trackerBands = new Map();
  }

  function queueKeywordTrackerBands(titles: string[], trackers: BrowseTrackerEntry[]) {
    const signal = kw_abortCtrl?.signal;
    if (!signal || signal.aborted || trackers.length === 0) return;
    for (const title of titles) {
      const key = recommendationTitleKey(title, "manga");
      if (kw_trackerBandRequested.has(key)) continue;
      kw_trackerBandRequested.add(key);
      kw_trackerBandQueue.push(title);
    }
    // One lookup at a time per search, so sources that answer together do not burst the tracker API.
    if (kw_trackerBandQueue.length === 0 || kw_trackerBandSignal === signal) return;
    kw_trackerBandSignal = signal;
    void drainKeywordTrackerBands(trackers, signal);
  }

  async function drainKeywordTrackerBands(trackers: BrowseTrackerEntry[], signal: AbortSignal) {
    try {
      while (!signal.aborted && kw_trackerBandQueue.length > 0) {
        const titles = kw_trackerBandQueue.splice(0, TRACKER_SCORE_BATCH_SIZE);
        const matches = await fetchTrackerBandMatches(titles, trackers, signal);
        if (!matches) return;
        kw_trackerBands = mergeTrackerBands(kw_trackerBands, matches, trackers);
      }
    } catch {
      // The band is only shown when a tracker matched; a failed lookup leaves the cover bare.
    } finally {
      if (kw_trackerBandSignal === signal) kw_trackerBandSignal = null;
    }
  }

  /** One batch of tracker lookups, grouped by title key; null once the lookup is cancelled. */
  async function fetchTrackerBandMatches(titles: string[], trackers: BrowseTrackerEntry[], signal: AbortSignal) {
    const results: TrackSearch[] = [];
    for (const tracker of trackers) {
      if (signal.aborted) return null;
      if (trackerProviderKind(tracker) === "anilist") {
        results.push(...await fetchAniListTrackerScoresByTitles(tracker, titles, signal));
        continue;
      }
      const covered = new Set(results.map((result) => recommendationTitleKey(result.title, "manga")));
      const fallbackTitles = titles
        .filter((title) => !covered.has(recommendationTitleKey(title, "manga")))
        .slice(0, TRACKER_SCORE_MAL_FALLBACK_LIMIT);
      for (const title of fallbackTitles) {
        if (signal.aborted) return null;
        results.push(...await fetchTrackerScoreByTitle(tracker, title, signal));
      }
    }
    if (signal.aborted) return null;
    const matches = new Map<string, TrackSearch[]>();
    for (const result of results) {
      const key = recommendationTitleKey(result.title, "manga");
      matches.set(key, [...(matches.get(key) ?? []), result]);
    }
    return matches;
  }

  // The first tracker in tracker order wins, as on the Browse landing; a title keeps the band it already has.
  function mergeTrackerBands(current: Map<string, TrackerBandInfo>, matches: Map<string, TrackSearch[]>, trackers: BrowseTrackerEntry[]) {
    const next = new Map(current);
    for (const [key, found] of matches) {
      const band = next.has(key) ? null : trackerBandFromMatches(found, trackers);
      if (band) next.set(key, band);
    }
    return next;
  }

  /** Tracker score bands for Discover's comic tiles, keyed by title; "Scores on covers" off asks for none. */
  let discover_trackerBands = $state.raw(new Map<string, TrackerBandInfo>());
  const discover_trackerBandRequested = new Set<string>();
  let discover_trackerBandQueue: string[] = [];
  let discover_trackerBandCtrl: AbortController | null = null;

  const discover_trackerBandTitles = $derived.by(() => {
    if (activeBrowseTab !== "browse" || activeContentType !== "manga" || !discoverShowScores || discoverFocusedTracker) return [];
    const titles: string[] = [];
    if (tag_hasActiveTags) {
      for (const manga of tag_mergedResults) titles.push(manga.title);
    } else if (discoverGroupedView) {
      for (const row of Object.values(discoverGroupManga)) for (const manga of row) titles.push(manga.title);
    } else {
      for (const manga of discoverMangaResults) titles.push(manga.title);
    }
    return dedupeScoreTitles(titles);
  });

  $effect(() => {
    const titles = discover_trackerBandTitles;
    const trackers = usableSearchTrackers();
    untrack(() => queueDiscoverTrackerBands(titles, trackers));
  });

  function resetDiscoverTrackerBands() {
    discover_trackerBandCtrl?.abort();
    discover_trackerBandCtrl = null;
    discover_trackerBandQueue = [];
    discover_trackerBandRequested.clear();
    if (discover_trackerBands.size > 0) discover_trackerBands = new Map();
  }

  function queueDiscoverTrackerBands(titles: string[], trackers: BrowseTrackerEntry[]) {
    if (trackers.length === 0) return;
    for (const title of titles) {
      const key = recommendationTitleKey(title, "manga");
      if (discover_trackerBandRequested.has(key)) continue;
      discover_trackerBandRequested.add(key);
      discover_trackerBandQueue.push(title);
    }
    // One lookup at a time, in the order the tiles came in, so a long feed does not burst the tracker API.
    if (discover_trackerBandQueue.length === 0 || discover_trackerBandCtrl) return;
    const ctrl = new AbortController();
    discover_trackerBandCtrl = ctrl;
    void drainDiscoverTrackerBands(trackers, ctrl);
  }

  async function drainDiscoverTrackerBands(trackers: BrowseTrackerEntry[], ctrl: AbortController) {
    try {
      while (!ctrl.signal.aborted && discover_trackerBandQueue.length > 0) {
        const titles = discover_trackerBandQueue.splice(0, TRACKER_SCORE_BATCH_SIZE);
        const matches = await fetchTrackerBandMatches(titles, trackers, ctrl.signal);
        if (!matches) return;
        discover_trackerBands = mergeTrackerBands(discover_trackerBands, matches, trackers);
      }
    } catch {
      // As in Search: a failed lookup leaves the cover bare.
    } finally {
      if (discover_trackerBandCtrl === ctrl) discover_trackerBandCtrl = null;
    }
  }

  function trackerBandFromMatches(found: TrackSearch[], trackers: BrowseTrackerEntry[]): TrackerBandInfo | null {
    const band = found.map((result) => trackerBandFromTrackSearch(result, trackers)).find((entry) => entry !== null);
    if (!band) return null;
    const kindOf = (result: TrackSearch) => {
      const tracker = trackers.find((entry) => entry.id === result.trackerId);
      return tracker ? trackerProviderKind(tracker) : "generic";
    };
    const known = new Set(found.map((result) => trackerBandName(kindOf(result))));
    // AniList links its titles to MyAnimeList, so a MyAnimeList user sees it without a second lookup.
    if (found.some((result) => kindOf(result) === "anilist" && aniListMalIds.has(result.remoteId))) known.add("myanimelist");
    const order = trackers.map((tracker) => trackerBandName(trackerProviderKind(tracker)));
    return { ...band, also: trackerBandAlso(band.tracker, order.filter((name) => known.has(name))) };
  }

  function trackerBandFromTrackSearch(result: TrackSearch, trackers: BrowseTrackerEntry[]): TrackerBandInfo | null {
    if (result.score == null || !(result.score > 0) || !result.scoreMax) return null;
    const tracker = trackers.find((entry) => entry.id === result.trackerId);
    const kind = tracker ? trackerProviderKind(tracker) : "generic";
    const value = Math.min(1, result.score / result.scoreMax);
    // browse-search.html: each tracker's own scale, AniList as a percentage and MyAnimeList out of 10.
    return {
      tracker: kind === "mal" ? "myanimelist" : kind === "anilist" ? "anilist" : "tracker",
      score: kind === "anilist" ? `${Math.round(value * 100)}%` : (value * 10).toFixed(2),
    };
  }

  /** Splits a title around the first case-insensitive match of the query, for the accent highlight. */
  function kwTitleMatch(title: string) {
    const query = kw_submitted.trim();
    if (!query) return null;
    const index = title.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
    if (index < 0) return null;
    return {
      before: title.slice(0, index),
      hit: title.slice(index, index + query.length),
      after: title.slice(index + query.length),
    };
  }

  function kwMangaCaption(manga: Manga) {
    if (manga.status) return formatWorkStatus(manga.status);
    return manga.chapterCount ? $_("browse_chapterShort", { count: manga.chapterCount }) : "";
  }

  async function addKeywordMangaToLibrary(manga: Manga) {
    if (kw_addingId !== null || manga.inLibrary) return;
    kw_addingId = manga.id;
    try {
      await gql(UPDATE_MANGA, { id: manga.id, inLibrary: true });
      cache.clear(CACHE_KEYS.LIBRARY);
      patchResultInLibrary(manga.id, true);
      addToast({ kind: "success", title: translate("ui_addedToLibrary") });
    } catch (error) {
      addToast({
        kind: "info",
        title: translate("outcomes_failed"),
        body: error instanceof Error ? error.message : String(error),
      });
    } finally {
      kw_addingId = null;
    }
  }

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
    const gridColumns = currentRow.hasAttribute("data-keyword-expanded")
      ? getComputedStyle(currentRow).gridTemplateColumns.split(" ").filter(Boolean).length
      : 0;
    if (gridColumns > 1 && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      targetIndex = event.key === "ArrowUp" ? itemIndex - gridColumns : itemIndex + gridColumns;
      if (targetIndex < 0 || targetIndex >= currentItems.length) return;
    } else {
      if (event.key === "ArrowUp") targetRow = rows[Math.max(0, rowIndex - 1)] ?? currentRow;
      if (event.key === "ArrowDown") targetRow = rows[Math.min(rows.length - 1, rowIndex + 1)] ?? currentRow;
    }

    const targetItems = [...targetRow.querySelectorAll<HTMLButtonElement>(".n-library-card:not(:disabled)")];
    const target = targetItems[Math.min(Math.max(targetIndex, 0), targetItems.length - 1)];
    if (!target || target === current) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    if (gridColumns > 1) target.scrollIntoView?.({ block: "nearest" });
    else keepKeywordCardVisible(targetRow, target);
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

  let tag_localResults:     Manga[]  = $state.raw([]);
  let tag_totalCount                 = $state(0);
  let tag_loadingLocal               = $state(false);
  let tag_loadingMoreLocal           = $state(false);
  let tag_localOffset                = $state(0);
  let tag_localHasNext               = $state(false);
  let tag_abortLocal:       AbortController | null = null;

  let tag_searchSources              = $state(false);
  let tag_sourceResults:    Manga[]  = $state.raw([]);
  let tag_loadingSourceSearch        = $state(false);
  let tag_loadingMoreSource          = $state(false);
  let tag_srcNextPage: Map<string, number> = $state(new Map());
  let tag_abortSource: AbortController | null = null;

  const tag_filteredGenres = $derived.by(() => {
    const q = tag_tagFilter.trim().toLowerCase();
    const blockedTags = store.settings.filterBlockedTags ? (store.settings.nsfwFilteredTags ?? []) : [];
    const genres = (includeNsfwSources ? [...COMMON_GENRES, ...ADULT_GENRES] : COMMON_GENRES)
      .filter((genre) => !genreMatchesBlockedTag(genre, blockedTags));
    return q ? genres.filter((g) => g.toLowerCase().includes(q) || discoverGenreLabel(g).toLowerCase().includes(q)) : genres;
  });

  /** The picker's genres are English names; show them in the app language where the taste labels know one. */
  function discoverGenreLabel(tag: string) {
    const key = tag.toLowerCase().replace(/[-_]+/g, " ");
    const label = tasteTagLabel(key, currentAppLocale());
    return label.toLowerCase() === key ? tag : label;
  }

  // The Genres row reads "Mystery +1 · not Horror" (browse-discover-v2.html): the picks, then the exclusions in rose.
  const discoverGenresValue = $derived.by(() => {
    const included = tag_activeTags.map(discoverGenreLabel);
    const excluded = tag_excludedTags.map(discoverGenreLabel);
    return {
      included: included.length > 1 ? `${included[0]} +${included.length - 1}` : included[0] ?? "",
      excluded: excluded.length > 1 ? String(excluded.length) : excluded[0] ?? "",
    };
  });
  const discoverGenresHead = $derived(
    tag_activeTags.length || tag_excludedTags.length
      ? [
          tag_activeTags.length ? $_("browse.discover.genresIncluded", { count: tag_activeTags.length }) : "",
          tag_excludedTags.length ? $_("browse.discover.genresExcluded", { count: tag_excludedTags.length }) : "",
        ].filter(Boolean).join(", ")
      : $_("browse.discover.genresAny"),
  );
  const discoverGenreMatchOptions = $derived([
    { id: "OR", label: $_("browse.discover.matchAny") },
    { id: "AND", label: $_("browse.discover.matchAll") },
  ]);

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

  const searchNovelProfileOnly = $derived.by(() => buildSearchTasteProfile({
    libraryNovels: searchLibraryNovelsWithGenres,
    libraryBooks: searchLibraryBooksWithGenres,
    progressByBookId: searchBookProgressById,
    trackedOpinions: searchTrackedOpinions,
    extraSeeds: searchHardcoverSeedItems,
  }));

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

  // What Browse can learn from the reader's own works and tracker history, before any genre picks.
  const searchOwnSeedCount = $derived(activeContentType === "novels"
    ? searchRecognisedNovels.novels.length + searchRecognisedNovels.books.length + searchHardcoverSeedItems.length
    : searchLibraryManga.length + searchTrackerSeedsOutsideLibrary().length);
  const searchOwnSeedsKnown = $derived(activeContentType === "novels"
    ? novelLibraryState !== null
    : searchLibraryManga.length > 0 || (searchProfileLibraryFetched && !searchTrackRecordsLoading));
  // browse-nolibrary.html: with nothing to learn from, the genres the reader picks stand in for a profile.
  const searchSeedGenres = $derived(searchOwnSeedsKnown && searchOwnSeedCount === 0
    ? SEARCH_SEED_GENRES.filter((tag) => (store.settings.browseSeedGenres ?? []).includes(tag))
    : []);
  const searchGenreSeedItems = $derived(searchSeedGenres.map((tag): TasteProfileSeedItem => ({
    id: `genre:${tag}`,
    title: tag,
    tags: [tag],
    contentType: activeContentType === "novels" ? "novel" : "manga",
    implicitWeight: 1,
  })));

  // The same list while it is unchanged: saving any other setting must not rank everything again.
  const NO_BLOCKED_TAGS: string[] = [];
  const searchBlockedTags = $derived(store.settings.filterBlockedTags
    ? store.settings.nsfwFilteredTags ?? NO_BLOCKED_TAGS
    : NO_BLOCKED_TAGS);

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
        extraSeeds: searchHasLiveNovelRecommendationData ? [...searchHardcoverSeedItems, ...searchGenreSeedItems] : [],
      }, {
        includeInLibrary: searchIncludeLibrary,
        knownTitleKeys: searchKnownTitleKeys,
        knownProviderKeys: searchKnownProviderKeys,
        includeNsfw: includeNsfwSources,
        blockedTags: searchBlockedTags,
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
      extraSeeds: searchHasLiveMangaRecommendationData ? [...searchTrackerSeedsOutsideLibrary(), ...searchGenreSeedItems] : [],
    }, {
      includeInLibrary: searchIncludeLibrary,
      knownTitleKeys: searchKnownTitleKeys,
      knownProviderKeys: searchKnownProviderKeys,
      includeNsfw: includeNsfwSources,
      blockedTags: searchBlockedTags,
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

  // browse-foryou.html .tp .g: a genre in the Taste profile pane steers the page. The sections keep to it and
  // fill from deeper in their picks; the profile and Full insights still describe every pick (allItems).
  // A genre the profile no longer lists lets go of the page.
  let searchSteerGenre = $state<string | null>(null);
  const searchSteer = $derived.by(() => searchSteerGenre
    && searchTasteState === "profile"
    && searchTasteGenres.some((genre) => genre.tag === searchSteerGenre)
    ? searchSteerGenre
    : null);

  function matchesSearchSteer(item: RecommendationItem, steer: string) {
    return item.candidate.tags.some((tag) => recommendationTagTokens(tag).includes(steer));
  }

  const searchRecommendationSections = $derived.by(() => {
    const steer = searchSteer;
    return searchRecommendationResult.sections.map((section) => {
      const itemById = new Map(section.items.map((item) => [item.candidate.id, item]));
      const orderedItems = (searchRecommendationSectionOrder.get(searchRecommendationMoreKey(section.key)) ?? [])
        .map((id) => itemById.get(id))
        .filter((item): item is RecommendationItem => Boolean(item));
      const baseItems = dedupeRecommendationItems(orderedItems.length > 0 ? orderedItems : section.items);
      const limit = searchRecommendationVisibleLimit(section.key);
      const keptItems = steer ? baseItems.filter((item) => matchesSearchSteer(item, steer)) : baseItems;
      return {
        ...section,
        allItems: baseItems.slice(0, limit),
        items: keptItems.slice(0, limit),
      };
    });
  });

  // What Browse knows of the reader's taste: a profile; works or tracker history with no genres yet
  // (browse-noprofile.html); or nothing to learn from at all (browse-nolibrary.html).
  const searchTasteState = $derived.by((): "profile" | "unbuilt" | "empty" => {
    if (!searchOwnSeedsKnown) return "profile";
    if (searchOwnSeedCount === 0) return "empty";
    return hasTasteSignal(searchRecommendationResult.profile) ? "profile" : "unbuilt";
  });
  // Without a profile the rows are the open ones: what is fresh while the library waits to be looked
  // up, what is popular when there is no library yet.
  const SEARCH_OPEN_SECTION_ORDER = {
    unbuilt: ["freshInYourSources", "trendingNearYourTaste", "highConfidence"],
    empty: ["trendingNearYourTaste", "highConfidence", "freshInYourSources"],
  } as const;
  const searchOpenSectionCopy = $derived.by((): Record<string, { title: string; short: string; reason: string }> | null => {
    if (searchTasteState === "profile") return null;
    const genres = searchSeedGenres.map((tag) => tasteTagLabel(tag, currentAppLocale()));
    const sources = [...new Set(searchRecommendationSourcePool
      .filter((source) => source.id !== "0")
      .map((source) => source.name.trim())
      .filter(Boolean))]
      .slice(0, 3);
    const trackerKinds = new Set(searchScoreTrackers.map((tracker) => trackerProviderKind(tracker)));
    const tracker = activeContentType === "novels" ? null
      : trackerKinds.has("anilist") ? "AniList"
      : trackerKinds.has("mal") ? "MyAnimeList"
      : null;
    return {
      trendingNearYourTaste: {
        title: genres.length > 0
          ? $_("recommendations.open.popularIn.title", { values: { genres: formatAppList(genres) } })
          : $_("recommendations.open.popular.title"),
        short: $_("recommendations.open.popular.short"),
        reason: genres.length > 0 || sources.length === 0
          ? $_("recommendations.open.popular.reasonGeneric")
          : $_("recommendations.open.popular.reason", { values: { sources: formatAppList(sources) } }),
      },
      highConfidence: {
        title: $_("recommendations.open.highlyRated.title"),
        short: $_("recommendations.open.highlyRated.short"),
        reason: tracker
          ? $_("recommendations.open.highlyRated.reason", { values: { tracker } })
          : $_("recommendations.open.highlyRated.reasonGeneric"),
      },
      freshInYourSources: {
        title: $_("recommendations.sections.fresh.title"),
        short: $_("recommendations.sections.fresh.short"),
        reason: $_("recommendations.open.fresh.reason"),
      },
    };
  });

  let searchSectionFilter = $state<string | null>(null);
  const searchViewSections = $derived(
    (searchTasteState === "profile" ? Object.keys(RECOMMENDATION_SECTION_COPY) : SEARCH_OPEN_SECTION_ORDER[searchTasteState])
      .map((key) => searchRecommendationSections.find((section) => section.key === key))
      .filter((section) => section !== undefined),
  );
  const activeSearchSection = $derived(searchViewSections.find((section) => section.key === searchSectionFilter));
  const filledSearchSections = $derived(searchViewSections.filter((section) => section.items.length > 0));
  const visibleSearchSections = $derived(activeSearchSection
    ? [activeSearchSection]
    : filledSearchSections.length > 0 ? filledSearchSections : searchViewSections.slice(0, 1));


  const searchRecommendationItems = $derived.by(() =>
    searchRecommendationSections.flatMap((section) => section.allItems),
  );
  // The steer chip's count: the picks on the page that keep to the steering genre.
  const searchSteeredCount = $derived(searchViewSections.reduce((sum, section) => sum + section.items.length, 0));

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

  // Works added or taken out from Browse this session. The picks keep their place and show the change at once;
  // the recommendation pass catches up the next time it runs.
  const searchOwnedOverride = new SvelteMap<string, boolean>();
  function searchPickOwned(item: RecommendationItem) {
    return searchOwnedOverride.get(item.candidate.id) ?? item.candidate.inLibrary;
  }

  // browse-foryou.html .tl .cv-a: Add on a pick's cover, as on a search result.
  let searchAddingId = $state<string | null>(null);
  async function addSearchPickToLibrary(item: RecommendationItem) {
    const manga = searchMangaByCandidateId.get(item.candidate.id);
    if (!manga || searchAddingId !== null || searchPickOwned(item)) return;
    searchAddingId = item.candidate.id;
    try {
      await gql(UPDATE_MANGA, { id: manga.id, inLibrary: true });
      searchOwnedOverride.set(item.candidate.id, true);
      patchResultInLibrary(manga.id, true);
      cache.clear(CACHE_KEYS.LIBRARY);
      addToast({ kind: "success", title: translate("ui_addedToLibrary") });
    } catch (error) {
      addToast({
        kind: "info",
        title: translate("outcomes_failed"),
        body: error instanceof Error ? error.message : String(error),
      });
    } finally {
      searchAddingId = null;
    }
  }

  function patchResultInLibrary(mangaId: number, inLibrary: boolean) {
    searchOwnedOverride.set(`manga:${mangaId}`, inLibrary);
    const patch = (entry: Manga) => (entry.id === mangaId ? { ...entry, inLibrary } : entry);
    const holds = (list: Manga[]) => list.some((entry) => entry.id === mangaId);
    if (holds(discoverMangaResults)) discoverMangaResults = discoverMangaResults.map(patch);
    if (holds(src_browseResults)) src_browseResults = src_browseResults.map(patch);
    if (holds(tag_sourceResults)) tag_sourceResults = tag_sourceResults.map(patch);
    for (const run of discoverRuns) {
      if (run.queue.some((work) => "id" in work && work.id === mangaId)) {
        run.queue = run.queue.map((work) => ("id" in work && work.id === mangaId ? { ...work, inLibrary } : work));
      }
    }
    if (Object.values(discoverGroupManga).some(holds)) {
      discoverGroupManga = Object.fromEntries(Object.entries(discoverGroupManga).map(([id, row]) => [id, holds(row) ? row.map(patch) : row]));
    }
    if (kw_results.some((result) => holds(result.mangas))) {
      kw_results = kw_results.map((result) => (holds(result.mangas) ? { ...result, mangas: result.mangas.map(patch) } : result));
    }
  }

  async function setQuickPreviewInLibrary(inLibrary: boolean) {
    const manga = quickPreviewManga;
    if (!manga || quickPreviewBusy) return false;
    if (manga.inLibrary === inLibrary) return true;
    quickPreviewBusy = true;
    try {
      await gql(UPDATE_MANGA, { id: manga.id, inLibrary });
      if (quickPreviewManga?.id === manga.id) quickPreviewManga = { ...quickPreviewManga, inLibrary };
      patchResultInLibrary(manga.id, inLibrary);
      cache.clear(CACHE_KEYS.LIBRARY);
      addToast({ kind: "success", title: translate(inLibrary ? "ui_addedToLibrary" : "ui_removedFromLibrary_520e5a01") });
      return true;
    } catch (error) {
      addToast({
        kind: "info",
        title: translate("outcomes_failed"),
        body: error instanceof Error ? error.message : String(error),
      });
      return false;
    } finally {
      quickPreviewBusy = false;
    }
  }

  // The preview passes the chapters it already loaded; without them, ask the server.
  async function readQuickPreview(chapter?: Chapter, loaded?: Chapter[]) {
    const manga = quickPreviewManga;
    if (!manga || quickPreviewBusy) return;
    if (loaded) {
      if (!chapter) {
        addToast({ kind: "info", title: translate("detail_empty_noChapters") });
        return;
      }
      quickPreviewManga = null;
      openReader(chapter, loaded, manga);
      return;
    }
    quickPreviewBusy = true;
    try {
      const response = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: manga.id });
      const chapters = [...response.chapters.nodes].sort((left, right) => left.sourceOrder - right.sourceOrder);
      const firstChapter = chapters.find((entry) => entry.chapterNumber === 1) ?? chapters[0];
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

  // The six strongest genres with their share of that weight; the top genre's bar fills its track (browse-foryou.html .tp .g).
  const searchTasteGenres = $derived.by(() => {
    const profile = searchRecommendationResult.profile;
    const top = profile.topTags
      .slice(0, 6)
      .map((tag) => ({ tag, weight: Math.max(0, profile.tagWeights.get(tag) ?? 0) }))
      .filter((entry) => entry.weight > 0);
    const total = top.reduce((sum, entry) => sum + entry.weight, 0);
    const strongest = Math.max(0, ...top.map((entry) => entry.weight));
    if (!total || !strongest) return [];
    return top.map((entry) => ({
      tag: entry.tag,
      label: tasteTagLabel(entry.tag, currentAppLocale()),
      share: Math.round((entry.weight / total) * 100),
      bar: Math.round((entry.weight / strongest) * 100),
    }));
  });
  const searchTasteGenreTags = $derived(new Set(searchTasteGenres.map((genre) => genre.tag)));

  // Library covers by seed id (TasteProfileSeedItem.id). A local book's cover is a file path the browse
  // cover resolver can't serve, so only books whose cover is a URL take part.
  const searchSeedCovers = $derived.by(() => {
    const covers = new Map<string, string>();
    if (activeContentType === "novels") {
      for (const entry of searchLibraryNovelsWithGenres) {
        if (entry.coverUrl?.trim()) covers.set(`novel:${entry.id}`, entry.coverUrl);
      }
      for (const book of searchLibraryBooksWithGenres) {
        if (book.coverPath && /^(?:data:|blob:|https?:)/i.test(book.coverPath)) covers.set(`book:${book.id}`, book.coverPath);
      }
    } else {
      for (const manga of searchLibraryManga) {
        if (manga.thumbnailUrl?.trim()) covers.set(`manga:${manga.id}`, manga.thumbnailUrl);
      }
    }
    return covers;
  });

  // browse-foryou.html .tp .seeds: the works that weigh most in the profile, the reader's highest rated, with
  // their score out of 10.
  const searchTasteSeeds = $derived.by(() => {
    const format = numberFormatter(currentAppLocale(), { maximumFractionDigits: 1 });
    return searchRecommendationResult.seeds
      .filter((seed) => (seed.userRating ?? 0) > 0 && searchSeedCovers.has(seed.id))
      .map((seed) => ({
        seed,
        weight: preferenceWeight(seed),
        score: Math.round(((seed.userRating ?? 0) / (seed.userRatingMax || 10)) * 100) / 10,
      }))
      .filter((entry) => entry.weight > 0)
      .sort((a, b) => b.weight - a.weight || b.score - a.score)
      .slice(0, 4)
      .map(({ seed, score }) => ({
        id: seed.id,
        title: seed.title,
        cover: searchSeedCovers.get(seed.id) ?? "",
        score: format.format(score),
      }));
  });

  const SEARCH_FORMAT_LABEL_KEYS: Record<RecommendationContentType, string> = {
    manga: "taste.formatManga",
    manhwa: "taste.formatManhwa",
    manhua: "taste.formatManhua",
    novel: "taste.formatWebNovel",
    book: "taste.formatEbook",
  };

  /** A weight map's positive entries, strongest first, each with its share of the positive total. */
  function positiveShares<K>(weights: Map<K, number>) {
    const entries = [...weights.entries()].filter(([, weight]) => weight > 0);
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    if (!total) return [];
    return entries
      .sort((a, b) => b[1] - a[1])
      .map(([key, weight]) => ({ key, share: Math.round((weight / total) * 100) }));
  }

  // browse-foryou.html .tp .strip: the three formats that weigh most.
  const searchTasteFormats = $derived(positiveShares(searchRecommendationResult.profile.contentTypeWeights)
    .slice(0, 3)
    .map(({ key, share }) => ({ type: key, share, label: $_(SEARCH_FORMAT_LABEL_KEYS[key]) })));

  // browse-foryou.html .tp .srcs: the sources the library reads from. A source in several languages reads as
  // one; books (files, not a source) stay out.
  const searchTasteSources = $derived.by(() => {
    const named = new Map<string, { name: string; iconUrl: string | null; kind: "source" | "extension" }>();
    if (activeContentType === "novels") {
      for (const { entry } of searchRecognisedNovels.novels) {
        const id = entry.source.sourceId ?? entry.source.pluginId;
        if (!id || named.has(id)) continue;
        const plugin = allNovelSources.find((source) => source.pluginId === entry.source.pluginId);
        const name = entry.source.sourceName ?? entry.source.pluginName ?? plugin?.name;
        if (name?.trim()) named.set(id, { name: name.trim(), iconUrl: plugin?.iconUrl ?? null, kind: "extension" });
      }
    } else {
      const installed = new Map(allSources.map((source) => [source.id, source]));
      for (const manga of searchLibraryManga) {
        const id = manga.source?.id;
        if (!id || named.has(id)) continue;
        const source = installed.get(id);
        const name = source?.name ?? manga.source?.name ?? manga.source?.displayName;
        if (name?.trim()) named.set(id, { name: name.trim(), iconUrl: source?.iconUrl ?? null, kind: "source" });
      }
    }
    const byName = new Map<string, { name: string; iconUrl: string | null; kind: "source" | "extension"; share: number }>();
    for (const { key, share } of positiveShares(searchRecommendationResult.profile.sourceWeights)) {
      const source = named.get(key);
      if (!source) continue;
      const known = byName.get(source.name);
      if (known) {
        known.share += share;
        known.iconUrl ??= source.iconUrl;
      } else {
        byName.set(source.name, { ...source, share });
      }
    }
    return [...byName.values()].sort((a, b) => b.share - a.share).slice(0, 3);
  });

  // browse-foryou.html .tp .low: genres the profile pushes down (series dropped or rated low).
  const searchTasteShownLess = $derived(searchRecommendationResult.profile.negativeTags
    .slice(0, 3)
    .map((tag) => tasteTagLabel(tag, currentAppLocale())));

  // browse-foryou.html .tp .src: "From 142 comics and AniList".
  const searchTasteSourceLine = $derived.by(() => {
    const count = activeContentType === "novels"
      ? searchRecognisedNovels.novels.length + searchRecognisedNovels.books.length
      : searchLibraryManga.length;
    const countLabel = numberFormatter(currentAppLocale()).format(count);
    const works = count === 0 ? ""
      : activeContentType === "novels"
        ? (count === 1 ? $_("browse.taste.worksBooksOne") : $_("browse.taste.worksBooks", { values: { count: countLabel } }))
        : (count === 1 ? $_("browse.taste.worksComicsOne") : $_("browse.taste.worksComics", { values: { count: countLabel } }));
    const trackers: string[] = [];
    if (activeContentType === "novels") {
      if (searchHardcoverRecords.length > 0) trackers.push("Hardcover");
    } else {
      const kinds = new Set(searchScoreTrackers.filter((tracker) => tracker.isLoggedIn).map(trackerProviderKind));
      if (kinds.has("anilist")) trackers.push("AniList");
      if (kinds.has("mal")) trackers.push("MyAnimeList");
    }
    if (!works) return trackers.length > 0 ? $_("browse.taste.from", { values: { works: formatAppList(trackers) } }) : "";
    return trackers.length > 0
      ? $_("browse.taste.fromWith", { values: { works, trackers: formatAppList(trackers) } })
      : $_("browse.taste.from", { values: { works } });
  });

  // Library works Browse has no genres for yet: no source genres and no AniList (or fallback) match.
  const searchUnanalyzedCount = $derived(activeContentType === "novels"
    ? searchRecognisedNovels.novels.filter(({ entry, profile }) => !profile && !(entry.tags ?? []).some((tag) => tag.trim())).length
      + searchRecognisedNovels.books.filter(({ book, profile }) => !profile && !(book.genres ?? []).some((genre) => genre.trim())).length
    : searchLibraryManga.filter((manga) =>
      !(manga.genre ?? []).some((genre) => genre.trim()) && !searchAniListByMangaId.has(manga.id)).length);
  // The lookups answer about 70 works a minute (AniList takes 16 titles a request, under its rate limit).
  const searchAnalysisMinutes = $derived(Math.max(1, Math.ceil(searchUnanalyzedCount / 70)));
  const searchTrackerConnected = $derived(activeContentType === "novels"
    ? searchHardcoverRecords.length > 0 || searchTrackedNovels.length > 0
    : searchScoreTrackers.some((tracker) => tracker.isLoggedIn));
  let searchAnalysisRequested = $state(false);

  function analyzeLibraryFromBrowse() {
    requestLibraryAnalysis();
    searchAnalysisRequested = true;
    addToast({
      kind: "success",
      title: $_("settings.inline.analyzeLibraryToastTitle"),
      body: $_("settings.inline.analyzeLibraryToastBody"),
    });
  }

  function connectTrackerFromBrowse() {
    setSettingsOpen(true);
    setRuntimeSettingsTab("tracking");
  }

  function toggleSeedGenre(tag: string) {
    const picked = new Set(store.settings.browseSeedGenres ?? []);
    if (picked.has(tag)) picked.delete(tag);
    else picked.add(tag);
    updateSettings({ browseSeedGenres: SEARCH_SEED_GENRES.filter((genre) => picked.has(genre)) });
  }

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

  function getRecommendationBannerInfo(item: RecommendationItem): TrackerBandInfo | null {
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
      const trackerType = trackerBandName(item.badge.iconKeys[0]);
      return {
        tracker: trackerType,
        score: item.badge.displayScore,
        also: trackerBandAlso(trackerType, item.badge.iconKeys.slice(1).map(trackerBandName)),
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
    // In the library, the check on the cover says so; an unknown status stays blank rather than guessed.
    return item.candidate.inLibrary ? "" : $_("library_status_ongoing");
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

  // browse-foryou.html: each section takes the form its picks suggest. Strong matches are larger covers,
  // Trending a ranked list three rows deep, Fresh a rail split by day; the rest are rails. A section picked in
  // the filter line is a cover grid.
  type SearchSectionForm = "lead" | "row" | "rank" | "days";
  const SEARCH_SECTION_FORM: Record<string, SearchSectionForm> = {
    highConfidence: "lead",
    becauseYouRatedHighly: "row",
    trendingNearYourTaste: "rank",
    freshInYourSources: "days",
    outsideYourUsualReads: "row",
  };

  function searchSectionForm(sectionKey: string): SearchSectionForm | "grid" {
    if (activeSearchSection) return "grid";
    return SEARCH_SECTION_FORM[sectionKey] ?? "row";
  }

  /** Up to two of the work's genres: the ones in the reader's profile, or the ones outside it. */
  function searchGenreCaption(item: RecommendationItem, inProfile: boolean) {
    const locale = currentAppLocale();
    const labels: string[] = [];
    for (const tag of item.candidate.tags) {
      for (const token of recommendationTagTokens(tag)) {
        if (isRecommendationMetadataTag(token) || searchTasteGenreTags.has(token) !== inProfile) continue;
        const label = tasteTagLabel(token, locale);
        if (!labels.includes(label)) labels.push(label);
        if (labels.length === 2) return labels.join(", ");
      }
    }
    return labels.join(", ");
  }

  function searchCaptionLine(parts: Array<string | null | undefined>) {
    return parts.filter((part) => part?.trim()).join(" \u00b7 ");
  }

  function searchUpdatedAt(item: RecommendationItem) {
    return item.candidate.updatedAtMs ?? item.candidate.publishedAtMs ?? null;
  }

  /** The line under a cover: what ties the pick to the section (browse-foryou.html SECTIONS[].cap). */
  function searchCardCaption(sectionKey: string, item: RecommendationItem) {
    const sourceLine = () => searchCaptionLine([recommendationProviderLabel(item), recommendationStatusLabel(item)]);
    if (searchTasteState === "profile" && sectionKey === "highConfidence") return searchGenreCaption(item, true) || sourceLine();
    if (searchTasteState === "profile" && sectionKey === "outsideYourUsualReads") return searchGenreCaption(item, false) || sourceLine();
    if (sectionKey === "freshInYourSources") {
      const at = searchUpdatedAt(item);
      if (at) return searchCaptionLine([recommendationProviderLabel(item), formatRelativeTime(at)]);
    }
    return sourceLine();
  }

  /** Trending's line: the work's format and status; the score sits at the row's end. */
  function searchRankCaption(item: RecommendationItem) {
    const format = SEARCH_FORMAT_LABEL_KEYS[item.candidate.contentType];
    return searchCaptionLine([
      format ? $_(format) : null,
      item.candidate.status ? formatWorkStatus(item.candidate.status) : null,
    ]);
  }

  /**
   * Fresh's day for each pick (Today, Yesterday, This week, Earlier), or null when a pick has no date and
   * the rail reads as a plain row.
   */
  function searchFreshDays(items: RecommendationItem[]) {
    const stamps = items.map(searchUpdatedAt);
    if (stamps.some((at) => !at)) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startOfToday = today.getTime();
    const day = 24 * 60 * 60 * 1000;
    return stamps.map((at) => {
      const time = at ?? 0;
      if (time >= startOfToday) return $_("time.today");
      if (time >= startOfToday - day) return $_("time.yesterday");
      if (time >= startOfToday - 6 * day) return $_("home.thisWeek");
      return $_("browse.fresh.earlier");
    });
  }

  // browse-foryou.html update(): steering by genre, picking a section and showing owned works move the picks
  // instead of swapping them. Covers that leave fade (160ms), the rest glide to their new place (420ms),
  // newcomers in view rise in. Reduced motion: instant. (animate:flip froze Browse's first open, so this is
  // a measured FLIP over the elements marked data-flip.)
  let searchLandingEl = $state<HTMLElement>();
  const SEARCH_FLIP_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

  type SearchFlipBox = { rect: DOMRect; el: HTMLElement; host: HTMLElement | null };

  function measureSearchFlip(root: HTMLElement) {
    const boxes = new Map<string, SearchFlipBox>();
    for (const el of root.querySelectorAll<HTMLElement>("[data-flip]")) {
      const key = el.dataset.flip;
      if (!key) continue;
      const rect = el.getBoundingClientRect();
      // Within a rail, only what shows counts: a cover scrolled out of view neither glides nor fades.
      const clip = el.parentElement?.closest<HTMLElement>("[data-flip-clip]");
      if (clip) {
        const bounds = clip.getBoundingClientRect();
        if (rect.height <= 20 || rect.left >= bounds.right - 4 || rect.right <= bounds.left + 4 || rect.top >= bounds.bottom - 4) continue;
      } else if (rect.height <= 0) {
        continue;
      }
      boxes.set(key, { rect, el, host: el.parentElement });
    }
    return boxes;
  }

  /** A leaving cover, drawn where it was inside a bare copy of its rail (so its styles still apply), fades out. */
  function fadeSearchGhost(root: HTMLElement, rootBox: DOMRect, { rect, el, host }: SearchFlipBox) {
    const frame = (host?.cloneNode(false) ?? document.createElement("div")) as HTMLElement;
    frame.removeAttribute("data-search-row");
    frame.removeAttribute("data-flip-clip");
    frame.removeAttribute("aria-busy");
    frame.setAttribute("aria-hidden", "true");
    Object.assign(frame.style, {
      position: "absolute",
      left: `${rect.left - rootBox.left + root.scrollLeft}px`,
      top: `${rect.top - rootBox.top + root.scrollTop}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      display: "block",
      margin: "0",
      padding: "0",
      overflow: "visible",
      pointerEvents: "none",
    });
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("data-flip");
    Object.assign(ghost.style, { width: "100%", height: "100%", margin: "0" });
    frame.appendChild(ghost);
    root.appendChild(frame);
    const fade = frame.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(0.97)" }], { duration: 160, easing: "ease-out", fill: "forwards" });
    fade.onfinish = () => frame.remove();
    fade.oncancel = () => frame.remove();
  }

  async function steerSearchPicks(change: () => void) {
    const root = searchLandingEl;
    if (!root || prefersReducedMotion()) {
      change();
      return;
    }
    const before = measureSearchFlip(root);
    change();
    await tick();
    if (!root.isConnected) return;
    const after = measureSearchFlip(root);
    const rootBox = root.getBoundingClientRect();
    for (const [key, box] of before) {
      if (!after.has(key)) fadeSearchGhost(root, rootBox, box);
    }
    let arriving = 0;
    for (const [key, { rect, el }] of after) {
      const old = before.get(key)?.rect;
      if (old) {
        const dx = old.left - rect.left;
        const dy = old.top - rect.top;
        if (Math.abs(dx) + Math.abs(dy) > 0.5) {
          el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 420, easing: SEARCH_FLIP_EASE });
        }
      } else if (rect.top < rootBox.bottom) {
        el.animate(
          [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
          { duration: 240, delay: 120 + 28 * Math.min(arriving++, 10), easing: SEARCH_FLIP_EASE, fill: "backwards" },
        );
      }
    }
  }

  /** The filter line fades at its end while its filters run past it (browse-foryou.html .fl.ov). */
  let searchPicksOverflowing = $state(false);
  function watchPicksOverflow(filterCount: number): Attachment<HTMLElement> {
    return (node) => {
      const check = () => {
        searchPicksOverflowing = filterCount > 0 && node.scrollWidth > node.clientWidth + 1;
      };
      if (typeof ResizeObserver === "undefined") {
        check();
        return;
      }
      // Its first callback comes after layout and before paint.
      const observer = new ResizeObserver(check);
      observer.observe(node);
      return () => observer.disconnect();
    };
  }

  // The Taste profile pane lives in the shell's third column (Layout.svelte) while Search shows its picks.
  const searchPaneMounted = $derived(presentation === "page" && activeBrowseTab === "keyword" && !kw_submitted);
  $effect(() => {
    if (!searchPaneMounted) return;
    return shellPane.mount("search", tastePane, $_("ui_tasteProfile"));
  });

  // A section picked in the filter line is a grid that grows down: near the page's end, more picks load.
  function handleSearchLandingScroll(event: Event) {
    const section = activeSearchSection;
    if (!section) return;
    const landing = event.currentTarget as HTMLElement;
    if (landing.scrollTop + landing.clientHeight < landing.scrollHeight - 320) return;
    if (!canLoadSearchSectionMore(section.key)) return;
    void loadMoreSearchRecommendations(section.key);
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
              data.fetchSourceManga.mangas.filter(visibleManga(browseVisibilitySettings)),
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
          data.fetchSourceManga.mangas.filter(visibleManga(browseVisibilitySettings)),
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
    const found = searchMangaByCandidateId.get(item.candidate.id);
    if (found) {
      const manga = { ...found, inLibrary: searchOwnedOverride.get(item.candidate.id) ?? found.inLibrary };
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
      selectBrowseTab("source");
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
      const nsfwFilter = visibleManga(store.settings);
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
      ).filter(visibleManga(store.settings)), src);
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
      const nsfwFilter = visibleManga(store.settings);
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
        ).filter(visibleManga(store.settings)), src);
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

  function resetDiscoverFilters() {
    catalogFeed = "popular";
    src_selectedLang = "all";
    clearDiscoverGenres();
    tag_tagMode = "AND";
    genreMode = "AND";
    discoverGroupBySource = false;
    discoverShowScores = true;
  }

  function clearDiscoverGenres() {
    tag_activeTags = [];
    tag_excludedTags = [];
  }

  /** Filters opens on its main view with the genre search empty; the Source menu closes. */
  function openDiscoverFilters(view: "main" | "lang" | "genres" = "main") {
    discoverFiltersOpen = true;
    discoverFiltersView = view;
    discoverSourceMenuOpen = false;
    tag_tagFilter = "";
  }

  function toggleDiscoverFilters() {
    if (discoverFiltersOpen) discoverFiltersOpen = false;
    else openDiscoverFilters();
  }

  function toggleDiscoverSourceMenu() {
    discoverSourceMenuOpen = !discoverSourceMenuOpen;
    discoverFiltersOpen = false;
  }

  function showDiscoverFiltersView(view: "main" | "lang" | "genres") {
    discoverFiltersView = view;
    tag_tagFilter = "";
  }

  function handleCatalogPickerKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !(discoverFiltersOpen || discoverSourceMenuOpen)) return;
    closeDiscoverMenus();
  }

  function closeDiscoverMenus() {
    discoverFiltersOpen = false;
    discoverSourceMenuOpen = false;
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
    if (!(target instanceof Element)) return;
    if (discoverSourceMenuOpen && !target.closest(".discoverSourceField")) discoverSourceMenuOpen = false;
    if (discoverFiltersOpen && !target.closest(".discoverFiltersField, .dsum")) discoverFiltersOpen = false;
  }

  onMount(() => {
    const recommendationsTimer = window.setTimeout(() => {
      searchBootDelayOver = true;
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
    document.addEventListener("keydown", handleCatalogPickerKeydown);
    return () => {
      window.clearTimeout(recommendationsTimer);
      window.removeEventListener(SERVER_READY_EVENT, handleServerReady);
      document.removeEventListener("pointerdown", handleBrowsePointerDown);
      document.removeEventListener("keydown", handleCatalogPickerKeydown);
    };
  });

  const browseVisibilitySettings = $derived(
    includeNsfwSources ? { ...store.settings, showNsfw: true } : store.settings,
  );
  function shouldShowCatalogManga(manga: Manga) {
    return includeInLibrary || !manga.inLibrary;
  }

  let src_selectedLang  = $state("all");
  let src_activeSource: Source | null = $state(null);
  let src_activeNovelSource: InstalledNovelSourceDescriptor | null = $state(null);
  let src_browseResults: Manga[]       = $state.raw([]);
  let src_novelBrowseResults: NovelSourceSearchResult[] = $state.raw([]);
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
      src_selectedLang = matchPreferredLanguage(langs, preferredLang) ?? "all";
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
    const preferredMatch = matchPreferredLanguage(sources.map((s) => s.lang), preferredLang);
    const map = new Map<string, BrowseSourceEntry>();
    for (const source of sources) {
      const key = source.name;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, source);
        continue;
      }
      if (
        (preferredMatch && source.lang === preferredMatch)
        || (existing.lang !== preferredMatch && source.lang < existing.lang)
      ) {
        map.set(key, source);
      }
    }
    return Array.from(map.values());
  });
  /** Discover asks the installed sources; Hardcover is a catalog for Search, not a source to browse. */
  const discoverSourceChoices = $derived(src_visibleSources.filter((source) => source.contentKind !== "hardcover"));
  const discoverSourceById = $derived(new Map(discoverSourceChoices.map((source) => [source.id, source])));
  const discoverFocusedSource = $derived(discoverSourceById.get(discoverSelectedSource));
  const trackingFilterOptions = $derived.by(() => allTrackers.filter((tracker) => tracker.isLoggedIn));
  const discoverFocusedTracker = $derived(
    trackingFilterOptions.find((tracker) => tracker.id === discoverSelectedTracker),
  );
  /** One picked source, or the first sources of the list mixed into one feed. */
  const discoverFeedSources = $derived.by<BrowseSourceEntry[]>(() => {
    if (discoverFocusedSource) return [discoverFocusedSource];
    return discoverSourceChoices.slice(0, activeContentType === "novels" ? 4 : 12);
  });
  /** Books have one list per source, so their feed has no sort. */
  const discoverFeedSort = $derived<CatalogFeed>(activeContentType === "novels" ? "popular" : catalogFeed);
  /** "Group by source" turns the mixed feed into a row per source; one source, a tracker or genres show a grid. */
  const discoverGroupedView = $derived(discoverGroupBySource && !discoverFocusedSource && !discoverFocusedTracker && !tag_hasActiveTags);
  const discoverDirty = $derived(
    discoverFeedSort !== "popular"
      || src_selectedLang !== "all"
      || (activeContentType === "manga" && (tag_activeTags.length > 0 || tag_excludedTags.length > 0 || !discoverShowScores))
      || discoverGroupBySource,
  );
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
            data.fetchSourceManga.mangas.filter(visibleManga(visibilitySettings)),
            entry,
          );
          if (popular.length > 0) {
            await feedsLandTogether();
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
            fallback.filter(visibleManga(visibilitySettings)),
            entry,
          );
          if (visible.length > 0) {
            await feedsLandTogether();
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
          data.fetchSourceManga.mangas.filter(visibleManga(visibilitySettings)),
          entry,
        );
      }));
      await feedsLandTogether();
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
          data.fetchSourceManga.mangas.filter(visibleManga(visibilitySettings)),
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
            await feedsLandTogether();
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

  function sourceNameWithoutLanguage(entry: BrowseSourceEntry) {
    const langSuffix = `(${entry.lang.toUpperCase()})`;
    return entry.displayName.endsWith(langSuffix)
      ? entry.displayName.slice(0, -langSuffix.length).trim()
      : entry.displayName;
  }

  /** Popular reads "Ongoing · Ch. 182"; Latest leads with the new chapter. */
  function discoverMangaCaption(manga: Manga) {
    const status = manga.status && manga.status.toUpperCase() !== "UNKNOWN" ? formatWorkStatus(manga.status) : "";
    const chapters = manga.chapterCount ? $_("browse_chapterShort", { count: manga.chapterCount }) : "";
    if (discoverFeedSort === "latest" && chapters) return { lead: chapters, rest: status };
    return { lead: "", rest: [status, chapters].filter(Boolean).join(" · ") || (manga.source?.displayName ?? "") };
  }

  /** The sources carrying a tile, in the order they showed it. */
  function discoverTileSources(work: DiscoverWork) {
    return (discoverWorkSources.get(discoverWorkKey(work)) ?? [])
      .map((id) => discoverSourceById.get(id))
      .filter((entry): entry is BrowseSourceEntry => Boolean(entry));
  }

  function discoverNovelSource(result: NovelSourceSearchResult) {
    return discoverSourceById.get(result.sourceId)?.novelSource
      ?? allNovelSources.find((source) => source.pluginId === result.sourceId);
  }

  function openDiscoverNovel(result: NovelSourceSearchResult) {
    const source = discoverNovelSource(result);
    if (source) void openNovelSourceResult(source, result);
  }

  function selectDiscoverSource(id: string) {
    discoverSelectedSource = id;
    if (discoverSelectedTracker !== null) {
      discoverSelectedTracker = null;
      resetTrackerCatalogState();
    }
    discoverSourceMenuOpen = false;
    if (discoverScroller) discoverScroller.scrollTop = 0;
  }

  function selectDiscoverTracker(tracker: BrowseTrackerEntry) {
    discoverSelectedTracker = tracker.id;
    discoverSelectedSource = "";
    resetTrackerCatalogState();
    discoverSourceMenuOpen = false;
    if (discoverScroller) discoverScroller.scrollTop = 0;
  }

  /** The Language row and the summary name a language in the app language; "all" reads Any language. */
  function discoverLanguageLabel(lang: string) {
    return lang === "all" ? $_("browse.discover.anyLanguage") : languageFlagName(lang, currentAppLocale()) || lang.toUpperCase();
  }

  /** Picking a language returns to the Filters window's main view (browse-discover-v2.html). */
  function pickDiscoverLanguage(lang: string) {
    src_selectedLang = lang;
    showDiscoverFiltersView("main");
  }

  const discoverSortOptions = $derived([
    { id: "popular", label: $_("ui_popular") },
    { id: "latest", label: $_("ui_latest") },
  ]);

  /** browse-discover-v2.html .dsum: what the Filters window holds, read beside its button. Books have no sort,
   *  so their summary leads with the language. */
  const discoverSummary = $derived.by(() => {
    const manga = activeContentType === "manga";
    const parts: string[] = [];
    if (manga && src_selectedLang !== "all") parts.push(discoverLanguageLabel(src_selectedLang));
    const included = manga ? tag_activeTags.map(discoverGenreLabel) : [];
    const excluded = manga ? tag_excludedTags.map(discoverGenreLabel) : [];
    if (included.length) parts.push(included.length > 2 ? `${included.slice(0, 2).join(", ")} +${included.length - 2}` : included.join(", "));
    return {
      lead: manga ? (discoverFeedSort === "latest" ? $_("ui_latest") : $_("ui_popular")) : discoverLanguageLabel(src_selectedLang),
      parts,
      neg: excluded.length
        ? $_("browse.discover.genresNot", { genre: excluded.length > 1 ? $_("browse.discover.genreCount", { count: excluded.length }) : excluded[0] })
        : "",
      grouped: discoverGroupBySource && !discoverFocusedSource && !discoverFocusedTracker ? $_("browse.discover.bySource") : "",
    };
  });

  /** "MangaDex, Comick and Bato", or "5 sources" past three. */
  function discoverSourceNames(entries: BrowseSourceEntry[]) {
    return entries.length > 3 ? $_("browse_sourceCount", { count: entries.length }) : formatAppList(entries.map(sourceNameWithoutLanguage));
  }

  /** Grouped by source, the page has rows only for the sources that sent works. */
  const discoverHasGroups = $derived(
    discoverFeedSources.some((source) =>
      activeContentType === "novels"
        ? (discoverGroupNovels[source.id]?.length ?? 0) > 0
        : (discoverGroupManga[source.id] ?? []).some(shouldShowCatalogManga),
    ),
  );

  /** browse-discover-v2.html .dnote: under the last row, the sources still coming in and how far along they are. */
  const discoverNote = $derived.by<{ text: string; progress: number } | null>(() => {
    if (tag_hasActiveTags) {
      return tag_loadingMoreLocal || tag_loadingMoreSource ? { text: $_("ui_loadingMore"), progress: 0.4 } : null;
    }
    if (discoverFocusedTracker) {
      return trackerCatalogLoadingMore
        ? { text: $_("browse.discover.loadingMoreFrom", { sources: discoverFocusedTracker.name }), progress: 0.4 }
        : null;
    }
    if (discoverLoading || discoverError) return null;
    const feed = discoverFeedSources;
    if (!discoverFocusedSource) {
      const waiting = feed.filter((source) => discoverSourceStates[source.id] === "loading");
      if (waiting.length > 0) {
        return {
          text: $_("browse.discover.stillLoading", { sources: discoverSourceNames(waiting) }),
          progress: Math.max(0.2, (feed.length - waiting.length) / feed.length),
        };
      }
    }
    const fetching = feed.filter((source) => discoverFetchingIds.includes(source.id));
    if (!discoverLoadingMore && fetching.length === 0) return null;
    const asking = fetching.length > 0 ? fetching : discoverFocusedSource ? [discoverFocusedSource] : [];
    if (asking.length === 0) return { text: $_("ui_loadingMore"), progress: 0.4 };
    return {
      text: $_("browse.discover.loadingMoreFrom", { sources: discoverSourceNames(asking) }),
      progress: feed.length > 1 ? Math.max(0.2, (feed.length - asking.length) / feed.length) : 0.4,
    };
  });

  /** browse-discover-v2.html .fade: a list fades at an edge while more of it lies past that edge. */
  const discoverListFade: Attachment<HTMLElement> = (node) => {
    const update = () => {
      node.classList.toggle("end", node.scrollTop + node.clientHeight >= node.scrollHeight - 2);
      node.classList.toggle("up", node.scrollTop > 2);
    };
    update();
    node.addEventListener("scroll", update, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(node);
    const mutation = typeof MutationObserver === "undefined" ? null : new MutationObserver(update);
    mutation?.observe(node, { childList: true });
    return () => {
      node.removeEventListener("scroll", update);
      resize?.disconnect();
      mutation?.disconnect();
    };
  };

  /** browse-discover-v2.html .drow: a source's row is one line of covers; the tiles that wrap below it hide. */
  const discoverFold: Attachment<HTMLElement> = (node) => {
    const update = () => {
      const tiles = Array.from(node.children) as HTMLElement[];
      const top = tiles[0]?.offsetTop ?? 0;
      for (const tile of tiles) tile.classList.toggle("of", tile.offsetTop !== top);
    };
    update();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(node);
    const mutation = typeof MutationObserver === "undefined" ? null : new MutationObserver(update);
    mutation?.observe(node, { childList: true });
    return () => {
      resize?.disconnect();
      mutation?.disconnect();
    };
  };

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
            idMal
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
          if (match?.item.idMal) aniListMalIds.add(String(match.item.id));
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
      await feedsLandTogether();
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
    await feedsLandTogether();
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
          data.fetchSourceManga.mangas.filter(visibleManga(browseVisibilitySettings)),
          cursor.source,
        ).map((manga) => ({ manga, genre: cursor.genre }));
      }));
      settled.forEach((result, index) => {
        // A source whose filtered search fails (one behind a browser challenge) is not asked again.
        if (result.status === "rejected") wave[index]!.done = true;
      });
      await feedsLandTogether();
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
        await feedsLandTogether();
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
          data.fetchSourceManga.mangas.filter(visibleManga(browseVisibilitySettings)),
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
      await feedsLandTogether();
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
      await feedsLandTogether();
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
        await feedsLandTogether();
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

  function isDiscoverNovel(work: DiscoverWork): work is NovelSourceSearchResult {
    return !("id" in work);
  }

  function discoverWorkKey(work: DiscoverWork) {
    return isDiscoverNovel(work) ? `n:${work.sourceId}:${work.path}` : `m:${work.id}`;
  }

  /** Every way the feed knows a work it already shows: its id, the ids the user linked to it, its title. */
  function discoverLookupKeys(work: DiscoverWork) {
    const keys: string[] = [];
    if (isDiscoverNovel(work)) {
      keys.push(`p:${work.sourceId}:${work.path}`);
    } else {
      keys.push(`id:${work.id}`);
      for (const linked of store.settings.mangaLinks?.[work.id] ?? []) keys.push(`id:${linked}`);
    }
    const title = normalizeTitle(work.title) || work.title.trim().toLowerCase();
    if (title) keys.push(`t:${title}`);
    return keys;
  }

  function resetDiscoverRuns() {
    if (discoverWaveTimer) clearTimeout(discoverWaveTimer);
    discoverWaveTimer = null;
    discoverWaveElapsed = false;
    discoverFirstWaveShown = false;
    discoverRuns = [];
    discoverWorkIndex = new Map();
    discoverWorkSources = new Map();
    discoverSourceStates = {};
    discoverFetchingIds = [];
    discoverGroupManga = {};
    discoverGroupNovels = {};
    discoverMangaResults = [];
    discoverNovelResults = [];
    discoverLoadedKey = "";
    discoverLoading = false;
    discoverLoadingMore = false;
    discoverHasNextPage = false;
    discoverError = "";
  }

  function syncDiscoverRunState() {
    discoverSourceStates = Object.fromEntries(discoverRuns.map((run) => [run.entry.id, run.status]));
    discoverFetchingIds = discoverRuns.filter((run) => run.fetching && run.status === "ready").map((run) => run.entry.id);
  }

  /** Queues a source's works, skipping any it already sent; returns how many were new. */
  function enqueueDiscoverWorks(run: DiscoverRun, works: DiscoverWork[]) {
    let fresh = 0;
    for (const work of works) {
      const key = discoverWorkKey(work);
      if (run.seen.has(key)) continue;
      run.seen.add(key);
      run.queue.push(work);
      fresh += 1;
    }
    return fresh;
  }

  /** Shows a work, or adds the source to the tile already showing it. Returns whether a tile was added. */
  function placeDiscoverWork(work: DiscoverWork, sourceId: string, tiles: DiscoverWork[], carriers: Map<string, string[]>) {
    const keys = discoverLookupKeys(work);
    let tileKey = keys.map((key) => discoverWorkIndex.get(key)).find((key) => key !== undefined);
    if (tileKey === undefined) {
      tileKey = discoverWorkKey(work);
      tiles.push(work);
      carriers.set(tileKey, [sourceId]);
      for (const key of keys) discoverWorkIndex.set(key, tileKey);
      return true;
    }
    const sources = carriers.get(tileKey) ?? [];
    if (!sources.includes(sourceId)) carriers.set(tileKey, [...sources, sourceId]);
    // The copy in the library stands for the work: its tile opens what the user already has.
    if (!isDiscoverNovel(work) && work.inLibrary) {
      const index = tiles.findIndex((tile) => discoverWorkKey(tile) === tileKey);
      const shown = index >= 0 ? tiles[index] : undefined;
      if (shown && !isDiscoverNovel(shown) && !shown.inLibrary) {
        tiles[index] = work;
        const nextKey = discoverWorkKey(work);
        if (nextKey !== tileKey) {
          carriers.set(nextKey, carriers.get(tileKey) ?? [sourceId]);
          carriers.delete(tileKey);
          for (const [key, value] of discoverWorkIndex) if (value === tileKey) discoverWorkIndex.set(key, nextKey);
          tileKey = nextKey;
        }
      }
    }
    for (const key of keys) if (!discoverWorkIndex.has(key)) discoverWorkIndex.set(key, tileKey);
    return false;
  }

  /**
   * Takes works from the sources in turn (rank 1 of each, then rank 2...) and adds them under what the page shows.
   * A source stops at `depth` works deep. Returns how many tiles were added.
   */
  function revealDiscoverWorks(runs: DiscoverRun[], count: number, depth = Infinity) {
    const novels = activeContentType === "novels";
    const tiles: DiscoverWork[] = novels ? [...discoverNovelResults] : [...discoverMangaResults];
    const carriers = new Map(discoverWorkSources);
    let added = 0;
    let moved = true;
    while (moved && added < count && tiles.length < DISCOVER_FEED_CAP) {
      moved = false;
      for (const run of runs) {
        if (added >= count || tiles.length >= DISCOVER_FEED_CAP) break;
        if (run.status !== "ready" || run.taken >= depth) continue;
        const work = run.queue.shift();
        if (!work) continue;
        moved = true;
        run.taken += 1;
        if (placeDiscoverWork(work, run.entry.id, tiles, carriers)) added += 1;
      }
    }
    if (novels) discoverNovelResults = tiles as NovelSourceSearchResult[];
    else discoverMangaResults = tiles as Manga[];
    discoverWorkSources = carriers;
    return added;
  }

  /** A source that answers after the first wave joins under what is on screen, as deep in its ranking as the others went. */
  function mergeLateDiscoverSource(run: DiscoverRun) {
    const others = discoverRuns.filter((other) => other !== run && other.status === "ready");
    const depth = Math.max(0, ...others.map((other) => other.taken)) || DISCOVER_BATCH;
    return revealDiscoverWorks([run], Infinity, depth);
  }

  /** "Group by source" shows each source's own first row, whatever the mixed feed did with those works. */
  function setDiscoverGroupRow(run: DiscoverRun) {
    const row = run.queue.slice(0, DISCOVER_GROUP_ROW);
    if (run.entry.contentKind === "novels") {
      discoverGroupNovels = { ...discoverGroupNovels, [run.entry.id]: row as NovelSourceSearchResult[] };
    } else {
      discoverGroupManga = { ...discoverGroupManga, [run.entry.id]: row as Manga[] };
    }
  }

  async function fetchDiscoverPage(entry: BrowseSourceEntry, page: number, sort: CatalogFeed, signal: AbortSignal) {
    if (entry.novelSource) {
      const works = await browseInstalledNovelSource({
        profileId: store.runtimeResolvedLocalProfileId,
        serverUrl: store.runtimeServerUrl,
      }, entry.novelSource.pluginId, page);
      return { works: works as DiscoverWork[], hasNext: works.length > 0 };
    }
    const source = entry.mangaSource;
    if (!source) return { works: [] as DiscoverWork[], hasNext: false };
    const visible = (mangas: Manga[]) => withMangaSourceMetadata(
      mangas.filter(visibleManga(browseVisibilitySettings)),
      entry,
    ) as DiscoverWork[];
    let failure: unknown = null;
    try {
      const d = await searchSourceManga(
        { source: source.id, type: sort === "latest" ? "LATEST" : "POPULAR", page, query: null },
        signal,
      );
      const works = visible(d.fetchSourceManga.mangas);
      if (works.length > 0 || page > 1) return { works, hasNext: d.fetchSourceManga.hasNextPage };
    } catch (error) {
      if (signal.aborted || page > 1) throw error;
      failure = error;
    }
    // A source without a working popular or latest list still has search: a few broad words stand in for it.
    const terms = sort === "latest" ? ["new", "latest", "chapter", "update"] : ["action", "romance", "fantasy", "adventure"];
    for (const query of terms) {
      if (signal.aborted) break;
      try {
        const works = visible(await fetchSourceMangaSearchWithFallback({ sourceId: source.id, query, signal }));
        if (works.length > 0) return { works, hasNext: false };
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return { works: [] as DiscoverWork[], hasNext: false };
  }

  function updateDiscoverHasNext() {
    const shown = activeContentType === "novels" ? discoverNovelResults.length : discoverMangaResults.length;
    discoverHasNextPage = shown < DISCOVER_FEED_CAP
      && discoverRuns.some((run) => run.status === "ready" && (run.queue.length > 0 || run.hasNext));
  }

  /** The novel runtime closes once no source is being asked. */
  function releaseDiscoverNovelRuntime() {
    if (activeContentType !== "novels" || discoverRuns.some((run) => run.fetching)) return;
    void shutdownInstalledNovelSourcesRuntime().catch(() => {});
  }

  /** While the end of the page is in view it keeps asking for more, as scrolling there would. */
  function scheduleDiscoverFill(key: string) {
    void tick().then(() => {
      const scroller = discoverScroller;
      if (discoverLoadedKey !== key || !scroller || scroller.clientHeight === 0) return;
      if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 420) loadMore();
    });
  }

  /** The first wave shows once every source answered, or after a short wait with what came in by then. */
  function maybeShowDiscoverFirstWave(key: string) {
    if (discoverLoadedKey !== key || discoverFirstWaveShown) return;
    const settled = discoverRuns.every((run) => run.status !== "loading");
    const ready = discoverRuns.some((run) => run.status === "ready" && run.queue.length > 0);
    if (!settled && !(discoverWaveElapsed && ready)) return;
    discoverFirstWaveShown = true;
    if (discoverWaveTimer) clearTimeout(discoverWaveTimer);
    discoverWaveTimer = null;
    revealDiscoverWorks(discoverRuns, DISCOVER_BATCH);
    discoverLoading = false;
    const failed = discoverRuns.filter((run) => run.status === "failed");
    if (settled && failed.length > 0 && failed.length === discoverRuns.length) {
      discoverError = sourceBrowseErrorBody(failed[0].error, failed[0].entry.contentKind === "novels" ? "novels" : "manga");
    }
    updateDiscoverHasNext();
    scheduleDiscoverFill(key);
  }

  async function startDiscoverRun(run: DiscoverRun, key: string, signal: AbortSignal, quiet = false) {
    run.status = "loading";
    run.error = null;
    run.fetching = true;
    syncDiscoverRunState();
    try {
      const { works, hasNext } = await fetchDiscoverPage(run.entry, 1, discoverRunSort, signal);
      if (discoverLoadedKey !== key) return;
      run.page = 1;
      enqueueDiscoverWorks(run, works);
      run.hasNext = hasNext && run.queue.length > 0;
      run.status = "ready";
      setDiscoverGroupRow(run);
      if (discoverError) discoverError = "";
    } catch (error) {
      if (discoverLoadedKey !== key) return;
      run.status = "failed";
      run.error = error;
      if (!signal.aborted) console.warn(`Discover could not load ${run.entry.displayName}.`, error);
    } finally {
      if (discoverLoadedKey === key) {
        run.fetching = false;
        syncDiscoverRunState();
      }
    }
    if (discoverLoadedKey !== key) return;
    if (!discoverFirstWaveShown) maybeShowDiscoverFirstWave(key);
    else if (run.status === "ready" && mergeLateDiscoverSource(run) > 0) scheduleDiscoverFill(key);
    updateDiscoverHasNext();
    if (!quiet && discoverRuns.every((other) => other.status !== "loading")) notifyDiscoverFailures(key);
    releaseDiscoverNovelRuntime();
  }

  async function loadDiscoverFeed(key: string) {
    discoverAbortCtrl?.abort();
    clearProgressToast(DISCOVER_NOTICE_ID);
    resetDiscoverRuns();
    const ctrl = new AbortController();
    discoverAbortCtrl = ctrl;
    discoverLoadedKey = key;
    discoverLoading = true;
    discoverRunSort = discoverFeedSort;
    discoverRuns = discoverFeedSources.map((entry) => ({
      entry,
      status: "loading",
      error: null,
      queue: [],
      page: 0,
      hasNext: false,
      fetching: false,
      taken: 0,
      seen: new Set<string>(),
    }));
    syncDiscoverRunState();
    discoverWaveTimer = setTimeout(() => {
      discoverWaveTimer = null;
      if (discoverLoadedKey !== key) return;
      discoverWaveElapsed = true;
      maybeShowDiscoverFirstWave(key);
    }, DISCOVER_FIRST_WAVE_MS);
    await Promise.all(discoverRuns.map((run) => startDiscoverRun(run, key, ctrl.signal)));
  }

  async function fetchDiscoverRunPage(run: DiscoverRun, key: string) {
    const signal = discoverAbortCtrl?.signal;
    if (!signal || run.fetching || !run.hasNext) return;
    run.fetching = true;
    syncDiscoverRunState();
    try {
      const page = run.page + 1;
      const { works, hasNext } = await fetchDiscoverPage(run.entry, page, discoverRunSort, signal);
      if (discoverLoadedKey !== key) return;
      run.page = page;
      // A source that sends back only what it already sent has nothing further.
      const fresh = enqueueDiscoverWorks(run, works);
      run.hasNext = hasNext && fresh > 0 && page < DISCOVER_MAX_PAGES;
    } catch (error) {
      if (discoverLoadedKey !== key) return;
      run.hasNext = false;
      if (!signal.aborted) console.warn(`Discover could not load more from ${run.entry.displayName}.`, error);
    } finally {
      if (discoverLoadedKey === key) {
        run.fetching = false;
        syncDiscoverRunState();
        updateDiscoverHasNext();
      }
    }
    if (discoverLoadedKey !== key) return;
    releaseDiscoverNovelRuntime();
    scheduleDiscoverFill(key);
  }

  /**
   * The end of the page asks for more: what the sources already sent shows at once, and sources running low are
   * asked for their next page. A slow source does not hold the others back for long; its works join when they come.
   */
  async function loadDiscoverMore() {
    if (discoverFocusedTracker || discoverGroupedView || discoverLoadingMore || discoverLoading || !discoverHasNextPage) return;
    const key = discoverLoadedKey;
    discoverLoadingMore = true;
    let added = 0;
    try {
      const needy = discoverRuns.filter((run) =>
        run.status === "ready" && run.hasNext && !run.fetching && run.queue.length < DISCOVER_QUEUE_LOW,
      );
      const fetches = needy.map((run) => fetchDiscoverRunPage(run, key));
      const queued = discoverRuns.reduce((total, run) => total + (run.status === "ready" ? run.queue.length : 0), 0);
      if (fetches.length > 0 && queued < DISCOVER_BATCH) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          Promise.allSettled(fetches),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, DISCOVER_MORE_WAIT_MS);
          }),
        ]);
        clearTimeout(timer);
      }
      if (discoverLoadedKey !== key) return;
      added = revealDiscoverWorks(discoverRuns, DISCOVER_BATCH);
      updateDiscoverHasNext();
    } finally {
      if (discoverLoadedKey === key) discoverLoadingMore = false;
    }
    if (discoverLoadedKey === key && (added > 0 || !discoverRuns.some((run) => run.fetching))) scheduleDiscoverFill(key);
  }

  function discoverFailureNotice(failed: DiscoverRun[], key: string) {
    return {
      kind: "error" as const,
      title: failed.length === 1
        ? translate("browse_discover_failedOne", { source: sourceNameWithoutLanguage(failed[0].entry) })
        : translate("browse_discover_failedMany", { count: failed.length }),
      body: translate("browse_tabs_discover"),
      actions: [{ label: translate("activity_retry"), run: () => void retryDiscoverSources(key) }],
    };
  }

  /** A source that did not answer is a title bar notice with Retry (browse-discover-v2.html), not a line in the page. */
  function notifyDiscoverFailures(key: string) {
    const failed = discoverRuns.filter((run) => run.status === "failed");
    if (failed.length === 0) return;
    addToast({ id: DISCOVER_NOTICE_ID, duration: 0, ...discoverFailureNotice(failed, key) });
  }

  async function retryDiscoverSources(key: string) {
    const signal = discoverAbortCtrl?.signal;
    const failed = discoverRuns.filter((run) => run.status === "failed");
    if (discoverLoadedKey !== key || !signal || failed.length === 0) {
      clearProgressToast(DISCOVER_NOTICE_ID);
      return;
    }
    const names = formatAppList(failed.map((run) => sourceNameWithoutLanguage(run.entry)));
    showProgressToast(DISCOVER_NOTICE_ID, { title: translate("browse_discover_askingAgain", { sources: names }) });
    await Promise.all(failed.map((run) => startDiscoverRun(run, key, signal, true)));
    if (discoverLoadedKey !== key) return;
    const still = failed.filter((run) => run.status === "failed");
    if (still.length > 0) {
      finishProgressToast(DISCOVER_NOTICE_ID, { duration: 0, ...discoverFailureNotice(still, key) });
      return;
    }
    const titles = failed.reduce((total, run) => total + run.seen.size, 0);
    finishProgressToast(DISCOVER_NOTICE_ID, {
      kind: "success",
      title: translate("browse_discover_answered", { sources: names }),
      body: titles === 1 ? translate("browse_discover_titleCountOne") : translate("browse_discover_titleCount", { count: titles }),
    });
  }

  $effect(() => {
    const key = [
      activeBrowseTab,
      activeContentType,
      discoverFeedSort,
      includeNsfwSources ? "nsfw" : "safe",
      src_selectedLang,
      discoverSelectedSource,
      discoverFeedSources.map((source) => source.id).join(","),
    ].join("|");

    if (activeBrowseTab !== "browse" || tag_hasActiveTags || discoverFocusedTracker || discoverFeedSources.length === 0) return;
    if (discoverLoadedKey === key) return;
    untrack(() => void loadDiscoverFeed(key));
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
        d.fetchSourceManga.mangas.filter(visibleManga(browseVisibilitySettings)),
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

<!-- library.html .pop .in .add: a work already in the library keeps a mint check where Add shows on hover,
     so the caption under the cover keeps the work's own status. The transition is local: it plays when Add
     turns into the check, not when a page of results first renders. -->
{#snippet inLibraryMark()}
  <span class="browseInLibrary" role="img" aria-label={$_("detail_status_inLibrary")} title={$_("detail_status_inLibrary")} in:popIn={{ y: 0, scale: 0.5, duration: 420 }}><Check size={16} weight="bold" aria-hidden="true" /></span>
{/snippet}

<!-- browse-foryou.html .tp: the Taste profile, docked in the shell's third column (Layout.svelte) while Search
     shows its picks. What shapes the picks, read at a glance; the rest is in Full insights. Without a profile
     it says what would build one (browse-noprofile.html, browse-nolibrary.html). -->
{#snippet tastePane()}
  <div class={["tastePane", searchSteer && "is-steered"]}>
    <h2 class="tasteTitle">{$_("ui_tasteProfile")}</h2>
    {#if searchTasteState === "profile" && searchTasteSourceLine}<p class="tasteSource">{searchTasteSourceLine}</p>{/if}
    {#if searchTasteState !== "profile"}
      <!-- browse-noprofile.html / browse-nolibrary.html: what builds the profile, no settings yet. -->
      {#snippet tasteTrackerNeed(lead: boolean)}
        <div class="tasteNeed">
          <Target size={16} aria-hidden="true" />
          <div>
            <p class="tasteNeedTitle">{$_("browse.taste.trackersTitle")}</p>
            <p class="tasteNeedBody">
              {#if activeContentType === "novels"}
                {lead ? $_("browse.taste.trackersStartNovels") : $_("browse.taste.trackersSharpenNovels")}
              {:else}
                {lead ? $_("browse.taste.trackersStart") : $_("browse.taste.trackersSharpen")}
              {/if}
            </p>
            <button type="button" class={["tasteNeedLink", lead && "is-accent"]} onclick={connectTrackerFromBrowse}>{$_("browse.taste.connectTracker")}</button>
          </div>
        </div>
      {/snippet}
      <p class="tasteLede">{searchTasteState === "empty" ? $_("browse.taste.emptyLede") : $_("browse.taste.unbuiltLede")}</p>
      {#if searchTasteState === "empty"}
        <p class="tasteLabel">{$_("browse.taste.seedLabel")}</p>
        <div class="tasteSeeds" role="group" aria-label={$_("browse.taste.seedLabel")}>
          {#each SEARCH_SEED_GENRES as tag (tag)}
            {@const picked = searchSeedGenres.includes(tag)}
            <button type="button" class={["tasteSeed", picked && "is-on"]} aria-pressed={picked} onclick={() => toggleSeedGenre(tag)}>
              {#if picked}<Check size={13} weight="bold" aria-hidden="true" />{/if}
              {tasteTagLabel(tag, currentAppLocale())}
            </button>
          {/each}
        </div>
        {#if !searchTrackerConnected}{@render tasteTrackerNeed(true)}{/if}
        <div class="tasteNeed">
          <Books size={16} aria-hidden="true" />
          <div>
            <p class="tasteNeedTitle">{$_("browse.taste.libraryTitle")}</p>
            <p class="tasteNeedBody">{$_("browse.taste.libraryEmpty")}</p>
            <button type="button" class="tasteNeedLink" onclick={() => setNavPage("library")}>{$_("browse.taste.importFiles")}</button>
          </div>
        </div>
      {:else}
        {#if searchUnanalyzedCount > 0}
          {@const duration = $_(searchAnalysisMinutes === 1 ? "common.minute" : "common.minutes", { values: { count: searchAnalysisMinutes } })}
          <div class="tasteNeed">
            <Books size={16} aria-hidden="true" />
            <div>
              <p class="tasteNeedTitle">{$_("browse.taste.libraryTitle")}</p>
              <p class="tasteNeedBody">
                {searchUnanalyzedCount === 1
                  ? $_("browse.taste.libraryPendingOne", { values: { duration } })
                  : $_("browse.taste.libraryPending", { values: { count: searchUnanalyzedCount, duration } })}
              </p>
              <button type="button" class="tasteNeedLink is-accent" disabled={searchAnalysisRequested} onclick={analyzeLibraryFromBrowse}>
                <Sparkle size={14} aria-hidden="true" />
                {searchAnalysisRequested ? $_("browse.taste.analyzingLibrary") : $_("browse.taste.analyzeLibrary")}
              </button>
            </div>
          </div>
        {/if}
        {#if !searchTrackerConnected}{@render tasteTrackerNeed(false)}{/if}
      {/if}
    {:else}
      {#if searchTasteSeeds.length > 0}
        <div class="tasteGroup">
          <p class="tasteLabel">{$_("browse.taste.shapedBy")}</p>
          <div class="tasteSeedCovers">
            {#each searchTasteSeeds as seed (seed.id)}
              <span class="tasteSeedCover" title={$_("browse.taste.seedScore", { values: { title: seed.title, score: seed.score } })}>
                <img src={resolveMangaCoverUrl(seed.cover, { context: "browse", persistence: "memory" })} alt={seed.title} loading="lazy" decoding="async" />
                <span class="tasteSeedScore"><Star size={11} weight="fill" aria-hidden="true" />{seed.score}</span>
              </span>
            {/each}
          </div>
        </div>
      {/if}

      <div class="tasteGroup">
        <p class="tasteLabel">{$_("browse.taste.genres")}</p>
        {#if searchTasteGenres.length > 0}
          <div class="tasteGenres" role="group" aria-label={$_("browse.taste.steerGroup")}>
            {#each searchTasteGenres as genre (genre.tag)}
              {@const on = searchSteer === genre.tag}
              <button
                type="button"
                class={["tasteGenre", on && "is-on"]}
                aria-pressed={on}
                title={on ? $_("browse.taste.steerAll") : $_("browse.taste.steerOnly", { values: { genre: genre.label } })}
                onclick={() => void steerSearchPicks(() => { searchSteerGenre = on ? null : genre.tag; })}
              >
                <span class="tasteGenreName">{genre.label}</span>
                <span class="tasteGenreBar" aria-hidden="true"><i style:width={`${genre.bar}%`}></i></span>
                <span class="tasteGenreShare">{genre.share}%</span>
              </button>
            {/each}
          </div>
        {:else}
          <p class="tasteNote">{$_("ui_noLibraryGenresYet")}</p>
        {/if}
      </div>

      {#if searchTasteFormats.length > 0}
        <div class="tasteGroup">
          <p class="tasteLabel">{$_("browse.taste.formats")}</p>
          <div class="tasteFormatStrip" aria-hidden="true">
            {#each searchTasteFormats as format (format.type)}<i style:flex-grow={format.share}></i>{/each}
          </div>
          <div class="tasteFormats">
            {#each searchTasteFormats as format (format.type)}
              <div><b>{format.share}%</b><span>{format.label}</span></div>
            {/each}
          </div>
        </div>
      {/if}

      {#if searchTasteSources.length > 0}
        <div class="tasteGroup tasteGroup--sources">
          <p class="tasteLabel">{$_("browse.taste.readsFrom")}</p>
          <div class="tasteSources">
            {#each searchTasteSources as source (source.name)}
              <div>
                <img src={resolveServiceIconUrl(source.iconUrl, { kind: source.kind })} alt="" onerror={(event) => applyServiceIconFallback(event, source.kind)} />
                <span class="tasteSourceName">{source.name}</span>
                <span class="tasteSourceShare">{source.share}%</span>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      {#if searchTasteShownLess.length > 0}
        <div class="tasteGroup" title={$_("browse.taste.shownLessHint")}>
          <p class="tasteLabel">{$_("browse.taste.shownLess")}</p>
          <p class="tasteLow">{searchTasteShownLess.join(", ")}</p>
        </div>
      {/if}

      <div class="tasteGroup">
        <div class="tasteOption" title={$_("browse.taste.showMineHint")}>
          <span>{$_("browse.taste.showMine")}</span>
          <Switch
            checked={searchIncludeLibrary}
            label={$_("browse.taste.showMine")}
            onchange={(next) => void steerSearchPicks(() => { searchIncludeLibrary = next; })}
          />
        </div>
        <button class="tasteLink" type="button" onclick={() => (isInsightsOpen = true)}>{$_("browse.taste.fullInsights")}</button>
      </div>

      {#if searchUnanalyzedCount > 0}
        <div class="tasteFoot">
          <span>
            {searchUnanalyzedCount === 1
              ? $_("browse.taste.unanalyzedOne")
              : $_("browse.taste.unanalyzed", { values: { count: searchUnanalyzedCount } })}
          </span>
          <button
            type="button"
            class="ep-ib ep-ib--sm tasteFootButton"
            title={$_("browse.taste.analyzeLibrary")}
            aria-label={$_("browse.taste.analyzeLibrary")}
            disabled={searchAnalysisRequested}
            onclick={analyzeLibraryFromBrowse}
          >
            <ArrowClockwise size={15} aria-hidden="true" />
          </button>
        </div>
      {/if}
    {/if}
  </div>
{/snippet}

<!-- A tracker's mark: the cover band's tile and Trending's score. -->
{#snippet trackerLogo(tracker: string)}
  {#if tracker === "anilist"}
    <!-- AniList Icon -->
    <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
      <path d="M24 17.53v2.421c0 .71-.391 1.101-1.1 1.101h-5l-.057-.165L11.84 3.736c.106-.502.46-.788 1.053-.788h2.422c.71 0 1.1.391 1.1 1.1v12.38H22.9c.71 0 1.1.392 1.1 1.101z" fill="#02a9ff"/>
      <path d="M11.034 2.947l6.337 18.104h-4.918l-1.052-3.131H6.019l-1.077 3.131H0L6.361 2.948h4.673zm-.66 10.96-1.69-5.014-1.541 5.015h3.23z" fill="#fff"/>
    </svg>
  {:else if tracker === "myanimelist"}
    <!-- MyAnimeList Icon -->
    <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
      <path d="M14.921 6.479c-.82 0-3.683 0-4.947 3.156-.662 1.652-.986 4.812.876 7.886l1.934-1.41s-.767-1.095-1.083-3.191h2.897l.022 3.19h2.604V8.835h-2.581v2.043l-2.46-.023s.413-2.408 2.877-2.336h2.454l-.572-2.04ZM0 6.528v9.624h2.348v-5.84l2.031 2.664 2.047-2.652v5.828h2.336V6.528H6.437L4.368 9.474 2.31 6.528Zm18.447.022v9.583h5.022L24 14.09h-3.232V6.55Z" fill="#fff"/>
    </svg>
  {:else if tracker === "kitsu"}
    <!-- Kitsu Icon -->
    <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
      <path d="M1.429 5.441a12.478 12.478 0 0 0 1.916 2.056c.011.011.022.011.022.022.452.387 1.313.947 1.937 1.173 0 0 3.886 1.496 4.091 1.582a1.4 1.4 0 0 0 .237.075.694.694 0 0 0 .808-.549c.011-.065.022-.172.022-.248V5.161c.011-.667-.205-1.679-.398-2.239 0-.011-.011-.022-.011-.032A11.979 11.979 0 0 0 8.824.36L8.781.285a.697.697 0 0 0-.958-.162c-.054.032-.086.075-.129.119L7.608.36a4.743 4.743 0 0 0-.786 3.412 8.212 8.212 0 0 0-.775.463c-.043.032-.42.291-.71.56A4.803 4.803 0 0 0 1.87 4.3c-.043.011-.097.021-.14.032-.054.022-.107.043-.151.076a.702.702 0 0 0-.193.958l.043.075zM8.222 1.07c.366.614.678 1.249.925 1.917-.495.086-.98.215-1.453.388a3.918 3.918 0 0 1 .528-2.305zM4.658 5.463a7.467 7.467 0 0 0-.893 1.216 11.68 11.68 0 0 1-1.453-1.55 3.825 3.825 0 0 1 2.346.334zm13.048-.302a7.673 7.673 0 0 0-2.347-.474 7.583 7.583 0 0 0-3.811.818l-.215.108v3.918c0 .054 0 .258-.032.431a1.535 1.535 0 0 1-.646.98 1.545 1.545 0 0 1-1.152.247 2.618 2.618 0 0 1-.409-.118 747.6 747.6 0 0 1-3.402-1.313 8.9 8.9 0 0 0-.323-.129 30.597 30.597 0 0 0-3.822 3.832l-.075.086a.698.698 0 0 0 .538 1.098.676.676 0 0 0 .42-.118c.011-.011.022-.022.043-.032 1.313-.947 2.756-1.712 4.284-2.325a.7.7 0 0 1 .818.13.704.704 0 0 1 .054.915l-.237.388a20.277 20.277 0 0 0-1.97 4.306l-.032.129a.646.646 0 0 0 .108.538.713.713 0 0 0 .549.301.657.657 0 0 0 .42-.118c.054-.043.108-.086.151-.14l.043-.065a18.95 18.95 0 0 1 1.765-2.153 20.156 20.156 0 0 1 10.797-6.018c.032-.011.065-.011.097-.011.237.011.42.215.409.452a.424.424 0 0 1-.344.398c-3.908.829-10.948 5.469-8.483 12.208.043.108.075.172.129.269a.71.71 0 0 0 .538.301.742.742 0 0 0 .657-.398c.398-.754 1.152-1.593 3.326-2.497 6.061-2.508 7.062-6.093 7.17-8.364v-.129a7.716 7.716 0 0 0-5.016-7.451zm-6.083 17.762c-.56-1.669-.506-3.283.151-4.823 1.26 2.035 3.456 2.207 3.456 2.207-2.25.937-3.133 1.863-3.607 2.616z" fill="#fff"/>
    </svg>
  {:else if tracker === "mangaupdates"}
    <!-- MangaUpdates Icon -->
    <svg viewBox="0 0 24 24" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
      <path d="M4.5 0C2.02 0 0 2.02 0 4.5v15C0 21.98 2.02 24 4.5 24h15c2.48 0 4.5-2.02 4.5-4.5v-15C24 2.02 21.98 0 19.5 0Zm0 1.5h15c1.675 0 3 1.325 3 3v15c0 1.675-1.325 3-3 3h-15c-1.675 0-3-1.325-3-3v-15c0-1.675 1.325-3 3-3zm12.791.595c-.475 0-.87.132-1.187.401-.3.253-.552.587-.758 1-.222.443-.39.901-.501 1.376-.111.475-.228.944-.355 1.403-.412 1.568-.84 3.127-1.283 4.68a36.509 36.509 0 0 1-1.64 4.56 35.575 35.575 0 0 1-1.093-5.059 37.104 37.104 0 0 1-.355-5.156c0-.206.015-.402.047-.592.032-.206.047-.412.047-.618a1.385 1.385 0 0 0-.689-1.236 2.084 2.084 0 0 0-.688-.308c-.253-.08-.5-.12-.738-.12-.333 0-.641.071-.926.214a2.9 2.9 0 0 0-.759.547 3.62 3.62 0 0 0-.548.783 3.629 3.629 0 0 0-.307.879 35.408 35.408 0 0 0-.405 2.115c-.095.696-.245 1.4-.45 2.112a51.043 51.043 0 0 1-.786 2.353c-.285.84-.563 1.687-.832 2.543-.27.854-.499 1.708-.689 2.563-.19.84-.284 1.632-.284 2.376 0 .349.023.698.07 1.046.064.333.176.633.335.902.158.27.372.484.641.642.27.174.608.26 1.02.26.443 0 .785-.116 1.022-.354.253-.221.437-.54.548-.952.143-.555.214-1.11.214-1.664.016-.57.061-1.13.14-1.685.096-.76.261-1.496.499-2.209.253-.712.538-1.426.855-2.138.238.903.493 1.789.762 2.66.285.871.53 1.76.735 2.663.08.333.15.671.214 1.02.063.332.15.666.26.999.143.443.365.845.666 1.21.3.364.706.547 1.213.547.316 0 .64-.048.972-.143.349-.08.65-.23.903-.451.11-.095.215-.238.31-.428s.182-.397.261-.618a6.432 6.432 0 0 0 .38-1.187c.096-.364.182-.736.262-1.116.079-.38.173-.752.284-1.116.126-.444.27-.88.427-1.307.175-.443.35-.879.525-1.306.222-.587.428-1.18.618-1.782.19-.602.37-1.206.545-1.807.19.76.317 1.519.38 2.279.064.76.102 1.53.118 2.306l.097 2.302c.047.76.149 1.522.307 2.283.095.459.268.846.522 1.163.269.316.659.474 1.166.474.412 0 .743-.094.996-.284.253-.19.452-.427.595-.712.142-.285.236-.604.284-.952.047-.347.073-.688.073-1.02v-.002c0-1.013-.079-2.008-.237-2.989a39.692 39.692 0 0 0-.548-2.994 39.075 39.075 0 0 1-.642-3.516 29.924 29.924 0 0 1-.214-3.565c0-.253.01-.498.027-.735.031-.254.047-.506.047-.76 0-.347-.08-.633-.238-.855a1.46 1.46 0 0 0-.57-.547 2.233 2.233 0 0 0-.81-.285 3.931 3.931 0 0 0-.855-.093z" fill="#fff"/>
    </svg>
  {:else if tracker === "bangumi"}
    <!-- Bangumi Icon -->
    <svg viewBox="0 0 362 410" class="source-metric-flag-img" xmlns="http://www.w3.org/2000/svg">
      <path d="M284.083 6.56177C285.982 3.84619 289.723 3.18424 292.438 5.08325C295.154 6.9823 295.816 10.7232 293.917 13.4387L209.476 134.189C209.505 134.201 209.535 134.213 209.564 134.225C216.298 137.014 222.416 141.103 227.569 146.256C229.071 147.758 230.483 149.343 231.798 151H332C348.569 151 362 164.432 362 181V346C362 362.569 348.568 376 332 376H175.275L133.035 407.974C129.358 410.756 124.255 410.665 120.681 407.751C117.107 404.837 115.989 399.856 117.975 395.695L127.37 376H44C19.6996 376 0.000189693 356.301 0 332V181C0 164.432 13.4315 151 30 151H144.853C146.168 149.343 147.579 147.758 149.081 146.256C153.375 141.962 158.338 138.407 163.769 135.728L45.2051 14.1897C42.8914 11.8178 42.9388 8.01922 45.3105 5.70532C47.6826 3.39156 51.481 3.43886 53.7949 5.81079L176.243 131.331C180.2 130.449 184.252 130 188.325 130C191.323 130 194.309 130.243 197.255 130.723L284.083 6.56177ZM127 400L158.707 376H138.449L127 400ZM44 167C36.268 167 30 173.268 30 181V332C30.0002 339.732 36.2681 346 44 346H332C339.732 346 346 339.732 346 332V181C346 173.268 339.732 167 332 167H44Z" fill="#ff3599"/>
      <path d="M332 167C339.732 167 346 173.268 346 181V332C346 339.732 339.732 346 332 346H198.34L127 400L152.762 346H44C36.268 346 30 339.732 30 332V181C30 173.268 36.268 167 44 167H332Z" fill="white"/>
      <path d="M220 232C221.437 232 222.764 232.771 223.476 234.02C224.187 235.268 224.174 236.803 223.441 238.039L191.441 292.039C190.721 293.255 189.413 294 188 294C186.587 294 185.279 293.255 184.559 292.039L152.559 238.039C151.826 236.803 151.813 235.268 152.524 234.02C153.236 232.771 154.563 232 156 232H220ZM312 279C314.209 279 316 280.791 316 283C316 285.209 314.209 287 312 287H248.5C246.291 287 244.5 285.209 244.5 283C244.5 280.791 246.291 279 248.5 279H312ZM127.5 278.5C129.709 278.5 131.5 280.291 131.5 282.5C131.5 284.709 129.709 286.5 127.5 286.5H64C61.7909 286.5 60 284.709 60 282.5C60 280.291 61.7909 278.5 64 278.5H127.5ZM188 282.153L212.979 240H163.021L188 282.153ZM312 265C314.209 265 316 266.791 316 269C316 271.209 314.209 273 312 273H248.5C246.291 273 244.5 271.209 244.5 269C244.5 266.791 246.291 265 248.5 265H312ZM127.5 264.5C129.709 264.5 131.5 266.291 131.5 268.5C131.5 270.709 129.709 272.5 127.5 272.5H64C61.7909 272.5 60 270.709 60 268.5C60 266.291 61.7909 264.5 64 264.5H127.5ZM310.498 207.793C312.546 206.963 314.877 207.951 315.707 209.998C316.537 212.046 315.549 214.377 313.502 215.207L264.65 235L313.502 254.793C315.549 255.623 316.537 257.954 315.707 260.002C314.877 262.049 312.546 263.037 310.498 262.207L252.498 238.707C250.988 238.095 250 236.629 250 235C250 233.371 250.988 231.905 252.498 231.293L310.498 207.793ZM60.293 209.498C61.1225 207.451 63.4545 206.463 65.502 207.293L123.502 230.793C125.012 231.405 126 232.871 126 234.5C126 236.129 125.012 237.595 123.502 238.207L65.502 261.707C63.4545 262.537 61.1225 261.549 60.293 259.502C59.4634 257.454 60.4506 255.123 62.498 254.293L111.35 234.5L62.498 214.707C60.4506 213.877 59.4634 211.546 60.293 209.498Z" fill="#ff3599"/>
    </svg>
  {:else if tracker === "hardcover"}
    <img src={hardcoverLogo} alt="" class="source-metric-flag-img" />
  {:else}
    <!-- Fallback Icon -->
    <svg viewBox="0 0 24 24" class="source-metric-flag-img" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 6.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5L12 6.5z" fill="#fff"/>
    </svg>
  {/if}
{/snippet}

<!-- browse.html .cover .band: the first matched tracker's score across the cover foot. -->
{#snippet trackerBand(info: TrackerBandInfo)}
  <div class="source-metric-banner" aria-label={$_("ui_trackerRatingBanner")} title={trackerBandTitle(info)}>
    <!-- browse-search.html .band .stk: the other trackers peek from behind the scoring mark, the nearer one on top. -->
    <span class="source-metric-stack" style:--n={info.also?.length ?? 0}>
    {#if info.also?.[1]}
      <i class="source-metric-also is-far" aria-hidden="true" style:background-color={getTrackerBgColor(info.also[1])}></i>
    {/if}
    {#if info.also?.[0]}
      <i class="source-metric-also is-near" aria-hidden="true" style:background-color={getTrackerBgColor(info.also[0])}></i>
    {/if}
    <span
      class="source-metric-flag"
      aria-label={info.tracker}
      style="background-color: {getTrackerBgColor(info.tracker)};"
    >
      {@render trackerLogo(info.tracker)}
    </span>
    </span>
    <div class="source-metric-pill has-flag">
      <span class="source-metric-downloaded has-flag pill-only" aria-label={$_("ui_score")}>
        <span class="source-metric-score-val">{info.score}</span>
        <!-- Golden Star Icon -->
        <svg viewBox="0 0 24 24" class="source-metric-star-img" fill="#ffb800" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>
        </svg>
      </span>
    </div>
  </div>
{/snippet}

<!-- browse-discover-v2.html .xt: a source's, extension's or tracker's 16px mark. -->
{#snippet discoverIcon(url: string | null, kind: "source" | "extension" | "tracker")}
  <img class="xt" src={resolveServiceIconUrl(url, { kind })} alt="" loading="lazy" decoding="async" onerror={(event) => applyServiceIconFallback(event, kind)} />
{/snippet}

<!-- .m .xs: in the mixed feed a caption leads with the marks of the sources that carry the work. -->
{#snippet discoverIcons(work: DiscoverWork)}
  {@const sources = discoverTileSources(work)}
  {#if sources.length > 0}
    <span class="xs" title={formatAppList(sources.map(sourceNameWithoutLanguage))}>
      {#each sources.slice(0, 3) as source (source.id)}
        {@render discoverIcon(source.iconUrl, source.contentKind === "novels" ? "extension" : "source")}
      {/each}
    </span>
  {/if}
{/snippet}

<!-- A Discover tile is a search result's card (.kwCard): the cover with its score band and Add, then the title
     on two lines and one caption line. -->
{#snippet discoverMangaTile(m: Manga, mixed: boolean)}
  {@const band = discoverShowScores ? discover_trackerBands.get(recommendationTitleKey(m.title, "manga")) : undefined}
  {@const caption = discoverMangaCaption(m)}
  <div class="kwCard">
    <button class="n-library-card" type="button" onclick={() => showQuickPreview(m)}>
      <div class="card-cover-container">
        <div class="n-library-card__cover">
          <img src={resolveMangaCoverUrl(m, { context: "browse", persistence: m.inLibrary ? "persistent" : "memory", cacheGeneration: store.libraryCoverCacheGeneration })} alt={m.title} loading="lazy" decoding="async" />
        </div>
        {#if band}{@render trackerBand(band)}{/if}
        {#if m.inLibrary}{@render inLibraryMark()}{/if}
      </div>
      <div class="n-library-card__info">
        <p class="n-library-card__title">{m.title}</p>
        <div class="n-library-card__meta">
          <span class="discoverCaption">{#if mixed}{@render discoverIcons(m)}{/if}{#if caption.lead}<b>{caption.lead}</b>{#if caption.rest}{` · ${caption.rest}`}{/if}{:else}{caption.rest}{/if}</span>
        </div>
      </div>
    </button>
    {#if !m.inLibrary}
      <button class="kwAdd" type="button" aria-label={`${$_("ui_addToLibrary")}: ${m.title}`} title={$_("ui_addToLibrary")} disabled={kw_addingId === m.id} onclick={() => addKeywordMangaToLibrary(m)}><Plus size={16} weight="bold" aria-hidden="true" /></button>
    {/if}
  </div>
{/snippet}

{#snippet discoverNovelTile(result: NovelSourceSearchResult, mixed: boolean)}
  {@const inLibrary = Boolean(novelLibraryState && isNovelInLibrary(novelLibraryState, createNovelLibraryId(result.sourceId, result.path)))}
  {@const source = discoverSourceById.get(result.sourceId)}
  <div class="kwCard">
    <button class="n-library-card" type="button" disabled={src_openingNovelPath !== null} onclick={() => openDiscoverNovel(result)}>
      <div class="card-cover-container">
        <div class="n-library-card__cover">
          {#if result.coverUrl}
            <img src={resolveMangaCoverUrl(result.coverUrl, { context: "browse", persistence: "memory" })} alt={result.title} loading="lazy" decoding="async" />
          {:else}
            <div class="coverFallback">{$_("ui_book")}</div>
          {/if}
        </div>
        {#if inLibrary}{@render inLibraryMark()}{/if}
      </div>
      <div class="n-library-card__info">
        <p class="n-library-card__title">{result.title}</p>
        <div class="n-library-card__meta">
          <span class="discoverCaption">{#if mixed}{@render discoverIcons(result)}{/if}{src_openingNovelPath === result.path ? $_("ui_opening") : source ? sourceNameWithoutLanguage(source) : $_("ui_book")}</span>
        </div>
      </div>
    </button>
  </div>
{/snippet}

{#snippet discoverSkeleton(count: number)}
  <div class="dgrid dmix" aria-busy="true">
    {#each Array(count) as _, i (i)}
      <div class="skCard"><div class="skeleton skCover"></div><div class="skeleton skTitle"></div></div>
    {/each}
  </div>
{/snippet}

<!-- Empty and error states read as Search's (states.html .st): icon, title, one line, no frame. -->
{#snippet discoverState(icon: "error" | "search_off", title: string, body: string)}
  <div class="kwState dstate" role="status">
    <span class="kwState__ic" aria-hidden="true">{#if icon === "error"}<WarningCircle size={22} />{:else}<MagnifyingGlass size={22} />{/if}</span>
    <h3>{title}</h3>
    <p>{body}</p>
  </div>
{/snippet}

{#snippet sourceGapState()}
  <div class="kwState dstate" role="status">
    <span class="kwState__ic" aria-hidden="true">{#if sourceGap === "novels"}<PuzzlePiece size={22} />{:else}<FunnelSimple size={22} />{/if}</span>
    {#if sourceGap === "adult"}
      {@const names = Array.from(new Set(allSources.map((source) => source.name)))}
      <h3>{$_("browse_gap_adultTitle")}</h3>
      <p>{names.length === 1 ? $_("browse_gap_adultBodyOne", { name: names[0] }) : $_("browse_gap_adultBody", { count: names.length })}</p>
      <button class="ep-btn" type="button" onclick={() => updateSettings({ showNsfw: true })}>{$_("sources.adult.show")}</button>
    {:else if sourceGap === "language"}
      <h3>{$_("browse_empty_languageFilter")}</h3>
      <p>{$_("browse_empty_languageFilterHint")}</p>
    {:else}
      <h3>{$_("browse_gap_novelsTitle")}</h3>
      <p>{$_("browse_gap_novelsBody")}</p>
      <button class="ep-btn" type="button" onclick={() => selectBrowseTab("source")}>{$_("browse_gap_openSources")}</button>
    {/if}
  </div>
{/snippet}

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

    <!-- The page's local search sits at the right end of the title row, centred on it (DESIGN.md › Browse). -->
    {#if browseHeaderSearchPlaceholder}
      <label class="browseHeaderSearch">
        <MagnifyingGlass size={14} weight="regular" aria-hidden="true" />
        <input
          bind:this={browseSearchInput}
          value={searchQuery}
          enterkeyhint="search"
          aria-label={browseHeaderSearchPlaceholder}
          placeholder={browseHeaderSearchPlaceholder}
          oninput={(event) => handleTopbarSearchInput((event.currentTarget as HTMLInputElement).value)}
          onkeydown={(event) => event.key === "Enter" && activeBrowseTab === "keyword" && handleSearch(searchQuery)}
        />
        {#if searchQuery}
          <button
            class="browseHeaderSearchClear"
            type="button"
            aria-label={$_("ui_clearSearch")}
            title={$_("ui_clearSearch")}
            onclick={() => handleTopbarSearchInput("")}
          >
            <X size={13} weight="regular" aria-hidden="true" />
          </button>
        {/if}
      </label>
    {/if}

    {#if activeBrowseTab !== "source"}
      <div class="browseTabRow browseSubtabs">
        <div class="browseTabs" aria-label={$_("browse.views")}>
          <button class="browseHeaderTab browseSubtab" class:browseSubtabActive={activeBrowseTab === "keyword"} class:is-active={activeBrowseTab === "keyword"} aria-pressed={activeBrowseTab === "keyword"} onclick={() => selectBrowseTab("keyword")}>
            {browseTabLabel("keyword")}
          </button>
          <button class="browseHeaderTab browseSubtab" class:browseSubtabActive={activeBrowseTab === "browse"} class:is-active={activeBrowseTab === "browse"} aria-pressed={activeBrowseTab === "browse"} onclick={() => selectBrowseTab("browse")}>
            {browseTabLabel("browse")}
          </button>
        </div>
      </div>
    {/if}
  </div>

  {#if activeBrowseTab === "keyword"}
    {#if !kw_submitted}
      <!-- browse-foryou.html: the picks, each section in the form that suits it. The Taste profile docks in the
           shell's third column (tastePane); the filter line's last button hides and shows it. -->
      <section class="searchLanding" bind:this={searchLandingEl} onscroll={handleSearchLandingScroll}>
        <main class="searchMainColumn">
          <p class="searchSrOnly" role="status">{searchHeroStatusText}</p>
          {#if searchViewSections.length > 0 || presentation === "page"}
            <div class="searchPicks">
              <div class="searchPickFilters" role="group" aria-label={$_("browse.search.title")} data-overflowing={searchPicksOverflowing || undefined} {@attach watchPicksOverflow(searchViewSections.length)}>
                {#if searchViewSections.length > 0}
                  <button type="button" aria-pressed={!activeSearchSection} onclick={() => void steerSearchPicks(() => { searchSectionFilter = null; })}>
                    {searchTasteState === "profile" ? $_("browse.search.allPicks") : $_("browse.search.all")}
                  </button>
                  {#each searchViewSections as section (section.key)}
                    <button type="button" aria-pressed={activeSearchSection?.key === section.key} onclick={() => void steerSearchPicks(() => { searchSectionFilter = section.key; })}>
                      {recommendationSectionShort(section)}
                    </button>
                  {/each}
                {/if}
              </div>
              <div class="searchPicksEnd">
                {#if searchSteer && !(presentation === "page" && shellPane.open)}
                  <!-- browse-foryou.html .st: with the pane hidden, the steering genre stays in sight. -->
                  <span class="searchSteerChip">
                    <b>{tasteTagLabel(searchSteer, currentAppLocale())}</b>
                    <span class="searchSteerCount">
                      {searchSteeredCount === 1 ? $_("browse.taste.picksOne") : $_("browse.taste.picks", { values: { count: searchSteeredCount } })}
                    </span>
                    <button type="button" class="ep-ib searchSteerClear" title={$_("browse.taste.steerAll")} aria-label={$_("browse.taste.steerAll")} onclick={() => void steerSearchPicks(() => { searchSteerGenre = null; })}>
                      <X size={14} aria-hidden="true" />
                    </button>
                  </span>
                {/if}
                {#if presentation === "page"}
                  <button
                    type="button"
                    class="ep-ib searchPaneToggle"
                    aria-pressed={shellPane.open}
                    aria-label={$_("ui_tasteProfile")}
                    title={shellPane.open ? $_("browse.taste.hide") : $_("browse.taste.show")}
                    onclick={() => shellPane.toggle()}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M4.5 4.5v15M8.5 7.5h10M8.5 12h7M8.5 16.5h4" />
                    </svg>
                  </button>
                {/if}
              </div>
            </div>
          {/if}

          {#if searchRecommendationHydrating}
            <div class="searchRecommendationSkeleton" role="status">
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
          {:else if searchEmptyStateMessage && sourceGap}
            {@render sourceGapState()}
          {:else if searchEmptyStateMessage}
            {#if setupState && setupState.kind !== "ready"}
              <SetupStatusCard
                state={setupState}
                surface="search"
                onAddManually={openRepoManagerFlow}
                onOpenExtensions={() => selectBrowseTab("source")}
                onRetry={refreshSetupState}
              />
            {:else}
              <NocturneState
                tone="info"
                icon="search"
                eyebrow={$_("browse.search.statusEyebrow")}
                title={$_("browse.search.recommendationsUnavailable")}
                body={searchEmptyStateMessage}
              />
            {/if}
          {:else}
            {#each visibleSearchSections as section (section.key)}
              {@const form = searchSectionForm(section.key)}
              {@const sectionTitle = recommendationSectionTitle(section)}
              <section class={["searchRecommendationSection", `is-${form}`]}>
                <div class="searchRecommendationHeader" data-flip={`h:${section.key}`}>
                  <div>
                    <h3>{sectionTitle}</h3>
                    <p>{recommendationSectionReason(section)}</p>
                  </div>
                  {#if form !== "grid" && (section.items.length > 0 || canLoadSearchSectionMore(section.key))}
                    <div class="searchRailControls" aria-label={$_("recommendations.rail.controls", { values: { title: sectionTitle } })}>
                      <button type="button" aria-label={$_("recommendations.rail.previous", { values: { title: sectionTitle } })} onclick={() => scrollSearchSection(section.key, -1)}>
                        <CaretLeft size={15} aria-hidden="true" />
                      </button>
                      <button type="button" aria-label={$_("recommendations.rail.next", { values: { title: sectionTitle } })} onclick={() => section.items.length > 0 ? advanceSearchSection(section.key) : loadMoreSearchRecommendations(section.key)}>
                        <CaretRight size={15} aria-hidden="true" />
                      </button>
                    </div>
                  {/if}
                </div>
                {#if section.items.length > 0 && form === "rank"}
                  <!-- browse-foryou.html .rank: Trending as a ranked list, three rows deep, read across. -->
                  <div
                    class="searchRankList"
                    style:--search-rank-rows={Math.min(3, section.items.length)}
                    data-search-row={section.key}
                    data-flip-clip
                    use:railScroll
                    aria-busy={isSearchSectionLoadingMore(section.key)}
                    onscroll={(event) => handleSearchRailScroll(section.key, event)}
                  >
                    {#each section.items as item, itemIndex (item.candidate.id)}
                      {@const rankOwned = searchPickOwned(item)}
                      {@const rankInfo = rankOwned ? null : getRecommendationBannerInfo(item)}
                      <button type="button" class="searchRankRow" data-flip={`${section.key}:${item.candidate.id}`} onclick={() => openSearchRecommendation(item)}>
                        <span class="searchRankNumber">{itemIndex + 1}</span>
                        <span class="searchRankCover">
                          {#if hasSearchCover(item.candidate)}
                            <img
                              src={resolveMangaCoverUrl(item.candidate.coverUrl, { context: "browse", persistence: "memory" })}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              fetchpriority="low"
                              onerror={() => markSearchCoverFailed(item.candidate)}
                            />
                          {/if}
                        </span>
                        <span class="searchRankText">
                          <span class="searchRankTitle">{item.candidate.title}</span>
                          <span class="searchRankMeta">{searchRankCaption(item)}</span>
                        </span>
                        {#if rankOwned}
                          <span class="searchRankOwned" role="img" aria-label={$_("detail_status_inLibrary")} title={$_("detail_status_inLibrary")}><Check size={14} weight="bold" aria-hidden="true" /></span>
                        {:else if rankInfo}
                          <span class="searchRankScore" title={trackerBandTitle(rankInfo)}>
                            <i aria-hidden="true" style:background-color={getTrackerBgColor(rankInfo.tracker)}>{@render trackerLogo(rankInfo.tracker)}</i>
                            {rankInfo.score}
                          </span>
                        {/if}
                      </button>
                    {/each}
                  </div>
                {:else if section.items.length > 0}
                  {@const days = form === "days" ? searchFreshDays(section.items) : null}
                  <div
                    class={[
                      "searchRecommendationRow",
                      form === "grid" && "searchRecommendationRow--grid",
                      form === "lead" && "searchRecommendationRow--lead",
                      days && "searchRecommendationRow--days",
                    ]}
                    data-search-row={section.key}
                    data-flip-clip
                    use:railScroll
                    aria-busy={isSearchSectionLoadingMore(section.key)}
                    onscroll={(event) => handleSearchRailScroll(section.key, event)}
                  >
                    {#each section.items as item, itemIndex (item.candidate.id)}
                      {@const bannerInfo = getRecommendationBannerInfo(item)}
                      {@const owned = searchPickOwned(item)}
                      {@const addable = !owned && searchMangaByCandidateId.has(item.candidate.id)}
                      <!-- browse-foryou.html .tl: the cover button and its Add side by side, never one inside the other. -->
                      <div
                        class={["searchCard", days && days[itemIndex] !== days[itemIndex + 1] && "is-dayEnd"]}
                        data-flip={`${section.key}:${item.candidate.id}`}
                      >
                      <button class="n-library-card" type="button" onclick={() => openSearchRecommendation(item)}>
                        {#if days}
                          <!-- browse-foryou.html .days .dl: the day opens over its first cover; a hairline runs to the next day. -->
                          <span class="searchDayLabel">{days[itemIndex] !== days[itemIndex - 1] ? days[itemIndex] : ""}</span>
                        {/if}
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
                            {@render trackerBand(bannerInfo)}
                          {/if}
                          {#if owned}{@render inLibraryMark()}{/if}
                        </div>
                        <div class="n-library-card__info">
                          <p class="n-library-card__title">{item.candidate.title}</p>
                          <div class="n-library-card__meta">
                            <span class="n-library-card__author">{searchCardCaption(section.key, item)}</span>
                          </div>
                        </div>
                      </button>
                      {#if addable}
                        <button
                          class="kwAdd"
                          type="button"
                          aria-label={`${$_("ui_addToLibrary")}: ${item.candidate.title}`}
                          title={$_("ui_addToLibrary")}
                          disabled={searchAddingId === item.candidate.id}
                          onclick={() => void addSearchPickToLibrary(item)}
                        >
                          <Plus size={16} weight="bold" aria-hidden="true" />
                        </button>
                      {/if}
                      </div>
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
                    eyebrow={sectionTitle}
                    title={$_("ui_noMatchingPicksYet")}
                    body={activeContentType === "novels" ? $_("browse_noNewMatchesNovels") : $_("browse_noNewMatchesManga")}
                  />
                {/if}
              </section>
            {/each}
          {/if}
        </main>
      </section>
    {:else}
      <!-- browse-search.html: a source filter line with counts, then the results grouped by source, no boxes. -->
      <section class="kwPanel" aria-label={$_("browse.tabs.search")}>
        {#if loadingSources}
          <div class="kwLoading" role="status" aria-label={$_("ui_loading")}>
            <svg width="18" height="18" viewBox="0 0 256 256" fill="currentColor" class="anim-spin" aria-hidden="true">
              <path d="M232,128a104,104,0,0,1-208,0c0-41,23.81-78.36,60.66-95.27a8,8,0,0,1,6.68,14.54C60.15,61.59,40,93.27,40,128a88,88,0,0,0,176,0c0-34.73-20.15-66.41-51.34-80.73a8,8,0,0,1,6.68-14.54C208.19,49.64,232,87,232,128Z"/>
            </svg>
          </div>
        {:else if kw_submitted && sourceGap}
          {@render sourceGapState()}
        {:else if kw_submitted && (
          (activeContentType === "novels" && kw_visibleNovelSourceCount === 0)
          || (activeContentType === "manga" && kw_visibleMangaSourceCount === 0)
        )}
          <div class="kwState" role="status">
            <span class="kwState__ic" aria-hidden="true"><MagnifyingGlass size={22} /></span>
            <h3>{activeContentType === "novels" ? $_("browse.search.noNovelData") : $_("browse.search.noMangaData")}</h3>
            <p>{$_("browse.search.noKeywordResultsBody")}</p>
          </div>
        {:else}
          <div class="kwSub">
            <div class="kwFilter" role="group" aria-label={$_("detail_fields_source")}>
              <button type="button" aria-pressed={!kw_sourceFilter} onclick={() => selectKeywordSource(null)}>{$_("ui_allSources")}</button>
              {#each kw_groups as group (group.key)}
                <button type="button" aria-pressed={kw_sourceFilter === group.key} onclick={() => selectKeywordSource(group.key)}>
                  {group.name}
                  {#if !group.loading && !group.error}<b>{group.count}</b>{/if}
                </button>
              {/each}
            </div>
            {#if kw_scopeCount > 0}
              <span class="kwTotal">{kw_scopeCount === 1 ? $_("browse_search_resultCountOne") : $_("browse_search_resultCount", { count: kw_scopeCount })}</span>
            {/if}
          </div>

          {#if kw_scopeDone && kw_scopeCount === 0}
            <div class="kwState" role="status">
              <span class="kwState__ic" aria-hidden="true"><MagnifyingGlass size={22} /></span>
              <h3>{$_("browse.source.noResultsFor", { query: kw_submitted })}</h3>
              <p>{$_("browse.search.noKeywordResultsBody")}</p>
            </div>
          {/if}

          {#if kw_scopeGroups.length > 0 && kw_pendingNames.length === kw_scopeGroups.length}
            <div class="kwRow kwRowSkeleton" aria-hidden="true">
              {#each Array(KW_ROW_COLUMNS) as _, i (i)}
                <div class="skCard">
                  <div class="skeleton skCover"></div>
                  <div class="skeleton skTitle"></div>
                </div>
              {/each}
            </div>
          {/if}

          {#if activeContentType === "novels"}
            {#each kw_novelResults as { source, novels, loading, error } (source.pluginId)}
              {#if kwShowsGroup(source.pluginId, loading, novels.length, error)}
                {@const expanded = kw_sourceFilter === source.pluginId}
                <section class="kwGroup">
                  <div class="kwGroupHead">
                    <h3><span class="kwGroupName">{source.name}</span><LangFlag lang={source.lang} /></h3>
                    {#if !error}
                      <span class="kwCount">{novels.length === 1 ? $_("browse_search_resultCountOne") : $_("browse_search_resultCount", { count: novels.length })}</span>
                    {/if}
                    {#if !error && !expanded && novels.length > KW_ROW_COLUMNS}
                      <button class="kwSeeAll" type="button" onclick={() => selectKeywordSource(source.pluginId)}>{$_("browse_search_seeAll")}</button>
                    {/if}
                  </div>
                  {#if error}
                    <p class="kwError"><WarningCircle size={16} aria-hidden="true" />{$_("ui_couldNotLoadThisNovelSource")}</p>
                    <p class="kwErrorBody">{readableErrorText(error)}</p>
                  {:else}
                    <div
                      class="kwRow"
                      class:is-expanded={expanded}
                      data-keyword-source-row={source.pluginId}
                      data-keyword-expanded={expanded ? "" : undefined}
                      use:railScroll
                    >
                      {#each novels.slice(0, (store.settings.renderLimit ?? 48)) as result (`${result.sourceId}:${result.path}`)}
                        {@const match = kwTitleMatch(result.title)}
                        <div class="kwCard">
                          <button
                            class="n-library-card"
                            data-browse-result-key={`${result.sourceId}:${result.path}`}
                            disabled={src_openingNovelPath !== null}
                            onclick={() => openNovelSourceResult(source, result)}
                            onkeydown={handleKeywordResultKeydown}
                          >
                            <div class="card-cover-container">
                              <div class="n-library-card__cover">
                                {#if result.coverUrl}
                                  <img src={resolveMangaCoverUrl(result.coverUrl, { context: "browse", persistence: "memory" })} alt={result.title} loading="lazy" decoding="async" />
                                {:else}
                                  <div class="coverFallback">{$_("ui_book")}</div>
                                {/if}
                              </div>
                              {#if novelLibraryState && isNovelInLibrary(novelLibraryState, createNovelLibraryId(result.sourceId, result.path))}{@render inLibraryMark()}{/if}
                            </div>
                            <div class="n-library-card__info">
                              <p class="n-library-card__title">{#if match}{match.before}<mark class="kwMark">{match.hit}</mark>{match.after}{:else}{result.title}{/if}</p>
                              <div class="n-library-card__meta">
                                {#if src_openingNovelPath === result.path}
                                  <span class="discoverCaption">{$_("ui_opening")}</span>
                                {/if}
                              </div>
                            </div>
                          </button>
                        </div>
                      {/each}
                    </div>
                  {/if}
                </section>
              {/if}
            {/each}
          {:else}
            {#each kw_results as { source, mangas, loading, error } (source.id)}
              {@const visibleMangas = mangas.filter(shouldShowCatalogManga)}
              {#if kwShowsGroup(source.id, loading, visibleMangas.length, error)}
                {@const expanded = kw_sourceFilter === source.id}
                <section class="kwGroup">
                  <div class="kwGroupHead">
                    <h3><span class="kwGroupName">{source.displayName}</span><LangFlag lang={source.lang} /></h3>
                    {#if !error}
                      <span class="kwCount">{visibleMangas.length === 1 ? $_("browse_search_resultCountOne") : $_("browse_search_resultCount", { count: visibleMangas.length })}</span>
                    {/if}
                    {#if !error && !expanded && visibleMangas.length > KW_ROW_COLUMNS}
                      <button class="kwSeeAll" type="button" onclick={() => selectKeywordSource(source.id)}>{$_("browse_search_seeAll")}</button>
                    {/if}
                  </div>
                  {#if error}
                    <p class="kwError"><WarningCircle size={16} aria-hidden="true" />{$_("ui_couldNotLoadThisMangaSource")}</p>
                    <p class="kwErrorBody">{readableErrorText(error)}</p>
                  {:else}
                    <div
                      class="kwRow"
                      class:is-expanded={expanded}
                      data-keyword-source-row={source.id}
                      data-keyword-expanded={expanded ? "" : undefined}
                      use:railScroll
                    >
                      {#each visibleMangas.slice(0, (store.settings.renderLimit ?? 48)) as m (m.id)}
                        {@const match = kwTitleMatch(m.title)}
                        {@const caption = kwMangaCaption(m)}
                        {@const band = kw_trackerBands.get(recommendationTitleKey(m.title, "manga"))}
                        <div class="kwCard">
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
                              {#if band}{@render trackerBand(band)}{/if}
                              {#if m.inLibrary}{@render inLibraryMark()}{/if}
                            </div>
                            <div class="n-library-card__info">
                              <p class="n-library-card__title">{#if match}{match.before}<mark class="kwMark">{match.hit}</mark>{match.after}{:else}{m.title}{/if}</p>
                              <div class="n-library-card__meta">
                                {#if caption}
                                  <span class="discoverCaption">{caption}</span>
                                {/if}
                              </div>
                            </div>
                          </button>
                          {#if !m.inLibrary}
                            <button
                              class="kwAdd"
                              type="button"
                              aria-label={`${$_("ui_addToLibrary")}: ${m.title}`}
                              title={$_("ui_addToLibrary")}
                              disabled={kw_addingId === m.id}
                              onclick={() => addKeywordMangaToLibrary(m)}
                            >
                              <Plus size={16} weight="bold" aria-hidden="true" />
                            </button>
                          {/if}
                        </div>
                      {/each}
                    </div>
                  {/if}
                </section>
              {/if}
            {/each}
          {/if}

          {#if kw_pendingNames.length > 0}
            <div class="kwPending" role="status">
              <span class="kwPendingLine" aria-hidden="true"><i style:width={`${Math.round(kw_pendingProgress * 100)}%`}></i></span>
              {$_("browse_search_stillSearching", {
                sources: kw_pendingNames.length > 3 ? $_("browse_sourceCount", { count: kw_pendingNames.length }) : formatAppList(kw_pendingNames),
              })}
            </div>
          {/if}
        {/if}
      </section>
    {/if}

  {:else if activeBrowseTab === "browse"}
    <!-- browse-discover-v2.html: one line (Source, then what the filters hold beside the Filters button) above the
         cover wall. The page is its own scroller: reaching its end keeps asking the sources for more. -->
    <section class="discoverPage" aria-label={$_("browse.tabs.discover")} bind:this={discoverScroller} onscroll={handleCatalogGridScroll}>
      <span class="discoverSrOnly">{$_("ui_discoverNewSeries")}</span>
      <div class="dbar">
        <div class="so discoverSourceField">
          <button class="sortlbl" class:on={discoverSourceMenuOpen} type="button" aria-haspopup="dialog" aria-expanded={discoverSourceMenuOpen} title={$_("detail_fields_source")} onclick={toggleDiscoverSourceMenu}>
            {#if discoverFocusedTracker}
              {@render discoverIcon(discoverFocusedTracker.icon, "tracker")}<span>{discoverFocusedTracker.name}</span>
            {:else if discoverFocusedSource}
              {@render discoverIcon(discoverFocusedSource.iconUrl, activeContentType === "novels" ? "extension" : "source")}<span>{sourceNameWithoutLanguage(discoverFocusedSource)}</span>
            {:else}
              <span>{$_("ui_allSources")}</span>
            {/if}
            <CaretDown size={12} aria-hidden="true" />
          </button>
          {#if discoverSourceMenuOpen}
            <!-- .spop: every source in one list; one that is still loading or did not answer cannot be picked. -->
            <div class="ep-layer vpop spop" role="dialog" aria-label={$_("detail_fields_source")} in:popIn out:popOut>
              <div class="ol fade" {@attach discoverListFade}>
                <button class:on={!discoverFocusedSource && !discoverFocusedTracker} type="button" aria-pressed={!discoverFocusedSource && !discoverFocusedTracker} onclick={() => selectDiscoverSource("")}>
                  <span class="nm"><i class="fm dot ring" aria-hidden="true"></i><span>{$_("ui_allSources")}</span></span>
                  {#if !discoverFocusedSource && !discoverFocusedTracker}<Check size={15} aria-hidden="true" />{/if}
                </button>
                {#each discoverSourceChoices as source (source.id)}
                  {@const state = discoverSourceStates[source.id]}
                  {@const current = source.id === discoverSelectedSource && !discoverFocusedTracker}
                  {#if !current && (state === "loading" || state === "failed")}
                    <span class="off">
                      <span class="nm">{@render discoverIcon(source.iconUrl, activeContentType === "novels" ? "extension" : "source")}<span>{sourceNameWithoutLanguage(source)}</span></span>
                      <small class:err={state === "failed"}>{state === "failed" ? $_("browse.discover.sourceFailed") : $_("browse.discover.sourceLoading")}</small>
                    </span>
                  {:else}
                    <button class:on={current} type="button" aria-pressed={current} onclick={() => selectDiscoverSource(source.id)}>
                      <span class="nm">{@render discoverIcon(source.iconUrl, activeContentType === "novels" ? "extension" : "source")}<span>{sourceNameWithoutLanguage(source)}</span></span>
                      {#if current}<Check size={15} aria-hidden="true" />{/if}
                    </button>
                  {/if}
                {/each}
                {#if activeContentType === "manga" && trackingFilterOptions.length > 0}
                  <div class="vsep"></div>
                  <div class="vl">{$_("browse.discover.trackers")}</div>
                  {#each trackingFilterOptions as tracker (tracker.id)}
                    {@const current = discoverFocusedTracker?.id === tracker.id}
                    <button class:on={current} type="button" aria-pressed={current} onclick={() => selectDiscoverTracker(tracker)}>
                      <span class="nm">{@render discoverIcon(tracker.icon, "tracker")}<span>{tracker.name}</span></span>
                      {#if current}<Check size={15} aria-hidden="true" />{/if}
                    </button>
                  {/each}
                {/if}
              </div>
            </div>
          {/if}
        </div>
        <button class="dsum" type="button" title={$_("ui_filters")} onclick={toggleDiscoverFilters}><b>{discoverSummary.lead}</b>{#each discoverSummary.parts as part (part)}{" · "}{part}{/each}{#if discoverSummary.neg}{" · "}<span class="neg">{discoverSummary.neg}</span>{/if}{#if discoverSummary.grouped}{" · "}{discoverSummary.grouped}{/if}</button>
        <div class="fw discoverFiltersField">
          <button class="ib" class:on={discoverFiltersOpen} class:act={discoverDirty} type="button" aria-haspopup="dialog" aria-expanded={discoverFiltersOpen} aria-label={$_("ui_filters")} title={$_("ui_filters")} onclick={toggleDiscoverFilters}>
            <Funnel size={17} weight={discoverFiltersOpen ? "fill" : "regular"} aria-hidden="true" />
          </button>
          {#if discoverFiltersOpen}
            <!-- .fpop: the Library's Filters window; Language and Genres open inside it, Back returns. -->
            <div class="ep-layer vpop fpop" role="dialog" aria-label={$_("ui_filters")} in:popIn out:popOut>
              {#if discoverFiltersView === "lang"}
                <div class="vl vh">
                  <button class="bk" type="button" aria-label={$_("ui_back")} title={$_("ui_back")} onclick={() => showDiscoverFiltersView("main")}><CaretLeft size={14} aria-hidden="true" /></button>
                  <span>{$_("sources_table_language")}</span>
                </div>
                <div class="fl gl fade" {@attach discoverListFade}>
                  {#each ["all", ...src_availableLangs] as lang (lang)}
                    <button class:on={src_selectedLang === lang} type="button" aria-pressed={src_selectedLang === lang} onclick={() => pickDiscoverLanguage(lang)}>
                      <span class="fll">{discoverLanguageLabel(lang)}</span>
                      {#if src_selectedLang === lang}<Check size={15} aria-hidden="true" />{/if}
                    </button>
                  {/each}
                </div>
              {:else if discoverFiltersView === "genres" && activeContentType === "manga"}
                <div class="vl vh">
                  <button class="bk" type="button" aria-label={$_("ui_back")} title={$_("ui_back")} onclick={() => showDiscoverFiltersView("main")}><CaretLeft size={14} aria-hidden="true" /></button>
                  <span>{$_("ui_genres")}</span>
                  <em>{discoverGenresHead}</em>
                  {#if tag_hasActiveTags}<button class="r" type="button" onclick={clearDiscoverGenres}>{$_("ui_clear")}</button>{/if}
                </div>
                <label class="field">
                  <MagnifyingGlass size={13} aria-hidden="true" />
                  <input type="text" bind:value={tag_tagFilter} placeholder={$_("browse.discover.findGenre")} aria-label={$_("browse.discover.findGenre")} spellcheck="false" autocomplete="off" />
                </label>
                <div class="fl gl fade" {@attach discoverListFade}>
                  {#each tag_filteredGenres as tag (tag)}
                    {@const label = discoverGenreLabel(tag)}
                    {@const included = tag_activeTags.includes(tag)}
                    {@const excluded = tag_excludedTags.includes(tag)}
                    <button
                      class:on={included}
                      class:ex={excluded}
                      type="button"
                      aria-label={included ? $_("browse.discover.genreIncluded", { genre: label }) : excluded ? $_("browse.discover.genreExcluded", { genre: label }) : label}
                      aria-pressed={included || excluded}
                      data-genre-state={included ? "include" : excluded ? "exclude" : "none"}
                      onclick={() => cycleDiscoverGenre(tag)}
                    >
                      <i class="fm gx" aria-hidden="true">
                        {#if included}
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                        {:else if excluded}
                          <s></s>
                        {/if}
                      </i>
                      <span class="fll">{label}</span>
                    </button>
                  {:else}
                    <span class="none">{$_("browse.discover.noGenreMatch", { query: tag_tagFilter.trim() })}</span>
                  {/each}
                </div>
                <div class="gft">
                  <span class="lb">{$_("browse.discover.match")}</span>
                  <SegmentTrack
                    className="dtrk"
                    variant="underline"
                    options={discoverGenreMatchOptions}
                    value={tag_tagMode}
                    ariaLabel={$_("browse.discover.matchMode")}
                    onchange={(id) => {
                      const mode: TagMode = id === "OR" ? "OR" : "AND";
                      tag_tagMode = mode;
                      genreMode = mode;
                    }}
                  />
                  <span class="hint">{$_("browse.discover.excludeHint")}</span>
                </div>
              {:else}
                <div class="vl vh">
                  <span>{activeContentType === "manga" ? $_("browse.discover.sort") : $_("ui_filters")}</span>
                  {#if discoverDirty}<button class="r" type="button" onclick={resetDiscoverFilters}>{$_("ui_reset")}</button>{/if}
                </div>
                {#if activeContentType === "manga"}
                  <SegmentTrack
                    className="dtrk"
                    variant="underline"
                    options={discoverSortOptions}
                    value={discoverFeedSort}
                    ariaLabel={$_("browse.discover.sort")}
                    onchange={(id) => (catalogFeed = id === "latest" ? "latest" : "popular")}
                  />
                  <div class="vsep"></div>
                {/if}
                <button class="vrow" type="button" onclick={() => showDiscoverFiltersView("lang")}>
                  <span>{$_("sources_table_language")}</span>
                  <span class="vsel"><span>{discoverLanguageLabel(src_selectedLang)}</span><CaretRight size={14} aria-hidden="true" /></span>
                </button>
                {#if activeContentType === "manga"}
                  <button class="vrow" type="button" onclick={() => showDiscoverFiltersView("genres")}>
                    <span>{$_("ui_genres")}</span>
                    <span class="vsel">
                      <span>
                        {#if discoverGenresValue.included || discoverGenresValue.excluded}
                          {discoverGenresValue.included}{#if discoverGenresValue.included && discoverGenresValue.excluded}{" · "}{/if}{#if discoverGenresValue.excluded}<span class="neg">{$_("browse.discover.genresNot", { genre: discoverGenresValue.excluded })}</span>{/if}
                        {:else}
                          {$_("browse.discover.genresAny")}
                        {/if}
                      </span>
                      <CaretRight size={14} aria-hidden="true" />
                    </span>
                  </button>
                {/if}
                {#if activeContentType === "manga" || (!discoverFocusedSource && !discoverFocusedTracker)}
                  <div class="vsep"></div>
                {/if}
                {#if !discoverFocusedSource && !discoverFocusedTracker}
                  <div class="vrow">
                    <span>{$_("browse.discover.groupBySource")}</span>
                    <Switch checked={discoverGroupBySource} label={$_("browse.discover.groupBySource")} onchange={(value) => (discoverGroupBySource = value)} />
                  </div>
                {/if}
                {#if activeContentType === "manga"}
                  <div class="vrow">
                    <span>{$_("browse.discover.scoresOnCovers")}</span>
                    <Switch checked={discoverShowScores} label={$_("browse.discover.scoresOnCovers")} onchange={(value) => (discoverShowScores = value)} />
                  </div>
                {/if}
              {/if}
            </div>
          {/if}
        </div>
      </div>

      {#if tag_hasActiveTags && tag_loadingLocal}
        {@render discoverSkeleton(18)}
      {:else if tag_hasActiveTags && tag_mergedResults.length > 0}
        <div class="dgrid dmix">
          {#each tag_mergedResults.filter(shouldShowCatalogManga) as m (m.id)}
            {@render discoverMangaTile(m, false)}
          {/each}
          {#if tag_loadingSourceSearch}
            {#each Array(8) as _, i (i)}
              <div class="skCard"><div class="skeleton skCover"></div><div class="skeleton skTitle"></div></div>
            {/each}
          {/if}
        </div>
      {:else if tag_hasActiveTags}
        {@render discoverState("search_off", $_("ui_nothingFoundForThisView"), $_("browse.discover.noGenreResultsBody"))}
      {:else if discoverFocusedTracker && trackerCatalogResults.length > 0}
        <div class="dgrid dmix">
          {#each trackerCatalogResults as item (`${item.trackerId}:${item.remoteId}`)}
            {@const band = discoverShowScores ? trackerBandFromTrackSearch(item, trackingFilterOptions) : null}
            <div class="kwCard">
              <a class="n-library-card" href={item.trackingUrl ?? undefined} target="_blank" rel="noreferrer">
                <div class="card-cover-container">
                  <div class="n-library-card__cover">
                    {#if item.coverUrl}
                      <img src={resolveMangaCoverUrl(item.coverUrl, { context: "browse", persistence: "memory" })} alt={item.title} loading="lazy" decoding="async" />
                    {:else}
                      <div class="coverFallback">{$_("ui_manga")}</div>
                    {/if}
                  </div>
                  {#if band}{@render trackerBand(band)}{/if}
                </div>
                <div class="n-library-card__info">
                  <p class="n-library-card__title">{item.title}</p>
                  <div class="n-library-card__meta">
                    <span class="discoverCaption">{(item.publishingStatus && formatWorkStatus(item.publishingStatus)) || (item.publishingType ?? (item.totalChapters ? $_("browse_chapterShort", { count: item.totalChapters }) : discoverFocusedTracker.name))}</span>
                  </div>
                </div>
              </a>
            </div>
          {/each}
        </div>
      {:else if discoverFocusedTracker && trackerCatalogLoading}
        {@render discoverSkeleton(18)}
      {:else if discoverFocusedTracker && trackerCatalogError}
        {@render discoverState("error", $_("ui_couldNotLoadTrackerCatalog"), trackerCatalogError)}
      {:else if discoverFocusedTracker}
        {@render discoverState("search_off", $_("ui_noReadingTitlesFound"), $_("browse.discover.noTrackerResultsBody"))}
      {:else if discoverLoading && discoverMangaResults.length + discoverNovelResults.length === 0}
        {@render discoverSkeleton(18)}
      {:else if discoverError}
        {@render discoverState("error", $_("ui_couldNotLoadDiscover"), discoverError)}
      {:else if discoverGroupedView && discoverHasGroups}
        {#each discoverFeedSources as source (source.id)}
          {@const novels = activeContentType === "novels" ? (discoverGroupNovels[source.id] ?? []) : []}
          {@const manga = activeContentType === "manga" ? (discoverGroupManga[source.id] ?? []).filter(shouldShowCatalogManga) : []}
          {#if novels.length + manga.length > 0}
            <!-- .ds: a source's row; See all opens it as the page's source. -->
            <section class="ds" aria-label={sourceNameWithoutLanguage(source)}>
              <div class="dh">
                {@render discoverIcon(source.iconUrl, activeContentType === "novels" ? "extension" : "source")}
                <h3>{sourceNameWithoutLanguage(source)}</h3>
                <button class="r" type="button" onclick={() => selectDiscoverSource(source.id)}>{$_("browse_search_seeAll")}<CaretRight size={13} aria-hidden="true" /></button>
              </div>
              <div class="drow" {@attach discoverFold}>
                {#each novels as result (discoverWorkKey(result))}
                  {@render discoverNovelTile(result, false)}
                {/each}
                {#each manga as m (m.id)}
                  {@render discoverMangaTile(m, false)}
                {/each}
              </div>
            </section>
          {/if}
        {/each}
      {:else if !discoverGroupedView && activeContentType === "novels" && discoverNovelResults.length > 0}
        <div class="dgrid dmix">
          {#each discoverNovelResults as result (discoverWorkKey(result))}
            {@render discoverNovelTile(result, !discoverFocusedSource)}
          {/each}
        </div>
      {:else if !discoverGroupedView && activeContentType === "manga" && discoverMangaResults.length > 0}
        <div class="dgrid dmix">
          {#each discoverMangaResults.filter(shouldShowCatalogManga) as m (m.id)}
            {@render discoverMangaTile(m, !discoverFocusedSource)}
          {/each}
        </div>
      {:else if activeContentType === "manga" && setupState && setupState.kind !== "ready"}
        <!-- An empty grid while the server is away is not "nothing found": say what Search says. -->
        <div class="dstate">
          <SetupStatusCard
            state={setupState}
            surface="search"
            onAddManually={openRepoManagerFlow}
            onOpenExtensions={() => selectBrowseTab("source")}
            onRetry={refreshSetupState}
          />
        </div>
      {:else if sourceGap}
        {@render sourceGapState()}
      {:else}
        {@render discoverState("search_off", $_("ui_nothingFoundForThisView"), $_("browse.discover.noResultsBody"))}
      {/if}

      {#if discoverNote}
        <div class="dnote" role="status">
          <span class="kwPendingLine" aria-hidden="true"><i style:width={`${Math.round(discoverNote.progress * 100)}%`}></i></span>
          {discoverNote.text}
        </div>
      {/if}
    </section>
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
      seeds={searchRecommendationResult.seeds}
      source={searchTasteSourceLine}
      analyzing={searchAnalysisRequested}
      onAnalyze={analyzeLibraryFromBrowse}
      onClose={() => isInsightsOpen = false}
    />
  {/if}
  {#if quickPreviewManga}
    <BrowseQuickPreviewModal
      manga={quickPreviewManga}
      busy={quickPreviewBusy}
      onClose={() => (quickPreviewManga = null)}
      onSetInLibrary={setQuickPreviewInLibrary}
      onRead={readQuickPreview}
      onOpenDetails={(options) => {
        const manga = quickPreviewManga;
        quickPreviewManga = null;
        if (manga) openMangaDetail(manga, options);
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
  /* On the page, Layout keeps the legacy topbar hidden (ShellTitleBar owns the window chrome). */
  .root :global(.browse-topbar) {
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
    display: grid;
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
  /* The title row carries the page's local search at its right end (kit .bhead .r); the tab line spans both columns,
     so nothing but tabs sits on it. On Sources the tab line is SourcesView's, 12px under the title like this one. */
  .browseHeader {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 24px;
    row-gap: 12px;
    flex-shrink: 0;
    padding: 32px var(--browse-gutter) 0;
    color: var(--ep-ink-1);
  }
  .browseHeader.browseHeaderSource { padding-bottom: 12px; }
  .browseKindSwitch { grid-column: 1; grid-row: 1; align-items: baseline; gap: var(--sp-4); }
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
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--sp-5);
    min-width: 0;
    position: relative;
    height: 26px;
    padding: 0;
    border-bottom: 0;
  }
  /* The hairline sits inside the 26px row (browse.html .tabs) so the active underline covers it. */
  .browseTabRow.browseSubtabs::before {
    content: "";
    position: absolute;
    inset: auto 0 0;
    height: 1px;
    background: var(--ep-line);
    pointer-events: none;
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
  .browseHeaderTab::after {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    height: 2px;
    background: var(--ep-accent);
    content: "";
    transform: scaleX(0);
    opacity: 0;
    pointer-events: none;
    transition: transform 155ms var(--ep-ease-out), opacity 120ms var(--ep-ease-out);
  }
  .browseHeaderTab.is-active::after {
    transform: scaleX(1);
    opacity: 1;
  }
  /* The window's search, one size down (Sidebar .ep-side__search): the same hairline, glyph and inks. */
  .browseHeaderSearch {
    grid-column: 2;
    grid-row: 1;
    align-self: center;
    display: flex;
    align-items: center;
    gap: 8px;
    width: min(260px, 36vw);
    min-width: 0;
    height: 28px;
    box-shadow: var(--ep-field-line);
    color: var(--ep-ink-3);
    transition: box-shadow 140ms var(--ep-ease-out);
  }
  .browseHeaderSearch:focus-within { box-shadow: var(--ep-field-line-focus); color: var(--ep-ink-1); }
  .browseHeaderSearch > :global(svg) { flex: none; }
  .browseHeaderSearch input {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 12.5px;
  }
  .browseHeaderSearch input::placeholder { color: var(--ep-ink-3); }
  .browseHeaderSearchClear {
    display: grid;
    flex: none;
    place-items: center;
    width: 18px;
    height: 18px;
    margin-right: -4px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    transition: color 150ms var(--ep-ease-out);
  }
  .browseHeaderSearchClear:hover,
  .browseHeaderSearchClear:focus-visible { color: var(--ep-ink-1); }
  @container canvas (width < 900px) {
    .browseHeaderSearch { width: min(240px, 32vw); }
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
    position: relative;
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
  .searchMainColumn {
    min-width: 0;
    width: 100%;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0;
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
  .searchRecommendationRow[data-search-row] {
    cursor: grab;
  }
  .searchRecommendationRow:global([data-rail-dragging]) {
    cursor: grabbing;
    user-select: none;
  }
  .searchRecommendationRow:global([data-rail-dragging]) :global(*) {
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
  .searchRecommendationRow .n-library-card__author {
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
  .skCard {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    flex-shrink: 0;
    width: var(--component-browse-skcard-width);
  }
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
  .tagCheckMark {
    font-size: var(--component-browse-tagcheckmark-font-size);
    color: var(--component-browse-tagcheckmark-color);
    margin-left: auto;
  }
  .catalogOptionActive .tagCheckMark {
    color: var(--component-browse-catalogoptionactive-tagcheckmark-color);
  }

  .browseShell {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: var(--component-browse-browseshell-padding);
    overflow: hidden;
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
  .browseLanguagePicker {
    display: flex;
    flex-direction: column;
  }
  .browseLanguagePicker button {
    justify-content: flex-start;
    text-align: left;
    font-size: var(--component-browse-browselanguagepicker-font-size);
  }
  .browseSectionBody {
    max-height: none;
    opacity: 1;
    overflow: visible;
    transition: var(--component-browse-browsesectionbody-transition);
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
    .browseSelectRow {
      min-height: var(--component-browse-browseselectrow-min-height-2);
      font-size: var(--component-browse-browseselectrow-font-size-2);
    }
    .catalogTagList {
      max-height: var(--component-browse-catalogtaglist-max-height-2);
    }
    .catalogOption {
      min-height: var(--component-browse-catalogoption-min-height-2);
      padding-inline: var(--component-browse-catalogoption-padding-inline);
      font-size: var(--component-browse-catalogoption-font-size-2);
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
    .searchRecommendationHeader {
      gap: var(--component-browse-searchrecommendationheader-gap-2);
    }
    .searchRailControls button {
      width: var(--component-browse-searchrailcontrols-width-2);
      height: var(--component-browse-searchrailcontrols-height-2);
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
    .browseSelectRow,
    .catalogOption {
      font-size: var(--component-browse-browseresetbutton-browsefieldlabel-browsesegment-font-size);
    }
  }

  @media (max-width: 560px) {
    .root :global(.browse-topbar) {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .browse-topbar__center {
      display: none;
    }
    .searchRecommendationHeader {
      flex-direction: column;
      align-items: stretch;
    }
    .searchRailControls {
      align-self: flex-start;
    }
  }
  .root {
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
  }

  .searchLanding { color: var(--ep-ink-1); }
  /* browse-foryou.html .picks: the filters, then at the line's end the steering chip and the pane button. */
  .searchPicks { display: flex; align-items: center; margin-bottom: 26px; }
  /* The filters scroll sideways when the pane leaves them too little room; the end stays in place. */
  .searchPickFilters { display: flex; gap: 22px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .searchPickFilters::-webkit-scrollbar { display: none; }
  .searchPickFilters[data-overflowing] { mask-image: var(--component-browse-picks-fade-mask); }
  .searchPicksEnd { display: flex; align-items: center; gap: 14px; margin-left: auto; padding-left: 12px; }
  /* With the pane hidden, the genre steering the page stays in sight; its count leaves on narrow canvases. */
  .searchSteerChip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 28px;
    color: var(--ep-ink-3);
    font: 400 13px/18px var(--ep-font-ui);
    white-space: nowrap;
  }
  .searchSteerChip b { color: var(--ep-ink-1); font-weight: 500; }
  .searchSteerClear { --ep-ib-size: 24px; margin-right: -6px; }
  @container (width < 804px) {
    .searchSteerCount { display: none; }
  }
  /* The pane button: the meter glyph of the pane's genres, accent while the pane shows, no plate on hover. */
  .searchPaneToggle { width: 30px; height: 28px; margin-right: -7px; }
  .searchPaneToggle:is(:hover, :active) { background: none; color: var(--ep-ink-1); }
  .searchPaneToggle[aria-pressed="true"] { color: var(--ep-accent); }
  .searchPaneToggle svg { width: 17px; height: 17px; }
  .searchPickFilters button {
    position: relative;
    flex: none;
    min-height: 28px;
    padding: 0;
    color: var(--ep-ink-2);
    font: 500 13px/18px var(--ep-font-ui);
    cursor: pointer;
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
  /* browse-foryou.html sections: 40px apart, a 15px title with its reason beside it. */
  .searchMainColumn > .searchRecommendationSection + .searchRecommendationSection { margin-top: 40px; }
  .searchRecommendationSkeleton { gap: 40px; }
  .searchRecommendationHeader { min-height: var(--component-browse-searchrailcontrols-height); align-items: center; margin-bottom: 14px; }
  .searchRecommendationHeader h3 { font-size: 15px; white-space: nowrap; }
  /* Rails (.row, .days) and Strong matches (.lead): whole covers across the section, a wider section adds one. */
  .searchRecommendationRow {
    --search-card-min: max(92px, min(116px, 16cqw));
    --search-card-gap: 20px;
    --search-card-width: 116px;
    gap: var(--search-card-gap);
  }
  .searchRecommendationRow--lead {
    --search-card-min: max(104px, min(168px, 22cqw));
    --search-card-gap: 24px;
    --search-card-width: 168px;
  }
  @supports (width: calc(round(down, (100cqw + 20px) / 136px, 1) * 1px)) {
    .searchRecommendationRow {
      --search-row-count: max(1, round(down, calc((100cqw + var(--search-card-gap)) / (var(--search-card-min) + var(--search-card-gap))), 1));
      --search-rail-card-width: calc((100% - (var(--search-row-count) - 1) * var(--search-card-gap)) / var(--search-row-count));
    }
  }
  .searchRecommendationRow .n-library-card {
    flex: 0 0 var(--search-rail-card-width, var(--search-card-width));
    width: var(--search-rail-card-width, var(--search-card-width));
  }
  .searchRecommendationRow .skCard {
    flex: 0 0 var(--search-rail-card-width, var(--search-card-width));
    width: var(--search-rail-card-width, var(--search-card-width));
  }
  /* A pick is its cover button with Add beside it (.kwAdd, as on a search result); the pair takes the card's place. */
  .searchCard {
    position: relative;
    flex: 0 0 var(--search-rail-card-width, var(--search-card-width));
    width: var(--search-rail-card-width, var(--search-card-width));
    min-width: 0;
  }
  .searchRecommendationRow .searchCard > .n-library-card { flex: none; width: 100%; }
  .searchCard:is(:hover, :focus-within) .kwAdd { opacity: 1; }
  /* browse-foryou.html .days .cv-a: on Fresh the cover starts under its day label (16px + 12px). */
  .searchRecommendationRow--days .kwAdd { top: 33px; }
  .searchRecommendationRow--lead .n-library-card__info { margin-top: 10px; }
  .searchRecommendationRow--lead .n-library-card__title { font-size: 13.5px; }
  /* A section picked in the filter line: the whole section as a cover grid. */
  .searchRecommendationRow--grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 30px 24px;
    overflow: visible;
  }
  .searchRecommendationRow--grid[data-search-row] { cursor: default; }
  .searchRecommendationRow--grid :is(.searchCard, .n-library-card, .skCard) { flex: none; width: 100%; }
  /* Fresh (.days): the day opens over its first cover; its hairline crosses the gaps to the day's last cover. */
  .searchDayLabel {
    display: flex;
    align-self: stretch;
    align-items: center;
    gap: 10px;
    height: 16px;
    margin-bottom: 12px;
    color: var(--ep-ink-2);
    font: 500 12px/16px var(--ep-font-ui);
    white-space: nowrap;
  }
  .searchDayLabel::after {
    flex: 1;
    height: 1px;
    margin-right: calc(-1 * var(--search-card-gap));
    background: var(--ep-line);
    content: "";
  }
  .is-dayEnd .searchDayLabel::after { margin-right: 0; }
  /* Trending (.rank): a ranked list three rows deep, read down each column; a narrower section shows fewer. */
  .searchRankList {
    display: grid;
    /* Three rows deep; a shorter list keeps only the rows it fills. */
    grid-template-rows: repeat(var(--search-rank-rows, 3), 64px);
    grid-auto-flow: column;
    grid-auto-columns: calc((100% - 56px) / 3);
    column-gap: 28px;
    row-gap: 4px;
    margin: 0 -8px;
    padding: 0 8px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-padding-inline: 8px;
    scrollbar-width: none;
  }
  .searchRankList::-webkit-scrollbar { display: none; }
  @container (width < 844px) {
    .searchRankList { grid-auto-columns: calc((100% - 28px) / 2); }
  }
  @container (width < 516px) {
    .searchRankList { grid-auto-columns: 100%; }
  }
  .searchRankRow {
    display: grid;
    grid-template-columns: 22px 40px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 14px;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: none;
    color: var(--ep-ink-1);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .searchRankRow:hover .searchRankTitle { color: var(--ep-accent); }
  .searchRankNumber {
    color: var(--ep-ink-3);
    font: 600 15px/20px var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  .searchRankCover {
    width: 40px;
    height: 60px;
    overflow: hidden;
    border-radius: var(--ep-radius-control-thumb);
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
  }
  .searchRankCover img {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    object-fit: cover;
    outline: 1px solid var(--ep-cover-ring);
    outline-offset: -1px;
  }
  .searchRankText { display: grid; min-width: 0; }
  .searchRankTitle {
    overflow: hidden;
    font: 500 15px/20px var(--ep-font-display);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .searchRankMeta {
    margin-top: 2px;
    overflow: hidden;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .searchRankScore {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ep-ink-2);
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .searchRankScore i {
    display: grid;
    place-items: center;
    width: 14px;
    height: 14px;
    border-radius: var(--ep-radius-control-thumb);
    color: var(--ep-band-ink);
    font: 700 7px/1 var(--ep-font-ui);
    font-style: normal;
  }
  /* The shared tracker mark (.source-metric-flag-img) fills a positioned flag; here it sits in the tile. */
  .searchRankScore i > :global(svg) { position: static; width: 10px; height: 10px; }
  .searchRankOwned { display: grid; color: var(--ep-ok); }
  /* browse.html .rail card: cover, then the title 9px below it and one 12/16 meta line. */
  .searchRecommendationRow .n-library-card { gap: 0; }
  .searchRecommendationRow .n-library-card__meta { gap: 6px; }
  .searchRecommendationRow .n-library-card__author {
    color: var(--ep-ink-3);
    font: 400 12px/16px var(--ep-font-ui);
  }
  .searchRecommendationHeader p { line-height: 16px; }
  /* Tracker score as a band across the cover foot (browse.html and browse-search.html .cover .band). */
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-banner {
    top: auto;
    right: 0;
    bottom: 0;
    left: 0;
    gap: 6px;
    padding: 22px 7px 7px;
    border-end-start-radius: var(--ep-radius-cover);
    border-end-end-radius: var(--ep-radius-cover);
    background: var(--ep-band-scrim);
    color: var(--ep-band-ink);
    font: 600 12px/16px var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-flag {
    display: grid;
    place-items: center;
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-control-thumb);
    clip-path: none;
    box-shadow: none;
    outline: 1px solid var(--ep-band-ring);
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-flag::after { display: none; }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-flag-img {
    position: static;
    width: 11px;
    height: 11px;
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-stack {
    position: relative;
    isolation: isolate;
    display: flex;
    flex: none;
    width: 16px;
    height: 16px;
    margin-right: calc(var(--n) * 2px);
  }
  /* Positioned and last, the scoring mark paints over the tiles without a z-index of its own. */
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-also {
    position: absolute;
    left: 9px;
    width: 11px;
    height: 11px;
    border-radius: var(--component-browse-trackerband-also-radius);
    outline: 1px solid var(--ep-band-ring);
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-also.is-near {
    top: -5px;
    opacity: var(--component-browse-trackerband-also-near-opacity);
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-also.is-far {
    top: 10px;
    opacity: var(--component-browse-trackerband-also-far-opacity);
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-pill {
    height: auto;
    overflow: visible;
    border: 0;
    background: none;
    box-shadow: none;
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-downloaded {
    flex-direction: row-reverse;
    gap: 3px;
    min-width: 0;
    height: auto;
    margin-left: -1px;
    padding: 0;
    color: inherit;
    font: inherit;
  }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-score-val { line-height: inherit; }
  :is(.searchRecommendationRow .searchRecommendationCard, .kwCard) .source-metric-star-img {
    width: 10px;
    height: 10px;
    fill: var(--ep-warn);
  }
  .searchRecommendationHeader p { color: var(--ep-ink-3); }
  .searchRecommendationHeader h3 { color: var(--ep-ink-1); }
  /* browse-foryou.html .tp: the Taste profile, docked in the shell's third column (Layout .shell-pane). It says
     what the picks are built from; the rest lives in Full insights. */
  .tastePane {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    color: var(--ep-ink-1);
    font: 400 13px/18px var(--ep-font-ui);
  }
  .tasteTitle { margin: 0; color: var(--ep-ink-1); font: 600 15px/20px var(--ep-font-ui); letter-spacing: -0.01em; }
  .tasteSource { margin: 2px 0 0; color: var(--ep-ink-3); font-size: 12px; line-height: 16px; }
  .tasteGroup { margin-top: 24px; }
  .tasteLabel { margin: 0 0 8px; color: var(--ep-ink-3); font: 500 12px/16px var(--ep-font-ui); }
  /* The works that weigh most: your highest rated, with your score. */
  .tasteSeedCovers { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: 8px; }
  .tasteSeedCover { display: block; min-width: 0; }
  .tasteSeedCover img {
    display: block;
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: var(--component-browse-taste-seed-cover-radius);
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
    object-fit: cover;
    outline: 1px solid var(--ep-cover-ring);
    outline-offset: -1px;
  }
  .tasteSeedScore {
    display: flex;
    align-items: center;
    gap: 3px;
    margin-top: 6px;
    color: var(--ep-ink-2);
    font: 500 12px/16px var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
  }
  .tasteSeedScore :global(svg) { flex: none; color: var(--ep-ink-3); }
  /* Genres: a meter list on a track scaled to the top genre; a row steers the page to that genre. */
  .tasteGenres { display: grid; }
  .tasteGenre {
    display: grid;
    grid-template-columns: 78px minmax(0, 1fr) 28px;
    align-items: center;
    column-gap: 10px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--component-browse-seed-radius);
    background: none;
    color: var(--ep-ink-1);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: color var(--t-fast);
  }
  .tasteGenre:hover { color: var(--ep-accent); }
  .tasteGenre.is-on { color: var(--ep-accent); font-weight: 500; }
  .tasteGenreName { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tasteGenreBar { height: 4px; border-radius: var(--component-browse-taste-bar-radius); background: var(--ep-track); }
  .tasteGenreBar i {
    display: block;
    height: 100%;
    border-radius: var(--component-browse-taste-bar-radius);
    background: var(--ep-accent);
    transition: background-color var(--t-fast);
  }
  .tasteGenreShare { color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; text-align: right; }
  .is-steered .tasteGenre:not(.is-on) { color: var(--ep-ink-3); }
  .is-steered .tasteGenre:not(.is-on) .tasteGenreBar i { background: var(--component-browse-taste-genre-dim); }
  .tasteNote { margin: 0; color: var(--ep-ink-3); font-size: 12px; line-height: 16px; }
  /* Formats: one strip of their shares in steps of the accent, 2px apart, each named under it with its figure. */
  .tasteFormatStrip { display: flex; gap: 2px; height: 6px; margin-bottom: 10px; }
  .tasteFormatStrip i { flex-basis: 0; min-width: 4px; border-radius: var(--component-browse-taste-strip-radius); }
  .tasteFormatStrip i:first-child {
    border-start-start-radius: var(--component-browse-taste-strip-cap-radius);
    border-end-start-radius: var(--component-browse-taste-strip-cap-radius);
  }
  .tasteFormatStrip i:last-child {
    border-start-end-radius: var(--component-browse-taste-strip-cap-radius);
    border-end-end-radius: var(--component-browse-taste-strip-cap-radius);
  }
  .tasteFormats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 12px; }
  .tasteFormats > div { min-width: 0; }
  .tasteFormats b { display: block; font: 600 15px/20px var(--ep-font-ui); font-variant-numeric: tabular-nums; }
  .tasteFormats span {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow: hidden;
    color: var(--ep-ink-2);
    font-size: 12px;
    line-height: 16px;
    white-space: nowrap;
  }
  .tasteFormats span::before {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: var(--component-browse-taste-bar-radius);
    background: var(--taste-format);
    content: "";
  }
  .tasteFormatStrip i:nth-child(1),
  .tasteFormats > div:nth-child(1) { --taste-format: var(--component-browse-taste-format-1); }
  .tasteFormatStrip i:nth-child(2),
  .tasteFormats > div:nth-child(2) { --taste-format: var(--component-browse-taste-format-2); }
  .tasteFormatStrip i:nth-child(3),
  .tasteFormats > div:nth-child(3) { --taste-format: var(--component-browse-taste-format-3); }
  .tasteFormatStrip i { background: var(--taste-format); }
  /* The sources the library reads from; a window under 900px tall leaves them to Full insights. */
  .tasteSources { display: grid; row-gap: 4px; }
  .tasteSources > div { display: flex; align-items: center; gap: 10px; min-width: 0; height: 24px; }
  .tasteSources img { flex: none; width: 16px; height: 16px; border-radius: var(--ep-radius-control-thumb); object-fit: cover; }
  .tasteSourceName { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tasteSourceShare { margin-left: auto; color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }
  @media (max-height: 899px) {
    .tasteGroup--sources { display: none; }
  }
  .tasteLow { margin: 0; color: var(--ep-ink-2); }
  .tasteOption { display: flex; align-items: center; gap: 12px; }
  .tasteOption > span { min-width: 0; }
  .tasteOption :global(.ep-sw) { margin-left: auto; }
  .tasteLink {
    display: inline-block;
    margin-top: 12px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ep-accent);
    font: 500 13px/18px var(--ep-font-ui);
    cursor: pointer;
  }
  .tasteLink:focus:not(:focus-visible) { outline: none; }
  .tasteLink:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; }
  .tasteLink:hover { text-decoration: underline; text-underline-offset: 3px; }
  .tasteFoot {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: auto;
    padding-top: 20px;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
  }
  .tasteFootButton { margin-left: auto; }
  .tasteFootButton:not(:hover) { color: var(--ep-ink-3); }
  /* No profile yet (browse-noprofile.html, browse-nolibrary.html): a lede, then what builds one. */
  .tasteLede { margin: 16px 0 0; color: var(--ep-ink-2); font-size: 13px; line-height: 20px; }
  .tasteLede + .tasteLabel { margin-top: 24px; }
  .tasteNeed { display: flex; gap: 12px; margin-top: 18px; }
  .tasteNeed > :global(svg) { flex: none; margin-top: 2px; color: var(--ep-ink-3); }
  .tasteNeedTitle { margin: 0; color: var(--ep-ink-1); font: 500 13px/18px var(--ep-font-ui); }
  .tasteNeedBody { margin: 2px 0 0; color: var(--ep-ink-3); font-size: 12px; line-height: 17px; }
  .tasteNeedLink {
    display: inline-flex;
    align-items: baseline;
    gap: 7px;
    margin-top: 6px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ep-ink-2);
    font: 500 13px/18px var(--ep-font-ui);
    white-space: nowrap;
    cursor: pointer;
  }
  /* The glyph centres on the label; the label's baseline stays the line's, so the link sits like plain text. */
  .tasteNeedLink :global(svg) { align-self: center; }
  .tasteNeedLink:hover { color: var(--ep-ink-1); }
  .tasteNeedLink.is-accent { color: var(--ep-accent); }
  .tasteNeedLink.is-accent:hover { text-decoration: underline; text-underline-offset: 3px; }
  .tasteNeedLink:disabled { color: var(--ep-ink-3); text-decoration: none; }
  .tasteSeeds { display: flex; flex-wrap: wrap; gap: 4px 18px; }
  .tasteSeed {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--component-browse-seed-radius);
    background: none;
    color: var(--ep-ink-2);
    font: 500 13px/18px var(--ep-font-ui);
    cursor: pointer;
  }
  .tasteSeed:hover { color: var(--ep-ink-1); }
  .tasteSeed.is-on { color: var(--ep-ink-1); }
  .tasteSeed :global(svg) { color: var(--ep-accent); }

  .browseShell{ color: var(--ep-ink-1); }
  .catalogSidebar { border-right: 1px solid var(--ep-line); background: transparent; }
  .browseFilterSection,
  .browseGenresSection {
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .catalogCountBadge {
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
  }
  .browseCardTitle{ color: var(--ep-ink-1); }
  .browseFieldLabel,
  .browseFieldHint { color: var(--ep-ink-3); }
  .browseSelectRow,
  .browseResetButton { color: var(--ep-ink-2); }
  .browseSelectRow { border: 0; }
  .browseSelectRow:hover{ color: var(--ep-ink-1); }

  .n-library-card { border: 0; border-radius: var(--ep-radius-cover); background: transparent; box-shadow: none; padding: 0; }
  /* DESIGN.md: covers do not lift on hover. */
  .n-library-card:hover { background: transparent; transform: none; }
  .n-library-card__title { color: var(--ep-ink-1); }
  .n-library-card__author,
  .n-library-card__vol { color: var(--ep-ink-3); }

  @media (max-width: 860px) {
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
    .catalogSidebar .browseGenresSection { display: block; flex: 0 0 128px; margin: 0; }
    .browseSelectRow { min-height: 32px; border: 0; background: transparent; }
  }



  /* browse-discover-v2.html: Discover is one scroller. A line under the tabs (Source on the left; the filter summary
     and Filters on the right) above a full-width cover wall; reaching the end asks the sources for more. */
  .discoverPage {
    container: discover / inline-size;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--browse-gutter) 44px;
    scrollbar-width: none;
  }
  .discoverPage::-webkit-scrollbar { display: none; }
  .discoverPage button { letter-spacing: inherit; }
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
  /* The bar sits over the covers' Add buttons and score bands, so its windows open above them. */
  .dbar {
    position: relative;
    z-index: calc(var(--component-browse-browseinlinepicker-z-index) + 1);
    display: flex;
    align-items: center;
    gap: 10px;
    height: 30px;
    margin-top: 16px;
  }
  :where(.dbar, .vpop, .dh) button {
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .so { position: relative; display: inline-flex; min-width: 0; margin: 0 auto 0 -4px; }
  .sortlbl {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 30px;
    padding: 0 4px;
    color: var(--ep-ink-2);
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
    transition: color 150ms var(--ep-ease-out);
  }
  .sortlbl > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .sortlbl:hover,
  .sortlbl.on { color: var(--ep-ink-1); }
  .sortlbl .xt { margin-right: -1px; }
  .sortlbl > :global(svg) { flex: none; width: 12px; height: 12px; transition: transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1), color 150ms var(--ep-ease-out); }
  .sortlbl.on > :global(svg) { color: var(--ep-accent); transform: rotate(180deg); }
  .dsum {
    min-width: 0;
    overflow: hidden;
    color: var(--ep-ink-3);
    font-size: 12.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dsum b { color: var(--ep-ink-2); font-weight: 500; }
  .dsum .neg { color: var(--ep-danger); }
  .fw { position: relative; display: inline-flex; flex: none; margin-right: -7px; }
  .ib {
    position: relative;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--component-browse-discover-button-radius);
    color: var(--ep-ink-2);
    transition: color 150ms var(--ep-ease-out);
  }
  .ib:hover { color: var(--ep-ink-1); }
  .ib.on { color: var(--ep-accent); }
  /* A dot on Filters while anything differs from the defaults. */
  .ib.act::after {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 6px;
    height: 6px;
    border-radius: var(--component-browse-discover-dot-radius);
    background: var(--ep-accent);
    box-shadow: var(--component-browse-discover-dot-ring);
    content: "";
  }

  /* The windows: the Library's Filters window (288px), and Source's list hung under its label (248px). */
  .vpop {
    top: 40px;
    right: 0;
    width: 288px;
    padding: 16px 18px 10px;
    transform-origin: calc(100% - 15px) 0;
  }
  .spop { left: 0; right: auto; width: 248px; transform-origin: 15px 0; }
  .vl {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin: 0 0 8px;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
  }
  .vpop > .vl:first-child { margin-top: 0; }
  .vsep + .vl { margin-top: 14px; }
  .vh em { margin-left: auto; color: var(--ep-ink-3); font-style: normal; font-weight: 400; font-variant-numeric: tabular-nums; }
  .vh .r { margin-left: auto; color: var(--ep-accent); font-weight: 500; }
  .vh em + .r { margin-left: 0; }
  .vh .r:hover { text-decoration: underline; text-underline-offset: 3px; }
  .vsep { flex: none; height: 1px; margin: 16px 0 4px; background: var(--ep-line); }
  .vrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    height: 36px;
    color: var(--ep-ink-1);
    font-size: 13px;
  }
  .vsel {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
    max-width: 160px;
    margin-right: -3px;
    color: var(--ep-ink-3);
    font-size: 12.5px;
    transition: color 150ms var(--ep-ease-out);
  }
  .vsel > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vsel .neg { color: var(--ep-danger); }
  .vrow:hover .vsel { color: var(--ep-ink-2); }
  .vsel > :global(svg) { flex: none; width: 14px; height: 14px; color: var(--ep-ink-3); }
  .bk {
    display: inline-grid;
    place-items: center;
    align-self: center;
    width: 18px;
    height: 18px;
    margin: -4px -2px -4px -5px;
    color: var(--ep-ink-3);
    transition: color 150ms var(--ep-ease-out);
  }
  .bk:hover { color: var(--ep-ink-1); }
  .bk > :global(svg) { width: 14px; height: 14px; }
  .field {
    display: flex;
    align-items: center;
    gap: 7px;
    height: 28px;
    margin-bottom: 4px;
    box-shadow: var(--ep-field-line);
    color: var(--ep-ink-3);
    font-size: 12.5px;
  }
  .field > :global(svg) { flex: none; width: 13px; height: 13px; }
  .field input { all: unset; flex: 1; min-width: 0; color: var(--ep-ink-1); }
  .field input::placeholder { color: var(--ep-ink-3); }
  .field:focus-within { box-shadow: var(--ep-field-line-focus); }
  .fl { display: flex; flex-direction: column; margin: 0 0 14px; }
  .fl > button {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 32px;
    color: var(--ep-ink-2);
    font-size: 13px;
    transition: color 150ms var(--ep-ease-out);
  }
  .fl > button:hover { color: var(--ep-ink-1); }
  .fl > button.on { color: var(--ep-accent); font-weight: 500; }
  .fl > button.ex { color: var(--ep-danger); font-weight: 500; }
  .fl > button > :global(svg) { flex: none; width: 15px; height: 15px; margin-left: auto; }
  .fll { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .none { color: var(--ep-ink-3); font-size: 12.5px; line-height: 32px; }
  .gl { max-height: 256px; margin-bottom: 8px; overflow-y: auto; scrollbar-width: none; }
  .ol { display: flex; flex-direction: column; max-height: min(360px, 60vh); overflow-y: auto; scrollbar-width: none; }
  .gl::-webkit-scrollbar,
  .ol::-webkit-scrollbar { display: none; }
  /* A list fades at the edge it continues past (the classes follow its scroll). */
  .fade:not(:global(.end)) { mask-image: var(--component-browse-discover-fade-end); }
  .fade:global(.up) { mask-image: var(--component-browse-discover-fade-both); }
  .fade:global(.up.end) { mask-image: var(--component-browse-discover-fade-start); }
  .ol > button,
  .ol > .off {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    height: 32px;
    color: var(--ep-ink-2);
    font-size: 13px;
    transition: color 150ms var(--ep-ease-out);
  }
  .ol > button:hover { color: var(--ep-ink-1); }
  .ol > button.on { color: var(--ep-accent); font-weight: 500; }
  .ol > .off { color: var(--ep-ink-3); }
  .ol > button > :global(svg) { flex: none; width: 15px; height: 15px; }
  .nm { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .nm > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ol small { flex: none; color: var(--ep-ink-3); font-size: 11.5px; font-weight: 400; }
  .ol small.err { color: var(--ep-danger); }
  .fm {
    display: grid;
    flex: none;
    place-items: center;
    width: 16px;
    height: 20px;
    color: var(--ep-ink-3);
    font-style: normal;
  }
  .fm.ring::before {
    width: 8px;
    height: 8px;
    border-radius: var(--component-browse-discover-mark-radius);
    box-shadow: var(--component-browse-discover-mark-ring);
    content: "";
  }
  .on .fm { color: var(--ep-accent); }
  .ex .fm { color: var(--ep-danger); }
  .fm.gx { width: 14px; }
  .gx svg { width: 13px; height: 13px; }
  .gx s { width: 8px; height: 1.8px; border-radius: 1px; background: currentColor; }
  .gft { display: flex; align-items: center; gap: 14px; }
  .lb { color: var(--ep-ink-3); font-size: 12px; font-weight: 500; }
  .hint { margin-left: auto; color: var(--ep-ink-3); font-size: 11.5px; }
  /* The Library's track: 12.5px labels 22px apart (16px in the genre footer) on a 30px line. */
  .fpop :global(.dtrk) { gap: 22px; height: 30px; }
  .gft :global(.dtrk) { gap: 16px; }
  .fpop :global(.dtrk .ep-seg__item) { height: 30px; }
  .fpop :global(.dtrk .ep-seg__item::after) { bottom: 1px; }

  /* Tiles: a search result's card. The title takes two lines; the caption one, led by the sources' marks. */
  .xt { display: block; flex: none; width: 16px; height: 16px; border-radius: 4px; object-fit: cover; }
  .xs { display: inline-flex; margin-right: 6px; vertical-align: -2px; }
  .xs .xt { width: 13px; height: 13px; border-radius: 3.5px; }
  .xs .xt + .xt { margin-left: -4px; box-shadow: 0 0 0 1.5px var(--ep-bg-canvas); }
  .discoverCaption b { color: var(--ep-ink-2); font-weight: 500; }
  .ds { margin-top: 30px; }
  .ds + .ds { margin-top: 40px; }
  .dh { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
  .dh .xt { width: 18px; height: 18px; border-radius: 5px; }
  .dh h3 { margin: 0; color: var(--ep-ink-1); font: 600 15px/20px var(--ep-font-ui); letter-spacing: -0.01em; white-space: nowrap; }
  .dh .r {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
    transition: color 120ms var(--ep-ease-out);
  }
  .dh .r:hover { color: var(--ep-ink-1); }
  .dh .r > :global(svg) { width: 13px; height: 13px; }
  .drow,
  .dgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); column-gap: 22px; }
  .drow { grid-template-rows: auto; grid-auto-rows: 0; overflow: hidden; }
  .drow > :global(.of) { visibility: hidden; }
  .dgrid { row-gap: 30px; }
  .dmix { margin-top: 20px; }
  .dgrid .skCard { width: 100%; }
  .dnote { display: flex; align-items: center; gap: 10px; margin-top: 34px; color: var(--ep-ink-3); font-size: 12px; line-height: 16px; }
  .discoverPage .dstate { margin-top: 24px; }

  /* The title sits 9px under the cover (.t margin); the card adds no gap of its own. */
  :is(.discoverPage, .kwPanel) .n-library-card { gap: 0; }
  /* The cover's ::after shares the popovers' z-index; isolating the cover keeps it under an open filter window. */
  :is(.discoverPage, .kwPanel) .n-library-card__cover { isolation: isolate; }
  :is(.discoverPage, .kwPanel) .n-library-card {
    width: 100%;
    min-width: 0;
    padding: 0;
    background: transparent;
    box-shadow: none;
    transition: transform var(--t-fast), box-shadow var(--t-fast);
  }
  :is(.discoverPage, .kwPanel) .n-library-card:hover .n-library-card__cover {
    box-shadow: var(--ep-shadow-cover);
  }
  :is(.discoverPage, .kwPanel) .n-library-card__cover {
    position: relative;
    width: 100%;
    aspect-ratio: 2 / 3;
    overflow: hidden;
    border: 0;
    border-radius: var(--ep-radius-cover);
    box-shadow: var(--ep-shadow-cover);
  }
  :is(.discoverPage, .kwPanel) .n-library-card__cover::after {
    --discover-cover-specular-shadow: inset 0 0 0 1px var(--ep-line);
    position: absolute;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    inset: 0;
    border-radius: inherit;
    box-shadow: var(--discover-cover-specular-shadow);
    content: "";
    pointer-events: none;
  }
  :is(.discoverPage, .kwPanel) .n-library-card__info { display: grid; gap: 2px; margin-top: 9px; }
  :is(.discoverPage, .kwPanel) .n-library-card__title {
    min-height: 0;
    overflow: hidden;
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .discoverPage .n-library-card__title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    white-space: normal;
  }
  :is(.discoverPage, .kwPanel) .n-library-card__meta { min-width: 0; }
  .discoverCaption {
    display: block;
    overflow: hidden;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* browse-search.html: keyword results. A filter line of sources with their counts, then one quiet
     group per source that found something; whitespace groups them, no section boxes. */
  .kwPanel {
    container: kw / inline-size;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--component-browse-searchlanding-padding);
    scrollbar-width: none;
  }
  .kwPanel::-webkit-scrollbar { display: none; }
  .kwLoading { display: flex; color: var(--ep-ink-3); }
  .kwSub { display: flex; align-items: center; gap: 24px; min-height: 28px; }
  .kwFilter {
    display: flex;
    align-items: center;
    gap: 22px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .kwFilter::-webkit-scrollbar { display: none; }
  .kwFilter button {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-2);
    font: 500 13px/18px var(--ep-font-ui);
    white-space: nowrap;
    transition: color 150ms var(--ep-ease-out);
  }
  .kwFilter button:hover,
  .kwFilter button[aria-pressed="true"] { color: var(--ep-ink-1); }
  .kwFilter button::after {
    position: absolute;
    bottom: 1px;
    left: calc(50% - 8px);
    width: 16px;
    height: 2px;
    border-radius: var(--radius-full);
    background: var(--ep-accent);
    content: "";
    transform: scaleX(0);
    transition: transform 180ms var(--ep-ease-out);
  }
  .kwFilter button[aria-pressed="true"]::after { transform: scaleX(1); }
  .kwFilter b { color: var(--ep-ink-3); font-size: 12px; font-weight: 500; }
  .kwTotal { flex: none; margin-left: auto; color: var(--ep-ink-2); font-size: 12px; line-height: 16px; }
  .kwGroup { margin-top: 30px; }
  .kwGroupHead { display: flex; align-items: center; gap: 10px; min-height: 20px; margin-bottom: 12px; }
  /* browse-search.html .gh: the source's name, its language flag, then "12 results" in the third ink. */
  .kwGroupHead h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    margin: 0;
    color: var(--ep-ink-1);
    font: 600 14px/20px var(--ep-font-ui);
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
  .kwGroupName { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .kwCount { flex: none; color: var(--ep-ink-3); font-size: 12px; line-height: 16px; white-space: nowrap; }
  .kwSeeAll {
    flex: none;
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font: 500 12px/18px var(--ep-font-ui);
    transition: color 150ms var(--ep-ease-out);
  }
  .kwSeeAll:hover,
  .kwSeeAll:focus-visible { color: var(--ep-ink-1); }
  /* Seven covers across at rest (.row7); the rest scroll sideways. "See all" wraps one source into a grid. */
  .kwRow {
    --kw-columns: 7;
    display: grid;
    grid-auto-columns: calc((100% - (var(--kw-columns) - 1) * 22px) / var(--kw-columns));
    grid-auto-flow: column;
    gap: 22px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .kwRow::-webkit-scrollbar { display: none; }
  .kwRow:not(.is-expanded) { cursor: grab; }
  /* railScroll sets data-rail-dragging at runtime, so the attribute is global to the compiler. */
  .kwRow:global([data-rail-dragging]) { cursor: grabbing; user-select: none; }
  .kwRow:global([data-rail-dragging]) :global(*) { cursor: grabbing; }
  .kwRow.is-expanded {
    grid-template-columns: repeat(var(--kw-columns), minmax(0, 1fr));
    grid-auto-flow: row;
    row-gap: 28px;
    overflow: visible;
  }
  .kwRowSkeleton { margin-top: 30px; }
  .kwRow .skCard { width: 100%; }
  /* browse-search.html keeps seven columns at 800; only a narrower panel drops to four. */
  @container kw (width < 600px) { .kwRow { --kw-columns: 4; } }
  .kwCard { position: relative; min-width: 0; }
  /* A button resets letter-spacing to normal; cards and filters keep the page's tracking, as browse-search.html's links do. */
  .kwPanel button { letter-spacing: inherit; }
  .kwMark { background: none; color: var(--ep-accent); }
  /* browse-search.html .row7 .add, bare (user, 2026-12-11): only the glyph, in the Library card's Resume style (no
     chip, cover ink lifted off the art by a soft shadow, accent when pointed at), at the cover's top right on hover
     or focus. The button keeps a 26px hit box, so the 16px glyph sits 10px in from the corner, where Resume sits.
     Icon only: "Add" is 58px on a 115px cover, but most locales' word ("Adicionar", 91px) covers the art
     and overflows the 71px covers at 800, so the name lives in the tooltip and the accessible label. */
  .kwAdd {
    position: absolute;
    z-index: var(--component-browse-browseinlinepicker-z-index);
    top: 5px;
    right: 5px;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--component-browse-kwadd-radius);
    background: none;
    color: var(--ep-band-ink);
    opacity: 0;
    cursor: pointer;
    transition: opacity 150ms var(--ep-ease-out), color 150ms var(--ep-ease-out), transform 120ms var(--ep-ease-out);
  }
  .kwAdd :global(svg),
  .browseInLibrary :global(svg) { flex: none; filter: var(--ep-band-glyph-shadow); }
  .kwCard:hover .kwAdd,
  .kwCard:focus-within .kwAdd { opacity: 1; }
  .kwAdd:hover:not(:disabled) { color: var(--ep-accent); }
  .kwAdd:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 0; }
  .kwAdd:disabled { cursor: default; }
  /* library.html .pop .in .add, bare: a work in the library keeps a mint check in Add's exact place, shown at all
     times. It pops in when Add turns into it. Positioned after the cover, it paints above it without a z-index. */
  .browseInLibrary {
    position: absolute;
    top: 5px;
    right: 5px;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    color: var(--ep-band-ok);
  }
  .kwPending {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 30px;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 18px;
  }
  .kwPendingLine {
    position: relative;
    flex: none;
    width: 120px;
    height: 2px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--ep-track);
  }
  .kwPendingLine i {
    position: absolute;
    inset: 0 auto 0 0;
    background: var(--ep-accent);
    transition: width 240ms var(--ep-ease-out);
  }
  /* Empty and error states: icon, title, one line; left-aligned, no frame (states.html .st). */
  .kwState { max-width: 380px; margin-top: 30px; }
  .kwPanel > .kwState:first-child { margin-top: 8px; }
  .kwState__ic {
    display: block;
    width: 22px;
    height: 22px;
    color: var(--ep-ink-3);
    line-height: 0;
  }
  .kwState h3 { margin: 14px 0 0; color: var(--ep-ink-1); font: 600 14px/20px var(--ep-font-ui); }
  .kwState .ep-btn { margin-top: 16px; }
  .kwState p { max-width: 34ch; margin: 6px 0 0; color: var(--ep-ink-2); font-size: 13px; line-height: 18px; }
  .kwError { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--ep-ink-1); font-size: 13px; line-height: 18px; }
  .kwError :global(svg) { flex: none; color: var(--ep-danger); }
  .kwErrorBody { max-width: 60ch; margin: 4px 0 0 24px; color: var(--ep-ink-2); font-size: 12px; line-height: 16px; }

</style>

<script module lang="ts">
  function focusOnMount(node: HTMLElement) { node.focus(); }
</script>
