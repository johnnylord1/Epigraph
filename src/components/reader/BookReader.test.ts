import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  resolve(process.cwd(), "src/components/reader/BookReader.svelte"),
  "utf8",
);
const stateSource = readFileSync(resolve(process.cwd(), "src/store/state.svelte.ts"), "utf8");

describe("BookReader PDF initialization", () => {
  it("defaults book reading to continuous scroll flow", () => {
    expect(stateSource).toMatch(/bookReaderFlow:\s+"scrolled"/);
  });

  it("uses a bounded continuous host so epub.js ContinuousViewManager scrolls across sections and lazy page stacks for scrolled PDFs", () => {
    expect(source).toContain('flow: store.settings.bookReaderFlow === "scrolled" ? "scrolled" : "paginated"');
    expect(source).toContain('manager: store.settings.bookReaderFlow === "scrolled" ? "continuous" : "default"');
    expect(source).toContain('height: "100%"');
    expect(source).toMatch(/\.epub-host \{[^}]*height: 100%;[^}]*overflow: hidden;/);
    expect(source).toContain('Array.from({ length: totalPages }, (_, i) => i + 1)');
  });

  it("loads scrolled PDFs without requiring the paginated canvas", () => {
    expect(source).toContain('flow !== "scrolled"');
    expect(source).toContain('store.settings.bookReaderFlow === "scrolled"');
    expect(source).toContain('scrollToPdfPage(pageNumber, "auto")');
  });

  it("retries visible scrolled pages after the PDF document becomes ready", () => {
    expect(source).toContain("let pdfDocumentGeneration = $state(0)");
    expect(source).toContain("pdfDocumentGeneration += 1");
    expect(source).toContain("documentGeneration: pdfDocumentGeneration");
  });

  it("does not let initial scroll observers persist placeholder progress", () => {
    expect(source).toContain("if (loading || Date.now() < suspendReflowProgressUntil) return");
    expect(source).toContain("selectDominantReaderPage(visiblePdfPages.values())");
  });

  it("never starts a second page render on the canvas while one is still fetching the page", () => {
    const render = source.slice(source.indexOf("async function renderPdfPage("), source.indexOf("async function drawPdfPage("));
    const guard = render.indexOf("if (pdfRenderBusy) {");
    const claim = render.indexOf("pdfRenderBusy = true;");
    expect(guard).toBeGreaterThan(-1);
    expect(claim).toBeGreaterThan(guard);
    expect(claim).toBeLessThan(render.indexOf("await drawPdfPage(target, canvas)"));
    expect(render).toContain("await renderPdfPage(queuedPage);");
  });

  it("renders paired PDF pages while persisting progress on their real page numbers", () => {
    const render = source.slice(source.indexOf("async function renderPdfPage("), source.indexOf("async function drawPdfPage("));
    expect(render).toContain("resolvePdfSpreadStartPage(targetPage, totalPages, pdfTwoPages)");
    expect(render).toContain("[spreadStart, spreadStart + 1]");
    expect(render).toContain("await drawPdfPage(target, canvas)");
    expect(render).toContain("syncPdfProgress(targetPage)");
    expect(source).toContain("resolveAdjacentPdfPage(pageNumber, totalPages, pdfTwoPages && !pdfReflowMode, 1)");
    expect(source).toContain("resolveAdjacentPdfPage(pageNumber, totalPages, pdfTwoPages && !pdfReflowMode, -1)");
  });

  it("routes all PDF layouts through the resolved PDF flow and tracks sideways pages horizontally", () => {
    expect(source).toContain('pdfFlowMode !== "page"');
    expect(source).toContain('class:sideways={isSidewaysPdf}');
    expect(source).toContain("const pageStart = isSidewaysPdf ? rect.left : rect.top");
    expect(source).toContain('scrollBy({ left: isSidewaysPdf ?');
    expect(source).toContain('viewer.scrollBy({ left: event.deltaY, behavior: "auto" })');
  });

  it("flushes authoritative book progress when the reader closes or the app exits", () => {
    expect(source).toContain("flushBookLibraryPersistence");
    expect(source).toContain('window.addEventListener("pagehide", flushBookProgress)');
    expect(source).toContain("await flushBookLibraryPersistence()");
  });

  it("keeps the book's own panel rows while its text comes from the Novels settings", () => {
    expect(source).toContain('<ProsePanel kind="book" novelText={!bookReaderSettings.ownTextSettings}');
    expect(source).toContain("resolveBookReaderSettings(store.settings)");
    expect(source).toContain("class:full-width-panel={bookTextSettings.fullWidth}");
  });

  it("applies the book's own color filter and tint and counts the last EPUB page as the end", () => {
    expect(source).toContain("data-reader-filter={bookLook.colorFilter}");
    expect(source).toMatch(/\{#if bookLook.customTint\}\s*<div\s+class="book-tint"/);
    expect(source).toContain("location?.atStart ? 0 : location?.atEnd ? 1 :");
    expect(source).toContain("shown?.atStart ? 0 : shown?.atEnd ? 1");
  });
});

describe("BookReader EPUB resume", () => {
  it("shows an error instead of a lasting spinner when epub.js cannot open the file", () => {
    const load = source.slice(source.indexOf("async function loadEpub("), source.indexOf("setStage(\"epub.ready\")"));
    expect(load).toContain("book.on(\"openFailed\"");
    expect(load).toContain("translate(\"reader_bookFileUnreadable\")");
    expect(load).toContain("await Promise.race([book.ready, openFailed]);");
    expect(load).not.toMatch(/await book\.ready;/);
  });

  it("ignores page turns while the error is on screen", () => {
    for (const name of ["goPrev()", "goNext()", "jumpToSliderValue(value: number)"]) {
      const start = source.indexOf(`function ${name}`);
      expect(source.slice(start, start + 140)).toContain("if (!activeBook || loading || error) return;");
    }
  });

  it("shows the saved spot again after the reader stylesheet reflows the text", () => {
    const load = source.slice(source.indexOf("async function loadEpub("), source.indexOf("async function renderPdfPage("));
    const firstDisplay = load.indexOf("if (target) await rendition.display(target);");
    const theme = load.indexOf("applyEpubTheme();", firstDisplay);
    const redisplay = load.indexOf("await rendition.display(target);", theme);
    expect(firstDisplay).toBeGreaterThan(-1);
    expect(theme).toBeGreaterThan(firstDisplay);
    expect(redisplay).toBeGreaterThan(theme);
    expect(load.slice(theme, redisplay)).toContain("fonts?.ready");
    expect(load.slice(theme, redisplay)).toContain("if (token !== loadToken || currentRendition !== rendition) return;");
  });

  it("does not give an existing reading position a new clock when opened", () => {
    const load = source.slice(source.indexOf("async function loadEpub("), source.indexOf("async function renderPdfPage("));
    const restoring = load.indexOf("epubRestoring = true;");
    const relocated = load.indexOf('rendition.on("relocated"');
    const lastDisplay = load.lastIndexOf("await rendition.display(target);");
    const settled = load.indexOf("epubRestoring = false;");
    expect(restoring).toBeGreaterThan(-1);
    expect(relocated).toBeGreaterThan(restoring);
    expect(load).toContain("epubAwaitingMovement = Boolean(savedProgress);");
    expect(load).toContain("updateEpubProgress(location, !epubRestoring && !epubAwaitingMovement");
    expect(settled).toBeGreaterThan(lastDisplay);
    expect(load.slice(lastDisplay, settled)).toContain("requestAnimationFrame");
    expect(load.slice(settled)).toContain("if (!savedProgress && !activeProgress) persistEpubProgress();");
  });

  it("saves when the EPUB position moves, not when the layout or index is recalculated", () => {
    const progress = source.slice(source.indexOf("function updateEpubProgress("), source.indexOf("function epubChapterMinutesLeft("));
    expect(progress).toContain("const moved =");
    expect(progress).toContain("nextLocation !== currentLocation || nextHref !== currentHref");
    expect(progress).toContain("if (persist && moved) persistEpubProgress();");
    const theme = source.slice(source.indexOf("async function applyEpubThemeKeepingPlace("), source.indexOf("function pdfZoomAnchorCandidates("));
    expect(theme).not.toContain("persistEpubProgress(");
    const locations = source.slice(
      source.indexOf("async function generateEpubLocationsInBackground("),
      source.indexOf("async function loadEpub("),
    );
    expect(locations).not.toContain("persistEpubProgress(");
  });
});
