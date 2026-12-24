import { cleanup, render, waitFor } from "@testing-library/svelte";
import { page, userEvent } from "@vitest/browser/context";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { normalizeLoadedBook } from "../../lib/books/libraryState";
import { normalizeBookProgress } from "../../lib/books/progress";
import type { BookProgress } from "../../lib/books/types";
import { DEFAULT_SETTINGS, store } from "../../store/state.svelte";

// The reader's own epub.js opens a real book; only where its bytes come from is replaced.
const { file } = vi.hoisted(() => ({ file: { bytes: null as ArrayBuffer | null, pdfUrl: "" } }));
vi.mock("epubjs", async (importOriginal) => {
  const original = (await importOriginal<typeof import("epubjs")>()).default as any;
  return { default: (_url: string, options: any) => original(file.bytes!.slice(0), options) };
});
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  convertFileSrc: (path: string) => path.endsWith(".pdf") ? file.pdfUrl : path,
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

/** Letter-size pages, each with its own number on it. */
function buildPdf(pages: number) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, index) => `${4 + index * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let index = 0; index < pages; index += 1) {
    const text = `BT /F1 48 Tf 72 700 Td (Page ${index + 1}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const start = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  // The reader adds "?v=" to the address; after a "#" it leaves the blob's own address alone.
  return `${URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }))}#`;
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

function openReader(
  book: Record<string, unknown>,
  settings: Partial<typeof store.settings> = {},
  { progress = null, place = null }: { progress?: BookProgress | null; place?: BookProgress | null } = {},
) {
  store.settings = { ...DEFAULT_SETTINGS, discordRpc: false, bookReaderFlow: "scrolled", ...settings };
  store.booksLibraryHydrated = true;
  store.books = [normalizeLoadedBook({ id: "fixture-book", title: "Fixture", ...book })];
  store.bookProgress = progress ? [progress] : [];
  store.openBookReader("fixture-book", place);
  const host = document.createElement("div");
  host.style.cssText = "position: fixed; inset: 0";
  document.body.append(host);
  render(BookReader, { target: host });
}

beforeEach(async () => {
  await page.viewport(1280, 800);
  // The shared screenshot setup otherwise keeps a 1280 × 800 canvas.
  document.body.style.minWidth = "0";
  document.body.style.minHeight = "0";
  previousBooks = store.books;
});

afterEach(() => {
  cleanup();
  store.closeBookReader();
  store.books = previousBooks;
  store.bookProgress = [];
});

async function openEpub(at: Parameters<typeof openReader>[2] = {}) {
  file.bytes ??= await buildEpub();
  openReader({
    subtype: "epub", assetPath: "fixture.epub",
    sectionCount: CHAPTERS, tocCount: CHAPTERS, spineCount: CHAPTERS,
    // The library keeps section paths from the root of the archive.
    sectionsSummary: Array.from({ length: CHAPTERS }, (_, index) => ({
      id: `section-${index + 1}`, label: `Chapter ${index + 1}`, href: `OEBPS/c${index + 1}.xhtml`, depth: 0,
    })),
  }, {}, at);
}

describe("EPUB furthest place", () => {
  /** A spot in chapter `n` as the phone saves it: with no place epub.js can compare by itself. */
  const spot = (n: number, progressPercent: number) => normalizeBookProgress({
    bookId: "fixture-book", href: `OEBPS/c${n}.xhtml`, progressPercent, lastReadAt: 1_000, renderer: "epub",
  });
  const saved = () => store.bookProgress[0];
  const openNext = async (chapter: number) => {
    await userEvent.keyboard("]");
    await waitFor(() => expect(topParagraph()?.[0]).toBe(chapter), { timeout: 5_000 });
    await settle(900);
  };

  test("an earlier chapter opens there and leaves the furthest place alone until it is passed", async () => {
    await openEpub({ progress: spot(4, 0.6), place: spot(2, 0) });
    await waitFor(() => expect(topParagraph()?.[0]).toBe(2), { timeout: 6_000 });
    await settle(400);

    await openNext(3);
    expect(saved()).toMatchObject({ href: "OEBPS/c4.xhtml", progressPercent: 0.6 });
    expect(saved().lastReadAt).toBeGreaterThan(1_000);

    await openNext(4);
    await openNext(5);
    await openNext(6);
    expect(saved().href).toContain("c6.xhtml");
    expect(saved().progressPercent).toBeGreaterThan(0.6);
  }, 40_000);

  test("reading on from a spot measured further by the phone moves on, and going back does not", async () => {
    await openEpub({ progress: spot(3, 0.7) });
    await waitFor(() => expect(topParagraph()?.[0]).toBe(3), { timeout: 6_000 });
    await settle(400);

    await openNext(4);
    expect(saved().href).toContain("c4.xhtml");
    expect(saved().progressPercent).toBeGreaterThanOrEqual(0.7);

    await userEvent.keyboard("[[");
    await waitFor(() => expect(topParagraph()?.[0]).toBeLessThan(4), { timeout: 5_000 });
    await settle(900);
    expect(saved().href).toContain("c4.xhtml");
    expect(saved().progressPercent).toBeGreaterThanOrEqual(0.7);
  }, 40_000);
});

describe("EPUB", () => {
  beforeEach(async () => {
    await openEpub();
    await waitFor(() => expect(topParagraph()).toEqual([1, 0]), { timeout: 6_000 });
    await settle(400);
  });

  test("opens another chapter when the book's files sit in a folder", async () => {
    await userEvent.keyboard("]");
    await waitFor(() => expect(topParagraph()?.[0]).toBe(2), { timeout: 5_000 });
  });

  test("opens a chapter on its first line and scrolls back into the one before without a jump", async () => {
    for (const chapter of [2, 3, 4]) {
      await userEvent.keyboard("]");
      await waitFor(() => expect(topParagraph()?.[0]).toBe(chapter), { timeout: 5_000 });
      await settle(900);
      expect(topParagraph()).toEqual([chapter, 0]);
    }

    const place = () => {
      const [chapter, paragraph] = topParagraph()!;
      return chapter * 40 + paragraph;
    };
    let before = place();
    while (before > 2 * 40 + 30) {
      scroller().scrollTop -= 160;
      await settle(60);
      scroller().scrollTop -= 160;
      await settle(300);
      const now = place();
      expect(before - now).toBeGreaterThanOrEqual(0);
      expect(before - now).toBeLessThanOrEqual(8);
      before = now;
    }
  }, 60_000);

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

  test("turns pages with the page keys when the book is laid out in pages", async () => {
    store.settings = { ...store.settings, bookReaderFlow: "paginated" };
    await waitFor(() => expect(scroller()?.scrollWidth).toBeGreaterThan(scroller().clientWidth * 3), { timeout: 5_000 });
    await settle(500);
    const start = scroller().scrollLeft;
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(scroller().scrollLeft).toBeGreaterThan(start + 200));
    await settle(300);
    await userEvent.keyboard("{PageUp}");
    await waitFor(() => expect(scroller().scrollLeft).toBe(start));
  });

  test("reading aloud in page view turns to whole pages, never between two", async () => {
    vi.spyOn(window.speechSynthesis, "speak").mockImplementation(() => {});
    store.settings = { ...store.settings, bookReaderFlow: "paginated" };
    await waitFor(() => expect(scroller()?.scrollWidth).toBeGreaterThan(scroller().clientWidth * 3), { timeout: 5_000 });
    await settle(500);
    await page.getByRole("button", { name: "Reader", exact: true }).click();
    await page.getByRole("button", { name: "Voice", exact: true }).click();
    const voice = page.elementLocator(document.querySelector<HTMLElement>(".reader-settings-popover")!);
    await voice.getByRole("button", { name: "Play reading aloud" }).click();
    const start = scroller().scrollLeft;
    for (let paragraph = 0; paragraph < 12; paragraph += 1) {
      await voice.getByRole("button", { name: "Next paragraph" }).click();
      await settle(60);
      expect(scroller().scrollLeft % scroller().clientWidth).toBe(0);
    }
    expect(scroller().scrollLeft).toBeGreaterThan(start);
    vi.restoreAllMocks();
  });

  test("search in book opens ready to type", async () => {
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByText("Search in book", { exact: true }).click();
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector(".reader-book-search input")));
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
});

