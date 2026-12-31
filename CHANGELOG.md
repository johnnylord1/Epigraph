# Changelog

All notable user-facing changes to Epigraph are documented here.

## [Unreleased]

## [1.1.0] - 2026-12-31

### Added

- One tracking window for every service, shared by comics, novels and books: status, chapter and score are edited in place, with the search in the same window.
- Updates and History in the sidebar open on the Library itself, as covers ordered by day.
- The Comics filter in the Library can show one source, or only works with new chapters.
- Book shelves can have a default one, which opens first, and hidden ones, as comics already did.
- Comics reader: click zones, zoom with a double click, dragging a large page before it turns, cropped borders, swapped double pages, skipping read and duplicate chapters, settings kept per title, and a right-click menu that saves or copies the page.
- Novel reader: long paragraphs can be split, decorated letters made plain and images blocked. You choose how much of a chapter counts as read, and read or duplicate chapters can be skipped.
- Book reader: its own color filter and tint, and page numbers.
- Your reading taste page shows works finished per month and the chapter where you usually drop each genre.
- Sharing and importing a library list each work with what you already have beside what is coming in.
- Settings › General › Startup has "Keep reachable from phone" (off by default). When on, Epigraph Core starts at Windows sign-in and keeps running after you quit Epigraph, so paired devices can still reach the PC; its comics server sleeps when idle and wakes on demand. When off, quitting Epigraph stops the Core and the comics server, and nothing starts at sign-in. If your phone reaches this PC with Epigraph closed today, turn it on after updating.
- The Desktop reader can show the source site's comments for the comic or novel chapter in view, in a panel docked to the right, left, or bottom of the page. It opens from the bottom bar, beside the page count, which also shows the chapter's comment count where the site makes it public.
- Sign-ins made in the reader's comments panel (Disqus, Google, the source's own account) now stay saved across panel opens and app restarts, in a comments-only profile kept apart from library data. Sign-in windows open in a small window of their own; ad and other popups stay blocked. On macOS, Comments opens the page in the default browser.

### Changed

- Redesigned the Desktop app as a quiet native window: new shell and title bar, Home, Library, Browse, Sources, work pages, readers, migration, first run, Settings and every dialog, with eight built-in themes plus saved ones. Sync has its own Settings page, where a Desktop can also join another computer and pause, resume or forget it.
- Comic, novel and book readers gained settings that were missing on Desktop, such as click zones, chapter skips, text cleanup, color filters and two-page books.
- Your collections are called shelves everywhere, instead of folder, category or shelf depending on the screen.
- Settings search finds the settings themselves, with other words for them and without accents, and opens the page on the row.
- The furthest place read always wins when devices sync, in books as in comics and novels. Going back in a book on one device no longer takes the others back, and Continue opens at the furthest place. An earlier chapter still opens when you pick it. To really start over, use Mark all unread in the book's Contents menu, which now takes every device back. Update the phone too: on its own, an older version still moves its own page back until the next sync.
- Ctrl+1 to 5, Ctrl+B and Ctrl+, work from a search field, and Escape leaves a work's page.
- Ctrl+K searches the whole library, downloads and settings from any page, instead of only the open tab or page, and has its search field on Browse and Sources too; before you type, the arrows and Enter act on the highlighted row, works to resume and recent searches alike.
- A source that fails with only an internal name says so in plain words in search and Browse.
- FlareSolverr settings offer Epigraph's built-in solver by name instead of showing it as a custom address.
- Restoring a backup in Settings opens the file picker right away, and the APK install dialog says when a file is not an APK or not an extension.
- The Continue reading block on Home, in the Library and on the pages of comics, novels and books is now a single line that names the chapter, such as "Continue from chapter 72", with how much you have read below it. The side rule, the arrow and the loose dash are gone, and on Home and in the Library the cover shows the same progress line as the shelves. There, the featured work also shows its genres and the start of its synopsis.

### Fixed

