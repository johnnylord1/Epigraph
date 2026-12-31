// Shared mockup kit: icons, sample works, cover, and the window frame.
const I = {
  home: '<path d="M4.5 10.5L12 4.5l7.5 6V19a1 1 0 0 1-1 1h-4v-5.5h-5V20h-4a1 1 0 0 1-1-1z"/>',
  library: '<path d="M3.4 4.5h3.5v15H3.4zM8.9 4.5h3.5v15H8.9zM14 6l3.3-.9 3.3 13.9-3.3.9z"/>',
  browse: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  downloads: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  back: '<path d="M14.5 6l-6 6 6 6"/>', fwd: '<path d="M9.5 6l6 6-6 6"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6M4.5 17h15M10 20.5h4"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
  // the refresh action (two arrows chasing round), apart from the Updates recent's single arrow
  recheck: '<path d="M4.5 11a7.5 7.5 0 0 1 13-4.2L19.5 9M19.5 4.5V9H15M19.5 13a7.5 7.5 0 0 1-13 4.2L4.5 15M4.5 19.5V15H9"/>',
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
  unlock: '<path d="M6.5 10.5h11V20h-11zM8.5 10.5V6.5a3.5 3.5 0 0 1 6.6-1.6"/>',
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
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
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
  // chapter comments: a speech bubble, and the three places its sheet can dock (the docked side lightly filled)
  chat: '<path d="M12 4a8 8 0 0 0-6.9 12L4 20l4-1.1A8 8 0 1 0 12 4z"/>',
  dockR: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M14 5v14"/><path d="M14 5h3.5A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5H14z" fill="currentColor" stroke="none" opacity=".3"/>',
  dockL: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M10 5v14"/><path d="M10 5H6.5A2.5 2.5 0 0 0 4 7.5v9A2.5 2.5 0 0 0 6.5 19H10z" fill="currentColor" stroke="none" opacity=".3"/>',
  dockB: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 13.5h16"/><path d="M4 13.5h16v3A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" fill="currentColor" stroke="none" opacity=".3"/>',
  min: '<path d="M1 5.5h8"/>', max: '<path d="M1.5 1.5h7v7h-7z"/>', close: '<path d="M1.5 1.5l7 7M8.5 1.5l-7 7"/>',
};
I.sources = I.puzzle;
const ico = (k, vb = 24) => `<svg viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I[k]}</svg>`;
const img = (seed, w = 400, h = 600) => `https://picsum.photos/seed/${seed}/${w}/${h}`;
const flag = (c) => `<img class="flag" src="https://flagcdn.com/w40/${c}.png" alt="">`;
// An extension's tile: its initial on its hue (the same hues as the Sources list)
const XH = { Harbor Comics: 290, Panelry: 150, "Paperlane": 80, "Ember Scans": 200, Stripline: 40, "Moonpanel": 330, Webtoons: 120, Comikey: 250, "Lantern Comics": 20, Kite Comics: 170, "Inkwell Novels": 20, "Draft House": 300, Storyshelf: 190, Serial Press: 110, "Light Novel Pub": 230 };
const xt = (n) => `<span class="xt" style="--h:${XH[n] ?? 260}">${n[0]}</span>`;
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
const cover = (b, cls = "", over = "") => `<span class="cover ${cls}"><img src="${img(b[2])}" alt=""><span class="tint" style="background:oklch(0.55 0.12 ${b[3]} / 0.3)"></span>${over}</span>`;
// Trackers that rated a title: their marks (brand tile) and the score, on the cover's foot. Shown only when a tracker matched.
const TRK = {
  al: ["AniList", "#0b1622", '<svg viewBox="0 0 24 24"><path d="M24 17.53v2.421c0 .71-.391 1.101-1.1 1.101h-5l-.057-.165L11.84 3.736c.106-.502.46-.788 1.053-.788h2.422c.71 0 1.1.391 1.1 1.1v12.38H22.9c.71 0 1.1.392 1.1 1.101z" fill="#02a9ff"/><path d="M11.034 2.947l6.337 18.104h-4.918l-1.052-3.131H6.019l-1.077 3.131H0L6.361 2.948h4.673zm-.66 10.96-1.69-5.014-1.541 5.015h3.23z" fill="#fff"/></svg>'],
  mal: ["MyAnimeList", "#2e51a2", '<svg viewBox="0 0 24 24" style="width:13px;height:13px"><path d="M14.921 6.479c-.82 0-3.683 0-4.947 3.156-.662 1.652-.986 4.812.876 7.886l1.934-1.41s-.767-1.095-1.083-3.191h2.897l.022 3.19h2.604V8.835h-2.581v2.043l-2.46-.023s.413-2.408 2.877-2.336h2.454l-.572-2.04ZM0 6.528v9.624h2.348v-5.84l2.031 2.664 2.047-2.652v5.828h2.336V6.528H6.437L4.368 9.474 2.31 6.528Zm18.447.022v9.583h5.022L24 14.09h-3.232V6.55Z" fill="#fff"/></svg>'],
  mu: ["MangaUpdates", "#f69331", "MU"],
  ki: ["Kitsu", "#f75239", "K"],
  hc: ["Hardcover", "#6366f1", "H"],
};
const TSTAR = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>';
// Each tracker rates on its own scale, so the score comes from ONE tracker: the first matched one in the
// tracker order (Settings > Trackers), shown in that tracker's format beside its mark. The other matches (up to two)
// sit behind that mark as small dimmed tiles peeking from its top-right and bottom-right corners: "also on", no score.
const ORDER = ["al", "mal", "mu", "ki", "hc"];
const fmt = (k, v) => (k === "al" || k === "ki" ? Math.round(v * 10) + "%" : k === "hc" ? (v / 2).toFixed(1) : v.toFixed(2));
// tband(i): a stable sample for card i; some titles have no tracker match and show no band
const TB = [[["al", "mal"], 8.61], [["al"], 8.2], [["mal", "mu"], 7.93], null, [["al"], 8.4], [["al", "mal", "mu"], 8.82], [["mu"], 7.64], [["al", "mal"], 8.13], null];
const tband = (i, books) => { const r = TB[i % TB.length]; return r ? band(books ? ["hc"] : r[0], r[1]) : ""; };
// band(["mal", "al"], 8.61): v is the title's score on a 0-10 base, formatted for the scoring tracker
const tmark = (k, n = 0) => `<i class="${n ? "b" + n : ""}" style="background:${TRK[k][1]}">${n ? "" : TRK[k][2]}</i>`;
const band = (trk, v) => {
  if (!trk || !trk.length) return "";
  const [k, ...rest] = [...trk].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return `<span class="band" title="${TRK[k][0]} ${fmt(k, v)}${rest.length ? " · also on " + rest.map((r) => TRK[r][0]).join(", ") : ""}"><span class="stk" style="--n:${Math.min(rest.length, 2)}">${rest.slice(0, 2).map((r, j) => tmark(r, j + 1)).reverse().join("")}${tmark(k)}</span><span class="sc">${TSTAR}${fmt(k, v)}</span></span>`;
};
const NAV = [["home", "Home"], ["library", "Library"], ["browse", "Browse"], ["sources", "Sources"], ["downloads", "Downloads", "3"]];
// Shelves belong to one content type: the sidebar lists them only on the Library page, for the open tab (Comics or Books).
const SHELVES = {
  Comics: [["Reading", 24, "var(--accent)"], ["Plan to read", 42, "var(--amber)"], ["Completed", 67, "var(--mint)"], ["On hold", 9, "var(--rose)"], ["Favorites", 12, "oklch(0.74 0.11 230)"], ["Dropped", 5, "oklch(0.62 0.02 287)"]],
  Books: [["Reading", 3, "var(--accent)"], ["To read", 28, "var(--amber)"], ["Finished", 22, "var(--mint)"], ["Reference", 6, "var(--rose)"]],
};
// Recents, above the shelves (the Updates and History tabs of Mihon and the Android app): automatic views the app keeps,
// never filled by hand. A click lays the wall out in time order with day dividers. The user may add their own (a rule
// from the Filter menu, latest activity first). Shelves are the opposite: the works the user put there, in the wall's order.
// [icon, label, count]
const RECENTS = {
  Comics: [["refresh", "Updates", 6], ["clock", "History"]],
  Books: [["refresh", "Updates", 4], ["clock", "History"]],
};
// a sidebar group head: its name, + to add one, and the lock that stops drag-to-reorder
const secHead = (t, k, add) => `<div class="sec sh" data-sec="${k}"><span>${t}</span><i data-add title="${add}">${ico("plus")}</i><i data-lock title="Lock the order">${ico("unlock")}</i></div>`;
const SETTINGS = [
  ["App", [["settings", "General"], ["palette", "Appearance"], ["keyboard", "Keybinds"]]],
  ["Reading", [["book", "Reader"], ["image", "Library"], ["folder", "Categories"]]],
  ["Sources", [["shield", "Content"], ["target", "Tracking"]]],
  ["System", [["cloud", "Sync"], ["drive", "Storage"], ["sliders", "Performance"], ["lock", "Security"]]],
  ["", [["info", "About"], ["wrench", "Developer"]]],
];

// recently read, in the sidebar's lower half: work, chapter you are on, new chapters
const RECENT = [[B.lantern, 88, 0], [B.kingdom, 161, 28], [B.orchard, 55, 0], [B.starling, 31, 4]];
// tip: the label of the item hovered in the collapsed rail, shown as a flyout
// kind: the Library tab that is open (Comics or Books); its shelves show only while the Library is open
// o.work: background work shown on the nav item it belongs to, { key: [classes, count html, progress %] }
//   (library update on Library, library analysis on Browse, extension updates on Sources, downloads on Downloads)
// o.sync: the paired device's state, { n: name, m: line, p: progress %, dot: color, none, hov }; shown in the title bar (syncInd)
// The settings sidebar ends with the app itself: mark, name and version, the update state as one quiet line (click it
// to check again, the result answers in place), and the GitHub repository. Same card on every settings page.
const sbrand = () => `<div class="sbrand">${appIcon(26)}<div><b>Epigraph<em>2.8.0</em></b><span class="su" data-upd title="Check for updates">${updLine()}</span></div><span class="ib" data-href="${LINKS.GitHub}" title="Epigraph on GitHub">${GH}</span></div>`;
function sidebar(active, setting, tip, kind = "Comics", o = {}) {
  const fly = (l, n) => (l === tip ? `<div class="fly">${l}${n ? `<em>${n}</em>` : ""}</div>` : "");
  const hov = (l) => (l === tip ? " hov" : "");
  if (active === "settings") {
    return `<aside class="side">
      <div class="stitle">Settings</div>
      <label class="search find">${ico("search")}<input placeholder="Find a setting" aria-label="Find a setting" spellcheck="false"></label>
      <div class="sres" role="listbox"></div>
      <div class="snav">${SETTINGS.map(([g, items]) => `${g ? `<div class="sec tight">${g}</div>` : `<div class="gap"></div>`}<nav class="nav sets">${items.map(([k, l]) => `<a data-go="settings-${l.toLowerCase()}" class="${l === setting ? "on" : ""}${hov(l)}">${ico(k)}<span>${l}</span>${fly(l)}</a>`).join("")}</nav>`).join("")}</div>
      ${sbrand()}
    </aside>`;
  }
  return `<aside class="side">
    <div class="search">${ico("search")}<span>Search</span><kbd>Ctrl K</kbd></div>
    <nav class="nav">${NAV.map(([k, l, n]) => { const [wc = "", wn, wp] = (o.work || {})[k] || []; const c = wn ?? n; return `<a class="${k === active ? "on" : ""}${hov(l)} ${wc}">${ico(k)}<span>${l}</span>${c ? `<span class="n${wc.includes("fresh") ? " fresh" : ""}">${c}</span>` : ""}${wp != null ? `<span class="hl"><i style="width:${wp}%"></i></span>` : ""}${fly(l, n ? `${n} active` : "")}</a>`; }).join("")}</nav>
    ${active === "library" ? `${secHead("Recents", "rec", "New recent")}
    <nav class="nav shelf views" data-sec="rec">${RECENTS[kind].map(([k, l, n]) => `<a class="${hov(l).trim()}" data-f="${esc(l)}">${ico(k)}<span>${esc(l)}</span>${n ? `<span class="n${k === "refresh" ? " fresh" : ""}">${n}</span>` : ""}${fly(l, n)}</a>`).join("")}</nav>
    ${secHead("Shelves", "shelf", "New shelf")}
    <nav class="nav shelf" data-sec="shelf">${SHELVES[kind].map(([l, n, c]) => `<a class="${hov(l).trim()}" data-shelf="${esc(l)}"><b style="background:${c}"></b><span>${l}</span><span class="n">${n}</span>${fly(l, n)}</a>`).join("")}</nav>` : ""}
    ${active !== "library" && active !== "home" && !o.norecent ? `<div class="sec">Recently read</div>
    <nav class="recent">${RECENT.map(([b, ch, n], i) => `<a class="${i === o.recentHov ? "hov" : ""}">${cover(b)}<div><div class="t">${esc(b[0])}</div><div class="m">Chapter ${ch}${n ? ` · <b>${n} new</b>` : ""}</div></div></a>`).join("")}</nav>` : ""}
    <nav class="nav foot"><a class="${hov("Settings").trim()}" title="Settings (Ctrl ,)">${ico("settings")}<span>Settings</span>${fly("Settings")}</a></nav>
  </aside>`;
}
// title bar notice: { icon, cls, text, act, kbd, cd (undo time left %), x }
const notice = (n) => `<div class="notice ${n.cls || ""}">${ico(n.icon || "check")}<span>${n.text}</span>${n.act ? `<span class="act">${n.act}${n.kbd ? `<kbd>${n.kbd}</kbd>` : ""}</span>` : ""}${n.x ? `<span class="x">${ico("x")}</span>` : ""}${n.cd != null ? `<span class="cd"><i style="width:${n.cd}%"></i></span>` : ""}</div>`;
// sync lives in the title bar, left of the bell (Settings keeps the sidebar's foot to itself): a phone with a status dot,
// mint when synced, accent with a hairline under it while syncing, rose when the phone went inactive, no dot when nothing
// is paired. Hovering names the device and its state; clicking opens Sync details.
const syncInd = (y = {}) => `<span class="ib tsync ${y.p != null ? "busy" : ""} ${y.hov ? "hov" : ""}" aria-label="Sync">${ico("phone")}${y.none ? "" : `<i class="dot" style="background:${y.dot || "var(--mint)"}"></i>`}${y.p != null ? `<span class="hl"><i style="width:${y.p}%"></i></span>` : ""}<span class="sfly"><b>${y.none ? "No device paired" : y.n || "Pixel 8"}</b><span class="m">${y.m || (y.none ? "Pair a phone" : "Synced just now")}</span></span></span>`;

// Every screen with the sidebar keeps a dim, slowly twinkling night sky on the window base, around the canvas.
// dusk (pilot): cover light as a pool behind the work and a deeper canvas sheen.
// frame({ active, setting, glow, ambient, dusk, body, over, back, bell, full, crumb, rail, tip, kind })
// full: a focus page (work detail, reader) that takes the whole window, with no sidebar.
// rail: the user collapsed the sidebar (Ctrl B). Windows under 1180px start collapsed too.
// tip: label of the rail item under the pointer, to show its flyout.
// kind: the open Library tab (Comics by default); the sidebar shows only its shelves.
function frame(o) {
  const g = o.glow ? img(o.glow, 200, 300) : null;
  const html = `
  ${o.full ? "" : `<div class="sky">${stars(70, 21)}</div>`}
  ${/* no cover wash behind the window: it lit the sidebar; the cover light stays inside the canvas */ ""}
  <div class="tb">
    <div class="brand"${o.full ? ' style="width:auto"' : ""}>${appIcon(22)}${o.full ? "" : "Epigraph"}</div>
    <div class="navbtns">${o.full ? "" : `<span class="ib tog" title="${o.rail ? "Expand" : "Collapse"} sidebar (Ctrl B)">${ico("sidebar")}</span>`}<span class="ib ${o.back ? "" : "dim"}"${typeof o.back === "string" ? ` data-go="${o.back}"` : ""} title="Back (Alt ←)">${ico("back")}</span>${o.full ? "" : `<span class="ib dim">${ico("fwd")}</span>`}</div>
    ${o.crumb ? `<div class="crumb">${o.crumb}</div>` : ""}
    <div class="tbr">${o.tbr || ""}${o.update ? `<span class="upd">${ico("sparkle")}Restart to update</span>` : ""}${o.full ? "" : syncInd(o.sync)}<span class="ib ${o.bell === "on" ? "on" : ""}" data-bell role="button" aria-haspopup="dialog" aria-expanded="false" title="Activity">${ico("bell")}<i class="pip"${o.pip ? ` style="background:${o.pip}"` : ""}></i></span></div>
    ${o.notice ? notice(o.notice) : ""}
    <div class="caption"><span>${ico("min", 10)}</span><span>${ico("max", 10)}</span><span>${ico("close", 10)}</span></div>
  </div>
  ${o.full ? "" : sidebar(o.active, o.setting, o.tip, o.kind, o)}
  <main class="canvas">
    ${g ? `<div class="glow" style="background-image:url(${g})"></div>` : ""}
    <div class="scroll">${o.body}</div>
  </main>
  ${o.over || ""}`;
  document.getElementById("root").innerHTML = `<div class="stage"><div class="win"><div class="app ${o.active === "settings" ? "sets-page" : ""} ${o.full ? "full" : ""} ${o.dusk ? "dusk" : ""}">${html}</div></div></div>`;
  const win = document.querySelector(".win"), app = document.querySelector(".app");
  const fit = () => app.classList.toggle("rail", !o.full && (!!o.rail || win.clientWidth < 1180));
  new ResizeObserver(fit).observe(win); fit();
  // the cover light hugs the lit cover: a little past its sides (never closer than 20px to the canvas edge, so none reaches the sidebar),
    // barely above and below, and it moves with the cover as the page scrolls
  const glow = app.querySelector(".canvas .glow"), lit = app.querySelector(".lit .cover");
  if (o.dusk && glow && lit) {
    const cv = app.querySelector(".canvas");
    const place = () => { const c = cv.getBoundingClientRect(), r = lit.getBoundingClientRect(), x = Math.max(0, Math.min(56, r.left - c.left - 20)); Object.assign(glow.style, { left: `${r.left - c.left - x}px`, top: `${r.top - c.top - 28}px`, width: `${r.width + 2 * x}px`, height: `${r.height + 56}px` }); };
    new ResizeObserver(place).observe(cv); cv.querySelector(".scroll").addEventListener("scroll", place, { passive: true }); place();
  }
  if (o.active === "settings") wireSettings();
  wireActivity();
  themePreview();
}

// browseHead(tab, kind, right, q): Browse's header. The Comics / Books switch is the title; the two tabs follow.
// Search = recommendations and keyword search, Discover = catalogs with filters. Extensions live in Sources (sources.html).
// On Search, a compact source-search field sits at the right end of the tab line (q = the current query). It is a
// refinement, not the entry point: Ctrl K and the sidebar search start a source search from anywhere (Ctrl Enter).
function browseHead(tab, kind = "Comics", right = "", q = "") {
  const field = tab !== "Search" ? "" : q ? `<div class="q field">${ico("search")}<span class="v">${q}</span><span class="x" title="Clear">${ico("x")}</span></div>` : `<div class="q field">${ico("search")}Search all sources</div>`;
  const tabs = ["Search", "Discover"].map((t) => `<span class="${t === tab ? "on" : ""}">${t}</span>`).join("");
  const kinds = ["Comics", "Books"].map((k) => `<span class="${k === kind ? "on" : ""}">${k}</span>`).join("");
  return `<div class="bhead"><div class="kind" role="tablist" aria-label="Content type">${kinds}</div><div class="tabs">${tabs}</div>${field}${right ? `<div class="r">${right}</div>` : ""}</div>`;
}

