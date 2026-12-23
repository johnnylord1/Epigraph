import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import TasteInsightsModal from "./TasteInsightsModal.svelte";
import { resolveCssColor, type RgbaColor } from "../../test/themeColor";
import type { RecommendationContentType, TasteProfile, TasteProfileSeedItem } from "../../lib/recommendations/types";
import { store } from "../../store/state.svelte";

const ROOT = process.cwd();
const NATIVE_ANIMATE = Element.prototype.animate;
const COMPONENT_PATH = "src/components/pages/TasteInsightsModal.svelte";
const TOKEN_PATTERN = /--component-taste-insights-[A-Za-z0-9_-]+/g;
const TOKEN_DEFINITION_PATTERN = /--component-taste-insights-[A-Za-z0-9_-]+(?=\s*:)/g;
const STYLE_BLOCK_PATTERN = /<style[^>]*>([\s\S]*?)<\/style>/g;
const DIRECT_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|(?:radial|linear|conic)-gradient\(|--n-|var\(--accent/;
const VISUAL_PROPERTY_PATTERN = /^\s*(box-shadow|backdrop-filter|border-radius|z-index|opacity|filter|transition|transform)\s*:\s*([^;]+);/gm;

function readProjectFile(path: string) {
  return readFileSync(resolve(ROOT, path), "utf8");
}

function uniqueMatches(source: string, pattern: RegExp) {
  return Array.from(new Set(source.match(pattern) ?? [])).sort();
}

function contrastOver(color: RgbaColor, background: [number, number, number]) {
  const foreground = background.map(
    (channel, index) => color[index] * color[3] + channel * (1 - color[3]),
  );
  const luminance = (channels: number[]) => {
    const values = channels.map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
  };
  return (luminance(foreground) + 0.05) / (luminance(background) + 0.05);
}

describe("Taste Insights theme tokens", () => {
  afterEach(() => {
    cleanup();
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value: NATIVE_ANIMATE,
    });
  });

  it("defines and consumes the complete Taste Insights token contract", () => {
    const component = readProjectFile(COMPONENT_PATH);
    const defaults = readProjectFile("src/styles/tokens.css");
    const nocturne = readProjectFile("src/styles/nocturne-theme.css");
    const consumed = uniqueMatches(component, TOKEN_PATTERN);

    // the quick preview still sits on the layer this dialog used to define
    const preview = uniqueMatches(readProjectFile("src/components/pages/BrowseQuickPreviewModal.svelte"), TOKEN_PATTERN);

    expect(consumed).toEqual(["--component-taste-insights-gauge-opacity"]);
    expect(preview).toEqual(["--component-taste-insights-z-index"]);
    expect(uniqueMatches(defaults, TOKEN_DEFINITION_PATTERN)).toEqual([...consumed, ...preview]);
    expect(uniqueMatches(nocturne, TOKEN_DEFINITION_PATTERN)).toEqual([...consumed, ...preview]);
  });

  it("keeps component styles free of direct theme values and Nocturne internals", () => {
    const component = readProjectFile(COMPONENT_PATH);
    const styles = Array.from(component.matchAll(STYLE_BLOCK_PATTERN), (match) => match[1] ?? "");

    expect(styles).toHaveLength(1);
    expect(component.match(DIRECT_COLOR_PATTERN)).toBeNull();
    for (const match of styles[0].matchAll(VISUAL_PROPERTY_PATTERN)) {
      expect(match[2].trim().startsWith("var("), `${match[1]} uses ${match[2].trim()}`).toBe(true);
    }
  });

  it("keeps Nocturne supporting text at WCAG AA contrast", () => {
    const defaults = readProjectFile("src/styles/tokens.css");
    const nocturne = readProjectFile("src/styles/nocturne-theme.css");
    const ratio = contrastOver(
      resolveCssColor(`${defaults}\n${nocturne}`, "--ep-ink-3"),
      [27, 25, 36],
    );
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it("remains an active Browse-owned modal with only dynamic metric widths inline", () => {
    const browse = readProjectFile("src/components/pages/BrowseV3.svelte");
    const component = readProjectFile(COMPONENT_PATH);

    expect(browse).toContain('import TasteInsightsModal from "./TasteInsightsModal.svelte"');
    expect(browse).toContain("<TasteInsightsModal");
    expect(component).not.toMatch(/\sstyle="/);
    const inline = Array.from(component.matchAll(/\sstyle:([\w-]+)=/g), (match) => match[1]);
    expect(Array.from(new Set(inline)).sort()).toEqual(["--at", "bottom", "height", "width"]);
  });

  it("isolates the background, traps focus, closes with Escape, and restores focus", async () => {
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value: () => {
        let finish: Animation["onfinish"] = null;
        const animation = {
          cancel: vi.fn(),
          currentTime: 0,
          effect: null,
          playState: "finished",
          get onfinish() {
            return finish;
          },
          set onfinish(callback) {
            finish = callback;
            if (callback) queueMicrotask(() => callback.call(animation, new Event("finish") as AnimationPlaybackEvent));
          },
        } as unknown as Animation;
        return animation;
      },
    });
    const outside = document.createElement("button");
    outside.textContent = "Open insights";
    document.body.append(outside);
    outside.focus();
    const onClose = vi.fn();
    const view = render(TasteInsightsModal, {
      props: {
        profile: {
          tagWeights: new Map([["Action", 1]]),
          contentTypeWeights: new Map<RecommendationContentType, number>([["manga", 1]]),
          sourceWeights: new Map(),
          topTags: ["Action"],
          positiveTags: ["Action"],
          negativeTags: [],
          seedCount: 1,
        },
        items: [],
        contentType: "manga",
        onClose,
      },
    });

    await new Promise((resolve) => window.setTimeout(resolve));
    const dialog = screen.getByRole("dialog", { name: "Taste insights" });

    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(outside.inert).toBe(true);
    expect(document.activeElement).toBe(dialog);
    expect(dialog.querySelectorAll("button")).toHaveLength(0);

    await fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(outside.inert).toBe(false);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  describe("figures", () => {
    const profile: TasteProfile = {
      tagWeights: new Map([["Drama", 3], ["Action", 1], ["Horror", -1]]),
      contentTypeWeights: new Map<RecommendationContentType, number>([["manga", 3], ["manhwa", 1]]),
      sourceWeights: new Map(),
      topTags: ["Drama"],
      positiveTags: ["Drama", "Action"],
      negativeTags: ["Horror"],
      seedCount: 2,
    };
    const base = { profile, items: [], contentType: "manga" as const, onClose: () => {} };
    const seed = (id: string, userRating: number | null, userRatingMax: number | null): TasteProfileSeedItem =>
      ({ id, title: `Work ${id}`, tags: [], contentType: "manga", userRating, userRatingMax });

    afterEach(() => {
      store.readLog = [];
      store.history = [];
      store.libraryMangaSnapshot = [];
    });

    it("averages only the scores the reader gave, each on its own scale", () => {
      render(TasteInsightsModal, { props: { ...base, seeds: [seed("1", 8, 10), seed("2", 3, 5), seed("3", 0, 10), seed("4", null, null)] } });
      const score = screen.getByText("your average score").previousElementSibling;
      expect(score?.textContent).toBe("7/ 10");
      expect(screen.getByText("2 rated")).toBeTruthy();
    });

    it("leaves out what it has no data for", () => {
      render(TasteInsightsModal, { props: base });
      expect(screen.queryByText("your average score")).toBeNull();
      expect(screen.queryByText("Scores you give")).toBeNull();
      expect(document.querySelector(".charts")).toBeNull();
      expect(screen.queryByText("Authors you return to")).toBeNull();
      expect(screen.getByRole("dialog").querySelector("button")).toBeNull();
    });

    it("counts a chapter once in its month, read here and on a paired device", () => {
      const readAt = Date.now();
      store.readLog = [{ mangaId: 1, chapterId: 10, readAt, minutes: 4 }, { mangaId: 1, chapterId: 10, readAt, minutes: 4 }] as typeof store.readLog;
      store.history = [{ mangaId: 1, chapterId: 10, readAt }, { mangaId: 2, chapterId: 20, readAt }] as typeof store.history;
      render(TasteInsightsModal, { props: base });
      const months = document.querySelectorAll(".column");
      expect(months).toHaveLength(12);
      expect(months[11].getAttribute("aria-label")).toContain("2 chapters, 2 works");
      expect(months[10].getAttribute("aria-label")).toContain("0 chapters, 0 works");
    });

    it("shares the positive weights between the genres and lists what is shown less", () => {
      render(TasteInsightsModal, { props: base });
      expect(Array.from(document.querySelectorAll(".share"), (share) => share.textContent)).toEqual(["75%", "25%"]);
      expect(screen.getByRole("dialog").textContent).toContain("Horror");
    });

    it("analyzes again only where Browse offers it, and not twice at once", async () => {
      const onAnalyze = vi.fn();
      const view = render(TasteInsightsModal, { props: { ...base, onAnalyze } });
      await fireEvent.click(screen.getByRole("button", { name: "Analyze again" }));
      expect(onAnalyze).toHaveBeenCalledTimes(1);
      await view.rerender({ ...base, onAnalyze, analyzing: true });
      expect(screen.getByRole("dialog").querySelector("button")?.disabled).toBe(true);
    });
  });
});
