/// <reference types="@vitest/browser/matchers" />

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "@vitest/browser/context";
import { syncdGetActiveHostPairing } from "../../lib/syncdDesktop";
import { applyAppLanguage } from "../../lib/i18n/runtime";

vi.mock("../../store/state.svelte", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../store/state.svelte")>(),
  addToast: vi.fn(),
}));

vi.mock("../../lib/syncdQr", async (importOriginal) => ({
  buildSyncdQrDataUrl: (await importOriginal<typeof import("../../lib/syncdQr")>()).buildSyncdQrDataUrl,
  decodeSyncdQrDataUrl: vi.fn(async () => "{}"),
  decodeSyncdQrFile: vi.fn(async () => "{}"),
}));

vi.mock("../../lib/syncdDesktop", () => ({
  listenSyncdDesktopState: vi.fn(async () => () => {}),
  listenSyncdPairingStatus: vi.fn(async () => () => {}),
  listenSyncdReconnectStatus: vi.fn(async () => () => {}),
  listenSyncdReplicationState: vi.fn(async () => () => {}),
  syncdConnectWithBootstrap: vi.fn(),
  syncdResolvePairingPin: vi.fn(),
  syncdDisconnectPersistedSession: vi.fn(),
  syncdForceReplicationReconnect: vi.fn(),
  syncdGetActiveHostPairing: vi.fn(async () => null),
  syncdGetRuntimeIdentity: vi.fn(async () => ({ pid: 100, serverId: "browser-audit", deviceName: "Browser audit" })),
  syncdGetSyncProgressIfRunning: vi.fn(async () => null),
  syncdGetReplicationState: vi.fn(async () => ({
    localProfileId: "main",
    activeSessionKey: null,
    replicationStatus: "idle",
    paused: false,
    lastAppliedScopes: [],
  })),
  syncdGetSessionCatalog: vi.fn(async () => ({
    localProfileId: "main",
    activeSessionKey: null,
    replication: {
      localProfileId: "main",
      activeSessionKey: null,
      replicationStatus: "idle",
      paused: false,
      lastAppliedScopes: [],
    },
    sessions: [],
  })),
  syncdHostDecidePairing: vi.fn(),
  syncdForgetPersistedSession: vi.fn(),
  syncdListDiscoveryCandidates: vi.fn(async () => []),
  syncdListPairedDevices: vi.fn(async () => []),
  syncdRevokePairedDevice: vi.fn(),
  syncdPauseReplication: vi.fn(),
  syncdResumeReplication: vi.fn(),
  syncdRevalidateSession: vi.fn(),
  syncdRevalidatePersistedSyncSessions: vi.fn(async () => []),
  syncdSetActiveReplicationSession: vi.fn(),
  syncdStartHostPairing: vi.fn(),
  syncdUpdatePairedDeviceGrantedScopes: vi.fn(),
}));

import SyncdConnectionPanel from "./SyncdConnectionPanel.svelte";

// The pairing countdown reads the clock; a fixed clock keeps the screenshots stable.
const FIXED_NOW = Date.UTC(2026, 11, 1, 12, 0, 0);

function mockHostPairing() {
  vi.mocked(syncdGetActiveHostPairing).mockResolvedValue({
    profileId: "main", sessionId: "preview", pairingCode: "EPIGRAPH42", pairingPin: "482913",
    syncdBaseUrl: "https://127.0.0.1:4877", localControlUrl: "http://127.0.0.1:4878",
    advertisedBaseUrl: "https://192.168.1.20:4877", tlsCertSha256: "sha256-test",
    expiresAtMs: FIXED_NOW + 300_000, status: "pending", requestedScopes: [],
    bootstrapBundle: "{}", hostReady: true,
  });
}