- Settings that showed up but did nothing now work: keeping the screen awake and opening in full screen in the readers, source fonts and custom colors in novels, two pages, fit to height and page flow in PDFs, library density and counters, several appearance, performance and server options, and "Downloads at once", which sets how many sources download in parallel. Settings that nothing used were removed.
- Tracking options work as described: finishing a chapter updates its trackers. Reading can also download the next chapters, and remove a download after it is read or marked read.
- Linking a book to Hardcover no longer rewrites its status or rating there, "No score" clears the rating, and the site's average is never saved as yours.
- Removing works always asks first, also for several comics at once and for books, and can delete their downloaded chapters too. Removing a selection of books takes novels out as well. Deleting a saved theme also asks first.
- EPUB chapters open at their first line from the contents, with the keys and when scrolling back; text used to be skipped. The page keys scroll or turn pages, the arrow keys work again after a click on the bars, and the place is kept when the window changes size. Reaching the last page marks the book as finished.
- PDF pages fit the window again when its size changes, on the passage you were reading, and the page and arrow keys work before the first click.
- Copying a book's progress to a novel can no longer move the novel backwards.
- Changing the download folder checks the copy before switching to the new one.
- Linked works no longer come apart when another setting changes, and appearance and server settings belong to the profile in use.
- Windows Task Manager shows Epigraph's background process as Epigraph Core.
- Genres are shown in the app's language even when the source writes them in English, in the Library, on work pages and in Browse. Names Epigraph does not know stay as the source wrote them.
- Errors from Epigraph itself, about Hardcover, novel extensions, repositories, downloads and migrations, are written in the app's language instead of English.
- Epigraph recognizes its own comics server again when it checks whether one is still running. With one library open, another could be taken for running after a crash and not start.
- A library sent from this computer to a phone, or to another computer, keeps its chapters in order. Every chapter arrived at the same place, or in reverse on another computer, so lists were jumbled and Continue reading could open the first chapter of a work already read to the end. A library that a phone received that way is put in order by chapter number when it comes back. Upload dates travel too, and a chapter without one shows no date instead of December 31, 1969.
- Sync details lists again the works that came from another device but whose source is not installed on this computer, with their real titles. The list was always empty. Long lists start with five works.
- During the first run, books and novels stay on "Syncing" until the phone has finished sending, like comics and trackers. They were marked as synced right after pairing.
- A library arriving from a phone for the first time starts to show almost at once, in its shelves. Its chapters are saved while the phone is still sending, the works read last first, instead of the Library staying empty until every chapter was saved. A work opened before its chapters arrive shows them as loading and lists them once they are saved; it used to say it had none until it was opened again. Those chapters are saved ahead of the rest of the library.
- Every list that opens from a field (language, repository type, replacement source, extension settings, reader fonts and more) now looks like the rest of Epigraph, in dark and light themes, instead of the white Windows list. The search palette and other long lists lost the Windows scrollbar with arrows too.
- Lists in Settings are as wide as their longest option; short fields such as a time limit broke "60 s" or "Every 12 hours" into two lines. One near the bottom of the window opens upwards, and a long one, such as the source language, scrolls instead of running off the page.
- Restoring a backup shows that it is working from the start: a spinner while the file is read, then each source by name with the real percentage. The bar moves while a step has no percentage yet, instead of standing at 0%.
- Restoring a backup is much faster. In Settings, the backup can be restored a few seconds after it is chosen; replacements for sources that are gone are looked up meanwhile and appear in the list when found.
- Opening a backup while Epigraph's server is still starting, as on a slow or busy computer, waits for it. If the server stays silent, Retry reads the same file without choosing it again; before, it failed and blamed your connection.
- Opening Epigraph again in the middle of the first run no longer shows an empty black window while its server starts. The launch screen stays until there is something to show, and its bar moves.
- While the sources are still being prepared in the first run, the page says so, and you can already paste a repository link. In a small window, the list of extensions no longer runs under the buttons at the bottom.
- Covers in a freshly restored library arrive much sooner, and are kept on disk across restarts and library updates: only a cover that actually changed on the source is downloaded again, updating it on Home, the work page and the Library without blanking the card while the new one arrives. The ones on screen come first, and the first ones are fetched while you are still on Home. A cover whose site is gone could hold up the others for a minute; now it shows as missing within 15 seconds, opens on its icon the next time instead of waiting again, and is still looked for in the background each time Epigraph opens.
- Works that a library update could not reach are reported in the title bar with Review, instead of beside the Library's and Home's own buttons.
- The notice after a library update, the sidebar and Activity count the works that did not update; a source with 40 works used to count as one. Activity also says why in plain words of your language instead of the server's technical message.
- Shelf counts in the sidebar leave out works that are no longer in the library. After a restore they could show several times too many, or stay empty until a shelf was opened.
- The Library's large cover opens on the work you read last right after a restore, or after reading on another device, even when you have not opened Home. It used to offer the first work of the list as if it had never been read.
- Opening a work that got new chapters updates its total everywhere at once; Home and the Library could show fewer chapters read than there were.
- A novel's page no longer writes the chapter number twice when its source puts it in the title, as in "Chapter 1 · 1: Quicksave".
- The notices of a download that started or finished name the chapter in your language, as the rest of Epigraph does.
- A download started on a work's page or in the Library says when it finishes; before, that only worked after opening Downloads. Several chapters get one notice at the end instead of one each.
- A paired device with a long name no longer runs over its own status on the Sync page.
- Comics open again after the computer lost power or crashed while Epigraph was open. The server's settings file could come back damaged, and from then on no comic opened; now it is put back from the last automatic copy, with your repositories.
- An error left in the title bar pulses for a few seconds and then rests; before, it pulsed until you opened it and kept the processor busy.
- Starting a download on a work's page no longer pushes what is under the buttons down.
- The first run waits for Continue when a repository or extension of the backup could not be installed. The reason used to vanish after a second.
- When a library update cannot reach works whose source is not installed, Activity says so and names a work, instead of showing the source's number. The Library's source filter does the same.
- The settings of an extension with several sources no longer show each source's language twice.
- Covers that are still loading breathe slowly and softly, and one that cannot be loaded no longer shows the broken-image icon. The large cover on Home no longer stays on the previous work for a moment.
- Opening an online book from Browse or search shows that it is opening, and says which source did not answer when it fails.
- On Home and in the Library, the title beside the large cover starts level with the top of the cover instead of sitting at its foot.
- Clicking quickly through the themes in the first run animates every one: each opens over the last instead of cutting it short and swapping at once. The page around the circle takes a deeper shade of the theme you are leaving, so the change also shows between Nocturne and Dark.
- Double-clicking the title bar maximizes the window again; it used to go back to its size at once. A press on the bar also asks Windows to move the window only once.
- The Library now keeps its top breathing room above the scroll edge when you scroll down, so covers are no longer clipped right against the Comics / Books header.
- Interactive controls across the Desktop app (cards, buttons, tabs, menus, switches, sliders and selectors) now show the pointer cursor on hover, while disabled items keep the default cursor.
- The app answers clicks right away on fast monitors. The starry background redrew at the full refresh rate on every page and kept the graphics card busy; it now uses a small share of that, and the stars rest when the window is minimized or has not been used for 45 seconds. The first run also moves between steps faster, and buttons react when pressed. First-run buttons no longer widen when pressed, and their light fades in and out. Its screens no longer freeze for a moment the first time each one opens on a new computer. Finishing it opens the app without a pause, and the first theme change no longer holds the screen. A theme card now reacts as soon as you press it. Buttons keep their full clickable area while pressed. Icons, switch knobs and previews respond to mouse and keyboard presses without moving the labels. Repeated taps no longer make controls progressively darker. Showing the pairing QR code no longer stalls the window either.
- Setting up a new computer no longer waits on work in the background. The welcome opens without waiting for the comic server. Installing an extension no longer locks the rest of the page, so you can start several, switch tabs or continue. In Add titles you can pick covers one after another and every one is added; the popular titles are ready when the page opens and appear source by source, and nothing on the page moves when they arrive.
- Comic chapters open almost at once. The chapter Continue reading leads to, and the one under the pointer in a work's list, are ready before you click, and so is the next chapter while you read the last pages. Opening a chapter again no longer asks the source for its pages if it was open in the last few minutes.
- Continue reading goes to the furthest chapter you really read, in comics and novels. Opening a chapter far ahead and scrolling a little no longer moves it there, nor shows the novel as almost read; at least a tenth of the chapter has to be read. After a finished chapter, novels continue at the next one. Marking a chapter unread also takes it back when it was read only in part.
- Continue reading on Home opens the chapter, for comics and novels; it used to stop at the work's page.
- After a look at a chapter far ahead, In progress on Home and Also reading in the Library name the chapter they continue at, not the last one opened.
- Novels whose source numbers its chapters from zero show the number their title writes on the work's page and in the reader; it was one less than in the Library.
- A novel read on another device shows how much of the whole novel was read. The Library used the share of the last chapter instead, so finishing one chapter elsewhere could show the novel as read. Novels already synced correct themselves.
- Browse searches books when you set up only book sources; it asked for a comics repository first and did not search.
- After a wrong PIN while joining another computer in the first run, the slots are ready for the new one; typing again used to change only the first digit.
- In a narrow window, Settings › Sync shows the whole message when the other computer stops answering or asks to pair again, instead of its first letters.
- The first run goes straight to the end when you leave the sources for later; it used to stop at a page for adding titles with nothing to add.
- The first run says how sync settles reading progress as it really works: the furthest progress wins, not the most recent.
- Home, Browse and Settings open without a hitch the first time: saving a setting no longer restyles the whole window and redraws the stars, and Browse ranks its picks with much less work.
- Browse shows its picks right after the first click instead of waiting half a second, and no longer hitches while the sources answer.
- The comic server starts faster when it was not running, so the library is live sooner after opening the app. The first start after an update prepares the faster ones, and uses about 100 MB of disk for it.
- Large libraries load much faster. With 2,000 works, the app used to ask the comic server for every number of every work each time, which kept it busy for five seconds while history, downloads and sources waited; it now asks only for the works that changed, in well under a second. Browse, shelves and moving between pages also take less work with a library that size.
- Settings opens faster: it prepares only the page you are on instead of all of them, and its search gathers the settings one page at a time, so the field answers as soon as you click it. Shelf counts and recent books in the sidebar take less work on large book libraries.
- Startup and page transitions no longer stutter on larger libraries: removed animated full-screen blur layers during launch and navigation, skipped redundant library snapshot re-renders on startup, and avoided permanently promoting off-hover card progress animations.
- Bookmarking a comic chapter in the reader or from its chapter menu now saves the bookmark to the server and syncs it with paired phones and computers, and bookmarks placed on another device show in the reader too.
- Browse now starts on the app's language (such as Portuguese from Brazil) when no other preferred source language was chosen, matching Home.
- Books and novels in the Books tab now sort together as one list, and the Books hero shows how many chapters of a novel are read instead of a bare number.
- Settings › About no longer stays stuck on "checking" with an unknown Suwayomi version when a background update check finished before About opened.
- Importing several books at once with a phone or another computer paired no longer loses some of them. Edits made here while a change arrives from another device, to a book, a novel or a shelf, are now kept together with it.
- Reading a novel no longer overwrites library changes that arrived from another device while the chapter was open.
- Novel sources that ask for the new LNReader error helper load again.
- Novel sources behind a Cloudflare check work with Epigraph's built-in solver when a title is opened, not only in search.
- Reading an EPUB aloud in page view keeps the text column in place. Search in book is ready to type when it opens, and a dark PDF page no longer has a gray glow around it.
- The sidebar lists shelves in your order and updates their counts as soon as a work is filed from its own page.
- Escape closes an open list in Settings before it leaves Settings, and the reader settings no longer slide sideways.
- Creating a shelf with a name already in use says so.
- Storage no longer counts the covers of library works as downloads.
- The end of a comic or novel chapter names it as the rest of the reader does ("Chapter 2" instead of "Ch.2"), and counts of one read "1 new" and "1 unread" in every language.
- What you type in the Sources search no longer shows up in Browse's search.
- Comics from sources whose addresses differ only after the `#` sync as separate works. Before, they shared one record: only one reached the phone, and removing one could remove another. Works already mixed up are separated on the first sync. Update the phone too; until then its older version leaves these works out of sync.
- Removing a comic on the phone no longer marks its chapters unread on the computer.
- Chapter dates from earlier years are no longer cut off in the chapter lists of comics and novels.
- Removing a comic from its detail page now removes its card from the Desktop Library right away, without waiting for a full reload.
- Two computers keep their comics in step: marking chapters unread right after a sync reaches the other one, the other computer's open window shows what arrived without changing pages, and coming back to the window checks for new progress.
- Joining another computer no longer stalls on comics from local files. Their files are never sent; when both computers have the same comic folder, the comic joins both libraries. Nearby computers are found in about 3 seconds instead of 10.
- Restoring a backup on the same computer reuses the book files and covers already there instead of saving a second copy of each.
- Comics from local files show "Local source" in your language.
- A phone paired with a computer now also receives the comic changes that another joined computer makes there, such as a chapter marked unread or a removed comic.
- Canceling a tracker sign-in in Settings closes its login window.
- A computer that joined another one now shows it in the title bar and in Sync details, instead of "No device paired".
- A tracker sign-in that is refused says so under that tracker, instead of "Could not load trackers".
- Marking novel chapters unread on the computer stays that way when a phone or another computer is paired. Before, sync could bring them back as read. A finished chapter marked unread also starts from its top.
- An EPUB that arrived from another device lists its chapters. Some stayed at "No readable sections" for good.
- Importing something that is not a book, or opening one whose file is missing, says what happened in plain words.
- Pausing all downloads shows as paused sooner, resuming right after no longer flips back to paused, and "Chapter downloaded" is only announced for chapters that really finished.
- The SOCKS proxy address is checked before it is saved, with an example of a valid one.
- A page that is fading out no longer catches clicks meant for the next one.
- Removing a comic extension that works in your library still use no longer leaves its sources broken, and removing any extension asks first.
- Removing a work from the library can be undone for a few seconds, with its progress and shelves.
- Long strip keeps its place when a chapter is reopened, and the left and right arrows move it.
- Back on a work's page returns to where it was opened from, and the app starts on the page chosen in Settings.
- Reading on no longer replaces a bookmark you placed; the automatic one is kept apart.
- Recording a shortcut no longer runs the action it types, and a key already in use swaps with the other action.
- The Library no longer leaves a card stuck over the list when the layout changes, and Resume no longer covers the check while you select works.
- Migration only picks a match by itself when the title is the same.
- With adult content off, Browse says when a filter hides every source, and Sources no longer lists adult extensions.
- Home's In progress skips works with nothing left to read.
- Work statuses, chapter names and counts read in the app's language ("Concluído", "1 restante", "Capítulo 48").
- The reader's bars no longer cast a gray haze over light pages.
- Library list rows, the selection bar and the theme editor's Nocturne start use the violet grays of the theme.
- Returning to Home no longer flashes the previous page behind the reading summary.
- In the first run, the welcome screen no longer slides down while Get started opens the theme step.
- Removing a comic from the library on the main computer, or adding a removed one back, reaches a joined computer within seconds too, and a comic a joined computer adds back is no longer kept as removed by the main one. The open page of a comic follows when another device adds or removes it.
- Comic changes between two computers show on the other one in about a second, both ways; from the main computer to a joined one they could take 2 minutes. Changes from a phone reach a joined computer without waiting for that check either, and the main computer's open window shows changes from phones and joined computers within seconds instead of up to a minute later.
- A computer that joins another one during the first run finishes syncing instead of staying on "Syncing" after its library arrived, and shows the kinds that arrived as synced instead of "Nothing to sync". It now brings that computer's comics in before saying it is done.
- During the first run, denying a pairing request brings a new code right away, canceling a sync no longer picks another paired device, and going back to a device that is already paired no longer jumps ahead by itself.
- The first run no longer says "Server not responding" while the server is only starting for the first time; it says so after a minute without an answer.
- In the first run's Trackers step, Cancel and Disconnect answer clicks again.
- When the first run changes steps, the tracker list, the repositories and the three ways to start come in with the page instead of showing at once over the page that is leaving.
- In the first run, restoring a backup shows each file while it is read and advances with the comics it imports, instead of staying at 0% until the end.
- The first run's extension list opens on your own variant of the language (Portuguese from Brazil before Portuguese), its search field stays in place while you type, and refreshing a repository shows that it is working. A search whose only matches are hidden says whether the adult filter or the language hides them, and a text that is not a repository link says so under the field.
- Adding titles in the first run keeps the shelf count after a search, shows that a search is running, and brings the popular titles back when the field is cleared; the Ready screen shows up to seven of the titles you picked, without repeating one.
- Comic migration skips the original source even when its details have not loaded yet.
- The chapter download menu stays inside the window, and the comic reader shows one progress control at a time.
- First-run controls, compact library cards and the General settings layout now adapt to the available space.
- The first run changes steps and deals its theme cards without stalling: its scene motion no longer blurs each element.
- The first run opens its theme step from Welcome faster on slower computers, with the same animation.
- Get started on the first-run welcome no longer stutters when the app already uses Nocturne.
- Picking themes quickly during setup plays the color wash for each choice instead of switching without it.
- Get started on the first-run welcome answers sooner: the next step builds a frame after the click while Welcome leaves.
- The first-run sky and the window's stars stop animating while the window is minimized or in the tray, and pick up where they stopped when it comes back.
- The first-run purple buttons no longer drift toward the cursor.
- With reduced motion on, the first-run Trackers step no longer sends dots along its constellation lines.
- Switching themes no longer rescans the app's styles each time, the twinkling stars no longer slow the screen behind them, and picking a theme during setup no longer stutters.
- Sources shows a readable message when the extension service is unavailable instead of `[object Object]`, and its repository and APK dialogs now cover the whole window.
- The shelves button in the sidebar opens the Folders settings, and long shelf lists collapse behind "Show N more".
- The search palette's shortcut bar names the keys it really uses: Left and Right change the scope.
- A book's empty Bookmarks filter explains how to add a bookmark instead of suggesting another chapter filter.
- "Link as same series" lists the other works of the library under their own heading, after the matching editions.
- A book that has never been opened shows "Start reading" on the Library hero, not "Continue reading".
- At small window sizes the Library toolbar wraps its actions instead of covering the Books tab; in the collapsed sidebar, the Search tab no longer draws its count over the library analysis progress.
- The book reader's error screen offers Retry.
- The window no longer freezes while the app saves or loads a novel or book library, imports a book, writes a cover, or checks Docker and FlareSolverr; saves keep their order and finish before the app closes.
- Adding a novel with hundreds of chapters, saving the reading position with a large novel library, and restoring a novel backup no longer freeze the window for seconds.
- Saving a novel text rule or code snippet, or renaming a preset, in Settings works again.
- Turning pages on a book that failed to open no longer raises an internal error.
- The app opens without an internet connection: its interface fonts now ship with it instead of loading from Google.
- Opening the Library, a work's page or Home, scrolling the Library and closing a reader take less work, with fewer repeated requests and no new download of covers already saved.
- Context menus announce their items as menu items, return focus to their button on Escape, and close on Tab.
- With the app lock on, the PIN screen now blocks the app until the PIN is entered: clicks, keyboard shortcuts and Tab no longer reach the library under it, and Enter anyway or Server settings on the startup error screen ask for the PIN first.
- An EPUB that can no longer be opened (moved, renamed or damaged) now shows "Could not open this book" with the reason instead of a spinner that never ends.
- When the managed profile fails to start, the startup screen stays on the error with Retry instead of returning to "Initializing" on the next health check.
- Keyboard focus is visible in the Browse search field and the search palette.
- Retrying a cancelled restore in first run or Settings resumes the remaining steps while the same restore screen and plan stay open.
- Hiding finished downloads leaves the server queue running. Retrying failures skips chapters that have already restarted.
- Desktop keeps the saved EPUB position across passive layout changes.
- Desktop now converts PDF page numbers when syncing progress and bookmarks with Android. Sending a position back on the same page preserves its page and character offsets.
- Offline reading prefers an exact archive name when chapter numbers share a suffix.
- Novel and book edits made while sync is paused or the other computer is off are no longer lost; they are sent when sync connects again.
- Books imported on Desktop can now be opened on a paired phone or computer: Desktop now records the book file's size, which the other device needs before it downloads the file. Books already in the library get their size the next time sync connects.
- Language names in Settings and the read-aloud controls start with a capital letter, and the Library sort, book statuses, novel style presets and the first-run theme descriptions read in the app's language.
- The Library's Resume link on a cover is bare text again, and covers no longer lift on hover. The novel reader's Align option stacks its choices so they no longer crowd the row.
- In Settings, the selected theme scrolls into view when Appearance opens, the theme row's arrows are no longer round, the Tracking page states a load failure once instead of twice, and the Content preview fills its column.
- Context menus no longer highlight their first item when opened with the mouse; Up from no selection goes to the last item.
- On a work or book page, a narrow window no longer shows a lone "No additional details" line under the continue ribbon. Home's continue ribbon names a book's chapter or PDF page, as the Library does, instead of "0 / 4 read".
- Library: the Comics tab's empty state names comics, destructive menu items come last, the hero drops its More button when the menu would only repeat Details, and the library analysis notice lists only counts that are not zero.
- While the comics server does not answer, the Repositories dialog shows it reconnecting with Retry, Discover shows the setup state instead of an empty grid, and Settings › Storage and Categories say the server is not responding, with Retry, instead of "0 B" or a bare error. Settings › About no longer calls a server that is not running "Update blocked".
- In the search palette opened from the sidebar, Escape clears the query back to the palette and a second Escape closes it, instead of leaving the window dimmed with no palette. Settings and actions in its preview use the UI font; only works keep the serif.
- Downloads shows its summary and Pause all only when something is queued or running, and an empty queue says so once.
- The reader's "minutes left in chapter" line reads correctly for one minute in Portuguese and Spanish.

