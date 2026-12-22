import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveCssColor } from "../../test/themeColor";
import ReaderHudFixture from "./ReaderHud.test.fixture.svelte";
import ReaderChapterSheet from "./ReaderChapterSheet.svelte";
import { store } from "../../store/state.svelte";
import { readerChromeSettings } from "../../lib/reader/readerChrome";
import {
  readCommentsPosition, readerCommentsStorage, saveCommentsPosition, saveCommentsSize, type ReaderCommentsTarget,
} from "../../lib/reader/comments";

const commentsBridge = vi.hoisted(() => ({
  listeners: new Map<string, (state: "ready" | "failed" | "close", host: string | null) => void>(),
  open: vi.fn(async (_request: { sessionId: string; kind: string; chapterId: number | string; url: string | null }) => true),
  close: vi.fn(async (_sessionId: string, _refocus?: boolean) => {}),
  count: vi.fn(async (_request: { kind: string; chapterId: number | string; url: string | null }) =>
    ({ total: 86, more: false, page: null }) as { total: number; more: boolean; page: string | null } | null),
}));

vi.mock("../../lib/bridge/readerComments", () => ({
  canShowReaderCommentsWebview: () => true,
  openReaderComments: commentsBridge.open,
  resizeReaderComments: vi.fn(async () => {}),
  focusReaderComments: vi.fn(async () => {}),
  closeReaderComments: commentsBridge.close,
  readerCommentsCount: commentsBridge.count,
  listenReaderComments: vi.fn(async (sessionId: string, listener: (state: "ready" | "failed" | "close", host: string | null) => void) => {
    commentsBridge.listeners.set(sessionId, listener);
    return () => commentsBridge.listeners.delete(sessionId);
  }),
}));

function commentsTarget(url: string | null = "https://www.example.test/chapter/7"): ReaderCommentsTarget {
  return { kind: "manga", id: 7, title: "Chapter 7", resolve: async () => url };
}

/** The page the open sheet asked for, once it has asked. */
async function openedComments() {
  await waitFor(() => expect(commentsBridge.open).toHaveBeenCalled());
  const request = commentsBridge.open.mock.calls.at(-1)![0];
  return { request, send: (state: "ready" | "failed" | "close", host: string | null = null) => commentsBridge.listeners.get(request.sessionId)?.(state, host) };
}

const READER_HUD_COMPONENT_FILES = [
  "src/components/reader/ReaderHud.svelte",
  "src/components/reader/TtsControls.svelte",
  "src/components/reader/ReaderPanelSlider.svelte",
  "src/components/reader/readerPanel.css",
  "src/components/reader/ReaderBrightnessControl.svelte",
] as const;

const DIRECT_COLOR_PATTERN = /#[0-9A-Fa-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(/;
const READER_HUD_TOKEN_PATTERN = /--component-reader-(?!core-)[A-Za-z0-9_-]+/g;
const READER_HUD_TOKEN_DEFINITION_PATTERN = /--component-reader-(?!core-)[A-Za-z0-9_-]+(?=\s*:)/g;

function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

function uniqueMatches(value: string, pattern: RegExp) {
  return Array.from(new Set(value.match(pattern) ?? [])).sort();
}

