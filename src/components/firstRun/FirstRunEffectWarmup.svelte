<script lang="ts">
  import FirstRunRehearsal from "./FirstRunRehearsal.svelte";
  import { warmUpSyncdQr } from "../../lib/syncdQr";
  import { getBuiltinExactThemePropertyNames } from "../../lib/theme/provider";
  import { onDestroy } from "svelte";
  import { setupCovers } from "./setupCovers";
  import { firstRunLaunch } from "./firstRunLaunch.svelte";

  /* The graphics card builds a small program for each kind of effect (a gradient, a blur, a cover in a
     rounded clip) the first time it draws one, and nothing else is drawn meanwhile: 100 to 500 ms each.
     On a new computer that froze every first-run step the first time it opened. This draws the welcome
     and then one sample of each kind, so the steps find them ready; WebView2 keeps them on disk
     afterwards. The launch screen covers the slow ones: it leaves once they are drawn, even if the
     server is still starting. The quick ones go on while the welcome is on screen. The samples are real drawings at an opacity nobody can see: at zero, or hidden,
     they would not be drawn. Each sample leaves room around its shape and is large enough, because the
     card uses other programs for shapes that fill their layer and for small clips. A moving layer holds a
     letter because a layer of one flat color is drawn without its texture. */
  const cover = setupCovers.frieren.src;
  // The launch mark draws itself in 680 ms; after that little on that screen moves, so a pause hides there.
  const START_MS = 750;
  /** The first samples, each a freeze of its own on a new computer; the launch screen waits for these. */
  const SLOW_SAMPLES = 8;
  const SLOW_PAUSE_MS = 16;
  const PAUSE_MS = 60;
  const LAST_STAYS_MS = 600;
  /** The launch screen never waits longer than this for drawings, as on a card that draws nothing. */
  const LONGEST_COVER_MS = 6000;
  /** Nothing is drawn while a screen comes in: the welcome takes 1.9 s, a step far less. */
  const WELCOME_ENTRANCE_MS = 2200;
  const STEP_ENTRANCE_MS = 1200;

  let started = $state(false);
  let welcomeDrawn = $state(false);
  let done = $state(false);
  let quietUntil = 0;
  /* The rehearsal needs a screen where little moves; the samples may finish on any. */
  let entering = $state(false);
  const mayRehearse = $derived(firstRunLaunch.covered || (firstRunLaunch.welcome && !entering));

  const startTimer = setTimeout(() => { started = true; }, START_MS);
  const coverTimer = setTimeout(() => { firstRunLaunch.drawn = true; }, LONGEST_COVER_MS);
  onDestroy(() => {
    clearTimeout(startTimer);
    clearTimeout(coverTimer);
    firstRunLaunch.drawn = true;
  });

  $effect(() => {
    if (firstRunLaunch.covered) return;
    const entrance = firstRunLaunch.welcome ? WELCOME_ENTRANCE_MS : STEP_ENTRANCE_MS;
    quietUntil = performance.now() + entrance;
    entering = true;
    const timer = setTimeout(() => { entering = false; }, entrance);
    return () => clearTimeout(timer);
  });
  let rehearsed = $state(false);
  let libraryDrawn = $state(false);

  /** The first theme change reads every rule of the app's CSS once; the list is kept from then on. */
  function warmUpThemeChange() {
    getBuiltinExactThemePropertyNames(document.documentElement);
  }

  /* One sample at a time, the next only after two more frames came out: a slow computer takes longer
     instead of stalling on several at once, and the launch screen keeps moving in between. Every
     sample stays until the end, because one removed while the card is still busy is never drawn. */
  function revealSamples(host: HTMLElement) {
    const samples = Array.from(host.children) as HTMLElement[];
    let timer = 0;
    let frame = 0;
    const afterTwoFrames = (run: () => void) => {
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(run); });
    };
    let drawn = 0;
    const revealNext = () => {
      if (drawn >= SLOW_SAMPLES) firstRunLaunch.drawn = true;
      const quiet = quietUntil - performance.now();
      if (quiet > 0) {
        timer = window.setTimeout(revealNext, quiet);
        return;
      }
      const sample = samples.shift();
      if (sample) sample.style.display = "block";
      drawn += 1;
      const wait = samples.length === 0 ? LAST_STAYS_MS : drawn < SLOW_SAMPLES ? SLOW_PAUSE_MS : PAUSE_MS;
      const then = sample ? revealNext : () => { done = true; };
      afterTwoFrames(() => { timer = window.setTimeout(then, sample ? wait : 0); });
    };
    revealNext();
    return () => { window.clearTimeout(timer); cancelAnimationFrame(frame); };
  }
