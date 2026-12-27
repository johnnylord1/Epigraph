import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, expect, it, vi } from "vitest";
import { createFirstRunSourcesWorkflow, type FirstRunRepository } from "../../lib/setup/firstRunSourcesWorkflow";
import { store } from "../../store/state.svelte";
import FirstRunSourcesStep from "./FirstRunSourcesStep.svelte";
import { applyAppLanguage } from "../../lib/i18n/runtime";

afterEach(() => { cleanup(); applyAppLanguage("en"); });

it("updates the repository hint with the selected app language", async () => {
  const workflow = createFirstRunSourcesWorkflow({ addRepository: vi.fn(), installExtension: vi.fn() });
  render(FirstRunSourcesStep, { props: { workflow } });
  applyAppLanguage("pt-BR");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "URL do repositório" }).getAttribute("placeholder")).toBe("Cole o link do repositório"));
  applyAppLanguage("en");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Repository URL" }).getAttribute("placeholder")).toBe("Paste a repository link"));
});

it("only shows the empty state after repository loading finishes", async () => {
  let finish!: (repositories: FirstRunRepository[]) => void;
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(), installExtension: vi.fn(),
    loadRepositories: () => new Promise((resolve) => { finish = resolve; }),
  });
  render(FirstRunSourcesStep, { props: { workflow } });
  expect(screen.queryByText("Add a repository to see its extensions.")).toBeNull();
  finish([]);
  expect(await screen.findByText("Add a repository to see its extensions.")).toBeTruthy();
});

it("shows the GitHub owner avatar beside a readable repository name", async () => {
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(), installExtension: vi.fn(),
    loadRepositories: async () => [{
      id: "community", kind: "novels", name: "owner/novel-sources",
      url: "https://owner.github.io/novel-sources/plugins.min.json", extensions: [],
    }],
  });
  const { container } = render(FirstRunSourcesStep, { props: { workflow, requiredKinds: ["novels"] } });

  expect(await screen.findByText("owner/novel-sources")).toBeTruthy();
  expect(container.querySelector<HTMLImageElement>(".fr-repo-avatar img")?.src)
    .toBe("https://github.com/owner.png?size=64");
});

it("uses the compact repository and extension workflow without nested Browse chrome", async () => {
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(async (kind, url): Promise<FirstRunRepository> => ({
      id: "repo", kind, url, name: "Keiyoushi",
      extensions: [{ id: "ext", name: "MangaDex", lang: "en", version: "1.2", iconUrl: null, installed: false, status: "idle" }],
    })),
    installExtension: vi.fn(async () => undefined),
  });
  const onContinue = vi.fn();
  const { container } = render(FirstRunSourcesStep, { props: { workflow, requiredKinds: ["manga"], onContinue } });

  expect(screen.getByRole("heading", { name: "Add repositories and extensions" })).toBeTruthy();
  expect(container.querySelector(".browse-topbar, .sources-page, .rail")).toBeNull();
  const add = screen.getByRole("button", { name: "Add" });
  expect(add.hasAttribute("disabled")).toBe(true);
  await fireEvent.input(screen.getByRole("textbox", { name: "Repository URL" }), { target: { value: "https://repo.test/index.min.json" } });
  await fireEvent.click(add);
  expect(await screen.findByText("MangaDex")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(true);
  await fireEvent.click(screen.getByRole("button", { name: "Install MangaDex" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(false));
  await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(onContinue).toHaveBeenCalledOnce();
});

it("bounds large catalogs, supports searching, and does not offer to install an entire unfiltered repository", async () => {
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(), installExtension: vi.fn(),
    loadRepositories: async () => [{ id: "large", kind: "manga", name: "Large", url: "https://large.test", extensions: Array.from({ length: 30 }, (_, index) => ({ id: `ext-${index}`, name: `Extension ${index}`, lang: "en", version: "1", iconUrl: null, installed: false, status: "idle" as const })) }],
  });
  render(FirstRunSourcesStep, { props: { workflow, requiredKinds: ["manga"] } });
  await screen.findByText("Large");
  expect(screen.queryByRole("button", { name: "Install all" })).toBeNull();
  expect(screen.getAllByRole("button", { name: /^Install Extension/ })).toHaveLength(12);
  await fireEvent.input(screen.getByRole("searchbox", { name: "Search extensions" }), { target: { value: "Extension 29" } });
  expect(screen.getAllByRole("button", { name: /^Install Extension/ })).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Install Extension 29" })).toBeTruthy();
});

