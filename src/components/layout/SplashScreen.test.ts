import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { tick } from "svelte";
import { applyAppLanguage, translate } from "../../lib/i18n/runtime";
import SplashScreen from "./SplashScreen.svelte";
import { installLaunchLockGuard, isLaunchLocked } from "../../lib/launchLockGuard";
import { store } from "../../store/state.svelte";

describe("SplashScreen", () => {
  test("localizes default loading and failure announcements when the locale changes", async () => {
    applyAppLanguage("pt-BR");
    const { container, rerender } = render(SplashScreen, { props: { showCards: false } });
    expect(container.textContent).toContain(translate("startup_initializing"));
    expect(container.textContent).not.toContain("Initializing profile");
    applyAppLanguage("ja"); await tick();
    expect(container.textContent).toContain(translate("startup_initializing"));
    await rerender({ failed: true, notConfigured: true, showCards: false });
    expect(screen.getByRole("alert").textContent).toContain(translate("startup_notConfigured"));
  });
  test("shows the ready label while idle and translates the lock screen", async () => {
    applyAppLanguage("pt-BR");
    const { container } = render(SplashScreen, { props: { mode: "idle", showCards: false } });
    expect(container.querySelector(".launch-status")?.textContent).toBe(translate("ui_ready"));
    store.settings = { ...store.settings, appLockEnabled: true, appLockPin: "1234" };
    await tick();
    expect(container.querySelector("h1")?.textContent).toBe("Epigraph bloqueado");
    expect(container.querySelector(".launch-detail")?.textContent).toBe("Digite seu PIN para continuar");
  });

  test("emphasizes entering the app only while a profile is still starting", async () => {
    const { container, rerender } = render(SplashScreen, { props: { failed: true, stillPreparing: true, showCards: false } });
    const primary = () => container.querySelector(".launch-button--primary")?.textContent;
    expect(primary()).toBe(translate("ui_enterApp"));
    await rerender({ failed: true, stillPreparing: false, showCards: false });
    expect(primary()).toBe(translate("downloads_actions_retry"));
  });

  beforeEach(() => {
    vi.useFakeTimers();
    store.settings = {
      ...store.settings,
      appLockEnabled: false,
      appLockPin: "",
    };
  });

  afterEach(() => {
    cleanup();
    applyAppLanguage("en");
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    store.settings = {
      ...store.settings,
      appLockEnabled: false,
      appLockPin: "",
    };
  });

  test("ringFull without app lock exits after the short dwell and the dissolve handoff", async () => {
    const onReady = vi.fn();

    render(SplashScreen, {
      props: {
        mode: "loading",
        ringFull: true,
        showCards: false,
        onReady,
      },
    });

    expect(screen.getByRole("button", { name: /dismiss splash screen/i })).toBeTruthy();

    await vi.advanceTimersByTimeAsync(799);
    expect(onReady).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  test("showCards=false skips the decorative sky field", () => {
    const { container } = render(SplashScreen, {
      props: {
        mode: "loading",
        showCards: false,
      },
    });

    expect(container.querySelector(".ep-sky")).toBeNull();
  });

  test("lock-enabled flow reveals the unlock path instead of auto-exiting", async () => {
    const onReady = vi.fn();
    store.settings = {
      ...store.settings,
      appLockEnabled: true,
      appLockPin: "1234",
    };

    const { container } = render(SplashScreen, {
      props: {
        mode: "loading",
        ringFull: true,
        showCards: false,
        onReady,
      },
    });

    await vi.advanceTimersByTimeAsync(399);
    expect(onReady).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(screen.getByRole("button", { name: /unlock/i })).toBeTruthy();
    expect(container.querySelectorAll(".pin-cell")).toHaveLength(4);
    expect(onReady).not.toHaveBeenCalled();
  });

  test("renders the configured PIN length and dismisses through the idle callback", async () => {
    const onDismiss = vi.fn();
    store.settings = { ...store.settings, appLockEnabled: true, appLockPin: "123456" };
    const { container } = render(SplashScreen, { props: { mode: "idle", showCards: false, onDismiss } });
    expect(container.querySelectorAll(".pin-cell")).toHaveLength(6);
    await tick();
    for (const digit of "123456") window.dispatchEvent(new KeyboardEvent("keydown", { key: digit, bubbles: true }));
    await vi.advanceTimersByTimeAsync(620);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  test("failure state exposes retry and bypass actions with alert semantics", () => {
    render(SplashScreen, {
      props: {
        mode: "loading",
        failed: true,
        failureTitle: "Could not reach server",
        failureDetail: "Epigraph couldn't reach the selected local profile.",
        showCards: false,
      },
    });

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: /retry/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: translate("startup_enterAnyway") })).toBeTruthy();
  });

  describe("app lock over a ready shell", () => {
    const lock = () => { store.settings = { ...store.settings, appLockEnabled: true, appLockPin: "1234" }; };
    const press = (key: string, init: KeyboardEventInit = {}) =>
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
    const typePin = (pin: string) => { for (const digit of pin) press(digit); };

    test("keeps keys from the app under it until the PIN is entered", async () => {
      installLaunchLockGuard();
      const appKeys = vi.fn();
      window.addEventListener("keydown", appKeys, true);
      try {
        lock();
        const onReady = vi.fn();
        const { container } = render(SplashScreen, { props: { interactive: false, ringFull: true, showCards: false, onReady } });
        await tick();
        expect(isLaunchLocked()).toBe(true);
        expect(container.querySelector<HTMLElement>(".ep-launch")?.style.pointerEvents).toBe("auto");

        press(",", { ctrlKey: true });
        press("k", { ctrlKey: true });
        press("Tab");
        expect(appKeys).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(400);
        typePin("1234");
        await vi.advanceTimersByTimeAsync(620);
        expect(onReady).toHaveBeenCalledOnce();
        expect(isLaunchLocked()).toBe(false);
        press("k", { ctrlKey: true });
        expect(appKeys).toHaveBeenCalledOnce();
      } finally {
        window.removeEventListener("keydown", appKeys, true);
      }
    });

    test("lets the shell take input when no lock is set", async () => {
      const { container } = render(SplashScreen, { props: { interactive: false, ringFull: true, showCards: false } });
      await tick();
      expect(isLaunchLocked()).toBe(false);
      expect(container.querySelector<HTMLElement>(".ep-launch")?.style.pointerEvents).toBe("none");
    });

    test("Enter anyway asks for the PIN, then enters; Esc goes back to the error", async () => {
      lock();
      const onBypass = vi.fn();
      const onReady = vi.fn();
      const { container } = render(SplashScreen, { props: { failed: true, showCards: false, onBypass, onReady } });
      const enterAnyway = () => screen.getByRole("button", { name: translate("startup_enterAnyway") });

      enterAnyway().click();
      await tick();
      expect(onBypass).not.toHaveBeenCalled();
      expect(container.querySelectorAll(".pin-cell")).toHaveLength(4);

      press("Escape");
      await tick();
      expect(container.querySelector(".pin-cell")).toBeNull();
      expect(screen.getByRole("alert")).toBeTruthy();

      enterAnyway().click();
      await tick();
      typePin("1234");
      await vi.advanceTimersByTimeAsync(620);
      expect(onBypass).toHaveBeenCalledOnce();
      expect(onReady).not.toHaveBeenCalled();
    });

    test("Server settings asks for the PIN first", async () => {
      lock();
      const onOpenServerSettings = vi.fn();
      const { container } = render(SplashScreen, { props: { failed: true, showCards: false, onOpenServerSettings } });

      screen.getByRole("button", { name: translate("startup_serverSettings") }).click();
      await tick();
      expect(onOpenServerSettings).not.toHaveBeenCalled();
      typePin("9999");
      await tick();
      expect(onOpenServerSettings).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(600);
      typePin("1234");
      await tick();
      expect(onOpenServerSettings).toHaveBeenCalledOnce();
      expect(container.querySelector(".pin-cell")).toBeNull();
    });
  });
});
