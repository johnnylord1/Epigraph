import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../store/state.svelte";
import {
  clearComicReaderTitlePreferences,
  getComicReaderTitlePreferences,
  isWideReaderWindow,
  normalizeComicReaderTitlePreferences,
  resolveComicReaderSettings,
  setComicReaderTitlePreferences,
  setComicTitleViewScope,
} from "./comicReaderSettings";

const resolve = (patch: Record<string, unknown> = {}, titleId?: string | number, windowSize?: { width: number; height: number }) =>
  resolveComicReaderSettings({
    ...DEFAULT_SETTINGS,
    comicReaderTitlePreferences: {},
    ...patch,
  } as any, titleId, windowSize);

describe("comic reader setting resolution", () => {
  it("reads click, turn and chapter options with the phone's defaults", () => {
    expect(resolve()).toMatchObject({
      animateTurns: false,
      clickZones: "sides",
      invertClicks: "off",
      stripClick: "off",
      panBeforeTurn: true,
      doubleClickZoom: true,
      swapPages: false,
      skipRead: false,
      skipDuplicates: true,
      pageMenu: true,
    });
    expect(resolve({ readerClickZones: "lshape", readerInvertClicks: "both", readerStripClick: "bogus" })).toMatchObject({
      clickZones: "lshape",
      invertClicks: "both",
      stripClick: "off",
    });
  });

  it("keeps the current centered opening when zoom start is unset, and resolves explicit positions", () => {
    expect(resolve().zoomStart).toBe("center");
    for (const value of ["auto", "left", "center", "right"] as const) {
      expect(resolve({ readerZoomStart: value }).zoomStart).toBe(value);
    }
  });

  it("enables wide-page zoom only when explicitly selected", () => {
    expect(resolve().zoomWidePages).toBe(false);
    expect(resolve({ readerZoomWidePages: true }).zoomWidePages).toBe(true);
    expect(resolve({ readerZoomWidePages: false }).zoomWidePages).toBe(false);
  });

  it("switches Single to Double only when enabled and the window is wider than tall", () => {
    expect(isWideReaderWindow(1280, 800)).toBe(true);
    expect(isWideReaderWindow(800, 1280)).toBe(false);
    expect(resolve({ pageStyle: "single" }, undefined, { width: 1280, height: 800 }).pageStyle).toBe("single");
    expect(resolve({ pageStyle: "single", readerDoubleInWideWindows: true }, undefined, { width: 1280, height: 800 }).pageStyle).toBe("double");
    expect(resolve({ pageStyle: "single", readerDoubleInWideWindows: true }, undefined, { width: 800, height: 1280 }).pageStyle).toBe("single");
    expect(resolve({ pageStyle: "fade", readerDoubleInWideWindows: true }, undefined, { width: 1280, height: 800 }).pageStyle).toBe("fade");
    expect(resolve({ pageStyle: "single", readerDoubleInWideWindows: false }, undefined, { width: 1280, height: 800 }).pageStyle).toBe("single");
  });

  it("leaves splitting and right-first disabled for unset settings", () => {
    expect(resolve().splitWidePages).toBe(false);
    expect(resolve({ readerSplitWidePages: true }).splitWidePages).toBe(true);
    expect(resolve({ readerSplitWidePages: false }).splitWidePages).toBe(false);
    expect(resolve().splitRightFirst).toBe(false);
    expect(resolve({ readerSplitRightFirst: true }).splitRightFirst).toBe(true);
    expect(resolve({ readerSplitRightFirst: false }).splitRightFirst).toBe(false);
  });

  it("keeps page numbers on by default and border cropping off until selected", () => {
    expect(resolve().showPageNumber).toBe(true);
    expect(resolve({ readerShowPageNumber: true }).showPageNumber).toBe(true);
    expect(resolve({ readerShowPageNumber: false }).showPageNumber).toBe(false);
    expect(resolve().cropBorders).toBe(false);
    expect(resolve({ readerCropBorders: true }).cropBorders).toBe(true);
    expect(resolve({ readerCropBorders: false }).cropBorders).toBe(false);
  });

  it("uses the stored preload count and clamps invalid values to the supported range", () => {
    expect(resolve().preloadPages).toBe(3);
    expect(resolve({ preloadPages: 0 }).preloadPages).toBe(0);
    expect(resolve({ preloadPages: 6 }).preloadPages).toBe(6);
    expect(resolve({ preloadPages: 14 }).preloadPages).toBe(10);
    expect(resolve({ preloadPages: -3 }).preloadPages).toBe(0);
  });

  it("uses title-specific style, direction, and fit only while remember-per-title is on", () => {
    const comicReaderTitlePreferences = { "41": { pageStyle: "double", readingDirection: "rtl", fitMode: "height" } };
    expect(resolve({ readerRememberPerTitle: true, comicReaderTitlePreferences }, 41)).toMatchObject({
      requestedPageStyle: "double", readingDirection: "rtl", fitMode: "height", rememberPerTitle: true,
    });
    expect(resolve({ readerRememberPerTitle: false, comicReaderTitlePreferences, pageStyle: "single", readingDirection: "ltr", fitMode: "width" }, 41)).toMatchObject({
      requestedPageStyle: "single", readingDirection: "ltr", fitMode: "width", rememberPerTitle: false,
    });
    expect(resolve({ comicReaderTitlePreferences, pageStyle: "single", readingDirection: "ltr", fitMode: "width" }, 41)).toMatchObject({
      requestedPageStyle: "single", readingDirection: "ltr", fitMode: "width", rememberPerTitle: false,
    });
  });
});

