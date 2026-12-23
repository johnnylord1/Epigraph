import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DownloadStatus } from "../../lib/types";
import { ENQUEUE_DOWNLOAD } from "../../lib/queries";
import "../../lib/i18n/runtime";

const { gqlMock, openPathMock, getFixture, resetFixture } = vi.hoisted(() => {
  const createFixture = (): DownloadStatus => ({
    state: "STARTED",
    queue: [
      {
        progress: 0.42,
        state: "DOWNLOADING",
        chapter: {
          id: 327,
          name: "Chapter 327",
          pageCount: 20,
          mangaId: 1,
          manga: {
            id: 1,
            title: "Vagabond",
            thumbnailUrl: "/covers/vagabond.png",
          },
        },
      },
      {
        progress: 0,
        state: "QUEUED",
        chapter: {
          id: 191,
          name: "Chapter 191",
          pageCount: 18,
          mangaId: 2,
          manga: {
            id: 2,
            title: "Vinland Saga",
            thumbnailUrl: "/covers/vinland.png",
          },
        },
      },
      {
        progress: 0.12,
        state: "ERROR",
        chapter: {
          id: 404,
          name: "Chapter 404",
          pageCount: 16,
          mangaId: 4,
          manga: {
            id: 4,
            title: "Berserk",
            thumbnailUrl: "/covers/berserk.png",
          },
        },
      },
      {
        progress: 1,
        state: "FINISHED",
        chapter: {
          id: 21,
          name: "Chapter 21",
          pageCount: 12,
          mangaId: 5,
          manga: {
            id: 5,
            title: "Akira",
            thumbnailUrl: "/covers/akira.png",
          },
        },
      },
    ],
  });

  let fixture: DownloadStatus = createFixture();

  const gqlMock = vi.fn(async (query: string, variables?: { chapterId?: number; to?: number }) => {
    const normalized = String(query).toLowerCase();

    if (normalized.includes("getdownloadstatus")) {
      return { downloadStatus: structuredClone(fixture) };
    }

    if (normalized.includes("getdownloadspath")) {
      return { settings: { downloadsPath: "C:/Downloads" } };
    }

    if (normalized.includes("startdownloader")) {
      fixture.state = "STARTED";
      return { startDownloader: { downloadStatus: structuredClone(fixture) } };
    }

    if (normalized.includes("stopdownloader")) {
      fixture.state = "STOPPED";
      return { stopDownloader: { downloadStatus: structuredClone(fixture) } };
    }

    if (normalized.includes("dequeuechapterdownload")) {
      fixture.queue = fixture.queue.filter((item) => item.chapter.id !== variables?.chapterId);
      return { dequeueChapterDownload: { downloadStatus: { state: fixture.state } } };
    }

    if (normalized.includes("enqueuechapterdownload")) {
      if (variables?.chapterId === 327) {
        fixture.queue.unshift({
          progress: 0.42,
          state: "QUEUED",
          chapter: {
            id: 327,
            name: "Chapter 327",
            pageCount: 20,
            mangaId: 1,
            manga: {
              id: 1,
              title: "Vagabond",
              thumbnailUrl: "/covers/vagabond.png",
            },
          },
        });
      }
      return { enqueueChapterDownload: { downloadStatus: structuredClone(fixture) } };
    }

    if (normalized.includes("reorderchapterdownload")) {
      const currentIndex = fixture.queue.findIndex((item) => item.chapter.id === variables?.chapterId);
      if (currentIndex > 0) {
        const reordered = [...fixture.queue];
        const [selected] = reordered.splice(currentIndex, 1);
        reordered.splice(variables?.to ?? 0, 0, selected);
        fixture.queue = reordered;
      }
      return { reorderChapterDownload: { downloadStatus: structuredClone(fixture) } };
    }

    return {};
  });

  const resetFixture = () => {
    fixture = createFixture();
  };

  return { gqlMock, openPathMock: vi.fn(async () => {}), getFixture: () => structuredClone(fixture), resetFixture };
});

