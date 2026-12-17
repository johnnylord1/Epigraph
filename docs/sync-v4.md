# Sync V4

Sync V4 is the profile-scoped replication protocol and client layer shared between Epigraph Core (`syncd`), the Desktop Tauri shell, and Epigraph Mobile.

## Persistence and Migrations

Sync V4 state is stored in Syncd SQLite via migrations `0031`–`0036`:

- `v4_records`: current replicated state per `(profile_id, domain, entity_type, entity_key)` with Hybrid Logical Clock (`hlc`), `origin_device_id`, `deleted` tombstone flag, and JSON payload.
- `v4_change_log`: ordered sequence (`server_seq`) for paginated catch-up and SSE replay.
- `v4_mutation_receipts`: client mutation idempotency receipts (retained 30 days).
- `v4_profile_watermarks`: per-profile sync watermarks.
- `v4_extension_packages`: LAN cache metadata for uploaded extension packages (64 MiB max per package).
- `v4_comic_extensions_projection`: retry cursor for remote comic repository, installed-extension, and preference projection into Suwayomi.
- `v4_comic_installed_presence`: local presence markers, so an unavailable extension another device declared is not mistaken for a local uninstall.

Tombstones are retained for 90 days before compaction.

## Endpoints (`/v4/*`)

All `/v4/*` routes require `require_v4_session`, which validates `X-Epigraph-Client-Version`, `X-Epigraph-Client-Protocol-Version: 4`, and the bearer token. `profile_id` is always derived from `AuthenticatedSession.profile_id` and never trusted from client payloads.

