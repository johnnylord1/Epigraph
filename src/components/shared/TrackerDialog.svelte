<script lang="ts">
  import {
    ArrowSquareOut,
    ArrowsClockwise,
    CaretDown,
    Check,
    CircleNotch,
    DotsThreeVertical,
    LinkBreak,
    Lock,
    LockOpen,
    MagnifyingGlass,
    Star,
  } from "phosphor-svelte";
  import { tick } from "svelte";
  import { openExternal } from "../../lib/bridge";
  import { _ } from "../../lib/i18n/runtime";
  import { findByData, motionFade, popIn, popOut } from "../../lib/motion/motion";
  import { isNoScore, scoreText, type TrackerLink, type TrackerMatch, type TrackerService } from "../../lib/tracking/trackerDialog";
  import { peekCoverHue, resolveCoverHue } from "../../lib/ui/coverHue";
  import { fadeWhileClipped } from "../pages/migrationFade";
  import { floatMenu } from "../pages/migrationMenu";
  import Cover from "../ui/Cover.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import "../pages/migrationModal.css";

  type MenuKind = "more" | "status" | "score";

  interface Props {
    title: string;
    coverUrl?: string | null;
    progressLabel?: string | null;
    progressPercent?: number | null;
    services: TrackerService[];
    loading?: boolean;
    loadError?: string | null;
    /** Said when no service is connected. */
    emptyLabel: string;
    /** The service whose match is being chosen, or null while the rows show. */
    choosing: string | null;
    query: string;
    results: TrackerMatch[];
    searching: boolean;
    /** Why there is nothing to pick: nothing typed, nothing found or a failed search. */
    searchNote?: string | null;
    searchFailed?: boolean;
    hasMore?: boolean;
    /** The match being linked. */
    linkingId?: string | null;
    /** Said at the foot of the rows once a service is linked. */
    note?: string | null;
    onchoose: (serviceId: string) => void;
    onback: () => void;
    onquery: (query: string) => void;
    onpick: (match: TrackerMatch) => void;
    onmore?: () => void;
    onstatus: (serviceId: string, value: string) => void;
    onchapter?: (serviceId: string, chapter: number) => void;
    onscore: (serviceId: string, value: string) => void;
    onsync?: (serviceId: string) => void;
    onprivate?: (serviceId: string) => void;
    onunlink: (serviceId: string) => void;
    onretry?: () => void;
    onconnect: () => void;
    onclose: () => void;
  }

  let {
    title,
    coverUrl = null,
    progressLabel = null,
    progressPercent = null,
    services,
    loading = false,
    loadError = null,
    emptyLabel,
    choosing,
    query,
    results,
    searching,
    searchNote = null,
    searchFailed = false,
    hasMore = false,
    linkingId = null,
    note = null,
    onchoose,
    onback,
    onquery,
    onpick,
    onmore,
    onstatus,
    onchapter,
    onscore,
    onsync,
    onprivate,
    onunlink,
    onretry,
    onconnect,
    onclose,
  }: Props = $props();

  let rows = $state<HTMLElement>();
  let menu = $state<{ id: string; kind: MenuKind } | null>(null);
  let menuTrigger: HTMLElement | null = null;
  let editing = $state<string | null>(null);
  let draft = $state("");
  let brokenLogos = $state<string[]>([]);

  const chosen = $derived(choosing === null ? null : services.find((service) => service.id === choosing) ?? null);
  const footNote = $derived(note && !loading && !loadError && services.some((service) => service.link) ? note : null);
  const heading = $derived(chosen ? $_("tracking.matchOn", { name: chosen.name }) : $_("home_sections_tracking"));

  let sampledHue = $state<{ url: string; hue: number } | null>(null);
  const coverHue = $derived(sampledHue?.url === coverUrl ? sampledHue.hue : peekCoverHue(coverUrl, title));
  $effect(() => {
    const url = coverUrl;
    if (!url) return;
    let stale = false;
    void resolveCoverHue(url, title).then((hue) => { if (!stale) sampledHue = { url, hue }; });
    return () => { stale = true; };
  });

  const initials = (name: string) =>
    (name.match(/[A-Z]/g)?.slice(0, 2).join("") || name.slice(0, 2)).toUpperCase();

  function toggleMenu(event: MouseEvent, id: string, kind: MenuKind) {
    menuTrigger = event.currentTarget as HTMLElement;
    menu = isOpen(id, kind) ? null : { id, kind };
  }

  function isOpen(id: string, kind: MenuKind) {
    return menu?.id === id && menu.kind === kind;
  }

  /** Runs the choice and gives the focus back to the value it changed. */
  function choose(run: () => void) {
    closeMenu();
    run();
  }

  function closeMenu() {
    menu = null;
    menuTrigger?.focus();
  }

  /** The open menu starts on its current choice, so a long list of scores opens where it matters. */
  function startOnChoice(node: HTMLElement) {
    const current = node.querySelector<HTMLElement>("[aria-checked='true']");
    if (current) node.scrollTop = current.offsetTop - (node.clientHeight - current.offsetHeight) / 2;
    (current ?? node.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
  }

  function onMenuKeydown(event: KeyboardEvent) {
    if (event.key === "Tab") {
      closeMenu();
      return;
    }
    const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items.at(next % items.length)?.focus();
  }

  function startEdit(id: string, read: number) {
    menu = null;
    draft = String(read);
    editing = id;
  }

  async function finishEdit(id: string, link: TrackerLink, { save, refocus }: { save: boolean; refocus: boolean }) {
    // Closing the field also blurs it: only the first of the two counts.
    if (editing !== id) return;
    editing = null;
    const chapter = Number.parseFloat(draft);
    if (save && Number.isFinite(chapter) && chapter >= 0 && chapter !== link.read) onchapter?.(id, chapter);
    if (!refocus) return;
    await tick();
    findByData(rows, "chapter", id)?.focus();
  }

  async function back() {
    const id = choosing;
    onback();
    await tick();
    if (id !== null) findByData(rows, "choose", id)?.focus();
  }

  function onescape() {
    if (editing !== null) {
      const id = editing;
      editing = null;
      void tick().then(() => findByData(rows, "chapter", id)?.focus());
      return true;
    }
    if (menu) {
      closeMenu();
      return true;
    }
    if (choosing !== null) {
      void back();
      return true;
    }
    return false;
  }

  function focusField(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  function whenNear(node: HTMLElement) {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) onmore?.(); },
      { root: node.parentElement, rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }
</script>

{#snippet option(label: string, checked: boolean, pick: () => void)}
  <button type="button" role="menuitemradio" aria-checked={checked} class:is-active={checked} onclick={() => choose(pick)}>
    <span>{label}</span>
    {#if checked}<Check size={13} weight="bold" aria-hidden="true" />{/if}
  </button>
{/snippet}

{#snippet values(service: TrackerService, link: TrackerLink)}
  {@const noScore = isNoScore(link.score)}
  <div class={["more mg-menu-wrap", isOpen(service.id, "more") && "is-open"]}>
    <button
      type="button"
      class={["ep-ib", isOpen(service.id, "more") && "is-active"]}
      data-choose={service.id}
      aria-label={$_("syncd_pane_more", { name: service.name })}
      aria-haspopup="menu"
      aria-expanded={isOpen(service.id, "more")}
      disabled={service.busy !== null}
      onclick={(event) => toggleMenu(event, service.id, "more")}
    ><DotsThreeVertical size={16} weight="bold" aria-hidden="true" /></button>
    {#if isOpen(service.id, "more")}
      <div class="mg-menu menu" role="menu" tabindex="-1" onkeydown={onMenuKeydown} use:floatMenu={() => { menu = null; }} {@attach startOnChoice} in:popIn out:popOut>
        {#if link.canSync}
          <button type="button" role="menuitem" onclick={() => choose(() => onsync?.(service.id))}><ArrowsClockwise size={15} aria-hidden="true" />{$_("tracking.syncNow")}</button>
        {/if}
        {#if link.url}
          <button type="button" role="menuitem" onclick={() => choose(() => void openExternal(link.url!))}><ArrowSquareOut size={15} aria-hidden="true" />{$_("tracking.openOn", { name: service.name })}</button>
        {/if}
        {#if link.canBePrivate}
          <button type="button" role="menuitem" onclick={() => choose(() => onprivate?.(service.id))}>
            {#if link.isPrivate}<LockOpen size={15} aria-hidden="true" />{$_("tracking.makePublic")}{:else}<Lock size={15} aria-hidden="true" />{$_("tracking.makePrivate")}{/if}
          </button>
        {/if}
        <button type="button" role="menuitem" onclick={() => { menu = null; onchoose(service.id); }}><MagnifyingGlass size={15} aria-hidden="true" />{$_("tracking.changeMatch")}</button>
        <button type="button" role="menuitem" class="is-danger" onclick={() => choose(() => onunlink(service.id))}><LinkBreak size={15} aria-hidden="true" />{$_("ui_unlink")}</button>
      </div>
    {/if}
  </div>

  <div class="mg-menu-wrap">
    <button
      type="button"
      class="val"
      aria-label={`${$_("library_filter_status")}: ${link.statusLabel}`}
      aria-haspopup="menu"
      aria-expanded={isOpen(service.id, "status")}
      disabled={service.busy !== null}
      onclick={(event) => toggleMenu(event, service.id, "status")}
    >{link.statusLabel}<CaretDown size={9} weight="bold" aria-hidden="true" /></button>
    {#if isOpen(service.id, "status")}
      <div class="mg-menu menu" role="menu" tabindex="-1" onkeydown={onMenuKeydown} use:floatMenu={() => { menu = null; }} {@attach startOnChoice} in:popIn out:popOut>
        {#each link.statusOptions as status (status.value)}
          {@render option(status.label, status.value === link.status, () => { if (status.value !== link.status) onstatus(service.id, status.value); })}
        {/each}
      </div>
    {/if}
  </div>

  {#if link.read !== null}
    {#if editing === service.id}
      <span class="val is-editing">
        <input
          type="number"
          min="0"
          step="any"
          aria-label={$_("home_metrics_chaptersRead")}
          value={draft}
          oninput={(event) => { draft = event.currentTarget.value; }}
          style:--digits={Math.max(2, draft.length)}
          {@attach focusField}
          onkeydown={(event) => {
            if (event.key !== "Enter") return;
            // The focus moves to the value's button, which this same Enter would press again.
            event.preventDefault();
            void finishEdit(service.id, link, { save: true, refocus: true });
          }}
          onblur={() => void finishEdit(service.id, link, { save: true, refocus: false })}
        />
        {#if link.total > 0}<small>/ {link.total}</small>{/if}
      </span>
    {:else}
      <button
        type="button"
        class="val"
        data-chapter={service.id}
        aria-label={`${$_("home_metrics_chaptersRead")}: ${link.total > 0 ? `${link.read} / ${link.total}` : link.read}`}
        disabled={service.busy !== null}
        onclick={() => startEdit(service.id, link.read ?? 0)}
      >{#if link.total > 0}{link.read}<small>/ {link.total}</small>{:else}{$_("tracking.chaptersRead", { count: link.read })}{/if}</button>
    {/if}
  {/if}

  <div class="mg-menu-wrap">
    <button
      type="button"
      class="val"
      aria-label={`${$_("ui_score")}: ${noScore ? $_("ui_noScore") : scoreText(link.score)}`}
      aria-haspopup="menu"
      aria-expanded={isOpen(service.id, "score")}
      disabled={service.busy !== null}
      onclick={(event) => toggleMenu(event, service.id, "score")}
    ><span class={["star", !noScore && "is-set"]}><Star size={9} weight="fill" aria-hidden="true" /></span>{noScore ? "–" : scoreText(link.score)}</button>
    {#if isOpen(service.id, "score")}
      <div class="mg-menu menu is-scores" role="menu" tabindex="-1" onkeydown={onMenuKeydown} use:floatMenu={() => { menu = null; }} {@attach startOnChoice} in:popIn out:popOut>
        {#each link.scoreOptions as score (score)}
          {@const none = isNoScore(score)}
          {@const current = none ? noScore : scoreText(score) === scoreText(link.score)}
          {@render option(none ? $_("ui_noScore") : scoreText(score), current, () => { if (!current) onscore(service.id, score); })}
        {/each}
      </div>
    {/if}
  </div>
{/snippet}

{#snippet row(service: TrackerService)}
  {@const link = service.link}
  <li class={["row", !link && "is-off"]} aria-busy={service.busy !== null}>
    <span class="tile" aria-hidden="true">
      {#if service.logoUrl && !brokenLogos.includes(service.id)}
        <img src={service.logoUrl} alt="" onerror={() => { brokenLogos = [...brokenLogos, service.id]; }} />
      {:else}
        {initials(service.name)}
      {/if}
    </span>
    <div class="copy">
      <strong>{service.name}</strong>
      <span class={["state", service.error && "is-error"]} aria-live="polite">
        {#if service.error}
          <i class="ep-dot ep-dot--danger"></i>{service.error}
        {:else if service.busy === "syncing"}
          <i class="ep-dot ep-dot--accent"></i>{$_("shell_syncSyncing")}
        {:else if !link}
          <i class="ep-dot ep-dot--warn"></i>{service.likely ? $_("tracking.notLinkedLikely") : $_("tracking.notLinked")}
        {:else if service.justSynced}
          <i class="ep-dot ep-dot--ok"></i>{$_("syncd_pane_syncedNow")}
        {:else}
          <i class="ep-dot ep-dot--ok"></i>{link.title}
        {/if}
      </span>
    </div>
    <div class="values">
      {#if link}
        {@render values(service, link)}
      {:else}
        <button type="button" class="ep-link ep-link--accent choose" data-choose={service.id} onclick={() => onchoose(service.id)}>{$_("tracking.chooseMatch")}</button>
      {/if}
    </div>
  </li>
{/snippet}

<Dialog
  title={heading}
  size="l"
  litHue={coverHue}
  {onescape}
  {onclose}
  footer={chosen || footNote ? footer : undefined}
>
  {#snippet header(titleId)}
    <div class="work">
      <Cover src={coverUrl} className="work-cover" />
      <div>
        <h2 id={titleId}>{heading}</h2>
        <p class="work-title">{title}</p>
        {#if progressLabel && progressPercent !== null}
          <p class="progress">
            <span class="ep-line" aria-hidden="true"><i class="ep-line__fill" style:width={`${Math.max(0, Math.min(100, progressPercent))}%`}></i></span>
            {progressLabel}
          </p>
        {/if}
      </div>
    </div>
  {/snippet}

  {#if chosen}
    <div in:motionFade={{ duration: 160 }}>
      <label class="search">
        <MagnifyingGlass size={16} aria-hidden="true" />
        <input
          type="search"
          value={query}
          placeholder={$_("tracking.searchOn", { name: chosen.name })}
          aria-label={$_("tracking.searchOn", { name: chosen.name })}
          autocomplete="off"
          spellcheck="false"
          {@attach focusField}
          oninput={(event) => onquery(event.currentTarget.value)}
        />
      </label>
      <div class="results" aria-busy={searching} {@attach fadeWhileClipped}>
        {#if searching}
          {#each [0, 1, 2, 3] as index (index)}
            <div class="match is-wait" aria-hidden="true">
              <span class="bone match-cover"></span>
              <span class="match-copy"><span class="bone bar"></span><span class="bone bar is-short"></span></span>
            </div>
          {/each}
        {:else}
          {#if searchNote}
            <p class={["note", searchFailed && "is-error"]} role="status">{searchNote}</p>
          {/if}
          {#each results as match (match.id)}
            <button type="button" class="match" disabled={linkingId !== null} aria-current={match.linked || undefined} onclick={() => { if (match.linked) void back(); else onpick(match); }}>
              <span class="match-cover"><Cover src={match.coverUrl} size="sm" /></span>
              <span class="match-copy">
                <strong>{match.title}</strong>
                <small>
                  {#if match.likely}<b>{$_("ui_likelyMatch")}</b>{match.meta ? " · " : ""}{/if}{match.meta}
                </small>
              </span>
              {#if linkingId === match.id}
                <span class="spin"><CircleNotch size={16} aria-hidden="true" /></span>
              {:else if match.linked}
                <Check size={16} weight="bold" aria-hidden="true" />
              {/if}
            </button>
          {/each}
          {#if hasMore}
            {#key results.length}
              <p class="note is-more" {@attach whenNear}>{$_("ui_loadingMore")}</p>
            {/key}
          {/if}
        {/if}
      </div>
    </div>
  {:else if loading}
    <p class="note" role="status">{$_("ui_loadingTrackers")}</p>
  {:else if loadError}
    <p class="note is-error" role="alert">{loadError}</p>
    <button type="button" class="ep-link ep-link--accent action" onclick={onretry}>{$_("library_error_retry")}</button>
  {:else if services.length === 0}
    <p class="note">{emptyLabel}</p>
    <button type="button" class="ep-link ep-link--accent action" onclick={onconnect}>{$_("home_tracking_connect")}</button>
  {:else}
    <ul class="rows" bind:this={rows}>
      {#each services as service (service.id)}{@render row(service)}{/each}
    </ul>
  {/if}
</Dialog>

{#snippet footer()}
  {#if chosen}
    <button type="button" class="ep-btn ep-btn--ghost" onclick={back}>{$_("ui_back")}<kbd aria-hidden="true">Esc</kbd></button>
  {:else}
    <p class="ep-dlg__note">{footNote}</p>
  {/if}
{/snippet}

<style>
  .work {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .work > div { min-width: 0; }
  .work :global(.work-cover) { width: 56px; border-radius: 6px; }

  .work-title {
    overflow: hidden;
    margin: 2px 0 0;
    color: var(--ep-ink-2);
    font: 400 17px/23px var(--ep-font-display);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .progress {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 9px 0 0;
    color: var(--ep-ink-3);
    font-size: 12px;
  }

  .progress .ep-line { flex: none; width: 120px; }

  .rows {
    margin: 22px 0 0;
    padding: 0;
    list-style: none;
  }

  /* One tracker: what it is, how it stands, and its values as plain text that can be changed. */
  .row {
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 16px;
    min-height: 62px;
    font-size: 14px;
  }

  .tile {
    display: grid;
    place-items: center;
    overflow: hidden;
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--ep-hover);
    color: var(--ep-ink-2);
    font-size: 12px;
    font-weight: 600;
  }

  .tile img { width: 100%; height: 100%; object-fit: cover; }
  .is-off .tile { filter: saturate(0.35) brightness(0.7); }

  .copy { min-width: 0; }

  .copy strong {
    display: block;
    color: var(--ep-ink-1);
    font-weight: 500;
    line-height: 20px;
  }

  .state {
    display: block;
    overflow: hidden;
    margin-top: 2px;
    color: var(--ep-ink-3);
    font-size: 13px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .state .ep-dot { margin-right: 7px; vertical-align: 1px; }

  .state.is-error {
    padding: 0 0 8px;
    color: var(--ep-ink-2);
    overflow-wrap: anywhere;
    white-space: normal;
  }

  .values {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-right: -8px;
  }

  .choose { margin-right: 8px; font-size: 14px; }

  .more {
    opacity: 0;
    transition: opacity 140ms var(--ep-ease-out);
  }

  .row:is(:hover, :focus-within) .more, .more.is-open { opacity: 1; }
  @media (hover: none) { .more { opacity: 1; } }

  .val {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 34px;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--ep-ink-1);
    font: 500 14px/20px var(--ep-font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transition: background-color 140ms var(--ep-ease-out), opacity 140ms var(--ep-ease-out);
  }

  .val:hover, .val[aria-expanded="true"], .val.is-editing { background: var(--ep-hover); }
  .val:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: -2px; }
  .val:disabled { opacity: 0.5; }
  .val small { color: var(--ep-ink-3); font-size: inherit; font-weight: 400; }
  .val :global(svg) { flex: none; margin: 0 2px; color: var(--ep-ink-3); }
  .star { display: contents; }
  .star.is-set :global(svg) { color: var(--ep-warn); }

  .val input {
    width: calc(var(--digits) * 1ch);
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-variant-numeric: inherit;
    appearance: textfield;
  }

  .val input::-webkit-inner-spin-button, .val input::-webkit-outer-spin-button { margin: 0; appearance: none; }

  .menu {
    min-width: 176px;
    max-height: min(264px, 40vh);
    overflow-y: auto;
  }

  .menu.is-scores { min-width: 128px; }
  .menu button { font-size: 14px; }
  .menu button > span { margin-right: auto; }
  .menu button.is-active, .menu button.is-active :global(svg) { color: var(--ep-accent); }

  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 36px;
    margin-top: 22px;
    padding: 0 12px;
    border-radius: var(--ep-radius-md);
    background: var(--ep-hover);
    color: var(--ep-ink-3);
  }

  .search:focus-within { box-shadow: 0 0 0 2px var(--ep-accent); }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ep-ink-1);
    font: 400 14px/20px var(--ep-font-ui);
  }

  .search input::-webkit-search-cancel-button { display: none; }

  .results {
    overflow-y: auto;
    max-height: min(380px, 46vh);
    margin: 10px -32px 0;
    padding: 0 22px;
  }

  .results:global(.is-clipped) { mask-image: var(--component-migration-list-fade); }

  .match {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    padding: 8px 10px;
    border-radius: 8px;
    color: var(--ep-accent);
    text-align: left;
    transition: background-color 140ms var(--ep-ease-out), opacity 140ms var(--ep-ease-out);
  }

  .match:not(.is-wait):hover { background: var(--ep-hover); }
  .match:focus-visible { outline: 2px solid var(--ep-accent); outline-offset: -2px; }
  .match:disabled:not(:has(.spin)) { opacity: 0.5; }

  .match-cover { flex: none; width: 48px; height: 72px; border-radius: 5px; }
  .match-cover :global(.ep-cover) { border-radius: 5px; }

  .match-copy {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .match-copy strong {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    color: var(--ep-ink-1);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
  }

  .match-copy small { color: var(--ep-ink-3); font-size: 13px; line-height: 18px; }
  .match-copy b { color: var(--ep-accent); font-weight: 500; }

  .bone {
    background: var(--component-migration-skeleton);
    background-size: 300% 100%;
    animation: mg-shimmer 1.3s linear infinite;
  }

  .bar { width: 56%; height: 12px; border-radius: 4px; }
  .bar.is-short { width: 32%; margin-top: 8px; }

  .spin { display: grid; animation: spin 900ms linear infinite; }
  @keyframes spin { to { rotate: 360deg; } }

  .note {
    margin: 22px 0 0;
    color: var(--ep-ink-3);
    font-size: 14px;
    line-height: 21px;
  }

  .results .note { margin: 10px; }
  .note.is-more { text-align: center; }
  .note.is-error { color: var(--ep-danger); }
  .action { margin-top: 12px; font-size: 14px; }

  @media (max-width: 640px) {
    .row { padding: 8px 0; row-gap: 4px; }
    .values { grid-column: 2; justify-content: flex-start; margin: 0 0 0 -8px; }
    .more { order: 1; }
    .choose { margin: 0 0 0 8px; }
  }

  :global(html[data-epigraph-reduced-motion="true"]) :is(.bone, .spin) { animation: none; }
  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) :is(.bone, .spin) { animation: none; }
  }
</style>
