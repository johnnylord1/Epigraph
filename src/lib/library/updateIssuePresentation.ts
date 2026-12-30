import { translate } from "../i18n/runtime";
import { classifySourceAccessError, isConfirmedAntibotChallengeMessage, sourceAccessErrorMessage } from "../sourceAccess";

type Translate = typeof translate;

/** How many works a list of failures is about: one failure can stand for every work of a source. */
export function affectedWorkCount(issues: readonly { title: string; affectedCount?: number }[]): number {
  return issues.reduce((sum, issue) => sum + Math.max(1, Math.floor(Number(issue.affectedCount) || 1)), 0);
}

/** Why a work did not update, in the app's language. What the server or the source wrote is for the log. */
export function libraryUpdateFailureText(error: unknown, t: Translate = translate): string {
  const message = sourceAccessErrorMessage(error);
  if (/no chapters/i.test(message)) return t("libraryUpdate.failNoChapters");
  if (/\bCEF\b/i.test(message)) return t("libraryUpdate.failNeedsBrowser");
  if (/\b404\b/.test(message)) return t("libraryUpdate.failNotFound");
  if (isConfirmedAntibotChallengeMessage(message)) return t("libraryUpdate.failBlocked");
  const { errorType } = classifySourceAccessError(error);
  if (errorType === "timeout") return t("libraryUpdate.failTimeout");
  if (errorType === "rate-limit") return t("libraryUpdate.failRateLimit");
  if (errorType === "network") return t("libraryUpdate.failNetwork");
  if (errorType === "missing-source") return t("libraryUpdate.sourceNotInstalled");
  return t("libraryUpdate.failSource");
}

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
