<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke, listen, openExternal as openUrl, type UnlistenFn } from "../../lib/bridge";
  import { ArrowClockwise, CaretLeft, Check, Key, Link, LockSimple, User, WarningCircle } from "phosphor-svelte";
  import { joinScene } from "./sceneMotion";
  import { findByData, flash, motionFade, motionFly, prefersReducedMotion, spring } from "../../lib/motion/firstRunMotion";
  import FirstRunTitle from "./FirstRunTitle.svelte";

  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import { trackerLogoUrl } from "../../lib/tracking/trackerLogo";
  import { setupCovers } from "./setupCovers";
  import { _ } from "../../lib/i18n/runtime";
  import { operationError } from "../../lib/i18n/operationPresentation";
  import type { FirstRunTrackerProvider, FirstRunTrackerWorkflow } from "../../lib/tracking/firstRunTrackerWorkflow";
  import { epigraphMyAnimeListAuthUrl } from "../../lib/syncdTrackerCredentials";

  interface Props {
    workflow: FirstRunTrackerWorkflow;
    onBack?: () => void;
    onContinue?: () => void;
  }

  let { workflow, onBack = () => {}, onContinue = () => {} }: Props = $props();
  let providers = $state<readonly FirstRunTrackerProvider[]>([]);
  let active = $state<FirstRunTrackerProvider | null>(null);
  let callback = $state("");
  let username = $state("");
  let password = $state("");
  let token = $state("");
  let tokenInput = $state<HTMLInputElement>();
  let loading = $state(true);
  let busy = $state(false);
  let opening = $state(false);
  let autoCapturing = $state(false);
  let sheetReturnFocus: HTMLElement | null = null;
  let mounted = false;
  let authGeneration = 0;
  let nativeSessionId: string | null = null;
  const oauthListeners: UnlistenFn[] = [];
  let error = $state<{ cause: unknown; fallback: string } | null>(null);
  /* While the login window is open the row itself waits. The sheet only opens when something has to be typed. */
  const waitingId = $derived(active?.authMode === "oauth" && (opening || autoCapturing || busy) ? active.id : null);

  const sheetIncomplete = $derived(active?.kind === "hardcover"
    ? !token.trim()
    : active?.authMode === "oauth" ? !callback.trim() : !username.trim() || !password);

  function stopCapture() {
    authGeneration += 1;
    for (const unlisten of oauthListeners.splice(0)) unlisten();
    autoCapturing = false;
    const sessionId = nativeSessionId;
    nativeSessionId = null;
    if (sessionId) void invoke("close_tracker_oauth_window", { sessionId }).catch(() => {});
  }

  async function refresh() {
    if (busy || opening) return;
    loading = true;
    error = null;
    try {
      await workflow.load();
      if (!mounted) return;
      providers = [...workflow.providers];
      error = workflow.loadError ? { cause: workflow.loadError, fallback: "firstRun.trackers.loadError" } : null;
    } catch (cause) {
      error = { cause, fallback: "firstRun.trackers.loadError" };
    } finally {
      loading = false;
    }
  }

  /* A login made on a paired device reaches this Suwayomi through the Core a few seconds later, so the
     list re-reads itself quietly while the step is open. It waits while a login sheet is in use. */
  async function refreshQuietly() {
    if (!mounted || loading || busy || opening || active || document.hidden) return;
    try {
      await workflow.load();
      if (mounted && !loading && !busy && !active && !workflow.loadError) providers = [...workflow.providers];
    } catch {
      // The visible retry keeps owning load errors.
    }
  }

  /* The CSS reduced-motion rule cannot reach SMIL, so the dots travelling the lines are held here
     instead: the timeline parks at its start, which leaves every dot under the cover at the centre. */
  function holdDotsWhenReduced(svg: SVGSVGElement) {
    if (typeof svg.pauseAnimations !== "function") return;
    const media = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    const sync = () => {
      if (prefersReducedMotion()) {
        svg.pauseAnimations();
        svg.setCurrentTime(0);
      } else if (svg.animationsPaused()) {
        svg.unpauseAnimations();
      }
    };
    sync();
    media?.addEventListener("change", sync);
    return () => media?.removeEventListener("change", sync);
  }

  onMount(() => {
    mounted = true;
    void refresh();
    const timer = setInterval(() => { void refreshQuietly(); }, 5000);
    const onFocus = () => { void refreshQuietly(); };
    window.addEventListener("focus", onFocus);
    return () => {
      mounted = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      stopCapture();
    };
  });

  async function begin(provider: FirstRunTrackerProvider) {
    if (busy || opening || loading || provider.connected) return;
    stopCapture();
    error = null;
    callback = "";
    username = "";
    password = "";
    token = "";
    sheetReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    active = provider;
    if (provider.authMode === "oauth" && provider.authUrl) {
      const generation = authGeneration;
      const sessionId = crypto.randomUUID();
      nativeSessionId = sessionId;
      const isCurrent = () => mounted && generation === authGeneration && active?.id === provider.id;
      opening = true;
      let authUrl = provider.authUrl;
      try {
        authUrl = (await epigraphMyAnimeListAuthUrl({ id: Number(provider.id), name: provider.name })) ?? provider.authUrl;
        if (!isCurrent()) return;
        const unlistenCallback = await listen<{ url: string; sessionId?: string }>("tracker-oauth-callback", (event) => {
          if (isCurrent() && event.payload?.sessionId === sessionId && !busy && typeof event.payload.url === "string") void submit(event.payload.url);
        });
        if (!isCurrent()) { unlistenCallback(); return; }
        oauthListeners.push(unlistenCallback);
        const unlistenWindow = await listen<{ open: boolean; sessionId?: string }>("tracker-oauth-window-state", (event) => {
          if (isCurrent() && event.payload.sessionId === sessionId) autoCapturing = event.payload.open;
        });
        if (!isCurrent()) { unlistenWindow(); return; }
        oauthListeners.push(unlistenWindow);
        autoCapturing = true;
        await invoke("open_tracker_oauth_window", { url: authUrl, sessionId });
        if (!isCurrent()) await invoke("close_tracker_oauth_window", { sessionId });
      } catch {
        if (!isCurrent()) return;
        stopCapture();
        try {
          await openUrl(authUrl);
          if (mounted && active?.id === provider.id) error = { cause: null, fallback: "firstRun.trackers.automaticUnavailable" };
        } catch {
          if (mounted) error = { cause: null, fallback: "firstRun.trackers.loginWindowError" };
        }
      } finally {
        if (mounted) opening = false;
      }
    }
  }

  function close() {
    if (busy || opening) return;
    const id = active?.id;
    const returnFocus = sheetReturnFocus;
    sheetReturnFocus = null;
    clearForm();
    void tick().then(() => {
      if (returnFocus?.isConnected) returnFocus.focus();
      else if (id) findByData(document, "tracker", id)?.querySelector<HTMLElement>("button")?.focus();
    });
  }

  function focusSheet(node: HTMLElement) {
    (node.querySelector<HTMLInputElement>("input") ?? node).focus();
  }

  function clearForm() {
    stopCapture();
    active = null;
    callback = "";
    username = "";
    password = "";
    token = "";
    error = null;
  }

  async function connectHardcover(provider: FirstRunTrackerProvider) {
    if (!mounted || busy || opening) return;
    if (!token.trim()) {
      tokenInput?.focus();
      return;
    }
    busy = true;
    error = null;
    try {
      await workflow.submitHardcover(token);
      if (!mounted) return;
      providers = [...workflow.providers];
      token = "";
      void tick().then(() => flash(findByData(document, "tracker", provider.id)));
    } catch (cause) {
      error = { cause, fallback: "firstRun.trackers.connectionError" };
    } finally {
      busy = false;
    }
  }

  async function submit(capturedCallback?: string) {
    if (!mounted || !active || busy || (!capturedCallback && sheetIncomplete)) return;
    const provider = active;
    busy = true;
    error = null;
    try {
      if (provider.kind === "hardcover") {
        await workflow.submitHardcover(token);
      } else if (provider.authMode === "oauth") {
        await workflow.submitOAuth(provider.id, capturedCallback ?? callback);
      } else {
        await workflow.submitCredentials(provider.id, username, password);
      }
      if (!mounted) return;
      providers = [...workflow.providers];
      clearForm();
      void tick().then(() => flash(findByData(document, "tracker", provider.id)));
      error = workflow.loadError ? { cause: workflow.loadError, fallback: "firstRun.trackers.loadError" } : null;
    } catch (cause) {
      error = { cause, fallback: "firstRun.trackers.connectionError" };
    } finally {
      busy = false;
    }
  }

  async function disconnect(provider: FirstRunTrackerProvider) {
    if (busy || opening || loading) return;
    busy = true;
    error = null;
    try {
      if (provider.kind === "hardcover") workflow.disconnectHardcover();
      else await workflow.logout(provider.id);
      if (!mounted) return;
      providers = [...workflow.providers];
      error = workflow.loadError ? { cause: workflow.loadError, fallback: "firstRun.trackers.loadError" } : null;
    } catch (cause) {
      error = { cause, fallback: "firstRun.trackers.disconnectError" };
    } finally {
      busy = false;
    }
  }

  function navigate(action: () => void) {
    if (busy || opening) return;
    clearForm();
    action();
  }

  async function openExternal(url: string) {
    try { await openUrl(url); }
    catch { error = { cause: null, fallback: "firstRun.trackers.browserError" }; }
  }

  const CONSTELLATION_NODES = [
    { id: "al", match: "anilist", label: "AniList", x: 18, y: 22, qx: 26, qy: 44 },
    { id: "mal", match: "myanimelist", label: "MyAnimeList", x: 84, y: 20, qx: 75, qy: 27 },
    { id: "kt", match: "kitsu", label: "Kitsu", x: 90, y: 70, qx: 62, qy: 68 },
    { id: "mu", match: "mangaupdates", label: "MangaUpdates", x: 50, y: 92, qx: 58, qy: 63 },
    { id: "hc", match: "hardcover", label: "Hardcover", x: 10, y: 72, qx: 22, qy: 69 },
  ] as const;

  /* The lines stop at each name: the art's width turns the label's pixels into its 0-100 units. */
  let constellationWidth = $state(0);
  let labelWidths = $state<number[]>([]);

  let brokenTrackerIcons = $state<string[]>([]);

  function trackerConnected(nameFragment: string) {
    return providers.some((p) => p.connected && p.name.toLowerCase().includes(nameFragment));
  }

  function trackerWaiting(nameFragment: string) {
    return waitingId !== null && active !== null && active.name.toLowerCase().includes(nameFragment);
  }

  function trackerBadge(provider: FirstRunTrackerProvider): { short: string; tone: string } {
    const n = provider.name.toLowerCase();
    if (n.includes("anilist")) return { short: "AL", tone: "al" };
    if (n.includes("myanimelist")) return { short: "MAL", tone: "mal" };
    if (n.includes("kitsu")) return { short: "KT", tone: "kt" };
    if (n.includes("mangaupdates")) return { short: "MU", tone: "mu" };
    if (n.includes("hardcover")) return { short: "HC", tone: "hc" };
    if (n.includes("shikimori")) return { short: "SH", tone: "al" };
    if (n.includes("bangumi")) return { short: "BG", tone: "kt" };
    if (n.includes("komga") || n.includes("suwayomi")) return { short: provider.name.slice(0, 2).toUpperCase(), tone: "hc" };
    return { short: provider.name.slice(0, 2).toUpperCase(), tone: "mal" };
  }

  function trackerIconSrc(provider: FirstRunTrackerProvider): string | null {
    return trackerLogoUrl(provider.name, brokenTrackerIcons.includes(provider.id) ? null : provider.iconUrl);
  }
