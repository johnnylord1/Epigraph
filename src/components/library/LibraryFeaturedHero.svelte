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
  import Cover from "../ui/Cover.svelte";
  import CoverLight from "../ui/CoverLight.svelte";
  import ContinueRibbon from "../ui/ContinueRibbon.svelte";
  import { peekCoverHue, resolveCoverHue } from "../../lib/ui/coverHue";

  type Props = {
    title: string;
    author: string;
    coverSrc: string | null;
    eyebrow: string;
    detail: string;
    alsoReading: LibraryAlsoReadingItem[];
    onResume: () => void;
    onDetails: () => void;
    onMore: () => void;
    onRemove?: () => void;
  };

  let { title, author, coverSrc, eyebrow, detail, alsoReading, onResume, onDetails, onMore, onRemove }: Props = $props();
  let moreOpen = $state(false);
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
  aria-label={$_("home_continueReading")}
  bind:this={heroSectionEl}
  style={`--ep-lit-hue: ${heroHue};`}
>
  <CoverLight src={coverSrc ?? ""} target={heroCoverEl} container={heroSectionEl} />
  <div class="feature-cover-wrap" bind:this={heroCoverEl}>
    <Cover src={coverSrc} alt={title} size="hero" className="feature-cover" />
  </div>

  <div class="feature-info">
    <h1>{title}</h1>
    {#if author}<p class="feature-author">{author}</p>{/if}
    <div class="feature-action-row">
      <ContinueRibbon {eyebrow} {detail} actionLabel={$_("home_continueReading")} onAction={onResume}>
        {#snippet afterAction()}
          <div class="feature-links">
            <button type="button" class="feature-link" onclick={onDetails}>{$_("syncd_modal_details")}</button>
            <button type="button" class="feature-more" aria-label={$_("library.hero.moreFor", { title })} title={$_("ui_more")} aria-expanded={moreOpen} onclick={() => { moreOpen = !moreOpen; onMore(); }}>
              <DotsThree size={17} weight="bold" aria-hidden="true" />
            </button>
            {#if moreOpen}
              <div class="feature-menu" role="menu" aria-label={$_("library.hero.moreActionsFor", { title })}>
                <button type="button" role="menuitem" onclick={() => { moreOpen = false; onDetails(); }}>{$_("browse_preview_openDetails")}</button>
                {#if onRemove}<button type="button" role="menuitem" class="feature-menu-remove" onclick={() => { moreOpen = false; onRemove?.(); }}>{$_("ui_removeFromLibrary")}</button>{/if}
              </div>
            {/if}
          </div>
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
    align-items: flex-end;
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

  :global(.ep-cover.feature-cover) {
    width: 100%;
    height: 100%;
    border-radius: var(--ep-radius-cover);
    box-shadow: var(--ep-lit-shadow);
  }

  .feature-info {
    position: relative;
    z-index: 1;
    min-width: 0;
    flex: 1 1 auto;
    padding-bottom: 4px;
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

  /* library.html keeps the full-size ribbon at every window size, so the hero pins it here
     instead of taking the smaller root tokens used below 960x680. */
  .feature-action-row {
    --ep-rib-pad: 20px;
    --ep-rib-detail-size: 17px;
    --ep-rib-go-size: 19.5px;
    --ep-rib-go-gap: 12px;
    display: flex;
    align-items: flex-end;
    justify-content: flex-start;
    gap: 22px;
    margin-top: 22px;
  }

  .feature-action-row :global(.ep-rib) {
    min-width: 0;
  }

  /* Details sits on the action's baseline (the action has a 9px underline band below its text);
     the 30px More target starts 10px after Details, as in library.html. */
  .feature-links {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex: none;
    padding-bottom: 9px;
    position: relative;
  }

  .feature-link,
  .feature-more {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    color: var(--ep-ink-2);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    transition: color 120ms var(--ep-ease-out);
  }

  .feature-more { width: 30px; height: 30px; border-radius: var(--ep-radius-sm); }

  .feature-menu {
    position: absolute;
    z-index: var(--component-library-dropdown-z-index);
    top: calc(100% + 2px);
    right: 0;
    display: flex;
    flex-direction: column;
    width: 168px;
    padding: 5px;
    border: 1px solid var(--ep-line);
    border-radius: var(--ep-radius-md);
    background: var(--ep-win-fill);
    box-shadow: var(--ep-shadow-overlay);
  }

  .feature-menu button {
    min-height: 30px;
    padding: 0 8px;
    color: var(--ep-ink-2);
    text-align: left;
    background: transparent;
    font: 500 12px/18px var(--ep-font-ui);
  }
  .feature-menu button:hover { color: var(--ep-ink-1); background: var(--ep-hover); }
  .feature-menu .feature-menu-remove { color: var(--ep-danger, var(--ep-ink-2)); }

  .feature-link:hover,
  .feature-more:hover { color: var(--ep-ink-1); }

  .feature-link:focus-visible,
  .feature-more:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 3px;
    border-radius: var(--ep-radius-sm);
  }
  .feature-menu button:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: -2px; border-radius: var(--ep-radius-sm); }

  .also-reading {
    display: flex;
    flex: 0 0 clamp(240px, 24cqw, 320px);
    flex-direction: column;
    align-self: flex-end;
    min-width: 0;
    padding-bottom: 0;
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
    transition: background-color 140ms var(--ep-ease-out);
  }

  .also-row:hover {
    background: var(--ep-hover);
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
    .feature-links { padding-left: 14px; }
  }
</style>
