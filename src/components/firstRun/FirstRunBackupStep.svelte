<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import FirstRunDependencies from "./FirstRunDependencies.svelte";
  import type { MangaRestoreChoices } from "../../lib/backup/mangaRestoreDependencies";
  import {
    CaretLeft,
    Check,
    Plus,
    WarningCircle,
    X,
  } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { operationError, restoreNote } from "../../lib/i18n/operationPresentation";
  import { restoredWorkCount, restoreStageProgress, type RestoreInstallProgress } from "../../lib/backup/restoreStageProgress";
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
  // A chosen file only gets its row once it was identified, and a large one takes a moment.
  let opening = $derived(working && !files.some((file) => file.status === "inspecting"));
  let readyFiles = $derived(files.filter((file) => file.status === "ready"));
  let installs = $state.raw<RestoreInstallProgress | null>(null);
  let restoredFraction = $derived(
    readyFiles.length === 0
      ? 0
      : readyFiles.reduce((sum, file) => sum + file.restoreProgress, 0) / readyFiles.length,
  );
  let restoreProgress = $derived(restoreStageProgress(installs, restoredFraction));
  // What is happening right now, so a slow step still shows it is moving.
  let progressDetail = $derived.by(() => {
    if (installingDependencies) {
      if (!installs?.current) return $_("firstRun.backup.preparing");
      return $_("firstRun.backup.installingItem", { name: installs.current, current: Math.min(installs.done + 1, installs.total), total: installs.total });
    }
    if (restoredFraction <= 0) return $_("firstRun.backup.preparing");
    // Only a comics backup reports work by work; the others move one part at a time.
    if (!readyFiles.every((file) => file.kind === "manga")) return "";
    const done = readyFiles.reduce((sum, file) => sum + restoredWorkCount(file.restoreProgress, file.workCount), 0);
    return done < summary.workCount
      ? $_("firstRun.backup.restoredCount", { current: done, total: summary.workCount })
      : $_("firstRun.backup.finishing");
  });

  async function addFiles(selected: readonly File[]) {
    if (selected.length === 0) return;
    working = true;
    restoreError = null;
    try {
      files = await workflow.inspectFiles(selected, files, (next) => { if (!detached) files = next; });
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

  /** A reading that failed, as when the server took too long, starts again without choosing the file again. */
  async function readAgain(entry: BackupWorkflowFile) {
    if (working) return;
    removeFile(entry.key);
    await addFiles([entry.file]);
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
      workflow.resumeCancelled();
      cancellationRequested = false;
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
      else revealAtEnd(() => restoreNotes);
    } catch (error) {
      files = [...files];
      restoreError = error;
      revealAtEnd(() => restoreProblem);
    } finally {
      installingDependencies = false;
      working = false;
    }
  }

  let restoreNotes = $state<HTMLElement | null>(null);

  let restoreProblem = $state<HTMLElement | null>(null);

  /* The notes and the error sit under the review, below the fold on a short window; they come into
     view above the footer. */
  async function revealAtEnd(target: () => HTMLElement | null) {
    await tick();
    target()?.scrollIntoView?.({ block: "end", behavior: "smooth" });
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

  function fileSummary(file: BackupWorkflowFile): string {
    const { app } = backupFormat(file.name);
    if (file.status !== "ready") return `${app} · ${kindLabel(file)}`;
    const parts = [app, $_("firstRun.backup.titleCount", { count: file.workCount })];
    if (file.repositoryCount > 1) parts.push(`${file.repositoryCount} ${$_("firstRun.backup.repositories")}`);
    return parts.join(" · ");
  }

  /* The card of a format counts what its backups hold once they are read. */
  function cardLabel(tag: string, fallback: string): string {
    const read = readyFiles.filter((file) => backupFormat(file.name).tag === tag);
    if (read.length === 0) return fallback;
    const count = read.reduce((sum, file) => sum + file.workCount, 0);
    return `${backupFormat(read[0].name).app} · ${$_("firstRun.backup.titleCount", { count })}`;
  }

  /* The chip and app on each backup row, from the file's extension. */
  function backupFormat(name: string): { tag: string; app: string } {
    const lower = name.toLowerCase();
    if (lower.endsWith(".epigraphbk") || lower.endsWith(".aethonbk") || lower.endsWith(".epb")) return { tag: "EPB", app: "Epigraph" };
    if (lower.endsWith(".zip")) return { tag: "LNR", app: "LNReader" };
    return { tag: "MIH", app: "Mihon" };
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
        {#each files as file (file.key)}
          <div class="fr-row backup-row" class:is-invalid={file.status === "invalid"} class:is-reading={file.status === "inspecting"} in:arrive>
            <span class="backup-format" aria-hidden="true">{#if file.status === "invalid"}<WarningCircle size={15} />{:else}{backupFormat(file.name).tag}{/if}</span>
            <span class="fr-row-copy">
              <strong>{file.name}</strong>
              <small>{fileSummary(file)}</small>
              {#if file.error}<small class="file-error" role="alert">{operationError(file.cause ?? file.error, "outcomes.invalidBackup", $_)}</small>{/if}
            </span>
            {#if file.status === "inspecting"}<span class="backup-read"><span class="fr-spinner" aria-hidden="true"></span>{$_(file.waitingForServer ? "firstRun.backup.waitingServer" : "firstRun.backup.inspecting")}</span>
            {:else if file.status === "invalid" && file.kind && editable}<button class="fr-link" type="button" disabled={working} onclick={() => readAgain(file)}>{$_("firstRun.sources.retry")}</button>
            {:else if file.status === "ready"}<span class="backup-read" in:arrive><Check size={14} weight="bold" />{$_("firstRun.backup.read")}</span>{/if}
            {#if editable}<button class="fr-link fr-link--quiet backup-remove" type="button" aria-label={$_("firstRun.backup.remove", { name: file.name })} disabled={working} onclick={() => removeFile(file.key)}><X size={15} /></button>{/if}
          </div>
        {/each}
      </div>
{/snippet}

{#snippet backupArt()}
    <div class="backup-art" aria-hidden="true" data-enter>
      <div class="backup-deck">
        <div class="backup-sheet backup-sheet--zip">
          <strong>.zip</strong>
          <span>{cardLabel("LNR", "LNReader")}</span>
        </div>
        <div class="backup-sheet backup-sheet--tachibk">
          <strong>.tachibk</strong>
          <span>{cardLabel("MIH", "Mihon · Tachiyomi")}</span>
        </div>
        <div class="backup-sheet backup-sheet--epb">
          <strong>.epb</strong>
          <span>{cardLabel("EPB", "Epigraph")}</span>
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
      <div class="backup-files" data-enter>
        <div class="fr-section-label">{$_("firstRun.backup.backupsLabel")}</div>
        {@render backupFiles(true)}
        <button class="fr-link backup-add" type="button" disabled={working} onclick={chooseFiles}>{#if opening}<span class="fr-spinner" aria-hidden="true"></span>{$_("firstRun.backup.inspecting")}{:else}<Plus size={14} />{files.length ? $_("firstRun.backup.addAnother") : $_("firstRun.backup.add")}{/if}</button>
        <input bind:this={fileInput} class="native-file-input" type="file" multiple accept=".epigraphbk,.aethonbk,.tachibk,.proto,.gz,.zip" onchange={onInputChange} />
      </div>
    </div>

    {@render backupArt()}
  </div>

  <div class="fr-footer">
    <button class="fr-btn" type="button" onclick={onBack}><CaretLeft class="fr-arrow-back" size={16} /> {$_("firstRun.backup.back")}</button>
    <span class="fr-spacer"></span>
    <button class="fr-btn" type="button" onclick={onDefer}>{$_("firstRun.backup.doLater")}</button>
    <button class="fr-btn fr-btn--primary" type="button" disabled={working || readyFiles.length === 0} onclick={reviewImport}>
      {$_("firstRun.backup.reviewImport")}
    </button>
  </div>
{:else}
  <div class="backup-split">
  <div class="review" in:arrive>
  {#if completedResult}
    <FirstRunTitle text={$_("firstRun.backup.doneTitle")} />
    {#if restoreWarnings.length > 0}<p class="fr-lede">{$_("firstRun.backup.doneLede")}</p>{/if}
  {:else}
    <FirstRunTitle text={$_("firstRun.backup.reviewTitle")} />
    <p class="fr-lede">{$_("firstRun.backup.reviewLede")}</p>
  {/if}
  {#if !completedResult}
    <div class="fr-section-label">{$_("firstRun.backup.backupsLabel")}</div>
    {@render backupFiles(false)}
  {/if}
  <div class="fr-section-label">{libraryKindsLabel()}</div>
  <div class="summary-strip">
    <div><strong aria-label={String(summary.workCount)} use:countUp={summary.workCount}></strong><span>{$_("firstRun.backup.titles")}</span></div>
    <div><strong aria-label={String(repositoryTotal)} use:countUp={repositoryTotal}></strong><span>{$_("firstRun.backup.repositories")}</span></div>
    <div><strong aria-label={String(extensionTotal)} use:countUp={extensionTotal}></strong><span>{$_("firstRun.backup.extensions")}</span></div>
    <div><strong aria-label={String(summary.conflictCount)} use:countUp={summary.conflictCount}></strong><span>{$_("firstRun.backup.conflicts")}</span></div>
  </div>

  {#if summary.conflictCount > 0}
    <p class="merge-rule">{$_("firstRun.backup.mergeRule", { count: summary.conflictCount })}</p>
  {/if}

  {#if readyFiles.some(file => file.libraryKinds.includes("manga") || file.libraryKinds.includes("novels"))}
    <FirstRunDependencies bind:this={dependencies} entries={readyFiles} choices={mangaChoices}
      disabled={working || completedResult !== null}
      onCounts={(counts) => { dependencyCounts = counts; }}
      onProgress={(progress) => { installs = progress; }}
      onChoices={(key, choices) => {
        if (!workflow.setMangaChoices) throw Error("RESTORE_CHOICES_UNAVAILABLE");
        workflow.setMangaChoices(choices, key); mangaChoices[key] = choices;
      }} />
  {/if}

  {#if restoreError}<div class="fr-error restore-error" role="alert" bind:this={restoreProblem}><WarningCircle size={18} /><span>{operationError(restoreError, "firstRun.backup.restoreError", $_)}</span></div>{/if}
  {#if restoreWarnings.length > 0}
    <div class="restore-notes" role="status" bind:this={restoreNotes}><ul>{#each warningNotes as { note, count } (note)}<li>{note}{#if count > 1} <b class="note-count">({count})</b>{/if}</li>{/each}</ul></div>
  {/if}

  </div>
  {@render backupArt()}
  </div>

  <div class="fr-footer">
    {#if working || completedResult}
      <!-- In the footer, so it stays in sight however long the list above it is. -->
      <div class="restore-progress" in:arrive>
        <div class="progress-copy"><span>{installingDependencies ? $_("firstRun.backup.installingDependencies") : restoreProgress >= 1 ? $_("firstRun.backup.restoreComplete") : $_("firstRun.backup.restoring")}</span><strong>{Math.round(restoreProgress * 100)}%</strong></div>
        <div class="progress-track" class:is-working={working} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(restoreProgress * 100)} aria-label={$_("firstRun.backup.restoreProgress")}>
          <i style:width={`${Math.round(restoreProgress * 100)}%`}></i>
        </div>
        {#if working}<p class="progress-detail" role="status">{progressDetail}</p>{/if}
      </div>
    {:else}
      <button class="fr-btn" type="button" onclick={() => view = "select"}><CaretLeft class="fr-arrow-back" size={16} /> {$_("firstRun.backup.back")}</button>
    {/if}
    <span class="fr-spacer"></span>
    {#if working}
      <button class="fr-btn" type="button" disabled={cancellationRequested} onclick={cancelRestore}>{$_("ui_cancel")}</button>
    {/if}
    {#if completedResult && restoreWarnings.length > 0}
      <button class="fr-btn fr-btn--primary" type="button" onclick={() => { if (completedResult) onRestored(completedResult); }}>{$_("firstRun.sources.continue")}</button>
    {:else}
      <button class="fr-btn fr-btn--primary" type="button" disabled={working || completedResult !== null || readyFiles.length === 0} onclick={restoreAll}>{$_("firstRun.backup.restoreAll")}</button>
    {/if}
  </div>
{/if}

<style>
  .backup-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    align-items: center;
    gap: 4cqw;
  }
  .backup-col-main, .review { max-width: 520px; }
  .backup-col-main { min-width: 0; display: flex; flex-direction: column; }
  .backup-art {
    position: relative;
    display: grid;
    place-items: center;
  }
  .backup-deck {
    position: relative;
    width: min(520px, 100%, calc((100cqh - 190px) * 1.04));
    aspect-ratio: 1 / 0.95;
  }
  .backup-sheet {
    position: absolute;
    left: 50%;
    top: 56%;
    width: 56%;
    aspect-ratio: 3 / 2.3;
    padding: clamp(10px, 2cqh, 18px) 18px;
    border-radius: var(--ep-radius-sheet);
    background: linear-gradient(160deg, var(--ep-bg-lift), var(--ep-bg-canvas));
    box-shadow: 0 -10px 40px -10px color-mix(in oklch, var(--ep-bg-base) 82%, transparent), inset 0 0 0 1px color-mix(in oklch, var(--ep-ink-1) 9%, transparent), var(--ep-shadow-cover);
    display: flex;
    flex-direction: column;
    gap: 6px;
    overflow: hidden;
  }
  .backup-sheet strong { color: var(--ep-ink-1); font-size: 24px; font-weight: 600; letter-spacing: -0.02em; line-height: 1; }
  .backup-sheet span { color: var(--ep-ink-3); font-size: 12px; line-height: 18px; }
  .backup-sheet--zip { transform: translate(-72%, -110%) rotate(-4deg); }
  .backup-sheet--tachibk { transform: translate(-50%, -70%) rotate(2deg); }
  .backup-sheet--epb {
    transform: translate(-28%, -30%) rotate(-1deg);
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
    max-width: none;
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
  /* The light keeps crossing the row for as long as the file is being read. */
  .backup-row.is-reading::after { animation-delay: 0s; animation-iteration-count: infinite; }
  @keyframes backup-scan { from { top: -30%; } to { top: 100%; } }
  @keyframes backup-read { to { left: 100%; } }
  @keyframes backup-fly {
    0% { opacity: 0; transform: translate(0, 40px) scale(0.6) rotate(0); }
    15% { opacity: 1; }
    70% { opacity: 1; }
    100% { opacity: 0; transform: translate(var(--x), -220px) scale(1) rotate(var(--r)); }
  }
  .native-file-input { display: none; }
  .backup-files { display: flex; flex-direction: column; align-items: flex-start; }
  .backup-files .backup-list { align-self: stretch; }
  .backup-format { flex: none; width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--ep-radius-md); color: var(--ep-ink-2); background: var(--ep-bg-lift); font-size: 10px; font-weight: 600; letter-spacing: .02em; }
  .backup-row.is-invalid .backup-format { color: var(--ep-danger); background: color-mix(in srgb, var(--ep-danger) 12%, transparent); }
  .backup-read { display: inline-flex; align-items: center; gap: 6px; color: var(--ep-ink-3); font-size: 12px; line-height: 18px; }
  .backup-read :global(svg) { color: var(--ep-ok); }
  .backup-remove { width: 26px; height: 26px; margin-left: -4px; justify-content: center; color: var(--ep-ink-3); }
  .backup-remove:hover { color: var(--ep-danger); }
  .backup-add { gap: 8px; margin-top: 8px; color: var(--ep-ink-2); }
  .backup-add > :global(svg) { width: 14px; height: 14px; }
  .backup-list { display: grid; }
  /* The column scrolls by itself and fades out before the footer, which has no background to hide it. */
  .backup-col-main, .review { box-sizing: border-box; max-height: 100%; margin-inline: -6px; padding: 0 6px 24px; overflow-y: auto; mask-image: linear-gradient(black calc(100% - 24px), transparent); }
  @container (width < 1180px) {
    .backup-split { grid-template-columns: 1fr; }
    .backup-art { display: none; }
    .backup-col-main, .review { width: 100%; max-width: 580px; margin-inline: auto; }
  }
  .file-error { color: var(--ep-danger) !important; }
  .review { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .review > :global(*) { flex-shrink: 0; }
  /* Plain figures on the page, no tiles (DESIGN.md: no stacked boxes). */
  .summary-strip { display: grid; grid-template-columns: repeat(4, auto); justify-content: start; gap: 16px 32px; margin-top: 8px; }
  .summary-strip strong { display: block; color: var(--ep-ink-1); font-size: 28px; font-weight: 600; line-height: 1; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
  .summary-strip span { display: block; margin-top: 5px; color: var(--ep-ink-3); font-size: 12px; line-height: 18px; }
  .merge-rule { margin: 14px 0 0; color: var(--ep-ink-2); font-size: 13px; line-height: 18px; }
  .restore-progress { flex: 0 1 520px; min-width: 0; }
  .progress-copy { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; color: var(--ep-ink-1); font-size: 14px; font-weight: 500; line-height: 20px; }
  .progress-copy span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .progress-copy strong { color: var(--ep-ink-2); font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; }
  .progress-track { position: relative; height: 3px; margin-top: 6px; overflow: hidden; border-radius: 2px; background: var(--ep-track); }
  .progress-track i { position: relative; display: block; height: 100%; overflow: hidden; border-radius: inherit; background: linear-gradient(90deg, color-mix(in oklch, var(--ep-accent) 60%, var(--ep-bg-base)), var(--ep-accent)); transition: width .5s var(--ep-ease-out); }
  /* The light crosses the whole track, so the bar shows life before its first step is done. */
  .progress-track.is-working::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--ep-ink-1) 40%, transparent), transparent); animation: backup-sheen 1.4s linear infinite; }
  .progress-detail { min-height: 18px; margin: 5px 0 0; overflow: hidden; color: var(--ep-ink-3); font-size: 12px; line-height: 18px; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .restore-error { margin: 14px 0 0; }
  .restore-notes { margin-top: 24px; }
  .restore-notes, .restore-error { scroll-margin-bottom: 24px; }
  .restore-notes ul { margin: 0; padding-left: 18px; color: var(--ep-ink-2); font-size: 12.5px; }
  .note-count { color: var(--ep-ink-3); font-weight: 600; font-variant-numeric: tabular-nums; }
  @keyframes backup-sheen { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
  @container (width < 1180px) or (height < 800px) {
    .summary-strip { gap: 12px 24px; }
    .summary-strip strong { font-size: 24px; }
    .merge-rule { margin-top: 10px; font-size: 12.5px; }
  }
</style>
