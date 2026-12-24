import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createBookBookmark,
  getBookProgressPrecision,
  isBookFinished,
  isBookInProgress,
  mergeBookProgress,
  resolveFurthestEpubPercent,
  normalizeBookBookmark,
  normalizeBookProgress,
  parseReadiumLocator,
  resolveBookResumeTarget,
  resolveEpubDisplayTarget,
} from "./progress";

describe("normalizeBookProgress", () => {
  it("classifies normalized progress with the shared 98 percent finish threshold", () => {
    expect(isBookInProgress({ progressPercent: 0.3 })).toBe(true);
    expect(isBookInProgress({ progressPercent: 0.98 })).toBe(false);
    expect(isBookFinished({ progressPercent: 0.979 })).toBe(false);
    expect(isBookFinished({ progressPercent: 0.98 })).toBe(true);
    expect(isBookFinished({ progressPercent: 98 })).toBe(true);
  });

  it("keeps EPUB progress fields and backfills optional reader fields", () => {
    expect(normalizeBookProgress({
      bookId: "book-1",
      location: "epubcfi(/6/2)",
      href: "OPS/ch1.xhtml",
      progressPercent: 0.42,
      lastReadAt: 123,
    })).toEqual({
      bookId: "book-1",
      location: "epubcfi(/6/2)",
      href: "OPS/ch1.xhtml",
      progressPercent: 0.42,
      lastReadAt: 123,
      pageIndex: null,
      totalPages: null,
      sectionLabel: null,
      sectionProgression: null,
      renderer: null,
    });
  });

  it("normalizes PDF progress fields", () => {
    expect(normalizeBookProgress({
      bookId: "pdf-1",
      progressPercent: 0.5,
      lastReadAt: 456,
      pageIndex: 12,
      totalPages: 24,
      sectionLabel: "Page 12",
      renderer: "pdf",
    })).toEqual({
      bookId: "pdf-1",
      location: null,
      href: null,
      progressPercent: 0.5,
      lastReadAt: 456,
      pageIndex: 12,
      totalPages: 24,
      sectionLabel: "Page 12",
      sectionProgression: null,
      renderer: "pdf",
    });
  });
});

describe("book bookmarks", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("normalizes persisted bookmark data", () => {
    expect(normalizeBookBookmark({
      bookId: "book-1",
      bookmarkId: "bookmark-1",
      location: "epubcfi(/6/4)",
      href: "OPS/ch2.xhtml",
      progressPercent: 0.8,
      label: "Chapter 2",
      note: "Keep this passage",
      createdAtMs: 700,
      updatedAtMs: 750,
      savedAt: 789,
    })).toEqual({
      bookId: "book-1",
      bookmarkId: "bookmark-1",
      location: "epubcfi(/6/4)",
      href: "OPS/ch2.xhtml",
      pageIndex: null,
      progressPercent: 0.8,
      label: "Chapter 2",
      note: "Keep this passage",
      createdAtMs: 700,
      updatedAtMs: 750,
      savedAt: 789,
    });
  });

  it("assigns a stable compatibility ID to older bookmark rows without one", () => {
    const legacy = {
      bookId: "book-1",
      location: "epubcfi(/6/4)",
      href: "OPS/ch2.xhtml",
      progressPercent: 0.8,
      savedAt: 789,
    };

    expect(normalizeBookBookmark(legacy).bookmarkId).toBe("legacy-789--1-800000");
    expect(normalizeBookBookmark(legacy).bookmarkId).toBe(normalizeBookBookmark(legacy).bookmarkId);
  });

  it("preserves entry labels when creating a bookmark", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);

    const bookmark = createBookBookmark({
      bookId: "pdf-1",
      location: null,
      href: null,
      pageIndex: 5,
      progressPercent: 0.25,
      label: "Page 5",
    });

    expect(bookmark).toMatchObject({
      bookId: "pdf-1",
      location: null,
      href: null,
      pageIndex: 5,
      progressPercent: 0.25,
      bookmarkId: expect.any(String),
      label: "Page 5",
      createdAtMs: 1_700_000_000_000,
      updatedAtMs: 1_700_000_000_000,
      savedAt: 1_700_000_000_000,
    });
  });
});

