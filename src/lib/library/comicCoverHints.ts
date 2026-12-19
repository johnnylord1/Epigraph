import { invoke } from "../tauri/invoke";
import type { Manga } from "../types";

const HINT_BATCH_SIZE = 200;
const NEGATIVE_HINT_TTL_MS = 30_000;
const cachedHintsByProfile = new Map<string, Map<string, { url: string | null; checkedAt: number }>>();
const hintRequestsByProfile = new Map<string, Map<string, Promise<void>>>();

type ComicCoverHint = {
  sourceId: string;
  workUrl: string;
  thumbnailUrl: string;
};

// Source ids are strings in the app's types, but some payloads carry them as numbers.
function textField(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function coverHintParts(manga: Pick<Manga, "sourceId" | "source" | "url">) {
  return {
    sourceId: textField(manga.sourceId) || textField(manga.source?.id),
    workUrl: textField(manga.url),
  };
}

export function comicCoverHintIdentity(manga: Pick<Manga, "sourceId" | "source" | "url">) {
  const { sourceId, workUrl } = coverHintParts(manga);
  return sourceId && workUrl ? `${sourceId}:${workUrl}` : null;
}

export function safeSyncedComicCoverUrl(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 4_096) return null;
  try {
    const parsed = new URL(raw);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      parsed.protocol !== "https:"
      || parsed.username
      || parsed.password
      || (parsed.port !== "" && parsed.port !== "443")
      || !hostname
      || hostname === "localhost"
      || hostname.endsWith(".localhost")
      || hostname.endsWith(".local")
      || hostname.endsWith(".internal")
      || hostname.endsWith(".lan")
      || hostname.endsWith(".home")
      || hostname === "nip.io"
      || hostname.endsWith(".nip.io")
      || hostname === "sslip.io"
      || hostname.endsWith(".sslip.io")
      || hostname === "xip.io"
      || hostname.endsWith(".xip.io")
      || hostname === "localtest.me"
      || hostname.endsWith(".localtest.me")
      || hostname === "lvh.me"
      || hostname.endsWith(".lvh.me")
      || hostname.includes(":")
      || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)
      || !hostname.includes(".")
    ) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

async function requestHints(profileId: string, scopeKey: string, mangas: readonly Manga[]) {
  const identities = mangas.flatMap((manga) => {
    const identity = comicCoverHintIdentity(manga);
    const { sourceId, workUrl } = coverHintParts(manga);
    if (!identity || !sourceId || !workUrl) return [];
    return [{ identity, sourceId, workUrl }];
  });
  const cache = cachedHintsByProfile.get(scopeKey) ?? new Map<string, { url: string | null; checkedAt: number }>();
  cachedHintsByProfile.set(scopeKey, cache);
  const inflight = hintRequestsByProfile.get(scopeKey) ?? new Map<string, Promise<void>>();
  hintRequestsByProfile.set(scopeKey, inflight);
  const now = Date.now();
  const missing = identities.filter(({ identity }) => {
    const cached = cache.get(identity);
    return (!cached || (!cached.url && now - cached.checkedAt >= NEGATIVE_HINT_TTL_MS)) && !inflight.has(identity);
  });
  for (let start = 0; start < missing.length; start += HINT_BATCH_SIZE) {
    const batch = missing.slice(start, start + HINT_BATCH_SIZE);
    const task = invoke<ComicCoverHint[]>("syncd_get_comic_cover_hints", {
      profileId,
      works: batch.map(({ sourceId, workUrl }) => ({ sourceId, workUrl })),
    }).then((hints) => {
      const checkedAt = Date.now();
      for (const item of batch) cache.set(item.identity, { url: null, checkedAt });
      for (const hint of hints) {
        const identity = `${hint.sourceId}:${hint.workUrl}`;
        if (cache.has(identity)) {
          cache.set(identity, { url: safeSyncedComicCoverUrl(hint.thumbnailUrl), checkedAt });
        }
      }
    }).catch(() => undefined).finally(() => {
      for (const { identity } of batch) inflight.delete(identity);
    });
    for (const { identity } of batch) inflight.set(identity, task);
  }
  const pending = identities.map(({ identity }) => inflight.get(identity)).filter((task): task is Promise<void> => !!task);
  if (pending.length) await Promise.all(pending);
  return new Map(identities.flatMap(({ identity }) => {
    const url = cache.get(identity)?.url;
    return url ? [[identity, url] as const] : [];
  }));
}


export async function getSyncedComicCoverHints(
  profileId: string | null | undefined,
  mangas: readonly Manga[],
  serverUrl?: string | null,
): Promise<Map<string, string>> {
  const profile = profileId?.trim();
  if (!profile || mangas.length === 0) return new Map();
  const scopeKey = `${profile}::${serverUrl?.trim() ?? ""}`;
  return requestHints(profile, scopeKey, mangas.filter((manga) => !manga.thumbnailUrl));
}
