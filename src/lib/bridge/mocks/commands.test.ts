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
    await expect(mockInvoke("syncd_list_paired_devices_if_running")).resolves.toEqual([
      expect.objectContaining({ deviceName: "Pixel 8", platform: "android", profileId: "main" }),
      expect.objectContaining({ deviceName: "Work laptop", platform: "desktop", profileId: "main" }),
    ]);
    await expect(mockInvoke("syncd_get_sync_progress_if_running")).resolves.toBeNull();
    await expect(mockInvoke("syncd_get_replication_state", { profileId: "default" } as any)).resolves.toMatchObject({
      localProfileId: "default",
      replicationStatus: "idle",
      paused: false,
      lastAppliedScopes: [],
      lastAppliedAtMs: expect.any(Number),
    });
  });

  it("covers browser-only startup and handoff commands without unhandled warnings", async () => {
    await expect(mockInvoke("plugin:library-share|take_pending_import_link")).resolves.toBeNull();
    await expect(mockInvoke("configure_local_server_runtime")).resolves.toBeNull();
    await expect(mockInvoke("prepare_managed_server_startup")).resolves.toBeNull();
    await expect(mockInvoke("builtin_cloudflare_solver_url")).resolves.toBeNull();
    await expect(mockInvoke("read_novel_repository_state")).resolves.toEqual(expect.any(String));
  });

  it("answers the About and Security status checks so those pages show data", async () => {
    await expect(mockInvoke("list_releases")).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ tag_name: "desktop-v1.0.7" }),
    ]));
    await expect(mockInvoke("check_epigraph_update")).resolves.toMatchObject({ update_available: false });
    await expect(mockInvoke("get_flaresolverr_local_status")).resolves.toMatchObject({ installed: true, running: true });
    await expect(mockInvoke("get_cached_library_covers", { items: [{}, {}] } as any)).resolves.toEqual([null, null]);
  });

  it("sizes each scanned folder on its own", async () => {
    const downloads = await mockInvoke<{ manga_bytes: number; largest_downloads: unknown[] }>("get_storage_info", { downloadsPath: "C:/EpigraphMock/Downloads" } as any);
    const books = await mockInvoke<{ manga_bytes: number; largest_downloads: unknown[] }>("get_storage_info", { downloadsPath: "C:/EpigraphMock/Books" } as any);
    expect(downloads.manga_bytes).toBeGreaterThan(books.manga_bytes);
    expect(books.largest_downloads).toEqual([]);
  });
});
