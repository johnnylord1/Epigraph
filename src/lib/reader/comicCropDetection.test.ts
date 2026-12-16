import { describe, expect, it } from "vitest";
import { findUniformBorderCrop, type CropPixels } from "./comicCropDetection";

function pixelBuffer(width: number, height: number, color: [number, number, number]): CropPixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) {
    data[offset] = color[0];
    data[offset + 1] = color[1];
    data[offset + 2] = color[2];
    data[offset + 3] = 255;
  }
  return { data, width, height };
}

function paintRect(pixels: CropPixels, left: number, top: number, right: number, bottom: number, color: [number, number, number]) {
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const offset = (y * pixels.width + x) * 4;
      pixels.data[offset] = color[0];
      pixels.data[offset + 1] = color[1];
      pixels.data[offset + 2] = color[2];
    }
  }
}

describe("comic uniform border detection", () => {
  it("finds white scan borders on all four sides", () => {
    const pixels = pixelBuffer(100, 100, [255, 255, 255]);
    paintRect(pixels, 4, 5, 94, 92, [80, 70, 60]);
    expect(findUniformBorderCrop(pixels)).toEqual({ left: 4, top: 5, right: 6, bottom: 8 });
  });

  it("finds black scan borders and preserves the dark page content", () => {
    const pixels = pixelBuffer(100, 100, [0, 0, 0]);
    paintRect(pixels, 3, 4, 97, 95, [230, 230, 230]);
    expect(findUniformBorderCrop(pixels)).toEqual({ left: 3, top: 4, right: 3, bottom: 5 });
  });

  it("does not crop ordinary artwork or malformed pixel buffers", () => {
    const artwork = pixelBuffer(100, 100, [255, 255, 255]);
    paintRect(artwork, 0, 0, 100, 100, [70, 110, 150]);
    expect(findUniformBorderCrop(artwork)).toBeNull();
    expect(findUniformBorderCrop({ data: new Uint8ClampedArray(1), width: 100, height: 100 })).toBeNull();
    expect(findUniformBorderCrop(pixelBuffer(7, 100, [255, 255, 255]))).toBeNull();
  });

  it("falls back when a page is almost entirely a uniform border", () => {
    const pixels = pixelBuffer(100, 100, [255, 255, 255]);
    paintRect(pixels, 40, 40, 60, 60, [20, 20, 20]);
    expect(findUniformBorderCrop(pixels)).toBeNull();
  });
});
