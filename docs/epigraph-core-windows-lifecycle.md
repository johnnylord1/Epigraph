# Epigraph Core Windows lifecycle

The Windows Core is a current-user daemon. Quitting the Epigraph desktop stops the persistent Core and its Suwayomi unless a paired device is connected:

The Core's sign-in autostart is opt-in. The preference lives in `autostart-preference.json` in the Core data directory (`keep_reachable`, default `false`, written atomically). With the preference off, Quit stops the persistent Core and its Suwayomi even when devices are connected; this replaces the earlier behaviour of always keeping an attached Core for devices.

- Quit sends the authenticated shutdown below. With the preference on, it sends `unlessDevicesConnected`; with it off, it stops unconditionally. A device is a paired client with an open `/v1/events` stream or a request in the last 120 seconds; the desktop's own local-authority token never counts.
- With the preference on and a device connected, the Core declines (`200`, `keptForDevices: true`) and keeps serving it. It stops itself (`DevicesDisconnected`) once no device has been connected for 5 minutes, checked every 30 seconds. A desktop that opens the app again (a new local-authority event stream) ends that watch, and its next Quit decides again.
- With no device connected, the Core stops as for any other shutdown. Accepting a shutdown ends open event streams, so the server's graceful shutdown does not wait on them.
- A Core the desktop launched itself is owned by the desktop and contained in a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. Quit waits 8 seconds for the graceful stop and then waits for the Core's exit (matched by PID and process identity), and only then ends whatever is left of the tree, including the Suwayomi Java it started. The same job ends the tree if the desktop crashes or is ended from Task Manager. When the Core is kept for devices, Quit clears kill-on-close and releases the job instead.
- A Core found already running, or registered to start at sign-in, is only attached. Quit asks it to stop the same way (following the preference above) and never kills it. After a successful request the desktop waits for the exit as above; a failed request only detaches.

Updates, uninstall and restarts still stop the Core with devices connected. When the registration cannot be read, the desktop treats the Core as attached. Phase-gate (ephemeral) Cores always end with their desktop and are contained the same way.

## Commands

- `epigraph-syncd.exe serve --lan` starts the persistent LAN Core. The desktop launches it; the installer no longer starts it.
- `epigraph-syncd.exe shutdown --reason <manual|restart|pre-update|uninstall>` performs an authenticated shutdown and waits for the process to exit.
- `epigraph-syncd.exe autostart install|remove|status` manages only `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Epigraph Core`. `install` writes the canonical value and removes a legacy `Aethon Core` entry that targets `aethon-syncd.exe`; `remove` refuses a foreign target.
- `epigraph-syncd.exe autostart reconcile` is idempotent and makes the Run entry match the preference: installs it when `keep_reachable` is on, otherwise removes it. It returns the resulting state.
- `epigraph-syncd.exe preference status` prints the current preference. `epigraph-syncd.exe preference set on|off` writes the preference atomically and then runs `reconcile`, so the Run entry follows the setting at once.

The shutdown client reads `runtime.json`, pins its TLS certificate fingerprint, verifies the discovery descriptor's `serverId`, obtains a loopback-only local-authority token, submits the expected PID, and waits for both the manifest and process to disappear. The server stops mDNS, drains Axum with a bounded grace period, and closes SQLite before releasing the runtime manifest and process lock.

No command deletes the Core database, certificates, paired-device state, imported content, downloads, or Suwayomi data.

## Installer behavior

`src-tauri/windows/epigraph-core-hooks.nsh` is configured as the Tauri NSIS installer hook file. Pre-update and pre-uninstall stop the identified Core and Epigraph-owned Suwayomi processes before installed binaries are changed. Failure aborts before file replacement or removal. Post-install runs `autostart reconcile`, so the Run entry matches the existing preference (a fresh install defaults to no autostart and writes no entry). It no longer starts the Core. A reconcile failure is logged but does not roll back an otherwise valid installation.

The release gate is:

```powershell
pnpm syncd:prepare-sidecar:release
pnpm tauri:build
```

The sidecar preparation step builds the release binary, verifies it is not a placeholder, runs a command-line smoke check, and copies the target-triple binary expected by Tauri.

## Suwayomi ownership boundary

At startup, Core can attach lifecycle metadata for an already-running Suwayomi whose `server.owner.json`, loopback endpoint, PID, Java executable, and exact `rootDir` argument agree. During update/uninstall it stops only such validated owned processes.

The persistent Core now starts or reattaches the main owned Suwayomi profile without a Tauri `AppHandle`. The shared Rust supervisor resolves the managed or bundled JAR relative to `epigraph-syncd.exe`, prefers `epigraph-suwayomi.exe` (falling back to `javaw.exe`), applies `CREATE_NO_WINDOW`, reuses the existing `server.owner.json` identity contract, and coordinates with the desktop through `server.spawn.lock`. Readiness requires the exact rootDir process and the expected loopback listener; a foreign process or occupied port is reported but never terminated.

