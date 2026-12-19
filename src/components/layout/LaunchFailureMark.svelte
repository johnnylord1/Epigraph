<script lang="ts">
  import EpigraphMark from "../ui/EpigraphMark.svelte";

  // Position, height, lateral shift and hue of the five bands in boot-error.html.
  const bands = [
    [24, 2, 5, 60],
    [40, 4, -7, 200],
    [55, 2, 8, 120],
    [68, 5, -5, 300],
    [80, 2, 6, 160],
  ];
</script>

<!-- This is decorative, and the reduced-motion treatments below keep it still. -->
<span class="failure-mark" aria-hidden="true">
  <span class="failure-static">
    {#each bands as [top, height, shift, hue] (top)}
     <span class="failure-band" style:--band-t={`${top}%`} style:--band-h={`${height}px`} style:--band-dx={`${shift}px`} style:--band-hr={`${hue}deg`}></span>
    {/each}
  </span>
  <span class="failure-mark-stack">
    <EpigraphMark size={72} className="brand-mark" />
    <EpigraphMark size={72} className="failure-layer s" />
    <EpigraphMark size={72} className="failure-layer r" />
    <EpigraphMark size={72} className="failure-layer c" />
  </span>
</span>

<style>
  /* The quiet part of the 5-second loop is intentional; match the approved 2-second onset. */
  .failure-mark { position: relative; display: grid; --failure-clock: 5s 2s infinite ease-in-out; }

  .failure-mark-stack { display: grid; position: relative; z-index: 1; }
  .failure-mark-stack > :global(.ep-mark) { grid-area: 1 / 1; }
  .failure-mark-stack { animation: launch-failure-gl-base var(--failure-clock); }
  .failure-mark-stack :global(.failure-layer) { opacity: 0; mix-blend-mode: screen; animation: launch-failure-gl-r var(--failure-clock); }
  .failure-mark-stack :global(.failure-layer.r) { filter: grayscale(1) brightness(0.8) sepia(1) saturate(7) hue-rotate(-45deg); }
  .failure-mark-stack :global(.failure-layer.c) { filter: grayscale(1) brightness(0.8) sepia(1) saturate(7) hue-rotate(150deg); animation-name: launch-failure-gl-c; }
  .failure-mark-stack :global(.failure-layer.s) { mix-blend-mode: normal; filter: saturate(0.25); animation-name: launch-failure-gl-s; }
  /* the same bursts tear the sky around the mark: thin bands that shift sideways and recolour the stars and glow behind them,
    with a little static, fading out from the mark */
  .failure-static { position: absolute; left: 50%; top: 50%; opacity: 0.75; width: 120px; height: 104px; translate: -50% -52%; z-index: 0; pointer-events: none;
    mask-image: radial-gradient(closest-side, currentColor 55%, transparent); }
  .failure-static::before { content: ""; position: absolute; inset: 20% 26%; opacity: 0; filter: blur(12px);
    background: radial-gradient(closest-side at 42% 50%, color-mix(in oklch, var(--ep-danger) 55%, transparent), transparent), radial-gradient(closest-side at 58% 50%, color-mix(in oklch, var(--ep-accent) 50%, transparent), transparent); }
  .failure-static::before { animation: launch-failure-gz-halo var(--failure-clock); }
  @keyframes launch-failure-gz-halo {
    0%, 25.6%, 100% { opacity: 0; transform: none; }
    0.4% { opacity: 0.7; transform: translateX(0px) scaleX(1.12); }
    1.6% { opacity: 0.59; transform: translateX(-2.4px) scaleX(1.1); }
    3.2% { opacity: 0.5; transform: translateX(-2.88px) scaleX(1.09); }
    4.8% { opacity: 0.43; transform: translateX(-1.73px) scaleX(1.07); }
    6.4% { opacity: 0.36; transform: translateX(0px) scaleX(1.06); }
    8.0% { opacity: 0.31; transform: translateX(1.24px) scaleX(1.05); }
    9.6% { opacity: 0.26; transform: translateX(1.49px) scaleX(1.04); }
    11.2% { opacity: 0.22; transform: translateX(0.9px) scaleX(1.04); }
    12.8% { opacity: 0.19; transform: translateX(0px) scaleX(1.03); }
    14.4% { opacity: 0.16; transform: translateX(-0.64px) scaleX(1.03); }
    16.0% { opacity: 0.14; transform: translateX(-0.77px) scaleX(1.02); }
    17.6% { opacity: 0.11; transform: translateX(-0.46px) scaleX(1.02); }
    19.2% { opacity: 0.1; transform: translateX(0px) scaleX(1.02); }
    20.8% { opacity: 0.08; transform: translateX(0.33px) scaleX(1.01); }
    22.4% { opacity: 0.07; transform: translateX(0.4px) scaleX(1.01); }
    24.0% { opacity: 0.06; transform: translateX(0.24px) scaleX(1.01); }
  }
  .failure-static .failure-band { position: absolute; left: 0; right: 0; top: var(--band-t); height: var(--band-h); opacity: 0;
    backdrop-filter: hue-rotate(var(--band-hr)) saturate(2.6) brightness(1.9);
    background: linear-gradient(color-mix(in oklch, var(--ep-ink-1) 35%, transparent) 0 1px, transparent 1px), linear-gradient(90deg, transparent, var(--band-tint) 30%, transparent 55%, var(--band-tint) 80%, transparent),
     url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='12'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.4 .2' numOctaves='1'/%3E%3CfeColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 2 -.9'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E"); }
  .failure-static .failure-band:nth-child(odd) { --band-tint: color-mix(in oklch, var(--ep-danger) 34%, transparent); }
  .failure-static .failure-band:nth-child(even) { --band-tint: color-mix(in oklch, var(--ep-accent) 30%, transparent); }
  .failure-static .failure-band { animation: launch-failure-gz-a var(--failure-clock); }
  .failure-static .failure-band:nth-child(3n) { animation-name: launch-failure-gz-b; }
  @keyframes launch-failure-gz-a {
    0%, 25.6%, 100% { opacity: 0; transform: none; }
    0.4% { opacity: 1; transform: translateX(calc(var(--band-dx) * 0)); }
    1.6% { opacity: 0.85; transform: translateX(calc(var(--band-dx) * 0.6)); }
    3.2% { opacity: 0.72; transform: translateX(calc(var(--band-dx) * 0.72)); }
    4.8% { opacity: 0.61; transform: translateX(calc(var(--band-dx) * 0.43)); }
    6.4% { opacity: 0; transform: translateX(calc(var(--band-dx) * 0)); }
    8.0% { opacity: 0; transform: translateX(calc(var(--band-dx) * -0.31)); }
    9.6% { opacity: 0.37; transform: translateX(calc(var(--band-dx) * -0.37)); }
    11.2% { opacity: 0.32; transform: translateX(calc(var(--band-dx) * -0.22)); }
    12.8% { opacity: 0.27; transform: translateX(calc(var(--band-dx) * 0)); }
    14.4% { opacity: 0.23; transform: translateX(calc(var(--band-dx) * 0.16)); }
    16.0% { opacity: 0; transform: translateX(calc(var(--band-dx) * 0.19)); }
    17.6% { opacity: 0; transform: translateX(calc(var(--band-dx) * 0.12)); }
    19.2% { opacity: 0.14; transform: translateX(calc(var(--band-dx) * 0)); }
    20.8% { opacity: 0.12; transform: translateX(calc(var(--band-dx) * -0.08)); }
    22.4% { opacity: 0.1; transform: translateX(calc(var(--band-dx) * -0.1)); }
    24.0% { opacity: 0.09; transform: translateX(calc(var(--band-dx) * -0.06)); }
  }
  @keyframes launch-failure-gz-b {
    0%, 26.4%, 100% { opacity: 0; transform: none; }
    1.2% { opacity: 0; transform: translateX(calc(var(--band-dx) * -0.84)); }
    2.4% { opacity: 0; transform: translateX(calc(var(--band-dx) * -0.83)); }
    4.0% { opacity: 0.65; transform: translateX(calc(var(--band-dx) * -0.39)); }
    5.6% { opacity: 0.55; transform: translateX(calc(var(--band-dx) * 0.13)); }
    7.2% { opacity: 0.47; transform: translateX(calc(var(--band-dx) * 0.44)); }
    8.8% { opacity: 0.4; transform: translateX(calc(var(--band-dx) * 0.43)); }
    10.4% { opacity: 0; transform: translateX(calc(var(--band-dx) * 0.2)); }
    12.0% { opacity: 0; transform: translateX(calc(var(--band-dx) * -0.07)); }
    13.6% { opacity: 0.24; transform: translateX(calc(var(--band-dx) * -0.23)); }
    15.2% { opacity: 0.21; transform: translateX(calc(var(--band-dx) * -0.22)); }
    16.8% { opacity: 0.17; transform: translateX(calc(var(--band-dx) * -0.1)); }
    18.4% { opacity: 0.15; transform: translateX(calc(var(--band-dx) * 0.03)); }
    20.0% { opacity: 0; transform: translateX(calc(var(--band-dx) * 0.12)); }
    21.6% { opacity: 0; transform: translateX(calc(var(--band-dx) * 0.12)); }
    23.2% { opacity: 0.09; transform: translateX(calc(var(--band-dx) * 0.05)); }
    24.8% { opacity: 0.08; transform: translateX(calc(var(--band-dx) * -0.02)); }
  }
  @keyframes launch-failure-gl-base {
    0%, 25.6%, 100% { transform: none; opacity: 1; }
    0.4% { transform: translateX(0px) skewX(0deg); opacity: 0.7; }
    1.6% { transform: translateX(0.72px) skewX(-1.8deg); opacity: 0.75; }
    3.2% { transform: translateX(0.86px) skewX(-2.16deg); opacity: 0.78; }
    4.8% { transform: translateX(0.52px) skewX(-1.3deg); opacity: 0.82; }
    6.4% { transform: translateX(0px) skewX(0deg); opacity: 0.84; }
    8.0% { transform: translateX(-0.37px) skewX(0.93deg); opacity: 0.87; }
    9.6% { transform: translateX(-0.45px) skewX(1.12deg); opacity: 0.89; }
    11.2% { transform: translateX(-0.27px) skewX(0.67deg); opacity: 0.9; }
    12.8% { transform: translateX(0px) skewX(0deg); opacity: 0.92; }
    14.4% { transform: translateX(0.19px) skewX(-0.48deg); opacity: 0.93; }
    16.0% { transform: translateX(0.23px) skewX(-0.58deg); opacity: 0.94; }
    17.6% { transform: translateX(0.14px) skewX(-0.35deg); opacity: 0.95; }
    19.2% { transform: translateX(0px) skewX(0deg); opacity: 0.96; }
    20.8% { transform: translateX(-0.1px) skewX(0.25deg); opacity: 0.96; }
    22.4% { transform: translateX(-0.12px) skewX(0.3deg); opacity: 0.97; }
    24.0% { transform: translateX(-0.07px) skewX(0.18deg); opacity: 0.97; }
  }
  @keyframes launch-failure-gl-r {
    0%, 25.6%, 100% { opacity: 0; transform: none; clip-path: none; }
    0.4% { opacity: 0.7; transform: translateX(0px); clip-path: inset(12% 0 52% 0); }
    1.6% { opacity: 0.59; transform: translateX(-3px); clip-path: inset(12% 0 52% 0); }
    3.2% { opacity: 0.5; transform: translateX(-3.6px); clip-path: inset(60% 0 12% 0); }
    4.8% { opacity: 0.43; transform: translateX(-2.16px); clip-path: inset(60% 0 12% 0); }
    6.4% { opacity: 0.36; transform: translateX(0px); clip-path: inset(30% 0 40% 0); }
    8.0% { opacity: 0.31; transform: translateX(1.56px); clip-path: inset(30% 0 40% 0); }
    9.6% { opacity: 0.26; transform: translateX(1.87px); clip-path: inset(74% 0 6% 0); }
    11.2% { opacity: 0.22; transform: translateX(1.12px); clip-path: inset(74% 0 6% 0); }
    12.8% { opacity: 0.19; transform: translateX(0px); clip-path: inset(4% 0 74% 0); }
    14.4% { opacity: 0.16; transform: translateX(-0.81px); clip-path: inset(4% 0 74% 0); }
    16.0% { opacity: 0.14; transform: translateX(-0.97px); clip-path: inset(44% 0 30% 0); }
    17.6% { opacity: 0.11; transform: translateX(-0.58px); clip-path: inset(44% 0 30% 0); }
    19.2% { opacity: 0.1; transform: translateX(0px); clip-path: inset(20% 0 62% 0); }
    20.8% { opacity: 0.08; transform: translateX(0.42px); clip-path: inset(20% 0 62% 0); }
    22.4% { opacity: 0.07; transform: translateX(0.5px); clip-path: inset(66% 0 18% 0); }
    24.0% { opacity: 0.06; transform: translateX(0.3px); clip-path: inset(66% 0 18% 0); }
  }
  @keyframes launch-failure-gl-c {
    0%, 26.4%, 100% { opacity: 0; transform: none; clip-path: none; }
    1.2% { opacity: 0.65; transform: translateX(2.26px); clip-path: inset(4% 0 74% 0); }
    2.4% { opacity: 0.55; transform: translateX(3.34px); clip-path: inset(4% 0 74% 0); }
    4.0% { opacity: 0.47; transform: translateX(2.38px); clip-path: inset(44% 0 30% 0); }
    5.6% { opacity: 0.4; transform: translateX(0.45px); clip-path: inset(44% 0 30% 0); }
    7.2% { opacity: 0.34; transform: translateX(-1.17px); clip-path: inset(20% 0 62% 0); }
    8.8% { opacity: 0.29; transform: translateX(-1.73px); clip-path: inset(20% 0 62% 0); }
    10.4% { opacity: 0.24; transform: translateX(-1.23px); clip-path: inset(66% 0 18% 0); }
    12.0% { opacity: 0.21; transform: translateX(-0.23px); clip-path: inset(66% 0 18% 0); }
    13.6% { opacity: 0.17; transform: translateX(0.61px); clip-path: inset(12% 0 52% 0); }
    15.2% { opacity: 0.15; transform: translateX(0.9px); clip-path: inset(12% 0 52% 0); }
    16.8% { opacity: 0.13; transform: translateX(0.64px); clip-path: inset(60% 0 12% 0); }
    18.4% { opacity: 0.11; transform: translateX(0.12px); clip-path: inset(60% 0 12% 0); }
    20.0% { opacity: 0.09; transform: translateX(-0.31px); clip-path: inset(30% 0 40% 0); }
    21.6% { opacity: 0.08; transform: translateX(-0.46px); clip-path: inset(30% 0 40% 0); }
    23.2% { opacity: 0.07; transform: translateX(-0.33px); clip-path: inset(74% 0 6% 0); }
    24.8% { opacity: 0.06; transform: translateX(-0.06px); clip-path: inset(74% 0 6% 0); }
  }
  @keyframes launch-failure-gl-s {
    0%, 26.0%, 100% { opacity: 0; transform: none; clip-path: none; }
    0.8% { opacity: 0.85; transform: translateX(7.46px); clip-path: inset(30% 0 40% 0); }
    2.0% { opacity: 0.85; transform: translateX(6.21px); clip-path: inset(30% 0 40% 0); }
    3.6% { opacity: 0.8; transform: translateX(2.09px); clip-path: inset(74% 0 6% 0); }
    5.2% { opacity: 0.68; transform: translateX(-1.97px); clip-path: inset(74% 0 6% 0); }
    6.8% { opacity: 0; transform: translateX(-3.87px); clip-path: inset(4% 0 74% 0); }
    8.4% { opacity: 0; transform: translateX(-3.22px); clip-path: inset(4% 0 74% 0); }
    10.0% { opacity: 0; transform: translateX(-1.08px); clip-path: inset(44% 0 30% 0); }
    11.6% { opacity: 0; transform: translateX(1.02px); clip-path: inset(44% 0 30% 0); }
    13.2% { opacity: 0.3; transform: translateX(2px); clip-path: inset(20% 0 62% 0); }
    14.8% { opacity: 0.25; transform: translateX(1.67px); clip-path: inset(20% 0 62% 0); }
    16.4% { opacity: 0.21; transform: translateX(0.56px); clip-path: inset(66% 0 18% 0); }
    18.0% { opacity: 0.18; transform: translateX(-0.53px); clip-path: inset(66% 0 18% 0); }
    19.6% { opacity: 0; transform: translateX(-1.04px); clip-path: inset(12% 0 52% 0); }
    21.2% { opacity: 0; transform: translateX(-0.87px); clip-path: inset(12% 0 52% 0); }
    22.8% { opacity: 0; transform: translateX(-0.29px); clip-path: inset(60% 0 12% 0); }
    24.4% { opacity: 0; transform: translateX(0.27px); clip-path: inset(60% 0 12% 0); }
  }
  @media (prefers-reduced-motion: reduce) {
    .failure-mark-stack,
    .failure-mark-stack > :global(.ep-mark),
    .failure-static::before,
    .failure-band { animation: none !important; }
  }

  :global(html[data-epigraph-reduced-motion="true"]) .failure-mark-stack,
  :global(html[data-epigraph-reduced-motion="true"]) .failure-mark-stack > :global(.ep-mark),
  :global(html[data-epigraph-reduced-motion="true"]) .failure-static::before,
  :global(html[data-epigraph-reduced-motion="true"]) .failure-band { animation: none !important; }
</style>
