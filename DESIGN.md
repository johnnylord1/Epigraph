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
| `--ep-bg-overlay` | `oklch(0.225 0.020 287)` | Menus, popovers, dialogs, palette, title bar notices, Activity (transient only) |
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
- **Display face:** `"Newsreader", "Literata", Georgia, serif`, bundled (400, 500, italic). Used **only** for work titles (heroes, detail pages, download groups, dialog subjects, the reader title bar), author names in italic, the Home greeting, and the continue ribbon on detail pages (the last line read in italic, and the Continue reading / Start reading link in 500). Never for page titles, section headings, dialog titles, numbers, controls, labels or metadata. Titles under covers in grids stay in the UI face for legibility.
- **Kagikakko 「」:** a signature accent, only around a line the app says to the reader: the Home greeting 「Good evening.」 (and its copy behind the palette). Noto Serif JP 300 (Yu Mincho fallback), subset to the two brackets, in ink-3 with `halt` so each takes half its full-width box; the opening bracket hangs left (−0.48em) so the words keep the column edge. The words inside take their own face: Shippori Mincho 500 (its Latin; Yu Mincho fallback), wider and calmer than Newsreader, so the spoken line reads as a separate voice (user, 2026-12-06). Never around quoted book text, titles, labels or buttons: the brackets are upright and break an italic line, so the last line read keeps its curly quotes (user, 2026-12-06).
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
- **Window:** title bar 44px; sidebar 236px on the window base (sized so its labels fit in English, Portuguese, Spanish and German without wrapping; a longer translation ends in an ellipsis, never a second line); the canvas is an inset rounded surface (14px radius) with 8px to the right and bottom window edges.
- **Canvas padding:** fluid, `clamp(28px, 3.4cqw, 56px)` on the sides; 32–36px top.
- **Rows:** 32px menus, 38–44px lists and palette results, 54–64px rows with an icon or thumbnail.
- **Cover grids:** 2:3 covers in `repeat(auto-fill, minmax(150px, 1fr))`; a wider window adds columns rather than growing covers. 22–28px column gap, 32px row gap, 9–11px from cover to title, 2–3px from title to metadata.
- **Settings:** a 24px title with the lede on the same line, then groups in `repeat(auto-fit, minmax(340px, 1fr))`: two columns on laptop screens, four on wide monitors. Never one narrow column with empty space beside it.

### Screen hierarchy

- **Sections** (Home, Library, Browse, Sources, Downloads): sidebar + canvas.
- **Settings:** the sidebar becomes the settings section list (see Sidebar).
- **Focus screens** (work detail, book detail, comic and novel readers): the whole window. No sidebar, no inset canvas; the title bar keeps Back plus a breadcrumb naming where Back goes ("Library").
- **Layers** (dialogs, palette, menus, Activity): float over the current screen and are sized to their content.
- **First run:** Welcome → Theme → Your data, which branches three ways: set up from scratch (Sources → Trackers → Add titles), sync with another device (pairing), or restore backups (read, review, restore all). Every path ends on Ready, which opens the Library. Full window, with a text stepper at the top (Appearance · Your data · Set up · Trackers · Library), Skip at the top right, and Back / Continue at the bottom.
- **First-run motion** (the one cinematic place): a quiet sky of three faint blurred lights that takes the chosen theme's hues; each step places them behind what it is about (the phone on Sync, the backup stack on Restore, the extension list on Set up, the shelf on Library), and moving between steps they glide from the previous places instead of sitting still; the step rail grows from where the previous step left it; headlines rise word by word out of a mask; copy and rows blur up in a stagger; each step's visual scales in on the right. Leaving a step plays its exit (left going forward, right going back) before the next page loads. Under `prefers-reduced-motion` all of it is off and steps simply swap. Below 1180px the visual is dropped and the copy takes the full width.
- **First-run screens each have their own composition and motion**, so the information moves between screens instead of sitting in the same place:
  - *Theme*: title top left, six themes as small Library previews in their own palettes (no separate preview, no swatch grid). Picking one lifts it, swaps a one-line description letter by letter, and washes the whole screen into that theme from the click point.
  - *Your data*: three scenes (sync, start fresh, restore) on a turntable. The chosen one moves to the middle, grows, plays its animation and shows its one line; the button label follows the choice.
  - *Sync*: the phone on the left, the copy on the right, three beats on one screen that follow the real pairing: the desktop shows the QR and the six-digit PIN side by side ("Scan this with your phone", with the path Settings › Epigraph Core › Scan desktop QR code) while the phone shows its camera finder with a scan line; when the phone scans, both screens show a six-digit code made from that one request, in two groups of three ("418 207"; the phone waits for approval) and the desktop answers Deny or Pair; a denied request is gone and the next scan brings its own code; then the library comes over with a count. The phone has a lit screen whose wallpaper is the setup sky, so it follows the theme; at the code beat it turns to face the user, and both codes flip in together and light up in one shared wave. No scopes or timers on screen.
  - *Library*: a wall of covers with serif titles under a Comics / Books switch and search; a picked cover flies into the stack beside Finish setup.
  - *Ready*: the picked titles fly in and settle into a fan over a soft bloom; Inter headline, one quiet line, one accent button.
- **First-run scaling:** the flow is laid out on a 1360 x 850 virtual window and scaled to the real one (0.85x to 1.6x), with container queries for narrow (< 1180) or short (< 800) virtual windows, so it holds from the 800 x 600 minimum window to 2560 x 1440.

### Browse

The header has two lines. The **Comics / Books** switch is the title itself (24px, the other choice in the muted ink). The **Search** and **Discover** tabs sit on their own line below it: 13px, muted ink, the active tab in the primary ink with the accent underline, over a hairline that spans the canvas. The title never shares a line with the tabs, so the two never compete. The switch scopes every tab. No segmented box. Extensions are not a Browse tab; they have their own section, Sources.

Filters inside a tab are plain text toggles (`.filt`): the active one gets the hover fill, counts follow in the muted ink. Underline tabs are only for a section's top-level tabs (Browse: Search, Discover; Sources: Installed, Updates, Available).

