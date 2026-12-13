import type { ReaderKind } from "./readerSettingsScope";

export type ReaderChromeAction = "chapters" | "settings" | "bookmark" | "detach" | "read-aloud" | "download" | "auto-scroll" | "search" | "translate";
export type ReaderChromeSettings = {
  progress: "bottom" | "top" | "side" | "off";
  progressSide: "left" | "right";
  sideLength: "half" | "full";
  numbers: boolean;
  quietLine: boolean;
  edgeBrightness: boolean;
  brightnessSide: "left" | "right";
  brightnessPlace: "top" | "middle" | "bottom";
  brightnessVisibility: "hover" | "always";
  brightnessWheel: boolean;
  scrollbar: "off" | "left" | "right";
  scrollbarWidth: "thin" | "wide";
  chapterMarks: boolean;
  speechPlace: "bottom" | "top" | "corner";
  speechPersistent: boolean;
  actions: { id: ReaderChromeAction; visible: boolean }[];
};

const defaultActions: Record<ReaderKind, ReaderChromeAction[]> = {
  manga: ["chapters", "settings", "bookmark", "download", "detach"],
  novel: ["chapters", "settings", "read-aloud", "auto-scroll", "translate", "bookmark", "detach"],
  book: ["chapters", "settings", "read-aloud", "search", "bookmark", "detach"],
};

export const READER_CHROME_LABELS: Record<ReaderChromeAction, string> = {
  chapters: "Chapters",
  settings: "Reader and view",
  bookmark: "Bookmark",
  download: "Download chapters",
  "auto-scroll": "Auto-scroll",
  search: "Search in book",
  translate: "Translate",
  detach: "Open in a new window",
  "read-aloud": "Read aloud",
};

export function readerChromeSettings(kind: ReaderKind, overrides?: Partial<ReaderChromeSettings>): ReaderChromeSettings {
  const actions = defaultActions[kind].map((id) => ({ id, visible: id === "chapters" || id === "settings" }));
  const ordered = new Map<ReaderChromeAction, ReaderChromeSettings["actions"][number]>();
  if (Array.isArray(overrides?.actions)) {
    for (const action of overrides.actions) {
      if (action && defaultActions[kind].includes(action.id) && typeof action.visible === "boolean") {
        ordered.set(action.id, action);
      }
    }
  }
  for (const action of actions) if (!ordered.has(action.id)) ordered.set(action.id, action);
  return {
    progress: "bottom", progressSide: "right", sideLength: "full", numbers: true, quietLine: true,
    edgeBrightness: true, brightnessSide: "left", brightnessPlace: "middle", brightnessVisibility: "hover", brightnessWheel: true,
    scrollbar: "right", scrollbarWidth: "thin", chapterMarks: true,
    speechPlace: "bottom", speechPersistent: true,
    ...overrides,
    actions: [...ordered.values()],
  };
}
