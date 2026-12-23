import {
  HUD_THEME_TOKEN_KEYS,
  THEME_MOTION_VARS,
  THEME_MOTION_PROPERTY_KEYS,
  THEME_TOKEN_KEYS,
  BUILTIN_THEME_IDS,
  getBuiltinThemeFallbackContract,
  type BuiltinTheme,
  type HudThemeTokens,
  type ThemeMotionPreset,
  type ThemeTokens,
} from "./contract";
import { migrateThemeDocument, resolveThemeDocument } from "./document";

const LEGACY_MOTION_PROPERTIES = ["--t-fast", "--t-base", "--t-slow"] as const;

export const CUSTOM_THEME_STYLE_PROPERTIES = [
  ...THEME_TOKEN_KEYS.map((key) => `--${key}` as const),
  ...HUD_THEME_TOKEN_KEYS.map((key) => `--${key}` as const),
  ...THEME_MOTION_PROPERTY_KEYS,
  ...LEGACY_MOTION_PROPERTIES,
  "--sidebar-width",
] as const;

function nestedCssRules(rule: CSSRule): CSSRule[] {
  if (!("cssRules" in rule)) return [];
  try {
    return Array.from((rule as CSSGroupingRule).cssRules);
  } catch {
    return [];
  }
}

// The scan walks every rule in every stylesheet, so its result is kept until the set of sheets changes
// (a sheet added, removed or replaced, or a top-level rule inserted or deleted). Theme switches call it
// each time, and rescanning made each switch slower in step with the size of the app's CSS.
let exactPropertyCache: { document: Document; signature: unknown[]; names: string[] } | null = null;

function styleSheetSignature(document: Document): unknown[] {
  const signature: unknown[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let length = -1;
    try {
      length = sheet.cssRules.length;
    } catch {
      // A cross-origin sheet hides its rules; it still counts by identity.
    }
    signature.push(sheet, length);
  }
  return signature;
}

function sameSignature(a: unknown[], b: unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function getBuiltinExactThemePropertyNames(element: HTMLElement): string[] {
  const document = element.ownerDocument;
  if (!document) return [];
  const signature = styleSheetSignature(document);
  if (exactPropertyCache?.document === document && sameSignature(exactPropertyCache.signature, signature)) {
    return [...exactPropertyCache.names];
  }
  const selectors = new Set(
    BUILTIN_THEME_IDS.map((base) => `[data-theme="${base}"]:not([data-custom-theme])`),
  );
  const properties = new Set<string>();
  const pending = Array.from(document.styleSheets).flatMap((sheet) => {
    try {
      return Array.from(sheet.cssRules);
    } catch {
      return [];
    }
  });

  // An index walk, not shift(): shifting a list of thousands of rules made the scan quadratic.
  for (let index = 0; index < pending.length; index += 1) {
    const rule = pending[index];
    if ("selectorText" in rule && "style" in rule) {
      const selectorsInRule = String((rule as CSSStyleRule).selectorText)
        .split(",")
        .map((selector) => selector.trim());
      if (selectorsInRule.some((selector) => selectors.has(selector))) {
        for (const property of Array.from((rule as CSSStyleRule).style)) {
          if (property.startsWith("--")) properties.add(property);
        }
      }
    }
    pending.push(...nestedCssRules(rule));
  }
  const names = [...properties].sort();
  exactPropertyCache = { document, signature, names };
  return [...names];
}

function readProperties(
  element: HTMLElement,
  properties: readonly string[],
  readStyle: (element: Element) => CSSStyleDeclaration,
): Map<string, string> {
  const style = readStyle(element);
  return new Map(properties.map((property) => [property, style.getPropertyValue(property).trim()]));
}

export function clearCustomThemeProperties(element: HTMLElement): void {
  for (const property of CUSTOM_THEME_STYLE_PROPERTIES) {
    element.style.removeProperty(property);
  }
  for (const property of getBuiltinExactThemePropertyNames(element)) {
    element.style.removeProperty(property);
  }
  element.removeAttribute("data-custom-theme");
}

export function readComputedThemeContract(
  element: HTMLElement,
  base: BuiltinTheme,
  readStyle: (element: Element) => CSSStyleDeclaration = getComputedStyle,
): { tokens: ThemeTokens; hud: HudThemeTokens } {
  const computed = readStyle(element);
  const fallback = getBuiltinThemeFallbackContract(base);
  const tokens = Object.fromEntries(
    THEME_TOKEN_KEYS.map((key) => [key, computed.getPropertyValue(`--${key}`).trim() || fallback.tokens[key]]),
  ) as unknown as ThemeTokens;
  const hud = Object.fromEntries(
    HUD_THEME_TOKEN_KEYS.map((key) => [key, computed.getPropertyValue(`--${key}`).trim() || fallback.hud[key]]),
  ) as unknown as HudThemeTokens;
  return { tokens, hud };
}

export function readBuiltinThemeContract(base: BuiltinTheme): { tokens: ThemeTokens; hud: HudThemeTokens } {
  const contract = getBuiltinThemeFallbackContract(base);
  return { tokens: contract.tokens, hud: contract.hud };
}

export function applyThemeContract(
  element: HTMLElement,
  tokens: ThemeTokens,
  hud: HudThemeTokens,
  motion: ThemeMotionPreset,
): void {
  for (const key of THEME_TOKEN_KEYS) {
    element.style.setProperty(`--${key}`, tokens[key]);
  }
  for (const key of HUD_THEME_TOKEN_KEYS) {
    element.style.setProperty(`--${key}`, hud[key]);
  }
  for (const [property, value] of Object.entries(THEME_MOTION_VARS[motion])) {
    element.style.setProperty(property, value);
  }
  element.style.setProperty("--sidebar-width", "var(--hud-sidebar-width)");
}

export function applyCustomTheme(
  element: HTMLElement,
  storedTheme: unknown,
  readStyle?: (element: Element) => CSSStyleDeclaration,
): boolean {
  const result = migrateThemeDocument(storedTheme);
  if (!result.ok) return false;

  clearCustomThemeProperties(element);
  element.setAttribute("data-theme", result.document.base);
  const exactProperties = getBuiltinExactThemePropertyNames(element);
  const builtinExactValues = readProperties(element, exactProperties, readStyle ?? getComputedStyle);
  const base = readComputedThemeContract(element, result.document.base, readStyle);
  const resolved = resolveThemeDocument(result.document, base.tokens, base.hud);

  element.setAttribute("data-custom-theme", result.document.id);
  if (exactProperties.length > 0) {
    applyThemeContract(
      element,
      base.tokens,
      base.hud,
      getBuiltinThemeFallbackContract(result.document.base).motion,
    );
    const baseFallbackValues = readProperties(element, exactProperties, readStyle ?? getComputedStyle);
    applyThemeContract(element, resolved.tokens, resolved.hud, result.document.motion);
    const customFallbackValues = readProperties(element, exactProperties, readStyle ?? getComputedStyle);

    for (const property of exactProperties) {
      const exact = builtinExactValues.get(property);
      if (
        exact
        && baseFallbackValues.get(property) === customFallbackValues.get(property)
      ) {
        element.style.setProperty(property, exact);
      }
    }
    return true;
  }

  applyThemeContract(element, resolved.tokens, resolved.hud, result.document.motion);
  return true;
}
