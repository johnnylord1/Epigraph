export async function mockFetch(input: URL | Request | string, _init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  return new Response(JSON.stringify({ error: `Mock fetch not yet implemented for: ${url}` }), {
    status: 501,
    headers: { "Content-Type": "application/json" },
  });
}
