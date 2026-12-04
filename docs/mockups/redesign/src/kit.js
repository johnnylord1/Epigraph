// Shared mockup kit: icons, sample works, cover, and the window frame.
const I = {
  home: '<path d="M4.5 10.5L12 4.5l7.5 6V19a1 1 0 0 1-1 1h-4v-5.5h-5V20h-4a1 1 0 0 1-1-1z"/>',
  library: '<path d="M5 4.5h3.5v15H5zM10.5 4.5H14v15h-3.5zM15.6 6l3.3-.9 3.3 13.9-3.3.9z"/>',
  browse: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  downloads: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  back: '<path d="M14.5 6l-6 6 6 6"/>', fwd: '<path d="M9.5 6l6 6-6 6"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6M4.5 17h15M10 20.5h4"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
  play: '<path d="M7.5 5.2v13.6a.6.6 0 0 0 .9.5l10.6-6.8a.6.6 0 0 0 0-1L8.4 4.7a.6.6 0 0 0-.9.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="2.2"/>',
  book: '<path d="M4 5.5c3-1 5.5-.8 8 1 2.5-1.8 5-2 8-1v13c-3-1-5.5-.8-8 1-2.5-1.8-5-2-8-1z M12 6.5v13"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  more: '<path d="M6 12h.5M12 12h.5M18 12h.5" stroke-width="2.6"/>',
  grid: '<path d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z"/>',
  compact: '<path d="M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.5M4 12h.5M4 18h.5"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  caret: '<path d="M7 10l5 5 5-5"/>',
  sort: '<path d="M8 5v14M4.5 15.5L8 19l3.5-3.5M16 19V5M12.5 8.5L16 5l3.5 3.5"/>',
  trash: '<path d="M5 7h14M10 4h4M7 7l1 12.5h8L17 7"/>',
  folder: '<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z"/>',
  external: '<path d="M13.5 4.5h6v6M19.5 4.5l-8 8M17 13.5V19a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 5 19V8a.5.5 0 0 1 .5-.5H11"/>',
  puzzle: '<path d="M5 8h3.5a2 2 0 1 1 4 0H16v3.5a2 2 0 1 1 0 4V19H5z"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.5-1-2.6 0-1 .8-1.7 1.8-1.7h2a3.9 3.9 0 0 0 3.9-3.9C20.5 6.7 16.7 3.5 12 3.5z"/><circle cx="8" cy="11" r=".9"/><circle cx="10.5" cy="7.5" r=".9"/><circle cx="14.8" cy="7.8" r=".9"/>',
  keyboard: '<path d="M3.5 7h17v10h-17zM7 10.5h.5M10.5 10.5h.5M14 10.5h.5M17 10.5h.5M8 14h8"/>',
  image: '<path d="M4.5 5h15v14h-15zM4.5 16l4.5-4.5 4 4 2.5-2.5 4 4"/><circle cx="15.5" cy="9" r="1.3"/>',
  shield: '<path d="M12 3.5l7 2.5v5.5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z M9 12l2.2 2.2L15.5 10"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12h.01"/>',
  drive: '<path d="M4 13.5l2.5-8h11l2.5 8M4 13.5h16V19H4zM16.5 16.3h.5"/>',
  sliders: '<path d="M5 7h9M18 7h1M5 17h3M12 17h7M16 5v4M10 15v4"/>',
  lock: '<path d="M6.5 10.5h11V20h-11zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.4"/>',
  wrench: '<path d="M14.5 4.5a4.5 4.5 0 0 0-4.2 6.1L4.5 16.4 7.6 19.5l5.8-5.8a4.5 4.5 0 0 0 6.1-4.2l-2.7 2.7-2.9-.4-.4-2.9z"/>',
  swap: '<path d="M5 8.5h13M14.5 5l3.5 3.5-3.5 3.5M19 15.5H6M9.5 12L6 15.5 9.5 19"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  pin: '<path d="M9 4.5h6M10 4.5v5l-3 4h10l-3-4v-5M12 13.5v6"/>',
  share: '<path d="M12 15V4.5M8 8l4-3.5L16 8M5.5 12.5V19h13v-6.5"/>',
  import: '<path d="M12 4.5V15M8 11l4 4 4-4M5.5 15.5V19h13v-3.5"/>',
  alert: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4M12 16.8v.3"/>',
  star: '<path d="M12 4.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 10l5.2-.7z"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
  chev: '<path d="M9.5 6l6 6-6 6"/>',
  top: '<path d="M6 5h12M12 19V9M7.5 13.5L12 9l4.5 4.5"/>',
  speaker: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  type: '<path d="M4 18.5l4.5-13 4.5 13M5.6 14h5.8M14.5 18.5l3-8 3 8M15.4 16h4.2"/>',
  prev: '<path d="M17 6v12l-8.5-6zM6.5 6v12"/>', next: '<path d="M7 6v12l8.5-6zM17.5 6v12"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  tag: '<path d="M4 4.5h7.5l8.5 8.5-7 7-8.5-8.5zM8 8.3v.4"/>',
  sparkle: '<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/>',
  cloud: '<path d="M7.5 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.6 3.7 3.7 0 0 1-.8 7.4z"/>',
  drag: '<path d="M9.5 6h.01M14.5 6h.01M9.5 12h.01M14.5 12h.01M9.5 18h.01M14.5 18h.01" stroke-width="2.6"/>',
  sidebar: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M9.5 5v14"/>',
  min: '<path d="M1 5.5h8"/>', max: '<path d="M1.5 1.5h7v7h-7z"/>', close: '<path d="M1.5 1.5l7 7M8.5 1.5l-7 7"/>',
};
const ico = (k, vb = 24) => `<svg viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I[k]}</svg>`;
const img = (seed, w = 400, h = 600) => `https://picsum.photos/seed/${seed}/${w}/${h}`;
const flag = (c) => `<img class="flag" src="https://flagcdn.com/w40/${c}.png" alt="">`;
const esc = (s) => String(s).replace(/&/g, "&amp;");
// title, author, image seed, tint hue
const B = {
  lantern: ["The Lantern Keeper", "Aoi Kurosawa", "lantern7", 40],
  kingdom: ["Kingdom of Small Hours", "Hana Mori", "castle5", 300],
  night: ["Night Market Detective", "Kenji Arai", "neon12", 330],
  sword: ["The Quiet Swordsman", "Haruto Senda", "blade2", 190],
  orchard: ["Hollow Orchard", "Jun Takeda", "orchard4", 140],
  coral: ["Coral Throne", "Yuki Amano", "reef6", 175],
  coyote: ["Glass Coyote", "Dana Whitfield", "desert8", 60],
  ash: ["Ashfall Academy", "Ren Ishida", "ash17", 15],
  salt: ["Salt & Static", "Mirela Duarte", "coast22", 210],
  starling: ["Starling Avenue", "Maya Okafor", "street14", 280],
  tide: ["Ninth Tide", "Seo-yeon Park", "tide91", 230],
  moth: ["Paper Moth", "Lucas Ferreira", "moth3", 20],
  engine: ["Bluebell Engine", "Ines Laurent", "train33", 250],
  map: ["Midnight Cartographer", "Tomas Vidal", "map29", 265],
  heron: ["The Heron Ledger", "Clara Noor", "heron40", 200],
  ember: ["Ember Protocol", "Ji-ho Han", "ember51", 25],
  veil: ["Veil of Lanterns", "Sora Ito", "veil61", 50],
  lamp: ["Lamplight Saints", "Ana Prado", "lamp72", 320],
};
const cover = (b, cls = "") => `<span class="cover ${cls}"><img src="${img(b[2])}" alt=""><span class="tint" style="background:oklch(0.55 0.12 ${b[3]} / 0.3)"></span></span>`;

