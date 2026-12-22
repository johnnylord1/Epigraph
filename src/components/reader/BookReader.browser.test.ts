import { cleanup, render, waitFor } from "@testing-library/svelte";
import { page, userEvent } from "@vitest/browser/context";
import JSZip from "jszip";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { normalizeLoadedBook } from "../../lib/books/libraryState";
import { DEFAULT_SETTINGS, store } from "../../store/state.svelte";

// The reader's own epub.js opens a real book; only where its bytes come from is replaced.
const { file } = vi.hoisted(() => ({ file: { bytes: null as ArrayBuffer | null } }));
vi.mock("epubjs", async (importOriginal) => {
  const original = (await importOriginal<typeof import("epubjs")>()).default as any;
  return { default: (_url: string, options: any) => original(file.bytes!.slice(0), options) };
});
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  convertFileSrc: (path: string) => path,
}));
vi.mock("../../lib/discord", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/discord")>(),
  setGenericReading: vi.fn(async () => {}),
  setTtsPresence: vi.fn(async () => {}),
}));

import BookReader from "./BookReader.svelte";

const CHAPTERS = 6;

/** A book whose package document sits in a folder, as most published ones do. */
async function buildEpub() {
  const zip = new JSZip();
  const numbers = Array.from({ length: CHAPTERS }, (_, index) => index + 1);
  zip.file("mimetype", "application/epub+zip");
  zip.file("META-INF/container.xml", `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
  zip.file("OEBPS/book.opf", `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fixture</dc:identifier><dc:title>Fixture</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${numbers.map((n) => `<item id="c${n}" href="c${n}.xhtml" media-type="application/xhtml+xml"/>`).join("")}</manifest><spine>${numbers.map((n) => `<itemref idref="c${n}"/>`).join("")}</spine></package>`);
  zip.file("OEBPS/nav.xhtml", `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${numbers.map((n) => `<li><a href="c${n}.xhtml">Chapter ${n}</a></li>`).join("")}</ol></nav></body></html>`);
  for (const n of numbers) {
    const paragraphs = Array.from({ length: 40 }, (_, index) => `<p id="c${n}p${index}">Chapter ${n}, paragraph ${index}. ${"The lamps along the harbour were lit one after another while the tide turned. ".repeat(2 + (index % 4))}</p>`);
    zip.file(`OEBPS/c${n}.xhtml`, `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter ${n}</title></head><body><h1>Chapter ${n}</h1>${paragraphs.join("")}</body></html>`);
  }
  return zip.generateAsync({ type: "arraybuffer" });
}

const scroller = () => document.querySelector<HTMLElement>(".epub-container")!;
const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The paragraph on the first line of the page, as [chapter, paragraph]. */
function topParagraph(): [number, number] | null {
  if (!scroller()) return null;
  const top = scroller().getBoundingClientRect().top + 4;
  for (const frame of scroller().querySelectorAll("iframe")) {
    const box = frame.getBoundingClientRect();
    if (box.top > top || box.bottom < top) continue;
    for (const paragraph of frame.contentDocument!.querySelectorAll("p")) {
      if (box.top + paragraph.getBoundingClientRect().bottom <= top) continue;
      const [, chapter, index] = /^c(\d+)p(\d+)$/.exec(paragraph.id)!;
      return [Number(chapter), Number(index)];
    }
  }
  return null;
}

let previousBooks: typeof store.books;

beforeEach(async () => {
  await page.viewport(1280, 800);
  // The shared screenshot setup otherwise keeps a 1280 × 800 canvas.
  document.body.style.minWidth = "0";
  document.body.style.minHeight = "0";
  file.bytes ??= await buildEpub();
  previousBooks = store.books;
  store.settings = { ...DEFAULT_SETTINGS, discordRpc: false, bookReaderFlow: "scrolled" };
  store.booksLibraryHydrated = true;
  store.books = [normalizeLoadedBook({
    id: "fixture-book", title: "Fixture", subtype: "epub", assetPath: "fixture.epub",
    sectionCount: CHAPTERS, tocCount: CHAPTERS, spineCount: CHAPTERS,
    // The library keeps section paths from the root of the archive.
    sectionsSummary: Array.from({ length: CHAPTERS }, (_, index) => ({
      id: `section-${index + 1}`, label: `Chapter ${index + 1}`, href: `OEBPS/c${index + 1}.xhtml`, depth: 0,
    })),
  })];
  store.bookProgress = [];
  store.activeBookReaderId = "fixture-book";
  const host = document.createElement("div");
  host.style.cssText = "position: fixed; inset: 0";
  document.body.append(host);
  render(BookReader, { target: host });
  await waitFor(() => expect(topParagraph()).toEqual([1, 0]), { timeout: 6_000 });
  await settle(400);
});

afterEach(() => {
  cleanup();
  store.activeBookReaderId = null;
  store.books = previousBooks;
  store.bookProgress = [];
});

test("opens another chapter when the book's files sit in a folder", async () => {
  await userEvent.keyboard("]");
  await waitFor(() => expect(topParagraph()?.[0]).toBe(2), { timeout: 5_000 });
});

test("scrolls with the page and arrow keys, also after a click on the text", async () => {
  await userEvent.keyboard("{PageDown}");
  await waitFor(() => expect(scroller().scrollTop).toBeGreaterThan(400));
  await settle(300);
  const afterPage = scroller().scrollTop;

  const frame = scroller().querySelector("iframe")!;
  frame.focus();
  frame.contentWindow!.focus();
  await userEvent.keyboard("{ArrowDown}");
  await waitFor(() => expect(scroller().scrollTop).toBeGreaterThan(afterPage + 20));
});

test("stays on the passage being read through a run of window sizes", async () => {
  // Several scroll events, as the wheel sends: epub.js skips the first one after placing the page itself.
  for (let top = 300; top <= 1800; top += 300) {
    scroller().scrollTop = top;
    await settle(40);
  }
  await settle(700);
  const reading = topParagraph()!;
  expect(reading[1]).toBeGreaterThan(3);

  for (const [width, height] of [[1000, 700], [320, 240], [1280, 800], [900, 640], [1280, 800]]) {
    await page.viewport(width, height);
    await settle(900);
  }
  const [chapter, paragraph] = topParagraph()!;
  expect(chapter).toBe(reading[0]);
  expect(Math.abs(paragraph - reading[1])).toBeLessThanOrEqual(1);
});
