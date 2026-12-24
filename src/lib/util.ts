import { clsx, type ClassValue } from "clsx";
import type { Source } from "./types";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

// ── NSFW genre filtering ──────────────────────────────────────────────────────

/**
 * Default substrings used when no user-configured list is available.
 * The Settings > Content tab lets users add/remove entries from this list,
 * which is stored as settings.nsfwFilteredTags.
 */
export const DEFAULT_NSFW_TAGS = [
  "adult",
  "mature",
  "hentai",
  "erotic",       // catches "erotica", "erotic content", "erotic manga"
  "pornograph",   // catches "pornographic", "pornography"
  "18+",
  "smut",
  "lemon",
  "explicit",
  "sexual violence",
];

/**
 * Returns true if the manga carries at least one genre tag matching any of
 * the provided substrings (case-insensitive). Pass settings.nsfwFilteredTags
 * as the tag list; falls back to DEFAULT_NSFW_TAGS if omitted.
 */
export function isNsfwManga(
  manga: { genre?: string[] | null },
  tags: string[] = DEFAULT_NSFW_TAGS,
): boolean {
  return (manga.genre ?? []).some((g) => {
    const normalized = g.toLowerCase().trim();
    return tags.some((sub) => normalized.includes(sub));
  });
}

/**
 * Single authoritative NSFW gate used by all views.
 *
 * Returns true when the manga should be HIDDEN. Checks in order:
 *   1. showNsfw disabled globally → skip everything, hide by source flag or genre match.
 *   2. Source is in blockedSourceIds → always hide regardless of showNsfw.
 *   3. Source is in allowedSourceIds → always show (bypasses isNsfw flag only, genre tags still apply).
 *   4. Source isNsfw flag → hide unless source is allowed.
 *   5. Genre tag match → hide.
 *
 * For a list use `items.filter(visibleManga(settings))`, which reads the settings once.
 */
export function shouldHideNsfw(
  manga: {
    genre?: string[] | null;
    source?: { id?: string; isNsfw?: boolean } | null;
  },
  settings: {
    showNsfw:            boolean;
    filterBlockedTags?:  boolean;
    adultContentTags?:   string[];
    nsfwFilteredTags?:   string[];
    nsfwAllowedSourceIds: string[];
    nsfwBlockedSourceIds: string[];
  },
): boolean {
  return createNsfwFilter(settings)(manga);
}

/**
 * The same gate for a whole list. The settings are read once (they may be reactive proxies, which
 * are slow to read per manga) and each genre is matched against the tags only the first time.
 *
 * Usage:  const hidden = createNsfwFilter(settings); if (hidden(manga)) …
 */
export function createNsfwFilter(
  settings: Parameters<typeof shouldHideNsfw>[1],
): (manga: Parameters<typeof shouldHideNsfw>[0]) => boolean {
  const showNsfw = settings.showNsfw;
  const blockedSourceIds = new Set(settings.nsfwBlockedSourceIds);
  const allowedSourceIds = new Set(settings.nsfwAllowedSourceIds);
  const matchesBlockedTag = settings.filterBlockedTags !== false
    ? createGenreMatcher(settings.nsfwFilteredTags ?? [])
    : null;
  const matchesAdultTag = createGenreMatcher(settings.adultContentTags ?? DEFAULT_NSFW_TAGS);

  return (manga) => {
    const srcId = manga.source?.id;

    // Explicit source block always wins, even when showNsfw is on.
    if (srcId && blockedSourceIds.has(srcId)) return true;

    // User blocked tags are a personal blacklist and stay independent from NSFW visibility.
    if (matchesBlockedTag?.(manga.genre)) return true;

    // If NSFW is globally allowed, only explicit blocks and user blocked tags apply.
    if (showNsfw) return false;

    // Source is explicitly allowed — skip the isNsfw flag check, but still filter genres
    const sourceAllowed = !!(srcId && allowedSourceIds.has(srcId));

    if (!sourceAllowed && manga.source?.isNsfw) return true;

    return matchesAdultTag(manga.genre);
  };
}

