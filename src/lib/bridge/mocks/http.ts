import { generateMockCoverDataUri } from "./covers";

export async function mockFetch(input: URL | Request | string, _init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

  if (url.includes("/thumbnail") || url.includes("/cover")) {
    const dataUri = generateMockCoverDataUri(url, "Cover", "comic");
    const svg = decodeURIComponent(dataUri.replace("data:image/svg+xml;utf8,", ""));
    return new Response(svg, {
      status: 200,
      headers: { "Content-Type": "image/svg+xml" },
    });
  }

  return new Response(null, { status: 404, statusText: "Not Found" });
}
