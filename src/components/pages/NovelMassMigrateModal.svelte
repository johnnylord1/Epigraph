<script lang="ts">
  import { untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { ArrowLeft, ArrowRight, ArrowsClockwise, ArrowsLeftRight, BookOpen, Check, CircleNotch, DotsThreeVertical, MagnifyingGlass, X } from "phosphor-svelte";
  import { _, translate } from "../../lib/i18n/runtime";
  import { readableErrorText } from "../../lib/i18n/networkErrorText";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { setMigrationPresence } from "../../lib/discord";
  import { addToast, bumpContentSetupVersion, store } from "../../store/state.svelte";
  import type { ManagedExtension } from "../../lib/managedExtensions";
  import type { InstalledNovelSourceDescriptor, NovelDetailRecord, NovelSourceSearchResult, PersistedNovelLibraryEntry } from "../../lib/novels/domain";
  import { loadTrustedInstalledNovelSources, readInstalledNovelDetails, searchInstalledNovelSource } from "../../lib/novels/sources";
  import { getNovelLibraryChapters, loadNovelLibraryState } from "../../lib/novels/libraryState";
  import {
    applyMassNovelMigrationWithJournal,
    previewMassNovelMigration,
    undoNovelMigration,
    type MassNovelMigrationPreview,
    type MassNovelMigrationPreviewItem,
  } from "../../lib/migration/novels";
  import { bestTitleScore } from "../../lib/migration/titleMatcher";
  import { classifyUnclassifiedNovelSources } from "../../lib/novels/automaticClassification";
  import { loadNovelSourceClassificationState, peekNovelSourceClassificationState, type PersistedNovelSourceClassificationState } from "../../lib/novels/sourceClassificationState";
  import { isNovelSourceMigrationSafe } from "../../lib/novels/migrationSafe";
  import { createDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";
  import { beginMigrationPeek, type MigrationPeekHandler } from "./migrationPeek";
  import { createStoreMigrationIdentityBridge } from "../../lib/migration/storeIdentity.svelte";
  import NocturneState from "../shared/NocturneState.svelte";
  import MigrationSourcePicker from "./MigrationSourcePicker.svelte";
  import MigrationManualSearch from "./MigrationManualSearch.svelte";
  import { enterOnMount, glideHeight, listFlip, popIn, popOut } from "../../lib/motion/motion";
  import { floatMenu } from "./migrationMenu";
  import { fadeWhileClipped } from "./migrationFade";
  import { portalToBody } from "../../lib/ui/portalToBody";
  import "./migrationModal.css";

  interface Props {
    extension: ManagedExtension;
    onClose: () => void;
    onCompleted?: () => void;
    onPeek?: MigrationPeekHandler;
  }

  let { extension, onClose, onCompleted = () => {}, onPeek }: Props = $props();

  // The comics mass migration (migrate-results.html) for novels, as migrate-results-novels.html has
  // it: every novel in the library from this extension's source, a row each, old entry > the match
  // on the source picked to move to. A move keeps progress, bookmarks and tracking. Novels have no
  // "Keep both": a novel migration always moves the entry.

  type Step = "target" | "review";
  type RuntimeStatus = "excluded" | "migrating" | "migrated" | "failed";
  type ReviewFilter = "all" | "matched" | "review" | "missing";
  type NovelMatch = NonNullable<MassNovelMigrationPreviewItem["match"]>;

  interface OriginNovel {
    entry: PersistedNovelLibraryEntry;
    total: number;
    read: number;
  }

  // Searches run a few novels at a time, so rows fill in as each ends.
  const SEARCHES = 3;
  const dialogTitleId = "novel-mass-migration-title";
  const dialogDescriptionId = "novel-mass-migration-description";

  let step = $state<Step>("target");
  let sourcesReady = $state(false);
  let libraryReady = $state(false);
  let loadError = $state<string | null>(null);
  let installedSources = $state.raw<InstalledNovelSourceDescriptor[]>([]);
  let classifying = $state(true);
  let sourceClassificationState = $state<PersistedNovelSourceClassificationState>(peekNovelSourceClassificationState({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  }));
  let originNovels = $state.raw<OriginNovel[]>([]);
  let targetId = $state<string | null>(null);
  let filter = $state<ReviewFilter>("all");
  let applying = $state(false);
  let error = $state<string | null>(null);
  let activeActionsMenuId = $state<string | null>(null);
  // The row searched by hand, and that search's field, results and the result being opened.
  let manualItemId = $state<string | null>(null);
  let manualText = $state("");
  let manualSearching = $state(false);
  let manualResults = $state.raw<NovelSourceSearchResult[]>([]);
  let manualPending = $state<string | null>(null);
  // The result picked in the open manual search; "Use match" reads its page before it becomes the match.
  let manualPickedId = $state<string | null>(null);
  let manualError = $state<string | null>(null);
  let isPeeking = $state(false);
  let overlayEl: HTMLDivElement | undefined = $state();
  let modalEl: HTMLDivElement | undefined = $state();
  let closeButtonEl: HTMLButtonElement | undefined = $state();
  let pointerStartedOnOverlay = false;
  let disposed = false;
  // Bumped on every new search round, so a round that was replaced drops what it finds.
  let runId = 0;

  // Each novel's match as its search ends; a novel still being searched has none yet.
  const results = new SvelteMap<string, MassNovelMigrationPreviewItem>();
  const runtimeStatuses = new SvelteMap<string, RuntimeStatus>();
  const runtimeErrors = new SvelteMap<string, string>();

  const scopeInput = $derived({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  });
  const origin = $derived(extension.novelPluginId ?? "");
  const originSource = $derived(installedSources.find((source) => source.pluginId === origin) ?? null);
  const originName = $derived(originSource?.name ?? extension.name);
  // Every installed source that passed its checks, except the one the novels are on now.
  const targetSources = $derived(installedSources
    .filter((source) => source.pluginId !== origin && isNovelSourceMigrationSafe(source.pluginId, sourceClassificationState))
    .sort((a, b) => a.name.localeCompare(b.name)));
  const targetOptions = $derived(targetSources.map((source) => ({ id: source.pluginId, name: source.name, iconSrc: sourceIcon(source) || null })));
  const targetSource = $derived(installedSources.find((source) => source.pluginId === targetId) ?? null);
  const targetName = $derived(targetSource?.name ?? "");

  const loading = $derived(!sourcesReady || !libraryReady);
  const reviewItems = $derived(step === "review"
    ? originNovels.map((novel) => ({ novel, item: results.get(novel.entry.id) ?? null }))
    : []);
  const searching = $derived(reviewItems.some(({ item }) => item === null));
  const searchedCount = $derived(reviewItems.filter(({ item }) => item !== null).length);
  const filterCounts = $derived.by(() => {
    const counts: Record<ReviewFilter, number> = { all: reviewItems.length, matched: 0, review: 0, missing: 0 };
    for (const { item } of reviewItems) {
      const key = filterOf(item);
      if (key) counts[key] += 1;
    }
    return counts;
  });
  const reviewFilters = $derived<Array<{ id: ReviewFilter; label: string }>>([
    { id: "all", label: $_("migrate.filterAll") },
    { id: "matched", label: $_("massMigration.filterMatched") },
    { id: "review", label: $_("massMigration.filterReview") },
    { id: "missing", label: $_("massMigration.filterNotFound") },
  ]);
  const visibleReviewItems = $derived(filter === "all" ? reviewItems : reviewItems.filter(({ item }) => filterOf(item) === filter));
  // Every novel with a match goes, the ones to review included; "Don't migrate" takes one out.
  const selectedItems = $derived(reviewItems.flatMap(({ item }) => (item && canSelect(item) ? [item] : [])));
  const canMigrate = $derived(step === "review" && !manualItemId && !searching && !applying && selectedItems.length > 0);
  const manualItem = $derived(manualItemId === null ? null : results.get(manualItemId) ?? null);
  const manualNovel = $derived(manualItemId === null ? null : originNovels.find((novel) => novel.entry.id === manualItemId) ?? null);

  // The title names the move once the novels are known: "Migrate 7 novels from Royal Road".
  const dialogTitle = $derived.by(() => {
    const count = originNovels.length;
    if (loading || count === 0) return $_("novelMassMigration.dialogTitleBare", { source: originName });
    return count === 1
      ? $_("novelMassMigration.dialogTitleOne", { source: originName })
      : $_("novelMassMigration.dialogTitle", { count, source: originName });
  });
  // The footer's note: what went wrong, or what comes along.
  const footNote = $derived.by<{ text: string; tone: "" | "is-bad" }>(() => {
    if (manualItemId !== null) return { text: "", tone: "" };
    if (error && step === "review") return { text: readableErrorText(error), tone: "is-bad" };
    if (step === "review") return { text: $_("novelMigrate.carryNote"), tone: "" };
    return { text: "", tone: "" };
  });
  // Each body view gets its own entrance, so switching steps reads as a page turn rather than a swap.
  // The source step shows from the start: its list waits as a skeleton while the novels load.
  const bodyView = $derived.by(() => {
    if (loadError && !loading) return "error";
    if (step === "target") return "target";
    return manualItem ? "manual" : "review";
  });

  function filterOf(item: MassNovelMigrationPreviewItem | null): ReviewFilter | null {
    if (!item) return null;
    if (item.status === "ready") return "matched";
    if (item.status === "needs-review") return "review";
    return "missing";
  }

  function canSelect(item: MassNovelMigrationPreviewItem): boolean {
    const runtime = runtimeStatuses.get(item.currentNovelId);
    return Boolean(item.match)
      && item.status !== "blocked"
      && runtime !== "migrated"
      && runtime !== "migrating"
      && runtime !== "excluded";
  }

  function isFromOrigin(entry: PersistedNovelLibraryEntry): boolean {
    return Boolean(origin) && (entry.source?.pluginId === origin || entry.source?.sourceId === origin);
  }

  function countOf(detail: NovelDetailRecord): number {
    return detail.chapters.length || detail.chapterCount || 0;
  }

  function chaptersLabel(count: number): string {
    return count === 1 ? translate("preview.chapterCountOne") : translate("detail.chapterCount", { count });
  }

  // The novel as it is now: "248 chapters · read 242".
  function currentMeta(novel: OriginNovel): string {
    if (!novel.total) return "";
    return `${chaptersLabel(novel.total)} · ${translate("migrate.readCount", { count: novel.read })}`;
  }

  // What the match's line says after its chapters: how its move went, or how it compares.
  function matchNote(item: MassNovelMigrationPreviewItem, novel: OriginNovel): { text: string; tone: "" | "is-good" | "is-warn" | "is-bad"; busy?: boolean } {
    const runtime = runtimeStatuses.get(item.currentNovelId);
    if (runtime === "migrating") return { text: translate("massMigration.rowMigrating"), tone: "", busy: true };
    if (runtime === "migrated") return { text: translate("massMigration.rowMigrated"), tone: "is-good" };
    if (runtime === "failed") return { text: translate("massMigration.rowFailed"), tone: "is-bad" };
    if (runtime === "excluded") return { text: translate("massMigration.rowExcluded"), tone: "" };
    if (item.status === "needs-review") return { text: translate("massMigration.otherTitle"), tone: "is-warn" };
    const diff = item.match ? countOf(item.match.detail) - novel.total : 0;
    if (diff > 0) return { text: translate("migrate.diffMore", { count: diff }), tone: "is-good" };
    if (diff < 0) return { text: translate("migrate.diffFewer", { count: -diff }), tone: "is-warn" };
    return { text: translate("migrate.diffSame"), tone: "" };
  }

  function missingLabel(item: MassNovelMigrationPreviewItem): string {
    return item.reasonCode === "no_match_found"
      ? translate("massMigration.notOn", { name: targetName })
      : translate("massMigration.couldNotSearchOn", { name: targetName });
  }

  function issueReasonLabel(item: MassNovelMigrationPreviewItem): string {
    if (item.status !== "blocked") return "";
    if (item.reasonCode === "no_match_found") return translate("massMigration.noMatchingTitle");
    return item.reasonCode || translate("massMigration.itemSearchFailed");
  }

  function sourceIcon(source: InstalledNovelSourceDescriptor | null | undefined): string {
    return source?.iconUrl ? resolveServiceIconUrl(source.iconUrl, { kind: "extension" }) : "";
  }

  function markBrokenImage(event: Event) {
    (event.currentTarget as HTMLImageElement).dataset.broken = "true";
  }

  function messageOf(value: unknown): string {
    return value instanceof Error ? value.message : String(value);
  }

  async function loadSources() {
    try {
      installedSources = await loadTrustedInstalledNovelSources(scopeInput);
    } catch (sourceError) {
      if (!sourcesReady) loadError = messageOf(sourceError);
    } finally {
      sourcesReady = true;
    }
  }

  async function loadLibrary() {
    try {
      const state = await loadNovelLibraryState(scopeInput);
      originNovels = state.entries
        .filter(isFromOrigin)
        .map((entry) => {
          const chapters = getNovelLibraryChapters(state, entry.id);
          return { entry, total: chapters.length || entry.chapterCount || 0, read: chapters.filter((chapter) => !chapter.unread).length };
        })
        .sort((a, b) => a.entry.title.localeCompare(b.entry.title));
    } catch (libraryError) {
      loadError = messageOf(libraryError);
    } finally {
      libraryReady = true;
    }
  }

  function loadInitialState() {
    loadError = null;
    sourcesReady = false;
    libraryReady = false;
    void loadSources();
    void loadLibrary();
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

  // Sources whose check passes later join the list of places to move to.
  $effect(() => {
    sourceClassificationState.updatedAtMs;
    untrack(() => { if (sourcesReady && !loadError) void loadSources(); });
  });

  $effect(() => {
    untrack(loadInitialState);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      disposed = true;
    };
  });

  $effect(() => {
    const peeking = isPeeking;
    const overlay = overlayEl;
    const dialog = modalEl;
    if (peeking || !overlay || !dialog) return;
    return createDialogFocusBoundary({ dialog, isolationRoot: overlay, focusDialog: true });
  });

  function onKey(event: KeyboardEvent) {
    if (isPeeking) return;
    if (event.key === "Escape" && activeActionsMenuId !== null) {
      activeActionsMenuId = null;
      return;
    }
    if (event.key === "Escape" && manualItemId !== null) {
      closeManualSearch();
      return;
    }
    if (event.key === "Escape" && !applying) onClose();
    if (event.key === "Enter" && manualItemId !== null) {
      if (event.defaultPrevented || event.isComposing || !manualPickedId || manualPending) return;
      // Enter uses the picked result unless the field or another result takes it.
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, select, textarea, a")) return;
      if (target?.closest("button") && !target.closest("[role='radio'][aria-checked='true']")) return;
      if (target && target !== document.body && !modalEl?.contains(target)) return;
      event.preventDefault();
      void useManualPick();
      return;
    }
    if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || !canMigrate) return;
    // Enter migrates unless a field, a button or the row menu takes it.
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, select, textarea, a, button, [role='menu']")) return;
    if (target && target !== document.body && !modalEl?.contains(target)) return;
    event.preventDefault();
    void applySelected();
  }

  function handleOverlayPointerDown(event: PointerEvent) {
    pointerStartedOnOverlay = event.target === event.currentTarget;
  }

  function handleOverlayClick(event: MouseEvent) {
    if (pointerStartedOnOverlay && event.target === event.currentTarget && !applying) {
      onClose();
    }
    pointerStartedOnOverlay = false;
  }

  function stopModalPointerEvent(event: Event) {
    event.stopPropagation();
  }

  function blockedItem(novel: OriginNovel, reasonCode: string): MassNovelMigrationPreviewItem {
    return {
      currentNovelId: novel.entry.id,
      currentTitle: novel.entry.title,
      currentSourceId: origin,
      status: "blocked",
      reasonCode,
      match: null,
      preview: null,
    };
  }

  async function searchOne(novel: OriginNovel, sourceTo: string): Promise<MassNovelMigrationPreviewItem> {
    try {
      const preview = await previewMassNovelMigration({ scopeInput, sourceFrom: origin, sourceTo, novelIds: [novel.entry.id] });
      return preview.items[0] ?? blockedItem(novel, "runtime_gap");
    } catch (searchError) {
      return blockedItem(novel, messageOf(searchError));
    }
  }

  // Searches the target for each novel, a few at a time; a row shows its match as soon as it lands.
  async function searchNovels(novels: OriginNovel[], sourceTo: string) {
    const run = runId;
    const queue = [...novels];
    const worker = async () => {
      while (queue.length > 0) {
        const novel = queue.shift()!;
        const item = await searchOne(novel, sourceTo);
        if (disposed || run !== runId) return;
        results.set(novel.entry.id, item);
      }
    };
    await Promise.all(Array.from({ length: Math.min(SEARCHES, queue.length) }, worker));
  }

  function chooseTarget(id: string) {
    if (!targetSources.some((source) => source.pluginId === id)) return;
    runId += 1;
    targetId = id;
    filter = "all";
    error = null;
    results.clear();
    runtimeStatuses.clear();
    runtimeErrors.clear();
    step = "review";
    // The picked row leaves with the picker, so the dialog takes the focus back: Enter and Tab stay in it.
    modalEl?.focus({ preventScroll: true });
    void searchNovels(originNovels, id);
  }

  function excludeItem(item: MassNovelMigrationPreviewItem) {
    runtimeStatuses.set(item.currentNovelId, "excluded");
    activeActionsMenuId = null;
  }

  // "Migrate after all" puts a novel taken out back in the move.
  function includeItem(item: MassNovelMigrationPreviewItem) {
    runtimeStatuses.delete(item.currentNovelId);
    activeActionsMenuId = null;
  }

  async function retryItem(item: MassNovelMigrationPreviewItem) {
    const novel = originNovels.find((candidate) => candidate.entry.id === item.currentNovelId);
    if (!novel || !targetId) return;
    activeActionsMenuId = null;
    runtimeStatuses.delete(item.currentNovelId);
    runtimeErrors.delete(item.currentNovelId);
    results.delete(item.currentNovelId);
    const run = runId;
    const replacement = await searchOne(novel, targetId);
    if (!disposed && run === runId) results.set(item.currentNovelId, replacement);
  }

  function toggleActionsMenu(item: MassNovelMigrationPreviewItem) {
    activeActionsMenuId = activeActionsMenuId === item.currentNovelId ? null : item.currentNovelId;
  }

  function openManualSearch(item: MassNovelMigrationPreviewItem) {
    activeActionsMenuId = null;
    manualItemId = item.currentNovelId;
    manualText = item.currentTitle;
    manualResults = [];
    manualError = null;
    manualPickedId = null;
    void searchManual();
  }

  function closeManualSearch() {
    manualItemId = null;
    manualPending = null;
    manualPickedId = null;
  }

  function useManualPick() {
    const result = manualResults.find((candidate) => candidate.path === manualPickedId);
    if (result) return chooseManualMatch(result);
  }

  async function searchManual() {
    const sourceTo = targetId;
    const forId = manualItemId;
    const query = manualText.trim();
    if (!sourceTo || !forId || !query) return;
    manualSearching = true;
    manualError = null;
    try {
      const found = await searchInstalledNovelSource(scopeInput, sourceTo, query);
      if (manualItemId === forId) manualResults = found;
    } catch (searchError) {
      if (manualItemId === forId) manualError = messageOf(searchError);
    } finally {
      if (manualItemId === forId) manualSearching = false;
    }
  }

  // A result picked by hand becomes the row's match, ready to migrate.
  async function chooseManualMatch(result: NovelSourceSearchResult) {
    const item = manualItem;
    const sourceTo = targetId;
    if (!item || !sourceTo || manualPending) return;
    manualPending = result.path;
    manualError = null;
    try {
      const detail = await readInstalledNovelDetails(scopeInput, sourceTo, result.path, {
        title: result.title,
        coverUrl: result.coverUrl,
      });
      if (manualItemId !== item.currentNovelId) return;
      results.set(item.currentNovelId, {
        ...item,
        status: "ready",
        reasonCode: "manual_match",
        match: { detail, similarity: bestTitleScore(item.currentTitle, detail.title) },
        preview: null,
      });
      runtimeStatuses.delete(item.currentNovelId);
      runtimeErrors.delete(item.currentNovelId);
      closeManualSearch();
    } catch (detailError) {
      if (manualItemId === item.currentNovelId) manualError = messageOf(detailError);
    } finally {
      manualPending = null;
    }
  }

  async function applySelected(explicitIds?: string[]) {
    const target = targetSource;
    if (!target || applying || searching) return;
    const chosen = selectedItems.filter((item) => !explicitIds || explicitIds.includes(item.currentNovelId));
    if (chosen.length === 0) return;
    const ids = chosen.map((item) => item.currentNovelId);
    applying = true;
    error = null;
    activeActionsMenuId = null;
    void setMigrationPresence(true, store.settings, "library");
    for (const id of ids) {
      runtimeStatuses.set(id, "migrating");
      runtimeErrors.delete(id);
    }
    try {
      const identityBridge = createStoreMigrationIdentityBridge(
        store.runtimeResolvedLocalProfileId ?? store.settings.defaultLocalProfileId,
      );
      // The migration moves the matches marked ready; a match kept after review goes the same way.
      const preview: MassNovelMigrationPreview = {
        sourceFrom: origin,
        sourceTo: target.pluginId,
        items: chosen.map((item) => ({ ...item, status: "ready" as const })),
        readyCount: chosen.length,
        needsReviewCount: 0,
        blockedCount: 0,
      };
      const result = await applyMassNovelMigrationWithJournal({ scopeInput, preview, selectedNovelIds: ids, identityBridge });
      for (const id of ids) runtimeStatuses.set(id, "migrated");
      bumpContentSetupVersion();
      addToast({
        kind: "success",
        title: translate("massMigration.toastMigrationComplete"),
        body: translate("novelMigrate.movedMany", { count: result.migratedCount, source: target.name }),
        duration: 30000,
        undo: Boolean(result.journalEntryId),
        action: result.journalEntryId ? {
          label: translate("ui_undo"),
          run: () => {
            void undoNovelMigration({ scopeInput, journalEntryId: result.journalEntryId, identityBridge }).then(() => {
              bumpContentSetupVersion();
              addToast({
                kind: "info",
                title: translate("ui_massMigrationUndone"),
                body: translate("massMigration.toastUndoBody", { count: result.migratedCount }),
              });
              onCompleted();
            }).catch((undoError) => {
              addToast({
                kind: "error",
                title: translate("ui_couldNotUndoMassMigration"),
                body: messageOf(undoError),
              });
            });
          },
        } : undefined,
      });
      if (!explicitIds || selectedItems.length === 0) onCompleted();
    } catch (migrationError) {
      const message = messageOf(migrationError);
      error = message;
      for (const id of ids) {
        runtimeStatuses.set(id, "failed");
        runtimeErrors.set(id, message);
      }
    } finally {
      void setMigrationPresence(false, store.settings, "library");
      applying = false;
    }
  }

  // The match's page names this migration and the target source in its crumb.
  function peekCandidate(novel: NovelDetailRecord) {
    activeActionsMenuId = null;
    const count = originNovels.length;
    const trail = {
      migration: count === 1 ? translate("novelMassMigration_peekTrailOne") : translate("novelMassMigration_peekTrail", { count }),
      source: targetName,
      sourceIconSrc: sourceIcon(targetSource) || null,
    };
    beginMigrationPeek(onPeek, { kind: "novel", novel, trail }, (peeking) => { isPeeking = peeking; }, () => modalEl?.focus({ preventScroll: true }));
  }

  // The open row menu answers its letters: O opens the match's page, S searches by hand.
  function rowMenuKey(event: KeyboardEvent, item: MassNovelMigrationPreviewItem) {
    if (activeActionsMenuId !== item.currentNovelId) return;
    if (event.key === "Escape") {
      // Escape closes the menu first; the dialog only closes on the next one.
      event.stopPropagation();
      activeActionsMenuId = null;
      (event.currentTarget as HTMLElement).querySelector<HTMLElement>(".mg-icon-btn")?.focus();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "o" && onPeek && item.match) {
      event.preventDefault();
      peekCandidate(item.match.detail);
    } else if (key === "s") {
      event.preventDefault();
      openManualSearch(item);
    }
  }
</script>

{#snippet sourceBadge(source: InstalledNovelSourceDescriptor | null | undefined)}
  {#if sourceIcon(source)}
    <img class="mgd-badge" src={sourceIcon(source)} alt="" onerror={(event) => applyServiceIconFallback(event, "extension")} />
  {/if}
{/snippet}

{#snippet matchCopy(item: MassNovelMigrationPreviewItem, match: NovelMatch, novel: OriginNovel)}
  {@const note = matchNote(item, novel)}
  {@const count = countOf(match.detail)}
  <span class="mgd-ent-cover">{#if match.detail.coverUrl}<img src={match.detail.coverUrl} alt="" onerror={markBrokenImage} />{/if}</span>
  <span class="mgd-ent-copy">
    <span class="mgd-ent-title" title={match.detail.title}>{match.detail.title}</span>
    <span class="mgd-ent-src">{@render sourceBadge(targetSource)}{targetName}</span>
    <span class="mgd-ent-meta">{#if count > 0}{chaptersLabel(count)}{" · "}{/if}{#if note.busy}<CircleNotch size={12} weight="bold" class="anim-spin mgm-spin" />{/if}{#if note.tone}<em class="mgd-em {note.tone}">{note.text}</em>{:else}{note.text}{/if}</span>
  </span>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mg-anchor">
<div bind:this={overlayEl} {@attach portalToBody} class="mg-overlay" class:is-peeking={isPeeking} aria-hidden={isPeeking} inert={isPeeking} onpointerdown={handleOverlayPointerDown} onclick={handleOverlayClick}>
  <div
    bind:this={modalEl}
    class={["mg-modal mgd mgm mgm--fit-pick", step === "target" && "is-picking"]}
    role="dialog"
    aria-modal="true"
    aria-labelledby={dialogTitleId}
    aria-describedby={dialogDescriptionId}
    tabindex="-1"
    onpointerdown={stopModalPointerEvent}
    onclick={stopModalPointerEvent}
    data-novel-mass-migration
    use:glideHeight
  >
    <h2 class="mgd-title" id={dialogTitleId} title={dialogTitle}>{dialogTitle}</h2>
    <span id={dialogDescriptionId} class="mg-sr-only">{$_("novelMassMigration.description")}</span>

    <div class="mgm-body">
      {#key bodyView}<div class="mgm-step" use:enterOnMount={{ y: 10, blur: 4, duration: 560 }}>
      {#if bodyView === "error"}
        <NocturneState
          layout="compact"
          tone="danger"
          icon="warning"
          eyebrow={$_("massMigration.title")}
          title={$_("ui_massMigrationFailed")}
          body={loadError ?? ""}
          actions={[{ label: $_("massMigration.retry"), kind: "primary", icon: "retry", onClick: loadInitialState }]}
        />
      {:else if bodyView === "target"}
        {#if !loading && originNovels.length === 0}
          <p class="mgd-empty">{$_("novelMassMigration.noNovels", { source: originName })}</p>
        {:else}
          <p class="mgm-lede">{$_("massMigration.targetLede")}</p>
          <div class="mgm-pick">
            <MigrationSourcePicker
              sources={targetOptions}
              loading={loading || (classifying && targetOptions.length === 0)}
              emptyLabel={$_("novelMigrate.noSafeTarget")}
              onPick={chooseTarget}
            />
          </div>
        {/if}
      {:else if bodyView === "manual"}
        <MigrationManualSearch
          work={{
            title: manualNovel?.entry.title ?? manualItem?.currentTitle ?? "",
            coverSrc: manualNovel?.entry.coverUrl ?? null,
            sourceName: originName,
            sourceIconSrc: sourceIcon(originSource) || null,
            meta: manualNovel ? currentMeta(manualNovel) : "",
          }}
          {targetName}
          targetIconSrc={sourceIcon(targetSource) || null}
          iconFallback="extension"
          bind:query={manualText}
          bind:pickedId={manualPickedId}
          searching={manualSearching}
          results={manualResults.map((result) => ({ id: result.path, title: result.title, coverSrc: result.coverUrl }))}
          pendingId={manualPending}
          error={manualError}
          onSearch={() => void searchManual()}
        />
      {:else}
        <div class="mgd-top">
          <div class="mgd-filters" role="group" aria-label={$_("migrate.filtersLabel")}>
            {#each reviewFilters as option (option.id)}
              <button class="mgd-filter" type="button" aria-pressed={filter === option.id} onclick={() => filter = option.id}>{option.label}<b>{filterCounts[option.id]}</b></button>
            {/each}
          </div>
          {#if reviewItems.length > 0}
            <span class="mgd-prog" aria-live="polite">
              <span class="mgd-line"><i style:width="{Math.round((searchedCount / reviewItems.length) * 100)}%"></i></span>
              {$_("massMigration.progress", { done: searchedCount, total: reviewItems.length })}
            </span>
          {/if}
        </div>

        {#if visibleReviewItems.length === 0}
          <p class="mgd-empty">{$_("massMigration.noQueueMatches")}</p>
        {:else}
          <!-- A row per novel: where it is now, an arrow, and the match it moves to. -->
          <div class="mgm-rows" aria-busy={searching} {@attach fadeWhileClipped}>
            {#each visibleReviewItems as entry, i (entry.novel.entry.id)}
              {@const novel = entry.novel}
              {@const item = entry.item}
              {@const runtime = runtimeStatuses.get(novel.entry.id)}
              {@const match = item?.match ?? null}
              {@const menuOpen = activeActionsMenuId === novel.entry.id}
              {@const currentLine = currentMeta(novel)}
              {@const rowError = runtimeErrors.get(novel.entry.id)}
              <article
                animate:listFlip
                style:--mg-i={i}
                class="mgm-row"
                class:is-pending={!item}
                class:is-skip={(item && !match) || runtime === "excluded"}
                class:is-menu={menuOpen}
                data-migration-candidate={novel.entry.id}
              >
                <div class="mgd-ent">
                  <span class="mgd-ent-cover">{#if novel.entry.coverUrl}<img src={novel.entry.coverUrl} alt="" onerror={markBrokenImage} />{/if}</span>
                  <span class="mgd-ent-copy">
                    <span class="mgd-ent-title" title={novel.entry.title}>{novel.entry.title}</span>
                    <span class="mgd-ent-src">{@render sourceBadge(originSource)}{originName}</span>
                    {#if currentLine}<span class="mgd-ent-meta">{currentLine}</span>{/if}
                  </span>
                </div>
                <span class="mgd-go" aria-hidden="true"><ArrowRight size={14} weight="bold" /></span>
                {#if !item}
                  <div class="mgd-ent">
                    <span class="mgd-ent-cover mgd-ph is-wait"></span>
                    <span class="mgd-ent-meta mgm-lone">{$_("massMigration.searchingTarget", { name: targetName })}</span>
                  </div>
                {:else if match && onPeek}
                  <!-- A press on the match (cover or title) opens its page; Back returns here as it was. -->
                  <button class="mgd-ent mgd-ent--to" type="button" onclick={() => peekCandidate(match.detail)} aria-label={`${$_("migrate.openDetails")}: ${match.detail.title}`}>
                    {@render matchCopy(item, match, novel)}
                  </button>
                {:else if match}
                  <div class="mgd-ent">{@render matchCopy(item, match, novel)}</div>
                {:else}
                  <div class="mgd-ent">
                    <span class="mgd-ent-cover mgd-ph"><MagnifyingGlass size={18} /></span>
                    <span class="mgd-ent-meta mgm-lone is-bad" title={issueReasonLabel(item)}>{missingLabel(item)}</span>
                  </div>
                {/if}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div class="mg-menu-wrap" onkeydown={(event) => { if (item) rowMenuKey(event, item); }}>
                  <button
                    class="mg-icon-btn"
                    type="button"
                    onclick={() => { if (item) toggleActionsMenu(item); }}
                    disabled={!item || applying}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label={$_("massMigration.actionsForTitle", { values: { title: novel.entry.title } })}
                  >
                    <DotsThreeVertical size={18} weight="bold" />
                  </button>
                  {#if menuOpen && item}
                    <!-- Grouped as the mockup has it: look, act, drop. -->
                    <div class="mg-menu" role="menu" use:floatMenu={() => { activeActionsMenuId = null; }} in:popIn out:popOut>
                      {#if onPeek && item.match}
                        <button type="button" role="menuitem" aria-keyshortcuts="O" onclick={() => peekCandidate(item.match!.detail)}><BookOpen size={16} weight="light" />{$_("migrate.openDetails")}<kbd class="mg-menu-key" aria-hidden="true">O</kbd></button>
                      {/if}
                      <button type="button" role="menuitem" aria-keyshortcuts="S" onclick={() => openManualSearch(item)}><MagnifyingGlass size={16} weight="light" />{$_("migrate.searchManually")}<kbd class="mg-menu-key" aria-hidden="true">S</kbd></button>
                      <div class="mg-menu-sep" role="separator"></div>
                      {#if canSelect(item) && !searching}
                        <button type="button" role="menuitem" onclick={() => applySelected([item.currentNovelId])}><ArrowsLeftRight size={16} weight="light" />{$_("massMigration.migrateNow")}</button>
                      {/if}
                      <button type="button" role="menuitem" onclick={() => retryItem(item)}><ArrowsClockwise size={16} weight="light" />{$_("massMigration.retry")}</button>
                      {#if runtime === "excluded"}
                        <div class="mg-menu-sep" role="separator"></div>
                        <button type="button" role="menuitem" onclick={() => includeItem(item)}><Check size={16} weight="light" />{$_("massMigration.includeAgain")}</button>
                      {:else if runtime !== "migrated"}
                        <div class="mg-menu-sep" role="separator"></div>
                        <button class="is-danger" type="button" role="menuitem" onclick={() => excludeItem(item)}><X size={16} weight="light" />{$_("migrate.dontMigrate")}</button>
                      {/if}
                    </div>
                  {/if}
                </div>
                {#if rowError}
                  <small class="mgm-err">{readableErrorText(rowError)}</small>
                {/if}
              </article>
            {/each}
          </div>
        {/if}
      {/if}
      </div>{/key}
    </div>

    <!-- Footer: a note on the left, then the actions; the filled one is the Enter action. -->
    <footer class="mgd-foot">
      <span class="mgd-note {footNote.tone}" title={footNote.text}>{footNote.text}</span>
      {#if manualItemId !== null}
        <button class="mgd-btn" type="button" onclick={closeManualSearch} aria-keyshortcuts="Escape"><ArrowLeft size={15} weight="bold" />{$_("massMigration.backToReview")}<span class="mgd-key" aria-hidden="true">Esc</span></button>
        <button class="mgd-btn mgd-btn--primary" type="button" onclick={() => useManualPick()} disabled={!manualPickedId || manualPending !== null} aria-keyshortcuts="Enter">
          {#if manualPending}<CircleNotch size={15} weight="bold" class="anim-spin" /> {$_("massMigration.useMatch")}{:else}{$_("massMigration.useMatch")}<span class="mgd-key" aria-hidden="true">Enter</span>{/if}
        </button>
      {:else}
        <button bind:this={closeButtonEl} class="mgd-btn" type="button" onclick={onClose} disabled={applying} aria-keyshortcuts="Escape">{$_("ui_cancel")}<span class="mgd-key" aria-hidden="true">Esc</span></button>
        {#if step === "review"}
          <button class="mgd-btn mgd-btn--primary" type="button" onclick={() => applySelected()} disabled={!canMigrate} aria-keyshortcuts="Enter" data-novel-mass-migrate>
            {#if applying}<CircleNotch size={15} weight="bold" class="anim-spin" /> {$_("ui_migrating")}{:else}{$_("massMigration.migrateCount", { count: selectedItems.length })}<span class="mgd-key" aria-hidden="true">Enter</span>{/if}
          </button>
        {/if}
      {/if}
    </footer>
  </div>
</div>
</div>
