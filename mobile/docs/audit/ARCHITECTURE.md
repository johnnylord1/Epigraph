# Baseline architecture map

## Active Gradle modules

| Module | Responsibility |
|---|---|
| `app` | Android application, UI, readers, extensions, downloads, backup, trackers, and novel integration |
| `core:archive` | Archive and EPUB container primitives |
| `core:main` | Shared Android/network/platform helpers |
| `data` | SQLDelight database, repositories, and data adapters |
| `domain` | Domain models and repository contracts |
| `i18n` | Shared localized resources |
| `presentation:core` | Shared presentation components |
| `source:api` | Manga/source extension contracts |

`presentation:widget` exists but is not included in the build.

## Baseline flows

```text
Manga APK extension -> Source API -> repositories -> SQLDelight -> Library/Details -> Manga Reader
Novel repository -> JS plugin manager -> QuickJS bridge -> reused manga/chapter rows -> Novel Reader/TTS
Local EPUB -> Readium Publication -> EpubNavigatorFragment
Local PDF -> PdfiumPdfReaderAdapter -> sequential bitmap/reflow surfaces
Backup -> protobuf + gzip -> per-entity restore operations
```

## Shared library architecture

`LibraryController` is the single host for Comics, Novels and Books. Every surface is submitted
through the Comics library pipeline:

```text
LibraryController -> LibraryCategoryAdapter -> LibraryItem -> LibraryHolder -> manga_*_item
                         |                    |                 |
                         |                    |                 +-- grid/list preferences and selection
                         |                    +-- LibraryMangaItem (Comics + online Novels)
                         +----------------------- LibraryBookItem (local EPUB/PDF)
```

The domain remains explicit. Comics keep chapter/download/badge behavior, Novels keep their
`LibraryManga` identity and `ReaderActivity` route, and EPUB/PDF keep content-addressed private
files and relink/manage actions. `LibraryBookItem` does not create a synthetic manga record; it only
adapts local metadata to the same filtering, holder lifecycle, grid/list geometry, click and
long-press routing used by Comics.

## Implemented Epigraph foundation

- Protocol v2 contracts for four content types, stable bindings/locators and 18 sync commands.
- Schema 39 side tables for identity, categories, progress, outbox/inbox, receipts, tombstones, assets, aliases, paired-Core metadata and confirmed Core replica/checkpoint/Lamport state.
- `EpigraphMutationCoordinator.mutateLocalBatch` for transaction-coupled domain writes and ordered outbox commands.
- `EpigraphLibraryMutationRouter` as the first throwing, transaction-safe favorite/category write primitive.
- EPUB/PDF adapter/import contracts, streaming SHA-256, SAF private copy and defensive EPUB container/OPF/spine validation.
- Central book-reader router with a single Readium EPUB engine and a single Pdfium PDF engine, both with ephemeral password/locator handling.
- Novel HTML allowlist and restricted WebView boundary.
- Syncd v1 wire DTOs and capability gate, kept separate from the Android outbox/domain protocol v2.
- Real pairing state machine for QR/bootstrap and PIN PAKE, with certificate-fingerprint-bound
  host proof, per-claim commit-reveal verification, approval observation and final token exchange.
- Concrete HTTP/WebSocket pairing transport pinned to the exact leaf-certificate DER hash, retaining Android's hostname and certificate-validity checks.
- Android Keystore AES-GCM credential vault with authenticated versioned storage and atomic replacement for token rotation.
- HTTPS Core client for capabilities, snapshots, changes and flat mutations, with bearer tokens supplied per call and redirects disabled.
- Suwayomi authority boundary for comics: profile-scoped catalog pagination, authenticated cover references, typed mutation queue and confirmed server status.
- Ordered bootstrap stages for extension inventory/repositories (review-only), portable bindings, catalog materialization and Core replica replay; APK installation runs after the user taps "Install all", through the private installer (or Shizuku) with no prompt per APK.
- Core readiness is capability-gated by `suwayomi-confirmed-v1`; the mobile worker does not report a drained outbox while the desktop projection queue is pending or blocked.
- Incremental SSE decoder/replay policy with durable two-phase checkpoint advancement and snapshot fallback after replay expiry.
- Snapshot exchange: when the Core advertises `supportsPagedSnapshot`, the client requests `/v4/snapshot` with `order=dependency` and `limit`, pins `asOfSeq` to page 1's `serverSeq`, and streams/applies each page immediately as it follows `nextCursor` (parent entities before dependents, avoiding full-library buffering). When `hasMore` is true without `nextCursor` (older paged Cores), it falls back to `afterSeq` buffering and applies once; non-paged Cores get one full request. The saved cursor is the first page's `serverSeq`/`minReplayableSeq`, and a failed or non-advancing page fails without saving a cursor (5xx/429 retryable).
- Immutable Core asset transfer with bounded background batches after Sync V4, resumable downloads, verified atomic publication and intentionally non-resumable whole-body uploads. EPUB/PDF and cover transfers run in separate WorkManager work; the reader retains its on-demand download path.
- Ordered bootstrap planner and per-mutation receipt policy for Syncd's non-atomic batches.
- Product DI binds the encrypted pairing store, pinned Core session transport, outbox drainer, WorkManager scheduler, SQLDelight replica store/applier and snapshot bootstrap.

