import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import SyncDetailsModal from "./SyncDetailsModal.svelte";
import type { NotFoundWorkView } from "../../lib/syncdNotFoundWorks";
import type { SyncdPairedDeviceView, SyncdSyncProgress } from "../../lib/syncdDesktop";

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
  notFoundWorks: [],
};

const waitingWorks: NotFoundWorkView[] = [{
  key: "mangadex:lantern-keeper",
  title: "The Lantern Keeper",
  sourceName: "MangaDex",
  changes: 3,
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
        progress: { ...progress, pendingProjections: 3, notFoundWorks: [{ sourceId: "mangadex", mangaKey: "lantern-keeper", changes: 3 }] },
        waitingWorks,
        onClose: vi.fn(),
        onPairAgain: vi.fn(),
      },
    });

    const dialog = screen.getByRole("dialog", { name: "Sync details" });
    expect(within(dialog).getAllByText("Pixel 8")).toHaveLength(1);
    expect(within(dialog).getByText("Waiting for a source")).toBeTruthy();
    expect(within(dialog).getByText("The Lantern Keeper")).toBeTruthy();
    expect(within(dialog).getByText("MangaDex · 3 changes")).toBeTruthy();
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
