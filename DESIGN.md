# Epigraph Desktop — Design System

This file is the visual authority for the desktop frontend redesign. `AGENTS.md` holds the engineering rules, `CLAUDE.md` the agent workflow. When a screen and this file disagree, the screen is wrong.

The approved mockup for every screen lives in `docs/mockups/redesign/` (index in its `README.md`, gallery in `index.html`). Its `src/shell.css` is the reference implementation of the tokens and controls below. When this file and a mockup marked approved disagree, raise it before building.

## Brief

- **Product:** Epigraph is a desktop reading library: manga and comics through a managed Suwayomi server, web novels through plugin sources, and local EPUB/PDF books, with downloads, a reader, and sync to the Android app.
- **Who uses it:** one person and their own collection, often for hours, often at night.
- **Primary job of the chrome:** get out of the way of covers and text. The collection is the only loud thing on screen.
- **Platform:** Tauri v2 on Windows (WebView2) first, macOS (WKWebView) second. Frameless window, default 1280×800, minimum 800×600.
- **Themes:** `nocturne` is the default and the reference: night graphite with a violet cast and a lavender accent. The dark tables below *are* Nocturne. We finish Nocturne first, then map the other themes onto the same role tokens. `light` is a first-class sibling with the same violet family. The other built-in themes (`dark`, `amoled`, `midnight`, `warm`, `high-contrast`, `light-contrast`) and user themes follow.
- **Visual references:** Things 3 (calm hierarchy, whitespace as structure), Linear (density, quiet hover controls), Apple Books and Music on macOS (covers as the imagery, a display serif for titles), Windows 11 Mica (a tinted window base).
- **Character in one line:** a moonlit reading room: violet graphite, one lavender accent, a serif for the works, and covers supplying everything else.

## Principles

1. **Tone, not boxes.** Regions are separated by lightness steps, groups by whitespace, items by alignment. A border is the last resort, never the first.
2. **Three levels of ink.** Every piece of text is exactly one of: data (100%), metadata (58%), label (36%). No fourth gray.
3. **Proximity carries grouping.** 6–8px inside a group, 28–40px between groups. If two things need a line between them, first try more space.
4. **Controls appear when wanted.** Secondary actions are invisible at rest and fade in on hover or keyboard focus.
5. **Native, not web.** Default cursor, no hover lift, no page-load choreography, no marketing voice.
6. **Covers are the color.** UI neutrals carry only the violet cast; the single lavender accent marks focus, selection, progress and the one primary action. The current work's cover may tint the canvas (see allowed exceptions).
7. **Say it once.** A count, status or progress value appears in one place per screen. If the header shows it, the row does not.

## Color tokens (oklch)

Defined once as role tokens on `:root` (dark) and `[data-theme="light"]`. Components use only role tokens, never raw values, never hex.

### Dark — Nocturne (default)