// Settings section helpers. srow(label, desc, control, cls) is one setting; sgrp(title, rows, meta, desc) a group;
// spage(name, lede, groupsHtml, opts) the page (opts.top: html above the groups, opts.r: header actions, opts.wide,
// opts.back: [page, label] for a sub-page, opts.setting: the sidebar entry it belongs to).
const sel = (v) => `<span class="select">${v}${ico("caret")}</span>`;
const sw = (on) => `<span class="sw ${on ? "on" : ""}"></span>`;
const segc = (opts, on) => `<span class="seg">${opts.map((o) => `<span class="${o === on ? "on" : ""}">${o}</span>`).join("")}</span>`;
const srow = (l, d, c, cls = "") => `<div class="set ${cls}"><div style="min-width:0"><div class="l">${l}</div>${d ? `<div class="d">${d}</div>` : ""}</div><div class="c">${c || ""}</div></div>`;
const sgrp = (t, rows, meta = "", desc = "") => `<section class="grp"><h3 class="h3">${t}${meta ? `<span class="meta">${meta}</span>` : ""}</h3>${desc ? `<div class="gd">${desc}</div>` : ""}${rows}</section>`;
function spage(name, lede, groups, o = {}) {
  const stage = typeof STAGE !== "undefined" && STAGE[name];
  // leaving Settings, or a sub-page for its parent, is the title bar's back arrow: no second Back in the sidebar or header
  frame({ active: "settings", back: o.back ? o.back[0] : true, setting: o.setting || name, over: o.over, body: `<div class="sp ${stage ? "staged" : ""}">
    <div class="shead"><h1 class="h1">${name}</h1>${lede ? `<span class="lede">${lede}</span>` : ""}${o.r ? `<span class="r">${o.r}</span>` : ""}</div>
    <div class="sp-main">${o.top || ""}
    <div class="groups ${o.wide ? "wide" : ""}">${groups}</div></div>${stage ? `<aside class="sst"></aside>` : ""}</div>` });
  if (stage) { document.querySelector(".sst").innerHTML = `<div class="sst-in">${stage()}</div>`; wireStage(name); }
}
// ---------- settings stage ----------
// A settings page keeps its rows on the left and, beside them, a live preview of what those rows change. The preview
// reads the rows (switch, segment or select by label) and redraws as you change them; switches and segments on
// settings pages respond to clicks in the mockups.
function sv(l) {
  const s = [...document.querySelectorAll(".sp .set")].find((e) => e.querySelector(".l")?.textContent.trim() === l);
  if (!s) return undefined;
  const c = s.querySelector(".c"), w = c.querySelector(".sw"), inp = c.querySelector("input");
  if (w) return w.classList.contains("on");
  if (inp) return inp.value;
  const g = c.querySelector(".seg .on"); return g ? g.textContent.trim() : c.textContent.trim();
}
const stb = (label, body, note = "", cls = "") => `<div class="stb ${cls}"><div class="stl">${label}</div>${body}${note ? `<div class="stn">${note}</div>` : ""}</div>`;
const GH = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z"/></svg>`;
// a miniature of the app window: icon rail, then whatever the page shows
const miniApp = (on, body) => `<div class="mini mapp"><div class="ma-side">${["home", "library", "browse", "sources", "downloads"].map((k) => `<i class="${k === on ? "on" : ""}">${ico(k)}</i>`).join("")}</div><div class="ma-main">${body}</div></div>`;
const WALL = [B.lantern, B.kingdom, B.orchard, B.starling, B.veil, B.heron, B.moth, B.sword, B.map, B.coral, B.ember, B.night];
const KB = [["Esc", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", "⌫:w2"], ["Tab:w15", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]", "\\:w15"],
  ["Caps:w18", "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "Enter:w22"], ["Shift:w24", "Z", "X", "C", "V", "B", "N", "M", ",", ".", "/", "Shift:w26"],
  ["Ctrl:w15", "Alt:w15", " :w6", "Alt:w15", "Ctrl:w15", "←", "↑", "→"]];
// Settings · Reader has a tab per reader; the preview follows the open tab
const rtab = () => document.querySelector(".rtabs .on")?.dataset.tab || "comics";
const rtheme = () => document.querySelector(".sp .rp-th.on")?.dataset.rtheme || "nocturne";
const FONTS = { Georgia: "Georgia, serif", Literata: "Literata, Georgia, serif", Newsreader: "var(--display)", Inter: "var(--ui)", System: "system-ui, sans-serif" };
const PROSE = ["The lamplighters came at dusk, one street at a time, and the harbour learned their names before it learned the ships.",
  "Mara kept the ledger open on her knees. Every flame was a line, every line a promise she had not yet broken.",
  "By the ninth bell the fog had found the steps, and the town went quiet in the way of towns that are listening."];
// proseMini(o): a page of the novel reader in miniature: theme, font, size, spacing, column; aloud marks paragraph n
function proseMini(o) {
  const [, , bg, fg] = THEMES.find((t) => t[0] === o.th) || THEMES[4];
  const pad = { "620 px": 30, "760 px": 22, "900 px": 15, Full: 9 }[o.width] ?? 22, sz = (parseInt(o.size) || 18) * 0.62;
  const ps = parseFloat(o.ps ?? "1") || 0, al = { Justified: "justify" }[o.align] || (o.align || "Left").toLowerCase();
  const p = (t, i) => `<p class="${o.aloud && o.aloud !== "Off" ? (i === (o.n ?? 1) ? "now " + ({ Highlight: "hl", Underline: "ul", Outline: "ol" }[o.aloud] || "") : o.aloud === "Dim the rest" ? "dim" : "") : ""}" style="margin-top:${i ? ps : 0}em;text-indent:${parseFloat(o.indent) || 0}em">${t}</p>`;
  return `<div class="mini ntx" style="background:${bg};color:${fg};padding:16px ${pad}px;font-family:${FONTS[o.font] || FONTS.Georgia};font-size:${sz}px;line-height:${o.lh || 1.75};text-align:${al}">
    ${o.title ? `<div class="nt-h ${o.book ? "bk" : ""}">${o.book ? "IX" : "Chapter 12"}<b>The Salt Ledger</b></div>` : ""}${o.ill ? `<span class="nt-ill" style="width:${parseInt(o.ill)}%"></span>` : ""}${PROSE.map(p).join("")}</div>`;
}
const STAGE = {
  General: () => {
    const lib = sv("Launch into library"), notif = sv("Library update notifications"), dc = sv("Show reading activity"), priv = sv("Private mode");
    const body = lib ? `<div class="ma-h">Library</div><div class="ma-wall">${WALL.slice(0, 8).map((b) => cover(b)).join("")}</div>`
      : `<div class="ma-h">Home</div><div class="ma-hero">${cover(B.lantern)}<div><b>The Lantern Keeper</b><span>Continue · Chapter 92</span><i class="line"><i style="width:46%"></i></i></div></div><div class="ma-row">${WALL.slice(1, 6).map((b) => cover(b)).join("")}</div>`;
    const t = sv("Show title"), cv = sv("Show cover"), pr = sv("Show progress");
    return stb("When Epigraph opens", miniApp(lib ? "library" : "home", body), lib ? "Your Library, straight away." : "Home, with what you were reading.")
      + stb("Notifications", `<div class="ntf ${notif ? "" : "mute"}">${appIcon(20)}<div><div class="nh"><b>Epigraph</b><span>now</span></div><div class="nb">Kingdom of Small Hours</div><div class="nm">Chapter 162 is out</div></div>${cover(B.kingdom)}</div>`, notif ? "New chapters arrive like this, even with the window closed." : "Library updates stay quiet.")
      + stb("On Discord", `<div class="dc ${dc ? "" : "off"}"><div class="dh">${dc ? "Reading" : "Nothing shared"}</div>${dc ? `<div class="db">${cv && !priv ? cover(B.lantern) : `<span class="dmk">${appIcon(30)}</span>`}<div><b>Epigraph</b>${!priv && t ? `<span class="dt">The Lantern Keeper</span>` : `<span>Reading</span>`}${!priv && pr ? `<span>Chapter 92 · page 18 of 38</span>` : ""}<span class="el" data-el="724">12:04 elapsed</span></div></div>` : `<div class="db"><span>Your friends won’t see what you read.</span></div>`}</div>`);
  },
  Reader: () => {
    const tab = rtab();
    if (tab === "novels") {
      const voice = sv("Voice") || "Microsoft Francisca", mode = sv("Show the paragraph") || "Dim the rest";
      return stb("Page", proseMini({ th: rtheme(), font: sv("Font"), size: sv("Size"), lh: sv("Line height"), ps: sv("Paragraph spacing"), indent: sv("First-line indent"), align: sv("Align"), width: sv("Width"), title: sv("Chapter title") !== "Hidden" }))
        + stb("Reading aloud", proseMini({ th: rtheme(), font: sv("Font"), size: "16", lh: "1.6", ps: "1 em", align: "Left", width: "Full", title: false, aloud: mode, n: 2 }), `${voice.replace("Microsoft ", "")} · ${sv("Speed") || "1.2×"} · ${(sv("Pitch") || "Normal").toLowerCase()} pitch`);
    }
    if (tab === "books") {
      const own = sv("Own text settings"), dark = sv("Dark PDF"), reflow = sv("Reflow");
      const epub = proseMini(own ? { th: rtheme(), font: sv("Font"), size: sv("Size"), lh: sv("Line height"), align: sv("Align"), width: sv("Width"), title: true, book: sv("Book styles") }
        : { th: "nocturne", font: "Georgia", size: "18", lh: "1.75", align: "Left", width: "760 px", title: true, book: sv("Book styles") });
      const fit = sv("Fit") || "Width";
      const pdf = reflow ? proseMini({ th: dark ? "dark" : "light", font: "Georgia", size: "16", lh: "1.6", align: "Left", width: "760 px", title: true, ill: sv("Illustration size") })
        : `<div class="mini pdfm ${dark ? "dark" : ""} fit-${fit.toLowerCase()}"><div class="pp"><b></b>${"<i></i>".repeat(6)}<span class="fig"></span>${"<i></i>".repeat(5)}</div></div>`;
      return stb("EPUB", epub, own ? "Its own theme, font and spacing." : "Text follows the Novels tab.")
        + stb("PDF", pdf, reflow ? "Reflowed into text that wraps like an EPUB." : `${fit === "Page" ? "Whole page" : fit === "Actual" ? "Actual size" : "Fit to width"}${dark ? " · dark pages" : ""}.`);
    }
    const style = sv("Page style") || "Single", rtl = (sv("Reading direction") || "").startsWith("Right"), strip = style === "Strip";
    const gap = sv("Page gap") ? 8 : 0, dim = (parseInt(sv("Brightness")) || 100) / 100, auto = sv("Auto next chapter");
    const bg = { Black: "oklch(0.08 0 0 / 0.9)", Gray: "oklch(0.42 0 0 / 0.75)", White: "oklch(0.96 0 0 / 0.3)", Auto: "oklch(0.55 0.03 280 / 0.22)" }[sv("Background") || "Black"];
    const fx = { Gray: "grayscale(1)", Invert: "grayscale(1) invert(1)", Sepia: "grayscale(1) sepia(0.7)" }[sv("Color filter")] || "";
    const pad = parseInt(sv("Side padding")) || 0;
    const P = [B.lantern, B.ember, B.night, B.sword, B.ash, B.moth];
    const pg = (b, n) => `<span class="pg"><img src="${img(b[2], 240, 360)}" alt=""><em>${n}</em></span>`;
    const body = strip
      ? `<span class="rv strip" style="--g:${gap}px;--w:${Math.round(150 * (1 - pad / 50))}px"><span class="rl">${[...P, ...P].map((b, i) => pg(b, (i % 6) + 1)).join("")}</span></span>`
      : `<span class="rv ${style === "Double" ? "dbl" : ""} ${rtl ? "rtl" : ""}"><span class="rl">${P.map((b, i) => pg(b, i + 1)).join("")}</span></span>`;
    const end = !strip && sv("Chapter end page") === "Never";
    return stb("Page", `<div class="mini rdr ${fx ? "fx" : ""}" style="--pbg:${bg};--fx:${fx};filter:brightness(${dim})">${body}<div class="dir">${strip ? "Top to bottom" : rtl ? `${ico("back")}Right to left` : `Left to right${ico("chev")}`}</div></div>`)
      + stb("At the end of a chapter", `<div class="nx"><div><span>${strip ? "Below the last page" : end ? "After the last page, straight on" : "After the last page"}</span><b>${strip ? "Chapter 92 ends · 93 begins" : "Chapter 93 · Ash in the Lantern Glass"}</b></div>${strip ? (auto ? `<em class="ok">Continues in the strip</em>` : `<em>Waits for you</em>`) : auto ? `<em class="ok">Opens by itself</em>` : `<em>Waits for you</em>`}</div>`);
  },
  Library: () => {
    // what Refresh checks: read straight from the category checks on the page
    const refreshStage = () => {
      const part = (lbl) => { const g = [...document.querySelectorAll(".sp section.grp")].find((x) => x.querySelector("h3").firstChild.textContent === lbl); const li = g ? [...g.querySelectorAll(".li")] : []; const on = li.filter((l) => l.querySelector(".chk.on")); return { n: on.reduce((s, l) => s + parseInt(l.querySelector(".m").textContent), 0), skip: li.filter((l) => !l.querySelector(".chk.on")).map((l) => l.querySelector(".n").textContent) }; };
      const c = part("Comics to update"), b = part("Books to update");
      return stb("Each refresh checks", `<div class="rf-sum"><div><b>${c.n}</b><span>comics</span></div><div><b>${b.n}</b><span>books</span></div></div>`, `Skipped: ${[...c.skip, ...b.skip].join(", ") || "nothing"}.`);
    };
    const list = sv("Default layout") === "List", d = sv("Density") || "Default", prog = sv("Show progress"), outl = sv("Show outlines"), auto = sv("Automatic library updates");
    const cols = +sv("Preferred items per row") || { Compact: 5, Default: 4, Comfort: 3 }[d], P = [46, 0, 100, 12, 70, 0, 0, 30, 100, 0];
    const wall = list ? `<div class="lw-list">${WALL.slice(0, 6).map((b, i) => `<div>${cover(b)}<span>${b[0]}</span>${prog && P[i] ? `<i class="line"><i style="width:${P[i]}%"></i></i>` : ""}</div>`).join("")}</div>`
      : `<div class="lw" style="--c:${cols}">${[...WALL, ...WALL].slice(0, cols * 2).map((b, i) => `<div>${cover(b)}${prog && P[i] ? `<i class="line"><i style="width:${P[i]}%"></i></i>` : ""}</div>`).join("")}</div>`;
    return stb("Library", miniApp("library", wall).replace("mini mapp", `mini mapp ${outl ? "outl" : ""}`), `${list ? "List" : "Grid"} · ${d.toLowerCase()} density${prog ? " · progress shown" : ""}.`)
      + stb("Next update check", `<div class="ring ${auto ? "" : "off"}"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19"/><circle class="v" cx="22" cy="22" r="19" pathLength="100" style="stroke-dasharray:${auto ? 98 : 0} 100"/></svg><div><b>${auto ? "In 11 h 46 min" : "Off"}</b><span>${auto ? "Every 12 hours · ongoing works only" : "Check by hand from the Library"}</span></div></div>`)
      + refreshStage();
  },
  Categories: () => stb("In the sidebar", `<div class="mini mside">${[["Reading", 24, "var(--accent)"], ["Plan to read", 51, "var(--amber)"], ["Weekly", 18, "oklch(0.78 0.08 200)"], ["Completed", 67, "var(--mint)"], ["On hold", 9, "var(--rose)"]].map(([l, n, c], i) => `<div class="ms-i" style="animation-delay:${i * 60}ms"><b style="background:${c}"></b>${l}<span>${n}</span></div>`).join("")}</div>`, "Rereads is hidden from the sidebar. Reading is where new works land."),
  Content: () => {
    const adult = sv("Show adult content");
    return stb("What Browse shows", `<div class="mini cgrid">${WALL.slice(0, 8).map((b, i) => `<div class="${[2, 5].includes(i) || (!adult && i === 6) ? "hid" : ""}">${cover(b)}${[2, 5].includes(i) ? `<em>${ico("eye")}${i === 2 ? "body horror" : "gore"}</em>` : !adult && i === 6 ? `<em>${ico("eye")}18+</em>` : ""}</div>`).join("")}</div>`,
      `Blocked tags and ${adult ? "nothing else" : "adult works"} are left out of Browse and Discover.`);
  },
  Tracking: () => stb("The Lantern Keeper on your trackers", `<div class="trows">${[["al", "Chapter 92", "Reading", "84"], ["mal", "Chapter 92", "Reading", "8"], ["ki"], ["mu"]].map(([k, ch, s, sc], i) => `<div class="${ch ? "" : "off"}" style="animation-delay:${i * 60}ms"><i class="tlg" style="background:${TRK[k][1]}">${TRK[k][2]}</i><b>${TRK[k][0]}</b>${ch ? `<span>${ch} · ${s}</span><em>${sc}</em>` : `<span>Not linked</span>`}</div>`).join("")}</div>`)
    + stb("When you finish a chapter", `<div class="nx">${cover(B.lantern)}<div><span>The Lantern Keeper</span><b>Chapter 92 → 2 trackers</b></div>${sv("Update progress automatically") ? `<em class="ok">${ico("check")}Sent</em>` : `<em>Ask first</em>`}</div>`),
  Sync: () => {
    return stb("Connection", `<div class="mini syn"><span class="sy-d">${ico("drive")}<b>This desktop</b></span><span class="sy-l"><i></i><i></i><i></i><i class="r"></i><i class="r"></i></span><span class="sy-d">${ico("phone")}<b>Pixel 8</b></span><div class="sy-s"><span class="dot" style="background:var(--mint)"></span>Local network · 12 ms</div></div>`, "Both sides keep everything. The newest change wins.");
  },
  Performance: () => {
    const m = sv("Performance mode") || "Balanced", amp = { Eco: 5, Balanced: 9, Fast: 3 }[m];
    const pts = Array.from({ length: 41 }, (_, i) => `${i * 10},${30 - Math.round(Math.sin(i * 0.9) * amp * 0.5 + ((i * 37) % 11) * (amp / 11))}`).join(" ");
    return stb("Frame time", `<div class="mini perf"><div class="pf-n"><b>${{ Eco: 30, Balanced: 60, Fast: 120 }[m]}</b> fps<span>${m}</span></div><div class="pf-g"><svg viewBox="0 0 400 44" preserveAspectRatio="none"><polyline points="${pts}"/><polyline points="${pts}" transform="translate(400 0)"/></svg></div></div>`, m === "Eco" ? "Fewer pages decoded ahead, calmer motion, longer battery." : m === "Fast" ? "Pages decode ahead and motion runs at full rate." : "Smooth where it shows, careful where it doesn’t.")
      + stb("Memory", `<div class="mem"><span style="flex:182"><b>Session cache</b>182 MB</span><span style="flex:240"><b>Decoded pages</b>240 MB</span><span style="flex:110"><b>App</b>110 MB</span></div>`);
  },
  Security: () => {
    const pin = sv("Require PIN on launch"), auth = sv("Require sign-in"), user = sv("Username") || "admin", img = sv("Image proxy");
    const fs = sv("Use FlareSolverr"), inst = sv("Instance") || "Local", px = sv("SOCKS proxy"), addr = sv("Address") || "127.0.0.1:1080";
    const hops = [["drive", "This desktop", "", 0], px && ["share", "SOCKS proxy", addr, 1], fs && ["shield", "FlareSolverr", `${inst} · solves the browser check`, 1], ["globe", "Harbor Comics", "Protected source", 0]].filter(Boolean);
    return stb("At launch", `<div class="lockp ${pin ? "" : "open"}">${appIcon(30)}<div><b>${pin ? "Enter your PIN" : "Opens straight to your library"}</b>${pin ? `<span class="lk-d"><i></i><i></i><i></i><i></i></span>` : `<span>No PIN is asked at this computer</span>`}</div></div>`)
      + stb("Local server", `<div class="srvp"><div class="sa">${ico(auth ? "lock" : "globe")}<b>127.0.0.1:4567</b></div><span><i class="dot" style="background:${auth ? "var(--mint)" : "var(--amber)"}"></i>${auth ? `Answers after a sign-in as ${esc(user)}` : "Answers any app on this computer"}</span><span><i class="dot" style="background:${img ? "var(--mint)" : "var(--ink-3)"}"></i>${img ? "Covers load through it" : "Covers load straight from sources"}</span></div>`)
      + stb("Reaching a protected source", `<div class="vroute">${hops.map(([k, t, d, on]) => `<div class="vr-n ${on ? "on" : ""}">${ico(k)}<div><b>${t}</b>${d ? `<span>${d}</span>` : ""}</div></div>`).join('<i class="vr-l"></i>')}</div>`);
  },
  Developer: () => stb("Log", `<div class="mini cons">${[["09:12:04", "info", "sync", "replicated 14 changes from Pixel 8"], ["09:12:05", "info", "library", "update check: 3 works have new chapters"], ["09:12:09", "warn", "source", "Ember Scans timed out, retry in 30 s"], ["09:12:11", "info", "reader", "preloaded 4 pages (2.1 MB)"], ["09:12:14", "info", "server", "idle, standby in 15 min"]].map(([t, l, s, m], i) => `<div style="animation-delay:${i * 0.5}s"><span>${t}</span><b class="${l}">${l}</b><em>${s}</em>${m}</div>`).join("")}<div class="cur"></div></div>`, "Debug build. Logs live in AppData\\Roaming\\Epigraph\\logs."),
  Keybinds: () => stb("Keyboard", `<div class="mini kb">${KB.map((r) => `<div>${r.map((k) => { const [l, w] = k.split(":w"); return `<span data-k="${l.trim()}" style="flex:${w ? w / 10 : 1}">${l}</span>`; }).join("")}</div>`).join("")}</div>`, "Bound keys are tinted. Point at a shortcut to find it here."),
};
// each preview block sits level with the group it belongs to: STAGE_G names that group, in block order
const STAGE_G = {
  General: ["Startup", "Notifications", "Discord Rich Presence"], get Reader() { const t = rtab(); return t === "novels" ? ["Appearance", "Read aloud"] : t === "books" ? ["EPUB", "PDF"] : ["Pages", "Chapters"]; }, Library: ["Display", "Library updates", "Comics to update"],
  Categories: ["Comics categories"], Content: ["Content filters", "Source languages"], Tracking: ["Connected services", "Sync behavior"],
  Sync: ["Devices", "What syncs"], Performance: ["Mode", "Session cache"], Security: ["App lock", "Local server", "FlareSolverr"],
  Developer: ["Dev tools"], Keybinds: ["App"],
};
function wireStage(name) {
  const sp = document.querySelector(".sp"), st = sp.querySelector(".sst");
  const tag = () => st.querySelectorAll(".sst-in > .stb").forEach((b, i) => { if (STAGE_G[name]?.[i]) b.dataset.g = STAGE_G[name][i]; });
  const bound = () => { if (name !== "Keybinds") return; const B = new Set([...sp.querySelectorAll(".kbdk:not(.rec)")].map((k) => k.textContent.trim())); st.querySelectorAll(".kb span").forEach((k) => k.classList.toggle("on", B.has(k.dataset.k))); };
  const draw = () => { showPop(st, ".sst-in", true, `<div class="sst-in">${STAGE[name]()}</div>`); tag(); bound(); alignStage(); };
  document.addEventListener("setting", draw);
  tag(); bound();
  if (name === "Keybinds") sp.addEventListener("mouseover", (e) => { const s = e.target.closest(".set"); const keys = s ? [...s.querySelectorAll(".kbdk")].map((k) => k.textContent.trim()) : [];
    st.querySelectorAll(".kb span").forEach((k) => k.classList.toggle("hot", keys.includes(k.dataset.k))); });
  setInterval(() => st.querySelectorAll("[data-el]").forEach((el) => { const s = ++el.dataset.el; el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} elapsed`; }), 1000);
  new ResizeObserver(() => alignStage()).observe(sp.querySelector(".sp-main"));
  document.fonts?.ready.then(alignStage); alignStage();
}
// alignStage(): move each preview block down so its label sits level with its group's title. When the block above
// runs past that title, the group moves down instead (one column of groups only). Offsets are layout positions,
// so the entrance animations' transforms don't skew them.
function alignStage() {
  const sp = document.querySelector(".sp.staged"); if (!sp) return;
  const y = (el) => { let v = 0; while (el && el !== sp) { v += el.offsetTop; el = el.offsetParent; } return v; };
  const blocks = [...sp.querySelectorAll(".sst-in > .stb")], grps = [...sp.querySelectorAll(".groups > .grp, .groups > .pane:not([hidden]) > .grp")];
  blocks.forEach((b) => (b.style.marginTop = "")); grps.forEach((g) => (g.style.marginTop = ""));
  const oneCol = grps.every((g) => g.offsetLeft === grps[0].offsetLeft);
  blocks.forEach((b) => {
    const g = grps.find((x) => (x.querySelector(".h3")?.firstChild?.textContent || "").trim() === b.dataset.g); if (!g) return;
    const h = g.querySelector(".h3"), l = b.querySelector(".stl"), a = l && l.offsetHeight ? l : b.firstElementChild?.nextElementSibling || b;
    const want = y(h) + (a === l ? (h.offsetHeight - l.offsetHeight) / 2 : 0), d = Math.round(want - y(a));
    if (d > 0) b.style.marginTop = d + "px";
    else if (d < 0 && oneCol && g !== grps[0]) g.style.marginTop = -d + "px";
  });
}


// ---------- settings behavior ----------
// Every control on a settings page works in the mockups: the sidebar navigates and finds settings, switches and
// segments toggle (a switch's dependent rows fold away while it is off), selects open their options, fields take
// text, and buttons answer inline in their own row (no toasts). A change fires "setting" so the stage redraws.
const SOPTS = {
  "App language": ["English", "Português (Brasil)", "Español", "Français", "日本語"],
  "Idle timeout": ["5 minutes", "15 minutes", "30 minutes", "1 hour"],
  "Active profile": ["Default", "Weekend"],
  "Channel": ["Stable", "Beta", "Nightly"],
  "Library start": ["Continue reading", "All works", "Last shelf"],
  "Update interval": ["Every 6 hours", "Every 12 hours", "Daily", "Weekly"],
  "Default Books type filter": ["All", "EPUB", "PDF", "From sources"],
  "Default Books reading status": ["Any", "Unread", "Reading", "Read"],
  "Render limit": ["Auto", "8 pages", "16 pages", "32 pages"],
  "Page gap": ["0 px", "4 px", "8 px", "16 px", "24 px"],
  "Default fit mode": ["Fit height", "Fit width", "Fit screen", "Original size"],
  "Fit": ["Width", "Height", "Screen", "Smart fit", "Stretch", "Original size"],
  "Zoom starts at": ["Automatic", "Left", "Right", "Center"],
  "Click to scroll": ["Edges", "L shape", "Left and right", "Off"],
  "Invert clicks": ["Off", "Left and right", "Up and down", "Both"],
  "Invert click zones": ["Off", "Left and right", "Up and down", "Both"],
  "Blend": ["Normal", "Multiply", "Screen", "Overlay", "Lighten", "Darken"],
  "Keep loaded": ["All", "1 chapter", "2 chapters", "3 chapters", "5 chapters"],
  "Show the paragraph": ["Dim the rest", "Highlight", "Underline", "Outline", "Off"],
  "From": ["Detect", "English", "Japanese", "Chinese", "Korean", "Spanish"],
  "Only sources in": ["Any language", "English", "Japanese", "Chinese", "Korean"],
  "Zoom": ["75%", "100%", "125%", "150%", "200%"],
  "Click zones": ["Edges", "L shape", "Left and right", "Off"],
  "Chapter end page": ["Always", "Only when chapters are missing", "Never"],
  "Font": ["Georgia", "Literata", "Newsreader", "Inter", "System"],
  "Width": ["620 px", "760 px", "900 px", "Full"],
  "Voice": ["Microsoft Francisca", "Microsoft Antonio", "Microsoft Aria", "Microsoft Guy"],
  "Into": ["Português (Brasil)", "English", "Español", "Français"],
  "Engine": ["Google Translate", "DeepL", "Google Cloud", "OpenAI", "DeepSeek", "Gemini", "NVIDIA NIM", "Ollama", "LibreTranslate", "SYSTRAN", "Hugging Face", "Custom HTTP"],
  "Default zoom": ["75%", "100%", "125%", "150%", "200%"],
  "Pages to preload": ["2", "4", "6", "8"],
  "Timeout": ["30 s", "60 s", "90 s", "120 s"],
  "Title font": ["Newsreader", "Literata", "Fraunces", "Source Serif"],
  "Downloads at once": ["1", "2", "3", "4", "6"],
  "Download new chapters": ["Never", "Reading shelf", "All works"],
  "Delete chapters after reading": ["Never", "Right away", "After 1 day", "After 7 days", "After 30 days"],
  "Automatic backup": ["Off", "Daily", "Weekly", "Monthly"],
  // the novel and book readers' click actions (the mobile app's double-tap and long-press actions)
  "Double-click": ["Show or hide bars", "Nothing", "Next chapter", "Previous chapter", "Scroll down", "Scroll up", "Start or stop auto-scroll", "Read aloud from here", "Stop reading aloud", "Look up the word"],
  "Right-click": ["Nothing", "Show or hide bars", "Next chapter", "Previous chapter", "Scroll down", "Scroll up", "Start or stop auto-scroll", "Read aloud from here", "Stop reading aloud", "Look up the word"],
  "Download while reading": ["Off", "Next 2 chapters", "Next 3 chapters", "Next 5 chapters", "Next 10 chapters"],
};
const LINKS = { GitHub: "https://github.com/johnnylord1/Epigraph", Changelog: "https://github.com/johnnylord1/Epigraph/releases", "Get API key": "https://hardcover.app/account/api" };
// the update check is shared by the sidebar card and the About page
const UPD = { s: "idle", at: "2 hours ago" };
function checkUpdates() {
  if (UPD.s === "busy") return;
  UPD.s = "busy"; paintUpd(); document.dispatchEvent(new CustomEvent("setting"));
  setTimeout(() => { UPD.s = "idle"; UPD.at = "just now"; paintUpd(); document.dispatchEvent(new CustomEvent("setting")); }, 1600);
}
// UPD.line: a page that knows more (About, mid-update) writes the line itself
const updLine = () => UPD.line ? UPD.line : UPD.s === "busy" ? `<span class="spin"></span>Checking for updates…` : `<span class="dot" style="background:var(--mint)"></span>Up to date${UPD.at === "just now" ? " · checked just now" : ""}`;
const paintUpd = () => document.querySelectorAll("[data-upd]").forEach((e) => { e.innerHTML = updLine(); e.classList.toggle("busy", UPD.s === "busy"); });

const rowOf = (el) => el.closest(".set, .li, .dev");
const lbl = (row) => row?.querySelector(".l, .n")?.textContent.trim() || "";
const desc = (row, text, cls = "") => {
  let d = row.querySelector(".d"); const box = row.querySelector(":scope > div");
  if (!d && box) { d = document.createElement("div"); d.className = "d"; box.append(d); }
  if (d) { d.className = `d ${cls}`; d.innerHTML = text; d.classList.remove("fresh"); void d.offsetWidth; d.classList.add("fresh"); }
};
const changed = (row) => document.dispatchEvent(new CustomEvent("setting", { detail: { row } }));
// a sub row belongs to the nearest plain row above it that has a switch; it folds away while that switch is off
function deps(root = document) {
  root.querySelectorAll(".sp .grp, .sets-page .grp").forEach((g) => {
    let on = true;
    g.querySelectorAll(":scope > .set").forEach((r) => {
      if (!r.classList.contains("sub")) { const w = r.querySelector(".c > .sw"); on = w ? w.classList.contains("on") : true; }
      else r.classList.toggle("gone", !on);
    });
  });
}
// fields are real inputs: a trailing ellipsis marks a placeholder, anything else is the current value
function liveFields(root) {
  root.querySelectorAll(".field").forEach((f) => {
    if (f.querySelector("input")) return;
    const texts = [...f.childNodes].filter((n) => n.nodeType === 3), t = texts.map((n) => n.textContent).join("").trim();
    const inp = document.createElement("input"); inp.spellcheck = false; inp.setAttribute("aria-label", f.dataset.pw ? "Password" : t);
    if (f.dataset.pw) inp.type = "password";
    if (/…$/.test(t) || f.querySelector(".link")) inp.placeholder = t; else inp.value = t;
    texts.forEach((n) => n.remove());
    const lead = f.querySelector(":scope > svg"); lead ? lead.after(inp) : f.prepend(inp);
  });
}
// an inline question in place of a row's control: answer() runs on yes, the control comes back either way
function ask(row, q, yes, answer) {
  const c = row.querySelector(".c, .acts"), keep = c.innerHTML;
  c.innerHTML = `<span class="sask">${q}<span class="link bad" data-yes>${yes}</span><span class="link" data-no>Cancel</span></span>`;
  c.classList.add("asking");
  c.onclick = (e) => {
    if (!e.target.closest("[data-yes], [data-no]")) return;
    e.stopPropagation(); c.onclick = null; c.classList.remove("asking");
    const ok = !!e.target.closest("[data-yes]"); c.innerHTML = keep; if (ok) answer(c);
  };
}
// sBusy(btn, steps, done): a button that works for a moment, then says what happened
function sBusy(b, label, ms, done) {
  if (b.classList.contains("busy")) return;
  const keep = b.innerHTML; b.classList.add("busy"); b.innerHTML = `<span class="spin"></span>${label}`;
  setTimeout(() => { b.classList.remove("busy"); b.innerHTML = keep; done(b); }, ms);
}
const settle = (b, text) => { b.innerHTML = `${ico("check")}${text}`; b.classList.add("done"); };
const now = () => new Date().toTimeString().slice(0, 5);

// select menu: anchored under its select, closes on a pick, a click outside, Esc or scroll
function openMenu(anchor, opts, cur, pick, bad = []) {
  closeMenu();
  const win = document.querySelector(".win"), r = anchor.getBoundingClientRect(), w = win.getBoundingClientRect(), k = w.width / win.offsetWidth;
  const m = document.createElement("div"); m.className = "layer smenu"; m.setAttribute("role", "listbox");
  m.innerHTML = opts.map((o) => `<span role="option" data-o="${esc(o)}" class="${o === cur ? "on" : bad.includes(o) ? "bad" : ""}">${o}${o === cur ? ico("check") : ""}</span>`).join("");
  win.append(m);
  const top = (r.bottom - w.top) / k + 6, right = (w.right - r.right) / k - 4;
  m.style.top = Math.min(top, win.offsetHeight - m.offsetHeight - 12) + "px"; m.style.right = right + "px";
  m.onclick = (e) => { const o = e.target.closest("[data-o]"); if (o) { closeMenu(); pick(o.dataset.o); } };
  anchor.classList.add("open"); m._anchor = anchor;
}
function closeMenu() { const m = document.querySelector(".smenu"); if (m) { m._anchor?.classList.remove("open"); m.remove(); } }

// the sidebar's finder: every setting by page, matched as you type; Enter opens the first, Esc clears
const SPAGE = (p) => "settings-" + p.toLowerCase();
function findIn(q) {
  const t = q.trim().toLowerCase(); if (!t) return [];
  return SIDX.filter(([p, l]) => l.toLowerCase().includes(t) || p.toLowerCase().startsWith(t)).slice(0, 9);
}
function wireFind(side) {
  const inp = side.querySelector(".find input"), out = side.querySelector(".sres");
  const hi = (l, q) => { const i = l.toLowerCase().indexOf(q.toLowerCase()); return i < 0 || !q ? l : `${l.slice(0, i)}<b>${l.slice(i, i + q.length)}</b>${l.slice(i + q.length)}`; };
  const paint = () => {
    const q = inp.value.trim(), res = findIn(q);
    side.classList.toggle("finding", !!q);
    out.innerHTML = !q ? "" : res.length ? res.map(([p, l], i) => `<a class="${i ? "" : "first"}" data-find="${esc(p)}|${esc(l)}"><span>${hi(l, q)}</span><em>${p}</em></a>`).join("") : `<div class="none">No setting matches “${esc(q)}”</div>`;
  };
  inp.addEventListener("input", paint);
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { inp.value = ""; paint(); inp.blur(); }
    if (e.key === "Enter") out.querySelector("[data-find]")?.click();
  });
  out.addEventListener("click", (e) => {
    const a = e.target.closest("[data-find]"); if (!a) return;
    const [p, l] = a.dataset.find.split("|");
    if (p === document.querySelector(".nav.sets a.on span")?.textContent) { inp.value = ""; paint(); reveal(l); }
    else goTo(SPAGE(p), "#find=" + encodeURIComponent(l));
  });
}
// reveal(label): scroll a setting into view and light it for a moment
function reveal(l) {
  const r = [...document.querySelectorAll(".set, .grp")].find((e) => (e.querySelector(":scope > div > .l, :scope > .h3")?.firstChild?.textContent || "").trim() === l);
  if (!r) return;
  r.classList.remove("gone"); r.scrollIntoView({ block: "center", behavior: "smooth" });
  r.classList.remove("found"); void r.offsetWidth; r.classList.add("found");
}

// keybinds: click a shortcut, press the new keys; Esc cancels. A key already in use says where.
const KEYDEF = new Map();
const keyName = (e) => ({ " ": "Space", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Escape: "Esc" }[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key));
function wireKeys(sp) {
  sp.querySelectorAll(".set").forEach((r) => { const k = [...r.querySelectorAll(".kbdk:not(.rec)")].map((x) => x.textContent).join(" "); KEYDEF.set(lbl(r), k || "]"); });
  let rec = sp.querySelector(".kbdk.rec")?.closest(".set");
  const paint = (r, keys) => { r.querySelector(".c").innerHTML = keys.split(" ").map((k) => `<span class="kbdk">${k}</span>`).join(""); };
  const stop = (r) => { if (!r) return; const keep = r.dataset.keys || KEYDEF.get(lbl(r)); paint(r, keep); rec = null; };
  sp.addEventListener("click", (e) => {
    const r = e.target.closest(".set"); if (!r || !r.querySelector(".kbdk")) return;
    if (rec && rec !== r) stop(rec);
    rec = r; r.querySelector(".c").innerHTML = `<span class="kbdk rec">Press keys…</span>`; desc(r, "");
  });
  addEventListener("keydown", (e) => {
    if (!rec || ["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
    e.preventDefault();
    if (e.key === "Escape" && !e.ctrlKey) { stop(rec); return; }
    const keys = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", keyName(e)].filter(Boolean).join(" ");
    const clash = [...sp.querySelectorAll(".set")].find((x) => x !== rec && [...x.querySelectorAll(".kbdk")].map((k) => k.textContent).join(" ") === keys);
    rec.dataset.keys = keys; paint(rec, keys);
    desc(rec, clash ? `Also used by ${lbl(clash)}` : "", clash ? "warn" : "");
    const r = rec; rec = null; changed(r);
  });
  return () => { sp.querySelectorAll(".set").forEach((r) => { if (r.querySelector(".kbdk")) { delete r.dataset.keys; paint(r, KEYDEF.get(lbl(r))); desc(r, ""); } }); rec = null; };
}

// Show idle: the idle screen over the whole window until a click or key
function idleScreen() {
  const win = document.querySelector(".win"), d = document.createElement("div");
  d.className = "idle"; d.innerHTML = `${stars(60, 31)}<div class="idle-in">${appIcon(56)}<b>${now()}</b><span>Epigraph is resting · click to return</span></div>`;
  win.append(d); const end = () => { d.classList.add("out"); setTimeout(() => d.remove(), 300); removeEventListener("keydown", end); };
  d.onclick = end; setTimeout(() => addEventListener("keydown", end), 50);
}
// Inspect: the current theme's tokens, listed under the row
const TOKENS = ["--canvas", "--accent", "--accent-deep", "--ink-1", "--ink-2", "--ink-3", "--mint", "--amber", "--rose"];

function wireSettings() {
  const app = document.querySelector(".app.sets-page"); if (!app) return;
  const side = app.querySelector(".side"), sp = app.querySelector(".scroll");
  liveFields(app); deps(app); wireFind(side); wireRngs(app, (r) => changed(rowOf(r)));
  const resetKeys = app.querySelector(".kbdk") ? wireKeys(app.querySelector(".sp")) : null;
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".smenu, .select")) closeMenu(); });
  sp.addEventListener("scroll", closeMenu, { passive: true });
  if (location.hash.startsWith("#find=")) setTimeout(() => reveal(decodeURIComponent(location.hash.slice(6))), 350);

  // fields: Enter in an add field adds the row; the source filter narrows its list as you type
  app.addEventListener("keydown", (e) => {
    const inp = e.target.closest(".field input, .li.add input"); if (!inp || e.key !== "Enter") return;
    const v = inp.value.trim(), host = inp.closest(".field, .li"), row = inp.closest(".set");
    if (inp.placeholder.startsWith("Add tag")) { if (!v) return; host.insertAdjacentHTML("beforebegin", `<div class="li new"><span class="n" style="font-weight:400">${esc(v)}</span><span class="acts hv"><span class="ib sm" data-x title="Remove">${ico("x")}</span></span></div>`); inp.value = ""; changed(); }
    else if (inp.placeholder.startsWith("New category")) { if (!v) return; host.insertAdjacentHTML("beforebegin", `<div class="li new" draggable="true">${ico("drag")}<span class="n">${esc(v)}</span><span class="m">0</span><span class="acts hv"><span class="link">Rename</span><span class="ib sm" data-more>${ico("more")}</span></span></div>`); inp.value = ""; const m = host.closest(".grp").querySelector(".h3 .meta"); if (m) m.textContent = +m.textContent + 1; changed(); }
    else if (inp.closest(".pin")) { if (!/^\d{4}$/.test(v)) { host.classList.add("err"); return; } row.querySelector(".c").innerHTML = `<span class="btn">Change</span>`; desc(row, "Set just now", "ok"); }
    else if (inp.closest(".newprof")) { if (!v) return; SOPTS["Active profile"].push(v); row.querySelector(".c").innerHTML = `<span class="btn">${ico("plus")}New profile</span>`; const s = [...app.querySelectorAll(".set")].find((r) => lbl(r) === "Active profile"); if (s) { s.querySelector(".select").innerHTML = esc(v) + ico("caret"); desc(s, `Switched to ${esc(v)} · its own library, sources and settings`, "ok"); } desc(row, ""); changed(s); }
    else if (host.querySelector("[data-connect], .link")) host.querySelector(".link")?.click();
    else inp.blur();
  });
  app.addEventListener("input", (e) => {
    const inp = e.target.closest(".field input"); if (!inp) return;
    inp.closest(".field").classList.remove("err");
    if (inp.placeholder.startsWith("Filter sources")) { const q = inp.value.trim().toLowerCase(); inp.closest(".grp").querySelectorAll(".li[data-l]").forEach((li) => li.classList.toggle("miss", !!q && !li.textContent.toLowerCase().includes(q))); }
  });

  app.addEventListener("click", (e) => {
    const t = e.target;
    // sidebar
    const nav = t.closest(".nav.sets a[data-go]"); if (nav) { goTo(nav.dataset.go); return; }
    // a settings row or back link that opens a sub-page
    const sub = t.closest(".sp [data-go]"); if (sub) { goTo(sub.dataset.go); return; }
    const tbBack = t.closest(".navbtns .ib:not(.tog):not(.dim)");
    if (tbBack && tbBack === tbBack.parentElement.querySelector(".ib:not(.tog)")) { if (tbBack.dataset.go) goTo(tbBack.dataset.go); else if (history.length > 1 && document.referrer) history.back(); else goTo("library"); return; }
    if (t.closest("[data-upd]") || t.closest("[data-check]")) { checkUpdates(); return; }
    const ext = t.closest("[data-href]"); if (ext) { window.open(ext.dataset.href, "_blank", "noopener"); return; }
    // controls
    const w = t.closest(".sw");
    if (w && !t.closest(".vpop, .fpop")) { w.classList.toggle("on"); deps(app); changed(rowOf(w)); return; }
    const g = t.closest(".seg > span, .filt > span");
    if (g) { [...g.parentNode.children].forEach((s) => s.classList.toggle("on", s === g)); if (g.closest(".filt[data-lists]")) g.closest(".grp").querySelectorAll(".li[data-l]").forEach((li) => li.hidden = li.dataset.l !== g.dataset.l); changed(rowOf(g)); return; }
    const s = t.closest(".select");
    if (s) { if (s.classList.contains("open")) { closeMenu(); return; } const row = rowOf(s), l = lbl(row), cur = s.textContent.trim();
      openMenu(s, SOPTS[l] || [cur], cur, (v) => { s.innerHTML = esc(v) + " " + ico("caret"); changed(row); }); return; }
    const chk = t.closest(".li:has(.chk)"); if (chk && !t.closest(".acts")) { const c = chk.querySelector(".chk"); c.classList.toggle("on"); c.innerHTML = c.classList.contains("on") ? ico("check") : ""; changed(chk); return; }
    const th = t.closest(".th"); if (th) { app.querySelectorAll(".th").forEach((x) => { x.classList.toggle("on", x === th); x.querySelector(".n svg")?.remove(); }); th.querySelector(".n").insertAdjacentHTML("beforeend", ico("check")); changed(th); return; }
    const sw8 = t.closest(".accents i"); if (sw8) { app.querySelectorAll(".accents i").forEach((x) => x.classList.toggle("on", x === sw8)); const h = sw8.style.getPropertyValue("--h"); app.style.setProperty("--accent", `oklch(0.80 0.105 ${h})`); app.style.setProperty("--accent-soft", `oklch(0.80 0.105 ${h} / 0.14)`); app.style.setProperty("--accent-deep", `oklch(0.62 0.13 ${h})`); changed(); return; }
    if (t.closest("[data-x]")) { const li = rowOf(t); li.classList.add("bye"); setTimeout(() => { li.remove(); changed(); }, 220); return; }
    if (t.closest("[data-dev]")) { const row = rowOf(t), b = t.closest("[data-dev]");
      openMenu(b, row.classList.contains("inactive") ? ["Forget device"] : [row.classList.contains("paused") ? "Resume sync" : "Pause sync", "Forget device"], "", (v) => sAct(b, row, v, app), ["Forget device"]); return; }
    if (t.closest("[data-more]")) { const li = rowOf(t), b = t.closest("[data-more]"); openMenu(b, ["Rename", "Set as default", "Delete"], "", (v) => {
      if (v === "Rename") li.querySelector(".link")?.click();
      if (v === "Set as default") { li.closest(".grp").querySelectorAll(".m.acc").forEach((m) => m.remove()); li.querySelector(".n + .m").insertAdjacentHTML("afterend", `<span class="m acc">Default</span>`); }
      if (v === "Delete") { li.classList.add("bye"); setTimeout(() => li.remove(), 220); } changed(); }); return; }
    const b = t.closest(".btn, .link, [data-folder], .dev.add"); if (!b || b.closest(".sask")) return;
    sAct(b, rowOf(b), b.textContent.trim(), app, resetKeys);
  });
  wireDrag(app); wireSlider(app);
}

// sAct: what each settings button does, answered in its own row
function sAct(b, row, l, app, resetKeys) {
  const grp = b.closest(".grp");
  if (b.dataset.folder != null) { desc(row, `Opened in File Explorer`, "ok"); return; }
  if (LINKS[l]) { window.open(LINKS[l], "_blank", "noopener"); return; }
  if (l === "Clear") return sBusy(b, "Clearing…", 900, () => {
    const d = row.querySelector(".d"); if (d) desc(row, d.textContent.replace(/[\d.,]+ entries/, "No entries").replace(/[\d.,]+ GB/, "0 GB"));
    grp.querySelectorAll(".val").forEach((v, i) => v.textContent = i ? "—" : "0");
    const m = grp.querySelector(".h3 .meta"); if (m) m.textContent = "0 MB";
    settle(b, "Cleared"); changed(row);
  });
  if (l === "Analyze now") { let p = 0; b.classList.add("busy"); const tick = setInterval(() => { p += 7; b.innerHTML = `<span class="spin"></span>Analyzing · ${Math.min(p, 100)}%`;
    if (p >= 100) { clearInterval(tick); b.classList.remove("busy"); settle(b, "Analyzed"); desc(row, "Rebuilt from 142 works and 2 trackers. Last run just now.", "ok"); } }, 120); return; }
  if (l === "Reset…" || l === "Reset all settings") return ask(row, l === "Reset…" ? "Reset this profile?" : "Reset every setting?", "Reset", () => desc(row, l === "Reset…" ? "Profile reset just now. Files on disk stayed." : "Every setting is back to its default.", "ok"));
  if (l === "Reset all" && resetKeys) { resetKeys(); return; }
  if (l === "Start" && lbl(row) === "Redo setup") { goTo("firstrun"); return; }
  if (l === "Manage downloads") { goTo("downloads"); return; }
  if (l === "Theme editor" || l === "Inspect") { const open = row.nextElementSibling?.classList.contains("tokens");
    if (open) { row.nextElementSibling.remove(); b.textContent = l; return; }
    const cs = getComputedStyle(app); row.insertAdjacentHTML("afterend", `<div class="tokens">${TOKENS.map((k) => `<span><i style="background:var(${k})"></i>${k}<em>${cs.getPropertyValue(k).trim()}</em></span>`).join("")}</div>`); b.textContent = "Hide"; return; }
  if (l === "Show idle") { idleScreen(); return; }
  if (l === "Open logs" || l === "Open") { desc(row, l === "Open" ? `${row.querySelector(".d")?.textContent.split(" · ")[0] || "Opened"} · opened just now` : "Opened in File Explorer", "ok"); return; }
  if (l === "Edit" || l === "Change" && row && lbl(row) === "PIN") { row.querySelector(".c").innerHTML = `<span class="field sm pin" style="width:120px"><input type="password" inputmode="numeric" maxlength="4" placeholder="New PIN" aria-label="New PIN"></span><span class="link" data-undo>Cancel</span>`; row.querySelector(".pin input").focus(); desc(row, "Four digits, then Enter"); return; }
  if (l === "Cancel" && b.dataset.undo != null) { row.querySelector(".c").innerHTML = lbl(row) === "PIN" ? `<span class="btn">Change</span>` : `<span class="btn">${ico("plus")}New profile</span>`; desc(row, lbl(row) === "PIN" ? "Set 12 days ago" : ""); return; }
  if (l === "New profile") { row.querySelector(".c").innerHTML = `<span class="field sm newprof" style="width:170px"><input placeholder="Profile name" aria-label="Profile name"></span><span class="link" data-undo>Cancel</span>`; row.querySelector(".newprof input").focus(); desc(row, "Name it, then Enter"); return; }
  if (l === "Change" && row.querySelector(".path")) { const pick = window.showDirectoryPicker ? window.showDirectoryPicker() : Promise.reject();
    pick.then((h) => { const p = row.querySelector(".path"); p.textContent = p.textContent.replace(/[^\\]+$/, h.name); desc(row, "Moved · new files go here", "ok"); }).catch(() => {}); return; }
  if (l === "Choose file") { const f = document.createElement("input"); f.type = "file"; f.accept = ".epigraph,.json,.zip";
    f.onchange = () => { const n = f.files[0]?.name; if (!n) return; sBusy(b, "Restoring…", 1400, () => { desc(row, `Restored from ${esc(n)} · just now`, "ok"); }); }; f.click(); return; }
  if (l === "Back up") return sBusy(b, "Backing up…", 1400, () => { settle(b, "Backed up"); const r = [...app.querySelectorAll(".set")].find((x) => lbl(x) === "Automatic backup"); if (r) desc(r, `Today at ${now()} · 13 kept`, "ok"); });
  if (l === "Login" || l === "Connect") {
    const li = l === "Connect" ? [...grp.querySelectorAll(".li.svc")].find((x) => lbl(x) === "Hardcover") : row;
    if (l === "Connect") { const inp = b.closest(".field").querySelector("input"); if (inp.value.trim().length < 6) { b.closest(".field").classList.add("err"); inp.focus(); return; } b.closest(".field").remove(); }
    const m = li.querySelector(".m"); m.innerHTML = `<span class="spin"></span>Connecting…`;
    setTimeout(() => { m.innerHTML = `<span class="dot" style="background:var(--mint)"></span>lia_reads`; li.querySelector(".acts").innerHTML = `<span class="link">Disconnect</span>`; svcCount(grp); changed(li); }, 1100); return; }
  if (l === "Disconnect") { row.querySelector(".m").textContent = "Not connected"; row.querySelector(".acts").innerHTML = `<span class="btn">Login</span>`; svcCount(grp); changed(row); return; }
  if (l === "Remove") { row.classList.add("bye"); setTimeout(() => { const f = grp.querySelector(".filt .on b"); row.remove(); if (f) f.textContent = grp.querySelectorAll(`.li[data-l="${grp.querySelector(".filt .on").dataset.l}"]`).length; }, 220); return; }
  if (l === "Rename") { const n = row.querySelector(".n"), keep = n.textContent; n.contentEditable = "plaintext-only"; n.classList.add("editing"); n.focus(); getSelection().selectAllChildren(n);
    const done = (ok) => { n.contentEditable = "false"; n.classList.remove("editing"); if (!ok || !n.textContent.trim()) n.textContent = keep; changed(row); };
    n.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); n.onblur = null; done(true); } if (e.key === "Escape") { n.onblur = null; done(false); } }; n.onblur = () => done(true); return; }
  if (l === "Pause sync") { row.classList.add("paused"); (row.querySelector(".st") || row.querySelector(".m")).innerHTML = `<span class="dot" style="background:var(--ink-3)"></span>Paused · still trusted`; changed(row); return; }
  if (l === "Resume sync") { row.classList.remove("paused"); (row.querySelector(".st") || row.querySelector(".m")).innerHTML = `<span class="dot" style="background:var(--mint)"></span>Synced just now`; changed(row); return; }
  if (l === "Forget device") return ask(row, `Forget ${lbl(row)}? It will have to pair again`, "Forget", () => { row.classList.add("bye"); setTimeout(() => { row.remove(); changed(); }, 220); });
  if (l === "Pair a device") return pairDlg(app);
  if (l === "Pair again" && row?.classList.contains("inactive")) return pairDlg(app, undefined, row);
  if (l === "Details" && row?.classList.contains("dev")) return devDlg(app, row);
}
const svcCount = (grp) => { const m = grp.querySelector(".h3 .meta"); if (m) m.textContent = `${grp.querySelectorAll(".li.svc .m .dot").length} of 5`; };
// a stand-in pairing code: a seeded grid with the three finder corners
function qr(seed = 7) {
  let s = seed, cells = ""; const R = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) { const f = (a, b) => x >= a && x < a + 7 && y >= b && y < b + 7, fin = f(0, 0) || f(14, 0) || f(0, 14);
    const on = fin ? ((x % 14 === 0 || x % 14 === 6 || y % 14 === 0 || y % 14 === 6) || (x % 14 >= 2 && x % 14 <= 4 && y % 14 >= 2 && y % 14 <= 4)) : R() > 0.52;
    if (on) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`; }
  return `<svg class="pqr" viewBox="-1 -1 23 23" shape-rendering="crispEdges">${cells}</svg>`;
}
// pairDlg: "Pair a device" opens the code in a dialog over the page. The code renews every 60 s; Esc, Cancel or a click
// outside closes it. In the mockup the phone answers after a few seconds and joins the device list (stay: keep waiting).
const DEVMORE = `<span class="ib sm" data-dev role="button" tabindex="0" aria-label="Device options" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.click(); }">${ico("more")}</span>`;
// a paired device's right side: its state, Details, and a quiet menu for pausing or forgetting it
const devActs = (st) => `<span class="st">${st}</span><span class="link">Details</span>${DEVMORE}`;
const dotc = (c) => `<span class="dot" style="background:var(--${c})"></span>`;
// Pair a device: the desktop shows a QR and a six-digit PIN. When a phone (or another computer) asks, the dialog turns
// into the approval: a six-digit code made from that one request, so every request shows a different code and only the
// phone that asked shows the same one. mode "pair" stays on the QR, "approve" opens on an approval, "again" on one from a
// phone that looks reinstalled (offers to forget its older pairing), "tries" on the QR after too many wrong PINs.
// The same dialog joins another computer: "Join it" lists the computers on this network, one is chosen and its PIN
// typed, then this desktop waits with the request's code until the other computer approves ("join", "jpin", "jwait").
// "jfail" is the other computer never approving; "gone" is a phone that cancels while its approval is open.
// redo: an inactive device's row; Pair again reuses it instead of adding a new one.
const NEAR = [["Studio PC", "Windows 11 · 192.168.0.40"], ["Lia's MacBook", "macOS 15 · 192.168.0.52"]];
function pairDlg(app, mode, redo) {
  if (app.querySelector(".pairdlg")) return;
  const code = () => String(100000 + Math.floor(Math.random() * 900000)).replace(/(\d{3})(\d{3})/, "$1 $2");
  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  app.insertAdjacentHTML("beforeend", `<div class="scrim pscrim"></div><div class="layer dlg s mid pairdlg" role="dialog" aria-label="Pair a device"></div>`);
  const d = app.querySelector(".pairdlg"), sc = app.querySelector(".pscrim");
  let left = 60, seed = 7, pin = "482 913", win = 0, sas = "418 207", who = "Pixel 7a", again = mode === "again";
  const renew = () => { left = 60; seed += 13; pin = code(); };
  const scan = (note) => { d.dataset.v = "scan"; d.innerHTML = `<h2>Pair a device</h2>
    <p class="lede">On your phone, open Settings › Epigraph Core › Scan desktop QR code.</p>
    ${qr(seed)}<div class="pc">${pin}</div><div class="pn">Or tap Pair with PIN and type this code · new in <b data-cd>${fmt(left)}</b></div>
    <div class="jl">Another computer is showing a code? <span class="link acc" data-join>Join it</span></div>
    <div class="foot"><span class="pm">${note || '<span class="spin"></span>Waiting for your phone…'}</span><span class="btn ghost" data-close>Cancel<span class="k">Esc</span></span></div>`;
    clearTimeout(win); if (!mode) win = setTimeout(approve, 6000); };
  const plat = () => redo ? redo.querySelector(".m").textContent.split(" · ")[0] : again ? "Android 15" : "Android 14";
  const approve = () => { d.dataset.v = "ok"; who = redo ? lbl(redo) : again ? "Pixel 8" : "Pixel 7a";
    d.innerHTML = `<h2>${who} wants to pair</h2>
    <p class="lede">Pair only if your phone shows this same code.</p>
    <div class="vc">${sas.replace(" ", "<i></i>")}</div><div class="pn">${plat()} · on your local network</div>
    ${again ? `<div class="re" role="switch" aria-checked="false" tabindex="0">Reinstalled? Also forget the older Pixel 8${sw(0)}</div>` : ""}
    <div class="foot"><span class="btn ghost" data-deny>Deny</span><span class="btn primary" data-ok>Pair</span></div>`;
    // the phone gave up (backed out, locked, lost the network): the request is gone, so is its code
    if (mode === "gone") win = setTimeout(() => { renew(); sas = code(); mode = "pair"; scan(`${who} cancelled · nothing was shared`); }, 2500); };
  // joining: the computers Epigraph finds on this network, then the PIN that computer shows, then the wait
  let host = NEAR[0], jcode = "736 052";
  const join = () => { clearTimeout(win); d.dataset.v = "join"; d.innerHTML = `<h2>Join another computer</h2>
    <p class="lede">Choose the computer that shows the code.</p>
    <div class="near">${NEAR.map(([n, m]) => `<div class="nr" data-host="${n}" role="button" tabindex="0">${ico("drive")}<div><div class="n">${n}</div><div class="m">${m}</div></div>${ico("chev")}</div>`).join("")}
      <div class="look"><span class="pulse"></span>Looking on this network…</div></div>
    <div class="foot"><span class="pm"><span class="link" data-file>Load QR image</span><span class="link" data-paste>Paste package</span></span><span class="btn ghost" data-scan>Back</span></div>`; };
  const jpin = (pre = "", bad) => { d.dataset.v = "jpin"; d.innerHTML = `<h2>Join ${host[0]}</h2>
    <p class="lede">Type the PIN that ${host[0]} shows.</p>
    <label class="slots${bad ? " bad" : ""}"><input inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="PIN" value="${pre}">${"<i></i>".repeat(3)}<b></b>${"<i></i>".repeat(3)}</label>
    <div class="pn${bad ? " err" : ""}">${bad ? `That PIN didn't work. Type the one ${host[0]} shows now.` : "It changes every minute on the other computer."}</div>
    <div class="foot"><span class="btn ghost" data-join>Back</span><span class="btn primary" data-go-pin>Join</span></div>`;
    const inp = d.querySelector(".slots input"), paint = () => { inp.value = inp.value.replace(/\D/g, "").slice(0, 6); const v = inp.value;
      d.querySelectorAll(".slots i").forEach((c, k) => { c.textContent = v[k] || ""; c.classList.toggle("at", k === v.length || (k === 5 && v.length === 6)); });
      d.querySelector("[data-go-pin]").classList.toggle("off", v.length < 6); };
    inp.oninput = () => { d.querySelector(".slots").classList.remove("bad"); paint(); };
    inp.onkeydown = (e) => { if (e.key === "Enter") d.querySelector("[data-go-pin]").click(); };
    paint(); setTimeout(() => inp.focus(), 30); };
  const jwait = (via, fail) => { d.dataset.v = "jwait"; d.innerHTML = `<h2>Waiting for ${host[0]}</h2>
    <p class="lede">Approve on ${host[0]} only if it shows this code.</p>
    <div class="vc">${jcode.replace(" ", "<i></i>")}</div><div class="pn">${host[1].split(" · ")[0]} · ${via || "on your local network"}</div>
    <div class="foot"><span class="pm"><span class="spin"></span>Waiting for approval…</span><span class="btn ghost" data-close>Cancel<span class="k">Esc</span></span></div>`;
    clearTimeout(win); if (fail) { win = setTimeout(jfail, 3500); return; }
    if (mode !== "jwait") win = setTimeout(() => { d.querySelector(".foot").innerHTML = `<span class="pm">${dotc("mint")}Paired with ${host[0]}</span>`;
      setTimeout(() => { close(); app.querySelector(".dev.add")?.insertAdjacentHTML("beforebegin", `<div class="dev new">${ico("drive")}<div><div class="n">${host[0]}</div><div class="m">${host[1].split(" · ")[0]}</div></div><div class="acts">${devActs(dotc("mint") + "Paired just now")}</div></div>`); changed(); }, 900); }, 5000); };
  // the other computer never approved: it denied, timed out or left its pairing screen. Nothing was shared either way.
  const jfail = () => { clearTimeout(win); d.dataset.v = "jfail"; d.innerHTML = `<h2>Couldn't join ${host[0]}</h2>
    <p class="lede">${host[0]} didn't approve. It may have denied the request or left its pairing screen.</p>
    <div class="pn">Nothing was shared.</div>
    <div class="foot"><span class="btn ghost" data-join>Back</span><span class="btn primary" data-again>Try again</span></div>`; };
  const tick = setInterval(() => { if (d.dataset.v !== "scan") return; left--;
    if (left < 0) { renew(); d.querySelector(".pqr").outerHTML = qr(seed); d.querySelector(".pc").textContent = pin; }
    d.querySelector("[data-cd]").textContent = fmt(left); }, 1000);
  const close = () => { clearInterval(tick); clearTimeout(win); removeEventListener("keydown", esc); d.classList.add("out"); sc.classList.add("out"); setTimeout(() => { d.remove(); sc.remove(); }, 180); };
  const esc = (e) => { if (e.key === "Escape") close(); };
  addEventListener("keydown", esc);
  sc.onclick = close;
  d.onclick = (e) => { e.stopPropagation();
    if (e.target.closest("[data-close]")) return close();
    const t = e.target;
    if (t.closest("[data-join]")) return join();
    if (t.closest("[data-scan]")) { mode = mode && "pair"; return scan(); }
    const nr = t.closest("[data-host]"); if (nr) { host = NEAR.find(([n]) => n === nr.dataset.host); return jpin(); }
    if (t.closest("[data-go-pin]")) { const v = d.querySelector(".slots input").value; if (v.length < 6) return d.querySelector(".slots input").focus();
      const b = t.closest(".btn"); b.innerHTML = `<span class="spin"></span>Checking…`;
      // the mockup takes any PIN but 000000; a wrong one costs the other computer one of its tries
      // and 999999 reaches a computer that never approves
      return setTimeout(() => (v === "000000" ? jpin("", true) : (jcode = code(), jwait("", v === "999999"))), 700); }
    if (t.closest("[data-again]")) return jpin();
    if (t.closest("[data-file]") || t.closest("[data-paste]")) { const paste = !!t.closest("[data-paste]"), go = () => { host = NEAR[0]; jcode = code(); jwait(paste ? "from a pairing package" : "from a QR image"); };
      if (paste) return go();
      const f = document.createElement("input"); f.type = "file"; f.accept = "image/*"; f.onchange = () => f.files[0] && go(); f.click(); return; }
    const re = e.target.closest(".re"); if (re) { const on = re.querySelector(".sw").classList.toggle("on"); re.setAttribute("aria-checked", on); return; }
    // a denied request is gone: the next one brings a new PIN and its own code
    if (e.target.closest("[data-deny]")) { renew(); sas = code(); again = false; mode = mode && "pair"; return scan("Denied · nothing was shared"); }
    if (e.target.closest("[data-ok]")) { const drop = d.querySelector(".re .sw.on"); d.querySelector(".foot").innerHTML = `<span class="pm">${dotc("mint")}${who} paired</span>`;
      setTimeout(() => { close();
        if (redo) { redo.classList.remove("inactive"); redo.querySelector(".acts").innerHTML = devActs(dotc("mint") + "Paired again just now"); redo.querySelector(".m").textContent = plat(); changed(redo); redo.onpaired?.(); return; }
        if (drop) { const old = [...app.querySelectorAll(".dev")].find((r) => lbl(r) === who && !r.classList.contains("new")); old?.classList.add("bye"); setTimeout(() => old?.remove(), 220); }
        app.querySelector(".dev.add")?.insertAdjacentHTML("beforebegin", `<div class="dev new">${ico("phone")}<div><div class="n">${who}</div><div class="m">${plat()}</div></div><div class="acts">${devActs(dotc("mint") + "Paired just now")}</div></div>`); changed(); }, 900); } };
  if (mode === "approve" || mode === "gone" || again || redo) approve();
  else if (mode === "join") join();
  else if (mode === "jpin") jpin("5207");
  else if (mode === "jwait") jwait();
  else if (mode === "jfail") jfail();
  else scan(mode === "tries" ? `${dotc("amber")}Too many wrong PINs · this is a new one` : "");
}
// Sync details, one vocabulary in two sizes: the sidebar's compact window (Home) and the full window behind a
// device's Details in Settings › Sync, which adds the pairing, the connection and the history.
const SYNCCATS = [["ok", "Categories", "3 changed", "3 of 3"], [31, "Library and reading progress", "7 sent · 4 received so far", "11 of 18"], ["wait", "Trackers", "Scores and status", "7 waiting"], ["wait", "Extensions and repositories", "1 to install on this desktop", "4 waiting"], ["off", "Settings", "Off in What syncs", "Off"]];
const syncCats = (cats) => `<div class="cats">${cats.map(([st, n, dd, v]) => `<div class="c ${typeof st === "number" ? "" : st}"><span class="st ${typeof st === "number" ? "" : st}">${st === "ok" ? ico("check") : typeof st === "number" ? `<span class="ring" style="--p:${st}"></span>` : "<i></i>"}</span><div><div class="n">${n}</div><div class="d">${dd}</div></div><span class="v">${v}</span></div>`).join("")}</div>`;
const SYNCEVS = [["book", "The Lantern Keeper", "read to chapter 88", "from this desktop"], ["plus", "Glass Coyote", "added to Reading", "from Pixel 8"], ["folder", "Read with Sam", "new category", "from Pixel 8"]];
const syncEvs = (evs) => evs.map(([i, n, s, w]) => `<div class="ev">${ico(i)}<b>${n}</b><span>${s}</span><span class="w">${w}</span></div>`).join("");
// changes other devices made to works whose source this computer doesn't have: a sync result, so it lives in Sync
// details (and the device's Details), never on the Sync settings page. Library's line says how many wait.
const SYNCMISS = [["The Lantern Keeper", "Harbor Comics", 3], ["Coral Throne", "Ember Scans", 1]];
const missCats = (cats, m) => { const k = m.reduce((a, x) => a + x[2], 0);
  return k ? cats.map((c) => c[1] === "Library and reading progress" ? [c[0], c[1], `${c[2]}<span class="mw" data-n="${k}"> · ${k} waiting for a source</span>`, c[3]] : c) : cats; };
const syncMiss = (m) => m.length ? `<div class="miss"><div class="lb">Waiting for a source</div>${m.map(([n, src, k]) =>
  `<div class="c ms" data-k="${k}" data-w="${esc(n)}">${ico("book")}<div><div class="n">${n}</div><div class="d" title="${src} isn't installed here">${src} · ${k} ${k === 1 ? "change" : "changes"}</div></div><span class="acts"><span class="link acc" data-inst>Install</span><span class="link" data-find>Find in another source</span></span></div>`).join("")}</div>` : "";
// Install brings the source, the waiting changes apply, and the row folds away; done(title) lets a caller forget it
function missAct(t, done) {
  if (t.closest(".sdet [data-find]")) { goTo("migrate"); return true; }
  const b = t.closest(".sdet [data-inst]"); if (!b) return false;
  const row = b.closest(".ms"), dlg = row.closest(".sdet"), k = +row.dataset.k;
  sBusy(b, "Installing…", 1100, () => {
    row.querySelector(".acts").innerHTML = ""; row.querySelector(".d").innerHTML = `${dotc("mint")}${k} ${k === 1 ? "change" : "changes"} applied`;
    const mw = dlg.querySelector(".mw"), left = mw ? +mw.dataset.n - k : 0;
    if (mw) { if (left > 0) { mw.dataset.n = left; mw.textContent = ` · ${left} waiting for a source`; } else mw.remove(); }
    setTimeout(() => { row.classList.add("bye"); setTimeout(() => { const g = row.closest(".miss"); row.remove(); if (!g.querySelector(".ms")) g.remove(); done?.(row.dataset.w); }, 220); }, 1400); });
  return true;
}
const syncHd = (icon, n, meta) => `<div class="hd">${ico(icon)}<div><h2>${n}</h2><div class="m">${meta}</div></div></div>`;
const DEVS = {
  "Pixel 8": { ico: "phone", live: 1, rtt: "12 ms", model: "Pixel 8 · Android 15", app: "Epigraph 2.4.0", paired: "12 Nov 2026 at 09:41", how: "QR code", fp: "3FA2 91C4 · · · 52E8 7E0B", addr: "192.168.0.24:4777", last: "2 h ago", week: "1,284 changes",
    evs: [...SYNCEVS, ["check", "Night Market Detective", "marked as read", "from Pixel 8"], ["refresh", "Coral Throne", "tracker score 8 → 9", "from this desktop"]] },
  "Work laptop": { ico: "drive", seen: "3 days ago", model: "Windows 11", app: "Epigraph 2.3.1", paired: "3 Oct 2026 at 18:20", how: "PIN", fp: "C07D 1E59 · · · 0A3F 94B2", addr: "192.168.0.31:4777", last: "3 days ago", week: "None",
    evs: [["book", "Hollow Orchard", "read to chapter 31", "from Work laptop"], ["tag", "Quiet Ones", "moved to Finished", "from Work laptop"]] },
};
const devInfo = (n) => DEVS[n] || { ico: "phone", live: 1, rtt: "9 ms", model: "Android 14", app: "Epigraph 2.4.0", paired: "Today at " + now(), how: "QR code", fp: "8B10 4C2E · · · F361 07AD", addr: "192.168.0.27:4777", last: "Just now", week: "342 titles", evs: [["import", "342 titles", "sent to " + n, "from this desktop"]] };
function devDlg(app, row, miss = []) {
  if (!row || app.querySelector(".devdlg")) return;
  const n = lbl(row), x = devInfo(n);
  const on = (l) => { const r = [...app.querySelectorAll(".set")].find((s) => lbl(s) === l); return !r || !!r.querySelector(".sw.on"); };
  app.insertAdjacentHTML("beforeend", `<div class="scrim pscrim"></div><div class="layer dlg mid sdet devdlg" role="dialog" aria-label="${n} details"></div>`);
  const d = app.querySelector(".devdlg"), sc = d.previousElementSibling;
  const render = () => {
    const paused = row.classList.contains("paused"), live = x.live && !paused;
    const meta = paused ? `${dotc("ink-3")}Paused · still trusted` : live ? `${dotc("mint")}Connected over the local network · ${x.rtt}` : `${dotc("amber")}Last seen ${x.seen}`;
    const cats = SYNCCATS.map((c) => { const [st, l] = c;
      if (!on(l)) return ["off", l, "Off in What syncs", "Off"];
      if (l === "Settings") return live ? ["ok", l, "Appearance and reader defaults stay per device", "No changes"] : ["wait", l, "Appearance and reader defaults stay per device", "Waiting"];
      return live ? (st === "off" ? ["ok", l, "", "No changes"] : c) : ["wait", l, c[2], st === "ok" ? "Up to date" : "Waiting"]; });
    const now_ = live ? `<div class="now">Syncing&ensp;<b>14 of 32</b>&ensp;changes<span class="r">About 20 s left</span></div><div class="line"><i style="width:44%"></i></div>`
      : `<div class="now">${paused ? "Paused" : "Not connected"}<span class="r">${paused ? "32 changes held until you resume" : "46 changes go when it's back"}</span></div><div class="line"></div>`;
    const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
    d.innerHTML = `${syncHd(x.ico, n, meta)}
      <div class="cols"><div>${now_}${syncCats(live ? missCats(cats, miss) : cats)}${live ? syncMiss(miss) : ""}<div class="lb">Latest</div>${syncEvs(x.evs)}</div>
      <div class="fx">
        <div class="lb">Device</div>${kv("Model", x.model)}${kv("App", x.app)}
        <div class="lb">Pairing</div>${kv("Paired", x.paired)}${kv("Method", x.how)}${kv("Certificate", `<span class="fp">${x.fp}</span>`)}${kv("Trust", "Until you forget it")}
        <div class="lb">Connection</div>${kv("Route", "Local network")}${kv("Address", x.addr)}${kv("Encryption", "TLS 1.3 · pinned")}${kv("Latency", live ? x.rtt : "—")}
        <div class="lb">History</div>${kv("Last full sync", x.last)}${kv("This week", x.week)}${kv("Conflicts", "None")}
      </div></div>
      <div class="foot"><span class="link bad" data-forget>Forget device</span><span class="btn ghost" data-pause>${paused ? "Resume sync" : "Pause sync"}</span></div>`;
  };
  const close = () => { removeEventListener("keydown", esc); d.classList.add("out"); sc.classList.add("out"); setTimeout(() => { d.remove(); sc.remove(); }, 180); };
  const esc = (e) => { if (e.key === "Escape") close(); };
  addEventListener("keydown", esc); sc.onclick = close;
  d.onclick = (e) => { e.stopPropagation(); const t = e.target;
    if (t.closest("[data-close]")) return close();
    if (missAct(t, (w) => { miss = miss.filter(([n]) => n !== w); })) return;
    if (t.closest("[data-pause]")) { sAct(t, row, row.classList.contains("paused") ? "Resume sync" : "Pause sync", app); return render(); }
    if (t.closest("[data-forget]")) { d.querySelector(".foot").innerHTML = `<span class="sask">Forget ${n}? It will have to pair again<span class="link bad" data-yes>Forget</span><span class="link" data-no>Cancel</span></span>`; return; }
    if (t.closest("[data-no]")) return render();
    if (t.closest("[data-yes]")) { close(); row.classList.add("bye"); setTimeout(() => { row.remove(); changed(); }, 220); } };
  render();
}
// drag to reorder: categories move by their handle, and the order is the shelves' order
function wireDrag(app) {
  let drag = null;
  app.querySelectorAll(".li:has(> svg)").forEach((li) => { if (li.closest(".grp")?.querySelector(".h3")?.textContent.includes("categories")) li.draggable = true; });
  app.addEventListener("dragstart", (e) => { drag = e.target.closest(".li[draggable=true]"); if (drag) { drag.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; } });
  app.addEventListener("dragover", (e) => { const o = e.target.closest(".li[draggable=true]"); if (!drag || !o || o === drag || o.parentNode !== drag.parentNode) return; e.preventDefault();
    const r = o.getBoundingClientRect(); o.parentNode.insertBefore(drag, e.clientY < r.top + r.height / 2 ? o : o.nextSibling); });
  app.addEventListener("dragend", () => { drag?.classList.remove("drag"); if (drag) changed(drag); drag = null; });
}
// the interface size slider: drag the knob, the value follows in steps of 5
function wireSlider(app) {
  app.querySelectorAll(".slider").forEach((sl) => {
    const val = sl.parentNode.querySelector(".val"), set = (x) => { const r = sl.getBoundingClientRect(), p = Math.max(0, Math.min(1, (x - r.left) / r.width)), v = Math.round((80 + p * 60) / 5) * 5, q = (v - 80) / 60;
      sl.querySelector("i").style.width = q * 100 + "%"; sl.querySelector("b").style.left = q * 100 + "%"; if (val) val.textContent = v + "%"; };
    sl.addEventListener("pointerdown", (e) => { sl.setPointerCapture(e.pointerId); set(e.clientX); sl.onpointermove = (m) => set(m.clientX); });
    sl.addEventListener("pointerup", () => { sl.onpointermove = null; changed(); });
  });
}

// every setting by page, for the sidebar's finder (regenerated from the settings pages)
const SIDX = [["About","This build"],["About","Version"],["About","Channel"],["About","Platform"],["About","Build mode"],["About","Release history"],["Appearance","Color"],["Appearance","Accent"],["Appearance","Window material"],["Appearance","Custom theme"],["Appearance","Text"],["Appearance","Interface size"],["Appearance","Title font"],["Appearance","Sync appearance"],["Appearance","Motion"],["Appearance","Reduce motion"],["Appearance","Cover glow"],["Appearance","Blur behind dialogs"],["Categories","Comics categories"],["Categories","Books categories"],["Content","Content filters"],["Content","Show adult content"],["Content","Filter by blocked tags"],["Content","Source languages"],["Content","Source rules"],["Developer","Dev tools"],["Developer","Preview idle screen"],["Developer","Logs"],["Developer","Theme tokens"],["Developer","Build mode"],["Developer","Reset"],["Developer","Reset all settings"],["General","Startup"],["General","App language"],["General","Launch into library"],["General","Close to background"],["General","Auto-start local server"],["General","Standby after idle"],["General","Idle timeout"],["General","Notifications"],["General","Library update notifications"],["General","Extension update notifications"],["General","Discord Rich Presence"],["General","Show reading activity"],["General","Private mode"],["General","Show title"],["General","Show cover"],["General","Show progress"],["General","Profiles"],["General","Active profile"],["General","Create profile"],["General","Reset this profile"],["General","Initial setup"],["General","Redo setup"],["Keybinds","App"],["Keybinds","Search everything"],["Keybinds","Collapse sidebar"],["Keybinds","Open settings"],["Keybinds","Refresh library"],["Keybinds","Go to Home"],["Keybinds","Go to Library"],["Keybinds","Go to Browse"],["Keybinds","Go to Sources"],["Keybinds","Go to Downloads"],["Keybinds","Reader"],["Keybinds","Turn page right"],["Keybinds","Turn page left"],["Keybinds","Jump to first page"],["Keybinds","Jump to last page"],["Keybinds","Next chapter"],["Keybinds","Previous chapter"],["Keybinds","Switch reading direction"],["Keybinds","Switch page style"],["Keybinds","Toggle fullscreen"],["Keybinds","Add or remove bookmark"],["Keybinds","Exit reader"],["Library","Display"],["Library","Default layout"],["Library","Density"],["Library","Preferred items per row"],["Library","Library start"],["Library","Metadata overlays"],["Library","Show progress"],["Library","Unread and downloaded counts"],["Library","Show outlines"],["Library","Crop covers"],["Library","Library updates"],["Library","Automatic library updates"],["Library","Update interval"],["Library","Only update ongoing works"],["Library","Download new novel chapters"],["Library","Books defaults"],["Library","Default Books type filter"],["Library","Default Books reading status"],["Library","History"],["Library","Reading history"],["Library","Clear history"],["Library","Analyze library"],["Library","Taste profile"],["Performance","Mode"],["Performance","Performance mode"],["Performance","Animations"],["Performance","Rendering"],["Performance","GPU acceleration"],["Performance","Render limit"],["Performance","Animated splash cards"],["Performance","Compact sidebar"],["Performance","Session cache"],["Performance","Cache entries"],["Performance","Oldest entry"],["Performance","Newest entry"],["Performance","Clear the cache"],["Reader","Layout"],["Reader","Page style"],["Reader","Reading direction"],["Reader","Page gap"],["Reader","Overlay bars"],["Reader","Fit and zoom"],["Reader","Default fit mode"],["Reader","Default zoom"],["Reader","Optimize contrast"],["Reader","Pages to preload"],["Reader","Behavior"],["Reader","Auto next chapter"],["Reader","Mark read on next"],["Reader","Auto-bookmark"],["Reader","Page color"],["Reader","Background"],["Security","App lock"],["Security","Require PIN on launch"],["Security","PIN"],["Security","Local server"],["Security","Require sign-in"],["Security","Username"],["Security","Password"],["Security","Image proxy"],["Security","FlareSolverr"],["Security","Use FlareSolverr"],["Security","Instance"],["Security","Start with Epigraph"],["Security","Timeout"],["Security","Use response as fallback"],["Security","Proxy"],["Security","SOCKS proxy"],["Security","Address"],["Storage","Locations"],["Storage","Downloads"],["Storage","Books"],["Storage","Backups"],["Storage","Save chapters as CBZ"],["Storage","Downloads at once"],["Storage","Download new chapters"],["Storage","Cleanup"],["Storage","Delete chapters after reading"],["Storage","Image cache"],["Storage","Automatic backup"],["Storage","Restore"],["Storage","Back up now"],["Sync","Devices"],["Sync","What syncs"],["Sync","Library and reading progress"],["Sync","Categories"],["Sync","Trackers"],["Sync","Extensions and repositories"],["Sync","Settings"],["Sync","Diagnostics"],["Sync","Replication check"],["Tracking","Connected services"],["Tracking","Sync behavior"],["Tracking","Update progress automatically"],["Tracking","Private by default"],["Tracking","Prefer OAuth login"]];

// board(html): a sheet of transient layers (dialogs, menus, toasts) shown at their real size
function board(html) {
  document.getElementById("root").innerHTML = `<div class="stage"><div class="win"><div class="board">${stars(50, 13)}${html}</div></div></div>`;
}

// ---------- dialogs ----------
// Shared dialog bodies, so the board and the in-context screens show the same thing. cls adds "mid" to centre over a frame.
// A dialog about one work opens with its cover and title (wkhd); one about several shows their covers in a short row.
const wkhd = (b, h2, more = "") => `<div class="hd wk">${cover(b)}<div><h2>${h2}</h2><div class="wt">${b[0]}</div>${more}</div></div>`;
function dlgRemove(cls = "") {
  const fan = [[B.coral, -12, -36], [B.coyote, 12, 36], [B.lantern, 0, 0]];
  return `<div class="layer dlg s ask lit ${cls}" style="--hue:${B.lantern[3]}" role="dialog">
    <div class="fan">${fan.map(([b, r, tx]) => cover(b).replace('class="cover ', `style="--r:${r}deg;--tx:${tx}px" class="cover `)).join("")}</div>
    <h2>Remove 3 works from your library?</h2>
    <p class="lede">The Lantern Keeper, Coral Throne and Glass Coyote. Progress and tracking are kept if you add them back.</p>
    <div class="opt"><i class="chk on">${ico("check")}</i>Also delete 85 downloaded chapters<span class="n">2.4 GB</span></div>
    <div class="foot"><span class="btn ghost">Cancel<span class="k">Esc</span></span><span class="btn danger">Remove<span class="k">Enter</span></span></div>
  </div>`;
}
function dlgTracking(cls = "") {
  const w = B.lantern;
  const row = (lg, h, t, m, c, off) => `<div class="tkr ${off ? "off" : ""}"><span class="lg" style="--h:${h}">${lg}</span><div><div class="t">${t}</div><div class="m">${m}</div></div><div class="c">${c}</div></div>`;
  const vals = (sc, h) => `<span class="val">Reading${ico("caret")}</span><span class="val ${h ? "hov" : ""}">88<small>/ 140</small></span><span class="val"><svg class="st" viewBox="0 0 24 24" stroke="none">${I.star.replace(/stroke[^ ]*/g, "")}</svg>${sc}</span>`;
  return `<div class="layer dlg l lit ${cls}" style="--hue:${w[3]}" role="dialog">${wkhd(w, "Tracking", `<div class="pg"><span class="line"><i style="width:63%"></i></span>88 of 140 read</div>`)}
    <div class="tkrs">
      ${row("AL", 245, "AniList", `<span class="dot" style="background:var(--mint)"></span>Synced 2 min ago`, vals("8.5", 1))}
      ${row("MAL", 265, "MyAnimeList", `<span class="dot" style="background:var(--mint)"></span>Synced 2 min ago`, vals("9"))}
      ${row("KT", 28, "Kitsu", `<span class="dot" style="background:var(--amber)"></span>Not linked · 2 likely matches`, `<span class="link acc" style="margin-right:8px">Choose match</span>`, 1)}
    </div>
    <div class="foot"><span class="note">Updates each tracker when you finish a chapter</span></div>
  </div>`;
}

// ---------- first run ----------
// fx(text, start, cls): a title whose words enter with step-specific choreography.
const fx = (t, start = 0, cls = "") => t.split(" ").map((w, i) => `<span class="fx ${cls}"><span style="--d:${start + i}">${w}</span></span>`).join(" ");
const FR_STEPS = ["Appearance", "Your data", "Set up", "Trackers", "Library"];
// The sky's three lights per screen: [x, y, size] in % of the window, the first (accent) behind the thing to look at,
// the second balancing it, the third a faint accent near the next action.
const FR_SKY = {
  welcome: [[50, 38, 42], [14, 88, 30], [86, 12, 22]],
  theme: [[20, 54, 30], [70, 92, 34], [8, 16, 18]],
  begin: [[50, 40, 36], [16, 62, 22], [84, 62, 22]],
  "sync-page": [[26, 50, 32], [68, 34, 24], [92, 92, 18]],
  backup: [[76, 44, 32], [18, 82, 26], [6, 18, 18]],
  sources: [[74, 40, 34], [20, 40, 24], [92, 96, 18]],
  trackers: [[70, 54, 32], [16, 66, 24], [94, 10, 18]],
  disc: [[42, 12, 40], [92, 96, 24], [4, 58, 18]],
  done: [[50, 32, 38], [50, 74, 28], [84, 84, 18]],
};
// firstRun({step, body, foot, one, cls, skip}): step is 0-4 on the rail, or -1 to hide it.
function firstRun(o) {
  let from = 0;
  const to = o.step < 0 ? 0 : Math.min(100, ((o.step + 0.5) / FR_STEPS.length) * 100);
  let back = false;
  try { from = +(sessionStorage.getItem("frPct") ?? Math.max(0, to - 20)); back = sessionStorage.getItem("frDir") === "back"; sessionStorage.setItem("frPct", to); sessionStorage.removeItem("frDir"); } catch { from = Math.max(0, to - 20); }
  // the lights start where the previous screen left them and glide to this screen's places
  const sky = FR_SKY[o.sky || o.cls] || FR_SKY.begin;
  let prevSky = sky;
  try { prevSky = JSON.parse(sessionStorage.getItem("frSky")) || sky; sessionStorage.setItem("frSky", JSON.stringify(sky)); } catch {}
  const skyLights = (l) => l.map(([x, y, s]) => `<i style="--x:${x};--y:${y};--s:${s}"></i>`).join("");
  const steps = o.step < 0 ? "" : `<nav class="fr-steps" aria-label="Setup progress">${FR_STEPS.map((s, i) => `<span class="${i < o.step ? "done" : i === o.step ? "on" : ""}">${i < o.step ? ico("check") : `<i>${i + 1}</i>`}${s}</span>`).join("")}<span class="rail"><b style="--from:${from}%;--to:${to}%"></b></span></nav>`;
  document.getElementById("root").innerHTML = `<div class="stage"><div class="win"><div class="fr-z"><div class="fr ${o.cls || ""} ${back ? "from-back" : ""}">
    <div class="fr-sky">${skyLights(prevSky)}</div>${stars(110, 5, "dim")}<div class="fr-vig"></div><div class="fr-grain"></div>
    ${o.pre || ""}
    <header class="fr-top"><span class="mk">${appIcon(26)}</span>${steps}${o.skip === false ? "" : `<span class="link skip">Skip setup</span>`}<div class="caption"><span>${ico("min", 10)}</span><span>${ico("max", 10)}</span><span>${ico("close", 10)}</span></div></header>
    <main class="fr-main ${o.one ? "one" : ""}">${o.body}</main>
    <footer class="fr-foot">${o.foot || ""}</footer>
  </div></div></div></div>`;
  const z = document.querySelector(".fr-z"), win = z.parentElement;
  const fit = () => z.style.setProperty("--z", Math.min(1.6, Math.max(0.85, Math.min(win.offsetWidth / 1360, win.offsetHeight / 850))).toFixed(4));
  fit(); new ResizeObserver(fit).observe(win);
  const lights = document.querySelectorAll(".fr-sky i");
  requestAnimationFrame(() => requestAnimationFrame(() => lights.forEach((el, i) => { const [x, y, s] = sky[i]; el.style.cssText = `--x:${x};--y:${y};--s:${s}`; })));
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
  `<div class="layer titled frost rp ${cls}">${hd}<div class="rp-body">${body}</div>${foot}</div>`;

// Reader settings panels carry the real app's options (Reader.svelte, NovelReader.svelte, BookReader.svelte,
// TtsControls.svelte), sorted by how often they change while reading (2026-12-06):
//   1. the one big choice as pictures (page style, page theme, flow)
//   2. plain rows: a 13px ink-2 label, the control at the right, no hint lines (the hint is the row's tooltip)
//   3. groups split by whitespace only, no section headings
// Rarely changed options (preload, auto next, bookmarks) live only in Settings · Reader; a row that only applies
// to one style appears only in that style.
const rpGroup = (rows) => `<div class="rp-rows">${rows}</div>`;
const rpNum = (v, cls = "") => `<span class="rp-num ${cls}"><span class="b">−</span><b>${v}</b><span class="b">+</span></span>`;
const rpWidth = (v) => `<span class="rp-wd">${rpNum(v)}${rpSeg(["Full"], "")}</span>`;
const RP_STOP = '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor"/></svg>';
const rpTip = (row, tip) => row.replace('<div class="rp-row', `<div title="${tip}" class="rp-row`);

const rpScope = (one = false) => `<span class="rp-scope ${one ? "on" : ""}" data-scope title="Keep these settings for this title only">${one ? "This title" : "All titles"}</span>`;

// [number, title, meta, state]: state "now", "read" or "dl" (downloaded)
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
// Novels: how much of each chapter was read instead of pages; downloads still show
const CH_N = [
  [10, "Low Water", ""],
  [9, "The Manifest", "", "dl"],
  [8, "Station Nine", "", "dl"],
  [7, "Salt in the Receiver", "41%", "now"],
  [6, "Valves", "", "read"],
  [5, "The Harbour Master", "", "read"],
  [4, "Repair Tickets", "63%"],
  [3, "Copper Wire", "", "read"],
  [2, "When the Cable Came", "", "read"],
  [1, "North Cliff", "", "read"],
];
// Books: the EPUB's table of contents or the PDF's sections, as the book has them: parts and chapters, where each
// starts (percent for EPUB, page for PDF), the current one marked. No dates, no downloads: the file is all here.
const TOC = [
  [0, "Epigraph", 1, 1, "read"], [0, "Part One · The Street", 2, 4, "read"], [1, "Number Nine", 2, 4, "read"], [1, "The Laundry Roof", 9, 21, "read"],
  [1, "Pigeon Post", 16, 39, "read"], [0, "Part Two · High Water", 24, 58, "read"], [1, "Borrowed Boats", 24, 58, "read"], [1, "What Floated", 31, 77, "read"],
  [1, "Starlings", 38, 94, "read"], [1, "The Long Night", 44, 109, "now"], [1, "Morning, Wet", 52, 129], [0, "Part Three · The Return", 60, 149],
  [1, "Number Nine Again", 60, 149], [1, "Dry Ground", 71, 176], [1, "The Last Roof", 83, 205], [0, "Afterword", 96, 238],
];
const chList = (rows) => `<div class="rp-list">${rows.map(([n, t, m, s]) => `<div class="rp-ch ${s || ""}"><span class="n">${n}</span><span class="t">${t}</span><span class="m">${s === "dl" ? ico("downloads") : m}</span></div>`).join("")}</div>`;
const chPanel = (rows, sub, foot) => `<div class="layer titled frost rp ch">
    ${rpHd("Chapters", sub, `<span class="ib sm">${ico("sort")}</span>`)}
    <div class="rp-ch-tools"><div class="field">${ico("search")}<span>Filter chapters…</span></div></div>
    ${chList(rows)}
    ${rpFoot("Jump to current", foot)}
  </div>`;
const contentsPanel = (pdf = false) => `<div class="layer titled frost rp ch toc">
    ${rpHd("Contents", pdf ? "Page 112 of 248" : "46%")}
    <div class="rp-list">${TOC.map(([lv, t, pc, pg, s]) => `<div class="rp-ch ${lv ? "l2" : "l1"} ${s || ""}"><span class="t">${t}</span><span class="m">${pdf ? pg : pc + "%"}</span></div>`).join("")}</div>
    ${rpFoot("Jump to current", pdf ? "16 sections" : "12 chapters")}
  </div>`;
// The nine prose themes of the app, in its order. Nocturne is the default.
const THEMES = [
  ["sepia", "Sepia", "oklch(0.86 0.036 78)", "oklch(0.30 0.035 55)"],
  ["oled", "OLED", "oklch(0 0 0)", "oklch(0.82 0 0)"],
  ["dark", "Dark", "oklch(0.21 0.004 260)", "oklch(0.88 0 0)"],
  ["light", "Light", "oklch(0.95 0.004 90)", "oklch(0.25 0.01 60)"],
  ["nocturne", "Nocturne", "oklch(0.175 0.015 287)", "oklch(0.93 0.012 300)"],
  ["slate", "Slate", "oklch(0.27 0.018 250)", "oklch(0.9 0.01 250)"],
  ["forest", "Forest", "oklch(0.24 0.03 160)", "oklch(0.9 0.02 140)"],
  ["nord", "Nord", "oklch(0.31 0.028 255)", "oklch(0.92 0.015 230)"],
  ["warm", "Warm", "oklch(0.23 0.025 50)", "oklch(0.9 0.03 75)"],
];
// swatches, then one quiet line: the theme's name at the left, Custom colors at the right
const rpThemes = (on = "nocturne") => `<div class="rp-thset"><div class="rp-themes n9">${THEMES.map(([k, l, bg, fg]) => `<span class="rp-th ${k === on ? "on" : ""}" data-rtheme="${k}" title="${l}"><span class="sw-box" style="background:${bg};color:${fg}">Aa</span></span>`).join("")}</div>
  <div class="rp-thline"><b>${THEMES.find((t) => t[0] === on)[1]}</b><span class="link">Custom colors</span></div></div>`;
// One settings button per reader (2026-12-06): each reader's options are one panel with quiet tabs in its head, cut
// to what changes while reading. Novels: Text · Reading · Voice. Books: Text · Layout · Reading · Voice (a PDF swaps
// Text and Layout for Page). Comics: Reader · View. Everything rarer stays in Settings · Reader.
const RP_TABSETS = {
  novel: [["text", "Text"], ["reading", "Reading"], ["voice", "Voice"]],
  book: [["text", "Text"], ["layout", "Layout"], ["reading", "Reading"], ["voice", "Voice"]],
  pdf: [["layout", "Page"], ["reading", "Reading"], ["voice", "Voice"]],
  comic: [["reader", "Reader"], ["view", "View"]],
};
const rpTabHd = (set, on, act = "", attrs = "") =>
  `<div class="rp-hd rp-tabbed"><span class="rp-tabs" data-rset="${set}" ${attrs}>${RP_TABSETS[set].map(([k, l]) => `<span class="rp-tab ${k === on ? "on" : ""}" data-rtab="${k}">${l}</span>`).join("")}</span><span class="rp-act">${act}</span></div>`;
const RP_RESET = `<span class="link" style="font-size:12px">Reset</span>`;
const RP_PLAYING = `<span class="dot" style="background:var(--mint)"></span><span style="color:var(--mint)">Playing</span>`;
const rpQuiet = (t) => `<span style="color:var(--ink-3);font-size:12px">${t}</span>`;
const RP_PRESETS = [["Night", "nocturne", "Georgia", "18"], ["Paper", "light", "Literata", "19"], ["Sepia long reads", "sepia", "Georgia", "20"], ["Compact", "dark", "Inter", "16"]];
const rpPreset = (on = "Night") => rpRow("Style", `<span class="rp-pick-btn" data-preset><span class="v">${on}</span>${ico("caret")}</span>`);
const rpPresetMenu = (on) => `<div class="rmenu rp-menu">${RP_PRESETS.map(([n]) => `<div class="mi ${n === on ? "cur" : ""}" data-pre="${n}">${n}${n === on ? ico("check") : ""}</div>`).join("")}<div class="sep"></div><div class="mi">Save current as a style…</div><div class="mi">Manage styles…</div></div>`;
const rpPick = (v) => `<span class="rp-pick-btn"><span class="v">${v}</span>${ico("caret")}</span>`;
// the pieces the tabbed panels share
const rpType = () => rpGroup(
  `<div class="rp-row rp-type"><span class="rp-pick-btn" style="font-family:Georgia,serif;font-size:15px"><span class="v">Georgia</span>${ico("caret")}</span>${rpNum("18", "az")}</div>` +
  rpRow("Line height", rpNum("1.75")) +
  rpTip(rpRow("Paragraphs", rpNum("1 em")), "Space between paragraphs"));
const rpColumn = (extra = "") => rpGroup(rpRow("Align", rpSeg(["Left", "Center", "Right", "Justified"], "Left")) + rpRow("Width", rpWidth("760 px")) +
  rpTip(rpRow("Margins", rpNum("16 px")), "Space at the sides of the column") + extra);
const rpAutoScroll = (tip = "") => rpGroup(rpTip(`<div class="rp-row"><div class="k-wrap"><div class="k">Auto-scroll</div></div><span class="rp-go"><span class="kb" data-as>Space</span><span class="ib pl" data-autoscroll title="Start or stop">${ico("play")}</span></span></div>`, tip || "Space starts and stops it")) +
  rpSlider("Speed", "Medium", 50);
const rpVoice = (next = "Keep reading into the next chapter") =>
  `<div class="rp-trans"><span class="ib pl">${ico("pause")}</span><span class="ib">${RP_STOP}</span><span class="ib">${ico("prev")}</span><span class="ib">${ico("next")}</span><span class="rp-st">Paragraph <b>6</b> / 41</span></div>` +
  rpSlider("Speed", "1.2×", 35) + rpSlider("Pitch", "Normal", 50, true) +
  rpGroup(rpRow("Paragraph", rpSeg(["Dim", "Highlight", "Underline"], "Dim")) +
    rpTip(rpSw("Keep in view", true), "Scroll so the paragraph being read stays on screen") +
    rpTip(rpSw("Next chapter", true), next)) +
  `<div class="rp-voice"><span class="v-ico">${ico("speaker")}</span><div><div class="v-name">Microsoft Francisca</div><div class="v-meta">Portuguese (Brazil) · from Windows</div></div><span class="v-car">${ico("caret")}</span></div>`;

// Novels: Text (a saved style, the page theme, the type, the column), Reading (auto-scroll, brightness, translation,
// the next chapter), Voice (read aloud).
const novelPanel = (tab = "text") => {
  const body = {
    text: rpGroup(rpPreset()) + rpThemes() + rpType() + rpColumn(rpTip(rpSw("Indent", false), "Indent the first line of each paragraph")),
    reading: rpAutoScroll() + rpSlider("Brightness", "100%", 100) +
      rpGroup(rpTip(rpSw("Translate", true), "Translate each chapter as it opens") + rpRow("Into", rpPick("Português (Brasil)")) + rpRow("Engine", rpPick("Google Translate"))) +
      rpGroup(rpTip(rpSw("Auto next chapter", true), "Open the next chapter when you reach the end") + rpTip(rpRow("Load next at", rpSeg(["80%", "90%", "95%", "100%"], "95%")), "How far into a chapter the next one starts loading")),
    voice: rpVoice(),
  }[tab];
  return rpPanel(rpTabHd("novel", tab, tab === "text" ? RP_RESET : tab === "voice" ? RP_PLAYING : ""), body, rpFoot("All reader settings"), "rp-novel");
};
// Books: the same Text and Voice; Layout holds how the EPUB flows and its column; a PDF's Page tab holds fit, zoom,
// flow, dark pages and Reflow. Reading: auto-scroll, brightness, the page number and page turns.
const bookPanel = (tab = "text", pdf = false) => {
  const body = {
    text: rpGroup(rpPreset()) + rpThemes() + rpType(),
    layout: pdf
      ? rpGroup(rpTip(rpSw("Reflow", false), "Rewrap the text so it reads like an EPUB") + rpTip(rpSw("Dark PDF", true), "Invert pages for night reading")) +
        rpGroup(rpRow("Fit", rpSeg(["Width", "Height", "Page", "Actual"], "Width")) + rpRow("Zoom", rpNum("100%")) +
          rpRow("Flow", rpSeg(["Page", "Scroll", "Sideways"], "Page")) + rpTip(rpSw("Two pages", false), "Facing pages, like an open book"))
      : rpTiles([["paged", "Page", "Turn pages"], ["scroll", "Scroll", "Continuous"]], "paged", "cols-2") +
        rpColumn() +
        rpGroup(rpTip(rpSw("Book styles", true), "Keep the book's own CSS: drop caps, small caps, centered headings") + rpTip(rpSw("Two pages", false), "Facing pages in a wide window")),
    reading: rpAutoScroll("In Scroll flow; in Page flow it turns pages on a timer") + rpSlider("Brightness", "100%", 100) +
      rpGroup(rpSw("Page number", true) + rpSw("Animate page turns", true)),
    voice: rpVoice("Keep reading into the book's next chapter"),
  }[tab];
  const act = tab === "text" ? RP_RESET : tab === "voice" ? RP_PLAYING : tab === "layout" ? rpQuiet(pdf ? "248 pages" : "EPUB") : "";
  return rpPanel(rpTabHd(pdf ? "pdf" : "book", tab, act), body, rpFoot("All reader settings"), "rp-novel");
};
// Comics: Reader (the page style, then direction and fit, then the page's own switches; the quiet label at the head
// says whether these apply to every title or only this one, and a click flips it) and View (the app's View popover:
// zoom and brightness, both also on the wheel, then background and filters).
const comicPanel = (tab = "reader", mode = "single") => {
  const body = tab === "view"
    ? rpSlider("Zoom", "100%", 100) + rpSlider("Brightness", "80%", 75) +
      rpGroup(
        rpRow("Background", `<span class="rp-bg">${[["black", "Black"], ["gray", "Gray"], ["white", "White"], ["auto", "Auto: follows the page edges"]].map(([k, t]) => `<i class="${k} ${k === "black" ? "on" : ""}" title="${t}"></i>`).join("")}</span>`) +
        rpTip(rpRow("Filter", rpSeg(["Off", "Gray", "Invert", "Sepia"], "Off")), "Tint the pages without touching the bars") +
        rpTip(rpSw("Custom tint", false), "Lay a color of your own over the pages")) +
      `<div class="rp-note">Ctrl + wheel zooms · Shift + wheel dims</div>`
    : rpTiles([["single", "Single"], ["double", "Double"], ["strip", "Strip"], ["fade", "Fade"]], mode, "", "data-mode") +
      rpGroup(
        (mode === "strip" ? "" : rpRow("Direction", rpSeg(["Left to right", "Right to left"], "Right to left"))) +
        rpRow("Fit", rpSeg(["Width", "Height", "Screen", "1:1"], "Width"))) +
      rpGroup(
        (mode === "double" ? rpTip(rpSw("Spread offset", true), "Shift pairs by one page so spreads line up") + rpTip(rpSw("Swap pages", false), "Put the right page on the left") : "") +
        (mode === "single" ? rpTip(rpSw("Split wide pages", true), "Show a two-page spread as two pages") : "") +
        (mode === "strip" ? rpTip(rpSw("Page gap", true), "A slim spacer between pages") + rpTip(rpRow("Side padding", rpNum("10%")), "Room on both sides of the column") : "") +
        rpTip(rpSw("Crop borders", false), "Trim the white or black edges of scans") +
        rpTip(rpSw("Optimize contrast", false), "Lift faint panels and low-contrast scans"));
  return rpPanel(rpTabHd("comic", tab, tab === "view" ? RP_RESET : rpScope(), `data-rmode="${mode}"`), body, rpFoot("All reader settings"), "rp-comic");
};
const comicOptions = (mode = "single") => comicPanel("reader", mode);
// a tab click rebuilds its own panel with that tab open
const RP_BUILD = { novel: (t) => novelPanel(t), book: (t) => bookPanel(t), pdf: (t) => bookPanel(t, true), comic: (t, el) => comicPanel(t, el.dataset.rmode) };

const READER_PANELS = {
  novel: novelPanel("text"),
  novelReading: novelPanel("reading"),
  novelVoice: novelPanel("voice"),
  options: comicPanel("reader"),
  view: comicPanel("view"),
  book: bookPanel("text"),
  bookLayout: bookPanel("layout"),
  bookReading: bookPanel("reading"),
  bookVoice: bookPanel("voice"),
  pdf: bookPanel("layout", true),
  more: `<div class="layer frost rmenu">
    ${[["pin", "Bookmark chapter"], ["downloads", "Download chapters…"], ["external", "Open in its own window"]].map(([i, t]) => `<div class="mi">${ico(i)}${t}</div>`).join("")}
    <div class="sep"></div>
    <div class="mi">${ico("info")}Title details</div>
  </div>`,
  chapters: chPanel(CH, "88 / 91", "3 unread"),
  novelChapters: chPanel(CH_N, "7 / 10", "4 unread"),
  contents: contentsPanel(),
  contentsPdf: contentsPanel(true),
};

// Chapter comments (2026-12-09): the source site's own discussion page for the chapter in view, in a sheet docked beside
// the page. The page inside is the site's document (a native view in the app), so the sheet only frames it: what it is and
// where it comes from, then the dock places, Reload and Close. Its inner edge drags to resize. The page column gives way.
const CM_DOCKS = [["right", "Dock right", "dockR"], ["left", "Dock left", "dockL"], ["bottom", "Dock at the bottom", "dockB"]];
const CM_HOST = "lamplight.example";
const cmPost = (name, hue, when, text, votes, reply = false) => `<div class="cs-c${reply ? " re" : ""}">
    <span class="cs-av" style="--h:${hue}">${name[0].toUpperCase()}</span>
    <div><div class="cs-who"><b>${name}</b><span>${when}</span></div><p>${text}</p><div class="cs-act"><span>&#9650; ${votes}</span><span>Reply</span><span>Share</span></div></div>
  </div>`;
// an invented site in its own dark style (the app asks the page for its dark scheme): not the app's look, on purpose
const CM_SITE = `<div class="cs">
  <div class="cs-hd"><b>128 comments</b><span>Newest &#9662;</span></div>
  <div class="cs-in">Join the discussion&#8230;</div>
  ${cmPost("mirelle", 20, "2 hours ago", "The ledger scene finally paid off. The lamps going out one by one across that last spread gave me chills.", 214)}
  ${cmPost("kestrel_09", 200, "1 hour ago", "Re-read 87 right after. The foreshadowing was there the whole time, in the margins of the register.", 38, true)}
  ${cmPost("quietpaper", 140, "3 hours ago", "Translator's note: the &#8220;ledger&#8221; here is the night watch's register, not an account book. Chapter 89 leans on it.", 96)}
  ${cmPost("Oren", 300, "5 hours ago", "Is it just me or did the keeper already know? Page 31, she isn't surprised at all.", 57)}
  ${cmPost("lumen", 80, "4 hours ago", "Page 31 is the keeper reading the ledger upside down. She knew.", 21, true)}
  ${cmPost("ash and ink", 250, "8 hours ago", "Best chapter since the bridge arc. The quiet ones always hit hardest.", 44)}
</div>`;
const commentsSheet = (state = "ready", dock = "right") => `<section class="cm" data-dock="${dock}" data-state="${state}" aria-label="Comments">
  <span class="cm-grip" title="Drag to resize"></span>
  <header class="cm-hd">
    <span class="cm-t">Comments</span><span class="cm-s">${state === "none" ? "Chapter 88" : CM_HOST}</span>
    <span class="cm-tools">
      <span class="cm-docks">${CM_DOCKS.map(([d, t, i]) => `<span class="ib sm${d === dock ? " on" : ""}" data-dock="${d}" title="${t}">${ico(i)}</span>`).join("")}</span>
      <span class="ib sm" data-cm="reload" title="Reload">${ico("refresh")}</span><span class="ib sm" data-cm="close" title="Close comments">${ico("x")}</span>
    </span>
  </header>
  <div class="cm-body">${
    state === "ready" ? `<div class="cm-web">${CM_SITE}</div>` :
    state === "loading" ? `<span class="cm-load"><i></i></span><p class="cm-msg">Loading comments&#8230;</p>` :
    state === "failed" ? `<p class="cm-msg">The comments page didn&#8217;t load.</p><span class="link acc cm-retry" data-cm="reload">Try again</span>` :
    `<p class="cm-msg">This chapter has no comments page.</p>`}</div>
</section>`;
// The comments button beside the page count opens the sheet docked where it was last; the reader keeps its page and scroll.
function wireComments(rd, initialDock, open = true) {
  // until dragged, the sheet takes 400px on a side (300 along the bottom), less in a small window; the page keeps at
  // least 440px across and 200px down, so it stays readable beside or above the sheet
  let dock = initialDock || "right", size = {}, sheet = null, timer;
  const btn = rd.querySelector('[data-p="comments"]');
  const clamp = (d, v) => d === "bottom" ? Math.max(180, Math.min(rd.clientHeight - 52 - 24 - 200, v)) : Math.max(300, Math.min(rd.clientWidth - 40 - 440, v));
  const want = (d) => size[d] ?? (d === "bottom" ? Math.min(300, Math.round(rd.clientHeight * 0.4)) : 400);
  const apply = () => {
    const v = sheet ? clamp(dock, want(dock)) : 0, room = v ? v + 24 + "px" : "0px";
    rd.style.setProperty("--cm-r", dock === "right" ? room : "0px");
    rd.style.setProperty("--cm-l", dock === "left" ? room : "0px");
    rd.style.setProperty("--cm-b", dock === "bottom" ? room : "0px");
    if (sheet) sheet.style.setProperty("--cm-size", v + "px");
    rd.classList.toggle("cm-open", !!sheet);
    if (btn) btn.classList.toggle("on", !!sheet);
  };
  const show = (state = "ready") => {
    const next = document.createRange().createContextualFragment(commentsSheet(state, dock)).firstElementChild;
    if (sheet) sheet.replaceWith(next); else rd.append(next);
    sheet = next; apply();
  };
  const load = () => { clearTimeout(timer); show("loading"); timer = setTimeout(() => sheet && show("ready"), 1400); };
  const close = () => { clearTimeout(timer); if (!sheet) return; const s = sheet; sheet = null; apply(); s.classList.add("out"); setTimeout(() => s.remove(), 160); };
  rd.addEventListener("click", (e) => {
    if (e.target.closest('[data-p="comments"]')) { if (sheet) close(); else load(); return; }
    if (!sheet || !sheet.contains(e.target)) return;
    const d = e.target.closest("[data-dock]:not(.cm)");
    if (d && d.dataset.dock !== dock) { dock = d.dataset.dock; show(sheet.dataset.state); return; }
    const a = e.target.closest("[data-cm]");
    if (a && a.dataset.cm === "reload") load();
    if (a && a.dataset.cm === "close") close();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && sheet) close(); });
  // the grip: drag along the axis the sheet docks on; the page column follows live
  rd.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest(".cm-grip");
    if (!grip || !sheet) return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add("drag");
    const box = rd.getBoundingClientRect(), z = box.width / rd.offsetWidth || 1;
    const move = (ev) => {
      const x = (ev.clientX - box.left) / z, y = (ev.clientY - box.top) / z;
      size[dock] = clamp(dock, dock === "right" ? rd.clientWidth - 16 - x : dock === "left" ? x - 16 : rd.clientHeight - 16 - y);
      apply();
    };
    const up = () => { grip.classList.remove("drag"); grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up);
  });
  addEventListener("resize", apply);
  if (open) { show("ready"); sheet.classList.add("still"); }
}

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
    // beside docked comments, the inspector keeps to the reading side (the site page would sit over it in the app)
    lay.style.right = "calc(16px + var(--cm-r, 0px))";
  }
};

// a chapter or contents list opens with the current row in view
// (snapped to a whole row, so the top of the list never shows half a row)
const nowInView = (root) => root.querySelectorAll(".layer.open .rp-list").forEach((l) => {
  const n = l.querySelector(".now"); if (!n) return;
  const want = n.offsetTop - l.clientHeight / 2 + n.offsetHeight / 2, row = [...l.children].find((r) => r.offsetTop >= want);
  l.scrollTop = row && want > 0 ? row.offsetTop - l.firstElementChild.offsetTop : 0;
});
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
    nowInView(rd);
    anchorPanel(current);
  };
  if (initial) { nowInView(rd); anchorPanel(initial); }
  // while reading: the bars fade after a still moment and come back with the mouse (not with a panel open or at a chapter end)
  let still;
  const calm = () => { if (!rd.querySelector(":scope > .layer.open, .end")) rd.classList.add("calm"); };
  const wake = () => { rd.classList.remove("calm"); clearTimeout(still); still = setTimeout(calm, 2800); };
  rd.addEventListener("mousemove", wake);
  if (!rd.classList.contains("calm")) wake();
  rd.addEventListener("click", (e) => {
    const btn = e.target.closest(".top [data-p]");
    if (btn) {
      const k = btn.dataset.p;
      mount(current === k ? "" : k);
      return;
    }
    const modeTile = e.target.closest("[data-mode]");
    if (modeTile && modeTile.closest(".rp")) {
      mount(current, comicPanel("reader", modeTile.dataset.mode));
      return;
    }
    // a panel's tabs rebuild it with that tab open; the style menu applies a saved style to the whole panel
    const tb = e.target.closest("[data-rtab]");
    if (tb) { const set = tb.closest("[data-rset]"); mount(current, RP_BUILD[set.dataset.rset](tb.dataset.rtab, set)); return; }
    const openMenu = rd.querySelector(".rp-menu");
    const pre = e.target.closest("[data-pre]");
    if (pre) {
      const [n, th, font, size] = RP_PRESETS.find((x) => x[0] === pre.dataset.pre), lay = pre.closest(".rp");
      lay.querySelector("[data-preset] .v").textContent = n;
      lay.querySelectorAll(".rp-th").forEach((x) => x.classList.toggle("on", x.dataset.rtheme === th));
      lay.querySelector(".rp-thline b").textContent = THEMES.find((t) => t[0] === th)[1];
      const f = lay.querySelector(".rp-type .rp-pick-btn"); f.querySelector(".v").textContent = font; f.style.fontFamily = font === "Inter" ? "var(--ui)" : font + ",serif";
      lay.querySelector(".rp-type .rp-num b").textContent = size;
      openMenu.remove(); return;
    }
    if (openMenu) { openMenu.remove(); return; }
    const pb = e.target.closest("[data-preset]");
    if (pb) { pb.closest(".rp-row").insertAdjacentHTML("beforeend", rpPresetMenu(pb.querySelector(".v").textContent)); return; }
    const as = e.target.closest("[data-autoscroll]");
    if (as) { const on = !as.classList.contains("run"); as.classList.toggle("run", on); as.innerHTML = ico(on ? "pause" : "play"); rd.querySelector("[data-as]").textContent = on ? "Scrolling" : "Space"; return; }
    const th = e.target.closest("[data-rtheme]");
    if (th) {
      th.parentElement.querySelectorAll(".rp-th").forEach((x) => x.classList.toggle("on", x === th));
      const named = th.closest(".rp-thset")?.querySelector(".rp-thline b"); if (named) named.textContent = th.title;
      return;
    }
    const tile = e.target.closest(".rp-tile[data-tile]");
    if (tile) { tile.parentElement.querySelectorAll(".rp-tile").forEach((x) => x.classList.toggle("on", x === tile)); return; }
    const sc = e.target.closest("[data-scope]");
    if (sc) { const one = !sc.classList.contains("on"); sc.classList.toggle("on", one); sc.textContent = one ? "This title" : "All titles"; return; }
    const bg = e.target.closest(".rp-bg > i");
    if (bg) { bg.parentElement.querySelectorAll("i").forEach((x) => x.classList.toggle("on", x === bg)); return; }
    const seg = e.target.closest(".rp-seg > span");
    if (seg) {
      if (seg.parentElement.children.length === 1) seg.classList.toggle("on");
      else seg.parentElement.querySelectorAll("span").forEach((x) => x.classList.toggle("on", x === seg));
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
  const sparkle = (k) => { const x = (8 + r() * 84).toFixed(1); let y = 6 + r() * 80; if (x < 40 && y < 40) y += 44; y = y.toFixed(1); // never over the top-left copy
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
function goTo(id, hash = "") {
  const m = location.href.match(/^(.*\/)[^/?#]*?(@\d+)?\.html/);
  if (m && location.protocol !== "about:") { location.href = `${m[1]}${id}${m[2] || ""}.html${hash}`; return true; }
  if (window.parent !== window) { parent.postMessage({ epGo: id }, "*"); return true; }
  return false;
}

// ---------- library view ----------
// viewBtn(): the one View button in the library toolbar. It shows the current layout and opens the View popover:
// layout, density, and two overlays. Changes apply to the wall behind it as you make them.
const VIEW = { grid: "Grid", compact: "Compact", list: "List" };
const viewBtn = () => `<span class="vw"><span class="ib" data-view title="View">${ico("grid")}</span></span>`;
// trk(attr, opts, cur): a segmented track whose thumb slides to the picked stop
const trk = (attr, opts, cur) => `<span class="trk" style="--n:${opts.length};--i:${Math.max(0, opts.indexOf(cur))}">${opts.map((o) => `<span data-${attr}="${o}" class="${o === cur ? "on" : ""}">${o}</span>`).join("")}</span>`;
// a drawn miniature of each layout, so the choice reads before the label
const PV = { grid: 8, compact: 18, list: 5 };
const vrow = (k, l, sub, on) => `<div class="vrow" data-t="${k}"><span>${l}${sub ? `<small>${sub}</small>` : ""}</span>${sw(on)}</div>`;
// how many per row (per screen in List): a thin rail with a dot per stop; drag, click, the wheel or the arrows move it
const nOpts = (st) => st.mode === "list" ? ["Auto", "8", "12", "16", "24"] : ["Auto", "4", "5", "6", "7", "8"];
const rng = (opts, cur) => { const i = Math.max(0, opts.indexOf(cur)); return `<div class="rng" data-rng data-o="${opts.join(",")}" tabindex="0" role="slider" aria-valuetext="${cur}" style="--n:${opts.length};--i:${i}"><i class="rf"></i>${opts.map((o, k) => `<i class="tk ${k <= i ? "on" : ""}" style="--k:${k}"></i>`).join("")}<i class="th"></i></div>`; };
// srng(opts, cur): the same rail as a settings control, its value read out at the right
const srng = (opts, cur) => `${rng(opts, cur)}<span class="rv">${cur}</span>`;
// rngTo(r, i): move a settings rail to stop i; false when it was already there
function rngTo(r, i) {
  const o = r.dataset.o.split(","); i = Math.max(0, Math.min(o.length - 1, i)); if (+r.style.getPropertyValue("--i") === i) return false;
  r.style.setProperty("--i", i); r.setAttribute("aria-valuetext", o[i]); r.querySelectorAll(".tk").forEach((t, n) => t.classList.toggle("on", n <= i));
  const v = r.parentNode.querySelector(".rv"); if (v) v.textContent = o[i]; return true;
}
// wireRngs: drag, click, wheel and arrows for the rails on a settings page (the View popover wires its own)
function wireRngs(root, done) {
  const pick = (t) => { const r = t.closest?.("[data-rng]"); return r && !r.closest(".vpop") ? r : null; }, at = (r) => +r.style.getPropertyValue("--i");
  const fromX = (r, x) => { const b = r.getBoundingClientRect(); return Math.round(((x - b.left) / b.width) * (r.dataset.o.split(",").length - 1)); };
  const go = (r, i) => rngTo(r, i) && done(r);
  root.addEventListener("pointerdown", (e) => { const r = pick(e.target); if (!r) return; e.preventDefault(); r.focus(); r.setPointerCapture(e.pointerId); go(r, fromX(r, e.clientX));
    r.onpointermove = (m) => go(r, fromX(r, m.clientX)); r.onpointerup = () => (r.onpointermove = null); });
  let acc = 0;
  root.addEventListener("wheel", (e) => { const r = pick(e.target); if (!r) return; e.preventDefault();
    acc += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; if (Math.abs(acc) < 40) return; go(r, at(r) + Math.sign(acc)); acc = 0; }, { passive: false });
  root.addEventListener("keydown", (e) => { const r = pick(e.target); if (!r) return; const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); go(r, e.key === "Home" ? 0 : 99); } else if (d) { e.preventDefault(); go(r, at(r) + d); } });
}
function viewPop(st) {
  const list = st.mode === "list", opts = nOpts(st);
  return `<div class="layer vpop" role="dialog" aria-label="View">
    <div class="vl">Layout</div>
    <span class="trk tall" style="--n:3;--i:${Object.keys(VIEW).indexOf(st.mode)}">${Object.entries(VIEW).map(([k, l]) => `<span data-m="${k}" class="${k === st.mode ? "on" : ""}">${ico(k)}${l}</span>`).join("")}</span>
    <div class="vl">${list ? "Items per screen" : "Items per row"}<em class="vv">${st.n}</em></div>
    ${rng(opts, st.n)}
    <div class="vsep"></div>
    ${vrow("prog", "Progress bars", "", st.prog)}
    ${vrow("outl", "Cover outlines", "", st.outl)}
  </div>`;
}
// morph(live, fresh): bring a rendered popover up to date in place, so thumbs and switches slide instead of popping
function morph(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b.cloneNode(true)); return; }
  if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; }
  if (a.nodeType !== 1) return;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  const ac = [...a.childNodes], bc = [...b.childNodes];
  bc.forEach((n, i) => (ac[i] ? morph(ac[i], n) : a.appendChild(n.cloneNode(true))));
  ac.slice(bc.length).forEach((n) => n.remove());
}
function showPop(host, sel, open, html) {
  const cur = host.querySelector(sel);
  if (!open) { cur?.remove(); return; }
  const t = document.createElement("template"); t.innerHTML = html.trim();
  cur ? morph(cur, t.content.firstElementChild) : host.append(t.content.firstElementChild);
}
// Library filters live behind the filter button, so the header keeps only the tabs, sort and view.
// A non-default filter marks the button with an accent dot; Reset appears only then.
const FILTERS = {
  Comics: { list: ["Source", [["All sources", 142, "layers"], ["Local", 18, "folder"], ["Harbor Comics", 64, 300], ["Ember Scans", 33, 25], ["Panelry", 27, 200]]],
    flags: [["dl", "Downloaded only", "Readable without a connection"], ["fresh", "Has new chapters", "Updated since you last read"]] },
  Books: { list: ["Format", [["All formats", 59, "layers"], ["EPUB", 31, 293], ["PDF", 12, 25], ["From sources", 16, "globe"]]],
    flags: [["dl", "Downloaded only", "Readable without a connection"]] },
};
const STATUS = ["All", "Unread", "Reading", "Read"];
const filterBtn = () => `<span class="fw"><span class="ib" data-filter title="Filter">${ico("filter")}</span></span>`;
// a source's mark: an icon for the umbrella rows, otherwise its initial on a faint tint of its hue
const fmark = (l, m) => typeof m === "string" ? `<i class="fm dot ring"></i>` : `<i class="fm dot" style="--h:${m}"></i>`;
function filterCount(f, st) {
  let n = f.list[1][st.pick][1] * { All: 1, Unread: 0.42, Reading: 0.24, Read: 0.34 }[st.status];
  if (st.dl) n *= 0.55; if (st.fresh) n *= 0.3; return Math.max(st.pick || st.status !== "All" || st.dl || st.fresh ? 1 : 0, Math.round(n));
}
function filterPop(kind, st) {
  const f = FILTERS[kind], [title, items] = f.list;
  const dirty = st.pick !== 0 || st.status !== "All" || f.flags.some(([k]) => st[k]);
  return `<div class="layer vpop fpop" role="dialog" aria-label="Filter">
    ${st.edit ? `<div class="vl fed">${ico("folder")}<span>What goes in <b>${st.edit}</b></span></div>` : ""}
    <div class="vl vh">${title}<em>${st.edit ? st.shown ?? 0 : filterCount(f, st)} shown</em>${dirty ? `<span class="r" data-reset>Reset</span>` : ""}</div>
    <div class="fl">${items.map(([l, n, m], i) => `<span data-p="${i}" class="${i === st.pick ? "on" : ""}">${fmark(l, m)}${l}<b>${n}</b></span>`).join("")}</div>
    <div class="vl">Status</div>
    ${trk("s", STATUS, st.status)}
    <div class="vsep"></div>
    ${f.flags.map(([k, l]) => vrow(k, l, "", st[k])).join("")}
  </div>`;
}
// open: show the popover; pick: preselect a list item (index) so the active state shows
function wireFilter(kind, open, pick = 0) {
  const fw = document.querySelector(".fw"), btn = fw.querySelector("[data-filter]"), f = FILTERS[kind];
  const blank = () => ({ pick: 0, status: "All", ...Object.fromEntries(f.flags.map(([k]) => [k, false])) });
  const st = { ...blank(), pick, open: !!open };
  // a new folder opens this menu on its rules ("libfilter:edit"); every change lays the wall out again ("libfilter")
  const apply = () => {
    const dirty = st.pick !== 0 || st.status !== "All" || f.flags.some(([k]) => st[k]);
    if (st.edit) document.dispatchEvent(new CustomEvent("libfilter", { detail: { ...st } }));
    btn.classList.toggle("on", st.open); btn.classList.toggle("act", dirty && !st.edit);
    showPop(fw, ".fpop", st.open, filterPop(kind, st));
    if (!st.open && st.edit) Object.assign(st, blank(), { edit: null, shown: null });
  };
  document.addEventListener("libfilter:edit", (e) => { Object.assign(st, blank(), { edit: e.detail, open: true }); apply(); });
  document.addEventListener("libfilter:shown", (e) => { st.shown = e.detail; const em = fw.querySelector(".fpop .vh em"); if (em) em.textContent = e.detail + " shown"; });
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
// wireFolders(kind): the Library sidebar's Recents and Shelves lay the wall out again. Tiles carry their facts as data
// (src, r read, t total, dl, nw new chapters, up update order, uw / hw when updated / last read, hs history order, sh shelf).
// A recent is automatic and about time: Updates keeps works with new chapters, newest first; History keeps works you have
// opened, last read first; one the user adds keeps what its rule matches, latest activity first. The wall goes into time
// order under day dividers (Today, Yesterday, This week, Earlier) and the sort label steps aside. A shelf is the user's own
// set: it only filters, in the wall's current order. Works that leave fade out, the rest glide and newcomers rise in.
// A second click on the open one, or the × beside the tabs, brings the whole library back. Each group shows 4 rows and
// then "N more"; rows reorder by dragging unless the group's lock is closed.
function wireFolders(kind) {
  const side = document.querySelector(".side"), grid = document.querySelector(".grid"), head = document.querySelector(".libhead .kind");
  if (!side || !grid || !head) return;
  const lib = head.closest(".libhead"), navs = [...side.querySelectorAll(".nav.shelf[data-sec]")];
  const tiles = [...grid.querySelectorAll(".tile")]; tiles.forEach((t, i) => (t.dataset.i = i));
  const SRC = FILTERS[kind].list[1].map((x) => x[0]);
  const ruleOf = (st) => (t) => { const d = t.dataset, r = +d.r, n = +d.t;
    if (st.pick && d.src !== SRC[st.pick]) return false;
    if (st.status === "Unread" && r > 0) return false; if (st.status === "Reading" && !(r > 0 && r < n)) return false; if (st.status === "Read" && r < n) return false;
    if (st.dl && !+d.dl) return false; if (st.fresh && !+d.nw) return false; return true; };
  const day = (w) => (!w ? "Earlier" : /min|h ago|^Today|^Now/.test(w) ? "Today" : /^Yesterday/.test(w) ? "Yesterday" : /days? ago/.test(w) ? "This week" : "Earlier");
  const byI = (a, b) => a.dataset.i - b.dataset.i, byHis = (a, b) => (+a.dataset.hs < 0) - (+b.dataset.hs < 0) || a.dataset.hs - b.dataset.hs || byI(a, b);
  // [keep, order, caption mode, when, how it is ordered]
  const BUILT = { Updates: [(t) => +t.dataset.nw > 0, (a, b) => a.dataset.up - b.dataset.up, "upd", (t) => t.dataset.uw, "newest first"],
    History: [(t) => +t.dataset.r > 0, byHis, "his", (t) => t.dataset.hw, "last read first"] };
  const rules = new Map();
  let cur = null, quiet = 0;
  // what is open names itself on the right, beside the tools (a recent takes the sort label's place)
  const sel = document.createElement("span"); sel.className = "fsel"; lib.querySelector(".tools").prepend(sel);
  // the timeline: tiles stay in one dense wall; a day rail runs above them, named at each day's first tile
  // re: the last tile of a row (its hairline stops at its edge); nr: a row where no day starts drops its rail
  const edges = () => {
    const rows = []; [...grid.children].filter((t) => t.classList.contains("tile") && !t.hidden).forEach((t) => {
      const r = rows[rows.length - 1]; if (r && r[0].offsetTop === t.offsetTop) r.push(t); else rows.push([t]); });
    rows.forEach((r) => { const lone = !r.some((t) => t.classList.contains("g0")); r.forEach((t, i) => { t.classList.toggle("re", i === r.length - 1); t.classList.toggle("nr", lone); }); });
  };
  new ResizeObserver(() => grid.classList.contains("tl") && edges()).observe(grid);
  document.addEventListener("libview", () => grid.classList.contains("tl") && edges());
  const lay = (keep, sort, mode, when) => {
    grid.querySelectorAll(".tip").forEach((t) => t.remove()); grid.querySelectorAll(".tile.hov").forEach((t) => t.classList.remove("hov"));
    const shown = tiles.filter((t) => !t.hidden), at = new Map(shown.map((t) => [t, t.getBoundingClientRect()]));
    const next = tiles.filter(keep).sort(sort), out = shown.filter((t) => !next.includes(t));
    const settle = () => {
      out.forEach((t) => t.getAnimations().forEach((a) => a.cancel())); grid.querySelectorAll(".dl").forEach((d) => d.remove());
      tiles.forEach((t) => (t.hidden = !next.includes(t))); grid.dataset.mode = mode; grid.classList.toggle("tl", !!when);
      [...next, ...tiles.filter((t) => !next.includes(t))].forEach((t) => grid.append(t));
      if (when) {
        const g = next.map((t) => day(when(t)));
        next.forEach((t, i) => { t.classList.toggle("g0", g[i] !== g[i - 1]); t.classList.toggle("ge", g[i] !== g[i + 1]);
          t.insertAdjacentHTML("afterbegin", `<span class="dl">${g[i] !== g[i - 1] ? `<b>${g[i]}</b>` : ""}</span>`); });
        edges(); grid.querySelectorAll(".dl").forEach((d) => d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 80, fill: "backwards" }));
      }
      let k = 0;
      next.forEach((t) => { const a = at.get(t), b = t.getBoundingClientRect();
        if (a) { const dx = a.left - b.left, dy = a.top - b.top; if (dx || dy) t.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }); }
        else t.animate([{ opacity: 0, transform: "translateY(12px) scale(0.97)" }, { opacity: 1, transform: "none" }], { duration: 340, delay: 60 + 22 * k++, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "backwards" }); });
    };
    if (out.length) { out.forEach((t) => t.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(0.96)" }], { duration: 160, easing: "ease-in", fill: "forwards" })); setTimeout(settle, 150); } else settle();
    return next.length;
  };
  const rowsOf = (nav) => [...nav.children].filter((x) => x.tagName === "A" && !x.classList.contains("more"));
  // 4 rows, then "N more" that unfolds the rest in place ("Show less" folds them back)
  const cap = (nav) => {
    const rows = rowsOf(nav), x = rows.length - 4; rows.forEach((r, i) => r.classList.toggle("over", i >= 4));
    let m = nav.querySelector(".more");
    if (x > 0 && !m) { nav.insertAdjacentHTML("beforeend", `<a class="more" data-more>${ico("caret")}<span></span></a>`); m = nav.querySelector(".more"); }
    if (x <= 0) { m?.remove(); nav.classList.remove("open"); return; }
    m.querySelector("span").textContent = m.title = nav.classList.contains("open") ? "Show less" : `${x} more`;
  };
  navs.forEach(cap);
  const mark = (a) => navs.forEach((nav) => rowsOf(nav).forEach((x) => x.classList.toggle("on", x === a)));
  const open = (a) => {
    const l = a?.dataset.f || a?.dataset.shelf;
    if (!a || l === cur) { cur = null; mark(null); sel.innerHTML = ""; lib.classList.remove("rec"); lay(() => true, byI, "", null); return; }
    cur = l; mark(a);
    if (a.classList.contains("over")) { a.parentElement.classList.add("open"); cap(a.parentElement); }
    if (a.dataset.f) {
      const [keep, sort, mode, when, how] = BUILT[l] || [ruleOf(rules.get(l)), byHis, "", (t) => t.dataset.hw, "latest first"];
      lib.classList.add("rec"); const n = lay(keep, sort, mode, when);
      sel.innerHTML = `<span>${a.querySelector("span").textContent}</span><em>${how}</em><i title="Show the whole library">${ico("x")}</i>`;
      return n;
    }
    lib.classList.remove("rec"); const n = lay((t) => t.dataset.sh === l, byI, "", null);
    sel.innerHTML = `<span>${a.querySelector("span").textContent}</span><em>${n} ${n === 1 ? "work" : "works"}</em><i title="Show the whole library">${ico("x")}</i>`;
    return n;
  };
  sel.addEventListener("click", (e) => { if (e.target.closest("i")) open(null); });
  // + in a group head: name it in place. A new recent then opens the Filter menu on its rule; a new shelf waits, empty
  const clean = (v) => v.replace(/[<>&"]/g, "").trim().slice(0, 40);
  const add = (nav) => {
    if (nav.querySelector(".naming")) return nav.querySelector(".naming input").focus();
    const rec = nav.dataset.sec === "rec";
    nav.insertAdjacentHTML("beforeend", `<a class="naming">${rec ? ico("filter") : `<b style="background:var(--ink-3)"></b>`}<span><input placeholder="${rec ? "Name the recent" : "Name the shelf"}" aria-label="Name" spellcheck="false"></span></a>`);
    const row = nav.lastElementChild, inp = row.querySelector("input"); nav.classList.add("open"); nav.append(...nav.querySelectorAll(".more")); inp.focus();
    const done = (keep) => {
      if (!row.isConnected) return; const v = clean(inp.value); row.remove(); cap(nav);
      if (!keep || !v || rowsOf(nav).some((x) => (x.dataset.f || x.dataset.shelf) === v)) return;
      const html = rec ? `<a data-f="${v}" class="born">${ico("filter")}<span>${v}</span><span class="n">${tiles.length}</span></a>`
        : `<a data-shelf="${v}" class="born"><b style="background:oklch(0.72 0.09 ${(v.length * 47) % 360})"></b><span>${v}</span><span class="n">0</span></a>`;
      const m = nav.querySelector(".more"); m ? m.insertAdjacentHTML("beforebegin", html) : nav.insertAdjacentHTML("beforeend", html); cap(nav);
      if (!rec) return;
      rules.set(v, { pick: 0, status: "All" }); open(rowsOf(nav).find((x) => x.dataset.f === v));
      document.dispatchEvent(new CustomEvent("libfilter:edit", { detail: v }));
      document.dispatchEvent(new CustomEvent("libfilter:shown", { detail: tiles.length }));
    };
    inp.addEventListener("keydown", (k) => { if (k.key === "Enter") done(true); if (k.key === "Escape") { k.stopPropagation(); done(false); } });
    inp.addEventListener("blur", () => setTimeout(() => done(!!clean(inp.value)), 0));
  };
  side.addEventListener("click", (e) => {
    const h = e.target.closest(".sec.sh"), nav = h && navs.find((n) => n.dataset.sec === h.dataset.sec);
    if (h && e.target.closest("[data-add]")) return add(nav);
    if (h && e.target.closest("[data-lock]")) {
      const lk = h.classList.toggle("locked"), i = h.querySelector("[data-lock]");
      nav.classList.toggle("locked", lk); i.innerHTML = ico(lk ? "lock" : "unlock"); i.title = lk ? "Unlock the order" : "Lock the order"; return;
    }
    if (Date.now() < quiet) return;
    const m = e.target.closest(".nav.shelf .more"); if (m) { m.parentElement.classList.toggle("open"); return cap(m.parentElement); }
    const a = e.target.closest(".nav.shelf a[data-f], .nav.shelf a[data-shelf]"); if (a) open(a);
  });
  // drag to reorder: the row lifts and follows the pointer, its neighbours glide out of the way
  let d = null;
  side.addEventListener("pointerdown", (e) => {
    const a = e.target.closest(".nav.shelf > a"); if (!a || e.button || a.matches(".more, .naming") || a.parentElement.classList.contains("locked")) return;
    const r = a.getBoundingClientRect(); d = { a, nav: a.parentElement, y0: e.clientY, off: e.clientY - r.top, k: r.top - a.offsetTop, on: false };
  });
  addEventListener("pointermove", (e) => {
    if (!d) return;
    if (!d.on) { if (Math.abs(e.clientY - d.y0) < 5) return; d.on = true; d.a.classList.add("drag"); d.nav.classList.add("dragging"); d.a.querySelector(".fly")?.remove(); }
    const top = e.clientY - d.off, others = rowsOf(d.nav).filter((x) => x !== d.a && (d.nav.classList.contains("open") || !x.classList.contains("over")));
    const idx = others.filter((x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2 < top + d.a.offsetHeight / 2; }).length;
    const now = others.filter((x) => x.compareDocumentPosition(d.a) & Node.DOCUMENT_POSITION_FOLLOWING).length;
    if (idx !== now) {
      const at = new Map(others.map((x) => [x, x.getBoundingClientRect().top]));
      others[idx] ? others[idx].before(d.a) : others[others.length - 1].after(d.a);
      others.forEach((x) => { const dy = at.get(x) - x.getBoundingClientRect().top; if (dy) x.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }); });
    }
    d.a.style.transform = `translateY(${top - (d.a.offsetTop + d.k)}px)`;
  });
  addEventListener("pointerup", () => {
    if (!d) return; const { a, nav, on } = d; d = null; if (!on) return;
    quiet = Date.now() + 80;
    a.animate([{ transform: a.style.transform }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    a.style.transform = ""; a.classList.remove("drag"); nav.classList.remove("dragging"); cap(nav);
  });
  // the Filter menu editing a new recent: its choices become the rule, the wall follows
  document.addEventListener("libfilter", (e) => {
    const st = e.detail, a = [...side.querySelectorAll("a[data-f]")].find((x) => x.dataset.f === st.edit); if (!a) return;
    rules.set(st.edit, { pick: st.pick, status: st.status, dl: st.dl, fresh: st.fresh });
    cur = null; const n = open(a); a.querySelector(".n").textContent = n;
    document.dispatchEvent(new CustomEvent("libfilter:shown", { detail: n }));
  });
  const want = /^(folder|shelf):(.+)$/.exec(window.READER_OPEN || "");
  if (want) setTimeout(() => open(side.querySelector(`[data-f="${want[2]}"], [data-shelf="${want[2]}"]`)), 0);
}
// sortBtn(): the sort order as a text button in the toolbar. It opens the same quiet layer as View and Filter:
// what to sort by (the current one checked), then which way. The wall reorders behind it, tiles gliding to their places.
const SORTS = { "Recently read": ["Newest first", "Oldest first"], "Recently added": ["Newest first", "Oldest first"], Title: ["A to Z", "Z to A"],
  "Unread chapters": ["Most first", "Fewest first"], "Last updated": ["Newest first", "Oldest first"] };
const sortBtn = () => `<span class="so"><span class="sortlbl" data-sort title="Sort">Recently read${ico("caret")}</span></span>`;
const sortPop = (st) => `<div class="layer vpop spop" role="dialog" aria-label="Sort">
    <div class="vl">Sort by</div>
    <div class="ol">${Object.keys(SORTS).map((k) => `<span data-k="${k}" class="${k === st.k ? "on" : ""}">${k}${k === st.k ? ico("check") : ""}</span>`).join("")}</div>
    <div class="vsep"></div>
    <div class="vl">Order</div>
    ${trk("o", SORTS[st.k], SORTS[st.k][st.rev ? 1 : 0])}
  </div>`;
function wireSort(open) {
  const so = document.querySelector(".so"), btn = so.querySelector("[data-sort]"), grid = document.querySelector(".grid");
  const st = { k: "Recently read", rev: false, open: !!open };
  const tiles = [...grid.children]; tiles.forEach((t, i) => (t.dataset.i = i));
  const n = tiles.length, un = (t) => +(t.querySelector(".un")?.textContent || 0), ti = (t) => t.querySelector(".t")?.textContent || "";
  const KEY = { "Recently read": (a, b) => a.dataset.i - b.dataset.i, "Recently added": (a, b) => (a.dataset.i * 7) % n - (b.dataset.i * 7) % n,
    Title: (a, b) => ti(a).localeCompare(ti(b)), "Unread chapters": (a, b) => un(b) - un(a), "Last updated": (a, b) => (a.dataset.i * 5 + 3) % n - (b.dataset.i * 5 + 3) % n };
  const order = () => {
    grid.querySelectorAll(".tip").forEach((t) => t.remove()); grid.querySelectorAll(".tile.hov").forEach((t) => t.classList.remove("hov"));
    const cur = [...grid.children], at = new Map(cur.map((t) => [t, t.getBoundingClientRect()]));
    const next = [...cur].sort(KEY[st.k]); if (st.rev) next.reverse();
    next.forEach((t) => grid.append(t));
    next.forEach((t) => { const a = at.get(t), b = t.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (dx || dy) t.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 360, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }); });
  };
  const apply = () => { btn.firstChild.textContent = st.k; btn.classList.toggle("on", st.open); showPop(so, ".spop", st.open, sortPop(st)); };
  so.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-sort]")) st.open = !st.open;
    else if (t.closest("[data-k]")) { const k = t.closest("[data-k]").dataset.k; if (k === st.k) return; st.k = k; st.rev = false; order(); }
    else if (t.closest("[data-o]")) { const r = t.closest("[data-o]").dataset.o === SORTS[st.k][1]; if (r === st.rev) return; st.rev = r; order(); }
    else return;
    apply();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && st.open) { st.open = false; apply(); } });
  document.addEventListener("pointerdown", (e) => { if (st.open && !so.contains(e.target)) { st.open = false; apply(); } });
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
    showPop(vw, ".vpop", st.open, viewPop(st)); document.dispatchEvent(new Event("libview"));
  };
  vw.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-view]")) st.open = !st.open;
    else if (t.closest("[data-m]")) { const m = t.closest("[data-m]").dataset.m; if (m !== st.mode) { st.mode = m; st.n = "Auto"; } }
    else if (t.closest("[data-t]")) { const k = t.closest("[data-t]").dataset.t; st[k] = !st[k]; }
    else return;
    apply();
  });
  // the per-row rail: each change applies to the wall at once
  const setN = (i) => { const o = nOpts(st), v = o[Math.max(0, Math.min(o.length - 1, i))]; if (v !== st.n) { st.n = v; apply(); } };
  const at = () => nOpts(st).indexOf(st.n), fromX = (r, x) => { const b = r.getBoundingClientRect(); return Math.round(((x - b.left) / b.width) * (nOpts(st).length - 1)); };
  vw.addEventListener("pointerdown", (e) => { const r = e.target.closest("[data-rng]"); if (!r) return; e.preventDefault(); r.focus(); r.setPointerCapture(e.pointerId); setN(fromX(r, e.clientX));
    r.onpointermove = (m) => setN(fromX(r, m.clientX)); r.onpointerup = () => (r.onpointermove = null); });
  let acc = 0;
  vw.addEventListener("wheel", (e) => { const r = e.target.closest("[data-rng], .vl:has(.vv)"); if (!r) return; e.preventDefault();
    acc += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; if (Math.abs(acc) < 40) return; setN(at() + Math.sign(acc)); acc = 0; }, { passive: false });
  vw.addEventListener("keydown", (e) => { if (!e.target.closest("[data-rng]")) return; const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); setN(e.key === "Home" ? 0 : 99); } else if (d) { e.preventDefault(); setN(at() + d); } });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && st.open) { st.open = false; apply(); } });
  document.addEventListener("pointerdown", (e) => { if (st.open && !vw.contains(e.target)) { st.open = false; apply(); } });
  apply();
}

// ---------- library refresh ----------
// Checking for new chapters by hand. The refresh button at the left of the library toolbar (or Ctrl R) opens Refresh
// library: which kinds to check and what each covers. Refresh closes it and the button turns into the run itself,
// "Checking 96 of 142" with a stop ×, while the sidebar's Updates recent carries a hairline. At the end the line says
// what arrived ("12 new chapters", or "3 couldn't be checked" that opens Activity) and settles back to the icon.
// "Don't ask again" makes the button and Ctrl R start right away.
const rkind = (on, t, n, up, skip) => `<div class="rk" data-n="${n}" data-k="${t}"><i class="chk ${on ? "on" : ""}">${on ? ico("check") : ""}</i>${t}<span class="n">${n} works</span></div>
  <div class="cats"><div><b>Updated</b><span>${up.join(" · ")}</span></div><div><b>Skipped</b><span class="sk">${skip.join(" · ")}</span></div></div>`;
const dlgRefresh = (cls = "") => `<div class="layer dlg s refresh ${cls}" data-rdlg role="dialog" aria-label="Refresh library">
    <h2>Refresh library</h2>
    <p class="lede">Look for new chapters · <span data-total>108 works</span></p>
    <div style="margin-top:16px">
      ${rkind(1, "Comics", 108, ["Reading", "Plan to read", "Weekly", "On hold", "Rereads"], ["Completed"])}
      ${rkind(0, "Books", 31, ["Reading", "Next up", "Web novels"], ["Finished"])}
    </div>
    <p class="rule">Ongoing works only. Categories and rules are set in <span class="link">Settings · Library</span>.</p>
    <div class="noask" data-noask><i class="chk"></i>Don't ask again</div>
    <p class="noask-note">From now on, Refresh and Ctrl R update <span data-which>Comics</span> right away. Ask again from Settings · Library.</p>
    <div class="foot"><span class="btn ghost" data-rcancel>Cancel<span class="k">Esc</span></span><span class="btn primary" data-rgo>Refresh<span class="k">Enter</span></span></div>
  </div>`;
// the dialog's checks, wherever it is shown
document.addEventListener("click", (e) => {
  const d = e.target.closest("[data-rdlg]"); if (!d) return;
  const box = (el, on) => { const c = el.querySelector(".chk"); c.classList.toggle("on", on); c.innerHTML = on ? ico("check") : ""; };
  const k = e.target.closest(".rk");
  if (k) {
    box(k, !k.querySelector(".chk.on"));
    const on = [...d.querySelectorAll(".rk")].filter((c) => c.querySelector(".chk.on")), n = on.reduce((s, c) => s + +c.dataset.n, 0);
    d.querySelector("[data-total]").textContent = n ? `${n} works` : "nothing chosen";
    d.querySelector("[data-which]").textContent = on.map((c) => c.dataset.k).join(" and ") || "nothing";
    d.querySelector("[data-rgo]").classList.toggle("off", !n);
  }
  const na = e.target.closest("[data-noask]");
  if (na) { const on = !d.classList.contains("quiet"); d.classList.toggle("quiet", on); box(na, on); }
});
// idle it reads as icon and name, the same shape as the running "Checking 96 of 142" and the result that replace it
const refreshBtn = () => `<span class="rw"><span class="rbtn" data-rbtn title="Check for new chapters (Ctrl R)">${ico("recheck")}<span>Refresh library</span></span></span>`;
// open: "dialog" shows Refresh library; "run" starts mid-run (at 96 of 142)
function wireRefresh(open) {
  const rw = document.querySelector(".rw"), app = document.querySelector(".app"), upd = document.querySelector('.views [data-f="Updates"]');
  const st = { run: null, w: 0 };
  const close = () => app.querySelectorAll(".rscrim, [data-rdlg]").forEach((x) => x.remove());
  const show = () => { app.insertAdjacentHTML("beforeend", `<div class="scrim rscrim"></div>${dlgRefresh("mid")}`); };
  const bar = (p) => { if (!upd) return; let h = upd.querySelector(".hl"); upd.classList.toggle("busy", p != null); if (p == null) { h?.remove(); return; }
    if (!h) { upd.insertAdjacentHTML("beforeend", `<span class="hl"><i></i></span>`); h = upd.querySelector(".hl"); } h.firstChild.style.width = p + "%"; };
  // swap(html): the old state lifts out, the new one rises in, and the slot's width eases between them
  const swap = (html) => {
    const old = [...rw.children].filter((x) => !x.classList.contains("out")), w0 = rw.offsetWidth;
    old.forEach((x) => { x.classList.remove("in"); x.classList.add("out"); setTimeout(() => x.remove(), 200); });
    rw.insertAdjacentHTML("beforeend", html); const nu = rw.lastElementChild; nu.classList.add("in");
    const w1 = nu.offsetWidth; rw.style.width = w0 + "px"; rw.offsetWidth; rw.style.width = w1 + "px";
    clearTimeout(st.w); st.w = setTimeout(() => { rw.style.width = ""; }, 280);
  };
  const idle = () => { swap(`<span class="rbtn" data-rbtn title="Check for new chapters (Ctrl R)">${ico("recheck")}<span>Refresh library</span></span>`); bar(null); };
  const run = (from = 0, total = 142) => {
    clearInterval(st.run); let i = from;
    // the count ticks in place; only the first paint swaps the slot over
    const paint = () => { const b = rw.querySelector(".rrun:not(.out) b"); if (b) b.textContent = i;
      else swap(`<span class="rrun" title="Checking for new chapters">${ico("recheck")}<span>Checking <b>${i}</b> of ${total}</span><i class="x" data-rstop title="Stop">${ico("x")}</i></span>`);
      bar(Math.round(i / total * 100)); };
    paint();
    st.run = setInterval(() => { i = Math.min(total, i + 1 + (i % 3 === 0)); if (i < total) { paint(); return; }
      clearInterval(st.run); bar(null);
      // what arrived: new chapters in accent, the works that could not be checked as a link to Activity
      swap(`<span class="rdone"><span class="nw">12 new chapters</span><span class="sep">·</span><span class="link">3 couldn't be checked</span></span>`);
      if (upd) { const n = upd.querySelector(".n"); if (n) n.textContent = "9"; }
      setTimeout(idle, 6000); }, 260);
  };
  rw.addEventListener("click", (e) => {
    if (e.target.closest("[data-rstop]")) { clearInterval(st.run); swap(`<span class="rdone"><span>Stopped</span></span>`); bar(null); setTimeout(idle, 2400); return; }
    if (e.target.closest("[data-rbtn]")) show();
  });
  app.addEventListener("click", (e) => {
    if (e.target.closest("[data-rcancel]") || e.target.classList.contains("rscrim")) close();
    else if (e.target.closest("[data-rgo]:not(.off)")) { close(); run(); }
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && app.querySelector("[data-rdlg]")) close();
    else if (e.key === "Enter" && app.querySelector("[data-rdlg]")) { close(); run(); }
    else if (e.key.toLowerCase() === "r" && e.ctrlKey) { e.preventDefault(); if (!app.querySelector("[data-rdlg]") && !rw.querySelector(".rrun")) show(); }
  });
  if (open === "dialog") show(); else if (open === "run") run(96);
}

