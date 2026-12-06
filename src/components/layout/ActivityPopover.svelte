<script lang="ts">
  import { onMount } from "svelte";
  import { Bell, CheckCircle, CloudArrowDown, Info, WarningCircle, X } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { formatDayLabel, formatRelativeTime } from "../../lib/i18n/format";
  import { groupReadingSessions } from "../../lib/history/sessions";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { presentBook } from "../../lib/books/presentation";
  import {
    buildNovelDetailRecordFromLibrary,
    getNovelLibraryChapters,
    getNovelReadingHistory,
    loadNovelLibraryState,
  } from "../../lib/novels/libraryState";
  import type { PersistedNovelLibraryState } from "../../lib/novels/domain";
  import { retryComicsLibrarySourceUpdate } from "../../lib/library/updateRuntime";
  import {
    store,
    clearHistory,
    clearLibraryUpdateNotifications,
    clearSystemNotifications,
    closeActivityPanel,
    dismissLibraryUpdateIssues,
    dismissLibraryUpdateNotification,
    dismissSystemNotification,
    openBookReader,
    openMangaDetail,
    setActiveNovelDetail,
    setNavPage,
  } from "../../store/state.svelte";
  import type {
    HistoryEntry,
    LibraryUpdateIssue,
    LibraryUpdateNotification,
    SystemNotification,
  } from "../../store/state.svelte";
  import Cover from "../ui/Cover.svelte";

  interface Props {
    seenBeforeAt?: number;
    anchorRight?: number;
  }

  let { seenBeforeAt = 0, anchorRight = 152 }: Props = $props();

  type ActivityTab = "all" | "updates" | "history" | "system";
  const TABS: ReadonlyArray<{ id: ActivityTab; labelKey: string }> = [
    { id: "all", labelKey: "activity_tabs_all" },
    { id: "updates", labelKey: "activity_tabs_updates" },
    { id: "history", labelKey: "activity_tabs_history" },
    { id: "system", labelKey: "activity_tabs_system" },
  ];

  let activeTab = $state<ActivityTab>("all");
  let confirmClear = $state(false);
  let tabsEl = $state<HTMLElement>();
  let barX = $state(0);
  let barW = $state(0);
  let barReady = $state(false);
  let retryingSourceKey = $state<string | null>(null);
  let novelLibraryState = $state<PersistedNovelLibraryState | null>(null);

  $effect(() => {
    const scope = { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
    store.contentSetupVersion;
    void loadNovelLibraryState(scope).then((state) => {
      novelLibraryState = state;
    }).catch(() => {});
  });

  const updateNotifications = $derived(
    (store.libraryUpdateNotifications ?? []).filter((entry) => store.matchesRuntimeProfile(entry)),
  );
  const updateIssues = $derived(
    (store.libraryUpdateIssues ?? []).filter((entry) => store.matchesRuntimeProfile(entry)),
  );
  const systemNotifications = $derived(
    (store.systemNotifications ?? []).filter((entry) => store.matchesRuntimeProfile(entry)),
  );

  interface IssueGroup {
    id: string;
    sourceName: string;
    extensionName: string;
    sourceId: string;
    count: number;
    latestAt: number;
    sampleTitle: string;
    message: string;
    items: LibraryUpdateIssue[];
  }

  const issueGroups = $derived.by((): IssueGroup[] => {
    const map = new Map<string, IssueGroup>();
    for (const issue of updateIssues) {
      const key = `${issue.runId}:${issue.contentKind}:${issue.sourceId}:${issue.extensionName}`;
      const current = map.get(key);
      const affected = Number.isFinite(Number(issue.affectedCount)) ? Math.max(1, Math.floor(Number(issue.affectedCount))) : 1;
      if (current) {
        current.items.push(issue);
        current.count += affected;
        current.latestAt = Math.max(current.latestAt, issue.createdAt);
      } else {
        map.set(key, {
          id: key,
          sourceName: issue.sourceName || issue.extensionName || "Source",
          extensionName: issue.extensionName,
          sourceId: issue.retrySourceId || issue.sourceId,
          count: affected,
          latestAt: issue.createdAt,
          sampleTitle: issue.title,
          message: issue.message,
          items: [issue],
        });
      }
    }
    return [...map.values()].sort((a, b) => b.latestAt - a.latestAt);
  });

  interface SessionItem {
    key: string;
    kind: "comic" | "novel" | "book";
    title: string;
    subtitle: string;
    coverUrl: string;
    readAt: number;
    mangaId: number;
    novelId: string | null;
    bookId: string | null;
  }

  const historySessions = $derived.by((): SessionItem[] => {
    const comicGroups = groupReadingSessions(
      store.history ?? [],
      (entry: HistoryEntry) => entry.mangaId,
      (entry: HistoryEntry) => entry.readAt,
    ).map((group): SessionItem => {
      const latest = group[0];
      const countText = group.length > 1 ? ` · ${$_("home_chapterCount", { values: { count: group.length } })}` : "";
      return {
        key: `comic:${latest.chapterId}`,
        kind: "comic",
        title: latest.mangaTitle,
        subtitle: `${latest.chapterName}${countText}`,
        coverUrl: resolveMangaCoverUrl(latest.thumbnailUrl, {
          context: "activity",
          persistence: "persistent",
          cacheGeneration: store.libraryCoverCacheGeneration,
        }),
        readAt: latest.readAt,
        mangaId: latest.mangaId,
        novelId: null,
        bookId: null,
      };
    });

    const novelItems = novelLibraryState ? getNovelReadingHistory(novelLibraryState) : [];
    const novelGroups = groupReadingSessions(
      novelItems,
      (item) => item.novel.id,
      (item) => item.entry.readAt,
    ).map((group): SessionItem => {
      const latest = group[0];
      return {
        key: `novel:${latest.novel.id}:${latest.entry.readAt}`,
        kind: "novel",
        title: latest.novel.title,
        subtitle: latest.entry.chapterTitle ?? "",
        coverUrl: latest.novel.coverUrl
          ? resolveMangaCoverUrl(latest.novel.coverUrl, {
              context: "activity",
              persistence: "persistent",
              cacheGeneration: store.libraryCoverCacheGeneration,
            })
          : "",
        readAt: latest.entry.readAt,
        mangaId: 0,
        novelId: latest.novel.id,
        bookId: null,
      };
    });

    const progressById = new Map(store.bookProgress.map((p) => [p.bookId, p] as const));
    const clearedAt = store.bookHistoryClearedAt ?? 0;
    const bookSessions: SessionItem[] = store.books.flatMap((book) => {
      const progress = progressById.get(book.id);
      if (!progress || !(progress.lastReadAt > clearedAt)) return [];
      const presented = presentBook(book, progress);
      return [{
        key: `book:${book.id}`,
        kind: "book" as const,
        title: presented.title,
        subtitle: presented.progressSummary,
        coverUrl: presented.coverSrc ?? "",
        readAt: progress.lastReadAt,
        mangaId: 0,
        novelId: null,
        bookId: book.id,
      }];
    });

    return [...comicGroups, ...novelGroups, ...bookSessions].sort((a, b) => b.readAt - a.readAt);
  });

  const historyByDay = $derived.by(() => {
    const groups: Array<{ label: string; items: SessionItem[] }> = [];
    for (const item of historySessions) {
      const label = formatDayLabel(item.readAt);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.items.push(item);
      else groups.push({ label, items: [item] });
    }
    return groups;
  });

  const unseenCount = $derived(
    updateNotifications.filter((n) => (n.createdAt || 0) > seenBeforeAt).length
    + issueGroups.filter((g) => g.latestAt > seenBeforeAt).length
    + systemNotifications.filter((s) => (s.createdAt || 0) > seenBeforeAt).length,
  );

  const hasVisibleItems = $derived.by(() => {
    if (activeTab === "updates") return updateNotifications.length > 0 || issueGroups.length > 0;
    if (activeTab === "history") return historySessions.length > 0;
    if (activeTab === "system") return systemNotifications.length > 0;
    return updateNotifications.length > 0 || issueGroups.length > 0 || historySessions.length > 0 || systemNotifications.length > 0;
  });

  function updateCoverUrl(item: LibraryUpdateNotification): string {
    return item.thumbnailUrl
      ? resolveMangaCoverUrl(item.thumbnailUrl, {
          context: "activity",
          persistence: "persistent",
          cacheGeneration: store.libraryCoverCacheGeneration,
        })
      : "";
  }

  function updateMeta(item: LibraryUpdateNotification): string {
    const latest = item.chapterTitles?.[0];
    if (latest) return item.sourceName ? `${latest} · ${item.sourceName}` : latest;
    return item.sourceName || "";
  }

  function openUpdate(item: LibraryUpdateNotification) {
    if (item.kind === "novels" && item.novelId && novelLibraryState) {
      const novel = novelLibraryState.entries.find((n) => n.id === item.novelId);
      if (novel) {
        setActiveNovelDetail({
          novel: buildNovelDetailRecordFromLibrary(novel, getNovelLibraryChapters(novelLibraryState, novel.id)),
          inLibrary: true,
        });
        closeActivityPanel();
        return;
      }
    }
    if (item.mangaId) {
      const found = store.libraryMangaSnapshot.find((m) => m.id === item.mangaId);
      openMangaDetail(found ?? ({ id: item.mangaId, title: item.mangaTitle, thumbnailUrl: item.thumbnailUrl } as any));
      closeActivityPanel();
    }
  }

  function openSession(item: SessionItem) {
    if (item.kind === "book" && item.bookId) {
      openBookReader(item.bookId);
      closeActivityPanel();
      return;
    }
    if (item.kind === "novel" && item.novelId && novelLibraryState) {
      const novel = novelLibraryState.entries.find((n) => n.id === item.novelId);
      if (novel) {
        setActiveNovelDetail({
          novel: buildNovelDetailRecordFromLibrary(novel, getNovelLibraryChapters(novelLibraryState, novel.id)),
          inLibrary: true,
        });
        closeActivityPanel();
        return;
      }
    }
    if (item.mangaId) {
      const found = store.libraryMangaSnapshot.find((m) => m.id === item.mangaId);
      openMangaDetail(found ?? ({ id: item.mangaId, title: item.title, thumbnailUrl: item.coverUrl } as any));
      closeActivityPanel();
    }
  }

  async function retryIssueGroup(group: IssueGroup) {
    if (retryingSourceKey) return;
    retryingSourceKey = group.id;
    try {
      await retryComicsLibrarySourceUpdate(group.sourceId, group.sourceName);
      dismissLibraryUpdateIssues(group.items.map((item) => item.id));
    } catch {
      // Keep issue visible if retry fails.
    } finally {
      retryingSourceKey = null;
    }
  }

  let confirmClearTimer: ReturnType<typeof setTimeout> | null = null;

  function resetConfirmClear() {
    confirmClear = false;
    if (confirmClearTimer) {
      clearTimeout(confirmClearTimer);
      confirmClearTimer = null;
    }
  }

  function handleClear() {
    if (!confirmClear) {
      confirmClear = true;
      if (confirmClearTimer) clearTimeout(confirmClearTimer);
      confirmClearTimer = setTimeout(() => {
        confirmClear = false;
        confirmClearTimer = null;
      }, 3000);
      return;
    }
    if (activeTab === "all" || activeTab === "updates") {
      clearLibraryUpdateNotifications();
      if (updateIssues.length > 0) dismissLibraryUpdateIssues(updateIssues.map((i) => i.id));
    }
    if (activeTab === "all" || activeTab === "history") {
      clearHistory();
    }
    if (activeTab === "all" || activeTab === "system") {
      clearSystemNotifications();
    }
    resetConfirmClear();
  }

  function selectTab(tab: ActivityTab) {
    activeTab = tab;
    resetConfirmClear();
  }

  $effect(() => {
    const container = tabsEl;
    const current = activeTab;
    if (!container) return;
    const measure = () => {
      const el = container.querySelector<HTMLElement>(`[data-tab="${current}"]`);
      if (!el) return;
      barX = el.offsetLeft;
      barW = el.offsetWidth;
      if (!barReady) requestAnimationFrame(() => { barReady = true; });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  });

  onMount(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest(".ep-actp, [data-activity-bell]")) return;
      closeActivityPanel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeActivityPanel();
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const idx = TABS.findIndex((t) => t.id === activeTab);
        const next = TABS[idx + (event.key === "ArrowRight" ? 1 : -1)];
        if (next) selectTab(next.id);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (confirmClearTimer) clearTimeout(confirmClearTimer);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  function systemTone(entry: SystemNotification): "ok" | "danger" | "accent" {
    if (entry.kind === "error") return "danger";
    if (entry.kind === "success") return "ok";
    return "accent";
  }

  function formatWhen(ts: number): string {
    return ts ? formatRelativeTime(ts) : "";
  }
</script>

<div
  class="ep-layer ep-layer--titled ep-actp"
  class:is-ready={barReady}
  role="dialog"
  aria-label={$_("ui_recentActivity")}
  style:right={`${Math.max(8, anchorRight)}px`}
  data-no-window-drag
>
  <header class="ep-actp__head">
    <strong class="ep-actp__title">{$_("activity_title")}</strong>
    {#if unseenCount > 0}
      <span class="ep-actp__new">{$_("activity_newCount", { values: { count: unseenCount } })}</span>
    {/if}
    {#if hasVisibleItems}
      <button
        type="button"
        class="ep-actp__clear"
        class:is-confirm={confirmClear}
        onclick={handleClear}
      >
        {confirmClear ? $_("activity_confirm") : $_("activity_clear")}
      </button>
    {/if}
  </header>

  <div class="ep-actp__tabs" role="tablist" bind:this={tabsEl}>
    <span
      class="ep-actp__bar"
      style:transform={`translateX(${barX}px)`}
      style:width={`${barW}px`}
      aria-hidden="true"
    ></span>
    {#each TABS as tab (tab.id)}
      <button
        type="button"
        role="tab"
        class="ep-actp__tab"
        class:is-active={activeTab === tab.id}
        aria-selected={activeTab === tab.id}
        data-tab={tab.id}
        onclick={() => selectTab(tab.id)}
      >
        {$_(tab.labelKey)}
      </button>
    {/each}
  </div>

  <div class="ep-actp__list">
    {#if !hasVisibleItems}
      <div class="ep-actp__empty">
        <span class="ep-actp__empty-icon" aria-hidden="true">
          <Bell size={20} weight="thin" />
        </span>
        <strong>{$_("activity_emptyTitle")}</strong>
        <span>{$_("activity_emptyBody")}</span>
      </div>
    {:else}
      {#if activeTab === "all" || activeTab === "updates"}
        {#if activeTab === "all" && (issueGroups.length > 0 || updateNotifications.length > 0)}
          <div class="ep-actp__sec">
            <span>{$_("activity_tabs_updates")}</span>
            {#if updateNotifications.length > 3}
              <button type="button" class="ep-link" onclick={() => selectTab("updates")}>
                {$_("home_seeAll")}
              </button>
            {/if}
          </div>
        {/if}

        {#each issueGroups as group (group.id)}
          <div class="ep-actp__row ep-actp__row--issue">
            <div class="ep-actp__tx">
              <div class="ep-actp__t">
                <span class="ep-actp__nm">{group.sourceName}</span>
                <span class="ep-actp__iss-tag">
                  {group.count === 1 ? $_("activity_failedOne") : $_("activity_failedMany", { values: { count: group.count } })}
                </span>
                <span class="ep-actp__rt">
                  {#if group.latestAt > seenBeforeAt}
                    <span class="ep-actp__udot" aria-hidden="true"></span>
                  {/if}
                  <span>{formatWhen(group.latestAt)}</span>
                </span>
              </div>
              <div class="ep-actp__m">{group.message || group.sampleTitle}</div>
              <div class="ep-actp__acts">
                <button
                  type="button"
                  class="ep-link ep-link--accent"
                  disabled={retryingSourceKey === group.id}
                  onclick={() => void retryIssueGroup(group)}
                >
                  {retryingSourceKey === group.id ? $_("activity_retrying") : $_("activity_retry")}
                </button>
                <button
                  type="button"
                  class="ep-link"
                  onclick={() => dismissLibraryUpdateIssues(group.items.map((item) => item.id))}
                >
                  {$_("activity_dismiss")}
                </button>
              </div>
            </div>
          </div>
        {/each}

        {#each (activeTab === "all" ? updateNotifications.slice(0, 3) : updateNotifications) as item (item.id)}
          <div
            class="ep-actp__row"
            role="button"
            tabindex="0"
            onclick={() => openUpdate(item)}
            onkeydown={(event) => (event.key === "Enter" || event.key === " ") && openUpdate(item)}
          >
            <Cover src={updateCoverUrl(item)} alt={item.mangaTitle} size="sm" className="ep-actp__cover" />
            <div class="ep-actp__tx">
              <div class="ep-actp__t">
                <span class="ep-actp__nm">{item.mangaTitle}</span>
                {#if item.chapterDelta > 0}
                  <span class="ep-actp__delta">+{item.chapterDelta}</span>
                {/if}
                <span class="ep-actp__rt">
                  {#if item.createdAt > seenBeforeAt}
                    <span class="ep-actp__udot" aria-hidden="true"></span>
                  {/if}
                  <span class="ep-actp__when">{formatWhen(item.createdAt)}</span>
                  <button
                    type="button"
                    class="ep-actp__x"
                    aria-label={$_("ui_dismissNotification")}
                    onclick={(event) => { event.stopPropagation(); dismissLibraryUpdateNotification(item.id); }}
                  >
                    <X size={13} weight="regular" aria-hidden="true" />
                  </button>
                </span>
              </div>
              {#if updateMeta(item)}
                <div class="ep-actp__m">{updateMeta(item)}</div>
              {/if}
            </div>
          </div>
        {/each}
      {/if}

      {#if activeTab === "all" || activeTab === "history"}
        {#if activeTab === "all" && historySessions.length > 0}
          <div class="ep-actp__sec">
            <span>{$_("activity_tabs_history")}</span>
            {#if historySessions.length > 3}
              <button type="button" class="ep-link" onclick={() => selectTab("history")}>
                {$_("home_seeAll")}
              </button>
            {/if}
          </div>
          {#each historySessions.slice(0, 3) as session (session.key)}
            <div
              class="ep-actp__row"
              role="button"
              tabindex="0"
              onclick={() => openSession(session)}
              onkeydown={(event) => (event.key === "Enter" || event.key === " ") && openSession(session)}
            >
              <Cover src={session.coverUrl} alt={session.title} size="sm" className="ep-actp__cover" />
              <div class="ep-actp__tx">
                <div class="ep-actp__t">
                  <span class="ep-actp__nm">{session.title}</span>
                  <span class="ep-actp__rt">
                    <span class="ep-actp__when">{formatWhen(session.readAt)}</span>
                    <span class="ep-actp__resume">{$_("home_continue_resume")}</span>
                  </span>
                </div>
                <div class="ep-actp__m">{session.subtitle}</div>
              </div>
            </div>
          {/each}
        {:else if activeTab === "history"}
          {#each historyByDay as day (day.label)}
            <div class="ep-actp__sec"><span>{day.label}</span></div>
            {#each day.items as session (session.key)}
              <div
                class="ep-actp__row"
                role="button"
                tabindex="0"
                onclick={() => openSession(session)}
                onkeydown={(event) => (event.key === "Enter" || event.key === " ") && openSession(session)}
              >
                <Cover src={session.coverUrl} alt={session.title} size="sm" className="ep-actp__cover" />
                <div class="ep-actp__tx">
                  <div class="ep-actp__t">
                    <span class="ep-actp__nm">{session.title}</span>
                    <span class="ep-actp__rt">
                      <span class="ep-actp__when">{formatWhen(session.readAt)}</span>
                      <span class="ep-actp__resume">{$_("home_continue_resume")}</span>
                    </span>
                  </div>
                  <div class="ep-actp__m">{session.subtitle}</div>
                </div>
              </div>
            {/each}
          {/each}
        {/if}
      {/if}

      {#if activeTab === "all" || activeTab === "system"}
        {#if activeTab === "all" && systemNotifications.length > 0}
          <div class="ep-actp__sec">
            <span>{$_("activity_tabs_system")}</span>
            {#if systemNotifications.length > 3}
              <button type="button" class="ep-link" onclick={() => selectTab("system")}>
                {$_("home_seeAll")}
              </button>
            {/if}
          </div>
        {/if}
        {#each (activeTab === "all" ? systemNotifications.slice(0, 3) : systemNotifications) as sys (sys.id)}
          <div class="ep-actp__row">
            <span class={`ep-actp__glyph ep-actp__glyph--${systemTone(sys)}`} aria-hidden="true">
              {#if sys.kind === "error"}
                <WarningCircle size={16} weight="regular" />
              {:else if sys.kind === "success"}
                <CheckCircle size={16} weight="regular" />
              {:else if sys.kind === "download"}
                <CloudArrowDown size={16} weight="regular" />
              {:else}
                <Info size={16} weight="regular" />
              {/if}
            </span>
            <div class="ep-actp__tx">
              <div class="ep-actp__t">
                <span class="ep-actp__nm">{sys.title}</span>
                <span class="ep-actp__rt">
                  {#if sys.createdAt > seenBeforeAt}
                    <span class="ep-actp__udot" aria-hidden="true"></span>
                  {/if}
                  <span class="ep-actp__when">{formatWhen(sys.createdAt)}</span>
                  <button
                    type="button"
                    class="ep-actp__x"
                    aria-label={$_("ui_dismissNotification")}
                    onclick={() => dismissSystemNotification(sys.id)}
                  >
                    <X size={13} weight="regular" aria-hidden="true" />
                  </button>
                </span>
              </div>
              {#if sys.body}
                <div class="ep-actp__m">{sys.body}</div>
              {/if}
            </div>
          </div>
        {/each}
      {/if}
    {/if}
  </div>
</div>

<style>
  .ep-actp {
    top: calc(var(--ep-tb-h) + 2px);
    width: min(388px, calc(100vw - 24px));
    max-height: min(580px, calc(100% - var(--ep-tb-h) - 16px));
    display: flex;
    flex-direction: column;
    padding: 18px 0 14px;
    z-index: 40;
    animation: ep-actp-open 200ms var(--ep-ease-out) backwards;
  }

  @keyframes ep-actp-open {
    from {
      opacity: 0;
      transform: translateY(-6px);
      clip-path: inset(0 0 calc(100% - 48px) calc(100% - 84px) round 14px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
      clip-path: inset(0 0 0 0 round 14px);
    }
  }

  .ep-actp__head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 0 22px;
    margin-bottom: 12px;
  }

  .ep-actp__title {
    font-size: 14px;
    font-weight: 600;
    line-height: 18px;
    letter-spacing: -0.012em;
    color: var(--ep-ink-1);
  }

  .ep-actp__new {
    font-size: 12px;
    font-weight: 500;
    color: var(--ep-accent);
  }

  .ep-actp__clear {
    margin-left: auto;
    font-size: 12px;
    font-weight: 500;
    color: var(--ep-ink-3);
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-actp__clear:hover {
    color: var(--ep-ink-1);
  }

  .ep-actp__clear.is-confirm {
    color: var(--ep-danger);
  }

  .ep-actp__tabs {
    position: relative;
    display: flex;
    gap: 20px;
    margin: 0 22px 12px;
    border-bottom: 1px solid var(--ep-line);
    font-size: 12.5px;
  }

  .ep-actp__bar {
    position: absolute;
    left: 0;
    bottom: -1px;
    height: 2px;
    border-radius: 1px;
    background: var(--ep-accent);
    pointer-events: none;
  }

  .ep-actp.is-ready .ep-actp__bar {
    transition: transform 180ms var(--ep-ease-out), width 180ms var(--ep-ease-out);
  }

  .ep-actp__tab {
    position: relative;
    padding: 0 0 9px;
    color: var(--ep-ink-3);
    font-size: 12.5px;
    font-weight: 500;
    transition: color 140ms var(--ep-ease-out);
  }

  .ep-actp__tab:hover {
    color: var(--ep-ink-2);
  }

  .ep-actp__tab.is-active {
    color: var(--ep-ink-1);
  }

  .ep-actp__list {
    overflow-y: auto;
    min-height: 0;
    flex: 1;
    padding: 0 12px;
    scrollbar-width: none;
  }

  .ep-actp__list::-webkit-scrollbar {
    display: none;
  }

  .ep-actp__sec {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ep-ink-3);
    padding: 18px 10px 6px;
  }

  .ep-actp__sec:first-child {
    padding-top: 4px;
  }

  .ep-actp__sec .ep-link {
    font-size: 11.5px;
    color: var(--ep-ink-3);
  }

  .ep-actp__sec .ep-link:hover {
    color: var(--ep-ink-1);
  }

  .ep-actp__empty {
    display: grid;
    justify-items: center;
    text-align: center;
    gap: 4px;
    padding: 36px 20px 40px;
    font-size: 12.5px;
    line-height: 18px;
    color: var(--ep-ink-3);
  }

  .ep-actp__empty-icon {
    color: var(--ep-ink-3);
    margin-bottom: 6px;
    display: grid;
    place-items: center;
  }

  .ep-actp__empty strong {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--ep-ink-1);
  }

  .ep-actp__row {
    position: relative;
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    column-gap: 12px;
    align-items: center;
    padding: 7px 10px;
    border-radius: 9px;
    font-size: 13px;
    overflow: hidden;
    transition: background-color 120ms ease-out;
  }

  .ep-actp__row:hover {
    background: var(--ep-hover);
  }

  .ep-actp__row :global(.ep-actp__cover) {
    width: 28px;
    height: 42px;
  }

  .ep-actp__glyph {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    color: var(--ep-accent);
  }

  .ep-actp__glyph--ok { color: var(--ep-ok); }
  .ep-actp__glyph--danger { color: var(--ep-danger); }

  .ep-actp__tx {
    min-width: 0;
  }

  .ep-actp__t {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    line-height: 18px;
  }

  .ep-actp__nm {
    font-weight: 500;
    color: var(--ep-ink-1);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ep-actp__delta {
    flex: none;
    color: var(--ep-accent);
    font-size: 12px;
    font-weight: 600;
  }

  .ep-actp__rt {
    position: relative;
    flex: none;
    margin-left: auto;
    padding-left: 10px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: var(--ep-ink-3);
  }

  .ep-actp__udot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--ep-accent);
    flex: none;
    transition: opacity 120ms ease-out;
  }

  .ep-actp__when {
    transition: opacity 120ms ease-out;
  }

  .ep-actp__x {
    position: absolute;
    right: -4px;
    top: 50%;
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-3);
    opacity: 0;
    transform: translate(4px, -50%);
    transition: opacity 120ms ease-out, transform 140ms var(--ep-ease-out), color 120ms ease-out;
  }

  .ep-actp__x:hover {
    color: var(--ep-ink-1);
  }

  .ep-actp__resume {
    position: absolute;
    right: 0;
    top: 50%;
    font-size: 12px;
    font-weight: 500;
    color: var(--ep-accent);
    opacity: 0;
    transform: translate(4px, -50%);
    transition: opacity 120ms ease-out, transform 140ms var(--ep-ease-out);
  }

  .ep-actp__row:hover .ep-actp__x,
  .ep-actp__row:hover .ep-actp__resume,
  .ep-actp__row:focus-within .ep-actp__x,
  .ep-actp__row:focus-within .ep-actp__resume {
    opacity: 1;
    transform: translate(0, -50%);
  }

  .ep-actp__row:hover .ep-actp__rt:has(.ep-actp__x) .ep-actp__when,
  .ep-actp__row:hover .ep-actp__rt:has(.ep-actp__x) .ep-actp__udot,
  .ep-actp__row:hover .ep-actp__rt:has(.ep-actp__resume) .ep-actp__when {
    opacity: 0;
  }

  .ep-actp__m {
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-3);
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ep-actp__row--issue {
    grid-template-columns: minmax(0, 1fr);
    padding: 8px 10px 9px 22px;
    margin: 2px 0 6px;
    border-radius: var(--ep-radius-md);
  }

  .ep-actp__row--issue::before {
    content: "";
    position: absolute;
    left: 10px;
    top: 9px;
    bottom: 9px;
    width: 2px;
    border-radius: 1px;
    background: var(--ep-danger);
  }

  .ep-actp__iss-tag {
    flex: none;
    font-size: 12px;
    font-weight: 500;
    color: var(--ep-danger);
  }

  .ep-actp__row--issue .ep-actp__m {
    color: var(--ep-ink-2);
    margin-top: 3px;
  }

  .ep-actp__acts {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-top: 8px;
  }

  .ep-actp__acts .ep-link {
    font-size: 12px;
  }
</style>
