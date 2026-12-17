import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, tauriFetchMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  tauriFetchMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: tauriFetchMock,
}));

import { translate } from "../i18n/runtime";
import {
  addNovelRepositoryToState,
  createEmptyNovelRepositoryState,
  deriveNovelRepositoryUiState,
  isBuiltinNovelRepository,
  loadNovelRepositoryState,
  normalizeNovelRepositoryState,
  refreshNovelRepositoryCatalog,
  removeNovelRepositoryFromState,
  withBuiltinNovelRepository,
  saveNovelRepositoryState,
  setNovelRepositoryLanguageFilter,
} from "./repositoryState";
import { BUILTIN_LNREADER_REPOSITORY_URL } from "./repositories";

describe("novel repository state", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    tauriFetchMock.mockReset();
  });

  it("loads a profile-scoped state with only the built-in LNReader feed when no persisted file exists", async () => {
    invokeMock.mockResolvedValueOnce(null);

    const state = await loadNovelRepositoryState({ profileId: "test" });

    expect(invokeMock).toHaveBeenCalledWith("read_novel_repository_state", {
      profileId: "test",
      serverUrl: null,
    });
    expect(invokeMock).not.toHaveBeenCalledWith("write_novel_repository_state", expect.anything());
    expect(state.scopeKey).toBe("profile:test");
    expect(state.repositories).toHaveLength(1);
    expect(state.repositories[0]).toMatchObject({
      url: BUILTIN_LNREADER_REPOSITORY_URL,
      profileId: "test",
      recommendedSeed: true,
      trustState: "trusted",
      enabled: true,
    });
    expect(isBuiltinNovelRepository(state.repositories[0])).toBe(true);
  });

  it("keeps the built-in feed unique, first and never removable", () => {
    let state = createEmptyNovelRepositoryState({ profileId: "test" });
    state = addNovelRepositoryToState(state, { profileId: "test", url: "https://example.com/plugins.min.json" });
    state = withBuiltinNovelRepository(withBuiltinNovelRepository(state));
    expect(state.repositories.map((repository) => repository.url)).toEqual([
      BUILTIN_LNREADER_REPOSITORY_URL,
      "https://example.com/plugins.min.json",
    ]);
    const builtin = state.repositories[0];
    expect(removeNovelRepositoryFromState(state, builtin.id)).toBe(state);
    expect(removeNovelRepositoryFromState(state, state.repositories[1].id).repositories).toHaveLength(1);
  });

  it("treats GitHub feeds differing only in owner/repo case as the same repository", () => {
    const lowercase = BUILTIN_LNREADER_REPOSITORY_URL.replace("LNReader/lnreader-plugins", "lnreader/lnreader-plugins");
    let state = createEmptyNovelRepositoryState({ profileId: "test" });
    state = addNovelRepositoryToState(state, { profileId: "test", url: lowercase });
    state = withBuiltinNovelRepository(state);
    expect(state.repositories.map((repository) => repository.url)).toEqual([lowercase]);
    // An older case-variant copy stays removable; the built-in feed returns once it is gone.
    expect(isBuiltinNovelRepository(state.repositories[0])).toBe(false);
    expect(withBuiltinNovelRepository(removeNovelRepositoryFromState(state, state.repositories[0].id))
      .repositories.map((repository) => repository.url)).toEqual([BUILTIN_LNREADER_REPOSITORY_URL]);
    expect(() => addNovelRepositoryToState(state, { profileId: "test", url: BUILTIN_LNREADER_REPOSITORY_URL }))
      .toThrow(translate("sources_runtime_repoAlreadyAdded"));
    const otherPath = BUILTIN_LNREADER_REPOSITORY_URL.replace("plugins.min.json", "PLUGINS.min.json");
    expect(addNovelRepositoryToState(state, { profileId: "test", url: otherPath }).repositories).toHaveLength(2);
  });

  it("folds a saved case-variant copy of a feed into one repository with its installed plugins", () => {
    const lowercase = BUILTIN_LNREADER_REPOSITORY_URL.replace("LNReader/lnreader-plugins", "lnreader/lnreader-plugins");
    let state = createEmptyNovelRepositoryState({ profileId: "test" });
    state = addNovelRepositoryToState(state, { profileId: "test", url: lowercase });
    const [copy] = state.repositories;
    state = withBuiltinNovelRepository(removeNovelRepositoryFromState(state, copy.id));
    const [builtin] = state.repositories;
    const plugin = (repositoryId: string, pluginId: string) => ({
      profileId: "test", repositoryId, pluginId, version: "1.0.0", enabled: true, disabledReason: null,
      artifactPath: `C:/plugins/${pluginId}.js`, customJsPath: null, customCssPath: null, hasSettings: false,
      installedAtMs: 1, updatedAtMs: 1,
    });
    const saved = {
      ...state,
      repositories: [builtin, copy],
      installedPlugins: [plugin(copy.id, "illusia"), plugin(copy.id, "wtrlab"), plugin(builtin.id, "wtrlab")],
    };

    const merged = normalizeNovelRepositoryState(JSON.parse(JSON.stringify(saved)), { profileId: "test" });
    expect(merged.repositories.map((repository) => repository.url)).toEqual([BUILTIN_LNREADER_REPOSITORY_URL]);
    expect(merged.installedPlugins.map((entry) => [entry.repositoryId, entry.pluginId])).toEqual([
      [builtin.id, "illusia"],
      [builtin.id, "wtrlab"],
    ]);
  });

  it("persists repositories and language filters through the Tauri state file", async () => {
    invokeMock.mockResolvedValueOnce("C:/profiles/test/novels/repositories-state.json");

    let state = createEmptyNovelRepositoryState({ profileId: "test" });
    state = addNovelRepositoryToState(state, {
      profileId: "test",
      url: "https://example.com/plugins.min.json",
      recommendedSeed: true,
    });
    state = setNovelRepositoryLanguageFilter(state, ["en", "pt-br"]);

    const saved = await saveNovelRepositoryState(state, { profileId: "test" });

    expect(saved.repositories).toHaveLength(1);
    expect(saved.languageFilter).toEqual(["en", "pt-br"]);
    expect(invokeMock).toHaveBeenCalledWith(
      "write_novel_repository_state",
      expect.objectContaining({
        profileId: "test",
        serverUrl: null,
      }),
    );
  });

  it("refreshes a repository catalog and keeps refresh metadata profile-scoped", async () => {
    let state = createEmptyNovelRepositoryState({ profileId: "main" });
    state = addNovelRepositoryToState(state, {
      profileId: "main",
      url: "https://plugins.example.com/plugins.min.json",
    });

    tauriFetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        ETag: "\"catalog-v1\"",
        "Last-Modified": "Wed, 08 Apr 2026 12:00:00 GMT",
      },
      json: async () => [{
        id: "plugin.alpha",
        name: "Plugin Alpha",
        site: "Example Alpha",
        lang: "en",
        version: "1.2.3",
        url: "https://plugins.example.com/plugin.alpha.js",
      }],
    });

    const result = await refreshNovelRepositoryCatalog(state, state.repositories[0].id);

    expect(result.status).toBe("updated");
    expect(result.catalogCount).toBe(1);
    expect(result.state.catalogEntries[0]).toMatchObject({
      pluginId: "plugin.alpha",
      repositoryId: state.repositories[0].id,
    });
    expect(result.repository.etag).toBe("\"catalog-v1\"");
    expect(result.repository.lastModified).toBe("Wed, 08 Apr 2026 12:00:00 GMT");
  });

  it("keeps cached state and marks the repository error when refresh fails", async () => {
    let state = createEmptyNovelRepositoryState({ profileId: "test" });
    state = addNovelRepositoryToState(state, {
      profileId: "test",
      url: "https://plugins.example.com/plugins.min.json",
    });

    tauriFetchMock.mockRejectedValueOnce(new Error("network down"));

    const result = await refreshNovelRepositoryCatalog(state, state.repositories[0].id);

    expect(result.status).toBe("error");
    expect(result.repository.lastError).toContain("network down");
    expect(deriveNovelRepositoryUiState(result.repository)).toBe("error");
  });
});