- **Search:** a compact 260px field (28px tall) at the right end of the tab line searches every enabled source; with a query it shows the query and a clear button. It refines; it is not the entry point. A source search starts from anywhere with Ctrl K (or the sidebar search) and Ctrl Enter, which lands here with the query filled. No full-width search bar. Before a query: a filter line (All picks, Strong matches, Library profile, Trending, Fresh, Outside your usual) and the app's five recommendation sections, each a one-row rail with its reason beside the title and prev/next arrows; picking one section shows it as a full grid. Beside it, a sticky 248px "Taste profile" (top genres, diversity slider, include library and tracker titles, insights), hidden when the canvas is under 1100px. With a query: a source filter line with counts, then results grouped by source.
- **Tracker band:** a result cover carries a band at its foot only when a tracker matched the title. Trackers rate on different scales, so the score comes from **one** tracker: the first matched one in the tracker order set in Settings › Trackers. Its square brand tile, an amber star and the score in that tracker's own format (AniList and Kitsu as a percentage, MyAnimeList and MangaUpdates out of 10 with two decimals, Hardcover out of 5) sit on the left in white 600 12px tabular figures. The other matched trackers (at most two) sit behind that tile as smaller 11px tiles, dimmed (60%, then 45%), one peeking from its top-right corner and one from its bottom-right corner, never as a stack or a row; they carry no score, and the tooltip names them. A short dark scrim keeps it legible over any cover. No pill, no border, no box. No match, no band; never a placeholder or an averaged score. The same band appears on Search rails, Search results and the Discover grid. Hover actions on a cover (Add) sit at its top right, clear of the band.
- **Discover:** one filter line above a full-width grid: the feed (All, Popular, Latest) on the left, then quiet selects for Source, Language, Genres, Tracker and More (library titles, 18+ sources). A select is text with a caret; it fills only while its popover is open. Genres open a popover with a filter field, checkboxes and counts. No facet column. Under a 1000px canvas the select labels hide, except Tracker.

### Sources

