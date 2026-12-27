<script lang="ts">
  import { untrack } from "svelte";
  import type { FirstRunPath } from "../../lib/firstRun";
  import FirstRunEntryStage from "./FirstRunEntryStage.svelte";
  import { firstRunScale } from "./FirstRunShell.svelte";
  import FirstRunThemeStage from "./FirstRunThemeStage.svelte";
  import FirstRunWelcomeArt from "./FirstRunWelcomeArt.svelte";
  import { enterScene, leaveScene } from "./sceneMotion";
  import { rehearseThemeReveal } from "../../lib/motion/themeReveal";
  import { BUILTIN_THEMES } from "../../lib/theme/contract";
  import { store } from "../../store/state.svelte";
  import "./firstRun.css";

  /* The two steps with the most effects, played once where nobody can see them while the launch screen
     is up: the graphics card then has met everything they draw before the first click. They are the
     real steps, so what is rehearsed cannot drift from what is shown. The welcome is rehearsed on its
     own, first: it is what the launch screen uncovers. */
  let { part = "steps", onDone }: { part?: "welcome" | "steps"; onDone: () => void } = $props();

  type Act = { page: "welcome" | "theme" | "entry"; path: FirstRunPath; pick?: true; ms: number };
  // The last covers of the wall start showing after 360 ms.
  const WELCOME: readonly Act[] = [{ page: "welcome", path: "fresh", ms: 450 }];
  const STEPS: readonly Act[] = [
    { page: "theme", path: "fresh", ms: 700 },
    // Choosing a card draws its own effects as the old and the new one change places, then the circle.
    { page: "theme", path: "fresh", pick: true, ms: 700 },
    { page: "entry", path: "fresh", ms: 500 },
    // The first cover leaves the phone after 720 ms.
    { page: "entry", path: "sync", ms: 1000 },
    { page: "entry", path: "backup", ms: 900 },
  ];
  const ACTS = untrack(() => part === "welcome" ? WELCOME : STEPS);
  let act = $state(0);
  const current = $derived(ACTS[act]);
  const otherTheme = BUILTIN_THEMES.find((theme) => theme.id !== store.settings.theme)?.id;

  let rehearsal: HTMLDivElement;
  let shell: HTMLDivElement;

  $effect(() => {
    if (!current.pick || !otherTheme) return;
    const theme = otherTheme;
    const timer = setTimeout(() => rehearseThemeReveal({ theme, page: shell, origin: { x: innerWidth / 2, y: innerHeight / 2 } }, rehearsal), 100);
    return () => {
      clearTimeout(timer);
      rehearsal.querySelector(".theme-reveal")?.remove();
    };
  });

  $effect(() => {
    const { ms } = current;
    const last = act === ACTS.length - 1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Counting from the frame that drew the act gives a slow computer the time it needs.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => { if (last) onDone(); else act += 1; }, ms);
    });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  });
</script>

<div class="rehearsal" inert aria-hidden="true" bind:this={rehearsal}>
  <div class="first-run-shell ep-shell" bind:this={shell} style:--first-run-scale={firstRunScale(window.innerWidth, window.innerHeight)}>
    <div class="first-run-sky"><i></i><i></i><i></i></div>
    <div class="first-run-vignette"></div>
    <div class="first-run-grain"></div>
    <div class="stage">
      {#key current.page}
        <div class="page" data-page={current.page} out:leaveScene={{ direction: 1 }}>
          <div class="inner" use:enterScene>
            {#if current.page === "welcome"}<FirstRunWelcomeArt />
            {:else if current.page === "theme"}<FirstRunThemeStage rehearsedPick={current.pick ? otherTheme : undefined} />{:else}<FirstRunEntryStage selected={current.path} />{/if}
          </div>
        </div>
      {/key}
    </div>
  </div>
</div>

<style>
  .rehearsal {
    position: fixed;
    inset: 0;
    /* Above the launch screen: what an opaque layer covers is never drawn. */
    z-index: 2147483647;
    overflow: hidden;
    opacity: 0.004;
    pointer-events: none;
  }
  .stage { grid-row: 2; position: relative; min-height: 0; }
  .page { position: absolute; inset: 0; overflow: hidden; padding: 4cqh var(--first-run-gutter) 0; }
  /* A card that stops being the chosen one gains its filter as a layer of its own. */
  .page :global(.theme-slab) { will-change: filter; }
  .inner { min-height: 100%; display: flex; flex-direction: column; }
  /* The welcome fills the window, behind its text. */
  .page[data-page="welcome"] { padding: 0; }
  .page[data-page="welcome"] .inner { position: absolute; inset: 0; isolation: isolate; overflow: hidden; }
</style>
