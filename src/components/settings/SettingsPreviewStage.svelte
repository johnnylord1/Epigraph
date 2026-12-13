<script lang="ts">
  import {
    ArrowLeft,
    ArrowRight,
    Check,
    Desktop,
    DeviceMobile,
    EyeSlash,
    Globe,
    LockSimple,
    Palette,
    ShieldCheck,
  } from "phosphor-svelte";
  import { applyPrivacyFilter } from "../../lib/discord/privacyFilter";
  import { BUILTIN_THEMES } from "../../lib/theme/contract";
  import { builtinThemeLabel } from "../../lib/theme/themeLabels";
  import { resolveMangaCoverUrl } from "../../lib/manga/coverResolver";
  import { _ } from "../../lib/i18n/runtime";
  import { store } from "../../store/state.svelte";
  import Cover from "../ui/Cover.svelte";
  import EpigraphMark from "../ui/EpigraphMark.svelte";
  import { setupCovers } from "../firstRun/setupCovers";

  let {
    tab,
    selectedThemeId = store.settings.theme,
    readerSubtab = "comics",
    trackerPreviewRows = [],
    refreshSummary,
  }: {
    tab: string;
    selectedThemeId?: string;
    trackerPreviewRows?: { id: number; name: string; icon: string; linked: boolean; chapter?: number; status?: string; score?: string }[];
    refreshSummary?: { comicCount: number; bookCount: number | null; skipped: string[] };
    readerSubtab?: "comics" | "novels" | "books";
  } = $props();

  const currentTheme = $derived(BUILTIN_THEMES.find((theme) => theme.id === selectedThemeId));
  const customTheme = $derived((store.settings.customThemes ?? []).find((theme) => theme.id === selectedThemeId));
  const selectedThemeExists = $derived(Boolean(currentTheme || customTheme || selectedThemeId === "system"));
  const readingDirection = $derived(store.settings.readingDirection === "rtl" ? "Right to left" : "Left to right");
  const isRtl = $derived(store.settings.readingDirection === "rtl");
  const themeName = $derived(
    currentTheme
      ? builtinThemeLabel(currentTheme, $_)
      : customTheme?.name ?? (selectedThemeId === "system" ? "System" : "Nocturne"),
  );

  const librarySamples = $derived(
    store.libraryMangaSnapshot.slice(0, 8).map((m) => ({
      id: m.id,
      title: m.title,
      cover: resolveMangaCoverUrl(m.thumbnailUrl, {
        context: "library",
        persistence: "persistent",
        cacheGeneration: store.libraryCoverCacheGeneration,
      }),
      chapterCount: m.chapterCount ?? m.chapters?.totalCount ?? 12,
    })),
  );
  // An empty library still previews real works: the covers First Run bundles.
  const BUNDLED_SAMPLES = Object.entries(setupCovers).slice(0, 8).map(([id, c], i) => ({ id, title: c.title, cover: c.src, chapterCount: 88 + i * 7 }));
  const sampleWorks = $derived(librarySamples.length ? librarySamples : BUNDLED_SAMPLES);

  const featuredSample = $derived(sampleWorks[0] ?? null);
  const notifSample = $derived(sampleWorks[1] ?? sampleWorks[0] ?? null);
  const launchIntoLibrary = $derived(Boolean(store.settings.launchIntoLibrary));
  const notifEnabled = $derived(store.settings.notifyLibraryUpdates);
  const discordPreview = $derived(applyPrivacyFilter({
    kind: "reader",
    details: featuredSample?.title ?? setupCovers.frieren.title,
    state: "Chapter 12",
    largeImage: featuredSample?.cover,
  }, store.settings));
  const showNsfw = $derived(Boolean(store.settings.showNsfw));
  const blockTagsEnabled = $derived(Boolean(store.settings.filterBlockedTags ?? true));
  const pinEnabled = $derived(Boolean(store.settings.appLockEnabled));
  const flareEnabled = $derived(Boolean(store.settings.flareSolverrEnabled));
  const proxyEnabled = $derived(Boolean(store.settings.socksProxyEnabled));
  const perfMode = $derived(store.settings.performanceMode ?? "balanced");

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

    function align() {
      resetOffsets();
      const pane = stage.parentElement?.querySelector<HTMLElement>(".settings-pane:not([hidden])");
      const groups = [...(pane?.querySelectorAll<HTMLElement>(".settings-card") ?? [])];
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
      for (const preview of previews) {
        const group = groups.find((node) => node.dataset.previewAnchor === preview.dataset.previewFor && node.getClientRects().length);
        const title = group?.querySelector<HTMLElement>(".settings-card__title");
        const label = preview.querySelector<HTMLElement>(".ep-spv__eyebrow");
        if (!group || !title || !label) continue;
        const delta = labelCenter(title) - labelCenter(label);
        if (delta === 0) continue;
        // Preserve the gap when the previous preview is taller than its group.
        const element = delta > 0 ? preview : group;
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
      },
    };
  }

  const KEYBOARD_ROWS: readonly (readonly { label: string; bound?: boolean }[])[] = [
    [
      { label: "Esc", bound: true }, { label: "1", bound: true }, { label: "2", bound: true },
      { label: "3", bound: true }, { label: "4", bound: true }, { label: "5", bound: true },
      { label: "6" }, { label: "7" }, { label: "8" }, { label: "9" }, { label: "0" }, { label: "-" }, { label: "=" },
    ],
    [
      { label: "Tab" }, { label: "Q", bound: true }, { label: "W" }, { label: "E" }, { label: "R", bound: true },
      { label: "T" }, { label: "Y" }, { label: "U" }, { label: "I" }, { label: "O" }, { label: "P" },
      { label: "[", bound: true }, { label: "]", bound: true }, { label: "\\" },
    ],
    [
      { label: "Caps" }, { label: "A" }, { label: "S" }, { label: "D", bound: true }, { label: "F", bound: true },
      { label: "G" }, { label: "H" }, { label: "J" }, { label: "K", bound: true }, { label: "L" },
      { label: ";" }, { label: "'" }, { label: "Enter" },
    ],
    [
      { label: "Shift" }, { label: "Z" }, { label: "X" }, { label: "C" }, { label: "V" },
      { label: "B", bound: true }, { label: "N" }, { label: "M" }, { label: ",", bound: true },
      { label: "." }, { label: "/" }, { label: "Shift" },
    ],
    [
      { label: "Ctrl", bound: true }, { label: "Alt" }, { label: "Alt" }, { label: "Ctrl", bound: true },
      { label: "←", bound: true }, { label: "↑" }, { label: "→", bound: true },
    ],
  ];

  const SHELF_DOT_TONES = ["accent", "ok", "warn", "accent", "danger"] as const;
  const sidebarShelves = $derived.by(() => {
    const named = store.categories.filter((c) => c.id !== 0);
    if (named.length > 0) {
      return named.slice(0, 6).map((c, idx) => ({
        id: String(c.id),
        name: c.name,
        count: c.mangas?.totalCount || c.mangas?.nodes?.length || 0,
        tone: SHELF_DOT_TONES[idx % SHELF_DOT_TONES.length],
      }));
    }
    return [
      { id: "1", name: "Reading", count: 11, tone: "accent" },
      { id: "2", name: "Completed", count: 6, tone: "ok" },
      { id: "3", name: "Plan to Read", count: 7, tone: "warn" },
    ];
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

<aside class="ep-spv" data-testid="settings-preview-stage" aria-label="Live settings preview" use:alignPreview={`${tab}:${readerSubtab}`}>
  {#if tab === "general"}
    <section class="ep-spv__block" data-preview-for="startup">
      <div class="ep-spv__eyebrow">When Epigraph opens</div>
      <div class="ep-spv__subhead">{launchIntoLibrary ? "Library" : "Home"}</div>
      <div class="ep-spv__wall" aria-hidden="true">
        {#each sampleWorks as item (item.id)}
          <Cover src={item.cover} alt="" size="sm" className="ep-spv__tile" />
        {/each}
      </div>
    </section>

    <section class="ep-spv__block" class:is-dim={!notifEnabled} data-preview-for="notifications">
      <div class="ep-spv__eyebrow">Notifications</div>
      <div class="ep-spv__ntf">
        <span class="ep-spv__ntf-ic"><EpigraphMark size={16} /></span>
        <div class="ep-spv__ntf-copy">
          <div class="ep-spv__ntf-app">Epigraph <span>now</span></div>
          <div class="ep-spv__ntf-t ep-trunc">{notifSample?.title ?? setupCovers.frieren.title}</div>
          <div class="ep-spv__ntf-m">Chapter {notifSample?.chapterCount ?? 88} is out</div>
        </div>
        {#if notifSample?.cover}
          <Cover src={notifSample.cover} alt="" size="sm" className="ep-spv__ntf-cov" />
        {/if}
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="discord">
      <div class="ep-spv__eyebrow">On Discord</div>
      <div class="ep-spv__dc">
        {#if discordPreview.largeImage && discordPreview.largeImage === featuredSample?.cover}
          <Cover src={discordPreview.largeImage} alt="" size="sm" className="ep-spv__dc-cov" />
        {/if}
        <div class="ep-spv__dc-copy">
          <div class="ep-spv__dc-app">Epigraph</div>
          <div class="ep-spv__dc-t ep-trunc" class:is-work={discordPreview.details === (featuredSample?.title ?? setupCovers.frieren.title)}>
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
        {#if selectedThemeExists}<Check size={15} weight="bold" aria-label="Selected" />{/if}
      </div>
    </div>
  {:else if tab === "keybinds"}
    <section class="ep-spv__block" data-preview-for="shortcuts">
      <div class="ep-spv__eyebrow">Keyboard</div>
      <div class="ep-spv__kbd" aria-hidden="true">
        {#each KEYBOARD_ROWS as row, rowIdx (rowIdx)}
          <div class="ep-spv__kbd-row">
            {#each row as key, keyIdx (`${rowIdx}-${keyIdx}`)}
              <span class="ep-spv__kbd-key" class:is-bound={key.bound}>{key.label}</span>
            {/each}
          </div>
        {/each}
      </div>
    </section>
  {:else if tab === "reader"}
    {#if readerSubtab === "comics"}
      <section class="ep-spv__block" aria-live="polite" data-preview-for="reader-pages">
        <div class="ep-spv__eyebrow">Page</div>
        <div class="ep-spv__comic-stage">
          <div class="ep-spv__comic-sheet" class:is-double={store.settings.pageStyle === "double"}>
            <div class="ep-spv__comic-page">
              {#if featuredSample?.cover}
                <img src={featuredSample.cover} alt="" class="ep-spv__comic-art" />
              {/if}
              <span class="ep-spv__comic-num">1</span>
            </div>
            {#if store.settings.pageStyle === "double"}
              <div class="ep-spv__comic-page">
                {#if notifSample?.cover}
                  <img src={notifSample.cover} alt="" class="ep-spv__comic-art" />
                {/if}
                <span class="ep-spv__comic-num">2</span>
              </div>
            {/if}
          </div>
          <div class="ep-spv__comic-dir">
            {#if isRtl}<ArrowLeft size={12} aria-hidden="true" />{/if}
            <span>{readingDirection}</span>
            {#if !isRtl}<ArrowRight size={12} aria-hidden="true" />{/if}
          </div>
        </div>
      </section>
    {:else if readerSubtab === "novels"}
      <section class="ep-spv__block" aria-live="polite" data-preview-for="reader-appearance">
        <div class="ep-spv__eyebrow">Page</div>
        <div class="ep-spv__prose-card">
          <span class="ep-spv__prose-ch">Chapter 12</span>
          <h3>The Salt Ledger</h3>
          <p>The lamplighters came at dusk, one street at a time, and the harbour learned their names before it learned the ships.</p>
          <p>Mara kept the ledger open on her knees. Every flame was a line, every line a promise she had not yet broken.</p>
          <p class="ep-spv__prose-fade">By the ninth bell the fog had found the steps, and the stone quay held onto the quiet.</p>
        </div>
      </section>
    {:else}
      <section class="ep-spv__block" aria-live="polite" data-preview-for="reader-epub">
        <div class="ep-spv__eyebrow">EPUB</div>
        <div class="ep-spv__prose-card ep-spv__prose-card--epub">
          <span class="ep-spv__prose-roman">IX</span>
          <h3>The Salt Ledger</h3>
          <p>The lamplighters came at dusk, one street at a time, and the harbour learned their names before it learned the ships.</p>
          <p class="ep-spv__prose-fade">Mara kept the ledger open on her knees. Every flame was a line, every line a promise.</p>
        </div>
      </section>
      <section class="ep-spv__block" aria-live="polite" data-preview-for="reader-pdf">
        <div class="ep-spv__eyebrow">PDF</div>
        <div class="ep-spv__pdf-card" aria-hidden="true">
          <div class="ep-spv__pdf-page">
            <span class="ep-spv__pdf-title"></span>
            <span class="ep-spv__pdf-line"></span>
            <span class="ep-spv__pdf-line"></span>
            <span class="ep-spv__pdf-line is-short"></span>
            <span class="ep-spv__pdf-gap"></span>
            <span class="ep-spv__pdf-line"></span>
            <span class="ep-spv__pdf-line"></span>
            <span class="ep-spv__pdf-line is-mid"></span>
          </div>
        </div>
      </section>
    {/if}
  {:else if tab === "library"}
    <section class="ep-spv__block" data-preview-for="library-display">
      <div class="ep-spv__eyebrow">Library</div>
      <div class="ep-spv__wall" aria-hidden="true">
        {#each sampleWorks as item (item.id)}
          <Cover src={item.cover} alt="" size="sm" className="ep-spv__tile" />
        {/each}
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="library-updates">
      <div class="ep-spv__eyebrow">Next update check</div>
      <div class="ep-spv__ring-row">
        <svg class="ep-spv__ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle class="ep-spv__ring-track" cx="18" cy="18" r="14" />
          <circle class="ep-spv__ring-fill" cx="18" cy="18" r="14" />
        </svg>
        <div class="ep-spv__ring-copy">
          <strong>{!store.settings.autoLibraryUpdatesEnabled ? "Automatic updates off" :
            nextRefreshMinutes === 0 ? "Due" : nextRefreshMinutes < 60 ? `In ${nextRefreshMinutes} min` :
            `In ${Math.floor(nextRefreshMinutes / 60)} h ${nextRefreshMinutes % 60} min`}</strong>
          {#if store.settings.autoLibraryUpdatesEnabled}<span>Every {updateHours} hours</span>{/if}
        </div>
      </div>
    </section>
    {#if refreshSummary}
      <section class="ep-spv__block" data-preview-for="library-refresh-scope" aria-live="polite">
        <div class="ep-spv__eyebrow">Each refresh checks</div>
        <div class="ep-spv__refresh-totals">
          <div><strong>{refreshSummary.comicCount}</strong><span>comics</span></div>
          <div><strong>{refreshSummary.bookCount ?? "\u2014"}</strong><span>books</span></div>
        </div>
        {#if refreshSummary.skipped.length}<p class="ep-spv__tr-status">Skipped: {refreshSummary.skipped.join(", ")}.</p>{/if}
      </section>
    {/if}
  {:else if tab === "categories"}
    <section class="ep-spv__block" data-preview-for="categories">
      <div class="ep-spv__eyebrow">In the sidebar</div>
      <div class="ep-spv__shelves">
        {#each sidebarShelves as shelf (shelf.id)}
          <div class="ep-spv__shelf-row">
            <span class={`ep-spv__dot ep-spv__dot--${shelf.tone}`} aria-hidden="true"></span>
            <span class="ep-spv__shelf-name ep-trunc">{shelf.name}</span>
            <span class="ep-spv__shelf-count">{shelf.count}</span>
          </div>
        {/each}
      </div>
    </section>
  {:else if tab === "content"}
    <section class="ep-spv__block" data-preview-for="content-filters">
      <div class="ep-spv__eyebrow">What Browse shows</div>
      <div class="ep-spv__wall ep-spv__wall--content" aria-hidden="true">
        {#each sampleWorks as item, idx (item.id)}
          {@const maskedTag = idx === 2 && blockTagsEnabled ? "body horror" : idx === 5 && blockTagsEnabled ? "gore" : idx === 6 && !showNsfw ? "18+" : ""}
          <div class="ep-spv__content-tile" class:is-masked={Boolean(maskedTag)}>
            <Cover src={item.cover} alt="" size="sm" className="ep-spv__tile" />
            {#if maskedTag}
              <span class="ep-spv__content-mask">
                <EyeSlash size={12} aria-hidden="true" />
                <span>{maskedTag}</span>
              </span>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  {:else if tab === "tracking"}
    <section class="ep-spv__block" data-preview-for="trackers">
      <div class="ep-spv__eyebrow">{featuredSample ? `${featuredSample.title} on your trackers` : "Tracker connections"}</div>
      <div class="ep-spv__trackers">
        {#each trackerPreviewRows as row (row.id)}
          <div class="ep-spv__tr-row" class:is-off={!row.linked}>
            <span class="ep-spv__tr-badge">
              {#if row.icon}<img src={row.icon} alt="" />{:else}{row.name.slice(0, 2)}{/if}
            </span>
            <span class="ep-spv__tr-name ep-trunc">{row.name}</span>
            <span class="ep-spv__tr-status ep-trunc">{!row.linked ? "Not linked" :
              row.chapter !== undefined ? `Chapter ${row.chapter}${row.status ? ` \u00b7 ${row.status}` : ""}` : "Connected"}</span>
            <span class="ep-spv__tr-score">{row.linked ? row.score ?? "" : ""}</span>
          </div>
        {:else}
          <span class="ep-spv__tr-status">Tracker availability has not loaded.</span>
        {/each}
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="tracking-sync">
      <div class="ep-spv__eyebrow">When you finish a chapter</div>
      <div class="ep-spv__dc">
        {#if featuredSample?.cover}
          <Cover src={featuredSample.cover} alt="" size="sm" className="ep-spv__ntf-cov" />
        {/if}
        <div class="ep-spv__dc-copy">
          <div class="ep-spv__fin-t ep-trunc">{featuredSample?.title ?? setupCovers.frieren.title}</div>
          <div class="ep-spv__fin-m">{#if store.settings.trackAutoUpdate === false}Automatic updates off{:else}{@const linked = trackerPreviewRows.filter((row) => row.linked && row.chapter !== undefined)}{linked.length ? `Chapter ${linked[0].chapter} → ${linked.length === 1 ? "1 tracker" : `${linked.length} trackers`}` : "No linked trackers"}{/if}</div>
        </div>
      </div>
    </section>
  {:else if tab === "sync"}
    <section class="ep-spv__block" data-preview-for="devices">
      <div class="ep-spv__eyebrow">Connection</div>
      <div class="ep-spv__sync">
        <div class="ep-spv__sync-node">
          <Desktop size={18} weight="regular" aria-hidden="true" />
          <span>This desktop</span>
        </div>
        <div class="ep-spv__sync-wire" aria-hidden="true">
          <span class="ep-spv__dot ep-spv__dot--accent"></span>
          <span class="ep-spv__sync-line"></span>
          <span class="ep-spv__dot ep-spv__dot--ok"></span>
        </div>
        <div class="ep-spv__sync-node">
          <DeviceMobile size={18} weight="regular" aria-hidden="true" />
          <span>Phone</span>
        </div>
      </div>
      <div class="ep-spv__sync-meta">
        <span class="ep-spv__dot ep-spv__dot--ok" aria-hidden="true"></span>
        <span>Local network · ready to pair</span>
      </div>
    </section>
  {:else if tab === "performance"}
    <section class="ep-spv__block" data-preview-for="performance-mode">
      <div class="ep-spv__eyebrow">Frame time</div>
      <div class="ep-spv__perf-head">
        <strong>60 <small>fps</small></strong>
        <span>{perfMode === "eco" ? "Eco" : perfMode === "fast" ? "Fast" : "Balanced"}</span>
      </div>
      <svg class="ep-spv__spark" viewBox="0 0 240 44" aria-hidden="true">
        <polyline
          fill="none"
          stroke="var(--ep-accent)"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          points="0,28 18,26 36,29 54,24 72,18 90,26 108,32 126,25 144,21 162,27 180,14 198,25 216,28 240,24"
        />
      </svg>
    </section>

    <section class="ep-spv__block" data-preview-for="session-cache">
      <div class="ep-spv__eyebrow">Memory</div>
      <div class="ep-spv__mem-bar" aria-hidden="true">
        <i class="ep-spv__mem-a"></i>
        <i class="ep-spv__mem-b"></i>
        <i class="ep-spv__mem-c"></i>
      </div>
      <div class="ep-spv__mem-legend">
        <div><span>Session cache</span><b>182 MB</b></div>
        <div><span>Decoded pages</span><b>240 MB</b></div>
        <div><span>App</span><b>110 MB</b></div>
      </div>
    </section>
  {:else if tab === "security"}
    <section class="ep-spv__block" data-preview-for="app-lock">
      <div class="ep-spv__eyebrow">At launch</div>
      <div class="ep-spv__sec-launch">
        <EpigraphMark size={18} />
        <div>
          <div class="ep-spv__subhead">{pinEnabled ? "Enter your PIN" : "Opens straight to your library"}</div>
          {#if pinEnabled}
            <div class="ep-spv__pin-dots" aria-hidden="true">
              <i class="is-on"></i><i class="is-on"></i><i></i><i></i>
            </div>
          {/if}
        </div>
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="local-server">
      <div class="ep-spv__eyebrow">Local server</div>
      <div class="ep-spv__sec-host">
        <Globe size={15} weight="regular" aria-hidden="true" />
        <span>127.0.0.1:4567</span>
      </div>
      <div class="ep-spv__sec-lines">
        <div><span class="ep-spv__dot ep-spv__dot--warn"></span><span>Answers any app on this computer</span></div>
        <div><span class="ep-spv__dot ep-spv__dot--ok"></span><span>Covers load through local proxy</span></div>
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="flare-solverr">
      <div class="ep-spv__eyebrow">Reaching a protected source</div>
      <div class="ep-spv__hops">
        <div class="ep-spv__hop"><Desktop size={14} aria-hidden="true" /><div><strong>This desktop</strong></div></div>
        {#if proxyEnabled}
          <div class="ep-spv__hop-wire" aria-hidden="true"></div>
          <div class="ep-spv__hop"><LockSimple size={14} aria-hidden="true" /><div><strong>SOCKS proxy</strong><span>Tunnels requests</span></div></div>
        {/if}
        {#if flareEnabled}
          <div class="ep-spv__hop-wire" aria-hidden="true"></div>
          <div class="ep-spv__hop"><ShieldCheck size={14} aria-hidden="true" /><div><strong>FlareSolverr</strong><span>Local · solves browser checks</span></div></div>
        {/if}
        <div class="ep-spv__hop-wire" aria-hidden="true"></div>
        <div class="ep-spv__hop"><Globe size={14} aria-hidden="true" /><div><strong>MangaDex</strong><span>Protected source</span></div></div>
      </div>
    </section>
  {:else if tab === "devtools"}
    <section class="ep-spv__block" data-preview-for="devtools">
      <div class="ep-spv__eyebrow">Log</div>
      <div class="ep-spv__log">
        <div><span class="ep-spv__log-ts">09:12:04</span> <span class="ep-spv__log-lvl">INFO</span> sync ready · local profile</div>
        <div><span class="ep-spv__log-ts">09:12:05</span> <span class="ep-spv__log-lvl">INFO</span> library snapshot warm ({store.libraryMangaSnapshot.length} works)</div>
        <div><span class="ep-spv__log-ts">09:12:06</span> <span class="ep-spv__log-lvl">INFO</span> theme active: {themeName}</div>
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
    transition: opacity 180ms var(--ep-ease-out);
  }

  .ep-spv__block.is-dim {
    opacity: 0.42;
  }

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
    border-radius: 5px;
    overflow: hidden;
  }

  .ep-spv__content-tile.is-masked :global(img) {
    filter: blur(7px) brightness(0.65);
    transform: scale(1.08);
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
    color: var(--ep-ink-1);
    font-size: 10px;
    font-weight: 500;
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
    width: 44px;
    height: 62px;
    flex: none;
    border-radius: 5px;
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
    gap: 10px;
    padding-top: 6px;
    font-family: var(--ep-font-ui);
    font-size: 11px;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__kbd-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }

  .ep-spv__kbd-key {
    color: var(--ep-ink-3);
    opacity: 0.45;
  }

  .ep-spv__kbd-key.is-bound {
    color: var(--ep-accent);
    font-weight: 600;
    opacity: 1;
  }

  .ep-spv__comic-stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 12px 0;
  }

  .ep-spv__comic-sheet {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }

  .ep-spv__comic-page {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .ep-spv__comic-art {
    width: 112px;
    height: 164px;
    object-fit: cover;
    border-radius: 3px;
    filter: grayscale(1) contrast(1.08);
    box-shadow: var(--ep-shadow-cover);
  }

  .ep-spv__comic-sheet.is-double .ep-spv__comic-art {
    width: 92px;
    height: 136px;
  }

  .ep-spv__comic-num {
    font-size: 11px;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__comic-dir {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--ep-ink-2);
    font-size: 12px;
  }

  .ep-spv__prose-card {
    position: relative;
    padding: 18px 18px 20px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-bg-base);
    box-shadow: inset 0 0 0 1px var(--ep-line);
    overflow: hidden;
  }
  .ep-spv__prose-ch { display: block; color: var(--ep-ink-3); font-size: 10px; }
  .ep-spv__prose-roman { display: block; text-align: center; color: var(--ep-ink-3); font-size: 9.5px; letter-spacing: 0.14em; }
  .ep-spv__prose-card h3 {
    margin: 4px 0 10px;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-display);
    font-size: 15px;
    font-weight: 500;
  }
  .ep-spv__prose-card--epub h3 { text-align: center; font-style: italic; }
  .ep-spv__prose-card p {
    margin: 0 0 8px;
    color: var(--ep-ink-2);
    font-family: var(--ep-font-display);
    font-size: 12px;
    line-height: 1.55;
  }
  .ep-spv__prose-card p:last-child { margin-bottom: 0; }
  .ep-spv__prose-fade { opacity: 0.35; }
  .ep-spv__pdf-card {
    padding: 16px 24px 0;
    border-radius: var(--ep-radius-md);
    background: var(--ep-bg-base);
    box-shadow: inset 0 0 0 1px var(--ep-line);
    display: grid;
    place-items: end center;
    overflow: hidden;
  }
  .ep-spv__pdf-page {
    width: 150px;
    padding: 18px 16px 20px;
    border-radius: var(--ep-radius-sm) var(--ep-radius-sm) 0 0;
    background: var(--ep-bg-lift);
    box-shadow: var(--ep-shadow-cover);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .ep-spv__pdf-title { width: 52%; height: 6px; margin-bottom: 6px; border-radius: var(--radius-full); background: var(--ep-ink-2); }
  .ep-spv__pdf-line { width: 100%; height: 3px; border-radius: var(--radius-full); background: var(--ep-ink-3); opacity: 0.5; }
  .ep-spv__pdf-line.is-short { width: 72%; }
  .ep-spv__pdf-line.is-mid { width: 84%; }
  .ep-spv__pdf-gap { height: 6px; }
  .ep-spv__reader-page {
    padding: 4px 0 4px 16px;
    border-left: 1px solid var(--ep-line);
    color: var(--ep-ink-2);
  }

  .ep-spv__reader-page > span {
    color: var(--ep-ink-3);
    font-size: 11px;
  }

  .ep-spv__reader-page h3 {
    margin: 6px 0 10px;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-display);
    font-size: 17px;
    font-weight: 500;
  }

  .ep-spv__reader-page p {
    margin: 0 0 8px;
    font-family: var(--ep-font-display);
    font-size: 13px;
    line-height: 1.55;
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

  .ep-spv__sync {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 14px;
    padding: 8px 0;
  }

  .ep-spv__sync-node {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    color: var(--ep-ink-2);
    font-size: 12px;
  }

  .ep-spv__sync-wire {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .ep-spv__sync-line {
    flex: 1;
    height: 1px;
    border-top: 1px dashed var(--ep-line);
  }

  .ep-spv__sync-meta {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 11.5px;
    color: var(--ep-ink-2);
  }

  .ep-spv__perf-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }

  .ep-spv__perf-head strong {
    font-size: 22px;
    font-weight: 600;
    color: var(--ep-ink-1);
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__perf-head small {
    font-size: 12px;
    font-weight: 400;
    color: var(--ep-ink-3);
  }

  .ep-spv__perf-head span {
    font-size: 12px;
    color: var(--ep-accent);
  }

  .ep-spv__spark {
    width: 100%;
    height: 44px;
    overflow: visible;
  }

  .ep-spv__mem-bar {
    display: flex;
    gap: 3px;
    height: 3px;
    border-radius: 2px;
    overflow: hidden;
  }

  .ep-spv__mem-a { flex: 34; background: var(--ep-accent); }
  .ep-spv__mem-b { flex: 45; background: var(--ep-ink-2); }
  .ep-spv__mem-c { flex: 21; background: var(--ep-ok); }

  .ep-spv__mem-legend {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    font-size: 11.5px;
  }

  .ep-spv__mem-legend span {
    display: block;
    color: var(--ep-ink-2);
  }

  .ep-spv__mem-legend b {
    font-weight: 500;
    color: var(--ep-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__sec-launch {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .ep-spv__pin-dots {
    display: flex;
    gap: 6px;
    margin-top: 6px;
  }

  .ep-spv__pin-dots i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    border: 1px solid var(--ep-ink-3);
  }

  .ep-spv__pin-dots i.is-on {
    background: var(--ep-accent);
    border-color: var(--ep-accent);
  }

  .ep-spv__sec-host {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ep-ink-1);
    font-variant-numeric: tabular-nums;
  }

  .ep-spv__sec-lines {
    display: grid;
    gap: 6px;
    font-size: 12px;
    color: var(--ep-ink-2);
  }

  .ep-spv__sec-lines > div {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .ep-spv__hops {
    display: grid;
    gap: 4px;
  }

  .ep-spv__hop {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    color: var(--ep-ink-2);
  }

  .ep-spv__hop strong {
    display: block;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ep-ink-1);
  }

  .ep-spv__hop span {
    display: block;
    font-size: 11px;
    color: var(--ep-ink-3);
  }

  .ep-spv__hop-wire {
    width: 1px;
    height: 14px;
    margin-left: 6px;
    border-left: 1px dashed var(--ep-line);
  }

  .ep-spv__log {
    display: grid;
    gap: 6px;
    font-family: "Cascadia Mono", Consolas, monospace;
    font-size: 11px;
    line-height: 16px;
    color: var(--ep-ink-2);
  }

  .ep-spv__log-ts { color: var(--ep-ink-3); }
  .ep-spv__log-lvl { color: var(--ep-ok); }
</style>
