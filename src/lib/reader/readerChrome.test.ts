import { describe, expect, it } from "vitest";
import { readerChromeSettings } from "./readerChrome";

describe("readerChromeSettings", () => {
  it("keeps chapter comments out of the arranged bar: they sit beside the page count", () => {
    const saved = [{ id: "comments", visible: true }, { id: "bookmark", visible: true }] as never;
    const actions = readerChromeSettings("manga", { actions: saved }).actions.map(({ id }) => id);
    expect(actions).not.toContain("comments");
    expect(actions[0]).toBe("bookmark");
  });
});
