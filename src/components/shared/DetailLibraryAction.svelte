<script lang="ts">
  import Check from "phosphor-svelte/lib/Check";
  import Plus from "phosphor-svelte/lib/Plus";
  import { _ } from "../../lib/i18n/runtime";

  /** How long "Undo" stays beside the answer, as in the mockup. */
  const UNDO_MS = 6000;

  interface Props {
    /** The work on the page; a change of work ends the undo of the one before. */
    workId: string | number | null | undefined;
    inLibrary: boolean;
    disabled?: boolean;
    /** Resolves false when the work could not be added. */
    onadd: () => Promise<boolean>;
    /** Resolves false when the work could not be removed. */
    onremove: () => Promise<boolean>;
    /** Puts a removed work back as it was; onadd when that already keeps everything. */
    onrestore?: () => Promise<boolean>;
  }

  let { workId, inLibrary, disabled = false, onadd, onremove, onrestore }: Props = $props();

  let added = $state<string | number | null>(null);
  let removed = $state<string | number | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let root = $state<HTMLElement>();
  // "Undo" may push the last link to a second line for those seconds; the row keeps its height so the page under it stays put.
  let rowHeight = $state(0);
  const undoable = $derived(inLibrary ? added !== null && added === workId : removed !== null && removed === workId);
  const label = $derived(inLibrary ? $_("detail.status.inLibrary") : $_("detail.actions.addToLibrary"));

  $effect(() => () => clearTimeout(timer));

  $effect(() => {
    const row = root?.parentElement;
    if (!undoable || !row) return;
    row.style.height = `${rowHeight}px`;
    return () => { row.style.height = ""; };
  });

  function offerUndo(change: "added" | "removed") {
    clearTimeout(timer);
    added = change === "added" ? workId ?? null : null;
    removed = change === "removed" ? workId ?? null : null;
    timer = setTimeout(() => { added = removed = null; }, UNDO_MS);
  }

  async function add() {
    rowHeight = root?.parentElement?.offsetHeight ?? 0;
    const id = workId;
    if (await onadd() && id === workId) offerUndo("added");
  }

  /** Also behind "Remove from library" in the page's menu. */
  export async function remove() {
    rowHeight = root?.parentElement?.offsetHeight ?? 0;
    const id = workId;
    if (await onremove() && id === workId) offerUndo("removed");
  }

  async function undo() {
    clearTimeout(timer);
    const restoring = !inLibrary;
    added = removed = null;
    await (restoring ? (onrestore ?? onadd)() : onremove());
  }

  // Runs before the title bar's own Ctrl Z: what was just added or removed here is the newest thing to undo.
  function onKey(event: KeyboardEvent) {
    if (!undoable || disabled || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
    const target = event.target;
    if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void undo();
  }
</script>

<svelte:window onkeydowncapture={onKey} />

<span class="library-action" bind:this={root}>
  <button class={["series-action", inLibrary && "active"]} type="button" {disabled} title={label} aria-label={label} onclick={() => void (inLibrary ? remove() : undoable ? undo() : add())}>
    {#if inLibrary}<Check size={14} weight="bold" />{:else}<Plus size={14} weight="regular" />{/if}
    {label}
  </button>
  {#if undoable}
    <span class="undo"><span aria-hidden="true">·</span> <button type="button" {disabled} aria-label={inLibrary ? $_("ui_undo") : $_("detail_actions_undoRemoval")} title={$_("notice_undoHint", { key: "Ctrl Z" })} onclick={() => void undo()}>{$_("ui_undo")}</button></span>
  {/if}
</span>

<style>
  .library-action { display: inline-flex; align-items: center; gap: 10px; }
  .undo { color: var(--ep-ink-3); font-size: 12px; line-height: 18px; white-space: nowrap; }
  .undo button {
    padding: 0; border: 0; border-radius: var(--ep-radius-sm); color: var(--ep-ink-1); background: transparent; font: inherit; font-weight: 500; cursor: default;
    text-decoration: underline; text-decoration-color: var(--ep-ink-3); text-underline-offset: 3px;
  }
  .undo button:hover:not(:disabled) { text-decoration-color: currentColor; }
  .undo button:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: 3px; }
</style>