- `GET /v4/capabilities`: protocol and feature capabilities. Includes `supportsPagedSnapshot: true` and `maxSnapshotPageItems: 5000`.
- `GET /v4/snapshot`: authoritative snapshot for cold-start hydration and `410 GONE` recovery.
  - Query: `domain` or comma-separated `domains` (mutually exclusive; validated against session grants), `includeTombstones`, and the session's grant filter apply as before. Optional `limit` (i64), `afterSeq` (i64, exclusive cursor), `asOfSeq` (i64, inclusive sequence ceiling for consistent multi-page reads), `order=dependency` (streams parent entities before dependent entities via a two-tier index scan), and `cursor` (`"<tier>:<server_seq>"`, for `order=dependency` pagination) page the snapshot. `limit` is clamped to 1..=5000. Without `limit`, `afterSeq` is ignored and the full snapshot is returned.
  - With `limit` and default ordering, rows are ordered by `server_seq` ascending with `server_seq > afterSeq` and `server_seq <= asOfSeq`. With `order=dependency`, parent entities (works, categories, books, extensions, preferences) are returned before dependent entities (`*.chapter`, `*.category_assignment`, `*.history`, `*.tracking`), each tier ordered by `server_seq` ascending. Paging is applied in SQL before grant filtering, so a page can hold fewer records than `limit` while `hasMore` is still true.
  - Every response carries `hasMore` (bool), `nextAfterSeq` (i64, the last scanned row's `server_seq`, or `afterSeq` when the page is empty), and optional `nextCursor` (string, present when `order=dependency` is active). The full snapshot sends `hasMore: false`. Clients loop on `nextCursor` (when `order=dependency`) or `nextAfterSeq` until `hasMore` is false, pinning `asOfSeq` to page 1's `serverSeq`.
  - `serverSeq` (the effective snapshot ceiling) and `minReplayableSeq` are the watermark for the current page. A supplied `asOfSeq` above the profile's current watermark is clamped to that watermark; clients pin follow-up pages to the first response's `serverSeq`.
  - `ETag` uses the unchanged formula (including ordering and domain filter tags). `If-None-Match` returns `304` only on a first page (`afterSeq` absent or `0`, `cursor` absent, and `asOfSeq` absent); later pages always return the body.
- `GET /v4/changes?sinceSeq=...`: paginated change feed (default 1,000, max 2,000 records per page), with optional comma-separated `domains` filter validated against session grants.
- `GET /v4/events?sinceSeq=...`: persistent SSE stream for realtime updates.
- `POST /v4/deltas`: incremental delta push (max 500 items per request).
- `POST /v4/sync/bulk`: bulk initial sync (max 50,000 items per request).
- Extension package upload/download and tracker credential endpoints (tracker credentials live in per-profile DPAPI-sealed vaults and never enter snapshots, change logs, backups, or logs).
- Book/cover binary asset transfers use the authenticated content-addressed asset routes (`/v1/assets/:sha256` and `/v4/assets/:sha256`, `HEAD`/`GET`/`PUT`) scoped by `scopeId`.
- The legacy record sync routes (`POST /v1/mutations`, `GET /v1/changes`, `GET /v1/snapshot`) and the Portable Sync V3 manifests are removed; Desktop and Android replicate records only through `/v4/*`. Pairing, discovery, capabilities, the Suwayomi proxy and `/v1/assets` stay on `/v1`.

## Domains and Conflict Resolution

- **Allowed domains**: `comics`, `novels`, `books`, `extensions`, `preferences`.
- **HLC conflict resolution**: incoming mutations carry an `Hlc` timestamp and are merged deterministically against stored record state (`FIELD_CLOCKS`, `CHAPTER_CLOCKS`, `BOOK_POSITION_CLOCK`).
- **Desktop client (`src-tauri/src/v4_desktop_sync.rs`)**:
  - **Novels & Books**: connects each hosted profile to `/v4/*`, performs startup catch-up, subscribes to `GET /v4/events` SSE to apply remote deltas directly into `library_sqlite`, uploads book files and covers to `/v1/assets/:sha256`, and pushes local Desktop UI saves (including delete tombstones) via `POST /v4/deltas`.
    - Novel category assignments are stored in the V4 novels domain and projected into the shared Desktop `booksCategories` / `booksCategoryAssignments` state. Matching category names reuse the existing local category ID, preserving book memberships. On upgrade, an already-synced Desktop profile can recover earlier novel assignments and novel chapter/progress state from the Core while continuing from its saved sync cursor.
    - Novel and book library writes carry a per-load `__diskRevision` token (`expected_revision`) so stale frontend snapshots (such as a background catalog refresh that started before a remote V4 apply) cannot overwrite newly synced chapter read/progress/history state; background novel refreshes also reload the latest on-disk state before merging fetched catalog updates. Multi-chapter novel batches use `novel.history` to break same-timestamp ties when updating resume progress.
    - Desktop schedules verified EPUB/PDF and cover downloads in the background after catch-up and while receiving updates. File and cover transfers run independently, do not block the SSE record reader, and retry separately with exponential backoff capped at five minutes. Pausing or leaving a profile cancels its in-flight asset transfers. Assets that were never uploaded to Core remain unavailable to other devices.
    - Book file/cover uploads are queued after record deltas publish and re-scanned after each catch-up/reconnect. One per-profile worker coalesces asset hashes so transfers do not delay book or novel record updates; pausing or leaving a profile cancels queued and in-flight transfers.
  - **Local source hydration**: the Desktop webview fills missing synced comic metadata and covers from currently installed local Suwayomi sources, then lists chapters only when none are present locally. Synced novels are refreshed from their locally installed LNReader plugin when metadata, covers, or chapters are missing. These background refreshes preserve local reading state and do not write source hydration back to V4.
  - **Extensions & Preferences**: syncs novel repositories, plugins, and plugin settings, plus comic repositories, installed extensions, and source preferences over Sync V4.
    - Comic repository identity is `comic:<baseUrl>` with a public HTTPS base URL ending in `/`; `index.min.json`, `index.json`, `index.pb`, and `repo.json` suffixes are removed case-insensitively. Desktop exports every configured public Suwayomi store, including empty stores. Private and local URLs stay on the device. The legacy `/v1/suwayomi/extensions` inventory also returns configured public repositories separately from installed packages.
    - Comic installed-extension records use `comic:<packageId>`. On Desktop, repositories are added or removed before package changes. An install is attempted only when the record names a public repository already configured in Suwayomi. A package tombstone uninstalls only a package currently installed here. Desktop keeps a local presence marker before it emits an uninstall tombstone, so an extension it could not install does not become a false removal.
    - Comic source preferences use `comic:<sourceId>:<key>` and payloads with exactly `valueType` (`BOOLEAN`, `STRING`, or `STRING_SET`) and `value`. Secret and non-syncable keys are filtered. Untouched defaults are omitted on first sync; a default value is still exported after that key has entered V4, so resetting a value on one device also resets it on the other. Preferences for sources not installed yet remain pending and apply after the source appears.
    - Repository lists derive readable labels and GitHub owner avatars from configured URLs. Comic repository names can also come from a best-effort public `repo.json` request with a 2.5-second timeout. Labels remain available while offline. These presentation values stay outside persisted repository identities and Sync V4 payloads.
    - Desktop captures typed extension commands and successful extension mutations sent through the scoped Suwayomi GraphQL WebSocket proxy immediately. A lightweight reconciliation also scans once at startup and at most every 15 seconds per profile for direct Suwayomi edits; the 2-second comic projection tick does not run these inventory queries.
  - **Comics**: projected through the Suwayomi integration; local Desktop edits—including comic category creation, reordering, assignment changes, and deletions (`catalog: true` on `/v1/local/progress-mirror`)—are captured into Sync V4 records.
    - Desktop category edits are captured right away, even while remote comic changes are still being projected into Suwayomi. Under the V4 write lock the capture reads Desktop categories, confirms the projection did not advance during the read, and leaves out only the keys (and assignment removals for works) that still have a remote change waiting to be projected, so a phone edit that has not reached Suwayomi yet is never overwritten. Anything left out stays owed: the projection loop captures it again as soon as Suwayomi shows every stored comic record (every 2 s, backing off 10 s after a Suwayomi error). Chapter progress written to Suwayomi is clamped to the chapter's known page range (page 0 when the page count is unknown).
    - Desktop library baseline: once per profile per Core process, after its projection settles, Core publishes Desktop library works that Sync V4 has never recorded (including Default-only and Completed-only works, with their titles), real categories and memberships, and chapter progress (read, bookmarked, partly read) as records. It only fills gaps: works, categories, and chapters already in Sync V4, live or tombstoned, are never re-emitted, chapter progress only moves forward, and Default and Completed are never shared as categories. A second run commits nothing. If Suwayomi is unavailable or projection is still settling, it retries on later ticks.

## Compatibility Boundaries

- Clients must send `X-Epigraph-Client-Protocol-Version: 4`; mismatched protocol versions receive an upgrade-required error.
- Schema changes within protocol v4 must remain additive (ignore unknown fields; never rename or remove existing fields).
