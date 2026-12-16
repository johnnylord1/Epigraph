<script lang="ts">
  import { CaretDown, CaretUp, Plus, Trash } from "phosphor-svelte";
  import { currentAppLocale } from "../../lib/i18n/format";
  import { _ } from "../../lib/i18n/runtime";
  import { resolveProseReaderPalette } from "../../lib/reader/prosePalette";
  import { panelPatch } from "../../lib/reader/prosePanel";
  import { PROSE_THEME_LABEL_KEYS, readerValueLabel } from "../../lib/reader/readerLabels";
  import { store, updateSettings } from "../../store/state.svelte";
  import {
    captureNovelLook, customizeNovelHtml, DEFAULT_NOVEL_CUSTOMIZATION, novelLookMatches, scopedNovelCss,
    type NovelCustomization, type NovelLook, type NovelPreset, type NovelRule, type NovelSnippet,
  } from "../../lib/reader/novelCustomization";
  import Switch from "../ui/Switch.svelte";

  let { page }: { page: "presets" | "replace" | "code" } = $props();
  const config = $derived(store.settings.novelCustomization ?? DEFAULT_NOVEL_CUSTOMIZATION);
  const currentLook = $derived(captureNovelLook(store.settings));
  const palette = $derived(resolveProseReaderPalette(
    currentLook.proseReaderTheme ?? "nocturne", currentLook.proseReaderTextColor, currentLook.proseReaderBackgroundColor,
  ));
  let presetDraft = $state<{ id?: string; name: string } | null>(null);
  let ruleDraft = $state<NovelRule | null>(null);
  let snippetDraft = $state<NovelSnippet | null>(null);
  /** the row asking whether it should be deleted. */
  let asking = $state("");
  let draggedRule = $state<number | null>(null);
  let language = $state<NovelSnippet["language"]>("css");
  let error = $state("");
  let importCodeInput: HTMLInputElement | undefined = $state(undefined);

  export function chooseImportFile() { importCodeInput?.click(); }
  export function startPreset() { presetDraft = { name: "" }; }
  export function startRule() {
    error = "";
    ruleDraft = { id: crypto.randomUUID(), name: "", find: "", replace: "", regex: false, enabled: true };
  }

  /** what the app ships is stored in English; it reads in the app's language until someone renames it. */
  const SHIPPED_NAMES = Object.fromEntries(
    [...DEFAULT_NOVEL_CUSTOMIZATION.presets, ...DEFAULT_NOVEL_CUSTOMIZATION.rules, ...DEFAULT_NOVEL_CUSTOMIZATION.snippets].map((item) => [item.id, item.name]),
  );
  const SHIPPED_NAME_KEYS: Record<string, string> = {
    night: "settings_novelStyle_presetNight",
    paper: "settings_novelStyle_presetPaper",
    sepia: "settings_novelStyle_presetSepia",
    compact: "settings_novelStyle_presetCompact",
    "translator-notes": "settings_novelStyle_ruleNotes",
    "spaced-honorifics": "settings_novelStyle_ruleHonorifics",
    "patreon-lines": "settings_novelStyle_rulePatreon",
    "read-on-source": "settings_novelStyle_ruleSite",
    "discord-invites": "settings_novelStyle_ruleDiscord",
    "split-words": "settings_novelStyle_ruleSplit",
    "hide-comments": "settings_novelStyle_snipComments",
    "drop-cap": "settings_novelStyle_snipCap",
    "plain-dialogue": "settings_novelStyle_snipItalics",
  };
  function shownName(item: { id: string; name: string }): string {
    const key = item.name === SHIPPED_NAMES[item.id] ? SHIPPED_NAME_KEYS[item.id] : undefined;
    return key ? $_(key) : item.name;
  }
  /** a shipped name saved untouched keeps following the app's language. */
  function storedName(id: string, name: string): string {
    const key = SHIPPED_NAME_KEYS[id];
    return key && name.trim() === $_(key) ? SHIPPED_NAMES[id] : name.trim();
  }

  let previewHtml = $state("");
  const css = $derived(scopedNovelCss(config.snippets, "[data-novel-settings-preview]", config.primaryCode?.css));
  const primaryCode = $derived(config.primaryCode?.[language] ?? "");
  const primaryPlaceholder = $derived(language === "css"
    ? `/* ${$_("settings_novelStyle_cssComment")} */\n.chapter p {\n  hyphens: auto;\n}\n.chapter h1 {\n  font-variant: small-caps;\n  letter-spacing: 0.06em;\n}`
    : `// ${$_("settings_novelStyle_jsComment")}\nreturn text;`);
  const snippets = $derived(config.snippets.filter((snippet) => snippet.language === language));
  function setLanguage(next: NovelSnippet["language"]) {
    language = next;
    snippetDraft = null;
    asking = "";
  }
  function savePrimaryCode(code: string) {
    save({ primaryCode: { ...config.primaryCode, [language]: code } });
  }
  async function importPrimaryCode(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    const importLanguage = language;
    input.value = "";
    if (!file) return;
    if (file.size > 12_000) { error = $_("settings_novelStyle_fileSize"); return; }
    try {
      const code = await file.text();
      save({ primaryCode: { ...config.primaryCode, [importLanguage]: code } });
      error = "";
    } catch {
      error = $_("settings_novelStyle_fileRead");
    }
  }

  const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tag = (name: string, text: string) => `<${name}>${escapeHtml(text)}</${name}>`;
  const sample = $derived([
    tag("h1", $_("settings_readerPreview_title")), tag("p", $_("settings_readerPreview_text1")),
    tag("p", $_("settings_readerPreview_text2")), tag("p", $_("settings_readerPreview_text3")),
  ].join(""));
  /** the CSS page shows what snippets act on: a dialogue line and a comments block the reader would keep. */
  const codeSample = $derived([
    tag("h1", $_("settings_readerPreview_title")), tag("p", $_("settings_readerPreview_text1")),
    `<p>${tag("em", $_("settings_novelStyle_sampleDialogue"))} ${escapeHtml($_("settings_novelStyle_sampleSaid"))}</p>`,
    `<div class="comments">${tag("b", $_("settings_novelStyle_sampleComments"))}${tag("span", $_("settings_novelStyle_sampleComment"))}</div>`,
  ].join(""));
  /** a chapter as sources deliver it, junk included, so each rule can be seen at work: the shipped rules look for English text. */
  const REPLACE_SAMPLE = [
    "The lamplighters came at dusk, one street at a time, and the harbour learned their names before it learned the ships.",
    "(TL note: “lamplighter” is a title here, not a job.)",
    "Mr . Hale kept the ledger open on his knees. Every flame was a line, every line a promise.",
    "Support us on patreon.com/saltledger for 5 chapters ahead!",
    "Read it first on saltledger.net",
    "By the ninth bell the fog had found the steps, and the town went quiet.",
    "Join us: discord.gg/ledger",
  ];
  function ruleExpression(rule: NovelRule): RegExp | null {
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
          marked = marked.replace(expression, rule.replace ? `${replacement}` : "$&");
        } else if (expression.test(marked)) {
          expression.lastIndex = 0;
          if (!line.replace(expression, replacement).trim()) caughtWhileOff = true;
          else marked = marked.replace(expression, "$&");
        }
      }
      if (!plain.trim()) return `<p class="is-cut">${escapeHtml(line)}</p>`;
      if (caughtWhileOff && plain === line) return `<p class="is-left">${escapeHtml(line)}</p>`;
      return `<p>${escapeHtml(marked).replace(//g, "<ins>").replace(//g, "</ins>").replace(//g, "<del>").replace(//g, "</del>").replace(//g, "<mark>").replace(//g, "</mark>")}</p>`;
    });
    return `<h1>The Salt Ledger</h1>${lines.join("")}`;
  });

  /** "Nocturne · Georgia 18 · 1.75 · Left · 760 px": what a preset keeps, in the words of the reader controls. */
  function presetMeta(look: NovelLook): string {
    const font = (look.proseReaderFontFamily ?? "Georgia").split(",")[0].replace(/["']/g, "").trim();
    const align = look.proseReaderTextAlign ?? "left";
    return [
      readerValueLabel(PROSE_THEME_LABEL_KEYS, look.proseReaderTheme ?? "nocturne", $_),
      `${font} ${look.proseReaderFontSize ?? 18}`,
      new Intl.NumberFormat(currentAppLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(look.proseReaderLineHeight ?? 1.7),
      align === "justify" ? $_("ui_justified") : align === "center" ? $_("reader_panel_center") : align === "right" ? $_("reader_panel_right") : $_("ui_left"),
      look.proseReaderFullWidth ? $_("settings_readerPane_fullWidth") : `${look.proseReaderContentWidth ?? 760} px`,
    ].join(" · ");
  }
  /** side padding of the miniature page: narrow columns sit further in, like the reader. */
  const previewPad = $derived.by(() => {
    if (currentLook.proseReaderFullWidth) return 9;
    const width = currentLook.proseReaderContentWidth ?? 760;
    return width <= 640 ? 30 : width <= 800 ? 22 : width <= 950 ? 15 : 9;
  });

  $effect(() => {
    void page;
    presetDraft = null;
    ruleDraft = null;
    snippetDraft = null;
    asking = "";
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
    if (id) save({ presets: config.presets.map((preset) => preset.id === id ? { ...preset, name: storedName(id, name) } : preset) });
    else {
      const key = crypto.randomUUID();
      save({ presets: [...config.presets, { id: key, name: name.trim(), look: currentLook }], activePreset: key });
    }
    presetDraft = null;
  }

  function applyPreset(preset: NovelPreset) {
    updateSettings({ ...panelPatch("novel", preset.look), novelCustomization: { ...config, activePreset: preset.id } });
  }

  function deletePreset(id: string) {
    save({ presets: config.presets.filter((item) => item.id !== id), activePreset: config.activePreset === id ? undefined : config.activePreset });
    if (presetDraft?.id === id) presetDraft = null;
  }

  function saveRule() {
    if (!ruleDraft?.name.trim() || !ruleDraft.find) return;
    if (ruleDraft.regex) {
      try { new RegExp(ruleDraft.find, "gu"); }
      catch { error = $_("settings_novelStyle_regexInvalid"); return; }
    }
    const rule = { ...ruleDraft, name: storedName(ruleDraft.id, ruleDraft.name) };
    save({ rules: config.rules.some((item) => item.id === rule.id)
      ? config.rules.map((item) => item.id === rule.id ? rule : item)
      : [...config.rules, rule] });
    closeRule();
  }
  function closeRule() {
    ruleDraft = null;
    asking = "";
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
    const snippet = { ...snippetDraft, name: storedName(snippetDraft.id, snippetDraft.name) };
    save({ snippets: config.snippets.some((item) => item.id === snippet.id)
      ? config.snippets.map((item) => item.id === snippet.id ? snippet : item)
      : [...config.snippets, snippet] });
    snippetDraft = null;
  }
  function newSnippet() {
    snippetDraft = { id: crypto.randomUUID(), name: "", language, code: "", enabled: false };
  }
  function deleteSnippet(id: string) {
    save({ snippets: config.snippets.filter((item) => item.id !== id) });
    if (snippetDraft?.id === id) snippetDraft = null;
  }

  /** Escape closes what is open in the row first; only then does it leave the page. */
  function closeOnEscape(event: KeyboardEvent, close: () => void) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }
  function focusSelf(node: HTMLElement) { node.focus(); }
</script>

<div class="customization" class:is-code={page === "code"}>
  {#if page === "code"}
    <div class="tabs" role="group" aria-label={$_("settings_novelStyle_language")}>
      <button class:is-on={language === "css"} aria-pressed={language === "css"} type="button" onclick={() => setLanguage("css")}>CSS</button>
      <button class:is-on={language === "js"} aria-pressed={language === "js"} type="button" onclick={() => setLanguage("js")}>JavaScript</button>
    </div>
    <input type="file" hidden bind:this={importCodeInput}
      accept={language === "css" ? ".css,text/css" : ".js,text/javascript"} onchange={importPrimaryCode} />
  {/if}
  <div class="settings-column">
    {#if page === "presets"}
      <section class="grp">
        <h3>{$_("settings_novelStyle_saved")} <span class="meta">{config.presets.length}</span></h3>
        <p class="intro">{$_("settings_novelStyle_savedIntro")}</p>
        {#each config.presets as preset (preset.id)}
          {@const active = config.activePreset === preset.id && novelLookMatches(preset.look, currentLook)}
          {@const colors = resolveProseReaderPalette(preset.look.proseReaderTheme ?? "nocturne", preset.look.proseReaderTextColor, preset.look.proseReaderBackgroundColor)}
          <div class="row" class:is-active={active}>
            <button class="preset" type="button" aria-label={shownName(preset)} onclick={() => applyPreset(preset)}>
              <span class="look" style:font-family={preset.look.proseReaderFontFamily}
                style:color={colors.text} style:background-color={colors.surface} aria-hidden="true">Aa</span>
              <span class="name">{shownName(preset)}</span>
              <span class="detail">{presetMeta(preset.look)}</span>
            </button>
            {#if asking === preset.id}{@render ask(() => deletePreset(preset.id))}{:else}
              <div class="controls">
                <div class="acts">
                  {#if !active}<button class="ep-link ep-link--accent" type="button" onclick={() => applyPreset(preset)}>{$_("settings_novelStyle_apply")}</button>{/if}
                  <button class="ep-link" type="button" onclick={() => { presetDraft = { id: preset.id, name: shownName(preset) }; }}>{$_("ui_rename")}</button>
                  <button class="ep-ib ep-ib--sm" type="button" aria-label={$_("common_delete")} title={$_("common_delete")} onclick={() => (asking = preset.id)}><Trash size={14} aria-hidden="true" /></button>
                </div>
                {#if active}<span class="in-use">{$_("settings_novelStyle_inUse")}</span>{/if}
              </div>
            {/if}
          </div>
          {#if presetDraft?.id === preset.id}{@render presetEditor()}{/if}
        {:else}
          <p class="empty">{$_("settings_novelStyle_none")}</p>
        {/each}
        {#if presetDraft && !presetDraft.id}{@render presetEditor()}{/if}
      </section>
    {:else if page === "replace"}
      <section class="grp">
        <h3>{$_("settings_novelStyle_rules")} <span class="meta">{$_("settings_readerPane_replaceCount", { on: config.rules.filter((rule) => rule.enabled).length, total: config.rules.length })}</span></h3>
        <p class="intro">{$_("settings_novelStyle_rulesIntro")}</p>
        {#each config.rules as rule, index (rule.id)}
          {@const name = shownName(rule)}
          {@const open = ruleDraft?.id === rule.id}
          <div class="row" class:is-off={!rule.enabled} role="group" aria-label={name} draggable={!open}
            ondragstart={(event) => { draggedRule = index; event.dataTransfer?.setData("text/plain", rule.id); }}
            ondragover={(event) => { if (draggedRule !== null) event.preventDefault(); }}
            ondragend={() => (draggedRule = null)}
            ondrop={(event) => {
              event.preventDefault();
              if (draggedRule !== null && draggedRule !== index) moveRule(draggedRule, index - draggedRule);
              draggedRule = null;
            }}>
            <div class="copy">
              <span class="name">{name}{#if rule.builtin}<small>{$_("settings_novelStyle_builtIn")}</small>{/if}</span>
              {#if open}
                <span class="detail is-open">{$_("settings_novelStyle_editing")}</span>
              {:else}
                <span class="detail"><code>{rule.find === "­" ? "U+00AD" : rule.find}</code><span class="to">→ {#if rule.replace}<code>{rule.replace}</code>{:else}{$_("settings_novelStyle_removed")}{/if}</span></span>
              {/if}
            </div>
            <div class="controls">
              <div class="acts">
                <button class="ep-ib ep-ib--sm" type="button" disabled={index === 0} aria-label={$_("settings_novelStyle_moveUp", { name })} onclick={() => moveRule(index, -1)}><CaretUp size={13} aria-hidden="true" /></button>
                <button class="ep-ib ep-ib--sm" type="button" disabled={index === config.rules.length - 1} aria-label={$_("settings_novelStyle_moveDown", { name })} onclick={() => moveRule(index, 1)}><CaretDown size={13} aria-hidden="true" /></button>
                <button class="ep-link" type="button" onclick={() => { closeRule(); ruleDraft = { ...rule, name }; }}>{$_("ui_edit")}</button>
              </div>
              <span class="kind">{rule.regex ? $_("settings_novelStyle_kindRegex") : $_("ui_text")}</span>
              <Switch checked={rule.enabled} label={$_("settings_novelStyle_enable", { name })}
                onchange={(enabled) => save({ rules: config.rules.map((item) => item.id === rule.id ? { ...item, enabled } : item) })} />
            </div>
          </div>
          {#if open}{@render ruleEditor()}{/if}
        {/each}
        {#if ruleDraft && !config.rules.some((rule) => rule.id === ruleDraft?.id)}{@render ruleEditor()}{/if}
        <button class="add" type="button" onclick={startRule}><Plus size={15} aria-hidden="true" />{$_("settings_novelStyle_addRuleRow")}</button>
      </section>
    {:else}
      <section class="grp primary-code">
        <h3>{language === "css" ? $_("settings_novelStyle_yourCss") : $_("settings_novelStyle_yourJs")} <span class="meta">{language === "css" ? $_("settings_novelStyle_cssMeta") : $_("settings_novelStyle_jsMeta")}</span></h3>
        {#key language}
          {@render editor(primaryCode, savePrimaryCode, language === "css" ? $_("settings_novelStyle_yourCss") : $_("settings_novelStyle_yourJs"), primaryPlaceholder)}
        {/key}
        {#if error}<p class="error" role="alert">{error}</p>{/if}
      </section>
      <section class="grp snippets">
        <h3>{$_("settings_novelStyle_snippets")} <span class="meta">{$_("settings_novelStyle_snippetsOn", { count: snippets.filter((snippet) => snippet.enabled).length })}</span></h3>
        <p class="intro">{$_("settings_novelStyle_snippetsIntro")}</p>
        {#each snippets as snippet (snippet.id)}
          {@const name = shownName(snippet)}
          <div class="row">
            <div class="copy"><span class="name">{name}</span><span class="detail"><code>{snippet.code.split("\n")[0]}</code></span></div>
            {#if asking === snippet.id}{@render ask(() => deleteSnippet(snippet.id))}{:else}
              <div class="controls">
                <div class="acts">
                  <button class="ep-link" type="button" onclick={() => (snippetDraft = { ...snippet, name })}>{$_("ui_edit")}</button>
                  <button class="ep-ib ep-ib--sm" type="button" aria-label={$_("common_delete")} title={$_("common_delete")} onclick={() => (asking = snippet.id)}><Trash size={14} aria-hidden="true" /></button>
                </div>
                <Switch checked={snippet.enabled} label={$_("settings_novelStyle_enable", { name })}
                  onchange={(enabled) => save({ snippets: config.snippets.map((item) => item.id === snippet.id ? { ...item, enabled } : item) })} />
              </div>
            {/if}
          </div>
          {#if snippetDraft?.id === snippet.id}{@render snippetEditor()}{/if}
        {:else}
          <p class="empty">{$_("settings_novelStyle_snippetsNone")}</p>
        {/each}
        {#if snippetDraft && !config.snippets.some((item) => item.id === snippetDraft?.id)}{@render snippetEditor()}{/if}
        <button class="add" type="button" onclick={newSnippet}><Plus size={15} aria-hidden="true" />{$_("settings_novelStyle_addSnippetRow")}</button>
      </section>
    {/if}
  </div>

  <aside class="live-preview" aria-label={$_("settings_novelStyle_preview")}>
    <div class="eyebrow">{page === "presets" ? $_("bookDetail_page") : page === "replace" ? $_("settings_novelStyle_onSample") : $_("settings_novelStyle_onChapter")}</div>
    {#if css}<svelte:element this={"style"}>{css}</svelte:element>{/if}
    <article data-novel-settings-preview class="chapter" class:is-mini={page === "presets"} class:is-rules={page === "replace"} class:is-code={page === "code"}
      style:--chapter={JSON.stringify($_("detail_chapterNumber", { value: 12 }))}
      style:font-family={currentLook.proseReaderFontFamily ?? "Georgia, serif"}
      style:font-size={page === "presets" ? `${(currentLook.proseReaderFontSize ?? 18) * 0.62}px` : undefined}
      style:padding-inline={page === "presets" ? `${previewPad}px` : undefined}
      style:line-height={page === "presets" ? currentLook.proseReaderLineHeight ?? 1.65 : undefined}
      style:text-align={page === "presets" ? currentLook.proseReaderTextAlign ?? "left" : undefined}
      style:background-color={palette.surface}
      style:color={palette.text}
    >{@html page === "replace" ? rulesPreviewHtml : previewHtml}</article>
  </aside>
</div>

{#snippet ask(remove: () => void)}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="ask" onkeydown={(event) => closeOnEscape(event, () => (asking = ""))}>
    <span>{$_("settings_novelStyle_deleteAsk")}</span>
    <button class="ep-link ep-link--danger" type="button" onclick={() => { remove(); asking = ""; }}>{$_("common_delete")}</button>
    <button class="ep-link" type="button" {@attach focusSelf} onclick={() => (asking = "")}>{$_("ui_cancel")}</button>
  </div>
{/snippet}

{#snippet editor(code: string, oncode: (code: string) => void, label: string, placeholder: string)}
  <div class="code">
    <span class="gutter" aria-hidden="true">{(code || placeholder).split("\n").map((_line, index) => index + 1).join("\n")}</span>
    <textarea wrap="off" spellcheck="false" aria-label={label} value={code} {placeholder} maxlength={12_000}
      rows={(code || placeholder).split("\n").length} oninput={(event) => oncode(event.currentTarget.value)}></textarea>
  </div>
{/snippet}

{#snippet presetEditor()}
  {#if presetDraft}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <form class="edit" onsubmit={(event) => { event.preventDefault(); savePreset(); }} onkeydown={(event) => closeOnEscape(event, () => (presetDraft = null))}>
      <label>{$_("settings_novelStyle_name")}<input bind:value={presetDraft.name} {@attach focusSelf} required maxlength={80} /></label>
      <div class="edit__acts">
        <button class="ep-link is-end" type="button" onclick={() => (presetDraft = null)}>{$_("ui_cancel")}</button>
        <button class="ep-link ep-link--accent" type="submit">{$_("common_save")}</button>
      </div>
    </form>
  {/if}
{/snippet}

{#snippet snippetEditor()}
  {#if snippetDraft}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <form class="edit" onsubmit={(event) => { event.preventDefault(); saveSnippet(); }} onkeydown={(event) => closeOnEscape(event, () => (snippetDraft = null))}>
      <label>{$_("settings_novelStyle_name")}<input bind:value={snippetDraft.name} {@attach focusSelf} required maxlength={80} /></label>
      {@render editor(snippetDraft.code, (code) => { if (snippetDraft) snippetDraft.code = code; }, language === "css" ? "CSS" : "JavaScript", "")}
      <div class="edit__acts">
        <button class="ep-link is-end" type="button" onclick={() => (snippetDraft = null)}>{$_("ui_cancel")}</button>
        <button class="ep-link ep-link--accent" type="submit">{$_("common_save")}</button>
      </div>
    </form>
  {/if}
{/snippet}

{#snippet ruleEditor()}
  {#if ruleDraft}
    {@const draft = ruleDraft}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <form class="edit" onsubmit={(event) => { event.preventDefault(); saveRule(); }} onkeydown={(event) => closeOnEscape(event, closeRule)}>
      <label>{$_("settings_novelStyle_name")}<input bind:value={ruleDraft.name} {@attach focusSelf} required maxlength={80} /></label>
      <label>{$_("settings_novelStyle_find")}<input class="mono" bind:value={ruleDraft.find} spellcheck="false" required maxlength={500} /></label>
      <label>{$_("settings_novelStyle_replaceWith")}<input class:mono={ruleDraft.replace} bind:value={ruleDraft.replace} spellcheck="false" placeholder={$_("settings_novelStyle_replaceEmpty")} maxlength={500} /></label>
      <div class="field">{$_("settings_novelStyle_regex")}
        <Switch checked={ruleDraft.regex} label={$_("settings_novelStyle_regex")} onchange={(regex) => { if (ruleDraft) ruleDraft.regex = regex; }} />
      </div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="edit__acts">
        {#if asking === draft.id}
          {@render ask(() => { save({ rules: config.rules.filter((item) => item.id !== draft.id) }); closeRule(); })}
        {:else}
          {#if !draft.builtin && config.rules.some((item) => item.id === draft.id)}
            <button class="ep-link ep-link--danger" type="button" onclick={() => (asking = draft.id)}>{$_("common_delete")}</button>
          {/if}
          <button class="ep-link is-end" type="button" onclick={closeRule}>{$_("ui_cancel")}</button>
          <button class="ep-link ep-link--accent" type="submit">{$_("common_save")}</button>
        {/if}
      </div>
    </form>
  {/if}
{/snippet}

<style>
  .customization { display: grid; grid-template-columns: minmax(0, 1fr) var(--settings-preview-width); column-gap: var(--settings-preview-gap); align-items: start; padding-bottom: 32px; font: 400 13px/18px var(--ep-font-ui); color: var(--ep-ink-1); }
  .settings-column { min-width: 0; }
  .is-code .settings-column { display: grid; grid-template-columns: var(--settings-group-columns); gap: 8px var(--settings-group-gap); align-items: start; }

  .tabs { grid-column: 1 / -1; display: flex; gap: 22px; margin-bottom: 10px; }
  .tabs button { position: relative; height: 28px; padding: 0; border: 0; background: none; font: 500 13px/18px var(--ep-font-ui); color: var(--ep-ink-2); cursor: default; transition: color 150ms; }
  .tabs button:hover, .tabs .is-on { color: var(--ep-ink-1); }
  .tabs .is-on::after { content: ""; position: absolute; bottom: 1px; left: 50%; width: 16px; height: 2px; margin-left: -8px; border-radius: var(--radius-full); background: var(--ep-accent); }

  .grp { min-width: 0; padding-top: 14px; }
  .is-code .grp { padding-top: 22px; }
  h3 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 2px; font: 600 14px/20px var(--ep-font-ui); color: var(--ep-ink-1); }
  .meta { font: 400 12px/16px var(--ep-font-ui); color: var(--ep-ink-3); }
  .intro, .empty, .error { max-width: 62ch; margin: 2px 0 4px; font-size: 12px; line-height: 17px; color: var(--ep-ink-3); }
  .empty { padding: 12px 0; }
  .error { color: var(--ep-danger); }

  .row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 24px; min-height: 50px; padding: 7px 0; }
  .row + .row, .edit + .row { box-shadow: inset 0 1px 0 var(--ep-line); }
  .copy, .preset { display: grid; gap: 2px; min-width: 0; }
  .name { font-weight: 500; }
  .name small { margin-inline-start: 8px; font-size: 11px; font-weight: 400; color: var(--ep-ink-3); }
  .is-off .name { color: var(--ep-ink-2); }
  .detail { display: flex; gap: 8px; align-items: baseline; min-width: 0; font-size: 12px; line-height: 16px; color: var(--ep-ink-3); }
  .detail.is-open { color: var(--ep-accent); }
  .detail code { min-width: 0; overflow: hidden; font: 400 11.5px/14px var(--ep-font-mono); color: var(--ep-ink-2); text-overflow: ellipsis; white-space: nowrap; }
  .snippets .detail code { display: -webkit-box; line-height: 16px; white-space: normal; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .to { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .preset { grid-template-columns: 30px minmax(0, 1fr); column-gap: 12px; padding: 0; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
  .preset .name { align-self: center; }
  .preset .detail { grid-column: 2; }
  .look { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 7px; box-shadow: inset 0 0 0 1px var(--ep-cover-ring); font-size: 13px; }
  .is-active .look { box-shadow: 0 0 0 1.5px var(--ep-accent), inset 0 0 0 1px var(--ep-cover-ring); }
  .in-use { font-size: 12px; font-weight: 500; color: var(--ep-accent); }

  .controls { display: flex; align-items: center; justify-content: flex-end; gap: 10px; }
  .acts { display: flex; align-items: center; gap: 14px; margin-right: 4px; }
  .acts .ep-ib + .ep-ib { margin-left: -12px; }
  .acts .ep-link, .ask .ep-link, .edit__acts .ep-link { font-size: 12px; }
  /* resting rows show no actions; they stay reachable by keyboard and give their room back to the text */
  .row:not(:hover, :has(:focus-visible)) .acts { position: absolute; opacity: 0; pointer-events: none; }
  .kind { min-width: 35px; margin-right: 3px; font-size: 12px; color: var(--ep-ink-3); }
  .ask { display: flex; align-items: center; justify-content: flex-end; gap: 14px; font-size: 12px; color: var(--ep-ink-2); }

  .add { display: flex; align-items: center; gap: 12px; width: calc(100% + 16px); min-height: 40px; margin: 4px -8px 0; padding: 0 8px; border: 0; background: none; box-shadow: inset 0 -1px 0 var(--ep-line); font: inherit; color: var(--ep-ink-3); text-align: left; cursor: pointer; transition: color 150ms; }
  .add:hover { color: var(--ep-ink-1); }

  .edit { display: grid; gap: 10px; margin: 0 0 14px 2px; padding: 4px 0 0 18px; box-shadow: inset 1.5px 0 0 color-mix(in oklab, var(--ep-accent) 45%, transparent); }
  .edit label, .field { display: grid; grid-template-columns: 128px minmax(0, 1fr); align-items: center; gap: 12px; font-size: 12px; color: var(--ep-ink-3); }
  .edit input { width: 100%; height: 36px; padding: 0; border: 0; border-radius: 0; outline: 0; background: none; box-shadow: inset 0 -1px 0 var(--ep-line); font: 400 12px/16px var(--ep-font-ui); color: var(--ep-ink-1); }
  .edit input.mono { font-family: var(--ep-font-mono); }
  .edit input::placeholder { color: var(--ep-ink-3); }
  .edit input:focus { box-shadow: inset 0 -1.5px 0 var(--ep-accent); }
  .edit__acts { display: flex; align-items: center; gap: 18px; padding-top: 2px; }
  .edit__acts .is-end { margin-left: auto; }

  /* a quiet editor: it grows with the code, so the numbers never scroll apart from the lines */
  .code { display: grid; grid-template-columns: auto minmax(0, 1fr); margin-top: 10px; border-radius: 8px; background: var(--ep-hover); font: 400 12px/20px var(--ep-font-mono); }
  .code:focus-within { box-shadow: 0 0 0 1.5px var(--ep-accent); }
  .gutter { padding: 12px 10px 12px 14px; color: var(--ep-ink-3); opacity: 0.7; text-align: right; white-space: pre; user-select: none; }
  .code textarea { width: 100%; min-width: 0; min-height: 0; padding: 12px 14px 12px 6px; overflow-y: hidden; border: 0; border-radius: 0; outline: 0; resize: none; background: none; box-shadow: none; font: inherit; color: var(--ep-ink-1); white-space: pre; scrollbar-width: none; }
  .code textarea::placeholder { color: var(--ep-ink-2); opacity: 1; }

  .live-preview { position: sticky; top: 12px; min-width: 0; padding-top: 16px; }
  .is-code .live-preview { padding-top: 24px; }
  .eyebrow { margin-bottom: 12px; font-size: 12px; font-weight: 500; line-height: 16px; color: var(--ep-ink-3); }
  article { overflow: hidden; border-radius: 10px; box-shadow: 0 0 0 1px var(--ep-line); }
  article :global(h1) { margin: 0; font: inherit; font-size: 1.13em; font-weight: 500; letter-spacing: -0.01em; opacity: 0.6; }
  article :global(p) { color: inherit; font-size: inherit; overflow-wrap: anywhere; }
  /* the reader in miniature: 0.62 scale, chapter header, fading out at the bottom */
  article.is-mini { max-height: 236px; padding-block: 16px; mask: linear-gradient(black 80%, transparent); }
  article.is-mini :global(p) { margin: 1em 0 0; }
  article.is-mini :global(h1) { text-align: left; }
  article.is-mini :global(h1)::before { content: var(--chapter); display: block; margin-bottom: 2px; font-size: 0.69em; font-weight: 400; }
  article.is-rules { padding: 16px 20px; font-size: 11.5px; line-height: 1.65; }
  article.is-rules :global(p) { margin: 0.7em 0 0; }
  article.is-rules :global(p.is-cut) { text-decoration: line-through; text-decoration-color: var(--ep-danger); opacity: 0.38; }
  article.is-rules :global(p.is-left), article.is-rules :global(mark) { background: none; color: var(--ep-warn); }
  article.is-rules :global(ins) { border-radius: 2px; background: color-mix(in oklch, var(--ep-ok) 20%, transparent); box-shadow: 0 0 0 2px color-mix(in oklch, var(--ep-ok) 20%, transparent); text-decoration: none; }
  article.is-rules :global(del) { text-decoration-color: var(--ep-danger); opacity: 0.38; }
  article.is-code { padding: 18px 22px; font-size: 12px; line-height: 1.7; }
  article.is-code :global(p) { margin: 0.8em 0 0; }
  article.is-code :global(.comments) { display: grid; gap: 2px; margin-top: 14px; padding-top: 10px; box-shadow: inset 0 1px 0 var(--ep-line); font: 400 10.5px/1.5 var(--ep-font-ui); opacity: 0.6; }
  @container settings-appearance (width < 740px) { .customization { grid-template-columns: minmax(0, 1fr); } .live-preview { position: static; } }
</style>
