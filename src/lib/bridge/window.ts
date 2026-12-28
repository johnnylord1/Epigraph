import {
  availableMonitors as tauriAvailableMonitors,
  currentMonitor as tauriCurrentMonitor,
  getCurrentWindow as tauriGetCurrentWindow,
  type Monitor,
  type Window as TauriWindow,
} from "@tauri-apps/api/window";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
export { PhysicalPosition, PhysicalSize };
import {
  WebviewWindow,
  getCurrentWebviewWindow as tauriGetCurrentWebviewWindow,
  type WebviewWindow as TauriWebviewWindow,
} from "@tauri-apps/api/webviewWindow";
export { WebviewWindow };
import { shouldUseMocks } from "./runtime";

export type { Monitor, TauriWindow, TauriWebviewWindow };

function createMockWindow(): TauriWindow {
  const noop = async () => {};
  const unlisten = async () => () => {};
  return {
    label: "main",
    minimize: noop,
    maximize: noop,
    unmaximize: noop,
    toggleMaximize: noop,
    close: noop,
    destroy: noop,
    hide: noop,
    show: noop,
    setFocus: noop,
    setTitle: noop,
    setFullscreen: noop,
    startDragging: noop,
    isMaximized: async () => false,
    isFullscreen: async () => false,
    isFocused: async () => true,
    isMinimized: async () => false,
    isVisible: async () => true,
    onResized: unlisten,
    onMoved: unlisten,
    onCloseRequested: unlisten,
    onScaleChanged: unlisten,
    onFocusChanged: unlisten,
    onDragDropEvent: unlisten,
    listen: unlisten,
    once: unlisten,
    emit: noop,
    emitTo: noop,
  } as unknown as TauriWindow;
}

export function getCurrentWindow(): TauriWindow {
  if (shouldUseMocks()) {
    return createMockWindow();
  }
  return tauriGetCurrentWindow();
}

export function getCurrentWebviewWindow(): TauriWebviewWindow {
  if (shouldUseMocks()) {
    return createMockWindow() as unknown as TauriWebviewWindow;
  }
  return tauriGetCurrentWebviewWindow();
}

/**
 * Window drag for the frameless topbars, done from the DOM instead of `-webkit-app-region: drag`.
 * WebView2 only recomputes app-region areas on layout, so the kept-alive pages stacked under the
 * active one (hidden with `visibility`, which is not a layout change) could leave a stale drag area
 * over the visible page's buttons: the OS took those clicks and nothing in the page responded.
 *
 * Same contract as Tauri's own drag script: a first click drags, a double click toggles maximize.
 * Never also set `data-tauri-drag-region` on that bar: Tauri's script then answers the same press, so
 * a double click maximizes and restores at once and a drag starts twice.
 * Returns whether the press was taken by the window.
 */
export function handleWindowDragMouseDown(event: MouseEvent, interactiveSelector: string): boolean {
  if (event.button !== 0 || (event.detail !== 1 && event.detail !== 2)) return false;
  const target = event.target;
  if (!(target instanceof Element) || target.closest(interactiveSelector)) return false;
  event.preventDefault();
  const appWindow = getCurrentWindow();
  if (event.detail === 2) appWindow.toggleMaximize().catch(() => {});
  else appWindow.startDragging().catch(() => {});
  return true;
}

export async function availableMonitors(): Promise<Monitor[]> {
  return shouldUseMocks() ? [] : tauriAvailableMonitors();
}

export async function currentMonitor(): Promise<Monitor | null> {
  return shouldUseMocks() ? null : tauriCurrentMonitor();
}
