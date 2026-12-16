// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const tauriFetch = vi.hoisted(() => vi.fn());
const serverFetch = vi.hoisted(() => vi.fn());
vi.mock("../bridge", () => ({ tauriFetch, serverFetch }));

import { clearComicCropCacheForTests, cropComicPageBorders } from "./comicCropAction";

const bitmap = { width: 100, height: 100, close: vi.fn() };
const createBitmap = vi.fn(async () => bitmap);

class CroppingWorker extends EventTarget {
  postMessage({ id }: { id: number }) {
    queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: { id, blob: new Blob(["cropped"]) } })));
  }
  terminate() {}
}

function loadedImage(src: string) {
  const image = document.createElement("img");
  Object.defineProperty(image, "complete", { value: true });
  Object.defineProperty(image, "naturalWidth", { value: 100 });
  image.src = src;
  document.body.append(image);
  return image;
}

beforeEach(() => {
  clearComicCropCacheForTests();
  vi.stubGlobal("Worker", CroppingWorker);
  vi.stubGlobal("createImageBitmap", createBitmap);
  let made = 0;
  // jsdom has no object URLs.
  URL.createObjectURL = vi.fn(() => `blob:crop-${++made}`);
  URL.revokeObjectURL = vi.fn();
  tauriFetch.mockImplementation(async () => new Response("page"));
  serverFetch.mockImplementation(async () => new Response("page"));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test.each([
  ["the reading server through the native client", "http://127.0.0.1:4567/page/1", tauriFetch, serverFetch],
  ["a downloaded page through the web view", "http://asset.localhost/page-1.png", serverFetch, tauriFetch],
])("reads the pixels of %s", async (_name, source, used, unused) => {
  const image = loadedImage(source);
  const action = cropComicPageBorders(image, { pageKey: "page-1", enabled: true });
  await vi.waitFor(() => expect(image.src).toBe("blob:crop-1"));
  expect(used).toHaveBeenCalledWith(source);
  expect(unused).not.toHaveBeenCalled();
  (action as { destroy(): void }).destroy();
});

test("never brings the previous page back when the page changes", async () => {
  const image = loadedImage("data:image/png;base64,AAAA");
  const action = cropComicPageBorders(image, { pageKey: "page-1", enabled: true }) as {
    update(params: { pageKey: string; enabled: boolean }): void;
    destroy(): void;
  };
  await vi.waitFor(() => expect(image.src).toBe("blob:crop-1"));

  image.src = "data:image/png;base64,BBBB";
  action.update({ pageKey: "page-2", enabled: true });
  expect(image.src).toBe("data:image/png;base64,BBBB");
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:crop-1");

  image.dispatchEvent(new Event("load"));
  await vi.waitFor(() => expect(image.src).toBe("blob:crop-2"));

  action.update({ pageKey: "page-2", enabled: false });
  expect(image.src).toBe("data:image/png;base64,BBBB");
  action.destroy();
});
