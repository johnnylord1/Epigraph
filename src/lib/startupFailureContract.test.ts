import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(new URL("../App.svelte", import.meta.url), "utf8");

function block(start: string, end: string) {
  const from = appSource.indexOf(start);
  const to = appSource.indexOf(end, from + start.length);
  expect(from).toBeGreaterThanOrEqual(0);
  expect(to).toBeGreaterThan(from);
  return appSource.slice(from, to);
}

describe("startup failure screen", () => {
  it("keeps a failed managed start on the error screen instead of the loading splash", () => {
    const startProbe = block("function startProbe() {", "async function bootFromLibrarySnapshot()");
    expect(startProbe).not.toMatch(/\bfailed\s*=\s*false/);

    const retry = block("async function handleRetry() {", "startProbe();");
    expect(retry).toMatch(/\bfailed\s*=\s*false/);
  });

  it("leaves the error by itself only when the server answers, never through the cached library", () => {
    const snapshotBoot = block("async function bootFromLibrarySnapshot() {", "return true;");
    expect(snapshotBoot).toMatch(/if \(!stillWaiting\(\) \|\|/);
    expect(appSource).toMatch(/const stillWaiting = \(\) => [^\n]*!shellReady && !failed\b/);

    const probe = block("async function probe() {", "setTimeout(probe, serverProbeDelay(");
    expect(probe).toMatch(/failed = false;\s*\n\s*await finishStartupAfterProbe\(\);/);
  });
});