async function expectDialogScreenshot(name: string) {
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => {
    expect(within(dialog).getByTestId("syncd-panel-grid").getAttribute("data-panel-ready")).toBe("ready");
  });
  await waitFor(() => {
    const style = getComputedStyle(dialog);
    expect(style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.backgroundImage !== "none").toBe(true);
  });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await new Promise((resolve) => setTimeout(resolve, 150));
  const rect = dialog.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight);
  await (
    expect(dialog) as unknown as {
      toMatchEpigraphScreenshot: (screenshotName: string) => Promise<void>;
    }
  ).toMatchEpigraphScreenshot(name);
  return dialog;
}

describe("Syncd localization (browser)", () => {
  // App.svelte maps the emulated prefers-reduced-motion to this attribute; the panel keys off it.
  beforeEach(() => {
    document.documentElement.dataset.epigraphReducedMotion = "true";
  });

  afterEach(() => {
    cleanup();
    applyAppLanguage("en");
    delete document.documentElement.dataset.epigraphReducedMotion;
  });

  // The dialog the app opens from Settings › Sync › Pair a device: QR, PIN and countdown.
  test.each([
    ["pt-BR", "Parear um dispositivo"],
    ["es", "Emparejar un dispositivo"],
    ["ja", "デバイスをペアリング"],
    ["zh-CN", "配对设备"],
  ] as const)("renders the pairing dialog in %s without clipping", async (locale, heading) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(FIXED_NOW);
    mockHostPairing();
    try {
      applyAppLanguage(locale);
      render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "MAIN", autoStartHost: true } });
      expect(await screen.findByText(heading)).toBeTruthy();
      expect((await screen.findByTestId("syncd-host-pin")).textContent).toBe("482 913");
      await expectDialogScreenshot(`syncd-${locale}-pairing`);
    } finally {
      clock.mockRestore();
      vi.mocked(syncdGetActiveHostPairing).mockResolvedValue(null);
    }
  });

  test("keeps the pairing PIN centered below the QR code at minimum window size", async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(800, 600);
    try {
      vi.mocked(syncdGetActiveHostPairing).mockResolvedValueOnce({
        profileId: "main", sessionId: "preview", pairingCode: "EPIGRAPH42", pairingPin: "482913",
        syncdBaseUrl: "https://127.0.0.1:4877", localControlUrl: "http://127.0.0.1:4878",
        advertisedBaseUrl: "https://192.168.1.20:4877", tlsCertSha256: "sha256-test",
        expiresAtMs: Date.now() + 60_000, status: "pending", requestedScopes: [],
        bootstrapBundle: "{}", hostReady: true,
      });
      render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "MAIN", autoStartHost: true } });
      const code = await screen.findByTestId("syncd-host-pin");
      expect(code.textContent).toBe("482 913");
      const qr = screen.getByTestId("syncd-host-qr-surface").getBoundingClientRect();
      const pin = code.getBoundingClientRect();
      const body = document.querySelector(".pair")!.getBoundingClientRect();
      expect(Math.abs(qr.left + qr.width / 2 - pin.left - pin.width / 2)).toBeLessThanOrEqual(1);
      expect(qr.top).toBeGreaterThanOrEqual(body.top);
      expect(qr.bottom).toBeLessThan(pin.top);
      expect(pin.bottom).toBeLessThanOrEqual(body.bottom);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });

  test("keeps pairing options and connection details within the viewport", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(FIXED_NOW);
    mockHostPairing();
    try {
      applyAppLanguage("es");
      const pairing = render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "MAIN", autoStartHost: true } });
      await screen.findByTestId("syncd-host-pin");
      await fireEvent.click(screen.getByRole("button", { name: "Opciones de emparejamiento" }));
      await expectDialogScreenshot("syncd-es-options");
      pairing.unmount();
    } finally {
      clock.mockRestore();
      vi.mocked(syncdGetActiveHostPairing).mockResolvedValue(null);
    }

    // Settings › Sync › Diagnostics › Open.
    render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "MAIN", initialView: "details" } });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("syncd-details-view").hidden).toBe(false);
    await expectDialogScreenshot("syncd-es-details");
  });
});
