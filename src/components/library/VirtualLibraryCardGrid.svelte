<script lang="ts">
  import type { LibraryCardVM } from "../../lib/library/contracts";
  import type { LibraryViewMode } from "../../lib/libraryDisplay";
  import {
    estimateLibraryVirtualRowSize,
    libraryGridGap,
    virtualRowsToItemRange,
  } from "../../lib/library/virtualGrid";
  import LibraryCard from "./LibraryCard.svelte";
  import {
    DEFAULT_LIBRARY_MOTION_ENVIRONMENT,
    libraryMotionEnvironment,
    type LibraryMotionEnvironment,
  } from "../../lib/library/motionGate";
  import { prefersReducedMotion } from "../../lib/motion/motion";
  import { store } from "../../store/state.svelte";
  import { cubicOut } from "svelte/easing";
  import type { TransitionConfig } from "svelte/transition";
  import { onMount } from "svelte";

  /**
   * One positioned layer per card, keyed by the card id. A filter or a sort only changes each card's
   * position, so the cards that stay glide to their new place, new ones fade in and removed ones fade
   * out, instead of every row being torn down and rebuilt. Above `virtualizeAfter` only the cards near
   * the viewport are rendered; below it every card is.
   */
  type Props = {
    items?: LibraryCardVM[];
    itemCount?: number;
    getItem?: (index: number) => LibraryCardVM | null | undefined;
    getItemId?: (index: number) => string;
    viewMode?: LibraryViewMode;
    effectiveColumns?: number;
    listRowHeight?: number | null;
    scrollElement?: HTMLElement | null;
    showProgress?: boolean;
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
    onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
    virtualizeAfter?: number;
    active?: boolean;
    panelMotionEnabled?: boolean;
    /**
     * A recent's wall: the day of each card ("Today", "Yesterday"…), in card order. A rail runs above
     * every row where a day starts and names it at the day's first card; in List it is a heading over
     * the day's first row.
     */
    dayLabels?: readonly string[] | null;
  };

  let {
    items = [],
    itemCount,
    getItem,
    getItemId,
    viewMode = "grid",
    effectiveColumns = 1,
    listRowHeight = null,
    scrollElement = null,
    showProgress = true,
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
    onVisibleRangeChange,
    virtualizeAfter = 1200,
    active = true,
    panelMotionEnabled = true,
    dayLabels = null,
  }: Props = $props();

  // library-history.html `.grid.tl .dl`: a 16px rail and 12px under it; in List the day's first row
  // drops 48px (30px at the top) and its heading sits 26px above it.
  const DAY_RAIL_SPACE = 28;
  const LIST_DAY_SPACE = 48;
  const LIST_FIRST_DAY_SPACE = 30;

  let motionEnvironment: LibraryMotionEnvironment = $state(DEFAULT_LIBRARY_MOTION_ENVIRONMENT);

  // "Auto" fills the row like the mockup's `repeat(auto-fill, minmax(min, 1fr))`: 150px covers
  // with a 24px gutter in the grid, 104px covers with a 14px gutter in the compact grid. The density
  // setting moves the gutters.
  const density = $derived(store.settings.libraryDensityPreset ?? "default");
  const densityGap = $derived(libraryGridGap(viewMode, density));
  const autoColumns = $derived(store.settings.libraryPreferredGridColumns === "auto");
  const autoGrid = $derived(viewMode === "grid" && autoColumns);
  const autoCompact = $derived(viewMode === "compact_grid" && autoColumns);
  const safeColumns = $derived.by(() => {
    if (viewMode === "list") return 1;
    if (autoGrid && viewportWidth > 0) return Math.max(1, Math.floor((viewportWidth + densityGap.column) / (150 + densityGap.column)));
    if (autoCompact && viewportWidth > 0) return Math.max(1, Math.floor((viewportWidth + densityGap.column) / (104 + densityGap.column)));
    return Math.max(1, effectiveColumns || 1);
  });
  const resolvedItemCount = $derived(itemCount ?? items.length);
  const shouldVirtualize = $derived(resolvedItemCount > virtualizeAfter);
  const virtualRowCount = $derived(Math.ceil(resolvedItemCount / safeColumns));

  let gridEl: HTMLDivElement | null = $state(null);
  let gapProbe: HTMLSpanElement | null = $state(null);
  let viewportWidth = $state(0);
  let columnGapPx = $state(0);
  let rowGapPx = $state(0);
  let measuredItemHeight = $state(0);
  let viewportScrollTop = $state(0);
  let viewportClientHeight = $state(0);

  // Only the default density takes its gutters from the stylesheet.
  const measuresGap = $derived(viewMode !== "list" && density === "default");
  const columnGap = $derived((measuresGap && columnGapPx) || densityGap.column);
  const rowGap = $derived((measuresGap && rowGapPx) || densityGap.row);
  const columnWidth = $derived.by(() => {
    const usable = Math.max(0, viewportWidth - columnGap * (safeColumns - 1));
    return usable > 0 ? usable / safeColumns : 148;
  });
  const estimatedItemHeight = $derived.by(() => {
    if (viewMode === "list") return estimateLibraryVirtualRowSize(viewMode, listRowHeight) - 2;
    const copyHeight = viewMode === "compact_grid" ? 25 : 47;
    return Math.max(
      estimateLibraryVirtualRowSize(viewMode) - libraryGridGap(viewMode).row,
      Math.ceil(columnWidth * 1.5 + copyHeight),
    );
  });
  // A fixed list row height becomes the cover width: the row is the 2:3 cover plus 8px of padding
  // above and below, both at the library scale.
  const listCoverStyle = $derived(
    viewMode === "list" && listRowHeight
      ? `--library-list-cover-size:max(20px, calc((${listRowHeight}px - 16px * var(--component-library-scale, 1)) / 1.5));`
      : "",
  );
  const rowSize = $derived(Math.max(1, (measuredItemHeight || estimatedItemHeight) + rowGap));
  const timelineDays = $derived(
    dayLabels && resolvedItemCount > 0 && dayLabels.length === resolvedItemCount ? dayLabels : null,
  );
  // With day rails the rows are no longer evenly spaced: `tops[row]` is where a row's rail (or, without
  // one, its cards) starts and `extras[row]` the space the rail takes above the cards.
  const timelineRows = $derived.by(() => {
    const days = timelineDays;
    if (!days) return null;
    const columns = safeColumns;
    const tops = new Array<number>(virtualRowCount + 1);
    const extras = new Array<number>(virtualRowCount);
    let top = 0;
    for (let row = 0; row < virtualRowCount; row += 1) {
      const start = row * columns;
      const end = Math.min(days.length, start + columns);
      let dayStarts = false;
      for (let index = start; index < end && !dayStarts; index += 1) {
        dayStarts = isDayStart(days, index);
      }
      const extra = !dayStarts ? 0 : viewMode !== "list" ? DAY_RAIL_SPACE : row === 0 ? LIST_FIRST_DAY_SPACE : LIST_DAY_SPACE;
      tops[row] = top;
      extras[row] = extra;
      top += extra + rowSize;
    }
    tops[virtualRowCount] = top;
    return { tops, extras };
  });
  const totalSize = $derived(
    Math.max(0, (timelineRows ? timelineRows.tops[virtualRowCount] : virtualRowCount * rowSize) - rowGap),
  );
  const overscanRows = $derived(viewMode === "list" ? 5 : 4);

  const visibleStartRow = $derived(
    shouldVirtualize
      ? Math.max(0, rowAtOffset(viewportScrollTop) - overscanRows)
      : 0,
  );
  const visibleEndRow = $derived(
    shouldVirtualize
      ? Math.min(
          virtualRowCount,
          timelineRows
            ? rowAtOffset(viewportScrollTop + Math.max(viewportClientHeight, rowSize * 3)) + 1 + overscanRows
            : visibleStartRow
              + Math.ceil(Math.max(viewportClientHeight, rowSize * 3) / rowSize)
              + overscanRows * 2,
        )
      : virtualRowCount,
  );
  const renderedItems = $derived.by(() => {
    const start = visibleStartRow * safeColumns;
    const end = Math.min(resolvedItemCount, visibleEndRow * safeColumns);
    const rendered: Array<{ index: number; vm: LibraryCardVM; rail: DayRail | null }> = [];
    for (let index = start; index < end; index += 1) {
      const vm = resolveItem(index);
      if (vm) rendered.push({ index, vm, rail: dayRailAt(index) });
    }
    return rendered;
  });

  // Identity of the list as a whole (order included). It changes on a filter, sort or new data,
  // never on scroll or resize, so only those changes animate.
  const listFingerprint = $derived.by(() => {
    let hash = resolvedItemCount;
    for (let index = 0; index < resolvedItemCount; index += 1) {
      const id = resolveItemId(index);
      for (let char = 0; char < id.length; char += 1) {
        hash = (Math.imul(hash, 31) + id.charCodeAt(char)) | 0;
      }
      hash = (Math.imul(hash, 31) + index) | 0;
    }
    return hash;
  });

  let reflowing = $state(false);
  let reflowTimer: ReturnType<typeof setTimeout> | null = null;
  let lastFingerprint: number | null = null;
  let lastColumns = 0;
  // Read by the intro/outro functions when an item enters or leaves; deliberately not reactive.
  let animateMembership = false;
  const REFLOW_MS = 420;

  // Runs before the DOM update, so the transition is in place before the cards get their new
  // positions and before entering/leaving cards run their intro/outro.
  $effect.pre(() => {
    const fingerprint = listFingerprint;
    const columns = safeColumns;
    const changed = lastFingerprint !== null && fingerprint !== lastFingerprint && columns === lastColumns;
    lastFingerprint = fingerprint;
    lastColumns = columns;
    if (!changed || !active || !motionAllowed()) return;
    animateMembership = true;
    reflowing = true;
    if (reflowTimer) clearTimeout(reflowTimer);
    reflowTimer = setTimeout(() => {
      reflowTimer = null;
      reflowing = false;
      animateMembership = false;
    }, REFLOW_MS);
  });

  function motionAllowed() {
    return motionEnvironment.motionEnabled && !prefersReducedMotion();
  }

  function cardEnter(_node: Element, { index }: { index: number }): TransitionConfig {
    if (!animateMembership) return { duration: 0 };
    const order = Math.max(0, index - visibleStartRow * safeColumns);
    return {
      delay: Math.min(order, 12) * 18,
      duration: 260,
      easing: cubicOut,
      css: (t) => `opacity:${t};scale:${0.94 + 0.06 * t}`,
    };
  }

  // Svelte keeps a card's first exit options for as long as the card lives. Were the duration fixed
  // then, a card that once faded out and came back would leave with a fade beside cards that leave at
  // once, and that mixed group is never removed: its cards stay on screen over the new layout. Read
  // when the exit starts, the duration is the same for the whole group.
  function cardExit(_node: Element): TransitionConfig {
    return {
      get duration() {
        return animateMembership ? 160 : 0;
      },
      easing: cubicOut,
      css: (t) => `opacity:${t};scale:${0.96 + 0.04 * t}`,
    };
  }

  onMount(() => {
    const unsubscribe = libraryMotionEnvironment.subscribe((environment) => {
      motionEnvironment = environment;
    });
    return () => {
      unsubscribe();
      if (reflowTimer) clearTimeout(reflowTimer);
    };
  });

  // Width of the grid and the real gap sizes (theme tokens with clamp() resolve only in layout).
  $effect(() => {
    const el = gridEl;
    if (!active || !el) return;
    const read = () => {
      const width = el.clientWidth;
      if (width > 0 && Math.abs(width - viewportWidth) >= 1) viewportWidth = width;
      if (gapProbe) {
        if (gapProbe.offsetWidth > 0) columnGapPx = gapProbe.offsetWidth;
        if (gapProbe.offsetHeight > 0) rowGapPx = gapProbe.offsetHeight;
      }
    };
    // The observer's first callback lands after layout and before paint, so reading here
    // would only force an extra synchronous layout when the section becomes active.
    if (typeof ResizeObserver === "undefined") {
      read();
      return;
    }
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  });

  // One card's real height drives the row size; all cards share the same shape.
  $effect(() => {
    const el = gridEl;
    const firstId = renderedItems[0]?.vm.id;
    if (!active || !el || !firstId || typeof ResizeObserver === "undefined") return;
    const first = el.querySelector<HTMLElement>(":scope > .grid-item > *");
    if (!first) return;
    const observer = new ResizeObserver(() => {
      const height = first.offsetHeight;
      if (height > 0 && Math.abs(height - measuredItemHeight) >= 1) measuredItemHeight = height;
    });
    observer.observe(first);
    return () => observer.disconnect();
  });

  $effect(() => {
    const el = scrollElement;
    if (!active || !shouldVirtualize || !el) return;
    let syncFrame: number | null = null;

    const syncViewport = () => {
      const gridTop = gridEl?.offsetTop ?? 0;
      viewportScrollTop = Math.max(0, el.scrollTop - gridTop);
      viewportClientHeight = el.clientHeight;
    };
    const scheduleViewportSync = () => {
      if (syncFrame !== null) return;
      syncFrame = requestAnimationFrame(() => {
        syncFrame = null;
        syncViewport();
      });
    };

    // The first callback comes after layout and before paint: reading here instead would lay out
    // every card just created, synchronously. It also follows the window's height.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncViewport);
    if (observer) observer.observe(el);
    else syncViewport();
    el.addEventListener("scroll", scheduleViewportSync, { passive: true });
    return () => {
      observer?.disconnect();
      el.removeEventListener("scroll", scheduleViewportSync);
      if (syncFrame !== null) cancelAnimationFrame(syncFrame);
    };
  });

  $effect(() => {
    if (!active || !onVisibleRangeChange) return;
    if (!shouldVirtualize) {
      onVisibleRangeChange(0, Math.min(resolvedItemCount, safeColumns * 8));
      return;
    }
    const range = virtualRowsToItemRange(
      visibleStartRow,
      Math.max(visibleStartRow, visibleEndRow - 1),
      safeColumns,
      resolvedItemCount,
    );
    onVisibleRangeChange(range.startIndex, range.endIndex);
  });

  function resolveItem(index: number): LibraryCardVM | null {
    return getItem?.(index) ?? items[index] ?? null;
  }

  function resolveItemId(index: number): string {
    return getItemId?.(index) ?? items[index]?.id ?? String(index);
  }

  function itemStyle(index: number): string {
    const row = Math.floor(index / safeColumns);
    const column = index % safeColumns;
    const x = column * (columnWidth + columnGap);
    const y = timelineRows ? timelineRows.tops[row] + timelineRows.extras[row] : row * rowSize;
    return `width:${columnWidth}px;transform:translate3d(${x}px,${y}px,0);`;
  }

  type DayRail = { label: string; end: boolean };

  function isDayStart(days: readonly string[], index: number): boolean {
    return index === 0 || days[index] !== days[index - 1];
  }

  /** The last row whose top is at or above `offset`. */
  function rowAtOffset(offset: number): number {
    if (!timelineRows) return Math.floor(offset / rowSize);
    const { tops } = timelineRows;
    let low = 0;
    let high = Math.max(0, virtualRowCount - 1);
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (tops[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  // Every card of a row where a day starts carries a piece of the rail; the day's first card names it and
  // the hairline crosses the gutter until the day's last card or the row's end.
  function dayRailAt(index: number): DayRail | null {
    const days = timelineDays;
    if (!days || !timelineRows) return null;
    const row = Math.floor(index / safeColumns);
    if (!timelineRows.extras[row]) return null;
    const starts = isDayStart(days, index);
    if (viewMode === "list") return starts ? { label: days[index], end: true } : null;
    const dayEnds = index === days.length - 1 || days[index + 1] !== days[index];
    const rowEnds = index % safeColumns === safeColumns - 1;
    return { label: starts ? days[index] : "", end: dayEnds || rowEnds };
  }
</script>

<div
  class="virtual-grid"
  class:is-windowed={shouldVirtualize}
  class:is-reflowing={reflowing}
  class:grid-auto={autoGrid}
  class:grid-compact={viewMode === "compact_grid"}
  class:grid-list={viewMode === "list"}
  bind:this={gridEl}
  style={`height:${totalSize}px;--day-rail-gutter:${columnGap}px;${listCoverStyle}`}
>
  <span class="gap-probe" aria-hidden="true" bind:this={gapProbe}></span>
  {#each renderedItems as item (item.vm.id)}
    <div
      class="grid-item"
      data-index={item.index}
      style={itemStyle(item.index)}
      in:cardEnter={{ index: item.index }}
      out:cardExit
    >
      <LibraryCard
        vm={item.vm}
        {viewMode}
        {showProgress}
        showCounts={store.settings.libraryShowCounts ?? true}
        {showOutline}
        {showSelectableState}
        {onOpen}
        {onResume}
        {onContextMenu}
        {onPointerDown}
        {onPointerUp}
        {onPointerLeave}
        {onCoverLoad}
        {onCoverError}
        panelActive={active}
        {scrollElement}
        {motionEnvironment}
        {panelMotionEnabled}
      />
      {#if item.rail}
        <span class="day-rail" class:is-end={item.rail.end}>{#if item.rail.label}<b>{item.rail.label}</b>{/if}</span>
      {/if}
    </div>
  {/each}
</div>

<style>
  .virtual-grid {
    position: relative;
    z-index: var(--component-library-panel-z-index);
    isolation: isolate;
    width: 100%;
    min-height: 1px;
    contain: layout style;
  }

  .gap-probe {
    position: absolute;
    top: 0;
    left: 0;
    width: var(--library-grid-column-gap, 24px);
    height: var(--library-grid-row-gap, 30px);
    visibility: hidden;
    pointer-events: none;
  }

  .virtual-grid.grid-compact .gap-probe {
    width: var(--library-grid-compact-column-gap, 14px);
    height: var(--library-grid-compact-row-gap, 18px);
  }

  .grid-item {
    position: absolute;
    top: 0;
    left: 0;
    min-width: 0;
    will-change: transform;
  }

  .grid-item > :global(*) {
    width: 100%;
  }

  .grid-item > .day-rail {
    position: absolute;
    top: -28px;
    left: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 16px;
    color: var(--ep-ink-2);
    font: 500 12px/16px var(--ep-font-ui);
    white-space: nowrap;
    pointer-events: none;
  }

  .day-rail b {
    font-weight: 500;
  }

  .day-rail::after {
    content: "";
    flex: 1;
    height: 1px;
    margin-right: calc(var(--day-rail-gutter, 24px) * -1);
    background: var(--ep-line);
  }

  .day-rail.is-end::after {
    margin-right: 0;
  }

  .virtual-grid.grid-list .grid-item > .day-rail {
    top: -26px;
    right: calc(10px * var(--component-library-scale, 1));
    left: calc(10px * var(--component-library-scale, 1));
    width: auto;
  }

  /* Only while a filter or sort settles: cards that stay glide to their new slot. */
  .virtual-grid.is-reflowing .grid-item {
    transition: transform 360ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
</style>
