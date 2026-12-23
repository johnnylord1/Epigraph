// Dev-only stand-in for the native comments webview. The real page is a WebView2 child that sits above every
// HTML layer of the reader, so this places a plain page in a top-most fixed layer at the same physical bounds.
// The discussion is invented; it never loads a real site.
import type {
  ReaderCommentsBounds, ReaderCommentsCount, ReaderCommentsCountRequest, ReaderCommentsOpenRequest, ReaderCommentsState,
} from "../readerComments";

type Listener = (state: ReaderCommentsState, host: string | null) => void;

interface MockSession {
  layer: HTMLElement;
  host: string;
  timer: ReturnType<typeof setTimeout>;
}

const sessions = new Map<string, MockSession>();
const listeners = new Map<string, Set<Listener>>();

const POSTS = [
  ["inkwell_owl", "3h", "The lantern panel at the end of this one got me. Twelve chapters of setup paying off at once."],
  ["harbourlight", "2h", "Anyone else notice the ferryman is drawn without a shadow on page 14? Small detail, big implication."],
  ["mothchoir", "2h", "Translation note: the sign on the bridge reads “no lamps past the second bell.”"],
  ["quietcanal", "1h", "Waiting a week for the next one is going to hurt."],
  ["ember_count", "48m", "The keeper’s debt finally has a number. I want to know who wrote it in the ledger."],
  ["paperboat", "20m", "Rereading from chapter one now. The fog was there all along."],
] as const;

function notify(sessionId: string, state: ReaderCommentsState, host: string | null) {
  for (const listener of listeners.get(sessionId) ?? []) listener(state, host);
}

function place(layer: HTMLElement, bounds: ReaderCommentsBounds) {
  // The layer lives under the page's CSS zoom too, so it undoes both the pixel ratio and the zoom.
  const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const scale = (window.devicePixelRatio || 1) * zoom;
  Object.assign(layer.style, {
    left: `${bounds.x / scale}px`,
    top: `${bounds.y / scale}px`,
    width: `${bounds.width / scale}px`,
    height: `${bounds.height / scale}px`,
  });
}

function render(layer: HTMLElement, host: string, dark: boolean) {
  const ink = dark ? "#e8e6ee" : "#1d1b22";
  const muted = dark ? "#9a97a6" : "#6b6874";
  const page = dark ? "#16151b" : "#ffffff";
  const rule = dark ? "#2a2832" : "#ececf0";
  const link = dark ? "#8fb4ff" : "#2456c8";
  layer.style.background = page;
  layer.style.color = ink;
  layer.innerHTML = `
    <div style="padding:14px 16px 10px;border-bottom:1px solid ${rule};font:600 13px/18px system-ui">
      ${host} <span style="color:${muted};font-weight:400">&middot; ${POSTS.length} comments</span>
    </div>
    ${POSTS.map(([name, age, text]) => `
      <article style="padding:12px 16px;border-bottom:1px solid ${rule};font:13px/19px system-ui">
        <div><b style="color:${link};font-weight:600">${name}</b> <span style="color:${muted}">${age}</span></div>
        <p style="margin:4px 0 0">${text}</p>
      </article>`).join("")}
    <div style="padding:14px 16px 24px;font:13px/18px system-ui;color:${muted}">Sign in to join the discussion.</div>`;
}

export function mockOpenReaderComments(request: ReaderCommentsOpenRequest): boolean {
  mockCloseReaderComments(request.sessionId);
  let host = "lamplight.example";
  try {
    if (request.url) host = new URL(request.url).hostname.replace(/^www\./, "");
  } catch { /* keep the invented host */ }
  const layer = document.createElement("div");
  layer.tabIndex = -1;
  layer.dataset.mockReaderComments = request.sessionId;
  Object.assign(layer.style, {
    position: "fixed",
    zIndex: "2147483000",
    overflow: "auto",
    visibility: "hidden",
    outline: "none",
  });
  place(layer, request.bounds);
  render(layer, host, request.dark);
  layer.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    notify(request.sessionId, "close", null);
  });
  document.body.append(layer);
  // A real page takes a moment; the native view stays hidden until navigation completes.
  const timer = setTimeout(() => {
    layer.style.visibility = "visible";
    notify(request.sessionId, "ready", host);
  }, 900);
  sessions.set(request.sessionId, { layer, host, timer });
  return true;
}

/** A steady invented count per chapter: some chapters have none, some a long thread, some only a first page. */
export async function mockReaderCommentsCount(request: ReaderCommentsCountRequest): Promise<ReaderCommentsCount | null> {
  const seed = [...String(request.chapterId)].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 7);
  const total = [0, 6, 23, 86, 312, 1480, 9][seed % 7];
  await new Promise((resolve) => setTimeout(resolve, 300));
  return { total, more: seed % 7 === 6, page: null };
}

export function mockResizeReaderComments(sessionId: string, bounds: ReaderCommentsBounds) {
  const session = sessions.get(sessionId);
  if (session) place(session.layer, bounds);
}

export function mockFocusReaderComments(sessionId: string) {
  sessions.get(sessionId)?.layer.focus();
}

export function mockCloseReaderComments(sessionId: string) {
  const session = sessions.get(sessionId);
  if (!session) return;
  clearTimeout(session.timer);
  session.layer.remove();
  sessions.delete(sessionId);
}

/** Signing out closes every open comments page, the way the desktop app does, and tells its panel to close. */
export function mockClearReaderCommentsSignIns(): "cleared" {
  for (const sessionId of [...sessions.keys()]) {
    mockCloseReaderComments(sessionId);
    notify(sessionId, "close", null);
  }
  return "cleared";
}

export function mockListenReaderComments(sessionId: string, listener: Listener): () => void {
  const set = listeners.get(sessionId) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(sessionId, set);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(sessionId);
  };
}
