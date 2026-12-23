import { UPDATE_TRACK } from "../queries";

export type TrackerGraphqlExecutor = (query: string, variables?: Record<string, unknown>) => Promise<unknown>;

/** Suwayomi advances only existing tracker records and never lowers the stored chapter progress. */
export const TRACK_PROGRESS = `
  mutation TrackProgress($mangaId: Int!) {
    trackProgress(input: { mangaId: $mangaId }) {
      trackRecords { id }
    }
  }
`;

/** Call after a successful read-state save. An unset preference keeps the feature enabled. */
export async function updateTrackerProgressAfterRead(
  execute: TrackerGraphqlExecutor,
  mangaId: number,
  enabled: boolean | undefined,
): Promise<boolean> {
  if (enabled === false || !Number.isSafeInteger(mangaId) || mangaId <= 0) return false;
  try {
    await execute(TRACK_PROGRESS, { mangaId });
    return true;
  } catch {
    // Tracker outages must not affect the already-saved chapter state.
    return false;
  }
}

export function shouldSetPrivateOnNewTrackerLink(input: {
  enabled: boolean | undefined;
  supportsPrivateTracking: boolean | undefined;
  alreadyLinked: boolean;
}): boolean {
  return input.enabled === true && input.supportsPrivateTracking === true && !input.alreadyLinked;
}

/** Make a newly created link private without making the link itself depend on tracker availability. */
export async function setNewTrackerLinkPrivate(
  execute: TrackerGraphqlExecutor,
  input: {
    recordId: number;
    enabled: boolean | undefined;
    supportsPrivateTracking: boolean | undefined;
    alreadyLinked: boolean;
  },
): Promise<unknown | null> {
  if (!shouldSetPrivateOnNewTrackerLink(input)) return null;
  try {
    return await execute(UPDATE_TRACK, { recordId: input.recordId, private: true });
  } catch {
    return null;
  }
}
