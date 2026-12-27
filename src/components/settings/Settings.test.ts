import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { applyAppLanguage, translate } from "../../lib/i18n/runtime";
import type { Tracker } from "../../lib/types";
import { DEFAULT_SETTINGS, store } from "../../store/state.svelte";

const {
  epigraphUpdateFixture,
  invokeMock,
  listenMock,
  emitToMock,
  getVersionMock,
  openUrlMock,
  openDialogMock,
  saveDialogMock,
  tauriFetchMock,
  gqlMock,
  loadSettingsStorageRuntimeMock,
  restoreProductionNovelsMock,
  productionWorkflowMock,
} = vi.hoisted(() => {
  const epigraphUpdateFixture = {
    releases: [{
      tag_name: "v4.2.0",
      name: "Epigraph 4.2.0",
      body: "Stable release.",
      published_at: "2026-07-21T00:00:00Z",
      html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/v4.2.0",
    }],
    status: {
      update_available: false,
      current_version: "4.2.0",
      version: null as string | null,
      body: null as string | null,
      published_at: null as string | null,
    },
  };

  return {
    restoreProductionNovelsMock: vi.fn(),
    productionWorkflowMock: vi.fn(),
    epigraphUpdateFixture,
    invokeMock: vi.fn(async (command: string, _args?: Record<string, any>) => {
    if (command === "restore_session_admit") return "settings-fixture-session";
    if (command === "get_storage_info") {
      return {
        manga_bytes: 32_000_000,
        total_bytes: 256_000_000,
        free_bytes: 128_000_000,
        path: "C:/Epigraph",
      };
    }
    if (command === "get_default_downloads_path") return "C:/Epigraph/Downloads";
    if (command === "list_releases") {
      return epigraphUpdateFixture.releases;
    }
    if (command === "check_epigraph_update") {
      return epigraphUpdateFixture.status;
    }
    if (command === "restart_app") return null;
    if (command === "get_suwayomi_runtime_status") {
      return {
        mode: "managed-bundled",
        version: "v2.1.1867",
        jarVersion: null,
        jarPath: "C:/Epigraph/Suwayomi-Server.jar",
        profileId: "main",
        rootDir: "C:/Epigraph/epigraph-main",
        serverUrl: "http://127.0.0.1:4567",
        updateAllowed: true,
        blockReason: null,
      };
    }
    if (command === "check_suwayomi_runtime_update") {
      return {
        status: "updateAvailable",
        currentVersion: "v2.1.1867",
        latestCompatibleVersion: "v2.2.2100",
        releaseTag: "v2.2.2100",
        releaseUrl: "https://github.com/Suwayomi/Suwayomi-Server/releases/tag/v2.2.2100",
        updateAllowed: true,
        blockReason: null,
        notes: "Tested by Epigraph.",
        releaseNotes: "Release notes.",
      };
    }
    if (command === "get_flaresolverr_local_status") {
      return { installed: false, running: false, path: null, message: null };
    }
    if (command === "get_flaresolverr_docker_status") {
      return { installed: false, daemon: false, running: false, version: null, message: null };
    }
    return null;
    }),
    listenMock: vi.fn(async () => () => {}),
    emitToMock: vi.fn(async () => {}),
    getVersionMock: vi.fn(async () => "4.2.0"),
    openUrlMock: vi.fn(async () => {}),
    openDialogMock: vi.fn(async () => null),
    saveDialogMock: vi.fn(async () => null),
    tauriFetchMock: vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [],
    })),
    loadSettingsStorageRuntimeMock: vi.fn(async () => ({
    parseMihonBackup: vi.fn(async (): Promise<{ trackerIds: number[]; backupSources?: unknown[]; backupManga?: unknown[]; extensionStores?: unknown[] }> => ({ trackerIds: [] })),
    embedMihonExtensionStores: vi.fn((bytes) => bytes),
    buildEpigraphBackupContainer: vi.fn(async () => ({ bytes: new Uint8Array() })),
    buildEpigraphRestorePlan: vi.fn(async () => ({ payloads: [], summary: { summaryLabel: "", summaryBody: "" }, containerIssues: [], executionBlockedReason: null })),
    buildEpigraphAppPayload: vi.fn(() => ({})),
    parseEpigraphAppPayload: vi.fn(async () => ({})),
    buildEpigraphBooksSnapshotFromLibraryState: vi.fn((state) => state),
    buildEpigraphBooksPayload: vi.fn(async () => ({})),
    parseEpigraphBooksPayload: vi.fn(async () => ({ library: { books: [] } })),
    restoreEpigraphBooksPayload: vi.fn(async () => ({ books: [], bookProgress: [], bookBookmarks: [], booksCategories: [], booksCategoryAssignments: {}, booksLibraryUi: { activeCategoryId: null, typeFilter: "all", statusFilter: "all", search: "", sortMode: "recentlyAdded", sortDir: "desc" }, issues: [], exportMode: "full" })),
    extractEpigraphMangaPayloadFile: vi.fn(async () => new File([], "backup.tachibk")),
    parseEpigraphMangaPayload: vi.fn(async () => ({ payloadManifest: { requiresRepositories: [] } })),
    buildEpigraphMangaPayload: vi.fn(async () => ({})),
    buildEpigraphNovelsPayload: vi.fn(async () => ({})),
    parseEpigraphNovelsPayload: vi.fn(async () => ({ snapshot: { entries: [], chapters: [], repositories: [], plugins: [] } })),
    restoreEpigraphNovelsPayload: vi.fn(async () => ({ entries: [], chapters: [], repositories: [], plugins: [], summary: { totalEntries: 0, restoredMetadataOnlyCount: 0, restoredUsableCount: 0 } })),
    buildLnReaderNovelsBackupZip: vi.fn(async () => new Uint8Array()),
    restoreLnReaderNovelsBackup: vi.fn(async () => ({ entries: [], repositories: [], plugins: [], summary: { totalEntries: 0, restoredMetadataOnlyCount: 0, restoredUsableCount: 0, restoredNeedsRepositoryCount: 0, restoredNeedsPluginCount: 0 } })),
    parseLnReaderNovelsBackup: vi.fn(async () => ({
      entries: [] as Array<{ id: string }>,
      chapters: [] as Array<{ id: string }>,
      repositories: [] as Array<{ url: string; name: string }>,
      plugins: [] as Array<{ id: string; name: string }>,
    })),
    isLnReaderBackupZip: vi.fn(async () => true),
    extractLnReaderBackupPluginIds: vi.fn(async () => []),
    normalizeNativeMangaBackupBytes: vi.fn((bytes) => bytes),
    buildEpigraphNovelsSnapshotFromAuthoritativeState: vi.fn((input) => input.libraryState),
    applyRestoredNovelsSnapshotToLibraryState: vi.fn(({ currentState }) => currentState),
    loadBookLibraryState: vi.fn(async () => ({ books: [], bookProgress: [], bookBookmarks: [], booksCategories: [], booksCategoryAssignments: {}, booksLibraryUi: { activeCategoryId: null, typeFilter: "all", statusFilter: "all", search: "", sortMode: "recentlyAdded", sortDir: "desc" } })),
    loadNovelLibraryState: vi.fn(async () => ({ entries: [], chapters: [], progress: [], bookmarks: [], history: [], scopeKey: "profile:test", version: 1 })),
    saveNovelLibraryState: vi.fn(async (state) => state),
    loadNovelsProfileSnapshot: vi.fn(() => ({})),
    applyRestoredNovelsProfileSnapshot: vi.fn(),
    loadSourceInventory: vi.fn(async () => ({ inventory: [], availableExtensions: [], repoUrls: [], warnings: [] })),
    readOverlayFile: vi.fn(async () => []),
    upsertOverlayEntry: vi.fn(async () => {}),
    analyzeBackupReconciliation: vi.fn(async (): Promise<{ analysis: { exactMatches?: unknown[]; autoReconciled?: unknown[]; needsReview: unknown[]; unresolved: unknown[]; warnings: unknown[] } }> => ({ analysis: { needsReview: [], unresolved: [], warnings: [] } })),
    overlayEntryFromAnalysis: vi.fn(() => ({})),
    buildReconciledBackupFile: vi.fn(() => new File([], "reconciled.tachibk")),
    buildMangaRestoreParityInput: vi.fn(() => []),
    readFileAsArrayBuffer: vi.fn(async () => new ArrayBuffer(0)),
    loadNovelRepositoryState: vi.fn(async () => ({ repositories: [], installedPlugins: [], catalogEntries: [] })),
    saveNovelRepositoryState: vi.fn(async (state) => state),
    addNovelRepositoryToState: vi.fn((state) => state),
    setNovelRepositoryTrustState: vi.fn((state) => state),
    refreshNovelRepositoryCatalog: vi.fn(async (state, repositoryId) => ({
      status: "success",
      state,
      repository: state.repositories.find((entry: { id: string }) => entry.id === repositoryId) ?? { lastError: null },
    })),
    installNovelCatalogPlugin: vi.fn(async ({ state }) => state),
    provisionEpigraphNovelDependencies: vi.fn(async ({ state }) => ({
      state,
      addedRepositories: 0,
      installedPlugins: 0,
      warnings: [],
    })),
  })),
  gqlMock: vi.fn(async (query: string, _variables?: unknown) => {
    const normalized = String(query).toLowerCase();
    if (normalized.includes("sources")) return { sources: { nodes: [] } };
    if (normalized.includes("extensions")) return { extensions: { nodes: [] } };
    if (normalized.includes("trackers")) return { trackers: { nodes: [] as Tracker[] } };
    if (normalized.includes("settings")) {
      return { settings: { downloadsPath: "C:/Epigraph/Downloads", localSourcePath: "" } };
    }
    if (normalized.includes("serversecurity")) {
      return {
        serverSecurity: {
          authMode: "NONE",
          authUsername: "",
          authPassword: "",
          socksProxyEnabled: false,
          socksProxyHost: "",
          socksProxyPort: "",
          socksProxyVersion: 5,
          socksProxyUsername: "",
          socksProxyPassword: "",
          flareSolverrEnabled: false,
          flareSolverrUrl: "",
          flareSolverrTimeout: 60000,
          flareSolverrSessionName: "",
          flareSolverrSessionTtl: 15,
          flareSolverrAsResponseFallback: false,
        },
      };
    }
    return {};
  }),
  };
});

