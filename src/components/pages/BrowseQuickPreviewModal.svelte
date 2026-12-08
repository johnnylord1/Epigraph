<script lang="ts">
  import { onMount } from "svelte";
  import { _ } from "../../lib/i18n/runtime";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import type { Manga } from "../../lib/types";
  import { X } from "phosphor-svelte";

  let {
    manga,
    busy = false,
    onClose,
    onAddToLibrary,
    onRead,
    onOpenDetails,
  } = $props<{
    manga: Manga;
    busy?: boolean;
    onClose: () => void;
    onAddToLibrary: () => void;
    onRead: () => void;
    onOpenDetails: () => void;
  }>();

  let dialogElement: HTMLDivElement;
  let coverFailed = $state(false);

  onMount(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inerted: HTMLElement[] = [];
    let branch: HTMLElement = dialogElement;
    while (branch.parentElement) {
      const parent = branch.parentElement;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === branch || !(sibling instanceof HTMLElement) || sibling.inert) continue;
        sibling.inert = true;
        inerted.push(sibling);
      }
      branch = parent;
      if (parent === document.body) break;
    }
    const focusable = () => Array.from(dialogElement.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ));
    const firstFocusTimer = window.setTimeout(() => (focusable()[0] ?? dialogElement).focus({ preventScroll: true }));

    function handleKeydown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        dialogElement.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogElement.contains(document.activeElement))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (document.activeElement === last || !dialogElement.contains(document.activeElement))) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    document.addEventListener("keydown", handleKeydown, true);
    return () => {
      window.clearTimeout(firstFocusTimer);
      document.removeEventListener("keydown", handleKeydown, true);
      for (const sibling of inerted) sibling.inert = false;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  });
</script>

<div
  class="previewScrim"
  role="presentation"
  onclick={(event) => event.target === event.currentTarget && onClose()}
>
  <div
    class="previewDialog"
    bind:this={dialogElement}
    role="dialog"
    aria-modal="true"
    aria-labelledby="browse-preview-title"
    tabindex="-1"
  >
    <button class="previewClose ep-ib" type="button" aria-label={$_("ui_close")} onclick={onClose}>
      <X size={18} weight="regular" />
    </button>
    <div class="previewArtwork">
      {#if manga.thumbnailUrl && !coverFailed}
        <img
          src={resolveMangaCoverUrl(manga.thumbnailUrl, { context: "browse", persistence: "memory" })}
          alt=""
          loading="eager"
          decoding="async"
          onerror={() => (coverFailed = true)}
        />
      {:else}
        <div class="previewPlaceholder" aria-hidden="true">{manga.title}</div>
      {/if}
      <div class="previewFade" aria-hidden="true"></div>
    </div>
    <div class="previewBody">
      <p class="ep-eyebrow">{manga.source?.displayName ?? $_("common_browse")}</p>
      <h2 id="browse-preview-title" class="ep-work-title">{manga.title}</h2>
      <div class="previewFacts" aria-label={$_("ui_details")}>
        {#if manga.author}<span>{manga.author}</span>{/if}
        {#if manga.status}<span>{manga.status}</span>{/if}
        {#if manga.chapterCount}<span>{$_("browse_chapterShort", { count: manga.chapterCount })}</span>{/if}
      </div>
      {#if manga.description}
        <p class="previewSynopsis">{manga.description}</p>
      {/if}
      {#if manga.genre?.length}
        <div class="previewGenres" aria-label={$_("ui_genres")}>
          {#each manga.genre.slice(0, 5) as genre (genre)}<span>{genre}</span>{/each}
        </div>
      {/if}
      <div class="previewActions">
        {#if !manga.inLibrary}
          <button class="ep-btn ep-btn--primary" type="button" disabled={busy} onclick={onAddToLibrary}>{$_("ui_addToLibrary")}</button>
        {:else}
          <span class="previewSaved"><span class="ep-dot ep-dot--ok" aria-hidden="true"></span>{$_("ui_addedToLibrary")}</span>
        {/if}
        <button class="ep-btn ep-btn--ghost" type="button" disabled={busy} onclick={onRead}>{$_("ui_reader")} · 1</button>
        <button class="ep-link previewDetails" type="button" onclick={onOpenDetails}>{$_("ui_seriesDetails")}</button>
      </div>
    </div>
  </div>
</div>

<style>
  .previewScrim {
    position: fixed;
    inset: 0;
    z-index: var(--component-taste-insights-z-index);
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--ep-scrim);
  }

  .previewDialog {
    position: relative;
    display: grid;
    grid-template-columns: minmax(210px, 0.82fr) minmax(0, 1fr);
    width: min(700px, 100%);
    max-height: min(620px, 92vh);
    overflow: hidden;
    border-radius: var(--ep-radius-sheet);
    background: var(--ep-win-hair), var(--ep-win-stars), var(--ep-win-fill);
    box-shadow: var(--ep-win-shadow);
    color: var(--ep-ink-1);
  }

  .previewClose {
    position: absolute;
    top: 12px;
    right: 12px;
    z-index: var(--component-menu-z-index);
  }

  .previewArtwork { position: relative; min-height: 390px; overflow: hidden; background: var(--ep-bg-lift); }
  .previewArtwork img { width: 100%; height: 100%; min-height: 390px; object-fit: cover; }
  .previewFade { display: none; }
  .previewPlaceholder { display: grid; place-items: center; height: 100%; min-height: 390px; padding: 24px; color: var(--ep-ink-2); text-align: center; }
  .previewBody { align-self: center; max-height: 100%; overflow-y: auto; padding: 36px 34px 30px; }
  .previewBody h2 { margin: 6px 0 10px; font-size: 27px; line-height: 1.12; }
  .previewFacts { display: flex; flex-wrap: wrap; gap: 6px 12px; color: var(--ep-ink-3); font-size: 12px; }
  .previewSynopsis { margin: 18px 0 0; color: var(--ep-ink-2); line-height: 1.55; }
  .previewGenres { display: flex; flex-wrap: wrap; gap: 6px 12px; margin-top: 16px; color: var(--ep-accent); font-size: 12px; }
  .previewActions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 24px; }
  .previewSaved { display: inline-flex; align-items: center; gap: 7px; color: var(--ep-ok); }
  .previewDetails { margin-left: auto; }

  @media (max-width: 620px) {
    .previewScrim { padding: 14px; }
    .previewDialog { grid-template-columns: minmax(0, 1fr); max-height: 94vh; overflow-y: auto; }
    .previewArtwork { min-height: 190px; max-height: 30vh; }
    .previewArtwork img { min-height: 190px; }
    .previewPlaceholder { min-height: 190px; }
    .previewBody { padding: 20px; }
    .previewBody h2 { padding-right: 22px; font-size: 22px; }
    .previewDetails { margin-left: 0; }
  }
</style>
