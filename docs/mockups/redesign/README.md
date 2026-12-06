# Redesign mockups

The chosen mockup for each screen of the desktop redesign. These files are the
reference for building the real Svelte screens and for testing them afterwards.
Open `index.html` to see every page side by side; the tabs at the top switch the
thumbnails between 1024×640, 1280×800, 1440×900 and 1920×1080.
`showcase.html` is the animated presentation of the whole set: an autoplay tour,
the screen hierarchy, a live resolution demo, the collapsible sidebar, a gallery
with a lightbox (← → to switch screens, 1–4 to switch resolution) and the main
rules. It embeds every page, so it works as a single file.
`app.html` is the clickable prototype: one window that starts at the launch screen,
runs the first run once, then lets you click through the app as if it were real
(sidebar, covers, Resume, rows, tabs, Settings, Back / Forward, Ctrl K, Ctrl B). F2
opens a map of every screen, including the layers and boards that have no click path.
The click map lives in `src/app.html` (`RULES`); add a rule when a page gains a link.

Each page is one self-contained HTML file. It fills the browser window, so
resizing the window shows how the screen adapts. Edit the sources in `src/` and
rebuild:

```sh
node build.mjs                 # writes <page>.html here
node build.mjs <dir>           # also writes fixed-size previews into <dir>:
                               # <page>@1024.html, <page>@1440.html, <page>@1920.html
node build.mjs <dir> settings  # only pages whose file name starts with "settings"
```

A full build (no prefix) also regenerates `showcase.html` and `app.html` from their sources in `src/`.
A source file that holds only `<!--VARIANT base.html open="state" title="Title"-->`
builds `base.html` opened in that state (it sets `window.READER_OPEN`), so
`library-display.html`, `library-filter.html`, `library-sort.html`, `library-updates.html`, `library-history.html` and `browse-preview.html` stay in sync with their base page.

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
- **Settings**: the sidebar turns into the settings section list; the title bar's back arrow leaves it (no second Back).
- **Alignment grid** (2026-12-06): every sidebar row puts its icon (or recent
  cover) on one column centered at x 35 and its label at x 58; group labels and
  the Settings title start at x 28; counts and head icons end at x 210. Header
  tools center on the header text and their last icon ends on the content edge.
  See DESIGN.md › Sidebar.
- **Focus screens** (work detail, reader): the whole window, no sidebar. Back
  and a breadcrumb sit in the title bar.
- **Layers** (dialogs, menus, palette, Activity, toasts): sized to their
  content, never stretched to the window.

## Pages

