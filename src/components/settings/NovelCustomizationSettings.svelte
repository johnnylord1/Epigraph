<script lang="ts">
  import { Plus } from "phosphor-svelte";
  import { resolveProseReaderPalette } from "../../lib/reader/prosePalette";
  import { store, updateSettings } from "../../store/state.svelte";
  import {
    captureNovelLook, customizeNovelHtml, DEFAULT_NOVEL_CUSTOMIZATION, novelLookMatches, scopedNovelCss,
    type NovelCustomization, type NovelPreset, type NovelRule, type NovelSnippet,
  } from "../../lib/reader/novelCustomization";

  let { page }: { page: "presets" | "replace" | "code" } = $props();
  const config = $derived(store.settings.novelCustomization ?? DEFAULT_NOVEL_CUSTOMIZATION);
  const currentLook = $derived(captureNovelLook(store.settings));
  const palette = $derived(resolveProseReaderPalette(
    currentLook.proseReaderTheme ?? "nocturne", currentLook.proseReaderTextColor, currentLook.proseReaderBackgroundColor,
  ));
  let presetDraft = $state<{ id?: string; name: string } | null>(null);
  let ruleDraft = $state<NovelRule | null>(null);
  let draggedRule = $state<number | null>(null);
  let language = $state<NovelSnippet["language"]>("css");
  let snippetDraft = $state<NovelSnippet | null>(null);
  let codeScrollTop = $state(0);
  const codeLines = $derived((snippetDraft?.code.split("\n").length ?? 1));
  let error = $state("");
  let importCodeInput: HTMLInputElement | undefined = $state(undefined);

  export function chooseImportFile() { importCodeInput?.click(); }
  export function startPreset() { presetDraft = { name: "" }; }
  export function startRule() {
    error = "";
    ruleDraft = { id: crypto.randomUUID(), name: "", find: "", replace: "", regex: false, enabled: true };
  }
  let previewHtml = $state("");
  const css = $derived(scopedNovelCss(config.snippets, "[data-novel-settings-preview]", config.primaryCode?.css));
  let primaryScrollTop = $state(0);
  const primaryCode = $derived(config.primaryCode?.[language] ?? "");
  const primaryPlaceholder = $derived(language === "css"
    ? "/* runs on every novel chapter */\n.chapter p {\n  hyphens: auto;\n}\n.chapter h1 {\n  font-variant: small-caps;\n  letter-spacing: 0.06em;\n}"
    : "// runs on the text of each chapter\nreturn text;");
  const primaryLines = $derived((primaryCode || primaryPlaceholder).split("\n").length);
  function savePrimaryCode(code: string) {
    save({ primaryCode: { ...config.primaryCode, [language]: code } });
  }
  async function importPrimaryCode(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    const importLanguage = language;
    input.value = "";
    if (!file) return;
    if (file.size > 12_000) { error = "Choose a file under 12 KB."; return; }
    try {
      const code = await file.text();
      save({ primaryCode: { ...config.primaryCode, [importLanguage]: code } });
      error = "";
    } catch {
      error = "Could not read the selected file.";
    }
  }
  const sample = "<h1>The Salt Ledger</h1><p>The lamplighters came at dusk, one street at a time, and the harbour learned their names before it learned the ships.</p><p>Mara kept the ledger open on her knees. Every flame was a line, every line a promise she had not yet broken.</p><p>By the ninth bell the fog had found the steps, and the town went quiet in the way of towns that are listening.</p>";
  /** the CSS page shows what snippets act on: a dialogue line and a comments block the reader would keep. */
  const codeSample = "<h1>The Salt Ledger</h1><p>The lamplighters came at dusk, one street at a time, and the harbour learned their names before it learned the ships.</p><p><em>“Every flame is a line,”</em> Mara said.</p><div class=\"comments\"><b>Comments (214)</b><span>first!! thanks for the chapter</span></div>";
  /** a chapter as sources deliver it, junk included, so each rule can be seen at work. */
  const REPLACE_SAMPLE = [
    "The lamplighters came at dusk, one street at a time, and the harbour learned their names before it learned the ships.",
    "(TL note: “lamplighter” is a title here, not a job.)",
    "Mr . Hale kept the ledger open on his knees. Every flame was a line, every line a promise.",
    "Support us on patreon.com/saltledger for 5 chapters ahead!",
    "Read it first on saltledger.net",
    "By the ninth bell the fog had found the steps, and the town went quiet.",
    "Join us: discord.gg/ledger",
  ];
  const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function ruleExpression(rule: NovelCustomization["rules"][number]): RegExp | null {
    try { return new RegExp(rule.regex ? rule.find : rule.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gu"); } catch { return null; }
  }
  /** runs the rules like the reader does, but marks the work: struck = removed, green = fixed, amber = a rule that is off would catch it. */
  const rulesPreviewHtml = $derived.by(() => {
    const lines = REPLACE_SAMPLE.map((line) => {
      let plain = line;
      let marked = line;
      let caughtWhileOff = false;
      for (const rule of config.rules) {
        const expression = ruleExpression(rule);
        if (!expression || !rule.find) continue;
        const replacement = rule.regex ? rule.replace : rule.replace.split("$").join("$$");
        if (rule.enabled) {
          plain = plain.replace(expression, replacement);
          marked = marked.replace(expression, rule.replace ? `\uE000${replacement}\uE001` : "\uE002$&\uE003");
        } else if (expression.test(marked)) {
          expression.lastIndex = 0;
          if (!line.replace(expression, replacement).trim()) caughtWhileOff = true;
          else marked = marked.replace(expression, "\uE004$&\uE005");
        }
      }
      if (!plain.trim()) return `<p class="is-cut">${escapeHtml(line)}</p>`;
      if (caughtWhileOff && plain === line) return `<p class="is-left">${escapeHtml(line)}</p>`;
      return `<p>${escapeHtml(marked).replace(/\uE000/g, "<ins>").replace(/\uE001/g, "</ins>").replace(/\uE002/g, "<del>").replace(/\uE003/g, "</del>").replace(/\uE004/g, "<mark>").replace(/\uE005/g, "</mark>")}</p>`;
    });
    return `<h1>The Salt Ledger</h1>${lines.join("")}`;
  });
  const THEME_NAMES: Record<string, string> = { nocturne: "Nocturne", light: "Light", sepia: "Sepia", dark: "Dark", oled: "OLED", paper: "Paper", contrast: "High contrast" };
  function titleCase(value: string): string { return value ? value[0].toUpperCase() + value.slice(1) : value; }
  /** "Nocturne · Georgia 18 · 1.75 · Left · 760 px": what a preset keeps, in the words of the reader controls. */
  function presetMeta(look: Record<string, unknown>): string {
    const theme = String(look.proseReaderTheme ?? "nocturne");
    const font = String(look.proseReaderFontFamily ?? "Georgia").split(",")[0].replace(/["']/g, "").trim();
    const align = String(look.proseReaderTextAlign ?? "left");
    const width = Number(look.proseReaderContentWidth ?? 760);
    return [THEME_NAMES[theme] ?? titleCase(theme), `${font} ${look.proseReaderFontSize ?? 18}`, Number(look.proseReaderLineHeight ?? 1.7).toFixed(Number.isInteger(Number(look.proseReaderLineHeight ?? 1.7) * 10) ? 1 : 2),
      align === "justify" ? "Justified" : titleCase(align), width > 0 && width < 2000 ? `${width} px` : "full width"].join(" · ");
  }
  /** side padding of the miniature page: narrow columns sit further in, like the reader. */
  const previewPad = $derived.by(() => { const width = Number(currentLook.proseReaderContentWidth ?? 760); return width <= 640 ? 30 : width <= 800 ? 22 : width <= 950 ? 15 : 9; });

  $effect(() => {
    page;
    presetDraft = null;
    ruleDraft = null;
    snippetDraft = null;
    error = "";
  });

  $effect(() => {
    const customization = $state.snapshot(config);
    const controller = new AbortController();
    const source = page === "code" ? codeSample : sample;
    previewHtml = source;
    void customizeNovelHtml(source, customization, controller.signal).then((value) => {
      if (!controller.signal.aborted) previewHtml = value;
    });
    return () => controller.abort();
  });

  function save(patch: Partial<NovelCustomization>) {
    updateSettings({ novelCustomization: { ...config, ...patch } });
  }

  function savePreset() {
    if (!presetDraft?.name.trim()) return;
    const { id, name } = presetDraft;
    if (id) save({ presets: config.presets.map((preset) => preset.id === id ? { ...preset, name: name.trim() } : preset) });
    else {
      const key = crypto.randomUUID();
      save({ presets: [...config.presets, { id: key, name: name.trim(), look: currentLook }], activePreset: key });
    }
    presetDraft = null;
  }

  function applyPreset(preset: NovelPreset) {
    updateSettings({ ...preset.look, novelCustomization: { ...config, activePreset: preset.id } });
  }

  function saveRule() {
    if (!ruleDraft?.name.trim() || !ruleDraft.find) return;
    if (ruleDraft.regex) {
      try { new RegExp(ruleDraft.find, "gu"); }
      catch { error = "Enter a valid regular expression."; return; }
    }
    const rule = { ...ruleDraft, name: ruleDraft.name.trim() };
    save({ rules: config.rules.some((item) => item.id === rule.id)
      ? config.rules.map((item) => item.id === rule.id ? rule : item)
      : [...config.rules, rule] });
    ruleDraft = null;
    error = "";
  }

  function moveRule(index: number, step: number) {
    const rules = config.rules.slice();
    const [rule] = rules.splice(index, 1);
    rules.splice(index + step, 0, rule);
    save({ rules });
  }

  function saveSnippet() {
    if (!snippetDraft?.name.trim() || !snippetDraft.code.trim()) return;
    const snippet = { ...snippetDraft, name: snippetDraft.name.trim() };
    save({ snippets: config.snippets.some((item) => item.id === snippet.id)
      ? config.snippets.map((item) => item.id === snippet.id ? snippet : item)
      : [...config.snippets, snippet] });
    snippetDraft = null;
  }

  function newSnippet() {
    snippetDraft = { id: crypto.randomUUID(), name: "", language, code: "", enabled: false };
  }
</script>

<div class="customization" class:is-code={page === "code"}>
  {#if page === "code"}
    <div class="language-row">
      <div class="language-tabs" role="group" aria-label="Code language">
        <button class:is-selected={language === "css"} aria-pressed={language === "css"} type="button" onclick={() => { language = "css"; snippetDraft = null; primaryScrollTop = 0; }}>CSS</button>
        <button class:is-selected={language === "js"} aria-pressed={language === "js"} type="button" onclick={() => { language = "js"; snippetDraft = null; primaryScrollTop = 0; }}>JavaScript</button>
      </div>
      <input type="file" hidden bind:this={importCodeInput}
        accept={language === "css" ? ".css,text/css" : ".js,text/javascript"} onchange={importPrimaryCode} />
    </div>
  {/if}
  <div class="settings-column">
    {#if page === "presets"}
      <div class="section-heading">
        <h3>Saved <small>{config.presets.length}</small></h3>
      </div>
      <p class="preset-intro">A preset keeps the look only: theme, colors, font, size, spacing, indent, alignment and margins. Click one to use it.</p>
      {#each config.presets as preset (preset.id)}
        {@const active = config.activePreset === preset.id && novelLookMatches(preset.look, currentLook)}
        {@const colors = resolveProseReaderPalette(preset.look.proseReaderTheme ?? "nocturne", preset.look.proseReaderTextColor, preset.look.proseReaderBackgroundColor)}
        <div class="item-row preset-row" class:is-active={active}>
          <div class="item-copy">
            <span class="preset-title">
              <span class="look-sample" class:is-active={active} style:font-family={preset.look.proseReaderFontFamily}
                style:color={colors.text} style:background-color={colors.surface} aria-hidden="true">Aa</span>
              <button class="plain-action" type="button" onclick={() => applyPreset(preset)}>{preset.name}</button>
            </span>
            <small class="preset-meta">{presetMeta(preset.look)}</small>
          </div>
          {#if active}<span class="active-label">In use</span>{/if}
          <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" onclick={() => { presetDraft = { id: preset.id, name: preset.name }; }}>Rename</button>
          <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" onclick={() => save({ presets: config.presets.filter((item) => item.id !== preset.id), activePreset: config.activePreset === preset.id ? undefined : config.activePreset })}>Delete</button>
        </div>
      {:else}
        <p>No saved looks yet.</p>
      {/each}
      {#if presetDraft}
        <form class="inline-editor" onsubmit={(event) => { event.preventDefault(); savePreset(); }}>
          <label>Name <input class="settings-text-input" bind:value={presetDraft.name} required maxlength={80} /></label>
          <div class="form-actions">
            <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => (presetDraft = null)}>Cancel</button>
            <button class="n-btn n-btn--sm" type="submit">Save</button>
          </div>
        </form>
      {/if}
    {:else if page === "replace"}
      <div class="section-heading">
        <h3>Rules <small>{config.rules.filter((rule) => rule.enabled).length} of {config.rules.length} on</small></h3>
      </div>
      <p class="preset-intro">Rules run top to bottom on each chapter of every novel, before it shows. Drag to change the order.</p>
      {#each config.rules as rule, index (rule.id)}
        <div class="item-row rule-row" role="group" aria-label={rule.name} draggable="true"
          ondragstart={(event) => { draggedRule = index; event.dataTransfer?.setData("text/plain", rule.id); }}
          ondragover={(event) => { if (draggedRule !== null) event.preventDefault(); }}
          ondragend={() => (draggedRule = null)}
          ondrop={(event) => {
            event.preventDefault();
            if (draggedRule !== null && draggedRule !== index) moveRule(draggedRule, index - draggedRule);
            draggedRule = null;
          }}>
          <div class="item-copy">
            <span>{rule.name} {#if rule.builtin}<small>Built in</small>{/if}</span>
            {#if ruleDraft?.id === rule.id}
              <small class="editing">Editing</small>
            {:else}
              <small><code>{rule.find === "\u00ad" ? "U+00AD" : rule.find} → {rule.replace || "removed"}</code></small>
            {/if}
          </div>
          <small>{rule.regex ? "Regex" : "Text"}</small>
          <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" disabled={index === 0} aria-label={`Move ${rule.name} up`} onclick={() => moveRule(index, -1)}>↑</button>
          <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" disabled={index === config.rules.length - 1} aria-label={`Move ${rule.name} down`} onclick={() => moveRule(index, 1)}>↓</button>
          <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" onclick={() => { ruleDraft = { ...rule }; error = ""; }}>Edit</button>
          <button class="settings-toggle" class:is-on={rule.enabled} role="switch" type="button" aria-label={`Enable ${rule.name}`} aria-checked={rule.enabled}
            onclick={() => save({ rules: config.rules.map((item) => item.id === rule.id ? { ...item, enabled: !item.enabled } : item) })}></button>
        </div>
        {#if ruleDraft?.id === rule.id}{@render ruleEditor()}{/if}
      {/each}
      {#if ruleDraft && !config.rules.some((rule) => rule.id === ruleDraft?.id)}{@render ruleEditor()}{/if}
      <button class="n-btn n-btn--sm n-btn-ghost add-snippet" type="button" onclick={startRule}><Plus size={14} /> Add a rule…</button>
    {:else}
      <div class="primary-code">
        <h3>{language === "css" ? "Your CSS" : "Your JavaScript"} <small>{language === "css" ? "Applies after the reader's own styles" : "Receives chapter text in an isolated worker"}</small></h3>
        <div class="code-editor">
          <span class="line-gutter" aria-hidden="true"><span style:transform={`translateY(-${primaryScrollTop}px)`}>{Array.from({ length: primaryLines }, (_, index) => index + 1).join("\n")}</span></span>
          <textarea class="settings-text-input code-input" rows="8" wrap="off" spellcheck="false"
            aria-label={language === "css" ? "Your CSS" : "Your JavaScript"}
            value={primaryCode} placeholder={primaryPlaceholder} maxlength={12_000}
            oninput={(event) => savePrimaryCode(event.currentTarget.value)}
            onscroll={(event) => (primaryScrollTop = event.currentTarget.scrollTop)}></textarea>
        </div>
        {#if error}<p role="alert">{error}</p>{/if}
      </div>
      <section class="snippets">
        <div class="snippet-heading">
          <h3>Snippets <small>{config.snippets.filter((snippet) => snippet.language === language && snippet.enabled).length} on</small></h3>
          <p>Small pieces you can switch on and off without touching the code above.</p>
        </div>
        {#each config.snippets.filter((snippet) => snippet.language === language) as snippet (snippet.id)}
          <div class="item-row rule-row">
            <div class="item-copy"><span>{snippet.name}</span><small><code>{snippet.code.split("\n")[0]}</code></small></div>
            <button class="n-btn n-btn--sm n-btn-ghost quiet-row-action" type="button" onclick={() => (snippetDraft = { ...snippet })}>Edit</button>
            <button class="settings-toggle" class:is-on={snippet.enabled} type="button" role="switch" aria-label={`Enable ${snippet.name}`} aria-checked={snippet.enabled}
              onclick={() => save({ snippets: config.snippets.map((item) => item.id === snippet.id ? { ...item, enabled: !item.enabled } : item) })}></button>
          </div>
        {:else}
          <p>No snippets for this language.</p>
        {/each}
        <button class="n-btn n-btn--sm n-btn-ghost add-snippet" type="button" onclick={newSnippet}><Plus size={14} /> Add a snippet…</button>
        {#if snippetDraft}
          <form class="inline-editor" onsubmit={(event) => { event.preventDefault(); saveSnippet(); }}>
            <label>Name <input class="settings-text-input" bind:value={snippetDraft.name} required maxlength={80} /></label>
            <label>{language === "css" ? "CSS" : "JavaScript"}
              <span class="code-editor">
                <span class="line-gutter" aria-hidden="true"><span style:transform={`translateY(-${codeScrollTop}px)`}>{Array.from({ length: codeLines }, (_, index) => index + 1).join("\n")}</span></span>
                <textarea class="settings-text-input code-input" rows="9" wrap="off" spellcheck="false"
                  aria-label={language === "css" ? "CSS" : "JavaScript"} bind:value={snippetDraft.code}
                  onscroll={(event) => (codeScrollTop = event.currentTarget.scrollTop)} required maxlength={12_000}></textarea>
              </span>
            </label>
            <div class="form-actions">
              {#if config.snippets.some((item) => item.id === snippetDraft?.id)}
                <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => { save({ snippets: config.snippets.filter((item) => item.id !== snippetDraft?.id) }); snippetDraft = null; }}>Delete</button>
              {/if}
              <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => (snippetDraft = null)}>Cancel</button>
              <button class="n-btn n-btn--sm" type="submit">Save</button>
            </div>
          </form>
        {/if}
      </section>
    {/if}
  </div>

  <aside class="live-preview" aria-label="Novel customization preview">
    <small>{page === "presets" ? "Page" : page === "replace" ? "On a sample chapter" : "On a chapter"}</small>
    {#if css}<svelte:element this={"style"}>{css}</svelte:element>{/if}
    <article data-novel-settings-preview class="chapter" class:is-mini={page === "presets"} class:is-rules={page === "replace"} class:is-code={page === "code"}
      style:font-family={currentLook.proseReaderFontFamily ?? "Georgia, serif"}
      style:font-size={page === "presets" ? `${(currentLook.proseReaderFontSize ?? 18) * 0.62}px` : `${Math.max(11, Math.min((currentLook.proseReaderFontSize ?? 18) * 0.76, 21))}px`}
      style:padding-inline={page === "presets" ? `${previewPad}px` : undefined}
      style:line-height={currentLook.proseReaderLineHeight ?? 1.65}
      style:text-align={currentLook.proseReaderTextAlign ?? "left"}
      style:background-color={palette.surface}
      style:color={palette.text}
    >{@html page === "replace" ? rulesPreviewHtml : previewHtml}</article>
  </aside>
</div>

{#snippet ruleEditor()}
  {#if ruleDraft}
    <form class="inline-editor rule-editor" onsubmit={(event) => { event.preventDefault(); saveRule(); }}>
      <label>Name <input class="settings-text-input" bind:value={ruleDraft.name} required maxlength={80} /></label>
      <label>Find <input class="settings-text-input code-input" bind:value={ruleDraft.find} required maxlength={500} /></label>
      <label>Replace with <input class="settings-text-input code-input" bind:value={ruleDraft.replace} placeholder="Leave empty to remove" maxlength={500} /></label>
      <div class="check-field">
        <span>Regular expression</span>
        <button type="button" class="settings-toggle" class:is-on={ruleDraft.regex} role="switch"
          aria-label="Regular expression" aria-checked={ruleDraft.regex}
          onclick={() => { if (ruleDraft) ruleDraft.regex = !ruleDraft.regex; }}></button>
      </div>
      {#if error}<p role="alert">{error}</p>{/if}
      <div class="form-actions">
        {#if !ruleDraft.builtin && config.rules.some((item) => item.id === ruleDraft?.id)}
          <button class="n-btn n-btn--sm n-btn-ghost delete-rule" type="button" onclick={() => { save({ rules: config.rules.filter((item) => item.id !== ruleDraft?.id) }); ruleDraft = null; }}>Delete</button>
        {/if}
        <button class="n-btn n-btn--sm n-btn-ghost" type="button" onclick={() => (ruleDraft = null)}>Cancel</button>
        <button class="n-btn n-btn--sm" type="submit">Save</button>
      </div>
    </form>
  {/if}
{/snippet}

<style>
  .customization { display: grid; grid-template-columns: minmax(0, 1fr) var(--settings-preview-width); column-gap: var(--settings-preview-gap); row-gap: 28px; padding-bottom: 30px; }
  .settings-column, .primary-code, .snippets { min-width: 0; }
  .is-code .settings-column { display: grid; grid-template-columns: var(--settings-group-columns); gap: 30px var(--settings-group-gap); align-items: start; }
  h3 { font-size: 14px; margin: 0; }
  h3 small { margin-inline-start: 6px; font-weight: 400; }
  .language-row { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; }
  .language-tabs { display: flex; gap: 24px; }
  .language-tabs button { border: 0; background: none; color: var(--ep-ink-2); font: inherit; padding: 8px 0; cursor: default; }
  .language-tabs .is-selected { box-shadow: inset 0 -2px var(--ep-accent); color: var(--ep-ink-1); }
  .primary-code h3 { margin-bottom: 10px; }
  .primary-code .code-editor { background: var(--ep-hover); }
  .primary-code textarea::placeholder { color: var(--ep-ink-2); opacity: .85; }
  .snippets .item-copy small { white-space: normal; overflow-wrap: anywhere; }
  .snippet-heading p { margin: 4px 0 8px; }
  .add-snippet { margin-top: 9px; }
  .preset-intro { margin: 0 0 5px; max-width: 64ch; }
  .item-row:has(.look-sample) { min-height: 62px; }
  /* preset rows: swatch beside the name, the look described underneath (mock .set.preset) */
  .preset-row { padding: 7px 0; }
  .preset-row + .preset-row { box-shadow: inset 0 1px 0 var(--ep-line); }
  .preset-title { display: flex; align-items: center; gap: 12px; min-width: 0; font-size: 13px; font-weight: 500; }
  .preset-row:not(.is-active):hover .preset-title { color: var(--ep-ink-1); }
  .preset-meta { padding-left: 42px; }
  /* hidden actions take no room until the row is hovered or focused (beats the port-wide ghost button rule) */
  .item-row:not(:hover):not(:focus-within) .quiet-row-action.n-btn.n-btn--sm { position: absolute; }
  .preset-row .look-sample { width: 30px; height: 30px; flex: none; border-radius: 7px; font-size: 13px; box-shadow: inset 0 0 0 1px var(--ep-cover-ring); }
  .preset-row .look-sample.is-active { outline: 0; box-shadow: 0 0 0 1.5px var(--ep-accent), inset 0 0 0 1px var(--ep-cover-ring); }
  .preset-row .active-label { font-weight: 500; }
  /* the page preview is the reader in miniature: 0.62 scale, chapter header, fading out at the bottom */
  article.is-mini { padding-block: 16px; border: 0; border-radius: 10px; max-height: 236px; overflow: hidden; box-shadow: 0 0 0 1px var(--ep-line), var(--ep-shadow-cover); mask: linear-gradient(black 80%, transparent); }
  article.is-mini :global(p) { margin: 1em 0 0; }
  article.is-mini :global(h1) { margin: 0 0 1.1em; font-weight: 500; font-size: 1.13em; letter-spacing: -0.01em; }
  article.is-mini :global(h1)::before { content: "Chapter 12"; display: block; margin-bottom: 2px; font-size: 0.69em; font-weight: 400; opacity: 0.6; }
  .customization:not(.is-code) .live-preview { margin-top: 14px; }
  .quiet-row-action:not(:focus-visible) { pointer-events: none; }
  .item-row:hover .quiet-row-action, .item-row:focus-within .quiet-row-action { pointer-events: auto; }
  .quiet-row-action { opacity: 0; transition: opacity 120ms; }
  .item-row:hover .quiet-row-action, .item-row:focus-within .quiet-row-action { opacity: 1; }
  .look-sample.is-active { outline: 1px solid var(--ep-accent); }
  .section-heading, .item-row { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
  .section-heading { min-height: 40px; }
  .item-row { min-height: 47px; border-bottom: 1px solid var(--ep-edge); }
  .item-copy { flex: 1; display: grid; min-width: 0; }
  .item-copy small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .plain-action { color: inherit; background: none; border: 0; text-align: left; padding: 0; }
  .active-label { display: inline-flex; align-items: center; gap: 4px; color: var(--ep-accent); font-size: 12px; }
  .look-sample { background: var(--ep-bg); color: var(--ep-ink-1); width: 30px; height: 30px; display: grid; place-items: center; border-radius: 4px; }
  small, p { font-size: 12px; color: var(--ep-ink-3); }
  .inline-editor { display: grid; gap: 10px; padding: 10px 0 10px 12px; border-left: 1px solid var(--ep-accent); }
  .inline-editor label { display: grid; gap: 4px; }
  .rule-row .editing, .rule-editor .form-actions button[type="submit"] { color: var(--ep-accent); }
  .rule-editor { padding: 6px 0 12px 18px; border-left-color: var(--ep-line); }
  .rule-editor label, .rule-editor .check-field { display: grid; grid-template-columns: minmax(126px, 1fr) minmax(0, 5fr); gap: 10px; align-items: center; color: var(--ep-ink-3); font-size: 12px; }
  .rule-editor .settings-text-input {
    width: 100%; max-width: none; min-width: 0; padding: 0; background: transparent;
    border: 0; border-bottom: 1px solid var(--ep-line); border-radius: 0; box-shadow: none;
  }
  .rule-editor .settings-text-input:focus { border-bottom-color: var(--ep-accent); background: transparent; box-shadow: none; }
  .rule-editor .delete-rule { margin-right: auto; color: var(--color-danger); }
  .form-actions { display: flex; justify-content: flex-end; gap: 8px; }
  .code-input { font-family: var(--font-mono); }
  .code-editor { display: grid; grid-template-columns: 34px minmax(0, 1fr); background: var(--ep-bg); border: 1px solid var(--ep-edge); border-radius: 8px; overflow: hidden; }
  .code-editor:focus-within { border-color: var(--ep-accent); }
  .line-gutter { padding: 8px 7px 0 0; overflow: hidden; text-align: right; color: var(--ep-ink-3); }
  .line-gutter span { display: block; white-space: pre; }
  .line-gutter, .code-editor textarea { font: 12px/20px var(--font-mono); }
  .code-editor textarea { width: 100%; min-width: 0; max-width: none; resize: vertical; min-height: 120px; background: transparent; padding-block: 8px; border: 0; border-radius: 0; }
  .live-preview { align-self: start; position: sticky; top: 12px; }
  article { padding: 20px; margin-top: 8px; background: var(--ep-bg); border: 1px solid var(--ep-edge); border-radius: 12px; }
  article :global(p) { color: inherit; font-size: inherit; margin: 1em 0; }
  article :global(h1) { font: inherit; font-weight: 650; }
  /* rule and snippet rows: hairlines between them, hidden actions take no room (mock .set + .set) */
  .rule-row { min-height: 50px; padding: 7px 0; }
  .rule-row + .rule-row { box-shadow: inset 0 1px 0 var(--ep-line); }
  .rule-row .item-copy > span { font-weight: 500; }
  .rule-row .item-copy > span small { margin-inline-start: 4px; font-weight: 400; color: var(--ep-ink-3); }
  .add-snippet { color: var(--ep-ink-3); }
  /* the sample chapters of the replace and CSS pages: small fixed type, the chapter title quiet */
  article.is-rules, article.is-code { border: 0; border-radius: 10px; box-shadow: 0 0 0 1px var(--ep-line), var(--ep-shadow-cover); }
  article.is-rules { padding: 16px 20px; font-size: 11.5px !important; line-height: 1.65 !important; }
  article.is-code { padding: 18px 22px; font-size: 12px !important; line-height: 1.7 !important; text-align: left !important; }
  article.is-rules :global(p) { margin: 0.7em 0 0; }
  article.is-code :global(p) { margin: 0.8em 0 0; }
  article.is-rules :global(h1), article.is-code :global(h1) { margin: 0; font-size: 1.13em; font-weight: 500; letter-spacing: -0.01em; opacity: 0.6; }
  article.is-rules :global(p.is-cut) { text-decoration: line-through; text-decoration-color: var(--ep-danger); opacity: 0.38; }
  article.is-rules :global(p.is-left), article.is-rules :global(mark) { background: none; color: var(--ep-warn); }
  article.is-rules :global(ins) { text-decoration: none; background: color-mix(in oklch, var(--ep-ok) 20%, transparent); border-radius: 2px; box-shadow: 0 0 0 2px color-mix(in oklch, var(--ep-ok) 20%, transparent); }
  article.is-rules :global(del) { text-decoration-color: var(--ep-danger); opacity: 0.38; }
  article.is-code :global(.comments) { display: grid; gap: 2px; margin-top: 14px; padding-top: 10px; box-shadow: inset 0 1px 0 var(--ep-line); font: 400 10.5px/1.5 var(--ep-font-ui, system-ui); opacity: 0.6; }
  @container settings-appearance (width < 740px) { .customization { grid-template-columns: minmax(0, 1fr); } .live-preview { position: static; } }
</style>
