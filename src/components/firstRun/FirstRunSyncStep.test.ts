import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyAppLanguage } from "../../lib/i18n/runtime";

const sync = vi.hoisted(() => ({
  candidates: vi.fn(),
  resolve: vi.fn(),
  connect: vi.fn(),
  replication: vi.fn(),
  refresh: vi.fn(),
  bringComics: vi.fn(),
  paired: vi.fn(),
  progress: vi.fn(),
  background: vi.fn(),
  cancel: vi.fn(),
  pairingListener: null as null | ((payload: unknown) => void),
  replicationListener: null as null | ((payload: unknown) => void),
}));

vi.mock("../../lib/syncdDesktop", () => ({
  syncdListDiscoveryCandidates: sync.candidates,
  syncdResolvePairingPin: sync.resolve,
  syncdConnectWithBootstrap: sync.connect,
  syncdGetReplicationState: sync.replication,
  syncdListPairedDevicesIfRunning: sync.paired,
  syncdGetSyncProgressIfRunning: sync.progress,
  listenSyncdPairingStatus: vi.fn(async (handler: (payload: unknown) => void) => { sync.pairingListener = handler; return () => {}; }),
  listenSyncdReplicationState: vi.fn(async (handler: (payload: unknown) => void) => { sync.replicationListener = handler; return () => {}; }),
}));
vi.mock("../../lib/setup/firstRunSyncReadiness", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/setup/firstRunSyncReadiness")>(),
  refreshFirstRunSyncLibrary: sync.refresh,
  bringJoinedComics: sync.bringComics,
}));
vi.mock("../../lib/setup/firstRunBackgroundSync.svelte", () => ({
  startFirstRunBackgroundSync: sync.background,
  cancelPeerSync: sync.cancel,
  pairedPeerPresent: (devices: Array<{ deviceId: string; profileId: string; inactive: boolean }>, profileId: string, deviceId?: string | null) =>
    devices.some((device) => device.profileId === profileId && !device.inactive && (!deviceId || device.deviceId === deviceId)),
}));
vi.mock("../settings/SyncdConnectionPanel.svelte", () => import("../../test/fixtures/FirstRunSurface.svelte"));

import FirstRunSyncStep from "./FirstRunSyncStep.svelte";

const office = {
  instanceName: "epigraph-syncd-01a15e04._epigraph-sync._tcp.local.",
  deviceName: "OFFICE-PC",
  serverId: "server-1",
  effectiveOrigin: "https://192.168.1.20:4877",
  effectiveSource: "advertised-endpoint",
  discoveryOrigin: "https://192.168.1.20:4877",
  tlsCertSha256: "ab12cd34",
  supportsBootstrapSessionCreate: true,
  supportsBootstrapSessionFetch: true,
  supportsLivePairingStatus: true,
  fallbackOrigins: ["https://10.0.0.5:4877"],
};

function connectState(status: string) {
  return {
    localProfileId: "main",
    sessionId: "bootstrap-1",
    remoteProfileId: "main",
    remoteOrigin: office.effectiveOrigin,
    tlsCertSha256: office.tlsCertSha256,
    status,
    attemptedOrigin: office.effectiveOrigin,
    fallbackOrigins: [],
    localDeviceName: "NEW-PC",
    remoteDeviceName: "OFFICE-PC",
    verificationCode: "418207",
  };
}

/* Continue is never disabled; the step tells whether the sync it waits for is in. */
function continueReady() {
  return screen.getByRole("button", { name: "Continue" }).getAttribute("data-ready") === "true";
}

const phone = { deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false };

async function choosePin(pin: string) {
  await fireEvent.click(await screen.findByRole("button", { name: "Choose OFFICE-PC" }));
  const first = await screen.findByLabelText("Digit 1");
  await fireEvent.input(first, { target: { value: pin } });
  await fireEvent.click(screen.getByRole("button", { name: "Connect" }));
}

