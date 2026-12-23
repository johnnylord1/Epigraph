import type { NovelSourceSearchResult } from "../novels/domain";
import type { NovelRepositoryScopeInput } from "../novels/repositoryState";
import { searchInstalledNovelSource } from "../novels/sources";
import { bestTitleScore } from "./titleMatcher";

export interface ScoredNovelResult {
  result: NovelSourceSearchResult;
  similarity: number;
}

export interface NovelSourceSearchOutcome {
  results: ScoredNovelResult[];
  error: string | null;
}

export interface SearchNovelSourcesLiveInput {
  scopeInput: NovelRepositoryScopeInput;
  pluginIds: string[];
  query: string;
  /** The title the results are scored against: the novel or book being moved. */
  title: string;
  concurrency?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  search?: typeof searchInstalledNovelSource;
  /** Called once per source as soon as that source answers, never after the signal aborts. */
  onSourceDone: (pluginId: string, outcome: NovelSourceSearchOutcome) => void;
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The source took too long to answer.")), timeoutMs);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

// The novel twin of searchSourcesLive: every novel source searched for the same query, a few at a
// time, each reported the moment it answers, so a slow or failing plugin never holds back the rest.
// A plugin search cannot be cancelled, so one that outlives its time is reported as failed and its
// late answer is dropped.
export async function searchNovelSourcesLive(input: SearchNovelSourcesLiveInput): Promise<void> {
  const search = input.search ?? searchInstalledNovelSource;
  const query = input.query.trim();
  const queue = [...input.pluginIds];
  const limit = Math.max(1, Math.min(input.concurrency ?? 4, queue.length));
  if (!query || queue.length === 0) return;

  const worker = async () => {
    while (queue.length > 0 && !input.signal?.aborted) {
      const pluginId = queue.shift()!;
      let outcome: NovelSourceSearchOutcome;
      try {
        const results = await withTimeout(search(input.scopeInput, pluginId, query, 1), input.timeoutMs ?? 15000);
        outcome = {
          results: results
            .map((result) => ({ result, similarity: bestTitleScore(input.title, result.title) }))
            .sort((left, right) => right.similarity - left.similarity),
          error: null,
        };
      } catch (error) {
        outcome = { results: [], error: error instanceof Error ? error.message : String(error) };
      }
      if (input.signal?.aborted) return;
      input.onSourceDone(pluginId, outcome);
    }
  };

  await Promise.all(Array.from({ length: limit }, worker));
}