| Token | Value | Use |
|---|---|---|
| `--ep-bg-base` | `oklch(0.145 0.016 287)` | Window base: title bar and sidebar (one continuous tone, Mica-tinted where available) |
| `--ep-bg-canvas` | `oklch(0.185 0.016 287)` | Main canvas: an inset surface with a 14px radius, 8px from the window edge |
| `--ep-bg-lift` | `oklch(0.235 0.020 287)` | Raised fills inside the canvas: selected segment, cover placeholder |
| `--ep-bg-overlay` | `oklch(0.225 0.020 287)` | Menus, popovers, dialogs, palette, toasts, Activity (transient only) |
| `--ep-ink-1` | `oklch(0.95 0.012 300)` | Data: titles, values, body |
| `--ep-ink-2` | `oklch(0.95 0.012 300 / 0.68)` | Metadata: author, counts, dates, icons at rest |
| `--ep-ink-3` | `oklch(0.95 0.012 300 / 0.50)` | Labels, placeholders, disabled |
| `--ep-line` | `oklch(0.95 0.012 300 / 0.07)` | Hairline (rare; see dividers) |
| `--ep-hover` | `oklch(0.95 0.012 300 / 0.055)` | Row and control hover fill; resting fill of buttons, fields and selects |
| `--ep-pressed` | `oklch(0.95 0.012 300 / 0.09)` | Pressed / active fill |
| `--ep-track` | `oklch(1 0 0 / 0.09)` | Progress and toggle tracks |
| `--ep-accent` | `oklch(0.80 0.105 293)` | Nocturne lavender: focus ring, progress, primary fill, selected tab underline |
| `--ep-accent-soft` | `oklch(0.80 0.105 293 / 0.14)` | Selected row / current item fill |
| `--ep-on-accent` | `oklch(0.20 0.05 290)` | Text and icons on an accent fill |
| `--ep-ok` | `oklch(0.80 0.09 160)` | Mint: downloaded, complete, online, download progress |
| `--ep-warn` | `oklch(0.83 0.09 75)` | Amber: update available, paused, fewer chapters |
| `--ep-danger` | `oklch(0.74 0.11 0)` | Rose: failed, offline, destructive |
| `--ep-shadow-cover` | `0 1px 2px oklch(0 0 0 / 0.35), 0 8px 24px -6px oklch(0 0 0 / 0.55)` | Covers only |
| `--ep-shadow-overlay` | `0 0 0 1px oklch(1 0 0 / 0.06), 0 24px 64px -12px oklch(0 0 0 / 0.7), 0 4px 12px oklch(0 0 0 / 0.3)` | Transient layers only |

### Light

Light gets its final values after Nocturne ships; these are the starting point.

| Token | Value |
|---|---|
| `--ep-bg-base` | `oklch(0.955 0.006 295)` |
| `--ep-bg-canvas` | `oklch(0.985 0.003 295)` |
| `--ep-bg-lift` / `--ep-bg-overlay` | `oklch(0.995 0.002 295)` |
| `--ep-ink-1` | `oklch(0.22 0.012 295)` |
| `--ep-ink-2` | `oklch(0.22 0.012 295 / 0.68)` |
| `--ep-ink-3` | `oklch(0.22 0.012 295 / 0.50)` |
| `--ep-line` | `oklch(0.22 0.012 295 / 0.07)` |
| `--ep-hover` | `oklch(0.22 0.012 295 / 0.045)` |
| `--ep-pressed` | `oklch(0.22 0.012 295 / 0.08)` |
| `--ep-accent` | `oklch(0.50 0.13 294)` |
| `--ep-accent-soft` | `oklch(0.50 0.13 294 / 0.12)` |
| `--ep-on-accent` | `oklch(0.98 0.01 295)` |
| `--ep-ok` / `--ep-warn` / `--ep-danger` | `oklch(0.56 0.11 157)` / `oklch(0.64 0.12 75)` / `oklch(0.55 0.15 5)` |

In light the canvas is the brightest region and the base the darkest. Light is a cool near-white with the same faint violet cast, not cream and not pure gray.

### Theme mapping

- The existing theme engine (`src/styles/tokens.css`, `builtin-themes.generated.css`, `scripts/generate-builtin-themes.mjs`, the Theme Editor and user themes) stays. The `--ep-*` roles are added as a semantic layer each theme fills; legacy tokens are re-pointed at them screen by screen, then removed when no consumer remains.
- `high-contrast` and `light-contrast` raise the ink levels to 100% / 75% / 60% and the line to 16%. `amoled` sets base and canvas to pure black. `dark` drops the neutrals' chroma to 0.003. `midnight` moves the neutral hue to 265. `warm` moves neutrals to hue 70 and the accent to amber `oklch(0.75 0.09 80)`. Nothing else changes.
- The accent picker in Appearance changes only the accent hue; lightness and chroma stay.
- Reader surfaces (`--font-family-reader`, page background, TTS highlight) keep their own reader-theme tokens and are outside this table.

## Typography

