<script lang="ts">
  import { onDestroy } from "svelte";
  import { CaretLeft, CaretRight } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { prefersReducedMotion } from "../../lib/motion/firstRunMotion";
  import { finishThemeReveal, revealThemeChange } from "../../lib/motion/themeReveal";
  import { BUILTIN_THEMES, BUILTIN_THEME_CONTRACTS } from "../../lib/theme/contract";
  import { builtinThemeDescription, builtinThemeLabel } from "../../lib/theme/themeLabels";
  import { store, updateSettings } from "../../store/state.svelte";
  import FirstRunTitle from "./FirstRunTitle.svelte";
  import { setupCovers } from "./setupCovers";

  const SYSTEM_DARK_TOKENS = BUILTIN_THEME_CONTRACTS.nocturne.ep;
  const SYSTEM_LIGHT_TOKENS = BUILTIN_THEME_CONTRACTS.light.ep;
  const sampleCovers = Object.values(setupCovers);
  /** The rehearsal shows a card as chosen without changing the app's theme. */
  let { rehearsedPick }: { rehearsedPick?: string } = $props();
  /** The card just clicked: it shows as chosen at once, while the app changes theme under the circle. */
  let arriving = $state.raw<{ theme: string; fromSystem: boolean }>();
  const systemThemeActive = $derived(!rehearsedPick && (arriving?.fromSystem ?? store.settings.themeFollowsSystem === true));
  const pickedTheme = $derived(rehearsedPick ?? arriving?.theme ?? store.settings.theme);
  let stage = $state<HTMLDivElement>();
  let themeRail = $state<HTMLDivElement>();
  let themesAtStart = $state(true);
  let themesAtEnd = $state(false);

  function resolveSystemTheme(): "light" | "nocturne" {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches
      ? "light"
      : "nocturne";
  }

  function chooseSystemTheme(event: MouseEvent) {
    chooseTheme(resolveSystemTheme(), event, true);
  }

  function updateThemeEnds() {
    if (!themeRail) return;
    themesAtStart = themeRail.scrollLeft <= 2;
    themesAtEnd = themeRail.scrollLeft + themeRail.clientWidth >= themeRail.scrollWidth - 2;
  }

  // The rail mounts in the task of the click that opens the theme step, and styling all 17
  // previews there delayed the first frame. The rail starts with `defer-previews`, which skips
  // the previews; the class goes after the first paint, while every card is still at opacity 0
  // in its deal-in delay, so no frame shows a card without its preview. Only the cards in view
  // (and one past each edge) are released then: painting every preview at once kept the GPU
  // busy for the whole Welcome exit on a cold start. The cards out of view, which nobody can
  // see yet, follow once the deal-in has settled, or as soon as the rail is touched.
  const OFFSCREEN_PREVIEW_DELAY_MS = 1800;

  function markNearPreviews(rail: HTMLElement) {
    const box = rail.getBoundingClientRect();
    const reach = box.width / 6;
    for (const option of rail.querySelectorAll<HTMLElement>(".theme-option")) {
      const card = option.getBoundingClientRect();
      option.classList.toggle("is-near", card.right > box.left - reach && card.left < box.right + reach);
    }
  }

  function releaseDeferredPreviews(rail: HTMLElement) {
    if (typeof requestAnimationFrame !== "function") {
      rail.classList.remove("defer-previews");
      return;
    }
    let near: ReturnType<typeof setTimeout> | undefined;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const interactions = ["pointerdown", "wheel", "focusin"] as const;
    const releaseAll = () => {
      clearTimeout(rest);
      for (const type of interactions) rail.removeEventListener(type, releaseAll);
      rail.classList.remove("defer-previews", "defer-offscreen");
    };
    const frame = requestAnimationFrame(() => {
      near = setTimeout(() => {
        markNearPreviews(rail);
        rail.classList.replace("defer-previews", "defer-offscreen");
        rest = setTimeout(releaseAll, OFFSCREEN_PREVIEW_DELAY_MS);
      });
    });
    for (const type of interactions) rail.addEventListener(type, releaseAll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(near);
      clearTimeout(rest);
      for (const type of interactions) rail.removeEventListener(type, releaseAll);
    };
  }

  // A theme change styles the page twice (the copy its circle shows, then the page itself), and the
  // previews out of view were a quarter of each. They sit it out and
  // come back once it is over, or as soon as the rail scrolls; the cards just past each edge stay.
  let previewsHeld: ReturnType<typeof setTimeout> | undefined;

  function releaseHeldPreviews() {
    if (previewsHeld === undefined) return;
    clearTimeout(previewsHeld);
    previewsHeld = undefined;
    themeRail?.classList.remove("defer-offscreen");
  }

  function holdOffscreenPreviews() {
    if (!themeRail || themeRail.classList.contains("defer-previews")) return;
    markNearPreviews(themeRail);
    themeRail.classList.add("defer-offscreen");
    clearTimeout(previewsHeld);
    previewsHeld = setTimeout(releaseHeldPreviews, OFFSCREEN_PREVIEW_DELAY_MS);
  }

  onDestroy(() => {
    clearTimeout(previewsHeld);
    // Only this step's own change: the rehearsal is a second copy of the step.
    if (arriving) finishThemeReveal();
  });

  function scrollThemes(direction: -1 | 1) {
    if (!themeRail) return;
    themeRail.classList.remove("defer-previews", "defer-offscreen");
    themeRail.scrollBy({
      left: direction * Math.max(themeRail.clientWidth * 0.82, 240),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  $effect(() => {
    if (!themeRail) return;
    const selected = themeRail.querySelector<HTMLElement>('.theme-option[aria-pressed="true"]');
    if (selected) {
      themeRail.scrollTo?.({ left: selected.offsetLeft + (selected.offsetWidth - themeRail.clientWidth) / 2 });
    }
  });

  function chooseTheme(theme: string, event: MouseEvent, fromSystem = false) {
    if (pickedTheme === theme && systemThemeActive === fromSystem) return;
    holdOffscreenPreviews();
    const choice = { theme, fromSystem };
    arriving = choice;
    const page = stage?.closest<HTMLElement>(".first-run-viewport");
    revealThemeChange(() => {
      updateSettings({ theme, themeFollowsSystem: fromSystem });
      if (arriving === choice) arriving = undefined;
    }, page && (event.clientX || event.clientY) ? { theme, page, origin: { x: event.clientX, y: event.clientY }, choices: ".theme-option" } : undefined);
  }

  function currentThemeDescription(): string {
    if (systemThemeActive) return $_("firstRun.shell.themeSystem");
    const builtin = BUILTIN_THEMES.find((theme) => theme.id === pickedTheme);
    if (builtin?.description) return builtinThemeDescription(builtin, $_);
    return $_("firstRun.shell.themeLede");
  }
</script>

{#snippet themeSample()}
  <span class="mini-library-top"><i></i><i></i><i></i></span>
  <span class="mini-library-hero">
    <i class="mini-library-cover mini-library-hero-cover fr-toned-cover" style:--cover-hue={setupCovers.frieren.hue}>
      <img src={setupCovers.frieren.src} alt="" loading="eager" decoding="async" />
    </i>
    <span class="mini-library-hero-copy"><b></b><i></i><i></i><em></em></span>
  </span>
  <span class="mini-library-cover-grid">
    {#each sampleCovers.slice(1, 4) as cover (cover.src)}
      <i class="mini-library-cover fr-toned-cover" style:--cover-hue={cover.hue}><img src={cover.src} alt="" loading="eager" decoding="async" /></i>
    {/each}
  </span>
  <span class="mini-library-cover-grid">
    {#each sampleCovers.slice(7, 10) as cover (cover.src)}
      <i class="mini-library-cover fr-toned-cover" style:--cover-hue={cover.hue}><img src={cover.src} alt="" loading="eager" decoding="async" /></i>
    {/each}
  </span>
{/snippet}

<div class="theme-stage" bind:this={stage}>
  <div class="theme-heading-row" data-enter>
    <div class="theme-heading-copy">
      <FirstRunTitle text={$_("firstRun.shell.themeTitle")} effect="focus" />
      <p class="fr-lede theme-lede" aria-live="polite">
        {#key currentThemeDescription()}
          <span>{#each [...currentThemeDescription()] as ch, idx (idx)}<span class="theme-lede-char" style={`--k:${idx}`}>{ch}</span>{/each}</span>
        {/key}
      </p>
    </div>
    <div class="theme-heading-arrows">
      <button class="theme-scroll" class:is-dim={themesAtStart} type="button" aria-label={$_("firstRun.theme.previous")} onclick={() => scrollThemes(-1)}><CaretLeft size={15} /></button>
      <button class="theme-scroll" class:is-dim={themesAtEnd} type="button" aria-label={$_("firstRun.theme.next")} onclick={() => scrollThemes(1)}><CaretRight size={15} /></button>
    </div>
  </div>
  <div class="theme-carousel" data-enter>
    <div class="theme-row defer-previews" bind:this={themeRail} {@attach releaseDeferredPreviews} onscroll={() => { releaseHeldPreviews(); updateThemeEnds(); }} role="group" aria-label={$_("firstRun.theme.label")}>
    {#each BUILTIN_THEMES as theme, idx (theme.id)}
      {@const tokens = BUILTIN_THEME_CONTRACTS[theme.id].ep}
      <button
        type="button"
        class="theme-option"
        class:is-selected={pickedTheme === theme.id && !systemThemeActive}
        aria-pressed={pickedTheme === theme.id && !systemThemeActive}
        style={`--i:${Math.min(idx, 6)}`}
        onclick={(event) => chooseTheme(theme.id, event)}
      >
        <span class="theme-slab" aria-hidden="true" style:--slab-bg={tokens["ep-bg-base"]} style:--slab-canvas={tokens["ep-bg-canvas"]} style:--slab-lift={tokens["ep-bg-lift"]} style:--slab-ink={tokens["ep-ink-1"]} style:--slab-muted={tokens["ep-ink-3"]} style:--slab-accent={tokens["ep-accent"]}>
          <span class="mini-library-preview">
            {@render themeSample()}
          </span>
        </span>
        <span class="theme-label">{builtinThemeLabel(theme, $_)}</span>
      </button>
    {/each}
    <button type="button" class="theme-option theme-option--system" class:is-selected={systemThemeActive} aria-pressed={systemThemeActive} style="--i:6" onclick={chooseSystemTheme}>
      <span class="theme-slab theme-slab--system" aria-hidden="true" style:--slab-bg={SYSTEM_DARK_TOKENS["ep-bg-base"]} style:--slab-canvas={SYSTEM_DARK_TOKENS["ep-bg-canvas"]} style:--slab-lift={SYSTEM_DARK_TOKENS["ep-bg-lift"]} style:--slab-ink={SYSTEM_DARK_TOKENS["ep-ink-1"]} style:--slab-muted={SYSTEM_DARK_TOKENS["ep-ink-3"]} style:--slab-accent={SYSTEM_DARK_TOKENS["ep-accent"]}>
        <span class="mini-library-preview">
          {@render themeSample()}
        </span>
        <span class="mini-library-preview mini-library-preview--light-half" style:--slab-bg={SYSTEM_LIGHT_TOKENS["ep-bg-base"]} style:--slab-canvas={SYSTEM_LIGHT_TOKENS["ep-bg-canvas"]} style:--slab-lift={SYSTEM_LIGHT_TOKENS["ep-bg-lift"]} style:--slab-ink={SYSTEM_LIGHT_TOKENS["ep-ink-1"]} style:--slab-muted={SYSTEM_LIGHT_TOKENS["ep-ink-3"]} style:--slab-accent={SYSTEM_LIGHT_TOKENS["ep-accent"]}>
          {@render themeSample()}
        </span>
      </span>
      <span class="theme-label">{$_("ui_system")}</span>
    </button>
    </div>
  </div>
</div>
