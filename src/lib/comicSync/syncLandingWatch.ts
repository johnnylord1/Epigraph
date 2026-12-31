import { syncdGetSyncProgressIfRunning, type SyncdLandedWorks, type SyncdSyncProgress } from "../syncdDesktop";

/** How often this window checks while changes are actively arriving or without event wakes. */
const SYNC_LANDING_INTERVAL_MS = 5_000;

/** Idle safety fallback interval when event-driven wake subscriptions are active. */
export const SYNC_LANDING_IDLE_FALLBACK_MS = 60_000;

/** A change is announced before Core has put it into Suwayomi; checks stay close for this long after. */
export const SYNC_LANDING_WAKE_WINDOW_MS = 15_000;
/** Most land within a second or two, so the first checks after an announcement are closer. */
const SYNC_LANDING_SOON_WINDOW_MS = 5_000;
const SYNC_LANDING_SOON_MS = 1_000;
/** Fewer chapters than this waiting is someone reading, not an arrival whose reads must be spaced. */
const PROGRESS_BACKLOG_CHAPTERS = 50;

/** A library that just began to arrive fills up on screen: it is checked and read this often at first. */
const SYNC_ARRIVAL_START_WINDOW_MS = 20_000;
const SYNC_ARRIVAL_START_RELOAD_MS = 500;
const SYNC_ARRIVAL_START_CHECK_MS = 300;

/** While changes keep landing, how often they are shown; each reload reads the whole library. */
export const SYNC_LIVE_RELOAD_INTERVAL_MS = 20_000;

/** The same once only reading progress is left: it can last hours and changes little on screen. */
export const SYNC_PROGRESS_RELOAD_INTERVAL_MS = 60_000;

/** The wait after a reload, in reload durations, so a large library is not read back to back. */
const SYNC_RELOAD_GAP_PER_RELOAD = 4;

/**
 * Tells when changes synced from paired devices have landed in Suwayomi, so pages showing the
 * library reload them: Core applied projections since the last landing, or the last work's details
 * finished loading. An isolated change lands at once; changes that keep coming land at most once
 * per interval (`progressIntervalMs` while only reading progress is pending, `liveIntervalMs`
 * otherwise, or `minGapMs` if longer), and what is left lands when the interval ends. The first
 * reading is only the baseline, since the library is read live at startup.
 */
export function createSyncLandingDetector(
  now: () => number = Date.now,
  liveIntervalMs = SYNC_LIVE_RELOAD_INTERVAL_MS,
  progressIntervalMs = SYNC_PROGRESS_RELOAD_INTERVAL_MS,
): (progress: SyncdSyncProgress | null, minGapMs?: number) => boolean {
  let lastApplied: number | null = null;
  let lastDetails = 0;
  let unseen = false;
  let lastLandedAt: number | null = null;
  return (progress, minGapMs = 0) => {
    if (!progress) return false;
    const applied = progress.appliedProjections ?? 0;
    const moved = lastApplied !== null && applied !== lastApplied;
    if (moved || (lastDetails > 0 && progress.pendingDetails === 0)) unseen = true;
    lastApplied = applied;
    lastDetails = progress.pendingDetails;
    if (!unseen) return false;
    const progressOnly = progress.pendingProjections > 0 && progress.pendingCatalogProjections === 0;
    const intervalMs = Math.max(progressOnly ? progressIntervalMs : liveIntervalMs, minGapMs);
    if (lastLandedAt !== null && now() - lastLandedAt < intervalMs) return false;
    unseen = false;
    lastLandedAt = now();
    return true;
  };
}

/** Past this many works in one read, reading the whole library costs about the same. */
export const MAX_WORKS_PER_READ = 150;
/** An arrival larger than this ends with one full read, as a check on everything it brought. */
export const ARRIVAL_RECONCILE_WORKS = 25;
const FAILED_READ_RETRY_MS = 20_000;
const FAILED_READ_MAX_RETRY_MS = 300_000;

/** What the window still has to read, from what Core says landed after the window's last reading. */
export function createLandedWorksTracker() {
  let cursor: number | undefined;
  let catalogSequence: number | undefined;
  const pending = new Set<number>();
  let needsLibrary = false;
  let catalogChanged = false;
  let landedCount = 0;
  return {
    cursor: () => cursor,
    /** The first reading only says where to start from. */
    note(landed: SyncdLandedWorks, profileId: string | null) {
      if (cursor !== undefined) {
        if (landed.sequence < cursor || landed.floor > cursor) needsLibrary = true;
        for (const work of landed.works) {
          if (profileId !== null && work.profileId !== profileId) continue;
          pending.add(work.mangaId);
          landedCount += 1;
        }
        if (landed.catalogSequence !== catalogSequence) catalogChanged = true;
        if (pending.size > MAX_WORKS_PER_READ) needsLibrary = true;
      }
      cursor = landed.sequence;
      catalogSequence = landed.catalogSequence;
    },
    pendingIds: () => [...pending],
    needsLibrary: () => needsLibrary,
    catalogChanged: () => catalogChanged,
    landedCount: () => landedCount,
    settled: () => !needsLibrary && pending.size === 0,
    requestLibrary: () => { needsLibrary = true; },
    worksRead: (ids: number[]) => { for (const id of ids) pending.delete(id); },
    /** The full read dispatches what the category listeners need, too. */
    libraryRead: () => { needsLibrary = false; catalogChanged = false; pending.clear(); },
    catalogSeen: () => { catalogChanged = false; },
    startCounting: () => { landedCount = 0; },
  };
}

