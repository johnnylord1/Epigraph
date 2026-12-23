<script lang="ts">
  import { onMount } from "svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { setNavPage, setSettingsOpen, store } from "../../store/state.svelte";
  import { localProfileDisplayName } from "../../lib/localProfiles";
  import { flyBrandMark, SPLASH_EXIT_EVENT } from "../../lib/motion/motion";
  import EpigraphMark from "../ui/EpigraphMark.svelte";
  import SkyField from "../ui/SkyField.svelte";
  import LaunchFailureMark from "./LaunchFailureMark.svelte";
  import WindowControlsInline from "./WindowControlsInline.svelte";
  import { handleWindowDragMouseDown } from "../../lib/tauri/windowDrag";
  import { holdLaunchLock } from "../../lib/launchLockGuard";

  interface Props {
    mode?: "loading" | "idle";
    interactive?: boolean;
    ringFull?: boolean;
    failed?: boolean;
    stillPreparing?: boolean;
    notConfigured?: boolean;
    failureTitle?: string;
    failureDetail?: string;
    statusText?: string;
    profileLabel?: string;
    serverLabel?: string;
    showCards?: boolean;
    showFps?: boolean;
    onReady?: () => void;
    onRetry?: () => void;
    onBypass?: () => void;
    onDismiss?: () => void;
    onOpenServerSettings?: () => void;
  }

  let {
    mode = "loading",
    interactive = true,
    ringFull = false,
    failed = false,
    stillPreparing = false,
    notConfigured = false,
    failureTitle,
    failureDetail = "",
    statusText,
    profileLabel,
    serverLabel,
    showCards = true,
    showFps = false,
    onReady,
    onRetry,
    onBypass,
    onDismiss,
    onOpenServerSettings,
  }: Props = $props();

  const EXIT_MS = 620;
  const POST_READY_DWELL_MS = 180;
  const PIN_REVEAL_MS = 400;
  const RETRY_DELAY_SECONDS = 15;
  const lockEnabled = $derived(store.settings.appLockEnabled && (store.settings.appLockPin?.length ?? 0) >= 4);
  const pinLength = $derived(Math.max(4, store.settings.appLockPin?.length || 6));
  const canDismissIdle = $derived(
    !failed && !notConfigured && !lockEnabled &&
      (mode === "idle" ? !!onDismiss : ringFull && !!onReady),
  );
  const profileFailed = $derived(failed && !notConfigured);
  let pinUnlocked = $state(false);
  // An error-screen action taken while locked (Enter anyway, Server settings) waits for the PIN.
  let pendingUnlockAction = $state<"bypass" | "settings" | null>(null);
  // While the PIN is owed, the lock owns the window: it takes every click and key, even once the
  // shell under it is ready and the splash would otherwise let input through.
  const locked = $derived(lockEnabled && !pinUnlocked);
  // The PIN shows once the server is ready, or as soon as the shell is (a library snapshot), so a
  // locked app never sits on the loading screen while it could be unlocked.
  const pinDue = $derived(locked && (mode === "idle" || ringFull || !interactive || pendingUnlockAction !== null));
  const visualState = $derived.by(() => {
    if (pendingUnlockAction) return "pin";
    if (failed || notConfigured) return "error";
    if (mode === "idle") return locked ? "pin" : "idle";
    if (pinDue) return pinVisible ? "pin" : "loading";
    return ringFull ? "idle" : "loading";
  });
  const loadingLabel = $derived(visualState === "idle" || ringFull ? $_("ui_ready") : (statusText || $_("startup_initializing")));
  const failureLabel = $derived(
    notConfigured
      ? (failureTitle || $_("startup_notConfigured"))
      : (failureTitle || $_("startup_connectionInterrupted")),
  );
  const displayedProfile = $derived(localProfileDisplayName(
    profileLabel?.trim() || store.runtimeResolvedLocalProfileMeta?.label || "MAIN",
    $_,
  ));
  const displayedServer = $derived(formatServerLabel(serverLabel?.trim() || store.runtimeServerUrl || store.settings.serverUrl || "Local server"));
  const progressValue = $derived(ringFull ? 100 : statusText?.toLowerCase().includes("opening") ? 82 : 38);
  const politeAnnouncement = $derived.by(() => {
    if (retryAnnouncement) return $_("startup_retrying");
    if (failed || notConfigured) return "";
    if (visualState === "pin") return $_("ui_pinRequired");
    if (visualState === "idle") return $_("ui_ready");
    return loadingLabel;
  });
  const assertiveAnnouncement = $derived(
    failed || notConfigured ? `${failureLabel}${failureDetail ? `. ${failureDetail}` : ""}` : "",
  );

  let splashRoot = $state<HTMLElement | null>(null);
  let launchTitlebar = $state<HTMLElement | null>(null);
  let pinEntry = $state("");
  let pinShake = $state(false);
  let pinIncorrect = $state(false);
  let pinVisible = $state(false);
  let exiting = $state(false);
  let retryAnnouncement = $state(false);
  let retryCountdown = $state<number | null>(null);
  let exitLock = false;

  function formatServerLabel(value: string): string {
    try {
      const url = new URL(value);
      return `${url.hostname}${url.port ? `:${url.port}` : ""}`;
    } catch {
      return value;
    }
  }

  function triggerExit(callback?: () => void) {
    if (exitLock) return;
    exitLock = true;
    flyBrandMark(splashRoot?.querySelector<HTMLElement>(".brand-mark"), document.querySelector<HTMLElement>(".n-sidebar__brand img"));
    exiting = true;
    window.dispatchEvent(new CustomEvent(SPLASH_EXIT_EVENT));
    window.setTimeout(() => callback?.(), EXIT_MS);
  }

  function clearPinShakeLater() {
    window.setTimeout(() => { pinShake = false; }, 500);
  }

  function submitPin() {
    if (pinEntry.length < pinLength) return;
    if (pinEntry === store.settings.appLockPin) {
      pinUnlocked = true;
      pinEntry = "";
      const action = pendingUnlockAction;
      pendingUnlockAction = null;
      if (action === "bypass") triggerExit(onBypass);
      else if (action === "settings") openServerSettings();
      else if (mode === "idle" || ringFull) triggerExit(mode === "idle" ? onDismiss : onReady);
      return;
    }
    pinIncorrect = true;
    pinShake = true;
    pinEntry = "";
    clearPinShakeLater();
  }

  function handlePinKeydown(event: KeyboardEvent) {
    if (event.target instanceof Element && event.target.closest(".launch-titlebar")) return;
    if (event.key === "Escape" && pendingUnlockAction) {
      event.preventDefault();
      pendingUnlockAction = null;
      pinIncorrect = false;
      pinEntry = "";
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      submitPin();
      return;
    }
    if (event.key === "Backspace") {
      event.preventDefault();
      pinEntry = pinEntry.slice(0, -1);
      return;
    }
    if (/^\d$/.test(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      pinIncorrect = false;
      pinEntry = (pinEntry + event.key).slice(0, pinLength);
      if (pinEntry.length === pinLength) submitPin();
    }
  }

  function handleRetry() {
    retryCountdown = null;
    retryAnnouncement = true;
    onRetry?.();
  }

  function handleBypass() {
    if (locked) {
      pendingUnlockAction = "bypass";
      return;
    }
    onBypass?.();
  }

  function handleServerSettings() {
    if (locked) {
      pendingUnlockAction = "settings";
      return;
    }
    openServerSettings();
  }

  function openServerSettings() {
    if (onOpenServerSettings) {
      onOpenServerSettings();
      return;
    }
    setNavPage("settings");
    setSettingsOpen(true);
  }

  function handleRootClick() {
    if (visualState !== "idle" || lockEnabled) return;
    triggerExit(mode === "idle" ? onDismiss : onReady);
  }

  function handleReadyKeydown(event: KeyboardEvent) {
    if (event.target instanceof Element && event.target.closest(".launch-titlebar")) return;
    if (visualState !== "idle" || lockEnabled || ["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"].includes(event.key)) return;
    if (event.key === "Enter" || event.key === " ") event.preventDefault();
    triggerExit(mode === "idle" ? onDismiss : onReady);
  }

  $effect(() => {
    if (!pinDue) {
      pinVisible = false;
      return;
    }
    if (mode === "idle" || pendingUnlockAction) {
      pinVisible = true;
      return;
    }
    const timeout = window.setTimeout(() => { pinVisible = true; }, PIN_REVEAL_MS);
    return () => window.clearTimeout(timeout);
  });

  $effect(() => {
    if (!locked || exiting) return;
    return holdLaunchLock({
      onKeydown: (event) => { if (visualState === "pin") handlePinKeydown(event); },
      roots: () => [launchTitlebar, splashRoot],
    });
  });

  $effect(() => {
    if (visualState !== "idle" || lockEnabled) return;
    window.addEventListener("keydown", handleReadyKeydown);
    return () => window.removeEventListener("keydown", handleReadyKeydown);
  });

  $effect(() => {
    if (mode !== "loading" || !ringFull || failed || notConfigured) return;
    if (lockEnabled && !pinUnlocked) return;
    const timeout = window.setTimeout(() => { triggerExit(onReady); }, POST_READY_DWELL_MS);
    return () => window.clearTimeout(timeout);
  });

  $effect(() => {
    if (!canDismissIdle) return;
    const timeout = window.setTimeout(() => splashRoot?.focus(), 50);
    return () => window.clearTimeout(timeout);
  });

  $effect(() => {
    if (!failed || notConfigured) {
      retryCountdown = null;
      return;
    }
    let remaining = RETRY_DELAY_SECONDS;
    retryCountdown = remaining;
    const timer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(timer);
        retryCountdown = null;
        handleRetry();
      } else {
        retryCountdown = remaining;
      }
    }, 1000);
    return () => window.clearInterval(timer);
  });

  $effect(() => {
    if (!retryAnnouncement) return;
    const timeout = window.setTimeout(() => { retryAnnouncement = false; }, 1400);
    return () => window.clearTimeout(timeout);
  });

  onMount(() => {
    let mountedRaf = requestAnimationFrame(() => {
      mountedRaf = requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("epigraph:splash-mounted")));
    });
    return () => window.cancelAnimationFrame(mountedRaf);
  });