vi.mock("../../lib/backup/restoreAdapters", () => ({ prepareProductionNovels: async () => {}, restoreProductionNovels: restoreProductionNovelsMock }));
vi.mock("../../lib/backup/productionRestoreWorkflow", async original => {
  const actual = await original<typeof import("../../lib/backup/productionRestoreWorkflow")>();
  productionWorkflowMock.mockImplementation(actual.createProductionRestoreWorkflow);
  return { ...actual, createProductionRestoreWorkflow: productionWorkflowMock };
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: vi.fn((path: string) => path),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
  emitTo: emitToMock,
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: class MockJsdomWebviewWindow {
    label: string;

    constructor(label: string) {
      this.label = label;
    }

    static async getByLabel(_label: string) {
      return null;
    }

    async destroy() {
      return;
    }

    async once() {
      return () => {};
    }
  },
  getCurrentWebviewWindow: vi.fn(() => ({ label: "main" })),
}));

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: getVersionMock,
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: openDialogMock,
  save: saveDialogMock,
}));

vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: tauriFetchMock,
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: openUrlMock,
}));

vi.mock("../../lib/client", () => ({
  gql: gqlMock,
  gqlUpload: vi.fn(async () => ({})),
  thumbUrl: vi.fn((path: string) => path),
  getServerUrl: vi.fn(() => "http://localhost:4567"),
  getServerAuthHeader: vi.fn(() => null),
  serverFileUrl: vi.fn((path: string) => path),
}));

vi.mock("./settingsStorageRuntime", () => ({
  SETTINGS_EPIGRAPH_BACKUP_EXTENSION: ".epigraphbk",
  loadSettingsStorageRuntime: loadSettingsStorageRuntimeMock,
}));
// The dependency list First Run shares loads the same runtime without going through Settings.
vi.mock("../../lib/backup/storageRuntime", async original => ({
  ...await original<typeof import("../../lib/backup/storageRuntime")>(),
  loadSettingsStorageRuntime: loadSettingsStorageRuntimeMock,
}));

import Settings from "./Settings.svelte";

function resetSettingsStore() {
  store.settings = {
    ...DEFAULT_SETTINGS,
    customThemes: [],
    booksCategories: [],
    booksCategoryAssignments: {},
  };
  store.navPage = "settings";
  store.lastPrimaryNavPage = "home";
  store.settingsOpen = true;
  store.runtimeSettingsTab = null;
  store.categories = [];
}

function renderSettings(props: Record<string, unknown> = {}) {
  const appShell = document.createElement("div");
  appShell.id = "app-shell";

  const opener = document.createElement("button");
  opener.type = "button";
  opener.textContent = "Open settings";

  appShell.append(opener);
  document.body.appendChild(appShell);
  opener.focus();

  const onOpenThemeEditor = vi.fn();
  const result = render(Settings, {
    target: appShell,
    props: { onOpenThemeEditor, ...props },
  });

  return { ...result, appShell, opener, onOpenThemeEditor };
}

