/// <reference types="@vitest/browser/matchers" />
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { DEFAULT_SETTINGS, store } from "../../store/state.svelte";
import {
  buildNovelDetailRecordFromLibrary,
  reloadNovelLibraryState,
  resetNovelLibraryStateCacheForTests,
  updateNovelReadingProgress,
} from "../../lib/novels/libraryState";
import type { PersistedNovelLibraryState } from "../../lib/novels/domain";
import { createNovelReaderPreparation, prepareNovelReaderForRestore, registerNovelReaderPreparation, type NovelReaderPreparation } from "../../lib/reader/restorePreparation";
import { PROSE_READER_PALETTES } from "../../lib/reader/prosePalette";
import JSZip from "jszip";
import { createProductionRestoreWorkflow } from "../../lib/backup/productionRestoreWorkflow";
import { setNovelReaderRelay, type NovelReaderChange } from "../../lib/novels/readerData";

const { disk, readChapter } = vi.hoisted(() => ({
  disk: { state: null as any, failNextSave: false, failures: 0, writes: 0, pending: null as Promise<void> | null, reads: 0, pendingFirstRead: null as Promise<void> | null, firstReadMissing: false, pendingFirstWrite: null as Promise<void> | null },
  readChapter: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args: any) => {
    if (command === "restore_session_admit") return "reader-fixture-session";
    if (command === "read_novel_repository_state") return JSON.stringify({ version: 1, repositories: [{ id: "novel-repo:https%3A%2F%2Fraw.githubusercontent.com%2FLNReader%2Flnreader-plugins%2Fplugins%2F.dist%2Fplugins.min.json", name: "Fixture", url: "https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/.dist/plugins.min.json", normalizedUrl: "https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/.dist/plugins.min.json", enabled: true, trustState: "trusted" }], catalogEntries: [], installedPlugins: [{ repositoryId: "novel-repo:https%3A%2F%2Fraw.githubusercontent.com%2FLNReader%2Flnreader-plugins%2Fplugins%2F.dist%2Fplugins.min.json", pluginId: "fixture", version: "1", artifactPath: "fixture.js", enabled: true }] });
    if (command === "read_novel_library_state") {
      disk.reads++;
      if (disk.reads === 1 && disk.pendingFirstRead) await disk.pendingFirstRead;
      if (disk.reads === 1 && disk.firstReadMissing) return null;
      return JSON.stringify(disk.state);
    }
    if (command === "write_novel_library_state") {
      disk.writes++;
      if (disk.writes === 1 && disk.pendingFirstWrite) await disk.pendingFirstWrite;
      if (disk.pending) await disk.pending;
      if (disk.failNextSave) { disk.failNextSave = false; disk.failures++; throw new Error("Disk temporarily unavailable"); }
      disk.state = JSON.parse(args.contents);
    }
    return null;
  }), convertFileSrc: (path: string) => path,
}));
vi.mock("../../lib/novels/sources", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/novels/sources")>(),
  readInstalledNovelChapter: readChapter,
  loadInstalledNovelSources: async () => [],
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {}, close: vi.fn() }),
  availableMonitors: async () => [],
  currentMonitor: async () => null,
}));
vi.mock("../../lib/novels/offlineChapters", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/novels/offlineChapters")>(),
  loadCachedNovelChapter: async () => null,
  saveCachedNovelChapter: async () => {},
}));
vi.mock("../../lib/discord", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/discord")>(),
  setGenericReading: vi.fn(async () => {}),
  setTtsPresence: vi.fn(async () => {}),
}));
const { openDetached } = vi.hoisted(() => ({ openDetached: vi.fn() }));
vi.mock("../../lib/reader/detachedReaderHost", () => ({ openDetachedReader: openDetached }));

import NovelReader from "./NovelReader.svelte";
import NovelDetail from "../pages/NovelDetail.svelte";
const content = Array.from({ length: 80 }, (_, index) => `<p>Reading paragraph ${index}. A quiet afternoon in the library.</p>`).join("");

// The chapter's text sits between the two chapter edges, and reading progress is measured over the text alone.
function chapterTextRange(viewer: HTMLElement) {
  const start = viewer.querySelector<HTMLElement>(".chapter-edge--start")?.offsetHeight ?? 0;
  const end = viewer.querySelector<HTMLElement>(".chapter-edge--end")?.offsetHeight ?? 0;
  return { start, length: viewer.scrollHeight - viewer.clientHeight - start - end };
}

async function scrollTo(viewer: HTMLElement, fraction: number) {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const { start, length } = chapterTextRange(viewer);
  viewer.scrollTop = start + length * fraction;
  await fireEvent.scroll(viewer);
}

