# Epigraph Desktop — Design System

This file is the visual authority for the desktop frontend redesign. `AGENTS.md` holds the engineering rules, `CLAUDE.md` the agent workflow. When a screen and this file disagree, the screen is wrong.

## Brief

- **Product:** Epigraph is a desktop reading library: manga and comics through a managed Suwayomi server, web novels through plugin sources, and local EPUB/PDF books, with downloads, a reader, and sync to the Android app.
- **Who uses it:** one person and their own collection, often for hours, often at night.
- **Primary job of the chrome:** get out of the way of covers and text. The collection is the only loud thing on screen.
- **Platform:** Tauri v2 on Windows (WebView2) first, macOS (WKWebView) second. Frameless window, default 1280×800, minimum 800×600.
- **Themes:** `nocturne` is the default and the reference: lunar graphite with a faint violet cast and a lavender accent. The dark tables below *are* Nocturne. `light` is a first-class sibling with the same violet family. The other built-in themes (`dark`, `amoled`, `midnight`, `warm`, `high-contrast`, `light-contrast`) and user themes map onto the same role tokens.
- **Visual references:** Things 3 (calm hierarchy, whitespace as structure), Linear (density, tonal regions, quiet hover controls), Bear (typography-led reading comfort), Apple Books on macOS (covers as the only imagery).
- **Character in one line:** a quiet, moonlit graphite reading room: violet-tinted neutrals, one lavender accent, and covers supplying everything else.

## Principles

1. **Tone, not boxes.** Regions are separated by 2–4% lightness, groups by whitespace, items by alignment. A border is the last resort, never the first.
2. **Three levels of ink.** Every piece of text is exactly one of: data (100%), metadata (55%), section label (35%). No fourth gray.
3. **Proximity carries grouping.** 6–8px inside a group, 32–40px between groups. If two things need a line between them, first try more space.
4. **Controls appear when wanted.** Secondary actions are invisible at rest and fade in on hover or keyboard focus.
5. **Native, not web.** System type, default cursor, no hover lift, no page-load choreography, no marketing voice.
6. **Covers are the color.** UI neutrals carry only the faint Nocturne violet cast (chroma ≤ 0.012, hue 290); the single lavender accent marks focus, selection and progress.

## Color tokens (oklch)

Defined once as role tokens on `:root` (dark) and `[data-theme="light"]`. Components use only role tokens, never raw values, never hex. Region steps are ~0.02 L (≈2–4% perceived lightness) apart.

### Dark — Nocturne (default)

| Token | Value | Use |
|---|---|---|
| `--ep-bg-sidebar` | `oklch(0.175 0.009 290)` | Sidebar and title bar (one continuous tone) |
| `--ep-bg-canvas` | `oklch(0.195 0.009 290)` | Main content canvas |
| `--ep-bg-panel` | `oklch(0.215 0.010 290)` | Inspector / detail side panel |
| `--ep-bg-overlay` | `oklch(0.250 0.012 290)` | Menus, popovers, dialogs, toasts (transient only) |
| `--ep-ink` | `oklch(0.93 0.010 300)` | Base ink; the three levels derive from it |
| `--ep-ink-1` | `oklch(0.93 0.010 300 / 1)` | Data: titles, values, body |
| `--ep-ink-2` | `oklch(0.93 0.010 300 / 0.55)` | Metadata: author, counts, dates, icons at rest |
| `--ep-ink-3` | `oklch(0.93 0.010 300 / 0.35)` | Section labels, placeholders, disabled |
| `--ep-line` | `oklch(0.93 0.010 300 / 0.07)` | Hairline divider (5–8% band) |
| `--ep-hover` | `oklch(0.93 0.010 300 / 0.04)` | Row / control hover fill |
| `--ep-pressed` | `oklch(0.93 0.010 300 / 0.07)` | Pressed / active fill |
| `--ep-accent` | `oklch(0.78 0.095 293)` | Nocturne lavender: focus ring, progress, primary action text |
| `--ep-selected` | `oklch(0.78 0.095 293 / 0.16)` | Selected row / item fill |
| `--ep-ok` | `oklch(0.79 0.09 157)` | Status dot: complete, online |
| `--ep-warn` | `oklch(0.82 0.07 81)` | Status dot: paused, pending, update available |
| `--ep-danger` | `oklch(0.71 0.10 359)` | Status dot and text: failed, offline, destructive |
| `--ep-info` | `oklch(0.74 0.10 270)` | Status dot: in progress, syncing |

### Light

