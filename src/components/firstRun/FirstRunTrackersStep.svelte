<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke, listen, openExternal as openUrl, type UnlistenFn } from "../../lib/bridge";
  import { ArrowClockwise, CaretLeft, CaretRight, Check, Key, Link, User, WarningCircle, X } from "phosphor-svelte";
  import { findByData, flash, motionFade, motionFly, spring } from "../../lib/motion/firstRunMotion";
  import FirstRunTitle from "./FirstRunTitle.svelte";

  import { applyServiceIconFallback, resolveServiceIconUrl } from "../../lib/assets/serviceIconResolver";
  import anilistLogo from "../../assets/service-icons/anilist.png";
  import myanimelistLogo from "../../assets/service-icons/myanimelist.png";
  import kitsuLogo from "../../assets/service-icons/kitsu.png";
  import mangaupdatesLogo from "../../assets/service-icons/mangaupdates.png";
  import hardcoverLogo from "../../assets/service-icons/hardcover.png";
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
  let loading = $state(true);
  let busy = $state(false);
  let opening = $state(false);
  let autoCapturing = $state(false);
  let authCard: HTMLElement | undefined = $state();
  let sheetReturnFocus: HTMLElement | null = null;
  let mounted = false;
  let authGeneration = 0;
  let nativeSessionId: string | null = null;
  const oauthListeners: UnlistenFn[] = [];
  let error = $state<{ cause: unknown; fallback: string } | null>(null);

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
    void tick().then(() => { if (mounted) (authCard?.querySelector<HTMLInputElement>("input") ?? authCard)?.focus(); });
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
        const unlistenWindow = await listen<boolean>("tracker-oauth-window-state", (event) => {
          if (isCurrent()) autoCapturing = event.payload === true;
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
    clearForm();
    sheetReturnFocus?.focus();
    sheetReturnFocus = null;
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
    if (!mounted || busy || opening || !token.trim()) return;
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
    if (!mounted || !active || busy) return;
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

  let brokenTrackerIcons = $state<string[]>([]);

  function trackerConnected(nameFragment: string) {
    return providers.some((p) => p.connected && p.name.toLowerCase().includes(nameFragment));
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

  const BUNDLED_TRACKER_LOGOS: Record<string, string> = {
    anilist: anilistLogo,
    myanimelist: myanimelistLogo,
    kitsu: kitsuLogo,
    mangaupdates: mangaupdatesLogo,
    hardcover: hardcoverLogo,
  };

  function bundledTrackerLogo(name: string): string | null {
    const n = name.toLowerCase().replace(/[^a-z]/g, "");
    const key = Object.keys(BUNDLED_TRACKER_LOGOS).find((k) => n.includes(k));
    return key ? BUNDLED_TRACKER_LOGOS[key] : null;
  }

  function trackerIconSrc(provider: FirstRunTrackerProvider): string | null {
    const bundled = bundledTrackerLogo(provider.name);
    if (bundled) return bundled;
    if (!provider.iconUrl || brokenTrackerIcons.includes(provider.id)) return null;
    const resolved = resolveServiceIconUrl(provider.iconUrl, { kind: "tracker" });
    return resolved && !resolved.startsWith("data:image/svg+xml") ? resolved : null;
  }
</script>

{#snippet trackerRow(provider: FirstRunTrackerProvider)}
  {@const badge = trackerBadge(provider)}
  <div class="fr-row tracker-row" class:is-connected={provider.connected} data-tracker={provider.id}>
    <span class="flip" class:is-on={provider.connected} aria-hidden="true">
      <span class="flip-inner">
        <span class="flip-front" data-tone={badge.tone}>
          {#if trackerIconSrc(provider)}
            <img src={trackerIconSrc(provider)} alt="" onerror={() => { brokenTrackerIcons = [...brokenTrackerIcons, provider.id]; }} />
          {:else}
            <span class="tracker-initials">{badge.short}</span>
          {/if}
        </span>
        <span class="flip-back"><Check size={16} weight="bold" /></span>
      </span>
    </span>
    <span class="fr-row-copy"><strong>{provider.name}</strong>{#if provider.connected}<small class="is-connected">{$_("firstRun.trackers.connected")}</small>{/if}</span>
    {#if provider.connected}
      <button class="fr-link fr-link--quiet fr-link--danger" type="button" disabled={busy || opening} aria-label={$_("firstRun.trackers.disconnectNamed", { name: provider.name })} onclick={() => disconnect(provider)}>{$_("firstRun.trackers.disconnect")}</button>
    {:else if provider.kind === "hardcover"}
      <button class="fr-link" type="button" onclick={() => openExternal("https://hardcover.app/account/api")}>{$_("firstRun.trackers.getApiKey")}</button>
    {:else}
      <button class="fr-btn fr-btn--small tracker-connect" type="button" disabled={busy || opening} aria-label={$_("firstRun.trackers.connectNamed", { name: provider.name })} onclick={() => begin(provider)}>{$_("firstRun.trackers.connect")}</button>
    {/if}
  </div>
  {#if provider.kind === "hardcover" && !provider.connected}
    <form class="hardcover-token" onsubmit={(event) => { event.preventDefault(); void connectHardcover(provider); }}>
      <label class="fr-field"><Key size={14} /><input type="password" bind:value={token} aria-label={$_("firstRun.trackers.hardcoverToken")} placeholder={$_("firstRun.trackers.pasteToken")} disabled={busy || opening} /></label>
      <button class="fr-btn fr-btn--small tracker-connect" type="submit" disabled={busy || opening || !token.trim()} aria-label={$_("firstRun.trackers.connectNamed", { name: provider.name })}>{$_("firstRun.trackers.connect")}</button>
    </form>
  {/if}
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
      <div class="tracker-grid" aria-live="polite"><div class="fr-skeleton"></div><div class="fr-skeleton"></div><div class="fr-skeleton"></div></div>
    {:else if providers.length === 0}
      <div class="fr-empty">{$_("firstRun.trackers.empty")}</div>
    {:else}
      <div aria-live="polite">
        {#if providers.some((provider) => provider.kind !== "hardcover")}
          <div class="fr-section-label" data-enter>{$_("firstRun.trackers.mangaGroup")}</div>
          <div class="tracker-grid">
            {#each providers.filter((provider) => provider.kind !== "hardcover") as provider (provider.id)}<div data-enter>{@render trackerRow(provider)}</div>{/each}
          </div>
        {/if}
        {#if providers.some((provider) => provider.kind === "hardcover")}
          <div class="fr-section-label books-label" data-enter>{$_("firstRun.trackers.booksGroup")}</div>
          <div class="tracker-grid">
            {#each providers.filter((provider) => provider.kind === "hardcover") as provider (provider.id)}<div data-enter>{@render trackerRow(provider)}</div>{/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <div class="tracker-constellation" aria-hidden="true" data-enter>
    <svg class="constellation-lines" viewBox="0 0 100 100">
      {#each CONSTELLATION_NODES as node, idx (node.id)}
        {@const on = trackerConnected(node.match)}
        <path
          id={`fr-tr-l${idx}`}
          class="constellation-path"
          class:is-on={on}
          d={`M50 50 Q${node.qx} ${node.qy} ${node.x} ${node.y}`}
        />
      {/each}
      {#each CONSTELLATION_NODES as node, idx (node.id)}
        {#if trackerConnected(node.match) || (idx === 0 && !providers.some((p) => p.connected))}
          <circle class="constellation-dot" r="0.95">
            <animateMotion dur="2.2s" repeatCount="indefinite">
              <mpath href={`#fr-tr-l${idx}`} />
            </animateMotion>
          </circle>
        {/if}
      {/each}
    </svg>
    {#each CONSTELLATION_NODES as node, idx (node.id)}
      <div
        class="constellation-node"
        class:is-on={trackerConnected(node.match)}
        style:left={`${node.x}%`}
        style:top={`${node.y}%`}
        style:--d={idx}
      >
        <b data-tone={node.id}><img src={BUNDLED_TRACKER_LOGOS[node.match]} alt="" /></b>
        <span>{node.label}</span>
      </div>
    {/each}
    <div class="constellation-cover">
      <img src={setupCovers.frieren.src} alt="" />
      <span class="hub-tick">
        <span class="hub-pulse"></span>
        {$_("detail.table.chapter")}
        <b class="hub-roll"><i>88<br />89</i></b>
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

{#if active}
  <button class="fr-scrim" type="button" tabindex="-1" aria-hidden="true" disabled={busy || opening} transition:motionFade={{ duration: 250 }} onclick={close}></button>
  <div class="fr-sheet auth-sheet" role="dialog" aria-modal="true" tabindex="-1" aria-label={$_("firstRun.trackers.connectionNamed", { name: active.name })} bind:this={authCard} onkeydown={(event) => { if (event.key === "Escape" && !busy && !opening) { event.preventDefault(); close(); } }} transition:motionFly={{ y: 80, duration: 650, easing: spring }}>
    <header>
      <span class="fr-mark"><img src={resolveServiceIconUrl(active.iconUrl, { kind: "tracker" })} alt="" onerror={(event) => applyServiceIconFallback(event, "tracker")} /></span>
      <strong>{active.name}</strong>
      <button class="fr-link fr-link--quiet" type="button" disabled={busy || opening} onclick={close}><X size={14} />{$_("firstRun.trackers.close")}</button>
    </header>
    {#if error}
      <div class="fr-error" role="alert"><WarningCircle size={18} /><span>{operationError(error.cause, error.fallback, $_)}</span></div>
    {/if}
    {#if active.kind === "hardcover"}
      <p>{$_("firstRun.trackers.hardcoverHelp")}</p>
      <label class="fr-field"><Key size={16} /><input type="password" bind:value={token} aria-label={$_("firstRun.trackers.hardcoverToken")} placeholder={$_("firstRun.trackers.apiToken")} onkeydown={(event) => event.key === "Enter" && submit()} /></label>
    {:else if active.authMode === "oauth"}
      <div class="auth-wait" role="status">
        <span class="browser-art" aria-hidden="true"><i></i><i></i><span class="scan"></span></span>
        <span>{autoCapturing ? $_("firstRun.trackers.finishSignin", { name: active.name }) : $_("firstRun.trackers.redirectHelp")}</span>
      </div>
      <details class="redirect" open={!autoCapturing}>
        <summary><CaretRight size={13} />{$_("firstRun.trackers.useRedirect")}</summary>
        <label class="fr-field"><Link size={16} /><input bind:value={callback} aria-label={$_("firstRun.trackers.authCallback")} placeholder={$_("firstRun.trackers.redirectPlaceholder")} onkeydown={(event) => event.key === "Enter" && submit()} /></label>
      </details>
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
      <button class="fr-btn fr-btn--primary" type="button" disabled={busy || opening || (active.authMode === "oauth" && !callback.trim())} onclick={() => submit()}>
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
    grid-template-columns: minmax(300px, 1fr) minmax(280px, 0.95fr);
    align-items: center;
    gap: clamp(28px, 4vw, 60px);
    padding: 8px 0;
  }
  .tracker-col-main { min-width: 0; }
  .tracker-grid { display: grid; grid-template-columns: 1fr; gap: 2px; max-width: 420px; }
  .tracker-connect { min-width: 64px; justify-content: center; }
  .hardcover-token { display: flex; align-items: center; gap: 8px; margin: 2px 0 0 44px; }
  .hardcover-token .fr-field { flex: 1; min-width: 0; min-height: 30px; }
  .tracker-constellation {
    position: relative;
    width: min(490px, 100%, calc(100cqh - 190px));
    aspect-ratio: 1;
    margin: auto;
    display: grid;
    place-items: center;
  }
  .constellation-lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .constellation-path {
    fill: none;
    stroke: color-mix(in oklch, var(--ep-ink-1) 14%, transparent);
    stroke-width: 0.35;
    stroke-dasharray: 1 1.6;
    animation: tr-dash 3s linear infinite;
  }
  .constellation-path.is-on {
    stroke: var(--ep-accent);
    stroke-width: 0.52;
    stroke-dasharray: none;
    filter: drop-shadow(0 0 1.5px var(--ep-accent));
    opacity: 0.85;
  }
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
    background: var(--ep-ok);
    box-shadow: 0 0 10px var(--ep-ok);
    animation: tr-pulse 2s ease-in-out infinite;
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
    filter: saturate(0.42) brightness(0.68);
  }
  .constellation-node.is-on b {
    filter: none;
    box-shadow: 0 0 0 2px color-mix(in oklch, var(--ep-accent) 45%, transparent), var(--ep-shadow-cover);
  }
  .constellation-node span {
    color: var(--ep-ink-3);
    font-size: 12px;
    white-space: nowrap;
  }
  .constellation-node.is-on span { color: var(--ep-ink-1); }
  .constellation-node b[data-tone="al"], .flip-front[data-tone="al"] { background: linear-gradient(140deg, var(--ep-tracker-al), color-mix(in oklch, var(--ep-tracker-al) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="mal"], .flip-front[data-tone="mal"] { background: linear-gradient(140deg, var(--ep-tracker-mal), color-mix(in oklch, var(--ep-tracker-mal) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="kt"], .flip-front[data-tone="kt"] { background: linear-gradient(140deg, var(--ep-tracker-kitsu), color-mix(in oklch, var(--ep-tracker-kitsu) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="mu"], .flip-front[data-tone="mu"] { background: linear-gradient(140deg, var(--ep-tracker-ol), color-mix(in oklch, var(--ep-tracker-ol) 68%, var(--ep-bg-base))); }
  .constellation-node b[data-tone="hc"], .flip-front[data-tone="hc"] { background: linear-gradient(140deg, var(--ep-accent), color-mix(in oklch, var(--ep-accent) 62%, var(--ep-bg-base))); }
  .tracker-initials { color: var(--ep-on-accent); font-size: 11px; font-weight: 700; letter-spacing: 0.02em; }
  @keyframes tr-dash { to { stroke-dashoffset: -10.4; } }
  @keyframes tr-node-in { from { opacity: 0; transform: translate(-50%, -50%) scale(0.4); } }
  @keyframes tr-pulse { 50% { opacity: 0.45; transform: scale(0.85); } }
  @keyframes tr-roll { 0%, 45% { transform: none; } 50%, 100% { transform: translateY(-13px); } }
  .books-label { margin-top: 16px; }
  @media (width < 1180px) {
    .tracker-split { grid-template-columns: 1fr; }
    .tracker-constellation { display: none; }
  }
  .fr-row-copy small.is-connected { color: var(--ep-ok); }
  .flip { width: 34px; height: 34px; flex: none; perspective: 300px; }
  .flip-inner { position: relative; display: block; width: 100%; height: 100%; transform-style: preserve-3d; transition: transform .9s var(--ep-ease-out); }
  .flip.is-on .flip-inner { transform: rotateY(180deg); }
  .flip-front, .flip-back { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; border-radius: 10px; backface-visibility: hidden; }
  .flip-front { background: var(--ep-bg-base); }
  .flip-front img { width: 100%; height: 100%; object-fit: contain; }
  .flip-back { color: var(--ep-ok); background: color-mix(in srgb, var(--ep-ok) 18%, var(--ep-bg-base)); transform: rotateY(180deg); }
  .auth-sheet { display: grid; gap: 12px; }
  .auth-sheet header { display: flex; align-items: center; gap: 12px; }
  .auth-sheet header strong { flex: 1; color: var(--ep-ink-1); font-size: 16px; font-weight: 750; }
  .auth-sheet p { margin: 0; color: var(--ep-ink-3); font-size: 12.5px; line-height: 1.55; }
  .auth-sheet .fr-error { margin: 0; }
  .auth-wait { display: flex; align-items: center; gap: 14px; padding: 14px; border-radius: 14px; color: var(--ep-ink-2); background: var(--ep-hover); font-size: 12.5px; line-height: 1.5; }
  .browser-art { position: relative; width: 56px; height: 42px; flex: none; overflow: hidden; border-radius: 8px; background: var(--ep-pressed); }
  .browser-art::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 9px; background: var(--ep-line); }
  .browser-art i { position: absolute; left: 8px; right: 8px; height: 4px; border-radius: 2px; background: var(--ep-line); }
  .browser-art i:nth-child(1) { top: 16px; }
  .browser-art i:nth-child(2) { top: 24px; right: 20px; }
  .scan { position: absolute; left: 0; right: 0; height: 14px; background: linear-gradient(180deg, transparent, color-mix(in srgb, var(--ep-accent) 35%, transparent), transparent); animation: trackers-scan 1.6s ease-in-out infinite; }
  .redirect summary { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 8px; padding: 4px; color: var(--ep-accent); font-size: 12px; font-weight: 650; list-style: none; cursor: pointer; }
  .redirect summary::-webkit-details-marker { display: none; }
  .redirect summary :global(svg) { transition: transform .4s var(--ep-ease-out); }
  .redirect[open] summary :global(svg) { transform: rotate(90deg); }
  .auth-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  @keyframes trackers-scan { from { top: -14px; } to { top: 42px; } }
  @media (max-width: 560px) {
    .fr-footer { flex-wrap: wrap; }
  }
</style>
