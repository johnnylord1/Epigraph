// The title bar notice. One notice speaks at a time in the middle of the title bar, holds for a few seconds, then folds
// into its status icon and flies to the dock left of sync. Icons of one kind stack on a single circle with a count;
// a docked icon reopens its notice on click, and finished ones slip into the bell (Activity) after a while. Errors,
// work still running and kept notices (the library update, a ready app update) stay docked until handled.
// A host without a dock (a reader's floating bar) folds the notice where it stands instead.
// Ported from the redesign pilot, docs/mockups/redesign/src/notice.js; the toast store drives it (TitleBarNotice.svelte).

import { prefersReducedMotion } from "../motion/motion";

export type NoticeKind = "success" | "error" | "info" | "download" | "undo" | "update" | "app";
type Tone = "ok" | "danger" | "accent";
type IconName = "check" | "alert" | "info" | "down" | "update" | "rise" | "undo";

export interface NoticeSpec {
  id: string;
  kind: NoticeKind;
  text: string;
  /** Quiet detail after the text, such as a count or a work's name. */
  q?: string;
  /** The notice's own action, a button at its end. */
  act?: string;
  /** A shortcut shown inside the action. */
  kbd?: string;
  /** Show a close button. */
  x?: boolean;
  /** What the docked icon's hover card says under the text, when the default does not fit. */
  hint?: string;
  /** Work still running: it never slips into the bell and its progress shows on the ring and the bar. */
  running?: boolean;
  /** 0-100 while running; null when the work cannot tell. */
  pct?: number | null;
  /** Stays docked for good: never slips into the bell and never makes room for others. */
  keep?: boolean;
  /** An undo's window in ms. */
  window?: number;
  /** When the notice was raised (ms since epoch); an undo's window counts from here. */
  since?: number;
}

export interface NoticeBellItem { id: string; kind: NoticeKind; text: string; q: string }

export interface NoticeStrings {
  more(count: number): string;
  undoHint(key: string): string;
  reopenHint: string;
  appHint: string;
  close: string;
}

export interface NoticeHostOptions {
  /** Covers the bar; notices, ghosts and flying copies live in it. Positioned, pointer-events none. */
  layer: HTMLElement;
  /** Where icons land; without one, a notice folds where it stands. */
  dock?: () => HTMLElement | null | undefined;
  bell?: () => HTMLElement | null | undefined;
  /** What the open notice must clear on its left (brand, back and forward). */
  left?: () => Iterable<Element>;
  /** Room kept free on both sides when there is no dock. */
  inset?: number;
  onAct(id: string): void;
  onClose(id: string): void;
  /** Notices that slipped into the bell; the page records them in Activity. */
  onBell(items: NoticeBellItem[]): void;
  strings: NoticeStrings;
}

export interface NoticeHost {
  /** Shows a new notice or brings an existing one up to date. quiet: straight into the dock, no flight. */
  sync(spec: NoticeSpec, opts?: { quiet?: boolean }): void;
  remove(id: string): void;
  has(id: string): boolean;
  refit(): void;
  destroy(): void;
}

// ---------- timing (ms). Unhurried on purpose: the eye should be able to follow the notice to where it goes ----------
const T = { pop: 220, unfurl: 280, textIn: 220, textOut: 160, fold: 260, wind: 120, fly: 440, back: 420, land: 340, slot: 300, absorb: 420 };
const MAX_DOCK = 3;
const MAX_WIDTH = 560;

interface KindSpec { ic: IconName; tone: Tone; hold: number; stay: number; ring?: boolean }
/** Tone, how long the notice holds, how long its icon stays docked before it slips into the bell (0: until handled). */
export const NOTICE_KINDS: Record<NoticeKind, KindSpec> = {
  success:  { ic: "check",  tone: "ok",     hold: 2600, stay: 6000 },
  error:    { ic: "alert",  tone: "danger", hold: 5000, stay: 0 },
  info:     { ic: "info",   tone: "accent", hold: 3200, stay: 8000 },
  download: { ic: "down",   tone: "ok",     hold: 2600, stay: 6000, ring: true },
  undo:     { ic: "undo",   tone: "accent", hold: 3600, stay: 0, ring: true },
  update:   { ic: "update", tone: "accent", hold: 2800, stay: 6000, ring: true },
  app:      { ic: "rise",   tone: "accent", hold: 4200, stay: 0 },
};

// ---------- icons: 24-unit paths, drawn with pathLength 1 so each status can draw itself in ----------
const ICONS: Record<IconName, string> = {
  check: '<path class="draw" pathLength="1" d="M4.5 12.5l5 5L19.5 6.5"/>',
  alert: '<path class="draw" pathLength="1" d="M12 3.4l9.2 16.1H2.8z"/><path class="bang" d="M12 9.6v4.4"/><path class="pt" d="M12 16.9v.3"/>',
  info: '<circle class="draw" pathLength="1" cx="12" cy="12" r="9.5"/><path class="stem" d="M12 11v6"/><path class="pt" d="M12 7.4v.4"/>',
  down: '<g class="bob"><path d="M12 3.5v11.5M7 10l5 5 5-5"/></g><path class="base" d="M4.5 20h15"/><path class="ok" pathLength="1" d="M4.5 12.5l5 5L19.5 6.5"/>',
  update: '<g class="whirl"><path d="M19.8 13.4a8 8 0 0 1-13.7 4.1"/><path d="M4.2 10.6a8 8 0 0 1 13.7-4.1"/><path d="M18.4 2.7v4h-4"/><path d="M5.6 21.3v-4h4"/></g>',
  rise: '<circle class="draw" pathLength="1" cx="12" cy="12" r="9.5"/><g class="rise"><path d="M12 16.6V7.8M8.4 11.4L12 7.8l3.6 3.6"/></g>',
  undo: '<g class="turn"><path d="M5.5 8.5h8.5a5.5 5.5 0 0 1 0 11H8"/><path d="M9 5L5.5 8.5 9 12"/></g>',
};
const RING = '<svg class="ep-nring" viewBox="0 0 24 24" aria-hidden="true"><circle class="tr" cx="12" cy="12" r="11.1"/><circle class="pg" cx="12" cy="12" r="11.1" pathLength="100"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function svg(markup: string): SVGSVGElement {
  const t = document.createElement("template");
  t.innerHTML = markup;
  return t.content.firstElementChild as SVGSVGElement;
}
const icon = (name: IconName) => svg(`<svg class="ep-nic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`);

// cubic-bezier as a function, to sample the flight path
function bez(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return (t: number) => {
    let u = t;
    for (let i = 0; i < 10; i++) {
      const e = ((ax * u + bx) * u + cx) * u - t, dd = (3 * ax * u + 2 * bx) * u + cx;
      if (Math.abs(e) < 1e-5 || !dd) break;
      u -= e / dd;
    }
    u = Math.max(0, Math.min(1, u));
    return ((ay * u + by) * u + cy) * u;
  };
}
const throwEase = bez(0.5, 0, 0.18, 1), suck = bez(0.55, 0, 0.85, 0.4);
const GHOSTS: Array<[number, number, number]> = [[16, 0.24, 0.86], [32, 0.15, 0.72], [48, 0.07, 0.58]];
const FLAGS = ["is-go", "is-cmp", "is-timed", "is-ping"];