Its own sidebar section (puzzle icon, between Browse and Downloads, Ctrl 4). The header matches Browse: the **Comics / Books** switch is the title, then the **Installed**, **Updates** and **Available** tabs with counts on their own line below it, as in Browse. Below it, one line: a search field, then the Repositories and Install APK links. Installed lists pending updates first ("Update all" is the view's one accent button), then the installed extensions with settings and uninstall on hover and an enable switch; Available lists what the added repositories offer, each with Install. Clicking a row opens its settings.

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
| Confirm dialog (S) | 440px |
| Form dialog (M) | 520px |
| Dialog with rows and controls (L: Tracking) | 600px; every dialog grows 10% in windows 1600px and wider. Title 20px, body 14px, padding 30/32px |
| Command palette | 760px, 11% from the top, with a 236px preview pane; 600px without the preview when the window is under 1100px |
| Taste insights | 680px, centered |
| Share | 380px |
| Shelves | 320px |
| Activity | 340px |
| Menus (context, download, folder, row ⋮, reader More) | 238px; Shelves 260px |
| Title bar notice | follows the text, 30px tall, centered in the title bar |
| Library Sort popover | 240px, under the sort label, right edges aligned |
| Library View popover | 300px, under its icon button, right edges aligned |
| Library Filter popover | 288px, under its icon button, right edges aligned |
| Chapter list popover | 300px, under its button, right edges aligned |
| Browse quick preview | 700px, centered (fills the window under 760px) |

Dialogs: 440px for a confirm, 520px for a form, 600px for rows with controls (wider only when the content sits side by side: Migrate 720px for its list of matches, Taste insights 880px for its charts, mass migration 900px for its cover pairs) (a click on a card in a migration dialog opens the work's page; the usual Back reopens the dialog as it was, and its search keeps running meanwhile), all +10% from a 1600px window; 30px 32px 26px padding, a 20/26 UI title, at most two lines of lede, actions right-aligned in the footer with an optional note on the left. Nothing to close a dialog with: no X, no Done, Close or Hide. Esc or a click outside closes every dialog. A footer button exists only for a decision (Cancel or Later beside the confirm, with an Esc hint, the confirm with an Enter hint); a dialog with nothing to decide has no button, or only a secondary action (Export file, Reset, Analyze again).

### Sidebar

- Top: "Search" field with `Ctrl K` hint (opens the palette). The label stays one short word so it fits every language.
- Spacing: 14px side padding; search 38px tall; nav rows 40px with 3px between them (icon 14px from the label, 13.5px text); 34px above a group label; shelf rows 36px.
- Nav: Home, Library, Browse, Sources, Downloads (count of active downloads on the right). A nav item also carries the background work that belongs to it (see Feedback).
- Shelves: name, 6px colored dot, count. They show only while the Library is open, and only the shelves of its open tab (Comics or Books); every other page drops the group.
- Recently read: on every page except the Library (which has its own Also reading), the four last works read, 50px rows with a 24×36 cover, the title and "Chapter 88 · 4 new" (the new count in accent). Clicking one resumes it. Hidden in the rail and when the library is empty.
- Bottom: the paired device and its sync state; settings gear. Clicking the device opens Sync details. When changes from other devices wait for works whose source this computer lacks, Sync details (and the device's Details) adds an amber "· N waiting for a source" to the Library line and a "Waiting for a source" section before Latest: rows with the title and "MangaDex · 3 changes" (the section says the source is missing), Install in accent (the changes apply in mint, then the row and, when empty, the section fold away) and Find in another source (opens Migrate). When the device is inactive (unused for more than 30 days), the sidebar shows its name with a rose dot and "Inactive · pair again", and Sync details says so: rose "Inactive · unused for 41 days", "Not syncing · Stopped after 30 days without use", every category waiting, "Last sync 41 days ago" and Pair again as the primary action, which closes the window and pairs that same device (2026-12-06). With no device paired it reads "No device paired · Pair a phone" without a dot. The phone icon carries a 6px status dot at its top right in the sync state color (mint when synced), ringed in the base color; in the rail the dot stays on the icon.
- **Collapsed (rail):** a toggle at the start of the title bar (sidebar icon, tooltip "Collapse sidebar · Ctrl B") folds the sidebar to a 64px rail; the choice is remembered. Windows under 1180px start collapsed. The rail keeps every icon on one centered column in 40px squares: search, nav (the active one keeps its fill and accent icon), on the Library the open tab's shelves as their 10px color squares, the device with a 6px sync dot, and the settings gear. The active-downloads count stays as a 10px mint number on the Downloads icon's corner. Hover or keyboard focus shows the item's name and count in a flyout (a transient layer, 30px tall). In Settings the rail shows Back, search and the section icons.
- **Settings mode:** opening Settings swaps the sidebar to Back, a "Settings" title (UI 20/26, 600), a working "Find a setting" field, then the section list grouped as App, Reading, Sources, System, and About / Developer; each item opens its page. Typing in the finder replaces the list with matching settings (the match in accent 600, the page name in ink-3 on the right); Enter or a click opens that page, scrolls to the row and flashes its label in accent; Esc clears. The foot holds the app card with no fill or frame, only a fading hairline above it: the 26px mark, "Epigraph" (13px 600) with the version in ink-3 beside it, and under them one status line (a mint dot and "Up to date"). Clicking that line checks for updates in place (spinner, "Checking for updates…", then the result and "checked just now"); the GitHub icon on the right opens the repository (2026-12-05).

### Title bar

Brand, back/forward, then on the right a bell for **Activity** (new chapters, library update progress, extension updates, sync) with a 6px accent pip when unread (rose when something failed), then the window caption buttons. A downloaded app update adds "Restart to update" (sparkle icon, accent text) before the bell. The title bar notice (see Feedback) sits in its center.

### Feedback

No toasts. Nothing stacks in a corner. Work reports on the place it belongs to:

- **Background work on its own place:** library update on the Library nav item and the Home header ("Checking **96 of 142**"); library analysis on Browse; extension updates as the Sources count; downloads on Downloads ("2 of 5", mint); sync on the device row ("Syncing · 14 of 32"). A busy nav item shows its percentage as the count and a 2px hairline under its label; the device row gets the same hairline. App updates show "Restart to update" in the title bar.
- **Actions on the thing acted on:** Add to library turns into "In library · Undo"; a menu item confirms ("Copied") before the menu closes; a failed chapter shows the reason and Retry on its row.
- **Failures:** rose on the place itself (the Library item gets a rose alert and count, the Home header "3 didn't update · Review") plus a rose bell pip. Never twice on the same page.
- **Title bar notice:** only when the place where something happened is gone: a work removed from the grid, a link copied with a shortcut, a backup saved to a file, a bulk move. One at a time, centered in the title bar, 30px tall on the hover fill with an 8px radius: a 15px mint icon (accent for info, rose for failures), the text with any detail in ink-3, then at most one action in accent and its shortcut. Undo lasts 6 seconds with Ctrl Z working the whole time; a 2px accent hairline at its foot shows the time left. A plain confirmation fades after 2 seconds. Failures stay with their reason, Retry and a close button. A new notice replaces the current one. No overlay, no stack, no motion beyond a 160ms fade.
- **Minimized or in the tray:** finished jobs and failures go to Windows notifications instead.

## Anti-box policy and quiet separation

### Forbidden

- A container that wraps a section, list, form or group with a border, fill or radius ("card", "panel", "strip"). This includes settings groups, dashboard tiles, stat blocks, empty-state frames and source lists.
- Round controls: `border-radius: 999px` / `9999px` / `50%` on any button, toggle, checkbox, radio, chip, segment or badge. Pills read as cheap here. Only dots are round: the status dot, shelf dots, accent swatches and slider knobs.
- Boxed choices: a filled, framed or ringed rectangle that marks the picked option of a filter line, segment, key, theme or list row. The pick is shown by color and a short accent underline, never by a box (2026-12-05).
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

- **Transient layers** (context menu, popover, dialog, command palette, Activity, tooltip): `--ep-bg-overlay`, 12px radius, `--ep-shadow-overlay`. They exist only while open. Dialogs and the palette sit over a scrim (`oklch(0.08 0.01 287 / 0.6)`).
- **Window surface** (every layer, one recipe): a soft top-to-bottom fill (`--win-fill`), a lit 1px hairline along the top edge that fades out at both ends (`--win-hair`), an inset top highlight plus a 1px ring and a deep shadow (`--win-shadow`). Three kinds:
  - *Titled windows* (popovers and panels with a head: Library View and Filter, Chapter list, Activity, reader panels) add three faint stars in the band above the title (`--win-stars`, never behind text) and a head row: a 14/18 title, an optional 12px count, and one quiet action on the right (Reset, Mark all read, This title); accent only when it changes something now.
  - *Menus* (cover context, download, shelves, folder, row ⋮, reader More) share one style: 238px (shelves 260px), 6px padding, 34px items with a 15px icon, a shortcut or count at the right, a 1px separator between groups, rose for destructive and accent for a primary item. No head, no stars.
  - *Over the reader* panels and the More menu are sheets: frosted glass (`oklch(0.155 0.012 287 / 0.8)`, blur 32px) with no lit hairline, no stars and no 1px ring, only a soft drop shadow, so they read as a pane of the page rather than a box on it (2026-12-06).
  Dialogs keep their own stars and scrim on the same fill and hairline. No layer has a close button: Esc or a click outside closes it.
- **Covers:** 6px radius (4px under 40px wide), inset 1px hairline at 8%, `--ep-shadow-cover`, and a deeper shadow on hover. Never a hover lift or scale.
- **Cover light:** on Home, Library and detail pages only the featured work (the one in the continue ribbon, marked `.lit`) lights the canvas: a blurred copy of its cover at about 28% opacity, masked into a soft pool behind the work (not a band across the top), and a faint ambient wash behind the window at 12%. One source of light per screen.
- **Featured work** (`.lit`): its cover casts a shadow in the cover's hue (`0 24px 48px -16px`, hue at 42%), and its title catches the light: a text gradient from a pale tint of the cover's hue into ink-1 at 80%. Every other cover and title stays plain.
- **Current chapter:** in chapter and contents lists the current row gets `--ep-accent-soft` and a 2px accent hairline along its bottom edge, as long as the part already read.
- **Canvas sheen:** one radial violet wash in the canvas's top corner.
- **Legibility scrims** over cover art, and frosted buttons (`backdrop-filter: blur`) placed on covers.
- **Theme previews** in Appearance are small window thumbnails, not cards.
- **Night sky** (`stars()`): only on the launch screens (opening a profile, PIN lock, profile not reachable) and, dimmed, behind the first-run welcome. On every screen with the sidebar, the window base keeps a dim sky: two low violet washes (bottom-left, top-right) and about 70 sparse stars at 70% that twinkle slowly, each on its own clock. No sparkle glow, no shooting stars, no parallax. It shows only around the canvas (title bar, sidebar, margins); the canvas covers it. Never on focus screens, inside the canvas or on layers.
- The reader's page area, the launch screens and the first-run experience are out of scope; they may stay cinematic. The reader's floating controls follow these rules.

## Controls

All controls are rounded rectangles. Nothing is round except the 6px status dot and the flag images of sources.

- **Buttons:** 32px high, 8px radius, 14px padding, 13px/500, `--ep-hover` fill. Large: 38px, 9px radius.
- **Primary:** accent fill, `--ep-on-accent` text, 600. **At most one per view**: Update all, Back up now, a dialog's confirm, Add to library. Continuing a work is never a filled button; it is the continue ribbon.
- **Ghost:** no fill until hover; used for Cancel and secondary dialog actions. **Danger:** rose text on a 16% rose fill.
- **Text links:** 13px/500 ink-2 with an optional 15px icon; accent when they show an on state ("In library").
- **Icon buttons:** 30×30 (26×26 small), 8px radius, 17px icon, ink-2 at rest, `--ep-hover` + ink-1 on hover or when on.
- **Fields:** 34px (46px for the main search), 8–10px radius, `--ep-hover` fill, 2px accent ring on focus.
- **Selects:** 30px, 8px radius, `--ep-hover` fill, caret in ink-3.
- **Tabs:** text with a 2px accent underline under the selected tab; counts in 12px ink-3 after the label.
- **Toggles** (`.seg`, settings and the reader) and the **filter line** (`.filt`): plain text options with no fill, no padding and no track, 18–22px apart. Others stay ink-3 (ink-1 on hover); the selected one is ink-1 with a 16px, 2px accent underline that scales in from the center (2026-12-05).
- **Type switch** (`.kind`): the Comics / Books choice as typography. Browse uses it as the 24px page title; Library uses the small version (17px) beside the page title, each label followed by its count in 12px ink-3.
- **Toggle:** 30×18, 6px radius, 12px square-ish knob (4px radius). Accent track when on.
- **Checkbox:** 16px, 5px radius, accent fill when on. **Radio:** the same square, with an accent inner square when on.
- **Swatches:** 14px accent dots, 12px apart; the selected one grows to 1.35× with a thin ring in its own hue, set off by a canvas gap.
- **Progress:** 2px line on `--ep-track` (accent for reading, mint for downloads); 3px bar at the bottom edge of a cover.
- **States:** hover adds about 3% white to the fill (accent gets lighter); pressed uses `--ep-pressed` (accent drops to `--ep-accent-deep`); keyboard focus is a 2px accent outline 2px outside the control, only on `:focus-visible`; disabled is 38% opacity, keeps its shape and leaves the tab order. An invalid field gets a 1.5px rose ring and a one-line reason below it. `controls.html` shows every control in each state.
- **Inside Settings** (`.app.sets-page`, every section): fields and selects have no fill, only a hairline under the value (accent on focus); a checkbox is just an accent check, and an unchecked row dims its label to ink-3; buttons are text: ink-1, accent on hover, Primary in accent 600, Danger in rose, Ghost in ink-2. Values are ink-2 tabular numbers with no padding, so they end on the content edge. Shortcuts are text joined by an ink-3 "+" ("Ctrl + K"); recording a shortcut shows "Press keys…" in accent over a blinking accent underline. The settings sidebar search is a hairline field, and its nav items are 36px text rows: ink-3, ink-1 on hover, the current one ink-1 with an accent icon.
- **Cursor:** `default` on buttons, rows, tabs and menu items; `text` in inputs; `pointer` only on real web links.

## Screen rules

- **Home** is a dashboard: one cover (the work in progress: title, author and the continue ribbon), then text-only sections. No source icons or flags beside work titles. It fills the canvas height: the blocks spread over it, and the cover, the reading calendar and the list rows scale with the window height (`clamp` on `vh`), so no band of empty canvas is left below.
- **Library** opens with the work in progress (cover, title, author, then the continue ribbon whose link row also holds Details and More) and Also reading on the right. It has a Comics / Books type switch beside its title. Books show format or source (EPUB, PDF, Royal Road) under the cover and the title line ends in text: unread chapters, "Read" in mint, or a percentage. Library also keeps author and source (flag + name) under each cover. The title line ends with plain numbers, no icons: unread in accent, downloaded in mint; a tooltip spells them out ("42 unread · 12 downloaded").
- **Detail pages** take the whole window: the work on the left (cover, title, author, facts, the text links In library / Tracking / Download, then the continue ribbon), chapters on the right, About on wide windows. Facts are one line for a work from an extension ("Comics · Ongoing · 2019 · MangaDex", no language flag); local books keep two lines (format and length, then language and translator).
- **Continue ribbon** (`.rib`): no button and no box. A 2px lavender rule at 75% runs down the left of the whole block, link included. Inside: a 12px ink-3 eyebrow, then what you return to, then the link. Book: "**Chapter 7** · Salt in the Receiver" and the last line read as an italic serif quote. Series: "Where you stopped" and "Chapter 88 · Night Ledger" in 17px 600; when the source gives no chapter names, the page moves up ("Where you stopped · page 12 of 34") and the line is just "Chapter 88". Not started: "Not started" and "Chapter 1 · <title>". The link is "Continue reading" or "Start reading" with an arrow icon, in the display face, 500 19.5px, accent, underlined by a 44px accent dash that fades out to the right. No progress bar. Spacing: 8px eyebrow to line, 12px line to link (14px after a quote). The current chapter row uses `--ep-accent-soft`; read rows drop to ink-3.
- **Book detail:** the same layout as work detail; the right column is the table of contents with reading time per chapter, the current chapter marked "Continue · 40% in".
- **Novel detail:** the work detail layout and tools (chapters from a source, new dots, downloads, Mark all read, the Newest first list popover without Scanlator and with Release date) carrying book details: the ribbon quotes the last line read under "**Chapter 243** · title", facts add language and word count, rows show reading time (the current chapter "Continue · 40% in") and words at wide widths, progress ends "6 unread · about 1 h left", and Hardcover leads the tracking list.
- **Novel reader:** a serif text column (620px max) in the reader font setting. The Aa button opens the Text panel, built from the app's own novel options and read top to bottom without headings (2026-12-06): the nine reader themes as small "Aa" pages with one line under them (the chosen theme's name on the left, Custom colors on the right); then the type group (the font picker drawn in its own face, size as a small A − 18 + big A stepper from 12 to 32 px, line height 1.2–2.4); then the layout group (Align Left or Justified, Width with a stepper and Full). Read aloud has no player box: while it runs, its controls join the progress line at the foot (previous, pause in accent ink, next, "Reading aloud · paragraph 6 of 41", speed as text, then the progress line, "41% · 12 min left in chapter" and close); the Read aloud panel under the speaker button holds the transport, speed (0.5–2.5×) and the system voice (2026-12-06). It reads by paragraph, as the app does; instead of a highlight box, the other paragraphs dim to 50% and the one being read stays ink-1 (a proposal: the app highlights the paragraph with a background).
- **Reader** takes the whole window on a near-black base. Controls float over the page in gradient scrims and step away while reading: after about 3 s without the mouse moving (or on a page turn) the bars fade, the cursor hides and only a 2px accent progress hairline at 50% stays on the bottom edge; moving the mouse brings them back; never while a panel is open or at a chapter end (2026-12-06). The bars hold: top has Back, work title (display) and chapter, then Chapters, Image, Options and More; bottom has previous / next chapter links and a scrubber with a square knob. Page mode lives in Options, not in the bar. **Chapter end** (paged styles only: Single, Double, Fade; in Strip the next chapter continues below the last page when Auto next chapter is on, as the app does): past the last page the page gives way to one centered column with no box and no cover: "End of chapter 88" in ink-3, "Chapter 89 · Lamplighters" at 20px, the primary Continue, then, with Auto next chapter on, a 120px line filling over 5 s with "Next chapter in 5 s". The bottom bar is hidden; one more turn or Enter opens the chapter. This is a proposal: the app now jumps straight to the next chapter. The detached reader window uses the same screen (2026-12-06). **Long strip** (user, 2026-12-06): one column of pages (720px max, 60% of the window) scrolled with the wheel, 8px apart with Page gap on. With Auto next chapter on, the next chapter is appended below the last page with a quiet centered seam that names both sides (user, 2026-12-06): "Finished · Chapter 88" 12px ink-3 over "Night Ledger" 15px ink-2, a small ink-3 caret, then "Next · Chapter 89" over "Lamplighters" 18/24 500; 88px of dark above, 96px below, 22px between the two, no box and no rule. Opening the mockup centers the seam. The top bar names the chapter whose page crosses the upper third of the window; the counter, scrubber and hairline follow that chapter's pages, and the previous / next links shift with it. Scrolling lets the bars step away as a page turn does.
- **Reader panels** are frosted floating inspectors (`332px`, Chapters `348px`) anchored cleanly to the right edge (`right: 16px`, below the top bar) so they never obscure the centered comic page or novel text column on standard and wide windows; compact menus (`More`, `238px`) anchor directly under their trigger button. Every zone inside an inspector is separated by whitespace only — no horizontal dividing lines and no resting boxes around tiles, pickers, steppers, voice rows, or chapter filters (hover reveals a subtle fill; only the active choice carries `--ep-accent-soft` or a 1.5px accent ring). Hierarchy pass (user, 2026-12-06: "too polluted"): a panel reads in three layers and nothing else. First the picture choice (page style tiles, theme swatches); then plain rows, 36px tall, label in ink-2 at weight 400 on the left and the control on the right; groups are split by 22px of whitespace, never by section headings. Text choices are words, not pills: ink-3, 14px apart, the chosen one ink-1 with a 14×2px accent underline (the same as `.seg`). No hint lines under rows; the hint moves to the row's tooltip. Only what is changed while reading stays in the panel; set-once options (Preload pages, Downloads) live in Settings · Reader behind the footer link, and rows that do nothing in the current mode hide (Direction in Strip). The head is a 14/18 title with one contextual right label (`Reset`, `88 / 91`), and one quiet footer link (`All reader settings`, or `Jump to current` in Chapters). The contents follow the app's reader popovers: Comics **Reader** = page style tiles (Single, Double, Strip, Fade), then Direction LTR/RTL (paged only) and Fit Width/Height/Screen/1:1, then Spread offset (Double) or Page gap (Strip) and Optimize contrast; **View** = Zoom and Brightness (this reader only), then Background (four 16px dots: black, gray, white, auto; the chosen one carries an accent ring) and Filter Off/Gray/Invert/Sepia; Strip adds Side padding as a stepper, and every mode has Crop borders above Optimize contrast. The Reader head's right label is the scope, "All titles" (ink-3) or "This title" (accent) when Remember per title saved this title's own choice; clicking it toggles; **More** = Bookmark chapter, Download chapters, Open in its own window, Title details. Novel **Text** = Appearance, Typography (font, size, line height, Paragraphs spacing), Layout (Align Left/Center/Right/Justified, Width, Indent); **Read aloud** = transport, paragraph count, speed, pitch, voice. EPUB adds Flow Page/Scroll, the same four-way Align and Book styles; PDF has Reflow and Dark PDF (Clean background when reflowed), then Fit Width/Page/Actual, Zoom and Flow. Changes made in a panel are global settings, as in the app. The mockup lays them out as sections on one sheet; the app drills into a list.
- **Downloads:** grouped by work, the way people think about them. Header: the title with Pause all as a text link on its baseline, then one ink-3 line ("2.1 MB/s · 7 chapters · about 8 minutes left"). **In progress** (12px ink-3 label with the work count) lays the works out in two columns (minmax 400px): a 60×90 cover, the serif work title, "3 chapters · about 5 min", then one 32px line per chapter (number, title, status at the right). The chapter on the wire is ink-1 with its percentage in mint and a 2px mint hairline of progress that shimmers; waiting chapters read "Waiting"; pause or remove appears at the far right on hover. A work whose chapters failed reads "2 couldn’t download" in rose with Retry in accent, its lines "Timed out" in rose with Retry always visible. **Finished** (count, Clear) is a grid of small rows: an 18px cover, "Ch. 91 · work" and the time. No tabs, no boxes, no storage rail (storage lives in Settings · Storage) (2026-12-05).
- **Command palette** (Ctrl K) searches the library, downloads, settings and actions. Just opened: Jump back in, Recent searches and Actions. While typing: scope toggles with counts (All, Library, Downloads, Settings, Actions; Tab cycles), grouped results with the match in accent, and a preview of the selected work (cover, progress, synopsis, Resume). Sources are not searched inline; the last row and Ctrl Enter hand the query to Browse · Search. A footer lists the keys.
- **Settings sections** share one pattern: an Inter title with an inline lede (and at most one header action), then named groups of label + description rows with the control on the right, laid out in a grid that fills the width (minmax 340px; 460px for list-heavy pages like Categories). Lists inside settings (devices, categories, trackers, rules) are rows with the actions shown on hover. System holds Sync, Storage, Performance and Security. Rows inside a group are split by a 5% hairline; groups fade up in a short stagger on open. Nothing inside a settings page is boxed: no row fills on hover (the icon goes ink-1), no framed list items, no chips.
- **Settings preview column:** every section built with `spage()` that has an entry in `STAGE` keeps its rows in the left column and, to the right (clamp 300–380px, sticky), a live preview of what those rows change: a 12px ink-3 label, one miniature in the window surface (12px radius, lit hairline; the one framed thing in the column) or a plain row, and a 12px caption. Previews read the rows (`sv(label)`) and redraw in place when a switch or segment changes. General: the launch screen (Library or Home), a new-chapter notification card (muted when off) and the Discord activity card (title, cover and progress follow the toggles; Private mode hides them; elapsed time ticks). Reader has three tabs under the lede (Comics, Novels, Books; quiet `.filt` words, the chosen one underlined), each with its own groups, ordered look first, then turning pages, then chapters; a row carries a description only when its name does not say what it does, and rows that matter in one style sit in their own group with a meta ("Strip · Long strip only"). Comics: Pages, Strip, Look (Background, Color filter, Brightness, Optimize contrast, Crop borders, Page number), Turning pages (Click zones, Invert, Animate, Overlay bars, Preload) and Chapters (Auto next, Chapter end page, skips, mark read, Auto-bookmark). Novels: Appearance (theme swatches, Custom colors with Text and Paper color as dependent rows), Type, Column, Reading, Read aloud, Translation (its rows fold while it is off). Books: EPUB (Flow, Book styles, Own text settings folding Theme to Width), PDF (Fit, Zoom, Flow, Dark PDF, Reflow folding Illustration size), Both. Previews follow the tab: Comics shows real pages (grayscale photos with the page number under each) turning in Single or Double, or scrolling in Strip with the chosen gap and side padding, over the chosen background pool, with the color filter and brightness; the direction is a plain line, then what happens at the chapter end ("After the last page", or "Below the last page" with "Chapter 92 ends · 93 begins" in Strip, and "Opens by itself", "Continues in the strip" or "Waits for you"). Novels shows a page of text in the chosen theme, font, size, spacing, indent, align and width, then the read-aloud paragraph dimmed or highlighted with voice, speed and pitch as the caption. Books shows the EPUB page (its own settings or the Novels ones, book styles giving a small-caps centered heading) and the PDF page fitted to width, page or actual size, dark or reflowed into text. Settings pages scroll inside the canvas with no visible scrollbar. Library: a mini Library in Grid or List at the chosen density with progress and outlines (no inner title), and a ring for the next update check. Categories: the shelves as the sidebar shows them, with round dots and no heading. Content: Browse with blocked tags and adult works blurred, and the languages as plain words. Tracking: one work on each tracker as text rows (22px round tracker logo, name, "Chapter 92 · Reading", score); unlinked trackers read "Not linked" in gray; then the chapter-finished line. Sync: this desktop and the phone with dots flowing both ways, and the synced items ticked. Performance: fps and an endless frame-time line, and the memory split. Security: the launch lock as one line (the mark, "Enter your PIN" and four dots, or "Opens straight to your library"), the local server address with a lock or globe and two status-dot lines (who it answers, the image proxy), and the route to a protected source as a vertical list of hops (This desktop, the SOCKS proxy when on, FlareSolverr when on, MangaDex) joined by short animated dashed lines. Developer: a live log. Keybinds: the keyboard as a field of letters with no keycaps, bound keys in accent; pointing at a shortcut lifts its keys. About: the brand head (52px mark, Epigraph, "Version 2.8.0 · Stable" following the Channel), the update status line, then Check for updates (accent) and GitHub as text links. Appearance keeps its theme thumbnails with no frame: the picked theme's name turns accent with a check, the others' thumbnails sit at 82% and brighten on hover; Storage adds **Taking the most room** under its groups (cover, serif title, chapters and read, size with a short bar).
- **Preview alignment:** each preview block sits level with the group it belongs to (`STAGE_G` names the group per block): the block's label is centered on the group title. When a block above runs past that title and the groups are in one column, the group moves down instead. Recomputed on resize, font load and every change; no transitions on those margins (2026-12-05).
- **Settings that work:** every control on a settings page acts. Switches turn dependent sub rows (indented, regular weight, hairline from the indent) on and off with a short rise; selects open a solid text menu under the value (the current option in accent with a check; arrows, Enter and Esc work); segments, checks, swatches, accents and the theme picker apply; text fields are real inputs with an accent underline on focus (rose when invalid). Buttons answer in place: a small spinner and "…ing" text, then the result in mint on the row's description. Destructive actions ask inline on the row ("Reset all settings? Reset · Cancel"). PIN Change opens an inline four-digit field; Pair a device (a quiet accent line closing the device list, no helper text) opens a centered 440px dialog over a scrim, never an inline code. It follows the real Android flow: title, the path on the phone (Settings › Epigraph Core › Scan desktop QR code), the QR, the six-digit PIN with "Or tap Pair with PIN and type this code · new in 1:00" (PIN and QR renew every 60 s), and a foot with the waiting state on the left and Cancel (Esc) on the right. When the phone asks, the same dialog turns into the approval step: "Pixel 7a wants to pair", "Pair only if your phone shows this same code.", a six-digit code made from that one request, large and in two groups of three, the model and route under it, and Deny / Pair centered together. Every request has its own code, so only the phone that asked shows the same number. When the claim has the name and platform of a paired device, one quiet line with a bare switch, off by default, offers "Reinstalled? Also forget the older Pixel 8" (never removed silently: two people can own the same model). Deny returns to a fresh PIN with "Denied · nothing was shared"; Pair confirms, closes and adds the device as a new row. After too many wrong PINs, the PIN and QR renew at once and the foot says "Too many wrong PINs · this is a new one" with an amber dot. Under the QR, one quiet line "Another computer is showing a code? Join it" turns the dialog into the client side of desktop pairing: "Join another computer", nearby Epigraph desktops found on the network as bare rows (drive icon, name, OS and address, a chevron on hover) above a pulsing "Looking on this network…" line, and Load QR image / Paste package as foot links with Back on the right. Choosing a computer asks for its PIN in six slots on baselines (the caret slot in accent, Join enabled at six digits; a wrong PIN shakes in rose and asks for the one it shows now), then "Waiting for Studio PC" shows this request's six-digit code to match there before approving; on approval the foot turns mint and the computer joins the device list (2026-12-06). If it never approves, the dialog says "Couldn't join Studio PC" with the likely why and "Nothing was shared", and offers Back and Try again; if a phone cancels while its approval is open, the dialog returns to a fresh QR and PIN with "Pixel 7a cancelled · nothing was shared" (2026-12-06). Esc, Cancel or a click outside closes it. The Sync page itself is three lean groups (Devices, What syncs with bare switches, one Diagnostics row), with no status banner or explanatory paragraphs, and its preview names the block Connection instead of repeating the device names. A paired device row carries its status on the right (a colored dot and "Synced just now" or "Last seen 3 days ago"; the platform sits under the name), then a Details link and a ⋯. Details opens the device dialog, an 880px expanded version of Sync details: the same header, now line, categories and Latest on the left, and on the right plain key/value groups (Device: model, app; Pairing: paired on, the method (QR code or PIN), a short certificate fingerprint, trust; Connection: route, address, encryption, latency; History: last full sync, this week, conflicts), with Forget device in rose on the left of the foot and Pause sync / Resume sync on the right; Esc or a click outside closes it. The ⋯ opens a two-item menu, Pause sync / Resume sync (stops data, the device stays trusted; the row reads "Paused · still trusted") and Forget device in rose, which asks inline "Forget Pixel 8? It will have to pair again" before the row collapses (2026-12-05); an inactive device (unused for more than 30 days, so it stopped syncing and must pair again) keeps its row with a dimmed name, the why under it, a rose dot "Inactive" and Pair again in accent instead of Details; pairing again updates that same row, and its ⋯ only offers Forget device. Works whose source this computer lacks are a sync result, not a setting: they live in Sync details, not on this page (2026-12-06); lists reorder by drag, rename in place and remove with a short collapse. No toasts (2026-12-05).
- **Empty library:** fills the canvas instead of one centered line: the Comics / Books switch at 0, a 30px UI title ("Your library is empty") and a lede, then the four ways in as columns (Browse your sources in accent, Import files, Restore a backup, Sync with your phone), each an icon, a title, two lines on what it brings and its link at the foot, then a full-width rail "Popular on your sources" with Add on hover and "In library" once added.
- **Browse without a profile:** never analyzed, it shows Fresh, Popular and Highly rated rails; the Taste profile column explains what builds a profile, with Analyze library (accent) and Connect a tracker. With an empty library there is nothing to analyze: the column asks "What do you like to read?" with genre toggles that steer the rails, Connect a tracker in accent (tracker history builds a profile right away) and Import files.
- **Empty, error and loading states:** a 22px ink-3 icon, a UI title, one ink-2 line, then at most one primary action and a text link, left-aligned. Errors use a rose icon. Offline is one line above the page with an amber dot and Retry. Loading is shimmering cover and line skeletons (static under reduced motion).
- **Novel and book migration:** the comics Migrate dialog unchanged in shape. A novel moves between novel sources ("Move to Scribble Hub", "Royal Road 248 chapters → Scribble Hub 252 chapters · 4 more", "All 6 novel sources", Cancel / Keep both / Move). A book moves onto a novel source as "Continue as a novel" (the app's Book to novel): the header reads "EPUB · chapter 7 of 16 → Royal Road 52 chapters · resumes at chapter 7", each match says where reading resumes and how sure that is (mint "Resumes at chapter 7" for the same chapter title, amber "About chapter 8 · from 41% read" for an estimate, ink-3 "From the start"), the footer note says "The book stays in your library" and the one action is Add novel. Mass migration of novels uses the same results dialog ("Migrate 7 novels from Royal Road", "Progress, bookmarks and tracking come along").
- **Mass migrate results:** filter toggles (All, Matched, Needs review, Not found) above rows of checkbox, current work, arrow, the match, and a status in mint, amber or rose with the fix as a link ("Choose match", "Search manually").
- **Launch screens** fill the window with the night sky and center one column: the Epigraph mark (96px opening, 72px lock and error), then one status line. Opening: the "Epigraph" wordmark, a status line that swaps letter by letter (Initializing the profile, Opening your library, Ready), a 2px progress bar and the profile and server in the footer; when ready, any key or click enters. PIN lock: six 42×50 cells, each digit becomes a star; a wrong PIN shakes the cells and shows the tries left in rose. Profile not reachable: the sky dims and the mark loses its color, then glitches in short irregular bursts (a sliced copy shifts sideways, rose and cyan copies split off, and thin bands of static tear the sky just around the mark, above the title); Retry (primary) with a countdown, Enter anyway (ghost) and Server settings as a link; a profile that is still starting shows "Enter app" as the primary instead.
- **Brand:** the Epigraph mark is the app icon's ink drop (outer strand, inner loop around the counter, and the crescent where they part), traced from the official splash mark: light lavender ink turning violet-blue toward the bottom (a gradient from `oklch(0.9 0.06 312)` through `oklch(0.75 0.13 292)` to `oklch(0.56 0.15 270)`), with a fine bevel lit from the top left, a faint cool light from the bottom right (both baked into high-resolution images so they stay sharp at every size and display density), a dark hairline outline and a dark groove under the crescent. No glow or halo around it, never a tile or a corner radius. It is an inline SVG built from parts (`kit.js` `appIcon()`; geometry in `docs/mockups/redesign/assets/mark.svg`, baked light from `assets/bake-mark.py`) so screens can animate them. Below 32px it is one pre-shrunk image. Sizes: 22px in the sidebar brand, 26px in the first-run top bar, 84px on the first-run welcome, 96px on the launch screen and 72px on lock and error. The desktop app icon keeps its own 3D artwork; on the error screen the mark only loses saturation.
- **Library toolbar windows:** Sort, Filter and View open the same quiet layer (window fill, lit hairline, no stars, no title row: the button already names it), its right edge on the button's right edge. Labels are 12px ink-3 words, picks are accent text. The icon buttons have no square: ink-2, ink-1 on hover, accent while open; Filter adds a 6px accent dot when a filter is set (2026-12-05).
- **Library Sort popover:** the sort label ("Recently read ⌄", the caret turning while open) opens it (240px): "Sort by" as 32px text rows (Recently read, Recently added, Title, Unread chapters, Last updated), the current one in accent with a check; a hairline; "Order" as a sliding track whose words follow the sort (Newest first / Oldest first, A to Z / Z to A, Most first / Fewest first). The label shows the current sort, and the grid reorders behind the layer with each tile gliding to its new place (2026-12-05).
- **Library View popover:** one icon button opens it (300px): a "Layout" label, then Layout as a tall sliding track (`trk tall`: Grid, Wall, List, each a 15px icon and its label); "Items per row" ("per screen" in List) with its value read out at the right of the label, over a subtle rail (`rng()`: a 2px hairline with a 4px dot per stop (Auto, 4 to 8; Auto, 8 to 24 in List), filled in accent up to a 12px light thumb that glides between stops); drag, click, the mouse wheel over the rail or label, and the arrow, Home and End keys all move it, and the wall changes as it moves; Settings · Library uses the same rail for Preferred items per row (160px, value at the right) and its preview follows it (2026-12-05); a faint hairline; then Progress bars and Cover outlines as plain toggle rows. Changes update the popover in place (`morph()`), so thumbs and switches slide instead of the layer redrawing.
- **Library Filter popover:** 288px. The first label ("Source" or "Format") carries "N shown" on the right and, once a filter is set, Reset in accent. The source or format list is 32px text rows, each led by one kind of mark (a 7px dot in the extension hue, or a hollow 8px ink-3 ring for All, Local and From sources; the picked dot gets a soft halo) and ending with its count; the picked row turns accent (text, mark and count), no fill. Status is a sliding track (All, Unread, Reading, Read); downloaded and new-chapter flags are toggle rows.
- **Discover genres:** the Genres select opens a 440px titled window: a hairline filter field, then the genres as a three-column text list (30px lines, no pills, no counts). One click includes (accent text with a check in the left margin), a second excludes (rose text with a minus), a third clears. "No genre matches …" when the filter finds nothing. The foot has Match as a two-way track (Any, All) and the hint "Click twice to exclude"; Clear sits in the head. The select reads "Mystery, Fantasy · Horror", the excluded part in rose after a dot.
- **Chapters header:** "Chapters", its count and two quiet buttons share one text baseline. The buttons have no resting fill (hover fill only), and their padding is pulled out with a negative margin so the last caret ends on the column edge, with "53 unread" and the status column. **Mark all read** (check icon) turns into **Mark all unread** once nothing is left unread. **⇅ Newest first ⌄** opens the chapter list popover in the window surface (lit top hairline, faint stars in the band above the title, 14/18 title "Chapter list" with Reset on the right): Sort as a `.seg` (Newest, Oldest, Upload date), Scanlator as a select, then Unread only / Downloaded only / Bookmarked only toggles. Under 1100px both buttons keep only their icons. Downloading stays the work's Download link. Book detail uses the same header for **Contents**: the count and reading time, then quiet **Search** and **Bookmarks 3** buttons, the count ending on the column edge with "Page 169 of 412"; its rows use the same quiet tabular numbers and regular titles as the chapter list.
- **Screen headers:** every header row puts its text and its quiet controls on one baseline (title, counts, sort label, Open folder, Retry failed, Reset all), never centered boxes. A button or link with an icon takes its baseline from its text, not the icon. Icon-only buttons center on that line. The last quiet control has its padding pulled out with a negative margin so its ink, not its hover box, ends on the content edge (Library's View icon on the grid's edge, Discover's More caret, Settings' Reset all). Filled buttons (Pause all, Update all) align by their box.
- **Browse quick preview:** clicking a result opens a 700px layer: cover, source flag and status, serif title and author, genres, then the actions (Add to library as the one primary, Read chapter 1, a folder button with its menu), a three-line synopsis with Show more, four facts, and Link as same series / Open details in the footer. Once the work is in the library, Read chapter 1 becomes the primary and Add turns into "In library". It is a dialog-weight layer: no X; Esc or a click outside closes it.
- **Server and restore dialogs:** the Suwayomi update dialog lists status, installed and latest version, runtime and last check as label rows; installing shows the steps with a check or spinner and one progress line; a failed update says it rolled back. Restore dependencies groups Repositories, Extensions and Plugins; a missing extension says why in amber or rose and offers a replacement select, Keep original source or Exclude.

## Motion

- Hover and reveal: 120ms `ease-out`. Popovers and dialogs: 160ms `var(--ui-out)`. Nothing over 240ms in the chrome.
- No entrance animation on page load or navigation, no hover lift or scale, no parallax. The launch screens are the exception: the mark assembles (its edges draw in, the ink fills them, the inner loop parts from the outer strand, a light crosses it), the stars twinkle and drift with the pointer, and leaving zooms through the sky (all static under reduced motion). The dim sky on the app window base twinkles too, and holds still under reduced motion.
- `prefers-reduced-motion: reduce` turns all chrome motion into instant state changes and removes the cover light.

## Content voice

Sentence case, plain verbs, the user's words ("Downloads", not "Download queue manager"). Errors state what happened and one next step. Empty states are a short title, one line of ink-2 text and at most one action plus a link, left-aligned in the canvas, without an illustration frame; a whole empty page (the Library, Browse) fills the canvas with the ways in and something to start from instead.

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
10. Serif only on work titles, authors, the Home greeting and the continue ribbon?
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