## [1.0.7] - 2026-12-06

### Changed

- Hardened pairing with certificate-bound PIN PAKE and a six-digit per-claim approval code shown on current-version phone and desktop clients. Existing paired sessions keep working; outdated clients receive update-required responses when they use the new claim or PIN routes.

### Fixed

- Eliminated continuous high Suwayomi JVM CPU usage, HikariCP pool exhaustion, lingering loopback `FinWait2` sockets, and unbounded `suwayomi-spawn-*.log` growth while reading in docked or detached reader windows:
  - Aligned bundled Suwayomi JVM flags with official Suwayomi-Server G1GC tuning (`-Xms64m -Xmx1536m -XX:+UseG1GC -XX:MinHeapFreeRatio=10 -XX:MaxHeapFreeRatio=30 -XX:G1PeriodicGCInterval=300000`, removing `-XX:TieredStopAtLevel=1`, `-XX:+UseStringDeduplication`, `-XX:ReservedCodeCacheSize=64m`, and 30s periodic GC) and avoided duplicate `JAVA_TOOL_OPTIONS`.
  - Rotated `suwayomi-spawn-out.log` and `suwayomi-spawn-err.log` (4 MiB + 1 backup) and automatically reclaimed oversized legacy logs on startup.
  - Raised heavy library GraphQL and Suwayomi proxy read timeouts to 60s, capped concurrent library cover fetches, deduplicated in-flight health probes, coalesced local progress mirror calls, and added exponential backoff to V4 baseline, catalog, projection, and extension capture retries.
  - Silenced TTL/LRU/abort cache evictions, moved comic extension idle capture fallback from 15s to 10m, moved synced comic hydration to an on-demand priority queue (12 works/pass) paused during reading, switched `syncLandingWatch` to event-driven wakeups with a 60s idle fallback, stopped page-turn progress saves from triggering Home setup/extension reloads, and restricted background download polling to active `QUEUED`/`DOWNLOADING` items.

