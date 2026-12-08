<script lang="ts">
  import { Check } from "phosphor-svelte";
  import { onMount } from "svelte";
  import { createDialogFocusBoundary } from "../../lib/accessibility/dialogFocus";

  type KindInfo = { count: number; updated: string[]; skipped: string[] };
  type RefreshSelection = { comics: boolean; books: boolean; dontAskAgain: boolean };
  type Props = {
    section: "comics" | "books";
    busy: boolean;
    comics: KindInfo;
    books: KindInfo;
    onRun: (selection: RefreshSelection) => void;
    onClose: () => void;
  };

  let { section, busy, comics, books, onRun, onClose }: Props = $props();
  let overlayEl = $state<HTMLDivElement | null>(null);
  let modalEl = $state<HTMLDivElement | null>(null);
  let comicsToggle = $state<HTMLButtonElement | null>(null);
  let selectedComics = $state(false);
  let selectedBooks = $state(false);
  let dontAskAgain = $state(false);

  $effect(() => {
    selectedComics = section === "comics";
    selectedBooks = section === "books";
  });

  const total = $derived((selectedComics ? comics.count : 0) + (selectedBooks ? books.count : 0));

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape" && !busy) onClose();
  }

  $effect(() => {
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  });

  onMount(() => {
    if (!overlayEl || !modalEl) return;
    return createDialogFocusBoundary({ dialog: modalEl, isolationRoot: overlayEl, initialFocus: comicsToggle });
  });

  function run() {
    if (busy || (!selectedComics && !selectedBooks)) return;
    onRun({ comics: selectedComics, books: selectedBooks, dontAskAgain });
  }
</script>

