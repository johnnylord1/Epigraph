import { shouldUseMocks } from "./lib/bridge/runtime";

void (async () => {
  if (shouldUseMocks()) {
    await import("./lib/bridge/mocks/bootstrap");
  }
  await import("./boot");
})();
