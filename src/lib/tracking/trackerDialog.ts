/** What the Tracking dialog shows for each service, whichever kind of work it is about. */

export interface TrackerOption {
  value: string;
  label: string;
}

export interface TrackerLink {
  title: string;
  url: string | null;
  status: string;
  statusLabel: string;
  statusOptions: TrackerOption[];
  /** Chapters read on the tracker, or null when the service keeps no chapter count. */
  read: number | null;
  /** 0 when the tracker does not know how many chapters there are. */
  total: number;
  score: string;
  scoreOptions: string[];
  isPrivate: boolean;
  canBePrivate: boolean;
  canSync: boolean;
}

export interface TrackerService {
  id: string;
  name: string;
  logoUrl: string | null;
  link: TrackerLink | null;
  busy: "saving" | "syncing" | null;
  justSynced: boolean;
  error: string | null;
  /** The library analysis already knows which work this is on the service. */
  likely: boolean;
}

export interface TrackerMatch {
  id: string;
  title: string;
  meta: string;
  coverUrl: string | null;
  likely: boolean;
  linked: boolean;
}

/** Trackers spell "no score" in their own way: "", "-", "0", "0.0" or "0 ★". */
export function isNoScore(score: string | null | undefined): boolean {
  const text = (score ?? "").replace(/★/g, "").trim();
  return !text || /^[-–—]$/.test(text) || Number(text) === 0;
}

/** The score without the star some trackers add, since the dialog draws its own. */
export function scoreText(score: string): string {
  return score.replace(/★/g, "").trim();
}

const STATUS_KEYS: Record<string, string> = {
  reading: "tracking.status.reading",
  currently_reading: "tracking.status.reading",
  reading_list: "tracking.status.reading",
  completed: "tracking.status.completed",
  complete_list: "tracking.status.completed",
  on_hold: "tracking.status.onHold",
  on_hold_list: "tracking.status.onHold",
  paused: "tracking.status.paused",
  dropped: "tracking.status.dropped",
  unfinished_list: "tracking.status.dropped",
  plan_to_read: "tracking.status.planToRead",
  planning: "tracking.status.planToRead",
  wish_list: "tracking.status.planToRead",
  rereading: "tracking.status.rereading",
  re_reading: "tracking.status.rereading",
  repeating: "tracking.status.rereading",
};

/** The trackers name their statuses in English: the common ones come out in the app's language. */
export function trackerStatusLabel(name: string, translate: (key: string) => string): string {
  const key = STATUS_KEYS[name.trim().toLowerCase().replace(/[\s_-]+/g, "_")];
  return key ? translate(key) : name;
}

const FORMAT_KEYS: Record<string, string> = {
  manga: "taste.formatManga",
  manhwa: "taste.formatManhwa",
  manhua: "taste.formatManhua",
  novel: "ui.novel",
  light_novel: "ui.novel",
};

export function trackerFormatLabel(format: string | null | undefined, translate: (key: string) => string): string | null {
  const text = format?.trim();
  if (!text) return null;
  const key = FORMAT_KEYS[text.toLowerCase().replace(/[\s_-]+/g, "_")];
  if (key) return translate(key);
  const words = text.replace(/_/g, " ").toLowerCase();
  return words[0].toUpperCase() + words.slice(1);
}

/** The year out of whatever date form a tracker sends. */
export function trackerYear(date: string | null | undefined): string | null {
  return date?.match(/\b(?:19|20)\d{2}\b/)?.[0] ?? null;
}