## [1.0.6] - 2026-12-05

### Changed

- Reduced Desktop memory usage during active use and while idle/minimized with zero visual or UX changes:
  - Tuned the bundled Suwayomi JVM (`-Xms64m`, G1 periodic concurrent GC, tighter heap free ratios, string deduplication, `-XX:TieredStopAtLevel=1`, and bounded code cache) to lower active working set and release memory back to the OS when idle.
  - Lowered Windows WebView2 memory target (`ICoreWebView2_19::SetMemoryUsageTargetLevel`) when minimized or hidden to tray and restored normal mode when shown.
  - Automatically shut down the idle hidden novel runtime host after 60 seconds and stopped unnecessary background download status polling when no downloads are active.
  - Bounded long-lived frontend caches (book object/data URLs, session cache, AniList lookup cache, reconciliation caches, and inactive image cache budget) and tuned Syncd's SQLite connection pool (`idle_timeout` + `PRAGMA shrink_memory` on WAL checkpoints).

## [1.0.5] - 2026-12-03

### Fixed

- Preserved synced novel and chapter identities across plugin catalog refreshes, repaired orphaned canonical chapter references on load, and deterministically reconciled `booksCategoryAssignments` so synced novel categories and reading history are not lost.
- Kept Books library user folders mutually exclusive with standard filters (`Saved`, `Downloaded`, `Completed`) so two tabs are never highlighted at the same time.
- Prevented detached (popup) reader windows from hanging on close or chapter switch by coalescing/chunking novel progress batches, bounding close flushes to 2 seconds, skipping duplicate main-window close guards in detached windows, and allowing `Escape` to close popovers and readers even when HUD controls have focus.
- Enabled continuous chapter scrolling in the Novel reader and continuous scrolled reading by default in the Book reader (EPUB/PDF).
- Shared prose reader settings (typography, theme, colors, alignment, width, brightness) bidirectionally across Novels and Books while keeping Comics reader settings isolated, with immediate persistence and profile-scoped adoption in detached reader windows.

