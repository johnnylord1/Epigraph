/// <reference types="@vitest/browser/matchers" />

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getLocalProfileMeta } from "../../lib/localProfiles";
import { DEFAULT_SETTINGS, store } from "../../store/state.svelte";
import { customizeNovelHtml, scopedNovelCss } from "../../lib/reader/novelCustomization";
import type { RuntimeSettingsTab } from "../../store/state.svelte";

const { invokeMock, tauriFetchMock, gqlMock, loadSettingsStorageRuntimeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(async (command: string) => {
    if (command === "get_storage_info") {
      return {
        manga_bytes: 32_000_000,
        largest_downloads: [{ source: "MangaDex", title: "Downloaded work", bytes: 24_000_000, chapters: 5 }],
        total_bytes: 256_000_000,
        free_bytes: 128_000_000,
        path: "C:/Epigraph",
      };
    }
    if (command === "get_default_downloads_path") return "C:/Epigraph/Downloads";
    if (command === "list_releases") {
      return [{
        tag_name: "v4.2.0",
        name: "Epigraph 4.2.0",
        body: "Stable release.",
        published_at: "2026-07-21T00:00:00Z",
        html_url: "https://github.com/johnnylord1/Epigraph/releases/tag/v4.2.0",
      }];
    }
    if (command === "check_epigraph_update") {
      return { update_available: false, current_version: "4.2.0", version: null, body: null, published_at: null };
    }
    if (command === "get_flaresolverr_local_status") {
      return { installed: false, running: false, path: null, message: null };
    }
    if (command === "get_flaresolverr_docker_status") {
      return { installed: false, daemon: false, running: false, version: null, message: null };
    }
    return null;
  }),
  tauriFetchMock: vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => [],
  })),
  loadSettingsStorageRuntimeMock: vi.fn(async () => ({
    parseMihonBackup: vi.fn(async () => ({ trackerIds: [] })),
    embedMihonExtensionStores: vi.fn((bytes) => bytes),
    buildEpigraphBackupContainer: vi.fn(async () => ({ bytes: new Uint8Array() })),
    buildEpigraphRestorePlan: vi.fn(async () => ({ payloads: [], summary: { summaryLabel: "", summaryBody: "" }, containerIssues: [], executionBlockedReason: null })),
    buildEpigraphAppPayload: vi.fn(() => ({})),
    parseEpigraphAppPayload: vi.fn(async () => ({})),
    buildEpigraphBooksSnapshotFromLibraryState: vi.fn((state) => state),
    buildEpigraphBooksPayload: vi.fn(async () => ({})),
    parseEpigraphBooksPayload: vi.fn(async () => ({ library: { books: [] } })),
    restoreEpigraphBooksPayload: vi.fn(async () => ({ books: [], bookProgress: [], bookBookmarks: [], booksCategories: [], booksCategoryAssignments: {}, issues: [], exportMode: "full" })),
    extractEpigraphMangaPayloadFile: vi.fn(async () => new File([], "backup.tachibk")),
    parseEpigraphMangaPayload: vi.fn(async () => ({ payloadManifest: { requiresRepositories: [] } })),
    buildEpigraphMangaPayload: vi.fn(async () => ({})),
    buildEpigraphNovelsPayload: vi.fn(async () => ({})),
    parseEpigraphNovelsPayload: vi.fn(async () => ({ snapshot: { entries: [], chapters: [], repositories: [], plugins: [] } })),
    restoreEpigraphNovelsPayload: vi.fn(async () => ({ summary: { totalEntries: 0, restoredMetadataOnlyCount: 0, restoredUsableCount: 0 } })),
    buildLnReaderNovelsBackupZip: vi.fn(async () => new Uint8Array()),
    restoreLnReaderNovelsBackup: vi.fn(async () => ({ summary: { totalEntries: 0, restoredMetadataOnlyCount: 0, restoredUsableCount: 0, restoredNeedsRepositoryCount: 0, restoredNeedsPluginCount: 0 } })),
    parseLnReaderNovelsBackup: vi.fn(async () => ({ entries: [], chapters: [], repositories: [], plugins: [] })),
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
    analyzeBackupReconciliation: vi.fn(async () => ({ analysis: { needsReview: [], unresolved: [], warnings: [] } })),
    overlayEntryFromAnalysis: vi.fn(() => ({})),
    buildReconciledBackupFile: vi.fn(() => new File([], "reconciled.tachibk")),
    buildMangaRestoreParityInput: vi.fn(() => []),
    readFileAsArrayBuffer: vi.fn(async () => new ArrayBuffer(0)),
    loadNovelRepositoryState: vi.fn(async () => ({ repositories: [], installedPlugins: [], catalogEntries: [] })),
    saveNovelRepositoryState: vi.fn(async (state) => state),
    installNovelCatalogPlugin: vi.fn(async ({ state }) => state),
  })),
  gqlMock: vi.fn(async (query: string) => {
    const normalized = String(query).toLowerCase();
    if (normalized.includes("sources")) {
      return {
        sources: {
          nodes: [
            {
              id: "mangadex-en",
              name: "MangaDex",
              lang: "en",
              displayName: "MangaDex EN",
              iconUrl: "/mock/mangadex.png",
              isNsfw: false,
            },
            {
              id: "mangadex-ptbr",
              name: "MangaDex",
              lang: "pt-br",
              displayName: "MangaDex PT-BR",
              iconUrl: "/mock/mangadex.png",
              isNsfw: false,
            },
          ],
        },
      };
    }
    if (normalized.includes("extensions")) return { extensions: { nodes: [] } };
    if (normalized.includes("trackers")) return { trackers: { nodes: [] } };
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
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: vi.fn((path: string) => path),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
  emitTo: vi.fn(async () => {}),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => {
  return {
    WebviewWindow: class MockBrowserWebviewWindow {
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
  };
});

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(async () => "4.2.0"),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(async () => null),
  save: vi.fn(async () => null),
}));

vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: tauriFetchMock,
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn(async () => {}),
}));

vi.mock("../../lib/client", () => ({
  gql: gqlMock,
  gqlUpload: vi.fn(async () => ({})),
  thumbUrl: vi.fn((path: string) => path),
  getServerUrl: vi.fn(() => "http://127.0.0.1:4667"),
  getServerAuthHeader: vi.fn(() => null),
  serverFileUrl: vi.fn((path: string) => path),
}));

vi.mock("./settingsStorageRuntime", () => ({
  SETTINGS_EPIGRAPH_BACKUP_EXTENSION: ".epigraphbk",
  loadSettingsStorageRuntime: loadSettingsStorageRuntimeMock,
}));

import Settings from "./Settings.svelte";
import ThemeEditor from "./ThemeEditor.svelte";
import { setupCovers } from "../firstRun/setupCovers";

function resetSettingsStore() {
  store.settings = {
    ...DEFAULT_SETTINGS,
    defaultLocalProfileId: "test",
    serverUrl: "http://127.0.0.1:4667",
    customThemes: [],
    booksCategories: [],
    booksCategoryAssignments: {},
  };
  store.navPage = "settings";
  store.lastPrimaryNavPage = "home";
  store.settingsOpen = true;
  store.runtimeSettingsTab = null;
  store.runtimeResolvedLocalProfileId = "test";
  store.runtimeResolvedLocalProfileMeta = getLocalProfileMeta("test");
  store.runtimeProfileResolutionSource = "settings-default";
  store.runtimeLaunchProfileOverride = null;
  store.runtimeIsOverrideSession = false;
  store.runtimeServerUrl = "http://127.0.0.1:4667";
  store.runtimeServerLabel = "TEST";
  store.categories = [];
  store.libraryMangaSnapshot = [];
}

function renderSettings(initialTab: RuntimeSettingsTab | null = null, width = 1280, rail = false) {
  store.runtimeSettingsTab = initialTab;
  const appShell = document.createElement("div");
  appShell.id = "app-shell";
  if (rail) appShell.classList.add("epigraph-app-shell", "is-rail");
  appShell.style.width = width.toString() + "px";
  appShell.style.height = "800px";
  appShell.style.minHeight = "800px";
  appShell.style.background = "#0f0f11";
  appShell.style.overflow = "hidden";
  appShell.style.position = "relative";
  appShell.style.display = "flex";
  document.body.appendChild(appShell);

  render(Settings, {
    target: appShell,
    props: { onOpenThemeEditor: vi.fn() },
  });
}

