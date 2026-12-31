import { translate } from "./runtime";

// A request that never reached its server fails with the WebView's own English wording, not the app language.
const RAW_NETWORK_FAILURES = new Set([
  "failed to fetch",
  "networkerror when attempting to fetch resource.",
  "load failed",
  "network request failed",
]);

const STACK_FRAME = /\s+at\s+(?:[\w$.]+\/)?[\w$.]+\([^)]*\)?/;
const BARE_IDENTIFIER = /^[\w$.]*$/;
const FILE_PATH = /[A-Za-z]:\\|(?:^|\s)\/(?:[\w.-]+\/)+/;

// Epigraph's own errors keep one English wording in code and logs. These are the ones that reach the screen.
const NOVEL_OPERATION = "sources_runtime_novelPluginFailed";
const OWN_ERRORS: readonly [RegExp, string][] = [
  [/^(?:Connect Hardcover in Settings first|(?:A )?Hardcover API (?:token|key) is required)/, "errors_hardcoverConnect"],
  [/^Hardcover rejected the API key/, "errors_hardcoverKey"],
  [/^Hardcover (?:is temporarily rate limited|rejected the request \(HTTP 429\))/, "errors_hardcoverBusy"],
  [/^Hardcover (?:could not (?:update|add) this book|did not return the saved book)/, "hardcover_updateFailed"],
  [/^Hardcover (?:request failed|returned an invalid response|response did not|GraphQL error)/, "errors_hardcoverFailed"],
  [/^Novel source is not installed/, "errors_novelSourceMissing"],
  [/^(?:Repository for this plugin is no longer available|LNReader repository not found)/, "errors_novelRepositoryMissing"],
  [/^(?:Enable the repository before|Only trusted repositories can)/, "errors_novelRepositoryOff"],
  [/^This plugin is already installed from another repository/, "errors_novelOtherRepository"],
  [/^Novel (?:chapter did not return readable content|details did not include a title)/, "errors_novelContentMissing"],
  [/^Source challenge requires FlareSolverr/, "novelSources_errors_blockedFlareDisabled"],
  [/^FlareSolverr (?:request failed|did not return a usable)/, "errors_flareFailed"],
  [/^Novel runtime request \S+ timed out|^The source took too long to answer/, "libraryUpdate_failTimeout"],
  [/^(?:Repo index does not contain|LNReader repository manifest must be)/, "errors_notRepository"],
  [/^Repository refresh failed with HTTP/, "firstRun_sources_refreshError"],
  [/^MyAnimeList (?:trending )?catalog failed/, "browse_trackerCatalogError"],
  [/^Malformed EPUB/, "library_import_failedBody"],
  [/^Unsupported book import path/, "ui_onlyEpubAndPdfFilesCanBeImported"],
  [/^Downloaded chapter could not be read/, "errors_downloadUnreadable"],
  [/^Only saved novels can be migrated/, "errors_migrationSavedOnly"],
  [/^Mass migration cannot map multiple/, "errors_migrationDuplicate"],
  [/^(?:Hardcover has multiple edition identities|The source and target (?:have conflicting Hardcover|are linked to different Hardcover))/, "errors_migrationHardcover"],
  [/^This (?:manga|novel) migration can no longer be undone|^The requested (?:manga|novel) migration journal entry/, "errors_migrationUndo"],
  [/^(?:Hardcover identity|Migration identity|(?:Mass m|M)igration links(?: or folders)?|Manga links|The active profile) changed\b|does not match its migration snapshot/, "errors_migrationChanged"],
  [/^(?:Target manga (?:state|library)|Source manga cleanup|Manga links were|Novel links or|Novel migration state|Novel offline asset|Mass (?:novel )?migration (?:child|manga links|novel|links|Hardcover)|Migration (?:cannot commit|operation|step|children|journal|identity)|(?:Read state|Bookmark state|Page progress) was not persisted|The Hardcover source binding|The previous Hardcover binding|Could not compensate)/, "errors_migrationUnconfirmed"],
  [/^(?:Plugin \S+ (?:could not be loaded|does not expose|returned an invalid)|Plugin (?:resolveUrl|asset fetch|artifact fetch)|LNReader plugin did not|Epigraph does not provide the module|Invalid Proto:|Proto response payload|Novel runtime (?:host|action|smoke|details|chapter))/, NOVEL_OPERATION],
];
// "Plugin x searchNovels failed for "query" page 1: HTTP 503" ends with what the site answered.
const NOVEL_PLUGIN_CALL = /^Plugin \S+ (?:parseNovel|searchNovels|popularNovels|parseChapter) failed for [\s\S]*?: ([\s\S]+)$/;

function ownErrorText(text: string): string | null {
  const pluginCall = NOVEL_PLUGIN_CALL.exec(text);
  if (pluginCall) {
    const reason = readableErrorText(pluginCall[1]!);
    return reason === translate("outcomes.network") ? reason : `${translate(NOVEL_OPERATION)} ${reason}`;
  }
  const known = OWN_ERRORS.find(([pattern]) => pattern.test(text));
  return known ? translate(known[1]) : null;
}

/** The comics server answers with the Java exception and its stack: keep only what the source said. */
function serverErrorSummary(text: string): string {
  const prefixed = /^Exception while fetching data \([^)]*\)\s*:\s*/;
  if (!prefixed.test(text) && !STACK_FRAME.test(text)) return text;
  const summary = text
    .replace(prefixed, "")
    .split(STACK_FRAME)[0]!
    .split(/\s+(?:[a-z][\w$]*\.)+[A-Z][\w$]*(?:Exception|Error)\b/)[0]!
    .trim();
  // Extensions are obfuscated: some fail with only a class name ("e2", "java.lang.Object"), which tells nothing.
  return !BARE_IDENTIFIER.test(summary) && !FILE_PATH.test(summary) ? summary : translate("outcomes.serverActionFailed");
}

export function readableErrorText(text: string): string {
  // String(error) of a rejected fetch keeps its constructor name: "TypeError: Failed to fetch".
  const message = text.trim().toLowerCase().replace(/^typeerror:\s*/, "");
  if (RAW_NETWORK_FAILURES.has(message)) return translate("outcomes.network");
  return ownErrorText(text.trim().replace(/^Error:\s*/, "")) ?? serverErrorSummary(text);
}
