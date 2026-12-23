// @vitest-environment jsdom
import { expect, it } from "vitest";
import { leaveView, setAnimationPreference } from "./motion";

it("leaves nothing inline on a page that is leaving, so one reopened mid-exit takes the mouse again", () => {
  setAnimationPreference(true);
  // jsdom has no Web Animations API, which reads as reduced motion.
  Element.prototype.animate ??= (() => ({})) as unknown as Element["animate"];
  const page = document.createElement("main");
  leaveView(page);
  // The layout styles `[data-leaves][inert]`, and Svelte takes `inert` back when the page returns.
  expect(page.hasAttribute("data-leaves")).toBe(true);
  expect(page.getAttribute("style")).toBeNull();
});
