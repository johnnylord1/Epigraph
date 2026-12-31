import { beforeEach, describe, expect, test, vi } from "vitest";

const gql = vi.hoisted(() => vi.fn());
const kept = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });
vi.mock("../client", () => ({ gql }));
const { loadSynopsis, plainSynopsis, synopsisOf } = await import("./synopses.svelte");

beforeEach(() => gql.mockReset());

describe("synopses", () => {
  test("reads as one plain paragraph", () => {
    expect(plainSynopsis("<p>A **quiet**\n town &amp; its [lamp](https://x.y).</p>\n---\nSource: z")).toBe("A quiet town & its lamp.");
    expect(plainSynopsis(null)).toBe("");
    expect(plainSynopsis("Rank: #24 • Rating: 9.75 • Bookmarks: 42.2K\n\nSeven fell.\n\n**Alternative Titles:**\n- X")).toBe("Seven fell.");
    expect(plainSynopsis("Rating the lamps is her job. She has other names.")).toBe("Rating the lamps is her job. She has other names.");
  });

  test("keeps one per server and profile, and what it had when the server has none", async () => {
    gql.mockResolvedValueOnce({ manga: { description: "Salt." } });
    await loadSynopsis("a", 1);
    expect(synopsisOf("a", 1)).toBe("Salt.");
    expect(synopsisOf("b", 1)).toBe("");
    gql.mockResolvedValueOnce({ manga: { description: null } });
    await loadSynopsis("a", 1);
    expect(synopsisOf("a", 1)).toBe("Salt.");
    expect(kept.get("epigraph-synopses")).toContain("Salt.");
  });
});
