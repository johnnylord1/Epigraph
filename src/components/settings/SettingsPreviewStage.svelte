<script lang="ts">
  import {
    ArrowLeft,
    ArrowRight,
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
  import { store } from "../../store/state.svelte";
  import Cover from "../ui/Cover.svelte";
  import { setupCovers } from "../firstRun/setupCovers";
  import EpigraphMark from "../ui/EpigraphMark.svelte";

  let {
    tab,
    boundKeys = [],
    previewKeys = [],
    selectedThemeId = store.settings.theme,
    readerSubtab = "comics",
    trackerPreviewRows = [],
    refreshSummary,
    flareInstanceLabel = "Local",
    syncDevice,
  }: {
    tab: string;
    boundKeys?: readonly string[];
    previewKeys?: readonly string[];
    selectedThemeId?: string;
    trackerPreviewRows?: { id: number; name: string; icon: string; linked: boolean; chapter?: number; status?: string; score?: string }[];
    refreshSummary?: { comicCount: number; bookCount: number | null; skipped: string[] };
    readerSubtab?: "comics" | "novels" | "books";
    flareInstanceLabel?: string;
    /** The paired device the Sync preview shows; none draws a generic phone. */
    syncDevice?: SyncdPairedDeviceView;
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

  const sampleWorks = [
    setupCovers.chainsaw, setupCovers.sololeveling, setupCovers.hunterxhunter, setupCovers.jujutsu,
    setupCovers.omniscient, setupCovers.naruto, setupCovers.frieren, setupCovers.towerofgod,
  ] as const;
  const [featured, notification] = sampleWorks;
  const launchIntoLibrary = $derived(Boolean(store.settings.launchIntoLibrary));
  const discordPreview = $derived(applyPrivacyFilter({
    kind: "reader",
    details: featured.title,
    state: "Chapter 12",
    largeImage: featured.src,
  }, store.settings));
  const showNsfw = $derived(Boolean(store.settings.showNsfw));
  const blockTagsEnabled = $derived(Boolean(store.settings.filterBlockedTags ?? true));
  const pinEnabled = $derived(Boolean(store.settings.appLockEnabled));
  const flareEnabled = $derived(Boolean(store.settings.flareSolverrEnabled));
  const proxyEnabled = $derived(Boolean(store.settings.socksProxyEnabled));
  const serverAuthUser = $derived((store.settings.serverAuthEnabled && store.settings.serverAuthUser?.trim()) || "");
  const serverSignIn = $derived(Boolean(store.settings.serverAuthEnabled));
  const imageProxyEnabled = $derived(store.settings.localImageProxy ?? true);
  const proxyAddress = $derived([store.settings.socksProxyHost?.trim(), store.settings.socksProxyPort?.trim()].filter(Boolean).join(":"));
  const roomy = $derived(tab === "keybinds" || tab === "content" || tab === "performance" || tab === "security");

  const syncDeviceIsPhone = $derived(!syncDevice || /android|ios|phone|tablet/i.test(syncDevice.platform));
  const syncFlowing = $derived(Boolean(syncDevice && syncdDeviceStatus(syncDevice).tone === "ok"));

  const PERF_SAMPLES = {
    eco: { label: "Eco", fps: 30, jitter: 5 },
    balanced: { label: "Balanced", fps: 60, jitter: 9 },
    fast: { label: "Fast", fps: 120, jitter: 3 },
  } as const;
  const perfSample = $derived(PERF_SAMPLES[store.settings.performanceMode ?? "balanced"] ?? PERF_SAMPLES.balanced);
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
      // Like the mockups' alignStage(): a group moves down only while the groups sit in one column;
      // side by side, only the previews move, so a group never opens a gap beside its neighbour.
      const visibleGroups = groups.filter((node) => node.getClientRects().length);
      const oneColumn = visibleGroups.every((node) => node.offsetLeft === visibleGroups[0]?.offsetLeft);
      for (const preview of previews) {
        const group = groups.find((node) => node.dataset.previewAnchor === preview.dataset.previewFor && node.getClientRects().length);
        const title = group?.querySelector<HTMLElement>(".settings-card__title");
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

  const sidebarShelves = [
    { id: "1", name: "Reading", count: 11, tone: "accent" },
    { id: "2", name: "Completed", count: 6, tone: "ok" },
    { id: "3", name: "Plan to Read", count: 7, tone: "warn" },
  ];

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

<aside class="ep-spv" class:ep-spv--roomy={roomy} data-testid="settings-preview-stage" aria-label="Live settings preview" use:alignPreview={`${tab}:${readerSubtab}`}>
  {#if tab === "general"}
    <section class="ep-spv__block" data-preview-for="startup">
      <div class="ep-spv__eyebrow">When Epigraph opens</div>
      <div class="ep-spv__subhead">{launchIntoLibrary ? "Library" : "Home"}</div>
      <div class="ep-spv__wall" aria-hidden="true">
        {#each sampleWorks as work (work.src)}
          <Cover src={work.src} size="sm" className="ep-spv__tile" />
        {/each}
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="notifications">
      <div class="ep-spv__eyebrow">Notifications</div>
      <div class="ep-spv__ntf">
        <span class="ep-spv__ntf-ic"><EpigraphMark size={16} /></span>
        <div class="ep-spv__ntf-copy">
          <div class="ep-spv__ntf-app">Epigraph <span>now</span></div>
          <div class="ep-spv__ntf-t ep-trunc">{notification.title}</div>
          <div class="ep-spv__ntf-m">Chapter 95 is out</div>
        </div>
        <Cover src={notification.src} size="sm" className="ep-spv__ntf-cov" />
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="discord">
      <div class="ep-spv__eyebrow">On Discord</div>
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
    {#if readerSubtab === "comics"}
      <section class="ep-spv__block" aria-live="polite" data-preview-for="reader-pages">
        <div class="ep-spv__eyebrow">Page</div>
        <div class="ep-spv__comic-stage">
          <div class="ep-spv__comic-sheet" class:is-double={store.settings.pageStyle === "double"}>
            <div class="ep-spv__comic-page">
              <img src={featured.src} alt="" class="ep-spv__comic-art" />
              <span class="ep-spv__comic-num">1</span>
            </div>
            {#if store.settings.pageStyle === "double"}
              <div class="ep-spv__comic-page">
                <img src={notification.src} alt="" class="ep-spv__comic-art" />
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
        {#each sampleWorks as work (work.src)}
          <Cover src={work.src} size="sm" className="ep-spv__tile" />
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
        {#each sampleWorks as work, idx (work.src)}
          {@const maskedTag = idx === 2 && blockTagsEnabled ? "body horror" : idx === 5 && blockTagsEnabled ? "gore" : idx === 6 && !showNsfw ? "18+" : ""}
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
      <div class="ep-spv__eyebrow">Example · {featured.title}</div>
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
        <Cover src={featured.src} size="sm" className="ep-spv__ntf-cov" />
        <div class="ep-spv__dc-copy">
          <div class="ep-spv__fin-t ep-trunc">{featured.title}</div>
          <div class="ep-spv__fin-m">{#if store.settings.trackAutoUpdate === false}Automatic updates off{:else}{@const linked = trackerPreviewRows.filter((row) => row.linked && row.chapter !== undefined)}{linked.length ? `Chapter ${linked[0].chapter} → ${linked.length === 1 ? "1 tracker" : `${linked.length} trackers`}` : "No linked trackers"}{/if}</div>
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
          <span class="ep-trunc">{syncDevice?.deviceName ?? $_("syncd_pane_phone")}</span>
        </div>
        <div class="ep-spv__sync-meta">
          <span class="ep-spv__dot ep-spv__dot--ok" aria-hidden="true"></span>
          <span>{syncDevice ? $_("syncd_pane_localNetwork") : $_("syncd_pane_readyToPair")}</span>
        </div>
      </div>
    </section>
  {:else if tab === "performance"}
    <section class="ep-spv__block" data-preview-for="performance-mode">
      <div class="ep-spv__eyebrow">Frame time</div>
      <div class="ep-spv__perf">
        <div class="ep-spv__perf-head">
          <strong>{perfSample.fps}</strong> fps
          <span>{perfSample.label}</span>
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
      <div class="ep-spv__eyebrow">Memory</div>
      <div class="ep-spv__mem">
        <span style:flex="182"><b>Session cache</b>182 MB</span>
        <span style:flex="240"><b>Decoded pages</b>240 MB</span>
        <span style:flex="110"><b>App</b>110 MB</span>
      </div>
    </section>
  {:else if tab === "security"}
    <section class="ep-spv__block" data-preview-for="app-lock">
      <div class="ep-spv__eyebrow">At launch</div>
      <div class="ep-spv__sec-launch" class:is-open={!pinEnabled}>
        <EpigraphMark size={30} />
        <div>
          <b>{pinEnabled ? "Enter your PIN" : "Opens straight to your library"}</b>
          {#if pinEnabled}
            <span class="ep-spv__pin-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          {:else}
            <span>No PIN is asked at this computer</span>
          {/if}
        </div>
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="local-server">
      <div class="ep-spv__eyebrow">Local server</div>
      <div class="ep-spv__srv">
        <div class="ep-spv__sec-host">
          {#if serverSignIn}<LockSimple size={16} aria-hidden="true" />{:else}<Globe size={16} aria-hidden="true" />{/if}
          <b>127.0.0.1:4567</b>
        </div>
        <span class="ep-spv__srv-line">
          <i class="ep-spv__dot {serverSignIn ? 'ep-spv__dot--ok' : 'ep-spv__dot--warn'}" aria-hidden="true"></i>
          {serverSignIn ? (serverAuthUser ? `Answers after a sign-in as ${serverAuthUser}` : "Answers after a sign-in") : "Answers any app on this computer"}
        </span>
        <span class="ep-spv__srv-line">
          <i class="ep-spv__dot" class:ep-spv__dot--ok={imageProxyEnabled} class:ep-spv__dot--off={!imageProxyEnabled} aria-hidden="true"></i>
          {imageProxyEnabled ? "Covers load through it" : "Covers load straight from sources"}
        </span>
      </div>
    </section>

    <section class="ep-spv__block" data-preview-for="flare-solverr">
      <div class="ep-spv__eyebrow">Reaching a protected source</div>
      <div class="ep-spv__route">
        <div class="ep-spv__hop"><HardDrive size={17} aria-hidden="true" /><div><b>This desktop</b></div></div>
        {#if proxyEnabled}
          <i class="ep-spv__hop-wire" aria-hidden="true"></i>
          <div class="ep-spv__hop is-on"><ShareNetwork size={17} aria-hidden="true" /><div><b>SOCKS proxy</b>{#if proxyAddress}<span>{proxyAddress}</span>{/if}</div></div>
        {/if}
        {#if flareEnabled}
          <i class="ep-spv__hop-wire" aria-hidden="true"></i>
          <div class="ep-spv__hop is-on"><ShieldCheck size={17} aria-hidden="true" /><div><b>FlareSolverr</b><span>{flareInstanceLabel} · solves the browser check</span></div></div>
        {/if}
        <i class="ep-spv__hop-wire" aria-hidden="true"></i>
        <div class="ep-spv__hop"><Globe size={17} aria-hidden="true" /><div><b>MangaDex</b><span>Protected source</span></div></div>
      </div>
    </section>
  {:else if tab === "devtools"}
    <section class="ep-spv__block" data-preview-for="devtools">
      <div class="ep-spv__eyebrow">Log</div>
      <div class="ep-spv__log">
        <div><span class="ep-spv__log-ts">09:12:04</span> <span class="ep-spv__log-lvl">INFO</span> sync ready · local profile</div>
        <div><span class="ep-spv__log-ts">09:12:05</span> <span class="ep-spv__log-lvl">INFO</span> library snapshot warm (142 works)</div>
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

  .ep-spv__wall {
    position: relative;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    mask-image: linear-gradient(to bottom, var(--ep-ink-1) 62%, transparent 100%);
    -webkit-mask-image: linear-gradient(to bottom, var(--ep-ink-1) 62%, transparent 100%);
  }

  .ep-spv__wall--content {
    padding: 14px;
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

  .ep-spv__sync { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 28px 22px 16px; }
  .ep-spv__sync-node { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 76px; color: var(--ep-ink-2); font-size: 12px; font-weight: 500; line-height: 18px; white-space: nowrap; }
  .ep-spv__sync-node .ep-trunc { max-width: 100%; }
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

  .ep-spv__dot--off { background: var(--ep-ink-3); }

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
    gap: 6px;
    font-family: "Cascadia Mono", Consolas, monospace;
    font-size: 11px;
    line-height: 16px;
    color: var(--ep-ink-2);
  }

  .ep-spv__log-ts { color: var(--ep-ink-3); }
  .ep-spv__log-lvl { color: var(--ep-ok); }
</style>
