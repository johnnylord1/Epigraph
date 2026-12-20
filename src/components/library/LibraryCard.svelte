<script lang="ts">
  import { _ } from "../../lib/i18n/runtime";
  import { BookOpen, Books, CheckSquare, Play, Stack } from "phosphor-svelte";
  import { requiresAuthenticatedMediaFetch, resolvedImage } from "../../lib/imageCache";
  import type { LibraryCardBadgeVM, LibraryCardVM } from "../../lib/library/contracts";
  import {
    canRunLibraryMotion,
    DEFAULT_LIBRARY_MOTION_ENVIRONMENT,
    type LibraryMotionEnvironment,
  } from "../../lib/library/motionGate";
  import { observeLibraryCardVisibility } from "../../lib/library/visibilityRegistry";

  type Props = {
    vm: LibraryCardVM;
    viewMode?: "grid" | "compact_grid" | "list";
    showProgress?: boolean;
    /** The unread and downloaded numbers on the card. */
    showCounts?: boolean;
    showOutline?: boolean;
    showSelectableState?: boolean;
    onOpen?: (id: string, event: MouseEvent | KeyboardEvent) => void;
    onResume?: (id: string) => void;
    onContextMenu?: (id: string, event: MouseEvent) => void;
    onPointerDown?: (id: string, event: PointerEvent) => void;
    onPointerUp?: (id: string, event: PointerEvent) => void;
    onPointerLeave?: (id: string, event: PointerEvent) => void;
    onCoverLoad?: (id: string) => void;
    onCoverError?: (id: string) => void;
    coverLoading?: "lazy" | "eager";
    panelActive?: boolean;
    scrollElement?: HTMLElement | null;
    motionEnvironment?: LibraryMotionEnvironment;
    panelMotionEnabled?: boolean;
  };

  let {
    vm,
    viewMode = "grid",
    showProgress = true,
    showCounts = true,
    showOutline = true,
    showSelectableState = false,
    onOpen = () => {},
    onResume,
    onContextMenu,
    onPointerDown,
    onPointerUp,
    onPointerLeave,
    onCoverLoad,
    onCoverError,
    coverLoading = "lazy",
    panelActive = true,
    scrollElement = null,
    motionEnvironment = DEFAULT_LIBRARY_MOTION_ENVIRONMENT,
    panelMotionEnabled = true,
  }: Props = $props();
  let cardElement: HTMLButtonElement | null = $state(null);
  let cardActuallyVisible = $state(false);
  let suppressNextClick = false;
  let flagImageFailed = $state(false);
  const coverNeedsResolvedImage = $derived(requiresAuthenticatedMediaFetch(vm.coverSrc));
  const liquidMotionAllowed = $derived(canRunLibraryMotion({
    ...motionEnvironment,
    motionEnabled: motionEnvironment.motionEnabled && panelMotionEnabled,
    panelActive,
    cardActuallyVisible,
  }));

  // Visibility comes only from the shared IntersectionObserver: it reports asynchronously and never
  // forces layout. Measuring each card here (twice, plus two frames and a timer) made every card
  // force a synchronous layout during the navigation frame.
  $effect(() => {
    const node = cardElement;
    const container = scrollElement;
    if (!node || !container || !panelActive) {
      cardActuallyVisible = false;
      return;
    }
    return observeLibraryCardVisibility(node, (visible) => {
      cardActuallyVisible = visible;
    }, container);
  });

  $effect(() => {
    if (vm.sourceMetricBanner) {
      vm.sourceMetricBanner.flagLabel;
      vm.sourceMetricBanner.sourceName;
    }
    flagImageFailed = false;
  });

  const showOverlayBadges = $derived(viewMode !== "list");
  // In a recent the second caption line says what the recent is about: "3 new · 2h ago" in Updates,
  // "Chapter 89 · Yesterday" in History. Updates' lead already counts the new chapters.
  const timelineCaption = $derived(vm.timelineCaption ?? null);
  const gridLead = $derived(timelineCaption?.lead.trim() ?? "");
  const gridSubtitle = $derived((timelineCaption ? timelineCaption.detail : vm.subtitle)?.trim() ?? "");
  const gridSourceName = $derived((timelineCaption ? timelineCaption.note : vm.sourceMetricBanner?.sourceName)?.trim() ?? "");
  const gridReadingMark = $derived(gridLead ? null : vm.readingMark ?? null);
  const badges = $derived(showCounts ? vm.badges : vm.badges.filter(isNotCount));
  const gridUnreadCount = $derived(!showCounts || gridLead || vm.readingMark !== undefined ? 0 : Math.max(0, Number(vm.sourceMetricBanner?.newCount ?? 0) || 0));
  const gridDownloadedCount = $derived(showCounts ? Math.max(0, Number(vm.sourceMetricBanner?.downloadedCount ?? 0) || 0) : 0);
  const gridCountsTooltip = $derived($_("library.card.counts", { unread: gridUnreadCount, downloaded: gridDownloadedCount }));
  const primaryGridBadge = $derived(
    viewMode !== "list"
      ? (vm.primaryGridBadge !== undefined && (showCounts || !vm.primaryGridBadge || isNotCount(vm.primaryGridBadge))
        ? vm.primaryGridBadge
        : (vm.sourceMetricBanner
          ? null
          : (badges.find((badge) => badge.kind === "unread")
            ?? badges.find((badge) => badge.kind === "status")
            ?? badges.find((badge) => badge.kind === "download")
            ?? null)))
      : null,
  );
  const hasFlag = $derived(
    vm.sourceMetricBanner
      ? Boolean(getCountryCode(vm.sourceMetricBanner.flagLabel, vm.sourceMetricBanner.sourceName)) ||
        getLanguageFlag(vm.sourceMetricBanner.flagLabel, vm.sourceMetricBanner.sourceName) !== "🌐"
      : false
  );
  const topLeftBadges = $derived(
    showCounts && showOverlayBadges && viewMode === "list"
      ? (vm.listTopLeftBadges ?? vm.badges
          .filter((badge) => badge.kind === "unread" || badge.kind === "download")
          .sort((left) => (left.kind === "unread" ? -1 : 1)))
      : [],
  );
  const topRightBadges = $derived(
    showOverlayBadges && viewMode === "list"
      ? (vm.listTopRightBadges ?? vm.badges.filter((badge) => badge.kind === "status"))
      : [],
  );
  const bottomLeftBadges = $derived(
    showOverlayBadges && viewMode === "list" ? (vm.listBottomLeftBadges ?? vm.badges.filter((badge) => badge.kind === "subtype")) : [],
  );
  const displayedGridBadge = $derived(primaryGridBadge);

  // Library view models keep canonical status tokens (they are also sort/filter inputs);
  // they are translated here so labels follow the selected app language.
  const CARD_LABEL_KEYS: Record<string, string> = {
    Ongoing: "library.status.ongoing",
    Completed: "library.status.completed",
    Cancelled: "library.status.cancelled",
    Hiatus: "library.status.hiatus",
    Unknown: "library.status.unknown",
    Finished: "library.status.finished",
    "Not started": "library.status.notStarted",
    "In progress": "library.status.inProgress",
    Local: "library.card.local",
    "Missing file": "library.card.missingFile",
    "Metadata only": "library.card.metadataOnly",
  };

  function isNotCount(badge: LibraryCardBadgeVM): boolean {
    return badge.kind !== "unread" && badge.kind !== "download";
  }

  function localizeCardLabel(label: string): string {
    const chapterMatch = /^CH (\d+)$/i.exec(label);
    if (chapterMatch) return $_("library.card.chapterBadge", { count: chapterMatch[1] });
    const key = CARD_LABEL_KEYS[label];
    return key ? $_(key) : label;
  }

  function formatGridStateLabel(label: string, _kind: string): string {
    return localizeCardLabel(label);
  }

  function toCoverProgressWidth(percent: number | null | undefined): number {
    if (typeof percent !== "number" || !Number.isFinite(percent)) return 0;
    return Math.max(0, Math.min(100, percent * 100));
  }

  function getLanguageFlag(lang: string | null | undefined, sourceName?: string | null): string {
    let normalized = (lang ?? "").trim().toLowerCase();

    // Defensive fallback using sourceName keywords (e.g. Asura Scans (EN), Union Mangas)
    if (!normalized && sourceName) {
      const nameLower = sourceName.toLowerCase();
      if (nameLower.includes("(en)") || nameLower.includes("english")) {
        normalized = "en";
      } else if (nameLower.includes("(pt") || nameLower.includes("portugue") || nameLower.includes("union") || nameLower.includes("mangaschan")) {
        normalized = "pt";
      } else if (nameLower.includes("(ja)") || nameLower.includes("japanese")) {
        normalized = "ja";
      } else if (nameLower.includes("(ko)") || nameLower.includes("korean")) {
        normalized = "ko";
      } else if (nameLower.includes("(es)") || nameLower.includes("spanish")) {
        normalized = "es";
      } else if (nameLower.includes("(zh)") || nameLower.includes("chinese")) {
        normalized = "zh";
      }
    }

    if (!normalized) return "🌐";

    if (normalized.startsWith("pt") || normalized.includes("portug") || normalized === "po" || normalized === "por") {
      return "🇧🇷";
    }
    if (normalized.startsWith("en") || normalized.includes("english") || normalized === "gb") {
      return "🇬🇧";
    }
    if (normalized.startsWith("ja") || normalized.includes("japan") || normalized.includes("日本語")) {
      return "🇯🇵";
    }
    if (normalized.startsWith("ko") || normalized.includes("korean") || normalized.includes("한국어")) {
      return "🇰🇷";
    }
    if (normalized.startsWith("es") || normalized.includes("spani") || normalized.includes("españ") || normalized.includes("espan")) {
      return "🇪🇸";
    }
    if (normalized.startsWith("zh") || normalized.includes("chin") || normalized.includes("中文")) {
      return "🇨🇳";
    }
    if (normalized.startsWith("fr") || normalized.includes("frenc") || normalized.includes("franç") || normalized.includes("franc")) {
      return "🇫🇷";
    }

    // Split regional subtags (e.g., pt-br -> pt, en-us -> en)
    const baseLang = normalized.split(/[-_]/)[0];
    return baseLang ? baseLang.substring(0, 2).toUpperCase() : "🌐";
  }

  function getCountryCode(lang: string | null | undefined, sourceName?: string | null): string | null {
    let normalized = (lang ?? "").trim().toLowerCase();

    // Defensive fallback using sourceName keywords (e.g. Asura Scans (EN), Union Mangas)
    if (!normalized && sourceName) {
      const nameLower = sourceName.toLowerCase();
      if (nameLower.includes("(en)") || nameLower.includes("english")) {
        normalized = "en";
      } else if (nameLower.includes("(pt") || nameLower.includes("portugue") || nameLower.includes("union") || nameLower.includes("mangaschan")) {
        normalized = "pt";
      } else if (nameLower.includes("(ja)") || nameLower.includes("japanese")) {
        normalized = "ja";
      } else if (nameLower.includes("(ko)") || nameLower.includes("korean")) {
        normalized = "ko";
      } else if (nameLower.includes("(es)") || nameLower.includes("spanish")) {
        normalized = "es";
      } else if (nameLower.includes("(zh)") || nameLower.includes("chinese")) {
        normalized = "zh";
      }
    }

    if (!normalized) return null;

    if (normalized.startsWith("pt") || normalized.includes("portug") || normalized === "po" || normalized === "por") {
      return "br";
    }
    if (normalized.startsWith("en") || normalized.includes("english") || normalized === "gb") {
      return "gb";
    }
    if (normalized.startsWith("ja") || normalized.includes("japan") || normalized.includes("日本語")) {
      return "jp";
    }
    if (normalized.startsWith("ko") || normalized.includes("korean") || normalized.includes("한국어")) {
      return "kr";
    }
    if (normalized.startsWith("es") || normalized.includes("spani") || normalized.includes("españ") || normalized.includes("espan")) {
      return "es";
    }
    if (normalized.startsWith("zh") || normalized.includes("chin") || normalized.includes("中文")) {
      return "cn";
    }
    if (normalized.startsWith("fr") || normalized.includes("frenc") || normalized.includes("franç") || normalized.includes("franc")) {
      return "fr";
    }

    // Split regional subtags (e.g., pt-br -> pt, en-us -> en)
    const baseLang = normalized.split(/[-_]/)[0];
    // If the base language is a 2-character code, use it. Otherwise return null.
    return baseLang.length === 2 ? baseLang : null;
  }
