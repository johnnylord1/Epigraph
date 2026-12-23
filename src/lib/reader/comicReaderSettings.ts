import { normalizeClickInvert, normalizeClickLayout, type ComicClickInvert, type ComicClickLayout } from "./clickZones";
import type { FitMode, PageStyle, ReadingDirection, Settings } from "../../store/state.svelte";

export type ComicReaderTitlePreference = Partial<Pick<Settings, "pageStyle" | "readingDirection" | "fitMode">> & {
  /** Set from the reader's "This title / All titles" switch; unset follows "Remember per title". */
  own?: boolean;
};
export type ComicReaderTitlePreferences = Record<string, ComicReaderTitlePreference>;

export type ComicReaderSettings = Pick<Settings,
  | "pageStyle"
  | "readingDirection"
  | "fitMode"
  | "readerZoomStart"
  | "readerZoomWidePages"
  | "readerDoubleInWideWindows"
  | "readerSplitWidePages"
  | "readerSplitRightFirst"
  | "readerRememberPerTitle"
  | "readerShowPageNumber"
  | "readerCropBorders"
  | "readerAnimateTurns"
  | "readerClickZones"
  | "readerInvertClicks"
  | "readerStripClick"
  | "readerPanBeforeTurn"
  | "readerDoubleClickZoom"
  | "readerSwapPages"
  | "readerSkipRead"
  | "readerSkipDuplicates"
  | "readerPageMenu"
  | "preloadPages"
  | "comicReaderTitlePreferences"
>;

export type ResolvedComicReaderSettings = {
  requestedPageStyle: PageStyle;
  pageStyle: PageStyle;
  readingDirection: ReadingDirection;
  fitMode: FitMode;
  zoomStart: NonNullable<Settings["readerZoomStart"]>;
  zoomWidePages: boolean;
  doubleInWideWindows: boolean;
  splitWidePages: boolean;
  splitRightFirst: boolean;
  rememberPerTitle: boolean;
  /** Style, direction and fit belong to this title alone. */
  ownTitleView: boolean;
  showPageNumber: boolean;
  cropBorders: boolean;
  animateTurns: boolean;
  clickZones: ComicClickLayout;
  invertClicks: ComicClickInvert;
  stripClick: ComicClickLayout;
  panBeforeTurn: boolean;
  doubleClickZoom: boolean;
  swapPages: boolean;
  skipRead: boolean;
  skipDuplicates: boolean;
  pageMenu: boolean;
  preloadPages: number;
};

function titleKey(titleId: string | number | null | undefined): string {
  return titleId === null || titleId === undefined ? "" : String(titleId).trim();
}

export function normalizeComicReaderTitlePreferences(value: unknown): ComicReaderTitlePreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const entries = Object.entries(value as Record<string, unknown>).flatMap(([rawId, rawPreference]) => {
    const id = titleKey(rawId);
    if (!id || !rawPreference || typeof rawPreference !== "object" || Array.isArray(rawPreference)) return [];
    const preference = rawPreference as Record<string, unknown>;
    const normalized: ComicReaderTitlePreference = {};
    if (preference.pageStyle === "single" || preference.pageStyle === "double" || preference.pageStyle === "longstrip" || preference.pageStyle === "fade") {
      normalized.pageStyle = preference.pageStyle;
    }
    if (preference.readingDirection === "ltr" || preference.readingDirection === "rtl") {
      normalized.readingDirection = preference.readingDirection;
    }
    if (preference.fitMode === "width" || preference.fitMode === "height" || preference.fitMode === "screen" || preference.fitMode === "original") {
      normalized.fitMode = preference.fitMode;
    }
    if (typeof preference.own === "boolean") normalized.own = preference.own;
    return Object.keys(normalized).length ? [[id, normalized] as const] : [];
  });

  return Object.fromEntries(entries);
}

export function getComicReaderTitlePreferences(
  titleId: string | number | null | undefined,
  preferences: ComicReaderTitlePreferences,
): ComicReaderTitlePreference {
  const key = titleKey(titleId);
  return key && Object.prototype.hasOwnProperty.call(preferences, key) ? preferences[key] ?? {} : {};
}

