import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import NocturneState from "./NocturneState.svelte";
import SetupStatusCard from "./SetupStatusCard.svelte";

function readProjectFile(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("NocturneState theme tokens", () => {
  afterEach(() => cleanup());

  test("renders semantic layouts, tones, and actions", () => {
    const onClick = vi.fn();

    const { container } = render(NocturneState, {
      props: {
        layout: "compact",
        tone: "danger",
        icon: "warning",
        eyebrow: "Audit",
        title: "Tokenized state",
        body: "The state component renders without direct visual values.",
        detail: "Detail text",
        actions: [
          { label: "Retry", kind: "primary", onClick },
          { label: "Delete", kind: "danger", disabled: true, onClick },
        ],
      },
    });

    expect(screen.getByRole("alert", { name: "Audit" })).toBeTruthy();
    expect(container.querySelector(".ep-dot--danger")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("keeps message copy left-aligned inside centered empty-state parents", () => {
    const source = readProjectFile("src/components/shared/NocturneState.svelte");
    const rootRule = source.match(/\.n-state\s*\{([\s\S]*?)\}/)?.[1] ?? "";

    expect(rootRule).toContain("text-align: left");
  });

  test("shows a spinner instead of the icon while something loads, and the hint on its own line", () => {
    const { container } = render(NocturneState, {
      props: { busy: true, title: "Preparing", hint: "Filters may hide every source", actions: [{ label: "Retry", onClick: () => {} }] },
    });

    expect(screen.getByRole("status").getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector(".n-state__spinner")).toBeTruthy();
    expect(container.querySelector(".n-state__icon")).toBeNull();
    expect(container.querySelector(".n-state__hint")?.textContent).toContain("Filters may hide every source");
  });

  test("never makes trying again after an error the accent action", () => {
    render(NocturneState, {
      props: {
        tone: "danger",
        title: "Failed",
        actions: [
          { label: "Retry", kind: "primary", onClick: () => {} },
          { label: "Details", kind: "secondary", onClick: () => {} },
        ],
      },
    });

    expect(screen.getByRole("button", { name: "Retry" }).classList.contains("ep-btn")).toBe(true);
    expect(screen.getByRole("button", { name: "Retry" }).classList.contains("ep-btn--primary")).toBe(false);
    expect(screen.getByRole("button", { name: "Details" }).classList.contains("ep-link")).toBe(true);
  });

  test("uses the full layout with one primary action for setup states", () => {
    render(SetupStatusCard, {
      props: {
        surface: "extensions",
        state: {
          kind: "no_installed_extensions",
          extensionRepoCount: 1,
          installedExtensionCount: 0,
          installedContentExtensionCount: 0,
          installedHelperExtensionCount: 0,
          totalSourceCount: 0,
          usableSourceCount: 0,
          hiddenSourceCount: 0,
          errorMessage: null,
        },
      },
    });

    expect(screen.getByRole("status").classList.contains("n-state--page")).toBe(true);
    expect(screen.getByRole("button", { name: "Browse available extensions" }).classList.contains("ep-btn--primary")).toBe(true);
  });

  test("keeps full error and warning messages on the shared semantic surface", () => {
    const legacyMessageMarkup = new Map<string, RegExp[]>([
      ["src/components/pages/ExtensionSettingsPanel.svelte", [
        /<div class="preferenceState preferenceStateError"/,
      ]],
      ["src/components/pages/MigrateModal.svelte", [
        /<div class="centered source-load-error"/,
        /<p class="error">/,
        /<div class="warn-box">/,
      ]],
      ["src/components/pages/MassMigrateModal.svelte", [
        /<div class="center errorPanel">/,
        /<p class="targetError">/,
        /<p class="errorLine">/,
      ]],
      ["src/components/pages/NovelMigrateModal.svelte", [
        /<div class="notice/,
      ]],
      ["src/components/search/SearchPalette.svelte", [
        /<div class="search-palette__notice">/,
      ]],
      ["src/components/settings/ThemeEditor.svelte", [
        /<span class="te-import-err">/,
      ]],
    ]);

    for (const [path, patterns] of legacyMessageMarkup) {
      const source = readProjectFile(path);
      for (const pattern of patterns) {
        expect(source, `${path} should render full messages with NocturneState`).not.toMatch(pattern);
      }
    }
  });

  test("keeps the component free of direct visual values", () => {
    const source = readProjectFile("src/components/shared/NocturneState.svelte");
    const style = source.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
    const directVisualPattern =
      /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(|linear-gradient\(|radial-gradient\(|--n-/;
    const directEffectPattern =
      /^(box-shadow|filter|backdrop-filter|-webkit-backdrop-filter|z-index|border-radius|opacity)\s*:\s*([^;]+);?$/;

    expect(style, "NocturneState styles should consume tokens instead of direct colors").not.toMatch(directVisualPattern);

    const directEffects = style
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => {
        const match = line.match(directEffectPattern);
        if (!match) return false;
        const [, prop, value] = match;
        if (value.includes("var(")) return false;
        if (prop === "opacity") return /0\.\d/.test(value);
        return true;
      });

    expect(directEffects).toEqual([]);
  });
});
