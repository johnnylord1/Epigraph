<script lang="ts">
  import { QrCode } from "phosphor-svelte";
  import { onMount, tick, untrack, type Component } from "svelte";
  import { CaretLeft, ArrowsClockwise, Book, BookOpenText, Books, CaretRight, Check, Desktop, DeviceMobile, Key, Laptop, WifiHigh, WarningCircle, X } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { arrive, enterElements, findByData, motionFade, motionFly, pulse, prefersReducedMotion, spring } from "../../lib/motion/firstRunMotion";
  import { bringJoinedComics, firstRunSyncReadinessKey, refreshFirstRunSyncLibrary, type FirstRunSyncHoldings } from "../../lib/setup/firstRunSyncReadiness";
  import { cancelPeerSync, pairedPeerPresent, startFirstRunBackgroundSync } from "../../lib/setup/firstRunBackgroundSync.svelte";
  import {
    listenSyncdPairingStatus,
    listenSyncdReplicationState,
    syncdConnectWithBootstrap,
    syncdGetReplicationState,
    syncdGetSyncProgressIfRunning,
    syncdListDiscoveryCandidates,
    syncdListPairedDevicesIfRunning,
    syncdResolvePairingPin,
    type SyncdConnectState,
    type SyncdDesktopDiscoveryCandidate,
    type SyncdHostPairingState,
    type SyncdReplicationScopeCheckpoint,
    type SyncdReplicationSnapshot,
    type SyncdSyncProgress,
  } from "../../lib/syncdDesktop";
  import { formatVerificationCode } from "../../lib/syncPairingVerification";
  import FirstRunTitle from "./FirstRunTitle.svelte";

  interface Props {
    profileId?: string | null;
    onReadyChange?: (ready: boolean) => void;
    onBack?: () => void;
    onContinue?: () => void;
    startWithPhone?: boolean;
    advanceWhenReady?: boolean;
    /** Defers pairing without changing the chosen setup path. */
    onSkip?: () => void;
  }

  let { profileId = null, startWithPhone = false, advanceWhenReady = false, onReadyChange = () => {}, onBack = () => {}, onContinue = () => {}, onSkip }: Props = $props();

  type Stage = "scan" | "code" | "approval" | "syncing" | "done" | "rejected";
  const PIN_LENGTH = 6;
  const SCAN_INTERVAL_MS = 4000;
  const PROGRESS_INTERVAL_MS = 2000;
  const PEER_INTERVAL_MS = 3000;
  /* Reads in a row without the peer before it counts as gone, so a Core restart does not end the sync. */
  const PEER_MISSES_TO_LEAVE = 2;

  let stage = $state<Stage>("scan");
  let candidates = $state<SyncdDesktopDiscoveryCandidate[]>([]);
  let scanned = $state(false);
  let target = $state<SyncdDesktopDiscoveryCandidate | null>(null);
  let digits = $state<string[]>(Array(PIN_LENGTH).fill(""));
  let pinError = $state<string | null>(null);
  let connecting = $state(false);
  let connectState = $state<SyncdConnectState | null>(null);
  let snapshot = $state<SyncdReplicationSnapshot | null>(null);
  let libraryError = $state(false);
  let libraryRetry = $state(0);
  let libraryRead = $state(false);
  let holdings = $state<FirstRunSyncHoldings | undefined>();
  /* Another computer's comics are added by this window after its library is live. */
  let bringingComics = $state(false);
  /* Comics are read back before Core finishes importing them; a pending import proves they came. */
  let comicsArrived = $state(false);
  /* What Core still has to put into Suwayomi; null when Core is not running or too old to say. */
  let progress = $state<SyncdSyncProgress | null>(null);
  let progressChecked = $state(false);
  let ready = $state(false);
  let slotsElement = $state<HTMLDivElement>();
  let bodyElement = $state<HTMLDivElement>();
  let remotePairing = $state(untrack(() => startWithPhone));
  type PhoneScene = { qr: string | null; code: string | null; connected: boolean };
  let phoneScene = $state<PhoneScene>({ qr: null, code: null, connected: false });
  type PanelComponent = Component<{ profileId?: string | null; scopeLabel: string; presentation?: "modal" | "embedded"; autoStartHost?: boolean; onReadyChange?: (ready: boolean) => void; onPairingSceneChange?: (scene: PhoneScene) => void }>;
  let OtherWaysPanel = $state<PanelComponent | null>(null);
  let otherWaysReady = $state(false);
  /* Continue never waits for the sync: while it runs, it offers to let it finish in the background. */
  let backgroundPrompt = $state(false);
  let continuedInBackground = $state(false);
  /* A phone or computer that paired with this computer's Core. Both sides then publish their
     libraries and Core merges them, so nothing here waits for a remote bootstrap. */
  let hostPeer = $state<{ name: string; platform: string; deviceId: string | null } | null>(null);
  /* Why the step is back at choosing a device: the peer forgot this computer, or the user cancelled. */
  let notice = $state<string | null>(null);
  /* Only a pairing made during this visit moves on by itself; coming back to a device that was
     already paired leaves the way forward to the user. */
  let pairedHere = $state(false);
  let firstScanDone = false;
  /* Devices that stayed paired after a sync was cancelled here; none of them takes its place. */
  let ignorePaired = false;
  const ignoredPeers = new Set<string>();
  let cancelling = $state(false);
  let cancelError = $state(false);

  const targetName = $derived(target?.deviceName ?? target?.instanceName ?? connectState?.remoteDeviceName ?? hostPeer?.name ?? $_("firstRun.sync.otherComputer"));
  const peerIsPhone = $derived(hostPeer?.platform === "android");
  const hostProgressKey = $derived(hostPeer && profileId
    ? JSON.stringify([profileId, snapshot?.comicsScopeCheckpoint ?? null, snapshot?.booksScopeCheckpoint ?? null, snapshot?.novelsScopeCheckpoint ?? null])
    : null);
  const pin = $derived(digits.join(""));
  /* Empty when the other computer predates per-claim codes; it then asks for approval without one. */
  const verification = $derived(formatVerificationCode(connectState?.verificationCode));
  /* Live replication has replayed every scope, so one that never got a checkpoint had nothing to
     bring. A computer that hosted the pairing reads its library back instead and has no checkpoints. */
  type ScopeState = "ready" | "empty" | "syncing" | "importing" | "background" | "connecting";
  function scopeState(checkpoint: SyncdReplicationScopeCheckpoint | null | undefined, held: number | undefined): ScopeState {
    if (checkpoint || (libraryRead && held)) return "ready";
    if (!libraryRead) return "syncing";
    return hostPeer ? "ready" : "empty";
  }
  /* Synced comics become Suwayomi works through Core's import; the step is ready once the library,
     its categories and assignments are applied. Chapter progress (tens of thousands of rows after
     a first sync), details and chapter lists of imported works keep arriving afterwards, and synced
     tracker logins keep signing in, without holding the step. An older Core reports only the total. */
  /* A phone reports what it still has to send once a sync run sent what it could; until then
     Core's counts can read zero only because nothing has arrived yet. A newer phone sends its
     library first and says when only reading state is left, so the step waits for that part only;
     an older phone or Core reports the total alone. */
  const uploadsDone = $derived.by(() => {
    if (!peerIsPhone || !progress) return true;
    if (typeof progress.pendingLibraryUploads === "number") return progress.pendingLibraryUploads === 0;
    return progress.pendingUploads === undefined || progress.pendingUploads === 0;
  });
  const pendingCatalog = $derived(progress ? (progress.pendingCatalogProjections ?? progress.pendingProjections) : 0);
  const finishing = $derived(
    (progress?.pendingDetails ?? 0) > 0 || (progress?.pendingProjections ?? 0) > 0 || (peerIsPhone && (progress?.pendingUploads ?? 0) > 0),
  );
  const applied = $derived(progressChecked && uploadsDone && pendingCatalog === 0 && !bringingComics);
  function comicsState(): ScopeState {
    const base = scopeState(snapshot?.comicsScopeCheckpoint, comicsArrived ? 1 : holdings?.comics);
    if (base === "syncing") return base;
    if (!ready && (pendingCatalog > 0 || bringingComics)) return "importing";
    if (!ready && !uploadsDone) return "syncing";
    if (ready && finishing) return "background";
    return base;
  }
  /* Tracker logins sign in against each tracker, which can be slow or offline; the row shows they
     are still connecting while Core keeps retrying them in the background. */
  function trackersState(): ScopeState {
    if (!libraryRead || !progressChecked) return "syncing";
    if ((progress?.pendingTrackerLogins ?? 0) > 0) return "connecting";
    return ready || uploadsDone ? "ready" : "syncing";
  }
  const scopes = $derived([
    { id: "comics", icon: Books, label: $_("firstRun.sync.scopeComics"), state: comicsState() },
    { id: "books", icon: Book, label: $_("firstRun.sync.scopeBooks"), state: scopeState(snapshot?.booksScopeCheckpoint, holdings?.books) },
    { id: "novels", icon: BookOpenText, label: $_("firstRun.sync.scopeNovels"), state: scopeState(snapshot?.novelsScopeCheckpoint, holdings?.novels) },
    { id: "trackers", icon: Key, label: $_("firstRun.sync.scopeTrackers"), state: trackersState() },
  ]);
  const readinessKey = $derived(firstRunSyncReadinessKey(profileId, snapshot));

  $effect(() => { onReadyChange(ready || otherWaysReady || continuedInBackground); });
  $effect(() => {
    if (!advanceWhenReady || !((ready && pairedHere) || otherWaysReady)) return;
    const timer = window.setTimeout(continueSetup, prefersReducedMotion() ? 0 : 900);
    return () => window.clearTimeout(timer);
  });

  /* Discovery runs while the user is choosing a computer. */
  $effect(() => {
    if (stage !== "scan") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scan = async () => {
      try {
        const next = (await syncdListDiscoveryCandidates()) ?? [];
        if (cancelled) return;
        const added = next.filter((candidate) => !candidates.some((known) => known.effectiveOrigin === candidate.effectiveOrigin));
        candidates = next;
        if (added.length) {
          await tick();
          enterElements(added.map((candidate) => findByData(bodyElement, "origin", candidate.effectiveOrigin)).filter((node): node is HTMLElement => Boolean(node)), { baseDelay: 0 });
        }
      } catch {
        if (!cancelled) candidates = [];
      }
      /* Phones do not announce themselves on the network; one that paired here shows up in this
         Core's paired devices, even when Core started after this step opened. */
      if (!cancelled && profileId) {
        try {
          const paired = (await syncdListPairedDevicesIfRunning()) ?? [];
          if (ignorePaired) {
            paired.forEach((device) => ignoredPeers.add(device.deviceId));
            ignorePaired = false;
          }
          const peer = paired.find((device) => device.profileId === profileId && !device.inactive && !ignoredPeers.has(device.deviceId));
          if (!cancelled && peer && stage === "scan") {
            if (firstScanDone) pairedHere = true;
            adoptHostPeer(peer.deviceName, peer.platform, peer.deviceId);
          }
        } catch {}
      }
      if (!cancelled) {
        firstScanDone = true;
        scanned = true;
        timer = setTimeout(scan, SCAN_INTERVAL_MS);
      }
    };
    void scan();
    return () => { cancelled = true; clearTimeout(timer); };
  });

  onMount(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    void import("../settings/SyncdConnectionPanel.svelte").then((module) => {
      if (!disposed) OtherWaysPanel = module.default as unknown as PanelComponent;
    });
    void (async () => {
      if (profileId) {
        try {
          const current = await syncdGetReplicationState(profileId);
          if (!disposed && current) applySnapshot(current);
        } catch {}
        try {
          const paired = (await syncdListPairedDevicesIfRunning()) ?? [];
          const peer = paired.find((device) => device.profileId === profileId && !device.inactive);
          if (!disposed && peer) adoptHostPeer(peer.deviceName, peer.platform, peer.deviceId);
        } catch {}
      }
      try {
        const offPairing = await listenSyncdPairingStatus((payload) => {
          if ("bootstrapBundle" in payload) {
            applyHostStatus(payload);
            return;
          }
          if (!connectState || !("localProfileId" in payload) || payload.sessionId !== connectState.sessionId) return;
          connectState = payload;
          applyConnectStatus(payload);
        });
        unlisteners.push(offPairing);
        const offReplication = await listenSyncdReplicationState((payload) => applySnapshot(payload));
        unlisteners.push(offReplication);
      } catch (error) {
        console.warn("First-run sync could not subscribe to pairing updates.", error);
      }
      if (disposed) unlisteners.splice(0).forEach((unlisten) => unlisten());
    })();
    return () => { disposed = true; unlisteners.forEach((unlisten) => unlisten()); };
  });

  function applySnapshot(next: SyncdReplicationSnapshot) {
    if (!profileId || next.localProfileId !== profileId) return;
    snapshot = next;
    if (next.activeSessionKey && ["connecting", "replaying", "live"].includes(next.replicationStatus) && (stage === "scan" || stage === "approval")) {
      stage = "syncing";
    }
  }

  function applyHostStatus(state: SyncdHostPairingState) {
    if (!profileId || state.profileId !== profileId || state.status !== "approved") return;
    pairedHere = true;
    adoptHostPeer(state.claimedDeviceName?.trim() || $_("firstRun.sync.otherComputer"), state.claimedPlatform ?? "unknown", state.claimedDeviceId ?? null);
    remotePairing = false;
  }

  function adoptHostPeer(name: string, platform: string, deviceId: string | null) {
    if (connectState) return;
    hostPeer = { name, platform: platform.toLowerCase(), deviceId };
    notice = null;
    cancelError = false;
    if (stage !== "done") stage = "syncing";
  }

  /* Back to choosing a device. What already arrived stays in the library. */
  function returnToScan(message: string | null) {
    hostPeer = null;
    connectState = null;
    target = null;
    snapshot = null;
    progress = null;
    progressChecked = false;
    libraryRead = false;
    holdings = undefined;
    comicsArrived = false;
    bringingComics = false;
    libraryError = false;
    ready = false;
    backgroundPrompt = false;
    cancelError = false;
    notice = message;
    remotePairing = false;
    otherWaysReady = false;
    pairedHere = false;
    ignorePaired = true;
    stage = "scan";
  }

  function applyConnectStatus(state: SyncdConnectState) {
    if (state.status === "rejected") stage = "rejected";
    else if (state.status === "approved" || state.status === "connected") {
      pairedHere = true;
      stage = "syncing";
    }
    else if (state.status === "expired") {
      digits = Array(PIN_LENGTH).fill("");
      stage = "code";
      pinError = $_("firstRun.sync.errorExpired");
    }
  }

  /* Once replication is live with an attested remote bootstrap, the synced library is read back. */
  $effect(() => {
    const key = readinessKey;
    libraryRetry;
    if (!key || !profileId) return;
    let current = true;
    libraryError = false;
    const readProfile = profileId;
    const read = async () => {
      const held = await refreshFirstRunSyncLibrary(readProfile, () => current);
      if (!current) return;
      holdings = held;
      libraryRead = true;
    };
    bringingComics = true;
    void (async () => {
      try {
        await read();
        if (!current) return;
        await bringJoinedComics();
        if (current) await read();
      } catch (error) {
        console.warn("First-run sync could not read the synced library.", error);
        if (current) libraryError = true;
      } finally {
        if (current) bringingComics = false;
      }
    })();
    return () => { current = false; };
  });

  /* Paired with this computer: the library is read back now and again as each scope advances. */
  $effect(() => {
    const key = hostProgressKey;
    libraryRetry;
    if (!key || !profileId) return;
    let current = true;
    libraryError = false;
    void refreshFirstRunSyncLibrary(profileId, () => current).then((held) => {
      if (!current) return;
      holdings = held;
      libraryRead = true;
    }).catch((error) => {
      console.warn("First-run sync could not read the synced library.", error);
      if (current && !libraryRead) libraryError = true;
    });
    return () => { current = false; };
  });

  /* While syncing, and afterwards until imported works are complete, chapter progress applied and
     tracker logins signed in, Core reports what it has still to apply. */
  $effect(() => {
    if (stage !== "syncing" && stage !== "done") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const next = await syncdGetSyncProgressIfRunning();
        if (cancelled) return;
        progress = next;
        if ((next?.pendingCatalogProjections ?? next?.pendingProjections ?? 0) > 0) comicsArrived = true;
      } catch (error) {
        if (cancelled) return;
        console.warn("First-run sync could not read sync progress.", error);
      }
      progressChecked = true;
      if (ready && !finishing && (progress?.pendingTrackerLogins ?? 0) === 0) return;
      timer = setTimeout(poll, PROGRESS_INTERVAL_MS);
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  });

  /* A phone that forgets this computer is revoked here and leaves the paired devices, so nothing
     more will come from it. Only a peer once seen in the list can leave it: a phone that has just
     paired may not be listed yet, and the list reads empty while Core is not running. */
  $effect(() => {
    const peer = hostPeer;
    const currentProfile = profileId;
    if (!peer || !currentProfile || continuedInBackground || (stage !== "syncing" && stage !== "done")) return;
    let cancelled = false;
    let seen = false;
    let misses = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        if (await syncdGetSyncProgressIfRunning()) {
          const paired = (await syncdListPairedDevicesIfRunning()) ?? [];
          if (cancelled) return;
          if (pairedPeerPresent(paired, currentProfile, peer.deviceId)) {
            seen = true;
            misses = 0;
          } else if (seen) misses += 1;
        }
      } catch {}
      if (cancelled) return;
      if (misses >= PEER_MISSES_TO_LEAVE) {
        returnToScan($_("firstRun.sync.peerLeft", { name: peer.name }));
        return;
      }
      timer = setTimeout(check, PEER_INTERVAL_MS);
    };
    void check();
    return () => { cancelled = true; clearTimeout(timer); };
  });

  /* Stops syncing with the other device: a phone is unpaired here, another computer disconnected. */
  async function cancelSync() {
    if (cancelling || !profileId) return;
    cancelling = true;
    cancelError = false;
    try {
      let peerDeviceId = hostPeer?.deviceId ?? null;
      if (hostPeer && !peerDeviceId) {
        const paired = (await syncdListPairedDevicesIfRunning()) ?? [];
        peerDeviceId = paired.find((device) => device.profileId === profileId && !device.inactive)?.deviceId ?? null;
      }
      await cancelPeerSync({ peerDeviceId, sessionKey: hostPeer ? null : snapshot?.activeSessionKey ?? null });
      returnToScan($_("firstRun.sync.cancelledNotice"));
    } catch (error) {
      console.warn("First-run sync could not stop syncing with the other device.", error);
      cancelError = true;
    } finally {
      cancelling = false;
    }
  }

  $effect(() => {
    if (ready || !libraryRead || !applied) return;
    ready = true;
    backgroundPrompt = false;
    stage = "done";
  });

  $effect(() => {
    if (stage === "done") void tick().then(() => pulse(document.querySelector(".fr-sync-continue")));
  });

  async function chooseComputer(candidate: SyncdDesktopDiscoveryCandidate) {
    target = candidate;
    digits = Array(PIN_LENGTH).fill("");
    pinError = null;
    stage = "code";
    await tick();
    slotsElement?.querySelector<HTMLInputElement>("input")?.focus();
  }

  function focusSlot(index: number) {
    slotsElement?.querySelectorAll<HTMLInputElement>("input")[Math.max(0, Math.min(PIN_LENGTH - 1, index))]?.focus();
  }

  /** A slot holds one digit, so typing on a filled one has to replace it. */
  function selectSlot(event: Event) {
    (event.currentTarget as HTMLInputElement).select();
  }

  function onSlotInput(index: number, event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const value = input.value.replace(/\D/g, "");
    const next = [...digits];
    if (value.length > 1) {
      value.slice(0, PIN_LENGTH - index).split("").forEach((digit, offset) => { next[index + offset] = digit; });
      digits = next;
      focusSlot(index + value.length);
    } else {
      next[index] = value;
      digits = next;
      input.value = value;
      if (value) focusSlot(index + 1);
    }
    pinError = null;
    if (digits.join("").length === PIN_LENGTH) pulse(document.querySelector(".fr-sync-submit"));
  }

  function onSlotKeydown(index: number, event: KeyboardEvent) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      const next = [...digits];
      next[index - 1] = "";
      digits = next;
      focusSlot(index - 1);
    } else if (event.key === "ArrowLeft") focusSlot(index - 1);
    else if (event.key === "ArrowRight") focusSlot(index + 1);
    else if (event.key === "Enter") void submitPin();
  }

  function pinErrorMessage(cause: unknown): string {
    const code = String(cause instanceof Error ? cause.message : cause ?? "");
    if (code.includes("SYNC_PIN_NOT_FOUND") || code.includes("SYNC_PIN_INVALID")) return $_("firstRun.sync.errorPin");
    if (code.includes("SYNC_PIN_LOCKED")) return $_("firstRun.sync.errorLocked");
    if (code.includes("SYNC_PIN_HOST_OUTDATED")) return $_("firstRun.sync.errorHostOutdated", { name: targetName });
    if (code.includes("SYNC_PIN_TLS_MISMATCH")) return $_("firstRun.sync.errorIdentity", { name: targetName });
    if (code.includes("SYNC_PIN_UNREACHABLE")) return $_("firstRun.sync.errorUnreachable", { name: targetName });
    return $_("firstRun.sync.errorFailed");
  }

  function shakeSlots() {
    if (!slotsElement || prefersReducedMotion()) return;
    slotsElement.classList.remove("shake");
    void slotsElement.offsetWidth;
    slotsElement.classList.add("shake");
  }

  async function submitPin() {
    if (!target || !profileId || connecting || pin.length !== PIN_LENGTH) return;
    connecting = true;
    pinError = null;
    try {
      const bundle = await syncdResolvePairingPin({
        origin: target.effectiveOrigin,
        tlsCertSha256: target.tlsCertSha256,
        fallbackOrigins: target.fallbackOrigins,
        pin,
      });
      const state = await syncdConnectWithBootstrap({ localProfileId: profileId, bootstrapBundle: bundle, manualOrigin: target.effectiveOrigin });
      connectState = state;
      stage = "approval";
      applyConnectStatus(state);
    } catch (cause) {
      pinError = pinErrorMessage(cause);
      shakeSlots();
    } finally {
      connecting = false;
    }
    if (!pinError) return;
    // The slots were off while it connected, which drops the focus: the next digit typed starts over.
    await tick();
    focusSlot(0);
  }

  function cancelApproval() {
    connectState = null;
    stage = "code";
    void tick().then(() => focusSlot(0));
  }

  function retryAfterRejection() {
    connectState = null;
    digits = Array(PIN_LENGTH).fill("");
    pinError = null;
    stage = "code";
    void tick().then(() => focusSlot(0));
  }

  function followInBackground() {
    if (!profileId) return;
    startFirstRunBackgroundSync({
      profileId,
      waitForUploads: peerIsPhone,
      waitForReplication: !hostPeer,
      peerDeviceId: hostPeer?.deviceId ?? null,
      sessionKey: hostPeer ? null : snapshot?.activeSessionKey ?? null,
    });
  }

  function continueSetup() {
    if (ready || otherWaysReady) {
      // Progress and details that are still arriving keep their own toast after the step closes.
      if (ready && finishing) followInBackground();
      onContinue();
      return;
    }
    if (stage === "syncing" || stage === "approval") {
      backgroundPrompt = true;
      return;
    }
    // Nothing is paired yet, so there is no sync to wait for.
    (onSkip ?? onContinue)();
  }

  function continueInBackground() {
    followInBackground();
    continuedInBackground = true;
    backgroundPrompt = false;
    onReadyChange(true);
    onContinue();
  }

