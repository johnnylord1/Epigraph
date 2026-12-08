import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { LibraryToolbarVM } from "../../lib/library/contracts";
import { store } from "../../store/state.svelte";
import LibraryToolbar from "./LibraryToolbar.svelte";
import LibraryDisplayPopover from "./LibraryDisplayPopover.svelte";
import LibraryKindSwitch from "./LibraryKindSwitch.svelte";
import LibraryFeaturedHero from "./LibraryFeaturedHero.svelte";
import LibraryRecentsTimeline from "./LibraryRecentsTimeline.svelte";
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

    await fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: /Descending/i }));
    expect(onSortDirToggle).toHaveBeenCalled();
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

    expect(screen.getByRole("tab", { name: "Comics 142" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Books 59" }).getAttribute("aria-selected")).toBe("false");
    await fireEvent.click(screen.getByRole("tab", { name: "Books 59" }));
    expect(onSelect).toHaveBeenCalledWith("books");
  });

  test("keeps Continue reading, Details, and More as separate hero actions", async () => {
    const onResume = vi.fn();
    const onDetails = vi.fn();
    const onMore = vi.fn();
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
        onMore,
      },
    });

    await fireEvent.click(screen.getByRole("button", { name: /Continue reading/ }));
    await fireEvent.click(screen.getByRole("button", { name: "Details" }));
    await fireEvent.click(screen.getByRole("button", { name: "More for The Lantern Keeper" }));
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onDetails).toHaveBeenCalledTimes(1);
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  test("shows the four empty-library entry points and source rail", async () => {
    const actions = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    render(LibraryEmptyState, {
      props: {
        sources: [{ id: "100", name: "MangaDex", displayName: "MangaDex", lang: "en", iconUrl: "", isNsfw: false }],
        onBrowse: actions[0],
        onChooseFiles: actions[1],
        onRestore: actions[2],
        onPair: actions[3],
      },
    });

    const names = ["Open Browse", "Choose files", "Choose a backup", "Pair a phone"];
    for (const name of names) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByText("Popular on your sources")).toBeTruthy();
    expect(screen.getByText("MangaDex")).toBeTruthy();
    for (const [index, name] of names.entries()) {
      await fireEvent.click(screen.getByRole("button", { name }));
      expect(actions[index]).toHaveBeenCalledTimes(1);
    }
  });

  test("asks before removing a work and can close from Escape or the backdrop", async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(LibraryConfirmRemovalModal, {
      props: { title: "The Quiet Swordsman", onConfirm, onClose },
    });

    expect(screen.getByRole("dialog", { name: /Remove The Quiet Swordsman/ })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Remove from library" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.click(screen.getByRole("button", { name: "Close removal dialog" }));
    expect(onClose).toHaveBeenCalledTimes(2);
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

  test("groups recent works by day and opens the selected work", async () => {
    const onOpenToday = vi.fn();
    const onOpenYesterday = vi.fn();
    const now = new Date(2026, 11, 6, 12).getTime();
    render(LibraryRecentsTimeline, {
      props: {
        now,
        items: [
          { id: "yesterday", at: new Date(2026, 11, 5, 10).getTime(), title: "The Amber Archive", detail: "Chapter 18", coverSrc: null, onOpen: onOpenYesterday },
          { id: "today", at: new Date(2026, 11, 6, 9).getTime(), title: "A Quiet Orbit", detail: "Chapter 4", coverSrc: null, onOpen: onOpenToday },
        ],
      },
    });

    expect(screen.getByRole("group", { name: "Today" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Yesterday" })).toBeTruthy();
    const works = screen.getAllByRole("button").map((button) => button.textContent);
    expect(works[0]).toContain("A Quiet Orbit");
    expect(works[1]).toContain("The Amber Archive");

    await fireEvent.click(screen.getByRole("button", { name: /A Quiet Orbit/ }));
    expect(onOpenToday).toHaveBeenCalledTimes(1);
    expect(onOpenYesterday).not.toHaveBeenCalled();
  });

  test("renders no recent-reading region for an empty history", () => {
    const { container } = render(LibraryRecentsTimeline, { props: { items: [] } });
    expect(container.querySelector("section")).toBeNull();
  });
});
