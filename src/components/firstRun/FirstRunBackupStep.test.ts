import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBackupWorkflow, type BackupInspection } from "../../lib/backup/backupWorkflow";
import { applyAppLanguage, translate } from "../../lib/i18n/runtime";
import FirstRunBackupStep from "./FirstRunBackupStep.svelte";

const deps = vi.hoisted(() => ({ manga: null as null | Record<string, unknown>, calls: [] as string[] }));
vi.mock("../../lib/backup/mangaRestoreDependencies", () => ({
  createProductionMangaDependencySession: async () => deps.manga ?? ({ inspect: async () => ({
    repositories: [], requiredRepositories: [], extensions: [], warnings: [],
    sources: [{ orphanSourceId: "old", sourceName: "Shared source", candidates: [{ sourceId: "new", displayName: "New source" }] }],
  }) }),
}));
vi.mock("../../lib/backup/restoreDependencies", () => ({
  createProductionNovelDependencySession: async () => ({ inspect: async () => ({ plugins: [] }) }),
}));

// The dependency panels inspect as soon as they open; restoring waits until they are done.
/* A file shows as soon as its reading starts; the review opens once every file was read. */
async function reviewWhenRead() {
  const review = screen.getByRole("button", { name: "Review import" });
  await waitFor(() => expect(review.hasAttribute("disabled")).toBe(false));
  await fireEvent.click(review);
}

async function restoreAllWhenReady() {
  const restore = screen.getByRole("button", { name: "Restore all" });
  await waitFor(() => expect(restore.hasAttribute("disabled")).toBe(false));
  await fireEvent.click(restore);
}

afterEach(() => { cleanup(); applyAppLanguage("en"); deps.manga = null; deps.calls = []; });

const inspection: BackupInspection = {
  plan: null,
  workCount: 50,
  chapterCount: 900,
  repositoryCount: 1,
  extensionCount: 4,
  conflictCount: 2,
  libraryKinds: ["manga", "novels"],
  needsSourceKinds: ["manga", "novels"],
};

