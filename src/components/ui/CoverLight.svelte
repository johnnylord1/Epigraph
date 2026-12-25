<script lang="ts">
  /**
   * Localized cover light pool per DESIGN.md & kit.js:
   * Hugs the featured `.lit` cover (up to 56px past its sides, always >= 20px
   * from the canvas edge so it never reaches the sidebar, 28px above and below),
   * and moves with the cover as the page scrolls. Never a top-edge banner.
   */
  interface Props {
    src?: string | null;
    canvasEl?: HTMLElement | null;
    container?: HTMLElement | null;
    scrollEl?: HTMLElement | null;
    targetEl?: HTMLElement | null;
    target?: HTMLElement | null;
    className?: string;
  }

  let {
    src = null,
    canvasEl = null,
    container = null,
    scrollEl = null,
    targetEl = null,
    target = null,
    className = "",
  }: Props = $props();

  const resolvedCanvasEl = $derived(canvasEl ?? container);
  const resolvedTargetEl = $derived(targetEl ?? target);
  let poolStyle = $state("");

  function updatePlacement() {
    const cv = resolvedCanvasEl;
    const tg = resolvedTargetEl;
    if (!cv || !tg) {
      poolStyle = "";
      return;
    }
    const c = cv.getBoundingClientRect();
    const r = tg.getBoundingClientRect();
    if (c.width <= 0 || r.width <= 0 || r.height <= 0) return;

    const sideSpread = Math.max(0, Math.min(56, r.left - c.left - 20));
    const left = Math.round(r.left - c.left - sideSpread);
    const top = Math.round(r.top - c.top - 28);
    const width = Math.round(r.width + 2 * sideSpread);
    const height = Math.round(r.height + 56);
    poolStyle = `left:${left}px;top:${top}px;width:${width}px;height:${height}px;`;
  }

  $effect(() => {
    const cv = resolvedCanvasEl;
    const tg = resolvedTargetEl;
    const sc = scrollEl ?? (cv?.querySelector<HTMLElement>(".ep-home-scroll, .scroll-surface, [data-scroll-surface]") ?? null);
    void src;
    if (!cv || !tg) {
      poolStyle = "";
      return;
    }

    let rafId = 0;
    const schedule = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updatePlacement();
      });
    };

    // The observer's first callback lands after layout and before paint, so placing the light there
    // costs no extra layout. Later changes are batched per frame.
    let placed = false;
    const ro = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          if (placed) {
            schedule();
            return;
          }
          placed = true;
          updatePlacement();
        })
      : null;
    if (!ro) updatePlacement();
    ro?.observe(cv);
    ro?.observe(tg);
    sc?.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
      sc?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  });
</script>

{#if src && poolStyle}
  <div class={`ep-cover-light ${className}`.trim()} style={poolStyle} aria-hidden="true">
    <div class="ep-cover-light__img" style:background-image={`url("${src}")`}></div>
  </div>
{/if}

<style>
  .ep-cover-light {
    position: absolute;
    z-index: 0;
    pointer-events: none;
    overflow: visible;
    transform: translateZ(0);
    opacity: var(--ep-glow-opacity, 0.32);
    mix-blend-mode: var(--ep-glow-blend, screen);
    -webkit-mask-image: radial-gradient(closest-side, var(--ep-ink-1) 35%, transparent);
    mask-image: radial-gradient(closest-side, var(--ep-ink-1) 35%, transparent);
  }

  .ep-cover-light__img {
    position: absolute;
    inset: -14px;
    background-size: cover;
    background-position: center;
    filter: blur(70px) saturate(1.25);
    transform: scale(1.12);
  }

  :global(html[data-epigraph-cover-glow="false"]) .ep-cover-light {
    display: none;
  }
</style>
