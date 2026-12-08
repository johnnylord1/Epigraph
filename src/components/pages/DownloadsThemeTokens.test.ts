import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ACTIVE_DOWNLOADS_FILES = [
  "src/components/pages/Downloads.svelte",
] as const;

const TOKEN_SOURCE_FILES = [
  "src/styles/tokens.css",
  "src/styles/nocturne-theme.css",
] as const;

function read(file: string): string {
  return readFileSync(file, "utf8");
}

describe("Downloads theme token contract", () => {
  it("uses the shared fixed topbar so the search sits where it does on Home", () => {
    const source = read("src/components/pages/Downloads.svelte");

    expect(source).not.toContain("downloads-topbar-shell");
    expect(source).not.toMatch(/:global\(\.n-topbar[^)]*\)/);
    expect(source).toContain('class="downloads-scroll n-content"');
  });

  it("keeps the active Downloads surface free of direct visual values and Nocturne internals", () => {
    const directVisualPattern =
      /(?<!\{)#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|linear-gradient\(|radial-gradient\(|backdrop-filter:\s*blur|box-shadow:\s*[^;]*rgba|z-index:\s*\d|opacity:\s*0\.\d|border-radius:\s*\d/i;
    const effectPattern =
      /filter:\s*(brightness|grayscale|blur|saturate)|transform:\s*(translate|scale)|transition:\s*[^;]*\b\d+(?:ms|s)\b/i;
    const nocturneInternalPrefix = "--" + "n-";
    const violations = ACTIVE_DOWNLOADS_FILES.flatMap((file) =>
      read(file)
        .split(/\r?\n/)
        .map((line, index) => ({ file, line: index + 1, text: line }))
        .filter(({ text }) =>
          directVisualPattern.test(text) ||
          effectPattern.test(text) ||
          text.includes(nocturneInternalPrefix),
        ),
    );

    expect(violations).toEqual([]);
  });

  it("uses only the shared semantic redesign tokens for the Downloads surface", () => {
    const source = ACTIVE_DOWNLOADS_FILES.map(read).join("\n");
    expect(source).toMatch(/var\(--ep-(?:bg|ink|line|hover|pressed|track|accent|ok|warn|danger|font|radius)-[\w-]+/);
    expect(source).not.toContain("--component-downloads-");
    expect(source).toMatch(/class="downloads-progress ep-line ep-line--ok"/);
  });

  it("matches the approved compact Downloads title, work groups, rows, and progress motion", () => {
    const source = read("src/components/pages/Downloads.svelte");

    expect(source).toContain('<h1 class="ep-h1">');
    expect(source).toContain("font-family: var(--ep-font-ui)");
    expect(source).toContain("font-size: 24px");
    expect(source).toContain("line-height: 30px");
    expect(source).toContain("font-family: var(--ep-font-display)");
    expect(source).toContain("font-size: 17px");
    expect(source).toContain("grid-template-columns: 60px minmax(0, 1fr)");
    expect(source).toContain("height: 90px");
    expect(source).toContain("height: 32px");
    expect(source).toContain("@keyframes dl-flow");
    expect(source).toContain(".downloads-item:focus-within .downloads-item__actions");
    expect(source).toContain('data-epigraph-reduced-motion="true"');
  });

});
