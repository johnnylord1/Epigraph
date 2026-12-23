<script lang="ts">
  import { CaretDown } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { store, type Settings, type ProseReaderTheme } from "../../store/state.svelte";
  import { DEFAULT_NOVEL_CUSTOMIZATION, nightLook, novelLookMatches, shippedNameKey, type NovelLook } from "../../lib/reader/novelCustomization";
  import { PROSE_READER_FONTS } from "../../lib/reader/proseFonts";
  import { PROSE_READER_PALETTES, resolveProseReaderPalette } from "../../lib/reader/prosePalette";
  import { PROSE_THEME_LABEL_KEYS, readerValueLabel } from "../../lib/reader/readerLabels";
  import { panelLook, panelPatch } from "../../lib/reader/prosePanel";
  import Switch from "../ui/Switch.svelte";

  let { kind, tab, change, openSettings, reflow = false, novelText = false }: {
    kind: "novel" | "book";
    tab: string;
    /** A book that shares the Novels text settings: same rows, read from and saved to the Novels profile. */
    novelText?: boolean;
    reflow?: boolean;
    change: (patch: Partial<Settings>) => void;
    openSettings?: (presets?: boolean) => void;
  } = $props();

  const alignments = $derived([["left", $_("ui_left")], ["center", $_("reader_panel_center")], ["right", $_("reader_panel_right")], ["justify", $_("ui_justified")]] as const);
  // every registry theme, in the reader-panels mockup's order (the default Nocturne in the middle)
  const THEME_ORDER: string[] = ["sepia", "oled", "dark", "light", "nocturne", "slate", "forest", "nord", "warm"];
  const themes = (Object.keys(PROSE_READER_PALETTES) as ProseReaderTheme[])
    .sort((a, b) => THEME_ORDER.indexOf(a) - THEME_ORDER.indexOf(b));
  const profile = $derived(novelText ? "novel" : kind);
  const look = $derived(panelLook(profile, store.settings));
  const fontName = $derived(PROSE_READER_FONTS.find(([value]) => value === look.proseReaderFontFamily)?.[1] ?? look.proseReaderFontFamily.split(",")[0]);
  const palette = $derived(resolveProseReaderPalette(look.proseReaderTheme, look.proseReaderTextColor, look.proseReaderBackgroundColor));
  const styles = $derived(store.settings.novelCustomization ?? DEFAULT_NOVEL_CUSTOMIZATION);
  const current = $derived(styles.presets.find(p => p.id === styles.activePreset && novelLookMatches(p.look, look))
    ?? styles.presets.find(p => novelLookMatches(p.look, look)));
  function presetName(preset: { id: string; name: string }): string {
    const key = shippedNameKey(preset);
    return key ? $_(key) : preset.name;
  }
  let colors = $state(false);
  let naming = $state(false);
  let name = $state("");

  function edit(patch: Partial<NovelLook>) {
    change(panelPatch(profile, patch));
  }

  function chooseStyle(select: HTMLSelectElement) {
    const value = select.value;
    select.value = current?.id ?? "";
    naming = value === ":save";
    if (value === ":manage") return openSettings?.(true);
    const preset = styles.presets.find(p => p.id === value);
    if (preset) change({
      ...panelPatch(profile, { ...nightLook, ...preset.look }),
      ...(profile === "novel" && { novelCustomization: { ...styles, activePreset: preset.id } }),
    });
  }

  function saveStyle(event: SubmitEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    const preset = { id: crypto.randomUUID(), name: name.trim(), look: $state.snapshot(look) };
    change({ novelCustomization: {
      ...styles, presets: [...styles.presets, preset],
      activePreset: profile === "novel" ? preset.id : styles.activePreset,
    } });
    naming = false;
    name = "";
  }
</script>