const NAV = [["home", "Home"], ["library", "Library"], ["browse", "Browse"], ["downloads", "Downloads", "3"]];
// Shelves belong to one content type: the sidebar lists them only on the Library page, for the open tab (Comics or Books).
const SHELVES = {
  Comics: [["Reading", 24, "var(--accent)"], ["Plan to read", 42, "var(--amber)"], ["Completed", 67, "var(--mint)"], ["On hold", 9, "var(--rose)"]],
  Books: [["Reading", 3, "var(--accent)"], ["To read", 28, "var(--amber)"], ["Finished", 22, "var(--mint)"], ["Reference", 6, "var(--rose)"]],
};
const SETTINGS = [
  ["App", [["settings", "General"], ["palette", "Appearance"], ["keyboard", "Keybinds"]]],
  ["Reading", [["book", "Reader"], ["image", "Library"], ["folder", "Categories"]]],
  ["Sources", [["shield", "Content"], ["target", "Tracking"]]],
  ["System", [["cloud", "Sync"], ["drive", "Storage"], ["sliders", "Performance"], ["lock", "Security"]]],
  ["", [["info", "About"], ["wrench", "Developer"]]],
];

// tip: the label of the item hovered in the collapsed rail, shown as a flyout
// kind: the Library tab that is open (Comics or Books); its shelves show only while the Library is open
function sidebar(active, setting, tip, kind = "Comics") {
  const fly = (l, n) => (l === tip ? `<div class="fly">${l}${n ? `<em>${n}</em>` : ""}</div>` : "");
  const hov = (l) => (l === tip ? " hov" : "");
  if (active === "settings") {
    return `<aside class="side">
      <div class="back">${ico("back")}<span>Back</span></div>
      <div class="stitle">Settings</div>
      <div class="search" style="margin-bottom:4px">${ico("search")}<span>Find a setting</span></div>
      ${SETTINGS.map(([g, items]) => `${g ? `<div class="sec tight">${g}</div>` : `<div class="gap"></div>`}<nav class="nav sets">${items.map(([k, l]) => `<a class="${l === setting ? "on" : ""}${hov(l)}">${ico(k)}<span>${l}</span>${fly(l)}</a>`).join("")}</nav>`).join("")}
    </aside>`;
  }
  return `<aside class="side">
    <div class="search">${ico("search")}<span>Search everything</span><kbd>Ctrl K</kbd></div>
    <nav class="nav">${NAV.map(([k, l, n]) => `<a class="${k === active ? "on" : ""}${hov(l)}">${ico(k)}<span>${l}</span>${n ? `<span class="n">${n}</span>` : ""}${fly(l, n ? `${n} active` : "")}</a>`).join("")}</nav>
    ${active === "library" ? `<div class="sec">Shelves</div>
    <nav class="nav shelf">${SHELVES[kind].map(([l, n, c]) => `<a class="${hov(l).trim()}"><b style="background:${c}"></b><span>${l}</span><span class="n">${n}</span>${fly(l, n)}</a>`).join("")}</nav>` : ""}
    <div class="device"><span class="ph">${ico("phone")}<i class="dot" style="background:var(--mint)"></i></span><div><div class="t">Pixel 8</div><div class="m"><span class="dot" style="background:var(--mint)"></span>Synced just now</div></div><span class="ib gear">${ico("settings")}</span></div>
  </aside>`;
}

// frame({ active, setting, glow, ambient, body, over, back, bell, full, crumb, rail, tip, kind })
// full: a focus page (work detail, reader) that takes the whole window, with no sidebar.
// rail: the user collapsed the sidebar (Ctrl B). Windows under 1180px start collapsed too.
// tip: label of the rail item under the pointer, to show its flyout.
// kind: the open Library tab (Comics by default); the sidebar shows only its shelves.
function frame(o) {
  const g = o.glow ? img(o.glow, 200, 300) : null;
  const html = `
  ${g && o.ambient !== false && !o.full ? `<div class="ambient" style="background-image:url(${g})"></div>` : ""}
  <div class="tb">
    <div class="brand"${o.full ? ' style="width:auto"' : ""}>${appIcon(22)}${o.full ? "" : "Epigraph"}</div>
    <div class="navbtns">${o.full ? "" : `<span class="ib tog" title="${o.rail ? "Expand" : "Collapse"} sidebar (Ctrl B)">${ico("sidebar")}</span>`}<span class="ib ${o.back ? "" : "dim"}">${ico("back")}</span>${o.full ? "" : `<span class="ib dim">${ico("fwd")}</span>`}</div>
    ${o.crumb ? `<div class="crumb">${o.crumb}</div>` : ""}
    <div class="tbr">${o.tbr || ""}<span class="ib ${o.bell === "on" ? "on" : ""}">${ico("bell")}<i class="pip"></i></span></div>
    <div class="caption"><span>${ico("min", 10)}</span><span>${ico("max", 10)}</span><span>${ico("close", 10)}</span></div>
  </div>
  ${o.full ? "" : sidebar(o.active, o.setting, o.tip, o.kind)}
  <main class="canvas">
    ${g ? `<div class="glow" style="background-image:url(${g})"></div>` : ""}
    <div class="scroll">${o.body}</div>
  </main>
  ${o.over || ""}`;
  document.getElementById("root").innerHTML = `<div class="stage"><div class="win"><div class="app ${o.full ? "full" : ""}">${html}</div></div></div>`;
  const win = document.querySelector(".win"), app = document.querySelector(".app");
  const fit = () => app.classList.toggle("rail", !o.full && (!!o.rail || win.clientWidth < 1180));
  new ResizeObserver(fit).observe(win); fit();
}

// browseHead(tab, kind, right): Browse's header. The Comics / Books switch is the title; the three tabs follow.
// Search = recommendations and keyword search, Discover = catalogs with filters, Sources = extensions.
function browseHead(tab, kind = "Comics", right = "") {
  const tabs = ["Search", "Discover", "Sources"].map((t) => `<span class="${t === tab ? "on" : ""}">${t}</span>`).join("");
  const kinds = ["Comics", "Books"].map((k) => `<span class="${k === kind ? "on" : ""}">${k}</span>`).join("");
  return `<div class="bhead"><div class="kind" role="tablist" aria-label="Content type">${kinds}</div><div class="tabs">${tabs}</div>${right ? `<div class="r">${right}</div>` : ""}</div>`;
}

// Settings section helpers. srow(label, desc, control, cls) is one setting; sgrp(title, rows, meta, desc) a group;
// spage(name, lede, groupsHtml, opts) the page (opts.top: html above the groups, opts.r: header actions, opts.wide).
const sel = (v) => `<span class="select">${v}${ico("caret")}</span>`;
const sw = (on) => `<span class="sw ${on ? "on" : ""}"></span>`;
const segc = (opts, on) => `<span class="seg">${opts.map((o) => `<span class="${o === on ? "on" : ""}">${o}</span>`).join("")}</span>`;
const srow = (l, d, c, cls = "") => `<div class="set ${cls}"><div style="min-width:0"><div class="l">${l}</div>${d ? `<div class="d">${d}</div>` : ""}</div><div class="c">${c || ""}</div></div>`;
const sgrp = (t, rows, meta = "", desc = "") => `<section class="grp"><h3 class="h3">${t}${meta ? `<span class="meta">${meta}</span>` : ""}</h3>${desc ? `<div class="gd">${desc}</div>` : ""}${rows}</section>`;
function spage(name, lede, groups, o = {}) {
  frame({ active: "settings", setting: name, over: o.over, body: `<div class="sp">
    <div class="shead"><h1 class="h1">${name}</h1><span class="lede">${lede}</span>${o.r ? `<span class="r">${o.r}</span>` : ""}</div>
    ${o.top || ""}
    <div class="groups ${o.wide ? "wide" : ""}">${groups}</div></div>` });
}