it("shows installation progress and leaves the step free, then exposes a retry after failure", async () => {
  let rejectInstall!: (cause: Error) => void;
  const installExtension = vi.fn().mockImplementationOnce(() => new Promise((_, reject) => { rejectInstall = reject; })).mockResolvedValue(undefined);
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(), installExtension,
    loadRepositories: async () => [{ id: "repo", kind: "manga", name: "Repo", url: "https://repo.test", extensions: [{ id: "ext", name: "Extension", lang: "en", version: "1", iconUrl: null, installed: false, status: "idle" }] }],
  });
  const onBack = vi.fn();
  render(FirstRunSourcesStep, { props: { workflow, onBack } });
  await screen.findByText("Repo");
  await waitFor(() => expect(screen.getByRole("button", { name: "Install Extension" }).hasAttribute("disabled")).toBe(false));
  await fireEvent.click(screen.getByRole("button", { name: "Install Extension" }));
  expect(await screen.findByText("Installing…")).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(onBack).toHaveBeenCalledOnce();
  rejectInstall(new Error("Connection interrupted"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Install Extension" }).hasAttribute("disabled")).toBe(false));
  expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(true);
  await fireEvent.click(screen.getByRole("button", { name: "Install Extension" }));
  expect(await screen.findByText("Installed")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(false);
});

it("installs every extension clicked while another one is still installing, one at a time", async () => {
  const releases: Array<() => void> = [];
  const installExtension = vi.fn(() => new Promise<void>((resolve) => { releases.push(resolve); }));
  const extension = { lang: "en", version: "1", iconUrl: null, installed: false, status: "idle" as const };
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(), installExtension,
    loadRepositories: async () => [{ id: "repo", kind: "manga", name: "Repo", url: "https://repo.test", extensions: [
      { ...extension, id: "a", name: "Alpha" }, { ...extension, id: "b", name: "Beta" },
    ] }],
  });
  const onContinue = vi.fn();
  render(FirstRunSourcesStep, { props: { workflow, onContinue } });
  const alpha = await screen.findByRole("button", { name: "Install Alpha" });
  await waitFor(() => expect(alpha.hasAttribute("disabled")).toBe(false));
  await fireEvent.click(alpha);
  await fireEvent.click(screen.getByRole("button", { name: "Install Beta" }));
  expect(screen.getAllByText("Installing…")).toHaveLength(2);
  expect(installExtension).toHaveBeenCalledTimes(1);
  releases[0]();
  await waitFor(() => expect(installExtension).toHaveBeenCalledTimes(2));
  await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(onContinue).toHaveBeenCalledOnce();
  releases[1]();
  await waitFor(() => expect(screen.getAllByText("Installed")).toHaveLength(2));
});

it("opens filled in when the list was read before, and reads it again quietly", async () => {
  const loadRepositories = vi.fn(async (): Promise<FirstRunRepository[]> => [{ id: "repo", kind: "manga", name: "Repo", url: "https://repo.test", extensions: [] }]);
  const workflow = createFirstRunSourcesWorkflow({ addRepository: vi.fn(), installExtension: vi.fn(), loadRepositories });
  await workflow.hydrate();
  const { container } = render(FirstRunSourcesStep, { props: { workflow } });
  expect(screen.getByText("Repo")).toBeTruthy();
  expect(container.querySelector(".fr-skeleton")).toBeNull();
  await waitFor(() => expect(loadRepositories).toHaveBeenCalledTimes(2));
});

it("switches extension catalogs while keeping both repositories visible", async () => {
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(), installExtension: vi.fn(),
    loadRepositories: async () => [
      { id: "comics", kind: "manga", name: "Comics Repo", url: "https://comics.test", extensions: [{ id: "comic-ext", name: "Comic Extension", lang: "en", version: "1", iconUrl: null, installed: false, status: "idle" }] },
      { id: "novels", kind: "novels", name: "Novel Repo", url: "https://novels.test", extensions: [{ id: "novel-ext", name: "Novel Extension", lang: "en", version: "1", iconUrl: null, installed: false, status: "idle" }] },
    ],
  });
  render(FirstRunSourcesStep, { props: { workflow, requiredKinds: ["manga", "novels"] } });
  expect(await screen.findByText("Comics Repo")).toBeTruthy();
  expect(screen.getByText("Novel Repo")).toBeTruthy();
  expect(screen.getByText("Comic Extension")).toBeTruthy();
  expect(screen.queryByText("Novel Extension")).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: "Books" }));
  expect(await screen.findByText("Novel Repo")).toBeTruthy();
  expect(screen.getByText("Comics Repo")).toBeTruthy();
  expect(screen.getByText("Novel Extension")).toBeTruthy();
  expect(screen.queryByText("Comic Extension")).toBeNull();
});

it("says which filter hides the only matches of a search, and lifts it on click", async () => {
  const base = { version: "1", iconUrl: null, installed: false, status: "idle" as const };
  const workflow = createFirstRunSourcesWorkflow({
    addRepository: vi.fn(), installExtension: vi.fn(),
    loadRepositories: async () => [{ id: "comics", kind: "manga" as const, name: "Comics Repo", url: "https://comics.test", extensions: [
      { ...base, id: "plain", name: "Plain", lang: "en" },
      { ...base, id: "lanterna", name: "Lanterna", lang: "pt-BR" },
      { ...base, id: "dex", name: "MangaDex", lang: "all", nsfw: true },
    ] }],
  });
  render(FirstRunSourcesStep, { props: { workflow, requiredKinds: ["manga"] } });
  await screen.findByText("Plain");
  const search = screen.getByRole("searchbox");
  await fireEvent.input(search, { target: { value: "lanterna" } });
  expect(screen.getByText("Only extensions in other languages match.")).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "All languages" }));
  expect(screen.getByText("Lanterna")).toBeTruthy();

  await fireEvent.input(search, { target: { value: "mangadex" } });
  expect(screen.getByText("Only adult (18+) extensions match.")).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "Show adult (18+) extensions" }));
  expect(await screen.findByText("MangaDex")).toBeTruthy();
  store.settings.showNsfw = false;
});

it("explains under the field that a text is not a repository link, without asking the server", async () => {
  const addRepository = vi.fn();
  const workflow = createFirstRunSourcesWorkflow({ addRepository, installExtension: vi.fn(), loadRepositories: async () => [] });
  render(FirstRunSourcesStep, { props: { workflow, requiredKinds: ["manga"] } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Add" }).hasAttribute("disabled")).toBe(false));
  await fireEvent.input(screen.getByRole("textbox", { name: "Repository URL" }), { target: { value: "not a link" } });
  await fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.getByRole("alert").textContent).toContain("That isn't a repository link");
  expect(addRepository).not.toHaveBeenCalled();
});
