<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import { ArrowRight, BookOpen, CaretDown, Check, CircleNotch, MagnifyingGlass } from "phosphor-svelte";
  import { untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { addToast, bumpContentSetupVersion, setActiveNovelDetail, store } from "../../store/state.svelte";
  import type { BookEntry, BookProgress } from "../../lib/books/types";
  import { presentBookWithCoverSrc } from "../../lib/books/presentation";
  import type { InstalledNovelSourceDescriptor, NovelDetailRecord, PersistedNovelLibraryState } from "../../lib/novels/domain";
  import { loadTrustedInstalledNovelSources, readInstalledNovelDetails } from "../../lib/novels/sources";
  import { loadNovelLibraryState } from "../../lib/novels/libraryState";
  import {
    bookToNovelTitleConfidence,
    copyBookToNovelLibrary,
    matchBookProgressToNovelChapter,
    previewBookToNovel,
  } from "../../lib/migration/bookToNovel";
  import { searchNovelSourcesLive, type ScoredNovelResult } from "../../lib/migration/novelSearch";
  import { normalizeTitle } from "../../lib/migration/titleMatcher";
  import { classifyUnclassifiedNovelSources } from "../../lib/novels/automaticClassification";
  import { loadNovelSourceClassificationState, peekNovelSourceClassificationState, type PersistedNovelSourceClassificationState } from "../../lib/novels/sourceClassificationState";
  import { isNovelSourceMigrationSafe } from "../../lib/novels/migrationSafe";
  import NocturneState from "../shared/NocturneState.svelte";
  import { createDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";
  import { beginMigrationPeek, type MigrationPeekHandler } from "./migrationPeek";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { fadeWhileClipped } from "./migrationFade";
  import { glideHeight, listFlip } from "../../lib/motion/motion";
  import "./migrationModal.css";

  interface Props {
    book: BookEntry;
    progress: BookProgress | null;
    coverSrc: string | null;
    onClose: () => void;
    onPeek?: MigrationPeekHandler;
  }

  let { book, progress, coverSrc, onClose, onPeek }: Props = $props();

  // The novel migration dialog (migrate-book.html) with the imported book as the left entry: one
  // field searches every novel source that can take it, and each match says on its own line where
  // reading resumes, and how sure that is. Adding the novel copies; the book stays untouched.

  type Filter = "all" | "same" | "exact";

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

  // Where reading resumes on a match: the same chapter found by its title or number ("exact"),
  // a chapter estimated from how far the book was read ("about"), or the first chapter ("start").
  interface Resume {
    kind: "exact" | "about" | "start";
    chapter: number | null;
  }

  const MIN_SIMILARITY = 0.35;
  const SAME_TITLE = 0.95;
  const DETAIL_LOADS = 3;
  const SINGLE_SOURCE_CAP = 24;
  const RESUME_RANK: Record<Resume["kind"], number> = { exact: 2, about: 1, start: 0 };

  let installedSources = $state.raw<InstalledNovelSourceDescriptor[]>([]);
  let loadingSources = $state(true);
  let sourceLoadError = $state<string | null>(null);
  let classifying = $state(true);
  let sourceClassificationState = $state<PersistedNovelSourceClassificationState>(peekNovelSourceClassificationState({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  }));
  let libraryState = $state.raw<PersistedNovelLibraryState | null>(null);
  let scope = $state("all");
  let groups = $state.raw<SourceGroup[]>([]);
  let query = $state(untrack(() => book.title));
  let searchedQuery = $state<string | null>(null);
  let filter = $state<Filter>("all");
  let pickedKey = $state<string | null>(null);
  let opening = $state<string | null>(null);
  let applying = $state(false);
  let error = $state<string | null>(null);
  let isPeeking = $state(false);
  let overlayEl: HTMLDivElement | undefined = $state();
  let modalEl: HTMLDivElement | undefined = $state();
  let closeButtonEl: HTMLButtonElement | undefined = $state();

  const detailInfo = new SvelteMap<string, DetailInfo>();
  let detailQueue: Candidate[] = [];
  let detailLoads = 0;
  let disposed = false;
  let searchController: AbortController | null = null;

  const scopeInput = $derived({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  });

  const presented = $derived(presentBookWithCoverSrc(book, progress, coverSrc));
  const bookMeta = $derived(presented.sectionCount > 0
    ? `${chaptersLabel(presented.sectionCount)} · ${$_("migrate.readCount", { count: presented.readSectionCount })}`
    : `${presented.sectionCountLabel} · ${presented.readPercentLabel}`);

  // A book is on no source yet, so every source that passed its checks can take it.
  const sources = $derived(installedSources.filter((source) => isNovelSourceMigrationSafe(source.pluginId, sourceClassificationState)));
  const targetIds = $derived(new Set(sources.map((source) => source.pluginId)));
  const scopeOptions = $derived([...sources].sort((a, b) => a.name.localeCompare(b.name)));
  const scopeAllLabel = $derived(sources.length === 1 ? $_("novelMigrate.scopeAllOne") : $_("novelMigrate.scopeAll", { count: sources.length }));
  const scopeLabel = $derived(scope === "all" ? scopeAllLabel : sources.find((source) => source.pluginId === scope)?.name ?? "");
  const ownTitle = $derived(normalizeTitle(book.title));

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

  function resumeFor(detail: NovelDetailRecord): Resume {
    const match = matchBookProgressToNovelChapter(progress, detail.chapters);
    if (!match.chapter) return { kind: "start", chapter: null };
    const ordered = [...detail.chapters].sort((a, b) => a.order - b.order);
    const chapter = match.chapter.chapterNumber ?? ordered.indexOf(match.chapter) + 1;
    return { kind: match.reason === "percent" ? "about" : "exact", chapter };
  }

  // Each loaded match's landing chapter, worked out once per page load.
  const resumes = $derived.by(() => {
    const map = new Map<string, Resume>();
    for (const [key, info] of detailInfo) {
      if (info.status === "done" && info.detail) map.set(key, resumeFor(info.detail));
    }
    return map;
  });

  function isExact(candidate: Candidate): boolean {
    return resumes.get(candidate.key)?.kind === "exact";
  }

  function shownResults(group: SourceGroup): ScoredNovelResult[] {
    return scope === "all"
      ? group.results.slice(0, 1).filter((entry) => entry.similarity >= MIN_SIMILARITY)
      : group.results.slice(0, SINGLE_SOURCE_CAP);
  }

  function candidateOf(source: InstalledNovelSourceDescriptor, entry: ScoredNovelResult): Candidate {
    return { key: `${source.pluginId}::${entry.result.path}`, source, result: entry.result, similarity: entry.similarity };
  }

  // Best first: the same title, then where reading resumes most surely, then the most chapters,
  // then the closest title.
  const candidates = $derived.by(() => {
    const list: Candidate[] = [];
    for (const group of groups) {
      if (!targetIds.has(group.source.pluginId)) continue;
      for (const entry of shownResults(group)) list.push(candidateOf(group.source, entry));
    }
    return list
      .map((candidate) => ({
        candidate,
        same: isSameTitle(candidate),
        resume: RESUME_RANK[resumes.get(candidate.key)?.kind ?? "start"],
        count: chapterCount(candidate) ?? -1,
      }))
      .sort((a, b) => Number(b.same) - Number(a.same) || b.resume - a.resume || b.count - a.count || b.candidate.similarity - a.candidate.similarity)
      .map(({ candidate }) => candidate);
  });
  const sameCount = $derived(candidates.filter(isSameTitle).length);
  const exactCount = $derived(candidates.filter(isExact).length);
  const shown = $derived(
    filter === "same" ? candidates.filter(isSameTitle)
    : filter === "exact" ? candidates.filter(isExact)
    : candidates,
  );
  const picked = $derived((pickedKey ? candidates.find((candidate) => candidate.key === pickedKey) : null) ?? (candidates[0] && isSameTitle(candidates[0]) ? candidates[0] : null));
  const pickedInfo = $derived(picked ? detailInfo.get(picked.key) ?? null : null);
  const pickedPreview = $derived(pickedInfo?.detail && libraryState
    ? previewBookToNovel({ bookTitle: book.title, progress, target: pickedInfo.detail, state: libraryState })
    : null);

  const searchedCount = $derived(groups.filter((group) => group.status !== "searching").length);
  const searching = $derived(loadingSources || groups.some((group) => group.status === "searching"));
  const waiting = $derived(searching || (classifying && sources.length === 0));
  const failedNames = $derived(groups.filter((group) => group.status === "failed").map((group) => group.source.name));

  const footNote = $derived.by((): { text: string; tone: "" | "is-warn" | "is-bad" } => {
    if (error) return { text: error, tone: "is-bad" };
    if (picked && pickedInfo?.status === "failed") return { text: $_("bookToNovel.chaptersRetryNote"), tone: "is-warn" };
    if (picked && bookToNovelTitleConfidence(book.title, picked.result.title) < 0.5) return { text: $_("bookToNovel.lowConfidenceBody"), tone: "is-warn" };
    if (pickedPreview?.keepsExistingProgress) return { text: $_("bookToNovel.keepsProgress"), tone: "" };
    return { text: $_("bookToNovel.bookStays"), tone: "" };
  });

  function chaptersLabel(count: number): string {
    return count === 1 ? $_("preview.chapterCountOne") : $_("detail.chapterCount", { count });
  }

  function resumeLabel(resume: Resume): { text: string; tone: "" | "is-good" | "is-warn" } {
    if (resume.kind === "exact") return { text: $_("bookToNovel.resumesAt", { chapter: resume.chapter ?? 1 }), tone: "is-good" };
    if (resume.kind === "about") return { text: $_("bookToNovel.aboutChapter", { chapter: resume.chapter ?? 1 }), tone: "is-warn" };
    return { text: $_("bookToNovel.cardFromStart"), tone: "" };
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

  function errorText(value: unknown): string {
    return value instanceof Error ? value.message : String(value);
  }

  async function loadSources() {
    loadingSources = true;
    sourceLoadError = null;
    try {
      installedSources = await loadTrustedInstalledNovelSources(scopeInput);
    } catch (loadError) {
      sourceLoadError = errorText(loadError);
    } finally {
      loadingSources = false;
    }
  }

  $effect(() => {
    const scopeValue = scopeInput;
    void loadNovelSourceClassificationState(scopeValue).then((state) => {
      sourceClassificationState = state;
    });
    // The library tells whether the novel is already there and further along.
    void loadNovelLibraryState(scopeValue).then((state) => { libraryState = state; }).catch(() => {});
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
    if (e.key === "Escape" && !applying) onClose();
    if (e.key !== "Enter" || e.defaultPrevented || e.isComposing || applying || !picked) return;
    // Enter adds the novel unless a field or a button of its own takes it.
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("input, select, textarea, a, .mgd-btn, .mgd-peek, .mgd-ent, .mgd-filter")) return;
    if (target && target !== document.body && !modalEl?.contains(target)) return;
    e.preventDefault();
    void apply();
  }

  $effect(() => {
    const peeking = isPeeking;
    const overlay = overlayEl;
    const dialog = modalEl;
    if (peeking || !overlay || !dialog) return;
    // The dialog holds the first focus: Enter adds the novel, as its hint says.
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

  // A match's page, loaded once: its chapters say where reading resumes, and it is the record
  // the novel is added from.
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
      if (!disposed) detailInfo.set(candidate.key, { status: "failed", detail: null, error: errorText(detailError) });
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
      title: book.title,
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

  // The match's page names this move and the extension it was found on in its crumb.
  async function openCandidate(candidate: Candidate) {
    if (!onPeek) { pickedKey = candidate.key; return; }
    if (opening) return;
    opening = candidate.key;
    try {
      const novel = await loadDetail(candidate);
      const trail = {
        migration: translate("bookToNovel_peekTrail", { title: book.title }),
        source: candidate.source.name,
        sourceIconSrc: sourceIcon(candidate.source) || null,
      };
      beginMigrationPeek(onPeek, { kind: "novel", novel, trail }, (peeking) => { isPeeking = peeking; }, () => modalEl?.focus({ preventScroll: true }));
    } catch (detailError) {
      error = errorText(detailError);
    } finally {
      opening = null;
    }
  }

  async function apply() {
    const candidate = picked;
    if (!candidate || applying) return;
    applying = true;
    error = null;
    try {
      const target = await loadDetail(candidate);
      await copyBookToNovelLibrary({ scopeInput, progress, target });
      bumpContentSetupVersion();
      addToast({
        kind: "success",
        title: translate("bookToNovel_done"),
        body: target.title,
        duration: 7000,
        action: {
          label: translate("bookToNovel_open"),
          run: () => setActiveNovelDetail({ novel: target, inLibrary: true }),
        },
      });
      onClose();
    } catch (applyError) {
      error = errorText(applyError);
      applying = false;
    }
  }
</script>

{#snippet sourceBadge(source: InstalledNovelSourceDescriptor | null | undefined)}
  {#if sourceIcon(source)}
    <img class="mgd-badge" src={sourceIcon(source)} alt="" onerror={(event) => applyServiceIconFallback(event, "extension")} />
  {/if}
{/snippet}

{#snippet resumeNote(candidate: Candidate)}
  {@const resume = resumes.get(candidate.key)}
  {#if resume}
    {@const label = resumeLabel(resume)}
    {#if label.tone}<em class="mgd-em {label.tone}">{label.text}</em>{:else}{label.text}{/if}
  {/if}
{/snippet}

{#snippet countLine(candidate: Candidate)}
  {@const info = detailInfo.get(candidate.key)}
  {#if info?.status === "done" && info.detail}
    {chaptersLabel(countOf(info.detail))}
  {:else if info?.status === "failed"}
    <em class="mgd-em is-warn">{$_("migrate.chaptersUnavailableShort")}</em>
  {:else}
    {$_("migrate.countingChapters")}
  {/if}
{/snippet}

<div bind:this={overlayEl} class="mg-overlay" class:is-peeking={isPeeking} aria-hidden={isPeeking} inert={isPeeking} onclick={(e) => { if (e.target === e.currentTarget && !applying) onClose(); }}>
  <div
    bind:this={modalEl}
    class="mg-modal mg-modal--novel mgd"
    role="dialog"
    aria-modal="true"
    aria-labelledby="book-to-novel-title"
    tabindex="-1"
    data-book-to-novel
    use:glideHeight
  >
    <h2 id="book-to-novel-title" class="mgd-title" title={book.title}>{$_("bookToNovel.dialogTitle", { title: book.title })}</h2>

    <div class="mgd-pair">
      <div class="mgd-ent">
        <span class="mgd-ent-cover">{#if coverSrc}<img src={coverSrc} alt="" onerror={markBrokenImage} />{/if}</span>
        <span class="mgd-ent-copy">
          <span class="mgd-ent-title">{book.title}</span>
          <span class="mgd-ent-src"><BookOpen size={15} />{presented.subtypeLabel}</span>
          <span class="mgd-ent-meta">{bookMeta}</span>
        </span>
      </div>
      <span class="mgd-go" aria-hidden="true"><ArrowRight size={14} weight="bold" /></span>
      {#if picked}
        <button class="mgd-ent mgd-ent--to" type="button" onclick={() => openCandidate(picked!)} aria-label={onPeek ? `${$_("migrate.openDetails")}: ${picked.result.title}` : picked.result.title} data-migration-picked={picked.key}>
          <span class="mgd-ent-cover">{#if coverOf(picked)}<img src={coverOf(picked)} alt="" onerror={markBrokenImage} />{/if}</span>
          <span class="mgd-ent-copy">
            <span class="mgd-ent-title">{picked.result.title}</span>
            <span class="mgd-ent-src">{@render sourceBadge(picked.source)}{picked.source.name}</span>
            <span class="mgd-ent-meta" data-book-to-novel-landing>{@render countLine(picked)}{#if resumes.has(picked.key)}{" · "}{@render resumeNote(picked)}{/if}</span>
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
        <input bind:value={query} type="search" aria-label={$_("migrate.searchTitle")} placeholder={$_("migrate.searchTitle")} disabled={applying} />
      </label>
      {#if sources.length > 0}
        <span class="mgd-scope">
          <span class="mgd-scope-label">{scopeLabel}</span>
          <CaretDown size={12} weight="bold" />
          <select aria-label={$_("migrate.scopeLabel")} value={scope} onchange={(event) => changeScope(event.currentTarget.value)} disabled={applying}>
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
        <button class="mgd-filter" type="button" aria-pressed={filter === "exact"} onclick={() => filter = "exact"}>{$_("bookToNovel.filterExact")}<b>{exactCount}</b></button>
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
            eyebrow={$_("bookToNovel.eyebrow")}
            title={$_("ui_searchFailed")}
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
            <button class="mgd-radio" type="button" role="radio" aria-checked={on} aria-label={$_("migrate.useSource", { source: candidate.source.name })} onclick={() => pickedKey = candidate.key} disabled={applying}>
              <Check size={16} weight="bold" />
            </button>
            <button class="mgd-peek" type="button" onclick={() => openCandidate(candidate)} aria-busy={opening === candidate.key} aria-label={onPeek ? `${$_("migrate.openDetails")}: ${candidate.result.title} · ${candidate.source.name}` : candidate.source.name}>
              <span class="mgd-card-cover">{#if coverOf(candidate)}<img src={coverOf(candidate)} alt="" onerror={markBrokenImage} />{/if}</span>
              <span class="mgd-tx">
                <span class="mgd-src">{@render sourceBadge(candidate.source)}<span class="mgd-src-name">{candidate.source.name}</span></span>
                {#if normalizeTitle(candidate.result.title) !== ownTitle}<span class="mgd-alt">{candidate.result.title}</span>{/if}
                <span class="mgd-meta">{@render countLine(candidate)}</span>
                <span class="mgd-meta" data-book-to-novel-resume>{#if resumes.has(candidate.key)}{@render resumeNote(candidate)}{:else}&nbsp;{/if}</span>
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
      <button bind:this={closeButtonEl} class="mgd-btn" type="button" onclick={onClose} disabled={applying} aria-keyshortcuts="Escape">{$_("ui_cancel")}<span class="mgd-key" aria-hidden="true">Esc</span></button>
      <button class="mgd-btn mgd-btn--primary" type="button" onclick={() => apply()} disabled={applying || !picked} aria-keyshortcuts="Enter" data-book-to-novel-apply>
        {#if applying}
          <CircleNotch size={15} weight="bold" class="anim-spin" /> {$_("bookToNovel.adding")}
        {:else}
          {$_("bookToNovel.apply")}<span class="mgd-key" aria-hidden="true">Enter</span>
        {/if}
      </button>
    </footer>
  </div>
</div>
