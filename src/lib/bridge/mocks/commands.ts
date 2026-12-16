import type { InvokeArgs } from "@tauri-apps/api/core";
import type { SyncdHostPairingState } from "../../syncdDesktop";
import { MOCK_BOOKS, MOCK_MANGAS, MOCK_NOVELS } from "./fixtures";

const warnedCommands = new Set<string>();
let mockHostPairing: SyncdHostPairingState | null = null;

export async function mockInvoke<T>(cmd: string, _args?: InvokeArgs): Promise<T> {
  switch (cmd) {
    case "get_launch_target":
      return {} as unknown as T;
    case "get_builtin_server_ports":
      return { main: 4577, test: 4677 } as unknown as T;
    case "read_app_log_tail":
      return [
        { time: "09:12:04", level: "INFO", message: "Server started on 127.0.0.1:4577" },
        { time: "09:12:05", level: "INFO", message: "Library update finished" },
        { time: "09:12:06", level: "WARN", message: "Source answered slowly" },
      ] as unknown as T;
    case "get_platform_ui_scale":
      return 1 as unknown as T;
    case "is_gpu_acceleration_setting_supported":
      return false as unknown as T;
    case "set_gpu_acceleration_setting":
      return false as unknown as T;
    case "get_local_profile_session":
    case "resolve_local_profile_session":
      return {
        profileId: "default",
        displayName: "Default",
        corePort: 4787,
        suwayomiPort: 4577,
        suwayomiWebPort: 4677,
      } as unknown as T;
    case "get_server_status":
    case "ensure_server_ready":
    case "start_server":
      return { running: true, ready: true, port: 4577, corePort: 4787 } as unknown as T;
    case "probe_server_health":
      return true as unknown as T;
    case "get_books_library_state":
    case "load_books_library":
      return { books: MOCK_BOOKS, collections: [] } as unknown as T;
    case "get_novels_library_state":
    case "load_novels_library":
      return { novels: MOCK_NOVELS, collections: [] } as unknown as T;
    case "get_syncd_status":
    case "get_sync_pairing_status":
      return { paired: false, connected: false, devices: [] } as unknown as T;
    case "syncd_revalidate_persisted_sync_sessions":
    case "syncd_list_paired_devices":
    case "syncd_list_paired_devices_if_running":
    case "syncd_list_discovery_candidates":
    case "syncd_list_persisted_sync_sessions":
      return [] as unknown as T;
    case "syncd_get_active_host_pairing":
      return (mockHostPairing && mockHostPairing.expiresAtMs > Date.now() ? mockHostPairing : null) as T;
    case "syncd_start_host_pairing": {
      const profileId = String((_args as Record<string, unknown> | undefined)?.profileId ?? "default");
      const origin = "http://127.0.0.1:0";
      mockHostPairing = {
        profileId,
        sessionId: "mock-pairing",
        pairingCode: "mock-pairing-code",
        pairingPin: "482913",
        syncdBaseUrl: origin,
        localControlUrl: origin,
        advertisedBaseUrl: origin,
        tlsCertSha256: "0".repeat(64),
        expiresAtMs: Date.now() + 60_000,
        status: "pending",
        requestedScopes: [],
        bootstrapBundle: JSON.stringify({ mocked: true, origin, profileId }),
        hostReady: true,
      };
      return mockHostPairing as T;
    }
    case "syncd_get_sync_progress_if_running":
      return null as unknown as T;
    case "syncd_get_runtime_identity":
      return {
        deviceId: "mock-desktop-01",
        deviceName: "This desktop",
        platform: "windows",
      } as unknown as T;
    case "syncd_get_session_catalog": {
      const profileId = String((_args as Record<string, unknown> | undefined)?.profileId ?? "default");
      return {
        localProfileId: profileId,
        sessions: [],
        replication: {
          localProfileId: profileId,
          activeSessionKey: null,
          replicationStatus: "idle",
          lastConnectedAtMs: null,
          lastError: null,
          paused: false,
          lastAppliedScopes: [],
          lastAppliedAtMs: 0,
        },
      } as unknown as T;
    }
    case "syncd_get_replication_state":
      return {
        localProfileId: (_args as Record<string, unknown> | undefined)?.profileId ?? "default",
        activeSessionKey: null,
        replicationStatus: "idle",
        lastConnectedAtMs: null,
        lastError: null,
        paused: false,
        lastAppliedScopes: [],
        lastAppliedAtMs: 0,
      } as unknown as T;
    case "get_downloads_folder":
    case "get_app_data_dir":
      return "C:/EpigraphMock" as unknown as T;
    case "get_default_downloads_path":
      return "C:/EpigraphMock/Downloads" as unknown as T;
    case "get_storage_info":
      return {
        path: "C:/EpigraphMock/Downloads",
        manga_bytes: 12_240_000_000,
        largest_downloads: [
          { source: "Epigraph Mock Press", title: MOCK_MANGAS[14].title, bytes: 2_400_000_000, chapters: 40 },
          { source: "Epigraph Mock Press", title: MOCK_MANGAS[1].title, bytes: 1_700_000_000, chapters: 24 },
        ],
        free_bytes: 39_720_000_000,
        total_bytes: 51_960_000_000,
      } as unknown as T;
    case "get_suwayomi_runtime_status":
      return {
        mode: "managed-bundled",
        version: "v2.3.2243",
        jarVersion: { version: "v2.3.2243", revision: "2243", buildType: "Stable", webuiTag: null },
        jarPath: "C:/EpigraphMock/suwayomi/Suwayomi-Server.jar",
        profileId: "default",
        rootDir: "C:/EpigraphMock/suwayomi",
        serverUrl: "http://127.0.0.1:4577",
        updateAllowed: true,
        blockReason: null,
      } as unknown as T;
    case "get_background_notifications_enabled":
    case "get_close_to_tray":
    case "is_flaresolverr_enabled":
      return false as unknown as T;
    case "set_close_to_tray":
    case "sync_close_to_background":
    case "set_discord_presence":
    case "clear_discord_presence":
    case "save_books_library":
    case "save_novels_library":
    case "configure_local_server_runtime":
    case "prepare_managed_server_startup":
      return null as unknown as T;
    case "plugin:library-share|take_pending_import_link":
    case "builtin_cloudflare_solver_url":
      return null as unknown as T;
    case "read_novel_repository_state":
      return JSON.stringify({ version: 1, repositories: [], catalogEntries: [], installedPlugins: [] }) as unknown as T;
    default:
      if (!warnedCommands.has(cmd)) {
        warnedCommands.add(cmd);
        console.warn(`[bridge:mock] Unhandled invoke command "${cmd}", returning null`);
      }
      return null as unknown as T;
  }
}
