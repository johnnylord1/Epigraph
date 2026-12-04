# Redesign mockups

The chosen mockup for each screen of the desktop redesign. These files are the
reference for building the real Svelte screens and for testing them afterwards.
Open `index.html` to see every page side by side; the tabs at the top switch the
thumbnails between 1024×640, 1280×800, 1440×900 and 1920×1080.
`showcase.html` is the animated presentation of the whole set: an autoplay tour,
the screen hierarchy, a live resolution demo, the collapsible sidebar, a gallery
with a lightbox (← → to switch screens, 1–4 to switch resolution) and the main
rules. It embeds every page, so it works as a single file.

Each page is one self-contained HTML file. It fills the browser window, so
resizing the window shows how the screen adapts. Edit the sources in `src/` and
rebuild:

```sh
node build.mjs                 # writes <page>.html here
node build.mjs <dir>           # also writes fixed-size previews into <dir>:
                               # <page>@1024.html, <page>@1440.html, <page>@1920.html
node build.mjs <dir> settings  # only pages whose file name starts with "settings"
```

A full build (no prefix) also regenerates `showcase.html` from `src/showcase.html`.
A source file that holds only `<!--VARIANT base.html open="state" title="Title"-->`
builds `base.html` opened in that state (it sets `window.READER_OPEN`), so
`library-display.html`, `library-filter.html` and `browse-preview.html` stay in sync with their base page.

The brand mark is an inline SVG drawn by `appIcon(size)` in `src/kit.js`: the app
icon's ink drop traced from the official splash mark: light lavender ink turning
violet-blue toward the bottom, a fine bevel lit from the top left, a faint cool light
from the bottom right, a dark hairline outline and a dark groove under the crescent.
No glow or halo around it: they wash out its contrast. The light is baked:
`assets/bake-mark.py` (Chrome + Pillow) renders it at full size into
`assets/mark-cut.webp` (the open drop), `mark-whole.webp` (before the crescent opens)
and `mark-small.webp` (for marks under 32px), and `build.mjs` embeds them as data URIs;
a page only gets the full-size images when it draws a mark of 32px or more. Live SVG
lighting filters pixelate at 22–96px and vector bevel strokes read as an outline on
HiDPI screens, so don't use either. Rerun the bake when the geometry changes. Screens
animate the parts (`.em-body`, `.em-open`, `.em-groove`, `.em-line`, `.em-rim`,
`.em-core`, `.em-sheen`; colors from `--em-groove` and `--em-line`). `assets/mark.svg` is the mark at rest
on its own, with the geometry paths.

`src/shell.css` holds the tokens, window chrome, controls and breakpoints.
`src/kit.js` holds the icons, sample works, `frame()` for app windows and
`board()` for layers shown on their own. Rules live in `/DESIGN.md`.

## Screen hierarchy

- **Sections** (Home, Library, Browse, Downloads): sidebar + canvas. The
  sidebar can be collapsed to a 64px icon rail with the title-bar toggle or
  Ctrl B; the choice is remembered, and windows under 1180px start collapsed.
  In the rail, hovering an icon shows its name (and count) in a flyout.
- **Settings**: the sidebar turns into the settings section list, with Back.
- **Focus screens** (work detail, reader): the whole window, no sidebar. Back
  and a breadcrumb sit in the title bar.
- **Layers** (dialogs, menus, palette, Activity, toasts): sized to their
  content, never stretched to the window.

## Pages

