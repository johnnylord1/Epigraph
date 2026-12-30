import { translate } from "../i18n/runtime";

type Translate = typeof translate;

/** Failures saved by an earlier version carry the source's number where its extension is not installed. */
export function libraryUpdateIssueSourceName(
  issue: { sourceId: string; sourceName: string },
  t: Translate = translate,
): string {
  return issue.sourceName && issue.sourceName !== issue.sourceId ? issue.sourceName : t("libraryUpdate.sourceNotInstalled");
}

export function presentLibraryUpdateIssueMessage(
  issue: { message: string; sourceUnavailableCount?: number },
  t: Translate = translate,
): string {
  const count = issue.sourceUnavailableCount;
  if (count === 1) return t("libraryUpdate.sourceUnavailableOne", { message: issue.message });
  if (count && count > 1) return t("libraryUpdate.sourceUnavailableMany", { count, message: issue.message });
  return issue.message;
}
