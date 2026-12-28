// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { installSelectPickerKeyGuard } from "./selectPickerKeys";

let uninstall = () => {};
afterEach(() => { uninstall(); document.body.innerHTML = ""; });

it("keeps the keys of an open list away from the page behind it", () => {
  uninstall = installSelectPickerKeyGuard();
  const page = vi.fn();
  window.addEventListener("keydown", page);
  document.body.innerHTML = `<select><option>One</option></select>`;
  const press = (target: Element) => target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

  press(document.querySelector("option")!);
  expect(page).not.toHaveBeenCalled();
  press(document.querySelector("select")!);
  expect(page).toHaveBeenCalledTimes(1);
  window.removeEventListener("keydown", page);
});