beforeEach(() => {
  applyAppLanguage("en");
  vi.clearAllMocks();
  sync.pairingListener = null;
  sync.replicationListener = null;
  sync.candidates.mockResolvedValue([office]);
  sync.replication.mockResolvedValue({ localProfileId: "main", replicationStatus: "idle", paused: false, lastAppliedScopes: [] });
  sync.resolve.mockResolvedValue("{\"pairingSessionId\":\"bootstrap-1\"}");
  sync.connect.mockResolvedValue(connectState("pending"));
  sync.refresh.mockResolvedValue(undefined);
  sync.bringComics.mockResolvedValue(undefined);
  sync.paired.mockResolvedValue([]);
  sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0 });
  sync.cancel.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("FirstRunSyncStep", () => {
  it("pairs with a discovered computer by PIN and continues once the library is synced", async () => {
    const onReadyChange = vi.fn();
    const onContinue = vi.fn();
    render(FirstRunSyncStep, { props: { profileId: "main", onReadyChange, onContinue } });

    await choosePin("123456");

    expect(sync.resolve).toHaveBeenCalledWith({
      origin: office.effectiveOrigin,
      tlsCertSha256: office.tlsCertSha256,
      fallbackOrigins: office.fallbackOrigins,
      pin: "123456",
    });
    expect(sync.connect).toHaveBeenCalledWith({
      localProfileId: "main",
      bootstrapBundle: "{\"pairingSessionId\":\"bootstrap-1\"}",
      manualOrigin: office.effectiveOrigin,
    });
    expect(await screen.findByText("Approve on OFFICE-PC")).toBeTruthy();
    expect(screen.getByLabelText("Verification code 418 207")).toBeTruthy();
    expect(continueReady()).toBe(false);

    sync.pairingListener?.(connectState("approved"));
    sync.replicationListener?.({
      localProfileId: "main",
      activeSessionKey: "session-1",
      replicationStatus: "live",
      remoteBootstrapGeneration: 1,
      paused: false,
      lastError: null,
      lastAppliedScopes: [],
    });

    await waitFor(() => expect(continueReady()).toBe(true));
    expect(sync.refresh).toHaveBeenCalledWith("main", expect.any(Function));
    expect(await screen.findByText("Library synced")).toBeTruthy();
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
    await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("continues once a phone pairs with this computer", async () => {
    const onReadyChange = vi.fn();
    render(FirstRunSyncStep, { props: { profileId: "main", onReadyChange } });
    await screen.findByText("OFFICE-PC");
    expect(continueReady()).toBe(false);

    sync.pairingListener?.({ profileId: "main", sessionId: "host-1", status: "approved", claimedDeviceName: "Galaxy S23", claimedPlatform: "android", bootstrapBundle: "{}" });

    await waitFor(() => expect(continueReady()).toBe(true));
    expect(sync.refresh).toHaveBeenCalledWith("main", expect.any(Function));
    expect(screen.getByText("Galaxy S23")).toBeTruthy();
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
  });

  it("ignores host pairings for another profile or still waiting for approval", async () => {
    render(FirstRunSyncStep, { props: { profileId: "main" } });
    await screen.findByText("OFFICE-PC");

    sync.pairingListener?.({ profileId: "other", sessionId: "host-1", status: "approved", claimedDeviceName: "Galaxy S23", claimedPlatform: "android", bootstrapBundle: "{}" });
    sync.pairingListener?.({ profileId: "main", sessionId: "host-2", status: "claimed", claimedDeviceName: "Galaxy S23", claimedPlatform: "android", bootstrapBundle: "{}" });

    await Promise.resolve();
    expect(sync.refresh).not.toHaveBeenCalled();
    expect(continueReady()).toBe(false);
  });

  it("recognises a phone that already paired here before the step opened", async () => {
    sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
    render(FirstRunSyncStep, { props: { profileId: "main" } });

    await waitFor(() => expect(continueReady()).toBe(true));
    expect(screen.getByText("Library synced")).toBeTruthy();
  });

  it("moves on by itself after a pairing made here, but not when coming back to a paired phone", async () => {
    const onContinue = vi.fn();
    sync.paired.mockResolvedValue([phone]);
    render(FirstRunSyncStep, { props: { profileId: "main", advanceWhenReady: true, onContinue } });
    await waitFor(() => expect(continueReady()).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(onContinue).not.toHaveBeenCalled();
    cleanup();

    sync.paired.mockResolvedValue([]);
    render(FirstRunSyncStep, { props: { profileId: "main", advanceWhenReady: true, onContinue } });
    await screen.findByText("OFFICE-PC");
    sync.paired.mockResolvedValue([phone]);
    sync.pairingListener?.({ profileId: "main", status: "approved", claimedDeviceName: "Galaxy S23", claimedPlatform: "android", claimedDeviceId: "phone-1", bootstrapBundle: "{}" });
    await waitFor(() => expect(onContinue).toHaveBeenCalledOnce(), { timeout: 4000 });
  }, 15_000);

  it("does not put another paired device in the place of the one whose sync was cancelled", async () => {
    const tablet = { ...phone, deviceId: "tablet-1", deviceName: "Galaxy Tab" };
    sync.progress.mockResolvedValue({ pendingProjections: 12, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 5 });
    sync.paired.mockResolvedValue([phone, tablet]);
    render(FirstRunSyncStep, { props: { profileId: "main" } });
    await waitFor(() => expect(screen.getByText("Importing")).toBeTruthy());

    sync.paired.mockResolvedValue([tablet]);
    await fireEvent.click(screen.getByRole("button", { name: "Cancel sync" }));
    expect(await screen.findByText("OFFICE-PC")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByText("Syncing with Galaxy Tab")).toBeNull();
    expect(screen.getByText("Sync cancelled. What already arrived stays in your library.")).toBeTruthy();
  });

  it("notices a phone that pairs while the step is searching the network", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      sync.paired.mockResolvedValue([]);
      render(FirstRunSyncStep, { props: { profileId: "main" } });
      await screen.findByText("OFFICE-PC");

      sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
      await vi.advanceTimersByTimeAsync(4000);

      await waitFor(() => expect(continueReady()).toBe(true));
      expect(screen.getByText("Galaxy S23")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits until synced comics are imported, leaving tracker logins connecting in the background", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      sync.progress.mockResolvedValue({ pendingProjections: 12, pendingTrackerLogins: 2, pendingDetails: 0 });
      sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
      render(FirstRunSyncStep, { props: { profileId: "main" } });

      await waitFor(() => expect(screen.getByText("Importing")).toBeTruthy());
      expect(document.querySelector('[data-scope="trackers"]')?.getAttribute("data-state")).toBe("connecting");
      expect(continueReady()).toBe(false);

      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 1, pendingDetails: 0 });
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(continueReady()).toBe(true));
      expect(document.querySelector('[data-scope="trackers"]')?.getAttribute("data-state")).toBe("connecting");
      expect(screen.getByText("Connecting · continues in background")).toBeTruthy();

      // Polling goes on after the step is ready, so the row settles once the logins sign in.
      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0 });
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(document.querySelector('[data-scope="trackers"]')?.getAttribute("data-state")).toBe("ready"));
      expect(screen.getByText("Library synced")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits until a paired phone has uploaded what it still had to send", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: null });
      sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
      render(FirstRunSyncStep, { props: { profileId: "main" } });

      await waitFor(() => expect(screen.getByText("Syncing with Galaxy S23")).toBeTruthy());
      expect(screen.queryByText("Galaxy S23")).toBeNull();
      await vi.advanceTimersByTimeAsync(2000);
      expect(document.querySelector('[data-scope="comics"]')?.getAttribute("data-state")).toBe("syncing");
      expect(document.querySelector('[data-scope="trackers"]')?.getAttribute("data-state")).toBe("syncing");
      expect(continueReady()).toBe(false);

      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 37 });
      await vi.advanceTimersByTimeAsync(2000);
      expect(continueReady()).toBe(false);

      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 0 });
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(continueReady()).toBe(true));
      expect(document.querySelector('[data-scope="trackers"]')?.getAttribute("data-state")).toBe("ready");
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets the user go on once a phone has sent its library, while reading state keeps uploading", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: null, pendingLibraryUploads: 12 });
      sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
      render(FirstRunSyncStep, { props: { profileId: "main" } });

      await waitFor(() => expect(screen.getByText("Syncing with Galaxy S23")).toBeTruthy());
      expect(screen.queryByText("Galaxy S23")).toBeNull();
      await vi.advanceTimersByTimeAsync(2000);
      expect(continueReady()).toBe(false);

      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 18_000, pendingLibraryUploads: 0 });
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(continueReady()).toBe(true));
      expect(document.querySelector('[data-scope="comics"]')?.getAttribute("data-state")).toBe("background");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not hold the step for details and chapters still arriving from sources", async () => {
    sync.progress.mockResolvedValue({ pendingProjections: 0, pendingTrackerLogins: 0, pendingDetails: 40 });
    sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
    render(FirstRunSyncStep, { props: { profileId: "main" } });

    await waitFor(() => expect(continueReady()).toBe(true));
    expect(await screen.findByText("Finishing in background")).toBeTruthy();
    expect(sync.background).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(sync.background).toHaveBeenCalledWith({ profileId: "main", waitForUploads: true, waitForReplication: false, peerDeviceId: "phone-1", sessionKey: null });
  });

  it("never blocks Continue and offers to let a running sync finish in the background", async () => {
    sync.progress.mockResolvedValue({ pendingProjections: 12, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 5 });
    sync.paired.mockResolvedValue([phone]);
    const onReadyChange = vi.fn();
    const onContinue = vi.fn();
    render(FirstRunSyncStep, { props: { profileId: "main", onReadyChange, onContinue, onSkip: vi.fn() } });

    await waitFor(() => expect(screen.getByText("Importing")).toBeTruthy());
    const button = screen.getByRole("button", { name: "Continue" });
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("button", { name: "Do later" })).toBeNull();

    await fireEvent.click(button);
    expect(onContinue).not.toHaveBeenCalled();
    expect(await screen.findByText("Sync is still running")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Wait here" }));
    expect(screen.queryByText("Sync is still running")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await fireEvent.click(await screen.findByRole("button", { name: "Continue in background" }));
    expect(sync.background).toHaveBeenCalledWith({ profileId: "main", waitForUploads: true, waitForReplication: false, peerDeviceId: "phone-1", sessionKey: null });
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("goes back to choosing a device when the phone forgets this computer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      sync.progress.mockResolvedValue({ pendingProjections: 12, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 5 });
      sync.paired.mockResolvedValue([phone]);
      render(FirstRunSyncStep, { props: { profileId: "main" } });
      await waitFor(() => expect(screen.getByText("Importing")).toBeTruthy());

      sync.paired.mockResolvedValue([]);
      await vi.advanceTimersByTimeAsync(7000);

      expect(await screen.findByText("Galaxy S23 stopped syncing with this computer. What already arrived stays in your library.")).toBeTruthy();
      expect(await screen.findByText("OFFICE-PC")).toBeTruthy();
      expect(continueReady()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not read a phone that just paired as gone before it is listed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      sync.progress.mockResolvedValue({ pendingProjections: 12, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 5 });
      render(FirstRunSyncStep, { props: { profileId: "main" } });
      await screen.findByText("OFFICE-PC");
      sync.pairingListener?.({ profileId: "main", sessionId: "host-1", status: "approved", claimedDeviceId: "phone-1", claimedDeviceName: "Galaxy S23", claimedPlatform: "android", bootstrapBundle: "{}" });
      await waitFor(() => expect(screen.getByText("Importing")).toBeTruthy());

      await vi.advanceTimersByTimeAsync(10_000);
      expect(screen.getByText("Importing")).toBeTruthy();
      expect(screen.queryByText(/stopped syncing/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels the sync with a phone and goes back to choosing a device", async () => {
    sync.progress.mockResolvedValue({ pendingProjections: 12, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 5 });
    sync.paired.mockResolvedValue([phone]);
    render(FirstRunSyncStep, { props: { profileId: "main" } });
    await waitFor(() => expect(screen.getByText("Importing")).toBeTruthy());

    sync.cancel.mockRejectedValueOnce(new Error("offline"));
    await fireEvent.click(screen.getByRole("button", { name: "Cancel sync" }));
    expect(await screen.findByText(/Try again, or remove the device/)).toBeTruthy();

    sync.paired.mockResolvedValue([]);
    await fireEvent.click(screen.getByRole("button", { name: "Cancel sync" }));
    expect(sync.cancel).toHaveBeenLastCalledWith({ peerDeviceId: "phone-1", sessionKey: null });
    expect(await screen.findByText("Sync cancelled. What already arrived stays in your library.")).toBeTruthy();
    expect(await screen.findByText("OFFICE-PC")).toBeTruthy();
  });

  it("shows the kinds that arrived from another computer as synced, and only the rest as nothing to sync", async () => {
    sync.refresh.mockResolvedValue({ comics: 247, books: 0, novels: 3 });
    sync.replication.mockResolvedValue({ localProfileId: "main", activeSessionKey: "session-1", replicationStatus: "live", remoteBootstrapGeneration: 1, paused: false, lastError: null });
    const { container } = render(FirstRunSyncStep, { props: { profileId: "main" } });
    await waitFor(() => expect(continueReady()).toBe(true));
    const state = (scope: string) => container.querySelector(`[data-scope="${scope}"]`)?.getAttribute("data-state");
    expect([state("comics"), state("books"), state("novels")]).toEqual(["ready", "empty", "ready"]);
  });

  it("keeps another computer's comics as importing until they are in this library", async () => {
    let arrived = () => {};
    sync.bringComics.mockReturnValue(new Promise<void>((resolve) => { arrived = resolve; }));
    sync.refresh.mockResolvedValueOnce({ comics: 0, books: 0, novels: 3 }).mockResolvedValue({ comics: 4, books: 0, novels: 3 });
    sync.replication.mockResolvedValue({ localProfileId: "main", activeSessionKey: "session-1", replicationStatus: "live", remoteBootstrapGeneration: 1, paused: false, lastError: null });
    const { container } = render(FirstRunSyncStep, { props: { profileId: "main" } });
    const state = (scope: string) => container.querySelector(`[data-scope="${scope}"]`)?.getAttribute("data-state");
    await waitFor(() => expect([state("comics"), state("novels")]).toEqual(["importing", "ready"]));
    expect(continueReady()).toBe(false);

    arrived();
    await waitFor(() => expect(continueReady()).toBe(true));
    expect(state("comics")).toBe("ready");
  });

  it("cancels a sync with another computer by disconnecting its session", async () => {
    render(FirstRunSyncStep, { props: { profileId: "main" } });
    await choosePin("123456");
    await screen.findByText("Approve on OFFICE-PC");
    sync.replicationListener?.({ localProfileId: "main", activeSessionKey: "session-1", replicationStatus: "replaying", paused: false, lastError: null });

    await fireEvent.click(await screen.findByRole("button", { name: "Cancel sync" }));
    expect(sync.cancel).toHaveBeenCalledWith({ peerDeviceId: null, sessionKey: "session-1" });
    expect(await screen.findByText("Sync cancelled. What already arrived stays in your library.")).toBeTruthy();
  });

  it("follows a sync with another computer until its replication is live", async () => {
    const onContinue = vi.fn();
    render(FirstRunSyncStep, { props: { profileId: "main", onContinue } });
    await choosePin("123456");
    await screen.findByText("Approve on OFFICE-PC");

    await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await fireEvent.click(await screen.findByRole("button", { name: "Continue in background" }));
    expect(sync.background).toHaveBeenCalledWith({ profileId: "main", waitForUploads: false, waitForReplication: true, peerDeviceId: null, sessionKey: null });
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("carries on without sync when nothing is paired yet", async () => {
    const onSkip = vi.fn();
    const onContinue = vi.fn();
    render(FirstRunSyncStep, { props: { profileId: "main", onSkip, onContinue } });
    await screen.findByText("OFFICE-PC");

    await fireEvent.click(screen.getByRole("button", { name: "Do this later" }));
    expect(onSkip).toHaveBeenCalledOnce();
    expect(onContinue).not.toHaveBeenCalled();
    expect(sync.background).not.toHaveBeenCalled();
  });

  it("waits for the synced library only, leaving chapter progress to land in the background", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      sync.progress.mockResolvedValue({ pendingProjections: 28_400, pendingCatalogProjections: 9, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 0 });
      sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
      render(FirstRunSyncStep, { props: { profileId: "main" } });

      await waitFor(() => expect(screen.getByText("Importing")).toBeTruthy());
      expect(continueReady()).toBe(false);

      sync.progress.mockResolvedValue({ pendingProjections: 28_391, pendingCatalogProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 0 });
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(continueReady()).toBe(true));
      expect(document.querySelector('[data-scope="comics"]')?.getAttribute("data-state")).toBe("background");

      sync.progress.mockResolvedValue({ pendingProjections: 0, pendingCatalogProjections: 0, pendingTrackerLogins: 0, pendingDetails: 0, pendingUploads: 0 });
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(document.querySelector('[data-scope="comics"]')?.getAttribute("data-state")).toBe("ready"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not wait on a Core that cannot report its progress", async () => {
    sync.progress.mockResolvedValue(null);
    sync.paired.mockResolvedValue([{ deviceId: "phone-1", deviceName: "Galaxy S23", platform: "android", profileId: "main", grantedScopes: [], inactive: false }]);
    render(FirstRunSyncStep, { props: { profileId: "main" } });

    await waitFor(() => expect(continueReady()).toBe(true));
  });

  it("keeps the user on the code with a clear message when the PIN does not match", async () => {
    sync.resolve.mockRejectedValue("SYNC_PIN_NOT_FOUND");
    render(FirstRunSyncStep, { props: { profileId: "main" } });

    await choosePin("000000");

    expect(await screen.findByText("That code doesn't match. Check it on the other device.")).toBeTruthy();
    expect(sync.connect).not.toHaveBeenCalled();
    expect(screen.getByText("Enter the code from OFFICE-PC")).toBeTruthy();

    // The right code can be typed at once: each digit is selected when its turn comes, so it is replaced.
    const slots = screen.getAllByLabelText(/^Digit \d+$/) as HTMLInputElement[];
    await waitFor(() => expect(document.activeElement).toBe(slots[0]));
    expect([slots[0].selectionStart, slots[0].selectionEnd]).toEqual([0, 1]);
    await fireEvent.input(slots[0], { target: { value: "3" } });
    expect(document.activeElement).toBe(slots[1]);
    expect([slots[1].selectionStart, slots[1].selectionEnd]).toEqual([0, 1]);
  });

  it("explains a declined request and lets the user enter a new code", async () => {
    render(FirstRunSyncStep, { props: { profileId: "main" } });
    await choosePin("123456");
    await screen.findByText("Approve on OFFICE-PC");

    sync.pairingListener?.(connectState("rejected"));

    expect(await screen.findByText("OFFICE-PC declined the request")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Enter the code from OFFICE-PC")).toBeTruthy();
    const inputs = screen.queryAllByLabelText(/^Digit \d+$/);
    expect(inputs.length).toBe(6);
    expect(inputs.every((input) => (input as HTMLInputElement).value === "")).toBe(true);
  });
});
