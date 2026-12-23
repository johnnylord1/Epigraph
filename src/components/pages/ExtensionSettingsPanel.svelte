<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { readableErrorText } from "../../lib/i18n/networkErrorText";
  import { currentAppLocale, formatRelativeTimeInline } from "../../lib/i18n/format";
  import { languageFlagName } from "../../lib/i18n/languageFlags";
  import { CaretDown, Check, CircleNotch, Lock, Warning } from "phosphor-svelte";
  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import type { ManagedExtension } from "../../lib/managedExtensions";
  import type {
    ObservedCompatibilityReport,
    ObservedCompatibilityStage,
    SourcePreference,
    SourcePreferenceAccess,
    SourcePreferenceGroup,
    SourcePreferenceUpdateInput,
  } from "../../lib/manga/runtime";
  import {
    currentNovelPluginSettingValue,
    NOVEL_PLUGIN_TEXT_SETTING_MAX_LENGTH,
    type NovelPluginSetting,
    type NovelPluginSettingValues,
  } from "../../lib/novels/pluginSettings";
  import { repositoryLabel as repositoryIdentityLabel } from "../../lib/repositoryIdentity";
  import Dialog from "../ui/Dialog.svelte";
  import Switch from "../ui/Switch.svelte";

  let {
    extension,
    busy = false,
    compatibilityReport = null,
    compatibilityBusy = false,
    preferenceGroups = [],
    preferenceAccess = "unsupported",
    preferenceLoading = false,
    preferenceLoadError = null,
    preferenceBusyKey = null,
    preferenceErrors = {},
    novelSettings = [],
    novelSettingValues = {},
    selectedPreferenceSourceId = "",
    dismissible = true,
    suspended = false,
    onClose,
    onCheckCompatibility,
    onInstall,
    onRemove,
    onMassMigration,
    onRetryPreferences,
    onSelectPreferenceSource,
    onUpdatePreference,
    onUpdateNovelSetting,
  }: {
    extension: ManagedExtension;
    busy?: boolean;
    compatibilityReport?: ObservedCompatibilityReport | null;
    compatibilityBusy?: boolean;
    preferenceGroups?: readonly SourcePreferenceGroup[];
    preferenceAccess?: SourcePreferenceAccess;
    preferenceLoading?: boolean;
    preferenceLoadError?: string | null;
    preferenceBusyKey?: string | null;
    preferenceErrors?: Readonly<Record<string, string>>;
    novelSettings?: readonly NovelPluginSetting[];
    novelSettingValues?: Readonly<NovelPluginSettingValues>;
    selectedPreferenceSourceId?: string;
    /** False while another dialog (mass migration) has taken this one's place. */
    dismissible?: boolean;
    /** True while a work opened from the mass migration dialog shows in the page's place. */
    suspended?: boolean;
    onClose: () => void;
    onCheckCompatibility?: (extension: ManagedExtension) => void;
    onInstall: (extension: ManagedExtension) => void;
    onRemove: (extension: ManagedExtension) => void;
    onMassMigration?: (extension: ManagedExtension) => void;
    /** Loads every preference again after the whole load failed. */
    onRetryPreferences?: (extension: ManagedExtension) => void;
    onSelectPreferenceSource: (sourceId: string) => void;
    onUpdatePreference: (input: SourcePreferenceUpdateInput) => void;
    onUpdateNovelSetting?: (setting: NovelPluginSetting, value: boolean | string | string[]) => void;
  } = $props();

  type FieldValue = boolean | string | string[];

  /** One preference row, whoever declares it: a Suwayomi source or a novel plugin. */
  interface Field {
    key: string;
    title: string;
    summary?: string | null;
    control: "switch" | "select" | "multi" | "text" | "unsupported";
    value: boolean | string | readonly string[] | null;
    options: readonly { value: string; label: string }[];
    /** The type the runtime sent, when Epigraph has no control for it. */
    upstreamType?: string;
    disabled: boolean;
    secret?: boolean;
    maxLength?: number;
    savingLabel: string;
    commit: (value: FieldValue) => void;
  }

  const MAX_NAMED_LANGUAGES = 3;
  const ALL_LANGUAGE_TAGS = new Set(["all", "multi", "mul", ""]);

  let detailsOpen = $state(false);
  let askingRemoval = $state(false);
  let openListKey = $state<string | null>(null);

  const isNovel = $derived(extension.kind === "novels");
  const originLabel = $derived(
    isNovel
      ? $_("extensionSettings_originNovel")
      : $_("extensionSettings_originManga"),
  );
  const repositoryLabel = $derived(
    isNovel
      ? (extension.repositoryUrl ? repositoryIdentityLabel(extension.repositoryUrl) : $_("sources_repositories_novelRepository"))
      : extension.apkName || $_("sources_repositories_extensionRepository"),
  );
  const artifactLabel = $derived(
    isNovel
      ? extension.apkName || extension.novelPluginId || $_("extensionSettings_novelPlugin")
      : extension.apkName || $_("extensionSettings_repositoryPackage"),
  );
  const installStateLabel = $derived(
    extension.hasUpdate
      ? $_("ui_updateReady")
      : extension.isInstalled
        ? $_("sources_status_installed")
        : $_("sources_status_available"),
  );

  function languageLabel(tag: string): string {
    if (ALL_LANGUAGE_TAGS.has(tag.trim().toLowerCase())) return $_("ui_allLanguages");
    const locale = currentAppLocale();
    const name = languageFlagName(tag, locale);
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  }

  // The languages the extension's sources are in. An extension for every language reads as one phrase.
  const languagesLabel = $derived.by(() => {
    const languages = [...new Set(preferenceGroups.map((group) => group.source.language))]
      .filter((language) => !ALL_LANGUAGE_TAGS.has(language.trim().toLowerCase()));
    if (languages.length === 0 || languages.length > MAX_NAMED_LANGUAGES) return languageLabel(extension.lang);
    return languages.map(languageLabel).join(", ");
  });

  const isReadOnly = $derived(!isNovel && preferenceAccess === "read-only" && !preferenceLoading && !preferenceLoadError);
  /** Who owns these preferences. Unknown until they load. */
  const ownerLabel = $derived.by(() => {
    if (!extension.isInstalled) return $_("sources_status_available");
    if (preferenceLoading || preferenceLoadError) return "";
    if (isNovel) return $_("extensionSettings_novelSettingsLocal");
    if (preferenceAccess === "read-write") return $_("extensionSettings_suwayomiManaged");
    return isReadOnly ? $_("extensionSettings_readOnly") : "";
  });
  const metaLine = $derived([
    `v${extension.versionName}`,
    languagesLabel,
    ownerLabel,
    extension.hasUpdate ? $_("ui_updateReady") : "",
  ].filter(Boolean).join(" · "));

  function novelSettingKey(setting: NovelPluginSetting): string {
    return `novel:${setting.key}`;
  }

  /** Plugins rarely ask for a password, but when they do it should not sit on screen in clear text. */
  function isSecretNovelSetting(setting: NovelPluginSetting): boolean {
    return /pass(word)?|token|secret|api.?key|cookie|session/iu.test(`${setting.key} ${setting.label}`);
  }

  function preferenceKey(sourceId: string, position: number): string {
    return `${sourceId}:${position}`;
  }

  function currentPreferenceValue(preference: SourcePreference) {
    if (preference.type === "UnsupportedPreference") return null;
    return preference.currentValue ?? preference.defaultValue;
  }

  function updatePreference(
    group: SourcePreferenceGroup,
    position: number,
    preference: SourcePreference,
    value: boolean | string | readonly string[],
  ) {
    if (preference.type === "UnsupportedPreference") return;
    onUpdatePreference({
      sourceId: group.source.id,
      position,
      expectedKey: preference.key,
      expectedType: preference.type,
      value,
    });
  }

  function novelField(setting: NovelPluginSetting): Field {
    const key = novelSettingKey(setting);
    const base = {
      key,
      title: setting.label,
      value: currentNovelPluginSettingValue(setting, novelSettingValues) as FieldValue,
      options: [],
      disabled: preferenceBusyKey === key,
      savingLabel: $_("common_saving"),
      commit: (value: FieldValue) => onUpdateNovelSetting?.(setting, value),
    };
    switch (setting.type) {
      case "Switch":
        return { ...base, control: "switch" };
      case "Select":
        return { ...base, control: "select", options: setting.options };
      case "CheckboxGroup":
        return { ...base, control: "multi", options: setting.options };
      default:
        return { ...base, control: "text", secret: isSecretNovelSetting(setting), maxLength: NOVEL_PLUGIN_TEXT_SETTING_MAX_LENGTH };
    }
  }

  function preferenceField(group: SourcePreferenceGroup, preference: SourcePreference, position: number): Field {
    const key = preferenceKey(group.source.id, position);
    const isEditable = preferenceAccess === "read-write" && preference.enabled && preferenceBusyKey !== key;
    const base = {
      key,
      title: preference.title,
      summary: preference.summary,
      value: currentPreferenceValue(preference),
      options: [],
      disabled: !isEditable,
      savingLabel: $_("extensionSettings_savingAndVerifying"),
      commit: (value: FieldValue) => updatePreference(group, position, preference, value),
    };
    switch (preference.type) {
      case "CheckBoxPreference":
      case "SwitchPreference":
        return { ...base, control: "switch" };
      case "ListPreference":
      case "MultiSelectListPreference":
        return {
          ...base,
          control: preference.type === "ListPreference" ? "select" : "multi",
          options: preference.entryValues.map((value, index) => ({ value, label: preference.entries[index] ?? value })),
        };
      case "EditTextPreference":
        return { ...base, control: "text", value: base.value ?? preference.text ?? "" };
      default:
        return { ...base, control: "unsupported", upstreamType: preference.upstreamType };
    }
  }

  // A novel source moves its novels as a comics source moves its works.
  const canMassMigrate = $derived(extension.isInstalled && (extension.kind === "manga" || (extension.kind === "novels" && Boolean(extension.novelPluginId))));
  const selectedPreferenceGroup = $derived(
    preferenceGroups.find((group) => group.source.id === selectedPreferenceSourceId)
      ?? preferenceGroups[0]
      ?? null,
  );
  /** The source being shown, for a Suwayomi extension whose preferences could be read. */
  const sourceGroup = $derived(
    isNovel || preferenceLoading || preferenceLoadError || preferenceAccess === "unsupported" ? null : selectedPreferenceGroup,
  );
  const sourceGroupLoading = $derived(sourceGroup?.status === "pending" || sourceGroup?.status === "loading");
  const fields = $derived.by((): Field[] => {
    if (!extension.isInstalled || preferenceLoading || preferenceLoadError) return [];
    if (isNovel) return novelSettings.map(novelField);
    if (!sourceGroup || sourceGroup.error || sourceGroupLoading) return [];
    return sourceGroup.preferences.map((preference, position) => preferenceField(sourceGroup, preference, position));
  });
  /** Why there is nothing to set, when that is how it is. */
  const emptyText = $derived.by(() => {
    if (isNovel) return $_("extensionSettings_noPreferencesDeclared");
    if (preferenceAccess === "unsupported") return $_("extensionSettings_preferencesUnsupported");
    return sourceGroup ? $_("extensionSettings_sourceNoPreferences") : $_("extensionSettings_noSourcesRegistered");
  });

  function selectedOptions(field: Field): readonly string[] {
    return Array.isArray(field.value) ? field.value : [];
  }

  function selectedOptionsLabel(field: Field): string {
    const selected = selectedOptions(field);
    const labels = field.options.filter((option) => selected.includes(option.value)).map((option) => option.label);
    return labels.length > 0 ? labels.join(", ") : $_("extensionSettings_noneSelected");
  }

  /** Android puts the chosen value where a summary says "%s"; here the control beside it already shows the value. */
  function summaryText(field: Field): string {
    const summary = field.summary?.trim() ?? "";
    if (!summary.includes("%s") || summary === "%s") return summary === "%s" ? "" : summary;
    const chosen = field.options.length > 0
      ? field.options.find((option) => option.value === String(field.value ?? ""))?.label
      : String(field.value ?? "");
    return summary.replaceAll("%s", chosen ?? "").trim();
  }

  /** The values stay in the order the source declares them, like a native multiple select. */
  function toggleOption(field: Field, value: string) {
    const current = selectedOptions(field);
    const adding = !current.includes(value);
    field.commit(field.options
      .map((option) => option.value)
      .filter((option) => (option === value ? adding : current.includes(option))));
  }

  const stageLabelKeys: Record<string, string> = {
    "artifact-provenance": "extensionSettings_stageArtifactProvenance",
    "extension-load": "extensionSettings_stageExtensionLoad",
    "runtime-readiness": "extensionSettings_stageRuntimeReadiness",
    "source-registration": "extensionSettings_stageSourceRegistration",
    "live-search": "extensionSettings_stageLiveSearch",
    "http-parser-internals": "extensionSettings_stageHttpParserInternals",
  };

  function stageLabel(stage: ObservedCompatibilityStage): string {
    const key = stageLabelKeys[stage.id];
    return key ? $_(key) : stage.label;
  }

  function stageDetail(stage: ObservedCompatibilityStage, report: ObservedCompatibilityReport): string {
    if (stage.id === "runtime-readiness") return `${report.adapterProfile} · ${report.runtimeVersion}`;
    if (stage.id === "source-registration" && stage.status === "PASS") return $_("extensionSettings_stageAnswered", { name: extension.name });
    if (stage.status === "NOT_OBSERVED") return $_("extensionSettings_stageNotReported");
    return "";
  }

  function stageStatusLabel(status: ObservedCompatibilityStage["status"]): string {
    switch (status) {
      case "PASS": return $_("extensionSettings_passed");
      case "FAIL": return $_("extensionSettings_failed");
      case "SKIPPED": return $_("extensionSettings_skipped");
      case "UNSUPPORTED": return $_("extensionSettings_unsupported");
      case "NOT_OBSERVED": return $_("extensionSettings_notObserved");
      case "TIMED_OUT": return $_("extensionSettings_timedOut");
      case "CANCELLED": return $_("extensionSettings_cancelled");
      default: return $_("extensionSettings_inconclusive");
    }
  }

  function stageTone(status: ObservedCompatibilityStage["status"]): "ok" | "warn" | "danger" | "" {
    if (status === "PASS") return "ok";
    if (status === "FAIL" || status === "TIMED_OUT") return "danger";
    return status === "INCONCLUSIVE" ? "warn" : "";
  }

  const canCheckCompatibility = $derived(Boolean(onCheckCompatibility)
    && (Boolean(compatibilityReport) || (extension.kind === "manga" && extension.isInstalled)));
  const showsCompatibility = $derived(!preferenceLoading && (Boolean(compatibilityReport) || canCheckCompatibility));
  // The runtime answers with the four stages together, so a running check has no stage to point at.
  const compatibilityMeta = $derived([
    compatibilityReport
      ? compatibilityReport.runtimeScope === "REMOTE_SHARED" ? $_("extensionSettings_remoteRuntime") : $_("extensionSettings_localRuntime")
      : "",
    compatibilityBusy
      ? $_("extensionSettings_checkingNow")
      : compatibilityReport
        ? $_("extensionSettings_checkedWhen", { when: formatRelativeTimeInline(compatibilityReport.completedAt) })
        : "",
  ].filter(Boolean).join(" · "));

  const note = $derived.by(() => {
    if (fields.length === 0) return "";
    if (isNovel) return $_("extensionSettings_novelSettingsHint");
    return isReadOnly ? $_("extensionSettings_noteRemote") : $_("extensionSettings_noteNextSearch");
  });
  const hasFooter = $derived(!extension.isInstalled || (!preferenceLoading && (Boolean(note) || canCheckCompatibility)));

  function install() {
    if (!busy) onInstall(extension);
  }

  function closeOpenList(): boolean {
    if (!openListKey) return false;
    openListKey = null;
    return true;
  }
