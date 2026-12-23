<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import { setRuntimeSettingsTab, setSettingsOpen, store } from "../../store/state.svelte";
  import {
    findHardcoverRecordForNovel,
    loadHardcoverState,
    searchHardcoverBooks,
    unlinkHardcoverRecord,
    upsertHardcoverUserBook,
    type HardcoverBookSearchResult,
    type HardcoverNovelTrackRecord,
    type HardcoverTrackingState,
  } from "../../lib/novels/hardcover";
  import { judgeTitleMatch } from "../../lib/recommendations/anilistMedia";
  import { splitCredits } from "../../lib/recommendations/credits";
  import { cachedLibraryTitleCandidate, cachedLibraryTitleMatch, hardcoverProfiles } from "../../lib/recommendations/titleProviders";
  import type { TrackerMatch, TrackerService } from "../../lib/tracking/trackerDialog";
  import { trackerLogoUrl } from "../../lib/tracking/trackerLogo";
  import TrackerDialog from "./TrackerDialog.svelte";

  const SERVICE_ID = "hardcover";
  const SERVICE_NAME = "Hardcover";
  const PAGE_SIZE = 8;
  const SCORE_OPTIONS = ["", "0.5", "1.0", "1.5", "2.0", "2.5", "3.0", "3.5", "4.0", "4.5", "5.0"];
  const STATUS_LABEL_KEYS: Record<string, string> = {
    "Want to Read": "hardcover_statusWantToRead",
    "Currently Reading": "hardcover_statusCurrentlyReading",
    Paused: "hardcover_statusPaused",
    Read: "hardcover_statusRead",
    "Did Not Finish": "hardcover_statusDidNotFinish",
  };

  let {
    title,
    author = null,
    libraryTitle = title,
    sourceNovelId,
    coverUrl = null,
    progressLabel = null,
    progressPercent = null,
    onHardcoverLinkChanged,
    onClose,
  }: {
    title: string;
    /** Who wrote the work, to point at the book of the same author among the results. */
    author?: string | null;
    /** The title the library analysis knows the work by, when the page shows another. */
    libraryTitle?: string;
    sourceNovelId: string;
    coverUrl?: string | null;
    progressLabel?: string | null;
    progressPercent?: number | null;
    onHardcoverLinkChanged?: (link: { hardcoverBookId: number | null; hardcoverCoverUrl: string | null }) => void | Promise<void>;
    onClose: () => void;
  } = $props();

  const scopeInput = $derived({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  });
  let trackingState = $state.raw<HardcoverTrackingState>(loadHardcoverState());
  let choosing = $state(false);
  let searchQuery = $state("");
  let searchResults = $state.raw<HardcoverBookSearchResult[]>([]);
  let searching = $state(false);
  let loadingMore = $state(false);
  let searchPage = 1;
  let hasMoreResults = $state(false);
  let searchNote = $state<string | null>(null);
  let searchFailed = $state(false);
  let searchRequestId = 0;
  let searchTimer: ReturnType<typeof setTimeout>;
  let linkingId = $state<string | null>(null);
  let saving = $state(false);
  let justSynced = $state(false);
  let error = $state<string | null>(null);
  /** What the reader just picked, shown while Hardcover is told. */
  let pending = $state<{ status?: string; rating?: number | null }>({});

  const record = $derived(findHardcoverRecordForNovel(trackingState.records, {
    novelId: sourceNovelId,
    title,
  }));
  const loggedIn = $derived(trackingState.auth.connected && Boolean(trackingState.auth.token));
  // The work the library analysis recognised this title as, or the one it most likely names: only a
  // suggestion, the user picks what to track.
  const likelyWork = $derived(
    cachedLibraryTitleMatch(libraryTitle, "novel")
      ?? cachedLibraryTitleCandidate(libraryTitle, "novel")
      ?? (libraryTitle !== title ? cachedLibraryTitleMatch(title, "novel") ?? cachedLibraryTitleCandidate(title, "novel") : null),
  );
  const likelyBookId = $derived(likelyHardcoverBook(searchResults));
  // The likely book first, so it is easy to find.
  const orderedResults = $derived(likelyBookId
    ? [...searchResults.filter((result) => result.id === likelyBookId), ...searchResults.filter((result) => result.id !== likelyBookId)]
    : searchResults);

  const services = $derived<TrackerService[]>(loggedIn ? [service(record)] : []);
  const matches = $derived<TrackerMatch[]>(orderedResults.map((book) => ({
    id: String(book.id),
    title: book.title,
    coverUrl: book.coverUrl,
    likely: book.id === likelyBookId,
    linked: book.id === record?.bookId,
    meta: [book.authors.slice(0, 2).join(", "), book.releaseYear].filter(Boolean).join(" · "),
  })));

  function service(linked: HardcoverNovelTrackRecord | null | undefined): TrackerService {
    const status = pending.status ?? linked?.status ?? "Want to Read";
    const rating = pending.rating !== undefined ? pending.rating : linked?.rating ?? null;
    return {
      id: SERVICE_ID,
      name: SERVICE_NAME,
      logoUrl: trackerLogoUrl(SERVICE_NAME),
      busy: saving ? "saving" : null,
      justSynced,
      error,
      likely: !linked && Boolean(likelyWork?.hardcoverId),
      link: linked ? {
        title: linked.title,
        url: linked.remoteUrl,
        status,
        statusLabel: statusLabel(status),
        statusOptions: Object.keys(STATUS_LABEL_KEYS).map((value) => ({ value, label: statusLabel(value) })),
        read: null,
        total: 0,
        score: rating ? rating.toFixed(1) : "",
        scoreOptions: SCORE_OPTIONS,
        isPrivate: false,
        canBePrivate: false,
        canSync: false,
      } : null,
    };
  }

  function statusLabel(status: string): string {
    return STATUS_LABEL_KEYS[status] ? $_(STATUS_LABEL_KEYS[status]) : status;
  }

  /** The result that is most likely this work: the one the analysis found, else by title and author. */
  function likelyHardcoverBook(results: HardcoverBookSearchResult[]): number | null {
    if (results.length === 0) return null;
    const known = likelyWork?.hardcoverId;
    if (known && results.some((result) => result.id === known)) return known;
    const hints = { credits: splitCredits(author) };
    const titles = [title, ...(likelyWork?.mainTitles ?? [])];
    for (const name of titles) {
      const judged = judgeTitleMatch(name, hardcoverProfiles(results), hints, { medium: "novel" });
      const book = (judged.match ?? judged.candidate)?.hardcoverId;
      if (book) return book;
    }
    return null;
  }

  $effect(() => {
    sourceNovelId;
    title;
    trackingState = loadHardcoverState(scopeInput);
    error = null;
    justSynced = false;
    pending = {};
    leaveSearch();
    return () => clearTimeout(searchTimer);
  });

  function reason(cause: unknown, fallback: string): string {
    return cause instanceof Error && cause.message.trim() ? cause.message : translate(fallback);
  }

  function choose() {
    choosing = true;
    error = null;
    searchQuery = title;
    void doSearch(title);
  }

  function leaveSearch() {
    clearTimeout(searchTimer);
    searchRequestId += 1;
    choosing = false;
    searching = false;
    loadingMore = false;
    hasMoreResults = false;
    searchResults = [];
    searchNote = null;
    searchFailed = false;
  }

  function onSearchInput(query: string) {
    searchQuery = query;
    clearTimeout(searchTimer);
    if (!query.trim()) {
      searchRequestId += 1;
      searching = false;
      loadingMore = false;
      hasMoreResults = false;
      searchResults = [];
      searchFailed = false;
      searchNote = translate("ui_typeATitleToSearch");
      return;
    }
    searchTimer = setTimeout(() => doSearch(query), 400);
  }

  async function doSearch(query: string, page = 1, append = false) {
    if (!query.trim() || !loggedIn) return;
    if (append && (searching || loadingMore)) return;
    const requestId = ++searchRequestId;
    searching = !append;
    loadingMore = append;
    searchFailed = false;
    if (!append) {
      searchNote = null;
      hasMoreResults = false;
    }
    try {
      const results = await searchHardcoverBooks(scopeInput, query.trim(), PAGE_SIZE, page);
      if (requestId !== searchRequestId) return;
      searchPage = page;
      hasMoreResults = results.length >= PAGE_SIZE;
      if (append) {
        const seen = new Set(searchResults.map((result) => result.id));
        const fresh = results.filter((result) => !seen.has(result.id));
        searchResults = [...searchResults, ...fresh];
        if (fresh.length === 0) hasMoreResults = false;
      } else {
        searchResults = results;
      }
      if (searchResults.length === 0) searchNote = translate("browse_source_noResultsFor", { query: query.trim() });
    } catch (cause) {
      if (requestId !== searchRequestId) return;
      hasMoreResults = false;
      if (append) return;
      searchResults = [];
      searchFailed = true;
      searchNote = reason(cause, "hardcover_searchFailed");
    } finally {
      if (requestId === searchRequestId) {
        searching = false;
        loadingMore = false;
      }
    }
  }

  async function bind(match: TrackerMatch) {
    const book = searchResults.find((result) => String(result.id) === match.id);
    if (!book || linkingId !== null) return;
    const requestId = searchRequestId;
    linkingId = match.id;
    searchNote = null;
    try {
      await upsertHardcoverUserBook(scopeInput, { book, sourceNovelId });
      await onHardcoverLinkChanged?.({
        hardcoverBookId: book.id,
        hardcoverCoverUrl: book.coverUrl,
      });
      trackingState = loadHardcoverState(scopeInput);
      justSynced = false;
      if (requestId === searchRequestId) leaveSearch();
    } catch (cause) {
      if (requestId !== searchRequestId) return;
      searchFailed = true;
      searchNote = reason(cause, "hardcover_linkFailed");
    } finally {
      linkingId = null;
    }
  }

  /** Sends only what changed, so the rest stays as it is on the account. */
  async function updateRecord(patch: { status?: string; rating?: number | null }) {
    if (!record || saving) return;
    saving = true;
    error = null;
    pending = patch;
    try {
      await upsertHardcoverUserBook(scopeInput, {
        book: recordToBook(record),
        sourceNovelId,
        ...patch,
      });
      trackingState = loadHardcoverState(scopeInput);
      justSynced = true;
    } catch (cause) {
      error = reason(cause, "hardcover_updateFailed");
    } finally {
      pending = {};
      saving = false;
    }
  }

  function unbind() {
    if (!record) return;
    trackingState = unlinkHardcoverRecord(scopeInput, sourceNovelId, record.bookId);
    void onHardcoverLinkChanged?.({
      hardcoverBookId: null,
      hardcoverCoverUrl: null,
    });
    error = null;
    justSynced = false;
  }

  function recordToBook(linked: HardcoverNovelTrackRecord): HardcoverBookSearchResult {
    return {
      id: linked.bookId,
      title: linked.title,
      authors: linked.authors,
      genres: linked.genres,
      tags: linked.tags,
      moods: linked.moods,
      coverUrl: linked.coverUrl,
      description: null,
      releaseYear: null,
      rating: null,
      ratingsCount: null,
      slug: null,
      url: linked.remoteUrl,
      workStatus: linked.workStatus,
    };
  }

  function openTrackerSettings() {
    onClose();
    setSettingsOpen(true);
    setRuntimeSettingsTab("tracking");
  }
</script>

<TrackerDialog
  {title}
  {coverUrl}
  {progressLabel}
  {progressPercent}
  {services}
  emptyLabel={$_("ui_noNovelTrackersConnected")}
  choosing={choosing ? SERVICE_ID : null}
  query={searchQuery}
  results={matches}
  {searching}
  {searchNote}
  {searchFailed}
  hasMore={hasMoreResults}
  {linkingId}
  onchoose={choose}
  onback={leaveSearch}
  onquery={onSearchInput}
  onpick={bind}
  onmore={() => { if (hasMoreResults) void doSearch(searchQuery, searchPage + 1, true); }}
  onstatus={(_id, status) => void updateRecord({ status })}
  onscore={(_id, score) => void updateRecord({ rating: score ? Number(score) : null })}
  onunlink={unbind}
  onconnect={openTrackerSettings}
  onclose={onClose}
/>
