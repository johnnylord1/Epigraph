<script lang="ts">
  import { onMount } from "svelte";
  import {
    CaretLeft,
    CaretRight,
    BookOpenText,
    Check,
    ImageSquare,
    MagnifyingGlass,
    WarningCircle,
  } from "phosphor-svelte";
  import { prefersReducedMotion, pulse } from "../../lib/motion/firstRunMotion";
  import FirstRunTitle from "./FirstRunTitle.svelte";

  import { _ } from "../../lib/i18n/runtime";
  import { operationError } from "../../lib/i18n/operationPresentation";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { store } from "../../store/state.svelte";
  import {
    type FirstRunDiscoveryKind,
    type FirstRunDiscoveryWorkflow,
    type FirstRunWorkCard,
  } from "../../lib/setup/firstRunDiscoveryWorkflow";

  interface Props {
    /** Made and released by setup, which can have the popular titles ready before this step opens. */
    workflow: FirstRunDiscoveryWorkflow;
    onLibraryChange?: (hasLibrary: boolean) => void;
    onCoverAdded?: (src: string, title: string) => void;
    onCoverRemoved?: (src: string) => void;
    onBack?: () => void;
    onContinue?: () => void;
  }

  let {
    workflow,
    onLibraryChange = () => {},
    onCoverAdded = () => {},
    onCoverRemoved = () => {},
    onBack = () => {},
    onContinue = () => {},
  }: Props = $props();

  let query = $state("");
  let submittedQuery = $state("");
  let items = $state<readonly FirstRunWorkCard[]>([]);
  let selectedKind = $state<FirstRunDiscoveryKind | null>(null);
  let loading = $state(true);
  let sourceCounts = $state<Readonly<Record<FirstRunDiscoveryKind, number>>>({ manga: 0, novel: 0 });
  /* While titles are on their way the sources decide what opens, so the switch does not move by itself. */
  const shownKind = $derived.by((): FirstRunDiscoveryKind => {
    if (selectedKind) return selectedKind;
    if (loading) return sourceCounts.manga === 0 && sourceCounts.novel > 0 ? "novel" : "manga";
    return items.some((item) => item.kind === "manga") ? "manga" : items[0]?.kind ?? "manga";
  });
  const visibleItems = $derived(items.filter((item) => item.kind === shownKind));
  let staleKinds = $state<readonly FirstRunDiscoveryKind[]>([]);
  const stale = $derived(staleKinds.includes(shownKind));
  /* Titles are saved one after another behind the click; only leaving for good waits for them. */
  let finishing = $state(false);
  let error = $state<{ cause: unknown; fallback: string } | null>(null);
  let failedSources = $state<readonly string[]>([]);
  let mounted = false;
  let addedItems = $state<readonly FirstRunWorkCard[]>([]);
  let addedCount = $derived(addedItems.length);
  let shelfStack = $derived(addedItems.slice(-5));
  let counter = $state<HTMLElement>();
  let counterBump = $state(false);

  function celebrateAdd(from: HTMLElement | null) {
    const bump = () => {
      counterBump = true;
      setTimeout(() => { counterBump = false; }, 240);
      if (addedCount === 1) pulse(document.querySelector(".fr-discover-finish"));
    };
    const cover = from?.closest(".cover")?.querySelector("img");
    if (!cover || !counter || prefersReducedMotion() || typeof cover.animate !== "function") return bump();

    const start = cover.getBoundingClientRect();
    const end = counter.getBoundingClientRect();
    const dx = end.left - 12 - (start.left + start.width / 2);
    const dy = end.top + end.height / 2 - (start.top + start.height / 2);
    const scale = 26 / start.width;
    const flyer = new Image();
    flyer.className = "discover-flyer";
    flyer.alt = "";
    flyer.src = cover.currentSrc;
    Object.assign(flyer.style, {
      left: `${start.left}px`,
      top: `${start.top}px`,
      width: `${start.width}px`,
      height: `${start.height}px`,
    });
    document.body.append(flyer);
    const flight = flyer.animate([
      { transform: "none" },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.2 - 60}px) rotate(-8deg) scale(${(1 + scale) / 2})`, offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) rotate(4deg) scale(${scale})`, opacity: 0.9 },
    ], { duration: 820, easing: "cubic-bezier(0.55, 0, 0.25, 1)" });
    void flight.finished.then(bump, () => {}).finally(() => flyer.remove());
  }

  function syncState() {
    if (!mounted) return;
    items = workflow.items.map((item) => ({ ...item }));
    addedItems = [...workflow.shelf];
    loading = workflow.loading;
    staleKinds = workflow.staleKinds;
    error = workflow.error ? { cause: workflow.error, fallback: "firstRun.discover.loadError" } : null;
    failedSources = [...workflow.failedSources];
    sourceCounts = { ...workflow.sourceCounts };
  }

  /* A failed source is named, so a single broken site is not mistaken for the whole step failing. */
  function noticeText(t: typeof $_): string {
    if (failedSources.length && error?.fallback !== "firstRun.discover.addError") {
      return t("firstRun.discover.sourcesFailed", { sources: failedSources.join(", ") });
    }
    return error ? operationError(error.cause, error.fallback, t) : "";
  }

  async function loadPopular() {
    try { await workflow.loadPopular(); }
    catch (cause) { if (mounted) error = { cause, fallback: "firstRun.discover.loadError" }; }
  }

  async function submitSearch() {
    submittedQuery = query.trim();
    try { await workflow.search(submittedQuery); }
    catch (cause) { if (mounted) error = { cause, fallback: "firstRun.discover.searchError" }; }
  }

  /* Emptying the field brings the popular titles back, without asking for Enter. */
  function onQueryInput() {
    if (query.trim() || !submittedQuery) return;
    submittedQuery = "";
    void loadPopular();
  }

  async function retry() {
    if (submittedQuery) await submitSearch();
    else await loadPopular();
  }

  async function add(item: FirstRunWorkCard, button: HTMLElement | null = null) {
    if (item.inLibrary || item.status === "adding") return;
    try {
      const confirmed = await workflow.addToLibrary(item.id);
      if (!confirmed) return;
      const cover = coverSource(item);
      if (cover) onCoverAdded(cover, item.title);
      if (!mounted) return;
      onLibraryChange(true);
      celebrateAdd(button);
    } catch (cause) {
      if (mounted) error = { cause, fallback: "firstRun.discover.addError" };
    }
  }

  function coverSource(item: FirstRunWorkCard): string | null {
    if (!item.coverUrl) return null;
    return item.kind === "manga" ? resolveMangaCoverUrl(item.coverUrl, { context: "discover" }) : item.coverUrl;
  }

  /* A second click on a title picked here takes it back off the shelf, as in the mockup. */
  async function remove(item: FirstRunWorkCard) {
    if (!item.pickedHere || item.status === "removing") return;
    try {
      const removed = await workflow.removeFromLibrary(item.id);
      if (!removed) return;
      const cover = coverSource(item);
      if (cover) onCoverRemoved(cover);
      if (mounted) onLibraryChange(workflow.shelf.length > 0);
    } catch (cause) {
      if (mounted) error = { cause, fallback: "firstRun.discover.removeError" };
    }
  }

  async function finish() {
    if (finishing) return;
    if (workflow.saving) {
      finishing = true;
      await workflow.settled();
      finishing = false;
      if (!mounted) return;
      // A title that could not be saved is said here, before the step goes away.
      if (error) return;
    }
    onContinue();
  }

  function hideBrokenCover(event: Event) {
    (event.currentTarget as HTMLImageElement).hidden = true;
  }

  onMount(() => {
    mounted = true;
    const unsubscribe = workflow.subscribe(syncState);
    syncState();
    void workflow.start().catch((cause) => {
      if (mounted) error = { cause, fallback: "firstRun.discover.loadError" };
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  });
</script>

<div class="discover-head" data-enter>
  <div>
    <FirstRunTitle text={$_("firstRun.discover.title")} effect="glide" />
    <p class="visually-hidden">{$_("firstRun.discover.lede")}</p>
  </div>
  <div class="discover-tools">
    <div class="discover-kind" role="group" aria-label={$_("browse.contentType")}>
      <button type="button" aria-pressed={shownKind === "manga"} onclick={() => { selectedKind = "manga"; }}>{$_("common_comics")}</button>
      <button type="button" aria-pressed={shownKind === "novel"} onclick={() => { selectedKind = "novel"; }}>{$_("common_books")}</button>
    </div>
    <form class="discover-toolbar" onsubmit={(event) => { event.preventDefault(); void submitSearch(); }}>
      <label class="fr-field discover-search">
        {#if loading && items.length > 0}<span class="fr-spinner"></span>{:else}<MagnifyingGlass size={15} />{/if}
        <input type="search" bind:value={query} oninput={onQueryInput} aria-label={$_("firstRun.discover.searchLabel")} placeholder={$_("firstRun.discover.searchPlaceholder")} />
        {#if query.trim()}<button class="fr-link" type="submit">{$_("firstRun.discover.search")}</button>{/if}
      </label>
    </form>
  </div>
</div>

{#if error || failedSources.length}
  <div class="fr-error" role="alert">
    <WarningCircle size={18} />
    <span>{noticeText($_)}</span>
    <button class="fr-link" type="button" disabled={loading} onclick={retry}>{$_("firstRun.discover.retry")}</button>
  </div>
{/if}

{#if loading && visibleItems.length === 0}
  <!-- Laid out as the titles that replace it, so nothing moves when they come. -->
  <div class="cover-wall">
    <div class="work-grid" aria-live="polite" aria-busy="true" data-enter>
      {#each Array(16) as _, index (index)}
        <div>
          <div class="cover-skeleton fr-skeleton"></div>
          <div class="work-copy" aria-hidden="true"><strong>&nbsp;</strong><small>&nbsp;</small></div>
        </div>
      {/each}
      <span class="visually-hidden">{$_("firstRun.discover.loading")}</span>
    </div>
  </div>
{:else if visibleItems.length === 0 && !error}
  <div class="fr-empty">{submittedQuery ? $_("firstRun.discover.noResults") : sourceCounts[shownKind] === 0 ? $_("firstRun.discover.noExtensions") : $_("firstRun.discover.empty")}</div>
{:else}
  <div class="cover-wall">
    <div class="work-grid" class:is-searching={stale} aria-live="polite" aria-busy={loading}>
      {#each visibleItems as item, idx (item.id)}
        <article
          class="work-card"
          class:is-added={item.inLibrary}
          style:--r={Math.floor(idx / 8)}
          style:--c={idx % 8}
        >
          <div class="cover" class:novel={item.kind === "novel"}>
            {#if item.kind === "novel"}<BookOpenText size={31} />{:else}<ImageSquare size={31} />{/if}
            {#if item.coverUrl}
              {#key `${item.coverUrl}:${store.runtimeServerUrl}:${store.libraryCoverCacheGeneration}`}
                <img src={item.kind === "manga" ? resolveMangaCoverUrl(item.coverUrl, { context: "discover", cacheGeneration: store.libraryCoverCacheGeneration }) : item.coverUrl} alt="" loading="lazy" decoding="async" onerror={hideBrokenCover} />
              {/key}
            {/if}
            <button
              class="add"
              class:is-on={item.inLibrary}
              class:is-busy={item.status === "adding" || item.status === "removing"}
              type="button"
              disabled={stale || finishing || (item.inLibrary && !item.pickedHere) || item.status === "adding" || item.status === "removing"}
              aria-pressed={item.pickedHere ? true : undefined}
              aria-label={item.pickedHere ? $_("firstRun.discover.removeNamed", { name: item.title }) : item.inLibrary ? $_("firstRun.discover.inLibraryNamed", { name: item.title }) : $_("firstRun.discover.addNamed", { name: item.title })}
              onclick={(event) => item.pickedHere ? remove(item) : add(item, event.currentTarget)}
            >
              <span class="add-mark">{#if item.status === "adding" || item.status === "removing"}<span class="fr-spinner"></span>{:else}<Check size={14} weight="bold" />{/if}</span>
            </button>
          </div>
          <div class="work-copy">
            <strong title={item.title}>{item.title}</strong>
            <small title={item.sourceName}>{item.status === "adding" ? $_("firstRun.discover.adding") : item.sourceName}</small>
          </div>
        </article>
      {/each}
    </div>
  </div>
{/if}

<div class="fr-footer">
  <button class="fr-btn" type="button" onclick={onBack}><CaretLeft class="fr-arrow-back" size={16} /> {$_("firstRun.discover.back")}</button>
  <span class="fr-spacer"></span>
  <span class="shelf-stack" style:--n={shelfStack.length} aria-hidden="true">
      {#each shelfStack as added, idx (added.id)}
        {#if added.coverUrl}
          <img
            class="shelf-mini-cover"
            style:--i={idx}
            src={added.kind === "manga" ? resolveMangaCoverUrl(added.coverUrl, { context: "discover", cacheGeneration: store.libraryCoverCacheGeneration }) : added.coverUrl}
            alt=""
          />
        {/if}
      {/each}
    </span>
  <span class="counter" class:is-bumped={counterBump} bind:this={counter} aria-live="polite">
    <span class="counter-number">{addedCount}</span>{addedCount === 1 ? $_("firstRun.discover.addedOne") : $_("firstRun.discover.added")}
  </span>
  <button class="fr-btn fr-btn--primary fr-discover-finish" type="button" disabled={finishing} aria-busy={finishing} onclick={finish}>{#if finishing}<span class="fr-dots"><i></i><i></i><i></i></span>{/if}{$_("firstRun.discover.finish")}</button>
</div>

<style>
  .discover-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 0 28px; flex-wrap: wrap; margin-bottom: 26px; }
  .discover-head :global(h1) { margin-top: 8px !important; }
  .discover-head > div:first-child { min-width: 0; }
  .discover-tools { display: flex; align-items: center; gap: 22px; margin-inline-start: auto; padding-bottom: 4px; }
  .discover-kind { display: flex; gap: 18px; }
  .discover-kind button { padding: 0; color: var(--ep-ink-3); font-size: 17px; font-weight: 600; line-height: 22px; letter-spacing: -0.015em; cursor: pointer; transition: color 0.4s; }
  .discover-kind button:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: 4px; }
  .discover-kind button:hover,
  .discover-kind button[aria-pressed="true"] { color: var(--ep-ink-1); }
  .discover-toolbar { width: 220px; }
  .shelf-stack {
    position: relative;
    height: 40px;
    width: calc(26px + var(--n, 0) * 12px);
    margin-right: 14px;
    transition: width 0.45s var(--ep-ease-out);
  }
  .shelf-mini-cover {
    position: absolute;
    top: 0;
    left: calc(var(--i) * 12px);
    width: 26px;
    height: 39px;
    border-radius: 4px;
    object-fit: cover;
    transform: rotate(calc((var(--i) - 2) * 3deg));
    box-shadow: var(--ep-shadow-cover), 0 0 0 1.5px var(--ep-bg-base);
    animation: discover-pop 0.45s cubic-bezier(0.2, 1.4, 0.4, 1);
  }
  .counter { margin-right: 8px; color: var(--ep-ink-2); font-size: 13px; line-height: 18px; white-space: nowrap; transition: transform .35s var(--ep-ease-out), opacity .3s; }
  .counter.is-bumped { transform: scale(1.08); color: var(--ep-ink-1); }
  .counter-number { margin-right: .28em; color: var(--ep-ink-1); font-weight: 600; font-variant-numeric: tabular-nums; }
  .cover-wall {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: none;
    margin: 0 -16px;
    padding: 14px 16px 60px;
    mask-image: linear-gradient(black calc(100% - 12px), transparent);
  }
  .work-grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 26px 22px;
    perspective: 1600px;
  }
  /* The titles on screen are the previous ones until the sources answer. */
  .work-grid { transition: opacity 0.3s; }
  .work-grid.is-searching { opacity: 0.45; }
  .cover-skeleton { height: auto; aspect-ratio: 2 / 3; margin: 0; }
  .work-card {
    position: relative;
    min-width: 0;
    transform-origin: 50% 0;
    animation: discover-in 0.5s calc(0.08s + var(--r, 0) * 45ms + var(--c, 0) * 20ms) cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  .cover {
    position: relative;
    aspect-ratio: 2 / 3;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 7px;
    color: var(--ep-ink-3);
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
    transition: transform 0.42s var(--ep-ease-out), box-shadow 0.36s var(--ep-ease-out);
  }
  .cover.novel { background: var(--ep-bg-lift); }
  .work-card:hover .cover { transform: translateY(-4px); }
  .work-card.is-added .cover { box-shadow: 0 0 0 2px var(--ep-accent), 0 18px 40px -16px var(--ep-accent); }
  .cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  /* The whole cover is the button; its mark only shows what happened. */
  .add { position: absolute; inset: 0; padding: 0; border: 0; border-radius: inherit; background: transparent; cursor: pointer; }
  .add:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: -2px; }
  .add-mark {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border-radius: 7px;
    color: var(--ep-on-accent);
    background: var(--ep-accent);
    opacity: 0;
    transform: scale(0.4) rotate(-20deg);
    transition: opacity 0.3s, transform 0.45s cubic-bezier(0.2, 1.4, 0.4, 1);
  }
  .add.is-on .add-mark, .add.is-busy .add-mark { opacity: 1; transform: none; }
  .add.is-busy .add-mark { color: var(--ep-ink-1); background: color-mix(in oklch, var(--ep-bg-base) 76%, transparent); }
  .work-copy { display: grid; gap: 3px; margin-top: 10px; }
  .work-copy strong {
    color: var(--ep-ink-1);
    font-family: var(--ep-font-display);
    font-size: 15px;
    font-weight: 500;
    line-height: 19px;
    letter-spacing: -0.005em;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .work-copy small { color: var(--ep-ink-3); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @keyframes discover-in { from { opacity: 0; transform: translateY(-30px) rotateX(-40deg); } }
  @keyframes discover-pop { from { transform: scale(1.28) rotate(0); } }
  :global(.discover-flyer) {
    position: fixed;
    z-index: 50;
    border-radius: var(--ep-radius-cover);
    box-shadow: var(--ep-shadow-cover);
    object-fit: cover;
    pointer-events: none;
  }
  @container (width < 1180px) {
    /* The search field gives way first, so the heading and its tools stay on one line. */
    .discover-head { column-gap: 20px; }
    .discover-tools { flex: 1 1 290px; min-width: 0; justify-content: flex-end; }
    .discover-toolbar { flex: 0 1 170px; min-width: 110px; }
    .work-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 20px 16px; }
  }
  @container (width < 1180px) or (height < 800px) {
    .discover-head { margin-bottom: 16px; }
    .work-copy { margin-top: 8px; }
    .work-copy strong { font-size: 14px; line-height: 18px; }
  }
  @container (width < 700px) {
    .work-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px 14px; }
  }
  @media (max-width: 480px) {
    .work-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .fr-footer { flex-wrap: wrap; }
  }
</style>
