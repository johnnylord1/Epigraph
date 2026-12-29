import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveCssColor } from "../../test/themeColor";

const ROOT = process.cwd();
const HOME_PATH = "src/components/pages/Home.svelte";
const TOKEN_PATTERN = /--component-home-[A-Za-z0-9_-]+/g;
const TOKEN_DEFINITION_PATTERN = /--component-home-[A-Za-z0-9_-]+(?=\s*:)/g;
const STYLE_BLOCK_PATTERN = /<style[^>]*>([\s\S]*?)<\/style>/g;
const DIRECT_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|(?:radial|linear|conic)-gradient\(|--n-/;
const VISUAL_PROPERTY_PATTERN = /^\s*(box-shadow|backdrop-filter|border-radius|z-index|opacity|filter|transition|transform)\s*:\s*([^;]+);/gm;

function readProjectFile(path: string) {
  return readFileSync(resolve(ROOT, path), "utf8");
}

function uniqueMatches(source: string, pattern: RegExp) {
  return Array.from(new Set(source.match(pattern) ?? [])).sort();
}

function contrastOver(color: [number, number, number, number], background: [number, number, number]) {
  const composite = color.slice(0, 3).map((channel, index) => channel * color[3] + background[index] * (1 - color[3]));
  const luminance = (channels: number[]) => {
    const values = channels.map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
  };
  return (luminance(composite) + 0.05) / (luminance(background) + 0.05);
}

describe("Home theme tokens", () => {
  it("defines and consumes semantic --ep-* tokens without legacy component-home tokens", () => {
    const home = readProjectFile(HOME_PATH);
    const legacyConsumed = uniqueMatches(home, TOKEN_PATTERN);
    const semanticConsumed = uniqueMatches(home, /--ep-[A-Za-z0-9_-]+/g);

    expect(legacyConsumed).toHaveLength(0);
    expect(semanticConsumed.length).toBeGreaterThan(15);
  });

  it("keeps Home styles free of direct color literals and compatibility tokens", () => {
    const home = readProjectFile(HOME_PATH);
    const styles = Array.from(home.matchAll(STYLE_BLOCK_PATTERN), (match) => match[1] ?? "");

    expect(styles).toHaveLength(1);
    const nonMaskStyle = styles[0]
      .split(/\r?\n/)
      .filter((line) => !line.includes("mask-image"))
      .join("\n");
    expect(nonMaskStyle.match(DIRECT_COLOR_PATTERN)).toBeNull();
  });

  it("uses a full-width top-of-canvas cover light with a vertical fade", () => {
    const home = readProjectFile(HOME_PATH);

    expect(home).not.toContain("glowBox");
    expect(home).toContain("featuredWork.coverUrl");
    expect(home).toContain("inset: 0 0 auto 0;");
    expect(home).toContain("height: 420px;");
    expect(home).toContain("filter: blur(70px) saturate(1.2);");
    expect(home).toContain("linear-gradient(to bottom, var(--ep-ink-1) 0%, transparent 100%)");
    expect(home).toMatch(/prefers-reduced-motion/);
  });

  it("keeps normal-size Nocturne Home text at WCAG AA contrast", () => {
    const defaults = readProjectFile("src/styles/tokens.css");
    const nocturne = readProjectFile("src/styles/nocturne-theme.css");
    const theme = `${defaults}\n${nocturne}`;
    const panel: [number, number, number] = [28, 27, 27];
    const textTokens = [
      "--component-home-muted-fg",
      "--component-home-subtle-fg",
      "--component-home-meta-fg",
      "--component-home-faint-fg",
      "--component-home-quiet-fg",
      "--component-home-label-fg",
      "--component-home-chart-label-fg",
      "--component-home-source-meta-fg",
      "--component-home-history-fg",
      "--component-home-tracking-muted-fg",
    ];

    for (const token of textTokens) {
      expect(contrastOver(resolveCssColor(theme, token), panel), token).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the active route and delegates the search layer to the shared host", () => {
    const layout = readProjectFile("src/components/layout/Layout.svelte");
    const home = readProjectFile(HOME_PATH);
    const app = readProjectFile("src/App.svelte");

    expect(layout).toContain('home: () => import("../pages/Home.svelte")');
    expect(app).toContain('searchPalette: () => import("./components/search/SearchPalette.svelte")');
    expect(app).toContain("<SearchPaletteView />");
    expect(home).not.toContain("home-search-dim");
    expect(home).toContain("ContinueRibbon");
  });

  it("presents book progress without raw percent labels on Home continue cards", () => {
    const home = readProjectFile(HOME_PATH);

    expect(home).toContain("presentBook");
    expect(home).not.toContain("metricValue: presented.readPercentLabel");
  });

  it("loads Home library, books, and activity updates without fixed tracker caps", () => {
    const home = readProjectFile(HOME_PATH);

    expect(home).not.toMatch(/homeTrackers\.slice\(/);
    expect(home).toContain("GET_LIBRARY");
    expect(home).toContain("onCheckUpdates");
  });

  it("starts the real library update flow from Home and exposes its live progress controls", () => {
    const home = readProjectFile(HOME_PATH);
    const layout = readProjectFile("src/components/layout/Layout.svelte");
    const app = readProjectFile("src/App.svelte");

    expect(home).toContain("onCheckUpdates");
    expect(home).toContain("libraryUpdateProgress");
    expect(home).toContain("onStopUpdates");
    expect(layout).toContain("onCheckUpdates");
    expect(layout).toContain("onStopUpdates");
    expect(app).toContain('runAutomaticLibraryUpdate("manual")');
    expect(app).toContain("stopSharedLibraryUpdate");
  });

  it("runs a manual library update even when older issues need review", () => {
    const home = readProjectFile(HOME_PATH);
    const handler = home.match(/function handleCheckUpdates\(\)\s*\{([\s\S]*?)\n  \}/)?.[1] ?? "";

    expect(handler).toContain("onCheckUpdates?.()");
    expect(handler).not.toContain("openActivityPanel");
  });

  it("keeps the Home mockup's measurements (home.html) at both supported window sizes", () => {
    const home = readProjectFile(HOME_PATH);

    expect(home).toMatch(/\.ep-sys__col--1\s*\{[^}]*grid-column:\s*1\s*\/\s*5;/s);
    expect(home).toMatch(/\.ep-sys__col--2\s*\{[^}]*grid-column:\s*5\s*\/\s*8;/s);
    expect(home).toMatch(/\.ep-sys__col--3\s*\{[^}]*grid-column:\s*8\s*\/\s*13;/s);
    expect(home).toContain("padding: 32px 48px 0;");
    expect(home).toMatch(/\.ep-head__title\s*\{[^}]*font-size:\s*34px;\s*line-height:\s*42px;/s);
    expect(home).toContain("column-gap: 32px;");
    expect(home).toMatch(/\.ep-cont\s*\{[^}]*gap:\s*26px;\s*align-items:\s*flex-start;/s);
    expect(home).toContain("height: clamp(192px, 28vh, 320px);");
    expect(home).toMatch(/\.ep-cont__title\s*\{[^}]*font-size:\s*28px;\s*line-height:\s*32px;/s);
    expect(home).toMatch(/\.ep-num__val\s*\{[^}]*font-size:\s*24px;\s*line-height:\s*30px;/s);
    expect(home).toContain("width: clamp(9px, 1.1vh, 12px);");
    expect(home).toContain("height: clamp(60px, 7.4vh, 78px);");
    expect(home).not.toContain("width: calc(100% + 16px);");
  });
});
