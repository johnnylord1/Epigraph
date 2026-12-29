<script lang="ts">
  import { onMount } from "svelte";
  import { CaretRight } from "phosphor-svelte";
  import { _, appliedAppLanguage } from "../../lib/i18n/runtime";
  import { fitVerticalMenu } from "../../lib/ui/fitVerticalMenu";
  import { popIn } from "../../lib/motion/motion";
  import { resolveBookReaderSettings } from "../../lib/reader/bookReaderSettings";
  import type { ComicClickInvert, ComicClickLayout } from "../../lib/reader/clickZones";
  import { resolveComicReaderSettings } from "../../lib/reader/comicReaderSettings";
  import { DEFAULT_NOVEL_CUSTOMIZATION, type NovelLook } from "../../lib/reader/novelCustomization";
  import { resolveBookReaderLook, resolveNovelReaderSettings } from "../../lib/reader/novelReaderSettings";
  import { readerChromeSettings } from "../../lib/reader/readerChrome";
  import { NOVEL_SPLIT_WORDS } from "../../lib/reader/novelTextCleanup";
  import { PROSE_READER_FONTS } from "../../lib/reader/proseFonts";
  import {
    DEFAULT_PROSE_READER_BACKGROUND_COLOR,
    DEFAULT_PROSE_READER_TEXT_COLOR,
    PROSE_READER_PALETTES,
    resolveProseReaderPalette,
  } from "../../lib/reader/prosePalette";
  import { panelLook, panelPatch } from "../../lib/reader/prosePanel";
  import { PROSE_THEME_LABEL_KEYS, readerValueLabel } from "../../lib/reader/readerLabels";
  import { READER_BRIGHTNESS_SETTING_KEY, type ReaderKind } from "../../lib/reader/readerSettingsScope";
  import { readTtsPreferences, saveTtsPreferences, type TtsPreferences } from "../../lib/reader/ttsPreferences";
  import { store, updateSettings, type ProseReaderTheme, type Settings } from "../../store/state.svelte";
  import StopSlider from "../ui/StopSlider.svelte";

  type ReaderPage = "controls" | "presets" | "replace" | "code";
  type Option = readonly [value: string | number, label: string];
  let { reader, openPage, tts = $bindable() }: {
    reader: "comics" | "novels" | "books";
    openPage: (page: ReaderPage) => void;
    /** Read aloud lives outside the settings store; the live preview next to the groups reads the same copy. */
    tts: TtsPreferences;
  } = $props();

  // the reader panels' order, default Nocturne in the middle
  const THEMES: readonly ProseReaderTheme[] = ["sepia", "oled", "dark", "light", "nocturne", "slate", "forest", "nord", "warm"];
  const TRANSLATION_LANGUAGES = ["en", "pt", "es", "ja", "zh", "ko", "fr", "de"];
  const COMIC_ZOOM = [0.5, 0.6, 0.75, 0.9, 1];
  const PDF_ZOOM = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
  const WIDTHS = [560, 640, 720, 760, 840, 960, 1120, 1280];

  const settings = $derived(store.settings);
  const comic = $derived(resolveComicReaderSettings(settings));
  const novel = $derived(resolveNovelReaderSettings(settings));
  const book = $derived(resolveBookReaderSettings(settings));
  const bookLook = $derived(resolveBookReaderLook(settings));
  const customization = $derived(settings.novelCustomization ?? DEFAULT_NOVEL_CUSTOMIZATION);
  const rulesOn = $derived(customization.rules.filter((rule) => rule.enabled).length);
  const snippetsOn = $derived(customization.snippets.filter((snippet) => snippet.enabled).length);
  // Nocturne is the theme that takes the reader's own two colors; an untouched pair is just the theme.
  const customColorsOn = $derived(
    novel.customColors && settings.proseReaderTheme === "nocturne"
    && (!novel.legacyCustomColorBehavior
      || novel.customTextColor !== DEFAULT_PROSE_READER_TEXT_COLOR
      || novel.customBackgroundColor !== DEFAULT_PROSE_READER_BACKGROUND_COLOR),
  );
  const clickLayouts = $derived<Option[]>([
    ["sides", $_("settings_readerPane_clickSides")],
    ["edges", $_("settings_readerPane_clickEdges")],
    ["lshape", $_("settings_readerPane_clickLShape")],
    ["off", $_("common_off")],
  ]);
  const clickInverts = $derived<Option[]>([
    ["off", $_("common_off")],
    ["horizontal", $_("settings_readerPane_invertHorizontal")],
    ["vertical", $_("settings_readerPane_invertVertical")],
    ["both", $_("settings_readerPane_invertBoth")],
  ]);
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const canTranslate = "Translator" in globalThis;

  let openMenu = $state<string | null>(null);
  let voices = $state.raw<SpeechSynthesisVoice[]>([]);
  const voiceLabel = (name: string) => name.split(" - ")[0].replace(/\s+Online \(Natural\)$/, "");
  const voiceOptions = $derived<Option[]>([
    ["", $_("ui_systemVoice")],
    ...[...new Set([...voices.map((voice) => voice.name), ...(tts.voice ? [tts.voice] : [])])].map((name) => [name, voiceLabel(name)] as const),
  ]);
  const languageOptions = $derived.by<Option[]>(() => {
    const names = new Intl.DisplayNames([appliedAppLanguage() ?? "en"], { type: "language" });
    return TRANSLATION_LANGUAGES.map((code) => {
      const name = names.of(code) ?? code;
      return [code, name.charAt(0).toLocaleUpperCase() + name.slice(1)] as const;
    });
  });

  onMount(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const load = () => { voices = synth.getVoices(); };
    load();
    synth.addEventListener?.("voiceschanged", load);
    return () => synth.removeEventListener?.("voiceschanged", load);
  });

  function saveTts(patch: Partial<TtsPreferences>) {
    saveTtsPreferences(patch);
    tts = readTtsPreferences();
  }

  /** A saved value between two stops gets its own stop, so the slider never shows a value that is not set. */
  function stopsWith(stops: readonly number[], value: number): number[] {
    return stops.includes(value) ? [...stops] : [...stops, value].sort((a, b) => a - b);
  }

  const labelOf = (options: readonly Option[], value: string | number) => options.find(([key]) => key === value)?.[1] ?? String(value);

  function closeMenuOutside(event: PointerEvent) {
    if (openMenu && !(event.target as Element | null)?.closest?.(".pick")) openMenu = null;
  }

  function onPickKey(event: KeyboardEvent & { currentTarget: HTMLElement }, id: string) {
    if (event.key === "Escape" && openMenu === id) {
      event.preventDefault();
      event.stopPropagation();
      openMenu = null;
      event.currentTarget.querySelector<HTMLElement>(".pick__btn")?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (openMenu !== id) { openMenu = id; return; }
    const options = [...event.currentTarget.querySelectorAll<HTMLElement>(".pick__option")];
    const focused = options.indexOf(document.activeElement as HTMLElement);
    const next = focused < 0
      ? Math.max(0, options.findIndex((option) => option.getAttribute("aria-selected") === "true"))
      : focused + (event.key === "ArrowDown" ? 1 : -1);
    options[Math.max(0, Math.min(options.length - 1, next))]?.focus();
  }

  function edit(kind: "novel" | "book", patch: Partial<NovelLook>) {
    updateSettings(panelPatch(kind, patch));
  }
</script>

<svelte:window onpointerdown={closeMenuOutside} />

{#snippet text(label: string, hint = "", id?: string)}
  <div class="set__text">
    <span class="set__label">{label}</span>
    {#if hint}<span class="set__hint" {id}>{hint}</span>{/if}
  </div>
{/snippet}

{#snippet caret(open = false)}
  <svg class:open width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
{/snippet}

{#snippet toggle(label: string, checked: boolean, change: (on: boolean) => void, hint = "", sub = false, disabled = false)}
  <div class="set" class:sub class:is-off={disabled}>
    {@render text(label, hint)}
    <button type="button" class="settings-toggle" class:is-on={checked} role="switch" aria-checked={checked} aria-label={label} {disabled} onclick={() => change(!checked)}></button>
  </div>
{/snippet}

{#snippet choices(label: string, options: readonly Option[], current: string | number, change: (value: never) => void, sub = false)}
  <div class="set" class:sub>
    {@render text(label)}
    <div class="n-inline-segmented" role="group" aria-label={label}>
      {#each options as [value, name] (value)}
        <button type="button" class="n-inline-segment" class:is-selected={current === value} aria-pressed={current === value} onclick={() => change(value as never)}>{name}</button>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet pick(id: string, label: string, options: readonly Option[], current: string | number, change: (value: never) => void, hint = "", sub = false, shown = labelOf(options, current))}
  <div class="set" class:sub>
    {@render text(label, hint)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="pick" onkeydown={(event) => onPickKey(event, id)}>
      <button type="button" class="pick__btn" aria-haspopup="listbox" aria-expanded={openMenu === id} aria-label={`${label}: ${shown}`} onclick={() => (openMenu = openMenu === id ? null : id)}>
        <span class="ep-trunc">{shown}</span>
        {@render caret(openMenu === id)}
      </button>
      {#if openMenu === id}
        <div class="pick__menu" role="listbox" aria-label={label} in:popIn {@attach fitVerticalMenu}>
          {#each options as [value, name] (value)}
            <button type="button" class="pick__option" role="option" aria-selected={current === value} onclick={() => { change(value as never); openMenu = null; }}>{name}</button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet slider(label: string, stops: readonly number[], value: number, shown: string, change: (value: number) => void, hint = "", sub = false)}
  <div class="set" class:sub>
    {@render text(label, hint)}
    <div class="range">
      <StopSlider stops={stopsWith(stops, value)} {value} {label} onchange={(next) => change(Number(next))} />
      <span class="range__value">{shown}</span>
    </div>
  </div>
{/snippet}

{#snippet color(label: string, value: string, change: (value: string) => void)}
  <div class="set sub">
    {@render text(label)}
    <label class="color">
      <span class="color__dot" style:background={value}></span>
      <span>{value.toUpperCase()}</span>
      {@render caret()}
      <input type="color" {value} aria-label={label} onchange={(event) => change(event.currentTarget.value)} />
    </label>
  </div>
{/snippet}

{#snippet swatches(kind: "novel" | "book", look: NovelLook, sub = false)}
  <div class="set" class:sub>
    {@render text($_("ui_theme"))}
    <div class="swatches" role="group" aria-label={$_("ui_theme")}>
      {#each THEMES as theme (theme)}
        {@const sample = theme === "nocturne" ? resolveProseReaderPalette(theme, look.proseReaderTextColor, look.proseReaderBackgroundColor) : PROSE_READER_PALETTES[theme]}
        {@const name = readerValueLabel(PROSE_THEME_LABEL_KEYS, theme, $_)}
        <button type="button" class="swatch" class:on={look.proseReaderTheme === theme} aria-pressed={look.proseReaderTheme === theme} aria-label={name} title={name}
          style:background={sample.bg} style:color={sample.text} onclick={() => edit(kind, { proseReaderTheme: theme })}>Aa</button>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet link(page: ReaderPage, label: string, hint: string, count = "")}
  <button type="button" class="set set--link" aria-label={label} aria-describedby={`reader-${page}-hint`} onclick={() => openPage(page)}>
    {@render text(label, hint, `reader-${page}-hint`)}
    <span class="go">{#if count}<span>{count}</span>{/if}<CaretRight size={14} aria-hidden="true" /></span>
  </button>
{/snippet}

{#snippet brightness(kind: ReaderKind)}
  {@const value = settings[READER_BRIGHTNESS_SETTING_KEY[kind]] ?? 1}
  {@render slider($_("ui_brightness"), [0.4, 0.6, 0.8, 1], value, percent(value), (next) => updateSettings({ [READER_BRIGHTNESS_SETTING_KEY[kind]]: next }))}
{/snippet}

{#snippet fontRows(kind: "novel" | "book", look: NovelLook, sub = false)}
  {@const own = look.proseReaderFontFamily.split(",")[0].replace(/["']/g, "")}
  {@render pick(`font-${kind}`, $_("reader_panel_font"), PROSE_READER_FONTS, look.proseReaderFontFamily, (value: string) => edit(kind, { proseReaderFontFamily: value }), "", sub, PROSE_READER_FONTS.find(([value]) => value === look.proseReaderFontFamily)?.[1] ?? own)}
  {@render slider($_("reader_panel_size"), [14, 16, 18, 20, 22, 24, 28], look.proseReaderFontSize, String(look.proseReaderFontSize), (value) => edit(kind, { proseReaderFontSize: value }), "", sub)}
  {@render slider($_("reader_panel_lineHeight"), [1.4, 1.6, 1.75, 2, 2.2], look.proseReaderLineHeight, String(look.proseReaderLineHeight), (value) => edit(kind, { proseReaderLineHeight: value }), "", sub)}
{/snippet}

{#snippet columnRows(kind: "novel" | "book", look: NovelLook, sub = false)}
  {@const widths = [...stopsWith(WIDTHS, look.proseReaderContentWidth).map((value) => [value, `${value} px`] as const), ["full", $_("settings_readerPane_fullWidth")] as const]}
  {@render choices($_("settings_readerPane_align"), [["left", $_("ui_left")], ["center", $_("reader_panel_center")], ["right", $_("reader_panel_right")], ["justify", $_("ui_justified")]], look.proseReaderTextAlign, (value: NovelLook["proseReaderTextAlign"]) => edit(kind, { proseReaderTextAlign: value }), sub)}
  {@render pick(`width-${kind}`, $_("ui_width"), widths, look.proseReaderFullWidth ? "full" : look.proseReaderContentWidth, (value: number | "full") => edit(kind, value === "full" ? { proseReaderFullWidth: true } : { proseReaderFullWidth: false, proseReaderContentWidth: value }), "", sub)}
{/snippet}

{#snippet whileReading(hint: string, pageMenu = false)}
  <section class="grp">
    <h3>{$_("settings_readerPane_whileReading")}</h3>
    {@render toggle($_("settings_readerPane_keepAwake"), settings.readerKeepAwake ?? true, (readerKeepAwake) => updateSettings({ readerKeepAwake }))}
    {@render toggle($_("settings_readerPane_fullScreen"), settings.readerOpenFullscreen ?? false, (readerOpenFullscreen) => updateSettings({ readerOpenFullscreen }))}
    {#if pageMenu}
      {@render toggle($_("settings_readerPane_pageMenu"), comic.pageMenu, (readerPageMenu) => updateSettings({ readerPageMenu }), $_("settings_readerPane_pageMenuHint"))}
    {/if}
    {@render link("controls", $_("settings_readerPane_controls"), hint)}
  </section>
{/snippet}

{#snippet readAloud(following: boolean)}
  {@const rate = tts.rate ?? 1}
  {@const pitch = tts.pitch ?? 1}
  {@const pitches = [[0.5, $_("settings_readerPane_pitchLower")], [0.75, $_("settings_readerPane_pitchLow")], [1, $_("reader_panel_normal")], [1.25, $_("settings_readerPane_pitchHigh")], [1.5, $_("settings_readerPane_pitchHigher")]] as const}
  <section class="grp" data-preview-anchor={following ? "reader-aloud" : undefined}>
    <h3>{$_("reader_panel_readAloud")}</h3>
    {@render pick("voice", $_("ui_voice"), voiceOptions, tts.voice ?? "", (voice: string) => saveTts({ voice }))}
    {@render slider($_("reader_panel_speed"), [0.75, 1, 1.2, 1.5, 2], rate, `${rate}×`, (value) => saveTts({ rate: value }))}
    {@render slider($_("reader_panel_pitch"), pitches.map(([value]) => value), pitch, labelOf(pitches, pitch), (value) => saveTts({ pitch: value }))}
    {#if following}
      {@render pick("mark", $_("settings_readerPane_mark"), [["dim", $_("settings_readerPane_markDim")], ["highlight", $_("settings_readerPane_markHighlight")], ["underline", $_("settings_readerPane_markUnderline")]], tts.mark ?? "dim", (mark: NonNullable<TtsPreferences["mark"]>) => saveTts({ mark }))}
      {@render toggle($_("settings_readerPane_follow"), tts.keepInView ?? true, (keepInView) => saveTts({ keepInView }), $_("settings_readerPane_followHint"))}
      {@render toggle($_("settings_readerPane_continue"), tts.continueToNext ?? true, (continueToNext) => saveTts({ continueToNext }))}
    {/if}
  </section>
{/snippet}

<div class="groups">
  {#if reader === "comics"}
    {@const zoom = settings.readerZoom ?? 1}
    <section class="grp" data-preview-anchor="reader-pages">
      <h3>{$_("settings_readerPane_pages")}</h3>
      {@render choices($_("settings_inline_pageStyle"), [["single", $_("settings_inline_single")], ["double", $_("settings_inline_double")], ["longstrip", $_("ui_strip")], ["fade", $_("ui_fade")]], comic.requestedPageStyle, (pageStyle: Settings["pageStyle"]) => updateSettings({ pageStyle }))}
      {@render choices($_("settings_inline_readingDirection"), [["ltr", $_("settings_reader_leftToRight")], ["rtl", $_("settings_reader_rightToLeft")]], comic.readingDirection, (readingDirection: Settings["readingDirection"]) => updateSettings({ readingDirection }))}
      {@render pick("fit", $_("reader_panel_fit"), [["width", $_("ui_width")], ["height", $_("reader_panel_height")], ["screen", $_("reader_panel_screen")], ["original", $_("settings_readerPane_original")]], comic.fitMode, (fitMode: Settings["fitMode"]) => updateSettings({ fitMode }))}
      {@render pick("zoom", $_("ui_zoom"), stopsWith(COMIC_ZOOM, zoom).map((value) => [value, percent(value)] as const), zoom, (readerZoom: number) => updateSettings({ readerZoom }))}
      {@render pick("zoom-start", $_("settings_readerPane_zoomStart"), [["auto", $_("settings_readerPane_automatic")], ["left", $_("ui_left")], ["center", $_("reader_panel_center")], ["right", $_("reader_panel_right")]], comic.zoomStart, (readerZoomStart: NonNullable<Settings["readerZoomStart"]>) => updateSettings({ readerZoomStart }), $_("settings_readerPane_zoomStartHint"))}
      {@render toggle($_("settings_readerPane_zoomWide"), comic.zoomWidePages, (readerZoomWidePages) => updateSettings({ readerZoomWidePages }), $_("settings_readerPane_zoomWideHint"))}
      {@render toggle($_("settings_readerPane_doubleWide"), comic.doubleInWideWindows, (readerDoubleInWideWindows) => updateSettings({ readerDoubleInWideWindows }), $_("settings_readerPane_doubleWideHint"))}
      {@render toggle($_("settings_readerPane_splitWide"), comic.splitWidePages, (readerSplitWidePages) => updateSettings({ readerSplitWidePages }), $_("settings_readerPane_splitWideHint"))}
      {#if comic.splitWidePages}
        {@render toggle($_("settings_readerPane_rightFirst"), comic.splitRightFirst, (readerSplitRightFirst) => updateSettings({ readerSplitRightFirst }), "", true)}
      {/if}
      {@render toggle($_("settings_readerPane_remember"), comic.rememberPerTitle, (readerRememberPerTitle) => updateSettings({ readerRememberPerTitle }), $_("settings_readerPane_rememberHint"))}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_look")}</h3>
      {@render choices($_("reader_panel_background"), [["black", $_("reader_panel_black")], ["gray", $_("reader_panel_gray")], ["white", $_("reader_panel_white")], ["auto", $_("library_display_auto")]], settings.readerBackground ?? "black", (readerBackground: NonNullable<Settings["readerBackground"]>) => updateSettings({ readerBackground }))}
      {@render choices($_("settings_readerPane_filter"), [["off", $_("common_off")], ["gray", $_("reader_panel_gray")], ["invert", $_("reader_panel_invert")], ["sepia", $_("ui_sepia")]], settings.readerColorFilter ?? "off", (readerColorFilter: NonNullable<Settings["readerColorFilter"]>) => updateSettings({ readerColorFilter }))}
      {@render brightness("manga")}
      {@render toggle($_("settings_inline_optimizeContrast"), settings.optimizeContrast ?? false, (optimizeContrast) => updateSettings({ optimizeContrast }), $_("settings_readerPane_contrastHint"))}
      {@render toggle($_("settings_readerPane_crop"), comic.cropBorders, (readerCropBorders) => updateSettings({ readerCropBorders }), $_("settings_readerPane_cropHint"))}
      {@render toggle($_("reader_panel_pageNumber"), comic.showPageNumber, (readerShowPageNumber) => updateSettings({ readerShowPageNumber }), $_("settings_readerPane_pageNumberHint"))}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_turning")}</h3>
      {@render pick("click-zones", $_("settings_readerPane_clickZones"), clickLayouts, comic.clickZones, (readerClickZones: ComicClickLayout) => updateSettings({ readerClickZones }), $_("settings_readerPane_clickZonesHint"))}
      {@render pick("invert-clicks", $_("settings_readerPane_invertClicks"), clickInverts, comic.invertClicks, (readerInvertClicks: ComicClickInvert) => updateSettings({ readerInvertClicks }))}
      {@render toggle($_("reader_panel_animateTurns"), comic.animateTurns, (readerAnimateTurns) => updateSettings({ readerAnimateTurns }))}
      {@render toggle($_("settings_readerPane_panBeforeTurn"), comic.panBeforeTurn, (readerPanBeforeTurn) => updateSettings({ readerPanBeforeTurn }), $_("settings_readerPane_panBeforeTurnHint"))}
      {@render toggle($_("settings_readerPane_doubleClickZoom"), comic.doubleClickZoom, (readerDoubleClickZoom) => updateSettings({ readerDoubleClickZoom }), $_("settings_readerPane_doubleClickZoomHint"))}
      {@render toggle($_("settings_inline_overlayBars"), settings.overlayBars ?? false, (overlayBars) => updateSettings({ overlayBars }), $_("settings_readerPane_overlayHint"))}
      {@render pick("preload", $_("settings_inline_pagesToPreload"), stopsWith([0, 1, 2, 3, 5, 8, 10], comic.preloadPages).map((value) => [value, String(value)] as const), comic.preloadPages, (preloadPages: number) => updateSettings({ preloadPages }))}
    </section>
    <section class="grp" data-preview-anchor="reader-chapters">
      <h3>{$_("settings_readerPane_chapters")}</h3>
      {@render toggle($_("ui_autoNextChapter"), settings.autoNextChapter ?? false, (autoNextChapter) => updateSettings({ autoNextChapter }))}
      {@render toggle($_("settings_readerPane_endPage"), settings.readerChapterEndPage ?? true, (readerChapterEndPage) => updateSettings({ readerChapterEndPage }), $_("settings_readerPane_endPageHint"))}
      {@render toggle($_("settings_readerPane_skipRead"), comic.skipRead, (readerSkipRead) => updateSettings({ readerSkipRead }))}
      {@render toggle($_("settings_readerPane_skipDuplicates"), comic.skipDuplicates, (readerSkipDuplicates) => updateSettings({ readerSkipDuplicates }), $_("settings_readerPane_skipDuplicatesHint"))}
      {@render toggle($_("settings_readerPane_markRead"), settings.autoMarkRead ?? true, (autoMarkRead) => updateSettings({ autoMarkRead }))}
      {#if settings.autoMarkRead ?? true}
        {@render toggle($_("settings_inline_markReadOnNext"), settings.markReadOnNext ?? true, (markReadOnNext) => updateSettings({ markReadOnNext }), "", true)}
      {/if}
      {@render toggle($_("settings_inline_autoBookmark"), settings.autoBookmark ?? true, (autoBookmark) => updateSettings({ autoBookmark }), $_("settings_readerPane_bookmarkHint"))}
    </section>
    <section class="grp">
      <h3>{$_("ui_strip")} <span class="meta">{$_("settings_readerPane_stripOnly")}</span></h3>
      {@render toggle($_("settings_inline_pageGap"), settings.pageGap ?? true, (pageGap) => updateSettings({ pageGap }))}
      {@render pick("strip-click", $_("settings_readerPane_stripClick"), clickLayouts, comic.stripClick, (readerStripClick: ComicClickLayout) => updateSettings({ readerStripClick }), $_("settings_readerPane_stripClickHint"))}
    </section>
    {@render whileReading($_("settings_readerPane_controlsHint"), true)}
  {:else if reader === "novels"}
    {@const look = panelLook("novel", settings)}
    {@const margin = look.proseReaderMargin ?? 70}
    {@const indent = look.novelFirstLineIndent ?? 0}
    {@const loadAt = settings.novelLoadNextAt ?? 95}
    {@const splitAfter = settings.novelSplitAfter ?? 200}
    {@const markReadAt = settings.novelMarkReadAt ?? 95}
    {@const speed = settings.novelAutoScrollSpeed ?? 2}
    {@const speeds = [$_("reader_panel_speed0"), $_("reader_panel_speed1"), $_("reader_panel_speed2"), $_("reader_panel_speed3"), $_("reader_panel_speed4")]}
    <section class="grp" data-reader-settings="novel" data-preview-anchor="reader-appearance">
      <h3>{$_("ui_appearance")}</h3>
      {@render swatches("novel", look)}
      {@render toggle($_("reader_panel_customColors"), customColorsOn, (on) => updateSettings(on ? { novelCustomColors: true, proseReaderTheme: "nocturne" } : { novelCustomColors: false }))}
      {#if customColorsOn}
        {@render color($_("reader_panel_textColor"), novel.customTextColor, (value) => updateSettings({ novelCustomColors: true, proseReaderTextColor: value }))}
        {@render color($_("reader_panel_paperColor"), novel.customBackgroundColor, (value) => updateSettings({ novelCustomColors: true, proseReaderBackgroundColor: value }))}
      {/if}
      {@render brightness("novel")}
      {@render choices($_("settings_readerPane_filter"), [["off", $_("common_off")], ["gray", $_("reader_panel_gray")], ["invert", $_("reader_panel_invert")], ["sepia", $_("ui_sepia")]], novel.colorFilter, (novelColorFilter: NonNullable<Settings["novelColorFilter"]>) => updateSettings({ novelColorFilter }))}
      {@render toggle($_("settings_readerPane_tint"), novel.customTint, (novelCustomTint) => updateSettings({ novelCustomTint }))}
      {#if novel.customTint}
        {@render color($_("settings_readerPane_tintColor"), novel.customTintColor, (novelCustomTintColor) => updateSettings({ novelCustomTintColor }))}
        {@render slider($_("settings_readerPane_tintStrength"), [0.1, 0.2, 0.4, 0.6, 0.8], novel.customTintOpacity, percent(novel.customTintOpacity), (novelCustomTintOpacity) => updateSettings({ novelCustomTintOpacity }), "", true)}
        {@render pick("blend", $_("settings_readerPane_blend"), [["multiply", $_("settings_readerPane_blendMultiply")], ["screen", $_("settings_readerPane_blendScreen")], ["overlay", $_("settings_readerPane_blendOverlay")], ["soft-light", $_("settings_readerPane_blendSoftLight")], ["color", $_("settings_readerPane_blendColor")]], novel.customTintBlend, (novelCustomTintBlend: NonNullable<Settings["novelCustomTintBlend"]>) => updateSettings({ novelCustomTintBlend }), "", true)}
      {/if}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_type")}</h3>
      {@render fontRows("novel", look)}
      {@render slider($_("settings_readerPane_paragraphSpacing"), [0, 0.5, 1, 1.5, 2], look.proseReaderParagraphSpacing, `${look.proseReaderParagraphSpacing} em`, (value) => edit("novel", { proseReaderParagraphSpacing: value }))}
      {@render slider($_("settings_readerPane_firstLine"), [0, 1, 2, 3], indent, indent ? `${indent} em` : $_("common_off"), (value) => edit("novel", { novelFirstLineIndent: value }))}
      {@render toggle($_("settings_readerPane_sourceFonts"), novel.sourceFonts, (novelSourceFonts) => updateSettings({ novelSourceFonts }), $_("settings_readerPane_sourceFontsHint"))}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_column")}</h3>
      {@render columnRows("novel", look)}
      {@render slider($_("settings_readerPane_sideMargins"), [0, 16, 32, 48, 70, 96], margin, `${margin} px`, (value) => edit("novel", { proseReaderMargin: value }))}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_textCleanup")}</h3>
      {@render toggle($_("settings_readerPane_splitParagraphs"), settings.novelSplitParagraphs ?? false, (novelSplitParagraphs) => updateSettings({ novelSplitParagraphs }), $_("settings_readerPane_splitParagraphsHint"))}
      {#if settings.novelSplitParagraphs}
        {@render slider($_("settings_readerPane_splitAfter"), NOVEL_SPLIT_WORDS, splitAfter, $_("settings_readerPane_splitWords", { count: splitAfter }), (value) => updateSettings({ novelSplitAfter: value as Settings["novelSplitAfter"] }), "", true)}
      {/if}
      {@render toggle($_("settings_readerPane_plainLetters"), settings.novelPlainLetters ?? true, (novelPlainLetters) => updateSettings({ novelPlainLetters }), $_("settings_readerPane_plainLettersHint"))}
      {@render toggle($_("settings_readerPane_blockImages"), settings.novelBlockImages ?? false, (novelBlockImages) => updateSettings({ novelBlockImages }))}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_scrolling")}</h3>
      {@render slider($_("reader_panel_autoScroll"), [0, 1, 2, 3, 4], speed, speeds[speed] ?? "", (value) => updateSettings({ novelAutoScrollSpeed: value }), $_("reader_panel_autoScrollHint"))}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_chapters")}</h3>
      {@render toggle($_("ui_autoNextChapter"), settings.novelAutoNextChapter ?? true, (novelAutoNextChapter) => updateSettings({ novelAutoNextChapter }))}
      {#if settings.novelAutoNextChapter ?? true}
        {@render slider($_("reader_panel_loadNextAt"), [80, 90, 95, 100], loadAt, `${loadAt}%`, (value) => updateSettings({ novelLoadNextAt: value as Settings["novelLoadNextAt"] }), "", true)}
      {/if}
      {@render slider($_("settings_readerPane_markReadAt"), [80, 90, 95, 100], markReadAt, `${markReadAt}%`, (value) => updateSettings({ novelMarkReadAt: value as Settings["novelMarkReadAt"] }), $_("settings_readerPane_markReadAtHint"))}
      {@render toggle($_("settings_readerPane_markShortRead"), settings.novelMarkShortRead ?? true, (novelMarkShortRead) => updateSettings({ novelMarkShortRead }), $_("settings_readerPane_markShortReadHint"))}
      {@render toggle($_("settings_readerPane_skipRead"), settings.novelSkipRead ?? false, (novelSkipRead) => updateSettings({ novelSkipRead }))}
      {@render toggle($_("settings_readerPane_skipDuplicates"), settings.novelSkipDuplicates ?? true, (novelSkipDuplicates) => updateSettings({ novelSkipDuplicates }), $_("settings_readerPane_skipDuplicatesHint"))}
    </section>
    {@render whileReading($_("settings_readerPane_controlsHintText"))}
    {@render readAloud(true)}
    <section class="grp">
      <h3>{$_("settings_readerPane_translation")}</h3>
      {@render toggle($_("settings_readerPane_translate"), canTranslate && (settings.novelTranslate ?? false), (novelTranslate) => updateSettings({ novelTranslate }), canTranslate ? $_("settings_readerPane_translateHint") : $_("reader_panel_translateUnavailable"), false, !canTranslate)}
      {#if canTranslate && settings.novelTranslate}
        {@render pick("translate-from", $_("reader_panel_from"), languageOptions, settings.novelTranslateFrom ?? "en", (novelTranslateFrom: string) => updateSettings({ novelTranslateFrom }), "", true)}
        {@render pick("translate-into", $_("reader_panel_into"), languageOptions, settings.novelTranslateInto ?? "pt", (novelTranslateInto: string) => updateSettings({ novelTranslateInto }), "", true)}
      {/if}
    </section>
    <section class="grp">
      <h3>{$_("ui_advanced")}</h3>
      {@render link("presets", $_("settings_readerPane_presets"), $_("settings_readerPane_presetsHint"), customization.presets.length ? $_("settings_readerPane_presetsCount", { count: customization.presets.length }) : "")}
      {@render link("replace", $_("settings_readerPane_replace"), $_("settings_readerPane_replaceHint"), customization.rules.length ? $_("settings_readerPane_replaceCount", { on: rulesOn, total: customization.rules.length }) : "")}
      {@render link("code", $_("settings_readerPane_code"), $_("settings_readerPane_codeHint"), snippetsOn ? $_("settings_readerPane_codeCount", { count: snippetsOn }) : "")}
    </section>
  {:else}
    {@const look = panelLook("book", settings)}
    {@const pdfZoom = Math.round((settings.bookReaderZoom ?? 1) * 100) / 100}
    {@const scale = settings.pdfReflowIllustrationScale ?? 1}
    <section class="grp" data-reader-settings="book" data-preview-anchor="reader-epub">
      <h3>EPUB</h3>
      {@render choices($_("settings_readerPane_flow"), [["paginated", $_("bookDetail_page")], ["scrolled", $_("ui_scroll")]], settings.bookReaderFlow ?? "paginated", (bookReaderFlow: NonNullable<Settings["bookReaderFlow"]>) => updateSettings({ bookReaderFlow }))}
      {@render toggle($_("reader_panel_bookStyles"), settings.bookStyles ?? true, (bookStyles) => updateSettings({ bookStyles }), $_("settings_readerPane_bookStylesHint"))}
      {@render toggle($_("settings_readerPane_ownText"), book.ownTextSettings, (bookOwnTextSettings) => updateSettings({ bookOwnTextSettings }), $_("settings_readerPane_ownTextHint"))}
      {#if book.ownTextSettings}
        {@render swatches("book", look, true)}
        {@render fontRows("book", look, true)}
        {@render columnRows("book", look, true)}
      {/if}
    </section>
    <section class="grp" data-preview-anchor="reader-pdf">
      <h3>PDF</h3>
      {@render choices($_("reader_panel_fit"), [["width", $_("ui_width")], ["height", $_("settings_reader_pdfFitHeight")], ["page", $_("settings_reader_pdfFitPage")], ["actual", $_("settings_reader_pdfFitActual")]], book.pdfFitMode, (pdfFitMode: typeof book.pdfFitMode) => updateSettings({ pdfFitMode }))}
      {@render pick("pdf-zoom", $_("ui_zoom"), stopsWith(PDF_ZOOM, pdfZoom).map((value) => [value, percent(value)] as const), pdfZoom, (bookReaderZoom: number) => updateSettings({ bookReaderZoom }))}
      {@render choices($_("settings_readerPane_flow"), [["page", $_("bookDetail_page")], ["scroll", $_("ui_scroll")], ["sideways", $_("settings_readerPane_sideways")]], book.pdfFlowMode, (pdfFlowMode: typeof book.pdfFlowMode) => updateSettings({ pdfFlowMode }))}
      {@render toggle($_("reader_panel_twoPages"), book.pdfTwoPages, (pdfTwoPages) => updateSettings({ pdfTwoPages }), $_("settings_readerPane_twoPagesHint"))}
      {@render toggle($_("ui_darkPdf"), settings.pdfDarkMode ?? false, (pdfDarkMode) => updateSettings({ pdfDarkMode }), $_("settings_readerPane_darkPdfHint"))}
      {@render toggle($_("ui_reflow"), settings.pdfReflowMode ?? false, (pdfReflowMode) => updateSettings({ pdfReflowMode }), $_("settings_readerPane_reflowHint"))}
      {#if settings.pdfReflowMode}
        {@render slider($_("settings_readerPane_illustration"), [0.5, 0.75, 1, 1.5, 2], scale, percent(scale), (pdfReflowIllustrationScale) => updateSettings({ pdfReflowIllustrationScale }), "", true)}
      {/if}
    </section>
    <section class="grp">
      <h3>{$_("settings_readerPane_both")}</h3>
      {@render brightness("book")}
      {@render choices($_("settings_readerPane_filter"), [["off", $_("common_off")], ["gray", $_("reader_panel_gray")], ["invert", $_("reader_panel_invert")], ["sepia", $_("ui_sepia")]], bookLook.colorFilter, (bookColorFilter: NonNullable<Settings["bookColorFilter"]>) => updateSettings({ bookColorFilter }))}
      {@render toggle($_("settings_readerPane_tint"), bookLook.customTint, (bookCustomTint) => updateSettings({ bookCustomTint }))}
      {#if bookLook.customTint}
        {@render color($_("settings_readerPane_tintColor"), bookLook.customTintColor, (bookCustomTintColor) => updateSettings({ bookCustomTintColor }))}
        {@render slider($_("settings_readerPane_tintStrength"), [0.1, 0.2, 0.4, 0.6, 0.8], bookLook.customTintOpacity, percent(bookLook.customTintOpacity), (bookCustomTintOpacity) => updateSettings({ bookCustomTintOpacity }), "", true)}
        {@render pick("book-blend", $_("settings_readerPane_blend"), [["multiply", $_("settings_readerPane_blendMultiply")], ["screen", $_("settings_readerPane_blendScreen")], ["overlay", $_("settings_readerPane_blendOverlay")], ["soft-light", $_("settings_readerPane_blendSoftLight")], ["color", $_("settings_readerPane_blendColor")]], bookLook.customTintBlend, (bookCustomTintBlend: NonNullable<Settings["bookCustomTintBlend"]>) => updateSettings({ bookCustomTintBlend }), "", true)}
      {/if}
      {@render toggle($_("reader_panel_pageNumber"), settings.readerChrome?.book?.numbers ?? true, (numbers) => updateSettings({ readerChrome: { ...settings.readerChrome, book: readerChromeSettings("book", { ...settings.readerChrome?.book, numbers }) } }))}
      {@render toggle($_("reader_panel_animateTurns"), settings.bookAnimateTurns ?? false, (bookAnimateTurns) => updateSettings({ bookAnimateTurns }))}
    </section>
    {@render whileReading($_("settings_readerPane_controlsHintText"))}
    {@render readAloud(false)}
  {/if}
</div>

<style>
  .groups { display: grid; grid-template-columns: var(--settings-group-columns); gap: 8px var(--settings-group-gap); align-content: start; align-items: start; padding-bottom: 32px; font: 400 13px/18px var(--ep-font-ui); color: var(--ep-ink-1); }
  .grp { min-width: 0; padding-top: 22px; }
  .grp h3 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 2px; font: 600 14px/20px var(--ep-font-ui); color: var(--ep-ink-1); }
  .grp h3 .meta { font: 400 12px/16px var(--ep-font-ui); color: var(--ep-ink-3); }
  .set { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 24px; width: 100%; min-height: 50px; padding: 7px 0; }
  .set + .set { box-shadow: inset 0 1px 0 var(--ep-line); }
  .set.is-off { color: var(--ep-ink-3); }
  .set__text { display: grid; gap: 2px; min-width: 0; text-align: left; }
  .set__label { font-weight: 500; }
  .set__hint { font-size: 12px; line-height: 16px; color: var(--ep-ink-3); }
  /* a sub row belongs to the row above it: its label steps in, its hairline starts where the label does */
  .set.sub { min-height: 44px; box-shadow: none; background: linear-gradient(var(--ep-line), var(--ep-line)) no-repeat 18px 0 / calc(100% - 18px) 1px; }
  .set.sub .set__text { padding-left: 18px; }
  .set.sub .set__label { font-weight: 400; color: var(--ep-ink-2); }
  .set :global(.settings-toggle) { flex-shrink: 0; }

  .set--link { border: 0; background: none; font: inherit; color: inherit; cursor: pointer; }
  .go { display: inline-flex; align-items: center; gap: 8px; color: var(--ep-ink-3); }
  .go :global(svg) { transition: transform 160ms var(--ep-ease-out), color 150ms; }
  .set--link:hover .go :global(svg) { color: var(--ep-ink-1); transform: translateX(2px); }

  .range { display: grid; grid-template-columns: clamp(106px, 14cqw, 172px) minmax(52px, auto); align-items: center; gap: 19px; margin-left: -12px; }
  .range__value { font-weight: 500; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }

  .pick { position: relative; min-width: 0; }
  .pick__btn { display: flex; align-items: center; gap: 6px; max-width: 190px; padding: 2px 0; border: 0; background: none; font: 500 13px/18px var(--ep-font-ui); color: var(--ep-ink-1); cursor: pointer; }
  svg { flex: none; color: var(--ep-ink-3); transition: transform 200ms, color 150ms; }
  .pick__btn:hover svg, .color:hover svg { color: var(--ep-ink-1); }
  svg.open { color: var(--ep-accent); transform: rotate(180deg); }
  .pick__menu { position: absolute; top: calc(100% + 6px); right: -8px; z-index: var(--component-settings-select-menu-z-index); display: grid; width: max-content; min-width: 132px; max-width: 280px; max-height: 296px; padding: 6px; overflow-y: auto; overscroll-behavior: contain; border-radius: var(--ep-radius-layer); background: var(--ep-win-hair), var(--ep-win-fill); box-shadow: var(--ep-win-shadow); transform-origin: top right; }
  .pick__option { min-height: 30px; padding: 6px 10px; border: 0; border-radius: var(--ep-radius-sm); background: none; font: 400 13px/18px var(--ep-font-ui); color: var(--ep-ink-2); text-align: left; cursor: pointer; }
  .pick__option:hover, .pick__option:focus-visible { background: var(--ep-hover); color: var(--ep-ink-1); }
  .pick__option[aria-selected="true"] { color: var(--ep-accent); }

  .color { position: relative; display: flex; align-items: center; gap: 8px; font-weight: 500; font-variant-numeric: tabular-nums; cursor: pointer; }
  .color__dot { width: 14px; height: 14px; border-radius: var(--radius-full); box-shadow: inset 0 0 0 1px var(--ep-line); }
  .color input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .color:has(input:focus-visible) { outline: 2px solid var(--ep-accent); outline-offset: 4px; }

  .swatches { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
  .swatch { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--ep-radius-sm); box-shadow: inset 0 0 0 1px var(--ep-line); font: 500 12px/1 var(--ep-font-display); cursor: pointer; }
  .swatch.on { box-shadow: 0 0 0 1.5px var(--ep-accent); }
</style>
