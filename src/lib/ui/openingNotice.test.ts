import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toasts = vi.hoisted(() => ({ show: vi.fn(), clear: vi.fn() }));
vi.mock("../../store/state.svelte", () => ({ showProgressToast: toasts.show, clearProgressToast: toasts.clear }));
vi.mock("../i18n/runtime", () => ({ translate: (key: string, values?: Record<string, string>) => [key, ...Object.values(values ?? {})].join(" ") }));

import { openingFailureText, whileOpening } from "./openingNotice";

beforeEach(() => { vi.useFakeTimers(); toasts.show.mockClear(); toasts.clear.mockClear(); });
afterEach(() => { vi.useRealTimers(); });

describe("opening an online book", () => {
  it("says which one once the source takes a moment, and stops saying it when it opens", async () => {
    let answer!: (value: string) => void;
    const opening = whileOpening("A book", () => new Promise<string>((resolve) => { answer = resolve; }));
    await vi.advanceTimersByTimeAsync(299);
    expect(toasts.show).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(toasts.show).toHaveBeenCalledWith(expect.any(String), { title: "ui_opening", body: "A book" });
    answer("ok");
    await expect(opening).resolves.toBe("ok");
    expect(toasts.clear).toHaveBeenCalledOnce();
  });

  it("says nothing about a quick source and stops on failure", async () => {
    await expect(whileOpening("A book", async () => { throw new Error("no"); })).rejects.toThrow("no");
    await vi.advanceTimersByTimeAsync(1000);
    expect(toasts.show).not.toHaveBeenCalled();
    expect(toasts.clear).toHaveBeenCalledOnce();
  });

  it("names a source that did not answer instead of showing the raw error", () => {
    expect(openingFailureText(new Error("Novel runtime request source.details timed out."), "Royal Road")).toBe("browse_discover_failedOne Royal Road");
    expect(openingFailureText(new Error("Paid chapter"), "Royal Road")).toBe("Paid chapter");
  });
});
