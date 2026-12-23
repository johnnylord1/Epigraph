import type { Action } from "svelte/action";

export type ComicCropActionParams = { pageKey: string | null; enabled: boolean };
type CropReply = { id: number; blob: Blob | null };

const MAX_CACHED_CROPS = 48;
const MAX_CACHED_CROP_BYTES = 64 * 1024 * 1024;
const cropCache = new Map<string, Blob | null>();
const cropJobs = new Map<string, Promise<Blob | null>>();
const workerJobs = new Map<number, (blob: Blob | null) => void>();
let cropWorker: Worker | null = null;
let nextWorkerJobId = 0;
let cropCacheBytes = 0;

function clearCachedCrops() {
  cropCache.clear();
  cropCacheBytes = 0;
}

function rememberCrop(key: string, blob: Blob | null) {
  if (cropCache.has(key)) {
    const previous = cropCache.get(key);
    cropCacheBytes -= previous?.size ?? 0;
    cropCache.delete(key);
  }
  cropCache.set(key, blob);
  cropCacheBytes += blob?.size ?? 0;
  while (cropCache.size > MAX_CACHED_CROPS || cropCacheBytes > MAX_CACHED_CROP_BYTES) {
    const oldestKey = cropCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = cropCache.get(oldestKey);
    cropCache.delete(oldestKey);
    cropCacheBytes -= oldest?.size ?? 0;
  }
}

function failWorkerJobs() {
  for (const resolve of workerJobs.values()) resolve(null);
  workerJobs.clear();
  cropWorker?.terminate();
  cropWorker = null;
}

function getCropWorker(): Worker {
  if (cropWorker) return cropWorker;
  const worker = new Worker(new URL("./comicCropBorders.worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", (event: MessageEvent<CropReply>) => {
    const resolve = workerJobs.get(event.data.id);
    if (!resolve) return;
    workerJobs.delete(event.data.id);
    resolve(event.data.blob);
  });
  worker.addEventListener("error", failWorkerJobs, { once: true });
  cropWorker = worker;
  return worker;
}

function cropInWorker(bitmap: ImageBitmap): Promise<Blob | null> {
  let worker: Worker;
  try {
    worker = getCropWorker();
  } catch {
    bitmap.close();
    return Promise.resolve(null);
  }
  const id = ++nextWorkerJobId;
  return new Promise((resolve) => {
    workerJobs.set(id, resolve);
    try {
      worker.postMessage({ id, bitmap }, [bitmap]);
    } catch {
      workerJobs.delete(id);
      bitmap.close();
      resolve(null);
    }
  });
}

/** A picture from another origin has unreadable pixels, so its bytes are fetched instead. */
async function readPageBitmap(image: HTMLImageElement, source: string): Promise<ImageBitmap> {
  const { origin, protocol, hostname } = new URL(source, location.href);
  if (origin === location.origin || protocol === "blob:" || protocol === "data:") return createImageBitmap(image);
  const { serverFetch, tauriFetch } = await import("../bridge");
  // A downloaded page comes from the app's own file protocol, which only the web view can read.
  const isDownloaded = protocol === "asset:" || hostname === "asset.localhost";
  const response = await (isDownloaded ? serverFetch : tauriFetch)(source);
  if (!response.ok) throw new Error(`Page HTTP ${response.status}`);
  return createImageBitmap(await response.blob());
}

async function getCroppedPageBlob(cacheKey: string, image: HTMLImageElement, source: string): Promise<Blob | null> {
  if (cropCache.has(cacheKey)) {
    const cached = cropCache.get(cacheKey) ?? null;
    cropCache.delete(cacheKey);
    cropCache.set(cacheKey, cached);
    return cached;
  }
  const inFlight = cropJobs.get(cacheKey);
  if (inFlight) return inFlight;

  const job = (async () => {
    if (typeof createImageBitmap !== "function") return null;
    try {
      return await cropInWorker(await readPageBitmap(image, source));
    } catch {
      return null;
    }
  })().then((blob) => {
    rememberCrop(cacheKey, blob);
    return blob;
  }).finally(() => cropJobs.delete(cacheKey));
  cropJobs.set(cacheKey, job);
  return job;
}

export function clearComicCropCacheForTests() {
  clearCachedCrops();
  cropJobs.clear();
  failWorkerJobs();
}

export const cropComicPageBorders: Action<HTMLImageElement, ComicCropActionParams> = (node, initialParams) => {
  let params = initialParams;
  let requestGeneration = 0;
  let originalSource = "";
  let croppedSource = "";
  /** A cropped picture that stays on screen until the next one has loaded. */
  let outgoingSource = "";

  const revokeOutgoing = () => {
    if (outgoingSource) URL.revokeObjectURL(outgoingSource);
    outgoingSource = "";
  };

  const dropCroppedSource = () => {
    if (!croppedSource) return;
    revokeOutgoing();
    if (node.src === croppedSource) outgoingSource = croppedSource;
    else URL.revokeObjectURL(croppedSource);
    croppedSource = "";
  };

  const applyCrop = () => {
    // `currentSrc` still names the previous picture right after a page change, so only `src` is read.
    const source = node.src;
    if (!params.enabled || !params.pageKey || !source || source === croppedSource || source === outgoingSource) return;
    const generation = ++requestGeneration;
    void getCroppedPageBlob(`${params.pageKey}\u0000${source}`, node, source).then((blob) => {
      if (!blob || generation !== requestGeneration || !node.isConnected || node.src !== source) return;
      dropCroppedSource();
      originalSource = source;
      croppedSource = URL.createObjectURL(blob);
      node.src = croppedSource;
    });
  };

  const handleLoad = () => {
    if (node.src !== outgoingSource) revokeOutgoing();
    applyCrop();
  };

  const applyCropIfLoaded = () => {
    if (node.complete && node.naturalWidth > 0) applyCrop();
  };

  node.addEventListener("load", handleLoad);
  if (params.enabled) queueMicrotask(applyCropIfLoaded);

  return {
    update(nextParams) {
      const pageChanged = nextParams.pageKey !== params.pageKey;
      const turnedOff = params.enabled && !nextParams.enabled;
      const turnedOn = !params.enabled && nextParams.enabled;
      params = nextParams;
      if (!pageChanged && !turnedOff && !turnedOn) return;
      requestGeneration += 1;
      // On a page change the next picture is set by whoever owns `src`; the old one must not come back.
      const restore = turnedOff && !pageChanged && Boolean(croppedSource) && node.src === croppedSource;
      dropCroppedSource();
      if (restore) node.src = originalSource;
      originalSource = "";
      if (turnedOn) queueMicrotask(applyCropIfLoaded);
    },
    destroy() {
      requestGeneration += 1;
      node.removeEventListener("load", handleLoad);
      dropCroppedSource();
      revokeOutgoing();
    },
  };
};
