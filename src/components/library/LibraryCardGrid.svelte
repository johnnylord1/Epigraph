<script lang="ts">
  import type { LibraryCardVM } from "../../lib/library/contracts";
  import { store } from "../../store/state.svelte";
  import LibraryCard from "./LibraryCard.svelte";

  /**
   * Shared grid invariant:
   * - render identity is always vm.id
   * - vm.id must be stable across filtering, sorting, and tab switches
   */
  type Props = {
    items: LibraryCardVM[];
    viewMode?: "grid" | "compact_grid" | "list";
    effectiveColumns?: number;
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
  };

  let {
    items,
    viewMode = "grid",
    effectiveColumns = 1,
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
  }: Props = $props();

  const gridStyle = $derived(
    viewMode === "list"
      ? ""
      : `--library-columns:${Math.max(1, effectiveColumns)};`,
  );
</script>

<div class="grid" class:grid-auto={viewMode === "grid" && store.settings.libraryPreferredGridColumns === "auto"} class:grid-compact={viewMode === "compact_grid"} class:grid-compact-auto={viewMode === "compact_grid" && store.settings.libraryPreferredGridColumns === "auto"} class:grid-list={viewMode === "list"} style={gridStyle}>
  {#each items as vm (vm.id)}
    <LibraryCard
      {vm}
      {viewMode}
      {showProgress}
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
    />
  {/each}
</div>

<style>
  .grid {
    position: relative;
    z-index: var(--component-library-panel-z-index);
    isolation: isolate;
    display: grid;
    grid-template-columns: repeat(var(--library-columns, 1), minmax(0, 1fr));
    gap: var(--library-grid-row-gap, 40px) var(--library-grid-column-gap, 24px);
    align-items: start;
    justify-content: stretch;
  }

  .grid-compact {
    gap: var(--library-grid-compact-row-gap, 18px) var(--library-grid-compact-column-gap, 14px);
  }

  .grid-auto {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }

  .grid-compact-auto {
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  }

  .grid-list {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
</style>
