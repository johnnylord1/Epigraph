import { shouldUseMocks } from "./lib/bridge/runtime";
import { installLaunchLockGuard } from "./lib/launchLockGuard";
import { installSelectPickerKeyGuard } from "./lib/selectPickerKeys";
import { installCoverLoadState } from "./lib/ui/coverLoadState";

// First keydown listener of the app, so a PIN lock screen sees every key before the shell does.
installLaunchLockGuard();
installSelectPickerKeyGuard();
installCoverLoadState();

void (async () => {
  if (shouldUseMocks()) {
    await import("./lib/bridge/mocks/bootstrap");
  }
  await import("./boot");
})();