When `keep_reachable` is enabled and no desktop local-authority stream is attached, the Core manages Suwayomi on demand: it stops the owned Suwayomi after 15 minutes without Suwayomi-backed requests or open paired-device event streams, pre-warms it on paired-device `/v1/events` opens or authenticated device requests, and coalesces cold-start wakes up to 45 seconds before returning the existing retryable 503 if unavailable.

Headless Core (`serve --lan` without the desktop log-drain marker) writes its own bounded, rotated `syncd-sidecar.log` (8 MiB cap, rotating to `.log.1`) in the Core data directory.

Headless startup is deliberately limited to an existing managed profile. A directory with managed evidence (`server.conf`, H2 data, extensions, or an owner manifest) may be recovered after login; an absent profile is not created. Remote and shared Suwayomi endpoints remain external dependencies and are never started, restarted, or stopped by this supervisor. Persistent startup runs in the background so Core pairing and non-Suwayomi domains remain available while Suwayomi becomes ready.

## Mobile consumer contract

After pairing, Epigraph Mobile (built on the Hayai foundation) does not connect directly to the
Suwayomi loopback port. It uses authenticated, profile-scoped Core routes:

- `/v1/suwayomi/catalog` for paged library, categories and chapter snapshots;
- `/v1/suwayomi/extensions` for the loaded extension inventory;
- `/v1/suwayomi/commands` for the allowlisted library/category/progress writes;
  category lifecycle writes use the official `UpdateCategory`,
  `UpdateCategoryOrder` and `DeleteCategory` mutations and are accepted only
  after a read-back confirmation;
- `/v1/suwayomi/content` for the fixed `FetchManga`, `FetchChapters` and
  `FetchChapterPages` operations;
- `/v1/suwayomi/resource/*` for authenticated covers and reader assets.

The Core validates the paired device and `comics:profile:<profileId>` scope,
constructs the upstream GraphQL documents itself and rejects unknown
operations or variables. Mobile callers cannot submit arbitrary GraphQL or
reach the Suwayomi loopback endpoint directly. Operations which may refresh
source-owned state use the same maintenance lease as desktop mutations.

This makes the desktop window optional after pairing, but not the PC itself:
the PC user session and Core/Suwayomi processes must be alive for online comic
catalog and chapter operations. Cached/downloaded content and the mobile
outbox remain usable while the PC is offline. Once a managed profile has been
created by the desktop, Core autostart can restore it after a fresh Windows
login without launching the desktop UI.

## Real mobile smoke (2026-08-09)

The updated Core and mobile development APK were exercised against the real
profile without opening a desktop UI. The mobile worker completed, paged a
library larger than 600 entries, converged categories, loaded authenticated
covers and opened current details and chapters through `EpigraphCoreSource`.

Two reader outcomes were distinguished correctly:

- a source which reports that chapter pages are no longer provided returned
  the same error through direct Suwayomi GraphQL and through Core;
- an Asura Scans title returned seven pages and opened a real reader page
  through the authenticated resource route.

Catalog summaries now remain `initialized = false` until the first full detail
hydration. The runtime smoke confirmed author, artist, status, description,
genres and 25 chapters after opening the Asura title.

The installed Core release binary was updated and matched the compiled
SHA-256. Windows retained an orphan TCP listener for the terminated process on
port 4777, so the validated Core instance used port 4778 temporarily. No
unknown process was killed and autostart remains configured for the default
port. Reclaiming 4777 after a Windows restart remains an environmental gate;
it is not evidence of a catalog, authentication or content-bridge failure.

Reader progress was also validated end to end. The Android reader advanced a
real seven-page chapter and the upstream Suwayomi chapter changed from
`lastPageRead = 0` to `3`, then to `5`, through the typed Core command route.
The mobile identity parser accepts the current server-scoped identity while
retaining the Legacy profile-scoped form. Rapid progress writes remain durable
in SQLDelight but their WorkManager wake is debounced; outbox-only wakes skip
the full catalog replica, preventing a catalog refresh for every reader page.

The explicit offline flow was also exercised. Chapter `1057` was downloaded
through the mobile UI, the test proxy was removed, and the reader reopened the
local CBZ while Core was unreachable from the emulator. Seven upstream pages
became eleven display images because the existing tall-image preference split
some files. Mobile now preserves the display-segment index locally while
sending the original source-page index through the typed Core command. This
prevents offline reading from writing an out-of-range Suwayomi progress value.