describe("Settings", () => {
  beforeEach(() => {
    resetSettingsStore();
    epigraphUpdateFixture.releases = [{
      tag_name: "v4.2.0",
      name: "Epigraph 4.2.0",
      body: "Stable release.",
      published_at: "2026-07-21T00:00:00Z",
      html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/v4.2.0",
    }];
    epigraphUpdateFixture.status = {
      update_available: false,
      current_version: "4.2.0",
      version: null,
      body: null,
      published_at: null,
    };
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    invokeMock.mockClear();
    listenMock.mockClear();
    emitToMock.mockClear();
    getVersionMock.mockClear();
    openUrlMock.mockClear();
    openDialogMock.mockClear();
    saveDialogMock.mockClear();
    tauriFetchMock.mockClear();
    gqlMock.mockClear();
    restoreProductionNovelsMock.mockReset();
    productionWorkflowMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  test("renders the Settings navigator and live preview stage without a redundant close button", async () => {
    const { container } = renderSettings();

    expect(container.querySelector(".settings-page.epigraph-port--settings")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "General" })).toBeTruthy();
    expect(screen.getByTestId("settings-preview-stage")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close settings" })).toBeNull();
  });

  test("offers the 15 built-in themes, System, saved themes, and a non-committing full-app preview", async () => {
    const onPreviewTheme = vi.fn();
    store.settings.customThemes = [{ id: "custom:cedar", name: "Cedar" }] as never;
    renderSettings({ onPreviewTheme });

    await fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    expect(screen.getAllByTestId("settings-theme-card")).toHaveLength(17);
    expect(screen.getByRole("button", { name: /^System/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Cedar/ })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "Preview Light" }));
    expect(onPreviewTheme).toHaveBeenCalledWith("light");
    expect(store.settings.theme).toBe("nocturne");
  });

  test("gives Appearance the full settings canvas and keeps its theme actions in the header", async () => {
    const onOpenThemeEditor = vi.fn();
    renderSettings({ onOpenThemeEditor });

    await fireEvent.click(screen.getByRole("button", { name: "Appearance" }));

    expect(screen.queryByTestId("settings-preview-stage")).toBeNull();
    expect(screen.getByRole("button", { name: "Import theme" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous themes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next themes" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "Import theme" }));
    expect(onOpenThemeEditor).not.toHaveBeenCalled();
    const file = new File(["{}"], "saved-theme.json", { type: "application/json" });
    await fireEvent.change(screen.getByTestId("settings-theme-import-file"), { target: { files: [file] } });
    expect(onOpenThemeEditor).toHaveBeenCalledWith(null, file);
  });

  test("deletes a saved theme only after its question is answered", async () => {
    store.settings.customThemes = [{ id: "custom:cedar", name: "Cedar" }] as never;
    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    const ask = async () => {
      await fireEvent.click(screen.getByRole("button", { name: "Options for Cedar" }));
      await fireEvent.click(await screen.findByText("Delete"));
      return screen.findByRole("dialog", { name: /Cedar/ });
    };

    const first = await ask();
    expect(store.settings.customThemes).toHaveLength(1);
    await fireEvent.click(within(first).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(store.settings.customThemes).toHaveLength(1);

    const second = await ask();
    await fireEvent.click(within(second).getByRole("button", { name: "Delete" }));
    expect(store.settings.customThemes).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("opens and closes pairing separately from the Sync settings page", async () => {
    store.setRuntimeSettingsTab("sync");
    renderSettings();
    const pair = await screen.findByRole("button", { name: "Pair a device" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await fireEvent.click(pair);
    const dialog = await screen.findByRole("dialog");
    await fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("heading", { name: "Sync" })).toBeTruthy();
    expect(document.activeElement).toBe(pair);
  });

  test("forgets a paired device from its row only after the row asks", async () => {
    const original = invokeMock.getMockImplementation()!;
    const device = {
      deviceId: "phone-1", deviceName: "Pixel 8", platform: "android", profileId: "main",
      grantedScopes: ["books:global"], lastSeenAtMs: Date.now(), inactive: false,
    };
    const live = { localProfileId: "main", activeSessionKey: "session-a", replicationStatus: "live", paused: false, lastAppliedScopes: [] };
    invokeMock.mockImplementation((async (command: string, args?: Record<string, any>) => {
      if (command === "syncd_list_paired_devices_if_running") return [device];
      if (command === "syncd_get_replication_state") return live;
      if (command === "syncd_pause_replication") return { ...live, paused: true };
      return original(command, args);
    }) as typeof original);
    // Tauri replaces window.confirm with an async version, which is always truthy; the row must not rely on it.
    vi.stubGlobal("confirm", async () => false);
    store.runtimeResolvedLocalProfileId = "main";
    store.setRuntimeSettingsTab("sync");
    const revoked = () => invokeMock.mock.calls.filter(([command]) => command === "syncd_revoke_paired_device");
    const choose = async (name: string) => {
      await fireEvent.click(await screen.findByRole("button", { name: "More actions for Pixel 8" }));
      await fireEvent.click(await screen.findByText(name));
    };
    try {
      renderSettings();
      await choose("Forget device");
      expect(await screen.findByText("Forget Pixel 8? It will have to pair again")).toBeTruthy();
      expect(revoked()).toHaveLength(0);
      await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(revoked()).toHaveLength(0);

      await choose("Pause sync");
      expect(await screen.findByText("Paused · still trusted")).toBeTruthy();
      expect(revoked()).toHaveLength(0);

      await choose("Forget device");
      await fireEvent.click(await screen.findByRole("button", { name: "Forget" }));
      await waitFor(() => expect(revoked()).toEqual([["syncd_revoke_paired_device", { deviceId: "phone-1" }]]));
      await waitFor(() => expect(screen.queryByText("Pixel 8")).toBeNull());
    } finally {
      invokeMock.mockImplementation(original);
      vi.unstubAllGlobals();
    }
  });

  test("puts Appearance actions beside its lede and keeps gallery cards and switches on the mockup geometry", async () => {
    const { container } = renderSettings();

    await fireEvent.click(screen.getByRole("button", { name: "Appearance" }));

    const header = container.querySelector(".settings-pane-header--appearance");
    expect(header?.querySelector(".settings-appearance-actions")).toBeTruthy();
    expect(header?.querySelector(".settings-pane-header__title")?.textContent?.trim()).toBe("Appearance");
    expect(container.querySelector(".settings-appearance-heading")).toBeNull();

    const source = readFileSync("src/components/settings/Settings.svelte", "utf8");
    const switchSource = readFileSync("src/components/ui/Switch.svelte", "utf8");
    const portSource = readFileSync("src/styles/nocturne-port.css", "utf8");
    expect(source).toContain("--per: 6");
    expect(source).toContain("@container settings-appearance (width < 1100px)");
    expect(source).toContain("@container settings-appearance (width < 900px)");
    expect(source).toContain("flex: 0 0 calc((100% - (var(--per) - 1) * 16px) / var(--per))");
    for (const css of [switchSource, portSource]) {
      expect(css).toContain("width: 30px");
      expect(css).toContain("height: 18px");
      expect(css).toContain("height: 2px");
      expect(css).toContain("width: 10px");
      expect(css).toContain("height: 10px");
      expect(css).toContain("border-radius: 50%");
    }
  });

  test("updates the live Reader preview when the reading direction changes", async () => {
    store.settings.pageStyle = "single";
    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Reader" }));

    const stage = screen.getByTestId("settings-preview-stage");
    const before = stage.textContent;
    store.settings.readingDirection = "rtl";

    await waitFor(() => {
      expect(stage.textContent).not.toBe(before);
      expect(stage.textContent).toContain("Right to left");
    });
  });

  test("selects the System theme through the shell callback", async () => {
    const onSelectSystemTheme = vi.fn();
    renderSettings({ onSelectSystemTheme });

    await fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    const systemTheme = screen.getByRole("button", { name: /^System/ });
    await fireEvent.click(systemTheme);

    expect(onSelectSystemTheme).toHaveBeenCalledOnce();
    expect(systemTheme.getAttribute("aria-pressed")).toBe("true");
  });

  test("keeps the available Epigraph update action apart from the release history", async () => {
    epigraphUpdateFixture.releases = [
      {
        tag_name: "v4.3.0",
        name: "Epigraph 4.3.0",
        body: "New reader fixes.",
        published_at: "2026-08-30T00:00:00Z",
        html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/v4.3.0",
      },
      ...epigraphUpdateFixture.releases,
    ];
    epigraphUpdateFixture.status = {
      update_available: true,
      current_version: "4.2.0",
      version: "4.3.0",
      body: "New reader fixes.",
      published_at: "2026-08-30T00:00:00Z",
    };

    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "About" }));

    const availableUpdate = await screen.findByTestId("epigraph-update-available");
    expect(within(availableUpdate).getByText("4.3.0 available")).toBeTruthy();
    expect(within(availableUpdate).getByRole("button")).toBeTruthy();

    const releaseHistory = screen.getByTestId("epigraph-release-history");
    expect(within(releaseHistory).queryByRole("button", { name: "Install" })).toBeNull();
    expect(within(releaseHistory).queryByRole("button", { name: "View" })).toBeNull();

    const newest = within(releaseHistory).getByRole("button", { name: /Version 4\.3\.0/ });
    await fireEvent.click(newest);
    expect(within(releaseHistory).getByText("New reader fixes.")).toBeTruthy();
    expect(screen.getByTestId("epigraph-update-available")).toBeTruthy();
  });

  test("supports desktop-v* tags, excludes mobile-v* and stable, and formats display versions", async () => {
    epigraphUpdateFixture.releases = [
      {
        tag_name: "stable",
        name: "Stable",
        body: "",
        published_at: "2026-09-01T00:00:00Z",
        html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/stable",
      },
      {
        tag_name: "mobile-v4.4.0",
        name: "Mobile 4.4.0",
        body: "",
        published_at: "2026-09-01T00:00:00Z",
        html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/mobile-v4.4.0",
      },
      {
        tag_name: "desktop-v4.3.0",
        name: "Desktop 4.3.0",
        body: "Desktop fixes.",
        published_at: "2026-08-30T00:00:00Z",
        html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/desktop-v4.3.0",
      },
      {
        tag_name: "desktop-v4.2.0",
        name: "Desktop 4.2.0",
        body: "Current release.",
        published_at: "2026-08-20T00:00:00Z",
        html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/desktop-v4.2.0",
      },
    ];
    epigraphUpdateFixture.status = {
      update_available: true,
      current_version: "4.2.0",
      version: "4.3.0",
      body: "Desktop fixes.",
      published_at: "2026-08-30T00:00:00Z",
    };

    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "About" }));

    const availableUpdate = await screen.findByTestId("epigraph-update-available");
    expect(within(availableUpdate).getByText("4.3.0 available")).toBeTruthy();

    const releaseHistory = screen.getByTestId("epigraph-release-history");
    expect(within(releaseHistory).getByRole("button", { name: /Version 4\.3\.0/ })).toBeTruthy();
    expect(within(releaseHistory).getByRole("button", { name: /Version 4\.2\.0/ })).toBeTruthy();
    expect(within(releaseHistory).queryByText(/4\.4\.0/)).toBeNull();
    expect(within(releaseHistory).queryByText(/stable/i)).toBeNull();
  });

  test("shows the update-available card from signed endpoint fallback when list_releases fails", async () => {
    const prevImpl = invokeMock.getMockImplementation();
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "list_releases") {
        throw new Error("GitHub API rate limit exceeded");
      }
      if (command === "check_epigraph_update") {
        return {
          update_available: true,
          current_version: "4.2.0",
          version: "4.3.0",
          body: "Signed fallback notes.",
          published_at: "2026-08-30T00:00:00Z",
        };
      }
      return undefined as never;
    });

    try {
      renderSettings();
      await fireEvent.click(screen.getByRole("button", { name: "About" }));

      const availableUpdate = await screen.findByTestId("epigraph-update-available");
      expect(within(availableUpdate).getByText("4.3.0 available")).toBeTruthy();
      expect(within(availableUpdate).getByRole("button")).toBeTruthy();
    } finally {
      if (prevImpl) invokeMock.mockImplementation(prevImpl);
    }
  });

  test("updates an already-open About pane when epigraph-update-status fires", async () => {
    epigraphUpdateFixture.status = {
      update_available: false,
      current_version: "4.2.0",
      version: null,
      body: null,
      published_at: null,
    };

    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "About" }));
    expect(screen.queryByTestId("epigraph-update-available")).toBeNull();

    window.dispatchEvent(
      new CustomEvent("epigraph-update-status", {
        detail: {
          update_available: true,
          current_version: "4.2.0",
          version: "4.3.0",
          body: "Live update.",
          published_at: "2026-08-30T00:00:00Z",
        },
      }),
    );

    const availableUpdate = await screen.findByTestId("epigraph-update-available");
    expect(within(availableUpdate).getByText("4.3.0 available")).toBeTruthy();
  });

  test("switches groups and contextual tabs without changing the imported shell", async () => {
    const { container } = renderSettings();

    const generalPane = container.querySelector<HTMLElement>('[data-settings-pane="general"]');
    const appearancePane = container.querySelector<HTMLElement>('[data-settings-pane="appearance"]');
    const trackingPane = container.querySelector<HTMLElement>('[data-settings-pane="tracking"]');

    expect(generalPane).toBeTruthy();
    expect(appearancePane).toBeTruthy();
    expect(trackingPane).toBeTruthy();
    expect(generalPane?.hidden).toBe(false);
    expect(appearancePane?.hidden).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "Content" }));
    expect(screen.getByRole("heading", { name: "Content" })).toBeTruthy();
    expect(trackingPane?.hidden).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "Tracking" }));
    expect(screen.getByRole("heading", { name: "Tracking" })).toBeTruthy();
    expect(trackingPane?.hidden).toBe(false);
    expect(generalPane?.hidden).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "Storage" }));
    expect(screen.getByRole("heading", { name: "Storage" })).toBeTruthy();
  });

  test("mounts only the current pane and keeps visited controls intact", async () => {
    const { container } = renderSettings();
    expect(container.querySelectorAll("[data-settings-pane][hidden] > *")).toHaveLength(0);
    const general = container.querySelector('[data-settings-pane="general"] > *');
    expect(general).toBeTruthy();

    expect(screen.queryByText("Usage")).toBeNull();
    expect(screen.queryByText("Connected services")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Storage" }));
    expect(screen.getByText("Usage")).toBeTruthy();
    expect(screen.queryByText("Connected services")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Content" }));
    expect(screen.queryByText("Connected services")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Tracking" }));
    expect(screen.getByText("Connected services")).toBeTruthy();
    expect(container.querySelector('[data-settings-pane="general"] > *')).toBe(general);
    expect(container.querySelector(".settings-theme-gallery")).toBeNull();
  });

  test("renders tracker services and their actions when embedded in first-run setup", async () => {
    const { container } = renderSettings({ firstRunPane: "tracking" });

    expect(await screen.findByText("Connected services")).toBeTruthy();
    expect(await screen.findByAltText("Hardcover")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Login" })).toBeTruthy();
    expect(container.querySelector<HTMLElement>('[data-settings-pane="tracking"]')?.hidden).toBe(false);
    expect(container.querySelectorAll("[data-settings-pane][hidden] > *")).toHaveLength(0);
    expect(screen.queryByRole("navigation", { name: "Settings groups" })).toBeNull();
  });

  test("flushes and exports books from the active runtime profile", async () => {
    const runtime = await loadSettingsStorageRuntimeMock();
    loadSettingsStorageRuntimeMock.mockClear();
    loadSettingsStorageRuntimeMock.mockResolvedValue(runtime);
    const flushSpy = vi.spyOn(store, "flushBookLibraryPersistence").mockResolvedValue();
    store.runtimeResolvedLocalProfileId = "test";

    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Storage" }));
    await fireEvent.click(screen.getByRole("button", { name: "Back up" }));
    await fireEvent.click(screen.getByRole("checkbox", { name: "Comics" }));
    await fireEvent.click(screen.getByRole("checkbox", { name: "Novels" }));
    await fireEvent.click(screen.getByRole("checkbox", { name: "History and statistics" }));
    await fireEvent.click(screen.getByRole("button", { name: "Export backup" }));

    await waitFor(() => {
      expect(flushSpy).toHaveBeenCalledTimes(1);
      expect(runtime.loadBookLibraryState).toHaveBeenCalledWith({ profileId: "test" });
    });
    flushSpy.mockRestore();
  });

  test("shows the server's own download and backup settings and writes a choice back to it", async () => {
    const originalImplementation = gqlMock.getMockImplementation();
    const writes: [string, unknown][] = [];
    gqlMock.mockImplementation((async (query: string, variables?: unknown) => {
      if (query.includes("SetSuwayomiSetting")) { writes.push([query, variables]); return {}; }
      if (query.includes("downloadAsCbz")) return { settings: { downloadAsCbz: false } };
      if (query.includes("autoDownloadNewChapters")) return { settings: { autoDownloadNewChapters: true } };
      if (query.includes("backupInterval")) return { settings: { backupInterval: 3 } };
      return originalImplementation!(query);
    }) as any);
    try {
      renderSettings();
      await fireEvent.click(screen.getByRole("button", { name: "Storage" }));

      const cbz = await screen.findByRole("switch", { name: "Save chapters as CBZ" });
      await waitFor(() => expect(cbz.getAttribute("aria-checked")).toBe("false"));
      expect(document.querySelector("#storage-dl-new .select-btn")?.textContent?.trim()).toBe("Always");
      expect(screen.getByText("Every 3 days")).toBeTruthy();

      await fireEvent.click(cbz);
      expect(cbz.getAttribute("aria-checked")).toBe("true");
      expect(store.settings.saveChaptersAsCbz).toBe(true);
      await waitFor(() => expect(writes).toEqual([[expect.stringContaining("downloadAsCbz"), { value: true }]]));
    } finally {
      gqlMock.mockImplementation(originalImplementation!);
    }
  });

  test("starts with nothing downloaded ahead and nothing deleted after reading", async () => {
    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Storage" }));

    expect(document.querySelector("#storage-dl-reading .select-btn")?.textContent?.trim()).toBe("Off");
    expect(screen.getByText("Delete chapters after reading").closest(".settings-row")?.querySelector(".select-btn")?.textContent?.trim()).toBe("Never");
  });

  test("uses bundled branding for the native Hardcover tracker", async () => {
    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Tracking" }));

    await waitFor(() => expect(screen.getByAltText("Hardcover")).toBeTruthy());
    const hardcoverLogo = screen.getByAltText("Hardcover") as HTMLImageElement;
    expect(hardcoverLogo.src).not.toContain("hardcover.app/favicon");
  });

  test("stops after a failed tracker load and retries only when requested", async () => {
    const originalImplementation = gqlMock.getMockImplementation();
    let trackerRequests = 0;
    gqlMock.mockImplementation(async (query: string) => {
      const normalized = String(query).toLowerCase();
      if (normalized.includes("query gettrackers")) {
        trackerRequests += 1;
        if (trackerRequests === 1) throw new Error("Tracker service unavailable");
        return {
          trackers: {
            nodes: [{
              id: 1,
              name: "MyAnimeList",
              icon: "",
              isLoggedIn: true,
              authUrl: null,
              supportsPrivateTracking: false,
              scores: [],
              statuses: [],
            }],
          },
        };
      }
      return originalImplementation!(query);
    });

    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Tracking" }));
    await fireEvent.click(screen.getByRole("button", { name: "Tracking" }));

    await waitFor(() => {
      expect(screen.getByText(translate("firstRun.trackers.loadError"))).toBeTruthy();
    });
    expect(trackerRequests).toBe(1);
    applyAppLanguage("pt-BR");
    try {
      // In Portuguese the failure sentence matches the title, so it is said once, not twice.
      await waitFor(() => expect(screen.getByText(translate("settings.inline.couldNotLoadTrackers"))).toBeTruthy());
      expect(screen.queryByText(translate("firstRun.trackers.loadError"))).toBeNull();
      expect(screen.queryByText("Tracker service unavailable")).toBeNull();
    } finally {
      applyAppLanguage("en");
    }
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy());

    await fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(within(document.querySelector<HTMLElement>('[data-preview-anchor="trackers"]')!).getByText("MyAnimeList")).toBeTruthy();
    });
    expect(trackerRequests).toBe(2);
    gqlMock.mockImplementation(originalImplementation!);
  });

  test("completes tracker OAuth only from the login window it opened", async () => {
    const originalImplementation = gqlMock.getMockImplementation();
    const logins: unknown[] = [];
    gqlMock.mockImplementation(async (query: string, variables?: unknown) => {
      const normalized = String(query).toLowerCase();
      if (normalized.includes("query gettrackers")) {
        return {
          trackers: {
            nodes: [{
              id: 2,
              name: "AniList",
              icon: "",
              isLoggedIn: false,
              authUrl: "https://anilist.test/oauth?response_type=token",
              supportsPrivateTracking: false,
              scores: [],
              statuses: [],
            }],
          },
        };
      }
      if (normalized.includes("mutation logintrackeroauth")) logins.push(variables);
      return originalImplementation!(query);
    });
    const listeners = new Map<string, (event: { payload: unknown }) => unknown>();
    listenMock.mockImplementation((async (name: string, handler: (event: { payload: unknown }) => unknown) => {
      listeners.set(name, handler);
      return () => listeners.delete(name);
    }) as any);

    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Tracking" }));
    await fireEvent.click(screen.getByRole("button", { name: "Tracking" }));
    const aniListRow = (await screen.findByAltText("AniList")).closest<HTMLElement>(".settings-row")!;
    await fireEvent.click(within(aniListRow).getByRole("button", { name: "Connect" }));

    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("open_tracker_oauth_window", { url: "https://anilist.test/oauth?response_type=token", sessionId: expect.any(String) }));
    const sessionId = invokeMock.mock.calls.find(([command]) => command === "open_tracker_oauth_window")![1]!.sessionId;
    const callback = listeners.get("tracker-oauth-callback")!;
    await callback({ payload: { url: "https://suwayomi.org/tracker-oauth#access_token=forged" } });
    await callback({ payload: { url: "https://suwayomi.org/tracker-oauth#access_token=forged", sessionId: "other-window" } });
    expect(logins).toEqual([]);

    await callback({ payload: { url: "https://suwayomi.org/tracker-oauth#access_token=real", sessionId } });
    await waitFor(() => expect(logins).toEqual([{ trackerId: 2, callbackUrl: "access_token=real" }]));

    // Cancel closes the login window; a window that was replaced closing does not end the new wait.
    invokeMock.mockClear();
    // The list is drawn again after a login, so the row is looked up again.
    const row = () => screen.getByAltText("AniList").closest<HTMLElement>(".settings-row")!;
    await waitFor(() => expect(within(row()).getByRole("button", { name: "Connect" })).toBeTruthy());
    await fireEvent.click(within(row()).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("open_tracker_oauth_window", expect.anything()));
    const second = invokeMock.mock.calls.find(([command]) => command === "open_tracker_oauth_window")![1]!.sessionId;
    listeners.get("tracker-oauth-window-state")!({ payload: { open: false, sessionId } });
    expect(invokeMock).not.toHaveBeenCalledWith("close_tracker_oauth_window", expect.anything());
    await fireEvent.click(within(row()).getByRole("button", { name: "Cancel" }));
    expect(invokeMock).toHaveBeenCalledWith("close_tracker_oauth_window", { sessionId: second });
    listenMock.mockImplementation(async () => () => {});
    gqlMock.mockImplementation(originalImplementation!);
  });

  test("toggles storage expansion panels from their own buttons", async () => {
    renderSettings();

    await fireEvent.click(screen.getByRole("button", { name: "Storage" }));

    expect(screen.queryByTestId("settings-storage-paths")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Edit paths" }));
    expect(screen.getByTestId("settings-storage-paths")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByTestId("settings-storage-paths")).toBeNull();

    expect(screen.queryByTestId("settings-storage-limit")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: /limit$/i }));
    expect(screen.getByTestId("settings-storage-limit")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByTestId("settings-storage-limit")).toBeNull();

    expect(screen.queryByRole("dialog", { name: "Create backup" })).toBeNull();
    const settingsOpen = store.settingsOpen = true;
    await fireEvent.click(screen.getByRole("button", { name: "Back up" }));
    expect(screen.getByRole("dialog", { name: "Create backup" })).toBeTruthy();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Create backup" })).toBeNull();
    // Escape closed the dialog, not the Settings page under it.
    expect(store.settingsOpen).toBe(settingsOpen);
  });

  test("a shelf name already in use says so instead of failing to load the shelves", async () => {
    const { container } = renderSettings();
    Object.assign(store.settings, { booksCategories: [{ id: "books-category:1", name: "Classics", order: 1, includeInUpdate: "UNSET" }] });
    await fireEvent.click(screen.getByRole("button", { name: "Shelves" }));
    const input = [...container.querySelectorAll<HTMLInputElement>(".settings-cat-inline-row--add input")][1];
    await fireEvent.input(input, { target: { value: " classics " } });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(container.querySelector(".settings-cat-taken")?.textContent).toBe("There's already a shelf called classics.");
    expect(store.settings.booksCategories).toHaveLength(1);
    expect(input.value).toBe(" classics ");
    await fireEvent.input(input, { target: { value: "Poetry" } });
    expect(container.querySelector(".settings-cat-taken")).toBeNull();
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(store.settings.booksCategories.map((c) => c.name)).toEqual(["Classics", "Poetry"]);
  });

  test("Escape closes an open list, then the Settings page", async () => {
    const { container } = renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "General" }));
    const settingsOpen = store.settingsOpen = true;
    const trigger = container.querySelector<HTMLElement>("#general-app-language .select-btn")!;
    await fireEvent.click(trigger);
    container.querySelector<HTMLElement>("#general-app-language .select-option")!.focus();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(container.querySelector("#general-app-language .select-menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(store.settingsOpen).toBe(settingsOpen);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(store.settingsOpen).toBe(false);
  });

  test("refuses a downloads folder inside the current one before the server switches to it", async () => {
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((async (command: string, args?: Record<string, any>) => {
      if (command === "check_path_exists") return true;
      if (command === "check_downloads_move") {
        if (String(args?.dst).startsWith("C:/Epigraph/Downloads/mangas")) throw "DOWNLOADS_PATH_NESTED";
        return null;
      }
      return baseInvoke(command, args);
    }) as typeof baseInvoke);
    try {
      renderSettings();
      await fireEvent.click(screen.getByRole("button", { name: "Storage" }));
      await fireEvent.click(screen.getByRole("button", { name: "Edit paths" }));
      const input = await screen.findByDisplayValue("C:/Epigraph/Downloads");
      const saves = () => gqlMock.mock.calls.filter(([, variables]) => (variables as { path?: string } | undefined)?.path !== undefined);

      await fireEvent.input(input, { target: { value: "C:/Epigraph/Downloads/mangas/moved" } });
      await fireEvent.keyDown(input, { key: "Enter" });
      expect(await screen.findByText(translate("outcomes.downloadsPathNested"))).toBeTruthy();
      expect(invokeMock).toHaveBeenCalledWith("check_downloads_move", { src: "C:/Epigraph/Downloads", dst: "C:/Epigraph/Downloads/mangas/moved" });
      expect(saves()).toEqual([]);
      expect(screen.queryByText(translate("settings_inline_migration"))).toBeNull();

      await fireEvent.input(input, { target: { value: "D:/Library" } });
      await fireEvent.keyDown(input, { key: "Enter" });
      expect(await screen.findByRole("button", { name: translate("settings_inline_migrationCopy") })).toBeTruthy();
      expect(saves()).toEqual([]);
      expect(store.settings.serverDownloadsPath).toBe("C:/Epigraph/Downloads");
      expect(await screen.findByText("C:/Epigraph/Downloads → D:/Library")).toBeTruthy();
    } finally {
      invokeMock.mockImplementation(baseInvoke);
    }
  });

  test("the folder picker opens the path editor to show a refused folder or the offer to copy files", async () => {
    const baseInvoke = invokeMock.getMockImplementation()!;
    invokeMock.mockImplementation((async (command: string, args?: Record<string, any>) => {
      if (command === "check_path_exists") return true;
      if (command === "check_downloads_move") {
        if (String(args?.dst).startsWith("C:/Epigraph/Downloads/mangas")) throw "DOWNLOADS_PATH_NESTED";
        return null;
      }
      return baseInvoke(command, args);
    }) as typeof baseInvoke);
    try {
      renderSettings();
      await fireEvent.click(screen.getByRole("button", { name: "Storage" }));
      const saves = () => gqlMock.mock.calls.filter(([, variables]) => (variables as { path?: string } | undefined)?.path !== undefined);
      expect(screen.queryByTestId("settings-storage-paths")).toBeNull();

      openDialogMock.mockResolvedValueOnce("C:/Epigraph/Downloads/mangas/moved" as never);
      await fireEvent.click(screen.getAllByRole("button", { name: "Change" })[0]);
      expect(await screen.findByText(translate("outcomes.downloadsPathNested"))).toBeTruthy();
      expect(screen.getByTestId("settings-storage-paths")).toBeTruthy();
      expect(saves()).toEqual([]);
      // The summary keeps naming the folder in use, not the refused one.
      expect(screen.queryByText("C:/Epigraph/Downloads/mangas/moved")).toBeNull();

      await fireEvent.click(screen.getByRole("button", { name: "Hide" }));
      expect(screen.queryByTestId("settings-storage-paths")).toBeNull();
      openDialogMock.mockResolvedValueOnce("D:/Library" as never);
      await fireEvent.click(screen.getAllByRole("button", { name: "Change" })[0]);
      expect(await screen.findByRole("button", { name: translate("settings_inline_migrationCopy") })).toBeTruthy();
      expect(saves()).toEqual([]);
      expect(store.settings.serverDownloadsPath).toBe("C:/Epigraph/Downloads");
      expect(await screen.findByText("C:/Epigraph/Downloads → D:/Library")).toBeTruthy();
      expect(screen.getByTestId("settings-storage-paths")).toBeTruthy();
    } finally {
      invokeMock.mockImplementation(baseInvoke);
    }
  });

  describe("changing the downloads folder", () => {
    const oldPath = "C:/Epigraph/Downloads";
    const newPath = "D:/Library";
    const copyButton = () => screen.findByRole("button", { name: translate("settings_inline_migrationCopy") });
    const noCopyButton = () => screen.findByRole("button", { name: translate("settings_inline_migrationKeep") });
    const gqlPaths = (downloadsPath: string) => ({ settings: { downloadsPath, localSourcePath: "" } });
    const deferred = () => {
      let resolve!: () => void;
      const promise = new Promise<void>((done) => { resolve = done; });
      return { promise, resolve };
    };

    async function proposePath({
      copy = async () => {},
      set = async () => {},
      confirm = async () => newPath,
    }: { copy?: () => Promise<void>; set?: () => Promise<void>; confirm?: () => Promise<string> } = {}) {
      const baseInvoke = invokeMock.getMockImplementation()!;
      const baseGql = gqlMock.getMockImplementation()!;
      const events: string[] = [];
      invokeMock.mockImplementation((async (command: string, args?: Record<string, unknown>) => {
        if (command === "check_path_exists") return true;
        if (command === "check_downloads_move") {
          events.push("preflight");
          return null;
        }
        if (command === "migrate_downloads") {
          events.push("copy");
          expect(args).toEqual({ src: oldPath, dst: newPath });
          await copy();
          return null;
        }
        return baseInvoke(command, args);
      }) as typeof baseInvoke);
      let saveAttempted = false;
      gqlMock.mockImplementation((async (query: string, variables?: { path?: string }) => {
        if (query.includes("mutation SetDownloadsPath")) {
          saveAttempted = true;
          events.push("set");
          expect(variables).toEqual({ path: newPath });
          await set();
          return { setSettings: gqlPaths(newPath) };
        }
        if (query.includes("query GetDownloadsPath")) {
          if (!saveAttempted) return gqlPaths(oldPath);
          events.push("confirm");
          return gqlPaths(await confirm());
        }
        return baseGql(query, variables);
      }) as typeof baseGql);

      renderSettings();
      await fireEvent.click(screen.getByRole("button", { name: "Storage" }));
      await fireEvent.click(screen.getByRole("button", { name: "Edit paths" }));
      const input = await screen.findByDisplayValue(oldPath);
      await fireEvent.input(input, { target: { value: newPath } });
      await fireEvent.keyDown(input, { key: "Enter" });
      await copyButton();
      expect(events).toEqual(["preflight"]);
      expect(store.settings.serverDownloadsPath).toBe(oldPath);
      return events;
    }

    const baseInvoke = invokeMock.getMockImplementation();
    const baseGql = gqlMock.getMockImplementation();
    afterEach(() => {
      invokeMock.mockImplementation(baseInvoke!);
      gqlMock.mockImplementation(baseGql!);
    });

    test("waits for the copy and confirmation before displaying the new folder", async () => {
      const copying = deferred();
      const confirming = deferred();
      const events = await proposePath({
        copy: () => copying.promise,
        confirm: async () => { await confirming.promise; return newPath; },
      });
      await fireEvent.click(await copyButton());
      await waitFor(() => expect(events).toEqual(["preflight", "copy"]));
      expect(store.settings.serverDownloadsPath).toBe(oldPath);
      expect((await noCopyButton() as HTMLButtonElement).disabled).toBe(true);

      copying.resolve();
      await waitFor(() => expect(events).toEqual(["preflight", "copy", "set", "confirm"]));
      expect(store.settings.serverDownloadsPath).toBe(oldPath);
      expect(screen.queryByText(newPath)).toBeNull();

      confirming.resolve();
      await waitFor(() => expect(store.settings.serverDownloadsPath).toBe(newPath));
      expect(await screen.findByText(newPath)).toBeTruthy();
    });

    test("explains a destination conflict without switching to it", async () => {
      const relativePath = "mangas/series/chapter.cbz";
      const events = await proposePath({ copy: async () => { throw "DOWNLOADS_MOVE_CONFLICT: " + relativePath; } });
      await fireEvent.click(await copyButton());
      expect(await screen.findByText(translate("settings_inline_migrationConflict", { path: relativePath }))).toBeTruthy();
      expect(events).toEqual(["preflight", "copy"]);
      expect(store.settings.serverDownloadsPath).toBe(oldPath);
    });

    test.each(["set rejects", "readback rejects", "readback disagrees"])(
      "keeps the last verified path when %s after copying", async (failure) => {
        const events = await proposePath({
          set: async () => { if (failure === "set rejects") throw new Error("Set failed"); },
          confirm: async () => {
            if (failure === "readback rejects") throw new Error("Read failed");
            return oldPath;
          },
        });
        await fireEvent.click(await copyButton());
        expect(await screen.findByText(translate("settings_inline_migrationSaveUnconfirmed"))).toBeTruthy();
        expect(events).toEqual(failure === "set rejects" ? ["preflight", "copy", "set"] : ["preflight", "copy", "set", "confirm"]);
        expect(store.settings.serverDownloadsPath).toBe(oldPath);
        expect(screen.queryByText(newPath)).toBeNull();
        expect(screen.queryByText(translate("settings.storage.pathsSaved"))).toBeNull();
      },
    );

    test("refreshes the effective folder without submitting again after an uncertain response", async () => {
      let confirmationReads = 0;
      const events = await proposePath({
        confirm: async () => {
          if (confirmationReads++ === 0) throw new Error("Lost readback");
          return newPath;
        },
      });
      await fireEvent.click(await copyButton());
      expect(await screen.findByText(translate("settings_inline_migrationSaveUnconfirmed"))).toBeTruthy();
      expect(store.settings.serverDownloadsPath).toBe(oldPath);

      await fireEvent.click(await screen.findByRole("button", { name: translate("common_refresh") }));
      await waitFor(() => expect(store.settings.serverDownloadsPath).toBe(newPath));
      expect(events).toEqual(["preflight", "copy", "set", "confirm", "confirm"]);
    });

    test("can cancel without copying or saving", async () => {
      const events = await proposePath();
      const panel = screen.getByTestId("settings-storage-paths");
      await fireEvent.click(within(panel).getByRole("button", { name: translate("ui_cancel") }));
      expect(events).toEqual(["preflight"]);
      expect(store.settings.serverDownloadsPath).toBe(oldPath);
      expect(within(panel).getByDisplayValue(oldPath)).toBeTruthy();
      expect(screen.queryByText(translate("settings_inline_migration"))).toBeNull();
    });

    test("switches without copying only on a separate explicit action", async () => {
      const events = await proposePath();
      await fireEvent.click(await noCopyButton());
      await waitFor(() => expect(store.settings.serverDownloadsPath).toBe(newPath));
      expect(events).toEqual(["preflight", "set", "confirm"]);
    });
  });

  test("presents a backup audit as a simple visual restore summary", async () => {
    store.runtimeSettingsTab = "storage";
    renderSettings({
      backupAuditPlan: {
        payloads: [{
          kind: "manga",
          present: true,
          status: "warning-only",
          defaultRestoreMode: "full",
          availableRestoreModes: ["full"],
          summaryLabel: "Extension repositories will be restored first",
          reasons: [],
          warnings: [{ code: "missing-required-repository", message: "One repository will be added." }],
          metadata: { mangaCount: 24 },
          selectedByDefault: true,
          canRestoreNow: true,
          needsUserAction: false,
          canExecuteRestore: true,
        }],
        topLevelSkipped: [],
        containerIssues: [],
        recommendedSelection: ["manga"],
        defaultTarget: "sandbox-profile",
        canProceedWithRecommendedSelection: true,
        hasBlockedPayloads: false,
        hasUnsupportedPayloads: false,
        executionBlockedReason: null,
        summary: { summaryLabel: "Ready", summaryBody: "Choose what you want to restore." },
      },
    });

    await waitFor(() => expect(document.querySelector("[data-backup-review]")).toBeTruthy());
    expect(screen.getByText("24 titles")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: translate("settings_backup_includeComics") }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Info")).toBeNull();
  });

  test("recognizes an LNReader ZIP selected through the restore file input", async () => {
    const storageRuntime = await loadSettingsStorageRuntimeMock();
    storageRuntime.parseLnReaderNovelsBackup.mockResolvedValue({
      entries: Array.from({ length: 9 }, (_, index) => ({ id: `novel-${index}` })),
      chapters: Array.from({ length: 6936 }, (_, index) => ({ id: `chapter-${index}` })),
      repositories: [
        { url: "https://repo-one.example/plugins.min.json", name: "Repository one" },
        { url: "https://repo-two.example/plugins.min.json", name: "Repository two" },
      ],
      plugins: Array.from({ length: 19 }, (_, index) => ({ id: `plugin-${index}`, name: `Plugin ${index}` })),
    });
    loadSettingsStorageRuntimeMock.mockResolvedValue(storageRuntime);
    store.runtimeSettingsTab = "storage";
    store.runtimeResolvedLocalProfileId = "test";
    const { container } = renderSettings();

    await fireEvent.click(screen.getByRole("button", { name: "Choose file" }));
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).toBeTruthy();

    const backup = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], "lnreader_backup.zip", {
      type: "application/zip",
    });
    await fireEvent.change(input!, { target: { files: [backup] } });

    await waitFor(() => {
      const fileRow = document.querySelector(".backup-file-row");
      expect(fileRow?.textContent).toContain("9 titles");
      expect(fileRow?.textContent).toContain("6936 chapters");
    });
    await fireEvent.click(await screen.findByRole("button", { name: /Sources and extensions/ }));
    // The same dependency list First Run shows for this file.
    expect(await screen.findByRole("region", { name: translate("firstRun.backup.installsTitle") })).toBeTruthy();
    await fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Back/ }));

    const mainButton = within(screen.getByRole("dialog")).getByRole("button", { name: /^Restore/ });
    expect(mainButton.hasAttribute("disabled")).toBe(false);
    await fireEvent.click(mainButton);
    await waitFor(() => expect(screen.getByText("Repositories from the backup will also be added.")).toBeTruthy());

    const { promise: restorePromise, reject: rejectRestore } = Promise.withResolvers<never>();
    restoreProductionNovelsMock.mockImplementationOnce(() => restorePromise);
    const confirmButton = within(screen.getByRole("dialog")).getByRole("button", { name: /^Restore/ });
    await fireEvent.click(confirmButton);
    await waitFor(() => expect(productionWorkflowMock).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector(".backup-progress")?.textContent).toMatch(/Restoring/i));
    const mainRestoreButton = document.querySelector<HTMLButtonElement>(".ep-dlg__foot .ep-btn--primary")!;
    expect(mainRestoreButton.textContent).toMatch(/Restoring/i);
    expect(mainRestoreButton.hasAttribute("disabled")).toBe(true);
    await waitFor(() => expect(restoreProductionNovelsMock).toHaveBeenCalled());
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const cancelledWorkflow = productionWorkflowMock.mock.results.at(-1)?.value;
    expect(cancelledWorkflow.snapshot().cancelled).toBe(true);
    rejectRestore(new Error("Repository is temporarily unavailable. Please retry."));
    await waitFor(() => expect(screen.getByText(translate("firstRun.backup.restoreError"))).toBeTruthy());
    expect(document.querySelector(".backup-progress")).toBeNull();
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: /^Restore/ }).hasAttribute("disabled")).toBe(false);
    restoreProductionNovelsMock.mockResolvedValueOnce({ summary: {} });
    await fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Restore/ }));
    await screen.findByText("Repositories from the backup will also be added.");
    await fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Restore/ }));
    await waitFor(() => expect(restoreProductionNovelsMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(document.querySelector("[data-backup-results]")).toBeTruthy());
    expect(cancelledWorkflow.snapshot().cancelled).toBe(false);
  }, 30_000);

  async function renderLnReaderSourcesRow(installed: boolean) {
    const storageRuntime = await loadSettingsStorageRuntimeMock();
    const repositoryUrl = "https://repo.example/plugins.min.json";
    // The inspection lists the backup's plugins whether or not they are installed already.
    storageRuntime.parseLnReaderNovelsBackup.mockResolvedValue({
      entries: [{ id: "novel-0" }], chapters: [{ id: "chapter-0" }],
      repositories: [{ url: repositoryUrl, name: "Repository" }], plugins: [{ id: "plugin-0", name: "Plugin 0" }],
    });
    storageRuntime.restoreLnReaderNovelsBackup.mockResolvedValue({
      entries: [], repositories: [{ url: repositoryUrl }], plugins: [{ id: "plugin-0", repositoryUrl }],
    } as never);
    storageRuntime.loadNovelRepositoryState.mockResolvedValue(installed ? {
      repositories: [{ id: "repo-0", normalizedUrl: repositoryUrl, trustState: "trusted", enabled: true }],
      installedPlugins: [{ pluginId: "plugin-0", repositoryId: "repo-0", enabled: true }],
      catalogEntries: [],
    } as never : { repositories: [], installedPlugins: [], catalogEntries: [] });
    loadSettingsStorageRuntimeMock.mockResolvedValue(storageRuntime);
    store.runtimeSettingsTab = "storage";
    store.runtimeResolvedLocalProfileId = "test";
    const { container } = renderSettings();

    await fireEvent.click(screen.getByRole("button", { name: "Choose file" }));
    const backup = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], "lnreader_backup.zip", { type: "application/zip" });
    await fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [backup] } });
    return screen.findByRole("button", { name: /Sources and extensions/ });
  }

  test("says an LNReader backup whose plugins are all installed is ready instead of asking for a review", async () => {
    const row = await renderLnReaderSourcesRow(true);
    await waitFor(() => expect(row.textContent).toContain(translate("settings_backup_sourcesReady")));
    expect(row.textContent).not.toContain(translate("settings_backup_sourcesReview"));
  }, 30_000);

  test("applies the same backup again when it is restored a second time", async () => {
    let row = await renderLnReaderSourcesRow(true);
    restoreProductionNovelsMock.mockResolvedValue({ summary: {} });
    for (const run of [1, 2]) {
      if (run === 2) {
        await fireEvent.keyDown(window, { key: "Escape" });
        expect(document.querySelector("[data-backup-results]")).toBeNull();
        await fireEvent.click(screen.getByRole("button", { name: "Choose file" }));
        const backup = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], "lnreader_backup.zip", { type: "application/zip" });
        await fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [backup] } });
        row = await screen.findByRole("button", { name: /Sources and extensions/ });
      }
      await waitFor(() => expect(row.textContent).toContain(translate("settings_backup_sourcesReady")));
      await fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Restore/ }));
      await waitFor(() => expect(screen.getByText("Repositories from the backup will also be added.")).toBeTruthy());
      await fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Restore/ }));
      await waitFor(() => expect(restoreProductionNovelsMock).toHaveBeenCalledTimes(run));
      await waitFor(() => expect(document.querySelector("[data-backup-results]")).toBeTruthy());
    }
  }, 30_000);

  test("asks for a review when an LNReader backup still has plugins to install", async () => {
    const row = await renderLnReaderSourcesRow(false);
    await waitFor(() => expect(row.textContent).toContain(translate("settings_backup_sourcesReview")));
    expect(row.textContent).not.toContain(translate("settings_backup_sourcesReady"));
  }, 30_000);

  test("offers First Run's dependency list after selecting a native backup", async () => {
    const runtime = await loadSettingsStorageRuntimeMock();
    runtime.parseMihonBackup.mockResolvedValue({ trackerIds: [], backupSources: [], backupManga: [], extensionStores: [] });
    runtime.analyzeBackupReconciliation.mockResolvedValue({ analysis: { exactMatches: [], autoReconciled: [], needsReview: [], unresolved: [], warnings: [] } });
    loadSettingsStorageRuntimeMock.mockResolvedValue(runtime);
    store.runtimeSettingsTab = "storage"; store.runtimeResolvedLocalProfileId = "test";
    const { container } = renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Choose file" }));
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await fireEvent.change(input, { target: { files: [new File(["fixture"], "backup.tachibk")] } });
    await fireEvent.click(await screen.findByRole("button", { name: /Sources and extensions/ }));
    expect(await screen.findByRole("region", { name: translate("firstRun.backup.installsTitle") })).toBeTruthy();
    expect(gqlMock.mock.calls.some(([query]) => /updateExtension/i.test(String(query)))).toBe(false);
  }, 30_000);

  test("rebinds the appearance pane theme editor affordances and help action", async () => {
    const { onOpenThemeEditor } = renderSettings();

    await fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "New theme" }));
    expect(onOpenThemeEditor).toHaveBeenCalledWith(null);

    await fireEvent.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByRole("heading", { name: "About" })).toBeTruthy();
  });

  test("keeps section search out of the pane header and resets all settings from the dedicated advanced card", async () => {
    renderSettings();

    expect(screen.queryByRole("button", { name: "Section search" })).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Developer" }));

    store.settings.discordRpc = true;
    expect(store.settings.discordRpc).toBe(true);

    // The row asks first; Cancel changes nothing.
    await fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByText("Return every setting to its default?")).toBeTruthy();
    expect(store.settings.discordRpc).toBe(true);
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(store.settings.discordRpc).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    expect(store.settings.discordRpc).toBe(DEFAULT_SETTINGS.discordRpc);
    expect(store.settings.theme).toBe("nocturne");
    expect(screen.getAllByText("Reset").length).toBeGreaterThan(0);
  });

  test("keeps optimized Discord covers opt-in by default", async () => {
    renderSettings();

    expect(DEFAULT_SETTINGS.discordRpcImproveCovers).toBe(false);
    expect(store.settings.discordRpcImproveCovers).toBe(false);

    const toggle = screen.getByRole("switch", { name: "Improve Discord cover framing" }) as HTMLButtonElement;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.disabled).toBe(true);

    await fireEvent.click(screen.getByRole("switch", { name: "Discord Rich Presence" }));
    expect(store.settings.discordRpc).toBe(true);
    await waitFor(() => expect(toggle.disabled).toBe(false));

    await fireEvent.click(toggle);

    expect(store.settings.discordRpcImproveCovers).toBe(true);
  });

  test("saves the FlareSolverr switch immediately and reverts it when the server refuses", async () => {
    const originalImplementation = gqlMock.getMockImplementation();
    let refuse = false;
    gqlMock.mockImplementation(async (query: string, variables?: unknown) => {
      if (String(query).includes("SetFlareSolverr")) {
        if (refuse) throw new Error("server offline");
        return {};
      }
      if (String(query).includes("GetServerSecurity")) {
        const settings = {
          authMode: "NONE", authUsername: "",
          socksProxyEnabled: false, socksProxyHost: "", socksProxyPort: "", socksProxyVersion: 5, socksProxyUsername: "",
          flareSolverrEnabled: false, flareSolverrUrl: "http://localhost:8191", flareSolverrTimeout: 60,
          flareSolverrSessionName: "epigraph", flareSolverrSessionTtl: 15, flareSolverrAsResponseFallback: false,
        };
        return { settings } as unknown as Awaited<ReturnType<typeof originalImplementation & {}>>;
      }
      return originalImplementation!(query, variables);
    });
    try {
      renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Security" }));

      const [toggle] = screen.getAllByRole("switch", { name: "Enable FlareSolverr" });
      expect(toggle.getAttribute("aria-checked")).toBe("false");

      await fireEvent.click(toggle);
      await waitFor(() => expect(store.settings.flareSolverrEnabled).toBe(true));
      expect(gqlMock).toHaveBeenCalledWith(
        expect.stringContaining("SetFlareSolverr"),
        expect.objectContaining({ flareSolverrEnabled: true }),
      );
      expect(toggle.getAttribute("aria-checked")).toBe("true");

      refuse = true;
      await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
      await fireEvent.click(toggle);
      await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
      expect(store.settings.flareSolverrEnabled).toBe(true);
      expect(gqlMock).toHaveBeenLastCalledWith(
        expect.stringContaining("SetFlareSolverr"),
        expect.objectContaining({ flareSolverrEnabled: false }),
      );
    } finally {
      gqlMock.mockImplementation(originalImplementation!);
    }
  });

  test("renders density as a discrete slider-family control with fixed steps", async () => {
    renderSettings();

    await fireEvent.click(screen.getByRole("button", { name: "Library" }));

    const densitySlider = screen.getByRole("slider", { name: "Preferred items per row" });
    expect(densitySlider).toBeTruthy();
    expect(densitySlider.className).toContain("settings-density-slider__range");
    expect(densitySlider.getAttribute("min")).toBe("0");
    expect(densitySlider.getAttribute("max")).toBe("7");
    expect(densitySlider.getAttribute("step")).toBe("1");

    await fireEvent.input(densitySlider, { currentTarget: { value: "1" }, target: { value: "1" } });
    expect(store.settings.libraryPreferredGridColumns).toBe(4);

    await fireEvent.input(densitySlider, { currentTarget: { value: "5" }, target: { value: "5" } });
    expect(store.settings.libraryPreferredGridColumns).toBe(8);

    expect(screen.getByText("8")).toBeTruthy();
  });

  test("allows resetting the main profile workspace data", async () => {
    renderSettings();

    // The built-in profile is shown by its translated name, not its internal MAIN label.
    const profileSelect = document.querySelector<HTMLElement>("#general-profile .select-btn");
    expect(profileSelect?.textContent?.trim()).toBe("Default");
    await fireEvent.click(profileSelect!);
    expect(screen.getByRole("button", { name: "Default :4567" })).toBeTruthy();
    expect(screen.queryByText(/MAIN/)).toBeNull();

    const row = within(document.querySelector<HTMLElement>('[data-testid="reset-local-profile"]')!);
    await fireEvent.click(row.getByRole("button", { name: "Reset…" }));
    expect(row.getByText("Delete this profile's library, data and downloads for good?")).toBeTruthy();

    // Cancel goes back without touching anything.
    await fireEvent.click(row.getByRole("button", { name: "Cancel" }));
    expect(row.getByText("Deletes its library, server data and downloads.")).toBeTruthy();
    expect(invokeMock).not.toHaveBeenCalledWith("reset_local_profile_data", expect.anything());

    await fireEvent.click(row.getByRole("button", { name: "Reset…" }));
    await fireEvent.click(row.getByRole("button", { name: "Confirm reset" }));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("reset_local_profile_data", { profileId: "main" });
    });
  });

  test("creates a profile from the form the New profile button opens", async () => {
    renderSettings();
    const row = document.querySelector<HTMLElement>('[data-testid="create-local-profile"]')!;
    expect(within(row).queryByRole("textbox")).toBeNull();

    await fireEvent.click(within(row).getByRole("button", { name: "New profile" }));
    const port = within(row).getByRole("textbox", { name: "Server port" });
    await fireEvent.input(port, { target: { value: "49a11" } });
    expect((port as HTMLInputElement).value).toBe("4911");

    // Esc closes the form, not Settings.
    await fireEvent.keyDown(port, { key: "Escape" });
    expect(within(row).queryByRole("textbox")).toBeNull();
    expect(store.settingsOpen).toBe(true);

    await fireEvent.click(within(row).getByRole("button", { name: "New profile" }));
    await fireEvent.input(within(row).getByRole("textbox", { name: "Server port" }), { target: { value: "4911" } });
    await fireEvent.keyDown(within(row).getByRole("textbox", { name: "Server port" }), { key: "Enter" });
    expect(store.settings.customLocalProfiles?.map((profile) => profile.port)).toEqual([4911]);
    expect(within(row).queryByRole("textbox")).toBeNull();
  });

  test("starts setup over from General without touching the library", async () => {
    const values = new Map<string, string>();
    const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
    });
    localStorage.setItem("epigraph-first-run", JSON.stringify({ version: 1, status: "complete", step: "complete", path: "fresh" }));
    const reopened = vi.fn();
    window.addEventListener("epigraph:first-run-reopened", reopened);
    renderSettings();

    await fireEvent.click(screen.getByRole("button", { name: "Start" }));

    expect(JSON.parse(localStorage.getItem("epigraph-first-run") ?? "null")).toMatchObject({ status: "pending", step: "theme" });
    expect(reopened).toHaveBeenCalledTimes(1);
    expect(store.navPage).not.toBe("settings");
    expect(invokeMock).not.toHaveBeenCalledWith("reset_local_profile_data", expect.anything());
    window.removeEventListener("epigraph:first-run-reopened", reopened);
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
  });
});
