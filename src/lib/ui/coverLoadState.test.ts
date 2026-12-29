// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { installCoverLoadState } from "./coverLoadState";

let stop: (() => void) | undefined;
afterEach(() => { stop?.(); document.body.innerHTML = ""; });

it("marks an image when it arrives and when it fails", () => {
  stop = installCoverLoadState();
  const image = document.body.appendChild(document.createElement("img"));
  expect(image.dataset.loaded).toBeUndefined();
  image.dispatchEvent(new Event("error"));
  expect(image.dataset.loaded).toBe("failed");
  image.dispatchEvent(new Event("load"));
  expect(image.dataset.loaded).toBe("yes");
});
