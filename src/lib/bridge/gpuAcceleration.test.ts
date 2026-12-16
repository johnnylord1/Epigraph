import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInvoke } = vi.hoisted(() => ({ mockInvoke: vi.fn() }));
vi.mock("./invoke", () => ({ invoke: mockInvoke }));

import { isGpuAccelerationSettingSupported, setGpuAccelerationSetting } from "./gpuAcceleration";

describe("GPU acceleration bridge", () => {
  beforeEach(() => mockInvoke.mockReset());

  it("uses typed native commands for support detection and launch preference updates", async () => {
    mockInvoke.mockResolvedValueOnce(true).mockResolvedValueOnce(true);

    await expect(isGpuAccelerationSettingSupported()).resolves.toBe(true);
    await expect(setGpuAccelerationSetting(false)).resolves.toBe(true);

    expect(mockInvoke.mock.calls).toEqual([
      ["is_gpu_acceleration_setting_supported"],
      ["set_gpu_acceleration_setting", { enabled: false }],
    ]);
  });
});
