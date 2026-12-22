import type { Settings } from "../../store/state.svelte";
import { DEFAULT_PROSE_READER_BACKGROUND_COLOR, DEFAULT_PROSE_READER_TEXT_COLOR } from "./prosePalette";

export type NovelRule = { id: string; name: string; find: string; replace: string; regex: boolean; enabled: boolean; builtin?: boolean };
export type NovelSnippet = { id: string; name: string; language: "css" | "js"; code: string; enabled: boolean };

const lookKeys = [
  "proseReaderTheme", "proseReaderFontFamily", "proseReaderFontSize",
  "proseReaderLineHeight", "proseReaderParagraphSpacing", "proseReaderContentWidth",
  "proseReaderTextColor", "proseReaderBackgroundColor", "proseReaderTextAlign",
  "proseReaderFullWidth", "proseReaderMargin", "novelFirstLineIndent", "novelSourceFonts",
] as const;
export type NovelLook = Pick<Settings, (typeof lookKeys)[number]>;
export type NovelPreset = { id: string; name: string; look: NovelLook };

export type NovelCustomization = {
  presets: NovelPreset[];
  activePreset?: string;
  rules: NovelRule[];
  snippets: NovelSnippet[];
  primaryCode?: Partial<Record<NovelSnippet["language"], string>>;
};

export const nightLook: NovelLook = {
  proseReaderTheme: "nocturne",
  proseReaderFontFamily: "Georgia, serif",
  proseReaderFontSize: 18,
  proseReaderLineHeight: 1.75,
  proseReaderParagraphSpacing: 1.1,
  proseReaderContentWidth: 760,
  proseReaderTextAlign: "left",
  proseReaderFullWidth: false,
  proseReaderMargin: undefined,
  proseReaderTextColor: DEFAULT_PROSE_READER_TEXT_COLOR,
  proseReaderBackgroundColor: DEFAULT_PROSE_READER_BACKGROUND_COLOR,
  novelFirstLineIndent: undefined,
  novelSourceFonts: undefined,
};

export const DEFAULT_NOVEL_CUSTOMIZATION: NovelCustomization = {
  activePreset: "night",
  presets: [
    { id: "night", name: "Night", look: nightLook },
    { id: "paper", name: "Paper", look: { ...nightLook, proseReaderTheme: "light", proseReaderFontFamily: "Literata, Georgia, serif", proseReaderFontSize: 20, proseReaderLineHeight: 1.6, proseReaderTextAlign: "justify", proseReaderContentWidth: 620 } },
    { id: "sepia", name: "Sepia long reads", look: { ...nightLook, proseReaderTheme: "sepia", proseReaderFontFamily: "Newsreader, Georgia, serif", proseReaderFontSize: 19, proseReaderLineHeight: 2, proseReaderTextAlign: "justify", proseReaderContentWidth: 620 } },
    { id: "compact", name: "Compact", look: { ...nightLook, proseReaderTheme: "dark", proseReaderFontFamily: "Inter, sans-serif", proseReaderFontSize: 16, proseReaderLineHeight: 1.4, proseReaderFullWidth: true } },
  ],
  rules: [
    { id: "translator-notes", name: "Remove translator notes", find: String.raw`^\s*\(TL note:.*\)\s*$`, replace: "", regex: true, enabled: false, builtin: true },
    { id: "spaced-honorifics", name: "Fix spaced honorifics", find: "Mr .", replace: "Mr.", regex: false, enabled: false, builtin: true },
    { id: "patreon-lines", name: "Remove Patreon lines", find: String.raw`^.*[Pp]atreon\.com.*$`, replace: "", regex: true, enabled: false, builtin: true },
    { id: "read-on-source", name: "Remove Read on our site lines", find: String.raw`^\s*[Rr]ead (it )?(first )?on .*$`, replace: "", regex: true, enabled: false, builtin: true },
    { id: "discord-invites", name: "Remove Discord invites", find: String.raw`[Dd]iscord\.gg/\S+`, replace: "", regex: true, enabled: false, builtin: true },
    { id: "split-words", name: "Join split words", find: String.raw`(\w)- (\w)`, replace: "$1$2", regex: true, enabled: false, builtin: true },
  ],
  snippets: [
    { id: "hide-comments", name: "Hide comment sections", language: "css", code: ".comments, #comments { display: none; }", enabled: false },
    { id: "drop-cap", name: "Bigger drop cap", language: "css", code: ".chapter p:first-of-type::first-letter { font-size: 3.2em; }", enabled: false },
    { id: "plain-dialogue", name: "No italics in dialogue", language: "css", code: ".chapter em { font-style: normal; }", enabled: false },
  ],
};