## [1.0.4] - 2026-12-02

### Fixed

- Prevented Desktop novel catalog refreshes and stale frontend saves from overwriting freshly synced novel chapter read state, progress, and history (`__diskRevision` / `expected_revision` guard and fresh-state merge before save).
- Fixed multi-chapter Sync V4 novel batches so resume progress follows the latest read chapter from `novel.history` instead of letting an earlier chapter in the same batch overwrite it.
- Added a one-time automatic Sync V4 snapshot repair on reconnect so existing Desktop profiles recover previously clobbered novel read/progress state without regressing newer local edits.

## [1.0.3] - 2026-12-01

### Fixed

- Settings → About now detects, displays, and installs Desktop updates under the `desktop-v*` / `stable` split release format (including falling back directly to the signed updater endpoint if GitHub release history is unavailable), and filters out unrelated mobile tags from Desktop release history.
- An already-open Desktop window now detects newly published updates automatically when regaining focus (5-minute cooldown) and on a 3-hour background check, updating an open About pane in real time without duplicating update toasts.

## [1.0.2] - 2026-12-01

### Fixed

- Desktop restores synced novel folder memberships that an earlier version skipped, including in libraries that were already synced before updating.

## [1.0.1] - 2026-12-01

### Added

- The Desktop reader offers nine additional fonts for novels and books.

