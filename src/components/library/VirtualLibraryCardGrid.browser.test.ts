import { cleanup, render } from "@testing-library/svelte";
import { afterEach, expect, test } from "vitest";
import type { LibraryCardVM } from "../../lib/library/contracts";
import { setAnimationPreference } from "../../lib/motion/motion";
import type { LibraryViewMode } from "../../lib/libraryDisplay";
import VirtualLibraryCardGrid from "./VirtualLibraryCardGrid.svelte";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  cleanup();
  setAnimationPreference(null);
});

function card(id: number): LibraryCardVM {
  return {
    id: `comic:${id}`, title: `Work ${id}`, subtitle: "Author", coverSrc: null, coverFit: "cover",
    metaChips: [], badges: [], progress: null, selectable: false, selected: false, disabled: false,
  };
}

test("removes every card that leaves with the layout, even one that had started to fade out before", async () => {
  setAnimationPreference(true);
  const scroller = document.createElement("div");
  scroller.style.cssText = "height:600px;width:1000px;overflow:auto";
  document.body.append(scroller);
  const works = Array.from({ length: 240 }, (_, index) => card(index));
  const { rerender } = render(VirtualLibraryCardGrid, {
    target: scroller,
    props: { items: works, viewMode: "compact_grid", scrollElement: scroller, virtualizeAfter: 48 },
  });
  await wait(100);

  // A filter fades work 50 out and is undone before the fade ends, so the card stays.
  await rerender({ items: works.filter((work) => work.id !== "comic:50") });
  await wait(60);
  await rerender({ items: works });
  await wait(600);

  await rerender({ viewMode: "list" });
  await wait(300);
  const cards = [...scroller.querySelectorAll<HTMLElement>(".grid-item")];
  expect(cards.length).toBeGreaterThan(5);
  expect(cards.length).toBeLessThan(30);
  expect(cards.every((element) => !element.inert && element.style.width === "1000px")).toBe(true);
  scroller.remove();
});