// ---------- Activity (the bell) ----------
// The bell opens Activity: a titled layer anchored under it, revealed from the bell's corner, over whatever screen is open.
// Mirrors the app's RecentActivity: tabs All · Updates · History · System (one pill glides between them); per-tab Clear
// with a second-click confirm; a source that failed an update with its ways out; reading by day; system events.
// ---------- Activity panel (the bell) ----------
// Calm titled layer anchored under the title bar bell: underline tabs (All, Updates, History, System),
// one 28px alignment column (clean 28x42 covers or bare 16px semantic glyphs — no circles, no corner badges,
// no redundant "New chapters" copy, no footer filler). Failed sources sit behind a 2px rose left ribbon.
// Motion (all <= 240ms): corner reveal, staggered rows, gliding tab underline, directional list slide,
// height morph, dismiss collapse, Retry -> mint confirmation -> arriving work, Clear cascade.
const ACT = {
  // [book, new chapters, when, source, unseen, arriving]
  upd: [[B.kingdom, 28, "12 min", "Harbor Comics", 1], [B.night, 2, "1 h", "Panelry", 1], [B.ash, 1, "3 h", "Panelry"]],
  issue: { n: 3, src: "Ember Scans", why: "Cloudflare check", works: "Veil of Lanterns +2", when: "1 h", fresh: 1 },
  // [book, what was read, day, when]
  hist: [[B.lantern, "Chapters 86–88", "Today", "40 min"], [B.night, "Chapter 41", "Today", "2 h"],
    [B.salt, "Chapter 12", "Yesterday", "22:10"], [B.heron, "Part Two, 4", "Yesterday", "08:35"],
    [B.coral, "Chapters 17–19", "Monday", "21:40"]],
  // [kind, glyph, title, detail, when, unseen]
  sys: [["success", "phone", "Synced with Pixel 8", "14 progress changes", "20 min", 1], ["download", "downloads", "Downloads finished", "5 chapters · Kingdom of Small Hours", "1 h"],
    ["info", "puzzle", "2 extensions can update", "Ember Scans, Panelry", "Yesterday"], ["success", "check", "Background sync is on", "Checks every 12 hours", "Monday"]],
};
const ACT_TABS = [["all", "All"], ["updates", "Updates"], ["history", "History"], ["system", "System"]];
const ACT_TINT = { success: "mint", error: "rose", info: "accent", download: "ink-2" };
const ACT_EMPTY = {
  all: ["bell", "You're all caught up.", "New chapters and sync events appear here."],
  updates: ["sparkle", "No new chapters.", "Library checks run every 12 hours."],
  history: ["book", "No reading history yet.", "Chapters you read appear here."],
  system: ["info", "No system events.", "Sync, downloads and extensions report here."],
};
const actCount = (t) => t === "updates" ? ACT.upd.length + (ACT.issue ? 1 : 0) : t === "history" ? ACT.hist.length : t === "system" ? ACT.sys.length : actCount("updates") + actCount("history") + actCount("system");
const actFresh = () => ACT.upd.filter((u) => u[4]).length + (ACT.issue && ACT.issue.fresh ? 1 : 0) + ACT.sys.filter((s) => s[5]).length;
const actSeen = () => { ACT.upd.forEach((u) => { u[4] = 0; u[5] = 0; }); if (ACT.issue) ACT.issue.fresh = 0; ACT.sys.forEach((s) => { s[5] = 0; }); };
const actX = (k) => `<span class="ib sm ax" data-adis="${k}" role="button" title="Dismiss">${ico("x")}</span>`;
const actGlyph = (ic, c, cls = "") => `<span class="glyph ${cls}" style="--c:var(--${c})">${ico(ic)}</span>`;
const actEmpty = (t) => { const [ic, a, b] = ACT_EMPTY[t]; return `<div class="aempty"><span class="eic">${ico(ic)}</span><b>${a}</b><span>${b}</span></div>`; };
const actRow = ({ cls = "", lead = "", name, nw = "", when = "", k = "", resume = false, m, extra = "", fresh, attrs = "" }) =>
  `<div class="ev${cls ? " " + cls : ""}" data-arow${attrs}>${lead}<div class="tx"><div class="t"><span class="nm">${name}</span>${nw}<span class="rt">${fresh ? '<span class="udot"></span>' : ""}<span class="when">${when}</span>${k ? actX(k) : ""}${resume ? '<span class="res">Resume</span>' : ""}</span></div><div class="m">${m}</div>${extra}</div></div>`;
