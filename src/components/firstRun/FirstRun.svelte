<script lang="ts">
  import { tick, untrack } from "svelte";
  import {
    CaretLeft,
    CaretRight,
    CaretDown,
    Check,
    Compass,
    FolderOpen,
    GlobeHemisphereWest,
    Link,
    PaintBrush,
    Stack,
  } from "phosphor-svelte";
  import { APP_LANGUAGE_OPTIONS, appLanguageLabel, resolveAppLocale } from "../../lib/i18n/languages";
  import { _, applyAppLanguage } from "../../lib/i18n/runtime";
  import { setupCovers } from "./setupCovers";
  import { getVersion } from "../../lib/bridge";
  import { prefersReducedMotion } from "../../lib/motion/firstRunMotion";
  import EpigraphMark from "../ui/EpigraphMark.svelte";
  import { loadNovelLibraryState } from "../../lib/novels/libraryState";
  import { countComicLibrary } from "../../lib/setup/firstRunSyncReadiness";
  import { mirrorFirstRunMarker } from "../../lib/firstRunDurable";
  import { enterScene, joinScene, leaveScene } from "./sceneMotion";
  import {
    completeFirstRunState,
    createFirstRunState,
    FIRST_RUN_STORAGE_KEY,
    normalizeFirstRunState,
    updateFirstRunState,
    type FirstRunPath,
    type FirstRunBackupReadiness,
    type FirstRunState,
    type FirstRunStep,
  } from "../../lib/firstRun";
  import {
    setLibrarySection,
    setNavPage,
    setSettingsOpen,
    store,
    updateSettings,
  } from "../../store/state.svelte";
  import { ENTRY_CHOICES } from "./entryChoices";
  import FirstRunEntryStage from "./FirstRunEntryStage.svelte";
  import FirstRunThemeStage from "./FirstRunThemeStage.svelte";
  import FirstRunShell from "./FirstRunShell.svelte";
  import FirstRunTitle from "./FirstRunTitle.svelte";
  import FirstRunBackupStep from "./FirstRunBackupStep.svelte";
  import FirstRunSourcesStep from "./FirstRunSourcesStep.svelte";
  import FirstRunSyncStep from "./FirstRunSyncStep.svelte";
  import FirstRunTrackersStep from "./FirstRunTrackersStep.svelte";
  import FirstRunDiscoverStep from "./FirstRunDiscoverStep.svelte";
  import { createProductionFirstRunBackupWorkflow } from "../../lib/backup/firstRunBackupWorkflow";
  import { createProductionFirstRunSourcesWorkflow } from "../../lib/setup/firstRunSourcesWorkflow";
  import { createProductionFirstRunTrackerWorkflow } from "../../lib/tracking/firstRunTrackerWorkflow";

  interface Props {
    onComplete?: () => void;
    initialState?: FirstRunState;
    /** The launch check could not reach the server, so the app may already hold data. */
    serverUnavailable?: boolean;
    /** The server has been silent for long enough to say so. */
    serverNotice?: boolean;
    /** The app turned out to hold data while setup was open: it can be left. */
    skippable?: boolean;
  }
  let { onComplete = () => {}, initialState, serverUnavailable = false, serverNotice = false, skippable = false }: Props = $props();

  type ContentType = "manga" | "novels";

  const sampleCovers = Object.values(setupCovers);
  const COMPLETE_FAN_COVERS: (typeof sampleCovers)[number][] = [
    setupCovers.spyfamily, setupCovers.jujutsu, setupCovers.sololeveling, setupCovers.frieren,
    setupCovers.onepiece, setupCovers.chainsaw, setupCovers.oshinoko,
  ];
  const WELCOME_WALL_COLUMNS = Array.from({ length: 9 }, (_, col) =>
    Array.from({ length: 6 }, (_, row) => ({
      ...sampleCovers[(col * 6 + row) % sampleCovers.length],
      key: `${col}-${row}`,
      delay: col + row * 2,
    })),
  );
  let appVersion = $state("");
  getVersion().then((value) => (appVersion = value)).catch(() => {});

  const STEP_ORDER: readonly FirstRunStep[] = ["theme", "entry", "sync", "backup", "sources", "trackers", "discover", "complete"];

  let stepRoot = $state<HTMLDivElement>();
  /* The latest titles picked in Add titles, newest first; they lead the Ready fan. */
  let selectedCovers = $state<{ src: string; title: string }[]>([]);
  const FAN_ORDER = [3, 2, 4, 1, 5, 0, 6];
  const comparableTitle = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  /* A bundled cover leaves the fan when its title was picked, so no work shows twice. */
  const completeFan = $derived.by(() => {
    const picked = new Set(selectedCovers.map(({ title }) => comparableTitle(title)));
    const isPicked = ({ title }: { title: string }) => picked.has(comparableTitle(title));
    const spare = sampleCovers.filter((cover) => !COMPLETE_FAN_COVERS.some(({ src }) => src === cover.src) && !isPicked(cover));
    return COMPLETE_FAN_COVERS.map((bundled, idx) => {
      const cover = selectedCovers[FAN_ORDER.indexOf(idx)];
      if (cover) return { src: cover.src, hue: null };
      return isPicked(bundled) ? spare.shift() ?? bundled : bundled;
    });
  });
  let novelLibraryCount = $state(0);
  let hasNovelLibraryContent = $derived(novelLibraryCount > 0);
  let novelLibraryCheck = $state<"loading" | "ready" | "error">("loading");
  let novelLibraryRetry = $state(0);
  /* Read live from the server: a library that arrived through sync is not in the store snapshot yet. */
  let comicLibraryCount = $state<number | null>(null);
  let firstRun = $state(untrack(() => initialState ?? loadFirstRun()));
  const isFreshFirstRun = untrack(() => {
    if (initialState || typeof localStorage === "undefined") return false;
    try { return localStorage.getItem(FIRST_RUN_STORAGE_KEY) === null; } catch { return false; }
  });
  let welcomeVisible = $state(untrack(() => firstRun.step === "theme" &&
    (firstRun.welcomePending ?? (isFreshFirstRun || (!initialState && Boolean(firstRun.cancellable))))));
  let selectedEntryPath = $state<FirstRunPath>(untrack(() => firstRun.path ?? "fresh"));
  let contentType = $state<ContentType>(untrack(() => firstRun.sourceContentType ?? "manga"));
  let backupWorkflow = $state<ReturnType<typeof createProductionFirstRunBackupWorkflow> | null>(null);
  let direction = $state(1);
  const sourcesWorkflow = createProductionFirstRunSourcesWorkflow();
  const trackersWorkflow = createProductionFirstRunTrackerWorkflow();
  let discoveryScopeKey = $derived(JSON.stringify([store.runtimeResolvedLocalProfileId, store.runtimeServerUrl]));

  $effect(() => {
    if (firstRun.step === "backup" && !firstRun.backupRestored && !backupWorkflow
      && store.runtimeResolvedLocalProfileId && store.runtimeServerUrl) {
      // Freeze the resolved target only when entering restore. Keep this operation
      // afterward so navigation cannot discard completed or uncertain work.
      backupWorkflow = untrack(() => createProductionFirstRunBackupWorkflow());
    }
  });

  const shouldUseInitialDefaultTheme = untrack(() => {
    if (initialState || typeof localStorage === "undefined") return false;
    try { return localStorage.getItem(FIRST_RUN_STORAGE_KEY) === null; } catch { return false; }
  });
  if (shouldUseInitialDefaultTheme) {
    updateSettings({ theme: "nocturne" });
  }

  function loadFirstRun(): FirstRunState {
    try {
      const value = JSON.parse(localStorage.getItem(FIRST_RUN_STORAGE_KEY) ?? "null");
      return value ? normalizeFirstRunState({ firstRun: value }) : createFirstRunState();
    } catch {
      return createFirstRunState();
    }
  }

  function persistFirstRun() {
    try { localStorage.setItem(FIRST_RUN_STORAGE_KEY, JSON.stringify(firstRun)); } catch {}
    void mirrorFirstRunMarker({ profileId: store.runtimeResolvedLocalProfileId, serverUrl: store.runtimeServerUrl });
  }

  function setFirstRunStep(step: FirstRunStep) {
    if (step !== firstRun.step) mountStepAfterExit();
    direction = STEP_ORDER.indexOf(step) >= STEP_ORDER.indexOf(firstRun.step) ? 1 : -1;
    firstRun = updateFirstRunState(firstRun, { step });
    persistFirstRun();
  }

  function setFirstRunPath(path: FirstRunPath, step: FirstRunStep) {
    if (step !== firstRun.step) mountStepAfterExit();
    direction = 1;
    firstRun = updateFirstRunState(firstRun, { path, step, backupRestored: undefined, backupNeedsSources: undefined, backupSourceTypes: undefined });
    persistFirstRun();
  }

  /* Leaving a page, the click frame only starts its exit, which the compositor plays on its own; the
     next step mounts in the task after that frame is drawn. Starting one frame later moves nothing
     the user can see, and the heavy mount no longer sits in the frame that answers the click.
     Without motion the page leaves at once, so the step mounts right away rather than leaving an
     empty frame. */
  let stepMountReady = $state(true);
  // Each visit is its own page: one still leaving is never brought back, the step mounts afresh.
  let stepVisit = $state(0);
  const mountedVisits = $derived(stepMountReady ? [stepVisit] : []);
  let stepMountFrame = 0;
  let stepMountTimer: ReturnType<typeof setTimeout> | undefined;

  function cancelStepMount() {
    if (stepMountFrame) cancelAnimationFrame(stepMountFrame);
    if (stepMountTimer !== undefined) clearTimeout(stepMountTimer);
    stepMountFrame = 0;
    stepMountTimer = undefined;
  }

  function mountStepAfterExit() {
    cancelStepMount();
    stepVisit += 1;
    if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
      stepMountReady = true;
      return;
    }
    stepMountReady = false;
    stepMountFrame = requestAnimationFrame(() => {
      stepMountFrame = 0;
      stepMountTimer = setTimeout(() => {
        stepMountTimer = undefined;
        stepMountReady = true;
      }, 0);
    });
  }

  $effect(() => cancelStepMount);

  function startWelcome() {
    mountStepAfterExit();
    welcomeVisible = false;
    firstRun = updateFirstRunState(firstRun, { welcomePending: false });
    persistFirstRun();
  }

  function showWelcome() {
    cancelStepMount();
    stepMountReady = true;
    welcomeVisible = true;
    firstRun = updateFirstRunState(firstRun, { welcomePending: true });
    persistFirstRun();
  }

  function handleWelcomeLanguageChange(event: Event) {
    const nextLang = (event.currentTarget as HTMLSelectElement).value;
    updateSettings({ appLanguage: nextLang });
    applyAppLanguage(nextLang);
  }

  function startBackupFromWelcome() {
    mountStepAfterExit();
    welcomeVisible = false;
    setFirstRunPath("backup", "backup");
  }

  function textOr(key: string, fallback: string): string {
    const translated = $_(key);
    return translated === key ? fallback : translated;
  }

  function entryContinueLabel(): string {
    if (selectedEntryPath === "sync") return $_("shell_syncPairDevice");
    if (selectedEntryPath === "backup") return $_("firstRun.shell.chooseBackups");
    return $_("firstRun.shell.continue");
  }

  function continueFromEntry() {
    const choice = ENTRY_CHOICES.find((item) => item.path === selectedEntryPath) ?? ENTRY_CHOICES[0];
    setFirstRunPath(choice.path, choice.step);
  }

  /* The rail lists only the steps the chosen path visits. Sync and restore bring the library with
     them, so they end on Trackers (Add titles shows only when the library came back empty); their
     middle step is named after what it does. Until a path is chosen it shows the full fresh path. */
  let progress = $derived.by(() => {
    const path = firstRun.step === "theme" || firstRun.step === "entry" ? null : firstRun.path;
    const middle = path === "sync"
      ? { label: "syncStep", icon: Stack, steps: ["sync"] }
      : path === "backup"
        ? { label: "restoreStep", icon: Stack, steps: ["backup", "sources"] }
        : { label: "setup", icon: Stack, steps: ["sync", "backup", "sources"] };
    const showLibrary = path === null || path === "fresh" || firstRun.step === "discover";
    return [
      { label: "appearance", icon: PaintBrush, steps: ["theme"] },
      { label: "data", icon: FolderOpen, steps: ["entry"] },
      middle,
      { label: "trackers", icon: Link, steps: ["trackers"] },
      ...(showLibrary ? [{ label: "library", icon: Compass, steps: ["discover", "complete"] }] : []),
    ];
  });

  let activeProgressIndex = $derived(progress.findIndex((item) => item.steps.includes(firstRun.step)));
  let comicCount = $derived(comicLibraryCount ?? store.libraryMangaSnapshot.length);
  let libraryCount = $derived(comicCount + store.books.length + novelLibraryCount);
  let hasLibraryContent = $derived(libraryCount > 0);
  $effect(() => {
    novelLibraryRetry;
    store.contentSetupVersion;
    firstRun.backupRestored;
    firstRun.step;
    const scope = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl,
    };
    let cancelled = false;
    novelLibraryCheck = "loading";
    void loadNovelLibraryState(scope).then((state) => {
      if (!cancelled) {
        novelLibraryCount = state.entries.length;
        novelLibraryCheck = "ready";
      }
    }).catch((error) => {
      if (!cancelled) {
        novelLibraryCount = 0;
        novelLibraryCheck = "error";
        console.warn("First-run library readiness could not be loaded.", error);
      }
    });
    void countComicLibrary()
      .then((count) => { if (!cancelled && count !== null) comicLibraryCount = count; })
      .catch(() => {});
    return () => { cancelled = true; };
  });

  function focusStepHeading(step: FirstRunStep) {
    void tick().then(() => {
      if (firstRun.step === step) stepRoot?.querySelector<HTMLHeadingElement>("h1")?.focus();
    });
  }

  /* A step reached from Welcome mounts a frame late; its heading takes focus once it is there. */
  let headingFocusWaiting: FirstRunStep | null = null;

  $effect(() => {
    const step = firstRun.step;
    backupWorkflow;
    if (!untrack(() => stepMountReady)) {
      headingFocusWaiting = step;
      return;
    }
    focusStepHeading(step);
  });

  $effect(() => {
    if (!stepMountReady || headingFocusWaiting === null) return;
    const step = headingFocusWaiting;
    headingFocusWaiting = null;
    focusStepHeading(step);
  });

  function goBack() {
    const step = firstRun.step;
    if (step === "entry") return setFirstRunStep("theme");
    if (["sync", "backup"].includes(step)) return setFirstRunStep("entry");
    if (step === "sources") return setFirstRunStep(firstRun.path === "backup" ? "backup" : "entry");
    if (step === "trackers") {
      if (firstRun.path === "sync") return setFirstRunStep("sync");
      if (firstRun.path === "backup") return setFirstRunStep(firstRun.backupNeedsSources === false ? "backup" : "sources");
      return setFirstRunStep("sources");
    }
    if (step === "discover") return setFirstRunStep("trackers");
    if (step === "complete") return setFirstRunStep(hasLibraryContent ? "trackers" : "discover");
  }

  /* Same rule as the original app: a library that already has titles (synced, restored or added)
     skips Add titles. */
  function finishTrackers() {
    setFirstRunStep(hasLibraryContent ? "complete" : "discover");
  }

  function updateBackupReadiness(next: FirstRunBackupReadiness) {
    if (next.ready) {
      contentType = next.contentType;
      firstRun = updateFirstRunState(firstRun, {
        backupRestored: true,
        backupNeedsSources: next.requiresSources !== false,
        backupSourceTypes: next.sourceTypes?.length ? next.sourceTypes : [next.contentType],
        sourceContentType: next.contentType,
      });
      persistFirstRun();
    } else if (next.hasSelection && firstRun.backupRestored) {
      firstRun = updateFirstRunState(firstRun, { backupRestored: undefined, backupNeedsSources: undefined, backupSourceTypes: undefined });
      persistFirstRun();
    }
  }

  async function handleBackupRestored(next: { hasLibrary: boolean; needsSourceKinds: ContentType[]; sourceTypes: ContentType[] }) {
    const sourceTypes: ContentType[] = next.sourceTypes.length > 0 ? next.sourceTypes : ["manga"];
    // The restore installs the backup's own repositories and extensions; the kinds it needed are
    // measured before that, so only the ones still without an installed extension are asked for.
    let missing = next.needsSourceKinds;
    if (missing.length > 0) {
      try {
        await sourcesWorkflow.hydrate();
        missing = missing.filter((kind) => !sourcesWorkflow.isReady(kind));
      } catch {}
    }
    updateBackupReadiness({
      ready: true,
      hasSelection: true,
      contentType: sourceTypes[0],
      requiresSources: missing.length > 0,
      sourceTypes,
    });
    setFirstRunStep(missing.length > 0 ? "sources" : "trackers");
  }

  /** Leaves a setup started from Settings: the app stays as it was and Settings opens again. */
  function cancelSetup() {
    firstRun = completeFirstRunState(firstRun);
    persistFirstRun();
    setSettingsOpen(true);
    onComplete();
  }

  /** Leaves setup when the server did not answer, or the app holds data: the app opens as it is. */
  function skipSetup() {
    firstRun = completeFirstRunState(firstRun);
    persistFirstRun();
    onComplete();
  }

  function finish() {
    if (novelLibraryCheck !== "ready") return;
    firstRun = completeFirstRunState(firstRun);
    persistFirstRun();
    if (comicCount === 0) {
      setLibrarySection("books");
    } else if (store.books.length === 0 && !hasNovelLibraryContent) {
      setLibrarySection("comics");
    }
    setNavPage("library");
    onComplete();
  }

