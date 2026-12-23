import type { Manga } from "../../lib/types";
import type { NovelDetailRecord } from "../../lib/novels/domain";

/** What the work page's crumb says while the dialog waits behind it: "Migrate 24 works > Comick". */
export interface MigrationPeekTrail {
  /** The migration, named as its dialog is: "Migrate 24 works", "Migrate The Lantern Keeper". */
  migration: string;
  /** The extension the work was found on. */
  source: string;
  sourceIconSrc?: string | null;
}

export type MigrationPeekTarget =
  | { kind: "manga"; manga: Manga; trail?: MigrationPeekTrail }
  | { kind: "novel"; novel: NovelDetailRecord; trail?: MigrationPeekTrail };

/** The host keeps the migration modal mounted and calls returnToMigration when its preview closes. */
export type MigrationPeekHandler = (
  target: MigrationPeekTarget,
  returnToMigration: () => void,
) => void;

export function beginMigrationPeek(
  handler: MigrationPeekHandler | undefined,
  target: MigrationPeekTarget,
  setPeeking: (peeking: boolean) => void,
  restoreFocus: () => void,
): void {
  if (!handler) return;

  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  setPeeking(true);
  let returned = false;
  const returnToMigration = () => {
    if (returned) return;
    returned = true;
    setPeeking(false);
    window.setTimeout(() => {
      if (returnFocus?.isConnected && !returnFocus.closest("[inert]")) returnFocus.focus({ preventScroll: true });
      else restoreFocus();
    }, 0);
  };

  try {
    handler(target, returnToMigration);
  } catch (error) {
    returnToMigration();
    throw error;
  }
}
