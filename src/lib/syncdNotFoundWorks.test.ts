import { beforeEach, describe, expect, test, vi } from "vitest";

const { gql, store } = vi.hoisted(() => ({
  gql: vi.fn(),
  store: { libraryMangaSnapshot: [] as unknown[] },
}));
vi.mock("./client", () => ({ gql }));
vi.mock("../store/state.svelte", () => ({ store }));

import { loadNotFoundWorks } from "./syncdNotFoundWorks";

const asura = "6247824327199706550";
const missing = "7537715367149829912";

describe("works waiting for a source", () => {
  beforeEach(() => {
    gql.mockReset().mockResolvedValue({ sources: { nodes: [{ id: asura }] } });
    store.libraryMangaSnapshot = [];
  });

  test("are the library works whose source is not installed, by title", async () => {
    store.libraryMangaSnapshot = [
      { id: 1, title: "Installed", sourceId: asura, source: { id: asura } },
      { id: 2, title: "Shadow Slave", sourceId: missing, source: null },
      { id: 3, title: "A Lantern", source: { id: missing } },
      { id: 4, title: "From this computer", sourceId: "0", source: null },
    ];
    await expect(loadNotFoundWorks()).resolves.toEqual([
      { key: "3", title: "A Lantern" },
      { key: "2", title: "Shadow Slave" },
    ]);
  });

  test("leave with the installation of their source", async () => {
    store.libraryMangaSnapshot = [{ id: 2, title: "Shadow Slave", sourceId: missing, source: null }];
    gql.mockResolvedValue({ sources: { nodes: [{ id: asura }, { id: missing }] } });
    await expect(loadNotFoundWorks()).resolves.toEqual([]);
  });

  test("are not guessed when Suwayomi does not say what is installed", async () => {
    store.libraryMangaSnapshot = [{ id: 2, title: "Shadow Slave", sourceId: missing, source: null }];
    gql.mockRejectedValue(Error("unavailable"));
    await expect(loadNotFoundWorks()).rejects.toThrow("unavailable");
  });
});
