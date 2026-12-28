import type { NativeSourceRestoreChoice, ReconciliationClusterResult } from "../reconciliation/types";
import { extensionStoreIndexCandidates, extensionStoreKey } from "../manga/runtime/storeUrl";
import { backupFileBytes } from "./backupFileBytes";
import { loadSettingsStorageRuntime } from "./storageRuntime";

export interface MangaDependencyPlan {
  repositories: readonly { id: string; indexUrl: string }[];
  requiredRepositories: string[];
  /** Display names the backup gives its repositories, by index URL. */
  repositoryNames?: Record<string, string>;
  extensions: readonly { packageName: string; storeId: string | null; isInstalled: boolean; name?: string; language?: string; iconUrl?: string | null }[];
  sources: ReconciliationClusterResult[];
  warnings: Array<string | { kind: string; message: string }>;
}

const PARALLEL_INSTALLS = 3;

export function createMangaRestoreDependencySession(deps: {
  target(): string;
  /** `suggestReplacements` also searches the installed sources for the ones the backup misses, which is slow. */
  inspect(options: { suggestReplacements: boolean }): Promise<MangaDependencyPlan>;
  admit(): Promise<() => Promise<void>>;
  install(packageName: string): Promise<void>;
  add(url: string): Promise<void>;
}) {
  const target = deps.target();
  let running = false;
  const validate = () => { if (deps.target() !== target) throw Error("RESTORE_TARGET_CHANGED"); };
  async function inspect(suggestReplacements: boolean) { validate(); const plan = await deps.inspect({ suggestReplacements }); validate(); return plan; }
  async function prepare(action: (plan: MangaDependencyPlan) => Promise<void>) {
    validate(); if (running) throw Error("RESTORE_CONFLICT");
    running = true;
    let release: (() => Promise<void>) | undefined;
    try {
      release = await deps.admit(); validate();
      const plan = await inspect(false); validate();
      await action(plan); validate();
      return await inspect(false);
    } finally { try { await release?.(); } finally { running = false; } }
  }
  return { inspect: () => inspect(false),
    /** The same plan with replacements looked up online, which can take a minute; it holds nothing back. */
    suggest: () => inspect(true),
    install(approval: { packageName: string; storeId: string }) {
      const { packageName, storeId } = approval;
      return prepare(async plan => {
        const matches = plan.extensions.filter(extension => extension.packageName === packageName);
        if (matches.length !== 1 || matches[0].storeId !== storeId || !plan.repositories.some(repo => repo.id === storeId)) throw Error("RESTORE_EXTENSION_ORIGIN_CHANGED");
        if (!matches[0].isInstalled) await deps.install(packageName);
      });
    },
    addRepository(url: string) {
      return prepare(async plan => {
        if (!plan.requiredRepositories.includes(url)) throw Error("RESTORE_REPOSITORY_NOT_REQUESTED");
        if (!plan.repositories.some(repo => extensionStoreKey(repo.indexUrl) === extensionStoreKey(url))) await deps.add(url);
      });
    },
    /** `onProgress` hears when each package starts and when it is installed. */
    installMany(approvals: Array<{ packageName: string; storeId: string }>, onProgress?: (packageName: string, state: "working" | "done") => void) {
      return prepare(async plan => {
        const queue = approvals.map(({ packageName, storeId }) => {
          const matches = plan.extensions.filter(extension => extension.packageName === packageName);
          if (matches.length !== 1 || matches[0].storeId !== storeId || !plan.repositories.some(repo => repo.id === storeId)) throw Error("RESTORE_EXTENSION_ORIGIN_CHANGED");
          return matches[0];
        });
        // Most of an install is its download, so a few run at once. The first failure starts no other,
        // and those already running end before this one is reported.
        let failure: { error: unknown } | null = null;
        const installNext = async () => {
          for (let next = queue.shift(); next && !failure; next = queue.shift()) {
            onProgress?.(next.packageName, "working");
            try { if (!next.isInstalled) await deps.install(next.packageName); }
            catch (error) { failure ??= { error }; return; }
            onProgress?.(next.packageName, "done");
          }
        };
        await Promise.all(Array.from({ length: PARALLEL_INSTALLS }, installNext));
        if (failure) throw (failure as { error: unknown }).error;
      });
    },
    /** `onProgress` hears when each repository starts and how it ended. */
    async addRepositories(urls: string[], onProgress?: (url: string, state: "working" | "done" | "failed") => void) {
      const failed: string[] = [];
      const plan = await prepare(async current => {
        for (const url of urls) {
          if (!current.requiredRepositories.includes(url)) throw Error("RESTORE_REPOSITORY_NOT_REQUESTED");
          if (current.repositories.some(repo => extensionStoreKey(repo.indexUrl) === extensionStoreKey(url))) continue;
          onProgress?.(url, "working");
          try { await deps.add(url); onProgress?.(url, "done"); } catch { failed.push(url); onProgress?.(url, "failed"); }
        }
      });
      return { plan, failed };
    },
  };
}

