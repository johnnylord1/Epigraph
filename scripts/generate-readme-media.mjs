import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const MOCKUPS = path.join(ROOT, "docs", "mockups", "redesign");
const OUTPUT = path.join(ROOT, "docs", "assets", "readme");
const APP_MARK_PATH = path.join(MOCKUPS, "assets", "mark-cut.webp");

export const CAPTURE_SPECS = [
  { id: "desktop-nocturne", page: "library.html" },
  { id: "desktop-light", page: "theme-preview.html", hash: "#Light", hideThemeNotice: true },
  { id: "sources", page: "sources.html" },
  { id: "series", page: "series.html" },
  { id: "comic-reader", page: "reader.html" },
  { id: "novel-reader", page: "reader-text.html" },
  { id: "book-reader", page: "reader-book.html" },
  { id: "sync-pairing", page: "settings-sync-pair.html" },
  { id: "first-run-welcome", page: "firstrun.html" },
  { id: "first-run-themes", page: "firstrun-theme.html" },
  { id: "first-run-data", page: "firstrun-begin.html" },
  { id: "first-run-sync-pairing", page: "firstrun-sync.html" },
  { id: "first-run-library-pick", page: "firstrun-discover.html" },
  { id: "first-run-ready", page: "firstrun-done.html" },
];

export const FIRST_RUN_IDS = [
  "first-run-welcome",
  "first-run-themes",
  "first-run-data",
  "first-run-sync-pairing",
  "first-run-library-pick",
  "first-run-ready",
];
export const FIRST_RUN_TOUR_IDS = FIRST_RUN_IDS;

export const TOUR_IDS = [
  "series",
  "comic-reader",
  "novel-reader",
  "book-reader",
  "sources",
  "sync-pairing",
  "desktop-nocturne",
];

const THEME_NAMES = ["Forest", "Sepia", "Light", "Nocturne"];
export const READY_SELECTOR = ".app, .rd, .fr";
const HERO_FRAME_COUNT = 120;

const HERO_PALETTES = {
  dark: {
    bg0: "#0e0c16",
    bg1: "#161322",
    bg2: "#1d1830",
    ink: "#f6f3fc",
    muted: "rgba(246, 243, 252, 0.72)",
    subtle: "rgba(246, 243, 252, 0.48)",
    accent: "#c4aef8",
    ok: "#7ed9b4",
    line: "rgba(246, 243, 252, 0.08)",
    glowA: "rgba(162, 128, 248, 0.24)",
    glowB: "rgba(92, 138, 224, 0.13)",
    glowC: "rgba(196, 174, 248, 0.09)",
    starStart: [246, 243, 255],
    starPurple: [192, 158, 255],
    sparkleStart: [248, 244, 255],
    sparklePurple: [196, 162, 255],
  },
  light: {
    bg0: "#f4f2fa",
    bg1: "#faf9fe",
    bg2: "#ffffff",
    ink: "#1a1726",
    muted: "rgba(26, 23, 38, 0.70)",
    subtle: "rgba(26, 23, 38, 0.50)",
    accent: "#6c4fc2",
    ok: "#248962",
    line: "rgba(26, 23, 38, 0.08)",
    glowA: "rgba(146, 114, 232, 0.16)",
    glowB: "rgba(98, 152, 218, 0.09)",
    glowC: "rgba(168, 136, 240, 0.07)",
    starStart: [18, 16, 26],
    starPurple: [108, 79, 194],
    sparkleStart: [20, 18, 30],
    sparklePurple: [108, 79, 194],
  },
};