describe("per-title comic reader preferences", () => {
  it("lets one title leave or join the shared view whatever remember-per-title says", () => {
    const current = { pageStyle: "double" as const, readingDirection: "rtl" as const, fitMode: "height" as const };
    const own = setComicTitleViewScope(41, true, current, {});
    expect(own).toEqual({ "41": { ...current, own: true } });
    expect(normalizeComicReaderTitlePreferences(own)).toEqual(own);
    expect(resolve({ pageStyle: "single", comicReaderTitlePreferences: own }, 41)).toMatchObject({
      pageStyle: "double", readingDirection: "rtl", fitMode: "height", ownTitleView: true, rememberPerTitle: false,
    });
    expect(resolve({ pageStyle: "single", comicReaderTitlePreferences: own }, 42)).toMatchObject({ pageStyle: "single", ownTitleView: false });

    const shared = setComicTitleViewScope(41, false, current, own);
    expect(shared).toEqual({ "41": { own: false } });
    expect(resolve({ pageStyle: "single", readerRememberPerTitle: true, comicReaderTitlePreferences: shared }, 41)).toMatchObject({
      pageStyle: "single", ownTitleView: false,
    });
    expect(resolve({ readerRememberPerTitle: true }, 42).ownTitleView).toBe(true);
  });

  it("gets, sets, and clears only the selected title's preference", () => {
    const initial = { "41": { pageStyle: "double" as const }, "42": { fitMode: "height" as const } };
    expect(getComicReaderTitlePreferences(41, initial)).toEqual({ pageStyle: "double" });
    const updated = setComicReaderTitlePreferences(41, { readingDirection: "rtl" }, initial);
    expect(updated).toEqual({ "41": { pageStyle: "double", readingDirection: "rtl" }, "42": { fitMode: "height" } });
    expect(clearComicReaderTitlePreferences(41, updated)).toEqual({ "42": { fitMode: "height" } });
    expect(clearComicReaderTitlePreferences(41, initial)).toEqual({ "42": { fitMode: "height" } });
    expect(clearComicReaderTitlePreferences(43, initial)).toBe(initial);
    expect(setComicReaderTitlePreferences(" ", { pageStyle: "single" }, initial)).toBe(initial);
  });

  it("drops invalid saved values without discarding valid title settings", () => {
    expect(normalizeComicReaderTitlePreferences({
      "41": { pageStyle: "double", readingDirection: "sideways", fitMode: "width" },
      "42": { pageStyle: "unknown" },
      "": { pageStyle: "single" },
      "43": null,
    })).toEqual({
      "41": { pageStyle: "double", fitMode: "width" },
    });
  });
});
