export type BorderCrop = { left: number; top: number; right: number; bottom: number };
export type CropPixels = { data: Uint8ClampedArray; width: number; height: number };

type BorderTone = "light" | "dark";

const COLOR_TOLERANCE = 28;
const MIN_EDGE_MATCH = 0.97;
const MIN_CROP_FRACTION = 0.0125;
const MAX_CROP_FRACTION = 0.38;

function pixelIsTone(data: Uint8ClampedArray, offset: number, tone: BorderTone): boolean {
  const red = data[offset];
  const green = data[offset + 1];
  const blue = data[offset + 2];
  if (tone === "light") return red >= 255 - COLOR_TOLERANCE && green >= 255 - COLOR_TOLERANCE && blue >= 255 - COLOR_TOLERANCE;
  return red <= COLOR_TOLERANCE && green <= COLOR_TOLERANCE && blue <= COLOR_TOLERANCE;
}

function dominantBorderTone(pixels: CropPixels, edge: "top" | "right" | "bottom" | "left"): BorderTone | null {
  const isHorizontal = edge === "top" || edge === "bottom";
  const length = isHorizontal ? pixels.width : pixels.height;
  const y = edge === "bottom" ? pixels.height - 1 : 0;
  const x = edge === "right" ? pixels.width - 1 : 0;
  let light = 0;
  let dark = 0;
  for (let index = 0; index < length; index += 1) {
    const pixelOffset = isHorizontal
      ? (y * pixels.width + index) * 4
      : (index * pixels.width + x) * 4;
    if (pixelIsTone(pixels.data, pixelOffset, "light")) light += 1;
    if (pixelIsTone(pixels.data, pixelOffset, "dark")) dark += 1;
  }
  if (light / length >= MIN_EDGE_MATCH) return "light";
  if (dark / length >= MIN_EDGE_MATCH) return "dark";
  return null;
}

function lineMatchesTone(pixels: CropPixels, edge: "top" | "right" | "bottom" | "left", line: number, tone: BorderTone): boolean {
  const isHorizontal = edge === "top" || edge === "bottom";
  const length = isHorizontal ? pixels.width : pixels.height;
  let matched = 0;
  for (let index = 0; index < length; index += 1) {
    const x = edge === "right" ? pixels.width - 1 - line : edge === "left" ? line : index;
    const y = edge === "bottom" ? pixels.height - 1 - line : edge === "top" ? line : index;
    if (pixelIsTone(pixels.data, (y * pixels.width + x) * 4, tone)) matched += 1;
  }
  return matched / length >= MIN_EDGE_MATCH;
}

function cropFromEdge(pixels: CropPixels, edge: "top" | "right" | "bottom" | "left"): number {
  const tone = dominantBorderTone(pixels, edge);
  if (!tone) return 0;
  const maxCrop = Math.floor((edge === "top" || edge === "bottom" ? pixels.height : pixels.width) * MAX_CROP_FRACTION);
  let count = 0;
  while (count < maxCrop && lineMatchesTone(pixels, edge, count, tone)) count += 1;
  const dimension = edge === "top" || edge === "bottom" ? pixels.height : pixels.width;
  return count / dimension >= MIN_CROP_FRACTION ? count : 0;
}

/** Finds only near-black or near-white uniform edge bands in a small sampled image. */
export function findUniformBorderCrop(pixels: CropPixels): BorderCrop | null {
  if (pixels.width < 8 || pixels.height < 8 || pixels.data.length < pixels.width * pixels.height * 4) return null;
  const crop: BorderCrop = {
    left: cropFromEdge(pixels, "left"),
    top: cropFromEdge(pixels, "top"),
    right: cropFromEdge(pixels, "right"),
    bottom: cropFromEdge(pixels, "bottom"),
  };
  if (crop.left + crop.right >= pixels.width * MAX_CROP_FRACTION) return null;
  if (crop.top + crop.bottom >= pixels.height * MAX_CROP_FRACTION) return null;
  if (!crop.left && !crop.top && !crop.right && !crop.bottom) return null;
  return crop;
}
