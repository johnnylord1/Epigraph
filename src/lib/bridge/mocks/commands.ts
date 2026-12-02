import type { InvokeArgs } from "@tauri-apps/api/core";
import { MOCK_BOOKS, MOCK_NOVELS } from "./fixtures";

const warnedCommands = new Set<string>();

export async function mockInvoke<T>(cmd: string, _args?: InvokeArgs): Promise<T> {
  switch (cmd) {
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
    case "get_downloads_folder":
    case "get_app_data_dir":
      return "C:/EpigraphMock" as unknown as T;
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
      return null as unknown as T;
    default:
      if (!warnedCommands.has(cmd)) {
        warnedCommands.add(cmd);
        console.warn(`[bridge:mock] Unhandled invoke command "${cmd}", returning null`);
      }
      return null as unknown as T;
  }
}