| Screen | File | Real component | Status |
|---|---|---|---|
| Home (dashboard) | `home.html` | `pages/Home.svelte` | Approved 2026-12-02 (soft-rect Resume button). Greeting in kagikakko 「Good evening.」, the words inside in Shippori Mincho (user, 2026-12-06). No sidebar Recently read: the hero and In progress already show those works (2026-12-06) |
| Library | `library.html` | `pages/Library.svelte` | Approved 2026-12-06 (user, all current screens). The "Continue reading" hero stays (user, 2026-12-02). Header on one baseline: Comics/Books, counts, Recently read; the View icon's ink ends on the grid edge (2026-12-05). Sort label opens the Sort window and reorders the grid; toolbar icons without squares (2026-12-05). Sidebar Recents (as on Android): Updates and History by default, + in the group head adds one (named in place, its rule set in the Filter menu); a recent lays the wall out as a timeline (day rail with a hairline per day, List shows day headings), a shelf only filters; groups show 4 rows then "N more", rows reorder by drag, a lock in the head freezes the order; the open item's name and × sit on the right beside the tools; Comics/Books counts centered on the label; cover light hugs the lit cover (a faint spill past its sides, 28px above and below, at least 20px clear of the canvas edge so it never reaches the sidebar), so no glow sits behind the featured title (its hue gradient stays); Settings alone at the sidebar foot, sync moved to a phone indicator in the title bar (2026-12-06). Refresh library (user, 2026-12-06): the first toolbar control, icon plus label on the sort baseline, opens the Refresh dialog (Ctrl R); while running the slot shows "Checking 96 of 142" with ×, then "+30 new chapters"; each change lifts the old label out and eases the width (`library-refresh.html`, `library-refreshing.html`) |
| Library · Updates | `library-updates.html` | `pages/Library.svelte` (recents) | New (2026-12-06): works with new chapters, newest first, on the day timeline, "N new · when" under each cover |
| Library · History | `library-history.html` | `pages/Library.svelte` (recents) | New (2026-12-06): works with progress, last read first, on a dense day timeline (a short day shares its row), "Chapter N · when" under each cover; "History · last read first ×" on the right beside the tools |
| Sidebar collapsed | `library-rail.html` | `Sidebar.svelte` (rail state), title-bar toggle | Approved 2026-12-06 (user, all current screens). Hero matches the Library (2026-12-06): continue ribbon, no "Continue reading" eyebrow over a Resume button |
| Work detail (full screen) | `series.html` | `pages/SeriesDetail`, `NovelDetail`, `BookDetail` | Approved 2026-12-06 (user, all current screens). Continue ribbon + extension on the facts line (user, 2026-12-04). Chapter list: quiet tabular numbers, regular titles (read ones dimmed), the Chapters header row starts level with the cover's top (2026-12-05). Chapters header: title, count and two quiet buttons (Mark all read / Mark all unread, ⇅ Newest first) on one baseline, the caret ending on the column edge with the unread count and the status column (2026-12-05). The current row reads "Page 12", not "Continue · page 12": the ribbon is the one Continue (2026-12-06). Link as same series (2026-12-06): ⋯ opens the menu (`series-more.html`), the M 520 picker with Link / Linked rows (`series-link.html`), and the "Same series" fact with Unlink (`series-linked.html`) |
| Work detail · chapter list options | `series-view.html` | `pages/SeriesDetail` | Approved 2026-12-06 (user, all current screens). Chapter list popover in the window surface (lit hairline, stars, titled head with Reset): Sort segments, Scanlator select, Unread / Downloaded / Bookmarked only toggles (2026-12-05) |
| Work detail · not started | `series-unread.html` | `pages/SeriesDetail` | Approved 2026-12-06 (user, all current screens) |
| Work detail · opened from a migration | `series-migrating.html` | `pages/SeriesDetail` | Approved 2026-12-06 (user, all current screens). Opened by a click on a card in either migration dialog (or ⋮ Open details): the crumb names the migration and the target extension, the usual Back reopens the dialog exactly as it was, with no extra bar; the entry shows as not in the library. The flow plays in `migrate-flow.html` (2026-12-05) |
| Migrate · open a work and come back (animated) | `migrate-flow.html` | `MassMigrateModal`, `pages/SeriesDetail` | Approved 2026-12-06 (user, all current screens). 11s loop over the built pages: pointer on a card, click opens the work, Back returns to the dialog as it was while the search went on (21 > 22 of 24). Uses `migrate-results-idle/peek/back.html` (2026-12-05) |
| Work detail · untitled chapters | `series-untitled.html` | `pages/SeriesDetail` | Approved 2026-12-06 (user, all current screens) |
| Reader (full screen) | `reader.html` | `reader/Reader.svelte`, `ReaderHud` | Approved 2026-12-06 (user, all current screens). Top bar trimmed to three buttons: Chapters, Reader and view, More (2026-12-06) |
| Browse · Search (for you) | `browse.html` | `pages/BrowseV3.svelte` (Search tab, before a query) | Approved 2026-12-06 (user, all current screens). Source-search field and Taste profile sit on the tab and chip baselines (2026-12-05) |
| Browse · Search results | `browse-search.html` | `pages/BrowseV3.svelte` (Search tab, keyword results) | Approved 2026-12-06 (user, all current screens) |
| Browse · Discover | `browse-discover.html` | `pages/BrowseV3.svelte` (Discover tab) | Approved 2026-12-06 (user, all current screens). Filter line's More caret ends on the content edge; genre picker in the window surface (2026-12-05). Genres as a three-column text list (2026-12-05, no pills): click to include (accent, check), again to exclude (rose, minus), Match Any/All track, hairline filter field; Tracker renamed Scores, More with a sliders icon (2026-12-05) |
| Sources | `sources.html` | `pages/SourcesView.svelte` (own sidebar section), `ExtensionSettingsPanel` | Approved 2026-12-06 (user, all current screens). Tabs Installed and Available only: pending updates stay at the top of Installed (2026-12-06) |
| Downloads | `downloads.html` | `pages/Downloads.svelte` | Approved 2026-12-06 (user, all current screens). Rebuilt 2026-12-05: grouped by work in two columns (cover, serif title, one line per chapter, mint progress hairline on the one downloading, failed lines in rose with Retry), then Finished as small rows; Pause all as a text link; no tabs, no boxes, no rail |
| Settings · Appearance | `settings-appearance.html` | `settings/Settings.svelte` (appearance), `ThemeEditor` | Approved 2026-12-06 (user, all current screens). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Theme row (2026-12-06): the app's 8 built-ins plus 7 new ones and System, then saved themes and a New theme card, in one row; New theme also sits on the header line beside Import theme; that scrolls sideways with ‹ › arrows; Preview on hover; Accent changes only the current theme's accent. Six cards fill the content width, aligned with the groups; header items on one baseline. The Library group is gone (it repeated Settings › Library); Color, Text and Motion remain (2026-12-06) |
| Settings · Appearance · Saved theme menu | `settings-appearance-menu.html` | `settings/Settings.svelte` (appearance) | New (2026-12-06): the row scrolled to the saved themes, ⋮ open with Edit, Duplicate, Export and Delete |
| Theme preview | `theme-preview.html` | (new) | New (2026-12-06): the Library in Midnight with the title bar notice "Previewing Midnight", ‹ › to step themes, Use theme and Back; `#Forest` etc. opens any of the 15 themes. Stars and sky washes follow the theme (deeper hue stars on light themes) (2026-12-06) |
| Settings · Storage | `settings-storage.html` | `settings/Settings.svelte` (storage) | Approved 2026-12-06 (user, all current screens). Taking the most room list under the groups, usage bar grows in; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Download while reading, Also when marked read, Keep bookmarked chapters (2026-12-06) |
| Command palette | `palette.html` | `search/SearchPalette.svelte` (Ctrl K) | Approved 2026-12-06 (user, all current screens). Reworked to the dialog pilot 2026-12-05 |
| Migrate dialog | `migrate.html` | `MigrateModal`, `MassMigrateModal`, `NovelMigrateModal` | Made prettier and more organized (user, 2026-12-06), awaiting feedback: 900px, "Migrate The Lantern Keeper from MangaDex", one mass row (entry now > match picked, 88x132 covers), one search field with the source scope inside it, plain-word filters with the progress, the matches in two columns under a soft fade (round mark, 72x108 cover, extension first, the title only when it differs, chapters and difference), no outline on any cover (user, 2026-12-06: three columns and the cover outlines were rejected), mass footer note, Cancel / Keep both / Migrate. Before: two columns of 72x108 cards with the title on each (2026-12-06); earlier 720px with a ranked list and the round mark on the far right (2026-12-05) |
| Migrate novel | `migrate-novel.html` | `NovelMigrateModal` | Reworked with the Migrate dialog (2026-12-06), awaiting feedback. The comics dialog with novel sources: Royal Road > Scribble Hub, 6 matches in two columns, "All 8 novel sources" (user, 2026-12-06) |
| Book to novel | `migrate-book.html` | `BookToNovelModal` | Reworked with the Migrate dialog (2026-12-06), awaiting feedback; the book is the left entry. The same dialog: "Continue Salt & Static as a novel", filters All / Same title / Resumes exactly, each match says on its own line where reading resumes; the book stays; Add novel (user, 2026-12-06) |
| Dialogs board | `dialogs.html` | confirm delete, shelves, `TrackingPanel`, `LibraryShareModal` | Approved 2026-12-06 (user, all current screens). Pilot approved (2026-12-05): no close X or Done, Esc or a click outside closes; lit top hairline, corner stars, Esc/Enter hints; also `library-confirm.html`, `series-tracking.html`. Shelves popover in the shared menu style (2026-12-05) |
| Menus, Activity, title bar notices (replace toasts) | `menus-toasts.html` | `ContextMenu`, `DetailDownloadMenu`, `ActivityOverlay`, `Toaster` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05). All menus share one style (238px, 34px items, 1px separators); Activity is the same panel the bell opens (`library-activity`), shown in place: tabs All / Updates / History / System under one gliding pill, Clear with a second-click confirm (2026-12-06; redrawn the same day) |
| Activity (the bell) | `library-activity.html`, `library-activity-updates.html`, `library-activity-history.html`, `library-activity-system.html` | `ActivityButton.svelte`, `ActivityOverlay.svelte`, `RecentActivity.svelte` | 2026-12-06. The bell in every title bar opens Activity as a 400px titled layer under it, not a full overlay. Redrawn the same day: revealed from the bell's corner with a row stagger, "N new" in the head, one gliding tab pill (←/→ switch), covers and tinted glyph wells, the when on the title line (× on hover), unseen dots, height morph between tabs, slide-out Dismiss, Retry that turns into a mint check and the arriving row, cascade Clear, centered empty states. Every motion ≤240ms. Opening it marks everything read |
| Feedback in place (pilot, replaces toasts) | `feedback.html` | `Toaster` (removed), `ActivityOverlay` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-04). Menu in the shared menu style (2026-12-05) |
| Home with work running (in-place feedback) | `home-working.html` | `HomePage`, `Sidebar` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05) |
| Home needing attention (failed update, app update) | `home-attention.html` | `HomePage`, `TitleBar` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05) |
| Sync details (opened from the title bar phone) | `home-sync.html` | title bar sync indicator, new Sync details dialog | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05); reworked to the dialog pilot. Sync audit (2026-12-05): bare device icon, mint connection dot, Settings shows Off when it is off in What syncs, foot has All details (opens Settings · Sync · Device details) and Pause sync |
| Sync details · Waiting for a source | `home-sync-missing.html` | title bar sync, Sync details, `syncd_modal_notFoundWorks` | Approved 2026-12-06 (user, all current screens). Works this computer could not find appear in the Sync window, not on the Sync page: amber "· 4 waiting for a source" on Library, then rows with Install and Find in another source. |
| Sync details · Inactive device | `home-sync-inactive.html` | title bar sync, Sync details, `syncd_modal_pairedDeviceInactive` | Approved 2026-12-06 (user, all current screens). The title bar phone has a rose dot (hover: Galaxy Tab S7 · "Inactive · pair again"); Sync details says not syncing since 30 days without use, every category waiting, Pair again as the primary action (pairs the same device; the dot turns mint). |
| Browse with no taste profile | `browse-noprofile.html` | `BrowsePage` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05) |
| Empty library | `library-empty.html` | `LibraryPage` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05). No "See more in Browse" under Popular (Browse your sources is right above) and no Updates count in the sidebar (2026-12-06) |
| Browse with an empty library | `browse-nolibrary.html` | `BrowsePage` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05) |
| Library after a removal, undo in the title bar | `library-removed.html` | `LibraryPage`, `Toaster` | Approved 2026-12-06 (user, all current screens). Pilot (user, 2026-12-05) |
| Library · Books | `library-books.html` | `pages/Library.svelte (Books)` | Approved 2026-12-06 (user, all current screens). Add files and the sort label on the header baseline (2026-12-05) |
| Book detail · full screen | `book.html` | `pages/BookDetail.svelte` | Approved 2026-12-06 (user, all current screens). Continue ribbon with the last line read (user, 2026-12-04). Contents header like work detail: count, quiet Search and Bookmarks on one baseline; list fonts match the chapter list (2026-12-05) |
| Book detail · not started | `book-unread.html` | `pages/BookDetail.svelte` | Approved 2026-12-06 (user, all current screens) |
| Novel detail · full screen | `novel.html` | `pages/NovelDetail.svelte` | Approved 2026-12-06 (user, all current screens). Comic detail layout with book details: last line read in the ribbon, reading time and words per chapter, Hardcover first in tracking (user, 2026-12-06) |
| Novel detail · not started | `novel-unread.html` | `pages/NovelDetail.svelte` | Approved 2026-12-06 (user, all current screens) |
| Novel detail · chapter list options | `novel-view.html` | `pages/NovelDetail.svelte` | Approved 2026-12-06 (user, all current screens) |
| Novel reader · typography and TTS | `reader-text.html` | `reader/NovelReader, ReaderTypography, TTS` | Approved 2026-12-06 (user, all current screens). Read aloud joins the progress line, no player box; reads by paragraph, others dim; Text panel = app options; Chapters panel shows % read instead of pages (2026-12-06); one Aa button with Text · Reading · Voice tabs: saved Style picker and Margins in Text, Auto-scroll, Brightness, Translate and next chapter in Reading, read aloud in Voice (pilot, 2026-12-06) |
| Book reader · Contents | `reader-book.html` | `reader/BookReader.svelte` (EPUB) | Approved 2026-12-06 (user, all current screens). New (2026-12-06): the list button opens Contents, the book's own table of contents (parts and chapters, where each starts as % for EPUB or page for PDF, current marked, no dates or downloads). Top bar: Contents, Aa (Text, Layout, Reading, Voice) and More (2026-12-06) |
| Reader · Options open | `reader-options.html` | `reader/ReaderSettings popover` | Approved 2026-12-06 (user, all current screens). Options follow the app; hierarchy pass: tiles, plain rows, whitespace groups, no headings or hint lines, Preload and Downloads moved to Settings (2026-12-06) |
| Reader · reading | `reader-calm.html` | `reader/Reader.svelte`, `ReaderHud` | Approved 2026-12-06 (user, all current screens). Bars faded while reading; only a progress hairline (user, 2026-12-06) |
| Reader · its own window | `reader-window.html` | `reader/DetachedReaderApp.svelte` | Approved 2026-12-06 (user, all current screens). New (user, 2026-12-06): the same reader in a window of its own over the main one; More drops Open in its own window |
| Reader · long strip | `reader-strip.html` | `reader/Reader.svelte` (longstrip, auto next chapter) | Approved 2026-12-06 (user, all current screens). New (user, 2026-12-06): the next chapter is appended below; between them, the chapter that ended and the one that begins; the bar follows the chapter in view |
| Reader · chapter end | `reader-end.html` | `reader/Reader.svelte` (chapter end) | Approved 2026-12-06 (user, all current screens). Paged styles only, not Strip (user, 2026-12-06). Decluttered: was, next title, Continue, 5 s line; no cover or bottom bar |
| Reader panels · Comics | `reader-panels.html` | `reader/ReaderSettings, ImageFilters, ChapterList, ReaderMenu` | Approved 2026-12-06 (user, all current screens). Panels and More menu are frosted sheets: no hairline, stars or ring; Reader, View (zoom, brightness) and More follow the app; hierarchy pass with single, double and long strip options (2026-12-06); Reader and View merged into one panel with two tabs, the page style kept across tabs (2026-12-06) |
| Reader panels · Novels and books | `reader-panels-text.html` | `reader/ReaderTypography, TTS, PdfOptions, EpubLayout` | Approved 2026-12-06 (user, all current screens). Nine app themes, app TTS, PDF reflow and EPUB flow; hierarchy pass: theme name under the swatches, A − 18 + A size, hints as tooltips; novel Chapters with % read, book Contents for EPUB and PDF (2026-12-06); novel Aa panel shown on all three tabs (2026-12-06); books join the Aa panel with Text, Layout (Page for PDF), Reading and Voice tabs, replacing the separate Text, EPUB layout and Read aloud panels (2026-12-06) |
| Command palette · results | `palette-results.html` | `search/SearchPalette.svelte (query)` | Approved 2026-12-06 (user, all current screens) |
| Taste insights | `taste.html` | `recommendations insights modal` | Approved 2026-12-06 (user, all current screens). Reworked to the dialog pilot 2026-12-05 |
| More dialogs | `dialogs-more.html` | `ImportModal, RefreshModal, ExtensionSettingsPanel` | Approved 2026-12-06 (user, all current screens). Reworked to the dialog pilot 2026-12-05. The invented "Read as a novel" card was removed (2026-12-06): the app's To novel flow is the book variant in `migrate.html`. Refresh library gains a Don't ask again check; Settings · Library has Ask before refreshing to bring it back (2026-12-06). Refresh library reworked (user, 2026-12-06): Comics and Books only, with the categories updated and skipped shown read-only; categories are chosen in Settings · Library |
| Extension settings | `dialogs-extension.html` | `pages/ExtensionSettingsPanel.svelte` | New (2026-12-06), awaiting feedback: preferences with who owns them (Suwayomi managed, Synced with your devices for novel plugins, Read-only), Observed compatibility with the four stages and Check again running in place, preferences loading and failed. `dialogs-extension-checking.html` starts the check; `dialogs-extension-never.html` has none recorded |
| Migrate · results | `migrate-results.html` | `MassMigrateModal (results)` | Approved 2026-12-06 (user, all current screens). One vertical list in a 900px modal: old entry > new entry, each with a large cover, extension and chapters; colour on the difference marks what to review; titled "Migrate N works from <extension>"; 100x150 covers; a click on a card opens the work's page (the cover lifts on hover) and Back returns without losing progress; each row has the app's ⋮ menu with icons in three groups (Open details, Search manually · Migrate now, Copy now, Retry · Don't migrate in rose) (2026-12-05). Row ⋮ menu in the shared menu style (2026-12-05) |
| Migrate · novels | `migrate-results-novels.html` | `NovelMigrateModal (mass)` | Approved 2026-12-06 (user, all current screens). The mass results dialog for 7 novels from Royal Road (2026-12-06) |
| Settings · General | `settings-general.html` | `settings (general)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Previews level with their groups; every control works; finder and app card with live update check (2026-12-05). Redo setup's button reads Start, so the label and button no longer repeat each other (2026-12-06) |
| Settings · Keybinds | `settings-keybinds.html` | `settings (keybinds)` | Approved 2026-12-06 (user, all current screens). Reset all on the title baseline, ink on the content edge (2026-12-05). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows |
| Settings · Reader | `settings-reader.html` | `settings (reader)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Rows match the app's reader settings: Layout, Behavior, Fit and zoom (2026-12-06). Tabs Comics, Novels, Books swap in place; every app and mobile option the panels leave out lives here, grouped by look, turning pages and chapters (2026-12-06). Each tab's While reading group links to On-screen controls (2026-12-06) |
| Settings · Reader · Novels | `settings-reader-novels.html` | `settings (reader, novel)` | Approved 2026-12-06 (user, all current screens). New (2026-12-06): theme, type, column, reading, read aloud, translation; text preview. Mobile parity (2026-12-06): Side margins, Double-click / Right-click actions, OpenAI Instructions and Prompt, Ollama Prompt, Wait between requests, and an Advanced group opening Style presets, Find and replace, Custom CSS and JS |
| Settings · Reader · Books | `settings-reader-books.html` | `settings (reader, book)` | Approved 2026-12-06 (user, all current screens). New (2026-12-06): EPUB (flow, book styles, own text settings), PDF (fit, dark, reflow). Mobile parity (2026-12-06): Book scripts, Double-click / Right-click, Pitch |
| Settings · Appearance · Theme editor | `settings-appearance-theme.html` | `settings/ThemeEditor.svelte` | Pilot (2026-12-06): five base colors and four status colors, reader controls (HUD tab), every token folded; live preview with WCAG contrast. Opens from a saved theme's Edit or from New theme; the theme model was decided on 2026-12-06 (built-ins plus saved themes in one row) |
| Settings · Reader · Style presets | `settings-reader-presets.html` | `settings (reader, novel presets)` | Approved 2026-12-06 (user, all current screens). New (2026-12-06): sub-page from Novels → Advanced. Saved looks with an Aa swatch in their own theme and font; a click uses one and the page preview follows |
| Settings · Reader · Find and replace | `settings-reader-replace.html` | `settings (reader, novel replacements)` | Approved 2026-12-06 (user, all current screens). New (2026-12-06): text and regex rules with switches, one rule open for inline editing; the preview strikes the lines the rules remove |
| Settings · Reader · Custom CSS and JS | `settings-reader-code.html` | `settings (reader, novel custom code)` | Approved 2026-12-06 (user, all current screens). New (2026-12-06): CSS / JavaScript tabs, a quiet editor with line numbers, switchable snippets; the preview shows their effect |
| Settings · Reader · On-screen controls | `settings-reader-controls.html` (+ `-novels`, `-books`) | `settings (reader, overlays)` | Approved 2026-12-06 (user, all current screens). New (2026-12-06): where Progress, Brightness, Scrollbar and the Read aloud bar sit, and the top bar's buttons as draggable rows with switches (More always last). Preview: a mini reader with the overlays in lanes, then the top bar |
| Settings · Library | `settings-library.html` | `settings (library)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Preferred items per row as the same rail as the View popover (2026-12-05). Ask before refreshing under Library updates (2026-12-06). Comics to update and Books to update: category checks for Refresh and automatic updates, with an Each refresh checks preview (2026-12-06). Unread and downloaded counts joined Metadata overlays, moved from Appearance (2026-12-06) |
| Settings · Categories | `settings-categories.html` | `settings (categories)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows |
| Settings · Content | `settings-content.html` | `settings (content)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Preview shows only Browse (2026-12-06): the languages were a copy of the Source languages list |
| Settings · Tracking | `settings-tracking.html` | `settings (tracking)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows |
| Settings · Sync | `settings-sync.html` | `settings (sync), pairing` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Decluttered (2026-12-05): no status banner or group paragraphs, one Diagnostics row; Pair a device opens a dialog, the QR never shows inline. Device actions moved into a ⋯ menu (Pause sync, Forget device) instead of loose Unpair / Forget links. Status on the right next to Details and ⋯, platform under the name (2026-12-05). The ⋯ ink ends on the row links' edge; finder and section icons on the sidebar grid; no sidebar Back, the title bar's arrow leaves Settings (2026-12-06). Preview keeps only the connection (2026-12-06): the ticked list repeated the What syncs switches |
| Settings · Sync · Pair | `settings-sync-pair.html` | `settings (sync), pairing dialog` | Approved 2026-12-06 (user, all current screens). Pairing dialog matching the Android flow: path on the phone, QR, six-digit PIN renewing every 60 s, waiting state, Cancel (Esc) (2026-12-05) |
| Settings · Sync · Approve pairing | `settings-sync-approve.html` | `settings (sync), pairing approval` | Approved 2026-12-06 (user, all current screens). Approval step: six-digit code made from that one request ("418 207"), Deny / Pair centered; a denied request is gone and the next brings its own code (2026-12-05) |
| Settings · Sync · Approve a reinstalled phone | `settings-sync-again.html` | `settings (sync), pairing approval` | Approved 2026-12-06 (user, all current screens). A claim with the name and platform of a paired phone: one quiet line with a bare switch, off by default, to also forget the older pairing (2026-12-05) |
| Settings · Sync · Too many wrong PINs | `settings-sync-tries.html` | `settings (sync), pairing` | Approved 2026-12-06 (user, all current screens). After too many wrong PINs the PIN and QR renew at once and the foot says so with an amber dot (2026-12-05) |
| Settings · Sync · Join another computer | `settings-sync-join.html` | `settings (sync), SyncdConnectionPanel nearby desktops` | Approved 2026-12-06 (user, all current screens). Reached from a quiet "Join it" line under the QR. Nearby desktops as bare rows (mDNS), a pulsing "Looking on this network" line, Load QR image and Paste package as foot links (2026-12-06) |
| Settings · Sync · Join · PIN | `settings-sync-join-pin.html` | `settings (sync), host pairing` | Approved 2026-12-06 (user, all current screens). Six digits on baselines, caret slot in accent, Join enabled at six; a wrong PIN shakes in rose and asks for the current one (2026-12-06) |
| Settings · Sync · Join · Waiting | `settings-sync-join-wait.html` | `settings (sync), host pairing` | Approved 2026-12-06 (user, all current screens). Shows this request's six-digit code to match on the other computer; on approval the foot turns mint and the computer joins the device list (2026-12-06) |
| Settings · Sync · Join · Not approved | `settings-sync-join-fail.html` | `settings (sync), ui_hostPairingFailed` | Approved 2026-12-06 (user, all current screens). "Couldn't join Studio PC", why in one line, "Nothing was shared", Back and Try again (back to the PIN) centered (2026-12-06) |
| Settings · Sync · Phone cancelled | `settings-sync-gone.html` | `settings (sync), pairing approval` | Approved 2026-12-06 (user, all current screens). The phone gives up while its approval is open: back to a fresh QR and PIN with "Pixel 7a cancelled · nothing was shared" in the foot (2026-12-06) |
| Settings · Sync · Inactive device | `settings-sync-inactive.html` | `settings (sync), syncd_modal_pairedDeviceInactive` | Approved 2026-12-06 (user, all current screens). Dimmed name, why under it, rose dot "Inactive", Pair again in accent instead of Details; pairing again updates the same row; ⋯ only forgets (2026-12-06) |
| Settings · Sync · Device details · Works not found | `settings-sync-device-missing.html` | `device dialog, syncd_modal_notFoundWorks` | Approved 2026-12-06 (user, all current screens). Moved from the Sync page (user, 2026-12-06): the device's Details shows works waiting for a source as a sync result — amber count on Library, a "Waiting for a source" section with Install (applies, folds away) and Find in another source (Migrate). |
| Settings · Sync · Device details | `settings-sync-device.html` | `settings (sync), device dialog` | Approved 2026-12-06 (user, all current screens). Details on a paired device: expanded Sync details with Device, Pairing, Connection and History, Forget / Pause in the foot (2026-12-05) |
| Settings · Performance | `settings-performance.html` | `settings (performance)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows |
| Settings · Security | `settings-security.html` | `settings (security)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Rebuilt 2026-12-05: App lock, Local server, FlareSolverr (status on the group title), Proxy; previews level with their groups: lock line, server address with status dots, vertical route |
| Settings · About | `settings-about.html` | `settings (about)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Rebuilt 2026-12-05: This build as rows with values on the edge, Release history as rows with dates, Changelog link. No preview column (2026-12-06): version, update line and GitHub live in the sidebar app card. Update states and Suwayomi (2026-12-06): the Version line walks latest, checking, available (Install), downloading, ready (Restart now) and failed (`settings-about-update`, `-downloading`, `-ready`, `-failed`); a Suwayomi server group with Details opens the update dialog and runs its four steps (`settings-about-suwayomi`) |
| Settings · Developer | `settings-developer.html` | `settings (developer)` | Approved 2026-12-06 (user, all current screens). Live preview column on the right; app card at the sidebar foot (2026-12-05). Boxless pass (2026-12-05): text-only controls, accent underlines, no framed rows. Reader debug switch (2026-12-06) |
| First run · whole flow in one file | `firstrun-flow.html` | all onboarding steps; Continue / Back switch screens | Approved 2026-12-06 (user, all current screens) |
| First run · Welcome | `firstrun.html` | `onboarding/Welcome` | Approved 2026-12-06 (user, all current screens) |
| First run · Theme | `firstrun-theme.html` | `onboarding/SetupWizard (appearance)` | Approved 2026-12-06 (user, all current screens). No eyebrow over the title: the stepper already names the step (2026-12-06). New theme model (2026-12-06): the app's 8 themes, 7 extras and System in one row with ‹ ›, six slabs in view, gutters faded; `firstrun-theme-sepia.html` opens on Sepia |
| First run · Your data | `firstrun-begin.html` | `onboarding/SetupWizard (start)` | Approved 2026-12-06 (user, all current screens). No eyebrow over the title: the stepper already names the step (2026-12-06) |
| First run · Sources | `firstrun-sources.html` | `onboarding/SetupWizard (sources)` | Approved 2026-12-06 (user, all current screens). No eyebrow over the title: the stepper already names the step (2026-12-06) |
| First run · Trackers | `firstrun-trackers.html` | `onboarding/SetupWizard (trackers)` | Approved 2026-12-06 (user, all current screens). No eyebrow over the title: the stepper already names the step (2026-12-06) |
| First run · Library (add titles) | `firstrun-discover.html` | `onboarding/SetupWizard (discover)` | Approved 2026-12-06 (user, all current screens). No eyebrow over the title: the stepper already names the step (2026-12-06) |
| First run · Sync | `firstrun-sync.html` | `onboarding/SetupWizard (sync), pairing` | Approved 2026-12-06 (user, all current screens). Aligned with the Android pairing (2026-12-05): QR + six-digit PIN, then the six-digit request code with Deny / Pair (2026-12-05). No eyebrow over the title: the stepper already names the step (2026-12-06) |
| First run · Restore backups | `firstrun-backup.html` | `onboarding/SetupWizard (backup)` | Approved 2026-12-06 (user, all current screens). No eyebrow over the title: the stepper already names the step (2026-12-06) |
| First run · Ready | `firstrun-done.html` | `onboarding/SetupWizard (done)` | Approved 2026-12-06 (user, all current screens) |
| Launch · opening a profile | `boot.html` | `App.svelte` boot / profile loading | Approved 2026-12-06 (user, all current screens) |
| Launch · PIN lock | `boot-lock.html` | `PinLock` | Approved 2026-12-06 (user, all current screens) |
| Launch · profile not reachable | `boot-error.html` (`READER_OPEN="slow"`: still starting) | profile start failure | Approved 2026-12-06 (user, all current screens) |
| Library · View options | `library-display.html` | `LibraryDisplayPopover` | Approved 2026-12-06 (user, all current screens). Titled window: lit hairline, stars above the head, 300px (2026-12-05). Layout as drawn miniatures, items per row as a sliding track, toggle rows with subtitles; updates in place (2026-12-05). Reworked 2026-12-05: Layout as a tall sliding track with icons, short toggle labels, no subtitles. Quiet layer 2026-12-05: no title row or stars, "Layout" label, right edge on the button. Items per row as a subtle rail with dots per stop and the value beside the label; drag, click, wheel or arrows (2026-12-05) |
| Library · Filters | `library-filter.html` | Library filter popover (format or source, status, downloaded) | Approved 2026-12-06 (user, all current screens). Titled window with Reset in the head (replaces the footer link) (2026-12-05). 288px: "N shown" in the head, source and format rows with marks and counts, status as a sliding track, flags with subtitles (2026-12-05). Reworked 2026-12-05: hue dots or plain icons as marks, the picked row in accent text with no fill. Quiet layer 2026-12-05: no title row or stars; "N shown" and Reset on the first label; one kind of mark (hue dot, hollow ring for umbrella rows) |
| Library · Sort | `library-sort.html` | Library sort popover | Approved 2026-12-06 (user, all current screens). Sort by rows with a check on the current one, Order track that follows the sort, the grid reorders with tiles gliding (2026-12-05) |
| Browse · Quick preview | `browse-preview.html` | `MangaPreview` | Approved 2026-12-06 (user, all current screens). Dialog surface, no X: Esc or a click outside closes (2026-12-05) |
| Server and restore dialogs | `dialogs-system.html` | `SuwayomiUpdatePanel`, `FirstRunDependencies` | Approved 2026-12-06 (user, all current screens). Reworked to the dialog pilot 2026-12-05. Opened from Settings · About · Suwayomi server · Details (2026-12-06) |
| Empty, error and loading states | `states.html` | `EmptyState, ErrorState, skeletons` | Approved 2026-12-06 (user, all current screens). Setup states from SetupStatusCard (2026-12-06): preparing the profile, no usable sources (with the filter hint), search not ready |
| Controls · states | `controls.html` | `ui/* controls` | Approved 2026-12-06 (user, all current screens) |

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
  Downloads icon, the recents and the settings gear all stay. Sync lives in
  the title bar (phone with its status dot), outside the sidebar.
- Shelves show in the sidebar only while the Library is open, and only those of
  its open tab (Comics or Books).
- Each screen holds up at 1024×640, 1440×900 and 1920×1080: the sidebar starts
  as the icon rail below 1180px, the reader shows two pages from 1600px, work
  detail adds an About column on wide windows, grids add columns instead of
  growing covers, and settings groups fill the width.
- Dialogs match their content: confirm 440px, forms 520px, rows with controls 600px, Migrate 720px (matches), Taste insights 880px (charts), mass migration 900px (cover pairs) (all +10% from 1600px),
  palette 760px with a preview pane (600px without it under 1100px), menus 236px, Activity 400px, toasts 280–420px.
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