- **UI face:** `"Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`, bundled with the app (400, 500, 600).
- **Display face:** `"Newsreader", "Literata", Georgia, serif`, bundled (400, 500, italic). Used **only** for work titles (heroes, detail pages, download groups, dialog subjects, the reader title bar), author names in italic, and the Home greeting. Never for page titles, section headings, dialog titles, numbers, controls, labels or metadata. Titles under covers in grids stay in the UI face for legibility.
- **Reading face:** Literata (existing `--font-family-reader`), only inside readers.
- **Numbers:** `font-variant-numeric: tabular-nums` on every count, progress, size, date and table column.
- **Case:** sentence case everywhere. No `text-transform: uppercase`, no tracked-out eyebrows.

| Role | Face | Size / line | Weight | Ink |
|---|---|---|---|---|
| Home greeting | Display | 30 / 36px | 500 | ink-1 |
| Hero work title (Home, Library) | Display | 38–40 / 44px | 500 | ink-1 |
| Work title on a detail page | Display | 28 / 32px | 500 | ink-1 |
| Work title in a row or dialog | Display | 15–17 / 20px | 500 | ink-1 |
| Author | Display italic | 13–16px | 400 | ink-2 |
| Page title (one per canvas) | UI | 24 / 30px | 600 | ink-1 |
| Section heading | UI | 17 / 22px | 600 | ink-1 |
| Group heading, dialog title | UI | 14–15 / 20px | 600 | ink-1 |
| Big number (stats, storage used) | UI | 24 / 30px | 600 | ink-1 |
| Large input | UI | 15 / 20px | 400 | ink-1 |
| Body, row title (base) | UI | 13 / 18px | 400 (500 for row titles) | ink-1 |
| Metadata, labels | UI | 12 / 16px | 400 (500 for labels) | ink-2 / ink-3 |
| Keyboard hints, badges | UI | 11 / 14px | 500 | ink-3 |

No other sizes in the chrome.

## Space and layout

- **Grid:** 2px steps up to 12, then 14, 16, 18, 22, 24, 28, 32, 36, 40, 44.
- **Window:** title bar 44px; sidebar 236px on the window base; the canvas is an inset rounded surface (14px radius) with 8px to the right and bottom window edges.
- **Canvas padding:** fluid, `clamp(28px, 3.4cqw, 56px)` on the sides; 32–36px top.
- **Rows:** 32px menus, 38–44px lists and palette results, 54–64px rows with an icon or thumbnail.
- **Cover grids:** 2:3 covers in `repeat(auto-fill, minmax(150px, 1fr))`; a wider window adds columns rather than growing covers. 22–28px column gap, 32px row gap, 9–11px from cover to title, 2–3px from title to metadata.
- **Settings:** a 24px title with the lede on the same line, then groups in `repeat(auto-fit, minmax(340px, 1fr))`: two columns on laptop screens, four on wide monitors. Never one narrow column with empty space beside it.

### Screen hierarchy

- **Sections** (Home, Library, Browse, Downloads): sidebar + canvas.
- **Settings:** the sidebar becomes the settings section list (see Sidebar).
- **Focus screens** (work detail, book detail, comic and novel readers): the whole window. No sidebar, no inset canvas; the title bar keeps Back plus a breadcrumb naming where Back goes ("Library").
- **Layers** (dialogs, palette, menus, Activity, toasts): float over the current screen and are sized to their content.
- **First run:** Welcome → Theme → Your data, which branches three ways: set up from scratch (Sources → Trackers → Add titles), sync with another device (pairing), or restore backups (read, review, restore all). Every path ends on Ready, which opens the Library. Full window, with a text stepper at the top (Appearance · Your data · Set up · Trackers · Library), Skip at the top right, and Back / Continue at the bottom.
- **First-run motion** (the one cinematic place): a slow drifting sky of three blurred light blobs that takes the chosen theme's hues; the step rail grows from where the previous step left it; headlines rise word by word out of a mask; copy and rows blur up in a stagger; each step's visual scales in on the right. Leaving a step plays its exit (left going forward, right going back) before the next page loads. Under `prefers-reduced-motion` all of it is off and steps simply swap. Below 1180px the visual is dropped and the copy takes the full width.
- **First-run screens each have their own composition and motion**, so the information moves between screens instead of sitting in the same place:
  - *Theme*: title top left, six themes as small Library previews in their own palettes (no separate preview, no swatch grid). Picking one lifts it, swaps a one-line description letter by letter, and washes the whole screen into that theme from the click point.
  - *Your data*: three scenes (sync, start fresh, restore) on a turntable. The chosen one moves to the middle, grows, plays its animation and shows its one line; the button label follows the choice.
  - *Sync*: the phone on the left, the copy on the right, three beats on one screen: find the phone on the network, compare the code (same code on both screens), then the library comes over with a count. The phone has a lit screen whose wallpaper is the setup sky, so it follows the theme; at the code beat it turns to face the user, and both codes flip in together and light up in one shared wave. No scopes or timers on screen.
  - *Library*: a wall of covers with serif titles under a Comics / Books switch and search; a picked cover flies into the stack beside Finish setup.
  - *Ready*: the picked titles fly in and settle into a fan over a soft bloom; Inter headline, one quiet line, one accent button.
