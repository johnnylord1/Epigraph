package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import epigraph.contract.EpigraphEntityId
import epigraph.contract.ReaderLocator
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter
import java.io.File

class V4BookDomainBridgeTest {
    @Test
    fun `new remote book uses configured default category unless assignment is tombstoned`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            Database.Schema.create(driver)
            val db = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
            db.categoriesQueries.insert("Lendo", 0, 0, "")
            val categoryId = db.categoriesQueries.selectLastInsertedRowId().executeAsOne()
            db.aethon_syncQueries.upsertCategoryScope(categoryId, "BOOK")
            val bridge = V4BookDomainBridge(AndroidDatabaseHandler(db, driver), root) { categoryId.toInt() }
            val hash = "b".repeat(64)
            bridge.applyRemoteRecords("core", "main", listOf(
                V4WireRecord(1, "books", "book.category", "lendo", false, V4Hlc(1, 0, "desktop"), "desktop",
                    buildJsonObject { put("name", "Lendo"); put("order", 0) }, 1),
                V4WireRecord(2, "books", "book.work", hash, false, V4Hlc(2, 0, "desktop"), "desktop",
                    buildJsonObject { put("fileSha256", hash); put("subtype", "epub"); put("title", "First") }, 2),
                V4WireRecord(3, "books", "book.category_assignment", "$hash|lendo", true, V4Hlc(3, 0, "desktop"), "desktop",
                    buildJsonObject { put("categoryKey", "lendo") }, 3),
            ))

            val first = db.local_booksQueries.findBySha256(hash).executeAsOne()
            assertTrue(db.local_booksQueries.findCategoryIds(first.book_id).executeAsList().isEmpty())