</script>

<div class="sync" bind:this={bodyElement} data-enter>
  <div class="sync-art" aria-hidden="true">
    {#if stage === "scan" || peerIsPhone}
      <div class="sync-phone-art" class:is-verifying={remotePairing && Boolean(phoneScene.code)} class:is-paired={peerIsPhone || (remotePairing && phoneScene.connected)} in:motionFade={{ duration: 300 }}>
        <div class="sync-phone-screen">
          <div class="sync-phone-wp"><i></i><i></i><i></i></div>
          <div class="sync-phone-head">
            {#if remotePairing && phoneScene.code}
              <strong><Desktop size="1.45em" />{$_("firstRun.sync.thisComputer")}</strong>
              <span class="is-inset">{$_("firstRun.sync.waiting")}</span>
            {:else}
              <strong>{$_("firstRun.sync.scanDesktopQr")}</strong>
              <span>Epigraph Core</span>
            {/if}
          </div>
          {#if remotePairing && phoneScene.code}
            <span class="sync-phone-code" in:arrive>{phoneScene.code}<small>{$_("syncd_modal_verificationLabel")}</small></span>
            <span class="sync-phone-cancel">{$_("ui_cancel")}</span>
          {:else if peerIsPhone || (remotePairing && phoneScene.connected)}
            <span class="sync-phone-code" in:arrive><Check size={42} weight="bold" /></span>
          {:else}
            <div class="sync-phone-finder">
              <i class="vf-c vf-tl"></i><i class="vf-c vf-tr"></i><i class="vf-c vf-bl"></i><i class="vf-c vf-br"></i>
              {#if remotePairing && phoneScene.qr}
                <img class="sync-qr-glyph is-code" src={phoneScene.qr} alt="" />
              {:else}
                <span class="sync-qr-glyph"><QrCode size="100%" /></span>
              {/if}
            </div>
            <span class="sync-phone-foot">{$_("firstRun.sync.pairWithPin")}</span>
          {/if}
        </div>
      </div>
    {:else}
      <div class="pair" class:is-active={stage === "approval" || stage === "syncing"} class:is-done={stage === "done"} in:motionFade={{ duration: 300 }}>
        <span class="device"><span><Laptop size={28} /></span>{$_("firstRun.sync.thisComputer")}</span>
        <span class="wire"><i></i></span>
        <span class="device" class:is-ok={stage === "done"}><span>{#if stage === "done"}<Check size={28} weight="bold" />{:else}<Desktop size={28} />{/if}</span>{targetName}</span>
      </div>
    {/if}
  </div>

  <div class="sync-panel">
    {#if peerIsPhone && stage !== "syncing"}<p class="sync-peer-name">{targetName}</p>{/if}
    {#if remotePairing && stage === "scan" && phoneScene.code}
      <FirstRunTitle text={$_("firstRun.sync.matchTitle")} effect="glide" />
    {:else if remotePairing && stage === "scan"}
      <FirstRunTitle text={$_("firstRun.sync.phoneTitle")} effect="glide" />
      <p class="fr-lede" data-enter>{$_("firstRun.sync.phoneLede")}</p>
    {:else}
      <FirstRunTitle text={$_("firstRun.sync.title")} effect="glide" />
      {#if stage !== "syncing" && stage !== "done"}<p class="fr-lede" data-enter>{$_("firstRun.sync.lede")}</p>{/if}
    {/if}
    {#key stage}
    <div class="sync-stage" in:arrive>
      {#if stage === "scan"}
        {#if !remotePairing}
          {#if notice}<p class="help notice" role="status">{notice}</p>{/if}
          <div class="fr-section-label">{$_("firstRun.sync.networkLabel")}</div>
          <div class="peers" aria-live="polite">
            {#if !scanned}
              <div class="fr-skeleton"></div><div class="fr-skeleton" style:opacity=".6"></div>
            {:else if candidates.length === 0}
              <div class="searching"><span class="fr-dots"><i></i><i></i><i></i></span>{$_("firstRun.sync.searching")}</div>
            {:else}
              {#each candidates as candidate (candidate.effectiveOrigin)}
                <div class="fr-row" data-origin={candidate.effectiveOrigin}>
                  <span class="fr-mark"><Desktop size={18} /></span>
                  <span class="fr-row-copy"><strong>{candidate.deviceName || candidate.instanceName}</strong><small>{$_("firstRun.sync.sameNetwork")}</small></span>
                  <button class="fr-link" type="button" aria-label={$_("firstRun.sync.chooseNamed", { name: candidate.deviceName || candidate.instanceName })} onclick={() => chooseComputer(candidate)}>{$_("firstRun.sync.choose")}</button>
                </div>
              {/each}
            {/if}
          </div>
          <p class="help">{$_("firstRun.sync.help")}</p>
          <button class="fr-link fr-link--quiet other-ways" type="button" onclick={() => (remotePairing = true)}><CaretRight size={13} />{$_("firstRun.sync.otherWays")}</button>
        {:else if OtherWaysPanel}
          <div class="first-run-sync-host" class:is-verifying={Boolean(phoneScene.code)} data-testid="first-run-sync-host">
            <OtherWaysPanel {profileId} scopeLabel={$_("firstRun.shell.scope")} presentation="embedded" minimal pinHint={$_("firstRun.sync.phonePinHint")} waitingLabel={$_("firstRun.sync.waitingPhone")} autoStartHost={startWithPhone} onReadyChange={(value: boolean) => (otherWaysReady = value)} onPairingSceneChange={(scene: PhoneScene) => (phoneScene = scene)} />
          </div>
          <button class="fr-link fr-link--quiet other-ways" class:is-aside={!phoneScene.code} hidden={Boolean(phoneScene.code)} type="button" onclick={() => { remotePairing = false; otherWaysReady = false; phoneScene = { qr: null, code: null, connected: false }; }}><CaretLeft size={13} />{$_("firstRun.sync.networkLabel")}</button>
        {:else}
          <div class="first-run-sync-host-loading" role="status">{$_("ui_loading")}</div>
        {/if}

      {:else if stage === "code"}
        <strong class="stage-title">{$_("firstRun.sync.codeTitle", { name: targetName })}</strong>
        <p class="help">{$_("firstRun.sync.codeHelp")}</p>
        <div class="slots" class:is-invalid={pinError} bind:this={slotsElement} role="group" aria-label={$_("firstRun.sync.codeLabel")}>
          {#each digits as digit, index (index)}
            {#if index === PIN_LENGTH / 2}<span class="slot-gap"></span>{/if}
            <input
              class:is-filled={digit}
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength={index === 0 ? PIN_LENGTH : 1}
              value={digit}
              disabled={connecting}
              aria-label={$_("firstRun.sync.digit", { index: index + 1 })}
              oninput={(event) => onSlotInput(index, event)}
              onfocus={selectSlot}
              onclick={selectSlot}
              onkeydown={(event) => onSlotKeydown(index, event)}
            />
          {/each}
        </div>
        <div class="fr-field-error" class:is-visible={pinError} role="alert">{pinError ?? ""}</div>
        <div class="stage-actions">
          <button class="fr-link fr-link--quiet" type="button" disabled={connecting} onclick={() => { connectState = null; stage = "scan"; target = null; }}><CaretLeft size={13} />{$_("firstRun.sync.pickOther")}</button>
          <span class="fr-spacer"></span>
          <button class="fr-btn fr-btn--primary fr-sync-submit" type="button" disabled={connecting || pin.length !== PIN_LENGTH} onclick={submitPin}>
            {#if connecting}<span class="fr-dots"><i></i><i></i><i></i></span>{$_("firstRun.sync.connecting")}{:else}{$_("firstRun.sync.connect")}{/if}
          </button>
        </div>

      {:else if stage === "approval"}
        <strong class="stage-title">{$_("firstRun.sync.approvalTitle", { name: targetName })}</strong>
        <p class="help">{$_("firstRun.sync.approvalHelp")}</p>
        {#if verification}
          <div class="verification" aria-label={$_("firstRun.sync.verificationNamed", { code: verification })}>
            {#each verification.replace(" ", "").split("") as digit, index (index)}<span aria-hidden="true" class:group-start={index === 3} in:motionFly={{ y: 12, delay: index * 70, duration: 500, easing: spring }}>{digit}</span>{/each}
          </div>
        {/if}
        <div class="state-card"><span class="fr-dots"><i></i><i></i><i></i></span><span>{$_("firstRun.sync.waiting")}</span><span class="fr-spacer"></span><button class="fr-link fr-link--quiet" type="button" onclick={cancelApproval}>{$_("firstRun.sync.cancel")}</button></div>

      {:else if stage === "rejected"}
        <strong class="stage-title">{$_("firstRun.sync.rejectedTitle", { name: targetName })}</strong>
        <p class="help">{$_("firstRun.sync.rejectedHelp")}</p>
        <div><button class="fr-btn fr-btn--primary" type="button" onclick={retryAfterRejection}>{$_("firstRun.sync.tryAgain")}<ArrowsClockwise class="fr-arrow-next" size={16} /></button></div>

      {:else}
        <strong class="stage-title">{stage === "done" ? $_("firstRun.sync.doneTitle") : $_("firstRun.sync.syncingTitle", { name: targetName })}</strong>
        <p class="help">{stage === "done" ? $_("firstRun.sync.doneHelp") : $_("firstRun.sync.syncingHelp")}</p>
        <div class="scopes">
          {#each scopes as scope (scope.id)}
            <div class="fr-row scope" class:is-done={scope.state === "ready" || scope.state === "empty"} data-scope={scope.id} data-state={scope.state}>
              <span class="fr-mark"><scope.icon size={18} /></span>
              <span class="fr-row-copy"><strong>{scope.label}</strong></span>
              <span class="scope-state">{#if scope.state === "ready"}<Check size={15} weight="bold" />{$_("firstRun.sync.scopeReady")}{:else if scope.state === "empty"}{$_("firstRun.sync.scopeEmpty")}{:else if scope.state === "importing"}<span class="fr-spinner"></span>{$_("firstRun.sync.scopeImporting")}{:else if scope.state === "background"}<Check size={15} weight="bold" />{$_("firstRun.sync.scopeBackground")}{:else if scope.state === "connecting"}<span class="fr-spinner"></span>{$_("firstRun.sync.scopeConnecting")}{:else}<span class="fr-spinner"></span>{$_("firstRun.sync.scopeSyncing")}{/if}</span>
            </div>
          {/each}
        </div>
        <div class="indeterminate" class:is-done={stage === "done"}><i></i></div>
        {#if libraryError}
          <div class="fr-error" role="alert"><WarningCircle size={18} /><span>{$_("firstRun.sync.libraryError")}</span><button class="fr-link" type="button" onclick={() => (libraryRetry += 1)}>{$_("firstRun.sync.tryAgain")}</button></div>
        {/if}
        {#if cancelError}
          <div class="fr-error" role="alert"><WarningCircle size={18} /><span>{$_("firstRun.sync.cancelFailedBody")}</span></div>
        {/if}
        {#if stage === "syncing"}
          <div class="stage-actions">
            <button class="fr-link fr-link--quiet fr-sync-cancel" type="button" disabled={cancelling} onclick={cancelSync}><X size={13} />{$_("firstRun.sync.cancelSync")}</button>
          </div>
        {/if}
      {/if}
      {#if backgroundPrompt && (stage === "syncing" || stage === "approval")}
        <div class="state-card background-card" role="alert" in:arrive>
          <span class="background-copy"><strong>{$_("firstRun.sync.backgroundTitle")}</strong><span>{$_("firstRun.sync.backgroundHelp")}</span></span>
          <span class="background-actions">
            <button class="fr-link fr-link--quiet" type="button" onclick={() => (backgroundPrompt = false)}>{$_("firstRun.sync.backgroundWait")}</button>
            <button class="fr-btn fr-btn--primary fr-sync-background" type="button" onclick={continueInBackground}>{$_("firstRun.sync.backgroundConfirm")}</button>
          </span>
        </div>
      {/if}
    </div>
    {/key}
  </div>
</div>

<div class="fr-footer">
  <button class="fr-btn" type="button" disabled={connecting} onclick={onBack}><CaretLeft class="fr-arrow-back" size={16} />{$_("firstRun.shell.back")}</button>
  <span class="fr-spacer"></span>
  {#if onSkip && !(ready || otherWaysReady) && (stage === "scan" || stage === "code" || stage === "rejected")}
    <button class="fr-link fr-link--quiet" type="button" disabled={connecting} onclick={onSkip}>{$_("firstRun.sync.doLater")}</button>
  {:else if !(backgroundPrompt && (stage === "syncing" || stage === "approval"))}
    <button class="fr-btn fr-btn--primary fr-sync-continue" type="button" data-ready={ready || otherWaysReady} onclick={continueSetup}>{$_("firstRun.shell.continue")}</button>
  {/if}
</div>

<style>
  .sync { flex: 1; display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr); gap: 4cqw; align-items: center; min-height: 0; }
  .sync-art { --ph: min(500px, calc(100cqh - 250px)); position: relative; display: grid; place-items: center; perspective: 1600px; }
  .sync-art::before {
    content: "";
    position: absolute;
    left: 50%;
    top: 50%;
    width: calc(var(--ph) * 1.3);
    aspect-ratio: 1;
    translate: -50% -50%;
    pointer-events: none;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--ep-accent) 26%, transparent), transparent);
    opacity: 0.6;
  }
  .sync-phone-art {
    position: relative;
    height: var(--ph);
    aspect-ratio: 0.49;
    padding: calc(var(--ph) * 0.014);
    border-radius: calc(var(--ph) * 0.075);
    background: linear-gradient(150deg, color-mix(in oklch, var(--ep-ink-2) 48%, var(--ep-bg-lift)), var(--ep-bg-lift) 40%, var(--ep-bg-canvas) 72%, color-mix(in oklch, var(--ep-ink-2) 40%, var(--ep-bg-lift)));
    box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ep-ink-1) 14%, transparent), var(--ep-shadow-overlay);
    transform: rotateY(16deg) rotateX(4deg);
    transition: transform 1.4s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .sync-phone-art.is-verifying { transform: rotateY(0) rotateX(4deg) translateZ(60px); }
  .sync-phone-art.is-paired { transform: rotateY(-12deg) rotateX(4deg); }
  .sync-phone-code { margin: auto; color: var(--ep-ink-1); font-weight: 600; font-size: 3.3em; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sync-phone-code small { display: block; margin-top: 1em; color: var(--ep-ink-2); font-size: .273em; font-weight: 400; line-height: 1.6; text-align: center; }
  .sync-phone-cancel { padding: .85em 0; border-radius: .7em; color: var(--ep-ink-1); background: var(--ep-track); font-size: .95em; font-weight: 500; text-align: center; }
  .sync-phone-screen {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    width: 100%;
    height: 100%;
    padding: 3em 1.8em 2.2em;
    font-size: calc(var(--ph) / 44);
    line-height: 18px;
    border-radius: calc(var(--ph) * 0.062);
    background: var(--ep-bg-base);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .sync-phone-wp {
    position: absolute;
    inset: -25%;
    z-index: -1;
    filter: blur(calc(var(--ph) * 0.05));
    opacity: 0.75;
    pointer-events: none;
  }
  .sync-phone-wp i { position: absolute; border-radius: 50%; }
  .sync-phone-wp i:nth-child(1) { width: 70%; height: 45%; left: 20%; top: 8%; background: var(--ep-fr-sky-a); animation: sync-wp-1 14s ease-in-out infinite alternate; }
  .sync-phone-wp i:nth-child(2) { width: 60%; height: 40%; left: -5%; top: 50%; background: var(--ep-fr-sky-b); animation: sync-wp-2 18s ease-in-out infinite alternate; }
  .sync-phone-wp i:nth-child(3) { width: 50%; height: 35%; left: 45%; top: 62%; background: var(--ep-fr-sky-c); animation: sync-wp-3 12s ease-in-out infinite alternate; }
  .sync-peer-name { margin: 0 0 10px; color: var(--ep-accent); font-size: 12px; font-weight: 500; }
  .sync-phone-head { display: flex; flex-direction: column; gap: 0; text-align: left; }
  .sync-phone-head strong { color: var(--ep-ink-1); font-size: 1.1em; font-weight: 600; }
  .sync-phone-head strong :global(svg) { margin-right: .6em; color: var(--ep-accent); vertical-align: -.35em; }
  .sync-phone-head .is-inset { padding-left: 2.5em; }
  .sync-phone-head span { margin-top: .4em; color: var(--ep-ink-2); font-size: .9em; }
  .sync-phone-finder {
    position: relative;
    width: 74%;
    aspect-ratio: 1;
    margin: auto;
    display: grid;
    place-items: center;
  }
  .vf-c { position: absolute; width: 20%; height: 20%; border: 0 solid var(--ep-ink-1); }
  .vf-tl { left: 0; top: 0; border-width: .22em 0 0 .22em; border-top-left-radius: .9em; }
  .vf-tr { right: 0; top: 0; border-width: .22em .22em 0 0; border-top-right-radius: .9em; }
  .vf-bl { left: 0; bottom: 0; border-width: 0 0 .22em .22em; border-bottom-left-radius: .9em; }
  .vf-br { right: 0; bottom: 0; border-width: 0 .22em .22em 0; border-bottom-right-radius: .9em; }
  .sync-phone-finder::after {
    content: "";
    position: absolute;
    left: 6%;
    right: 6%;
    top: 8%;
    height: 2px;
    border-radius: 1px;
    background: var(--ep-accent);
    box-shadow: 0 0 1em var(--ep-accent);
    animation: sync-laser 2.2s ease-in-out infinite alternate;
  }
  .sync-qr-glyph {
    width: 66%;
    height: 66%;
    object-fit: contain;
    color: var(--ep-ink-1);
    opacity: 0.5;
    filter: blur(0.05em);
  }
  /* The code itself is dark on white; the finder shows only its modules, in light ink. */
  .sync-qr-glyph.is-code { filter: invert(1) blur(0.05em); mix-blend-mode: screen; }
  .sync-phone-foot { text-align: center; color: var(--ep-accent); font-size: .9em; font-weight: 500; }
  @keyframes sync-wp-1 { to { transform: translate(-14%, 10%) scale(1.18); } }
  @keyframes sync-wp-2 { to { transform: translate(18%, -12%) scale(0.9); } }
  @keyframes sync-wp-3 { to { transform: translate(-30%, -20%) scale(1.25); } }
  @keyframes sync-laser { to { top: 90%; } }
  .first-run-sync-host { width: 100%; min-width: 0; min-height: 196px; }
  .first-run-sync-host-loading { min-height: 196px; display: grid; place-items: center; color: var(--ep-ink-3); font-size: 12px; }
  .first-run-sync-host :global(.syncd-modal.syncd-modal--embedded) { min-height: 0; overflow: visible; font-family: inherit; }
  .first-run-sync-host :global(.syncd-panel-grid .syncd-modal__body) { padding: 30px 0 0; overflow: visible; scrollbar-gutter: auto; }
  .first-run-sync-host :global(.syncd-pairing-live.is-minimal) { --component-syncd-qr-size: 148px; gap: 30px; }
  .first-run-sync-host :global(.syncd-pairing-live.is-minimal .syncd-qr-surface) { padding: 0; overflow: hidden; border-radius: var(--ep-radius-md); }
  .first-run-sync-host :global(.syncd-pairing-live.is-minimal .syncd-pairing-live__copy) { gap: 10px; }
  .first-run-sync-host :global(.syncd-pairing-live.is-minimal .syncd-pairing-pin) { color: var(--ep-ink-1); font-size: 34px; font-weight: 600; line-height: 1; letter-spacing: .12em; }
  .first-run-sync-host :global(.syncd-pairing-live.is-minimal .syncd-pin-hint) { max-width: 24ch; color: var(--ep-ink-3); font-size: 13px; line-height: 19px; }
  .first-run-sync-host :global(p.syncd-waiting) { gap: 10px; margin-top: 0; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .first-run-sync-host :global(p.syncd-waiting .syncd-status-dot) { width: 6px; height: 6px; margin: 0; background: var(--ep-accent); }
  /* The codes: the digits as large as the mockup's, nothing boxed around them. */
  .first-run-sync-host.is-verifying :global(.syncd-verification) { padding: 0; background: none; text-align: left; }
  .first-run-sync-host.is-verifying :global(.syncd-verification strong) { color: var(--ep-ink-1); font-family: inherit; font-size: 64px; font-weight: 600; line-height: 1; letter-spacing: 0; font-variant-numeric: tabular-nums; }
  .first-run-sync-host.is-verifying :global(.syncd-verification small) { margin-top: 14px; color: var(--ep-ink-2); font-size: 15px; line-height: 23px; }
  .first-run-sync-host.is-verifying :global(.syncd-modal__footer) { justify-content: flex-start; gap: 8px; padding: 26px 0 0; border: 0; background: none; }
  .first-run-sync-host.is-verifying :global(.syncd-modal__footer .syncd-spacer) { display: none; }
  .first-run-sync-host.is-verifying :global(.syncd-modal__footer .syncd-btn) { height: 34px; min-height: 0; padding: 0 16px; border-radius: var(--ep-radius-md); font-size: 13px; font-weight: 600; }
  .first-run-sync-host.is-verifying :global(.syncd-modal__footer .syncd-btn--primary) { order: -1; color: var(--ep-on-accent); background: var(--ep-accent); box-shadow: 0 10px 30px -10px var(--ep-accent); }
  .first-run-sync-host.is-verifying :global(.syncd-modal__footer .syncd-btn--danger) { color: var(--ep-ink-2); background: none; font-weight: 500; }
  .first-run-sync-host.is-verifying :global(.syncd-modal__footer .syncd-btn--danger:hover:not(:disabled)) { color: var(--ep-ink-1); background: var(--ep-hover); }
  .first-run-sync-host.is-verifying :global(.syncd-panel-grid .syncd-modal__body) { padding-top: 14px; }
  .first-run-sync-host.is-verifying :global(.syncd-start-copy),
  .first-run-sync-host.is-verifying :global(.syncd-request .syncd-list__icon) { display: none; }
  .first-run-sync-host.is-verifying :global(.syncd-request) { padding: 0; border: 0; background: none; }
  .first-run-sync-host.is-verifying :global(.syncd-request div) { display: flex; align-items: baseline; gap: 8px; }
  .first-run-sync-host.is-verifying :global(.syncd-request strong) { color: var(--ep-accent); font-size: 12px; font-weight: 500; }
  .first-run-sync-host.is-verifying :global(.syncd-request small) { margin: 0; color: var(--ep-ink-3); font-size: 12px; text-transform: capitalize; }
  .pair { display: flex; align-items: center; justify-content: center; }
  .device { position: relative; z-index: 1; width: 120px; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--ep-ink-2); font-size: 12px; font-weight: 500; text-align: center; overflow-wrap: anywhere; }
  .device > span { width: 64px; height: 64px; display: grid; place-items: center; border-radius: var(--ep-radius-sheet); color: var(--ep-accent); background: var(--ep-accent-soft); transition: background .4s, color .4s; }
  .device.is-ok > span { color: var(--ep-ok); background: color-mix(in srgb, var(--ep-ok) 14%, transparent); }
  .wire { position: relative; flex: 0 0 90px; height: 2px; margin-top: -26px; background: repeating-linear-gradient(90deg, var(--ep-line) 0 6px, transparent 6px 11px); }
  .wire i { position: absolute; top: -3px; left: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--ep-accent); box-shadow: 0 0 10px var(--ep-accent); opacity: 0; }
  .pair.is-active .wire i { opacity: 1; animation: sync-travel 1.6s cubic-bezier(.65, 0, .35, 1) infinite; }
  .pair.is-done .wire { background: var(--ep-ok); }
  .sync-panel { position: relative; min-width: 0; max-width: 500px; display: flex; flex-direction: column; }
  .sync-stage { min-width: 0; display: grid; align-content: start; gap: 4px; }
  .stage-title { color: var(--ep-ink-1); margin-top: 24px; font-size: 15px; font-weight: 600; line-height: 20px; }
  .help { margin: 6px 0 8px; color: var(--ep-ink-3); font-size: 13px; line-height: 19px; }
  .notice { margin-top: 18px; color: var(--ep-ink-2); }
  .peers { display: grid; min-height: 110px; }
  .searching { display: flex; align-items: center; gap: 12px; padding: 18px 0; color: var(--ep-ink-3); font-size: 13px; }
  .other-ways { justify-self: start; margin-top: 18px; }
  /* Takes no height (link, its margin and the 4px row gap), so the column centres without it. */
  .first-run-sync-host:has(+ .other-ways.is-aside) { margin-bottom: -4px; }
  .other-ways.is-aside { margin-top: 22px; margin-bottom: -44px; }
  .other-ways[hidden] { display: none; }
  .slots { display: flex; align-items: center; gap: 10px; margin: 16px 0 4px; }
  .slot-gap { width: 8px; }
  .slots input { width: 46px; height: 58px; padding: 0; border: 0; outline: 0; border-radius: var(--ep-radius-md); color: var(--ep-ink-1); background: var(--ep-hover); caret-color: var(--ep-accent); font: inherit; font-size: 26px; font-weight: 600; text-align: center; box-shadow: inset 0 -2px 0 var(--ep-line); transition: background .25s, box-shadow .35s, transform .45s var(--ep-ease-out); }
  .slots input:hover { background: var(--ep-pressed); }
  .slots input:focus { background: color-mix(in srgb, var(--ep-accent) 7%, var(--ep-pressed)); box-shadow: inset 0 -2px 0 var(--ep-accent); }
  .slots input.is-filled { transform: translateY(-2px); }
  .slots.is-invalid input { box-shadow: inset 0 -2px 0 var(--ep-danger); }
  .stage-actions { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
  .verification { display: flex; gap: .12em; margin: 22px 0 8px; color: var(--ep-ink-1); font-size: 64px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
  .verification span.group-start { margin-left: .22em; }
  .state-card { display: flex; align-items: center; gap: 12px; margin-top: 18px; color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .background-card { flex-wrap: wrap; align-items: flex-start; }
  .background-copy { flex: 1 1 260px; display: grid; gap: 4px; line-height: 1.5; }
  .background-copy strong { color: var(--ep-ink-1); font-size: 13px; }
  .background-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
  .scopes { display: grid; margin: 10px 0 14px; }
  .scope-state { display: inline-flex; align-items: center; gap: 8px; color: var(--ep-ink-3); font-size: 12px; font-weight: 500; }
  .scope.is-done .scope-state { color: var(--ep-ok); }
  .indeterminate { position: relative; height: 2px; overflow: hidden; border-radius: 1px; background: var(--ep-track); }
  .indeterminate ~ .fr-error { margin-top: 14px; }
  .indeterminate i { position: absolute; top: 0; bottom: 0; width: 35%; border-radius: inherit; background: linear-gradient(90deg, transparent, var(--ep-accent), transparent); animation: sync-indeterminate 1.4s cubic-bezier(.65, 0, .35, 1) infinite; }
  .indeterminate.is-done i { left: 0; width: 100%; background: var(--ep-ok); animation: none; }
  @keyframes sync-travel { 0% { left: 0; opacity: 0; } 15%, 85% { opacity: 1; } 100% { left: calc(100% - 8px); opacity: 0; } }
  @keyframes sync-indeterminate { from { left: -35%; } to { left: 100%; } }
  @container (width < 1180px) {
    .sync { grid-template-columns: minmax(0, 1fr); gap: 12px; align-content: safe center; min-height: 0; }
    .sync-art { display: none; }
    .sync-panel { width: 100%; max-width: 580px; margin-inline: auto; }
  }
  @container (width < 1180px) or (height < 800px) {
    .first-run-sync-host, .first-run-sync-host-loading { min-height: 164px; }
    .first-run-sync-host :global(.syncd-panel-grid .syncd-modal__body) { padding-top: 22px; }
    .first-run-sync-host :global(.syncd-pairing-live.is-minimal) { --component-syncd-qr-size: 124px; }
    .verification, .first-run-sync-host.is-verifying :global(.syncd-verification strong) { font-size: 52px; }
  }
  @media (max-width: 420px) {
    .slots { gap: 6px; }
    .slots input { width: 38px; height: 50px; font-size: 22px; }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) .pair.is-active .wire i,
    :global(html:not([data-epigraph-reduced-motion="false"])) .indeterminate i,
    :global(html:not([data-epigraph-reduced-motion="false"])) .sync-phone-wp i,
    :global(html:not([data-epigraph-reduced-motion="false"])) .sync-phone-finder::after { animation: none !important; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .pair.is-active .wire i,
  :global(html[data-epigraph-reduced-motion="true"]) .indeterminate i { animation: none !important; }
</style>
