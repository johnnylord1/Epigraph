import { describe, expect, it } from "vitest";
import { resolveReaderRuntimeSettings } from "./readerRuntimeSettings";

describe("reader runtime settings", () => {
  it("preserves the agreed defaults for older profiles", () => {
    expect(resolveReaderRuntimeSettings({})).toEqual({ keepAwake: true, openFullscreen: false });
  });

  it("resolves explicit keep-awake and fullscreen values", () => {
    expect(resolveReaderRuntimeSettings({ readerKeepAwake: false, readerOpenFullscreen: false }))
      .toEqual({ keepAwake: false, openFullscreen: false });
    expect(resolveReaderRuntimeSettings({ readerKeepAwake: true, readerOpenFullscreen: true }))
      .toEqual({ keepAwake: true, openFullscreen: true });
  });
});
