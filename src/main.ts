import { shouldUseMocks } from "./lib/bridge/runtime";
import { installLaunchLockGuard } from "./lib/launchLockGuard";

// First keydown listener of the app, so a PIN lock screen sees every key before the shell does.
installLaunchLockGuard();

void (async () => {
  if (shouldUseMocks()) {
    await import("./lib/bridge/mocks/bootstrap");
  }
  await import("./boot");
})();
