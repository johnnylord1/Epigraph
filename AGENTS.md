# Epigraph Working Rules

## Project Shape

- Epigraph is a Tauri v2 desktop app, not Electron: Svelte 5 + TypeScript + Vite in `src/`, Rust/Tauri in `src-tauri/`, and WebView2 on Windows.
- Epigraph Mobile, the native Android client (Kotlin/Compose/SQLDelight), lives in `mobile/`. It is a separate Gradle build with its own rules in `mobile/AGENTS.md`; build it from `mobile/` (`./gradlew` there), never from the repository root. Keep Android code inside `mobile/` and desktop code outside it. A sparse checkout can hide `mobile/`; it is still in Git.
- This desktop repository may keep PC-hosted Core services and contracts used by mobile, including managed Suwayomi, Syncd, pairing, TLS, discovery, and secure LAN exposure.
- Manga/comics are backed by Suwayomi-Server over GraphQL. Books/novels have separate local/library paths; do not collapse those domains.
- For comics, Suwayomi is the catalog/library/chapter-state authority. Epigraph Core provides the authenticated, profile-scoped Suwayomi GraphQL proxy; Syncd stores complementary cross-device state such as comic history and page bookmarks. Do not create a second catalog by reading Suwayomi H2 or treating internal Suwayomi IDs as global Epigraph identities.
- Runtime/session scripts and policy live in `scripts/` and `docs/runtime-session-policy.md`. Use the managed runtime entry points there; do not open raw gates for routine UI inspection.

## Commands

- Web dev: `pnpm dev`
- Desktop dev: `pnpm tauri:dev` (debug builds use `%LOCALAPPDATA%\Epigraph-dev` Core port 4787 and Suwayomi ports 4577/4677 unless `--local-app-data-dir` or `EPIGRAPH_DEV_DATA_DIR` is given)
- Managed desktop gate: `pnpm tauri:dev:gate`
- Build frontend: `pnpm build`
- Test all Vitest projects: `pnpm test`
- Focused unit/jsdom tests: `pnpm test:unit -- <files>`
- Browser component tests: `pnpm test:browser`
- Tauri build: `pnpm tauri build --config src-tauri/tauri.conf.json`
- Automation build: `pnpm tauri build --no-bundle --config src-tauri/tauri.automation.conf.json`
- Whitespace check before finalizing edits: `git diff --check`
- There is no dedicated npm lint or typecheck script. Use focused Vitest coverage and `pnpm build`; run `npx svelte-check` only when useful for touched Svelte/TS areas and call out any pre-existing global noise.

## Change Rules

- Do what was asked: no rewrites of stable systems or flow redesigns unless requested. A refactor inside the task's scope is fine when it removes complexity or duplication; explain the tradeoff.
- Before changing UI behavior, confirm the data path and the Suwayomi/runtime state.
- Preserve upstream Apache-2.0 license files and attribution.
- Preserve local user changes. If the worktree is dirty, touch only files required for the task.
- Keep desktop UI changes out of Core/mobile work. Backend, protocol, lifecycle, and invisible bridge changes are allowed only when they preserve the existing desktop surface.
- Before each push, PR, or release, compare the final diff with relevant docs. Update `README.md`, `docs/`, `CHANGELOG.md`, `.github/SECURITY.md`, or `.github/CONTRIBUTING.md` if changed behavior, setup/configuration, Tauri/Core/Syncd contracts, migrations, security, compatibility, or support/release steps would make them stale.
- For shared Core/Syncd changes, review Android docs too. If no docs need edits, state `Documentation impact: none — <reason>` in the PR or final publication summary; do not document internal-only refactors.

## Product And Default-User Experience

- Design for the standard desktop user first. Routine flows should be understandable without knowledge of ports, PIDs, runtimes, sidecars, certificates, manifests, or internal directories.
- Keep technical complexity behind automatic behavior and progressive disclosure. Manual endpoints, raw logs, runtime state, and repair actions belong in an advanced or diagnostic surface, not the primary flow.
- Prefer safe defaults and one clear primary action. Add a setting, confirmation or status label only when it helps the user make a meaningful decision.
- Do not create application artifacts in Desktop, Documents, Downloads, or other common user folders without an explicit user action and destination choice.
- Store internal state only in the platform-standard application data location. Keep the minimum files required per profile and use stable, predictable ownership and names.
- Bound local growth: rotate logs, cap caches, remove temporary files after success or failure, and clean stale locks/manifests only after proving they are not owned by a live process.
- Generate diagnostic bundles only on explicit request. Redact credentials, tokens, cookies, QR payloads, private paths, and personal content before export.
- Backups, imports, downloads, and user-selected libraries are user data. Make their destination clear, never treat them as disposable cache, and never remove them during routine cleanup.
- Recover automatically when safe. Network loss, an occupied local port, a restarting service, or a temporary source failure should not force the user to understand infrastructure details.
- Present errors in user language with a short impact statement and a useful next action. Keep raw technical details available separately for diagnostics.
- Keep keyboard navigation, focus, contrast and readable loading/error states working in every flow you change.

