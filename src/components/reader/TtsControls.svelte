<script lang="ts">
  import { _, appliedAppLanguage } from "../../lib/i18n/runtime";
  import { displayNames } from "../../lib/i18n/intlCache";
  import { capitalizeLabel } from "../../lib/i18n/languageFlags";
  import { CaretDown, CaretLeft, CaretRight, Pause, Play, SkipBack, SkipForward, SpeakerHigh, Stop } from "phosphor-svelte";
  import type { createTtsController, TtsParagraphMark } from "../../lib/reader/tts";
  import { applyTtsPreferences, saveTtsPreferences } from "../../lib/reader/ttsPreferences";
  import Switch from "../ui/Switch.svelte";
  import ReaderPanelSlider from "./ReaderPanelSlider.svelte";

  type TtsController = ReturnType<typeof createTtsController>;

  type Props = {
    controller: TtsController;
    inline?: boolean;
    /** The Next chapter row's tooltip; the row is left out when the reader has nothing to continue into. */
    nextTip?: string;
    showNext?: boolean;
  };

  let { controller, inline = false, nextTip, showNext = true }: Props = $props();
  let stateVersion = $state(0);

  function setPlaybackRate(rate: number) {
    controller.setRate(rate);
    saveTtsPreferences({ rate });
  }

  function setSelectedVoice(voice: string) {
    controller.setVoice(voice);
    saveTtsPreferences({ voice });
  }

  function setPitch(pitch: number) {
    controller.setPitch(pitch);
    saveTtsPreferences({ pitch });
  }

  function setMark(mark: TtsParagraphMark) {
    controller.setMark(mark);
    saveTtsPreferences({ mark });
  }

  function setKeepInView(keepInView: boolean) {
    controller.setKeepInView(keepInView);
    saveTtsPreferences({ keepInView });
  }

  function setContinueToNext(continueToNext: boolean) {
    controller.setContinueToNext(continueToNext);
    saveTtsPreferences({ continueToNext });
  }

  $effect(() => {
    const unsubscribe = controller.subscribe(() => {
      stateVersion += 1;
    });
    return unsubscribe;
  });

  let preferencesRestored = false;
  $effect(() => {
    if (preferencesRestored) return;
    preferencesRestored = true;
    applyTtsPreferences(controller);
  });

  const state = $derived.by(() => {
    stateVersion;
    return { ...controller.state };
  });
  const isPlaying = $derived(state.isPlaying);
  const playbackRate = $derived(state.playbackRate);
  const pitch = $derived(state.pitch);
  const selectedVoice = $derived(state.selectedVoice);
  const voices = $derived(state.voices);
  const currentSegmentIndex = $derived(state.currentSegmentIndex);
  const supported = $derived(state.supported);
  const segmentCount = $derived(state.segmentCount);
  const disabled = $derived(!supported || !state.hasProvider || segmentCount === 0);

  const marks = $derived<{ id: TtsParagraphMark; label: string }[]>([
    { id: "dim", label: $_("reader_panel_dim") },
    { id: "highlight", label: $_("reader_panel_highlight") },
    { id: "underline", label: $_("reader_panel_underline") },
  ]);
  const pitchLabel = $derived(Math.abs(pitch - 1) < 0.001
    ? $_("reader_panel_normal")
    : `${pitch > 1 ? "+" : "−"}${Math.round(Math.abs(pitch - 1) * 100)}%`);

  // The voice row reads like the system's own list: the voice's short name, then its language and where it runs.
  const activeVoice = $derived(voices.find((voice) => voice.name === selectedVoice) ?? voices.find((voice) => voice.default) ?? null);
  const voiceName = $derived(activeVoice
    ? activeVoice.name.split(" - ")[0].replace(/\s+Online \(Natural\)$/, "")
    : $_("ui_systemVoice"));
  const systemName = typeof navigator === "undefined" ? "Windows"
    : /Mac/i.test(navigator.userAgent) ? "macOS"
    : /Linux/i.test(navigator.userAgent) ? "Linux"
    : "Windows";
  function languageName(tag: string) {
    try {
      const locale = appliedAppLanguage() ?? "en";
      return capitalizeLabel(displayNames(locale, "language").of(tag) ?? tag, locale);
    } catch {
      return tag;
    }
  }
  const voiceMeta = $derived(!supported
    ? $_("ui_unavailable")
    : !activeVoice
      ? $_("ui_voicesUnavailable")
      : activeVoice.localService
        ? $_("reader_panel_voiceFromSystem", { values: { language: languageName(activeVoice.lang), system: systemName } })
        : $_("reader_panel_voiceOnline", { values: { language: languageName(activeVoice.lang) } }));
