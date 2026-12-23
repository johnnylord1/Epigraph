<script lang="ts">
  import { onMount } from "svelte";
  import { Check, Folder, Play, Plus, CaretRight } from "phosphor-svelte";
  import { _, translate } from "../../lib/i18n/runtime";
  import { currentAppLocale, formatWorkStatus } from "../../lib/i18n/format";
  import {
    createFolder as createServerFolder,
    fetchFoldersWithMangaIds,
    fetchStoredChapters,
    fetchStoredManga,
    setMangaFolders,
  } from "../../lib/library/workFolders";
  import { cache, CACHE_GROUPS } from "../../lib/cache";
  import { comicSourceName } from "../../lib/library/comicFilters";
  import { getCategoryDisplayName, normalizeCategories } from "../../lib/library/categories";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { fetchSourceMangaChapters, fetchSourceMangaDetails } from "../../lib/manga/runtime";
  import { genreDisplayLabel } from "../../lib/recommendations/genreLabels";
  import { addToast, setCategories, store } from "../../store/state.svelte";
  import type { Category, Chapter, Manga } from "../../lib/types";
  import Cover from "../ui/Cover.svelte";
  import LangFlag from "../ui/LangFlag.svelte";

  // browse-preview.html: a 700px dialog-weight layer over Browse. Esc or a click outside closes it.
  let {
    manga,
    busy = false,
    onClose,
    onSetInLibrary,
    onRead,
    onOpenDetails,
  }: {
    manga: Manga;
    busy?: boolean;
    onClose: () => void;
    /** Resolves true once the library holds (or no longer holds) the work. */
    onSetInLibrary: (inLibrary: boolean) => Promise<boolean>;
    /** The chapter to open and the list it belongs to, or nothing while the list is still loading. */
    onRead: (chapter?: Chapter, chapters?: Chapter[]) => void;
    onOpenDetails: (options?: { linkPicker?: boolean }) => void;
  } = $props();

  const ONGOING_STATUSES = new Set(["ongoing", "releasing", "publishing", "current"]);
  const UNREAD_MARK = "\u0000";

  let dialogElement: HTMLDivElement;
  let folderWrap = $state<HTMLSpanElement | null>(null);
  let folderButton = $state<HTMLButtonElement | null>(null);
  let details = $state.raw<Manga | null>(null);
  let chapters = $state.raw<Chapter[]>([]);
  let chaptersLoaded = $state(false);
  let synopsisOpen = $state(false);
  let synopsisOverflows = $state(false);
  let folderMenuOpen = $state(false);
  let folderMenuEnd = $state(false);
  let folderMenuUp = $state(false);
  let folderBusy = $state(false);
  let creatingFolder = $state(false);
  let newFolderName = $state("");

  // A browse result carries the title, cover, status and genres; the source's details fill in the rest.
  const work = $derived<Manga>({
    ...manga,
    author: details?.author || manga.author,
    artist: details?.artist || manga.artist,
    description: details?.description || manga.description,
    genre: details?.genre?.length ? details.genre : manga.genre,
    status: details?.status && details.status.toUpperCase() !== "UNKNOWN" ? details.status : manga.status,
  });
  const coverUrl = $derived(
    work.thumbnailUrl ? resolveMangaCoverUrl(work.thumbnailUrl, { context: "browse", persistence: "memory" }) : "",
  );
  const status = $derived(work.status && work.status.toUpperCase() !== "UNKNOWN" ? work.status : "");
  const statusOngoing = $derived(ONGOING_STATUSES.has(status.toLowerCase().replace(/[\s_-]+/g, "")));
  const genres = $derived((work.genre ?? []).slice(0, 4).map((genre) => genreDisplayLabel(genre, currentAppLocale())).join(" · "));
  const synopsis = $derived(work.description?.replace(/\s+/g, " ").trim() ?? "");

  // Read where the reader left off, as the work's page does; a fresh work starts at chapter 1.
  const readTarget = $derived.by(() => {
    if (!chapters.length) return null;
    const inProgress = chapters.find((chapter) => !chapter.isRead && (chapter.lastPageRead ?? 0) > 0);
    if (inProgress) return { chapter: inProgress, continuing: true };
    let lastReadIndex = -1;
    chapters.forEach((chapter, index) => { if (chapter.isRead) lastReadIndex = index; });
    if (lastReadIndex >= 0) {
      const next = chapters.find((chapter, index) => !chapter.isRead && index > lastReadIndex) ?? chapters.find((chapter) => !chapter.isRead);
      if (next) return { chapter: next, continuing: true };
    }
    return { chapter: chapters.find((chapter) => chapter.chapterNumber === 1) ?? chapters[0], continuing: false };
  });
  const readLabel = $derived.by(() => {
    const target = readTarget;
    const number = target ? chapterNumberText(target.chapter) : "1";
    return target?.continuing
      ? $_("browse_preview_continueChapter", { number })
      : $_("browse_preview_readChapter", { number });
  });

  const scanlator = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const chapter of chapters) {
      const name = chapter.scanlator?.trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    let best = "";
    let bestCount = 0;
    for (const [name, count] of counts) {
      if (count > bestCount) { best = name; bestCount = count; }
    }
    return best;
  });
  const publishedYear = $derived.by(() => {
    let earliest = Infinity;
    for (const chapter of chapters) {
      const time = uploadTime(chapter.uploadDate);
      if (time > 0 && time < earliest) earliest = time;
    }
    return Number.isFinite(earliest) ? String(new Date(earliest).getFullYear()) : "";
  });
  const unreadCount = $derived(chapters.filter((chapter) => !chapter.isRead).length);
  const unreadParts = $derived(
    $_("browse_preview_unreadOf", { unread: UNREAD_MARK, total: chapters.length }).split(UNREAD_MARK),
  );
  const chapterTotal = $derived(chaptersLoaded ? chapters.length : (work.chapterCount ?? 0));

  const folders = $derived(store.categories.filter((category) => category.id !== 0));

  function chapterNumberText(chapter: Chapter) {
    if (Number.isFinite(chapter.chapterNumber) && chapter.chapterNumber >= 0) return String(chapter.chapterNumber);
    return String(Math.max(1, chapters.indexOf(chapter) + 1));
  }

  function uploadTime(value: string | null | undefined) {
    if (!value) return 0;
    const numeric = Number(value);
    const time = Number.isFinite(numeric) ? numeric : Date.parse(value);
    return Number.isFinite(time) ? time : 0;
  }

  function folderHolds(category: Category) {
    return (category.mangas?.nodes ?? []).some((entry) => entry.id === manga.id);
  }

  function folderCount(category: Category) {
    return (category.mangas?.nodes ?? []).filter((entry) => entry.inLibrary !== false).length;
  }

  function errorBody(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }

  async function loadDetails(id: number, sourceId: string | null | undefined, signal: AbortSignal) {
    try {
      const response = await fetchSourceMangaDetails({ id, sourceId }, signal);
      if (!signal.aborted && response?.fetchManga?.manga) details = response.fetchManga.manga;
      return;
    } catch {
      if (signal.aborted) return;
    }
    try {
      const stored = await fetchStoredManga(id, signal);
      if (!signal.aborted && stored) details = stored;
    } catch {
      // The browse result stays: title, cover, status and genres are enough for a preview.
    }
  }

  async function loadChapters(id: number, sourceId: string | null | undefined, signal: AbortSignal) {
    let nodes: Chapter[] = [];
    try {
      nodes = await fetchStoredChapters(id, signal);
    } catch {
      if (signal.aborted) return;
    }
    // A work outside the library has no stored chapters yet; ask its source.
    if (!nodes.length) {
      try {
        const response = await fetchSourceMangaChapters({ mangaId: id, sourceId }, signal);
        nodes = response?.fetchChapters?.chapters ?? [];
      } catch {
        if (signal.aborted) return;
      }
    }
    if (signal.aborted) return;
    chapters = [...nodes].sort((left, right) => left.sourceOrder - right.sourceOrder);
    chaptersLoaded = true;
  }

  async function loadFolders() {
    try {
      const nodes = await fetchFoldersWithMangaIds();
      if (nodes) setCategories(normalizeCategories(nodes));
    } catch {
      // The folders the app already knows stay listed.
    }
  }

  function toggleFolderMenu() {
    if (folderMenuOpen) {
      closeFolderMenu(false);
      return;
    }
    folderMenuEnd = false;
    folderMenuUp = false;
    folderMenuOpen = true;
    void loadFolders();
  }

  // The menu opens down and to the right of the button, as in the mockup. A long
  // read label or a short synopsis can push it past the dialog, which clips it,
  // so it then opens leftward or upward instead.
  function placeFolderMenu(node: HTMLElement) {
    let end = false;
    let up = false;
    const place = () => {
      const menu = node.getBoundingClientRect();
      const box = dialogElement.getBoundingClientRect();
      if (!end && menu.right > box.right) folderMenuEnd = end = true;
      if (!up && menu.bottom > box.bottom) folderMenuUp = up = true;
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(node);
    return () => observer.disconnect();
  }

  function closeFolderMenu(restoreFocus: boolean) {
    folderMenuOpen = false;
    creatingFolder = false;
    newFolderName = "";
    if (restoreFocus) folderButton?.focus({ preventScroll: true });
  }

  function closeFolderMenuOutside(event: PointerEvent) {
    if (folderMenuOpen && folderWrap && !folderWrap.contains(event.target as Node)) closeFolderMenu(false);
  }

  // Filing a work in a folder puts it in the library first.
  async function ensureInLibrary() {
    return manga.inLibrary || (await onSetInLibrary(true));
  }

  async function toggleFolder(category: Category) {
    if (folderBusy) return;
    folderBusy = true;
    try {
      if (!(await ensureInLibrary())) return;
      const holds = folderHolds(category);
      await setMangaFolders(manga.id, holds ? [] : [category.id], holds ? [category.id] : []);
      setCategories(store.categories.map((entry) => {
        if (entry.id !== category.id) return entry;
        const nodes = entry.mangas?.nodes ?? [];
        return {
          ...entry,
          mangas: { nodes: holds ? nodes.filter((node) => node.id !== manga.id) : [...nodes, { ...manga, inLibrary: true }] },
        };
      }));
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
      void loadFolders();
    } catch (error) {
      addToast({ kind: "info", title: translate("outcomes_failed"), body: errorBody(error) });
    } finally {
      folderBusy = false;
    }
  }

  async function createFolder(event: SubmitEvent) {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name || folderBusy) return;
    folderBusy = true;
    try {
      if (!(await ensureInLibrary())) return;
      const folder = await createServerFolder(name);
      await setMangaFolders(manga.id, [folder.id], []);
      cache.clearGroup(CACHE_GROUPS.LIBRARY);
      creatingFolder = false;
      newFolderName = "";
      await loadFolders();
    } catch (error) {
      addToast({ kind: "info", title: translate("outcomes_failed"), body: errorBody(error) });
    } finally {
      folderBusy = false;
    }
  }

  function read() {
    if (!chaptersLoaded) {
      onRead();
      return;
    }
    onRead(readTarget?.chapter, chapters);
  }

  // The page canvas is its own stacking context under the sidebar and title bar,
  // so the scrim moves to <body> to cover the whole window. Attachments run
  // before onMount, so the inert pass below already sees it there.
  function portalToBody(node: HTMLElement) {
    document.body.append(node);
    return () => node.remove();
  }

  function focusOnMount(node: HTMLInputElement) {
    node.focus({ preventScroll: true });
  }

  // Show more appears only when the synopsis runs past its three lines.
  function watchSynopsis(node: HTMLElement) {
    const check = () => {
      if (!node.classList.contains("is-open")) synopsisOverflows = node.scrollHeight > node.clientHeight + 1;
    };
    check();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(check);
    observer.observe(node);
    return () => observer.disconnect();
  }

  onMount(() => {
    const controller = new AbortController();
    void loadDetails(manga.id, manga.source?.id, controller.signal);
    void loadChapters(manga.id, manga.source?.id, controller.signal);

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
      'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ));
    const firstFocusTimer = window.setTimeout(() => (focusable()[0] ?? dialogElement).focus({ preventScroll: true }));

    function handleKeydown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        // Esc closes the folder menu first, then the preview.
        if (folderMenuOpen) closeFolderMenu(true);
        else onClose();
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
      controller.abort();
      window.clearTimeout(firstFocusTimer);
      document.removeEventListener("keydown", handleKeydown, true);
      for (const sibling of inerted) sibling.inert = false;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  });