| Screen | File | Real component | Status |
|---|---|---|---|
| Home (dashboard) | `home.html` | `pages/Home.svelte` | Approved 2026-12-02 (soft-rect Resume button) |
| Library | `library.html` | `pages/Library.svelte` | Awaiting feedback. The "Continue reading" hero stays (user, 2026-12-02) |
| Sidebar collapsed | `library-rail.html` | `Sidebar.svelte` (rail state), title-bar toggle | Awaiting feedback |
| Work detail (full screen) | `series.html` | `pages/SeriesDetail`, `NovelDetail`, `BookDetail` | Awaiting feedback |
| Reader (full screen) | `reader.html` | `reader/Reader.svelte`, `ReaderHud` | Awaiting feedback |
| Browse · Search (for you) | `browse.html` | `pages/BrowseV3.svelte` (Search tab, before a query) | Awaiting feedback |
| Browse · Search results | `browse-search.html` | `pages/BrowseV3.svelte` (Search tab, keyword results) | Awaiting feedback |
| Browse · Discover | `browse-discover.html` | `pages/BrowseV3.svelte` (Discover tab) | Awaiting feedback |
| Browse · Sources | `browse-sources.html` | `pages/SourcesView.svelte` (Sources tab), `ExtensionSettingsPanel` | Awaiting feedback |
| Downloads | `downloads.html` | `pages/Downloads.svelte` | Awaiting feedback |
| Settings · Appearance | `settings-appearance.html` | `settings/Settings.svelte` (appearance), `ThemeEditor` | Awaiting feedback |
| Settings · Storage | `settings-storage.html` | `settings/Settings.svelte` (storage) | Awaiting feedback |
| Command palette | `palette.html` | `search/SearchPalette.svelte` (Ctrl K) | Awaiting feedback |
| Migrate dialog | `migrate.html` | `MigrateModal`, `MassMigrateModal`, `NovelMigrateModal` | Awaiting feedback |
| Dialogs board | `dialogs.html` | confirm delete, shelves, `TrackingPanel`, `LibraryShareModal` | Awaiting feedback |
| Menus, Activity, toasts | `menus-toasts.html` | `ContextMenu`, `DetailDownloadMenu`, `ActivityOverlay`, `Toaster` | Awaiting feedback |
| Library · Books | `library-books.html` | `pages/Library.svelte (Books)` | Awaiting feedback |
| Book detail · full screen | `book.html` | `pages/BookDetail.svelte` | Awaiting feedback |
| Novel reader · typography and TTS | `reader-text.html` | `reader/NovelReader, ReaderTypography, TTS` | Awaiting feedback |
| Reader · Options open | `reader-options.html` | `reader/ReaderSettings popover` | Awaiting feedback |
| Reader panels · Comics | `reader-panels.html` | `reader/ReaderSettings, ImageFilters, ChapterList, ReaderMenu` | Awaiting feedback |
| Reader panels · Novels and books | `reader-panels-text.html` | `reader/ReaderTypography, TTS, PdfOptions, EpubLayout` | Awaiting feedback |
| Command palette · results | `palette-results.html` | `search/SearchPalette.svelte (query)` | Awaiting feedback |
| Taste insights | `taste.html` | `recommendations insights modal` | Awaiting feedback |
| More dialogs | `dialogs-more.html` | `ImportModal, RefreshModal, BookAsNovel, ExtensionSettingsPanel` | Awaiting feedback |
| Migrate · results | `migrate-results.html` | `MassMigrateModal (results)` | Awaiting feedback |
| Settings · General | `settings-general.html` | `settings (general)` | Awaiting feedback |
| Settings · Keybinds | `settings-keybinds.html` | `settings (keybinds)` | Awaiting feedback |
| Settings · Reader | `settings-reader.html` | `settings (reader)` | Awaiting feedback |
| Settings · Library | `settings-library.html` | `settings (library)` | Awaiting feedback |
| Settings · Categories | `settings-categories.html` | `settings (categories)` | Awaiting feedback |
| Settings · Content | `settings-content.html` | `settings (content)` | Awaiting feedback |
| Settings · Tracking | `settings-tracking.html` | `settings (tracking)` | Awaiting feedback |
| Settings · Sync | `settings-sync.html` | `settings (sync), pairing` | Awaiting feedback |
| Settings · Performance | `settings-performance.html` | `settings (performance)` | Awaiting feedback |
| Settings · Security | `settings-security.html` | `settings (security)` | Awaiting feedback |
| Settings · About | `settings-about.html` | `settings (about)` | Awaiting feedback |
| Settings · Developer | `settings-developer.html` | `settings (developer)` | Awaiting feedback |
| First run · whole flow in one file | `firstrun-flow.html` | all onboarding steps; Continue / Back switch screens | Awaiting feedback |
| First run · Welcome | `firstrun.html` | `onboarding/Welcome` | Awaiting feedback |
| First run · Theme | `firstrun-theme.html` | `onboarding/SetupWizard (appearance)` | Awaiting feedback |
| First run · Your data | `firstrun-begin.html` | `onboarding/SetupWizard (start)` | Awaiting feedback |
| First run · Sources | `firstrun-sources.html` | `onboarding/SetupWizard (sources)` | Awaiting feedback |
| First run · Trackers | `firstrun-trackers.html` | `onboarding/SetupWizard (trackers)` | Awaiting feedback |
| First run · Library (add titles) | `firstrun-discover.html` | `onboarding/SetupWizard (discover)` | Awaiting feedback |
| First run · Sync | `firstrun-sync.html` | `onboarding/SetupWizard (sync), pairing` | Awaiting feedback |
| First run · Restore backups | `firstrun-backup.html` | `onboarding/SetupWizard (backup)` | Awaiting feedback |
| First run · Ready | `firstrun-done.html` | `onboarding/SetupWizard (done)` | Awaiting feedback |
| Launch · opening a profile | `boot.html` | `App.svelte` boot / profile loading | Awaiting feedback |
| Launch · PIN lock | `boot-lock.html` | `PinLock` | Awaiting feedback |
| Launch · profile not reachable | `boot-error.html` (`READER_OPEN="slow"`: still starting) | profile start failure | Awaiting feedback |
| Library · View options | `library-display.html` | `LibraryDisplayPopover` | Awaiting feedback |
| Library · Filters | `library-filter.html` | Library filter popover (format or source, status, downloaded) | Awaiting feedback |
| Browse · Quick preview | `browse-preview.html` | `MangaPreview` | Awaiting feedback |
| Server and restore dialogs | `dialogs-system.html` | `SuwayomiUpdatePanel`, `FirstRunDependencies` | Awaiting feedback |
| Empty, error and loading states | `states.html` | `EmptyState, ErrorState, skeletons` | Awaiting feedback |
| Controls · states | `controls.html` | `ui/* controls` | Awaiting feedback |

