<script lang="ts">
  import { GridFour, List, SquaresFour } from "phosphor-svelte";
  import type { LibraryDisplaySettings } from "../../lib/library/contracts";
  import type { LibraryPreferredGridColumns, LibraryViewMode } from "../../lib/libraryDisplay";
  import { _ } from "../../lib/i18n/runtime";
  import SegmentTrack from "../ui/SegmentTrack.svelte";
  import StopSlider from "../ui/StopSlider.svelte";
  import Switch from "../ui/Switch.svelte";

  type Props = {
    settings: LibraryDisplaySettings;
    panel?: "density" | "layout" | "all";
    onViewModeChange?: (mode: LibraryViewMode) => void;
    onPreferredColumnsChange?: (value: LibraryPreferredGridColumns) => void;
    onShowProgressChange?: (value: boolean) => void;
    onShowOutlineChange?: (value: boolean) => void;
  };

  const COLUMN_STOPS: readonly LibraryPreferredGridColumns[] = ["auto", 4, 5, 6, 7, 8];

  let {
    settings,
    panel = "all",
    onViewModeChange = () => {},
    onPreferredColumnsChange = () => {},
    onShowProgressChange = () => {},
    onShowOutlineChange = () => {},
  }: Props = $props();

  const densityTitle = $derived(
    settings.viewMode === "list" ? $_("library.display.itemsPerScreen") : $_("library.display.itemsPerRow"),
  );

  const densityValueLabel = $derived(
    settings.preferredColumns === "auto" ? $_("library.display.auto") : String(settings.preferredColumns),
  );

  const layoutOptions = $derived([
    { id: "grid" as LibraryViewMode, label: $_("library.display.grid"), icon: GridFour },
    { id: "compact_grid" as LibraryViewMode, label: $_("library.display.compact"), icon: SquaresFour },
    { id: "list" as LibraryViewMode, label: $_("library.display.list"), icon: List },
  ]);
</script>

<div class="ep-vpop" role="menu" aria-label={$_("library.display.viewSettings")}>
  {#if panel !== "density"}
    <div class="ep-vpop__group">
      <div class="ep-vpop__label">
        <span>{$_("library.display.layout")}</span>
      </div>
      <SegmentTrack
        variant="underline"
        className="ep-vpop__layout"
        ariaLabel={$_("library.display.layoutMode")}
        options={layoutOptions}
        value={settings.viewMode}
        onchange={(next) => onViewModeChange(next as LibraryViewMode)}
      />
    </div>
  {/if}

  {#if panel !== "layout"}
    <div class="ep-vpop__group">
      <div class="ep-vpop__label">
        <span>{densityTitle}</span>
        <em class="ep-vpop__val">{densityValueLabel}</em>
      </div>
      <StopSlider
        className="ep-vpop__rng"
        stops={COLUMN_STOPS}
        value={settings.preferredColumns}
        label={densityTitle}
        onchange={(next) => onPreferredColumnsChange(next as LibraryPreferredGridColumns)}
      />
    </div>
  {/if}

  {#if panel === "all"}
    <div class="ep-vpop__sep" aria-hidden="true"></div>
  {/if}
  {#if panel !== "density"}
    <div class="ep-vpop__toggles">
      <div class="ep-vpop__row">
        <span class="ep-vpop__row-label">{$_("library.display.showProgress")}</span>
        <Switch
          checked={settings.showProgress}
          label={$_("library.display.showProgress")}
          onchange={(next) => onShowProgressChange(next)}
        />
      </div>
      <div class="ep-vpop__row">
        <span class="ep-vpop__row-label">{$_("library.display.showOutlines")}</span>
        <Switch
          checked={settings.showOutline}
          label={$_("library.display.showOutlines")}
          onchange={(next) => onShowOutlineChange(next)}
        />
      </div>
    </div>
  {/if}
</div>

<style>
  .ep-vpop {
    display: flex;
    flex-direction: column;
    gap: 18px;
    width: 100%;
    min-width: 0;
  }

  .ep-vpop__group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ep-vpop__label {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
    color: var(--ep-ink-3);
  }

  .ep-vpop__val {
    margin-left: auto;
    font-style: normal;
    font-weight: 500;
    color: var(--ep-ink-1);
    font-variant-numeric: tabular-nums;
  }

  /* Layout reads as words with an accent underline under the word (not the icon), as in the mockup. */
  .ep-vpop :global(.ep-seg.ep-vpop__layout) {
    gap: 22px;
  }

  .ep-vpop :global(.ep-seg.ep-vpop__layout .ep-seg__item) {
    height: 34px;
    gap: 7px;
  }

  .ep-vpop :global(.ep-seg.ep-vpop__layout .ep-seg__item:hover:not(.is-selected)) {
    color: var(--ep-ink-2);
  }

  .ep-vpop :global(.ep-seg.ep-vpop__layout .ep-seg__item svg) {
    opacity: 0.85;
  }

  .ep-vpop :global(.ep-seg.ep-vpop__layout .ep-seg__item::after) {
    bottom: 1px;
    left: calc(50% + 11px);
  }

  .ep-vpop :global(.ep-rng.ep-vpop__rng) {
    height: 26px;
  }

  .ep-vpop__sep {
    height: 1px;
    margin: -2px 0 -14px;
    background: var(--ep-line);
  }

  .ep-vpop__toggles {
    display: flex;
    flex-direction: column;
  }

  .ep-vpop__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 36px;
  }

  .ep-vpop__row-label {
    font-size: 13px;
    line-height: 18px;
    color: var(--ep-ink-1);
  }
</style>
