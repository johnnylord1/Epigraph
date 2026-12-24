<script lang="ts">
  import { onMount } from "svelte";
  import { Check, CircleNotch, Warning } from "phosphor-svelte";
  import { invoke } from "../../lib/bridge";
  import { formatRelativeTime } from "../../lib/i18n/format";
  import { _, translate } from "../../lib/i18n/runtime";
  import {
    getSuwayomiRuntimeStatus,
    installSuwayomiRuntimeUpdate,
    stageSuwayomiRuntimeUpdate,
    type SuwayomiRuntimeStatus,
    type SuwayomiUpdateCheckResult,
    type SuwayomiUpdateStageResult,
  } from "../../lib/suwayomiRuntimeUpdate";
  import {
    recordSuwayomiUpdateCheck,
    refreshSuwayomiUpdateUx,
    suwayomiUpdateUx,
  } from "../../lib/suwayomiUpdateUx.svelte";
  import { addToast } from "../../store/state.svelte";
  import Dialog from "../ui/Dialog.svelte";

  type UpdateUiState =
    | "checking"
    | "upToDate"
    | "updateAvailable"
    | "downloading"
    | "readyToInstall"
    | "installing"
    | "restarting"
    | "rollingBack"
    | "failed"
    | "external"
    | "userManagedBinary"
    | "unavailable"
    | "blocked";

  let runtime = $state<SuwayomiRuntimeStatus | null>(null);
  let checkResult = $state<SuwayomiUpdateCheckResult | null>(null);
  let staged = $state<SuwayomiUpdateStageResult | null>(null);
  let uiState = $state<UpdateUiState>("checking");
  let message = $state("");
  let detailsOpen = $state(false);
  let changelogOpen = $state(false);
  let operationSerial = 0;
  let runtimeRefreshSerial = 0;
  let lastAppliedCachedCheckKey = "";

  const busy = $derived(["checking", "downloading", "installing", "restarting", "rollingBack"].includes(uiState));
  const runtimeAllowsUpdate = $derived(Boolean(runtime?.updateAllowed));
  const checkAllowsUpdate = $derived(Boolean(checkResult?.updateAllowed));
  const canCheck = $derived(runtimeAllowsUpdate && !busy);
  const canDownload = $derived(runtimeAllowsUpdate && checkAllowsUpdate && checkResult?.status === "updateAvailable" && !staged && !busy);
  const canInstall = $derived(runtimeAllowsUpdate && checkAllowsUpdate && Boolean(staged) && uiState === "readyToInstall" && !busy);
  const releaseNotes = $derived((checkResult?.releaseNotes ?? "").trim());
  const hasChangelog = $derived(Boolean(releaseNotes));
  const currentVersion = $derived(checkResult?.currentVersion ?? runtime?.version ?? $_("suwayomi.update.unknown"));
  const latestVersion = $derived(checkResult?.latestCompatibleVersion ?? $_("suwayomi.update.none"));
  /** The build inside the server file, for a version name that leaves it out. */
  const currentRevision = $derived.by(() => {
    const revision = runtime?.jarVersion?.revision ?? "";
    const digits = revision.replace(/\D/g, "");
    return runtime?.version === currentVersion && digits && !currentVersion.includes(digits) ? revision : "";
  });
  const runtimeModeLabel = $derived.by(() => {
    switch (runtime?.mode) {
      case "managed-bundled":
      case "managed-runtime": return $_("suwayomi.update.modeManaged");
      case "managed-user-binary": return $_("suwayomi.update.modeUserBinary");
      case "external": return $_("suwayomi.update.state.external");
      // Not running, so there is nothing to name yet: the status says why.
      case "unknown": return "";
      default: return $_("suwayomi.update.runtimeChecking");
    }
  });
  const lastCheckedLabel = $derived(suwayomiUpdateUx.lastCheckedAt ? formatRelativeTime(suwayomiUpdateUx.lastCheckedAt) : $_("common_never"));

  // What the dialog is about. None of this decides what runs: the actions keep their own guards.
  const isOwnServer = $derived(uiState === "external" || uiState === "userManagedBinary");
  const isInstalling = $derived(uiState === "installing" || uiState === "restarting");
  const isRolledBack = $derived((uiState === "failed" || uiState === "rollingBack") && message === $_("suwayomi.update.safeRollbackMessage"));
  const statusTone = $derived(uiState === "upToDate" ? "ok"
    : uiState === "updateAvailable" || uiState === "readyToInstall" ? "warn"
      : uiState === "failed" || uiState === "blocked" || uiState === "rollingBack" ? "danger" : "");
  const offersDownload = $derived(canDownload || uiState === "downloading");
  const confirmAction = $derived(canInstall ? installUpdate : canDownload ? downloadUpdate : undefined);
  const serverAddress = $derived((runtime?.serverUrl ?? "").replace(/^https?:\/\//i, "").replace(/\/$/, ""));

  function applyRuntimeStatus(status: SuwayomiRuntimeStatus) {
    runtime = status;
    if (status.mode === "external") {
      staged = null;
      uiState = "external";
      message = status.blockReason ?? $_("suwayomi.update.externalBlocked");
      return;
    }
    if (status.mode === "managed-user-binary") {
      staged = null;
      uiState = "userManagedBinary";
      message = status.blockReason ?? $_("suwayomi.update.userBinaryBlocked");
      return;
    }
    // A server that is not running gives no version and no proof that Epigraph owns it.
    // That is a wait, not a refusal, so it is not shown as a blocked update.
    if (status.mode === "unknown" && !status.version) {
      staged = null;
      uiState = "unavailable";
      message = $_("suwayomi_update_unavailableMessage");
      return;
    }
    if (!status.updateAllowed) {
      staged = null;
      uiState = "blocked";
      message = status.blockReason ?? $_("suwayomi.update.runtimeBlocked");
      return;
    }
    uiState = "upToDate";
    message = status.version
      ? $_("suwayomi.update.currentRuntime", { version: status.version })
      : $_("suwayomi.update.managedRuntimeDetected");
  }

  function nextOperation() {
    operationSerial += 1;
    return operationSerial;
  }

  function isCurrentOperation(operation: number) {
    return operation === operationSerial;
  }

  function formatUpdaterError(error: unknown) {
    const raw = error instanceof Error ? error.message : String(error);
    if (/Automatic rollback also failed/i.test(raw)) {
      return $_("suwayomi.update.failedRollbackMessage");
    }
    if (/HealthCheckError|Promotion failed|previous Suwayomi runtime was restored|current runtime/i.test(raw)) {
      return $_("suwayomi.update.safeRollbackMessage");
    }
    return raw.replace(/^((OwnershipError|CompatibilityError|DownloadError|ChecksumError|SnapshotError|PromotionError|RollbackError|HealthCheckError):\s*)+/, "");
  }

  function fail(error: unknown) {
    uiState = String(error).toLowerCase().includes("rollback") ? "rollingBack" : "failed";
    message = formatUpdaterError(error);
    if (uiState === "rollingBack") {
      setTimeout(() => {
        uiState = "failed";
      }, 900);
    }
  }

  function applyCheckResult(result: SuwayomiUpdateCheckResult) {
    checkResult = result;
    if (!result.updateAllowed || result.status === "blocked") staged = null;
    if (runtime && !runtime.updateAllowed) {
      applyRuntimeStatus(runtime);
      return;
    }
    if (result.status === "updateAvailable" && !result.updateAllowed) {
      staged = null;
      uiState = "blocked";
      message = result.blockReason ?? $_("suwayomi.update.runtimeBlocked");
      return;
    }
    if (result.status === "updateAvailable") {
      uiState = "updateAvailable";
      message = $_("suwayomi.update.availableMessage", { version: result.latestCompatibleVersion ?? result.releaseTag ?? $_("suwayomi.update.unknown") });
    } else if (result.status === "upToDate") {
      uiState = "upToDate";
      message = $_("suwayomi.update.upToDateMessage");
    } else if (result.status === "blocked") {
      uiState = "blocked";
      message = result.blockReason ?? $_("suwayomi.update.noCompatibleUpdate");
    } else {
      uiState = "failed";
      message = result.blockReason ?? $_("suwayomi.update.checkFailedMessage");
    }
  }

  async function refreshRuntime() {
    const refresh = ++runtimeRefreshSerial;
    const operation = nextOperation();
    uiState = "checking";
    message = $_("suwayomi.update.checkingRuntime");
    try {
      const status = await getSuwayomiRuntimeStatus();
      if (refresh !== runtimeRefreshSerial) return;
      applyRuntimeStatus(status);
      // A cached check from startup can land while runtime status is still loading; reapply it once an updatable runtime is known.
      if (status.updateAllowed && checkResult && (isCurrentOperation(operation) || !checkResult.updateAllowed || checkResult.status === "blocked")) {
        applyCheckResult(checkResult);
      }
    } catch (error) {
      if (refresh !== runtimeRefreshSerial) return;
      fail(error);
    }
  }

  async function checkUpdates(force = false) {
    if (!runtime?.updateAllowed) {
      if (runtime) applyRuntimeStatus(runtime);
      return;
    }
    if (!force && !canCheck) return;
    const operation = nextOperation();
    uiState = "checking";
    message = $_("suwayomi.update.checkingReleases");
    staged = null;
    try {
      const result = await refreshSuwayomiUpdateUx({ notify: true });
      if (!isCurrentOperation(operation)) return;
      applyCheckResult(result);
    } catch (error) {
      if (!isCurrentOperation(operation)) return;
      fail(error);
    }
  }

  async function downloadUpdate() {
    if (!canDownload || !checkResult?.latestCompatibleVersion) return;
    const operation = nextOperation();
    uiState = "downloading";
    message = $_("suwayomi.update.downloadingVersion", { version: checkResult.latestCompatibleVersion });
    try {
      const result = await stageSuwayomiRuntimeUpdate({ targetVersion: checkResult.latestCompatibleVersion });
      if (!isCurrentOperation(operation)) return;
      staged = result;
      uiState = "readyToInstall";
      message = $_("suwayomi.update.readyToInstallMessage", { version: staged.version });
    } catch (error) {
      if (!isCurrentOperation(operation)) return;
      fail(error);
    }
  }

  async function installUpdate() {
    if (!canInstall || !staged) return;
    const operation = nextOperation();
    uiState = "installing";
    message = $_("suwayomi.update.creatingSnapshot");
    try {
      uiState = "restarting";
      message = $_("suwayomi.update.installingRestarting");
      await installSuwayomiRuntimeUpdate({
        stagedVersion: staged.version,
      });
      if (!isCurrentOperation(operation)) return;
      const installed = staged;
      staged = null;
      recordSuwayomiUpdateCheck({
        status: "upToDate",
        currentVersion: installed.version,
        latestCompatibleVersion: installed.version,
        releaseTag: installed.releaseTag,
        releaseUrl: installed.releaseUrl,
        updateAllowed: false,
        blockReason: null,
        notes: null,
        releaseNotes: null,
      });
      await checkUpdates(true);
    } catch (error) {
      if (!isCurrentOperation(operation)) return;
      fail(error);
    }
  }

  onMount(() => {
    void refreshRuntime();
  });

  $effect(() => {
    const result = suwayomiUpdateUx.lastCheck;
    if (!result) return;
    const cachedCheckKey = `${suwayomiUpdateUx.lastCheckedAt ?? ""}:${result.status}:${result.updateAllowed}:${result.latestCompatibleVersion ?? ""}:${result.blockReason ?? ""}`;
    if (cachedCheckKey === lastAppliedCachedCheckKey && !staged) return;
    if (!result.updateAllowed || result.status === "blocked") {
      lastAppliedCachedCheckKey = cachedCheckKey;
      nextOperation();
      applyCheckResult(result);
      return;
    }
    if (busy || staged) return;
    lastAppliedCachedCheckKey = cachedCheckKey;
    applyCheckResult(result);
  });

  function stateLabel(state: UpdateUiState) {
    switch (state) {
      case "upToDate": return $_("suwayomi.update.state.upToDate");
      case "updateAvailable": return $_("suwayomi.update.state.updateAvailable");
      case "checking": return $_("suwayomi.update.state.checking");
      case "downloading": return $_("suwayomi.update.state.downloading");
      case "readyToInstall": return $_("suwayomi.update.state.readyToInstall");
      case "installing": return $_("suwayomi.update.state.installing");
      case "restarting": return $_("suwayomi.update.state.restarting");
      case "rollingBack": return $_("suwayomi.update.state.rollingBack");
      case "external": return $_("suwayomi.update.state.external");
      case "userManagedBinary": return $_("suwayomi.update.state.userManagedBinary");
      case "unavailable": return $_("firstRun_shell_serverUnavailable");
      case "blocked": return $_("suwayomi.update.state.blocked");
      default: return $_("suwayomi.update.state.failed");
    }
  }

  async function openLog() {
    try {
      await invoke("open_app_logs", { profileId: null });
    } catch (error) {
      console.error("Failed to open app logs:", error);
      addToast({ kind: "error", title: translate("ui_couldnTOpenTheAppLogs") });
    }
  }

  // Settings closes on Esc too, and its window listener runs before the dialog's. Claiming the key here leaves it to the dialog.
  function keepSettingsOpen(event: KeyboardEvent) {
    if (event.key === "Escape" && detailsOpen) event.preventDefault();
  }
</script>

<svelte:document onkeydown={keepSettingsOpen} />

<div class="settings-card settings-card--wide suwayomi-update-panel suwayomi-update-panel--compact" data-testid="suwayomi-update-panel">
  <div class="settings-row settings-mini-row suwayomi-update-summary">
    <div class="settings-mini-row__body">
      <p class="settings-mini-row__label">{$_("suwayomi.update.versionLabel", { version: currentVersion })}</p>
      {#if runtimeModeLabel}<p class="settings-mini-row__hint">{runtimeModeLabel}{#if uiState === "updateAvailable" && checkResult?.latestCompatibleVersion} · <span class="suwayomi-update-next">{$_("suwayomi.update.versionAvailable", { version: checkResult.latestCompatibleVersion })}</span>{/if}</p>{/if}
    </div>
    <span class="suwayomi-update-pill" data-state={uiState}>{stateLabel(uiState)}</span>
    <button
      class="n-btn n-btn--sm n-btn-ghost"
      type="button"
      aria-haspopup="dialog"
      onclick={() => (detailsOpen = true)}
    >{$_("suwayomi.update.details")}</button>
  </div>
</div>

{#snippet checkButton(look: string)}
  <button type="button" class={look} aria-busy={uiState === "checking"} disabled={!canCheck} onclick={() => checkUpdates()}>
    {uiState === "checking" ? $_("suwayomi.update.state.checking") : suwayomiUpdateUx.lastCheckedAt ? $_("suwayomi.update.checkAgain") : $_("suwayomi.update.checkForUpdates")}
  </button>
{/snippet}

{#snippet statusValue(label: string, tone: string)}
  <dd class={["value", tone]}><span class={["ep-dot", tone && `ep-dot--${tone}`]} aria-hidden="true"></span>{label}</dd>
{/snippet}

{#snippet foot()}
  {#if isRolledBack}
    <span class="ep-dlg__note"><button type="button" class="ep-link" onclick={openLog}>{$_("suwayomi.update.openLog")}</button></span>
    {@render checkButton("ep-btn")}
  {:else if canInstall || offersDownload}
    <span class="ep-dlg__note">{@render checkButton("ep-link")}</span>
    <button type="button" class="ep-btn ep-btn--ghost" onclick={() => (detailsOpen = false)}>{$_("suwayomi.update.later")}<kbd aria-hidden="true">Esc</kbd></button>
    {#if canInstall}
      <button type="button" class="ep-btn ep-btn--primary" onclick={installUpdate}>{$_("suwayomi.update.installUpdate")}<kbd aria-hidden="true">Enter</kbd></button>
    {:else}
      <button type="button" class="ep-btn ep-btn--primary" aria-busy={uiState === "downloading"} disabled={!canDownload} onclick={downloadUpdate}>
        {uiState === "downloading" ? $_("suwayomi.update.state.downloading") : $_("suwayomi.update.downloadUpdate")}<kbd aria-hidden="true">Enter</kbd>
      </button>
    {/if}
  {:else}
    {@render checkButton("ep-btn")}
  {/if}
{/snippet}

<!-- The changelog takes the place of the details, and closing it goes back to them. -->
{#if changelogOpen && hasChangelog}
  <Dialog
    title={$_("suwayomi.update.changelogTitle")}
    lede={checkResult?.releaseTag ?? checkResult?.latestCompatibleVersion ?? undefined}
    size="l"
    onclose={() => (changelogOpen = false)}
  >
    <p class="changelog">{releaseNotes}</p>
  </Dialog>
{:else if detailsOpen}
  <Dialog
    title={isInstalling
      ? $_("suwayomi.update.updatingTitle", { version: staged?.version ?? latestVersion })
      : isRolledBack ? $_("suwayomi.update.rolledBackTitle") : $_("suwayomi.update.detailsTitle")}
    lede={isInstalling ? $_("suwayomi.update.updatingIntro") : isOwnServer || isRolledBack ? undefined : $_("suwayomi.update.detailsIntro")}
    size={isOwnServer || isRolledBack ? "s" : "m"}
    onconfirm={confirmAction}
    onclose={() => (detailsOpen = false)}
    footer={runtimeAllowsUpdate && !isInstalling ? foot : undefined}
  >
    {#if isInstalling}
      <!-- One command saves the snapshot, installs, restarts and checks: it reports nothing in between. -->
      <div class="steps" role="status">
        <div class="step done"><Check size={15} aria-hidden="true" /><span>{$_("suwayomi.update.stepDownload")}</span></div>
        <div class="step now"><CircleNotch size={14} weight="bold" class="anim-spin" aria-hidden="true" /><span>{$_("suwayomi.update.stepInstall")}</span></div>
      </div>
    {:else if isRolledBack}
      <div class="rolledBack" role="alert"><Warning size={16} aria-hidden="true" /><span>{message}</span></div>
    {:else if isOwnServer}
      <dl class="facts">
        <dt>{$_("suwayomi.update.status")}</dt>
        {@render statusValue(stateLabel(uiState), "")}
        <dt>{$_("suwayomi.update.address")}</dt>
        <dd class="value">{serverAddress}</dd>
        <dt>{$_("suwayomi.update.version")}</dt>
        <dd class="value">{currentVersion}{#if currentRevision}<span class="quiet">{currentRevision}</span>{/if}</dd>
      </dl>
      <p class="ownServer">{uiState === "external" ? $_("suwayomi.update.externalBody") : $_("suwayomi.update.userBinaryBody")}</p>
    {:else}
      <dl class="facts">
        <dt>{$_("suwayomi.update.status")}</dt>
        {@render statusValue(stateLabel(uiState), statusTone)}
        <dt>{$_("suwayomi.update.currentVersion")}</dt>
        <dd class="value">{currentVersion}{#if currentRevision}<span class="quiet">{currentRevision}</span>{/if}</dd>
        <dt>{$_("suwayomi.update.latestAvailable")}</dt>
        <dd class="value">
          {latestVersion}
          {#if hasChangelog}<button type="button" class="ep-link" onclick={() => (changelogOpen = true)}>{$_("suwayomi.update.viewChangelog")}</button>{/if}
        </dd>
        <dt>{$_("ui_runtime")}</dt>
        <dd class="value">
          {runtimeModeLabel}
          <button type="button" class="ep-link" onclick={refreshRuntime} disabled={busy}>{$_("common_refresh")}</button>
        </dd>
        <dt>{$_("suwayomi.update.lastChecked")}</dt>
        <dd class="value">{lastCheckedLabel}</dd>
      </dl>
      {#if statusTone === "danger"}<p class="reason" role="alert">{message}</p>{:else if uiState === "unavailable"}<p class="reason">{message}</p>{/if}
    {/if}
  </Dialog>
{/if}

<style>
  .suwayomi-update-panel {
    gap: var(--component-updater-panel-gap);
  }

  .suwayomi-update-panel--compact {
    gap: var(--component-updater-panel-compact-gap);
  }

  .suwayomi-update-summary {
    margin: var(--component-updater-summary-margin);
  }

  .suwayomi-update-summary .settings-mini-row__label {
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: var(--weight-medium);
    line-height: 18px;
  }

  .suwayomi-update-summary .settings-mini-row__hint {
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
  }

  .suwayomi-update-next { color: var(--ep-warn); }
  .suwayomi-update-summary .suwayomi-update-pill {
    margin-left: auto;
  }

  .suwayomi-update-pill {
    align-self: flex-start;
    border: 1px solid var(--component-updater-pill-border);
    border-radius: var(--component-updater-pill-radius);
    background: var(--component-updater-pill-bg);
    color: var(--component-updater-pill-fg);
    font-size: var(--component-updater-pill-font-size);
    font-weight: var(--component-updater-pill-font-weight);
    letter-spacing: var(--component-updater-pill-letter-spacing);
    padding: var(--component-updater-pill-padding);
    white-space: nowrap;
  }

  .suwayomi-update-pill[data-state="failed"],
  .suwayomi-update-pill[data-state="blocked"],
  .suwayomi-update-pill[data-state="external"],
  .suwayomi-update-pill[data-state="userManagedBinary"] {
    background: var(--component-updater-pill-danger-bg);
    border-color: var(--component-updater-pill-danger-border);
    color: var(--component-updater-pill-danger-fg);
  }

  .suwayomi-update-pill[data-state="readyToInstall"],
  .suwayomi-update-pill[data-state="updateAvailable"] {
    background: var(--component-updater-pill-available-bg);
    border-color: var(--component-updater-pill-available-border);
  }

  .facts {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    column-gap: 16px;
    margin: 20px 0 0;
    font-size: 14px;
  }

  .facts :is(dt, dd) {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    margin: 0;
  }

  .facts dt {
    color: var(--ep-ink-3);
    font-size: 13px;
  }

  .value {
    min-width: 0;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .value .ep-link { margin-left: auto; }
  .value.ok { color: var(--ep-ok); }
  .value.warn { color: var(--ep-warn); }
  .value.danger { color: var(--ep-danger); }

  .quiet {
    color: var(--ep-ink-3);
    font-weight: 400;
  }

  .reason,
  .ownServer {
    margin: 16px 0 0;
    color: var(--ep-ink-2);
    font-size: 14px;
    line-height: 21px;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }

  .steps {
    margin-top: 20px;
    font-size: 14px;
  }

  .step {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr);
    gap: 14px;
    align-items: center;
    min-height: 40px;
  }

  .step.done { color: var(--ep-ink-2); }
  .step.done :global(svg) { color: var(--ep-ok); }
  .step.now { font-weight: 500; }

  .rolledBack {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr);
    gap: 12px;
    margin-top: 10px;
    color: var(--ep-ink-2);
    font-size: 14px;
    line-height: 21px;
    text-wrap: pretty;
  }

  .rolledBack :global(svg) {
    margin-top: 3px;
    color: var(--ep-danger);
  }

  .changelog {
    margin: 20px 0 0;
    color: var(--ep-ink-2);
    font-size: 13.5px;
    line-height: 21px;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    user-select: text;
  }
</style>
