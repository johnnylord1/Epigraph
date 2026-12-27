<script lang="ts">
  import { prefersReducedMotion } from "../../lib/motion/firstRunMotion";
  import { SPARK_PATH, sparkAt, starField, twinkleAt } from "./starField";

  interface Props {
    count?: number;
    seed?: number;
  }

  let { count = 70, seed = 21 }: Props = $props();

  const field = $derived(starField(count, seed));

  /* One canvas for the whole sky. A star per element meant a layer per star, all redrawn at the
     monitor's rate: at 300 Hz that alone kept the page and the GPU busy and every click waited
     behind it. A twinkle takes seconds, so 30 drawings a second look the same. */
  const FRAME_MS = 1000 / 30;

  /* Redrawing the sky is nearly all the work an untouched window does, so after this long without
     the mouse or the keyboard the stars hold; the first sign of use sets them going again. */
  const REST_AFTER_MS = 45_000;
  const USE_EVENTS = ["pointermove", "pointerdown", "wheel", "keydown", "focus"] as const;

  function sky(canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d");
    if (!context) return;
    const root = document.documentElement;
    const { dots, sparkles } = field;
    const spark = new Path2D(SPARK_PATH);
    let width = 0;
    let height = 0;
    let ratio = 1;
    let elapsed = 0;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    let lastUse = performance.now();
    let away = false;

    const still = () => prefersReducedMotion();
    const hidden = () => root.dataset.epigraphOutOfSight === "true" || document.hidden;
    const resting = () => performance.now() - lastUse >= REST_AFTER_MS;

    function draw() {
      if (!context || width === 0 || height === 0) return;
      const moving = !still();
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      for (const dot of dots) {
        const { opacity, scale } = moving ? twinkleAt(elapsed, dot) : { opacity: 1, scale: 1 };
        context.globalAlpha = dot.opacity * opacity;
        context.beginPath();
        context.arc(dot.x * width + dot.size / 2, dot.y * height + dot.size / 2, (dot.size / 2) * scale, 0, Math.PI * 2);
        context.fill();
      }
      for (const item of sparkles) {
        const { opacity, scale, turn } = moving ? sparkAt(elapsed, item) : { opacity: 1, scale: 1, turn: 0 };
        // The path is drawn on a 20 px square; a sparkle at full size is 10 px.
        const size = (item.scale * scale) / 2;
        context.save();
        context.globalAlpha = opacity;
        context.translate(item.x * width, item.y * height);
        context.rotate(turn);
        context.scale(size, size);
        context.translate(-10, -10);
        context.fill(spark);
        context.restore();
      }
    }

    function stop() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      timer = undefined;
      frame = 0;
      last = 0;
    }

    function tick(now: number) {
      frame = 0;
      if (resting()) return sync();
      // A long pause (a busy page, a sleeping computer) must not make the stars jump.
      if (last) elapsed += Math.min(now - last, 100) / 1000;
      last = now;
      draw();
      timer = setTimeout(() => { frame = requestAnimationFrame(tick); }, FRAME_MS - 4);
    }

    /* Minimized or in the tray (the app sets this from the window, since WebView2 keeps the page
       visible): nobody sees the stars, so they hold and pick up where they stopped. */
    function sync() {
      const wasAway = away;
      away = hidden();
      if (wasAway && !away) lastUse = performance.now();
      const moving = !still() && !away && !resting();
      if (moving && (timer !== undefined || frame)) return;
      stop();
      canvas.dataset.moving = String(moving);
      if (moving) frame = requestAnimationFrame(tick);
      else draw();
    }

    function use() {
      const rested = resting();
      lastUse = performance.now();
      if (rested) sync();
    }

    function paint() {
      if (context) context.fillStyle = getComputedStyle(canvas).color;
    }

    const resize = new ResizeObserver(() => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      paint();
      draw();
    });
    resize.observe(canvas);

    // Right after a theme change the computed color is still the old one; this fires on the new one.
    const recolor = () => { paint(); draw(); };
    canvas.addEventListener("transitionend", recolor);
    // Only what the sky depends on: the root's other flags change with every click and pause.
    const attributes = new MutationObserver((changes) => {
      if (changes.some(({ attributeName }) => attributeName === "data-theme" ||
        attributeName === "data-custom-theme" || attributeName === "style")) recolor();
      sync();
    });
    attributes.observe(root, {
      attributeFilter: [
        "data-theme", "data-custom-theme", "style", "data-epigraph-out-of-sight", "data-epigraph-reduced-motion",
      ],
    });
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    media?.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    for (const type of USE_EVENTS) window.addEventListener(type, use, { capture: true, passive: true });
    paint();
    sync();

    return () => {
      stop();
      resize.disconnect();
      attributes.disconnect();
      canvas.removeEventListener("transitionend", recolor);
      media?.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      for (const type of USE_EVENTS) window.removeEventListener(type, use, { capture: true });
    };
  }
</script>

<div class="ep-sky" aria-hidden="true">
  <div class="ep-sky__wash"></div>
  <canvas class="ep-sky__stars" data-stars={count} {@attach sky}></canvas>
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
    display: block;
    width: 100%;
    height: 100%;
    opacity: var(--ep-sky-opacity);
    color: var(--ep-star);
    /* Only here to report a theme change: the canvas repaints when it ends. */
    transition: color 1ms;
  }
</style>
