import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(css|svelte)$/.test(file))
  .map((file) => ({ file: file.replaceAll("\\", "/"), text: readFileSync(join("src", file), "utf8") }));

describe("scrollbars", () => {
  // Either property makes WebView2 drop the ::-webkit-scrollbar rules of global.css and draw the system bar, with its
  // arrows.
  it("are drawn by the app everywhere", () => {
    const system = files.filter(({ text }) => /scrollbar-width:\s*(thin|auto)/.test(text)).map(({ file }) => file);
    expect(system).toEqual([]);
  });
});