export function makeHeroHtml(theme, iconDataUri) {
  const p = HERO_PALETTES[theme];
  if (!p) throw new Error("Unknown hero theme: " + theme);
  if (typeof iconDataUri !== "string" || !iconDataUri.startsWith("data:image/")) {
    throw new Error("Missing Epigraph app mark data URI");
  }
  // 116 stars with looping drift vectors, twinkle phase, and late-cycle purple color shift.
  let seed = 41;
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const starSpecs = [];
  for (let i = 0; i < 116; i += 1) {
    const x = Math.round(rnd() * 1540 + 30);
    const y = Math.round(rnd() * 424 + 28);
    const inCopyZone = x > 80 && x < 840 && y > 105 && y < 375;
    if (inCopyZone && rnd() > 0.22) continue;
    const r = Number((0.7 + rnd() * 1.35).toFixed(2));
    const base = Number((inCopyZone ? 0.16 + rnd() * 0.2 : 0.34 + rnd() * 0.6).toFixed(2));
    const phase = Number((rnd() * Math.PI * 2).toFixed(3));
    const dx = Number(((rnd() > 0.5 ? 1 : -1) * (14 + rnd() * 24)).toFixed(1));
    const dy = Number(((rnd() > 0.5 ? 1 : -1) * (8 + rnd() * 16)).toFixed(1));
    const freq = rnd() > 0.62 ? 2 : 1;
    const colorDelay = Number((rnd() * 0.16).toFixed(3));
    starSpecs.push({ x, y, r, base: theme === "light" ? Number((base * 0.88).toFixed(2)) : base, phase, dx, dy, freq, colorDelay });
  }
  const starNodes = starSpecs
    .map(
      (s, idx) =>
        `<circle class="tw-star" data-idx="${idx}" cx="${s.x}" cy="${s.y}" r="${s.r}" fill="rgb(${p.starStart.join(",")})" opacity="${s.base}" />`,
    )
    .join("");

  const sparkleSpecs = [
    { cx: 1084, cy: 96, s: 10, phase: 0.2, dx: 18, dy: -12 },
    { cx: 1478, cy: 116, s: 12, phase: 1.7, dx: -16, dy: 14 },
    { cx: 1486, cy: 356, s: 9.5, phase: 3.2, dx: -14, dy: -12 },
    { cx: 1124, cy: 374, s: 9, phase: 4.8, dx: 16, dy: 10 },
    { cx: 918, cy: 78, s: 7, phase: 2.5, dx: 14, dy: 9 },
  ];
  const sparkleNodes = sparkleSpecs
    .map(
      (sp, idx) =>
        `<g class="tw-sparkle" data-idx="${idx}" transform="translate(${sp.cx} ${sp.cy})"><path class="tw-sparkle-p" d="M0 ${-sp.s} Q0 0 ${sp.s} 0 Q0 0 0 ${sp.s} Q0 0 ${-sp.s} 0 Q0 0 0 ${-sp.s} Z" fill="rgb(${p.sparkleStart.join(",")})" /></g>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400;1,6..72,500&family=Shippori+Mincho:wght@500&family=Noto+Serif+JP:wght@300&display=swap");
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1600px;
    height: 480px;
    overflow: hidden;
    background: transparent;
    font-family: "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
  }
  .hero {
    position: relative;
    width: 1600px;
    height: 480px;
    border-radius: 28px;
    overflow: hidden;
    background:
      radial-gradient(1080px 580px at 88% 54%, ${p.glowA} 0%, ${p.glowC} 42%, transparent 78%),
      radial-gradient(680px 440px at 12% 110%, ${p.glowB} 0%, transparent 74%),
      linear-gradient(132deg, ${p.bg0} 0%, ${p.bg1} 58%, ${p.bg2} 100%);
    border: 1px solid ${p.line};
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 110px;
  }
  .aurora {
    position: absolute;
    inset: -120px -80px;
    pointer-events: none;
    background:
      radial-gradient(820px 460px at 82% 48%, ${p.glowA} 0%, transparent 74%),
      radial-gradient(620px 380px at 66% 68%, ${p.glowB} 0%, transparent 76%);
    opacity: 0.62;
    transform-origin: 78% 50%;
  }
  .sky-svg {
    position: absolute;
    inset: 0;
    width: 1600px;
    height: 480px;
    pointer-events: none;
  }
  .hairline {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: linear-gradient(90deg, transparent 8%, ${p.accent} 50%, transparent 92%);
    opacity: 0.68;
  }
  .copy {
    position: relative;
    z-index: 2;
    max-width: 890px;
  }
  .brand-line {
    display: inline-flex;
    align-items: baseline;
    gap: 14px;
    margin-bottom: 22px;
  }
  .kk-brand {
    font-family: "Shippori Mincho", "Newsreader", Georgia, serif;
    font-size: 20px;
    font-weight: 500;
    color: ${p.ink};
    letter-spacing: 0.01em;
  }
  .kk {
    font-family: "Noto Serif JP", serif;
    font-weight: 300;
    color: ${p.accent};
    font-feature-settings: "halt" 1;
  }
  .brand-meta {
    font-size: 14px;
    font-weight: 500;
    color: ${p.subtle};
  }
  h1 {
    margin: 0;
    font-size: 64px;
    line-height: 1.07;
    font-weight: 500;
    letter-spacing: -0.032em;
    color: ${p.ink};
  }
  h1 em {
    font-family: "Newsreader", Georgia, serif;
    font-style: italic;
    font-weight: 500;
    color: ${p.accent};
    letter-spacing: -0.014em;
  }
  .sub {
    margin: 20px 0 0;
    font-size: 19.5px;
    line-height: 1.45;
    font-weight: 400;
    color: ${p.muted};
    max-width: 680px;
  }
  .foot {
    margin-top: 34px;
    padding-top: 18px;
    border-top: 1px solid ${p.line};
    display: inline-flex;
    align-items: center;
    gap: 14px;
    font-size: 13.5px;
    font-weight: 500;
    color: ${p.subtle};
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: ${p.ok};
    display: inline-block;
  }
  .sep { opacity: 0.45; }
  .art {
    position: relative;
    z-index: 2;
    width: 320px;
    height: 320px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .mark-float {
    position: relative;
    width: 184px;
    height: 262px;
    display: flex;
    align-items: center;
    justify-content: center;
    filter: drop-shadow(0 28px 42px ${theme === "light" ? "rgba(42, 26, 98, 0.22)" : "rgba(0, 0, 0, 0.62)"});
  }
  .mark-float img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: contain;
  }
</style>
</head>
<body>
  <div class="hero">
    <div class="aurora" id="aurora"></div>
    <div class="hairline" id="hairline"></div>
    <svg class="sky-svg" viewBox="0 0 1600 480" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${starNodes}
      ${sparkleNodes}
    </svg>
    <div class="copy">
      <div class="brand-line">
        <span class="kk-brand"><span class="kk">「</span>Epigraph<span class="kk">」</span></span>
        <span class="brand-meta">Desktop &amp; Android</span>
      </div>
      <h1>One library.<br />Every format, <em>itself.</em></h1>
      <div class="sub">Comics, web novels, EPUB and PDF in one quiet local-first workspace that follows you to your phone.</div>
      <div class="foot">
        <span><i class="dot"></i></span>
        <span>Local-first</span>
        <span class="sep">&middot;</span>
        <span>Tauri v2 &amp; Kotlin Compose</span>
        <span class="sep">&middot;</span>
        <span>Sync V4</span>
      </div>
    </div>
    <div class="art">
      <div class="mark-float" id="markFloat">
        <img src="${iconDataUri}" alt="Epigraph mark" />
      </div>
    </div>
  </div>
  <script>
    const STAR_SPECS = ${JSON.stringify(starSpecs)};
    const SPARKLE_SPECS = ${JSON.stringify(sparkleSpecs)};
    const STAR_START = ${JSON.stringify(p.starStart)};
    const STAR_PURPLE = ${JSON.stringify(p.starPurple)};
    const SPARKLE_START = ${JSON.stringify(p.sparkleStart)};
    const SPARKLE_PURPLE = ${JSON.stringify(p.sparklePurple)};
    const IS_LIGHT = ${theme === "light" ? "true" : "false"};

    const stars = [...document.querySelectorAll('.tw-star')];
    const sparkles = [...document.querySelectorAll('.tw-sparkle')];
    const sparklePaths = [...document.querySelectorAll('.tw-sparkle-p')];
    const aurora = document.getElementById('aurora');
    const hairline = document.getElementById('hairline');
    const markFloat = document.getElementById('markFloat');

    const mixRgb = (a, b, k) =>
      'rgb(' +
      Math.round(a[0] + (b[0] - a[0]) * k) + ',' +
      Math.round(a[1] + (b[1] - a[1]) * k) + ',' +
      Math.round(a[2] + (b[2] - a[2]) * k) + ')';

    // Smooth purple surge near the second half / end of the cycle (peaks ~0.78, eases back by 1.0).
    const purpleCurve = (t, delay) => {
      const u = (t - delay + 1) % 1;
      if (u < 0.35) return 0;
      if (u < 0.78) {
        const k = (u - 0.35) / 0.43;
        return 0.5 - 0.5 * Math.cos(k * Math.PI);
      }
      const k = (u - 0.78) / 0.22;
      return 0.5 + 0.5 * Math.cos(k * Math.PI);
    };

    window.__setPhase = (t) => {
      const a = t * Math.PI * 2;
      stars.forEach((el, idx) => {
        const s = STAR_SPECS[idx];
        const cx = s.x + Math.cos(a + s.phase) * s.dx;
        const cy = s.y + Math.sin(a * s.freq + s.phase) * s.dy;
        el.setAttribute('cx', cx.toFixed(1));
        el.setAttribute('cy', cy.toFixed(1));
        const wave = 0.52 + 0.48 * Math.sin(a * s.freq + s.phase * 1.3);
        el.setAttribute('opacity', (s.base * wave).toFixed(3));
        const pm = purpleCurve(t, s.colorDelay);
        el.setAttribute('fill', mixRgb(STAR_START, STAR_PURPLE, pm));
      });
      sparkles.forEach((el, idx) => {
        const sp = SPARKLE_SPECS[idx];
        const x = sp.cx + Math.cos(a + sp.phase) * sp.dx;
        const y = sp.cy + Math.sin(a + sp.phase) * sp.dy;
        const pulse = 0.5 + 0.5 * Math.sin(a + sp.phase);
        const scale = (0.72 + 0.42 * pulse).toFixed(3);
        const opacity = ((IS_LIGHT ? 0.45 : 0.40) + (IS_LIGHT ? 0.50 : 0.58) * pulse).toFixed(3);
        el.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') scale(' + scale + ')');
        el.setAttribute('opacity', opacity);
        const pm = purpleCurve(t, idx * 0.03);
        sparklePaths[idx].setAttribute('fill', mixRgb(SPARKLE_START, SPARKLE_PURPLE, pm));
      });
      const dy = (Math.sin(a) * -5.0).toFixed(2);
      markFloat.style.transform = 'translateY(' + dy + 'px)';
      const auraScale = (1 + 0.05 * Math.sin(a - 0.4)).toFixed(4);
      const auraTx = (Math.cos(a) * 18).toFixed(1);
      const auraTy = (Math.sin(a) * 10).toFixed(1);
      aurora.style.transform = 'translate(' + auraTx + 'px,' + auraTy + 'px) scale(' + auraScale + ')';
      aurora.style.opacity = (0.56 + 0.28 * purpleCurve(t, 0)).toFixed(3);
      hairline.style.opacity = (0.44 + 0.44 * (0.5 + 0.5 * Math.sin(a + 0.8))).toFixed(3);
    };
    window.__setPhase(0);
  </script>
</body>
</html>`;
}

function findBrowser() {
  const envBrowser = process.env.EPIGRAPH_BROWSER_PATH || process.env.CHROME_PATH;
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const candidates = [
    envBrowser,
    path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (fsSync.statSync(candidate).isFile()) return candidate;
    } catch {
      // Continue through the supported browser locations.
    }
  }
  throw new Error("Install Microsoft Edge or Chrome, or set EPIGRAPH_BROWSER_PATH.");
}