describe("novel reader progress lifecycle", () => {
  beforeEach(() => {
    (window as any).__TAURI_INTERNALS__ = {};
    resetNovelLibraryStateCacheForTests();
    disk.failNextSave = false;
    disk.failures = 0;
    disk.writes = 0;
    disk.pending = null;
    disk.reads = 0;
    disk.pendingFirstRead = null;
    disk.firstReadMissing = false;
    disk.pendingFirstWrite = null;
    localStorage.removeItem("epigraph-novels-library-state");
    disk.state = {
      version: 1, scopeKey: "profile:test", updatedAtMs: 1,
      entries: [{ id: "novel", title: "Reading fixture", author: null, description: null, coverUrl: null, path: "/novel", status: "ONGOING", tags: [],
        source: { sourceId: "fixture", sourceName: "Fixture", pluginId: "fixture", pluginName: "Fixture", repositoryUrl: null }, chapterCount: 2, addedAt: 1, updatedAt: 1 }],
      chapters: [0, 1].map((index) => ({ id: `chapter-${index}`, novelId: "novel", path: `/chapter-${index}`, title: `Chapter ${index + 1}`, order: index, releaseTime: null, unread: true })),
      progress: [], bookmarks: [], history: [],
    } satisfies PersistedNovelLibraryState;
    readChapter.mockReset();
    readChapter.mockResolvedValue({ content });
    store.settings = { ...DEFAULT_SETTINGS, discordRpc: false };
    store.runtimeResolvedLocalProfileId = "test";
    store.activeNovelDetail = null;
    store.activeNovelReader = { novelId: "novel", chapterId: "chapter-0", chapterPath: "/chapter-0", chapterTitle: "Chapter 1", sourceId: "fixture" };
  });
  afterEach(() => {
    cleanup();
    store.activeNovelDetail = null;
    store.activeNovelReader = null;
    delete (window as any).__TAURI_INTERNALS__;
  });

  function seedDetailWithUnreadGap() {
    const state: PersistedNovelLibraryState = disk.state;
    state.chapters = [107, 147, 148].map((chapterNumber, order) => ({
      ...state.chapters[0]!,
      id: `chapter-${chapterNumber}`,
      path: `/${chapterNumber}`,
      title: `Chapter ${chapterNumber}`,
      chapterNumber,
      order,
      unread: chapterNumber !== 147,
      progress: chapterNumber === 148 ? 0.85 : 1,
    }));
    store.activeNovelDetail = { novel: buildNovelDetailRecordFromLibrary(state.entries[0]!, state.chapters), inLibrary: true };
    store.activeNovelReader = null;
    return state;
  }

  /** The detail page's continue ribbon: the chapter on its line, then "Continue reading". */
  async function continueRibbonAt(chapter: string) {
    await waitFor(() => expect(document.querySelector(".ep-rib__at")?.textContent).toContain(chapter));
    return screen.getByRole("button", { name: "Continue reading" });
  }

  test("refreshes the Continue button and opens the latest position after sync", async () => {
    const seeded = seedDetailWithUnreadGap();
    // Nothing past chapter 107 was read here until the other device got to 148.
    const state = {
      ...seeded,
      chapters: seeded.chapters.map((chapter) => ({ ...chapter, unread: true, progress: undefined })),
    };
    disk.state = updateNovelReadingProgress(state, {
      novelId: "novel", chapterId: "chapter-107", chapterTitle: "Chapter 107", chapterProgress: 0.4, updatedAt: 2,
    });
    render(NovelDetail);
    await continueRibbonAt("Chapter 107");

    disk.state = updateNovelReadingProgress(disk.state, {
      novelId: "novel", chapterId: "chapter-148", chapterTitle: "Chapter 148", chapterProgress: 0.85, updatedAt: 3,
    });
    await reloadNovelLibraryState({ profileId: "test" });
    store.bumpContentSetupVersion();

    await fireEvent.click(await continueRibbonAt("Chapter 148"));
    expect(store.activeNovelReader?.chapterId).toBe("chapter-148");
  });

  test("resumes from synced partial chapter progress past an earlier unread gap", async () => {
    seedDetailWithUnreadGap();
    const detail = render(NovelDetail);
    await fireEvent.click(await continueRibbonAt("Chapter 148"));
    expect(store.activeNovelReader?.chapterId).toBe("chapter-148");
    detail.unmount();

    const { container } = render(NovelReader);
    await waitFor(() => {
      const viewer = container.querySelector<HTMLElement>(".novel-viewer");
      expect(viewer?.scrollTop).toBeGreaterThan(0);
      const { start, length } = chapterTextRange(viewer!);
      expect((viewer!.scrollTop - start) / length).toBeCloseTo(0.85, 2);
    });
  });

  async function openFontMenu() {
    await fireEvent.click(screen.getByTitle("Settings"));
    expect(screen.getByRole("button", { name: "Text", pressed: true })).toBeVisible();
    return screen.getByRole<HTMLSelectElement>("combobox", { name: "Font" });
  }

  test.each(["nocturne", "light"])("uses the %s app theme for font menu options", async (theme) => {
    const root = document.documentElement;
    const previousTheme = root.dataset.theme;
    root.dataset.theme = theme;
    try {
      render(NovelReader);
      const select = await openFontMenu();
      const option = getComputedStyle(select.options[0]);
      const swatch = document.createElement("span");
      swatch.style.backgroundColor = "var(--color-reader-panel-source)";
      select.before(swatch);
      expect(option.backgroundColor).toBe(getComputedStyle(swatch).backgroundColor);
      expect(option.color).toBe(getComputedStyle(select).color);
    } finally {
      if (previousTheme === undefined) delete root.dataset.theme;
      else root.dataset.theme = previousTheme;
    }
  });

  test("preloads only once at the chosen threshold and advances only past the end screen", async () => {
    store.settings.novelAutoNextChapter = true;
    store.settings.novelLoadNextAt = 90;
    const { container } = render(NovelReader);
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    await waitFor(() => expect(viewer.scrollTop).toBeGreaterThan(0));
    await scrollTo(viewer, 0.85);
    expect(readChapter).toHaveBeenCalledTimes(1);
    await scrollTo(viewer, 0.92);
    await scrollTo(viewer, 0.96);
    await waitFor(() => expect(readChapter).toHaveBeenCalledTimes(2));
    expect(store.activeNovelReader?.chapterId).toBe("chapter-0");
    viewer.scrollTop = viewer.scrollHeight;
    await fireEvent.scroll(viewer);
    await waitFor(() => expect(store.activeNovelReader?.chapterId).toBe("chapter-1"));
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    expect(readChapter).toHaveBeenCalledTimes(2);
  });

  test("applies a new font choice to the current chapter", async () => {
    const { container } = render(NovelReader);
    const select = await openFontMenu();
    const cambria = screen.getByRole<HTMLOptionElement>("option", { name: "Cambria" });
    await fireEvent.change(select, { target: { value: cambria.value } });

    expect(store.settings.proseReaderFontFamily).toBe(cambria.value);
    const font = container.querySelector(".rp-type .rp-pick")!.getBoundingClientRect();
    const size = container.querySelector(".rp-type .rp-num")!.getBoundingClientRect();
    expect(font.width).toBeGreaterThan(0);
    expect(font.right).toBeLessThanOrEqual(size.left);
    expect(Math.abs((font.top + font.bottom - size.top - size.bottom) / 2)).toBeLessThan(1);
    await waitFor(() => {
      const article = container.querySelector("article");
      expect(article && getComputedStyle(article).fontFamily).toContain("Cambria");
    });
  });

  test.each(["light", "nocturne", "dark"])("uses the selected reading colors inside the %s app theme", async (theme) => {
    document.documentElement.dataset.theme = theme;
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    const article = container.querySelector("article")!;
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    const cssColor = (value: string) => {
      const probe = document.createElement("span");
      probe.style.color = value;
      document.body.append(probe);
      const result = getComputedStyle(probe).color;
      probe.remove();
      return result;
    };
    for (const palette of ["nocturne", "light", "sepia"] as const) {
      store.settings.proseReaderTheme = palette;
      const expectedBackground = cssColor(PROSE_READER_PALETTES[palette].surface);
      const expectedText = cssColor(PROSE_READER_PALETTES[palette].text);
      await waitFor(() => {
        expect(getComputedStyle(viewer).backgroundColor).toBe(expectedBackground);
        expect(getComputedStyle(article).color).toBe(expectedText);
        expect(getComputedStyle(viewer).color).toBe(expectedText);
      });
    }
    store.settings.proseReaderTheme = "nocturne";
    store.settings.proseReaderTextColor = "#203040";
    store.settings.proseReaderBackgroundColor = "#f0e0d0";
    await waitFor(() => {
      expect(getComputedStyle(viewer).backgroundColor).toBe("rgb(240, 224, 208)");
      expect(getComputedStyle(article).color).toBe("rgb(32, 48, 64)");
    });
    expect(disk.state.progress).toEqual([]);
    expect(disk.state.chapters.every((chapter: { unread: boolean }) => chapter.unread)).toBe(true);
  });

  test("custom colors belong to Nocturne, and another theme keeps its own", async () => {
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    const article = container.querySelector("article")!;
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    store.settings.proseReaderTheme = "light";
    store.settings.proseReaderTextColor = "#203040";
    store.settings.proseReaderBackgroundColor = "#f0e0d0";

    await waitFor(() => {
      expect(getComputedStyle(article).color).toBe("rgb(25, 21, 29)");
      expect(getComputedStyle(viewer).backgroundColor).toBe("rgb(248, 244, 236)");
    });

    store.settings.novelCustomColors = true;
    await Promise.resolve();
    expect(getComputedStyle(article).color).toBe("rgb(25, 21, 29)");

    store.settings.proseReaderTheme = "nocturne";
    await waitFor(() => {
      expect(getComputedStyle(article).color).toBe("rgb(32, 48, 64)");
      expect(getComputedStyle(viewer).backgroundColor).toBe("rgb(240, 224, 208)");
    });

    store.settings.novelCustomColors = false;
    await waitFor(() => {
      expect(getComputedStyle(article).color).not.toBe("rgb(32, 48, 64)");
      expect(getComputedStyle(viewer).backgroundColor).not.toBe("rgb(240, 224, 208)");
    });
  });

  test("applies and removes the novel color filter and custom tint", async () => {
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    // The paper changes with the text, so an inverted page stays readable.
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    const tint = () => container.querySelector<HTMLElement>(".novel-tint");
    expect(getComputedStyle(viewer).filter).toBe("none");
    expect(tint()).toBeNull();

    store.settings.novelColorFilter = "gray";
    store.settings.novelCustomTint = true;
    store.settings.novelCustomTintColor = "#E8A23C";
    store.settings.novelCustomTintOpacity = 0.4;
    store.settings.novelCustomTintBlend = "multiply";
    await waitFor(() => {
      expect(getComputedStyle(viewer).filter).toBe("grayscale(1)");
      expect(getComputedStyle(tint()!).backgroundColor).toBe("rgb(232, 162, 60)");
      expect(getComputedStyle(tint()!).opacity).toBe("0.4");
      expect(getComputedStyle(tint()!).mixBlendMode).toBe("multiply");
    });
    // Covers the page without catching its clicks.
    expect(getComputedStyle(tint()!).pointerEvents).toBe("none");
    expect(tint()!.getBoundingClientRect().height).toBe(viewer.getBoundingClientRect().height);

    store.settings.novelColorFilter = "off";
    store.settings.novelCustomTint = false;
    await waitFor(() => {
      expect(getComputedStyle(viewer).filter).toBe("none");
      expect(tint()).toBeNull();
    });
  });

  test("lets source fonts through by default and can force the selected novel font", async () => {
    readChapter.mockResolvedValue({ content: '<p style="font-family: \'Courier New\'">Source font fixture</p>' });
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Source font fixture"));
    const article = container.querySelector<HTMLElement>("article")!;
    const paragraph = article.querySelector<HTMLElement>("p")!;
    store.settings.proseReaderFontFamily = "Georgia, serif";

    await waitFor(() => expect(getComputedStyle(paragraph).fontFamily).toContain("Courier New"));
    store.settings.novelSourceFonts = false;
    await waitFor(() => expect(getComputedStyle(paragraph).fontFamily).toContain("Georgia"));
    store.settings.novelSourceFonts = true;
    await waitFor(() => expect(getComputedStyle(paragraph).fontFamily).toContain("Courier New"));
  });

  test("does not mark the next chapter as read while its content is loading", async () => {
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    await scrollTo(viewer, 0.4);
    await waitFor(() => expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.2, 1));
    let finishLoad!: (value: { content: string }) => void;
    readChapter.mockImplementationOnce(() => new Promise((resolve) => { finishLoad = resolve; }));
    await fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
    await waitFor(() => expect(finishLoad).toBeTypeOf("function"));
    await fireEvent.scroll(viewer);
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(disk.state.chapters[1].unread).toBe(true);
    finishLoad({ content });
  });

  test("scrolling past a chapter end completes it and advances without clicking next", async () => {
    const { viewer } = await mountedReader();
    // the seam under the text is part of the chapter's end: only its very bottom moves on
    await scrollTo(viewer, 0.995);
    await fireEvent.wheel(viewer, { deltaY: 120 });
    expect(store.activeNovelReader?.chapterId).toBe("chapter-0");
    viewer.scrollTop = viewer.scrollHeight;
    await fireEvent.wheel(viewer, { deltaY: 120 });
    await waitFor(() => expect(store.activeNovelReader?.chapterId).toBe("chapter-1"));
    expect(disk.state.chapters.find((chapter: { id: string }) => chapter.id === "chapter-0")?.unread).toBe(false);
    await waitFor(() => expect(document.querySelector(".center-overlay")).toBeNull());
    await scrollTo(viewer, 0);
    viewer.scrollTop = 0;
    await fireEvent.wheel(viewer, { deltaY: -120 });
    await waitFor(() => expect(store.activeNovelReader?.chapterId).toBe("chapter-0"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(store.activeNovelReader?.chapterId).toBe("chapter-0");
  });

  test("does not auto-advance a short chapter that has no scrollable range", async () => {
    readChapter.mockResolvedValueOnce({ content: "<p>Short chapter</p>" });
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Short chapter"));
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    await fireEvent.wheel(viewer, { deltaY: 120 });
    viewer.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(store.activeNovelReader?.chapterId).toBe("chapter-0");
  });

  test("marks a chapter that fits on screen read when it opens, unless that is turned off", async () => {
    readChapter.mockResolvedValue({ content: "<p>Short chapter</p>" });
    const first = render(NovelReader);
    await waitFor(() => expect(disk.state.chapters[0].unread).toBe(false));
    first.unmount();
    resetNovelLibraryStateCacheForTests();
    disk.state.chapters[0].unread = true;
    disk.state.progress = [];
    disk.state.history = [];
    store.settings = { ...store.settings, novelMarkShortRead: false };
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Short chapter"));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(disk.state.chapters[0].unread).toBe(true);
  });

  test("cleans the chapter text as set: long paragraphs, stylized letters, images", async () => {
    const long = Array.from({ length: 30 }, (_, index) => `Sentence number ${index} has a few more words in it.`).join(" ");
    readChapter.mockResolvedValue({ content: `<p>${long}</p><p>𝓕𝓪𝓷𝓬𝔂 ｔｅｘｔ</p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="art">` });
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Fancy text"));
    const article = () => container.querySelector<HTMLElement>("article")!;
    expect(article().querySelectorAll("p")).toHaveLength(2);
    expect(article().querySelector("img")).not.toBeNull();
    store.settings = { ...store.settings, novelSplitParagraphs: true, novelSplitAfter: 100, novelBlockImages: true, novelPlainLetters: false };
    await waitFor(() => expect(article().querySelectorAll("p").length).toBeGreaterThan(2));
    expect(article().querySelector("img")).toBeNull();
    expect(article().textContent).toContain("𝓕𝓪𝓷𝓬𝔂");
  });

  test("next chapter passes over read chapters and other copies of the same chapter when set", async () => {
    disk.state.chapters = [1, 2, 2, 3].map((chapterNumber, order) => ({
      id: `chapter-${order}`, novelId: "novel", path: `/chapter-${order}`, title: `Chapter ${chapterNumber}`,
      chapterNumber, order, releaseTime: null, unread: order !== 3,
    }));
    disk.state.chapters.push({ id: "chapter-4", novelId: "novel", path: "/chapter-4", title: "Chapter 4", chapterNumber: 4, order: 4, releaseTime: null, unread: true });
    disk.state.entries[0].chapterCount = 5;
    store.activeNovelReader = { novelId: "novel", chapterId: "chapter-1", chapterPath: "/chapter-1", chapterTitle: "Chapter 2", sourceId: "fixture" };
    store.settings = { ...store.settings, novelSkipRead: true };
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    await fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
    await waitFor(() => expect(store.activeNovelReader?.chapterId).toBe("chapter-4"));
  });

  test("restores a chapter position from the latest history when aggregate progress has no locator", async () => {
    disk.state.progress = [{
      novelId: "novel",
      chapterId: "chapter-1",
      chapterTitle: "Chapter 2",
      progressPercent: 0.75,
      locator: "scroll:chapter-1:0.500000",
      updatedAt: 4,
    }];
    disk.state.history = [{
      novelId: "novel",
      chapterId: "chapter-0",
      chapterTitle: "Chapter 1",
      locator: "scroll:chapter-0:0.400000",
      readAt: 3,
    }];
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    await waitFor(() => expect(viewer.scrollTop).toBeGreaterThan(0));
  });

  test("keeps what sync wrote to the library while the chapter was open", async () => {
    const { container } = render(NovelReader);
    await screen.findByText("Reading paragraph 0. A quiet afternoon in the library.");
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;

    disk.state = {
      ...disk.state,
      entries: [...disk.state.entries, { ...disk.state.entries[0], id: "from-phone", title: "Added on the phone", path: "/from-phone" }],
      bookmarks: [{ novelId: "novel", chapterId: "chapter-1", chapterTitle: "Chapter 2", locator: "chapter-1", label: null, savedAt: 5 }],
    };
    await reloadNovelLibraryState({ profileId: "test" });

    await scrollTo(viewer, 0.5);
    await waitFor(() => expect(disk.state.progress).toHaveLength(1), { timeout: 3000 });
    expect(disk.state.entries.map((entry: { id: string }) => entry.id)).toEqual(["novel", "from-phone"]);
    expect(disk.state.bookmarks).toHaveLength(1);
  });

  test("recovers a failed save and persists subsequent reading", async () => {
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    disk.failNextSave = true;
    await scrollTo(viewer, 0.3);
    await waitFor(() => expect(disk.failures).toBe(1));
    await scrollTo(viewer, 0.6);
    await waitFor(() => expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.3, 1));
    expect(disk.state.chapters[0].unread).toBe(true);
  });

  test("scrolls the chapter with the keyboard as soon as it opens", async () => {
    const { container } = render(NovelReader);
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    const viewer = container.querySelector<HTMLElement>(".novel-viewer")!;
    expect(document.activeElement).toBe(viewer);
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(viewer.scrollTop).toBeGreaterThan(0));
    const afterPageDown = viewer.scrollTop;
    await userEvent.keyboard(" ");
    await waitFor(() => expect(viewer.scrollTop).toBeGreaterThan(afterPageDown));
  });

  async function mountedReader() {
    const result = render(NovelReader);
    await waitFor(() => expect(result.container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    return { ...result, viewer: result.container.querySelector<HTMLElement>(".novel-viewer")! };
  }

  test("restore preparation drains queued progress, coalesces calls, and closes before authorizing restore", async () => {
    const { component, viewer } = await mountedReader();
    let release!: () => void;
    disk.pending = new Promise<void>((resolve) => { release = resolve; });
    await scrollTo(viewer, 0.3);
    await waitFor(() => expect(disk.writes).toBe(1));
    await scrollTo(viewer, 0.6);
    let authorized = false;
    const first = component.prepareNovelReaderForRestore();
    const second = component.prepareNovelReaderForRestore();
    void first.then((result: { ok: boolean }) => { authorized = result.ok; });
    await scrollTo(viewer, 0.9);
    expect(authorized).toBe(false);
    expect(store.activeNovelReader).not.toBeNull();
    release();
    expect(await first).toEqual({ ok: true });
    expect(await second).toEqual({ ok: true });
    expect(store.activeNovelReader).toBeNull();
    expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.3, 1);
    const writes = disk.writes;
    expect(await component.prepareNovelReaderForRestore()).toEqual({ ok: true });
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(disk.writes).toBe(writes);
    expect(writes).toBe(2);
  });

  test("restore preparation refuses a failed persistence boundary and retains reader state for retry", async () => {
    const { component, viewer } = await mountedReader();
    await scrollTo(viewer, 0.4);
    disk.failNextSave = true;
    expect(await component.prepareNovelReaderForRestore()).toMatchObject({ ok: false, code: "RESTORE_REFUSED_READER_NOT_FLUSHED" });
    expect(store.activeNovelReader).not.toBeNull();
    expect(await component.prepareNovelReaderForRestore()).toEqual({ ok: true });
    expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.2, 1);
  });

  test("opens the chapter in its own window after saving progress, then closes the docked reader", async () => {
    let progressWhenOpened: number | undefined;
    openDetached.mockReset();
    openDetached.mockImplementation(async () => { progressWhenOpened = disk.state.progress[0]?.progressPercent; });
    const { viewer } = await mountedReader();
    await scrollTo(viewer, 0.6);
    await fireEvent.click(screen.getByRole("button", { name: "More" }));
    await fireEvent.click(screen.getByRole("button", { name: "Open in a new window" }));
    await waitFor(() => expect(store.activeNovelReader).toBeNull());
    expect(openDetached).toHaveBeenCalledOnce();
    expect(openDetached).toHaveBeenCalledWith({
      kind: "novel",
      reader: { novelId: "novel", chapterId: "chapter-0", chapterPath: "/chapter-0", chapterTitle: "Chapter 1", sourceId: "fixture" },
      detail: null,
    }, "Reading fixture - Chapter 1");
    expect(progressWhenOpened).toBeCloseTo(0.3, 1);
  });

  test("inside a detached window, chapters and reading changes go through the main window", async () => {
    const original = `${location.pathname}${location.search}${location.hash}`;
    history.replaceState(history.state, "", `${location.pathname}${location.search ? `${location.search}&` : "?"}detachedReader=1${location.hash}`);
    const saveChanges = vi.fn(async (_scope: unknown, _changes: NovelReaderChange[]) => null);
    const loadChapter = vi.fn(async () => content);
    setNovelReaderRelay({ loadChapter, saveChanges });
    try {
      const { container, viewer } = await mountedReader();
      expect(screen.queryByTitle("Open in a new window")).toBeNull();
      await scrollTo(viewer, 0.6);
      await fireEvent.click(screen.getByRole("button", { name: "More" }));
      await fireEvent.click(screen.getByRole("button", { name: "Bookmark chapter" }));
      await waitFor(() => expect(saveChanges).toHaveBeenCalled());
      await fireEvent.click(container.querySelector(".reader-back-link")!);
      await waitFor(() => expect(store.activeNovelReader).toBeNull());

      const changes = saveChanges.mock.calls.flatMap(([, list]) => list);
      const progress = changes.filter((change) => change.kind === "progress");
      expect(progress.at(-1)).toMatchObject({ novelId: "novel", chapterId: "chapter-0", completed: false });
      expect(progress.at(-1)?.kind === "progress" && progress.at(-1)?.chapterProgress).toBeCloseTo(0.6, 1);
      expect(changes).toContainEqual({ kind: "bookmark", novelId: "novel", chapterId: "chapter-0", chapterTitle: "Chapter 1", locator: "chapter-0", bookmarked: true });
      expect(loadChapter).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ chapterId: "chapter-0", sourceId: "fixture" }));
      expect(readChapter).not.toHaveBeenCalled();
      expect(disk.writes).toBe(0);
    } finally {
      setNovelReaderRelay(null);
      history.replaceState(history.state, "", original);
    }
  });

  test("a detached novel can change chapters and close when progress relay rejects", async () => {
    const original = `${location.pathname}${location.search}${location.hash}`;
    history.replaceState(history.state, "", `${location.pathname}${location.search ? `${location.search}&` : "?"}detachedReader=1${location.hash}`);
    const saveChanges = vi.fn(async (_scope: unknown, _changes: NovelReaderChange[]) => { throw new Error("main window unavailable"); });
    setNovelReaderRelay({ loadChapter: async () => content, saveChanges });
    try {
      const { container, viewer } = await mountedReader();
      for (let index = 0; index < 1101; index += 1) {
        viewer.scrollTop = (viewer.scrollHeight - viewer.clientHeight) * ((index % 80) / 100);
        viewer.dispatchEvent(new Event("scroll"));
      }
      await fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
      await waitFor(() => expect(store.activeNovelReader?.chapterId).toBe("chapter-1"));
      expect(saveChanges.mock.calls.every(([, changes]) => changes.length <= 1000)).toBe(true);

      await fireEvent.click(container.querySelector(".reader-back-link")!);
      await waitFor(() => expect(store.activeNovelReader).toBeNull());
    } finally {
      setNovelReaderRelay(null);
      history.replaceState(history.state, "", original);
    }
  });

  test("restore preparation with no active or pending reader is a no-op", async () => {
    store.activeNovelReader = null;
    const { component } = render(NovelReader);
    expect(await component.prepareNovelReaderForRestore()).toEqual({ ok: true });
    expect(disk.writes).toBe(0);
  });

  test("the normal close button still persists and closes, including retry after a save failure", async () => {
    const { container, viewer } = await mountedReader();
    await scrollTo(viewer, 0.4);
    disk.failNextSave = true;
    await fireEvent.click(container.querySelector(".reader-back-link")!);
    await waitFor(() => expect(disk.failures).toBe(1));
    expect(store.activeNovelReader).not.toBeNull();
    await scrollTo(viewer, 0.6);
    await fireEvent.click(container.querySelector(".reader-back-link")!);
    await waitFor(() => expect(store.activeNovelReader).toBeNull());
    expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.3, 1);
  });

  test("a pending bookmark is drained and new bookmarks are refused during preparation", async () => {
    const { component, container } = await mountedReader();
    let release!: () => void;
    disk.pending = new Promise<void>((resolve) => { release = resolve; });
    await fireEvent.click(screen.getByRole("button", { name: "More" }));
    const bookmark = screen.getByRole<HTMLButtonElement>("button", { name: "Bookmark chapter" });
    expect(bookmark).not.toBeNull();
    await fireEvent.click(bookmark);
    await waitFor(() => expect(disk.writes).toBe(1));
    const preparation = component.prepareNovelReaderForRestore();
    await fireEvent.click(bookmark);
    release();
    expect(await preparation).toEqual({ ok: true });
    expect(disk.state.bookmarks).toHaveLength(1);
    expect(disk.writes).toBe(1);
  });

  test("restore preparation timeout refuses authorization while the original save remains protected", async () => {
    const { component, viewer } = await mountedReader();
    let release!: () => void;
    disk.pending = new Promise<void>((resolve) => { release = resolve; });
    await scrollTo(viewer, 0.4);
    vi.useFakeTimers();
    try {
      const preparation = component.prepareNovelReaderForRestore();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await preparation).toMatchObject({ ok: false, code: "RESTORE_REFUSED_READER_NOT_FLUSHED", reason: "timeout" });
      expect(store.activeNovelReader).not.toBeNull();
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(store.activeNovelReader).not.toBeNull();
      expect(await component.prepareNovelReaderForRestore()).toEqual({ ok: true });
    } finally {
      release();
      vi.useRealTimers();
    }
  });

  test("restore timeout also protects an already-pending ordinary close", async () => {
    const { component, container, viewer } = await mountedReader();
    let release!: () => void;
    disk.pending = new Promise<void>((resolve) => { release = resolve; });
    await scrollTo(viewer, 0.4);
    await fireEvent.click(container.querySelector(".reader-back-link")!);
    vi.useFakeTimers();
    try {
      const preparation = component.prepareNovelReaderForRestore();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await preparation).toMatchObject({ ok: false, reason: "timeout" });
      const retryWhilePending = component.prepareNovelReaderForRestore();
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(await retryWhilePending).toMatchObject({ ok: false });
      expect(store.activeNovelReader).not.toBeNull();
      expect(disk.writes).toBe(1);
      expect(await component.prepareNovelReaderForRestore()).toEqual({ ok: true });
    } finally {
      release();
      vi.useRealTimers();
    }
  });

  test("restore preparation waits for a pending scope load that can migrate legacy state", async () => {
    let release!: () => void;
    disk.pendingFirstRead = new Promise<void>((resolve) => { release = resolve; });
    const { component } = render(NovelReader);
    await waitFor(() => expect(disk.reads).toBe(1));
    let authorized = false;
    const preparation = component.prepareNovelReaderForRestore();
    void preparation.then((result: { ok: boolean }) => { authorized = result.ok; });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(authorized).toBe(false);
    release();
    expect(await preparation).toEqual({ ok: true });
  });

  test("ordinary close does not wait for a pending chapter network read", async () => {
    let release!: (value: { content: string }) => void;
    readChapter.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const { container } = render(NovelReader);
    await waitFor(() => expect(readChapter).toHaveBeenCalled());
    await fireEvent.click(container.querySelector(".reader-back-link")!);
    await waitFor(() => expect(store.activeNovelReader).toBeNull());
    release({ content });
    expect(disk.writes).toBe(0);
  });

  test("a legacy migration ends before reading starts, so it cannot replace reading progress", async () => {
    localStorage.setItem("epigraph-novels-library-state", JSON.stringify({ "profile:test": disk.state }));
    disk.firstReadMissing = true;
    let release!: () => void;
    disk.pendingFirstWrite = new Promise<void>((resolve) => { release = resolve; });
    const { component, container } = render(NovelReader);
    await waitFor(() => expect(disk.writes).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(container.querySelector("article")).toBeNull();
    expect(disk.reads).toBe(1);
    release();
    await waitFor(() => expect(container.querySelector("article")?.textContent).toContain("Reading paragraph"));
    await scrollTo(container.querySelector<HTMLElement>(".novel-viewer")!, 0.6);
    await waitFor(() => expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.3, 1));
    expect(await component.prepareNovelReaderForRestore()).toEqual({ ok: true });
    expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.3, 1);
  });

  test("the registered application capability waits for the actual reader persistence barrier", async () => {
    const { component, viewer } = await mountedReader();
    const unregister = registerNovelReaderPreparation(createNovelReaderPreparation(() => component as unknown as NovelReaderPreparation, () => store.activeNovelReader !== null));
    let release!: () => void;
    disk.pending = new Promise<void>(resolve => { release = resolve; });
    try {
      await scrollTo(viewer, 0.6);
      let restoreStarted = false;
      const preparation = prepareNovelReaderForRestore().then(result => { restoreStarted = result.ok; return result; });
      await waitFor(() => expect(disk.writes).toBe(1));
      expect(restoreStarted).toBe(false);
      release();
      expect(await preparation).toEqual({ ok: true });
      expect(store.activeNovelReader).toBeNull();
      expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.3, 1);
    } finally { release(); unregister(); }
  });

  test("the production restore workflow drains the mounted reader before merging and awaiting native persistence", async () => {
    const { component, viewer } = await mountedReader();
    const unregister = registerNovelReaderPreparation(createNovelReaderPreparation(() => component as unknown as NovelReaderPreparation, () => store.activeNovelReader !== null));
    const zip = new JSZip();
    zip.file("Version.json", "{}");
    zip.file("NovelAndChapters/99.json", JSON.stringify({ id: 99, pluginId: "fixture", path: "/novel", name: "Old title", chapters: [{ id: 90, path: "/chapter-2", name: "Missing chapter", position: 2, unread: true }] }));
    const workflow = createProductionRestoreWorkflow();
    const files = await workflow.inspectFiles([new File([await zip.generateAsync({ type: "arraybuffer" })], "lnreader.zip")]);
    expect(files[0].status).toBe("ready");
    let release!: () => void;
    disk.pending = new Promise<void>(resolve => { release = resolve; });
    try {
      await scrollTo(viewer, 0.6);
      let complete = false;
      const run = workflow.restoreFiles(files).then(() => { complete = true; });
      await waitFor(() => expect(disk.writes).toBe(1));
      expect(complete).toBe(false);
      expect(disk.state.chapters.map((chapter: any) => chapter.path)).not.toContain("/chapter-2");
      release(); await run;
      expect(disk.writes).toBe(2);
      expect(store.activeNovelReader).toBeNull();
      expect(disk.state.entries.map((entry: any) => entry.id)).toEqual(["novel"]);
      expect(disk.state.chapters.map((chapter: any) => chapter.path)).toEqual(["/chapter-0", "/chapter-1", "/chapter-2"]);
      expect(disk.state.progress[0]?.progressPercent).toBeCloseTo(0.3, 1);
      await workflow.restoreFiles(files);
      expect(disk.writes).toBe(2);
    } finally { release(); unregister(); }
  });
});
