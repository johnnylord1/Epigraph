import { cleanup, render, within } from "@testing-library/svelte";
import { page } from "@vitest/browser/context";
import { afterEach, expect, test } from "vitest";
import { applyAppLanguage, translate } from "../../lib/i18n/runtime";
import LibraryFeaturedHero from "./LibraryFeaturedHero.svelte";

const noop = () => {};

afterEach(async () => {
  cleanup();
  await applyAppLanguage("en");
});

function inkBounds(text: Node) {
  const range = document.createRange();
  range.selectNodeContents(text);
  return range.getBoundingClientRect();
}

test.each([
  { width: 1024, height: 640, rail: 64, zoom: 1 },
  { width: 1280, height: 800, rail: 234, zoom: 1 },
  { width: 1920, height: 1080, rail: 234, zoom: 1 },
  { width: 1920, height: 1080, rail: 64, zoom: 1.5 },
])("keeps the pt-BR unread count readable at $width × $height and zoom $zoom", async ({ width, height, rail, zoom }) => {
  await page.viewport(width, height);
  await applyAppLanguage("pt-BR");
  document.documentElement.style.zoom = String(zoom);
  // Match Layout's named canvas and reserve the shell sidebar, without opening the app or a real library.
  const canvas = document.createElement("div");
  canvas.style.cssText = `container: canvas / inline-size; width: ${width / zoom - rail - 8}px; margin-inline-start: ${rail}px`;
  document.body.append(canvas);
  const newLabel = (count: number) => translate("activity_newCount", { count });
  const long = "Chapter 52 · The Lamplighter’s Oath and the Last Lantern Beyond the City";
  render(LibraryFeaturedHero, {
    target: canvas,
    props: {
      title: "Title", author: "Author", coverSrc: null, detail: "Chapter 52",
      eyebrow: "Onde você parou", onResume: noop, onDetails: noop, onMore: noop,
      alsoReading: [
        { id: "1", title: "Lantern Keeper", coverSrc: null, chapterLabel: long, unreadLabel: newLabel(11), onOpen: noop },
        { id: "2", title: "The River Book", coverSrc: null, chapterLabel: "Capítulo 7", unreadLabel: newLabel(2), onOpen: noop },
        { id: "3", title: "Collected Letters", coverSrc: null, chapterLabel: "Seção 9", onOpen: noop },
      ],
    },
  });
  await document.fonts.ready;
  expect(newLabel(11)).toBe("11 novos");
  const side = within(canvas).getByRole("complementary", { name: "Lendo também" });
  const [longRow, shortRow, noUnreadRow] = within(side).getAllByRole("button");
  const trailingCount = within(longRow).getByText("11 novos");
  const longMeta = trailingCount.parentElement!;
  expect(longMeta.clientWidth).toBeGreaterThan(0);
  expect(inkBounds(trailingCount).right).toBeLessThanOrEqual(longMeta.getBoundingClientRect().right + 1);
  const clippedChapter = within(longRow).getByText(long, { exact: true });
  expect(getComputedStyle(clippedChapter).textOverflow).toBe("ellipsis");
  expect(clippedChapter.scrollWidth).toBeGreaterThan(clippedChapter.clientWidth);
  expect(within(side).getByRole("button", { name: /Lantern Keeper.*11 novos/ })).toBe(longRow);

  const shortChapter = within(shortRow).getByText("Capítulo 7");
  const shortCount = within(shortRow).getByText("2 novos");
  const gap = inkBounds(shortCount).left - inkBounds(shortChapter).right;
  expect(gap).toBeCloseTo(6 * zoom, 0);
  expect(shortChapter.scrollWidth).toBe(shortChapter.clientWidth);
  expect(within(noUnreadRow).getByText("Seção 9")).toBeTruthy();
  expect(noUnreadRow.querySelector(".also-new")).toBeNull();
});
