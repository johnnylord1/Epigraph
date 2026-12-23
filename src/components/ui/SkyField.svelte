<script lang="ts">
  interface Props {
    count?: number;
    seed?: number;
  }

  let { count = 70, seed = 21 }: Props = $props();

  interface StarDot {
    id: number;
    depth: number;
    left: string;
    top: string;
    size: string;
    opacity: string;
    duration: string;
    delay: string;
  }

  interface Sparkle {
    id: number;
    left: string;
    top: string;
    scale: string;
    duration: string;
    delay: string;
  }

  const field = $derived.by(() => {
    let s = seed * 9301 + 49297;
    const rnd = () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };

    const sizes = [0.9, 1.3, 2];
    const dots: StarDot[] = Array.from({ length: count }, (_, i) => {
      const x = (rnd() * 100).toFixed(2);
      const y = (rnd() * 100).toFixed(2);
      const depth = i % 3;
      const z = (sizes[depth] * (0.8 + rnd() * 0.5)).toFixed(2);
      const opacity = (0.45 + rnd() * 0.55).toFixed(2);
      const duration = (2.4 + rnd() * 5).toFixed(1);
      const delay = (rnd() * 6).toFixed(1);
      return {
        id: i,
        depth,
        left: `${x}%`,
        top: `${y}%`,
        size: `${z}px`,
        opacity,
        duration: `${duration}s`,
        delay: `${delay}s`,
      };
    });

    const sparkleCount = Math.max(2, Math.round(count / 45));
    const sparkles: Sparkle[] = Array.from({ length: sparkleCount }, (_, k) => {
      const x = 8 + rnd() * 84;
      let y = 6 + rnd() * 80;
      if (x < 40 && y < 40) y += 44;
      return {
        id: k,
        left: `${x.toFixed(1)}%`,
        top: `${y.toFixed(1)}%`,
        scale: (0.6 + rnd() * 0.7).toFixed(2),
        duration: `${(4 + rnd() * 4).toFixed(1)}s`,
        delay: `${(rnd() * 5).toFixed(1)}s`,
      };
    });

    return { dots, sparkles };
  });
</script>

<div class="ep-sky" aria-hidden="true">
  <div class="ep-sky__wash"></div>
  <div class="ep-sky__stars">
    {#each field.dots as dot (dot.id)}
      <i
        class={`ep-sky__dot ep-sky__dot--d${dot.depth}`}
        style:left={dot.left}
        style:top={dot.top}
        style:--s={dot.size}
        style:--o={dot.opacity}
        style:--t={dot.duration}
        style:--w={dot.delay}
      ></i>
    {/each}
    {#each field.sparkles as sp (sp.id)}
      <b
        class="ep-sky__spark"
        style:left={sp.left}
        style:top={sp.top}
        style:--k={sp.scale}
        style:--t={sp.duration}
        style:--w={sp.delay}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 0L11.3 8.7L20 10L11.3 11.3L10 20L8.7 11.3L0 10L8.7 8.7Z" />
        </svg>
      </b>
    {/each}
  </div>
</div>

<style>
  .ep-sky {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .ep-sky__wash {
    position: absolute;
    inset: 0;
    background: var(--ep-sky-wash);
  }

  .ep-sky__stars {
    position: absolute;
    inset: 0;
    opacity: var(--ep-sky-opacity);
  }

  .ep-sky__dot {
    position: absolute;
    display: block;
    width: var(--s);
    height: var(--s);
    border-radius: 50%;
    /* The star's own strength lives in its color, so the twinkle keyframes hold only plain numbers:
       keyframes that read a custom property run on the main thread and restyle every star each frame. */
    background: color-mix(in srgb, var(--ep-star) calc(var(--o) * 100%), transparent);
    animation: ep-star-twinkle var(--t) var(--w) ease-in-out infinite alternate;
  }

  .ep-sky__spark {
    position: absolute;
    display: block;
    width: calc(10px * var(--k));
    height: calc(10px * var(--k));
    margin: calc(-5px * var(--k));
    color: var(--ep-star);
    animation: ep-star-spark var(--t) var(--w) ease-in-out infinite;
  }

  .ep-sky__spark svg {
    width: 100%;
    height: 100%;
    fill: currentColor;
    display: block;
  }

  @keyframes ep-star-twinkle {
    0% { opacity: 1; }
    60% { opacity: 0.25; }
    100% { opacity: 1; transform: scale(1.25); }
  }

  @keyframes ep-star-spark {
    0%, 100% { opacity: 0.2; transform: scale(0.55) rotate(0deg); }
    50% { opacity: 0.9; transform: scale(1) rotate(45deg); }
  }

  /* Minimized or in the tray (the app sets this from the window, since WebView2 keeps the page
     visible): nobody sees the stars, so they hold and pick up where they stopped. */
  :global(html[data-epigraph-out-of-sight="true"]) .ep-sky__dot,
  :global(html[data-epigraph-out-of-sight="true"]) .ep-sky__spark {
    animation-play-state: paused;
  }

  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) .ep-sky__dot,
    :global(html:not([data-epigraph-reduced-motion="false"])) .ep-sky__spark {
      animation: none;
    }
  }

  :global(html[data-epigraph-reduced-motion="true"]) .ep-sky__dot,
  :global(html[data-epigraph-reduced-motion="true"]) .ep-sky__spark {
    animation: none;
  }
</style>
