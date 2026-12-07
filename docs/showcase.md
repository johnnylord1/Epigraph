# Epigraph visual gallery

Desktop captures come from the approved standalone redesign mockups in <code>mockups/redesign/</code>. The Android animation is the mobile client showcase tracked in this repository.

## First Run

Six scenes guide a new setup from welcome through a ready library: theme slabs, a turntable for existing data, phone pairing, title selection, and the final bloom.

<p><img src="assets/readme/first-run-tour.webp" alt="First Run sequence: Welcome, Theme slabs, Your data, Sync phone pairing, Library pick, and Ready" width="100%"></p>

| Welcome | Theme slabs | Your data |
| --- | --- | --- |
| ![First Run welcome](assets/readme/first-run-welcome.webp) | ![Choose a theme from the slabs](assets/readme/first-run-themes.webp) | ![Choose what to bring into Epigraph](assets/readme/first-run-your-data.webp) |

| Sync phone pairing | Library pick | Ready bloom |
| --- | --- | --- |
| ![Pair a phone during setup](assets/readme/first-run-sync-pairing.webp) | ![Pick titles to add to the library](assets/readme/first-run-library-pick.webp) | ![The completed first-run screen](assets/readme/first-run-ready.webp) |

## Desktop

<picture>
  <source media="(prefers-color-scheme: light)" srcset="assets/readme/desktop-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/desktop-nocturne.webp">
  <img src="assets/readme/desktop-nocturne.webp" alt="Epigraph desktop Library in Nocturne or Light theme" width="100%">
</picture>

### Interactive motion

<p align="center"><em>Recents timeline FLIP glide (Updates &amp; History) → Activity bell &amp; gliding tabs → Collapsible icon rail</em></p>
<p><img src="assets/readme/desktop-tour.webp" alt="Live recording of Epigraph desktop UI transitions: Recents Updates and History FLIP timeline, Activity panel gliding tabs, and sidebar rail collapse" width="100%"></p>

### Built-in themes

<p align="center"><em>Forest → Sepia → Light → Nocturne</em></p>
<p><img src="assets/readme/desktop-themes.webp" alt="Library theme transition through Forest, Sepia, Light, and Nocturne" width="100%"></p>

### Library and sources

<p><img src="assets/readme/sources.webp" alt="Desktop Sources page with installed and available comic sources" width="100%"></p>

### Readers

| Comics | Web novels | EPUB |
| --- | --- | --- |
| ![Comic reader](assets/readme/comic-reader.webp) | ![Novel reader](assets/readme/novel-reader.webp) | ![EPUB book reader](assets/readme/book-reader.webp) |

### Pairing

<p><img src="assets/readme/sync-pairing.webp" alt="Desktop pairing dialog with a QR code and rotating six-digit PIN" width="100%"></p>

## Android

<p align="center">
  <img src="../mobile/.github/readme-images/screens.gif" alt="Epigraph Mobile library, chapter list, reading history, and comic reader screens" width="82%">
</p>

Epigraph Mobile is the native Android client. The clients share the Core and Sync V4 contracts while keeping their platform storage and offline behavior local to each device. Read the [Android guide](../mobile/README.md) or the [Sync V4 architecture notes](../mobile/docs/audit/ARCHITECTURE.md).

## Source and implementation notes

- [Desktop capability boundaries](desktop-features.md)
- [Third-party sources and plugin boundaries](third-party-integrations.md)
- [Sync V4 protocol and replication](sync-v4.md)
- [Android project map](../mobile/docs/audit/ARCHITECTURE.md)