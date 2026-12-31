<script lang="ts">
  import { BookOpen } from "phosphor-svelte";
  import { SERVER_READY_EVENT } from "../../lib/serverLifecycle";

  interface Props {
    src?: string | null;
    alt?: string;
    size?: "sm" | "md" | "hero";
    className?: string;
    /** Share read, 0 to 1. Draws the shelves' line along the bottom while the work is in progress. */
    read?: number | null;
  }

  let { src = "", alt = "", size = "md", className = "", read = null }: Props = $props();
  let failed = $state(false);
  let askedAgain = "";

  $effect(() => {
    void src;
    failed = false;
    askedAgain = "";
  });

  // The server refuses a good cover while something else asks for the same one, or may still be
  // starting up when the page opens, so a missing cover tries again shortly after and once more when
  // the server comes online.
  $effect(() => {
    const asked = src;
    if (!failed || !asked) return;
    let active = true;
    let again: HTMLImageElement | null = null;
    const retry = () => {
      if (!active) return;
      again = new Image();
      again.onload = () => { if (active) failed = false; };
      again.src = asked;
    };
    const timer = askedAgain === asked ? null : setTimeout(() => {
      askedAgain = asked;
      retry();
    }, 1000);
    const onServerReady = () => retry();
    window.addEventListener(SERVER_READY_EVENT, onServerReady);
    return () => {
      active = false;
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener(SERVER_READY_EVENT, onServerReady);
      if (again) again.onload = null;
    };
  });
</script>

<span
  class={`ep-cover ep-cover--${size} ${className}`.trim()}
  class:is-blank={!src || failed}
>
  {#if src && !failed}
    <!-- A new image element per cover: one that only changes address keeps drawing the last work. -->
    {#key src}
      <img
        {src}
        {alt}
        loading="lazy"
        decoding="async"
        draggable="false"
        onerror={() => { failed = true; }}
      />
    {/key}
  {:else}
    <span class="ep-cover__fallback" aria-hidden="true">
      <BookOpen size={size === "hero" ? 28 : size === "sm" ? 13 : 18} weight="thin" />
    </span>
  {/if}
  {#if read !== null && read > 0 && read < 0.995}
    <span class="ep-cover__read" style:--read={`${read * 100}%`} aria-hidden="true"></span>
  {/if}
</span>

<style>
  .ep-cover {
    display: block;
    position: relative;
    border-radius: var(--ep-radius-cover);
    overflow: hidden;
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
    aspect-ratio: 2 / 3;
    flex: none;
  }

  .ep-cover--sm {
    border-radius: 4px;
  }

  .ep-cover img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: brightness(0.9) contrast(1.04);
  }

  .ep-cover::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px var(--ep-cover-ring);
    pointer-events: none;
  }

  .ep-cover__read {
    position: absolute;
    inset: auto 0 0;
    height: 3px;
    background: var(--component-library-card-progress-track-bg);
  }

  .ep-cover__read::before {
    content: "";
    display: block;
    width: max(5px, var(--read));
    height: 100%;
    background: var(--component-library-card-progress-fill-bg);
  }

  .ep-cover__fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--ep-ink-3);
  }
</style>
