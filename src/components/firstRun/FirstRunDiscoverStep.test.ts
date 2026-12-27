import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { translate } from "../../lib/i18n/runtime";
import { afterEach, expect, it, vi } from "vitest";

import { createFirstRunDiscoveryWorkflow } from "../../lib/setup/firstRunDiscoveryWorkflow";
import FirstRunDiscoverStep from "./FirstRunDiscoverStep.svelte";
import { store } from "../../store/state.svelte";

afterEach(cleanup);

it("keeps every pick made while others are saved, and only leaving waits for them", async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const onContinue = vi.fn();
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [], loadNovelSources: async () => [{ id: "novel", name: "Source" }],
    findManga: async () => [],
    findNovels: async () => ["First", "Second", "Third"].map((title) => ({ id: title, path: `/${title}`, title, coverUrl: null, inLibrary: false })),
    addManga: async () => {}, addNovel: () => pending,
  });
  const { container } = render(FirstRunDiscoverStep, { props: { workflow, onContinue } });
  await fireEvent.click(await screen.findByRole("button", { name: "Add First" }));
  await fireEvent.click(screen.getByRole("button", { name: "Add Second" }));
  await fireEvent.click(screen.getByRole("button", { name: "Add Third" }));
  for (const name of ["Back", "Finish setup"]) expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(false);
  await fireEvent.click(screen.getByRole("button", { name: "Finish setup" }));
  expect(onContinue).not.toHaveBeenCalled();
  release();
  await waitFor(() => expect(onContinue).toHaveBeenCalledOnce());
  expect(container.querySelector(".counter-number")?.textContent).toBe("3");
});

it("stays on the step when a title could not be saved, instead of leaving without it", async () => {
  let fail!: (cause: Error) => void;
  const pending = new Promise<void>((_, reject) => { fail = reject; });
  const onContinue = vi.fn();
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "source", name: "Source" }], loadNovelSources: async () => [],
    findManga: async () => [{ id: 1, title: "Lost", coverUrl: null, inLibrary: false }],
    findNovels: async () => [], addManga: () => pending, addNovel: async () => {},
  });
  render(FirstRunDiscoverStep, { props: { workflow, onContinue } });
  await fireEvent.click(await screen.findByRole("button", { name: "Add Lost" }));
  await fireEvent.click(screen.getByRole("button", { name: "Finish setup" }));
  fail(new Error("offline"));
  expect(await screen.findByRole("alert")).toBeTruthy();
  await waitFor(() => expect(screen.getByRole("button", { name: "Finish setup" }).hasAttribute("disabled")).toBe(false));
  expect(onContinue).not.toHaveBeenCalled();
});

it("shows titles that were ready before the step opened, without asking for them again", async () => {
  const findManga = vi.fn(async () => [{ id: 1, title: "Ready title", coverUrl: null, inLibrary: false }]);
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "source", name: "Source" }], loadNovelSources: async () => [],
    findManga, findNovels: async () => [], addManga: async () => {}, addNovel: async () => {},
  });
  await workflow.start();
  render(FirstRunDiscoverStep, { props: { workflow } });
  await waitFor(() => expect(screen.getByText("Ready title")).toBeTruthy());
  expect(findManga).toHaveBeenCalledOnce();
});

it("resolves manga covers through the current server and refreshes a failed image", async () => {
  store.runtimeServerUrl = "http://127.0.0.1:34567";
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "source", name: "Source" }], loadNovelSources: async () => [],
    findManga: async () => [{ id: 1, title: "Cover", coverUrl: "/api/v1/manga/1/thumbnail", inLibrary: false }],
    findNovels: async () => [], addManga: async () => {}, addNovel: async () => {},
  });
  const { container } = render(FirstRunDiscoverStep, { props: { workflow } });
  await screen.findByText("Cover");
  const image = container.querySelector<HTMLImageElement>(".cover img")!;
  expect(image.src).toContain("http://127.0.0.1:34567/api/v1/manga/1/thumbnail");
  await fireEvent.error(image);
  expect(image.hidden).toBe(true);
  store.libraryCoverCacheGeneration += 1;
  await waitFor(() => expect(container.querySelector<HTMLImageElement>(".cover img")!.hidden).toBe(false));
});

