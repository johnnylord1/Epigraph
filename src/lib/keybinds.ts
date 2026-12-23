import { getCurrentWindow } from "./bridge";

export interface Keybinds {
  pageRight:              string;
  pageLeft:               string;
  firstPage:              string;
  lastPage:               string;
  chapterRight:           string;
  chapterLeft:            string;
  exitReader:             string;
  toggleReadingDirection: string;
  togglePageStyle:        string;
  toggleFullscreen:       string;
  openSettings:           string;
  toggleBookmark:         string;
}

export const DEFAULT_KEYBINDS: Keybinds = {
  pageRight:              "ArrowRight",
  pageLeft:               "ArrowLeft",
  firstPage:              "ctrl+ArrowLeft",
  lastPage:               "ctrl+ArrowRight",
  chapterRight:           "]",
  chapterLeft:            "[",
  exitReader:             "Backspace",
  toggleReadingDirection: "d",
  togglePageStyle:        "q",
  toggleFullscreen:       "f",
  openSettings:           "o",
  toggleBookmark:         "m",
};

export const KEYBIND_LABELS: Record<keyof Keybinds, string> = {
  pageRight:              "Turn page right",
  pageLeft:               "Turn page left",
  firstPage:              "Jump to first page",
  lastPage:               "Jump to last page",
  chapterRight:           "Next chapter",
  chapterLeft:            "Previous chapter",
  exitReader:             "Exit reader",
  toggleReadingDirection: "Toggle reading direction",
  togglePageStyle:        "Toggle page style",
  toggleFullscreen:       "Toggle fullscreen",
  openSettings:           "Open settings",
  toggleBookmark:         "Toggle bookmark",
};

export function eventToKeybind(e: KeyboardEvent): string {
  if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return "";
  const parts: string[] = [];
  if (e.ctrlKey)  parts.push("ctrl");
  if (e.altKey)   parts.push("alt");
  if (e.shiftKey) parts.push("shift");
  if (e.metaKey)  parts.push("meta");
  parts.push(e.key);
  return parts.join("+");
}

export function matchesKeybind(e: KeyboardEvent, bind: string): boolean {
  return eventToKeybind(e) === bind;
}

/** Epigraph's own shortcuts, which a reader key can't take. */
export const APP_KEYBINDS: readonly string[] = ["ctrl+k", "ctrl+b", "ctrl+,", "ctrl+r", "ctrl+1", "ctrl+2", "ctrl+3", "ctrl+4", "ctrl+5"];

export function isAppKeybind(bind: string): boolean {
  return APP_KEYBINDS.includes(bind.toLowerCase());
}

/** The binds after giving `bind` to `key`. An action that already used it takes the key's old bind, so none is left without one. */
export function assignKeybind(keybinds: Keybinds, key: keyof Keybinds, bind: string): { keybinds: Keybinds; swappedWith: keyof Keybinds | null } {
  const swappedWith = (Object.keys(DEFAULT_KEYBINDS) as (keyof Keybinds)[])
    .find((other) => other !== key && keybinds[other]?.toLowerCase() === bind.toLowerCase()) ?? null;
  const next = { ...keybinds, [key]: bind };
  if (swappedWith) next[swappedWith] = keybinds[key];
  return { keybinds: next, swappedWith };
}

// While Settings waits for a new shortcut, the keys pressed belong to it and run nothing.
let recordingKeybind = false;
export function setKeybindRecording(recording: boolean) {
  recordingKeybind = recording;
}
export function isKeybindRecording(): boolean {
  return recordingKeybind;
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined") return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

export async function toggleFullscreen(): Promise<void> {
  try {
    const win = getCurrentWindow();
    const isFs = await win.isFullscreen();
    await win.setFullscreen(!isFs);
  } catch (e) {
    console.warn("toggleFullscreen unavailable:", e);
  }
}