describe("book progress precedence", () => {
  it("treats EPUB locations as stronger than href-only fallback", () => {
    expect(getBookProgressPrecision(normalizeBookProgress({
      bookId: "book-1",
      location: "epubcfi(/6/2)",
      href: "OPS/ch1.xhtml",
      progressPercent: 0.42,
      lastReadAt: 123,
      renderer: "epub",
    }))).toBe("precise");

    expect(getBookProgressPrecision(normalizeBookProgress({
      bookId: "book-1",
      href: "OPS/ch1.xhtml",
      progressPercent: 0.1,
      lastReadAt: 124,
      renderer: "epub",
    }))).toBe("fallback");
  });

  it("never lets weaker fallback overwrite stronger precise EPUB progress", () => {
    const merged = mergeBookProgress(
      {
        bookId: "book-1",
        location: "epubcfi(/6/2)",
        href: "OPS/ch1.xhtml",
        progressPercent: 0.42,
        lastReadAt: 100,
        sectionLabel: "Chapter 1",
        renderer: "epub",
      },
      {
        bookId: "book-1",
        location: null,
        href: "OPS/ch9.xhtml",
        progressPercent: 0.9,
        lastReadAt: 200,
        sectionLabel: "Chapter 9",
        renderer: "epub",
      },
    );

    expect(merged).toMatchObject({
      location: "epubcfi(/6/2)",
      href: "OPS/ch1.xhtml",
      progressPercent: 0.42,
      sectionLabel: "Chapter 1",
      lastReadAt: 100,
      renderer: "epub",
    });
  });

  it("keeps the furthest position when the book is read again further back", () => {
    const furthest = {
      bookId: "book-1",
      location: "epubcfi(/6/18)",
      href: "OPS/ch9.xhtml",
      progressPercent: 0.9,
      lastReadAt: 100,
      renderer: "epub" as const,
    };
    const back = {
      ...furthest,
      location: "epubcfi(/6/2)",
      href: "OPS/ch1.xhtml",
      progressPercent: 0.1,
      lastReadAt: 200,
    };
    // It was still read just now, which orders the recent lists.
    expect(mergeBookProgress(furthest, back)).toMatchObject({ ...furthest, lastReadAt: 200 });
    expect(mergeBookProgress(back, furthest)).toMatchObject({ ...furthest, lastReadAt: 200 });
  });

  it("lets the later place win when two are equally far, and keeps the last time the book was marked unread", () => {
    const first = { bookId: "book-1", location: "epubcfi(/6/2)", href: "a", progressPercent: 0.3, lastReadAt: 100, resetAt: 50, renderer: "epub" as const };
    const later = { ...first, location: "epubcfi(/6/4)", lastReadAt: 200, resetAt: undefined };
    expect(mergeBookProgress(first, later)).toMatchObject({ location: "epubcfi(/6/4)", lastReadAt: 200, resetAt: 50 });
    expect(mergeBookProgress(later, first)).toMatchObject({ location: "epubcfi(/6/4)", lastReadAt: 200 });
  });

  it("counts how far an EPUB place is by its order in the book, whatever each reader measured", () => {
    const stored = { progressPercent: 0.4 };
    expect(resolveFurthestEpubPercent(null, 0.1, false, null)).toBe(0.1);
    // Reading on from a spot the phone measured as further still counts.
    expect(resolveFurthestEpubPercent(stored, 0.38, true, 1)).toBe(0.4);
    expect(resolveFurthestEpubPercent(stored, 0.45, true, 1)).toBe(0.45);
    // Before the book is indexed the measure is a guess: the place moves on, its percent waits.
    expect(resolveFurthestEpubPercent(stored, 0.9, false, 1)).toBe(0.4);
    expect(resolveFurthestEpubPercent(stored, 0.9, false, -1)).toBeNull();
    expect(resolveFurthestEpubPercent(stored, 0.41, true, -1)).toBeNull();
    // Without a common order only an exact measure further on counts.
    expect(resolveFurthestEpubPercent(stored, 0.5, true, null)).toBe(0.5);
    expect(resolveFurthestEpubPercent(stored, 0.5, false, null)).toBeNull();
    expect(resolveFurthestEpubPercent(stored, 0.3, true, null)).toBeNull();
  });

  it("promotes fallback EPUB progress to precise progress when a location arrives", () => {
    const merged = mergeBookProgress(
      {
        bookId: "book-1",
        location: null,
        href: "OPS/ch4.xhtml",
        progressPercent: 0.25,
        lastReadAt: 100,
        sectionLabel: "Chapter 4",
        renderer: "epub",
      },
      {
        bookId: "book-1",
        location: "epubcfi(/6/18)",
        href: null,
        progressPercent: 0.31,
        lastReadAt: 150,
        sectionLabel: null,
        renderer: "epub",
      },
    );

    expect(merged).toMatchObject({
      location: "epubcfi(/6/18)",
      href: "OPS/ch4.xhtml",
      progressPercent: 0.31,
      sectionLabel: "Chapter 4",
      lastReadAt: 150,
      renderer: "epub",
    });
  });

  it("reads the chapter and depth from a position saved on the phone", () => {
    const location = JSON.stringify({
      href: "OEBPS/ch3.xhtml",
      type: "application/xhtml+xml",
      title: "Capitulo 3",
      locations: { progression: 0.132, position: 21, totalProgression: 0.74 },
    });
    expect(parseReadiumLocator(location)).toEqual({ href: "OEBPS/ch3.xhtml", progression: 0.132 });
    expect(resolveBookResumeTarget({
      bookId: "book-1",
      location,
      href: null,
      progressPercent: 0.74,
      lastReadAt: 123,
      renderer: "epub",
    })).toBe("OEBPS/ch3.xhtml");
    expect(parseReadiumLocator(JSON.stringify({ href: "c1.xhtml", locations: { fragments: ["note-2"] } })))
      .toEqual({ href: "c1.xhtml#note-2", progression: null });
    expect(parseReadiumLocator("epubcfi(/6/2)")).toBeNull();
    expect(parseReadiumLocator("{not json")).toBeNull();
  });

  it("opens a position an older desktop build wrapped for sync at its exact CFI", () => {
    expect(resolveBookResumeTarget({
      bookId: "book-1",
      location: JSON.stringify({ cfi: "epubcfi(/6/8!/4/2)", href: "OPS/ch2.xhtml", progression: 0.3 }),
      href: "OPS/ch2.xhtml",
      progressPercent: 0.3,
      lastReadAt: 123,
      renderer: "epub",
    })).toBe("epubcfi(/6/8!/4/2)");
  });

  it("opens a phone locator with a CFI in its chapter at the CFI, and one with a stale CFI in its own chapter", () => {
    const hrefs = ["Text/c2.xhtml", "Text/c5.xhtml"];
    const sections = new Map(hrefs.map((href) => [href, { href }]));
    const spine = {
      spineItems: hrefs.map((href) => ({ href })),
      get: (target: string) => target.startsWith("epubcfi(/6/4!") ? sections.get("Text/c2.xhtml")
        : target.startsWith("epubcfi(/6/10!") ? sections.get("Text/c5.xhtml")
        : sections.get(target.split("#")[0]) ?? null,
    };
    const progress = (epubcfi: string) => ({
      bookId: "book-1",
      location: JSON.stringify({
        href: "OEBPS/Text/c5.xhtml",
        type: "application/xhtml+xml",
        locations: { epubcfi, fragments: ["p7"], position: 12, progression: 0.3, totalProgression: 0.55 },
      }),
      href: "OEBPS/Text/c5.xhtml",
      progressPercent: 0.55,
      lastReadAt: 500,
      renderer: "epub" as const,
    });

    expect(resolveBookResumeTarget(progress("epubcfi(/6/10!/4/2/6)"), spine)).toBe("epubcfi(/6/10!/4/2/6)");
    expect(resolveBookResumeTarget(progress("epubcfi(/6/4!/4/2/6)"), spine)).toBe("OEBPS/Text/c5.xhtml#p7");
    expect(parseReadiumLocator(progress("epubcfi(/6/4!/4/2/6)").location)?.progression).toBe(0.3);
  });

  it("falls back to the independent chapter if the saved JSON locator is damaged", () => {
    const saved = normalizeBookProgress({
      bookId: "book-1",
      location: "  {invalid-json",
      href: "OPS/Text/chap3.xhtml#p7",
    });
    expect(resolveBookResumeTarget(saved)).toBe(saved.href);
    expect(resolveBookResumeTarget({ ...saved, href: null })).toBeNull();
  });

  it("keeps how far into the section a position is", () => {
    expect(normalizeBookProgress({ bookId: "b", sectionProgression: 0.4 }).sectionProgression).toBe(0.4);
    expect(normalizeBookProgress({ bookId: "b", sectionProgression: 3 }).sectionProgression).toBe(1);
    expect(normalizeBookProgress({ bookId: "b" }).sectionProgression).toBeNull();
  });

  it("prefers the precise resume target when both precise and fallback values exist", () => {
    expect(resolveBookResumeTarget({
      bookId: "book-1",
      location: "epubcfi(/6/8)",
      href: "OPS/ch2.xhtml",
      progressPercent: 0.2,
      lastReadAt: 123,
      renderer: "epub",
    })).toBe("epubcfi(/6/8)");

    expect(resolveBookResumeTarget({
      bookId: "book-2",
      location: null,
      href: "OPS/ch3.xhtml",
      progressPercent: 0.3,
      lastReadAt: 123,
      renderer: "epub",
    })).toBe("OPS/ch3.xhtml");

    expect(resolveBookResumeTarget({
      bookId: "book-3",
      location: null,
      href: null,
      progressPercent: 0,
      lastReadAt: 0,
      renderer: "epub",
    })).toBeNull();
  });

  it("turns the zip path of a section into the href epub.js knows", () => {
    const hrefs = ["c1.xhtml", "c2.xhtml", "Text/notes.xhtml"];
    const spine = {
      spineItems: hrefs.map((href) => ({ href })),
      get: (target: string) => hrefs.includes(target.split("#")[0]) ? {} : null,
    };

    expect(resolveEpubDisplayTarget(spine, "OEBPS/c2.xhtml")).toBe("c2.xhtml");
    expect(resolveEpubDisplayTarget(spine, "OEBPS/c2.xhtml#part")).toBe("c2.xhtml#part");
    expect(resolveEpubDisplayTarget(spine, "OEBPS/Text/notes.xhtml")).toBe("Text/notes.xhtml");
    expect(resolveEpubDisplayTarget(spine, "c1.xhtml")).toBe("c1.xhtml");
    expect(resolveEpubDisplayTarget(spine, "epubcfi(/6/4!/4/2)")).toBe("epubcfi(/6/4!/4/2)");
    expect(resolveEpubDisplayTarget(spine, "OEBPS/missing.xhtml")).toBeUndefined();
    expect(resolveEpubDisplayTarget(spine, null)).toBeUndefined();
  });

  it("keeps the strongest persisted progress across a serialize/hydrate roundtrip", () => {
    const persisted = normalizeBookProgress(JSON.parse(JSON.stringify(mergeBookProgress(
      {
        bookId: "book-1",
        location: null,
        href: "OPS/ch4.xhtml",
        progressPercent: 0.25,
        lastReadAt: 100,
        sectionLabel: "Chapter 4",
        renderer: "epub",
      },
      {
        bookId: "book-1",
        location: "epubcfi(/6/18)",
        href: "OPS/ch4.xhtml",
        progressPercent: 0.31,
        lastReadAt: 150,
        sectionLabel: "Chapter 4",
        renderer: "epub",
      },
    ))));

    const mergedAfterHydration = mergeBookProgress(persisted, {
      bookId: "book-1",
      location: null,
      href: "OPS/ch9.xhtml",
      progressPercent: 0.9,
      lastReadAt: 200,
      sectionLabel: "Chapter 9",
      renderer: "epub",
    });

    expect(persisted).toMatchObject({
      location: "epubcfi(/6/18)",
      href: "OPS/ch4.xhtml",
      progressPercent: 0.31,
      sectionLabel: "Chapter 4",
    });
    expect(mergedAfterHydration).toMatchObject({
      location: "epubcfi(/6/18)",
      href: "OPS/ch4.xhtml",
      progressPercent: 0.31,
      sectionLabel: "Chapter 4",
      lastReadAt: 150,
    });
  });
});
