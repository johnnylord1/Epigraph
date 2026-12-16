import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import "../../lib/i18n/runtime";
import LibraryRefreshModal from "./LibraryRefreshModal.svelte";

function renderModal(overrides: { section?: "comics" | "books"; busy?: boolean } = {}) {
  const props = {
    section: "comics" as const,
    busy: false,
    comics: { count: 108, updated: ["Reading", "Weekly"], skipped: ["Completed"] },
    books: { count: 31, updated: ["Reading", "Web novels"], skipped: ["Finished"] },
    onRun: vi.fn(),
    onOpenSettings: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(LibraryRefreshModal, { props });
  return props;
}

afterEach(() => cleanup());

describe("LibraryRefreshModal", () => {
  test("shows counts and read-only update categories, then refreshes the selected kinds", async () => {
    const props = renderModal();

    expect(screen.getByRole("dialog", { name: "Refresh library" })).toBeTruthy();
    expect(screen.getByRole("dialog").querySelector("header p")?.textContent).toContain("Look for new chapters");
    expect(screen.getByRole("dialog").querySelector("header p")?.textContent).toContain("108 works");
    expect(screen.getAllByText("Updated").some((label) => label.parentElement?.textContent?.includes("Reading · Weekly"))).toBe(true);
    expect(screen.getAllByText("Skipped").some((label) => label.parentElement?.textContent?.includes("Completed"))).toBe(true);
    await fireEvent.click(screen.getByRole("checkbox", { name: "Books 31 works" }));
    await fireEvent.click(screen.getByRole("checkbox", { name: "Don't ask again" }));
    await fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(props.onRun).toHaveBeenCalledWith({ comics: true, books: true, dontAskAgain: true });
  });

  test("checks only the active kind by default", () => {
    renderModal({ section: "books" });
    expect((screen.getByRole("checkbox", { name: "Books 31 works" }) as HTMLButtonElement).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByRole("checkbox", { name: "Comics 108 works" }) as HTMLButtonElement).getAttribute("aria-checked")).toBe("false");
  });

  test("closes with Escape and the backdrop", async () => {
    const props = renderModal();

    await fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    const [backdrop] = screen.getAllByRole("button", { name: "Close refresh dialog" });
    await fireEvent.click(backdrop);
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  test("stays open and inert while a refresh is running", async () => {
    const props = renderModal({ busy: true });

    await fireEvent.keyDown(window, { key: "Escape" });
    expect((screen.getByRole("button", { name: "Refresh" }) as HTMLButtonElement).disabled).toBe(true);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(props.onRun).not.toHaveBeenCalled();
  });
});
