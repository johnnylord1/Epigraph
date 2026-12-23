<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import { ArrowRight, CaretDown, Check, CircleNotch, MagnifyingGlass } from "phosphor-svelte";
  import { untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { addToast, store } from "../../store/state.svelte";
  import type { ActiveNovelDetailState, InstalledNovelSourceDescriptor, NovelDetailRecord } from "../../lib/novels/domain";
  import { loadTrustedInstalledNovelSources, readInstalledNovelDetails } from "../../lib/novels/sources";
  import {
    buildNovelDetailRecordFromLibrary,
    getNovelLibraryChapters,
    getNovelLibraryEntry,
  } from "../../lib/novels/libraryState";
  import { applyNovelMigrationWithJournal, undoNovelMigration } from "../../lib/migration/novels";
  import { searchNovelSourcesLive, type ScoredNovelResult } from "../../lib/migration/novelSearch";
  import { normalizeTitle } from "../../lib/migration/titleMatcher";
  import { setMigrationPresence } from "../../lib/discord";
  import { classifyUnclassifiedNovelSources } from "../../lib/novels/automaticClassification";
  import { loadNovelSourceClassificationState, peekNovelSourceClassificationState, type PersistedNovelSourceClassificationState } from "../../lib/novels/sourceClassificationState";
  import NocturneState from "../shared/NocturneState.svelte";
  import { isNovelSourceMigrationSafe } from "../../lib/novels/migrationSafe";
  import { createDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";
  import { beginMigrationPeek, type MigrationPeekHandler } from "./migrationPeek";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { createStoreMigrationIdentityBridge } from "../../lib/migration/storeIdentity.svelte";
  import { fadeWhileClipped } from "./migrationFade";
  import { glideHeight, listFlip } from "../../lib/motion/motion";
  import "./migrationModal.css";

  interface Props {
    active: ActiveNovelDetailState;
    onClose: () => void;
    onMigrated: (next: ActiveNovelDetailState) => void;
    onPeek?: MigrationPeekHandler;
  }

  let { active, onClose, onMigrated, onPeek }: Props = $props();

  // The comics dialog (migrate.html) with novel sources, as migrate-novel.html has it: the move as
  // an old > new pair, one field that searches every novel source that can take the migration (or
  // one of them), plain-word filters, then every match two to a row. A round mark picks the match;
  // a press on its cover or name opens its page. Mass migration lives on the extension's panel.

  type Filter = "all" | "same" | "more";

  interface SourceGroup {
    source: InstalledNovelSourceDescriptor;
    status: "searching" | "done" | "failed";
    results: ScoredNovelResult[];
  }

  interface Candidate {
    key: string;
    source: InstalledNovelSourceDescriptor;
    result: ScoredNovelResult["result"];
    similarity: number;
  }

  interface DetailInfo {
    status: "loading" | "done" | "failed";
    detail: NovelDetailRecord | null;
    error: string | null;
  }

  // Below this score a source's closest title is another work, so the search across every source
  // leaves that source out; one source searched alone still lists everything it found.
  const MIN_SIMILARITY = 0.35;
  const SAME_TITLE = 0.95;
  const DETAIL_LOADS = 3;
  const SINGLE_SOURCE_CAP = 24;

  let installedSources = $state.raw<InstalledNovelSourceDescriptor[]>([]);
  let loadingSources = $state(true);
  let sourceLoadError = $state<string | null>(null);
  let classifying = $state(true);
  let sourceClassificationState = $state<PersistedNovelSourceClassificationState>(peekNovelSourceClassificationState({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  }));
  // "all" searches every target source at once; otherwise the plugin id of the one source searched.
  let scope = $state("all");
  let groups = $state.raw<SourceGroup[]>([]);
  let query = $state(untrack(() => active.novel.title));
  // The query of the search on screen; null until the first search starts.
  let searchedQuery = $state<string | null>(null);
  let filter = $state<Filter>("all");
  // The match picked by hand; until then the best match is, but only when it has the same title.
  let pickedKey = $state<string | null>(null);
  let opening = $state<string | null>(null);
  let migrating = $state(false);
  let error = $state<string | null>(null);
  let isPeeking = $state(false);
  let overlayEl: HTMLDivElement | undefined = $state();
  let modalEl: HTMLDivElement | undefined = $state();
  let closeButtonEl: HTMLButtonElement | undefined = $state();

  // Each match's page loads a few at a time as matches arrive (its chapter count, and the record
  // the migration writes), and stays cached for the migration.
  const detailInfo = new SvelteMap<string, DetailInfo>();
  let detailQueue: Candidate[] = [];
  let detailLoads = 0;
  let disposed = false;
  let searchController: AbortController | null = null;

  const scopeInput = $derived({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  });

  // Every installed source that passed its checks, except the one the novel is on now.
  const sources = $derived(installedSources.filter((source) => (
    source.pluginId !== active.novel.sourceId
    && isNovelSourceMigrationSafe(source.pluginId, sourceClassificationState)
  )));
  const targetIds = $derived(new Set(sources.map((source) => source.pluginId)));
  const scopeOptions = $derived([...sources].sort((a, b) => a.name.localeCompare(b.name)));
  const scopeAllLabel = $derived(sources.length === 1 ? $_("novelMigrate.scopeAllOne") : $_("novelMigrate.scopeAll", { count: sources.length }));
  const scopeLabel = $derived(scope === "all" ? scopeAllLabel : sources.find((source) => source.pluginId === scope)?.name ?? "");

  const currentSource = $derived(installedSources.find((source) => source.pluginId === active.novel.sourceId) ?? null);
  const currentSourceName = $derived(active.novel.source.sourceName ?? active.novel.source.pluginName ?? currentSource?.name ?? translate("ui_currentSource"));
  const totalCount = $derived(active.novel.chapters.length || active.novel.chapterCount || 0);
  const readCount = $derived(active.novel.chapters.filter((chapter) => !chapter.unread).length);
  const ownTitle = $derived(normalizeTitle(active.novel.title));

  function isSameTitle(candidate: Candidate): boolean {
    return candidate.similarity >= SAME_TITLE || normalizeTitle(candidate.result.title) === ownTitle;
  }

  function countOf(detail: NovelDetailRecord): number {
    return detail.chapters.length || detail.chapterCount || 0;
  }

  function chapterCount(candidate: Candidate): number | null {
    const info = detailInfo.get(candidate.key);
    return info?.status === "done" && info.detail ? countOf(info.detail) : null;
  }

  function shownResults(group: SourceGroup): ScoredNovelResult[] {
    return scope === "all"
      ? group.results.slice(0, 1).filter((entry) => entry.similarity >= MIN_SIMILARITY)
      : group.results.slice(0, SINGLE_SOURCE_CAP);
  }

  function candidateOf(source: InstalledNovelSourceDescriptor, entry: ScoredNovelResult): Candidate {
    return { key: `${source.pluginId}::${entry.result.path}`, source, result: entry.result, similarity: entry.similarity };
  }

  // Best first: the same title, then the most chapters, then the closest title.
  const candidates = $derived.by(() => {
    const list: Candidate[] = [];
    for (const group of groups) {
      if (!targetIds.has(group.source.pluginId)) continue;
      for (const entry of shownResults(group)) list.push(candidateOf(group.source, entry));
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
  const pickedInfo = $derived(picked ? detailInfo.get(picked.key) ?? null : null);

  const searchedCount = $derived(groups.filter((group) => group.status !== "searching").length);
  const searching = $derived(loadingSources || groups.some((group) => group.status === "searching"));
  // Sources still being checked join as soon as their check passes; until then an empty list
  // keeps loading instead of saying there is nowhere to migrate to.
  const waiting = $derived(searching || (classifying && sources.length === 0));
  const failedNames = $derived(groups.filter((group) => group.status === "failed").map((group) => group.source.name));

  const footNote = $derived.by((): { text: string; tone: "" | "is-warn" | "is-bad" } => {
    if (error) return { text: error, tone: "is-bad" };
    if (picked && pickedInfo?.status === "failed") return { text: $_("migrate.chaptersRetryNote"), tone: "is-warn" };
    const count = picked ? chapterCount(picked) : null;
    if (count !== null && totalCount - count > 5) return { text: $_("migrate.fewerNote", { count: totalCount - count }), tone: "is-warn" };
    if (picked && picked.similarity < 0.5) return { text: $_("migrate.lowConfidenceNote"), tone: "is-warn" };
    return { text: $_("novelMigrate.carryNote"), tone: "" };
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

  function sourceIcon(source: InstalledNovelSourceDescriptor | null | undefined): string {
    return source?.iconUrl ? resolveServiceIconUrl(source.iconUrl, { kind: "extension" }) : "";
  }

  function coverOf(candidate: Candidate): string {
    return detailInfo.get(candidate.key)?.detail?.coverUrl ?? candidate.result.coverUrl ?? "";
  }

  function markBrokenImage(event: Event) {
    (event.currentTarget as HTMLImageElement).dataset.broken = "true";
  }

  async function loadSources() {
    loadingSources = true;
    sourceLoadError = null;
    try {
      installedSources = await loadTrustedInstalledNovelSources(scopeInput);
    } catch (loadError) {
      sourceLoadError = loadError instanceof Error ? loadError.message : String(loadError);
    } finally {
      loadingSources = false;
    }
  }

  $effect(() => {
    const scopeValue = scopeInput;
    void loadNovelSourceClassificationState(scopeValue).then((state) => {
      sourceClassificationState = state;
    });
    classifying = true;
    void classifyUnclassifiedNovelSources(scopeValue)
      .then((wrote) => (wrote ? loadNovelSourceClassificationState(scopeValue) : null))
      .then((state) => { if (state) sourceClassificationState = state; })
      .catch(() => {})
      .finally(() => { classifying = false; });
  });

  $effect(() => {
    sourceClassificationState.updatedAtMs;
    untrack(() => { void loadSources(); });
  });

  // The first search starts once the sources are known; a source whose check passes later is
  // searched with the same query when every source is in scope.
  $effect(() => {
    const list = sources;
    if (loadingSources || sourceLoadError) return;
    untrack(() => {
      if (searchedQuery === null) { runSearch(); return; }
      if (scope !== "all" || !searchController) return;
      const missing = list.filter((source) => !groups.some((group) => group.source.pluginId === source.pluginId));
      if (missing.length === 0) return;
      groups = [...groups, ...missing.map((source) => ({ source, status: "searching" as const, results: [] }))];
      searchSources(missing, searchController);
    });
  });

  $effect(() => {
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      searchController?.abort();
      disposed = true;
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

  function requestDetail(candidate: Candidate) {
    if (detailInfo.has(candidate.key) || detailQueue.some((queued) => queued.key === candidate.key)) return;
    detailQueue.push(candidate);
    pumpDetails();
  }

  function pumpDetails() {
    while (detailLoads < DETAIL_LOADS && detailQueue.length > 0 && !disposed) {
      const candidate = detailQueue.shift()!;
      if (detailInfo.has(candidate.key)) continue;
      detailLoads += 1;
      void loadDetail(candidate).catch(() => {}).finally(() => { detailLoads -= 1; pumpDetails(); });
    }
  }

  // A match's page, loaded once: the card's chapter count, the page a peek opens and the record
  // the migration writes. A source that cannot load it right now does not block the choice; the
  // migration tries again.
  async function loadDetail(candidate: Candidate): Promise<NovelDetailRecord> {
    const known = detailInfo.get(candidate.key);
    if (known?.status === "done" && known.detail) return known.detail;
    detailInfo.set(candidate.key, { status: "loading", detail: null, error: null });
    try {
      const detail = await readInstalledNovelDetails(scopeInput, candidate.source.pluginId, candidate.result.path, {
        title: candidate.result.title,
        coverUrl: candidate.result.coverUrl,
      });
      if (!disposed) detailInfo.set(candidate.key, { status: "done", detail, error: null });
      return detail;
    } catch (detailError) {
      const message = detailError instanceof Error ? detailError.message : String(detailError);
      if (!disposed) detailInfo.set(candidate.key, { status: "failed", detail: null, error: message });
      throw detailError;
    }
  }

  function searchSources(targets: InstalledNovelSourceDescriptor[], controller: AbortController) {
    const q = searchedQuery;
    if (!q || targets.length === 0) return;
    void searchNovelSourcesLive({
      scopeInput,
      pluginIds: targets.map((source) => source.pluginId),
      query: q,
      title: active.novel.title,
      signal: controller.signal,
      onSourceDone: (pluginId, outcome) => {
        groups = groups.map((group) => group.source.pluginId === pluginId
          ? { ...group, status: outcome.error ? "failed" : "done", results: outcome.results }
          : group);
        const group = groups.find((candidate) => candidate.source.pluginId === pluginId);
        if (!group) return;
        for (const entry of shownResults(group)) requestDetail(candidateOf(group.source, entry));
      },
    });
  }

  function runSearch() {
    const q = query.trim();
    if (!q) return;
    searchController?.abort();
    const controller = new AbortController();
    searchController = controller;
    detailQueue = [];
    pickedKey = null;
    error = null;
    searchedQuery = q;
    const targets = scope === "all" ? sources : sources.filter((source) => source.pluginId === scope);
    groups = targets.map((source) => ({ source, status: "searching", results: [] }));
    searchSources(targets, controller);
  }

  function changeScope(next: string) {
    scope = next;
    filter = "all";
    runSearch();
  }

  // The match's page names this migration and the extension it was found on in its crumb.
  async function openCandidate(candidate: Candidate) {
    if (!onPeek) { pickedKey = candidate.key; return; }
    if (opening) return;
    opening = candidate.key;
    try {
      const novel = await loadDetail(candidate);
      const trail = {
        migration: translate("migrate_peekTrailWork", { title: active.novel.title }),
        source: candidate.source.name,
        sourceIconSrc: sourceIcon(candidate.source) || null,
      };
      beginMigrationPeek(onPeek, { kind: "novel", novel, trail }, (peeking) => { isPeeking = peeking; }, () => modalEl?.focus({ preventScroll: true }));
    } catch (detailError) {
      error = detailError instanceof Error ? detailError.message : String(detailError);
    } finally {
      opening = null;
    }
  }

  async function migrate() {
    const candidate = picked;
    if (!candidate || migrating) return;
    migrating = true;
    error = null;
    void setMigrationPresence(true, store.settings, "library");
    try {
      const targetDetail = await loadDetail(candidate);
      const identityBridge = createStoreMigrationIdentityBridge(
        store.runtimeResolvedLocalProfileId ?? store.settings.defaultLocalProfileId,
      );
      const result = await applyNovelMigrationWithJournal({
        scopeInput,
        currentNovelId: active.novel.id,
        targetDetail,
        identityBridge,
      });

      addToast({
        kind: "success",
        title: translate("ui_novelMigrated"),
        body: translate("migrate.movedTo", { title: active.novel.title, source: candidate.source.name }),
        duration: 7000,
        undo: true,
        action: {
          label: translate("ui_undo"),
          run: () => {
            void undoNovelMigration({
              scopeInput,
              journalEntryId: result.journalEntryId,
              identityBridge,
            }).then(async (state) => {
              const restoredEntry = getNovelLibraryEntry(state, active.novel.id);
              const restoredChapters = getNovelLibraryChapters(state, active.novel.id);
              if (!restoredEntry) {
                throw new Error(translate("migrate_originalNotRestored"));
              }
              onMigrated({
                novel: buildNovelDetailRecordFromLibrary(restoredEntry, restoredChapters),
                inLibrary: true,
              });
              addToast({
                kind: "info",
                title: translate("ui_migrationUndone"),
                body: active.novel.title,
              });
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

      onMigrated({ novel: targetDetail, inLibrary: true });
    } catch (migrationError) {
      error = migrationError instanceof Error ? migrationError.message : String(migrationError);
      migrating = false;
    } finally {
      void setMigrationPresence(false, store.settings, "library");
    }
  }
</script>

{#snippet sourceBadge(source: InstalledNovelSourceDescriptor | null | undefined)}
  {#if sourceIcon(source)}
    <img class="mgd-badge" src={sourceIcon(source)} alt="" onerror={(event) => applyServiceIconFallback(event, "extension")} />
  {/if}
{/snippet}

{#snippet chapterLine(candidate: Candidate)}
  {@const info = detailInfo.get(candidate.key)}
  {#if info?.status === "done" && info.detail}
    {@const count = countOf(info.detail)}
    {@const diff = diffLabel(count)}
    {chaptersLabel(count)} · <em class="mgd-em {diff.tone}">{diff.text}</em>
  {:else if info?.status === "failed"}
    <em class="mgd-em is-warn">{$_("migrate.chaptersUnavailableShort")}</em>
  {:else}
    {$_("migrate.countingChapters")}
  {/if}
{/snippet}

<div bind:this={overlayEl} class="mg-overlay" class:is-peeking={isPeeking} aria-hidden={isPeeking} inert={isPeeking} onclick={(e) => { if (e.target === e.currentTarget && !migrating) onClose(); }}>
  <div
    bind:this={modalEl}
    class="mg-modal mg-modal--novel mgd"
    role="dialog"
    aria-modal="true"
    aria-labelledby="mgd-title"
    tabindex="-1"
    use:glideHeight
  >
    <h2 id="mgd-title" class="mgd-title" title={active.novel.title}>{$_("migrate.dialogTitle", { title: active.novel.title, source: currentSourceName })}</h2>

    <div class="mgd-pair">
      <div class="mgd-ent">
        <span class="mgd-ent-cover">{#if active.novel.coverUrl}<img src={active.novel.coverUrl} alt="" onerror={markBrokenImage} />{/if}</span>
        <span class="mgd-ent-copy">
          <span class="mgd-ent-title">{active.novel.title}</span>
          <span class="mgd-ent-src">{@render sourceBadge(currentSource)}{currentSourceName}</span>
          <span class="mgd-ent-meta">{chaptersLabel(totalCount)} · {$_("migrate.readCount", { count: readCount })}</span>
        </span>
      </div>
      <span class="mgd-go" aria-hidden="true"><ArrowRight size={14} weight="bold" /></span>
      {#if picked}
        <button class="mgd-ent mgd-ent--to" type="button" onclick={() => openCandidate(picked!)} aria-label={onPeek ? `${$_("migrate.openDetails")}: ${picked.result.title}` : picked.result.title} data-migration-picked={picked.key}>
          <span class="mgd-ent-cover">{#if coverOf(picked)}<img src={coverOf(picked)} alt="" onerror={markBrokenImage} />{/if}</span>
          <span class="mgd-ent-copy">
            <span class="mgd-ent-title">{picked.result.title}</span>
            <span class="mgd-ent-src">{@render sourceBadge(picked.source)}{picked.source.name}</span>
            <span class="mgd-ent-meta">{@render chapterLine(picked)}</span>
          </span>
        </button>
      {:else}
        <div class="mgd-ent is-empty">
          <span class="mgd-ent-cover mgd-ph" class:is-wait={waiting}>{#if !waiting}<MagnifyingGlass size={18} />{/if}</span>
          <span class="mgd-ent-copy">
            <span class="mgd-ent-title is-quiet">{waiting ? $_("migrate.findingMatch") : $_(candidates.length > 0 ? "migrate.pickMatch" : "migrate.noMatch")}</span>
          </span>
        </div>
      {/if}
    </div>

    <form class="mgd-find" onsubmit={(event) => { event.preventDefault(); runSearch(); }}>
      <label class="mgd-field">
        <MagnifyingGlass size={15} />
        <input bind:value={query} type="search" aria-label={$_("migrate.searchTitle")} placeholder={$_("migrate.searchTitle")} disabled={migrating} />
      </label>
      {#if sources.length > 0}
        <span class="mgd-scope">
          <span class="mgd-scope-label">{scopeLabel}</span>
          <CaretDown size={12} weight="bold" />
          <select aria-label={$_("migrate.scopeLabel")} value={scope} onchange={(event) => changeScope(event.currentTarget.value)} disabled={migrating}>
            <option value="all">{scopeAllLabel}</option>
            {#each scopeOptions as option (option.pluginId)}<option value={option.pluginId}>{option.name}</option>{/each}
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

    <div class="mgd-list" role="radiogroup" aria-label={$_("migrate.matchesLabel")} aria-busy={waiting} {@attach fadeWhileClipped}>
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
      {:else if !waiting && sources.length === 0}
        <p class="mgd-empty">{$_("novelMigrate.noSafeTarget")}</p>
      {:else}
        {#each shown as candidate, index (candidate.key)}
          {@const on = picked?.key === candidate.key}
          <div class="mgd-card" class:is-on={on} style:--mg-i={index} data-migration-result={candidate.key} animate:listFlip>
            <button class="mgd-radio" type="button" role="radio" aria-checked={on} aria-label={$_("migrate.useSource", { source: candidate.source.name })} onclick={() => pickedKey = candidate.key} disabled={migrating}>
              <Check size={16} weight="bold" />
            </button>
            <button class="mgd-peek" type="button" onclick={() => openCandidate(candidate)} aria-busy={opening === candidate.key} aria-label={onPeek ? `${$_("migrate.openDetails")}: ${candidate.result.title} · ${candidate.source.name}` : candidate.source.name}>
              <span class="mgd-card-cover">{#if coverOf(candidate)}<img src={coverOf(candidate)} alt="" onerror={markBrokenImage} />{/if}</span>
              <span class="mgd-tx">
                <span class="mgd-src">{@render sourceBadge(candidate.source)}<span class="mgd-src-name">{candidate.source.name}</span></span>
                {#if normalizeTitle(candidate.result.title) !== ownTitle}<span class="mgd-alt">{candidate.result.title}</span>{/if}
                <span class="mgd-meta">{@render chapterLine(candidate)}</span>
              </span>
            </button>
          </div>
        {:else}
          {#if waiting}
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
