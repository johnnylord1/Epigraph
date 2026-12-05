// Inlines src/shell.css and src/kit.js into each page so every mockup is one self-contained file.
// A built page fills the browser window, so resizing the browser shows how the screen adapts.
// Usage: node build.mjs [previewDir] [prefix]
//   previewDir also gets fixed-resolution copies scaled to about 720px wide:
//   <page>@1024.html (1024x640), <page>@1440.html (1440x900), <page>@1920.html (1920x1080)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "src");
const css = fs.readFileSync(path.join(src, "shell.css"), "utf8");
// the brand mark's baked light (assets/bake-mark.py), embedded so every page stays one self-contained file.
// Marks under 32px use only the small image; a page that draws a larger mark also gets the full-size ones.
const markImg = Object.fromEntries(["cut", "whole", "small"].map((k) =>
  [k, "data:image/webp;base64," + fs.readFileSync(path.join(here, "assets", `mark-${k}.webp`)).toString("base64")]));
const kitSrc = fs.readFileSync(path.join(src, "kit.js"), "utf8");
if (!kitSrc.includes("/*MARK_IMG*/ {}")) throw new Error("kit.js: missing mark image placeholder");
const kitFor = (page) => kitSrc.replace("/*MARK_IMG*/ {}", () => JSON.stringify(
  [...page.matchAll(/appIcon\((\d+)/g)].some((m) => +m[1] >= 32) ? markImg : { small: markImg.small }));
const preview = process.argv[2];
const only = process.argv[3];
const SIZE = "--scale: 1; --w: 100vw; --h: 100vh;";
const SIZES = [[1024, 640, 0.7], [1440, 900, 0.5], [1920, 1080, 0.375]];

if (!css.includes(SIZE)) throw new Error("shell.css: missing size variables");
const SHOWCASE = "showcase.html";
const APP = "app.html";
const built = {};
for (const file of fs.readdirSync(src).filter((f) => f.endsWith(".html") && f !== SHOWCASE && f !== APP)) {
  if (only && !file.startsWith(only)) continue;
  let page = fs.readFileSync(path.join(src, file), "utf8");
  // A variant page is one line, <!--VARIANT base.html open="state" title="Title"-->: the base page opened in a given state.
  const v = page.match(/^<!--VARIANT (\S+) open="([^"]*)" title="([^"]*)"-->/);
  if (v) page = fs.readFileSync(path.join(src, v[1]), "utf8").replace(/<title>[^<]*<\/title>/, `<title>${v[3]}</title>`)
    .replace("</head>", `<script>window.READER_OPEN = ${JSON.stringify(v[2])};</script>
</head>`);
  if (!page.includes("/*SHELL*/") || !page.includes("/*KIT*/")) throw new Error(`${file}: missing placeholders`);
  const out = page.replace("/*SHELL*/", () => css).replace("/*KIT*/", () => kitFor(page));
  fs.writeFileSync(path.join(here, file), out);
  built[file.replace(".html", "")] = out;
  if (preview) {
    for (const [w, h, s] of SIZES) {
      fs.writeFileSync(path.join(preview, file.replace(".html", `@${w}.html`)), out.replace(SIZE, `--scale: ${s}; --w: ${w}px; --h: ${h}px;`));
    }
  }
  console.log("built", file);
}

// firstrun-flow.html: the whole first run in one file. Each step is an iframe srcdoc; Continue / Back swap the next one in,
// so the flow works anywhere a single file is opened (previews, attachments), not only next to its sibling pages.
if (!only || "firstrun".startsWith(only) || only.startsWith("firstrun")) {
  const ids = fs.readdirSync(src).filter((f) => /^firstrun(-[a-z]+)?\.html$/.test(f)).map((f) => f.replace(".html", "")).concat("library");
  const flow = Object.fromEntries(ids.map((id) => [id, fs.readFileSync(path.join(here, id + ".html"), "utf8")]));
  const json = JSON.stringify(flow).replace(/<\//g, "<\\/").replace(/<!--/g, "<\\u0021--")
    // viewport units inside the embedded pages refer to each iframe; escaping keeps auto-height previewers from flagging them
    .replace(/(\d)v([hw])\b/g, (_, d, u) => `${d}v\\u00${u === "h" ? "68" : "77"}`);
  const out = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>First run · Flow</title>
<style>html, body { margin: 0; background: #0c0b11; } .box { position: relative; width: 100%; aspect-ratio: 16 / 10; overflow: hidden; }
iframe { position: absolute; left: 0; top: 0; width: 1280px; height: 800px; border: 0; transform-origin: 0 0; }</style>
</head>
<body>
<div class="box"><iframe id="f" title="First run"></iframe></div>
<script>
const P = ${json};
const f = document.getElementById("f");
const go = (id) => { if (P[id]) f.srcdoc = P[id]; };
addEventListener("message", (e) => { if (e.source === f.contentWindow && e.data && e.data.epGo) go(e.data.epGo); });
go("firstrun");
// In narrow preview frames (<900px), scale a 1280x800 desktop window to fit.
// In full browser windows, let the iframe match the box's real dimensions so resizing tests responsive layouts.
const fit = () => {
  const w = f.parentElement.offsetWidth, h = f.parentElement.offsetHeight;
  if (w < 900) { f.style.width = "1280px"; f.style.height = "800px"; f.style.transform = \`scale(\${w / 1280})\`; }
  else { f.style.width = w + "px"; f.style.height = h + "px"; f.style.transform = "none"; }
};
fit(); new ResizeObserver(fit).observe(f.parentElement);
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(here, "firstrun-flow.html"), out);
  if (preview) fs.writeFileSync(path.join(preview, "firstrun-flow.html"), out);
  console.log("built firstrun-flow.html", Math.round(out.length / 1024) + "KB");
}

// showcase.html: every page embedded (iframe srcdoc), with entrance animations added inside each page.
// Skipped when building a prefix, since it needs every page.
const MOTION = `<style>
@keyframes sc-fade { from { opacity: 0 } }
@keyframes sc-pop { from { opacity: 0; scale: 0.965 } }
@keyframes sc-rise { from { opacity: 0; translate: 0 12px } }
html:not(.re) .scroll > *, html:not(.re) .board > * > * { animation: sc-rise .7s cubic-bezier(.2,.8,.2,1) both; }
html:not(.re) .scroll > :nth-child(2), html:not(.re) .board > * > :nth-child(2) { animation-delay: .08s }
html:not(.re) .scroll > :nth-child(3), html:not(.re) .board > * > :nth-child(3) { animation-delay: .16s }
html:not(.re) .scroll > :nth-child(n+4), html:not(.re) .board > * > :nth-child(n+4) { animation-delay: .24s }
html:not(.re) .scrim { animation: sc-fade .5s .15s both; }
html:not(.re) .layer { animation: sc-pop .55s .3s cubic-bezier(.2,.8,.2,1) both; }
html:not(.re) .toasts .layer { animation-name: sc-rise; }
html:not(.re) .toasts .layer:nth-child(2) { animation-delay: .4s } html:not(.re) .toasts .layer:nth-child(3) { animation-delay: .5s }
html:not(.re) .toasts .layer:nth-child(4) { animation-delay: .6s } html:not(.re) .toasts .layer:nth-child(5) { animation-delay: .7s }
.app { transition: grid-template-columns .45s cubic-bezier(.2,.8,.2,1); }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
</style>`;
if (!only) {
  const tpl = fs.readFileSync(path.join(src, SHOWCASE), "utf8");
  if (!tpl.includes("/*PAGES*/")) throw new Error(`${SHOWCASE}: missing /*PAGES*/`);
  const pages = Object.fromEntries(Object.entries(built).map(([k, v]) => [k, v.replace("</head>", () => MOTION + "</head>")]));
  const json = JSON.stringify(pages).replace(/<\//g, "<\\/").replace(/<!--/g, "<\\u0021--")
    // viewport units inside the embedded pages refer to each iframe; escaping keeps auto-height previewers from flagging them
    .replace(/(\d)v([hw])\b/g, (_, d, u) => `${d}v\\u00${u === "h" ? "68" : "77"}`);
  const out = tpl.replace("/*PAGES*/{}", () => json);
  fs.writeFileSync(path.join(here, SHOWCASE), out);
  if (preview) fs.writeFileSync(path.join(preview, SHOWCASE), out);
  console.log("built", SHOWCASE, Math.round(out.length / 1024) + "KB");
}

// app.html: the clickable prototype. Every page embedded once (iframe srcdoc), one window, a history and a screen map;
// the host maps clicks inside each page to the screen they lead to. Skipped when building a prefix.
if (!only) {
  const tpl = fs.readFileSync(path.join(src, APP), "utf8");
  if (!tpl.includes("/*PAGES*/{}")) throw new Error(`${APP}: missing /*PAGES*/`);
  // the app gets the showcase entrance motion too; the router turns it off a second after each screen arrives
  const withMotion = Object.fromEntries(Object.entries(built).map(([k, v]) => [k, v.replace("</head>", () => MOTION + "</head>")]));
  const json = JSON.stringify(withMotion).replace(/<\//g, "<\\/").replace(/<!--/g, "<\\u0021--")
    // viewport units inside the embedded pages refer to each iframe; escaping keeps auto-height previewers from flagging them
    .replace(/(\d)v([hw])\b/g, (_, d, u) => `${d}v\\u00${u === "h" ? "68" : "77"}`);
  const out = tpl.replace("/*PAGES*/{}", () => json);
  fs.writeFileSync(path.join(here, APP), out);
  console.log("built", APP, Math.round(out.length / 1024) + "KB");
}