function relativeLuminance([red, green, blue]: readonly number[]) {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(left: readonly number[], right: readonly number[]) {
  const leftLum = relativeLuminance(left);
  const rightLum = relativeLuminance(right);
  const lighter = Math.max(leftLum, rightLum);
  const darker = Math.min(leftLum, rightLum);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("ReaderHud", () => {
  afterEach(() => {
    cleanup();
    commentsBridge.open.mockClear();
    commentsBridge.close.mockClear();
    commentsBridge.count.mockClear();
    commentsBridge.listeners.clear();
    const storage = readerCommentsStorage();
    saveCommentsPosition(storage, "right");
    saveCommentsSize(storage, "right", 0);
    saveCommentsSize(storage, "bottom", 0);
  });

  it("returns to the current row without navigating and omits chapter tools from an empty outline", async () => {
    const onselect = vi.fn();
    const sheet = render(ReaderChapterSheet, { props: {
      items: [{ id: 1, number: 42, title: "Crossing", current: true }, { id: 2, number: 43, title: "Return" }],
      onselect,
    } });
    await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "43" } });
    expect(screen.queryByText("Crossing")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Jump to current" }));
    expect(screen.getByText("Crossing")).toBeTruthy();
    expect(onselect).not.toHaveBeenCalled();
    sheet.unmount();
    render(ReaderChapterSheet, { props: { contents: true, items: [], emptyLabel: "No outline" } });
    expect(screen.getByText("No outline")).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Jump to current" })).toBeNull();
  });

  it("lists chapters newest first when asked, and keeps a book's contents in its own order", () => {
    const items = [{ id: 1, number: 1, title: "Crossing", read: true }, { id: 2, number: 2, title: "Return", current: true }, { id: 3, number: 3, title: "Harbour" }];
    const titles = () => [...document.querySelectorAll(".chapter-title")].map((node) => node.textContent);
    const sheet = render(ReaderChapterSheet, { props: { items, newestFirst: true, footerLabel: "1 unread" } });
    expect(titles()).toEqual(["Harbour", "Return", "Crossing"]);
    expect(screen.getByText("1 unread")).toBeTruthy();
    sheet.unmount();
    render(ReaderChapterSheet, { props: { items, contents: true, newestFirst: true } });
    expect(titles()).toEqual(["Crossing", "Return", "Harbour"]);
  });

  it("renders the same HUD chrome with comics adapter content", () => {
    const { container } = render(ReaderHudFixture, {
      props: {
        domain: "comics",
      },
    });

    expect(container.querySelector(".series-title")?.textContent).toBe("comics title");
    expect(container.querySelector(".chapter-title")?.textContent).toBe("comics chapter");
    expect(screen.getByText("comics progress")).not.toBeNull();
    expect(container.querySelector(".reader-capsule-bar")).not.toBeNull();
  });

  it("keeps the reader's primary actions to Chapters, Reader and More in the top bar", () => {
    const { container } = render(ReaderHudFixture, {
      props: { domain: "comics" },
    });

    const actions = [...container.querySelectorAll(".reader-top-actions button")];
    expect(actions.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Chapters",
      "Reader",
      "More",
    ]);
  });

  it("moves hidden actions into More and can remove the progress control", async () => {
    const previous = store.settings.readerChrome;
    try {
      store.settings.readerChrome = { manga: readerChromeSettings("manga", {
        progress: "off",
        actions: [{ id: "bookmark", visible: true }, { id: "chapters", visible: false }],
      }) };
      const { container } = render(ReaderHudFixture, { props: { domain: "comics" } });
      expect(container.querySelector(".reader-page-scrubber")).toBeNull();
      const buttons = [...container.querySelectorAll(".reader-top-actions button")];
      expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Bookmark", "Reader", "More"]);
      await fireEvent.click(screen.getByRole("button", { name: "More" }));
      expect(screen.getByRole("button", { name: "Chapters" })).toBeTruthy();
    } finally {
      store.settings.readerChrome = previous;
    }
  });

  it("keeps the edge scrollbar available only outside the visible comics scrubber", async () => {
    const { container, rerender } = render(ReaderHudFixture, { props: { domain: "comics", uiVisible: true } });
    expect(container.querySelector(".reader-page-scrubber")).toBeTruthy();
    expect(container.querySelector(".reader-edge-scrollbar")).toBeNull();
    await rerender({ domain: "comics", uiVisible: false });
    expect(container.querySelector(".reader-edge-scrollbar input")).toBeTruthy();
  });

  it("puts chapter navigation around a page scrubber in the bottom bar", () => {
    const { container } = render(ReaderHudFixture, { props: { domain: "comics" } });
    const footer = container.querySelector(".reader-bottom-bar");

    expect(footer).not.toBeNull();
    expect(footer?.querySelector('button[aria-label="Previous chapter"]')).not.toBeNull();
    expect(footer?.querySelector('button[aria-label="Next chapter"]')).not.toBeNull();
    expect(footer?.querySelector(".reader-page-scrubber .reader-scrub-track")).not.toBeNull();
    expect(footer?.querySelector(".reader-page-scrubber .reader-scrub-fill")).not.toBeNull();
    expect(footer?.querySelector(".reader-page-scrubber .reader-scrub-knob")).not.toBeNull();
    expect(footer?.querySelector('input[type="range"][aria-label="Seek page/chapter"]')?.getAttribute("max")).toBe("10");
    expect(footer?.querySelector(".reader-page-count")?.textContent).toContain("5 / 10");
    expect(container.querySelector(".reader-progress-hairline")).toBeNull();
  });

  it("keeps chapter names out of the bottom bar and in the arrows' tooltips", () => {
    const { container } = render(ReaderHudFixture, { props: { domain: "comics", prevChapterLabel: "First Light", nextChapterLabel: "Glass and Ember" } });
    const footer = container.querySelector(".reader-bottom-bar");
    const previous = footer?.querySelector('button[aria-label="Previous chapter"]');
    const next = footer?.querySelector('button[aria-label="Next chapter"]');

    expect(footer?.textContent).not.toContain("First Light");
    expect(footer?.textContent).not.toContain("Glass and Ember");
    expect(previous?.getAttribute("title")).toBe("Previous chapter · First Light");
    expect(next?.getAttribute("title")).toBe("Next chapter · Glass and Ember");
    expect(previous?.querySelector("svg")).not.toBeNull();
  });

  it("filters the chapter sheet and selects the chosen section", async () => {
    const onselect = vi.fn();
    const { container } = render(ReaderChapterSheet, {
      props: {
        items: [
          { id: "one", title: "Chapter One", detail: "Read", percent: 100 },
          { id: "two", title: "Chapter Two", detail: "41%", percent: 41, current: true },
        ],
        onselect,
        footerLabel: "2 chapters",
      },
    });

    expect(screen.getByText("41%")).not.toBeNull();
    expect(container.querySelector('[aria-current="true"]')?.textContent).toContain("Chapter Two");
    await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "one" } });
    expect(screen.queryByText("Chapter Two")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: /Chapter One/ }));
    expect(onselect).toHaveBeenCalledWith("one");
  });

  it("renders the same HUD chrome with books adapter content", () => {
    const { container } = render(ReaderHudFixture, {
      props: {
        domain: "books",
      },
    });

    expect(container.querySelector(".series-title")?.textContent).toBe("books title");
    expect(container.querySelector(".chapter-title")?.textContent).toBe("books chapter");
    expect(screen.getByText("books progress")).not.toBeNull();
  });

  it("hides HUD chrome overlay without unmounting adapter content", () => {
    const { container } = render(ReaderHudFixture, {
      props: {
        domain: "books",
        uiVisible: false,
      },
    });

    expect(container.querySelector(".reader-hud-overlay")?.classList.contains("hidden")).toBe(true);
    expect(screen.getByTestId("hud-content").textContent).toBe("books content");
  });

  it("keeps the bars while a panel is open and hides the cursor once they leave", async () => {
    const { container, rerender } = render(ReaderHudFixture, { props: { domain: "books", uiVisible: true } });
    const overlay = container.querySelector(".reader-hud-overlay");
    const settings = container.querySelector<HTMLButtonElement>('button[title="Settings"]')!;

    await fireEvent.click(settings);
    await rerender({ domain: "books", uiVisible: false });
    expect(overlay?.classList.contains("hidden")).toBe(false);
    expect(container.querySelector(".root.calm")).toBeNull();

    await fireEvent.click(settings);
    expect(overlay?.classList.contains("hidden")).toBe(true);
    expect(container.querySelector(".root.calm")).not.toBeNull();
  });

  it("toggles settings popover on cog click", async () => {
    const { container } = render(ReaderHudFixture, {
      props: {
        domain: "books",
        uiVisible: true,
      },
    });

    // Popover is initially closed
    expect(screen.queryByTestId("hud-settings-popover")).toBeNull();

    // The Reader action opens the anchored inspector sheet.
    const settingsBtn = container.querySelector('button[title="Settings"]');
    expect(settingsBtn).not.toBeNull();
    if (settingsBtn) {
      await fireEvent.click(settingsBtn);
      expect(screen.getByTestId("hud-settings-popover")).not.toBeNull();
    }
  });

  it("puts zoom beside brightness and drives them with Ctrl and Shift + mouse wheel", async () => {
    const set = vi.fn();
    const { container } = render(ReaderHudFixture, {
      props: { domain: "comics", zoom: { value: 0.5, min: 0.1, max: 1, step: 0.05, label: "50%", set } },
    });
    store.settings.readerBrightness = 1;

    await fireEvent.click(screen.getByRole("button", { name: "Reader" }));
    await fireEvent.click(screen.getByRole("button", { name: "View" }));
    const zoomSlider = screen.getByRole("slider", { name: "Adjust zoom" });
    expect(screen.getByRole("slider", { name: "Adjust brightness" })).not.toBeNull();
    await fireEvent.input(zoomSlider, { target: { value: "0.8" } });
    expect(set).toHaveBeenLastCalledWith(0.8);

    const zoomIn = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true });
    window.dispatchEvent(zoomIn);
    expect(zoomIn.defaultPrevented).toBe(true);
    expect(set).toHaveBeenLastCalledWith(0.55);

    // Windows reports Shift + wheel on the horizontal axis.
    const dim = new WheelEvent("wheel", { deltaX: 100, shiftKey: true, cancelable: true });
    container.querySelector("[data-reader-surface]")!.dispatchEvent(dim);
    expect(dim.defaultPrevented).toBe(true);
    expect(store.settings.readerBrightness).toBe(0.95);

    const plain = new WheelEvent("wheel", { deltaY: 100, cancelable: true });
    window.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(set).toHaveBeenCalledTimes(2);
  });

  it("offers the detach button only when the reader can detach", async () => {
    const first = render(ReaderHudFixture, { props: { domain: "comics" } });
    expect(first.container.querySelector('button[aria-label="Open in a new window"]')).toBeNull();
    first.unmount();

    const ondetach = vi.fn();
    const { container } = render(ReaderHudFixture, { props: { domain: "comics", ondetach } });
    await fireEvent.click(screen.getByRole("button", { name: "More" }));
    const detachBtn = screen.getByRole("button", { name: "Open in a new window" });
    expect(detachBtn).not.toBeNull();
    await fireEvent.click(detachBtn);
    expect(ondetach).toHaveBeenCalledTimes(1);
  });

  it("offers the chapter's page in More, in the web view or the browser, once it has a public page", async () => {
    const onopenpage = vi.fn();
    const { container } = render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget(), onopenpage } });
    await waitFor(() => expect(commentsBridge.count).toHaveBeenCalled());
    await fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = container.querySelector(".reader-more-menu")!;
    const labels = [...menu.querySelectorAll("button")].map((button) => button.textContent?.trim());
    expect(labels.slice(-3)).toEqual(["Open WebView", "Open in browser", "Back"]);
    expect(menu.querySelector('[data-reader-page="webview"]')?.previousElementSibling?.classList.contains("reader-more-rule")).toBe(true);
    await fireEvent.click(screen.getByRole("button", { name: "Open WebView" }));
    expect(onopenpage).toHaveBeenLastCalledWith("https://www.example.test/chapter/7", "webview");
    expect(container.querySelector(".reader-more-menu")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "More" }));
    await fireEvent.click(screen.getByRole("button", { name: "Open in browser" }));
    expect(onopenpage).toHaveBeenLastCalledWith("https://www.example.test/chapter/7", "browser");
  });

  it("leaves the chapter's page out of More when it has no public page or nothing can open it", async () => {
    const resolve = vi.fn(async () => null);
    const noPage = render(ReaderHudFixture, { props: { domain: "comics", comments: { ...commentsTarget(), resolve }, onopenpage: vi.fn() } });
    await waitFor(() => expect(resolve).toHaveBeenCalled());
    await new Promise((settle) => setTimeout(settle, 0));
    await fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(noPage.container.querySelector("[data-reader-page]")).toBeNull();
    noPage.unmount();

    const { container } = render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget() } });
    await waitFor(() => expect(commentsBridge.count).toHaveBeenCalled());
    await fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(container.querySelector("[data-reader-page]")).toBeNull();
  });

  it("offers chapter comments beside the page count, with the count the source reports", async () => {
    const first = render(ReaderHudFixture, { props: { domain: "comics" } });
    expect(first.container.querySelector('[data-reader-action="comments"]')).toBeNull();
    first.unmount();

    const { container } = render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget() } });
    const actions = [...container.querySelectorAll(".reader-top-actions button")];
    expect(actions.map((button) => button.getAttribute("aria-label"))).toEqual(["Chapters", "Reader", "More"]);
    const toggle = container.querySelector<HTMLElement>('.reader-bottom-bar [data-reader-action="comments"]')!;
    expect(toggle.previousElementSibling?.classList.contains("reader-page-count")).toBe(true);
    expect(toggle.getAttribute("aria-label")).toBe("Comments");
    await waitFor(() => expect(toggle.textContent?.trim()).toBe("86"));
    expect(toggle.getAttribute("aria-label")).toBe("Comments · 86");
    expect(commentsBridge.count).toHaveBeenCalledWith({ kind: "manga", chapterId: 7, url: "https://www.example.test/chapter/7" });
  });

  it("shows no count when the source reports none", async () => {
    commentsBridge.count.mockResolvedValueOnce({ total: 0, more: false, page: null });
    const { container } = render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget() } });
    await waitFor(() => expect(commentsBridge.count).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const toggle = container.querySelector<HTMLElement>('[data-reader-action="comments"]')!;
    expect(toggle.textContent?.trim()).toBe("");
    expect(toggle.getAttribute("aria-label")).toBe("Comments");
  });

  it("docks the comments sheet beside the page, loads the chapter page and gives the page its room", async () => {
    const { container } = render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget() } });
    const root = container.querySelector<HTMLElement>(".root")!;
    const toggle = screen.getByRole("button", { name: /^Comments/ });
    expect(root.style.getPropertyValue("--cm-r")).toBe("0px");

    await fireEvent.click(toggle);
    const panel = container.querySelector<HTMLElement>("[data-reader-comments-panel]")!;
    expect(panel.dataset.position).toBe("right");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    // Opened from the keyboard, the sheet takes focus at its close button.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close comments" }));
    const room = `${Number.parseFloat(panel.style.getPropertyValue("--cm-size")) + 24}px`;
    expect(root.style.getPropertyValue("--cm-r")).toBe(room);
    expect(root.style.getPropertyValue("--cm-l")).toBe("0px");

    const { request, send } = await openedComments();
    expect(request).toMatchObject({ kind: "manga", chapterId: 7, url: "https://www.example.test/chapter/7" });
    expect(panel.getAttribute("aria-label")).toBe("Comments");
    expect(panel.textContent).toContain("Loading comments");
    send("ready", "example.test");
    await waitFor(() => expect(panel.querySelector(".cm-msg")).toBeNull());
    expect(screen.getByTitle("example.test")).toBeTruthy();

    await fireEvent.click(screen.getByRole("radio", { name: "Bottom" }));
    expect(container.querySelector<HTMLElement>("[data-reader-comments-panel]")!.dataset.position).toBe("bottom");
    expect(root.style.getPropertyValue("--cm-r")).toBe("0px");
    expect(root.style.getPropertyValue("--cm-b")).not.toBe("0px");
    expect(readCommentsPosition(readerCommentsStorage())).toBe("bottom");
  });

  it("says so when the chapter has no public page", async () => {
    render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget(null) } });
    await fireEvent.click(screen.getByRole("button", { name: /^Comments/ }));
    await screen.findByText("This chapter has no public page the reader can open.");
    expect(commentsBridge.open).not.toHaveBeenCalled();
  });

  it("hands the keyboard back to the page after a mouse click on the bars, and keeps it for keyboard users", async () => {
    const { container } = render(ReaderHudFixture, { props: { domain: "comics", isBookmarked: true } });
    const page = container.querySelector<HTMLElement>("[data-reader-surface]")!;
    const settings = container.querySelector<HTMLElement>('.reader-top-bar [data-reader-action="settings"]')!;
    const press = async (control: HTMLElement, detail: number) => { control.focus(); await fireEvent.click(control, { detail }); };
    const sheet = () => container.querySelector(".reader-settings-popover");
    const escape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await press(settings, 1);
    expect(sheet()).not.toBeNull();
    // While the sheet is open its controls keep the keyboard.
    expect(document.activeElement).toBe(settings);
    await escape();
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(page);

    await press(settings, 1);
    await press(settings, 1);
    await waitFor(() => expect(document.activeElement).toBe(page));

    await press(settings, 0);
    await escape();
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(settings);
  });

  it("closes a reader sheet before the comments, and the comments on the next Escape", async () => {
    render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget() } });
    const toggle = screen.getByRole("button", { name: /^Comments/ });
    await fireEvent.click(toggle);
    const { request } = await openedComments();
    await fireEvent.click(screen.getByRole("button", { name: "Chapters" }));
    expect(document.querySelector(".reader-chapters-sheet")).not.toBeNull();

    const escape = () => {
      const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      window.dispatchEvent(event);
      return event;
    };
    escape();
    await waitFor(() => expect(document.querySelector(".reader-chapters-sheet")).toBeNull());
    expect(document.querySelector("[data-reader-comments-panel]")).not.toBeNull();

    expect(escape().defaultPrevented).toBe(true);
    await waitFor(() => expect(document.querySelector("[data-reader-comments-panel]")).toBeNull());
    expect(commentsBridge.close).toHaveBeenCalledWith(request.sessionId, false);
    await waitFor(() => expect(document.activeElement).toBe(toggle));
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("closes the sheet when Escape is pressed inside the site page", async () => {
    render(ReaderHudFixture, { props: { domain: "comics", comments: commentsTarget() } });
    await fireEvent.click(screen.getByRole("button", { name: /^Comments/ }));
    const { request, send } = await openedComments();
    send("close");
    await waitFor(() => expect(document.querySelector("[data-reader-comments-panel]")).toBeNull());
    expect(commentsBridge.close).toHaveBeenCalledWith(request.sessionId, true);
  });

  it("keeps the comments sheet free of direct colors", () => {
    expect(source("src/components/reader/ReaderCommentsPanel.svelte")).not.toMatch(DIRECT_COLOR_PATTERN);
  });

  it("toggles HUD chrome when the reading viewport is clicked", async () => {
    const { container } = render(ReaderHudFixture, {
      props: {
        domain: "books",
        uiVisible: false,
      },
    });

    const overlay = container.querySelector(".reader-hud-overlay");
    const content = screen.getByTestId("hud-content");
    expect(overlay?.classList.contains("hidden")).toBe(true);

    await fireEvent.click(content);
    expect(overlay?.classList.contains("hidden")).toBe(false);

    await fireEvent.click(content);
    expect(overlay?.classList.contains("hidden")).toBe(true);
  });

  it("leaves Space to a scrolling chapter and still toggles HUD chrome with Enter", async () => {
    const { container } = render(ReaderHudFixture, {
      props: {
        domain: "books",
        uiVisible: false,
      },
    });

    const overlay = container.querySelector(".reader-hud-overlay");
    const content = screen.getByTestId("hud-content");
    await fireEvent.keyDown(content, { key: " " });
    expect(overlay?.classList.contains("hidden")).toBe(false);
    await fireEvent.keyDown(content, { key: " " });
    expect(overlay?.classList.contains("hidden")).toBe(true);

    content.style.overflowY = "auto";
    Object.defineProperty(content, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(content, "clientHeight", { configurable: true, value: 500 });
    const space = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    content.dispatchEvent(space);
    await Promise.resolve();
    expect(space.defaultPrevented).toBe(false);
    expect(overlay?.classList.contains("hidden")).toBe(true);

    await fireEvent.keyDown(content, { key: "Enter" });
    expect(overlay?.classList.contains("hidden")).toBe(false);
  });

  it("does not toggle HUD chrome when an interactive control is clicked", async () => {
    const { container } = render(ReaderHudFixture, {
      props: {
        domain: "books",
        uiVisible: true,
      },
    });

    const overlay = container.querySelector(".reader-hud-overlay");
    const settingsBtn = container.querySelector('button[title="Settings"]');
    expect(settingsBtn).not.toBeNull();

    if (settingsBtn) {
      await fireEvent.click(settingsBtn);
      expect(overlay?.classList.contains("hidden")).toBe(false);
      expect(screen.getByTestId("hud-settings-popover")).not.toBeNull();
    }
  });

  it("keeps Reader HUD visual components free of direct color functions", () => {
    for (const file of READER_HUD_COMPONENT_FILES) {
      expect(source(file), `${file} should consume Reader HUD tokens instead of direct colors`).not.toMatch(DIRECT_COLOR_PATTERN);
    }
  });

  it("defines and consumes the complete Reader HUD token inventory", () => {
    const componentSource = READER_HUD_COMPONENT_FILES.map(source).join("\n");
    const defaultTokens = source("src/styles/tokens.css");
    const nocturneTokens = source("src/styles/nocturne-theme.css");
    const consumed = uniqueMatches(componentSource, READER_HUD_TOKEN_PATTERN);
    const retiredCapsuleTokens = new Set([
      "--component-reader-capsule-gap",
      "--component-reader-capsule-height",
      "--component-reader-capsule-padding-x",
      "--component-reader-capsule-width",
      "--component-reader-checkpoint-height",
      "--component-reader-accent-gradient",
      "--component-reader-button-size",
      "--component-reader-disabled-opacity",
    ]);
    const defaultDefined = uniqueMatches(defaultTokens, READER_HUD_TOKEN_DEFINITION_PATTERN)
      .filter((token) => !retiredCapsuleTokens.has(token));
    const nocturneDefined = uniqueMatches(nocturneTokens, READER_HUD_TOKEN_DEFINITION_PATTERN)
      .filter((token) => !retiredCapsuleTokens.has(token));

    expect(consumed).toHaveLength(44);
    expect(defaultDefined).toEqual(consumed);
    expect(nocturneDefined).toHaveLength(28);
    expect(nocturneDefined.filter((token) => !consumed.includes(token))).toEqual([]);
  });

  it("keeps Nocturne Reader HUD foreground colors at WCAG AA contrast", () => {
    const themeSource = `${source("src/styles/tokens.css")}\n${source("src/styles/nocturne-theme.css")}`;
    const panelBackground = resolveCssColor(themeSource, "--component-reader-panel-bg");
    const foregrounds = {
      "primary HUD text": "--component-reader-fg",
      "muted HUD text": "--component-reader-muted-fg",
      "faint metadata text": "--component-reader-faint-fg",
      "accent controls": "--component-reader-accent-fg",
      "accent strong controls": "--component-reader-accent-strong-fg",
    } as const;

    for (const [label, token] of Object.entries(foregrounds)) {
      const foreground = resolveCssColor(themeSource, token);
      expect(
        contrastRatio(foreground, panelBackground),
        `${label} contrast should be at least 4.5:1`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
