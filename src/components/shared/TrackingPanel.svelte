<script lang="ts">
  import { untrack } from "svelte";
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import { formatWorkStatus } from "../../lib/i18n/format";
  import { gql } from "../../lib/client";
  import { cache, CACHE_GROUPS } from "../../lib/cache";
  import {
    GET_TRACKERS,
    GET_MANGA_TRACK_RECORDS,
    SEARCH_TRACKER,
    BIND_TRACK,
    UPDATE_TRACK,
    UNBIND_TRACK,
    FETCH_TRACK,
  } from "../../lib/queries";
  import { store, setRuntimeSettingsTab, setSettingsOpen } from "../../store/state.svelte";
  import {
    trackerFormatLabel,
    trackerStatusLabel,
    trackerYear,
    type TrackerMatch,
    type TrackerService,
  } from "../../lib/tracking/trackerDialog";
  import { trackerLogoUrl } from "../../lib/tracking/trackerLogo";
  import { cachedLibraryTitleCandidate, cachedLibraryTitleMatch } from "../../lib/recommendations/titleProviders";
  import { setNewTrackerLinkPrivate } from "../../lib/tracking/automaticTrackerSettings";
  import type { Tracker, TrackRecord, TrackSearch } from "../../lib/types";
  import TrackerDialog from "./TrackerDialog.svelte";

  let { mangaId, mangaTitle, coverUrl = null, progressLabel = null, progressPercent = null, onClose }: {
    mangaId:    number;
    mangaTitle: string;
    coverUrl?: string | null;
    progressLabel?: string | null;
    progressPercent?: number | null;
    onClose:    () => void;
  } = $props();

  // ── State ──────────────────────────────────────────────────────────────────

  let trackers  = $state.raw<Tracker[]>([]);
  let records   = $state.raw<TrackRecord[]>([]);
  let loading   = $state(true);
  let loadError = $state<string | null>(null);

  let busy       = $state<Record<number, "saving" | "syncing">>({});
  let failures   = $state<Record<number, string>>({});
  let justSynced = $state<Record<number, boolean>>({});

  let choosing       = $state<number | null>(null);
  let searchQuery    = $state("");
  let searchResults  = $state.raw<TrackSearch[]>([]);
  let searching      = $state(false);
  let searchNote     = $state<string | null>(null);
  let searchFailed   = $state(false);
  let searchRequestId = 0;
  let likelyRemoteId = $state<string | null>(null);
  let linkingId      = $state<string | null>(null);
  // The recognised work, or the one the title most likely names: only a suggestion, the user picks.
  const likelyMatch = $derived(cachedLibraryTitleMatch(mangaTitle) ?? cachedLibraryTitleCandidate(mangaTitle));

  // ── Load ───────────────────────────────────────────────────────────────────

  let loadRequestId = 0;

  async function load(id: number) {
    const requestId = ++loadRequestId;
    loading = true;
    loadError = null;
    try {
      const [tRes, rRes] = await Promise.all([
        gql<{ trackers?: { nodes?: Tracker[] | null } | null }>(GET_TRACKERS),
        gql<{ manga?: { trackRecords?: { nodes?: TrackRecord[] | null } | null } | null }>(
          GET_MANGA_TRACK_RECORDS, { mangaId: id }
        ),
      ]);
      if (requestId !== loadRequestId) return;
      const trackerNodes = tRes?.trackers?.nodes;
      const recordNodes = rRes?.manga?.trackRecords?.nodes;
      trackers = Array.isArray(trackerNodes) ? trackerNodes : [];
      records = Array.isArray(recordNodes) ? recordNodes : [];
    } catch (e) {
      if (requestId === loadRequestId) loadError = reason(e, "ui_failedToLoadTracking");
    } finally {
      if (requestId === loadRequestId) loading = false;
    }
  }

  $effect(() => {
    const id = mangaId;
    untrack(() => { void load(id); });
    return () => { clearTimeout(searchTimer); searchRequestId += 1; };
  });

  // ── Rows ───────────────────────────────────────────────────────────────────

  function trackerFor(id: number)      { return trackers.find(t => t.id === id); }
  function recordFor(trackerId: number){ return records.find(r => r.trackerId === trackerId); }

  function reason(error: unknown, fallback: string) {
    const message = error instanceof Error ? error.message.trim() : "";
    return message ? `${translate(fallback)}: ${message}` : translate(fallback);
  }

  // A tracker that lost its login keeps the link it already has.
  const services = $derived<TrackerService[]>(trackers
    .filter((tracker) => tracker.isLoggedIn)
    .map((tracker) => {
      const record = recordFor(tracker.id);
      const statuses = tracker.statuses ?? [];
      const statusName = statuses.find((status) => status.value === record?.status)?.name;
      return {
        id: String(tracker.id),
        name: tracker.name,
        logoUrl: trackerLogoUrl(tracker.name, tracker.icon),
        busy: busy[tracker.id] ?? null,
        justSynced: justSynced[tracker.id] ?? false,
        error: failures[tracker.id] ?? null,
        likely: !record && likelyRemoteIdFor(tracker.id) !== null,
        link: record ? {
          title: record.title || mangaTitle,
          url: record.remoteUrl ?? null,
          status: String(record.status),
          statusLabel: statusName ? trackerStatusLabel(statusName, $_) : "–",
          statusOptions: statuses.map((status) => ({ value: String(status.value), label: trackerStatusLabel(status.name, $_) })),
          read: record.lastChapterRead ?? 0,
          total: record.totalChapters ?? 0,
          score: record.displayScore ?? "",
          scoreOptions: tracker.scores ?? [],
          isPrivate: record.private,
          canBePrivate: tracker.supportsPrivateTracking,
          canSync: true,
        } : null,
      };
    }));

  const matches = $derived<TrackerMatch[]>(searchResults.map((result) => ({
    id: result.remoteId,
    title: result.title,
    coverUrl: result.coverUrl,
    likely: result.remoteId === likelyRemoteId,
    linked: choosing !== null && recordFor(choosing)?.remoteId === result.remoteId,
    meta: [
      trackerFormatLabel(result.publishingType ?? result.format, $_),
      trackerYear(result.startDate),
      result.publishingStatus ? formatWorkStatus(result.publishingStatus) : null,
      result.totalChapters > 0 ? $_("detail.chapterCount", { count: result.totalChapters }) : null,
    ].filter(Boolean).join(" · "),
  })));

  function notifyTrackingStateChanged(trackerId: number | null = null) {
    globalThis.dispatchEvent?.(new CustomEvent("epigraph-tracker-state-changed", {
      detail: { kind: "comic", mangaId, trackerId },
    }));
  }

  // ── Search ─────────────────────────────────────────────────────────────────

  let searchTimer: ReturnType<typeof setTimeout>;

  function choose(serviceId: string) {
    const trackerId = Number(serviceId);
    choosing = trackerId;
    searchQuery = mangaTitle;
    delete failures[trackerId];
    void doSearch(trackerId, mangaTitle);
  }

  function leaveSearch() {
    clearTimeout(searchTimer);
    searchRequestId += 1;
    choosing = null;
    searching = false;
    searchResults = [];
    searchNote = null;
  }

  function onSearchInput(query: string) {
    searchQuery = query;
    clearTimeout(searchTimer);
    if (choosing === null) return;
    const trackerId = choosing;
    if (!query.trim()) {
      searchRequestId += 1;
      searching = false;
      searchResults = [];
      searchFailed = false;
      searchNote = translate("ui_typeATitleToSearch");
      return;
    }
    searchTimer = setTimeout(() => doSearch(trackerId, query), 400);
  }

  async function doSearch(trackerId: number, query: string) {
    if (!query.trim()) return;
    const requestId = ++searchRequestId;
    searching = true;
    searchResults = [];
    searchNote = null;
    searchFailed = false;
    likelyRemoteId = null;
    try {
      const res = await gql<{ searchTracker: { trackSearches: TrackSearch[] } }>(
        SEARCH_TRACKER, { trackerId, query: query.trim() }
      );
      if (requestId !== searchRequestId || choosing !== trackerId) return;
      let results = res.searchTracker.trackSearches;
      const likelyId = likelyRemoteIdFor(trackerId);
      if (likelyId && query.trim() === mangaTitle.trim()) {
        results = await withLikelyMatchFirst(trackerId, likelyId, query.trim(), results);
        if (requestId !== searchRequestId || choosing !== trackerId) return;
      }
      likelyRemoteId = likelyId && results[0]?.remoteId === likelyId ? likelyId : null;
      searchResults = uniqueResults(results);
      if (results.length === 0) searchNote = translate("browse_source_noResultsFor", { query: query.trim() });
    } catch (e) {
      if (requestId !== searchRequestId) return;
      searchFailed = true;
      searchNote = reason(e, "ui_searchFailed");
    } finally {
      if (requestId === searchRequestId) searching = false;
    }
  }

  function uniqueResults(results: TrackSearch[]): TrackSearch[] {
    const seen: Record<string, true> = {};
    return results.filter((result) => !seen[result.remoteId] && (seen[result.remoteId] = true));
  }

  function likelyRemoteIdFor(trackerId: number): string | null {
    if (!likelyMatch) return null;
    if (likelyMatch.trackerRemote?.trackerId === trackerId) return likelyMatch.trackerRemote.remoteId;
    const name = (trackerFor(trackerId)?.name ?? "").toLowerCase();
    if (name.includes("anilist")) return likelyMatch.id > 0 ? String(likelyMatch.id) : null;
    if ((name.includes("myanimelist") || name === "mal") && likelyMatch.idMal) return String(likelyMatch.idMal);
    return null;
  }

  // Sources and trackers often name a work differently, so the title search can miss it; the
  // tracker's own names for the likely match find it, and it is listed first either way.
  async function withLikelyMatchFirst(trackerId: number, remoteId: string, query: string, results: TrackSearch[]) {
    const found = results.find((result) => result.remoteId === remoteId);
    if (found) return [found, ...results.filter((result) => result !== found)];
    const otherTitles = (likelyMatch?.titles ?? [])
      .filter((title) => title.trim() && title.trim().toLowerCase() !== query.toLowerCase())
      .slice(0, 2);
    for (const title of otherTitles) {
      try {
        const res = await gql<{ searchTracker: { trackSearches: TrackSearch[] } }>(
          SEARCH_TRACKER, { trackerId, query: title }
        );
        const match = res.searchTracker.trackSearches.find((result) => result.remoteId === remoteId);
        if (match) return [match, ...results];
      } catch {
        break;
      }
    }
    return results;
  }

  // ── Link / Unlink ──────────────────────────────────────────────────────────

  async function bind(match: TrackerMatch) {
    const result = searchResults.find((candidate) => candidate.remoteId === match.id);
    if (!result || choosing !== result.trackerId || linkingId !== null) return;
    const trackerId = result.trackerId;
    const alreadyLinked = recordFor(trackerId) !== undefined;
    const requestId = searchRequestId;
    linkingId = result.remoteId;
    try {
      const res = await gql<{ bindTrack: { trackRecord: TrackRecord } }>(
        BIND_TRACK, { mangaId, trackerId, remoteId: result.remoteId }
      );
      records = [...records.filter(r => r.trackerId !== trackerId), res.bindTrack.trackRecord];
      const privateUpdate = await setNewTrackerLinkPrivate(gql, {
        recordId: res.bindTrack.trackRecord.id,
        enabled: store.settings.trackPrivateByDefault,
        supportsPrivateTracking: trackerFor(trackerId)?.supportsPrivateTracking,
        alreadyLinked,
      }) as { updateTrack?: { trackRecord?: Partial<TrackRecord> | null } } | null;
      const updatedRecord = privateUpdate?.updateTrack?.trackRecord;
      if (updatedRecord) {
        records = records.map((record) => record.id === updatedRecord.id ? { ...record, ...updatedRecord } : record);
      }
      delete failures[trackerId];
      delete justSynced[trackerId];
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
      notifyTrackingStateChanged(trackerId);
      if (requestId === searchRequestId) leaveSearch();
    } catch (e) {
      if (requestId !== searchRequestId) return;
      searchFailed = true;
      searchNote = reason(e, "ui_failedToBind");
    } finally {
      linkingId = null;
    }
  }

  async function unbind(record: TrackRecord) {
    await run(record, "saving", "ui_failedToUnlink", async () => {
      await gql(UNBIND_TRACK, { recordId: record.id });
      records = records.filter(r => r.id !== record.id);
      delete justSynced[record.trackerId];
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
      notifyTrackingStateChanged(record.trackerId);
    });
  }

  // ── Update ─────────────────────────────────────────────────────────────────

  async function run(record: TrackRecord, kind: "saving" | "syncing", failure: string, work: () => Promise<void>) {
    const { trackerId } = record;
    if (busy[trackerId]) return;
    busy[trackerId] = kind;
    delete failures[trackerId];
    try {
      await work();
    } catch (e) {
      failures[trackerId] = reason(e, failure);
    } finally {
      delete busy[trackerId];
    }
  }

  /** Shows the change at once and puts the old value back when the tracker refuses it. */
  function update(record: TrackRecord, change: { status?: number; lastChapterRead?: number; scoreString?: string; private?: boolean }) {
    const { scoreString, ...shown } = change;
    records = records.map(r => r.id === record.id
      ? { ...r, ...shown, ...(scoreString === undefined ? {} : { displayScore: scoreString }) }
      : r);
    return run(record, "saving", "ui_updateFailed", async () => {
      try {
        const res = await gql<{ updateTrack: { trackRecord: TrackRecord } }>(UPDATE_TRACK, { recordId: record.id, ...change });
        patchRecord(res.updateTrack.trackRecord);
        justSynced[record.trackerId] = true;
      } catch (e) {
        records = records.map(r => r.id === record.id ? record : r);
        throw e;
      }
    });
  }

  function syncRecord(record: TrackRecord) {
    return run(record, "syncing", "ui_syncFailed", async () => {
      const res = await gql<{ fetchTrack: { trackRecord: TrackRecord } }>(FETCH_TRACK, { recordId: record.id });
      patchRecord(res.fetchTrack.trackRecord);
      justSynced[record.trackerId] = true;
    });
  }

  function patchRecord(updated: Partial<TrackRecord> & { id: number }) {
    records = records.map(r => r.id === updated.id ? { ...r, ...updated } : r);
    cache.clearGroup(CACHE_GROUPS.LIBRARY);
    notifyTrackingStateChanged(updated.trackerId ?? null);
  }

  function withRecord(serviceId: string, act: (record: TrackRecord) => unknown) {
    const record = recordFor(Number(serviceId));
    if (record) void act(record);
  }

  function openTrackerSettings() {
    onClose();
    setSettingsOpen(true);
    setRuntimeSettingsTab("tracking");
  }
</script>

<TrackerDialog
  title={mangaTitle}
  {coverUrl}
  {progressLabel}
  {progressPercent}
  {services}
  {loading}
  {loadError}
  emptyLabel={$_("ui_noTrackersConnected")}
  choosing={choosing === null ? null : String(choosing)}
  query={searchQuery}
  results={matches}
  {searching}
  {searchNote}
  {searchFailed}
  {linkingId}
  note={store.settings.trackAutoUpdate ?? true ? $_("tracking.updatesWhenFinished") : null}
  onchoose={choose}
  onback={leaveSearch}
  onquery={onSearchInput}
  onpick={bind}
  onstatus={(id, value) => withRecord(id, (record) => update(record, { status: Number(value) }))}
  onchapter={(id, chapter) => withRecord(id, (record) => update(record, { lastChapterRead: chapter }))}
  onscore={(id, value) => withRecord(id, (record) => update(record, { scoreString: value }))}
  onsync={(id) => withRecord(id, syncRecord)}
  onprivate={(id) => withRecord(id, (record) => update(record, { private: !record.private }))}
  onunlink={(id) => withRecord(id, unbind)}
  onretry={() => void load(mangaId)}
  onconnect={openTrackerSettings}
  onclose={onClose}
/>
