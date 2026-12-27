import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("./tauri/invoke", () => ({ invoke }));
import { forgetUntouchedInstall, isUntouchedInstall } from "./untouchedInstall";

describe("isUntouchedInstall", () => {
  beforeEach(() => {
    invoke.mockReset();
    forgetUntouchedInstall();
  });

  it("asks once and keeps the answer for every caller", async () => {
    invoke.mockResolvedValueOnce(["main"]).mockResolvedValue([]);
    const url = "http://127.0.0.1:4567";
    expect(await Promise.all([isUntouchedInstall("main", url), isUntouchedInstall("test", url)])).toEqual([true, false]);
    expect(await isUntouchedInstall("main", url)).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("leaves another computer's server, an unknown profile and a failed read to the server check", async () => {
    invoke.mockResolvedValue(["main"]);
    expect(await isUntouchedInstall("main", "http://192.168.0.9:4567")).toBe(false);
    expect(await isUntouchedInstall(null, "http://127.0.0.1:4567")).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockRejectedValue(new Error("unknown command"));
    expect(await isUntouchedInstall("main", "http://127.0.0.1:4567")).toBe(false);
  });
});
