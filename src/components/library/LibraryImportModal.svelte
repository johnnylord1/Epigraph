<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { ArrowRight, BookOpen, CaretDown, Check, CircleNotch, DotsThreeVertical, MagnifyingGlass } from "phosphor-svelte";
  import { onMount } from "svelte";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { popIn, popOut } from "../../lib/motion/motion";
  import { store } from "../../store/state.svelte";
  import {
    analyzeShareImport,
    applyShareImport,
    installShareImportExtension,
    resolveIncomingShareManifest,
    searchAllMissingWorksInInstalledSources,
    searchWorkInInstalledSources,
    type ShareImportExtensionItem,
    type ShareImportPlan,
    type ShareImportWorkRow,
  } from "../../lib/library/shareImport";
  import Dialog from "../ui/Dialog.svelte";
  import { floatMenu } from "../pages/migrationMenu";
  import "../pages/migrationModal.css";

  interface Props {
    rawLink: string;
    onClose: () => void;
    onImported?: (addedCount: number) => void;
  }

  let { rawLink, onClose, onImported }: Props = $props();

  const FILTER_FROM = 8;

  let menuTrigger: HTMLElement | null = null;

  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let plan = $state<ShareImportPlan | null>(null);
  let works = $state<ShareImportWorkRow[]>([]);
  let extensions = $state<ShareImportExtensionItem[]>([]);
  let installingSourceIds = $state(new Set<string>());
  let extensionErrors = $state(new Map<string, string>());
  let batchSearching = $state(false);
  let importing = $state(false);
  let importError = $state<string | null>(null);
  let folderPickerOpen = $state(false);
  let selectedExtraCategoryIds = $state<number[]>([]);
  let searchFilter = $state("");
  let openMenuWorkKey = $state<string | null>(null);

  const controller = new AbortController();

  const missingExtensions = $derived(extensions.filter((ext) => ext.status !== "installed"));
  const installableMissingExtensions = $derived(
    missingExtensions.filter((ext) => ext.status === "available" || ext.status === "needs_repo"),
  );
  const installedSources = $derived(plan?.installedSources ?? []);
  const categories = $derived((plan?.categories ?? []).filter((category) => category.id > 0));
  const defaultCategoryId = $derived(
    categories.find((category) => category.id === store.settings.defaultLibraryCategoryId)?.id ?? null,
  );
  const extraCategories = $derived(categories.filter((category) => category.id !== defaultCategoryId));
  const selectedExtraCategories = $derived(
    extraCategories.filter((category) => selectedExtraCategoryIds.includes(category.id)),
  );

  const alreadyOwnedCount = $derived(
    works.filter((work) => work.alreadyInLibrary || work.ownedInOtherSource !== null).length,
  );
  const selectableWorks = $derived(
    works.filter(
      (work) => !work.isLocal && !work.alreadyInLibrary && (work.extensionStatus === "installed" || work.chosenAlternative !== null),
    ),
  );
  const selectedCount = $derived(selectableWorks.filter((work) => work.selected).length);
  const missingSourceWorksCount = $derived(
    works.filter(
      (work) => !work.isLocal && !work.alreadyInLibrary && !work.ownedInOtherSource && work.extensionStatus !== "installed" && !work.chosenAlternative,
    ).length,
  );
  const showFilter = $derived(works.length > FILTER_FROM || searchFilter.length > 0);
  const visibleWorks = $derived.by(() => {
    const needle = searchFilter.trim().toLowerCase();
    if (!needle) return works;
    return works.filter(
      (work) =>
        work.title.toLowerCase().includes(needle)
        || work.sourceName.toLowerCase().includes(needle)
        || (work.chosenAlternative?.sourceName.toLowerCase().includes(needle) ?? false)
        || (work.ownedInOtherSource?.sourceName.toLowerCase().includes(needle) ?? false),
    );
  });

  function isWorkReady(work: ShareImportWorkRow): boolean {
    return !work.isLocal && !work.alreadyInLibrary && (work.extensionStatus === "installed" || work.chosenAlternative !== null);
  }

  function coverUrlFor(mangaId?: number | null, thumbnailUrl?: string | null): string | null {
    if (!thumbnailUrl && !mangaId) return null;
    const resolved = resolveMangaCoverUrl(
      { thumbnailUrl: thumbnailUrl ?? "" },
      { context: "migration", persistence: "memory" },
    );
    return resolved || null;
  }

  function markBrokenImage(event: Event) {
    (event.currentTarget as HTMLImageElement).dataset.broken = "true";
  }

  function closeOpenMenu() {
    if (!folderPickerOpen && openMenuWorkKey === null) return false;
    folderPickerOpen = false;
    openMenuWorkKey = null;
    menuTrigger?.focus();
    return true;
  }

  async function hydratePlan(keepAlternatives = false) {
    const manifest = plan?.manifest ?? (await resolveIncomingShareManifest(rawLink));
    const next = await analyzeShareImport(manifest);
    if (controller.signal.aborted) return;

    // Preserve changes made while the refreshed plan was loading.
    const previousByKey = new Map(works.map((work) => [work.key, work] as const));
    plan = next;
    extensions = next.extensions;
    works = next.works.map((work) => {
      if (!keepAlternatives) return work;
      const previous = previousByKey.get(work.key);
      if (!previous) return work;
      const becameInstalled = work.extensionStatus === "installed" && previous.extensionStatus !== "installed";
      const newlyReady = becameInstalled && !isWorkReady(previous);
      return {
        ...work,
        candidates: previous.candidates,
        searchDone: previous.searchDone,
        chosenAlternative: previous.chosenAlternative,
        selected: newlyReady ? work.selected : previous.selected,
      };
    });
  }

  onMount(() => {
    void (async () => {
      try {
        await hydratePlan(false);
      } catch {
        if (!controller.signal.aborted) loadError = $_("library.import.loadFailed");
      } finally {
        if (!controller.signal.aborted) loading = false;
      }
    })();

    return () => controller.abort();
  });

  function toggleExtraCategory(id: number) {
    selectedExtraCategoryIds = selectedExtraCategoryIds.includes(id)
      ? selectedExtraCategoryIds.filter((other) => other !== id)
      : [...selectedExtraCategoryIds, id];
  }

  function setWorkSelected(key: string, selected: boolean) {
    openMenuWorkKey = null;
    works = works.map((work) => (work.key === key && isWorkReady(work) ? { ...work, selected } : work));
  }

  async function installOneExtension(ext: ShareImportExtensionItem) {
    if (installingSourceIds.has(ext.sourceId) || importing) return;
    const nextInstalling = new Set(installingSourceIds);
    nextInstalling.add(ext.sourceId);
    installingSourceIds = nextInstalling;

    const nextErrors = new Map(extensionErrors);
    nextErrors.delete(ext.sourceId);
    extensionErrors = nextErrors;

    try {
      const outcome = await installShareImportExtension(ext);
      if (!outcome.installed) {
        const failed = new Map(extensionErrors);
        failed.set(ext.sourceId, $_("library.import.extensionInstallFailed"));
        extensionErrors = failed;
        return;
      }
      await hydratePlan(true);
    } catch {
      const failed = new Map(extensionErrors);
      failed.set(ext.sourceId, $_("library.import.extensionInstallFailed"));
      extensionErrors = failed;
    } finally {
      const done = new Set(installingSourceIds);
      done.delete(ext.sourceId);
      installingSourceIds = done;
    }
  }

  async function installAllMissingExtensions() {
    for (const ext of installableMissingExtensions) {
      if (controller.signal.aborted) return;
      await installOneExtension(ext);
    }
  }

  async function searchOneWork(target: ShareImportWorkRow) {
    if (target.searching || batchSearching || installedSources.length === 0 || importing) return;
    works = works.map((work) => (work.key === target.key ? { ...work, searching: true } : work));
    try {
      const candidates = await searchWorkInInstalledSources(target.title, installedSources, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      works = works.map((work) => (
        work.key === target.key
          ? {
            ...work,
            searching: false,
            searchDone: true,
            candidates,
            chosenAlternative: work.chosenAlternative ?? (isWorkReady(work) ? null : candidates[0] ?? null),
            selected: work.selected || (!isWorkReady(work) && !work.ownedInOtherSource && candidates.length > 0),
          }
          : work
      ));
    } catch {
      if (!controller.signal.aborted) {
        works = works.map((work) => (work.key === target.key ? { ...work, searching: false, searchDone: true } : work));
      }
    }
  }

  async function searchAllMissing() {
    if (batchSearching || installedSources.length === 0 || importing) return;
    openMenuWorkKey = null;
    batchSearching = true;
    try {
      await searchAllMissingWorksInInstalledSources(
        works,
        installedSources,
        (workKey, state) => {
          works = works.map((work) => {
            if (work.key !== workKey) return work;
            if (state.searching) return { ...work, searching: true };
            const candidates = state.candidates ?? [];
            const top = candidates[0] ?? null;
            return {
              ...work,
              searching: false,
              searchDone: true,
              candidates,
              chosenAlternative: top,
              selected: top !== null ? true : work.selected,
            };
          });
        },
        { signal: controller.signal },
      );
    } finally {
      if (!controller.signal.aborted) batchSearching = false;
    }
  }

  function pickAlternative(workKey: string, mangaId: number | null, selectOriginal = false) {
    openMenuWorkKey = null;
    works = works.map((work) => {
      if (work.key !== workKey) return work;
      if (mangaId === null) return { ...work, chosenAlternative: null, selected: selectOriginal };
      const match = work.candidates.find((candidate) => candidate.mangaId === mangaId) ?? null;
      return { ...work, chosenAlternative: match, selected: match !== null };
    });
  }

  async function confirmImport() {
    if (loading || importing || selectedCount === 0) return;
    folderPickerOpen = false;
    importing = true;
    importError = null;
    try {
      const categoryIds = selectedExtraCategories.map((category) => category.id);
      if (defaultCategoryId !== null) categoryIds.unshift(defaultCategoryId);
      const result = await applyShareImport(works, categoryIds);
      if (controller.signal.aborted) return;
      onImported?.(result.added);
      onClose();
    } catch {
      if (!controller.signal.aborted) importError = $_("library.import.importFailed");
    } finally {
      if (!controller.signal.aborted) importing = false;
    }
  }
</script>

{#snippet cover(url: string | null)}
  <span class="cover">
    <BookOpen size={16} weight="duotone" aria-hidden="true" />
    {#if url}
      {#key url}
        <img src={url} alt="" loading="lazy" onerror={markBrokenImage} />
      {/key}
    {/if}
  </span>
{/snippet}

<Dialog
  title={$_("library.import.title")}
  lede={loading
    ? $_("library.import.loading")
    : loadError
      ? undefined
      : $_("library.import.summary", { total: works.length, owned: alreadyOwnedCount })}
  size="l"
  busy={importing}
  onescape={closeOpenMenu}
  onconfirm={confirmImport}
  onclose={onClose}
  data-library-import
>
  {#if loading}
    <div class="works" aria-busy="true">
      {#each Array(3) as _row, i (i)}
        <div class="work">
          <span class="side"><span class="cover is-wait"></span></span>
          <span class="go"></span>
          <span class="side"><span class="cover is-wait"></span><span class="bar"></span></span>
        </div>
      {/each}
    </div>
  {:else if loadError}
    <p class="note is-warn" role="alert">{loadError}</p>
  {:else}
    {#if missingExtensions.length > 0}
      <section aria-labelledby="library-import-extensions">
        <header class="label">
          <h3 id="library-import-extensions">{$_("library.import.extensionsHeading")}</h3>
          {#if installedSources.length > 0 && missingSourceWorksCount > 0}
            <button type="button" class="ep-link" onclick={searchAllMissing} disabled={batchSearching || importing} aria-busy={batchSearching}>
              {#if batchSearching}<CircleNotch size={13} weight="bold" class="anim-spin" />{/if}
              {batchSearching ? $_("library.import.searchingAll") : $_("library.import.searchAllInstalled")}
            </button>
          {/if}
          {#if installableMissingExtensions.length > 1}
            <button type="button" class="ep-link" onclick={installAllMissingExtensions} disabled={installingSourceIds.size > 0 || importing}>
              {$_("library.import.installAllExtensions")}
            </button>
          {/if}
        </header>

        {#each missingExtensions as ext (ext.sourceId)}
          {@const busy = installingSourceIds.has(ext.sourceId)}
          <div class="extension">
            <span class="copy">
              <strong>{ext.extensionName || ext.sourceName}</strong>
              {#if extensionErrors.has(ext.sourceId)}
                <small class="is-bad" role="alert">{extensionErrors.get(ext.sourceId)}</small>
              {:else if ext.status === "needs_repo"}
                <small>{$_("library.import.repoAutoNotice", { repo: ext.repoLabel || ext.repoUrl || "" })}</small>
              {:else if ext.status === "available"}
                <small>{$_("library.import.extensionAvailable")}</small>
              {:else}
                <small>{$_("library.import.extensionUnavailable")}</small>
              {/if}
            </span>
            {#if ext.status === "available" || ext.status === "needs_repo"}
              <button type="button" class="ep-link ep-link--accent" onclick={() => installOneExtension(ext)} disabled={busy || importing} aria-busy={busy}>
                {#if busy}
                  <CircleNotch size={13} weight="bold" class="anim-spin" />
                  {$_("library.import.installing")}
                {:else}
                  {ext.status === "needs_repo" ? $_("library.import.addRepoAndInstall") : $_("library.import.installExtension")}
                {/if}
              </button>
            {/if}
          </div>
        {/each}
      </section>
    {/if}

    {#if showFilter}
      <label class="filter">
        <MagnifyingGlass size={16} aria-hidden="true" />
        <input bind:value={searchFilter} placeholder={$_("library.import.worksHeading")} aria-label={$_("library.import.worksHeading")} />
      </label>
    {:else if missingExtensions.length > 0}
      <header class="label"><h3>{$_("library.import.worksHeading")}</h3></header>
    {/if}

    <div class="works">
      {#each visibleWorks as work (work.key)}
        {@const ready = isWorkReady(work)}
        {@const muted = work.alreadyInLibrary || work.isLocal}
        {@const skipped = ready && !work.selected}
        {@const hasActions = !muted && (ready || installedSources.length > 0)}
        {@const owned = work.ownedInOtherSource}
        {@const originalCover = coverUrlFor(work.existingMangaId, work.thumbnailUrl)}
        {@const alternative = work.chosenAlternative}
        {@const targetTitle = alternative?.title ?? work.title}
        <article class="work">
          {#if !work.alreadyInLibrary && !owned}
            <span class="side">
              <span class="cover is-empty" aria-hidden="true"></span>
              <span class="status">{$_("library.import.notInLibrary")}</span>
            </span>
          {:else}
            <span class="side">
              {@render cover(owned ? coverUrlFor(owned.mangaId, owned.thumbnailUrl) : originalCover)}
              <span class="copy">
                <strong class="ep-work-title" title={owned?.title ?? work.title}>{owned?.title ?? work.title}</strong>
                <small>{owned?.sourceName ?? work.sourceName}</small>
                {#if owned}<span class="status is-warn">{$_("library.import.alreadyInLibrary")}</span>{/if}
              </span>
            </span>
          {/if}

          <span class="go" aria-hidden="true"><ArrowRight size={13} weight="bold" /></span>

          <span class="side side--target" class:is-dim={muted || skipped}>
            {@render cover(alternative ? coverUrlFor(alternative.mangaId, alternative.thumbnailUrl) : originalCover)}
            <span class="copy">
              <strong class="ep-work-title" title={targetTitle}>{targetTitle}</strong>
              {#if !work.isLocal}<small>{alternative?.sourceName ?? work.sourceName}</small>{/if}
              {#if work.alreadyInLibrary}
                <span class="status">{$_("library.import.alreadyInLibrary")}</span>
              {:else if work.isLocal}
                <span class="status">{$_("library.import.localUnavailable")}</span>
              {:else if work.searching}
                <span class="status"><CircleNotch size={12} weight="bold" class="anim-spin" />{$_("library.import.searchingOne")}</span>
              {:else if ready && work.selected}
                <span class="status is-good">{$_("library.import.ready")}</span>
              {:else if ready}
                <span class="status">{$_("library.import.skipWork")}</span>
              {:else}
                <span class="status is-warn">{work.searchDone ? $_("library.import.notFoundInstalled") : $_("library.import.missingExtension")}</span>
              {/if}
            </span>
          </span>

          {#if hasActions}
            <div class="mg-menu-wrap">
              <button
                type="button"
                class={["ep-ib", openMenuWorkKey === work.key && "is-active"]}
                onclick={(event) => {
                  menuTrigger = event.currentTarget;
                  folderPickerOpen = false;
                  openMenuWorkKey = openMenuWorkKey === work.key ? null : work.key;
                }}
                disabled={importing || work.searching || batchSearching}
                aria-haspopup="menu"
                aria-expanded={openMenuWorkKey === work.key}
                aria-label={$_("massMigration.actionsForTitle", { values: { title: work.title } })}
              >
                <DotsThreeVertical size={18} weight="bold" />
              </button>
              {#if openMenuWorkKey === work.key}
                <div class="mg-menu menu" role="menu" use:floatMenu={() => { openMenuWorkKey = null; }} in:popIn out:popOut>
                  {#if ready && !work.selected}
                    <button type="button" role="menuitem" onclick={() => setWorkSelected(work.key, true)}>
                      <span>{$_("library.import.usingSource", { source: alternative?.sourceName ?? work.sourceName })}</span>
                    </button>
                  {/if}
                  {#if installedSources.length > 0}
                    <button
                      type="button"
                      role="menuitem"
                      onclick={() => {
                        openMenuWorkKey = null;
                        void searchOneWork(work);
                      }}
                    >
                      {$_(work.searchDone ? "massMigration.retry" : "library.import.searchInstalled")}
                    </button>
                  {/if}
                  {#if work.chosenAlternative && work.extensionStatus === "installed"}
                    <button type="button" role="menuitem" onclick={() => pickAlternative(work.key, null, true)}>
                      <span>{work.sourceName} — {work.title}</span>
                    </button>
                  {/if}
                  {#if work.selected}
                    <button type="button" role="menuitem" onclick={() => setWorkSelected(work.key, false)}>
                      {$_("library.import.skipWork")}
                    </button>
                  {/if}
                  {#each work.candidates as candidate (candidate.mangaId)}
                    {@const active = work.selected && work.chosenAlternative?.mangaId === candidate.mangaId}
                    <button type="button" role="menuitem" class:is-active={active} onclick={() => pickAlternative(work.key, candidate.mangaId)}>
                      <span>{candidate.sourceName} — {candidate.title}</span>
                      {#if active}<Check size={13} weight="bold" />{/if}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          {/if}
        </article>
      {/each}
    </div>

    {#if importError}<p class="note is-warn" role="alert">{importError}</p>{/if}
  {/if}

  {#snippet footer()}
    {#if !loading && !loadError && extraCategories.length > 0}
      <div class="mg-menu-wrap folders">
        <button
          type="button"
          class="ep-btn ep-btn--ghost"
          aria-expanded={folderPickerOpen}
          aria-controls={folderPickerOpen ? "library-import-extra-folders" : undefined}
          onclick={(event) => {
            menuTrigger = event.currentTarget;
            openMenuWorkKey = null;
            folderPickerOpen = !folderPickerOpen;
          }}
          disabled={importing}
        >
          {$_("library.import.extraFolders") + (selectedExtraCategories.length ? ` (${selectedExtraCategories.length})` : "")}
          <CaretDown size={11} weight="bold" aria-hidden="true" />
        </button>
        {#if folderPickerOpen}
          <div
            id="library-import-extra-folders"
            class="mg-menu folder-options"
            role="group"
            aria-label={$_("library.import.extraFolders")}
            use:floatMenu={() => { folderPickerOpen = false; }}
          >
            {#each extraCategories as category (category.id)}
              {@const checked = selectedExtraCategoryIds.includes(category.id)}
              <button type="button" role="checkbox" aria-checked={checked} onclick={() => toggleExtraCategory(category.id)}>
                <span class="ep-check">{#if checked}<Check weight="bold" aria-hidden="true" />{/if}</span>
                {category.name}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
    <button type="button" class="ep-btn ep-btn--ghost" onclick={onClose} disabled={importing}>{$_("ui_cancel")}<kbd aria-hidden="true">Esc</kbd></button>
    {#if !loadError}
      <button
        type="button"
        class="ep-btn ep-btn--primary"
        onclick={confirmImport}
        disabled={loading || importing || selectedCount === 0}
        aria-busy={importing}
      >
        {#if importing}<CircleNotch size={15} weight="bold" class="anim-spin" />{/if}
        {importing
          ? $_("library.import.importing")
          : selectedCount === 1
            ? $_("library.import.addOne")
            : $_("library.import.addMany", { count: selectedCount })}<kbd aria-hidden="true">Enter</kbd>
      </button>
    {/if}
  {/snippet}
</Dialog>

<style>
  .label {
    display: flex;
    align-items: baseline;
    gap: 18px;
    margin: 24px 0 6px;
  }

  .label h3 {
    margin: 0 auto 0 0;
    color: var(--ep-ink-3);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .extension {
    display: flex;
    align-items: center;
    gap: 20px;
    min-height: 52px;
  }

  .copy {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .copy strong {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    color: var(--ep-ink-1);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
  }

  .copy small {
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 18px;
  }

  .copy small.is-bad { color: var(--ep-danger); }

  .filter {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 36px;
    margin: 20px 0 6px;
    padding: 0 12px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-hover);
    color: var(--ep-ink-3);
  }

  .filter:focus-within { box-shadow: 0 0 0 2px var(--ep-accent); }

  .filter input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ep-ink-1);
    font: 400 14px/20px var(--ep-font-ui);
  }

  .works { margin-top: 10px; }
  .label + .works, .filter + .works { margin-top: 0; }

  /* One shared work: what the library already has, then what comes in. */
  .work {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 24px minmax(0, 1fr) 30px;
    align-items: center;
    column-gap: 16px;
    margin-right: -8px;
    padding: 8px 0;
  }

  .side {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .side.is-dim { opacity: 0.5; }
  .side .copy small { margin-top: 2px; }

  .cover {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    overflow: hidden;
    width: 48px;
    height: 72px;
    border-radius: 5px;
    background: var(--ep-hover);
    box-shadow: var(--ep-shadow-cover);
    color: var(--ep-ink-3);
  }

  .cover.is-empty, .cover.is-wait { box-shadow: none; }
  .cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .cover img:global([data-broken]) { visibility: hidden; }

  .go {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    color: var(--ep-ink-3);
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 18px;
  }

  .side > .status { margin-top: 0; }
  .status.is-good { color: var(--ep-ok); }
  .status.is-warn { color: var(--ep-warn); }

  .bar {
    width: 60%;
    height: 12px;
    border-radius: 4px;
  }

  .bar, .cover.is-wait {
    background: var(--component-migration-skeleton);
    background-size: 300% 100%;
    animation: mg-shimmer 1.3s linear infinite;
  }

  .note {
    margin: 16px 0 0;
    color: var(--ep-ink-3);
    font-size: 14px;
    line-height: 21px;
    text-wrap: pretty;
  }

  .note.is-warn { color: var(--ep-warn); }

  .menu {
    max-width: 320px;
    max-height: min(320px, 40vh);
    overflow-y: auto;
  }

  .menu button { justify-content: space-between; font-size: 14px; }
  .menu button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .menu button.is-active { color: var(--ep-accent); }

  .folders { margin: 0 auto 0 -18px; }

  .folder-options {
    min-width: 160px;
    max-width: 280px;
    max-height: min(240px, 40vh);
    overflow-y: auto;
  }

  .folder-options button { font-size: 14px; }

  @media (max-width: 640px) {
    .work { grid-template-columns: minmax(0, 1fr) 30px; row-gap: 10px; }
    .work > .side { grid-column: 1; }
    .work > .go { display: none; }
    .work > .mg-menu-wrap { grid-row: 1; grid-column: 2; }
  }

  :global(html[data-epigraph-reduced-motion="true"]) :is(.bar, .cover.is-wait) { animation: none; }
  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) :is(.bar, .cover.is-wait) { animation: none; }
  }
</style>