const SHIPPED_NAMES = new Map(
  [...DEFAULT_NOVEL_CUSTOMIZATION.presets, ...DEFAULT_NOVEL_CUSTOMIZATION.rules, ...DEFAULT_NOVEL_CUSTOMIZATION.snippets].map((item) => [item.id, item.name]),
);
const SHIPPED_NAME_KEYS: Record<string, string> = {
  night: "settings_novelStyle_presetNight",
  paper: "settings_novelStyle_presetPaper",
  sepia: "settings_novelStyle_presetSepia",
  compact: "settings_novelStyle_presetCompact",
  "translator-notes": "settings_novelStyle_ruleNotes",
  "spaced-honorifics": "settings_novelStyle_ruleHonorifics",
  "patreon-lines": "settings_novelStyle_rulePatreon",
  "read-on-source": "settings_novelStyle_ruleSite",
  "discord-invites": "settings_novelStyle_ruleDiscord",
  "split-words": "settings_novelStyle_ruleSplit",
  "hide-comments": "settings_novelStyle_snipComments",
  "drop-cap": "settings_novelStyle_snipCap",
  "plain-dialogue": "settings_novelStyle_snipItalics",
};

/** What the app ships is stored in English; it reads in the app's language until someone renames it. */
export function shippedNameKey(item: { id: string; name: string }): string | undefined {
  return item.name === SHIPPED_NAMES.get(item.id) ? SHIPPED_NAME_KEYS[item.id] : undefined;
}

/** The name to save: a shipped name left as shown goes back to its stored form, so it keeps following the app's language. */
export function storedCustomizationName(id: string, shown: string, translate: (key: string) => string): string {
  const name = shown.trim();
  const key = SHIPPED_NAME_KEYS[id];
  return key && name === translate(key) ? SHIPPED_NAMES.get(id) ?? name : name;
}

export function captureNovelLook(settings: Settings): NovelLook {
  return {
    ...Object.fromEntries(lookKeys.map((key) => [key, settings[key]])),
    // Colors that are switched off are not part of the look on screen.
    ...(settings.novelCustomColors === false && {
      proseReaderTextColor: DEFAULT_PROSE_READER_TEXT_COLOR,
      proseReaderBackgroundColor: DEFAULT_PROSE_READER_BACKGROUND_COLOR,
    }),
  } as NovelLook;
}

export function novelLookMatches(look: NovelLook, current: NovelLook): boolean {
  return lookKeys.every((key) => look[key] === current[key]);
}

const cssProperties = new Set([
  "color", "background-color", "font-family", "font-size", "font-style", "font-weight",
  "font-variant", "font-variant-caps", "line-height", "letter-spacing", "word-spacing",
  "text-align", "text-indent", "text-transform", "text-decoration", "text-decoration-color",
  "text-decoration-line", "text-decoration-style", "white-space", "hyphens",
  "margin-block", "margin-block-start", "margin-block-end", "padding-inline", "border-inline-start", "display",
]);

export function scopedNovelCss(snippets: NovelSnippet[], scope: string, primaryCode = ""): string {
  if (typeof CSSStyleSheet === "undefined" || typeof CSSStyleSheet.prototype.replaceSync !== "function") return "";
  const stylesheet = new CSSStyleSheet();
  stylesheet.replaceSync([primaryCode, ...snippets.filter((snippet) => snippet.language === "css" && snippet.enabled).map((snippet) => snippet.code)].join("\n"));
  return Array.from(stylesheet.cssRules).flatMap((rule) => {
    if (!(rule instanceof CSSStyleRule)) return [];
    const declarations = Array.from(rule.style).filter((key) => cssProperties.has(key)).map((key) =>
      `${key}:${rule.style.getPropertyValue(key)}${rule.style.getPropertyPriority(key) ? " !important" : ""};`);
    if (!declarations.length) return [];
    const pseudoElement = /^(.*)(::(?:first-letter|first-line))$/.exec(rule.selectorText);
    const selector = pseudoElement?.[1] ?? rule.selectorText;
    const suffix = pseudoElement?.[2] ?? "";
    const chapterScope = `${scope}${scope}`;
    return `${chapterScope}:is(${selector})${suffix}, ${chapterScope} :is(${selector})${suffix} {${declarations.join("")}}`;
  }).join("\n");
}

