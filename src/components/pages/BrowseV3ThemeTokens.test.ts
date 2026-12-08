import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = resolve(__dirname, "../../..");

function readRepoFile(path: string) {
  return readFileSync(resolve(repoRoot, path), "utf8");
}

function styleBlock(source: string) {
  return source.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
}

function lastStyleRule(styles: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return Array.from(styles.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "g")), (match) => match[1] ?? "").at(-1) ?? "";
}

function styleRules(styles: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return Array.from(styles.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "g")), (match) => match[1] ?? "");
}

describe("BrowseV3 theme token contract", () => {
  test("keeps BrowseV3 visual styles on component tokens", () => {
    const source = readRepoFile("src/components/pages/BrowseV3.svelte");
    const style = styleBlock(source);
    const lines = style.split(/\r?\n/);

    const offenders = lines
      .map((text, index) => ({ line: index + 1, text }))
      .filter(({ text }) => {
        const trimmed = text.trim();
        if (!trimmed || trimmed.startsWith("/*")) return false;
        if (trimmed.includes("--" + "n-")) return true;
        if (/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|linear-gradient\(|radial-gradient\(/.test(trimmed)) return true;
        const declaration = trimmed.match(/^([-\w]+)\s*:\s*([^;]+);?$/);
        if (!declaration) return false;
        const [, prop, rawValue] = declaration;
        const value = rawValue.trim();
        if ((prop === "box-shadow" || prop.endsWith("backdrop-filter")) && !value.startsWith("var(") && value !== "none") return true;
        if (prop === "z-index" && /^-?\d/.test(value)) return true;
        if (prop === "opacity" && /^0\.\d/.test(value)) return true;
        if (prop === "border-radius" && /^(?:\d|50%)/.test(value)) return true;
        return false;
      });

    expect(offenders, "BrowseV3 style should consume tokens instead of direct visual values").toEqual([]);
  });

  test("defines and consumes every BrowseV3 component token", () => {
    const component = readRepoFile("src/components/pages/BrowseV3.svelte");
    const tokenSources = [
      readRepoFile("src/styles/tokens.css"),
      readRepoFile("src/styles/nocturne-theme.css"),
    ].join("\n");

    const definitions = new Set([...tokenSources.matchAll(/(--component-browse-[\w-]+)\s*:/g)].map((match) => match[1]));
    const consumed = new Set([...component.matchAll(/var\((--component-browse-[\w-]+)/g)].map((match) => match[1]));

    const unused = [...definitions].filter((token) => !consumed.has(token));
    const undefinedTokens = [...consumed].filter((token) => !definitions.has(token));

    expect(definitions.size).toBeGreaterThan(0);
    expect(unused, "all --component-browse-* tokens should be consumed").toEqual([]);
    expect(undefinedTokens, "all consumed --component-browse-* tokens should be defined").toEqual([]);
  });

  test("keeps the setup status inside the Search empty-state slot", () => {
    const source = readRepoFile("src/components/pages/BrowseV3.svelte");
    const emptyStateStart = source.indexOf('{:else if searchEmptyStateMessage}');
    const setupStatusStart = source.indexOf('<div class="setup-banner">');
    const searchStyles = styleBlock(source);

    expect(emptyStateStart).toBeGreaterThan(-1);
    expect(setupStatusStart).toBeGreaterThan(emptyStateStart);
    expect(searchStyles.match(/\.setup-banner\s*\{([\s\S]*?)\}/)?.[1] ?? "").not.toMatch(/position\s*:\s*(?:fixed|absolute)/);
  });

  test("keeps the taste profile inside the visible Search viewport", () => {
    const source = readRepoFile("src/components/pages/BrowseV3.svelte");
    const styles = styleBlock(source);
    const landingRules = Array.from(styles.matchAll(/\.searchLanding\s*\{([\s\S]*?)\}/g), (match) => match[1] ?? "");
    const panelRules = Array.from(styles.matchAll(/\.searchInsightPanel\s*\{([\s\S]*?)\}/g), (match) => match[1] ?? "");

    expect(landingRules.some((rule) => rule.includes("container-type: size"))).toBe(true);
    expect(panelRules.some((rule) => rule.includes("height: var(--component-browse-searchinsightpanel-max-height)"))).toBe(true);
    expect(panelRules.some((rule) => rule.includes("max-height: var(--component-browse-searchinsightpanel-max-height)"))).toBe(true);
    expect(styles).toMatch(/@container\s*\(width\s*<\s*1100px\)[\s\S]*?\.searchInsightPanel\s*\{\s*display:\s*none;/);
  });

  test("keeps Discover filters horizontal and the cover catalog full width", () => {
    const source = readRepoFile("src/components/pages/BrowseV3.svelte");
    const styles = styleBlock(source);
    const dbarRules = styleRules(styles, ".dbar").join("\n");
    const triggerRule = lastStyleRule(styles, ".fs");
    const popoverRule = lastStyleRule(styles, ".discoverFilterPopover");
    const genreListRule = lastStyleRule(styles, ".genrePickerList");
    const gridRule = lastStyleRule(styles, ".discoverPanel .tagGrid");

    expect(source).toContain('class="dbar"');
    expect(source).not.toContain('class="splitSidebar catalogSidebar"');
    expect(dbarRules).toContain("display: flex;");
    expect(dbarRules).toContain("flex-wrap: wrap;");
    expect(triggerRule).toContain("border: 0;");
    expect(triggerRule).toContain("background: transparent;");
    expect(popoverRule).toContain("var(--ep-win-hair)");
    expect(popoverRule).toContain("var(--ep-win-stars)");
    expect(popoverRule).toContain("var(--ep-win-fill)");
    expect(popoverRule).toContain("var(--ep-win-shadow)");
    expect(genreListRule).toContain("repeat(3, minmax(0, 1fr))");
    expect(gridRule).toContain("repeat(auto-fill, minmax(132px, 1fr))");
    expect(gridRule).toContain("gap: 28px 22px;");
    expect(gridRule).toContain("margin-top: 16px;");
  });
});
