<script lang="ts">
  import { CaretLeft, CaretRight } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { resolveBookReaderSettings } from "../../lib/reader/bookReaderSettings";
  import { resolveComicReaderSettings } from "../../lib/reader/comicReaderSettings";
  import { resolveNovelReaderSettings } from "../../lib/reader/novelReaderSettings";
  import { PROSE_READER_PALETTES, resolveProseReaderPalette, type ProseReaderPalette } from "../../lib/reader/prosePalette";
  import { panelLook } from "../../lib/reader/prosePanel";
  import { READER_BRIGHTNESS_SETTING_KEY } from "../../lib/reader/readerSettingsScope";
  import type { TtsPreferences } from "../../lib/reader/ttsPreferences";
  import { store } from "../../store/state.svelte";
  import { setupCovers } from "../firstRun/setupCovers";

  type ProseLook = {
    palette: ProseReaderPalette;
    font: string;
    size: number;
    lineHeight: number;
    spacing: number;
    indent: number;
    align: string;
    width: number | "full";
  };
  type ProseExtras = { heading?: "chapter" | "book"; mark?: "dim" | "highlight" | "underline"; illustration?: number; filter?: string; tint?: typeof novel };

  let { reader, tts }: { reader: "comics" | "novels" | "books"; tts: TtsPreferences } = $props();

  const settings = $derived(store.settings);
  const comic = $derived(resolveComicReaderSettings(settings));
  const novel = $derived(resolveNovelReaderSettings(settings));
  const book = $derived(resolveBookReaderSettings(settings));

  const PAGES = [setupCovers.chainsaw, setupCovers.sololeveling, setupCovers.hunterxhunter, setupCovers.jujutsu, setupCovers.naruto, setupCovers.frieren];
  const FILTERS = { off: "grayscale(1)", gray: "grayscale(1)", invert: "grayscale(1) invert(1)", sepia: "grayscale(1) sepia(0.7)" };
  const PROSE_FILTERS = { off: "", gray: "grayscale(1)", invert: "invert(1)", sepia: "sepia(0.65)" };
  const strip = $derived(comic.requestedPageStyle === "longstrip");
  const rtl = $derived(comic.readingDirection === "rtl");
  const dimmed = (kind: "manga" | "novel" | "book") => {
    const value = settings[READER_BRIGHTNESS_SETTING_KEY[kind]] ?? 1;
    return value === 1 ? "" : `brightness(${value})`;
  };

  const novelLook = $derived.by<ProseLook>(() => {
    const look = panelLook("novel", settings);
    return {
      palette: novel.customColors
        ? resolveProseReaderPalette(look.proseReaderTheme, novel.customTextColor, novel.customBackgroundColor)
        : resolveProseReaderPalette(look.proseReaderTheme),
      font: look.proseReaderFontFamily,
      size: look.proseReaderFontSize,
      lineHeight: look.proseReaderLineHeight,
      spacing: look.proseReaderParagraphSpacing,
      indent: look.novelFirstLineIndent ?? 0,
      align: look.proseReaderTextAlign,
      width: look.proseReaderFullWidth ? "full" : look.proseReaderContentWidth,
    };
  });
  const bookLook = $derived<ProseLook>({
    palette: resolveProseReaderPalette(book.text.theme, book.text.textColor, book.text.backgroundColor),
    font: book.text.fontFamily,
    size: book.text.fontSize,
    lineHeight: book.text.lineHeight,
    spacing: book.text.paragraphSpacing,
    indent: book.text.indent ?? 0,
    align: book.text.textAlign,
    width: book.text.fullWidth ? "full" : book.text.contentWidth,
  });
  const pdfPalette = $derived(settings.pdfDarkMode ? PROSE_READER_PALETTES.dark : PROSE_READER_PALETTES.light);
  const paragraphs = $derived([$_("settings_readerPreview_text1"), $_("settings_readerPreview_text2"), $_("settings_readerPreview_text3")]);
  // the column at a card's scale: a narrower column leaves wider margins
  const sidePadding = (width: number | "full") => (width === "full" ? 9 : Math.min(34, Math.max(10, 30 - (width - 620) * 0.055)));
</script>

