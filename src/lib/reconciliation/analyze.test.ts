import protobuf from "protobufjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MIHON_BACKUP_PROTO } from "../backup/mihonProto";
import type { SourceInventoryEntry } from "./types";

const search = vi.hoisted(() => vi.fn(async (_input: { sourceId: string }) => []));
vi.mock("../manga/sourceSearch", () => ({ fetchSourceMangaSearchWithFallback: search }));

import { analyzeBackupReconciliation, overlayEntryFromAnalysis } from "./analyze";

const installed = (sourceId: string, name: string): SourceInventoryEntry => ({
  sourceId, name, lang: "en", displayName: name, kind: "installed", extensionPkgName: null, extensionName: null, extensionInstalled: true,
});
const inventory = [installed("0", "Local source"), installed("321", "Other")];
const overlay = { version: 1 as const, entries: {} };

/** A backup of two works, each from a source that is not here. */
function backup(title: string): Uint8Array {
  const type = protobuf.parse(MIHON_BACKUP_PROTO).root.lookupType("Backup");
  return type.encode(type.fromObject({
    backupManga: [{ source: 111, url: "/a", title: `${title} A`, favorite: true }, { source: 222, url: "/b", title: `${title} B`, favorite: true }],
    backupSources: [{ name: "Gone one", sourceId: 111 }, { name: "Gone two", sourceId: 222 }],
  })).finish();
}

describe("replacement suggestions", () => {
  beforeEach(() => search.mockClear());

  it("searches the installed online sources, never the folder on this computer", async () => {
    await analyzeBackupReconciliation(backup("First"), inventory, [], overlay);
    expect(search).toHaveBeenCalled();
    expect(new Set(search.mock.calls.map(([input]) => input.sourceId))).toEqual(new Set(["321"]));
  });

  it("searches nothing once the choices are made, and does not remember that as a result", async () => {
    const { analysis } = await analyzeBackupReconciliation(backup("Second"), inventory, [], overlay, undefined, new Set());
    expect(search).not.toHaveBeenCalled();
    expect(analysis.unresolved.map((cluster) => cluster.orphanSourceId)).toEqual(["111", "222"]);
    expect(overlayEntryFromAnalysis(analysis).clusters).toEqual({});
  });

  it("still looks for the source the user mapped", async () => {
    const { analysis } = await analyzeBackupReconciliation(backup("Third"), inventory, [], overlay, undefined, new Set(["222"]));
    expect(search).toHaveBeenCalledOnce();
    expect(Object.keys(overlayEntryFromAnalysis(analysis).clusters)).toEqual(["222"]);
  });
});
