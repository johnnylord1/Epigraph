import { screen, waitFor, within } from "@testing-library/svelte/pure";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DownloadStatus } from "../../lib/types";

const fixture = vi.hoisted(() => ({
  queues: new Map<string, DownloadStatus>(),
  store: null as typeof import("../../store/state.svelte").store | null,
  request: vi.fn(),
}));

vi.mock("../../lib/client", () => ({ gql: fixture.request }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn(async () => {}) }));

const first = "http://127.0.0.1:4567";
const second = "http://127.0.0.1:4667";
const commonId = 21;
const keepId = 33;
const legacyKey = "epigraph.downloads.finishedAt.v1";
let dispose: (() => Promise<void>) | undefined;

function mockQueue(title: string): DownloadStatus {
  return { state: "STOPPED", queue: [
    { state: "FINISHED", progress: 1, chapter: { id: commonId, name: "Chapter 21", pageCount: 5,
      mangaId: 12, manga: { id: 12, title, thumbnailUrl: "" } } },
    { state: "QUEUED", progress: 0, chapter: { id: keepId, name: "Chapter 33", pageCount: 5,
      mangaId: 14, manga: { id: 14, title: "Fixture in queue", thumbnailUrl: "" } } },
  ] };
}

beforeEach(() => {
  const entries = new Map<string, string>();
  const syntheticStorage: Storage = {
    get length() { return entries.size; },
    clear: () => entries.clear(),
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => { entries.delete(key); },
    setItem: (key, value) => { entries.set(key, String(value)); },
  };
  vi.stubGlobal("localStorage", syntheticStorage);
});

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  vi.restoreAllMocks();
  vi.resetModules();
  vi.unstubAllGlobals();
  fixture.queues.clear();
  fixture.store = null;
  fixture.request.mockReset();
  delete document.documentElement.dataset.appLocale;
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

const at = Date.UTC(2027, 1, 6, 12);
const minute = 60_000;
const timestamp = () => document.querySelector("[data-download-finished-row] .downloads-finished-row__time")?.textContent?.trim();

function setUpQueues() {
  fixture.queues.set(first, mockQueue("Fixture A"));
  fixture.queues.set(second, mockQueue("Fixture B"));
  fixture.request.mockImplementation(async (query: string) => {
    const url = fixture.store?.runtimeServerUrl;
    const status = url && fixture.queues.get(url);
    if (!status) throw Error("Unexpected target");
    if (/mutation ClearDownloader/.test(query)) {
      // Preserve the existing contract of the Downloads test fixture; the patch must not change
      // the action, affected visible rows or name. This does not model a real server side effect.
      status.queue = status.queue.filter(item => item.state !== "FINISHED");
      return { clearDownloader: { downloadStatus: structuredClone(status) } };
    }
    if (/query GetDownloadStatus/.test(query)) return { downloadStatus: structuredClone(status) };
    throw Error("Unexpected GraphQL call");
  });
}

async function start(profileId: string, server: string, clock: number, title: string, elapsedMinutes?: number, cold = false) {
  await dispose?.();
  dispose = undefined;
  if (cold) vi.resetModules();
  vi.spyOn(Date, "now").mockReturnValue(clock);
  const { store } = await import("../../store/state.svelte");
  const { applyAppLanguage, loadMessageLocale, translate } = await import("../../lib/i18n/runtime");
  await loadMessageLocale("pt-BR");
  applyAppLanguage("pt-BR");
  fixture.store = store;
  store.runtimeResolvedLocalProfileId = profileId;
  store.runtimeServerUrl = server;
  const { default: Downloads } = await import("./Downloads.svelte");
  // Mount with the Svelte runtime imported for this module instance.
  const { mount, unmount } = await import("svelte");
  const target = document.createElement("div");
  document.body.append(target);
  const app = mount(Downloads, { target });
  dispose = async () => {
    await unmount(app);
    target.remove();
  };
  await waitFor(() => {
    expect(document.querySelector("[data-download-finished-row]")?.textContent).toContain(title);
    if (elapsedMinutes !== undefined) {
      const expected = elapsedMinutes === 0 ? translate("time.justNow")
        : new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto", style: "short" }).format(-elapsedMinutes, "minute");
      expect(timestamp()).toBe(expected);
    }
  });
  return store;
}

async function assertClear() {
  const panel = document.querySelector<HTMLElement>("[data-download-section=finished]")!;
  const clear = within(panel).getByRole("button", { name: "Limpar" });
  expect(clear).toBeTruthy();
  const { translate } = await import("../../lib/i18n/runtime");
  screen.getByRole("button", { name: translate("downloads.more.title") }).click();
  const menuClear = await screen.findByRole("menuitem", { name: /^Limpar finalizados\s+1$/ });
  expect(within(menuClear).getByText("Limpar finalizados", { exact: true })).toBeTruthy();
  clear.click();
  await waitFor(() => expect(document.querySelector("[data-download-finished-row]")).toBeNull());
  expect(document.querySelector("[data-download-chapter-id='33']")).toBeTruthy();
  expect(fixture.request.mock.calls.filter(([query]) => String(query).trimStart().startsWith("mutation")).map(([query]) => query.trim().split(/\s+/).slice(0, 2).join(" "))).toEqual(["mutation ClearDownloader"]);
}

test("isolates same-numbered completion times through a cold restart", async () => {
  // Share only the browser's synthetic persisted data across distinct store module instances.
  setUpQueues();
  localStorage.setItem(legacyKey, JSON.stringify({ [commonId]: at - 45 * minute }));
  const main = await start("main", first, at, "Fixture A", 0);
  const other = await start("test", second, at + 5 * minute, "Fixture B", 0);
  expect(other).toBe(main);
  await start("test", first, at + 7 * minute, "Fixture A", 0);
  await start("main", second, at + 9 * minute, "Fixture B", 0);
  const restarted = await start("main", first, at + 13 * minute, "Fixture A", 13, true);
  expect(restarted).not.toBe(main);
  expect(restarted).not.toBe(other);
  expect(localStorage.getItem(legacyKey)).toBe(JSON.stringify({ [commonId]: at - 45 * minute }));

  await assertClear();
  await start("test", second, at + 16 * minute, "Fixture B", 11);
  expect(fixture.queues.get(second)?.queue.find(item => item.chapter.id === commonId)?.state).toBe("FINISHED");
}, 100_000);

test("keeps the Limpar and Limpar finalizados names and the existing clear action", async () => {
  setUpQueues();
  await start("main", first, at, "Fixture A");
  await assertClear();
}, 45_000);