### Fixed

- The typography menu follows the application theme.
- The novel details page refreshes its Continue button after sync and can resume from a partial chapter position.
- The Desktop restores missing or changed EPUB/PDF files and covers available from Syncd, including for already-synced entries. Synced novel folders keep their assigned novels and genres.
- Synced comics use their received covers while source metadata loads. Series details preserve chapter zero and use the source chapter numbers for novels.

## [1.0.0] - 2026-11-29

### Changed

- Desktop and Android use Sync V4 to share libraries, reading progress, extension repositories, and supported source preferences. Update both apps to continue syncing an existing pair.
- Synced comics and novels fill in missing details from installed sources in the background. EPUB and PDF files available on the Core download in the background for offline reading.

### Fixed

- The missing-comics panel opens comic search, and importing a shared list confirms the import and refreshes the library.
- The extra-folders picker stays anchored to its button when importing a shared list.
- Page and library section switches stay responsive when the window delays an animation frame.

## [0.0.27] - 2026-11-20

### Changed

- Large first-time phone syncs can be cancelled, avoid downloading the phone's own upload, and detect when a device is unpaired during sync. Changes are ordered using the computer's clock to tolerate a phone with an inaccurate clock.
- Comics reopen at their last reading page when Suwayomi has lost the saved page, and restored comics keep their progress while chapters refresh.

## [0.0.26] - 2026-11-12

### Changed

- Sync reads the library less often during long runs, applies phone changes while the desktop is in the background, and restores progress when a book file has moved.
- Library refresh work is batched and paced; idle toolbar animation uses less CPU.

### Fixed

- The mass migration menu opens again.

## [0.0.25] - 2026-11-03

### Changed

- Library changes from a phone appear while a longer sync is still being applied. Browse analysis reloads after sync, and users can start an analysis from Settings.

## [0.0.24] - 2026-11-03

### Changed

- Unreading a chapter on desktop syncs to phones without an older mark overriding newer state.
- Background services stop after the last paired device disconnects; idle animation and cover loading use less work.

## [0.0.23] - 2026-11-02

### Fixed

- Phone reading progress reaches comics known through the desktop's source listing, without resetting page position when the desktop has not opened a chapter.
- A comic the desktop cannot resolve no longer blocks sync to other devices.

## [0.0.22] - 2026-10-30

### Changed

- Single-title migration searches sources in parallel and displays candidates as they arrive. List mode, date sorting, filters, and category membership use the current library data.
- Backup restore uses the first-run flow, preserves Mihon category order, and can be retried after interruption. Extension repositories load in parallel while retaining the last available list after a failure.
- Reading progress reaches paired devices in seconds; first-run setup can continue while sync finishes in the background.

## [0.0.21] - 2026-10-26

### Changed

- First-run setup can continue once a phone's library and folders arrive while reading progress continues syncing in the background.

## [0.0.20] - 2026-10-26

### Changed

- A server-rejected sync change is retried without holding up later changes, and large queues are processed faster.
- First-run setup can continue while chapter progress finishes syncing. Comic strip pages keep their width and open at the top when taller than the reader window.

## [0.0.19] - 2026-10-25

### Changed

- Comic favorites and folder changes reach paired phones sooner. Sources that take longer to answer during server startup are retried after readiness.

## [0.0.18] - 2026-10-24

### Changed

- Read-state changes reach phones sooner. Devices skip rebuilding the comic library when the server reports that it has not changed.

## [0.0.17] - 2026-10-24

### Changed

- Comic progress sync batches chapters, sends chapter lists from the desktop to newly paired phones, and lets library changes arrive while progress is still being saved.

## [0.0.16] - 2026-10-23

### Changed

- First-run sync waits for reading progress recorded on the phone before pairing. Tracker connections run in the background, and library views reload when synced changes arrive.

## [0.0.15] - 2026-10-22

### Changed

- Comics synced from phones appear in the desktop library with covers, details, chapters, and reading progress. First-run setup waits for the library and tracker logins before showing tracker status.

## [0.0.14] - 2026-10-22

