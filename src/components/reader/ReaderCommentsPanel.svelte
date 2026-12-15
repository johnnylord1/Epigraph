<script lang="ts">
  import { onMount, tick } from "svelte";
  import { cubicIn, expoOut } from "svelte/easing";
  import type { TransitionConfig } from "svelte/transition";
  import { ArrowClockwise, X } from "phosphor-svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { prefersReducedMotion } from "../../lib/motion/motion";
  import { isDetachedReaderWindow } from "../../lib/reader/detachedChannel";
  import { commentPageUrl, commentsHost, type CommentsPosition, type ReaderCommentsTarget } from "../../lib/reader/comments";
  import {
    canShowReaderCommentsWebview, closeReaderComments, focusReaderComments, listenReaderComments,
    openReaderComments, resizeReaderComments, type ReaderCommentsBounds,
  } from "../../lib/bridge/readerComments";

  type Props = {
    target: ReaderCommentsTarget;
    position: CommentsPosition;
    /** The sheet's width on a side, or its height along the bottom, in CSS pixels; the HUD clamps it. */
    size: number;
    min: number;
    max: number;
    /** Opened from the keyboard: the close button takes focus so the sheet can be used without the pointer. */
    autofocus?: boolean;
    onposition: (position: CommentsPosition) => void;
    /** `done` marks the end of a drag or a keyboard step, when the size is worth keeping. */
    onresize: (size: number, done: boolean) => void;
    onclose: () => void;
  };

  let { target, position, size, min, max, autofocus = false, onposition, onresize, onclose }: Props = $props();

  const DOCKS: { id: CommentsPosition; label: string }[] = [
    { id: "right", label: "reader_comments_right" },
    { id: "left", label: "reader_comments_left" },
    { id: "bottom", label: "reader_comments_bottom" },
  ];
  // Light themes ask the site for its light scheme; every other theme is dark.
  const LIGHT_THEMES = new Set(["light", "mist", "sepia", "light-contrast"]);
  // A detached reader cannot reach the sources: the main window resolves the chapter's page for it.
  const fromHost = isDetachedReaderWindow();
  const sessionId = window.crypto.randomUUID();

  let status = $state<"loading" | "ready" | "unavailable" | "failed">("loading");
  let host = $state<string | null>(null);
  let dragging = $state(false);
  let panel: HTMLElement;
  let body: HTMLDivElement;
  let closeButton: HTMLButtonElement;
  let gone = false;
  let entered = false;
  let subscribed = false;
  let attempt = 0;
  let loadedKey = "";
  let frame = 0;
  let navigationTimer: ReturnType<typeof setTimeout> | undefined;

  const subtitle = $derived(status === "unavailable" ? target.title : host ?? target.title);

  function offset(dock: CommentsPosition): [number, number] {
    return dock === "right" ? [24, 0] : dock === "left" ? [-24, 0] : [0, 24];
  }

  function dockIn(_node: Element, { dock }: { dock: CommentsPosition }): TransitionConfig {
    if (prefersReducedMotion()) return { duration: 0 };
    const [x, y] = offset(dock);
    return { duration: 160, easing: expoOut, css: (t, u) => `opacity: ${t}; transform: translate(${x * u}px, ${y * u}px)` };
  }

  function dockOut(_node: Element, { dock }: { dock: CommentsPosition }): TransitionConfig {
    if (prefersReducedMotion()) return { duration: 0 };
    const [x, y] = offset(dock);
    return { duration: 120, easing: cubicIn, css: (t, u) => `opacity: ${t}; transform: translate(${x * u}px, ${y * u}px)` };
  }

  /** The site page fills the body of the sheet, in physical pixels of the window's client area. */
  function bounds(): ReaderCommentsBounds {
    const area = body.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    return {
      x: Math.round(area.x * scale), y: Math.round(area.y * scale),
      width: Math.round(area.width * scale), height: Math.round(area.height * scale),
    };
  }

  function syncBounds() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (gone || !attempt) return;
      void resizeReaderComments(sessionId, bounds()).catch(() => {});
    });
  }

  function closeNative(refocus = false) {
    clearTimeout(navigationTimer);
    void closeReaderComments(sessionId, refocus).catch(() => {});
  }

  /** Opens (or reopens) the site's page for the chapter in view. Reopening the same session replaces the page. */
  async function load() {
    if (gone) return;
    const run = ++attempt;
    const chapter = target;
    loadedKey = `${chapter.kind}:${chapter.id}`;
    clearTimeout(navigationTimer);
    status = "loading";
    host = null;
    try {
      const url = fromHost ? null : commentPageUrl(await chapter.resolve());
      if (gone || run !== attempt) return;
      if ((!url && !fromHost) || !canShowReaderCommentsWebview()) {
        status = "unavailable";
        closeNative();
        return;
      }
      host = commentsHost(url);
      const opened = await openReaderComments({
        sessionId, kind: chapter.kind, chapterId: chapter.id, url, bounds: bounds(),
        dark: !LIGHT_THEMES.has(document.documentElement.dataset.theme ?? ""),
      });
      if (gone) {
        closeNative();
        return;
      }
      if (run !== attempt) return;
      if (!opened) {
        status = "unavailable";
        return;
      }
      syncBounds();
      // The page stays hidden until it has drawn; one that never does is given up on.
      navigationTimer = setTimeout(() => {
        if (gone || run !== attempt || status !== "loading") return;
        status = "failed";
        closeNative();
      }, 20000);
    } catch {
      if (!gone && run === attempt) status = "failed";
    }
  }

  function begin() {
    if (entered && subscribed && !attempt) void load();
  }

  function entrance() {
    entered = true;
    begin();
  }

  // The reader moved to another chapter: the sheet follows it once the reader settles there.
  $effect(() => {
    const key = `${target.kind}:${target.id}`;
    const timer = setTimeout(() => { if (attempt && key !== loadedKey) void load(); }, 400);
    return () => clearTimeout(timer);
  });

  // Re-docking keeps the sheet's size, so no resize is observed: move the page along with it.
  $effect(() => {
    void position;
    void tick().then(syncBounds);
  });

  function dock(next: CommentsPosition) {
    if (next !== position) onposition(next);
  }

  function dockKey(event: KeyboardEvent, index: number) {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = DOCKS[(index + step + DOCKS.length) % DOCKS.length].id;
    dock(next);
    void tick().then(() => panel.querySelector<HTMLButtonElement>(`[data-dock="${next}"]`)?.focus());
  }

  function startDrag(event: PointerEvent) {
    if (event.button !== 0) return;
    const grip = event.currentTarget as HTMLElement;
    const root = panel.offsetParent as HTMLElement | null;
    if (!root) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    dragging = true;
    // The page's zoom scales the client rectangle but not the layout sizes the sheet is measured in.
    const box = root.getBoundingClientRect();
    const zoom = box.width / root.offsetWidth || 1;
    let latest = size;
    const move = (moved: PointerEvent) => {
      const x = (moved.clientX - box.left) / zoom;
      const y = (moved.clientY - box.top) / zoom;
      latest = position === "right" ? root.clientWidth - 16 - x : position === "left" ? x - 16 : root.clientHeight - 16 - y;
      onresize(latest, false);
    };
    const end = () => {
      dragging = false;
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
      grip.removeEventListener("pointercancel", end);
      onresize(latest, true);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
  }

  function resizeKey(event: KeyboardEvent) {
    const grow = position === "right" ? "ArrowLeft" : position === "left" ? "ArrowRight" : "ArrowUp";
    const shrink = position === "right" ? "ArrowRight" : position === "left" ? "ArrowLeft" : "ArrowDown";
    const step = event.shiftKey ? 64 : 16;
    const next = event.key === grow ? size + step : event.key === shrink ? size - step :
      event.key === "Home" ? min : event.key === "End" ? max : null;
    if (next === null) return;
    event.preventDefault();
    onresize(next, true);
  }

  function focusDiscussion() {
    void focusReaderComments(sessionId).catch(() => {});
  }

  onMount(() => {
    if (autofocus) closeButton.focus();
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncBounds);
    resizeObserver?.observe(body);
    window.addEventListener("resize", syncBounds);
    // The page opens once the sheet has arrived, so it never sits still while the sheet slides in under it.
    const fallback = setTimeout(entrance, prefersReducedMotion() ? 0 : 240);
    const subscription = listenReaderComments(sessionId, (state, pageHost) => {
      if (gone) return;
      clearTimeout(navigationTimer);
      if (state === "close") {
        // Escape inside the page: the keyboard was there, so hand it back to the reader.
        gone = true;
        closeNative(true);
        onclose();
      } else if (state === "ready") {
        status = "ready";
        host = pageHost ?? host;
      } else {
        status = "failed";
        closeNative();
      }
    }).catch(() => null).then((unlisten) => {
      subscribed = true;
      begin();
      return unlisten;
    });

    return () => {
      gone = true;
      clearTimeout(fallback);
      window.removeEventListener("resize", syncBounds);
      resizeObserver?.disconnect();
      cancelAnimationFrame(frame);
      closeNative();
      void subscription.then((unlisten) => unlisten?.());
    };
  });
