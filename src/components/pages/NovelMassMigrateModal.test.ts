import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  InstalledNovelSourceDescriptor,
  NovelDetailRecord,
  PersistedNovelChapterEntry,
  PersistedNovelLibraryEntry,
} from "../../lib/novels/domain";
import type { MassNovelMigrationPreviewItem } from "../../lib/migration/novels";

const {
  loadSourcesMock,
  loadLibraryMock,
  previewMock,
  applyMock,
  addToastMock,
} = vi.hoisted(() => ({
  loadSourcesMock: vi.fn(),
  loadLibraryMock: vi.fn(),
  previewMock: vi.fn(),
  applyMock: vi.fn(),
  addToastMock: vi.fn(),
}));

vi.mock("../../lib/novels/automaticClassification", () => ({
  classifyUnclassifiedNovelSources: vi.fn(async () => false),
}));
vi.mock("../../lib/novels/sourceClassificationState", () => ({
  loadNovelSourceClassificationState: vi.fn(async () => ({ version: 1, scopeKey: "profile:main", updatedAtMs: 1, records: [] })),
  peekNovelSourceClassificationState: () => ({ version: 1, scopeKey: "profile:main", updatedAtMs: 1, records: [] }),
}));
vi.mock("../../lib/novels/migrationSafe", () => ({ isNovelSourceMigrationSafe: () => true }));
vi.mock("../../lib/novels/sources", () => ({
  loadTrustedInstalledNovelSources: loadSourcesMock,
  readInstalledNovelDetails: vi.fn(),
  searchInstalledNovelSource: vi.fn(async () => []),
}));
vi.mock("../../lib/novels/libraryState", async () => {
  const actual = await vi.importActual<typeof import("../../lib/novels/libraryState")>("../../lib/novels/libraryState");
  return { ...actual, loadNovelLibraryState: loadLibraryMock };
});
vi.mock("../../lib/migration/novels", () => ({
  previewMassNovelMigration: previewMock,
  applyMassNovelMigrationWithJournal: applyMock,
  undoNovelMigration: vi.fn(),
}));
vi.mock("../../lib/migration/storeIdentity.svelte", () => ({ createStoreMigrationIdentityBridge: vi.fn(() => ({})) }));
vi.mock("../../lib/discord", () => ({ setMigrationPresence: vi.fn() }));
vi.mock("../../lib/assets/serviceIconResolver", () => ({
  applyServiceIconFallback: vi.fn(),
  resolveServiceIconUrl: vi.fn(() => ""),
}));
vi.mock("../../store/state.svelte", async () => {
  const actual = await vi.importActual<typeof import("../../store/state.svelte")>("../../store/state.svelte");
  return {
    ...actual,
    addToast: addToastMock,
    bumpContentSetupVersion: vi.fn(),
    store: {
      ...actual.store,
      runtimeResolvedLocalProfileId: "main",
      runtimeServerUrl: "http://127.0.0.1:4567",
    },
  };
});

import NovelMassMigrateModal from "./NovelMassMigrateModal.svelte";

function installed(pluginId: string, name: string): InstalledNovelSourceDescriptor {
  return {
    pluginId,
    repositoryId: "repo-1",
    repositoryUrl: "https://example.invalid/plugins.json",
    trustState: "trusted",
    name,
    lang: "en",
    site: `https://${pluginId}.example.invalid`,
    version: "1.0.0",
    iconUrl: null,
    artifactUrl: `https://example.invalid/${pluginId}.js`,
    artifactPath: `${pluginId}.js`,
    enabled: true,
  } as InstalledNovelSourceDescriptor;
}

function entry(id: string, title: string, pluginId: string): PersistedNovelLibraryEntry {
  return {
    id,
    title,
    author: null,
    description: null,
    coverUrl: null,
    path: `/fiction/${id}`,
    status: null,
    tags: [],
    source: { repositoryUrl: null, pluginId, sourceId: pluginId },
    chapterCount: 0,
    addedAt: 1,
    updatedAt: 1,
  };
}

function chapters(novelId: string, total: number, read: number): PersistedNovelChapterEntry[] {
  return Array.from({ length: total }, (_, order) => ({
    id: `${novelId}-chapter-${order + 1}`,
    novelId,
    path: `/chapter/${order + 1}`,
    title: `Chapter ${order + 1}`,
    order,
    releaseTime: null,
    unread: order >= read,
  }));
}

function detail(id: string, title: string, chapterCount: number): NovelDetailRecord {
  return {
    id: `scribblehub::${id}`,
    sourceId: "scribblehub",
    title,
    path: `/series/${id}`,
    coverUrl: null,
    author: null,
    description: null,
    status: null,
    tags: [],
    chapterCount,
    chapters: [],
    source: { repositoryUrl: null, pluginId: "scribblehub", sourceId: "scribblehub" },
  };
}

// Heron has a clear match with more chapters, Ember only a near title, and Ash is not on the target.
const items: Record<string, MassNovelMigrationPreviewItem> = {
  heron: {
    currentNovelId: "heron",
    currentTitle: "Heron",
    currentSourceId: "royalroad",
    status: "ready",
    reasonCode: "auto_match",
    match: { detail: detail("heron", "Heron", 6), similarity: 1 },
    preview: null,
  } as MassNovelMigrationPreviewItem,
  ember: {
    currentNovelId: "ember",
    currentTitle: "Ember",
    currentSourceId: "royalroad",
    status: "needs-review",
    reasonCode: "low_confidence_match",
    match: { detail: detail("ember", "The Ember Road", 2), similarity: 0.5 },
    preview: null,
  } as MassNovelMigrationPreviewItem,
  ash: {
    currentNovelId: "ash",
    currentTitle: "Ash",
    currentSourceId: "royalroad",
    status: "blocked",
    reasonCode: "no_match_found",
    match: null,
    preview: null,
  } as MassNovelMigrationPreviewItem,
};

