<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import FirstRunDependencies from "./FirstRunDependencies.svelte";
  import type { MangaRestoreChoices } from "../../lib/backup/mangaRestoreDependencies";
  import {
    Archive,
    ArrowClockwise,
    ArrowLeft,
    ArrowRight,
    CheckCircle,
    FileArchive,
    Files,
    FolderOpen,
    GitMerge,
    Trash,
    WarningCircle,
  } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { operationError, restoreNote } from "../../lib/i18n/operationPresentation";
  import { arrive, countUp } from "../../lib/motion/firstRunMotion";
  import { setupCovers } from "./setupCovers";
  import FirstRunTitle from "./FirstRunTitle.svelte";
  import type {
    BackupSourceKind,
    BackupWorkflow,
    BackupWorkflowFile,
  } from "../../lib/backup/backupWorkflow";

  type RestoredResult = {
    hasLibrary: boolean;
    needsSourceKinds: BackupSourceKind[];
    sourceTypes: BackupSourceKind[];
  };

  interface Props {
    workflow: BackupWorkflow & { warnings?(): Record<string, string[]>; setMangaChoices?(choices: MangaRestoreChoices, inputKey?: string): void };
    picker?: () => Promise<File[]>;
    onBack?: () => void;
    onDefer?: () => void;
    onRestored?: (result: RestoredResult) => void;
  }

  let {
    workflow,
    picker,
    onBack = () => {},
    onDefer = () => {},
    onRestored = () => {},
  }: Props = $props();

  let fileInput = $state<HTMLInputElement>();
  let files = $state<BackupWorkflowFile[]>([]);
  let view = $state<"select" | "review">("select");
  let working = $state(false);
  let installingDependencies = $state(false);
  let dependencies = $state<ReturnType<typeof FirstRunDependencies>>();
  let mangaChoices = $state<Record<string, MangaRestoreChoices>>({});
  let cancellationRequested = $state(false);
  let detached = false;
  onDestroy(() => {
    detached = true;
    workflow.detach();
  });

  function cancelRestore() {
    workflow.requestCancel();
    cancellationRequested = true;
  }
  let restoreError = $state<unknown>(null);
  let restoreWarnings = $state<string[]>([]);
  let completedResult = $state<RestoredResult | null>(null);
  let summary = $derived(workflow.summarize(files));
  // Per-file counts double up what several backups share; the dependency list is what gets installed.
  let dependencyCounts = $state<{ repositories: number; extensions: number } | null>(null);
  let repositoryTotal = $derived(dependencyCounts?.repositories ?? summary.repositoryCount);
  let extensionTotal = $derived(dependencyCounts?.extensions ?? summary.extensionCount);
  // The same note from many titles is shown once, with how many it affected.
  let warningNotes = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const warning of restoreWarnings) {
      const note = restoreNote(warning, $_);
      counts.set(note, (counts.get(note) ?? 0) + 1);
    }
    return [...counts].map(([note, count]) => ({ note, count }));
  });
  let readyFiles = $derived(files.filter((file) => file.status === "ready"));
  let restoreProgress = $derived(
    readyFiles.length === 0
      ? 0
      : readyFiles.reduce((sum, file) => sum + file.restoreProgress, 0) / readyFiles.length,
  );

  async function addFiles(selected: readonly File[]) {
    if (selected.length === 0) return;
    working = true;
    restoreError = null;
    try {
      files = await workflow.inspectFiles(selected, files);
    } finally {
      working = false;
    }
  }

  async function chooseFiles() {
    if (picker) {
      await addFiles(await picker());
      return;
    }
    fileInput?.click();
  }

  async function onInputChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    await addFiles(Array.from(input.files ?? []));
    input.value = "";
  }

  function removeFile(key: string) {
    files = files.filter((file) => file.key !== key);
  }

  function reviewImport() {
    if (working || readyFiles.length === 0) return;
    restoreError = null;
    view = "review";
  }

  async function restoreAll() {
    if (working || readyFiles.length === 0) return;
    working = true;
    restoreError = null;
    try {
      installingDependencies = true;
      await dependencies?.installAll();
      installingDependencies = false;
      if (detached) return;
      await workflow.restoreFiles(files);
      if (detached) return;
      files = [...files];
      completedResult = {
        hasLibrary: summary.workCount > 0,
        needsSourceKinds: summary.needsSourceKinds,
        sourceTypes: summary.libraryKinds.filter((kind): kind is BackupSourceKind => kind === "manga" || kind === "novels"),
      };
      restoreWarnings = Object.values(workflow.warnings?.() ?? {}).flat();
      if (restoreWarnings.length === 0) onRestored(completedResult);
      else revealRestoreNotes();
    } catch (error) {
      files = [...files];
      restoreError = error;
    } finally {
      installingDependencies = false;
      working = false;
    }
  }

  let restoreNotes = $state<HTMLElement | null>(null);

  /* The notes sit under the review, below the fold on a short window; the heading already says the
     import is done, and the notes come into view above the footer. */
  async function revealRestoreNotes() {
    await tick();
    restoreNotes?.scrollIntoView?.({ block: "end", behavior: "smooth" });
  }

  function kindLabel(file: BackupWorkflowFile): string {
    if (file.kind === "manga") return "Mihon / Tachiyomi";
    if (file.kind === "novels-lnreader") return "LNReader";
    if (file.kind === "epigraph") return "Epigraph";
    return $_("firstRun.backup.unsupported");
  }

  function libraryKindsLabel(): string {
    const labels = summary.libraryKinds
      .filter((kind) => kind !== "app")
      .map((kind) => kind === "manga" ? $_("firstRun.backup.comics") : kind === "books" ? $_("firstRun.backup.books") : $_("firstRun.backup.novels"));
    return labels.length > 0 ? labels.join(", ") : $_("firstRun.backup.none");
  }

  const BACKUP_STREAM_COVERS = Object.values(setupCovers).slice(0, 8).map((cover, i) => ({
    ...cover,
    d: i,
    x: `${(i % 4) * 46 - 40}px`,
    r: `${(i % 3) * 6 - 6}deg`,
  }));