</script>

<svelte:document onpointerdown={closeFolderMenuOutside} />

<div class="previewAnchor">
  <div
    {@attach portalToBody}
    class="previewScrim"
    role="presentation"
    onclick={(event) => event.target === event.currentTarget && onClose()}
  >
    <div
      class="previewDialog ep-layer--dlg"
      bind:this={dialogElement}
      role="dialog"
      aria-modal="true"
      aria-labelledby="browse-preview-title"
      tabindex="-1"
    >
      <div class="previewHero">
        <div class="previewCover"><Cover src={coverUrl} size="hero" /></div>
        <div class="previewHead">
          <p class="previewSource">
            <LangFlag lang={work.source?.lang} />
            <span>{comicSourceName(work.source) || $_("common_browse")}</span>
            {#if status}
              <span aria-hidden="true">·</span>
              <span class={["previewStatus", statusOngoing && "is-ongoing"]}>{formatWorkStatus(status)}</span>
            {/if}
          </p>
          <h2 id="browse-preview-title" class="ep-work-title">{work.title}</h2>
          {#if work.author || work.artist}
            <p class="previewBy">{work.author || work.artist}</p>
          {/if}
          {#if genres}
            <p class="previewGenres">{genres}</p>
          {/if}
          {#if synopsis}
            <p class={["previewSynopsis", synopsisOpen && "is-open"]} {@attach watchSynopsis}>{synopsis}</p>
            {#if synopsisOverflows || synopsisOpen}
              <button class="ep-link previewMore" type="button" aria-expanded={synopsisOpen} onclick={() => (synopsisOpen = !synopsisOpen)}>
                {synopsisOpen ? $_("ui_showLess") : $_("ui_showMore")}
              </button>
            {/if}
          {/if}
          <div class="previewActions">
            {#if work.inLibrary}
              <button class="ep-btn ep-btn--primary" type="button" disabled={busy} onclick={read}>
                <Play size={15} weight="fill" />{readLabel}
              </button>
              <button class="ep-btn previewInLibrary" type="button" disabled={busy} aria-pressed="true" onclick={() => onSetInLibrary(false)}>
                <Check size={15} weight="bold" />{$_("browse_preview_inLibrary")}
              </button>
            {:else}
              <button class="ep-btn ep-btn--primary" type="button" disabled={busy} onclick={() => onSetInLibrary(true)}>
                <Plus size={15} weight="bold" />{$_("ui_addToLibrary")}
              </button>
              <button class="ep-btn" type="button" disabled={busy} onclick={read}>
                <Play size={15} weight="fill" />{readLabel}
              </button>
            {/if}
            <span class="previewFolder" bind:this={folderWrap}>
              <button
                class={["ep-ib", folderMenuOpen && "is-active"]}
                type="button"
                bind:this={folderButton}
                aria-label={$_("ui_addToFolder")}
                title={$_("ui_addToFolder")}
                aria-haspopup="menu"
                aria-expanded={folderMenuOpen}
                onclick={toggleFolderMenu}
              >
                <Folder size={17} />
              </button>
              {#if folderMenuOpen}
                <div
                  class={["previewMenu ep-layer", folderMenuEnd && "is-end", folderMenuUp && "is-up"]}
                  {@attach placeFolderMenu}
                  role="menu" aria-label={$_("ui_addToFolder")} aria-busy={folderBusy}>
                  {#each folders as folder (folder.id)}
                    {@const holds = folderHolds(folder)}
                    <button
                      class={["previewMenuRow", holds && "is-held"]}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={holds}
                      disabled={folderBusy}
                      onclick={() => toggleFolder(folder)}
                    >
                      {#if holds}<Check size={15} weight="bold" />{:else}<Folder size={15} />{/if}
                      <span class="previewMenuName">{getCategoryDisplayName(folder)}</span>
                      <span class="previewMenuCount">{folderCount(folder)}</span>
                    </button>
                  {/each}
                  {#if folders.length}<div class="previewMenuSep" role="separator"></div>{/if}
                  {#if creatingFolder}
                    <form class="previewMenuRow previewMenuNew" onsubmit={createFolder}>
                      <Plus size={15} weight="bold" />
                      <input
                        bind:value={newFolderName}
                        placeholder={$_("ui_folderName")}
                        aria-label={$_("ui_folderName")}
                        disabled={folderBusy}
                        {@attach focusOnMount}
                      />
                    </form>
                  {:else}
                    <button class="previewMenuRow is-accent" type="button" role="menuitem" onclick={() => (creatingFolder = true)}>
                      <Plus size={15} weight="bold" />{$_("ui_newFolder")}
                    </button>
                  {/if}
                </div>
              {/if}
            </span>
          </div>
        </div>
      </div>

      {#if chapterTotal || work.artist || scanlator || publishedYear}
        <dl class="previewFacts">
          {#if chapterTotal}
            <div>
              {#if work.inLibrary && chaptersLoaded}
                <dt>{$_("detail_stats_unread")}</dt>
                <dd>{unreadParts[0]}<span class="previewUnread">{unreadCount}</span>{unreadParts[1] ?? ""}</dd>
              {:else}
                <dt>{$_("detail_stats_chapters")}</dt>
                <dd>{chapterTotal}</dd>
              {/if}
            </div>
          {/if}
          {#if work.artist}<div><dt>{$_("ui_artist")}</dt><dd>{work.artist}</dd></div>{/if}
          {#if scanlator}<div><dt>{$_("preview_scanlator")}</dt><dd>{scanlator}</dd></div>{/if}
          {#if publishedYear}<div><dt>{$_("ui_published")}</dt><dd>{publishedYear}</dd></div>{/if}
        </dl>
      {/if}

      <div class="previewFoot">
        <button class="ep-link previewLink" type="button" onclick={() => onOpenDetails({ linkPicker: true })}>
          {$_("ui_linkAsSameSeries")}
        </button>
        <button class="ep-btn ep-btn--ghost previewDetails" type="button" onclick={() => onOpenDetails()}>
          {$_("browse_preview_openDetails")}<CaretRight size={15} />
        </button>
      </div>
    </div>
  </div>
</div>

<style>
  .previewAnchor { display: contents; }

  /* Lives in <body> while open, so it restates the shell's type. */
  .previewScrim {
    position: fixed;
    inset: 0;
    z-index: var(--component-taste-insights-z-index);
    display: grid;
    place-items: center;
    padding: 32px;
    background: var(--ep-scrim);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 13px;
    line-height: 18px;
    letter-spacing: -0.003em;
    animation: previewScrimIn 200ms ease both;
  }

  .previewDialog {
    width: min(700px, 100%);
    max-height: calc(100vh - 64px);
    overflow-y: auto;
    scrollbar-width: none;
    padding: 28px 30px 20px;
    color: var(--ep-ink-1);
    animation: previewIn 220ms var(--ep-ease-out) both;
  }

  .previewDialog:focus { outline: none; }

  .previewHero {
    display: grid;
    grid-template-columns: 156px minmax(0, 1fr);
    gap: 24px;
    align-items: stretch;
  }

  .previewCover { align-self: start; width: 156px; }

  /* The text column starts level with the cover and its actions sit on the
     cover's bottom edge, so no empty band opens above the title. */
  .previewHead {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .previewSource {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 18px;
  }

  .previewStatus.is-ongoing { color: var(--ep-ok); }

  .previewHead h2 {
    margin: 8px 0 0;
    font-size: 30px;
    line-height: 34px;
    text-wrap: balance;
  }

  .previewBy {
    margin: 4px 0 0;
    color: var(--ep-ink-2);
    font: italic 400 16px/22px var(--ep-font-display);
  }

  .previewGenres {
    margin: 12px 0 0;
    color: var(--ep-ink-2);
    font-size: 12.5px;
    line-height: 18px;
  }

  .previewActions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: auto;
    padding-top: 18px;
  }

  .previewInLibrary :global(svg) { color: var(--ep-ok); }

  .previewFolder { position: relative; }

  .previewMenu {
    top: 38px;
    left: -6px;
    z-index: var(--component-menu-z-index);
    width: 220px;
    max-height: 216px;
    overflow-y: auto;
    scrollbar-width: none;
    padding: 6px;
    animation: previewMenuIn 160ms var(--ep-ease-out) both;
  }

  .previewMenu.is-end {
    left: auto;
    right: -6px;
  }

  .previewMenu.is-up {
    top: auto;
    bottom: 38px;
  }

  .previewMenuRow {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 34px;
    padding: 0 10px;
    border-radius: 7px;
    background: transparent;
    color: var(--ep-ink-1);
    font-size: 13px;
    text-align: left;
  }

  .previewMenuRow:hover:not(:disabled):not(.previewMenuNew) { background: var(--ep-hover); }
  .previewMenuRow:focus-visible { outline: 1.5px solid var(--ep-accent); outline-offset: -1.5px; }
  .previewMenuRow :global(svg) { flex: none; color: var(--ep-ink-3); }
  .previewMenuRow.is-held :global(svg),
  .previewMenuRow.is-accent,
  .previewMenuRow.is-accent :global(svg) { color: var(--ep-accent); }
  .previewMenuName { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .previewMenuCount { color: var(--ep-ink-3); font-size: 11px; font-variant-numeric: tabular-nums; }
  .previewMenuSep { height: 1px; margin: 6px 10px; background: var(--ep-line); }

  .previewMenuNew input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-1);
    font: inherit;
    outline: none;
  }

  .previewMenuNew input::placeholder { color: var(--ep-ink-3); }

  .previewSynopsis {
    display: -webkit-box;
    margin: 14px 0 0;
    overflow: hidden;
    color: var(--ep-ink-2);
    line-height: 21px;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }

  .previewSynopsis.is-open {
    display: block;
    -webkit-line-clamp: unset;
    line-clamp: unset;
  }

  .previewMore {
    align-self: flex-start;
    margin-top: 4px;
    font-size: 12.5px;
    line-height: 18px;
  }

  .previewFacts {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px 20px;
    margin: 22px 0 0;
  }

  .previewFacts dt {
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 18px;
  }

  .previewFacts dd {
    margin: 2px 0 0;
    overflow: hidden;
    font-weight: 500;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .previewUnread { color: var(--ep-accent); }

  .previewFoot {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 22px;
  }

  .previewLink {
    margin-right: auto;
    font-size: 12px;
  }

  .previewDetails { gap: 6px; }

  @keyframes previewScrimIn {
    from { opacity: 0; }
  }

  @keyframes previewIn {
    from { opacity: 0; transform: translateY(10px) scale(0.98); }
  }

  @keyframes previewMenuIn {
    from { opacity: 0; transform: translateY(-4px) scale(0.97); }
  }

  /* Dialogs grow 10% from a 1600px window (DESIGN.md · Dialogs). */
  @media (min-width: 1600px) {
    .previewDialog {
      zoom: 1.1;
      max-height: calc((100vh - 64px) / 1.1);
    }
  }

  @media (max-width: 899px) {
    .previewHero { grid-template-columns: 112px minmax(0, 1fr); gap: 18px; }
    .previewCover { width: 112px; }
    .previewHead h2 { font-size: 24px; line-height: 28px; }
    .previewFacts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }

  /* Under 760px the preview fills the window. */
  @media (max-width: 759px) {
    .previewScrim { padding: 0; }
    .previewDialog { width: 100%; height: 100vh; max-height: 100vh; border-radius: 0; }
  }
</style>
