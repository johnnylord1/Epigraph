import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8").replace(/\r\n/g, "\n");
const app = read("src/App.svelte");
const layout = read("src/components/layout/Layout.svelte");

describe("shell behind the reader", () => {
  test("stays mounted as one instance outside the reader branches", () => {
    expect(app.match(/<LayoutView\b/g)).toHaveLength(1);
    expect(app).toMatch(/\{#if shellMounted\}[\s\S]*?class="shell-host" class:is-covered=\{!!readerSurface\}[\s\S]*?<LayoutView\b/);
  });

  test("skips rendering while covered without losing scroll positions", () => {
    expect(app).toMatch(/\.shell-host\.is-covered \{\s*content-visibility: hidden;/);
    expect(app).toMatch(/@supports not \(content-visibility: hidden\) \{\s*\.shell-host\.is-covered \{\s*visibility: hidden;/);
  });

  test("draws one title bar and no migration dialog while a reader is open", () => {
    expect(layout).toMatch(/\{#if !readerActive\}\s*<ShellTitleBar\b/);
    expect(layout).toMatch(/\{#if !readerActive\}\s*<MigrationDialogLayer \/>/);
  });
});
