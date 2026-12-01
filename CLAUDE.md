@AGENTS.md
@DESIGN.md

## Claude Code additions

These rules complement `AGENTS.md`; when they overlap, `AGENTS.md` wins. For visual decisions, `DESIGN.md` wins.

- Tauri v2 only. Every new command must be registered in `generate_handler!` and allowed in a capability under `src-tauri/capabilities/`; a missing entry compiles but fails at runtime. Never use v1 patterns (`allowlist`, `tauri::api`, `@tauri-apps/api/tauri`).
- Svelte 5 runes only (`$state`, `$derived`, `$effect`, `$props`). Never write `export let`, `$:`, `on:click`, `<slot>` or stores for new component state.
- After editing a `.svelte` file, run the Svelte MCP `svelte-autofixer` on it and fix what it reports before finishing. This app uses Vite without SvelteKit, so skip SvelteKit-only guidance (routes, `load`, form actions, `$app/*`).
- Signing keys are local-only and have no other copy: `%USERPROFILE%\.tauri\epigraph.key*` and `%USERPROFILE%\secrets\`. Never read, move, delete or commit them, and exclude both folders from any cleanup.
- Run the affected tests before pushing. Ask before any push, and push once per finished batch of work: each push can start a long CI build.
- Release builds and publishing happen only when the user explicitly asks, after all tests pass.

## UI work

- Before creating or editing any UI (a `.svelte` component's markup or styles, any CSS, tokens, or a layout primitive), load the `frontend-design` skill (`.claude/skills/frontend-design/SKILL.md`) and `svelte:svelte-core-bestpractices`. Their guidance is applied through `DESIGN.md`, which holds the fixed decisions.
- UI work is never delegated to a weak or fast subagent; see "Subagents and model roles" in `AGENTS.md`.

## Visual loop (Playwright MCP)

Every new or refactored screen goes through this loop before it is called done. The Playwright MCP server is configured in `.mcp.json`.

1. Start the web dev server with `pnpm dev` (Vite on `http://localhost:1420`) as a background process. Outside Tauri the bridge serves mocks, so no Suwayomi, Core or Syncd is needed.
2. In Playwright MCP, resize the browser to **1280×800**, open the screen, wait for covers and fonts to settle, and take a screenshot.
3. Audit the screenshot against the review checklist in `DESIGN.md`: boxes or cards around groups, pills, static shadows, gradients, extra gray levels or type sizes, landing-page padding, regions told apart by borders instead of tone, secondary actions visible at rest, misaligned columns.
4. Fix every finding, removing visual weight rather than adding it, then take a new screenshot. Repeat until a pass finds nothing.
5. Before finishing, also check 800×600 (the window minimum), the light theme, a keyboard pass (Tab reveals hidden actions with a visible focus ring), and hover states.
6. Keep screenshots out of the repository (Playwright MCP writes to `.playwright-mcp/`, which is git-excluded locally). Stop the dev server when done.