</script>

{#if inline}
  <div class="tts-inline" aria-label={$_("ui_textToSpeechControls")}>
    <div class="tts-inline-buttons">
      <button
        class="tts-btn tts-btn--primary"
        type="button"
        onclick={() => isPlaying ? controller.pause() : controller.play()}
        disabled={disabled}
        aria-label={isPlaying ? $_("ui_pauseReadingAloud") : $_("ui_playReadingAloud")}
        title={isPlaying ? $_("ui_pause") : $_("ui_play")}
      >
        {#if isPlaying}<Pause size={14} weight="fill" />{:else}<Play size={14} weight="fill" />{/if}
      </button>
      <button class="tts-btn" type="button" onclick={controller.stop} disabled={disabled} aria-label={$_("ui_stopReading")} title={$_("ui_stop")}>
        <Stop size={14} weight="fill" />
      </button>
      <button class="tts-btn" type="button" onclick={controller.previous} disabled={disabled} aria-label={$_("ui_previousParagraph")} title={$_("ui_previous")}>
        <CaretLeft size={14} weight="bold" />
      </button>
      <button class="tts-btn" type="button" onclick={controller.next} disabled={disabled} aria-label={$_("ui_nextParagraph")} title={$_("ui_nextParagraph")}>
        <CaretRight size={14} weight="bold" />
      </button>
    </div>
    <div class="tts-inline-progress" aria-live="polite">
      <span>{segmentCount ? `${Math.min(currentSegmentIndex + 1, segmentCount)} / ${segmentCount}` : $_("ui_noText")}</span>
      <div class="tts-inline-track" aria-hidden="true">
        <span style="width: {segmentCount ? Math.min(100, ((currentSegmentIndex + 1) / segmentCount) * 100) : 0}%"></span>
      </div>
    </div>
  </div>
{:else}
  <div class="rp-panel tts-panel" role="group" aria-label={$_("ui_textToSpeechControls")}>
    <div class="rp-trans">
      <button
        class="ib pl"
        type="button"
        onclick={() => isPlaying ? controller.pause() : controller.play()}
        {disabled}
        aria-label={isPlaying ? $_("ui_pauseReadingAloud") : $_("ui_playReadingAloud")}
        title={isPlaying ? $_("ui_pause") : $_("ui_play")}
      >
        {#if isPlaying}<Pause weight="bold" />{:else}<Play weight="fill" />{/if}
      </button>
      <button class="ib" type="button" onclick={controller.stop} {disabled} aria-label={$_("ui_stopReading")} title={$_("ui_stop")}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" /></svg>
      </button>
      <button class="ib" type="button" onclick={controller.previous} {disabled} aria-label={$_("ui_previousParagraph")} title={$_("ui_previous")}>
        <SkipBack />
      </button>
      <button class="ib" type="button" onclick={controller.next} {disabled} aria-label={$_("ui_nextParagraph")} title={$_("ui_nextParagraph")}>
        <SkipForward />
      </button>
      <span class="rp-st" aria-live="polite">
        {#if !supported}
          {$_("ui_unavailable")}
        {:else if disabled}
          {$_("ui_noText")}
        {:else}
          {$_("reader_panel_paragraph")} <b>{Math.min(currentSegmentIndex + 1, segmentCount)}</b> / {segmentCount}
        {/if}
      </span>
    </div>

    <ReaderPanelSlider
      label={$_("reader_panel_speed")}
      valueLabel={`${playbackRate.toFixed(1)}×`}
      value={playbackRate}
      min={0.5}
      max={2.5}
      step={0.1}
      ariaLabel={$_("ui_playbackSpeed")}
      disabled={!supported}
      oninput={setPlaybackRate}
    />
    <ReaderPanelSlider
      label={$_("reader_panel_pitch")}
      valueLabel={pitchLabel}
      value={pitch}
      min={0.5}
      max={1.5}
      step={0.05}
      bipolar
      disabled={!supported}
      oninput={setPitch}
    />

    <div class="rp-rows">
      <div class="rp-row">
        <span class="rp-k">{$_("reader_panel_paragraph")}</span>
        <span class="rp-seg">
          {#each marks as option (option.id)}
            <button type="button" class:on={state.mark === option.id} aria-pressed={state.mark === option.id} onclick={() => setMark(option.id)}>{option.label}</button>
          {/each}
        </span>
      </div>
      <div class="rp-row" title={$_("reader_panel_keepInViewHint")}>
        <span class="rp-k">{$_("reader_panel_keepInView")}</span>
        <Switch checked={state.keepInView} label={$_("reader_panel_keepInView")} onchange={setKeepInView} />
      </div>
      {#if showNext}
        <div class="rp-row" title={nextTip ?? $_("reader_panel_nextChapterHint")}>
          <span class="rp-k">{$_("reader_panel_nextChapter")}</span>
          <Switch checked={state.continueToNext} label={$_("reader_panel_nextChapter")} onchange={setContinueToNext} />
        </div>
      {/if}
    </div>

    <div class={["rp-voice", (!supported || voices.length === 0) && "is-disabled"]}>
      <span class="v-ico" aria-hidden="true"><SpeakerHigh /></span>
      <div class="v-text">
        <div class="v-name">{voiceName}</div>
        <div class="v-meta">{voiceMeta}</div>
      </div>
      <span class="v-car" aria-hidden="true"><CaretDown /></span>
      <select
        value={selectedVoice}
        onchange={(event) => setSelectedVoice(event.currentTarget.value)}
        disabled={!supported || voices.length === 0}
        aria-label={$_("ui_speechVoice")}
      >
        <option value="">{$_("ui_systemVoice")}</option>
        {#each voices as voice (voice.name)}
          <option value={voice.name}>{voice.name}</option>
        {/each}
      </select>
    </div>
  </div>
{/if}

<style>
  .tts-inline {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    color: var(--ep-ink-2);
  }

  .tts-inline-buttons {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }

  .tts-inline .tts-btn {
    display: grid;
    place-items: center;
    width: var(--component-reader-icon-button-size);
    height: var(--component-reader-icon-button-size);
    border: 1px solid transparent;
    border-radius: var(--component-reader-control-radius);
    background: transparent;
    cursor: default;
  }

  .tts-inline .tts-btn:hover:not(:disabled) {
    background: var(--ep-hover);
  }

  .tts-inline .tts-btn--primary {
    color: var(--ep-accent);
  }

  .tts-inline-progress {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 44px;
    color: var(--ep-ink-2);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .tts-inline-track {
    overflow: hidden;
    height: var(--component-reader-range-track-height);
    background: var(--ep-track);
  }

  .tts-inline-track span {
    display: block;
    height: 100%;
    background: var(--ep-accent);
    transition: width var(--component-reader-transition-fast);
  }

  .tts-inline .tts-btn:disabled {
    opacity: 0.3;
    cursor: default;
  }

  .tts-inline .tts-btn:focus-visible {
    outline: 0;
    box-shadow: var(--reader-focus-ring);
  }
</style>
