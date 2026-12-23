<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import { ArrowRight, CaretDown, Check, CircleNotch, MagnifyingGlass } from "phosphor-svelte";
  import { untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { gql } from "../../lib/client";
  import { comicSourceName } from "../../lib/library/comicFilters";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { GET_SOURCES } from "../../lib/queries";
  import { fetchSourceMangaChapters } from "../../lib/manga/runtime";
  import { ensureServerAwakeFor } from "../../lib/serverLifecycle";
  import { waitForSuwayomiGraphqlReady } from "../../lib/suwayomiReadiness";
  import { setMigrationPresence } from "../../lib/discord";
  import { addToast, store } from "../../store/state.svelte";
  import type { Manga, Source, Chapter } from "../../lib/types";
  import {
    applyMangaMigrationWithJournal,
    undoMangaMigration,
  } from "../../lib/migration/manga";
  import { createDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";
  import { createStoreMigrationIdentityBridge } from "../../lib/migration/storeIdentity.svelte";
  import { searchSourcesLive, type ScoredMangaResult } from "../../lib/migration/globalSearch";
  import NocturneState from "../shared/NocturneState.svelte";
  import { beginMigrationPeek, type MigrationPeekHandler } from "./migrationPeek";
  import { fadeWhileClipped } from "./migrationFade";
  import { glideHeight, listFlip } from "../../lib/motion/motion";
  import "./migrationModal.css";

  interface Props {
    manga:           Manga;
    currentChapters: Chapter[];
    onClose:         () => void;
    onMigrated:      (newManga: Manga) => void;
    onPeek?: MigrationPeekHandler;
  }
  let { manga, currentChapters, onClose, onMigrated, onPeek }: Props = $props();

  // One screen, as in migrate.html: the move as an old > new pair, one field that searches every
  // installed source (or one of them), plain-word filters, then every match two to a row. A round
  // mark picks the match; a press on its cover or name opens its page.

  // A migration always moves the work: there is no "Keep both" (user, 2026-12-13).
  type Filter = "all" | "same" | "more";

  interface SourceGroup {
    source: Source;
    status: "searching" | "done" | "failed";
    results: ScoredMangaResult[];
  }

  interface Candidate {
    key: string;
    source: Source;
    manga: Manga;
    similarity: number;
  }

  interface ChapterInfo {
    status: "loading" | "done" | "failed";
    chapters: Chapter[];
    error: string | null;
  }

  interface Match {
    manga: Manga;
    chapters: Chapter[];
    readCount: number;
    similarity: number;
    /** Why the chapters could not be loaded; the migration loads them again before applying. */
    chaptersError: string | null;
  }

  // Below this score a source's closest title is another work, so the search across every source
  // leaves that source out; one source searched alone still lists everything it found.
  const MIN_SIMILARITY = 0.35;
  const SAME_TITLE = 0.95;
  const CHAPTER_LOADS = 3;
  const SINGLE_SOURCE_CAP = 24;

  let sources: Source[]     = $state.raw([]);
  let loadingSources        = $state(true);
  let sourceLoadError: string | null = $state(null);
  // "all" searches every listed source at once; otherwise the id of the one source searched.
  let scope                 = $state("all");
  let groups: SourceGroup[] = $state.raw([]);
  let query                 = $state(untrack(() => manga.title));
  let filter = $state<Filter>("all");
  // The match picked by hand; until then the best match is, but only when it has the same title.
  let pickedKey: string | null = $state(null);
  let migrating             = $state(false);
  let error: string | null  = $state(null);
  let isPeeking = $state(false);
  let overlayEl: HTMLDivElement | undefined = $state();
  let modalEl: HTMLDivElement | undefined = $state();
  let closeButtonEl: HTMLButtonElement | undefined = $state();

  // Chapter counts load a few at a time as matches arrive, and stay cached for the migration.
  const chapterInfo = new SvelteMap<number, ChapterInfo>();
  const chapterController = new AbortController();
  let chapterQueue: Candidate[] = [];
  let chapterLoads = 0;
  let searchController: AbortController | null = null;

  // One entry per source name: the current work's language wins, then the preferred extension
  // language, then English, then the first alphabetically.
  function langRank(lang: string): number {
    if (lang === manga.source?.lang) return 0;
    if (lang === store?.settings?.preferredExtensionLang) return 1;
    if (lang === "en") return 2;
    return 3;
  }
  const visibleSources = $derived.by(() => {
    const map = new Map<string, Source>();
    for (const s of sources) {
      const existing = map.get(s.name);
      if (!existing) { map.set(s.name, s); continue; }
      const rank = langRank(s.lang) - langRank(existing.lang);
      if (rank < 0 || (rank === 0 && s.lang < existing.lang)) map.set(s.name, s);
    }
    return Array.from(map.values());
  });
  const scopeOptions = $derived([...visibleSources].sort((a, b) => a.displayName.localeCompare(b.displayName)));
  const scopeLabel = $derived.by(() => {
    if (scope !== "all") return visibleSources.find((s) => s.id === scope)?.displayName ?? "";
    return visibleSources.length === 1 ? $_("migrate.scopeAllOne") : $_("migrate.scopeAll", { count: visibleSources.length });
  });

  const totalCount   = $derived(currentChapters.length);
  const readCount    = $derived(currentChapters.filter((chapter) => chapter.isRead).length);
  const currentSourceName = $derived(comicSourceName(manga.source) || $_("libraryUpdate.unknownSource"));
  const currentCover = $derived(resolveMangaCoverUrl(manga, { context: "migration", persistence: "persistent", cacheGeneration: store.libraryCoverCacheGeneration }));

  function normalizeTitle(title: string): string {
    return title.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  const ownTitle = $derived(normalizeTitle(manga.title));

  function isSameTitle(candidate: Candidate): boolean {
    return candidate.similarity >= SAME_TITLE || normalizeTitle(candidate.manga.title) === ownTitle;
  }

  function chapterCount(candidate: Candidate): number | null {
    const info = chapterInfo.get(candidate.manga.id);
    return info?.status === "done" ? info.chapters.length : null;
  }

  // Best first: the same title, then the most chapters, then the closest title.
  const candidates = $derived.by(() => {
    const list: Candidate[] = [];
    for (const group of groups) {
      const results = scope === "all"
        ? group.results.slice(0, 1).filter((result) => result.similarity >= MIN_SIMILARITY)
        : group.results.slice(0, SINGLE_SOURCE_CAP);
      for (const result of results) {
        list.push({ key: `${group.source.id}:${result.manga.id}`, source: group.source, manga: result.manga, similarity: result.similarity });
      }
    }
    return list
      .map((candidate) => ({ candidate, same: isSameTitle(candidate), count: chapterCount(candidate) ?? -1 }))
      .sort((a, b) => Number(b.same) - Number(a.same) || b.count - a.count || b.candidate.similarity - a.candidate.similarity)
      .map(({ candidate }) => candidate);
  });
  const sameCount = $derived(candidates.filter(isSameTitle).length);
  const moreCount = $derived(candidates.filter((candidate) => (chapterCount(candidate) ?? -Infinity) > totalCount).length);
  const shown = $derived(
    filter === "same" ? candidates.filter(isSameTitle)
    : filter === "more" ? candidates.filter((candidate) => (chapterCount(candidate) ?? -Infinity) > totalCount)
    : candidates,
  );
  const picked = $derived((pickedKey ? candidates.find((candidate) => candidate.key === pickedKey) : null) ?? (candidates[0] && isSameTitle(candidates[0]) ? candidates[0] : null));
  const pickedInfo = $derived(picked ? chapterInfo.get(picked.manga.id) ?? null : null);

  const searchedCount = $derived(groups.filter((group) => group.status !== "searching").length);
  const searching = $derived(loadingSources || groups.some((group) => group.status === "searching"));
  const failedNames = $derived(groups.filter((group) => group.status === "failed").map((group) => group.source.displayName));

  const footNote = $derived.by((): { text: string; tone: "" | "is-warn" | "is-bad" } => {
    if (error) return { text: error, tone: "is-bad" };
    if (picked && pickedInfo?.status === "failed") return { text: $_("migrate.chaptersRetryNote"), tone: "is-warn" };
    const count = picked ? chapterCount(picked) : null;
    if (count !== null && totalCount - count > 5) return { text: $_("migrate.fewerNote", { count: totalCount - count }), tone: "is-warn" };
    if (picked && picked.similarity < 0.5) return { text: $_("migrate.lowConfidenceNote"), tone: "is-warn" };
    return { text: $_("migrate.carryNote"), tone: "" };
  });

  function chaptersLabel(count: number): string {
    return count === 1 ? $_("preview.chapterCountOne") : $_("detail.chapterCount", { count });
  }

  function diffLabel(count: number): { text: string; tone: "" | "is-good" | "is-warn" } {
    const diff = count - totalCount;
    if (diff > 0) return { text: $_("migrate.diffMore", { count: diff }), tone: "is-good" };
    if (diff < 0) return { text: $_("migrate.diffFewer", { count: -diff }), tone: "is-warn" };
    return { text: $_("migrate.diffSame"), tone: "" };
  }

  function sourceIcon(source: Source | null | undefined): string {
    return source ? resolveServiceIconUrl(source, { kind: "source" }) : "";
  }

  function coverOf(match: Manga): string {
    return resolveMangaCoverUrl(match, { context: "migration", persistence: "memory" });
  }

  function markBrokenImage(event: Event) {
    (event.currentTarget as HTMLImageElement).dataset.broken = "true";
  }

  async function attemptWakeWithDeadline(timeoutMs = 3500) {
    const wake = ensureServerAwakeFor("series-detail", {
      serverUrl: store.runtimeServerUrl ?? store.settings.serverUrl,
      binary: store.settings.serverBinary,
      updateIntensity: store.settings.libraryUpdateIntensity,
      profileId: store.runtimeResolvedLocalProfileId,
      profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
    }).catch(() => false);
    const deadline = new Promise<boolean>((resolve) => {
      window.setTimeout(() => resolve(false), timeoutMs);
    });
    await Promise.race([wake, deadline]);
  }

  async function loadSources() {
    loadingSources = true;
    sourceLoadError = null;
    try {
      await attemptWakeWithDeadline();
      const ready = await waitForSuwayomiGraphqlReady("sources", { attempts: 8, delayMs: 800, timeoutMs: 5000 });
      if (!ready) throw new Error(translate("sources_runtime_suwayomiStarting"));
      const d = await gql<{ sources: { nodes: Source[] } }>(GET_SOURCES);
      sources = d.sources.nodes.filter((s) => s.id !== "0" && s.id !== manga.source?.id && s.id !== manga.sourceId);
    } catch (loadError) {
      console.error(loadError);
      sourceLoadError = loadError instanceof Error ? loadError.message : String(loadError);
    } finally {
      loadingSources = false;
    }
    if (!sourceLoadError) runSearch();
  }

  $effect(() => {
    untrack(() => { void loadSources(); });

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      searchController?.abort();
      chapterController.abort();
    };
  });

  function onKey(e: KeyboardEvent) {
    if (isPeeking) return;
    if (e.key === "Escape" && !migrating) onClose();
    if (e.key !== "Enter" || e.defaultPrevented || e.isComposing || migrating || !picked) return;
    // Enter migrates unless a field or a button of its own takes it.
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("input, select, textarea, a, .mgd-btn, .mgd-peek, .mgd-ent, .mgd-filter")) return;
    if (target && target !== document.body && !modalEl?.contains(target)) return;
    e.preventDefault();
    void migrate();
  }

  $effect(() => {
    const peeking = isPeeking;
    const overlay = overlayEl;
    const dialog = modalEl;
    if (peeking || !overlay || !dialog) return;
    // The dialog holds the first focus: Enter migrates, as its hint says, and the search field stays quiet until used.
    return createDialogFocusBoundary({ dialog, isolationRoot: overlay, focusDialog: true });
  });

  // The match's page names this migration and the extension it was found on in its crumb.
  function peekCandidate(match: Manga, source: Source | null) {
    const trail = {
      migration: translate("migrate_peekTrailWork", { title: manga.title }),
      source: source?.displayName ?? match.source?.displayName ?? "",
      sourceIconSrc: source ? resolveServiceIconUrl(source, { kind: "source" }) : null,
    };
    beginMigrationPeek(onPeek, { kind: "manga", manga: match, trail }, (peeking) => { isPeeking = peeking; }, () => modalEl?.focus({ preventScroll: true }));
  }

  function openCandidate(candidate: Candidate) {
    if (onPeek) peekCandidate(candidate.manga, candidate.source);
    else pickedKey = candidate.key;
  }

  function requestChapters(candidate: Candidate) {
    if (chapterInfo.has(candidate.manga.id) || chapterQueue.some((queued) => queued.manga.id === candidate.manga.id)) return;
    chapterQueue.push(candidate);
    pumpChapters();
  }

  function pumpChapters() {
    while (chapterLoads < CHAPTER_LOADS && chapterQueue.length > 0 && !chapterController.signal.aborted) {
      const candidate = chapterQueue.shift()!;
      const id = candidate.manga.id;
      if (chapterInfo.has(id)) continue;
      chapterLoads += 1;
      chapterInfo.set(id, { status: "loading", chapters: [], error: null });
      fetchSourceMangaChapters({ mangaId: id, sourceId: candidate.manga.source?.id ?? candidate.source.id }, chapterController.signal)
        .then((d) => { chapterInfo.set(id, { status: "done", chapters: d.fetchChapters.chapters ?? [], error: null }); })
        .catch((chapterError) => {
          if (chapterController.signal.aborted) return;
          chapterInfo.set(id, { status: "failed", chapters: [], error: chapterError instanceof Error ? chapterError.message : String(chapterError) });
        })
        .finally(() => { chapterLoads -= 1; pumpChapters(); });
    }
  }

  function runSearch() {
    const q = query.trim();
    if (!q) return;
    searchController?.abort();
    const controller = new AbortController();
    searchController = controller;
    chapterQueue = [];
    pickedKey = null;
    error = null;
    const targets = scope === "all" ? visibleSources : visibleSources.filter((source) => source.id === scope);
    groups = targets.map((source) => ({ source, status: "searching", results: [] }));
    if (targets.length === 0) return;
    void searchSourcesLive({
      sourceIds: targets.map((source) => source.id),
      query: q,
      title: manga.title,
      signal: controller.signal,
      onSourceDone: (sourceId, outcome) => {
        groups = groups.map((group) => group.source.id === sourceId
          ? { ...group, status: outcome.error ? "failed" : "done", results: outcome.results.filter((result) => result.manga.id !== manga.id) }
          : group);
        const group = groups.find((candidate) => candidate.source.id === sourceId);
        if (!group) return;
        const results = scope === "all"
          ? group.results.slice(0, 1).filter((result) => result.similarity >= MIN_SIMILARITY)
          : group.results.slice(0, SINGLE_SOURCE_CAP);
        for (const result of results) {
          requestChapters({ key: `${sourceId}:${result.manga.id}`, source: group.source, manga: result.manga, similarity: result.similarity });
        }
      },
    });
  }

  function changeScope(next: string) {
    scope = next;
    filter = "all";
    runSearch();
  }

  async function loadMatch(candidate: Candidate): Promise<Match> {
    // A source that cannot list its chapters right now (WebView, captcha) does not block the
    // choice; the migration tries again before applying.
    let info = chapterInfo.get(candidate.manga.id);
    if (!info || info.status !== "done") {
      try {
        const d = await fetchSourceMangaChapters({ mangaId: candidate.manga.id, sourceId: candidate.manga.source?.id ?? candidate.source.id });
        info = { status: "done", chapters: d.fetchChapters.chapters ?? [], error: null };
      } catch (chapterError) {
        info = { status: "failed", chapters: [], error: chapterError instanceof Error ? chapterError.message : String(chapterError) };
      }
      chapterInfo.set(candidate.manga.id, info);
    }
    const chapters = info.chapters;
    const matchReadCount = chapters.filter((c) => {
      const old = currentChapters.find((o) => Math.abs(o.chapterNumber - c.chapterNumber) < 0.01);
      return old?.isRead;
    }).length;
    return { manga: candidate.manga, chapters, readCount: matchReadCount, similarity: candidate.similarity, chaptersError: info.error };
  }

  async function migrate() {
    const candidate = picked;
    if (!candidate || migrating) return;
    migrating = true; error = null;
    void setMigrationPresence(true, store.settings, "library");
    try {
      const match = await loadMatch(candidate);
      const identityBridge = createStoreMigrationIdentityBridge(
        store.runtimeResolvedLocalProfileId ?? store.settings.defaultLocalProfileId,
      );
      const result = await applyMangaMigrationWithJournal({
        currentManga: manga,
        currentChapters,
        targetSourceId: candidate.source.id ?? match.manga.source?.id ?? "unknown",
        match,
        mode: "migrate",
        profileId: store.runtimeResolvedLocalProfileId,
        identityBridge,
      });

      const target = match.manga.source?.displayName ?? candidate.source.displayName ?? translate("ui_theNewSource");
      addToast({
        kind: "success",
        title: translate("ui_sourceMigrated"),
        body: translate("migrate.movedTo", { title: manga.title, source: target }),
        duration: 7000,
        undo: true,
        action: {
          label: translate("ui_undo"),
          run: () => {
            void undoMangaMigration(result.journalEntryId, identityBridge).then(() => {
              addToast({
                kind: "info",
                title: translate("ui_migrationUndone"),
                body: manga.title,
              });
              onMigrated({ ...manga, inLibrary: true });
            }).catch((undoError) => {
              addToast({
                kind: "error",
                title: translate("ui_couldNotUndoMigration"),
                body: undoError instanceof Error ? undoError.message : String(undoError),
              });
            });
          },
        },
      });

      onMigrated(result.newManga);
    } catch (e: any) {
      error = e.message;
      migrating = false;
    } finally {
      void setMigrationPresence(false, store.settings, "library");
    }
  }
</script>

{#snippet sourceBadge(source: Source | null | undefined)}
  {#if sourceIcon(source)}
    <img class="mgd-badge" src={sourceIcon(source)} alt="" onerror={(event) => applyServiceIconFallback(event, "source")} />
  {/if}
{/snippet}

{#snippet chapterLine(candidate: Candidate)}
  {@const info = chapterInfo.get(candidate.manga.id)}
  {#if info?.status === "done"}
    {@const diff = diffLabel(info.chapters.length)}
    {chaptersLabel(info.chapters.length)} · <em class="mgd-em {diff.tone}">{diff.text}</em>
  {:else if info?.status === "failed"}
    <em class="mgd-em is-warn">{$_("migrate.chaptersUnavailableShort")}</em>
  {:else}
    {$_("migrate.countingChapters")}
  {/if}
{/snippet}

<div bind:this={overlayEl} class="mg-overlay" class:is-peeking={isPeeking} aria-hidden={isPeeking} inert={isPeeking} onclick={(e) => { if (e.target === e.currentTarget && !migrating) onClose(); }}>
  <div
    bind:this={modalEl}
    class="mg-modal mgd"
    role="dialog"
    aria-modal="true"
    aria-labelledby="mgd-title"
    tabindex="-1"
    use:glideHeight
  >
    <h2 id="mgd-title" class="mgd-title" title={manga.title}>{$_("migrate.dialogTitle", { title: manga.title, source: currentSourceName })}</h2>

    <div class="mgd-pair">
      <div class="mgd-ent">
        <span class="mgd-ent-cover"><img src={currentCover} alt="" onerror={markBrokenImage} /></span>
        <span class="mgd-ent-copy">
          <span class="mgd-ent-title">{manga.title}</span>
          <span class="mgd-ent-src">{@render sourceBadge(manga.source as Source | null)}{currentSourceName}</span>
          <span class="mgd-ent-meta">{chaptersLabel(totalCount)} · {$_("migrate.readCount", { count: readCount })}</span>
        </span>
      </div>
      <span class="mgd-go" aria-hidden="true"><ArrowRight size={14} weight="bold" /></span>
      {#if picked}
        <button class="mgd-ent mgd-ent--to" type="button" onclick={() => openCandidate(picked!)} aria-label={onPeek ? `${$_("migrate.openDetails")}: ${picked.manga.title}` : picked.manga.title} data-migration-picked={picked.key}>
          <span class="mgd-ent-cover"><img src={coverOf(picked.manga)} alt="" onerror={markBrokenImage} /></span>
          <span class="mgd-ent-copy">
            <span class="mgd-ent-title">{picked.manga.title}</span>
            <span class="mgd-ent-src">{@render sourceBadge(picked.source)}{picked.source.displayName}</span>
            <span class="mgd-ent-meta">{@render chapterLine(picked)}</span>
          </span>
        </button>
      {:else}
        <div class="mgd-ent is-empty">
          <span class="mgd-ent-cover mgd-ph" class:is-wait={searching}>{#if !searching}<MagnifyingGlass size={18} />{/if}</span>
          <span class="mgd-ent-copy">
            <span class="mgd-ent-title is-quiet">{searching ? $_("migrate.findingMatch") : $_(candidates.length > 0 ? "migrate.pickMatch" : "migrate.noMatch")}</span>
          </span>
        </div>
      {/if}
    </div>

    <form class="mgd-find" onsubmit={(event) => { event.preventDefault(); runSearch(); }}>
      <label class="mgd-field">
        <MagnifyingGlass size={15} />
        <input bind:value={query} type="search" aria-label={$_("migrate.searchTitle")} placeholder={$_("migrate.searchTitle")} disabled={migrating} />
      </label>
      {#if visibleSources.length > 0}
        <span class="mgd-scope">
          <span class="mgd-scope-label">{scopeLabel}</span>
          <CaretDown size={12} weight="bold" />
          <select aria-label={$_("migrate.scopeLabel")} value={scope} onchange={(event) => changeScope(event.currentTarget.value)} disabled={migrating}>
            <option value="all">{visibleSources.length === 1 ? $_("migrate.scopeAllOne") : $_("migrate.scopeAll", { count: visibleSources.length })}</option>
            {#each scopeOptions as option (option.id)}<option value={option.id}>{option.displayName}</option>{/each}
          </select>
        </span>
      {/if}
    </form>

    <div class="mgd-top">
      <div class="mgd-filters" role="group" aria-label={$_("migrate.filtersLabel")}>
        <button class="mgd-filter" type="button" aria-pressed={filter === "all"} onclick={() => filter = "all"}>{$_("migrate.filterAll")}<b>{candidates.length}</b></button>
        <button class="mgd-filter" type="button" aria-pressed={filter === "same"} onclick={() => filter = "same"}>{$_("migrate.filterSameTitle")}<b>{sameCount}</b></button>
        <button class="mgd-filter" type="button" aria-pressed={filter === "more"} onclick={() => filter = "more"}>{$_("migrate.filterMoreChapters")}<b>{moreCount}</b></button>
      </div>
      {#if groups.length > 0}
        <span class="mgd-prog" aria-live="polite">
          <span class="mgd-line"><i style:width="{Math.round((searchedCount / groups.length) * 100)}%"></i></span>
          {$_("migrate.searched", { done: searchedCount, total: groups.length })}
        </span>
      {/if}
    </div>

    <div class="mgd-list" role="radiogroup" aria-label={$_("migrate.matchesLabel")} {@attach fadeWhileClipped}>
      {#if sourceLoadError}
        <div class="mgd-empty">
          <NocturneState
            layout="compact"
            tone="danger"
            icon="warning"
            eyebrow={$_("ui_migration")}
            title={$_("ui_migrationFailed")}
            body={sourceLoadError}
            actions={[{ label: $_("sources.actions.refresh"), kind: "primary", onClick: loadSources }]}
          />
        </div>
      {:else if !loadingSources && visibleSources.length === 0}
        <p class="mgd-empty">{$_("ui_noOtherSourcesInstalled")}</p>
      {:else}
        {#each shown as candidate, index (candidate.key)}
          {@const on = picked?.key === candidate.key}
          <div class="mgd-card" class:is-on={on} style:--mg-i={index} data-migration-result={candidate.key} animate:listFlip>
            <button class="mgd-radio" type="button" role="radio" aria-checked={on} aria-label={$_("migrate.useSource", { source: candidate.source.displayName })} onclick={() => pickedKey = candidate.key} disabled={migrating}>
              <Check size={16} weight="bold" />
            </button>
            <button class="mgd-peek" type="button" onclick={() => openCandidate(candidate)} aria-label={onPeek ? `${$_("migrate.openDetails")}: ${candidate.manga.title} · ${candidate.source.displayName}` : candidate.source.displayName}>
              <span class="mgd-card-cover"><img src={coverOf(candidate.manga)} alt="" onerror={markBrokenImage} /></span>
              <span class="mgd-tx">
                <span class="mgd-src">{@render sourceBadge(candidate.source)}<span class="mgd-src-name">{candidate.source.displayName}</span></span>
                {#if normalizeTitle(candidate.manga.title) !== ownTitle}<span class="mgd-alt">{candidate.manga.title}</span>{/if}
                <span class="mgd-meta">{@render chapterLine(candidate)}</span>
              </span>
            </button>
          </div>
        {:else}
          {#if searching}
            {#each [0, 1, 2, 3] as slot (slot)}
              <div class="mgd-card is-wait" aria-hidden="true">
                <span class="mgd-radio"></span>
                <span class="mgd-card-cover mgd-ph is-wait"></span>
                <span class="mgd-tx"><span class="mgd-bar"></span><span class="mgd-bar is-short"></span></span>
              </div>
            {/each}
          {:else if candidates.length > 0}
            <p class="mgd-empty">{$_("migrate.noFilterMatches")}</p>
          {:else}
            <p class="mgd-empty">{failedNames.length > 0 && failedNames.length === groups.length ? $_("migrate.couldNotSearch", { sources: failedNames.join(", ") }) : $_("migrate.noMatches")}</p>
          {/if}
        {/each}
      {/if}
    </div>

    <footer class="mgd-foot">
      <span class="mgd-note {footNote.tone}" title={footNote.text}>{footNote.text}</span>
      <button bind:this={closeButtonEl} class="mgd-btn" type="button" onclick={onClose} disabled={migrating} aria-keyshortcuts="Escape">{$_("ui_cancel")}<span class="mgd-key" aria-hidden="true">Esc</span></button>
      <button class="mgd-btn mgd-btn--primary" type="button" onclick={() => migrate()} disabled={migrating || !picked} aria-keyshortcuts="Enter">
        {#if migrating}
          <CircleNotch size={15} weight="bold" class="anim-spin" /> {$_("ui_migrating")}
        {:else}
          {$_("detail_actions_migrate")}<span class="mgd-key" aria-hidden="true">Enter</span>
        {/if}
      </button>
    </footer>
  </div>
</div>
