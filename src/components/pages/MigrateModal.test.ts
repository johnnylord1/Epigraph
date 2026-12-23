import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Manga } from "../../lib/types";

const {
  gqlMock,
  searchMock,
  ensureServerAwakeForMock,
  waitForSuwayomiGraphqlReadyMock,
  applyMigrationMock,
} = vi.hoisted(() => ({
  applyMigrationMock: vi.fn(),
  gqlMock: vi.fn(),
  searchMock: vi.fn(async (_input: { sourceId: string }) => [] as unknown[]),
  ensureServerAwakeForMock: vi.fn(async () => true),
  waitForSuwayomiGraphqlReadyMock: vi.fn(async () => true),
}));

vi.mock("../../lib/client", () => ({
  gql: gqlMock,
}));

vi.mock("../../lib/queries", () => ({
  GET_SOURCES: "GET_SOURCES",
  FETCH_CHAPTERS: "FETCH_CHAPTERS",
  GET_CHAPTERS: "GET_CHAPTERS",
  GET_LIBRARY: "GET_LIBRARY",
}));

vi.mock("../../lib/serverLifecycle", () => ({
  ensureServerAwakeFor: ensureServerAwakeForMock,
}));

vi.mock("../../lib/suwayomiReadiness", () => ({
  waitForSuwayomiGraphqlReady: waitForSuwayomiGraphqlReadyMock,
}));

vi.mock("../../lib/manga/runtime", () => ({
  fetchSourceMangaChapters: vi.fn(async () => ({ fetchChapters: { chapters: [] } })),
}));

vi.mock("../../lib/discord", () => ({
  setMigrationPresence: vi.fn(),
}));

vi.mock("../../lib/manga/sourceSearch", () => ({
  fetchSourceMangaSearchWithFallback: searchMock,
}));

vi.mock("../../lib/assets/serviceIconResolver", () => ({
  applyServiceIconFallback: vi.fn(),
  resolveServiceIconUrl: vi.fn(() => ""),
}));

vi.mock("../../lib/manga/coverResolver", () => ({
  resolveMangaCoverUrl: vi.fn(() => ""),
}));

vi.mock("../../lib/migration/manga", () => ({
  applyMangaMigrationWithJournal: applyMigrationMock,
  applyMassMangaMigrationWithJournal: vi.fn(),
  previewMassMangaMigration: vi.fn(),
  undoMangaMigration: vi.fn(),
}));

vi.mock("../../store/state.svelte", async () => {
  const actual = await vi.importActual<typeof import("../../store/state.svelte")>("../../store/state.svelte");
  return {
    ...actual,
    addToast: vi.fn(),
    store: {
      ...actual.store,
      settings: {
        ...actual.store.settings,
        preferredExtensionLang: "en",
        serverUrl: "http://127.0.0.1:4567",
        serverBinary: null,
        libraryUpdateIntensity: "medium",
      },
      runtimeResolvedLocalProfileId: "main",
      runtimeResolvedLocalProfileMeta: { label: "MAIN" },
      runtimeServerLabel: "MAIN",
      runtimeServerUrl: "http://127.0.0.1:4567",
    },
  };
});

import MigrateModal from "./MigrateModal.svelte";

const manga: Manga = {
  id: 1,
  title: "Dangerous Dungeon Escape",
  thumbnailUrl: "",
  inLibrary: true,
  source: {
    id: "current-src",
    name: "current",
    lang: "en",
    displayName: "Current Source",
  },
};

// jsdom has no Web Animations; the cards slide to their new place with animate:listFlip.
Element.prototype.getAnimations ??= () => [];
Element.prototype.animate ??= function animate() {
  const animation = { onfinish: null as null | (() => void), cancel() {}, currentTime: 0, finished: Promise.resolve() };
  queueMicrotask(() => animation.onfinish?.());
  return animation as unknown as Animation;
};

const source = (id: string, displayName: string) => ({ id, name: id.replace(/-src$/, ""), displayName, lang: "en", iconUrl: "", isNsfw: false });
const result = (id: number, title: string, sourceId: string) => ({ id, title, thumbnailUrl: "", inLibrary: false, source: { id: sourceId } });

