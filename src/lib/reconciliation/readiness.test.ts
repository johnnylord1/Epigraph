import { describe, expect, it } from "vitest";
import { buildRestoreReadiness, withSuggestions } from "./readiness";
import type { ReconciliationAnalysis, ReconciliationClusterResult, SourceInventoryEntry } from "./types";

const cluster = (over: Partial<ReconciliationClusterResult> = {}): ReconciliationClusterResult => ({
  orphanSourceId: "old", sourceName: "Gone", sourceLang: "en", status: "unresolved", sampleManga: [],
  selectedCandidate: null, candidates: [], ...over,
});
const analysis = (unresolved: ReconciliationClusterResult[]): ReconciliationAnalysis => ({
  backupFingerprint: "b", sourceInventoryFingerprint: "s", exactMatches: [], autoReconciled: [], needsReview: [], unresolved, warnings: [],
});
const installed = [{ kind: "installed", sourceId: "new", name: "New", lang: "en", displayName: "New" }] as SourceInventoryEntry[];
const found = cluster({ status: "needs_review", candidates: [{ sourceId: "new", sourceName: "New", sourceLang: "en" } as ReconciliationClusterResult["candidates"][number]] });

describe("replacements found after the backup was opened", () => {
  it("make a source mapped to one of them restorable", () => {
    const opened = analysis([cluster({ notSearched: true })]);
    const choices = { old: { mode: "map", sourceId: "new", name: "New", lang: "en" } } as const;
    expect(buildRestoreReadiness(opened, choices, installed, []).blocksRestore).toBe(true);
    const merged = withSuggestions(opened, [found]);
    expect(merged.needsReview).toEqual([found]);
    expect(buildRestoreReadiness(merged, choices, installed, []).blocksRestore).toBe(false);
  });

  it("never replace a result that was already searched", () => {
    const opened = analysis([cluster()]);
    expect(withSuggestions(opened, [found]).unresolved).toEqual(opened.unresolved);
  });
});
