<script lang="ts">
  import { _, translate } from "../../lib/i18n/runtime";
  import { onMount, type Snippet } from "svelte";
  import { BookOpen, DotsThree } from "phosphor-svelte";
  import { SERVER_READY_EVENT } from "../../lib/serverLifecycle";
  import ContinueRibbon from "../ui/ContinueRibbon.svelte";
  import CoverLight from "../ui/CoverLight.svelte";
  import { peekCoverHue, resolveCoverHue } from "../../lib/ui/coverHue";
  import { fitVerticalMenu } from "../../lib/ui/fitVerticalMenu";

  type SeriesDetailMetric = {
    label: string;
    value: string;
  };

  type Props = {
    /* A web novel lists chapters like a comic; a book keeps its own contents layout. */
    mediaKind: "manga" | "novel" | "book";
    title: string;
    subtitle?: string | null;
    coverUrl?: string | null;
    fallbackLabel?: string;
    statusLabel?: string | null;
    sourceLabel?: string | null;
    sourceLine?: string | null;
    languageLabel?: string | null;
    description?: string | null;
    tags?: string[];
    metrics?: SeriesDetailMetric[];
    /** Plain summary beside the chapter heading, used when there are no metrics to list. */
    summaryLabel?: string | null;
    progressLabel?: string | null;
    progressPercent?: number;
    progressCaption?: string | null;
    chapterHeading?: string;
    /** How far the reader is, in a few words; empty when the header beside it already says it all. */
    continueEyebrow?: string;
    /** The reader goes back to a place, so the action names its chapter. */
    continueResuming?: boolean;
    continueDetail?: string;
    continueQuote?: string;
    continueActionLabel?: string;
    onContinue?: () => void;
    loading?: boolean;
    emptyDetailsLabel?: string;
    onTagClick?: (tag: string) => void;
    /** How a tag reads on screen; clicks still pass the tag as the source wrote it. */
    tagLabel?: (tag: string) => string;
    topbarActions?: Snippet;
    primaryAction?: Snippet;
    secondaryActions?: Snippet;
    /** Gets a function that closes the menu, for an item that answers before it goes. */
    utilityActions?: Snippet<[() => void]>;
    detailsExtra?: Snippet;
    chapterControls?: Snippet;
    chapterList?: Snippet;
    chapterFooter?: Snippet;
  };

  let {
    mediaKind,
    title,
    subtitle = null,
    coverUrl = null,
    fallbackLabel = translate("home_metrics_series"),
    statusLabel = null,
    sourceLabel = null,
    sourceLine = null,
    languageLabel = null,
    description = null,
    tags = [],
    metrics = [],
    summaryLabel = null,
    progressLabel = null,
    progressPercent = 0,
    progressCaption,
    chapterHeading = translate("detail.stats.chapters"),
    continueEyebrow = "",
    continueResuming = false,
    continueDetail = "",
    continueQuote = "",
    continueActionLabel = translate("home_continue_resume"),
    onContinue,
    loading = false,
    emptyDetailsLabel = translate("detail_noExtraDetails"),
    onTagClick,
    tagLabel = (tag: string) => tag,
    topbarActions,
    primaryAction,
    secondaryActions,
    utilityActions,
    detailsExtra,
    chapterControls,
    chapterList,
    chapterFooter,
  }: Props = $props();

  function hasRealText(value: string | null | undefined) {
    if (!value?.trim()) return false;
    return !/^(unknown|source|source novel|manga series|untitled)$/i.test(value.trim());
  }

  const clampedProgress = $derived(Math.max(0, Math.min(100, progressPercent)));
  let moreOpen = $state(false);
  let moreWrap: HTMLDivElement | undefined = $state();
  let rootEl = $state<HTMLDivElement | null>(null);
  let coverFrameEl = $state<HTMLDivElement | null>(null);
  let coverHue = $state<number>(293);
  let failedCoverUrl: string | null = $state(null);
  let lastResolvedCoverUrl: string | null = $state(null);
  const resolvedCoverUrl = $derived(coverUrl?.trim() || null);
  const canShowCover = $derived(Boolean(resolvedCoverUrl && failedCoverUrl !== resolvedCoverUrl));
  const visibleTags = $derived.by(() => {
    const values = tags.filter((value): value is string => hasRealText(value));
    return [...new Set(values.map((value) => value.trim()))].slice(0, 12);
  });
  const titleText = $derived(title?.trim() || $_("ui_untitled"));
  const subtitleText = $derived(hasRealText(subtitle) ? subtitle!.trim() : null);
  const sourceNameText = $derived(hasRealText(sourceLabel) ? sourceLabel!.trim() : hasRealText(languageLabel) ? languageLabel!.trim() : null);
  const sourceLineText = $derived.by(() => {
    if (mediaKind === "manga") {
      return [translate("common_comics"), statusLabel, sourceNameText].filter(hasRealText).join(" · ") || null;
    }
    return hasRealText(sourceLine)
      ? sourceLine!.trim()
      : sourceNameText
        ? translate("detail_kindSourceLine", { kind: translate("ui_novel"), source: sourceNameText })
        : null;
  });
  const chapterSummary = $derived(summaryLabel?.trim() ?? "");
  const descriptionText = $derived(description?.trim() ?? "");
  let descriptionExpanded = $state(false);
  // The synopsis clamps at 4 lines beside the work and 8 in the wide About column, so measure it;
  // the length guess only stands until there is a layout to measure.
  let measuredClamp = $state<boolean | null>(null);
  const descriptionClamped = $derived(measuredClamp ?? descriptionText.length > 220);

  function watchDescriptionClamp(node: HTMLElement) {
    void descriptionText;
    const check = () => {
      if (node.classList.contains("expanded") || node.clientHeight === 0) return;
      measuredClamp = node.scrollHeight > node.clientHeight + 1;
    };
    if (typeof ResizeObserver === "undefined") {
      check();
      return;
    }
    // Reports once before the first paint, when the layout is ready; measuring here would force one.
    const observer = new ResizeObserver(check);
    observer.observe(node);
    return () => observer.disconnect();
  }

  $effect(() => {
    const current = resolvedCoverUrl;
    if (current === lastResolvedCoverUrl) return;
    lastResolvedCoverUrl = current;
    failedCoverUrl = null;
  });

  $effect(() => {
    const url = resolvedCoverUrl;
    if (!url) {
      coverHue = 293;
      return;
    }
    coverHue = peekCoverHue(url, titleText);
    let cancelled = false;
    void resolveCoverHue(url, titleText).then((hue) => {
      if (!cancelled) coverHue = hue;
    });
    return () => { cancelled = true; };
  });

  onMount(() => {
    const retryCover = () => {
      if (resolvedCoverUrl && failedCoverUrl === resolvedCoverUrl) failedCoverUrl = null;
    };
    window.addEventListener(SERVER_READY_EVENT, retryCover);
    return () => window.removeEventListener(SERVER_READY_EVENT, retryCover);
  });

  function closeMore() {
    moreOpen = false;
  }

  function closeMoreOnOutsideClick(event: MouseEvent) {
    if (moreOpen && moreWrap && !moreWrap.contains(event.target as Node)) moreOpen = false;
  }

  function closeMoreOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") moreOpen = false;
  }
</script>

<svelte:window onclick={closeMoreOnOutsideClick} onkeydown={closeMoreOnEscape} />