</script>

{#if !started}
  <!-- The launch mark is drawing itself. -->
{:else if firstRunLaunch.covered && !welcomeDrawn}
  <FirstRunRehearsal part="welcome" onDone={() => { welcomeDrawn = true; }} />
{:else if !done}
  <div class="warmup" aria-hidden="true" {@attach revealSamples}>
    <!-- Gradients, the slowest: theme previews, sync halo, backup files. -->
    <div class="layer"><i class="stops-4"></i></div>
    <div class="layer"><i class="stops-8"></i></div>
    <div class="layer"><i class="radial"></i></div>
    <div class="layer"><i class="radial faded"></i></div>
    <div class="layer"><i class="plain-gradient"></i></div>
    <!-- Shapes and covers cut by a rounded corner. -->
    <div class="layer"><b class="clip"><i class="stops-4 at-corner"></i></b></div>
    <div class="layer"><b class="clip"><i class="solid at-corner"></i></b></div>
    <div class="layer"><b class="clip"><b class="clip"><img src={cover} alt="" /></b></b></div>
    <div class="layer"><b class="clip"><img class="at-corner square" src={cover} alt="" /></b></div>
    <div class="layer"><img class="square" src={cover} alt="" /></div>
    <div class="layer"><b class="masked"><img src={cover} alt="" /></b></div>
    <!-- Covers with a filter or dimmed. -->
    <div class="layer"><img class="toned" src={cover} alt="" /></div>
    <div class="layer"><b class="clip"><img class="toned" src={cover} alt="" /></b></div>
    <div class="layer"><b><img class="toned small" src={cover} alt="" /></b></div>
    <div class="layer"><b><img class="faded small" src={cover} alt="" /></b></div>
    <div class="layer"><img class="faded" src={cover} alt="" /></div>
    <div class="layer"><b class="dimmed"><img src={cover} alt="" />a</b></div>
    <div class="layer"><b class="clip dimmed-soft"><i class="solid own-layer">a</i></b></div>
    <!-- Tilted layers, shadows and blurs. -->
    <div class="layer"><b class="clip tilted"><i class="solid own-layer">a</i></b></div>
    <div class="layer"><b class="clip tilted faded"><i class="solid own-layer">a</i></b></div>
    <div class="layer"><b class="tilted dimmed"><i class="solid own-layer">a</i></b></div>
    <div class="layer"><i class="solid soft-shadow"></i></div>
    <div class="layer"><i class="solid wide-shadow"></i></div>
    <div class="layer"><i class="drop-shadow">a</i></div>
    <!-- The trackers' map: lines behind an SVG mask, plain and glowing, and round nodes. -->
    <div class="layer"><svg viewBox="0 0 100 100"><mask id="fr-warmup-mask" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><rect class="mask-on" x="-20" y="-20" width="140" height="140" /><rect class="mask-off" x="40" y="40" width="20" height="10" /></mask><g mask="url(#fr-warmup-mask)"><path d="M5 5 90 80" /></g></svg></div>
    <div class="layer"><svg viewBox="0 0 100 100"><g class="glow"><g mask="url(#fr-warmup-mask)"><path d="M5 80 90 5" /></g></g></svg></div>
    <div class="layer"><i class="solid node"></i></div>
    <div class="layer"><b class="blurred"><i class="solid own-layer">a</i></b></div>
    <!-- The ring of a waiting row: a border with one side of another color. Upright, as its own layer draws it. -->
    <div class="layer"><i class="ring"></i></div>
  </div>
{:else if mayRehearse && !rehearsed}
  <FirstRunRehearsal onDone={() => { rehearsed = true; void warmUpSyncdQr(); warmUpThemeChange(); }} />
{:else if !entering && !firstRunLaunch.covered && !libraryDrawn}
  <!-- On whichever step the person is reading by now. -->
  {#await import("./FirstRunLibraryRehearsal.svelte") then { default: FirstRunLibraryRehearsal }}
    <FirstRunLibraryRehearsal onDone={() => { libraryDrawn = true; }} />
  {/await}
{/if}

<style>
  .warmup {
    position: fixed;
    inset: 0 auto auto 0;
    z-index: 2147483647;
    width: 460px;
    height: 460px;
    contain: strict;
    opacity: 0.004;
    pointer-events: none;
  }
  .layer { display: none; position: absolute; inset: 0 auto auto 0; width: 230px; height: 230px; will-change: transform; }
  .layer:nth-child(4n + 2) { left: 76px; }
  .layer:nth-child(4n + 3) { left: 152px; }
  .layer:nth-child(4n + 4) { left: 228px; }
  .layer:nth-child(n + 5) { top: 76px; }
  .layer:nth-child(n + 9) { top: 152px; }
  .layer:nth-child(n + 13) { top: 228px; }
  .layer > * { position: absolute; left: 4.5px; top: 4.5px; width: 200px; height: 200px; border-radius: 7px; }
  b, i { display: block; }
  img { display: block; width: 100%; height: 100%; object-fit: cover; }

  .solid { background: var(--ep-bg-lift); }
  .stops-4 { background: linear-gradient(90deg, var(--ep-accent), color-mix(in oklch, var(--ep-accent) 40%, transparent)); }
  .stops-8 { background: linear-gradient(90deg, var(--ep-accent), var(--ep-accent-deep) 10%, var(--ep-accent) 20%, var(--ep-accent-deep) 40%, var(--ep-accent) 60%, transparent 80%); }
  .radial { background: radial-gradient(closest-side, var(--ep-accent), color-mix(in oklch, var(--ep-accent) 40%, transparent) 50%, transparent); }
  .plain-gradient { background: linear-gradient(90deg, black, transparent); }
  .faded { opacity: 0.5; }

  .clip { overflow: hidden; border-radius: 12px; }
  .clip > .clip { width: 180px; height: 90px; margin: -3px; border-radius: 7px; }
  .clip > .clip > img { height: 200px; }
  .at-corner { height: 60px; margin: -3px 20px; border-radius: 7px; }
  .square { border-radius: 0; }
  .small { width: 120px; height: 120px; border-radius: 6px; }
  .masked { mask-image: linear-gradient(90deg, transparent, var(--ep-ink-1) 30px, var(--ep-ink-1) 80%, transparent); }

  .toned { filter: brightness(0.9) contrast(1.05); }
  .dimmed { opacity: 0.42; filter: saturate(0.5) blur(0.4px); }
  .dimmed-soft { opacity: 0.5; }
  .own-layer { height: 190px; will-change: transform; }
  .tilted { transform: rotate(7deg); }
  .soft-shadow { box-shadow: var(--ep-shadow-cover); }
  .wide-shadow { box-shadow: 0 30px 50px -30px var(--ep-accent); }
  .drop-shadow { filter: drop-shadow(0 5px 12px var(--ep-accent)); color: var(--ep-accent); }
  path { fill: none; stroke: var(--ep-accent); }
  .mask-on { fill: white; }
  .mask-off { fill: black; }
  .glow { filter: drop-shadow(0 0 1.5px var(--ep-accent)); }
  .layer > .node { width: 60px; height: 60px; border-radius: 50%; box-shadow: var(--ep-shadow-cover), 0 0 60px -10px var(--ep-accent); }
  .blurred { filter: blur(2px); }
  .layer > .ring { width: 14px; height: 14px; border: 2px solid var(--ep-track); border-top-color: var(--ep-accent); border-radius: 4px; }
</style>
