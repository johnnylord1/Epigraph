import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { LibraryCardVM } from "../../lib/library/contracts";
import ContextMenu from "../shared/ContextMenu.svelte";
import LibraryCardGrid from "./LibraryCardGrid.svelte";
import VirtualLibraryCardGrid from "./VirtualLibraryCardGrid.svelte";
import {
  DEFAULT_LIBRARY_MOTION_ENVIRONMENT,
  setLibraryMotionEnvironment,
} from "../../lib/library/motionGate";
import { store } from "../../store/state.svelte";

describe("LibraryCardGrid", () => {
  afterEach(() => {
    cleanup();
    setLibraryMotionEnvironment(DEFAULT_LIBRARY_MOTION_ENVIRONMENT);
    vi.unstubAllGlobals();
  });

  test("uses the auto-fill layout when the automatic default grid is selected", () => {
    const previous = store.settings.libraryPreferredGridColumns;
    store.settings.libraryPreferredGridColumns = "auto";
    try {
      const { container } = render(LibraryCardGrid, {
        props: { items: [], viewMode: "grid", effectiveColumns: 6 },
      });

      expect(container.querySelector(".grid")?.classList.contains("grid-auto")).toBe(true);
    } finally {
      store.settings.libraryPreferredGridColumns = previous;
    }
  });

  test("drops the unread and downloaded numbers when Show counts is off, and keeps the status", async () => {
    const previous = store.settings.libraryShowCounts;
    const base: LibraryCardVM = {
      id: "comic:1", title: "Work", subtitle: "Author", coverSrc: null, coverFit: "cover", metaChips: [],
      badges: [{ kind: "unread", label: "3 new" }, { kind: "download", label: "5 local" }, { kind: "status", label: "Ongoing" }],
      progress: null, selectable: false, selected: false, disabled: false,
      sourceMetricBanner: { sourceName: "Source", flagLabel: "en", newCount: 3, downloadedCount: 5 } as LibraryCardVM["sourceMetricBanner"],
    };
    try {
      store.settings.libraryShowCounts = true;
      const shown = render(VirtualLibraryCardGrid, { props: { items: [base], viewMode: "grid", effectiveColumns: 1 } });
      expect(shown.container.querySelector(".card-counts")?.getAttribute("title")).toBe("3 unread · 5 downloaded");
      cleanup();

      store.settings.libraryShowCounts = false;
      const hidden = render(VirtualLibraryCardGrid, { props: { items: [base], viewMode: "grid", effectiveColumns: 1 } });
      expect(hidden.container.querySelector(".card-counts")).toBeNull();
      cleanup();

      const list = render(VirtualLibraryCardGrid, { props: { items: [base], viewMode: "list" } });
      expect(list.container.textContent).toContain("Ongoing");
      expect(list.container.textContent).not.toMatch(/3 new|5 local/);
    } finally {
      store.settings.libraryShowCounts = previous;
    }
  });

  test("runs a day rail above the rows where a recent's day starts and names it at the day's first card", async () => {
    const days = ["Today", "Today", "Today", "Yesterday", "Yesterday"];
    const items: LibraryCardVM[] = days.map((_, index) => ({
      id: `comic:${index}`,
      title: `Work ${index}`,
      subtitle: undefined,
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: [],
      progress: null,
      selectable: false,
      selected: false,
      disabled: false,
    }));
    const { container } = render(VirtualLibraryCardGrid, {
      props: { items, viewMode: "grid", effectiveColumns: 2, dayLabels: days },
    });

    expect(await screen.findByRole("button", { name: "Work 0" })).toBeTruthy();
    const railOf = (index: number) =>
      screen.getByRole("button", { name: `Work ${index}` }).closest(".grid-item")?.querySelector(".day-rail") ?? null;

    expect(railOf(0)?.textContent).toBe("Today");
    expect(railOf(1)?.textContent).toBe("");
    expect(railOf(1)?.classList.contains("is-end")).toBe(true);
    expect(railOf(2)?.classList.contains("is-end")).toBe(true);
    expect(railOf(3)?.textContent).toBe("Yesterday");
    // The last row starts no day, so it has no rail.
    expect(railOf(4)).toBeNull();
    expect(container.querySelectorAll(".day-rail b")).toHaveLength(2);
  });

  test("renders shared cards with stable identity and keyboard activation", async () => {
    const onOpen = vi.fn();
    const items: LibraryCardVM[] = [
      {
        id: "comic:1",
        title: "First Card",
        subtitle: undefined,
        coverSrc: null,
        coverFit: "cover",
        badges: [],
        metaChips: [],
        progress: null,
        selectable: true,
        selected: false,
        disabled: false,
      },
      {
        id: "book:2",
        title: "Second Card",
        subtitle: "Author",
        coverSrc: null,
        coverFit: "contain",
        badges: [{ kind: "subtype", label: "EPUB" }],
        metaChips: ["12 sections"],
        progress: { primaryLabel: "4 / 12 read", secondaryLabel: "33%", percent: 0.33 },
        selectable: false,
        selected: false,
        disabled: false,
      },
    ];

    render(LibraryCardGrid, {
      props: {
        items,
        onOpen,
      },
    });

    const first = screen.getByRole("button", { name: /First Card/i });
    const second = screen.getByRole("button", { name: /Second Card/i });

    expect(first.getAttribute("data-card-id")).toBe("comic:1");
    expect(second.getAttribute("data-card-id")).toBe("book:2");

    await fireEvent.click(first);
    expect(onOpen).toHaveBeenCalledWith("comic:1", expect.any(MouseEvent));

    onOpen.mockClear();
    await fireEvent.keyDown(second, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith("book:2", expect.any(KeyboardEvent));

    onOpen.mockClear();
    await fireEvent.keyDown(second, { key: " " });
    expect(onOpen).toHaveBeenCalledWith("book:2", expect.any(KeyboardEvent));
  });

  test("renders the title and chapter counts on one row, then author and source without status", () => {
    const item: LibraryCardVM = {
      id: "comic:metadata",
      title: "The Lantern Keeper",
      subtitle: "Mira Sol",
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: ["Ongoing"],
      progress: null,
      selectable: false,
      selected: false,
      disabled: false,
      sourceMetricBanner: {
        flagLabel: "en",
        downloadedCount: 2,
        newCount: 5,
        sourceName: "MangaDex",
      },
    };

    const { container } = render(LibraryCardGrid, { props: { items: [item], viewMode: "grid" } });
    const titleRow = container.querySelector(".card-title-row");
    const counts = container.querySelector(".card-counts");
    const metadata = container.querySelector(".n-library-card__meta");

    expect(titleRow?.querySelector(".title")?.textContent).toBe("The Lantern Keeper");
    expect(titleRow?.contains(counts)).toBe(true);
    expect(Array.from(counts?.children ?? []).map((child) => child.textContent)).toEqual(["5", "2"]);
    expect(counts?.getAttribute("title")).toBe("5 unread · 2 downloaded");
    expect(metadata?.textContent?.replace(/\s+/g, " ").trim()).toBe("Mira Sol · MangaDex");
    expect(metadata?.textContent).not.toContain("Ongoing");
  });

  test("portals a context menu to the document body and removes it on teardown", async () => {
    const onClose = vi.fn();
    const onOpen = vi.fn();
    const view = render(ContextMenu, {
      props: {
        x: 24,
        y: 24,
        items: [{ label: "Open", onClick: onOpen }],
        onClose,
      },
    });

    const menu = document.body.querySelector(".menu");
    expect(menu).toBeTruthy();
    expect(view.container.contains(menu)).toBe(false);
    await fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(document.body.querySelector(".menu")).toBeNull();
  });

  test("exposes a separate bare resume action without changing card activation", async () => {
    const onOpen = vi.fn();
    const onResume = vi.fn();
    const { rerender } = render(LibraryCardGrid, {
      props: {
        items: [{
          id: "comic:resume",
          title: "Resume Card",
          subtitle: "Source Name",
          coverSrc: null,
          coverFit: "cover",
          badges: [],
          metaChips: [],
          progress: null,
          selectable: true,
          selected: false,
          disabled: false,
        }],
        onOpen,
        onResume,
      },
    });

    const resume = screen.getByRole("button", { name: "Resume" });
    await fireEvent.click(resume);
    expect(onResume).toHaveBeenCalledWith("comic:resume");
    expect(onOpen).not.toHaveBeenCalled();

    // While selecting, the check takes that corner.
    await rerender({ showSelectableState: true });
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
  });

  test("applies explicit items-per-row density to the grid style", () => {
    const items: LibraryCardVM[] = [{
      id: "comic:1",
      title: "Density Card",
      subtitle: undefined,
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: [],
      progress: null,
      selectable: true,
      selected: false,
      disabled: false,
    }];

    const { container } = render(LibraryCardGrid, {
      props: {
        items,
        viewMode: "grid",
        effectiveColumns: 4,
      },
    });

    const grid = container.querySelector(".grid");
    expect(grid?.getAttribute("style")).toContain("--library-columns: 4");
    expect(grid?.getAttribute("style")).not.toContain("--library-card-max");
  });

  test("renders cover progress from each card progress percent", () => {
    const items: LibraryCardVM[] = [{
      id: "comic:progress",
      title: "Progress Card",
      subtitle: undefined,
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: [],
      progress: { primaryLabel: "3", secondaryLabel: "/ 10 chapters", percent: 0.3 },
      selectable: true,
      selected: false,
      disabled: false,
    }];

    const { container } = render(LibraryCardGrid, {
      props: {
        items,
        viewMode: "grid",
        showProgress: true,
      },
    });

    const fill = container.querySelector(".cover-progress-fill");
    expect(fill?.getAttribute("style")?.replace(/\s/g, "")).toContain("--cover-progress-width:30%");
  });

  test("keeps compact mode chapter counts as plain text without a source flag", () => {
    const items: LibraryCardVM[] = [{
      id: "comic:compact",
      title: "Compact Card",
      subtitle: "Source Name",
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: ["ONGOING"],
      progress: { primaryLabel: "3", secondaryLabel: "/ 10 chapters", percent: 0.3 },
      selectable: true,
      selected: false,
      disabled: false,
      sourceMetricBanner: {
        flagLabel: "en",
        downloadedCount: 2,
        newCount: 8,
        sourceName: "Example Source",
      },
    }];

    const { container } = render(LibraryCardGrid, {
      props: {
        items,
        viewMode: "compact_grid",
        showProgress: true,
      },
    });

    expect(screen.getByText("Compact Card")).toBeTruthy();
    expect(screen.queryByText("Source Name")).toBeNull();
    expect(container.querySelector(".cover-progress-track")).toBeNull();
    expect(container.querySelector(".source-metric-flag")).toBeNull();
    expect(container.querySelector(".card-counts")?.textContent).toContain("2");
    expect(container.querySelector(".card-counts")?.textContent).toContain("8");
    expect(container.querySelector(".card-counts__unread")?.classList.contains("has-flag")).toBe(false);
  });

  test("updates the virtual window from the external scroll container after remount-like scroll changes", async () => {
    const scroller = document.createElement("div");
    let scrollTop = 0;
    Object.defineProperty(scroller, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(scroller, "scrollTop", {
      get: () => scrollTop,
      set: (value) => {
        scrollTop = Number(value);
      },
      configurable: true,
    });
    document.body.appendChild(scroller);

    const items: LibraryCardVM[] = Array.from({ length: 240 }, (_, index) => ({
      id: `book:${index}`,
      title: `Book ${index}`,
      subtitle: undefined,
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: [],
      progress: null,
      selectable: false,
      selected: false,
      disabled: false,
    }));

    try {
      render(VirtualLibraryCardGrid, {
        props: {
          items,
          scrollElement: scroller,
          viewMode: "grid",
          effectiveColumns: 4,
          virtualizeAfter: 20,
        },
      });

      expect(await screen.findByRole("button", { name: "Book 0" })).toBeTruthy();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      scroller.scrollTop = 5_520;
      await fireEvent.scroll(scroller);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Book 0" })).toBeNull();
        const renderedIndexes = screen.getAllByRole("button")
          .map((button) => Number(button.getAttribute("aria-label")?.replace("Book ", "")))
          .filter(Number.isFinite);
        expect(Math.min(...renderedIndexes)).toBeGreaterThan(0);
      });
    } finally {
      scroller.remove();
    }
  });

  test("keeps an inactive virtual grid quiet without removing its cards", async () => {
    const scroller = document.createElement("div");
    Object.defineProperty(scroller, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(scroller, "scrollTop", { value: 0, writable: true, configurable: true });
    document.body.appendChild(scroller);
    const onVisibleRangeChange = vi.fn();
    const item: LibraryCardVM = {
      id: "comic:quiet",
      title: "Quiet Card",
      subtitle: undefined,
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: [],
      progress: { primaryLabel: "1 / 2", secondaryLabel: "50%", percent: 0.5 },
      selectable: false,
      selected: false,
      disabled: false,
    };

    try {
      const view = render(VirtualLibraryCardGrid, {
        props: {
          items: [item],
          scrollElement: scroller,
          active: false,
          onVisibleRangeChange,
          virtualizeAfter: 20,
        },
      });

      expect(await screen.findByRole("button", { name: "Quiet Card" })).toBeTruthy();
      const retainedCard = screen.getByRole("button", { name: "Quiet Card" });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(onVisibleRangeChange).not.toHaveBeenCalled();
      expect(retainedCard.classList.contains("library-motion-running")).toBe(false);

      await view.rerender({
        items: [item],
        scrollElement: scroller,
        active: true,
        onVisibleRangeChange,
        virtualizeAfter: 20,
      });
      await waitFor(() => expect(onVisibleRangeChange).toHaveBeenCalled());
      expect(screen.getByRole("button", { name: "Quiet Card" })).toBe(retainedCard);
    } finally {
      scroller.remove();
    }
  });

  test("keeps a visible card after switching Comics to Books and back", async () => {
    const scroller = document.createElement("div");
    Object.defineProperty(scroller, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(scroller, "scrollTop", { value: 0, writable: true, configurable: true });
    document.body.appendChild(scroller);
    const comic: LibraryCardVM = {
      id: "comic:switch",
      title: "Comics stay visible",
      subtitle: undefined,
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: [],
      progress: null,
      selectable: false,
      selected: false,
      disabled: false,
    };
    const book: LibraryCardVM = {
      ...comic,
      id: "book:switch",
      title: "Books stay visible",
    };

    try {
      const view = render(VirtualLibraryCardGrid, {
        props: { items: [comic], scrollElement: scroller, active: true, virtualizeAfter: 20 },
      });
      expect(await screen.findByRole("button", { name: "Comics stay visible" })).toBeTruthy();

      await view.rerender({ items: [book], scrollElement: scroller, active: true, virtualizeAfter: 20 });
      expect(await screen.findByRole("button", { name: "Books stay visible" })).toBeTruthy();

      await view.rerender({ items: [comic], scrollElement: scroller, active: true, virtualizeAfter: 20 });
      expect(await screen.findByRole("button", { name: "Comics stay visible" })).toBeTruthy();
      expect(document.querySelectorAll(".n-library-card")).toHaveLength(1);
    } finally {
      scroller.remove();
    }
  });

  test("opens liquid motion only after the card intersects the real scroll viewport", async () => {
    class MockIntersectionObserver {
      static instances: MockIntersectionObserver[] = [];
      private target: Element | null = null;

      constructor(private readonly callback: IntersectionObserverCallback) {
        MockIntersectionObserver.instances.push(this);
      }

      observe(target: Element) { this.target = target; }
      unobserve() { this.target = null; }
      disconnect() { this.target = null; }
      trigger(visible: boolean) {
        if (!this.target) return;
        this.callback([{
          target: this.target,
          isIntersecting: visible,
          intersectionRatio: visible ? 1 : 0,
        } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
    }

    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    setLibraryMotionEnvironment({
      libraryVisible: true,
      windowFocused: true,
      shellIdle: false,
      motionEnabled: true,
    });

    const scroller = document.createElement("div");
    Object.defineProperty(scroller, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(scroller, "scrollTop", { value: 0, writable: true, configurable: true });
    document.body.appendChild(scroller);
    const item: LibraryCardVM = {
      id: "comic:visible",
      title: "Visible Card",
      subtitle: undefined,
      coverSrc: null,
      coverFit: "cover",
      badges: [],
      metaChips: [],
      progress: { primaryLabel: "1 / 2", secondaryLabel: "50%", percent: 0.5 },
      selectable: false,
      selected: false,
      disabled: false,
    };

    try {
      render(VirtualLibraryCardGrid, {
        props: {
          items: [item],
          scrollElement: scroller,
          active: true,
          virtualizeAfter: 20,
        },
      });

      const card = await screen.findByRole("button", { name: "Visible Card" });
      Object.defineProperty(scroller, "getBoundingClientRect", {
        value: () => ({
          top: 0,
          right: 600,
          bottom: 600,
          left: 0,
          width: 600,
          height: 600,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
        configurable: true,
      });
      Object.defineProperty(card, "getBoundingClientRect", {
        value: () => ({
          top: 20,
          right: 180,
          bottom: 260,
          left: 20,
          width: 160,
          height: 240,
          x: 20,
          y: 20,
          toJSON: () => ({}),
        }),
        configurable: true,
      });
      expect(card.classList.contains("library-motion-running")).toBe(false);
      MockIntersectionObserver.instances[0]?.trigger(true);
      await waitFor(() => expect(card.classList.contains("library-motion-running")).toBe(true));
      MockIntersectionObserver.instances[0]?.trigger(false);
      await waitFor(() => expect(card.classList.contains("library-motion-running")).toBe(false));
    } finally {
      scroller.remove();
    }
  });
});
