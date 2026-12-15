import { cleanup, render } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, describe, expect, test } from "vitest";
import { ANILIST_LOOKUP_TOAST_ID } from "../../lib/ui/navActivity.svelte";
import { clearProgressToast, finishProgressToast, showProgressToast } from "../../store/state.svelte";
import TitleBarNotice from "./TitleBarNotice.svelte";

describe("TitleBarNotice", () => {
  afterEach(() => {
    clearProgressToast(ANILIST_LOOKUP_TOAST_ID);
    clearProgressToast("other-task");
    cleanup();
  });

  test("leaves a running library analysis to the sidebar and shows its result", async () => {
    const { container } = render(TitleBarNotice);
    showProgressToast(ANILIST_LOOKUP_TOAST_ID, { title: "Analyzing your library", progress: { percent: 40 } });
    await tick();
    expect(container.textContent).not.toContain("Analyzing your library");

    showProgressToast("other-task", { title: "Migrating works", progress: { percent: 40 } });
    await tick();
    expect(container.textContent).toContain("Migrating works");
    clearProgressToast("other-task");

    finishProgressToast(ANILIST_LOOKUP_TOAST_ID, { kind: "success", title: "Library analyzed" });
    await tick();
    expect(container.textContent).toContain("Library analyzed");
  });
});
