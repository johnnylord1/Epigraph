<script lang="ts">
  import { currentAppLocale } from "../../lib/i18n/format";
  import { genreDisplayLabel } from "../../lib/recommendations/genreLabels";

  interface Props {
    genres?: readonly string[];
    synopsis?: string;
  }

  let { genres = [], synopsis = "" }: Props = $props();

  const kinds = $derived([...new Set(genres.map((genre) => genreDisplayLabel(genre, currentAppLocale())))].slice(0, 4).join(", "));
</script>

{#if kinds || synopsis}
  <div class="ep-about">
    {#if kinds}<p class="ep-about__kinds">{kinds}</p>{/if}
    {#if synopsis}<p class="ep-about__text">{synopsis}</p>{/if}
  </div>
{/if}

<style>
  p {
    margin: 0;
  }

  .ep-about {
    min-width: 0;
    max-width: 64ch;
    font-size: 13.5px;
    line-height: 20px;
  }

  .ep-about__kinds {
    overflow: hidden;
    margin-top: 4px;
    font-size: 13px;
    color: var(--ep-ink-3);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ep-about__text {
    display: -webkit-box;
    overflow: hidden;
    margin-top: 12px;
    color: var(--ep-ink-2);
    text-wrap: pretty;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--ep-about-lines, 3);
    line-clamp: var(--ep-about-lines, 3);
  }
</style>