## Target additions

```text
                           +----------------------+
Domain mutation ---------->| mutateLocalBatch      |----> Epigraph Sync Engine
                           +----------------------+             |
                                      |                        TLS/SSE/assets
                                      v                         |
Local SQLDelight replica <--------------------------------> Epigraph Core

Reader adapters:
  MangaReader (existing)
  NovelReader (stabilize existing)
  EpubNavigatorFragment (Readium 3.2.0)
  PdfiumPdfReaderAdapter + PdfPageView
```

The sync model preserves existing local integer IDs. Stable Epigraph identity, bindings, locators, devices, outbox/inbox, tombstones, checkpoints, asset manifests and confirmed Core records are side tables rather than a rewrite of upstream tables. Pairing, pinned transport, encrypted credentials, WorkManager, the v1 outbox adapter and transactional snapshot/inbox application are wired. Comics use the Suwayomi bridge as catalog authority; Core snapshot/replay carries confirmed complementary reader state and novels/books.

The Core now advertises the bounded Suwayomi catalog, extension inventory, typed command bridge and `GET /v1/sync/status` readiness endpoint independently from the generic GraphQL proxy. Catalog reconciliation is complete-set only after every page validates, while a failed or partial page preserves the last-known-good Library. Creation/renaming of new Suwayomi categories and tracker bindings remain explicit follow-up work; the mobile client does not claim those capabilities when absent from the negotiated Core.

Sync V4 local-edit passes use a content digest baseline. Migration `68.sqm` (68 → 69) adds `v4_local_digest`, keyed by `(server_id, profile_id, domain, entity_type, entity_key)`. Each domain bridge implements a side-effect-free `digestSnapshot`, built from the same draft step as `exportLocalSnapshot`, so a pass uploads only items whose SHA-256 over canonical JSON (sorted keys, excluding `hlc`, `clientMutationId` and `serverSeq`) changed. An empty digest table uses the baseline clock (`tsMs=1, counter=0`) so existing items do not outrank newer remote edits. Digests are saved only after every bulk chunk succeeds. `refreshBaseline(expectedGeneration)` rebuilds digests only while the local-edit generation is unchanged before and after building them. Realtime deltas schedule a refresh after a 2 s debounce. Queued SSE deltas are coalesced: a consumer gathers the deltas already queued, waiting up to 150 ms for more (at most 500 per batch), and applies them under one sync lock with one digest baseline update and one cursor write at the highest applied `serverSeq`. Records at or below the cursor are skipped, and any other SSE message flushes the batch first. Local edits to comic works are recorded per work key in the `epigraph_v4_local_edits_v1` SharedPreferences ledger; a pass then reads and retracts only the touched works, and a full pass runs 60 s after the last scoped pass as a safety net. The debounced full pass counts as pending only once it is due, so a sync that starts earlier does not read the whole library and no scoped edit waits behind it; unscoped marks still run a full pass immediately. Comic reader progress, chapter read states and comic library membership changes (add and remove, single and batch) carry work keys; category edits, tracking, novel/book edits and edits with unknown scope take the full pass directly. Rollback: `DROP TABLE v4_local_digest`.

V4 record keys come from `V4PortableUrl`, which must match the Core's `v4/hlc.rs`; both sides test the same vectors, and the rule is in the Desktop repository's `docs/sync-v4.md` (Record keys). `V4SyncDomainPolicy` filters by key identity: a collapsed key (`<source>:/`, left by versions that dropped the URL fragment) is never applied, sent or retracted, and a fragment key is used only after the Core announced `fragment-identity` in `X-Epigraph-Sync-Features`. The first time it does, `bootstrapReenabledDomainsLocked` runs a catch-up limited to those works and records `fragmentIdentity` in the domain ledger. When a comic leaves the library, the digest pass sends only the `comic.work` tombstone; its chapters, history, folders and tracking stay on the Core. A chapter tombstone never changes local reading state.

