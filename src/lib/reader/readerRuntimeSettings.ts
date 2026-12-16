import type { Settings } from "../../store/state.svelte";

export type ReaderRuntimeSettings = {
  keepAwake: boolean;
  openFullscreen: boolean;
};

/** Resolves shared reader lifecycle settings without migrating older saved profiles. */
export function resolveReaderRuntimeSettings(
  settings: Pick<Settings, "readerKeepAwake" | "readerOpenFullscreen">,
): ReaderRuntimeSettings {
  return {
    keepAwake: settings.readerKeepAwake ?? true,
    openFullscreen: settings.readerOpenFullscreen ?? false,
  };
}
