<script lang="ts">
  import ReaderHud, { type ReaderHudZoom } from "./ReaderHud.svelte";

  type Props = {
    domain: "comics" | "books";
    uiVisible?: boolean;
    isBookmarked?: boolean;
    ondetach?: () => void;
    zoom?: ReaderHudZoom;
  };

  let { domain, uiVisible = true, isBookmarked = false, ondetach, zoom }: Props = $props();
  let inspectorTab = $state("reader");
</script>

<ReaderHud
  bind:inspectorTab
  inspectorTabs={[
    { id: "reader", label: "Reader" },
    { id: "view", label: "View" },
  ]}
  title={`${domain} title`}
  chapterTitle={`${domain} chapter`}
  progressLabel={`${domain} progress`}
  sliderValue={5}
  sliderMax={10}
  sliderPct={50}
  {isBookmarked}
  {uiVisible}
  {ondetach}
  {zoom}
>
  <div data-testid="hud-content">{domain} content</div>
  {#snippet settingsPopover()}
    <div data-testid="hud-settings-popover">settings content</div>
  {/snippet}
</ReaderHud>
