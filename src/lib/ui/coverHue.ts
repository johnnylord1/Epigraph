/**
 * Extracts a perceptual OKLCH hue (0-360) from a cover image URL so `.lit`
 * surfaces (cover shadow, featured title tint, dialog corner bloom) take
 * the cover's own light without ever leaking raw colors into components.
 */

const hueCache = new Map<string, number>();
const pending = new Map<string, Promise<number>>();

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic curated fallback hue (0-360) when image pixels are unavailable. */
export function fallbackCoverHue(seed: string | number | null | undefined): number {
  const curated = [28, 46, 155, 198, 232, 278, 325, 355];
  if (seed === null || seed === undefined || seed === "") return 293;
  return curated[hashString(String(seed)) % curated.length];
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Converts sRGB 0..255 channels to OKLCH { l, c, h }. */
function channelsToPerceptualHue(r: number, g: number, b: number): { l: number; c: number; h: number } {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: H };
}

export function peekCoverHue(url: string | null | undefined, seed?: string | number): number {
  if (url && hueCache.has(url)) return hueCache.get(url)!;
  return fallbackCoverHue(seed ?? url);
}

/** The dominant chromatic hue of a picture, or null when it has none (or the page may not read its pixels). */
function sampleHue(source: CanvasImageSource): number | null {
  const w = 24;
  const h = 36;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  let sinSum = 0;
  let cosSum = 0;
  let weightSum = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const { l, c, h: pxHue } = channelsToPerceptualHue(data[i], data[i + 1], data[i + 2]);
    if (c < 0.035 || l < 0.12 || l > 0.94) continue;
    const weight = c * c * (1 - Math.abs(l - 0.56));
    const rad = (pxHue * Math.PI) / 180;
    sinSum += Math.sin(rad) * weight;
    cosSum += Math.cos(rad) * weight;
    weightSum += weight;
  }

  if (weightSum <= 0.001) return null;
  return (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
}

/**
 * Reads the cover again past the browser's cache. The local server only allows reading pixels when the request says
 * who asks, and a cover already on screen was cached without that: every later readable request gets that copy and fails.
 */
async function fetchCover(url: string): Promise<ImageBitmap> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Cover answered ${response.status}`);
  return createImageBitmap(await response.blob(), { resizeWidth: 24, resizeHeight: 36, resizeQuality: "medium" });
}

/**
 * Samples a downscaled copy of `url` and returns its dominant chromatic OKLCH hue.
 * Safe in SSR/jsdom/CORS-restricted environments (resolves cleanly to fallback). A cover that could not be read is
 * not remembered, so the next surface that shows it tries again.
 */
export function resolveCoverHue(url: string | null | undefined, seed?: string | number): Promise<number> {
  const fallback = fallbackCoverHue(seed ?? url);
  if (!url || typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(fallback);
  }
  const cached = hueCache.get(url);
  if (cached !== undefined) return Promise.resolve(cached);
  const inflight = pending.get(url);
  if (inflight) return inflight;

  const task = new Promise<number>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";

    const settle = (hue: number | null, read: boolean) => {
      const normalized = Math.round((((hue ?? fallback) % 360) + 360) % 360);
      if (read) hueCache.set(url, normalized);
      pending.delete(url);
      resolve(normalized);
    };

    img.onload = () => {
      try {
        settle(sampleHue(img), true);
      } catch {
        settle(null, true);
      }
    };

    img.onerror = () => {
      void fetchCover(url)
        .then((bitmap) => {
          const hue = sampleHue(bitmap);
          bitmap.close();
          settle(hue, true);
        })
        .catch(() => settle(null, false));
    };
    img.src = url;
  });

  pending.set(url, task);
  return task;
}