- **First-run scaling:** the flow is laid out on a 1360 x 850 virtual window and scaled to the real one (0.85x to 1.6x), with container queries for narrow (< 1180) or short (< 800) virtual windows, so it holds from the 800 x 600 minimum window to 2560 x 1440.

### Browse

The header is one line: the **Comics / Books** switch is the title itself (24px, the other choice in the muted ink), then the **Search**, **Discover** and **Sources** tabs on its baseline. The switch scopes every tab. No segmented box, nothing pinned to the far right. Extensions are not a separate screen; they are the Sources tab.

Filters inside a tab are plain text toggles (`.filt`): the active one gets the hover fill, counts follow in the muted ink. Underline tabs are only for the three top-level tabs.

- **Search:** a large field that searches every enabled source. Before a query: a filter line (All picks, Strong matches, Library profile, Trending, Fresh, Outside your usual) and the app's five recommendation sections, each a one-row rail with its reason beside the title and prev/next arrows; picking one section shows it as a full grid. Beside it, a sticky 248px "Taste profile" (top genres, diversity slider, include library and tracker titles, insights), hidden when the canvas is under 1100px. With a query: a source filter line with counts, then results grouped by source.
- **Discover:** one filter line above a full-width grid: the feed (All, Popular, Latest) on the left, then quiet selects for Source, Language, Genres, Tracker and More (library titles, 18+ sources). A select is text with a caret; it fills only while its popover is open. Genres open a popover with a filter field, checkboxes and counts. No facet column. Under a 1000px canvas the select labels hide, except Tracker.
- **Sources:** Installed / Updates / Available toggles with counts, Repositories and Install APK links, a search field, then extension rows. "Update all" is the view's one accent button.

### Resolutions

Every screen is designed for 1024×640, 1440×900 and 1920×1080, and must hold at any size between. Breakpoints use container queries on the window and the canvas:

- Window under 1180px: the sidebar starts collapsed to the icon rail (see Sidebar). At any size the user can collapse or expand it.
- Window 1600px and wider: the reader shows a two-page spread.
- Canvas 1500px and wider: work detail adds a third "About" column; chapter rows gain a page-count column. Under 1100px the scanlator column hides.
- Canvas under 900px: Library hides "Also reading"; the Appearance theme grid drops to three columns.

### Layer sizes

A layer is as wide as its content needs, never stretched to the window or to a column.

| Layer | Width |
|---|---|
| Confirm dialog (S) | 400px |
| Form dialog (M) | 480px |
| Dialog with rows and controls (L: Migrate, Tracking) | 560px |
| Command palette | 760px, 11% from the top, with a 236px preview pane; 600px without the preview when the window is under 1100px |
| Taste insights | 680px, centered |
| Share | 380px |
| Shelves | 320px |
| Activity | 340px |
| Context menu | 236px |
| Toast | 280–420px, follows the text |
| Library View popover | 292px, under its icon button |
| Browse quick preview | 700px, centered (fills the window under 760px) |