async function waitForPage(page) {
  await page.waitForSelector(READY_SELECTOR, { state: "visible", timeout: 30000 });
  await Promise.race([
    page.evaluate(() => document.fonts.ready.then(() => true)),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
  await page.waitForTimeout(250);
}

async function captureHeroFrames(browser, theme, iconDataUri, tempDir) {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 480 },
    deviceScaleFactor: 1,
    colorScheme: theme,
  });
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    const html = makeHeroHtml(theme, iconDataUri);
    await page.setContent(html, { waitUntil: "networkidle", timeout: 30000 }).catch(async () => {
      await page.setContent(html, { waitUntil: "load", timeout: 30000 });
    });
    await Promise.race([
      page.evaluate(() => document.fonts.ready.then(() => true)),
      new Promise((resolve) => setTimeout(resolve, 3500)),
    ]);
    for (let i = 0; i < HERO_FRAME_COUNT; i += 1) {
      await page.evaluate((t) => window.__setPhase(t), i / HERO_FRAME_COUNT);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
      const framePath = path.join(tempDir, `hero-${theme}-${String(i).padStart(3, "0")}.png`);
      await fs.writeFile(framePath, Buffer.from(data, "base64"));
    }
  } finally {
    await cdp.detach().catch(() => {});
    await page.close();
  }
}

