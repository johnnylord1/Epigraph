<script lang="ts">
  import { Globe } from "phosphor-svelte";
  import { FLAG_ART, languageFlag, languageFlagName } from "../../lib/i18n/languageFlags";
  import { _, appliedAppLanguage } from "../../lib/i18n/runtime";

  interface Props {
    /** The source's language tag: "ja", "pt-BR", "es-419", or "all" for a many-language source. */
    lang: string | null | undefined;
  }

  let { lang }: Props = $props();

  const flag = $derived(languageFlag(lang));
  // $_ changes with the app language, so the name follows it too.
  const name = $derived.by(() => {
    void $_;
    return languageFlagName(lang, appliedAppLanguage() ?? "en");
  });
</script>

<!-- browse-search.html and sources.html: a 12px round flag beside a source's name; many languages show a globe. -->
{#if flag === "multi"}
  <span class="ep-flag ep-flag--multi" role="img" aria-label={name} title={name}><Globe size={12} aria-hidden="true" /></span>
{:else if flag}
  <span class="ep-flag" role="img" aria-label={name} title={name}>
    <!-- FLAG_ART is the app's own artwork, keyed only by languageFlag(); no source text reaches this markup. -->
    {@html `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${FLAG_ART[flag]}</svg>`}
  </span>
{/if}

<style>
  .ep-flag {
    display: inline-block;
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    overflow: hidden;
  }

  .ep-flag :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .ep-flag--multi {
    border-radius: 0;
    overflow: visible;
    color: var(--ep-ink-3);
    line-height: 0;
  }
</style>