### Added

- Paired computers sync comic libraries, categories, reading state, and extension repositories in both directions. Works can arrive with chapters and progress when their source is offline.

### Changed

- First-run sync and source setup can be deferred; source discovery reports unavailable sources individually.

## [0.0.13] - 2026-10-21

### Changed

- First-run setup includes theme previews and clearer setup choices. Library and tracker changes arriving from a paired device appear without reopening setup.

## [0.0.12] - 2026-10-21

### Changed

- First-run setup no longer blocks library updates after it is complete.

### Fixed

- If Suwayomi is not ready during setup, users can continue while the app checks again in the background.

## [0.0.11] - 2026-10-19

### Added

- Epigraph can keep running in the Windows notification area and report new chapters or extension updates. Backup restore previews repositories and plugins it will install.

### Changed

- Paired devices share novel repositories and plugins. The activity center groups library update results and can dismiss old entries.

## [0.0.10] - 2026-10-18

### Added

- A phone camera can scan the desktop pairing QR code. In-app QR pairing requires Epigraph Mobile 0.1.0-alpha.12 or later; PIN and bundle pairing remain available.

## [0.0.9] - 2026-10-15

### Changed

- Settings can restart first-run setup without removing library data, sources, or preferences.

### Fixed

- Interrupted Suwayomi updates recover automatically, and a failed or stalled server start no longer requires manual file cleanup before retrying.
- Sync catches up shortly after the server restarts.

## [0.0.8] - 2026-10-14

### Changed

- Library updates stop cleanly at a title boundary, avoid overlapping runs, and report completion only after the current run settles.
- Newer phones can sync with this desktop when they send fields it does not recognize; recreated or uniquely relocated chapters can be matched again.

### Fixed

- The sync service shuts down cleanly when its log is no longer being read.

## [0.0.7] - 2026-10-13

### Changed

- Settings › Backup is one simple flow: pick what goes into the backup (comics, books, novels, history and statistics), optionally leave out the book files or save the comics in Mihon format, and restore from the same place.
- Setup opens again on first use and whenever the app holds nothing at all, no library and no sources, as after its data was cleared.
- Browse recommendation rows scroll by dragging any card and with the mouse wheel; a drag does not open the card, and the page scrolls again at either end of a row.
- The reader's brightness button becomes "Brightness and zoom", one popover with both sliders. Ctrl + wheel zooms and Shift + wheel changes brightness.
- Extension settings open in a centered dialog sized for their content.
- Migration finds titles by search alone, ignoring accents, punctuation, dashes and a missing subtitle, tries plain and shorter forms of the title, and compares the other names sources list ("Alternative Names"). Unrelated results are no longer offered, and unsure matches are left for review.
- Mass migration loads the new source's chapters in their own queue, so a slow source no longer turns a found title into a failure; a title with read progress stays in its current source if its chapters still cannot load.

### Fixed

- Restoring a backup no longer waits for extensions that are not installed; their titles keep their source.
- Books synced from another device are included in backups and restore again.
- Repositories that differ only in the case of the GitHub owner or name are treated as the same, and one that fails to add is reported once.
- Closing the library lookup notice keeps it closed while the lookup goes on in the background.

## [0.0.6] - 2026-10-12

### Changed

- Discover recommendations follow the library: rows are ordered by the reader's profile and ratings, keep the share of manga, manhwa and manhua the library has, and fill "outside your usual reads" with the genres read least.
- Recommendation rows are fed from the installed sources' genre lists and keep loading more titles while scrolling.
- Library works are recognised on AniList, Kitsu and Hardcover in the background, with a progress notice, also when a novel is listed under a translated title or only its author matches. Only certain matches are used, and the author and studio count as evidence.
- Novels are recommended from Kitsu without a tracker account and ranked exactly like comics; tracked novels and book genres shape them, and novel sources are searched for the reader's genres.
- Switching pages, and between Comics and Books in the Library, fades the old view out over the new one instead of fading through the background. The Comics/Books switch and the sidebar answer on press.
- App buttons no longer lean toward the cursor.

### Fixed

- Opening a novel recommended only by Kitsu finds it through a title search.
- The library analysis no longer comes back stuck at the same count.
- Slow Jikan answers no longer delay Search.
- Page switches no longer stall on Home, Library and Explore, the Library hero is no longer blank, and the sidebar no longer highlights two destinations.

## [0.0.5] - 2026-10-10

### Changed

- The release history in Settings → About lists only the Windows changes.

### Fixed

- Buttons in the Library no longer stop responding after switching pages. The window is still moved from the empty part of the top bar, and a double click there maximizes it.
- Library covers keep their size when the page opens instead of growing into place.
- A mouse click on a library card right after opening it with Enter is no longer ignored.
- Opening an EPUB saves the position once, instead of several times while the book is laid out.

## [0.0.4] - 2026-10-10

### Changed

- Development builds show "DEV" in the window title and a badge in the corner, so they are never mistaken for the installed app.

### Fixed

- The "Because you like" and "Near your taste" rows on Discover fill in for readers of novels, whose sources list titles without genres, and novel details are given enough time to load their tags.
- A book changed on the phone is no longer reverted by the desktop when the desktop saves its books right before reloading them.
- Books no longer sync again every few seconds while the app is in use when nothing about them changed.
- Books imported or read on the desktop while a sync download is running are no longer lost when the download finishes.

## [0.0.3] - 2026-10-09

### Fixed

- Reading progress synced from the phone shows up on the desktop right away, also when it arrives while Home is open.
- Picking a chapter from a book's contents opens that chapter, even when a more precise position was saved further ahead.
- Book progress counts only the chapters behind the current one as read, and synced EPUBs list their chapters again.
- The PDF reader no longer draws two pages over each other when pages are turned quickly.
- Books synced from the Core keep their ISBNs, genres and metadata, so they are not reprocessed and synced again on every start.
- A finished manga chapter opens from the first page, like Mihon.
- Genre chips and tags from sources appear in the app language, and the novel reader text alignment is translated.
- The reading week on Home and in History counts chapters and minutes from the whole history.
- The app starts in the saved language without flashing English first.
- Replacing a data file on Windows retries briefly when an antivirus or another write still holds it.
- Pairing a phone no longer expires while it is still downloading a large library.

