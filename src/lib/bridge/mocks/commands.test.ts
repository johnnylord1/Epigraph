import { describe, expect, it } from "vitest";
import { mockInvoke } from "./commands";

describe("browser development command mocks", () => {
  it("provides a launch target and built-in server ports for the app shell", async () => {
    await expect(mockInvoke("get_launch_target")).resolves.toMatchObject({});
    await expect(mockInvoke("get_builtin_server_ports")).resolves.toEqual({ main: 4577, test: 4677 });
    await expect(mockInvoke("get_platform_ui_scale")).resolves.toBe(1);
  });

  it("reports GPU launch settings as unsupported in the browser mock", async () => {
    await expect(mockInvoke("is_gpu_acceleration_setting_supported")).resolves.toBe(false);
    await expect(mockInvoke("set_gpu_acceleration_setting", { enabled: false } as any)).resolves.toBe(false);
  });

  it("returns stable empty runtime values instead of null for typed bridge contracts", async () => {
    await expect(mockInvoke("syncd_revalidate_persisted_sync_sessions")).resolves.toEqual([]);
    await expect(mockInvoke("syncd_list_paired_devices_if_running")).resolves.toEqual([]);
    await expect(mockInvoke("syncd_get_sync_progress_if_running")).resolves.toBeNull();
    await expect(mockInvoke("syncd_get_replication_state", { profileId: "default" } as any)).resolves.toMatchObject({
      localProfileId: "default",
      replicationStatus: "idle",
      paused: false,
      lastAppliedScopes: [],
      lastAppliedAtMs: 0,
    });
  });

  it("covers browser-only startup and handoff commands without unhandled warnings", async () => {
    await expect(mockInvoke("plugin:library-share|take_pending_import_link")).resolves.toBeNull();
    await expect(mockInvoke("configure_local_server_runtime")).resolves.toBeNull();
    await expect(mockInvoke("prepare_managed_server_startup")).resolves.toBeNull();
    await expect(mockInvoke("builtin_cloudflare_solver_url")).resolves.toBeNull();
    await expect(mockInvoke("read_novel_repository_state")).resolves.toEqual(expect.any(String));
  });
});
