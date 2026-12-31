<script lang="ts" module>
  export type LibraryAlsoReadingItem = {
    id: string;
    title: string;
    coverSrc: string | null;
    chapterLabel: string;
    unreadLabel?: string;
    onOpen: () => void;
  };
</script>

<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { DotsThree } from "phosphor-svelte";
  import ContextMenu, { type MenuEntry } from "../shared/ContextMenu.svelte";
  import Cover from "../ui/Cover.svelte";
  import CoverLight from "../ui/CoverLight.svelte";
  import ContinueRibbon from "../ui/ContinueRibbon.svelte";
  import WorkAbout from "../ui/WorkAbout.svelte";
  import { peekCoverHue, resolveCoverHue } from "../../lib/ui/coverHue";

  type Props = {
    title: string;
    author: string;
    coverSrc: string | null;
    started?: boolean;
    eyebrow: string;
    /** Share read, 0 to 1; null when there is nothing to count. */
    progress?: number | null;
    genres?: readonly string[];
    synopsis?: string;
    detail: string;
    alsoReading: LibraryAlsoReadingItem[];
    onResume: () => void;
    onDetails: () => void;
    /** What the work's ⋯ offers. The cover already opens the details, so they are not listed again. */
    moreItems?: MenuEntry[];
  };

  let { title, author, coverSrc, started = true, eyebrow, progress = null, genres = [], synopsis = "", detail, alsoReading, onResume, onDetails, moreItems = [] }: Props = $props();
  const readLabel = $derived(started ? $_("home_continueReading") : $_("detail_actions_startReading"));
  // The work's ⋯ opens the shared library menu, so it reads like the cover's own.
  let moreTrigger = $state<HTMLButtonElement>();
  let moreAt = $state<{ x: number; y: number } | null>(null);

  function toggleMore(event: MouseEvent) {
    if (moreAt) {
      moreAt = null;
      return;
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    moreAt = { x: rect.left, y: rect.bottom + 6 };
  }
  let heroSectionEl = $state<HTMLElement | null>(null);
  let heroCoverEl = $state<HTMLDivElement | null>(null);
  let heroHue = $state<number>(293);

  $effect(() => {
    if (!coverSrc) {
      heroHue = 293;
      return;
    }
    heroHue = peekCoverHue(coverSrc, title);
    let cancelled = false;
    void resolveCoverHue(coverSrc, title).then((hue) => {
      if (!cancelled) heroHue = hue;
    });
    return () => {
      cancelled = true;
    };
  });
</script>

<section
  class="feature ep-cover-lit"
  aria-label={readLabel}
  bind:this={heroSectionEl}
  style={`--ep-lit-hue: ${heroHue};`}
>
  <CoverLight src={coverSrc ?? ""} target={heroCoverEl} container={heroSectionEl} />
  <div class="feature-cover-wrap" bind:this={heroCoverEl}>
    <button type="button" class="feature-cover-open" aria-label={`${$_("browse_preview_openDetails")}: ${title}`} title={$_("browse_preview_openDetails")} onclick={onDetails}>
      <Cover src={coverSrc} alt="" size="hero" className="feature-cover" read={progress} />
    </button>
  </div>

  <div class="feature-info">
    <h1>{title}</h1>
    {#if author}<p class="feature-author">{author}</p>{/if}
    <WorkAbout {genres} {synopsis} />
    <div class="feature-action-row">
      <ContinueRibbon {eyebrow} {detail} resuming={started} actionLabel={readLabel} onAction={onResume}>
        {#snippet afterAction()}
          {#if moreItems.length > 0}
            <div class="feature-links">
              <button type="button" bind:this={moreTrigger} class="feature-more" aria-label={$_("library.hero.moreFor", { title })} title={$_("ui_more")} aria-haspopup="menu" aria-expanded={moreAt !== null} onclick={toggleMore}>
                <DotsThree size={20} weight="bold" aria-hidden="true" />
              </button>
              {#if moreAt}
                <ContextMenu trigger={moreTrigger} label={$_("library.hero.moreActionsFor", { title })} x={moreAt.x} y={moreAt.y} items={moreItems} onClose={() => (moreAt = null)} />
              {/if}
            </div>
          {/if}
        {/snippet}
      </ContinueRibbon>
    </div>
  </div>

  {#if alsoReading.length > 0}
    <aside class="also-reading" aria-label={$_("library.hero.alsoReading")}>
      <p class="also-heading">{$_("library.hero.alsoReading")}</p>
      {#each alsoReading as item (item.id)}
        <button type="button" class="also-row" onclick={item.onOpen}>
          <Cover src={item.coverSrc} alt="" size="sm" className="also-cover" />
          <span class="also-copy">
            <span class="also-title">{item.title}</span>
            <span class="also-meta">
              <span class="also-chapter">{item.chapterLabel}</span>
              {#if item.unreadLabel}<span class="also-new">{item.unreadLabel}</span>{/if}
            </span>
          </span>
        </button>
      {/each}
    </aside>
  {/if}
</section>

<style>
  .feature {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 32px;
    min-width: 0;
    padding: 0 var(--library-shell-padding-x, 40px) 0;
  }

  .feature-cover-wrap {
    position: relative;
    z-index: 1;
    flex: 0 0 152px;
    width: 152px;
    height: 228px;
  }

  .feature-cover-open {
    display: block;
    width: 100%;
    height: 100%;
    padding: 0;
    border-radius: var(--ep-radius-cover);
    background: transparent;
    cursor: pointer;
  }

  .feature-cover-open:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 2px;
  }

  :global(.ep-cover.feature-cover) {
    width: 100%;
    height: 100%;
    border-radius: var(--ep-radius-cover);
    box-shadow: var(--ep-lit-shadow);
  }

  .feature-info {
    position: relative;
    z-index: 1;
    display: flex;
    min-width: 0;
    min-height: 228px;
    flex: 1 1 auto;
    flex-direction: column;
  }

  .feature-info h1 {
    margin: 0;
    width: fit-content;
    max-width: 100%;
    background: var(--ep-lit-title);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    font-family: var(--ep-font-display);
    font-size: 38px;
    font-weight: 500;
    line-height: 42px;
    letter-spacing: -0.022em;
    text-wrap: balance;
  }

  .feature-author {
    margin: 6px 0 0;
    color: var(--ep-ink-2);
    font-family: var(--ep-font-display);
    font-size: 16px;
    font-style: italic;
    line-height: 22px;
  }

  .feature-action-row {
    margin-top: 22px;
  }

  /* With a synopsis the column is as tall as the cover: the title at its top, the way back in at its foot. */
  .feature-info:has(:global(.ep-about__text)) .feature-action-row {
    margin-top: auto;
    padding-top: 14px;
  }

  /* Here most titles take two lines. */
  @container canvas (max-width: 1100px) {
    .feature-info { --ep-about-lines: 2; }
  }

  .feature-links {
    display: inline-flex;
    flex: none;
    position: relative;
  }

  .feature-more {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border-radius: var(--ep-radius-sm);
    color: var(--ep-ink-2);
    background: transparent;
    transition: color 120ms var(--ep-ease-out), background-color 120ms var(--ep-ease-out);
  }

  .feature-more:hover,
  .feature-more[aria-expanded="true"] { color: var(--ep-ink-1); background: var(--ep-hover); }

  .feature-more:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 3px;
    border-radius: var(--ep-radius-sm);
  }


  .also-reading {
    display: flex;
    flex: 0 0 clamp(240px, 24cqw, 320px);
    flex-direction: column;
    min-width: 0;
  }

  .also-heading {
    margin: 0 0 8px;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 400;
    line-height: 16px;
  }

  .also-row {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 62px;
    min-width: 0;
    padding: 0 8px;
    margin: 0 -8px;
    border-radius: 10px;
    color: var(--ep-ink-1);
    text-align: left;
    background: transparent;
  }

  :global(.ep-cover.also-cover) {
    flex: none;
    width: 34px;
    height: 51px;
    border-radius: 4px;
  }

  .also-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .also-title,
  .also-chapter { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .also-title { color: var(--ep-ink-1); font-size: 13px; font-weight: 500; line-height: 18px; }
  .also-meta { display: flex; align-items: baseline; gap: 0.5em; color: var(--ep-ink-2); font-size: 12px; line-height: 16px; }
  .also-new { flex: none; white-space: nowrap; color: var(--ep-accent); font-weight: 500; }

  .also-row:hover .also-title { color: var(--ep-accent); }
  .also-row:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: var(--ep-radius-sm); }

  @container canvas (width < 900px) {
    .also-reading { display: none; }
  }

  @media (max-width: 560px) {
    .feature { gap: 18px; padding-inline: 18px; }
    .feature-cover-wrap { flex-basis: 88px; width: 88px; height: 132px; }
    .feature-info h1 { font-size: 26px; line-height: 30px; }
    .feature-action-row { align-items: flex-start; flex-direction: column; gap: 3px; }
  }
</style>