type Job = { text: string[]; rules: NovelRule[]; scripts: string[] };

// This document has an opaque origin and a restrictive CSP. The worker receives
// text and code over a private MessagePort, without the DOM or Tauri globals.
const sandboxDocument = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<script>
function runJob(event) {
  const { text, rules, scripts } = event.data;
  try {
    const edits = rules.map(rule => [rule.regex ? new RegExp(rule.find, "gu") : rule.find, rule.replace, rule.regex]);
    const transforms = scripts.flatMap(code => {
      try { return [new Function("text", '"use strict";' + String.fromCharCode(10) + code)]; }
      catch { return []; }
    });
    const result = text.map(value => {
      for (const [find, replacement, regex] of edits) {
        value = regex ? value.replace(find, replacement) : value.replaceAll(find, () => replacement);
        if (value.length > 200000) throw Error("Text limit");
      }
      for (const transform of transforms) {
        try {
          const next = transform(value);
          if (typeof next === "string" && next.length <= 200000) value = next;
        } catch {}
      }
      return value;
    });
    self.postMessage(result);
  } catch { self.postMessage(null); }
}
window.addEventListener("message", event => {
  if (event.source !== parent || !event.ports[0]) return;
  const port = event.ports[0];
  const url = URL.createObjectURL(new Blob(["self.onmessage = " + runJob.toString()], { type: "text/javascript" }));
  const worker = new Worker(url);
  worker.onmessage = message => { port.postMessage(message.data); worker.terminate(); URL.revokeObjectURL(url); };
  worker.onerror = () => { port.postMessage(null); worker.terminate(); URL.revokeObjectURL(url); };
  worker.postMessage(event.data);
}, { once: true });
<\/script>`;

export async function customizeNovelHtml(html: string, customization?: NovelCustomization, signal?: AbortSignal): Promise<string> {
  const rules = customization?.rules.filter((rule) => rule.enabled && rule.find) ?? [];
  const scripts = [
    customization?.primaryCode?.js,
    ...(customization?.snippets.filter((snippet) => snippet.enabled && snippet.language === "js").map((snippet) => snippet.code) ?? []),
  ].filter((code): code is string => Boolean(code?.trim()));
  if ((!rules.length && !scripts.length) || !html || typeof document === "undefined" || signal?.aborted) return html;
  const content = document.createElement("template");
  content.innerHTML = html;
  const walker = document.createTreeWalker(content.content, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let totalLength = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    nodes.push(node as Text);
    totalLength += node.textContent.length;
  }
  if (!nodes.length || totalLength > 600_000) return html;

  const job: Job = { text: nodes.map((node) => node.data), rules: [...rules], scripts: [...scripts] };
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = sandboxDocument;
  const result = await new Promise<unknown>((resolve) => {
    const channel = new MessageChannel();
    function finish(value: unknown) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      channel.port1.close();
      channel.port2.close();
      frame.remove();
      resolve(value);
    }
    function cancel() { finish(null); }
    const timer = setTimeout(cancel, 1200);
    signal?.addEventListener("abort", cancel, { once: true });
    channel.port1.onmessage = (event) => finish(event.data);
    frame.addEventListener("load", () => {
      frame.contentWindow?.postMessage(job, "*", [channel.port2]);
    }, { once: true });
    document.body.append(frame);
  });
  if (!Array.isArray(result) || result.length !== nodes.length || result.some((value) => typeof value !== "string")) return html;
  if (result.reduce((total, value) => total + value.length, 0) > 1_200_000) return html;
  nodes.forEach((node, index) => { node.data = result[index]; });
  return content.innerHTML;
}
