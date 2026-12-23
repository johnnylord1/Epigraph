import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, expect, test, vi } from "vitest";
import {
  analyzeShareImport,
  applyShareImport,
  installShareImportExtension,
  searchWorkInInstalledSources,
} from "../../lib/library/shareImport";
import { buildShareManifest, encodeShareManifest } from "../../lib/library/shareLink";
import LibraryImportModal from "./LibraryImportModal.svelte";

vi.mock("../../lib/library/shareImport", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../lib/library/shareImport")>();
  return {
    ...original,
    analyzeShareImport: vi.fn(original.analyzeShareImport),
    applyShareImport: vi.fn(),
    installShareImportExtension: vi.fn(),
    searchWorkInInstalledSources: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const installedSource = (sourceId: string, name: string) => ({
  sourceId, name, lang: "en", displayName: name, kind: "installed" as const,
  extensionPkgName: null, extensionName: null, extensionInstalled: true,
});

async function chooseWorkAction(title: string, action: string | RegExp) {
  const trigger = screen.getByRole("button", { name: `Actions for ${title}` });
  await fireEvent.click(trigger);
  await fireEvent.click(within(trigger.closest("article")!).getByRole("menuitem", { name: action }));
}

test("keeps the latest selections and choice of source when an installation retry refreshes the import", async () => {
  const manifest = buildShareManifest([
    { title: "Moon Atlas", url: "/moon", sourceId: "100", sourceName: "Shelf" },
    { title: "Paper Voyager", url: "/paper", sourceId: "100", sourceName: "Shelf" },
    { title: "Harbor of Ink", url: "/harbor", sourceId: "200", sourceName: "Dock", repoUrl: "https://example.com/index.json" },
  ]);
  const installed = [installedSource("100", "Shelf"), installedSource("300", "Annex")];
  const refreshed = Promise.withResolvers<void>();
  const { analyzeShareImport: analyze } = await vi.importActual<typeof import("../../lib/library/shareImport")>(
    "../../lib/library/shareImport",
  );
  vi.mocked(analyzeShareImport).mockImplementation(async (input) => {
    const refreshing = vi.mocked(analyzeShareImport).mock.calls.length > 1;
    if (refreshing) await refreshed.promise;
    return analyze(input, {
      loadInventory: async () => ({
        inventory: refreshing ? [...installed, installedSource("200", "Dock")] : installed,
        availableExtensions: [], warnings: [], repoUrls: [],
      }),
      loadLibraryEntries: async () => [],
      loadCategories: async () => [],
    });
  });
  vi.mocked(installShareImportExtension)
    .mockResolvedValueOnce({ installed: false, pkgName: null })
    .mockResolvedValueOnce({ installed: true, pkgName: "fixture.dock" });
  const alternate = { mangaId: 42, title: "Paper Voyager", sourceId: "300", sourceName: "Annex", url: "/paper-alt", similarity: 1 };
  vi.mocked(searchWorkInInstalledSources).mockResolvedValue([alternate]);
  vi.mocked(applyShareImport).mockResolvedValue({ added: 2 });

  const onImported = vi.fn();
  render(LibraryImportModal, {
    props: { rawLink: `epigraph://import?p=${encodeShareManifest(manifest)}`, onImported, onClose: vi.fn() },
  });
  await screen.findByRole("button", { name: "Add repo & install" });
  await chooseWorkAction("Paper Voyager", "Search installed");
  await chooseWorkAction("Paper Voyager", /^Annex.+Paper Voyager$/);

  await fireEvent.click(screen.getByRole("button", { name: "Add repo & install" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't install this extension.");
  expect(screen.getByRole("button", { name: "Add 2 works" })).toBeTruthy();

  await fireEvent.click(screen.getByRole("button", { name: "Add repo & install" }));
  await waitFor(() => expect(analyzeShareImport).toHaveBeenCalledTimes(2));
  await chooseWorkAction("Moon Atlas", "Don't add");
  expect(screen.getByRole("button", { name: "Add 1 work" })).toBeTruthy();

  refreshed.resolve();
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Extensions needed" })).toBeNull());
  const submit = screen.getByRole("button", { name: /^Add \d+ works?$/ });
  expect(submit.textContent, "selection count after refreshing the installed sources").toContain("Add 2 works");
  await fireEvent.click(submit);
  expect(applyShareImport).toHaveBeenCalledTimes(1);
  expect(applyShareImport).toHaveBeenCalledWith([
    expect.objectContaining({ title: "Moon Atlas", selected: false }),
    expect.objectContaining({ title: "Paper Voyager", selected: true, chosenAlternative: alternate }),
    expect.objectContaining({ title: "Harbor of Ink", selected: true, extensionStatus: "installed" }),
  ], []);
  await waitFor(() => expect(onImported).toHaveBeenCalledWith(2));
});
