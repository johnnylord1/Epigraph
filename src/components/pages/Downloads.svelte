<script lang="ts">
  import { onMount } from "svelte";
  import { leaveView } from "../../lib/motion/motion";
  import { openExternal as openPath } from "../../lib/bridge";
  import { ArrowClockwise, ArrowLineUp, Book, BookOpen, CircleNotch, DotsThreeVertical, FolderOpen, FunnelSimple, MagnifyingGlass, Pause, Play, X } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { gql } from "../../lib/client";
  import { getServerUrl } from "../../lib/startupClient";
  import { trackFinishedAt } from "../../lib/downloads/finishedAt";
  import { formatRelativeTime } from "../../lib/i18n/format";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import AppTopbar from "../layout/AppTopbar.svelte";
  import ActivityButton from "../layout/ActivityButton.svelte";
  import WindowControlsInline from "../layout/WindowControlsInline.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import {
    GET_DOWNLOAD_STATUS,
    GET_DOWNLOADS_PATH,
    ENQUEUE_DOWNLOAD,
    START_DOWNLOADER,
    STOP_DOWNLOADER,
    DEQUEUE_DOWNLOAD,
    REORDER_DOWNLOAD,
  } from "../../lib/queries";
  import { chapterLabel } from "../../lib/library/chapterLabel";
  import type { DownloadQueueItem, DownloadStatus } from "../../lib/types";
  import { store, openHomeDashboard, engageSearch, disengageSearch, openSearchPalette, setActiveDownloads, setPausedDownloads, setNavPage, setSearchDownloads, setSearchQuery } from "../../store/state.svelte";
  import type { ActiveDownload, PausedDownloadItem } from "../../store/state.svelte";

  type DownloadVisualState = "downloading" | "paused" | "queued" | "error" | "finished";
  type DownloadFilter = "all" | DownloadVisualState;
  type DisplayDownloadItem = DownloadQueueItem & {
    localState?: "PAUSED";
    localOrder?: number;
  };
  interface ProgressSample {
    at: number;
    totalProgress: number;
  }

  let status: DownloadStatus | null = $state(null);
  // downloads.html `.done em`: when each finished chapter landed ("2 min ago"), kept locally.
  let finishedAt = $state.raw(new Map<number, number>());
  let hiddenFinishedChapterIds = $state.raw(new Set<number>());
  let failedCovers = $state(new Set<string>());
  let searchQuery = $state("");
  let downloadFilter = $state<DownloadFilter>("all");
  let filterPanelOpen = $state(false);
  let morePanelOpen = $state(false);
  let retryingFailed = $state(false);
  let openingFolder = $state(false);
  let pausingAll = $state(false);
  let resumingAll = $state(false);
  let dequeueing = $state(new Set<number>());
  let reordering = $state(new Set<number>());
  let pausingItems = $state(new Set<number>());
  let resumingItems = $state(new Set<number>());
  let itemOrder = $state(new Map<number, number>());
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let speedSample: ProgressSample | null = $state(null);
  let observedSpeedPerSecond = $state<number | null>(null);
  let initialLoadTimedOut = $state(false);
  let statusHydrated = $state(false);
  let statusRefreshInFlight = false;
  let pageMounted = false;
  let pauseStatusGeneration = 0;

  function syncPausedItems(next: PausedDownloadItem[]) {
    setPausedDownloads(next);
  }

  function getPausedItemsMap(): Map<number, PausedDownloadItem> {
    return new Map(store.pausedDownloads.map((item) => [item.chapterId, item]));
  }

  function toPausedDownloadItem(item: DisplayDownloadItem): PausedDownloadItem {
    return {
      chapterId: item.chapter.id,
      mangaId: item.chapter.mangaId,
      progress: item.progress,
      chapterName: item.chapter.name,
      pageCount: item.chapter.pageCount,
      mangaTitle: item.chapter.manga?.title ?? $_("downloads.unknownTitle"),
      thumbnailUrl: item.chapter.manga?.thumbnailUrl ?? "",
      order: item.localOrder ?? itemOrder.get(item.chapter.id) ?? 0,
    };
  }

  function fromPausedDownloadItem(item: PausedDownloadItem): DisplayDownloadItem {
    return {
      progress: item.progress,
      state: "QUEUED",
      localState: "PAUSED",
      localOrder: item.order,
      chapter: {
        id: item.chapterId,
        name: item.chapterName,
        mangaId: item.mangaId,
        pageCount: item.pageCount,
        manga: {
          id: item.mangaId,
          title: item.mangaTitle,
          thumbnailUrl: item.thumbnailUrl,
        },
      },
    };
  }

  function buildActiveDownloads(nextStatus: DownloadStatus | null, pausedItems: PausedDownloadItem[]): ActiveDownload[] {
    const merged = new Map<number, ActiveDownload>();
    (nextStatus?.queue ?? []).forEach((item) => {
      merged.set(item.chapter.id, {
        chapterId: item.chapter.id,
        mangaId: item.chapter.mangaId,
        progress: item.progress,
        state: item.state,
      });
    });
    pausedItems.forEach((item) => {
      if (!merged.has(item.chapterId)) {
        merged.set(item.chapterId, {
          chapterId: item.chapterId,
          mangaId: item.mangaId,
          progress: item.progress,
          state: "PAUSED",
        });
      }
    });
    return Array.from(merged.values());
  }

  function updateObservedSpeed(nextStatus: DownloadStatus) {
    const totalProgress = nextStatus.queue
      .filter((item) => item.state === "DOWNLOADING")
      .reduce((sum, item) => sum + item.progress, 0);
    const now = Date.now();

    if (speedSample) {
      const elapsed = Math.max((now - speedSample.at) / 1000, 0.001);
      const delta = Math.max(totalProgress - speedSample.totalProgress, 0);
      observedSpeedPerSecond = delta > 0 ? (delta * 100) / elapsed : (totalProgress > 0 ? 0 : null);
    }

    speedSample = { at: now, totalProgress };
  }

  function applyStatus(next: DownloadStatus) {
    if (!pageMounted) return;
    initialLoadTimedOut = false;
    const nextOrder = new Map(itemOrder);
    next.queue.forEach((item, index) => {
      nextOrder.set(item.chapter.id, index);
    });
    itemOrder = nextOrder;

    const nextPaused = getPausedItemsMap();
    next.queue.forEach((item) => {
      nextPaused.delete(item.chapter.id);
    });
    syncPausedItems(Array.from(nextPaused.values()));

    status = next;
    if (next.state === "STOPPED") pausingAll = false;
    if (hiddenFinishedChapterIds.size) {
      const stillHidden = new Set<number>();
      for (const item of next.queue) {
        if (item.state === "FINISHED" && hiddenFinishedChapterIds.has(item.chapter.id)) {
          stillHidden.add(item.chapter.id);
        }
      }
      if (stillHidden.size !== hiddenFinishedChapterIds.size) hiddenFinishedChapterIds = stillHidden;
    }
    finishedAt = trackFinishedAt(next.queue, {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: getServerUrl(),
    });
    updateObservedSpeed(next);
  }

  function leaveDownloads() {
    openHomeDashboard();
  }

  $effect(() => {
    if (store.searchContext === "downloads" && searchQuery !== store.searchQuery) {
      searchQuery = store.searchQuery;
    }
  });

  function toggleFilterPanel() {
    filterPanelOpen = !filterPanelOpen;
    if (filterPanelOpen) morePanelOpen = false;
  }

  function toggleMorePanel() {
    morePanelOpen = !morePanelOpen;
    if (morePanelOpen) filterPanelOpen = false;
  }

  function selectDownloadFilter(filter: DownloadFilter) {
    downloadFilter = filter;
    filterPanelOpen = false;
  }

  async function loadStatus() {
    if (!pageMounted || statusRefreshInFlight || pausingItems.size > 0) return;
    const generation = pauseStatusGeneration;
    statusRefreshInFlight = true;
    try {
      const data = await gql<{ downloadStatus: DownloadStatus }>(GET_DOWNLOAD_STATUS);
      // A snapshot requested before a dequeue can still show the old live queue.
      if (generation === pauseStatusGeneration) applyStatus(data.downloadStatus);
    } catch (error) {
      if (pageMounted) console.error(error);
    } finally {
      if (pageMounted) statusHydrated = true;
      statusRefreshInFlight = false;
    }
  }

  async function getDownloadsPath() {
    const data = await gql<{ settings: { downloadsPath: string } }>(GET_DOWNLOADS_PATH);
    return data.settings.downloadsPath ?? "";
  }

  function clearDownloadTimers() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function nextStatusPollDelay() {
    const liveQueue = status?.queue ?? [];
    const hasActiveWork = liveQueue.some((item) => item.state === "DOWNLOADING" || item.state === "QUEUED");
    return hasActiveWork || store.pausedDownloads.length > 0 ? 2000 : 8000;
  }

  function scheduleStatusPoll(delayMs?: number) {
    if (!pageMounted) return;
    clearDownloadTimers();
    pollTimer = setTimeout(async () => {
      pollTimer = null;
      await loadStatus();
      scheduleStatusPoll();
    }, delayMs ?? nextStatusPollDelay());
  }

  onMount(() => {
    pageMounted = true;
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (filterPanelOpen || morePanelOpen) {
          filterPanelOpen = false;
          morePanelOpen = false;
          return;
        }
        leaveDownloads();
      }
    };
    const initialLoadGuard = setTimeout(() => {
      if (!statusHydrated && status === null) {
        initialLoadTimedOut = true;
      }
    }, 1800);

    window.addEventListener("keydown", onKeydown);
    void loadStatus();
    scheduleStatusPoll(2000);

    return () => {
      pageMounted = false;
      clearTimeout(initialLoadGuard);
      window.removeEventListener("keydown", onKeydown);
      document.body.classList.remove("epigraph-downloads-search-engaged");
      clearDownloadTimers();
    };
  });

  $effect(() => {
    const nextActiveDownloads = buildActiveDownloads(status, store.pausedDownloads);
    if (sameActiveDownloads(nextActiveDownloads, store.activeDownloads)) return;
    setActiveDownloads(nextActiveDownloads);
  });

  async function pauseAll() {
    if (pausingAll || !status || activeCount === 0) return;
    pausingAll = true;
    const generation = ++pauseStatusGeneration;
    // The queue stops at once, but the server only answers when the page on the wire ends. Ask it sooner.
    scheduleStatusPoll(400);

    try {
      const data = await gql<{ stopDownloader: { downloadStatus: DownloadStatus } }>(STOP_DOWNLOADER);
      // Resumed meanwhile: this answer would show the queue stopped again.
      if (generation === pauseStatusGeneration) applyStatus(data.stopDownloader.downloadStatus);
    } catch (error) {
      console.error(error);
      await loadStatus();
    } finally {
      if (generation === pauseStatusGeneration) pausingAll = false;
    }
  }

  async function resumeAll() {
    if (resumingAll || pausedCount === 0) return;
    resumingAll = true;
    pauseStatusGeneration += 1;
    pausingAll = false;
    const pausedEntries = [...store.pausedDownloads].sort((left, right) => left.order - right.order);

    try {
      if (pausedEntries.length > 0) {
        syncPausedItems([]);
        for (const entry of pausedEntries) {
          await gql(ENQUEUE_DOWNLOAD, { chapterId: entry.chapterId });
          if (entry.order <= 0) {
            await gql(REORDER_DOWNLOAD, { chapterId: entry.chapterId, to: 0 });
          }
        }
      }
      await gql<{ startDownloader: { downloadStatus: DownloadStatus } }>(START_DOWNLOADER);
      await loadStatus();
    } catch (error) {
      console.error(error);
      syncPausedItems(pausedEntries);
      await loadStatus();
    } finally {
      resumingAll = false;
    }
  }

  function hideFinished() {
    if (finishedCount === 0) return;
    morePanelOpen = false;
    // Dismiss completed rows locally. The downloader and downloaded files are not changed.
    const hidden = new Set(hiddenFinishedChapterIds);
    for (const item of status?.queue ?? []) {
      if (item.state === "FINISHED") hidden.add(item.chapter.id);
    }
    hiddenFinishedChapterIds = hidden;
  }

  async function retryFailed() {
    if (retryingFailed || failedCount === 0) return;
    retryingFailed = true;
    morePanelOpen = false;

    try {
      const failedItems = queue.filter((item) => getVisualState(item) === "error");
      for (const item of failedItems) {
        // An earlier retry can take time. A later row may already have been retried
        // individually, or settled on the server, while this batch was waiting.
        const current = queue.find((entry) => entry.chapter.id === item.chapter.id);
        if (current && getVisualState(current) === "error") await resumeItem(current);
      }
      await loadStatus();
    } finally {
      retryingFailed = false;
    }
  }

  async function openDownloadsFolder() {
    if (openingFolder) return;
    openingFolder = true;
    morePanelOpen = false;

    try {
      const downloadsPath = await getDownloadsPath();
      if (downloadsPath) await openPath(downloadsPath);
    } catch (error) {
      console.error(error);
    } finally {
      openingFolder = false;
    }
  }

  async function dequeue(chapterId: number) {
    if (dequeueing.has(chapterId)) return;

    dequeueing = new Set(dequeueing).add(chapterId);

    const pausedItems = getPausedItemsMap();
    if (pausedItems.has(chapterId)) {
      pausedItems.delete(chapterId);
      syncPausedItems(Array.from(pausedItems.values()));
      const next = new Set(dequeueing);
      next.delete(chapterId);
      dequeueing = next;
      return;
    }

    if (status) {
      status = {
        ...status,
        queue: status.queue.filter((item) => item.chapter.id !== chapterId),
      };
    }

    try {
      await gql(DEQUEUE_DOWNLOAD, { chapterId });
      await loadStatus();
    } catch (error) {
      console.error(error);
      await loadStatus();
    } finally {
      const next = new Set(dequeueing);
      next.delete(chapterId);
      dequeueing = next;
    }
  }

  async function pauseItem(item: DownloadQueueItem) {
    const chapterId = item.chapter.id;
    const pausedItems = getPausedItemsMap();
    if (pausingItems.has(chapterId) || pausedItems.has(chapterId)) return;

    pauseStatusGeneration += 1;
    pausingItems = new Set(pausingItems).add(chapterId);
    pausedItems.set(chapterId, toPausedDownloadItem({
      ...item,
      localState: "PAUSED",
      localOrder: itemOrder.get(item.chapter.id) ?? status?.queue.findIndex((entry) => entry.chapter.id === item.chapter.id) ?? 0,
    }));
    syncPausedItems(Array.from(pausedItems.values()));

    if (status) {
      status = {
        ...status,
        queue: status.queue.filter((entry) => entry.chapter.id !== chapterId),
      };
    }

    try {
      await gql(DEQUEUE_DOWNLOAD, { chapterId });
    } catch (error) {
      console.error(error);
      const currentPaused = getPausedItemsMap();
      currentPaused.delete(chapterId);
      syncPausedItems(Array.from(currentPaused.values()));
    } finally {
      const next = new Set(pausingItems);
      next.delete(chapterId);
      pausingItems = next;
      await loadStatus();
    }
  }

  async function resumeItem(item: DisplayDownloadItem) {
    const chapterId = item.chapter.id;
    if (resumingItems.has(chapterId)) return;

    resumingItems = new Set(resumingItems).add(chapterId);

    const pausedItems = getPausedItemsMap();
    const pausedEntry = pausedItems.get(chapterId) ?? toPausedDownloadItem(item);
    pausedItems.delete(chapterId);
    syncPausedItems(Array.from(pausedItems.values()));

    try {
      if (!item.localState && status?.queue.some((entry) => entry.chapter.id === chapterId)) {
        await gql(DEQUEUE_DOWNLOAD, { chapterId });
      }
      const data = await gql<{ enqueueChapterDownload: { downloadStatus: DownloadStatus } }>(ENQUEUE_DOWNLOAD, { chapterId });
      if (pausedEntry.order <= 0) {
        await gql(REORDER_DOWNLOAD, { chapterId, to: 0 });
      }
      applyStatus(data.enqueueChapterDownload.downloadStatus);
    } catch (error) {
      console.error(error);
      syncPausedItems([...store.pausedDownloads, pausedEntry]);
      await loadStatus();
    } finally {
      const next = new Set(resumingItems);
      next.delete(chapterId);
      resumingItems = next;
    }
  }

  async function moveToTop(chapterId: number) {
    if (reordering.has(chapterId)) return;

    const pausedItems = getPausedItemsMap();
    if (pausedItems.has(chapterId)) {
      const pausedItem = pausedItems.get(chapterId);
      if (!pausedItem) return;
      const nextBusy = new Set(reordering);
      nextBusy.add(chapterId);
      reordering = nextBusy;

      pausedItems.set(chapterId, {
        ...pausedItem,
        order: -1,
      });
      syncPausedItems(Array.from(pausedItems.values()));
      itemOrder = new Map(itemOrder).set(chapterId, -1);

      const next = new Set(reordering);
      next.delete(chapterId);
      reordering = next;
      return;
    }

    if (!status) return;

    const nextBusy = new Set(reordering);
    nextBusy.add(chapterId);
    reordering = nextBusy;

    const currentIndex = status.queue.findIndex((item) => item.chapter.id === chapterId);
    if (currentIndex > 0) {
      const reordered = [...status.queue];
      const [selected] = reordered.splice(currentIndex, 1);
      reordered.unshift(selected);
      status = { ...status, queue: reordered };
    }

    try {
      const data = await gql<{ reorderChapterDownload: { downloadStatus: DownloadStatus } }>(REORDER_DOWNLOAD, {
        chapterId,
        to: 0,
      });
      applyStatus(data.reorderChapterDownload.downloadStatus);
    } catch (error) {
      console.error(error);
      await loadStatus();
    } finally {
      const next = new Set(reordering);
      next.delete(chapterId);
      reordering = next;
    }
  }

  function matchesSearch(item: DisplayDownloadItem, query: string) {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return true;

    return (
      (item.chapter.manga?.title ?? "").toLowerCase().includes(normalized) ||
      item.chapter.name.toLowerCase().includes(normalized)
    );
  }

  function getVisualState(item: DisplayDownloadItem): DownloadVisualState {
    if (item.localState === "PAUSED") return "paused";
    if (item.state === "ERROR") return "error";
    if (item.state === "FINISHED") return "finished";
    if (status?.state === "STOPPED") return "paused";
    if (item.state === "QUEUED") return "queued";
    return "downloading";
  }

  function rememberCoverFailure(key: string) {
    failedCovers = new Set(failedCovers).add(key);
  }

  function workCoverUrl(path: string | null | undefined): string {
    return resolveMangaCoverUrl(path, {
      context: "downloads",
      cacheGeneration: store.libraryCoverCacheGeneration,
    });
  }

  function getStatusText(item: DisplayDownloadItem) {
    const visualState = getVisualState(item);
    const percent = Math.round(item.progress * 100);

    if (visualState === "error") return $_("downloads.status.failed");
    if (visualState === "finished") return $_("downloads.status.finished");
    if (visualState === "queued") return $_("downloads.status.queued");
    if (visualState === "paused") return $_("downloads.status.pausedPercent", { values: { percent } });
    return `${percent}%`;
  }

  function getActionIcon(item: DisplayDownloadItem) {
    const visualState = getVisualState(item);
    if (visualState === "downloading" || visualState === "queued") return "pause";
    if (visualState === "paused") return "play_arrow";
    if (visualState === "error") return "replay";
    if (visualState === "finished") return "done";
    return "pause";
  }

  function getActionLabel(item: DisplayDownloadItem) {
    const visualState = getVisualState(item);
    if (visualState === "downloading" || visualState === "queued") return $_("downloads.actions.pause");
    if (visualState === "paused") return $_("downloads.actions.resume");
    if (visualState === "error") return $_("downloads.actions.retry");
    if (visualState === "finished") return $_("downloads.actions.completed");
    return $_("downloads.actions.pause");
  }

  function isActionBusy(item: DisplayDownloadItem) {
    return reordering.has(item.chapter.id) || pausingItems.has(item.chapter.id) || resumingItems.has(item.chapter.id);
  }

  let queue: DisplayDownloadItem[] = $derived.by((): DisplayDownloadItem[] => {
    const liveQueue = status?.queue ?? [];
    const merged = [
      ...liveQueue.flatMap((item, index) => {
        if (item.state === "FINISHED" && hiddenFinishedChapterIds.has(item.chapter.id)) return [];
        return [{ ...item, localOrder: itemOrder.get(item.chapter.id) ?? index }];
      }),
      ...store.pausedDownloads.map(fromPausedDownloadItem),
    ];

    return merged.sort((left, right) => {
      const leftOrder = left.localOrder ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = right.localOrder ?? Number.MAX_SAFE_INTEGER;
      if (leftOrder !== rightOrder) return leftOrder - rightOrder;
      return left.chapter.id - right.chapter.id;
    });
  });
  $effect(() => {
    setSearchDownloads([
      ...store.novelDownloads.map((novel) => ({
        novelId: novel.novelId,
        mangaTitle: novel.title,
        chapterName: $_("novelDetail_download_progress", { done: novel.done, total: novel.total }),
        progress: novel.total > 0 ? novel.done / novel.total : 0,
        status: "DOWNLOADING",
        image: novel.coverUrl ?? null,
      })),
      ...queue.map((item) => ({
        chapterId: item.chapter.id,
        mangaTitle: item.chapter.manga?.title ?? $_("downloads.unknownTitle"),
        chapterName: item.chapter.name,
        progress: item.progress,
        status: item.state,
        image: item.chapter.manga?.thumbnailUrl ?? null,
      })),
    ]);
  });
  let filteredQueue: DisplayDownloadItem[] = $derived(queue.filter((item: DisplayDownloadItem) => {
    if (!matchesSearch(item, searchQuery)) return false;
    return downloadFilter === "all" || getVisualState(item) === downloadFilter;
  }));
  type DownloadWorkGroup = { id: string; title: string; cover: string | null; items: DisplayDownloadItem[] };
  const groupByWork = (items: DisplayDownloadItem[]): DownloadWorkGroup[] => {
    const groups = new Map<string, DownloadWorkGroup>();
    for (const item of items) {
      const manga = item.chapter.manga;
      const id = String(item.chapter.mangaId);
      const group = groups.get(id) ?? {
        id,
        title: manga?.title ?? $_("downloads.unknownTitle"),
        cover: manga?.thumbnailUrl ?? null,
        items: [],
      };
      group.items.push(item);
      groups.set(id, group);
    }
    return Array.from(groups.values());
  };
  let activeWorkGroups: DownloadWorkGroup[] = $derived(groupByWork(filteredQueue.filter((item) => getVisualState(item) !== "finished")));
  let finishedWorkGroups: DownloadWorkGroup[] = $derived(groupByWork(filteredQueue.filter((item) => getVisualState(item) === "finished")));
  // A novel being saved is always an active download, found by its title.
  let filteredNovelDownloads = $derived(store.novelDownloads.filter((novel) => {
    const normalized = searchQuery.trim().toLowerCase();
    if (normalized && !novel.title.toLowerCase().includes(normalized)) return false;
    return downloadFilter === "all" || downloadFilter === "downloading";
  }));
  let activeWorkTotal: number = $derived(activeWorkGroups.length + filteredNovelDownloads.length);
  let queueSize: number = $derived(queue.length);
  let activeCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "downloading").length);
  let pausedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "paused").length);
  let queuedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "queued").length);
  let failedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "error").length);
  let finishedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "finished").length);
  let unfinishedCount: number = $derived(queueSize - finishedCount);
  let speedSummary: string = $derived(
    activeCount === 0 ? $_("downloads.summary.idle") : observedSpeedPerSecond === null ? $_("downloads.summary.measuring") : `${formatObservedSpeed(observedSpeedPerSecond)}/s`,
  );
  let summaryStatus: string = $derived(
    queueSize === 0
      ? $_("downloads.summary.noneQueued")
      : activeCount > 0 && pausedCount > 0
        ? $_("downloads.summary.counts", { values: { active: activeCount, paused: pausedCount } })
        : activeCount > 0
          ? $_("downloads.summary.activeOnly", { values: { active: activeCount } })
          : pausedCount > 0
            ? $_("downloads.summary.pausedOnly", { values: { paused: pausedCount } })
            : "",
  );

  function formatChapterCount(count: number): string {
    return count === 1 ? $_("preview_chapterCountOne") : $_("detail_chapterCount", { count });
  }

  function splitChapterLabel(name: string): { num: string; title: string } {
    const trimmed = name.trim();
    const match = trimmed.match(/^(?:chapter|ch\.?|ep\.?|episode)\s*(\d+(?:\.\d+)?)\s*(?:[:\-–—·]\s*(.+))?$/i);
    if (!match) return { num: "", title: trimmed };
    const num = match[1];
    return { num, title: match[2]?.trim() ?? "" };
  }

  function formatObservedSpeed(value: number): string {
    return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}%`;
  }

  function sameActiveDownloads(left: ActiveDownload[], right: ActiveDownload[]) {
    if (left.length !== right.length) return false;

    return left.every((entry, index) => {
      const other = right[index];
      return !!other
        && entry.chapterId === other.chapterId
        && entry.mangaId === other.mangaId
        && entry.progress === other.progress
        && entry.state === other.state;
    });
  }
</script>

<div class="root n-page-shell epigraph-port--downloads" out:leaveView|global>
  <AppTopbar className="downloads-topbar">
    {#snippet center()}
      <div class="n-search" data-component="search-bar">
        <span class="n-search__icon" aria-hidden="true"><MagnifyingGlass size={16} /></span>
        <input
          class="n-search__input"
          type="text"
          role="combobox"
          aria-expanded={store.searchOpen}
          aria-controls="epigraph-search-results"
          aria-activedescendant={store.searchOpen ? store.searchActiveResultId ?? undefined : undefined}
          aria-autocomplete="list"
          placeholder={$_("downloads.searchPlaceholder")}
          value={searchQuery}
          onfocus={engageSearch}
          onclick={engageSearch}
          onblur={disengageSearch}
          oninput={(event) => {
            searchQuery = (event.currentTarget as HTMLInputElement).value;
            setSearchQuery(searchQuery);
            if (searchQuery.trim()) openSearchPalette("downloads", searchQuery);
          }}
        />
      </div>
    {/snippet}
    {#snippet right()}
      <div class="downloads-topbar-menu">
        <button
          class="n-icon-btn"
          class:is-active={filterPanelOpen || downloadFilter !== "all"}
          type="button"
          title={$_("downloads.filter.title")}
          aria-label={$_("downloads.filter.title")}
          aria-expanded={filterPanelOpen}
          onclick={toggleFilterPanel}
        >
          <FunnelSimple size={18} aria-hidden="true" />
        </button>
        {#if filterPanelOpen}
          <div class="downloads-menu-panel downloads-filter-panel n-popover-surface n-popover-menu" role="menu">
            <p class="n-popover-label">{$_("downloads.filter.show")}</p>
            {#each [
              { id: "all", label: $_("downloads.filter.all"), count: queueSize + store.novelDownloads.length },
              { id: "downloading", label: $_("downloads.filter.active"), count: activeCount + store.novelDownloads.length },
              { id: "queued", label: $_("downloads.filter.queued"), count: queuedCount },
              { id: "paused", label: $_("downloads.filter.paused"), count: pausedCount },
              { id: "error", label: $_("downloads.filter.failed"), count: failedCount },
              { id: "finished", label: $_("downloads.filter.finished"), count: finishedCount },
            ] as option}
              <button
                type="button"
                class="n-popover-item"
                class:is-selected={downloadFilter === option.id}
                role="menuitemradio"
                aria-checked={downloadFilter === option.id}
                onclick={() => selectDownloadFilter(option.id as DownloadFilter)}
              >
                <span>{option.label}</span>
                <small>{option.count}</small>
              </button>
            {/each}
          </div>
        {/if}
      </div>
      <div class="downloads-topbar-menu">
        <button
          class="n-icon-btn"
          class:is-active={morePanelOpen}
          type="button"
          title={$_("downloads.more.title")}
          aria-label={$_("downloads.more.title")}
          aria-expanded={morePanelOpen}
          onclick={toggleMorePanel}
        >
          <DotsThreeVertical size={18} weight="bold" aria-hidden="true" />
        </button>
        {#if morePanelOpen}
          <div class="downloads-menu-panel downloads-more-panel n-popover-surface n-popover-menu" role="menu">
            <p class="n-popover-label">{$_("downloads.more.queueActions")}</p>
            <button
              type="button"
              class="n-popover-item"
              role="menuitem"
              disabled={finishedCount === 0}
              onclick={hideFinished}
            >
              <span>{$_("downloads.actions.hideFinished")}</span>
              <small>{finishedCount}</small>
            </button>
            <button
              type="button"
              class="n-popover-item"
              role="menuitem"
              disabled={failedCount === 0 || retryingFailed}
              onclick={retryFailed}
            >
              <span>{retryingFailed ? $_("downloads.actions.retrying") : $_("downloads.actions.retryFailed")}</span>
              <small>{failedCount}</small>
            </button>
            <button
              type="button"
              class="n-popover-item"
              role="menuitem"
              disabled={openingFolder}
              onclick={openDownloadsFolder}
            >
              <span>{openingFolder ? $_("downloads.actions.opening") : $_("downloads.actions.openFolder")}</span>
              <FolderOpen size={15} aria-hidden="true" />
            </button>
          </div>
        {/if}
      </div>
      <ActivityButton />
      <WindowControlsInline />
    {/snippet}
  </AppTopbar>

  <div class="downloads-scroll n-content">
    <div class="downloads-page">
      <header class="downloads-page__header">
        <div>
          <h1 class="ep-h1">{$_("shell.navigation.downloads")}</h1>
          <!-- An empty queue says so once, in the page below; the header line only counts a real queue. -->
          {#if unfinishedCount > 0}
            <p class="downloads-page__summary"><strong>{unfinishedCount}</strong> {unfinishedCount === 1 ? $_("downloads.chapterUnitOne") : $_("ui_chapters")}{summaryStatus ? ` · ${summaryStatus}` : ""}</p>
          {/if}
        </div>
        <div class="downloads-page__header-actions">
          {#if pausedCount > 0}
            <button class="ep-link" type="button" onclick={resumeAll} disabled={resumingAll}>
              {#if resumingAll}<CircleNotch size={15} class="anim-spin" />{:else}<Play size={14} weight="fill" aria-hidden="true" />{/if}
              {$_("downloads.actions.resumeAll")}
            </button>
          {/if}
          {#if activeCount > 0}
            <button class="ep-link" type="button" onclick={pauseAll} disabled={pausingAll}>
              {#if pausingAll}<CircleNotch size={15} class="anim-spin" />{:else}<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M8.5 5.5v13M15.5 5.5v13" /></svg>{/if}
              {$_("downloads.actions.pauseAll")}
            </button>
          {/if}
        </div>
      </header>

      {#if initialLoadTimedOut && status === null}
        <p class="downloads-load-note" role="status">{$_("downloads.load.slow")}</p>
      {/if}
      {#if !statusHydrated && status === null}
        <p class="downloads-load-note" role="status">{$_("downloads.load.loading")}</p>
      {/if}

      {#if activeWorkGroups.length > 0 || filteredNovelDownloads.length > 0}
        <section class="downloads-section" data-download-section="active" aria-labelledby="downloads-active-heading">
          <header class="downloads-section__header">
            <h2 id="downloads-active-heading">{$_("downloads.section.active")}</h2>
            <span>{activeWorkTotal === 1 ? $_("settings.library.workOne") : $_("settings.library.worksCount", { values: { count: activeWorkTotal } })}</span>
          </header>
          <div class="downloads-work-grid">
            {#each filteredNovelDownloads as novel (novel.novelId)}
              {@const coverUrl = workCoverUrl(novel.coverUrl)}
              {@const coverKey = `${novel.novelId}:${coverUrl}`}
              <article class="downloads-work downloads-work--novel" data-download-novel-id={novel.novelId}>
                {#if coverUrl && !failedCovers.has(coverKey)}
                  <img class="downloads-work__cover" src={coverUrl} alt="" loading="lazy" onerror={() => rememberCoverFailure(coverKey)} />
                {:else}
                  <span class="downloads-work__cover downloads-work__cover--placeholder" aria-hidden="true"><Book size={20} /></span>
                {/if}
                <div class="downloads-work__body">
                  <header class="downloads-work__header"><h3 title={novel.title}>{novel.title}</h3></header>
                <div class="downloads-item__detail">
                  <span>{$_("novelDetail_download_progress", { done: novel.done, total: novel.total })}</span>
                  <span>{novel.total > 0 ? Math.round((novel.done / novel.total) * 100) : 0}%</span>
                </div>
                <div class="downloads-progress ep-line ep-line--ok" role="progressbar" aria-label={novel.title} aria-valuemin="0" aria-valuemax="100" aria-valuenow={novel.total > 0 ? Math.round((novel.done / novel.total) * 100) : 0}>
                  <span class="ep-line__fill" style:--ep-line-progress={(novel.total > 0 ? Math.round((novel.done / novel.total) * 100) : 0) + "%"}></span>
                </div>
                </div>
              </article>
            {/each}
            {#each activeWorkGroups as group (group.id)}
              {@const coverUrl = workCoverUrl(group.cover)}
              {@const coverKey = `${group.id}:${coverUrl}`}
              {@const groupFailedItems = group.items.filter((item) => getVisualState(item) === "error")}
              <article class="downloads-work" data-download-work-id={group.id}>
                {#if coverUrl && !failedCovers.has(coverKey)}
                  <img class="downloads-work__cover" src={coverUrl} alt="" loading="lazy" onerror={() => rememberCoverFailure(coverKey)} />
                {:else}
                  <span class="downloads-work__cover downloads-work__cover--placeholder" aria-hidden="true"><BookOpen size={20} /></span>
                {/if}
                <div class="downloads-work__body">
                <header class="downloads-work__header">
                  <h3 title={group.title}>{group.title}</h3>
                </header>
                <!-- downloads.html `.ws`: the count, then Retry on the line's far edge when chapters failed. -->
                <div class="downloads-work__count">
                  <span class:is-failed={groupFailedItems.length === group.items.length}>
                    {groupFailedItems.length === group.items.length
                      ? (groupFailedItems.length === 1 ? $_("downloads.groupFailedOne") : $_("downloads.groupFailedMany", { count: groupFailedItems.length }))
                      : formatChapterCount(group.items.length)}
                  </span>
                  {#if groupFailedItems.length > 0}
                    <button class="ep-link ep-link--accent" type="button" onclick={() => groupFailedItems.forEach((item) => void resumeItem(item))}>
                      {$_("downloads.actions.retry")}
                    </button>
                  {/if}
                </div>
                {#each group.items as item (item.chapter.id)}
                  {@const visualState = getVisualState(item)}
                  {@const percent = Math.round(item.progress * 100)}
                  {@const isRemoving = dequeueing.has(item.chapter.id)}
                  {@const isActionPending = isActionBusy(item)}
                  {@const chapterParts = splitChapterLabel(item.chapter.name)}
                  {@const showsLine = visualState === "downloading" || visualState === "paused"}
                  {@const pauseLabel = visualState === "error" ? $_("downloads.actions.retry") : visualState === "paused" ? $_("downloads.actions.resume") : $_("downloads.actions.pause")}
                  <!-- downloads.html `.ch`: number, title, status; only the chapter on the wire draws its line.
                       The row's actions take the status's place while it is hovered or focused. -->
                  <div class="downloads-item" class:is-now={showsLine} class:is-failed={visualState === "error"} class:is-paused={visualState === "paused"} data-download-chapter-id={item.chapter.id} data-download-state={visualState}>
                    <div class="downloads-item__detail">
                      {#if chapterParts.num && chapterParts.title}<span class="downloads-item__num">{chapterParts.num}</span>{/if}
                      <span class="downloads-item__chapter" title={item.chapter.name}>{chapterParts.title || chapterLabel(item.chapter.name)}</span>
                      <span class="downloads-item__status" class:is-failed={visualState === "error"}>
                        {getStatusText(item)}
                      </span>
                    </div>
                    {#if showsLine}
                      <div class="downloads-item__line" class:is-downloading={visualState === "downloading"} role="progressbar" aria-label={item.chapter.name} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}>
                        <span class="downloads-item__line-fill" style:--ep-line-progress={percent + "%"}></span>
                      </div>
                    {/if}
                    <div class="downloads-item__actions">
                      {#if visualState !== "finished" && visualState !== "queued"}
                        <button class="ep-ib downloads-icon-action" type="button" aria-label={pauseLabel} title={pauseLabel} onclick={() => visualState === "downloading" ? pauseItem(item) : resumeItem(item)} disabled={isActionPending}>
                          {#if isActionPending}<CircleNotch size={14} class="anim-spin" />{:else if visualState === "error"}<ArrowClockwise size={14} />{:else if visualState === "paused"}<Play size={14} />{:else}<Pause size={14} />{/if}
                        </button>
                      {/if}
                      <button class="ep-ib downloads-icon-action" type="button" aria-label={$_("downloads.actions.moveTop")} title={$_("downloads.actions.moveTop")} onclick={() => moveToTop(item.chapter.id)} disabled={visualState === "finished" || isActionPending || queueSize <= 1}>
                        <ArrowLineUp size={14} />
                      </button>
                      <button class="ep-ib downloads-icon-action" type="button" aria-label={$_("downloads.actions.remove")} title={$_("downloads.actions.remove")} onclick={() => dequeue(item.chapter.id)} disabled={isRemoving}>
                        {#if isRemoving}<CircleNotch size={14} class="anim-spin" />{:else}<X size={14} />{/if}
                      </button>
                    </div>
                  </div>
                {/each}
                </div>
              </article>
            {/each}
          </div>
        </section>
      {/if}

      {#if finishedWorkGroups.length > 0}
        <section class="downloads-section downloads-section--finished" data-download-section="finished" aria-labelledby="downloads-finished-heading">
          <header class="downloads-section__header">
            <h2 id="downloads-finished-heading">{$_("downloads.filter.finished")}</h2>
            <span>{finishedCount}</span>
            <button class="ep-link downloads-section__clear" type="button" onclick={hideFinished}>{$_("downloads.actions.hideFinished")}</button>
          </header>
          <!-- downloads.html `.fin`: one small row per chapter, "Ch. 91 · The Lantern Keeper", three to a line. -->
          <div class="downloads-finished-grid">
            {#each finishedWorkGroups as group (group.id)}
              {@const coverUrl = workCoverUrl(group.cover)}
              {@const coverKey = `${group.id}:${coverUrl}`}
              {#each group.items as item (item.chapter.id)}
                {@const chapterParts = splitChapterLabel(item.chapter.name)}
                {@const doneAt = finishedAt.get(item.chapter.id)}
                <div class="downloads-finished-row" data-download-finished-row data-download-work-id={group.id} data-download-chapter-id={item.chapter.id}>
                  {#if coverUrl && !failedCovers.has(coverKey)}
                    <img class="downloads-work__cover downloads-finished-row__cover" src={coverUrl} alt="" loading="lazy" onerror={() => rememberCoverFailure(coverKey)} />
                  {:else}
                    <span class="downloads-work__cover downloads-finished-row__cover" aria-hidden="true"></span>
                  {/if}
                  <span class="downloads-finished-row__title" title={`${item.chapter.name} · ${group.title}`}>{chapterParts.num ? $_("downloads.chapterShort", { number: String(Number(chapterParts.num)) }) : item.chapter.name} <span>·</span> <span>{group.title}</span></span>
                  <span class="downloads-finished-row__end">
                    {#if doneAt}<em class="downloads-finished-row__time">{formatRelativeTime(doneAt)}</em>{/if}
                    <button class="ep-ib downloads-icon-action" type="button" aria-label={$_("downloads.actions.remove")} title={$_("downloads.actions.remove")} onclick={() => dequeue(item.chapter.id)} disabled={dequeueing.has(item.chapter.id)}>
                      <X size={14} />
                    </button>
                  </span>
                </div>
              {/each}
            {/each}
          </div>
        </section>
      {/if}

      {#if activeWorkGroups.length === 0 && filteredNovelDownloads.length === 0 && finishedWorkGroups.length === 0}
        <div class="downloads-empty">
          {#if queueSize === 0 && store.novelDownloads.length === 0}
            <NocturneState icon="download" title={$_("downloads.summary.noneQueued")} body={$_("downloads.empty.none")} actions={[{ label: $_("downloads.empty.openLibrary"), kind: "link", onClick: () => setNavPage("library") }]} />
          {:else}
            <NocturneState icon="search" title={$_("downloads.empty.noSearchMatch")} />
          {/if}
        </div>
      {/if}
      <div class="downloads-bottom-spacer"></div>
    </div>
  </div>
</div>
<style>
  .root {
    position: relative;
    min-width: 0;
    min-height: 0;
    height: 100%;
    overflow: hidden;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
  }

  .downloads-topbar-menu {
    position: relative;
    display: flex;
    align-items: center;
  }

  .downloads-scroll {
    min-height: 0;
    overflow: auto;
  }

  .downloads-page {
    /* The same fluid gutter as the Library and Settings, so titles share one left edge. */
    padding: 32px clamp(28px, 3.4cqw, 56px) 44px;
  }

  .downloads-page__header,
  .downloads-section__header,
  .downloads-work__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
  }

  .downloads-page__header {
    align-items: flex-start;
  }

  .downloads-page__summary {
    margin: 8px 0 0;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 18px;
    font-variant-numeric: tabular-nums;
  }

  .downloads-page__summary strong {
    color: var(--ep-ink-1);
    font-weight: var(--weight-medium);
  }

  .downloads-page__header h1 {
    margin: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 24px;
    font-weight: 600;
    line-height: 30px;
    letter-spacing: -0.025em;
  }

  /* `.top` lines Pause all up on the title's baseline. */
  .downloads-page__header-actions {
    display: flex;
    align-items: center;
    gap: 20px;
    margin-top: 9px;
  }

  .downloads-page__header-actions .ep-link {
    line-height: 18px;
  }

  .downloads-page__header-actions .ep-link:disabled,
  .downloads-section__clear:disabled {
    color: var(--ep-ink-3);
    cursor: default;
  }

  /* downloads.html `.sh`: a quiet label 44px under what precedes it, 18px above its rows. */
  .downloads-section {
    margin-top: 44px;
  }

  .downloads-work__count .is-failed {
    color: var(--ep-danger);
  }

  .downloads-section__header {
    align-items: baseline;
    justify-content: flex-start;
    gap: 8px;
    margin-bottom: 18px;
  }

  .downloads-section__header h2 {
    margin: 0;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
  }

  .downloads-section__header > span {
    color: var(--ep-ink-3);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .downloads-section__clear {
    margin-left: auto;
    font-size: 12.5px;
  }

  .downloads-work-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 400px), 1fr));
    gap: 40px 72px;
  }

  .downloads-finished-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    column-gap: 72px;
  }

  .downloads-work {
    display: grid;
    grid-template-columns: 60px minmax(0, 1fr);
    align-items: start;
    column-gap: 20px;
    min-width: 0;
  }

  .downloads-work__cover {
    display: grid;
    place-items: center;
    width: 60px;
    height: 90px;
    flex: none;
    overflow: hidden;
    border-radius: var(--ep-radius-cover);
    background: var(--ep-bg-lift);
    color: var(--ep-ink-3);
    object-fit: cover;
  }

  .downloads-work__cover--placeholder {
    aspect-ratio: 2 / 3;
  }

  .downloads-work__body {
    min-width: 0;
  }

  .downloads-work__header {
    justify-content: flex-start;
  }

  .downloads-work__header h3,
  .downloads-work--novel h3 {
    overflow: hidden;
    margin: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-display);
    font-size: 17px;
    font-weight: 500;
    line-height: 22px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .downloads-work__count { display: flex; gap: 14px; margin: 2px 0 10px; color: var(--ep-ink-3); font-size: 12.5px; line-height: 18px; font-variant-numeric: tabular-nums; }
  .downloads-work__count .ep-link { margin-left: auto; font-size: 12.5px; line-height: 18px; }

  .downloads-item {
    position: relative;
    min-width: 0;
    height: 32px;
    color: var(--ep-ink-2);
    transition: color var(--motion-duration-normal);
  }

  .downloads-item.is-now,
  .downloads-item:hover {
    color: var(--ep-ink-1);
  }

  .downloads-item__detail {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    height: 32px;
    color: inherit;
    font-size: 13px;
    line-height: 18px;
  }

  .downloads-item__num {
    flex: 0 0 34px;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .downloads-item__chapter {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .downloads-item__status {
    flex: none;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .downloads-item.is-now .downloads-item__status {
    color: var(--ep-ok);
  }

  .downloads-item__status.is-failed {
    color: var(--ep-danger);
  }

  .downloads-item.is-paused .downloads-item__status {
    color: var(--ep-warn);
  }

  /* `.ch.now .ln`: a 2px mint line under the title, a lighter band running through it. */
  .downloads-item__line {
    position: absolute;
    left: 44px;
    right: 0;
    bottom: 2px;
    height: 2px;
    overflow: hidden;
    border-radius: var(--radius-xs);
    background: var(--ep-line);
  }

  .downloads-item__line-fill {
    position: relative;
    display: block;
    width: var(--ep-line-progress, 0%);
    height: 100%;
    overflow: hidden;
    border-radius: var(--radius-xs);
    background: var(--ep-ink-3);
    transition: width var(--duration-slow) linear;
  }

  .downloads-item__line.is-downloading .downloads-item__line-fill {
    background: var(--ep-ok);
  }

  .downloads-item__line.is-downloading .downloads-item__line-fill::after {
    position: absolute;
    inset-block: 0;
    left: -40%;
    width: 40%;
    content: "";
    background: var(--ep-ink-1);
    opacity: var(--ep-glow-opacity);
    pointer-events: none;
    animation: dl-flow 2.2s linear infinite;
  }

  @keyframes dl-flow {
    from { left: -40%; }
    to { left: 100%; }
  }

  .downloads-progress {
    position: relative;
    width: 100%;
    margin-top: 7px;
  }

  .downloads-progress .ep-line__fill {
    width: var(--ep-line-progress, 0%);
  }

  /* The row's actions stand where its status was while it is hovered or focused. */
  .downloads-item__actions {
    position: absolute;
    top: 3px;
    right: -5px;
    display: flex;
    align-items: center;
    gap: 2px;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-duration-normal);
  }
  .downloads-item:hover .downloads-item__actions,
  .downloads-item:focus-within .downloads-item__actions { opacity: 1; pointer-events: auto; }
  .downloads-item:hover .downloads-item__detail,
  .downloads-item:focus-within .downloads-item__detail { padding-right: 80px; }
  .downloads-item:hover .downloads-item__status,
  .downloads-item:focus-within .downloads-item__status { display: none; }

  .downloads-icon-action {
    width: 26px;
    height: 26px;
    color: var(--ep-ink-3);
  }

  .downloads-icon-action:hover:not(:disabled) {
    color: var(--ep-ink-1);
  }

  .downloads-work--novel {
    padding: 0;
    border: 0;
  }

  .downloads-work--novel h3 {
    margin: 0;
  }

  /* `.done`: a small cover, "Ch. 91 · work", Remove on hover at the edge. */
  .downloads-finished-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    height: 36px;
    color: var(--ep-ink-2);
    font-size: 13px;
    line-height: 18px;
  }

  .downloads-finished-row__cover {
    width: 18px;
    height: 27px;
    border-radius: calc(var(--ep-radius-cover) / 2);
  }

  .downloads-finished-row__title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .downloads-finished-row__title span {
    color: var(--ep-ink-3);
  }

  /* the time and the remove button share the row's end: hover swaps one for the other */
  .downloads-finished-row__end {
    display: grid;
    flex: none;
    align-items: center;
    justify-items: end;
    margin-left: auto;
  }

  .downloads-finished-row__end > * {
    grid-area: 1 / 1;
  }

  .downloads-finished-row__time {
    color: var(--ep-ink-3);
    font-size: 12px;
    font-style: normal;
    white-space: nowrap;
    transition: opacity var(--motion-duration-normal);
  }

  .downloads-finished-row:hover .downloads-finished-row__time,
  .downloads-finished-row:focus-within .downloads-finished-row__time {
    opacity: 0;
  }

  .downloads-finished-row .downloads-icon-action {
    flex: none;
    margin: 0 -5px 0 0;
    opacity: 0;
    transition: opacity var(--motion-duration-normal);
  }

  .downloads-finished-row:hover .downloads-icon-action,
  .downloads-finished-row:focus-within .downloads-icon-action {
    opacity: 1;
  }

  .downloads-load-note {
    padding: 18px 0;
    color: var(--ep-ink-3);
    font-size: 13px;
  }

  .downloads-empty {
    padding-top: 28px;
  }

  .downloads-bottom-spacer {
    height: 26px;
  }

  .downloads-scroll :global(button:focus-visible) {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
  }

  @media (max-width: 760px) {
    .downloads-page {
      padding: 22px 20px 34px;
    }

    .downloads-page__header {
      align-items: flex-start;
      flex-direction: column;
      gap: 16px;
      padding-bottom: 18px;
    }

    .downloads-page__header h1 { font-size: 24px; }

    .downloads-work-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 460px) {
    .downloads-page {
      padding-inline: 16px;
    }

    .downloads-page__header-actions {
      gap: 16px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .downloads-scroll *,
    .downloads-scroll *::before,
    .downloads-scroll *::after {
      scroll-behavior: auto !important;
      animation-duration: 0.01ms !important;
      transition-duration: 0.01ms !important;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .downloads-item__line.is-downloading .downloads-item__line-fill::after { animation: none; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .downloads-item__line.is-downloading .downloads-item__line-fill::after { animation: none; }
</style>