| Token | Value |
|---|---|
| `--ep-bg-sidebar` | `oklch(0.955 0.006 295)` |
| `--ep-bg-canvas` | `oklch(0.985 0.003 295)` |
| `--ep-bg-panel` | `oklch(0.968 0.005 295)` |
| `--ep-bg-overlay` | `oklch(0.995 0.002 295)` |
| `--ep-ink` / `--ep-ink-1` | `oklch(0.22 0.012 295)` |
| `--ep-ink-2` | `oklch(0.22 0.012 295 / 0.55)` |
| `--ep-ink-3` | `oklch(0.22 0.012 295 / 0.35)` |
| `--ep-line` | `oklch(0.22 0.012 295 / 0.07)` |
| `--ep-hover` | `oklch(0.22 0.012 295 / 0.04)` |
| `--ep-pressed` | `oklch(0.22 0.012 295 / 0.07)` |
| `--ep-accent` | `oklch(0.50 0.13 294)` |
| `--ep-selected` | `oklch(0.50 0.13 294 / 0.12)` |
| `--ep-ok` / `--ep-warn` / `--ep-danger` / `--ep-info` | `oklch(0.56 0.11 157)` / `oklch(0.64 0.12 75)` / `oklch(0.55 0.15 5)` / `oklch(0.54 0.12 270)` |

In light, the canvas is the brightest region and the sidebar the darkest; in dark, the panel is the brightest. Either way the step is ~0.02 L. Light is a cool near-white with the same faint violet cast, not cream and not pure gray.

### Theme mapping

- The existing theme engine (`src/styles/tokens.css`, `builtin-themes.generated.css`, `scripts/generate-builtin-themes.mjs`, the Theme Editor and user themes) stays. The `--ep-*` roles are added as a semantic layer each theme fills; legacy tokens are re-pointed at them screen by screen, then removed when no consumer remains.
- `high-contrast` and `light-contrast` raise the ink levels to 100% / 75% / 60% and the line to 16%. `amoled` sets sidebar/canvas to pure black and keeps the panel step. `dark` drops the neutrals' chroma to 0.003. `midnight` moves the neutral hue to 265 with chroma 0.02. `warm` moves neutrals to hue 70 and the accent to amber `oklch(0.75 0.09 80)`. Nothing else changes.
- Reader surfaces (`--font-family-reader`, page background, TTS highlight) keep their own reader-theme tokens and are outside this table.

## Typography

- **UI face:** `"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "SF Pro Text", "Cantarell", "Ubuntu", sans-serif`. The bundled Manrope/DM fonts leave the UI chrome.
- **Reading face:** Literata (existing `--font-family-reader`), only inside readers and long-form descriptions.
- **Numbers:** `font-variant-numeric: tabular-nums` on every count, progress, size, date, and table column.
- **Case:** sentence case everywhere, including section labels. No `text-transform: uppercase`, no tracked-out eyebrows.

| Role | Size / line | Weight | Ink |
|---|---|---|---|
| Page title (one per canvas) | 20 / 26px | 600 | `--ep-ink-1` |
| Pane / group title | 15 / 20px | 600 | `--ep-ink-1` |
| Body, row title (base) | 13 / 18px | 400 (500 for row titles) | `--ep-ink-1` |
| Metadata | 12 / 16px | 400 | `--ep-ink-2` |
| Section label | 11 / 14px | 600 | `--ep-ink-3` |

No other sizes in the chrome. Weight, not color, separates a title from its body; ink level, not size, separates data from metadata.

## Space and layout

- **Grid:** 4px. Allowed steps: 2, 4, 6, 8, 12, 16, 24, 32, 40.
- **Grouping 1:4–1:5:** inside a group 6–8px; between groups 32–40px; page title to first group 24px.
- **Gutters:** canvas side padding 24px (16px under 960px width); never more than 40px anywhere inside the app.
- **Rows:** 28px compact (sidebar, menus), 32px standard lists, 56px rows with a thumbnail.
- **Grid of covers:** 2:3 covers, min column 132px, column gap 16px, row gap 24px, 6px from cover to title, 2px from title to metadata.

```
┌──────────────┬───────────────────────────────────────────┬────────────────┐
│ title bar (drag region, same tone as sidebar)    ─  ▢  ✕ │                │
├──────────────┼───────────────────────────────────────────┤                │
│ sidebar      │ canvas                                    │ panel          │
│ L 0.175      │ L 0.195                                   │ L 0.215        │
│ 220px        │ scrolls on its own                        │ 320px,optional │
│              │ Page title                                │                │
│ Library      │                                           │                │
│ Search       │ ▢ ▢ ▢ ▢ ▢   covers                        │                │
│ Downloads    │                                           │                │
│              │ Section label                             │                │
│ Collections  │ row · row · row                           │                │
└──────────────┴───────────────────────────────────────────┴────────────────┘
```