</script>

{#snippet SplashContent()}
  <div class="launch-announcements">
    <span class="sr-only" aria-live="polite" aria-atomic="true">{politeAnnouncement}</span>
    {#if assertiveAnnouncement}<span class="sr-only" role="alert">{assertiveAnnouncement}</span>{/if}
  </div>

  {#if showCards}<SkyField count={profileFailed ? 160 : 180} seed={profileFailed ? 31 : mode === "idle" ? 23 : 11} />{/if}

  {#if showFps}<span class="launch-fps" aria-hidden="true">Epigraph</span>{/if}

  {#if visualState === "loading" || visualState === "idle"}
    <section class="launch-content launch-opening" aria-label={$_("ui_splashState")}>
      <EpigraphMark size={96} className="brand-mark" />
      <div class="launch-wordmark">Epigraph</div>
      <div class="launch-status" aria-live="off">{loadingLabel}</div>
      <div class="launch-progress" class:is-ready={visualState === "idle"} role="progressbar" aria-label={loadingLabel} aria-valuemin="0" aria-valuemax="100" aria-valuenow={progressValue}>
        <span style:--progress={`${progressValue}%`}></span>
      </div>
      {#if visualState === "idle"}<p class="launch-hint">{$_("ui_pressAnyKey")}</p>{/if}
    </section>
  {:else if visualState === "pin"}
    <section class="launch-content launch-lock" aria-label={$_("ui_pinRequired")}>
      <EpigraphMark size={72} className="brand-mark" />
      <h1>{$_("startup_lockedTitle")}</h1>
      <p class="launch-detail">{$_("startup_enterPin")}</p>
      <div class="pin-cells" class:is-shaking={pinShake} role="group" aria-label={$_("ui_pinRequired")} aria-live="off">
        {#each Array.from({ length: pinLength }, (_, index) => index) as index (index)}
          <span class="pin-cell" class:is-filled={index < pinEntry.length} class:is-current={index === pinEntry.length && !pinShake}><i></i></span>
        {/each}
      </div>
      <span class="pin-feedback" aria-live="polite">{pinIncorrect ? $_("startup_pinIncorrect") : ""}</span>
      <button type="button" class="launch-button launch-button--primary" onclick={submitPin}>{$_("ui_unlock")}</button>
    </section>
  {:else}
    <section class="launch-content launch-error" aria-label={failureLabel}>
      {#if profileFailed}
        <LaunchFailureMark />
      {:else}
        <EpigraphMark size={72} className="brand-mark" />
      {/if}
      <div class="launch-error-copy">
        <h1>{failureLabel}</h1>
        {#if failureDetail}<p class="launch-detail">{failureDetail}</p>{/if}
        <div class="launch-actions">
          {#if stillPreparing}
            <button type="button" class="launch-button launch-button--primary" onclick={handleBypass}>{$_("ui_enterApp")}</button>
            <button type="button" class="launch-button" onclick={handleRetry}>{$_("downloads_actions_retry")}</button>
          {:else}
            <button type="button" class="launch-button launch-button--primary" onclick={handleRetry}>{$_("downloads_actions_retry")}</button>
            <button type="button" class="launch-button" onclick={handleBypass}>{$_(profileFailed ? "startup_enterAnyway" : "ui_enterApp")}</button>
          {/if}
        </div>
        <div class="launch-error-meta">
          {#if retryCountdown !== null}<span role="status">{$_("startup_retryingIn", { seconds: retryCountdown })}</span>{/if}
          <button type="button" class="launch-settings" onclick={handleServerSettings}>{$_("startup_serverSettings")}</button>
        </div>
      </div>
    </section>
  {/if}

  <footer class="launch-foot" aria-label={`${$_("startup_profile", { name: displayedProfile })}, ${displayedServer}`}>
    <span class="launch-foot-dot" class:is-error={visualState === "error"} class:is-ready={visualState === "idle"}></span>
    <span><strong>{$_("startup_profile", { name: displayedProfile })}</strong> <i>·</i> {displayedServer}</span>
  </footer>
{/snippet}

{#if (interactive || locked) && !exiting && (mode === "loading" || onDismiss)}
  <!-- Keep native controls outside the dismiss button and its keyboard handlers. -->
  <!-- svelte-ignore a11y_no_static_element_interactions: native window drag region -->
  <header class="launch-titlebar" data-theme="nocturne" data-tauri-drag-region bind:this={launchTitlebar}
    onmousedown={(event) => handleWindowDragMouseDown(event, "button, [data-no-window-drag]")}>
    <WindowControlsInline variant="titlebar" />
  </header>
{/if}

{#if canDismissIdle}
  <div
    role="button"
    tabindex="0"
    class="epigraph-port--splash ep-launch"
    data-theme="nocturne"
    class:is-exiting={exiting}
    data-state={visualState}
    style:pointer-events={interactive || locked ? "auto" : "none"}
    bind:this={splashRoot}
    aria-label={$_("ui_dismissSplashScreen")}
    onclick={handleRootClick}
    onkeydown={handleReadyKeydown}
  >
    {@render SplashContent()}
  </div>
{:else}
  <main
    class="epigraph-port--splash ep-launch"
    data-theme="nocturne"
    class:is-exiting={exiting}
    class:is-profile-failure={profileFailed}
    data-state={visualState}
    style:pointer-events={interactive || locked ? "auto" : "none"}
    bind:this={splashRoot}
    aria-label={$_("ui_epigraphSplashScreen")}
  >
    {@render SplashContent()}
  </main>
{/if}

<style>
  .launch-titlebar {
    position: fixed;
    inset: 0 0 auto;
    z-index: 2001;
    display: flex;
    justify-content: flex-end;
    height: var(--ep-tb-h);
  }

  .ep-launch {
    position: fixed;
    inset: 0;
    z-index: 2000;
    width: 100%;
    height: 100dvh;
    min-height: 600px;
    border: 0;
    padding: 0;
    overflow: hidden;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    padding-bottom: 46px;
    color: var(--ep-ink-1);
    background: var(--ep-bg-base);
    font-family: var(--ep-font-ui);
    text-align: center;
    cursor: default;
    -webkit-font-smoothing: antialiased;
    transition: opacity 620ms var(--ep-ease-out), filter 620ms var(--ep-ease-out), transform 620ms var(--ep-ease-out);
  }
  .ep-launch::before,
  .ep-launch::after { content: none !important; display: none !important; }
  .ep-launch.is-exiting { opacity: 0; filter: blur(6px); transform: scale(1.015); pointer-events: none; }
  .ep-launch :global(.ep-sky) { z-index: 0; --ep-sky-opacity: 1; }
  .ep-launch :global(.ep-sky__wash) { inset: -20%; background: none; }
  .ep-launch :global(.ep-sky__wash)::before,
  .ep-launch :global(.ep-sky__wash)::after {
    content: "";
    position: absolute;
    border-radius: 50%;
    filter: blur(110px);
    mix-blend-mode: screen;
  }
  .ep-launch :global(.ep-sky__wash)::before {
    left: 30%; top: 18%; width: 46%; height: 50%;
    background: var(--ep-fr-sky-a); opacity: .34;
  }
  .ep-launch :global(.ep-sky__wash)::after {
    left: 52%; top: 50%; width: 34%; height: 40%;
    background: var(--ep-fr-sky-b); opacity: .3;
  }
  .ep-launch[data-state="error"] :global(.ep-sky) { opacity: .65; filter: saturate(.5); }
  .launch-announcements { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .launch-content { position: relative; z-index: 1; width: min(560px, calc(100% - 48px)); display: flex; flex-direction: column; align-items: center; }
  .launch-content :global(.brand-mark) { width: auto; flex: none; filter: none; }
  .launch-opening :global(.brand-mark) { animation: launch-mark-reveal 680ms var(--ep-ease-out) both; }
  .launch-error :global(.brand-mark) { filter: saturate(.3); }
  .launch-wordmark { margin-top: 26px; font: 600 21px/28px var(--ep-font-ui); letter-spacing: -.015em; }
  .launch-status { margin-top: 26px; color: var(--ep-ink-2); font-size: 13.5px; line-height: 20px; }
  .launch-progress { width: 168px; height: 2px; margin-top: 14px; overflow: hidden; background: var(--ep-track); }
  .launch-progress.is-ready { visibility: hidden; }
  .launch-progress span { display: block; width: var(--progress); height: 100%; background: var(--ep-accent); transition: width 450ms var(--ep-ease-out); }
  .launch-hint { margin: 6px 0 0; color: var(--ep-ink-3); font-size: 12px; }

  .launch-lock h1,
  .launch-error h1 { margin: 30px 0 0; color: var(--ep-ink-1); font: 600 26px/32px var(--ep-font-ui); letter-spacing: -.02em; text-wrap: balance; }
  .launch-detail { max-width: 46ch; margin: 8px 0 0; color: var(--ep-ink-2); font-size: 13px; line-height: 1.6; text-wrap: balance; }
  .pin-cells { margin-top: 30px; display: flex; align-items: center; justify-content: center; gap: 10px; }
  .pin-cell { box-sizing: border-box; width: 42px; height: 50px; border: 1px solid transparent; border-radius: var(--ep-radius-lg); display: grid; place-items: center; background: var(--ep-bg-lift); transition: border-color 140ms var(--ep-ease-out), background-color 140ms var(--ep-ease-out), transform 140ms var(--ep-ease-out); }
  .pin-cell.is-current { border-color: var(--ep-accent); }
  .pin-cell.is-current i { width: 2px; height: 18px; background: var(--ep-accent); }
  .pin-cell.is-filled i {
    width: 16px; height: 16px; background: var(--ep-ink-1);
    clip-path: polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%);
  }
  .pin-cells.is-shaking .pin-cell { border-color: var(--ep-danger); }
  .pin-feedback { min-height: 20px; margin-top: 8px; color: var(--ep-danger); font: 500 12px/16px var(--ep-font-ui); }
  .pin-cells.is-shaking { animation: pin-shake 360ms ease-in-out; }
  .launch-actions { margin-top: 22px; display: flex; align-items: center; justify-content: center; gap: 8px; }
  .launch-button { min-height: 36px; padding: 0 12px; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-2); background: transparent; font: 500 12px/1 var(--ep-font-ui); cursor: default; transition: color 140ms var(--ep-ease-out), background-color 140ms var(--ep-ease-out); }
  .launch-button:hover { color: var(--ep-ink-1); background: var(--ep-hover); }
  .launch-button--primary { color: var(--ep-on-accent); background: var(--ep-accent); }
  .launch-button--primary:hover { color: var(--ep-on-accent); background: var(--ep-accent-deep); }
  .launch-button:focus-visible,
  .launch-settings:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 2px; }
  .launch-lock .launch-button { min-width: 100px; margin-top: 12px; }
  .launch-error .launch-actions { margin-top: 24px; }
  .launch-error-meta { width: min(420px, 100%); min-height: 34px; margin-top: 12px; display: flex; align-items: center; justify-content: center; gap: 16px; color: var(--ep-ink-3); font-size: 11px; }
  /* The approved boot-error board quiets the field and its violet cloud only while a profile is down. */
  .ep-launch.is-profile-failure {
    background: radial-gradient(ellipse 90% 70% at 50% 42%, var(--ep-bg-canvas), var(--ep-bg-base) 70%);
  }
  .ep-launch.is-profile-failure :global(.ep-sky) { --ep-sky-opacity: .45; opacity: 1; filter: none; }
  .ep-launch.is-profile-failure :global(.ep-sky__wash)::before {
    background: var(--ep-fr-sky-a); opacity: .38; filter: blur(110px) saturate(.3);
  }
  .ep-launch.is-profile-failure :global(.failure-mark > .failure-mark-stack > .brand-mark) {
    filter: saturate(.25); opacity: .7; animation: none;
  }
  .launch-error-copy { display: contents; }
  .is-profile-failure .launch-error-copy {
    display: flex; flex-direction: column; align-items: center; width: 100%;
    animation: launch-failure-arrival 900ms 470ms cubic-bezier(.16, 1, .3, 1) both;
  }
  .ep-launch.is-profile-failure :global(.failure-mark) {
    animation: launch-failure-arrival 900ms 200ms cubic-bezier(.16, 1, .3, 1) both;
  }
  @keyframes launch-failure-arrival { from { opacity: 0; transform: translateY(12px); filter: blur(6px); } }

  /* Keep the existing 36px hit target; the inset paints the board's 32px control and 26px gap. */
  .launch-error .launch-actions .launch-button {
    position: relative; isolation: isolate; padding-inline: 14px; border-radius: 8px;
    font-size: 13px; background: transparent;
  }
  .launch-error .launch-actions .launch-button--primary { font-weight: 600; }
  .launch-error .launch-actions .launch-button::before {
    content: ""; position: absolute; inset: 2px 0; z-index: -1; pointer-events: none;
    border-radius: inherit; background: transparent; transition: background-color 140ms var(--ep-ease-out);
  }
  .launch-error .launch-actions .launch-button:hover::before { background: var(--ep-hover); }
  .launch-error .launch-actions .launch-button--primary::before { background: var(--ep-accent); }
  .launch-error .launch-actions .launch-button--primary:hover::before { background: var(--ep-accent-deep); }
  .launch-error .launch-error-meta { min-height: 0; margin-top: 11px; font-size: 12px; }
  @media (620px <= height <= 680px) {
    .ep-launch.is-profile-failure .launch-error h1 { margin-top: 30px; font-size: 26px; line-height: 32px; }
    .ep-launch.is-profile-failure .launch-foot { bottom: 28px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .ep-launch.is-profile-failure :global(.failure-mark) { animation: none; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .ep-launch.is-profile-failure :global(.failure-mark) { animation: none; }

  .launch-settings { padding: 5px 4px; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-accent); background: transparent; font: inherit; cursor: default; }
  .launch-settings:hover { color: var(--ep-ink-1); background: var(--ep-hover); }
  .launch-foot { position: absolute; right: 24px; bottom: 28px; left: 24px; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 10px; color: var(--ep-ink-3); font-size: 12px; line-height: 1.4; }
  .launch-foot strong { color: var(--ep-ink-2); font-weight: 500; }
  .launch-foot i { padding: 0 4px; color: var(--ep-ink-3); font-style: normal; }
  .launch-foot-dot { width: 6px; height: 6px; flex: none; border-radius: 50%; background: var(--ep-accent); animation: launch-breathe 1400ms ease-in-out infinite alternate; }
  .launch-foot-dot.is-ready { background: var(--ep-ok); animation: none; }
  .launch-foot-dot.is-error { background: var(--ep-danger); animation: none; }
  .launch-fps { position: absolute; top: 14px; right: 16px; z-index: 1; color: var(--ep-ink-3); font: 10px/1 var(--ep-font-mono); }

  @keyframes launch-breathe { to { opacity: .3; } }
  @keyframes pin-shake { 20%, 60% { transform: translateX(-6px); } 40%, 80% { transform: translateX(6px); } }
  @keyframes launch-mark-reveal { from { opacity: 0; clip-path: inset(0 0 100% 0); } to { opacity: 1; clip-path: inset(0); } }

  @media (max-width: 600px) {
    .launch-content { width: calc(100% - 32px); }
    .pin-cells { gap: 5px; }
    .pin-cell { width: 38px; height: 46px; }
    .launch-error-meta { flex-direction: column; gap: 3px; }
    .launch-foot { right: 12px; bottom: 14px; left: 12px; font-size: 10px; }
  }
  @media (max-height: 680px) {
    .launch-content :global(.brand-mark) { max-height: 72px; }
    .launch-wordmark { margin-top: 4px; }
    .launch-status { margin-top: 18px; }
    .launch-lock h1, .launch-error h1 { margin-top: 20px; font-size: 22px; line-height: 28px; }
    .pin-cells { margin-top: 18px; }
    .launch-foot { bottom: 18px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .ep-launch, .ep-launch *, .ep-launch *::before, .ep-launch *::after { animation: none !important; transition-duration: 0.01ms !important; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .ep-launch,
  :global(html[data-epigraph-reduced-motion="true"]) .ep-launch *,
  :global(html[data-epigraph-reduced-motion="true"]) .ep-launch *::before,
  :global(html[data-epigraph-reduced-motion="true"]) .ep-launch *::after { animation: none !important; transition-duration: 0.01ms !important; }
</style>