Dialogs: 20px 22px 18px padding, a 15/20 UI title, at most two lines of lede, actions right-aligned in the footer with an optional note on the left.

### Sidebar

- Top: "Search everything" field with `Ctrl K` hint (opens the palette).
- Nav: Home, Library, Browse, Downloads (count of active downloads on the right).
- Shelves: name, 6px colored dot, count. They show only while the Library is open, and only the shelves of its open tab (Comics or Books); every other page drops the group.
- Bottom: the paired device and its sync state; settings gear.
- **Collapsed (rail):** a toggle at the start of the title bar (sidebar icon, tooltip "Collapse sidebar · Ctrl B") folds the sidebar to a 64px rail; the choice is remembered. Windows under 1180px start collapsed. The rail keeps every icon on one centered column in 40px squares: search, nav (the active one keeps its fill and accent icon), on the Library the open tab's shelves as their 10px color squares, the device with a 6px sync dot, and the settings gear. The active-downloads count stays as a 10px mint number on the Downloads icon's corner. Hover or keyboard focus shows the item's name and count in a flyout (a transient layer, 30px tall). In Settings the rail shows Back, search and the section icons.
- **Settings mode:** opening Settings swaps the sidebar to Back, a "Settings" title (UI 20/26, 600), "Find a setting", then the section list grouped as App, Reading, Sources, System, and About / Developer.

### Title bar

Brand, back/forward, then on the right a bell for **Activity** (new chapters, library update progress, extension updates, sync) with a 6px accent pip when unread, then the window caption buttons.

## Anti-box policy and quiet separation

### Forbidden

- A container that wraps a section, list, form or group with a border, fill or radius ("card", "panel", "strip"). This includes settings groups, dashboard tiles, stat blocks, empty-state frames and source lists.
- Round controls: `border-radius: 999px` / `9999px` / `50%` on any button, toggle, checkbox, radio, chip, segment, swatch or badge. Pills and circles read as cheap here.
- Decorative gradients, except the allowed light effects below.
- Static shadows on anything except covers.
- Landing-page padding: section padding above 44px, centered marketing heroes.
- Four-sided borders around a block.
- More than three gray levels of text; chips or tag pills.
- Tracked ALL-CAPS labels, `→` appended to buttons, numbered markers on content that is not a sequence.
- Long `A · B · C · D` chains. A middle dot may join two or three short facts on one metadata line ("Manga · Ongoing · 2019"), never as decoration.

### Required substitutes

- **Grouping:** proximity, plus a UI section heading or a 12px label when the group needs a name.
- **Regions:** base vs. canvas lightness only.
- **Status:** plain text in the status color, or text plus a 6px dot. Categories and genres are comma-separated text.
- **Dividers:** avoid. If one is unavoidable, 1px `--ep-line`, one side only, inset to the text column.
- **Secondary actions:** `opacity: 0` at rest, `opacity: 1` on row `:hover`, `:focus-within`, selection or `:focus-visible`, over 120ms `ease-out`. They keep their layout space, stay in tab order, and an action that is the only path to a task is never hidden.

### Allowed exceptions

- **Transient layers** (context menu, popover, dialog, command palette, toast, Activity, tooltip): `--ep-bg-overlay`, 12px radius, `--ep-shadow-overlay`. They exist only while open. Dialogs and the palette sit over a scrim (`oklch(0.08 0.01 287 / 0.6)`).
- **Covers:** 6px radius (4px under 40px wide), inset 1px hairline at 8%, `--ep-shadow-cover`, and a deeper shadow on hover. Never a hover lift or scale.
- **Cover light:** on Home, Library and detail pages the current work's cover may light the canvas: a blurred copy at 30–42% opacity behind the top of the canvas and a faint ambient wash behind the window. One source of light per screen.
- **Canvas sheen:** one radial violet wash in the canvas's top corner.
- **Legibility scrims** over cover art, and frosted buttons (`backdrop-filter: blur`) placed on covers.
- **Theme previews** in Appearance are small window thumbnails, not cards.
- **Night sky** (`stars()`): only on the launch screens (opening a profile, PIN lock, profile not reachable) and, dimmed, behind the first-run welcome. Never on app screens or layers.
- The reader's page area, the launch screens and the first-run experience are out of scope; they may stay cinematic. The reader's floating controls follow these rules.