async function capture(browser, spec, target) {
  const pagePath = path.join(MOCKUPS, spec.page);
  const stat = await fs.stat(pagePath);
  if (stat.size > 2_000_000) throw new Error("Refusing oversized mockup capture input: " + spec.page);
  if (spec.page === "app.html" || spec.page === "showcase.html") {
    throw new Error("Monolithic prototype captures are prohibited.");
  }
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: spec.id === "desktop-light" ? "light" : "dark",
  });
  try {
    const url = pathToFileURL(pagePath).href + (spec.hash || "");
    await page.goto(url, { waitUntil: "load", timeout: 60000 });
    await waitForPage(page);
    if (spec.hideThemeNotice) {
      await page.evaluate(() => document.querySelector(".notice.tpv")?.remove());
    }
    await page.screenshot({ path: target, type: "png", animations: "disabled" });
  } finally {
    await page.close();
  }
}

// Record continuous, unbroken 30fps compositor scenes (zero static snapHold freezes).
async function startContinuousRecorder(page, seqDir, prefix) {
  const cdp = await page.context().newCDPSession(page);
  const scenes = [];
  let current = null;
  let idx = 0;

  cdp.on("Page.screencastFrame", (ev) => {
    void cdp.send("Page.screencastFrameAck", { sessionId: ev.sessionId }).catch(() => {});
    if (!current) return;
    current.frames.push({
      ts: ev.metadata?.timestamp ?? Date.now() / 1000,
      buf: Buffer.from(ev.data, "base64"),
    });
  });

  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 98,
    maxWidth: 1280,
    maxHeight: 800,
    everyNthFrame: 1,
  });

  return {
    async recordScene(fn) {
      const seg = { frames: [] };
      // Capture an initial anchor frame at t0 so the uniform clock starts immediately.
      const { data: firstData } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 98, fromSurface: true });
      const tStart = Date.now() / 1000;
      seg.frames.push({ ts: tStart, buf: Buffer.from(firstData, "base64"), wallAnchor: true });
      current = seg;
      await fn();
      const tEnd = Date.now() / 1000;
      current = null;

      // Normalize compositor timestamps onto wall duration if needed and flush to disk.
      const scFrames = seg.frames.slice(1);
      const written = [];
      if (scFrames.length >= 2) {
        const sc0 = scFrames[0].ts;
        for (const f of scFrames) {
          const file = path.join(seqDir, `${prefix}-${String(idx++).padStart(4, "0")}.jpg`);
          await fs.writeFile(file, f.buf);
          written.push({ file, relMs: Math.max(0, Math.round((f.ts - sc0) * 1000)) });
        }
        const totalMs = Math.max(Math.round((tEnd - tStart) * 1000), written[written.length - 1].relMs + 34);
        scenes.push({ totalMs, frames: written });
      } else {
        const file = path.join(seqDir, `${prefix}-${String(idx++).padStart(4, "0")}.jpg`);
        await fs.writeFile(file, seg.frames[0].buf);
        scenes.push({ totalMs: Math.max(500, Math.round((tEnd - tStart) * 1000)), frames: [{ file, relMs: 0 }] });
      }
    },
    async stop() {
      current = null;
      await cdp.send("Page.stopScreencast").catch(() => {});
      await cdp.detach().catch(() => {});
      await fs.writeFile(path.join(seqDir, "manifest.json"), JSON.stringify(scenes), "utf8");
      return idx;
    },
  };
}

