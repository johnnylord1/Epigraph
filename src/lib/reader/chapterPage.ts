import { invoke, openExternal } from "../bridge";
import { translate } from "../i18n/runtime";
import { addToast } from "../../store/state.svelte";

/** Opens a chapter's page on its site, in the app's web view window (one at a time, titled `title`) or in the
 * system browser. A failure is reported to the reader and gives false. */
export async function openChapterPage(url: string, where: "webview" | "browser", title: string): Promise<boolean> {
  try {
    if (where === "browser") await openExternal(url);
    else await invoke("open_reader_webview", { url, title });
    return true;
  } catch (error) {
    console.error("Could not open the chapter's page:", error);
    addToast({ kind: "error", title: translate("reader_openPageFailed") });
    return false;
  }
}
