import { generateMockCoverDataUri } from "./covers";
import { MOCK_MANGAS } from "./fixtures";
import { mockGraphql } from "./graphql";

export async function mockFetch(input: URL | Request | string, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

  if (url.includes("/api/graphql")) {
    let query = "";
    let variables: Record<string, unknown> | undefined;
    if (typeof init?.body === "string") {
      try {
        const parsed = JSON.parse(init.body) as { query?: string; variables?: Record<string, unknown> };
        query = parsed.query ?? "";
        variables = parsed.variables;
      } catch {}
    }
    const data = await mockGraphql(query, variables);
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (url.includes("/thumbnail") || url.includes("/cover")) {
    const idMatch = /\/manga\/(\d+)\//.exec(url);
    const mangaId = idMatch ? Number(idMatch[1]) : undefined;
    const manga = mangaId ? MOCK_MANGAS.find((m) => m.id === mangaId) : undefined;
    const dataUri = generateMockCoverDataUri(manga?.id ?? url, manga?.title ?? "Cover", "comic");
    const svg = decodeURIComponent(dataUri.replace("data:image/svg+xml;utf8,", ""));
    return new Response(svg, {
      status: 200,
      headers: { "Content-Type": "image/svg+xml" },
    });
  }

  return new Response(null, { status: 404, statusText: "Not Found" });
}