/**
 * Minimized or hidden in the tray. WebView2 keeps `document.hidden` false for both, and a window that
 * only lost focus is still on screen beside another app, so its library stays current.
 */
export async function isWindowOutOfSight(
  win: { isMinimized: () => Promise<boolean>; isVisible: () => Promise<boolean> } | null,
): Promise<boolean> {
  if (document.hidden) return true;
  if (!win) return false;
  try {
    const [minimized, visible] = await Promise.all([win.isMinimized(), win.isVisible()]);
    return minimized || !visible;
  } catch {
    return false;
  }
}

export interface SyncLandingHandlers {
  isPaused: () => boolean | Promise<boolean>;
  profileId: () => string | null;
  /** Reads only these works. Throws when they were not read. */
  readWorks: (ids: number[]) => Promise<void> | void;
  /** Reads the whole library. Throws when it was not read. */
  readLibrary: () => Promise<void> | void;
  /** Library membership or categories changed; the works themselves are read apart. */
  catalogChanged: () => void;
  arriving: (progress: SyncdSyncProgress | null) => boolean;
  /** Told when that changes; once they stop, only after everything that landed was read. */
  onArriving: (arriving: boolean) => void;
  /**
   * Optional event-driven wake subscription (e.g., syncd replication/library events + window focus).
   * When supplied, idle checks back off to `idlePollIntervalMs` (default 60s) and wake immediately
   * whenever `wake()` is invoked, switching back to the fast 5s cadence only while sync is active.
   */
  subscribeWake?: (wake: () => void) => (() => void) | Promise<() => void>;
  idlePollIntervalMs?: number;
}