// board(html): a sheet of transient layers (dialogs, menus, toasts) shown at their real size
function board(html) {
  document.getElementById("root").innerHTML = `<div class="stage"><div class="win"><div class="board">${html}</div></div></div>`;
}

// ---------- first run ----------
// fx(text, start, cls): a title whose words enter with step-specific choreography.
const fx = (t, start = 0, cls = "") => t.split(" ").map((w, i) => `<span class="fx ${cls}"><span style="--d:${start + i}">${w}</span></span>`).join(" ");
const FR_STEPS = ["Appearance", "Your data", "Set up", "Trackers", "Library"];
// firstRun({step, body, foot, one, cls, skip}): step is 0-4 on the rail, or -1 to hide it.
function firstRun(o) {
  let from = 0;
  const to = o.step < 0 ? 0 : Math.min(100, ((o.step + 0.5) / FR_STEPS.length) * 100);
  let back = false;
  try { from = +(sessionStorage.getItem("frPct") ?? Math.max(0, to - 20)); back = sessionStorage.getItem("frDir") === "back"; sessionStorage.setItem("frPct", to); sessionStorage.removeItem("frDir"); } catch { from = Math.max(0, to - 20); }
  const steps = o.step < 0 ? "" : `<nav class="fr-steps" aria-label="Setup progress">${FR_STEPS.map((s, i) => `<span class="${i < o.step ? "done" : i === o.step ? "on" : ""}">${i < o.step ? ico("check") : `<i>${i + 1}</i>`}${s}</span>`).join("")}<span class="rail"><b style="--from:${from}%;--to:${to}%"></b></span></nav>`;
  document.getElementById("root").innerHTML = `<div class="stage"><div class="win"><div class="fr-z"><div class="fr ${o.cls || ""} ${back ? "from-back" : ""}">
    <div class="fr-sky"><i></i><i></i><i></i></div>${stars(110, 5, "dim")}<div class="fr-vig"></div><div class="fr-grain"></div>
    ${o.pre || ""}
    <header class="fr-top"><span class="mk">${appIcon(26)}</span>${steps}${o.skip === false ? "" : `<span class="link skip">Skip setup</span>`}<div class="caption"><span>${ico("min", 10)}</span><span>${ico("max", 10)}</span><span>${ico("close", 10)}</span></div></header>
    <main class="fr-main ${o.one ? "one" : ""}">${o.body}</main>
    <footer class="fr-foot">${o.foot || ""}</footer>
  </div></div></div></div>`;
  const z = document.querySelector(".fr-z"), win = z.parentElement;
  const fit = () => z.style.setProperty("--z", Math.min(1.6, Math.max(0.85, Math.min(win.offsetWidth / 1360, win.offsetHeight / 850))).toFixed(4));
  fit(); new ResizeObserver(fit).observe(win);
  // [data-go] links play the exit animation, then open the next mockup (keeping the @size suffix of preview copies).
  // Embedded copies (showcase, firstrun-flow) ask the host page to swap in the next screen.
  document.querySelector(".fr").addEventListener("click", (e) => {
    const a = e.target.closest("[data-go]"); if (!a) return;
    const fr = document.querySelector(".fr"), dir = a.dataset.dir || "next";
    fr.classList.add("leave"); if (dir === "back") fr.classList.add("back");
    try { sessionStorage.setItem("frDir", dir); } catch {}
    const m = location.href.match(/^(.*\/)[^/?#]*?(@\d+)?\.html/);
    setTimeout(() => { if (m && location.protocol !== "about:") location.href = `${m[1]}${a.dataset.go}${m[2] || ""}.html`; else if (window.parent !== window) parent.postMessage({ epGo: a.dataset.go }, "*"); else { fr.classList.remove("leave", "back"); fr.querySelectorAll(".in,.fx>span,.fr-vis").forEach((el) => { el.style.animation = "none"; void el.offsetWidth; el.style.animation = ""; }); } }, 520);
  });
}

// ---------- reader inspectors ----------
// Crisp filled miniature page silhouettes (38×28) that read immediately at a glance.
const PIC = {
  single: '<rect x="12" y="2.5" width="14" height="23" rx="2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.35"/><path d="M15.5 8h7M15.5 11.5h7M15.5 15h4.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.55"/>',
  double: '<rect x="4.5" y="3" width="13.5" height="22" rx="1.8" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.35"/><rect x="20" y="3" width="13.5" height="22" rx="1.8" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.35"/>',
  strip: '<rect x="12" y="1" width="14" height="10" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3"/><rect x="12" y="13.5" width="14" height="13.5" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3"/>',
  fade: '<rect x="16.5" y="4.5" width="13.5" height="21" rx="1.8" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.2" opacity="0.45"/><rect x="8" y="2.5" width="14" height="22" rx="1.8" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.35"/>',
  width: '<rect x="4" y="4" width="30" height="20" rx="2" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.35"/><path d="M10.5 14h17M13.5 11l-3 3 3 3M24.5 11l3 3-3 3" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>',
  page: '<rect x="11.5" y="2.5" width="15" height="23" rx="2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.35"/><path d="M6 8v12M32 8v12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity="0.45"/>',
  paged: '<rect x="2.5" y="3" width="12.5" height="20" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3"/><rect x="17" y="3" width="12.5" height="20" rx="1.6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3"/><path d="M6 8.5h5.5M6 12h5.5M6 15.5h4M20.5 8.5H26M20.5 12H26M20.5 15.5h4" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" opacity="0.6"/>',
  scroll: '<rect x="8.5" y="1" width="15" height="24" rx="1.8" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.3"/><path d="M12 6.5h8M12 10h8M12 13.5h8M12 17h6M12 20.5h7" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" opacity="0.65"/>',
};
const rpHd = (title, sub = "", act = "") =>
  `<div class="rp-hd"><span class="rp-title">${title}</span>${sub ? `<span class="rp-sub">${sub}</span>` : ""}${act ? `<span class="rp-act">${act}</span>` : ""}</div>`;
const rpSec = (label, body, right = "") =>
  `<div class="rp-sec">${label ? `<div class="rp-sec-h"><span>${label}</span>${right ? `<b>${right}</b>` : ""}</div>` : ""}${body}</div>`;
const rpTiles = (items, on, cls = "", attr = "data-tile") =>
  `<div class="rp-tiles ${cls}">${items.map(([k, label, sub]) => `<span class="rp-tile ${k === on ? "on" : ""}" ${attr}="${k}"><span class="art"><svg viewBox="0 0 ${cls.includes("cols-2") ? "32 26" : "38 28"}" fill="none">${PIC[k]}</svg></span><span><span class="lbl">${label}</span>${sub ? `<span class="sub">${sub}</span>` : ""}</span></span>`).join("")}</div>`;
const rpSeg = (opts, on) =>
  `<span class="rp-seg">${opts.map((o) => `<span class="${o === on ? "on" : ""}">${o}</span>`).join("")}</span>`;
const rpRow = (k, ctl, hint = "") =>
  `<div class="rp-row ${hint ? "has-hint" : ""}"><div class="k-wrap"><div class="k">${k}</div>${hint ? `<div class="h">${hint}</div>` : ""}</div>${ctl}</div>`;
const rpSw = (k, on, hint = "") => rpRow(k, `<span class="sw ${on ? "on" : ""}"></span>`, hint);
const rpSlider = (k, v, pct, bipolar = false) => {
  const left = bipolar ? Math.min(50, pct) : 0;
  const width = bipolar ? Math.abs(pct - 50) : pct;
  const isZero = v === "0" || v === "0%";
  return `<div class="rp-sl"><div class="hd"><span>${k}</span><b class="${isZero ? "zero" : ""}">${v}</b></div><div class="rp-tr">${bipolar ? '<span class="mid"></span>' : ""}<i style="left:${left}%;width:${width}%"></i><b style="left:${pct}%"></b></div></div>`;
};
const rpFoot = (left = "All reader settings", right = "") =>
  `<div class="rp-foot"><span class="link">${left}${ico("chev")}</span>${right ? `<span class="meta">${right}</span>` : ""}</div>`;
const rpPanel = (hd, body, foot = "", cls = "") =>
  `<div class="layer rp ${cls}">${hd}<div class="rp-body">${body}</div>${foot}</div>`;

// Comics Options inspector: visual page layout hero, then scannable 1-click flow controls, then the mode-specific control.
const comicOptions = (mode = "single") => rpPanel(
  rpHd("Reading", "", `<span class="rp-act on">This title</span>`),
  rpSec("Page layout", rpTiles([["single", "Single"], ["double", "Double"], ["strip", "Strip"], ["fade", "Fade"]], mode, "", "data-mode")) +
  rpSec("Flow", `<div class="rp-rows">` +
    rpRow("Direction", rpSeg(["RTL", "LTR"], "RTL")) +
    (mode === "strip"
      ? rpRow("Page gap", rpSeg(["None", "Small", "Wide"], "Small"))
      : rpRow("Fit", rpSeg(["Screen", "Width", "Original"], "Screen"))) +
    (mode === "double" ? rpSw("Offset cover", true, "Keep two-page spreads paired") : "") +
    (mode === "fade" ? rpRow("Transition", rpSeg(["Soft", "Instant"], "Soft")) : "") +
  `</div>`),
  rpFoot("All reader settings", "Default: Single")
);

const CH = [
  [91, "The Ferry Clock", "Nov 28"],
  [90, "A House on Stilts", "Nov 21"],
  [89, "Lamplighters", "", "dl"],
  [88, "Night Ledger", "12 / 38", "now"],
  [87, "What the River Kept", "", "read"],
  [86, "Paper Boats", "", "read"],
  [85, "Two Keys", "", "read"],
  [84, "Harbour Lights", "", "read"],
  [83, "Salt Roads", "", "read"],
];
// Calm matte tones for reading theme swatches so Paper/Sepia never glare harshly in dark chrome
const THEMES = [
  ["night", "Night", "oklch(0.175 0.015 287)", "oklch(0.93 0.012 300)"],
  ["sepia", "Sepia", "oklch(0.86 0.036 78)", "oklch(0.30 0.035 55)"],
  ["paper", "Paper", "oklch(0.91 0.008 90)", "oklch(0.24 0.01 60)"],
  ["black", "Black", "oklch(0.06 0 0)", "oklch(0.82 0 0)"],
];

const READER_PANELS = {
  options: comicOptions("single"),
  image: rpPanel(
    rpHd("Image", "", `<span class="link" style="font-size:12px">Reset</span>`),
    rpSec("Tone", rpSlider("Brightness", "0%", 50, true) + rpSlider("Contrast", "+10%", 60, true)) +
    rpSec("Filters", `<div class="rp-rows">` +
      rpSw("Grayscale", false, "Remove color tint from scans") +
      rpSw("Sharpen scans", true, "Crisper ink lines on low-res pages") +
    `</div>`),
    rpFoot("All image settings")
  ),
  more: `<div class="layer rmenu">
    ${[["pin", "Bookmark page", "B"], ["downloads", "Download chapter", "D"], ["share", "Save page image"]].map(([i, t, k]) => `<div class="mi">${ico(i)}${t}${k ? `<span class="k">${k}</span>` : ""}</div>`).join("")}
    <div class="sep"></div>
    ${[["external", "Open in browser"], ["info", "Title details", "I"]].map(([i, t, k]) => `<div class="mi">${ico(i)}${t}${k ? `<span class="k">${k}</span>` : ""}</div>`).join("")}
  </div>`,
  chapters: `<div class="layer rp ch">
    ${rpHd("Chapters", "88 / 91", `<span class="ib sm">${ico("sort")}</span>`)}
    <div class="rp-ch-tools"><div class="field">${ico("search")}<span>Filter chapters…</span></div></div>
    <div class="rp-list">${CH.map(([n, t, m, s]) => `<div class="rp-ch ${s || ""}"><span class="n">${n}</span><span class="t">${t}</span><span class="m">${s === "dl" ? ico("downloads") : m}</span></div>`).join("")}</div>
    ${rpFoot("Jump to current", "3 unread")}
  </div>`,
  text: rpPanel(
    rpHd("Appearance", "", `<span class="link" style="font-size:12px">Reset</span>`),
    rpSec("Page theme", `<div class="rp-themes">${THEMES.map(([k, l, bg, fg]) => `<span class="rp-th ${k === "night" ? "on" : ""}" data-rtheme="${k}"><span class="sw-box" style="background:${bg};color:${fg}">Aa</span><span class="lbl">${l}</span></span>`).join("")}</div>`) +
    rpSec("Typography",
      `<div class="rp-rows">` +
        rpRow("Typeface", `<span class="rp-pick-btn serif">Newsreader${ico("caret")}</span>`) +
      `</div>` +
      `<div class="rp-stepper"><span class="rp-step-btn sm">A</span><div class="rp-tr"><i style="width:45%"></i><b style="left:45%"></b></div><span class="rp-step-btn lg">A</span></div>`,
      "18 px"
    ) +
    rpSec("Page layout", `<div class="rp-rows">` +
      rpRow("Spacing", rpSeg(["Tight", "Normal", "Airy"], "Normal")) +
      rpRow("Column", rpSeg(["Narrow", "Medium", "Wide"], "Medium")) +
      rpRow("Align", rpSeg(["Left", "Justified"], "Left")) +
    `</div>`),
    rpFoot("All reader settings")
  ),
  aloud: rpPanel(
    rpHd("Read aloud", "", `<span class="dot" style="background:var(--mint)"></span><span style="color:var(--mint)">Playing</span>`),
    rpSec("Voice",
      `<div class="rp-voice"><span class="v-ico">${ico("speaker")}</span><div><div class="v-name">Ana</div><div class="v-meta">Portuguese · Natural</div></div><span class="v-car">${ico("caret")}</span></div>` +
      rpSlider("Speed", "1.2×", 40)
    ) +
    rpSec("While reading", `<div class="rp-rows">` +
      rpSw("Highlight sentence", true, "Follow the spoken line on the page") +
      rpSw("Continue to next chapter", true, "Keep reading when a chapter ends") +
    `</div>`),
    rpFoot("Voice settings")
  ),
  pdf: rpPanel(
    rpHd("PDF", "248 pages"),
    rpSec("Page view", rpTiles([["width", "Fit width"], ["page", "Fit page"], ["double", "Two pages"]], "width", "cols-3")) +
    rpSec("Rendering", `<div class="rp-rows">` +
      rpSw("Dark pages", true, "Invert light pages for night reading") +
      rpSw("Clean background", false, "Soften paper grain on scans") +
      rpSw("Reflow text", false, "Wrap paragraphs to window width") +
    `</div>`),
    rpFoot("All reader settings")
  ),
  epub: rpPanel(
    rpHd("EPUB", "Reflowable"),
    rpSec("Reading mode", rpTiles([["paged", "Paginated", "Turn pages"], ["scroll", "Scrolled", "Continuous"]], "paged", "cols-2")) +
    rpSec("Page layout", `<div class="rp-rows">` +
      rpRow("Margins", rpSeg(["Compact", "Balanced", "Wide"], "Balanced")) +
      rpSw("Publisher styles", true, "Keep the book's original formatting") +
    `</div>`),
    rpFoot("All reader settings")
  ),
};

// Position a floating reader inspector cleanly on the right edge (out of the page/text column's way).
// Compact context menus (.rmenu) anchor directly under their trigger button.
const anchorPanel = (key) => {
  const rd = document.querySelector(".rd"), btn = document.querySelector(`[data-p="${key}"]`), lay = rd && rd.querySelector(":scope > .layer.open");
  if (!rd || !lay) return;
  rd.querySelectorAll(".top [data-p]").forEach((b) => b.classList.toggle("on", b === btn));
  if (lay.classList.contains("rmenu") && btn) {
    let x = 0, el = btn; while (el && el !== rd) { x += el.offsetLeft; el = el.offsetParent; }
    lay.style.right = Math.max(16, rd.offsetWidth - x - btn.offsetWidth) + "px";
  } else {
    lay.style.right = "16px";
  }
};

// Interactive mockup wiring for reader.html / reader-options.html / reader-text.html:
// clicking top-bar panel buttons switches inspectors; clicking tiles/segments updates selection live.
function wireReaderPanels(initial) {
  const rd = document.querySelector(".rd");
  if (!rd) return;
  let current = initial || "";
  const mount = (key, htmlOverride) => {
    const prev = rd.querySelector(":scope > .layer.open");
    if (prev) prev.remove();
    rd.querySelectorAll(".top [data-p]").forEach((b) => b.classList.remove("on"));
    current = key || "";
    if (!current || !(htmlOverride || READER_PANELS[current])) return;
    const html = (htmlOverride || READER_PANELS[current]).replace('class="layer ', 'class="layer open ');
    rd.insertAdjacentHTML("beforeend", html);
    anchorPanel(current);
  };
  if (initial) anchorPanel(initial);
  rd.addEventListener("click", (e) => {
    const btn = e.target.closest(".top [data-p]");
    if (btn) {
      const k = btn.dataset.p;
      mount(current === k ? "" : k);
      return;
    }
    const modeTile = e.target.closest("[data-mode]");
    if (modeTile && current === "options") {
      mount("options", comicOptions(modeTile.dataset.mode));
      return;
    }
    const th = e.target.closest("[data-rtheme]");
    if (th) {
      th.parentElement.querySelectorAll(".rp-th").forEach((x) => x.classList.toggle("on", x === th));
      return;
    }
    const seg = e.target.closest(".rp-seg > span");
    if (seg) {
      seg.parentElement.querySelectorAll("span").forEach((x) => x.classList.toggle("on", x === seg));
      return;
    }
    const swEl = e.target.closest(".rp .sw");
    if (swEl) { swEl.classList.toggle("on"); return; }
  });
}

// ---------- brand ----------
// The Epigraph mark: the app icon's ink drop, traced from the official splash mark. It is dark violet ink with a
// fine bevel lit from the top left. The light is baked: assets/bake-mark.py renders it once at full size into
// WebP images (an SVG lighting filter in the page pixelates below ~150px, and vector strokes read as an outline),
// and build.mjs embeds them as EM_IMG. The parts can be animated one by one:
//   .em-body   the lit drop (images), with the crescent where the inner loop parts from the outer strand
//   .em-open   a circle that grows from the crescent's top end and opens it; until then the crescent is closed
//   .em-groove the dark channel seen through the open crescent
//   .em-rim / .em-core   edge light on the outer edge and inside the counter (pathLength 1), hidden at rest, for draw-ins
//   .em-line   a hairline outline (--em-line) on every edge, the crescent's once it opens
//   .em-sheen  a light band clipped to the drop, parked off the left edge until a screen sweeps it across
// Below 32px the mark is one pre-shrunk image of the open drop (no crescent animation) plus the sheen.
const EM_IMG = /*MARK_IMG*/ {};
const EM = {
  w: 368, h: 584, sx: 149.8, sy: 135.2, // sx, sy: the crescent's top end, where .em-open grows from
  outer: "M183.6 2.6C183.6 2.6 177.9 25.5 175.8 33.7C173.7 41.9 172.7 46 171 51.7C169.3 57.4 168.5 60.4 165.7 67.7C163 75 157.8 88.2 154.6 95.7C151.3 103.2 150.1 105.4 146.1 112.7C142.2 120 136 131.4 131 139.7C126 148 129.9 142.7 116.4 162.7C102.8 182.7 64.1 238 49.8 259.7C35.5 281.4 35.7 283.4 30.7 292.7C25.6 302 23 307.7 19.7 315.7C16.3 323.7 13.1 332.7 10.5 340.7C8 348.7 6 357.2 4.6 363.7C3.3 370.2 2.8 371.4 2.4 379.7C2.1 388 2 405.2 2.4 413.7C2.8 422.2 3.6 425 4.6 430.7C5.6 436.4 7 442 8.5 447.7C10.1 453.4 12.4 460 14.1 464.7C15.8 469.4 15.9 470.2 18.7 475.7C21.4 481.2 27.4 492 30.8 497.7C34.2 503.4 36.7 506.5 39.1 509.7C41.4 512.9 41.4 513.2 44.9 517.1C48.4 521 55.2 528.7 59.9 533.1C64.6 537.6 68.1 540.2 72.9 543.8C77.7 547.4 83.4 551.5 88.9 554.8C94.4 558.2 100.7 561.5 105.9 564C111.1 566.5 115.4 568.1 119.9 569.8C124.4 571.5 127.1 572.5 132.9 574.1C138.7 575.6 147.9 577.8 154.9 579C161.9 580.2 169.9 580.7 174.9 581.1C179.9 581.5 179.6 581.4 184.9 581.2C190.2 581 201.1 580.7 206.9 580.1C212.7 579.5 214.7 578.9 219.9 577.8C225.1 576.6 231.4 575.3 237.9 573.2C244.4 571.1 252.4 568.3 258.9 565.4C265.4 562.5 271.9 558.7 276.9 555.8C281.9 552.9 284.5 551.3 288.9 548.1C293.3 544.9 298.4 541.1 303.3 536.7C308.2 532.3 314.2 526.2 318.3 521.7C322.5 517.2 324.8 514 328 509.7C331.2 505.4 334.1 501.7 337.6 495.7C341.1 489.7 346.1 480.2 349.1 473.7C352.2 467.2 353.8 462.7 355.7 456.7C357.7 450.7 359.6 443.9 361 437.7C362.4 431.5 363.5 424.7 364.2 419.7C364.9 414.7 365.2 413 365.4 407.7C365.6 402.4 365.6 393.2 365.4 387.7C365.2 382.2 364.9 380.2 364.2 374.7C363.4 369.2 362.5 361.7 361 354.7C359.4 347.7 357 339.5 354.7 332.7C352.4 325.9 350.7 321.5 347.1 313.7C343.5 305.9 337.8 294.4 333.1 285.7C328.5 277 325.2 271.5 319 261.7C312.8 251.9 302.3 236.2 295.9 227C289.5 217.8 288.1 216.8 280.9 206.4C273.7 196.1 261.4 178.7 252.4 164.7C243.4 150.7 232.3 132 226.8 122.7C221.3 113.4 222 114.2 219.2 108.7C216.5 103.2 213.2 96.5 210.2 89.7C207.3 82.9 204.4 76.2 201.4 67.7C198.5 59.2 195.5 49.6 192.5 38.7C189.6 27.8 183.6 2.6 183.6 2.6Z",
  counter: "M175.3 155.7C172.7 164.3 171.5 170.4 167.7 180.7C163.9 191 157.9 206.2 152.6 217.7C147.2 229.2 142.2 237.9 135.6 249.7C128.9 261.5 118.1 279 112.7 288.7C107.2 298.4 105.8 301.2 102.7 307.7C99.5 314.2 95.9 322.4 93.8 327.7C91.7 333 91.2 334.9 89.8 339.7C88.4 344.5 86.5 352.2 85.6 356.7C84.7 361.2 84.6 362.7 84.4 366.7C84.2 370.7 84.2 376.4 84.4 380.7C84.6 385 85.1 389 85.6 392.7C86.2 396.4 86.6 399 87.6 402.7C88.6 406.4 90.1 410.9 91.7 414.7C93.3 418.5 95.3 422.4 97.2 425.7C99.1 429 99.9 430.6 102.9 434.4C105.9 438.3 111.8 445.3 115 448.7C118.1 452.1 118.7 452.4 121.9 454.8C125.1 457.2 129.6 460.7 133.9 463.2C138.2 465.7 143.9 468.2 147.9 469.8C151.9 471.4 154.7 472.2 157.9 473.1C161.1 473.9 163.9 474.5 166.9 475C169.9 475.5 172.9 476 175.9 476.2C178.9 476.4 182.2 476.2 184.9 476.2C187.6 476.2 188.6 476.4 191.9 476C195.2 475.6 199.9 475.1 204.9 473.8C209.9 472.5 217.2 470.2 221.9 468.4C226.6 466.6 229.9 464.6 232.9 462.9C235.9 461.3 236.5 461 239.6 458.7C242.8 456.4 248.9 451.5 251.9 449C254.9 446.5 255.4 445.9 257.3 443.7C259.3 441.5 261.7 438.7 263.7 435.7C265.8 432.7 268 428.5 269.6 425.7C271.2 422.9 272.1 421.4 273.3 418.7C274.5 416 275.4 414.2 276.7 409.7C278 405.2 280.2 396.2 281.2 391.7C282.1 387.2 282.2 386.2 282.4 382.7C282.6 379.2 282.6 374.9 282.4 370.7C282.2 366.5 281.8 362.2 281.2 357.7C280.5 353.2 279.6 348.2 278.5 343.7C277.5 339.2 276.2 334.9 274.7 330.7C273.3 326.5 272.8 324.8 270 318.7C267.2 312.6 265.3 307.6 257.9 294.3C250.5 280.9 233.9 253.6 225.7 238.7C217.5 223.8 212.5 212.7 208.7 204.7C204.9 196.7 205 196.5 202.8 190.7C200.6 184.9 197.5 176 195.4 169.7C193.4 163.4 192.6 159.5 190.5 152.7C188.5 145.9 183 128.8 183 128.8C183 128.8 177.8 147.1 175.3 155.7Z",
  split: "M149.8 135.2C149.3 134.9 143.8 145.8 140.7 151C137.5 156.1 139.7 153.2 131 166.1C122.3 178.9 101.3 209 88.3 228C75.4 247 60.7 268.6 53.4 280C46 291.5 47.1 291.5 44.3 296.9C41.4 302.3 38.7 307.4 36.4 312.4C34.1 317.4 32.2 321.8 30.2 326.9C28.2 332 26.2 337.8 24.5 343C22.9 348.2 21.4 353.5 20.3 358.1C19.1 362.7 18.1 367.1 17.5 370.5C16.9 373.9 16.7 373.6 16.5 378.5C16.3 383.4 16.1 393.2 16.1 399.8C16.2 406.3 16.4 413.4 16.7 417.9C17 422.4 17.5 423.5 18.1 426.7C18.7 430 19.5 433.8 20.3 437.4C21.2 440.9 22.1 444.4 23.2 448C24.3 451.6 25.8 456 26.8 458.8C27.8 461.7 28 462.6 29.1 465.2C30.3 467.7 31.5 470.1 33.6 474.1C35.7 478.1 39.7 485.2 42 489.1C44.2 493 45.7 494.9 47.3 497.3C49 499.7 50.6 501.9 51.8 503.5C53.1 505.1 52.7 504.7 54.6 507C56.6 509.2 60.6 513.7 63.6 516.8C66.5 519.9 69.7 523.2 72.5 525.7C75.2 528.1 77.2 529.5 80.1 531.7C83 533.9 86.6 536.5 89.9 538.8C93.2 541 96.6 543.1 100.1 545.1C103.5 547.1 107.5 549.2 110.7 550.7C114 552.3 116.7 553.5 119.5 554.7C122.4 555.8 125.2 556.9 127.8 557.8C130.4 558.7 131.8 559.3 135.2 560.2C138.6 561.1 144 562.5 148.4 563.4C152.9 564.4 157.7 565.3 162 565.9C166.4 566.5 171.6 566.8 174.6 567C177.7 567.3 177.8 567.3 180.2 567.3C182.7 567.3 185.2 567.2 189.2 567C193.2 566.9 200.5 566.6 204.2 566.3C208 566 209 565.8 211.8 565.3C214.6 564.7 217.4 564.1 220.8 563.2C224.2 562.4 228.2 561.5 232.2 560.3C236.3 559.1 241 557.5 245.2 555.8C249.5 554.2 253.6 552.5 257.5 550.5C261.4 548.6 265.5 546.2 268.6 544.4C271.8 542.6 273.8 541.5 276.3 539.8C278.9 538.1 281.2 536.5 283.9 534.4C286.7 532.3 289.7 530 292.8 527.2C295.9 524.5 299.5 521.1 302.5 518.1C305.4 515.1 309.3 510.7 310.6 509.3C312 507.8 310.6 509.3 310.6 509.3C310.6 509.3 312.1 507.9 310.6 509.3C309.2 510.7 305.2 514.9 302.2 517.8C299.1 520.6 295.3 523.9 292.1 526.4C288.9 528.9 285.7 531 282.8 532.9C280 534.8 277.6 536.3 275 537.7C272.4 539.2 270.3 540.2 267.1 541.7C263.9 543.3 259.6 545.4 255.7 547C251.7 548.5 247.7 549.8 243.4 551.1C239.2 552.3 234.5 553.5 230.4 554.4C226.4 555.2 222.6 555.7 219.2 556.2C215.9 556.7 212.9 557.2 210.2 557.5C207.6 557.7 207.1 557.7 203.5 557.6C200 557.5 192.8 557.2 188.9 557.1C185 556.9 182.3 556.8 180.1 556.6C177.9 556.4 178.2 556.3 175.5 555.8C172.7 555.2 167.6 554.5 163.6 553.5C159.6 552.6 155.4 551.4 151.4 550.1C147.3 548.8 142.2 547 139.1 545.9C136.1 544.7 135.4 544.3 133.2 543.2C130.9 542.2 128.1 540.8 125.6 539.5C123.1 538.2 121 537.1 118.3 535.4C115.5 533.7 111.9 531.4 109 529.4C106.1 527.3 103.4 525.3 100.6 523C97.8 520.7 94.5 517.9 92.1 515.7C89.7 513.6 88.3 512.4 86.2 510.1C84 507.8 81.8 505 79.4 502C76.9 499 73.1 494.1 71.6 492.1C70.1 490.1 71.2 491.5 70.4 490.1C69.5 488.6 67.5 485.9 66.2 483.7C64.9 481.5 64.3 480.5 62.5 477C60.7 473.4 57.1 466 55.4 462.4C53.7 458.8 53.1 457.3 52.4 455.3C51.6 453.3 51.6 452.8 50.9 450.3C50.2 447.8 48.8 443.5 48 440.4C47.2 437.2 46.5 434.4 45.9 431.3C45.3 428.2 44.7 424.5 44.2 421.8C43.8 419.2 43.5 419.2 43.3 415.5C43.2 411.8 43.1 405.6 43.1 399.7C43.1 393.7 43.3 383.9 43.4 379.9C43.6 375.9 43.4 378.3 43.8 375.8C44.3 373.2 45.2 368.6 46.1 364.5C47.1 360.3 48.2 355.7 49.5 351C50.8 346.3 52.5 340.9 54.1 336.2C55.7 331.6 57 327.6 58.9 322.8C60.8 318.1 63.2 313 65.4 307.9C67.7 302.7 66.4 303.6 72.5 291.8C78.5 280 91.2 257.7 101.8 237.3C112.3 216.9 129 183.5 135.9 169.4C142.8 155.2 141.1 158.3 143.4 152.6C145.7 146.9 150.2 135.4 149.8 135.2Z",
};
let emN = 0;
function appIcon(size = 20, cls = "") {
  const id = "em" + ++emN, full = size >= 32 && !!EM_IMG.cut, body = EM.outer + EM.counter, k = EM.h / size; // k: viewBox units per px
  const img = (href, extra = "") => `<image href="${href}" width="${EM.w}" height="${EM.h}" preserveAspectRatio="none"${extra}/>`;
  return `<svg class="mark ${cls}" viewBox="0 0 ${EM.w} ${EM.h}" width="${(size * EM.w / EM.h).toFixed(1)}" height="${size}" aria-hidden="true">
  <defs>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2=".35"><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".4"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="${id}h" gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="330" y2="584"><stop offset="0" stop-color="#f3eeff" stop-opacity=".95"/><stop offset=".45" stop-color="#f3eeff" stop-opacity=".35"/><stop offset="1" stop-color="#f3eeff" stop-opacity=".6"/></linearGradient>
    <clipPath id="${id}c"><path clip-rule="evenodd" d="${body}"/></clipPath>
    ${full ? `<clipPath id="${id}o"><circle class="em-open" cx="${EM.sx}" cy="${EM.sy}" r="560"/></clipPath>
    <clipPath id="${id}x"><path d="${EM.outer}"/></clipPath>
    <mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="${EM.w}" height="${EM.h}"><path d="${EM.split}" fill="#fff" stroke="#fff" stroke-width="24" stroke-linejoin="round"/><circle class="em-open" cx="${EM.sx}" cy="${EM.sy}" r="560"/></mask>` : ""}
  </defs>
  ${full ? `<g clip-path="url(#${id}x)"><path class="em-groove" clip-path="url(#${id}o)" d="${EM.split}" stroke-width="${(1.5 * k).toFixed(1)}" stroke-linejoin="round"/></g>
  <g class="em-body">${img(EM_IMG.cut)}${img(EM_IMG.whole, ` mask="url(#${id}m)"`)}</g>` : `<g class="em-body">${img(EM_IMG.small)}</g>`}
  <g class="em-line" fill="none" stroke-width="${((full ? 0.8 : 0.6) * k).toFixed(1)}" stroke-linejoin="round"><path d="${body}"/>${full ? `<path clip-path="url(#${id}o)" d="${EM.split}"/>` : ""}</g>
  <g clip-path="url(#${id}c)" fill="none">
    <rect class="em-sheen" width="${EM.w}" height="${EM.h}" fill="url(#${id}s)"/>
    ${full ? `<path class="em-rim" d="${EM.outer}" pathLength="1" stroke="url(#${id}h)" stroke-width="${(2 * k).toFixed(1)}"/>
    <path class="em-core" d="${EM.counter}" pathLength="1" stroke="url(#${id}h)" stroke-width="${(2 * k).toFixed(1)}"/>` : ""}
  </g>
</svg>`;
}

// ---------- night sky ----------
// stars(n, seed, cls): a seeded field of stars in three depths. Each twinkles on its own clock, a few are
// four-point sparkles, and a shooting star crosses now and then. cls "warp" makes them burst out from the
// centre on load; "dim" keeps them faint behind content.
function stars(n = 140, seed = 3, cls = "") {
  let s = seed * 9301 + 49297; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const one = (i) => {
    const x = (r() * 100).toFixed(2), y = (r() * 100).toFixed(2), d = i % 3, z = [0.9, 1.3, 2][d] * (0.8 + r() * 0.5);
    return `<i class="d${d}" style="left:${x}%;top:${y}%;--x:${x};--y:${y};--s:${z.toFixed(2)}px;--o:${(0.45 + r() * 0.55).toFixed(2)};--t:${(2.4 + r() * 5).toFixed(1)}s;--w:${(r() * 6).toFixed(1)}s"></i>`;
  };
  const sparkle = (k) => { const x = (8 + r() * 84).toFixed(1), y = (6 + r() * 80).toFixed(1);
    return `<b style="left:${x}%;top:${y}%;--x:${x};--y:${y};--t:${(4 + r() * 4).toFixed(1)}s;--w:${(r() * 5).toFixed(1)}s;--k:${(0.6 + r() * 0.7).toFixed(2)}"><svg viewBox="0 0 20 20"><path d="M10 0L11.3 8.7L20 10L11.3 11.3L10 20L8.7 11.3L0 10L8.7 8.7Z"/></svg></b>`; };
  return `<div class="stars ${cls}" aria-hidden="true"><div class="st-l">${Array.from({ length: n }, (_, i) => one(i)).join("")}${Array.from({ length: Math.max(2, Math.round(n / 45)) }, sparkle).join("")}</div><span class="shoot"></span><span class="shoot s2"></span></div>`;
}
// sky motion: the stars lean away from the pointer, deepest layer least
function skyParallax(root) {
  root.addEventListener("pointermove", (e) => { const b = root.getBoundingClientRect();
    root.style.setProperty("--mx", ((e.clientX - b.left) / b.width - 0.5).toFixed(3)); root.style.setProperty("--my", ((e.clientY - b.top) / b.height - 0.5).toFixed(3)); });
}

// ---------- boot ----------
// boot({cls, body, foot}): the window before the app is there: launch, PIN lock, profile errors. Night sky, the mark, and
// one line of state. No title bar beyond the caption buttons.
function boot(o) {
  document.getElementById("root").innerHTML = `<div class="stage"><div class="win"><div class="bt ${o.cls || ""}">
    <div class="bt-neb"><i></i><i></i></div>${stars(o.stars ?? 230, o.seed ?? 11, o.warp ? "warp" : "")}<div class="fr-grain"></div>
    <div class="bt-cap caption"><span>${ico("min", 10)}</span><span>${ico("max", 10)}</span><span>${ico("close", 10)}</span></div>
    <main class="bt-c">${o.body}</main>
    ${o.foot ? `<footer class="bt-foot">${o.foot}</footer>` : ""}
  </div></div></div>`;
  const bt = document.querySelector(".bt"); skyParallax(bt); return bt;
}
// say(el, text): swap a line letter by letter, old letters fall away and new ones rise in
function say(el, text) {
  const old = [...el.children]; old.forEach((c, i) => { c.style.animationDelay = i * 12 + "ms"; c.classList.add("go"); });
  setTimeout(() => { el.innerHTML = [...text].map((c, i) => `<span style="animation-delay:${i * 18}ms">${c === " " ? "&nbsp;" : c}</span>`).join(""); }, old.length ? 260 + old.length * 6 : 0);
}
// goTo(id): open another mockup, keeping the @size suffix of preview copies. Embedded copies ask the host page.
function goTo(id) {
  const m = location.href.match(/^(.*\/)[^/?#]*?(@\d+)?\.html/);
  if (m && location.protocol !== "about:") { location.href = `${m[1]}${id}${m[2] || ""}.html`; return true; }
  if (window.parent !== window) { parent.postMessage({ epGo: id }, "*"); return true; }
  return false;
}

// ---------- library view ----------
// viewBtn(): the one View button in the library toolbar. It shows the current layout and opens the View popover:
// layout, density, and two overlays. Changes apply to the wall behind it as you make them.
const VIEW = { grid: "Grid", compact: "Compact", list: "List" };
const viewBtn = () => `<span class="vw"><span class="ib" data-view title="View">${ico("grid")}</span></span>`;
function viewPop(st) {
  const list = st.mode === "list", opts = list ? ["Auto", "8", "12", "16", "24"] : ["Auto", "4", "5", "6", "7", "8"];
  return `<div class="layer vpop" role="dialog" aria-label="View">
    <div class="vl">Layout</div>
    <div class="vmodes">${Object.entries(VIEW).map(([k, l]) => `<span data-m="${k}" class="${k === st.mode ? "on" : ""}">${ico(k)}${l}</span>`).join("")}</div>
    <div class="vl">${list ? "Items per screen" : "Items per row"}</div>
    <span class="seg">${opts.map((o) => `<span data-n="${o}" class="${o === st.n ? "on" : ""}">${o}</span>`).join("")}</span>
    <div class="vrow" data-t="prog">Show progress${sw(st.prog)}</div>
    <div class="vrow" data-t="outl">Show outlines${sw(st.outl)}</div>
  </div>`;
}
// Library filters live behind the filter button, so the header keeps only the tabs, sort and view.
// A non-default filter marks the button with an accent dot; Reset appears only then.
const FILTERS = {
  Comics: { list: ["Source", [["All sources", 142], ["Local", 18], ["MangaDex", 64], ["Asura", 33], ["Comick", 27]]],
    flags: [["dl", "Downloaded only"], ["fresh", "Has new chapters"]] },
  Books: { list: ["Format", [["All formats", 59], ["EPUB", 31], ["PDF", 12], ["From sources", 16]]],
    flags: [["dl", "Downloaded only"]] },
};
const STATUS = ["All", "Unread", "Reading", "Read"];
const filterBtn = () => `<span class="fw"><span class="ib" data-filter title="Filter">${ico("filter")}</span></span>`;
function filterPop(kind, st) {
  const f = FILTERS[kind], [title, items] = f.list;
  const dirty = st.pick !== 0 || st.status !== "All" || f.flags.some(([k]) => st[k]);
  return `<div class="layer vpop fpop" role="dialog" aria-label="Filter">
    <div class="vl">${title}</div>
    <div class="fl">${items.map(([l, n], i) => `<span data-p="${i}" class="${i === st.pick ? "on" : ""}">${i === st.pick ? ico("check") : "<i></i>"}${l}<b>${n}</b></span>`).join("")}</div>
    <div class="vl">Status</div>
    <span class="seg">${STATUS.map((o) => `<span data-s="${o}" class="${o === st.status ? "on" : ""}">${o}</span>`).join("")}</span>
    ${f.flags.map(([k, l]) => `<div class="vrow" data-t="${k}">${l}${sw(st[k])}</div>`).join("")}
    ${dirty ? `<div class="ffoot"><span class="link" data-reset>Reset filters</span></div>` : ""}
  </div>`;
}
// open: show the popover; pick: preselect a list item (index) so the active state shows
function wireFilter(kind, open, pick = 0) {
  const fw = document.querySelector(".fw"), btn = fw.querySelector("[data-filter]"), f = FILTERS[kind];
  const blank = () => ({ pick: 0, status: "All", ...Object.fromEntries(f.flags.map(([k]) => [k, false])) });
  const st = { ...blank(), pick, open: !!open };
  const apply = () => {
    const dirty = st.pick !== 0 || st.status !== "All" || f.flags.some(([k]) => st[k]);
    btn.classList.toggle("on", st.open); btn.classList.toggle("act", dirty);
    fw.querySelector(".fpop")?.remove(); if (st.open) fw.insertAdjacentHTML("beforeend", filterPop(kind, st));
  };
  fw.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-filter]")) st.open = !st.open;
    else if (t.closest("[data-p]")) st.pick = +t.closest("[data-p]").dataset.p;
    else if (t.closest("[data-s]")) st.status = t.closest("[data-s]").dataset.s;
    else if (t.closest("[data-t]")) { const k = t.closest("[data-t]").dataset.t; st[k] = !st[k]; }
    else if (t.closest("[data-reset]")) Object.assign(st, blank());
    else return;
    apply();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && st.open) { st.open = false; apply(); } });
  document.addEventListener("pointerdown", (e) => { if (st.open && !fw.contains(e.target)) { st.open = false; apply(); } });
  apply();
}
function wireView(open) {
  const vw = document.querySelector(".vw"), btn = vw.querySelector("[data-view]"), grid = document.querySelector(".grid");
  const st = { mode: "grid", n: "Auto", prog: true, outl: false, open: !!open };
  const apply = () => {
    grid.classList.remove("v-grid", "v-compact", "v-list"); grid.classList.add("v-" + st.mode);
    grid.classList.toggle("no-prog", !st.prog); grid.classList.toggle("outl", st.outl);
    const n = +st.n; grid.style.gridTemplateColumns = st.mode !== "list" && n ? `repeat(${n}, minmax(0, 1fr))` : "";
    grid.style.setProperty("--rowh", st.mode === "list" && n ? `${Math.round(5600 / n) / 10}px` : "");
    btn.innerHTML = ico(st.mode); btn.classList.toggle("on", st.open);
    vw.querySelector(".vpop")?.remove(); if (st.open) vw.insertAdjacentHTML("beforeend", viewPop(st));
  };
  vw.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-view]")) st.open = !st.open;
    else if (t.closest("[data-m]")) { const m = t.closest("[data-m]").dataset.m; if (m !== st.mode) { st.mode = m; st.n = "Auto"; } }
    else if (t.closest("[data-n]")) st.n = t.closest("[data-n]").dataset.n;
    else if (t.closest("[data-t]")) { const k = t.closest("[data-t]").dataset.t; st[k] = !st[k]; }
    else return;
    apply();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && st.open) { st.open = false; apply(); } });
  document.addEventListener("pointerdown", (e) => { if (st.open && !vw.contains(e.target)) { st.open = false; apply(); } });
  apply();
}
