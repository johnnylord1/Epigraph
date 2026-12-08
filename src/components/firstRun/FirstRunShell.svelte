<script lang="ts">
  import type { Snippet } from "svelte";
  import { getCurrentWindow } from "../../lib/bridge";
  import { Check, WarningCircle, X } from "phosphor-svelte";
  import EpigraphMark from "../ui/EpigraphMark.svelte";
  import SkyField from "../ui/SkyField.svelte";
  import WindowControlsInline from "../layout/WindowControlsInline.svelte";
  import "./firstRun.css";

  type ProgressItem = { label: string };

  const FR_SKY: Record<string, readonly [number, number, number][]> = {
    welcome: [[50, 38, 42], [14, 88, 30], [86, 12, 22]],
    theme: [[20, 54, 30], [70, 92, 34], [8, 16, 18]],
    entry: [[50, 40, 36], [16, 62, 22], [84, 62, 22]],
    sync: [[26, 50, 32], [68, 34, 24], [92, 92, 18]],
    backup: [[76, 44, 32], [18, 82, 26], [6, 18, 18]],
    sources: [[74, 40, 34], [20, 40, 24], [92, 96, 18]],
    trackers: [[70, 54, 32], [16, 66, 24], [94, 10, 18]],
    discover: [[42, 12, 40], [92, 96, 24], [4, 58, 18]],
    complete: [[50, 32, 38], [50, 74, 28], [84, 84, 18]],
  };

  interface Props {
    progress: readonly ProgressItem[];
    activeProgressIndex: number;
    step?: string;
    complete?: boolean;
    welcome?: boolean;
    subtitle: string;
    progressLabel: string;
    cancel?: { label: string; onCancel: () => void };
    notice?: string;
    children: Snippet;
  }

  let {
    progress,
    activeProgressIndex,
    step = "theme",
    complete = false,
    welcome = false,
    subtitle,
    progressLabel,
    cancel,
    notice,
    children,
  }: Props = $props();

  let windowWidth = $state(typeof window === "undefined" ? 1360 : window.innerWidth);
  let windowHeight = $state(typeof window === "undefined" ? 850 : window.innerHeight);
  const scale = $derived(Math.min(1.6, Math.max(0.85, Math.min(windowWidth / 1360, windowHeight / 850))));

  const skyCoords = $derived(FR_SKY[welcome ? "welcome" : step] ?? FR_SKY.entry);
  const progressPercent = $derived(
    complete
      ? 100
      : Math.min(100, ((activeProgressIndex + 0.5) / Math.max(progress.length, 1)) * 100),
  );

  function handleTitlebarPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("button, [data-no-window-drag]")) return;
    getCurrentWindow().startDragging().catch(() => {});
  }
</script>

<svelte:window bind:innerWidth={windowWidth} bind:innerHeight={windowHeight} />

<div class="first-run-viewport">
  <main
    class="first-run-shell ep-shell"
    class:is-welcome={welcome}
    data-theme={welcome ? "nocturne" : undefined}
    data-fr-step={welcome ? "welcome" : step}
    style:--first-run-scale={scale}
  >
    <div class="first-run-sky" aria-hidden="true">
      {#each skyCoords as [x, y, s], idx (idx)}
        <i style={`--x:${x};--y:${y};--s:${s}`}></i>
      {/each}
    </div>
    <SkyField count={110} seed={5} />
    <div class="first-run-vignette" aria-hidden="true"></div>
    <div class="first-run-grain" aria-hidden="true"></div>

    <!-- svelte-ignore a11y_no_static_element_interactions: dragging an empty desktop titlebar is a native window interaction. -->
    <header
      class="first-run-titlebar"
      aria-label="Epigraph"
      data-tauri-drag-region
      onpointerdown={handleTitlebarPointerDown}
    >
      <div class="first-run-identity" aria-hidden={welcome}>
        <EpigraphMark size={26} />
      </div>
      {#if !welcome}
        <nav class="first-run-progress" aria-label={progressLabel}>
          <ol>
            {#each progress as item, index}
              <li
                aria-current={index === activeProgressIndex && !complete ? "step" : undefined}
                class:is-complete={complete || index < activeProgressIndex}
                class:is-active={index === activeProgressIndex && !complete}
              >
                <span class="first-run-progress-number">
                  {#if complete || index < activeProgressIndex}
                    <Check size={12} weight="bold" aria-hidden="true" />
                  {:else}
                    {index + 1}
                  {/if}
                </span>
                <span class="first-run-progress-label">{item.label}</span>
                {#if index < progress.length - 1}<span class="first-run-progress-separator" aria-hidden="true"></span>{/if}
              </li>
            {/each}
          </ol>
          <span class="first-run-progress-rail" aria-hidden="true">
            <b style={`width: ${progressPercent}%`}></b>
          </span>
        </nav>
      {/if}
      <div class="first-run-titlebar-actions">
        {#if notice}
          <span class="first-run-notice" role="status"><WarningCircle size={16} />{notice}</span>
        {/if}
        {#if cancel}
          <button class="fr-btn first-run-cancel" type="button" onclick={cancel.onCancel}>
            {#if cancel.label.toLowerCase().includes("cancel")}<X size={16} />{/if}
            {cancel.label}
          </button>
        {/if}
        <WindowControlsInline variant="titlebar" />
      </div>
    </header>

    <div class="first-run-body">
      <section class="first-run-workspace" class:is-welcome={welcome} aria-label={welcome ? undefined : progressLabel}>
        {@render children()}
      </section>
    </div>
  </main>
</div>
