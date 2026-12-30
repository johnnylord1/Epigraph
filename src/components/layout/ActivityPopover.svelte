<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Bell, BookOpen, CheckCircle, CloudArrowDown, Info, Sparkle, WarningCircle, X } from "phosphor-svelte";
  import { _, appliedAppLanguage, translate } from "../../lib/i18n/runtime";
  import { formatDayLabel, formatRelativeTime } from "../../lib/i18n/format";
  import { invoke, openExternal } from "../../lib/bridge";
  import { getServerUrl } from "../../lib/client";
  import { startLocalFlareSolverrAndEnable } from "../../lib/flaresolverr";
  import { groupReadingSessions } from "../../lib/history/sessions";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { presentBook } from "../../lib/books/presentation";
  import { chapterLabel } from "../../lib/library/chapterLabel";
  import { affectedWorkCount, libraryUpdateIssueSourceName, presentLibraryUpdateIssueMessage } from "../../lib/library/updateIssuePresentation";
  import {
    buildNovelDetailRecordFromLibrary,
    getNovelLibraryChapters,
    getNovelReadingHistory,
    loadNovelLibraryState,
    saveNovelLibraryState,
  } from "../../lib/novels/libraryState";
  import type { PersistedNovelLibraryState } from "../../lib/novels/domain";
  import { toSuwayomiWebViewUrl } from "../../lib/suwayomiWebView";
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
    addToast,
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
    closing?: boolean;
    onRetrySource?: (sourceId: string, issueIds: string[], contentKind: "manga" | "novel") => Promise<boolean>;
  }

  let {
    seenBeforeAt = 0,
    anchorRight = 152,
    closing = false,
    onRetrySource,
  }: Props = $props();

  type ActivityTab = "all" | "updates" | "history" | "system";
  const TABS: ReadonlyArray<{ id: ActivityTab; labelKey: string }> = [
    { id: "all", labelKey: "activity_tabs_all" },
    { id: "updates", labelKey: "activity_tabs_updates" },
    { id: "history", labelKey: "activity_tabs_history" },
    { id: "system", labelKey: "activity_tabs_system" },
  ];

  let activeTab = $state<ActivityTab>("all");
  let tabDirection = $state(1);
  let panelHeight = $state<number | null>(null);
  let confirmClear = $state(false);
  let tabsEl = $state<HTMLElement>();
  let panelEl = $state<HTMLDivElement>();
  let barX = $state(0);
  let barW = $state(0);
  let barReady = $state(false);
  let retryingSourceKey = $state<string | null>(null);
  let startingFlareSolverr = $state(false);
  let isClearing = $state(false);
  let dismissingRows = $state(new Set<string>());
  let recoveredIssueGroups = $state<IssueGroup[]>([]);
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
    contentKind: "manga" | "novel";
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
      const affected = affectedWorkCount([issue]);
      if (current) {
        current.items.push(issue);
        current.count += affected;
        current.latestAt = Math.max(current.latestAt, issue.createdAt);
      } else {
        map.set(key, {
          id: key,
          contentKind: issue.contentKind,
          sourceName: libraryUpdateIssueSourceName(issue, $_),
          extensionName: issue.extensionName,
          sourceId: issue.retrySourceId || issue.sourceId,
          count: affected,
          latestAt: issue.createdAt,
          sampleTitle: issue.title,
          message: presentLibraryUpdateIssueMessage(issue, $_),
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
        subtitle: `${chapterLabel(latest.chapterName)}${countText}`,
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
        subtitle: chapterLabel(latest.entry.chapterTitle),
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
    const clearedAt = store.historyClearedAt ?? 0;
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
    if (activeTab === "updates") return updateNotifications.length > 0 || issueGroups.length > 0 || recoveredIssueGroups.length > 0;
    if (activeTab === "history") return historySessions.length > 0;
    if (activeTab === "system") return systemNotifications.length > 0;
    return updateNotifications.length > 0 || issueGroups.length > 0 || recoveredIssueGroups.length > 0 || historySessions.length > 0 || systemNotifications.length > 0;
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
    return item.sourceName || "";
  }

  const ACTIVITY_COPY: Record<string, Record<string, string>> = {
    "activity.confirmClear": {
      en: "Confirm clear", "pt-BR": "Confirmar limpeza", es: "Confirmar borrado", ja: "消去を確認", "zh-CN": "确认清除",
    },
    "activity.backOnline": {
      en: "Back online", "pt-BR": "De volta", es: "De nuevo en línea", ja: "再接続しました", "zh-CN": "已恢复在线",
    },
    "activity.emptyAllTitle": {
      en: "You're all caught up.", "pt-BR": "Está tudo em dia.", es: "Estás al día.", ja: "すべて確認済みです。", "zh-CN": "一切正常。",
    },
    "activity.emptyAllBody": {
      en: "New chapters and sync events appear here.", "pt-BR": "Novos capítulos e eventos de sincronização aparecerão aqui.", es: "Los capítulos nuevos y los eventos de sincronización aparecerán aquí.", ja: "新しい章や同期イベントがここに表示されます。", "zh-CN": "新章节和同步事件会显示在这里。",
    },
    "activity.emptyUpdatesTitle": {
      en: "No new chapters.", "pt-BR": "Nenhum capítulo novo.", es: "No hay capítulos nuevos.", ja: "新しい章はありません。", "zh-CN": "没有新章节。",
    },
    "activity.emptyUpdatesBody": {
      en: "Library checks run every 12 hours.", "pt-BR": "A biblioteca é verificada a cada 12 horas.", es: "La biblioteca se revisa cada 12 horas.", ja: "ライブラリは12時間ごとに確認されます。", "zh-CN": "资料库每 12 小时检查一次。",
    },
    "activity.emptyHistoryTitle": {
      en: "No reading history yet.", "pt-BR": "Ainda não há histórico de leitura.", es: "Aún no hay historial de lectura.", ja: "読書履歴はまだありません。", "zh-CN": "暂无阅读记录。",
    },
    "activity.emptyHistoryBody": {
      en: "Chapters you read appear here.", "pt-BR": "Os capítulos que você ler aparecerão aqui.", es: "Los capítulos que leas aparecerán aquí.", ja: "読んだ章がここに表示されます。", "zh-CN": "阅读过的章节会显示在这里。",
    },
    "activity.emptySystemTitle": {
      en: "No system events.", "pt-BR": "Nenhum evento do sistema.", es: "No hay eventos del sistema.", ja: "システムイベントはありません。", "zh-CN": "没有系统事件。",
    },
    "activity.emptySystemBody": {
      en: "Sync, downloads and extensions report here.", "pt-BR": "A sincronização, os downloads e as extensões aparecem aqui.", es: "La sincronización, las descargas y las extensiones aparecen aquí.", ja: "同期、ダウンロード、拡張機能の通知がここに表示されます。", "zh-CN": "同步、下载和扩展程序的通知会显示在这里。",
    },
  };

  function activityCopy(key: string): string {
    const translated = $_(key);
    const normalizedKey = key.replaceAll(".", "_");
    if (translated !== normalizedKey && translated !== key) return translated;
    const language = (appliedAppLanguage() || "en").replaceAll("_", "-");
    const messages = ACTIVITY_COPY[key];
    return messages?.[language] ?? messages?.[language.split("-")[0]] ?? messages?.en ?? key;
  }

  const emptyState = $derived.by(() => {
    const category = activeTab === "all" ? "All" : activeTab === "updates" ? "Updates" : activeTab === "history" ? "History" : "System";
    const icon = activeTab === "updates" ? "updates" : activeTab === "history" ? "history" : activeTab === "system" ? "system" : "all";
    return {
      title: activityCopy(`activity.empty${category}Title`),
      body: activityCopy(`activity.empty${category}Body`),
      icon,
    };
  });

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

  function isSourceChallengeGroup(group: IssueGroup): boolean {
    return group.items.some((item) => item.recoveryHint === "flaresolverr");
  }

  function primaryIssue(group: IssueGroup): LibraryUpdateIssue | undefined {
    return group.items.find((item) => item.actionUrl || item.recoveryHint || item.retrySourceId) ?? group.items[0];
  }

  async function startFlareSolverr(event: MouseEvent) {
    event.stopPropagation();
    if (startingFlareSolverr) return;
    startingFlareSolverr = true;
    try {
      await startLocalFlareSolverrAndEnable();
      addToast({ kind: "success", title: translate("ui_flaresolverrEnabled"), body: translate("ui_retryTheAffectedSourceWhenYouAreReady") });
    } catch (error) {
      const message = error instanceof Error ? error.message : translate("ui_openSettingsToConfigureALocalDockerOr");
      addToast({ kind: "error", title: translate("ui_flaresolverrUnavailable"), body: message });
    } finally {
      startingFlareSolverr = false;
    }
  }

  async function openIssueSource(group: IssueGroup, event: MouseEvent) {
    event.stopPropagation();
    const issue = primaryIssue(group);
    if (!issue?.actionUrl) return;
    try {
      if (issue.contentKind === "manga") {
        await invoke("open_reader_webview", {
          url: toSuwayomiWebViewUrl(getServerUrl(), issue.actionUrl),
          title: translate("activity.challengeWindowTitle", { source: libraryUpdateIssueSourceName(issue) }),
        });
      } else {
        await openExternal(issue.actionUrl);
      }
    } catch (error) {
      addToast({
        kind: "error",
        title: translate("ui_couldNotOpenSource"),
        body: error instanceof Error ? error.message : translate("ui_couldNotOpenSource"),
      });
    }
  }

  function showRecoveredIssueGroup(group: IssueGroup) {
    recoveredIssueGroups = [...recoveredIssueGroups.filter((item) => item.id !== group.id), group];
    window.setTimeout(() => {
      recoveredIssueGroups = recoveredIssueGroups.filter((item) => item.id !== group.id);
    }, 2400);
  }

  async function retryIssueGroup(group: IssueGroup) {
    if (retryingSourceKey) return;
    retryingSourceKey = group.id;
    try {
      const completed = onRetrySource
        ? await onRetrySource(group.sourceId, group.items.map((item) => item.id), group.items[0]?.contentKind ?? "manga")
        : (await retryComicsLibrarySourceUpdate(group.sourceId)).issues.length === 0;
      if (completed) {
        showRecoveredIssueGroup(group);
        dismissLibraryUpdateIssues(group.items.map(({ id, profileId }) => ({ id, profileId })));
      }
    } catch {
      // Keep issue visible if retry fails.
    } finally {
      retryingSourceKey = null;
    }
  }

  let confirmClearTimer: ReturnType<typeof setTimeout> | null = null;
  let panelHeightTimer: ReturnType<typeof setTimeout> | null = null;

  function resetConfirmClear() {
    confirmClear = false;
    if (confirmClearTimer) {
      clearTimeout(confirmClearTimer);
      confirmClearTimer = null;
    }
  }

  async function clearHistoryWithNovelHistory() {
    clearHistory();
    const scope = { profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl };
    try {
      const state = await loadNovelLibraryState(scope);
      if (state.history.length > 0) novelLibraryState = await saveNovelLibraryState({ ...state, history: [] }, scope);
    } catch {
      // Clearing the local reading history should still complete if novel storage is unavailable.
    }
  }

  function commitClear() {
    if (activeTab === "all" || activeTab === "updates") {
      clearLibraryUpdateNotifications();
      recoveredIssueGroups = [];
    }
    if (activeTab === "all" || activeTab === "history") void clearHistoryWithNovelHistory();
    if (activeTab === "all" || activeTab === "system") clearSystemNotifications();
    isClearing = false;
    resetConfirmClear();
  }

  function handleClear() {
    if (isClearing) return;
    if (!confirmClear) {
      confirmClear = true;
      if (confirmClearTimer) clearTimeout(confirmClearTimer);
      confirmClearTimer = setTimeout(() => {
        confirmClear = false;
        confirmClearTimer = null;
      }, 3000);
      return;
    }
    isClearing = true;
    const rowCount = Math.min(6, activeTab === "all"
      ? issueGroups.length + recoveredIssueGroups.length + updateNotifications.length + Math.min(3, historySessions.length) + systemNotifications.length
      : activeTab === "updates" ? issueGroups.length + recoveredIssueGroups.length + updateNotifications.length
        : activeTab === "history" ? historySessions.length : systemNotifications.length);
    const delay = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 180 + Math.max(0, rowCount - 1) * 28;
    window.setTimeout(commitClear, delay);
  }

  function clearRowIndex(
    section: "issue" | "recovered" | "update" | "history" | "system",
    rowIndex: number,
  ): number {
    const issueOffset = activeTab === "all" || activeTab === "updates" ? issueGroups.length : 0;
    const recoveredOffset = activeTab === "all" || activeTab === "updates" ? recoveredIssueGroups.length : 0;
    const updateOffset = activeTab === "all" ? updateNotifications.length : 0;
    const historyOffset = activeTab === "all" ? Math.min(3, historySessions.length) : 0;
    const offset = section === "issue" ? 0
      : section === "recovered" ? issueOffset
        : section === "update" ? issueOffset + recoveredOffset
          : section === "history" ? issueOffset + recoveredOffset + updateOffset
            : issueOffset + recoveredOffset + updateOffset + historyOffset;
    return Math.min(5, offset + rowIndex);
  }

  async function selectTab(tab: ActivityTab) {
    if (tab === activeTab || isClearing) return;
    const fromIndex = TABS.findIndex((entry) => entry.id === activeTab);
    const toIndex = TABS.findIndex((entry) => entry.id === tab);
    tabDirection = toIndex > fromIndex ? 1 : -1;
    const previousHeight = panelEl?.getBoundingClientRect().height ?? 0;
    if (previousHeight > 0) panelHeight = previousHeight;
    activeTab = tab;
    resetConfirmClear();
    await tick();

    const list = panelEl?.querySelector<HTMLElement>(".ep-actp__list");
    const content = list?.firstElementChild as HTMLElement | null;
    const currentPanel = panelEl?.getBoundingClientRect();
    const currentList = list?.getBoundingClientRect();
    const contentHeight = content?.scrollHeight ?? 0;
    if (previousHeight > 0 && currentPanel && currentList && contentHeight > 0) {
      const fixedHeight = currentPanel.height - currentList.height;
      const viewportHeight = panelEl?.parentElement?.clientHeight ?? window.innerHeight;
      const maxPanelHeight = Math.max(180, Math.min(580, viewportHeight - currentPanel.top - 16));
      panelHeight = Math.min(maxPanelHeight, fixedHeight + contentHeight);
      if (panelHeightTimer) clearTimeout(panelHeightTimer);
      panelHeightTimer = setTimeout(() => {
        panelHeight = null;
        panelHeightTimer = null;
      }, 240);
    } else {
      panelHeight = null;
    }
  }

  function dismissRow(id: string, dismiss: () => void) {
    if (dismissingRows.has(id)) return;
    dismissingRows = new Set([...dismissingRows, id]);
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => {
      dismiss();
      dismissingRows = new Set([...dismissingRows].filter((entry) => entry !== id));
    }, reducedMotion ? 0 : 180);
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
      if (panelHeightTimer) clearTimeout(panelHeightTimer);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  function systemTone(entry: SystemNotification): "ok" | "danger" | "accent" | "muted" {
    if (entry.kind === "error") return "danger";
    if (entry.kind === "success") return "ok";
    if (entry.kind === "download") return "muted";
    return "accent";
  }

  function formatWhen(ts: number): string {
    return ts ? formatRelativeTime(ts) : "";
  }
</script>

<div
  bind:this={panelEl}
  class="ep-layer ep-layer--titled ep-actp"
  class:is-ready={barReady}
  class:is-closing={closing}
  class:is-clearing={isClearing}
  role="dialog"
  aria-label={$_("ui_recentActivity")}
  style:right={`${Math.max(8, anchorRight)}px`}
  style:height={panelHeight ? `${panelHeight}px` : undefined}
  data-no-window-drag
>
  <header class="ep-actp__head">
    <strong class="ep-actp__title">{$_("activity_title")}</strong>
    {#if unseenCount > 0}
      <span class="ep-actp__new">{unseenCount === 1 ? $_("shell_recentNewOne") : $_("activity_newCount", { values: { count: unseenCount } })}</span>
    {/if}
    {#if hasVisibleItems}
      <button
        type="button"
        class="ep-actp__clear"
        class:is-confirm={confirmClear}
        onclick={handleClear}
      >
        {confirmClear ? activityCopy("activity.confirmClear") : $_("activity_clear")}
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
    {#key activeTab}
    <div class="ep-actp__content" style:--tab-direction={tabDirection}>
    {#if !hasVisibleItems}
      <div class="ep-actp__empty">
        <span class="ep-actp__empty-icon" aria-hidden="true">
          {#if emptyState.icon === "updates"}
            <Sparkle size={20} weight="thin" />
          {:else if emptyState.icon === "history"}
            <BookOpen size={20} weight="thin" />
          {:else if emptyState.icon === "system"}
            <Info size={20} weight="thin" />
          {:else}
            <Bell size={20} weight="thin" />
          {/if}
        </span>
        <strong>{emptyState.title}</strong>
        <span>{emptyState.body}</span>
      </div>
    {:else}
      {#if activeTab === "all" || activeTab === "updates"}
        {#if activeTab === "all" && (issueGroups.length > 0 || updateNotifications.length > 0)}
          <div class="ep-actp__sec">
            <span>{$_("activity_tabs_updates")}</span>
          </div>
        {/if}

        {#each issueGroups as group, rowIndex (group.id)}
          <div
            class="ep-actp__row ep-actp__row--issue"
            class:is-dismissing={dismissingRows.has(`issue:${group.id}`)}
            class:is-clearing={isClearing}
            style:--clear-index={clearRowIndex("issue", rowIndex)}
          >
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
                  <span class="ep-actp__when">{formatWhen(group.latestAt)}</span>
                  <button
                    type="button"
                    class="ep-actp__x"
                    aria-label={$_("ui_dismissNotification")}
                    onclick={() => dismissRow(`issue:${group.id}`, () => dismissLibraryUpdateIssues(group.items.map(({ id, profileId }) => ({ id, profileId }))))}
                  >
                    <X size={13} weight="regular" aria-hidden="true" />
                  </button>
                </span>
              </div>
              <div class="ep-actp__m">{group.message || group.sampleTitle}</div>
              <div class="ep-actp__acts">
                {#if isSourceChallengeGroup(group)}
                  <button
                    type="button"
                    class="ep-link ep-link--accent"
                    disabled={startingFlareSolverr}
                    aria-busy={startingFlareSolverr}
                    onclick={startFlareSolverr}
                  >
                    {startingFlareSolverr ? $_("activity_retrying") : $_("ui_startFlaresolverr")}
                  </button>
                {/if}
                <button
                  type="button"
                  class="ep-link"
                  disabled={retryingSourceKey === group.id}
                  aria-busy={retryingSourceKey === group.id}
                  onclick={() => void retryIssueGroup(group)}
                >
                  {#if retryingSourceKey === group.id}
                    <span class="ep-actp__retrying" role="status">
                      <span class="ep-actp__retry-spinner" aria-hidden="true"></span>
                      {$_("activity_retrying")}
                    </span>
                  {:else}
                    {$_("activity_retry")}
                  {/if}
                </button>
                {#if primaryIssue(group)?.actionUrl}
                  <button type="button" class="ep-link" onclick={(event) => void openIssueSource(group, event)}>
                    {$_("ui_openSource")}
                  </button>
                {/if}
              </div>
            </div>
          </div>
        {/each}

        {#each recoveredIssueGroups as group (group.id)}
          <div class="ep-actp__row ep-actp__row--issue ep-actp__row--recovered" class:is-clearing={isClearing} style:--clear-index={clearRowIndex("recovered", 0)} role="status">
            <div class="ep-actp__tx">
              <div class="ep-actp__t">
                <span class="ep-actp__nm">{group.sourceName}</span>
                <span class="ep-actp__online">{activityCopy("activity.backOnline")}</span>
                <span class="ep-actp__rt">{$_("ui_now")}</span>
              </div>
              <div class="ep-actp__m">{$_("libraryUpdate.newChaptersFound")}</div>
            </div>
          </div>
        {/each}

        {#each updateNotifications as item, rowIndex (item.id)}
          <div
            class="ep-actp__row"
            class:is-dismissing={dismissingRows.has(`update:${item.id}`)}
            class:is-clearing={isClearing}
            style:--clear-index={clearRowIndex("update", rowIndex)}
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
                    onclick={(event) => { event.stopPropagation(); dismissRow(`update:${item.id}`, () => dismissLibraryUpdateNotification(item)); }}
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
                {$_("home_seeAll")} {historySessions.length}
              </button>
            {/if}
          </div>
          {#each historySessions.slice(0, 3) as session, rowIndex (session.key)}
            <div
              class="ep-actp__row"
              class:is-clearing={isClearing}
              style:--clear-index={clearRowIndex("history", rowIndex)}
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
            {#each day.items as session, rowIndex (session.key)}
              <div
                class="ep-actp__row"
                class:is-clearing={isClearing}
                style:--clear-index={clearRowIndex("history", rowIndex)}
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
          </div>
        {/if}
        {#each systemNotifications as sys, rowIndex (sys.id)}
          <div
            class="ep-actp__row"
            class:is-dismissing={dismissingRows.has(`system:${sys.id}`)}
            class:is-clearing={isClearing}
            style:--clear-index={clearRowIndex("system", rowIndex)}
          >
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
                    onclick={() => dismissRow(`system:${sys.id}`, () => dismissSystemNotification(sys))}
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
    {/key}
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
    transition: height 200ms var(--ep-ease-out);
  }

  .ep-actp.is-closing {
    pointer-events: none;
    animation: ep-actp-close 140ms var(--ep-ease-out) forwards;
  }

  .ep-actp.is-clearing .ep-actp__clear {
    pointer-events: none;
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

  @keyframes ep-actp-close {
    to { opacity: 0; transform: translateY(-4px); }
  }

  @keyframes ep-actp-tab-enter {
    from { opacity: 0; transform: translateX(calc(var(--tab-direction) * 10px)); }
    to { opacity: 1; transform: translateX(0); }
  }

  @keyframes ep-actp-row-collapse {
    to {
      opacity: 0;
      max-height: 0;
      min-height: 0;
      margin-block: 0;
      padding-block: 0;
      transform: translateY(-3px);
    }
  }

  .ep-actp__content {
    animation: ep-actp-tab-enter 200ms var(--ep-ease-out) both;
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
    line-height: 18px;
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
    line-height: 18px;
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

  .ep-actp.is-clearing .ep-actp__list {
    overflow: hidden;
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
  }

  .ep-actp__row.is-dismissing,
  .ep-actp__row.is-clearing {
    max-height: 140px;
    animation: ep-actp-row-collapse 180ms var(--ep-ease-out) forwards;
  }

  .ep-actp__row.is-clearing {
    animation-delay: calc(var(--clear-index, 0) * 28ms);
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
  .ep-actp__glyph--muted { color: var(--ep-ink-2); }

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
    display: block;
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

  /* The reason is what tells the user what to do, so it gets a second line before it is cut. */
  .ep-actp__row--issue .ep-actp__m {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    white-space: normal;
    color: var(--ep-ink-2);
    margin-top: 3px;
  }

  .ep-actp__row--recovered::before {
    background: var(--ep-ok);
  }

  .ep-actp__online {
    flex: none;
    color: var(--ep-ok);
    font-size: 12px;
    font-weight: 600;
  }

  .ep-actp__acts {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-top: 8px;
  }

  .ep-actp__acts .ep-link {
    font-size: 12px;
    line-height: 18px;
  }

  .ep-actp__retrying {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .ep-actp__retry-spinner {
    width: 11px;
    height: 11px;
    border: 1px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: ep-actp-spin 700ms linear infinite;
  }

  @keyframes ep-actp-spin {
    to { transform: rotate(360deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .ep-actp,
    .ep-actp__content,
    .ep-actp__row.is-dismissing,
    .ep-actp__row.is-clearing,
    .ep-actp__retry-spinner {
      animation: none;
    }

    .ep-actp,
    .ep-actp__row,
    .ep-actp__clear,
    .ep-actp__tab,
    .ep-actp__bar,
    .ep-actp__x,
    .ep-actp__resume,
    .ep-actp__udot,
    .ep-actp__when {
      transition-duration: 0ms;
    }
  }
</style>