<div class="series-v3-root detail-focus ep-cover-lit" data-media-kind={mediaKind} bind:this={rootEl} style={`--ep-lit-hue: ${coverHue};`}>
  <CoverLight src={canShowCover ? (resolvedCoverUrl ?? "") : ""} target={coverFrameEl} container={rootEl} />
  <div class="scroll-surface">
    <div class="detail-focus-grid">
      <section class="focus-work" aria-label={titleText}>
        <div class="focus-work-head">
          <div class="focus-cover-frame" bind:this={coverFrameEl}>
            {#if canShowCover}
              <img
                class="focus-cover"
                src={resolvedCoverUrl}
                alt={titleText}
                loading="eager"
                decoding="async"
                onerror={() => { failedCoverUrl = resolvedCoverUrl; }}
              />
            {:else}
              <div class="focus-cover-fallback">
                <BookOpen size={32} weight="duotone" aria-hidden="true" />
                <span>{fallbackLabel}</span>
              </div>
            {/if}
          </div>

          <div class="focus-work-copy">
            {#if loading}
              <div class="skeleton-title" aria-hidden="true"></div>
              <div class="skeleton-line" aria-hidden="true"></div>
            {:else}
              <h1 class="ep-work-title">{titleText}</h1>
              {#if subtitleText}<p class="focus-subtitle ep-author-italic">{subtitleText}</p>{/if}
            {/if}
            {#if sourceLineText}<p class="focus-source">{sourceLineText}</p>{/if}

            <div class="focus-action-row">
              <div class="focus-secondary-actions">{@render secondaryActions?.()}</div>
              <div class="focus-more-wrap" bind:this={moreWrap}>
                <button class="focus-more-trigger ep-ib" type="button" aria-label={$_("ui_more")} title={$_("ui_more")} aria-expanded={moreOpen} aria-haspopup="true" onclick={() => moreOpen = !moreOpen}>
                  <DotsThree size={14} weight="bold" aria-hidden="true" />
                </button>
                {#if moreOpen}
                  <div class="focus-more-menu" role="group" aria-label={$_("ui_more")} {@attach fitVerticalMenu}>
                    {@render topbarActions?.()}
                    {@render utilityActions?.(closeMore)}
                  </div>
                {/if}
              </div>
            </div>

            {#if onContinue}
              <ContinueRibbon
                eyebrow={continueEyebrow}
                resuming={continueResuming}
                detail={continueDetail}
                quote={continueQuote}
                actionLabel={continueActionLabel}
                onAction={onContinue}
                className="focus-ribbon"
              />
            {:else}
              {@render primaryAction?.()}
            {/if}
          </div>
        </div>
      </section>

      <aside class="focus-about" role="region" aria-label={$_("ui_about")}>
        <h2 class="ep-h2">{$_("ui_about")}</h2>
        {#if descriptionText}
          <p class="focus-description" class:expanded={descriptionExpanded} {@attach watchDescriptionClamp}>{descriptionText}</p>
          {#if descriptionClamped || descriptionExpanded}
            <button class="focus-description-more ep-link" type="button" aria-expanded={descriptionExpanded} onclick={() => descriptionExpanded = !descriptionExpanded}>
              {descriptionExpanded ? $_("ui_showLess") : $_("ui_showMore")}
            </button>
          {/if}
        {:else if emptyDetailsLabel}
          <p class="focus-description focus-description-empty">{emptyDetailsLabel}</p>
        {/if}
        {#if visibleTags.length}
          <div class="focus-tags" aria-label={$_("ui_genres")}>
            {#each visibleTags as tag, index (tag)}
              {#if index > 0}<span aria-hidden="true">, </span>{/if}
              {#if onTagClick}
                <button class="focus-tag ep-link" type="button" onclick={() => onTagClick(tag)}>{tagLabel(tag)}</button>
              {:else}
                <span class="focus-tag">{tagLabel(tag)}</span>
              {/if}
            {/each}
          </div>
        {/if}
        {@render detailsExtra?.()}
      </aside>

      <section class="focus-chapters" aria-label={chapterHeading}>
        <header class="focus-chapters-head">
          <div class="focus-chapters-title">
            <h2 class="ep-h2">{chapterHeading}</h2>
            {#if metrics.length}
              <p class="focus-chapter-summary">
                {#each metrics as metric, index (metric.label)}
                  {#if index > 0}<span aria-hidden="true">{" · "}</span>{/if}
                  {#if index === 0}
                    <span>{metric.value}</span>
                  {:else if index === 1}
                    <span class="focus-chapter-summary-accent">{metric.value} {metric.label.toLocaleLowerCase()}</span>
                  {:else}
                    <span>{metric.value} {metric.label.toLocaleLowerCase()}</span>
                  {/if}
                {/each}
              </p>
            {:else if chapterSummary}
              <p class="focus-chapter-summary">{chapterSummary}</p>
            {/if}
          </div>
          <div class="focus-chapter-controls">{@render chapterControls?.()}</div>
        </header>
        {#if progressLabel}
          <div class="focus-progress" aria-label={progressLabel}>
            <span class="focus-progress-percent">{Math.round(clampedProgress)}%</span>
            <div class="focus-progress-track" aria-hidden="true"><span style={`width: ${clampedProgress}%`}></span></div>
            {#if progressCaption}
              <span class="focus-progress-percent">{progressCaption}</span>
            {/if}
          </div>
        {/if}
        <div class="chapter-body">{@render chapterList?.()}</div>
        {@render chapterFooter?.()}
      </section>
    </div>
  </div>
</div>

<style>
  .series-v3-root {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    --series-bg: var(--component-detail-bg);
    --series-bg-top: var(--component-detail-bg-top);
    --series-surface-lowest: var(--component-detail-surface-lowest);
    --series-surface-low: var(--component-detail-surface-low);
    --series-surface: var(--component-detail-surface);
    --series-surface-high: var(--component-detail-surface-high);
    --series-outline: var(--component-detail-outline);
    --series-text: var(--component-detail-text);
    --series-muted: var(--component-detail-muted);
    --series-muted-soft: var(--component-detail-muted-soft);
    --series-muted-faint: var(--component-detail-muted-faint);
    --series-primary: var(--component-detail-primary);
    --series-primary-strong: var(--component-detail-primary-strong);
    --series-primary-container: var(--component-detail-primary-container);
    --series-on-primary: var(--component-detail-on-primary);
    --series-primary-soft: var(--component-detail-primary-soft);
    --series-primary-border: var(--component-detail-primary-border);
    --series-line: var(--component-detail-line);
    color: var(--series-text);
    font-family: var(--component-detail-series-v3-root-font-family);
    background: var(--component-detail-series-v3-root-background);
    animation: fadeIn 0.14s ease both;
  }

  .n-topbar {
    position: sticky;
    top: 0;
    z-index: var(--component-detail-n-topbar-z-index);
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--component-detail-topbar-height);
    padding: 0 28px;
    border-bottom: 1px solid transparent;
    border-image: var(--component-detail-n-topbar-border-image);
    background: var(--component-detail-n-topbar-background);
    backdrop-filter: var(--component-detail-n-topbar-blur);
    box-shadow: var(--component-detail-n-topbar-box-shadow);
  }

  .n-topbar::before {
    position: absolute;
    inset: 0;
    content: "";
    pointer-events: none;
    background: var(--component-detail-n-topbar-background-2);
  }

  .n-topbar > * {
    position: relative;
    z-index: var(--component-detail-n-topbar-z-index-2);
  }

  .n-topbar-left,
  .n-topbar-right,
  .crumbs {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .n-topbar-right {
    justify-content: flex-end;
    gap: 6px;
  }

  .series-v3-root .n-topbar-right :global(.series-icon) {
    width: var(--component-detail-hud-control-size) !important;
    height: var(--component-detail-hud-control-size);
    min-height: var(--component-detail-hud-control-size);
    padding: 0 !important;
    border-radius: var(--component-detail-series-v3-root-n-topbar-right-series-icon-border-radius) !important;
  }

  .series-v3-root .n-topbar-right :global(.series-icon svg) {
    width: var(--component-detail-hud-icon-size);
    height: var(--component-detail-hud-icon-size);
  }

  .n-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: var(--component-detail-n-icon-btn-border-radius);
    color: var(--series-muted-soft);
    background: transparent;
    cursor: pointer;
    transition: color 140ms ease, border-color 140ms ease, background 140ms ease, transform 160ms ease, box-shadow 160ms ease;
    -webkit-app-region: no-drag;
  }

  .n-icon-btn:hover {
    color: var(--series-text);
    background: var(--component-detail-n-icon-btn-background);
    transform: none;
    box-shadow: none;
  }

  .crumbs {
    max-width: min(52vw, 560px);
    color: var(--series-muted-soft);
    font-size: 13px;
    letter-spacing: 0.02em;
  }

  .crumbs strong {
    min-width: 0;
    overflow: hidden;
    color: var(--series-text);
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .crumb-sep {
    opacity: var(--component-detail-crumb-sep-opacity);
  }

  .scroll-surface {
    flex: 1;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    background: var(--component-detail-scroll-surface-background);
  }

  .hero {
    position: relative;
    overflow: hidden;
    padding: 28px 40px 24px;
    background: var(--component-detail-hero-background);
    box-shadow: var(--component-detail-hero-box-shadow);
  }

  .hero-backdrop {
    position: absolute;
    inset: 0;
    z-index: var(--component-detail-hero-backdrop-z-index);
    background-position: center 20%;
    background-size: cover;
    opacity: var(--component-detail-hero-backdrop-opacity);
    filter: blur(52px) brightness(0.42) saturate(1.15);
    transform: scale(1.25);
  }

  .hero-backdrop::after {
    position: absolute;
    inset: 0;
    content: "";
    background: var(--component-detail-hero-backdrop-background);
  }

  .hero-backdrop--empty {
    background: var(--component-detail-hero-backdrop-empty-background);
    filter: none;
    transform: none;
  }

  .hero-content {
    position: relative;
    z-index: var(--component-detail-hero-content-z-index);
    display: grid;
    grid-template-columns: 176px minmax(0, 1fr);
    gap: 32px;
    align-items: flex-start;
    max-width: 980px;
  }

  .cover-frame {
    aspect-ratio: 2 / 3;
    overflow: hidden;
    border: var(--component-detail-cover-frame-border);
    border-radius: var(--component-detail-cover-frame-border-radius);
    background: var(--series-surface);
    box-shadow: var(--component-detail-cover-frame-box-shadow);
  }

  .cover,
  .cover-fallback {
    width: 100%;
    height: 100%;
  }

  .cover {
    display: block;
    object-fit: cover;
  }

  .cover-fallback {
    display: grid;
    place-items: center;
    align-content: center;
    gap: 8px;
    color: var(--series-muted-soft);
    font-size: 13px;
    text-transform: none;
    letter-spacing: 0;
  }

  .hero-meta {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    padding-bottom: 2px;
  }

  .source-line,
  .tags,
  .metric-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }

  .source-line {
    margin: 0 0 2px;
    color: var(--series-primary-strong);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0;
    line-height: 1;
    text-transform: none;
  }

  .tag {
    border: var(--component-detail-tag-border);
    border-radius: var(--component-detail-tag-border-radius);
    background: var(--component-detail-tag-background);
    color: var(--component-detail-tag-color);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0;
    text-transform: none;
  }

  .tag {
    padding: 5px 10px;
    cursor: pointer;
  }

  .tag:hover {
    color: var(--series-text);
    border-color: var(--series-primary-border);
  }

  .tag-strong {
    color: var(--series-primary-strong);
    border-color: var(--series-primary-border);
    background: var(--series-primary-soft);
  }

  h1 {
    margin: 2px 0 0;
    color: var(--series-text);
    font-size: clamp(30px, 3.2vw, 35px);
    font-weight: 800;
    line-height: 1.08;
    letter-spacing: 0;
    overflow-wrap: anywhere;
  }

  .subtitle,
  .description {
    margin: 0;
    color: var(--series-muted-soft);
    line-height: 1.55;
  }

  .subtitle {
    font-size: 15px;
  }

  .description {
    max-width: 680px;
    display: -webkit-box;
    overflow: hidden;
    font-size: 13px;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .metric-strip {
    align-items: center;
    gap: 0;
  }

  .metric {
    min-width: 0;
    padding: 0 18px 0 0;
    border: 0;
    border-radius: var(--component-detail-metric-border-radius);
    background: transparent;
  }

  .metric + .metric {
    padding-left: 18px;
    border-left: var(--component-detail-metric-metric-border-left);
  }

  .metric span,
  .detail-label {
    display: block;
    margin-bottom: 4px;
    color: var(--series-muted-faint);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .metric strong {
    color: var(--series-text);
    font-size: 15px;
    font-weight: 800;
  }

  .progress-block {
    width: min(420px, 100%);
    margin-top: 2px;
  }

  .progress-head {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 6px;
    color: var(--series-muted-soft);
    font-size: 12px;
    letter-spacing: 0.04em;
  }

  .progress-head strong {
    color: var(--series-primary-strong);
  }

  .progress-track {
    height: 4px;
    overflow: hidden;
    border-radius: var(--component-detail-progress-track-border-radius);
    background: var(--component-detail-progress-track-background);
  }

  .progress-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--component-detail-progress-fill-background);
  }

  .action-band {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 12px 40px;
    border-top: 0;
    border-bottom: 0;
    background: var(--component-detail-action-band-background);
    box-shadow: var(--component-detail-action-band-box-shadow);
  }

  .action-left,
  .primary-slot,
  .secondary-slot,
  .utility-slot {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .action-left {
    gap: 10px;
  }

  .details-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--component-detail-hud-control-size);
    height: var(--component-detail-hud-control-size);
    padding: 0;
    border: 0;
    border-radius: var(--component-detail-details-toggle-border-radius);
    color: var(--series-muted-soft);
    background: transparent;
    cursor: pointer;
    font-size: 12px;
    font-weight: 700;
    transition: color 150ms ease, border-color 150ms ease, background 150ms ease, transform 150ms ease, box-shadow 150ms ease;
  }

  .series-v3-root .action-band :global(.series-action),
  .series-v3-root .action-band :global(.series-utility) {
    min-height: var(--component-detail-hud-action-min-height);
    padding-inline: var(--component-detail-hud-action-padding-inline);
    font-size: var(--component-detail-hud-action-font-size);
  }

  .series-v3-root .action-band :global(.series-action.series-icon-action),
  .series-v3-root .action-band :global(.series-utility.series-icon-action) {
    width: var(--component-detail-hud-control-size) !important;
    height: var(--component-detail-hud-control-size);
    min-height: var(--component-detail-hud-control-size);
  }

  .action-band :global(svg),
  .details-toggle :global(svg) {
    width: var(--component-detail-hud-icon-size);
    height: var(--component-detail-hud-icon-size);
  }

  .details-toggle:hover,
  .details-toggle.is-open {
    color: var(--series-primary-strong);
    background: var(--component-detail-details-toggle-is-open-background);
    transform: translateY(-1px);
    box-shadow: var(--component-detail-details-toggle-is-open-box-shadow);
  }

  .details-toggle:active { box-shadow: none; }

  .details-drawer {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(260px, 0.7fr);
    gap: 18px;
    padding: 18px 40px;
    border-bottom: var(--component-detail-details-drawer-border-bottom);
    background: var(--component-detail-details-drawer-background);
  }

  .detail-card {
    min-width: 0;
    padding: 15px 16px;
    border: var(--component-detail-detail-card-border);
    border-radius: var(--component-detail-detail-card-border-radius);
    background: var(--component-detail-detail-card-background);
  }

  .detail-card p {
    margin: 0;
    color: var(--component-detail-detail-card-p-color);
    font-size: 14px;
    line-height: 1.62;
  }

  .chapters-panel {
    position: relative;
    min-height: 360px;
    overflow: visible;
    background: var(--component-detail-chapters-panel-background);
    box-shadow: var(--component-detail-chapters-panel-box-shadow);
  }

  .chapters-panel::before {
    position: absolute;
    inset: 0;
    pointer-events: none;
    content: "";
    background: var(--component-detail-chapters-panel-background-2);
  }

  .chapters-panel > * {
    position: relative;
    z-index: var(--component-detail-chapters-panel-z-index);
  }

  .chapter-toolbar {
    position: relative;
    z-index: var(--component-detail-chapter-toolbar-z-index);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 10px 40px 12px;
    border-bottom: 0;
    background: transparent;
    box-shadow: var(--component-detail-chapter-toolbar-box-shadow);
  }

  .chapter-body {
    position: relative;
    z-index: var(--component-detail-chapter-body-z-index);
    min-height: 260px;
    background: transparent;
  }

  .series-v3-root :global(.read-btn.v3-primary),
  .series-v3-root :global(.series-primary),
  .series-v3-root :global(.library-btn.v3-action),
  .series-v3-root :global(.series-action),
  .series-v3-root :global(.utility-btn.v3-action),
  .series-v3-root :global(.series-utility),
  .series-v3-root :global(.icon-btn),
  .series-v3-root :global(.series-icon),
  .series-v3-root :global(.sort-btn),
  .series-v3-root :global(.series-toolbar-btn),
  .series-v3-root :global(.sel-action-btn),
  .series-v3-root :global(.series-select-btn),
  .series-v3-root :global(.series-page-btn),
  .series-v3-root :global(.page-btn) {
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: auto !important;
    min-width: 0;
    min-height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--component-detail-series-v3-root-page-btn-border-radius) !important;
    color: var(--series-muted);
    background: transparent;
    box-shadow: none;
    font: var(--component-detail-series-v3-root-page-btn-font);
    letter-spacing: 0;
    text-transform: none;
    white-space: nowrap;
    cursor: pointer;
    transform: translateY(0) scale(1);
    transition:
      background 220ms ease,
      border-color 220ms ease,
      color 220ms ease,
      opacity 220ms ease,
      transform 450ms var(--ui-spring),
      box-shadow 220ms ease;
  }

  .series-v3-root :global(.read-btn.v3-primary),
  .series-v3-root :global(.series-primary) {
    min-width: 186px;
    min-height: 40px;
    padding: 0 20px;
    border-radius: var(--component-detail-series-v3-root-series-primary-border-radius) !important;
    color: var(--series-on-primary) !important;
    border-color: transparent !important;
    background: var(--component-detail-series-v3-root-series-primary-background) !important;
    box-shadow: var(--component-detail-series-v3-root-series-primary-box-shadow);
    font-size: 12px;
  }

  .series-v3-root :global(.library-btn.v3-action.active),
  .series-v3-root :global(.series-action.active),
  .series-v3-root :global(.utility-btn.v3-action.active),
  .series-v3-root :global(.series-utility.active),
  .series-v3-root :global(.icon-btn.active),
  .series-v3-root :global(.series-icon.active),
  .series-v3-root :global(.series-toolbar-btn.active),
  .series-v3-root :global(.sort-btn-active) {
    color: var(--series-primary);
    border-color: var(--series-primary-border);
    background: var(--series-primary-soft);
  }

  .series-v3-root :global(.series-utility:not(.series-icon-action)),
  .series-v3-root :global(.series-action:not(.series-icon-action)),
  .series-v3-root :global(.series-select-btn),
  .series-v3-root :global(.series-page-btn) {
    background: transparent;
    border-color: transparent;
  }

  .series-v3-root :global(.series-toolbar-btn) {
    min-height: 32px;
    padding: 0 12px;
    border-radius: var(--component-detail-series-v3-root-series-toolbar-btn-border-radius) !important;
    font-size: 11px;
    letter-spacing: 0.06em;
    color: var(--series-muted);
    border-color: transparent;
    background: transparent;
  }

  .series-v3-root :global(.static-control) {
    background: var(--component-detail-series-v3-root-static-control-background);
  }

  .series-v3-root :global(.library-btn.v3-action.v3-icon-action),
  .series-v3-root :global(.series-action.series-icon-action),
  .series-v3-root :global(.utility-btn.v3-action.v3-icon-action),
  .series-v3-root :global(.series-utility.series-icon-action),
  .series-v3-root :global(.series-icon.series-icon-action),
  .series-v3-root :global(.icon-btn.v3-icon-action) {
    width: 40px !important;
    height: 40px;
    min-height: 40px;
    padding: 0 !important;
    border-radius: var(--component-detail-series-v3-root-icon-btn-v3-icon-action-border-radius) !important;
    background: transparent;
  }

  .series-v3-root :global(.series-action.series-icon-action.active),
  .series-v3-root :global(.series-utility.series-icon-action.active),
  .series-v3-root :global(.series-icon.series-icon-action.active),
  .series-v3-root :global(.icon-btn.v3-icon-action.active) {
    color: var(--series-primary-container);
    background: var(--component-detail-icon-btn-v3-icon-action-active-background);
  }

  .series-v3-root :global(.read-btn.v3-primary:hover:not(:disabled)),
  .series-v3-root :global(.series-primary:hover:not(:disabled)),
  .series-v3-root :global(.library-btn.v3-action:hover:not(:disabled)),
  .series-v3-root :global(.series-action:hover:not(:disabled)),
  .series-v3-root :global(.utility-btn.v3-action:hover:not(:disabled)),
  .series-v3-root :global(.series-utility:hover:not(:disabled)),
  .series-v3-root :global(.icon-btn:hover:not(:disabled)),
  .series-v3-root :global(.series-icon:hover:not(:disabled)),
  .series-v3-root :global(.sort-btn:hover:not(:disabled)),
  .series-v3-root :global(.series-toolbar-btn:hover:not(:disabled)),
  .series-v3-root :global(.series-select-btn:hover:not(:disabled)),
  .series-v3-root :global(.page-btn:hover:not(:disabled)) {
    color: var(--series-text);
    border-color: transparent;
    background: var(--component-detail-series-v3-root-page-btn-background);
    opacity: var(--component-detail-series-v3-root-page-btn-opacity);
    transform: translateY(0);
    box-shadow: none;
  }

  .series-v3-root :global(.read-btn.v3-primary:hover:not(:disabled)),
  .series-v3-root :global(.series-primary:hover:not(:disabled)) {
    color: var(--series-on-primary) !important;
    border-color: transparent !important;
    background: var(--component-detail-series-v3-root-series-primary-background-2) !important;
    box-shadow: var(--component-detail-series-v3-root-series-primary-box-shadow-2);
  }

  .series-v3-root :global(.read-btn.v3-primary:active:not(:disabled)),
  .series-v3-root :global(.series-primary:active:not(:disabled)),
  .series-v3-root :global(.library-btn.v3-action:active:not(:disabled)),
  .series-v3-root :global(.series-action:active:not(:disabled)),
  .series-v3-root :global(.utility-btn.v3-action:active:not(:disabled)),
  .series-v3-root :global(.series-utility:active:not(:disabled)),
  .series-v3-root :global(.icon-btn:active:not(:disabled)),
  .series-v3-root :global(.series-icon:active:not(:disabled)),
  .series-v3-root :global(.sort-btn:active:not(:disabled)),
  .series-v3-root :global(.series-toolbar-btn:active:not(:disabled)),
  .series-v3-root :global(.series-select-btn:active:not(:disabled)),
  .series-v3-root :global(.page-btn:active:not(:disabled)),
  .series-v3-root :global(.series-page-btn:active:not(:disabled)) { box-shadow: none; }

  .series-v3-root :global(.series-primary:focus-visible),
  .series-v3-root :global(.series-action:focus-visible),
  .series-v3-root :global(.series-utility:focus-visible),
  .series-v3-root :global(.series-icon:focus-visible),
  .series-v3-root :global(.series-toolbar-btn:focus-visible),
  .series-v3-root :global(.series-select-btn:focus-visible),
  .series-v3-root :global(.series-page-btn:focus-visible),
  .details-toggle:focus-visible,
  .n-icon-btn:focus-visible {
    outline: var(--component-detail-n-icon-btn-outline);
    outline-offset: 2px;
  }

  .series-v3-root :global(button:disabled) {
    cursor: default;
    opacity: var(--component-detail-series-v3-root-button-opacity);
  }

  .series-v3-root :global(.icon-btn),
  .series-v3-root :global(.series-icon),
  .series-v3-root :global(.sel-action-btn),
  .series-v3-root :global(.series-select-btn) {
    width: 34px;
    padding: 0;
  }

  .series-v3-root :global(.list-header-left),
  .series-v3-root :global(.list-header-right) {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
  }

  .series-v3-root :global(.list-header-right) {
    justify-content: center;
    margin-left: auto;
    margin-right: 16px;
    width: 88px;
    flex: 0 0 88px;
  }

  .series-v3-root :global(.list-label) {
    color: var(--series-text);
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .series-v3-root :global(.list-count),
  .series-v3-root :global(.sort-meta),
  .series-v3-root :global(.control-kicker),
  .series-v3-root :global(.sel-count) {
    color: var(--series-muted-soft);
    font-size: 12px;
    letter-spacing: 0.02em;
  }

  .series-v3-root :global(.control-kicker) {
    color: var(--series-primary-strong);
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .series-v3-root :global(.view-segmented) {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 0;
    width: auto;
    height: 34px;
    padding: 3px;
    border: var(--component-detail-series-v3-root-view-segmented-border);
    border-radius: var(--component-detail-series-v3-root-view-segmented-border-radius);
    background: var(--component-detail-series-v3-root-view-segmented-background);
    overflow: hidden;
  }

  .series-v3-root :global(.view-segmented::before) {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 30px;
    height: 28px;
    border-radius: var(--component-detail-series-v3-root-view-segmented-border-radius);
    content: "";
    background: var(--series-primary);
    box-shadow: var(--component-detail-series-v3-root-view-segmented-box-shadow);
    transform: translateX(0);
    transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .series-v3-root :global(.view-segmented:has(.series-icon:nth-child(2).active)::before) {
    transform: translateX(30px);
  }

  .series-v3-root :global(.view-segmented .series-icon) {
    position: relative;
    z-index: var(--component-detail-series-v3-root-view-segmented-series-icon-z-index);
    width: 30px !important;
    min-width: 30px !important;
    height: 28px !important;
    min-height: 28px !important;
    flex: 0 0 30px;
    padding: 0 !important;
    border: 0;
    border-radius: var(--component-detail-series-v3-root-view-segmented-series-icon-border-radius) !important;
    background: transparent;
    box-shadow: none;
  }

  .series-v3-root :global(.view-segmented .series-icon.active) {
    color: var(--series-on-primary);
    background: transparent;
  }

  .series-v3-root :global(.view-segmented .series-icon:hover:not(:disabled)) {
    color: var(--series-text);
    border-color: transparent;
    background: transparent;
    transform: none;
    box-shadow: none;
  }

  .series-v3-root :global(.view-segmented .series-icon.active:hover:not(:disabled)) {
    color: var(--series-on-primary);
    background: transparent;
  }

  .series-v3-root :global(.static-control) {
    cursor: default;
  }

  .series-v3-root :global(.static-control:hover) {
    transform: none;
    box-shadow: none;
  }

  .series-v3-root :global(.sort-wrap),
  .series-v3-root :global(.fp-wrap),
  .series-v3-root :global(.dl-wrap) {
    position: relative;
  }

  .series-v3-root :global(.sort-menu),
  .series-v3-root :global(.fp-menu) {
    position: absolute;
    z-index: var(--component-detail-series-v3-root-dl-dropdown-z-index);
    top: calc(100% + 8px);
    min-width: 210px;
    padding: 8px;
    border: var(--component-detail-series-v3-root-dl-dropdown-border);
    border-radius: var(--component-detail-series-v3-root-dl-dropdown-border-radius);
    background: var(--component-detail-series-v3-root-dl-dropdown-background);
    box-shadow: var(--component-detail-series-v3-root-dl-dropdown-box-shadow);
    backdrop-filter: var(--component-detail-popover-blur);
    animation: v3PopoverIn 140ms ease both;
    transform-origin: top left;
  }

  .series-v3-root :global(.sort-menu),
  .series-v3-root :global(.fp-menu) {
    left: 0;
  }

  .series-v3-root :global(.sort-section-label) {
    padding: 8px 10px 6px;
    color: var(--series-muted-faint);
    font: var(--component-detail-series-v3-root-sort-section-label-font);
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .series-v3-root :global(.sort-divider) {
    height: 1px;
    margin: 6px 2px;
    background: var(--component-detail-series-v3-root-sort-divider-background);
  }

  .series-v3-root :global(.sort-option) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    min-height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--component-detail-series-v3-root-sort-option-border-radius);
    color: var(--series-muted);
    background: transparent;
    font: var(--component-detail-series-v3-root-sort-option-font);
    text-align: left;
    cursor: pointer;
  }

  .series-v3-root :global(.fp-item),
  .series-v3-root :global(.fp-new) {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--component-detail-series-v3-root-fp-new-border-radius);
    color: var(--series-muted);
    background: transparent;
    font: var(--component-detail-series-v3-root-fp-new-font);
    text-align: left;
    cursor: pointer;
    transition: transform 150ms ease, background 150ms ease, color 150ms ease;
  }

  .series-v3-root :global(.fp-item:hover),
  .series-v3-root :global(.fp-item-active),
  .series-v3-root :global(.fp-new:hover) {
    color: var(--series-text);
    background: var(--component-detail-series-v3-root-fp-new-background);
  }

  .series-v3-root :global(.fp-check) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    color: var(--series-primary-strong);
    font-size: 11.5px;
    text-transform: none;
  }

  .series-v3-root :global(.fp-div) {
    height: 1px;
    margin: 6px 2px;
    background: var(--component-detail-series-v3-root-fp-div-background);
  }

  .series-v3-root :global(.fp-create) {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .series-v3-root :global(.fp-input) {
    min-width: 0;
    flex: 1;
    height: 34px;
    padding: 0 10px;
    border: var(--component-detail-series-v3-root-fp-input-border);
    border-radius: var(--component-detail-series-v3-root-fp-input-border-radius);
    color: var(--series-text);
    background: var(--component-detail-series-v3-root-fp-input-background);
    font: var(--component-detail-series-v3-root-fp-input-font);
    outline: none;
  }

  .series-v3-root :global(.fp-input:focus) {
    border-color: var(--component-detail-series-v3-root-fp-input-border-color);
    box-shadow: var(--component-detail-series-v3-root-fp-input-box-shadow);
  }

  .series-v3-root :global(.fp-confirm),
  .series-v3-root :global(.fp-cancel) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 34px;
    min-width: 34px;
    padding: 0 10px;
    border: var(--component-detail-series-v3-root-fp-cancel-border);
    border-radius: var(--component-detail-series-v3-root-fp-cancel-border-radius);
    color: var(--series-muted);
    background: var(--component-detail-series-v3-root-fp-cancel-background);
    font: var(--component-detail-series-v3-root-fp-cancel-font);
    cursor: pointer;
    transition: transform 150ms ease, background 150ms ease, color 150ms ease;
  }

  .series-v3-root :global(.fp-confirm:hover:not(:disabled)),
  .series-v3-root :global(.fp-cancel:hover) {
    color: var(--series-text);
    background: var(--component-detail-series-v3-root-fp-cancel-background-2);
  }

  .series-v3-root :global(.fp-confirm:disabled) {
    cursor: not-allowed;
    opacity: var(--component-detail-series-v3-root-fp-confirm-opacity);
  }

  .series-v3-root :global(.sort-option:hover),
  .series-v3-root :global(.sort-option.active) {
    color: var(--series-text);
    background: var(--component-detail-series-v3-root-sort-option-active-background);
  }

  @keyframes v3PopoverIn {
    from { opacity: var(--component-detail-keyframes-v3popoverin-from-opacity); transform: translateY(-4px) scale(0.985); }
    to { opacity: var(--component-detail-to-opacity); transform: translateY(0) scale(1); }
  }

  .series-v3-root :global(.v3-ch-list) {
    display: block;
    width: 100%;
    min-height: 0;
    padding: 0 40px;
  }

  .series-v3-root :global(.v3-ch-row) {
    display: grid !important;
    grid-template-columns: minmax(0, 1fr) minmax(120px, 180px) 120px 88px !important;
    align-items: center !important;
    gap: 16px !important;
    width: 100% !important;
    min-height: 56px !important;
    padding: 13px 16px !important;
    border: 0 !important;
    border-bottom: var(--component-detail-series-v3-root-v3-ch-row-border-bottom) !important;
    border-radius: var(--component-detail-series-v3-root-v3-ch-row-border-radius) !important;
    color: var(--series-text) !important;
    background: transparent !important;
    text-align: left !important;
    box-shadow: none !important;
    cursor: pointer;
  }

  .series-v3-root :global(.v3-ch-row:hover) {
    background: var(--component-detail-series-v3-root-v3-ch-row-background) !important;
  }

  .series-v3-root :global(.v3-ch-row.read) {
    opacity: var(--component-detail-series-v3-root-v3-ch-row-read-opacity);
  }

  .series-v3-root :global(.v3-ch-row:not(.read) .ch-name),
  .series-v3-root :global(.ch-name-active) {
    color: var(--series-primary-strong);
  }

  .series-v3-root :global(.v3-ch-row.ch-selected) {
    background: var(--series-primary-soft);
  }

  .series-v3-root :global(.ch-left) {
    min-width: 0;
  }

  .series-v3-root :global(.chapter-table-header) {
    display: grid !important;
    grid-template-columns: minmax(0, 1fr) minmax(120px, 180px) 120px 88px !important;
    gap: 16px !important;
    padding: 10px 16px !important;
    border-bottom: 0 !important;
    color: var(--series-muted-faint);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .series-v3-root :global(.ch-name) {
    display: block;
    overflow: hidden;
    color: var(--series-text);
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Title line of a chapter row: the name ellipsizes and a bookmark glyph, when the chapter has
     one, sits right after it in the accent colour — no label, the tooltip carries the word. */
  .series-v3-root :global(.ch-title) {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .series-v3-root :global(.ch-title .ch-name) {
    min-width: 0;
  }

  .series-v3-root :global(.ch-bookmark) {
    flex: none;
    display: inline-grid;
    place-items: center;
    color: var(--series-primary-strong);
  }

  .series-v3-root :global(.ch-meta) {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 5px;
    color: var(--series-muted-soft);
    font-size: 11px;
    letter-spacing: 0.08em;
  }

  .series-v3-root :global(.ch-meta-item) {
    color: inherit;
  }

  .series-v3-root :global(.ch-meta-item.current),
  .series-v3-root :global(.ch-meta-item.bookmarked),
  .series-v3-root :global(.ch-meta-item.unread) {
    color: var(--series-primary-strong);
  }

  .series-v3-root :global(.ch-provider),
  .series-v3-root :global(.ch-date),
  .series-v3-root :global(.ch-status) {
    display: inline-flex !important;
    align-items: center !important;
    min-width: 0;
    color: var(--component-detail-series-v3-root-ch-status-color);
    font-size: 12px;
    letter-spacing: 0.01em;
  }

  .series-v3-root :global(.ch-provider),
  .series-v3-root :global(.ch-date) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .series-v3-root :global(.ch-status),
  .series-v3-root :global(.ch-right) {
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    gap: 0;
  }

  .series-v3-root :global(.ch-status) {
    display: grid !important;
    grid-template-columns: 22px 30px 22px;
    justify-content: center !important;
    column-gap: 4px;
    width: 88px;
    justify-self: center;
  }

  .series-v3-root :global(.chapter-table-header span:last-child) {
    width: 88px;
    justify-self: center;
    text-align: center;
  }

  .series-v3-root :global(.ch-status-read),
  .series-v3-root :global(.ch-status-main),
  .series-v3-root :global(.ch-status-action) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
  }

  .series-v3-root :global(.ch-check),
  .series-v3-root :global(.dl-btn) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--component-detail-series-v3-root-dl-btn-border-radius);
    color: var(--series-muted-soft);
    background: transparent;
  }

  .series-v3-root :global(.ch-check:not(.ch-check-visible)) {
    display: none;
  }

  .series-v3-root :global(.status-pill) {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    padding: 0 8px;
    border-radius: var(--component-detail-series-v3-root-status-pill-border-radius);
    color: var(--series-muted-soft);
    background: var(--component-detail-series-v3-root-status-pill-background);
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 0;
    text-transform: none;
  }

  .series-v3-root :global(.status-pill.is-current),
  .series-v3-root :global(.status-pill.is-unread),
  .series-v3-root :global(.read-icon),
  .series-v3-root :global(.enqueue-icon) {
    color: var(--series-primary-strong);
  }

  .series-v3-root :global(.unread-icon) {
    color: var(--series-muted-soft);
    opacity: var(--component-detail-series-v3-root-unread-icon-opacity);
  }

  .series-v3-root :global(.chapter-progress) {
    width: min(200px, 100%);
    height: 2px;
    margin-top: 6px;
    overflow: hidden;
    border-radius: var(--component-detail-series-v3-root-chapter-progress-border-radius);
    background: var(--component-detail-series-v3-root-chapter-progress-background);
  }

  /* An unstarted chapter shows no empty track; the status column already says it is unread. */
  .series-v3-root :global(.chapter-progress.is-empty) {
    visibility: hidden;
  }

  .series-v3-root :global(.chapter-progress__fill) {
    height: 100%;
    background: var(--series-primary-strong);
  }

  .series-v3-root :global(.v3-ch-grid) {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
    gap: 10px;
    padding: 20px 40px;
  }

  .series-v3-root :global(.grid-cell) {
    position: relative;
    display: flex;
    min-height: 74px;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 12px;
    border-radius: var(--component-detail-series-v3-root-grid-cell-border-radius);
    border: var(--component-detail-series-v3-root-grid-cell-border);
    background: var(--component-detail-series-v3-root-grid-cell-background);
    text-align: left;
    transition: background 150ms ease, border-color 150ms ease, transform 150ms ease;
  }

  .series-v3-root :global(.grid-cell:hover) {
    border-color: var(--component-detail-series-v3-root-grid-cell-border-color);
    background: var(--component-detail-series-v3-root-grid-cell-background-2);
  }

  .series-v3-root :global(.grid-cell.read) {
    opacity: var(--component-detail-series-v3-root-grid-cell-read-opacity);
  }

  .series-v3-root :global(.grid-cell-title) {
    max-width: 100%;
    overflow: hidden;
    color: var(--series-text);
    font-size: 13px;
    font-weight: 700;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .series-v3-root :global(.grid-cell-sub) {
    color: var(--series-muted-faint);
    font-size: 11.5px;
    font-weight: 800;
    letter-spacing: 0;
    text-transform: none;
  }

  .series-v3-root :global(.pagination-bottom.v3-pagination) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 16px 40px 24px;
  }

  .series-v3-root :global(.page-num) {
    color: var(--series-muted-soft);
    font-size: 12px;
    min-width: 52px;
    text-align: center;
  }

  .series-v3-root :global(.empty-state) {
    padding: 44px 40px;
    color: var(--series-muted-soft);
    font-size: 14px;
  }

  .series-v3-root :global(.detail-row) {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 8px 0;
    border-bottom: var(--component-detail-series-v3-root-detail-row-border-bottom);
  }

  .series-v3-root :global(.detail-key) {
    color: var(--series-muted-soft);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0;
    text-transform: none;
  }

  .series-v3-root :global(.detail-val) {
    min-width: 0;
    color: var(--series-text);
    font-size: 13px;
    text-align: right;
  }

  .skeleton-title,
  .skeleton-line {
    border-radius: var(--component-detail-skeleton-line-border-radius);
    background: var(--component-detail-skeleton-line-background);
    background-size: 220% 100%;
    animation: shimmer 1.2s ease infinite;
  }

  .skeleton-title {
    width: min(560px, 86%);
    height: 44px;
  }

  .skeleton-line {
    width: min(360px, 62%);
    height: 14px;
  }

  @media (max-width: 860px) {
    .n-topbar,
    .hero,
    .action-band,
    .details-drawer,
    .chapter-toolbar {
      padding-left: 20px;
      padding-right: 20px;
    }

    .hero-content {
      grid-template-columns: 118px minmax(0, 1fr);
      gap: 18px;
      align-items: center;
    }

    h1 {
      font-size: 32px;
    }

    .description {
      line-clamp: 2;
      -webkit-line-clamp: 2;
    }

    .details-drawer {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 620px) {
    .crumbs span {
      display: none;
    }

    .hero-content {
      grid-template-columns: 1fr;
      align-items: start;
    }

    .cover-frame {
      width: 132px;
    }

    .details-toggle {
      margin-left: 0;
    }
  }

  @keyframes shimmer {
    from { background-position: 120% 0; }
    to { background-position: -120% 0; }
  }

  /* Work detail redesign styles */

  .series-v3-root.detail-focus { position: relative; isolation: isolate; overflow: hidden; color: var(--ep-ink-1); background: var(--ep-canvas-glow), var(--ep-bg-base); font-family: var(--ep-font-ui); }
  .detail-focus .scroll-surface { position: relative; z-index: var(--ep-z-canvas); flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; background: transparent; }
  .detail-focus-grid {
    display: grid;
    grid-template-columns: clamp(304px, 25cqw, 344px) minmax(0, 1fr);
    grid-template-rows: auto 1fr;
    grid-template-areas: "work chapters" "about chapters";
    column-gap: clamp(40px, 4.5cqw, 80px);
    align-items: start;
    min-height: 100%;
    padding: 24px clamp(32px, 4.5cqw, 88px) 44px;
  }
  .focus-work, .focus-chapters, .focus-about { min-width: 0; }
  .focus-work { position: relative; grid-area: work; padding: 0 0 22px; }
  .focus-work-head { display: flex; flex-direction: column; align-items: flex-start; gap: 0; min-width: 0; }
  .focus-cover-frame { width: min(100%, clamp(160px, 13cqw, 224px)); aspect-ratio: 2 / 3; overflow: hidden; border: 0; border-radius: var(--ep-radius-cover); background: var(--ep-bg-lift); box-shadow: var(--ep-lit-shadow); }
  .focus-cover, .focus-cover-fallback { display: flex; width: 100%; height: 100%; object-fit: cover; }
  .focus-cover-fallback { flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 12px; color: var(--ep-ink-3); text-align: center; }
  .focus-cover-fallback span { font-size: 11px; line-height: 1.4; }
  .focus-work-copy { width: 100%; min-width: 0; padding-top: 22px; }
  .focus-work-copy h1 { margin: 0; width: fit-content; max-width: 100%; font-family: var(--ep-font-display); font-size: 34px; font-weight: 500; line-height: 38px; letter-spacing: -0.02em; text-wrap: pretty; background: var(--ep-lit-title); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .focus-subtitle { margin: 4px 0 0; color: var(--ep-ink-2); font-size: 15px; line-height: 20px; }
  .focus-source { margin: 12px 0 0; color: var(--ep-ink-2); font-size: 12px; line-height: 18px; white-space: pre-line; }
  /* The 30px hit targets centre their icons; pulled up 4px so the icons sit where the mockup's 18px links put them. */
  .focus-action-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin: 12px 0 0; }
  .focus-work-copy :global(.focus-ribbon) { min-width: 0; margin-top: 38px; }
  /* The narrow column gives a long chapter title a second line of its own, and how far below it. */
  .focus-work-copy :global(.focus-ribbon .ep-rib__more) { flex-direction: column; gap: 0; }
  .focus-work-copy :global(.focus-ribbon .ep-rib__at) { display: -webkit-box; overflow: hidden; white-space: normal; text-wrap: pretty; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  /* Keep actions on one row at 1280px across locales; longer labels still wrap cleanly without colliding with More. */
  .focus-secondary-actions { display: flex; flex: 1 1 auto; align-items: center; flex-wrap: wrap; gap: 4px 10px; min-width: 0; }
  .focus-secondary-actions :global(.series-action), .focus-secondary-actions :global(.series-icon) {
    display: inline-flex; flex: none; align-items: center; gap: 5px; min-width: 0; min-height: 30px; padding: 0; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-2); background: transparent; font: inherit; font-size: 12px; font-weight: 500; white-space: nowrap;
  }
  .focus-secondary-actions :global(.series-action > svg) { flex: none; }
  .focus-secondary-actions :global(.series-action:hover), .focus-secondary-actions :global(.series-icon:hover) { color: var(--ep-ink-1); }
  .focus-secondary-actions :global(.series-action.active) { color: var(--ep-accent); }
  /* These are links, so hovering only lights the ink; the shared button tint would hug the words. */
  .focus-secondary-actions :global(.series-action:hover:not(:disabled)) { background: transparent; }
  .focus-secondary-actions :global(.series-action:focus-visible), .focus-more-trigger:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; }
  .focus-secondary-actions :global(.dl-wrap) { position: relative; }
  /* Beside the button without taking room, so a download that starts does not wrap the row and push the page down. */
  .focus-secondary-actions :global(.dl-unified-btn) { position: relative; }
  .focus-secondary-actions :global(.dl-unified-count) { position: absolute; top: 50%; left: calc(100% + 4px); transform: translateY(-50%); min-width: 0; margin-left: 0; padding: 0; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-3); background: transparent; font-size: 11px; }
  /* The 30px target overhangs by its padding so the dots sit where the mockup's 14px icon does. */
  .focus-more-wrap { position: relative; z-index: var(--ep-z-canvas); flex: none; margin: 0 -8px; }
  .focus-more-trigger { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-2); background: transparent; cursor: pointer; }
  .focus-more-trigger:hover, .focus-more-trigger[aria-expanded="true"] { color: var(--ep-ink-1); }
  .focus-more-menu { position: absolute; top: calc(100% + 6px); right: 0; z-index: var(--ep-z-overlay); display: flex; flex-direction: column; align-items: stretch; width: min(238px, calc(100vw - 32px)); padding: 6px; border: 0; border-radius: var(--ep-radius-layer); color: var(--ep-ink-1); background: var(--ep-win-hair), var(--ep-win-fill); box-shadow: var(--ep-win-shadow); }
  /* The menus here are the app menu (ContextMenu, DetailDownloadMenu): 34px rows across the whole width, 13px ink-1 labels,
     15px ink-3 icons, a hover tint, rose for danger, accent for the chosen option, 11px ink-3 section heads. */
  .focus-more-menu :global(.series-utility), .focus-more-menu :global(.series-icon), .focus-more-menu :global(.series-action), .focus-more-menu :global(a) {
    display: flex !important; align-items: center; justify-content: flex-start; gap: 10px; width: 100% !important; min-height: 34px; padding: 0 10px; border: 0; border-radius: var(--ep-radius-sm) !important; color: var(--ep-ink-1); background: transparent; font: inherit; font-size: 13px; font-weight: 400; line-height: 18px; text-align: left; text-decoration: none; cursor: pointer;
  }
  .focus-more-menu :global(:is(.series-utility, .series-icon, .series-action, a) svg) { flex: none; width: 15px; height: 15px; color: var(--ep-ink-3); }
  .focus-more-menu :global(.series-utility.active) { color: var(--ep-ink-1); background: transparent; }
  .focus-more-menu :global(.series-utility.active svg) { color: var(--ep-ink-3); }
  .focus-more-menu :global(:is(.series-utility, .series-icon, .series-action, a):hover:not(:disabled)) { color: var(--ep-ink-1); background: var(--ep-hover); transform: none; }
  .focus-more-menu :global(.series-danger), .focus-more-menu :global(.series-danger svg) { color: var(--ep-danger); }
  .focus-more-menu :global(.series-danger:hover:not(:disabled)) { color: var(--ep-danger); background: var(--ep-danger-soft); }
  .focus-more-menu :global(.fp-wrap), .focus-more-menu :global(.dl-wrap) { position: relative; width: 100%; }
  .focus-more-menu :global(.fp-menu), .focus-more-menu :global(.ddm) { top: 0; right: auto; bottom: auto; left: calc(100% + 8px); border: 0; border-radius: var(--ep-radius-layer); color: var(--ep-ink-1); background: var(--ep-win-hair), var(--ep-win-fill); box-shadow: var(--ep-win-shadow); backdrop-filter: none; }
  .focus-chapter-controls :global(.sort-menu) { right: 0; left: auto; border: 0; border-radius: var(--ep-radius-layer); color: var(--ep-ink-1); background: var(--ep-win-hair), var(--ep-win-fill); box-shadow: var(--ep-win-shadow); backdrop-filter: none; transform-origin: top right; }
  .focus-more-menu :global(.fp-wrap .fp-menu), .focus-chapter-controls :global(.sort-wrap .sort-menu) { gap: 0; width: min(238px, calc(100vw - 32px)); min-width: 0; padding: 6px; font-family: var(--ep-font-ui); }
  .focus-more-menu :global(:is(.fp-menu .fp-item, .fp-menu .fp-new)), .focus-chapter-controls :global(.sort-menu .sort-option) {
    justify-content: flex-start; gap: 10px; height: 34px; min-height: 34px; padding: 0 10px; border-radius: var(--ep-radius-sm); color: var(--ep-ink-1); background: transparent; font: inherit; font-size: 13px; font-weight: 400; line-height: 18px; letter-spacing: 0; cursor: pointer; transform: none;
  }
  .focus-more-menu :global(.fp-menu .fp-item-active), .focus-chapter-controls :global(.sort-menu .sort-option.active) { color: var(--ep-accent); font-weight: 500; background: transparent; }
  .focus-more-menu :global(:is(.fp-menu .fp-item, .fp-menu .fp-new):hover), .focus-chapter-controls :global(.sort-menu .sort-option:hover) { background: var(--ep-hover); }
  .focus-more-menu :global(.fp-menu .fp-check) { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 15px; color: var(--ep-accent); font-size: 13px; }
  .focus-more-menu :global(.fp-menu .fp-new .fp-check) { color: var(--ep-ink-3); }
  .focus-more-menu :global(.fp-menu .fp-div), .focus-chapter-controls :global(.sort-menu .sort-divider) { height: 1px; margin: 6px 10px; background: var(--ep-line); }
  .focus-chapter-controls :global(.sort-menu .sort-section-label) { margin: 0; padding: 8px 10px 4px; color: var(--ep-ink-3); font: inherit; font-size: 11px; font-weight: 500; line-height: 14px; letter-spacing: 0; text-transform: none; }
  .focus-more-menu :global(.fp-menu .fp-create) { gap: 4px; padding: 2px 0; }
  .focus-more-menu :global(.fp-menu .fp-input) { height: 30px; padding: 0 10px; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-1); background: var(--ep-hover); font: inherit; font-size: 13px; }
  .focus-more-menu :global(.fp-menu .fp-input:focus) { box-shadow: 0 0 0 1.5px var(--ep-accent); }
  .focus-more-menu :global(:is(.fp-menu .fp-confirm, .fp-menu .fp-cancel)) { height: 30px; min-width: 30px; padding: 0 8px; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-2); background: transparent; font: inherit; font-size: 13px; font-weight: 500; transform: none; }
  .focus-more-menu :global(.fp-menu .fp-confirm:not(:disabled)) { color: var(--ep-accent); }
  .focus-more-menu :global(:is(.fp-menu .fp-confirm:hover:not(:disabled), .fp-menu .fp-cancel:hover)) { background: var(--ep-hover); }
  .focus-more-menu :global(.dl-unified-btn) { justify-content: flex-start; }
  .focus-chapters { grid-area: chapters; padding: 0; }
  .focus-chapters-head { display: flex; align-items: baseline; justify-content: space-between; gap: 18px; height: 30px; min-height: 30px; margin-bottom: 0; }
  .focus-chapters-title { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
  .focus-chapters-head h2 { flex: none; margin: 0; line-height: 30px; }
  .focus-chapter-summary { min-width: 0; margin: 0; overflow: hidden; color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
  .focus-chapter-summary-accent { color: var(--ep-accent); font-weight: 500; }
  .focus-progress { display: flex; align-items: center; gap: 12px; margin: 14px 0 0; font-size: 12px; font-variant-numeric: tabular-nums; }
  .focus-progress-percent { color: var(--ep-ink-3); flex: none; }
  .focus-progress-track { flex: 1; height: 2px; overflow: hidden; border-radius: var(--ep-radius-sm); background: var(--ep-track); }
  .focus-progress-track span { display: block; height: 100%; background: var(--ep-accent); transition: width 240ms var(--ep-ease-out); }
  /* The button labels sit on the heading's baseline as in the mockup; left to baseline alignment, the leading icons would set it instead. */
  .focus-chapter-controls { display: flex; flex: none; align-self: flex-start; align-items: center; justify-content: flex-end; gap: 20px; margin: 2px 0 0; min-width: 0; }
  .focus-chapter-controls :global(.list-header-left), .focus-chapter-controls :global(.list-header-right) { display: flex; align-items: center; gap: 20px; min-width: 0; }
  .focus-chapter-controls :global(.list-header-left) { flex-wrap: nowrap; }
  .focus-chapter-controls :global(.list-header-right) { flex: none; justify-content: flex-end; width: auto; margin: 0; }
  .focus-chapter-controls :global(.list-header-right:empty) { display: none; }
  .focus-chapter-controls :global(.series-toolbar-btn), .focus-chapter-controls :global(.series-select-btn), .focus-chapter-controls :global(.series-icon), .focus-chapter-controls :global(.series-page-btn) {
    display: inline-flex; align-items: center; gap: 7px; height: 30px; min-height: 30px; padding: 0; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-2); background: transparent; font: inherit; font-size: 12px; font-weight: 500; letter-spacing: -0.003em; text-transform: none; white-space: nowrap;
  }
  .focus-chapter-controls :global(.series-toolbar-btn > svg) { flex: none; color: var(--ep-ink-3); }
  .focus-chapter-controls :global(.series-toolbar-btn > .chapter-control-caret) { margin-left: -2px; }
  .focus-chapter-controls :global(.series-toolbar-btn:hover), .focus-chapter-controls :global(.series-select-btn:hover), .focus-chapter-controls :global(.series-icon:hover), .focus-chapter-controls :global(.series-page-btn:hover) { color: var(--ep-ink-1); background: transparent; }
  .focus-chapter-controls :global(.series-toolbar-btn.active), .focus-chapter-controls :global(.series-icon.active) { color: var(--ep-accent); background: transparent; }
  .focus-chapter-controls :global(.series-select-btn) { justify-content: center; min-width: 30px; padding: 0; }
  /* 12px under the progress line, or under the header before anything is read. */
  .focus-chapters :global(.chapter-body) { min-width: 0; margin-top: 12px; }
  .focus-chapters :global(.v3-ch-list) { padding: 0; }
  .focus-chapters :global(.ch-list), .focus-chapters :global(.ch-grid) { border: 0; border-radius: inherit; background: transparent; }
  /* The date column fits the longest one in the app's languages ("10 de mar. de 2024"); a book's contents have no date. */
  .focus-chapters :global(.v3-ch-row) {
    --ch-date-width: 112px;
    position: relative;
    grid-template-columns: minmax(0, 1fr) 150px var(--ch-date-width) 62px !important;
    column-gap: 16px !important;
    width: calc(100% + 20px) !important;
    height: 42px !important;
    min-height: 42px !important;
    margin: 0 -10px !important;
    padding: 0 10px !important;
    border: 0 !important;
    border-radius: var(--ep-radius-md) !important;
    color: var(--ep-ink-1) !important;
    background: transparent !important;
    box-shadow: none !important;
    opacity: 1 !important;
  }
  .focus-chapters :global(.v3-ch-row.book-contents-row) { --ch-date-width: 60px; }
  /* No row fills: the pointer and a selection turn the title accent, the current row keeps its accent number and progress line. */
  .focus-chapters :global(.ch-left) { display: flex; align-items: center; gap: 16px; min-width: 0; }
  .focus-chapters :global(.ch-number) { flex: none; width: 48px; overflow: hidden; color: var(--ep-ink-2); font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; text-overflow: ellipsis; white-space: nowrap; }
  .focus-chapters :global(.v3-ch-row.read .ch-number) { color: var(--ep-ink-3); }
  .focus-chapters :global(.v3-ch-row.is-current .ch-number) { color: var(--ep-accent); }
  .focus-chapters :global(.v3-ch-list.is-untitled .ch-number) { display: none; }
  .focus-chapters :global(.ch-title) { display: inline-flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; }
  .focus-chapters :global(.v3-ch-row .ch-title .ch-name) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ep-ink-1); font-size: 14px; font-weight: 400; letter-spacing: -0.003em; line-height: 1.3; }
  .focus-chapters :global(.v3-ch-row.is-current .ch-title .ch-name) { color: var(--ep-ink-1); font-weight: 500; }
  .focus-chapters :global(.v3-ch-row.read .ch-title .ch-name) { color: var(--ep-ink-3); font-weight: 400; }
  .focus-chapters :global(:is(.v3-ch-row:hover, .v3-ch-row.ch-selected) .ch-title .ch-name),
  .focus-chapters :global(.v3-ch-list.is-untitled .v3-ch-row:hover .ch-name) { color: var(--ep-accent); }
  .focus-chapters :global(.v3-ch-row .ch-provider) { color: var(--ep-ink-3); font-size: 12px; }
  .focus-chapters :global(.v3-ch-row .ch-provider.is-page) { color: var(--ep-accent); font-weight: 500; }
  .focus-chapters :global(.v3-ch-row .ch-date) { margin-right: -8px; color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }
  .focus-chapters :global(.v3-ch-row .ch-pages) { display: none; color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .focus-chapters :global(.v3-ch-row .ch-status) { position: relative; display: grid !important; grid-template-columns: 24px 34px !important; column-gap: 4px !important; align-items: center !important; width: 62px !important; height: 30px; justify-self: end; }
  .focus-chapters :global(.v3-ch-row .ch-status-read) { display: grid; place-items: center; width: 24px; height: 30px; }
  .focus-chapters :global(.v3-ch-row .ch-status-dl) { position: relative; display: grid; place-items: center; width: 34px; height: 30px; }
  .focus-chapters :global(.v3-ch-row .ch-status-rest),
  .focus-chapters :global(.v3-ch-row .ch-status-hover) { grid-area: 1 / 1; display: grid; place-items: center; }
  .focus-chapters :global(.v3-ch-row .ch-status-hover) { opacity: 0; pointer-events: none; transition: opacity 120ms var(--ep-ease-out); }
  .focus-chapters :global(.v3-ch-row:hover .ch-status-hover),
  .focus-chapters :global(.v3-ch-row:focus-within .ch-status-hover) { opacity: 1; pointer-events: auto; }
  .focus-chapters :global(.v3-ch-row:hover .ch-status-dl .ch-status-rest),
  .focus-chapters :global(.v3-ch-row:focus-within .ch-status-dl .ch-status-rest) { opacity: 0; }
  .focus-chapters :global(.v3-ch-row:hover .ch-status.ch-status-downloading-row .ch-status-dl .ch-status-rest),
  .focus-chapters :global(.v3-ch-row:focus-within .ch-status.ch-status-downloading-row .ch-status-dl .ch-status-rest) { opacity: 1; }
  .focus-chapters :global(.v3-ch-row .ch-check-read) { color: var(--ep-ink-3); }
  .focus-chapters :global(.v3-ch-row .ch-check-dl) {
    color: var(--ep-download-unread);
  }
  .focus-chapters :global(.v3-ch-row .ch-status-read-row .ch-check-dl) {
    color: var(--ep-ok);
  }
  .focus-chapters :global(.v3-ch-row .ch-dl-pct) { color: var(--ep-ok); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
  .focus-chapters :global(.v3-ch-row .dl-btn) { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-2); background: transparent; }
  .focus-chapters :global(.v3-ch-row .dl-btn:hover) { color: var(--ep-ink-1); }
  .focus-chapters :global(.v3-ch-row .dl-btn-delete:hover) { color: var(--ep-danger); }
  .focus-chapters :global(.ch-bookmark) { display: inline-flex; align-items: center; flex: none; color: var(--ep-accent); }
  .focus-chapters :global(.ch-check) { margin-right: 8px; color: var(--ep-ink-3); }
  .focus-chapters :global(.v3-ch-row.ch-selected .ch-check) { color: var(--ep-accent); }
  .focus-chapters :global(.ch-row .ch-meta) { flex: none; margin: 0; font-size: 11px; }
  .focus-chapters :global(.ch-row .chapter-progress) { display: none; }
  .focus-chapters :global(.v3-ch-row .rp) { position: absolute; right: 10px; bottom: 0; left: 10px; height: 2px; border-radius: var(--ep-radius-sm); overflow: hidden; pointer-events: none; }
  .focus-chapters :global(.v3-ch-row .rp::after) { display: block; width: var(--row-progress); height: 100%; background: var(--ep-accent); content: ""; }
  .focus-chapters :global(.ch-name), .focus-chapters :global(.grid-cell-title) { color: var(--ep-ink-1); }
  .focus-chapters :global(.ch-meta-item), .focus-chapters :global(.ch-date), .focus-chapters :global(.ch-provider) { color: var(--ep-ink-3); }
  .focus-chapters :global(.ch-unread-dot) { display: inline-block; flex: none; width: 6px; height: 6px; border-radius: var(--ep-radius-cover); background: var(--ep-accent); }
  .focus-chapters :global(.grid-cell) { border: 0; border-bottom: 1px solid var(--ep-line); border-radius: inherit; color: var(--ep-ink-1); background: transparent; text-align: left; }
  .focus-chapters :global(.grid-cell:hover) { color: var(--ep-accent); }
  .focus-about { grid-area: about; padding: 0; border: 0; }
  .focus-about h2 { display: none; margin: 0; }
  .focus-description { display: -webkit-box; margin: 22px 0 0; overflow: hidden; color: var(--ep-ink-2); font-family: var(--ep-font-ui); font-size: 13px; line-height: 20px; text-wrap: pretty; -webkit-box-orient: vertical; -webkit-line-clamp: 4; }
  .focus-description.expanded { display: block; overflow: visible; }
  /* Under the work, without the About heading, a line saying there is nothing to show is only noise. */
  .focus-description-empty { display: none; color: var(--ep-ink-3); }
  .focus-description-more { display: inline-flex; margin-top: 4px; padding: 0; border: 0; color: var(--ep-ink-1); background: transparent; font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; }
  .focus-tags { display: block; margin-top: 14px; color: var(--ep-ink-3); font-size: 12px; line-height: 18px; }
  .focus-tag { display: inline; padding: 0; border: 0; color: var(--ep-ink-3); background: transparent; font: inherit; font-size: inherit; line-height: inherit; text-align: left; cursor: default; }
  button.focus-tag { cursor: pointer; }
  button.focus-tag:hover { color: var(--ep-accent); }
  .focus-about :global(.v3-track) { display: flex; flex-direction: column; gap: 8px; margin-top: 22px; }
  .focus-about :global(.v3-track-row) { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--ep-ink-2); font-size: 12px; line-height: 18px; }
  .focus-about :global(.v3-track-dot) { flex: none; width: 6px; height: 6px; border-radius: var(--ep-radius-cover); background: var(--ep-ink-3); }
  .focus-about :global(.v3-track-dot.is-bound) { background: var(--ep-ok); }
  .focus-about :global(.v3-track-name) { flex: none; color: var(--ep-ink-1); font-weight: 500; }
  .focus-about :global(.v3-track-status) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .focus-about :global(.v3-track-end) { flex: none; margin-left: auto; padding: 0; border: 0; color: var(--ep-ink-3); background: transparent; font: inherit; cursor: default; }
  .focus-about :global(button.v3-track-end) { cursor: pointer; }
  .focus-about :global(button.v3-track-end:hover) { color: var(--ep-ink-1); }
  .focus-about :global(button.v3-track-end:focus-visible) { outline: 2px solid var(--ep-accent); outline-offset: 2px; border-radius: var(--ep-radius-sm); }
  .focus-about :global(.v3-details-stack) { display: none; grid-template-columns: auto minmax(0, 1fr); gap: 8px 16px; margin-top: 22px; font-size: 12px; line-height: 18px; }
  .focus-about :global(.v3-details-stack .detail-row) { display: contents; }
  .focus-about :global(.v3-details-stack .detail-key) { color: var(--ep-ink-3); font-size: 12px; font-weight: 400; }
  .focus-about :global(.v3-details-stack .detail-val) { min-width: 0; color: var(--ep-ink-2); font-size: 12px; text-align: left; overflow-wrap: anywhere; }
  /* Same series: the other copy by name, Unlink beside it on hover. */
  .focus-about :global(.v3-details-stack .detail-val-link) { display: flex; align-items: baseline; gap: 4px; white-space: nowrap; overflow-wrap: normal; }
  .focus-about :global(.detail-link-title) { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--ep-ink-1); font-family: var(--ep-font-display); font-size: 13.5px; line-height: 1; }
  .focus-about :global(.detail-link-source) { flex: none; }
  .focus-about :global(.detail-link-unlink) { flex: none; margin-left: auto; padding: 0 0 0 10px; border: 0; background: transparent; color: var(--ep-ink-2); font: inherit; font-weight: 500; cursor: pointer; opacity: 0; }
  .focus-about :global(.detail-val-link:hover .detail-link-unlink),
  .focus-about :global(.detail-link-unlink:focus-visible) { opacity: 1; }
  .focus-about :global(.detail-link-unlink:hover) { color: var(--ep-ink-1); }
  .focus-about :global(.detail-link-unlink:focus-visible) { outline: 2px solid var(--ep-accent); outline-offset: 2px; border-radius: var(--ep-radius-sm); }
  .focus-about :global(.detail-row) { display: flex; justify-content: space-between; gap: 18px; padding: 8px 0; border-bottom: 1px solid var(--ep-line); background: transparent; }
  .focus-about :global(.detail-key) { color: var(--ep-ink-3); font-size: 11px; }
  .focus-about :global(.detail-val) { color: var(--ep-ink-2); font-size: 11px; text-align: right; }
  .focus-about :global(.detail-file) { margin-top: 14px; padding: 0; border: 0; background: transparent; }
  .focus-about :global(.detail-path) { overflow-wrap: anywhere; color: var(--ep-ink-3); font-size: 11px; }

  /* Wide windows: the details get their own column instead of stretching the chapter rows,
     and the rows gain a page count. */
  @media (width >= 1500px) {
    .detail-focus-grid { grid-template-columns: 300px minmax(0, 1fr) 300px; grid-template-rows: auto; grid-template-areas: "work chapters about"; }
    .focus-about { padding-top: 6px; }
    .focus-about h2 { display: block; }
    .focus-description-empty { display: block; }
    .focus-description { line-clamp: 8; -webkit-line-clamp: 8; }
    .focus-about :global(.v3-details-stack) { display: grid; }
    .focus-chapters :global(.v3-ch-row:has(.ch-pages)) { grid-template-columns: minmax(0, 1fr) 180px 72px var(--ch-date-width) 62px !important; }
    .focus-chapters :global(.v3-ch-row.book-contents-row) { --ch-date-width: 72px; }
    .focus-chapters :global(.v3-ch-row .ch-pages) { display: block; }
    .focus-chapters :global(.v3-ch-row .ch-number) { width: 52px; }
  }
  @media (width < 1100px) {
    .focus-chapters :global(.v3-ch-row) { grid-template-columns: minmax(0, 1fr) var(--ch-date-width) 62px !important; }
    .focus-chapters :global(.v3-ch-row.book-contents-row) { --ch-date-width: 52px; }
    .focus-chapters :global(.v3-ch-row .ch-number) { width: 44px; }
    .focus-chapters :global(.v3-ch-row .ch-provider:not(.is-page)),
    .focus-chapters :global(.v3-ch-row:has(.ch-provider.is-page) .ch-date) { display: none !important; }
    .focus-chapter-controls :global(.chapter-control-label) { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    .cover-ambient-glow { display: none; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .cover-ambient-glow { display: none; }
  @media (max-width: 900px) {
    .focus-more-menu :global(.fp-menu), .focus-more-menu :global(.ddm) { right: calc(100% + 8px); left: auto; }
  }
  @media (width < 800px) {
    .detail-focus-grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto; grid-template-areas: "work" "about" "chapters"; }
    .focus-work { padding: 36px 24px 0; }
    .focus-about { padding: 0 24px; }
    .focus-chapters { padding: 28px 24px; }
    .focus-chapters-head { align-items: flex-start; flex-direction: column; gap: 8px; height: auto; }
    .focus-chapter-controls { justify-content: flex-start; width: 100%; margin-top: 0; }
  }
  @media (max-width: 560px) {
    .focus-work, .focus-about, .focus-chapters { padding-right: 16px; padding-left: 16px; }
    .focus-action-row { gap: 8px; }
    .focus-secondary-actions { gap: 4px 10px; }
  }
</style>
