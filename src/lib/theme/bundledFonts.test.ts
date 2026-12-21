import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const stylesDir = resolve(process.cwd(), "src/styles");
const fontDir = resolve(process.cwd(), "src/assets/fonts/google");
const fontsCss = readFileSync(resolve(stylesDir, "fonts.generated.css"), "utf8");

describe("bundled fonts", () => {
  // One failed remote @import fails the whole stylesheet, and the app never starts without a network.
  it("loads no stylesheet or font from the network", () => {
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    expect(html).not.toMatch(/<link[^>]+href="https?:/i);
    for (const name of readdirSync(stylesDir).filter((entry) => entry.endsWith(".css"))) {
      const css = readFileSync(resolve(stylesDir, name), "utf8");
      expect(css, name).not.toMatch(/@import\s+(?:url\()?["']?(?:https?:)?\/\//i);
      expect(css, name).not.toMatch(/fonts\.(?:googleapis|gstatic)\.com/i);
    }
  });

  it("ships exactly the files its font faces name", () => {
    const named = new Set([...fontsCss.matchAll(/assets\/fonts\/google\/([\w-]+\.woff2)/g)].map((match) => match[1]));
    expect(named.size).toBeGreaterThan(0);
    for (const name of named) expect(existsSync(resolve(fontDir, name!)), name).toBe(true);
    expect(readdirSync(fontDir).filter((name) => name.endsWith(".woff2")).sort()).toEqual([...named].sort());
  });

  // The icon font is cut down to the icons the app draws, so a new one has to be added to scripts/fetch-fonts.mjs.
  it("covers every Material Symbols icon the app draws", () => {
    const script = readFileSync(resolve(process.cwd(), "scripts/fetch-fonts.mjs"), "utf8");
    const listed = [...(/materialSymbols = \[([^\]]+)\]/.exec(script)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((match) => match[1]);
    const drawn = new Set<string>();
    const src = resolve(process.cwd(), "src");
    for (const entry of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!entry.endsWith(".svelte")) continue;
      for (const match of readFileSync(resolve(src, entry), "utf8").matchAll(/class="[^"]*material-symbols-outlined[^"]*"[^>]*>\s*([^<]*?)\s*</g)) {
        drawn.add(match[1]!);
      }
    }
    expect([...drawn].sort()).toEqual([...listed].sort());
  });
});
