import { translate } from "../i18n/runtime";

type Translate = typeof translate;

export function presentLibraryUpdateIssueMessage(
  issue: { message: string; sourceUnavailableCount?: number },
  t: Translate = translate,
): string {
  const count = issue.sourceUnavailableCount;
  if (count === 1) return t("libraryUpdate.sourceUnavailableOne", { message: issue.message });
  if (count && count > 1) return t("libraryUpdate.sourceUnavailableMany", { count, message: issue.message });
  return issue.message;
}