</script>

{#snippet head(titleId: string)}
  <div class="identity">
    <img
      src={resolveServiceIconUrl(extension.iconUrl, { kind: "extension" })}
      alt=""
      decoding="async"
      onerror={(event) => applyServiceIconFallback(event, "extension")}
    />
    <div class="identityCopy">
      <h2 id={titleId}>{extension.name}</h2>
      <p class="meta">
        {#if isReadOnly}
          <Lock size={13} aria-hidden="true" />
        {:else}
          <span
            class={["ep-dot", preferenceLoadError ? "ep-dot--danger" : extension.isInstalled && (isNovel ? "ep-dot--accent" : "ep-dot--ok")]}
            aria-hidden="true"
          ></span>
        {/if}
        <span>{metaLine}</span>
      </p>
    </div>
  </div>
{/snippet}

{#snippet loadingState(text: string)}
  <div class="state" role="status">
    <CircleNotch size={12} weight="bold" class="anim-spin" aria-hidden="true" />
    <span>{text}</span>
  </div>
  <div aria-hidden="true">
    {#each [0, 1, 2] as row (row)}
      <div class="skeletonRow"><div><i></i><i></i></div><b></b></div>
    {/each}
  </div>
{/snippet}

{#snippet failedState(title: string, reason: string, retry?: () => void)}
  <div role="alert">
    <div class="state stateFailed">
      <Warning size={16} aria-hidden="true" />
      <span>{title}</span>
      {#if retry}<button type="button" class="ep-link" onclick={retry}>{$_("firstRun_sync_tryAgain")}</button>{/if}
    </div>
    <p class="why">{readableErrorText(reason)}</p>
  </div>
{/snippet}

{#snippet fieldRow(field: Field)}
  {@const saving = preferenceBusyKey === field.key}
  {@const listOpen = field.control === "multi" && openListKey === field.key}
  <div class="row" class:quiet={field.disabled && !saving}>
    <div class="copy">
      <div class="label">{field.title}</div>
      {#if summaryText(field)}<div class="desc">{summaryText(field)}</div>{/if}
      {#if saving}
        <div class="desc" role="status">{field.savingLabel}</div>
      {:else if preferenceErrors[field.key]}
        <div class="desc bad" role="alert">{readableErrorText(preferenceErrors[field.key])}</div>
      {/if}
    </div>
    {#if field.control === "switch"}
      <Switch label={field.title} checked={field.value === true} disabled={field.disabled} onchange={field.commit} />
    {:else if field.control === "select"}
      <span class="select">
        <select
          aria-label={field.title}
          value={String(field.value ?? "")}
          disabled={field.disabled}
          onchange={(event) => field.commit(event.currentTarget.value)}
        >
          {#each field.options as option, index (`${index}:${option.value}`)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
        <CaretDown size={14} aria-hidden="true" />
      </span>
    {:else if field.control === "multi"}
      <button
        type="button"
        class="pick"
        aria-label={`${field.title}: ${selectedOptionsLabel(field)}`}
        aria-expanded={listOpen}
        disabled={field.disabled && !saving}
        onclick={() => (openListKey = listOpen ? null : field.key)}
      >
        <span class="ep-trunc">{selectedOptionsLabel(field)}</span>
        <CaretDown size={14} aria-hidden="true" />
      </button>
    {:else if field.control === "text"}
      <input
        class="text"
        aria-label={field.title}
        type={field.secret ? "password" : "text"}
        autocomplete="off"
        spellcheck="false"
        maxlength={field.maxLength}
        value={String(field.value ?? "")}
        disabled={field.disabled}
        onchange={(event) => field.commit(event.currentTarget.value)}
      />
    {:else}
      <span class="unsupported">{$_("ui_unsupported")} {field.upstreamType}</span>
    {/if}
  </div>
  {#if listOpen}
    <div class="options" role="group" aria-label={field.title}>
      {#each field.options as option, index (`${index}:${option.value}`)}
        {@const selected = selectedOptions(field).includes(option.value)}
        <button type="button" class="ep-dlg-check" role="checkbox" aria-checked={selected} disabled={field.disabled} onclick={() => toggleOption(field, option.value)}>
          <span class="ep-check">{#if selected}<Check weight="bold" aria-hidden="true" />{/if}</span>
          <span>{option.label}</span>
        </button>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet detail(label: string, value: string)}
  <div class="detail"><dt>{label}</dt><dd>{value}</dd></div>
{/snippet}

{#snippet foot()}
  {#if !extension.isInstalled}
    <button type="button" class="ep-btn ep-btn--ghost" onclick={onClose}>{$_("ui_cancel")}<kbd aria-hidden="true">Esc</kbd></button>
    <button type="button" class="ep-btn ep-btn--primary" aria-busy={busy} disabled={busy} onclick={install}>
      {busy ? $_("sources_actions_installing") : $_("ui_installExtension")}<kbd aria-hidden="true">Enter</kbd>
    </button>
  {:else}
    {#if note}<p class="ep-dlg__note">{note}</p>{/if}
    {#if canCheckCompatibility}
      <button type="button" class="ep-btn" aria-busy={compatibilityBusy} disabled={compatibilityBusy} onclick={() => onCheckCompatibility?.(extension)}>
        {#if compatibilityBusy}
          {$_("extensionSettings_checking")}
        {:else}
          {compatibilityReport ? $_("extensionSettings_checkAgain") : $_("extensionSettings_checkCompatibility")}
        {/if}
      </button>
    {/if}
  {/if}
{/snippet}

<!-- Mass migration opens in the page, under a dialog's layer: this one steps aside and comes back after it. -->
{#if dismissible && !suspended}
  <Dialog
    title={extension.name}
    header={head}
    footer={hasFooter ? foot : undefined}
    onescape={closeOpenList}
    onconfirm={extension.isInstalled ? undefined : install}
    onclose={onClose}
  >
    <div class="content">
      {#if !extension.isInstalled}
        <p class="about">{$_("extensionSettings_descriptionAvailable", { name: extension.name })}</p>
      {:else if preferenceLoading}
        {@render loadingState($_("extensionSettings_loadingPreferences"))}
      {:else if preferenceLoadError}
        {@render failedState(
          $_("extensionSettings_preferencesLoadFailed"),
          preferenceLoadError,
          onRetryPreferences && (() => onRetryPreferences(extension)),
        )}
      {:else}
        {#if sourceGroup && preferenceGroups.length > 1}
          <label class="row">
            <span class="label">{$_("sources_table_source")}</span>
            <span class="select">
              <select
                value={sourceGroup.source.id}
                onchange={(event) => onSelectPreferenceSource(event.currentTarget.value)}
              >
                {#each preferenceGroups as group (group.source.id)}
                  <option value={group.source.id}>
                    {group.source.displayName || group.source.name} ({group.source.language.toUpperCase()})
                  </option>
                {/each}
              </select>
              <CaretDown size={14} aria-hidden="true" />
            </span>
          </label>
        {/if}
        {#if sourceGroup && sourceGroupLoading}
          {@render loadingState($_("extensionSettings_loadingSourcePreferences"))}
        {:else if sourceGroup?.error}
          {@const sourceId = sourceGroup.source.id}
          {@render failedState(
            $_("extensionSettings_sourcePreferencesFailed"),
            sourceGroup.error,
            () => onSelectPreferenceSource(sourceId),
          )}
        {:else if fields.length === 0}
          <p class="empty">{emptyText}</p>
        {:else}
          {#each fields as field (field.key)}
            {@render fieldRow(field)}
          {/each}
        {/if}
      {/if}
    </div>

    {#if showsCompatibility}
      <section>
        <h3 class="section">
          <span>{$_("extensionSettings_compatibility")}</span>
          {#if compatibilityMeta}
            <span class="sectionMeta">
              {#if compatibilityBusy}<CircleNotch size={12} weight="bold" class="anim-spin" aria-hidden="true" />{/if}
              <span>{compatibilityMeta}</span>
            </span>
          {/if}
        </h3>
        {#if compatibilityReport}
          <div class="compatibilityStages" aria-busy={compatibilityBusy}>
            {#each compatibilityReport.stages as stage (stage.id)}
              {@const stageNote = compatibilityBusy ? "" : stageDetail(stage, compatibilityReport)}
              <div class="stage">
                <div>
                  <div class="stageName">{stageLabel(stage)}</div>
                  {#if compatibilityBusy || stageNote}<div class="stageDetail">{stageNote || " "}</div>{/if}
                </div>
                {#if !compatibilityBusy}
                  <span class={["result", stageTone(stage.status)]}><span class="resultDot" aria-hidden="true"></span>{stageStatusLabel(stage.status)}</span>
                {/if}
              </div>
            {/each}
          </div>
        {:else}
          <p class="never">{$_("extensionSettings_noCompatibility")}</p>
        {/if}
      </section>
    {/if}

    <div class="more">
      <button type="button" class="ep-link" aria-expanded={detailsOpen} onclick={() => (detailsOpen = !detailsOpen)}>
        {$_("ui_extensionDetails")}<span class="turn" class:open={detailsOpen}><CaretDown size={12} aria-hidden="true" /></span>
      </button>
      {#if canMassMigrate && onMassMigration}
        <button type="button" class="ep-link" disabled={busy} onclick={() => onMassMigration?.(extension)}>{$_("massMigration_title")}</button>
      {/if}
      {#if extension.isInstalled}
        <button type="button" class="ep-link ep-link--danger" disabled={busy}
          aria-label={askingRemoval ? $_("sources_card_confirmRemove", { name: extension.name }) : undefined}
          onclick={() => { if (askingRemoval) onRemove(extension); askingRemoval = !askingRemoval; }}
          onblur={() => (askingRemoval = false)}>{askingRemoval ? $_("sources_card_askRemove") : $_("sources_actions_remove")}</button>
      {/if}
    </div>
    {#if extension.isObsolete}
      <p class="obsolete">{$_("ui_thisExtensionIsMarkedObsoleteByTheRepository")}</p>
    {/if}
    {#if detailsOpen}
      <dl class="details">
        {@render detail($_("ui_package"), extension.pkgName)}
        {@render detail($_("ui_installState"), `${installStateLabel} · ${originLabel}`)}
        {@render detail(isNovel ? $_("sources_table_repository") : $_("ui_apkPackage"), repositoryLabel)}
        {#if artifactLabel !== repositoryLabel}
          {@render detail(isNovel ? $_("ui_pluginArtifact") : $_("ui_apkPackage"), artifactLabel)}
        {/if}
        {#if isNovel && extension.novelPluginId}
          {@render detail($_("ui_novelPluginId"), extension.novelPluginId)}
        {/if}
      </dl>
    {/if}
  </Dialog>
{/if}

<style>
  .identity {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .identity img {
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: var(--ep-radius-layer);
    object-fit: cover;
  }

  .identityCopy { min-width: 0; }

  .meta {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 3px 0 0;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 18px;
  }

  .meta :global(svg) { flex: none; }

  .content { margin-top: 12px; }

  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 24px;
    align-items: center;
    min-height: 56px;
    font-size: 14px;
  }

  .copy {
    min-width: 0;
    padding: 4px 0;
  }

  .label {
    font-weight: 500;
    line-height: 18px;
  }

  .desc {
    margin-top: 2px;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 18px;
    overflow-wrap: anywhere;
  }

  .desc.bad { color: var(--ep-danger); }

  .select {
    position: relative;
    display: inline-flex;
    max-width: 240px;
  }

  .select :global(svg),
  .pick :global(svg) {
    flex: none;
    color: var(--ep-ink-3);
  }

  .select :global(svg) {
    position: absolute;
    top: 10px;
    right: 0;
    pointer-events: none;
  }

  select,
  .pick,
  .text {
    height: 34px;
    border: 0;
    background: transparent;
    box-shadow: var(--ep-field-line);
    color: var(--ep-ink-1);
    font: inherit;
    font-weight: 500;
    transition: color 140ms var(--ep-ease-out);
  }

  select {
    max-width: 100%;
    padding: 0 22px 0 0;
    appearance: none;
    cursor: default;
    field-sizing: content;
    text-overflow: ellipsis;
  }

  option {
    background: var(--ep-bg-overlay);
    color: var(--ep-ink-1);
  }

  .pick {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 240px;
    padding: 0;
  }

  .text {
    width: 200px;
    padding: 0;
    font-weight: 400;
  }

  select:hover,
  .pick:hover { color: var(--ep-accent); }

  select:focus-visible,
  .pick:focus-visible,
  .text:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
  }

  /* Read-only: the values stay readable, the controls go quiet. */
  .quiet :is(.select, .pick, .text) {
    opacity: 0.45;
    pointer-events: none;
  }

  .unsupported {
    max-width: 200px;
    color: var(--ep-ink-3);
    font-size: 13px;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .options { padding: 0 0 8px 2px; }

  .state {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    color: var(--ep-ink-2);
    font-size: 13.5px;
  }

  .state :global(svg) { flex: none; }
  .stateFailed { color: var(--ep-danger); }
  .state .ep-link { margin-left: auto; font-size: inherit; }

  .why {
    max-width: 46ch;
    margin: 0;
    padding: 8px 2px 0;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 19px;
    overflow-wrap: anywhere;
  }

  .about {
    margin: 0;
    padding-top: 4px;
    color: var(--ep-ink-2);
    font-size: 14px;
    line-height: 21px;
    text-wrap: pretty;
  }

  .empty,
  .never {
    max-width: 44ch;
    margin: 0;
    padding: 8px 0 2px;
    color: var(--ep-ink-3);
    font-size: 14px;
    line-height: 19px;
  }

  .skeletonRow {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 120px;
    column-gap: 24px;
    align-items: center;
    min-height: 56px;
  }

  .skeletonRow :is(i, b) {
    display: block;
    background: var(--ep-hover);
  }

  .skeletonRow i {
    width: 70%;
    height: 10px;
    border-radius: var(--ep-radius-control-thumb);
  }

  .skeletonRow i + i {
    width: 55%;
    height: 8px;
    margin-top: 7px;
  }

  .skeletonRow b {
    height: 30px;
    border-radius: var(--ep-radius-md);
  }

  .section {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin: 24px 0 4px;
    color: var(--ep-ink-3);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .sectionMeta {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    margin-left: auto;
    font-weight: 400;
  }

  .sectionMeta > span { display: inline-block; }
  .sectionMeta > span::first-letter { text-transform: uppercase; }

  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 18px;
    align-items: center;
    min-height: 50px;
    font-size: 14px;
    line-height: 18px;
  }

  .stageDetail {
    margin-top: 1px;
    color: var(--ep-ink-3);
    font-size: 12.5px;
    overflow-wrap: anywhere;
  }

  .result {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--ep-ink-3);
    font-size: 13px;
    font-weight: 500;
  }

  .result.ok { color: var(--ep-ok); }
  .result.warn { color: var(--ep-warn); }
  .result.danger { color: var(--ep-danger); }

  .resultDot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }

  .more {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 20px;
    margin-top: 20px;
    /* Room for the focus ring inside the scrolling body. */
    padding: 2px 0;
  }

  .more .ep-link--danger { margin-left: auto; }

  .turn {
    display: inline-flex;
    transition: rotate 160ms var(--ep-ease-out);
  }

  .turn.open { rotate: 180deg; }

  .obsolete {
    margin: 10px 0 0;
    color: var(--ep-warn);
    font-size: 13px;
    line-height: 18px;
  }

  .details { margin: 8px 0 0; }

  .detail {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    column-gap: 16px;
    align-items: baseline;
    padding: 6px 0;
    font-size: 13px;
    line-height: 18px;
  }

  dt { color: var(--ep-ink-3); }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
    user-select: text;
  }
</style>
