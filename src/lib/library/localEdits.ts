/**
 * Puts this window's unsaved edits back on top of a library file another writer (sync, the cover
 * backfill) changed meanwhile. `base` is the last file this window knew, so a row that differs from
 * it was changed here.
 */

/** What Rust answers when the file moved on since this window read it; nothing was written. */
export const LIBRARY_STATE_STALE = "LIBRARY_STATE_STALE";

export function isStaleLibraryWrite(error: unknown): boolean {
  return (error instanceof Error ? error.message : String(error)).includes(LIBRARY_STATE_STALE);
}

function same(left: unknown, right: unknown): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/** Both sides changed the row: the fields changed here win, the others keep the file's values. */
export function mergeLocalFields<T extends object>(base: T, local: T, remote: T): T {
  const merged = { ...remote } as Record<string, unknown>;
  const before = base as Record<string, unknown>;
  const after = local as Record<string, unknown>;
  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (same(before[field], after[field])) continue;
    if (after[field] === undefined) delete merged[field];
    else merged[field] = after[field];
  }
  return merged as T;
}

export interface LocalRowsOptions<T> {
  key: (row: T) => string;
  /** Resolves a row changed on both sides; without it the local fields win. */
  both?: (local: T, remote: T, base: T | undefined) => T;
  /** Where rows added here go. */
  added?: "first" | "last";
}

export function mergeLocalRows<T extends object>(
  base: readonly T[],
  local: readonly T[],
  remote: readonly T[],
  { key, both, added = "first" }: LocalRowsOptions<T>,
): T[] {
  const baseRows = new Map(base.map((row) => [key(row), row]));
  const localRows = new Map(local.map((row) => [key(row), row]));
  const remoteKeys = new Set(remote.map(key));

  const kept = remote.flatMap((row) => {
    const id = key(row);
    const before = baseRows.get(id);
    const mine = localRows.get(id);
    if (!mine) return before ? [] : [row];
    if ((before && same(before, mine)) || same(mine, row)) return [row];
    if (both) return [both(mine, row, before)];
    return [before ? mergeLocalFields(before, mine, row) : mine];
  });
  // A row the file no longer has was removed there, unless it was never in the file.
  const additions = local.filter((row) => !remoteKeys.has(key(row)) && !baseRows.has(key(row)));
  if (!additions.length) return kept;
  return added === "first" ? [...additions, ...kept] : [...kept, ...additions];
}

export function mergeLocalRecord<V>(
  base: Record<string, V>,
  local: Record<string, V>,
  remote: Record<string, V>,
): Record<string, V> {
  const merged = { ...remote };
  for (const id of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (same(base[id], local[id])) continue;
    if (id in local) merged[id] = local[id]!;
    else delete merged[id];
  }
  return merged;
}
