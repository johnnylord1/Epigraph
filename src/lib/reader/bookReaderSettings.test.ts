import { describe, expect, it } from "vitest";
import {
  resolveAdjacentPdfPage,
  groupPdfPageNumbers,
  resolveBookReaderSettings,
  resolvePdfFitScale,
  resolvePdfProgressPage,
  resolvePdfSpreadStartPage,
} from "./bookReaderSettings";

describe("book reader settings", () => {
  it("shares the Novels text settings and keeps legacy PDF defaults when fields are unset", () => {
    expect(resolveBookReaderSettings({})).toEqual({
      ownTextSettings: false,
      text: {
        fontSize: 18,
        fontFamily: "Georgia, serif",
        lineHeight: 1.75,
        paragraphSpacing: 1.1,
        contentWidth: 760,
        textColor: "#ffffff",
        backgroundColor: "#131316",
        theme: "nocturne",
        textAlign: "left",
        fullWidth: false,
        margin: undefined,
        indent: undefined,
      },
      pdfFlowMode: "page",
      pdfTwoPages: false,
      pdfFitMode: "width",
    });
    expect(resolveBookReaderSettings({ bookReaderFlow: "scrolled" }).pdfFlowMode).toBe("scroll");
  });

  it("uses the Novels text values when book-owned text settings are off", () => {
    expect(resolveBookReaderSettings({
      bookOwnTextSettings: false,
      proseReaderFontSize: 22,
      proseReaderFontFamily: "Literata, serif",
      proseReaderLineHeight: 1.6,
      proseReaderParagraphSpacing: 1.4,
      proseReaderContentWidth: 620,
      proseReaderTextColor: "#203040",
      proseReaderBackgroundColor: "#f0e0d0",
      proseReaderTheme: "sepia",
      proseReaderTextAlign: "justify",
      proseReaderFullWidth: true,
      proseReaderMargin: 32,
      novelFirstLineIndent: 1.2,
    }).text).toEqual({
      fontSize: 22,
      fontFamily: "Literata, serif",
      lineHeight: 1.6,
      paragraphSpacing: 1.4,
      contentWidth: 620,
      textColor: "#203040",
      backgroundColor: "#f0e0d0",
      theme: "sepia",
      textAlign: "justify",
      fullWidth: true,
      margin: 32,
      indent: 1.2,
    });
    expect(resolveBookReaderSettings({ bookOwnTextSettings: true }).ownTextSettings).toBe(true);
  });

  it("ignores the Novels colors while its custom colors are switched off", () => {
    expect(resolveBookReaderSettings({
      bookOwnTextSettings: false,
      novelCustomColors: false,
      proseReaderTextColor: "#203040",
      proseReaderBackgroundColor: "#f0e0d0",
    }).text).toMatchObject({ textColor: "#ffffff", backgroundColor: "#131316" });
  });

  it("resolves PDF flow, facing pages, and height fit without changing real page numbers", () => {
    expect(resolveBookReaderSettings({
      bookReaderFlow: "scrolled",
      pdfFlowMode: "sideways",
      pdfTwoPages: true,
      pdfFitMode: "height",
    })).toMatchObject({ pdfFlowMode: "sideways", pdfTwoPages: true, pdfFitMode: "height" });
    expect(groupPdfPageNumbers(5, true)).toEqual([[1, 2], [3, 4], [5]]);
    expect(groupPdfPageNumbers(5, false)).toEqual([[1], [2], [3], [4], [5]]);
    expect(groupPdfPageNumbers(5, true).flat()).toEqual([1, 2, 3, 4, 5]);
    expect(resolvePdfSpreadStartPage(2, 5, true)).toBe(1);
    expect(resolvePdfSpreadStartPage(2, 5, false)).toBe(2);
    expect(resolveAdjacentPdfPage(2, 5, true, 1)).toBe(3);
    expect(resolveAdjacentPdfPage(3, 5, true, -1)).toBe(1);
    expect(resolveAdjacentPdfPage(5, 5, true, 1)).toBe(5);
  });

  it("finishes the book on its last spread, whichever page is on the right", () => {
    expect(resolvePdfProgressPage(3, 4, true)).toBe(4);
    expect(resolvePdfProgressPage(4, 4, true)).toBe(4);
    expect(resolvePdfProgressPage(1, 4, true)).toBe(1);
    expect(resolvePdfProgressPage(5, 5, true)).toBe(5);
    expect(resolvePdfProgressPage(3, 5, true)).toBe(3);
    expect(resolvePdfProgressPage(3, 4, false)).toBe(3);
    // From the finished spread, Previous still goes back a whole spread.
    expect(resolveAdjacentPdfPage(4, 4, true, -1)).toBe(1);
    expect(resolveAdjacentPdfPage(4, 4, true, 1)).toBe(4);
  });

  it("computes width, height, page, and actual-size scales independently", () => {
    const dimensions = [500, 1000, 1000, 500] as const;
    expect(resolvePdfFitScale("width", ...dimensions)).toBe(2);
    expect(resolvePdfFitScale("height", ...dimensions)).toBe(0.5);
    expect(resolvePdfFitScale("page", ...dimensions)).toBe(0.5);
    expect(resolvePdfFitScale("actual", ...dimensions)).toBe(1);
  });
});