No borders between sidebar, canvas and panel: the tonal step is the edge. A single `--ep-line` hairline is allowed on one side when two adjacent regions share a tone (for example, a sticky toolbar over scrolled content, shown only while scrolled).

## Anti-box policy and quiet separation

### Forbidden

- A container that wraps a section, list, form or group with a border, fill or radius ("card"). This includes settings groups, dashboard tiles, empty-state frames and stat blocks.
- Pills and capsules: `border-radius: 999px` / `9999px` / `50%` on anything with a background or border, except the 6px status dot and circular avatars.
- Static shadows: any `box-shadow` / `drop-shadow` on elements that are always on screen.
- Decorative gradients: any `linear-gradient` / `radial-gradient` that is not a legibility scrim over a cover or artwork.
- Landing-page padding: section padding above 40px, centered hero blocks, oversized headings.
- Four-sided borders around a block. Dividers never close all four sides.
- More than three gray levels of text; mixing a size change and an ink change for the same distinction.
- Tracked ALL-CAPS labels, `A · B · C` meta strings, `→` appended to buttons, numbered markers on content that is not a sequence.

### Required substitutes

- **Grouping:** proximity on the 1:4 scale above, plus a section label (11px, 35% ink, sentence case) when the group needs a name.
- **Regions:** background lightness steps of 2–4% only (`--ep-bg-sidebar` / `-canvas` / `-panel`).
- **Hierarchy:** the three fixed ink levels with a 13px base and tabular numbers.
- **Status and categories:** plain text plus a 6px dot in the status color, no background, 6px gap. Categories and tags are 55% text, separated by commas or space, never chips.
- **Dividers:** 1px, `--ep-line` (5–8% opacity), one side only, inset to the text column.
- **Secondary actions:** `opacity: 0` at rest, `opacity: 1` on row `:hover`, `:focus-within`, selection, or `:focus-visible`, over 120ms `ease-out`. They keep their layout space (no shift), stay in tab order, and an action that is the only path to a task is never hidden.

### Allowed exceptions

- Transient floating layers (context menu, popover, dialog, toast, tooltip) use `--ep-bg-overlay`, an 8px radius, one `--ep-line` hairline, and the single `--ep-shadow-overlay` token. They exist only while open.
- Text inputs: one 1px `--ep-line` bottom edge or a `--ep-hover` fill with a 6px radius; the focus ring replaces either.
- Cover art: 4px radius and an inset 1px hairline at 6% so light covers do not dissolve into the canvas. No shadow.
- Readers and the first-run experience are out of scope; first run may stay cinematic.

## Controls

- **Buttons:** text buttons by default (13px, 500, `--ep-ink-1`); the one primary action per view uses `--ep-accent` text, or an accent fill only in dialogs. 28px high, 6px radius, fill only on hover (`--ep-hover`) or press (`--ep-pressed`).
- **Icon buttons:** 28×28 hit area, 16px Phosphor icon (regular weight), `--ep-ink-2` at rest, `--ep-ink-1` on hover.
- **Focus:** 2px `--ep-accent` outline, 2px offset, only on `:focus-visible`.
- **Selection:** full-row `--ep-selected` fill, 6px radius, inset 4px from the region edge, no border.
- **Cursor:** `default` on buttons, rows, tabs and menu items; `text` in inputs; `pointer` only on real hyperlinks to the web.
- **Toggles, checkboxes, segmented controls:** native-sized (toggle 26×16), accent when on, `--ep-ink-3` track when off; segmented controls are text with an accent underline, not a pill track.

## Motion

- Hover and reveal: 120ms `ease-out`. Panels and popovers: 160ms `var(--ui-out)`. Nothing over 240ms in the chrome.
- No entrance animation on page load or navigation, no hover lift or scale, no parallax.
- `prefers-reduced-motion: reduce` turns all chrome motion into instant state changes.

## Content voice

Sentence case, plain verbs, the user's words ("Downloads", not "Download queue manager"). Errors state what happened and one next step. Empty states are a single line of 55% text plus at most one action, left-aligned in the canvas, without an illustration frame.

## Review checklist (run on every screenshot)

1. Any element whose border, fill or shadow wraps a group? Remove it; rebuild the grouping with space.
2. Any pill or chip? Replace with text plus a 6px dot.
3. More than three text grays, or a size other than 11/12/13/15/20? Fix.
4. Can the sidebar, canvas and panel be told apart only by tone? They must.
5. Are secondary actions hidden at rest and visible on hover and keyboard focus?
6. Gutters and gaps on the 4px scale; nothing above 40px?
7. Numbers tabular; labels sentence case; no `→`, no `·` chains?
8. Holds at 1280×800 and 800×600, in dark and light?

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
