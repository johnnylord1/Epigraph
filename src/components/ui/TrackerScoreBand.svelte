<script lang="ts" module>
  export interface TrackerBadgeItem {
    id: string;
    label: string;
  }
</script>

<script lang="ts">
  interface Props {
    score?: string | number | null;
    primary: TrackerBadgeItem;
    secondary?: TrackerBadgeItem[];
  }

  let { score = null, primary, secondary = [] }: Props = $props();

  const extras = $derived(secondary.slice(0, 2));
  const formattedScore = $derived.by(() => {
    if (score === null || score === undefined || score === "") return "";
    return typeof score === "number" ? score.toFixed(score >= 10 ? 0 : 1) : String(score);
  });

  function badgeToken(id: string): string {
    const key = id.toLowerCase();
    if (key.includes("anilist") || key === "al") return "var(--ep-tracker-al)";
    if (key.includes("mal") || key.includes("myanimelist")) return "var(--ep-tracker-mal)";
    if (key.includes("mangaupdates") || key === "mu") return "var(--ep-tracker-mu)";
    if (key.includes("mangadex") || key === "md") return "var(--ep-tracker-md)";
    if (key.includes("kitsu")) return "var(--ep-tracker-kitsu)";
    if (key.includes("openlibrary") || key === "ol") return "var(--ep-tracker-ol)";
    if (key.includes("goodreads") || key === "gr") return "var(--ep-tracker-gr)";
    return "var(--ep-accent-deep)";
  }
</script>

<div class="ep-band">
  <span class="ep-band__stk" style="--n: {extras.length};">
    <i class="ep-band__badge" style="background: {badgeToken(primary.id)};" title={primary.id}>
      {primary.label}
    </i>
    {#each extras as item, index (item.id)}
      <i
        class="ep-band__badge ep-band__badge--{index === 0 ? 'b1' : 'b2'}"
        style="background: {badgeToken(item.id)};"
        title={item.id}
      ></i>
    {/each}
  </span>
  {#if formattedScore}
    <span class="ep-band__score">
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path
          fill="currentColor"
          d="M6 1.1l1.48 3.01 3.32.48-2.4 2.34.57 3.31L6 8.68 3.03 10.24l.57-3.31-2.4-2.34 3.32-.48L6 1.1z"
        />
      </svg>
      <span>{formattedScore}</span>
    </span>
  {/if}
</div>

<style>
  .ep-band {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 22px 7px 7px;
    background: var(--ep-band-scrim);
    color: var(--ep-band-ink);
    font: 600 12px/16px var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }

  .ep-band__stk {
    position: relative;
    isolation: isolate;
    flex: none;
    width: 16px;
    height: 16px;
    margin-right: calc(var(--n, 0) * 2px);
  }

  .ep-band__badge {
    position: absolute;
    left: 0;
    top: 0;
    width: 16px;
    height: 16px;
    border-radius: 4px;
    display: grid;
    place-items: center;
    font: 700 7.5px/1 var(--ep-font-ui);
    font-style: normal;
    letter-spacing: -0.02em;
    color: var(--ep-band-ink);
    z-index: 3;
    box-shadow: 0 0 0 1px var(--ep-band-ring);
  }

  .ep-band__badge--b1,
  .ep-band__badge--b2 {
    width: 11px;
    height: 11px;
    border-radius: 3px;
    left: 9px;
  }

  .ep-band__badge--b1 {
    z-index: 2;
    top: -5px;
    opacity: 0.6;
  }

  .ep-band__badge--b2 {
    z-index: 1;
    top: 10px;
    opacity: 0.45;
  }

  .ep-band__score {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-left: -1px;
  }

  .ep-band__score svg {
    width: 10px;
    height: 10px;
    color: var(--ep-warn);
  }
</style>
