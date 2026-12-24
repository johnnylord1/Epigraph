package epigraph.sync

import epigraph.contract.EpigraphEntityId
import epigraph.contract.BookEntrySnapshot
import epigraph.contract.ClientMutationId
import epigraph.contract.ContentType
import epigraph.contract.DeviceId
import epigraph.contract.ReaderLocator
import epigraph.contract.SyncCommand
import epigraph.contract.SyncCommandEnvelope
import epigraph.contract.operationWireName
import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database

class EpigraphBookMutationRouterTest {
    private val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).also(Database.Schema::create)
    private val database = Database(
        driver,
        chaptersAdapter = tachiyomi.data.Chapters.Adapter(yokai.data.memoColumnAdapter),
        mangasAdapter = tachiyomi.data.Mangas.Adapter(yokai.data.memoColumnAdapter),
    )
    private val coordinator = EpigraphMutationCoordinator(
        AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO),
    )
    private var mutationSequence = 0
    private val router = EpigraphBookMutationRouter(
        coordinator = coordinator,
        deviceId = DeviceId("phone-a"),
        mutationIds = ClientMutationIdFactory { ClientMutationId("book-${++mutationSequence}") },
        clock = { 1_000 },
    )
    private val json = Json {
        classDiscriminator = "operation"
        ignoreUnknownKeys = false
    }

    @AfterEach
    fun closeDriver() = driver.close()

    @Test
    fun `book writes and outbox commands commit as one transaction`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        val categoryId = insertCategory("Favorites", 0)
        router.setCategory(BOOK_ID.value, categoryId, enabled = true)
        router.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/2)", 0.4),
        )
        router.upsertBookmark(
            BookBookmarkMutation(
                bookmarkId = "bookmark-1",
                bookId = BOOK_ID.value,
                locator = ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/4)", 0.5),
                label = "Chapter",
                note = "Note",
                createdAtEpochMillis = 1_100,
                updatedAtEpochMillis = 1_200,
            ),
        )
        router.upsertHighlight(
            BookHighlightMutation(
                highlightId = "highlight-1",
                bookId = BOOK_ID.value,
                start = ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/4)", 0.5),
                end = ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/6)", 0.55),
                selectedText = "Selected text",
                colorArgb = 0xffaa55,
                note = "Highlight note",
                createdAtEpochMillis = 1_300,
                updatedAtEpochMillis = 1_400,
            ),
        )

        assertNotNull(database.local_booksQueries.findById(BOOK_ID.value).executeAsOneOrNull())
        assertEquals(1, database.local_booksQueries.findCategoryIds(BOOK_ID.value).executeAsList().size)
        assertEquals(1, database.local_booksQueries.findBookmarks(BOOK_ID.value).executeAsList().size)
        assertEquals(1, database.local_booksQueries.findHighlights(BOOK_ID.value).executeAsList().size)
        val publication = database.aethon_syncQueries.selectAssetManifest(BOOK_HASH).executeAsOne()
        assertEquals("PENDING_UPLOAD", publication.state)
        assertEquals(false, publication.remote_available)
        assertEquals("/private/$BOOK_HASH.epub", publication.local_uri)
        val assetLink = database.aethon_syncQueries.selectEntityAssets(BOOK_ID.value).executeAsOne()
        assertEquals(BOOK_HASH, assetLink.sha256)
        assertEquals("PUBLICATION", assetLink.role)

        assertEquals(6, coordinator.pendingCount())
        val waiting = database.aethon_syncQueries.selectReadyMutations(2_000, 20).executeAsList()
        assertEquals(5, waiting.size)
        assertTrue(waiting.none { it.entity_type == "book.entry" })
        markPublicationUploaded()
        val rows = database.aethon_syncQueries.selectReadyMutations(2_000, 20).executeAsList()
        assertEquals(6, rows.size)
        assertEquals(
            listOf(
                "upsert_book_entry",
                "upsert_category",
                "set_book_category_assignments",
                "set_progress",
                "upsert_book_bookmark",
                "upsert_book_highlight",
            ),
            rows.map { row -> json.decodeFromString<SyncCommandEnvelope>(row.payload_json).command.operationWireName() },
        )
    }

    @Test
    fun `categories with negative local sort publish their non-negative rank among books folders`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        insertCategory("Comics", -5)
        val first = insertCategory("First", -1)
        database.aethon_syncQueries.upsertCategoryScope(first, "BOOK")
        val second = insertCategory("Second", 0)

        router.setCategory(BOOK_ID.value, second, enabled = true)

        val commands = database.aethon_syncQueries.selectReadyMutations(2_000, 20).executeAsList()
            .map { json.decodeFromString<SyncCommandEnvelope>(it.payload_json).command }
        val category = commands.filterIsInstance<SyncCommand.UpsertCategory>().single()
        assertEquals(1L, category.position)
        assertEquals(1L, database.aethon_syncQueries.selectCategoryIdentityByLocalIdAndScope(second, "BOOK").executeAsOne().sort_order)
    }

    @Test
    fun `a book in a folder bound to a comic category gets its own book category`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        val folder = insertCategory("Favorites", 0)
        val comicCategory = "suwayomi:server:desk:profile:main:category:42"
        database.aethon_syncQueries.upsertCategoryIdentity(
            entityId = comicCategory,
            localCategoryId = folder,
            contentScope = "MANGA",
            name = "Favorites",
            sortOrder = 1,
            updatedAt = 1,
        )

        router.setCategory(BOOK_ID.value, folder, enabled = true)

        val commands = database.aethon_syncQueries.selectReadyMutations(2_000, 20).executeAsList()
            .map { json.decodeFromString<SyncCommandEnvelope>(it.payload_json).command }
        val category = commands.filterIsInstance<SyncCommand.UpsertCategory>().single()
        assertEquals("book-category-local-$folder", category.entityId.value)
        val assignment = commands.filterIsInstance<SyncCommand.SetBookCategoryAssignments>().single()
        assertEquals(listOf("book-category-local-$folder"), assignment.categoryIds.map { it.value })
        val comic = database.aethon_syncQueries.selectCategoryIdentityByEntityId(comicCategory).executeAsOne()
        assertEquals("MANGA", comic.content_scope)
        assertEquals(folder, comic.local_category_id)
    }

    @Test
    fun `PDF progress without document progression changes neither state nor outbox`() = runTest {
        val pdfHash = "b".repeat(64)
        val pdfId = EpigraphEntityId("pdf:sha256:$pdfHash")
        router.publish(
            snapshot(
                bookId = pdfId,
                contentType = ContentType.PDF,
                sha256 = pdfHash,
                mimeType = "application/pdf",
            ),
            "/private/$pdfHash.pdf",
            null,
        )
        val before = coordinator.pendingCount()

        val failure = runCatching {
            router.saveProgress(pdfId.value, ReaderLocator.Pdf(pdfId, pageIndex = 2))
        }.exceptionOrNull()
        assertInstanceOf(IllegalStateException::class.java, failure)

        assertEquals(before, coordinator.pendingCount())
        assertEquals(null, database.local_booksQueries.findProgress(pdfId.value).executeAsOneOrNull())
    }

    @Test
    fun `latest unattempted book progress replaces the stale offline position`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/2)", 0.2),
        )
        router.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/8)", 0.8),
        )

        val progressRows = database.aethon_syncQueries
            .selectReadyMutations(2_000, 20)
            .executeAsList()
            .filter { it.entity_type == "book.progress" }

        assertEquals(1, progressRows.size)
        val envelope = json.decodeFromString<SyncCommandEnvelope>(progressRows.single().payload_json)
        val progress = assertInstanceOf(SyncCommand.SetProgress::class.java, envelope.command)
        assertEquals(0.8, (progress.locator as ReaderLocator.Epub).progression)
        assertEquals(0.8, database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne().progression)
    }

    @Test
    fun `older progress callback cannot overwrite a newer reader position`() = runTest {
        var now = 1_000L
        val timestampedRouter = EpigraphBookMutationRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone-a"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("ordered-${++mutationSequence}") },
            clock = { now },
        )
        timestampedRouter.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        now = 3_000L
        timestampedRouter.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/8)", 0.8),
        )
        now = 2_000L
        timestampedRouter.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/2)", 0.2),
        )

        val progressRows = database.aethon_syncQueries
            .selectReadyMutations(4_000, 20)
            .executeAsList()
            .filter { it.entity_type == "book.progress" }
        val envelope = json.decodeFromString<SyncCommandEnvelope>(progressRows.single().payload_json)
        val progress = assertInstanceOf(SyncCommand.SetProgress::class.java, envelope.command)

        assertEquals(0.8, (progress.locator as ReaderLocator.Epub).progression)
        assertEquals(0.8, database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne().progression)
    }

    @Test
    fun `progress keeps the time the reader moved, not the time it was written`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)

        router.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/4)", 0.4),
            readAtEpochMillis = 600,
        )

        val row = progressOutbox().single()
        assertEquals(600L, row.created_at)
        assertEquals(600L, database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne().updated_at)
    }

    @Test
    fun `a move older than the stored position changes nothing and keeps the newer command`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/8)", 0.8),
            readAtEpochMillis = 3_000,
        )
        val before = coordinator.pendingCount()

        router.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/2)", 0.2),
            readAtEpochMillis = 2_000,
        )

        assertEquals(before, coordinator.pendingCount())
        val envelope = json.decodeFromString<SyncCommandEnvelope>(progressOutbox().single().payload_json)
        val progress = assertInstanceOf(SyncCommand.SetProgress::class.java, envelope.command)
        assertEquals(0.8, (progress.locator as ReaderLocator.Epub).progression)
        val stored = database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne()
        assertEquals(0.8, stored.progression)
        assertEquals(3_000L, stored.updated_at)
    }

    @Test
    fun `a newer position from another device is not overwritten or answered by an older move`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        val remote = ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/10)", 0.9)
        database.local_booksQueries.upsertProgress(
            BOOK_ID.value,
            json.encodeToString(ReaderLocator.serializer(), remote),
            0.9,
            5_000,
        )
        val before = coordinator.pendingCount()

        router.saveProgress(
            BOOK_ID.value,
            ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/2)", 0.2),
            readAtEpochMillis = 4_000,
        )

        assertEquals(before, coordinator.pendingCount())
        assertTrue(progressOutbox().isEmpty())
        val stored = database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne()
        assertEquals(0.9, stored.progression)
        assertEquals(5_000L, stored.updated_at)
    }

    @Test
    fun `going back in a book keeps the furthest position and only moves its read time`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveProgress(BOOK_ID.value, ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/8)", 0.8), readAtEpochMillis = 2_000)

        router.saveProgress(BOOK_ID.value, ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/2)", 0.2), readAtEpochMillis = 3_000)

        val stored = database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne()
        assertEquals(0.8, stored.progression)
        assertEquals(3_000L, stored.updated_at)
        val envelope = json.decodeFromString<SyncCommandEnvelope>(progressOutbox().single().payload_json)
        val progress = assertInstanceOf(SyncCommand.SetProgress::class.java, envelope.command)
        assertEquals("epubcfi(/6/8)", (progress.locator as ReaderLocator.Epub).cfi)
    }

    @Test
    fun `a further position wins even when it was read earlier`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveProgress(BOOK_ID.value, ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/2)", 0.2), readAtEpochMillis = 3_000)

        router.saveProgress(BOOK_ID.value, ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/8)", 0.8), readAtEpochMillis = 2_000)

        val stored = database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne()
        assertEquals(0.8, stored.progression)
        assertEquals(3_000L, stored.updated_at)
    }

    @Test
    fun `only a mark as unread queues a reset, and reading on before it is sent goes with it`() = runTest {
        database.v4_syncQueries.upsertV4SyncState(
            serverId = "core", profileId = "main", serverSeq = 1, minReplayableSeq = 0, lastSnapshotEtag = null,
            hlcLastTsMs = 4_000, hlcLastCounter = 3, clockOffsetMs = -1_000, initialSyncCompleted = 1, updatedAtMs = 1,
        )
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        fun resets() = database.v4_syncQueries.selectV4OutboxDue(
            serverId = "core", profileId = "main", domains = listOf("books"),
            syncComics = 0, syncNovels = 0, reconcileComicRepositories = 0, reconcileComicExtensions = 0,
            reconcileNovelRepositories = 0, reconcileNovelPlugins = 0, nowMs = Long.MAX_VALUE, limit = 10,
        ).executeAsList()
        fun place(cfi: String, progression: Double) = ReaderLocator.Epub(BOOK_ID, cfi, progression)

        router.saveProgress(BOOK_ID.value, place("far", 0.8), readAtEpochMillis = 2_000)
        router.saveProgress(BOOK_ID.value, place("back", 0.2), readAtEpochMillis = 3_000)
        assertTrue(resets().isEmpty(), "reading is never a reset")

        router.saveProgress(BOOK_ID.value, place("start", 0.0), readAtEpochMillis = 5_000, reset = true)
        val mark = resets().single()
        assertEquals("book.progress", mark.entity_type)
        assertEquals(BOOK_HASH, mark.entity_key)
        // 5_000 - 1_000 equals the last engine clock, so the counter moves past it.
        assertEquals(4_000, mark.hlc_ts_ms)
        assertEquals(5, mark.hlc_counter)
        val sent = json.parseToJsonElement(mark.payload_json).jsonObject
        assertEquals("0.0", sent["progressPercent"]!!.jsonPrimitive.content)
        assertEquals("4", sent["explicitResetHlc"]!!.jsonObject["counter"]!!.jsonPrimitive.content)
        assertEquals(0.0, database.local_booksQueries.findProgress(BOOK_ID.value).executeAsOne().progression)

        router.saveProgress(BOOK_ID.value, place("reread", 0.1), readAtEpochMillis = 6_000)
        val after = resets().single()
        assertEquals(5_000, after.hlc_ts_ms)
        val resent = json.parseToJsonElement(after.payload_json).jsonObject
        assertEquals("0.1", resent["progressPercent"]!!.jsonPrimitive.content)
        assertEquals(sent["explicitResetHlc"], resent["explicitResetHlc"])
    }

    @Test
    fun `the same move written twice enqueues one command`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        val locator = ReaderLocator.Epub(BOOK_ID, "epubcfi(/6/4)", 0.4)
        router.saveProgress(BOOK_ID.value, locator, readAtEpochMillis = 700)
        val before = coordinator.pendingCount()

        router.saveProgress(BOOK_ID.value, locator, readAtEpochMillis = 700)

        assertEquals(before, coordinator.pendingCount())
        assertEquals(1, progressOutbox().size)
    }

    @Test
    fun `discovered book structure updates metadata without resetting asset state`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        database.aethon_syncQueries.updateAssetMaterialization(
            localUri = "/private/$BOOK_HASH.epub",
            remoteAvailable = true,
            state = "AVAILABLE",
            updatedAt = 1_500,
            sha256 = BOOK_HASH,
            contentType = ContentType.EPUB.name,
            byteSize = 123,
            mimeType = "application/epub+zip",
        )
        val initialOutboxCount = coordinator.pendingCount()

        router.saveStructure(BOOK_ID.value, chapterCount = 29, pageCount = null)

        val book = database.local_booksQueries.findById(BOOK_ID.value).executeAsOne()
        assertEquals(29L, book.chapter_count)
        val asset = database.aethon_syncQueries.selectAssetManifest(BOOK_HASH).executeAsOne()
        assertEquals("AVAILABLE", asset.state)
        assertEquals(true, asset.remote_available)
        assertEquals(initialOutboxCount, coordinator.pendingCount())
        val structureRow = database.aethon_syncQueries.selectReadyMutations(2_000, 20)
            .executeAsList()
            .last()
        val envelope = json.decodeFromString<SyncCommandEnvelope>(structureRow.payload_json)
        val command = assertInstanceOf(SyncCommand.UpsertBookEntry::class.java, envelope.command)
        assertEquals(29, command.entry.chapterCount)
    }

    @Test
    fun `editing the title and author writes the book and its sync command together`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveStructure(BOOK_ID.value, chapterCount = 29, pageCount = null)

        router.saveTitleAndAuthor(BOOK_ID.value, title = "New name", author = "New author")

        val book = database.local_booksQueries.findById(BOOK_ID.value).executeAsOne()
        assertEquals("New name", book.display_name)
        assertEquals("New author", book.author)
        assertEquals(29L, book.chapter_count)
        assertEquals(1, coordinator.pendingCount())
        markPublicationUploaded()
        val row = database.aethon_syncQueries.selectReadyMutations(Long.MAX_VALUE, 20)
            .executeAsList()
            .last()
        val envelope = json.decodeFromString<SyncCommandEnvelope>(row.payload_json)
        val command = assertInstanceOf(SyncCommand.UpsertBookEntry::class.java, envelope.command)
        assertEquals("New name", command.entry.title)
        assertEquals("New author", command.entry.author)
        assertEquals(29, command.entry.chapterCount)
    }

    @Test
    fun `saving the same title and author enqueues nothing`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveTitleAndAuthor(BOOK_ID.value, title = "New name", author = null)
        val pending = coordinator.pendingCount()

        router.saveTitleAndAuthor(BOOK_ID.value, title = "New name", author = null)

        assertEquals(pending, coordinator.pendingCount())
    }

    @Test
    fun `unchanged book structure does not enqueue duplicate metadata`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveStructure(BOOK_ID.value, chapterCount = 29, pageCount = null)
        val pending = coordinator.pendingCount()

        router.saveStructure(BOOK_ID.value, chapterCount = 29, pageCount = null)

        assertEquals(pending, coordinator.pendingCount())
    }

    @Test
    fun `local structure repairs an older confirmed Core entry`() = runTest {
        router.publish(snapshot(), "/private/$BOOK_HASH.epub", coverPath = null)
        router.saveStructure(BOOK_ID.value, chapterCount = 29, pageCount = null)
        database.aethon_syncQueries.deleteUnattemptedMutationForEntity(
            deviceId = "phone-a",
            scopeId = "books:global",
            entityType = "book.entry",
            entityId = BOOK_ID.value,
        )
        database.aethon_syncQueries.upsertCoreReplicaRecord(
            scopeId = "books:global",
            entityType = "book.entry",
            entityId = BOOK_ID.value,
            serverVersion = 10,
            lamport = 10,
            recordJson = """{"tocCount":1,"spineCount":1,"sectionCount":1}""",
            payloadSha256 = "c".repeat(64),
        )

        router.saveStructure(BOOK_ID.value, chapterCount = 29, pageCount = null)

        assertEquals(1, coordinator.pendingCount())
        markPublicationUploaded()
        val row = database.aethon_syncQueries.selectReadyMutations(2_000, 20).executeAsOne()
        val envelope = json.decodeFromString<SyncCommandEnvelope>(row.payload_json)
        val command = assertInstanceOf(SyncCommand.UpsertBookEntry::class.java, envelope.command)
        assertEquals(29, command.entry.chapterCount)
    }

    private fun progressOutbox() = database.aethon_syncQueries
        .selectReadyMutations(10_000, 20)
        .executeAsList()
        .filter { it.entity_type == "book.progress" }

    private fun markPublicationUploaded() {
        database.aethon_syncQueries.updateAssetMaterialization(
            localUri = "/private/$BOOK_HASH.epub",
            remoteAvailable = true,
            state = "AVAILABLE",
            updatedAt = 1_500,
            sha256 = BOOK_HASH,
            contentType = ContentType.EPUB.name,
            byteSize = 123,
            mimeType = "application/epub+zip",
        )
    }

    private fun insertCategory(name: String, sort: Long): Long {
        database.categoriesQueries.insert(name, sort, flags = 0, mangaOrder = "")
        return database.categoriesQueries.selectLastInsertedRowId().executeAsOne()
    }

    private fun snapshot(
        bookId: EpigraphEntityId = BOOK_ID,
        contentType: ContentType = ContentType.EPUB,
        sha256: String = BOOK_HASH,
        mimeType: String = "application/epub+zip",
    ) = BookEntrySnapshot(
        bookId = bookId,
        contentType = contentType,
        sha256 = sha256,
        title = "Example book",
        author = "Author",
        description = "Description",
        mimeType = mimeType,
        byteSize = 123,
        createdAtEpochMillis = 100,
        updatedAtEpochMillis = 100,
    )

    private companion object {
        const val BOOK_HASH = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        val BOOK_ID = EpigraphEntityId("epub:sha256:$BOOK_HASH")
    }
}
