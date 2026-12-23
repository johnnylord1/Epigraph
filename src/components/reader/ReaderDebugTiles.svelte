<script lang="ts">
  /** Settings · Developer "Reader debug": outlines each comic page on screen, with its size and scale. */
  type Tile = { x: number; y: number; width: number; height: number; label: string; labelTop: number };

  /** Height of the reader's top bar, which a page reaches under. */
  const BAR = 56;

  let { container }: { container: HTMLElement | null } = $props();

  let layer: HTMLDivElement | null = $state(null);
  let tiles: Tile[] = $state.raw([]);

  function measure(root: HTMLElement, origin: DOMRect): Tile[] {
    const view = root.getBoundingClientRect();
    const next: Tile[] = [];
    for (const image of root.querySelectorAll<HTMLImageElement>("img[data-page], img[data-local-page]")) {
      const box = image.getBoundingClientRect();
      if (!image.naturalWidth || !box.width || box.bottom <= view.top || box.top >= view.bottom) continue;
      const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight);
      next.push({
        x: box.left - origin.left,
        y: box.top - origin.top,
        width: box.width,
        height: box.height,
        label: `${image.dataset.page ?? image.dataset.localPage} · ${image.naturalWidth} × ${image.naturalHeight} · ${Math.round(scale * 100)}%`,
        // The label stays in sight, below the bar, while the page's own top is under it or scrolled away.
        labelTop: Math.max(0, view.top + BAR - box.top),
      });
    }
    return next;
  }

  // Pages scroll, zoom, turn and load on their own, so the outlines follow them frame by frame. The
  // component only exists while the setting is on.
  $effect(() => {
    const root = container;
    const own = layer;
    if (!root || !own) return;
    let previous = "";
    let frame = requestAnimationFrame(function follow() {
      const next = measure(root, own.getBoundingClientRect());
      const signature = JSON.stringify(next);
      if (signature !== previous) {
        previous = signature;
        tiles = next;
      }
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  });
</script>

<div class="reader-debug" aria-hidden="true" bind:this={layer}>
  {#each tiles as tile, index (index)}
    <div class="tile" style={`left:${tile.x}px;top:${tile.y}px;width:${tile.width}px;height:${tile.height}px`}>
      <span style={`top:${tile.labelTop}px`}>{tile.label}</span>
    </div>
  {/each}
</div>

<style>
  .reader-debug {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .tile {
    position: absolute;
    outline: 1px solid var(--ep-accent);
    outline-offset: -1px;
  }

  .tile span {
    position: absolute;
    left: 0;
    padding: 2px 6px;
    background: var(--ep-accent);
    color: var(--ep-on-accent);
    font: 500 11px/16px var(--ep-font-mono);
    white-space: nowrap;
  }
</style>
