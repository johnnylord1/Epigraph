<script lang="ts">
  /** Step heading that rises word by word; screen readers get the plain sentence. */
  let { text, level = 1, effect = "rise" }: { text: string; level?: 1 | 2; effect?: "rise" | "focus" | "glide" | "drop" } = $props();
  const words = $derived(text.split(/\s+/).filter(Boolean));
</script>

<svelte:element this={`h${level}`} class={`fr-title fr-title--${effect}`} tabindex="-1" data-enter aria-label={text}>
  {#each words as word, index (index)}<span class="fr-word" aria-hidden="true"><span style={`--d:${index}`}>{#each word.split(/(-)/) as part, at (at)}{#if part === "-"}<span class="fr-hyphen">-</span>{:else}{part}{/if}{/each}</span></span>{#if index < words.length - 1}{" "}{/if}{/each}
</svelte:element>

<style>
  .fr-title { outline: none; }
  .fr-word { display: inline-block; overflow: hidden; vertical-align: top; padding-bottom: .08em; margin-bottom: -.08em; }
  /* The heading's tight tracking leaves the hyphen floating between its words. */
  .fr-hyphen { margin-inline: -0.05em; }
  .fr-word > span { display: inline-block; animation: fr-word-rise 0.9s calc(0.15s + var(--d, 0) * 55ms) cubic-bezier(0.2, 0.8, 0.2, 1) both; }
  .fr-title--focus .fr-word > span { animation: fr-word-focus 1.05s calc(0.18s + var(--d, 0) * 75ms) cubic-bezier(0.16, 1, 0.3, 1) both; }
  .fr-title--glide .fr-word > span { animation: fr-word-glide 0.88s calc(0.12s + var(--d, 0) * 50ms) cubic-bezier(0.2, 0.8, 0.2, 1) both; }
  .fr-title--drop .fr-word > span { animation: fr-word-drop 0.95s calc(0.15s + var(--d, 0) * 60ms) cubic-bezier(0.2, 0.8, 0.2, 1) both; }

  @keyframes fr-word-rise { from { transform: translateY(108%) rotate(4deg); } }
  @keyframes fr-word-focus { from { opacity: 0; transform: translateY(42%) scale(0.94); filter: blur(10px); letter-spacing: 0.06em; } }
  @keyframes fr-word-glide { from { opacity: 0; transform: translateX(26px); filter: blur(6px); } }
  @keyframes fr-word-drop { from { opacity: 0; transform: translateY(-70%); filter: blur(6px); } }

  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) .fr-word > span { animation: none; }
  }
  :global(html[data-epigraph-reduced-motion="true"]) .fr-word > span { animation: none; }
</style>
