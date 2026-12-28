<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import {
    chapterHeadingLine, chapterHeadingParts, chapterMinutesLeft,
    repeatsChapterHeading, type ChapterHeadingParts,
  } from "../../lib/reader/readerLabels";
  import ProsePanel from "./ProsePanel.svelte";
  import AutoScrollControls from "./AutoScrollControls.svelte";
  import Switch from "../ui/Switch.svelte";
  import { nightLook } from "../../lib/reader/novelCustomization";
  import { setRuntimeSettingsTab, setSettingsOpen as showSettings } from "../../store/state.svelte";
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { registerReaderCloseGuard } from "../../lib/reader/runtime";
  import { resolveReaderRuntimeSettings } from "../../lib/reader/readerRuntimeSettings";
  import { bindReaderScreenWakeLock } from "../../lib/reader/readerScreenWakeLock";
  import { resolveNovelReaderSettings } from "../../lib/reader/novelReaderSettings";
  import { cleanNovelHtml } from "../../lib/reader/novelTextCleanup";
  import { adjacentReaderChapter } from "../../lib/reader/chapterSkip";
  import { ArrowLeft, ArrowRight, BookmarkSimple, BookOpen, CaretDown, CaretLeft, CaretRight, CircleNotch, SlidersHorizontal, X } from "phosphor-svelte";
  import { addToast, bumpContentSetupVersion, closeNovelReader, setActiveNovelDetail, setSettingsOpen, store, updateSettings } from "../../store/state.svelte";
  import {
    buildNovelDetailRecordFromLibrary,
    getNovelBookmarkEntries,
    getNovelHistoryEntries,
    getNovelLibraryChapters,
    getNovelLibraryEntry,
    getNovelPartialChapterFraction,
    getNovelProgressEntry,
    getNovelReadStats,
    isNovelChapterBookmarked,
    loadNovelLibraryState,
    parseNovelScrollLocator,
    peekNovelLibraryState,
    saveNovelLibraryState,
    toggleNovelChapterBookmark,
    updateNovelReadingProgress,
  } from "../../lib/novels/libraryState";
  import { withWrittenChapterNumbers } from "../../lib/novels/chapterNumbers";
  import { chunkNovelReaderChanges, coalesceNovelReaderChanges, loadNovelChapterContent, relayNovelReaderChanges, saveNovelReaderChanges, type NovelReaderChange } from "../../lib/novels/readerData";
  import { isDetachedReaderWindow } from "../../lib/reader/detachedChannel";
  import { openChapterPage } from "../../lib/reader/chapterPage";
  import { settleReaderOperation } from "../../lib/reader/closeOperation";
  import NocturneState from "../shared/NocturneState.svelte";
  import ReaderHud from "./ReaderHud.svelte";
  import { customizeNovelHtml, scopedNovelCss } from "../../lib/reader/novelCustomization";
  import type { ReaderChapterItem } from "./ReaderChapterSheet.svelte";
  import TtsControls from "./TtsControls.svelte";
  import { createDomTtsTextProvider, createTtsController } from "../../lib/reader/tts";
  import { captureScrollAnchor, restoreScrollAnchor, type ScrollAnchor } from "../../lib/reader/scrollAnchor";
  import { setGenericReading, setTtsPresence } from "../../lib/discord";
  import { getServerUrl } from "../../lib/client";
  import { canResolveDiscordCover, canRunDiscordCoverImprovement } from "../../lib/discord/coverImprovementGate";
  import { isDiscordPublicImageUrl } from "../../lib/discord/coverResolver";
  import { discordCoverService, type DiscordCoverSource } from "../../lib/discord/discordCoverService";
  import { discordPublicCoverResolver } from "../../lib/discord/discordPublicCoverResolver";
  import { resolveHardcoverNovelDiscordCover } from "../../lib/discord/trackerCoverResolver";
  import { startLocalFlareSolverrAndEnable } from "../../lib/flaresolverr";
  import { isSourceChallengeMessage } from "../../lib/sourceAccess";
  import { matchesKeybind, toggleFullscreen, DEFAULT_KEYBINDS } from "../../lib/keybinds";
  import { isReaderControlKeyboardTarget, registerReaderCommandHandler } from "../../lib/reader/commands";
  import {
    resolveProseReaderPalette,
  } from "../../lib/reader/prosePalette";

  let loading = $state(false);
  let error = $state<string | null>(null);
  let chapterHtml = $state("");
  let customizedChapterHtml = $state("");
  let translatedChapterHtml = $state<string | null>(null);
  const visibleChapterHtml = $derived(translatedChapterHtml ?? customizedChapterHtml);
  type LocalTranslator = {
    translate: (text: string, options?: { signal: AbortSignal }) => Promise<string>;
    destroy: () => void;
  };
  const translationApi = (globalThis as typeof globalThis & {
    Translator?: { create: (options: {
      sourceLanguage: string; targetLanguage: string; signal: AbortSignal;
      monitor: (monitor: EventTarget) => void;
    }) => Promise<LocalTranslator> };
  }).Translator;
  const translationLanguages = [
    ["en", "English"], ["pt", "Portuguese"], ["es", "Spanish"], ["ja", "Japanese"],
    ["zh", "Chinese"], ["ko", "Korean"], ["fr", "French"], ["de", "German"],
  ];
  const sourceLanguage = $derived(store.settings.novelTranslateFrom ?? "en");
  const targetLanguage = $derived(store.settings.novelTranslateInto ?? "pt");
  const translateEnabled = $derived(Boolean(translationApi && store.settings.novelTranslate));
  let translationProgress = $state<string | null>(null);
  let translationError = $state("");
  let translationTask: AbortController | null = null;
  $effect(() => {
    customizedChapterHtml;
    translatedChapterHtml = null;
    translationProgress = null;
    translationError = "";
    const sameLanguage = sourceLanguage === targetLanguage;
    if (translateEnabled && !loading && customizedChapterHtml) {
      if (sameLanguage) translationError = translate("reader_panel_translatePairError");
      else void translateChapter();
    }
    return () => translationTask?.abort();
  });

  async function translateChapter() {
    if (!translationApi || sourceLanguage === targetLanguage || !customizedChapterHtml) return;
    translationTask?.abort();
    const task = new AbortController();
    translationTask = task;
    translationError = "";
    translationProgress = translate("reader_panel_translatePreparing");
    const fragment = document.createElement("template");
    fragment.innerHTML = customizedChapterHtml;
    const nodes = document.createTreeWalker(fragment.content, NodeFilter.SHOW_TEXT);
    let translator: LocalTranslator | undefined;
    try {
      translator = await translationApi.create({
        sourceLanguage,
        targetLanguage,
        signal: task.signal,
        monitor: (monitor) => monitor.addEventListener("downloadprogress", (event) => {
          if (!task.signal.aborted) translationProgress = translate("reader_panel_translateDownload", { percent: Math.round((event as ProgressEvent).loaded * 100) });
        }),
      });
      if (task.signal.aborted) return;
      translationProgress = translate("reader_panel_translating");
      for (let item = nodes.nextNode(); item && !task.signal.aborted; item = nodes.nextNode()) {
        if (item.textContent?.trim()) item.textContent = await translator.translate(item.textContent, { signal: task.signal });
      }
      if (!task.signal.aborted) translatedChapterHtml = fragment.innerHTML;
    } catch {
      if (!task.signal.aborted) translationError = translate("reader_panel_translateFailed");
    } finally {
      translator?.destroy();
      if (translationTask === task) { translationTask = null; translationProgress = null; }
    }
  }
  const customNovelCss = $derived(scopedNovelCss(store.settings.novelCustomization?.snippets ?? [], "[data-novel-reader-text]", store.settings.novelCustomization?.primaryCode?.css));

  const textCleanup = $derived({
    splitWords: store.settings.novelSplitParagraphs ? store.settings.novelSplitAfter ?? 200 : 0,
    plainLetters: store.settings.novelPlainLetters ?? true,
    blockImages: store.settings.novelBlockImages ?? false,
  });
  $effect(() => {
    const original = cleanNovelHtml(chapterHtml, textCleanup);
    const customization = $state.snapshot(store.settings.novelCustomization);
    const controller = new AbortController();
    customizedChapterHtml = original;
    void customizeNovelHtml(original, customization, controller.signal).then((value) => {
      if (!controller.signal.aborted) customizedChapterHtml = value;
    });
    return () => controller.abort();
  });
  let toolsOpen = $state(false);
  let inspectorTab = $state("text");
  let uiVisible = $state(true);
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let pointerInsideHud = false;

  const novelReaderSettings = $derived(resolveNovelReaderSettings(store.settings));
  const keepAwake = $derived(resolveReaderRuntimeSettings(store.settings).keepAwake);
  $effect(() => bindReaderScreenWakeLock(keepAwake));

  let readerBodyEl: HTMLElement | null = $state(null);
  let viewerEl: HTMLElement | null = $state(null);
  // The quiet edges above and below the chapter text: where it starts and ends, and the chapters on either side.
  let topEdgeEl: HTMLElement | null = $state(null);
  let bottomEdgeEl: HTMLElement | null = $state(null);
  /** Going back through the top edge opens the previous chapter at its end, next to where the reader was. */
  let openAtEndChapterId: string | null = null;
  let autoScrolling = $state(false);

  $effect(() => {
    const viewer = viewerEl;
    if (!viewer || !autoScrolling || loading || error) return;
    const speed = [12, 22, 35, 55, 85][store.settings.novelAutoScrollSpeed ?? 2] ?? 35;
    let previous = 0;
    let distance = 0;
    let frame = requestAnimationFrame(scroll);
    function scroll(now: number) {
      if (!viewer) return;
      if (previous) {
        distance += Math.min(now - previous, 100) * speed / 1000;
        if (distance >= 1) {
          viewer.scrollTop += Math.floor(distance);
          distance %= 1;
        }
      }
      previous = now;
      if (viewer.scrollTop + viewer.clientHeight + 1 < viewer.scrollHeight) frame = requestAnimationFrame(scroll);
      else if (nextChapter && store.settings.novelAutoNextChapter) advanceAtEnd();
      else autoScrolling = false;
    }
    return () => cancelAnimationFrame(frame);
  });
  let progressSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let progressSaveChain = Promise.resolve();
  let progressVersion = 0;
  let persistedProgressVersion = 0;
  let queuedProgressVersion = -1;
  let queuedProgressSave: Promise<void> | null = null;
  let readerQuiescing = false;
  let restoreQuiescing = false;
  let restoreCloseExpired = false;
  let restoreNeedsFinalSave = false;
  type RestorePreparationResult = { ok: true } | {
    ok: false; code: "RESTORE_REFUSED_READER_NOT_FLUSHED"; reason: "save_failed" | "timeout";
  };
  let closeOperation: Promise<RestorePreparationResult> | null = null;
  let restorePreparation: Promise<RestorePreparationResult> | null = null;
  const chapterLoads = new Set<Promise<void>>();
  const scopeLoads = new Set<Promise<void>>();
  let restoredChapterKey: string | null = null;
  let restoringScrollPosition = false;
  let loadedChapterKey: string | null = null;
  /** Where the reader is in the open chapter (0-1), for the HUD; null until the chapter has been placed. */
  let liveChapterFraction = $state<number | null>(null);
  const tts = createTtsController();
  let speakChapter: string | null = null;
  tts.onFinish(() => {
    if (nextChapter && !loading && !readerQuiescing) void openChapter(nextChapter, false, true);
  });

  async function openPanelSettings(presets = false) {
    if (!(await requestClose()).ok) return;
    setRuntimeSettingsTab(presets ? "reader-presets" : "reader-novels");
    showSettings(true);
  }

  let ttsStateVersion = $state(0);
  let lastDiscordTtsPlaying = false;
  let lastDiscordNovelId: string | null = null;
  let lastDiscordNovelChapterId: string | null = null;
  let lastDiscordPrivacySignature: string | null = null;
  let hardcoverStateVersion = $state(0);
  let discordCoverNovelId: string | null = null;
  let discordCoverLookupKey: string | null = null;
  let discordCoverLookupVersion = 0;
  let discordPublicCoverUrl: string | null = null;
  let chapterLoadGeneration = 0;
  let scopeLoadGeneration = 0;
  /** Changes a detached window has not handed to the main window yet. */
  let unsentChanges: NovelReaderChange[] = [];
  let detaching = false;
  let libraryState = $state(peekNovelLibraryState({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  }));

  const activeReader = $derived(store.activeNovelReader);
  const activeDetail = $derived(store.activeNovelDetail);
  const scopeInput = $derived({
    profileId: store.runtimeResolvedLocalProfileId,
    serverUrl: store.runtimeServerUrl,
  });
  // the open chapter's page on the source site, resolved through its plugin when the comments panel asks
  const commentsTarget = $derived.by(() => {
    const chapter = activeReader;
    if (!chapter) return undefined;
    const scope = { ...scopeInput };
    return {
      kind: "novel" as const,
      id: chapter.chapterId,
      title: chapter.chapterTitle,
      resolve: async () => (await import("../../lib/novels/sources")).resolveInstalledNovelChapterUrl(scope, chapter.sourceId, chapter.chapterPath),
    };
  });
  const currentNovel = $derived.by(() => {
    if (!activeReader) return null;
    const entry = getNovelLibraryEntry(libraryState, activeReader.novelId);
    const novel = activeDetail?.novel.id === activeReader.novelId
      ? activeDetail.novel
      : entry && buildNovelDetailRecordFromLibrary(entry, getNovelLibraryChapters(libraryState, activeReader.novelId));
    return novel && { ...novel, chapters: withWrittenChapterNumbers(novel.chapters) };
  });
  const currentChapterIndex = $derived.by(() => {
    if (!activeReader || !currentNovel) return -1;
    return currentNovel.chapters.findIndex((entry) => entry.id === activeReader.chapterId);
  });
  const chapterSkips = $derived({
    skipRead: store.settings.novelSkipRead ?? false,
    skipDuplicates: store.settings.novelSkipDuplicates ?? true,
  });
  const neighbourChapter = (step: 1 | -1) => currentNovel
    ? adjacentReaderChapter(currentNovel.chapters, currentChapterIndex, step, chapterSkips,
      (chapter) => ({ number: chapter.chapterNumber, read: !chapter.unread }))
    : null;
  const previousChapter = $derived(neighbourChapter(-1));
  const nextChapter = $derived(neighbourChapter(1));
  /** Settings › Reader › Mark read at, as a fraction of the chapter. */
  const markReadAt = $derived((store.settings.novelMarkReadAt ?? 95) / 100);
  const currentStats = $derived.by(() => activeReader ? getNovelReadStats(libraryState, activeReader.novelId) : null);
  const currentBookmarks = $derived.by(() => activeReader ? getNovelBookmarkEntries(libraryState, activeReader.novelId) : []);
  const currentChapterBookmarked = $derived.by(() => currentBookmarks.some((entry) => entry.chapterId === activeReader?.chapterId));
  /** The bar follows the place in this chapter, as in reader-text.html; the Chapters panel moves between chapters. */
  const chapterFraction = $derived(liveChapterFraction ?? 0);
  const sliderMax = 100;
  const sliderValue = $derived(1 + Math.round(chapterFraction * 99));
  const sliderPct = $derived(chapterFraction * 100);
  const chapterHeadingOf = (name: string | null | undefined, number: number | null | undefined) =>
    chapterHeadingParts(name, number, (value) => $_("detail_chapterNumber", { value }));
  const headingParts = $derived.by(() => {
    const chapter = currentChapterIndex >= 0 ? currentNovel?.chapters[currentChapterIndex] : null;
    return chapterHeadingOf(activeReader?.chapterTitle || chapter?.title, chapter?.chapterNumber);
  });
  const chapterPlainText = $derived(
    visibleChapterHtml.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&[#a-z0-9]+;/gi, " "),
  );
  const minutesLeft = $derived(chapterMinutesLeft(chapterPlainText, chapterFraction));

  const chapterSheetItems = $derived.by<ReaderChapterItem[]>(() => {
    if (!currentNovel) return [];
    return currentNovel.chapters.map((chapter) => {
      const percent = chapter.id === activeReader?.chapterId
        ? chapterFraction * 100
        : undefined;
      return {
        id: chapter.id,
        title: chapter.title,
        number: chapter.chapterNumber,
        percent,
        current: chapter.id === activeReader?.chapterId,
        read: !chapter.unread,
      };
    });
  });

  /** The chapter text's own scroll range. The edges above and below it never count as reading progress. */
  function chapterScrollRange() {
    if (!viewerEl) return { start: 0, length: 0 };
    const start = topEdgeEl?.offsetHeight ?? 0;
    const end = bottomEdgeEl?.offsetHeight ?? 0;
    return { start, length: Math.max(0, viewerEl.scrollHeight - viewerEl.clientHeight - start - end) };
  }

  function queueReaderChange(change: NovelReaderChange) {
    unsentChanges = coalesceNovelReaderChanges([...unsentChanges, change]);
  }

  function currentChapterScrollProgress(): number {
    if (!viewerEl) return 0;
    const { start, length } = chapterScrollRange();
    if (length === 0) return chapterHtml.trim() ? 1 : 0;
    return Math.max(0, Math.min(1, (viewerEl.scrollTop - start) / length));
  }

  async function flushNovelProgress() {
    if (progressSaveTimer) {
      clearTimeout(progressSaveTimer);
      progressSaveTimer = null;
    }
    const version = progressVersion;
    if (queuedProgressSave && queuedProgressVersion === version) return queuedProgressSave;
    if (version === persistedProgressVersion) return progressSaveChain;
    const snapshot = libraryState;
    const requestScope = { ...scopeInput };
    const changes = coalesceNovelReaderChanges(unsentChanges.splice(0));
    const operation = progressSaveChain.catch(() => {}).then(async () => {
      let saved: typeof libraryState;
      if (isDetachedReaderWindow()) {
        const chunks = chunkNovelReaderChanges(changes);
        if (chunks.length === 0) {
          saved = await relayNovelReaderChanges([], snapshot, requestScope);
        } else {
          saved = snapshot;
          for (let index = 0; index < chunks.length; index += 1) {
            try {
              saved = await relayNovelReaderChanges(chunks[index]!, snapshot, requestScope);
            } catch (relayError) {
              const remaining = chunks.slice(index).flat();
              unsentChanges = coalesceNovelReaderChanges([...remaining, ...unsentChanges]);
              throw relayError;
            }
          }
        }
      } else if (changes.length === 0) {
        saved = await saveNovelLibraryState(snapshot, requestScope);
      } else {
        // Only the changes: sync may have updated the library since this reader opened.
        try {
          saved = await saveNovelReaderChanges(requestScope, changes);
        } catch (saveError) {
          unsentChanges = coalesceNovelReaderChanges([...changes, ...unsentChanges]);
          throw saveError;
        }
      }
      persistedProgressVersion = version;
      if (version === progressVersion) libraryState = saved;
    });
    progressSaveChain = operation.catch(() => {});
    queuedProgressVersion = version;
    queuedProgressSave = operation;
    void operation.finally(() => {
      if (queuedProgressSave === operation) queuedProgressSave = null;
    }).catch(() => {});
    await operation;
  }

  function recordNovelProgress(chapterProgress: number, completed = false) {
    if (readerQuiescing) return;
    const reader = activeReader;
    if (!reader || !getNovelLibraryEntry(libraryState, reader.novelId)) return;
    const normalized = Math.max(0, Math.min(1, chapterProgress));
    if (normalized <= 0 && !completed) return;
    const change = {
      novelId: reader.novelId,
      chapterId: reader.chapterId,
      chapterTitle: reader.chapterTitle,
      chapterProgress: normalized,
      completed,
      updatedAt: Date.now(),
      markReadAt,
    };
    libraryState = updateNovelReadingProgress(libraryState, change);
    queueReaderChange({ kind: "progress", ...change });
    progressVersion += 1;
    syncActiveDetail(libraryState);
    bumpContentSetupVersion();
    if (progressSaveTimer) clearTimeout(progressSaveTimer);
    progressSaveTimer = setTimeout(() => {
      progressSaveTimer = null;
      void flushNovelProgress().catch(console.error);
    }, 450);
  }

  const preloadLevels = [80, 90, 95, 100] as const;
  let preloaded: { key: string; content: Promise<string | null> } | null = null;
  let advancing = false;

  function advanceAtEnd() {
    if (advancing || !nextChapter || readerQuiescing || loading || tts.state.isPlaying || tts.state.isPaused) return;
    advancing = true;
    void openChapter(nextChapter).finally(() => { advancing = false; });
  }

  function handleNovelScroll() {
    const key = activeReader ? `${activeReader.novelId}:${activeReader.chapterId}` : null;
    if (loading || error || !chapterHtml.trim()
      || !key || loadedChapterKey !== key || restoredChapterKey !== key) return;
    const fraction = currentChapterScrollProgress();
    liveChapterFraction = fraction;
    if (restoringScrollPosition) return;
    recordNovelProgress(fraction);
    if (!store.settings.novelAutoNextChapter || !activeReader || !nextChapter || !viewerEl || readerQuiescing) return;
    if (fraction * 100 >= (store.settings.novelLoadNextAt ?? 95)) {
      const target = { ...activeReader, chapterId: nextChapter.id, chapterTitle: nextChapter.title, chapterPath: nextChapter.path };
      const key = JSON.stringify([scopeInput, target.sourceId, target.novelId, target.chapterId, target.chapterPath]);
      if (preloaded?.key !== key) {
        // A failed speculative read must still allow a normal load when the reader reaches the chapter.
        const content = loadNovelChapterContent({ ...scopeInput }, target).catch(() => null);
        preloaded = { key, content };
        const operation = content.then(() => {});
        chapterLoads.add(operation);
        void operation.finally(() => chapterLoads.delete(operation));
      }
    }
    if (viewerEl.scrollTop + viewerEl.clientHeight >= viewerEl.scrollHeight - 1) advanceAtEnd();
  }

  /** At either edge nothing is left to scroll, so the wheel itself carries the reader into the neighbouring chapter. */
  function handleNovelWheel(event: WheelEvent) {
    if (!store.settings.novelAutoNextChapter || loading || error || restoringScrollPosition || !activeReader || !viewerEl) return;
    const range = viewerEl.scrollHeight - viewerEl.clientHeight;
    if (range <= 96) return;
    if (event.deltaY > 0 && viewerEl.scrollTop >= range - 1) advanceAtEnd();
    else if (event.deltaY < 0 && viewerEl.scrollTop <= 1 && previousChapter && !advancing && !tts.state.isPlaying && !tts.state.isPaused) {
      advancing = true;
      void openChapter(previousChapter, true).finally(() => { advancing = false; });
    }
  }
  $effect(() => {
    const unsubscribe = tts.subscribe(() => {
      ttsStateVersion += 1;
    });
    return unsubscribe;
  });

  $effect(() => {
    const handleHardcoverStateChanged = () => {
      hardcoverStateVersion += 1;
    };
    globalThis.addEventListener?.("epigraph-hardcover-state-changed", handleHardcoverStateChanged);
    return () => {
      globalThis.removeEventListener?.("epigraph-hardcover-state-changed", handleHardcoverStateChanged);
    };
  });

  $effect(() => {
    // Rich presence belongs to the main window; a second window would fight it for the same activity.
    if (isDetachedReaderWindow()) return;
    hardcoverStateVersion;
    const novelId = currentNovel?.id ?? null;
    const title = currentNovel?.title;
    const chapter = currentNovel && currentChapterIndex >= 0 ? currentNovel.chapters[currentChapterIndex] : null;
    if (!store.settings.discordRpc || !novelId || !title) {
      lastDiscordNovelId = novelId;
      lastDiscordNovelChapterId = chapter?.id ?? null;
      lastDiscordPrivacySignature = null;
      return;
    }
    refreshDiscordCoverForNovel(currentNovel);
    const privacySignature = discordPrivacySignature();
    const reason = novelId !== lastDiscordNovelId
      ? "work-change"
      : chapter?.id !== lastDiscordNovelChapterId
        ? "chapter-change"
        : privacySignature !== lastDiscordPrivacySignature
          ? "privacy-change"
          : "progress";
    lastDiscordNovelId = novelId;
    lastDiscordNovelChapterId = chapter?.id ?? null;
    lastDiscordPrivacySignature = privacySignature;
    void setGenericReading(
      title,
      store.settings,
      reason,
      novelDiscordState(chapter),
      discordPublicCoverUrl,
      novelDiscordProgressPercent(),
    );
  });

  $effect(() => {
    if (isDetachedReaderWindow()) return;
    ttsStateVersion;
    const playing = tts.state.isPlaying;
    const title = currentNovel?.title;
    if (store.settings.discordRpc && title && playing !== lastDiscordTtsPlaying) {
      void setTtsPresence(title, playing, store.settings, discordPublicCoverUrl);
    }
    lastDiscordTtsPlaying = playing;
  });

  function novelDiscordCoverSource(novel: NonNullable<typeof currentNovel>): DiscordCoverSource | null {
    if (!isDiscordPublicImageUrl(novel.coverUrl)) return null;
    return { type: "public-url", value: novel.coverUrl };
  }

  function coverSourceKey(source: DiscordCoverSource | null): string | null {
    if (!source?.value) return null;
    return `${source.type}:${source.value}`;
  }

  function refreshDiscordCoverForNovel(novel: NonNullable<typeof currentNovel>) {
    const canShowCover = canResolveDiscordCover(store.settings);
    const shouldImproveCover = canRunDiscordCoverImprovement(store.settings);
    const fallbackCover = isDiscordPublicImageUrl(novel.coverUrl) ? novel.coverUrl : null;
    if (!canShowCover) {
      discordCoverLookupKey = null;
      discordPublicCoverUrl = null;
      return;
    }
    if (novel.id !== discordCoverNovelId) {
      discordCoverNovelId = novel.id;
      discordCoverLookupKey = null;
      discordPublicCoverUrl = fallbackCover;
      discordCoverLookupVersion += 1;
    }

    const source = novelDiscordCoverSource(novel);
    const hardcoverScopeInput = {
      profileId: store.runtimeResolvedLocalProfileId,
      serverUrl: store.runtimeServerUrl ?? getServerUrl(),
    };
    const trackerKey = [
      "hardcover",
      hardcoverScopeInput.profileId ?? "",
      hardcoverScopeInput.serverUrl ?? "",
      hardcoverStateVersion,
    ].join(":");
    const key = [
      "tracker-first",
      fallbackCover ?? "",
      trackerKey,
      coverSourceKey(source) ?? "",
    ].join(":");
    if (discordCoverLookupKey === key) return;

    const lookupVersion = ++discordCoverLookupVersion;
    discordCoverLookupKey = key;
    void discordPublicCoverResolver.resolve({
      settings: store.settings,
      workKind: "novel",
      workId: novel.id,
      existingPublicCoverUrl: fallbackCover,
      trackerKey,
      resolveTrackerCover: () => resolveHardcoverNovelDiscordCover({
        novelId: novel.id,
        title: novel.title,
        scopeInput: hardcoverScopeInput,
      }),
      workerSource: shouldImproveCover ? source : null,
      resolveWorkerCover: shouldImproveCover && source
        ? (candidate) => discordCoverService.resolveOptimizedCover({
            settings: store.settings,
            workKind: "novel",
            workId: novel.id,
            source: candidate,
          })
        : null,
    }).then((result) => {
      const coverUrl = result?.url ?? null;
      if (!coverUrl || lookupVersion !== discordCoverLookupVersion) return;
      if (currentNovel?.id !== novel.id || !canResolveDiscordCover(store.settings)) return;
      const chapter = currentNovel && currentChapterIndex >= 0 ? currentNovel.chapters[currentChapterIndex] : null;
      discordPublicCoverUrl = coverUrl;
      void setGenericReading(
        novel.title,
        store.settings,
        "work-change",
        novelDiscordState(chapter),
        coverUrl,
        novelDiscordProgressPercent(),
      );
      if (tts.state.isPlaying) void setTtsPresence(novel.title, true, store.settings, coverUrl);
    });
  }

  const progressLabel = $derived(`${Math.round(chapterFraction * 100)}%`);
  const progressNote = $derived(minutesLeft === null ? "" : $_("reader_minLeftInChapter", { count: minutesLeft }));

  /** Moves to a place in this chapter's text, from the bar's scrubber. */
  function seekChapterFraction(fraction: number) {
    if (!viewerEl) return;
    const { start, length } = chapterScrollRange();
    viewerEl.scrollTop = start + length * Math.max(0, Math.min(1, fraction));
  }

  function selectNovelChapter(id: string | number) {
    const index = currentNovel?.chapters.findIndex((chapter) => chapter.id === String(id)) ?? -1;
    if (index >= 0) openChapterByIndex(index);
  }


  function showUi() {
    uiVisible = true;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (pointerInsideHud) {
        hideTimer = null;
        return;
      }
      uiVisible = false;
    }, 3200);
  }

  function keepHudVisible() {
    pointerInsideHud = true;
    uiVisible = true;
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function releaseHudVisibility() {
    pointerInsideHud = false;
    showUi();
  }

  function discordPrivacySignature() {
    const settings = store.settings;
    return JSON.stringify({
      privateMode: settings.discordRpcPrivateMode,
      showCover: settings.discordRpcShowCover,
      improveCovers: settings.discordRpcImproveCovers,
      showProgress: settings.discordRpcShowProgress,
      showTitle: settings.discordRpcShowTitle,
    });
  }

  function novelDiscordState(chapter: NonNullable<typeof currentNovel>["chapters"][number] | null): string | undefined {
    return chapter ? translate("detail_chapterNumber", { value: chapter.chapterNumber ?? chapter.order + 1 }) : undefined;
  }

  function novelDiscordProgressPercent(): number | undefined {
    if (currentStats && Number.isFinite(currentStats.progressPercent)) return currentStats.progressPercent * 100;
    const count = currentNovel?.chapters.length ?? 0;
    return count > 1 && currentChapterIndex >= 0 ? (currentChapterIndex / (count - 1)) * 100 : undefined;
  }

  const proseTheme = $derived(store.settings.proseReaderTheme ?? "nocturne");
  const proseFontSize = $derived(store.settings.proseReaderFontSize ?? 18);
  const proseLineHeight = $derived(store.settings.proseReaderLineHeight ?? 1.75);
  const proseParagraphSpacing = $derived(store.settings.proseReaderParagraphSpacing ?? 1.1);
  const proseContentWidth = $derived(store.settings.proseReaderContentWidth ?? 760);
  const proseFontFamily = $derived(store.settings.proseReaderFontFamily || "Georgia, serif");
  const proseTextAlign = $derived(store.settings.proseReaderTextAlign ?? "left");
  const prosePalette = $derived.by(() => {
    // Custom colors belong to Nocturne: picking another theme always shows that theme.
    return novelReaderSettings.customColors
      ? resolveProseReaderPalette(proseTheme, novelReaderSettings.customTextColor, novelReaderSettings.customBackgroundColor)
      : resolveProseReaderPalette(proseTheme);
  });
  const proseLayoutKey = $derived(
    `${store.settings.proseReaderMargin}|${store.settings.novelFirstLineIndent}|${proseFontSize}|${proseLineHeight}|${proseParagraphSpacing}|${proseContentWidth}|${proseFontFamily}|${proseTextAlign}|${store.settings.proseReaderFullWidth ? 1 : 0}`,
  );
  let proseLayoutAnchor: ScrollAnchor | null = null;
  let anchoredProseLayoutKey = "";

  // Zooming or reshaping the text reflows the whole chapter; keep the passage being read in place.
  $effect.pre(() => {
    const layoutKey = proseLayoutKey;
    untrack(() => {
      const chapterKey = activeReader ? `${activeReader.novelId}:${activeReader.chapterId}` : null;
      const settled = !!chapterKey && restoredChapterKey === chapterKey && !!viewerEl && !!readerBodyEl;
      proseLayoutAnchor = settled && anchoredProseLayoutKey && anchoredProseLayoutKey !== layoutKey
        ? captureScrollAnchor(viewerEl!, proseAnchorCandidates(readerBodyEl!))
        : null;
      anchoredProseLayoutKey = layoutKey;
    });
  });

  $effect(() => {
    proseLayoutKey;
    const anchor = proseLayoutAnchor;
    proseLayoutAnchor = null;
    if (anchor && viewerEl) restoreScrollAnchor(viewerEl, anchor);
  });

  function proseAnchorCandidates(body: HTMLElement): HTMLElement[] {
    const blocks = Array.from(body.querySelectorAll<HTMLElement>("p, li, blockquote, pre, h1, h2, h3, h4, h5, h6, img, figure, table, hr"));
    return [...blocks, body];
  }

  const readerErrorIsSourceChallenge = $derived(error ? isSourceChallengeMessage(error) : false);
  const readerErrorBody = $derived.by(() => {
    if (!error) return "";
    if (!readerErrorIsSourceChallenge) return error;
    return store.settings.flareSolverrEnabled
      ? $_("reader.novel.sourceStillBlocked")
      : $_("reader.novel.sourceNeedsFlaresolverr");
  });

  async function startFlareSolverrForChapter() {
    try {
      await startLocalFlareSolverrAndEnable();
      addToast({
        kind: "success",
        title: translate("ui_flaresolverrEnabled"),
        body: translate("ui_retryTheChapterAfterTheLocalServiceIs"),
      });
    } catch (startError) {
      addToast({
        kind: "error",
        title: translate("ui_flaresolverrUnavailable"),
        body: startError instanceof Error ? startError.message : translate("ui_openSettingsToConfigureFlaresolverr"),
        duration: 7000,
        action: { label: translate("detail_actions_openSettings"), run: () => setSettingsOpen(true) },
      });
    }
  }

  function cycleProseTheme() {
    const themes = ["nocturne", "dark", "sepia", "light", "oled", "slate", "forest", "nord", "warm"] as const;
    const current = themes.findIndex((theme) => theme === proseTheme);
    updateSettings({ proseReaderTheme: themes[(current + 1) % themes.length] });
  }

  function setFontSize(value: number) {
    updateSettings({ proseReaderFontSize: Math.max(12, Math.min(32, Math.round(value))) });
  }

  function updateFontSize(delta: number) {
    setFontSize(proseFontSize + delta);
  }

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (toolsOpen) { toolsOpen = false; return; }
      requestClose();
      return;
    }
    if (isReaderControlKeyboardTarget(event.target)) return;
    if (event.key === " " && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) autoScrolling = !autoScrolling;
      return;
    }
    const keybinds = store.settings.keybinds ?? DEFAULT_KEYBINDS;
    if (matchesKeybind(event, keybinds.exitReader)) {
      event.preventDefault();
      requestClose();
      return;
    }
    if (matchesKeybind(event, keybinds.chapterLeft) || matchesKeybind(event, keybinds.chapterRight)) {
      event.preventDefault();
      openRelativeChapter(matchesKeybind(event, keybinds.chapterLeft) ? "prev" : "next");
      return;
    }
    if (event.ctrlKey && (event.key === "=" || event.key === "+")) {
      event.preventDefault();
      updateFontSize(1);
      return;
    }
    if (event.ctrlKey && event.key === "-") {
      event.preventDefault();
      updateFontSize(-1);
      return;
    }
    if (event.ctrlKey && event.key === "0") {
      event.preventDefault();
      updateSettings({ proseReaderFontSize: 18 });
      return;
    }
    if (matchesKeybind(event, keybinds.toggleFullscreen)) {
      event.preventDefault();
      void toggleFullscreen();
      return;
    }
    if (matchesKeybind(event, keybinds.toggleBookmark)) {
      event.preventDefault();
      toggleCurrentChapterBookmark();
    }
  }

  function sanitizeChapterHtml(input: string, heading?: { name: string; parts: ChapterHeadingParts }): string {
    if (typeof DOMParser === "undefined") return input;
    const parser = new DOMParser();
    const doc = parser.parseFromString(input, "text/html");
    doc.querySelectorAll("script, style, iframe, object, embed, link, meta").forEach((node) => node.remove());
    doc.querySelectorAll("*").forEach((node) => {
      for (const attribute of [...node.attributes]) {
        if (attribute.name.startsWith("on")) node.removeAttribute(attribute.name);
      }
    });
    if (heading) dropRepeatedHeading(doc, heading.name, heading.parts);
    return doc.body.innerHTML;
  }

  /** The source's own title lines at the top of the text, which the page heading already shows. */
  function dropRepeatedHeading(doc: Document, name: string, parts: ChapterHeadingParts) {
    const blocks = Array.from(doc.body.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6, p"))
      .filter((block) => block.textContent?.trim())
      .slice(0, 2);
    for (const block of blocks) {
      const before = doc.createRange();
      before.setStart(doc.body, 0);
      before.setEndBefore(block);
      if (before.toString().trim() || !repeatsChapterHeading(block.textContent ?? "", name, parts)) return;
      block.remove();
    }
  }

  function syncActiveDetail(state: typeof libraryState) {
    if (!activeDetail || !activeReader || activeDetail.novel.id !== activeReader.novelId) return;
    const entry = getNovelLibraryEntry(state, activeReader.novelId);
    if (!entry) return;
    setActiveNovelDetail({
      novel: buildNovelDetailRecordFromLibrary(entry, getNovelLibraryChapters(state, activeReader.novelId)),
      inLibrary: true,
    });
  }

  function loadChapter() {
    if (readerQuiescing) return Promise.resolve();
    const operation = loadChapterContent();
    chapterLoads.add(operation);
    void operation.finally(() => chapterLoads.delete(operation)).catch(() => {});
    return operation;
  }

  async function loadChapterContent() {
    if (!activeReader || readerQuiescing) return;
    const generation = ++chapterLoadGeneration;
    const reader = { ...activeReader };
    const nextChapterKey = `${reader.novelId}:${reader.chapterId}`;
    loading = true;
    restoredChapterKey = null;
    liveChapterFraction = null;
    if (loadedChapterKey && loadedChapterKey !== nextChapterKey) {
      if (isDetachedReaderWindow()) void flushNovelProgress().catch(reportProgressSaveError);
      else await flushNovelProgress().catch(console.error);
    }
    if (readerQuiescing) return;
    loadedChapterKey = nextChapterKey;
    restoredChapterKey = null;
    const requestScope = { ...scopeInput };
    const isCurrent = () => (
      !readerQuiescing && generation === chapterLoadGeneration
      && activeReader?.novelId === reader.novelId
      && activeReader?.chapterId === reader.chapterId
    );
    loading = true;
    error = null;
    try {
      const nextLibraryState = await loadNovelLibraryState(requestScope);
      if (!isCurrent()) return;
      libraryState = nextLibraryState;
      const preloadKey = JSON.stringify([requestScope, reader.sourceId, reader.novelId, reader.chapterId, reader.chapterPath]);
      const cached = preloaded?.key === preloadKey ? preloaded.content : null;
      preloaded = null;
      const content = (await cached) ?? await loadNovelChapterContent(requestScope, reader);
      if (!isCurrent()) return;
      const chapter = currentNovel?.chapters.find((entry) => entry.id === reader.chapterId);
      const name = reader.chapterTitle || chapter?.title || "";
      chapterHtml = sanitizeChapterHtml(content, { name, parts: chapterHeadingOf(name, chapter?.chapterNumber) });
    } catch (chapterError) {
      if (!isCurrent()) return;
      error = chapterError instanceof Error ? chapterError.message : String(chapterError);
      chapterHtml = "";
    } finally {
      if (isCurrent()) loading = false;
    }
  }

  async function refreshTtsProvider() {
    await tick();
    if (!readerBodyEl || loading || error || !visibleChapterHtml.trim()) {
      tts.setProvider(null);
      return;
    }
    tts.setProvider(createDomTtsTextProvider(readerBodyEl, "p, li, blockquote, h1, h2, h3, h4, h5, h6"));
    if (speakChapter && speakChapter === activeReader?.chapterId && !translationProgress) {
      speakChapter = null;
      tts.play(0);
    }
  }

  async function restoreNovelScrollPosition() {
    const reader = activeReader;
    if (!reader || loading || error || !chapterHtml.trim()) return;
    const key = `${reader.novelId}:${reader.chapterId}`;
    if (restoredChapterKey === key) return;
    await tick();
    if (!viewerEl || activeReader?.chapterId !== reader.chapterId) return;
    const progress = getNovelProgressEntry(libraryState, reader.novelId);
    const progressFraction = progress?.chapterId === reader.chapterId
      ? parseNovelScrollLocator(progress.locator, reader.chapterId)
      : null;
    const history = getNovelHistoryEntries(libraryState, reader.novelId)
      .find((entry) => entry.chapterId === reader.chapterId);
    const chapter = libraryState.chapters.find((entry) => entry.novelId === reader.novelId && entry.id === reader.chapterId);
    const fraction = progressFraction ?? parseNovelScrollLocator(history?.locator, reader.chapterId)
      ?? getNovelPartialChapterFraction(chapter);
    const atEnd = openAtEndChapterId === reader.chapterId;
    openAtEndChapterId = null;
    restoringScrollPosition = true;
    // A chapter opens at its text, with the edge above it just out of view; one opened by going back opens at its end.
    const { start, length } = chapterScrollRange();
    viewerEl.scrollTop = start + length * (atEnd ? 1 : fraction && fraction > 0 ? fraction : 0);
    restoredChapterKey = key;
    liveChapterFraction = currentChapterScrollProgress();
    // A chapter that fits on screen has nowhere to scroll, so opening it is reading it.
    if (length <= 0 && (store.settings.novelMarkShortRead ?? true) && liveChapterFraction >= 1) recordNovelProgress(1, true);
    requestAnimationFrame(() => { restoringScrollPosition = false; });
  }

  async function toggleCurrentChapterBookmark() {
    if (readerQuiescing || !activeReader || !getNovelLibraryEntry(libraryState, activeReader.novelId)) return;
    const chapterTitle = activeReader.chapterTitle;
    const bookmark = {
      novelId: activeReader.novelId,
      chapterId: activeReader.chapterId,
      chapterTitle: activeReader.chapterTitle,
      locator: activeReader.chapterId,
    };
    libraryState = toggleNovelChapterBookmark(libraryState, bookmark);
    queueReaderChange({ kind: "bookmark", ...bookmark, bookmarked: isNovelChapterBookmarked(libraryState, bookmark) });
    progressVersion += 1;
    try { await flushNovelProgress(); }
    catch (saveError) { reportProgressSaveError(saveError); return; }
    if (readerQuiescing) return;
    syncActiveDetail(libraryState);
    bumpContentSetupVersion();
    addToast({
      kind: "info",
      title: currentChapterBookmarked ? translate("ui_bookmarkRemoved") : translate("ui_bookmarkSaved"),
      body: chapterTitle,
    });
  }

  async function openChapter(target: NonNullable<typeof currentNovel>["chapters"][number] | null, atEnd = false, speak = false): Promise<boolean> {
    if (readerQuiescing || !activeReader || !target || loading) return false;
    openAtEndChapterId = atEnd ? target.id : null;
    const fraction = currentChapterScrollProgress();
    if (target.id === nextChapter?.id && fraction >= markReadAt) recordNovelProgress(1, true);
    if (isDetachedReaderWindow()) {
      const flushed = await settleReaderOperation(flushNovelProgress(), 1500);
      if (flushed.status === "rejected") reportProgressSaveError(flushed.error);
      else if (flushed.status === "timeout") reportProgressSaveError(new Error("Novel progress relay timed out."));
    } else {
      try { await flushNovelProgress(); }
      catch (saveError) { reportProgressSaveError(saveError); return false; }
    }
    if (readerQuiescing || !activeReader) return false;
    tts.stop();
    restoredChapterKey = null;
    speakChapter = speak ? target.id : null;
    store.setActiveNovelReader({
      ...activeReader,
      chapterId: target.id,
      chapterPath: target.path,
      chapterTitle: target.title,
    });
    return true;
  }

  function openRelativeChapter(direction: "prev" | "next") {
    void openChapter(direction === "prev" ? previousChapter : nextChapter);
  }

  /** The chapter an edge leads to, named as in the bar: "Chapter 8 · Station Nine". */
  function edgeHeading(chapter: { title?: string | null; chapterNumber?: number | null }) {
    return chapterHeadingLine(chapterHeadingParts(chapter.title, chapter.chapterNumber, (value) => $_("detail_chapterNumber", { value })));
  }

  function chapterEdgeLabel(edge: "start" | "end") {
    const number = currentNovel?.chapters[currentChapterIndex]?.chapterNumber ?? null;
    if (edge === "start") return number === null ? $_("reader_start_ofUnnumbered") : $_("reader_start_of", { number });
    return number === null ? $_("reader_end_finishedUnnumbered") : $_("reader_end_finished", { number });
  }

  function requestClose(): Promise<RestorePreparationResult> {
    return closeReader().then((result) => {
      if (!result.ok && !restoreQuiescing) readerQuiescing = false;
      return result;
    });
  }

  function closeReader(): Promise<RestorePreparationResult> {
    if (closeOperation) return closeOperation;
    restoreCloseExpired = false;
    closeOperation = (async (): Promise<RestorePreparationResult> => {
      try {
        if (isDetachedReaderWindow()) {
          const flushed = await settleReaderOperation(flushNovelProgress(), 1500);
          if (flushed.status === "rejected") reportProgressSaveError(flushed.error);
          else if (flushed.status === "timeout") reportProgressSaveError(new Error("Novel progress relay timed out."));
        } else await flushNovelProgress();
        if (restoreQuiescing) {
          await Promise.all([...chapterLoads, ...scopeLoads]);
          // A load can migrate legacy storage after an earlier progress write.
          // Re-publish through the same save chain only when that race existed.
          if (restoreNeedsFinalSave && progressVersion > 0) progressVersion += 1;
          restoreNeedsFinalSave = false;
          await flushNovelProgress();
        }
        if (restoreCloseExpired) return { ok: false, code: "RESTORE_REFUSED_READER_NOT_FLUSHED", reason: "timeout" };
        tts.stop();
        if (activeReader) closeNovelReader();
        return { ok: true };
      } catch (saveError) {
        reportProgressSaveError(saveError);
        return { ok: false, code: "RESTORE_REFUSED_READER_NOT_FLUSHED", reason: "save_failed" };
      }
    })();
    void closeOperation.finally(() => { closeOperation = null; });
    return closeOperation;
  }

  /** A detached window closes through here so its progress reaches the main window first. */
  export function requestNovelReaderClose(): Promise<RestorePreparationResult> {
    return requestClose();
  }

  /** More's "Open WebView" and "Open in browser": the chapter's page on its site. */
  function openChapterPageFromMore(url: string, where: "webview" | "browser") {
    const title = [currentNovel?.title, activeReader?.chapterTitle].filter(Boolean).join(" - ") || translate("reader_webViewTitle");
    void openChapterPage(url, where, title);
  }

  async function detachReader() {
    if (detaching || readerQuiescing || !activeReader) return;
    detaching = true;
    try {
      try { await flushNovelProgress(); }
      catch (saveError) { reportProgressSaveError(saveError); return; }
      const reader = activeReader;
      if (!reader || readerQuiescing) return;
      const detail = activeDetail?.novel.id === reader.novelId ? $state.snapshot(activeDetail) : null;
      const title = [currentNovel?.title, reader.chapterTitle].filter(Boolean).join(" - ") || "Epigraph";
      try {
        const { openDetachedReader } = await import("../../lib/reader/detachedReaderHost");
        await openDetachedReader({ kind: "novel", reader: { ...reader }, detail }, title);
      } catch (detachError) {
        console.error("Could not open the reader in a new window:", detachError);
        addToast({ kind: "error", title: translate("reader_detachFailed") });
        return;
      }
      await requestClose();
    } finally {
      detaching = false;
    }
  }

  export function prepareNovelReaderForRestore(): Promise<RestorePreparationResult> {
    if (restorePreparation) return restorePreparation;
    restoreQuiescing = true;
    readerQuiescing = true;
    scopeLoadGeneration += 1;
    restoreNeedsFinalSave ||= chapterLoads.size > 0 || scopeLoads.size > 0;
    let timer: ReturnType<typeof setTimeout>;
    const operation = closeReader();
    const timeout = new Promise<RestorePreparationResult>((resolve) => {
      timer = setTimeout(() => {
        restoreCloseExpired = true;
        resolve({ ok: false, code: "RESTORE_REFUSED_READER_NOT_FLUSHED", reason: "timeout" });
      }, 10_000);
    });
    restorePreparation = Promise.race([operation, timeout]).finally(() => {
      clearTimeout(timer);
      restorePreparation = null;
    });
    return restorePreparation;
  }

  function reportProgressSaveError(saveError: unknown) {
    console.error(saveError);
    addToast({
      kind: "error",
      title: translate("feedback_readingProgressNotSaved"),
      body: translate("feedback_readingProgressRetryBody"),
    });
  }

  function openChapterByIndex(index: number) {
    if (!currentNovel) return;
    void openChapter(currentNovel.chapters[index] ?? null);
  }

  $effect(() => {
    store.runtimeResolvedLocalProfileId;
    store.runtimeServerUrl;
    if (readerQuiescing) return;
    const generation = ++scopeLoadGeneration;
    const requestScope = { ...scopeInput };
    untrack(() => {
      const operation = loadNovelLibraryState(requestScope).then((state) => {
        if (
          generation !== scopeLoadGeneration
          || requestScope.profileId !== store.runtimeResolvedLocalProfileId
          || requestScope.serverUrl !== store.runtimeServerUrl
        ) return;
        libraryState = state;
      });
      scopeLoads.add(operation);
      void operation.finally(() => scopeLoads.delete(operation)).catch(console.error);
    });
  });

  $effect(() => {
    activeReader?.chapterId;
    if (!activeReader) return;
    untrack(() => {
      void loadChapter();
    });
  });

  $effect(() => {
    visibleChapterHtml;
    translationProgress !== null;
    loading;
    error;
    readerBodyEl;
    untrack(() => {
      void refreshTtsProvider();
      void restoreNovelScrollPosition();
    });
  });

  onMount(() => {
    showUi();
    const unregisterCommands = registerReaderCommandHandler("novel", onKey);
    viewerEl?.focus({ preventScroll: true });
    const unregisterCloseGuard = registerReaderCloseGuard(flushNovelProgress, reportProgressSaveError);
    const flushProgress = () => { void flushNovelProgress().catch(console.error); };
    window.addEventListener("pagehide", flushProgress);
    window.addEventListener("beforeunload", flushProgress);
    if (!activeReader) {
      addToast({
        kind: "error",
        title: translate("ui_novelReaderCouldNotStart"),
        body: translate("ui_noActiveChapterWasSelected"),
      });
    }
    return () => {
      if (hideTimer) clearTimeout(hideTimer);
      unregisterCommands();
      unregisterCloseGuard();
      window.removeEventListener("pagehide", flushProgress);
      window.removeEventListener("beforeunload", flushProgress);
    };
  });

  onDestroy(() => {
    if (hideTimer) clearTimeout(hideTimer);
    void flushNovelProgress().catch(console.error);
    chapterLoadGeneration += 1;
    scopeLoadGeneration += 1;
    tts.destroy();
  });
</script>

{#if activeReader}
  <ReaderHud
    bind:toolsOpen={toolsOpen}
    bind:inspectorTab
    inspectorActionPlaying={inspectorTab === "voice" && ttsStateVersion >= 0 && tts.state.isPlaying}
    inspectorActionLabel={inspectorTab === "text" ? $_("ui_reset") : inspectorTab === "voice" && ttsStateVersion >= 0 && tts.state.isPlaying ? $_("reader_panel_playing") : ""}
    oninspectoraction={inspectorTab === "text" ? () => updateSettings(nightLook) : undefined}
    onallsettings={isDetachedReaderWindow() ? undefined : () => openPanelSettings()}
    inspectorTabs={[{ id: "text", label: $_("ui_text") }, { id: "reading", label: $_("ui_reading") }, { id: "voice", label: $_("ui_voice") }]}
    readerKind="novel"
    scrollContainer={viewerEl}
    {autoScrolling}
    actionHandlers={{ "auto-scroll": () => { autoScrolling = !autoScrolling; } }}
    speechPlaying={ttsStateVersion >= 0 && tts.state.isPlaying}
    speechActive={ttsStateVersion >= 0 && (tts.state.isPlaying || tts.state.isPaused)}
    zoom={{ value: proseFontSize, min: 12, max: 32, step: 1, label: `${proseFontSize}${$_("ui_px_07a65dd6")}`, set: setFontSize }}
    title={currentNovel?.title ?? $_("ui_novel")}
    chapterTitle={chapterHeadingLine(headingParts)}
    progressLabel={progressLabel}
    {progressNote}
    scrubTip={(value) => `${Math.round(((value - 1) / 99) * 100)}%`}
    sliderValue={sliderValue}
    sliderMax={sliderMax}
    sliderPct={sliderPct}
    isBookmarked={currentChapterBookmarked}
    prevChapterDisabled={loading || !previousChapter}
    nextChapterDisabled={loading || !nextChapter}
    prevChapterLabel={previousChapter ? edgeHeading(previousChapter) : undefined}
    nextChapterLabel={nextChapter ? edgeHeading(nextChapter) : undefined}
    uiVisible={uiVisible}
    chapterItems={chapterSheetItems}
    onchapterselect={selectNovelChapter}
    onMouseMove={showUi}
    onHudMouseEnter={keepHudVisible}
    onHudMouseLeave={releaseHudVisibility}
    onclose={requestClose}
    ondetach={isDetachedReaderWindow() ? undefined : detachReader}
    onopenpage={isDetachedReaderWindow() ? undefined : openChapterPageFromMore}
    comments={commentsTarget}
    onprevchapter={() => openRelativeChapter("prev")}
    onnextchapter={() => openRelativeChapter("next")}
    onjump={(val) => seekChapterFraction((val - 1) / 99)}
    onbookmark={toggleCurrentChapterBookmark}
  >
    {#snippet settingsLead()}
      <AutoScrollControls bind:active={autoScrolling} speed={store.settings.novelAutoScrollSpeed ?? 2}
        setSpeed={novelAutoScrollSpeed => updateSettings({ novelAutoScrollSpeed })} />
    {/snippet}
    {#snippet settingsPopover()}
      {#if inspectorTab === "voice"}
        <TtsControls controller={tts} nextTip={$_("reader_panel_nextChapterHint")} showNext={Boolean(nextChapter)} />
      {:else if inspectorTab === "reading"}
        <div class="rp-panel">
          <div class="rp-rows">
            <div class="rp-row" title={$_("reader_panel_translateHint")}>
              <span class="rp-k">{$_("reader_panel_translate")}</span>
              <Switch label={$_("reader_panel_translate")} checked={translateEnabled} disabled={!translationApi} onchange={novelTranslate => updateSettings({ novelTranslate })} />
            </div>
            {#if !translationApi}
              <p class="rp-note">{$_("reader_panel_translateUnavailable")}</p>
            {:else if translateEnabled}
              {#each ["into", "from"] as direction (direction)}
                {@const label = direction === "from" ? $_("reader_panel_from") : $_("reader_panel_into")}
                {@const code = direction === "from" ? sourceLanguage : targetLanguage}
                <div class="rp-row">
                  <span class="rp-k">{label}</span>
                  <label class="rp-pick">
                    <span class="v">{translationLanguages.find(([value]) => value === code)?.[1] ?? code}</span><CaretDown size={12} />
                    <select value={code} aria-label={label}
                      onchange={e => updateSettings(direction === "from" ? { novelTranslateFrom: e.currentTarget.value } : { novelTranslateInto: e.currentTarget.value })}>
                      {#each translationLanguages as [value, name] (value)}<option {value}>{name}</option>{/each}
                    </select>
                  </label>
                </div>
              {/each}
              {#if translationProgress}<p class="rp-note" role="status">{translationProgress}</p>{/if}
              {#if translationError}<p class="rp-note is-error" role="alert">{translationError}</p>{/if}
            {/if}
          </div>
          <div class="rp-rows">
            <div class="rp-row" title={$_("reader_panel_autoNextHint")}>
              <span class="rp-k">{$_("ui_autoNextChapter")}</span>
              <Switch label={$_("ui_autoNextChapter")} checked={store.settings.novelAutoNextChapter ?? true} onchange={novelAutoNextChapter => updateSettings({ novelAutoNextChapter })} />
            </div>
            {#if store.settings.novelAutoNextChapter}
              <div class="rp-row" title={$_("reader_panel_loadNextAtHint")}>
                <span class="rp-k">{$_("reader_panel_loadNextAt")}</span>
                <div class="rp-seg">
                  {#each preloadLevels as level (level)}
                    {@const selected = (store.settings.novelLoadNextAt ?? 95) === level}
                    <button type="button" class:on={selected} aria-pressed={selected} onclick={() => updateSettings({ novelLoadNextAt: level })}>{level}%</button>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        </div>
      {:else}
        <ProsePanel kind="novel" tab="text" change={updateSettings} openSettings={isDetachedReaderWindow() ? undefined : openPanelSettings} />
      {/if}
    {/snippet}
    {#snippet bottomAction()}
      <TtsControls controller={tts} inline />
    {/snippet}

    <div
      class="viewer novel-viewer"
      class:full-width-panel={store.settings.proseReaderFullWidth}
      data-reader-filter={novelReaderSettings.colorFilter}
      style={`--prose-page-bg:${prosePalette.bg};--prose-bg:${prosePalette.surface};--prose-text:${prosePalette.text};`}
      role="presentation"
      tabindex="-1"
      bind:this={viewerEl}
      onscroll={handleNovelScroll}
      onwheel={handleNovelWheel}
    >
      {#if loading}
        <div class="center-overlay">
          <CircleNotch size={20} weight="light" class="anim-spin" style="color:var(--text-faint)" />
        </div>
      {:else if error}
        <div class="center-overlay error-stack">
          <NocturneState
            layout="center"
            tone="danger"
            icon="warning"
            eyebrow={$_("ui_reader")}
            title={$_("ui_couldNotLoadThisChapter")}
            body={readerErrorBody}
            detail={readerErrorIsSourceChallenge ? error : ""}
            actions={readerErrorIsSourceChallenge ? [
              {
                label: store.settings.flareSolverrEnabled ? $_("ui_openSettings") : $_("ui_startFlaresolverr"),
                kind: "primary",
                onClick: store.settings.flareSolverrEnabled ? () => setSettingsOpen(true) : startFlareSolverrForChapter,
              },
              {
                label: $_("ui_retryChapter"),
                kind: "secondary",
                onClick: loadChapter,
              },
            ] : [{
              label: $_("ui_retryChapter"),
              kind: "primary",
              onClick: loadChapter,
            }]}
          />
        </div>
      {:else if !chapterHtml.trim()}
        <div class="center-overlay error-stack">
          <NocturneState
            layout="center"
            tone="warning"
            icon="info"
            eyebrow={$_("ui_reader")}
            title={$_("ui_noReadableContent")}
            body={$_("ui_emptyChapterReturned")}
          />
        </div>
      {:else}
        {#if customNovelCss}<svelte:element this={"style"}>{customNovelCss}</svelte:element>{/if}
        <div class="chapter-edge chapter-edge--start" bind:this={topEdgeEl}>
          <span class="chapter-edge-n">{chapterEdgeLabel("start")}</span>
          <span class="chapter-edge-t">{previousChapter ? edgeHeading(previousChapter) : $_("reader_start_noPrev")}</span>
          {#if previousChapter}
            <button class="ep-btn ep-btn--ghost chapter-edge-go" type="button" onclick={() => void openChapter(previousChapter, true)}>
              <ArrowLeft size={14} weight="bold" aria-hidden="true" />{$_("reader_start_previous")}
            </button>
          {/if}
        </div>
        <article data-novel-reader-text
          class="reader-body prose chapter"
          class:uses-source-fonts={novelReaderSettings.sourceFonts}
          class:tts-reading={ttsStateVersion >= 0 && tts.state.isPlaying && tts.state.mark === "dim"}
          data-mark={ttsStateVersion >= 0 ? tts.state.mark : undefined}
          bind:this={readerBodyEl}
          style={`--prose-font-size:${proseFontSize}px;--prose-line-height:${proseLineHeight};--prose-paragraph-spacing:${proseParagraphSpacing}em;--prose-indent:${store.settings.novelFirstLineIndent ?? 0}em;--prose-margin:${store.settings.proseReaderMargin === undefined ? "clamp(24px, 6vw, 70px)" : store.settings.proseReaderMargin + "px"};--prose-content-width:${proseContentWidth}px;--prose-font-family:${proseFontFamily};--prose-align:${proseTextAlign};`}
        >
          <header class="chapter-head">
            {#if headingParts.eyebrow}<span class="chapter-head-n">{headingParts.eyebrow}</span>{/if}
            {#if headingParts.title}<h1 class="chapter-head-t">{headingParts.title}</h1>{/if}
          </header>
          {@html visibleChapterHtml}
        </article>
        <div class="chapter-edge chapter-edge--end" bind:this={bottomEdgeEl}>
          <span class="chapter-edge-n">{chapterEdgeLabel("end")}</span>
          <span class="chapter-edge-t">{nextChapter ? edgeHeading(nextChapter) : $_("reader_end_noNext")}</span>
          {#if nextChapter}
            <button class="ep-btn ep-btn--ghost chapter-edge-go" type="button" onclick={() => openRelativeChapter("next")}>
              {$_("reader_end_continue")}<ArrowRight size={14} weight="bold" aria-hidden="true" />
            </button>
          {/if}
        </div>
      {/if}
    </div>
    {#if novelReaderSettings.customTint}
      <div
        class="novel-tint"
        aria-hidden="true"
        style:background={novelReaderSettings.customTintColor}
        style:--tint-opacity={novelReaderSettings.customTintOpacity}
        style:mix-blend-mode={novelReaderSettings.customTintBlend}
      ></div>
    {/if}
  </ReaderHud>
{/if}

<style>

  .novel-viewer:focus {
    outline: none;
  }

  .novel-viewer {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    position: relative;
    /* One flat sheet of the theme's paper, as in reader-text.html: no card on a backdrop. */
    background: var(--component-reader-core-prose-panel-bg);
    color: var(--component-reader-core-prose-viewer-fg);
  }

  /* The paper changes with the ink: inverting only the text would leave black on dark. */
  .novel-viewer[data-reader-filter="gray"] { filter: grayscale(1); }
  .novel-viewer[data-reader-filter="invert"] { filter: invert(1); }
  .novel-viewer[data-reader-filter="sepia"] { filter: sepia(0.65); }

  /* Over the page and under the controls; it stays put while the chapter scrolls. */
  .novel-tint {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: var(--tint-opacity);
  }

  /* The chapter's two ends, in the page's own ink: where it starts or ends, the chapter on that side, and a quiet button. */
  .chapter-edge {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 40px 20px 44px;
    text-align: center;
    line-height: 18px;
  }

  /* Clear of the reader bars, so the label and button stay readable and clickable while the HUD shows. */
  .chapter-edge--start { padding-top: 96px; }
  .chapter-edge--end { padding-bottom: 112px; }

  .chapter-edge-n {
    font-size: 12px;
    opacity: var(--component-reader-core-chapter-edge-label-opacity);
    font-variant-numeric: tabular-nums;
  }

  .chapter-edge-t {
    font-size: 18px;
    line-height: 24px;
    font-weight: 500;
    letter-spacing: -0.01em;
  }

  .chapter-edge-go {
    margin-top: 14px;
    color: inherit;
    opacity: var(--component-reader-core-chapter-edge-action-opacity);
  }

  .chapter-edge-go:hover {
    color: inherit;
    opacity: var(--component-reader-core-fade-visible-opacity);
    background: var(--component-reader-core-chapter-edge-action-hover-bg);
  }

  /* The text column: 620px of text at the default width, its heading 92px down, clear of the top bar. */
  .reader-body {
    padding: 92px var(--prose-margin) 48px;
    margin: 0 auto;
    width: min(var(--prose-content-width, 760px), 100%);
    min-height: 100%;
    color: var(--prose-text, var(--text-primary));
    font-family: var(--prose-font-family, Georgia, serif);
    line-height: var(--prose-line-height, 1.75);
    font-size: var(--prose-font-size, 18px);
    text-align: var(--prose-align, left);
  }

  .reader-body:not(.uses-source-fonts) :global(*) {
    font-family: var(--prose-font-family, Georgia, serif) !important;
  }

  .novel-viewer.full-width-panel .reader-body {
    width: 100%;
    max-width: 100%;
  }

  .chapter-head {
    margin: 0 0 30px;
    text-align: left;
  }

  .reader-body .chapter-head-n {
    display: block;
    font-family: var(--ep-font-ui);
    font-size: 12px;
    line-height: 16px;
    opacity: var(--component-reader-core-chapter-edge-label-opacity);
    font-variant-numeric: tabular-nums;
  }

  .reader-body .chapter-head-t {
    margin: 0;
    font-family: var(--ep-font-display);
    font-size: 30px;
    line-height: 36px;
    font-weight: 500;
    letter-spacing: -0.015em;
    color: inherit;
  }

  .reader-body .chapter-head-n + .chapter-head-t { margin-top: 8px; }

  .reader-body :global(p),
  .reader-body :global(div) {
    color: var(--prose-text, var(--text-primary));
    margin: 0 0 var(--prose-paragraph-spacing, 1.1em);
  }

  .reader-body :global(p + p) {
    text-indent: var(--prose-indent, 0);
  }

  .reader-body :global(img) {
    max-width: 100%;
    height: auto;
  }

  .reader-body[data-mark="highlight"] :global(.tts-active-segment) { background: var(--ep-accent-soft); }
  .reader-body[data-mark="underline"] :global(.tts-active-segment) { text-decoration: underline; }

  .reader-body :global(.tts-active-segment) {
    opacity: var(--component-reader-core-fade-visible-opacity);
    background: transparent;
    transition: var(--component-reader-core-prose-tts-transition);
  }

  .reader-body.tts-reading :global(p:not(.tts-active-segment)),
  .reader-body.tts-reading :global(li:not(.tts-active-segment)),
  .reader-body.tts-reading :global(blockquote:not(.tts-active-segment)),
  .reader-body.tts-reading :global(h1:not(.tts-active-segment)),
  .reader-body.tts-reading :global(h2:not(.tts-active-segment)),
  .reader-body.tts-reading :global(h3:not(.tts-active-segment)),
  .reader-body.tts-reading :global(h4:not(.tts-active-segment)),
  .reader-body.tts-reading :global(h5:not(.tts-active-segment)),
  .reader-body.tts-reading :global(h6:not(.tts-active-segment)) {
    opacity: var(--component-reader-core-disabled-step-opacity);
    transition: opacity var(--component-reader-core-fade-transition);
  }

  .center-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .error-stack {
    padding: var(--sp-5);
  }
</style>
