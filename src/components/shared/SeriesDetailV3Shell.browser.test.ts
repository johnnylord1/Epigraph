import { cleanup, render, within } from "@testing-library/svelte";
import { page } from "@vitest/browser/context";
import { createRawSnippet } from "svelte";
import { afterEach, expect, test } from "vitest";
import { formatAppDate } from "../../lib/i18n/format";
import { applyAppLanguage, translate } from "../../lib/i18n/runtime";
import SeriesDetailV3Shell from "./SeriesDetailV3Shell.svelte";

afterEach(async () => {
  cleanup();
  await applyAppLanguage("en");
});

test("keeps pt-BR detail actions and More on one line at 1280×800", async () => {
  await page.viewport(1280, 800);
  await applyAppLanguage("pt-BR");
  const host = document.createElement("div");
  host.style.cssText = "position: fixed; inset: 0; container-type: inline-size;";
  document.body.append(host);

  const secondaryActions = createRawSnippet(() => ({
    render: () => `<div style="display:contents">
      <button class="series-action active" type="button"><svg width="14" height="14" aria-hidden="true"></svg>${translate("detail.status.inLibrary")}</button>
      <button class="series-action" type="button"><svg width="14" height="14" aria-hidden="true"></svg>${translate("detail.actions.tracking")}</button>
      <div class="dl-wrap"><button class="series-action dl-unified-btn" type="button"><svg width="14" height="14" aria-hidden="true"></svg>${translate("detail.actions.download")}<span class="dl-unified-count">12</span></button></div>
    </div>`,
  }));

  render(SeriesDetailV3Shell, {
    target: host,
    props: {
      mediaKind: "manga",
      title: "Harbor of Glass",
      sourceLabel: "Local source",
      coverUrl: null,
      fallbackLabel: "Quadrinhos",
      secondaryActions,
    },
  });
  await document.fonts.ready;

  const inLibrary = within(host).getByRole("button", { name: translate("detail.status.inLibrary") });
  const tracking = within(host).getByRole("button", { name: translate("detail.actions.tracking") });
  const download = within(host).getByRole("button", { name: new RegExp(translate("detail.actions.download")) });
  const more = within(host).getByRole("button", { name: translate("ui_more") });

  const boxes = [inLibrary, tracking, download, more].map((el) => el.getBoundingClientRect());
  const top = boxes[0].top;
  for (const box of boxes) {
    expect(Math.abs(box.top - top)).toBeLessThan(4);
  }
  for (let i = 1; i < boxes.length; i += 1) {
    expect(boxes[i].left).toBeGreaterThanOrEqual(boxes[i - 1].right - 1);
  }
});

test.each([[1000, 800], [1280, 800], [1600, 900]])("shows whole chapter dates at %i×%i", async (width, height) => {
  await page.viewport(width, height);

  for (const language of ["pt-BR", "en"] as const) {
    await applyAppLanguage(language);
    const host = document.createElement("div");
    host.style.cssText = "position: fixed; inset: 0; container-type: inline-size;";
    document.body.append(host);
    // May and March have the widest short names in English and Portuguese.
    const dates = [new Date(2024, 2, 10), new Date(2024, 4, 10), new Date(2024, 7, 28)]
      .map((date) => formatAppDate(date, { year: "numeric", month: "short", day: "numeric" }));
    const chapterList = createRawSnippet(() => ({
      render: () => `<div class="v3-ch-list">${dates.map((date) => `
        <div class="ch-row v3-ch-row">
          <div class="ch-left"><span class="ch-number">1</span><span class="ch-title"><span class="ch-name">The Lighthouse</span></span></div>
          <span class="ch-provider"></span>
          <span class="ch-pages">24</span>
          <span class="ch-date">${date}</span>
          <div class="ch-status"></div>
        </div>`).join("")}</div>`,
    }));
    render(SeriesDetailV3Shell, {
      target: host,
      props: { mediaKind: "manga", title: "Harbor of Glass", sourceLabel: "Local source", coverUrl: null, fallbackLabel: "Comics", chapterList },
    });
    await document.fonts.ready;

    const cells = [...host.querySelectorAll<HTMLElement>(".ch-date")];
    expect(cells.map((cell) => cell.textContent)).toEqual(dates);
    for (const cell of cells) {
      expect(cell.clientWidth).toBeGreaterThan(0);
      expect(cell.scrollWidth, `${cell.textContent} at ${width}`).toBeLessThanOrEqual(cell.clientWidth);
    }
    cleanup();
  }
});