After a successful V4 apply, WorkManager queues local-source hydration separately from the fast state lane. The worker considers favorites missing initialization or a cover URL, resolves only live sources registered by installed plugins, runs each source sequentially with at most three sources active, and cools down failed works for six hours. It fetches chapter lists only for works with no local chapters and uses `syncChaptersWithSource`; metadata refresh updates source fields without changing the synced title or waking the V4 local-edit notifier. A memo baseline keeps source-only enrichment out of later V4 drafts, while incoming remote work updates clear that baseline. Opening an uninitialized favorite and comic/novel plugin registration also request the same unique work. Synced novels missing cover or description metadata are imported uninitialized so they enter this queue.

Book asset transfer runs in network-constrained WorkManager work after a successful V4 pass, including no-op reconnects, and after live book updates. The worker reconstructs missing transfer entries for already-synced publications and covers. On the first worker pass for a pairing in each app process, it also queues existing local EPUBs, PDFs, and covers for a presence check against the paired Core and uploads assets missing there. It queues downloads for EPUBs and PDFs previously marked available whose local files are missing. It prioritizes covers, processes publication transfers in bounded batches, and verifies size and SHA-256 before atomic publication. A requested asset that has not reached Core yet remains pending. Work is keyed to the paired server and profile. The reader also uses the same verified on-demand publication path. This behavior uses the existing manifest schema.

Extension repository records use `extensions / extension.repo / comic:<baseUrl>` with a public base URL ending in `/`, normalized by stripping trailing index or metadata filenames (`index.min.json`, `index.json`, `index.pb`, `repo.json`, case-insensitively). Yokai stores the same base without the final slash. Incoming records are normalized before reaching Yokai's repository table; incomplete Desktop metadata preserves richer local values and receives a `NOFINGERPRINT` placeholder only when necessary. `V4ComicRepoMetadataHydrator` fetches `repo.json` through the existing repo update service on IO after apply, retaining the placeholder for offline or unsupported repositories so browsing can retry later. Reconciliation compares normalized bases and treats a repo already synced into Yokai as configured. Installed repository changes and comic/novel extension preference edits mark V4 local work and schedule upload. Ready remote extension preferences drain after application; unavailable settings remain pending until the relevant registry/plugin loads, and their digest baseline advances with the delayed apply to prevent echo. Removing or resetting a local preference omits its draft so the normal V4 digest-diff pass emits a tombstone. A preference-store read before the comic extension registry is ready returns an empty snapshot rather than blocking or failing initial sync; if that happens during a successful V4 pass, a one-shot durable marker requests convergence after registry initialization.

The sync status also carries optional `comicLibraryRevision` and `comicExtensionsRevision` digests of the catalog fields the phone applies (unread and download counts excluded). `CoreCatalogRevisionGate` skips the extension inventory, portable manifest and catalog stages when the announced revision, and the local state it met (installed extensions, library signature, no unsettled comic work, a complete catalog stamp, a settled portable bootstrap), are unchanged since the last real apply and that apply is under 6 h old. The Core hides the revisions while a library change is projecting or blocked (pending progress does not hide them). A missing revision or a failed status read runs the stage but keeps the record, since a revision is a content digest; a stage that did not apply runs again; the Core replica, which carries progress, always runs. The record is a replaceable SharedPreferences cache, so no schema change is involved.

V4 installed comic extension records include source IDs. `V4ComicDependencyReader` and `V4NovelDependencyReader` rebuild dependency reports from `v4_entity_map` and configured local repositories when the review screen or Extensions screen needs them. Catalog requests happen only in explicit UI/reconciliation work, after the V4 transaction; installs use public comic APK catalogs and public novel JS catalogs, so Core availability is not a prerequisite. The review screen shows pending repositories and dependencies before the user confirms the batch. Repository display names and GitHub owner avatars are derived at render time and are never written back to repository rows or V4 payloads.

## Boundaries

When the background extension replica cannot reach Core, its V4 fallback rebuilds parity from local state with repository catalog refresh disabled. Opening the dependency review screen can refresh public catalogs explicitly.

The LNReader require shim returns a missing optional `@libs/pluginError` module as `null`, allowing plugins that bundle an error-class fallback to load during metadata extraction and installation.

- The PC is not a content proxy for normal manga/novel reading.
- The Core is needed for LAN synchronization and shared EPUB/PDF assets.
- Desktop UI stays untouched. Only a future invisible Rust bridge may be changed after handoff.
- SyncYomi is a behavioral reference only; GPL code is not copied into this Apache-2.0 fork.