            val secondHash = "f".repeat(64)
            bridge.applyRemoteRecords("core", "main", listOf(
                V4WireRecord(4, "books", "book.work", secondHash, false, V4Hlc(4, 0, "desktop"), "desktop",
                    buildJsonObject { put("fileSha256", secondHash); put("subtype", "epub"); put("title", "Second") }, 4),
            ))
            val second = db.local_booksQueries.findBySha256(secondHash).executeAsOne()
            assertEquals(listOf(categoryId), db.local_booksQueries.findCategoryIds(second.book_id).executeAsList())
        }
    }

    @Test
    fun `reserved book categories are ignored on export and apply`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            Database.Schema.create(driver)
            val db = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
            listOf("Default", "Completed").forEach { name ->
                db.categoriesQueries.insert(name, 0, 0, "")
                db.aethon_syncQueries.upsertCategoryScope(db.categoriesQueries.selectLastInsertedRowId().executeAsOne(), "BOOK")
            }
            val bridge = V4BookDomainBridge(AndroidDatabaseHandler(db, driver), root)
            val reserved = listOf(
                V4WireRecord(1, "books", "book.category", "default", false, V4Hlc(1, 0, "desktop"), "desktop",
                    buildJsonObject { put("name", "Default"); put("order", 0) }, 1),
                V4WireRecord(2, "books", "book.category", "completed", false, V4Hlc(2, 0, "desktop"), "desktop",
                    buildJsonObject { put("name", "Completed"); put("order", 0) }, 2),
            )

            assertTrue(bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone")).none { it.entityType == "book.category" })
            JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { destDriver ->
                Database.Schema.create(destDriver)
                val dest = Database(destDriver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
                V4BookDomainBridge(AndroidDatabaseHandler(dest, destDriver), root).applyRemoteRecords("core", "main", reserved)
                assertTrue(dest.categoriesQueries.findAllBooks().executeAsList().isEmpty())
            }
        }
    }

    @Test
    fun `two exports with different clocks give equal digests`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = Database(
                driver = driver.also { Database.Schema.create(it) },
                chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
                mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
            )
            val bridge = V4BookDomainBridge(AndroidDatabaseHandler(db, driver), root)
            val hash = "e".repeat(64)
            bridge.applyRemoteRecords(
                "core", "main",
                listOf(
                    V4WireRecord(1, "books", "book.work", hash, false, V4Hlc(1, 0, "desktop"), "desktop",
                        buildJsonObject { put("fileSha256", hash); put("subtype", "epub"); put("title", "Digest Book") }, 1),
                ),
            )

            val digestsBefore = bridge.digestSnapshot("core", "main")
            val early = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone", wallClockMs = { 100L }))
            val late = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone", wallClockMs = { 9_000_000L }))

            assertTrue(digestsBefore.isNotEmpty())
            assertTrue(early.map { it.hlc } != late.map { it.hlc }, "Test clocks must actually differ")
            assertEquals(early.map { it.payload }, late.map { it.payload })
            assertEquals(digestsBefore, bridge.digestSnapshot("core", "main"))
        }
    }

    @Test
    fun `book and novel folders stay separate from same named comics category`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            Database.Schema.create(driver)
            val db = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
            db.categoriesQueries.insert("Reference", 0, 0, "")
            val comicId = db.categoriesQueries.selectLastInsertedRowId().executeAsOne()
            val handler = AndroidDatabaseHandler(db, driver)
            val bookBridge = V4BookDomainBridge(handler, root)
            val novelBridge = V4NovelDomainBridge(handler) { emptyMap() }
            val bookCategory = V4WireRecord(1, "books", "book.category", "reference", false, V4Hlc(1, 0, "desktop"), "desktop", buildJsonObject {
                put("name", "Reference")
                put("order", 0)
            }, 1)
            val novelCategory = V4WireRecord(2, "novels", "novel.category", "reference", false, V4Hlc(2, 0, "desktop"), "desktop", buildJsonObject {
                put("name", "Reference")
                put("order", 0)
            }, 2)

            bookBridge.applyRemoteRecords("core", "main", listOf(bookCategory))
            novelBridge.applyRemoteRecords("core", "main", listOf(novelCategory))

            val comics = db.categoriesQueries.findAllComics().executeAsList()
            val booksAndNovels = db.categoriesQueries.findAllBooks().executeAsList()
            assertEquals(listOf("Reference"), comics.map { it.name })
            assertEquals(1, booksAndNovels.count { it.name == "Reference" })
            assertNotEquals(comicId, booksAndNovels.single { it.name == "Reference" }._id)
        }
    }

    @Test
    fun `partial or invalid cover metadata is ignored without rejecting the book record`() {
        val hash = "a".repeat(64)
        assertNull(parseV4BookCoverMetadata(hash, null, "image/png"))
        assertNull(parseV4BookCoverMetadata(hash, 0, "image/png"))
        assertNull(parseV4BookCoverMetadata(hash, 32, "image/gif"))
        assertNull(parseV4BookCoverMetadata("A".repeat(64), 32, "image/png"))
        assertEquals(V4BookCoverMetadata(hash, 32, "image/png"), parseV4BookCoverMetadata(hash, 32, "image/png"))
    }

    @Test
    fun `desktop EPUB and PDF locator JSON matches Android ReaderLocator serializers`() {
        val epub = buildJsonObject {
            put("type", "epub")
            put("entityId", "desktop-epub")
            put("cfi", "epubcfi(/6/2)")
            put("href", "Text/chapter-1.xhtml")
            put("progression", 0.4)
        }
        val pdf = buildJsonObject {
            put("type", "pdf")
            put("entityId", "desktop-pdf")
            put("pageIndex", 4)
            put("pageOffset", 0.25)
            put("characterOffset", 8)
            put("totalPages", 10)
            put("documentProgression", 0.5)
        }

        val epubLocator = V4CoreHttpClient.DEFAULT_JSON.decodeFromJsonElement(ReaderLocator.serializer(), epub)
        val pdfLocator = V4CoreHttpClient.DEFAULT_JSON.decodeFromJsonElement(ReaderLocator.serializer(), pdf)
        assertEquals(ReaderLocator.Epub(EpigraphEntityId("desktop-epub"), "epubcfi(/6/2)", 0.4, "Text/chapter-1.xhtml"), epubLocator)
        assertEquals(epub, V4CoreHttpClient.DEFAULT_JSON.encodeToJsonElement(ReaderLocator.serializer(), epubLocator))
        assertEquals(ReaderLocator.Pdf(EpigraphEntityId("desktop-pdf"), 4, 0.25, 8, 10, 0.5), pdfLocator)
    }

    @Test
    fun `unbound book tombstone preserves an existing local book and ignores its child tombstone`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            Database.Schema.create(driver)
            val db = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
            val hash = "c".repeat(64)
            db.local_booksQueries.insert(
                bookId = "epub:sha256:$hash", contentType = "EPUB", sha256 = hash,
                displayName = "Local book", author = null, description = null, coverPath = null,
                coverAssetSha256 = null, coverAssetByteSize = null, coverAssetMimeType = null,
                privatePath = root.resolve("local.epub").absolutePath, mimeType = "application/epub+zip",
                byteSize = 10, chapterCount = null, pageCount = null, importedAt = 1, updatedAt = 1,
            )
            val bridge = V4BookDomainBridge(AndroidDatabaseHandler(db, driver), root)
            val tombstone = V4WireRecord(1, "books", "book.work", hash, true, V4Hlc(10, 0, "desktop"), "desktop", JsonNull, 10)
            val childTombstone = V4WireRecord(2, "books", "book.bookmark", "$hash|old", true, V4Hlc(11, 0, "desktop"), "desktop", JsonNull, 11)

            bridge.applyRemoteRecords("core", "main", listOf(tombstone, childTombstone))

            assertNotNull(db.local_booksQueries.findBySha256(hash).executeAsOneOrNull())
        }
    }

    @Test
    fun `preserved unbound local book keeps progress and bookmarks when child tombstones arrive in a later batch`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            Database.Schema.create(driver)
            val db = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
            val hash = "e".repeat(64)
            val bookId = "epub:sha256:$hash"
            db.local_booksQueries.insert(
                bookId = bookId, contentType = "EPUB", sha256 = hash,
                displayName = "Local book", author = null, description = null, coverPath = null,
                coverAssetSha256 = null, coverAssetByteSize = null, coverAssetMimeType = null,
                privatePath = root.resolve("local.epub").absolutePath, mimeType = "application/epub+zip",
                byteSize = 10, chapterCount = null, pageCount = null, importedAt = 1, updatedAt = 1,
            )
            val locatorJson = V4CoreHttpClient.DEFAULT_JSON.encodeToString(
                ReaderLocator.serializer(),
                ReaderLocator.Epub(EpigraphEntityId(bookId), "epubcfi(/6/2)", 0.4, "ch1.xhtml"),
            )
            db.local_booksQueries.upsertProgress(bookId, locatorJson, 0.4, 100L)
            db.local_booksQueries.upsertBookmark("bm-1", bookId, locatorJson, "Bm", null, 100L, 100L)

            val bridge = V4BookDomainBridge(AndroidDatabaseHandler(db, driver), root)
            val workTombstone = V4WireRecord(1, "books", "book.work", hash, true, V4Hlc(10, 0, "desktop"), "desktop", JsonNull, 10)
            bridge.applyRemoteRecords("core", "main", listOf(workTombstone))

            val progressTombstone = V4WireRecord(2, "books", "book.progress", hash, true, V4Hlc(11, 0, "desktop"), "desktop", JsonNull, 11)
            val bookmarkTombstone = V4WireRecord(3, "books", "book.bookmark", "$hash|bm-1", true, V4Hlc(12, 0, "desktop"), "desktop", JsonNull, 12)
            bridge.applyRemoteRecords("core", "main", listOf(progressTombstone, bookmarkTombstone))

            assertNotNull(db.local_booksQueries.findBySha256(hash).executeAsOneOrNull())
            assertNotNull(db.local_booksQueries.findProgress(bookId).executeAsOneOrNull())
            assertEquals(1, db.local_booksQueries.findBookmarks(bookId).executeAsList().size)
        }
    }

    @Test
    fun `book progress keeps the furthest position until a mark as unread made after the last read here`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            Database.Schema.create(driver)
            val db = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
            val bridge = V4BookDomainBridge(AndroidDatabaseHandler(db, driver), root)
            val hash = "c".repeat(64)
            val work = V4WireRecord(
                1, "books", "book.work", hash, false, V4Hlc(1, 0, "desktop"), "desktop",
                buildJsonObject { put("subtype", "epub"); put("title", "Example") }, 1,
            )
            val localRead = 20_000L
            fun remoteProgress(seq: Long, readAt: Long?, progress: Double, position: String, resetAt: Long? = null): V4WireRecord {
                val wireTime = 30_000L + seq
                val payload = buildJsonObject {
                    put("locator", V4CoreHttpClient.DEFAULT_JSON.encodeToJsonElement(
                        ReaderLocator.serializer(),
                        ReaderLocator.Epub(EpigraphEntityId("desktop-book"), position, progress, "chapter.xhtml"),
                    ))
                    put("progressPercent", progress)
                    put("updatedAtMs", wireTime)
                    if (readAt != null) put("lastReadAtMs", readAt)
                    if (resetAt != null) {
                        put("explicitResetHlc", buildJsonObject { put("tsMs", resetAt); put("counter", 0); put("deviceId", "desktop") })
                    }
                }
                return V4WireRecord(
                    seq, "books", "book.progress", hash, false, V4Hlc(wireTime, 0, "desktop"),
                    "desktop", payload, wireTime,
                )
            }

            bridge.applyRemoteRecords("core", "main", listOf(work, remoteProgress(2, null, 0.8, "legacy")))
            val book = db.local_booksQueries.findBySha256(hash).executeAsOne()
            fun assertProgress(readAt: Long, progress: Double, position: String) {
                val row = db.local_booksQueries.findProgress(book.book_id).executeAsOne()
                assertEquals(readAt, row.updated_at)
                assertEquals(progress, row.progression)
                val locator = V4CoreHttpClient.DEFAULT_JSON.decodeFromString(
                    ReaderLocator.serializer(), row.locator_json,
                ) as ReaderLocator.Epub
                assertEquals(position, locator.cfi)
            }
            assertProgress(0L, 0.8, "legacy")

            val localLocator = V4CoreHttpClient.DEFAULT_JSON.encodeToString(
                ReaderLocator.serializer(),
                ReaderLocator.Epub(EpigraphEntityId(book.book_id), "local-current", 0.6, "chapter.xhtml"),
            )
            db.local_booksQueries.upsertConfirmedProgress(book.book_id, localLocator, 0.6, localRead)

            // Behind the local position, a later read only moves the time of the last one, and the
            // Core hears of the local position again.
            val behind = listOf(remoteProgress(3, 21_000L, 0.3, "behind"))
            bridge.applyRemoteRecords("core", "main", behind)
            assertProgress(21_000L, 0.6, "local-current")
            val answer = bridge.furtherThan("core", "main", behind).single()
            assertEquals(hash, answer.entityKey)
            assertEquals("0.6", (answer.payload as JsonObject)["progressPercent"].toString())
            assertEquals("21000", (answer.payload as JsonObject)["lastReadAtMs"].toString())
            // Further on, it wins whatever its read time.
            val further = listOf(remoteProgress(4, 19_000L, 0.7, "further"))
            bridge.applyRemoteRecords("core", "main", further)
            assertEquals(emptyList<V4ItemDraft>(), bridge.furtherThan("core", "main", further))
            assertProgress(21_000L, 0.7, "further")
            bridge.applyRemoteRecords("core", "main", listOf(remoteProgress(5, null, 0.75, "unknown")))
            assertProgress(21_000L, 0.75, "unknown")
            // Equally far, the later read wins.
            db.local_booksQueries.upsertConfirmedProgress(book.book_id, localLocator, 0.8, localRead)
            bridge.applyRemoteRecords("core", "main", listOf(remoteProgress(6, 19_000L, 0.8, "tie-older")))
            assertProgress(localRead, 0.8, "local-current")
            bridge.applyRemoteRecords("core", "main", listOf(remoteProgress(7, 21_000L, 0.8, "tie-newer")))
            assertProgress(21_000L, 0.8, "tie-newer")

            // A mark as unread made before the last read here loses; one made after it wins.
            bridge.applyRemoteRecords("core", "main", listOf(remoteProgress(8, 20_500L, 0.0, "unread-before", 20_500L)))
            assertProgress(21_000L, 0.8, "tie-newer")
            db.local_booksQueries.upsertReadingState(book.book_id, 2, null)
            db.local_booksQueries.upsertChapterRead(book.book_id, 3, true, 1)
            db.local_booksQueries.upsertChapterBookmark(book.book_id, 1, true, 1)
            bridge.applyRemoteRecords("core", "main", listOf(remoteProgress(9, 22_000L, 0.0, "unread", 22_000L)))
            assertProgress(22_000L, 0.0, "unread")
            // The chapters read before it are unread too; their bookmarks stay.
            assertEquals(null, db.local_booksQueries.findReadingState(book.book_id).executeAsOneOrNull())
            val chapter = db.local_booksQueries.findChapterStates(book.book_id).executeAsOne()
            assertEquals(1L, chapter.chapter_index)
            assertEquals(null, chapter.read_override)
            bridge.applyRemoteRecords("core", "main", listOf(remoteProgress(10, 23_000L, 0.2, "reread", 22_000L)))
            assertProgress(23_000L, 0.2, "reread")

            // A mark made here and not sent yet outranks a position that is not newer than it.
            db.v4_syncQueries.enqueueV4Outbox(
                clientMutationId = "mark", serverId = "core", profileId = "main", domain = "books",
                entityType = "book.progress", entityKey = hash, deleted = 0, hlcTsMs = 24_000, hlcCounter = 1,
                hlcDeviceId = "phone",
                payloadJson = """{"explicitResetHlc":{"tsMs":24000,"counter":0,"deviceId":"phone"}}""",
                createdAtMs = 24_000,
            )
            db.local_booksQueries.upsertConfirmedProgress(book.book_id, localLocator, 0.0, 24_000L)
            bridge.applyRemoteRecords("core", "main", listOf(remoteProgress(11, 24_500L, 0.9, "echo", 22_000L)))
            assertProgress(24_000L, 0.0, "local-current")
        }
    }

    @Test
    fun `PDF state round trips through local reader tables and deletes cleanly`(@TempDir root: File) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            driver.execute(null, "PRAGMA foreign_keys = ON", 0)
            Database.Schema.create(driver)
            val db = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
            val bridge = V4BookDomainBridge(AndroidDatabaseHandler(db, driver), root)
            val hash = "a".repeat(64)
            val locator = buildJsonObject {
                put("type", "pdf")
                put("entityId", "desktop-book")
                put("pageIndex", 5)
                put("documentProgression", 0.5)
            }
            val payloads = listOf(
                Triple("book.work", hash, buildJsonObject {
                    put("fileSha256", hash)
                    put("subtype", "pdf")
                    put("title", "Example")
                    put("pageCount", 10)
                    put("coverSha256", "b".repeat(64))
                }),
                Triple("book.progress", hash, buildJsonObject {
                    put("locator", locator)
                    put("progressPercent", 0.5)
                }),
                Triple("book.bookmark", "$hash|bookmark", buildJsonObject { put("locator", locator) }),
                Triple("book.category", "reference", buildJsonObject { put("name", "Reference") }),
                Triple("book.category_assignment", "$hash|reference", buildJsonObject { put("categoryKey", "reference") }),
                Triple("book.highlight", "$hash|highlight", buildJsonObject {
                    put("startLocator", locator)
                    put("endLocator", locator)
                    put("selectedText", "Example text")
                }),
            )
            val records = payloads.mapIndexed { index, (type, key, payload) ->
                val seq = index + 1L
                V4WireRecord(seq, "books", type, key, false, V4Hlc(seq, 0, "desktop"), "desktop", payload, seq)
            }
            bridge.applyRemoteRecords("core", "main", records.reversed())
            val book = db.local_booksQueries.findBySha256(hash).executeAsOne()
            assertEquals(File(File(root, "pdf"), "$hash.pdf").absolutePath, book.private_path)
            assertEquals(0.5, db.local_booksQueries.findProgress(book.book_id).executeAsOne().progression)
            assertEquals(1, db.local_booksQueries.findBookmarks(book.book_id).executeAsList().size)
            assertEquals(1, db.local_booksQueries.findHighlights(book.book_id).executeAsList().size)
            assertEquals(1, db.local_booksQueries.findCategoryIds(book.book_id).executeAsList().size)
            val exported = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            assertEquals(payloads.map { it.first to it.second }.toSet(), exported.map { it.entityType to it.entityKey }.toSet())

            val deleted = records.first().copy(serverSeq = 10, hlc = V4Hlc(10, 0, "desktop"), deleted = true, payload = JsonNull)
            bridge.applyRemoteRecords("core", "main", listOf(deleted) + records)
            assertNull(db.local_booksQueries.findBySha256(hash).executeAsOneOrNull())
            assertNull(db.local_booksQueries.findProgress(book.book_id).executeAsOneOrNull())
            assertEquals(emptyList<Any>(), db.local_booksQueries.findBookmarks(book.book_id).executeAsList())
        }
    }
}
