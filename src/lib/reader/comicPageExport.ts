import { encodeBase64 } from "./base64";

/** Reads a page's bytes; pages from the server or the app's file protocol need the native fetch. */
export async function fetchComicPageBlob(source: string): Promise<Blob> {
  const { origin, protocol, hostname } = new URL(source, location.href);
  if (origin === location.origin || protocol === "blob:" || protocol === "data:") {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Page HTTP ${response.status}`);
    return response.blob();
  }
  const { serverFetch, tauriFetch } = await import("../bridge");
  const isDownloaded = protocol === "asset:" || hostname === "asset.localhost";
  const response = await (isDownloaded ? serverFetch : tauriFetch)(source);
  if (!response.ok) throw new Error(`Page HTTP ${response.status}`);
  return response.blob();
}

/** The clipboard only takes PNG pictures, so other formats are redrawn. */
export async function toPngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("PNG encoding failed"))), "image/png");
    });
  } finally {
    bitmap.close();
  }
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export function comicPageExtension(type: string): string {
  return EXTENSIONS[type.split(";")[0].trim().toLowerCase()] ?? "jpg";
}

/** A file name safe on every desktop system. */
export function comicPageFileName(title: string, chapter: string, page: number, extension: string): string {
  const clean = (value: string) => value.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  const parts = [clean(title), clean(chapter), `p${page}`].filter(Boolean);
  return `${parts.join(" - ").slice(0, 150)}.${extension}`;
}

export async function copyComicPage(source: string): Promise<void> {
  const png = await toPngBlob(await fetchComicPageBlob(source));
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/** Asks where to save, then writes the page as it came from the source. Resolves false when cancelled. */
export async function saveComicPage(source: string, title: string, chapter: string, page: number): Promise<boolean> {
  const blob = await fetchComicPageBlob(source);
  const extension = comicPageExtension(blob.type);
  const { invoke, saveDialog } = await import("../bridge");
  const path = await saveDialog({
    defaultPath: comicPageFileName(title, chapter, page, extension),
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!path) return false;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await invoke("write_file_base64", { path, bytesBase64: encodeBase64(bytes) });
  return true;
}
