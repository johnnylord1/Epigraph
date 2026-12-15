<script lang="ts">
  import { untrack } from "svelte";
  import { createNoticeHost, type NoticeBellItem, type NoticeHost } from "../../lib/notice/titleBarNotices";
  import { toastToNoticeSpec } from "../../lib/notice/toastNotice";
  import { translate } from "../../lib/i18n/runtime";
  import { ANILIST_LOOKUP_TOAST_ID, NOVEL_LOOKUP_TOAST_ID } from "../../lib/ui/navActivity.svelte";
  import { store, dismissToast, addSystemNotification } from "../../store/state.svelte";

  interface Props {
    /** Where notices land once they fold (the title bar's dock). Without one, a notice folds where it stands. */
    dock?: HTMLElement | null;
    /** The bell that finished notices slip into. */
    bell?: HTMLElement | null;
    /** What the open notice keeps clear of on its left, as a selector inside the bar that holds it. */
    left?: string;
  }

  let { dock = null, bell = null, left = "" }: Props = $props();

  const mac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
  const RECENT_ACTIVITY = 10 * 60 * 1000;
  // a toast already there when the notice mounts goes straight into the dock instead of flying in late
  const STALE = 1500;
  const ANALYSIS_IDS = [ANILIST_LOOKUP_TOAST_ID, NOVEL_LOOKUP_TOAST_ID];

  let host = $state.raw<NoticeHost | null>(null);
  const seen = new Map<string, number>();
  let primed = false;

  const toastById = (id: string) => store.toasts.find((t) => t.id === id);

  function runAction(id: string) {
    const t = toastById(id);
    const action = t?.action ?? t?.actions?.[0];
    if (!t || !action) return;
    action.run();
    if (!t.progress?.active) dismissToast(id);
  }

  // finished notices end up in Activity, once
  function intoActivity(items: NoticeBellItem[]) {
    const now = Date.now();
    for (const item of items) {
      const t = toastById(item.id);
      if (!t) continue;
      const body = t.body ?? "";
      const known = store.systemNotifications.some((n) => (
        n.kind === t.kind && n.title === t.title && (n.body ?? "") === body && now - n.createdAt < RECENT_ACTIVITY
      ));
      if (!known) addSystemNotification({ kind: t.kind, title: t.title, body: t.body });
      dismissToast(t.id);
    }
  }

  function notices(layer: HTMLElement) {
    const h = untrack(() => createNoticeHost({
      layer,
      dock: () => dock,
      bell: () => bell,
      left: () => (left ? layer.parentElement?.querySelectorAll(left) ?? [] : []),
      inset: 120,
      onAct: runAction,
      onClose: (id) => dismissToast(id),
      onBell: intoActivity,
      strings: {
        more: (count) => translate("notice_more", { count }),
        undoHint: (key) => translate("notice_undoHint", { key }),
        get reopenHint() { return translate("notice_reopenHint"); },
        get appHint() { return translate("notice_appHint"); },
        get close() { return translate("ui_dismissNotification"); },
      },
    }));
    host = h;
    return () => {
      h.destroy();
      host = null;
      seen.clear();
      primed = false;
    };
  }

  // the toast store drives the notices: new and changed toasts sync, missing ones leave
  $effect(() => {
    const h = host;
    if (!h) return;
    // A running library analysis reports beside Browse in the sidebar; only its result comes here.
    const list = store.toasts.filter((t) => !t.hidden && !(t.progress?.active && ANALYSIS_IDS.includes(t.id)));
    untrack(() => {
      const now = Date.now(), ids = new Set<string>();
      for (const t of list) {
        ids.add(t.id);
        const at = t.updatedAt ?? 0;
        if (seen.get(t.id) === at) continue;
        const isNew = !seen.has(t.id);
        seen.set(t.id, at);
        h.sync(toastToNoticeSpec(t, mac), { quiet: !primed && isNew && now - at > STALE });
      }
      for (const id of [...seen.keys()]) {
        if (ids.has(id)) continue;
        seen.delete(id);
        h.remove(id);
      }
      primed = true;
    });
  });
</script>

<div class="ep-nlayer" {@attach notices}></div>

