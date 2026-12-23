<script lang="ts">
  import ReaderHud, { type ReaderHudZoom } from "./ReaderHud.svelte";
  import type { ReaderCommentsTarget } from "../../lib/reader/comments";

  type Props = {
    domain: "comics" | "books";
    uiVisible?: boolean;
    isBookmarked?: boolean;
    ondetach?: () => void;
    onopenpage?: (url: string, where: "webview" | "browser") => void;
    zoom?: ReaderHudZoom;
    comments?: ReaderCommentsTarget;
    prevChapterLabel?: string;
    nextChapterLabel?: string;
  };

  let { domain, uiVisible = true, isBookmarked = false, ondetach, onopenpage, zoom, comments, prevChapterLabel, nextChapterLabel }: Props = $props();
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
  {onopenpage}
  {zoom}
  {comments}
  {prevChapterLabel}
  {nextChapterLabel}
>
  <div data-testid="hud-content">{domain} content</div>
  {#snippet settingsPopover()}
    <div data-testid="hud-settings-popover">settings content</div>
  {/snippet}
</ReaderHud>
