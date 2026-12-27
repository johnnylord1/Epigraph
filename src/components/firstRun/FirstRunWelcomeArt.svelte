<script lang="ts">
  import { setupCovers } from "./setupCovers";

  /* The wall of covers behind the welcome. It is its own piece so the launch screen can have it drawn
     once, out of sight, before anyone sees it move. */
  const covers = Object.values(setupCovers);
  const WELCOME_WALL_COLUMNS = Array.from({ length: 9 }, (_, col) =>
    Array.from({ length: 6 }, (_, row) => ({
      ...covers[(col * 6 + row) % covers.length],
      key: `${col}-${row}`,
      delay: col + row * 2,
    })),
  );
</script>

<div class="welcome-persp" aria-hidden="true">
  <div class="welcome-wall">
    {#each WELCOME_WALL_COLUMNS as col, colIndex (colIndex)}
      <div class="welcome-colm" class:is-even={colIndex % 2 === 1}>
        {#each col as tile (tile.key)}
          <span class="welcome-cover fr-toned-cover" style:--d={tile.delay} style:--cover-hue={tile.hue}>
            <img src={tile.src} alt="" loading="eager" decoding="async" />
          </span>
        {/each}
      </div>
    {/each}
  </div>
</div>
<div class="welcome-hush" aria-hidden="true"></div>
<div class="welcome-sweep" aria-hidden="true"></div>

<style>
  .welcome-persp {
    position: absolute;
    inset: 0;
    z-index: -1;
    perspective: 1400px;
    perspective-origin: 50% 30%;
    pointer-events: none;
    overflow: hidden;
  }
  .welcome-wall {
    position: absolute;
    inset: -30% -18% -10%;
    display: grid;
    grid-template-columns: repeat(9, 1fr);
    gap: 2.2cqw;
    transform: rotateX(38deg) rotateZ(-14deg) translateY(-6%);
    transform-style: preserve-3d;
    animation: welcome-wall-in 1.4s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  .welcome-colm {
    display: flex;
    flex-direction: column;
    gap: 2.2cqw;
    animation: welcome-drift 70s steps(2100) infinite alternate;
  }
  .welcome-colm.is-even {
    animation-direction: alternate-reverse;
    margin-top: -9cqw;
  }
  .welcome-cover {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: var(--ep-radius-cover);
    overflow: hidden;
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
    opacity: 0.42;
    animation: welcome-cov-in 0.7s calc(var(--d, 0) * 20ms) ease-out both;
  }
  .welcome-cover img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .welcome-cover::after {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--ep-fr-cover-tint, transparent);
    mix-blend-mode: color;
  }
  .welcome-hush {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background:
      linear-gradient(to bottom, color-mix(in oklch, var(--ep-bg-base) 75%, transparent), transparent 11%),
      radial-gradient(ellipse 42% 48% at 50% 50%, color-mix(in oklch, var(--ep-bg-base) 94%, transparent) 25%, color-mix(in oklch, var(--ep-bg-base) 50%, transparent) 70%, color-mix(in oklch, var(--ep-bg-base) 15%, transparent));
  }
  .welcome-sweep {
    position: absolute;
    inset: 0 auto 0 0;
    width: 260%;
    z-index: -1;
    pointer-events: none;
    background: linear-gradient(105deg, transparent 38%, color-mix(in oklch, var(--ep-accent) 16%, transparent) 48%, transparent 58%);
    mix-blend-mode: screen;
    animation: welcome-sweep 1.8s 0.5s cubic-bezier(0.5, 0, 0.3, 1) both;
  }
  @keyframes welcome-wall-in { from { transform: rotateX(62deg) rotateZ(-14deg) translateY(14%); opacity: 0; } }
  @keyframes welcome-cov-in { from { opacity: 0; transform: translateZ(-120px); } }
  @keyframes welcome-drift { to { transform: translateY(-22cqw); } }
  @keyframes welcome-sweep { from { transform: translateX(-73.85%); } to { transform: translateX(24.6%); } }

  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-wall,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-colm,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-cover,
    :global(html:not([data-epigraph-reduced-motion="false"])) .welcome-sweep { animation: none !important; transition: none !important; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-wall,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-colm,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-cover,
  :global(html[data-epigraph-reduced-motion="true"]) .welcome-sweep { animation: none !important; transition: none !important; }
</style>