</script>

{#snippet backupFiles(editable: boolean)}
      <div class="backup-list" aria-live="polite">
        {#if files.length === 0}
          <div class="fr-empty">{$_("firstRun.backup.noFiles")}</div>
        {:else}
          {#each files as file (file.key)}
            <div class="fr-row backup-row" class:is-invalid={file.status === "invalid"} in:arrive>
              <span class="fr-mark">{#if file.status === "invalid"}<WarningCircle size={19} />{:else}<FileArchive size={19} />{/if}</span>
              <span class="fr-row-copy">
                <strong>{file.name}</strong>
                <small>{#if file.status === "inspecting"}<span class="inspecting" aria-label={$_("firstRun.backup.inspecting")}></span>{:else}{kindLabel(file)}{/if}</small>
                {#if file.error}<small class="file-error" role="alert">{operationError(file.cause ?? file.error, "outcomes.invalidBackup", $_)}</small>{/if}
              </span>
              {#if file.status === "ready"}<span class="tag" in:arrive>{$_("firstRun.backup.titleCount", { count: file.workCount })}</span>{/if}
              {#if editable}<button class="fr-link fr-link--quiet fr-link--danger" type="button" aria-label={$_("firstRun.backup.remove", { name: file.name })} onclick={() => removeFile(file.key)}><Trash size={16} /></button>{:else if file.status === "ready"}<CheckCircle size={15} aria-hidden="true" />{/if}
            </div>
          {/each}
        {/if}
      </div>
{/snippet}

{#snippet backupArt()}
    <div class="backup-art" aria-hidden="true" data-enter>
      <div class="backup-deck">
        <div class="backup-sheet backup-sheet--zip">
          <strong>.zip</strong>
          <span>LNReader</span>
        </div>
        <div class="backup-sheet backup-sheet--tachibk">
          <strong>.tachibk</strong>
          <span>Mihon · Tachiyomi</span>
        </div>
        <div class="backup-sheet backup-sheet--epb">
          <strong>.epb</strong>
          <span>Epigraph backup</span>
        </div>
        <div class="backup-stream">
          {#each BACKUP_STREAM_COVERS as item (item.src)}
            <img
              class="backup-fly-cover"
              src={item.src}
              alt=""
              style:--d={item.d}
              style:--x={item.x}
              style:--r={item.r}
            />
          {/each}
        </div>
      </div>
    </div>
{/snippet}

{#if view === "select"}
  <div class="backup-split">
    <div class="backup-col-main">
      <FirstRunTitle text={$_("firstRun.backup.selectTitle")} effect="glide" />
      <p class="fr-lede" data-enter>{$_("firstRun.backup.selectLede")}</p>
      <div class="upload-zone" data-enter data-spotlight>
        <span class="upload-icon"><Files size={22} aria-hidden="true" /></span>
        <div class="upload-copy">
          <strong>{$_("firstRun.backup.supportedApps")}</strong>
          <small>{$_("firstRun.backup.supportedFormats")}</small>
        </div>
        <button class="fr-btn fr-btn--primary" type="button" disabled={working} onclick={chooseFiles}>
          <FolderOpen size={15} /> {$_("firstRun.backup.select")}
        </button>
        <input bind:this={fileInput} class="native-file-input" type="file" multiple accept=".epigraphbk,.aethonbk,.tachibk,.proto,.gz,.zip" onchange={onInputChange} />
      </div>

      {@render backupFiles(true)}
    </div>

    {@render backupArt()}
  </div>

  <div class="fr-footer">
    <button class="fr-btn" type="button" onclick={onBack}><ArrowLeft class="fr-arrow-back" size={16} /> {$_("firstRun.backup.back")}</button>
    <span class="fr-spacer"></span>
    <button class="fr-btn" type="button" onclick={onDefer}>{$_("firstRun.backup.doLater")}</button>
    <button class="fr-btn fr-btn--primary" type="button" disabled={working || readyFiles.length === 0} onclick={reviewImport}>
      {$_("firstRun.backup.reviewImport")} <ArrowRight class="fr-arrow-next" size={16} />
    </button>
  </div>
{:else}
  <div class="backup-split">
  <div class="review" in:arrive>
  {#if completedResult}
    <FirstRunTitle text={$_("firstRun.backup.doneTitle")} />
    <p class="fr-lede">{$_("firstRun.backup.doneLede")}</p>
  {:else}
    <FirstRunTitle text={$_("firstRun.backup.reviewTitle")} />
    <p class="fr-lede">{$_("firstRun.backup.reviewLede")}</p>
  {/if}
  {#if !completedResult}
    {@render backupFiles(false)}
    <button class="fr-link fr-link--quiet" type="button" disabled={working} onclick={() => { view = "select"; }}>
      {$_("firstRun.backup.select")}
    </button>
  {/if}
  <div class="summary-strip">
    <div><strong aria-label={String(summary.workCount)} use:countUp={summary.workCount}></strong><span>{$_("firstRun.backup.titles")}</span></div>
    <div><strong aria-label={String(repositoryTotal)} use:countUp={repositoryTotal}></strong><span>{$_("firstRun.backup.repositories")}</span></div>
    <div><strong aria-label={String(extensionTotal)} use:countUp={extensionTotal}></strong><span>{$_("firstRun.backup.extensions")}</span></div>
    <div><strong aria-label={String(summary.conflictCount)} use:countUp={summary.conflictCount}></strong><span>{$_("firstRun.backup.conflicts")}</span></div>
  </div>

  <ul class="review-list">
    <li><CheckCircle size={20} /><strong>{$_("firstRun.backup.library")}</strong><span>{libraryKindsLabel()}</span></li>
    <li><Archive size={20} /><strong>{$_("firstRun.backup.dependencies")}</strong><span>{$_("firstRun.backup.dependencyCount", { repositories: repositoryTotal, extensions: extensionTotal })}</span></li>
    <li><GitMerge size={20} /><strong>{$_("firstRun.backup.merge")}</strong><span>{$_("firstRun.backup.overlapCount", { count: summary.conflictCount })}</span></li>
  </ul>

  {#if summary.conflictCount > 0}
    <details class="merge-decisions">
      <summary>{$_("firstRun.backup.mergeDecisions")}</summary>
      <div class="backup-list">
        {#each readyFiles.filter((file) => file.conflictCount > 0) as file (file.key)}
          <div class="fr-row backup-row"><span class="fr-mark"><GitMerge size={19} /></span><span class="fr-row-copy"><strong>{file.name}</strong><small>{$_("firstRun.backup.mergeRule", { count: file.conflictCount })}</small></span><span class="tag">{$_("firstRun.backup.reviewed")}</span></div>
        {/each}
      </div>
    </details>
  {/if}

  {#if readyFiles.some(file => file.libraryKinds.includes("manga") || file.libraryKinds.includes("novels"))}
    <FirstRunDependencies bind:this={dependencies} entries={readyFiles} choices={mangaChoices}
      disabled={working || completedResult !== null}
      onCounts={(counts) => { dependencyCounts = counts; }}
      onChoices={(key, choices) => {
        if (!workflow.setMangaChoices) throw Error("RESTORE_CHOICES_UNAVAILABLE");
        workflow.setMangaChoices(choices, key); mangaChoices[key] = choices;
      }} />
  {/if}

  {#if working || restoreProgress > 0}
    <div class="restore-progress" in:arrive>
      <div class="progress-copy"><span>{installingDependencies ? $_("firstRun.backup.installingDependencies") : restoreProgress >= 1 ? $_("firstRun.backup.restoreComplete") : $_("firstRun.backup.restoring")}</span><strong>{Math.round(restoreProgress * 100)}%</strong></div>
      <div class="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(restoreProgress * 100)} aria-label={$_("firstRun.backup.restoreProgress")}>
        <i class:is-done={restoreProgress >= 1} style:width={`${Math.round(restoreProgress * 100)}%`}></i>
      </div>
    </div>
  {/if}
  {#if restoreError}<div class="fr-error restore-error" role="alert"><WarningCircle size={18} /><span>{operationError(restoreError, "firstRun.backup.restoreError", $_)}</span></div>{/if}
  {#if restoreWarnings.length > 0}
    <div class="restore-progress restore-notes" role="status" bind:this={restoreNotes}><ul>{#each warningNotes as { note, count } (note)}<li>{note}{#if count > 1} <b class="note-count">({count})</b>{/if}</li>{/each}</ul></div>
  {/if}

  </div>
  {@render backupArt()}
  </div>

  <div class="fr-footer">
    <button class="fr-btn" type="button" disabled={working || completedResult !== null} onclick={() => view = "select"}><ArrowLeft class="fr-arrow-back" size={16} /> {$_("firstRun.backup.back")}</button>
    <span class="fr-spacer"></span>
    {#if working}
      <button class="fr-btn" type="button" disabled={cancellationRequested} onclick={cancelRestore}>{$_("ui_cancel")}</button>
    {/if}
    {#if completedResult && restoreWarnings.length > 0}
      <button class="fr-btn fr-btn--primary" type="button" onclick={() => { if (completedResult) onRestored(completedResult); }}>{$_("firstRun.sources.continue")} <ArrowRight class="fr-arrow-next" size={16} /></button>
    {:else}
      <button class="fr-btn fr-btn--primary" type="button" disabled={working || readyFiles.length === 0} onclick={restoreAll}><ArrowClockwise size={16} /> {$_("firstRun.backup.restoreAll")}</button>
    {/if}
  </div>
{/if}

<style>
  .backup-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: center;
    gap: 4cqw;
    padding: 12px 0;
  }
  .review { min-width: 0; }
  .backup-col-main { min-width: 0; display: flex; flex-direction: column; }
  .upload-zone {
    --fr-spot-x: 50%;
    --fr-spot-y: 50%;
    position: relative;
    isolation: isolate;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 16px;
    border-radius: var(--ep-radius-md);
    color: var(--ep-ink-2);
    background: color-mix(in srgb, var(--ep-ink-1) 4%, transparent);
    text-align: left;
  }
  .upload-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .upload-zone::before { content: ""; position: absolute; inset: 0; z-index: -1; background: radial-gradient(300px circle at var(--fr-spot-x) var(--fr-spot-y), color-mix(in srgb, var(--ep-accent) 12%, transparent), transparent 65%); opacity: 0; transition: opacity .35s; }
  .upload-zone:hover::before { opacity: 1; }
  .upload-icon { flex: none; color: var(--ep-accent); }
  .upload-zone strong { color: var(--ep-ink-1); font-size: 13px; font-weight: 500; }
  .upload-zone small { color: var(--ep-ink-3); font-size: 11.5px; }
  .backup-art {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 300px;
  }
  .backup-deck {
    position: relative;
    width: min(460px, 100%, calc((100cqh - 190px) * 1.04));
    aspect-ratio: 1 / 0.95;
  }
  .backup-sheet {
    position: absolute;
    left: 50%;
    top: 56%;
    width: 56%;
    aspect-ratio: 3 / 2.3;
    padding: 20px 22px;
    border-radius: var(--ep-radius-sheet);
    background: linear-gradient(160deg, var(--ep-bg-lift), var(--ep-bg-canvas));
    box-shadow: 0 -10px 40px -10px color-mix(in oklch, var(--ep-bg-base) 82%, transparent), inset 0 0 0 1px color-mix(in oklch, var(--ep-ink-1) 9%, transparent), var(--ep-shadow-cover);
    display: flex;
    flex-direction: column;
    gap: 6px;
    overflow: hidden;
  }
  .backup-sheet strong { color: var(--ep-ink-1); font-size: 22px; font-weight: 600; letter-spacing: -0.02em; line-height: 1; }
  .backup-sheet span { color: var(--ep-ink-3); font-size: 12px; }
  .backup-sheet--zip { transform: translate(-72%, -96%) rotate(-6deg); }
  .backup-sheet--tachibk { transform: translate(-50%, -66%) rotate(3deg); }
  .backup-sheet--epb {
    transform: translate(-28%, -34%) rotate(-1deg);
    background: linear-gradient(160deg, color-mix(in oklch, var(--ep-accent) 20%, var(--ep-bg-lift)), color-mix(in oklch, var(--ep-accent) 6%, var(--ep-bg-canvas)));
  }
  .backup-sheet--epb::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    height: 30%;
    background: linear-gradient(180deg, transparent, color-mix(in oklch, var(--ep-accent) 26%, transparent), transparent);
    animation: backup-scan 2.4s ease-in-out infinite;
    pointer-events: none;
  }
  .backup-stream {
    position: absolute;
    left: 58%;
    top: 40%;
    width: 0;
    height: 0;
    pointer-events: none;
  }
  .backup-fly-cover {
    position: absolute;
    width: 54px;
    aspect-ratio: 2 / 3;
    border-radius: var(--ep-radius-control-thumb);
    object-fit: cover;
    box-shadow: var(--ep-shadow-cover);
    opacity: 0;
    animation: backup-fly 3.6s calc(var(--d) * 0.45s) cubic-bezier(0.3, 0, 0.2, 1) infinite;
  }
  .backup-row {
    position: relative;
    overflow: hidden;
  }
  .backup-row::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    width: 30%;
    left: -30%;
    background: linear-gradient(90deg, transparent, color-mix(in oklch, var(--ep-accent) 16%, transparent), transparent);
    animation: backup-read 1.1s 0.35s ease-in-out both;
    pointer-events: none;
  }
  @keyframes backup-scan { from { top: -30%; } to { top: 100%; } }
  @keyframes backup-read { to { left: 100%; } }
  @keyframes backup-fly {
    0% { opacity: 0; transform: translate(0, 40px) scale(0.6) rotate(0); }
    15% { opacity: 1; }
    70% { opacity: 1; }
    100% { opacity: 0; transform: translate(var(--x), -220px) scale(1) rotate(var(--r)); }
  }
  .native-file-input { display: none; }
  .backup-list { display: grid; gap: 2px; margin-top: 10px; }
  @media (width < 1180px) {
    .backup-split { grid-template-columns: 1fr; }
    .backup-art { display: none; }
  }
  .backup-row.is-invalid .fr-mark { color: var(--ep-danger); background: color-mix(in srgb, var(--ep-danger) 12%, transparent); }
  .inspecting { display: inline-block; width: 110px; height: 10px; border-radius: 5px; vertical-align: middle; background: linear-gradient(90deg, var(--ep-pressed) 25%, color-mix(in srgb, var(--ep-ink-1) 14%, transparent) 50%, var(--ep-pressed) 75%); background-size: 300% 100%; animation: fr-shimmer 1.2s linear infinite; }
  .file-error { color: var(--ep-danger) !important; }
  .tag { padding: 4px 9px; border-radius: 8px; color: var(--ep-ink-2); background: var(--ep-pressed); font-size: 11px; font-weight: 700; }
  .review { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .summary-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .summary-strip > div { display: grid; gap: 4px; padding: 16px; border-radius: 16px; background: var(--ep-hover); }
  .summary-strip strong { color: var(--ep-ink-1); font-size: 26px; font-weight: 800; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
  .summary-strip span { color: var(--ep-ink-3); font-size: 12px; }
  .review-list { list-style: none; display: grid; margin: 16px 0 0; padding: 0; }
  .review-list li { min-height: 44px; display: grid; grid-template-columns: 24px 150px 1fr; align-items: center; gap: 10px; padding: 0 8px; color: var(--ep-ok); }
  .review-list strong { color: var(--ep-ink-1); font-size: 13px; }
  .review-list span { color: var(--ep-ink-3); font-size: 13px; }
  .merge-decisions { margin-top: 12px; color: var(--ep-ink-2); font-size: 13px; }
  .merge-decisions summary { padding: 4px 8px; color: var(--ep-accent); font-weight: 700; cursor: pointer; }
  .restore-progress { margin-top: 16px; padding: 14px; border-radius: 14px; background: var(--ep-hover); }
  .progress-copy { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 9px; color: var(--ep-ink-2); font-size: 12.5px; }
  .progress-copy strong { font-variant-numeric: tabular-nums; }
  .progress-track { height: 6px; overflow: hidden; border-radius: 999px; background: var(--ep-pressed); }
  .progress-track i { position: relative; display: block; height: 100%; overflow: hidden; border-radius: inherit; background: linear-gradient(90deg, color-mix(in srgb, var(--ep-accent) 60%, var(--ep-ok)), var(--ep-ok)); transition: width .5s var(--ep-ease-out); }
  .progress-track i::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--ep-ink-1) 40%, transparent), transparent); animation: backup-sheen 1.4s linear infinite; }
  .progress-track i.is-done::after { animation: none; opacity: 0; }
  .restore-error { margin: 14px 0 0; }
  /* Room for the sticky footer, so the last note is not hidden under it once scrolled into view. */
  .restore-notes { scroll-margin-bottom: 96px; }
  .restore-progress ul { margin: 0; padding-left: 18px; color: var(--ep-ink-2); font-size: 12.5px; }
  .note-count { color: var(--ep-ink-3); font-weight: 600; font-variant-numeric: tabular-nums; }
  @keyframes backup-bob { 50% { transform: translateY(-5px); } }
  @keyframes backup-sheen { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
  @media (max-width: 680px) {
    .summary-strip { grid-template-columns: repeat(2, 1fr); }
    .review-list li { grid-template-columns: 24px 100px 1fr; }
    .fr-footer { flex-wrap: wrap; }
  }
</style>
