<script lang="ts">
  import { Check } from "phosphor-svelte";
  import { untrack } from "svelte";
  import { _ } from "../../lib/i18n/runtime";
  import Dialog from "../ui/Dialog.svelte";

  type KindInfo = { count: number; updated: string[]; skipped: string[] };
  type RefreshSelection = { comics: boolean; books: boolean; dontAskAgain: boolean };
  type Props = {
    section: "comics" | "books";
    busy: boolean;
    comics: KindInfo;
    books: KindInfo;
    onRun: (selection: RefreshSelection) => void;
    onOpenSettings: () => void;
    onClose: () => void;
  };

  let { section, busy, comics, books, onRun, onOpenSettings, onClose }: Props = $props();
  let selected = $state(untrack(() => ({ comics: section === "comics", books: section === "books" })));
  let dontAskAgain = $state(false);

  const kinds = $derived([
    { id: "comics" as const, label: $_("common_comics"), info: comics },
    { id: "books" as const, label: $_("common_books"), info: books },
  ]);
  const total = $derived((selected.comics ? comics.count : 0) + (selected.books ? books.count : 0));
  const nothingChosen = $derived(!selected.comics && !selected.books);
  const chosenKinds = $derived(
    nothingChosen
      ? $_("library_refresh_nothingChosen")
      : selected.comics && selected.books
        ? $_("library_refresh_bothKinds")
        : selected.comics ? $_("common_comics") : $_("common_books"),
  );

  function worksLabel(count: number) {
    return count === 1 ? $_("settings_library_workOne") : $_("settings_library_worksCount", { count });
  }

  function run() {
    if (busy || total === 0) return;
    onRun({ ...selected, dontAskAgain });
  }
</script>

<Dialog title={$_("library_refresh_title")} size="s" {busy} closeLabel={$_("library_refresh_close")} onconfirm={run} onclose={onClose} data-library-refresh>
  {#snippet lede()}
    {$_("library_refresh_lede")} <span aria-hidden="true">·</span> {nothingChosen ? $_("library_refresh_nothingChosen") : worksLabel(total)}
  {/snippet}

  <div class="kinds">
    {#each kinds as kind (kind.id)}
      <button
        type="button"
        class="ep-dlg-check kind"
        role="checkbox"
        aria-checked={selected[kind.id]}
        aria-label={`${kind.label} ${worksLabel(kind.info.count)}`}
        disabled={busy}
        onclick={() => (selected[kind.id] = !selected[kind.id])}
      >
        <span class="ep-check">{#if selected[kind.id]}<Check weight="bold" aria-hidden="true" />{/if}</span>
        {kind.label}
        <span class="ep-dlg-check__n">{worksLabel(kind.info.count)}</span>
      </button>
      {#if kind.info.updated.length > 0 || kind.info.skipped.length > 0}
        <dl class="categories" class:is-off={!selected[kind.id]}>
          {#if kind.info.updated.length > 0}<div><dt>{$_("library_refresh_updated")}</dt><dd>{kind.info.updated.join(" · ")}</dd></div>{/if}
          {#if kind.info.skipped.length > 0}<div><dt>{$_("library_refresh_skipped")}</dt><dd class="skipped">{kind.info.skipped.join(" · ")}</dd></div>{/if}
        </dl>
      {/if}
    {/each}
  </div>

  <p class="rule">
    {$_("library_refresh_rule")}
    <button type="button" class="ep-link rule-link" disabled={busy} onclick={onOpenSettings}>{$_("library_refresh_settingsPlace")}</button>
  </p>

  <button type="button" class="ep-dlg-check ask" role="checkbox" aria-checked={dontAskAgain} disabled={busy} onclick={() => (dontAskAgain = !dontAskAgain)}>
    <span class="ep-check">{#if dontAskAgain}<Check weight="bold" aria-hidden="true" />{/if}</span>
    {$_("library_refresh_dontAsk")}
  </button>
  {#if dontAskAgain}
    <p class="ask-note">{$_("library_refresh_dontAskNote", { kinds: chosenKinds })}</p>
  {/if}

  {#snippet footer()}
    <button type="button" class="ep-btn ep-btn--ghost" disabled={busy} onclick={onClose}>{$_("ui_cancel")}<kbd aria-hidden="true">Esc</kbd></button>
    <button type="button" class="ep-btn ep-btn--primary" disabled={busy || total === 0} onclick={run}>{$_("common_refresh")}<kbd aria-hidden="true">Enter</kbd></button>
  {/snippet}
</Dialog>

<style>
  .kinds { margin-top: 16px; }
  .kind { font-weight: 500; }

  .categories {
    margin: -4px 0 10px 28px;
    color: var(--ep-ink-2);
    font-size: 13px;
    line-height: 20px;
    transition: opacity 200ms ease;
  }

  .categories.is-off { opacity: var(--component-library-refresh-off-opacity, 0.4); }
  .categories > div { display: grid; grid-template-columns: minmax(64px, max-content) minmax(0, 1fr); }
  .categories dt { padding-right: 8px; color: var(--ep-ink-3); }
  .categories dd { margin: 0; overflow-wrap: anywhere; }
  .categories .skipped { color: var(--ep-ink-3); }

  .rule,
  .ask-note {
    margin: 8px 0 0;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 19px;
    text-wrap: pretty;
  }

  .rule-link { font-size: inherit; line-height: inherit; }
  .ask { margin-top: 6px; color: var(--ep-ink-2); }
  .ask-note { margin: 2px 0 0 28px; }
</style>