<div bind:this={overlayEl} class="refresh-overlay" data-library-refresh>
  <button class="refresh-backdrop" type="button" aria-label="Close refresh dialog" disabled={busy} onclick={onClose}></button>
  <div
    bind:this={modalEl}
    class="refresh-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="library-refresh-title"
    tabindex="-1"
  >
    <header>
      <h2 id="library-refresh-title">Refresh library</h2>
      <p>Look for new chapters <span aria-hidden="true">·</span> {total} works</p>
    </header>

    <div class="kind-list">
      <section class="kind-block" class:kind-block--off={!selectedComics}>
        <button bind:this={comicsToggle} type="button" class="kind-row" role="checkbox" aria-checked={selectedComics} disabled={busy} aria-label={`Comics ${comics.count} works`} onclick={() => selectedComics = !selectedComics}>
          <span class="check-mark">{#if selectedComics}<Check size={13} weight="bold" aria-hidden="true" />{/if}</span>
          <span class="kind-name">Comics</span><span class="kind-count">{comics.count} works</span>
        </button>
        <div class="category-lines" aria-label="Comics update categories">
          <p><span>Updated</span><span>{comics.updated.length ? comics.updated.join(" · ") : "None"}</span></p>
          <p><span>Skipped</span><span>{comics.skipped.length ? comics.skipped.join(" · ") : "None"}</span></p>
        </div>
      </section>
      <section class="kind-block" class:kind-block--off={!selectedBooks}>
        <button type="button" class="kind-row" role="checkbox" aria-checked={selectedBooks} disabled={busy} aria-label={`Books ${books.count} works`} onclick={() => selectedBooks = !selectedBooks}>
          <span class="check-mark">{#if selectedBooks}<Check size={13} weight="bold" aria-hidden="true" />{/if}</span>
          <span class="kind-name">Books</span><span class="kind-count">{books.count} works</span>
        </button>
        <div class="category-lines" aria-label="Books update categories">
          <p><span>Updated</span><span>{books.updated.length ? books.updated.join(" · ") : "None"}</span></p>
          <p><span>Skipped</span><span>{books.skipped.length ? books.skipped.join(" · ") : "None"}</span></p>
        </div>
      </section>
    </div>

    <p class="category-hint">Ongoing works only. Categories and rules are set in Settings · Library.</p>

    <label class="ask-row">
      <input type="checkbox" checked={dontAskAgain} disabled={busy} onchange={(event) => dontAskAgain = event.currentTarget.checked} />
      <span>Don't ask again</span>
    </label>
    {#if dontAskAgain}
      <p class="ask-hint">Refresh and Ctrl R update {selectedComics && selectedBooks ? "Comics and Books" : selectedComics ? "Comics" : selectedBooks ? "Books" : "nothing"} right away. Ask again from Settings · Library.</p>
    {/if}

    <footer>
      <button type="button" class="cancel" disabled={busy} onclick={onClose}>Cancel</button>
      <button type="button" class="run" disabled={busy || total === 0} onclick={run}>Refresh</button>
    </footer>
  </div>
</div>

<style>
  .refresh-overlay { position: fixed; inset: 0; z-index: var(--component-library-modal-z-index, 1000); display: grid; place-items: center; padding: 24px; }
  .refresh-backdrop { position: absolute; inset: 0; background: var(--ep-scrim); }
  .refresh-dialog {
    position: relative;
    width: min(440px, 100%);
    padding: 20px 24px 17px;
    color: var(--ep-ink-1);
    background: var(--ep-win-fill);
    background-color: var(--ep-bg-canvas);
    border-top: 1px solid var(--ep-line);
    border-radius: var(--ep-radius-lg);
    animation: refresh-in 160ms var(--ep-ease-out) both;
  }
  .refresh-dialog:focus { outline: none; }
  .refresh-dialog header h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 21px; }
  .refresh-dialog header p { margin: 4px 0 0; color: var(--ep-ink-2); font-size: 12.5px; line-height: 18px; }
  .refresh-dialog header p span { color: var(--ep-ink-3); }
  .kind-list { display: flex; flex-direction: column; gap: 11px; margin-top: 16px; }
  .kind-block { min-width: 0; }
  .kind-block--off .category-lines { opacity: 0.4; }
  .kind-row { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 28px; padding: 0; text-align: left; color: var(--ep-ink-1); background: transparent; }
  .check-mark { display: grid; place-items: center; width: 15px; height: 15px; flex: none; border: 1px solid var(--ep-line); border-radius: 3px; color: var(--ep-on-accent); }
  .kind-row[aria-checked="true"] .check-mark { border-color: var(--ep-accent); background: var(--ep-accent); }
  .kind-name { font-size: 13px; font-weight: 600; line-height: 18px; }
  .kind-count { margin-left: auto; color: var(--ep-ink-3); font-size: 12px; font-variant-numeric: tabular-nums; }
  .kind-row:focus-visible, .ask-row:focus-within, footer button:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; border-radius: 3px; }
  .category-lines { display: flex; flex-direction: column; gap: 2px; padding-left: 24px; }
  .category-lines p { display: grid; grid-template-columns: 51px minmax(0, 1fr); gap: 8px; margin: 0; font-size: 11.5px; line-height: 16px; }
  .category-lines p > span:first-child { color: var(--ep-ink-3); }
  .category-lines p > span:last-child { min-width: 0; color: var(--ep-ink-2); overflow-wrap: anywhere; }
  .category-hint { margin: 14px 0 0; color: var(--ep-ink-3); font-size: 11.5px; line-height: 16px; }
  .ask-row { display: flex; align-items: center; gap: 8px; width: max-content; margin-top: 14px; color: var(--ep-ink-2); font-size: 12px; line-height: 18px; }
  .ask-row input { width: 13px; height: 13px; margin: 0; accent-color: var(--ep-accent); }
  .ask-hint { margin: 6px 0 0 21px; color: var(--ep-ink-3); font-size: 11px; line-height: 15px; }
  .refresh-dialog footer { display: flex; align-items: center; justify-content: flex-end; gap: 18px; margin-top: 18px; }
  .refresh-dialog footer button { min-height: 28px; padding: 0 2px; color: var(--ep-ink-2); background: transparent; font-size: 12.5px; font-weight: 500; }
  .refresh-dialog footer .run { color: var(--ep-accent); }
  .refresh-dialog footer .run:disabled { opacity: 0.4; }
  .refresh-dialog footer button:hover:not(:disabled) { color: var(--ep-ink-1); }
  @keyframes refresh-in { from { opacity: 0; translate: 0 4px; } to { opacity: 1; translate: 0 0; } }
  @media (prefers-reduced-motion: reduce) { .refresh-dialog { animation-duration: 1ms; } }
</style>
