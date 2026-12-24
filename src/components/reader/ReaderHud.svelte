<script lang="ts" module>
  /** A reader's own zoom, driven from the view popover and Ctrl + mouse wheel. */
  export type ReaderHudZoom = {
    value: number;
    min: number;
    max: number;
    step: number;
    label: string;
    set: (value: number) => void;
  };
</script>

<script lang="ts">
  import { _, appliedAppLanguage } from "../../lib/i18n/runtime";
  import { tick, type Snippet } from "svelte";
  import {
    AppWindow, ArrowsDownUp, ArrowSquareOut, CaretLeft, CaretRight, BookmarkSimple, ChatTeardrop, Compass, DotsThree, DownloadSimple, Globe, Info, ListBullets,
    MagnifyingGlass, Play, SlidersHorizontal, SpeakerHigh, TextAa,
  } from "phosphor-svelte";
  import { store, updateSettings } from "../../store/state.svelte";
  import { READER_BRIGHTNESS_SETTING_KEY, type ReaderKind } from "../../lib/reader/readerSettingsScope";
  import { readerChromeSettings, type ReaderChromeAction } from "../../lib/reader/readerChrome";
  import {
    clampCommentsSize, commentsBadge, readCommentsPosition, readCommentsSize, readerCommentsStorage, saveCommentsPosition,
    saveCommentsSize, type CommentsPosition, type ReaderCommentsTarget,
  } from "../../lib/reader/comments";
  import { chapterCommentsCount, chapterPageUrl } from "../../lib/reader/commentsCount";
  import type { ReaderCommentsCount } from "../../lib/bridge/readerComments";
  import WindowControlsInline from "../layout/WindowControlsInline.svelte";
  import ReaderChapterSheet, { type ReaderChapterItem } from "./ReaderChapterSheet.svelte";
  import ReaderCommentsPanel from "./ReaderCommentsPanel.svelte";
  import ReaderPanelSlider from "./ReaderPanelSlider.svelte";
  import "./readerPanel.css";

  type ReaderInspectorTab = { id: string; label: string };

  type Props = {
    title?: string;
    chapterTitle?: string;
    progressLabel?: string;
    /** Follows the progress in the bar, as in reader-text.html: "41% · 12 min left in chapter". */
    progressNote?: string;
    /** The scrubber tip's text for a value; the value itself when unset. */
    scrubTip?: (value: number) => string;
    sliderValue?: number;
    sliderMax?: number;
    sliderPct?: number;
    showPageNumber?: boolean;
    pageNumberLabel?: string;
    pageCountTotal?: number;
    bookmarkPct?: number | null;
    isBookmarked?: boolean;
    uiVisible?: boolean;
    rtl?: boolean;
    /** Selects which reader's brightness this HUD reads and writes. */
    readerKind?: ReaderKind;
    /** Shown beside brightness when set; the reader keeps its own range and applies the value. */
    zoom?: ReaderHudZoom;
    scrollable?: boolean;
    /** The chapter's end page reads on its own: no bottom bar under it. */
    bottomBarHidden?: boolean;
    speechPlaying?: boolean;
    /** Reading aloud is playing or paused mid-way; the speech bar shows only then. */
    speechActive?: boolean;
    scrollContainer?: HTMLElement | null;
    actionHandlers?: Partial<Record<ReaderChromeAction, () => void>>;
    autoScrolling?: boolean;
    onMouseMove?: (event: MouseEvent) => void;
    onHudMouseEnter?: () => void;
    onHudMouseLeave?: () => void;
    onclose?: () => void;
    onprevchapter?: () => void;
    onnextchapter?: () => void;
    prevChapterLabel?: string;
    nextChapterLabel?: string;
    prevChapterDisabled?: boolean;
    nextChapterDisabled?: boolean;
    onjump?: (val: number) => void;
    onbookmark?: () => void;
    /** Moves this reader into its own window; the button is shown only when set. */
    ondetach?: () => void;
    /** Opens the chapter's page on its site, in the app's web view or the system browser. More offers both only
     * when this is set and the chapter in view has a public page. */
    onopenpage?: (url: string, where: "webview" | "browser") => void;
    /** Opens the title's detail page; More ends with "Title details" when set, otherwise with Back. */
    ondetails?: () => void;
    /** The chapter in view, for the comments sheet; the Comments action is shown only when set. */
    comments?: ReaderCommentsTarget;
    toolsOpen?: boolean;
    inspectorTabs?: ReaderInspectorTab[];
    inspectorTab?: string;
    inspectorActionLabel?: string;
    inspectorActionActive?: boolean;
    /** a scope switch stays as quiet as a label until it is on */
    inspectorActionQuiet?: boolean;
    inspectorActionTitle?: string;
    /** The head's action reads as a status: a mint dot and the label (reading aloud is playing). */
    inspectorActionPlaying?: boolean;
    oninspectoraction?: () => void;
    chapterItems?: ReaderChapterItem[];
    chapterActionLabel?: string;
    /** The head's count beside the title; chapters default to "current / total". */
    chapterCountLabel?: string;
    chapterEmptyLabel?: string;
    /** The footer's meta at the right; chapters default to "N unread". */
    chapterFooterLabel?: string;
    onchapterselect?: (id: string | number) => void;
    settingsPopover?: Snippet;
    /** Rows drawn before the zoom and brightness sliders of the View or Reading tab (auto-scroll). */
    settingsLead?: Snippet;
    /** "All reader settings" at the foot of every settings tab; left out where Settings can't open (detached). */
    onallsettings?: () => void;
    bottomAction?: Snippet;
    children?: Snippet;
  };

  let {
    title = "",
    chapterTitle = "",
    progressLabel = "",
    progressNote = "",
    scrubTip,
    sliderValue = 1,
    sliderMax = 1,
    sliderPct = 0,
    showPageNumber = true,
    pageNumberLabel = "",
    pageCountTotal,
    bookmarkPct = null,
    isBookmarked = false,
    uiVisible = true,
    rtl = false,
    readerKind = "manga",
    zoom,
    scrollable = true,
    bottomBarHidden = false,
    speechPlaying = false,
    speechActive = false,
    scrollContainer = null,
    actionHandlers = {},
    autoScrolling = false,
    onMouseMove = () => {},
    onHudMouseEnter = () => {},
    onHudMouseLeave = () => {},
    onclose = () => {},
    onprevchapter,
    onnextchapter,
    prevChapterLabel,
    nextChapterLabel,
    prevChapterDisabled = false,
    nextChapterDisabled = false,
    onjump = () => {},
    onbookmark = () => {},
    ondetach,
    onopenpage,
    ondetails,
    comments,
    inspectorTabs = [],
    inspectorTab = $bindable("reader"),
    inspectorActionLabel = "",
    inspectorActionActive = false,
    inspectorActionQuiet = false,
    inspectorActionTitle = undefined,
    inspectorActionPlaying = false,
    oninspectoraction,
    chapterItems = [],
    chapterActionLabel,
    chapterCountLabel,
    chapterEmptyLabel,
    chapterFooterLabel,
    onchapterselect = () => {},
    settingsPopover,
    settingsLead,
    onallsettings,
    bottomAction,
    children,
    toolsOpen = $bindable(false),
  }: Props = $props();

  let chaptersOpen = $state(false);
  /** Starts from the chapter order picked on the title's page; the reader only flips it for this session. */
  let chaptersNewestFirst = $state(store.settings.chapterSortDir !== "asc");
  let moreOpen = $state(false);
  let scrubHoverPage = $state<number | null>(null);
  let scrubDragging = $state(false);
  const chrome = $derived(readerChromeSettings(readerKind, store.settings.readerChrome?.[readerKind]));
  const mangaPageNumberLabel = $derived(pageNumberLabel || String(sliderValue));
  const mangaPageCountTotal = $derived(pageCountTotal ?? sliderMax);
  const mangaPageCountLabel = $derived(`${mangaPageNumberLabel} / ${mangaPageCountTotal}`);
  // A chapter that is briefly missing (between chapters) keeps the sheet and its page instead of closing them.
  let lastComments: ReaderCommentsTarget | undefined;
  const commentsTarget = $derived.by(() => (comments ? (lastComments = comments) : lastComments));
  const toolbarActions = $derived(chrome.actions.filter(({ id }) => id !== "detach" || ondetach));
  const moreActions = $derived(toolbarActions.filter((action) => !action.visible));
  // The chapter links are arrows only (the top bar already names the chapter); the tooltip says where they lead.
  const chapterHint = (action: string, name: string | undefined) => (name ? `${action} · ${name}` : action);
  // The chapter's public page, for More, and the number beside the comments button. Both are asked once the chapter
  // settles; another chapter hides them at once.
  const commentsKey = $derived(commentsTarget ? `${commentsTarget.kind}:${commentsTarget.id}` : "");
  let chapterPage = $state.raw<{ key: string; url: string | null } | null>(null);
  const pageUrl = $derived(onopenpage && chapterPage && chapterPage.key === commentsKey ? chapterPage.url : null);
  let commentsCount = $state.raw<{ key: string; value: ReaderCommentsCount | null } | null>(null);
  const commentsCountLabel = $derived(
    commentsCount && commentsCount.key === commentsKey ? commentsBadge(commentsCount.value, appliedAppLanguage() ?? undefined) : null,
  );
  $effect(() => {
    const target = commentsTarget;
    const key = commentsKey;
    if (!target || !key) return;
    let live = true;
    const timer = setTimeout(async () => {
      const url = await chapterPageUrl(target);
      if (!live) return;
      chapterPage = { key, url };
      const value = await chapterCommentsCount(target, url);
      if (live) commentsCount = { key, value };
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  });

  // The comments sheet docks beside the page; the page, the bottom bar and the edge controls give way to it.
  const commentsStorage = readerCommentsStorage();
  let rootElement = $state<HTMLDivElement>();
  let areaWidth = $state(0);
  let areaHeight = $state(0);
  let commentsOpen = $state(false);
  let commentsAutofocus = $state(false);
  let commentsDock = $state<CommentsPosition>(readCommentsPosition(commentsStorage));
  let commentsWidth = $state(readCommentsSize(commentsStorage, "right"));
  let commentsHeight = $state(readCommentsSize(commentsStorage, "bottom"));
  const commentsArea = $derived({ width: areaWidth, height: areaHeight });
  const commentsSize = $derived(clampCommentsSize(commentsDock, commentsDock === "bottom" ? commentsHeight : commentsWidth, commentsArea));
  const commentsMin = $derived(clampCommentsSize(commentsDock, 0, commentsArea));
  const commentsMax = $derived(clampCommentsSize(commentsDock, Infinity, commentsArea));
  const commentsRoom = $derived(commentsOpen && commentsTarget ? `${commentsSize + 24}px` : "0px");
  let scrollPercent = $state<number | null>(null);
  let chapterMarks = $state<number[]>([]);
  $effect(() => {
    const target = scrollContainer;
    if (!target || chrome.scrollbar === "off" || !scrollable) {
      scrollPercent = null;
      chapterMarks = [];
      return;
    }
    const measure = () => {
      const max = Math.max(1, target.scrollHeight - target.clientHeight);
      scrollPercent = target.scrollTop / max * 100;
    };
    const updateMarks = () => {
      measure();
      const top = target.getBoundingClientRect().top - target.scrollTop;
      const max = Math.max(1, target.scrollHeight - target.clientHeight);
      const starts = Array.from(target.querySelectorAll<HTMLElement>('[data-local-page="1"]'));
      chapterMarks = starts.length
        ? [...new Set(starts.map((node) => Math.max(0, Math.min(100, (node.getBoundingClientRect().top - top) / max * 100))))]
        : [0];
    };
    // Pages arrive one by one while a chapter opens: measure once per frame, not once per page.
    let frame = 0;
    const scheduleMarks = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        updateMarks();
      });
    };
    const observer = new MutationObserver(scheduleMarks);
    observer.observe(target, { subtree: true, childList: true });
    // Reports once before the first paint, which is also the first measure.
    const resize = new ResizeObserver(updateMarks);
    resize.observe(target);
    target.addEventListener("scroll", measure, { passive: true });
    target.addEventListener("load", scheduleMarks, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      target.removeEventListener("scroll", measure);
      target.removeEventListener("load", scheduleMarks, true);
    };
  });

  function jumpScrollbar(value: number) {
    if (!scrollContainer) {
      onjump(Math.round(1 + (sliderMax - 1) * value / 100));
      return;
    }
    scrollContainer.scrollTop = value / 100 * (scrollContainer.scrollHeight - scrollContainer.clientHeight);
  }

  const brightnessKey = $derived(READER_BRIGHTNESS_SETTING_KEY[readerKind]);
  const brightness = $derived(store.settings[brightnessKey] ?? 1.0);
  const scrubPercent = $derived(Math.max(0, Math.min(100, sliderPct)));
  const scrubTooltipPercent = $derived(
    scrubHoverPage === null || sliderMax <= 1
      ? scrubPercent
      : Math.max(0, Math.min(100, ((scrubHoverPage - 1) / (sliderMax - 1)) * 100)),
  );
  function sentenceCaseLabel(label: string) {
    return label.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase());
  }

  const moreLabel = $derived(sentenceCaseLabel($_("ui_more")));
  const chaptersLabel = $derived(sentenceCaseLabel(chapterActionLabel ?? $_("ui_chapters")));
  const chapterSortable = $derived(readerKind !== "book" && chapterItems.length > 1);
  const chapterHeadCount = $derived.by(() => {
    if (chapterCountLabel !== undefined) return chapterCountLabel;
    const current = chapterItems.findIndex((item) => item.current);
    return current >= 0 ? `${current + 1} / ${chapterItems.length}` : $_("detail_chapterCount", { count: chapterItems.length });
  });
  const chaptersLeft = $derived(chapterItems.filter((item) => !item.read && !item.current).length);
  const chapterFootMeta = $derived(chapterFooterLabel
    ?? (chaptersLeft === 1 ? $_("commandPalette_unreadOne") : $_("reader_panel_unread", { count: chaptersLeft })));
  const MIN_BRIGHTNESS = 0.2;
  const MAX_BRIGHTNESS = 1;
  const BRIGHTNESS_STEP = 0.05;

  function setBrightness(next: number) {
    updateSettings({ [brightnessKey]: Math.round(Math.max(MIN_BRIGHTNESS, Math.min(MAX_BRIGHTNESS, next)) * 100) / 100 });
  }

  function updateScrubHover(event: PointerEvent) {
    const scrubber = event.currentTarget as HTMLElement;
    const bounds = scrubber.getBoundingClientRect();
    if (bounds.width <= 0 || sliderMax <= 1) return;
    let percent = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    if (rtl) percent = 1 - percent;
    scrubHoverPage = Math.round(1 + percent * (sliderMax - 1));
  }

  function handleScrubInput(event: Event) {
    const value = Number((event.currentTarget as HTMLInputElement).value);
    scrubHoverPage = value;
    onjump(value);
  }

  function clearScrubHover() {
    if (!scrubDragging) scrubHoverPage = null;
  }

  function stepZoom(direction: 1 | -1) {
    if (!zoom) return;
    const next = Math.round(Math.min(zoom.max, Math.max(zoom.min, zoom.value + direction * zoom.step)) * 1000) / 1000;
    if (next !== zoom.value) zoom.set(next);
  }

  function openChapters() {
    const next = !chaptersOpen;
    chaptersOpen = next;
    toolsOpen = false;
    moreOpen = false;
  }

  function openReaderInspector() {
    const next = !toolsOpen;
    toolsOpen = next;
    chaptersOpen = false;
    moreOpen = false;
    if (next && !inspectorTabs.some((tab) => tab.id === inspectorTab)) {
      inspectorTab = inspectorTabs[0]?.id ?? "reader";
    }
  }

  function openMore() {
    moreOpen = !moreOpen;
    chaptersOpen = false;
    toolsOpen = false;
  }

  // A control pressed with the mouse is a quick stop, so the keys go back to the page. Pressed with the keyboard, it keeps them.
  const BAR_CONTROLS = ".reader-hud-overlay, .reader-edge-brightness, .reader-edge-scrollbar, .reader-speech-bar";
  let pointerLed = false;
  let barButton: HTMLElement | null = null;

  /** Puts the keyboard on the page, so the arrows and Page Down move it at once. */
  function focusPage() {
    (scrollContainer ?? rootElement?.querySelector<HTMLElement>("[data-reader-surface]"))?.focus({ preventScroll: true });
  }

  async function settleKeyboard(event: MouseEvent) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("[data-reader-surface]")) return;
    pointerLed = event.detail > 0;
    barButton = target.closest<HTMLElement>(".reader-top-bar button, .reader-bottom-bar button") ?? barButton;
    if (!pointerLed || !target.closest(BAR_CONTROLS)) return;
    await tick();
    if (chaptersOpen || toolsOpen || moreOpen) return;
    const active = document.activeElement;
    // Whatever the control opened may have taken the keyboard already.
    if (active === document.body || active?.closest(BAR_CONTROLS)) focusPage();
  }

  function closeHudSheets() {
    chaptersOpen = false;
    toolsOpen = false;
    moreOpen = false;
  }

  function toggleComments(fromKeyboard: boolean) {
    if (commentsOpen) {
      void closeComments();
      return;
    }
    commentsAutofocus = fromKeyboard;
    commentsOpen = true;
    closeHudSheets();
  }

  /** Closes the sheet and hands the keyboard back: to its button when it was opened from the keyboard, else to the page. */
  async function closeComments() {
    if (!commentsOpen) return;
    commentsOpen = false;
    await tick();
    const toggle = effectiveHudVisible && !pointerLed ? rootElement?.querySelector<HTMLElement>('[data-reader-action="comments"]') : null;
    if (toggle) toggle.focus({ preventScroll: true });
    else focusPage();
  }

  /** The reader area the comments sheet is clamped to, in the page's own CSS pixels (zoom included). */
  function trackArea(root: HTMLDivElement) {
    const measureArea = () => {
      areaWidth = root.clientWidth;
      areaHeight = root.clientHeight;
    };
    if (typeof ResizeObserver === "undefined") {
      measureArea();
      window.addEventListener("resize", measureArea);
      return () => window.removeEventListener("resize", measureArea);
    }
    // Reports once before the first paint, when the layout is ready; measuring here would force one.
    const observer = new ResizeObserver(measureArea);
    observer.observe(root);
    return () => observer.disconnect();
  }

  function dockComments(position: CommentsPosition) {
    commentsDock = position;
    saveCommentsPosition(commentsStorage, position);
  }

  function resizeComments(size: number, done: boolean) {
    const next = clampCommentsSize(commentsDock, size, commentsArea);
    if (commentsDock === "bottom") commentsHeight = next;
    else commentsWidth = next;
    if (done) saveCommentsSize(commentsStorage, commentsDock, next);
  }

  // Ctrl + wheel zooms and Shift + wheel dims, wherever the pointer is in the reader. Windows turns
  // Shift + wheel into a horizontal scroll, so its delta can arrive on either axis.
  function onHotkeyWheel(event: WheelEvent) {
    if (event.ctrlKey === event.shiftKey || event.altKey || event.metaKey) return;
    const delta = event.deltaY || event.deltaX;
    if (!delta) return;
    if (event.ctrlKey) {
      if (!zoom) return;
      event.preventDefault();
      stepZoom(delta < 0 ? 1 : -1);
    } else if (chrome.brightnessWheel) {
      event.preventDefault();
      setBrightness(brightness + (delta < 0 ? BRIGHTNESS_STEP : -BRIGHTNESS_STEP));
    }
  }

  $effect(() => {
    window.addEventListener("wheel", onHotkeyWheel, { passive: false, capture: true });
    return () => window.removeEventListener("wheel", onHotkeyWheel, { capture: true });
  });
  let manualHudVisible: boolean | null = $state(null);
  // The bars never leave while one of their panels is open.
  const effectiveHudVisible = $derived(manualHudVisible ?? (uiVisible || chaptersOpen || toolsOpen || moreOpen));
  const comicsScrubberVisible = $derived(readerKind === "manga" && effectiveHudVisible && !bottomBarHidden && chrome.progress !== "off");
  const showEdgeScrollbar = $derived(scrollable && chrome.scrollbar !== "off" && (scrollContainer || sliderMax > 1) && !comicsScrubberVisible);
  // Calm: the bars left by themselves. The cursor goes with them, and moving the mouse brings both back.
  const calm = $derived(manualHudVisible === null && !effectiveHudVisible);
  // An EPUB page is a document of its own, out of reach of the cursor rule below, so it is told.
  $effect(() => {
    const hideCursor = calm; // read before the loop: the page may not be there yet
    for (const frame of rootElement?.querySelectorAll("iframe") ?? []) {
      frame.contentDocument?.documentElement.toggleAttribute("data-reader-calm", hideCursor);
    }
  });

  // The browser also sends mouse moves when the page shifts under a resting pointer, so only real travel counts.
  const POINTER_TRAVEL = 4;
  let pointerAt: { x: number; y: number } | null = null;
  function handleMouseMove(event: MouseEvent) {
    if (pointerAt && Math.hypot(event.clientX - pointerAt.x, event.clientY - pointerAt.y) < POINTER_TRAVEL) return;
    pointerAt = { x: event.clientX, y: event.clientY };
    if (readerKind === "manga" && event.target instanceof Element && event.target.closest(".reader-edge-scrollbar")) return;
    onMouseMove(event);
  }

  function toggleHudFromViewport(event: MouseEvent) {
    const target = event.target as HTMLElement;
    const interactive = target.closest("button, input, select, a, .reader-capsule-bar, .reader-settings-popover, .reader-back-link");
    if (interactive) {
      return;
    }
    manualHudVisible = !effectiveHudVisible;
    if (manualHudVisible === false) {
      closeHudSheets();
    }
  }

  function scrollsWithKeyboard(target: EventTarget | null, surface: EventTarget | null) {
    for (let element = target instanceof HTMLElement ? target : null; element && element !== surface; element = element.parentElement) {
      if (element.scrollHeight > element.clientHeight && /(auto|scroll)/.test(getComputedStyle(element).overflowY)) return true;
    }
    return false;
  }

  function toggleHudFromKeyboard(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return;
    // Space pressed in a scrolling chapter scrolls it instead of toggling the bar.
    if (event.key === " " && scrollsWithKeyboard(event.target, event.currentTarget)) return;
    event.preventDefault();
    manualHudVisible = !effectiveHudVisible;
    if (manualHudVisible === false) {
      closeHudSheets();
    }
  }

  $effect(() => {
    if (!chaptersOpen && !toolsOpen && !moreOpen && !commentsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (chaptersOpen || toolsOpen || moreOpen) {
        event.stopPropagation();
        closeHudSheets();
        if (!pointerLed && barButton?.isConnected) barButton.focus({ preventScroll: true });
        else focusPage();
        return;
      }
      // A reader dialog over the page closes before the sheet beside it.
      if (rootElement?.querySelector("[data-reader-dialog]")) return;
      event.stopPropagation();
      event.preventDefault();
      void closeComments();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });
</script>

{#snippet toolbarAction(id: ReaderChromeAction, inMenu: boolean)}
  {@const label = id === "chapters" ? chaptersLabel : id === "settings" ? $_("shell_navigation_settings") :
    id === "bookmark" ? (inMenu && readerKind !== "book" ? $_("reader_more_bookmarkChapter") : $_("bookDetail_filter_bookmark")) :
    id === "download" && inMenu ? $_("reader_more_downloadChapters") :
    id === "read-aloud" ? $_("reader_panel_readAloud") : id === "search" ? $_("reader_panel_searchBook") :
    id === "translate" ? $_("reader_panel_translate") : id === "detach" ? $_("reader_detach") :
    id === "download" ? $_("reader_more_downloadChapters").replace("…", "") : $_("reader_panel_autoScroll")}
  <button type="button" class:reader-top-action={!inMenu} data-reader-action={id}
    class:active={id === "chapters" && chaptersOpen || id === "settings" && toolsOpen || id === "bookmark" && isBookmarked}
    aria-pressed={id === "bookmark" ? isBookmarked : id === "auto-scroll" ? autoScrolling : undefined}
    title={label} aria-label={id === "settings" && !inMenu ? $_("ui_reader") : label}
    onclick={() => {
      if (id === "chapters") openChapters();
      if (id === "settings") openReaderInspector();
      if (id === "bookmark") { onbookmark(); moreOpen = false; }
      if (id === "detach") ondetach?.();
      if (id === "read-aloud" || id === "search" || id === "translate") {
        const tab = id === "read-aloud" ? "voice" : id === "translate" ? "reading" : id;
        toolsOpen = !toolsOpen || inspectorTab !== tab;
        inspectorTab = tab;
        chaptersOpen = false;
        moreOpen = false;
      }
      if (id === "download" || id === "auto-scroll") { moreOpen = false; actionHandlers[id]?.(); }
    }}>
    {#if id === "chapters"}<ListBullets size={17} />
    {:else if id === "settings" && readerKind !== "manga"}<TextAa size={17} />
    {:else if id === "settings"}<SlidersHorizontal size={17} />
    {:else if id === "bookmark"}<BookmarkSimple size={16} weight={isBookmarked ? "fill" : "regular"} />
    {:else if id === "detach"}<AppWindow size={17} />
    {:else if id === "download"}<DownloadSimple size={17} />
    {:else if id === "auto-scroll"}<Play size={17} weight={autoScrolling ? "fill" : "regular"} />
    {:else if id === "search"}<MagnifyingGlass size={17} />
    {:else if id === "translate"}<Globe size={17} />
    {:else}<SpeakerHigh size={17} />{/if}
    {#if inMenu}
      <span>{label}</span>
      {#if id === "bookmark" && isBookmarked}<span class="reader-more-state">{$_("ui_on")}</span>{/if}
    {/if}
  </button>
{/snippet}

<div class="root" class:calm role="presentation" onmousemove={handleMouseMove} onclick={settleKeyboard} bind:this={rootElement} {@attach trackArea}
  style:--cm-l={commentsDock === "left" ? commentsRoom : "0px"}
  style:--cm-r={commentsDock === "right" ? commentsRoom : "0px"}
  style:--cm-b={commentsDock === "bottom" ? commentsRoom : "0px"}
  data-reader-progress={chrome.progress} data-reader-progress-side={chrome.progressSide} data-reader-side-length={chrome.sideLength}>
  <!-- Main Reading Viewport Content -->
  <div
    class="reader-viewport-wrapper"
    style="filter: brightness({brightness});"
    role="button"
    tabindex="-1"
    data-reader-surface
    onclick={toggleHudFromViewport}
    onkeydown={toggleHudFromKeyboard}
  >
    {@render children?.()}
  </div>

  {#if !effectiveHudVisible && chrome.quietLine && chrome.progress !== "off" && !(readerKind === "manga" && showEdgeScrollbar)}
    <div class="reader-calm-line" aria-hidden="true">
      <span style:width={`${scrubPercent}%`}></span>
    </div>
  {/if}
  <div class="reader-hud-overlay" class:hidden={!effectiveHudVisible}>
    <header class="reader-top-bar" role="presentation" onmouseenter={onHudMouseEnter} onmouseleave={onHudMouseLeave}>
      <button class="reader-back-link" onclick={onclose} title={$_("ui_back")} aria-label={$_("ui_back")}>
        <CaretLeft size={16} weight="regular" />
      </button>

      {#if title || chapterTitle}
        <div class="reader-metadata-title">
          <span class="series-title">{title}</span>
          <span class="chapter-title">{chapterTitle}</span>
        </div>
      {/if}

      <div class="reader-top-right">
        <nav class="reader-top-actions" aria-label={$_("ui_reader")}>
          {#each toolbarActions.filter((action) => action.visible) as action (action.id)}
            {@render toolbarAction(action.id, false)}
          {/each}
          <button class="reader-top-action" class:active={moreOpen} onclick={openMore} aria-label={moreLabel} title={moreLabel}>
            <DotsThree size={18} weight="bold" />
          </button>
        </nav>
        <div class="reader-window-controls">
          <WindowControlsInline variant="titlebar" />
        </div>
      </div>
    </header>

    {#if chaptersOpen}
      <section class="reader-chapters-sheet" aria-label={chaptersLabel} onmouseenter={onHudMouseEnter} onmouseleave={onHudMouseLeave}>
        <header class="reader-sheet-heading">
          <span class="reader-sheet-title">{chaptersLabel}</span>
          {#if chapterHeadCount}<span class="reader-sheet-subtitle">{chapterHeadCount}</span>{/if}
          {#if chapterSortable}
            {@const sortLabel = chaptersNewestFirst ? $_("chapter_list_newest_first") : $_("chapter_list_oldest_first")}
            <button type="button" class="reader-sheet-sort" onclick={() => { chaptersNewestFirst = !chaptersNewestFirst; }} aria-label={sortLabel} title={sortLabel}>
              <ArrowsDownUp size={15} />
            </button>
          {/if}
        </header>
        <ReaderChapterSheet
          items={chapterItems}
          onselect={(id) => { closeHudSheets(); onchapterselect(id); }}
          contents={readerKind === "book"}
          newestFirst={chaptersNewestFirst}
          footerLabel={chapterFootMeta}
          emptyLabel={chapterEmptyLabel}
        />
      </section>
    {/if}

    {#if toolsOpen && settingsPopover}
      <section class="reader-settings-popover" aria-label={$_("ui_reader")} onmouseenter={onHudMouseEnter} onmouseleave={onHudMouseLeave}>
        {#if inspectorTab === "search"}
          <div class="reader-inspector-head">
            <span class="reader-sheet-title">{$_("reader_panel_searchBook")}</span>
            <span class="reader-inspector-action">{inspectorActionLabel}</span>
          </div>
        {:else if inspectorTabs.length}
          <div class="reader-inspector-head">
            <nav class="reader-inspector-tabs" aria-label={$_("ui_reader")}>
              {#each inspectorTabs as tab (tab.id)}
                <button type="button" class:active={inspectorTab === tab.id} aria-pressed={inspectorTab === tab.id} onclick={() => inspectorTab = tab.id}>{tab.label}</button>
              {/each}
            </nav>
            {#if inspectorActionLabel && inspectorActionPlaying}
              <span class="reader-inspector-action is-playing" aria-live="polite">{inspectorActionLabel}</span>
            {:else if inspectorActionLabel && !oninspectoraction}
              <span class="reader-inspector-action">{inspectorActionLabel}</span>
            {:else if inspectorActionLabel}
              <button
                type="button"
                class="reader-inspector-action"
                class:is-link={!inspectorActionQuiet}
                class:is-accent={inspectorActionActive}
                title={inspectorActionTitle}
                onclick={() => oninspectoraction?.()}
              >
                {inspectorActionLabel}
              </button>
            {/if}
          </div>
        {/if}
        {#if inspectorTab === "view" || inspectorTab === "reading"}
          {@render settingsLead?.()}
          {#if zoom && inspectorTab === "view"}
            <ReaderPanelSlider
              class="view-slider"
              label={$_("ui_zoom")}
              valueLabel={zoom.label}
              value={zoom.value}
              min={zoom.min}
              max={zoom.max}
              step={zoom.step}
              title={$_("reader.zoomScrollHint", { label: $_("ui_zoom") })}
              ariaLabel={$_("ui_adjustZoom")}
              oninput={(value) => zoom?.set(value)}
            />
          {/if}
          <ReaderPanelSlider
            class="view-slider"
            label={$_("ui_brightness")}
            valueLabel={`${Math.round(brightness * 100)}%`}
            value={brightness}
            min={MIN_BRIGHTNESS}
            max={MAX_BRIGHTNESS}
            step={BRIGHTNESS_STEP}
            title={$_("reader.brightnessScrollHint", { label: $_("ui_brightness") })}
            ariaLabel={$_("ui_adjustBrightness")}
            oninput={setBrightness}
          />
          {@render settingsPopover()}
        {:else}
          {@render settingsPopover()}
        {/if}
        {#if onallsettings && inspectorTab !== "search"}
          <div class="rp-panel reader-settings-foot">
            <button type="button" class="rp-all" onclick={onallsettings}>{$_("reader_panel_allSettings")}<CaretRight size={13} /></button>
          </div>
        {/if}
      </section>
    {/if}

    {#if moreOpen}
      <section class="reader-more-menu" aria-label={moreLabel} onmouseenter={onHudMouseEnter} onmouseleave={onHudMouseLeave}>
        {#each moreActions as action (action.id)}
          {@render toolbarAction(action.id, true)}
        {/each}
        {#if pageUrl}
          {@const url = pageUrl}
          {#if moreActions.length}<div class="reader-more-rule" role="separator"></div>{/if}
          <button type="button" data-reader-page="webview" onclick={() => { moreOpen = false; onopenpage?.(url, "webview"); }}>
            <Compass size={17} />
            <span>{$_("ui_openWebview")}</span>
          </button>
          <button type="button" data-reader-page="browser" onclick={() => { moreOpen = false; onopenpage?.(url, "browser"); }}>
            <ArrowSquareOut size={17} />
            <span>{$_("ui_openInBrowser")}</span>
          </button>
        {/if}
        {#if moreActions.length || pageUrl}<div class="reader-more-rule" role="separator"></div>{/if}
        {#if ondetails}
          <button type="button" onclick={() => { moreOpen = false; ondetails(); }}>
            <Info size={15} weight="regular" />
            <span>{$_("reader_more_titleDetails")}</span>
          </button>
        {:else}
          <button type="button" onclick={onclose}>
            <CaretLeft size={15} weight="regular" />
            <span>{$_("ui_back")}</span>
          </button>
        {/if}
      </section>
    {/if}

    {#if !bottomBarHidden}
    <footer class="reader-capsule-bar reader-bottom-bar" onmouseenter={onHudMouseEnter} onmouseleave={onHudMouseLeave}>
      <button class="reader-chapter-link reader-chapter-link--previous" onclick={() => onprevchapter?.()} disabled={prevChapterDisabled || !onprevchapter}
        title={chapterHint($_("settings_keybind_chapterLeft"), prevChapterLabel)} aria-label={$_("settings_keybind_chapterLeft")}>
        <CaretLeft size={16} weight="regular" />
      </button>

      {#if chrome.progress !== "off"}
      {#if chrome.progress === "side"}
        <label class="reader-side-progress">
          <input type="range" min={1} max={sliderMax} value={sliderValue} oninput={handleScrubInput}
            aria-label={$_("ui_seekPageChapter")} aria-valuetext={readerKind === "manga" ? mangaPageCountLabel : `${sliderValue} / ${sliderMax}`} />
          {#if chrome.numbers && showPageNumber}<span>{readerKind === "manga" ? mangaPageCountLabel : progressLabel}</span>{/if}
        </label>
      {:else}
      <div
        class="reader-page-scrubber"
        class:is-hovering={scrubHoverPage !== null}
        class:is-dragging={scrubDragging}
        dir={rtl ? "rtl" : "ltr"}
      >
        <span class="reader-scrub-tip" style="left: {rtl ? 100 - scrubTooltipPercent : scrubTooltipPercent}%">{scrubTip ? scrubTip(scrubHoverPage ?? sliderValue) : scrubHoverPage ?? sliderValue}</span>
        <span class="reader-scrub-track" aria-hidden="true"></span>
        <span class="reader-scrub-fill" aria-hidden="true" style:width="{scrubPercent}%"></span>
        {#if bookmarkPct !== null && bookmarkPct !== undefined}
          <span class="reader-scrub-bookmark" aria-hidden="true" style="inset-inline-start: {bookmarkPct}%"></span>
        {/if}
        <span class="reader-scrub-knob" aria-hidden="true" style="inset-inline-start: {scrubPercent}%"></span>
        <input
          type="range"
          min={1}
          max={sliderMax}
          step={1}
          value={sliderValue}
          oninput={handleScrubInput}
          onpointermove={updateScrubHover}
          onpointerleave={clearScrubHover}
          onpointerdown={() => scrubDragging = true}
          onpointerup={() => scrubDragging = false}
          onpointercancel={() => scrubDragging = false}
          onfocus={() => scrubHoverPage = sliderValue}
          onblur={clearScrubHover}
          aria-label={$_("ui_seekPageChapter")}
          aria-valuetext={readerKind === "manga" ? mangaPageCountLabel : `${sliderValue} / ${sliderMax}`}
        />
      </div>

      {/if}
      {#if showPageNumber && chrome.numbers && chrome.progress !== "side"}
        {#if readerKind === "manga"}
          <span class="reader-page-count" aria-live="off"><b>{mangaPageNumberLabel}</b> / {mangaPageCountTotal}<span class="reader-sr-only">{progressLabel}</span></span>
        {:else}
          <span class="reader-page-count reader-page-count--prose" aria-live="off"><b>{progressLabel}</b>{progressNote ? ` · ${progressNote}` : ""}</span>
        {/if}
      {/if}
      {/if}

      {#if commentsTarget}
        {@const commentsLabel = commentsCountLabel ? `${$_("reader_comments")} · ${commentsCountLabel}` : $_("reader_comments")}
        <button type="button" class={["reader-comments-toggle", { active: commentsOpen }]} data-reader-action="comments"
          aria-pressed={commentsOpen} title={commentsLabel} aria-label={commentsLabel}
          onclick={(event) => toggleComments(event.detail === 0)}>
          <ChatTeardrop size={18} weight={commentsOpen ? "fill" : "regular"} />
          {#if commentsCountLabel}
            <span class="reader-comments-count">{commentsCountLabel}</span>
          {/if}
        </button>
      {/if}

      <button class="reader-chapter-link reader-chapter-link--next" onclick={() => onnextchapter?.()} disabled={nextChapterDisabled || !onnextchapter}
        title={chapterHint($_("settings_keybind_chapterRight"), nextChapterLabel)} aria-label={$_("settings_keybind_chapterRight")}>
        <CaretRight size={16} weight="regular" />
      </button>
    </footer>
    {/if}
  </div>
  {#if commentsOpen && commentsTarget}
    <ReaderCommentsPanel target={commentsTarget} position={commentsDock} size={commentsSize} min={commentsMin} max={commentsMax}
      autofocus={commentsAutofocus} onposition={dockComments} onresize={resizeComments} onclose={closeComments} />
  {/if}
  {#if chrome.edgeBrightness}
    <label class="reader-edge-brightness" data-edge={chrome.brightnessSide} data-place={chrome.brightnessPlace}
      class:is-hover-only={chrome.brightnessVisibility === "hover"}>
      <input type="range" min={MIN_BRIGHTNESS} max={MAX_BRIGHTNESS} step={BRIGHTNESS_STEP} value={brightness}
        aria-label={$_("reader.edgeBrightness")} oninput={(event) => setBrightness(Number(event.currentTarget.value))} />
    </label>
  {/if}
  {#if showEdgeScrollbar}
    <div class="reader-edge-scrollbar" data-edge={chrome.scrollbar} class:is-wide={chrome.scrollbarWidth === "wide"}>
      {#if chrome.chapterMarks}
        {#each chapterMarks as tick (tick)}
          <i style:top={`${tick}%`} aria-hidden="true"></i>
        {/each}
      {/if}
      <input type="range" min={0} max={100} value={scrollPercent ?? scrubPercent}
        oninput={(event) => jumpScrollbar(Number(event.currentTarget.value))} aria-label={$_("reader.scrollbar")} />
    </div>
  {/if}
  <!-- reader-text.html: the reading-aloud controls join the bottom bar only while a chapter is being read aloud
       (or is paused mid-way); they start from the Voice tab. -->
  {#if bottomAction && speechActive && (effectiveHudVisible || chrome.speechPersistent)}
    <div class="reader-speech-bar" data-place={chrome.speechPlace} onmouseenter={onHudMouseEnter} onmouseleave={onHudMouseLeave} role="presentation">
      {@render bottomAction()}
    </div>
  {/if}
</div>

<style>
  [data-reader-progress="top"] .reader-capsule-bar {
    inset: 50px var(--cm-r) auto var(--cm-l);
    height: 48px;
    padding-block: 0 10px;
    background: var(--ep-reader-bg, var(--component-reader-bg-layer));
  }
  [data-reader-progress="off"] .reader-capsule-bar,
  [data-reader-progress="side"] .reader-capsule-bar { justify-content: space-between; }
  .reader-side-progress, .reader-edge-brightness, .reader-edge-scrollbar {
    z-index: calc(var(--component-reader-chrome-z-index) + 1);
    position: absolute;
    display: grid;
    justify-items: center;
    pointer-events: auto;
  }
  /* The edge controls sit under the bars' layer, so an open sheet covers them instead of the other way round. */
  .reader-edge-brightness, .reader-edge-scrollbar { z-index: calc(var(--component-reader-chrome-z-index) - 1); }
  .reader-side-progress { inset: 82px 32px 74px auto; gap: 6px; grid-template-rows: minmax(0, 1fr) auto; font-size: 11px; }
  [data-reader-side-length="half"] .reader-side-progress { inset-block: 27% 27%; }
  [data-reader-progress-side="left"] .reader-side-progress { left: 32px; right: auto; }
  .reader-edge-brightness, .reader-edge-scrollbar { left: calc(5px + var(--cm-l)); }
  .reader-edge-brightness[data-edge="right"], .reader-edge-scrollbar[data-edge="right"] { left: auto; right: calc(5px + var(--cm-r)); }
  .reader-edge-brightness { height: 94px; top: calc((100% - var(--cm-b)) / 2 - 47px); }
  .reader-edge-brightness[data-place="top"] { top: 76px; }
  .reader-edge-brightness[data-place="bottom"] { top: auto; bottom: calc(70px + var(--cm-b)); }
  .reader-edge-brightness.is-hover-only { opacity: 0; transition: opacity 120ms; }
  .reader-edge-brightness:hover, .reader-edge-brightness:focus-within { opacity: 1; }
  .reader-edge-scrollbar { inset-block: 72px calc(72px + var(--cm-b)); margin-inline: 14px; }
  .reader-edge-scrollbar i { position: absolute; width: 9px; height: 1px; background: var(--reader-text-dim, currentColor); pointer-events: none; }
  .reader-side-progress input, .reader-edge-brightness input, .reader-edge-scrollbar input {
    writing-mode: vertical-lr; direction: ltr; height: 100%; width: 15px; margin: 0; accent-color: var(--reader-accent, var(--ep-accent));
  }
  .reader-edge-brightness input { direction: rtl; }
  .reader-edge-scrollbar input { width: 9px; }
  .reader-edge-scrollbar.is-wide input { width: 16px; }
  .reader-speech-bar {
    position: absolute;
    z-index: calc(var(--component-reader-chrome-z-index) + 1);
    bottom: calc(60px + var(--cm-b));
    left: calc(var(--cm-l) + (100% - var(--cm-l) - var(--cm-r)) / 2);
    transform: translateX(-50%);
    padding: 3px 7px;
    color: var(--ep-ink-1);
    background: var(--ep-reader-panel-bg);
    border-radius: var(--ep-radius-md);
    backdrop-filter: var(--reader-popover-blur);
  }
  .reader-speech-bar[data-place="top"] { bottom: auto; top: 57px; }
  [data-reader-progress="top"] .reader-speech-bar[data-place="top"] { top: 104px; }
  .reader-speech-bar[data-place="corner"] { left: auto; right: calc(25px + var(--cm-r)); transform: none; }

  .root {
    --reader-void: var(--component-reader-bg);
    --reader-panel: var(--component-reader-panel-bg);
    --reader-panel-hover: var(--component-reader-panel-hover-bg);
    --reader-line: var(--component-reader-border);
    --reader-line-hover: var(--component-reader-border-hover);
    --reader-line-strong: var(--component-reader-panel-strong-bg);
    --reader-line-active: var(--component-reader-border-active);
    --reader-divider: var(--component-reader-divider);
    --reader-text: var(--component-reader-fg);
    --reader-muted: var(--component-reader-muted-fg);
    --reader-faint: var(--component-reader-faint-fg);
    --reader-accent: var(--component-reader-accent-fg);
    --reader-accent-dim: var(--component-reader-accent-muted-bg);
    --reader-accent-bright: var(--component-reader-accent-strong-fg);
    --reader-control-bg: var(--component-reader-control-bg);
    --reader-control-hover-bg: var(--component-reader-control-hover-bg);
    --reader-control-active-bg: var(--component-reader-control-active-bg);
    --reader-track-bg: var(--component-reader-control-track-bg);
    --reader-track-hover-bg: var(--component-reader-control-track-hover-bg);
    --reader-shadow: var(--component-reader-shadow);
    --reader-shadow-compact: var(--component-reader-shadow-compact);
    --reader-inset-highlight: var(--component-reader-inset-highlight);
    --reader-control-shadow: var(--component-reader-control-shadow);
    --reader-blur: var(--component-reader-blur);
    --reader-popover-blur: var(--component-reader-popover-blur);
    --reader-focus-ring: var(--component-reader-focus-ring);
    /* The theme's own ink, for the surfaces inside the bars that keep the theme's colours. */
    --reader-theme-ink-1: var(--ep-ink-1);
    position: fixed;
    inset: 0;
    z-index: var(--z-reader);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--ep-reader-bg, var(--component-reader-bg-layer));
    color: var(--reader-text);
    font-family: var(--component-reader-font);
    transform: translateZ(0);
  }

  /* Both bars sit on the reader's dark scrims whatever the theme, so they take the reader's light ink; a light
     theme's dark ink would vanish there. */
  .reader-top-bar,
  .reader-capsule-bar {
    --ep-ink-1: var(--ep-reader-ink-1);
    --ep-ink-2: var(--ep-reader-ink-2);
    --ep-ink-3: var(--ep-reader-ink-3);
    --ep-hover: var(--ep-reader-hover);
    --ep-track: var(--ep-reader-track);
  }

  .reader-viewport-wrapper:focus { outline: none; }
  .reader-viewport-wrapper {
    flex: 1;
    min-height: 0;
    width: auto;
    height: 100%;
    /* The comments sheet takes its room beside the page at once; the page never slides. */
    margin: 0 var(--cm-r) var(--cm-b) var(--cm-l);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .reader-hud-overlay {
    position: absolute;
    inset: 0;
    z-index: var(--component-reader-chrome-z-index);
    pointer-events: none;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    padding-bottom: var(--component-reader-overlay-padding-bottom);
    transition: opacity 0.35s ease;
  }

  .reader-hud-overlay.hidden {
    opacity: var(--component-reader-hidden-opacity);
    pointer-events: none;
  }

  .root.calm .reader-viewport-wrapper,
  .root.calm .reader-viewport-wrapper :global(*) { cursor: none; }

  .reader-back-link:focus-visible,
  .reader-settings-popover :global(button:focus-visible),
  .reader-settings-popover :global(select:focus-visible),
  .reader-settings-popover :global(input:not([type="search"]):focus-visible) {
    outline: 0;
    box-shadow: var(--reader-focus-ring);
  }

  @keyframes popoverIn {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .reader-hud-overlay {
    display: block;
    padding: 0;
    pointer-events: none;
  }

  .reader-top-bar {
    position: absolute;
    inset: 0 0 auto;
    z-index: var(--component-reader-chrome-z-index);
    display: flex;
    align-items: flex-start;
    height: 92px;
    padding: 7px 0 0 12px;
    gap: 10px;
    background: var(--ep-reader-top-scrim, linear-gradient(to bottom, var(--ep-bg-base), transparent));
    pointer-events: auto;
  }

  .reader-back-link {
    position: static;
    display: grid;
    flex: none;
    width: 30px;
    height: 30px;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    color: var(--ep-ink-1);
    cursor: default;
    transition: color var(--component-reader-transition-fast), background var(--component-reader-transition-fast);
  }

  .reader-back-link:hover { color: var(--ep-ink-1); }

  .reader-metadata-title {
    position: static;
    display: flex;
    flex-direction: row;
    align-items: baseline;
    gap: 10px;
    max-width: min(60vw, 720px);
    min-width: 0;
    margin: 0;
    padding: 5px 0 0;
    overflow: hidden;
    border: 0;
    background: transparent;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .reader-metadata-title .series-title,
  .reader-metadata-title .chapter-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .reader-metadata-title .series-title {
    flex: none;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-display);
    font-size: 16px;
    font-weight: 500;
    line-height: 20px;
    letter-spacing: -0.01em;
  }

  .reader-metadata-title .chapter-title {
    overflow: hidden;
    color: var(--ep-ink-2);
    font-size: 13px;
    font-weight: 400;
    line-height: 20px;
    text-overflow: ellipsis;
  }

  .reader-top-right {
    display: flex;
    align-items: center;
    height: 44px;
    margin-left: auto;
    margin-top: -7px;
  }

  .reader-top-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .reader-window-controls {
    --component-window-control-fg: var(--ep-reader-ink-2);
    --component-window-control-fg-hover: var(--ep-reader-ink-1);
    --component-window-control-bg-hover: var(--ep-reader-hover);
    display: flex;
    align-items: center;
    height: 44px;
    /* the tools' 4px gap plus the caption's 10px, as in the mockup's top bar */
    margin-left: 14px;
  }

  .reader-top-action {
    display: grid;
    flex: none;
    width: 30px;
    height: 30px;
    align-items: center;
    justify-content: center;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    color: var(--ep-ink-2);
    cursor: default;
    transition: color var(--component-reader-transition-fast), background var(--component-reader-transition-fast);
  }

  .reader-top-action:hover { color: var(--ep-ink-1); }
  .reader-top-action.active { color: var(--reader-accent-bright, var(--ep-accent)); }

  .reader-top-action:focus-visible,
  .reader-more-menu button:focus-visible,
  .reader-page-scrubber input:focus-visible {
    outline: 0;
    box-shadow: var(--reader-focus-ring);
  }

  .reader-calm-line {
    position: absolute;
    left: var(--cm-l);
    right: var(--cm-r);
    bottom: var(--cm-b);
    height: 2px;
    z-index: var(--component-reader-chrome-z-index);
    pointer-events: none;
    opacity: 0.5;
  }

  .reader-calm-line span {
    display: block;
    height: 100%;
    background: var(--ep-accent);
    transition: width 220ms var(--ep-ease-out);
  }

  .reader-chapters-sheet,
  .reader-settings-popover,
  .reader-more-menu {
    position: absolute;
    top: 52px;
    right: calc(16px + var(--cm-r));
    bottom: auto;
    left: auto;
    z-index: var(--component-reader-popover-z-index);
    overflow: hidden;
    border: 0;
    border-radius: var(--ep-radius-sheet, var(--component-reader-popover-radius));
    background: var(--ep-reader-panel-bg, var(--ep-reader-frost));
    box-shadow: var(--ep-reader-panel-shadow, var(--ep-shadow-overlay));
    backdrop-filter: var(--reader-popover-blur);
    -webkit-backdrop-filter: var(--reader-popover-blur);
    color: var(--ep-ink-1);
    pointer-events: auto;
    animation: popoverIn var(--component-reader-transition-popover) both;
  }

  /* reader-panels mockup, chapter inspector: the count sits beside the title, the sort button at the right */
  .reader-chapters-sheet {
    background: var(--ep-bg-overlay);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    display: flex;
    flex-direction: column;
    width: min(348px, calc(100% - 32px - var(--cm-l) - var(--cm-r)));
    max-height: min(500px, calc(100% - 112px - var(--cm-b)));
  }

  .reader-sheet-heading {
    display: flex;
    flex: none;
    align-items: baseline;
    gap: 8px;
    padding: 18px 22px 6px;
  }

  .reader-sheet-title {
    color: var(--ep-ink-1);
    font-size: 14px;
    font-weight: 600;
    line-height: 18px;
    letter-spacing: -0.012em;
  }

  .reader-sheet-subtitle {
    color: var(--ep-ink-3);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .reader-sheet-sort {
    display: grid;
    flex: none;
    place-items: center;
    width: 26px;
    height: 26px;
    margin-left: auto;
    padding: 0;
    border: 0;
    border-radius: var(--ep-radius-md);
    background: transparent;
    color: var(--ep-ink-2);
    cursor: default;
  }
  .reader-sheet-sort:hover { color: var(--ep-ink-1); }
  .reader-sheet-sort:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: -2px; }

  .reader-settings-popover {
    width: min(332px, calc(100% - 32px - var(--cm-l) - var(--cm-r)));
    max-height: calc(100% - 112px - var(--cm-b));
    overflow-y: auto;
    padding: 18px 22px 18px;
  }


  .reader-inspector-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
  }

  .reader-inspector-tabs {
    display: flex;
    align-items: baseline;
    gap: 18px;
    margin: 0;
    padding: 0;
    border-bottom: 0;
    background: transparent;
  }

  .reader-inspector-tabs button {
    position: relative;
    min-height: 18px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 14px;
    line-height: 18px;
    font-weight: 500;
    letter-spacing: -0.012em;
    cursor: default;
    transition: color var(--component-reader-transition-fast);
  }

  .reader-inspector-tabs button:hover {
    color: var(--ep-ink-2);
  }

  .reader-inspector-tabs button.active {
    color: var(--ep-ink-1);
    font-weight: 600;
  }

  .reader-inspector-action {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-3);
    font-family: var(--ep-font-ui);
    font-size: 12px;
    line-height: 18px;
    font-weight: 500;
    cursor: default;
    transition: color var(--component-reader-transition-fast);
  }

  /* an action (Reset) reads as a link; a scope label (All titles) stays quiet */
  .reader-inspector-action.is-link {
    color: var(--ep-ink-2);
  }

  button.reader-inspector-action:not(.is-accent):hover {
    color: var(--ep-ink-1);
  }

  .reader-inspector-action.is-accent {
    color: var(--ep-accent);
  }

  .reader-inspector-tabs button:focus-visible,
  .reader-inspector-action:focus-visible {
    outline: 0;
    box-shadow: var(--reader-focus-ring);
  }

  /* reading aloud: the head says so in mint, after a small dot */
  .reader-inspector-action.is-playing {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: var(--ep-ok);
  }

  .reader-inspector-action.is-playing::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: var(--component-reader-pill-radius);
    background: currentColor;
  }

  /* reader-panels mockup: the head stands 6px under its tabs, the body opens 12px under the head and keeps 22px between
     its groups, so the first slider's box starts 18px under the tabs, where every other tab's first row starts. */
  .reader-settings-popover > :global(.view-slider) {
    margin-top: 22px;
  }

  .reader-inspector-head + :global(.view-slider) {
    margin-top: 18px;
  }

  .reader-settings-popover > :global(.view-slider + .rp-panel) {
    padding-top: 22px;
  }

  /* reader-panels mockup .rp-foot: the way out sits 22px under the last group, on every tab */
  .reader-settings-popover > .reader-settings-foot {
    padding-top: 22px;
  }

  .reader-more-menu {
    display: flex;
    flex-direction: column;
    width: min(238px, calc(100% - 32px - var(--cm-l) - var(--cm-r)));
    padding: 6px;
    /* a menu, not a titled panel: the mockup's .rmenu keeps the 12px layer corner */
    border-radius: var(--ep-radius-layer);
  }

  /* the app's menu row: 34px, 13px ink-1 text, a 15px ink-3 glyph */
  .reader-more-menu button {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--component-reader-control-radius);
    background: transparent;
    color: var(--ep-ink-1);
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: default;
  }

  .reader-more-menu button :global(svg) {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--ep-ink-3);
  }

  .reader-more-menu button:hover {
    background: var(--ep-hover);
  }

  .reader-more-menu button span:nth-child(2) {
    flex: 1;
  }

  /* Bar actions, the chapter's page on its site, then Back. */
  .reader-more-rule {
    flex: none;
    height: 1px;
    margin: 6px 10px;
    background: var(--ep-line);
  }

  .reader-more-state {
    color: var(--reader-accent-bright);
    font-size: 12px;
  }

  /* Every item in the bar is one 28px row with its glyph or text centred, so arrows, track, page count and the
     comments button share a centre line whatever their own size. */
  .reader-capsule-bar {
    --reader-bar-row: 28px;
    position: absolute;
    inset: auto var(--cm-r) var(--cm-b) var(--cm-l);
    z-index: var(--component-reader-chrome-z-index);
    display: flex;
    align-items: flex-end;
    gap: 18px;
    width: auto;
    height: 96px;
    /* 14px, not the mockup's 18px: our rows are 28px where its track is 20px, so the track still centres 28px up */
    padding: 0 20px 14px;
    border: 0;
    background: var(--ep-reader-bot-scrim, linear-gradient(to top, var(--ep-bg-base), transparent));
    pointer-events: auto;
  }

  .reader-chapter-link {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 7px;
    height: var(--reader-bar-row);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-2);
    font: 400 12px/18px var(--ep-font-ui);
    white-space: nowrap;
    cursor: default;
    transition: color var(--component-reader-transition-fast);
  }

  .reader-chapter-link:hover:not(:disabled) {
    color: var(--ep-ink-1);
  }

  .reader-chapter-link:disabled {
    color: var(--ep-ink-3);
    cursor: default;
  }

  /* arrows only: a wider hit area whose glyph still lines up with the bar's edge */
  .reader-chapter-link {
    flex: none;
    justify-content: center;
    width: 28px;
    border-radius: var(--ep-radius-sm);
  }

  /* -6px on both sides: the glyph meets the bar's edge and sits 12px from the track */
  .reader-chapter-link { margin-inline: -6px; }

  .reader-chapter-link--next { justify-self: end; }

  .reader-page-scrubber {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    height: var(--reader-bar-row);
    display: flex;
    align-items: center;
    cursor: default;
  }

  .reader-scrub-track,
  .reader-scrub-fill,
  .reader-scrub-bookmark,
  .reader-scrub-knob {
    position: absolute;
    inset-inline-start: 0;
    pointer-events: none;
  }

  .reader-scrub-track,
  .reader-scrub-fill {
    height: 3px;
    border-radius: var(--ep-radius-sm);
  }

  /* reader.html: the scrubber's track sits over artwork, so it is a step stronger than a plain hairline track. */
  .reader-scrub-track {
    inset-inline: 0;
    background: var(--ep-ink-1);
    opacity: 0.14;
  }

  .reader-scrub-fill {
    background: var(--ep-accent);
    transition: width var(--component-reader-transition-fast);
  }

  .reader-scrub-bookmark {
    z-index: var(--component-reader-slider-checkpoint-z-index);
    width: var(--component-reader-checkpoint-width);
    height: 10px;
    background: var(--ep-ink-1);
  }

  .reader-scrub-knob {
    top: 50%;
    width: 12px;
    height: 12px;
    margin-block-start: -6px;
    margin-inline-start: -6px;
    border-radius: var(--ep-radius-control-thumb);
    background: var(--ep-ink-1);
    box-shadow: var(--component-reader-control-shadow);
    transition: transform var(--component-reader-transition-fast);
  }

  .reader-page-scrubber.is-hovering .reader-scrub-knob,
  .reader-page-scrubber.is-dragging .reader-scrub-knob {
    transform: scale(1.08);
  }

  .reader-scrub-tip {
    position: absolute;
    bottom: 24px;
    z-index: var(--component-reader-popover-z-index);
    padding: 4px 8px;
    transform: translateX(-50%) translateY(4px);
    border-radius: var(--ep-radius-sm);
    background: var(--ep-bg-overlay);
    box-shadow: var(--ep-shadow-overlay);
    color: var(--reader-theme-ink-1);
    font-size: 12px;
    font-weight: 600;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--component-reader-transition-fast), transform var(--component-reader-transition-fast);
  }

  .reader-page-scrubber.is-hovering .reader-scrub-tip,
  .reader-page-scrubber.is-dragging .reader-scrub-tip,
  .reader-page-scrubber:focus-within .reader-scrub-tip {
    transform: translateX(-50%);
    opacity: 1;
  }

  .reader-page-scrubber input {
    position: absolute;
    inset: -4px 0;
    z-index: var(--component-reader-slider-input-z-index);
    width: 100%;
    height: 36px;
    margin: 0;
    opacity: 0;
    cursor: default;
  }

  .reader-page-count {
    min-width: 56px;
    color: var(--ep-ink-2);
    font-size: 12px;
    line-height: var(--reader-bar-row);
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
  }

  .reader-page-count b { color: var(--ep-ink-1); font-weight: 600; }

  /* reader-text.html: novels and books read their progress as a sentence, "41% · 12 min left in chapter". */
  .reader-page-count--prose { color: var(--ep-ink-3); }
  .reader-page-count--prose b { color: var(--ep-ink-2); font-weight: 500; }

  /* The chapter's comments sit with the page count, where a chapter ends and the next one begins. */
  .reader-comments-toggle {
    display: inline-flex;
    flex: none;
    align-items: center;
    height: var(--reader-bar-row);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ep-ink-2);
    font: 400 12px/18px var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: default;
    transition: color var(--component-reader-transition-fast);
  }

  .reader-comments-toggle:hover { color: var(--ep-ink-1); }
  .reader-comments-toggle.active { color: var(--reader-accent-bright); }

  /* The count floats at the bubble's upper corner, small and in the accent, so the two read as one mark. It keeps its
     own width in the row, so a long figure never runs into the next-chapter link. */
  .reader-comments-count {
    margin-inline-start: -1px;
    translate: 0 -7px;
    color: var(--reader-accent-bright);
    font: 600 10px/1 var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
  }

  /* Without the scrubber it keeps beside the next-chapter link instead of drifting to the middle. */
  [data-reader-progress="off"] .reader-comments-toggle,
  [data-reader-progress="side"] .reader-comments-toggle { margin-inline-start: auto; }

  .reader-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .reader-bottom-bar :global(button:focus-visible) {
    outline: 0;
    box-shadow: var(--reader-focus-ring);
  }

  @media (max-width: 720px) {
    .reader-top-bar {
      height: 92px;
      padding: 18px 12px 0;
    }

    .reader-top-action {
      width: 30px;
      height: 30px;
    }

    .reader-metadata-title {
      max-width: min(50vw, 420px);
      margin-left: 8px;
    }

    .reader-chapters-sheet,
    .reader-settings-popover,
    .reader-more-menu {
      top: 100px;
    }

    .reader-chapters-sheet {
      left: calc(8px + var(--cm-l));
    }

    .reader-settings-popover,
    .reader-more-menu {
      right: calc(8px + var(--cm-r));
    }

    .reader-capsule-bar {
      gap: 10px;
      height: 96px;
      padding: 20px 12px 16px;
    }

    .reader-chapter-link {
      gap: 3px;
      font-size: 10px;
    }

    .reader-page-count { min-width: 42px; font-size: 10px; }

    .reader-comments-count { translate: 0 -6px; font-size: 9px; }

    .reader-scrub-tip { bottom: 22px; font-size: 11px; }

    .reader-back-link {
      width: 30px;
      height: 30px;
    }
  }
</style>