function actUpdates(hov) {
  const I = ACT.issue;
  const iss = I ? actRow({
    cls: "issue", fresh: I.fresh,
    name: I.src, nw: `<span class="iss-tag">${I.n} failed</span>`, when: I.when, k: "issue:0",
    m: `${I.why} · ${I.works}`,
    extra: `<div class="acts"><span class="link acc">Start FlareSolverr</span><span class="link" data-aretry role="button">Retry</span><span class="link">Open source</span></div>`,
  }) : "";
  const ups = ACT.upd.map(([b, n, w, src, f, arr], i) => actRow({
    cls: [hov && i === 0 ? "hov" : "", arr ? "arrive" : ""].join(" ").trim(),
    fresh: f, lead: cover(b), name: b[0], nw: `<span class="new">+${n}</span>`, when: w, k: "upd:" + i, m: src,
  })).join("");
  return iss + ups || actEmpty("updates");
}
function actHistory(byDay, n = 99) {
  if (!ACT.hist.length) return actEmpty("history");
  let day = "";
  return ACT.hist.slice(0, n).map(([b, ch, d, w]) => (byDay && d !== day ? `<div class="day">${(day = d)}</div>` : "") +
    actRow({ cls: "hs", lead: cover(b), name: b[0], when: byDay || d === "Today" ? w : d, resume: true, m: ch, attrs: ' title="Resume"' })).join("");
}
function actSystem() {
  if (!ACT.sys.length) return actEmpty("system");
  return ACT.sys.map(([kd, ic, t, m, w, f], i) => actRow({ fresh: f, lead: actGlyph(ic, ACT_TINT[kd]), name: t, when: w, k: "sys:" + i, m })).join("");
}
function actList(tab, hov) {
  if (tab === "updates") return actUpdates(hov);
  if (tab === "history") return actHistory(true);
  if (tab === "system") return actSystem();
  if (!actCount("all")) return actEmpty("all");
  const sec = (l, k, html, r = "") => actCount(k) ? `<div class="asec">${l}${r}</div>${html}` : "";
  return sec("Updates", "updates", actUpdates(hov))
    + sec("History", "history", actHistory(false, 3), ACT.hist.length > 3 ? `<span class="link" data-atab="history" role="button">See all ${ACT.hist.length}</span>` : "")
    + sec("System", "system", actSystem());
}
const actTabs = (tab) => ACT_TABS.map(([k, l]) => `<span class="${k === tab ? "on" : ""}" data-atab="${k}" role="tab" aria-selected="${k === tab}">${l}</span>`).join("");
function actPanel(tab = "all", cls = "", hov = false) {
  const f = actFresh();
  return `<div class="layer titled actp ${cls}" role="dialog" aria-label="Activity" data-tab="${tab}">
    <div class="wh"><b>Activity</b><em class="nw${f ? "" : " off"}">${f} new</em><span class="r${actCount(tab) ? "" : " off"}" data-aclr role="button"><span>Clear</span></span></div>
    <div class="atabs" role="tablist" aria-label="Notification filters">${actTabs(tab)}<i class="bar"></i></div>
    <div class="alist"><div class="ai${/\bact\b/.test(cls) ? " stag" : ""}">${actList(tab, hov)}</div></div>
  </div>`;
}
const actMore = (l) => requestAnimationFrame(() => l.classList.toggle("more", l.clientHeight > 0 && l.scrollTop + l.clientHeight < l.scrollHeight - 2));
const actStag = (ai) => [...ai.children].forEach((c, i) => c.style.setProperty("--i", Math.min(i, 5)));
function actBar(p) {
  const on = p.querySelector(".atabs .on"), bar = p.querySelector(".atabs .bar"); if (!on || !bar) return;
  bar.style.width = on.offsetWidth + "px"; bar.style.transform = `translateX(${on.offsetLeft}px)`;
}
function actInit(p) {
  actBar(p); requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add("ready")));
  if (document.fonts) document.fonts.ready.then(() => actBar(p));
  actStag(p.querySelector(".ai")); actMore(p.querySelector(".alist"));
}
const actClr = (c, anim) => { clearTimeout(c._t); c.classList.remove("bad"); c.innerHTML = `<span${anim ? ' class="atx"' : ""}>Clear</span>`; };
function actPaint(p, { dir = 0, stag = true } = {}) {
  const tab = p.dataset.tab, l = p.querySelector(".alist"), h0 = p.offsetHeight;
  p.querySelectorAll(".atabs [data-atab]").forEach((s) => { const on = s.dataset.atab === tab; s.classList.toggle("on", on); s.setAttribute("aria-selected", on); });
  actBar(p);
  const c = p.querySelector("[data-aclr]"); if (c.classList.contains("bad")) actClr(c); c.classList.toggle("off", !actCount(tab));
  const f = actFresh(), nw = p.querySelector(".nw"); if (f) nw.textContent = f + " new"; nw.classList.toggle("off", !f);
  l.innerHTML = `<div class="ai${stag ? " stag" : ""}"${dir ? ` style="--dx:${dir * 10}px;--dy:0px"` : ""}>${actList(tab)}</div>`;
  if (dir) l.scrollTop = 0;
  actStag(l.firstChild); actMore(l);
  p.classList.remove("morph"); p.style.height = "";
  const h1 = p.offsetHeight; if (Math.abs(h1 - h0) < 2) return;
  p.style.height = h0 + "px"; p.offsetHeight; p.classList.add("morph"); p.style.height = h1 + "px";
  clearTimeout(p._mt); p._mt = setTimeout(() => { p.classList.remove("morph"); p.style.height = ""; actMore(l); }, 210);
}
const actAll = (o) => document.querySelectorAll(".actp:not(.bye)").forEach((p) => actPaint(p, o));
function actSetTab(p, t) {
  if (!t || t === p.dataset.tab) return;
  const ks = ACT_TABS.map((x) => x[0]), dir = ks.indexOf(t) > ks.indexOf(p.dataset.tab) ? 1 : -1;
  p.dataset.tab = t; actPaint(p, { dir });
}
function wireActivityPanels() {
  if (window.__actWired) return; window.__actWired = true;
  document.querySelectorAll(".actp").forEach(actInit);
  document.addEventListener("scroll", (e) => { if (e.target.classList?.contains("alist")) actMore(e.target); }, true);
  document.addEventListener("click", (e) => {
    const p = e.target.closest(".actp"); if (!p || p.classList.contains("bye")) return;
    const tb = e.target.closest("[data-atab]");
    if (tb) { actSetTab(p, tb.dataset.atab); return; }
    const d = e.target.closest("[data-adis]");
    if (d) {
      const [k, i] = d.dataset.adis.split(":"), row = d.closest(".ev"); if (row.classList.contains("gone")) return;
      row.style.setProperty("--h", row.offsetHeight + "px"); row.classList.add("gone");
      setTimeout(() => { if (k === "issue") ACT.issue = null; else ACT[k].splice(+i, 1); actAll({ stag: false }); }, 190);
      return;
    }
    const rb = e.target.closest("[data-aretry]");
    if (rb && ACT.issue) {
      const row = rb.closest(".ev"), acts = row.querySelector(".acts"), src = ACT.issue.src;
      acts.innerHTML = `<span class="retry"><span class="spin"></span>Retrying ${src}…</span>`;
      setTimeout(() => {
        if (!row.isConnected) return;
        row.classList.add("fixed");
        const udot = row.querySelector(".udot"); if (udot) udot.remove();
        const tag = row.querySelector(".iss-tag"); if (tag) tag.innerHTML = `<span class="atx">Back online</span>`;
        row.querySelector(".m").innerHTML = `<span class="atx">Veil of Lanterns has 4 new chapters</span>`;
        row.querySelector(".when").textContent = "Now";
        acts.style.height = acts.offsetHeight + "px"; acts.offsetHeight; acts.classList.add("shut");
        setTimeout(() => { ACT.issue = null; ACT.upd.unshift([B.veil, 4, "Now", src, 1, 1]); actAll({ stag: false }); ACT.upd[0][5] = 0; }, 1200);
      }, 1300);
      return;
    }
    const c = e.target.closest("[data-aclr]:not(.off)");
    if (c) {
      if (!c.classList.contains("bad")) { c.classList.add("bad"); c.innerHTML = `<span class="atx">Confirm clear</span>`; clearTimeout(c._t); c._t = setTimeout(() => actClr(c, true), 3000); return; }
      clearTimeout(c._t); c.classList.add("off");
      [...p.querySelector(".ai").children].forEach((x, i) => { x.style.setProperty("--i", Math.min(i, 5)); x.classList.add("fade"); });
      const t = p.dataset.tab;
      setTimeout(() => {
        if (t === "all" || t === "updates") { ACT.upd = []; ACT.issue = null; }
        if (t === "all" || t === "history") ACT.hist = [];
        if (t === "all" || t === "system") ACT.sys = [];
        actAll();
      }, 200);
    }
  });
}
// wireActivity(): the bell toggles the floating panel
function wireActivity() {
  const app = document.querySelector(".app"), bell = app && app.querySelector("[data-bell]"); if (!bell) return;
  wireActivityPanels();
  const cur = () => app.querySelector(".actp.act:not(.bye)");
  const close = () => {
    const p = cur(); if (!p) return;
    bell.classList.remove("on"); bell.setAttribute("aria-expanded", "false");
    p.classList.add("bye"); actSeen(); setTimeout(() => p.remove(), 140);
  };
  const open = (tab = "all") => {
    if (cur()) return;
    app.insertAdjacentHTML("beforeend", actPanel(tab, "act"));
    const p = cur(), a = app.getBoundingClientRect(), r = bell.getBoundingClientRect();
    p.style.right = Math.max(8, a.right - r.right - 6) + "px"; actInit(p);
    bell.classList.add("on"); bell.setAttribute("aria-expanded", "true");
    const pip = bell.querySelector(".pip");
    if (pip) { pip.classList.add("out"); setTimeout(() => pip.remove(), 160); bell.classList.add("ding"); setTimeout(() => bell.classList.remove("ding"), 260); }
  };
  bell.addEventListener("click", () => cur() ? close() : open());
  // "3 couldn't be checked" after a library refresh opens Activity on Updates
  app.addEventListener("click", (e) => { if (e.target.closest(".rdone .link")) { e.stopPropagation(); close(); setTimeout(() => open("updates"), 150); } });
  document.addEventListener("mousedown", (e) => { if (!e.target.closest(".actp.act, [data-bell]")) close(); });
  addEventListener("keydown", (e) => {
    const p = cur(); if (!p) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const ks = ACT_TABS.map((x) => x[0]), i = ks.indexOf(p.dataset.tab) + (e.key === "ArrowRight" ? 1 : -1);
      actSetTab(p, ks[i]);
    }
  });
  const o = String(window.READER_OPEN || "");
  if (o.startsWith("activity")) open(o.split(":")[1] || "all");
}

