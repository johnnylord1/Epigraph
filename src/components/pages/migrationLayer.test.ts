import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const store = {
    activeManga: null as unknown,
    activeNovelDetail: null as unknown,
    activeBookId: null as string | null,
  };
  return {
    store,
    setActiveManga: vi.fn((next: unknown) => {
      store.activeManga = next;
      store.activeNovelDetail = null;
      store.activeBookId = null;
    }),
    setActiveNovelDetail: vi.fn((next: unknown) => {
      store.activeNovelDetail = next;
      store.activeManga = null;
      store.activeBookId = null;
    }),
    setActiveBookId: vi.fn((next: string | null) => {
      store.activeBookId = next;
      store.activeManga = null;
      store.activeNovelDetail = null;
    }),
  };
});

vi.mock("../../store/state.svelte", () => state);

import {
  endMigrationPeek,
  migrationLayer,
  migrationPeekFor,
  openMigrationDialog,
  startMigrationPeek,
} from "./migrationLayer.svelte";
import type { Manga } from "../../lib/types";

function manga(id: number, title: string): Manga {
  return { id, title, inLibrary: false, source: { displayName: "Comick" } } as unknown as Manga;
}

const trail = { migration: "Migrate 24 works", source: "Comick", sourceIconSrc: null };

describe("migration layer", () => {
  beforeEach(() => {
    migrationLayer.dialog = null;
    migrationLayer.peek = null;
    state.store.activeManga = null;
    state.store.activeNovelDetail = null;
    state.store.activeBookId = null;
    vi.clearAllMocks();
  });

  it("shows the match's page and puts the previous page back with the dialog on Back", () => {
    const current = manga(1, "The Lantern Keeper");
    state.store.activeManga = current;
    const returnToMigration = vi.fn();

    startMigrationPeek({ kind: "manga", manga: manga(2, "Lantern Keeper (Comick)"), trail }, returnToMigration);

    expect(state.store.activeManga).toMatchObject({ id: 2 });
    expect(migrationPeekFor("manga", 2)?.trail).toEqual(trail);
    expect(migrationPeekFor("manga", 1)).toBeNull();

    endMigrationPeek();

    expect(state.store.activeManga).toBe(current);
    expect(migrationLayer.peek).toBeNull();
    expect(returnToMigration).toHaveBeenCalledTimes(1);
  });

  it("clears the detail layer on Back when the dialog was opened from a list", () => {
    const returnToMigration = vi.fn();
    startMigrationPeek({ kind: "manga", manga: manga(7, "Ember Road"), trail }, returnToMigration);

    endMigrationPeek();

    expect(state.store.activeManga).toBeNull();
    expect(returnToMigration).toHaveBeenCalledTimes(1);
  });

  it("keeps the first page to return to when a second match is opened", () => {
    const current = manga(1, "The Lantern Keeper");
    state.store.activeManga = current;
    const first = vi.fn();
    const second = vi.fn();

    startMigrationPeek({ kind: "manga", manga: manga(2, "A"), trail }, first);
    startMigrationPeek({ kind: "manga", manga: manga(3, "B"), trail }, second);
    endMigrationPeek();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(state.store.activeManga).toBe(current);
  });

  it("leaves the page alone when the peek ends without a restore", () => {
    const returnToMigration = vi.fn();
    startMigrationPeek({ kind: "manga", manga: manga(2, "A"), trail }, returnToMigration);
    state.setActiveManga.mockClear();

    endMigrationPeek({ restore: false });

    expect(state.setActiveManga).not.toHaveBeenCalled();
    expect(returnToMigration).toHaveBeenCalledTimes(1);
  });

  it("ends a running peek before another dialog opens", () => {
    const returnToMigration = vi.fn();
    startMigrationPeek({ kind: "manga", manga: manga(2, "A"), trail }, returnToMigration);

    openMigrationDialog({ kind: "book", book: { id: "b1" } as never, progress: null, coverSrc: null });

    expect(migrationLayer.peek).toBeNull();
    expect(migrationLayer.dialog?.kind).toBe("book");
    expect(returnToMigration).toHaveBeenCalledTimes(1);
  });
});
