import { cleanup, render, screen } from "@testing-library/svelte";
import { page } from "@vitest/browser/context";
import { expect, test } from "vitest";
import { MISSING_BOOK_ASSET_MESSAGE } from "../../lib/books/availability";
import { normalizeLoadedBook } from "../../lib/books/libraryState";
import { store } from "../../store/state.svelte";
import BookDetail from "./BookDetail.svelte";

test.each(["epub", "pdf"])("keeps the missing %s file notice clear of the toolbar at minimum size", async (subtype) => {
  await page.viewport(800, 600);
  // The shared screenshot setup otherwise keeps a 1280 × 800 canvas.
  document.body.style.minWidth = "0";
  document.body.style.minHeight = "0";
  const previousBooks = store.books;
  const previousId = store.activeBookId;
  try {
    const book = normalizeLoadedBook({
      id: "restored-book", title: "Restored book", subtype, assetPath: "",
      pageCount: subtype === "pdf" ? 150 : null,
    });
    store.books = [book];
    store.activeBookId = book.id;
    const host = document.createElement("div");
    host.style.cssText = "width: 100%; height: 100%";
    document.body.append(host);
    const { container } = render(BookDetail, { target: host });
    const notice = await screen.findByText(MISSING_BOOK_ASSET_MESSAGE);
    const header = container.querySelector(".focus-chapters-head")!;
    const bounds = notice.getBoundingClientRect();
    expect(bounds.width).toBeGreaterThan(0);
    expect(bounds.top).toBeGreaterThanOrEqual(header.getBoundingClientRect().bottom);
    expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
    for (const button of header.querySelectorAll("button")) {
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    }
  } finally {
    cleanup();
    store.activeBookId = previousId;
    store.books = previousBooks;
  }
});
