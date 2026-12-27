import { gql } from "../client";
import { cache, CACHE_GROUPS } from "../cache";
import { GET_SOURCES, UPDATE_MANGA } from "../queries";
import { searchSourceManga } from "../manga/runtime";
import {
  browseInstalledNovelSource,
  acquireInstalledNovelSourcesRuntime,
  loadTrustedInstalledNovelSources,
  readInstalledNovelDetails,
  searchInstalledNovelSource,
} from "../novels/sources";
import {
  loadNovelLibraryState,
  removeNovelFromLibraryState,
  saveNovelLibraryState,
  upsertNovelInLibrary,
} from "../novels/libraryState";
import {
  bumpContentSetupVersion,
  setLibraryMangaSnapshot,
  setSearchNovelLibrarySnapshot,
  store,
} from "../../store/state.svelte";
import type { Source } from "../types";
import { visibleManga, shouldHideSource } from "../util";
import { appliedAppLanguage, translate } from "../i18n/runtime";
import { extensionLanguageMatchesLocale, isMultiLanguageExtension } from "./firstRunSourcesWorkflow";

type DiscoveryScope = { profileId: string | null; serverUrl: string | null };

export type FirstRunDiscoveryKind = "manga" | "novel";
export type FirstRunDiscoveryStatus = "idle" | "adding" | "removing" | "added";

export interface FirstRunDiscoverySource {
  id: string;
  name: string;
  lang?: string | null;
  /** Language variants of one extension share this, so the step can keep just one of them. */
  group?: string;
  scope?: DiscoveryScope;
}

export interface FirstRunDiscoveryResult {
  id: string | number;
  path?: string;
  title: string;
  coverUrl: string | null;
  inLibrary: boolean;
}

export interface FirstRunWorkCard {
  id: string;
  kind: FirstRunDiscoveryKind;
  title: string;
  sourceName: string;
  coverUrl: string | null;
  inLibrary: boolean;
  status: FirstRunDiscoveryStatus;
  /** Added during this step, so a second click may take it back off the shelf. Titles that were in the library before are never removed here. */
  pickedHere: boolean;
}

export interface FirstRunDiscoveryDependencies {
  loadMangaSources(): Promise<FirstRunDiscoverySource[]>;
  loadNovelSources(): Promise<FirstRunDiscoverySource[]>;
  findManga(source: FirstRunDiscoverySource, query: string | null): Promise<FirstRunDiscoveryResult[]>;
  findNovels(source: FirstRunDiscoverySource, query: string | null): Promise<FirstRunDiscoveryResult[]>;
  addManga(source: FirstRunDiscoverySource, result: FirstRunDiscoveryResult): Promise<void>;
  /** Reads what adding the novel needs from its source; this may run for several novels at once. */
  readNovel?(source: FirstRunDiscoverySource, result: FirstRunDiscoveryResult): Promise<unknown>;
  /** Saves the novel; one at a time, since each save starts from the last one. */
  addNovel(source: FirstRunDiscoverySource, result: FirstRunDiscoveryResult, read?: unknown): Promise<void>;
  removeManga?(source: FirstRunDiscoverySource, result: FirstRunDiscoveryResult): Promise<void>;
  removeNovel?(source: FirstRunDiscoverySource, result: FirstRunDiscoveryResult): Promise<void>;
  dispose?(): Promise<void>;
}

export interface FirstRunDiscoveryWorkflow {
  readonly items: readonly FirstRunWorkCard[];
  /** Every title of the step that is in the library, kept when a search replaces the grid. */
  readonly shelf: readonly FirstRunWorkCard[];
  readonly loading: boolean;
  /** Kinds whose titles are still the previous ones while a new load runs. */
  readonly staleKinds: readonly FirstRunDiscoveryKind[];
  readonly saving: boolean;
  readonly error: string | null;
  /** Names of the sources that failed during the last load, so the step can say which one is down. */
  readonly failedSources: readonly string[];
  /** Number of installed sources discovered per media kind during the last load. */
  readonly sourceCounts: Readonly<Record<FirstRunDiscoveryKind, number>>;
  /** Loads the popular titles once, after `ready`; opening the step again keeps what is there. */
  start(ready?: Promise<unknown>): Promise<void>;
  loadPopular(): Promise<void>;
  search(query: string): Promise<void>;
  addToLibrary(id: string): Promise<boolean>;
  /** Takes back a title added during this step; resolves false when it was not picked here. */
  removeFromLibrary(id: string): Promise<boolean>;
  /** Resolves when no title is being added or taken back. */
  settled(): Promise<void>;
  subscribe(listener: () => void): () => void;
  dispose(): Promise<void>;
}

