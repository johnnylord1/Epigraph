import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ACTIVE_SOURCES_FILES = [
  "src/components/pages/SourcesView.svelte",
  "src/components/pages/ExtensionSettingsPanel.svelte",
] as const;

const SOURCES_TOKEN_CONSUMER_FILES = [
  ...ACTIVE_SOURCES_FILES,
  "src/styles/nocturne-port.css",
] as const;

const TOKEN_SOURCE_FILES = [
  "src/styles/tokens.css",
  "src/styles/nocturne-theme.css",
] as const;

function read(file: string): string {
  return readFileSync(file, "utf8");
}

function lastStyleRule(source: string, selector: string) {
  const styles = source.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return Array.from(styles.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "g")), (match) => match[1] ?? "").at(-1) ?? "";
}

describe("Sources theme token contract", () => {
  it("keeps active Sources components free of direct visual values and Nocturne internals", () => {
    const directVisualPattern =
      /(?<!\{)#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|linear-gradient\(|radial-gradient\(|backdrop-filter:\s*blur|box-shadow:\s*[^;]*rgba/i;
    const nocturneInternalPrefix = "--" + "n-";
    const violations = ACTIVE_SOURCES_FILES.flatMap((file) =>
      read(file)
        .split(/\r?\n/)
        .map((line, index) => ({ file, line: index + 1, text: line }))
        .filter(({ text }) => directVisualPattern.test(text) || text.includes(nocturneInternalPrefix)),
    );

    expect(violations).toEqual([]);
  });

  it("consumes every component Sources token defined for the milestone", () => {
    const definitions = new Set<string>();
    for (const file of TOKEN_SOURCE_FILES) {
      const contents = read(file);
      for (const match of contents.matchAll(/--component-sources-[A-Za-z0-9_-]+\s*:/g)) {
        definitions.add(match[0].slice(0, -1).trim());
      }
    }

    const componentContents = SOURCES_TOKEN_CONSUMER_FILES.map(read).join("\n");
    const unused = [...definitions].filter((token) => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return !new RegExp(`var\\(${escaped}(?:[,)]|\\s)`).test(componentContents);
    });

    expect(unused).toEqual([]);
  });

  it("uses the mockup extension row proportions and a name-based initial badge", () => {
    const source = read("src/components/pages/SourcesView.svelte");
    const rowRule = Array.from(source.matchAll(/\.extensionCard\s*\{([^}]*)\}/g), (match) => match[1] ?? "")
      .find((rule) => rule.includes("130px 150px 150px")) ?? "";
    const initialRule = lastStyleRule(source, ".extensionInitial");
    const iconRule = lastStyleRule(source, ".extensionCardIcon");

    expect(rowRule).toContain("grid-template-columns: 34px minmax(0, 1fr) 130px 150px 150px;");
    expect(rowRule).toContain("height: 54px;");
    expect(rowRule).toContain("padding: 0 10px;");
    expect(rowRule).toContain("margin: 0 -10px;");
    expect(rowRule).toContain("border-radius: var(--ep-radius-md);");
    expect(source).toContain('<span class="extensionIconWrap">');
    expect(source).toContain('class="extensionCardIcon extensionInitial"');
    expect(iconRule).toContain("background: var(--ep-accent-soft);");
    expect(initialRule).toContain("color: var(--ep-accent);");
  });

  it("keeps repository setup inside the Sources empty state", () => {
    const source = read("src/components/pages/SourcesView.svelte");
    const emptyStateStart = source.indexOf('{:else if groups.length === 0}');
    const setupStatusStart = source.indexOf('<div class="setupWrap">');
    const setupStyles = source.match(/\.setupWrap\s*\{([\s\S]*?)\}/)?.[1] ?? "";

    expect(emptyStateStart).toBeGreaterThan(-1);
    expect(setupStatusStart).toBeGreaterThan(emptyStateStart);
    expect(setupStyles).not.toMatch(/position\s*:\s*(?:fixed|absolute)/);
  });

  it("closes every Sources utility panel with Escape", () => {
    const source = read("src/components/pages/SourcesView.svelte");

    expect(source).toMatch(/function handleUtilityPanelKeydown\(event: KeyboardEvent\)/);
    expect(source).toMatch(/<svelte:window onkeydown=\{handleUtilityPanelKeydown\}\s*\/>/);
  });

  it("uses a readable foreground token for the active source tab", () => {
    const source = read("src/components/pages/SourcesView.svelte");
    const activeTabRule = Array.from(source.matchAll(/\.tab\.active\s*\{([\s\S]*?)\}/g), (match) => match[1] ?? "").at(-1) ?? "";

    expect(activeTabRule).toContain("var(--ep-ink-1)");
    expect(activeTabRule).not.toContain("var(--component-sources-primary-ink)");
  });

  it("shows count tabs, a quiet toolbar, and row actions in the Sources workspace", () => {
    const source = read("src/components/pages/SourcesView.svelte");
    const actionRule = lastStyleRule(source, ".headerAction.sourceActionLink");
    const separatorRule = lastStyleRule(source, ".sourceTabSeparator");

    expect(source).toContain('class="sourceTabs"');
    expect(source).toContain('class="sourceTabCount" aria-hidden="true"');
    expect(source).toContain("installedCount");
    expect(source).toContain("availableCount");
    expect(source).toContain('class="sourceTabSeparator" aria-hidden="true"');
    expect(source).toContain('class="headerAction sourceActionLink"');
    expect(source).toContain('class="extensionVersion"');
    expect(source).toContain('extensionRowActions');
    expect(source).toContain('role="switch"');
    expect(actionRule).toContain("border: 0;");
    expect(actionRule).toContain("background: transparent;");
    expect(separatorRule).toContain("border-left: 1px solid var(--ep-line);");
  });

  it("keeps the toolbar refresh action readable as a secondary control", () => {
    const source = read("src/components/pages/SourcesView.svelte");
    const refreshButtonRule = source.match(/\.refreshAction\s*\{([\s\S]*?)\}/)?.[1] ?? "";

    expect(refreshButtonRule).toContain("var(--component-sources-control-fg)");
    expect(refreshButtonRule).not.toContain("var(--component-sources-primary-ink)");
  });

  it("uses dedicated overview tokens for hover and selected states", () => {
    const source = read("src/components/pages/SourcesView.svelte");
    const overviewButtonRule = source.match(/\.sourcesOverview > button\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    const activeRule = source.match(/\.sourcesOverview > button\.active\s*\{([\s\S]*?)\}/)?.[1] ?? "";

    expect(overviewButtonRule).toContain("padding-inline: var(--space-sm)");
    expect(activeRule).toContain("var(--component-sources-overview-active-bg)");
    expect(activeRule).toContain("var(--component-sources-overview-active-fg)");
  });

  it("keeps the APK install action readable with dedicated modal tokens", () => {
    const source = read("src/components/pages/SourcesView.svelte");
    const installButtonRule = source.match(/\.apkInstallButton\s*\{([\s\S]*?)\}/)?.[1] ?? "";

    expect(installButtonRule).toContain("var(--component-sources-apk-install-bg)");
    expect(installButtonRule).toContain("var(--component-sources-apk-install-fg)");
    expect(installButtonRule).not.toContain("var(--component-sources-primary-ink)");
  });
});
