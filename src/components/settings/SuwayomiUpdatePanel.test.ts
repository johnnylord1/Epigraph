import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { store } from "../../store/state.svelte";
import {
  recordSuwayomiUpdateCheck,
  suwayomiUpdateUx,
} from "../../lib/suwayomiUpdateUx.svelte";
import type { SuwayomiUpdateStageResult } from "../../lib/suwayomiRuntimeUpdate";
import TitleBarNotice from "../ui/TitleBarNotice.svelte";
import SuwayomiUpdatePanel from "./SuwayomiUpdatePanel.svelte";

const {
  checkSuwayomiRuntimeUpdateMock,
  getSuwayomiRuntimeStatusMock,
  installSuwayomiRuntimeUpdateMock,
  stageSuwayomiRuntimeUpdateMock,
} = vi.hoisted(() => ({
  checkSuwayomiRuntimeUpdateMock: vi.fn(),
  getSuwayomiRuntimeStatusMock: vi.fn(),
  installSuwayomiRuntimeUpdateMock: vi.fn(),
  stageSuwayomiRuntimeUpdateMock: vi.fn(),
}));

vi.mock("../../lib/suwayomiRuntimeUpdate", () => ({
  checkSuwayomiRuntimeUpdate: checkSuwayomiRuntimeUpdateMock,
  getSuwayomiRuntimeStatus: getSuwayomiRuntimeStatusMock,
  installSuwayomiRuntimeUpdate: installSuwayomiRuntimeUpdateMock,
  stageSuwayomiRuntimeUpdate: stageSuwayomiRuntimeUpdateMock,
}));

function runtime(overrides = {}) {
  return {
    mode: "managed-bundled",
    version: "v2.1.1867",
    jarVersion: null,
    jarPath: "C:/Epigraph/Suwayomi-Server.jar",
    profileId: "main",
    rootDir: "C:/Epigraph/epigraph-main",
    serverUrl: "http://127.0.0.1:4567",
    updateAllowed: true,
    blockReason: null,
    ...overrides,
  };
}

async function openDetails() {
  await fireEvent.click(screen.getByRole("button", { name: "Details" }));
  return await screen.findByRole("dialog", { name: "Suwayomi server" });
}

