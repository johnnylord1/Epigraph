import { invoke } from "./invoke";

/** True only where the native WebView runtime can apply the GPU launch flag (currently Windows/WebView2). */
export function isGpuAccelerationSettingSupported(): Promise<boolean> {
  return invoke<boolean>("is_gpu_acceleration_setting_supported");
}

/** Persists the next-launch preference in the isolated app config directory. */
export function setGpuAccelerationSetting(enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_gpu_acceleration_setting", { enabled });
}