async function recordFirstRunMotion(browser, tempDir) {
  const seqDir = path.join(tempDir, "seq-firstrun");
  await fs.mkdir(seqDir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: "dark" });
  const rec = await startContinuousRecorder(page, seqDir, "fr");
  let count = 0;
  try {
    // Scene 1: Theme slabs — continuous live recording through Forest wash, scroll, and Light wash.
    await page.goto(pathToFileURL(path.join(MOCKUPS, "firstrun-theme.html")).href, { waitUntil: "load", timeout: 60000 });
    await waitForPage(page);
    await page.waitForTimeout(1400);
    await rec.recordScene(async () => {
      await page.waitForTimeout(450);
      const forestSlab = page.locator('.th-it[data-t="Forest"]').first();
      if (await forestSlab.count()) {
        await forestSlab.click();
        await page.waitForTimeout(1150);
      }
      const nextPg = page.locator('[data-pg="1"]').first();
      if (await nextPg.count()) {
        await nextPg.click();
        await page.waitForTimeout(550);
      }
      const lightSlab = page.locator('.th-it[data-t="Light"]').first();
      if (await lightSlab.count()) {
        await lightSlab.click();
        await page.waitForTimeout(1200);
      }
    });

    // Scene 2: Your data turntable — continuous live 3-scene glides.
    await page.goto(pathToFileURL(path.join(MOCKUPS, "firstrun-begin.html")).href, { waitUntil: "load", timeout: 60000 });
    await waitForPage(page);
    await page.waitForTimeout(1400);
    await rec.recordScene(async () => {
      await page.waitForTimeout(450);
      const opts = page.locator(".ring .opt");
      if ((await opts.count()) >= 3) {
        await opts.nth(0).click();
        await page.waitForTimeout(950);
        await opts.nth(2).click();
        await page.waitForTimeout(950);
      }
    });

    // Scene 3: Sync pairing — continuous phone scan -> 6-digit code flip wave -> sync transfer.
    await page.goto(pathToFileURL(path.join(MOCKUPS, "firstrun-sync.html")).href, { waitUntil: "load", timeout: 60000 });
    await waitForPage(page);
    await page.waitForTimeout(1400);
    await rec.recordScene(async () => {
      await page.waitForTimeout(450);
      const pickBtn = page.locator("[data-pick], [data-beat='code']").first();
      if (await pickBtn.count()) {
        await pickBtn.click();
        await page.waitForTimeout(1250);
      }
      const syncBeat = page.locator("[data-beat='sync']").first();
      if (await syncBeat.count()) {
        await syncBeat.click();
        await page.waitForTimeout(1250);
      }
    });
  } finally {
    count = await rec.stop();
    await page.close();
  }
  console.log(`Recorded ${count} continuous First Run compositor frames`);
  return count;
}

async function recordDesktopMotion(browser, tempDir) {
  const seqDir = path.join(tempDir, "seq-desktop");
  await fs.mkdir(seqDir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: "dark" });
  const rec = await startContinuousRecorder(page, seqDir, "dk");
  let count = 0;
  try {
    await page.goto(pathToFileURL(path.join(MOCKUPS, "library.html")).href, { waitUntil: "load", timeout: 60000 });
    await waitForPage(page);
    await page.waitForTimeout(700);
    // One unbroken continuous recording through Recents FLIP, Activity tabs, and Sidebar rail.
    await rec.recordScene(async () => {
      await page.waitForTimeout(550);
      const updatesNav = page.locator(".side a").filter({ hasText: "Updates" }).first();
      if (await updatesNav.count()) {
        await updatesNav.click();
        await page.waitForTimeout(1050);
      }
      const historyNav = page.locator(".side a").filter({ hasText: "History" }).first();
      if (await historyNav.count()) {
        await historyNav.click();
        await page.waitForTimeout(1050);
        await historyNav.click();
        await page.waitForTimeout(850);
      }
      const bell = page.locator("[data-bell]").first();
      if (await bell.count()) {
        await bell.click();
        await page.waitForTimeout(800);
        const actUpdatesTab = page.locator(".actp [data-atab='updates']").first();
        if (await actUpdatesTab.count()) {
          await actUpdatesTab.click();
          await page.waitForTimeout(750);
        }
        const actHistTab = page.locator(".actp [data-atab='history']").first();
        if (await actHistTab.count()) {
          await actHistTab.click();
          await page.waitForTimeout(750);
        }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(550);
      }
      const railToggle = page.locator(".ib.tog").first();
      if (await railToggle.count()) {
        await railToggle.click();
        await page.waitForTimeout(900);
        await railToggle.click();
        await page.waitForTimeout(750);
      }
    });
  } finally {
    count = await rec.stop();
    await page.close();
  }
  console.log(`Recorded ${count} continuous Desktop compositor frames`);
  return count;
}

