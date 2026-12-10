import { invoke } from "../bridge";

import { TauriNovelRuntimeHostAdapter } from "./runtimeHost";
import { NovelRuntimeSession } from "./runtimeSession";
import { loadNovelRepositoryState, type NovelRepositoryScopeInput } from "./repositoryState";
import {
  loadNovelPluginSettingValues,
  parseNovelPluginSettings,
  type NovelPluginSetting,
  type NovelPluginSettingValues,
} from "./pluginSettings";
import { resolveSearchResultsWithFallback } from "../search/queryFallback";
import { translate } from "../i18n/runtime";
import type { NovelCatalogEntry, NovelRepositoryRecord } from "./contracts";
import {
  createNovelChapterId,
  createNovelLibraryId,
  normalizeNovelCoverUrl,
  normalizeStringArray,
  normalizeText,
  type InstalledNovelSourceDescriptor,
  type NovelDetailRecord,
  type NovelSourceSearchResult,
} from "./domain";

const runtimeHost = new NovelRuntimeSession(new TauriNovelRuntimeHostAdapter());

export function acquireInstalledNovelSourcesRuntime(): () => Promise<void> {
  return runtimeHost.acquire();
}

type NovelSourceRuntimeEntry = {
  name: string | null;
  path: string | null;
  cover: string | null;
  rating?: unknown;
  score?: unknown;
  stars?: unknown;
  ratingMax?: unknown;
  scoreMax?: unknown;
};

function coerceNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const normalized = value.replace(",", ".").match(/\d+(?:\.\d+)?/u)?.[0];
    if (!normalized) return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function extractNovelSourceRating(entry: NovelSourceRuntimeEntry): Pick<NovelSourceSearchResult, "rating" | "ratingMax" | "ratingLabel"> {
  const ratingValue = entry.rating ?? entry.score ?? entry.stars;
  const rating = coerceNumber(ratingValue);
  if (rating == null) return {};
  const explicitMax = coerceNumber(entry.ratingMax ?? entry.scoreMax);
  const ratingMax = explicitMax ?? (rating > 10 ? 100 : rating > 5 ? 10 : 5);
  return {
    rating,
    ratingMax,
    ratingLabel: typeof ratingValue === "string" ? ratingValue : `${rating}`,
  };
}

