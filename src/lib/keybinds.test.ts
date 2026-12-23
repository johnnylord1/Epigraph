import { describe, expect, it } from "vitest";
import { assignKeybind, DEFAULT_KEYBINDS, isAppKeybind } from "./keybinds";

describe("assignKeybind", () => {
  it("gives a free key to the action and touches nothing else", () => {
    const { keybinds, swappedWith } = assignKeybind(DEFAULT_KEYBINDS, "toggleBookmark", "b");
    expect(swappedWith).toBeNull();
    expect(keybinds).toEqual({ ...DEFAULT_KEYBINDS, toggleBookmark: "b" });
  });

  it("swaps with the action that already used the key, so no action is left without one", () => {
    const { keybinds, swappedWith } = assignKeybind(DEFAULT_KEYBINDS, "toggleBookmark", "F");
    expect(swappedWith).toBe("toggleFullscreen");
    expect(keybinds.toggleBookmark).toBe("F");
    expect(keybinds.toggleFullscreen).toBe(DEFAULT_KEYBINDS.toggleBookmark);
    expect(new Set(Object.values(keybinds)).size).toBe(Object.keys(DEFAULT_KEYBINDS).length);
  });

  it("recording the same key again changes nothing", () => {
    expect(assignKeybind(DEFAULT_KEYBINDS, "toggleBookmark", "m")).toEqual({ keybinds: DEFAULT_KEYBINDS, swappedWith: null });
  });

  it("knows the shortcuts the app keeps for itself", () => {
    expect(isAppKeybind("Ctrl+K")).toBe(true);
    expect(isAppKeybind("ctrl+ArrowLeft")).toBe(false);
  });
});