export function startSyncLandingWatch(handlers: SyncLandingHandlers): () => void {
  const works = createLandedWorksTracker();
  // Only for a Core too old to say which works landed.
  const landedWithoutWorks = createSyncLandingDetector();
  let stopped = false, running = false, wasArriving = false, reconcile = false, startedReading = false;
  let lastLibraryAt: number | null = null, lastWorksAt: number | null = null, lastCatalogAt: number | null = null;
  let libraryGapMs = 0, worksGapMs = 0, retryAt = 0, consecutiveFailures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wakePending = false;
  let wokenAt = Number.NEGATIVE_INFINITY;
  let arrivalStartedAt = Number.NEGATIVE_INFINITY;
  let wakeUnlisten: (() => void) | null = null;
  const hasEventWake = typeof handlers.subscribeWake === "function";
  const idleIntervalMs = handlers.idlePollIntervalMs ?? SYNC_LANDING_IDLE_FALLBACK_MS;
  const elapsed = (since: number | null, intervalMs: number, gapMs: number) =>
    since === null || Date.now() - since >= Math.max(intervalMs, gapMs);

  const arrivalJustStarted = () => wasArriving && Date.now() - arrivalStartedAt < SYNC_ARRIVAL_START_WINDOW_MS;

  const nextDelayMs = () => {
    // A failed read is tried again on time, not at the next check after it.
    const untilRetry = retryAt - Date.now();
    return untilRetry > 0 ? Math.min(checkDelayMs(), untilRetry) : checkDelayMs();
  };

  const checkDelayMs = () => {
    if (arrivalJustStarted()) return SYNC_ARRIVAL_START_CHECK_MS;
    if (!hasEventWake) return SYNC_LANDING_INTERVAL_MS;
    const sinceWake = Date.now() - wokenAt;
    if (!wasArriving && sinceWake < SYNC_LANDING_SOON_WINDOW_MS) return SYNC_LANDING_SOON_MS;
    const active = wasArriving || !works.settled() || works.catalogChanged() || sinceWake < SYNC_LANDING_WAKE_WINDOW_MS;
    return active ? SYNC_LANDING_INTERVAL_MS : idleIntervalMs;
  };

  const scheduleNext = (delayMs = nextDelayMs()) => {
    if (stopped) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void tick();
    }, delayMs);
  };

  const read = async (progress: SyncdSyncProgress | null, urgent: boolean, forced: boolean) => {
    const progressOnly = !!progress && progress.pendingProjections >= PROGRESS_BACKLOG_CHAPTERS
      && progress.pendingCatalogProjections === 0 && !works.catalogChanged();
    const startedAt = Date.now();
    if (works.needsLibrary()) {
      const intervalMs = progressOnly
        ? SYNC_PROGRESS_RELOAD_INTERVAL_MS
        : arrivalJustStarted() ? SYNC_ARRIVAL_START_RELOAD_MS : SYNC_LIVE_RELOAD_INTERVAL_MS;
      if (!forced && !urgent && !elapsed(lastLibraryAt, intervalMs, libraryGapMs)) return;
      lastLibraryAt = startedAt;
      await handlers.readLibrary();
      if (stopped) return;
      // The user is watching the first moments of an arrival: its reads wait no longer than they take.
      libraryGapMs = (Date.now() - startedAt) * (arrivalJustStarted() ? 1 : SYNC_RELOAD_GAP_PER_RELOAD);
      works.libraryRead();
      return;
    }
    const ids = works.pendingIds();
    if (ids.length > 0 && (urgent || elapsed(lastWorksAt, progressOnly ? SYNC_PROGRESS_RELOAD_INTERVAL_MS : 0, worksGapMs))) {
      lastWorksAt = startedAt;
      try {
        await handlers.readWorks(ids);
      } catch (error) {
        works.requestLibrary();
        throw error;
      }
      if (stopped) return;
      worksGapMs = (Date.now() - startedAt) * SYNC_RELOAD_GAP_PER_RELOAD;
      works.worksRead(ids);
    }
    if (works.catalogChanged() && elapsed(lastCatalogAt, SYNC_LIVE_RELOAD_INTERVAL_MS, 0)) {
      lastCatalogAt = Date.now();
      works.catalogSeen();
      handlers.catalogChanged();
    }
  };

  const tick = async () => {
    if (stopped) return;
    if (running) {
      wakePending = true;
      return;
    }
    running = true;
    wakePending = false;
    try {
      // The first reading says where changes count from, so it does not wait for the window: what
      // lands while it stays hidden is read once it is shown.
      if (startedReading && await handlers.isPaused()) return;
      if (stopped) return;
      const progress = await syncdGetSyncProgressIfRunning(works.cursor()).catch(() => null);
      if (stopped) return;
      if (progress) startedReading = true;
      const arriving = handlers.arriving(progress);
      if (arriving && !wasArriving) {
        wasArriving = true;
        arrivalStartedAt = Date.now();
        works.startCounting();
        handlers.onArriving(true);
      }
      const landed = progress?.landed;
      // What landed before the first reading is not listed, so that arrival ends with a full read.
      if (landed && works.cursor() === undefined && arriving) reconcile = true;
      if (landed) works.note(landed, handlers.profileId());
      const forced = !landed && landedWithoutWorks(progress, libraryGapMs);
      if (forced) works.requestLibrary();
      const arrivalEnded = wasArriving && !arriving;
      if (arrivalEnded && (!landed || reconcile || works.landedCount() > ARRIVAL_RECONCILE_WORKS)) works.requestLibrary();
      if (Date.now() >= retryAt) {
        try {
          await read(progress, arrivalEnded, forced);
          consecutiveFailures = 0;
        } catch (error) {
          const delayMs = Math.min(FAILED_READ_MAX_RETRY_MS, FAILED_READ_RETRY_MS * (2 ** consecutiveFailures));
          consecutiveFailures = Math.min(consecutiveFailures + 1, 10);
          retryAt = Date.now() + delayMs;
          throw error;
        }
      }
      if (stopped) return;
      // The Browse analysis reads the library, so it waits until everything that landed is in it.
      if (arrivalEnded && works.settled()) {
        wasArriving = false;
        reconcile = false;
        handlers.onArriving(false);
      }
    } catch (error) {
      console.warn("Could not read the library after synced changes:", error);
    } finally {
      running = false;
      if (!stopped) {
        if (wakePending) {
          wakePending = false;
          scheduleNext(0);
        } else {
          scheduleNext();
        }
      }
    }
  };

  if (handlers.subscribeWake) {
    const wake = () => {
      if (stopped) return;
      wokenAt = Date.now();
      if (running) {
        wakePending = true;
        return;
      }
      scheduleNext(0);
    };
    void Promise.resolve(handlers.subscribeWake(wake))
      .then((unlisten) => {
        if (stopped) {
          unlisten();
        } else {
          wakeUnlisten = unlisten;
        }
      })
      .catch((error) => console.warn("Synced change wake subscription failed:", error));
  }

  void tick();
  return () => {
    stopped = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    wakeUnlisten?.();
    wakeUnlisten = null;
  };
}
