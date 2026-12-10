import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("./invoke", () => ({ invoke }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: vi.fn() }));

import { clearReaderCommentsSignIns } from "./readerComments";
import { mockClearReaderCommentsSignIns, mockListenReaderComments, mockOpenReaderComments } from "./mocks/readerComments";

const globals = globalThis as { window?: unknown };

afterEach(() => {
  delete globals.window;
  invoke.mockReset();
});

describe("reader comments sign-ins", () => {
  it("asks the desktop app to clear them and passes on whether it finished", async () => {
    globals.window = { __TAURI_INTERNALS__: {} };
    invoke.mockResolvedValueOnce("scheduled");
    await expect(clearReaderCommentsSignIns()).resolves.toBe("scheduled");
    expect(invoke).toHaveBeenCalledWith("reader_comments_clear_sign_ins");
  });

  it("has nothing to clear outside the desktop app", async () => {
    await expect(clearReaderCommentsSignIns()).resolves.toBe("cleared");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("closes every open mock page and tells its panel", () => {
    const layer = { style: {}, dataset: {}, addEventListener: vi.fn(), remove: vi.fn(), focus: vi.fn() };
    vi.stubGlobal("document", {
      createElement: () => layer,
      body: { append: vi.fn() },
      documentElement: {},
    });
    vi.stubGlobal("getComputedStyle", () => ({ zoom: "1" }));
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    vi.useFakeTimers();
    try {
      const sessionId = "8d2f3c1e-6b1a-4c55-9a43-2b7e0f1d9c10";
      const states: string[] = [];
      const stop = mockListenReaderComments(sessionId, (state) => states.push(state));
      mockOpenReaderComments({
        sessionId, kind: "manga", chapterId: 1, url: "https://comics.example/chapter/1",
        bounds: { x: 0, y: 0, width: 400, height: 600 }, dark: true,
      });
      expect(mockClearReaderCommentsSignIns()).toBe("cleared");
      expect(layer.remove).toHaveBeenCalled();
      expect(states).toEqual(["close"]);
      // The page was closed before it drew, so it never reports ready afterwards.
      vi.runAllTimers();
      expect(states).toEqual(["close"]);
      stop();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
