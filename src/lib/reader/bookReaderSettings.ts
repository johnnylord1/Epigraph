import type { PdfFitMode, Settings } from "../../store/state.svelte";
import { DEFAULT_PROSE_READER_BACKGROUND_COLOR, DEFAULT_PROSE_READER_TEXT_COLOR } from "./prosePalette";

export type PdfFlowMode = "page" | "scroll" | "sideways";

export type BookReaderSettingsSource = Partial<Pick<Settings,
  | "bookOwnTextSettings"
  | "bookReaderFlow"
  | "bookProseReaderFontSize"
  | "bookProseReaderFontFamily"
  | "bookProseReaderLineHeight"
  | "bookProseReaderParagraphSpacing"
  | "bookProseReaderContentWidth"
  | "bookProseReaderTextColor"
  | "bookProseReaderBackgroundColor"
  | "bookProseReaderTheme"
  | "bookProseReaderTextAlign"
  | "bookProseReaderFullWidth"
  | "bookProseReaderMargin"
  | "bookFirstLineIndent"
  | "proseReaderFontSize"
  | "proseReaderFontFamily"
  | "proseReaderLineHeight"
  | "proseReaderParagraphSpacing"
  | "proseReaderContentWidth"
  | "proseReaderTextColor"
  | "proseReaderBackgroundColor"
  | "proseReaderTheme"
  | "novelCustomColors"
  | "proseReaderTextAlign"
  | "proseReaderFullWidth"
  | "proseReaderMargin"
  | "novelFirstLineIndent"
  | "pdfFlowMode"
  | "pdfTwoPages"
  | "pdfFitMode"
>>;

export type BookTextSettings = {
  fontSize: number;
  fontFamily: string;
  lineHeight: number;
  paragraphSpacing: number;
  contentWidth: number;
  textColor: string;
  backgroundColor: string;
  theme: NonNullable<Settings["bookProseReaderTheme"]>;
  textAlign: NonNullable<Settings["bookProseReaderTextAlign"]>;
  fullWidth: boolean;
  margin?: number;
  indent?: number;
};

export type ResolvedBookReaderSettings = {
  ownTextSettings: boolean;
  text: BookTextSettings;
  pdfFlowMode: PdfFlowMode;
  pdfTwoPages: boolean;
  pdfFitMode: PdfFitMode;
};

/** Resolves old profiles to today's book-owned text and PDF layout behavior. */
export function resolveBookReaderSettings(settings: BookReaderSettingsSource): ResolvedBookReaderSettings {
  const ownTextSettings = settings.bookOwnTextSettings ?? true;
  const pdfFlowMode = settings.pdfFlowMode;
  const bookFlow = settings.bookReaderFlow;
  return {
    ownTextSettings,
    text: ownTextSettings
      ? {
        fontSize: settings.bookProseReaderFontSize ?? 18,
        fontFamily: settings.bookProseReaderFontFamily || "Georgia, serif",
        lineHeight: settings.bookProseReaderLineHeight ?? 1.75,
        paragraphSpacing: settings.bookProseReaderParagraphSpacing ?? 1.1,
        contentWidth: settings.bookProseReaderContentWidth ?? 760,
        textColor: settings.bookProseReaderTextColor ?? DEFAULT_PROSE_READER_TEXT_COLOR,
        backgroundColor: settings.bookProseReaderBackgroundColor ?? DEFAULT_PROSE_READER_BACKGROUND_COLOR,
        theme: settings.bookProseReaderTheme ?? "nocturne",
        textAlign: settings.bookProseReaderTextAlign ?? "left",
        fullWidth: settings.bookProseReaderFullWidth ?? false,
        margin: settings.bookProseReaderMargin,
        indent: settings.bookFirstLineIndent,
      }
      : {
        fontSize: settings.proseReaderFontSize ?? 18,
        fontFamily: settings.proseReaderFontFamily || "Georgia, serif",
        lineHeight: settings.proseReaderLineHeight ?? 1.75,
        paragraphSpacing: settings.proseReaderParagraphSpacing ?? 1.1,
        contentWidth: settings.proseReaderContentWidth ?? 760,
        // the Novels colors count only while its Custom colors switch is on, as in the novel reader
        textColor: (settings.novelCustomColors !== false && settings.proseReaderTextColor) || DEFAULT_PROSE_READER_TEXT_COLOR,
        backgroundColor: (settings.novelCustomColors !== false && settings.proseReaderBackgroundColor) || DEFAULT_PROSE_READER_BACKGROUND_COLOR,
        theme: settings.proseReaderTheme ?? "nocturne",
        textAlign: settings.proseReaderTextAlign ?? "left",
        fullWidth: settings.proseReaderFullWidth ?? false,
        margin: settings.proseReaderMargin,
        indent: settings.novelFirstLineIndent,
      },
    pdfFlowMode: pdfFlowMode === "page" || pdfFlowMode === "scroll" || pdfFlowMode === "sideways"
      ? pdfFlowMode
      : bookFlow === "scrolled" ? "scroll" : "page",
    pdfTwoPages: settings.pdfTwoPages ?? false,
    pdfFitMode: settings.pdfFitMode === "height" || settings.pdfFitMode === "page" || settings.pdfFitMode === "actual"
      ? settings.pdfFitMode
      : "width",
  };
}

/** Groups real PDF pages into facing spreads without adding virtual pages to progress. */
export function groupPdfPageNumbers(totalPages: number, twoPages: boolean): number[][] {
  const pageCount = Math.max(0, Math.floor(totalPages));
  const pagesPerSpread = twoPages ? 2 : 1;
  const spreads: number[][] = [];
  for (let page = 1; page <= pageCount; page += pagesPerSpread) {
    spreads.push(twoPages && page < pageCount ? [page, page + 1] : [page]);
  }
  return spreads;
}

/** Finds the first real page displayed in the spread containing the current real page. */
export function resolvePdfSpreadStartPage(pageNumber: number, totalPages: number, twoPages: boolean): number {
  const lastPage = Math.max(1, Math.floor(totalPages));
  const currentPage = Math.max(1, Math.min(lastPage, Math.floor(pageNumber)));
  return twoPages ? Math.floor((currentPage - 1) / 2) * 2 + 1 : currentPage;
}

/** The page progress counts: the last spread shows the last page too, so reaching it finishes the book. */
export function resolvePdfProgressPage(pageNumber: number, totalPages: number, twoPages: boolean): number {
  return twoPages && resolvePdfSpreadStartPage(pageNumber, totalPages, true) + 1 === totalPages ? totalPages : pageNumber;
}

/** Moves between page groups while keeping progress on a real page in the document. */
export function resolveAdjacentPdfPage(
  pageNumber: number,
  totalPages: number,
  twoPages: boolean,
  direction: -1 | 1,
): number {
  const spreadStart = resolvePdfSpreadStartPage(pageNumber, totalPages, twoPages);
  const nextPage = spreadStart + direction * (twoPages ? 2 : 1);
  if (nextPage < 1 || nextPage > totalPages) return pageNumber;
  return nextPage;
}

/** Returns the base page scale for the selected PDF fit before user zoom and pixel limits apply. */
export function resolvePdfFitScale(
  mode: PdfFitMode,
  pageWidth: number,
  pageHeight: number,
  availableWidth: number,
  availableHeight: number,
): number {
  const widthScale = availableWidth / Math.max(1, pageWidth);
  const heightScale = availableHeight / Math.max(1, pageHeight);
  if (mode === "actual") return 1;
  if (mode === "height") return heightScale;
  if (mode === "page") return Math.min(widthScale, heightScale);
  return widthScale;
}