describe("PDF", () => {
  const viewer = () => document.querySelector<HTMLElement>(".book-viewer")!;
  const drawn = () => [...viewer().querySelectorAll("canvas")].filter((canvas) => {
    const box = canvas.getBoundingClientRect();
    return box.bottom > 0 && box.top < window.innerHeight;
  });

  /** Where the page under the reading line is, as [page, how far down it]. */
  function readingPlace(): [number, number] {
    const line = viewer().getBoundingClientRect().top + 96;
    for (const wrapper of viewer().querySelectorAll<HTMLElement>(".pdf-page-wrapper")) {
      const box = wrapper.getBoundingClientRect();
      if (box.bottom > line) return [Number(wrapper.dataset.page), (line - box.top) / box.height];
    }
    throw new Error("no page on screen");
  }

  async function openPdf(settings: Partial<typeof store.settings> = {}) {
    file.pdfUrl ||= buildPdf(12);
    openReader({ subtype: "pdf", assetPath: "fixture.pdf", pageCount: 12 }, settings);
    await waitFor(() => {
      expect(drawn().length).toBeGreaterThan(0);
      expect(drawn()[0].getBoundingClientRect().width).toBeGreaterThan(400);
    }, { timeout: 8_000 });
    await settle(400);
  }

  test("scrolls with the page and arrow keys", async () => {
    await openPdf();
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(viewer().scrollTop).toBeGreaterThan(400));
    await settle(300);
    const afterPage = viewer().scrollTop;
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(viewer().scrollTop).toBeGreaterThan(afterPage + 20));
  });

  test("fits scrolled pages to a new window size, on the same passage", async () => {
    await openPdf();
    viewer().scrollTop = viewer().scrollHeight * 0.4;
    await settle(500);
    const [pageBefore, ratioBefore] = readingPlace();

    for (const [width, height] of [[1000, 700], [320, 100], [1000, 700], [1280, 800], [900, 640]]) {
      await page.viewport(width, height);
      await settle(700);
    }
    await waitFor(() => expect(drawn().length).toBeGreaterThan(0));
    for (const canvas of drawn()) {
      const box = canvas.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(900);
      expect(box.width).toBeGreaterThan(700);
    }
    const [pageAfter, ratioAfter] = readingPlace();
    expect(pageAfter).toBe(pageBefore);
    expect(Math.abs(ratioAfter - ratioBefore)).toBeLessThan(0.03);
  });

  test("reads a tall single page to its end before the page keys turn it", async () => {
    await openPdf({ pdfFlowMode: "page", pdfFitMode: "width" });
    const label = () => store.bookProgress[0]?.pageIndex ?? 1;
    const room = viewer().scrollHeight - viewer().clientHeight;
    expect(room).toBeGreaterThan(300);
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(viewer().scrollTop).toBeGreaterThan(200));
    expect(label()).toBe(1);
    await userEvent.keyboard("{End}");
    await waitFor(() => expect(viewer().scrollTop).toBeGreaterThan(room - 2));
    await settle(200);
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(label()).toBe(2), { timeout: 3_000 });
    expect(viewer().scrollTop).toBe(0);
  });

  test("fits a single page to a new window size", async () => {
    await openPdf({ pdfFlowMode: "page", pdfFitMode: "page" });
    const before = drawn()[0].getBoundingClientRect().height;
    await page.viewport(1000, 560);
    await waitFor(() => expect(drawn()[0].getBoundingClientRect().height).toBeLessThan(before - 150), { timeout: 3_000 });
  });
});
