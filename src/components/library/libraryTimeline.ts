export type LibraryTimelineBand = {
  label: "Today" | "Yesterday" | "This week" | "Earlier";
  startIndex: number;
  endIndex: number;
};

export type LibraryTimelineItem = {
  id: string;
  at: number;
};

function normalizedTime(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function calendarDayNumber(value: number): number {
  const date = new Date(value);
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

function timelineLabel(value: number, today: number): LibraryTimelineBand["label"] {
  if (!value) return "Earlier";
  const daysAgo = calendarDayNumber(today) - calendarDayNumber(value);
  if (daysAgo <= 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo < 7) return "This week";
  return "Earlier";
}

export function groupLibraryTimeline<T extends LibraryTimelineItem>(
  items: readonly T[],
  now = Date.now(),
): { items: T[]; groups: LibraryTimelineBand[] } {
  const ordered = items
    .map((item, sourceIndex) => ({ item, sourceIndex, at: normalizedTime(item.at) }))
    .sort((left, right) => right.at - left.at || left.sourceIndex - right.sourceIndex)
    .map(({ item }) => item);
  const today = normalizedTime(now) || Date.now();
  const groups: LibraryTimelineBand[] = [];

  for (let index = 0; index < ordered.length; index += 1) {
    const label = timelineLabel(normalizedTime(ordered[index].at), today);
    const previous = groups[groups.length - 1];
    if (previous?.label === label) {
      previous.endIndex = index;
    } else {
      groups.push({ label, startIndex: index, endIndex: index });
    }
  }

  return { items: ordered, groups };
}
