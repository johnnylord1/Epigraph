import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("../startupClient", () => ({
  LIBRARY_GQL_TIMEOUT_MS: 60_000,
  getServerUrl: () => "http://127.0.0.1:4567",
  gql: request.gql,
}));
vi.mock("../../store/state.svelte", () => ({ store: { runtimeResolvedLocalProfileId: "main" } }));

interface FakeChapter { id: number; read: boolean; readAt: number; fetchedAt: number; uploaded: number; downloaded: boolean }
interface FakeWork { id: number; url: string; inLibrary: boolean; fetchedAt: number; chapters: FakeChapter[] }

const NOW = 1_800_000_000;
let works: FakeWork[];
let asked: Array<{ name: string; variables: any }>;

function details(work: FakeWork) {
  return { id: work.id, title: `Work ${work.id}`, url: work.url, inLibrary: true, chaptersLastFetchedAt: String(work.fetchedAt) };
}

function numbers(work: FakeWork) {
  const last = (key: "fetchedAt" | "uploaded") => Math.max(...work.chapters.map((chapter) => chapter[key]));
  const lastRead = work.chapters.filter((chapter) => chapter.read).at(-1);
  return {
    id: work.id,
    url: work.url,
    chaptersLastFetchedAt: String(work.fetchedAt),
    unreadCount: work.chapters.filter((chapter) => !chapter.read).length,
    chapters: { totalCount: work.chapters.length },
    latestFetchedChapter: work.chapters.length ? { fetchedAt: String(last("fetchedAt")) } : null,
    latestUploadedChapter: work.chapters.length ? { uploadDate: String(last("uploaded")) } : null,
    lastReadChapter: lastRead ? { lastReadAt: String(lastRead.readAt) } : null,
  };
}

const downloads = (work: FakeWork) => work.chapters.filter((chapter) => chapter.downloaded).length;
const whole = (work: FakeWork) => ({ ...details(work), ...numbers(work), downloadCount: downloads(work) });

/** Answers the library queries the way Suwayomi does, even an empty id list, which means no filter. */
function serve(query: string, variables: any = {}) {
  const name = /query (\w+)/.exec(query)![1]!;
  asked.push({ name, variables });
  const library = works.filter((work) => work.inLibrary);
  const chapters = works.flatMap((work) => work.chapters.map((chapter) => ({ ...chapter, mangaId: work.id })));
  const since = Number(variables.since);
  switch (name) {
    case "GetLibrary":
      return { mangas: { totalCount: library.length, nodes: library.slice(0, variables.first).map(whole) } };
    case "GetLibraryDetails":
      return { mangas: { nodes: library.map(details) } };
    case "GetLibraryChapterNumbers":
      return { mangas: { nodes: works.filter((work) => variables.ids.includes(work.id)).map(numbers) } };
    case "GetLibraryDownloaded":
      return { chapters: { nodes: chapters.filter((chapter) => chapter.downloaded).map(({ mangaId }) => ({ mangaId })) } };
    case "GetLibraryReadSince":
      return { chapters: { nodes: chapters.filter((chapter) => chapter.readAt >= since).map(({ mangaId, readAt }) => ({ mangaId, lastReadAt: String(readAt) })) } };
    case "GetLibraryFetchedSince":
      return { chapters: { nodes: chapters.filter((chapter) => chapter.fetchedAt >= since).map(({ mangaId, fetchedAt }) => ({ mangaId, fetchedAt: String(fetchedAt) })) } };
    case "GetLibraryEdited":
      return { chapters: { nodes: chapters.filter((chapter) => variables.ids.length === 0 || variables.ids.includes(chapter.id)).map(({ mangaId }) => ({ mangaId })) } };
    default:
      throw new Error(`Unexpected ${name}`);
  }
}

/** The work read last: always read again, as more may have happened within that same second. */
const LAST_READ = 4;
const MARK_READ = "mutation MarkChapterRead($id: Int!) { updateChapter(input: { id: $id }) { chapter { id } } }";
const truth = () => works.filter((work) => work.inLibrary).map(whole);
const namesAsked = () => asked.map((entry) => entry.name);
const idsRead = () => asked.filter((entry) => entry.name === "GetLibraryChapterNumbers").flatMap((entry) => entry.variables.ids);

function fill(count: number) {
  works = Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    url: `/w/${index + 1}`,
    inLibrary: true,
    fetchedAt: NOW - 90_000,
    chapters: Array.from({ length: index % 4 }, (_, chapter) => ({
      id: (index + 1) * 10 + chapter,
      read: chapter === 0 && index % 3 === 0,
      readAt: chapter === 0 && index % 3 === 0 ? NOW - 80_000 - index : 0,
      fetchedAt: NOW - 90_000 - index,
      uploaded: (NOW - 90_000 - index) * 1000,
      downloaded: index % 7 === 0,
    })),
  }));
}

async function start() {
  vi.resetModules();
  return { ...(await import("./readLibrary")), ...(await import("./chapterNumbers")) };
}

