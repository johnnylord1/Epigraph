import { beforeEach, expect, test, vi } from "vitest";
import type { BookEntry } from "./types";

const storage = vi.hoisted(() => ({
  canRenderEmbeddedImage: vi.fn(async () => false),
  computeFileSha256: vi.fn(async () => "ab".repeat(32)),
  copyImportedBook: vi.fn(async () => "C:/managed/broken.epub"),
  readFileAsArrayBuffer: vi.fn(async () => new TextEncoder().encode("not a book").buffer),
  removeBookAssets: vi.fn(async () => {}),
  writeBookCover: vi.fn(),
}));
vi.mock("./storage", () => storage);

beforeEach(() => vi.clearAllMocks());

test("a file that is not a book leaves no copy behind", async () => {
  const { importLocalBookFile } = await import("./importFile");
  await expect(importLocalBookFile("C:/books/broken.epub", { existingBooks: [] })).rejects.toThrow();
  expect(storage.removeBookAssets).toHaveBeenCalledWith("C:/managed/broken.epub", null);
});

test("a book already in the library keeps its file when it is imported again and fails", async () => {
  const { importLocalBookFile } = await import("./importFile");
  const { resolveImportedBookFingerprint } = await import("./import");
  const { assetFingerprint } = await resolveImportedBookFingerprint("C:/books/broken.epub", "epub", { computeFileSha256: storage.computeFileSha256 });
  const existing = { id: "kept", assetFingerprint, subtype: "epub" } as BookEntry;
  await expect(importLocalBookFile("C:/books/broken.epub", { existingBooks: [existing] })).rejects.toThrow();
  expect(storage.removeBookAssets).not.toHaveBeenCalled();
});
