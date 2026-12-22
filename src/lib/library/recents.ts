import { currentAppLocale, formatAppDate } from "../i18n/format";
import { relativeTimeFormatter } from "../i18n/intlCache";
import { translate } from "../i18n/runtime";
import { extractedChapterNumber } from "../migration/chapterMapping";

/**
 * The library's recents (sidebar Updates and History). A recent does not open another page: it keeps the
 * wall, filters it to the works it is about and puts them in time order under day rails. Updates holds the
 * works with new chapters, newest first; History holds the works with reading progress, last read first.
 */
export type LibraryRecentId = "updates" | "history";
export type LibraryTimelineDay = "today" | "yesterday" | "week" | "earlier";

/** A work that belongs in a recent, before ordering. */
export interface LibraryRecentCandidate {
  cardId: string;
  at: number;
  /** Updates: chapters found since the user last cleared the activity. */
  newCount?: number;
  /** History: where the reader stopped ("Chapter 89", a section label). */
  place?: string;
}

/** One card of the timeline wall, with the caption's second line for its recent. */
export interface LibraryTimelineEntry {
  cardId: string;
  at: number;
  day: LibraryTimelineDay;
  /** Accent words before the line ("3 new"); empty in History. */
  lead: string;
  /** Second-tone part of the line: when (Updates) or the chapter (History). */
  detail: string;
  /** Quiet part after the separator: when, in History. */
  note: string;
}

export interface LibraryTimeline {
  recent: LibraryRecentId;
  entries: LibraryTimelineEntry[];
}

const DAY_MS = 86_400_000;

function calendarDayNumber(value: number): number {
  const date = new Date(value);
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

function validTime(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function libraryTimelineDay(at: number, now = Date.now()): LibraryTimelineDay {
  if (!validTime(at)) return "earlier";
  const daysAgo = calendarDayNumber(now) - calendarDayNumber(at);
  if (daysAgo <= 0) return "today";
  if (daysAgo === 1) return "yesterday";
  if (daysAgo < 7) return "week";
  return "earlier";
}

export function libraryTimelineDayLabel(day: LibraryTimelineDay): string {
  if (day === "today") return translate("time.today");
  if (day === "yesterday") return translate("time.yesterday");
  if (day === "week") return translate("time.thisWeek");
  return translate("time.earlier");
}

function capitalized(text: string, locale: string): string {
  return text ? text.charAt(0).toLocaleUpperCase(locale) + text.slice(1) : text;
}

/** "20m ago", "2h ago", "Yesterday", "3 days ago", "Last week", then a short date. */
export function formatLibraryRecentWhen(at: number, now = Date.now()): string {
  const time = validTime(at);
  if (!time) return "";
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return translate("time.justNow");
  const locale = currentAppLocale();
  if (minutes < 60) {
    return capitalized(relativeTimeFormatter(locale, { style: "narrow" }).format(-minutes, "minute"), locale);
  }
  const hours = Math.floor(minutes / 60);
  const daysAgo = calendarDayNumber(now) - calendarDayNumber(time);
  if (hours < 24 && daysAgo <= 0) {
    return capitalized(relativeTimeFormatter(locale, { style: "narrow" }).format(-hours, "hour"), locale);
  }
  const relative = relativeTimeFormatter(locale, { numeric: "auto", style: "long" });
  if (daysAgo < 7) return capitalized(relative.format(-Math.max(1, daysAgo), "day"), locale);
  const weeksAgo = Math.floor(daysAgo / 7);
  if (weeksAgo < 5) return capitalized(relative.format(-weeksAgo, "week"), locale);
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear();
  return formatAppDate(time, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

/** "Chapter 89" for a numbered chapter name, otherwise the name itself. */
export function libraryRecentPlace(chapterName: string | null | undefined): string {
  const name = String(chapterName ?? "").trim();
  if (!name) return "";
  const number = extractedChapterNumber(name);
  return number ? translate("detail.chapterNumber", { value: number }) : name;
}

/** Sums update notices per work; `at` is the newest notice. Notices without a work are skipped. */
export function groupRecentUpdates<T extends { chapterDelta: number; createdAt: number }>(
  notices: readonly T[],
  keyOf: (notice: T) => string | null | undefined,
): Map<string, { at: number; newCount: number }> {
  const byKey = new Map<string, { at: number; newCount: number }>();
  for (const notice of notices) {
    const key = keyOf(notice);
    if (!key) continue;
    const delta = Math.max(0, Math.floor(Number(notice.chapterDelta) || 0));
    const at = validTime(notice.createdAt);
    const current = byKey.get(key);
    if (current) {
      current.newCount += delta;
      current.at = Math.max(current.at, at);
    } else {
      byKey.set(key, { at, newCount: delta });
    }
  }
  return byKey;
}

/** Orders the candidates (latest first, ties keep their order) and writes each card's caption line. */
export function buildLibraryTimeline(
  recent: LibraryRecentId,
  candidates: readonly LibraryRecentCandidate[],
  now = Date.now(),
): LibraryTimeline {
  const seen = new Set<string>();
  const entries = candidates
    .map((candidate, index) => ({ candidate, index, at: validTime(candidate.at) }))
    .filter(({ candidate }) => {
      if (seen.has(candidate.cardId)) return false;
      seen.add(candidate.cardId);
      return recent === "updates" ? (candidate.newCount ?? 0) > 0 : true;
    })
    .sort((left, right) => right.at - left.at || left.index - right.index)
    .map(({ candidate, at }): LibraryTimelineEntry => {
      const when = formatLibraryRecentWhen(at, now);
      if (recent === "updates") {
        const count = candidate.newCount ?? 0;
        return {
          cardId: candidate.cardId,
          at,
          day: libraryTimelineDay(at, now),
          lead: count === 1 ? translate("shell.recentNewOne") : translate("activity.newCount", { count }),
          detail: when,
          note: "",
        };
      }
      return {
        cardId: candidate.cardId,
        at,
        day: libraryTimelineDay(at, now),
        lead: "",
        detail: candidate.place?.trim() || when,
        note: candidate.place?.trim() ? when : "",
      };
    });
  return { recent, entries };
}

/** The day rail's label for each card id, in the given order. */
export function libraryTimelineDayLabels(cardIds: readonly string[], timeline: LibraryTimeline): string[] {
  const dayByCardId = new Map(timeline.entries.map((entry) => [entry.cardId, entry.day]));
  return cardIds.map((cardId) => libraryTimelineDayLabel(dayByCardId.get(cardId) ?? "earlier"));
}

/** What an empty recent says. */
export function libraryRecentEmptyCopy(
  recent: LibraryRecentId,
  checks: { autoLibraryUpdatesEnabled?: boolean; libraryUpdateIntervalHours?: number },
): { title: string; body: string } {
  if (recent === "history") {
    return { title: translate("ui.noReadingHistoryYet"), body: translate("library.recent.historyEmpty") };
  }
  const hours = Math.max(1, Math.round(Number(checks.libraryUpdateIntervalHours ?? 12) || 12));
  return {
    title: translate("library.recent.updatesEmpty"),
    body: checks.autoLibraryUpdatesEnabled
      ? translate("library.recent.updatesEmptyEvery", { count: hours })
      : translate("library.recent.updatesEmptyManual"),
  };
}

/** How the open recent is ordered, beside its name in the library header. */
export function libraryRecentOrderLabel(recent: LibraryRecentId): string {
  return translate(recent === "updates" ? "library.recent.newestFirst" : "library.recent.lastReadFirst");
}
