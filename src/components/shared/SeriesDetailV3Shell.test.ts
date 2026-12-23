import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    startDragging: vi.fn(async () => undefined),
  }),
}));

vi.mock("../../lib/serverLifecycle", () => ({
  SERVER_READY_EVENT: "epigraph:server-ready",
}));

import SeriesDetailV3Shell from "./SeriesDetailV3Shell.svelte";

describe("SeriesDetailV3Shell", () => {
  afterEach(() => cleanup());

  test("does not add a second title bar inside the full-screen detail surface", () => {
    render(SeriesDetailV3Shell, {
      props: { mediaKind: "manga", title: "Dangerous Dungeon Escape", coverUrl: null, fallbackLabel: "Manga" },
    });

    expect(document.querySelector(".series-v3-root .n-topbar")).toBeNull();
  });

  test("shows synopsis in an About region without adding summary metrics there", () => {
    render(SeriesDetailV3Shell, {
      props: {
        mediaKind: "manga",
        title: "Dangerous Dungeon Escape",
        coverUrl: null,
        fallbackLabel: "Manga",
        description: "A keeper follows a light into a city the map forgot.",
        metrics: [{ label: "Chapters", value: "42" }],
      },
    });

    const about = screen.getByRole("region", { name: "About" });
    expect(within(about).getByText("A keeper follows a light into a city the map forgot.")).toBeTruthy();
    expect(within(about).queryByText("42")).toBeNull();
    expect(screen.queryByRole("button", { name: /series details/i })).toBeNull();
  });

  test("gives the synopsis its own About area and places progress with the chapter list", () => {
    const { container } = render(SeriesDetailV3Shell, {
      props: {
        mediaKind: "manga",
        title: "Dangerous Dungeon Escape",
        coverUrl: null,
        fallbackLabel: "Manga",
        description: "A keeper follows a light into a city the map forgot.",
        metrics: [
          { label: "Chapters", value: "140" },
          { label: "Unread", value: "53" },
          { label: "Downloaded", value: "12" },
        ],
        progressLabel: "47 read of 140 chapters",
        progressPercent: 34,
      },
    });

    const work = container.querySelector(".focus-work");
    const about = container.querySelector(".focus-about");
    const chapterSummary = container.querySelector(".focus-chapter-summary");
    const progress = container.querySelector(".focus-progress");

    // About is its own grid area: under the work on narrow windows, a third column on wide ones.
    expect(work).toBeTruthy();
    expect(about?.closest(".focus-work")).toBeNull();
    expect(about?.closest(".focus-chapters")).toBeNull();
    expect(about?.parentElement?.classList.contains("detail-focus-grid")).toBe(true);
    expect(chapterSummary?.textContent).toContain("140");
    expect(chapterSummary?.textContent).toContain("53");
    expect(chapterSummary?.textContent).toContain("12");
    expect(progress?.closest(".focus-chapters")).toBeTruthy();
  });

  test("offers an expandable synopsis when the description is long", async () => {
    const description = "A keeper follows a light into a city the map forgot. ".repeat(8);
    render(SeriesDetailV3Shell, {
      props: {
        mediaKind: "manga",
        title: "Dangerous Dungeon Escape",
        coverUrl: null,
        fallbackLabel: "Manga",
        description,
      },
    });

    const more = screen.getByRole("button", { name: "Show more" });
    await fireEvent.click(more);

    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
  });

  test("retries a failed cover when Suwayomi reports ready", async () => {
    render(SeriesDetailV3Shell, {
      props: {
        mediaKind: "manga",
        title: "Dangerous Dungeon Escape",
        coverUrl: "http://127.0.0.1:4567/api/v1/manga/1/thumbnail",
        fallbackLabel: "Manga",
      },
    });

    const cover = screen.getByAltText("Dangerous Dungeon Escape");
    await fireEvent.error(cover);

    await waitFor(() => {
      expect(screen.queryByAltText("Dangerous Dungeon Escape")).toBeNull();
      expect(screen.getByText("Manga")).toBeTruthy();
    });

    window.dispatchEvent(new CustomEvent("epigraph:server-ready"));

    await waitFor(() => {
      expect(screen.getByAltText("Dangerous Dungeon Escape")).toBeTruthy();
    });
  });

  test("clears failed cover state when the cover URL changes", async () => {
    const view = render(SeriesDetailV3Shell, {
      props: {
        mediaKind: "manga",
        title: "Dangerous Dungeon Escape",
        coverUrl: "http://127.0.0.1:4567/api/v1/manga/1/thumbnail?generation=1",
        fallbackLabel: "Manga",
      },
    });

    await fireEvent.error(screen.getByAltText("Dangerous Dungeon Escape"));
    await waitFor(() => {
      expect(screen.queryByAltText("Dangerous Dungeon Escape")).toBeNull();
    });

    await view.rerender({
      mediaKind: "manga",
      title: "Dangerous Dungeon Escape",
      coverUrl: "http://127.0.0.1:4567/api/v1/manga/1/thumbnail?generation=2",
      fallbackLabel: "Manga",
    });

    await waitFor(() => {
      expect(screen.getByAltText("Dangerous Dungeon Escape")).toBeTruthy();
    });
  });
});
