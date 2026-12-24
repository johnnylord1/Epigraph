const BUILTIN_SOLVER_PATH = /^\/epigraph-cf-[0-9a-f]{32}\/?$/;

export function isBuiltinCloudflareSolverUrl(rawUrl: string | null | undefined): boolean {
  try {
    const url = new URL((rawUrl ?? "").trim());
    return url.hostname === "127.0.0.1" && BUILTIN_SOLVER_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

/** FlareSolverr answers at the origin; Epigraph's own solver only behind its token path. */
export function flareSolverrEndpoint(rawUrl: string | null | undefined): string {
  const url = new URL((rawUrl ?? "").trim() || "http://localhost:8191");
  const path = isBuiltinCloudflareSolverUrl(url.href) ? url.pathname.replace(/\/$/, "") : "";
  return `${url.origin}${path}/v1`;
}