## Controls

All controls are rounded rectangles. Nothing is round except the 6px status dot and the flag images of sources.

- **Buttons:** 32px high, 8px radius, 14px padding, 13px/500, `--ep-hover` fill. Large: 38px, 9px radius.
- **Primary:** accent fill, `--ep-on-accent` text, 600. **At most one per view**: Resume, Continue chapter, Update all, Back up now, a dialog's confirm.
- **Ghost:** no fill until hover; used for Cancel and toast actions. **Danger:** rose text on a 16% rose fill.
- **Text links:** 13px/500 ink-2 with an optional 15px icon; accent when they show an on state ("In library").
- **Icon buttons:** 30×30 (26×26 small), 8px radius, 17px icon, ink-2 at rest, `--ep-hover` + ink-1 on hover or when on.
- **Fields:** 34px (46px for the main search), 8–10px radius, `--ep-hover` fill, 2px accent ring on focus.
- **Selects:** 30px, 8px radius, `--ep-hover` fill, caret in ink-3.
- **Tabs:** text with a 2px accent underline under the selected tab; counts in 12px ink-3 after the label.
- **Toggles** (`.seg`, settings and the reader): plain text options with no track; the selected one gets the `--ep-hover` fill and ink-1, the others stay ink-3. The same look as the `.filt` filter line.
- **Type switch** (`.kind`): the Comics / Books choice as typography. Browse uses it as the 24px page title; Library uses the small version (17px) beside the page title, each label followed by its count in 12px ink-3.
- **Toggle:** 30×18, 6px radius, 12px square-ish knob (4px radius). Accent track when on.
- **Checkbox:** 16px, 5px radius, accent fill when on. **Radio:** the same square, with an accent inner square when on.
- **Swatches:** 22px squares, 6px radius; the selected one gets a 2px ring.
- **Progress:** 2px line on `--ep-track` (accent for reading, mint for downloads); 3px bar at the bottom edge of a cover.
- **States:** hover adds about 3% white to the fill (accent gets lighter); pressed uses `--ep-pressed` (accent drops to `--ep-accent-deep`); keyboard focus is a 2px accent outline 2px outside the control, only on `:focus-visible`; disabled is 38% opacity, keeps its shape and leaves the tab order. An invalid field gets a 1.5px rose ring and a one-line reason below it. `controls.html` shows every control in each state.
- **Cursor:** `default` on buttons, rows, tabs and menu items; `text` in inputs; `pointer` only on real web links.

## Screen rules

