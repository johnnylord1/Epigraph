import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

let pairingStatusListener: ((payload: unknown) => void) | null = null;
let desktopStateListener: ((payload: unknown) => void) | null = null;
let replicationStateListener: ((payload: unknown) => void) | null = null;
vi.mock("../../lib/setup/firstRunSyncReadiness", async importOriginal => ({
  ...await importOriginal<typeof import("../../lib/setup/firstRunSyncReadiness")>(),
  refreshFirstRunSyncLibrary: vi.fn(async () => {}),
}));

const hostState = {
  profileId: "main",
  sessionId: "pairing-1",
  pairingCode: "EPIGRAPH42",
  syncdBaseUrl: "https://127.0.0.1:4877",
  localControlUrl: "http://127.0.0.1:4878",
  advertisedBaseUrl: "https://192.168.1.20:4877",
  tlsCertSha256: "sha256-test",
  expiresAtMs: Date.now() + 60_000,
  status: "pending" as const,
  claimedDeviceId: null,
  requestedScopes: ["comics:profile:main", "novels:profile:main", "books:global"],
  bootstrapBundle: JSON.stringify({ pairingSessionId: "pairing-1" }),
  hostReady: true,
  error: null,
};

vi.mock("../../store/state.svelte", async () => {
  const { SvelteMap } = await import("svelte/reactivity");
  const target = new SvelteMap([["server", "fixture"]]);
  return { addToast: vi.fn(), store: {
    get runtimeServerUrl() { return target.get("server") ?? ""; },
    set runtimeServerUrl(value: string) { target.set("server", value); },
    runtimeResolvedLocalProfileId: "main", settings: { defaultLocalProfileId: "main" },
    openSearchSources: vi.fn(),
    openSearchPalette: vi.fn(),
  } };
});

vi.mock("../../lib/syncdQr", () => ({
  buildSyncdQrDataUrl: vi.fn(async () => "data:image/png;base64,qr"),
  decodeSyncdQrDataUrl: vi.fn(async () => hostState.bootstrapBundle),
  decodeSyncdQrFile: vi.fn(async () => hostState.bootstrapBundle),
}));

vi.mock("../../lib/syncdDesktop", () => ({
  listenSyncdDesktopState: vi.fn(async (listener: (payload: unknown) => void) => {
    desktopStateListener = listener;
    return () => {};
  }),
  listenSyncdPairingStatus: vi.fn(async (listener: (payload: unknown) => void) => {
    pairingStatusListener = listener;
    return () => {};
  }),
  listenSyncdReconnectStatus: vi.fn(async () => () => {}),
  listenSyncdReplicationState: vi.fn(async (listener: (payload: unknown) => void) => {
    replicationStateListener = listener;
    return () => {};
  }),
  syncdConnectWithBootstrap: vi.fn(),
  syncdResolvePairingPin: vi.fn(),
  syncdDisconnectPersistedSession: vi.fn(),
  syncdForceReplicationReconnect: vi.fn(),
  syncdGetActiveHostPairing: vi.fn(async () => null),
  syncdGetRuntimeIdentity: vi.fn(async () => ({ pid: 100, serverId: "server-a", deviceName: "Jhow's desktop" })),
  syncdGetReplicationState: vi.fn(async () => ({
    localProfileId: "main",
    activeSessionKey: null,
    replicationStatus: "idle",
    paused: false,
    lastAppliedScopes: [],
  })),
  syncdGetSyncProgressIfRunning: vi.fn(async () => null),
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
  syncdHostDecidePairing: vi.fn(async (_sessionId: string, decision: "approve" | "reject") => ({
    ...hostState,
    status: decision === "approve" ? "approved" : "rejected",
  })),
  syncdForgetPersistedSession: vi.fn(),
  syncdListDiscoveryCandidates: vi.fn(async () => []),
  syncdListPairedDevices: vi.fn(async () => []),
  syncdPauseReplication: vi.fn(),
  syncdResumeReplication: vi.fn(),
  syncdRevalidateSession: vi.fn(),
  syncdRevalidatePersistedSyncSessions: vi.fn(async () => []),
  syncdSetActiveReplicationSession: vi.fn(),
  syncdRevokePairedDevice: vi.fn(),
  syncdStartHostPairing: vi.fn(async () => hostState),
  syncdUpdatePairedDeviceGrantedScopes: vi.fn(),
}));

import SyncdConnectionPanel from "./SyncdConnectionPanel.svelte";
import { addToast, store } from "../../store/state.svelte";
import { refreshFirstRunSyncLibrary } from "../../lib/setup/firstRunSyncReadiness";
import {
  listenSyncdDesktopState,
  listenSyncdPairingStatus,
  syncdConnectWithBootstrap,
  syncdListDiscoveryCandidates,
  syncdResolvePairingPin,
  syncdDisconnectPersistedSession,
  syncdGetActiveHostPairing,
  syncdGetRuntimeIdentity,
  syncdGetReplicationState,
  syncdGetSessionCatalog,
  syncdHostDecidePairing,
  syncdListPairedDevices,
  syncdPauseReplication,
  syncdRevokePairedDevice,
  syncdStartHostPairing,
  syncdUpdatePairedDeviceGrantedScopes,
} from "../../lib/syncdDesktop";
import type { SyncdReplicationSnapshot } from "../../lib/syncdDesktop";

const nothingHeld = { comics: 0, books: 0, novels: 0 };