const PYTHON_ENCODER = [
  "import glob, json, os, sys",
  "from PIL import Image, ImageOps, features",
  "",
  "temp_dir, output_dir = sys.argv[1], sys.argv[2]",
  "if not features.check('webp'):",
  "    raise SystemExit('Pillow was built without WebP support')",
  "",
  "def encode_heroes():",
  "    for theme in ('dark', 'light'):",
  "        hframes = []",
  "        for i in range(120):",
  "            fp = os.path.join(temp_dir, 'hero-{}-{:03d}.png'.format(theme, i))",
  "            with Image.open(fp) as im:",
  "                hframes.append(ImageOps.fit(im.convert('RGBA'), (1280, 384), method=Image.Resampling.LANCZOS))",
  "        out = os.path.join(output_dir, 'hero-{}.webp'.format(theme))",
  "        hframes[0].save(out, 'WEBP', save_all=True, append_images=hframes[1:], duration=42, loop=0, quality=88, method=3, minimize_size=False)",
  "        print('hero-{}.webp  {:,} bytes  ({} frames @ 24fps)'.format(theme, os.path.getsize(out), len(hframes)))",
  "",
  "def encode_manifest_sequence(seq_subdir, out_name, target_size=(960, 600), quality=86, step_ms=36):",
  "    mpath = os.path.join(temp_dir, seq_subdir, 'manifest.json')",
  "    with open(mpath, 'r', encoding='utf-8') as f:",
  "        scenes = json.load(f)",
  "    if not scenes:",
  "        raise SystemExit('No compositor scenes in ' + seq_subdir)",
  "    cache = {}",
  "    def load_img(fp):",
  "        if fp not in cache:",
  "            with Image.open(fp) as im:",
  "                cache[fp] = ImageOps.fit(im.convert('RGB'), target_size, method=Image.Resampling.LANCZOS)",
  "        return cache[fp]",
  "    sampled_scenes = []",
  "    for sc in scenes:",
  "        sframes = sc.get('frames', [])",
  "        if not sframes:",
  "            continue",
  "        span_ms = int(sc.get('totalMs', sframes[-1]['relMs'] + step_ms))",
  "        pos = 0",
  "        sc_list = []",
  "        for t_ms in range(0, span_ms, step_ms):",
  "            while pos + 1 < len(sframes) and sframes[pos + 1]['relMs'] <= t_ms:",
  "                pos += 1",
  "            sc_list.append(sframes[pos]['file'])",
  "        if sc_list:",
  "            sampled_scenes.append(sc_list)",
  "    frames, durs = [], []",
  "    def push_frame(img, ms, key=None):",
  "        if key is not None and push_frame.last_key == key and durs:",
  "            durs[-1] += ms",
  "        else:",
  "            frames.append(img)",
  "            durs.append(ms)",
  "            push_frame.last_key = key",
  "    push_frame.last_key = None",
  "    for si, sc_list in enumerate(sampled_scenes):",
  "        for fp in sc_list:",
  "            push_frame(load_img(fp), step_ms, fp)",
  "        # Smooth 7-frame crossfade between distinct scenes (and loop back cleanly for multi-scene tours).",
  "        if len(sampled_scenes) > 1:",
  "            end_img = load_img(sc_list[-1])",
  "            next_img = load_img(sampled_scenes[(si + 1) % len(sampled_scenes)][0])",
  "            for k in range(1, 8):",
  "                push_frame(Image.blend(end_img, next_img, k / 8.0), step_ms, None)",
  "    out = os.path.join(output_dir, out_name)",
  "    frames[0].save(out, 'WEBP', save_all=True, append_images=frames[1:], duration=durs, loop=0, quality=quality, method=3, minimize_size=False)",
  "    print('{}  {:,} bytes  ({} frames, {:.1f}s continuous @ 28fps)'.format(out_name, os.path.getsize(out), len(frames), sum(durs) / 1000.0))",
  "",
  "if not (len(sys.argv) > 3 and sys.argv[3] == '--tours-only'):",
  "    encode_heroes()",
  "encode_manifest_sequence('seq-firstrun', 'first-run-tour.webp', target_size=(960, 600), quality=86)",
  "encode_manifest_sequence('seq-desktop', 'desktop-tour.webp', target_size=(960, 600), quality=86)",
  "",
  "size_by_id = {}",
  "for name in os.listdir(temp_dir):",
  "    if name.endswith('.png') and not name.startswith('hero-'):",
  "        with Image.open(os.path.join(temp_dir, name)) as image:",
  "            size_by_id[name[:-4]] = image.convert('RGB').copy()",
  "theme_ids = ['theme-forest', 'theme-sepia', 'theme-light', 'theme-nocturne']",
  "if all(name in size_by_id for name in theme_ids):",
  "    theme_sources = [ImageOps.fit(size_by_id[name], (960, 600), method=Image.Resampling.LANCZOS) for name in theme_ids]",
  "    theme_frames, theme_durations = [], []",
  "    for index, image in enumerate(theme_sources):",
  "        theme_frames.append(image)",
  "        theme_durations.append(1600)",
  "        next_image = theme_sources[(index + 1) % len(theme_sources)]",
  "        for step in range(1, 18):",
  "            theme_frames.append(Image.blend(image, next_image, step / 18.0))",
  "            theme_durations.append(36)",
  "    tout = os.path.join(output_dir, 'desktop-themes.webp')",
  "    theme_frames[0].save(tout, 'WEBP', save_all=True, append_images=theme_frames[1:], duration=theme_durations, loop=0, quality=88, method=3, minimize_size=False)",
  "    print('desktop-themes.webp  {:,} bytes  ({} frames @ 28fps)'.format(os.path.getsize(tout), len(theme_frames)))",
  "",
  "if len(sys.argv) > 3 and sys.argv[3] in ('--animations-only', '--tours-only'):",
  "    raise SystemExit(0)",
  "",
  "expected = ['desktop-nocturne', 'desktop-light', 'sources', 'series', 'comic-reader', 'novel-reader', 'book-reader', 'sync-pairing', 'first-run-welcome', 'first-run-themes', 'first-run-data', 'first-run-sync-pairing', 'first-run-library-pick', 'first-run-ready']",
  "missing = [name for name in expected if name not in size_by_id]",
  "if missing:",
  "    raise SystemExit('Missing captures: ' + ', '.join(missing))",
  "",
  "def read_scaled(name, target=None):",
  "    image = size_by_id[name]",
  "    if target is None:",
  "        return image",
  "    return ImageOps.fit(image, target, method=Image.Resampling.LANCZOS)",
  "",
  "still_map = {",
  "    'desktop-nocturne': ('desktop-nocturne.webp', (1920, 1200), 90),",
  "    'desktop-light': ('desktop-light.webp', (1920, 1200), 90),",
  "    'comic-reader': ('comic-reader.webp', (1920, 1200), 90),",
  "    'novel-reader': ('novel-reader.webp', (1920, 1200), 90),",
  "    'book-reader': ('book-reader.webp', (1920, 1200), 90),",
  "    'sources': ('sources.webp', (1920, 1200), 90),",
  "    'sync-pairing': ('sync-pairing.webp', (1920, 1200), 90),",
  "    'first-run-welcome': ('first-run-welcome.webp', (1920, 1200), 88),",
  "    'first-run-themes': ('first-run-themes.webp', (1920, 1200), 88),",
  "    'first-run-data': ('first-run-your-data.webp', (1920, 1200), 88),",
  "    'first-run-sync-pairing': ('first-run-sync-pairing.webp', (1920, 1200), 88),",
  "    'first-run-library-pick': ('first-run-library-pick.webp', (1920, 1200), 88),",
  "    'first-run-ready': ('first-run-ready.webp', (1920, 1200), 88),",
  "}",
  "for source, (filename, target, quality) in still_map.items():",
  "    image = read_scaled(source, target)",
  "    image.save(os.path.join(output_dir, filename), 'WEBP', quality=quality, method=6, exact=True)",
  "",
  "files = ['hero-dark.webp', 'hero-light.webp', 'desktop-nocturne.webp', 'desktop-light.webp', 'desktop-tour.webp', 'desktop-themes.webp', 'first-run-tour.webp']",
  "files += ['comic-reader.webp', 'novel-reader.webp', 'book-reader.webp', 'sources.webp', 'sync-pairing.webp']",
  "files += [filename for filename, target, quality in still_map.values() if filename.startswith('first-run-')]",
  "total = 0",
  "for filename in files:",
  "    size = os.path.getsize(os.path.join(output_dir, filename))",
  "    total += size",
  "    print('{}  {:,} bytes'.format(filename, size))",
  "print('TOTAL  {:,} bytes ({:.2f} MiB)'.format(total, total / (1024 * 1024)))",
  "if total > 12_000_000:",
  "    raise SystemExit('Generated assets exceed the 12.0 MB safety budget')",
].join("\n");