## Implementation

- Keep production behavior separate from test harness concerns. Test-only ports, `runId` values, disposable profiles, fixtures, driver state, and artifact directories must not leak into the normal product UX or persistent user profile.
- Start, stop, reconnect, retry, restore, migration, and cleanup must be safe when repeated or interrupted.
- Treat ports and processes as owned resources. Allocate local ports automatically and without check-then-bind races, propagate the effective endpoint to dependent services, track child PIDs, and clean up only what the current operation created.
- Do not terminate processes solely by executable name, broad path pattern, or occupied port. Prove ownership through the process tree, runtime manifest, profile/run identifier, or another explicit lease.
- Write critical manifests and user state atomically (validate, temporary sibling, flush, replace) and keep or restore the last known-good state on failure. Persisted schemas need migration or rollback behavior.
- Errors that cross the Tauri boundary are structured and redacted.
- Application (Tauri) commands are accepted only from the `main` webview. The novel runtime host and external reader/login webviews run untrusted content and must use events or capability-scoped plugins, never new application commands.
- Every Syncd write that appends to `change_log` must also be broadcast after commit while holding `mutation_gate`; live streams resume by `server_version` and `Last-Event-ID`.
- Keep external-service states explicit: not configured, connecting, online, offline, unauthorized, incompatible, and failed should not collapse into an indefinite loading state.
- During transient failures, keep showing cached or last-known-good data and reconcile in the background without discarding local progress or library state.
- Add focused tests for the changed contract or regression, including failure, retry, interruption and cleanup paths when relevant, then run the checks for the affected modules.

## UI And Performance

- Preserve the current Nocturne visual language, spacing density, and desktop-first behavior unless the task is explicitly visual. Visual work follows `DESIGN.md` and the Frontend Redesign Contract below; screens already migrated to `DESIGN.md` must stay on it.
- User-facing text goes through Paraglide messages.
- Do not show destructive empty states for transient Suwayomi errors. Keep the last valid Library/Sources data when GraphQL readiness, reachability, or startup is uncertain.
- Avoid broad GraphQL queries, nested chapter loads, or eager full-library work on initial render. Prefer cached/local data first and refresh in the background where the current architecture supports it.
- Covers, thumbnails, and backdrops must fail to stable placeholders and retry when source/cache generation changes; do not leave broken images or alt text visible.

## Frontend Redesign Contract

The frontend is being rebuilt screen by screen to the native desktop design in `DESIGN.md`. These rules apply to every new or refactored screen and component.

### Locked stack

- Svelte 5 (5.54 installed; `@sveltejs/vite-plugin-svelte` 4), TypeScript, Vite 5, pnpm 10. No SvelteKit: there are no routes; navigation is `store.navPage` in `src/store/state.svelte.ts`.
- Styling is plain CSS with custom properties (`src/styles/*.css` plus component `<style>` blocks). There is no Tailwind; do not add it or any CSS framework or UI kit. Where `DESIGN.md` or older notes use utility names such as `h-screen` or `opacity-0`, write the equivalent CSS.
- Runes only: `$state`, `$derived`, `$effect`, `$props`, `$bindable`. Events as attributes (`onclick`, `onkeydown`), children and slots as snippets (`{#snippet}`, `{@render children()}`), callback props instead of dispatched events.
- Forbidden Svelte 4 syntax: `export let`, `$:`, `on:click` and other `on:` directives, `<slot>`, `$$props`/`$$restProps`, `createEventDispatcher`, and `svelte/store` stores for component state.

### Tauri bridge

