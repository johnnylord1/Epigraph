import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { LibraryToolbarVM } from "../../lib/library/contracts";
import { createFirstRunDiscoveryWorkflow } from "../../lib/setup/firstRunDiscoveryWorkflow";
import { store } from "../../store/state.svelte";
import LibraryToolbar from "./LibraryToolbar.svelte";
import LibraryDisplayPopover from "./LibraryDisplayPopover.svelte";
import LibraryKindSwitch from "./LibraryKindSwitch.svelte";
import LibraryFeaturedHero from "./LibraryFeaturedHero.svelte";
import LibraryEmptyState from "./LibraryEmptyState.svelte";
import LibraryConfirmRemovalModal from "./LibraryConfirmRemovalModal.svelte";

describe("LibraryToolbar", () => {
  afterEach(() => {
    store.closeSearchPalette(false);
    cleanup();
  });

  test("renders search, sort, and filter controls from VM and callback props", async () => {
    const toolbar: LibraryToolbarVM = {
      searchValue: "",
      searchPlaceholder: "Search books",
      sortMode: "recentlyAdded",
      sortDir: "desc",
      sortOptions: [
        { id: "recentlyAdded", label: "Recently added" },
        { id: "az", label: "A-Z" },
      ],
      filterValue: "ALL",
      filterOptions: [
        { id: "ALL", label: "All books" },
        { id: "FINISHED", label: "Finished" },
      ],
    };

    const onSearchChange = vi.fn();
    const onSortModeChange = vi.fn();
    const onSortDirToggle = vi.fn();
    const onFilterChange = vi.fn();

    render(LibraryToolbar, {
      props: {
        toolbar,
        displaySettings: {
          viewMode: "grid",
          preferredColumns: "auto",
          showProgress: true,
          showOutline: true,
        },
        sortDefaultMode: "recentlyAdded",
        sortDefaultDir: "desc",
        filterDefaultValue: "ALL",
        onSearchChange,
        onSortModeChange,
        onSortDirToggle,
        onFilterChange,
      },
    });

    await fireEvent.input(screen.getByPlaceholderText("Search books"), {
      currentTarget: { value: "chrysalis" },
      target: { value: "chrysalis" },
    });
    expect(onSearchChange).toHaveBeenCalledWith("chrysalis");

    await fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: /A-Z/i }));
    expect(onSortModeChange).toHaveBeenCalledWith("az");

    await fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: /Finished/i }));
    expect(onFilterChange).toHaveBeenCalledWith("FINISHED");

    // The Order track follows the sort: for "Recently added" the other way round reads "Oldest first".
    await fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    await fireEvent.click(screen.getByRole("tab", { name: "Oldest first" }));
    expect(onSortDirToggle).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["Sort", "menuitem", "Recently read"],
    ["Filter", "menuitem", "All"],
    ["Display", "slider", "Items per row"],
  ] as const)("Escape returns focus from a %s control to its opener, but never steals outside focus", async (name, role, label) => {
    render(LibraryToolbar, {
      props: {
        toolbar: {
          searchValue: "", searchPlaceholder: "Search comics",
          sortMode: "lastRead", sortDir: "desc", sortOptions: [{ id: "lastRead", label: "Recently read" }],
          filterValue: "ALL", filterOptions: [{ id: "ALL", label: "All" }],
        },
        sortDefaultMode: "lastRead", sortDefaultDir: "desc", filterDefaultValue: "ALL",
        displaySettings: { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: false },
      },
    });
    const opener = screen.getByRole("button", { name });
    const outside = screen.getByRole("button", { name: name === "Sort" ? "Filter" : "Sort" });
    const open = async () => {
      opener.focus();
      await fireEvent.click(opener);
      expect(opener.getAttribute("aria-expanded")).toBe("true");
    };

    await open();
    const control = screen.getByRole(role, { name: label });
    control.focus();
    expect(document.activeElement).toBe(control);
    await fireEvent.keyDown(control, { key: "Escape" });
    expect(opener.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(opener);

    await open();
    outside.focus(); // Non-modal: Tab may already have taken the user past the panel.
    await fireEvent.keyDown(outside, { key: "Escape" });
    expect(opener.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(outside);
  });

  test("shows the import button only when an import action is given", async () => {
    const props = {
      displaySettings: {
        viewMode: "grid" as const,
        preferredColumns: "auto" as const,
        showProgress: true,
        showOutline: true,
      },
      toolbar: {
        searchValue: "",
        searchPlaceholder: "Search books",
        sortMode: "recentlyAdded",
        sortDir: "desc" as const,
        sortOptions: [],
        filterValue: "ALL",
        filterOptions: [],
      },
      sortDefaultMode: "recentlyAdded",
      sortDefaultDir: "desc" as const,
      filterDefaultValue: "ALL",
    };
    const first = render(LibraryToolbar, { props });
    expect(screen.queryByRole("button", { name: "Import books" })).toBeNull();
    first.unmount();

    const onImport = vi.fn();
    render(LibraryToolbar, { props: { ...props, onImport, importLabel: "Import books" } });
    await fireEvent.click(screen.getByRole("button", { name: "Import books" }));
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  test("opens Display on click and keeps the density slider working in list mode", async () => {
    const onPreferredColumnsChange = vi.fn();
    render(LibraryToolbar, {
      props: {
        displaySettings: { viewMode: "list", preferredColumns: "auto", showProgress: true, showOutline: true },
        toolbar: {
          searchValue: "",
          searchPlaceholder: "Search comics",
          sortMode: "az",
          sortDir: "asc",
          sortOptions: [],
          filterValue: "ALL",
          filterOptions: [],
        },
        sortDefaultMode: "az",
        sortDefaultDir: "asc",
        filterDefaultValue: "ALL",
        onPreferredColumnsChange,
      },
    });

    const display = screen.getByRole("button", { name: "Display" });
    await fireEvent.click(display);
    expect(display.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector(".display-panel")).toBeTruthy();
    const slider = screen.getByRole("slider", { name: "Items per screen" }) as HTMLInputElement;
    expect(slider.disabled).toBe(false);
    await fireEvent.input(slider, { target: { value: "1" } });
    expect(onPreferredColumnsChange).toHaveBeenCalledWith(4);
  });

  test("uses accessible text tabs for layout and keeps the display switches working", async () => {
    const onViewModeChange = vi.fn();
    const onShowProgressChange = vi.fn();
    render(LibraryDisplayPopover, {
      props: {
        settings: { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: false },
        panel: "all",
        onViewModeChange,
        onShowProgressChange,
      },
    });

    const gridTab = screen.getByRole("tab", { name: "Grid" });
    expect(gridTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Compact" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "List" })).toBeTruthy();
    expect(document.querySelector(".n-popover-note")).toBeNull();

    await fireEvent.click(screen.getByRole("tab", { name: "Compact" }));
    await waitFor(() => expect(onViewModeChange).toHaveBeenCalledWith("compact_grid"));
    const progressSwitch = screen.getByRole("switch", { name: /progress/i });
    await fireEvent.click(progressSwitch);
    expect(onShowProgressChange).toHaveBeenCalledWith(false);
  });

  test("shows Comics and Books counts on the type switch and selects a section", async () => {
    const onSelect = vi.fn();
    render(LibraryKindSwitch, {
      props: { active: "comics", comicsCount: 142, booksCount: 59, onSelect },
    });

    expect(screen.getByRole("tab", { name: "142 comics" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "59 books" }).getAttribute("aria-selected")).toBe("false");
    await fireEvent.click(screen.getByRole("tab", { name: "59 books" }));
    expect(onSelect).toHaveBeenCalledWith("books");
  });

  test("offers a single start action when the featured work has no reading history", async () => {
    const onResume = vi.fn();
    render(LibraryFeaturedHero, {
      props: {
        title: "New book",
        author: "",
        coverSrc: null,
        eyebrow: "In your library",
        detail: "",
        started: false,
        alsoReading: [],
        onResume,
        onDetails: vi.fn(),
      },
    });
    expect(screen.queryByText("Continue reading")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Start reading" }));
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  test("opens the details from the cover, and keeps the work's other actions in More", async () => {
    const onResume = vi.fn();
    const onDetails = vi.fn();
    const onShare = vi.fn();
    render(LibraryFeaturedHero, {
      props: {
        title: "The Lantern Keeper",
        author: "Mira Sol",
        coverSrc: null,
        eyebrow: "Where you stopped · Chapter 88 of 140",
        detail: "Chapter 88 · Night Ledger",
        alsoReading: [],
        onResume,
        onDetails,
        moreItems: [{ label: "Share", onClick: onShare }],
      },
    });

    await fireEvent.click(screen.getByRole("button", { name: /Continue reading/ }));
    await fireEvent.click(screen.getByRole("button", { name: "Open details: The Lantern Keeper" }));
    expect(screen.queryByRole("button", { name: "Details" })).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "More for The Lantern Keeper" }));
    expect(screen.queryByRole("menuitem", { name: "Open details" })).toBeNull();
    await fireEvent.click(screen.getByRole("menuitem", { name: "Share" }));
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onDetails).toHaveBeenCalledTimes(1);
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  test("drops More when the work has no other actions", () => {
    render(LibraryFeaturedHero, {
      props: {
        title: "Salt and Static",
        author: "",
        coverSrc: null,
        eyebrow: "Where you stopped",
        detail: "Chapter 1",
        alsoReading: [],
        onResume: vi.fn(),
        onDetails: vi.fn(),
      },
    });

    expect(screen.getByRole("button", { name: "Open details: Salt and Static" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More for Salt and Static" })).toBeNull();
  });

  test("shows how many works the filters leave, with Reset and Downloaded only in the panel", async () => {
    const onFilterReset = vi.fn();
    const onDownloadedOnlyChange = vi.fn();
    render(LibraryToolbar, {
      props: {
        toolbar: {
          searchValue: "",
          searchPlaceholder: "Search books",
          sortMode: "az",
          sortDir: "asc",
          sortOptions: [],
          filterValue: "READING",
          filterOptions: [{ id: "ALL", label: "All", count: 12 }, { id: "READING", label: "Reading", count: 3 }],
        },
        displaySettings: { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: true },
        sortDefaultMode: "az",
        sortDefaultDir: "asc",
        filterDefaultValue: "ALL",
        filterActive: true,
        filterShownCount: 3,
        onFilterReset,
        onDownloadedOnlyChange,
      },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.getByText("3 shown")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /All/ }).textContent).toContain("12");
    await fireEvent.click(screen.getByRole("switch"));
    expect(onDownloadedOnlyChange).toHaveBeenCalledWith(true);
    await fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onFilterReset).toHaveBeenCalledTimes(1);
  });

  test("lists comic sources above the status and filters by new chapters", async () => {
    const onSourceChange = vi.fn();
    const onNewChaptersOnlyChange = vi.fn();
    render(LibraryToolbar, {
      props: {
        toolbar: {
          searchValue: "",
          searchPlaceholder: "Search comics",
          sortMode: "az",
          sortDir: "asc",
          sortOptions: [],
          filterValue: "ALL",
          filterOptions: [{ id: "ALL", label: "All", count: 5 }, { id: "ONGOING", label: "Ongoing", count: 2 }],
        },
        displaySettings: { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: true },
        sortDefaultMode: "az",
        sortDefaultDir: "asc",
        filterDefaultValue: "ALL",
        sourceOptions: [{ id: "7", name: "MangaDex", count: 3 }, { id: "0", name: "Local", count: 2 }],
        sourceValue: "7",
        onSourceChange,
        onDownloadedOnlyChange: vi.fn(),
        onNewChaptersOnlyChange,
      },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.getByText("Source")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /All sources/ }).textContent).toContain("5");
    expect(screen.getByRole("menuitem", { name: /MangaDex/ }).classList.contains("is-active")).toBe(true);
    expect(screen.getByText("Status")).toBeTruthy();
    await fireEvent.click(screen.getByRole("menuitem", { name: /Local/ }));
    expect(onSourceChange).toHaveBeenCalledWith("0");
    await fireEvent.click(screen.getByRole("menuitem", { name: /All sources/ }));
    expect(onSourceChange).toHaveBeenCalledWith(null);
    await fireEvent.click(screen.getByRole("switch", { name: "Has new chapters" }));
    expect(onNewChaptersOnlyChange).toHaveBeenCalledWith(true);
  });

  test("shows the four empty-library entry points and adds a popular work", async () => {
    const actions = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const workflow = createFirstRunDiscoveryWorkflow({
      loadMangaSources: async () => [{ id: "100", name: "MangaDex", lang: "en" }],
      loadNovelSources: async () => [],
      findManga: async () => [{ id: 1, title: "Ember Protocol", coverUrl: null, inLibrary: false }],
      findNovels: async () => [],
      addManga: async () => {},
      addNovel: async () => {},
    });
    render(LibraryEmptyState, {
      props: {
        sources: [{ id: "100", name: "MangaDex", displayName: "MangaDex", lang: "en", iconUrl: "", isNsfw: false }],
        onBrowse: actions[0],
        onChooseFiles: actions[1],
        onRestore: actions[2],
        onPair: actions[3],
        workflow,
      },
    });

    const names = ["Open Browse", "Choose files", "Choose a backup", "Pair a phone"];
    for (const name of names) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByText("Popular on your sources")).toBeTruthy();
    expect(await screen.findByText("Ember Protocol")).toBeTruthy();
    expect(screen.getByText("MangaDex")).toBeTruthy();
    for (const [index, name] of names.entries()) {
      await fireEvent.click(screen.getByRole("button", { name }));
      expect(actions[index]).toHaveBeenCalledTimes(1);
    }
    await fireEvent.click(screen.getByRole("button", { name: "Add Ember Protocol" }));
    expect(await screen.findByText("In library")).toBeTruthy();
  });

  test("asks before removing a work and can close from Escape or the backdrop", async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(LibraryConfirmRemovalModal, {
      props: { works: [{ title: "The Quiet Swordsman" }], onConfirm, onClose },
    });

    expect(screen.getByRole("dialog", { name: /Remove The Quiet Swordsman/ })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onConfirm.mock.calls).toEqual([[{ deleteDownloads: false }]]);
    expect(onClose).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.click(screen.getByRole("button", { name: "Close removal dialog" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test("names the works of a bulk removal and keeps the downloads when asked to", async () => {
    const onConfirm = vi.fn();
    render(LibraryConfirmRemovalModal, {
      props: {
        works: ["Vinland Saga", "Berserk", "Vagabond", "Pluto", "Monster"].map((title) => ({ title })),
        downloadedChapters: 12,
        onConfirm,
        onClose: vi.fn(),
      },
    });

    expect(screen.getByRole("dialog", { name: /5/ })).toBeTruthy();
    expect(screen.getByText(/Vinland Saga, Berserk, Vagabond, and 2 more/)).toBeTruthy();
    await fireEvent.click(screen.getByRole("checkbox", { name: /12/ }));
    await fireEvent.keyDown(window, { key: "Enter" });
    expect(onConfirm.mock.calls).toEqual([[{ deleteDownloads: false }]]);
  });

  test("shows refresh and Add files as named actions and exposes stop while checking", async () => {
    const onRefresh = vi.fn();
    const onStopRefresh = vi.fn();
    const onImport = vi.fn();
    const toolbar: LibraryToolbarVM = {
      searchValue: "",
      searchPlaceholder: "Search comics",
      sortMode: "recentlyRead",
      sortDir: "desc",
      sortOptions: [{ id: "recentlyRead", label: "Recently read" }],
      filterValue: "ALL",
      filterOptions: [{ id: "ALL", label: "All" }],
    };
    const first = render(LibraryToolbar, {
      props: {
        toolbar,
        displaySettings: { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: true },
        sortDefaultMode: "recentlyRead",
        sortDefaultDir: "desc",
        filterDefaultValue: "ALL",
        onRefresh,
        onImport,
        importLabel: "Add files",
      },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Refresh library" }));
    await fireEvent.click(screen.getByRole("button", { name: "Add files" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onImport).toHaveBeenCalledTimes(1);
    first.unmount();

    render(LibraryToolbar, {
      props: {
        toolbar,
        displaySettings: { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: true },
        sortDefaultMode: "recentlyRead",
        sortDefaultDir: "desc",
        filterDefaultValue: "ALL",
        refreshPending: true,
        refreshLabel: "Checking 96 of 142",
        refreshPhase: "checking",
        onRefresh,
        onStopRefresh,
      },
    });
    expect(screen.getByRole("button", { name: "Checking 96 of 142" }).getAttribute("aria-busy")).toBe("true");
    await fireEvent.click(screen.getByRole("button", { name: "Stop refresh" }));
    expect(onStopRefresh).toHaveBeenCalledTimes(1);
  });

  test("marks Filter active without wrapping it in a filled control", () => {
    const toolbar: LibraryToolbarVM = {
      searchValue: "",
      searchPlaceholder: "Search comics",
      sortMode: "recentlyRead",
      sortDir: "desc",
      sortOptions: [],
      filterValue: "UNREAD",
      filterOptions: [],
    };
    render(LibraryToolbar, {
      props: {
        toolbar,
        displaySettings: { viewMode: "grid", preferredColumns: "auto", showProgress: true, showOutline: true },
        sortDefaultMode: "recentlyRead",
        sortDefaultDir: "desc",
        filterDefaultValue: "ALL",
        filterActive: true,
      },
    });
    expect(screen.getByRole("button", { name: "Filter" }).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".filter-dot")).toBeTruthy();
  });
});