</script>

{#snippet trackerRow(provider: FirstRunTrackerProvider)}
  {@const badge = trackerBadge(provider)}
  {@const waiting = waitingId === provider.id}
  {@const takesToken = provider.kind === "hardcover" && !provider.connected}
  <div class="fr-row tracker-row" class:is-connected={provider.connected} class:is-tall={waiting || takesToken} data-tracker={provider.id}>
    <span class="tracker-tile" data-tone={badge.tone} aria-hidden="true">
      {#if trackerIconSrc(provider)}
        <img src={trackerIconSrc(provider)} alt="" onerror={() => { brokenTrackerIcons = [...brokenTrackerIcons, provider.id]; }} />
      {:else}
        <span class="tracker-initials">{badge.short}</span>
      {/if}
    </span>
    <div class="fr-row-copy">
      <strong>{provider.name}</strong>
      {#if provider.connected && provider.account}<small>{provider.account}</small>{/if}
      {#if waiting}
        <p class="tracker-wait" role="status">{$_("firstRun.trackers.finishSignin", { name: provider.name })} <button class="fr-link" type="button" disabled={busy || opening} onclick={() => begin(provider)}>{$_("firstRun.trackers.openAgain")}</button></p>
      {/if}
      {#if takesToken}
        <button class="fr-link tracker-key" type="button" onclick={() => openExternal("https://hardcover.app/account/api")}>{$_("firstRun.trackers.getApiKey")}</button>
        <form class="hardcover-token" onsubmit={(event) => { event.preventDefault(); void connectHardcover(provider); }}>
          <label class="fr-field"><LockSimple size={15} /><input type="password" bind:this={tokenInput} bind:value={token} aria-label={$_("firstRun.trackers.hardcoverToken")} placeholder={$_("firstRun.trackers.pasteToken")} disabled={busy || opening} /></label>
          <button class="fr-btn fr-btn--small" type="submit" disabled={busy || opening} aria-label={$_("firstRun.trackers.connectNamed", { name: provider.name })}>{$_("firstRun.trackers.connect")}</button>
        </form>
      {/if}
    </div>
    {#if provider.connected}
      <span class="tracker-state">
        <span class="tracker-state-label"><Check size={14} weight="bold" />{$_("firstRun.trackers.connected")}</span>
        <button class="fr-link fr-link--quiet fr-link--danger" type="button" disabled={busy || opening} aria-label={$_("firstRun.trackers.disconnectNamed", { name: provider.name })} onclick={() => disconnect(provider)}>{$_("firstRun.trackers.disconnect")}</button>
      </span>
    {:else if waiting}
      <span class="tracker-state is-waiting">
        <span class="tracker-state-label"><span class="fr-spinner"></span>{$_("firstRun.trackers.connecting")}</span>
        <button class="fr-link fr-link--quiet" type="button" disabled={busy || opening} onclick={close}>{$_("firstRun.sync.cancel")}</button>
      </span>
    {:else if !takesToken}
      <button class="fr-btn fr-btn--small" type="button" disabled={busy || opening} aria-label={$_("firstRun.trackers.connectNamed", { name: provider.name })} onclick={() => begin(provider)}>{$_("firstRun.trackers.connect")}</button>
    {/if}
  </div>
{/snippet}

<div class="tracker-layout">
<div class="tracker-split">
  <div class="tracker-col-main">
    <FirstRunTitle text={$_("firstRun.trackers.title")} effect="drop" />
    <p class="fr-lede" data-enter>{$_("firstRun.trackers.lede")}</p>

    {#if error && !active}
      <div class="fr-error" role="alert" data-enter><WarningCircle size={18} /><span>{operationError(error.cause, error.fallback, $_)}</span><button class="fr-link" type="button" disabled={busy || opening || loading} onclick={refresh}>{$_("firstRun.trackers.retry")}</button></div>
    {/if}

    {#if loading}
      <div class="tracker-grid" aria-live="polite" data-enter><div class="fr-skeleton"></div><div class="fr-skeleton"></div><div class="fr-skeleton"></div></div>
    {:else if providers.length === 0}
      <div class="fr-empty">{$_("firstRun.trackers.empty")}</div>
    {:else}
      <div aria-live="polite" use:joinScene={{ order: 1 }}>
        {#if providers.some((provider) => provider.kind !== "hardcover")}
          <div class="fr-section-label" data-enter>{$_("firstRun.trackers.mangaGroup")}</div>
          <div class="tracker-grid">
            {#each providers.filter((provider) => provider.kind !== "hardcover") as provider (provider.id)}<div data-enter>{@render trackerRow(provider)}</div>{/each}
          </div>
        {/if}
        {#if providers.some((provider) => provider.kind === "hardcover")}
          <div class="fr-section-label" data-enter>{$_("firstRun.trackers.booksGroup")}</div>
          <div class="tracker-grid">
            {#each providers.filter((provider) => provider.kind === "hardcover") as provider (provider.id)}<div data-enter>{@render trackerRow(provider)}</div>{/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <div class="tracker-constellation" aria-hidden="true" data-enter bind:clientWidth={constellationWidth}>
    <svg class="constellation-lines" viewBox="0 0 100 100" {@attach holdDotsWhenReduced}>
      <mask id="fr-tr-labels" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
        <rect x="-20" y="-20" width="140" height="140" fill="white" />
        {#if constellationWidth > 0}
          {#each CONSTELLATION_NODES as node, idx (node.id)}
            {@const unit = 100 / constellationWidth}
            {@const width = ((labelWidths[idx] ?? 0) + 8) * unit}
            <rect x={node.x - width / 2} y={node.y + 20 * unit} {width} height={20 * unit} fill="black" />
          {/each}
        {/if}
      </mask>
      {#snippet lines(connected: boolean)}
        {#each CONSTELLATION_NODES as node, idx (node.id)}
          {#if trackerConnected(node.match) === connected}
            <path
              id={`fr-tr-l${idx}`}
              class="constellation-path"
              class:is-on={connected}
              class:is-waiting={trackerWaiting(node.match)}
              d={`M50 50 Q${node.qx} ${node.qy} ${node.x} ${node.y}`}
            />
          {/if}
        {/each}
      {/snippet}
      <g mask="url(#fr-tr-labels)">{@render lines(false)}</g>
      <!-- The glow is drawn around the line already cut, so the cut leaves no edge of its own. -->
      <g class="constellation-glow"><g mask="url(#fr-tr-labels)">{@render lines(true)}</g></g>
      <g mask="url(#fr-tr-labels)">
      {#each CONSTELLATION_NODES as node, idx (node.id)}
        {#if trackerConnected(node.match) || (idx === 0 && !providers.some((p) => p.connected))}
          <circle class="constellation-dot" r="0.9">
            <animateMotion dur="2.2s" repeatCount="indefinite">
              <mpath href={`#fr-tr-l${idx}`} />
            </animateMotion>
          </circle>
        {/if}
      {/each}
      </g>
    </svg>
    {#each CONSTELLATION_NODES as node, idx (node.id)}
      <div
        class="constellation-node"
        class:is-on={trackerConnected(node.match)}
        class:is-waiting={trackerWaiting(node.match)}
        style:left={`${node.x}%`}
        style:top={`${node.y}%`}
        style:--d={idx}
      >
        <b data-tone={node.id}><img src={trackerLogoUrl(node.match)} alt="" /></b>
        <span bind:clientWidth={labelWidths[idx]}>{node.label}</span>
      </div>
    {/each}
    <div class="constellation-cover">
      <img src={setupCovers.frieren.src} alt="" />
      <span class="hub-tick">
        <span class="hub-pulse"></span>
        <span>{$_("detail.table.chapter")} <b class="hub-roll"><i>88<br />89</i></b></span>
      </span>
    </div>
  </div>
</div>

<div class="fr-footer">
  <button class="fr-btn" type="button" disabled={busy || opening} onclick={() => navigate(onBack)}><CaretLeft class="fr-arrow-back" size={16} /> {$_("firstRun.trackers.back")}</button>
  <span class="fr-spacer"></span>
  <button class="fr-btn fr-btn--primary" type="button" disabled={busy || opening} onclick={() => navigate(onContinue)}>{providers.some((provider) => provider.connected) ? $_("firstRun.trackers.continue") : $_("firstRun.trackers.continueWithout")}</button>
</div>
</div>

{#if active && !waitingId}
  <button class="fr-scrim" type="button" tabindex="-1" aria-hidden="true" disabled={busy || opening} transition:motionFade={{ duration: 250 }} onclick={close}></button>
  <div class="fr-sheet auth-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label={$_("firstRun.trackers.connectionNamed", { name: active.name })} use:focusSheet onkeydown={(event) => { if (event.key === "Escape" && !busy && !opening) { event.preventDefault(); close(); } }} transition:motionFly={{ y: 80, duration: 650, easing: spring }}>
    <header>
      <span class="auth-mark"><img src={trackerIconSrc(active) ?? resolveServiceIconUrl(active.iconUrl, { kind: "tracker" })} alt="" onerror={(event) => applyServiceIconFallback(event, "tracker")} /></span>
      <strong>{active.name}</strong>
    </header>
    {#if error}
      <div class="fr-error" role="alert"><WarningCircle size={18} /><span>{operationError(error.cause, error.fallback, $_)}</span></div>
    {/if}
    {#if active.kind === "hardcover"}
      <p>{$_("firstRun.trackers.hardcoverHelp")}</p>
      <label class="fr-field"><Key size={16} /><input type="password" bind:value={token} aria-label={$_("firstRun.trackers.hardcoverToken")} placeholder={$_("firstRun.trackers.apiToken")} onkeydown={(event) => event.key === "Enter" && submit()} /></label>
    {:else if active.authMode === "oauth"}
      <p>{$_("firstRun.trackers.redirectHelp")}</p>
      <label class="fr-field"><Link size={16} /><input bind:value={callback} aria-label={$_("firstRun.trackers.authCallback")} placeholder={$_("firstRun.trackers.redirectPlaceholder")} onkeydown={(event) => event.key === "Enter" && submit()} /></label>
    {:else}
      <p>{$_("firstRun.trackers.credentialsHelp", { name: active.name })}</p>
      <label class="fr-field"><User size={16} /><input bind:value={username} aria-label={$_("firstRun.trackers.username")} placeholder={$_("firstRun.trackers.username")} /></label>
      <label class="fr-field"><Key size={16} /><input type="password" bind:value={password} aria-label={$_("firstRun.trackers.password")} placeholder={$_("firstRun.trackers.password")} onkeydown={(event) => event.key === "Enter" && submit()} /></label>
    {/if}
    <div class="auth-actions">
      {#if active.kind === "hardcover"}
        <button class="fr-link" type="button" onclick={() => openExternal("https://hardcover.app/account/api")}><Key size={15} /> {$_("firstRun.trackers.getApiKey")}</button>
      {:else if active.authMode === "oauth"}
        <button class="fr-link fr-link--quiet" type="button" disabled={busy || opening} onclick={() => active && begin(active)}><ArrowClockwise size={15} /> {$_("firstRun.trackers.openAgain")}</button>
      {/if}
      <span class="fr-spacer"></span>
      <button class="fr-btn fr-btn--primary" type="button" disabled={busy || opening || sheetIncomplete} onclick={() => submit()}>
        {#if busy}<span class="fr-dots"><i></i><i></i><i></i></span>{$_("firstRun.trackers.connecting")}{:else}{$_("firstRun.trackers.connectAccount")}{/if}
      </button>
    </div>
  </div>
{/if}

<style>
  .tracker-layout { min-height: 0; display: flex; flex: 1; flex-direction: column; }
  .tracker-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: center;
    gap: 4cqw;
  }
  .tracker-col-main { min-width: 0; max-width: 520px; }
  .tracker-row.is-tall { align-items: flex-start; padding-top: 9px; padding-bottom: 10px; }
  .tracker-row.is-tall .tracker-tile, .tracker-key { margin-top: 2px; }
  .tracker-key { align-self: flex-start; }
  .tracker-state { flex: none; }
  .tracker-wait { margin: 0; color: var(--ep-ink-3); font-size: 12px; line-height: 17px; }
  .tracker-wait .fr-link { display: inline; margin-left: 3px; font-size: 12px; line-height: 17px; }
  /* The state reads at rest; pointing at the row (or tabbing to it) offers the way out in its place. */
  .tracker-state { display: grid; align-items: center; justify-items: end; }
  .tracker-state > * { grid-area: 1 / 1; transition: opacity 180ms, color 180ms; }
  .tracker-state-label { display: inline-flex; align-items: center; gap: 6px; color: var(--ep-ink-2); font-size: 13px; line-height: 18px; white-space: nowrap; }
  .tracker-state-label :global(svg) { color: var(--ep-ok); }
  .tracker-state.is-waiting .tracker-state-label { gap: 8px; color: var(--ep-ink-3); }
  /* The label is drawn over the button, so it must not take the button's clicks. */
  .tracker-state-label { pointer-events: none; }
  .tracker-state .fr-link { opacity: 0; }
  .tracker-row:hover .tracker-state .fr-link:not(:disabled), .tracker-state .fr-link:focus-visible { opacity: 1; }
  .tracker-row:hover .tracker-state:has(.fr-link:not(:disabled)) .tracker-state-label, .tracker-state:has(.fr-link:focus-visible) .tracker-state-label { opacity: 0; }
  .hardcover-token { display: flex; gap: 8px; margin-top: 6px; }
  .hardcover-token .fr-field { flex: 1; min-width: 0; }
  .tracker-constellation {
    position: relative;
    width: min(520px, 100%, calc(100cqh - 190px));
    aspect-ratio: 1;
    margin: auto;
    display: grid;
    place-items: center;
  }
  .constellation-lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .constellation-path {
    fill: none;
    stroke: color-mix(in oklch, var(--ep-ink-1) 12%, transparent);
    stroke-width: 0.35;
    stroke-dasharray: 1 1.6;
    animation: tr-dash 3s linear infinite;
  }
  .constellation-path.is-on {
    stroke: var(--ep-accent);
    stroke-width: 0.5;
    stroke-dasharray: none;
    opacity: 0.8;
  }
  .constellation-glow { filter: drop-shadow(0 0 1.5px var(--ep-accent)); }
  .constellation-path.is-waiting { stroke: var(--ep-accent); opacity: 0.45; }
  .constellation-dot {
    fill: var(--ep-ink-1);
    filter: drop-shadow(0 0 2px var(--ep-accent));
  }
  .constellation-cover {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 24%;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .constellation-cover img {
    width: 100%;
    aspect-ratio: 2 / 3;
    object-fit: cover;
    border-radius: var(--ep-radius-md);
    box-shadow: var(--ep-shadow-cover), 0 0 60px -10px color-mix(in oklch, var(--ep-accent) 48%, transparent);
  }
  .hub-tick {
    margin-top: 14px;
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
  }
  .hub-pulse {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--ep-accent);
    animation: tr-pulse 1.8s ease-out infinite;
  }
  .hub-roll {
    display: inline-block;
    overflow: hidden;
    height: 13px;
    vertical-align: top;
  }
  .hub-roll i {
    display: block;
    font-style: normal;
    line-height: 13px;
    animation: tr-roll 4s steps(1) infinite;
  }
  .constellation-node {
    position: absolute;
    transform: translate(-50%, -50%);
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    animation: tr-node-in 0.9s calc(0.45s + var(--d) * 0.12s) cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }
  .constellation-node b {
    width: 52px;
    height: 52px;
    border-radius: var(--ep-radius-sheet);
    display: grid;
    place-items: center;
    color: var(--ep-on-accent);
    font-size: 14px;
    font-weight: 700;
    overflow: hidden;
    box-shadow: var(--ep-shadow-cover);
    transition: filter 240ms var(--ep-ease-out), box-shadow 240ms var(--ep-ease-out);
  }
  .constellation-node b img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .constellation-node:not(.is-on) b {
    filter: saturate(0.3) brightness(0.6);
  }
  .constellation-node.is-waiting b { filter: none; animation: tr-breathe 1.6s ease-in-out infinite; }
  .constellation-node.is-on b {
    filter: none;
  }
  .constellation-node span {
    color: var(--ep-ink-3);
    font-size: 12px;
    white-space: nowrap;
  }
  .constellation-node.is-on span { color: var(--ep-ink-1); }
  .constellation-node b[data-tone="al"], .tracker-tile[data-tone="al"] { background: linear-gradient(140deg, var(--ep-tracker-al), color-mix(in oklch, var(--ep-tracker-al) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="mal"], .tracker-tile[data-tone="mal"] { background: linear-gradient(140deg, var(--ep-tracker-mal), color-mix(in oklch, var(--ep-tracker-mal) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="kt"], .tracker-tile[data-tone="kt"] { background: linear-gradient(140deg, var(--ep-tracker-kitsu), color-mix(in oklch, var(--ep-tracker-kitsu) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="mu"], .tracker-tile[data-tone="mu"] { background: linear-gradient(140deg, var(--ep-tracker-ol), color-mix(in oklch, var(--ep-tracker-ol) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="hc"], .tracker-tile[data-tone="hc"] { background: linear-gradient(140deg, var(--ep-accent), color-mix(in oklch, var(--ep-accent) 62%, var(--ep-bg-base))); }
  .tracker-initials { color: var(--ep-on-accent); font-size: 11px; font-weight: 700; letter-spacing: 0.02em; }
  @keyframes tr-dash { to { stroke-dashoffset: -10.4; } }
  @keyframes tr-node-in { from { opacity: 0; transform: translate(-50%, -50%) scale(0.4); } }
  @keyframes tr-pulse { from { box-shadow: 0 0 0 0 var(--ep-accent); } 70%, 100% { box-shadow: 0 0 0 9px transparent; } }
  @keyframes tr-breathe { 50% { box-shadow: 0 0 0 6px color-mix(in oklch, var(--ep-accent) 18%, transparent), var(--ep-shadow-cover); } }
  @keyframes tr-roll { 0%, 45% { transform: none; } 50%, 100% { transform: translateY(-13px); } }
  .tracker-tile { width: 32px; height: 32px; flex: none; display: grid; place-items: center; overflow: hidden; border-radius: var(--ep-radius-md); background: var(--ep-bg-base); }
  .tracker-tile img { width: 100%; height: 100%; object-fit: contain; }
  @container (width < 1180px) {
    .tracker-split { grid-template-columns: minmax(0, 1fr); }
    .tracker-col-main { max-width: 580px; }
    .tracker-constellation { display: none; }
  }
  @container (height < 800px) {
    .tracker-row { min-height: 40px; }
    .tracker-row.is-tall { padding-top: 7px; padding-bottom: 8px; }
    .hardcover-token { margin-top: 4px; }
  }
  .auth-sheet { display: grid; gap: 12px; }
  .auth-actions .fr-spacer { flex: 1; }
  .auth-mark { width: 28px; height: 28px; flex: none; overflow: hidden; border-radius: var(--ep-radius-sm); }
  .auth-mark img { width: 100%; height: 100%; display: block; object-fit: contain; }
  .auth-sheet p { margin-bottom: 4px; }
  .auth-sheet .fr-error { margin: 0; }
  .auth-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
  @media (max-width: 560px) {
    .fr-footer { flex-wrap: wrap; }
  }
</style>
