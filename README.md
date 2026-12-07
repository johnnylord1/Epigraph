<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme/hero-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/hero-dark.webp">
  <img src="docs/assets/readme/hero-dark.webp" alt="Epigraph — one library, with a distinct reading path for every format" width="100%">
</picture>

<h1 align="center">Epigraph</h1>
<p align="center"><strong>A native, local-first reading workspace for desktop and Android.</strong></p>
<p align="center">Comics and web novels from sources, alongside EPUB and PDF books you already own.</p>
<p align="center">
  <a href="https://github.com/johnnylord1/Epigraph/releases/latest">Windows download</a> ·
  <a href="mobile/README.md">Android client</a> ·
  <a href="docs/desktop-features.md">Desktop guide</a> ·
  <a href="docs/sync-v4.md">Sync V4</a> ·
  <a href="docs/showcase.md">Visual gallery</a>
</p>
<p align="center">
  <img src="https://img.shields.io/badge/License-Apache--2.0-9d8ce0.svg" alt="Apache-2.0 license">
  <img src="https://img.shields.io/badge/Desktop-Tauri%20v2-6d5a9a.svg" alt="Tauri version 2">
</p>

---

## First run, from welcome to ready

A six-scene setup helps you choose a theme, decide what to bring, pair a phone, pick titles, and open your library.

<p><img src="docs/assets/readme/first-run-tour.webp" alt="First Run sequence: Welcome, Theme slabs, Your data, Sync phone pairing, Library pick, and Ready" width="100%"></p>

| Welcome | Theme slabs | Your data |
| --- | --- | --- |
| ![First Run welcome](docs/assets/readme/first-run-welcome.webp) | ![Choose a theme from the slabs](docs/assets/readme/first-run-themes.webp) | ![Choose what to bring into Epigraph](docs/assets/readme/first-run-your-data.webp) |

| Sync phone pairing | Library pick | Ready bloom |
| --- | --- | --- |
| ![Pair a phone during setup](docs/assets/readme/first-run-sync-pairing.webp) | ![Pick titles to add to the library](docs/assets/readme/first-run-library-pick.webp) | ![The completed first-run screen](docs/assets/readme/first-run-ready.webp) |

## One library, four distinct reading paths

Epigraph keeps format-specific sources, readers, and offline behavior explicit. A shared library and cross-device identity do not turn those formats into one content model.

| Format | Authority | Reader | Offline boundary |
| --- | --- | --- | --- |
| Comics and manga | Suwayomi owns the source catalog, chapters, and comic library state. Epigraph Core exposes an authenticated, profile-scoped GraphQL proxy. | Page reader with single-page, double-page, and long-strip layouts. | Downloaded chapters use a local CBZ fallback; offline progress stays distinct from display segmentation. |
| Web novels | LNReader-compatible repositories and plugins provide source content; Epigraph tracks library membership and reading state. | Reflowable text reader with typography controls and text to speech where supported. | Locally saved chapters can be read offline on that device. Chapter content, plugin code, and credentials are not replicated by Sync V4. |
| EPUB | The file selected by the user; Epigraph stores metadata, bookmarks, and reading position. | Reflowable book reader with table of contents and book-specific styles. | A local file works offline. Other paired devices can fetch only assets uploaded to Syncd. |
| PDF | The file selected by the user; Epigraph stores metadata, bookmarks, and page position. | Page reader with navigation, zoom, and fit controls. | A local file works offline. Other paired devices can fetch only assets uploaded to Syncd. |

Live source operations and pairing need the PC host and its services online. Downloaded chapters, cached content, and local books remain available within their on-device offline boundary.

## Desktop, first

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme/desktop-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/desktop-nocturne.webp">
  <img src="docs/assets/readme/desktop-nocturne.webp" alt="Epigraph desktop Library in the Nocturne theme, with a featured title and a dense reading shelf" width="100%">
</picture>

### Interactive motion

