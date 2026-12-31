import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import SyncDetailsModal from "./SyncDetailsModal.svelte";
import type { NotFoundWorkView } from "../../lib/syncdNotFoundWorks";
import type { SyncdPairedDeviceView, SyncdSessionCatalog, SyncdSyncProgress } from "../../lib/syncdDesktop";
import { syncdJoinedDevice, syncdLastSyncAtMs } from "../../lib/syncdDeviceStatus";

const activeDevice: SyncdPairedDeviceView = {
  deviceId: "phone-1",
  deviceName: "Pixel 8",
  platform: "android",
  profileId: "main",
  grantedScopes: ["library", "history"],
  lastSeenAtMs: Date.now(),
  inactive: false,
};

const progress: SyncdSyncProgress = {
  pendingProjections: 0,
  pendingTrackerLogins: 0,
  pendingDetails: 0,
  pendingUploads: 0,
  pendingLibraryUploads: 0,
  pendingCatalogProjections: 0,
  appliedProjections: 0,
  landed: null,
};

const waitingWorks: NotFoundWorkView[] = [{
  key: "mangadex:lantern-keeper",
  title: "The Lantern Keeper",
}];

afterEach(() => {
  cleanup();
});

describe("SyncDetailsModal", () => {
  test("shows the unpaired state and opens pairing from its primary action", async () => {
    const onPairAgain = vi.fn();
    render(SyncDetailsModal, {
      props: {
        device: null,
        progress: null,
        waitingWorks: [],
        onClose: vi.fn(),
        onPairAgain,
      },
    });

    const dialog = screen.getByRole("dialog", { name: "Sync details" });
    expect(within(dialog).getByText("No device paired")).toBeTruthy();
    await fireEvent.click(within(dialog).getByRole("button", { name: "Pair a phone" }));
    expect(onPairAgain).toHaveBeenCalledOnce();
  });

  test("closes with Escape without adding a redundant close button", async () => {
    const onClose = vi.fn();
    render(SyncDetailsModal, {
      props: {
        device: activeDevice,
        progress,
        waitingWorks: [],
        onClose,
        onPairAgain: vi.fn(),
      },
    });

    const dialog = screen.getByRole("dialog", { name: "Sync details" });
    expect(within(dialog).queryByRole("button", { name: "Close sync details" })).toBeNull();
    await fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  test("shows the paired device and the works waiting for a missing source", () => {
    render(SyncDetailsModal, {
      props: {
        device: activeDevice,
        progress: { ...progress, pendingProjections: 3 },
        waitingWorks,
        onClose: vi.fn(),
        onPairAgain: vi.fn(),
      },
    });

    const dialog = screen.getByRole("dialog", { name: "Sync details" });
    expect(within(dialog).getAllByText("Pixel 8")).toHaveLength(1);
    expect(within(dialog).getByText("Waiting for a source")).toBeTruthy();
    expect(within(dialog).getByText("The Lantern Keeper")).toBeTruthy();
    expect(within(dialog).getByText("Source not installed")).toBeTruthy();
    expect(within(dialog).getByText(/\b1 waiting for a source$/)).toBeTruthy();
  });

  test("lists a few of many waiting works until the rest is asked for", async () => {
    render(SyncDetailsModal, {
      props: {
        device: activeDevice,
        progress,
        waitingWorks: Array.from({ length: 12 }, (_, index) => ({ key: String(index), title: `Work ${index}` })),
        onClose: vi.fn(),
        onPairAgain: vi.fn(),
      },
    });

    const dialog = screen.getByRole("dialog", { name: "Sync details" });
    expect(within(dialog).getByText(/\b12 waiting for a source$/)).toBeTruthy();
    expect(within(dialog).getAllByTestId("syncd-not-found-work")).toHaveLength(5);
    await fireEvent.click(within(dialog).getByRole("button", { name: "Show 7 more" }));
    expect(within(dialog).getAllByTestId("syncd-not-found-work")).toHaveLength(12);
    expect(within(dialog).queryByTestId("syncd-not-found-works-more")).toBeNull();
  });

  test("shows the paired device as synced when nothing is waiting", () => {
    render(SyncDetailsModal, {
      props: {
        device: activeDevice,
        progress,
        waitingWorks: [],
        onClose: vi.fn(),
        onPairAgain: vi.fn(),
      },
    });

    const dialog = screen.getByRole("dialog", { name: "Sync details" });
    expect(within(dialog).getByText("Synced and ready")).toBeTruthy();
    expect(within(dialog).getAllByText("Pixel 8")).toHaveLength(1);
  });

  test("names the inactivity period and offers Pair again for an inactive device", async () => {
    const onPairAgain = vi.fn();
    render(SyncDetailsModal, {
      props: {
        device: { ...activeDevice, inactive: true, lastSeenAtMs: Date.now() - 41 * 24 * 60 * 60 * 1000 },
        progress,
        waitingWorks: [],
        onClose: vi.fn(),
        onPairAgain,
      },
    });

    const dialog = screen.getByRole("dialog", { name: "Sync details" });
    expect(within(dialog).getByText(/unused for 41 days/i)).toBeTruthy();
    await fireEvent.click(within(dialog).getByRole("button", { name: "Pair again" }));
    expect(onPairAgain).toHaveBeenCalledOnce();
  });

  test("opens all details, and pauses or resumes only when there is a session", async () => {
    const onAllDetails = vi.fn();
    const onTogglePause = vi.fn();
    const props = { device: activeDevice, progress, waitingWorks: [], onClose: vi.fn(), onPairAgain: vi.fn(), onAllDetails };
    const view = render(SyncDetailsModal, { props });

    await fireEvent.click(screen.getByRole("button", { name: "All details" }));
    expect(onAllDetails).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Pause sync" })).toBeNull();

    await view.rerender({ ...props, onTogglePause });
    await fireEvent.click(screen.getByRole("button", { name: "Pause sync" }));
    expect(onTogglePause).toHaveBeenCalledOnce();
    await view.rerender({ ...props, onTogglePause, paused: true });
    expect(screen.getByRole("button", { name: "Resume sync" })).toBeTruthy();
    expect(screen.getAllByText(/still trusted/).length).toBeGreaterThan(0);
  });
});

describe("a computer this one joined", () => {
  const session = {
    sessionKey: "s1", localProfileId: "main", remoteServerId: "r", remoteProfileId: "p", remoteDeviceName: "Studio PC",
    canonicalOrigin: "https://10.0.0.2:4887", fallbackOrigins: [], tlsCertSha256: "", accessToken: "", lastDiscoverySource: "mdns",
    lastKnownStatus: "connected", isActiveForSync: true, actions: {},
  };
  const catalog = (replicationStatus: string, paused = false) => ({
    localProfileId: "main", activeSessionKey: "s1", sessions: [session],
    replication: { localProfileId: "main", activeSessionKey: "s1", replicationStatus, paused, lastAppliedScopes: [], lastConnectedAtMs: 1 },
  }) as unknown as SyncdSessionCatalog;
  const show = (replicationStatus: string, paused = false) => {
    const joined = syncdJoinedDevice(catalog(replicationStatus, paused))!;
    render(SyncDetailsModal, { props: { device: joined.device, joined: joined.status, progress, paused, onClose: vi.fn(), onPairAgain: vi.fn() } });
    return joined;
  };

  test("shows its name and that it is connected, however long ago the connection opened", () => {
    expect(show("live").status.tone).toBe("ok");
    expect(screen.getByRole("heading", { name: "Studio PC" })).toBeTruthy();
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(screen.queryByText("No device paired")).toBeNull();
  });

  test("says why it stopped when the other computer is away, and offers to pair again once it refuses", () => {
    show("offline");
    expect(screen.getByText(/isn't answering/)).toBeTruthy();
    cleanup();
    expect(show("needs_reauth").device.inactive).toBe(true);
    expect(screen.getByRole("button", { name: "Pair again" })).toBeTruthy();
  });

  test("a live connection is in step now; a stopped one keeps its last time", () => {
    expect(syncdLastSyncAtMs(catalog("live").replication, [], 500)).toBe(500);
    expect(syncdLastSyncAtMs(catalog("offline").replication, [], 500)).toBe(1);
    expect(syncdLastSyncAtMs(catalog("live", true).replication, [], 500)).toBe(1);
    expect(syncdLastSyncAtMs(catalog("offline").replication, [{ ...activeDevice, lastSeenAtMs: 400 }], 500)).toBe(400);
    expect(syncdLastSyncAtMs(null, [], 500)).toBeNull();
    expect(syncdJoinedDevice({ ...catalog("live"), sessions: [] })).toBeNull();
  });
});
