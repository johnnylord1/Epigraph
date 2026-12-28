export interface RestoreInstallProgress {
  done: number;
  total: number;
  /** What is being installed right now. */
  current: string | null;
}

/** About half of an import that installs extensions goes to them; without any, the bar is all restore. */
const INSTALL_SHARE = 0.45;
/** Works come in up to here; the rest is what follows them (categories, library refresh). */
const IMPORT_SHARE = 0.95;

/** One bar for the whole import: installing what the backup needs, then restoring it. */
export function restoreStageProgress(installs: RestoreInstallProgress | null, restored: number): number {
  if (!installs || installs.total === 0) return Math.min(1, Math.max(0, restored));
  const share = INSTALL_SHARE;
  // Once works come in, the installs are over, whatever became of each.
  const installed = restored > 0 ? 1 : Math.min(1, installs.done / installs.total);
  return Math.min(1, share * installed + (1 - share) * Math.min(1, Math.max(0, restored)));
}

/** How many of `total` works the given progress of a comics restore stands for. */
export function restoredWorkCount(restored: number, total: number): number {
  return Math.min(total, Math.round((Math.max(0, restored) / IMPORT_SHARE) * total));
}