<p align="center"><em>Recents timeline FLIP glide (Updates &amp; History) → Activity bell &amp; gliding tabs → Collapsible icon rail</em></p>
<p><img src="docs/assets/readme/desktop-tour.webp" alt="Live recording of Epigraph desktop UI transitions: Recents Updates and History FLIP timeline, Activity panel gliding tabs, and sidebar rail collapse" width="100%"></p>

### Built-in themes

<p align="center"><em>Forest → Sepia → Light → Nocturne (15 built-in themes plus custom themes)</em></p>
<p><img src="docs/assets/readme/desktop-themes.webp" alt="The same library transitioning through Forest, Sepia, Light, and Nocturne themes" width="100%"></p>

## Android, alongside

<p align="center">
  <img src="mobile/.github/readme-images/screens.gif" alt="Epigraph Android library, chapter list, reading history, and comic reader screens" width="82%">
</p>

Epigraph Mobile is a separate native Android client on the public <code>main</code> branch. It shares the Core and Sync V4 contracts; it does not connect to the desktop's Suwayomi loopback port.

## Architecture

```mermaid
flowchart LR
  subgraph desktop["Desktop app"]
    UI["Svelte 5 / TypeScript"]
    Bridge["Typed Tauri bridge"]
    Rust["Tauri v2 / Rust"]
    UI --> Bridge --> Rust
  end

  subgraph host["PC host"]
    Core["Epigraph Core"]
    Syncd["Syncd V4"]
    Suwayomi["Managed Suwayomi<br/>comic catalog authority"]
    LNReader["Isolated LNReader-compatible<br/>plugin runtime"]
    Core --> Syncd
    Core <-->|"profile-scoped GraphQL proxy"| Suwayomi
  end

  Android["Epigraph Mobile<br/>Kotlin / Compose / SQLDelight"]
  Rust <-->|"host control and scoped replication"| Core
  Rust -->|"source calls"| LNReader
  Android <-->|"paired HTTPS session"| Core
```

<details>
<summary>Desktop stack</summary>

The desktop is a Tauri v2 application, not Electron. Svelte 5, TypeScript, and Vite render the window; the Rust shell owns native commands, file and window operations, and managed service lifecycle. Windows uses WebView2.

The desktop can supervise a compatible Suwayomi runtime or connect to an external server. Novel source execution runs in an isolated host with a capability allowlist. Comics, novels, and imported books keep separate identities and state boundaries.

</details>

<details>
<summary>Sync V4 pairing and scopes</summary>

Epigraph Core is a current-user PC service that can remain running after the desktop window closes. A phone pairs through a QR/bootstrap flow or manual bundle; LAN discovery uses mDNS, with a manual endpoint as a fallback. The host checks its identity and TLS certificate fingerprint, the profile, the access token, and requested grants before approving a device.

Syncd V4 requires a protocol-versioned authenticated session. The server derives the profile from that session and validates each requested domain against its grants. Comics and novels replicate profile-scoped library and reading state; books use a separate global scope from the main local profile. Change feeds replay ordered records, and snapshots restore a cold-start client.

Sync is selective. Comic catalog operations stay behind the scoped Suwayomi proxy. Novel chapter bodies and plugin binaries, arbitrary web storage, cookies, tokens, and credentials are excluded. Book and cover files transfer by content hash only when uploaded to Core; assets that were never uploaded remain local.

</details>

<details>
<summary>Android client</summary>

Epigraph Mobile is a separate Kotlin, Jetpack Compose, and SQLDelight application with package ID <code>app.epigraph.mobile</code>. It supports comics, novels, EPUB, and PDF, and uses the same paired Core boundary for cross-device state.

Android's private app sandboxes are isolated. Moving data from the previous app requires an exported backup and import, or an explicitly selected shared storage directory. The new package cannot read the old app's private data automatically.

See the [Android source and guide](mobile/README.md) and its [Sync V4 architecture notes](mobile/docs/audit/ARCHITECTURE.md).

</details>

<details>
<summary>Data and source boundaries</summary>

Suwayomi is the catalog and chapter-state authority for comics. Epigraph Core scopes comic GraphQL operations to the paired profile. Android uses typed Core routes and does not reach the local Suwayomi port directly.

