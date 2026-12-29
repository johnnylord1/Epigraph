import { clearProgressToast, showProgressToast } from "../../store/state.svelte";
import { translate } from "../i18n/runtime";
import { classifySourceAccessError, sourceAccessErrorMessage } from "../sourceAccess";

const OPENING_NOTICE_ID = "opening-online-work";
/** A source that answers sooner opens the page without a notice in between. */
const OPENING_NOTICE_DELAY_MS = 300;

/** An online book opens only when its source answers, which can take many seconds: the title bar says so meanwhile. */
export async function whileOpening<T>(title: string, open: () => Promise<T>): Promise<T> {
  const timer = setTimeout(() => showProgressToast(OPENING_NOTICE_ID, { title: translate("ui_opening"), body: title }), OPENING_NOTICE_DELAY_MS);
  try {
    return await open();
  } finally {
    clearTimeout(timer);
    clearProgressToast(OPENING_NOTICE_ID);
  }
}

/** Why a source's work did not open: a silent source by its name, any other failure in its own words. */
export function openingFailureText(error: unknown, sourceName: string): string {
  const { errorType } = classifySourceAccessError(error);
  return errorType === "timeout" || errorType === "network"
    ? translate("browse_discover_failedOne", { source: sourceName })
    : sourceAccessErrorMessage(error);
}
