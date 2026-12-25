<script lang="ts">
  import { tick } from "svelte";
  import type { FirstRunPath } from "../../lib/firstRun";
  import { _ } from "../../lib/i18n/runtime";
  import { prefersReducedMotion } from "../../lib/motion/firstRunMotion";
  import { ENTRY_CHOICES } from "./entryChoices";
  import FirstRunTitle from "./FirstRunTitle.svelte";
  import { setupCovers } from "./setupCovers";

  let { selected = $bindable() }: { selected: FirstRunPath } = $props();

  const uid = $props.id();
  const ENTRY_MINI_COVER_URLS = Object.values(setupCovers).map(({ src }) => src);
  let turntable = $state<HTMLDivElement>();

  async function handleEntryKeydown(event: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const current = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-entry-choice]");
    const currentPath = current?.dataset.entryChoice as FirstRunPath | undefined;
    if (!currentPath) return;
    const currentPosition = entryChoicePosition(currentPath);
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const nextPosition = (currentPosition + delta + ENTRY_CHOICES.length) % ENTRY_CHOICES.length;
    const next = ENTRY_CHOICES.find((choice) => entryChoicePosition(choice.path) === nextPosition);
    if (!next) return;
    selected = next.path;
    await tick();
    turntable?.querySelector<HTMLButtonElement>(`[data-entry-choice="${next.path}"]`)?.focus();
  }

  // Sync scene: the laptop starts empty and every cover that leaves the phone lands in its next
  // free slot until the screen is full; after a short hold it empties and the round starts again.
  const SYNC_SLOTS = 10;
  const SYNC_COLUMNS = 5;
  let syncFill = $state(0);
  $effect(() => {
    if (selected !== "sync") {
      syncFill = 0;
      return;
    }
    if (prefersReducedMotion()) {
      syncFill = SYNC_SLOTS;
      return;
    }
    syncFill = 0;
    const timer = setInterval(() => { syncFill = (syncFill + 1) % (SYNC_SLOTS + 4); }, 720);
    return () => clearInterval(timer);
  });

  function syncSlotOffset(slot: number): string {
    // Slot geometry in scene ems: laptop at 1em/2em with 1em padding, 23em screen, 0.6em gaps.
    const width = (23 - 0.6 * (SYNC_COLUMNS - 1)) / SYNC_COLUMNS;
    const x = 2 + (slot % SYNC_COLUMNS) * (width + 0.6);
    const y = 3 + Math.floor(slot / SYNC_COLUMNS) * (width * 1.5 + 0.6);
    return `--dx:${(x - 31.6).toFixed(2)}em;--dy:${(y - 9).toFixed(2)}em;--ds:${(width / 3.2).toFixed(3)}`;
  }

  function entryChoicePosition(path: FirstRunPath): number {
    const selectedIndex = ENTRY_CHOICES.findIndex((choice) => choice.path === selected);
    const choiceIndex = ENTRY_CHOICES.findIndex((choice) => choice.path === path);
    const offset = (choiceIndex - selectedIndex + ENTRY_CHOICES.length) % ENTRY_CHOICES.length;
    return offset === 2 ? 0 : offset === 0 ? 1 : 2;
  }
</script>

<div class="entry-heading" data-enter>
  <FirstRunTitle text={$_("firstRun.shell.entryTitle")} effect="drop" />
</div>
<div class="entry-turntable first-run-choice-list" bind:this={turntable} role="group" aria-label={$_("firstRun.shell.entryTitle")}>
  {#each ENTRY_CHOICES as choice (choice.path)}
    <button type="button" onkeydown={handleEntryKeydown} aria-pressed={selected === choice.path} class="entry-card" class:is-center={entryChoicePosition(choice.path) === 1} class:is-left={entryChoicePosition(choice.path) === 0} class:is-right={entryChoicePosition(choice.path) === 2} class:is-selected={selected === choice.path} data-entry-choice={choice.path} aria-labelledby={`${uid}-${choice.key}`} aria-describedby={`${uid}-${choice.key}-hint`} tabindex={selected === choice.path ? 0 : -1} onclick={() => (selected = choice.path)}>
      <!-- The selected cover wall drops in by itself; everything else waits for the page that leaves. -->
      <span class={`entry-scene entry-scene--${choice.key}`} aria-hidden="true" data-enter={choice.key === "fresh" && selected === "fresh" ? undefined : ""} style:--enter-index={1}>
        {#if choice.key === "sync"}
          <span class="sync-laptop">
            <span class="sync-laptop-screen">
              {#each ENTRY_MINI_COVER_URLS.slice(0, SYNC_SLOTS) as src, idx (idx)}
                <i class:is-filled={selected !== "sync" || idx < syncFill}><img {src} alt="" loading="eager" decoding="async" /></i>
              {/each}
            </span>
            <span class="sync-laptop-base"></span>
          </span>
          <span class="sync-link"><i></i></span>
          <span class="sync-phone">
            {#each ENTRY_MINI_COVER_URLS.slice(5, 11) as src, idx (idx)}
              <i><img {src} alt="" loading="eager" decoding="async" /></i>
            {/each}
          </span>
          {#if syncFill > 0 && syncFill <= SYNC_SLOTS}
            {#key syncFill}
              <span class="sync-fly-cover" style={syncSlotOffset(syncFill - 1)}><img src={ENTRY_MINI_COVER_URLS[syncFill - 1]} alt="" loading="eager" decoding="async" /></span>
            {/key}
          {/if}
        {:else if choice.key === "backup"}
          {#each ENTRY_MINI_COVER_URLS.slice(1, 4) as src, k (k)}
            <span class="backup-rise-cover" style={`--k:${k};--rx:${(k - 1) * 4.5}em;--rr:${(k - 1) * 8}deg`}><img {src} alt="" loading="eager" decoding="async" /></span>
          {/each}
          <span class="backup-file backup-file--back"><i></i><b>.tachibk</b><span>{$_("firstRun.backup.titleCount", { count: 214 })}</span></span>
          <span class="backup-file backup-file--mid"><i></i><b>.zip</b><span>{$_("firstRun.backup.novelCount", { count: 38 })}</span></span>
          <span class="backup-file backup-file--front"><i></i><b>.epb</b><span>{$_("firstRun.backup.titleCount", { count: 342 })}</span></span>
        {:else}
          <span class="fresh-cover-wall">
            {#each ENTRY_MINI_COVER_URLS.slice(0, 10) as src, cover (cover)}
              <i class="entry-mini-cover" style:--cover-index={cover}><img {src} alt="" loading="eager" decoding="async" /></i>
            {/each}
          </span>
        {/if}
      </span>
      <span class="entry-copy" data-enter style:--enter-index={2}>
        <strong id={`${uid}-${choice.key}`}>{$_(`firstRun.shell.${choice.key}`)}</strong>
        <span id={`${uid}-${choice.key}-hint`} class="entry-subtitle entry-choice-subtitle">{$_(`firstRun.shell.${choice.key}Hint`)}</span>
      </span>
    </button>
  {/each}
</div>
