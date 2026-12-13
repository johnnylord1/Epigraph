<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { _, appliedAppLanguage } from "../../lib/i18n/runtime";
  import { operationError, restoreNote } from "../../lib/i18n/operationPresentation";
  import { CaretDown, CaretLeft, CaretRight, ArrowClockwise, Check, DownloadSimple, GitBranch, Info, Link, MagnifyingGlass, Plus, WarningCircle } from "phosphor-svelte";
  import { arrive, findByData, flash, pulse } from "../../lib/motion/firstRunMotion";
  import FirstRunTitle from "./FirstRunTitle.svelte";
  import { resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import {
    extensionLanguageMatchesLocale,
    firstRunExtensionLanguages,
    isMultiLanguageExtension,
    visibleFirstRunExtensions,
    type FirstRunRepository,
    type FirstRunSourceKind,
    type FirstRunSourcesWorkflow,
  } from "../../lib/setup/firstRunSourcesWorkflow";
  import { store, updateSettings } from "../../store/state.svelte";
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
  let loading = $state(true);
  let error = $state<{ cause: unknown; fallback: string } | null>(null);
  let warnings = $state<readonly string[]>([]);
  let missingRepositoryAvatars = $state<string[]>([]);
  let ready = $derived.by(() => {
    workflowVersion;
    return requiredKinds.length === 0
      ? workflow.isReady()
      : requiredKinds.every((required) => workflow.isReady(required));
  });

  onMount(() => {
    let mounted = true;
    const unsubscribe = workflow.subscribe(() => {
      warnings = workflow.warnings;
      repositories = workflow.repositories.map((repository) => ({ ...repository, extensions: repository.extensions.map((extension) => ({ ...extension })) }));
      workflowVersion += 1;
    });
    void workflow.hydrate().catch((cause) => {
      if (mounted) error = { cause, fallback: "firstRun.sources.loadError" };
    }).finally(() => {
      if (mounted) loading = false;
    });
    return () => { mounted = false; unsubscribe(); };
  });

  async function refreshRepository(repository: FirstRunRepository) {
    if (working || loading) return;
    working = true;
    error = null;
    try {
      await workflow.refreshRepository(repository.id);
    } catch (cause) {
      error = { cause, fallback: "firstRun.sources.refreshError" };
    } finally {
      working = false;
    }
  }

  async function retryLoad() {
    if (working || loading) return;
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
  let repoField = $state<HTMLElement>();

  async function addRepository() {
    if (working || loading) return;
    if (!url.trim()) {
      urlMissing = true;
      repoField?.classList.remove("shake");
      void repoField?.offsetWidth;
      repoField?.classList.add("shake");
      repoField?.querySelector("input")?.focus();
      return;
    }
    urlMissing = false;
    working = true;
    error = null;
    try {
      await workflow.addRepository(kind, url);
      repositories = [...workflow.repositories];
      workflowVersion += 1;
      url = "";
    } catch (cause) {
      error = { cause, fallback: "firstRun.sources.addError" };
    } finally {
      working = false;
    }
  }

  async function install(repository: FirstRunRepository, extensionId: string) {
    if (working || loading) return;
    working = true;
    error = null;
    try {
      await workflow.installExtension(repository.id, extensionId);
      void tick().then(() => flash(findByData(document, "extension", `${repository.id}:${extensionId}`)));
    } catch (cause) {
      error = { cause, fallback: "firstRun.sources.installError" };
    } finally {
      repositories = [...workflow.repositories];
      workflowVersion += 1;
      working = false;
    }
  }

  async function installAll(repository: FirstRunRepository) {
    const selectedIds = backupExtensionIds[repository.id] ?? [];
    if (working || loading || selectedIds.length === 0) return;
    working = true;
    error = null;
    try {
      await workflow.installAll(repository.id, selectedIds);
    } catch (cause) {
      error = { cause, fallback: "firstRun.sources.installAllError" };
    } finally {
      repositories = [...workflow.repositories];
      workflowVersion += 1;
      working = false;
    }
  }

  $effect(() => {
    if (ready) void tick().then(() => pulse(document.querySelector(".fr-sources-continue")));
  });

  function continueSetup() {
    if (!ready || working || loading) return;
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
      .filter((extension) => !extension.installed).map((extension) => extension.id),
  })).filter(({ ids }) => ids.length > 0));

  const languageOptions = $derived(firstRunExtensionLanguages(visibleRepositories.flatMap((repository) => visibleFirstRunExtensions(repository.extensions, showNsfw))));
  let chosenLanguage = $state<string | null>(null);
  // Until a language is picked, large catalogs open on the app language; a restore keeps everything visible.
  const language = $derived.by(() => {
    if (chosenLanguage !== null && (chosenLanguage === "" || languageOptions.includes(chosenLanguage))) return chosenLanguage;
    if (Object.keys(backupExtensionIds).length > 0) return "";
    const locale = appliedAppLanguage() ?? (typeof navigator === "undefined" ? "en" : navigator.language);
    return languageOptions.find((lang) => extensionLanguageMatchesLocale(lang, locale)) ?? "";
  });

  function languageLabel(lang: string): string {
    if (lang.trim().toLowerCase() === "other") return $_("firstRun.sources.languageOther");
    if (!/^[a-z]{2,3}([-_][a-z0-9]{2,4})?$/i.test(lang)) return lang;
    try {
      const locale = appliedAppLanguage() ?? "en";
      const label = new Intl.DisplayNames([locale], { type: "language" }).of(lang.replace("_", "-")) ?? lang;
      return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
    } catch {
      return lang;
    }
  }

  function filteredExtensions(repository: FirstRunRepository) {
    const query = extensionQuery.trim().toLowerCase();
    return visibleFirstRunExtensions(repository.extensions, showNsfw)
      .filter((extension) => !language || extension.lang.trim() === language || isMultiLanguageExtension(extension.lang))
      .filter((extension) => !query || `${extension.name} ${extension.lang} ${extension.id}`.toLowerCase().includes(query));
  }

  async function installShownExtensions() {
    if (working || loading || !entireResultsVisible || installable.length === 0) return;
    const batch = installable;
    working = true;
    error = null;
    try {
      for (const { repository, ids } of batch) await workflow.installAll(repository.id, ids);
    } catch (cause) {
      error = { cause, fallback: "firstRun.sources.installAllError" };
    } finally {
      repositories = [...workflow.repositories];
      workflowVersion += 1;
      working = false;
    }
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
        <select aria-label={$_("firstRun.sources.type")} bind:value={kind} disabled={working || loading}>
          <option value="manga">{$_("firstRun.sources.comics")}</option>
          <option value="novels">{$_("firstRun.sources.novels")}</option>
        </select>
        <CaretDown size={12} aria-hidden="true" />
      </span>
      <label class="fr-field repo-field" class:is-invalid={urlMissing} bind:this={repoField}>
        <Link size={15} />
        <input bind:value={url} aria-label={$_("firstRun.sources.url")} placeholder={$_("firstRun.sources.urlPlaceholder")} disabled={working || loading} oninput={() => (urlMissing = false)} />
      </label>
      <button class="fr-btn fr-btn--small" type="submit" disabled={working || loading}>
        {#if working && url.trim()}<span class="fr-dots"><i></i><i></i><i></i></span>{/if}{$_("firstRun.sources.add")}
      </button>
    </form>
    <div class="fr-field-error" class:is-visible={urlMissing} role="alert">{urlMissing ? $_("firstRun.sources.urlRequired") : ""}</div>

    {#if error}<div class="fr-error" role="alert"><WarningCircle size={18} /><span>{operationError(error.cause, error.fallback, $_)}</span><button class="fr-link" type="button" disabled={working || loading} onclick={retryLoad}>{$_("firstRun.sources.reload")}</button></div>{/if}
    {#each warnings as warning}<div class="fr-notice" role="status"><Info size={18} /><span>{restoreNote(warning, $_)}</span><button class="fr-link" type="button" disabled={working || loading} onclick={retryLoad}>{$_("firstRun.sources.retry")}</button></div>{/each}

    {#if repositories.length > 0}
      <div class="repo-summary-block" data-enter>
        <div class="fr-section-label">{$_("firstRun.sources.repositories")}</div>
        {#each repositories as repo (`summary:${repo.kind}:${repo.id}`)}
          {@const avatar = repositoryAvatar(repo.url)}
          <div class="repo-summary-row">
            <span class="fr-repo-avatar" data-tone={toneFor(repo.name)} aria-hidden="true">
              {#if avatar && !missingRepositoryAvatars.includes(avatar)}
                <img src={avatar} alt="" loading="lazy" decoding="async" onerror={() => (missingRepositoryAvatars = [...missingRepositoryAvatars, avatar])} />
              {:else}
                <span class="fr-badge-initials">{initialsFor(repo.name).slice(0, 1)}</span>
              {/if}
            </span>
            <span class="repo-summary-copy">
              <strong>{repo.name}</strong>
              <small>{$_("firstRun.sources.extensionCount", { kind: repo.kind === "manga" ? $_("firstRun.sources.comics") : $_("firstRun.sources.novels"), count: visibleFirstRunExtensions(repo.extensions, showNsfw).length })}{#if repo.builtin}{" · "}{$_("firstRun.sources.builtinChip")}{/if}</small>
            </span>
            {#if (backupExtensionIds[repo.id]?.length ?? 0) > 0 && repo.extensions.some((extension) => !extension.installed && backupExtensionIds[repo.id].includes(extension.id))}
              <button class="fr-link" type="button" disabled={working} onclick={() => installAll(repo)}><DownloadSimple size={15} /> {$_("firstRun.sources.installAll")}</button>
            {/if}
            <button class="fr-link fr-link--quiet" type="button" disabled={working || loading} aria-label={$_("firstRun.sources.refresh", { name: repo.name })} onclick={() => refreshRepository(repo)}><ArrowClockwise size={15} /></button>
          </div>
        {/each}
      </div>
    {/if}

    <div class="sources-nsfw-row" data-enter>
        <div>
          <strong>{$_("firstRun.sources.showNsfw")}</strong>
          <small>{$_("firstRun.sources.showNsfwHint")}</small>
        </div>
        <button class="fr-switch nsfw-toggle" type="button" role="switch" aria-checked={showNsfw} aria-label={$_("firstRun.sources.showNsfw")} title={$_("firstRun.sources.showNsfwHint")} disabled={working} onclick={toggleNsfw}>
          <span class="fr-switch-track"><span class="fr-switch-knob"></span></span>
        </button>
    </div>
  </div>

  <div class="sources-right">
    <div class="catalog-head" data-enter>
      <div class="catalog-kinds" role="group" aria-label={$_("firstRun.sources.type")}>
        {#each catalogs as type (type)}
          <button type="button" aria-pressed={kind === type} disabled={working || loading} onclick={() => { kind = type; }}>
            {$_(type === "manga" ? "firstRun.sources.comics" : "common_books")}
            <small aria-hidden="true">{catalogCounts[type]}</small>
          </button>
        {/each}
      </div>
      {#if entireResultsVisible && installable.length > 0 && Object.keys(backupExtensionIds).length === 0}
        <button class="fr-link" type="button" disabled={working || loading} onclick={installShownExtensions}>{$_("firstRun.sources.installAll")}</button>
      {/if}
    </div>
    {#if visibleRepositories.length > 0}
      <div class="catalog-tools" data-enter>
        <label class="fr-field extension-search"><MagnifyingGlass size={15} /><input type="search" value={extensionQuery} aria-label={$_("firstRun.sources.search")} placeholder={$_("firstRun.sources.searchPlaceholder")} oninput={(event) => { extensionQuery = event.currentTarget.value; visibleCounts = {}; }} /></label>
        {#if languageOptions.length > 1}
          <span class="fr-select language-filter">
            <select aria-label={$_("firstRun.sources.language")} value={language} onchange={(event) => { chosenLanguage = event.currentTarget.value; visibleCounts = {}; }}>
              <option value="">{$_("firstRun.sources.allLanguages")}</option>
              {#each languageOptions as lang (lang)}<option value={lang}>{languageLabel(lang)}</option>{/each}
            </select>
            <CaretDown size={12} aria-hidden="true" />
          </span>
        {/if}
      </div>
    {/if}

    <div class="repository-list" aria-live="polite">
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
                <span class="fr-row-copy"><strong>{extension.name}{#if extension.nsfw}<em class="nsfw-badge">{$_("firstRun.sources.nsfwBadge")}</em>{/if}</strong><small>{extension.lang} · v{extension.version}</small>{#if extension.error}<small class="extension-error">{operationError(extension.error, "firstRun.sources.installError", $_)}</small>{/if}</span>
                {#if extension.installed}
                  <span class="install is-done" in:arrive><Check size={13} weight="bold" /> {$_("firstRun.sources.installed")}</span>
                {:else}
                  <button class="install" class:is-busy={extension.status === "installing"} type="button" disabled={working || loading || extension.status === "installing"} aria-label={$_(extension.action === "enable" ? "firstRun.sources.enableNamed" : "firstRun.sources.installNamed", { name: extension.name })} onclick={() => install(repository, extension.id)}>
                    <span class="install-label">{$_(extension.action === "enable" ? "firstRun.sources.enable" : "firstRun.sources.install")}</span>
                    <span class="install-ring" aria-hidden="true"></span>
                    {#if extension.status === "installing"}<span class="visually-hidden">{$_(extension.action === "enable" ? "firstRun.sources.enabling" : "firstRun.sources.installing")}</span>{/if}
                  </button>
                {/if}
              </div>
            {:else}
              <div class="fr-empty">{$_(extensionQuery.trim() ? "firstRun.sources.noMatch" : "firstRun.sources.noCompatible")}</div>
            {/each}
            {#if filtered.length > visibleCount}
              <button class="fr-link show-more" type="button" onclick={() => { visibleCounts[repository.id] = visibleCount + 12; }}>{$_("firstRun.sources.showMore", { count: filtered.length - visibleCount })}</button>
            {/if}
          </div>
        </section>
      {:else}
        {#if !loading}<div class="fr-empty">{$_("firstRun.sources.empty")}</div>{/if}
      {/each}
    </div>
  </div>
</div>

<div class="fr-footer">
  <button class="fr-btn" type="button" disabled={working || loading} onclick={() => { if (!working && !loading) onBack(); }}><CaretLeft class="fr-arrow-back" size={16} /> {$_("firstRun.sources.back")}</button>
  {#if !ready && !loading && onSkip}<small class="footer-hint">{$_("firstRun.sources.needsExtension")}</small>{/if}
  <span class="fr-spacer"></span>
  {#if installedCount > 0}<span class="installed-meta">{installedCount} {$_("firstRun.sources.installed").toLowerCase()}</span>{/if}
  {#if !ready && onSkip}<button class="fr-btn" type="button" disabled={working || loading} onclick={onSkip}>{$_("firstRun.sources.doLater")}</button>{/if}
  <button class="fr-btn fr-btn--primary fr-sources-continue" type="button" disabled={!ready || working || loading} onclick={continueSetup}>{$_("firstRun.sources.continue")}</button>
</div>

<style>
  .sources-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(280px, 0.92fr) minmax(0, 1.08fr);
    align-items: stretch;
    gap: 4cqw;
    padding: 4cqh 0 12px;
  }
  .sources-left { min-width: 0; display: flex; flex-direction: column; align-self: center; }
  .sources-right { min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; }
  .sources-right .repository-list { flex: 1 1 0; align-content: start; }
  .installed-meta { color: var(--ep-ink-3); font-size: 12.5px; margin-right: 4px; font-variant-numeric: tabular-nums; }
  .repo-entry { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .repo-field { flex: 1; min-width: 0; min-height: 32px; }
  .fr-select { position: relative; display: inline-flex; align-items: center; flex: none; color: var(--ep-ink-2); }
  .fr-select select { appearance: none; max-width: 100%; min-height: 32px; padding: 0 18px 0 0; border: 0; color: inherit; background: transparent; font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; }
  .fr-select select:hover:not(:disabled) { color: var(--ep-ink-1); }
  .fr-select select:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 2px; border-radius: 4px; }
  .fr-select :global(svg) { position: absolute; right: 2px; pointer-events: none; color: var(--ep-ink-3); }
  .repo-type { max-width: 38%; padding-left: 10px; border-radius: var(--ep-radius-sm); color: var(--ep-ink-1); background: var(--ep-hover); }
  .repo-type select { padding-right: 24px; }
  .repo-type :global(svg) { right: 8px; }
  .catalog-head, .catalog-kinds { display: flex; align-items: baseline; gap: 12px; }
  .catalog-kinds { margin-right: auto; }
  .catalog-kinds button { padding: 0; color: var(--ep-ink-3); font-weight: 600; cursor: default; }
  .catalog-kinds button[aria-pressed="true"] { color: var(--ep-ink-1); }
  .catalog-kinds small { margin-left: 4px; color: var(--ep-ink-3); font-variant-numeric: tabular-nums; }

  .repo-summary-block { margin-top: 20px; display: grid; gap: 10px; }
  .repo-summary-row { display: flex; align-items: center; gap: 10px; }
  .repo-summary-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .repo-summary-copy strong { color: var(--ep-ink-1); font-size: 13px; font-weight: 500; }
  .repo-summary-copy small { color: var(--ep-ink-3); font-size: 11.5px; }
  .sources-nsfw-row {
    margin-top: 22px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .sources-nsfw-row strong { display: block; color: var(--ep-ink-1); font-size: 12.5px; font-weight: 500; }
  .sources-nsfw-row small { display: block; color: var(--ep-ink-3); font-size: 11.5px; }
  .catalog-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
  .extension-search { flex: 1 1 220px; }
  .language-filter { max-width: 200px; }
  .footer-hint { min-width: 0; color: var(--ep-ink-3); font-size: 12px; line-height: 1.4; }
  .nsfw-badge { margin-left: 6px; padding: 2px 6px; border-radius: 6px; color: var(--ep-danger); background: color-mix(in srgb, var(--ep-danger) 12%, transparent); font-size: 10px; font-style: normal; font-weight: 800; }
  .repository-list { display: grid; min-height: 0; gap: 10px; margin-top: 8px; overflow-y: auto; scrollbar-width: none; }
  .fr-repo-avatar {
    display: inline-flex;
    flex: 0 0 32px;
    width: 32px;
    height: 32px;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: var(--ep-radius-lg);
    color: var(--ep-on-accent);
    background: linear-gradient(140deg, var(--ep-accent), color-mix(in oklch, var(--ep-accent) 60%, var(--ep-bg-base)));
  }
  .fr-repo-avatar img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .fr-badge-initials { font-size: 11px; font-weight: 700; letter-spacing: 0.02em; color: var(--ep-on-accent); }
  .extension-list { display: grid; }
  .extension { position: relative; overflow: hidden; }
  .extension::before {
    content: "";
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    width: 0;
    background: linear-gradient(90deg, transparent, var(--ep-accent));
    border-radius: var(--ep-radius-control-thumb);
  }
  .extension.is-installing { background: color-mix(in oklch, var(--ep-accent) 8%, transparent); }
  .extension.is-installing::before { animation: sources-load 1.4s cubic-bezier(0.4, 0, 0.2, 1) forwards; }
  .extension.is-installed { animation: sources-flash 0.9s ease-out; }
  .ext-mark {
    width: 30px !important;
    height: 30px !important;
    flex: 0 0 30px !important;
    overflow: hidden;
    border-radius: var(--ep-radius-md) !important;
    color: var(--ep-on-accent);
  }
  .ext-mark img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .ext-mark[data-tone="a"], .fr-repo-avatar[data-tone="a"] { background: linear-gradient(140deg, var(--ep-tracker-md), color-mix(in oklch, var(--ep-tracker-md) 68%, var(--ep-bg-base))); }
  .ext-mark[data-tone="b"], .fr-repo-avatar[data-tone="b"] { background: linear-gradient(140deg, var(--ep-tracker-al), color-mix(in oklch, var(--ep-tracker-al) 68%, var(--ep-bg-base))); }
  .ext-mark[data-tone="c"], .fr-repo-avatar[data-tone="c"] { background: linear-gradient(140deg, var(--ep-accent), color-mix(in oklch, var(--ep-accent) 62%, var(--ep-bg-base))); }
  .ext-mark[data-tone="d"], .fr-repo-avatar[data-tone="d"] { background: linear-gradient(140deg, var(--ep-tracker-ol), color-mix(in oklch, var(--ep-tracker-ol) 68%, var(--ep-bg-base))); }
  .ext-mark[data-tone="e"], .fr-repo-avatar[data-tone="e"] { background: linear-gradient(140deg, var(--ep-tracker-kitsu), color-mix(in oklch, var(--ep-tracker-kitsu) 68%, var(--ep-bg-base))); }
  .ext-mark[data-tone="f"], .fr-repo-avatar[data-tone="f"] { background: linear-gradient(140deg, var(--ep-tracker-mal), color-mix(in oklch, var(--ep-tracker-mal) 68%, var(--ep-bg-base))); }
  .ext-mark[data-tone="g"], .fr-repo-avatar[data-tone="g"] { background: linear-gradient(140deg, var(--ep-tracker-mu), color-mix(in oklch, var(--ep-tracker-mu) 68%, var(--ep-bg-base))); }
  .install.is-done :global(svg) { color: var(--ep-ok); animation: sources-pop 0.5s cubic-bezier(0.34, 1.8, 0.64, 1); }
  @keyframes sources-load { to { width: 100%; } }
  @keyframes sources-flash { from { background: color-mix(in oklch, var(--ep-ok) 14%, transparent); } }
  @keyframes sources-pop { from { transform: scale(0); } }
  .extension-error { color: var(--ep-danger) !important; }
  .show-more { justify-self: center; margin-top: 6px; }
  .install { position: relative; flex: none; min-width: 72px; height: 28px; padding: 0 12px; border: 0; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; overflow: hidden; color: var(--ep-ink-1); background: var(--ep-hover); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; transition: background .2s, color .2s; }
  .install:hover:not(:disabled) { background: var(--ep-pressed); }
  .install:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 2px; }
  .install:disabled:not(.is-busy) { opacity: .45; cursor: not-allowed; }
  .install-label { transition: opacity .2s, transform .35s var(--ep-ease-out); }
  .install-ring { position: absolute; width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--ep-line); border-top-color: var(--ep-accent); opacity: 0; transition: opacity .25s; }
  .install.is-busy { width: 32px; padding: 0; cursor: progress; }
  .install.is-done { background: transparent !important; color: var(--ep-ink-2) !important; padding: 0 4px; min-width: 0; width: auto; font-weight: 500; cursor: default; }
  @media (max-width: 860px) {
    .sources-split { grid-template-columns: 1fr; }
    .repo-summary-block { display: none; }
  }
  .install.is-busy .install-label { opacity: 0; transform: scale(.6); }
  .install.is-busy .install-ring { opacity: 1; animation: sources-spin .8s linear infinite; }
  .install.is-done { width: auto; padding: 0 12px; color: var(--ep-ok); background: color-mix(in srgb, var(--ep-ok) 15%, transparent); cursor: default; }
  .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @keyframes sources-spin { to { transform: rotate(360deg); } }
  @media (max-width: 560px) {
    .fr-footer { flex-wrap: wrap; }
  }
</style>
