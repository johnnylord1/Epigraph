import type { createTtsController, TtsParagraphMark } from "./tts";

type TtsController = ReturnType<typeof createTtsController>;

/** Reading-aloud choices kept on this device: voices differ from one computer to the next. */
export type TtsPreferences = {
  rate: number | null;
  voice: string | null;
  pitch: number | null;
  mark: TtsParagraphMark | null;
  keepInView: boolean | null;
  continueToNext: boolean | null;
};

const TTS_PREFERENCES_KEY = "epigraph-tts-preferences-v1";
const MARKS: TtsParagraphMark[] = ["dim", "highlight", "underline"];

export function readTtsPreferences(): TtsPreferences {
  try {
    const parsed = JSON.parse(localStorage.getItem(TTS_PREFERENCES_KEY) ?? "{}");
    return {
      rate: typeof parsed.rate === "number" ? parsed.rate : null,
      voice: typeof parsed.voice === "string" ? parsed.voice : null,
      pitch: typeof parsed.pitch === "number" ? parsed.pitch : null,
      mark: MARKS.includes(parsed.mark) ? parsed.mark : null,
      keepInView: typeof parsed.keepInView === "boolean" ? parsed.keepInView : null,
      continueToNext: typeof parsed.continueToNext === "boolean" ? parsed.continueToNext : null,
    };
  } catch {
    return { rate: null, voice: null, pitch: null, mark: null, keepInView: null, continueToNext: null };
  }
}

export function saveTtsPreferences(patch: Partial<TtsPreferences>) {
  const current = readTtsPreferences();
  const next = { ...current, ...patch };
  try {
    localStorage.setItem(TTS_PREFERENCES_KEY, JSON.stringify({
      rate: next.rate ?? 1,
      voice: next.voice ?? "",
      ...(next.pitch === null ? {} : { pitch: next.pitch }),
      ...(next.mark === null ? {} : { mark: next.mark }),
      ...(next.keepInView === null ? {} : { keepInView: next.keepInView }),
      ...(next.continueToNext === null ? {} : { continueToNext: next.continueToNext }),
    }));
  } catch {
    // Reading aloud stays usable when storage is unavailable.
  }
}

/** Puts the saved choices on a controller, touching only what differs so speech in progress is not restarted. */
export function applyTtsPreferences(controller: TtsController) {
  const saved = readTtsPreferences();
  const state = controller.state;
  if (saved.rate !== null && saved.rate !== state.playbackRate) controller.setRate(saved.rate);
  if (saved.voice !== null && saved.voice !== state.selectedVoice) controller.setVoice(saved.voice);
  if (saved.pitch !== null && saved.pitch !== state.pitch) controller.setPitch(saved.pitch);
  if (saved.mark !== null && saved.mark !== state.mark) controller.setMark(saved.mark);
  if (saved.keepInView !== null && saved.keepInView !== state.keepInView) controller.setKeepInView(saved.keepInView);
  if (saved.continueToNext !== null && saved.continueToNext !== state.continueToNext) controller.setContinueToNext(saved.continueToNext);
}