function decodeBase64Text(input: string): string {
  if (typeof atob === "function") {
    const binary = atob(input);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  const maybeBuffer = (globalThis as {
    Buffer?: { from(input: string, encoding: string): { toString(encoding?: string): string } };
  }).Buffer;
  if (!maybeBuffer) {
    throw new Error("No base64 decoder is available in this runtime.");
  }
  return maybeBuffer.from(input, "base64").toString("utf8");
}

function normalizeInstalledSource(
  repository: NovelRepositoryRecord,
  catalogEntry: NovelCatalogEntry,
  installedPlugin: {
    enabled: boolean;
    artifactPath: string;
    version: string;
    disabledReason?: string | null;
  },
): InstalledNovelSourceDescriptor {
  return {
    pluginId: catalogEntry.pluginId,
    repositoryId: repository.id,
    repositoryUrl: repository.normalizedUrl,
    trustState: repository.trustState,
    name: catalogEntry.name,
    lang: catalogEntry.lang,
    site: catalogEntry.site,
    version: installedPlugin.version,
    iconUrl: catalogEntry.iconUrl,
    artifactUrl: catalogEntry.artifactUrl,
    artifactPath: installedPlugin.artifactPath,
    enabled: repository.enabled && installedPlugin.enabled && !installedPlugin.disabledReason,
  };
}

async function readInstalledArtifactSource(path: string): Promise<string> {
  const encoded = await invoke<string>("read_file_base64", { path });
  return decodeBase64Text(encoded);
}

/** The plugin code plus the setting values the user chose, which the plugin reads through `storage`. */
async function readPluginPayload(
  source: InstalledNovelSourceDescriptor,
  scopeInput: NovelRepositoryScopeInput,
): Promise<{
  pluginId: string;
  artifactUrl: string;
  pluginSource: string;
  settingsSeed: Record<string, unknown>;
}> {
  const [pluginSource, settingsSeed] = await Promise.all([
    readInstalledArtifactSource(source.artifactPath),
    loadNovelPluginSettingValues(scopeInput, source.pluginId),
  ]);
  return {
    pluginId: source.pluginId,
    artifactUrl: source.artifactUrl,
    pluginSource,
    settingsSeed,
  };
}

export async function readInstalledNovelSourceRuntimeSummary(
  scopeInput: NovelRepositoryScopeInput,
  sourceId: string,
): Promise<{
  pluginSettingsKeys: string[];
  pluginSettings: NovelPluginSetting[];
  pluginSettingValues: NovelPluginSettingValues;
  filterKeys: string[];
}> {
  const source = (await loadTrustedInstalledNovelSources(scopeInput)).find((entry) => entry.pluginId === sourceId);
  if (!source) {
    throw new Error("Novel source is not installed, enabled, and trusted.");
  }

  const payload = await readPluginPayload(source, scopeInput);
  const settings = await runtimeHost.invoke<typeof payload, {
    pluginSettingKeys: string[];
    pluginSettings: Record<string, unknown>;
  }>("source.settings.read", payload);
  const filters = await runtimeHost.invoke<typeof payload, {
    filterKeys: string[];
  }>("source.filters.read", payload);

  return {
    pluginSettingsKeys: (settings.pluginSettingKeys ?? Object.keys(settings.pluginSettings ?? {})).filter(Boolean),
    pluginSettings: parseNovelPluginSettings(settings.pluginSettings),
    pluginSettingValues: payload.settingsSeed,
    filterKeys: (filters.filterKeys ?? []).filter(Boolean),
  };
}

/** The filters a source's popular list takes, as the plugin declares them with their defaults. */
export async function readInstalledNovelSourceFilters(
  scopeInput: NovelRepositoryScopeInput,
  sourceId: string,
): Promise<Record<string, unknown>> {
  const source = (await loadTrustedInstalledNovelSources(scopeInput)).find((entry) => entry.pluginId === sourceId);
  if (!source) {
    throw new Error("Novel source is not installed, enabled, and trusted.");
  }

  const payload = await readPluginPayload(source, scopeInput);
  const result = await runtimeHost.invoke<typeof payload, {
    filters?: Record<string, unknown>;
  }>("source.filters.read", payload);
  return result.filters && typeof result.filters === "object" ? result.filters : {};
}

function createSourceIdentity(source: InstalledNovelSourceDescriptor) {
  return {
    repositoryUrl: source.repositoryUrl,
    repositoryName: null,
    pluginId: source.pluginId,
    pluginName: source.name,
    pluginVersion: source.version,
    sourceId: source.pluginId,
    sourceName: source.name,
    lang: source.lang,
  };
}

export async function loadInstalledNovelSources(
  scopeInput: NovelRepositoryScopeInput = {},
): Promise<InstalledNovelSourceDescriptor[]> {
  const state = await loadNovelRepositoryState(scopeInput);

  return state.installedPlugins
    .map((installedPlugin) => {
      const repository = state.repositories.find((entry) => entry.id === installedPlugin.repositoryId);
      const catalogEntry = state.catalogEntries.find((entry) => (
        entry.repositoryId === installedPlugin.repositoryId
        && entry.pluginId === installedPlugin.pluginId
        && entry.version === installedPlugin.version
      )) ?? state.catalogEntries.find((entry) => entry.pluginId === installedPlugin.pluginId
        && entry.repositoryId === installedPlugin.repositoryId);

      if (!repository || !catalogEntry) {
        return null;
      }

      return normalizeInstalledSource(repository, catalogEntry, installedPlugin);
    })
    .filter((entry): entry is InstalledNovelSourceDescriptor => Boolean(entry))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function loadTrustedInstalledNovelSources(
  scopeInput: NovelRepositoryScopeInput = {},
): Promise<InstalledNovelSourceDescriptor[]> {
  const sources = await loadInstalledNovelSources(scopeInput);
  return sources.filter((source) => source.enabled && source.trustState === "trusted");
}

export async function searchInstalledNovelSource(
  scopeInput: NovelRepositoryScopeInput,
  sourceId: string,
  searchTerm: string,
  pageNo = 1,
): Promise<NovelSourceSearchResult[]> {
  const source = (await loadTrustedInstalledNovelSources(scopeInput)).find((entry) => entry.pluginId === sourceId);
  if (!source) {
    throw new Error("Novel source is not installed, enabled, and trusted.");
  }

  const payload = await readPluginPayload(source, scopeInput);
  return resolveSearchResultsWithFallback(searchTerm, async (attemptTerm) => {
    const result = await runtimeHost.invoke<typeof payload & { searchTerm: string; pageNo: number }, {
      results: Array<NovelSourceRuntimeEntry>;
    }>("source.search", {
      ...payload,
      searchTerm: attemptTerm,
      pageNo,
    });

    return (result.results ?? [])
      .map((entry) => {
        const title = normalizeText(entry.name);
        const path = normalizeText(entry.path);
        if (!title || !path) {
          return null;
        }

        return {
          sourceId: source.pluginId,
          title,
          path,
          coverUrl: normalizeNovelCoverUrl(entry.cover),
          ...extractNovelSourceRating(entry),
        } satisfies NovelSourceSearchResult;
      })
      .filter((entry): entry is NovelSourceSearchResult => Boolean(entry));
  });
}

export async function browseInstalledNovelSource(
  scopeInput: NovelRepositoryScopeInput,
  sourceId: string,
  pageNo = 1,
  filters?: Record<string, unknown>,
): Promise<NovelSourceSearchResult[]> {
  const source = (await loadTrustedInstalledNovelSources(scopeInput)).find((entry) => entry.pluginId === sourceId);
  if (!source) {
    throw new Error("Novel source is not installed, enabled, and trusted.");
  }

  const payload = await readPluginPayload(source, scopeInput);
  const result = await runtimeHost.invoke<typeof payload & { pageNo: number; options?: Record<string, unknown> }, {
    results: Array<NovelSourceRuntimeEntry>;
  }>("source.popular", {
    ...payload,
    pageNo,
    // The plugin's own filters with some values changed; without them it reads its defaults.
    ...(filters ? { options: { showLatestNovels: false, filters } } : {}),
  });

  return (result.results ?? [])
    .map((entry) => {
      const title = normalizeText(entry.name);
      const path = normalizeText(entry.path);
      if (!title || !path) {
        return null;
      }

      return {
        sourceId: source.pluginId,
        title,
        path,
        coverUrl: normalizeNovelCoverUrl(entry.cover),
        ...extractNovelSourceRating(entry),
      } satisfies NovelSourceSearchResult;
    })
    .filter((entry): entry is NovelSourceSearchResult => Boolean(entry));
}

export async function readInstalledNovelDetails(
  scopeInput: NovelRepositoryScopeInput,
  sourceId: string,
  novelPath: string,
  fallback: {
    title?: string | null;
    coverUrl?: string | null;
  } = {},
): Promise<NovelDetailRecord> {
  const source = (await loadTrustedInstalledNovelSources(scopeInput)).find((entry) => entry.pluginId === sourceId);
  if (!source) {
    throw new Error("Novel source is not installed, enabled, and trusted.");
  }

  const payload = await readPluginPayload(source, scopeInput);
  const details = await runtimeHost.invoke<typeof payload & { novelPath: string }, {
    name: string | null;
    novelPath: string;
    author: string | null;
    cover: string | null;
    summary: string | null;
    status: string | null;
    tags: string[];
    chapterCount: number | null;
    chapters: Array<{
      path: string | null;
      title: string | null;
      chapterNumber?: number | null;
      releaseTime: number | null;
    }>;
  }>("source.details", {
    ...payload,
    novelPath,
  });

  const sourceTitle = normalizeText(details.name);
  const title = sourceTitle ?? normalizeText(fallback.title);
  if (!title) {
    throw new Error("Novel details did not include a title.");
  }

  const id = createNovelLibraryId(source.pluginId, details.novelPath || novelPath);
  const chapters = (details.chapters ?? [])
    .map((chapter, index): NovelDetailRecord["chapters"][number] | null => {
      const path = normalizeText(chapter.path);
      const chapterTitle = normalizeText(chapter.title);
      if (!path || !chapterTitle) return null;

      return {
        id: createNovelChapterId(id, path),
        novelId: id,
        path,
        title: chapterTitle,
        order: index,
        ...(typeof chapter.chapterNumber === "number" && Number.isFinite(chapter.chapterNumber)
          ? { chapterNumber: chapter.chapterNumber }
          : {}),
        releaseTime: typeof chapter.releaseTime === "number" ? chapter.releaseTime : null,
        unread: true,
      };
    })
    .filter((entry): entry is NovelDetailRecord["chapters"][number] => entry !== null);
  // Plugins parse removed pages (404s) into an empty record instead of throwing. Report that as a source
  // failure so callers keep the last-known-good library entry the user can migrate.
  if (!sourceTitle && chapters.length === 0) {
    throw new Error(translate("novelSources_errors_novelRemovedFromSource"));
  }

  return {
    id,
    sourceId: source.pluginId,
    title,
    path: details.novelPath || novelPath,
    coverUrl: normalizeNovelCoverUrl(details.cover) ?? normalizeNovelCoverUrl(fallback.coverUrl),
    author: normalizeText(details.author),
    description: normalizeText(details.summary),
    status: normalizeText(details.status),
    tags: normalizeStringArray(details.tags),
    chapterCount: typeof details.chapterCount === "number" ? details.chapterCount : chapters.length,
    chapters,
    source: createSourceIdentity(source),
  };
}

export async function readInstalledNovelChapter(
  scopeInput: NovelRepositoryScopeInput,
  sourceId: string,
  chapterPath: string,
): Promise<{ content: string; source: InstalledNovelSourceDescriptor }> {
  const source = (await loadTrustedInstalledNovelSources(scopeInput)).find((entry) => entry.pluginId === sourceId);
  if (!source) {
    throw new Error("Novel source is not installed, enabled, and trusted.");
  }

  const payload = await readPluginPayload(source, scopeInput);
  const chapter = await runtimeHost.invoke<typeof payload & { chapterPath: string }, {
    content: string;
    preview: string | null;
    hasContent: boolean;
  }>("source.chapter", {
    ...payload,
    chapterPath,
  });

  const content = normalizeText(chapter.content) ?? normalizeText(chapter.preview) ?? "";
  if (!content) {
    throw new Error("Novel chapter did not return readable content.");
  }

  return { content, source };
}

export async function shutdownInstalledNovelSourcesRuntime(): Promise<void> {
  await runtimeHost.stop().catch(() => {});
}

/** The public web page of a chapter, for its site comments. Absolute paths pass through; relative ones resolve
 * against the installed source's site, through the plugin's own resolveUrl when it has one. */
export async function resolveInstalledNovelChapterUrl(
  scopeInput: NovelRepositoryScopeInput,
  sourceId: string,
  chapterPath: string,
): Promise<string | null> {
  const path = chapterPath.trim();
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const source = (await loadTrustedInstalledNovelSources(scopeInput)).find((entry) => entry.pluginId === sourceId);
  if (!source?.site) return null;
  const payload = await readPluginPayload(source, scopeInput);
  return runtimeHost.invoke<typeof payload & { url: string; sourceSite: string; isNovel: boolean }, string>(
    "source.resolve-url",
    { ...payload, url: path, sourceSite: source.site, isNovel: false },
  );
}
