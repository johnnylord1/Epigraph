import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const STORE_KEY = "epigraph-store";
const STORE_VERSION = 7;

async function loadStore(settings: Record<string, unknown>) {
  vi.resetModules();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => key === STORE_KEY ? JSON.stringify({ storeVersion: STORE_VERSION, settings }) : null,
    setItem: vi.fn(),
  });
  return import("./state.svelte");
}

describe("Suwayomi preferences are scoped to the selected local profile", () => {
  beforeAll(async () => {
    await loadStore({});
    vi.unstubAllGlobals();
  }, 60_000);

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("migrates legacy top-level server preferences into the default profile", async () => {
    const { store } = await loadStore({
      defaultLocalProfileId: "main",
      saveChaptersAsCbz: false,
      downloadNewChapters: "never",
      autoBackupSchedule: "off",
    });

    expect(store.settings.profileScopedSettings.main).toMatchObject({
      saveChaptersAsCbz: false,
      downloadNewChapters: "never",
      autoBackupSchedule: "off",
    });
  });

  it("keeps linked works and the zoom when another setting changes later", async () => {
    const { store, updateSettings } = await loadStore({ defaultLocalProfileId: "main" });
    store.runtimeResolvedLocalProfileId = "main";
    store.linkManga(1, 2);
    updateSettings({ uiZoom: 1.2 });
    updateSettings({ compactSidebar: true });
    expect(store.getLinkedMangaIds(1)).toEqual([2]);
    expect(store.settings.uiZoom).toBe(1.2);
    expect(store.settings.profileScopedSettings.main).toMatchObject({ uiZoom: 1.2, mangaLinks: { 1: [2], 2: [1] } });
    store.unlinkManga(1, 2);
    updateSettings({ compactSidebar: false });
    expect(store.getLinkedMangaIds(1)).toEqual([]);
  });

  it("does not carry one profile's selected server preferences into another profile", async () => {
    const { store, updateSettings } = await loadStore({
      defaultLocalProfileId: "main",
      customLocalProfiles: [{ id: "reading-b", label: "Reading B", port: 5678 }],
      saveChaptersAsCbz: false,
      downloadNewChapters: "never",
      autoBackupSchedule: "off",
    });

    store.runtimeResolvedLocalProfileId = "reading-b";
    updateSettings({});
    expect(store.settings.saveChaptersAsCbz).toBeUndefined();
    expect(store.settings.downloadNewChapters).toBeUndefined();
    expect(store.settings.autoBackupSchedule).toBeUndefined();

    updateSettings({ downloadNewChapters: "always" });
    store.runtimeResolvedLocalProfileId = "main";
    updateSettings({});
    expect(store.settings).toMatchObject({
      saveChaptersAsCbz: false,
      downloadNewChapters: "never",
      autoBackupSchedule: "off",
    });

    store.runtimeResolvedLocalProfileId = "reading-b";
    updateSettings({});
    expect(store.settings.saveChaptersAsCbz).toBeUndefined();
    expect(store.settings.downloadNewChapters).toBe("always");
    expect(store.settings.autoBackupSchedule).toBeUndefined();
  });
});
