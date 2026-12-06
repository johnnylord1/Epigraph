<script lang="ts">
  import markSmall from "../../assets/epigraph-mark-small.webp";
  import markCut from "../../assets/epigraph-mark-cut.webp";

  interface Props {
    size?: number;
    alt?: string;
    className?: string;
  }

  let { size = 18, alt = "", className = "" }: Props = $props();
  const src = $derived(size <= 32 ? markSmall : markCut);
  const width = $derived(Math.round((size * 368) / 584));
</script>

<img
  class={`ep-mark ${className}`.trim()}
  {src}
  {alt}
  width={width}
  height={size}
  style:height={`${size}px`}
  style:width="auto"
  draggable="false"
  aria-hidden={alt === "" ? "true" : undefined}
/>

<style>
  .ep-mark {
    display: block;
    flex: none;
    object-fit: contain;
    pointer-events: none;
  }
</style>
