import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  readFile: vi.fn(async (_command: string, args: { path: string }) => args.path?.startsWith("large-") ? "a".repeat(2 * 1024 * 1024) : "AQID"),
  convertFileSrc: vi.fn((path: string, protocol: string) => `${protocol}://${path}`),
  revoked: vi.fn(),
  created: 0,
}));

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: mocks.convertFileSrc }));
vi.mock("../tauri/invoke", () => ({ invoke: mocks.readFile }));

import {
  filePathAsStableUrl,
  readFileAsDataUrl,
  readFileAsObjectUrl,
  removeUnusedBookAssets,
  revokeCachedFileObjectUrl,
} from "./storage";

beforeEach(() => {
  mocks.readFile.mockClear();
  mocks.convertFileSrc.mockClear();
  mocks.revoked.mockClear();
  mocks.created = 0;
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => `blob:test-${++mocks.created}`),
    revokeObjectURL: mocks.revoked,
  });
});

it("promotes stable URL cache hits and evicts the least recently used entry", () => {
  const first = filePathAsStableUrl("lru-promote-0");
  filePathAsStableUrl("lru-promote-1");
  expect(filePathAsStableUrl("lru-promote-0")).toBe(first);
  for (let index = 2; index <= 256; index += 1) filePathAsStableUrl(`lru-promote-${index}`);
  filePathAsStableUrl("lru-promote-0");
  filePathAsStableUrl("lru-promote-1");
  expect(mocks.convertFileSrc).toHaveBeenCalledTimes(258);
});

it("revokes object URLs evicted by the LRU bound", async () => {
  const first = await readFileAsObjectUrl("object-lru-0");
  for (let index = 1; index <= 96; index += 1) await readFileAsObjectUrl(`object-lru-${index}`);
  expect(mocks.revoked).toHaveBeenCalledWith(first);
  revokeCachedFileObjectUrl("object-lru-1");
  expect(mocks.revoked).toHaveBeenCalledTimes(2);
});

it("returns large data URLs without caching them", async () => {
  const path = `large-${Date.now()}.bin`;
  const first = await readFileAsDataUrl(path);
  const second = await readFileAsDataUrl(path);
  expect(first).toBe(second);
  expect(mocks.readFile).toHaveBeenCalledTimes(2);
});

it("keeps a removed book's file while another book still uses it", async () => {
  await removeUnusedBookAssets({ assetPath: "a.epub", coverPath: "a.jpg" }, [{ assetPath: "a.epub", coverPath: "b.jpg" }]);
  expect(mocks.readFile).toHaveBeenCalledWith("remove_book_assets", { assetPath: null, coverPath: "a.jpg" });
});
