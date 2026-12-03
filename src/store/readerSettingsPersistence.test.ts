import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const STORE_KEY = "epigraph-store";
const STORE_VERSION = 7;
const localValues = new Map<string, string>();
const setItem = vi.fn((key: string, value: string) => localValues.set(key, value));

async function loadStore(settings: Record<string, unknown>) {
  vi.resetModules();
  localValues.set(STORE_KEY, JSON.stringify({ storeVersion: STORE_VERSION, settings }));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => localValues.get(key) ?? null,
    setItem,
  });
  return (await import("./state.svelte")).store;
}

describe("reader settings persistence", () => {
  beforeAll(async () => {
    await loadStore({});
    vi.unstubAllGlobals();
  }, 60_000);

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    localValues.clear();
    setItem.mockClear();
  });

  it("persists comics settings immediately without changing shared prose settings", async () => {
    const store = await loadStore({
      readerBrightness: 0.35,
      proseReaderFontSize: 22,
      bookProseReaderFontSize: 18,
      novelReaderBrightness: 0.75,
      bookReaderBrightness: 0.4,
    });
    setItem.mockClear();

    store.updateSettings({ pageStyle: "double", readerZoom: 1.7, readerBrightness: 0.6, fitMode: "width" });

    expect(setItem).toHaveBeenCalledTimes(1);
    const persisted = JSON.parse(localValues.get(STORE_KEY) ?? "{}");
    expect(persisted.settings).toMatchObject({
      pageStyle: "double",
      readerZoom: 1.7,
      readerBrightness: 0.6,
      proseReaderFontSize: 22,
      bookProseReaderFontSize: 22,
      novelReaderBrightness: 0.75,
      bookReaderBrightness: 0.75,
    });

    const reloaded = await loadStore(persisted.settings);
    expect(reloaded.settings.readerBrightness).toBe(0.6);
    expect(reloaded.settings.proseReaderFontSize).toBe(22);
    expect(reloaded.settings.bookProseReaderFontSize).toBe(22);
  });

  it("shares book updates with novels and preserves aliases after reloading", async () => {
    const store = await loadStore({ proseReaderTheme: "nocturne", bookReaderBrightness: 0.4 });
    setItem.mockClear();

    store.updateSettings({ bookProseReaderTheme: "sepia", bookReaderBrightness: 0.7 });

    expect(store.settings.proseReaderTheme).toBe("sepia");
    expect(store.settings.bookProseReaderTheme).toBe("sepia");
    expect(store.settings.novelReaderBrightness).toBe(0.7);
    expect(setItem).toHaveBeenCalledTimes(1);
    const persisted = JSON.parse(localValues.get(STORE_KEY) ?? "{}");
    const reloaded = await loadStore(persisted.settings);
    expect(reloaded.settings.proseReaderTheme).toBe("sepia");
    expect(reloaded.settings.bookProseReaderTheme).toBe("sepia");
    expect(reloaded.settings.novelReaderBrightness).toBe(0.7);
    expect(reloaded.settings.bookReaderBrightness).toBe(0.7);
  });

  it("adopts reader settings from the runtime resolved profile", async () => {
    const profileSettings = {
      customLocalProfiles: [{ id: "profile-a", label: "A", port: 4568 }],
      defaultLocalProfileId: "main",
      proseReaderFontSize: 20,
      profileScopedSettings: {
        main: { proseReaderFontSize: 20 },
        "profile-a": { proseReaderFontSize: 28, bookProseReaderFontSize: 18 },
      },
    };
    const store = await loadStore(profileSettings);

    store.runtimeResolvedLocalProfileId = "profile-a";
    store.adoptPersistedReaderState();

    expect(store.settings.proseReaderFontSize).toBe(28);
    expect(store.settings.bookProseReaderFontSize).toBe(28);
  });
});