</script>

<div class="card-shell" class:card-shell-list={viewMode === "list"}>
<button
  bind:this={cardElement}
  type="button"
  class="card"
  class:n-library-card={viewMode !== "list"}
  class:card-compact={viewMode === "compact_grid"}
  class:card-list={viewMode === "list"}
  class:card-outline-off={!showOutline}
  data-card-id={vm.id}
  class:card-selected={vm.selected}
  class:card-selectable={vm.selectable}
  class:library-motion-running={liquidMotionAllowed}
  class:card-has-resume={!!onResume && !vm.disabled}
  disabled={vm.disabled}
  onclick={(event) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    onOpen(vm.id, event);
  }}
  onkeydown={(event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      suppressNextClick = true;
      onOpen(vm.id, event);
    }
  }}
  oncontextmenu={onContextMenu ? ((event) => onContextMenu(vm.id, event)) : undefined}
  onpointerdown={(event) => {
    // Enter opens on keydown and cancels the native click, so the flag can outlive the key press;
    // a real press always clears it, or the next mouse click on this card would be swallowed.
    suppressNextClick = false;
    onPointerDown?.(vm.id, event);
  }}
  onpointerup={onPointerUp ? ((event) => onPointerUp(vm.id, event)) : undefined}
  onpointerleave={onPointerLeave ? ((event) => onPointerLeave(vm.id, event)) : undefined}
  aria-label={vm.title}