type WorkPayload = {
  source: FirstRunDiscoverySource;
  result: FirstRunDiscoveryResult;
  kind: FirstRunDiscoveryKind;
};

/* Fills whole rows of the 8, 6 and 4 column grids. */
const MAX_RESULTS_PER_KIND = 24;
const MAX_SOURCES_PER_KIND = 4;
const SOURCE_CONCURRENCY = 2;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function settleLimited<T>(
  tasks: Array<() => Promise<T>>,
  limit: number,
  isCurrent: () => boolean,
  onResult: (value: T) => void,
): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = new Array(tasks.length);
  let cursor = 0;
  async function worker() {
    while (cursor < tasks.length && isCurrent()) {
      const index = cursor++;
      try {
        const value = await tasks[index]();
        results[index] = { status: "fulfilled", value };
        if (isCurrent()) onResult(value);
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, () => worker()));
  return results;
}

function languageRank(lang: string | null | undefined, locale: string): number {
  const value = lang?.trim() ?? "";
  if (value && extensionLanguageMatchesLocale(value, locale)) return 0;
  if (isMultiLanguageExtension(value)) return 1;
  if (value.toLowerCase() === "en" || value.toLowerCase() === "english") return 2;
  return 3;
}

/**
 * A comic extension installs one source per language, so the step would otherwise show four
 * languages of the same catalog. Keep the variant closest to the app language for each name and
 * put the sources in that language first, before the step takes the first few.
 */
export function rankFirstRunDiscoverySources<T extends FirstRunDiscoverySource>(sources: readonly T[], locale: string): T[] {
  const best = new Map<string, { source: T; rank: number; order: number }>();
  sources.forEach((source, order) => {
    const key = (source.group ?? source.name).trim().toLowerCase();
    const rank = languageRank(source.lang, locale);
    const current = best.get(key);
    if (!current || rank < current.rank) best.set(key, { source, rank, order: current?.order ?? order });
  });
  return [...best.values()]
    .sort((left, right) => Number(left.rank !== 0) - Number(right.rank !== 0) || left.order - right.order)
    .map((entry) => entry.source);
}

function discoveryLocale(): string {
  return appliedAppLanguage() ?? (typeof navigator === "undefined" ? "en" : navigator.language) ?? "en";
}

