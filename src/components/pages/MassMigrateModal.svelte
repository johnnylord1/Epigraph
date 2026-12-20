<script lang="ts">
  import { untrack } from "svelte";
  import { ArrowLeft, ArrowRight, ArrowsClockwise, ArrowsLeftRight, BookOpen, Check, CircleNotch, DotsThreeVertical, MagnifyingGlass, X } from "phosphor-svelte";
  import { _, translate } from "../../lib/i18n/runtime";
  import { readableErrorText } from "../../lib/i18n/networkErrorText";
  import { gql } from "../../lib/client";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import {
    fetchSourceMangaSearchWithFallback,
    isSourceMangaSearchUnavailableError,
    probeSourceMangaSearchCapability,
    type SourceMangaSearchCapability,
  } from "../../lib/manga/sourceSearch";
  import {
    GET_CHAPTERS,
    GET_LIBRARY,
    GET_SOURCES_WITH_EXTENSIONS,
  } from "../../lib/queries";
  import {
    applyMassMangaMigrationWithJournal,
    buildMangaMigrationMatch,
    previewMassMangaMigration,
    undoMangaMigration,
    updateMassMangaMigrationPreviewItem,
    type MassMangaMigrationPreview,
    type MassMangaMigrationPreviewItem,
  } from "../../lib/migration/manga";
  import { ensureServerAwakeFor } from "../../lib/serverLifecycle";
  import { waitForSuwayomiGraphqlReady } from "../../lib/suwayomiReadiness";
  import { setMigrationPresence } from "../../lib/discord";
  import { addToast, store } from "../../store/state.svelte";
  import type { Chapter, Manga, Source } from "../../lib/types";
  import type { ManagedExtension } from "../../lib/managedExtensions";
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
    installedExtensionPkgNames?: string[];
    onClose: () => void;
    onCompleted?: () => void;
    onPeek?: MigrationPeekHandler;
  }

  let { extension, installedExtensionPkgNames = [], onClose, onCompleted = () => {}, onPeek }: Props = $props();

  type Step = "origin" | "target" | "review" | "migrating";
  // "copied" only comes back from a draft saved while Keep both still existed.
  type RuntimeStatus = "excluded" | "migrating" | "migrated" | "copied" | "failed";
  // The review's plain-word filters: what was found, what needs a look, what wasn't found.
  type ReviewFilter = "all" | "matched" | "review" | "missing";
  type MigrationMatch = NonNullable<MassMangaMigrationPreviewItem["match"]>;

  const storagePrefix = "epigraph-manga-mass-migration";
  const storageVersion = 4;

  interface MassMigrationDraft {
    version: number;
    selectedIds: number[];
    runtimeStatuses: Array<[number, RuntimeStatus]>;
  }

  let step: Step = $state("origin");
  let loading = $state(true);
  let error: string | null = $state(null);
  let sources: Source[] = $state([]);
  let originSource = $state<Source | null>(null);
  let targetSource = $state<Source | null>(null);
  let sourceItems: Array<{ manga: Manga; chapters: Chapter[] }> = $state([]);
  let preview: MassMangaMigrationPreview | null = $state(null);
  let selectedIds = $state<Set<number>>(new Set());
  let runtimeStatuses = $state(new Map<number, RuntimeStatus>());
  let runtimeErrors = $state(new Map<number, string>());
  let filter: ReviewFilter = $state("all");
  let manualQuery = $state(new Map<number, string>());
  // The query typed in the open manual search; saved per work when the search runs.
  let manualSearchText = $state("");
  let manualSearching = $state(new Set<number>());
  let manualResults = $state(new Map<number, Manga[]>());
  let manualSearchItemId: number | null = $state(null);
  // The result picked in the open manual search, and the one whose chapters load before it becomes the match.
  let manualPickedId = $state<string | null>(null);
  let manualPending = $state<string | null>(null);
  let buildingPreview = $state(false);
  let applying = $state(false);
  let previewProgress = $state<{ stage: string; done: number; total: number } | null>(null);
  // Matches as each search ends, so the queue fills in live before the whole preview is ready.
  let liveResults = $state(new Map<number, MassMangaMigrationPreviewItem>());
  let activeActionsMenuId: number | null = $state(null);
  let pointerStartedOnOverlay = false;
  let restoredDraft: MassMigrationDraft | null = null;
  let targetSearchCapability = $state<SourceMangaSearchCapability | null>(null);
  let closeButtonEl: HTMLButtonElement | undefined = $state();
  let overlayEl: HTMLDivElement | undefined = $state();
  let modalEl: HTMLDivElement | undefined = $state();
  let isPeeking = $state(false);

  const dialogTitleId = "mass-migration-title";
  const dialogDescriptionId = "mass-migration-description";

  const preferredSourceLang = $derived(normalizeLang(store.settings.preferredExtensionLang || "en"));
  const installedExtensionPackages = $derived(new Set(installedExtensionPkgNames));
  const originSources = $derived.by(() => pickBestSourcesByExtension(
    sources.filter((source) => source.extension?.pkgName === extension.pkgName && isInstalledExtensionSource(source)),
    preferredSourceLang,
  ));
  const targetSources = $derived.by<Source[]>(() => {
    const origin = originSource;
    if (!origin) return [];
    const originPkg = sourcePackageName(origin);
    return pickBestSourcesByExtension(
      sources.filter((source) => (
        isInstalledExtensionSource(source)
        && source.id !== origin.id
        && sourcePackageName(source) !== originPkg
      )),
      preferredSourceLang,
      origin.lang,
    );
  });
  // While the search runs, the count grows with every match it finds; the button waits for the last.
  const selectedMigratableCount = $derived.by<number>(() => {
    const currentPreview = preview;
    if (currentPreview) return currentPreview.items.filter((item) => selectedIds.has(item.currentManga.id) && canSelect(item)).length;
    return buildingPreview ? [...liveResults.values()].filter((item) => canSelect(item)).length : 0;
  });
  // One candidate per work: while the preview builds, every work is listed at once and its match
  // (item) stays null until that work's search ends.
  const reviewItems = $derived.by<Array<{ manga: Manga; item: MassMangaMigrationPreviewItem | null }>>(() => {
    if (preview) return preview.items.map((item) => ({ manga: item.currentManga, item }));
    if (!buildingPreview) return [];
    return sourceItems.map(({ manga }) => ({ manga, item: liveResults.get(manga.id) ?? null }));
  });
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
  const searchedCount = $derived(reviewItems.filter(({ item }) => item !== null).length);
  // The chapters each work had when the build loaded them, for its "140 chapters · read 88" line.
  const sourceChapters = $derived(new Map(sourceItems.map(({ manga, chapters }) => [manga.id, chapters])));
  const manualSearchItem = $derived.by(() => (
    manualSearchItemId === null ? null : preview?.items.find((item) => item.currentManga.id === manualSearchItemId) ?? null
  ));

  const originOptions = $derived(originSources.map((source) => ({
    id: source.id,
    name: source.displayName,
    iconSrc: resolveServiceIconUrl(source, { kind: "source" }),
  })));
  const targetOptions = $derived(targetSources.map((source) => ({
    id: source.id,
    name: source.displayName,
    iconSrc: resolveServiceIconUrl(source, { kind: "source" }),
  })));
  const emptyOrigin = $derived(!loading && !buildingPreview && !preview && step === "target" && sourceItems.length === 0);
  const originName = $derived(originSource?.displayName ?? extension.name);
  const targetName = $derived(targetSource?.displayName ?? "");
  // The title says the whole move once the works are known: "Migrate 24 works from MangaDex".
  const dialogTitle = $derived.by(() => {
    const count = sourceItems.length;
    if (loading || step === "origin" || count === 0) return $_("massMigration.dialogTitleBare", { source: originName });
    return count === 1
      ? $_("massMigration.dialogTitleOne", { source: originName })
      : $_("massMigration.dialogTitle", { count, source: originName });
  });
  const canMigrate = $derived(Boolean(preview) && !manualSearchItem && !applying && !buildingPreview && selectedMigratableCount > 0);
  // The footer's note: what went wrong, what the build does before its search, or what comes along.
  const footNote = $derived.by<{ text: string; tone: "" | "is-bad" }>(() => {
    if (preview && manualSearchItem) return { text: "", tone: "" };
    if (error && (preview || buildingPreview)) return { text: readableErrorText(error), tone: "is-bad" };
    if (buildingPreview && previewProgress && searchedCount === 0) {
      const { stage, done, total } = previewProgress;
      return { text: total > 1 ? `${stage} · ${$_("massMigration.progress", { done, total })}` : stage, tone: "" };
    }
    if (preview || buildingPreview) return { text: $_("migrate.carryNote"), tone: "" };
    return { text: "", tone: "" };
  });
  // Each body view gets its own entrance, so switching steps reads as a page turn rather than a swap.
  const bodyView = $derived.by(() => {
    if (loading) return "loading";
    if (error && !preview && step !== "target") return "error";
    // The queue shows up as soon as the preview starts, and stays put when it finishes.
    if (buildingPreview) return "review";
    if (step === "origin" || step === "target") return step;
    if (preview) return manualSearchItem ? "manual" : "review";
    return "none";
  });
  // Until a target is picked the dialog only lists sources, so it stays narrow, as the novel one does.
  const picking = $derived(!preview && !buildingPreview);

  function filterOf(item: MassMangaMigrationPreviewItem | null): ReviewFilter | null {
    if (!item) return null;
    if (item.status === "matched") return "matched";
    if (item.status === "needs_review") return "review";
    return "missing";
  }

  function chaptersLabel(count: number): string {
    return count === 1 ? translate("preview.chapterCountOne") : translate("detail.chapterCount", { count });
  }

  // The work as it is now: "140 chapters · read 88", or just the count until its chapters load.
  function currentMeta(manga: Manga, item: MassMangaMigrationPreviewItem | null): string {
    const chapters = item?.currentChapters.length ? item.currentChapters : sourceChapters.get(manga.id) ?? [];
    const total = chapters.length || manga.chapters?.totalCount || 0;
    if (!total) return "";
    if (!chapters.length) return chaptersLabel(total);
    const read = chapters.filter((chapter) => chapter.isRead).length;
    return `${chaptersLabel(total)} · ${translate("migrate.readCount", { count: read })}`;
  }

  // What the match's line says after its chapters: how its move went, or how it compares.
  function matchNote(item: MassMangaMigrationPreviewItem): { text: string; tone: "" | "is-good" | "is-warn" | "is-bad"; busy?: boolean } {
    const runtime = runtimeStatuses.get(item.currentManga.id);
    if (runtime === "migrating") return { text: translate("massMigration.rowMigrating"), tone: "", busy: true };
    if (runtime === "migrated") return { text: translate("massMigration.rowMigrated"), tone: "is-good" };
    if (runtime === "copied") return { text: translate("massMigration.rowCopied"), tone: "is-good" };
    if (runtime === "failed") return { text: translate("massMigration.rowFailed"), tone: "is-bad" };
    if (runtime === "excluded") return { text: translate("massMigration.rowExcluded"), tone: "" };
    if (item.match?.chaptersError) return { text: translate("migrate.chaptersUnavailableShort"), tone: "is-warn" };
    if (item.status === "needs_review") return { text: translate("massMigration.otherTitle"), tone: "is-warn" };
    const diff = item.chapterDiff ?? 0;
    if (diff > 0) return { text: translate("migrate.diffMore", { count: diff }), tone: "is-good" };
    if (diff < 0) return { text: translate("migrate.diffFewer", { count: -diff }), tone: "is-warn" };
    return { text: translate("migrate.diffSame"), tone: "" };
  }

  function missingLabel(item: MassMangaMigrationPreviewItem): string {
    return item.status === "no_match"
      ? translate("massMigration.notOn", { name: targetName })
      : translate("massMigration.couldNotSearchOn", { name: targetName });
  }

  function markBrokenImage(event: Event) {
    (event.currentTarget as HTMLImageElement).dataset.broken = "true";
  }

  function onKey(event: KeyboardEvent) {
    if (isPeeking) return;
    if (event.key === "Escape" && activeActionsMenuId !== null) {
      activeActionsMenuId = null;
      return;
    }
    if (event.key === "Escape" && manualSearchItemId !== null) {
      closeManualSearch();
      return;
    }
    if (event.key === "Escape" && !applying) onClose();
    if (event.key === "Enter" && manualSearchItemId !== null) {
      if (event.defaultPrevented || event.isComposing || !manualPickedId || manualPending) return;
      // Enter uses the picked result unless the field or another result's check takes it.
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

  function storageKey(sourceFrom: string, sourceTo: string) {
    return `${storagePrefix}:${sourceFrom}:${sourceTo}`;
  }

  function safeLocalStorage(): Storage | null {
    try {
      return typeof window === "undefined" ? null : window.localStorage;
    } catch {
      return null;
    }
  }

  function cleanupLegacyDrafts() {
    const storage = safeLocalStorage();
    if (!storage) return;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (!key?.startsWith(`${storagePrefix}:`)) continue;
      try {
        const parsed = JSON.parse(storage.getItem(key) ?? "{}") as { version?: number; preview?: unknown };
        if (parsed.version !== storageVersion || "preview" in parsed) {
          storage.removeItem(key);
        }
      } catch {
        storage.removeItem(key);
      }
    }
  }

  function normalizeLang(lang?: string | null) {
    return (lang ?? "").trim().toLowerCase();
  }

  function sourcePackageName(source: Source) {
    return source.extension?.pkgName ?? "";
  }

  function isInstalledExtensionSource(source: Source) {
    const pkgName = sourcePackageName(source);
    return source.id !== "0"
      && pkgName.length > 0
      && (installedExtensionPackages.size === 0 || installedExtensionPackages.has(pkgName));
  }

  function languageRank(source: Source, preferredLang: string, originLang?: string | null) {
    const lang = normalizeLang(source.lang);
    const preferred = normalizeLang(preferredLang);
    const origin = normalizeLang(originLang);
    if (preferred && lang === preferred) return 0;
    if (origin && lang === origin) return 1;
    if (preferred.includes("-") && lang === preferred.split("-")[0]) return 2;
    if (origin.includes("-") && lang === origin.split("-")[0]) return 3;
    if (lang === "en") return 4;
    if (lang === "all") return 5;
    return 20;
  }

  function compareSourcePreference(left: Source, right: Source, preferredLang: string, originLang?: string | null) {
    const rankDelta = languageRank(left, preferredLang, originLang) - languageRank(right, preferredLang, originLang);
    if (rankDelta !== 0) return rankDelta;
    const leftExtensionLang = normalizeLang(left.extension?.lang);
    const rightExtensionLang = normalizeLang(right.extension?.lang);
    const preferred = normalizeLang(preferredLang);
    if (leftExtensionLang === preferred && rightExtensionLang !== preferred) return -1;
    if (rightExtensionLang === preferred && leftExtensionLang !== preferred) return 1;
    return left.displayName.localeCompare(right.displayName) || normalizeLang(left.lang).localeCompare(normalizeLang(right.lang));
  }

  function pickBestSourcesByExtension(sourceList: Source[], preferredLang: string, originLang?: string | null) {
    const byPackage = new Map<string, Source[]>();
    for (const source of sourceList) {
      const pkgName = sourcePackageName(source);
      if (!pkgName) continue;
      const group = byPackage.get(pkgName) ?? [];
      group.push(source);
      byPackage.set(pkgName, group);
    }
    return [...byPackage.values()]
      .map((group) => [...group].sort((left, right) => compareSourcePreference(left, right, preferredLang, originLang))[0])
      .filter((source): source is Source => Boolean(source))
      .sort((left, right) => (left.extension?.name ?? left.displayName).localeCompare(right.extension?.name ?? right.displayName));
  }

  async function attemptWakeWithDeadline(timeoutMs = 3500) {
    const wake = ensureServerAwakeFor("browse", {
      serverUrl: store.runtimeServerUrl ?? store.settings.serverUrl,
      binary: store.settings.serverBinary,
      updateIntensity: store.settings.libraryUpdateIntensity,
      profileId: store.runtimeResolvedLocalProfileId,
      profileLabel: store.runtimeResolvedLocalProfileMeta?.label ?? store.runtimeServerLabel,
    }).catch(() => false);
    let timeoutId: number | undefined;
    const deadline = new Promise<boolean>((resolve) => {
      timeoutId = window.setTimeout(() => resolve(false), timeoutMs);
    });
    try {
      await Promise.race([wake, deadline]);
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    }
  }

  async function mapLimited<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let nextIndex = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (nextIndex < items.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        results[currentIndex] = await run(items[currentIndex]!);
      }
    });
    await Promise.all(workers);
    return results;
  }

  function saveDraft(_nextPreview = preview, nextSelectedIds = selectedIds, nextStatuses = runtimeStatuses) {
    const storage = safeLocalStorage();
    if (!originSource || !targetSource || !storage) return;
    const persistentStatuses = [...nextStatuses.entries()].filter(([, status]) => (
      status === "migrated" || status === "copied" || status === "failed"
    ));
    const draft: MassMigrationDraft = {
      version: storageVersion,
      selectedIds: [...nextSelectedIds],
      runtimeStatuses: persistentStatuses,
    };
    try {
      storage.setItem(storageKey(originSource.id, targetSource.id), JSON.stringify(draft));
    } catch {
      // The migration itself is in-memory safe; draft persistence must never block the workflow.
    }
  }

  function loadDraft(sourceFrom: string, sourceTo: string): MassMigrationDraft | null {
    const storage = safeLocalStorage();
    if (!storage) return null;
    const key = storageKey(sourceFrom, sourceTo);
    const raw = storage.getItem(key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<MassMigrationDraft> & { preview?: unknown };
      if (parsed.version !== storageVersion) {
        storage.removeItem(key);
        return null;
      }
      return {
        version: storageVersion,
        selectedIds: Array.isArray(parsed.selectedIds) ? parsed.selectedIds.filter((id) => Number.isFinite(id)) : [],
        runtimeStatuses: Array.isArray(parsed.runtimeStatuses)
          ? parsed.runtimeStatuses.filter((entry): entry is [number, RuntimeStatus] => (
            Array.isArray(entry)
            && Number.isFinite(entry[0])
            && (entry[1] === "migrated" || entry[1] === "copied" || entry[1] === "failed")
          ))
          : [],
      };
    } catch {
      storage.removeItem(key);
      return null;
    }
  }

  async function loadInitialState() {
    loading = true;
    error = null;
    try {
      await attemptWakeWithDeadline();
      const ready = await waitForSuwayomiGraphqlReady("sources", { attempts: 8, delayMs: 800, timeoutMs: 5000 });
      if (!ready) throw new Error(translate("massMigration.suwayomiStarting"));

      const data = await gql<{ sources: { nodes: Source[] } }>(GET_SOURCES_WITH_EXTENSIONS, undefined, undefined, 15000);
      const nextSources = data.sources.nodes ?? [];
      sources = nextSources;
      const matchingSources = pickBestSourcesByExtension(
        nextSources.filter((source) => source.extension?.pkgName === extension.pkgName && isInstalledExtensionSource(source)),
        preferredSourceLang,
      );
      if (matchingSources.length === 1) {
        originSource = matchingSources[0];
        step = "target";
        await loadSourceLibrary(matchingSources[0]);
      }
    } catch (loadError) {
      error = loadError instanceof Error ? loadError.message : String(loadError);
    } finally {
      loading = false;
    }
  }

  async function loadSourceLibrary(source: Source) {
    const library = await gql<{ mangas: { nodes: Manga[] } }>(GET_LIBRARY, undefined, undefined, 20000);
    const mangas = (library.mangas.nodes ?? []).filter((manga) => (
      manga.inLibrary
      && (manga.source?.id === source.id || manga.sourceId === source.id)
    ));
    sourceItems = mangas.map((manga) => ({ manga, chapters: [] }));
  }

  async function hydrateSourceItemChapters(items: Array<{ manga: Manga; chapters: Chapter[] }>) {
    let done = 0;
    previewProgress = { stage: translate("massMigration.loadingChapters"), done, total: items.length };
    return mapLimited(items, 5, async (item) => {
      try {
        if (item.chapters.length > 0) return item;
        const chapters = await gql<{ chapters: { nodes: Chapter[] } }>(GET_CHAPTERS, { mangaId: item.manga.id }, undefined, 15000);
        return { manga: item.manga, chapters: chapters.chapters.nodes ?? [] };
      } finally {
        done += 1;
        previewProgress = { stage: translate("massMigration.loadingChapters"), done, total: items.length };
      }
    });
  }

  async function pickOrigin(source: Source) {
    originSource = source;
    targetSource = null;
    restoredDraft = null;
    targetSearchCapability = null;
    preview = null;
    selectedIds = new Set();
    runtimeStatuses = new Map();
    runtimeErrors = new Map();
    error = null;
    step = "target";
    loading = true;
    try {
      await loadSourceLibrary(source);
    } catch (loadError) {
      error = loadError instanceof Error ? loadError.message : String(loadError);
    } finally {
      loading = false;
    }
  }

  // One press on a target source builds the review straight away.
  function chooseTarget(id: string) {
    const source = targetSources.find((candidate) => candidate.id === id);
    if (!source || buildingPreview) return;
    pickTarget(source);
    // The picked row leaves with the picker, so the dialog takes the focus back: Enter and Tab stay in it.
    modalEl?.focus({ preventScroll: true });
    void buildPreview();
  }

  function pickTarget(source: Source) {
    if (!originSource) return;
    targetSource = source;
    restoredDraft = loadDraft(originSource.id, source.id);
    targetSearchCapability = null;
    error = null;
    preview = null;
    selectedIds = new Set(restoredDraft?.selectedIds ?? []);
    runtimeStatuses = new Map(restoredDraft?.runtimeStatuses ?? []);
    runtimeErrors = new Map();
  }

  function sourceSearchCapabilityMessage(capability: SourceMangaSearchCapability, source = targetSource) {
    const name = source?.displayName ?? translate("massMigration.targetSource");
    if (capability.status === "ok") return "";
    if (capability.status === "unavailable") {
      return translate("massMigration.targetCannotSearch", { name });
    }
    if (isSourceMangaSearchUnavailableError(capability.message)) {
      return translate("massMigration.targetCannotSearch", { name });
    }
    return translate("massMigration.targetSearchFailed", { name, message: capability.message });
  }

  async function ensureTargetSearchCapability(items: Array<{ manga: Manga; chapters: Chapter[] }>) {
    if (!targetSource || items.length === 0) return true;
    if (targetSearchCapability?.status === "ok") return true;
    previewProgress = { stage: translate("massMigration.checkingTargetSource"), done: 0, total: 1 };
    const capability = await probeSourceMangaSearchCapability({
      sourceId: targetSource.id,
      query: items[0]?.manga.title ?? "test",
      timeoutMs: 9000,
    });
    targetSearchCapability = capability;
    if (capability.status === "ok") {
      return true;
    }
    error = sourceSearchCapabilityMessage(capability);
    return false;
  }

  async function buildPreview() {
    if (!originSource || !targetSource) return;
    buildingPreview = true;
    previewProgress = { stage: translate("massMigration.preparing"), done: 0, total: sourceItems.length };
    error = null;
    preview = null;
    selectedIds = new Set();
    liveResults = new Map();
    const draft = restoredDraft ?? loadDraft(originSource.id, targetSource.id);
    runtimeStatuses = new Map(draft?.runtimeStatuses ?? []);
    runtimeErrors = new Map();
    try {
      const hydratedItems = await hydrateSourceItemChapters(sourceItems);
      sourceItems = hydratedItems;
      const canSearchTarget = await ensureTargetSearchCapability(hydratedItems);
      if (!canSearchTarget) return;
      previewProgress = { stage: translate("massMigration.searchingMatches"), done: 0, total: hydratedItems.length };
      const nextPreview = await previewMassMangaMigration({
        sourceFrom: originSource.id,
        sourceTo: targetSource.id,
        items: hydratedItems,
        onItemDone: (done, total, result) => {
          previewProgress = { stage: translate("massMigration.searchingMatches"), done, total };
          liveResults = new Map(liveResults).set(result.currentManga.id, result);
        },
      });
      preview = nextPreview;
      // Every work with a match goes, the ones to review included; "Don't migrate" takes one out.
      selectedIds = new Set(nextPreview.items
        .filter((item) => canSelectWithRuntime(item, runtimeStatuses))
        .map((item) => item.currentManga.id));
      step = "review";
      saveDraft(nextPreview, selectedIds, runtimeStatuses);
    } catch (previewError) {
      error = previewError instanceof Error ? previewError.message : String(previewError);
    } finally {
      buildingPreview = false;
      previewProgress = null;
      liveResults = new Map();
    }
  }

  function issueReasonLabel(item: MassMangaMigrationPreviewItem) {
    if (item.status !== "no_match" && item.status !== "search_failed") return "";
    if (item.reasonCode === "no_match_found") return translate("massMigration.noMatchingTitle");
    if (isSourceMangaSearchUnavailableError(item.reasonCode)) return translate("massMigration.targetCannotSearchNow", { name: targetSource?.displayName ?? translate("massMigration.targetSource") });
    if (item.reasonCode.startsWith("Timed out while searching")) return item.reasonCode;
    return item.reasonCode || translate("massMigration.itemSearchFailed");
  }

  function isItemSelected(item: MassMangaMigrationPreviewItem) {
    return selectedIds.has(item.currentManga.id);
  }

  function canSelect(item: MassMangaMigrationPreviewItem) {
    return canSelectWithRuntime(item, runtimeStatuses);
  }

  function canSelectWithRuntime(item: MassMangaMigrationPreviewItem, statuses: Map<number, RuntimeStatus>) {
    const runtime = statuses.get(item.currentManga.id);
    return Boolean(item.match)
      && item.status !== "no_match"
      && item.status !== "search_failed"
      && runtime !== "migrated"
      && runtime !== "copied"
      && runtime !== "excluded";
  }

  function excludeItem(item: MassMangaMigrationPreviewItem) {
    const nextStatuses = new Map(runtimeStatuses);
    nextStatuses.set(item.currentManga.id, "excluded");
    runtimeStatuses = nextStatuses;
    const nextSelected = new Set(selectedIds);
    nextSelected.delete(item.currentManga.id);
    selectedIds = nextSelected;
    activeActionsMenuId = null;
    saveDraft(preview, nextSelected, nextStatuses);
  }

  // "Migrate after all" puts a work taken out back in the move.
  function includeItem(item: MassMangaMigrationPreviewItem) {
    const nextStatuses = new Map(runtimeStatuses);
    nextStatuses.delete(item.currentManga.id);
    runtimeStatuses = nextStatuses;
    const nextSelected = new Set(selectedIds);
    if (canSelectWithRuntime(item, nextStatuses)) nextSelected.add(item.currentManga.id);
    selectedIds = nextSelected;
    activeActionsMenuId = null;
    saveDraft(preview, nextSelected, nextStatuses);
  }

  async function retryItem(item: MassMangaMigrationPreviewItem) {
    if (!originSource || !targetSource || !preview) return;
      const canSearchTarget = await ensureTargetSearchCapability([{ manga: item.currentManga, chapters: item.currentChapters }]);
      if (!canSearchTarget) {
        const nextErrors = new Map(runtimeErrors);
        nextErrors.set(item.currentManga.id, error ?? translate("massMigration.targetSearchUnavailable", { name: targetSource.displayName }));
      runtimeErrors = nextErrors;
      activeActionsMenuId = null;
      return;
    }
    const nextErrors = new Map(runtimeErrors);
    nextErrors.delete(item.currentManga.id);
    runtimeErrors = nextErrors;
    const nextStatuses = new Map(runtimeStatuses);
    nextStatuses.delete(item.currentManga.id);
    runtimeStatuses = nextStatuses;
    if (manualSearchItemId === item.currentManga.id) manualSearchItemId = null;
    const singlePreview = await previewMassMangaMigration({
      sourceFrom: originSource.id,
      sourceTo: targetSource.id,
      items: [{ manga: item.currentManga, chapters: item.currentChapters }],
    });
    const replacement = singlePreview.items[0];
    const nextPreview = {
      ...preview,
      items: preview.items.map((entry) => entry.currentManga.id === item.currentManga.id ? replacement : entry),
    };
    nextPreview.readyCount = nextPreview.items.filter((entry) => entry.status === "matched").length;
    nextPreview.needsReviewCount = nextPreview.items.filter((entry) => entry.status === "needs_review").length;
    nextPreview.blockedCount = nextPreview.items.filter((entry) => entry.status === "no_match" || entry.status === "search_failed").length;
    preview = nextPreview;
    if (canSelectWithRuntime(replacement, nextStatuses)) {
      selectedIds = new Set([...selectedIds, replacement.currentManga.id]);
    }
    activeActionsMenuId = null;
    saveDraft(preview, selectedIds, nextStatuses);
  }

  function toggleActionsMenu(item: MassMangaMigrationPreviewItem) {
    activeActionsMenuId = activeActionsMenuId === item.currentManga.id ? null : item.currentManga.id;
  }

  function openManualSearch(item: MassMangaMigrationPreviewItem) {
    activeActionsMenuId = null;
    manualSearchItemId = item.currentManga.id;
    if (!manualQuery.has(item.currentManga.id)) {
      const next = new Map(manualQuery);
      next.set(item.currentManga.id, item.currentManga.title);
      manualQuery = next;
    }
    manualSearchText = manualQuery.get(item.currentManga.id) ?? item.currentManga.title;
    manualPickedId = null;
    void searchManual(item);
  }

  function closeManualSearch() {
    manualSearchItemId = null;
    manualPickedId = null;
  }

  function useManualPick() {
    const item = manualSearchItem;
    if (!item || !manualPickedId) return;
    const result = manualResults.get(item.currentManga.id)?.find((candidate) => String(candidate.id) === manualPickedId);
    if (result) return chooseManualMatch(item, result);
  }

  function setManualQuery(mangaId: number, value: string) {
    const next = new Map(manualQuery);
    next.set(mangaId, value);
    manualQuery = next;
  }

  async function searchManual(item: MassMangaMigrationPreviewItem) {
    if (!targetSource) return;
    const query = (manualQuery.get(item.currentManga.id) ?? item.currentManga.title).trim();
    if (!query) return;
    const searching = new Set(manualSearching);
    searching.add(item.currentManga.id);
    manualSearching = searching;
    try {
      const results = await fetchSourceMangaSearchWithFallback({ sourceId: targetSource.id, query });
      const next = new Map(manualResults);
      next.set(item.currentManga.id, results);
      manualResults = next;
      const nextErrors = new Map(runtimeErrors);
      nextErrors.delete(item.currentManga.id);
      runtimeErrors = nextErrors;
    } catch (searchError) {
      if (isSourceMangaSearchUnavailableError(searchError)) {
        targetSearchCapability = { status: "unavailable", message: searchError instanceof Error ? searchError.message : String(searchError) };
      }
      const nextErrors = new Map(runtimeErrors);
      nextErrors.set(item.currentManga.id, targetSearchCapability?.status === "unavailable" ? sourceSearchCapabilityMessage(targetSearchCapability) : searchError instanceof Error ? searchError.message : String(searchError));
      runtimeErrors = nextErrors;
    } finally {
      const nextSearching = new Set(manualSearching);
      nextSearching.delete(item.currentManga.id);
      manualSearching = nextSearching;
    }
  }

  async function chooseManualMatch(item: MassMangaMigrationPreviewItem, manga: Manga) {
    if (!preview || manualPending) return;
    manualPending = String(manga.id);
    let match: Awaited<ReturnType<typeof buildMangaMigrationMatch>>;
    try {
      match = await buildMangaMigrationMatch(item.currentManga, manga);
    } finally {
      manualPending = null;
    }
    if (!preview || manualSearchItemId !== item.currentManga.id) return;
    const nextPreview = updateMassMangaMigrationPreviewItem(preview, item.currentManga.id, match);
    preview = nextPreview;
    selectedIds = new Set([...selectedIds, item.currentManga.id]);
    const nextStatuses = new Map(runtimeStatuses);
    nextStatuses.delete(item.currentManga.id);
    runtimeStatuses = nextStatuses;
    closeManualSearch();
    saveDraft(nextPreview, selectedIds, nextStatuses);
  }

  // Every match moves its work: there is no "Keep both" or "Copy now" (user, 2026-12-13).
  async function applySelected(explicitIds?: number[]) {
    if (!preview || !targetSource) return;
    const selectedMigrationIds = new Set(
      preview.items
        .filter((item) => (explicitIds ? explicitIds.includes(item.currentManga.id) : selectedIds.has(item.currentManga.id)) && canSelect(item))
        .map((item) => item.currentManga.id),
    );
    if (selectedMigrationIds.size === 0) return;
    applying = true;
    step = "migrating";
    error = null;
    void setMigrationPresence(true, store.settings, "library");
    activeActionsMenuId = null;
    runtimeStatuses = new Map([
      ...runtimeStatuses,
      ...[...selectedMigrationIds].map((id) => [id, "migrating"] satisfies [number, RuntimeStatus]),
    ]);
    try {
      const identityBridge = createStoreMigrationIdentityBridge(
        store.runtimeResolvedLocalProfileId ?? store.settings.defaultLocalProfileId,
      );
      const result = await applyMassMangaMigrationWithJournal({
        preview,
        selectedMangaIds: [...selectedMigrationIds],
        mode: "migrate",
        profileId: store.runtimeResolvedLocalProfileId,
        identityBridge,
      });
      const completedDraftKey = storageKey(preview.sourceFrom, preview.sourceTo);
      runtimeStatuses = new Map([
        ...runtimeStatuses,
        ...result.migratedSourceMangaIds.map((id) => [id, "migrated" as const] satisfies [number, RuntimeStatus]),
        ...result.failedItems.map(({ mangaId }) => [mangaId, "failed" as const] satisfies [number, RuntimeStatus]),
      ]);
      const nextErrors = new Map(runtimeErrors);
      for (const failedItem of result.failedItems) nextErrors.set(failedItem.mangaId, failedItem.message);
      runtimeErrors = nextErrors;
      saveDraft(preview, selectedIds, runtimeStatuses);
      if (result.migratedCount > 0 && result.failedItems.length === 0) {
        safeLocalStorage()?.removeItem(completedDraftKey);
      }
      addToast({
        kind: result.failedItems.length ? "error" : "success",
        title: result.failedItems.length
          ? translate("massMigration.toastPartiallyComplete")
          : translate("massMigration.toastMigrationComplete"),
        body: translate("massMigration.toastMigrationBody", {
          count: result.migratedCount,
          target: targetSource.displayName,
          failed: result.failedItems.length,
        }),
        duration: result.journalEntryId ? 30000 : 9000,
        undo: Boolean(result.journalEntryId),
        action: result.journalEntryId ? {
          label: translate("ui_undo"),
          run: () => {
            void undoMangaMigration(result.journalEntryId!, identityBridge).then(() => {
              safeLocalStorage()?.removeItem(completedDraftKey);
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
                body: undoError instanceof Error ? undoError.message : String(undoError),
              });
            });
          },
        } : undefined,
      });
      if (result.migratedCount > 0 && result.failedItems.length === 0) onCompleted();
    } catch (migrationError) {
      const message = migrationError instanceof Error ? migrationError.message : String(migrationError);
      error = message;
      runtimeStatuses = new Map([
        ...runtimeStatuses,
        ...[...selectedMigrationIds].map((id) => [id, "failed"] satisfies [number, RuntimeStatus]),
      ]);
      const nextErrors = new Map(runtimeErrors);
      for (const id of selectedMigrationIds) nextErrors.set(id, message);
      runtimeErrors = nextErrors;
      saveDraft(preview, selectedIds, runtimeStatuses);
    } finally {
      void setMigrationPresence(false, store.settings, "library");
      applying = false;
      step = "review";
    }
  }

  $effect(() => {
    untrack(() => {
      cleanupLegacyDrafts();
      void loadInitialState();
    });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  $effect(() => {
    const peeking = isPeeking;
    const overlay = overlayEl;
    const dialog = modalEl;
    if (peeking || !overlay || !dialog) return;
    return createDialogFocusBoundary({ dialog, isolationRoot: overlay, focusDialog: true });
  });

  // The match's page names this migration and the target extension in its crumb.
  function peekCandidate(manga: Manga) {
    activeActionsMenuId = null;
    const works = reviewItems.length;
    const trail = {
      migration: works === 1 ? translate("migrate_peekTrailWorksOne") : translate("migrate_peekTrailWorks", { count: works }),
      source: targetSource?.displayName ?? manga.source?.displayName ?? "",
      sourceIconSrc: targetSource ? resolveServiceIconUrl(targetSource, { kind: "source" }) : null,
    };
    beginMigrationPeek(onPeek, { kind: "manga", manga, trail }, (peeking) => { isPeeking = peeking; }, () => modalEl?.focus({ preventScroll: true }));
  }

  // The open row menu answers its letters: O opens the match's page, S searches by hand.
  function rowMenuKey(event: KeyboardEvent, item: MassMangaMigrationPreviewItem) {
    if (activeActionsMenuId !== item.currentManga.id) return;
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
      peekCandidate(item.match.manga);
    } else if (key === "s") {
      event.preventDefault();
      openManualSearch(item);
    }
  }
</script>

{#snippet sourceBadge(source: Source | null | undefined)}
  {#if source}
    <img class="mgd-badge" src={resolveServiceIconUrl(source, { kind: "source" })} alt="" onerror={(event) => applyServiceIconFallback(event, "source")} />
  {/if}
{/snippet}

{#snippet matchCopy(item: MassMangaMigrationPreviewItem, match: MigrationMatch)}
  {@const note = matchNote(item)}
  <span class="mgd-ent-cover"><img src={resolveMangaCoverUrl(match.manga, { context: "migration", persistence: "memory" })} alt="" onerror={markBrokenImage} /></span>
  <span class="mgd-ent-copy">
    <span class="mgd-ent-title" title={match.manga.title}>{match.manga.title}</span>
    <span class="mgd-ent-src">{@render sourceBadge(targetSource)}{targetName}</span>
    <span class="mgd-ent-meta">
      {#if match.chapters.length > 0}{chaptersLabel(match.chapters.length)} · {/if}
      {#if note.busy}<CircleNotch size={12} weight="bold" class="anim-spin mgm-spin" />{/if}
      {#if note.tone}<em class="mgd-em {note.tone}">{note.text}</em>{:else}{note.text}{/if}
    </span>
  </span>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mg-anchor">
<div bind:this={overlayEl} {@attach portalToBody} class="mg-overlay" class:is-peeking={isPeeking} aria-hidden={isPeeking} inert={isPeeking} onpointerdown={handleOverlayPointerDown} onclick={handleOverlayClick}>
  <div
    bind:this={modalEl}
    class={["mg-modal mgd mgm mgm--fit-pick", picking && "is-picking"]}
    role="dialog"
    aria-modal="true"
    aria-labelledby={dialogTitleId}
    aria-describedby={dialogDescriptionId}
    tabindex="-1"
    onpointerdown={stopModalPointerEvent}
    onclick={stopModalPointerEvent}
    use:glideHeight
  >
    <h2 class="mgd-title" id={dialogTitleId} title={dialogTitle}>{dialogTitle}</h2>
    <span id={dialogDescriptionId} class="mg-sr-only">{$_("massMigration.description")}</span>

    <div class="mgm-body">
      {#key bodyView}<div class="mgm-step" use:enterOnMount={{ y: 10, blur: 4, duration: 560 }}>
      {#if loading}
        <!-- The sources and works load first; the source list waits as a skeleton. -->
        <div class="mgm-pick">
          <MigrationSourcePicker sources={[]} loading emptyLabel="" onPick={() => {}} />
        </div>
      {:else if error && !preview && step !== "target"}
        <NocturneState
          layout="compact"
          tone="danger"
          icon="warning"
          eyebrow={$_("massMigration.title")}
          title={$_("ui_massMigrationFailed")}
          body={error}
          actions={[{ label: $_("massMigration.retry"), kind: "primary", onClick: loadInitialState }]}
        />
      {:else if step === "origin"}
        <p class="mgm-lede">{$_("massMigration.originLede", { name: extension.name })}</p>
        <div class="mgm-pick">
          <MigrationSourcePicker
            sources={originOptions}
            emptyLabel={$_("massMigration.noLinkedInstalledSource")}
            onPick={(id) => { const source = originSources.find((candidate) => candidate.id === id); if (source) void pickOrigin(source); }}
          />
        </div>
      {:else if step === "target" && !buildingPreview}
        {#if sourceItems.length === 0}
          {#if error}
            <NocturneState layout="compact" tone="danger" icon="warning" eyebrow={$_("massMigration.targetSource")} title={$_("ui_searchFailed")} body={error} />
          {:else}
            <p class="mgm-lede">{$_("massMigration.noWorks", { source: originName })}</p>
          {/if}
        {:else}
          <p class="mgm-lede">{$_("massMigration.targetLede")}</p>
          {#if error}
            <NocturneState layout="compact" tone="danger" icon="warning" eyebrow={$_("massMigration.targetSource")} title={$_("ui_searchFailed")} body={error} />
          {/if}
          <div class="mgm-pick">
            <MigrationSourcePicker
              sources={targetOptions}
              emptyLabel={$_("massMigration.noAlternativeSource")}
              onPick={chooseTarget}
            />
          </div>
        {/if}
      {:else if preview && manualSearchItem}
        {@const item = manualSearchItem}
        {@const found = manualResults.get(item.currentManga.id) ?? []}
        <MigrationManualSearch
          work={{
            title: item.currentManga.title,
            coverSrc: resolveMangaCoverUrl(item.currentManga, { context: "migration", persistence: "memory" }),
            sourceName: originName,
            sourceIconSrc: originSource ? resolveServiceIconUrl(originSource, { kind: "source" }) : null,
            meta: currentMeta(item.currentManga, item),
          }}
          {targetName}
          targetIconSrc={targetSource ? resolveServiceIconUrl(targetSource, { kind: "source" }) : null}
          iconFallback="source"
          bind:query={manualSearchText}
          bind:pickedId={manualPickedId}
          searching={manualSearching.has(item.currentManga.id)}
          results={found.map((result) => ({
            id: String(result.id),
            title: result.title,
            coverSrc: resolveMangaCoverUrl(result, { context: "migration", persistence: "memory" }),
          }))}
          pendingId={manualPending}
          error={runtimeErrors.get(item.currentManga.id) ?? null}
          onSearch={() => { setManualQuery(item.currentManga.id, manualSearchText); void searchManual(item); }}
          onOpen={onPeek ? (id) => { const result = found.find((candidate) => String(candidate.id) === id); if (result) peekCandidate(result); } : undefined}
        />
      {:else if preview || buildingPreview}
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
          <!-- A row per work: where it is now, an arrow, and the match it moves to. -->
          <div class="mgm-rows" aria-busy={buildingPreview} {@attach fadeWhileClipped}>
            {#each visibleReviewItems as entry, i (entry.manga.id)}
              {@const item = entry.item}
              {@const runtime = runtimeStatuses.get(entry.manga.id)}
              {@const match = item?.match ?? null}
              {@const menuOpen = activeActionsMenuId === entry.manga.id}
              {@const currentLine = currentMeta(entry.manga, item)}
              {@const rowError = runtimeErrors.get(entry.manga.id)}
              <article
                animate:listFlip
                style:--mg-i={i}
                class="mgm-row"
                class:is-pending={!item}
                class:is-skip={(item && !match) || runtime === "excluded"}
                class:is-menu={menuOpen}
                data-migration-candidate={entry.manga.id}
              >
                <div class="mgd-ent">
                  <span class="mgd-ent-cover"><img src={resolveMangaCoverUrl(entry.manga, { context: "migration", persistence: "memory" })} alt="" onerror={markBrokenImage} /></span>
                  <span class="mgd-ent-copy">
                    <span class="mgd-ent-title" title={entry.manga.title}>{entry.manga.title}</span>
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
                  <button class="mgd-ent mgd-ent--to" type="button" onclick={() => peekCandidate(match.manga)} aria-label={`${$_("migrate.openDetails")}: ${match.manga.title}`}>
                    {@render matchCopy(item, match)}
                  </button>
                {:else if match}
                  <div class="mgd-ent">{@render matchCopy(item, match)}</div>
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
                    disabled={!preview || !item || applying}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label={$_("massMigration.actionsForTitle", { values: { title: entry.manga.title } })}
                  >
                    <DotsThreeVertical size={18} weight="bold" />
                  </button>
                  {#if menuOpen && preview && item}
                    <!-- Grouped as the mockup has it: look, act, drop. -->
                    <div class="mg-menu" role="menu" use:floatMenu={() => { activeActionsMenuId = null; }} in:popIn out:popOut>
                      {#if onPeek && item.match}
                        <button type="button" role="menuitem" aria-keyshortcuts="O" onclick={() => peekCandidate(item.match!.manga)}><BookOpen size={16} weight="light" />{$_("migrate.openDetails")}<kbd class="mg-menu-key" aria-hidden="true">O</kbd></button>
                      {/if}
                      <button type="button" role="menuitem" aria-keyshortcuts="S" onclick={() => openManualSearch(item)}><MagnifyingGlass size={16} weight="light" />{$_("migrate.searchManually")}<kbd class="mg-menu-key" aria-hidden="true">S</kbd></button>
                      <div class="mg-menu-sep" role="separator"></div>
                      {#if canSelect(item)}
                        <button type="button" role="menuitem" onclick={() => applySelected([item.currentManga.id])}><ArrowsLeftRight size={16} weight="light" />{$_("massMigration.migrateNow")}</button>
                      {/if}
                      <button type="button" role="menuitem" onclick={() => retryItem(item)}><ArrowsClockwise size={16} weight="light" />{$_("massMigration.retry")}</button>
                      {#if runtime === "excluded"}
                        <div class="mg-menu-sep" role="separator"></div>
                        <button type="button" role="menuitem" onclick={() => includeItem(item)}><Check size={16} weight="light" />{$_("massMigration.includeAgain")}</button>
                      {:else if runtime !== "migrated" && runtime !== "copied"}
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
      {#if preview && manualSearchItem}
        <button class="mgd-btn" type="button" onclick={closeManualSearch} aria-keyshortcuts="Escape"><ArrowLeft size={15} weight="bold" />{$_("massMigration.backToReview")}<span class="mgd-key" aria-hidden="true">Esc</span></button>
        <button class="mgd-btn mgd-btn--primary" type="button" onclick={() => useManualPick()} disabled={!manualPickedId || manualPending !== null} aria-keyshortcuts="Enter">
          {#if manualPending}<CircleNotch size={15} weight="bold" class="anim-spin" /> {$_("massMigration.useMatch")}{:else}{$_("massMigration.useMatch")}<span class="mgd-key" aria-hidden="true">Enter</span>{/if}
        </button>
      {:else}
        {#if step === "target" && !loading && !buildingPreview && originSources.length > 1}
          <button class="mgd-btn" type="button" onclick={() => step = "origin"}><ArrowLeft size={15} weight="bold" />{$_("ui_back")}</button>
        {/if}
        <button bind:this={closeButtonEl} class="mgd-btn" type="button" onclick={onClose} disabled={applying} aria-keyshortcuts="Escape">{$_(emptyOrigin ? "ui_close" : "ui_cancel")}<span class="mgd-key" aria-hidden="true">Esc</span></button>
        {#if preview || buildingPreview}
          <button class="mgd-btn mgd-btn--primary" type="button" onclick={() => applySelected()} disabled={!canMigrate} aria-keyshortcuts="Enter">
            {#if applying}<CircleNotch size={15} weight="bold" class="anim-spin" /> {$_("ui_migrating")}{:else}{$_("massMigration.migrateCount", { count: selectedMigratableCount })}<span class="mgd-key" aria-hidden="true">Enter</span>{/if}
          </button>
        {/if}
      {/if}
    </footer>
  </div>
</div>
</div>
