import { afterEach, describe, expect, it, vi } from "vitest";
import { setAskBeforeLibraryRefresh, shouldAskBeforeLibraryRefresh } from "./refreshPrompt";

describe("library refresh confirmation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("respects the existing opt-out and allows restoring the confirmation for one profile", () => {
    const values = new Map([
      ["epigraph.library.refresh.ask-before-run.work", "never"],
    ]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });

    expect(shouldAskBeforeLibraryRefresh("Work")).toBe(false);
    expect(shouldAskBeforeLibraryRefresh("personal")).toBe(true);

    setAskBeforeLibraryRefresh("work", true);
    expect(shouldAskBeforeLibraryRefresh("work")).toBe(true);

    setAskBeforeLibraryRefresh("personal", false);
    expect(shouldAskBeforeLibraryRefresh("personal")).toBe(false);
    expect(shouldAskBeforeLibraryRefresh("work")).toBe(true);
  });
});
