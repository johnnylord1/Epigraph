import JSZip from "jszip";
import {
  EPIGRAPH_BACKUP_PAYLOAD_REGISTRY,
  buildEpigraphBackupContainer,
  inspectEpigraphBackupContainer,
  type EpigraphBackupPayloadBuildInput,
  type EpigraphBackupPayloadManifest,
  type BuiltEpigraphBackupContainer,
  type InspectedEpigraphBackupContainer,
} from "./epigraphBackup";
import { novelRepositoryUrlKey } from "../novels/contracts";
import {
  normalizeEpigraphNovelsSnapshot,
  normalizeText,
  normalizeUrl,
  uniqueStrings,
} from "../novels/snapshotNormalization";
import type {
  EpigraphNovelBookmarkEntry,
  EpigraphNovelChapterEntry,
  EpigraphNovelEntry,
  EpigraphNovelHistoryEntry,
  EpigraphNovelPluginReference,
  EpigraphNovelProgressEntry,
  EpigraphNovelRepositoryReference,
  EpigraphNovelRestoreClassification,
  EpigraphNovelRuntimeState,
  EpigraphNovelSourceIdentity,
  EpigraphNovelsExportMode,
  EpigraphNovelsRestoreIssue,
  EpigraphNovelsRestoreOutcome,
  EpigraphNovelsSnapshot,
  RestoredEpigraphNovelsSnapshot,
} from "../novels/snapshotNormalization";

export { normalizeEpigraphNovelsSnapshot };
export type {
  EpigraphNovelBookmarkEntry,
  EpigraphNovelChapterEntry,
  EpigraphNovelEntry,
  EpigraphNovelHistoryEntry,
  EpigraphNovelPluginReference,
  EpigraphNovelProgressEntry,
  EpigraphNovelRepositoryReference,
  EpigraphNovelRestoreClassification,
  EpigraphNovelRuntimeState,
  EpigraphNovelSourceIdentity,
  EpigraphNovelsExportMode,
  EpigraphNovelsRestoreIssue,
  EpigraphNovelsRestoreOutcome,
  EpigraphNovelsRestoreIssueCode,
  EpigraphNovelsSnapshot,
  RestoredEpigraphNovelsSnapshot,
} from "../novels/snapshotNormalization";

export const EPIGRAPH_NOVELS_PAYLOAD_FILE_PATH = "novels.json";

interface NovelsPayloadFile {
  version: 1;
  exportMode: EpigraphNovelsExportMode;
  entries: EpigraphNovelEntry[];
  chapters: EpigraphNovelChapterEntry[];
  progress: EpigraphNovelProgressEntry[];
  bookmarks: EpigraphNovelBookmarkEntry[];
  history: EpigraphNovelHistoryEntry[];
  repositories: EpigraphNovelRepositoryReference[];
  plugins: EpigraphNovelPluginReference[];
}

export interface ParsedEpigraphNovelsPayload {
  inspection: InspectedEpigraphBackupContainer;
  payloadManifest: EpigraphBackupPayloadManifest;
  exportMode: EpigraphNovelsExportMode;
  snapshot: EpigraphNovelsSnapshot;
}

function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