/** The opposite of `createNsfwFilter`, ready for `items.filter(visibleManga(settings))`. */
export function visibleManga(
  settings: Parameters<typeof shouldHideNsfw>[1],
): (manga: Parameters<typeof shouldHideNsfw>[0]) => boolean {
  const hidden = createNsfwFilter(settings);
  return (manga) => !hidden(manga);
}

function createGenreMatcher(tags: readonly string[]): (genres: string[] | null | undefined) => boolean {
  const plainTags = [...tags];
  const verdicts = new Map<string, boolean>();
  return (genres) => {
    if (!genres || plainTags.length === 0) return false;
    for (const genre of genres) {
      let verdict = verdicts.get(genre);
      if (verdict === undefined) {
        const normalized = genre.toLowerCase().trim();
        verdict = plainTags.some((tag) => normalized.includes(tag));
        verdicts.set(genre, verdict);
      }
      if (verdict) return true;
    }
    return false;
  };
}

/**
 * Gate for Source objects — parallel to shouldHideNsfw for manga.
 *
 * Priority:
 *   1. Blocked list → always hidden, even when showNsfw is on.
 *   2. Allowed list → always shown, even if isNsfw is true.
 *   3. Fallback     → hide when showNsfw is off and source.isNsfw is true.
 *
 * Usage:  sources.filter(s => !shouldHideSource(s, settings))
 */
export function shouldHideSource(
  source: { id: string; isNsfw: boolean },
  settings: {
    showNsfw:             boolean;
    nsfwAllowedSourceIds: string[];
    nsfwBlockedSourceIds: string[];
  },
): boolean {
  if (settings.nsfwBlockedSourceIds.includes(source.id)) return true;
  if (settings.nsfwAllowedSourceIds.includes(source.id)) return false;
  return !settings.showNsfw && source.isNsfw;
}

// ── Source deduplication ──────────────────────────────────────────────────────

/** A profile with no language preference keeps its full installed catalog. */
export function filterBrowseLanguages(sources: Source[], languages?: readonly string[]): Source[] {
  if (!languages) return sources;
  const enabled = new Set(languages.map(code => code.toLowerCase()));
  return sources.filter(source => enabled.has(source.lang.toLowerCase()));
}

export function dedupeSources(sources: Source[], preferredLang: string): Source[] {
  const byName = new Map<string, Source[]>();
  for (const src of sources) {
    if (src.id === "0") continue;
    if (!byName.has(src.name)) byName.set(src.name, []);
    byName.get(src.name)!.push(src);
  }
  const preferredLower = preferredLang.trim().toLowerCase();
  const preferredBase = baseLanguage(preferredLang);
  const picked: Source[] = [];
  for (const group of byName.values()) {
    const preferred = (preferredLower !== "" ? group.find((s) => s.lang.toLowerCase() === preferredLower) : undefined)
      ?? group.find((s) => preferredBase !== "" && baseLanguage(s.lang) === preferredBase);
    picked.push(preferred ?? group.sort((a, b) => a.lang.localeCompare(b.lang))[0]);
  }
  return picked;
}

function baseLanguage(lang: string | null | undefined): string {
  return (lang ?? "").trim().toLowerCase().split(/[-_]/)[0];
}

/**
 * Picks the source language code that best matches `preferredLang`: exact match ignoring case
 * ("pt-br" for "pt-BR") before falling back to the base language ("pt").
 */
export function matchPreferredLanguage(available: Iterable<string>, preferredLang: string | null | undefined): string | null {
  const target = (preferredLang ?? "").trim().toLowerCase();
  if (!target) return null;
  const targetBase = baseLanguage(target);
  let baseMatch: string | null = null;
  for (const code of available) {
    const lower = code.toLowerCase();
    if (lower === target) return code;
    if (!baseMatch && targetBase && baseLanguage(lower) === targetBase) baseMatch = code;
  }
  return baseMatch;
}

/**
 * The source language Home and Browse lead with. "en" is also the setting's default, so with the
 * default left in place the app language decides instead.
 */
export function preferredSourceLanguage(setting: string | null | undefined, appLanguage: string | null | undefined): string {
  const chosen = setting?.trim();
  if (chosen && chosen !== "en") return chosen;
  return appLanguage?.trim() || chosen || "en";
}

// ── Manga deduplication ───────────────────────────────────────────────────────

