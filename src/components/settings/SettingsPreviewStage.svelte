<script lang="ts">
  import {
    Check,
    DeviceMobile,
    Eye,
    Globe,
    HardDrive,
    LockSimple,
    Palette,
    ShareNetwork,
    ShieldCheck,
  } from "phosphor-svelte";
  import { applyPrivacyFilter } from "../../lib/discord/privacyFilter";
  import { BUILTIN_THEMES } from "../../lib/theme/contract";
  import { builtinThemeLabel } from "../../lib/theme/themeLabels";
  import { _ } from "../../lib/i18n/runtime";
  import { syncdDeviceStatus } from "../../lib/syncdDeviceStatus";
  import type { SyncdPairedDeviceView } from "../../lib/syncdDesktop";
  import { resolvePerformanceSettings } from "../../lib/runtimeSettings";
  import { store } from "../../store/state.svelte";
  import { categoryWorkCount } from "../../lib/library/categories";
  import { countBooksByCategory, sortBooksCategories } from "../../lib/library/domainCategories";
  import Cover from "../ui/Cover.svelte";
  import { setupCovers } from "../firstRun/setupCovers";
  import EpigraphMark from "../ui/EpigraphMark.svelte";
  import ReaderPreview from "./ReaderPreview.svelte";
  import type { TtsPreferences } from "../../lib/reader/ttsPreferences";

  let {
    tab,
    boundKeys = [],
    previewKeys = [],
    selectedThemeId = store.settings.theme,
    readerSubtab = "comics",
    tts,
    trackerPreviewRows = [],
    refreshSummary,
    flareInstanceLabel,
    syncDevice,
    syncJoined,
    logLines = [],
  }: {
    tab: string;
    boundKeys?: readonly string[];
    previewKeys?: readonly string[];
    selectedThemeId?: string;
    trackerPreviewRows?: { id: number; name: string; icon: string | null; linked: boolean; chapter?: number; status?: string; score?: string }[];
    refreshSummary?: { comicCount: number; bookCount: number | null; skipped: string[] };
    readerSubtab?: "comics" | "novels" | "books";
    tts: TtsPreferences;
    flareInstanceLabel: string;
    /** The paired device the Sync preview shows; none draws a generic phone. */
    syncDevice?: SyncdPairedDeviceView;
    /** The computer this one joined, drawn when no device paired with this computer. */
    syncJoined?: { name: string; live: boolean };
    /** The last lines of the app log; without any the preview has nothing to show. */
    logLines?: readonly { time: string; level: string; message: string }[];
  } = $props();

  const currentTheme = $derived(BUILTIN_THEMES.find((theme) => theme.id === selectedThemeId));
  const customTheme = $derived((store.settings.customThemes ?? []).find((theme) => theme.id === selectedThemeId));
  const selectedThemeExists = $derived(Boolean(currentTheme || customTheme || selectedThemeId === "system"));
  const themeName = $derived(
    currentTheme
      ? builtinThemeLabel(currentTheme, $_)
      : customTheme?.name ?? (selectedThemeId === "system" ? $_("ui_system") : "Nocturne"),
  );

  const sampleWorks = [
    setupCovers.chainsaw, setupCovers.sololeveling, setupCovers.hunterxhunter, setupCovers.jujutsu,
    setupCovers.omniscient, setupCovers.naruto, setupCovers.frieren, setupCovers.towerofgod,
  ] as const;
  const [featured, notification] = sampleWorks;
  const launchIntoLibrary = $derived(Boolean(store.settings.launchIntoLibrary));
  const discordPreview = $derived(applyPrivacyFilter({
    kind: "reader",
    details: featured.title,
    state: $_("detail_chapterNumber", { value: 12 }),
    largeImage: featured.src,
  }, store.settings));
  const showNsfw = $derived(Boolean(store.settings.showNsfw));
  const blockTagsEnabled = $derived(Boolean(store.settings.filterBlockedTags ?? true));
  const pinEnabled = $derived(Boolean(store.settings.appLockEnabled));
  const flareEnabled = $derived(Boolean(store.settings.flareSolverrEnabled));
  const proxyEnabled = $derived(Boolean(store.settings.socksProxyEnabled));
  const serverAuthUser = $derived((store.settings.serverAuthEnabled && store.settings.serverAuthUser?.trim()) || "");
  const serverHost = $derived((store.runtimeServerUrl || store.settings.serverUrl || "127.0.0.1:4567").replace(/^https?:\/\//i, "").replace(/\/+$/, ""));
  const serverSignIn = $derived(Boolean(store.settings.serverAuthEnabled));
  const proxyAddress = $derived([store.settings.socksProxyHost?.trim(), store.settings.socksProxyPort?.trim()].filter(Boolean).join(":"));
  const roomy = $derived(tab === "keybinds" || tab === "content" || tab === "performance" || tab === "security");

  const syncDeviceIsPhone = $derived(syncDevice ? /android|ios|phone|tablet/i.test(syncDevice.platform) : !syncJoined);
  const syncFlowing = $derived(syncDevice ? syncdDeviceStatus(syncDevice).tone === "ok" : Boolean(syncJoined?.live));
  const syncPeerName = $derived(syncDevice?.deviceName ?? syncJoined?.name);

  const PERF_SAMPLES = {
    eco: { label: "settings_inline_eco", jitter: 5 },
    balanced: { label: "settings_inline_balanced", jitter: 9 },
    fast: { label: "settings_inline_fast", jitter: 3 },
  } as const;
  const perfSample = $derived(PERF_SAMPLES[store.settings.performanceMode ?? "balanced"] ?? PERF_SAMPLES.balanced);
  const pagesAhead = $derived(resolvePerformanceSettings(store.settings).preloadPages);
  const perfPoints = $derived(Array.from({ length: 41 }, (_unused, step) =>
    `${step * 10},${30 - Math.round(Math.sin(step * 0.9) * perfSample.jitter * 0.5 + ((step * 37) % 11) * (perfSample.jitter / 11))}`,
  ).join(" "));

  function alignPreview(stage: HTMLElement, _view: string) {
    if (typeof ResizeObserver === "undefined") return;

    const observed = new Set<HTMLElement>();
    let shifted: HTMLElement[] = [];
    let frame = 0;
    const observer = new ResizeObserver(schedule);

    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(align);
    }

    function labelCenter(node: HTMLElement) {
      // Use layout positions so the pane's entrance animation cannot skew the alignment.
      let center = node.offsetTop + node.offsetHeight / 2;
      for (let parent = node.offsetParent as HTMLElement | null; parent; parent = parent.offsetParent as HTMLElement | null) {
        center += parent.offsetTop + parent.clientTop;
      }
      return center;
    }

    function resetOffsets() {
      for (const element of shifted) element.style.marginBlockStart = "";
      shifted = [];
    }

    // A transition on the margin would leave the previous offset in the next measurement.
    const still = new Set<HTMLElement>();
    function holdStill(element: HTMLElement) {
      element.style.transitionProperty = "none";
      still.add(element);
    }

    function align() {
      resetOffsets();
      const pane = stage.parentElement?.querySelector<HTMLElement>(".settings-pane:not([hidden])");
      const groups = [...(pane?.querySelectorAll<HTMLElement>(".settings-card, .groups > .grp") ?? [])];
      const previews = [...stage.querySelectorAll<HTMLElement>("[data-preview-for]")];
      const elements = new Set([stage, ...groups, ...previews]);
      if (pane) elements.add(pane);
      for (const node of observed) {
        if (elements.has(node)) continue;
        observer.unobserve(node);
        observed.delete(node);
      }
      for (const node of elements) {
        if (observed.has(node)) continue;
        observer.observe(node);
        observed.add(node);
      }

      if (!stage.getClientRects().length) return;
      // Like the mockups' alignStage(): a group moves down only while the groups sit in one column;
      // side by side, only the previews move, so a group never opens a gap beside its neighbour.
      const visibleGroups = groups.filter((node) => node.getClientRects().length);
      const oneColumn = visibleGroups.every((node) => node.offsetLeft === visibleGroups[0]?.offsetLeft);
      for (const preview of previews) {
        const group = groups.find((node) => node.dataset.previewAnchor === preview.dataset.previewFor && node.getClientRects().length);
        const title = group?.querySelector<HTMLElement>(".settings-card__title, h3");
        const label = preview.querySelector<HTMLElement>(".ep-spv__eyebrow");
        if (!group || !title || !label) continue;
        const delta = labelCenter(title) - labelCenter(label);
        if (delta === 0) continue;
        if (delta < 0 && (!oneColumn || group === visibleGroups[0])) continue;
        // Preserve the gap when the previous preview is taller than its group.
        const element = delta > 0 ? preview : group;
        holdStill(element);
        element.style.marginBlockStart = `${Math.abs(delta)}px`;
        shifted.push(element);
      }
    }

    schedule();
    return {
      update: schedule,
      destroy() {
        cancelAnimationFrame(frame);
        observer.disconnect();
        resetOffsets();
        for (const element of still) element.style.transitionProperty = "";
      },
    };
  }

  const KEYBOARD_ROWS = [
    ["Esc", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", "Backspace"],
    ["Tab", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]", "\\"],
    ["Caps", "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "Enter"],
    ["Shift", "Z", "X", "C", "V", "B", "N", "M", ",", ".", "/", "Shift"],
    ["Ctrl", "Alt", "Space", "Alt", "Ctrl", "←", "↑", "→"],
  ];
  const KEY_WIDTHS: Record<string, number> = {
    Tab: 1.5, "\\": 1.5, Caps: 1.8, Enter: 2.2, Shift: 2.4, Ctrl: 1.5, Alt: 1.5, Space: 0.6, Backspace: 0.2,
  };
  const keyWidth = (key: string, index: number) => (key === "Shift" && index > 0 ? 2.6 : KEY_WIDTHS[key] ?? 1);

  // The user's own categories, as the Library sidebar names them: comics first, books when there are no
  // comics categories (or Suwayomi has not answered yet); the sample shows only until there are any.
  const SHELF_TONES = ["accent", "ok", "warn"];
  const sidebarShelves = $derived.by(() => {
    // The sidebar leaves out categories hidden from Saved (Sidebar.svelte), so the preview does too.
    const hidden = store.settings.hiddenCategoryIds ?? [];
    const own = store.categories.filter((category) => category.id !== 0 && !hidden.includes(category.id)).sort((a, b) => a.order - b.order);
    const hiddenBooks = store.settings.hiddenBooksCategoryIds ?? [];
    const ownBooks = sortBooksCategories(store.settings.booksCategories).filter((category) => !hiddenBooks.includes(category.id));
    const counts = !own.length && ownBooks.length ? countBooksByCategory(store.settings.booksCategoryAssignments) : null;
    const shelves = own.length
      ? own.slice(0, 8).map((category) => ({ id: String(category.id), name: category.name, count: categoryWorkCount(category) }))
      : ownBooks.length
      ? ownBooks.slice(0, 8).map((category) => ({ id: `b${category.id}`, name: category.name, count: counts?.get(category.id) ?? 0 }))
      : [];
    return shelves.map((shelf, index) => ({ ...shelf, tone: SHELF_TONES[index % SHELF_TONES.length] }));
  });

  const updateHours = $derived(Math.max(1, Number(store.settings.libraryUpdateIntervalHours ?? 12)));
  let updateClock = $state(Date.now());
  const nextRefreshMinutes = $derived(Math.max(0, Math.ceil((
    Number(store.settings.lastLibraryUpdateAt ?? 0) + updateHours * 60 * 60 * 1000 - updateClock
  ) / 60_000)));
  $effect(() => {
    if (tab !== "library" || !store.settings.autoLibraryUpdatesEnabled) return;
    updateClock = Date.now();
    const timer = setInterval(() => (updateClock = Date.now()), 60_000);
    return () => clearInterval(timer);
  });
</script>

<aside class="ep-spv" class:ep-spv--roomy={roomy} data-testid="settings-preview-stage" aria-label={$_("settings_stage_label")} use:alignPreview={`${tab}:${readerSubtab}`}>
  {#if tab === "general"}
    <section class="ep-spv__block" data-preview-for="startup">
      <div class="ep-spv__eyebrow">{$_("settings_stage_opens")}</div>
      <div class="ep-spv__subhead">{launchIntoLibrary ? $_("shell_navigation_library") : $_("shell_navigation_home")}</div>
      {#if launchIntoLibrary}
        <div class="ep-spv__wall" aria-hidden="true">
          {#each sampleWorks as work (work.src)}
            <Cover src={work.src} size="sm" className="ep-spv__tile" />
          {/each}
        </div>
      {:else}
        <div class="ep-spv__home" aria-hidden="true">
          <Cover src={featured.src} size="sm" className="ep-spv__home-cover" read={0.4} />
          <div class="ep-spv__home-copy">
            <span class="ep-spv__home-title ep-trunc">{featured.title}</span>
            <span class="ep-spv__home-go">{$_("home.continueChapter", { number: 12 })}</span>
            <span class="ep-spv__home-far">{$_("home_inLibraryProgress", { read: 12, total: 30 })}</span>
          </div>
        </div>
      {/if}
    </section>

    <section class="ep-spv__block" data-preview-for="notifications">
      <div class="ep-spv__eyebrow">{$_("ui_notifications")}</div>
      <div class="ep-spv__ntf">
        <span class="ep-spv__ntf-ic"><EpigraphMark size={16} /></span>
        <div class="ep-spv__ntf-copy">
          <div class="ep-spv__ntf-app">Epigraph <span>{$_("settings_stage_now")}</span></div>
          <div class="ep-spv__ntf-t ep-trunc">{notification.title}</div>
          <div class="ep-spv__ntf-m">{$_("settings_stage_chapterOut", { value: 95 })}</div>
        </div>
        <Cover src={notification.src} size="sm" className="ep-spv__ntf-cov" />
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="discord">
      <div class="ep-spv__eyebrow">{$_("settings_stage_discord")}</div>
      <div class="ep-spv__dc">
        {#if discordPreview.largeImage === featured.src}
          <Cover src={featured.src} size="sm" className="ep-spv__dc-cov" />
        {/if}
        <div class="ep-spv__dc-copy">
          <div class="ep-spv__dc-app">Epigraph</div>
          <div class="ep-spv__dc-t ep-trunc" class:is-work={discordPreview.details === featured.title}>
            {discordPreview.details}
          </div>
          {#if discordPreview.state}<div class="ep-spv__dc-m">{discordPreview.state}</div>{/if}
        </div>
      </div>
    </section>
  {:else if tab === "appearance"}
    <div class="ep-spv__block" aria-live="polite">
      <div class="ep-spv__caption">
        <Palette size={16} weight="regular" aria-hidden="true" />
        <span>{themeName}</span>
        {#if selectedThemeExists}<Check size={15} weight="bold" aria-label={$_("settings_inline_selected")} />{/if}
      </div>
    </div>
  {:else if tab === "keybinds"}
    <section class="ep-spv__block" data-preview-for="shortcuts">
      <div class="ep-spv__eyebrow">{$_("settings_stage_keyboard")}</div>
      <div class="ep-spv__kbd" aria-hidden="true">
        {#each KEYBOARD_ROWS as row, rowIdx (rowIdx)}
          <div class="ep-spv__kbd-row">
            {#each row as key, keyIdx (`${rowIdx}-${keyIdx}`)}
              <span class="ep-spv__kbd-key" style:flex={keyWidth(key, keyIdx)}
                class:is-bound={boundKeys.includes(key)} class:is-hot={previewKeys.includes(key)}>
                {key === "Backspace" ? "⌫" : key === "Space" ? (boundKeys.includes(key) || previewKeys.includes(key) ? "␣" : "") : key}
              </span>
            {/each}
          </div>
        {/each}
      </div>
    </section>
  {:else if tab === "reader"}
    <ReaderPreview reader={readerSubtab} {tts} />
  {:else if tab === "library"}
    <section class="ep-spv__block" data-preview-for="library-display">
      <div class="ep-spv__eyebrow">{$_("shell_navigation_library")}</div>
      <div class="ep-spv__wall" aria-hidden="true">
        {#each sampleWorks as work (work.src)}
          <Cover src={work.src} size="sm" className="ep-spv__tile" />
        {/each}
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="library-updates">
      <div class="ep-spv__eyebrow">{$_("settings_stage_nextCheck")}</div>
      <div class="ep-spv__ring-row">
        <svg class="ep-spv__ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle class="ep-spv__ring-track" cx="18" cy="18" r="14" />
          <circle class="ep-spv__ring-fill" cx="18" cy="18" r="14" />
        </svg>
        <div class="ep-spv__ring-copy">
          <strong>{!store.settings.autoLibraryUpdatesEnabled ? $_("settings_stage_checksOff") :
            nextRefreshMinutes === 0 ? $_("settings_stage_due") : nextRefreshMinutes < 60 ? $_("settings_stage_inMinutes", { count: nextRefreshMinutes }) :
            $_("settings_stage_inHours", { hours: Math.floor(nextRefreshMinutes / 60), minutes: nextRefreshMinutes % 60 })}</strong>
          {#if store.settings.autoLibraryUpdatesEnabled}<span>{updateHours === 1 ? $_("settings_stage_everyHour") : $_("settings_stage_everyHours", { count: updateHours })}</span>{/if}
        </div>
      </div>
    </section>
    {#if refreshSummary}
      <section class="ep-spv__block" data-preview-for="library-refresh-scope" aria-live="polite">
        <div class="ep-spv__eyebrow">{$_("settings_stage_eachRefresh")}</div>
        <div class="ep-spv__refresh-totals">
          <div><strong>{refreshSummary.comicCount}</strong><span>{$_("settings_stage_comics")}</span></div>
          <div><strong>{refreshSummary.bookCount ?? "\u2014"}</strong><span>{$_("settings_stage_books")}</span></div>
        </div>
        {#if refreshSummary.skipped.length}<p class="ep-spv__tr-status">{$_("settings_stage_skipped", { list: refreshSummary.skipped.join(", ") })}</p>{/if}
      </section>
    {/if}
  {:else if tab === "categories"}
    <section class="ep-spv__block" data-preview-for="categories">
      <div class="ep-spv__eyebrow">{$_("settings_stage_sidebar")}</div>
      <div class="ep-spv__shelves">
        {#each sidebarShelves as shelf (shelf.id)}
          <div class="ep-spv__shelf-row">
            <span class={`ep-spv__dot ep-spv__dot--${shelf.tone}`} aria-hidden="true"></span>
            <span class="ep-spv__shelf-name ep-trunc">{shelf.name}</span>
            <span class="ep-spv__shelf-count">{shelf.count}</span>
          </div>
        {:else}
          <p class="ep-spv__tr-status">{$_("settings_stage_noCategories")}</p>
        {/each}
      </div>
    </section>
  {:else if tab === "content"}
    <section class="ep-spv__block" data-preview-for="content-filters">
      <div class="ep-spv__eyebrow">{$_("settings_stage_browse")}</div>
      <div class="ep-spv__wall ep-spv__wall--content" aria-hidden="true">
        {#each sampleWorks as work, idx (work.src)}
          {@const maskedTag = idx === 2 && blockTagsEnabled ? $_("settings_stage_tagBodyHorror") : idx === 5 && blockTagsEnabled ? $_("settings_stage_tagGore") : idx === 6 && !showNsfw ? "18+" : ""}
          <div class="ep-spv__content-tile" class:is-masked={Boolean(maskedTag)}>
            <Cover src={work.src} size="sm" className="ep-spv__tile" />
            {#if maskedTag}
              <span class="ep-spv__content-mask">
                <Eye size={14} aria-hidden="true" />
                <span>{maskedTag}</span>
              </span>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  {:else if tab === "tracking"}
    <section class="ep-spv__block" data-preview-for="trackers">
      <div class="ep-spv__eyebrow">{$_("settings_stage_example", { title: featured.title })}</div>
      <div class="ep-spv__trackers">
        {#each trackerPreviewRows as row (row.id)}
          <div class="ep-spv__tr-row" class:is-off={!row.linked}>
            <span class="ep-spv__tr-badge">
              {#if row.icon}<img src={row.icon} alt="" />{:else}{row.name.slice(0, 2)}{/if}
            </span>
            <span class="ep-spv__tr-name ep-trunc">{row.name}</span>
            <span class="ep-spv__tr-status ep-trunc">{!row.linked ? $_("tracking_notLinked") :
              row.chapter !== undefined ? `${$_("detail_chapterNumber", { value: row.chapter })}${row.status ? ` \u00b7 ${row.status}` : ""}` : $_("settings_inline_connected")}</span>
            <span class="ep-spv__tr-score">{row.linked ? row.score ?? "" : ""}</span>
          </div>
        {:else}
          <span class="ep-spv__tr-status">{$_("settings_stage_trackersLoading")}</span>
        {/each}
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="tracking-sync">
      <div class="ep-spv__eyebrow">{$_("settings_stage_finish")}</div>
      <div class="ep-spv__dc">
        <Cover src={featured.src} size="sm" className="ep-spv__ntf-cov" />
        <div class="ep-spv__dc-copy">
          <div class="ep-spv__fin-t ep-trunc">{featured.title}</div>
          <div class="ep-spv__fin-m">{#if store.settings.trackAutoUpdate === false}{$_("settings_stage_checksOff")}{:else}{@const linked = trackerPreviewRows.filter((row) => row.linked && row.chapter !== undefined)}{!linked.length ? $_("settings_stage_noTrackers") : linked.length === 1 ? $_("settings_stage_oneTracker", { chapter: linked[0].chapter! }) : $_("settings_stage_trackers", { chapter: linked[0].chapter!, count: linked.length })}{/if}</div>
        </div>
      </div>
    </section>
  {:else if tab === "sync"}
    <section class="ep-spv__block" data-preview-for="devices">
      <div class="ep-spv__eyebrow">{$_("syncd_dev_connection")}</div>
      <div class="ep-spv__sync">
        <div class="ep-spv__sync-node">
          <HardDrive size={24} aria-hidden="true" />
          <span>{$_("syncd_pane_thisDesktop")}</span>
        </div>
        <div class="ep-spv__sync-wire" aria-hidden="true">
          {#if syncFlowing}<i></i><i></i><i></i><i class="is-back"></i><i class="is-back"></i>{/if}
        </div>
        <div class="ep-spv__sync-node">
          {#if syncDeviceIsPhone}<DeviceMobile size={24} aria-hidden="true" />{:else}<HardDrive size={24} aria-hidden="true" />{/if}
          <span class="ep-trunc">{syncPeerName ?? $_("syncd_pane_phone")}</span>
        </div>
        <div class="ep-spv__sync-meta">
          <span class="ep-spv__dot ep-spv__dot--ok" aria-hidden="true"></span>
          <span>{syncPeerName ? $_("syncd_pane_localNetwork") : $_("syncd_pane_readyToPair")}</span>
        </div>
      </div>
    </section>
  {:else if tab === "performance"}
    <section class="ep-spv__block" data-preview-for="performance-mode">
      <div class="ep-spv__eyebrow">{$_("settings_stage_whileReading")}</div>
      <div class="ep-spv__perf">
        <div class="ep-spv__perf-head">
          <strong>{pagesAhead}</strong> {$_("settings_stage_pagesAhead")}
          <span>{perfSample.label === "settings_inline_eco" ? $_("settings_inline_eco") : perfSample.label === "settings_inline_fast" ? $_("settings_inline_fast") : $_("settings_inline_balanced")}</span>
        </div>
        <div class="ep-spv__spark" aria-hidden="true">
          <svg viewBox="0 0 400 44" preserveAspectRatio="none">
            <polyline points={perfPoints} />
            <polyline points={perfPoints} transform="translate(400 0)" />
          </svg>
        </div>
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="session-cache">
      <div class="ep-spv__eyebrow">{$_("settings_stage_memory")}</div>
      <div class="ep-spv__mem">
        <span style:flex="182"><b>{$_("settings_inline_sessionCache")}</b>182 MB</span>
        <span style:flex="240"><b>{$_("settings_stage_decoded")}</b>240 MB</span>
        <span style:flex="110"><b>{$_("settings_nav_app")}</b>110 MB</span>
      </div>
    </section>
  {:else if tab === "security"}
    <section class="ep-spv__block" data-preview-for="app-lock">
      <div class="ep-spv__eyebrow">{$_("settings_stage_launch")}</div>
      <div class="ep-spv__sec-launch" class:is-open={!pinEnabled}>
        <EpigraphMark size={30} />
        <div>
          <b>{pinEnabled ? $_("settings_stage_enterPin") : $_("settings_stage_straight")}</b>
          {#if pinEnabled}
            <span class="ep-spv__pin-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          {:else}
            <span>{$_("settings_stage_noPin")}</span>
          {/if}
        </div>
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="local-server">
      <div class="ep-spv__eyebrow">{$_("settings_stage_server")}</div>
      <div class="ep-spv__srv">
        <div class="ep-spv__sec-host">
          {#if serverSignIn}<LockSimple size={16} aria-hidden="true" />{:else}<Globe size={16} aria-hidden="true" />{/if}
          <b>{serverHost}</b>
        </div>
        <span class="ep-spv__srv-line">
          <i class="ep-spv__dot {serverSignIn ? 'ep-spv__dot--ok' : 'ep-spv__dot--warn'}" aria-hidden="true"></i>
          {serverSignIn ? (serverAuthUser ? $_("settings_stage_signInAs", { user: serverAuthUser }) : $_("settings_stage_signIn")) : $_("settings_stage_anyApp")}
        </span>
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="flare-solverr">
      <div class="ep-spv__eyebrow">{$_("settings_stage_reaching")}</div>
      <div class="ep-spv__route">
        <div class="ep-spv__hop"><HardDrive size={17} aria-hidden="true" /><div><b>{$_("syncd_pane_thisDesktop")}</b></div></div>
        {#if proxyEnabled}
          <i class="ep-spv__hop-wire" aria-hidden="true"></i>
          <div class="ep-spv__hop is-on"><ShareNetwork size={17} aria-hidden="true" /><div><b>{$_("settings_stage_socks")}</b>{#if proxyAddress}<span>{proxyAddress}</span>{/if}</div></div>
        {/if}
        {#if flareEnabled}
          <i class="ep-spv__hop-wire" aria-hidden="true"></i>
          <div class="ep-spv__hop is-on"><ShieldCheck size={17} aria-hidden="true" /><div><b>FlareSolverr</b><span>{$_("settings_stage_solves", { instance: flareInstanceLabel })}</span></div></div>
        {/if}
        <i class="ep-spv__hop-wire" aria-hidden="true"></i>
        <div class="ep-spv__hop"><Globe size={17} aria-hidden="true" /><div><b>MangaDex</b><span>{$_("settings_stage_protected")}</span></div></div>
      </div>
    </section>
  {:else if tab === "devtools" && logLines.length > 0}
    <section class="ep-spv__block" data-preview-for="devtools">
      <div class="ep-spv__eyebrow">{$_("settings_stage_log")}</div>
      <div class="ep-spv__log">
        {#each logLines as line, index (index)}
          <div title={line.message}><span class="ep-spv__log-ts">{line.time}</span> <span class="ep-spv__log-lvl" data-level={line.level}>{line.level}</span> {line.message}</div>
        {/each}
      </div>
    </section>
  {/if}
</aside>

<style>
  .ep-spv {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 34px;
    min-width: 0;
    color: var(--ep-ink-1);
  }

  .ep-spv__block {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .ep-spv--roomy { gap: 36px; }
  .ep-spv--roomy .ep-spv__block { gap: 12px; }

  .ep-spv__eyebrow {
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    color: var(--ep-ink-3);
  }

  .ep-spv__subhead {
    font-size: 13px;
    font-weight: 600;
    line-height: 18px;
    color: var(--ep-ink-1);
  }

  .ep-spv__home {
    display: flex;
    align-items: flex-start;
    gap: 14px;
  }

  .ep-spv__home :global(.ep-spv__home-cover) {
    flex: none;
    width: 74px;
    aspect-ratio: 2 / 3;
    border-radius: 5px;
  }

  .ep-spv__home-copy {
    display: grid;
    gap: 3px;
    min-width: 0;
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-2);
  }

  .ep-spv__home-title {
    color: var(--ep-ink-1);
    font: 500 17px/20px var(--ep-font-display);
  }

  .ep-spv__home-far {
    color: var(--ep-ink-3);
  }

  .ep-spv__home-go {
    margin-top: 6px;
    color: var(--ep-accent);
    font: 600 13px/18px var(--ep-font-ui);
  }

  .ep-spv__wall {
    position: relative;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    mask-image: linear-gradient(to bottom, var(--ep-ink-1) 62%, transparent 100%);
    -webkit-mask-image: linear-gradient(to bottom, var(--ep-ink-1) 62%, transparent 100%);
  }

  .ep-spv__wall--content {
    mask-image: none;
    -webkit-mask-image: none;
  }

  .ep-spv__wall :global(.ep-spv__tile) {
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: 5px;
  }

  .ep-spv__content-tile {
    position: relative;
    border-radius: 4px;
    overflow: hidden;
  }
  .ep-spv__content-tile :global(.ep-spv__tile) { border-radius: 4px; }

  .ep-spv__content-tile.is-masked :global(img) {
    filter: blur(7px) brightness(0.55);
    transform: scale(1.15);
  }

  .ep-spv__content-mask {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 4px;
    color: var(--ep-ink-2);
    font-size: 10px;
    font-weight: 400;
    line-height: 12px;
    text-align: center;
  }

  .ep-spv__ntf {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ep-spv__ntf-ic {
    flex: none;
    display: grid;
    place-items: center;
  }

  .ep-spv__ntf-copy {
    flex: 1;
    min-width: 0;
  }

  .ep-spv__ntf-app {
    font-size: 11px;
    color: var(--ep-ink-2);
  }

  .ep-spv__ntf-app span {
    color: var(--ep-ink-3);
    margin-left: 4px;
  }

  .ep-spv__ntf-t {
    font-family: var(--ep-font-display);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    color: var(--ep-ink-1);
  }

  .ep-spv__ntf-m {
    font-size: 12px;
    line-height: 16px;
    color: var(--ep-ink-3);
  }

  .ep-spv__ntf :global(.ep-spv__ntf-cov),
  .ep-spv__dc :global(.ep-spv__ntf-cov) {
    width: 30px;
    height: 44px;
    flex: none;
    border-radius: 4px;
  }

  .ep-spv__dc {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .ep-spv__dc :global(.ep-spv__dc-cov) {
    width: 60px;
    height: 60px;
    flex: none;
    border-radius: 8px;
  }

  .ep-spv__dc-copy {
    flex: 1;
    min-width: 0;
  }

  .ep-spv__dc-app {
    font-size: 13px;
    font-weight: 600;
    line-height: 18px;
    color: var(--ep-ink-1);
  }

  .ep-spv__dc-t {
    font-size: 12.5px;
    line-height: 18px;
    color: var(--ep-ink-2);
  }

  .ep-spv__fin-t { font-family: var(--ep-font-display); font-size: 12.5px; color: var(--ep-ink-2); }
  .ep-spv__fin-m { font-size: 12.5px; font-weight: 600; color: var(--ep-ink-1); }
  .ep-spv__dc-t.is-work {
    font-family: var(--ep-font-display);
    font-size: 13px;
    color: var(--ep-ink-1);
  }

  .ep-spv__dc-m {
    font-size: 11.5px;
    line-height: 16px;
    color: var(--ep-ink-3);
  }

  .ep-spv__caption {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--ep-ink-2);
    font-size: 13px;
  }

  .ep-spv__caption :global(svg:last-child) {
    margin-left: auto;
    color: var(--ep-accent);
  }

  .ep-spv__kbd {
    display: grid;
    gap: 4px;
    padding: 12px;
    font: 500 10px/1 var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__kbd-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }

  .ep-spv__kbd-key {
    display: grid;
    place-items: center;
    min-width: 0;
    height: 24px;
    color: color-mix(in oklch, var(--ep-ink-1) 28%, transparent);
  }

  .ep-spv__kbd-key.is-bound {
    color: var(--ep-accent);
    font-weight: 600;
  }
  .ep-spv__kbd-key.is-hot { color: var(--ep-ink-1); text-shadow: 0 0 12px var(--ep-accent); }
  @media (prefers-reduced-motion: no-preference) {
    .ep-spv__kbd-key { transition: color 200ms, transform 200ms; }
    .ep-spv__kbd-key.is-hot { transform: translateY(-2px) scale(1.25); }
  }












  .ep-spv__ring-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .ep-spv__ring {
    width: 34px;
    height: 34px;
    flex: none;
    transform: rotate(-90deg);
  }

  .ep-spv__ring-track {
    fill: none;
    stroke: var(--ep-track);
    stroke-width: 2.5;
  }

  .ep-spv__ring-fill {
    fill: none;
    stroke: var(--ep-accent);
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-dasharray: 88;
    stroke-dashoffset: 34;
  }

  .ep-spv__ring-copy {
    display: grid;
    gap: 2px;
  }

  .ep-spv__ring-copy strong {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ep-ink-1);
  }

  .ep-spv__ring-copy span {
    font-size: 11.5px;
    color: var(--ep-ink-3);
  }

  .ep-spv__shelves {
    display: grid;
    gap: 10px;
  }

  .ep-spv__shelf-row {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12.5px;
    color: var(--ep-ink-1);
  }

  .ep-spv__shelf-name {
    flex: 1;
    min-width: 0;
  }

  .ep-spv__shelf-count {
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex: none;
    background: var(--ep-accent);
  }

  .ep-spv__dot--ok { background: var(--ep-ok); }
  .ep-spv__dot--warn { background: var(--ep-warn); }
  .ep-spv__dot--danger { background: var(--ep-danger); }

  .ep-spv__trackers {
    display: grid;
    gap: 12px;
  }

  .ep-spv__refresh-totals { display: flex; gap: 36px; margin-bottom: 8px; }
  .ep-spv__refresh-totals strong { display: block; color: var(--ep-ink-1); font-size: 26px; line-height: 28px; font-weight: 500; font-variant-numeric: tabular-nums; }
  .ep-spv__refresh-totals span { color: var(--ep-ink-3); font-size: 13px; }
  .ep-spv__tr-badge img { width: 100%; height: 100%; object-fit: contain; border-radius: inherit; }
  .ep-spv__tr-row {
    display: grid;
    grid-template-columns: 22px minmax(0, .95fr) minmax(0, 1.15fr) minmax(16px, auto);
    align-items: center;
    min-height: 32px;
    gap: 10px;
    font-size: 13px;
  }

  .ep-spv__tr-row.is-off {
    opacity: 0.45;
  }

  .ep-spv__tr-badge {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--ep-hover);
    color: var(--ep-ink-1);
    font-size: 8.5px;
    font-weight: 700;
  }

  .ep-spv__tr-name {
    font-weight: 500;
    color: var(--ep-ink-1);
  }

  .ep-spv__tr-status {
    color: var(--ep-ink-3);
  }

  .ep-spv__tr-score {
    color: var(--ep-ink-1);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__sent {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--ep-ok);
    font-size: 12px;
    font-weight: 500;
    flex: none;
  }

  .ep-spv__sync { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 28px 22px 16px; }
  .ep-spv__sync-node { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 76px; color: var(--ep-ink-2); font-size: 12px; font-weight: 500; line-height: 18px; white-space: nowrap; }
  .ep-spv__sync-node .ep-trunc { max-width: 104px; }
  .ep-spv__sync-wire { position: relative; flex: 1; height: 1px; container-type: inline-size; }
  .ep-spv__sync-wire::before { position: absolute; inset: 0; background: linear-gradient(90deg, transparent, var(--ep-accent), transparent); content: ""; opacity: 0.35; }
  .ep-spv__sync-wire i { position: absolute; top: -2px; left: 0; width: 5px; height: 5px; border-radius: 50%; background: var(--ep-accent); opacity: 0; animation: ep-spv-sync-flow 2.4s linear infinite; }
  .ep-spv__sync-wire i:nth-child(2) { animation-delay: 0.8s; }
  .ep-spv__sync-wire i:nth-child(3) { animation-delay: 1.6s; }
  .ep-spv__sync-wire i.is-back { background: var(--ep-ok); animation-direction: reverse; animation-delay: 0.4s; }
  .ep-spv__sync-wire i.is-back + i.is-back { animation-delay: 1.6s; }
  .ep-spv__sync-meta { display: flex; flex-basis: 100%; align-items: center; justify-content: center; gap: 8px; margin-top: 18px; color: var(--ep-ink-3); font-size: 12px; line-height: 18px; }
  @keyframes ep-spv-sync-flow { 0% { opacity: 0; transform: translateX(0); } 15%, 85% { opacity: 1; } 100% { opacity: 0; transform: translateX(calc(100cqw - 5px)); } }
  :global(html[data-epigraph-reduced-motion="true"]) .ep-spv__sync-wire i { left: 69%; opacity: 1; animation: none; }
  :global(html[data-epigraph-reduced-motion="true"]) .ep-spv__sync-wire i:nth-child(2) { left: 34%; }
  :global(html[data-epigraph-reduced-motion="true"]) .ep-spv__sync-wire i:nth-child(4) { left: 47%; }
  :global(html[data-epigraph-reduced-motion="true"]) .ep-spv__sync-wire i:is(:nth-child(3), :nth-child(5)) { display: none; }

  .ep-spv__perf { padding: 16px 16px 0; }

  .ep-spv__perf-head {
    display: flex;
    align-items: baseline;
    gap: 6px;
    color: var(--ep-ink-3);
    font-size: 12px;
  }

  .ep-spv__perf-head strong {
    font-size: 26px;
    font-weight: 500;
    line-height: 30px;
    letter-spacing: -0.02em;
    color: var(--ep-ink-1);
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__perf-head span {
    margin-left: auto;
    color: var(--ep-accent);
  }

  .ep-spv__spark {
    height: 64px;
    margin: 8px -16px 0;
    overflow: hidden;
    mask-image: linear-gradient(90deg, transparent, var(--ep-ink-1) 15%, var(--ep-ink-1) 85%, transparent);
    -webkit-mask-image: linear-gradient(90deg, transparent, var(--ep-ink-1) 15%, var(--ep-ink-1) 85%, transparent);
  }

  .ep-spv__spark svg {
    display: block;
    width: 200%;
    height: 100%;
    overflow: visible;
  }

  .ep-spv__spark polyline {
    fill: none;
    stroke: var(--ep-accent);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  .ep-spv__mem {
    display: flex;
    gap: 6px;
  }

  .ep-spv__mem span {
    min-width: 0;
    padding-top: 10px;
    box-shadow: inset 0 3px 0 var(--ep-accent);
    color: var(--ep-ink-3);
    font-size: 12px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__mem span:nth-child(2) { box-shadow: inset 0 3px 0 var(--ep-accent-swatch-250); }
  .ep-spv__mem span:nth-child(3) { box-shadow: inset 0 3px 0 var(--ep-ok); }

  .ep-spv__mem b {
    display: block;
    color: var(--ep-ink-2);
    font-weight: 500;
  }

  .ep-spv__sec-launch {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .ep-spv__sec-launch > div {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ep-spv__sec-launch.is-open > :global(:first-child) { opacity: 0.55; }

  .ep-spv__sec-launch b {
    color: var(--ep-ink-1);
    font-size: 13.5px;
    font-weight: 500;
  }

  .ep-spv__sec-launch span {
    color: var(--ep-ink-3);
    font-size: 12px;
  }

  .ep-spv__sec-launch .ep-spv__pin-dots {
    display: flex;
    gap: 10px;
  }

  .ep-spv__pin-dots i {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-full);
    background: var(--ep-accent);
    box-shadow: inset 0 0 0 1.5px var(--ep-accent);
  }

  .ep-spv__srv {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ep-spv__sec-host {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 2px;
    color: var(--ep-ink-1);
  }

  .ep-spv__sec-host > :global(svg) { flex: none; color: var(--ep-accent); }

  .ep-spv__sec-host b {
    font-size: 16px;
    font-weight: 500;
    line-height: 22px;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__srv-line {
    display: flex;
    align-items: center;
    gap: 9px;
    padding-left: 3px;
    color: var(--ep-ink-2);
    font-size: 12.5px;
  }


  .ep-spv__route {
    display: flex;
    flex-direction: column;
  }

  .ep-spv__hop {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .ep-spv__hop > :global(svg) { flex: none; color: var(--ep-ink-3); }
  .ep-spv__hop.is-on > :global(svg) { color: var(--ep-accent); }

  .ep-spv__hop b {
    display: block;
    color: var(--ep-ink-1);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .ep-spv__hop span {
    display: block;
    color: var(--ep-ink-3);
    font-size: 12px;
    line-height: 16px;
  }

  .ep-spv__hop-wire {
    width: 1px;
    height: 22px;
    margin: 5px 0 5px 8px;
    background: repeating-linear-gradient(180deg, var(--ep-ink-3) 0 3px, transparent 3px 6px);
  }

  @media (prefers-reduced-motion: no-preference) {
    .ep-spv__spark svg { animation: ep-spv-graph 8s linear infinite; }
    .ep-spv__hop-wire { animation: ep-spv-route 0.8s linear infinite; }
    .ep-spv__pin-dots i { animation: ep-spv-pin 4s infinite both; }
    .ep-spv__pin-dots i:nth-child(2) { animation-delay: 0.35s; }
    .ep-spv__pin-dots i:nth-child(3) { animation-delay: 0.7s; }
    .ep-spv__pin-dots i:nth-child(4) { animation-delay: 1.05s; }
  }
  @keyframes ep-spv-graph { to { transform: translateX(-50%); } }
  @keyframes ep-spv-route { to { background-position: 0 6px; } }
  @keyframes ep-spv-pin {
    0%, 10%, 80%, 100% { background: transparent; box-shadow: inset 0 0 0 1.5px var(--ep-ink-3); }
    14%, 70% { background: var(--ep-accent); box-shadow: inset 0 0 0 1.5px var(--ep-accent); }
  }

  .ep-spv__log {
    display: grid;
    gap: 4px;
    margin-top: 12px;
    padding: 0 16px;
    font-family: "Cascadia Mono", Consolas, monospace;
    font-size: 11px;
    line-height: 16px;
    color: var(--ep-ink-2);
  }

  .ep-spv__log-ts { color: var(--ep-ink-3); }
  .ep-spv__log-lvl { color: var(--ep-ink-3); }
  .ep-spv__log-lvl[data-level="INFO"] { color: var(--ep-ok); }
  .ep-spv__log-lvl[data-level="WARN"] { color: var(--ep-warn); }
  .ep-spv__log-lvl[data-level="ERROR"] { color: var(--ep-danger); }
</style>
