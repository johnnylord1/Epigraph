<script lang="ts">
  import Cover from "../ui/Cover.svelte";
  import { groupLibraryTimeline } from "./libraryTimeline";

  export type LibraryRecentsTimelineItem = {
    id: string;
    at: number;
    title: string;
    detail: string;
    coverSrc: string | null;
    onOpen: () => void;
  };

  type Props = {
    items: LibraryRecentsTimelineItem[];
    now?: number;
  };

  let { items, now = Date.now() }: Props = $props();
  const timeline = $derived(groupLibraryTimeline(items, now));

  const railItems = $derived.by(() => {
    const labelByIndex = new Map<number, string>();
    const groupEndSet = new Set<number>();
    for (const group of timeline.groups) {
      labelByIndex.set(group.startIndex, group.label);
      groupEndSet.add(group.endIndex);
    }
    return timeline.items.map((item, index) => ({
      item,
      dayLabel: labelByIndex.get(index) ?? null,
      isGroupEnd: groupEndSet.has(index),
    }));
  });
</script>

{#if timeline.groups.length > 0}
  <section class="ep-tl-grid" aria-label="Recent reading">
    {#each timeline.groups as group (group.label)}
      <div class="ep-tl-group" role="group" aria-label={group.label}>
        {#each timeline.items.slice(group.startIndex, group.endIndex + 1) as item, offset (item.id)}
          {@const isFirst = offset === 0}
          {@const isLast = group.startIndex + offset === group.endIndex}
          <button
            type="button"
            class="ep-tl-tile"
            class:is-group-end={isLast}
            title={`${item.title} · ${item.detail}`}
            onclick={item.onOpen}
          >
            <div class="ep-tl-rail" class:is-blank={!isFirst}>
              {#if isFirst}<span>{group.label}</span>{/if}
              <i aria-hidden="true"></i>
            </div>
            <div class="ep-tl-cover-wrap">
              <Cover src={item.coverSrc} alt={item.title} size="hero" className="ep-tl-cover" />
            </div>
            <div class="ep-tl-cap">
              <div class="ep-tl-title ep-trunc">{item.title}</div>
              <div class="ep-tl-detail ep-trunc">{item.detail}</div>
            </div>
          </button>
        {/each}
      </div>
    {/each}
  </section>
{/if}

<style>
  .ep-tl-group {
    display: contents;
  }
  .ep-tl-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 28px 22px;
    padding: 14px var(--library-shell-padding-x, 40px) 48px;
    min-width: 0;
  }

  .ep-tl-tile {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    text-align: left;
    color: var(--ep-ink-1);
    cursor: default;
  }

  .ep-tl-rail {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 16px;
    margin-bottom: 10px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ep-ink-3);
    white-space: nowrap;
  }

  .ep-tl-rail i {
    flex: 1;
    height: 1px;
    background: var(--ep-line);
    margin-right: -22px;
  }

  .ep-tl-tile.is-group-end .ep-tl-rail i {
    margin-right: 0;
  }

  .ep-tl-rail.is-blank {
    gap: 0;
  }

  .ep-tl-cover-wrap {
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: var(--ep-radius-cover);
    overflow: hidden;
  }

  .ep-tl-cover-wrap :global(.ep-tl-cover) {
    width: 100%;
    height: 100%;
  }

  .ep-tl-cap {
    margin-top: 9px;
    min-width: 0;
  }

  .ep-tl-title {
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    color: var(--ep-ink-1);
  }

  .ep-tl-tile:hover .ep-tl-title {
    color: var(--ep-accent);
  }

  .ep-tl-detail {
    margin-top: 2px;
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-accent);
  }

  .ep-tl-tile:focus-visible {
    outline: 2px solid var(--ep-accent);
    outline-offset: 4px;
    border-radius: var(--ep-radius-md);
  }
</style>