<style>
  /* The engine (src/lib/notice/titleBarNotices.ts) draws the notices, so everything here is global. */
  .ep-nlayer {
    position: absolute;
    inset: 0;
    pointer-events: none;
    font-family: var(--ep-font-ui);
  }

  :global {
    :is(.ep-notice, .ep-nc, .ep-ngh).tone-ok {
      --ep-n-tone: var(--ep-ok);
      --ep-n-chip: var(--ep-notice-ok-chip);
      --ep-n-chip-hover: var(--ep-notice-ok-chip-hover);
      --ep-n-soft: var(--ep-notice-ok-soft);
      --ep-n-glow: var(--ep-notice-ok-glow);
    }

    :is(.ep-notice, .ep-nc, .ep-ngh).tone-danger {
      --ep-n-tone: var(--ep-danger);
      --ep-n-chip: var(--ep-notice-danger-chip);
      --ep-n-chip-hover: var(--ep-notice-danger-chip-hover);
      --ep-n-soft: var(--ep-notice-danger-soft);
      --ep-n-glow: var(--ep-notice-danger-glow);
    }

    :is(.ep-notice, .ep-nc, .ep-ngh).tone-accent {
      --ep-n-tone: var(--ep-accent);
      --ep-n-chip: var(--ep-notice-accent-chip);
      --ep-n-chip-hover: var(--ep-notice-accent-chip-hover);
      --ep-n-soft: var(--ep-notice-accent-soft);
      --ep-n-glow: var(--ep-notice-accent-glow);
    }

    /* the open notice: a 24px circle that unfurls into a pill */
    .ep-notice {
      position: absolute;
      z-index: 2;
      top: 50%;
      left: 50%;
      box-sizing: border-box;
      width: 24px;
      height: 24px;
      max-width: 560px;
      margin-top: -12px;
      translate: -50% 0;
      display: flex;
      align-items: center;
      padding-left: 3px;
      border-radius: 12px;
      background: var(--ep-notice-bg);
      box-shadow: var(--ep-notice-rim);
      font-size: 13px;
      line-height: 18px;
      color: var(--ep-ink-1);
      white-space: nowrap;
      overflow: hidden;
      cursor: default;
      pointer-events: auto;
      will-change: transform, width;
    }

    .ep-notice.is-cmp {
      background: var(--ep-n-chip);
    }

    .ep-nic {
      position: relative;
      flex: none;
      width: 18px;
      height: 18px;
      color: var(--ep-n-tone);
      overflow: visible;
    }

    .ep-notice__body {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      padding: 0 12px 0 9px;
    }

    .ep-notice__body.has-ctl {
      padding-right: 3px;
    }

    .ep-notice__tx {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .ep-notice__q {
      color: var(--ep-ink-3);
      font-variant-numeric: tabular-nums;
    }

    .ep-notice__act {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 8px;
      height: 20px;
      padding: 0 8px;
      border: 0;
      border-radius: 10px;
      background: none;
      font: inherit;
      font-weight: 500;
      color: var(--ep-accent);
      cursor: pointer;
      transition: background-color 140ms var(--ep-ease-out);
    }

    .ep-notice__act:hover:not(:disabled) {
      background: var(--ep-hover);
    }

    .ep-notice__act:disabled {
      cursor: default;
    }

    .ep-notice__act kbd {
      font: 500 11px/14px var(--ep-font-ui);
      color: var(--ep-ink-3);
    }

    .ep-notice__x {
      display: grid;
      flex: none;
      place-items: center;
      width: 20px;
      height: 20px;
      padding: 0;
      border: 0;
      border-radius: 10px;
      background: none;
      color: var(--ep-ink-3);
      cursor: pointer;
      transition: background-color 140ms var(--ep-ease-out), color 140ms var(--ep-ease-out);
    }

    .ep-notice__x:hover {
      background: var(--ep-hover);
      color: var(--ep-ink-1);
    }

    .ep-notice__x svg {
      width: 12px;
      height: 12px;
    }

    /* the bar under an open notice: an undo's window, or running work's progress */
    .ep-notice__cd {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 0;
      height: 1.5px;
      border-radius: 2px;
      overflow: hidden;
      opacity: 0;
      transition: opacity 200ms;
    }

    .ep-notice__cd i {
      display: block;
      width: 100%;
      height: 100%;
      background: var(--ep-n-tone);
      transform-origin: left;
    }

    .ep-notice.is-timed .ep-notice__cd,
    .ep-notice.is-prog .ep-notice__cd {
      opacity: 0.8;
    }

    .ep-notice.is-prog .ep-notice__cd i {
      transition: transform 300ms;
    }

    .ep-notice.is-indet .ep-notice__cd i {
      width: 30%;
      animation: ep-n-slide 1200ms var(--ep-ease-out) infinite;
    }

    /* the ring around a circle: an undo's window, a download or the library update */
    .ep-nring {
      position: absolute;
      left: 0;
      top: 0;
      width: 24px;
      height: 24px;
      rotate: -90deg;
      overflow: visible;
      opacity: 0;
      pointer-events: none;
      transition: opacity 180ms;
    }

    .ep-nring circle {
      fill: none;
      stroke-width: 1.5;
    }

    .ep-nring .tr {
      stroke: var(--ep-n-soft);
    }

    .ep-nring .pg {
      stroke: var(--ep-n-tone);
      stroke-linecap: round;
      stroke-dasharray: 100;
      stroke-dashoffset: 100;
    }

    .is-ring.is-prog .ep-nring .pg {
      transition: stroke-dashoffset 300ms;
    }

    .is-indet .ep-nring .pg {
      stroke-dashoffset: 75;
      transform-origin: 12px 12px;
      animation: ep-n-whirl 1000ms linear infinite;
    }

    .ep-notice.is-cmp.is-ring .ep-nring,
    .ep-nc.is-ring .ep-nring {
      opacity: 1;
    }

    /* the dock: one circle per kind, left of sync */
    .ep-nchip {
      position: relative;
      flex: none;
      width: 24px;
      height: 24px;
      padding: 0;
      border: 0;
      border-radius: 12px;
      background: none;
      color: inherit;
      cursor: pointer;
    }

    .ep-nc {
      position: absolute;
      left: 0;
      top: 0;
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: var(--ep-n-chip);
      transition: background-color 150ms var(--ep-ease-out);
    }

    .ep-nchip.is-wait .ep-nc {
      visibility: hidden;
    }

    .ep-nchip:hover .ep-nc {
      background: var(--ep-n-chip-hover);
    }

    .ep-nc::after {
      content: "";
      position: absolute;
      inset: 0;
      border-radius: 50%;
      box-shadow: 0 0 0 1.5px var(--ep-n-tone);
      opacity: 0;
      pointer-events: none;
    }

    .ep-nc.is-ping::after {
      animation: ep-n-ping 560ms cubic-bezier(0.2, 0.7, 0.3, 1);
    }

    /* an error waits for the user, breathing softly */
    .ep-nchip.is-error .ep-nc::before {
      content: "";
      position: absolute;
      inset: 0;
      border-radius: 50%;
      pointer-events: none;
      animation: ep-n-breathe 2800ms ease-in-out infinite;
    }

    .ep-nfly {
      position: absolute;
      z-index: 40;
      top: calc(100% + 8px);
      right: -4px;
      display: none;
      flex-direction: column;
      gap: 2px;
      padding: 8px 11px;
      border-radius: 9px;
      background: var(--ep-bg-overlay);
      box-shadow: var(--ep-shadow-overlay);
      white-space: nowrap;
      text-align: left;
      pointer-events: none;
    }

    .ep-nfly b {
      font-size: 12.5px;
      font-weight: 500;
      line-height: 16px;
      color: var(--ep-ink-1);
    }

    .ep-nfly .m {
      font-size: 12px;
      line-height: 16px;
      color: var(--ep-ink-2);
    }

    .ep-nfly .m:empty {
      display: none;
    }

    .ep-nchip:hover:not(.is-wait) .ep-nfly,
    .ep-nchip:focus-visible:not(.is-wait) .ep-nfly {
      display: flex;
    }

    /* how many wait under a circle */
    .ep-nbdg {
      position: absolute;
      top: -4px;
      right: -3px;
      box-sizing: border-box;
      min-width: 13px;
      height: 13px;
      padding: 0 3px;
      border-radius: 6.5px;
      background: var(--ep-n-tone);
      box-shadow: 0 0 0 2px var(--ep-bg-base);
      font: 600 9px/13px var(--ep-font-ui);
      font-style: normal;
      font-variant-numeric: tabular-nums;
      text-align: center;
      color: var(--ep-bg-base);
    }

    .ep-nbdg.is-pop {
      animation: ep-n-pip 320ms cubic-bezier(0.3, 1.8, 0.5, 1);
    }

    /* the trail behind a flying circle, and a circle on its way into the bell */
    .ep-ngh {
      position: absolute;
      z-index: 1;
      top: 50%;
      left: 50%;
      width: 24px;
      height: 24px;
      margin-top: -12px;
      translate: -50% 0;
      border-radius: 50%;
      background: var(--ep-n-tone);
      filter: blur(3px);
      pointer-events: none;
    }

    .ep-nc.ep-ncl {
      z-index: 3;
      pointer-events: none;
    }

    .ep-nsr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* each status draws itself in */
    .ep-nic .draw {
      stroke-dasharray: 1;
    }

    .is-go .ep-nic .draw {
      animation: ep-n-draw 300ms cubic-bezier(0.3, 0.7, 0.2, 1) 70ms backwards;
    }

    .is-go.kind-error > .ep-nic {
      animation: ep-n-shake 360ms ease-in-out 240ms;
    }

    .ep-nic .bang {
      transform-origin: 12px 10px;
    }

    .is-go .ep-nic .bang {
      animation: ep-n-grow 200ms var(--ep-ease-out) 250ms backwards;
    }

    .is-go .ep-nic .pt {
      animation: ep-n-drop 320ms cubic-bezier(0.3, 1.6, 0.5, 1) 300ms backwards;
    }

    .ep-nic .stem {
      transform-origin: 12px 17px;
    }

    .is-go .ep-nic .stem {
      animation: ep-n-grow 200ms var(--ep-ease-out) 260ms backwards;
    }

    .ep-nic .turn,
    .ep-nic .whirl {
      transform-origin: 12px 12px;
    }

    .is-go .ep-nic .turn,
    .is-go .ep-nic .whirl {
      animation: ep-n-turn 420ms cubic-bezier(0.3, 1.5, 0.5, 1) 60ms backwards;
    }

    .is-run .ep-nic .whirl {
      animation: ep-n-whirl 1100ms linear infinite;
    }

    .ep-nic .bob {
      animation: ep-n-bob 1300ms ease-in-out infinite;
      transition: opacity 160ms, transform 200ms;
    }

    .ep-nic .base {
      transition: opacity 160ms;
    }

    .ep-nic .ok {
      stroke-dasharray: 1;
      stroke-dashoffset: 1;
      transition: stroke-dashoffset 300ms cubic-bezier(0.3, 0.7, 0.2, 1) 140ms;
    }

    /* a finished download: the arrow drops away and a check draws in */
    .is-fin .ep-nic .bob {
      opacity: 0;
      transform: translateY(5px);
      animation: none;
    }

    .is-fin .ep-nic .base {
      opacity: 0;
    }

    .is-fin .ep-nic .ok {
      stroke-dashoffset: 0;
    }

    .ep-nic .rise {
      animation: ep-n-rise 1800ms ease-in-out infinite;
    }

    .ep-nic.is-swap {
      animation: ep-n-swap 260ms cubic-bezier(0.3, 1.4, 0.5, 1);
    }
  }

  /* the app's own motion setting first, then the system's: no loops, no spins */
  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) :global(:is(.ep-nic, .ep-nic *, .ep-nc::before, .ep-notice__cd i, .ep-nring .pg)) {
      animation: none !important;
    }
  }

  :global(html[data-epigraph-reduced-motion="true"]) :global(:is(.ep-nic, .ep-nic *, .ep-nc::before, .ep-notice__cd i, .ep-nring .pg)) {
    animation: none !important;
  }

  @keyframes -global-ep-n-draw {
    from { stroke-dashoffset: 1; }
  }

  @keyframes -global-ep-n-shake {
    20% { transform: translateX(-2px) rotate(-6deg); }
    45% { transform: translateX(1.8px) rotate(5deg); }
    70% { transform: translateX(-1px) rotate(-2deg); }
  }

  @keyframes -global-ep-n-grow {
    from { transform: scaleY(0); }
  }

  @keyframes -global-ep-n-drop {
    from { opacity: 0; transform: translateY(-5px); }
  }

  @keyframes -global-ep-n-turn {
    from { opacity: 0; transform: rotate(80deg); }
  }

  @keyframes -global-ep-n-whirl {
    to { transform: rotate(360deg); }
  }

  @keyframes -global-ep-n-bob {
    0%, 100% { transform: translateY(-1px); }
    50% { transform: translateY(1.5px); }
  }

  @keyframes -global-ep-n-rise {
    0%, 100% { transform: translateY(1px); }
    50% { transform: translateY(-1.5px); }
  }

  @keyframes -global-ep-n-swap {
    from { opacity: 0; transform: scale(0.3) rotate(-30deg); }
  }

  @keyframes -global-ep-n-ping {
    from { opacity: 0.7; transform: scale(1); }
    to { opacity: 0; transform: scale(1.75); }
  }

  @keyframes -global-ep-n-breathe {
    0%, 100% { box-shadow: 0 0 0 0 transparent; }
    50% { box-shadow: 0 0 0 4px var(--ep-n-soft); }
  }

  @keyframes -global-ep-n-pip {
    0% { transform: scale(0); }
    50% { transform: scale(1.6); }
    100% { transform: scale(1); }
  }

  @keyframes -global-ep-n-slide {
    from { transform: translateX(-100%); }
    to { transform: translateX(340%); }
  }
</style>