function jsonBytes(input: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(input, null, 2)}\n`);
}

function collectRequiredRepositories(snapshot: EpigraphNovelsSnapshot): string[] {
  return uniqueStrings([
    ...snapshot.repositories?.map((repository) => repository.url) ?? [],
    ...snapshot.plugins?.map((plugin) => plugin.repositoryUrl ?? null) ?? [],
    ...snapshot.entries.map((entry) => entry.source?.repositoryUrl ?? null),
  ].map((value) => normalizeUrl(value)));
}

function toPayloadFile(snapshot: EpigraphNovelsSnapshot, exportMode: EpigraphNovelsExportMode): NovelsPayloadFile {
  return {
    version: 1,
    exportMode,
    entries: snapshot.entries,
    chapters: snapshot.chapters,
    progress: snapshot.progress,
    bookmarks: snapshot.bookmarks,
    history: snapshot.history,
    repositories: snapshot.repositories ?? [],
    plugins: snapshot.plugins ?? [],
  };
}

export async function buildEpigraphNovelsPayload(
  snapshot: EpigraphNovelsSnapshot,
  options: {
    exportMode?: EpigraphNovelsExportMode;
  } = {},
): Promise<EpigraphBackupPayloadBuildInput> {
  const exportMode = options.exportMode ?? "repository-aware";
  const normalizedSnapshot = normalizeEpigraphNovelsSnapshot(snapshot);
  const requiredRepositories = collectRequiredRepositories(normalizedSnapshot);

  return {
    kind: "novels",
    exportMode,
    restoreModesSupported: ["repository-aware", "metadata-only"],
    requiresRuntime: "novels",
    requiresRepositories: requiredRepositories,
    portableByDefault: true,
      metadata: {
      schemaVersion: 1,
      entryCount: normalizedSnapshot.entries.length,
      chapterCount: normalizedSnapshot.chapters.length,
      progressCount: normalizedSnapshot.progress.length,
      bookmarkCount: normalizedSnapshot.bookmarks.length,
      historyCount: normalizedSnapshot.history.length,
      repositoryCount: normalizedSnapshot.repositories?.length ?? 0,
      pluginCount: normalizedSnapshot.plugins?.length ?? 0,
      includesPluginBinaries: false,
    },
    files: [
      {
        path: EPIGRAPH_NOVELS_PAYLOAD_FILE_PATH,
        bytes: jsonBytes(toPayloadFile(normalizedSnapshot, exportMode)),
        contentType: "application/json",
        role: "library",
      },
    ],
  };
}

export async function buildEpigraphNovelsBackupContainer(
  snapshot: EpigraphNovelsSnapshot,
  options: {
    exportMode?: EpigraphNovelsExportMode;
    appVersion?: string | null;
    platform?: string | null;
    sourceProfileId?: string | null;
  } = {},
): Promise<BuiltEpigraphBackupContainer> {
  const payload = await buildEpigraphNovelsPayload(snapshot, {
    exportMode: options.exportMode,
  });

  return buildEpigraphBackupContainer({
    appVersion: options.appVersion ?? null,
    platform: options.platform ?? null,
    sourceSurface: "desktop",
    sourceProfileId: options.sourceProfileId ?? null,
    payloads: [payload],
  });
}

export async function parseEpigraphNovelsPayload(
  bytes: Uint8Array | ArrayBuffer,
): Promise<ParsedEpigraphNovelsPayload> {
  const inspection = await inspectEpigraphBackupContainer(bytes);
  if (inspection.hasErrors) {
    throw new Error("Epigraph backup container failed inspection.");
  }

  const payloadManifest = inspection.payloadManifests.novels;
  if (!payloadManifest) {
    throw new Error("The selected Epigraph backup does not contain a novels payload.");
  }

  const registry = EPIGRAPH_BACKUP_PAYLOAD_REGISTRY.novels;
  const archivePath = `${registry.rootPath}/${EPIGRAPH_NOVELS_PAYLOAD_FILE_PATH}`;
  const zip = await JSZip.loadAsync(toUint8Array(bytes));
  const file = zip.file(archivePath);
  if (!file) {
    throw new Error(`Novels payload is missing ${EPIGRAPH_NOVELS_PAYLOAD_FILE_PATH}.`);
  }

  let parsed: NovelsPayloadFile;
  try {
    parsed = JSON.parse(await file.async("text")) as NovelsPayloadFile;
  } catch {
    throw new Error("Novels payload is not valid JSON.");
  }

  if (parsed.version !== 1 || !Array.isArray(parsed.entries)) {
    throw new Error("Novels payload uses an unsupported schema version.");
  }

  return {
    inspection,
    payloadManifest,
    exportMode: parsed.exportMode === "metadata-only" ? "metadata-only" : "repository-aware",
    snapshot: normalizeEpigraphNovelsSnapshot({
      entries: parsed.entries,
      chapters: Array.isArray(parsed.chapters) ? parsed.chapters : [],
      progress: Array.isArray(parsed.progress) ? parsed.progress : [],
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      repositories: Array.isArray(parsed.repositories) ? parsed.repositories : [],
      plugins: Array.isArray(parsed.plugins) ? parsed.plugins : [],
    }),
  };
}

function classifyNovelEntry(
  entry: EpigraphNovelEntry,
  runtime: EpigraphNovelRuntimeState,
): EpigraphNovelRestoreClassification {
  const repositorySet = new Set(runtime.repositoryUrls.map((value) => normalizeUrl(value)).filter((value): value is string => Boolean(value)).map(novelRepositoryUrlKey));
  const pluginSet = new Set(runtime.installedPluginIds.map((value) => normalizeText(value)).filter((value): value is string => Boolean(value)));
  const sourceSet = new Set(runtime.availableSourceIds.map((value) => normalizeText(value)).filter((value): value is string => Boolean(value)));

  const requiredRepositoryUrl = normalizeUrl(entry.source?.repositoryUrl);
  const requiredPluginId = normalizeText(entry.source?.pluginId);
  const requiredSourceId = normalizeText(entry.source?.sourceId);

  let outcome: EpigraphNovelsRestoreOutcome = "restored-usable";

  if (!requiredRepositoryUrl && !requiredPluginId && !requiredSourceId) {
    outcome = "restored-metadata-only";
  } else if (requiredRepositoryUrl && !repositorySet.has(novelRepositoryUrlKey(requiredRepositoryUrl))) {
    outcome = "restored-needs-repository";
  } else if (
    (requiredPluginId && !pluginSet.has(requiredPluginId))
    || (requiredSourceId && !sourceSet.has(requiredSourceId))
  ) {
    outcome = "restored-needs-plugin";
  }

  return {
    novelId: entry.id,
    title: entry.title,
    outcome,
    requiredRepositoryUrl,
    requiredPluginId,
    requiredSourceId,
  };
}

export function classifyEpigraphNovelsSnapshot(
  snapshot: EpigraphNovelsSnapshot,
  exportMode: EpigraphNovelsExportMode,
  runtime: EpigraphNovelRuntimeState,
): RestoredEpigraphNovelsSnapshot {
  const normalizedSnapshot = normalizeEpigraphNovelsSnapshot(snapshot);
  const classifications = normalizedSnapshot.entries.map((entry) => classifyNovelEntry(entry, runtime));
  const issues: EpigraphNovelsRestoreIssue[] = [...(normalizedSnapshot.importIssues ?? [])];

  for (const item of classifications) {
    if (item.outcome === "restored-needs-repository") {
      issues.push({
        code: "missing-required-repository",
        novelId: item.novelId,
        message: `Novel "${item.title}" requires repository ${item.requiredRepositoryUrl}.`,
      });
    } else if (item.outcome === "restored-needs-plugin") {
      issues.push({
        code: item.requiredSourceId ? "missing-required-source" : "missing-required-plugin",
        novelId: item.novelId,
        message: item.requiredSourceId
          ? `Novel "${item.title}" requires source ${item.requiredSourceId}.`
          : `Novel "${item.title}" requires plugin ${item.requiredPluginId}.`,
      });
    } else if (item.outcome === "restored-metadata-only") {
      issues.push({
        code: "metadata-only-novel",
        novelId: item.novelId,
        message: `Novel "${item.title}" restored as metadata-only.`,
      });
    }
  }

  return {
    ...normalizedSnapshot,
    exportMode,
    classifications,
    issues,
    summary: {
      totalEntries: normalizedSnapshot.entries.length,
      restoredUsableCount: classifications.filter((item) => item.outcome === "restored-usable").length,
      restoredNeedsRepositoryCount: classifications.filter((item) => item.outcome === "restored-needs-repository").length,
      restoredNeedsPluginCount: classifications.filter((item) => item.outcome === "restored-needs-plugin").length,
      restoredMetadataOnlyCount: classifications.filter((item) => item.outcome === "restored-metadata-only").length,
    },
  };
}

export async function restoreEpigraphNovelsPayload(
  bytes: Uint8Array | ArrayBuffer,
  runtime: EpigraphNovelRuntimeState,
): Promise<RestoredEpigraphNovelsSnapshot> {
  const parsed = await parseEpigraphNovelsPayload(bytes);
  return classifyEpigraphNovelsSnapshot(parsed.snapshot, parsed.exportMode, runtime);
}