const extension = {
  key: "novels:royalroad",
  kind: "novels",
  name: "Royal Road",
  novelPluginId: "royalroad",
  isInstalled: true,
} as never;

describe("NovelMassMigrateModal", () => {
  beforeEach(() => {
    addToastMock.mockClear();
    loadSourcesMock.mockReset().mockResolvedValue([installed("royalroad", "Royal Road"), installed("scribblehub", "Scribble Hub")]);
    loadLibraryMock.mockReset().mockResolvedValue({
      version: 1,
      scopeKey: "profile:main",
      entries: [
        entry("heron", "Heron", "royalroad"),
        entry("ember", "Ember", "royalroad"),
        entry("ash", "Ash", "royalroad"),
        entry("elsewhere", "Elsewhere", "scribblehub"),
      ],
      chapters: [...chapters("heron", 4, 3), ...chapters("ember", 2, 0), ...chapters("ash", 5, 1)],
      categories: [],
      progress: [],
      bookmarks: [],
      history: [],
      updatedAtMs: null,
    });
    previewMock.mockReset().mockImplementation(async ({ novelIds }: { novelIds: string[] }) => ({
      sourceFrom: "royalroad",
      sourceTo: "scribblehub",
      items: [items[novelIds[0]]],
      readyCount: 0,
      needsReviewCount: 0,
      blockedCount: 0,
    }));
    applyMock.mockReset().mockResolvedValue({
      journalEntryId: "journal-1",
      migratedCount: 2,
      skippedCount: 0,
      migratedNovelIds: ["scribblehub::heron", "scribblehub::ember"],
      nextState: {},
    });
  });

  afterEach(() => cleanup());

  test("lists the source's novels against the picked target and migrates the matches", async () => {
    const onCompleted = vi.fn();
    const { container } = render(NovelMassMigrateModal, { props: { extension, onClose: vi.fn(), onCompleted } });

    await screen.findByRole("heading", { name: "Migrate 3 novels from Royal Road" });
    // The novels' own source is not a place to move them to.
    const targets = await waitFor(() => {
      const found = [...container.querySelectorAll<HTMLButtonElement>("[data-migration-source]")];
      expect(found.map((button) => button.textContent?.trim())).toEqual(["Scribble Hub"]);
      return found;
    });
    await fireEvent.click(targets[0]);

    await waitFor(() => expect(container.querySelectorAll("[data-migration-candidate]")).toHaveLength(3));
    await waitFor(() => expect(screen.getByText("3 of 3")).toBeTruthy());
    expect(previewMock).toHaveBeenCalledTimes(3);

    const filters = [...container.querySelectorAll(".mgd-filter")].map((button) => button.textContent?.trim());
    expect(filters).toEqual(["All3", "Matched1", "Review1", "Not found1"]);

    const rows = [...container.querySelectorAll<HTMLElement>("[data-migration-candidate]")];
    expect(rows.map((row) => row.dataset.migrationCandidate)).toEqual(["ash", "ember", "heron"]);
    expect(rows[2].textContent).toContain("4 chapters · read 3");
    expect(rows[2].textContent).toContain("6 chapters · 2 more");
    expect(rows[1].textContent).toContain("other title");
    expect(rows[0].textContent).toContain("Not on Scribble Hub");

    // The match to review goes too; the novel with no match stays.
    const migrate = container.querySelector<HTMLButtonElement>("[data-novel-mass-migrate]")!;
    expect(migrate.textContent).toContain("Migrate 2");
    await fireEvent.click(migrate);

    await waitFor(() => expect(applyMock).toHaveBeenCalledTimes(1));
    const input = applyMock.mock.calls[0][0];
    expect(input.selectedNovelIds).toEqual(["ember", "heron"]);
    expect(input.preview.sourceTo).toBe("scribblehub");
    expect(input.preview.items.map((item: MassNovelMigrationPreviewItem) => item.status)).toEqual(["ready", "ready"]);
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
    expect(addToastMock).toHaveBeenCalledWith(expect.objectContaining({
      kind: "success",
      body: "Novels moved to Scribble Hub: 2.",
      undo: true,
    }));
  });

  test("leaves a novel out once it is marked Don't migrate", async () => {
    const { container } = render(NovelMassMigrateModal, { props: { extension, onClose: vi.fn() } });

    const target = await waitFor(() => {
      const found = container.querySelector<HTMLButtonElement>("[data-migration-source]");
      expect(found).toBeTruthy();
      return found!;
    });
    await fireEvent.click(target);
    await waitFor(() => expect(screen.getByText("3 of 3")).toBeTruthy());

    await fireEvent.click(screen.getByRole("button", { name: "Actions for Ember" }));
    await fireEvent.click(await screen.findByRole("menuitem", { name: "Don't migrate" }));

    const migrate = container.querySelector<HTMLButtonElement>("[data-novel-mass-migrate]")!;
    await waitFor(() => expect(migrate.textContent).toContain("Migrate 1"));
    await fireEvent.click(migrate);
    await waitFor(() => expect(applyMock).toHaveBeenCalledTimes(1));
    expect(applyMock.mock.calls[0][0].selectedNovelIds).toEqual(["heron"]);
  });
});
