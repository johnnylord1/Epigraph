const LANGUAGE_IN_SOURCE_NAME =
  /\(en\)|english|\(pt|portugue|union|mangaschan|\(ja\)|japanese|\(ko\)|korean|\(es\)|spanish|\(zh\)|chinese/i;

/**
 * Whether a card has a language to show beside its source. The label is the source's language; without
 * one, the source's name may still say it ("Asura Scans (EN)", "Union Mangas").
 */
export function hasLanguageFlag(label: string | null | undefined, sourceName?: string | null): boolean {
  const language = (label ?? "").trim();
  if (language) return !/^[-_]/.test(language);
  return LANGUAGE_IN_SOURCE_NAME.test(sourceName ?? "");
}
