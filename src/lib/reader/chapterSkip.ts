/** What chapter skipping needs to know about a chapter, whatever reader it belongs to. */
export interface SkipChapterView {
  number: number | null | undefined;
  read: boolean;
  group?: string | null;
}

export interface ChapterSkipOptions {
  skipRead: boolean;
  skipDuplicates: boolean;
}

export const NO_CHAPTER_SKIPS: ChapterSkipOptions = { skipRead: false, skipDuplicates: false };

function validNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function groupOf(view: SkipChapterView): string {
  return typeof view.group === "string" ? view.group.trim() : "";
}

/**
 * The chapter one step before or after `fromIndex`, the way the phone picks it: read chapters
 * can be passed over, and so can other groups' copies of the chapter being read. When a chapter
 * came out from several groups, the copy from the group being read wins, then the list's first.
 */
export function adjacentReaderChapterIndex<T>(
  list: readonly T[],
  fromIndex: number,
  step: 1 | -1,
  options: ChapterSkipOptions,
  view: (chapter: T) => SkipChapterView,
): number {
  if (fromIndex < 0 || fromIndex >= list.length) return -1;
  const current = view(list[fromIndex]);
  const currentNumber = validNumber(current.number);
  const usable = (index: number) => !options.skipRead || !view(list[index]).read;

  let index = fromIndex + step;
  for (; index >= 0 && index < list.length; index += step) {
    const candidate = view(list[index]);
    if (options.skipDuplicates && currentNumber !== null && validNumber(candidate.number) === currentNumber) continue;
    if (!usable(index)) continue;
    break;
  }
  if (index < 0 || index >= list.length) return -1;

  const landedNumber = validNumber(view(list[index]).number);
  if (!options.skipDuplicates || landedNumber === null) return index;
  let start = index;
  let end = index;
  while (start - 1 >= 0 && validNumber(view(list[start - 1]).number) === landedNumber) start -= 1;
  while (end + 1 < list.length && validNumber(view(list[end + 1]).number) === landedNumber) end += 1;
  const group = groupOf(current);
  let first = -1;
  for (let at = start; at <= end; at += 1) {
    if (!usable(at)) continue;
    if (group && groupOf(view(list[at])) === group) return at;
    if (first < 0) first = at;
  }
  return first < 0 ? index : first;
}

export function adjacentReaderChapter<T>(
  list: readonly T[],
  fromIndex: number,
  step: 1 | -1,
  options: ChapterSkipOptions,
  view: (chapter: T) => SkipChapterView,
): T | null {
  const index = adjacentReaderChapterIndex(list, fromIndex, step, options, view);
  return index < 0 ? null : list[index];
}