- `.svelte` files never import `@tauri-apps/*` or `tauri-plugin-drpc`, statically or with `import()`. They call typed functions from `src/lib/bridge/`.
- `src/lib/bridge/` is the only module that imports Tauri packages. It owns `invoke` (including the detached-reader relay now in `src/lib/tauri/invoke.ts`), events (`listen`/`emit`), window control and drag (now `src/lib/tauri/windowDrag.ts`), app info, dialogs, shell open, HTTP fetch and paths. Domain modules in `src/lib/` call the bridge too; new code never imports Tauri anywhere else.
- Runtime detection lives in one function, `isTauri()` = `typeof window !== "undefined" && "__TAURI_INTERNALS__" in window`. Do not repeat the check in other modules.
- Outside Tauri (`pnpm dev` in a browser, Playwright, browser component tests) the bridge answers from realistic mocks in `src/lib/bridge/mocks/`: a library with a few dozen comics, novels and books, varied title lengths, partial read progress, a running and a failed download, sync paired and unpaired, and the Suwayomi GraphQL responses those screens query. Fixtures use invented titles and generated placeholder covers, never copyrighted art or real user data.
- Mocks load by dynamic import only when `isTauri()` is false and the build is a dev or test build, so they never ship in the production bundle. Mock behavior must not leak into the real product (see "Keep production behavior separate from test harness concerns").
- Tauri runs a non-`async` command on the window's thread. A command that touches the disk or network, or waits for a process, is `async` or listed in `src-tauri/src/command_lanes.rs`, which keeps the order the page sent (saves depend on it).
- Bridge functions are typed end to end: argument and result types mirror the Rust command signatures, and errors come back as the existing structured, redacted error shape.

### Native desktop behavior

- The app root fills the window and never scrolls: `height: 100vh; width: 100vw; overflow: hidden; user-select: none`. Only inner panes scroll (`overflow: auto; overscroll-behavior: contain`). Text a person may want to copy (descriptions, reader text, error details) opts back in with `user-select: text`.
- `cursor: default` on buttons, rows, tabs and menu items; `text` in inputs; `pointer` only on links that open the web.
- Mark title-bar and other drag areas with `data-tauri-drag-region`, and start the drag through the bridge's DOM drag handler (today `handleWindowDragMouseDown`). Never use `-webkit-app-region`: WebView2 keeps stale drag regions over kept-alive pages.
- The window is frameless at 1280×800 by default with an 800×600 minimum (`src-tauri/tauri.conf.json`). Every screen must work at both sizes.
- Keyboard first: visible `:focus-visible` rings, every hover-revealed action reachable by Tab, existing shortcuts in `src/lib/keybinds.ts` preserved.

### Subagents and model roles

- The strong model is the model selected in the main chat session. Weak or fast subagents are any delegated agent or worker on a fast/small model or a low reasoning effort (for example Explore agents, Haiku, or other quick read-only helpers).
- Weak or fast subagents may only: explore and map code; build the Tauri bridge and its mocks; write TypeScript types and contracts; and run mechanical checks (`npx svelte-check`, `pnpm build`, focused Vitest runs, the forbidden-pattern searches in `DESIGN.md`), reporting hits without choosing visual fixes.
- Weak or fast subagents are strictly forbidden from designing screens, choosing spacing, sizes, colors or motion, writing free-form CSS, or editing the markup structure of `.svelte` components beyond mechanical bridge rewiring.
- Every UI creation and edit, the `--ep-*` tokens, layout primitives, the Golden Reference screen, and every screenshot review belong exclusively to the strong model.

## Domain Rules

- Library/Comics/Books: keep comics, novels, and imported books separated. Preserve categories, history, read/bookmark state, progress, and library membership when migrating or refreshing.
- Migration: single and mass migration must use the existing Suwayomi contracts and `src/lib/migration/` journal flow. Copy/add the target first, transfer state, then clean up the source only after success.
- Reader: protect reading progress, fullscreen/keyboard behavior, offline manga fallback, EPUB/PDF/prose presentation, and existing HUD interactions.
- TTS: keep browser `speechSynthesis` behavior and existing voice/rate/progress state. Do not add native TTS or new engines unless requested.
- Downloads/cache/thumbnails: downloads and imported books are user data. Cache cleanup must not delete downloads, imports, reading history, or library records.

## Releases

- Desktop and mobile are released separately; the process is in `docs/releasing.md`. Each build gets its own `desktop-v<version>` or `mobile-v<version>` release, and the `stable` release, always marked Latest, holds the current `latest.json` and APKs that both updaters read.
- Publish only with `node scripts/publish-release.mjs` (`--dry-run` first). Never publish a `desktop-v`/`mobile-v` release or change Latest from the GitHub UI: a Latest release without APKs or without `latest.json` stops the mobile or desktop updater from finding updates.
- Release notes passed with `--notes` use `###` headings at most. The Android app shows the `## Android` section of `stable` up to the next `## ` heading, so a `##` in the notes cuts the changelog.
- Publish only the signed `Epigraph-mobile_<version>_{arm64-v8a,armeabi-v7a,universal}.apk` builds. Never publish updater-test or x86/x86_64 APKs.
- Either app may ship alone, so sync contracts must stay compatible within one protocol version: Syncd and mobile must ignore unknown fields, and fields are added, never renamed or removed. A breaking change needs a protocol version bump and a release of both apps.