// ---------- theme preview ----------
// Appearance's Preview button opens the real app in another theme without switching to it ("theme-preview.html#Forest";
// the variant's READER_OPEN "theme:Midnight" is the default). A title bar notice names the theme, steps to the previous
// or next one, keeps it (Enter) or goes back (Esc). [kind, hue, chroma, accent]: layers, ink and window surface follow.
const PREVIEW_THEMES = {
  Nocturne: ["dark", 287, 0.016, "oklch(0.80 0.105 293)"], Dark: ["dark", 285, 0.003, "oklch(0.74 0.08 293)"],
  AMOLED: ["black", 300, 0, "oklch(0.72 0.1 300)"], Midnight: ["dark", 265, 0.03, "oklch(0.74 0.09 268)"],
  Slate: ["slate", 255, 0.012, "oklch(0.78 0.08 240)"], Forest: ["dark", 155, 0.022, "oklch(0.78 0.09 150)"],
  Ocean: ["dark", 225, 0.03, "oklch(0.78 0.09 210)"], Rosewood: ["dark", 10, 0.022, "oklch(0.76 0.1 10)"],
  Dusk: ["dark", 310, 0.035, "oklch(0.80 0.09 50)"], Warm: ["dark", 65, 0.015, "oklch(0.76 0.1 78)"],
  "High Contrast": ["hc", 290, 0, "oklch(0.80 0.12 293)"], Light: ["light", 300, 0.006, "oklch(0.50 0.14 293)"],
  Mist: ["light", 293, 0.016, "oklch(0.52 0.15 293)"], Sepia: ["light", 80, 0.03, "oklch(0.52 0.11 50)"],
  "Light Contrast": ["lc", 300, 0.004, "oklch(0.42 0.15 293)"],
};
function themeTokens([k, h, c, a]) {
  const c2 = +(c * 1.2).toFixed(3), lite = k === "light" || k === "lc";
  // [base, canvas, lift, overlay] lightness per kind; ink-2 / ink-3 / line alphas
  const L = { dark: [0.15, 0.19, 0.24, 0.23], slate: [0.22, 0.27, 0.32, 0.31], black: [0, 0.07, 0.14, 0.13], hc: [0.1, 0.13, 0.2, 0.19], light: [0.92, 0.975, 1, 0.99], lc: [0.88, 0.995, 1, 0.99] }[k];
  const ink = lite ? `${k === "lc" ? 0.15 : 0.27} ${k === "lc" ? 0.02 : Math.max(c * 1.6, 0.015).toFixed(3)} ${h}` : `${k === "hc" ? 1 : 0.95} ${k === "hc" ? 0 : 0.012} ${h}`;
  const [a2, a3, al] = k === "hc" || k === "lc" ? [0.86, 0.72, 0.24] : lite ? [0.7, 0.55, 0.1] : [0.68, 0.5, 0.07];
  const lay = (l, cc = c) => `oklch(${l} ${cc} ${h})`;
  return {
    "--base": lay(L[0]), "--canvas": lay(L[1]), "--lift": lay(L[2], c2), "--overlay": lay(L[3], c2),
    "--ink-1": `oklch(${ink})`, "--ink-2": `oklch(${ink} / ${a2})`, "--ink-3": `oklch(${ink} / ${a3})`,
    "--hover": `oklch(${ink} / 0.055)`, "--pressed": `oklch(${ink} / 0.09)`, "--line": `oklch(${ink} / ${al})`, "--track": `oklch(${ink} / ${lite ? 0.12 : 0.09})`,
    "--accent": a, "--accent-deep": a, "--accent-soft": `color-mix(in oklch, ${a} ${lite ? 12 : 14}%, transparent)`, "--on-accent": lite ? "oklch(0.99 0 0)" : `oklch(0.2 0.05 ${h})`,
    "--win-fill": lite ? `linear-gradient(180deg, oklch(1 0 0), ${lay(0.985)})` : `linear-gradient(180deg, ${lay(L[3], c2)}, ${lay(L[3] - 0.02)})`, "--win-frost": `oklch(${L[1]} ${c} ${h} / 0.92)`,
    "--win-hair": `linear-gradient(90deg, transparent 8%, color-mix(in oklch, ${a} 50%, transparent) 50%, transparent 92%) top / 100% 1px no-repeat`,
    // stars: dark themes keep a near-white tinted by the hue; light ones draw them in a deeper hue ink so they still show
    "--star": lite ? `oklch(0.52 ${Math.max(c * 6, 0.09).toFixed(3)} ${h})` : `oklch(0.96 0.025 ${h})`,
    "--star-glow": lite ? `oklch(0.6 0.1 ${h} / 0.35)` : `oklch(0.88 0.07 ${h} / 0.8)`,
    // the sky and sheet washes: the theme's own hue (light themes get a soft tint, not a dark haze)
    "--wash": lite ? `color-mix(in oklch, ${a} 16%, ${lay(L[0])})` : lay(L[0] + 0.12, Math.max(c * 3, 0.03)),
    "--wash-hi": lite ? `color-mix(in oklch, ${a} 22%, ${lay(L[1])})` : lay(L[0] + 0.15, Math.max(c * 4, 0.04)),
    "--wash-2": lite ? `color-mix(in oklch, ${a} 10%, ${lay(L[0])})` : lay(L[0] + 0.09, Math.max(c * 2, 0.02)),
    "--mint": lite ? "oklch(0.52 0.11 160)" : null, "--amber": lite ? "oklch(0.58 0.12 65)" : null,
    "--win-shadow": lite ? "0 0 0 1px oklch(0 0 0 / 0.08), 0 24px 60px -24px oklch(0 0 0 / 0.3)" : null,
  };
}
function themePreview() {
  const m = /^theme:(.+)$/.exec(window.READER_OPEN || ""); if (!m) return;
  const names = Object.keys(PREVIEW_THEMES), want = decodeURIComponent(location.hash.slice(1)), name = PREVIEW_THEMES[want] ? want : m[1];
  const t = PREVIEW_THEMES[name], r = document.documentElement.style;
  Object.entries(themeTokens(t)).forEach(([k, v]) => v && r.setProperty(k, v));
  document.documentElement.dataset.tone = t[0] === "light" || t[0] === "lc" ? "light" : "dark";
  const tb = document.querySelector(".tb"); tb.querySelector(".notice")?.remove();
  const step = (d) => names[(names.indexOf(name) + d + names.length) % names.length];
  tb.insertAdjacentHTML("beforeend", `<div class="notice info tpv">${ico("eye")}<span>Previewing <b>${name}</b></span><span class="stp"><i title="${step(-1)}" data-step="-1">${ico("back")}</i><i title="${step(1)}" data-step="1">${ico("chev")}</i></span><span class="act">Use theme<kbd>Enter</kbd></span><span class="act q" data-back>Back<kbd>Esc</kbd></span></div>`);
  tb.querySelector("[data-back]").addEventListener("click", () => goTo("settings-appearance"));
  tb.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => { location.hash = encodeURIComponent(step(+b.dataset.step)); location.reload(); }));
}