it("uses the compact discovery surface and lets setup finish with or without a Library write", async () => {
  const addManga = vi.fn(async () => {});
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "source", name: "MangaDex" }],
    loadNovelSources: async () => [],
    findManga: async (_source, query) => [{ id: 7, title: query ? "Search result" : "Popular title", coverUrl: null, inLibrary: false }],
    findNovels: async () => [],
    addManga,
    addNovel: vi.fn(),
  });
  const onLibraryChange = vi.fn();
  const onContinue = vi.fn();
  const { container } = render(FirstRunDiscoverStep, {
    props: { workflow, onLibraryChange, onContinue },
  });

  expect(screen.getByRole("heading", { name: "Add a few to start" })).toBeTruthy();
  expect(container.querySelector(".browse-topbar, .root--embedded, .rail, .n-topbar")).toBeNull();
  expect(await screen.findByText("Popular title")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Finish setup" }).hasAttribute("disabled")).toBe(false);

  await fireEvent.input(screen.getByRole("searchbox", { name: "Search titles" }), { target: { value: "Search" } });
  await fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(await screen.findByText("Search result")).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "Add Search result" }));

  await waitFor(() => expect(addManga).toHaveBeenCalledOnce());
  await waitFor(() => expect(onLibraryChange).toHaveBeenCalledWith(true));
  expect(screen.getByRole("button", { name: "Finish setup" }).hasAttribute("disabled")).toBe(false);
  await fireEvent.click(screen.getByRole("button", { name: "Finish setup" }));
  expect(onContinue).toHaveBeenCalledOnce();
});

it("shows a retryable empty/error state without blocking setup", async () => {
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "source", name: "Broken" }],
    loadNovelSources: async () => [],
    findManga: async () => { throw new Error("Source unavailable"); },
    findNovels: async () => [],
    addManga: vi.fn(),
    addNovel: vi.fn(),
  });
  render(FirstRunDiscoverStep, { props: { workflow } });

  expect((await screen.findByRole("alert")).textContent).toContain(translate("firstRun.discover.sourcesFailed", { sources: "Broken" }));
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Finish setup" }).hasAttribute("disabled")).toBe(false);
});

it("switches between comic and book recommendations without reloading their sources", async () => {
  const findManga = vi.fn(async () => [{ id: 1, title: "Comic title", coverUrl: null, inLibrary: false }]);
  const findNovels = vi.fn(async () => [{ id: "novel", title: "Novel title", coverUrl: null, inLibrary: false }]);
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "comics", name: "Comic source" }],
    loadNovelSources: async () => [{ id: "novels", name: "Novel source" }],
    findManga, findNovels, addManga: async () => {}, addNovel: async () => {},
  });
  render(FirstRunDiscoverStep, { props: { workflow } });

  expect(await screen.findByText("Comic title")).toBeTruthy();
  expect(screen.queryByText("Novel title")).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: "Books" }));
  expect(screen.getByText("Novel title")).toBeTruthy();
  expect(screen.queryByText("Comic title")).toBeNull();
  expect(findManga).toHaveBeenCalledOnce();
  expect(findNovels).toHaveBeenCalledOnce();
});

it("takes a title picked here back off the shelf on a second click, never one that was already in the library", async () => {
  const removeManga = vi.fn(async (_source: unknown, _result: { id: string | number }) => {});
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "source", name: "MangaDex" }],
    loadNovelSources: async () => [],
    findManga: async () => [
      { id: 1, title: "Picked now", coverUrl: null, inLibrary: false },
      { id: 2, title: "Already kept", coverUrl: null, inLibrary: true },
    ],
    findNovels: async () => [],
    addManga: async () => {},
    addNovel: async () => {},
    removeManga,
  });
  const onLibraryChange = vi.fn();
  const { container } = render(FirstRunDiscoverStep, { props: { workflow, onLibraryChange } });

  expect((await screen.findByRole("button", { name: "Already kept is in the library" })).hasAttribute("disabled")).toBe(true);
  await fireEvent.click(screen.getByRole("button", { name: "Add Picked now" }));
  const takeBack = await screen.findByRole("button", { name: "Take Picked now off your shelf" });
  expect(takeBack.getAttribute("aria-pressed")).toBe("true");
  expect(container.querySelector(".counter-number")?.textContent).toBe("2");

  await fireEvent.click(takeBack);
  await waitFor(() => expect(removeManga).toHaveBeenCalledOnce());
  expect(removeManga.mock.calls[0][1]).toMatchObject({ id: 1 });
  expect(await screen.findByRole("button", { name: "Add Picked now" })).toBeTruthy();
  expect(container.querySelector(".counter-number")?.textContent).toBe("1");
  expect(onLibraryChange).toHaveBeenLastCalledWith(true);
});

it("explains when no extensions are installed instead of claiming installed ones returned nothing", async () => {
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [],
    loadNovelSources: async () => [],
    findManga: async () => [],
    findNovels: async () => [],
    addManga: async () => {},
    addNovel: async () => {},
  });
  render(FirstRunDiscoverStep, { props: { workflow } });
  expect(await screen.findByText(translate("firstRun.discover.noExtensions"))).toBeTruthy();
});

it("keeps the installed-extensions empty copy when sources exist but return no titles", async () => {
  const workflow = createFirstRunDiscoveryWorkflow({
    loadMangaSources: async () => [{ id: "source", name: "MangaDex" }],
    loadNovelSources: async () => [],
    findManga: async () => [],
    findNovels: async () => [],
    addManga: async () => {},
    addNovel: async () => {},
  });
  render(FirstRunDiscoverStep, { props: { workflow } });
  expect(await screen.findByText(translate("firstRun.discover.empty"))).toBeTruthy();
});
