import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const repoRoot = resolve(__dirname, "../../..");

const DETAIL_SURFACE_FILES = [
  "src/components/shared/SeriesDetailV3Shell.svelte",
  "src/components/pages/SeriesDetail.svelte",
  "src/components/pages/NovelDetail.svelte",
  "src/components/pages/BookDetail.svelte",
  "src/components/shared/DetailDownloadMenu.svelte",
] as const;

const TRACKER_DIALOG_FILE = "src/components/shared/TrackerDialog.svelte";

function readRepoFile(path: string) {
  return readFileSync(resolve(repoRoot, path), "utf8");
}

function componentStyleBlocks(source: string) {
  return [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]);
}

function detailDefinitionsIn(source: string) {
  const start = source.indexOf("Marco 17 - Detail surfaces");
  expect(start).toBeGreaterThanOrEqual(0);
  return new Set(
    [...source.slice(start).matchAll(/(--component-detail-[\w-]+)\s*:/g)].map((match) => match[1]),
  );
}

function consumedDetailTokens(source: string) {
  return new Set(
    [...source.matchAll(/var\((--component-detail-[\w-]+)/g)].map((match) => match[1]),
  );
}

describe("detail surfaces theme tokens", () => {
  test("colors the completed download indicator by the chapter's read state", () => {
    const shell = readRepoFile("src/components/shared/SeriesDetailV3Shell.svelte");
    expect(shell).toMatch(/\.v3-ch-row \.ch-check-dl\)\s*\{[^}]*color:\s*var\(--ep-download-unread\)/);
    expect(shell).toMatch(/\.ch-status-read-row \.ch-check-dl\)\s*\{[^}]*color:\s*var\(--ep-ok\)/);
  });

  test("uses semantic redesign tokens in the active detail and tracking styles", () => {
    const activeFiles = [
      "src/components/shared/SeriesDetailV3Shell.svelte",
      "src/components/pages/SeriesDetail.svelte",
      "src/components/pages/NovelDetail.svelte",
      "src/components/pages/BookDetail.svelte",
      TRACKER_DIALOG_FILE,
    ] as const;

    for (const file of activeFiles) {
      const activeStyle = componentStyleBlocks(readRepoFile(file)).at(-1)!.split("/* Work detail redesign styles */").at(-1)!;
      expect(activeStyle, file).toMatch(/var\(--ep-/);
      expect(activeStyle, file).not.toMatch(/var\(--component-(?:detail|tracking)-/);
    }
  });

  test("keeps detail routes and tracking overlays active", () => {
    const layout = readRepoFile("src/components/layout/Layout.svelte");
    const series = readRepoFile("src/components/pages/SeriesDetail.svelte");
    const novel = readRepoFile("src/components/pages/NovelDetail.svelte");
    const book = readRepoFile("src/components/pages/BookDetail.svelte");

    expect(layout).toContain('series: () => import("../pages/SeriesDetail.svelte")');
    expect(layout).toContain('book: () => import("../pages/BookDetail.svelte")');
    expect(layout).toContain('novel: () => import("../pages/NovelDetail.svelte")');
    expect(series).toContain('import SeriesDetailV3Shell from "../shared/SeriesDetailV3Shell.svelte"');
    expect(series).toContain('import TrackingPanel from "../shared/TrackingPanel.svelte"');
    expect(novel).toContain('import SeriesDetailV3Shell from "../shared/SeriesDetailV3Shell.svelte"');
    expect(novel).toContain('import NovelTrackingPanel from "../shared/NovelTrackingPanel.svelte"');
    expect(book).toContain('import SeriesDetailV3Shell from "../shared/SeriesDetailV3Shell.svelte"');
    expect(book).toContain('import NovelTrackingPanel from "../shared/NovelTrackingPanel.svelte"');
  });

  test("keeps migrated app styles free of direct visual values outside token-colored cover lighting", () => {
    const directVisualPattern =
      /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|linear-gradient\(|radial-gradient\(|--n-|backdrop-filter:\s*blur|box-shadow:\s*[^;]*rgba|z-index:\s*\d|opacity:\s*0\.\d|border-radius:\s*(?:\d|50%)/;

    const offenders = DETAIL_SURFACE_FILES.flatMap((file) =>
      componentStyleBlocks(readRepoFile(file)).at(-1)!
        .replace(/\.cover-ambient-glow img\s*\{[^}]*\}/, "")
        .split(/\r?\n/)
        .map((text, index) => ({ file, line: index + 1, text: text.trim() }))
        .filter(({ text }) => text.length > 0 && directVisualPattern.test(text)),
    );

    expect(offenders).toEqual([]);
  });

  test("defines and consumes every Marco 17 detail token", () => {
    const definitions = detailDefinitionsIn(readRepoFile("src/styles/tokens.css"));
    const nocturne = detailDefinitionsIn(readRepoFile("src/styles/nocturne-theme.css"));
    const consumed = consumedDetailTokens(DETAIL_SURFACE_FILES.map(readRepoFile).join("\n"));

    expect(definitions.size).toBe(199);
    expect([...definitions].filter((token) => !consumed.has(token)).sort()).toEqual([]);
    expect([...consumed].filter((token) => !definitions.has(token)).sort()).toEqual([]);
    expect([...nocturne].filter((token) => !definitions.has(token)).sort()).toEqual([]);
  });

  test("keeps global detail component tokens independent from local series aliases", () => {
    const tokenFiles = [
      "src/styles/tokens.css",
      "src/styles/nocturne-theme.css",
    ] as const;

    const leakedAliases = tokenFiles.flatMap((file) =>
      readRepoFile(file)
        .split(/\r?\n/)
        .map((text, index) => ({ file, line: index + 1, text: text.trim() }))
        .filter(({ text }) => /^--component-detail-[\w-]+:.*var\(--series-/.test(text)),
    );

    expect(leakedAliases).toEqual([]);
  });

  test("documents the standalone novel export HTML as the only direct-color exception", () => {
    const novel = readRepoFile("src/components/pages/NovelDetail.svelte");
    const exportedHtmlStyle = novel.match(/const html = `[^`]*<style>([\s\S]*?)<\/style>[^`]*`;/)?.[1] ?? "";

    expect(exportedHtmlStyle).toContain("background:#111");
    expect(exportedHtmlStyle).toContain("color:#e8e4eb");
    expect(exportedHtmlStyle).toContain("color:#d3c4ff");
    expect(exportedHtmlStyle).toContain("border-top:1px solid #2c2933");
  });

  test("uses the cover ambient glow and compact current chapter row from the approved detail layout", () => {
    const shell = readRepoFile("src/components/shared/SeriesDetailV3Shell.svelte");
    const activeStyle = componentStyleBlocks(shell).at(-1)!.split("/* Work detail redesign styles */").at(-1)!;

    expect(shell).toContain("<CoverLight");
    expect(shell).toContain("resolveCoverHue");
    expect(activeStyle).toContain("var(--ep-lit-shadow)");
    expect(activeStyle).toContain("var(--ep-lit-title)");
    expect(activeStyle).toContain("height: 42px");
    expect(activeStyle).toContain("padding: 0 10px");
    expect(activeStyle).toContain("border-radius: var(--ep-radius-md)");
    expect(activeStyle).not.toContain("background: var(--ep-accent-soft)");
    expect(activeStyle).toContain(".rp");
  });

  test("shows every work's trackers in the same dialog", () => {
    const comics = readRepoFile("src/components/shared/TrackingPanel.svelte");
    const novels = readRepoFile("src/components/shared/NovelTrackingPanel.svelte");
    const dialog = readRepoFile(TRACKER_DIALOG_FILE);

    for (const panel of [comics, novels]) {
      expect(panel).toContain('import TrackerDialog from "./TrackerDialog.svelte"');
      expect(componentStyleBlocks(panel)).toEqual([]);
    }
    expect(dialog).toContain('import Dialog from "../ui/Dialog.svelte"');
    expect(comics).toContain("trackRecords");
  });

  test("survives a server that answers without tracker lists", () => {
    const comics = readRepoFile("src/components/shared/TrackingPanel.svelte");
    expect(comics.match(/Array\.isArray\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

});
