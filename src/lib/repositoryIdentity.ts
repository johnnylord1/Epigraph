const GITHUB_HOSTS = new Set(["github.com", "www.github.com", "raw.githubusercontent.com"]);
const REPOSITORY_INDEX_FILE = /\/(?:index(?:\.min)?\.(?:json|pb)|plugins(?:\.min)?\.json|repo\.json)$/i;
const comicRepositoryNames = new Map<string, Promise<string | null>>();

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function repositoryPath(url: URL): string[] {
  return url.pathname.split("/").filter(Boolean).map(decodeSegment);
}

function readablePath(url: URL): string[] {
  const parts = repositoryPath(url);
  if (parts.length > 0 && REPOSITORY_INDEX_FILE.test(`/${parts.at(-1)}`)) parts.pop();
  return parts;
}

function githubRepository(url: URL): { owner: string; repository: string } | null {
  const host = url.hostname.toLowerCase();
  const parts = repositoryPath(url);
  if (GITHUB_HOSTS.has(host) && parts.length >= 2) {
    return { owner: parts[0], repository: parts[1] };
  }
  if (host === "cdn.jsdelivr.net" && parts[0]?.toLowerCase() === "gh" && parts.length >= 3) {
    return { owner: parts[1], repository: parts[2].split("@")[0] };
  }
  if (host.endsWith(".github.io")) {
    const owner = url.hostname.slice(0, -".github.io".length);
    if (!owner) return null;
    const path = readablePath(url);
    return { owner, repository: path[0] ?? `${owner}.github.io` };
  }
  return null;
}

/** Readable repository identity: GitHub owner/repo where derivable, otherwise host/path. */
export function repositoryLabel(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const github = githubRepository(url);
    if (github?.owner && github.repository) return `${github.owner}/${github.repository}`;
    const path = readablePath(url);
    return [url.hostname, ...path].join("/") || rawUrl;
  } catch {
    return rawUrl;
  }
}

/** Prefer an existing readable repository name, but never render a URL as the display name. */
export function repositoryDisplayName(rawUrl: string, preferredName?: string | null): string {
  const name = preferredName?.trim();
  if (name) {
    try {
      new URL(name);
    } catch {
      return name;
    }
  }
  return repositoryLabel(rawUrl);
}

/** Repository catalogs usually have no icon; use the GitHub account avatar when its owner is known. */
export function repositoryAvatar(rawUrl: string): string | null {
  try {
    const github = githubRepository(new URL(rawUrl));
    return github?.owner
      ? `https://github.com/${encodeURIComponent(github.owner)}.png?size=64`
      : null;
  } catch {
    return null;
  }
}

/** Stable cache key for repository metadata; manifest filenames and host casing do not change identity. */
export function comicRepositoryBaseUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.username = "";
    url.password = "";
    url.hash = "";
    url.search = "";
    url.hostname = url.hostname.toLowerCase();
    const cleanPath = url.pathname.replace(/\/+$/, "").replace(REPOSITORY_INDEX_FILE, "");
    const segments = cleanPath.split("/").filter(Boolean);
    // github.com/<owner>/<repo>/raw/<ref> redirects without CORS headers in WebViews;
    // raw.githubusercontent.com serves the same repo.json with Access-Control-Allow-Origin: *.
    if (
      url.protocol === "https:"
      && (url.hostname === "github.com" || url.hostname === "www.github.com")
      && segments.length >= 4
      && segments[2] === "raw"
    ) {
      return `https://raw.githubusercontent.com/${segments[0]}/${segments[1]}/${segments.slice(3).join("/")}`;
    }
    url.pathname = cleanPath || "/";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function extractRepoMetadataName(metadata: unknown): string | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const record = metadata as Record<string, unknown>;
  const meta = typeof record.meta === "object" && record.meta !== null
    ? record.meta as Record<string, unknown>
    : null;
  const candidate = typeof meta?.name === "string" && meta.name.trim()
    ? meta.name.trim()
    : typeof record.name === "string" && record.name.trim()
      ? record.name.trim()
      : null;
  return candidate;
}

/** Best-effort display metadata only. The URL-derived label remains available while this resolves. */
export function loadComicRepositoryName(rawUrl: string): Promise<string | null> {
  const baseUrl = comicRepositoryBaseUrl(rawUrl);
  if (!baseUrl) return Promise.resolve(null);
  const cached = comicRepositoryNames.get(baseUrl);
  if (cached) return cached;

  const request = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(`${baseUrl}/repo.json`, { signal: controller.signal });
      if (!response.ok) return null;
      const metadata: unknown = await response.json();
      const name = extractRepoMetadataName(metadata);
      return name ? repositoryDisplayName(rawUrl, name) : null;
    } catch {
      // Transient offline/abort failures should not poison the cache for the rest of the session.
      comicRepositoryNames.delete(baseUrl);
      return null;
    } finally {
      clearTimeout(timeout);
    }
  })();
  comicRepositoryNames.set(baseUrl, request);
  return request;
}
