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
  return RAW_NETWORK_FAILURES.has(message) ? translate("outcomes.network") : serverErrorSummary(text);
}
