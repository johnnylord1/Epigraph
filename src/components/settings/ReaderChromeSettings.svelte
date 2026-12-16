<script lang="ts">
  import {
    AppWindow, ArrowDown, ArrowUp, CaretLeft, DotsSixVertical, DotsThree, DownloadSimple, Globe,
    ListBullets, MagnifyingGlass, Pause, Play, PushPin, SlidersHorizontal, SpeakerHigh, TextAa,
  } from "phosphor-svelte";
  import type { Component } from "svelte";
  import { _ } from "../../lib/i18n/runtime";
  import type { ReaderKind } from "../../lib/reader/readerSettingsScope";
  import { readerChromeSettings, type ReaderChromeAction, type ReaderChromeSettings } from "../../lib/reader/readerChrome";
  import { store, updateSettings } from "../../store/state.svelte";
  import Cover from "../ui/Cover.svelte";
  import { setupCovers } from "../firstRun/setupCovers";

  let { kind }: { kind: ReaderKind } = $props();
  const text = $derived(kind !== "manga");
  const sampleTitle = $derived(kind === "manga" ? setupCovers.chainsaw.title : kind === "novel" ? "Salt in the Receiver" : "Starling Avenue");
  const config = $derived(readerChromeSettings(kind, store.settings.readerChrome?.[kind]));
  const shown = $derived(config.actions.filter((action) => action.visible));
  let dragged = $state<number | null>(null);

  const ICONS = $derived<Record<ReaderChromeAction, Component<{ size?: number }>>>({
    chapters: ListBullets, settings: text ? TextAa : SlidersHorizontal, bookmark: PushPin, download: DownloadSimple, detach: AppWindow,
    "read-aloud": SpeakerHigh, "auto-scroll": Play, search: MagnifyingGlass, translate: Globe,
  });
  function actionName(id: ReaderChromeAction) {
    switch (id) {
      case "chapters": return kind === "book" ? $_("detail_contents") : $_("settings_readerPane_chapters");
      case "settings": return kind === "manga" ? $_("settings_controls_settingsComics") : kind === "novel" ? $_("settings_controls_settingsNovels") : $_("settings_controls_settingsBooks");
      case "bookmark": return $_("bookDetail_filter_bookmark");
      case "download": return $_("reader_more_downloadChapters").replace("…", "");
      case "detach": return $_("reader_detach");
      case "read-aloud": return $_("reader_panel_readAloud");
      case "auto-scroll": return $_("reader_panel_autoScroll");
      case "search": return $_("reader_panel_searchBook");
      case "translate": return $_("reader_panel_translate");
    }
  }
  // the stage's buttons are narrow: the text panels' long name shortens to its first part
  const shortName = (id: ReaderChromeAction) => (id === "settings" && text ? $_("settings_controls_shortText") : actionName(id));
  const VALUES = $derived<Record<string, string>>({
    off: $_("common_off"), bottom: $_("settings_controls_bottom"), top: $_("settings_controls_top"), middle: $_("settings_controls_middle"),
    side: $_("settings_controls_side"), left: $_("settings_controls_left"), right: $_("settings_controls_right"), corner: $_("settings_controls_corner"),
    half: $_("settings_controls_half"), full: $_("settings_controls_full"), hover: $_("settings_controls_hover"), always: $_("settings_controls_always"),
    thin: $_("settings_controls_thin"), wide: $_("settings_controls_wide"),
  });

  function change(patch: Partial<ReaderChromeSettings>) {
    updateSettings({ readerChrome: { ...store.settings.readerChrome, [kind]: { ...config, ...patch } } });
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= config.actions.length) return;
    const actions = config.actions.slice();
    const [action] = actions.splice(from, 1);
    actions.splice(to, 0, action);
    change({ actions });
  }

  // The stage's second block lines up with the Top bar group, like every staged settings page.
  let groupsEl = $state<HTMLElement>();
  let stageEl = $state<HTMLElement>();
  let topBarOffset = $state(0);
  $effect(() => {
    if (!groupsEl || !stageEl) return;
    const groups = groupsEl, stage = stageEl;
    const align = () => {
      const target = groups.querySelector<HTMLElement>("[data-stage-anchor='top-bar']");
      const first = stage.querySelector<HTMLElement>(".stb");
      if (!target || !first) return;
      const want = target.getBoundingClientRect().top - stage.getBoundingClientRect().top;
      topBarOffset = Math.max(30, want - first.offsetHeight);
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(groups);
    const first = stage.querySelector<HTMLElement>(".stb");
    if (first) observer.observe(first);
    return () => observer.disconnect();
  });

  // What sits along each side, outermost first, so nothing overlaps.
  const lanes = $derived.by(() => {
    const next = { left: 6, right: 6 };
    const take = (side: "left" | "right", width: number) => { const x = next[side]; next[side] += width + 4; return x; };
    const scroll = config.scrollbar === "off" ? 0 : take(config.scrollbar, config.scrollbarWidth === "wide" ? 5 : 3);
    const progress = config.progress === "side" ? take(config.progressSide, 18) : 0;
    const bright = config.edgeBrightness ? take(config.brightnessSide, 14) : 0;
    return { scroll, progress, bright };
  });
</script>

{#snippet choices(label: string, values: string[], current: string, set: (value: string) => void, sub = false)}
  <div class="set" class:sub>
    <div class="set__text"><span class="set__label">{label}</span></div>
    <div class="n-inline-segmented" role="group" aria-label={label}>
      {#each values as value (value)}
        <button type="button" class="n-inline-segment" class:is-selected={value === current}
          aria-pressed={value === current} onclick={() => set(value)}>{VALUES[value]}</button>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet toggle(label: string, checked: boolean, set: (value: boolean) => void, description?: string, sub = false)}
  <div class="set" class:sub>
    <div class="set__text">
      <span class="set__label">{label}</span>
      {#if description}<span class="set__hint">{description}</span>{/if}
    </div>
    <button type="button" class="settings-toggle" class:is-on={checked} role="switch"
      aria-checked={checked} aria-label={label} onclick={() => set(!checked)}></button>
  </div>
{/snippet}

<div class="controls-layout">
  <div class="groups" bind:this={groupsEl}>
    <section class="grp">
      <h3>{$_("settings_controls_progress")}</h3>
      {@render choices($_("settings_controls_progress"), ["bottom", "top", "side", "off"], config.progress, (progress) => change({ progress: progress as ReaderChromeSettings["progress"] }))}
      {#if config.progress === "side"}
        {@render choices($_("settings_controls_side"), ["left", "right"], config.progressSide, (progressSide) => change({ progressSide: progressSide as "left" | "right" }), true)}
        {@render choices($_("settings_controls_length"), ["half", "full"], config.sideLength, (sideLength) => change({ sideLength: sideLength as "half" | "full" }), true)}
      {/if}
      {#if config.progress !== "off"}{@render toggle($_("settings_controls_numbers"), config.numbers, (numbers) => change({ numbers }), text ? $_("settings_controls_numbersText") : $_("settings_controls_numbersPages"))}{/if}
      {@render toggle($_("settings_controls_quietLine"), config.quietLine, (quietLine) => change({ quietLine }), $_("settings_controls_quietLineHint"))}
    </section>
    <section class="grp">
      <h3>{$_("ui_brightness")}</h3>
      {@render toggle($_("settings_controls_edgeSlider"), config.edgeBrightness, (edgeBrightness) => change({ edgeBrightness }), $_("settings_controls_edgeSliderHint"))}
      {#if config.edgeBrightness}
        {@render choices($_("settings_controls_edge"), ["left", "right"], config.brightnessSide, (brightnessSide) => change({ brightnessSide: brightnessSide as "left" | "right" }), true)}
        {@render choices($_("settings_controls_place"), ["top", "middle", "bottom"], config.brightnessPlace, (brightnessPlace) => change({ brightnessPlace: brightnessPlace as ReaderChromeSettings["brightnessPlace"] }), true)}
        {@render choices($_("settings_controls_show"), ["hover", "always"], config.brightnessVisibility, (brightnessVisibility) => change({ brightnessVisibility: brightnessVisibility as "hover" | "always" }), true)}
      {/if}
      {@render toggle($_("settings_controls_wheel"), config.brightnessWheel, (brightnessWheel) => change({ brightnessWheel }), $_("settings_controls_wheelHint"))}
    </section>
    <section class="grp">
      <h3>{$_("settings_controls_scrollbar")}{#if !text}<span class="meta">{$_("settings_readerPane_stripOnly")}</span>{/if}</h3>
      {@render choices($_("settings_controls_scrollbar"), ["off", "left", "right"], config.scrollbar, (scrollbar) => change({ scrollbar: scrollbar as ReaderChromeSettings["scrollbar"] }))}
      {#if config.scrollbar !== "off"}
        {@render choices($_("settings_controls_width"), ["thin", "wide"], config.scrollbarWidth, (scrollbarWidth) => change({ scrollbarWidth: scrollbarWidth as "thin" | "wide" }), true)}
        {@render toggle($_("settings_controls_marks"), config.chapterMarks, (chapterMarks) => change({ chapterMarks }), $_("settings_controls_marksHint"), true)}
      {/if}
    </section>
    {#if text}
      <section class="grp">
        <h3>{$_("settings_controls_speechBar")}</h3>
        {@render choices($_("settings_controls_place"), ["bottom", "top", "corner"], config.speechPlace, (speechPlace) => change({ speechPlace: speechPlace as ReaderChromeSettings["speechPlace"] }))}
        {@render toggle($_("settings_controls_speechStays"), config.speechPersistent, (speechPersistent) => change({ speechPersistent }), $_("settings_controls_speechStaysHint"))}
      </section>
    {/if}
    <section class="grp" data-stage-anchor="top-bar">
      <h3>{$_("settings_controls_topBar")}</h3>
      <p class="gd">{$_("settings_controls_topBarHint")}</p>
      {#each config.actions as action, index (action.id)}
        {@const name = actionName(action.id)}
        {@const Icon = ICONS[action.id]}
        <div class="set tbb" class:off={!action.visible} class:drag={dragged === index} role="group" aria-label={name} draggable="true"
          ondragstart={(event) => { dragged = index; event.dataTransfer?.setData("text/plain", String(index)); }}
          ondragover={(event) => { if (dragged !== null) event.preventDefault(); }}
          ondragend={() => (dragged = null)}
          ondrop={(event) => { event.preventDefault(); if (dragged !== null) move(dragged, index); dragged = null; }}>
          <div class="set__text"><span class="set__label"><span class="grip"><DotsSixVertical size={15} /></span><span class="bi"><Icon size={15} /></span>{name}</span></div>
          <div class="tbb__controls">
            <span class="tbb__move">
              <button class="tbb__arrow" type="button" disabled={index === 0} aria-label={$_("settings_controls_moveUp", { name })} onclick={() => move(index, index - 1)}><ArrowUp size={14} /></button>
              <button class="tbb__arrow" type="button" disabled={index === config.actions.length - 1} aria-label={$_("settings_controls_moveDown", { name })} onclick={() => move(index, index + 1)}><ArrowDown size={14} /></button>
            </span>
            <button class="settings-toggle" class:is-on={action.visible} type="button" role="switch" aria-label={$_("settings_controls_showAction", { name })} aria-checked={action.visible}
              onclick={() => change({ actions: config.actions.map((item) => item.id === action.id ? { ...item, visible: !item.visible } : item) })}></button>
          </div>
        </div>
      {/each}
      <div class="set tbb fixed">
        <div class="set__text"><span class="set__label"><span class="grip"></span><span class="bi"><DotsThree size={15} /></span>{$_("settings_controls_more")}</span></div>
        <span class="tbb__fixed">{$_("settings_controls_last")}</span>
      </div>
    </section>
  </div>

  <aside class="stage" aria-label={$_("settings_controls_stage")} bind:this={stageEl}>
    <div class="stb">
      <div class="stl">{$_("settings_readerPane_whileReading")}</div>
      <div class="osc" class:osc--text={text} aria-hidden="true">
        {#if text}
          <div class="ob">
            {#each [92, 100, 96, 70, 0, 100, 94, 98, 60, 0, 97, 88] as width, line (line)}
              {#if width}<i class:now={line >= 5 && line <= 8} style:width={`${width}%`}></i>{:else}<span></span>{/if}
            {/each}
          </div>
        {:else}
          <span class="oc"><Cover src={setupCovers.chainsaw.src} className="oc__img" /></span>
        {/if}
        <div class="ot">
          <CaretLeft size={11} />
          <span class="tt">{sampleTitle}</span>
          {#each shown as action (action.id)}
            {@const Icon = ICONS[action.id]}
            <span class="ti" title={actionName(action.id)}><Icon size={11} /></span>
          {/each}
          <DotsThree size={11} />
        </div>
        {#if text}
          <span class="oa oa--{config.speechPlace}"><Pause size={9} weight="fill" />{#if config.speechPlace === "corner"}<b>6</b>&nbsp;/ 41{:else}{$_("settings_controls_sample", { value: 6, total: 41 })} · 1.2×{/if}</span>
        {/if}
        {#if config.progress === "side"}
          <span class="op side" style:left={config.progressSide === "left" ? `${lanes.progress}px` : null} style:right={config.progressSide === "right" ? `${lanes.progress}px` : null}
            style:height={config.sideLength === "half" ? "46%" : "78%"}>{#if config.numbers}<span>46</span>{/if}<span class="ln"><b></b></span></span>
        {:else if config.progress !== "off"}
          <span class="op op--{config.progress}"><span class="ln"><b></b></span>{#if config.numbers}<span>{text ? $_("settings_controls_minutes") : "12 / 38"}</span>{/if}</span>
        {/if}
        {#if config.scrollbar !== "off"}
          <span class="osb" style:left={config.scrollbar === "left" ? `${lanes.scroll}px` : null} style:right={config.scrollbar === "right" ? `${lanes.scroll}px` : null}
            style:width={config.scrollbarWidth === "wide" ? "5px" : "3px"}><b></b>{#if config.chapterMarks}<i style:top="22%"></i><i style:top="71%"></i>{/if}</span>
        {/if}
        {#if config.edgeBrightness}
          <span class="obr obr--{config.brightnessPlace}" class:hover={config.brightnessVisibility === "hover"}
            style:left={config.brightnessSide === "left" ? `${lanes.bright}px` : null} style:right={config.brightnessSide === "right" ? `${lanes.bright}px` : null}><span class="sun"></span><span class="tr"><b></b><em></em></span></span>
        {/if}
        {#if config.quietLine && config.progress !== "bottom"}<i class="hl"></i>{/if}
      </div>
    </div>
    <div class="stb" style:margin-top={`${topBarOffset}px`}>
      <div class="stl">{$_("settings_controls_topBar")}</div>
      <div class="otb">
        {#each shown as action (action.id)}
          {@const Icon = ICONS[action.id]}
          <span><Icon size={17} />{shortName(action.id)}</span>
        {/each}
        <span><DotsThree size={17} />{$_("settings_controls_more")}</span>
      </div>
    </div>
  </aside>
</div>

<style>
  .ti { display: inline-flex; }
  .controls-layout { display: grid; grid-template-columns: minmax(0, 1fr) var(--settings-preview-width); gap: var(--settings-preview-gap); padding-bottom: 32px; font: 400 13px/18px var(--ep-font-ui); color: var(--ep-ink-1); }
  .groups { display: grid; grid-template-columns: var(--settings-group-columns); gap: 8px var(--settings-group-gap); align-content: start; align-items: start; }
  .grp { min-width: 0; padding-top: 22px; }
  .grp h3 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 2px; font: 600 14px/20px var(--ep-font-ui); color: var(--ep-ink-1); }
  .grp h3 .meta { font: 400 12px/16px var(--ep-font-ui); color: var(--ep-ink-3); }
  .gd { margin: 2px 0 4px; max-width: 60ch; font-size: 12px; line-height: 17px; color: var(--ep-ink-3); }
  .set { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 24px; min-height: 50px; padding: 7px 0; }
  .set + .set { box-shadow: inset 0 1px 0 var(--ep-line); }
  .set__text { display: grid; gap: 2px; min-width: 0; }
  .set__label { display: flex; align-items: center; gap: 8px; font-weight: 500; }
  .set__hint { font-size: 12px; line-height: 16px; color: var(--ep-ink-3); }
  /* a sub row belongs to the row above it: its label steps in, its hairline starts where the label does */
  .set.sub { min-height: 44px; box-shadow: none; background: linear-gradient(var(--ep-line), var(--ep-line)) no-repeat 18px 0 / calc(100% - 18px) 1px; }
  .set.sub .set__text { padding-left: 18px; }
  .set.sub .set__label { font-weight: 400; color: var(--ep-ink-2); }
  .set :global(.settings-toggle) { flex-shrink: 0; }
  .tbb { cursor: grab; }
  .tbb.drag { opacity: 0.4; }
  .tbb.off .set__label { color: var(--ep-ink-3); font-weight: 400; }
  .tbb.fixed { cursor: default; }
  .grip { display: inline-flex; width: 15px; margin-left: -4px; color: var(--ep-ink-3); opacity: 0; transition: opacity 150ms; }
  .tbb:hover .grip { opacity: 1; }
  .bi { display: inline-flex; color: var(--ep-ink-2); }
  .tbb__controls { display: flex; align-items: center; gap: 10px; }
  .tbb__move { display: flex; gap: 2px; opacity: 0; transition: opacity 150ms; }
  .tbb:hover .tbb__move, .tbb:focus-within .tbb__move { opacity: 1; }
  .tbb__arrow { display: inline-grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; background: none; color: var(--ep-ink-3); cursor: pointer; transition: color 150ms; }
  .tbb__arrow:hover:not(:disabled) { color: var(--ep-ink-1); }
  .tbb__arrow:disabled { opacity: 0.35; cursor: default; }
  .tbb__fixed { font-size: 12px; color: var(--ep-ink-3); }

  .stage { align-self: start; min-width: 0; padding-top: 24px; }
  .stl { margin-bottom: 12px; font: 500 12px/16px var(--ep-font-ui); color: var(--ep-ink-3); }
  .osc { position: relative; height: 232px; border-radius: 10px; overflow: hidden; background: var(--ep-reader-bg); color: var(--ep-ink-1); box-shadow: 0 0 0 1px var(--ep-line), var(--ep-shadow-cover); }
  .osc--text { background: var(--ep-bg-canvas); color: var(--ep-ink-1); }
  .ot { position: absolute; inset: 0 0 auto; z-index: 1; display: flex; align-items: center; gap: 7px; height: 28px; padding: 0 10px; color: var(--ep-ink-2); }
  .ot :global(svg) { flex: none; }
  .tt { flex: 1; min-width: 0; overflow: hidden; font: 500 10.5px/1 var(--ep-font-display); color: var(--ep-ink-1); white-space: nowrap; text-overflow: ellipsis; }
  .ob { position: absolute; top: 40px; left: 50%; display: flex; flex-direction: column; gap: 6px; width: 50%; transform: translateX(-50%); }
  .ob i { height: 4px; border-radius: 2px; background: currentColor; opacity: 0.22; }
  .ob i.now { opacity: 0.6; }
  .ob span { height: 4px; }
  .oc { position: absolute; top: 28px; bottom: 0; left: 50%; aspect-ratio: 2 / 3; overflow: hidden; transform: translateX(-50%); }
  .oc :global(.oc__img) { width: 100%; height: 100%; border-radius: 0; }
  .op { position: absolute; display: flex; align-items: center; gap: 8px; font-size: 9px; color: var(--ep-ink-2); font-variant-numeric: tabular-nums; transition: all 240ms; }
  .ln { position: relative; flex: 1; height: 2px; border-radius: 1px; background: var(--ep-track); }
  .ln b { position: absolute; inset: 0 auto 0 0; width: 46%; border-radius: 1px; background: var(--ep-accent); }
  .op--bottom { right: 14px; bottom: 9px; left: 14px; }
  .op--top { top: 32px; right: 14px; left: 14px; }
  .op.side { top: 50%; flex-direction: column; gap: 5px; width: 18px; transform: translateY(-50%); }
  .op.side .ln { width: 2px; height: auto; }
  .op.side .ln b { inset: 0 0 auto; width: auto; height: 46%; }
  .hl { position: absolute; bottom: 0; left: 0; width: 46%; height: 1px; background: var(--ep-accent); opacity: 0.7; }
  .obr { position: absolute; top: 50%; display: flex; flex-direction: column; align-items: center; gap: 4px; width: 14px; height: 30%; transform: translateY(-50%); transition: all 240ms; }
  .obr--top { top: 36px; transform: none; }
  .obr--bottom { top: auto; bottom: 30px; transform: none; }
  .obr.hover { opacity: 0.45; }
  .obr .sun { width: 8px; height: 8px; border-radius: 50%; box-shadow: 0 0 0 1.5px color-mix(in oklch, var(--ep-ink-1) 70%, transparent); }
  .obr .tr { position: relative; flex: 1; width: 2px; border-radius: 1px; background: var(--ep-track); }
  .obr .tr b { position: absolute; inset: auto 0 0; height: 70%; border-radius: 1px; background: color-mix(in oklch, var(--ep-ink-1) 80%, transparent); }
  .obr .tr em { position: absolute; bottom: 70%; left: 50%; width: 8px; height: 8px; margin: 0 0 -4px -4px; border-radius: 50%; background: var(--ep-ink-1); }
  .osb { position: absolute; top: 30px; bottom: 6px; border-radius: 3px; background: var(--ep-hover); transition: all 240ms; }
  .osb b { position: absolute; top: 34%; right: 0; left: 0; height: 22%; border-radius: 3px; background: color-mix(in oklch, var(--ep-ink-1) 30%, transparent); }
  .osb i { position: absolute; right: -2px; left: -2px; height: 1px; background: color-mix(in oklch, var(--ep-ink-1) 35%, transparent); }
  .oa { position: absolute; display: flex; align-items: center; gap: 8px; height: 22px; padding: 0 10px; border-radius: 11px; font-size: 9px; color: var(--ep-ink-2); white-space: nowrap; background: var(--ep-reader-frost); box-shadow: var(--ep-shadow-cover); transition: all 240ms; }
  .oa :global(svg) { color: var(--ep-ink-1); }
  .oa b { font-weight: 600; color: var(--ep-ink-1); }
  .oa--bottom { bottom: 26px; left: 50%; transform: translateX(-50%); }
  .oa--top { top: 34px; left: 50%; transform: translateX(-50%); }
  .oa--top ~ .op--top { top: 62px; }
  .oa--corner { right: 14px; bottom: 26px; }
  .otb { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 18px; padding: 4px 2px 0; }
  .otb span { display: flex; flex-direction: column; align-items: center; gap: 7px; font-size: 11px; color: var(--ep-ink-3); }
  .otb :global(svg) { color: var(--ep-ink-1); }
  @container settings-appearance (width < 720px) {
    .controls-layout { grid-template-columns: minmax(0, 1fr); }
    .stage { position: static; grid-row: 1; max-width: 320px; }
    .stage .stb + .stb { display: none; }
  }
</style>