describe("FirstRunBackupStep", () => {
  it("localizes inspection failures and refreshes their presentation when the language changes", async () => {
    applyAppLanguage("pt-BR");
    const workflow = createBackupWorkflow({ inspect: async () => { throw new Error("raw English backend failure"); }, restore: async () => {} });
    render(FirstRunBackupStep, { props: { workflow, picker: async () => [new File(["bad"], "broken.zip")] } });
    await fireEvent.click(screen.getByRole("button", { name: translate("firstRun.backup.add") }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(translate("outcomes.invalidBackup"));
    expect(alert.textContent).not.toContain("raw English");
    applyAppLanguage("es");
    await waitFor(() => expect(alert.textContent).toContain(translate("outcomes.invalidBackup")));
    expect(screen.getByRole("button", { name: translate("firstRun.backup.reviewImport") }).hasAttribute("disabled")).toBe(true);
  });

  it("shows only a spinner on a backup until it is read", async () => {
    let finish = (_: BackupInspection) => {};
    const workflow = createBackupWorkflow({ inspect: () => new Promise((resolve) => { finish = resolve; }), restore: async () => {} });
    render(FirstRunBackupStep, { props: { workflow, picker: async () => [new File(["slow"], "slow.tachibk")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    const row = (await screen.findByText("slow.tachibk")).closest(".backup-row")!;
    const spinner = row.querySelector('[role="status"]');
    expect(spinner?.getAttribute("aria-label")).toBe("Reading…");
    expect(row.textContent).not.toContain("Reading…");
    finish(inspection);
    await waitFor(() => expect(row.querySelector('[role="status"]')).toBeNull());
    expect(row.textContent).toContain("Read");
  });

  it("keeps each backup's source choices independent and attributes them to its content key", async () => {
    const setMangaChoices = vi.fn();
    const workflow = Object.assign(createBackupWorkflow({ inspect: async () => ({ ...inspection, libraryKinds: ["manga"] }), restore: async () => {} }), { setMangaChoices });
    const selected = [new File(["a"], "a.tachibk"), new File(["b"], "b.tachibk")];
    const entries = await workflow.inspectFiles(selected);
    render(FirstRunBackupStep, { props: { workflow, picker: async () => selected } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("b.tachibk");
    await reviewWhenRead();
    await waitFor(() => expect(screen.getAllByRole("combobox", { name: /Shared source/ })).toHaveLength(2));
    const selects = screen.getAllByRole("combobox", { name: /Shared source/ }) as HTMLSelectElement[];
    await fireEvent.change(selects[0], { target: { value: "skip" } });
    expect(setMangaChoices).toHaveBeenLastCalledWith({ old: { mode: "skip" } }, entries[0].key);
    expect(selects[0].value).toBe("skip");
    expect(selects[1].value).toBe("preserve");
  });
  it("lists the dependencies while replacements are still being looked up, then offers them", async () => {
    let found!: (plan: unknown) => void;
    const plan = { repositories: [], requiredRepositories: [], extensions: [], warnings: [],
      sources: [{ orphanSourceId: "old", sourceName: "Gone source", candidates: [], notSearched: true }] };
    deps.manga = { inspect: async () => plan, suggest: () => new Promise(resolve => { found = resolve; }) };
    const workflow = Object.assign(createBackupWorkflow({ inspect: async () => ({ ...inspection, libraryKinds: ["manga"] }), restore: async () => {} }), { setMangaChoices: vi.fn() });
    render(FirstRunBackupStep, { props: { workflow, picker: async () => [new File(["a"], "a.tachibk")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await reviewWhenRead();
    await screen.findByRole("status", { name: translate("restoreDeps.searchingReplacements") });
    expect(screen.getByRole("button", { name: "Restore all" }).hasAttribute("disabled")).toBe(false);
    found({ ...plan, sources: [{ orphanSourceId: "old", sourceName: "Gone source", candidates: [{ sourceId: "new", displayName: "New source" }] }] });
    await screen.findByRole("combobox", { name: /Gone source/ });
    expect(screen.queryByRole("status", { name: translate("restoreDeps.searchingReplacements") })).toBeNull();
    deps.manga = null;
  });
  it("reads a backup again on request when the server stayed silent", async () => {
    let attempt = 0;
    let silent!: (error: Error) => void;
    const workflow = createBackupWorkflow({ inspect: () => {
      if (++attempt > 1) return Promise.resolve(inspection);
      return new Promise((_, reject) => { silent = reject; });
    }, restore: async () => {} });
    render(FirstRunBackupStep, { props: { workflow, picker: async () => [new File(["a"], "a.tachibk")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("a.tachibk");
    silent(Error("RESTORE_SERVER_SILENT"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(translate("outcomes.serverStarting")));
    await fireEvent.click(screen.getByRole("button", { name: translate("firstRun.sources.retry") }));
    await screen.findByText(translate("firstRun.backup.read"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("presents domain warnings before advancing after a successful restore", async () => {
    const onRestored = vi.fn();
    const workflow = Object.assign(createBackupWorkflow({ inspect: async () => ({ ...inspection, libraryKinds: ["novels"] }), restore: async () => {} }),
      { warnings: () => ({ novels: ["CURRENT_STATE_PRESERVED"] }) });
    render(FirstRunBackupStep, { props: { workflow, onRestored, picker: async () => [new File(["warnings"], "warnings.zip")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("warnings.zip");
    await reviewWhenRead();
    await restoreAllWhenReady();
    await screen.findByText(translate("outcomes.statePreserved"));
    expect(onRestored).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onRestored).toHaveBeenCalledOnce();
  });
  it("detaches presentation without cancelling accepted work or advancing an unmounted screen", async () => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const onRestored = vi.fn();
    const execute = vi.fn(async () => { await pending; });
    const workflow = createBackupWorkflow({ inspect: async () => ({ ...inspection, libraryKinds: ["books"] }), restore: execute });
    const view = render(FirstRunBackupStep, { props: { workflow, onRestored, picker: async () => [new File(["detach"], "detach.epigraphbk")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("detach.epigraphbk");
    await reviewWhenRead();
    await fireEvent.click(screen.getByRole("button", { name: "Restore all" }));
    await waitFor(() => expect(execute).toHaveBeenCalledOnce());
    view.unmount();
    expect(workflow.snapshot()).toMatchObject({ running: true, cancelled: false });
    release();
    await waitFor(() => expect(workflow.snapshot().running).toBe(false));
    expect(Object.values(workflow.snapshot().units)).toEqual(["succeeded"]);
    expect(onRestored).not.toHaveBeenCalled();
  });
  it("cancels future files without reporting a completed restore", async () => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const calls: string[] = [];
    const onRestored = vi.fn();
    const workflow = createBackupWorkflow({ inspect: async () => ({ ...inspection, libraryKinds: ["books"] }),
      restore: async entry => { calls.push(entry.name); await pending; } });
    render(FirstRunBackupStep, { props: { workflow, onRestored, picker: async () => [new File(["a"], "a.epigraphbk"), new File(["b"], "b.epigraphbk")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("b.epigraphbk");
    await fireEvent.click(await screen.findByRole("button", { name: "Review import" }));
    await fireEvent.click(screen.getByRole("button", { name: "Restore all" }));
    await waitFor(() => expect(calls).toEqual(["a.epigraphbk"]));
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    release();
    await waitFor(() => expect(Object.values(workflow.snapshot().units)).toEqual(["succeeded", "cancelled"]));
    expect(onRestored).not.toHaveBeenCalled();
    expect(calls).toEqual(["a.epigraphbk"]);
    await restoreAllWhenReady();
    await waitFor(() => expect(onRestored).toHaveBeenCalledOnce());
    expect(calls).toEqual(["a.epigraphbk", "b.epigraphbk"]);
    expect(workflow.snapshot().cancelled).toBe(false);
  });
  it.each([false, true])("distinguishes blocked readiness from cancellation before any writes (cancel: %s)", async cancel => {
    const preflight = Promise.withResolvers<boolean>();
    const ready = vi.fn<() => Promise<boolean>>().mockReturnValueOnce(preflight.promise).mockResolvedValue(true);
    const write = vi.fn(async () => {});
    const onRestored = vi.fn();
    const workflow = createBackupWorkflow({
      inspect: async () => ({ ...inspection, libraryKinds: ["books"] }),
      ready,
      restore: write,
    });
    render(FirstRunBackupStep, { props: {
      workflow, onRestored, picker: async () => [new File(["preflight"], "preflight.epigraphbk")],
    } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("preflight.epigraphbk");
    await reviewWhenRead();
    await restoreAllWhenReady();
    await waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    expect(write).not.toHaveBeenCalled();
    if (cancel) await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    preflight.resolve(false);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(translate(cancel ? "outcomes.cancelled" : "outcomes.dependencies"));
    expect(write).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();

    if (cancel) {
      expect(Object.values(workflow.snapshot().units)).toEqual(["cancelled"]);
      expect(screen.getByRole("button", { name: "Back" }).hasAttribute("disabled")).toBe(false);
      expect(ready).toHaveBeenCalledTimes(1);
    }
    await restoreAllWhenReady();
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1));
    expect(write).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledTimes(2);
  });
  it("moves from focused selection to review and reports real restore progress", async () => {
    const onRestored = vi.fn();
    const workflow = createBackupWorkflow({
      inspect: vi.fn(async () => inspection),
      restore: vi.fn(async (_entry, onProgress) => {
        onProgress(0.4);
        onProgress(1);
      }),
    });
    const selected = new File(["backup"], "mihon.tachibk", { lastModified: 1 });
    render(FirstRunBackupStep, { props: { workflow, picker: async () => [selected], onRestored } });

    expect(screen.getByRole("heading", { name: "Restore your backups" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Review import" }).hasAttribute("disabled")).toBe(true);

    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    expect(await screen.findByText("mihon.tachibk")).toBeTruthy();

    await reviewWhenRead();
    expect(screen.getByRole("heading", { name: "Review the import" })).toBeTruthy();
    expect(screen.getByText("50")).toBeTruthy();
    expect(screen.getByText("4")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("Comics, novels")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Installed with the restore" })).toBeTruthy();

    await restoreAllWhenReady();
    await waitFor(() => expect(onRestored).toHaveBeenCalledWith({
      hasLibrary: true,
      needsSourceKinds: ["manga", "novels"],
      sourceTypes: ["manga", "novels"],
    }));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });

  it("lists the repositories and extensions it will install, then installs them before restoring", async () => {
    const before = { repositories: [], requiredRepositories: ["https://example.test/repo/index.min.json"],
      repositoryNames: { "https://example.test/repo/index.min.json": "Example repo" }, extensions: [], sources: [], warnings: [] };
    const afterRepo = { ...before, repositories: [{ id: "store", indexUrl: "https://example.test/repo/index.min.json" }],
      extensions: [{ packageName: "pkg.example", storeId: "store", isInstalled: false, name: "Tachiyomi: Example", language: "en", iconUrl: null }] };
    const installed = { ...afterRepo, extensions: [{ ...afterRepo.extensions[0], isInstalled: true }] };
    deps.manga = {
      inspect: async () => before,
      addRepositories: async (urls: string[]) => { deps.calls.push(`repo:${urls.join()}`); return { plan: afterRepo, failed: [] }; },
      installMany: async (approvals: Array<{ packageName: string }>) => { deps.calls.push(`install:${approvals.map(a => a.packageName).join()}`); return installed; },
    };
    const workflow = createBackupWorkflow({ inspect: async () => ({ ...inspection, libraryKinds: ["manga"] }),
      restore: async () => { deps.calls.push("restore"); } });
    render(FirstRunBackupStep, { props: { workflow, picker: async () => [new File(["m"], "m.tachibk")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("m.tachibk");
    await reviewWhenRead();
    expect(await screen.findByText("Example repo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add|Install all/ })).toBeNull();
    await restoreAllWhenReady();
    await waitFor(() => expect(deps.calls).toEqual(["repo:https://example.test/repo/index.min.json", "install:pkg.example", "restore"]));
    expect(screen.getByText("Example")).toBeTruthy();
  });

  it("waits for Continue when a repository of the backup could not be added, so its reason can be read", async () => {
    const url = "https://example.test/gone/index.min.json";
    const plan = { repositories: [], requiredRepositories: [url], repositoryNames: { [url]: "Gone repo" }, extensions: [], sources: [], warnings: [] };
    deps.manga = { inspect: async () => plan, addRepositories: async () => ({ plan, failed: [url] }) };
    const onRestored = vi.fn();
    const workflow = createBackupWorkflow({ inspect: async () => ({ ...inspection, libraryKinds: ["manga"] }), restore: async () => {} });
    render(FirstRunBackupStep, { props: { workflow, onRestored, picker: async () => [new File(["g"], "g.tachibk")] } });
    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    await screen.findByText("g.tachibk");
    await reviewWhenRead();
    await screen.findByText("Gone repo");
    await restoreAllWhenReady();
    const proceed = await screen.findByRole("button", { name: "Continue" });
    expect(screen.getByText(translate("firstRun.backup.repositoryUnavailable"))).toBeTruthy();
    expect(onRestored).not.toHaveBeenCalled();
    await fireEvent.click(proceed);
    expect(onRestored).toHaveBeenCalledOnce();
  });

  it("keeps invalid files visible and excludes them from review readiness", async () => {
    const workflow = createBackupWorkflow({
      inspect: vi.fn(async () => { throw new Error("Unsupported archive"); }),
      restore: vi.fn(),
    });
    render(FirstRunBackupStep, {
      props: { workflow, picker: async () => [new File(["bad"], "broken.zip")] },
    });

    await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
    expect((await screen.findByRole("alert")).textContent).toContain(translate("outcomes.invalidBackup"));
    expect(screen.getByRole("button", { name: "Review import" }).hasAttribute("disabled")).toBe(true);
  });
});