Every settings section has its own mockup. They share one pattern, built by
`spage()`, `sgrp()` and `srow()` in `src/kit.js`: an Inter title with an inline
lede, then groups of label + description rows with the control on the right.
The groups fill the width in a grid (two columns on laptop screens, four on
wide monitors). Sync is its own section under System.

## What testing should check

- The serif (Newsreader) appears only on work titles, author names and the
  Home greeting. Every other heading, number and label is Inter.
- Work detail and the reader take the whole window, without the sidebar.
- The sidebar toggle (title bar, Ctrl B) collapses it to the icon rail at any
  window size: nav icons, shelf colors, the active-downloads count on the
  Downloads icon, the device with its sync dot and the settings gear all stay.
- Shelves show in the sidebar only while the Library is open, and only those of
  its open tab (Comics or Books).
- Each screen holds up at 1024×640, 1440×900 and 1920×1080: the sidebar starts
  as the icon rail below 1180px, the reader shows two pages from 1600px, work
  detail adds an About column on wide windows, grids add columns instead of
  growing covers, and settings groups fill the width.
- Dialogs match their content: confirm 400px, rows with controls 480–560px,
  palette 760px with a preview pane (600px without it under 1100px), menus 236px, Activity 340px, toasts 280–420px.
- Library counts are plain numbers: accent for unread, mint for downloaded,
  with no icons.
- No boxes, panels or dividers on app screens. Only transient layers (menus,
  dialogs, palette, toasts, Activity) are raised surfaces.
- No round controls. Buttons, toggles, checkboxes and swatches are rounded
  rectangles. Only 6px status dots are circles.
- One filled accent button per view, at most.
- Home shows one cover and no source icons or flags beside titles.
- Text and numbers line up on a shared left edge; counts are not repeated in
  two places on the same screen.
- Library switches between Comics and Books with the typographic `.kind`
  switch beside the title, with the count of each.
- Empty, error, offline and loading states are text and one action, never an
  illustration in a box (`states.html`).
- Every control shows hover, pressed, keyboard focus (2px accent outline, 2px
  out) and disabled (38% opacity) as in `controls.html`.
- The first run is the only cinematic screen; the setup steps after it use
  the plain app look.
- The night sky appears only on the launch screens (opening, PIN lock, profile
  error) and, dimmed, behind the first-run welcome. App screens and layers have
  no stars.
- The brand mark is the beveled lavender SVG drop (no slate tile, no corner radius, no glow):
  22px in the sidebar brand, 26px in the first-run top bar, 84px on the welcome,
  72–96px on the launch screens. Below 32px it is one pre-shrunk image. On the
  opening screen it assembles; on the welcome the crescent opens and a light
  crosses it.
