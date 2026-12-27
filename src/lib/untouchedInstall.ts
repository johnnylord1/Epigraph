import { invoke } from "./tauri/invoke";
import { isLoopbackServerUrl } from "./serverLifecycle";

let untouchedProfiles: Promise<readonly string[]> | null = null;

/**
 * Whether this launch found the profile with nothing at all on disk, so setup can open over it
 * while its server starts for the first time. Rust answers once per run of the app, and the answer
 * is kept here for everyone who asks; whatever cannot be told is left for the server to say.
 */
export async function isUntouchedInstall(
  profileId: string | null | undefined,
  serverUrl: string | null | undefined,
): Promise<boolean> {
  if (!profileId || !isLoopbackServerUrl(serverUrl)) return false;
  untouchedProfiles ??= invoke<string[]>("take_untouched_profiles")
    .then((profiles) => (Array.isArray(profiles) ? profiles : []))
    .catch(() => []);
  return (await untouchedProfiles).includes(profileId);
}

/** For tests: the next question asks Rust again. */
export function forgetUntouchedInstall() {
  untouchedProfiles = null;
}