Novel repositories and plugins provide source metadata and chapter retrieval. The desktop constrains plugin execution in an isolated runtime; plugin code and chapter content do not enter Sync V4.

EPUB and PDF imports remain user files with local assets and restart-safe reading state. Syncd can transfer uploaded book and cover assets to paired devices, but it is not a content catalog or a hosting service. Epigraph does not host or distribute third-party content.

</details>

## Install

Download the current Windows x64 installer from the [latest release](https://github.com/johnnylord1/Epigraph/releases/latest). Installation is per user and lets you choose a destination directory.

The desktop can manage its bundled Suwayomi runtime or connect to an external Suwayomi server. Comic extensions come from external Suwayomi stores; desktop novel discovery uses LNReader-compatible repositories. These integrations provide source metadata or plugin code, not reading content. See the [third-party integration notes](docs/third-party-integrations.md) for source boundaries and the optional anti-bot helper.

## Build from source

Desktop prerequisites:

- Node.js and pnpm 10.33.0
- Rust through rustup
- Tauri v2 system prerequisites
- Microsoft Edge WebView2 on Windows

Run the development app:

```bash
pnpm install
pnpm tauri:dev
```

A debug build uses its own data directory at <code>%LOCALAPPDATA%\Epigraph-dev</code> (or <code>EPIGRAPH_DEV_DATA_DIR</code>) with a separate WebView profile and Core port <code>4787</code>. It does not read or change the library of an installed release. Its Suwayomi ports are <code>4577</code> and <code>4677</code> unless changed with <code>--local-app-data-dir</code> or <code>EPIGRAPH_DEV_DATA_DIR</code>.

Create a production bundle:

```bash
pnpm tauri:build
```

### Verification suites

```bash
pnpm test:unit
pnpm test:browser
cargo test --manifest-path src-tauri/Cargo.toml
```

### Release gate

Run <code>pnpm release:verify</code> before a release. On Windows it builds the frontend and stages the pinned Suwayomi runtime after verifying its SHA-256, so a clean checkout does not depend on an ignored local bundle. See the [release process](docs/releasing.md).

## Project map

- <code>src/</code> — Svelte desktop interface and TypeScript clients.
- <code>src-tauri/</code> — Rust/Tauri shell, Epigraph Core, Syncd, and managed runtime integration.
- <code>mobile/</code> — separate Android Gradle project on the public <code>main</code> branch.
- <code>docs/desktop-features.md</code> — implemented desktop capabilities and boundaries.
- <code>docs/third-party-integrations.md</code> — source catalogs, plugins, metadata assets, and optional network helpers.
- <code>docs/sync-v4.md</code> — Sync V4 contract and replication behavior.
- <code>docs/showcase.md</code> — desktop and Android visual gallery.
- <code>docs/roadmap.md</code> — planned work.
- <code>CHANGELOG.md</code> — desktop release changes; Android changes are in <code>mobile/CHANGELOG.md</code>.

## Contributing and security

Read the [contribution guide](.github/CONTRIBUTING.md) before opening a pull request. Report vulnerabilities through the private process in the [security policy](.github/SECURITY.md), not in a public issue.

## Disclaimer

> [!IMPORTANT]
> Epigraph is a local-first reading workspace and library manager. **Epigraph does not host, bundle, index, or distribute any comics, manga, web novels, books, or third-party sources.**
>
> All external Suwayomi servers, comic extensions, LNReader-compatible repositories/plugins, tracking accounts, and local EPUB/PDF files are added and managed solely by the user. Epigraph is not affiliated with any third-party source or content provider. Users are solely responsible for their sources, servers, downloads, and local files, and for complying with applicable copyright laws and terms of service. All titles, covers, and reading records shown in screenshots and animations are fictional placeholders.

## Credits and legal

Epigraph is licensed under the [Apache License 2.0](LICENSE). The project preserves required upstream copyright notices, license files, and attribution for its desktop and Android foundations.

Epigraph integrates with [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server) without hosting or distributing third-party content.