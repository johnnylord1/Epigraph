import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  BUILTIN_THEMES,
  EP_THEME_TOKEN_KEYS,
  HUD_THEME_TOKEN_KEYS,
  THEME_MOTION_PROPERTY_KEYS,
  THEME_TOKEN_KEYS,
} from "./contract";
import { renderBuiltinThemesCss } from "./builtinCss";

const ROOT = process.cwd();
const GENERATED_PATH = resolve(ROOT, "src/styles/builtin-themes.generated.css");

function rootDeclarations(source: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const [, block] of source.matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const [, property, value] of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      declarations.set(property, value.trim());
    }
  }
  return declarations;
}

describe("generated builtin theme CSS", () => {
  test("matches the canonical TypeScript contracts exactly", () => {
    expect(readFileSync(GENERATED_PATH, "utf8")).toBe(renderBuiltinThemesCss());
  });

  test("publishes every token, HUD value and motion property once per builtin", () => {
    const css = renderBuiltinThemesCss();
    const expectedDeclarations =
      BUILTIN_THEMES.length
      * (THEME_TOKEN_KEYS.length + HUD_THEME_TOKEN_KEYS.length + EP_THEME_TOKEN_KEYS.length + THEME_MOTION_PROPERTY_KEYS.length);

    expect(Array.from(css.matchAll(/^\s+--[\w-]+:/gm))).toHaveLength(expectedDeclarations);
    for (const { id } of BUILTIN_THEMES) {
      expect(css.match(new RegExp(`\\[data-theme="${id}"\\]`, "g"))).toHaveLength(1);
    }
  });

  test("keeps manual builtin contracts out of theme implementation CSS", () => {
    const fallback = readFileSync(resolve(ROOT, "src/styles/tokens.css"), "utf8");
    const nocturne = readFileSync(resolve(ROOT, "src/styles/nocturne-theme.css"), "utf8");

    for (const { id } of BUILTIN_THEMES.filter(({ id }) => id !== "nocturne")) {
      expect(fallback).not.toContain(`[data-theme="${id}"]`);
    }

    const nocturneRoot = nocturne.slice(
      nocturne.indexOf('[data-theme="nocturne"] {'),
      nocturne.indexOf('[data-theme="nocturne"] {') + 600,
    );
    for (const key of THEME_TOKEN_KEYS) expect(nocturneRoot).not.toContain(`--${key}:`);
  });

  test("keeps identical fallback declarations out of the Nocturne root layer", () => {
    const fallback = rootDeclarations(readFileSync(resolve(ROOT, "src/styles/tokens.css"), "utf8"));
    const nocturne = rootDeclarations(readFileSync(resolve(ROOT, "src/styles/nocturne-theme.css"), "utf8"));
    const duplicates = [...nocturne].filter(([property, value]) => fallback.get(property) === value);

    expect(duplicates).toEqual([]);
    expect(nocturne.get("--hud-scale")).toBe("1");
  });
});