</script>


<FirstRunShell
  progress={progress.map((item) => ({ label: $_(`firstRun.shell.${item.label}`) }))}
  {activeProgressIndex}
  step={firstRun.step}
  complete={firstRun.step === "complete"}
  welcome={welcomeVisible}
  subtitle={$_("firstRun.shell.initialSetup")}
  progressLabel={$_("firstRun.shell.setupProgress")}
  cancel={firstRun.step === "complete" ? undefined : firstRun.cancellable
    ? { label: $_("firstRun.shell.cancel"), onCancel: cancelSetup }
    : (serverUnavailable || skippable ? { label: $_("firstRun.shell.skip"), onCancel: skipSetup } : undefined)}
  notice={serverNotice && !firstRun.cancellable ? $_("firstRun.shell.serverUnavailable") : undefined}
>
  {#if welcomeVisible}
    <article class="first-run-page first-run-page--welcome" data-page="welcome" use:enterScene out:leaveScene={{ direction: 1 }}>
      <div class="welcome-inner">
        <div class="welcome-persp" aria-hidden="true">
          <div class="welcome-wall">
            {#each WELCOME_WALL_COLUMNS as col, colIndex (colIndex)}
              <div class="welcome-colm" class:is-even={colIndex % 2 === 1}>
                {#each col as tile (tile.key)}
                  <span class="welcome-cover fr-toned-cover" style:--d={tile.delay} style:--cover-hue={tile.hue}>
                    <img src={tile.src} alt="" loading="eager" decoding="async" />
                  </span>
                {/each}
              </div>
            {/each}
          </div>
        </div>
        <div class="welcome-hush" aria-hidden="true"></div>
        <div class="welcome-sweep" aria-hidden="true"></div>

        <div class="welcome-copy">
          <div class="welcome-bloom">
            <span class="welcome-ring" aria-hidden="true"></span>
            <span class="welcome-ring" aria-hidden="true"></span>
            <span class="welcome-mark"><EpigraphMark size={84} /></span>
          </div>
          <FirstRunTitle text={$_("firstRun.welcome.title")} effect="focus" />
          <p data-enter style:--enter-index={6}>{$_("firstRun.welcome.lede")}</p>
          <div class="welcome-actions" data-enter style:--enter-index={9}>
            <button class="fr-btn fr-btn--primary fr-btn--large welcome-start" type="button" onclick={startWelcome}>
              {$_("firstRun.welcome.getStarted")}<CaretRight size={14} />
            </button>
            <button class="welcome-backup-link" type="button" onclick={startBackupFromWelcome}>
              {$_("firstRun.welcome.haveBackup")}
            </button>
          </div>
        </div>

        <footer class="welcome-foot" data-enter style:--enter-index={12}>
          <label class="welcome-lang">
            <GlobeHemisphereWest size={14} weight="regular" aria-hidden="true" />
            <select
              aria-label={$_("settings.general.appLanguage.label")}
              value={store.settings.appLanguage}
              onchange={handleWelcomeLanguageChange}
            >
              {#each APP_LANGUAGE_OPTIONS as option (option.code)}
                <option value={option.code}>
                  {appLanguageLabel(option.code, resolveAppLocale(store.settings.appLanguage), $_("settings.general.appLanguage.system"))}
                </option>
              {/each}
            </select>
            <CaretDown size={14} aria-hidden="true" />
          </label>
          {#if appVersion}<span class="welcome-version">{$_("firstRun.version", { values: { version: appVersion } })}</span>{/if}
        </footer>
      </div>
    </article>
  {:else}
  {#each mountedVisits as visit (visit)}
  <article class="first-run-page" data-page={firstRun.step} out:leaveScene={{ direction }}>
    <div class="first-run-page-inner" bind:this={stepRoot} use:enterScene={{ direction }} class:is-complete={firstRun.step === "complete"}>
      {#if firstRun.step === "theme"}
        <FirstRunThemeStage />
        <div class="fr-footer theme-footer">
          <button class="fr-btn" type="button" onclick={showWelcome}><CaretLeft size={16} />{$_("firstRun.shell.back")}</button>
          <span>{$_("firstRun.theme.footer")}</span>
          <button class="fr-btn fr-btn--primary" type="button" onclick={() => setFirstRunStep("entry")}>{$_("firstRun.shell.continue")}</button>
        </div>

      {:else if firstRun.step === "entry"}
        <FirstRunEntryStage bind:selected={selectedEntryPath} />
        <div class="fr-footer"><button class="fr-btn" type="button" onclick={goBack}><CaretLeft size={16} />{$_("firstRun.shell.back")}</button><span class="fr-spacer"></span><button class="fr-btn fr-btn--primary" type="button" onclick={continueFromEntry}>{entryContinueLabel()}</button></div>

      {:else if firstRun.step === "sync"}
        <FirstRunSyncStep
          profileId={store.runtimeResolvedLocalProfileId ?? store.settings.defaultLocalProfileId}
          startWithPhone
          advanceWhenReady
          onBack={goBack}
          onContinue={() => setFirstRunStep("trackers")}
          onSkip={() => setFirstRunPath("fresh", "sources")}
        />

      {:else if firstRun.path === "backup" && (firstRun.step === "backup" || firstRun.step === "sources")}
        {#if firstRun.step === "backup"}
          {#if firstRun.backupRestored}
            <FirstRunTitle text={$_("ui_backupRestored")} />
            <p class="setup-status" data-enter><Check size={16} />{$_("ui_backupRestored")}</p>
            <div class="fr-footer">
              <button class="fr-btn" type="button" onclick={goBack}><CaretLeft class="fr-arrow-back" size={16} />{$_("firstRun.shell.back")}</button>
              <span class="fr-spacer"></span>
              <button class="fr-btn fr-btn--primary" type="button" onclick={() => setFirstRunStep(firstRun.backupNeedsSources === false ? "trackers" : "sources")}>{$_("firstRun.shell.continue")}</button>
            </div>
          {:else if backupWorkflow}
            <div class="late-step" use:joinScene>
              <FirstRunBackupStep
                workflow={backupWorkflow}
                onBack={goBack}
                onDefer={() => setFirstRunPath("fresh", "sources")}
                onRestored={handleBackupRestored}
              />
            </div>
          {:else}
            <FirstRunTitle text={$_("firstRun.backup.selectTitle")} />
            <span class="loading-dot" role="status" aria-label={$_("ui_loading")}></span>
            <div class="fr-footer"><button class="fr-btn" type="button" onclick={goBack}><CaretLeft class="fr-arrow-back" size={16} />{$_("firstRun.shell.back")}</button></div>
          {/if}
        {:else}
          <FirstRunSourcesStep
            workflow={sourcesWorkflow}
            requiredKinds={firstRun.backupSourceTypes?.length ? firstRun.backupSourceTypes : [contentType]}
            onBack={goBack}
            onContinue={() => setFirstRunStep("trackers")}
          />
        {/if}

      {:else if firstRun.step === "sources"}
        <FirstRunSourcesStep
          workflow={sourcesWorkflow}
          requiredKinds={[]}
          onBack={goBack}
          onContinue={() => setFirstRunStep("trackers")}
          onSkip={() => setFirstRunStep("trackers")}
        />

      {:else if firstRun.step === "trackers"}
        <FirstRunTrackersStep workflow={trackersWorkflow} onBack={goBack} onContinue={finishTrackers} />

      {:else if firstRun.step === "discover"}
        {#key discoveryScopeKey}
        <FirstRunDiscoverStep
          onBack={goBack}
          onCoverAdded={(src, title) => { selectedCovers = [{ src, title }, ...selectedCovers.filter((cover) => cover.src !== src)].slice(0, FAN_ORDER.length); }}
          onCoverRemoved={(src) => { selectedCovers = selectedCovers.filter((cover) => cover.src !== src); }}
          onContinue={() => setFirstRunStep("complete")}
        />
        {/key}

      {:else}
        <div class="complete">
          <div class="complete-fan" aria-hidden="true">
            <span class="complete-bloom"></span>
            {#each completeFan as card, idx (idx)}
              {@const sx = [-700, 520, -360, 0, 380, -620, 680][idx] ?? 0}
              {@const sy = [-420, -460, 420, -620, 380, 260, -120][idx] ?? 0}
              {@const sr = (idx % 2 ? 1 : -1) * (30 + idx * 14)}
              <span class="complete-fan-card" class:fr-toned-cover={card.hue !== null} style:--cover-hue={card.hue} style={`--offset:${idx - 3};--k:${idx};--sx:${sx}px;--sy:${sy}px;--sr:${sr}deg`}>
                <img src={card.src} alt="" loading="eager" decoding="async" />
              </span>
            {/each}
          </div>
          <FirstRunTitle text={$_("firstRun.shell.completeTitle")} effect="focus" />
          <p class="fr-lede complete-lede" data-enter>{libraryCount === 1
            ? $_("firstRun.shell.completeOnShelfOne")
            : libraryCount > 1
              ? $_("firstRun.shell.completeOnShelf", { count: libraryCount })
              : $_("firstRun.shell.completeLede")}</p>
          {#if novelLibraryCheck === "error"}
            <div class="fr-error" role="alert" data-enter>
              <span>{$_("shell.pageState.failedTitle")}</span>
              <button class="fr-link" type="button" onclick={() => { novelLibraryRetry += 1; }}>{$_("shell.pageState.retry")}</button>
            </div>
          {/if}
          <div class="complete-actions" data-enter>
            <button class="fr-btn fr-btn--primary fr-btn--large complete-action" type="button" disabled={novelLibraryCheck !== "ready"} aria-busy={novelLibraryCheck === "loading"} onclick={finish}>{$_("firstRun.shell.openLibrary")}<CaretRight class="fr-arrow-next" size={16} /></button>
          </div>
        </div>
      {/if}
    </div>
  </article>
  {/each}
  {/if}
</FirstRunShell>

<style>
  .first-run-page {
    position: absolute;
    inset: 0;
    overflow: auto;
    padding: 0 var(--first-run-gutter);
    scrollbar-width: none;
  }

  .first-run-page-inner {
    width: 100%;
    max-width: calc(1680px - 2 * var(--first-run-gutter));
    min-height: 100%;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
  }

  /* Loads after its page mounted; the wrapper only starts its entrance. */
  .late-step { display: contents; }
  .first-run-page-inner :global(h1) {
    max-width: 720px;
    margin: 12px 0 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: clamp(30px, 3cqw, 44px);
    font-weight: 600;
    line-height: 1.12;
    letter-spacing: -0.03em;
    outline: none;
    text-wrap: balance;
  }

  .first-run-page[data-page="complete"] { padding-bottom: 84px; overflow: visible; }
  .first-run-page[data-page="discover"] { padding-top: 3cqh; }
  .first-run-page:is([data-page="theme"], [data-page="entry"]) { padding-top: 4cqh; }
  .first-run-page:is([data-page="theme"], [data-page="entry"]) .first-run-page-inner :global(h1) { margin-top: 8px; }
  .first-run-page:is([data-page="discover"], [data-page="sources"]) .first-run-page-inner { height: 100%; }

  @container (width < 1180px) or (height < 800px) {
    .first-run-page[data-page="complete"] { padding-bottom: 64px; }
    .complete :global(h1) { margin-top: 10px; font-size: clamp(28px, 3.2cqw, 38px); }
    .complete-lede { margin-bottom: 22px; }
    .first-run-page-inner :global(h1) { margin-top: 6px; font-size: clamp(26px, 2.8cqw, 34px); }
  }

  @container (width < 1180px) {
    /* The pairing notice floats below the step rail above the single-column layout. */
    .first-run-page[data-page="sync"] { padding-top: var(--ep-tb-h, 44px); }
    .first-run-page:is([data-page="backup"], [data-page="trackers"]) .first-run-page-inner {
      max-width: clamp(493px, 62cqw, 580px);
      margin-inline: auto;
    }
    /* The content narrows to one column; the actions stay on the page margins. */
    .first-run-page:is([data-page="backup"], [data-page="trackers"], [data-page="sources"]) :global(.fr-footer) {
      margin-inline: calc((100% - 100cqw + 2 * var(--first-run-gutter)) / 2);
    }
  }

  @container (width < 1140px) {
    .first-run-page[data-page="sources"] .first-run-page-inner {
      max-width: clamp(527px, 66cqw, 620px);
      margin-inline: auto;
    }
  }

  /* Fixed to the scaled shell (its transform makes it the containing block),
     so the exiting welcome keeps the whole window while the theme step's
     top bar and stepper come in, instead of being pushed down and shrunk. */
  .first-run-page--welcome {
    position: fixed;
    padding: 0;
    background: transparent;
    overflow: hidden;
  }
  .welcome-inner {
    position: relative;
    isolation: isolate;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 0 var(--first-run-gutter);
    display: grid;
    grid-template-rows: 64px minmax(0, 1fr) 84px;
    place-items: center;
    text-align: center;
    overflow: hidden;
  }
  .welcome-persp {
    position: absolute;
    inset: 0;
    z-index: -1;
    perspective: 1400px;
    perspective-origin: 50% 30%;
    pointer-events: none;
    overflow: hidden;
  }
  .welcome-wall {
    position: absolute;
    inset: -30% -18% -10%;
    display: grid;
    grid-template-columns: repeat(9, 1fr);
    gap: 2.2cqw;
    transform: rotateX(38deg) rotateZ(-14deg) translateY(-6%);
    transform-style: preserve-3d;
    animation: welcome-wall-in 1.4s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  .welcome-colm {
    display: flex;
    flex-direction: column;
    gap: 2.2cqw;
    animation: welcome-drift 70s steps(2100) infinite alternate;
  }
  .welcome-colm.is-even {
    animation-direction: alternate-reverse;
    margin-top: -9cqw;
  }
  .welcome-cover {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: var(--ep-radius-cover);
    overflow: hidden;
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
    opacity: 0.42;
    animation: welcome-cov-in 0.7s calc(var(--d, 0) * 20ms) ease-out both;
  }
  .welcome-cover img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .welcome-cover::after,
  .complete-fan-card::after {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--ep-fr-cover-tint, transparent);
    mix-blend-mode: color;
  }
  .welcome-hush {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background:
      linear-gradient(to bottom, color-mix(in oklch, var(--ep-bg-base) 75%, transparent), transparent 11%),
      radial-gradient(ellipse 42% 48% at 50% 50%, color-mix(in oklch, var(--ep-bg-base) 94%, transparent) 25%, color-mix(in oklch, var(--ep-bg-base) 50%, transparent) 70%, color-mix(in oklch, var(--ep-bg-base) 15%, transparent));
  }
  .welcome-sweep {
    position: absolute;
    inset: 0 auto 0 0;
    width: 260%;
    z-index: -1;
    pointer-events: none;
    background: linear-gradient(105deg, transparent 38%, color-mix(in oklch, var(--ep-accent) 16%, transparent) 48%, transparent 58%);
    mix-blend-mode: screen;
    animation: welcome-sweep 1.8s 0.5s cubic-bezier(0.5, 0, 0.3, 1) both;
  }
  .welcome-copy {
    grid-row: 2;
    position: relative;
    z-index: 1;
    width: min(620px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .welcome-bloom {
    position: relative;
    width: 84px;
    height: 84px;
    display: grid;
    place-items: center;
  }
  .welcome-mark {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    animation: welcome-mark 0.7s 0.1s cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
  }
  .welcome-ring {
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    border: 1.5px solid var(--ep-accent);
    opacity: 0;
    animation: welcome-ring 1.3s 0.35s ease-out both;
  }
  .welcome-ring + .welcome-ring {
    animation-delay: 0.55s;
  }
  .welcome-copy :global(h1) {
    max-width: 720px;
    margin: 34px 0 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: clamp(38px, 4cqw, 58px);
    font-weight: 600;
    line-height: 1.12;
    letter-spacing: -0.03em;
    text-wrap: balance;
  }
  .welcome-copy p {
    max-width: 44ch;
    margin: 16px auto 0;
    color: var(--ep-ink-2);
    font-size: 16px;
    line-height: 25px;
    text-wrap: balance;
  }
  .welcome-actions {
    margin-top: 38px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
  }
  .welcome-start {
    box-shadow: 0 14px 40px -12px var(--ep-accent);
  }
  .welcome-backup-link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-2);
    font-family: var(--ep-font-ui);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    cursor: pointer;
    transition: var(--fr-press);
  }
  .welcome-backup-link:active { scale: var(--ep-press); transition-duration: 90ms; }
  .welcome-backup-link:hover {
    color: var(--ep-ink-1);
  }
  .welcome-backup-link:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 3px;
    border-radius: var(--ep-radius-sm);
  }
  .welcome-foot {
    position: absolute;
    right: var(--first-run-gutter);
    bottom: 32px;
    left: var(--first-run-gutter);
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .welcome-lang {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 8px 0 10px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-hover);
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: 500;
  }
  .welcome-lang:hover { background: var(--ep-pressed); }
  .welcome-lang :global(svg) {
    flex: none;
    color: var(--ep-ink-3);
  }
  .welcome-lang select {
    appearance: none;
    border: 0;
    outline: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    padding: 0;
    field-sizing: content;
    cursor: pointer;
  }
  .welcome-lang select option {
    background: var(--ep-bg-overlay);
    color: var(--ep-ink-1);
  }
  .welcome-version {
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }
  @keyframes welcome-wall-in { from { transform: rotateX(62deg) rotateZ(-14deg) translateY(14%); opacity: 0; } }
  @keyframes welcome-cov-in { from { opacity: 0; transform: translateZ(-120px); } }
  @keyframes welcome-drift { to { transform: translateY(-22cqw); } }
  @keyframes welcome-sweep { from { transform: translateX(-73.85%); } to { transform: translateX(24.6%); } }
  @keyframes welcome-mark { from { transform: translateY(16px) scale(0.6); opacity: 0; } }
  @keyframes welcome-ring { 0% { opacity: 0.6; transform: scale(0.8); } 100% { opacity: 0; transform: scale(2.4); } }
  @keyframes complete-land { from { opacity: 0; transform: translate(var(--sx, 0px), var(--sy, 0px)) rotate(var(--sr, 0deg)) scale(0.5); } }
  @keyframes complete-bloom { from { opacity: 0; scale: 0.3; } }
  @keyframes complete-breathe { to { opacity: 0.7; scale: 1.06; } }

  .setup-status { display: flex; align-items: center; gap: 8px; margin: 12px 0 20px; color: var(--ep-ok); font-size: 12px; }

  .complete {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
  }
  .complete :global(h1) { position: relative; z-index: 20; max-width: none; margin-top: 18px; font-size: clamp(34px, 3.6cqw, 50px); }
  .complete-lede { max-width: none; margin: 12px auto 30px; }
  .complete-fan {
    --cw: min(132px, calc((100cqh - 300px) * 0.34));
    position: relative;
    width: calc(var(--cw) * 5);
    max-width: 100%;
    height: calc(var(--cw) * 2.05);
  }
  .complete-bloom {
    position: absolute;
    left: 50%;
    top: 62%;
    width: 180%;
    aspect-ratio: 1.6;
    translate: -50% -50%;
    z-index: 0;
    pointer-events: none;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--ep-accent) 42%, transparent), color-mix(in oklch, var(--ep-accent) 10%, transparent) 50%, transparent);
    animation: complete-bloom 1.2s 0.4s cubic-bezier(0.16, 1, 0.3, 1) both, complete-breathe 5s 1.6s steps(150) infinite alternate;
  }
  .complete-fan-card {
    position: absolute;
    left: 50%;
    bottom: calc(var(--cw) * 0.5);
    width: var(--cw);
    aspect-ratio: 2 / 3;
    margin-left: calc(var(--cw) / -2);
    border-radius: 8px;
    overflow: hidden;
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
    transform-origin: 50% 300%;
    transform: rotate(calc(var(--offset) * 7deg));
    z-index: calc(10 - abs(var(--offset)));
    animation: complete-land 0.8s calc(0.08s + var(--k, 0) * 50ms) cubic-bezier(0.16, 1, 0.3, 1) both;
    transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .complete-fan-card:hover {
    transform: rotate(calc(var(--offset) * 7deg)) translateY(-10px);
  }
  .complete-fan-card img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .complete-action { box-shadow: none; }
  .complete-actions { display: flex; align-items: center; justify-content: center; gap: 8px; }

  @keyframes complete-draw { to { stroke-dashoffset: 0; } }
  @keyframes complete-halo { from { transform: scale(1); opacity: .4; } to { transform: scale(1.8); opacity: 0; } }

  @media (max-width: 560px) {
    .first-run-page { padding-inline: 16px; }
    .welcome-inner { padding-inline: 18px; }
    .welcome-copy :global(h1) { font-size: 38px; }
    .welcome-copy p { font-size: 13px; }
  }

  @media (max-height: 700px) {
    .welcome-bloom { width: 68px; height: 68px; }
    .welcome-mark :global(img) { height: 68px !important; }
    .welcome-copy :global(h1) { margin-top: 22px; font-size: clamp(32px, 3.6cqw, 46px); }
    .welcome-copy p { margin-top: 12px; font-size: 14.5px; line-height: 22px; }
    .welcome-actions { margin-top: 24px; gap: 14px; }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-wall,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-colm,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-cover,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-sweep,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-mark,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-ring,
    :global(html:not([data-epigraph-reduced-motion="false"])) .complete-fan-card,
    :global(html:not([data-epigraph-reduced-motion="false"])) .complete-bloom { animation: none !important; transition: none !important; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-wall,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-colm,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-cover,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-sweep,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-mark,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-ring,
  :global(html[data-epigraph-reduced-motion="true"]) .complete-fan-card,
  :global(html[data-epigraph-reduced-motion="true"]) .complete-bloom { animation: none !important; transition: none !important; }
</style>