>
  <div class="card-cover-container">
    <div class="cover-wrap" class:n-library-card__cover={viewMode !== "list"}>
      {#if vm.coverSrc}
        {#if coverNeedsResolvedImage}
          <img
            class="cover"
            use:resolvedImage={vm.coverSrc}
            alt={vm.title}
            width="420"
            height="630"
            style={`object-fit:${vm.coverFit};`}
            loading={coverLoading}
            decoding="async"
            draggable="false"
            onload={onCoverLoad ? (() => onCoverLoad(vm.id)) : undefined}
            onerror={onCoverError ? (() => onCoverError(vm.id)) : undefined}
          />
        {:else}
          <img
            class="cover"
            src={vm.coverSrc}
            alt={vm.title}
            width="420"
            height="630"
            style={`object-fit:${vm.coverFit};`}
            loading={coverLoading}
            decoding="async"
            draggable="false"
            onload={onCoverLoad ? (() => onCoverLoad(vm.id)) : undefined}
            onerror={onCoverError ? (() => onCoverError(vm.id)) : undefined}
          />
        {/if}
      {:else}
        <div class="cover-fallback" aria-hidden="true">
          {#if vm.selectable}
            <Stack size={28} weight="duotone" />
          {:else}
            <BookOpen size={28} weight="duotone" />
          {/if}
        </div>
      {/if}

      {#if viewMode !== "list" && displayedGridBadge}
        <span class="n-library-card__badge">{formatGridStateLabel(displayedGridBadge.label, displayedGridBadge.kind)}</span>
      {/if}
      {#if topLeftBadges.length}
        <div class="badge-cluster badge-cluster-top-left">
          {#each topLeftBadges as badge, index (badge.kind + badge.label + index)}
            <span class={`badge badge-${badge.kind} n-library-card__badge`}>{formatGridStateLabel(badge.label, badge.kind)}</span>
          {/each}
        </div>
      {/if}
      {#if topRightBadges.length}
        <div class="badge-cluster badge-cluster-top-right">
          {#each topRightBadges as badge, index (badge.kind + badge.label + index)}
            <span class={`badge badge-${badge.kind} n-library-card__badge`}>{formatGridStateLabel(badge.label, badge.kind)}</span>
          {/each}
        </div>
      {/if}
      {#if bottomLeftBadges.length}
        <div class="badge-cluster badge-cluster-bottom-left">
          {#each bottomLeftBadges as badge, index (badge.kind + badge.label + index)}
            <span class={`badge badge-${badge.kind} n-library-card__badge`}>{formatGridStateLabel(badge.label, badge.kind)}</span>
          {/each}
        </div>
      {/if}

      {#if viewMode === "grid" && showProgress && vm.progress}
        {@const coverProgressWidth = toCoverProgressWidth(vm.progress.percent)}
        {#if coverProgressWidth > 0 && coverProgressWidth < 99.5}
        <div class="cover-progress-track" aria-label={vm.progress.primaryLabel}>
          <div
            class="cover-progress-fill anim-liquid-progress"
            class:has-visible-progress={coverProgressWidth > 0}
            style={`--cover-progress-width:${coverProgressWidth}%;`}
          >
            <span class="cover-progress-wave" aria-hidden="true"></span>
          </div>
        </div>
        {/if}
      {/if}

      {#if showSelectableState && vm.selectable}
        <div class="select-overlay" aria-hidden="true">
          <div class="select-check" class:checked={vm.selected}>
            {#if vm.selected}
              <CheckSquare size={20} weight="fill" />
            {:else}
              <div class="select-check-empty"></div>
            {/if}
          </div>
        </div>
      {/if}
    </div>

  </div>

  <div class="card-copy" class:n-library-card__info={viewMode !== "list"}>
    {#if viewMode !== "list"}
      <div class="card-title-row">
        <p class="title n-library-card__title" title={vm.title}>{vm.title}</p>
        {#if gridUnreadCount > 0 || gridDownloadedCount > 0}
          <span class="card-counts" title={gridCountsTooltip} aria-label={gridCountsTooltip}>
            {#if gridUnreadCount > 0}<span class="card-counts__unread">{gridUnreadCount}</span>{/if}
            {#if gridDownloadedCount > 0}<span class="card-counts__downloaded">{gridDownloadedCount}</span>{/if}
          </span>
        {:else if gridReadingMark}
          <span class="card-counts"><span class="card-counts__reading" class:card-counts__reading--done={gridReadingMark.done}>{gridReadingMark.label}</span></span>
        {/if}
      </div>
    {:else}
      <p class="title">{vm.title}</p>
    {/if}
    {#if viewMode === "grid"}
      <div class="n-library-card__meta" aria-hidden={!gridLead && !gridSubtitle && !gridSourceName}>
        {#if gridLead}<span class="n-library-card__lead">{gridLead}</span>{/if}
        {#if gridSubtitle}
          {#if gridLead}<span class="n-library-card__meta-separator" aria-hidden="true">·</span>{/if}
          <span class="n-library-card__author" title={gridSubtitle}>{gridSubtitle}</span>
        {/if}
        {#if gridSourceName && gridSourceName !== gridSubtitle}
          {#if gridSubtitle || gridLead}<span class="n-library-card__meta-separator" aria-hidden="true">·</span>{/if}
          <span class="n-library-card__source" title={gridSourceName}>{gridSourceName}</span>
        {/if}
      </div>
    {:else if viewMode === "list"}
      <!-- One quiet line of plain text, as in the first-run rows: source or author, status, then
           unread/local marks in the accent color instead of chips. -->
      {@const listMeta = timelineCaption
        ? [gridLead, gridSubtitle, gridSourceName].filter(Boolean)
        : [vm.subtitle, ...vm.metaChips.map(localizeCardLabel)].filter(Boolean)}
      {#if listMeta.length || badges.length}
        <p class="list-meta" class:list-meta--lead={Boolean(gridLead)}>
          {#each listMeta as text, index (index)}
            <span>{text}</span>
          {/each}
          {#each gridLead ? badges.filter((badge) => badge.kind !== "unread") : badges as badge, index (badge.kind + badge.label + index)}
            <span class={`list-mark list-mark-${badge.kind}`}>{localizeCardLabel(badge.label)}</span>
          {/each}
        </p>
      {/if}
    {/if}
  </div>
  {#if viewMode === "list" && showProgress && vm.progress}
    <div class="list-progress">
      <span class="list-progress-label">
        <strong>{vm.progress.primaryLabel}</strong>
        {#if vm.progress.secondaryLabel}{vm.progress.secondaryLabel}{/if}
      </span>
      {#if typeof vm.progress.percent === "number"}
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style={`width:${Math.max(0, Math.min(100, vm.progress.percent * 100))}%;`}></div>
        </div>
      {/if}
    </div>
  {/if}
</button>
{#if onResume && !vm.disabled}
  <button
    type="button"
    class="resume-link"
    onclick={(event) => {
      event.stopPropagation();
      onResume(vm.id);
    }}
    onkeydown={(event) => event.stopPropagation()}
    aria-label={$_("home_continue_resume")}
  >
    <Play size={11} weight="fill" aria-hidden="true" />
    <span>{$_("home_continue_resume")}</span>
  </button>
{/if}
</div>

<style>
  .card-shell {
    position: relative;
    width: 100%;
    min-width: 0;
  }

  .card-shell-list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }

  .card {
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    text-align: left;
    display: flex;
    flex-direction: column;
    min-width: 0;
    color: inherit;
    border-radius: var(--radius-lg);
    transition: background var(--t-base), border-color var(--t-base);
    width: 100%;
  }

  .card.n-library-card {
    gap: var(--library-card-info-gap, calc(7px * var(--component-library-scale, 1)));
    border-radius: var(--component-library-card-shell-radius);
    transition: transform 160ms ease;
    contain: layout style;
  }

  /* No hover lift (DESIGN: covers never rise); overrides the legacy port's translateY. */
  .card.n-library-card:hover {
    transform: none;
  }

  .card.n-library-card:active {
    transform: scale(0.975);
    transition-duration: 90ms;
  }

  .resume-link {
    position: absolute;
    top: calc(10px * var(--component-library-scale, 1));
    right: calc(10px * var(--component-library-scale, 1));
    z-index: var(--component-library-control-z-index);
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: calc(100% - 20px);
    padding: 0 0 4px;
    color: var(--ep-ink-1);
    background: transparent;
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    text-shadow: var(--component-library-card-title-shadow);
    opacity: 0;
    pointer-events: none;
    transition: opacity 150ms var(--ep-ease-out), color 150ms var(--ep-ease-out);
  }

  .resume-link :global(svg) {
    color: var(--ep-accent);
    flex: none;
  }

  .resume-link::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1.5px;
    background: linear-gradient(90deg, var(--ep-accent), transparent);
    transform: scaleX(0.35);
    transform-origin: left center;
    opacity: 0.7;
    transition: transform 200ms var(--ep-ease-out), opacity 200ms var(--ep-ease-out);
  }

  .resume-link:hover::after,
  .resume-link:focus-visible::after {
    transform: scaleX(1);
    opacity: 1;
  }

  .card-shell:hover .resume-link,
  .card-shell:focus-within .resume-link {
    opacity: 1;
    pointer-events: auto;
  }

  .resume-link:hover,
  .resume-link:focus-visible {
    color: var(--ep-accent);
    opacity: 1;
    outline: none;
  }

  /* List rows follow the first-run rows: no frame, a soft surface on hover, a small cover,
     one title line, one quiet meta line and a thin progress line on the right. */
  .card-list {
    display: grid;
    grid-template-columns: var(--library-list-cover-size, calc(46px * var(--component-library-scale, 1))) minmax(0, 1fr) auto;
    gap: calc(14px * var(--component-library-scale, 1));
    align-items: center;
    padding: calc(8px * var(--component-library-scale, 1)) calc(10px * var(--component-library-scale, 1));
    border: none;
    border-radius: var(--radius-lg);
    background: transparent;
  }

  .card-compact,
  .card.n-library-card.card-compact {
    gap: 7px;
  }

  .card:hover .cover {
    filter: var(--component-library-card-cover-hover-filter);
  }

  .card.n-library-card:hover .cover {
    filter: var(--component-library-card-cover-grid-hover-filter);
  }

  :global(.library-scroll-active) .card.n-library-card,
  :global(.library-scroll-active) .cover {
    transition: none;
  }

  :global(.library-scroll-active) .card.n-library-card:hover {
    transform: none;
  }

  :global(.library-scroll-active) .card:hover .cover,
  :global(.library-scroll-active) .card.n-library-card:hover .cover {
    filter: none;
  }

  .card-list:hover {
    background: var(--component-library-card-list-hover-bg);
  }

  .card:hover .title {
    color: var(--text-primary);
  }

  .card:focus-visible {
    outline: none;
  }

  .card:focus-visible .cover-wrap {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .card.card-selected .cover-wrap {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: var(--radius-md);
  }

  .card-list:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .card-list:focus-visible .cover-wrap,
  .card.card-list.card-selected .cover-wrap {
    outline: none;
  }

  .card.card-list.card-selected {
    background: var(--component-library-card-list-selected-bg);
  }

  .card.card-selected .title {
    color: var(--accent-fg);
  }

  .cover-wrap {
    position: relative;
    aspect-ratio: 2 / 3;
    container-type: inline-size;
    overflow: hidden;
    border-radius: var(--radius-md);
    background: var(--bg-raised);
    border: 1px solid var(--border-dim);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .cover-wrap.n-library-card__cover {
    border-radius: var(--library-card-cover-radius, var(--ep-radius-cover));
    background: var(--component-library-card-cover-bg);
    border: 1px solid var(--component-library-card-cover-border);
    box-shadow: inset 0 0 0 1px var(--ep-cover-ring), var(--component-library-card-cover-shadow);
  }

  .cover-wrap.n-library-card__cover::before {
    content: "";
    position: absolute;
    inset: 0 0 auto;
    z-index: var(--component-library-panel-z-index);
    height: 42%;
    background: linear-gradient(to bottom, var(--ep-scrim), transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity 140ms var(--ep-ease-out);
  }

  .card-shell:hover .cover-wrap.n-library-card__cover::before,
  .card-shell:focus-within .cover-wrap.n-library-card__cover::before {
    opacity: 1;
  }

  .card.n-library-card:is(:hover, :focus-visible) .cover-wrap.n-library-card__cover {
    box-shadow: inset 0 0 0 1px var(--ep-cover-ring), var(--ep-shadow-cover);
  }

  .card-list .cover-wrap {
    aspect-ratio: 2 / 3;
    border-radius: var(--radius-md);
    background: var(--component-library-surface);
    border-color: var(--component-library-surface-raised);
  }

  .card-outline-off .cover-wrap {
    border-color: transparent;
    box-shadow: none;
  }

  .cover {
    width: 100%;
    height: 100%;
    transition: filter var(--t-base);
    display: block;
    background: var(--bg-raised);
  }

  .cover-fallback {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-faint);
    background: var(--component-library-cover-fallback-bg);
  }

  .badge-cluster {
    position: absolute;
    display: flex;
    gap: 4px;
    z-index: var(--component-library-control-z-index);
    pointer-events: none;
  }

  .badge-cluster-top-left {
    top: var(--sp-1);
    left: var(--sp-1);
  }

  .badge-cluster-top-right {
    top: var(--sp-1);
    right: var(--sp-1);
  }

  .badge-cluster-bottom-left {
    bottom: var(--sp-1);
    left: var(--sp-1);
  }

  .badge {
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 10px;
    font-weight: bold;
    border-radius: var(--radius-sm);
  }

  .badge.n-library-card__badge {
    min-width: auto;
    min-height: var(--library-card-badge-height, calc(20px * var(--component-library-scale, 1)));
    height: var(--library-card-badge-height, calc(20px * var(--component-library-scale, 1)));
    padding: 0 var(--library-card-badge-padding-x, calc(7px * var(--component-library-scale, 1)));
    border-radius: var(--radius-full);
    background: var(--component-library-card-badge-bg);
    border: 1px solid var(--component-library-card-badge-border);
    color: var(--component-library-card-badge-fg);
    font-family: var(--font-ui);
    font-size: var(--library-card-badge-font-size, 9px);
    font-weight: 800;
    letter-spacing: 0;
    text-transform: none;
    box-shadow: var(--component-library-card-badge-shadow);
  }

  .n-library-card__cover > .n-library-card__badge {
    position: absolute;
    top: var(--library-card-badge-inset, var(--sp-2));
    right: var(--library-card-badge-inset, var(--sp-2));
    display: inline-flex;
    align-items: center;
    min-height: var(--library-card-badge-height, calc(20px * var(--component-library-scale, 1)));
    padding: 0 var(--library-card-badge-padding-x, calc(7px * var(--component-library-scale, 1)));
    border-radius: var(--radius-full);
    background: var(--component-library-card-badge-bg);
    border: 1px solid var(--component-library-card-badge-border);
    color: var(--component-library-card-badge-fg);
    font-family: var(--font-ui);
    font-size: var(--library-card-badge-font-size, 9px);
    font-weight: 800;
    letter-spacing: 0;
    text-transform: none;
    box-shadow: var(--component-library-card-badge-shadow);
  }

  .badge-unread {
    background: var(--component-library-accent-muted-bg);
    color: var(--component-library-accent-fg);
    border: 1px solid var(--component-library-accent-border);
    box-shadow: none;
  }

  .badge-download {
    background: var(--component-library-accent-muted-bg);
    color: var(--component-library-accent-fg);
    border: 1px solid var(--component-library-accent-border);
    box-shadow: none;
  }

  .badge-subtype {
    background: var(--bg-void);
    color: var(--text-primary);
    border: 1px solid var(--border-strong);
  }

  .badge-status {
    background: var(--accent-muted);
    color: var(--accent-fg);
    border: 1px solid var(--accent-dim);
  }

  .select-overlay {
    position: absolute;
    inset: 0;
    background: var(--component-library-card-select-overlay-bg);
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    padding: 6px;
    pointer-events: none;
  }

  .select-check {
    color: var(--text-faint);
    opacity: 0.7;
    transition: color var(--t-base), opacity var(--t-base);
  }

  .select-check.checked {
    color: var(--accent-fg);
    opacity: 1;
  }

  .select-check-empty {
    width: 20px;
    height: 20px;
    border-radius: var(--radius-sm);
    border: 2px solid var(--text-faint);
    background: var(--component-library-card-select-empty-bg);
  }

  .cover-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: var(--component-library-control-z-index);
    height: 3px;
    border-radius: var(--ep-radius-cover-progress);
    background: var(--component-library-card-progress-track-bg);
    overflow: hidden;
    box-shadow: var(--component-library-card-progress-track-shadow);
    pointer-events: none;
  }

  .cover-progress-track::after {
    content: none;
  }

  .cover-progress-fill {
    display: block;
    position: relative;
    z-index: var(--component-library-panel-z-index);
    width: var(--cover-progress-width, 0%);
    max-width: 100%;
    height: 100%;
    min-width: 0;
    overflow: hidden;
    border-radius: var(--component-library-card-progress-fill-radius);
    background: var(--component-library-card-progress-fill-bg);
    box-shadow: var(--component-library-card-progress-fill-shadow);
    transition: width 220ms cubic-bezier(0.2, 0.78, 0.24, 1);
  }

  .cover-progress-fill.has-visible-progress {
    min-width: max(calc(5px * var(--component-library-scale, 1)), 3.2cqw);
  }

  .cover-progress-fill::before,
  .cover-progress-fill::after,
  .cover-progress-wave {
    content: "";
    position: absolute;
    pointer-events: none;
  }

  .cover-progress-fill::before {
    inset: 0 -132px 0 0;
    background-image: var(--component-library-card-progress-liquid-bg);
    background-repeat: repeat-x;
    background-size: 74px 12px, 96px 12px;
    background-position: 0 0, 0 0;
    opacity: 0.6;
    /* Moves the layer, not its background: a transform runs on the compositor, while an animated
       background or mask position repaints every card on every frame. */
    animation: coverProgressLiquidFlow 6.8s linear infinite;
    animation-play-state: paused;
    will-change: transform;
  }

  /* Only the card being pointed at flows. Every visible card flowing at once keeps the compositor
     drawing at full frame rate for as long as the library sits open. */
  .card.library-motion-running:is(:hover, :focus-visible) .cover-progress-fill::before {
    animation-play-state: running;
  }

  .cover-progress-wave {
    inset: 0 -132px 0 0;
    background: var(--component-library-card-progress-liquid-wave-bg);
    mask-image: var(--component-library-card-progress-liquid-wave-mask);
    mask-repeat: repeat-x;
    mask-size: 132px 100%;
    mask-position: 0 0;
    opacity: 0.6;
    animation: coverProgressWaveFlow 6.8s linear infinite;
    animation-play-state: paused;
    will-change: transform;
  }

  .card.library-motion-running:is(:hover, :focus-visible) .cover-progress-wave {
    animation-play-state: running;
  }

  .cover-progress-fill::after {
    inset: 0;
    background: var(--component-library-card-progress-shine-bg);
    opacity: 0.72;
  }

  @keyframes coverProgressLiquidFlow {
    from { transform: translateX(0); }
    to { transform: translateX(-132px); }
  }

  @keyframes coverProgressWaveFlow {
    from { transform: translateX(0); }
    to { transform: translateX(-132px); }
  }

  :global([data-epigraph-idle="true"]) .cover-progress-fill,
  :global([data-epigraph-idle="true"]) .cover-progress-fill::before,
  :global([data-epigraph-idle="true"]) .cover-progress-fill::after,
  :global([data-epigraph-idle="true"]) .cover-progress-wave {
    animation-play-state: paused !important;
  }

  :global(.source-metric-banner.source-metric-banner-compact) {
    top: -4.5cqw;
    left: -4.5cqw;
  }

  .card-copy {
    display: flex;
    flex-direction: column;
    gap: var(--library-card-copy-gap, var(--sp-1));
    margin-top: var(--library-card-copy-margin-top, var(--sp-2));
    min-width: 0;
  }

  .card-title-row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    width: 100%;
    min-width: 0;
  }

  .card-title-row .title {
    display: block;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    max-height: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .card-counts {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex: 0 0 auto;
    min-height: 0;
    margin: 0;
    white-space: nowrap;
    font-family: var(--ep-font-ui);
    font-size: 12px;
    font-weight: var(--weight-semibold);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-shadow: var(--component-library-card-title-shadow);
  }

  .card-counts__downloaded {
    color: var(--ep-ok);
  }

  .card-counts__unread {
    color: var(--ep-accent);
  }

  .card-counts__reading {
    color: var(--ep-ink-3);
  }

  .card-counts__reading--done {
    color: var(--ep-ok);
  }

  .card-copy.n-library-card__info {
    container-type: inline-size;
    gap: var(--library-card-meta-gap, 3px);
    margin-top: 0;
  }

  .card-list .card-copy {
    margin-top: 0;
    justify-content: center;
    gap: 3px;
  }

  .card-compact .card-copy {
    margin-top: 0;
    gap: 0;
  }

  .title {
    min-height: calc(var(--leading-snug) * 2em);
    font-size: var(--text-sm);
    color: var(--text-secondary);
    line-height: var(--leading-snug);
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    transition: color var(--t-base);
  }

  .title.n-library-card__title {
    min-height: 0;
    color: var(--ep-ink-1, var(--component-library-card-title-fg));
    font-family: var(--ep-font-ui, var(--font-ui));
    font-size: var(--library-card-title-font-size, var(--text-xs));
    font-weight: var(--weight-medium);
    line-height: 18px;
    text-shadow: var(--component-library-card-title-shadow);
  }

  .card-title-row .title.n-library-card__title {
    display: block;
    min-height: 0;
    max-height: 100%;
    line-clamp: 1;
    -webkit-line-clamp: 1;
    -webkit-box-orient: initial;
    white-space: nowrap;
  }

  .card-list .title {
    min-height: 0;
    color: var(--text-primary);
    font-size: var(--text-base);
    font-weight: var(--weight-semibold);
    line-clamp: 1;
    -webkit-line-clamp: 1;
  }

  .card-compact .title {
    font-size: var(--library-card-title-font-size, var(--text-xs));
    min-height: calc(var(--leading-snug) * 2em);
  }

  .card-compact .card-title-row .title.n-library-card__title {
    font-size: 12px;
  }

  .n-library-card__meta {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    min-width: 0;
    line-height: 16px;
  }

  .n-library-card__author,
  .n-library-card__vol {
    font-family: var(--ep-font-ui, var(--font-ui));
    font-size: var(--library-card-meta-font-size, 12px);
    letter-spacing: 0;
    text-transform: none;
    color: var(--ep-ink-2, var(--component-library-card-meta-fg));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @container (width < 185px) {
    .card-title-row { gap: 4px; }
    .card-counts { gap: 4px; }
    .n-library-card__meta { gap: 3px; }
    .n-library-card__author { min-width: 0; flex-shrink: 1; }
    .n-library-card__meta .n-library-card__source { flex-shrink: 2; }
  }

  .n-library-card__meta-separator {
    flex: 0 0 auto;
    color: var(--ep-ink-3);
    font-size: var(--library-card-meta-font-size, 12px);
  }

  .n-library-card__lead {
    flex: 0 0 auto;
    color: var(--ep-accent);
    font-family: var(--ep-font-ui);
    font-size: var(--library-card-meta-font-size, 12px);
    font-weight: var(--weight-medium);
    white-space: nowrap;
  }

  .n-library-card__source {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: var(--library-card-meta-font-size, 12px);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .n-library-card__vol {
    color: var(--component-library-card-meta-strong-fg);
    flex-shrink: 0;
  }

  .list-meta {
    display: flex;
    min-width: 0;
    overflow: hidden;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
  }

  .list-meta > span {
    flex-shrink: 0;
  }

  /* The source or author goes first and is the only part that gives way on narrow rows. */
  .list-meta > span:first-child {
    flex-shrink: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .list-meta > span + span::before {
    content: "·";
    margin: 0 var(--sp-2);
    color: var(--text-faint);
  }

  .list-meta--lead > span:first-child {
    flex-shrink: 0;
    color: var(--ep-accent);
    font-weight: var(--weight-medium);
  }

  .list-mark-unread,
  .list-mark-download {
    color: var(--component-library-accent-fg);
    font-weight: var(--weight-medium);
  }

  .list-progress {
    display: grid;
    gap: 6px;
    width: calc(150px * var(--component-library-scale, 1));
    justify-items: end;
  }

  .list-progress-label {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .list-progress-label strong {
    color: var(--text-primary);
    font-weight: var(--weight-medium);
  }

  .progress-track {
    width: 100%;
    height: 3px;
    border-radius: var(--radius-full);
    background: var(--component-library-card-list-bg);
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--accent);
  }
</style>
