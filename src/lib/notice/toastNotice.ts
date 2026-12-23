import { LIBRARY_UPDATE_TOAST_ID, type Toast } from "../../store/state.svelte";
import type { NoticeSpec } from "./titleBarNotices";

/** The app update's toast: it downloads, then waits for a restart. */
export const APP_UPDATE_TOAST_ID = "app-update-install";
/** How long an undo toast without a `duration` keeps its action. */
export const UNDO_WINDOW = 6000;

function progressPercent(t: Toast): number | null {
  const p = t.progress;
  if (!p?.active) return null;
  if (typeof p.percent === "number") return p.percent;
  return p.total ? ((p.current ?? 0) / p.total) * 100 : null;
}

/**
 * What the title bar notice shows for a toast. Running work shows its progress and never slips into Activity;
 * the library update and a ready app update stay docked; an undo counts its window down. As in the mockup, only a
 * failure carries a close button (and a kept notice with no action, which would otherwise never go).
 */
export function toastToNoticeSpec(t: Toast, mac = false): NoticeSpec {
  const running = Boolean(t.progress?.active), pct = progressPercent(t);
  const base = { id: t.id, text: t.title, q: t.body, act: (t.action ?? t.actions?.[0])?.label, since: t.updatedAt };
  if (t.id === APP_UPDATE_TOAST_ID) {
    if (running) return { ...base, kind: "download", running, pct };
    if (t.kind === "error") return { ...base, kind: "error", x: true };
    return { ...base, kind: "app", keep: true };
  }
  if (t.id === LIBRARY_UPDATE_TOAST_ID && (running || t.kind !== "error")) {
    return { ...base, kind: "update", running, pct, keep: true };
  }
  if (running) return { ...base, kind: t.kind === "download" ? "download" : "update", running, pct };
  if (t.undo) return { ...base, kind: "undo", window: t.duration || UNDO_WINDOW, kbd: mac ? "⌘Z" : "Ctrl Z" };
  const keep = t.duration === 0 && t.kind !== "error";
  return { ...base, kind: t.kind, keep, x: t.kind === "error" || (keep && !base.act) };
}
