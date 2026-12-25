import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "@vitest/browser/context";
import { tick } from "svelte";
import { createFirstRunState } from "../../lib/firstRun";
import { DEFAULT_SETTINGS, store } from "../../store/state.svelte";
import { applyAppLanguage, translate } from "../../lib/i18n/runtime";
import { handOver, setAnimationPreference, startHandOver } from "../../lib/motion/motion";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null), convertFileSrc: (path: string) => path }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}), emitTo: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn(async () => new Response("{}", { status: 503 })) }));
vi.mock("../../lib/client", () => ({
  getServerUrl: () => "http://127.0.0.1:0",
  getServerAuthHeader: () => null,
  serverFileUrl: (url: string) => url,
  thumbUrl: (url: string) => url,
  gql: vi.fn(async () => ({ sources: { nodes: [] }, trackers: { nodes: [{ id: 1, name: "AniList", isLoggedIn: false }] }, mangas: { nodes: [] }, trackRecords: { nodes: [] }, extensions: { nodes: [] }, settings: {} })),
  gqlUpload: vi.fn(async () => ({})),
}));
vi.mock("../../lib/setup/firstRunDiscoveryWorkflow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/setup/firstRunDiscoveryWorkflow")>();
  return {
    ...actual,
    createProductionFirstRunDiscoveryWorkflow: () => actual.createFirstRunDiscoveryWorkflow({
      loadMangaSources: async () => [{ id: "fixture-comics", name: "Comics source" }],
      loadNovelSources: async () => [{ id: "fixture-novels", name: "Novels source" }],
      findManga: async () => ["The quiet forest", "Across the sea"].map((title, id) => ({ id, title, coverUrl: null, inLibrary: false })),
      findNovels: async () => ["A traveller's journal", "Letters from home"].map((title, id) => ({ id: String(id), path: String(id), title, coverUrl: null, inLibrary: false })),
      addManga: async (_source, item) => {
        store.setLibraryMangaSnapshot([{ id: Number(item.id), title: item.title, thumbnailUrl: "", inLibrary: true }]);
      },
      addNovel: async () => {},
    }),
  };
});

import FirstRun from "./FirstRun.svelte";
import FirstRunBackupStep from "./FirstRunBackupStep.svelte";
import { createBackupWorkflow } from "../../lib/backup/backupWorkflow";
import { contrastRatio } from "../../lib/theme/paletteQuality";

beforeEach(() => {
  document.body.style.minWidth = "0";
  document.body.style.minHeight = "100%";
  localStorage.clear();
  localStorage.setItem("epigraph-first-run", JSON.stringify(createFirstRunState()));
  store.settings = { ...DEFAULT_SETTINGS, appLanguage: "en", theme: "light", discordRpc: false };
  document.documentElement.dataset.theme = "light";
  store.libraryMangaSnapshot = [];
  store.books = [];
  store.runtimeResolvedLocalProfileId = "test";
  store.runtimeServerUrl = "http://127.0.0.1:0";
  applyAppLanguage("en");
  setAnimationPreference(false);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  document.documentElement.style.removeProperty("--app-resolution-scale");
});

