import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { DEFAULT_NOVEL_CUSTOMIZATION } from "../../lib/reader/novelCustomization";
import { store, updateSettings } from "../../store/state.svelte";
import NovelCustomizationSettings from "./NovelCustomizationSettings.svelte";

beforeEach(() => updateSettings({ novelCustomization: structuredClone(DEFAULT_NOVEL_CUSTOMIZATION) }));
afterEach(cleanup);

function firstPreset() {
  return store.settings.novelCustomization!.presets[0];
}

async function renameFirstPreset(name?: string) {
  await fireEvent.click(screen.getAllByRole("button", { name: "Rename" })[0]);
  const input = screen.getByLabelText("Name");
  if (name !== undefined) await fireEvent.input(input, { target: { value: name } });
  await fireEvent.click(within(input.closest("form")!).getByRole("button", { name: "Save" }));
}

test("renames a preset, and a shipped name saved as shown keeps its stored form", async () => {
  const shipped = firstPreset().name;
  render(NovelCustomizationSettings, { props: { page: "presets" } });

  await renameFirstPreset();
  expect(firstPreset().name).toBe(shipped);

  await renameFirstPreset("  Late reading ");
  expect(firstPreset().name).toBe("Late reading");
});

test("saves a new replacement rule", async () => {
  const { component } = render(NovelCustomizationSettings, { props: { page: "replace" } });
  component.startRule();
  const name = await screen.findByLabelText("Name");
  const form = name.closest("form")!;
  await fireEvent.input(name, { target: { value: "Ads" } });
  await fireEvent.input(form.querySelector("input.mono")!, { target: { value: "Read at" } });
  await fireEvent.click(within(form).getByRole("button", { name: "Save" }));

  expect(store.settings.novelCustomization!.rules.at(-1)).toMatchObject({ name: "Ads", find: "Read at", enabled: true });
});
