import { describe, expect, test, vi } from "vitest";
import {
  BUILTIN_THEME_CONTRACTS,
  NOCTURNE_HUD_THEME_TOKENS,
  NOCTURNE_THEME_TOKENS,
  HUD_THEME_TOKEN_KEYS,
  THEME_MOTION_PROPERTY_KEYS,
  THEME_MOTION_VARS,
  THEME_TOKEN_KEYS,
} from "./contract";
import {
  CUSTOM_THEME_STYLE_PROPERTIES,
  applyCustomTheme,
  clearCustomThemeProperties,
  getBuiltinExactThemePropertyNames,
  readBuiltinThemeContract,
} from "./provider";

function computedStyle(values: Record<string, string>): CSSStyleDeclaration {
  return { getPropertyValue: (property: string) => values[property] ?? "" } as CSSStyleDeclaration;
}

describe("custom theme provider", () => {
  test("uses exact registry contracts independently from DOM state", () => {
    expect(readBuiltinThemeContract("light")).toEqual({
      tokens: BUILTIN_THEME_CONTRACTS.light.tokens,
      hud: BUILTIN_THEME_CONTRACTS.light.hud,
    });
    expect(readBuiltinThemeContract("warm")).toEqual({
      tokens: BUILTIN_THEME_CONTRACTS.warm.tokens,
      hud: BUILTIN_THEME_CONTRACTS.warm.hud,
    });
  });

  test("does not infer exact CSS properties without a document-owned stylesheet", () => {
    expect(getBuiltinExactThemePropertyNames({} as HTMLElement)).toEqual([]);
  });

  test("reuses the stylesheet scan until the set of sheets changes", () => {
    const themeRule = (properties: string[]) =>
      ({ selectorText: '[data-theme="nocturne"]:not([data-custom-theme])', style: properties }) as unknown as CSSRule;
    const firstRules = [themeRule(["--ep-bg-base", "color"])];
    const firstSheet = { cssRules: firstRules } as unknown as CSSStyleSheet;
    const styleSheets: CSSStyleSheet[] = [firstSheet];
    const element = { ownerDocument: { styleSheets } } as unknown as HTMLElement;

    expect(getBuiltinExactThemePropertyNames(element)).toEqual(["--ep-bg-base"]);

    // Same sheets and rule counts: the cached answer stands, and callers get their own copy.
    const cached = getBuiltinExactThemePropertyNames(element);
    cached.push("--mutated");
    expect(getBuiltinExactThemePropertyNames(element)).toEqual(["--ep-bg-base"]);

    // A rule inserted into a known sheet invalidates the cache.
    firstRules.push(themeRule(["--ep-accent"]));
    expect(getBuiltinExactThemePropertyNames(element)).toEqual(["--ep-accent", "--ep-bg-base"]);

    // So does a new sheet, including one that hides its rules.
    styleSheets.push({ cssRules: [themeRule(["--ep-ink-1"])] } as unknown as CSSStyleSheet);
    styleSheets.push({
      get cssRules(): CSSRuleList {
        throw new DOMException("cross-origin", "SecurityError");
      },
    } as unknown as CSSStyleSheet);
    expect(getBuiltinExactThemePropertyNames(element)).toEqual(["--ep-accent", "--ep-bg-base", "--ep-ink-1"]);
  });

  test("applies only allowlisted properties through setProperty", () => {
    const style = {
      setProperty: vi.fn(),
      removeProperty: vi.fn(),
    } as unknown as CSSStyleDeclaration;
    const attributes = new Map<string, string>();
    const element = {
      style,
      setAttribute: (key: string, value: string) => attributes.set(key, value),
      removeAttribute: (key: string) => attributes.delete(key),
    } as unknown as HTMLElement;
    const raw = {
      version: 3,
      id: "custom:test",
      name: "Test",
      tokens: { ...NOCTURNE_THEME_TOKENS, accent: "#abcdef" },
      hud: NOCTURNE_HUD_THEME_TOKENS,
      motion: "minimal",
    };
    const baseValues = Object.fromEntries([
      ...Object.entries(NOCTURNE_THEME_TOKENS).map(([key, value]) => [`--${key}`, value]),
      ...Object.entries(NOCTURNE_HUD_THEME_TOKENS).map(([key, value]) => [`--${key}`, value]),
    ]);

    expect(applyCustomTheme(element, raw, () => computedStyle(baseValues))).toBe(true);
    expect(attributes.get("data-theme")).toBe("nocturne");
    expect(attributes.get("data-custom-theme")).toBe("custom:test");
    expect(style.setProperty).toHaveBeenCalledWith("--accent", "#abcdef");
    expect(style.setProperty).toHaveBeenCalledWith("--color-shadow-source", "#000000");
    expect(style.setProperty).toHaveBeenCalledWith("--color-highlight-source", "#ffffff");
    expect(style.setProperty).toHaveBeenCalledWith(
      "--motion-duration-fast",
      THEME_MOTION_VARS.minimal["--motion-duration-fast"],
    );
    expect(style.setProperty).toHaveBeenCalledWith(
      "--motion-easing-standard",
      THEME_MOTION_VARS.minimal["--motion-easing-standard"],
    );
    expect(style.setProperty).toHaveBeenCalledWith("--sidebar-width", "var(--hud-sidebar-width)");
    expect(style.setProperty).toHaveBeenCalledTimes(
      THEME_TOKEN_KEYS.length + HUD_THEME_TOKEN_KEYS.length + THEME_MOTION_PROPERTY_KEYS.length + 1,
    );
    expect(style.setProperty).not.toHaveBeenCalledWith("--t-fast", expect.anything());
  });

  test("clears every custom property when returning to a builtin", () => {
    const style = { removeProperty: vi.fn() } as unknown as CSSStyleDeclaration;
    const element = { style, removeAttribute: vi.fn() } as unknown as HTMLElement;

    clearCustomThemeProperties(element);

    expect(style.removeProperty).toHaveBeenCalledTimes(CUSTOM_THEME_STYLE_PROPERTIES.length);
    expect(element.removeAttribute).toHaveBeenCalledWith("data-custom-theme");
  });

  test("rejects invalid stored documents before touching the element", () => {
    const element = {
      style: { setProperty: vi.fn(), removeProperty: vi.fn() },
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
    } as unknown as HTMLElement;

    expect(applyCustomTheme(element, { id: "custom:bad", tokens: { accent: "red; } body { color: red" } })).toBe(false);
    expect(element.style.setProperty).not.toHaveBeenCalled();
  });
});
