<script lang="ts">
  import type { Component } from "svelte";
  import { Archive, ArrowRight, Compass, DeviceMobile, FilePlus, type IconComponentProps } from "phosphor-svelte";
  import type { Source } from "../../lib/types";

  type Props = {
    sources: Source[];
    onBrowse: () => void;
    onChooseFiles: () => void;
    onRestore: () => void;
    onPair: () => void;
  };

  let { sources, onBrowse, onChooseFiles, onRestore, onPair }: Props = $props();
  const ways: { title: string; body: string; action: string; icon: Component<IconComponentProps>; run: () => void; primary?: boolean }[] = $derived([
    { title: "Browse your sources", body: `${sources.length} sources installed. Find a comic or novel to start with.`, action: "Open Browse", icon: Compass, run: onBrowse, primary: true },
    { title: "Import files", body: "EPUB and PDF books stay separate from comics.", action: "Choose files", icon: FilePlus, run: onChooseFiles },
    { title: "Restore a backup", body: "Bring your library, reading progress, and shelves over.", action: "Choose a backup", icon: Archive, run: onRestore },
    { title: "Sync with your phone", body: "Pair Epigraph on Android to bring your library here.", action: "Pair a phone", icon: DeviceMobile, run: onPair },
  ]);
  const sourceList = $derived(sources.slice(0, 8));
</script>

<section class="empty-library" aria-labelledby="empty-library-title">
  <div class="empty-intro">
    <h1 id="empty-library-title">Your library is empty</h1>
    <p>Works you add live here with your progress, new chapters, and downloads.</p>
    <p class="empty-detail">Add one from your sources, import files you already have, or bring your library over from another app or your phone.</p>
  </div>

  <div class="ways">
    {#each ways as way (way.title)}
      {@const WayIcon = way.icon}
      <section class="way">
        <WayIcon size={18} weight="regular" aria-hidden="true" />
        <h2>{way.title}</h2>
        <p>{way.body}</p>
        <button type="button" class:way-primary={way.primary} onclick={way.run}>
          {way.action}<ArrowRight size={14} weight="regular" aria-hidden="true" />
        </button>
      </section>
    {/each}
  </div>

  <section class="popular" aria-labelledby="popular-title">
    <div class="popular-head">
      <h2 id="popular-title">Popular on your sources</h2>
      <button type="button" onclick={onBrowse}>Browse sources<ArrowRight size={13} aria-hidden="true" /></button>
    </div>
    {#if sourceList.length}
      <div class="source-rail">
        {#each sourceList as source (source.id)}
          <button type="button" class="source" onclick={onBrowse}>
            {#if source.iconUrl}<img src={source.iconUrl} alt="" loading="lazy" />{/if}
            <span class="source-copy"><span class="source-name">{source.displayName || source.name}</span><span class="source-language">{source.lang}</span></span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        {/each}
      </div>
    {:else}
      <p class="no-sources">Install a source in Browse to see what you can read here.</p>
    {/if}
  </section>
</section>

<style>
  .empty-library {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    justify-content: center;
    gap: clamp(22px, 4vh, 34px);
    min-height: 100%;
    padding: 22px var(--library-shell-padding-x, 40px) 26px;
  }

  .empty-intro { max-width: 680px; }
  .empty-intro h1 {
    margin: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-display);
    font-size: 30px;
    font-weight: 500;
    line-height: 36px;
    letter-spacing: -0.02em;
  }
  .empty-intro p { margin: 8px 0 0; color: var(--ep-ink-2); font-size: 13px; line-height: 19px; }
  .empty-intro .empty-detail { max-width: 640px; color: var(--ep-ink-3); }

  .ways {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: clamp(14px, 2vw, 28px);
  }

  .way { min-width: 0; color: var(--ep-ink-3); }
  .way :global(svg) { color: var(--ep-ink-2); }
  .way h2 { margin: 8px 0 3px; color: var(--ep-ink-1); font-size: 13px; font-weight: 600; line-height: 18px; }
  .way p { min-height: 36px; margin: 0; color: var(--ep-ink-3); font-size: 12px; line-height: 17px; }
  .way button,
  .popular-head button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 7px;
    padding: 0;
    color: var(--ep-ink-2);
    background: transparent;
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
  }
  .way button:hover,
  .popular-head button:hover { color: var(--ep-ink-1); }
  .way button.way-primary { color: var(--ep-accent); }
  .way button:focus-visible,
  .popular-head button:focus-visible,
  .source:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: 3px; }

  .popular { min-width: 0; }
  .popular-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .popular-head h2 { margin: 0; color: var(--ep-ink-1); font-size: 14px; font-weight: 600; line-height: 20px; }
  .popular-head button { flex: none; margin-top: 0; color: var(--ep-ink-3); }
  .source-rail { display: flex; gap: 22px; margin-top: 11px; overflow-x: auto; scrollbar-width: none; }
  .source-rail::-webkit-scrollbar { display: none; }
  .source {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    min-width: 158px;
    padding: 0;
    color: var(--ep-ink-3);
    text-align: left;
    background: transparent;
  }
  .source img { width: 24px; height: 24px; flex: none; object-fit: contain; border-radius: 4px; }
  .source-copy { display: flex; flex: 1; flex-direction: column; min-width: 0; }
  .source-name { overflow: hidden; color: var(--ep-ink-1); font-size: 12px; font-weight: 500; line-height: 17px; text-overflow: ellipsis; white-space: nowrap; }
  .source-language { color: var(--ep-ink-3); font-size: 11px; line-height: 15px; }
  .source:hover .source-name { color: var(--ep-accent); }
  .no-sources { margin: 10px 0 0; color: var(--ep-ink-3); font-size: 12px; }

  @media (max-width: 700px) {
    .empty-library { justify-content: flex-start; padding-inline: 18px; }
    .ways { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 18px; }
    .way p { min-height: 0; }
    .source-rail { gap: 18px; }
  }
</style>
