// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createNoticeHost, NOTICE_KINDS, type NoticeBellItem, type NoticeHost } from "./titleBarNotices";
import { APP_UPDATE_TOAST_ID, toastToNoticeSpec, UNDO_WINDOW } from "./toastNotice";
import { LIBRARY_UPDATE_TOAST_ID, type Toast } from "../../store/state.svelte";

// jsdom has no Web Animations, so the engine takes its reduced-motion paths: every step lands at once.
describe("title bar notices", () => {
  let layer: HTMLElement, dock: HTMLElement, bell: HTMLButtonElement, host: NoticeHost;
  let onAct: ReturnType<typeof vi.fn<(id: string) => void>>;
  let onClose: ReturnType<typeof vi.fn<(id: string) => void>>;
  let onBell: ReturnType<typeof vi.fn<(items: NoticeBellItem[]) => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `<header><div class="layer"></div><span class="dock"></span><button class="bell"><svg></svg></button></header>`;
    layer = document.querySelector(".layer")!;
    dock = document.querySelector(".dock")!;
    bell = document.querySelector(".bell")!;
    onAct = vi.fn();
    onClose = vi.fn();
    onBell = vi.fn();
    host = createNoticeHost({
      layer,
      dock: () => dock,
      bell: () => bell,
      onAct,
      onClose,
      onBell,
      strings: {
        more: (count) => `+${count} more`,
        undoHint: (key) => `${key} to undo`,
        reopenHint: "Click to see it again",
        appHint: "Restart when you're ready",
        close: "Dismiss notification",
      },
    });
  });

  afterEach(() => {
    host.destroy();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  const pill = () => layer.querySelector<HTMLElement>(".ep-notice");
  const docked = () => [...dock.querySelectorAll<HTMLElement>(".ep-nchip")];

  test("opens a notice in the middle, folds it into the dock, then slips it into the bell", async () => {
    host.sync({ id: "a", kind: "success", text: "Saved", q: "2 chapters" });

    expect(pill()?.textContent).toBe("Saved · 2 chapters");
    expect(pill()?.classList.contains("tone-ok")).toBe(true);
    await vi.advanceTimersByTimeAsync(40);
    expect(layer.querySelector("[aria-live='polite']")?.textContent).toBe("Saved · 2 chapters");

    await vi.advanceTimersByTimeAsync(NOTICE_KINDS.success.hold);
    expect(pill()).toBeNull();
    expect(docked()).toHaveLength(1);
    expect(docked()[0]!.getAttribute("aria-label")).toBe("Saved · 2 chapters");
    expect(onBell).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(NOTICE_KINDS.success.stay);
    expect(onBell).toHaveBeenCalledWith([{ id: "a", kind: "success", text: "Saved", q: "2 chapters" }]);
    expect(docked()).toHaveLength(0);
    expect(host.has("a")).toBe(false);
  });

  test("stacks notices of one kind under one icon with a count", async () => {
    host.sync({ id: "a", kind: "success", text: "Saved" });
    host.sync({ id: "b", kind: "success", text: "Exported" });
    expect(pill()?.textContent).toBe("Exported");
    expect(docked()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(NOTICE_KINDS.success.hold);
    expect(docked()).toHaveLength(1);
    expect(docked()[0]!.querySelector(".ep-nbdg")?.textContent).toBe("2");
    expect(docked()[0]!.getAttribute("aria-label")).toBe("Exported · +1 more");

    host.sync({ id: "c", kind: "info", text: "Link copied" });
    await vi.advanceTimersByTimeAsync(NOTICE_KINDS.info.hold);
    expect(docked()).toHaveLength(2);
    expect(docked()[0]!.querySelector(".ep-nc")?.classList.contains("kind-info")).toBe(true);
  });

  test("keeps an error docked until the user handles it, and reopens it on click", async () => {
    host.sync({ id: "e", kind: "error", text: "Could not save", x: true });
    await vi.advanceTimersByTimeAsync(NOTICE_KINDS.error.hold + 60_000);

    expect(onBell).not.toHaveBeenCalled();
    expect(docked()).toHaveLength(1);
    expect(docked()[0]!.classList.contains("is-error")).toBe(true);
    expect(docked()[0]!.getAttribute("aria-label")).toBe("Could not save · Click to see it again");

    docked()[0]!.click();
    expect(pill()?.textContent).toBe("Could not save");
    pill()!.querySelector<HTMLButtonElement>("[data-x]")!.click();
    expect(onClose).toHaveBeenCalledWith("e");
    expect(pill()).toBeNull();
  });

  test("runs the newest open undo on Ctrl+Z, but not while typing", () => {
    const since = Date.now();
    host.sync({ id: "u1", kind: "undo", text: "Removed A", act: "Undo", kbd: "Ctrl Z", window: 6000, since });
    host.sync({ id: "u2", kind: "undo", text: "Removed B", act: "Undo", kbd: "Ctrl Z", window: 6000, since });
    expect(pill()?.classList.contains("is-timed")).toBe(true);
    expect(pill()?.querySelector("kbd")?.textContent).toBe("Ctrl Z");

    const input = document.createElement("input");
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
    expect(onAct).not.toHaveBeenCalled();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true }));
    expect(onAct).not.toHaveBeenCalled();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Z", ctrlKey: true }));
    expect(onAct).toHaveBeenCalledWith("u2");

    pill()!.querySelector<HTMLButtonElement>("[data-act]")!.click();
    expect(onAct).toHaveBeenLastCalledWith("u2");
  });

  test("an undo whose window has already closed goes straight to the bell", () => {
    host.sync({ id: "u", kind: "undo", text: "Removed", act: "Undo", window: 6000, since: Date.now() - 7000 }, { quiet: true });
    expect(onBell).toHaveBeenCalledWith([{ id: "u", kind: "undo", text: "Removed", q: "" }]);
    expect(docked()).toHaveLength(0);
  });

  test("a download shows its progress, then its check once it finishes", () => {
    host.sync({ id: "d", kind: "download", text: "Downloading", running: true, pct: 40, x: true });
    expect(pill()?.classList.contains("is-prog")).toBe(true);
    expect(pill()?.querySelector<HTMLElement>(".ep-notice__cd i")?.style.transform).toBe("scaleX(0.4)");

    host.sync({ id: "d", kind: "download", text: "Downloading", running: true, pct: null, x: true });
    expect(pill()?.classList.contains("is-indet")).toBe(true);

    host.sync({ id: "d", kind: "success", text: "Downloaded" });
    expect(pill()?.classList.contains("is-fin")).toBe(true);
    expect(pill()?.classList.contains("is-prog")).toBe(false);
    expect(pill()?.textContent).toBe("Downloaded");

    host.sync({ id: "f", kind: "download", text: "Saved to disk" });
    expect(pill()?.classList.contains("is-fin")).toBe(true);
  });

  test("a running library update stays docked after it finishes", async () => {
    host.sync({ id: "lib", kind: "update", text: "Updating library", running: true, pct: 10, keep: true });
    await vi.advanceTimersByTimeAsync(NOTICE_KINDS.update.hold);
    expect(docked()[0]!.querySelector(".ep-nc")?.classList.contains("is-run")).toBe(true);

    host.sync({ id: "lib", kind: "update", text: "Library updated", keep: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onBell).not.toHaveBeenCalled();
    expect(docked()).toHaveLength(1);
    expect(docked()[0]!.querySelector(".ep-nc")?.classList.contains("is-run")).toBe(false);
  });

  test("a notice the page drops leaves wherever it is", async () => {
    host.sync({ id: "a", kind: "info", text: "Copied", keep: true });
    host.remove("a");
    expect(pill()).toBeNull();

    host.sync({ id: "b", kind: "info", text: "Copied again", keep: true });
    await vi.advanceTimersByTimeAsync(NOTICE_KINDS.info.hold);
    expect(docked()).toHaveLength(1);
    host.remove("b");
    expect(docked()).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("destroy drops every notice, timer and shortcut", async () => {
    host.sync({ id: "u", kind: "undo", text: "Removed", act: "Undo", window: 6000, since: Date.now() });
    host.destroy();
    expect(layer.querySelector(".ep-notice, .ep-nsr")).toBeNull();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onAct).not.toHaveBeenCalled();
    expect(onBell).not.toHaveBeenCalled();
  });
});

