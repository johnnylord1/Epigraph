# Epigraph Core Windows lifecycle

The Windows Core is a current-user daemon. What Quit does with it depends on one preference, "Keep reachable from phone" in Settings › General › Startup (off by default).

The preference lives in `autostart-preference.json` in the Core data directory (`keep_reachable`, default `false`, written atomically). Turning it on writes the preference and installs the sign-in Run entry; it does not start a Core now. Turning it off removes the Run entry and leaves a running Core alone, and the next Quit applies the preference. A Core started at sign-in waits for a LAN address before it serves. If the registry write fails, the switch reverts to its previous value and shows an error.

- **Off:** Quit stops the persistent Core and its Suwayomi, even when paired devices are connected. Phones reach the PC only while the desktop is open.
- **On:** Quit leaves the Core running, whether this desktop launched it or found it running, so paired devices can still reach the PC. Its Suwayomi stops after 15 idle minutes and starts again on a device request (see "Suwayomi on demand" below). The Core also starts at the next Windows sign-in.

How Quit stops or keeps the Core:

- A Core the desktop launched itself is owned by the desktop and contained in a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. To stop it, Quit sends the authenticated shutdown below, waits 8 seconds for the graceful stop and then for the Core's exit (matched by PID and process identity), and only then ends whatever is left of the tree, including the Suwayomi Java it started. The same job ends the tree if the desktop crashes or is ended from Task Manager. To keep it, Quit clears kill-on-close and releases the job.
- A Core found already running, or registered to start at sign-in, is only attached. Quit asks it to stop the same way and never kills it. After a successful request the desktop waits for the exit as above; a failed request only detaches.
- A persistent Core writes its own bounded log, so it keeps logging after the desktop is gone. The desktop drains stdout and stderr only for phase-gate Cores.

Updates, uninstall and restarts always stop the Core. When the sign-in registration cannot be read, the desktop treats the Core as attached. Phase-gate (ephemeral) Cores always end with their desktop and are contained the same way.

The shutdown endpoint still accepts `unlessDevicesConnected` from older desktops: with a paired device connected, the Core declines (`200`, `keptForDevices: true`) and stops itself (`DevicesDisconnected`) once no device has been connected for 5 minutes. A device is a paired client with an open `/v1/events` stream or a request in the last 120 seconds; the desktop's own local-authority token never counts. The current desktop does not send it.

## Process names

Each Epigraph process has its own name in Task Manager:

| Process | Executable | Shown as |
| --- | --- | --- |
| Desktop app | `epigraph.exe` | Epigraph |
| Core (sync, pairing, comics bridge) | `epigraph-syncd.exe` | Epigraph Core |
| Comics server (Suwayomi on the bundled Java) | `jre/bin/epigraph-suwayomi.exe` | Epigraph Suwayomi |

`scripts/prepare-suwayomi-bundle.mjs` makes `epigraph-suwayomi.exe` from the bundled `javaw.exe`. Editing its description invalidates the JDK's Authenticode signature, so the script removes that signature, and the launcher is unsigned like the other Epigraph executables. If the script cannot make it, the bundle ships without it and Epigraph starts `javaw.exe` as before. Process ownership checks accept both names; the `rootDir` argument still decides which Suwayomi belongs to Epigraph.

## Commands

- `epigraph-syncd.exe serve --lan` starts the persistent LAN Core. The desktop launches it; the installer no longer starts it.
- `epigraph-syncd.exe shutdown --reason <manual|restart|pre-update|uninstall>` performs an authenticated shutdown and waits for the process to exit.
- `epigraph-syncd.exe autostart install|remove|status` manages only `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Epigraph Core`. `install` writes the canonical value and removes a legacy `Aethon Core` entry that targets `aethon-syncd.exe`; `remove` refuses a foreign target.
- `epigraph-syncd.exe autostart reconcile` is idempotent and makes the Run entry match the preference: installs it when `keep_reachable` is on, otherwise removes it. It returns the resulting state. The Run entry starts `serve --lan` without a data directory, so it always serves the real profile. `reconcile`, `preference set` and the Settings switch therefore change it only when the Core data directory is the real `%LOCALAPPDATA%\Epigraph\syncd`, found through the Known Folder API because `--local-app-data-dir` rewrites `LOCALAPPDATA`. Test, automation and debug profiles save the preference only and never replace the installed app's entry. An explicit `autostart install` still writes it.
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

The persistent Core now starts or reattaches the main owned Suwayomi profile without a Tauri `AppHandle`. The shared Rust supervisor resolves the managed or bundled JAR relative to `epigraph-syncd.exe`, prefers the bundled `epigraph-suwayomi.exe` launcher (falling back to `javaw.exe`), applies `CREATE_NO_WINDOW`, reuses the existing `server.owner.json` identity contract, and coordinates with the desktop through `server.spawn.lock`. Readiness requires the exact rootDir process and the expected loopback listener; a foreign process or occupied port is reported but never terminated.

### Suwayomi on demand

With `keep_reachable` off, the Core runs only while the desktop does, and it keeps the main Suwayomi supervised for that whole time.

With `keep_reachable` on, the Core can outlive the desktop, so it runs the main Suwayomi only while something needs it:

- an open desktop. The desktop holds a shared lock on `desktop-open.lock` in the Core data directory for as long as its process runs. Windows releases the lock when the process exits, crash included. If the lease cannot be read, the desktop counts as open.
- a paired device with an open `/v1/events` stream.
- a `/v1/suwayomi/` request in the last 15 minutes.

When none of these has held for 15 minutes, the Core stops the Suwayomi it owns. It skips the stop while a `/v1/suwayomi/` request is being served or a start is under way. It also skips it during runtime maintenance (update, restore), because it needs the same shared maintenance lease.

A paired device's `/v1/suwayomi/` request, authorized for `comics:profile:main`, starts Suwayomi again:

- Requests that arrive together share one start, and each waits up to 25 seconds for it.
- A route that still cannot reach Suwayomi answers with its existing retryable 503. The start keeps going, so the device's retry succeeds.
- A request also holds off the idle stop until its answer is sent.
- Internal Core work (mirrors, projections, catalog refresh) never starts Suwayomi by itself.

The device protocol is unchanged.

A persistent Core (started at sign-in or by the desktop) writes its own bounded, rotated `syncd-sidecar.log` (8 MiB cap, rotating to `.log.1`) in the Core data directory. Only a Core started with the desktop log-drain marker, which the desktop sets for phase-gate Cores, leaves its log to the desktop.

Headless startup is deliberately limited to an existing managed profile. A directory with managed evidence (`server.conf`, H2 data, extensions, or an owner manifest) may be recovered after login; an absent profile is not created. Remote and shared Suwayomi endpoints remain external dependencies and are never started, restarted, or stopped by this supervisor. Persistent startup runs in the background so Core pairing and non-Suwayomi domains remain available while Suwayomi becomes ready.

Before each start, a `server.conf` that a power cut left empty or full of zero bytes is put back from the newest readable `epigraph-backups/preflight-*` copy, or removed so the defaults are written when no copy is usable. The damaged file stays beside it as `server.conf.damaged`.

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
- an Source C title returned seven pages and opened a real reader page
  through the authenticated resource route.

Catalog summaries now remain `initialized = false` until the first full detail
hydration. The runtime smoke confirmed author, artist, status, description,
genres and 25 chapters after opening the Source C title.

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
