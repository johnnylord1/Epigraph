import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, expect, test } from "vitest";
import DetailDownloadMenu from "./DetailDownloadMenu.svelte";

const noop = () => {};

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

test.each(["left", "right"])("the range fields fit the menu near the %s edge", async (edge) => {
  const wrap = document.createElement("div");
  wrap.style.cssText = `position:absolute;top:40px;${edge}:40px;`;
  wrap.append(Object.assign(document.createElement("button"), { textContent: "Download" }));
  document.body.append(wrap);
  render(DetailDownloadMenu, {
    target: wrap,
    props: {
      downloaded: 3, total: 142, nextFrom: 12345,
      nextOptions: [{ amount: 5, available: 5 }, { amount: 10, available: 10 }, { amount: 25, available: 25 }],
      unreadCount: 130, notDownloadedCount: 139,
      onNext: noop, onRange: noop, onUnread: noop, onAll: noop, onDeleteAll: noop, onClose: noop,
    },
  });

  await fireEvent.click(screen.getByRole("button", { name: /Custom range/ }));
  await new Promise(requestAnimationFrame);
  const panel = document.querySelector<HTMLElement>("[data-detail-download-menu]")!.getBoundingClientRect();
  expect(panel.left).toBeGreaterThanOrEqual(15);
  expect(panel.right).toBeLessThanOrEqual(window.innerWidth - 15);
  for (const element of [
    screen.getByRole("textbox", { name: "From" }),
    screen.getByRole("textbox", { name: "To" }),
    screen.getByRole("button", { name: "Go" }),
    screen.getByText("139"),
  ]) {
    const box = element.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(0);
    expect(box.left).toBeGreaterThanOrEqual(panel.left);
    expect(box.right).toBeLessThanOrEqual(panel.right);
  }
  expect(document.querySelector<HTMLElement>("[data-detail-download-menu]")!.scrollWidth)
    .toBeLessThanOrEqual(Math.ceil(panel.width));
});
