import { afterEach, describe, expect, test } from "vitest";
import { closeActivityPanel, openActivityPanel, openBookReader, openHomeDashboard, openHomeHistory, openMangaDetail, openReader, openSearchSources, setNavPage, setSettingsOpen, store, updateSettings } from "./state.svelte";

describe("navigation subscriptions", () => {
  afterEach(() => {
    openHomeDashboard();
    store.setRuntimeSettingsTab(null);
    store.activeManga = null;
    store.activeBookId = null;
    store.activeBookReaderId = null;
    store.activeNovelDetail = null;
    store.activeNovelReader = null;
    store.activeChapter = null;
    store.activeChapterList = [];
    store.previewManga = null;
    store.pageUrls = [];
    store.pageNumber = 1;
    closeActivityPanel();
  });

  test("emits when navPage changes", () => {
    const seen: string[] = [];
    const unsubscribe = store.subscribeNavigation(() => {
      seen.push(store.navPage);
    });

    setNavPage("downloads");
    setNavPage("library");
    unsubscribe();
    setNavPage("home");

    expect(seen).toEqual(["downloads", "library"]);
  });

  test("opens General from the shell and preserves an explicit Settings destination", () => {
    setNavPage("library");
    setSettingsOpen(true);
    expect(store.runtimeSettingsTab).toBe("general");

    setSettingsOpen(false);
    expect(store.navPage).toBe("library");
    store.setRuntimeSettingsTab("storage");
    setSettingsOpen(true);
    expect(store.runtimeSettingsTab).toBe("storage");
  });

  test("openHomeDashboard clears active detail state", () => {
    store.activeManga = { id: 42, title: "Test", thumbnailUrl: "" } as never;
    store.activeBookId = "book-1";
    store.activeBookReaderId = "reader-1";
    store.activeNovelDetail = { novelId: "novel-1" } as never;
    store.activeNovelReader = { novelId: "novel-1" } as never;
    store.activeChapter = { id: 99 } as never;
    store.activeChapterList = [{ id: 99 } as never];
    store.activeSource = { id: "source-1" } as never;
    store.genreFilter = "action";
    store.libraryFilter = "all";

    openHomeDashboard();

    expect(store.navPage).toBe("home");
    expect(store.activeManga).toBeNull();
    expect(store.activeBookId).toBeNull();
    expect(store.activeBookReaderId).toBeNull();
    expect(store.activeNovelDetail).toBeNull();
    expect(store.activeNovelReader).toBeNull();
    expect(store.activeChapter).toBeNull();
    expect(store.activeChapterList).toEqual([]);
    expect(store.activeSource).toBeNull();
    expect(store.genreFilter).toBe("");
    expect(store.libraryFilter).toBe("library");
  });

  test("setNavPage clears active detail and reader state deterministically", () => {
    store.activeManga = { id: 42, title: "Test", thumbnailUrl: "" } as never;
    store.activeBookId = "book-1";
    store.activeBookReaderId = "reader-1";
    store.activeNovelDetail = { novelId: "novel-1" } as never;
    store.activeNovelReader = { novelId: "novel-1" } as never;
    store.activeChapter = { id: 99 } as never;
    store.activeChapterList = [{ id: 99 } as never];
    store.activeSource = { id: "source-1" } as never;
    store.homePanelHint = "history";

    setNavPage("search");

    expect(store.navPage).toBe("search");
    expect(store.activeManga).toBeNull();
    expect(store.activeBookId).toBeNull();
    expect(store.activeBookReaderId).toBeNull();
    expect(store.activeNovelDetail).toBeNull();
    expect(store.activeNovelReader).toBeNull();
    expect(store.activeChapter).toBeNull();
    expect(store.activeChapterList).toEqual([]);
    expect(store.activeSource).toBeNull();
    expect(store.homePanelHint).toBeNull();
  });

  test("openMangaDetail covers the page it was opened from, so Back returns there", () => {
    for (const [from, under] of [["home", "home"], ["search", "search"], ["library", "library"], ["downloads", "library"]] as const) {
      setNavPage(from);
      openMangaDetail({ id: 42, title: "Opened", thumbnailUrl: "" } as never);
      expect(store.navPage).toBe(under);
      store.activeManga = null;
    }
  });

  test("openMangaDetail navigates to library without clearing the selected manga", () => {
    store.activeBookId = "book-1";
    store.activeBookReaderId = "book-1";
    store.activeNovelDetail = { novelId: "novel-1" } as never;
    store.activeNovelReader = { novelId: "novel-1" } as never;
    store.activeChapter = { id: 99 } as never;
    store.activeChapterList = [{ id: 99 } as never];
    store.previewManga = { id: 11, title: "Preview", thumbnailUrl: "" } as never;
    store.activeSource = { id: "source-1" } as never;

    store.navPage = "library";
    openMangaDetail({ id: 42, title: "Opened", thumbnailUrl: "" } as never);

    expect(store.navPage).toBe("library");
    expect(store.librarySection).toBe("comics");
    expect(store.activeManga?.id).toBe(42);
    expect(store.activeBookId).toBeNull();
    expect(store.activeBookReaderId).toBeNull();
    expect(store.activeNovelDetail).toBeNull();
    expect(store.activeNovelReader).toBeNull();
    expect(store.activeChapter).toBeNull();
    expect(store.activeChapterList).toEqual([]);
    expect(store.previewManga).toBeNull();
    expect(store.activeSource).toBeNull();
  });

  test("reader entry points clear competing reader and detail state", () => {
    store.activeBookId = "book-1";
    store.activeBookReaderId = "book-1";
    store.activeNovelDetail = { novelId: "novel-1" } as never;
    store.activeNovelReader = { novelId: "novel-1" } as never;

    openReader(
      { id: 99, mangaId: 42, name: "Chapter 1" } as never,
      [{ id: 99, mangaId: 42, name: "Chapter 1" } as never],
      { id: 42, title: "Manga", thumbnailUrl: "" } as never,
    );

    expect(store.activeManga?.id).toBe(42);
    expect(store.activeChapter?.id).toBe(99);
    expect(store.activeBookId).toBeNull();
    expect(store.activeBookReaderId).toBeNull();
    expect(store.activeNovelDetail).toBeNull();
    expect(store.activeNovelReader).toBeNull();

    store.activeManga = { id: 42, title: "Manga", thumbnailUrl: "" } as never;
    store.activeNovelDetail = { novelId: "novel-1" } as never;
    store.activeNovelReader = { novelId: "novel-1" } as never;
    store.activeChapter = { id: 99 } as never;
    store.activeChapterList = [{ id: 99 } as never];

    openBookReader("book-2");

    expect(store.activeBookId).toBe("book-2");
    expect(store.activeBookReaderId).toBe("book-2");
    expect(store.activeManga).toBeNull();
    expect(store.activeNovelDetail).toBeNull();
    expect(store.activeNovelReader).toBeNull();
    expect(store.activeChapter).toBeNull();
    expect(store.activeChapterList).toEqual([]);
  });

  test("shortcut navigation clears detail state while applying hints", () => {
    store.activeManga = { id: 42, title: "Test", thumbnailUrl: "" } as never;
    store.activeSource = { id: "source-1" } as never;
    store.activeBookReaderId = "reader-1";

    openSearchSources("extensions", "repos");

    expect(store.navPage).toBe("search");
    expect(store.searchTabHint).toBe("sources");
    expect(store.searchSourcesPaneHint).toBe("extensions");
    expect(store.extensionsPanelHint).toBe("repos");
    expect(store.activeManga).toBeNull();
    expect(store.activeSource).toBeNull();
    expect(store.activeBookReaderId).toBeNull();

    store.activeManga = { id: 43, title: "Another", thumbnailUrl: "" } as never;
    openHomeHistory();

    expect(store.navPage).toBe("home");
    expect(store.homePanelHint).toBe("history");
    expect(store.activeManga).toBeNull();
  });

  test("openHomeHistory remembers the page that opened activity", () => {
    setNavPage("library");

    openHomeHistory(store.navPage);

    expect(store.navPage).toBe("home");
    expect(store.homePanelHint).toBe("history");
    expect(store.homePanelReturnPage).toBe("library");

    setNavPage(store.homePanelReturnPage!);

    expect(store.navPage).toBe("library");
    expect(store.homePanelHint).toBeNull();
    expect(store.homePanelReturnPage).toBeNull();
  });

  test("activity panel opens over the current tab and closes without navigation", () => {
    setNavPage("downloads");

    openActivityPanel(store.navPage);

    expect(store.navPage).toBe("downloads");
    expect(store.activityPanelOpen).toBe(true);
    expect(store.activityPanelReturnPage).toBe("downloads");

    closeActivityPanel();

    expect(store.navPage).toBe("downloads");
    expect(store.activityPanelOpen).toBe(false);
    expect(store.activityPanelReturnPage).toBeNull();
  });

  test("primary navigation closes the activity panel", () => {
    setNavPage("library");
    openActivityPanel(store.navPage);

    setNavPage("search");

    expect(store.navPage).toBe("search");
    expect(store.activityPanelOpen).toBe(false);
    expect(store.activityPanelReturnPage).toBeNull();
  });

  test("opening settings clears transient detail state and returns to the last page", () => {
    setNavPage("library");
    store.activeManga = { id: 42, title: "Test", thumbnailUrl: "" } as never;
    store.activeSource = { id: "source-1" } as never;
    openActivityPanel(store.navPage);

    setSettingsOpen(true);

    expect(store.navPage).toBe("settings");
    expect(store.settingsOpen).toBe(true);
    expect(store.activeManga).toBeNull();
    expect(store.activeSource).toBeNull();
    expect(store.activityPanelOpen).toBe(false);
    expect(store.activityPanelReturnPage).toBeNull();

    setSettingsOpen(false);

    expect(store.navPage).toBe("library");
    expect(store.settingsOpen).toBe(false);
  });

  test("navigation clears lingering search-engaged body classes", () => {
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const bodyClasses = new Set<string>();
    const classList = {
      add: (...tokens: string[]) => { tokens.forEach((token) => bodyClasses.add(token)); },
      remove: (...tokens: string[]) => { tokens.forEach((token) => bodyClasses.delete(token)); },
      contains: (token: string) => bodyClasses.has(token),
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        body: { classList },
        querySelectorAll: () => [],
      },
    });

    classList.add(
      "epigraph-settings-search-engaged",
      "epigraph-home-search-engaged",
      "epigraph-library-search-engaged",
      "epigraph-browse-search-engaged",
      "epigraph-downloads-search-engaged",
      "epigraph-search-engaged",
    );
    store.openSearchPalette("home", "stale query");

    setNavPage("downloads");
    expect(classList.contains("epigraph-settings-search-engaged")).toBe(false);
    expect(classList.contains("epigraph-home-search-engaged")).toBe(false);
    expect(classList.contains("epigraph-library-search-engaged")).toBe(false);
    expect(classList.contains("epigraph-browse-search-engaged")).toBe(false);
    expect(classList.contains("epigraph-downloads-search-engaged")).toBe(false);
    expect(classList.contains("epigraph-search-engaged")).toBe(false);
    expect(store.searchOpen).toBe(false);
    expect(store.searchQuery).toBe("");
    expect(store.searchRestoreFocusOnClose).toBe(false);

    document.body.classList.add("epigraph-browse-search-engaged");
    openHomeDashboard();
    expect(document.body.classList.contains("epigraph-browse-search-engaged")).toBe(false);

    document.body.classList.add("epigraph-home-search-engaged");
    setNavPage("library");
    expect(document.body.classList.contains("epigraph-home-search-engaged")).toBe(false);

    document.body.classList.add("epigraph-library-search-engaged");
    setNavPage("search");
    expect(document.body.classList.contains("epigraph-library-search-engaged")).toBe(false);

    document.body.classList.add("epigraph-browse-search-engaged");
    classList.remove("epigraph-browse-search-engaged");
    expect(classList.contains("epigraph-browse-search-engaged")).toBe(false);

    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else Reflect.deleteProperty(globalThis, "document");
  });

  test("profile scoped settings follow the selected local profile", () => {
    const previousSettings = store.settings;
    const previousRuntimeProfileId = store.runtimeResolvedLocalProfileId;

    try {
      store.runtimeResolvedLocalProfileId = "main";
      store.settings = {
        ...previousSettings,
        defaultLocalProfileId: "main",
        customLocalProfiles: [
          { id: "profile-a", label: "Profile A", port: 4777 },
        ],
        profileScopedSettings: {},
        serverUrl: "http://127.0.0.1:4567",
        serverAuthEnabled: true,
      };

      updateSettings({
        appLanguage: "pt-BR",
        libraryViewMode: "grid",
        libraryShowProgress: true,
        mangaLinks: { 1: [2], 2: [1] },
        novelLinks: { old: ["related"], related: ["old"] },
      });
      updateSettings({
        defaultLocalProfileId: "profile-a",
        serverUrl: "http://127.0.0.1:4777",
      });
      store.runtimeResolvedLocalProfileId = "profile-a";
      updateSettings({
        appLanguage: "ja",
        libraryViewMode: "compact_grid",
        libraryShowProgress: false,
      });

      expect(store.settings.profileScopedSettings.main?.appLanguage).toBe("pt-BR");
      expect(store.settings.profileScopedSettings.main?.libraryViewMode).toBe("grid");
      expect(store.settings.profileScopedSettings.main?.mangaLinks).toEqual({ 1: [2], 2: [1] });
      expect(store.settings.profileScopedSettings.main?.novelLinks).toEqual({ old: ["related"], related: ["old"] });
      expect(store.settings.profileScopedSettings["profile-a"]?.appLanguage).toBe("ja");
      expect(store.settings.profileScopedSettings["profile-a"]?.libraryViewMode).toBe("compact_grid");
      expect(store.settings.mangaLinks).toEqual({});
      expect(store.settings.novelLinks).toEqual({});
      expect(store.settings.serverAuthEnabled).toBe(true);

      updateSettings({
        defaultLocalProfileId: "main",
        serverUrl: "http://127.0.0.1:4567",
      });
      store.runtimeResolvedLocalProfileId = "main";

      expect(store.settings.defaultLocalProfileId).toBe("main");
      expect(store.settings.appLanguage).toBe("pt-BR");
      expect(store.settings.libraryViewMode).toBe("grid");
      expect(store.settings.libraryShowProgress).toBe(true);
      expect(store.settings.mangaLinks).toEqual({ 1: [2], 2: [1] });
      expect(store.settings.novelLinks).toEqual({ old: ["related"], related: ["old"] });
      expect(store.settings.serverAuthEnabled).toBe(true);
    } finally {
      store.settings = previousSettings;
      store.runtimeResolvedLocalProfileId = previousRuntimeProfileId;
    }
  });

  test("runtime profile overrides the saved default for scoped migration settings", () => {
    const previousSettings = store.settings;
    const previousRuntimeProfileId = store.runtimeResolvedLocalProfileId;

    try {
      store.settings = {
        ...previousSettings,
        defaultLocalProfileId: "main",
        customLocalProfiles: [
          { id: "profile-a", label: "Profile A", port: 4777 },
        ],
        mangaLinks: { 1: [2], 2: [1] },
        profileScopedSettings: {
          main: {
            ...previousSettings.profileScopedSettings.main,
            mangaLinks: { 1: [2], 2: [1] },
          },
          "profile-a": {
            ...previousSettings.profileScopedSettings["profile-a"],
            mangaLinks: { 7: [8], 8: [7] },
          },
        },
      };
      store.runtimeResolvedLocalProfileId = "profile-a";

      updateSettings({ mangaLinks: { 9: [10], 10: [9] } });

      expect(store.settings.profileScopedSettings.main?.mangaLinks)
        .toEqual({ 1: [2], 2: [1] });
      expect(store.settings.profileScopedSettings["profile-a"]?.mangaLinks)
        .toEqual({ 9: [10], 10: [9] });
    } finally {
      store.settings = previousSettings;
      store.runtimeResolvedLocalProfileId = previousRuntimeProfileId;
    }
  });

  test("has no front page while a comic, book or novel reader covers the shell", () => {
    setNavPage("library");
    expect(store.readerOpen).toBe(false);
    expect(store.frontPage).toBe("library");

    store.activeBookReaderId = "book-1";
    expect(store.readerOpen).toBe(true);
    expect(store.frontPage).toBeNull();
    expect(store.navPage).toBe("library");

    store.activeBookReaderId = null;
    store.activeChapter = { id: 1 } as NonNullable<typeof store.activeChapter>;
    expect(store.frontPage).toBeNull();

    store.activeChapter = null;
    store.activeNovelReader = {} as NonNullable<typeof store.activeNovelReader>;
    expect(store.frontPage).toBeNull();

    store.activeNovelReader = null;
    expect(store.frontPage).toBe("library");
  });
});