describe("MigrateModal", () => {
  beforeEach(() => {
    gqlMock.mockReset();
    searchMock.mockReset();
    searchMock.mockResolvedValue([]);
    applyMigrationMock.mockReset();
    ensureServerAwakeForMock.mockClear();
    waitForSuwayomiGraphqlReadyMock.mockReset();
    waitForSuwayomiGraphqlReadyMock.mockResolvedValue(true);
  });

  afterEach(() => cleanup());

  test("searches every other source on open and lists each match as soon as its source answers", async () => {
    let releaseSlow!: (value: unknown[]) => void;
    searchMock.mockImplementation(async ({ sourceId }: { sourceId: string }) => {
      if (sourceId === "slow-src") return new Promise<unknown[]>((resolve) => { releaseSlow = resolve; });
      return [result(77, "Dangerous Dungeon Escape", sourceId)];
    });
    gqlMock.mockResolvedValueOnce({
      sources: { nodes: [source("current-src", "Current Source"), source("asura-src", "Asura Scans"), source("slow-src", "Slow Scans")] },
    });

    render(MigrateModal, { props: { manga, currentChapters: [], onClose: vi.fn(), onMigrated: vi.fn() } });

    expect(screen.getByRole("heading", { name: "Migrate Dangerous Dungeon Escape from Current Source" })).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-migration-result="asura-src:77"]')).toBeTruthy());
    expect(screen.getByText("1 of 2 searched")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Use Asura Scans" }).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector('[data-migration-picked="asura-src:77"]')).toBeTruthy();
    expect(searchMock.mock.calls.map(([input]) => input.sourceId).sort()).toEqual(["asura-src", "slow-src"]);

    releaseSlow([]);
    await waitFor(() => expect(screen.getByText("2 of 2 searched")).toBeTruthy());
    expect(document.querySelectorAll("[data-migration-result]")).toHaveLength(1);
  });

  test("skips the original source even before its metadata loads and rejects the original comic", async () => {
    gqlMock.mockResolvedValueOnce({ sources: { nodes: [source("current-src", "Current Source"), source("asura-src", "Asura Scans")] } });
    searchMock.mockResolvedValue([result(manga.id, manga.title, "current-src"), result(77, manga.title, "asura-src")]);
    render(MigrateModal, { props: {
      manga: { ...manga, source: undefined, sourceId: "current-src" }, currentChapters: [], onClose: vi.fn(), onMigrated: vi.fn(),
    } });

    await waitFor(() => expect(screen.getByText("1 of 1 searched")).toBeTruthy());
    expect(searchMock.mock.calls.map(([input]) => input.sourceId)).toEqual(["asura-src"]);
    expect(document.querySelector('[data-migration-result="asura-src:77"]')).toBeTruthy();
  });

  test("keeps each source's closest title, and lists all of one source's results when it is chosen", async () => {
    const titles = ["Dangerous Dungeon Escape", "Dungeon Escape Side Story", "Escape Plan", "Dangerous Love"];
    searchMock.mockImplementation(async ({ sourceId }: { sourceId: string }) => titles.map((title, index) =>
      result((sourceId === "asura-src" ? 100 : 200) + index, title, sourceId)));
    gqlMock.mockResolvedValueOnce({ sources: { nodes: [source("asura-src", "Asura Scans"), source("flame-src", "Flame Scans")] } });

    render(MigrateModal, { props: { manga, currentChapters: [], onClose: vi.fn(), onMigrated: vi.fn() } });

    await waitFor(() => expect(screen.getByText("2 of 2 searched")).toBeTruthy());
    const cards = [...document.querySelectorAll("[data-migration-result]")].map((card) => card.getAttribute("data-migration-result")).sort();
    expect(cards).toEqual(["asura-src:100", "flame-src:200"]);
    expect(screen.getByRole("button", { name: /All\s*2/ }).getAttribute("aria-pressed")).toBe("true");

    const scope = screen.getByRole("combobox", { name: "Sources to search" });
    expect([...scope.querySelectorAll("option")].map((option) => option.textContent)).toEqual(["All 2 sources", "Asura Scans", "Flame Scans"]);
    await fireEvent.change(scope, { target: { value: "asura-src" } });

    await waitFor(() => expect(document.querySelectorAll("[data-migration-result]")).toHaveLength(4));
    expect(searchMock).toHaveBeenCalledTimes(3);
    expect(screen.getByText("1 of 1 searched")).toBeTruthy();
    // A different title says so under the source; the same title does not repeat itself.
    expect(screen.getByText("Escape Plan")).toBeTruthy();
    expect(screen.getAllByText("Dangerous Dungeon Escape").length).toBeGreaterThan(0);
  });

  test("Migrate applies the picked match, with no Keep both", async () => {
    searchMock.mockImplementation(async ({ sourceId }: { sourceId: string }) => [
      result(sourceId === "asura-src" ? 301 : 401, "Dangerous Dungeon Escape", sourceId),
    ]);
    gqlMock.mockResolvedValueOnce({ sources: { nodes: [source("asura-src", "Asura Scans"), source("flame-src", "Flame Scans")] } });
    const newManga = { ...manga, id: 401 };
    applyMigrationMock.mockResolvedValue({ journalEntryId: "journal-1", newManga });
    const onMigrated = vi.fn();

    render(MigrateModal, { props: { manga, currentChapters: [], onClose: vi.fn(), onMigrated } });
    await waitFor(() => expect(screen.getByText("2 of 2 searched")).toBeTruthy());

    await fireEvent.click(screen.getByRole("radio", { name: "Use Flame Scans" }));
    expect(screen.getByRole("radio", { name: "Use Flame Scans" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("button", { name: /Keep both/ })).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Migrate" }));

    await waitFor(() => expect(onMigrated).toHaveBeenCalledWith(newManga));
    expect(applyMigrationMock).toHaveBeenCalledTimes(1);
    expect(applyMigrationMock.mock.calls[0][0]).toMatchObject({ targetSourceId: "flame-src", mode: "migrate", match: { manga: { id: 401 } } });
  });

  test("Enter migrates to the picked match and Esc closes", async () => {
    searchMock.mockImplementation(async ({ sourceId }: { sourceId: string }) => [result(301, "Dangerous Dungeon Escape", sourceId)]);
    gqlMock.mockResolvedValueOnce({ sources: { nodes: [source("asura-src", "Asura Scans")] } });
    applyMigrationMock.mockResolvedValue({ journalEntryId: "journal-1", newManga: { ...manga, id: 301 } });
    const onClose = vi.fn();

    render(MigrateModal, { props: { manga, currentChapters: [], onClose, onMigrated: vi.fn() } });
    await waitFor(() => expect(document.querySelector('[data-migration-result="asura-src:301"]')).toBeTruthy());

    // Enter in the search field searches again instead of migrating.
    await fireEvent.keyDown(screen.getByRole("searchbox", { name: "Search for this work" }), { key: "Enter" });
    expect(applyMigrationMock).not.toHaveBeenCalled();

    await fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(applyMigrationMock).toHaveBeenCalledTimes(1));
    expect(applyMigrationMock.mock.calls[0][0]).toMatchObject({ targetSourceId: "asura-src", mode: "migrate" });

    cleanup();
    gqlMock.mockResolvedValueOnce({ sources: { nodes: [source("asura-src", "Asura Scans")] } });
    render(MigrateModal, { props: { manga, currentChapters: [], onClose, onMigrated: vi.fn() } });
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("shows retry on source load failure and lists installed alternatives after retry", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      gqlMock
        .mockRejectedValueOnce(new Error("Database may be already in use"))
        .mockResolvedValueOnce({
          sources: { nodes: [source("0", "Local source"), source("current-src", "Current Source"), source("asura-src", "Asura Scans")] },
        });

      render(MigrateModal, { props: { manga, currentChapters: [], onClose: vi.fn(), onMigrated: vi.fn() } });

      await waitFor(() => expect(screen.getByText("Database may be already in use")).toBeTruthy());
      expect(screen.queryByText("No other sources installed.")).toBeNull();

      await fireEvent.click(screen.getByRole("button", { name: /refresh/i }));

      const scope = await screen.findByRole("combobox", { name: "Sources to search" });
      expect([...scope.querySelectorAll("option")].map((option) => option.textContent)).toEqual(["1 source", "Asura Scans"]);
      await waitFor(() => expect(searchMock.mock.calls.map(([input]) => input.sourceId)).toEqual(["asura-src"]));
      await waitFor(() => expect(screen.getByText("No matches on these sources. Try another title.")).toBeTruthy());
    } finally {
      errorSpy.mockRestore();
    }
  });
});
