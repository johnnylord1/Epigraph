import { cleanup, render, screen } from "@testing-library/svelte";
import { page } from "@vitest/browser/context";
import { expect, test } from "vitest";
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
    const notice = await screen.findByText(/restored without its EPUB or PDF file/);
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

test("marking a book unread takes it back to the start and offers to start it", async () => {
  await page.viewport(1280, 800);
  const previousBooks = store.books;
  const previousProgress = store.bookProgress;
  const previousId = store.activeBookId;
  try {
    const book = normalizeLoadedBook({
      id: "read-book", title: "Read book", subtype: "pdf", assetPath: "C:/books/read.pdf", pageCount: 100,
    });
    store.books = [book];
    store.bookProgress = [{
      bookId: book.id, renderer: "pdf", progressPercent: 0.4, pageIndex: 40, totalPages: 100, lastReadAt: 1,
      location: null, href: null,
    }];
    store.activeBookId = book.id;
    const { container } = render(BookDetail);
    const ribbonAction = () => container.querySelector(".focus-ribbon")?.textContent ?? "";
    await expect.poll(ribbonAction).toContain("Continue reading");

    await page.getByRole("button", { name: "Contents options" }).click();
    await page.getByRole("button", { name: "Mark all unread" }).click({ timeout: 5000 });

    const saved = store.bookProgress.find((progress) => progress.bookId === book.id);
    expect(saved?.progressPercent).toBe(0);
    expect(saved?.resetAt).toBeGreaterThan(0);
    await expect.poll(ribbonAction).toContain("Start reading");
    expect(ribbonAction()).not.toContain("Continue reading");
  } finally {
    cleanup();
    store.activeBookId = previousId;
    store.bookProgress = previousProgress;
    store.books = previousBooks;
  }
});