/**
 * Normalizes a title for fuzzy matching.
 * Strips punctuation, articles, and common source-specific suffixes so that
 * "The Greatest Estate Developer" and "Yeokdaegeum Yeongji Seolgyesa" won't
 * match on title alone — but their identical descriptions will catch them.
 */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\(official\)|\(web comic\)|\(webtoon\)|\(manhwa\)|\(manhua\)/gi, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/^(the|a|an)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalizes a string for fingerprinting — strip all non-alpha, collapse spaces.
 */
function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Description fingerprint — first 200 normalized chars.
 * Long enough to reliably identify the same series across sources even when
 * translations differ in punctuation or minor wording.
 * Returns null if too short (< 60 chars) to be a reliable signal.
 */
function descFingerprint(desc: string | null | undefined): string | null {
  if (!desc) return null;
  const n = norm(desc);
  if (n.length < 60) return null;
  return n.slice(0, 200);
}

/**
 * Author fingerprint — normalized concatenation of author + artist.
 * Used as a tie-breaker / additional signal alongside description.
 * Two manga with the same authors AND same description are almost certainly
 * the same series. Returns null if no author info.
 */
function authorFingerprint(author?: string | null, artist?: string | null): string | null {
  const parts = [author, artist].filter(Boolean).map(s => norm(s!));
  if (!parts.length) return null;
  return parts.sort().join("|");
}

/**
 * Deduplicates manga by:
 *   1. Normalized title
 *   2. Description fingerprint (first 200 chars)
 *   3. Author + description together
 *   4. User-defined links (mangaLinks from store) — explicit "same series" overrides
 *
 * Pass `links` as `settings.mangaLinks` to honour user-registered pairs.
 * When two entries match, the PREFERRED one is kept:
 *   - Library membership wins
 *   - Otherwise higher downloadCount wins
 *   - Otherwise first occurrence wins
 */
export function dedupeMangaByTitle<T extends {
  id: number;
  title: string;
  description?: string | null;
  author?: string | null;
  artist?: string | null;
  inLibrary?: boolean;
  downloadCount?: number;
}>(items: T[], links: Record<number, number[]> = {}): T[] {
  const byTitle      = new Map<string, number>();
  const byDesc       = new Map<string, number>();
  const byAuthorDesc = new Map<string, number>();
  // id → index in out[]
  const byId         = new Map<number, number>();
  const out: T[] = [];

  for (const m of items) {
    const tk = normalizeTitle(m.title);
    const dk = descFingerprint(m.description);
    const ak = (dk && m.author) ? `${authorFingerprint(m.author, m.artist)}||${dk}` : null;

    // Check user-defined links first (explicit override)
    const linkedIds = links[m.id] ?? [];
    const linkedIdx = linkedIds.map(lid => byId.get(lid)).find(i => i !== undefined);

    const existingIdx =
      linkedIdx ??
      byTitle.get(tk) ??
      (dk ? byDesc.get(dk)       : undefined) ??
      (ak ? byAuthorDesc.get(ak) : undefined);

    if (existingIdx !== undefined) {
      const existing = out[existingIdx];
      const mBetter =
        (m.inLibrary && !existing.inLibrary) ||
        (!existing.inLibrary && (m.downloadCount ?? 0) > (existing.downloadCount ?? 0));

      if (mBetter) {
        out[existingIdx] = m;
        byTitle.set(tk, existingIdx);
        byId.set(m.id, existingIdx);
        if (dk) byDesc.set(dk, existingIdx);
        if (ak) byAuthorDesc.set(ak, existingIdx);
      }
      continue;
    }

    const idx = out.length;
    out.push(m);
    byTitle.set(tk, idx);
    byId.set(m.id, idx);
    if (dk) byDesc.set(dk, idx);
    if (ak) byAuthorDesc.set(ak, idx);
  }

  return out;
}

/**
 * Deduplicates manga by id only (lossless).
 */
export function dedupeMangaById<T extends { id: number }>(items: T[]): T[] {
  const seen = new Set<number>();
  const out: T[] = [];
  for (const m of items) {
    if (!seen.has(m.id)) { seen.add(m.id); out.push(m); }
  }
  return out;
}