describe("SyncdConnectionPanel", () => {
  beforeEach(() => {
    pairingStatusListener = null;
    desktopStateListener = null;
    vi.clearAllMocks();
    store.runtimeServerUrl = "fixture";
    replicationStateListener = null;
    vi.mocked(refreshFirstRunSyncLibrary).mockReset().mockResolvedValue(nothingHeld);
    vi.mocked(syncdGetReplicationState).mockResolvedValue({ localProfileId: "main", activeSessionKey: null, replicationStatus: "idle", paused: false, lastAppliedScopes: [] });
    vi.mocked(syncdGetSessionCatalog).mockResolvedValue({ localProfileId: "main", activeSessionKey: null, replication: { localProfileId: "main", activeSessionKey: null, replicationStatus: "idle", paused: false, lastAppliedScopes: [] }, sessions: [] });
    vi.mocked(syncdGetActiveHostPairing).mockResolvedValue(null);
    vi.mocked(syncdGetRuntimeIdentity).mockResolvedValue({ pid: 100, serverId: "server-a", deviceName: "Jhow's desktop" });
    vi.mocked(syncdHostDecidePairing).mockImplementation(async (_sessionId, decision) => ({
      ...hostState,
      status: decision === "approve" ? "approved" : "rejected",
    }));
    vi.mocked(syncdListPairedDevices).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  test("joins a nearby desktop from the live QR, handles an invalid PIN and retries after rejection", async () => {
    const origin = "https://example.invalid";
    vi.mocked(syncdListDiscoveryCandidates).mockResolvedValueOnce([]).mockResolvedValueOnce([{
      instanceName: "studio", deviceName: "Studio", effectiveOrigin: origin, discoveryOrigin: origin,
      serverId: "desktop", effectiveSource: "advertised-endpoint", tlsCertSha256: "test",
      supportsBootstrapSessionCreate: true, supportsBootstrapSessionFetch: true,
      supportsLivePairingStatus: true, fallbackOrigins: [],
    }]);
    vi.mocked(syncdResolvePairingPin).mockRejectedValueOnce(new Error("SYNC_PIN_INVALID")).mockResolvedValueOnce("bundle");
    const state = { localProfileId: "main", remoteProfileId: "studio", remoteOrigin: origin, sessionId: "other",
      attemptedOrigin: origin, tlsCertSha256: "test", verificationCode: "418207", localDeviceName: "Home", fallbackOrigins: [], status: "claimed" as const };
    vi.mocked(syncdConnectWithBootstrap).mockResolvedValueOnce(state);
    render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "Main", autoStartHost: true } });
    await fireEvent.click(await screen.findByRole("button", { name: "Join it" }));
    await fireEvent.click(await screen.findByRole("button", { name: /Studio/ }));
    const field = await screen.findByRole("textbox", { name: "Pairing code" });
    const submit = screen.getByRole("button", { name: "Join" }) as HTMLButtonElement;
    await fireEvent.input(field, { target: { value: "123" } });
    expect(submit.disabled).toBe(true);
    await fireEvent.input(field, { target: { value: "123 456" } });
    await fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(syncdConnectWithBootstrap).not.toHaveBeenCalled();
    await fireEvent.input(field, { target: { value: "123 789" } });
    await fireEvent.click(submit);
    expect(await screen.findByText("Waiting for approval…")).toBeTruthy();
    expect(screen.getByText("418 207")).toBeTruthy();
    expect(syncdResolvePairingPin).toHaveBeenLastCalledWith({ origin, tlsCertSha256: "test", fallbackOrigins: [], pin: "123789" });
    expect(syncdConnectWithBootstrap).toHaveBeenCalledWith({ localProfileId: "main", bootstrapBundle: "bundle", manualOrigin: origin });
    await act(() => pairingStatusListener?.({ ...state, status: "rejected" }));
    await fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect((await screen.findByRole("textbox") as HTMLInputElement).value).toBe("");
  });

  test("opens as a focused pairing flow and keeps technical content behind Details and advanced connection options", async () => {
    const onClose = vi.fn();
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile", onClose },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(within(dialog).getByTestId("syncd-pairing-view").hidden).toBe(false);
    expect(within(dialog).getByTestId("syncd-details-view").hidden).toBe(true);
    expect(within(dialog).queryByTestId("syncd-options-view")).toBeNull();
    expect(within(dialog).getByText("Pair a device")).toBeTruthy();

    await fireEvent.click(within(dialog).getByTestId("syncd-modal-details"));
    expect(within(dialog).getByTestId("syncd-details-view").hidden).toBe(false);
    expect(within(dialog).getAllByText("Connection details").length).toBeGreaterThan(0);

    const modalBody = dialog.querySelector<HTMLElement>(".syncd-modal__body");
    expect(modalBody).not.toBeNull();
    modalBody!.scrollTop = 240;
    await fireEvent.click(within(dialog).getByTestId("syncd-modal-pairing"));
    await fireEvent.click(within(dialog).getByRole("button", { name: "Load QR image" }));
    await fireEvent.click(within(dialog).getByTestId("syncd-modal-options"));
    expect(modalBody!.scrollTop).toBe(0);
    expect(within(dialog).getByTestId("syncd-options-view")).toBeTruthy();
    expect(within(dialog).getByTestId("syncd-bootstrap-bundle-input")).toBeTruthy();

    await fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("updates the live pairing view when the native listener reports a claim", async () => {
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(within(dialog).getByTestId("syncd-host-status-live").textContent).toContain("Pending"));
    expect(within(dialog).getByTestId("syncd-host-status-live").getAttribute("data-status")).toBe("pending");

    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({
        ...hostState,
        status: "claimed",
        claimedDeviceId: "desktop-2",
        claimedDeviceName: "DESK-2",
        claimedPlatform: "desktop",
        verificationCode: "418207",
      });
    });

    expect(within(dialog).getAllByText("DESK-2 wants to pair").length).toBeGreaterThan(0);
    expect(within(dialog).getByTestId("syncd-host-verification").textContent).toContain("418 207");
    expect(within(dialog).getByText("Approve only if the other computer shows the same code.")).toBeTruthy();
    expect(within(dialog).getByTestId("syncd-host-status-live").getAttribute("data-status")).toBe("claimed");
    expect(within(dialog).getByTestId("syncd-host-approve").textContent).toContain("Pair");
    expect(within(dialog).getByTestId("syncd-host-reject").textContent).toContain("Deny");
  });

  test.each([
    ["android", "Google sdk_gphone64_x86_64 wants to pair", "Approve only if the phone shows the same code."],
    [null, "Google sdk_gphone64_x86_64 wants to pair", "Approve only if the other device shows the same code."],
  ])("names a %s claimant without calling it a desktop", async (claimedPlatform, title, hint) => {
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({
        ...hostState,
        status: "claimed",
        claimedDeviceId: "android-1",
        claimedDeviceName: "Google sdk_gphone64_x86_64",
        claimedPlatform,
      });
    });

    expect(within(dialog).getAllByText(title).length).toBeGreaterThan(0);
    expect(within(dialog).getByText(hint)).toBeTruthy();
    expect(within(dialog).queryByText("Approve only if the other computer shows the same code.")).toBeNull();
  });

  test("keeps Pair disabled until the claim's code arrives", async () => {
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({ ...hostState, status: "claimed", claimedDeviceId: "desktop-2" });
    });
    expect(within(dialog).getByTestId("syncd-host-approve").hasAttribute("disabled")).toBe(true);
    expect(within(dialog).getByTestId("syncd-host-reject").hasAttribute("disabled")).toBe(false);

    await act(async () => {
      pairingStatusListener?.({ ...hostState, status: "claimed", claimedDeviceId: "desktop-2", verificationCode: "093514" });
    });
    expect(within(dialog).getByTestId("syncd-host-verification").textContent).toContain("093 514");
    expect(within(dialog).getByTestId("syncd-host-approve").hasAttribute("disabled")).toBe(false);
  });

  test("refetches the active host after a pairing decision", async () => {
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({
        ...hostState,
        status: "claimed",
        claimedDeviceId: "desktop-2",
        verificationCode: "418207",
      });
    });

    vi.mocked(syncdGetActiveHostPairing).mockResolvedValue({
      ...hostState,
      status: "approved",
      claimedDeviceId: "desktop-2",
    });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-approve"));

    await waitFor(() => {
      expect(syncdHostDecidePairing).toHaveBeenCalledWith("pairing-1", "approve");
      expect(syncdGetActiveHostPairing).toHaveBeenCalledTimes(2);
      // The approved code is spent, so the panel drops it and offers a fresh pairing.
      expect(within(dialog).queryByTestId("syncd-host-pin")).toBeNull();
      expect(within(dialog).getByTestId("syncd-host-start")).toBeTruthy();
    });
  });

  test("reconnects native event listeners when the daemon identity changes", async () => {
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });

    await screen.findByRole("dialog", { name: "Device pairing" });
    await waitFor(() => {
      expect(listenSyncdDesktopState).toHaveBeenCalledTimes(1);
      expect(listenSyncdPairingStatus).toHaveBeenCalledTimes(1);
      expect(desktopStateListener).not.toBeNull();
    });

    await act(async () => {
      desktopStateListener?.({
        host: null,
        connect: null,
        runtimeIdentity: { pid: 101, serverId: "server-b", deviceName: "Studio PC" },
      });
    });

    await waitFor(() => {
      expect(listenSyncdDesktopState).toHaveBeenCalledTimes(2);
      expect(listenSyncdPairingStatus).toHaveBeenCalledTimes(2);
      expect(syncdGetActiveHostPairing).toHaveBeenCalledTimes(2);
    });
  });

  test("identifies both desktops in the connected state", async () => {
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await waitFor(() => expect(desktopStateListener).not.toBeNull());
    await act(async () => {
      desktopStateListener?.({
        host: null,
        connect: {
          status: "connected",
          remoteOrigin: "https://192.168.1.20:4777",
          claimedDeviceId: "studio-pc",
          localDeviceName: "Jhow's Desktop",
          remoteDeviceName: "Studio PC",
        },
        runtimeIdentity: { pid: 101, serverId: "server-b", deviceName: "Jhow's Desktop" },
      });
    });

    expect(within(dialog).getAllByText("Jhow's Desktop").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("Studio PC").length).toBeGreaterThan(0);
  });

  test("embeds in its host but pairing alone does not complete initial synchronization", async () => {
    const onReadyChange = vi.fn();
    const onClose = vi.fn();
    const host = document.createElement("section");
    document.body.appendChild(host);
    render(SyncdConnectionPanel, {
      target: host,
      props: {
        profileId: "main",
        scopeLabel: "First run",
        presentation: "embedded",
        onReadyChange,
        onClose,
      },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    expect(host.contains(dialog)).toBe(true);
    expect(dialog.closest(".syncd-modal-backdrop")?.classList.contains("syncd-modal-backdrop--embedded")).toBe(true);
    expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();
    await fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(false));

    await waitFor(() => expect(desktopStateListener).not.toBeNull());
    await act(async () => {
      desktopStateListener?.({
        host: null,
        connect: { status: "connected", remoteOrigin: "https://192.168.1.20:4777" },
        runtimeIdentity: { pid: 101, serverId: "server-b", deviceName: "Studio PC" },
      });
    });
    await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(false));
  });

  test.each(["idle", "connecting", "replaying", "paused", "offline", "degraded", "needs_reauth"] as const)("does not finish setup with an active session that is %s", async (replicationStatus) => {
    const replication = { localProfileId: "main", activeSessionKey: "paired-session", replicationStatus, paused: replicationStatus === "paused", lastAppliedScopes: [] };
    vi.mocked(syncdGetReplicationState).mockResolvedValue(replication);
    vi.mocked(syncdGetSessionCatalog).mockResolvedValue({ localProfileId: "main", activeSessionKey: "paired-session", replication, sessions: [] });
    const onReadyChange = vi.fn();
    render(SyncdConnectionPanel, { profileId: "main", scopeLabel: "First run", presentation: "embedded", onReadyChange });
    await waitFor(() => expect(syncdGetSessionCatalog).toHaveBeenCalled());
    await act(async () => {});
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
    expect(onReadyChange).not.toHaveBeenCalledWith(true);
  });

  test("offers Disconnect as the one way to remove the active session", async () => {
    const replication = { localProfileId: "main", activeSessionKey: "remote", replicationStatus: "live" as const, paused: false, lastAppliedScopes: [] };
    const session = {
      sessionKey: "remote",
      localProfileId: "main",
      remoteServerId: "server-b",
      remoteProfileId: "main",
      canonicalOrigin: "https://desktop-b.invalid:4787",
      fallbackOrigins: [],
      tlsCertSha256: "abc",
      accessToken: "test-only",
      lastDiscoverySource: "manual-endpoint" as const,
      lastKnownStatus: "connected" as const,
      isActiveForSync: true,
      actions: { canSetActive: false, canPause: true, canResume: false, canRevalidate: true, canDisconnect: true, canForget: false },
    };
    vi.mocked(syncdGetReplicationState).mockResolvedValue(replication);
    vi.mocked(syncdGetSessionCatalog).mockResolvedValue({ localProfileId: "main", activeSessionKey: "remote", replication, sessions: [session] });
    vi.mocked(syncdDisconnectPersistedSession).mockResolvedValue(undefined as never);
    render(SyncdConnectionPanel, { profileId: "main", scopeLabel: "Settings" });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await waitFor(() => expect(within(dialog).getByTestId("syncd-persisted-session-item")).toBeTruthy());
    await fireEvent.click(within(dialog).getByTestId("syncd-modal-details"));

    // The backend refuses to forget the active session, so a Forget button here could only ever fail.
    expect(within(dialog).queryByRole("button", { name: "Forget" })).toBeNull();
    await fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(syncdDisconnectPersistedSession).toHaveBeenCalledWith("remote"));
  });

  test("waits for library hydration and ignores detached results", async () => {
    const onReadyChange = vi.fn();
    const live: SyncdReplicationSnapshot = { localProfileId: "main", activeSessionKey: "remote", replicationStatus: "live", remoteBootstrapGeneration: 1, paused: false, lastAppliedScopes: [] };
    let resolveRefresh!: () => void;
    vi.mocked(refreshFirstRunSyncLibrary).mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = () => resolve(nothingHeld); }));
    // Keep follow-up reads consistent with the newest event.
    let snapshot: SyncdReplicationSnapshot = { ...live, replicationStatus: "replaying" };
    vi.mocked(syncdGetReplicationState).mockImplementation(async () => snapshot);
    vi.mocked(syncdGetSessionCatalog).mockImplementation(async () => ({ localProfileId: "main", activeSessionKey: "remote", replication: snapshot, sessions: [] }));
    render(SyncdConnectionPanel, { profileId: "main", scopeLabel: "First run", presentation: "embedded", onReadyChange });
    await waitFor(() => expect(replicationStateListener).not.toBeNull());
    await act(async () => { snapshot = live; replicationStateListener?.(snapshot); });
    await waitFor(() => expect(refreshFirstRunSyncLibrary).toHaveBeenCalledTimes(1));
    expect(within(screen.getByRole("dialog")).getByTestId("syncd-initial-sync-status").dataset.phase).toBe("loading");
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
    // Loss of readiness fences completion from an earlier refresh.
    await act(async () => { snapshot = { ...live, paused: true }; replicationStateListener?.(snapshot); });
    await act(async () => resolveRefresh());
    expect(onReadyChange).not.toHaveBeenCalledWith(true);
    expect(refreshFirstRunSyncLibrary).toHaveBeenCalledTimes(1);
  });

  test("publishes ready after the mounted hydration attempt resolves", async () => {
    const onReadyChange = vi.fn();
    const live = { localProfileId: "main", activeSessionKey: "remote", replicationStatus: "live" as const, remoteBootstrapGeneration: 1, paused: false, lastAppliedScopes: [] };
    let resolveRefresh!: () => void;
    vi.mocked(refreshFirstRunSyncLibrary).mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = () => resolve(nothingHeld); }));
    vi.mocked(syncdGetReplicationState).mockResolvedValue(live);
    vi.mocked(syncdGetSessionCatalog).mockResolvedValue({ localProfileId: "main", activeSessionKey: "remote", replication: live, sessions: [] });
    render(SyncdConnectionPanel, { profileId: "main", scopeLabel: "First run", presentation: "embedded", onReadyChange });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await waitFor(() => expect(refreshFirstRunSyncLibrary).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByTestId("syncd-initial-sync-status").dataset.phase).toBe("loading");

    await act(async () => resolveRefresh());

    await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(true));
    expect(within(dialog).queryByTestId("syncd-initial-sync-status")).toBeNull();
  });

  test("keeps the active hydration attempt attached across an unrelated replication update", async () => {
    const onReadyChange = vi.fn();
    const live = { localProfileId: "main", activeSessionKey: "remote", replicationStatus: "live" as const, remoteBootstrapGeneration: 1, paused: false, lastAppliedScopes: [] };
    let resolveRefresh!: () => void;
    vi.mocked(refreshFirstRunSyncLibrary).mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = () => resolve(nothingHeld); }));
    vi.mocked(syncdGetReplicationState).mockResolvedValue(live);
    vi.mocked(syncdGetSessionCatalog).mockResolvedValue({ localProfileId: "main", activeSessionKey: "remote", replication: live, sessions: [] });
    render(SyncdConnectionPanel, { profileId: "main", scopeLabel: "First run", presentation: "embedded", onReadyChange });
    await waitFor(() => expect(refreshFirstRunSyncLibrary).toHaveBeenCalledTimes(1));

    await act(async () => {
      replicationStateListener?.({ ...live, novelsScopeCheckpoint: { scopeId: "novels:main", lastAppliedServerVersion: 2 } });
    });
    expect(refreshFirstRunSyncLibrary).toHaveBeenCalledTimes(1);

    await act(async () => resolveRefresh());
    await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(true));
  });

  test("keeps a failed initial hydration visible until the user retries", async () => {
    const onReadyChange = vi.fn();
    const live = { localProfileId: "main", activeSessionKey: "remote", replicationStatus: "live" as const, remoteBootstrapGeneration: 1, paused: false, lastAppliedScopes: [] };
    vi.mocked(syncdGetReplicationState).mockResolvedValue(live);
    vi.mocked(syncdGetSessionCatalog).mockResolvedValue({ localProfileId: "main", activeSessionKey: "remote", replication: live, sessions: [] });
    vi.mocked(refreshFirstRunSyncLibrary).mockRejectedValue(Error("private diagnostic"));
    render(SyncdConnectionPanel, { profileId: "main", scopeLabel: "First run", presentation: "embedded", onReadyChange });
    const error = await screen.findByTestId("syncd-initial-sync-error");
    expect(error.textContent).not.toContain("private diagnostic");
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
    vi.mocked(refreshFirstRunSyncLibrary).mockResolvedValue(nothingHeld);
    await fireEvent.click(within(error).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(true));
  });

  test.each([undefined, 0])("does not adopt persisted Live without a current bootstrap generation (%s)", async remoteBootstrapGeneration => {
    const replication = { localProfileId: "main", activeSessionKey: "remote", replicationStatus: "live" as const, remoteBootstrapGeneration, paused: false, lastAppliedScopes: [] };
    vi.mocked(syncdGetReplicationState).mockResolvedValue(replication);
    vi.mocked(syncdGetSessionCatalog).mockResolvedValue({ localProfileId: "main", activeSessionKey: "remote", replication, sessions: [] });
    const onReadyChange = vi.fn();
    render(SyncdConnectionPanel, { profileId: "main", scopeLabel: "First run", presentation: "embedded", onReadyChange });
    await waitFor(() => expect(syncdGetSessionCatalog).toHaveBeenCalled());
    await act(async () => {});
    expect(onReadyChange).not.toHaveBeenCalledWith(true);
    expect(refreshFirstRunSyncLibrary).not.toHaveBeenCalled();
  });

  test("allows the modal to close while a host decision is pending", async () => {
    const onClose = vi.fn();
    vi.mocked(syncdHostDecidePairing).mockImplementation(() => new Promise(() => {}));
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile", onClose },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({
        ...hostState,
        status: "claimed",
        claimedDeviceId: "desktop-2",
        verificationCode: "418207",
      });
    });

    await fireEvent.click(within(dialog).getByTestId("syncd-host-approve"));
    expect(within(dialog).getByTestId("syncd-host-approve").textContent).toContain("Pairing…");
    await fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("shows requested domains before approval and updates paired device permissions", async () => {
    const device = {
      deviceId: "android-1",
      deviceName: "Pixel",
      platform: "android" as const,
      profileId: "main",
      grantedScopes: ["comics:profile:main", "books:global"],
      lastSeenAtMs: Date.now(),
    };
    vi.mocked(syncdListPairedDevices).mockResolvedValue([device]);
    vi.mocked(syncdUpdatePairedDeviceGrantedScopes).mockImplementation(async (
      deviceId,
      profileId,
      grantedScopes,
    ) => ({ ...device, deviceId, profileId, grantedScopes }));

    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });
    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({
        ...hostState,
        status: "claimed",
        claimedDeviceId: "android-1",
      });
    });
    expect(within(dialog).getByTestId("syncd-requested-scopes").textContent).toContain("Comics");
    expect(within(dialog).getByTestId("syncd-requested-scopes").textContent).toContain("Books");

    await fireEvent.click(within(dialog).getByTestId("syncd-modal-details"));
    const permission = await within(dialog).findByTestId("syncd-paired-device-permission");
    const books = within(permission).getByRole("checkbox", { name: /Books/ });
    await fireEvent.click(books);

    await waitFor(() => {
      expect(syncdUpdatePairedDeviceGrantedScopes).toHaveBeenCalledWith(
        "android-1",
        "main",
        ["comics:profile:main"],
      );
    });
  });

  test("revokes a paired device only after the second click", async () => {
    vi.mocked(syncdListPairedDevices).mockResolvedValue([{
      deviceId: "android-1",
      deviceName: "Pixel",
      platform: "android" as const,
      profileId: "main",
      grantedScopes: ["comics:profile:main"],
      lastSeenAtMs: Date.now(),
    }]);
    vi.mocked(syncdRevokePairedDevice).mockResolvedValue(undefined);

    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });
    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({
        ...hostState,
        status: "claimed",
        claimedDeviceId: "android-1",
      });
    });
    await fireEvent.click(within(dialog).getByTestId("syncd-modal-details"));
    const revoke = await within(dialog).findByTestId("syncd-revoke-paired-device");

    await fireEvent.click(revoke);
    expect(syncdRevokePairedDevice).not.toHaveBeenCalled();
    await fireEvent.click(within(dialog).getByTestId("syncd-revoke-paired-device"));

    await waitFor(() => expect(syncdRevokePairedDevice).toHaveBeenCalledWith("android-1"));
    await waitFor(() => {
      expect(within(dialog).queryByTestId("syncd-revoke-paired-device")).toBeNull();
    });
  });

  test("releases the decision controls when the native decision times out", async () => {
    vi.mocked(syncdHostDecidePairing).mockImplementation(() => new Promise(() => {}));
    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile" },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-host-start"));
    await waitFor(() => expect(pairingStatusListener).not.toBeNull());
    await act(async () => {
      pairingStatusListener?.({
        ...hostState,
        status: "claimed",
        claimedDeviceId: "desktop-2",
        verificationCode: "418207",
      });
    });
    vi.mocked(syncdGetActiveHostPairing).mockResolvedValue({
      ...hostState,
      status: "claimed",
      claimedDeviceId: "desktop-2",
      verificationCode: "418207",
    });

    vi.useFakeTimers();
    await fireEvent.click(within(dialog).getByTestId("syncd-host-approve"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_001);
    });

    expect(within(dialog).getByTestId("syncd-host-approve").hasAttribute("disabled")).toBe(false);
    expect(within(dialog).getAllByText(/decision timed out/i).length).toBeGreaterThan(0);
  });

  test("renders a find button on each not-found work and opens comics source search", async () => {
    const onClose = vi.fn();
    const notFoundMod = await import("../../lib/syncdNotFoundWorks");
    vi.spyOn(notFoundMod, "loadNotFoundWorks").mockResolvedValue([
      {
        key: "src-1:work-1",
        title: "Missing Manga",
        sourceName: "MangaDex",
        changes: 2,
      },
    ]);

    render(SyncdConnectionPanel, {
      props: { profileId: "main", scopeLabel: "Main profile", onClose },
    });

    const dialog = await screen.findByRole("dialog", { name: "Device pairing" });
    await fireEvent.click(within(dialog).getByTestId("syncd-modal-details"));
    const findBtn = await within(dialog).findByTestId("syncd-not-found-work-find");
    await fireEvent.click(findBtn);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(store.openSearchSources).toHaveBeenCalledWith("browse");
    expect(store.openSearchPalette).toHaveBeenCalledWith("browse", "Missing Manga", { browseContentType: "manga" });
  });

  describe("Settings pairing dialog", () => {
    const origin = "https://192.0.2.9:4877";
    const studio = {
      instanceName: "studio", deviceName: "Studio", effectiveOrigin: origin, discoveryOrigin: origin,
      serverId: "desktop", effectiveSource: "advertised-endpoint" as const, tlsCertSha256: "studio-cert",
      supportsBootstrapSessionCreate: true, supportsBootstrapSessionFetch: true,
      supportsLivePairingStatus: true, fallbackOrigins: [],
    };
    const joinState = {
      localProfileId: "main", remoteProfileId: "studio", remoteOrigin: origin, sessionId: "join-1",
      attemptedOrigin: origin, tlsCertSha256: "studio-cert", localDeviceName: "Home", fallbackOrigins: [],
      status: "claimed" as const,
    };
    const claim = {
      ...hostState, status: "claimed" as const, verificationCode: "093514", claimedDeviceId: "android-2", claimedDeviceName: "Pixel 8", claimedPlatform: "android",
    };
    const olderPixel = {
      deviceId: "android-1", deviceName: "Pixel 8", platform: "android" as const, profileId: "main",
      grantedScopes: ["books:global"], lastSeenAtMs: Date.now(), inactive: false,
    };

    /* Each code the Core opens is a new session, as in the app. */
    beforeEach(() => {
      let session = 0;
      vi.mocked(syncdStartHostPairing).mockImplementation(async () => ({ ...hostState, sessionId: `pairing-${++session}` }));
      vi.mocked(syncdGetActiveHostPairing).mockImplementation(async () => null);
    });
    afterEach(() => {
      vi.mocked(syncdStartHostPairing).mockImplementation(async () => hostState);
    });

    async function openPairing() {
      const onClose = vi.fn();
      render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "Main", autoStartHost: true, onClose } });
      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(within(dialog).getByTestId("syncd-host-pin")).toBeTruthy());
      await waitFor(() => expect(pairingStatusListener).not.toBeNull());
      return { dialog, onClose };
    }

    async function openJoin() {
      vi.mocked(syncdListDiscoveryCandidates).mockResolvedValue([studio]);
      vi.mocked(syncdResolvePairingPin).mockResolvedValue("bundle");
      vi.mocked(syncdConnectWithBootstrap).mockResolvedValue(joinState);
      const view = await openPairing();
      await fireEvent.click(screen.getByRole("button", { name: "Join it" }));
      await fireEvent.click(await screen.findByRole("button", { name: /Studio/ }));
      await fireEvent.input(screen.getByRole("textbox", { name: "Pairing code" }), { target: { value: "123456" } });
      await fireEvent.click(screen.getByRole("button", { name: "Join" }));
      await screen.findByText("Waiting for approval…");
      return view;
    }

    test("shows the request code and waits for the user's answer", async () => {
      const { dialog, onClose } = await openPairing();
      await act(() => pairingStatusListener?.(claim));

      expect(within(dialog).getByText("Pixel 8 wants to pair")).toBeTruthy();
      expect(within(dialog).getByTestId("syncd-host-verification").textContent).toBe("093 514");
      expect(within(dialog).getByTestId("syncd-requested-scopes").textContent).toContain("Books");
      expect(document.activeElement).not.toBe(within(dialog).getByTestId("syncd-host-approve"));
      expect(syncdHostDecidePairing).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    test("Pair approves, confirms without a toast and then closes", async () => {
      const { dialog, onClose } = await openPairing();
      await act(() => pairingStatusListener?.(claim));
      vi.mocked(syncdHostDecidePairing).mockResolvedValue({ ...claim, status: "approved" });
      vi.useFakeTimers();
      await fireEvent.click(within(dialog).getByTestId("syncd-host-approve"));
      await act(() => vi.advanceTimersByTimeAsync(0));

      expect(syncdHostDecidePairing).toHaveBeenCalledWith("pairing-1", "approve");
      expect(within(dialog).getByText("Pixel 8 paired")).toBeTruthy();
      expect(onClose).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(900));
      expect(onClose).toHaveBeenCalledOnce();
      expect(addToast).not.toHaveBeenCalled();
      expect(syncdRevokePairedDevice).not.toHaveBeenCalled();
    });

    test("Deny rejects the request and returns to a new code", async () => {
      const { dialog, onClose } = await openPairing();
      await act(() => pairingStatusListener?.(claim));
      vi.mocked(syncdHostDecidePairing).mockResolvedValue({ ...claim, status: "rejected" });
      await fireEvent.click(within(dialog).getByTestId("syncd-host-reject"));

      expect(await within(dialog).findByText("Denied · nothing was shared")).toBeTruthy();
      expect(syncdHostDecidePairing).toHaveBeenCalledWith("pairing-1", "reject");
      expect(syncdStartHostPairing).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(within(dialog).getByTestId("syncd-host-qr-image").getAttribute("data-session-id")).toBe("pairing-2"));

      // A late report about the denied request cannot bring it back.
      await act(() => pairingStatusListener?.(claim));
      expect(within(dialog).queryByTestId("syncd-host-approve")).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
    });

    test("brings a new code in the setup screen too after Deny", async () => {
      render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "Main", presentation: "embedded", minimal: true, autoStartHost: true } });
      await waitFor(() => expect(screen.getByTestId("syncd-host-qr-image")).toBeTruthy());
      await waitFor(() => expect(pairingStatusListener).not.toBeNull());
      await act(() => pairingStatusListener?.(claim));
      vi.mocked(syncdHostDecidePairing).mockResolvedValue({ ...claim, status: "rejected" });
      await fireEvent.click(screen.getByTestId("syncd-host-reject"));

      expect(await screen.findByText("Denied · nothing was shared")).toBeTruthy();
      await waitFor(() => expect(screen.getByTestId("syncd-host-qr-image").getAttribute("data-session-id")).toBe("pairing-2"));
      expect(screen.queryByText("Load QR image")).toBeNull();
    });

    test("returns to a new code when the request ends before an answer", async () => {
      const { dialog } = await openPairing();
      await act(() => pairingStatusListener?.(claim));
      await act(() => pairingStatusListener?.({ ...claim, status: "expired" }));

      expect(await within(dialog).findByText("Request ended · nothing was shared")).toBeTruthy();
      expect(syncdStartHostPairing).toHaveBeenCalledTimes(2);
      expect(syncdHostDecidePairing).not.toHaveBeenCalled();
      expect(within(dialog).queryByTestId("syncd-host-approve")).toBeNull();
    });

    test("ignores reports that arrive while the user's decision is being sent", async () => {
      const { dialog, onClose } = await openPairing();
      await act(() => pairingStatusListener?.(claim));
      let answer: (value: typeof claim) => void = () => {};
      vi.mocked(syncdHostDecidePairing).mockImplementation(() => new Promise((resolve) => { answer = resolve as never; }));
      await fireEvent.click(within(dialog).getByTestId("syncd-host-approve"));
      await act(() => pairingStatusListener?.({ ...claim, status: "expired" }));

      expect(within(dialog).getByTestId("syncd-host-verification")).toBeTruthy();
      expect((within(dialog).getByTestId("syncd-host-approve") as HTMLButtonElement).disabled).toBe(true);
      expect(syncdStartHostPairing).toHaveBeenCalledTimes(1);
      await act(() => answer({ ...claim, status: "approved" as never }));
      expect(await within(dialog).findByText("Pixel 8 paired")).toBeTruthy();
      expect(onClose).not.toHaveBeenCalled();
    });

    test("leaves the older pairing alone unless its switch is turned on", async () => {
      vi.mocked(syncdListPairedDevices).mockResolvedValue([olderPixel]);
      vi.mocked(syncdRevokePairedDevice).mockResolvedValue(undefined);
      const { dialog } = await openPairing();
      await act(() => pairingStatusListener?.(claim));
      vi.mocked(syncdHostDecidePairing).mockResolvedValue({ ...claim, status: "approved" });
      const older = await within(dialog).findByRole("checkbox", { name: /forget the older Pixel 8/ });
      expect((older as HTMLInputElement).checked).toBe(false);

      await fireEvent.click(older);
      expect(syncdRevokePairedDevice).not.toHaveBeenCalled();
      await fireEvent.click(within(dialog).getByTestId("syncd-host-approve"));
      await waitFor(() => expect(syncdRevokePairedDevice).toHaveBeenCalledWith("android-1"));
      expect(syncdRevokePairedDevice).toHaveBeenCalledOnce();
      expect(await within(dialog).findByText("Pixel 8 paired")).toBeTruthy();
    });

    test("only the request sent from this dialog moves it", async () => {
      const { dialog, onClose } = await openJoin();
      await act(() => pairingStatusListener?.({ ...joinState, sessionId: "older", status: "connected" }));
      expect(onClose).not.toHaveBeenCalled();
      expect(within(dialog).queryByText("Paired with Studio")).toBeNull();

      vi.useFakeTimers();
      await act(() => pairingStatusListener?.({ ...joinState, status: "connected" }));
      expect(within(dialog).getByText("Paired with Studio")).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(900));
      expect(onClose).toHaveBeenCalledOnce();
    });

    test("stops with an identity warning when the other computer's certificate does not match", async () => {
      const { dialog, onClose } = await openJoin();
      await act(() => pairingStatusListener?.({ ...joinState, status: "tls_mismatch" }));
      expect(within(dialog).getByText("Couldn't confirm this is Studio. Try again on the same network.")).toBeTruthy();
      expect(within(dialog).getByText("Nothing was shared.")).toBeTruthy();
      expect(onClose).not.toHaveBeenCalled();
    });

    test("opens a new code when the old one ended while joining", async () => {
      vi.mocked(syncdListDiscoveryCandidates).mockResolvedValue([]);
      const { dialog } = await openPairing();
      await fireEvent.click(within(dialog).getByRole("button", { name: "Join it" }));
      await act(() => pairingStatusListener?.({ ...hostState, status: "expired" }));
      expect(syncdStartHostPairing).toHaveBeenCalledTimes(1);
      await fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
      await waitFor(() => expect(syncdStartHostPairing).toHaveBeenCalledTimes(2));
      expect(await within(dialog).findByTestId("syncd-host-pin")).toBeTruthy();
    });

    test("loads a pairing package from a QR image on the nearby step", async () => {
      vi.mocked(syncdListDiscoveryCandidates).mockResolvedValue([]);
      const { dialog } = await openPairing();
      await fireEvent.click(within(dialog).getByRole("button", { name: "Join it" }));
      await fireEvent.change(within(dialog).getByTestId("syncd-qr-file-input"), { target: { files: [new File(["x"], "qr.png", { type: "image/png" })] } });
      expect(((await within(dialog).findByTestId("syncd-bootstrap-bundle-input")) as HTMLTextAreaElement).value).toBe(hostState.bootstrapBundle);
      expect(syncdConnectWithBootstrap).not.toHaveBeenCalled();
    });

    test("closes with Escape or a click outside and decides nothing", async () => {
      const { dialog, onClose } = await openPairing();
      await act(() => pairingStatusListener?.(claim));
      expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();
      await fireEvent.click(dialog);
      expect(onClose).not.toHaveBeenCalled();
      await fireEvent.click(dialog.parentElement!);
      expect(onClose).toHaveBeenCalledOnce();
      await fireEvent.keyDown(dialog, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(2);
      expect(syncdHostDecidePairing).not.toHaveBeenCalled();
    });
  });

  describe("Settings device dialog", () => {
    const device = {
      deviceId: "android-1", deviceName: "Pixel 8", platform: "android" as const, profileId: "main",
      grantedScopes: ["comics:profile:main", "books:global"], lastSeenAtMs: Date.now(), inactive: false,
    };
    const tablet = { ...device, deviceId: "android-9", deviceName: "Tablet" };

    async function openDevice() {
      const onClose = vi.fn();
      vi.mocked(syncdListPairedDevices).mockResolvedValue([device, tablet]);
      render(SyncdConnectionPanel, { props: { profileId: "main", scopeLabel: "Main", initialView: "details", selectedDevice: device, onClose } });
      return { dialog: await screen.findByRole("dialog", { name: "Pixel 8" }), onClose };
    }

    test("forgets only this device, after its confirmation", async () => {
      vi.mocked(syncdRevokePairedDevice).mockResolvedValue(undefined);
      const { dialog, onClose } = await openDevice();
      expect(within(dialog).queryByText("Tablet")).toBeNull();

      await fireEvent.click(within(dialog).getByRole("button", { name: "Forget device" }));
      expect(within(dialog).getByText("Forget Pixel 8? It will have to pair again")).toBeTruthy();
      await fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(syncdRevokePairedDevice).not.toHaveBeenCalled();

      await fireEvent.click(within(dialog).getByRole("button", { name: "Forget device" }));
      await fireEvent.click(within(dialog).getByRole("button", { name: "Forget" }));
      await waitFor(() => expect(syncdRevokePairedDevice).toHaveBeenCalledWith("android-1"));
      expect(syncdRevokePairedDevice).toHaveBeenCalledOnce();
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    });

    test("changes only the scope that was switched", async () => {
      vi.mocked(syncdUpdatePairedDeviceGrantedScopes).mockResolvedValue({ ...device, grantedScopes: ["comics:profile:main"] });
      const { dialog } = await openDevice();
      await fireEvent.click(within(dialog).getByRole("checkbox", { name: "Books" }));
      await waitFor(() => expect(syncdUpdatePairedDeviceGrantedScopes).toHaveBeenCalledWith("android-1", "main", ["comics:profile:main"]));
    });

    test("pauses sync without removing the pairing", async () => {
      const live = { localProfileId: "main", activeSessionKey: "session-a", replicationStatus: "live", paused: false, lastAppliedScopes: [] } as SyncdReplicationSnapshot;
      vi.mocked(syncdGetReplicationState).mockResolvedValue(live);
      vi.mocked(syncdPauseReplication).mockImplementation(async () => {
        vi.mocked(syncdGetReplicationState).mockResolvedValue({ ...live, paused: true });
        return { ...live, paused: true };
      });
      const { dialog, onClose } = await openDevice();
      await fireEvent.click(await within(dialog).findByRole("button", { name: "Pause sync" }));
      expect(await within(dialog).findByRole("button", { name: "Resume sync" })).toBeTruthy();
      expect(syncdPauseReplication).toHaveBeenCalledWith("main");
      expect(syncdRevokePairedDevice).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
