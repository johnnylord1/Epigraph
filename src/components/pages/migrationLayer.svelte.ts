import type { Chapter, Manga } from "../../lib/types";
import type { ActiveNovelDetailState } from "../../lib/novels/domain";
import type { BookEntry, BookProgress } from "../../lib/books/types";
import { setActiveBookId, setActiveManga, setActiveNovelDetail, store } from "../../store/state.svelte";
import type { MigrationPeekTarget, MigrationPeekTrail } from "./migrationPeek";

// A migration dialog for one work lives here rather than inside the work's page, so it survives a
// look at a match: a click on a card opens that work's page in place of the current one, the usual
// Back puts the previous page back and the dialog returns exactly as it was, its search still going.

export type MigrationDialogRequest =
  | { kind: "manga"; manga: Manga; currentChapters: Chapter[]; onMigrated: (next: Manga) => void }
  | { kind: "novel"; active: ActiveNovelDetailState; onMigrated: (next: ActiveNovelDetailState) => void }
  | { kind: "book"; book: BookEntry; progress: BookProgress | null; coverSrc: string | null };

interface DetailSnapshot {
  manga: Manga | null;
  novel: ActiveNovelDetailState | null;
  bookId: string | null;
}

export interface MigrationPeekSession {
  kind: "manga" | "novel";
  /** The work on show, so its page knows it was opened from the dialog. */
  workId: string;
  trail: MigrationPeekTrail;
  restore: DetailSnapshot;
  returnToMigration: () => void;
}

class MigrationLayerState {
  dialog = $state.raw<MigrationDialogRequest | null>(null);
  peek = $state.raw<MigrationPeekSession | null>(null);
}

export const migrationLayer = new MigrationLayerState();

export function openMigrationDialog(request: MigrationDialogRequest) {
  if (migrationLayer.peek) endMigrationPeek({ restore: false });
  migrationLayer.dialog = request;
}

export function closeMigrationDialog() {
  migrationLayer.dialog = null;
}

function fallbackTrail(target: MigrationPeekTarget): MigrationPeekTrail {
  const source = target.kind === "manga"
    ? target.manga.source?.displayName ?? ""
    : target.novel.source.sourceName ?? target.novel.source.pluginName ?? "";
  return { migration: "", source, sourceIconSrc: null };
}

/** The MigrationPeekHandler every migration dialog takes: show the work's page over the current one. */
export function startMigrationPeek(target: MigrationPeekTarget, returnToMigration: () => void) {
  migrationLayer.peek?.returnToMigration();
  const restore: DetailSnapshot = migrationLayer.peek?.restore ?? {
    manga: store.activeManga,
    novel: store.activeNovelDetail,
    bookId: store.activeBookId,
  };
  const trail = target.trail ?? fallbackTrail(target);
  if (target.kind === "manga") {
    migrationLayer.peek = { kind: "manga", workId: String(target.manga.id), trail, restore, returnToMigration };
    setActiveManga(target.manga);
  } else {
    migrationLayer.peek = { kind: "novel", workId: target.novel.id, trail, restore, returnToMigration };
    setActiveNovelDetail({ novel: target.novel, inLibrary: false });
  }
}

/** The page a migration dialog opened, when it is this work; null otherwise. */
export function migrationPeekFor(kind: "manga" | "novel", workId: string | number | null | undefined): MigrationPeekSession | null {
  const peek = migrationLayer.peek;
  if (!peek || workId === null || workId === undefined) return null;
  return peek.kind === kind && peek.workId === String(workId) ? peek : null;
}

/**
 * Back from the work's page: the previous page returns (unless something else already replaced
 * it) and the dialog with it.
 */
export function endMigrationPeek({ restore = true }: { restore?: boolean } = {}) {
  const peek = migrationLayer.peek;
  if (!peek) return;
  migrationLayer.peek = null;
  if (restore) {
    const previous = peek.restore;
    if (previous.manga) {
      setActiveManga(previous.manga);
    } else if (previous.novel) {
      setActiveNovelDetail(previous.novel);
    } else if (previous.bookId) {
      setActiveBookId(previous.bookId);
    } else {
      store.activeManga = null;
      store.activeNovelDetail = null;
      store.activeBookId = null;
    }
  }
  peek.returnToMigration();
}
