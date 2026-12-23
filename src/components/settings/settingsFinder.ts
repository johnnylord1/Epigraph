/** One thing the Settings finder can open: a setting's row, or a whole page when `label` is the page's name. */
export type FinderEntry = {
  id: string;
  /** Settings page it lives in ("library"). */
  section: string;
  /** Name of the page, shown beside the setting. Empty for a page itself. */
  page: string;
  label: string;
  hint?: string;
  /** Other words people use for it, in the app's language. */
  words?: readonly string[];
  /** Tab or sub-page inside the section that holds the row. */
  place?: string;
};

export type FinderResult = FinderEntry & { parts: readonly { text: string; match: boolean }[] };

export const FINDER_ROW_LABELS = ".settings-mini-row__label, .set__label, .tracker-label, .settings-card__title, .grp > h3";
const FINDER_ROW_HINTS = ".settings-mini-row__hint, .set__hint";
const LIMIT = 24;

const foldChar = (char: string) => char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Lower case without accents, so "seguranca" finds "Segurança". */
export function foldFinderText(value: string): string {
  return [...value].map(foldChar).join("").replace(/\s+/g, " ").trim();
}

/** The settings drawn in `root`, read from its own labels, so the finder never lists what the page doesn't have. */
export function readFinderRows(root: ParentNode, section: string, page: string, place?: string): FinderEntry[] {
  const seen = new Set<string>();
  const entries: FinderEntry[] = [];
  for (const element of root.querySelectorAll<HTMLElement>(FINDER_ROW_LABELS)) {
    const label = finderLabel(element);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const isGroup = element.matches(".settings-card__title, h3");
    const hint = isGroup ? "" : element.parentElement?.querySelector(FINDER_ROW_HINTS)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    entries.push({ id: `${section}/${place ?? ""}/${label}`, section, page, label, hint, place });
  }
  return entries;
}

export function finderLabel(element: Element): string {
  // A group's title carries its count or state beside the name.
  return [...element.childNodes]
    .filter((node) => !(node.nodeType === 1 && (node as Element).matches(".settings-card__meta")))
    .map((node) => node.textContent ?? "")
    .join("").replace(/\s+/g, " ").trim();
}

export function findSettings(entries: readonly FinderEntry[], query: string): FinderResult[] {
  const needle = foldFinderText(query);
  if (!needle) return [];
  const words = needle.split(" ");
  return entries
    .map((entry, order) => ({ entry, order, score: scoreEntry(entry, needle, words) }))
    .filter((result) => result.score > 0)
    .sort((left, right) => right.score - left.score || left.order - right.order)
    .slice(0, LIMIT)
    .map(({ entry }) => ({ ...entry, parts: markMatch(entry.label, needle) }));
}

function scoreEntry(entry: FinderEntry, needle: string, words: readonly string[]): number {
  const label = foldFinderText(entry.label);
  const isPage = !entry.page;
  if (label.startsWith(needle)) return isPage ? 100 : 90;
  if (label.includes(` ${needle}`)) return 80;
  if (entry.words?.some((word) => foldFinderText(word).startsWith(needle))) return 70;
  if (needle.length > 2 && label.includes(needle)) return 60;
  if (needle.length < 3) return 0;
  const all = foldFinderText([entry.label, entry.page, entry.hint ?? "", ...(entry.words ?? [])].join(" "));
  // "tamanho capa" finds "Tamanho das capas": every word has to start one somewhere.
  if (words.every((word) => ` ${all}`.includes(` ${word}`))) return words.every((word) => ` ${label}`.includes(` ${word}`)) ? 50 : 30;
  return 0;
}

/** Splits a label around the query, comparing without accents but keeping the label's own letters. */
function markMatch(label: string, needle: string): FinderResult["parts"] {
  const chars = [...label];
  let folded = "";
  const starts = chars.map((char) => {
    const at = folded.length;
    folded += foldChar(char);
    return at;
  });
  const at = folded.startsWith(needle) ? 0 : folded.includes(` ${needle}`) ? folded.indexOf(` ${needle}`) + 1 : folded.indexOf(needle);
  if (at < 0) return [{ text: label, match: false }];
  const inside = (index: number) => starts[index] >= at && starts[index] < at + needle.length;
  const from = chars.findIndex((_, index) => inside(index));
  const to = chars.findLastIndex((_, index) => inside(index)) + 1;
  return [
    { text: chars.slice(0, from).join(""), match: false },
    { text: chars.slice(from, to).join(""), match: true },
    { text: chars.slice(to).join(""), match: false },
  ].filter((part) => part.text);
}
