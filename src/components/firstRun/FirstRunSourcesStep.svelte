<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { _, appliedAppLanguage } from "../../lib/i18n/runtime";
  import { operationError, restoreNote } from "../../lib/i18n/operationPresentation";
  import { CaretDown, CaretLeft, CaretRight, ArrowClockwise, Check, DownloadSimple, GitBranch, Info, Link, MagnifyingGlass, Plus, WarningCircle } from "phosphor-svelte";
  import { currentAppLocale } from "../../lib/i18n/format";
  import { displayNames } from "../../lib/i18n/intlCache";
  import { joinScene } from "./sceneMotion";
  import { arrive, findByData, flash, pulse } from "../../lib/motion/firstRunMotion";
  import FirstRunTitle from "./FirstRunTitle.svelte";
  import { resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { resolveExtensionStoreInputUrl } from "../../lib/manga/runtime/storeUrl";
  import {
    catalogLanguageForLocale,
    firstRunExtensionLanguages,
    isMultiLanguageExtension,
    visibleFirstRunExtensions,
    type FirstRunExtension,
    type FirstRunRepository,
    type FirstRunSourceKind,
    type FirstRunSourcesWorkflow,
  } from "../../lib/setup/firstRunSourcesWorkflow";
  import { addToast, store, updateSettings } from "../../store/state.svelte";
  import { repositoryAvatar } from "../../lib/repositoryIdentity";

  const BADGE_TONES = ["a", "b", "c", "d", "e", "f", "g"] as const;
  let brokenExtensionIcons = $state<string[]>([]);

  function initialsFor(label: string): string {
    const words = label.trim().split(/[\s._-]+/).filter(Boolean);
    if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
    return label.trim().slice(0, 2).toUpperCase() || "EX";
  }

  function toneFor(key: string): (typeof BADGE_TONES)[number] {
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    return BADGE_TONES[hash % BADGE_TONES.length];
  }

  function hasRealIcon(url: string | null | undefined, id: string): boolean {
    if (!url || brokenExtensionIcons.includes(id)) return false;
    const resolved = resolveServiceIconUrl(url, { kind: "extension" });
    return Boolean(resolved && !resolved.startsWith("data:image/svg+xml"));
  }

  interface Props {
    workflow: FirstRunSourcesWorkflow;
    requiredKinds?: FirstRunSourceKind[];
    backupExtensionIds?: Record<string, readonly string[]>;
    onBack?: () => void;
    onContinue?: () => void;
    /** Lets a fresh setup move on without sources; they can be added later in Settings. */
    onSkip?: () => void;
  }

  let {
    workflow,
    requiredKinds = ["manga"],
    backupExtensionIds = {},
    onBack = () => {},
    onContinue = () => {},
    onSkip,
  }: Props = $props();

  let kind = $state<FirstRunSourceKind>(untrack(() => requiredKinds[0] ?? "manga"));
  let url = $state("");
  let extensionQuery = $state("");
  let visibleCounts = $state<Record<string, number>>({});
  let repositories = $state<FirstRunRepository[]>(untrack(() => [...workflow.repositories]));
  let workflowVersion = $state(0);
  let working = $state(false);
  // A list read while the step before was open shows at once; a newer one replaces it quietly.
  let loading = $state(untrack(() => !workflow.hydrated));
  let error = $state<{ cause: unknown; fallback: string } | null>(null);
  let warnings = $state<readonly string[]>([]);
  let missingRepositoryAvatars = $state<string[]>([]);
  let ready = $derived.by(() => {
    workflowVersion;
    return requiredKinds.length === 0
      ? workflow.isReady()
      : requiredKinds.every((required) => workflow.isReady(required));
  });

  let mounted = false;
  onMount(() => {
    mounted = true;
    const unsubscribe = workflow.subscribe(() => {
      warnings = workflow.warnings;
      repositories = workflow.repositories.map((repository) => ({ ...repository, extensions: repository.extensions.map((extension) => ({ ...extension })) }));
      workflowVersion += 1;
    });
    // Coming back while extensions still install, the list on screen is the current one.
    if (!workflow.busy) {
      void workflow.hydrate().catch((cause) => {
        if (mounted && loading) error = { cause, fallback: "firstRun.sources.loadError" };
      }).finally(() => {
        if (mounted) loading = false;
      });
    }
    return () => { mounted = false; unsubscribe(); };
  });

  let refreshingId = $state<string | null>(null);
  /* Installs queue behind each other and leave the rest of the step free; adding a repository or
     reading one again changes the list itself, so those wait for a quiet moment. */
  const installing = $derived.by(() => { workflowVersion; return workflow.busy && !working; });

  async function refreshRepository(repository: FirstRunRepository) {
    if (working || loading || workflow.busy) return;
    working = true;
    refreshingId = repository.id;
    error = null;
    try {
      await workflow.refreshRepository(repository.id);
    } catch (cause) {
      error = { cause, fallback: "firstRun.sources.refreshError" };
    } finally {
      refreshingId = null;
      working = false;
    }
  }

  async function retryLoad() {
    if (working || loading || workflow.busy) return;
    loading = true;
    error = null;
    try {
      await workflow.hydrate();
    } catch (cause) {
      error = { cause, fallback: "firstRun.sources.loadError" };
    } finally {
      loading = false;
    }
  }

  let urlMissing = $state(false);
  let urlInvalid = $state(false);
  let addError = $state<unknown>(null);
  /* What is wrong with the link stays under its field, where it can be corrected. */
  const urlError = $derived(urlMissing ? $_("firstRun.sources.urlRequired")
    : urlInvalid ? $_("sources_runtime_invalidRepositoryUrl")
    : addError ? operationError(addError, "firstRun.sources.addError", $_) : "");
  let repoField = $state<HTMLElement>();

  function isRepositoryLink(value: string): boolean {
    try {
      if (kind === "manga") resolveExtensionStoreInputUrl(value.trim());
      else new URL(value.trim());
      return true;
    } catch {
      return false;
    }
  }

  async function addRepository() {
    if (working || loading) return;
    urlMissing = !url.trim();
    urlInvalid = !urlMissing && !isRepositoryLink(url);
    if (urlMissing || urlInvalid) {
      addError = null;
      repoField?.classList.remove("shake");
      void repoField?.offsetWidth;
      repoField?.classList.add("shake");
      repoField?.querySelector("input")?.focus();
      return;
    }
    addError = null;
    working = true;
    error = null;
    try {
      await workflow.addRepository(kind, url);
      repositories = [...workflow.repositories];
      workflowVersion += 1;
      url = "";
    } catch (cause) {
      addError = cause;
    } finally {
      working = false;
    }
  }

  async function install(repository: FirstRunRepository, extension: FirstRunExtension) {
    if (loading) return;
    error = null;
    try {
      await workflow.installExtension(repository.id, extension.id);
      if (mounted) void tick().then(() => flash(findByData(document, "extension", `${repository.id}:${extension.id}`)));
    } catch (cause) {
      reportInstallFailure(cause, "firstRun.sources.installError", extension.name);
    }
  }

  /** The step may be behind by the time an install fails; the notice strip says it then. */
  function reportInstallFailure(cause: unknown, fallback: string, name?: string) {
    if (mounted) error = { cause, fallback };
    else addToast({ kind: "error", title: operationError(cause, fallback, $_), body: name });
  }

  async function installAll(repository: FirstRunRepository) {
    const selectedIds = backupExtensionIds[repository.id] ?? [];
    if (loading || selectedIds.length === 0) return;
    error = null;
    try {
      await workflow.installAll(repository.id, selectedIds);
    } catch (cause) {
      reportInstallFailure(cause, "firstRun.sources.installAllError");
    }
  }

  $effect(() => {
    if (ready) void tick().then(() => pulse(document.querySelector(".fr-sources-continue")));
  });

  function continueSetup() {
    if (!ready || loading) return;
    onContinue();
  }

  const showNsfw = $derived(store.settings.showNsfw === true);
  const visibleRepositories = $derived(repositories.filter((repository) => repository.kind === kind));
  const installedCount = $derived(
    repositories.reduce(
      (sum, repository) => sum + repository.extensions.filter((extension) => extension.installed).length,
      0,
    ),
  );
  const catalogs = ["manga", "novels"] as const;
  const catalogCounts = $derived(Object.fromEntries(catalogs.map((type) => [
    type,
    repositories.filter((repository) => repository.kind === type)
      .reduce((count, repository) => count + visibleFirstRunExtensions(repository.extensions, showNsfw).length, 0),
  ])));
  const entireResultsVisible = $derived(visibleRepositories.every((repository) =>
    filteredExtensions(repository).length <= (visibleCounts[repository.id] ?? 12),
  ));
  const installable = $derived(visibleRepositories.map((repository) => ({
    repository,
    ids: filteredExtensions(repository).slice(0, visibleCounts[repository.id] ?? 12)
      .filter((extension) => !extension.installed && extension.status !== "installing").map((extension) => extension.id),
  })).filter(({ ids }) => ids.length > 0));

  const languageOptions = $derived(firstRunExtensionLanguages(visibleRepositories.flatMap((repository) => visibleFirstRunExtensions(repository.extensions, showNsfw))));
  let chosenLanguage = $state<string | null>(null);
  // Until a language is picked, large catalogs open on the app language; a restore keeps everything visible.
  const language = $derived.by(() => {
    if (chosenLanguage !== null && (chosenLanguage === "" || languageOptions.includes(chosenLanguage))) return chosenLanguage;
    if (Object.keys(backupExtensionIds).length > 0) return "";
    const locale = appliedAppLanguage() ?? (typeof navigator === "undefined" ? "en" : navigator.language);
    return catalogLanguageForLocale(languageOptions, locale) ?? "";
  });

  function languageLabel(lang: string): string {
    if (lang.trim().toLowerCase() === "other") return $_("firstRun.sources.languageOther");
    if (!/^[a-z]{2,3}([-_][a-z0-9]{2,4})?$/i.test(lang)) return lang;
    try {
      const locale = appliedAppLanguage() ?? "en";
      const label = displayNames(locale, "language").of(lang.replace("_", "-")) ?? lang;
      return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
    } catch {
      return lang;
    }
  }

  function matchingExtensions(repository: FirstRunRepository, withNsfw: boolean, lang: string) {
    const query = extensionQuery.trim().toLowerCase();
    return visibleFirstRunExtensions(repository.extensions, withNsfw)
      .filter((extension) => !lang || extension.lang.trim() === lang || isMultiLanguageExtension(extension.lang))
      .filter((extension) => !query || `${extension.name} ${extension.lang} ${extension.id}`.toLowerCase().includes(query));
  }

  function filteredExtensions(repository: FirstRunRepository) {
    return matchingExtensions(repository, showNsfw, language);
  }

  /* An empty search names the filter that hides its matches, with the way to lift it. */
  function hiddenMatches(repository: FirstRunRepository): "adult" | "language" | null {
    if (!extensionQuery.trim()) return null;
    if (!showNsfw && matchingExtensions(repository, true, language).length > 0) return "adult";
    if (language && matchingExtensions(repository, showNsfw, "").length > 0) return "language";
    return !showNsfw && matchingExtensions(repository, true, "").length > 0 ? "adult" : null;
  }

  async function installShownExtensions() {
    if (loading || !entireResultsVisible || installable.length === 0) return;
    error = null;
    try {
      await Promise.all(installable.map(({ repository, ids }) => workflow.installAll(repository.id, ids)));
    } catch (cause) {
      reportInstallFailure(cause, "firstRun.sources.installAllError");
    }
  }

  const numbers = $derived((void appliedAppLanguage(), new Intl.NumberFormat(currentAppLocale())));

  /** The sentence around a repository's count, so the number alone can stand out. */
  function extensionCount(repository: FirstRunRepository): { before: string; count: string; after: string } {
    const count = numbers.format(visibleFirstRunExtensions(repository.extensions, showNsfw).length);
    const label = $_("firstRun.sources.extensionCount", { kind: $_(repository.kind === "manga" ? "firstRun.sources.comics" : "common_books"), count });
    const at = label.lastIndexOf(count);
    return { before: label.slice(0, at), count, after: label.slice(at + count.length) };
  }

  function toggleNsfw() {
    updateSettings({ showNsfw: !showNsfw });
    visibleCounts = {};
  }
</script>

<div class="sources-split">
  <div class="sources-left">
    <FirstRunTitle text={$_("firstRun.sources.title")} />
    <p class="fr-lede" data-enter>{$_("firstRun.sources.lede")}</p>
    {#if requiredKinds.length > 1 && !ready}
      <div class="fr-notice" data-enter><Info size={18} /><span>{$_("firstRun.sources.mixedBackup")}</span></div>
    {/if}

    <form class="repo-entry" data-enter onsubmit={(event) => { event.preventDefault(); void addRepository(); }}>
      <span class="fr-select repo-type">
        <select aria-label={$_("firstRun.sources.type")} bind:value={kind}>
          <option value="manga">{$_("firstRun.sources.comics")}</option>
          <option value="novels">{$_("common_books")}</option>
        </select>
        <CaretDown size={14} aria-hidden="true" />
      </span>
      <label class="fr-field repo-field" class:is-invalid={urlError} bind:this={repoField}>
        <Link size={15} />
        <input bind:value={url} aria-label={$_("firstRun.sources.url")} placeholder={$_("firstRun.sources.urlPlaceholder")} disabled={working} oninput={() => { urlMissing = false; urlInvalid = false; addError = null; }} />
      </label>
      <button class="fr-btn fr-btn--small" type="submit" disabled={working || loading}>
        {#if working && url.trim()}<span class="fr-dots"><i></i><i></i><i></i></span>{/if}{$_("firstRun.sources.add")}
      </button>
    </form>
    <div class="fr-field-error" class:is-visible={urlError} role="alert">{urlError}</div>

    {#if error}<div class="fr-error" role="alert"><WarningCircle size={18} /><span>{operationError(error.cause, error.fallback, $_)}</span><button class="fr-link" type="button" disabled={working || loading || installing} onclick={retryLoad}>{$_("firstRun.sources.reload")}</button></div>{/if}
    {#each warnings as warning}<div class="fr-notice" role="status"><Info size={18} /><span>{restoreNote(warning, $_)}</span><button class="fr-link" type="button" disabled={working || loading || installing} onclick={retryLoad}>{$_("firstRun.sources.retry")}</button></div>{/each}

    {#if repositories.length > 0}
      <div class="repo-summary-block" data-enter use:joinScene={{ order: 2 }}>
        <div class="fr-section-label">{$_("firstRun.sources.repositories")}</div>
        {#each repositories as repo (`summary:${repo.kind}:${repo.id}`)}
          {@const avatar = repositoryAvatar(repo.url)}
          {@const extensions = extensionCount(repo)}
          <div class="fr-row">
            <span class="fr-repo-avatar" data-tone={toneFor(repo.name)} aria-hidden="true">
              {#if avatar && !missingRepositoryAvatars.includes(avatar)}
                <img src={avatar} alt="" loading="lazy" decoding="async" onerror={() => (missingRepositoryAvatars = [...missingRepositoryAvatars, avatar])} />
              {:else}
                <span class="fr-badge-initials">{initialsFor(repo.name).slice(0, 1)}</span>
              {/if}
            </span>
            <span class="fr-row-copy">
              <strong>{repo.name}</strong>
              <small>{extensions.before}<b>{extensions.count}</b>{extensions.after}{#if repo.builtin}{" · "}{$_("firstRun.sources.builtinChip").toLowerCase()}{/if}</small>
            </span>
            {#if (backupExtensionIds[repo.id]?.length ?? 0) > 0 && repo.extensions.some((extension) => !extension.installed && backupExtensionIds[repo.id].includes(extension.id))}
              <button class="fr-link" type="button" disabled={loading} onclick={() => installAll(repo)}><DownloadSimple size={15} /> {$_("firstRun.sources.installAll")}</button>
            {/if}
            <button class="fr-link fr-link--quiet repo-refresh" class:is-refreshing={refreshingId === repo.id} type="button" aria-busy={refreshingId === repo.id} disabled={working || loading || installing} aria-label={$_("firstRun.sources.refresh", { name: repo.name })} onclick={() => refreshRepository(repo)}><ArrowClockwise size={15} /></button>
          </div>
        {/each}
      </div>
    {:else if loading}
      <!-- Takes the room of the row that is coming, so the title and the form stay where they are. The first
           start of the source server can take many seconds, so it says what it waits for. -->
      <div class="repo-summary-block">
        <div class="fr-section-label">{$_("firstRun.sources.repositories")}</div>
        <div class="fr-row">
          <span class="fr-repo-avatar is-loading" aria-hidden="true"><span class="fr-spinner"></span></span>
          <span class="fr-row-copy" role="status"><strong>{$_("firstRun.sources.loading")}</strong><small>{$_("firstRun.sources.loadingHint")}</small></span>
        </div>
      </div>
    {/if}

    <div class="sources-nsfw-row" data-enter>
        <div>
          <strong>{$_("firstRun.sources.showNsfw")}</strong>
          <small>{$_("firstRun.sources.showNsfwHint")}</small>
        </div>
        <button class="fr-switch nsfw-toggle" type="button" role="switch" aria-checked={showNsfw} aria-label={$_("firstRun.sources.showNsfw")} title={$_("firstRun.sources.showNsfwHint")} onclick={toggleNsfw}>
          <span class="fr-switch-track"><span class="fr-switch-knob"></span></span>
        </button>
    </div>
  </div>

  <div class="sources-right">
    <div class="catalog-head" data-enter>
      <div class="catalog-kinds" role="group" aria-label={$_("firstRun.sources.type")}>
        {#each catalogs as type (type)}
          <button type="button" aria-pressed={kind === type} disabled={loading} onclick={() => { kind = type; }}>
            {$_(type === "manga" ? "firstRun.sources.comics" : "common_books")}
            {#if !loading}<small aria-hidden="true">{numbers.format(catalogCounts[type])}</small>{/if}
          </button>
        {/each}
      </div>
      {#if entireResultsVisible && installable.length > 0 && Object.keys(backupExtensionIds).length === 0}
        <button class="fr-link install-shown" type="button" disabled={loading} onclick={installShownExtensions}>{$_("firstRun.sources.installAll")}</button>
      {/if}
    </div>
    {#if visibleRepositories.length > 0}
        <label class="fr-field extension-search" data-enter use:joinScene={{ order: 5 }}><MagnifyingGlass size={15} /><input type="search" value={extensionQuery} aria-label={$_("firstRun.sources.search")} placeholder={$_("firstRun.sources.searchPlaceholder")} oninput={(event) => { extensionQuery = event.currentTarget.value; visibleCounts = {}; }} /></label>
        {#if languageOptions.length > 1}
          <span class="fr-select language-filter" data-enter use:joinScene={{ order: 6 }}>
            <select aria-label={$_("firstRun.sources.language")} value={language} onchange={(event) => { chosenLanguage = event.currentTarget.value; visibleCounts = {}; }}>
              <option value="">{$_("firstRun.sources.allLanguages")}</option>
              {#each languageOptions as lang (lang)}<option value={lang}>{languageLabel(lang)}</option>{/each}
            </select>
            <CaretDown size={12} aria-hidden="true" />
          </span>
        {/if}
    {/if}

    <div class="repository-list" data-enter class:is-loaded={visibleRepositories.length > 0} aria-live="polite">
      {#if loading}
        <div class="fr-skeleton"></div><div class="fr-skeleton" style:opacity=".75"></div><div class="fr-skeleton" style:opacity=".5"></div>
      {/if}
      {#each visibleRepositories as repository (`${repository.kind}:${repository.id}`)}
        {@const filtered = filteredExtensions(repository)}
        {@const visibleCount = visibleCounts[repository.id] ?? 12}
        <section class="repository" in:arrive>
          <div class="extension-list">
            {#each filtered.slice(0, visibleCount) as extension (extension.id)}
              <div
                class="fr-row extension"
                class:is-installing={extension.status === "installing"}
                class:is-installed={extension.installed}
                data-extension={`${repository.id}:${extension.id}`}
              >
                <span class="fr-mark ext-mark" data-tone={toneFor(extension.name)}>
                  {#if hasRealIcon(extension.iconUrl, extension.id)}
                    <img src={resolveServiceIconUrl(extension.iconUrl, { kind: "extension" })} alt="" onerror={() => { brokenExtensionIcons = [...brokenExtensionIcons, extension.id]; }} />
                  {:else}
                    <span class="fr-badge-initials">{initialsFor(extension.name)}</span>
                  {/if}
                </span>
                <span class="fr-row-copy"><strong>{extension.name}{#if extension.nsfw}<em class="nsfw-badge">{$_("firstRun.sources.nsfwBadge")}</em>{/if}</strong><small>{#if isMultiLanguageExtension(extension.lang)}{$_("firstRun.sources.allLanguages")}{:else}<span class="ext-lang">{extension.lang}</span>{/if} · {extension.version}</small></span>
                {#if extension.installed}
                  <span class="install-state is-done" in:arrive><Check size={14} weight="bold" />{$_("firstRun.sources.installed")}</span>
                {:else if extension.status === "installing"}
                  <span class="install-state" role="status"><span class="fr-spinner"></span>{$_(extension.action === "enable" ? "firstRun.sources.enabling" : "firstRun.sources.installing")}</span>
                {:else}
                  <button class={extension.error ? "install-state install-retry" : "fr-btn fr-btn--small"} data-install type="button" disabled={loading} title={extension.error ? operationError(extension.error, "firstRun.sources.installError", $_) : undefined} aria-label={$_(extension.action === "enable" ? "firstRun.sources.enableNamed" : "firstRun.sources.installNamed", { name: extension.name })} onclick={() => install(repository, extension)}>
                    {#if extension.error}<WarningCircle size={14} weight="bold" />{$_("firstRun.sources.retry")}{:else}{$_(extension.action === "enable" ? "firstRun.sources.enable" : "firstRun.sources.install")}{/if}
                  </button>
                {/if}
              </div>
            {:else}
              {@const hidden = hiddenMatches(repository)}
              {#if hidden === "adult"}
                <div class="fr-empty no-match"><span>{$_("firstRun.sources.noMatchAdult")}</span><button class="fr-link" type="button" onclick={toggleNsfw}>{$_("firstRun.sources.showNsfw")}</button></div>
              {:else if hidden === "language"}
                <div class="fr-empty no-match"><span>{$_("firstRun.sources.noMatchLanguage")}</span><button class="fr-link" type="button" onclick={() => (chosenLanguage = "")}>{$_("firstRun.sources.allLanguages")}</button></div>
              {:else}
                <div class="fr-empty">{$_(extensionQuery.trim() ? "firstRun.sources.noMatch" : "firstRun.sources.noCompatible")}</div>
              {/if}
            {/each}
          </div>
        </section>
      {:else}
        {#if !loading}<div class="fr-empty">{$_("firstRun.sources.empty")}</div>{/if}
      {/each}
    </div>
    <div class="show-more" data-enter>
      {#each visibleRepositories as repository (`${repository.kind}:${repository.id}`)}
        {@const visibleCount = visibleCounts[repository.id] ?? 12}
        {@const hidden = filteredExtensions(repository).length - visibleCount}
        {#if hidden > 0}
          <button type="button" onclick={() => { visibleCounts[repository.id] = visibleCount + 12; }}>{$_("firstRun.sources.showMore", { count: numbers.format(hidden), repository: repository.name })}</button>
        {/if}
      {/each}
    </div>
  </div>
</div>

<div class="fr-footer">
  <button class="fr-btn" type="button" onclick={onBack}><CaretLeft class="fr-arrow-back" size={16} /> {$_("firstRun.sources.back")}</button>
  {#if !ready && !loading && onSkip}<small class="footer-hint">{$_("firstRun.sources.needsExtension")}</small>{/if}
  <span class="fr-spacer"></span>
  {#if installedCount > 0}<span class="installed-meta">{installedCount === 1 ? $_("firstRun.sources.installedOne") : $_("firstRun.sources.installedCount", { count: numbers.format(installedCount) })}</span>{/if}
  {#if !ready && onSkip}<button class="fr-btn" type="button" disabled={working || loading} onclick={onSkip}>{$_("firstRun.sources.doLater")}</button>{/if}
  <button class="fr-btn fr-btn--primary fr-sources-continue" type="button" disabled={!ready || working || loading} onclick={continueSetup}>{$_("firstRun.sources.continue")}</button>
</div>

<style>
  .sources-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
    align-items: stretch;
    gap: 4cqw;
    padding: 4cqh 0 12px;
  }
  .sources-left { min-width: 0; display: flex; flex-direction: column; align-self: center; }
  .sources-right { min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; }
  .installed-meta { margin-right: 12px; color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }

  .repo-entry { display: flex; align-items: flex-start; gap: 8px; margin-top: 24px; }
  .repo-field { flex: 1; min-width: 0; }
  .repo-entry .fr-btn { height: 34px; }
  .fr-select { position: relative; display: inline-flex; align-items: center; flex: none; color: var(--ep-ink-2); }
  .fr-select select { appearance: none; max-width: 100%; padding: 0 18px 0 0; border: 0; color: inherit; background: transparent; font: inherit; letter-spacing: inherit; cursor: pointer; }
  .fr-select select:hover:not(:disabled) { color: var(--ep-ink-1); }
  .fr-select select:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 2px; border-radius: 4px; }
  .fr-select :global(svg) { position: absolute; right: 2px; pointer-events: none; color: var(--ep-ink-3); }
  .repo-type { max-width: 38%; border-radius: var(--ep-radius-md); color: var(--ep-ink-1); background: var(--ep-hover); font-size: 13px; font-weight: 500; }
  .repo-type select { height: 34px; padding: 0 28px 0 10px; }
  .repo-type select:focus-visible { border-radius: inherit; }
  .repo-type :global(svg) { right: 8px; }

  .sources-left :is(.fr-notice, .fr-error) { margin-top: 14px; }

  .fr-row-copy b { color: var(--ep-ink-2); font-weight: 500; }
  .repo-refresh { width: 30px; height: 30px; flex: none; justify-content: center; }
  .repo-refresh.is-refreshing { opacity: 1; }
  .repo-refresh.is-refreshing :global(svg) { animation: sources-turn 900ms linear infinite; }
  .sources-nsfw-row { margin-top: 24px; display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
  .sources-nsfw-row strong { display: block; color: var(--ep-ink-1); font-size: 13px; font-weight: 500; line-height: 18px; }
  .sources-nsfw-row small { display: block; margin-top: 2px; color: var(--ep-ink-3); font-size: 12px; line-height: 18px; }
  .sources-nsfw-row .fr-switch { margin-top: 2px; }

  .catalog-head { flex: none; display: flex; align-items: baseline; gap: 12px; }
  .catalog-kinds { margin-right: auto; display: flex; align-items: baseline; gap: 18px; }
  .catalog-kinds button { display: flex; align-items: center; padding: 0; color: var(--ep-ink-3); font-size: 17px; font-weight: 600; line-height: 22px; letter-spacing: -0.015em; cursor: pointer; }
  .catalog-kinds button[aria-pressed="true"] { color: var(--ep-ink-1); }
  .catalog-kinds button:hover:not(:disabled) { color: var(--ep-ink-1); }
  .catalog-kinds small { margin-left: 6px; color: var(--ep-ink-3); font-size: 12px; font-weight: 500; line-height: 16px; letter-spacing: normal; font-variant-numeric: tabular-nums; }
  .install-shown { color: var(--ep-accent) !important; }
  .extension-search { flex: none; margin-top: 14px; }
  /* Stands where the list's heading goes: it says what the rows below are. */
  .language-filter { align-self: flex-start; max-width: 100%; margin: 26px 0 6px; color: var(--ep-ink-3); font-size: 12px; font-weight: 500; }
  .language-filter select { height: 18px; line-height: 18px; field-sizing: content; }
  .footer-hint { min-width: 0; color: var(--ep-ink-3); font-size: 12px; line-height: 1.4; }

  .repository-list {
    flex: 0 1 auto;
    min-height: 0;
    margin: 0 -12px;
    padding: 0 12px 16px;
    overflow-y: auto;
    scrollbar-width: none;
    mask-image: linear-gradient(black calc(100% - 28px), transparent);
  }
  /* The catalog keeps its height, so the search field stays put while the results shrink. */
  .repository-list.is-loaded { flex-grow: 1; }
  .repository-list .fr-skeleton { height: 40px; margin-top: 10px; }
  .extension-search + .repository-list { margin-top: 14px; }
  .no-match { display: grid; justify-items: start; gap: 8px; }
  .fr-repo-avatar,
  .ext-mark {
    flex: none;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: var(--ep-radius-md);
    color: var(--ep-ink-1);
  }
  .fr-repo-avatar { width: 32px; height: 32px; }
  .ext-mark { width: 30px; height: 30px; }
  .fr-repo-avatar img,
  .ext-mark img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .fr-badge-initials { font-size: 12px; font-weight: 600; line-height: 1; }
  [data-tone="a"] { --tone: var(--ep-tracker-md); }
  [data-tone="b"] { --tone: var(--ep-tracker-al); }
  [data-tone="c"] { --tone: var(--ep-accent-deep); }
  [data-tone="d"] { --tone: var(--ep-tracker-ol); }
  [data-tone="e"] { --tone: var(--ep-tracker-kitsu); }
  [data-tone="f"] { --tone: var(--ep-tracker-mal); }
  [data-tone="g"] { --tone: var(--ep-tracker-mu); }
  .fr-repo-avatar,
  .ext-mark { background: linear-gradient(140deg, color-mix(in oklch, var(--tone) 92%, var(--ep-bg-base)), color-mix(in oklch, var(--tone) 68%, var(--ep-bg-base))); }
  .fr-repo-avatar.is-loading { background: var(--ep-hover); }
  .nsfw-badge { margin-left: 6px; color: var(--ep-danger); font-size: 11px; font-style: normal; font-weight: 600; }

  .extension { position: relative; overflow: hidden; }
  .extension::before {
    content: "";
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    width: 0;
    background: linear-gradient(90deg, transparent, var(--ep-accent));
    border-radius: 1px;
  }
  .extension.is-installing { background: color-mix(in oklch, var(--ep-accent) 6%, transparent); }
  /* The install says no percentage, so the line keeps moving until it ends. */
  .extension.is-installing::before { width: 38%; background: linear-gradient(90deg, transparent, var(--ep-accent), transparent); animation: sources-load 1.4s cubic-bezier(0.45, 0, 0.55, 1) infinite; }
  .extension.is-installed { animation: sources-flash 0.9s ease-out; }
  .ext-lang { font-variant: all-small-caps; font-synthesis: small-caps; letter-spacing: 0.03em; }
  .install-state { flex: none; display: inline-flex; align-items: center; gap: 8px; padding: 0; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .install-state.is-done { gap: 6px; color: var(--ep-ink-2); }
  .install-state.is-done :global(svg) { color: var(--ep-ok); animation: sources-pop 0.5s cubic-bezier(0.34, 1.8, 0.64, 1); }
  /* A failed install keeps its place in the row. */
  .install-retry { gap: 6px; color: var(--ep-danger); cursor: pointer; }
  .install-retry:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 4px; border-radius: var(--ep-radius-sm); }
  /* The whole row installs. */
  .extension [data-install]::after { content: ""; position: absolute; inset: 0; }
  .show-more { flex: none; display: flex; flex-wrap: wrap; gap: 2px 18px; margin-top: 6px; }
  .show-more:empty { display: none; }
  .show-more button { padding: 0; color: var(--ep-ink-3); font-size: 12px; line-height: 18px; cursor: pointer; }
  .show-more button:hover { color: var(--ep-ink-1); }
  .show-more button:focus-visible,
  .catalog-kinds button:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: 4px; }
  @keyframes sources-load { from { transform: translateX(-105%); } to { transform: translateX(270%); } }
  @keyframes sources-flash { from { background: color-mix(in oklch, var(--ep-ok) 12%, transparent); } }
  @keyframes sources-turn { to { transform: rotate(360deg); } }
  @keyframes sources-pop { from { transform: scale(0); } }

  @container (height < 800px) {
    .sources-split { padding-top: 12px; }
    .repo-entry,
    .sources-nsfw-row { margin-top: 14px; }
    .extension-search { margin-top: 10px; }
    .language-filter { margin: 14px 0 4px; }
  }
  @container (width < 1140px) {
    /* One column scrolls whole and fades out above the footer, which has no background of its own. */
    .sources-split {
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      align-items: start;
      gap: 20px;
      margin-inline: -6px;
      padding: 8px 6px 28px;
      overflow-y: auto;
      scrollbar-width: none;
      mask-image: linear-gradient(black calc(100% - 28px), transparent);
    }
    .repository-list { overflow: visible; padding-bottom: 0; mask-image: none; }
  }
</style>