describe("reading the library", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW * 1000);
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    });
    asked = [];
    request.gql.mockReset();
    request.gql.mockImplementation(async (query: string, variables: any) => serve(query, variables));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks for a small library whole, every time", async () => {
    fill(40);
    const { readLibraryWorks } = await start();
    expect(await readLibraryWorks()).toEqual(truth());
    expect(await readLibraryWorks()).toEqual(truth());
    expect(namesAsked()).toEqual(["GetLibrary", "GetLibrary"]);
  });

  it("reads a large library in groups, with the same answer", async () => {
    fill(450);
    const { readLibraryWorks } = await start();
    expect(await readLibraryWorks()).toMatchObject(truth());
    const groups = asked.filter((entry) => entry.name === "GetLibraryChapterNumbers");
    expect(groups.map((entry) => entry.variables.ids.length)).toEqual([100, 100, 100, 100, 50]);
  });

  it("then reads only the works that changed, also after the app starts again", async () => {
    fill(450);
    await (await start()).readLibraryWorks();
    asked = [];
    vi.setSystemTime((NOW + 5_000) * 1000);

    works[10]!.chapters[1]!.readAt = NOW + 4_000;
    works[10]!.chapters[1]!.read = true;
    works[21]!.chapters.push({ id: 9_999, read: false, readAt: 0, fetchedAt: NOW + 4_500, uploaded: (NOW + 4_400) * 1000, downloaded: true });
    works[30]!.inLibrary = false;
    works.push({ id: 900, url: "/w/900", inLibrary: true, fetchedAt: NOW, chapters: [] });

    const { readLibraryWorks } = await start();
    expect(await readLibraryWorks()).toMatchObject(truth());
    expect(idsRead().sort((a: number, b: number) => a - b)).toEqual([LAST_READ, 11, 22, 900]);
    expect(namesAsked()).not.toContain("GetLibrary");
  });

  it("follows a chapter marked read or unread here, which leaves no date", async () => {
    fill(450);
    const { readLibraryWorks, noteChapterEdits, notedChapterEdits } = await start();
    await readLibraryWorks();
    asked = [];

    works[2]!.chapters[1]!.read = true;
    noteChapterEdits(MARK_READ, { id: works[2]!.chapters[1]!.id });
    expect(await readLibraryWorks()).toMatchObject(truth());
    expect(idsRead()).toEqual([3, LAST_READ]);
    expect(notedChapterEdits()).toEqual([]);
  });

  it("does not take every chapter as edited when none was", async () => {
    fill(450);
    const { readLibraryWorks } = await start();
    await readLibraryWorks();
    asked = [];
    await readLibraryWorks();
    expect(idsRead()).toEqual([LAST_READ]);
  });

  it("does not trust the numbers of an id that now belongs to another work", async () => {
    fill(450);
    const { readLibraryWorks } = await start();
    await readLibraryWorks();
    works[5]!.url = "/w/restored";
    works[5]!.chapters = [];
    expect(await readLibraryWorks()).toMatchObject(truth());
  });

  it("finds works that changed without a trace a little later and reports them once", async () => {
    fill(450);
    await (await start()).readLibraryWorks();
    works[7]!.chapters[0]!.read = !works[7]!.chapters[0]!.read;

    const { readLibraryWorks, onLibraryWorksOutdated } = await start();
    const outdated = vi.fn();
    onLibraryWorksOutdated(outdated);
    await readLibraryWorks();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(outdated.mock.calls).toEqual([[[8]]]);
    expect(await readLibraryWorks()).toMatchObject(truth());
  });

  it("leaves a whole library fetched again to the later comparison", async () => {
    fill(450);
    const { readLibraryWorks } = await start();
    await readLibraryWorks();
    asked = [];
    for (const work of works) work.fetchedAt = NOW + 10;
    await readLibraryWorks();
    expect(idsRead()).toEqual([LAST_READ]);
    asked = [];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(idsRead()).toHaveLength(450);
    asked = [];
    await readLibraryWorks();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(idsRead()).toEqual([LAST_READ]);
  });

  it("reads all numbers again when asked for an exact answer", async () => {
    fill(450);
    const { readLibraryWorks } = await start();
    await readLibraryWorks();
    works[7]!.chapters[0]!.read = !works[7]!.chapters[0]!.read;
    expect(await readLibraryWorks({ exact: true })).toMatchObject(truth());
  });

  it("keeps an edit for the next read when this one fails", async () => {
    fill(450);
    const { readLibraryWorks, noteChapterEdits, notedChapterEdits } = await start();
    await readLibraryWorks();
    noteChapterEdits(MARK_READ, { id: 31 });
    request.gql.mockRejectedValueOnce(new Error("away"));
    await expect(readLibraryWorks()).rejects.toThrow("away");
    expect(notedChapterEdits()).toEqual([31]);
  });

  it("starts over instead of keeping a very long list of edits, or an edit it cannot name", async () => {
    fill(450);
    const { readLibraryWorks, noteChapterEdits, loadChapterNumbers } = await start();
    await readLibraryWorks();
    expect(loadChapterNumbers("main::http://127.0.0.1:4567")).not.toBeNull();
    noteChapterEdits("mutation { updateChapters(input: { ids: [1] }) { clientMutationId } }");
    expect(loadChapterNumbers("main::http://127.0.0.1:4567")).toBeNull();
    await readLibraryWorks();
    noteChapterEdits(MARK_READ, { ids: Array.from({ length: 1_001 }, (_, id) => id) });
    expect(loadChapterNumbers("main::http://127.0.0.1:4567")).toBeNull();
  });
});
