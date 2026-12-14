<script lang="ts">
  import { Play, Pause } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import ReaderPanelSlider from "./ReaderPanelSlider.svelte";

  let { active = $bindable(false), speed, setSpeed, book = false }: {
    active: boolean;
    speed: number;
    setSpeed: (n: number) => void;
    book?: boolean;
  } = $props();
</script>

<div class="rp-panel">
  <div class="rp-rows">
    <div class="rp-row" title={book ? $_("reader_panel_autoScrollBookHint") : $_("reader_panel_autoScrollHint")}>
      <span class="rp-k">{$_("reader_panel_autoScroll")}</span>
      <div class="rp-go">
        <span class="kb">{$_("reader_panel_space")}</span>
        <button type="button" class="ib pl" aria-label={$_("reader_panel_startStop")} aria-pressed={active} onclick={() => active = !active}>
          {#if active}<Pause size={16} weight="fill" />{:else}<Play size={16} weight="fill" />{/if}
        </button>
      </div>
    </div>
  </div>
  <!-- its own group, 22px under the row, like every slider in the panel -->
  <ReaderPanelSlider label={$_("reader_panel_speed")} value={speed} min={0} max={4} step={1}
    valueLabel={$_("reader_panel_speed" + speed)} oninput={setSpeed} />
</div>