async function main() {
  await fs.mkdir(OUTPUT, { recursive: true });
  const tempDir = path.join(OUTPUT, ".capture-" + process.pid);
  await fs.rm(tempDir, { recursive: true, force: true });
  await fs.mkdir(tempDir, { recursive: true });
  let browser;
  try {
    const markBytes = await fs.readFile(APP_MARK_PATH);
    const iconDataUri = "data:image/webp;base64," + markBytes.toString("base64");

    const executablePath = findBrowser();
    console.log("Browser: " + executablePath);
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ["--allow-file-access-from-files", "--disable-background-networking"],
    });

    if (process.argv.includes("--desktop-motion-only")) {
      await recordDesktopMotion(browser, tempDir);
      const python = process.env.PYTHON || "python";
      const deskPy = [
        "import glob, os, sys",
        "from PIL import Image, ImageOps",
        "temp_dir, output_dir = sys.argv[1], sys.argv[2]",
        "paths = sorted(glob.glob(os.path.join(temp_dir, 'seq-desktop', '*.png')))",
        "frames = [ImageOps.fit(Image.open(fp).convert('RGB'), (1040, 650), method=Image.Resampling.LANCZOS) for fp in paths]",
        "out_path = os.path.join(output_dir, 'desktop-tour.webp')",
        "frames[0].save(out_path, 'WEBP', save_all=True, append_images=frames[1:], duration=105, loop=0, quality=84, method=4, minimize_size=True)",
        "print('desktop-tour.webp  {:,} bytes  ({} frames)'.format(os.path.getsize(out_path), len(frames)))",
      ].join("\n");
      const enc = spawnSync(python, ["-c", deskPy, tempDir, OUTPUT], { encoding: "utf8", windowsHide: true });
      if (enc.stdout) process.stdout.write(enc.stdout);
      if (enc.stderr) process.stderr.write(enc.stderr);
      if (enc.status !== 0) throw new Error("Desktop motion WebP encoding failed");
      return;
    }

    if (process.argv.includes("--social-only")) {
      const spage = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1, colorScheme: "dark" });
      try {
        const html = makeHeroHtml("dark", iconDataUri)
          .replaceAll("height: 480px;", "height: 640px;")
          .replaceAll("width: 1600px;", "width: 1280px;")
          .replace('viewBox="0 0 1600 480"', 'viewBox="0 0 1280 640"')
          .replace("border-radius: 28px;", "border-radius: 0;")
          .replace("padding: 0 110px;", "padding: 0 88px;")
          .replace("font-size: 64px;", "font-size: 56px;")
          .replace("max-width: 890px;", "max-width: 700px;");
        await spage.setContent(html, { waitUntil: "networkidle", timeout: 30000 }).catch(async () => {
          await spage.setContent(html, { waitUntil: "load", timeout: 30000 });
        });
        await Promise.race([
          spage.evaluate(() => document.fonts.ready.then(() => true)),
          new Promise((resolve) => setTimeout(resolve, 3500)),
        ]);
        await spage.evaluate(() => window.__setPhase && window.__setPhase(0.76));
        const outPath = path.join(OUTPUT, "social-preview.png");
        await spage.screenshot({ path: outPath, type: "png" });
        console.log("social-preview.png  " + (await fs.stat(outPath)).size + " bytes (1280x640)");
      } finally {
        await spage.close();
      }
      return;
    }

    const toursOnly = process.argv.includes("--tours-only");
    if (!toursOnly) {
      await captureHeroFrames(browser, "dark", iconDataUri, tempDir);
      await captureHeroFrames(browser, "light", iconDataUri, tempDir);
      console.log("Captured animated hero-dark & hero-light frames");
    }

    if (process.argv.includes("--hero-only")) {
      const python = process.env.PYTHON || "python";
      const heroPy = [
        "import os, sys",
        "from PIL import Image, ImageOps",
        "temp_dir, output_dir = sys.argv[1], sys.argv[2]",
        "for theme in ('dark', 'light'):",
        "    frames = []",
        "    for i in range(120):",
        "        with Image.open(os.path.join(temp_dir, 'hero-{}-{:03d}.png'.format(theme, i))) as img:",
        "            frames.append(ImageOps.fit(img.convert('RGBA'), (1280, 384), method=Image.Resampling.LANCZOS))",
        "    out_path = os.path.join(output_dir, 'hero-{}.webp'.format(theme))",
        "    frames[0].save(out_path, 'WEBP', save_all=True, append_images=frames[1:], duration=42, loop=0, quality=88, method=3, minimize_size=False)",
        "    print('hero-{}.webp  {:,} bytes  (120 frames @ 24fps)'.format(theme, os.path.getsize(out_path)))",
      ].join("\n");
      const enc = spawnSync(python, ["-c", heroPy, tempDir, OUTPUT], { encoding: "utf8", windowsHide: true });
      if (enc.stdout) process.stdout.write(enc.stdout);
      if (enc.stderr) process.stderr.write(enc.stderr);
      if (enc.status !== 0) throw new Error("Hero WebP encoding failed");
      return;
    }

    await recordFirstRunMotion(browser, tempDir);
    await recordDesktopMotion(browser, tempDir);

    const animOnly = process.argv.includes("--animations-only") || toursOnly;
    if (!animOnly) {
      for (const spec of CAPTURE_SPECS) {
        const target = path.join(tempDir, spec.id + ".png");
        await capture(browser, spec, target);
        console.log("Captured " + spec.page + (spec.hash || "") + " -> " + spec.id);
      }
    }
    for (const theme of THEME_NAMES) {
      const spec = {
        id: "theme-" + theme.toLowerCase(),
        page: "theme-preview.html",
        hash: "#" + encodeURIComponent(theme),
        hideThemeNotice: true,
      };
      const target = path.join(tempDir, spec.id + ".png");
      await capture(browser, spec, target);
      console.log("Captured theme " + theme);
    }

    const python = process.env.PYTHON || "python";
    const pyArgs = ["-c", PYTHON_ENCODER, tempDir, OUTPUT];
    if (toursOnly) pyArgs.push("--tours-only");
    else if (animOnly) pyArgs.push("--animations-only");
    const encoded = spawnSync(python, pyArgs, {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
    });
    if (encoded.stdout) process.stdout.write(encoded.stdout);
    if (encoded.stderr) process.stderr.write(encoded.stderr);
    if (encoded.error) throw encoded.error;
    if (encoded.status !== 0) throw new Error("Pillow media encoding failed with exit code " + encoded.status);

    for (const stale of ["hero-dark.svg", "hero-light.svg", "desktop-tour.gif", "first-run-tour.gif"]) {
      await fs.rm(path.join(OUTPUT, stale), { force: true });
    }
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