function displayColor(color: string): string {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${red}, ${green}, ${blue})`;
}

test.each([{ width: 1280, height: 800 }, { width: 800, height: 600 }])(
  "uses the full first-run workspace at $width × $height",
  async ({ width, height }) => {
    await page.viewport(width, height);
    const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });

    expect(container.querySelectorAll(".first-run-titlebar")).toHaveLength(1);
    expect(container.querySelectorAll(".first-run-progress")).toHaveLength(1);
    expect(container.querySelectorAll(".first-run-workspace")).toHaveLength(1);
    expect(container.querySelectorAll(".first-run-page")).toHaveLength(1);
    expect(container.querySelector(".settings-page, .browse-topbar, .sidebar, .rail")).toBeNull();

    const shell = container.querySelector<HTMLElement>(".first-run-shell")!;
    const pageInner = container.querySelector<HTMLElement>(".first-run-page-inner")!;
    expect(shell.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    expect(shell.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(pageInner.getBoundingClientRect().width).toBeGreaterThanOrEqual(width * 0.85);
    const themeRail = container.querySelector<HTMLElement>(".theme-row")!;
    expect(themeRail.querySelectorAll(".theme-option")).toHaveLength(16);
    expect(getComputedStyle(themeRail).overflowX).toBe("auto");
    expect(getComputedStyle(container.querySelector(".first-run-progress li")!).display).toBe("contents");

    const continueButton = screen.getByRole("button", { name: "Continue" });
    continueButton.scrollIntoView({ block: "center" });
    const buttonRect = continueButton.getBoundingClientRect();
    expect(buttonRect.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(document.elementFromPoint(buttonRect.x + buttonRect.width / 2, buttonRect.y + buttonRect.height / 2)?.closest("button")).toBe(continueButton);

    await fireEvent.click(continueButton);
    expect(screen.getByRole("heading", { name: "How do you want to begin?" })).toBeTruthy();
    expect(container.querySelectorAll(".first-run-page")).toHaveLength(1);
    expect(container.querySelector(".settings-page, .browse-topbar, .sidebar, .rail")).toBeNull();
  },
);

test("keeps setup choices inside the mockup surface instead of nesting production pages", () => {
  const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), step: "entry" } } });

  expect(container.querySelector(".first-run-choice-list")).not.toBeNull();
  expect(screen.getByRole("button", { name: /Restore a backup/i })).toBeTruthy();
  expect(container.querySelector(".settings-page, .browse-topbar, .sources-page, .rail")).toBeNull();
});

test.each([{ width: 1280, height: 800 }, { width: 800, height: 600 }])(
  "centers the compact stepper above the setup choices at $width × $height",
  async ({ width, height }) => {
    await page.viewport(width, height);
    const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
    const progress = container.querySelector(".first-run-progress ol")!.getBoundingClientRect();
    const shell = container.querySelector(".first-run-shell")!.getBoundingClientRect();
    expect(Math.abs(progress.x + progress.width / 2 - (shell.x + shell.width / 2))).toBeLessThanOrEqual(24);
    expect(progress.width).toBeLessThan(shell.width / 2);
  },
);

test.each([{ width: 1280, height: 800, titleTop: 124 }, { width: 800, height: 600, titleTop: 83 }])(
  "places the entry title on the mockup baseline at $width × $height",
  async ({ width, height, titleTop }) => {
    await page.viewport(width, height);
    render(FirstRun, { props: { initialState: { ...createFirstRunState(), step: "entry" } } });
    const title = screen.getByRole("heading", { name: "How do you want to begin?" });
    expect(Math.abs(title.getBoundingClientRect().top - titleTop)).toBeLessThanOrEqual(2);
  },
);

test("uses the mockup's virtual window at the default desktop size", async () => {
  await page.viewport(1280, 800);
  const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
  const shell = container.querySelector<HTMLElement>(".first-run-shell")!;
  const titlebar = container.querySelector<HTMLElement>(".first-run-titlebar")!;

  expect(shell.offsetWidth).toBe(1360);
  expect(shell.offsetHeight).toBe(850);
  expect(shell.getBoundingClientRect().width).toBeCloseTo(1280, 0);
  expect(titlebar.offsetHeight).toBe(64);
});

test("shows the first-run progress as a text stepper", async () => {
  await page.viewport(1280, 800);
  const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
  const steps = [...container.querySelectorAll(".first-run-progress li")];
  expect(steps.map((step) => step.querySelector(".first-run-progress-label")?.textContent)).toEqual([
    "Appearance", "Your data", "Set up", "Trackers", "Library",
  ]);
  expect(container.querySelectorAll(".first-run-progress-separator")).toHaveLength(4);
});

test("theme slabs represent the palette selected by each choice", async () => {
  const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
  const tokenProbe = document.createElement("span");
  container.appendChild(tokenProbe);
  for (const label of ["Nocturne", "Dark", "AMOLED", "High Contrast", "Light", "Light Contrast", "Midnight", "Warm"]) {
    const choice = screen.getByRole("button", { name: label });
    await fireEvent.click(choice);
    expect(choice.getAttribute("aria-pressed")).toBe("true");
    // App owns applying the selected theme outside this isolated component.
    document.documentElement.dataset.theme = store.settings.theme;
    const primaryButton = screen.getByRole("button", { name: "Continue" });
    const buttonStyle = getComputedStyle(primaryButton);
    expect(contrastRatio(displayColor(buttonStyle.color), displayColor(buttonStyle.backgroundColor)), `${label} primary contrast`).toBeGreaterThanOrEqual(4.5);
    const slab = choice.querySelector<HTMLElement>(".theme-slab")!;
    expect(getComputedStyle(slab).backgroundColor, `${label} slab`).not.toBe("rgba(0, 0, 0, 0)");
    expect(slab.style.getPropertyValue("--slab-bg")).toBeTruthy();
  }
});

test("the theme carousel scrolls to later choices", async () => {
  await page.viewport(800, 600);
  const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
  const rail = container.querySelector<HTMLElement>(".theme-row")!;
  expect(rail.scrollWidth).toBeGreaterThan(rail.clientWidth);

  await fireEvent.click(container.querySelectorAll<HTMLButtonElement>(".theme-scroll")[1]);

  await waitFor(() => expect(rail.scrollLeft).toBeGreaterThan(0));
});

test.each([{ width: 1280, height: 800 }, { width: 800, height: 600 }])(
  "brings the selected theme into view at $width × $height",
  async ({ width, height }) => {
    await page.viewport(width, height);
    store.settings.theme = "light";
    document.documentElement.dataset.theme = "light";
    const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
    const rail = container.querySelector<HTMLElement>(".theme-row")!;
    const selected = rail.querySelector<HTMLElement>(".theme-option[aria-pressed='true']")!;

    await waitFor(() => {
      const railBounds = rail.getBoundingClientRect();
      const selectedBounds = selected.getBoundingClientRect();
      expect(selectedBounds.left).toBeGreaterThanOrEqual(railBounds.left);
      expect(selectedBounds.right).toBeLessThanOrEqual(railBounds.right);
    });
  },
);

test.each([{ width: 1280, height: 600 }, { width: 800, height: 600 }])(
  "contains the theme scroller when a native scrollbar reserves space at $width × $height",
  async ({ width, height }) => {
    await page.viewport(width, height);
    const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
    const scrollport = container.querySelector<HTMLElement>(".first-run-page")!;
    // WebView2 on Windows reserves scrollbar width; headless Chromium may overlay it.
    scrollport.style.scrollbarWidth = "auto";
    scrollport.style.scrollbarGutter = "stable";
    scrollport.style.overflowY = "scroll";
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(scrollport.offsetWidth - scrollport.clientWidth).toBeGreaterThan(0);
    expect(scrollport.scrollWidth).toBeLessThanOrEqual(scrollport.clientWidth);
    const rail = container.querySelector<HTMLElement>(".theme-row")!;
    expect(rail.scrollWidth).toBeGreaterThan(rail.clientWidth);
  },
);

test.each([0.85, 1.15])("setup controls follow the virtual window typography at app scale %s", (scale) => {
  document.documentElement.style.setProperty("--app-resolution-scale", String(scale));
  const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
  expect(parseFloat(getComputedStyle(screen.getByRole("button", { name: "Continue" })).fontSize)).toBe(13);
  expect(parseFloat(getComputedStyle(container.querySelector(".theme-label")!).fontSize)).toBe(13);
});

test.each(["theme", "backup", "sources", "trackers", "discover"] as const)(
  "uses the app's action tokens in the %s step",
  async (step) => {
    document.documentElement.dataset.theme = "nocturne";
    document.documentElement.style.setProperty("--app-resolution-scale", "0.85");
    const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), step, path: step === "backup" ? "backup" : "fresh" } } });
    if (step === "trackers") await screen.findByText("Hardcover");
    const probe = document.createElement("span");
    probe.style.color = "var(--ep-on-accent)";
    container.appendChild(probe);
    const primary = container.querySelector<HTMLElement>("button.fr-btn--primary")!;
    expect(primary).not.toBeNull();
    expect(getComputedStyle(primary).color).toBe(getComputedStyle(probe).color);
    const fillProbe = document.createElement("span");
    fillProbe.style.backgroundColor = "var(--ep-accent)";
    container.appendChild(fillProbe);
    expect(getComputedStyle(primary).backgroundColor).toBe(getComputedStyle(fillProbe).backgroundColor);
    const expectedSize = primary.classList.contains("fr-btn--small") ? 11 : 13;
    expect(parseFloat(getComputedStyle(primary).fontSize)).toBe(expectedSize);
  },
);

test("places tracker choices alongside the constellation and aligns the footer to both", async () => {
  await page.viewport(1280, 800);
  const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), step: "trackers", path: "fresh" } } });
  await screen.findByRole("button", { name: "Connect Hardcover" });
  const inner = container.querySelector(".first-run-page-inner")!.getBoundingClientRect();
  const trackerColumn = container.querySelector<HTMLElement>(".tracker-col-main")!;
  const actions = container.querySelector<HTMLElement>(".fr-footer")!;
  const constellation = container.querySelector<HTMLElement>(".tracker-constellation")!;
  const connect = [...trackerColumn.querySelectorAll<HTMLButtonElement>(".tracker-row .fr-btn--small")];
  expect(connect.length).toBeGreaterThan(1);
  for (const button of connect) {
    expect(button.getBoundingClientRect().right).toBeCloseTo(trackerColumn.getBoundingClientRect().right, 0);
  }
  expect(trackerColumn.getBoundingClientRect().left).toBeCloseTo(inner.left, 0);
  expect(trackerColumn.getBoundingClientRect().right).toBeLessThan(constellation.getBoundingClientRect().left);
  expect(actions.getBoundingClientRect().right).toBeCloseTo(inner.right, 0);
});

test("backup review keeps the mockup's open summary instead of a segmented panel", async () => {
  const workflow = createBackupWorkflow({
    inspect: async () => ({ plan: null, workCount: 9, chapterCount: 6936, repositoryCount: 2, extensionCount: 19, conflictCount: 0, libraryKinds: ["novels"], needsSourceKinds: [] }),
    restore: async () => {},
  });
  const { container } = render(FirstRunBackupStep, { props: { workflow, picker: async () => [new File(["layout fixture"], "novels.epigraphbk")] } });
  await fireEvent.click(screen.getByRole("button", { name: "Add a backup" }));
  await screen.findByText("novels.epigraphbk");
  await expect.poll(() => screen.getByRole("button", { name: "Review import" }).hasAttribute("disabled")).toBe(false);
  await fireEvent.click(screen.getByRole("button", { name: "Review import" }));
  expect(screen.getByText("9", { exact: true })).toBeTruthy();
  const summary = container.querySelector<HTMLElement>(".summary-strip")!;
  expect(getComputedStyle(summary).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(summary.firstElementChild!).borderRightWidth).toBe("0px");
});

test("uses the quiet titlebar and a borderless file selection area", () => {
  const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), step: "backup", path: "backup" } } });
  const titlebar = container.querySelector(".first-run-titlebar")!;
  const files = container.querySelector(".backup-files")!;
  expect(getComputedStyle(titlebar).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(files).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(files).borderTopWidth).toBe("0px");
});

test("preserves readable step labels for assistive technology in a narrow window", async () => {
  await page.viewport(390, 700);
  const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
  const labels = [...container.querySelectorAll(".first-run-progress-label")];
  expect(labels).toHaveLength(5);
  for (const label of labels) {
    expect(getComputedStyle(label).display).not.toBe("none");
    expect(getComputedStyle(label).visibility).not.toBe("hidden");
    expect(label.getAttribute("aria-hidden")).not.toBe("true");
  }
});

test.each(["backup", "sources", "trackers", "discover"] as const)("preserves heading hierarchy and focus in the dedicated %s step", async (step) => {
  await page.viewport(800, 600);
  const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), step, path: step === "backup" ? "backup" : "fresh" } } });
  const heading = screen.getByRole("heading", { level: 1 });
  await waitFor(() => expect(document.activeElement).toBe(heading));
  expect(parseFloat(getComputedStyle(heading).fontSize)).toBeGreaterThanOrEqual(26);
  expect(parseFloat(getComputedStyle(heading).fontSize)).toBeLessThanOrEqual(34);
  expect(container.querySelector(".settings-page, .browse-topbar, .sources-page, .rail")).toBeNull();
});

test.each([{ width: 1280, height: 800 }, { width: 800, height: 600 }])(
  "offers compact Portuguese discovery controls at $width × $height",
  async ({ width, height }) => {
    await page.viewport(width, height);
    store.settings.appLanguage = "pt-BR";
    applyAppLanguage("pt-BR");
    const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), step: "discover", path: "fresh" } } });
    await screen.findByText("The quiet forest");
    await fireEvent.click(screen.getByRole("button", { name: translate("common_books") }));
    expect(await screen.findByText("A traveller's journal")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: translate("common_comics") }));
    expect(screen.getByRole("heading", { name: "Adicione algumas obras para começar" })).toBeTruthy();
    expect(container.querySelector(".browse-topbar, .settings-page, .rail")).toBeNull();
    const grid = container.querySelector<HTMLElement>(".work-grid")!;
    expect(getComputedStyle(grid).gridTemplateColumns.split(" ")).toHaveLength(width === 800 ? 6 : 8);
    expect(container.querySelector(".work-card")!.getBoundingClientRect().width).toBeLessThanOrEqual(192);
    const scrollport = container.querySelector<HTMLElement>(".first-run-page")!;
    expect(scrollport.scrollWidth).toBeLessThanOrEqual(scrollport.clientWidth);
    expect(screen.getByRole("button", { name: "Concluir configuração" }).hasAttribute("disabled")).toBe(false);
    await page.getByRole("button", { name: "Adicionar The quiet forest", exact: true }).click();
    await waitFor(() => expect(screen.getByRole("button", { name: "Concluir configuração" }).hasAttribute("disabled")).toBe(false));
    await page.getByRole("button", { name: "Concluir configuração", exact: true }).click();
    expect(screen.getByRole("heading", { name: "Tudo pronto" })).toBeTruthy();
  },
);


test.each([{ width: 1280, height: 800 }, { width: 800, height: 600 }, { width: 1920, height: 1080 }])(
  "keeps titlebar controls aligned and the primary action at the workspace edge at $width × $height",
  async ({ width, height }) => {
    await page.viewport(width, height);
    const { container } = render(FirstRun, {
      props: { initialState: { ...createFirstRunState(), cancellable: true, welcomePending: false } },
    });
    const header = container.querySelector(".first-run-titlebar")!.getBoundingClientRect();
    const cancel = container.querySelector(".first-run-cancel")!.getBoundingClientRect();
    const progress = container.querySelector(".first-run-progress")!.getBoundingClientRect();
    expect(cancel.left).toBeGreaterThanOrEqual(progress.right);
    const controls = [...container.querySelectorAll(".window-controls-inline__btn")];
    expect(controls).toHaveLength(3);
    for (const [index, control] of controls.entries()) {
      const bounds = control.getBoundingClientRect();
      const buttonWidth = width === 800 ? 38 : 46;
      expect(bounds.width).toBeCloseTo(buttonWidth, 0);
      expect(bounds.height).toBeCloseTo(44, 0);
      expect(bounds.top).toBeCloseTo(header.top, 0);
      expect(bounds.right).toBeCloseTo(width - (2 - index) * buttonWidth, 0);
      expect(bounds.left).toBeGreaterThanOrEqual(cancel.right);
      expect(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)).toBe(control);
      const icon = control.querySelector("svg, .material-symbols-outlined")!;
      expect(Math.round(icon.getBoundingClientRect().width)).toBeGreaterThanOrEqual(12);
    }
    const primary = screen.getByRole("button", { name: "Continue" }).getBoundingClientRect();
    expect(primary.bottom).toBeGreaterThanOrEqual(height - 40);
    expect(primary.bottom).toBeLessThanOrEqual(height);
    const content = container.querySelector(".first-run-page-inner")!.getBoundingClientRect();
    expect(primary.right).toBeCloseTo(content.right, 0);
    const scrollport = container.querySelector<HTMLElement>(".first-run-page")!;
    expect(scrollport.scrollWidth).toBeLessThanOrEqual(scrollport.clientWidth);
  },
);

test("keeps the first-run shell and titlebar on the active Epigraph palette", async () => {
  await page.viewport(1280, 800);
  const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
  const pageProbe = document.createElement("div");
  pageProbe.style.background = "var(--ep-bg-base)";
  container.appendChild(pageProbe);
  for (const label of ["Nocturne", "Dark", "AMOLED", "High Contrast", "Light", "Light Contrast", "Midnight", "Warm"]) {
    await fireEvent.click(screen.getByRole("button", { name: label }));
    document.documentElement.dataset.theme = store.settings.theme;
    const shell = getComputedStyle(container.querySelector(".first-run-shell")!);
    const chrome = getComputedStyle(container.querySelector(".first-run-titlebar")!);
    expect(shell.backgroundColor, label).toBe(getComputedStyle(pageProbe).backgroundColor);
    expect(chrome.backgroundColor, label).toBe("rgba(0, 0, 0, 0)");
  }
});

test.each([{ width: 1280, height: 800 }, { width: 1920, height: 1080 }])(
  "sizes setup choices to the workspace at $width × $height",
  async ({ width, height }) => {
    await page.viewport(width, height);
    const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
    const headingSize = parseFloat(getComputedStyle(screen.getByRole("heading", { level: 1 })).fontSize);
    expect(headingSize).toBeGreaterThanOrEqual(40);
    expect(headingSize).toBeLessThanOrEqual(44);
    const slabs = [...container.querySelectorAll<HTMLElement>(".theme-slab")];
    expect(slabs).toHaveLength(16);
    const slab = slabs[0].getBoundingClientRect();
    expect(slab.width / slab.height).toBeCloseTo(3 / 4, 2);
    expect(slab.height).toBeLessThan(height / 2);
    expect(container.querySelector(".first-run-page-inner")!.getBoundingClientRect().width).toBeGreaterThan(width * .85);
    await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const cards = [...container.querySelectorAll<HTMLElement>(".entry-turntable button")];
    expect(cards).toHaveLength(3);
    const carousel = container.querySelector(".entry-turntable")!.getBoundingClientRect();
    const center = cards.find((card) => card.getAttribute("aria-pressed") === "true")!.getBoundingClientRect();
    expect(Math.abs(center.left + center.width / 2 - (carousel.left + carousel.width / 2))).toBeLessThanOrEqual(1);
    for (const side of cards.filter((card) => card.getAttribute("aria-pressed") === "false")) {
      expect(side.getBoundingClientRect().width).toBeCloseTo(center.width * 0.7, 0);
    }
  },
);

test("with motion on, leaving Welcome mounts the next step a frame later and focuses its heading", async () => {
  setAnimationPreference(true);
  try {
    const first = render(FirstRun, { props: { initialState: { ...createFirstRunState(), welcomePending: true } } });
    screen.getByRole<HTMLButtonElement>("button", { name: "Get started" }).click();
    await tick();
    // The click frame only plays Welcome's exit; the theme step joins after that frame is drawn.
    expect(first.container.querySelector("[data-page='theme']")).toBeNull();
    await waitFor(() => expect(first.container.querySelector("[data-page='theme'] .theme-option")).not.toBeNull());
    first.unmount();

    const second = render(FirstRun, { props: { initialState: { ...createFirstRunState(), welcomePending: true } } });
    await userEvent.click(screen.getByRole("button", { name: "I have a backup" }));
    const heading = await screen.findByRole("heading", { name: "Restore your backups" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    second.unmount();
  } finally {
    setAnimationPreference(null);
  }
});

test("with motion on, a step leaves in the click's frame without restyling its content, and the next one follows", async () => {
  setAnimationPreference(true);
  try {
    const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
    const steps = () => [...container.querySelectorAll<HTMLElement>(".first-run-page")].map((step) => step.dataset.page);
    const leaving = container.querySelector<HTMLElement>("[data-page='theme']")!;
    const chosen = leaving.querySelector(".theme-option.is-selected");
    const next = screen.getByRole<HTMLButtonElement>("button", { name: "Continue" });
    next.click();
    await tick();
    expect(steps()).toEqual(["theme"]);
    expect(leaving.getAnimations().length).toBeGreaterThan(0);
    // Inherited, so either one would restyle every element of the step in that frame.
    expect(leaving.inert).toBe(false);
    expect(getComputedStyle(next).pointerEvents).not.toBe("none");
    // The step that leaves takes no more input all the same.
    leaving.querySelector<HTMLButtonElement>(".theme-option:not(.is-selected)")!.click();
    expect(leaving.querySelector(".theme-option.is-selected")).toBe(chosen);
    await waitFor(() => expect(steps()).toContain("entry"));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    if (leaving.isConnected) expect(leaving.inert).toBe(true);
    await waitFor(() => expect(steps()).toEqual(["entry"]));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
  } finally {
    setAnimationPreference(null);
  }
});

test("setup starts leaving before the shell exists, and its outro only waits for that exit", async () => {
  setAnimationPreference(true);
  const node = document.createElement("div");
  document.body.append(node);
  try {
    expect(startHandOver(node)).toBe(true);
    expect(node.getAnimations()).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const outro = handOver(node);
    expect(outro.css).toBeUndefined();
    expect(outro.duration).toBeGreaterThan(0);
    expect(outro.duration).toBeLessThan(620);

    const untouched = document.createElement("div");
    expect(handOver(untouched).css).toBeTypeOf("function");
    setAnimationPreference(false);
    expect(startHandOver(untouched)).toBe(false);
  } finally {
    node.remove();
    setAnimationPreference(null);
  }
});

test("pressing a first-run button adds nothing to it, so its width and caret hold still", () => {
  setAnimationPreference(true);
  try {
    render(FirstRun, { props: { initialState: { ...createFirstRunState(), welcomePending: true } } });
    const start = screen.getByRole<HTMLButtonElement>("button", { name: "Get started" });
    const width = start.offsetWidth;
    start.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    expect(start.offsetWidth).toBe(width);
    expect(start.lastElementChild?.tagName.toLowerCase()).toBe("svg");
  } finally {
    setAnimationPreference(null);
  }
});

test("the sky lights and stars hold still only while the window is out of sight", async () => {
  setAnimationPreference(true);
  const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), welcomePending: true } } });
  const animated = [...container.querySelectorAll<HTMLElement>(".first-run-sky i")];
  expect(animated).toHaveLength(3);
  const stars = container.querySelector<HTMLElement>(".ep-sky__stars")!;
  const playStates = () => new Set(animated.map((element) => getComputedStyle(element).animationPlayState));
  const root = document.documentElement;
  try {
    // Blurred or idle but on screen: the sky keeps moving.
    root.dataset.epigraphOutOfSight = "false";
    expect(playStates()).toEqual(new Set(["running"]));
    await expect.poll(() => stars.dataset.moving).toBe("true");
    // Minimized or in the tray.
    root.dataset.epigraphOutOfSight = "true";
    expect(playStates()).toEqual(new Set(["paused"]));
    await expect.poll(() => stars.dataset.moving).toBe("false");
    delete root.dataset.epigraphOutOfSight;
    expect(playStates()).toEqual(new Set(["running"]));
  } finally {
    delete root.dataset.epigraphOutOfSight;
    setAnimationPreference(null);
  }
});

test("a theme change answers on its card at once, opens over the page and lets the next click through", async () => {
  setAnimationPreference(true);
  try {
    const { container } = render(FirstRun, { props: { initialState: createFirstRunState() } });
    const rail = container.querySelector<HTMLElement>(".theme-row")!;
    // Scrolled along the rail, so the copy has to be scrolled too.
    const [first, second] = [...container.querySelectorAll<HTMLButtonElement>(".theme-option[aria-pressed='false']")].slice(8);
    await Promise.all(first.getAnimations().map((animation) => animation.finished));
    rail.scrollTo({ left: first.offsetLeft - 200, behavior: "instant" });
    let settled = -1;
    await waitFor(() => { const last = settled; settled = rail.scrollLeft; expect(settled).toBe(last); });
    const before = store.settings.theme;
    await userEvent.click(first);
    expect(first.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(document.querySelector(".theme-reveal")).not.toBeNull());
    const circle = document.querySelector<HTMLElement>(".theme-reveal")!;
    expect(store.settings.theme).toBe(before);
    expect(circle.dataset.theme).not.toBe(before);
    // The copy sits exactly on the page, or the page would jump as the circle leaves.
    const place = (element: Element) => { const { left, top, width } = element.getBoundingClientRect(); return [left, top, width].map(Math.round); };
    expect(rail.scrollLeft).toBeGreaterThan(0);
    expect(circle.querySelector(".theme-row")!.scrollLeft).toBe(rail.scrollLeft);
    expect(place(circle.querySelector("h1")!)).toEqual(place(container.querySelector("h1")!));

    await userEvent.click(second);
    expect(second.getAttribute("aria-pressed")).toBe("true");
    expect(first.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(document.querySelector(".theme-reveal")).toBeNull(), { timeout: 4000 });
    expect(second.getAttribute("aria-pressed")).toBe("true");
    expect(store.settings.theme).not.toBe(before);
  } finally {
    setAnimationPreference(null);
  }
});

test("draws the welcome in Nocturne and drops the shell's own theme only when the app already wears plain Nocturne", async () => {
  const root = document.documentElement;
  const { container } = render(FirstRun, { props: { initialState: { ...createFirstRunState(), welcomePending: true } } });
  const shell = container.querySelector<HTMLElement>(".first-run-shell")!;
  expect(root.dataset.theme).toBe("light");
  expect(shell.dataset.theme).toBe("nocturne");

  root.dataset.theme = "nocturne";
  await waitFor(() => expect(shell.hasAttribute("data-theme")).toBe(false));

  root.style.setProperty("--ep-accent", "oklch(0.8 0.1 150)");
  await waitFor(() => expect(shell.dataset.theme).toBe("nocturne"));
  root.style.removeProperty("--ep-accent");
  await waitFor(() => expect(shell.hasAttribute("data-theme")).toBe(false));

  root.setAttribute("data-custom-theme", "mine");
  await waitFor(() => expect(shell.dataset.theme).toBe("nocturne"));
  root.removeAttribute("data-custom-theme");
});