interface Notice {
  id: string;
  seq: number;
  kind: NoticeKind;
  /** The kind the page last asked for; a finished download keeps its own kind while the page says success. */
  asked: NoticeKind;
  text: string;
  q: string;
  act: string;
  kbd: string;
  x: boolean;
  hint?: string;
  running: boolean;
  pct: number | null;
  keep: boolean;
  window: number;
  el: HTMLElement | null;
  chip: Chip | null;
  joining: boolean;
  leaving: boolean;
  paused: boolean;
  timer: number;
  left: number;
  t0: number;
  deadline: number | null;
  expired: boolean;
  done: boolean;
  badge: number;
  reopenOnLand: boolean;
  morphOnLand: boolean;
  gone: boolean;
  parked: boolean;
}

interface Chip { el: HTMLButtonElement; nc: HTMLElement; kind: NoticeKind; stack: Notice[]; pending: number; st: number; bye: boolean }

interface FlyOptions { from?: number; to: () => number; lift?: number; windup?: boolean; tone?: Tone; ghosts?: boolean; fade?: boolean; dur?: number; lands?: boolean }

const clampPct = (v: number) => Math.max(0, Math.min(100, v));

export function createNoticeHost(o: NoticeHostOptions): NoticeHost {
  const tb = o.layer;
  const dockEl = () => o.dock?.() ?? null;
  const bellEl = () => o.bell?.() ?? null;
  const RM = () => prefersReducedMotion();
  const all = new Map<string, Notice>();
  const chipOf = new WeakMap<Element, Chip>();
  let cur: Notice | null = null, seq = 0, dead = false;

  // ---------- timers and frames, all dropped on destroy ----------
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const t = window.setTimeout(() => { timers.delete(t); if (!dead) fn(); }, Math.max(0, ms));
    timers.add(t);
    return t;
  };
  const cancel = (t: number) => { if (t) { window.clearTimeout(t); timers.delete(t); } };
  const wait = (ms: number) => new Promise<void>((resolve) => { later(resolve, ms); });
  const frame = (cb: (now: number) => void) => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame((now) => { if (!dead) cb(now); });
    else later(() => cb(performance.now()), 16);
  };

  // ---------- animation: every call is a no-op where the platform has none; with reduced motion only fades run ----------
  function play(el: Element | null | undefined, kf: Keyframe[] | PropertyIndexedKeyframes, opts: number | KeyframeAnimationOptions): Animation | null {
    if (!el || typeof (el as HTMLElement).animate !== "function") return null;
    try { return (el as HTMLElement).animate(kf, opts); } catch { return null; }
  }
  const anim = (el: Element | null | undefined, kf: Keyframe[] | PropertyIndexedKeyframes, opts: number | KeyframeAnimationOptions) => (RM() ? null : play(el, kf, opts));
  const fadeIn = (el: Element | null | undefined) => play(el, { opacity: [0, 1] }, 150);
  const end = (a: Animation | null) => (a ? a.finished.then(() => {}, () => {}) : Promise.resolve());
  const animsOf = (el: Element) => (typeof el.getAnimations === "function" ? el.getAnimations() : []);
  const widthAnims = (el: Element) => animsOf(el).filter((a) => {
    const fx = a.effect as KeyframeEffect | null;
    return !!fx && typeof fx.getKeyframes === "function" && fx.getKeyframes().some((k) => "width" in k);
  });

  // ---------- geometry, in layer pixels ----------
  const sc = () => { const w = tb.offsetWidth; return w ? tb.getBoundingClientRect().width / w : 1; };
  const offOf = (el: Element | null) => (el ? parseFloat((el as HTMLElement).style.marginLeft) || 0 : 0);
  // the screen x a pill (or its flying circle) is centred on when untransformed: the layer's middle, plus its offset
  const center = (el: Element) => { const r = tb.getBoundingClientRect(); return r.left + r.width / 2 + offOf(el) * sc(); };
  const layoutW = (el: Element) => el.getBoundingClientRect().width / sc();
  const natural = (el: HTMLElement) => { const w = el.style.width; el.style.width = "auto"; const W = el.getBoundingClientRect().width / sc(); el.style.width = w; return W; };
  // while the pill grows or shrinks its words keep their final layout and the edge reveals them, so the ellipsis never
  // re-cuts the text frame by frame (the 40px of slack sits empty after the last item, so a growing count is not cut)
  const lockText = (body: HTMLElement, w = body.offsetWidth + 40) => { body.style.flex = "none"; body.style.width = `${w}px`; };
  const freeText = (body: HTMLElement) => { body.style.flex = ""; body.style.width = ""; };
  // a notice sent off before its unfurl even started must not open up in mid-air: drop the pending width animation
  const shownWidth = (el: HTMLElement) => { const w = el.offsetWidth; for (const a of widthAnims(el)) a.cancel(); return w; };
  // an open notice whose words change eases to its new width instead of jumping
  function refit(el: HTMLElement, w0: number) {
    const w1 = layoutW(el);
    if (Math.abs(w1 - w0) < 0.5) return;
    for (const a of widthAnims(el)) a.cancel();
    anim(el, [{ width: `${w0}px` }, { width: `${w1}px` }], { duration: 220, easing: "cubic-bezier(.3,.7,.2,1)" });
  }
  const bodyOf = (el: Element) => el.querySelector<HTMLElement>(".ep-notice__body");

  // ---------- state classes a notice and its docked circle share ----------
  const isLive = (n: Notice) => n.kind === "update" && n.running;
  function stateClasses(n: Notice): string[] {
    const k = NOTICE_KINDS[n.kind], c = [`kind-${n.kind}`, `tone-${k.tone}`];
    const ring = n.kind === "undo" ? !n.expired : n.kind === "download" ? n.running || n.done : n.kind === "update" ? n.running : false;
    if (ring) c.push("is-ring");
    if (n.running) c.push("is-prog");
    if (n.running && n.pct == null) c.push("is-indet");
    if (n.kind === "download" && n.done) c.push("is-fin");
    if (isLive(n)) c.push("is-run");
    return c;
  }
  function restate(el: Element, base: string, n: Notice) {
    const kept = [...el.classList].filter((c) => FLAGS.includes(c));
    el.setAttribute("class", [base, ...stateClasses(n), ...kept].join(" "));
  }

  function progressOf(n: Notice): number | null {
    if (n.kind === "undo") return n.expired || n.deadline == null ? 0 : clampPct(((n.deadline - Date.now()) / n.window) * 100);
    if (n.kind === "download") return n.done ? 100 : n.running ? n.pct : null;
    if (n.kind === "update") return n.running ? n.pct : null;
    return null;
  }
  function setProgress(host: Element, pct: number | null) {
    const pg = host.querySelector<SVGElement>(".ep-nring .pg");
    if (pg) pg.style.strokeDashoffset = pct == null ? "" : String(100 - pct);
    const bar = host.querySelector<HTMLElement>(".ep-notice__cd i");
    if (bar) bar.style.transform = pct == null ? "" : `scaleX(${pct / 100})`;
  }

  // ---------- the notice's words ----------
  const sigOf = (n: Notice) => [n.text, n.q, n.act, n.kbd, n.x ? 1 : 0].join("\u0000");
  function fillBody(n: Notice, body: HTMLElement) {
    body.dataset.sig = sigOf(n);
    const tx = document.createElement("span");
    tx.className = "ep-notice__tx";
    tx.textContent = n.text;
    if (n.q) {
      const q = document.createElement("span");
      q.className = "ep-notice__q";
      q.textContent = ` · ${n.q}`;
      tx.append(q);
    }
    const parts: HTMLElement[] = [tx];
    if (n.act) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ep-notice__act";
      b.dataset.act = "";
      b.append(n.act);
      if (n.kbd) { const k = document.createElement("kbd"); k.textContent = n.kbd; b.append(k); }
      if (n.kind === "undo" && n.expired) b.disabled = true;
      parts.push(b);
    }
    if (n.x) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ep-notice__x";
      b.dataset.x = "";
      b.setAttribute("aria-label", o.strings.close);
      b.append(svg(CLOSE));
      parts.push(b);
    }
    body.replaceChildren(...parts);
    body.classList.toggle("has-ctl", Boolean(n.act || n.x));
  }
  function hintOf(n: Notice) {
    if (n.hint != null) return n.hint;
    if (n.kind === "undo" && !n.expired) return [n.q, o.strings.undoHint(n.kbd)].filter(Boolean).join(" · ");
    return n.q || (n.kind === "error" ? o.strings.reopenHint : n.kind === "app" ? o.strings.appHint : "");
  }
  function paint(n: Notice) {
    const pct = progressOf(n), el = n.el;
    if (el) {
      const body = bodyOf(el);
      if (body && body.dataset.sig !== sigOf(n)) {
        const open = el.style.width === "auto" && !el.classList.contains("is-cmp") && !n.leaving, w0 = open ? layoutW(el) : 0;
        fillBody(n, body);
        if (open) { refit(el, w0); fitRoom(); }
      }
      setProgress(el, pct);
      el.classList.toggle("is-timed", n.kind === "undo" && !n.expired);
    }
    const chip = n.chip;
    if (chip && !n.joining && newest(chip) === n) {
      const more = chip.stack.length - 1, m = hintOf(n), extra = more ? o.strings.more(more) : "";
      const card = chip.el.querySelector(".ep-nfly");
      const b = card?.querySelector("b"), mEl = card?.querySelector(".m");
      if (b) b.textContent = n.text;
      if (mEl) mEl.textContent = [m, extra].filter(Boolean).join(" · ");
      chip.el.setAttribute("aria-label", [n.text, m, extra].filter(Boolean).join(" · "));
      setProgress(chip.nc, pct);
    }
  }

  // screen readers hear each notice once, as it arrives; errors interrupt
  const politeLive = document.createElement("span"), alertLive = document.createElement("span");
  politeLive.className = alertLive.className = "ep-nsr";
  politeLive.setAttribute("aria-live", "polite");
  alertLive.setAttribute("aria-live", "assertive");
  tb.append(politeLive, alertLive);
  function announce(n: Notice) {
    const region = n.kind === "error" ? alertLive : politeLive;
    region.textContent = "";
    later(() => { region.textContent = [n.text, n.q].filter(Boolean).join(" · "); }, 30);
  }

  // ---------- the open notice ----------
  function mkPill(n: Notice): HTMLElement {
    const el = document.createElement("div");
    el.className = "ep-notice";
    restate(el, "ep-notice", n);
    el.dataset.noWindowDrag = "";
    el.dataset.noticeId = n.id;
    const body = document.createElement("span");
    body.className = "ep-notice__body";
    fillBody(n, body);
    const cd = document.createElement("span");
    cd.className = "ep-notice__cd";
    cd.append(document.createElement("i"));
    el.append(svg(RING), icon(NOTICE_KINDS[n.kind].ic), body, cd);
    el.addEventListener("mouseenter", () => pause(n));
    el.addEventListener("mouseleave", () => resume(n));
    el.addEventListener("focusin", () => pause(n));
    el.addEventListener("focusout", (e) => { if (!el.contains(e.relatedTarget as Node | null)) resume(n); });
    el.addEventListener("click", (e) => {
      const t = e.target as Element | null;
      if (t?.closest("[data-act]")) { if (n.el === el) o.onAct(n.id); }
      else if (t?.closest("[data-x]")) close(n);
    });
    tb.append(el);
    n.el = el;
    paint(n);
    el.style.marginLeft = `${place(el)}px`;
    return el;
  }

  // the middle holds one notice: a newcomer sends the current one off, and pops in once the last one has left
  async function take(n: Notice, from?: number) {
    const prev = cur;
    cur = n;
    if (prev && prev !== n) {
      const folded = toDock(prev);
      if (from == null && !RM()) { await folded; await wait(T.wind + 40); }
    }
    if (cur !== n || dead) return;
    await arrive(n, from);
  }

  async function arrive(n: Notice, from?: number) {
    n.leaving = false;
    n.parked = false;
    const el = mkPill(n), W = natural(el), body = bodyOf(el)!;
    announce(n);
    if (from == null) el.classList.add("is-go"); // back from the dock, the icon is already there
    if (RM()) { el.style.width = "auto"; fadeIn(el); fitRoom(); hold(n); return; }
    if (from != null) { // back from the dock: fly from the icon to the middle, then open
      el.classList.add("is-cmp");
      body.style.opacity = "0";
      await fly(el, { from: (from - center(el)) / sc(), to: () => 0, lift: 7, windup: false, ghosts: false, dur: T.back });
      if (n.el !== el) return;
      el.style.transform = "";
      el.classList.remove("is-cmp");
    } else {
      anim(el, [{ opacity: 0, transform: "scale(0.4)", filter: "blur(4px)" }, { opacity: 1, transform: "scale(1)", filter: "blur(0)" }], { duration: T.pop, easing: "cubic-bezier(.2,.7,.3,1)" });
      anim(el, [
        { boxShadow: "var(--ep-notice-rim), 0 0 0 0 transparent" },
        { boxShadow: "var(--ep-notice-rim), 0 0 22px 2px var(--ep-n-glow)", offset: 0.35 },
        { boxShadow: "var(--ep-notice-rim), 0 0 0 0 transparent" },
      ], { duration: 900, easing: "ease-out" });
    }
    if (n.el !== el || cur !== n) return;
    // the unfurl rides the pop's clock: it starts while the circle still settles, so the two read as one motion
    el.style.width = "auto";
    lockText(body);
    el.style.width = "24px";
    const lag = from == null ? T.pop * 0.4 : 0, U = T.unfurl + Math.min(120, W * 0.2); // a long notice opens a little slower
    const grow = anim(el, [{ width: "24px" }, { width: `${W}px` }], { duration: U, delay: lag, easing: "cubic-bezier(.35,0,.15,1)", fill: "backwards" });
    el.style.width = `${W}px`;
    body.style.opacity = "";
    anim(body, [{ opacity: 0, filter: "blur(5px)", transform: "translateX(-8px)" }, { opacity: 1, filter: "blur(0)", transform: "none" }], { duration: T.textIn, delay: lag + 110, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" });
    await end(grow); // the animation's own end: a timer can fire a frame early and cut the last pixels
    if (n.el === el && !n.leaving) { el.style.width = "auto"; freeText(body); refit(el, W); fitRoom(); }
    if (cur === n) hold(n);
  }

  // ---------- hold, with pause on hover or focus ----------
  function hold(n: Notice, ms?: number) {
    if (cur !== n) return;
    cancel(n.timer);
    n.left = ms ?? (n.kind === "download" && n.done ? 2200 : NOTICE_KINDS[n.kind].hold);
    n.t0 = Date.now();
    if (!n.paused) n.timer = later(() => { void toDock(n); }, n.left);
  }
  // a circle flying back under a resting pointer is not a hover: only the open notice pauses
  function pause(n: Notice) {
    if (cur !== n || n.paused || !n.el || n.el.classList.contains("is-cmp")) return;
    n.paused = true;
    cancel(n.timer);
    n.left -= Date.now() - n.t0;
  }
  function resume(n: Notice) {
    if (!n.paused) return;
    n.paused = false;
    if (cur !== n) return;
    n.t0 = Date.now();
    n.left = Math.max(n.left, 1200);
    n.timer = later(() => { void toDock(n); }, n.left);
  }

  // ---------- fold, fly, land ----------
  async function foldUp(n: Notice, el: HTMLElement) {
    const body = bodyOf(el)!, w = shownWidth(el);
    el.style.width = `${w}px`;
    lockText(body); // pin the pill first: the text's slack must not widen it
    anim(body, [{ opacity: 1, filter: "blur(0)" }, { opacity: 0, filter: "blur(4px)", transform: "translateX(-6px)" }], { duration: T.textOut, easing: "ease-in", fill: "forwards" });
    anim(el, [{ width: `${w}px` }, { width: "24px" }], { duration: T.fold, delay: 50, easing: "cubic-bezier(.5,0,.2,1)", fill: "backwards" });
    el.style.width = "24px";
    await wait(T.fold + 30);
    el.classList.add("is-cmp");
  }

  /** Resolves once the notice has folded, so the next one can pop in. */
  function toDock(n: Notice): Promise<void> {
    cancel(n.timer);
    if (cur === n) cur = null;
    if (n.leaving) return Promise.resolve();
    n.leaving = true;
    let folded!: () => void;
    const p = new Promise<void>((resolve) => { folded = resolve; });
    void (async () => {
      const el = n.el;
      if (!el) { folded(); settle(n); return; } // sent off before it appeared: its icon just shows up
      if (n.kind === "undo" && n.expired) { folded(); void vanishToBell(n); return; }
      const dock = dockEl();
      if (!dock) { // no dock: it folds into its circle where it stands and fades
        if (RM()) { folded(); n.el = null; el.remove(); park(n); return; }
        await foldUp(n, el);
        folded();
        await end(anim(el, [{ opacity: 1, transform: "none", filter: "blur(0)" }, { opacity: 0, transform: "scale(0.6)", filter: "blur(3px)" }], { duration: 260, easing: "ease-in", fill: "forwards" }));
        el.remove();
        if (n.el === el) n.el = null;
        park(n);
        return;
      }
      const chip = slot(n);
      if (RM()) {
        folded();
        n.el = null;
        el.remove();
        const joins = n.joining;
        touchdown(n, true);
        if (!joins) evict(n);
        return;
      }
      await foldUp(n, el);
      folded();
      // the slot opens while the circle is in the air and is fully open well before it lands; if the dock is full, the
      // oldest passing icon makes room now, so nothing slides once the new one has touched down. Joining a stack of its
      // kind, nothing opens: it flies onto the icon already there
      if (!n.joining) {
        anim(chip.el, [{ width: "0px" }, { width: "24px" }], { duration: T.slot, delay: T.wind, easing: "cubic-bezier(.3,.7,.2,1)", fill: "backwards" });
        chip.el.style.width = "24px";
        evict(n);
      }
      // aim at the slot's centre on every frame: older icons that leave meanwhile move it, and the flight follows
      await fly(el, { to: () => (chip.el.getBoundingClientRect().right - center(el)) / sc() - 12, tone: NOTICE_KINDS[n.kind].tone, lands: true });
      el.remove();
      if (n.el === el) n.el = null;
      touchdown(n);
      if (n.chip && n.morphOnLand) { n.morphOnLand = false; morphDocked(n); }
      if (n.chip && n.reopenOnLand) { n.reopenOnLand = false; later(() => reopen(n), T.land); }
    })();
    return p;
  }

  // its icon shows up in the dock without a flight (or, with no dock, it rests out of sight)
  function settle(n: Notice) {
    if (n.gone) return;
    if (n.kind === "undo" && n.expired) { toBell([n]); return; }
    if (!dockEl()) { park(n); return; }
    slot(n);
    const joins = n.joining;
    touchdown(n, true);
    if (!joins) evict(n);
  }
  // no dock: a finished notice goes to Activity at once; one still needed waits out of sight until it changes
  function park(n: Notice) {
    if (n.gone) return;
    if (passes(n)) toBell([n]);
    else n.parked = true;
  }

  // one flight, drawn frame by frame. to() is read again each frame, so a landing spot that moves is followed smoothly.
  // The wind-up squashes back first; on the way the circle stretches along its path; three ghosts replay it late
  const landings: number[] = [];
  function fly(el: HTMLElement, { from = 0, to, lift = 9, windup = true, tone, ghosts = true, fade = false, dur = T.fly, lands = false }: FlyOptions): Promise<void> {
    return new Promise((done) => {
      const W = windup ? T.wind : 0, F = dur, t0 = performance.now(), path: number[][] = [], x0 = from - (windup ? 6 : 0);
      if (lands) landings.push(t0 + W + F);
      const gs = ghosts ? GHOSTS.map(([lag, a, s]) => {
        const g = document.createElement("div");
        g.className = `ep-ngh tone-${tone ?? "accent"}`;
        g.style.marginLeft = el.style.marginLeft;
        g.style.opacity = "0";
        tb.append(g);
        return { g, lag, a, s };
      }) : [];
      const tf = (x: number, y: number, sx: number, sy: number) => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      const finish = () => { for (const g of gs) g.g.remove(); done(); };
      const step = (now: number) => {
        if (dead) { finish(); return; }
        const e = now - t0;
        let x: number, y = 0, sx = 1, sy = 1, t = 0;
        if (e < W) { // wind-up: lean back and squash, then let go
          const u = e / W, k = u < 0.55 ? Math.sin(((u / 0.55) * Math.PI) / 2) : 1, rel = u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45;
          x = from - 6 * k;
          sx = 1 - 0.14 * k * rel;
          sy = 1 + 0.08 * k * rel;
        } else {
          t = Math.min(1, (e - W) / F);
          const p = throwEase(t), s = Math.sin(Math.PI * t);
          x = x0 + (to() - x0) * p;
          y = lift * Math.sin(Math.PI * p);
          sx = 1 + 0.2 * s;
          sy = 1 - 0.1 * s;
        }
        el.style.transform = tf(x, y, sx, sy);
        if (fade) el.style.opacity = String(t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1);
        path.push([e, x, y, sx, sy]);
        for (const g of gs) {
          const at = e - g.lag;
          if (at < W) continue;
          let i = path.length - 1;
          while (i > 0 && path[i][0] > at) i--;
          const [, gx, gy, gsx, gsy] = path[i], gt = (at - W) / F;
          g.g.style.transform = tf(gx, gy, gsx * g.s, gsy * g.s);
          g.g.style.opacity = String(gt < 0.12 ? (gt / 0.12) * g.a : gt > 0.8 ? Math.max(0, 1 - (gt - 0.8) / 0.12) * g.a : g.a);
        }
        if (e < W + F) frame(step);
        else finish();
      };
      step(t0); // place it on this frame, before the first paint
    });
  }
  // the dock never reflows under a landing: a gap closes only when no icon touches down during its slide
  function quietIn(len: number) {
    const now = performance.now(), g = T.land + 80;
    let at = now;
    for (const L of landings.filter((v) => v + g > now).sort((a, b) => a - b)) if (at < L + g && at + len > L) at = L + g;
    return at - now;
  }
  // touchdown: a soft squash kept inside its own 24px; the neighbour on its right gives a little
  function land(chip: Chip) {
    anim(chip.nc, [{ transform: "scale(1.1, 0.86)" }, { transform: "scale(0.95, 1.05)", offset: 0.42 }, { transform: "scale(1.02, 0.985)", offset: 0.74 }, { transform: "none" }], { duration: T.land, easing: "cubic-bezier(.3,.7,.4,1)" });
    ping(chip.nc);
    let next = chip.el.nextElementSibling;
    while (next && next.classList.contains("is-bye")) next = next.nextElementSibling;
    const nc = next ? chipOf.get(next)?.nc : null;
    if (nc) anim(nc, [{ transform: "none" }, { transform: "translateX(2.5px) scale(0.97, 1.02)", offset: 0.3 }, { transform: "translateX(-0.5px)", offset: 0.7 }, { transform: "none" }], { duration: T.land + 60, delay: 16, easing: "cubic-bezier(.3,.6,.4,1)" });
  }
  const ping = (nc: HTMLElement) => { nc.classList.remove("is-ping"); void nc.offsetWidth; nc.classList.add("is-ping"); };

  // ---------- the dock: one icon per kind. More of the same kind join it, stack under it and count on its shoulder ----------
  const newest = (chip: Chip): Notice | undefined => chip.stack[chip.stack.length - 1];
  const chips = (): Chip[] => {
    const dock = dockEl();
    if (!dock) return [];
    return [...dock.children].map((c) => chipOf.get(c)).filter((c): c is Chip => Boolean(c));
  };
  function slot(n: Notice): Chip {
    const same = chips().find((c) => !c.bye && c.kind === n.kind);
    if (same) { same.pending++; n.chip = same; n.joining = true; return same; } // it flies onto the icon already there
    const el = document.createElement("button");
    el.type = "button";
    el.className = "ep-nchip is-wait";
    el.style.width = "0px";
    const nc = document.createElement("span");
    nc.className = "ep-nc";
    nc.append(svg(RING), icon(NOTICE_KINDS[n.kind].ic));
    const card = document.createElement("span");
    card.className = "ep-nfly";
    card.setAttribute("aria-hidden", "true");
    card.append(document.createElement("b"), Object.assign(document.createElement("span"), { className: "m" }));
    el.append(nc, card);
    const chip: Chip = { el, nc, kind: n.kind, stack: [n], pending: 0, st: 0, bye: false };
    chipOf.set(el, chip);
    el.addEventListener("click", () => { const t = newest(chip); if (t && !chip.bye) reopen(t); });
    dockEl()?.prepend(el);
    n.chip = chip;
    dress(chip);
    fitRoom();
    return chip;
  }
  // a newcomer of a kind already there joins its stack and the count pops
  function touchdown(n: Notice, quiet = false) {
    const chip = n.chip;
    if (!chip) return;
    if (n.joining) { n.joining = false; chip.pending--; chip.stack.push(n); }
    if (chip.el.style.width === "0px") {
      chip.el.style.width = "24px";
      anim(chip.el, [{ width: "0px" }, { width: "24px" }], { duration: T.slot, easing: "cubic-bezier(.3,.7,.2,1)" });
    }
    chip.el.classList.remove("is-wait");
    dress(chip);
    if (quiet || RM()) fadeIn(chip.nc);
    else land(chip);
    if (n.gone) { n.chip = null; leave(chip, n); return; } // closed while in the air
    if (n.kind === "undo" && n.expired) { later(() => { void absorb(chip, n); }, T.land + 200); return; } // its window closed in the air
    restClock(chip);
  }
  // the icon wears the newest notice of its stack; the count says how many wait under it
  function dress(chip: Chip) {
    const n = newest(chip);
    if (!n) return;
    restate(chip.nc, "ep-nc", n);
    chip.el.classList.toggle("is-error", n.kind === "error");
    const k = chip.stack.length, txt = k > 1 ? String(k) : n.badge ? String(n.badge) : "";
    let b = chip.nc.querySelector<HTMLElement>(".ep-nbdg:not(.is-out)");
    if (!txt) {
      if (b) {
        const bb = b;
        bb.classList.add("is-out");
        const a = anim(bb, { transform: ["scale(1)", "scale(0)"], opacity: [1, 0] }, { duration: 160, easing: "ease-in" });
        if (a) void end(a).then(() => bb.remove());
        else bb.remove();
      }
    } else if (!b || b.textContent !== txt) {
      if (!b) { b = document.createElement("i"); b.className = "ep-nbdg"; chip.nc.append(b); }
      b.textContent = txt;
      b.classList.remove("is-pop");
      void b.offsetWidth;
      b.classList.add("is-pop");
    }
    paint(n);
  }
  // errors, running work, open undo windows and kept notices wait for the user; the rest may pass into the bell
  const passes = (n: Notice) => n.kind !== "error" && !n.keep && !n.running && !(n.kind === "undo" && !n.expired);
  // how long a docked icon waits before it slips into the bell: its stack goes together, timed from the latest landing
  function restClock(chip: Chip) {
    cancel(chip.st);
    const n = newest(chip);
    if (!n) return;
    const stay = NOTICE_KINDS[n.kind].stay;
    if (stay && chip.stack.every((m) => !m.keep && !m.running)) chip.st = later(() => { void absorb(chip); }, stay);
  }
  // too many waiting: the oldest passing icon slips into the bell
  function evict(n: Notice) {
    const live = chips().filter((c) => !c.bye);
    if (live.length <= MAX_DOCK) return;
    const passing = (c: Chip) => c !== n.chip && !c.pending && c.stack.length > 0 && c.stack.every(passes);
    const old = live.filter(passing).sort((a, b) => newest(a)!.seq - newest(b)!.seq)[0];
    if (old) void absorb(old);
  }
  // gaps close one at a time, and only when no icon touches down during the slide
  let closing: Promise<void> = Promise.resolve();
  function closeSlot(chip: Chip) {
    chip.bye = true;
    chip.el.classList.add("is-bye", "is-wait");
    chip.el.disabled = true;
    cancel(chip.st);
    if (RM()) { chip.el.remove(); fitRoom(); return; }
    closing = closing.then(async () => {
      for (let w; (w = quietIn(T.slot)) > 0;) await wait(w);
      // the negative margin takes the dock's 5px gap along, so nothing hops when the empty slot is removed
      await end(anim(chip.el, [{ width: "24px", marginLeft: "0px" }, { width: "0px", marginLeft: "-5px" }], { duration: T.slot, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }));
      chip.el.remove();
      fitRoom();
    });
  }
  // one notice leaves its stack (it reopens, closes or its undo ran out); the last one out closes the slot
  function leave(chip: Chip, n: Notice) {
    chip.stack = chip.stack.filter((m) => m !== n);
    if (!chip.stack.length && !chip.pending) closeSlot(chip);
    else { dress(chip); restClock(chip); }
  }
  // into the bell: the icon hops over sync and is pulled into the bell, which rings once and lights its dot. A whole
  // stack goes as one icon, count and all; a single notice leaving a stack goes as a copy and the count drops
  async function absorb(chip: Chip, only?: Notice) {
    if (!chip || chip.bye) return;
    const whole = !only || (chip.stack.length === 1 && chip.stack[0] === only && !chip.pending);
    if (whole && chip.pending) return; // one is still flying in: its landing restarts the clock
    const going = whole ? [...chip.stack] : [only!];
    for (const m of going) { m.chip = null; all.delete(m.id); }
    const nc = chip.nc, r = nc.getBoundingClientRect(), tr = tb.getBoundingClientRect(), bell = bellEl(), b = bell ? bell.getBoundingClientRect() : r;
    const cl = nc.cloneNode(true) as HTMLElement;
    cl.classList.add("ep-ncl");
    cl.classList.remove("is-ping", "is-go");
    if (!whole) { restate(cl, "ep-nc ep-ncl", only!); cl.querySelector(".ep-nbdg")?.remove(); }
    if (whole) { chip.stack = []; closeSlot(chip); }
    else leave(chip, only!);
    if (RM()) { toBell(going); return; }
    const k = sc();
    cl.style.left = `${(r.left - tr.left) / k}px`;
    cl.style.top = `${(r.top - tr.top) / k}px`;
    tb.append(cl);
    const dx = (b.left + b.width / 2 - r.left) / k - 12, N = 16, f: Keyframe[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, p = suck(t);
      f.push({
        offset: t,
        transform: `translate(${(dx * p).toFixed(2)}px, ${(-7 * Math.sin(Math.PI * Math.min(1, p * 1.25))).toFixed(2)}px) scale(${(1 - 0.72 * p).toFixed(3)})`,
        opacity: t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3,
        filter: `blur(${(p * 1.5).toFixed(2)}px)`,
      });
    }
    await end(anim(cl, f, { duration: T.absorb, easing: "linear" }));
    cl.remove();
    toBell(going);
  }
  function toBell(list: Notice[]) {
    for (const m of list) all.delete(m.id);
    const items = list.filter((m) => !m.gone).map((m) => ({ id: m.id, kind: m.kind, text: m.text, q: m.q }));
    if (dead || !items.length) return;
    o.onBell(items);
    lightBell();
  }
  // the bell rings once; its dot (drawn by the title bar once Activity has news) pops in
  function lightBell() {
    const bell = bellEl();
    if (!bell || RM()) return;
    const turn = (deg: number, offset?: number): Keyframe => ({ transform: `rotate(${deg}deg)`, transformOrigin: "50% 18%", ...(offset == null ? {} : { offset }) });
    anim(bell.querySelector("svg"), [turn(0), turn(16, 0.18), turn(-12, 0.4), turn(7, 0.62), turn(-3, 0.82), turn(0)], { duration: 420, easing: "cubic-bezier(.3,.6,.3,1)" });
    frame(() => frame(() => {
      anim(bell.querySelector("[data-pip]"), [{ transform: "scale(0)" }, { transform: "scale(1.6)", offset: 0.5 }, { transform: "scale(1)" }], { duration: 320, easing: "cubic-bezier(.3,1.8,.5,1)" });
    }));
  }
  // an undo that ran out while open: it folds where it is and drops into the bell
  async function vanishToBell(n: Notice) {
    const el = n.el;
    n.el = null;
    all.delete(n.id);
    if (el && !RM()) {
      await foldUp(n, el);
      const bell = bellEl();
      if (bell) {
        const b = bell.getBoundingClientRect(), dx = (b.left + b.width / 2 - center(el)) / sc();
        await fly(el, { to: () => dx, tone: NOTICE_KINDS[n.kind].tone, fade: true });
      } else {
        await end(anim(el, { opacity: [1, 0], transform: ["none", "scale(0.6)"] }, { duration: 260, easing: "ease-in", fill: "forwards" }));
      }
    }
    el?.remove();
    toBell([n]);
  }

  // ---------- room: the open notice never reaches the brand on its left or the dock on its right ----------
  // the free span counts slots still opening or closing as full, so the notice has made room before an icon arrives.
  // It stays centred while it fits; in a narrow window with a full dock it moves left, and only then ellipsizes
  function span() {
    const t = tb.getBoundingClientRect(), k = sc(), x = (px: number) => (px - t.left) / k, W = tb.offsetWidth, inset = o.inset ?? 0;
    let L = 0;
    for (const e of o.left?.() ?? []) L = Math.max(L, x(e.getBoundingClientRect().right));
    const dock = dockEl();
    let R: number;
    // a dock with no box (display: none) has no edge to stop at: the notice keeps the bar's own inset
    if (dock?.getClientRects().length) { const n = chips().length; R = x(dock.getBoundingClientRect().right) - (n ? n * 29 - 5 : 0); }
    else { R = W - inset; L = Math.max(L, inset); }
    return { L: L + 16, R: R - 16, mid: W / 2 };
  }
  // the widest it may get, and how far its centre sits from the middle at its natural width
  function place(el: HTMLElement) {
    if (!tb.offsetWidth) return 0; // not laid out (hidden, or a test without layout)
    const { L, R, mid } = span();
    el.style.maxWidth = `${Math.max(24, Math.min(MAX_WIDTH, R - L))}px`;
    const w = natural(el), x = Math.max(L + w / 2, Math.min(mid, R - w / 2));
    return (R - L < w ? (L + R) / 2 : x) - mid;
  }
  function shift(el: HTMLElement, off: number) {
    const o0 = offOf(el);
    if (Math.abs(o0 - off) < 0.5) return;
    el.style.marginLeft = `${off}px`;
    anim(el, [{ marginLeft: `${o0}px` }, { marginLeft: `${off}px` }], { duration: 220, easing: "cubic-bezier(.3,.7,.2,1)" });
  }
  // an open notice re-fits when the dock or its own words change; one still unfurling re-fits when the unfurl ends
  function fitRoom() {
    if (dead) return;
    for (const el of tb.querySelectorAll<HTMLElement>(".ep-notice:not(.is-cmp)")) {
      if (el.style.width !== "auto") continue;
      const w0 = layoutW(el), m0 = el.style.maxWidth, off = place(el);
      if (el.style.maxWidth !== m0) refit(el, w0);
      shift(el, off);
    }
  }
  const onResize = () => fitRoom();
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(onResize) : null;
  ro?.observe(tb);
  // Opening a detail view can widen the breadcrumb without resizing the window.
  for (const element of o.left?.() ?? []) ro?.observe(element);
  window.addEventListener("resize", onResize);

  // ---------- reopen, close ----------
  function reopen(n: Notice) {
    const chip = n.chip;
    if (!chip || chip.bye || n.joining) return;
    n.badge = 0;
    const r = chip.el.getBoundingClientRect(), x = r.left + r.width / 2;
    n.chip = null;
    leave(chip, n);
    void take(n, x);
  }
  // the close button: the notice fades where it is and the page forgets it
  function close(n: Notice) {
    const el = n.el;
    if (!el || n.leaving) return;
    cancel(n.timer);
    n.el = null;
    all.delete(n.id);
    if (cur === n) cur = null;
    vanish(el);
    o.onClose(n.id);
  }
  function vanish(el: HTMLElement) {
    const a = RM() ? null : anim(el, [{ opacity: 1, transform: "none", filter: "blur(0)" }, { opacity: 0, transform: "scale(0.9)", filter: "blur(4px)" }], { duration: 180, easing: "ease-in", fill: "forwards" });
    if (a) void end(a).then(() => el.remove());
    else el.remove();
  }

  // ---------- changes: a notice can change its mind in place ----------
  function assign(n: Notice, spec: NoticeSpec) {
    n.asked = spec.kind;
    n.text = spec.text;
    n.q = spec.q ?? "";
    n.act = spec.act ?? "";
    n.kbd = spec.kbd ?? "";
    n.x = Boolean(spec.x);
    n.hint = spec.hint;
    n.running = Boolean(spec.running);
    n.pct = spec.running && spec.pct != null ? clampPct(spec.pct) : null;
    n.keep = Boolean(spec.keep);
    if (spec.window) n.window = spec.window;
    if (n.running) n.done = false;
  }
  // words swap, the width follows, the icon spins into the new one and the tone slides
  async function morph(n: Notice, spec: NoticeSpec) {
    assign(n, spec);
    n.kind = spec.kind;
    n.done = n.kind === "download" && !n.running;
    if (n.kind === "undo") { n.expired = false; n.deadline = (spec.since ?? Date.now()) + n.window; startClock(); }
    else n.deadline = null;
    const el = n.el;
    if (!el) {
      if (n.parked) { void take(n); return; }
      if (n.chip && !n.joining) morphDocked(n);
      else if (n.chip) n.morphOnLand = true;
      return;
    }
    if (n.leaving) { n.morphOnLand = true; restate(el, "ep-notice", n); return; } // in the air: the icon changes once it lands
    const body = bodyOf(el)!;
    await end(anim(body, [{ opacity: 1 }, { opacity: 0, filter: "blur(3px)" }], { duration: 110, easing: "ease-in", fill: "forwards" }));
    if (n.el !== el || n.leaving) return;
    const w0 = el.offsetWidth;
    el.setAttribute("class", ["ep-notice", ...stateClasses(n), "is-go"].join(" "));
    fillBody(n, body);
    const neo = icon(NOTICE_KINDS[n.kind].ic);
    neo.classList.add("is-swap");
    el.querySelector(".ep-nic")?.replaceWith(neo);
    const w1 = natural(el);
    el.style.width = "auto";
    anim(el, [{ width: `${w0}px` }, { width: `${w1}px` }], { duration: 200, easing: "cubic-bezier(.3,.7,.2,1)" });
    fitRoom();
    for (const a of animsOf(body)) a.cancel();
    anim(body, [{ opacity: 0, filter: "blur(3px)", transform: "translateX(-6px)" }, { opacity: 1, filter: "blur(0)", transform: "none" }], { duration: 180, easing: "ease-out" });
    paint(n);
    announce(n);
    if (cur === n) hold(n);
  }
  // docked: alone, its icon turns into the new one in place; in a stack (or with its new kind already docked) it moves
  // over. Something that now needs the user comes back to the middle
  function morphDocked(n: Notice) {
    const c = n.chip;
    if (!c) return;
    if (c.stack.length > 1 || chips().some((x) => x !== c && !x.bye && x.kind === n.kind)) {
      leave(c, n);
      n.chip = null;
      slot(n);
      touchdown(n, true);
    } else {
      c.kind = n.kind;
      swapChip(n);
      restClock(c);
    }
    if (n.kind === "error" || n.kind === "app") later(() => reopen(n), T.land);
  }
  function swapChip(n: Notice) {
    const chip = n.chip!;
    chip.nc.setAttribute("class", ["ep-nc", ...stateClasses(n), "is-go"].join(" "));
    chip.el.classList.toggle("is-error", n.kind === "error");
    const neo = icon(NOTICE_KINDS[n.kind].ic);
    neo.classList.add("is-swap");
    chip.nc.querySelector(".ep-nic")?.replaceWith(neo);
    ping(chip.nc);
    paint(n);
  }

  // ---------- running work ----------
  function rewordOpen(n: Notice, holdMs: number) {
    const el = n.el;
    if (!el || n.leaving) return;
    const body = bodyOf(el)!, w0 = el.offsetWidth;
    fillBody(n, body);
    const w1 = natural(el);
    el.style.width = "auto";
    anim(el, [{ width: `${w0}px` }, { width: `${w1}px` }], { duration: 200, easing: "cubic-bezier(.3,.7,.2,1)" });
    fitRoom();
    if (cur === n) hold(n, holdMs);
  }
  // a download that finishes: the arrow drops, a check draws in its place and the ring closes
  function finishDownload(n: Notice, spec: NoticeSpec) {
    assign(n, spec);
    n.kind = "download";
    n.running = false;
    n.pct = null;
    n.done = true;
    if (n.el) { restate(n.el, "ep-notice", n); rewordOpen(n, 2200); }
    const c = n.chip;
    if (c && !n.joining) {
      dress(c);
      if (newest(c) === n) later(() => ping(c.nc), 300);
      restClock(c);
    }
    if (n.parked) { void take(n); return; }
    paint(n);
  }
  // the library update: the arrows coast to rest and the ring goes; the icon stays docked
  function finishUpdate(n: Notice, spec: NoticeSpec) {
    assign(n, spec);
    n.kind = "update";
    n.running = false;
    n.pct = null;
    n.done = true;
    for (const host of [n.el, n.chip && !n.joining ? n.chip.nc : null]) {
      if (!host) continue;
      coast(host);
      host.classList.remove("is-prog", "is-ring", "is-indet");
    }
    if (n.el) { n.el.classList.remove("is-timed"); rewordOpen(n, 2600); }
    const c = n.chip;
    if (c && !n.joining) { later(() => ping(c.nc), 300); dress(c); restClock(c); }
    if (n.parked) { void take(n); return; }
    paint(n);
  }
  // the turning arrows coast to rest on a half turn (the icon looks the same every 180deg) instead of snapping back
  function coast(host: Element) {
    const g = host.querySelector(".whirl");
    if (!g || !host.classList.contains("is-run")) return;
    const per = 1100;
    const a = animsOf(g).find((x) => (x as CSSAnimation).animationName === "ep-n-whirl");
    const time = a?.currentTime;
    const deg = typeof time === "number" ? ((time % per) / per) * 360 : 0;
    host.classList.remove("is-run");
    const to = Math.ceil((deg + 60) / 180) * 180, speed = 360 / per;
    anim(g, [{ transform: `rotate(${deg}deg)` }, { transform: `rotate(${to}deg)` }], { duration: (2 * (to - deg)) / speed, easing: "cubic-bezier(.33,.67,.67,1)" });
  }
  // progress from running work: the words, the bar and the ring follow without moving the notice
  function refresh(n: Notice, spec: NoticeSpec) {
    assign(n, spec);
    if (n.el) restate(n.el, "ep-notice", n);
    const c = n.chip;
    if (c && !n.joining && newest(c) === n) restate(c.nc, "ep-nc", n);
    paint(n);
  }
  // the same notice raised again (or its work started over): it comes back to the middle, wherever it is
  function renew(n: Notice, spec: NoticeSpec) {
    assign(n, spec);
    n.badge = 0;
    if (n.kind === "undo") { n.expired = false; n.deadline = (spec.since ?? Date.now()) + n.window; startClock(); }
    if (n.parked) { void take(n); return; }
    if (n.el && n.leaving) { restate(n.el, "ep-notice", n); n.reopenOnLand = true; return; } // in the air: it lands first
    if (n.chip) {
      if (n.joining) { n.reopenOnLand = true; return; }
      restate(n.chip.nc, "ep-nc", n);
      reopen(n);
      return;
    }
    if (n.el) { restate(n.el, "ep-notice", n); paint(n); if (cur === n) hold(n); }
  }

  // ---------- the undo window ----------
  let clockOn = false;
  function startClock() {
    if (clockOn || dead) return;
    clockOn = true;
    frame(undoClock);
  }
  function undoClock() {
    const now = Date.now();
    let any = false;
    for (const n of all.values()) {
      if (n.kind !== "undo" || n.deadline == null || n.expired) continue;
      const left = Math.max(0, (n.deadline - now) / n.window);
      if (n.el) setProgress(n.el, left * 100);
      if (n.chip && !n.joining && newest(n.chip) === n) setProgress(n.chip.nc, left * 100);
      if (left <= 0) expire(n);
      else any = true;
    }
    if (any && !dead) frame(undoClock);
    else clockOn = false;
  }
  function expire(n: Notice) {
    n.expired = true;
    if (n.el && n.leaving) return; // in the air: it slips into the bell once it has landed
    if (n.chip) { void absorb(n.chip, n); return; }
    if (n.parked) { toBell([n]); return; }
    if (n.el && cur === n) {
      const a = n.el.querySelector<HTMLButtonElement>("[data-act]");
      if (a) { a.disabled = true; anim(a, { opacity: [1, 0] }, { duration: 160, fill: "forwards" }); }
      n.el.classList.remove("is-ring");
      paint(n);
      if (!n.paused) { cancel(n.timer); n.timer = later(() => { void toDock(n); }, 900); }
    }
  }
  const editable = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])"));
  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || editable(e.target)) return;
    let n: Notice | null = null;
    for (const m of all.values()) if (m.kind === "undo" && !m.expired && !m.gone && (!n || m.seq > n.seq)) n = m;
    if (!n) return;
    e.preventDefault();
    o.onAct(n.id);
  };
  window.addEventListener("keydown", onKey);

  // ---------- the page's side ----------
  function show(spec: NoticeSpec, quiet: boolean) {
    const n: Notice = {
      id: spec.id, seq: ++seq, kind: spec.kind, asked: spec.kind, text: "", q: "", act: "", kbd: "", x: false,
      running: false, pct: null, keep: false, window: 9000,
      el: null, chip: null, joining: false, leaving: false, paused: false, timer: 0, left: 0, t0: 0,
      deadline: null, expired: false, done: false, badge: 0, reopenOnLand: false, morphOnLand: false, gone: false, parked: false,
    };
    assign(n, spec);
    if (n.kind === "download" && !n.running) n.done = true; // a download that arrives finished shows its check
    all.set(n.id, n);
    if (n.kind === "undo") {
      n.deadline = (spec.since ?? Date.now()) + n.window;
      if (n.deadline <= Date.now()) n.expired = true;
      else startClock();
    }
    if (quiet) { n.leaving = true; settle(n); return; }
    void take(n);
  }
  function sync(spec: NoticeSpec, opts: { quiet?: boolean } = {}) {
    if (dead) return;
    const n = all.get(spec.id);
    if (!n) { show(spec, Boolean(opts.quiet)); return; }
    if (n.running && !spec.running) {
      if (n.kind === "download" && (spec.kind === "success" || spec.kind === "download")) { finishDownload(n, spec); return; }
      if (n.kind === "update" && spec.kind === "update") { finishUpdate(n, spec); return; }
    }
    if (spec.kind !== n.asked) {
      // a finished download keeps its look while the page keeps calling it a success
      if (n.kind === "download" && n.done && spec.kind === "success") { n.asked = spec.kind; renew(n, { ...spec, kind: "download" }); return; }
      void morph(n, spec);
      return;
    }
    if (spec.running && n.running) { refresh(n, spec); return; }
    renew(n, spec);
  }
  function remove(id: string) {
    const n = all.get(id);
    if (!n) return;
    all.delete(id);
    n.gone = true;
    cancel(n.timer);
    if (cur === n) cur = null;
    if (n.el && !n.leaving) { const el = n.el; n.el = null; vanish(el); return; } // open: it fades
    if (n.el) return; // folding or in the air: it lands, then leaves its stack
    if (n.chip && !n.joining) { const c = n.chip; n.chip = null; leave(c, n); }
  }
  function destroy() {
    if (dead) return;
    dead = true;
    for (const t of timers) window.clearTimeout(t);
    timers.clear();
    ro?.disconnect();
    window.removeEventListener("resize", onResize);
    window.removeEventListener("keydown", onKey);
    for (const c of chips()) c.el.remove();
    for (const el of tb.querySelectorAll(".ep-notice, .ep-ngh, .ep-ncl, .ep-nsr")) el.remove();
    all.clear();
    cur = null;
  }

  return { sync, remove, has: (id) => all.has(id), refit: fitRoom, destroy };
}
