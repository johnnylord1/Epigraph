import { thumbUrl } from "../client";
import { libraryCoverVersion } from "../library/coverFailure";

export type MangaCoverPersistence = "persistent" | "memory" | "none";

export type MangaCoverContext =
  | "activity"
  | "browse"
  | "detail"
  | "discover"
  | "downloads"
  | "home"
  | "library"
  | "migration"
  | "preview"
  | "source"
  | "tracking";

export type MangaCoverInput =
  | string
  | null
  | undefined
  | {
      thumbnailUrl?: string | null;
      thumbnailUrlLastFetched?: string | null;
    };

export interface MangaCoverOptions {
  context?: MangaCoverContext;
  persistence?: MangaCoverPersistence;
  cacheGeneration?: number | string | null;
}

export interface ResolvedMangaCover {
  path: string;
  url: string;
  context: MangaCoverContext;
  persistence: MangaCoverPersistence;
}

export function mangaCoverPath(input: MangaCoverInput): string {
  const path = typeof input === "string" ? input : input?.thumbnailUrl;
  return typeof path === "string" ? path.trim() : "";
}

function appendCoverParams(url: string, options: MangaCoverOptions, version: string): string {
  const generation = `${options.cacheGeneration ?? ""}`.trim();
  // Inline covers carry their bytes in the URL, so a query string would corrupt them.
  if ((!generation && !version) || /^(data|blob):/i.test(url)) return url;
  const params: string[] = [];
  if (generation) params.push(`epigraph_cover_generation=${encodeURIComponent(generation)}`);
  if (version) params.push(`epigraph_cover_version=${encodeURIComponent(version)}`);
  return `${url}${url.includes("?") ? "&" : "?"}${params.join("&")}`;
}

export function resolveMangaCover(input: MangaCoverInput, options: MangaCoverOptions = {}): ResolvedMangaCover | null {
  const path = mangaCoverPath(input);
  if (!path) return null;

  const context = options.context ?? "library";
  const persistence = options.persistence ?? (context === "browse" || context === "discover" || context === "source" ? "memory" : "persistent");
  const version = typeof input === "object" && input ? libraryCoverVersion(input) : "";
  const url = appendCoverParams(thumbUrl(path), options, version);

  return {
    path,
    url,
    context,
    persistence,
  };
}

export function resolveMangaCoverUrl(input: MangaCoverInput, options: MangaCoverOptions = {}): string {
  return resolveMangaCover(input, options)?.url ?? "";
}