export function setComicReaderTitlePreferences(
  titleId: string | number | null | undefined,
  patch: ComicReaderTitlePreference,
  preferences: ComicReaderTitlePreferences,
): ComicReaderTitlePreferences {
  const key = titleKey(titleId);
  if (!key) return preferences;
  const current = getComicReaderTitlePreferences(key, preferences);
  const next = normalizeComicReaderTitlePreferences({ [key]: { ...current, ...patch } })[key];
  if (!next) return preferences;
  return { ...preferences, [key]: next };
}

export function clearComicReaderTitlePreferences(
  titleId: string | number | null | undefined,
  preferences: ComicReaderTitlePreferences,
): ComicReaderTitlePreferences {
  const key = titleKey(titleId);
  if (!key || !Object.prototype.hasOwnProperty.call(preferences, key)) return preferences;
  const next = { ...preferences };
  delete next[key];
  return next;
}

export function hasOwnComicTitleView(
  titleId: string | number | null | undefined,
  settings: Pick<Settings, "readerRememberPerTitle" | "comicReaderTitlePreferences">,
): boolean {
  if (!titleKey(titleId)) return false;
  return getComicReaderTitlePreferences(titleId, settings.comicReaderTitlePreferences).own
    ?? settings.readerRememberPerTitle === true;
}

/** Gives the title its own view, starting from the one on screen, or sends it back to the view every title shares. */
export function setComicTitleViewScope(
  titleId: string | number | null | undefined,
  own: boolean,
  current: Required<Omit<ComicReaderTitlePreference, "own">>,
  preferences: ComicReaderTitlePreferences,
): ComicReaderTitlePreferences {
  return setComicReaderTitlePreferences(
    titleId,
    own ? { ...current, own: true } : { own: false },
    clearComicReaderTitlePreferences(titleId, preferences),
  );
}

export function isWideReaderWindow(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > height;
}

export function resolveComicReaderSettings(
  settings: ComicReaderSettings,
  titleId?: string | number | null,
  windowSize?: { width: number; height: number },
): ResolvedComicReaderSettings {
  const ownTitleView = hasOwnComicTitleView(titleId, settings);
  const titlePreferences = ownTitleView
    ? getComicReaderTitlePreferences(titleId, settings.comicReaderTitlePreferences)
    : {};
  const requestedPageStyle = titlePreferences.pageStyle
    ?? settings.pageStyle
    ?? "longstrip";
  const readingDirection = titlePreferences.readingDirection
    ?? settings.readingDirection
    ?? "ltr";
  const fitMode = titlePreferences.fitMode
    ?? settings.fitMode
    ?? "width";
  const zoomStart = settings.readerZoomStart ?? "center";
  const zoomWidePages = settings.readerZoomWidePages ?? false;
  const doubleInWideWindows = settings.readerDoubleInWideWindows ?? false;
  const rememberPerTitle = settings.readerRememberPerTitle ?? false;
  const pageStyle = requestedPageStyle === "single"
    && doubleInWideWindows
    && windowSize
    && isWideReaderWindow(windowSize.width, windowSize.height)
    ? "double"
    : requestedPageStyle;

  return {
    requestedPageStyle,
    pageStyle,
    readingDirection,
    fitMode,
    zoomStart,
    zoomWidePages,
    doubleInWideWindows,
    splitWidePages: settings.readerSplitWidePages ?? false,
    splitRightFirst: settings.readerSplitRightFirst ?? false,
    rememberPerTitle,
    ownTitleView,
    showPageNumber: settings.readerShowPageNumber ?? true,
    cropBorders: settings.readerCropBorders ?? false,
    animateTurns: settings.readerAnimateTurns ?? false,
    clickZones: normalizeClickLayout(settings.readerClickZones, "sides"),
    invertClicks: normalizeClickInvert(settings.readerInvertClicks),
    stripClick: normalizeClickLayout(settings.readerStripClick, "off"),
    panBeforeTurn: settings.readerPanBeforeTurn ?? true,
    doubleClickZoom: settings.readerDoubleClickZoom ?? true,
    swapPages: settings.readerSwapPages ?? false,
    skipRead: settings.readerSkipRead ?? false,
    skipDuplicates: settings.readerSkipDuplicates ?? true,
    pageMenu: settings.readerPageMenu ?? true,
    preloadPages: Math.max(0, Math.min(10, Math.trunc(settings.preloadPages ?? 3))),
  };
}