{#snippet prose(look: ProseLook, { heading, mark, illustration, filter = "", tint }: ProseExtras = {})}
  <div
    class="prose"
    style:background={look.palette.bg}
    style:color={look.palette.text}
    style:padding={`16px ${sidePadding(look.width)}px`}
    style:font-family={look.font}
    style:font-size={`${look.size * 0.62}px`}
    style:line-height={look.lineHeight}
    style:text-align={look.align}
    style:filter={filter || undefined}
  >
    {#if heading}
      <div class="prose__head" class:is-book={heading === "book"}>
        <span>{heading === "book" ? "IX" : $_("detail_chapterNumber", { value: 12 })}</span>
        <b>{$_("settings_readerPreview_title")}</b>
      </div>
    {/if}
    {#if illustration}<span class="prose__art" style:width={`${Math.min(100, illustration * 50)}%`}></span>{/if}
    {#each paragraphs as text, index (index)}
      <p
        class:is-dim={mark === "dim" && index !== 2}
        class:is-highlight={mark === "highlight" && index === 2}
        class:is-underline={mark === "underline" && index === 2}
        style:margin-top={`${index ? look.spacing : 0}em`}
        style:text-indent={`${look.indent}em`}
      >{text}</p>
    {/each}
    {#if tint?.customTint}
      <span class="prose__tint" style:background={tint.customTintColor} style:opacity={tint.customTintOpacity} style:mix-blend-mode={tint.customTintBlend}></span>
    {/if}
  </div>
{/snippet}

{#snippet comicPage(page: (typeof PAGES)[number], number: number)}
  <span class="page"><img class="ep-spv__comic-art" src={page.src} alt="" /><em>{number}</em></span>
{/snippet}

{#if reader === "comics"}
  <section class="block" data-preview-for="reader-pages">
    <div class="ep-spv__eyebrow">{$_("bookDetail_page")}</div>
    <div class="comic" data-paper={settings.readerBackground ?? "black"} style:--page-filter={FILTERS[settings.readerColorFilter ?? "off"]} style:filter={dimmed("manga") || undefined}>
      {#key `${comic.requestedPageStyle}-${rtl}`}
        <span
          class="window"
          class:is-strip={strip}
          class:is-double={comic.requestedPageStyle === "double"}
          class:is-fade={comic.requestedPageStyle === "fade"}
          class:is-rtl={rtl && !strip}
          style:--gap={settings.pageGap ?? true ? "8px" : "0px"}
          aria-hidden="true"
        >
          <span class="roll">
            {#each strip ? [...PAGES, ...PAGES] : PAGES as page, index (index)}
              {@render comicPage(page, (index % PAGES.length) + 1)}
            {/each}
          </span>
        </span>
      {/key}
      <div class="direction">
        {#if strip}
          {$_("settings_readerPreview_topToBottom")}
        {:else if rtl}
          <CaretLeft size={12} aria-hidden="true" />{$_("settings_reader_rightToLeft")}
        {:else}
          {$_("settings_reader_leftToRight")}<CaretRight size={12} aria-hidden="true" />
        {/if}
      </div>
    </div>
  </section>
  <section class="block" data-preview-for="reader-chapters">
    <div class="ep-spv__eyebrow">{$_("settings_readerPreview_chapterEnd")}</div>
    <div class="next">
      <div>
        <span>{strip ? $_("settings_readerPreview_belowLast") : $_("settings_readerPreview_afterLast")}</span>
        <b class="ep-trunc">{strip ? $_("settings_readerPreview_stripEnd", { current: 92, next: 93 }) : `${$_("detail_chapterNumber", { value: 93 })} · ${$_("settings_readerPreview_nextTitle")}`}</b>
      </div>
      <em class:is-on={settings.autoNextChapter}>
        {!settings.autoNextChapter ? $_("settings_readerPreview_waits") : strip ? $_("settings_readerPreview_continues") : $_("settings_readerPreview_opens")}
      </em>
    </div>
  </section>
{:else if reader === "novels"}
  <section class="block" data-preview-for="reader-appearance">
    <div class="ep-spv__eyebrow">{$_("bookDetail_page")}</div>
    {@render prose(novelLook, { heading: "chapter", filter: `${dimmed("novel")} ${PROSE_FILTERS[novel.colorFilter]}`.trim(), tint: novel })}
  </section>
  <section class="block" data-preview-for="reader-aloud">
    <div class="ep-spv__eyebrow">{$_("settings_readerPreview_aloud")}</div>
    {@render prose({ ...novelLook, size: 16, lineHeight: 1.6, spacing: 1, indent: 0, align: "left", width: "full" }, { mark: tts.mark ?? "dim" })}
  </section>
{:else}
  <section class="block" data-preview-for="reader-epub">
    <div class="ep-spv__eyebrow">EPUB</div>
    {@render prose(bookLook, { heading: (settings.bookStyles ?? true) ? "book" : "chapter", filter: dimmed("book") })}
  </section>
  <section class="block" data-preview-for="reader-pdf">
    <div class="ep-spv__eyebrow">PDF</div>
    {#if settings.pdfReflowMode}
      {@render prose({ ...bookLook, palette: pdfPalette, font: "Georgia, serif", size: 16, lineHeight: 1.6, spacing: 1, indent: 0, align: "left", width: 760 }, { heading: "chapter", illustration: settings.pdfReflowIllustrationScale ?? 1, filter: dimmed("book") })}
    {:else}
      <div class="pdf" class:is-dark={settings.pdfDarkMode} class:is-spread={book.pdfTwoPages} data-fit={book.pdfFitMode} style:filter={dimmed("book") || undefined} aria-hidden="true">
        {#each book.pdfTwoPages ? [0, 1] : [0] as sheet (sheet)}
          <div class="sheet">
            {#if sheet === 0}<b></b>{/if}
            {#each [0, 1, 2, 3, 4, 5] as line (line)}<i></i>{/each}
            <span></span>
            {#each [0, 1, 2, 3, 4] as line (line)}<i></i>{/each}
          </div>
        {/each}
      </div>
    {/if}
  </section>
{/if}

<style>
  .block { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .ep-spv__eyebrow { font-size: 12px; font-weight: 500; line-height: 16px; color: var(--ep-ink-3); }

  .prose { position: relative; max-height: 236px; overflow: hidden; border-radius: 10px; box-shadow: 0 0 0 1px var(--ep-line); mask: linear-gradient(black 80%, transparent); transition: background 300ms, color 300ms; }
  .prose p { margin: 0; overflow-wrap: anywhere; transition: opacity 300ms, background 300ms; }
  .prose p.is-dim { opacity: 0.42; }
  .prose p.is-highlight { border-radius: 3px; background: color-mix(in oklab, var(--ep-accent) 22%, transparent); box-shadow: 0 0 0 3px color-mix(in oklab, var(--ep-accent) 22%, transparent); }
  .prose p.is-underline { text-decoration: underline; text-decoration-color: var(--ep-accent); text-underline-offset: 0.2em; }
  .prose__head { display: flex; flex-direction: column; gap: 2px; margin-bottom: 1.1em; font-size: 0.78em; text-align: left; opacity: 0.6; }
  .prose__head b { font-size: 1.45em; font-weight: 500; letter-spacing: -0.01em; }
  .prose__head.is-book { align-items: center; text-align: center; font-variant: small-caps; letter-spacing: 0.12em; }
  .prose__head.is-book b { font-style: italic; font-variant: normal; letter-spacing: 0; }
  .prose__art { display: block; height: 54px; margin: 0 auto 1em; border-radius: 3px; background: linear-gradient(135deg, currentColor, transparent); opacity: 0.25; }
  .prose__tint { position: absolute; inset: 0; pointer-events: none; }

  .pdf { --sheet: 178px; display: flex; justify-content: center; gap: 2px; padding: 6px 0; }
  .pdf[data-fit="height"] { --sheet: 154px; }
  .pdf[data-fit="page"] { --sheet: 132px; }
  .pdf[data-fit="actual"] { --sheet: 220px; }
  .pdf.is-spread { --sheet: 132px; }
  .sheet { display: flex; flex: 0 1 var(--sheet); flex-direction: column; gap: 6px; min-width: 0; aspect-ratio: 0.72; padding: 18px 16px; overflow: hidden; border-radius: 3px; background: color-mix(in oklab, white 96%, black); color: color-mix(in oklab, white 25%, black); box-shadow: var(--ep-shadow-cover); transition: background 300ms, color 300ms, flex-basis 300ms; }
  .pdf.is-dark .sheet { background: color-mix(in oklab, white 11%, black); color: color-mix(in oklab, white 85%, black); }
  .sheet b { flex: none; width: 62%; height: 9px; margin-bottom: 6px; border-radius: 2px; background: currentColor; opacity: 0.75; }
  .sheet i { flex: none; height: 4px; border-radius: 2px; background: currentColor; opacity: 0.32; }
  .sheet i:nth-of-type(3n) { width: 82%; }
  .sheet span { flex: none; height: 44px; margin: 4px 0; border-radius: 2px; background: currentColor; opacity: 0.14; }

  .comic { --paper: color-mix(in oklab, black 90%, transparent); position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 30px; height: 270px; background: radial-gradient(closest-side, var(--paper), transparent) no-repeat center 42% / 100% 86%; }
  .comic[data-paper="gray"] { --paper: color-mix(in oklab, gray 60%, transparent); }
  .comic[data-paper="white"] { --paper: color-mix(in oklab, white 30%, transparent); }
  .comic[data-paper="auto"] { --paper: color-mix(in oklab, var(--ep-accent) 12%, transparent); }
  .window { --w: 118px; position: relative; display: block; width: var(--w); height: 177px; clip-path: inset(0 0 -24px); }
  .window.is-double { width: calc(var(--w) * 2); }
  .window.is-strip { --w: 124px; height: 214px; clip-path: none; overflow: hidden; mask: linear-gradient(transparent, black 18%, black 82%, transparent); }
  .roll { position: absolute; top: 0; left: 0; display: flex; animation: turn 9s cubic-bezier(0.6, 0, 0.2, 1) infinite; --step: calc(var(--w) * -1); }
  .is-double .roll { --step: calc(var(--w) * -2); }
  .is-rtl .roll { right: 0; left: auto; flex-direction: row-reverse; --step: var(--w); }
  .is-double.is-rtl .roll { --step: calc(var(--w) * 2); }
  .is-fade .roll { animation-name: fade; }
  .is-strip .roll { flex-direction: column; gap: var(--gap); animation: scroll 14s linear infinite; }
  .page { position: relative; display: block; flex: none; width: var(--w); }
  .page img { display: block; width: 100%; aspect-ratio: 2 / 3; object-fit: cover; filter: var(--page-filter) contrast(1.08) brightness(1.05); }
  .page em { position: absolute; top: calc(100% + 8px); right: 0; left: 0; font-size: 10.5px; font-style: normal; line-height: 12px; text-align: center; color: var(--ep-ink-3); font-variant-numeric: tabular-nums; }
  .is-strip .page em { display: none; }
  .direction { display: flex; align-items: center; gap: 5px; font-size: 12px; line-height: 16px; color: var(--ep-ink-3); }
  @keyframes turn { 0%, 28%, 100% { transform: none; } 33%, 61% { transform: translateX(var(--step)); } 66%, 94% { transform: translateX(calc(var(--step) * 2)); } }
  @keyframes fade { 0%, 28% { transform: none; opacity: 1; } 30.5% { transform: none; opacity: 0; } 30.6% { transform: translateX(var(--step)); opacity: 0; } 33%, 61% { transform: translateX(var(--step)); opacity: 1; } 63.5% { transform: translateX(var(--step)); opacity: 0; } 63.6% { transform: translateX(calc(var(--step) * 2)); opacity: 0; } 66%, 94% { transform: translateX(calc(var(--step) * 2)); opacity: 1; } 97% { transform: translateX(calc(var(--step) * 2)); opacity: 0; } 97.1% { transform: none; opacity: 0; } 100% { transform: none; opacity: 1; } }
  @keyframes scroll { to { transform: translateY(calc((var(--w) * 1.5 + var(--gap)) * -6)); } }

  .next { display: flex; align-items: center; gap: 12px; }
  .next > div { flex: 1; min-width: 0; }
  .next span { display: block; font-size: 12px; line-height: 16px; color: var(--ep-ink-3); }
  .next b { display: block; font-size: 13px; font-weight: 500; line-height: 18px; color: var(--ep-ink-1); }
  .next em { flex: none; font-size: 12px; font-style: normal; line-height: 16px; color: var(--ep-ink-3); }
  .next em.is-on { color: var(--ep-ok); }

  :global(html[data-epigraph-reduced-motion="true"]) .roll { animation: none; }
  @media (prefers-reduced-motion: reduce) { .roll, .is-strip .roll { animation: none; } }
</style>