vi.mock("../../lib/client", () => ({
  gql: gqlMock,
  thumbUrl: vi.fn((path: string) => path),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string) => {
    if (command === "get_storage_info") {
      return {
        manga_bytes: 123456789,
        total_bytes: 2000000000,
        free_bytes: 987654321,
        path: "C:/Downloads",
      };
    }
    return null;
  }),
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: openPathMock,
}));

vi.mock("../../store/state.svelte", async () => {
  const actual = await vi.importActual<typeof import("../../store/state.svelte")>("../../store/state.svelte");
  return {
    ...actual,
    setActiveDownloads: vi.fn(),
  };
});

import Downloads from "./Downloads.svelte";
import { setNovelDownload, setPausedDownloads, store } from "../../store/state.svelte";
import { createCatalogProvider } from "../../lib/search/providers";

describe("Downloads", () => {
  beforeEach(() => {
    store.closeSearchPalette(false);
    gqlMock.mockClear();
    resetFixture();
    setPausedDownloads([]);
    store.pausedDownloads = [];
  });

  afterEach(() => {
    store.closeSearchPalette(false);
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = "";
    document.body.className = "";
  });

  test("renders the imported downloads shell with real queue data", async () => {
    const { container } = render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    expect(container.querySelector(".epigraph-port--downloads")).toBeTruthy();
    expect(screen.getByText("Vagabond")).toBeTruthy();
    expect(screen.getByText("Vinland Saga")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Downloads" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "In progress" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Finished" })).toBeTruthy();
    expect(container.querySelectorAll("[data-download-work-id]")).toHaveLength(4);
    expect(container.querySelector('[data-download-section="finished"] [data-download-finished-row]')).toBeTruthy();
    expect(container.querySelector(".downloads-summary")).toBeNull();
    expect(container.querySelector(".downloads-storage-rail")).toBeNull();
    expect(container.querySelector(".downloads-pill")).toBeNull();
  });

  test("shows a quiet chapter summary and resolved covers for each work group", async () => {
    const { container } = render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    expect(container.querySelector(".downloads-page__eyebrow")).toBeNull();
    expect(container.querySelector(".downloads-page__summary")?.textContent).toMatch(/3 chapters · 1 running/);
    expect(container.querySelector('[data-download-work-id="1"] .downloads-work__cover')?.getAttribute("src"))
      .toContain("/covers/vagabond.png");
    expect(container.querySelector('[data-download-work-id="4"] .downloads-work__cover')?.getAttribute("src"))
      .toContain("/covers/berserk.png");
    expect(container.querySelector('[data-download-work-id="5"] .downloads-work__cover')?.getAttribute("src"))
      .toContain("/covers/akira.png");
  });

  test("filters the queue locally through the topbar search", async () => {
    render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    const input = screen.getByPlaceholderText("Search downloads…");
    await fireEvent.input(input, { target: { value: "vinland" } });

    expect(screen.queryByText("Vagabond")).toBeNull();
    expect(screen.getByText("Vinland Saga")).toBeTruthy();
    expect(store.searchOpen).toBe(true);
    expect(store.searchContext).toBe("downloads");
  });

  test("filters the queue locally through the downloads filter menu", async () => {
    render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    await fireEvent.click(screen.getByRole("button", { name: "Filter downloads" }));
    await fireEvent.click(screen.getByRole("menuitemradio", { name: /Failed/ }));

    expect(screen.queryByText("Vagabond")).toBeNull();
    expect(screen.queryByText("Vinland Saga")).toBeNull();
    expect(screen.getByText("Berserk")).toBeTruthy();
  });

  test("keeps downloads interactive without a blocking overlay", async () => {
    const { container } = render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    expect(document.body.className).not.toContain("epigraph-downloads-search-engaged");
    expect(container.querySelector(".downloads-search-overlay")).toBeNull();
    expect(screen.getByRole("button", { name: "Pause all" })).toBeTruthy();
  });

  test("stops offering Pause all as soon as the queue stops, even when the server is slow to answer", async () => {
    const answer = Promise.withResolvers<unknown>();
    const original = gqlMock.getMockImplementation()!;
    gqlMock.mockImplementation(async (query, variables) => {
      const result = await original(query, variables);
      return String(query).includes("mutation StopDownloader") ? await answer.promise.then(() => result) : result;
    });
    try {
      render(Downloads);
      await waitFor(() => expect(screen.getByText("Vagabond")).toBeTruthy());
      await fireEvent.click(screen.getByRole("button", { name: "Pause all" }));
      await waitFor(() => expect(screen.queryByRole("button", { name: "Pause all" })).toBeNull());

      await fireEvent.click(screen.getByRole("button", { name: "Resume all" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Pause all" }).hasAttribute("disabled")).toBe(false));
      // The late answer belongs to a pause that no longer holds.
      answer.resolve(null);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.getByRole("button", { name: "Pause all" }).hasAttribute("disabled")).toBe(false);
    } finally {
      gqlMock.mockImplementation(original);
    }
  });

  test("connects pause all, resume all, and row remove to the real mutations", async () => {
    render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    await fireEvent.click(screen.getByRole("button", { name: "Pause all" }));
    expect(
      gqlMock.mock.calls.some(([query]) => String(query).includes("mutation StopDownloader")),
    ).toBe(true);

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "Resume" }).length).toBeGreaterThan(0);
    });

    await fireEvent.click(screen.getByRole("button", { name: "Resume all" }));
    expect(
      gqlMock.mock.calls.some(([query]) => String(query).includes("mutation StartDownloader")),
    ).toBe(true);

    await fireEvent.click(screen.getAllByRole("button", { name: "Remove download" })[0]);
    expect(
      gqlMock.mock.calls.some(([query, variables]) =>
        String(query).includes("mutation DequeueDownload") && variables?.chapterId === 327),
    ).toBe(true);
  });

  test("connects queued row action to reorderChapterDownload", async () => {
    render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vinland Saga")).toBeTruthy();
    });

    const row = screen.getByText("Chapter 191").closest<HTMLElement>("[data-download-chapter-id]");
    expect(row).toBeTruthy();
    await fireEvent.click(within(row!).getByRole("button", { name: "Move to top" }));

    expect(
      gqlMock.mock.calls.some(([query, variables]) =>
        String(query).includes("mutation ReorderDownload") &&
        variables?.chapterId === 191 &&
        variables?.to === 0),
    ).toBe(true);
  });

  test("pauses and resumes an item through dequeue + enqueue", async () => {
    render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    const row = screen.getByText("Chapter 327").closest<HTMLElement>("[data-download-chapter-id]");
    expect(row).toBeTruthy();

    await fireEvent.click(within(row!).getByRole("button", { name: "Pause" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
    });

    expect(
      gqlMock.mock.calls.some(([query, variables]) =>
        String(query).includes("mutation DequeueDownload") && variables?.chapterId === 327),
    ).toBe(true);

    const pausedRow = screen.getByText("Chapter 327").closest<HTMLElement>("[data-download-chapter-id]");
    expect(pausedRow).toBeTruthy();
    await fireEvent.click(within(pausedRow!).getByRole("button", { name: "Resume" }));

    expect(
      gqlMock.mock.calls.some(([query, variables]) =>
        String(query).includes("mutation EnqueueDownload") && variables?.chapterId === 327),
    ).toBe(true);
  });

  test.each(["after acknowledgment", "during dequeue"])(
    "keeps the row paused when its pre-pause poll completes %s, and accepts a later requeue",
    async (staleTiming) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const base = gqlMock.getMockImplementation()!;
      let resolveStale!: () => void;
      const staleResponse = new Promise<void>((resolve) => { resolveStale = resolve; });
      let resolveDequeue!: () => void;
      const dequeueResponse = new Promise<void>((resolve) => { resolveDequeue = resolve; });
      let statusRequests = 0;
      let dequeued = false;
      gqlMock.mockImplementation(async (query, variables) => {
        if (query.includes("GetDownloadStatus") && ++statusRequests === 2) {
          const snapshot = await base(query, variables);
          await staleResponse;
          return snapshot;
        }
        if (query.includes("mutation DequeueDownload") && variables?.chapterId === 327) {
          if (staleTiming === "during dequeue") await dequeueResponse;
          const result = await base(query, variables);
          dequeued = true;
          return result;
        }
        return base(query, variables);
      });

      try {
        const { container } = render(Downloads);
        const row = () => container.querySelector<HTMLElement>('[data-download-chapter-id="327"]')!;
        await vi.advanceTimersByTimeAsync(0);
        expect(within(row()).getByRole("button", { name: "Pause" })).toBeTruthy();
        await vi.advanceTimersByTimeAsync(2000);
        expect(statusRequests).toBe(2); // The older snapshot is already captured, but not delivered.

        await fireEvent.click(within(row()).getByRole("button", { name: "Pause" }));
        await vi.advanceTimersByTimeAsync(0);
        expect(dequeued).toBe(staleTiming === "after acknowledgment");
        expect(store.pausedDownloads.map((item) => item.chapterId)).toEqual([327]);

        resolveStale();
        await vi.advanceTimersByTimeAsync(0);
        expect.soft(store.pausedDownloads.map((item) => item.chapterId)).toEqual([327]);
        expect.soft(within(row()).queryByRole("button", { name: "Resume" })).toBeTruthy();
        expect.soft(container.querySelectorAll('[data-download-chapter-id="327"]')).toHaveLength(1);

        if (staleTiming === "during dequeue") {
          await vi.advanceTimersByTimeAsync(2000);
          expect(statusRequests).toBe(2); // No poll treats the still-pending mutation as settled.
        }
        resolveDequeue();
        await vi.advanceTimersByTimeAsync(0);
        expect(dequeued).toBe(true);

        // A separate change really did put the chapter back. Later reads stay authoritative.
        await base(ENQUEUE_DOWNLOAD, { chapterId: 327 });
        const readsBeforeRequeue = statusRequests;
        await vi.advanceTimersByTimeAsync(2000);
        expect(statusRequests).toBe(readsBeforeRequeue + 1);
        expect(store.pausedDownloads).toEqual([]);
        expect(row().dataset.downloadState).toBe("queued");
        expect(within(row()).queryByRole("button", { name: "Resume" })).toBeNull();
        expect(container.querySelectorAll('[data-download-chapter-id="327"]')).toHaveLength(1);
      } finally {
        resolveStale();
        resolveDequeue();
        cleanup();
        vi.useRealTimers();
        gqlMock.mockImplementation(base);
      }
    },
  );

  test("resume all reenqueues paused row items before restarting the downloader", async () => {
    render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Vagabond")).toBeTruthy();
    });

    const row = screen.getByText("Chapter 327").closest<HTMLElement>("[data-download-chapter-id]");
    expect(row).toBeTruthy();
    await fireEvent.click(within(row!).getByRole("button", { name: "Pause" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Resume all" })).toBeTruthy();
    });

    gqlMock.mockClear();
    await fireEvent.click(screen.getByRole("button", { name: "Resume all" }));

    expect(
      gqlMock.mock.calls.some(([query, variables]) =>
        String(query).includes("mutation EnqueueDownload") && variables?.chapterId === 327),
    ).toBe(true);
    expect(
      gqlMock.mock.calls.some(([query]) => String(query).includes("mutation StartDownloader")),
    ).toBe(true);
  });

  test("does not apply or reschedule an in-flight status poll after unmounting", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { unmount } = render(Downloads);
    await vi.advanceTimersByTimeAsync(0);
    expect(screen.getByText("Vagabond")).toBeTruthy();
    expect(gqlMock).toHaveBeenCalledTimes(1);

    let resolvePoll!: (result: { downloadStatus: DownloadStatus }) => void;
    gqlMock.mockImplementationOnce(() => new Promise((resolve) => { resolvePoll = resolve; }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(gqlMock).toHaveBeenCalledTimes(2);
    unmount();

    const pausedItem = {
      chapterId: 327, mangaId: 1, chapterName: "Chapter 327", mangaTitle: "Vagabond",
      thumbnailUrl: "", pageCount: 20, progress: 0.42, order: 0,
    };
    setPausedDownloads([pausedItem]);
    resolvePoll({ downloadStatus: getFixture() });
    await vi.advanceTimersByTimeAsync(16000);
    expect.soft(store.pausedDownloads).toEqual([pausedItem]);
    expect(gqlMock).toHaveBeenCalledTimes(2);
  });

  test("connects downloads more options to queue actions", async () => {
    render(Downloads);

    await waitFor(() => {
      expect(screen.getByText("Akira")).toBeTruthy();
    });

    await fireEvent.click(screen.getByRole("button", { name: "More download options" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: /Hide finished/ }));
    expect(gqlMock.mock.calls.some(([query]) => query.trimStart().startsWith("mutation"))).toBe(false);

    await waitFor(() => {
      expect(screen.queryByText("Akira")).toBeNull();
    });

    await fireEvent.click(screen.getByRole("button", { name: "More download options" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: /Retry failed/ }));
    expect(
      gqlMock.mock.calls.some(([query, variables]) =>
        String(query).includes("mutation EnqueueDownload") && variables?.chapterId === 404),
    ).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "More download options" }));
    await fireEvent.click(screen.getByRole("menuitem", { name: /Open downloads folder/ }));
    expect(openPathMock).toHaveBeenCalledWith("C:/Downloads");
  });

  test("batch retry does not dequeue an already running chapter from a different work with the same labels", async () => {
    const base = gqlMock.getMockImplementation()!;
    const entry = getFixture().queue.find(item => item.state === "ERROR")!;
    const chapter = (id: number, mangaId: number) => ({
      ...structuredClone(entry),
      chapter: { ...structuredClone(entry.chapter), id, mangaId, name: "Chapter 21",
        manga: { id: mangaId, title: "Shared title", thumbnailUrl: "" } },
    });
    const a = 501, b = 601;
    let status: DownloadStatus = { state: "STARTED", queue: [chapter(a, 11), chapter(b, 22)] };
    let unblock!: () => void;
    const waiting = new Promise<void>(resolve => { unblock = resolve; });
    const actions: Array<[string, number]> = [];
    let batchRefreshed = false;
    gqlMock.mockImplementation(async (query, variables) => {
      const id = variables?.chapterId;
      if (query.includes("query GetDownloadStatus")) {
        if (actions.some(([op, chapterId]) => op === "enqueue" && chapterId === a)) batchRefreshed = true;
        return { downloadStatus: structuredClone(status) };
      }
      if (id !== a && id !== b) return base(query, variables);
      if (query.includes("mutation DequeueDownload")) {
        actions.push(["dequeue", id]);
        if (id === a) await waiting;
        status = { ...status, queue: status.queue.filter(item => item.chapter.id !== id) };
        return { dequeueChapterDownload: { downloadStatus: structuredClone(status) } };
      }
      if (query.includes("mutation EnqueueDownload")) {
        actions.push(["enqueue", id]);
        status = { ...status, queue: [...status.queue, { ...chapter(id, id === a ? 11 : 22), state: "DOWNLOADING", progress: 0.4 }] };
        return { enqueueChapterDownload: { downloadStatus: structuredClone(status) } };
      }
      return base(query, variables);
    });
    try {
      const { container } = render(Downloads);
      const row = (id: number) => container.querySelector<HTMLElement>('[data-download-chapter-id="' + id + '"]')!;
      await waitFor(() => expect(row(b)?.dataset.downloadState).toBe("error"));
      await fireEvent.click(screen.getByRole("button", { name: "More download options" }));
      await fireEvent.click(screen.getByRole("menuitem", { name: /Retry failed/ }));
      await waitFor(() => expect(actions).toEqual([["dequeue", a]]));
      await fireEvent.click(within(row(b)).getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(row(b)?.dataset.downloadState).toBe("downloading"));
      unblock();
      await waitFor(() => expect(batchRefreshed).toBe(true));
      expect(row(a)?.dataset.downloadState).toBe("downloading");
      await fireEvent.click(screen.getByRole("button", { name: "More download options" }));
      await waitFor(() => expect((screen.getByRole("menuitem", { name: /Retry failed/ }) as HTMLButtonElement).disabled).toBe(true));
      expect(actions).toEqual([["dequeue", a], ["dequeue", b], ["enqueue", b], ["enqueue", a]]);
    } finally {
      unblock();
      gqlMock.mockImplementation(base);
    }
  });

  test("lists a novel being saved for offline reading next to the manga queue, and drops it once saved", async () => {
    const base = gqlMock.getMockImplementation()!;
    gqlMock.mockImplementation(async (query: string, variables?: { chapterId?: number; to?: number }) => {
      if (String(query).toLowerCase().includes("getdownloadstatus")) return { downloadStatus: { state: "STOPPED", queue: [] } };
      return base(query, variables);
    });
    setNovelDownload("novel-1", { novelId: "novel-1", title: "Lord of Mysteries", coverUrl: null, pendingIds: ["c2", "c3"], done: 1, total: 3 });
    try {
      const { container } = render(Downloads);

      const row = await waitFor(() => {
        const found = container.querySelector<HTMLElement>('[data-download-novel-id="novel-1"]');
        expect(found).toBeTruthy();
        return found!;
      });
      expect(within(row).getByText("Lord of Mysteries")).toBeTruthy();
      expect(within(row).getByText("Saving 1 / 3")).toBeTruthy();
      expect(row.querySelector<HTMLElement>("[role='progressbar']")?.getAttribute("aria-valuenow")).toBe("33");
      expect(container.querySelector(".downloads-empty")).toBeNull();

      setNovelDownload("novel-1", null);
      await waitFor(() => expect(container.querySelector('[data-download-novel-id="novel-1"]')).toBeNull());
      expect(container.querySelector(".downloads-empty")).toBeTruthy();
      // An empty queue says so once: no "0 chapters" line and no Pause all with nothing to pause.
      expect(screen.getByRole("heading", { name: "No downloads queued" })).toBeTruthy();
      expect(screen.getByText("Open a work and use Download on its page. Comics and novels both show up here.")).toBeTruthy();
      expect(container.querySelector(".downloads-page__summary")).toBeNull();
      expect(screen.queryByRole("button", { name: "Pause all" })).toBeNull();
    } finally {
      setNovelDownload("novel-1", null);
      gqlMock.mockImplementation(base);
    }
  });
  test("applies the topbar search and the downloads filter to a novel being saved too", async () => {
    setNovelDownload("novel-1", { novelId: "novel-1", title: "Lord of Mysteries", coverUrl: null, pendingIds: ["c2", "c3"], done: 1, total: 3 });
    try {
      const { container } = render(Downloads);
      await waitFor(() => expect(screen.getByText("Vagabond")).toBeTruthy());
      const novelRow = () => container.querySelector('[data-download-novel-id="novel-1"]');
      expect(novelRow()).toBeTruthy();

      const input = screen.getByPlaceholderText("Search downloads…");
      await fireEvent.input(input, { target: { value: "vinland" } });
      expect(novelRow()).toBeNull();
      expect(screen.getByText("Vinland Saga")).toBeTruthy();
      await fireEvent.input(input, { target: { value: "mysteries" } });
      expect(novelRow()).toBeTruthy();
      expect(screen.queryByText("Vinland Saga")).toBeNull();
      expect(container.querySelector(".downloads-empty")).toBeNull();
      await fireEvent.input(input, { target: { value: "nothing like this" } });
      expect(novelRow()).toBeNull();
      expect(screen.getByText("No downloads match this search.")).toBeTruthy();
      await fireEvent.input(input, { target: { value: "" } });
      store.closeSearchPalette(false);

      await fireEvent.click(screen.getByRole("button", { name: "Filter downloads" }));
      expect(screen.getByRole("menuitemradio", { name: /All/ }).textContent).toContain("5");
      expect(screen.getByRole("menuitemradio", { name: /Active/ }).textContent).toContain("2");
      await fireEvent.click(screen.getByRole("menuitemradio", { name: /Failed/ }));
      expect(novelRow()).toBeNull();
      expect(screen.getByText("Berserk")).toBeTruthy();

      await fireEvent.click(screen.getByRole("button", { name: "Filter downloads" }));
      await fireEvent.click(screen.getByRole("menuitemradio", { name: /Active/ }));
      expect(novelRow()).toBeTruthy();
      expect(screen.getByText("Vagabond")).toBeTruthy();
      expect(screen.queryByText("Berserk")).toBeNull();
    } finally {
      setNovelDownload("novel-1", null);
    }
  });
  test("offers a novel being saved in the downloads search palette, pointing at its row", async () => {
    setNovelDownload("novel-1", { novelId: "novel-1", title: "Lord of Mysteries", coverUrl: null, pendingIds: ["c2", "c3"], done: 1, total: 3 });
    try {
      render(Downloads);
      await waitFor(() => expect(screen.getByText("Vagabond")).toBeTruthy());

      const results = await createCatalogProvider({ downloads: store.searchDownloads })
        .search({ context: "downloads", query: "mysteries", signal: new AbortController().signal });
      expect(results.map(({ title, description, action }) => ({ title, description, action }))).toEqual([
        { title: "Lord of Mysteries", description: "Saving 1 / 3", action: { kind: "download", novelId: "novel-1" } },
      ]);
    } finally {
      setNovelDownload("novel-1", null);
    }
  });
  test("leaving during the pre-pause poll keeps the acknowledged pause and cannot restart polling", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const base = gqlMock.getMockImplementation()!;
    const timerSpy = vi.spyOn(globalThis, "setTimeout");
    const pollTimers = () => timerSpy.mock.calls.filter(([, delay]) => delay === 2000 || delay === 8000).length;
    let deliverPoll!: () => void;
    const oldPoll = new Promise<void>((resolve) => { deliverPoll = resolve; });
    let statusRequests = 0;
    let inFlight = 0;
    let mostInFlight = 0;
    let pauseAcknowledged = false;
    gqlMock.mockImplementation(async (query, variables) => {
      if (query.includes("GetDownloadStatus")) {
        const requestNumber = ++statusRequests;
        inFlight += 1;
        mostInFlight = Math.max(mostInFlight, inFlight);
        try {
          const snapshot = await base(query, variables);
          if (requestNumber === 2) await oldPoll;
          return snapshot;
        } finally {
          inFlight -= 1;
        }
      }
      const response = await base(query, variables);
      if (query.includes("mutation DequeueDownload") && variables?.chapterId === 327) pauseAcknowledged = true;
      return response;
    });
    try {
      const { container, unmount } = render(Downloads);
      await vi.advanceTimersByTimeAsync(2000);
      expect(statusRequests).toBe(2);
      expect(inFlight).toBe(1);
      const row = container.querySelector<HTMLElement>('[data-download-chapter-id="327"]')!;
      await fireEvent.click(within(row).getByRole("button", { name: "Pause" }));
      await vi.advanceTimersByTimeAsync(8000);
      expect(pauseAcknowledged).toBe(true);
      expect(store.pausedDownloads.map((item) => item.chapterId)).toEqual([327]);
      expect(statusRequests).toBe(2); // No parallel GET while the previous timer's GET is still pending.
      expect(mostInFlight).toBe(1);

      unmount();
      const timersBeforeDelivery = pollTimers();
      deliverPoll();
      await vi.advanceTimersByTimeAsync(16000);
      expect.soft(store.pausedDownloads.map((item) => item.chapterId)).toEqual([327]);
      expect.soft(statusRequests).toBe(2);
      expect.soft(pollTimers()).toBe(timersBeforeDelivery);
      expect(inFlight).toBe(0);
    } finally {
      deliverPoll();
      cleanup();
      timerSpy.mockRestore();
      vi.useRealTimers();
      gqlMock.mockImplementation(base);
    }
  });


});