describe("toastToNoticeSpec", () => {
  const toast = (over: Partial<Toast>): Toast => ({ id: "t", kind: "success", title: "Saved", ...over });

  test("a one-off toast passes; duration 0 keeps it; only an error, or a kept notice with nothing to do, can be closed", () => {
    expect(toastToNoticeSpec(toast({ body: "2 chapters", updatedAt: 5 }))).toEqual({
      id: "t", kind: "success", text: "Saved", q: "2 chapters", act: undefined, since: 5, keep: false, x: false,
    });
    expect(toastToNoticeSpec(toast({ kind: "info", duration: 0 }))).toMatchObject({ kind: "info", keep: true, x: true });
    expect(toastToNoticeSpec(toast({ kind: "info", duration: 0, action: { label: "Open", run: () => {} } }))).toMatchObject({ keep: true, x: false });
    expect(toastToNoticeSpec(toast({ kind: "error", duration: 0 }))).toMatchObject({ kind: "error", keep: false, x: true });
    expect(toastToNoticeSpec(toast({ actions: [{ label: "Open", run: () => {} }] }))).toMatchObject({ act: "Open" });
  });

  test("an undo counts its window down and names the shortcut for the platform", () => {
    const run = () => {};
    expect(toastToNoticeSpec(toast({ undo: true, action: { label: "Undo", run } }))).toMatchObject({
      kind: "undo", act: "Undo", window: UNDO_WINDOW, kbd: "Ctrl Z",
    });
    expect(toastToNoticeSpec(toast({ undo: true, duration: 9000 }), true)).toMatchObject({ window: 9000, kbd: "⌘Z" });
  });

  test("running work shows its progress", () => {
    expect(toastToNoticeSpec(toast({ kind: "download", progress: { active: true, current: 1, total: 4 } }))).toMatchObject({
      kind: "download", running: true, pct: 25,
    });
    expect(toastToNoticeSpec(toast({ kind: "download", progress: { active: true } })).x).toBeUndefined();
    expect(toastToNoticeSpec(toast({ kind: "info", progress: { active: true } }))).toMatchObject({ kind: "update", running: true, pct: null });
    expect(toastToNoticeSpec(toast({ kind: "download", progress: { active: false, percent: 100 } }))).toMatchObject({ kind: "download", keep: false });
  });

  test("the library update and the app update stay docked", () => {
    expect(toastToNoticeSpec(toast({ id: LIBRARY_UPDATE_TOAST_ID, kind: "info", progress: { active: true, percent: 30 } }))).toMatchObject({
      kind: "update", running: true, pct: 30, keep: true,
    });
    expect(toastToNoticeSpec(toast({ id: LIBRARY_UPDATE_TOAST_ID, kind: "info", progress: { active: true } })).x).toBeUndefined();
    expect(toastToNoticeSpec(toast({ id: LIBRARY_UPDATE_TOAST_ID, kind: "success" }))).toMatchObject({ kind: "update", running: false, keep: true });
    expect(toastToNoticeSpec(toast({ id: LIBRARY_UPDATE_TOAST_ID, kind: "error" }))).toMatchObject({ kind: "error" });

    expect(toastToNoticeSpec(toast({ id: APP_UPDATE_TOAST_ID, kind: "download", progress: { active: true, percent: 50 } }))).toMatchObject({
      kind: "download", running: true, pct: 50,
    });
    expect(toastToNoticeSpec(toast({ id: APP_UPDATE_TOAST_ID, kind: "success" }))).toMatchObject({ kind: "app", keep: true });
    expect(toastToNoticeSpec(toast({ id: APP_UPDATE_TOAST_ID, kind: "success" })).x).toBeUndefined();
    expect(toastToNoticeSpec(toast({ id: APP_UPDATE_TOAST_ID, kind: "error" }))).toMatchObject({ kind: "error" });
  });
});
