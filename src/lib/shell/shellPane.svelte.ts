import type { Snippet } from "svelte";
import { prefersReducedMotion } from "../motion/motion";

// A page can dock one side pane in the window's third column, outside the canvas (Browse → Search's Taste profile).
// The page hands its markup over as a snippet so the pane keeps the page's own styles and state; the shell owns the
// column, the glide and the hide/show choice. The pane shows by default on wide windows and stays hidden on narrow
// ones until asked for. The choice lasts for the session.
export const PANE_WIDE_MIN = 1180;
export const PANE_GLIDE_MS = 320;

class ShellPane {
  owner = $state<string | null>(null);
  content = $state.raw<Snippet | null>(null);
  label = $state("");
  wide = $state(typeof window === "undefined" || window.innerWidth >= PANE_WIDE_MIN);
  choice = $state<boolean | null>(null);
  gliding = $state(false);
  #glideTimer: ReturnType<typeof setTimeout> | undefined;

  open = $derived(this.choice ?? this.wide);

  toggle() {
    this.choice = !this.open;
    if (prefersReducedMotion()) return;
    this.gliding = true;
    clearTimeout(this.#glideTimer);
    this.#glideTimer = setTimeout(() => {
      this.gliding = false;
    }, PANE_GLIDE_MS);
  }

  /** Docks `content` for the page `owner`; returns the cleanup that takes it down again. */
  mount(owner: string, content: Snippet, label: string) {
    this.owner = owner;
    this.content = content;
    this.label = label;
    return () => {
      if (this.content !== content) return;
      this.owner = null;
      this.content = null;
    };
  }
}

export const shellPane = new ShellPane();