</script>

<aside bind:this={panel} class="cm" data-position={position} data-reader-comments-panel aria-label={$_("reader_comments")}
  style:--cm-size={`${size}px`}
  in:dockIn={{ dock: position }} out:dockOut={{ dock: position }}
  onintroend={entrance} onoutrostart={() => { gone = true; closeNative(); }}>
  <!-- A focusable separator is the ARIA window-splitter widget; the lint rule only knows the static kind. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="cm-grip" class:drag={dragging} role="separator" tabindex="0"
    aria-label={$_("reader_comments_resize")} aria-orientation={position === "bottom" ? "horizontal" : "vertical"}
    aria-valuenow={size} aria-valuemin={min} aria-valuemax={max}
    onpointerdown={startDrag} onkeydown={resizeKey}></div>
  <header class="cm-hd">
    <span class="cm-t">{$_("reader_comments")}</span>
    {#if subtitle}<span class="cm-s" title={subtitle}>{subtitle}</span>{/if}
    <div class="cm-tools">
      <div class="cm-docks" role="radiogroup" aria-label={$_("reader_comments_position")}>
        {#each DOCKS as item, index (item.id)}
          <button type="button" role="radio" data-dock={item.id} aria-checked={item.id === position}
            tabindex={item.id === position ? 0 : -1} title={$_(item.label)} aria-label={$_(item.label)}
            onclick={() => dock(item.id)} onkeydown={(event) => dockKey(event, index)}>
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="4" y="5" width="16" height="14" rx="2.5" />
              {#if item.id === "right"}
                <path d="M14 5v14" />
                <path d="M14 5h3.5A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5H14z" fill="currentColor" stroke="none" opacity=".3" />
              {:else if item.id === "left"}
                <path d="M10 5v14" />
                <path d="M10 5H6.5A2.5 2.5 0 0 0 4 7.5v9A2.5 2.5 0 0 0 6.5 19H10z" fill="currentColor" stroke="none" opacity=".3" />
              {:else}
                <path d="M4 13.5h16" />
                <path d="M4 13.5h16v3A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" fill="currentColor" stroke="none" opacity=".3" />
              {/if}
            </svg>
          </button>
        {/each}
      </div>
      <button type="button" title={$_("reader_comments_reload")} aria-label={$_("reader_comments_reload")} onclick={load}>
        <ArrowClockwise size={15} />
      </button>
      <button bind:this={closeButton} type="button" title={$_("reader_comments_close")} aria-label={$_("reader_comments_close")} onclick={onclose}>
        <X size={13} />
      </button>
    </div>
  </header>
  <div class="cm-body" bind:this={body} aria-busy={status === "loading"}>
    {#if status === "ready"}
      <button class="cm-focus" type="button" onfocus={focusDiscussion} onclick={focusDiscussion}>{$_("reader_comments_focus")}</button>
    {:else}
      {#if status === "loading"}<span class="cm-load" aria-hidden="true"><i></i></span>{/if}
      <p class="cm-msg" role="status">
        {status === "loading" ? $_("reader_comments_loading") : status === "unavailable" ? $_("reader_comments_unavailable") : $_("reader_comments_error")}
      </p>
      {#if status === "failed"}
        <button class="cm-retry" type="button" onclick={load}>{$_("reader_comments_retry")}</button>
      {/if}
    {/if}
  </div>
</aside>

<style>
  /* A sheet cut from the same frost as the reader's other panels, docked under the top bar on a side or along the
     bottom. The site's page is a native view laid over the body; the 10px foot keeps the rounded corners clear of it. */
  .cm {
    position: absolute;
    z-index: calc(var(--component-reader-chrome-z-index) + 2);
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    border-radius: var(--ep-radius-layer);
    background: var(--ep-reader-panel-bg, var(--ep-reader-frost));
    box-shadow: var(--ep-reader-panel-shadow, var(--ep-shadow-overlay));
    backdrop-filter: var(--reader-popover-blur);
    -webkit-backdrop-filter: var(--reader-popover-blur);
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    pointer-events: auto;
  }

  .cm[data-position="right"] { top: 52px; right: 16px; bottom: 16px; width: var(--cm-size); }
  .cm[data-position="left"] { top: 52px; left: 16px; bottom: 16px; width: var(--cm-size); }
  .cm[data-position="bottom"] { right: 16px; bottom: 16px; left: 16px; height: var(--cm-size); }

  .cm-hd {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    min-width: 0;
    height: 44px;
    padding: 0 8px 0 18px;
  }

  .cm-t {
    flex: none;
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
  }

  .cm-s {
    min-width: 0;
    overflow: hidden;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* in a narrow sheet the site's name gives way to the tools */
  @container (max-width: 359px) {
    .cm-s { display: none; }
  }

  .cm-tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
    margin-left: auto;
  }

  .cm-tools button {
    position: relative;
    display: grid;
    width: 26px;
    height: 26px;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    color: var(--ep-ink-2);
    cursor: pointer;
    transition: background var(--component-reader-transition-fast), color var(--component-reader-transition-fast);
  }

  .cm-tools button:hover {
    background: var(--ep-hover);
    color: var(--ep-ink-1);
  }

  .cm-tools button:focus-visible,
  .cm-retry:focus-visible,
  .cm-grip:focus-visible {
    outline: 0;
    box-shadow: var(--reader-focus-ring);
  }

  /* the three places read as one choice: quiet icons, the current one in full ink over a short accent underline */
  .cm-docks {
    display: flex;
    margin-right: 8px;
  }

  .cm-docks button { color: var(--ep-ink-3); }
  .cm-docks button[aria-checked="true"] { background: none; color: var(--ep-ink-1); }

  .cm-docks button::after {
    position: absolute;
    bottom: 1px;
    left: 50%;
    width: 12px;
    height: 2px;
    margin-left: -6px;
    border-radius: 1px;
    background: var(--ep-accent);
    content: "";
    opacity: 0;
    transform: scaleX(0);
    transition: transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.18s;
  }

  .cm-docks button[aria-checked="true"]::after {
    opacity: 1;
    transform: none;
  }

  .cm-body {
    position: relative;
    flex: 1;
    min-height: 0;
    margin-bottom: 10px;
  }

  /* the site page stays hidden until it has drawn; a hairline runs under the header meanwhile */
  .cm-load {
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    overflow: hidden;
  }

  .cm-load i {
    position: absolute;
    inset: 0 auto 0 0;
    width: 32%;
    border-radius: 1px;
    background: var(--ep-accent);
    animation: cm-run 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }

  @keyframes cm-run {
    from { transform: translateX(-100%); }
    to { transform: translateX(320%); }
  }

  .cm-msg {
    margin: 0;
    padding: 18px 18px 0;
    color: var(--ep-ink-2);
    font-size: 13px;
    line-height: 19px;
  }

  .cm-retry {
    margin: 8px 0 0 18px;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-sm);
    background: none;
    color: var(--ep-accent);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    line-height: 19px;
    cursor: pointer;
  }

  .cm-retry:hover { text-decoration: underline; }

  .cm-focus {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    border: 0;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* the inner edge drags to resize: a strip straddling the edge, mostly outside the site page (which takes every
     pointer inside its own rectangle), with a short line that shows on hover and lights up while dragging */
  .cm-grip {
    position: absolute;
    z-index: 1;
    top: 0;
    bottom: 0;
    left: -7px;
    width: 9px;
    border-radius: var(--ep-radius-sm);
    cursor: col-resize;
    touch-action: none;
  }

  .cm[data-position="left"] .cm-grip { right: -7px; left: auto; }
  .cm[data-position="bottom"] .cm-grip { inset: -7px 0 auto; width: auto; height: 9px; cursor: row-resize; }

  .cm-grip::after {
    position: absolute;
    top: 50%;
    left: 3px;
    width: 2px;
    height: 36px;
    margin-top: -18px;
    border-radius: 1px;
    background: var(--ep-ink-3);
    content: "";
    opacity: 0;
    transition: opacity var(--component-reader-transition-fast), background var(--component-reader-transition-fast);
  }

  .cm[data-position="bottom"] .cm-grip::after { top: 3px; left: 50%; width: 36px; height: 2px; margin: 0 0 0 -18px; }
  .cm-grip:hover::after, .cm-grip.drag::after, .cm-grip:focus-visible::after { opacity: 1; }
  .cm-grip.drag::after, .cm-grip:focus-visible::after { background: var(--ep-accent); }

  @media (max-width: 720px) {
    .cm[data-position="right"], .cm[data-position="left"] { top: 60px; }
  }

  @media (prefers-reduced-motion: reduce) {
    .cm-load i { animation-duration: 2.4s; }
    .cm-docks button::after { transition: none; }
  }

  :global(html[data-epigraph-reduced-motion="true"]) .cm-load i { animation-duration: 2.4s; }
  :global(html[data-epigraph-reduced-motion="true"]) .cm-docks button::after { transition: none; }
</style>
