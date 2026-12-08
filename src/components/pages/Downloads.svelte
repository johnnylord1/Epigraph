<script lang="ts">
  import { onMount } from "svelte";
  import { leaveView } from "../../lib/motion/motion";
  import { openExternal as openPath } from "../../lib/bridge";
  import { CircleNotch, Pause, Play } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { gql } from "../../lib/client";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import AppTopbar from "../layout/AppTopbar.svelte";
  import ActivityButton from "../layout/ActivityButton.svelte";
  import WindowControlsInline from "../layout/WindowControlsInline.svelte";
  import {
    GET_DOWNLOAD_STATUS,
    GET_DOWNLOADS_PATH,
    ENQUEUE_DOWNLOAD,
    START_DOWNLOADER,
    STOP_DOWNLOADER,
    CLEAR_DOWNLOADER,
    DEQUEUE_DOWNLOAD,
    REORDER_DOWNLOAD,
  } from "../../lib/queries";
  import type { DownloadQueueItem, DownloadStatus } from "../../lib/types";
  import { store, openHomeDashboard, engageSearch, disengageSearch, openSearchPalette, setActiveDownloads, setPausedDownloads, setSearchDownloads, setSearchQuery } from "../../store/state.svelte";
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
  let failedCovers = $state(new Set<string>());
  let searchQuery = $state("");
  let downloadFilter = $state<DownloadFilter>("all");
  let filterPanelOpen = $state(false);
  let morePanelOpen = $state(false);
  let clearingFinished = $state(false);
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
    if (statusRefreshInFlight) return;
    statusRefreshInFlight = true;
    try {
      const data = await gql<{ downloadStatus: DownloadStatus }>(GET_DOWNLOAD_STATUS);
      applyStatus(data.downloadStatus);
    } catch (error) {
      console.error(error);
    } finally {
      statusHydrated = true;
      statusRefreshInFlight = false;
    }
  }

  async function getDownloadsPath() {
    const data = await gql<{ settings: { downloadsPath: string } }>(GET_DOWNLOADS_PATH);
    return data.settings.downloadsPath ?? "";
  }

  function clearDownloadTimers() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function nextStatusPollDelay() {
    const liveQueue = status?.queue ?? [];
    const hasActiveWork = liveQueue.some((item) => item.state === "DOWNLOADING" || item.state === "QUEUED");
    return hasActiveWork || store.pausedDownloads.length > 0 ? 2000 : 8000;
  }

  function scheduleStatusPoll(delayMs = nextStatusPollDelay()) {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      await loadStatus();
      scheduleStatusPoll();
    }, delayMs);
  }

  onMount(() => {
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

    try {
      const data = await gql<{ stopDownloader: { downloadStatus: DownloadStatus } }>(STOP_DOWNLOADER);
      applyStatus(data.stopDownloader.downloadStatus);
    } catch (error) {
      console.error(error);
      await loadStatus();
    } finally {
      pausingAll = false;
    }
  }

  async function resumeAll() {
    if (resumingAll || pausedCount === 0) return;
    resumingAll = true;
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

  async function clearFinished() {
    if (clearingFinished || finishedCount === 0) return;
    clearingFinished = true;
    morePanelOpen = false;

    try {
      const data = await gql<{ clearDownloader: { downloadStatus: DownloadStatus } }>(CLEAR_DOWNLOADER);
      applyStatus(data.clearDownloader.downloadStatus);
    } catch (error) {
      console.error(error);
      await loadStatus();
    } finally {
      clearingFinished = false;
    }
  }

  async function retryFailed() {
    if (retryingFailed || failedCount === 0) return;
    retryingFailed = true;
    morePanelOpen = false;

    try {
      const failedItems = queue.filter((item) => getVisualState(item) === "error");
      for (const item of failedItems) {
        await resumeItem(item);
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
      await loadStatus();
    } catch (error) {
      console.error(error);
      pausedItems.delete(chapterId);
      syncPausedItems(Array.from(pausedItems.values()));
      await loadStatus();
    } finally {
      const next = new Set(pausingItems);
      next.delete(chapterId);
      pausingItems = next;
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
      ...liveQueue.map((item) => ({ ...item, localOrder: itemOrder.get(item.chapter.id) ?? liveQueue.findIndex((entry) => entry.chapter.id === item.chapter.id) })),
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
  let queueSize: number = $derived(queue.length);
  let activeCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "downloading").length);
  let pausedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "paused").length);
  let queuedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "queued").length);
  let failedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "error").length);
  let finishedCount: number = $derived(queue.filter((item: DownloadQueueItem) => getVisualState(item) === "finished").length);
  let speedSummary: string = $derived(
    activeCount === 0 ? $_("downloads.summary.idle") : observedSpeedPerSecond === null ? $_("downloads.summary.measuring") : `${formatObservedSpeed(observedSpeedPerSecond)}/s`,
  );
  let summaryStatus: string = $derived(
    queueSize === 0
      ? $_("downloads.summary.noneQueued")
      : $_("downloads.summary.counts", { values: { active: activeCount, paused: pausedCount } }),
  );

  function formatChapterCount(count: number): string {
    return count === 1 ? "1 chapter" : `${count} ${$_("ui_chapters")}`;
  }

  function splitChapterLabel(name: string): { num: string; title: string } {
    const trimmed = name.trim();
    const match = trimmed.match(/^(?:chapter|ch\.?|ep\.?|episode)\s*(\d+(?:\.\d+)?)\s*(?:[:\-–—·]\s*(.+))?$/i);
    if (!match) return { num: "", title: trimmed };
    const num = match[1];
    const title = match[2]?.trim() || trimmed;
    return { num, title };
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
        <span class="n-search__icon material-symbols-outlined" aria-hidden="true">search</span>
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
          <span class="material-symbols-outlined" aria-hidden="true">filter_list</span>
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
          <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
        </button>
        {#if morePanelOpen}
          <div class="downloads-menu-panel downloads-more-panel n-popover-surface n-popover-menu" role="menu">
            <p class="n-popover-label">{$_("downloads.more.queueActions")}</p>
            <button
              type="button"
              class="n-popover-item"
              role="menuitem"
              disabled={finishedCount === 0 || clearingFinished}
              onclick={clearFinished}
            >
              <span>{clearingFinished ? $_("downloads.actions.clearing") : $_("downloads.actions.clearFinished")}</span>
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
              <small class="material-symbols-outlined" aria-hidden="true">folder_open</small>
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
          <p class="downloads-page__summary"><strong>{queueSize}</strong> {queueSize === 1 ? "chapter" : $_("ui_chapters")} · {summaryStatus}</p>
        </div>
        <div class="downloads-page__header-actions">
          {#if pausedCount > 0}
            <button class="ep-link" type="button" onclick={resumeAll} disabled={resumingAll}>
              {#if resumingAll}<CircleNotch size={15} class="anim-spin" />{:else}<Play size={14} weight="fill" aria-hidden="true" />{/if}
              {$_("downloads.actions.resumeAll")}
            </button>
          {/if}
          <button class="ep-link" type="button" onclick={pauseAll} disabled={activeCount === 0 || pausingAll}>
            {#if pausingAll}<CircleNotch size={15} class="anim-spin" />{:else}<Pause size={14} weight="bold" aria-hidden="true" />{/if}
            {$_("downloads.actions.pauseAll")}
          </button>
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
            <h2 id="downloads-active-heading">{$_("downloads.filter.active")}</h2>
            <span>{activeCount + queuedCount + pausedCount + failedCount + filteredNovelDownloads.length}</span>
          </header>
          <div class="downloads-work-grid">
            {#each filteredNovelDownloads as novel (novel.novelId)}
              {@const coverUrl = workCoverUrl(novel.coverUrl)}
              {@const coverKey = `${novel.novelId}:${coverUrl}`}
              <article class="downloads-work downloads-work--novel" data-download-novel-id={novel.novelId}>
                {#if coverUrl && !failedCovers.has(coverKey)}
                  <img class="downloads-work__cover" src={coverUrl} alt="" loading="lazy" onerror={() => rememberCoverFailure(coverKey)} />
                {:else}
                  <span class="downloads-work__cover downloads-work__cover--placeholder" aria-hidden="true"><span class="material-symbols-outlined">book_2</span></span>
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
                  <span class="downloads-work__cover downloads-work__cover--placeholder" aria-hidden="true"><span class="material-symbols-outlined">menu_book</span></span>
                {/if}
                <div class="downloads-work__body">
                <header class="downloads-work__header">
                  <h3 title={group.title}>{group.title}</h3>
                  {#if groupFailedItems.length > 0}
                    <button class="ep-link ep-link--accent" type="button" onclick={() => groupFailedItems.forEach((item) => void resumeItem(item))}>
                      {$_("downloads.actions.retry")}
                    </button>
                  {/if}
                </header>
                <span class="downloads-work__count" class:is-failed={groupFailedItems.length === group.items.length}>
                  {groupFailedItems.length === group.items.length
                    ? `${groupFailedItems.length} couldn't download`
                    : formatChapterCount(group.items.length)}
                </span>
                {#each group.items as item (item.chapter.id)}
                  {@const visualState = getVisualState(item)}
                  {@const percent = Math.round(item.progress * 100)}
                  {@const isRemoving = dequeueing.has(item.chapter.id)}
                  {@const isActionPending = isActionBusy(item)}
                  {@const chapterParts = splitChapterLabel(item.chapter.name)}
                  <div class="downloads-item" class:is-failed={visualState === "error"} class:is-paused={visualState === "paused"} data-download-chapter-id={item.chapter.id} data-download-state={visualState}>
                    <div class="downloads-item__main">
                      <div class="downloads-item__detail">
                        {#if chapterParts.num}<span class="downloads-item__num">{chapterParts.num}</span>{/if}
                        <span class="downloads-item__chapter" title={item.chapter.name}>{chapterParts.title}</span>
                        <span class="downloads-item__status" class:is-failed={visualState === "error"}>
                          {getStatusText(item)}
                        </span>
                      </div>
                      <div class="downloads-progress ep-line ep-line--ok" class:is-failed={visualState === "error"} class:is-downloading={visualState === "downloading"} role="progressbar" aria-label={item.chapter.name} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}>
                        <span class="ep-line__fill" style:--ep-line-progress={(visualState === "queued" ? 0 : percent) + "%"}></span>
                      </div>
                    </div>
                    <div class="downloads-item__actions">
                      {#if visualState === "error"}
                        <button class="ep-link ep-link--danger" type="button" onclick={() => resumeItem(item)} disabled={isActionPending}>{$_("downloads.actions.retry")}</button>
                      {:else if visualState !== "finished"}
                        <button class="ep-link" type="button" onclick={() => visualState === "paused" ? resumeItem(item) : pauseItem(item)} disabled={isActionPending}>
                          {#if isActionPending}<CircleNotch size={14} class="anim-spin" />{:else}{visualState === "paused" ? $_("downloads.actions.resume") : $_("downloads.actions.pause")}{/if}
                        </button>
                      {/if}
                      <button class="ep-ib downloads-icon-action" type="button" aria-label={$_("downloads.actions.moveTop")} title={$_("downloads.actions.moveTop")} onclick={() => moveToTop(item.chapter.id)} disabled={visualState === "finished" || isActionPending || queueSize <= 1}>
                        <span class="material-symbols-outlined" aria-hidden="true">vertical_align_top</span>
                      </button>
                      <button class="ep-ib downloads-icon-action" type="button" aria-label={$_("downloads.actions.remove")} title={$_("downloads.actions.remove")} onclick={() => dequeue(item.chapter.id)} disabled={isRemoving}>
                        {#if isRemoving}<CircleNotch size={14} class="anim-spin" />{:else}<span class="material-symbols-outlined" aria-hidden="true">close</span>{/if}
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
            <h2 id="downloads-finished-heading">{$_("downloads.status.finished")}</h2>
            <span>{finishedCount}</span>
          </header>
          <div class="downloads-finished-grid">
            {#each finishedWorkGroups as group (group.id)}
              {@const coverUrl = workCoverUrl(group.cover)}
              {@const coverKey = `${group.id}:${coverUrl}`}
              {@const groupFailedItems = group.items.filter((item) => getVisualState(item) === "error")}
              <article class="downloads-finished-work" data-download-work-id={group.id}>
                {#if coverUrl && !failedCovers.has(coverKey)}
                  <img class="downloads-work__cover" src={coverUrl} alt="" loading="lazy" onerror={() => rememberCoverFailure(coverKey)} />
                {:else}
                  <span class="downloads-work__cover downloads-work__cover--placeholder" aria-hidden="true"><span class="material-symbols-outlined">menu_book</span></span>
                {/if}
                <div class="downloads-finished-work__body">
                  <h3>{group.title}</h3>
                  {#each group.items as item (item.chapter.id)}
                    <div class="downloads-finished-row" data-download-finished-row data-download-chapter-id={item.chapter.id}>
                      <span title={item.chapter.name}>{item.chapter.name}</span>
                      <small>{$_("downloads.status.finished")}</small>
                      <button class="ep-ib downloads-icon-action" type="button" aria-label={$_("downloads.actions.remove")} title={$_("downloads.actions.remove")} onclick={() => dequeue(item.chapter.id)} disabled={dequeueing.has(item.chapter.id)}>
                        <span class="material-symbols-outlined" aria-hidden="true">close</span>
                      </button>
                    </div>
                  {/each}
                </div>
              </article>
            {/each}
          </div>
        </section>
      {/if}

      {#if activeWorkGroups.length === 0 && filteredNovelDownloads.length === 0 && finishedWorkGroups.length === 0}
        <div class="downloads-empty" role="status">
          {queueSize === 0 && store.novelDownloads.length === 0 ? $_("downloads.empty.none") : $_("downloads.empty.noSearchMatch")}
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
    width: min(100%, 1280px);
    margin: 0 auto;
    padding: 30px clamp(20px, 4vw, 56px) 44px;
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
    align-items: center;
    padding-bottom: 24px;
  }

  .downloads-page__summary {
    margin: var(--sp-1) 0 0;
    color: var(--ep-ink-3);
    font-size: var(--text-sm);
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

  .downloads-page__header-actions {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .downloads-page__header-actions .ep-link:disabled,
  .downloads-item__actions .ep-link:disabled {
    color: var(--ep-ink-3);
    cursor: default;
  }

  .downloads-section {
    padding-top: 8px;
  }

  .downloads-work__count.is-failed {
    color: var(--ep-danger);
  }

  .downloads-section + .downloads-section {
    margin-top: 33px;
  }

  .downloads-section__header {
    justify-content: flex-start;
    gap: 10px;
    margin-bottom: 18px;
  }

  .downloads-section__header h2 {
    margin: 0;
    color: var(--ep-ink-2);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .downloads-section__header > span {
    color: var(--ep-ink-3);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .downloads-work-grid,
  .downloads-finished-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 400px), 1fr));
    column-gap: clamp(24px, 4vw, 52px);
    row-gap: 20px;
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

  .downloads-work__body,
  .downloads-finished-work__body {
    min-width: 0;
  }

  .downloads-work__header {
    justify-content: flex-start;
    gap: 9px;
    min-height: 28px;
    margin-bottom: 5px;
  }

  .downloads-work__header h3,
  .downloads-work--novel h3,
  .downloads-finished-work h3 {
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
  .downloads-work__count { display: block; margin: 0 0 3px; color: var(--ep-ink-3); font-size: 11px; line-height: 14px; }

  .downloads-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    min-width: 0;
    min-height: 32px;
    height: 32px;
    padding: 0;
    border-top: 1px solid var(--ep-line);
  }

  .downloads-item__main {
    min-width: 0;
  }

  .downloads-item {
    border-top: 0;
  }

  .downloads-item__detail {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    color: var(--ep-ink-2);
    font-size: 13px;
    line-height: 18px;
  }

  .downloads-item__num {
    flex: 0 0 34px;
    color: var(--ep-ink-3);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .downloads-item__chapter {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--ep-ink-2);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .downloads-item__status {
    flex: none;
    color: var(--ep-ink-3);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

   .downloads-item__status.is-failed,
   .downloads-item.is-failed .downloads-item__chapter {
    color: var(--ep-danger);
  }

  .downloads-item.is-paused .downloads-item__status {
    color: var(--ep-warn);
  }

  .downloads-progress {
    position: relative;
    width: 100%;
    margin-top: 7px;
  }

  .downloads-progress .ep-line__fill {
    width: var(--ep-line-progress, 0%);
  }
  .downloads-progress.is-downloading::after {
    position: absolute;
    inset-block: 0;
    left: -24%;
    width: 24%;
    content: "";
    background: var(--ep-ok);
    opacity: var(--ep-glow-opacity);
    pointer-events: none;
    animation: dl-flow 1.4s ease-in-out infinite;
  }
  @keyframes dl-flow {
    from { left: -24%; }
    to { left: 100%; }
  }

  .downloads-progress.is-failed {
    background: var(--ep-danger-soft);
  }

  .downloads-progress.is-failed .ep-line__fill {
    background: var(--ep-danger);
  }

  .downloads-item__actions {
    display: flex;
    align-items: center;
    gap: 3px;
    color: var(--ep-ink-3);
    opacity: 0;
    pointer-events: none;
  }
  .downloads-item:hover .downloads-item__actions,
  .downloads-item:focus-within .downloads-item__actions { opacity: 1; pointer-events: auto; }

  .downloads-icon-action {
    width: 28px;
    height: 28px;
  }

  .downloads-work--novel {
    padding: 0;
    border: 0;
  }

  .downloads-work--novel h3 {
    margin: 0;
  }

  .downloads-finished-work {
    display: grid;
    grid-template-columns: 60px minmax(0, 1fr);
    align-items: start;
    column-gap: 20px;
    min-width: 0;
  }

  .downloads-section--finished .downloads-section__header {
    margin-bottom: 14px;
  }

  .downloads-finished-grid {
    row-gap: 18px;
  }

  .downloads-finished-work h3 {
    margin-bottom: 5px;
    color: var(--ep-ink-2);
    font-size: 12px;
  }

  .downloads-finished-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 28px;
    align-items: center;
    gap: 9px;
    min-height: 30px;
    border-top: 1px solid var(--ep-line);
    color: var(--ep-ink-3);
    font-size: 11px;
  }

  .downloads-finished-row > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .downloads-finished-row small {
    color: var(--ep-ink-3);
    font-size: 10px;
  }

  .downloads-finished-row .downloads-icon-action {
    width: 26px;
    height: 26px;
  }

  .downloads-load-note,
  .downloads-empty {
    padding: 18px 0;
    color: var(--ep-ink-3);
    font-size: 13px;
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

    .downloads-work-grid,
    .downloads-finished-grid {
      grid-template-columns: minmax(0, 1fr);
      row-gap: 16px;
    }
  }

  @media (max-width: 460px) {
    .downloads-page {
      padding-inline: 16px;
    }

    .downloads-page__header-actions {
      gap: 16px;
    }

    .downloads-item {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
      height: auto;
    }

    .downloads-item__actions {
      justify-content: flex-end;
      min-height: 28px;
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
    .downloads-progress.is-downloading::after { animation: none; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .downloads-progress.is-downloading::after { animation: none; }
</style>
