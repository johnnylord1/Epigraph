<script lang="ts">
  import { DotsThree, House } from "phosphor-svelte";
  import type { LibraryCardVM } from "../../lib/library/contracts";
  import LibraryCard from "../library/LibraryCard.svelte";
  import LibraryFeaturedHero from "../library/LibraryFeaturedHero.svelte";
  import { setupCovers } from "./setupCovers";

  /* What the Library draws and setup does not (the light behind the featured cover, its tinted shadow
     and title, the cards, the canvas), drawn once where nobody can see it, then what the first visit to
     Browse adds. On a new computer all of it met the graphics card in the frame that opened the page and
     froze it for up to 220 ms. The hero and the cards are the real ones, so what is rehearsed cannot
     drift from what is shown. The parts come in one at a time: drawn together they held the step the
     person is on for half a second. */
  let { onDone }: { onDone: () => void } = $props();

  const PARTS = [
    ".wash, .canvas", ".light", ".hero",
    ".card-copy", ".card-cover-container", ".cover", ".cover-progress-track", ".resume-link",
    ".hovered:not(.leaving)", ".hovered > i", ".hovered > svg", ".leaving",
    ".browse", ".skeleton:not(.square)", ".square", ".browse > svg", ".browse path",
  ];
  const PAUSE_MS = 60;
  // The covers decode and the light resolves its hue within this.
  const STAYS_MS = 900;
  const nothing = () => {};
  const card = (id: string, coverSrc: string, readingMark?: LibraryCardVM["readingMark"]): LibraryCardVM => ({
    id, coverSrc, readingMark, title: id, subtitle: id, coverFit: "cover", badges: [], metaChips: [],
    progress: null, selectable: false, selected: false,
  });
  const cards = [
    // The bar at the foot of a cover: a library that came from another device is already being read.
    { ...card("rehearsal-reading", setupCovers.naruto.src, { label: "41%", done: false }), progress: { primaryLabel: "", percent: 0.41 } },
    card("rehearsal-read", setupCovers.bleach.src, { label: "100%", done: true }),
  ];

  function revealParts(host: HTMLElement) {
    const parts = PARTS.map((selector) => Array.from(host.querySelectorAll<HTMLElement | SVGElement>(selector)));
    for (const element of parts.flat()) element.style.visibility = "hidden";
    let timer = 0;
    let frame = 0;
    // Counting from the frames that drew each part gives a slow computer the time it needs.
    const revealNext = () => {
      const part = parts.shift();
      if (!part) { timer = window.setTimeout(onDone, STAYS_MS); return; }
      for (const element of part) element.style.visibility = "";
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { timer = window.setTimeout(revealNext, PAUSE_MS); }); });
    };
    revealNext();
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }
</script>

<div class="library-rehearsal" inert aria-hidden="true" {@attach revealParts}>
  <div class="wash"></div>
  <div class="canvas">
    <!-- Once the page is in, the cover's light blends straight into the rounded canvas (see CoverLight);
         while it fades in, only into the page. The card draws the two its own way. -->
    <div class="light"><i style:background-image={`url("${setupCovers.frieren.src}")`}></i></div>
    <div class="page">
      <div class="hero"><LibraryFeaturedHero title="Epigraph" author="Epigraph" coverSrc={setupCovers.frieren.src} started={false} eyebrow="Epigraph" detail="" alsoReading={[]} onResume={nothing} onDetails={nothing} /></div>
      <div class="cards">
        {#each cards as vm (vm.id)}<div class="card-slot"><LibraryCard {vm} onResume={nothing} /></div>{/each}
        <!-- A card under the pointer, which opening the Library often leaves there: the cover dimmed by its
             filter, the scrim and the glyph. An icon makes the card use its second set of programs. -->
        <div class="hovered"><img src={setupCovers.onepiece.src} alt="" /><i></i><House size={17} /><DotsThree size={17} /></div>
        <!-- And one the pointer is leaving: while the filter fades, the cover is a layer of its own. -->
        <div class="hovered leaving"><img src={setupCovers.onepiece.src} alt="" /></div>
      </div>
    </div>
    <!-- Browse: its light, the loading covers, and an icon and an outline over the same light. -->
    <div class="browse">
      <i class="skeleton"></i><i class="skeleton square"></i>
      <House size={17} /><svg width="16" height="16" viewBox="0 0 16 16"><path d="M3 3 13 13" /></svg>
    </div>
  </div>
</div>

<style>
  .library-rehearsal {
    position: fixed;
    inset: 0;
    /* On top: what an opaque layer covers is never drawn. */
    z-index: 2147483647;
    overflow: hidden;
    contain: strict;
    opacity: 0.004;
    pointer-events: none;
  }
  .wash { position: absolute; inset: 0; background: var(--ep-sky-wash); }
  .canvas {
    container: canvas / inline-size;
    position: absolute;
    inset: 44px 8px 8px 236px;
    overflow: hidden;
    border-radius: var(--ep-radius-sheet);
    background: var(--ep-canvas-glow), var(--ep-bg-canvas);
    box-shadow: var(--ep-canvas-rim);
  }
  .light {
    position: absolute;
    inset: 0 auto auto 0;
    width: 264px;
    height: 284px;
    transform: translateZ(0);
    opacity: var(--ep-glow-opacity, 0.32);
    mix-blend-mode: var(--ep-glow-blend, screen);
    mask-image: radial-gradient(closest-side, var(--ep-ink-1) 35%, transparent);
  }
  .light i { position: absolute; inset: -14px; background-position: center; background-size: cover; filter: blur(70px) saturate(1.25); transform: scale(1.12); }
  .page { position: relative; height: 100%; box-sizing: border-box; padding: 32px 36px; opacity: 0.5; will-change: transform, opacity; }
  .cards { display: flex; gap: 24px; margin-top: 40px; }
  .card-slot, .hovered { flex: 0 0 172px; }
  /* Resume, which a card shows under the pointer, with its fading line. */
  .card-slot :global(.resume-link) { opacity: 1; }
  .hovered { position: relative; color: var(--ep-accent); }
  .hovered img { display: block; width: 172px; height: 258px; border-radius: var(--ep-radius-cover); object-fit: cover; filter: var(--component-library-card-cover-grid-hover-filter); }
  .leaving { overflow: hidden; border-radius: var(--ep-radius-cover); }
  .leaving img { will-change: filter; }
  .hovered i { position: absolute; inset: 0 0 auto; height: 72px; border-radius: var(--ep-radius-cover); background: linear-gradient(to bottom, var(--ep-scrim), transparent); }
  .hovered :global(svg) { position: relative; opacity: 0.8; }
  .browse { position: absolute; right: 0; bottom: 0; width: 460px; height: 300px; background: var(--component-browse-searchlanding-background); opacity: 0.5; transform: translate(0.4px, 0.4px); will-change: transform; }
  .browse .skeleton { display: block; width: 140px; height: 120px; border-radius: var(--radius-md); }
  .browse .square { border-radius: 0; }
  .browse path { fill: none; stroke: var(--ep-ink-2); }
</style>