## [0.0.2] - 2026-10-09

### Added

- The manga, novel and book readers can open in their own window from the reader bar, so the app stays usable while reading and several chapters, of the same work or different ones, can be open at once.
- Books can be imported from a file picker in the books library toolbar, in addition to drag and drop.
- Reader windows open on the monitor that shows the main window, or at the size and position the last one was left at.
- FlareSolverr can be started from a novel reader window when its source asks for it.
- Novel chapters can be downloaded for offline reading from the novel page, with real downloaded counts and a way to delete them; HTML export is its own menu item.
- Manga, novel and book readers keep their own brightness, zoom and text settings, and Settings → Reader has a section for each.
- An imported book can be continued as a novel: its page has a "To novel" action that finds it in a novel source, adds the novel to the library and resumes at the chapter that matches the book position, while the book stays in the library.

### Changed

- Development builds keep their data, browser profile and sync Core apart from an installed release, and the sync Core no longer uses a Suwayomi server that belongs to another data folder.
- The manga, novel and mass migration windows were redesigned to match the first-run screens: a step bar with icons, a filter and language picker for sources, a match percentage for each result, a side-by-side comparison before moving, and one main action in the footer.
- Migration windows grow and shrink smoothly with their content, and steps, rows and cards animate in and move into place when a filter changes the list.
- The mass migration cards no longer sit inside a tinted strip, and their three-dot menu floats over the window instead of making it taller.
- The sync panel in Settings follows the layout of the other windows, without boxed sections or pills.
- Bookmarked chapters on manga, novel and book pages show only a bookmark icon next to the chapter title.
- Home sizes "Continue reading" to the titles in progress, shows real read counts and progress, lists each title once in recent updates with how many more chapters were read, links to all sources and offers to connect a tracker instead of listing every disconnected one.
- A library search or filter that matches nothing says so and offers to clear it, and books show "In progress" or "Not started" instead of "Completed" while unread.

### Fixed

- The PDF reader and the translations for languages not in use are no longer loaded while the app starts.
- Arrow keys, fullscreen and the other manga reader shortcuts work again after clicking the page.
- A novel chapter can be scrolled with Page Down, the arrow keys and Space as soon as it opens, in the main window or its own window.
- Space scrolls a long-strip manga chapter without also showing or hiding the reader bar.
- Entering or leaving fullscreen, or resizing the window, keeps a long-strip manga chapter on the same page, and the page counter stays right.
- Reopening an EPUB, or moving it to its own window, no longer goes back a page each time.
- Sync no longer misses changes made between reconnecting and resuming the live stream, or chapter progress mirrored from Suwayomi.
- Editing books in a second local profile no longer overwrites the main profile's book library.
- Pairing sessions, exports and novel classification state are saved atomically, so an interrupted write cannot erase them.
- Waiting for the Suwayomi runtime now times out and retries instead of hanging on an unresponsive server.
- Changes made while the sync Core is unreachable or the session has expired are kept and sent once it answers again, instead of being dropped.
- Erasing the text in a page search bar no longer makes the background dim flash out and back in.
- Installing an extension no longer fails with "Suwayomi unavailable" when the app manages its own server.
- A stopped sync Core is shown as offline instead of degraded, and a paired computer's other addresses are tried when one refuses the connection.
- Concurrent sync writes wait for each other instead of failing with "database is locked".
- Sync certificates, Core runtime state and sync state are saved correctly in folders with paths longer than 260 characters.
- Profiles are shown as Default, Test or Custom instead of internal names, and the Japanese and Chinese profile wording is consistent.
- Restore summaries, restore notices and extension compatibility stages follow the app language.
- Novel and book pages match the manga page: the novel page keeps the app sidebar and has the same top actions, chapter rows, status column and metrics.
- Migration windows cannot be closed while a migration is running, and the manga migration window closes with Escape otherwise.
- Discord options are grouped under the Discord switch and disabled while it is off.
- Turning FlareSolverr on or off from the Security list is saved right away and undone if the server refuses it.
- The PIN lock explains when it is on but has no PIN yet.
- Settings rows that did nothing were removed, and counts and keybind names are translated.

### Security

- Removing a device or one of its sync scopes now stops its open live stream immediately.
- Novel source plugins and external login or reader pages can no longer call desktop application commands.
- A tracker login started in Settings can only be completed by the login window it opened.
- Removed an unused command that could write a file into Downloads.

## [0.0.1] - 2026-08-30

### Added

- Desktop library for comics, novels, EPUB and PDF content.
- Managed source and extension browsing backed by Suwayomi.
- Syncd desktop pairing with localized connection status and device context.
- Discord Rich Presence with privacy controls for titles, covers and reading progress.
- Built-in Nocturne, AMOLED, Dark, Midnight, Light, Warm and high-contrast themes, plus custom theme persistence.

### Changed

- Redesigned source browsing, extension details, pairing, toast and status surfaces around the shared theme tokens.
- Standardized typography, alignment, feedback icons and notification sizing across the desktop interface.
- Completed translations for English, Brazilian Portuguese, Spanish, Japanese and Simplified Chinese.

### Fixed

- Rich Presence now reconnects after Discord restarts and retries activity updates without overriding an active reader session.
- Source and repository counts now reflect runtime state instead of stale recommendation totals.
- Extension installation, APK selection, migration and update controls follow the active theme and preserve readable interaction states.
- Syncd startup, pairing and replication recover safely across daemon restarts.
- Release certification now waits for source indexing to converge before comparing workflow identity.

### Security

- Rotated the updater signing identity before publication.
- Audited the repository and release diff for embedded credentials and sensitive files.
