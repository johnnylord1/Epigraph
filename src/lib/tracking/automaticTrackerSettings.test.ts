import { describe, expect, test, vi } from "vitest";
import { UPDATE_TRACK } from "../queries";
import {
  TRACK_PROGRESS,
  setNewTrackerLinkPrivate,
  shouldSetPrivateOnNewTrackerLink,
  updateTrackerProgressAfterRead,
} from "./automaticTrackerSettings";

describe("automatic tracker settings", () => {
  test("unset auto update calls Suwayomi trackProgress; false skips it", async () => {
    const execute = vi.fn(async () => ({}));
    await expect(updateTrackerProgressAfterRead(execute, 42, undefined)).resolves.toBe(true);
    expect(execute).toHaveBeenCalledWith(TRACK_PROGRESS, { mangaId: 42 });
    execute.mockClear();
    await expect(updateTrackerProgressAfterRead(execute, 42, false)).resolves.toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });

  test("tracker failure is contained after the read was saved", async () => {
    const execute = vi.fn(async () => { throw new Error("tracker is offline"); });
    await expect(updateTrackerProgressAfterRead(execute, 42, true)).resolves.toBe(false);
  });

  test("private default applies only to new links on trackers that support it", async () => {
    expect(shouldSetPrivateOnNewTrackerLink({ enabled: true, supportsPrivateTracking: true, alreadyLinked: false })).toBe(true);
    expect(shouldSetPrivateOnNewTrackerLink({ enabled: undefined, supportsPrivateTracking: true, alreadyLinked: false })).toBe(false);
    expect(shouldSetPrivateOnNewTrackerLink({ enabled: true, supportsPrivateTracking: false, alreadyLinked: false })).toBe(false);
    expect(shouldSetPrivateOnNewTrackerLink({ enabled: true, supportsPrivateTracking: true, alreadyLinked: true })).toBe(false);

    const execute = vi.fn(async () => ({ updateTrack: { trackRecord: { id: 7, private: true } } }));
    await setNewTrackerLinkPrivate(execute, { recordId: 7, enabled: true, supportsPrivateTracking: true, alreadyLinked: false });
    expect(execute).toHaveBeenCalledWith(UPDATE_TRACK, { recordId: 7, private: true });
  });

  test("private update failure does not turn a successful link into a failure", async () => {
    const execute = vi.fn(async () => { throw new Error("tracker unavailable"); });
    await expect(setNewTrackerLinkPrivate(execute, {
      recordId: 7,
      enabled: true,
      supportsPrivateTracking: true,
      alreadyLinked: false,
    })).resolves.toBeNull();
  });
});