/** A server Epigraph may not update offers no way to check, download or install, not even through Enter. */
async function expectNoUpdateActions() {
  for (const name of [/^check/i, "Download update", "Install update"]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
  await fireEvent.keyDown(document, { key: "Enter" });
  expect(stageSuwayomiRuntimeUpdateMock).not.toHaveBeenCalled();
  expect(installSuwayomiRuntimeUpdateMock).not.toHaveBeenCalled();
}

describe("SuwayomiUpdatePanel", () => {
  beforeEach(() => {
    getSuwayomiRuntimeStatusMock.mockResolvedValue(runtime());
    checkSuwayomiRuntimeUpdateMock.mockResolvedValue({
      status: "updateAvailable",
      currentVersion: "v2.1.1867",
      latestCompatibleVersion: "v2.2.2100",
      releaseTag: "v2.2.2100",
      releaseUrl: "https://github.com/Suwayomi/Suwayomi-Server/releases/tag/v2.2.2100",
      updateAllowed: true,
      blockReason: null,
      notes: "Tested by Epigraph.",
      releaseNotes: "## Changes\n\n- Safer runtime update.",
    });
    stageSuwayomiRuntimeUpdateMock.mockResolvedValue({
      stagingPath: "C:/Epigraph/suwayomi-runtime/staging/v2.2.2100",
      jarPath: "C:/Epigraph/suwayomi-runtime/staging/v2.2.2100/Suwayomi-Server.jar",
      version: "v2.2.2100",
      sha256: "a".repeat(64),
      assetName: "Suwayomi-Server-v2.2.2100.jar",
      checksumAsset: "Checksums.sha256",
      releaseTag: "v2.2.2100",
      releaseUrl: "https://github.com/Suwayomi/Suwayomi-Server/releases/tag/v2.2.2100",
    });
    installSuwayomiRuntimeUpdateMock.mockResolvedValue({
      currentPath: "C:/Epigraph/suwayomi-runtime/current",
      previousPath: "C:/Epigraph/suwayomi-runtime/previous",
      version: "v2.2.2100",
      rolledBack: false,
      restartedRuntime: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
    store.toasts = [];
    store.systemNotifications = [];
    suwayomiUpdateUx.lastCheck = null;
    suwayomiUpdateUx.lastCheckedAt = null;
    suwayomiUpdateUx.dismissedToastVersion = null;
    suwayomiUpdateUx.checking = false;
  });

  test("blocks update controls for external runtime", async () => {
    getSuwayomiRuntimeStatusMock.mockResolvedValue(runtime({
      mode: "external",
      updateAllowed: false,
      blockReason: "External Suwayomi servers are not updated by Epigraph.",
    }));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getAllByText("External server").length).toBeGreaterThan(0));
    await openDetails();
    expect(screen.getByText("This server isn't managed by Epigraph. Update it where it runs.")).toBeTruthy();
    expect(screen.getByText("127.0.0.1:4567")).toBeTruthy();
    await expectNoUpdateActions();
    expect(checkSuwayomiRuntimeUpdateMock).not.toHaveBeenCalled();
  });

  test("blocks update controls for user-managed binary", async () => {
    getSuwayomiRuntimeStatusMock.mockResolvedValue(runtime({
      mode: "managed-user-binary",
      updateAllowed: false,
      blockReason: "User-managed Suwayomi binaries are not updated by Epigraph.",
    }));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("User-managed binary")).toBeTruthy());
    await openDetails();
    await expectNoUpdateActions();
    expect(checkSuwayomiRuntimeUpdateMock).not.toHaveBeenCalled();
  });

  test("names a server that is not running as not responding, not as a blocked update", async () => {
    getSuwayomiRuntimeStatusMock.mockResolvedValue(runtime({
      mode: "unknown",
      version: null,
      jarPath: null,
      updateAllowed: false,
      blockReason: "Could not prove Epigraph owns the local server.",
    }));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Server not responding")).toBeTruthy());
    expect(screen.queryByText("Update blocked")).toBeNull();
    expect(screen.queryByText("checking")).toBeNull();
    await openDetails();
    expect(screen.getByText("Epigraph checks this server once it is running. Use Refresh when it answers.")).toBeTruthy();
    expect(screen.queryByText("Could not prove Epigraph owns the local server.")).toBeNull();
    await expectNoUpdateActions();
  });

  test("keeps loading the runtime status when a cached blocked check already exists on mount", async () => {
    recordSuwayomiUpdateCheck({
      status: "blocked",
      currentVersion: null,
      latestCompatibleVersion: null,
      releaseTag: null,
      releaseUrl: null,
      updateAllowed: false,
      blockReason: "Could not prove Epigraph owns the local server.",
      notes: null,
      releaseNotes: null,
    });
    getSuwayomiRuntimeStatusMock.mockResolvedValue(runtime({
      mode: "managed-bundled",
      version: "v2.1.1867",
      updateAllowed: true,
    }));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Version v2.1.1867")).toBeTruthy());
    expect(screen.getByText("Managed by Epigraph")).toBeTruthy();
    expect(screen.queryByText("checking")).toBeNull();
  });

  test("keeps a blocked managed runtime blocked when a cached check reports an available update", async () => {
    const blockReason = "Suwayomi updates are temporarily disabled for this bundled runtime.";
    getSuwayomiRuntimeStatusMock.mockResolvedValue(runtime({
      updateAllowed: false,
      blockReason,
    }));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Update blocked")).toBeTruthy());
    await openDetails();

    recordSuwayomiUpdateCheck(await checkSuwayomiRuntimeUpdateMock());
    await tick();

    expect(screen.getAllByText("Update blocked").length).toBeGreaterThan(0);
    expect(screen.getAllByText(blockReason).length).toBeGreaterThan(0);
    await expectNoUpdateActions();
  });

  test("revokes install authorization when a cached denial arrives after staging", async () => {
    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));
    await fireEvent.click(screen.getByRole("button", { name: "Download update" }));
    await waitFor(() => expect(screen.getAllByText("Ready to install").length).toBeGreaterThan(0));

    recordSuwayomiUpdateCheck({
      ...await checkSuwayomiRuntimeUpdateMock(),
      status: "blocked",
      updateAllowed: false,
      blockReason: "This runtime is no longer authorized for updates.",
    });
    await tick();

    expect(screen.getAllByText("Update blocked").length).toBeGreaterThan(0);
    expect(screen.getAllByText("This runtime is no longer authorized for updates.").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Install update" })).toBeNull();
    await fireEvent.keyDown(document, { key: "Enter" });
    expect(installSuwayomiRuntimeUpdateMock).not.toHaveBeenCalled();
  });

  test("checks, stages, snapshots and promotes a manual update", async () => {
    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));

    await fireEvent.click(screen.getByRole("button", { name: "Download update" }));
    await waitFor(() => expect(screen.getAllByText("Ready to install").length).toBeGreaterThan(0));

    await fireEvent.click(screen.getByRole("button", { name: "Install update" }));
    await waitFor(() => expect(installSuwayomiRuntimeUpdateMock).toHaveBeenCalledWith({
      stagedVersion: "v2.2.2100",
    }));
    expect(stageSuwayomiRuntimeUpdateMock).toHaveBeenCalledWith({ targetVersion: "v2.2.2100" });
  });

  test("shows update toast only when a compatible update exists", async () => {
    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    expect(store.toasts.some((toast) => toast.id === "suwayomi-compatible-update")).toBe(false);

    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));

    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));
    const toast = store.toasts.find((entry) => entry.id === "suwayomi-compatible-update");
    expect(toast).toBeTruthy();
    expect(toast?.duration).toBe(8_000);
  });

  test("deduplicates the updater notification and moves it into Activity once it has shown", async () => {
    vi.useFakeTimers();
    render(TitleBarNotice);
    const result = await checkSuwayomiRuntimeUpdateMock();
    const updateToasts = () => store.toasts.filter((toast) => toast.id === "suwayomi-compatible-update");

    recordSuwayomiUpdateCheck(result, { notify: true });
    await tick();
    expect(updateToasts()).toHaveLength(1);
    const title = updateToasts()[0]!.title;

    await vi.advanceTimersByTimeAsync(1_000);
    recordSuwayomiUpdateCheck(result, { notify: true });
    await tick();
    expect(updateToasts()).toHaveLength(1);
    expect(document.querySelectorAll(".ep-notice")).toHaveLength(1);

    // the refresh restarts its time in the title bar; once that has run, it leaves for Activity, once
    await vi.advanceTimersByTimeAsync(2_000);
    expect(updateToasts()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    await tick();
    expect(updateToasts()).toHaveLength(0);
    expect(store.systemNotifications.filter((entry) => entry.title === title)).toHaveLength(1);
  });

  test("dismisses a visible updater notification when the update is no longer available", async () => {
    const result = await checkSuwayomiRuntimeUpdateMock();
    recordSuwayomiUpdateCheck(result, { notify: true });
    expect(store.toasts.some((toast) => toast.id === "suwayomi-compatible-update")).toBe(true);

    recordSuwayomiUpdateCheck({
      ...result,
      status: "upToDate",
      updateAllowed: false,
    });

    expect(store.toasts.some((toast) => toast.id === "suwayomi-compatible-update")).toBe(false);
  });

  test("remind later hides the toast for the session", async () => {
    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));

    const toast = store.toasts.find((entry) => entry.id === "suwayomi-compatible-update");
    expect(toast).toBeTruthy();
    toast?.actions?.find((action) => action.label === "Remind later" || action.label === "Lembrar depois")?.run();

    expect(store.toasts.some((entry) => entry.id === toast?.id)).toBe(false);
    expect(suwayomiUpdateUx.updateAvailable).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(checkSuwayomiRuntimeUpdateMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));
    expect(store.toasts.some((entry) => entry.id === "suwayomi-compatible-update")).toBe(false);
  });

  test("opens release notes in the changelog dialog", async () => {
    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));

    await fireEvent.click(screen.getByRole("button", { name: "View changelog" }));

    expect(screen.getByRole("dialog", { name: "Suwayomi changelog" })).toBeTruthy();
    expect(screen.getByText(/Safer runtime update/)).toBeTruthy();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);

    await fireEvent.keyDown(document, { key: "Escape" });
    expect(await screen.findByRole("dialog", { name: "Suwayomi server" })).toBeTruthy();
    expect(screen.queryByText(/Safer runtime update/)).toBeNull();
  });

  test("keeps Escape for its dialog, so the Settings page behind it stays open", async () => {
    let closedSettings = 0;
    const settingsEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) closedSettings += 1;
    };
    window.addEventListener("keydown", settingsEscape);
    try {
      render(SuwayomiUpdatePanel);
      await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
      await openDetails();

      await fireEvent.keyDown(document.body, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(closedSettings).toBe(0);

      await fireEvent.keyDown(document.body, { key: "Escape" });
      expect(closedSettings).toBe(1);
    } finally {
      window.removeEventListener("keydown", settingsEscape);
    }
  });

  test("shows a user-friendly failed state when automatic rollback also fails", async () => {
    installSuwayomiRuntimeUpdateMock.mockRejectedValue(new Error("RollbackError: Promotion failed. Automatic rollback also failed."));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));
    await fireEvent.click(screen.getByRole("button", { name: "Download update" }));
    await waitFor(() => expect(screen.getAllByText("Ready to install").length).toBeGreaterThan(0));
    await fireEvent.click(screen.getByRole("button", { name: "Install update" }));

    await waitFor(() => expect(screen.getAllByText("Epigraph could not verify the downloaded Suwayomi update and could not restore the previous runtime automatically. Restart Epigraph before trying again.").length).toBeGreaterThan(0));
  });

  test("hides health-check internals after a safe rollback", async () => {
    installSuwayomiRuntimeUpdateMock.mockRejectedValue(new Error("HealthCheckError: Suwayomi GraphQL sources health check failed. The previous Suwayomi runtime was restored."));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));
    await fireEvent.click(screen.getByRole("button", { name: "Download update" }));
    await waitFor(() => expect(screen.getAllByText("Ready to install").length).toBeGreaterThan(0));
    await fireEvent.click(screen.getByRole("button", { name: "Install update" }));

    await waitFor(() => expect(screen.getAllByText("Epigraph could not verify the downloaded Suwayomi update, so it kept the current runtime.").length).toBeGreaterThan(0));
    expect(screen.queryByText(/GraphQL sources health check failed/)).toBeNull();
    expect(screen.getByRole("button", { name: "Open log" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install update" })).toBeNull();
  });

  test("shows failed state for update check failures", async () => {
    checkSuwayomiRuntimeUpdateMock.mockResolvedValue({
      status: "checkFailed",
      currentVersion: "v2.1.1867",
      latestCompatibleVersion: null,
      releaseTag: null,
      releaseUrl: null,
      updateAllowed: false,
      blockReason: "GitHub rate limit reached.",
      notes: null,
      releaseNotes: null,
    });

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));

    await waitFor(() => expect(screen.getAllByText("Failed").length).toBeGreaterThan(0));
    expect(screen.getAllByText("GitHub rate limit reached.").length).toBeGreaterThan(0);
  });

  test("shows the two steps without buttons, and no second install, while one runs", async () => {
    let finishInstall!: () => void;
    installSuwayomiRuntimeUpdateMock.mockImplementationOnce(() => new Promise<void>((resolve) => { finishInstall = resolve; }));
    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));
    await fireEvent.click(screen.getByRole("button", { name: "Download update" }));
    await waitFor(() => expect(screen.getAllByText("Ready to install").length).toBeGreaterThan(0));
    await fireEvent.keyDown(document, { key: "Enter" });

    const dialog = await screen.findByRole("dialog", { name: "Updating Suwayomi to v2.2.2100" });
    expect(dialog.querySelectorAll(".step")).toHaveLength(2);
    expect(dialog.querySelectorAll("button")).toHaveLength(0);
    await fireEvent.keyDown(document, { key: "Enter" });
    expect(installSuwayomiRuntimeUpdateMock).toHaveBeenCalledTimes(1);
    finishInstall();
    await screen.findByRole("dialog", { name: "Suwayomi server" });
  });

  test("avoids duplicate downloads while staging is in progress", async () => {
    let resolveStage!: (value: SuwayomiUpdateStageResult) => void;
    stageSuwayomiRuntimeUpdateMock.mockImplementationOnce(() => new Promise<SuwayomiUpdateStageResult>((resolve) => {
      resolveStage = resolve;
    }));

    render(SuwayomiUpdatePanel);

    await waitFor(() => expect(screen.getByText("Up to date")).toBeTruthy());
    await openDetails();
    await fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(screen.getAllByText("Update available").length).toBeGreaterThan(0));

    const downloadButton = screen.getByRole<HTMLButtonElement>("button", { name: "Download update" });
    await fireEvent.click(downloadButton);
    expect(downloadButton.disabled).toBe(true);
    await fireEvent.click(downloadButton);
    expect(stageSuwayomiRuntimeUpdateMock).toHaveBeenCalledTimes(1);

    resolveStage({
      stagingPath: "stale",
      jarPath: "stale/Suwayomi-Server.jar",
      version: "v2.2.2100",
      sha256: "b".repeat(64),
      assetName: "Suwayomi-Server-v2.2.2100.jar",
      checksumAsset: "Checksums.sha256",
      releaseTag: "v2.2.2100",
      releaseUrl: "https://github.com/Suwayomi/Suwayomi-Server/releases/tag/v2.2.2100",
    });

    await waitFor(() => expect(screen.getAllByText("Ready to install").length).toBeGreaterThan(0));
  });
});
