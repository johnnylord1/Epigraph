export interface LinkCandidate<Id extends string | number = string | number> {
  id: Id;
  title: string;
  author: string | null;
  coverUrl: string | null;
  source: string | null;
  chapterCount: number | null;
}

/** How likely a candidate is the same work: 3 same title and author, 2 same title, 1 one title holds the other. */
export type LinkLikeness = 0 | 1 | 2 | 3;

const LIMIT = 40;

function normalize(value: string | null | undefined) {
  return (value ?? "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function linkLikeness(work: { title: string; author: string | null }, candidate: { title: string; author: string | null }): LinkLikeness {
  const title = normalize(work.title);
  const other = normalize(candidate.title);
  if (!title || !other) return 0;
  if (title === other) {
    const author = normalize(work.author);
    return author && author === normalize(candidate.author) ? 3 : 2;
  }
  return other.includes(title) || title.includes(other) ? 1 : 0;
}

/**
 * The picker's rows: already linked works, then the likely copies, then the rest. An empty query keeps
 * every work. `linkedFirst` is fixed while the picker is open, so a row stays put when it is linked.
 */
export function rankLinkCandidates<Id extends string | number>(
  work: { title: string; author: string | null },
  candidates: readonly LinkCandidate<Id>[],
  query: string,
  linkedFirst: ReadonlySet<Id>,
): Array<LinkCandidate<Id> & { likeness: LinkLikeness }> {
  const wanted = query.trim().toLocaleLowerCase();
  const ranked = candidates
    .filter((candidate) => !wanted
      || candidate.title.toLocaleLowerCase().includes(wanted)
      || (candidate.author ?? "").toLocaleLowerCase().includes(wanted))
    .map((candidate) => ({ ...candidate, likeness: linkLikeness(work, candidate) }));
  const linked = ranked.filter((candidate) => linkedFirst.has(candidate.id));
  const rest = ranked
    .filter((candidate) => !linkedFirst.has(candidate.id))
    .sort((left, right) => right.likeness - left.likeness || left.title.localeCompare(right.title));
  return [...linked, ...rest.slice(0, LIMIT)];
}