export function createFirstRunDiscoveryWorkflow(
  dependencies: FirstRunDiscoveryDependencies,
): FirstRunDiscoveryWorkflow {
  let items: FirstRunWorkCard[] = [];
  let loading = false;
  let started: Promise<void> | null = null;
  let staleKinds: FirstRunDiscoveryKind[] = [];
  let error: string | null = null;
  let failedSources: string[] = [];
  let sourceCounts: Record<FirstRunDiscoveryKind, number> = { manga: 0, novel: 0 };
  let generation = 0;
  let disposed = false;
  let disposal: Promise<void> | null = null;
  const activeLoads = new Set<Promise<void>>();
  let writeQueue = Promise.resolve();
  const pendingChanges = new Map<string, Promise<boolean>>();
  const pendingStatus = new Map<string, "adding" | "removing">();
  const payloads = new Map<string, WorkPayload>();
  const pickedHere = new Set<string>();
  const shelf = new Map<string, FirstRunWorkCard>();
  const listeners = new Set<() => void>();

  const notify = () => listeners.forEach((listener) => listener());

  function replaceItem(id: string, patch: Partial<FirstRunWorkCard>) {
    items = items.map((item) => item.id === id ? { ...item, ...patch } : item);
    trackShelf();
    notify();
  }

  function trackShelf() {
    for (const item of items) {
      if (item.inLibrary) shelf.set(item.id, item);
      else shelf.delete(item.id);
    }
  }

  function identityOf(kind: FirstRunDiscoveryKind, source: FirstRunDiscoverySource, result: FirstRunDiscoveryResult): string {
    return kind === "manga"
      ? `manga:${source.id}:${result.id}`
      : `novel:${source.id}:${encodeURIComponent(result.path ?? String(result.id))}`;
  }

  function cardOf(id: string, { source, result, kind }: WorkPayload): FirstRunWorkCard {
    // A title picked while this load was running is on the shelf, whatever the source read before that.
    const inLibrary = result.inLibrary || pickedHere.has(id);
    return {
      id,
      kind,
      title: result.title,
      sourceName: source.name,
      coverUrl: result.coverUrl,
      inLibrary,
      status: pendingStatus.get(id) ?? (inLibrary ? "added" : "idle"),
      pickedHere: pickedHere.has(id),
    };
  }

  /** Puts a kind's new titles on screen: the first ones replace the previous load's, the rest follow them. */
  function publish(kind: FirstRunDiscoveryKind, works: readonly WorkPayload[]) {
    if (staleKinds.includes(kind)) {
      staleKinds = staleKinds.filter((entry) => entry !== kind);
      for (const item of items) if (item.kind === kind) payloads.delete(item.id);
      items = items.filter((item) => item.kind !== kind);
    }
    let count = items.filter((item) => item.kind === kind).length;
    const added: FirstRunWorkCard[] = [];
    for (const work of works) {
      if (count >= MAX_RESULTS_PER_KIND) break;
      const id = identityOf(kind, work.source, work.result);
      if (payloads.has(id)) continue;
      payloads.set(id, work);
      added.push(cardOf(id, work));
      count += 1;
    }
    // Comics come before books, as the sources do; titles already shown keep their place.
    items = kind === "manga"
      ? [...items.filter((item) => item.kind === "manga"), ...added, ...items.filter((item) => item.kind === "novel")]
      : [...items, ...added];
    trackShelf();
  }

  type SourceResults = { source: FirstRunDiscoverySource; kind: FirstRunDiscoveryKind; results: FirstRunDiscoveryResult[] };

  /** The first title of each source, then the second of each, so no catalog fills the grid alone. */
  function interleave(groups: readonly SourceResults[]): WorkPayload[] {
    const depth = Math.max(0, ...groups.map((group) => group.results.length));
    return Array.from({ length: depth }).flatMap((_, index) => groups.flatMap(({ source, kind, results }) =>
      results[index] ? [{ source, kind, result: results[index] }] : []));
  }

  async function load(query: string | null) {
    if (disposed) return;
    const currentGeneration = ++generation;
    const isCurrent = () => currentGeneration === generation;
    loading = true;
    staleKinds = ["manga", "novel"];
    error = null;
    failedSources = [];
    notify();
    try {
      const [mangaSourcesResult, novelSourcesResult] = await Promise.allSettled([
        dependencies.loadMangaSources(),
        dependencies.loadNovelSources(),
      ]);
      if (!isCurrent()) return;
      const mangaSources = mangaSourcesResult.status === "fulfilled"
        ? mangaSourcesResult.value.slice(0, MAX_SOURCES_PER_KIND)
        : [];
      const novelSources = novelSourcesResult.status === "fulfilled"
        ? novelSourcesResult.value.slice(0, MAX_SOURCES_PER_KIND)
        : [];
      sourceCounts = { manga: mangaSources.length, novel: novelSources.length };
      notify();

      /* Comics and books load side by side. A source's titles go on screen as it answers, up to its
         share of the grid; what the slower ones leave free is filled at the end. Nobody is looking
         yet while the step is being prepared, so there the sources take turns as they always did. */
      const loadKind = async (
        kind: FirstRunDiscoveryKind,
        sources: readonly FirstRunDiscoverySource[],
        find: (source: FirstRunDiscoverySource, query: string | null) => Promise<FirstRunDiscoveryResult[]>,
      ) => {
        const share = Math.ceil(MAX_RESULTS_PER_KIND / Math.max(1, sources.length));
        const settled = await settleLimited(
          sources.map((source) => async (): Promise<SourceResults> => ({ source, kind, results: await find(source, query) })),
          SOURCE_CONCURRENCY,
          isCurrent,
          (group) => {
            if (listeners.size === 0 || group.results.length === 0) return;
            publish(kind, interleave([{ ...group, results: group.results.slice(0, share) }]));
            notify();
          },
        );
        if (!isCurrent()) return settled;
        publish(kind, interleave(settled.flatMap((result) => result.status === "fulfilled" ? [result.value] : [])));
        notify();
        return settled;
      };
      const settled = (await Promise.all([
        loadKind("manga", mangaSources, (source, text) => dependencies.findManga(source, text)),
        loadKind("novel", novelSources, (source, text) => dependencies.findNovels(source, text)),
      ])).flat();
      if (!isCurrent()) return;

      const taskSources = [...mangaSources, ...novelSources];
      const failures = settled.filter((result): result is PromiseRejectedResult => result.status === "rejected");
      failedSources = [...new Set(settled.flatMap((result, index) => result.status === "rejected" ? [taskSources[index].name] : []))];
      const sourceLoadFailures = [mangaSourcesResult, novelSourcesResult]
        .filter((result): result is PromiseRejectedResult => result.status === "rejected");
      if (taskSources.length === 0 && sourceLoadFailures.length > 0) {
        error = errorMessage(sourceLoadFailures[0].reason);
      } else if (items.length === 0 && failures.length === settled.length && failures.length > 0) {
        error = errorMessage(failures[0].reason);
      }
    } finally {
      if (isCurrent()) {
        loading = false;
        staleKinds = [];
        notify();
      }
    }
  }

  /** Runs a library change after the ones before it, and keeps its state on the card meanwhile. */
  function change(id: string, status: "adding" | "removing", read: Promise<unknown> | undefined, write: (read: unknown) => Promise<void>, done: () => void) {
    error = null;
    const operation = (async () => {
      try {
        const value = await read;
        const turn = writeQueue.then(() => write(value));
        writeQueue = turn.catch(() => {});
        await turn;
        pendingStatus.delete(id);
        done();
        return true;
      } catch (cause) {
        error = errorMessage(cause);
        pendingStatus.delete(id);
        replaceItem(id, status === "adding" ? { status: "idle", inLibrary: false } : { status: "added", inLibrary: true });
        throw cause;
      } finally {
        pendingChanges.delete(id);
        notify();
      }
    })();
    pendingChanges.set(id, operation);
    pendingStatus.set(id, status);
    replaceItem(id, { status });
    return operation;
  }

  const settled = async () => {
    while (pendingChanges.size > 0) await Promise.allSettled([...pendingChanges.values()]);
  };

  function trackedLoad(query: string | null): Promise<void> {
    const operation = load(query);
    activeLoads.add(operation);
    void operation.then(() => activeLoads.delete(operation), () => activeLoads.delete(operation));
    return operation;
  }

  return {
    get items() { return items; },
    get shelf() { return [...shelf.values()]; },
    get loading() { return loading; },
    get staleKinds() { return staleKinds; },
    get saving() { return pendingChanges.size > 0; },
    get error() { return error; },
    get failedSources() { return failedSources; },
    get sourceCounts() { return sourceCounts; },
    start(ready) {
      started ??= (async () => {
        loading = true;
        await ready?.catch(() => {});
        // A search typed meanwhile already says what to show.
        if (!disposed && generation === 0) await trackedLoad(null);
      })();
      return started;
    },
    loadPopular: () => trackedLoad(null),
    search: (query) => trackedLoad(query.trim() || null),
    addToLibrary(id) {
      if (disposed) return Promise.resolve(false);
      const pending = pendingChanges.get(id);
      if (pending) return pending;
      const payload = payloads.get(id);
      const item = items.find((entry) => entry.id === id);
      if (!payload || !item || staleKinds.includes(item.kind)) return Promise.resolve(false);
      if (item.inLibrary) return Promise.resolve(true);
      const { source, result, kind } = payload;
      return change(
        id,
        "adding",
        kind === "novel" ? dependencies.readNovel?.(source, result) : undefined,
        (read) => kind === "manga" ? dependencies.addManga(source, result) : dependencies.addNovel(source, result, read),
        () => {
          pickedHere.add(id);
          const added = { status: "added", inLibrary: true, pickedHere: true } as const;
          // A search may have replaced the grid meanwhile; the shelf keeps the title either way.
          shelf.set(id, { ...item, ...added });
          replaceItem(id, added);
        },
      );
    },
    removeFromLibrary(id) {
      if (disposed || pendingChanges.has(id)) return Promise.resolve(false);
      const payload = payloads.get(id);
      const item = items.find((entry) => entry.id === id);
      const remove = payload?.kind === "manga" ? dependencies.removeManga : dependencies.removeNovel;
      if (!payload || !item || !item.inLibrary || !pickedHere.has(id) || !remove || staleKinds.includes(item.kind)) return Promise.resolve(false);
      return change(id, "removing", undefined, () => remove(payload.source, payload.result), () => {
        pickedHere.delete(id);
        shelf.delete(id);
        replaceItem(id, { status: "idle", inLibrary: false, pickedHere: false });
      });
    },
    settled,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      if (disposal) return disposal;
      disposed = true;
      generation += 1;
      loading = false;
      listeners.clear();
      disposal = (async () => {
        await Promise.allSettled([...activeLoads, settled()]);
        await dependencies.dispose?.();
      })();
      return disposal;
    },
  };
}

