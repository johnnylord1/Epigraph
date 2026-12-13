import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ActiveNovelDetailState, InstalledNovelSourceDescriptor, NovelDetailRecord } from "../../lib/novels/domain";
import type { PersistedNovelSourceClassificationState } from "../../lib/novels/sourceClassificationState";

const {
  loadTrustedInstalledNovelSourcesMock,
  loadClassificationStateMock,
  classifyUnclassifiedNovelSourcesMock,
  searchInstalledNovelSourceMock,
  readInstalledNovelDetailsMock,
  applyNovelMigrationMock,
} = vi.hoisted(() => ({
  loadTrustedInstalledNovelSourcesMock: vi.fn(),
  loadClassificationStateMock: vi.fn(),
  classifyUnclassifiedNovelSourcesMock: vi.fn(),
  searchInstalledNovelSourceMock: vi.fn(),
  readInstalledNovelDetailsMock: vi.fn(),
  applyNovelMigrationMock: vi.fn(),
}));

vi.mock("../../lib/novels/sources", () => ({
  loadTrustedInstalledNovelSources: loadTrustedInstalledNovelSourcesMock,
  readInstalledNovelDetails: readInstalledNovelDetailsMock,
  searchInstalledNovelSource: searchInstalledNovelSourceMock,
}));

vi.mock("../../lib/novels/sourceClassificationState", () => ({
  // A fresh profile: nothing classified yet when the modal first renders.
  peekNovelSourceClassificationState: () => ({ version: 1, scopeKey: "profile:main", updatedAtMs: null, records: [] }),
  loadNovelSourceClassificationState: loadClassificationStateMock,
}));

vi.mock("../../lib/novels/automaticClassification", () => ({
  classifyUnclassifiedNovelSources: classifyUnclassifiedNovelSourcesMock,
}));

vi.mock("../../lib/novels/libraryState", () => ({
  buildNovelDetailRecordFromLibrary: vi.fn(),
  getNovelLibraryChapters: vi.fn(),
  getNovelLibraryEntry: vi.fn(),
  loadNovelLibraryState: vi.fn(),
}));

vi.mock("../../lib/migration/novels", () => ({
  applyNovelMigrationWithJournal: applyNovelMigrationMock,
  undoNovelMigration: vi.fn(),
}));

vi.mock("../../lib/migration/storeIdentity.svelte", () => ({
  createStoreMigrationIdentityBridge: vi.fn(),
}));

vi.mock("../../lib/discord", () => ({
  setMigrationPresence: vi.fn(),
}));

vi.mock("../../lib/assets/serviceIconResolver", () => ({
  applyServiceIconFallback: vi.fn(),
  resolveServiceIconUrl: vi.fn(() => ""),
}));

vi.mock("../../store/state.svelte", async () => {
  const actual = await vi.importActual<typeof import("../../store/state.svelte")>("../../store/state.svelte");
  return {
    ...actual,
    addToast: vi.fn(),
    store: {
      ...actual.store,
      runtimeResolvedLocalProfileId: "main",
      runtimeServerUrl: "http://127.0.0.1:4567",
    },
  };
});

import NovelMigrateModal from "./NovelMigrateModal.svelte";

function installed(pluginId: string, name: string, lang: string): InstalledNovelSourceDescriptor {
  return {
    pluginId,
    repositoryId: "repo-1",
    repositoryUrl: "https://example.invalid/plugins.min.json",
    trustState: "trusted",
    name,
    lang,
    site: `https://${pluginId}.example.invalid`,
    version: "1.0.0",
    iconUrl: null,
    artifactUrl: `https://example.invalid/${pluginId}.js`,
    artifactPath: `${pluginId}.js`,
    enabled: true,
  };
}

function classified(records: Array<{ pluginId: string; lang: string; status: PersistedNovelSourceClassificationState["records"][number]["status"] }>): PersistedNovelSourceClassificationState {
  return {
    version: 1,
    scopeKey: "profile:main",
    updatedAtMs: 1,
    records: records.map((record) => ({
      ...record,
      repositoryId: "repo-1",
      repositoryUrl: "https://example.invalid/plugins.min.json",
      version: "1.0.0",
      notes: "Automatic smoke passed.",
      baselineStatus: record.status,
      baselineNotes: null,
      issues: [],
      smoke: { pluginLoadConfirmed: true, searchConfirmed: true, detailsConfirmed: true, chapterConfirmed: true },
      filterKeys: [],
      pluginSettingsKeys: [],
      classifiedAtMs: 1,
    })),
  };
}

const active: ActiveNovelDetailState = {
  inLibrary: true,
  novel: {
    id: "novel-1",
    sourceId: "centralnovel",
    title: "Eighty Six",
    path: "/novel/86",
    coverUrl: null,
    author: null,
    description: null,
    status: null,
    tags: [],
    chapterCount: 12,
    chapters: [],
    source: { sourceName: "Central Novel" },
  } as unknown as NovelDetailRecord,
};