- **Home** is a dashboard: one cover (the work in progress, with the Resume button), then text-only sections. No source icons or flags beside work titles.
- **Library** has a Comics / Books type switch beside its title. Books show format or source (EPUB, PDF, Royal Road) under the cover and the title line ends in text: unread chapters, "Read" in mint, or a percentage. Library also keeps author and source (flag + name) under each cover. The title line ends with plain numbers, no icons: unread in accent, downloaded in mint; a tooltip spells them out ("42 unread · 12 downloaded").
- **Detail pages** take the whole window: the work on the left (cover, title, author, facts, the primary continue button, then text links), chapters on the right, About on wide windows. The current chapter row uses `--ep-accent-soft`; read rows drop to ink-3.
- **Book detail:** the same layout as work detail; the right column is the table of contents with reading time per chapter, the current chapter marked "Continue · 40% in".
- **Novel reader:** a serif text column (620px max) in the reader font setting. The Aa button opens the Text panel (font, size, spacing, width, align, page theme as small "Aa" pages). Read aloud is a bar at the bottom: previous, pause (the view's accent button), next, sentence count, speed, settings and close; voice and the rest live in the Read aloud panel under the speaker button. The sentence being read gets the accent-soft highlight.
- **Reader** takes the whole window on a near-black base. Controls float over the page in gradient scrims and fade while reading: top has Back, work title (display) and chapter, then Chapters, Image, Options and More; bottom has previous / next chapter links and a scrubber with a square knob. Page mode lives in Options, not in the bar.
- **Reader panels** are frosted floating inspectors (`332px`, Chapters `348px`) anchored cleanly to the right edge (`right: 16px`, below the top bar) so they never obscure the centered comic page or novel text column on standard and wide windows; compact menus (`More`, `238px`) anchor directly under their trigger button. Every zone inside an inspector is separated by whitespace only — no horizontal dividing lines and no resting boxes around tiles, pickers, steppers, voice rows, or chapter filters (hover reveals a subtle fill; only the active choice carries `--ep-accent-soft` or a 1.5px accent ring). Hierarchy comes from a 14/18 title + contextual right label (`This title`, `Reset`, `88 / 91`, `Playing`), 24px-spaced named sections (`Page layout`, `Flow`, `Tone`, `Filters`, `Page theme`, `Typography`, `Page layout`), filled miniature page silhouettes or matte `Aa` swatches, 1-click text `.seg` controls, bipolar zero-centered sliders for Brightness/Contrast, and one quiet footer link (`All reader settings`, or `Jump to current` in Chapters). A row that only applies to one mode appears only in that mode (`Offset cover` in Double, `Page gap` in Strip, `Transition` in Fade).
- **Downloads:** grouped by work with a small cover; failed rows show the reason in rose and a Retry action that stays visible.
- **Command palette** (Ctrl K) searches the library, downloads, settings and actions. Just opened: Jump back in, Recent searches and Actions. While typing: scope toggles with counts (All, Library, Downloads, Settings, Actions; Tab cycles), grouped results with the match in accent, and a preview of the selected work (cover, progress, synopsis, Resume). Sources are not searched inline; the last row and Ctrl Enter hand the query to Browse · Search. A footer lists the keys.
- **Settings sections** share one pattern: an Inter title with an inline lede (and at most one header action), then named groups of label + description rows with the control on the right, laid out in a grid that fills the width (minmax 340px; 460px for list-heavy pages like Categories). Lists inside settings (devices, categories, trackers, rules) are rows with the actions shown on hover. System holds Sync, Storage, Performance and Security.
- **Empty, error and loading states:** a 22px ink-3 icon, a UI title, one ink-2 line, then at most one primary action and a text link, left-aligned. Errors use a rose icon. Offline is one line above the page with an amber dot and Retry. Loading is shimmering cover and line skeletons (static under reduced motion).
- **Mass migrate results:** filter toggles (All, Matched, Needs review, Not found) above rows of checkbox, current work, arrow, the match, and a status in mint, amber or rose with the fix as a link ("Choose match", "Search manually").
- **Launch screens** fill the window with the night sky and center one column: the Epigraph mark (96px opening, 72px lock and error), then one status line. Opening: the "Epigraph" wordmark, a status line that swaps letter by letter (Initializing the profile, Opening your library, Ready), a 2px progress bar and the profile and server in the footer; when ready, any key or click enters. PIN lock: six 42×50 cells, each digit becomes a star; a wrong PIN shakes the cells and shows the tries left in rose. Profile not reachable: the sky dims and the mark loses its color; Retry (primary) with a countdown, Enter anyway (ghost) and Server settings as a link; a profile that is still starting shows "Enter app" as the primary instead.
- **Brand:** the Epigraph mark is the app icon's ink drop (outer strand, inner loop around the counter, and the crescent where they part), traced from the official splash mark: light lavender ink turning violet-blue toward the bottom (a gradient from `oklch(0.9 0.06 312)` through `oklch(0.75 0.13 292)` to `oklch(0.56 0.15 270)`), with a fine bevel lit from the top left, a faint cool light from the bottom right (both baked into high-resolution images so they stay sharp at every size and display density), a dark hairline outline and a dark groove under the crescent. No glow or halo around it, never a tile or a corner radius. It is an inline SVG built from parts (`kit.js` `appIcon()`; geometry in `docs/mockups/redesign/assets/mark.svg`, baked light from `assets/bake-mark.py`) so screens can animate them. Below 32px it is one pre-shrunk image. Sizes: 22px in the sidebar brand, 26px in the first-run top bar, 84px on the first-run welcome, 96px on the launch screen and 72px on lock and error. The desktop app icon keeps its own 3D artwork; on the error screen the mark only loses saturation.
- **Library View popover:** one icon button opens it: Layout (Grid, Compact, List as drawn tiles), items per row (per screen in List) as a `.seg`, then Show progress and Show outlines toggles.
- **Browse quick preview:** clicking a result opens a 700px layer: cover, source flag and status, serif title and author, genres, then the actions (Add to library as the one primary, Read chapter 1, a folder button with its menu), a three-line synopsis with Show more, four facts, and Link as same series / Open details in the footer. Once the work is in the library, Read chapter 1 becomes the primary and Add turns into "In library".
- **Server and restore dialogs:** the Suwayomi update dialog lists status, installed and latest version, runtime and last check as label rows; installing shows the steps with a check or spinner and one progress line; a failed update says it rolled back. Restore dependencies groups Repositories, Extensions and Plugins; a missing extension says why in amber or rose and offers a replacement select, Keep original source or Exclude.
- **Toasts:** bottom right, newest on top, 280–420px wide following the text, icon in the status color, at most one action plus close.

## Motion

- Hover and reveal: 120ms `ease-out`. Popovers and dialogs: 160ms `var(--ui-out)`. Nothing over 240ms in the chrome.
- No entrance animation on page load or navigation, no hover lift or scale, no parallax. The launch screens are the exception: the mark assembles (its edges draw in, the ink fills them, the inner loop parts from the outer strand, a light crosses it), the stars twinkle and drift with the pointer, and leaving zooms through the sky (all static under reduced motion).
- `prefers-reduced-motion: reduce` turns all chrome motion into instant state changes and removes the cover light.

## Content voice

Sentence case, plain verbs, the user's words ("Downloads", not "Download queue manager"). Errors state what happened and one next step. Empty states are a short title, one line of ink-2 text and at most one action plus a link, left-aligned in the canvas, without an illustration frame.

## Review checklist (run on every screenshot)

1. Any element whose border, fill or shadow wraps a group? Remove it; rebuild the grouping with space.
2. Any round control, pill or chip? Make it a rounded rectangle, or plain text plus a 6px dot.
3. More than one accent-filled button on screen?
4. More than three text grays, or a size outside the type table?
5. Is any count, status or progress shown twice?
6. Do titles, metadata and controls share left edges and baselines?
7. Are secondary actions hidden at rest and visible on hover and keyboard focus?
8. Numbers tabular; labels sentence case; no `→`?
9. Holds at 1024×640, 1440×900 and 1920×1080, with no large empty area that more columns could fill?
10. Serif only on work titles, authors and the Home greeting?
11. Is each dialog or layer as narrow as its content allows (see Layer sizes)?

## Mechanical checks

Weak or fast agents may run these and report hits; they may not decide fixes.

```bash
# Run from the desktop repository root. Each hit must be justified by an allowed exception or removed.
rg -n "box-shadow|drop-shadow" src --glob '*.{svelte,css}'
rg -n "(linear|radial)-gradient" src --glob '*.{svelte,css}'
rg -n "border-radius:\s*(999|9999)px|border-radius:\s*50%" src --glob '*.{svelte,css}'
rg -n "text-transform:\s*uppercase" src --glob '*.{svelte,css}'
rg -n "@tauri-apps/|tauri-plugin-drpc" src --glob '*.svelte'
rg -n "#[0-9a-fA-F]{3,8}\b|rgba?\(" src/components --glob '*.{svelte,css}'
```
