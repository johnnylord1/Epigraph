import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../store/state.svelte";
import { panelLook, panelPatch } from "./prosePanel";

describe("prose panel edits", () => {
  it("shows new novel colors again after custom colors were switched off", () => {
    expect(panelPatch("novel", { proseReaderTextColor: "#111111" })).toEqual({ proseReaderTextColor: "#111111", novelCustomColors: undefined });
    expect(panelPatch("novel", { proseReaderFontSize: 20 })).toEqual({ proseReaderFontSize: 20 });
  });

  it("writes a book's own colors without touching the novel switch", () => {
    expect(panelPatch("book", { proseReaderTextColor: "#111111" })).toEqual({ bookProseReaderTextColor: "#111111" });
  });

  it("reports the theme's own colors while custom colors are off", () => {
    const settings = { ...DEFAULT_SETTINGS, proseReaderTextColor: "#111111", proseReaderBackgroundColor: "#eeeeee" };
    expect(panelLook("novel", settings).proseReaderTextColor).toBe("#111111");
    expect(panelLook("novel", { ...settings, novelCustomColors: false }).proseReaderTextColor).not.toBe("#111111");
  });
});