export function createProductionFirstRunDiscoveryWorkflow(): FirstRunDiscoveryWorkflow {
  let releaseRuntime: (() => Promise<void>) | undefined;
  const scope = () => ({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  });
  function checkedScope(source: FirstRunDiscoverySource): DiscoveryScope {
    const original = source.scope;
    const current = scope();
    if (!original || original.profileId !== current.profileId || original.serverUrl !== current.serverUrl) {
      throw new Error(translate("firstRun.discover.profileChanged"));
    }
    return original;
  }

  return createFirstRunDiscoveryWorkflow({
    async loadMangaSources() {
      const original = scope();
      const response = await gql<{ sources: { nodes: Source[] } }>(GET_SOURCES);
      return rankFirstRunDiscoverySources((response.sources.nodes ?? [])
        .filter((source) => source.id !== "0" && !shouldHideSource(source, store.settings))
        .map((source) => ({ id: source.id, name: source.displayName || source.name, group: source.name, lang: source.lang, scope: original })), discoveryLocale());
    },
    async loadNovelSources() {
      const original = scope();
      return rankFirstRunDiscoverySources((await loadTrustedInstalledNovelSources(original)).map((source) => ({
        id: source.pluginId,
        name: source.name,
        lang: source.lang,
        scope: original,
      })), discoveryLocale());
    },
    async findManga(source, query) {
      checkedScope(source);
      const response = await searchSourceManga({
        source: source.id,
        type: query ? "SEARCH" : "POPULAR",
        page: 1,
        query,
      });
      checkedScope(source);
      const visible = visibleManga(store.settings);
      return response.fetchSourceManga.mangas.filter((manga) => visible({ ...manga, source: { ...manga.source, id: source.id } })).map((manga) => ({
        id: manga.id,
        title: manga.title,
        coverUrl: manga.thumbnailUrl || null,
        inLibrary: manga.inLibrary,
      }));
    },
    async findNovels(source, query) {
      const original = checkedScope(source);
      releaseRuntime ??= acquireInstalledNovelSourcesRuntime();
      const results = query
        ? await searchInstalledNovelSource(original, source.id, query, 1)
        : await browseInstalledNovelSource(original, source.id, 1);
      checkedScope(source);
      const state = await loadNovelLibraryState(original);
      return results.map((novel) => ({
        id: `${source.id}:${novel.path}`,
        path: novel.path,
        title: novel.title,
        coverUrl: novel.coverUrl,
        inLibrary: state.entries.some((entry) => entry.source.sourceId === source.id && entry.path === novel.path),
      }));
    },
    async addManga(source, result) {
      checkedScope(source);
      const id = Number(result.id);
      if (!Number.isFinite(id)) throw new Error("Invalid manga identifier.");
      await gql(UPDATE_MANGA, { id, inLibrary: true });
      checkedScope(source);
      store.syncLibraryMangaFromDetail({
        id,
        title: result.title,
        thumbnailUrl: result.coverUrl ?? "",
        inLibrary: true,
        source: {
          id: source.id,
          name: source.name,
          displayName: source.name,
          lang: source.lang ?? "",
        },
      });
    },
    async readNovel(source, result) {
      const original = checkedScope(source);
      if (!result.path) throw new Error("Invalid novel path.");
      releaseRuntime ??= acquireInstalledNovelSourcesRuntime();
      return readInstalledNovelDetails(original, source.id, result.path, {
        title: result.title,
        coverUrl: result.coverUrl,
      });
    },
    async addNovel(source, _result, read) {
      const original = checkedScope(source);
      const detail = read as Awaited<ReturnType<typeof readInstalledNovelDetails>>;
      const state = await loadNovelLibraryState(original);
      checkedScope(source);
      const saved = await saveNovelLibraryState(upsertNovelInLibrary(state, detail), original);
      checkedScope(source);
      setSearchNovelLibrarySnapshot(saved.entries, saved.chapters);
      bumpContentSetupVersion();
    },
    async removeManga(source, result) {
      checkedScope(source);
      const id = Number(result.id);
      if (!Number.isFinite(id)) throw new Error("Invalid manga identifier.");
      await gql(UPDATE_MANGA, { id, inLibrary: false });
      checkedScope(source);
      setLibraryMangaSnapshot(store.libraryMangaSnapshot.filter((entry) => entry.id !== id));
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
    },
    async removeNovel(source, result) {
      const original = checkedScope(source);
      const state = await loadNovelLibraryState(original);
      const entry = state.entries.find((candidate) => candidate.source.sourceId === source.id && candidate.path === result.path);
      if (!entry) return;
      checkedScope(source);
      const saved = await saveNovelLibraryState(removeNovelFromLibraryState(state, entry.id), original);
      checkedScope(source);
      setSearchNovelLibrarySnapshot(saved.entries, saved.chapters);
      bumpContentSetupVersion();
    },
    async dispose() { await releaseRuntime?.(); },
  });
}