async function expectSettingsScreenshot(name: string, heading: string) {
  await waitFor(() => {
    const title = document.querySelector<HTMLElement>(".settings-pane-header__title");
    expect(title?.textContent?.trim()).toBe(heading);
  });
  const root = document.querySelector(".settings-page.epigraph-port--settings");
  if (!root) throw new Error("Settings shell root not found");
  await document.fonts.ready;
  const activeTransitions = root.getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
  await Promise.allSettled(activeTransitions.map((animation) => animation.finished));
  await (
    expect(root) as unknown as {
      toMatchEpigraphScreenshot: (screenshotName: string) => Promise<void>;
    }
  ).toMatchEpigraphScreenshot(name);
}

describe("Settings (browser)", () => {
  beforeEach(() => {
    resetSettingsStore();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    invokeMock.mockClear();
    tauriFetchMock.mockClear();
    gqlMock.mockClear();
    loadSettingsStorageRuntimeMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  test("matches the redesigned General pane", async () => {
    renderSettings();
    await expectSettingsScreenshot("settings-app-general", "General");
  });

  test("uses bundled covers and matching titles even with a populated library", async () => {
    store.libraryMangaSnapshot = [{
      id: 42, title: "Private library title", thumbnailUrl: "/private-cover.jpg", inLibrary: true,
    } as (typeof store.libraryMangaSnapshot)[number]];
    renderSettings();
    const stage = screen.getByTestId("settings-preview-stage");
    expect(stage.querySelector(".ep-spv__home img")?.getAttribute("src")).toBe(setupCovers.chainsaw.src);
    expect(stage.textContent).not.toContain("Private library title");
    expect(stage.querySelector('img[src*="private-cover"]')).toBeNull();
    store.settings.launchIntoLibrary = true;
    await tick();
    const wall = Array.from(stage.querySelectorAll<HTMLImageElement>(".ep-spv__wall img"));
    expect(new Set(wall.map(image => image.src)).size).toBe(8);
    expect(stage.querySelector(".ep-spv__ntf-cov img")?.getAttribute("src")).toBe(setupCovers.sololeveling.src);
    expect(stage.querySelector(".ep-spv__ntf-t")?.textContent).toBe(setupCovers.sololeveling.title);
    expect(stage.textContent).not.toContain("Private library title");
    expect(stage.querySelector('img[src*="private-cover"]')).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Reader" }));
    expect(stage.querySelector(".ep-spv__comic-art")?.getAttribute("src")).toBe(setupCovers.chainsaw.src);
    await fireEvent.click(screen.getByRole("button", { name: "On-screen controls" }));
    const controls = screen.getByRole("complementary", { name: "Reader controls preview" });
    expect(controls.querySelector(".oc__img img")?.getAttribute("src")).toBe(setupCovers.chainsaw.src);
    expect(controls.textContent).toContain(setupCovers.chainsaw.title);
    expect(controls.textContent).not.toContain("Private library title");
  });

  test("keeps both previews at full opacity with notifications and reading activity disabled", () => {
    store.settings.discordRpc = false;
    store.settings.notifyLibraryUpdates = false;
    renderSettings();
    for (const id of ["notifications", "discord"]) {
      const preview = document.querySelector(`[data-preview-for="${id}"]`)!;
      expect(getComputedStyle(preview).opacity).toBe("1");
    }
  });

  test("reflects Discord privacy changes in its live preview", async () => {
    store.settings.discordRpc = true;
    renderSettings();
    const preview = screen.getByText("On Discord", { exact: true }).closest("section")!;
    expect(preview.querySelector(".ep-spv__dc-m")?.textContent).toMatch(/Chapter/);

    await fireEvent.click(screen.getByRole("switch", { name: "Private mode" }));
    expect(preview.textContent).toContain("Reading in Epigraph");
    expect(preview.querySelector(".ep-spv__dc-m")).toBeNull();
    expect(preview.querySelector(".ep-spv__dc-cov")).toBeNull();
    expect(getComputedStyle(preview).opacity).toBe("1");
  });

  test("keeps on-screen controls separate for each reader and updates the preview", async () => {
    renderSettings();
    await fireEvent.click(screen.getByRole("button", { name: "Reader" }));
    await fireEvent.click(screen.getByRole("button", { name: "On-screen controls" }));
    await fireEvent.click(screen.getByRole("button", { name: "Side" }));
    expect(store.settings.readerChrome?.manga?.progress).toBe("side");
    await fireEvent.click(screen.getByRole("tab", { name: "Novels" }));
    expect(screen.getByRole("group", { name: "Progress" }).querySelector("button[aria-pressed=true]")?.textContent).toBe("Bottom");
    await fireEvent.click(screen.getByRole("switch", { name: "Show Bookmark" }));
    expect(store.settings.readerChrome?.novel?.actions.find((action) => action.id === "bookmark")?.visible).toBe(true);
    expect(screen.getByRole("complementary", { name: "Reader controls preview" }).querySelector('[title="Bookmark"]')).toBeTruthy();
  });

  test("aligns the top bar preview with its controls for each reader after resizing", async () => {
    renderSettings("reader", 1600);
    await fireEvent.click(screen.getByRole("button", { name: "On-screen controls" }));
    const center = (node: Element) => {
      const rect = node.getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    for (const kind of ["Comics", "Books", "Novels"]) {
      await fireEvent.click(screen.getByRole("tab", { name: kind }));
      for (const width of [1600, 1280]) {
        document.getElementById("app-shell")!.style.width = width + "px";
        await waitFor(() => {
          const [progress, brightness] = document.querySelectorAll(".controls-layout .grp h3");
          expect(progress.getBoundingClientRect().top === brightness.getBoundingClientRect().top).toBe(width === 1600);
          const title = document.querySelector('[data-stage-anchor="top-bar"] h3')!;
          const preview = document.querySelector(".controls-layout .stb + .stb .stl")!;
          expect(Math.abs(center(title) - center(preview))).toBeLessThanOrEqual(1);
        });
      }
    }
  });

  test("aligns theme previews to their groups as the embedded editor reflows", async () => {
    const host = document.createElement("div");
    host.style.cssText = "width: 1356px; height: 800px";
    document.body.appendChild(host);
    render(ThemeEditor, { target: host, props: { embedded: true, onClose: vi.fn() } });
    const covers = host.querySelectorAll<HTMLImageElement>(".te-library-covers img");
    expect(covers).toHaveLength(4);
    await Promise.all(Array.from(covers, image => image.decode()));
    await fireEvent.input(screen.getByRole("slider", { name: "Corner roundness" }), { target: { value: "12" } });
    await fireEvent.input(screen.getByLabelText("Selection edge"), { target: { value: "#123456" } });
    const selection = host.querySelector(".te-reader-example strong")!;
    expect(getComputedStyle(selection).borderRadius).toBe("12px");
    expect(getComputedStyle(selection).borderColor).toBe("rgb(18, 52, 86)");
    await fireEvent.click(host.querySelector(".te-advanced summary")!);
    for (const width of [1356, 1036, 728]) {
      host.style.width = width + "px";
      await waitFor(() => {
        const body = host.querySelector<HTMLElement>(".te-body")!;
        expect(body.scrollWidth).toBe(body.clientWidth);
        const advanced = host.querySelector<HTMLElement>(".te-advanced")!;
        expect(advanced.scrollWidth).toBe(advanced.clientWidth);
        const [theme, colors, status] = [...host.querySelectorAll(".te-page-group")].map(el => el.getBoundingClientRect());
        const [library, badges] = [...host.querySelectorAll(".te-page-preview > section")].map(el => el.getBoundingClientRect());
        expect(colors.top === theme.top).toBe(width === 1356);
        if (width === 728) {
          expect(library.top).toBeGreaterThan(status.bottom);
        } else {
          expect(library.top).toBe(colors.top);
          expect(badges.top).toBe(status.top);
        }
      });
    }
  });

  test("applies novel text rules and isolated scripts while preserving chapter markup", async () => {
    const input = '<p>Salt <em>ledger</em></p>';
    const result = await customizeNovelHtml(input, {
      presets: [],
      rules: [{ id: "one", name: "Title", find: "Salt", replace: "Stone", regex: false, enabled: true }],
      snippets: [{ id: "one", name: "Capital letters", language: "js", code:
        'return typeof document === "undefined" && typeof __TAURI_INTERNALS__ === "undefined" ? text.toUpperCase() : "unsafe";', enabled: true }],
    });
    expect(result).toBe("<p>STONE <em>LEDGER</em></p>");
    const css = scopedNovelCss([{ id: "one", name: "Colors", language: "css", enabled: true,
      code: "@import 'https://example.invalid/style.css'; p { color: red; background-image: url(https://example.invalid/pixel); }" }], "[data-test-novel]");
    expect(css).toContain("[data-test-novel] :is(p)");
    expect(css).toContain("color:red");
    expect(css).not.toContain("https://");
  });

  test("keeps the General previews level with their groups when content grows and scrolls", async () => {
    renderSettings();
    const pane = document.querySelector<HTMLElement>('[data-settings-pane="general"]')!;
    const stage = screen.getByTestId("settings-preview-stage");
    const headings = [...pane.querySelectorAll<HTMLElement>(".settings-card__title")].slice(0, 3);
    const labels = [...stage.querySelectorAll<HTMLElement>(".ep-spv__eyebrow")];
    const center = (element: HTMLElement) => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    };
    const expectAligned = () => {
      expect(labels).toHaveLength(3);
      headings.forEach((heading, index) => {
        expect(Math.abs(center(heading) - center(labels[index])), heading.textContent).toBeLessThanOrEqual(1);
      });
    };

    await waitFor(expectAligned);
    const startup = headings[0].closest<HTMLElement>(".settings-card")!;
    startup.style.minHeight = `${startup.offsetHeight + 100}px`;
    await waitFor(expectAligned);

    const scrollPane = pane.closest<HTMLElement>(".settings-pane-shell")!;
    scrollPane.scrollTop = 300;
    expect(scrollPane.scrollTop).toBeGreaterThan(0);
    await waitFor(expectAligned);
  });

  test("keeps adjacent groups level on a wide pane and realigns notifications after narrowing it", async () => {
    renderSettings("general", 1600);
    const startup = document.querySelector<HTMLElement>('[data-preview-anchor="startup"]')!;
    const notices = document.querySelector<HTMLElement>('[data-preview-anchor="notifications"]')!;
    const preview = document.querySelector<HTMLElement>('[data-preview-for="notifications"]')!;
    await waitFor(() => {
      expect(notices.offsetLeft).toBeGreaterThan(startup.offsetLeft);
      expect(notices.offsetTop).toBe(startup.offsetTop);
      const discord = document.querySelector<HTMLElement>('[data-preview-anchor="discord"]')!;
      expect(discord.offsetLeft).toBe(notices.offsetLeft);
      expect(discord.offsetTop).toBeLessThan(startup.offsetTop + startup.offsetHeight);
      expect(preview.getBoundingClientRect().top).toBeGreaterThan(notices.getBoundingClientRect().top);
    });
    document.getElementById("app-shell")!.style.width = "1280px";
    await waitFor(() => {
      expect(notices.offsetLeft).toBe(startup.offsetLeft);
      const center = (node: Element) => {
        const rect = node.getBoundingClientRect();
        return rect.top + rect.height / 2;
      };
      expect(Math.abs(center(notices.querySelector(".settings-card__title")!) -
        center(preview.querySelector(".ep-spv__eyebrow")!))).toBeLessThanOrEqual(1);
    });
  });

  test("previews the current shortcut, cancels with Esc and follows a reassignment", async () => {
    renderSettings("keybinds", 1600);
    const button = screen.getByRole("button", { name: "F" });
    const keys = (state: string) => [...document.querySelectorAll(".ep-spv__kbd-key." + state)].map(key => key.textContent?.trim());
    expect(keys("is-bound")).toContain("F");
    button.focus();
    await waitFor(() => expect(keys("is-hot")).toContain("F"));
    await fireEvent.click(button);
    expect(getComputedStyle(button, "::after").display).not.toBe("none");
    expect(getComputedStyle(button, "::after").height).toBe("1.5px");
    expect(getComputedStyle(button).color).toBe(getComputedStyle(button, "::after").backgroundColor);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(store.settings.keybinds.toggleFullscreen).toBe("f");
    expect(button.classList.contains("listening")).toBe(false);
    expect(store.settingsOpen).toBe(true);
    await fireEvent.click(button);
    await fireEvent.keyDown(window, { key: "z" });
    expect(keys("is-bound")).toContain("Z");
    expect(keys("is-bound")).not.toContain("F");
  });

  test("keeps the profile creation row readable in a narrow app window", async () => {
    renderSettings(null, 800);
    const row = document.querySelector<HTMLElement>('[data-testid="create-local-profile"]');
    row?.querySelector<HTMLButtonElement>("button")?.click();
    await tick();
    const body = row?.querySelector<HTMLElement>(".settings-mini-row__body");

    expect(row).toBeTruthy();
    expect(body).toBeTruthy();
    expect(getComputedStyle(row!).flexDirection).toBe("column");
    expect(body!.getBoundingClientRect().width).toBeCloseTo(row!.clientWidth, 0);
    expect(row!.scrollWidth).toBeLessThanOrEqual(row!.clientWidth);
  });

  test("matches the redesigned Reader pane", async () => {
    renderSettings("reader");
    await expectSettingsScreenshot("settings-reader-library-reader", "Reader");
  });

  test("matches the redesigned Content pane", async () => {
    renderSettings("content");
    await expectSettingsScreenshot("settings-content-integrations-content", "Content");
  });

  test("keeps the selected languages and moves a source between rule lists", async () => {
    renderSettings("content");
    const english = await screen.findByRole("button", { name: /English.*1 source/ });
    await fireEvent.click(english);
    expect(store.settings.contentSourceLanguages).not.toContain("en");
    await fireEvent.input(screen.getByLabelText("Filter sources…"), { target: { value: "MangaDex" } });
    await fireEvent.click(await screen.findByRole("button", { name: "Block" }));
    expect(store.settings.nsfwBlockedSourceIds).toEqual(["mangadex-en", "mangadex-ptbr"]);
    await fireEvent.click(screen.getByRole("button", { name: /^Allowed/ }));
    await fireEvent.click(await screen.findByRole("button", { name: "Allow" }));
    expect(store.settings.nsfwBlockedSourceIds).toEqual([]);
    expect(store.settings.nsfwAllowedSourceIds).toEqual(["mangadex-en", "mangadex-ptbr"]);
    await fireEvent.click(screen.getByRole("button", { name: /Remove: MangaDex/ }));
    expect(store.settings.nsfwAllowedSourceIds).toEqual([]);
  });

  test("enables the lock only after a valid PIN and keeps it on canceled edits", async () => {
    renderSettings("security");
    const toggle = await screen.findByRole("switch", { name: "Require PIN on launch" });
    await fireEvent.click(toggle);
    const input = await screen.findByLabelText("PIN");
    await fireEvent.input(input, { target: { value: "12" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(store.settings.appLockEnabled).toBeFalsy();
    await fireEvent.input(input, { target: { value: "1234" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(store.settings.appLockEnabled).toBe(true);
    await fireEvent.click(await screen.findByRole("button", { name: "Change" }));
    const edit = await screen.findByLabelText("PIN");
    await fireEvent.input(edit, { target: { value: "" } });
    await fireEvent.keyDown(edit, { key: "Enter" });
    await fireEvent.keyDown(edit, { key: "Escape" });
    expect(store.settings.appLockPin).toBe("1234");
    expect(store.settings.appLockEnabled).toBe(true);
  });

  test("matches the redesigned Storage pane", async () => {
    renderSettings("storage");
    await expectSettingsScreenshot("settings-system-storage", "Storage");
  });

  test("lays out Storage groups in two columns with a full-width download ranking", async () => {
    renderSettings("storage");
    await screen.findByText("Downloaded work");
    const grid = document.querySelector<HTMLElement>(".settings-storage-grid")!;
    const groups = [...grid.children] as HTMLElement[];
    const [summary, locations, downloads, cleanup, backups, ranking] = groups.map((group) => group.getBoundingClientRect());
    expect(locations.right).toBeLessThan(downloads.left);
    expect(locations.top).toBeCloseTo(downloads.top, 0);
    expect(cleanup.top).toBeCloseTo(backups.top, 0);
    expect(ranking.top).toBeGreaterThan(backups.bottom);
    expect(ranking.width).toBeCloseTo(summary.width, 0);
    expect(screen.queryByTestId("settings-preview-stage")).toBeNull();
  });

  test("gives books their own color filter, tint and page number", async () => {
    renderSettings("reader", 1600);
    await fireEvent.click(screen.getByRole("tab", { name: "Books" }));
    const filter = screen.getByRole("group", { name: "Color filter" });
    await fireEvent.click(within(filter).getByRole("button", { name: "Sepia" }));
    expect(store.settings.bookColorFilter).toBe("sepia");
    expect(store.settings.novelColorFilter ?? "off").toBe("off");
    await fireEvent.click(screen.getByRole("switch", { name: "Custom tint" }));
    expect(store.settings.bookCustomTint).toBe(true);
    expect(store.settings.novelCustomTint ?? false).toBe(false);
    expect(await screen.findByRole("group", { name: "Color filter" })).toBeTruthy();
    const pageNumber = screen.getByRole("switch", { name: "Page number" });
    expect(pageNumber.getAttribute("aria-checked")).toBe("true");
    await fireEvent.click(pageNumber);
    expect(store.settings.readerChrome?.book?.numbers).toBe(false);
  });

  test("shows the chapter code editor before adding a snippet", async () => {
    renderSettings("reader", 1600);
    await fireEvent.click(screen.getByRole("tab", { name: "Novels" }));
    await fireEvent.click(screen.getByRole("button", { name: "Custom CSS and JS" }));
    const editor = screen.getByRole("textbox", { name: "Your CSS" });
    const code = document.querySelector(".primary-code")!.getBoundingClientRect();
    const snippets = document.querySelector(".snippets")!.getBoundingClientRect();
    expect(snippets.top).toBe(code.top);
    expect(snippets.left).toBeGreaterThan(code.right);
    await fireEvent.input(editor, { target: { value: "p { color: rgb(2, 3, 4); }" } });
    const preview = screen.getByRole("complementary", { name: "Novel customization preview" });
    expect(store.settings.novelCustomization?.primaryCode?.css).toContain("rgb(2, 3, 4)");
    expect(getComputedStyle(preview.querySelector("p")!).color).toBe("rgb(2, 3, 4)");
    await fireEvent.click(screen.getByRole("button", { name: "JavaScript" }));
    expect(screen.getByRole("textbox", { name: "Your JavaScript" })).toBeTruthy();
  });

  test("returns to Novels on Escape and edits a rule without changing it on cancel", async () => {
    renderSettings("reader");
    await fireEvent.click(screen.getByRole("tab", { name: "Novels" }));
    await fireEvent.click(screen.getByRole("button", { name: "Custom CSS and JS" }));
    for (const link of ["Style presets", "Find and replace"]) {
      await fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByRole("tab", { name: "Novels" }).getAttribute("aria-selected")).toBe("true");
      await fireEvent.click(screen.getByRole("button", { name: link }));
      expect(screen.getByRole("heading", { name: link })).toBeTruthy();
    }
    const edit = screen.getAllByRole("button", { name: "Edit" })[0];
    edit.focus();
    expect(document.activeElement).toBe(edit);
    await fireEvent.click(edit);
    const regex = screen.getByRole("switch", { name: "Regular expression" });
    const initial = regex.getAttribute("aria-checked");
    await fireEvent.click(regex);
    expect(regex.getAttribute("aria-checked")).not.toBe(initial);
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await fireEvent.click(edit);
    expect(screen.getByRole("switch", { name: "Regular expression" }).getAttribute("aria-checked")).toBe(initial);
  });

  test("shows measured download sizes and opens Downloads", async () => {
    renderSettings("storage");
    const work = await screen.findByText("Downloaded work");
    expect(work.closest(".settings-storage-work")?.textContent).toMatch(/5 downloaded/);
    await fireEvent.click(screen.getByRole("button", { name: "Manage downloads" }));
    expect(store.navPage).toBe("downloads");
  });

  test("matches the redesigned About pane", async () => {
    renderSettings("about");
    await expectSettingsScreenshot("settings-advanced-about", "About");
  });

  test.each(["appearance", "about"] as const)("spans the full width on %s without a preview, groups side by side", (tab) => {
    renderSettings(tab);
    const layout = document.querySelector<HTMLElement>(".settings-main-columns")!;
    const body = layout.querySelector<HTMLElement>(".settings-pane-body")!;
    const groups = [...body.querySelectorAll<HTMLElement>(`.settings-pane[data-settings-pane="${tab}"] .settings-grid > .settings-card`)];
    const layoutStyle = getComputedStyle(layout);
    const contentWidth = layout.clientWidth - parseFloat(layoutStyle.paddingLeft) - parseFloat(layoutStyle.paddingRight);

    expect(screen.queryByTestId("settings-preview-stage")).toBeNull();
    expect(body.getBoundingClientRect().width).toBeCloseTo(contentWidth, 0);
    expect(groups.length).toBeGreaterThan(1);
    const columns = groups.filter((group) => !group.classList.contains("settings-card--wide"));
    expect(columns.length).toBeGreaterThan(1);
    const [first, second] = columns.map((group) => group.getBoundingClientRect());
    expect(first.right).toBeLessThan(second.left);
    expect(first.top).toBeCloseTo(second.top, 0);
    for (const wide of groups.filter((group) => group.classList.contains("settings-card--wide"))) {
      expect(wide.getBoundingClientRect().width).toBeCloseTo(body.getBoundingClientRect().width, 0);
    }
  });

  test("shows all built-in theme thumbnails in a horizontal gallery", () => {
    renderSettings("appearance");
    const gallery = document.querySelector<HTMLElement>(".settings-theme-gallery")!;
    const thumbnails = [...gallery.querySelectorAll<HTMLElement>(".settings-theme-art:not(.settings-theme-art--new)")];

    expect(thumbnails).toHaveLength(16);
    expect(gallery.scrollWidth).toBeGreaterThanOrEqual(gallery.clientWidth);
    for (const thumbnail of thumbnails) {
      const box = thumbnail.getBoundingClientRect();
      expect(box.width).toBeGreaterThan(box.height);
    }
  });

  test("uses the desktop rail width and keeps section search accessible", async () => {
    renderSettings("appearance", 800, true);
    const rail = screen.getByRole("complementary", { name: "Settings" });
    const firstTheme = document.querySelector(".settings-theme-choice")!;
    expect(rail.getBoundingClientRect().width).toBe(64);
    expect(firstTheme.getBoundingClientRect().left).toBe(92);

    const search = screen.getByRole("combobox", { name: "Find a setting" });
    search.focus();
    expect(search.getBoundingClientRect().width).toBeGreaterThan(100);
    await fireEvent.input(search, { target: { value: "Storage" } });
    await fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByRole("heading", { name: "Storage", level: 1 })).toBeTruthy();
    expect((search as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "General" })).toBeTruthy();
  });

  test("fills the finder with the settings of pages not opened yet, without leaving the current one", async () => {
    renderSettings("general", 1280, true);
    const search = screen.getByRole("combobox", { name: "Find a setting" });
    search.focus();
    await fireEvent.input(search, { target: { value: "theme" } });
    await waitFor(() => {
      const found = [...document.querySelectorAll(".settings-navigator__result")];
      expect(found.length).toBeGreaterThan(1);
    });
    expect(document.querySelector("[data-settings-pane].is-active")?.getAttribute("data-settings-pane")).toBe("general");
  });

  test("counts only library titles in each comics folder", async () => {
    // A Mihon backup keeps folder links for titles removed from the library; Suwayomi restores those links too.
    store.categories = [{
      id: 1,
      name: "Lendo",
      order: 1,
      default: false,
      includeInUpdate: "UNSET",
      includeInDownload: "UNSET",
      mangas: { nodes: [{ id: 10, inLibrary: true }, { id: 11, inLibrary: false }, { id: 12, inLibrary: false }] },
    }] as unknown as typeof store.categories;
    renderSettings("folders");

    await waitFor(() => {
      const row = [...document.querySelectorAll<HTMLElement>('[data-settings-pane="categories"] .settings-cat-inline-row')]
        .find((entry) => entry.querySelector(".settings-cat-inline-row__name")?.textContent === "Lendo");
      expect(row?.querySelector(".settings-cat-inline-row__count")?.textContent).toBe("1");
    });
  });
});
