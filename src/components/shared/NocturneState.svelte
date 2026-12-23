<script lang="ts">
  import { translate } from "../../lib/i18n/runtime";
  import { readableErrorText } from "../../lib/i18n/networkErrorText";
  import {
    Books,
    CheckCircle,
    DownloadSimple,
    FolderOpen,
    FunnelSimple,
    Info,
    MagnifyingGlass,
    Plug,
    PuzzlePiece,
    Warning,
  } from "phosphor-svelte";

  type Tone = "neutral" | "info" | "warning" | "danger" | "success";
  type IconName = "info" | "warning" | "plug" | "puzzle" | "search" | "books" | "folder" | "check" | "download";
  /** "page" sits at the start of an empty page area, "center" floats over a full-screen surface,
      "compact" is the one-line form for rows, dialogs and lists. */
  type Layout = "page" | "center" | "compact";

  /** "link" keeps even the first action a text link, for an empty result with nothing more to set up. */
  type ActionKind = "primary" | "secondary" | "danger" | "link";

  let {
    eyebrow = translate("downloads_summary_status"),
    title,
    body = "",
    detail = "",
    hint = "",
    tone = "neutral",
    icon = "info",
    layout = "page",
    busy = false,
    actions = [],
  }: {
    /** Names the region for screen readers; it is not shown. */
    eyebrow?: string;
    title: string;
    body?: string;
    detail?: string;
    /** An amber line under the text that points at a likely cause. */
    hint?: string;
    tone?: Tone;
    icon?: IconName;
    layout?: Layout;
    /** Something is loading: a spinner stands in for the icon. */
    busy?: boolean;
    actions?: Array<{
      label: string;
      kind?: ActionKind;
      disabled?: boolean;
      onClick: () => void;
    }>;
  } = $props();

  const ICONS = {
    info: Info,
    warning: Warning,
    plug: Plug,
    puzzle: PuzzlePiece,
    search: MagnifyingGlass,
    books: Books,
    folder: FolderOpen,
    check: CheckCircle,
    download: DownloadSimple,
  };

  const StateIcon = $derived(ICONS[icon]);
  // Error states often pass a caught error's message straight through; a request that never reached its
  // server must still read in the app language.
  const shownBody = $derived(body ? readableErrorText(body) : "");
  const shownDetail = $derived(detail ? readableErrorText(detail) : "");
  const dot = $derived(tone === "danger" ? "danger" : tone === "warning" ? "warn" : tone === "success" ? "ok" : null);

  // The first action is the button and the rest are links. Trying again after an error is never the accent one.
  function actionClass(index: number, kind: ActionKind = "secondary") {
    if (layout === "compact") return ["ep-link", kind === "primary" && tone !== "danger" && "ep-link--accent", kind === "danger" && "ep-link--danger"];
    if (kind === "link") return ["ep-link", "ep-link--accent"];
    if (index > 0) return ["ep-link", kind === "danger" && "ep-link--danger"];
    return ["ep-btn", kind === "primary" && tone !== "danger" && "ep-btn--primary", kind === "danger" && "ep-btn--danger"];
  }
</script>

<section
  class={["n-state", `n-state--${layout}`, tone === "danger" && "is-danger"]}
  role={tone === "danger" ? "alert" : "status"}
  aria-label={eyebrow || undefined}
  aria-busy={busy || undefined}
>
  {#if busy}
    <span class="n-state__spinner" aria-hidden="true"></span>
  {:else if layout !== "compact"}
    <span class="n-state__icon" aria-hidden="true"><StateIcon size="1em" weight="regular" /></span>
  {:else if dot}
    <span class={["ep-dot", `ep-dot--${dot}`]} aria-hidden="true"></span>
  {/if}

  <div class="n-state__content">
    <h2 class="n-state__title">{title}</h2>
    {#if shownBody}
      <p class="n-state__body">{shownBody}</p>
    {/if}
    {#if shownDetail}
      <p class="n-state__detail">{shownDetail}</p>
    {/if}
    {#if hint}
      <p class="n-state__hint"><FunnelSimple size={14} weight="regular" aria-hidden="true" />{hint}</p>
    {/if}
  </div>

  {#if actions.length > 0}
    <div class="n-state__actions">
      {#each actions as action, index (action.label)}
        <button type="button" class={actionClass(index, action.kind)} disabled={action.disabled} onclick={action.onClick}>{action.label}</button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .n-state {
    min-width: 0;
    max-width: 380px;
    color: var(--ep-ink-2);
    font-family: var(--ep-font-ui);
    font-size: 13px;
    line-height: 18px;
    text-align: left;
  }

  .n-state--center {
    margin: auto;
  }

  .n-state__icon {
    display: block;
    height: 22px;
    margin-bottom: 18px;
    color: var(--ep-ink-3);
    font-size: 22px;
    line-height: 0;
  }

  .is-danger .n-state__icon {
    color: var(--ep-danger);
  }

  .n-state__spinner {
    display: block;
    flex: none;
    width: 18px;
    height: 18px;
    margin: 2px 2px 12px;
    border: 2px solid var(--ep-pressed);
    border-top-color: var(--ep-accent);
    border-radius: var(--hud-chip-radius);
    animation: spin 0.9s linear infinite;
  }

  /* Reduced motion follows the app setting, then the system (motion.ts). */
  :global(html[data-epigraph-reduced-motion="true"]) .n-state__spinner {
    animation: none;
  }

  .n-state__title {
    margin: 0;
    color: var(--ep-ink-1);
    font-family: var(--ep-font-ui);
    font-size: 14px;
    font-weight: 600;
    line-height: 20px;
    letter-spacing: -0.01em;
  }

  .n-state__body,
  .n-state__detail,
  .n-state__hint {
    max-width: 34ch;
    margin: 6px 0 0;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }

  .n-state__detail {
    color: var(--ep-ink-3);
    white-space: pre-wrap;
  }

  .n-state__hint {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    max-width: 36ch;
    margin-top: 10px;
    color: var(--ep-warn);
  }

  .n-state__hint :global(svg) {
    flex: none;
    margin-top: 2px;
  }

  .n-state__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 16px;
    margin-top: 18px;
  }

  /* One line in a row, a dialog or a list: a status dot, the text and its link at the end. */
  .n-state--compact {
    display: flex;
    align-items: baseline;
    gap: 10px;
    max-width: none;
  }

  .n-state--compact .n-state__content {
    flex: 1;
    min-width: 0;
  }

  .n-state--compact .ep-dot {
    transform: translateY(-2px);
  }

  .n-state--compact .n-state__spinner {
    width: 14px;
    height: 14px;
    margin: 0;
    transform: translateY(2px);
  }

  .n-state--compact .n-state__title {
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
    letter-spacing: 0;
  }

  .n-state--compact :is(.n-state__body, .n-state__detail, .n-state__hint) {
    max-width: 76ch;
    margin-top: 2px;
  }

  .n-state--compact .n-state__actions {
    flex: none;
    margin-top: 0;
  }
</style>
