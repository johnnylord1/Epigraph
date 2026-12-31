import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import { chapterLabel } from "../../lib/library/chapterLabel";
import ContinueRibbon from "./ContinueRibbon.svelte";

afterEach(cleanup);

const show = (props: object) => render(ContinueRibbon, { props: { actionLabel: "Continue reading", onAction: vi.fn(), ...props } }).container;

describe("ContinueRibbon", () => {
  test("names the chapter in the action, once", async () => {
    const onAction = vi.fn();
    const view = show({ detail: chapterLabel("Chapter 72"), eyebrow: "54 of 87 read", resuming: true, onAction });
    await fireEvent.click(screen.getByRole("button", { name: "Continue from chapter 72" }));
    expect(onAction).toHaveBeenCalledOnce();
    expect(view.querySelector(".ep-rib__at")).toBeNull();
    expect(screen.getByText("54 of 87 read")).toBeTruthy();
  });

  test("keeps the chapter's title on its own line", () => {
    show({ detail: chapterLabel("Chapter 3: Dawn"), resuming: true });
    expect(screen.getByRole("button", { name: "Continue from chapter 3" })).toBeTruthy();
    expect(screen.getByText("Dawn")).toBeTruthy();
  });

  test("a place without a number stays below the plain action", () => {
    show({ detail: "Epilogue", resuming: true });
    expect(screen.getByRole("button", { name: "Continue reading" })).toBeTruthy();
    expect(screen.getByText("Epilogue")).toBeTruthy();
  });

  test("a first read keeps its own words", () => {
    show({ detail: chapterLabel("Chapter 1"), actionLabel: "Start reading" });
    expect(screen.getByRole("button", { name: "Start reading" })).toBeTruthy();
    expect(screen.getByText("Chapter 1")).toBeTruthy();
  });
});
