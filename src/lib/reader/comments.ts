export type CommentsPosition = "left" | "right" | "bottom";

export type ReaderCommentsTarget = {
  kind: "manga" | "novel";
  id: number | string;
  title: string;
  resolve: () => Promise<string | null>;
};

const positionKey = "epigraph.reader.comments.position";
const widthKey = "epigraph.reader.comments.width";
const heightKey = "epigraph.reader.comments.height";
const inMemory = new Map<string, string>();

export function readerCommentsStorage(): Pick<Storage, "getItem" | "setItem"> {
  try {
    const storage = window.localStorage;
    storage.getItem(positionKey);
    return storage;
  } catch {
    return {
      getItem: (key) => inMemory.get(key) ?? null,
      setItem: (key, value) => { inMemory.set(key, value); },
    };
  }
}

export function commentsPosition(value: string | null): CommentsPosition {
  return value === "left" || value === "bottom" ? value : "right";
}

export function readCommentsPosition(storage: Pick<Storage, "getItem">): CommentsPosition {
  return commentsPosition(storage.getItem(positionKey));
}

export function saveCommentsPosition(storage: Pick<Storage, "setItem">, position: CommentsPosition) {
  storage.setItem(positionKey, position);
}

/** The width chosen for a side dock, or the height chosen for the bottom dock, in CSS pixels. */
export function readCommentsSize(storage: Pick<Storage, "getItem">, position: CommentsPosition): number | null {
  const value = Number(storage.getItem(position === "bottom" ? heightKey : widthKey));
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

export function saveCommentsSize(storage: Pick<Storage, "setItem">, position: CommentsPosition, size: number) {
  storage.setItem(position === "bottom" ? heightKey : widthKey, String(Math.round(size)));
}

/** The page keeps at least this much room beside a side dock, and above a bottom dock. */
export const COMMENTS_PAGE_MIN_WIDTH = 440;
export const COMMENTS_PAGE_MIN_HEIGHT = 200;

/** Clamps a dock size to the reader area. Sides keep the page 440px across; the bottom dock keeps the top bar
 * (52px), the sheet gaps and 200px of page above it. A tiny area wins over the minimum, never the other way. */
export function clampCommentsSize(position: CommentsPosition, size: number | null, area: { width: number; height: number }) {
  if (position === "bottom") {
    const max = Math.max(120, area.height - 52 - 24 - COMMENTS_PAGE_MIN_HEIGHT);
    const fallback = Math.min(300, Math.round(area.height * 0.4));
    return Math.round(Math.min(max, Math.max(Math.min(180, max), size ?? fallback)));
  }
  const max = Math.max(240, area.width - 40 - COMMENTS_PAGE_MIN_WIDTH);
  return Math.round(Math.min(max, Math.max(Math.min(300, max), size ?? 400)));
}

export function commentPageUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (url.protocol !== "https:" || url.username || url.password ||
        !host.includes(".") || /^[\d.]+$/.test(host) ||
        [".localhost", ".local", ".internal", ".lan"].some((suffix) => host.endsWith(suffix))) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

/** The number beside the comments button: nothing for an empty or unknown page, a compact figure past a thousand
 * ("1.2K"), and "+" when the source only reported its first page of comments. */
export function commentsBadge(count: { total: number; more: boolean } | null | undefined, locale?: string): string | null {
  if (!count || !(count.total > 0)) return null;
  let total = String(Math.floor(count.total));
  if (count.total >= 1000) {
    try {
      total = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(count.total);
    } catch {
      total = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(count.total);
    }
  }
  return count.more ? `${total}+` : total;
}

/** The site's name as a reader would say it: the host without "www.". */
export function commentsHost(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}
