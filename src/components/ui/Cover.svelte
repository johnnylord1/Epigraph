<script lang="ts">
  import { BookOpen } from "phosphor-svelte";

  interface Props {
    src?: string | null;
    alt?: string;
    size?: "sm" | "md" | "hero";
    className?: string;
  }

  let { src = "", alt = "", size = "md", className = "" }: Props = $props();
  let failed = $state(false);
  let askedAgain = "";

  $effect(() => {
    void src;
    failed = false;
    askedAgain = "";
  });

  // The server refuses a good cover while something else asks for the same one, so a missing cover is asked
  // for once more behind its icon.
  $effect(() => {
    const asked = src;
    if (!failed || !asked || askedAgain === asked) return;
    let again: HTMLImageElement | null = null;
    const timer = setTimeout(() => {
      askedAgain = asked;
      again = new Image();
      again.onload = () => { failed = false; };
      again.src = asked;
    }, 1000);
    return () => {
      clearTimeout(timer);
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

  .ep-cover__fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--ep-ink-3);
  }
</style>
