<script lang="ts">
  import { onDestroy, onMount, type Component } from "svelte";
  import { Check, Compass, DeviceMobile, DownloadSimple, HardDrive, Plus, type IconComponentProps } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import {
    createProductionFirstRunDiscoveryWorkflow,
    type FirstRunDiscoveryWorkflow,
    type FirstRunWorkCard,
  } from "../../lib/setup/firstRunDiscoveryWorkflow";
  import type { Source } from "../../lib/types";
  import { store } from "../../store/state.svelte";
  import LangFlag from "../ui/LangFlag.svelte";

  type Props = {
    sources: Source[];
    onBrowse: () => void;
    onChooseFiles: () => void;
    onRestore: () => void;
    onPair: () => void;
    workflow?: FirstRunDiscoveryWorkflow;
  };

  let { sources, onBrowse, onChooseFiles, onRestore, onPair, workflow = createProductionFirstRunDiscoveryWorkflow() }: Props = $props();

  // One extension lists a source per language; the sentence counts and names each once.
  const sourceNames = $derived([...new Set(sources.map((source) => source.name))]);
  const browseBody = $derived.by(() => {
    if (!sourceNames.length) return $_("library.empty.browseNone");
    const values = { count: sourceNames.length, names: sourceNames.slice(0, 3).join(", ") };
    if (sourceNames.length === 1) return $_("library.empty.browseOne", values);
    return sourceNames.length > 3 ? $_("library.empty.browseMany", values) : $_("library.empty.browseFew", values);
  });
  const ways: { id: string; title: string; body: string; action: string; icon: Component<IconComponentProps>; run: () => void }[] = $derived([
    { id: "browse", title: $_("library.empty.browseTitle"), body: browseBody, action: $_("library.empty.browseAction"), icon: Compass, run: onBrowse },
    { id: "import", title: $_("library.empty.importTitle"), body: $_("library.empty.importBody"), action: $_("library.empty.importAction"), icon: DownloadSimple, run: onChooseFiles },
    { id: "restore", title: $_("library.empty.restoreTitle"), body: $_("library.empty.restoreBody"), action: $_("library.empty.restoreAction"), icon: HardDrive, run: onRestore },
    { id: "pair", title: $_("library.empty.pairTitle"), body: $_("library.empty.pairBody"), action: $_("library.empty.pairAction"), icon: DeviceMobile, run: onPair },
  ]);

  let items = $state.raw<readonly FirstRunWorkCard[]>([]);
  let loading = $state(true);
  let mounted = false;
  const languageBySourceName = $derived(new Map(sources.flatMap((source) => [[source.name, source.lang], [source.displayName, source.lang]] as const)));

  function coverSrc(item: FirstRunWorkCard): string | null {
    if (!item.coverUrl) return null;
    return item.kind === "manga"
      ? resolveMangaCoverUrl(item.coverUrl, { context: "discover", cacheGeneration: store.libraryCoverCacheGeneration })
      : item.coverUrl;
  }

  function hideBrokenCover(event: Event) {
    (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
  }

  async function add(item: FirstRunWorkCard) {
    if (item.status !== "idle") return;
    // A failure puts the card back to "Add"; the works already listed stay usable.
    try { await workflow.addToLibrary(item.id); } catch { /* the workflow keeps the error */ }
  }

  onMount(() => {
    mounted = true;
    const sync = () => {
      if (!mounted) return;
      items = [...workflow.items];
      loading = workflow.loading;
    };
    const unsubscribe = workflow.subscribe(sync);
    void workflow.loadPopular().catch(() => {}).finally(sync);
    sync();
    return () => {
      mounted = false;
      unsubscribe();
    };
  });

  onDestroy(() => { void workflow.dispose(); });
</script>

<section class="empty-library" aria-labelledby="empty-library-title">
  <header>
    <h1 id="empty-library-title">{$_("library.empty.title")}</h1>
    <p class="lede">{$_("library.empty.lede")}</p>
  </header>

  <div class="ways">
    {#each ways as way, index (way.id)}
      {@const WayIcon = way.icon}
      <section class="way" class:way--first={index === 0}>
        <WayIcon size={22} weight="regular" aria-hidden="true" />
        <h2>{way.title}</h2>
        <p>{way.body}</p>
        <button type="button" onclick={way.run}>{way.action}</button>
      </section>
    {/each}
  </div>

  {#if loading || items.length}
    <section class="popular" aria-labelledby="popular-title" aria-busy={loading}>
      <div class="popular-head">
        <h2 id="popular-title">{$_("library.empty.popular")}</h2>
        <span>{$_("library.empty.popularHint")}</span>
      </div>
      <div class="rail">
        {#if items.length}
          {#each items.slice(0, 12) as item (item.id)}
            {@const src = coverSrc(item)}
            <article class="work">
              <div class="work-cover">
                {#if src}<img {src} alt="" loading="lazy" decoding="async" onerror={hideBrokenCover} />{/if}
                {#if item.inLibrary}
                  <span class="work-state work-state--in"><Check size={14} aria-hidden="true" />{$_("firstRun_discover_inLibrary")}</span>
                {:else}
                  <button type="button" class="work-state" class:work-state--busy={item.status === "adding"} disabled={item.status === "adding"} aria-label={`${$_("firstRun_discover_add")} ${item.title}`} onclick={() => void add(item)}>
                    <Plus size={14} aria-hidden="true" />{item.status === "adding" ? $_("firstRun_discover_adding") : $_("firstRun_discover_add")}
                  </button>
                {/if}
              </div>
              <p class="work-title" title={item.title}>{item.title}</p>
              <p class="work-meta"><LangFlag lang={languageBySourceName.get(item.sourceName)} /><span>{item.sourceName}</span></p>
            </article>
          {/each}
        {:else}
          {#each Array(12) as _unused, index (index)}<div class="work-cover"></div>{/each}
        {/if}
      </div>
    </section>
  {/if}
</section>

<style>
  .empty-library {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: clamp(28px, 4.5vh, 56px);
    min-height: 100%;
  }

  h1 {
    margin: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 30px;
    font-weight: 600;
    line-height: 36px;
    letter-spacing: -0.025em;
  }

  .lede { max-width: 64ch; margin: 10px 0 0; color: var(--ep-ink-2); font-size: 14px; line-height: 22px; }

  .ways { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: clamp(24px, 3cqw, 48px); }
  .way { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; color: var(--ep-ink-2); }
  .way h2 { margin: 14px 0 0; color: var(--ep-ink-1); font-size: 14px; font-weight: 600; line-height: 18px; }
  .way p { margin: 5px 0 0; color: var(--ep-ink-3); font-size: 13px; line-height: 19px; }
  .way button { margin-top: auto; padding: 12px 0 0; color: var(--ep-ink-2); background: transparent; font-family: var(--ep-font-ui); font-size: 13px; font-weight: 500; line-height: 18px; transition: color 120ms var(--ep-ease-out); }
  .way button:hover { color: var(--ep-ink-1); }
  .way--first :global(svg), .way--first h2, .way--first button, .way--first button:hover { color: var(--ep-accent); }
  .way button:focus-visible, .work-state:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: var(--ep-radius-sm); }

  .popular { min-width: 0; }
  .popular-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 14px; }
  .popular-head h2 { margin: 0; color: var(--ep-ink-1); font-size: 14px; font-weight: 600; line-height: 20px; }
  .popular-head span { color: var(--ep-ink-3); font-size: 12px; line-height: 16px; }

  /* One row of whole covers: what does not fit the width goes to rows that take no height. */
  .rail { display: grid; grid-template-columns: repeat(auto-fill, minmax(clamp(118px, 15vh, 168px), 1fr)); grid-template-rows: auto; grid-auto-rows: 0; column-gap: 22px; overflow: hidden; }
  .work { min-width: 0; }
  .work-cover { position: relative; aspect-ratio: 2 / 3; overflow: hidden; border-radius: var(--ep-radius-cover); background: var(--ep-bg-raised); }
  .work-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .work-title { margin: 9px 0 0; overflow: hidden; color: var(--ep-ink-1); font-size: 13px; font-weight: 500; line-height: 18px; text-overflow: ellipsis; white-space: nowrap; }
  .work-meta { display: flex; align-items: center; gap: 5px; margin: 2px 0 0; min-width: 0; color: var(--ep-ink-3); font-size: 12px; line-height: 16px; }
  .work-meta span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .work-state { position: absolute; top: 8px; right: 8px; display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px 0 8px; border-radius: var(--ep-radius-sm); color: var(--ep-ink-1); background: var(--ep-win-fill); font-family: var(--ep-font-ui); font-size: 12px; font-weight: 500; opacity: 0; transition: opacity 150ms var(--ep-ease-out), color 120ms var(--ep-ease-out); }
  .work:hover .work-state, .work-state:focus-visible, .work-state--busy, .work-state--in { opacity: 1; }
  .work-state:not(.work-state--busy, .work-state--in):hover { color: var(--ep-accent); }
  .work-state--in { color: var(--ep-ok); }
  .work-state--busy { color: var(--ep-ink-2); }

  @container library (max-width: 900px) {
    .ways { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 28px; }
  }
</style>
