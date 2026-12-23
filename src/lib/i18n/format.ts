import { dateFormatter, listFormatter, relativeTimeFormatter } from "./intlCache";
import { appliedAppLanguage, translate } from "./runtime";

/** The locale applied by `applyAppLanguage`, so dates follow the selected app language. */
export function currentAppLocale(): string {
  const applied = appliedAppLanguage();
  if (typeof document !== "undefined" && document.documentElement.lang) return document.documentElement.lang;
  if (applied) return applied;
  if (typeof navigator !== "undefined" && navigator.language) return navigator.language;
  return "en";
}

export function formatAppDate(value: number | Date, options: Intl.DateTimeFormatOptions): string {
  return dateFormatter(currentAppLocale(), options).format(value);
}

/** "action and sci fi" with the conjunction of the app language. */
export function formatAppList(items: readonly string[]): string {
  return listFormatter(currentAppLocale(), { style: "long", type: "conjunction" }).format(items);
}

/** "just now", "5 minutes ago", "yesterday"… in the app language; older dates fall back to a short date. */
export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return translate("time.justNow");
  const relative = relativeTimeFormatter(currentAppLocale(), { numeric: "auto", style: "short" });
  if (minutes < 60) return relative.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 7) return relative.format(-days, "day");
  return formatAppDate(timestamp, { month: "short", day: "numeric" });
}

/** The same, for the middle of a sentence ("checked just now"): "Just now" loses its capital. */
export function formatRelativeTimeInline(timestamp: number, now = Date.now()): string {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return translate("time.justNow").toLocaleLowerCase(currentAppLocale());
  return formatRelativeTime(timestamp, now);
}

/** "Today", "Yesterday" or a long weekday date in the app language. */
export function formatDayLabel(timestamp: number, now = new Date()): string {
  const day = new Date(timestamp);
  if (day.toDateString() === now.toDateString()) return translate("time.today");
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day.toDateString() === yesterday.toDateString()) return translate("time.yesterday");
  return formatAppDate(day, { weekday: "long", month: "long", day: "numeric" });
}

/** Localized label for a raw work status such as `ONGOING` or `on_hiatus`. */
export function formatWorkStatus(status: string | null | undefined): string {
  const normalized = status?.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return translate("library.status.unknown");
  const statusKey = normalized.toLowerCase().replace(/\s+/g, "_");
  const translatedStatus = {
    ongoing: "library.status.ongoing",
    // Trackers such as AniList say RELEASING and FINISHED.
    releasing: "library.status.ongoing",
    publishing: "library.status.ongoing",
    // Kitsu says current for a work still coming out.
    current: "library.status.ongoing",
    completed: "library.status.completed",
    finished: "library.status.completed",
    cancelled: "library.status.cancelled",
    hiatus: "library.status.hiatus",
    on_hiatus: "library.status.hiatus",
    unknown: "library.status.unknown",
    licensed: "library.status.licensed",
    publishing_finished: "library.status.completed",
    not_yet_released: "library.status.notYetReleased",
  }[statusKey];
  if (translatedStatus) return translate(translatedStatus);
  // A status no language file knows, or one already translated: only the first letter changes.
  return normalized.charAt(0).toUpperCase() + normalized.slice(1).toLowerCase();
}