export async function createProductionMangaDependencySession(file: File, format: "native" | "epigraph") {
  const [{ store, bumpContentSetupVersion }, { getManagedSourceRuntime }, { invoke }, { gql }, { GET_TRACKERS }] = await Promise.all([
    import("../../store/state.svelte"), import("../manga/runtime"), import("../bridge"), import("../client"), import("../startupQueries"),
  ]);
  const profileId = store.runtimeResolvedLocalProfileId;
  const target = () => JSON.stringify([store.runtimeResolvedLocalProfileId, store.runtimeServerUrl]);
  const frozen = target();
  const validate = () => { if (target() !== frozen) throw Error("RESTORE_TARGET_CHANGED"); };
  const storage = await loadSettingsStorageRuntime(); validate();
  const runtime = await getManagedSourceRuntime(); validate();
  const native = format === "epigraph" ? await storage.extractEpigraphMangaPayloadFile(await file.arrayBuffer()) : file;
  const bytes = await backupFileBytes(native); validate();
  return createMangaRestoreDependencySession({ target,
    inspect: async ({ suggestReplacements }) => {
      validate();
      const [inventory, trackers, overlay, repositories, extensions] = await Promise.all([
        // Reading the backup refreshed the extension list, and so does adding a repository.
        storage.loadSourceInventory({ refresh: false }), gql<{ trackers: { nodes: import("../types").Tracker[] } }>(GET_TRACKERS), storage.readOverlayFile(), runtime.listStores(), runtime.listExtensions(),
      ]); validate();
      const parsed = await storage.parseMihonBackup(bytes, inventory.inventory); validate();
      const { analysis } = await storage.analyzeBackupReconciliation(
        bytes, inventory.inventory, trackers.trackers.nodes ?? [], overlay, undefined, suggestReplacements ? undefined : new Set(),
      ); validate();
      const sources = [...analysis.exactMatches, ...analysis.autoReconciled, ...analysis.needsReview, ...analysis.unresolved];
      const packages = new Set(sources.flatMap(source => source.candidates.map(candidate => candidate.extensionPkgName)).filter(Boolean));
      return { repositories, requiredRepositories: parsed.extensionStores.map(repo => repo.indexUrl),
        repositoryNames: Object.fromEntries(parsed.extensionStores.filter(repo => repo.name?.trim()).map(repo => [repo.indexUrl, repo.name.trim()])),
        extensions: extensions.filter(extension => packages.has(extension.packageName)), sources,
        warnings: [...inventory.warnings, ...analysis.warnings] };
    },
    admit: async () => {
      validate(); const token = await invoke<string>("restore_session_admit", { profileId });
      if (typeof token !== "string" || !token) throw Error("RESTORE_SESSION_UNAVAILABLE");
      return () => invoke<void>("restore_session_release", { token });
    },
    install: async packageName => { validate(); await runtime.installExtension({ packageName, assertTarget: validate }); validate(); bumpContentSetupVersion(); },
    add: async url => {
      validate();
      let lastError: unknown = null;
      for (const indexUrl of extensionStoreIndexCandidates(url)) {
        try {
          await runtime.addStore({ indexUrl, assertTarget: validate });
          lastError = null;
          break;
        } catch (error) {
          validate();
          lastError = error;
        }
      }
      if (lastError) throw lastError;
      validate(); await runtime.refreshExtensions(undefined, validate); validate(); bumpContentSetupVersion();
    },
  });
}

export type MangaRestoreChoices = Record<string, NativeSourceRestoreChoice>;