describe("NovelMigrateModal", () => {
  beforeEach(() => {
    loadTrustedInstalledNovelSourcesMock.mockReset();
    loadClassificationStateMock.mockReset();
    classifyUnclassifiedNovelSourcesMock.mockReset();
    classifyUnclassifiedNovelSourcesMock.mockResolvedValue(false);
    searchInstalledNovelSourceMock.mockReset();
    searchInstalledNovelSourceMock.mockResolvedValue([]);
    readInstalledNovelDetailsMock.mockReset();
    applyNovelMigrationMock.mockReset();
  });

  afterEach(() => cleanup());

  test("offers every installed source that passed its install smoke, without a cohort gate", async () => {
    loadTrustedInstalledNovelSourcesMock.mockResolvedValue([
      installed("centralnovel", "Central Novel", "pt"),
      installed("royalroad", "Royal Road", "en"),
      installed("novelbin", "NovelBin", "en"),
      installed("inkitt", "Inkitt", "en"),
      installed("lightnovelbrasil", "Light Novel Brasil", "pt"),
    ]);
    loadClassificationStateMock.mockResolvedValue(classified([
      { pluginId: "centralnovel", lang: "pt", status: "working" },
      { pluginId: "royalroad", lang: "en", status: "migration-safe" },
      { pluginId: "novelbin", lang: "en", status: "working" },
      { pluginId: "inkitt", lang: "en", status: "working-with-known-limitations" },
      { pluginId: "lightnovelbrasil", lang: "pt", status: "blocked-by-site" },
    ]));

    render(NovelMigrateModal, { props: { active, onClose: vi.fn(), onMigrated: vi.fn() } });

    await waitFor(() => {
      expect(screen.getByText("Royal Road")).toBeTruthy();
    });
    expect(screen.getByText("NovelBin")).toBeTruthy();
    expect(screen.queryByText(/stays disabled until a group of LNReader sources/i)).toBeNull();
    // The current source, sources with known limitations and site-blocked sources are never targets.
    expect(screen.queryByRole("button", { name: /Central Novel/ })).toBeNull();
    expect(screen.queryByText("Inkitt")).toBeNull();
    expect(screen.queryByText("Light Novel Brasil")).toBeNull();
  });

  test("keeps loading while sources are checked, then says where to install one", async () => {
    let finishClassification: (wrote: boolean) => void = () => {};
    classifyUnclassifiedNovelSourcesMock.mockReturnValue(new Promise<boolean>((resolve) => { finishClassification = resolve; }));
    loadTrustedInstalledNovelSourcesMock.mockResolvedValue([installed("centralnovel", "Central Novel", "pt")]);
    loadClassificationStateMock.mockResolvedValue(classified([{ pluginId: "centralnovel", lang: "pt", status: "working" }]));

    const { container } = render(NovelMigrateModal, { props: { active, onClose: vi.fn(), onMigrated: vi.fn() } });

    await waitFor(() => {
      expect(loadTrustedInstalledNovelSourcesMock).toHaveBeenCalled();
    });
    expect(container.querySelector('.mgd-list[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText(/Install one in Novel sources/i)).toBeNull();

    finishClassification(false);

    await waitFor(() => {
      expect(screen.getByText("No installed novel source can receive the migration yet. Install one in Novel sources.")).toBeTruthy();
    });
    expect(container.querySelector('.mgd-list[aria-busy="true"]')).toBeNull();
  });

  test("searches every target source at once and migrates to the best match", async () => {
    loadTrustedInstalledNovelSourcesMock.mockResolvedValue([
      installed("centralnovel", "Central Novel", "pt"),
      installed("royalroad", "Royal Road", "en"),
      installed("novelbin", "NovelBin", "en"),
    ]);
    loadClassificationStateMock.mockResolvedValue(classified([
      { pluginId: "centralnovel", lang: "pt", status: "working" },
      { pluginId: "royalroad", lang: "en", status: "migration-safe" },
      { pluginId: "novelbin", lang: "en", status: "working" },
    ]));
    searchInstalledNovelSourceMock.mockImplementation(async (_scope: unknown, pluginId: string) => (
      pluginId === "royalroad"
        ? [{ sourceId: "royalroad", title: "Eighty Six", path: "/fiction/86", coverUrl: null }]
        : [{ sourceId: "novelbin", title: "Eighty Six (Light Novel)", path: "/n/86", coverUrl: null }]
    ));
    const detailFor = (pluginId: string, path: string, count: number) => ({
      ...active.novel,
      id: `${pluginId}::${path}`,
      sourceId: pluginId,
      path,
      chapterCount: count,
      chapters: [],
      source: { repositoryUrl: null, pluginId, sourceId: pluginId, sourceName: pluginId },
    }) as NovelDetailRecord;
    readInstalledNovelDetailsMock.mockImplementation(async (_scope: unknown, pluginId: string, path: string) => (
      pluginId === "royalroad" ? detailFor(pluginId, path, 14) : detailFor(pluginId, path, 9)
    ));
    applyNovelMigrationMock.mockResolvedValue({ journalEntryId: "journal-1", nextState: {} });
    const onMigrated = vi.fn();

    const { container } = render(NovelMigrateModal, { props: { active, onClose: vi.fn(), onMigrated } });

    await waitFor(() => {
      expect(container.querySelectorAll("[data-migration-result]").length).toBe(2);
    });
    // The same title with the most chapters leads, and is picked.
    await waitFor(() => {
      expect(container.querySelector("[data-migration-picked]")?.getAttribute("data-migration-picked")).toBe("royalroad::/fiction/86");
    });
    expect(screen.getByText("Progress, bookmarks and tracking come along")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Keep both/ })).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Migrate" }));

    await waitFor(() => {
      expect(onMigrated).toHaveBeenCalledTimes(1);
    });
    expect(applyNovelMigrationMock).toHaveBeenCalledWith(expect.objectContaining({
      currentNovelId: "novel-1",
      targetDetail: expect.objectContaining({ id: "royalroad::/fiction/86" }),
    }));
    expect(onMigrated.mock.calls[0][0]).toEqual({ novel: expect.objectContaining({ id: "royalroad::/fiction/86" }), inLibrary: true });
  });
});
