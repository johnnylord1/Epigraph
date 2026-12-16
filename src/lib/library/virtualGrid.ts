import type { LibraryCardVM } from "./contracts";
import type { LibraryViewMode } from "../libraryDisplay";

export type LibraryDensityPreset = "compact" | "default" | "comfort";

export interface LibraryGridGap {
  column: number;
  row: number;
}

// The space between works in pixels. "default" is library.html; the other two move it without
// touching the covers' own size, which the zoom and the column count set.
const LIBRARY_GRID_GAPS: Record<LibraryDensityPreset, Record<LibraryViewMode, LibraryGridGap>> = {
  compact: { grid: { column: 14, row: 20 }, compact_grid: { column: 8, row: 12 }, list: { column: 0, row: 0 } },
  default: { grid: { column: 24, row: 30 }, compact_grid: { column: 14, row: 18 }, list: { column: 0, row: 2 } },
  comfort: { grid: { column: 34, row: 40 }, compact_grid: { column: 20, row: 26 }, list: { column: 0, row: 8 } },
};

export function libraryGridGap(viewMode: LibraryViewMode, density: LibraryDensityPreset = "default"): LibraryGridGap {
  return (LIBRARY_GRID_GAPS[density] ?? LIBRARY_GRID_GAPS.default)[viewMode];
}

export interface VirtualLibraryRow {
  index: number;
  startIndex: number;
  items: LibraryCardVM[];
}

export function buildVirtualLibraryRows(
  items: LibraryCardVM[],
  effectiveColumns: number,
): VirtualLibraryRow[] {
  const columns = Math.max(1, Math.floor(effectiveColumns || 1));
  const rows: VirtualLibraryRow[] = [];

  for (let startIndex = 0; startIndex < items.length; startIndex += columns) {
    rows.push({
      index: rows.length,
      startIndex,
      items: items.slice(startIndex, startIndex + columns),
    });
  }

  return rows;
}

// A natural list row is its 46px 2:3 cover plus 16px of padding; the density can fix the row height.
// Both include the 2px row gap.
export function estimateLibraryVirtualRowSize(viewMode: LibraryViewMode, listRowHeight: number | null = null): number {
  if (viewMode === "list") return (listRowHeight ?? 85) + 2;
  if (viewMode === "compact_grid") return 236;
  return 276;
}

export function virtualRowsToItemRange(
  rowStartIndex: number,
  rowEndIndex: number,
  effectiveColumns: number,
  itemCount: number,
) {
  const columns = Math.max(1, Math.floor(effectiveColumns || 1));
  const startIndex = Math.max(0, Math.min(itemCount, rowStartIndex * columns));
  const endIndex = Math.max(
    startIndex,
    Math.min(itemCount, (rowEndIndex + 1) * columns),
  );

  return { startIndex, endIndex };
}