{#snippet num(label: string, value: number, min: number, max: number, step: number, format: string, set: (n: number) => void, disabled = false)}
  {@const next = (delta: number) => set(Math.max(min, Math.min(max, Math.round((value + delta) * 100) / 100)))}
  <div class="rp-num">
    <button type="button" aria-label={label + " −"} disabled={disabled || value <= min} onclick={() => next(-step)}>−</button>
    <b>{format}</b>
    <button type="button" aria-label={label + " +"} disabled={disabled || value >= max} onclick={() => next(step)}>+</button>
  </div>
{/snippet}

{#snippet stepper(label: string, value: number, min: number, max: number, step: number, format: string, set: (n: number) => void, hint = "", disabled = false)}
  <div class="rp-row" class:is-disabled={disabled} title={hint || undefined}>
    <span class="rp-k">{label}</span>
    {@render num(label, value, min, max, step, format, set, disabled)}
  </div>
{/snippet}

<div class="rp-panel">
  {#if kind === "book" && tab === "layout"}
    <!-- how the EPUB flows, as two pictures (reader-panels mockup, Layout tab) -->
    <div class="rp-tiles" role="group" aria-label={$_("ui_flow")}>
      {#each ["paginated", "scrolled"] as const as flow (flow)}
        {@const on = store.settings.bookReaderFlow === flow}
        <button type="button" class="rp-tile" class:on aria-pressed={on} onclick={() => change({ bookReaderFlow: flow })}>
          <svg viewBox="0 0 32 26" fill="none" aria-hidden="true">
            {#if flow === "paginated"}
              <rect x="2.5" y="3" width="12.5" height="20" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3" /><rect x="17" y="3" width="12.5" height="20" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3" /><path d="M6 8.5h5.5M6 12h5.5M6 15.5h4M20.5 8.5H26M20.5 12H26M20.5 15.5h4" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" opacity="0.6" />
            {:else}
              <rect x="8.5" y="1" width="15" height="24" rx="1.8" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.3" /><path d="M12 6.5h8M12 10h8M12 13.5h8M12 17h6M12 20.5h7" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" opacity="0.65" />
            {/if}
          </svg>
          <span>
            <span class="lbl">{flow === "paginated" ? $_("bookDetail_page") : $_("ui_scroll")}</span>
            <span class="sub">{flow === "paginated" ? $_("reader_panel_turnPages") : $_("ui_continuous")}</span>
          </span>
        </button>
      {/each}
    </div>
  {/if}
  {#if tab === "text"}
    <div class="rp-row">
      <span class="rp-k">{$_("ui_style")}</span>
      <label class="rp-pick">
        <span class="v">{current ? presetName(current) : $_("reader_panel_custom")}</span><CaretDown size={12} />
        <select aria-label={$_("ui_style")} value={current?.id ?? ""} onchange={e => chooseStyle(e.currentTarget)}>
          <option value="" disabled>{$_("reader_panel_custom")}</option>
          {#each styles.presets as preset (preset.id)}
            <option value={preset.id}>{presetName(preset)}</option>
          {/each}
          <option value=":save">{$_("reader_panel_saveStyle")}</option>
          {#if openSettings}<option value=":manage">{$_("reader_panel_manageStyles")}</option>{/if}
        </select>
      </label>
    </div>
    {#if naming}
      <form class="rp-row" onsubmit={saveStyle}>
        <input bind:value={name} maxlength="80" placeholder={$_("reader_panel_styleName")} aria-label={$_("reader_panel_styleName")} />
        <button type="submit" class="rp-link" disabled={!name.trim()}>{$_("ui_save")}</button>
        <button type="button" class="rp-link" onclick={() => naming = false}>{$_("ui_cancel")}</button>
      </form>
    {/if}
    <div class="rp-thset">
      <div class="rp-themes">
        {#each themes as theme (theme)}
          {@const sample = theme === "nocturne" ? resolveProseReaderPalette(theme, look.proseReaderTextColor, look.proseReaderBackgroundColor) : PROSE_READER_PALETTES[theme]}
          {@const label = readerValueLabel(PROSE_THEME_LABEL_KEYS, theme, $_)}
          <button type="button" class="rp-th" class:on={look.proseReaderTheme === theme}
            style:background={sample.bg} style:color={sample.text} aria-pressed={look.proseReaderTheme === theme}
            title={label} aria-label={label} onclick={() => edit({ proseReaderTheme: theme })}>Aa</button>
        {/each}
      </div>
      <div class="rp-thline">
        <b>{readerValueLabel(PROSE_THEME_LABEL_KEYS, look.proseReaderTheme, $_)}</b>
        <button type="button" class="rp-link" aria-expanded={colors} onclick={() => colors = !colors}>{$_("reader_panel_customColors")}</button>
      </div>
      {#if colors}
        <label class="rp-row"><span class="rp-k">{$_("reader_panel_textColor")}</span>
          <input type="color" value={palette.text} onchange={e => edit({ proseReaderTheme: "nocturne", proseReaderBackgroundColor: palette.surface, proseReaderTextColor: e.currentTarget.value })} />
        </label>
        <label class="rp-row"><span class="rp-k">{$_("reader_panel_paperColor")}</span>
          <input type="color" value={palette.surface} onchange={e => edit({ proseReaderTheme: "nocturne", proseReaderTextColor: palette.text, proseReaderBackgroundColor: e.currentTarget.value })} />
        </label>
      {/if}
    </div>
    <div class="rp-rows">
      <!-- the font in its own face at the left, the size at the right: one row, no labels -->
      <div class="rp-row rp-type">
        <label class="rp-pick" title={$_("reader_panel_font")}>
          <span class="v" style:font-family={look.proseReaderFontFamily}>{fontName}</span>
          <CaretDown size={12} />
          <select value={look.proseReaderFontFamily} aria-label={$_("reader_panel_font")} onchange={e => edit({ proseReaderFontFamily: e.currentTarget.value })}>
            {#each PROSE_READER_FONTS as [value, label] (value)}<option {value}>{label}</option>{/each}
          </select>
        </label>
        {@render num($_("reader_panel_size"), look.proseReaderFontSize, 12, 32, 1, String(look.proseReaderFontSize), n => edit({ proseReaderFontSize: n }))}
      </div>
      {@render stepper($_("reader_panel_lineHeight"), look.proseReaderLineHeight, 1.2, 2.4, 0.05, String(look.proseReaderLineHeight), n => edit({ proseReaderLineHeight: n }))}
      {@render stepper($_("reader_panel_paragraphs"), look.proseReaderParagraphSpacing, 0, 3, 0.1, look.proseReaderParagraphSpacing + " em", n => edit({ proseReaderParagraphSpacing: n }), $_("reader_panel_paragraphsHint"))}
    </div>
  {/if}
  {#if kind === "novel" || tab === "layout" || reflow}
    <div class="rp-rows">
      <div class="rp-row rp-row--stack">
        <span class="rp-k">{$_("ui_align")}</span>
        <div class="rp-seg">
          {#each alignments as [value, label] (value)}
            <button type="button" class:on={look.proseReaderTextAlign === value} aria-pressed={look.proseReaderTextAlign === value} onclick={() => edit({ proseReaderTextAlign: value })}>{label}</button>
          {/each}
        </div>
      </div>
      <div class="rp-wd">
        {@render stepper($_("ui_width"), look.proseReaderContentWidth, 520, 1600, 40, look.proseReaderContentWidth + " px", n => edit({ proseReaderContentWidth: n }), "", look.proseReaderFullWidth)}
        <button type="button" class="rp-link" class:on={look.proseReaderFullWidth} aria-pressed={look.proseReaderFullWidth} onclick={() => edit({ proseReaderFullWidth: !look.proseReaderFullWidth })}>{$_("ui_full")}</button>
      </div>
      {@render stepper($_("reader_panel_margins"), look.proseReaderMargin ?? 70, 0, 120, 5, (look.proseReaderMargin ?? 70) + " px", n => edit({ proseReaderMargin: n }), $_("reader_panel_marginsHint"))}
      <div class="rp-row" title={$_("reader_panel_indentHint")}>
        <span class="rp-k">{$_("reader_panel_indent")}</span>
        <Switch label={$_("reader_panel_indent")} checked={(look.novelFirstLineIndent ?? 0) > 0} onchange={on => edit({ novelFirstLineIndent: on ? 1.5 : 0 })} />
      </div>
    </div>
  {/if}
  {#if kind === "book" && tab === "layout"}
    <div class="rp-rows">
      <div class="rp-row"><span class="rp-k">{$_("reader_panel_bookStyles")}</span>
        <Switch label={$_("reader_panel_bookStyles")} checked={store.settings.bookStyles ?? true} onchange={bookStyles => change({ bookStyles })} />
      </div>
      {#if store.settings.bookReaderFlow === "paginated"}
        <div class="rp-row"><span class="rp-k">{$_("reader_panel_twoPages")}</span>
          <Switch label={$_("reader_panel_twoPages")} checked={store.settings.bookTwoPages ?? false} onchange={bookTwoPages => change({ bookTwoPages })} />
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .rp-wd :global(.rp-row) { flex: 1; }
  .rp-wd { display: flex; align-items: center; gap: 14px; }
  /* Four alignments do not fit beside the label in every language, so the choice always sits under it. */
  .rp-row.rp-row--stack { flex-direction: column; align-items: flex-start; justify-content: center; padding-bottom: 4px; }
  .rp-row.rp-row--stack .rp-seg { margin-left: 0; justify-content: flex-start; }
  .rp-row input:not([type="color"]) { min-width: 0; flex: 1; color: inherit; background: transparent; border: 0; }
  .rp-row input[type="color"] { width: 28px; height: 22px; border: 0; padding: 0; background: transparent; }
  option { background: var(--color-reader-panel-source); color: var(--ep-ink-1); }
</style>
