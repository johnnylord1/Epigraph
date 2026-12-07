import assert from "node:assert/strict";
import test from "node:test";
import { CAPTURE_SPECS, FIRST_RUN_IDS, FIRST_RUN_TOUR_IDS, READY_SELECTOR, TOUR_IDS, makeHeroHtml } from "./generate-readme-media.mjs";

test("capture specs use standalone approved mockup pages including First Run", () => {
  assert.deepEqual(CAPTURE_SPECS.map((spec) => spec.id), [
    "desktop-nocturne", "desktop-light", "sources", "series", "comic-reader",
    "novel-reader", "book-reader", "sync-pairing", "first-run-welcome",
    "first-run-themes", "first-run-data", "first-run-sync-pairing",
    "first-run-library-pick", "first-run-ready",
  ]);
  assert.deepEqual(CAPTURE_SPECS.slice(8).map((spec) => spec.page), [
    "firstrun.html", "firstrun-theme.html", "firstrun-begin.html",
    "firstrun-sync.html", "firstrun-discover.html", "firstrun-done.html",
  ]);
  for (const spec of CAPTURE_SPECS) {
    assert.match(spec.page, /^[a-z0-9-]+\.html$/);
    assert.doesNotMatch(spec.page, /^(app|showcase)\.html$/);
  }
});

test("First Run has its own animation and the desktop tour opens on Series detail", () => {
  assert.deepEqual(FIRST_RUN_IDS, [
    "first-run-welcome", "first-run-themes", "first-run-data",
    "first-run-sync-pairing", "first-run-library-pick", "first-run-ready",
  ]);
  assert.deepEqual(FIRST_RUN_TOUR_IDS, FIRST_RUN_IDS);
  assert.deepEqual(TOUR_IDS, [
    "series", "comic-reader", "novel-reader", "book-reader",
    "sources", "sync-pairing", "desktop-nocturne",
  ]);
});

test("readiness selector accepts app shells and full-window reader roots", () => {
  assert.equal(READY_SELECTOR, ".app, .rd, .fr");
});

test("hero HTML embeds the new sculpted Epigraph mark and distinct dark/light palettes", () => {
  const icon = "data:image/webp;base64,AAAA";
  const dark = makeHeroHtml("dark", icon);
  const light = makeHeroHtml("light", icon);
  assert.match(dark, /src="data:image\/webp;base64,AAAA"/);
  assert.match(light, /src="data:image\/webp;base64,AAAA"/);
  assert.notEqual(dark, light);
  assert.match(dark, /#0e0c16/i);
  assert.match(light, /#f4f2fa/i);
  assert.match(light, /rgb\(18,16,26\)/i);
});
