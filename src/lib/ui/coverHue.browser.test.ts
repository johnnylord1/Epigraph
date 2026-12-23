import { afterEach, expect, it, vi } from "vitest";
import { fallbackCoverHue, peekCoverHue, resolveCoverHue } from "./coverHue";

/** What the app gets when the browser answers a readable request with the copy it cached for an ordinary `<img>`. */
class RefusedImage {
  crossOrigin = "";
  decoding = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_url: string) {
    queueMicrotask(() => this.onerror?.());
  }
}

async function coverFile(color: string): Promise<Blob> {
  const canvas = new OffscreenCanvas(24, 36);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 24, 36);
  return canvas.convertToBlob({ type: "image/png" });
}

afterEach(() => vi.unstubAllGlobals());

it("reads the color of a cover the browser already cached for display", async () => {
  const url = "http://127.0.0.1:4577/api/v1/manga/1/thumbnail?teal";
  const fetchMock = vi.fn(async () => new Response(await coverFile("rgb(40, 90, 99)")));
  vi.stubGlobal("Image", RefusedImage);
  vi.stubGlobal("fetch", fetchMock);

  const hue = await resolveCoverHue(url, "A teal cover");

  expect(hue).toBeGreaterThan(190);
  expect(hue).toBeLessThan(230);
  expect(peekCoverHue(url)).toBe(hue);
  expect(fetchMock).toHaveBeenCalledWith(url, { cache: "no-store" });
});

it("tries again next time when the cover could not be read", async () => {
  const url = "http://127.0.0.1:4577/api/v1/manga/2/thumbnail?offline";
  vi.stubGlobal("Image", RefusedImage);
  const fetchMock = vi.fn<() => Promise<Response>>().mockRejectedValueOnce(new TypeError("Failed to fetch"));
  vi.stubGlobal("fetch", fetchMock);
  expect(await resolveCoverHue(url, "Offline")).toBe(fallbackCoverHue("Offline"));

  fetchMock.mockResolvedValueOnce(new Response(await coverFile("rgb(40, 90, 99)")));
  expect(await resolveCoverHue(url, "Offline")).toBeLessThan(230);
});
