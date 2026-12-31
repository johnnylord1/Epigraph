package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter
import java.nio.file.Files
import java.nio.file.Path
import kotlin.time.measureTimedValue

class V4ComicDomainBridgeTest {
    @Test
    fun `new synced comic without local plugin metadata stays eligible for hydration`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val work = wire(
                type = "comic.work",
                key = "123:/manga/synced",
                seq = 1,
                payload = """{"sourceId":"123","url":"/manga/synced","title":"Synced comic"}""",
            )

            bridge.applyRemoteRecords("core", "main", listOf(work))

            val imported = db.mangasQueries.findFavorites().executeAsOne()
            assertEquals("Synced comic", imported.title)
            assertFalse(imported.initialized)
        }
    }

    @Test
    fun `local metadata hydration keeps the synced comic metadata in V4 drafts`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val work = wire(
                type = "comic.work",
                key = "123:/manga/hydrated",
                seq = 1,
                payload = """{"sourceId":"123","url":"/manga/hydrated","title":"Synced title","author":"Synced author","description":"Synced description","genre":"Synced genre","status":1,"thumbnailUrl":"https://core.test/cover.jpg","initialized":false}""",
            )
            bridge.applyRemoteRecords("core", "main", listOf(work))
            val imported = db.mangasQueries.findFavorites().executeAsOne()
            val memo = captureV4HydrationBaseline(
                imported.memo, imported.artist, imported.author, imported.description, imported.genre,
                imported.status.toInt(), imported.thumbnail_url, imported.initialized,
            )
            db.mangasQueries.update(
                mangaId = imported._id, source = null, url = null, artist = "Local artist",
                author = "Local author", description = "Local description", genre = "Local genre",
                title = null, status = 2, thumbnailUrl = "https://plugin.test/cover.jpg", favorite = null,
                lastUpdate = null, initialized = true, viewer = null, hideTitle = null, chapterFlags = null,
                dateAdded = null, filteredScanlators = null, updateStrategy = null, coverLastModified = null,
                nextUpdate = null, fetchInterval = null, memo = memoColumnAdapter.encode(memo),
            )

            val payload = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
                .single { it.entityType == "comic.work" }.payload.jsonObject
            assertEquals("Synced title", payload["title"]?.toString()?.trim('"'))
            assertEquals("Synced author", payload["author"]?.toString()?.trim('"'))
            assertEquals("Synced description", payload["description"]?.toString()?.trim('"'))
            assertEquals("Synced genre", payload["genre"]?.toString()?.trim('"'))
            assertEquals(1, payload["status"]?.toString()?.toLong())
            assertEquals("https://core.test/cover.jpg", payload["thumbnailUrl"]?.toString()?.trim('"'))
            assertEquals("false", payload["initialized"]?.toString())
        }
    }

    @Test
    fun `new remote favorite comic uses configured default category`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            db.categoriesQueries.insert("Lendo", 0, 0, "")
            val categoryId = db.categoriesQueries.selectLastInsertedRowId().executeAsOne()
            val bridge = V4ComicDomainBridge(handler(db, driver)) { categoryId.toInt() }
            bridge.applyRemoteRecords("core", "main", listOf(
                V4WireRecord(1, "comics", "comic.work", "123:/manga/new", false, V4Hlc(1, 0, "desktop"), "desktop",
                    buildJsonObject { put("sourceId", 123); put("url", "https://example.org/manga/new"); put("title", "New"); put("favorite", true) }, 1),
            ))

            val comic = db.mangasQueries.findFavorites().executeAsOne()
            assertEquals(listOf(categoryId), db.categoriesQueries.findAllByMangaId(comic._id).executeAsList().map { it._id })
        }
    }

    @Test
    fun `restored comics library projects into a fresh Android database`(@TempDir temp: Path) = runTest {
        val fixture = System.getenv("EPIGRAPH_V4_RESTORED_COMICS_DB")
        assumeTrue(!fixture.isNullOrBlank(), "Set EPIGRAPH_V4_RESTORED_COMICS_DB to a restored v66 database")
        val copy = Files.copy(Path.of(fixture), temp.resolve("source.db"))
        val json = V4CoreHttpClient.DEFAULT_JSON
        val (export, exportTime) = measureTimedValue {
            JdbcSqliteDriver("jdbc:sqlite:$copy").use { driver ->
                Database.Schema.migrate(driver, oldVersion = 66, newVersion = 67)
                val source = Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
                V4ComicDomainBridge(handler(source, driver)).exportLocalSnapshot("core", "main", V4HlcClock("source"))
            }
        }
        assertTrue(export.count { it.entityType == "comic.work" } >= 600)
        assertTrue(export.count { it.entityType == "comic.chapter" } >= 30_000)

        val fixtureOutput = System.getenv("EPIGRAPH_V4_BATCH_FIXTURE_DIR")
        if (!fixtureOutput.isNullOrBlank()) {
            val output = Files.createDirectories(Path.of(fixtureOutput))
            export.chunked(20_000).forEachIndexed { index, items ->
                Files.writeString(output.resolve("bulk-$index.json"), json.encodeToString(V4BatchRequest(items)))
            }
        }

        val coreSnapshot = System.getenv("EPIGRAPH_V4_SNAPSHOT_FIXTURE")
        val records = if (coreSnapshot.isNullOrBlank()) {
            export.mapIndexed { index, item ->
                V4WireRecord(index.toLong() + 1, item.domain, item.entityType, item.entityKey, item.deleted,
                    item.hlc, "source", item.payload)
            }
        } else {
            json.decodeFromString<V4SnapshotResponse>(Files.readString(Path.of(coreSnapshot))).records
        }
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val dest = database(driver)
            driver.execute(null, "PRAGMA foreign_keys = ON", 0)
            val bridge = V4ComicDomainBridge(handler(dest, driver))
            val (_, applyTime) = measureTimedValue { bridge.applyRemoteRecords("core", "main", records) }
            val restored = bridge.exportLocalSnapshot("core", "main", V4HlcClock("destination"))
            val expected = export.groupBy { it.entityType }.mapValues { (_, items) -> items.map { it.entityKey }.toSet() }
            val actual = restored.groupBy { it.entityType }.mapValues { (_, items) -> items.map { it.entityKey }.toSet() }
            for ((type, keys) in expected) {
                assertEquals(keys.size, actual[type]?.size, type)
                assertTrue(actual[type]?.containsAll(keys) == true, type)
            }
            println("V4 real comics fixture counts=${expected.mapValues { it.value.size }} export=$exportTime apply=$applyTime")
        }
    }

    @Test
    fun `real library tables export and reapply a comic with progress categories history and tracking`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { sourceDriver ->
            val source = database(sourceDriver)
            sourceDriver.execute(null, """
                INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
                VALUES (42, 123, 'https://mirror-one.example/manga/a?style=list', 'Example', 1, 1, 1, 0, 0, 0),
                       (43, 0, '/local/book', 'Local only', 1, 1, 1, 0, 0, 0)
            """.trimIndent(), 0)
            sourceDriver.execute(null, """
                INSERT INTO chapters (_id, manga_id, url, name, read, bookmark, last_page_read, pages_left,
                    chapter_number, source_order, date_fetch, date_upload)
                VALUES (7, 42, 'https://mirror-one.example/ch/1/?style=list', 'Chapter 1', 1, 1, 8, 0, 1, 1, 20, 10)
            """.trimIndent(), 0)
            source.categoriesQueries.insert("Reading", 1, 0, "")
            val category = source.categoriesQueries.selectLastInsertedRowId().executeAsOne()
            source.mangas_categoriesQueries.insert(42, category)
            source.historyQueries.upsertSyncedLastRead(7, 100)
            source.manga_syncQueries.insert(42, 1, 99, null, "Example", 1.0, 16, 1, 8.0, "", 0, 0)

            val export = V4ComicDomainBridge(handler(source, sourceDriver))
                .exportLocalSnapshot("core", "main", V4HlcClock("source", wallClockMs = { 200L }))
            assertEquals(
                setOf("comic.work", "comic.chapter", "comic.category", "comic.category_assignment", "comic.history", "comic.tracking"),
                export.map { it.entityType }.toSet(),
            )
            assertEquals(6, export.size)
            assertEquals("123:/manga/a|/ch/1", export.single { it.entityType == "comic.chapter" }.entityKey)

            JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { destDriver ->
                val dest = database(destDriver)
                val bridge = V4ComicDomainBridge(handler(dest, destDriver))
                val records = export.mapIndexed { index, item ->
                    V4WireRecord(index.toLong() + 1, item.domain, item.entityType, item.entityKey, item.deleted,
                        item.hlc, "source", item.payload)
                }
                bridge.applyRemoteRecords("core", "main", records.reversed())
                bridge.applyRemoteRecords("core", "main", records)

                val manga = dest.mangasQueries.findFavorites().executeAsOne()
                val chapter = dest.chaptersQueries.getBackupChaptersByMangaId(manga._id).executeAsOne()
                assertEquals("Example", manga.title)
                assertTrue(chapter.read)
                assertTrue(chapter.bookmark)
                assertEquals(8L, chapter.last_page_read)
                assertEquals("Reading", dest.categoriesQueries.findAllByMangaId(manga._id).executeAsOne().name)
                assertEquals(100L, dest.historyQueries.getBackupByMangaId(manga._id).executeAsOne().history_last_read)
                assertEquals(99L, dest.manga_syncQueries.getAllByMangaId(manga._id).executeAsOne().remote_id)
            }
        }
    }

    @Test
    fun `single-build export and digest match the separate export and digest`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            driver.execute(null, """
                INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
                VALUES (42, 123, 'https://mirror-one.example/manga/a?style=list', 'Example', 1, 1, 1, 0, 0, 0),
                       (43, 0, '/local/book', 'Local only', 1, 1, 1, 0, 0, 0)
            """.trimIndent(), 0)
            driver.execute(null, """
                INSERT INTO chapters (_id, manga_id, url, name, read, bookmark, last_page_read, pages_left,
                    chapter_number, source_order, date_fetch, date_upload)
                VALUES (7, 42, 'https://mirror-one.example/ch/1/?style=list', 'Chapter 1', 1, 1, 8, 0, 1, 1, 20, 10)
            """.trimIndent(), 0)
            db.categoriesQueries.insert("Reading", 1, 0, "")
            val category = db.categoriesQueries.selectLastInsertedRowId().executeAsOne()
            db.mangas_categoriesQueries.insert(42, category)
            db.historyQueries.upsertSyncedLastRead(7, 100)
            db.manga_syncQueries.insert(42, 1, 99, null, "Example", 1.0, 16, 1, 8.0, "", 0, 0)
            val bridge = V4ComicDomainBridge(handler(db, driver))

            val separateOutgoing = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone", wallClockMs = { 100L }))
            val separateDigests = bridge.digestSnapshot("core", "main")
            val pass = bridge.exportAndDigest("core", "main", V4HlcClock("phone", wallClockMs = { 100L }))

            assertTrue(separateOutgoing.isNotEmpty())
            assertEquals(separateOutgoing, pass.outgoing)
            assertEquals(separateDigests, pass.digests)
        }
    }

    @Test
    fun `streamed history on the next page resolves a chapter inserted on the prior page`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val session = bridge.remoteApplySession("core", "main")
            val workKey = "123:/manga/cross-page"
            val chapterKey = "$workKey|/ch/1"
            val pageOne = listOf(
                wire("comic.work", workKey, 1, payload = """{"sourceId":"123","url":"/manga/cross-page","title":"Cross page"}"""),
                wire("comic.chapter", chapterKey, 2, payload = """{"workKey":"$workKey","url":"/ch/1","name":"Chapter 1","isRead":true,"lastPageRead":4}"""),
            )
            val pageTwo = listOf(
                wire("comic.chapter", chapterKey, 3, payload = """{"workKey":"$workKey","url":"/ch/1","name":"Chapter 1 revised","isRead":true,"lastPageRead":8}"""),
                wire("comic.history", workKey, 4, payload = """{"workKey":"$workKey","chapterKey":"$chapterKey","lastReadAtMs":300}"""),
            )

            val streamedPageOne = applyStreamingPage(session, pageOne)
            val streamedPageTwo = applyStreamingPage(session, pageTwo)
            // The duplicate chapter is an existing row, so its updated digest comes from the
            // normal affected-baseline refresh; direct digests cover only fresh inserts.
            val pageTwoBaseline = bridge.digestAffected("core", "main", pageTwo)
            val streamed = streamedPageOne + streamedPageTwo + pageTwoBaseline
            val expected = bridge.digestSnapshot("core", "main").associate { it.key to it.digest }
            val actual = streamed.associate { it.key to it.digest }

            assertEquals(3, expected.size)
            assertEquals(expected, actual, "stream-applied digests must match the canonical local snapshot byte-for-byte")
            assertEquals(1, db.chaptersQueries.getBackupChaptersByMangaId(1).executeAsList().size, "same chapter URL must not create a duplicate row")
        }
    }

    @Test
    fun `streamed children after work and category tombstones keep their cross-page bindings`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            driver.execute(null, "PRAGMA foreign_keys = ON", 0)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val session = bridge.remoteApplySession("core", "main")
            val workKey = "123:/manga/tombstoned"
            val chapterKey = "$workKey|/ch/1"
            val assignmentKey = "$workKey|reading"

            applyStreamingPage(session, listOf(
                wire("comic.work", workKey, 1, payload = """{"sourceId":"123","url":"/manga/tombstoned","title":"Tombstoned"}"""),
                wire("comic.category", "reading", 2, payload = """{"name":"Reading","order":1,"flags":0}"""),
                wire("comic.chapter", chapterKey, 3, payload = """{"workKey":"$workKey","url":"/ch/1","name":"Chapter 1"}"""),
                wire("comic.category_assignment", assignmentKey, 4, payload = """{"workKey":"$workKey","categoryKey":"reading"}"""),
                wire("comic.history", workKey, 5, payload = """{"workKey":"$workKey","chapterKey":"$chapterKey","lastReadAtMs":100}"""),
                wire("comic.tracking", "$workKey|1", 6, payload = """{"workKey":"$workKey","trackerId":1,"remoteId":99,"title":"Tracker"}"""),
            ))

            // These tombstones are committed on page 1; bindings must survive for page 2's children.
            applyStreamingPage(session, listOf(
                wire("comic.work", workKey, 7, deleted = true),
                wire("comic.category", "reading", 8, deleted = true),
            ))
            applyStreamingPage(session, listOf(
                wire("comic.chapter", chapterKey, 9, payload = """{"workKey":"$workKey","url":"/ch/1","name":"Chapter 1 updated"}"""),
                wire("comic.category_assignment", assignmentKey, 10, payload = """{"workKey":"$workKey","categoryKey":"reading"}"""),
                wire("comic.history", workKey, 11, payload = """{"workKey":"$workKey","chapterKey":"$chapterKey","lastReadAtMs":400}"""),
                wire("comic.tracking", "$workKey|1", 12, payload = """{"workKey":"$workKey","trackerId":1,"remoteId":100,"title":"Tracker updated"}"""),
            ))

            assertFalse(db.mangasQueries.findById(1).executeAsOne().favorite)
            assertTrue(db.categoriesQueries.findAllComics().executeAsList().isEmpty())
            assertEquals("Chapter 1 updated", db.chaptersQueries.getChaptersById(1).executeAsOne().name)
            assertEquals(400L, db.historyQueries.getBackupByMangaId(1).executeAsOne().history_last_read)
            assertEquals(100L, db.manga_syncQueries.getAllByMangaId(1).executeAsOne().remote_id)
            assertTrue(db.categoriesQueries.findAllByMangaId(1).executeAsList().isEmpty())
        }
    }

    @Test
    fun `streamed chapter for a new nonfavorite work has no phantom digest`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val session = bridge.remoteApplySession("core", "main")
            val workKey = "123:/manga/not-favorite"
            val chapterKey = "$workKey|/ch/1"
            val streamed = applyStreamingPage(session, listOf(
                wire("comic.work", workKey, 1, payload = """{"sourceId":"123","url":"/manga/not-favorite","title":"Not favorite","favorite":false}"""),
            )) + applyStreamingPage(session, listOf(
                wire("comic.chapter", chapterKey, 2, payload = """{"workKey":"$workKey","url":"/ch/1","name":"Chapter 1"}"""),
            ))

            val mangaId = db.mangasQueries.findByUrlAndSource("/manga/not-favorite", 123).executeAsOne()._id
            assertEquals(1, db.chaptersQueries.getBackupChaptersByMangaId(mangaId).executeAsList().size)
            val expected = bridge.digestSnapshot("core", "main").associate { it.key to it.digest }
            assertTrue(expected.isEmpty())
            assertEquals(expected, streamed.associate { it.key to it.digest })
        }
    }

    @Test
    fun `two exports with different clocks give equal digests`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            driver.execute(null, """
                INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
                VALUES (42, 123, 'https://mirror-one.example/manga/a?style=list', 'Example', 1, 1, 1, 0, 0, 0)
            """.trimIndent(), 0)
            val bridge = V4ComicDomainBridge(handler(db, driver))

            val digestsBefore = bridge.digestSnapshot("core", "main")
            val early = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone", wallClockMs = { 100L }))
            val late = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone", wallClockMs = { 9_000_000L }))

            assertTrue(digestsBefore.isNotEmpty())
            assertFalse(early.map { it.hlc } == late.map { it.hlc }, "Test clocks must actually differ")
            assertEquals(early.map { it.payload }, late.map { it.payload })
            assertEquals(digestsBefore, bridge.digestSnapshot("core", "main"))
        }
    }

    @Test
    fun `a deleted category does not block snapshot replay of other comics`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val work = V4WireRecord(
                1, "comics", "comic.work", "123:/manga/a", false, V4Hlc(1, 0, "desktop"), "desktop",
                Json.parseToJsonElement("""{"sourceId":"123","url":"/manga/a","title":"A"}"""),
            )
            val assignment = V4WireRecord(
                2, "comics", "comic.category_assignment", "123:/manga/a|reading", false, V4Hlc(2, 0, "desktop"),
                "desktop", Json.parseToJsonElement("""{"workKey":"123:/manga/a","categoryKey":"reading"}"""),
            )
            val category = V4WireRecord(
                3, "comics", "comic.category", "reading", true, V4Hlc(3, 0, "desktop"), "desktop",
                kotlinx.serialization.json.JsonNull,
            )

            bridge.applyRemoteRecords("core", "main", listOf(work, assignment, category))

            val mangaId = db.mangasQueries.findFavorites().executeAsOne()._id
            assertTrue(db.categoriesQueries.findAllByMangaId(mangaId).executeAsList().isEmpty())
        }
    }

    @Test
    fun `chapters retained under a work tombstone do not block recovery of other comics`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val removed = V4WireRecord(
                3, "comics", "comic.work", "123:/removed", true, V4Hlc(3, 0, "desktop"), "desktop",
                kotlinx.serialization.json.JsonNull,
            )
            val chapter = V4WireRecord(
                2, "comics", "comic.chapter", "123:/removed|/ch/1", false, V4Hlc(2, 0, "desktop"), "desktop",
                Json.parseToJsonElement("""{"workKey":"123:/removed","url":"/ch/1","isRead":true}"""),
            )
            val remaining = V4WireRecord(
                1, "comics", "comic.work", "123:/kept", false, V4Hlc(1, 0, "desktop"), "desktop",
                Json.parseToJsonElement("""{"sourceId":"123","url":"/kept","title":"Kept"}"""),
            )
            bridge.applyRemoteRecords("core", "main", listOf(remaining, chapter, removed))
            assertEquals("Kept", db.mangasQueries.findFavorites().executeAsOne().title)
        }
    }

    @Test
    fun `newer chapter reset updates the existing local identity and stale replay stays ignored`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            fun record(type: String, key: String, seq: Long, payload: String) = V4WireRecord(
                seq, "comics", type, key, false, V4Hlc(seq, 0, "desktop"), "desktop", Json.parseToJsonElement(payload),
            )
            val work = record("comic.work", "123:/manga/a", 1, """{"sourceId":"123","url":"/manga/a","title":"A","favorite":true}""")
            val read = record("comic.chapter", "123:/manga/a|/ch/1", 2,
                """{"workKey":"123:/manga/a","url":"https://mirror-one.example/ch/1?style=list","name":"Chapter 1","isRead":true,"isBookmarked":true,"lastPageRead":8}""")
            bridge.applyRemoteRecords("core", "main", listOf(work, read))
            val mangaId = db.mangasQueries.findFavorites().executeAsOne()._id
            val id = db.chaptersQueries.getBackupChaptersByMangaId(mangaId).executeAsOne()._id
            val reset = record("comic.chapter", "123:/manga/a|/ch/1", 3,
                """{"workKey":"123:/manga/a","url":"/ch/1/","name":"Chapter 1","isRead":false,"isBookmarked":true,"lastPageRead":0}""")
            bridge.applyRemoteRecords("core", "main", listOf(reset, read))
            val updated = db.chaptersQueries.getBackupChaptersByMangaId(mangaId).executeAsOne()
            assertEquals(id, updated._id)
            assertFalse(updated.read)
            assertTrue(updated.bookmark)
            assertEquals(0L, updated.last_page_read)
        }
    }

    @Test
    fun `reserved Completed category and assignments are ignored`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val work = V4WireRecord(
                1, "comics", "comic.work", "123:/manga/a", false, V4Hlc(1, 0, "desktop"), "desktop",
                Json.parseToJsonElement("""{"sourceId":"123","url":"/manga/a","title":"A","favorite":true}"""),
            )
            val completedCategory = V4WireRecord(
                2, "comics", "comic.category", "Completed", false, V4Hlc(2, 0, "desktop"), "desktop",
                Json.parseToJsonElement("""{"name":"Completed","order":0,"flags":0}"""),
            )
            val assignment = V4WireRecord(
                3, "comics", "comic.category_assignment", "123:/manga/a|completed", false, V4Hlc(3, 0, "desktop"), "desktop",
                Json.parseToJsonElement("""{"workKey":"123:/manga/a","categoryKey":"Completed"}"""),
            )

            bridge.applyRemoteRecords("core", "main", listOf(work, completedCategory, assignment))

            assertTrue(db.categoriesQueries.findAllComics().executeAsList().isEmpty())
            val mangaId = db.mangasQueries.findFavorites().executeAsOne()._id
            assertTrue(db.categoriesQueries.findAllByMangaId(mangaId).executeAsList().isEmpty())
        }
    }

    @Test
    fun `unbound local favorite comic is preserved against remote work tombstone`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            driver.execute(null, """
                INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
                VALUES (42, 123, '/manga/local-fav', 'Local Fav', 1, 1, 1, 0, 0, 0)
            """.trimIndent(), 0)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val tombstone = V4WireRecord(
                1, "comics", "comic.work", "123:/manga/local-fav", true, V4Hlc(10, 0, "desktop"), "desktop",
                kotlinx.serialization.json.JsonNull,
            )

            bridge.applyRemoteRecords("core", "main", listOf(tombstone))

            val favorites = db.mangasQueries.findFavorites().executeAsList()
            assertEquals(1, favorites.size)
            assertEquals(42L, favorites.single()._id)
        }
    }

    @Test
    fun `a renamed folder retracts its old key once and keeps its works`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = folderLibrary(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val folder = db.categoriesQueries.findAllComics().executeAsList().single { it.name == "WakeTest" }._id

            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            assertEquals(0L, pending(db))

            db.categoriesQueries.update("WakeTest2", null, null, null, folder)
            val export = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))

            assertEquals(setOf("action", "waketest2"), export.keys("comic.category"))
            assertEquals(setOf("123:/a|waketest2", "123:/b|action"), export.keys("comic.category_assignment"))
            assertEquals(Triple(true, "comic.category", """{"name":"waketest"}"""), retracted(db, "comic.category", "waketest"))
            assertEquals(Triple(true, "comic.category_assignment", "{}"), retracted(db, "comic.category_assignment", "123:/a|waketest"))
            assertEquals(2L, pending(db))

            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            assertEquals(2L, pending(db))
        }
    }

    @Test
    fun `Default and Completed folders never leave or get removed by the Core`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = folderLibrary(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            db.categoriesQueries.insert("Completed", 2, 0, "")
            val completed = db.categoriesQueries.selectLastInsertedRowId().executeAsOne()
            db.mangas_categoriesQueries.insert(1, completed)

            val export = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            assertEquals(setOf("waketest", "action"), export.keys("comic.category"))
            assertTrue(export.keys("comic.category_assignment").none { it.endsWith("|completed") })

            fun remote(seq: Long, type: String, key: String, deleted: Boolean, payload: String? = null) = V4WireRecord(
                seq, "comics", type, key, deleted, V4Hlc(10 + seq, 0, "desktop"), "desktop",
                Json.parseToJsonElement(payload ?: "null"),
            )
            bridge.applyRemoteRecords("core", "main", listOf(
                remote(1, "comic.category", "default", false, """{"name":"Default","order":0}"""),
                remote(2, "comic.category_assignment", "123:/a|default", false, """{"workKey":"123:/a","categoryKey":"default"}"""),
                remote(3, "comic.category_assignment", "123:/a|completed", true),
                remote(4, "comic.category", "completed", true),
            ))

            val names = db.categoriesQueries.findAllComics().executeAsList().map { it.name }
            assertEquals(listOf("WakeTest", "Action", "Completed"), names)
            assertEquals(setOf("WakeTest", "Completed"), db.categoriesQueries.findAllByMangaId(1).executeAsList().map { it.name }.toSet())
        }
    }

    @Test
    fun `deleting a folder or taking a work out of one sends tombstones and leaving the library removes only the work`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = folderLibrary(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val folders = db.categoriesQueries.findAllComics().executeAsList().associate { it.name to it._id }
            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))

            db.categoriesQueries.delete(folders.getValue("WakeTest"))
            driver.execute(null, "UPDATE mangas SET favorite = 0 WHERE _id = 2", 0)
            val export = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))

            assertEquals(setOf("action"), export.keys("comic.category"))
            assertEquals(setOf("123:/a"), export.keys("comic.work"))
            assertTrue(export.none { it.deleted })
            assertEquals(Triple(true, "comic.category", """{"name":"waketest"}"""), retracted(db, "comic.category", "waketest"))
            assertEquals(Triple(true, "comic.category_assignment", "{}"), retracted(db, "comic.category_assignment", "123:/a|waketest"))
            assertEquals(Triple(true, "comic.work", "{}"), retracted(db, "comic.work", "123:/b"))
            assertEquals(null, retracted(db, "comic.category_assignment", "123:/b|action"))
            assertEquals(3L, pending(db))

            driver.execute(null, "UPDATE mangas SET favorite = 1 WHERE _id = 2", 0)
            db.mangas_categoriesQueries.delete(2)
            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            assertEquals(Triple(true, "comic.category_assignment", "{}"), retracted(db, "comic.category_assignment", "123:/b|action"))
        }
    }

    @Test
    fun `a work removed from the library is retracted once and comes back when added again`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = folderLibrary(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val clock = V4HlcClock("phone")
            bridge.exportLocalSnapshot("core", "main", clock)
            assertEquals(0L, pending(db))

            driver.execute(null, "UPDATE mangas SET favorite = 0 WHERE _id = 1", 0)
            bridge.exportLocalSnapshot("core", "main", clock)
            assertEquals(Triple(true, "comic.work", "{}"), retracted(db, "comic.work", "123:/a"))
            assertEquals(1L, pending(db))
            bridge.exportLocalSnapshot("core", "main", clock)
            assertEquals(1L, pending(db))

            // Added back before the removal's echo arrives: the echo must not remove it again.
            val removal = echo(db, "comic.work", "123:/a")
            driver.execute(null, "UPDATE mangas SET favorite = 1 WHERE _id = 1", 0)
            val export = bridge.exportLocalSnapshot("core", "main", clock)
            assertTrue("123:/a" in export.keys("comic.work"))
            bridge.applyRemoteRecords("core", "main", listOf(removal))
            assertEquals(setOf(1L, 2L), db.mangasQueries.findFavorites().executeAsList().map { it._id }.toSet())
            assertEquals(1L, pending(db))
        }
    }

    @Test
    fun `a removal from the library made on the desktop is not sent back`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = folderLibrary(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))

            val removal = V4WireRecord(
                1, "comics", "comic.work", "123:/b", true, V4Hlc(10, 0, "desktop"), "desktop",
                kotlinx.serialization.json.JsonNull,
            )
            bridge.applyRemoteRecords("core", "main", listOf(removal))
            assertEquals(listOf(1L), db.mangasQueries.findFavorites().executeAsList().map { it._id })

            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            assertEquals(null, retracted(db, "comic.work", "123:/b"))
            assertEquals(0L, pending(db))
        }
    }

    @Test
    fun `remote folder edits still apply after this device exported the folder`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = database(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            db.categoriesQueries.insert("Sci-Fi", 2, 0, "")
            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))

            val edit = V4WireRecord(
                1, "comics", "comic.category", "sci-fi", false, V4Hlc(2, 0, "desktop"), "desktop",
                Json.parseToJsonElement("""{"name":"Sci-Fi","order":5,"flags":0}"""),
            )
            bridge.applyRemoteRecords("core", "main", listOf(edit))
            val folder = db.categoriesQueries.findAllComics().executeAsList().single()
            assertEquals(5L, folder.sort.toLong())

            db.categoriesQueries.delete(folder._id)
            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            assertEquals(Triple(true, "comic.category", """{"name":"sci-fi"}"""), retracted(db, "comic.category", "sci-fi"))
        }
    }

    @Test
    fun `the Core echoing a rename tombstone back leaves the renamed folder and its works`() = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { driver ->
            val db = folderLibrary(driver)
            val bridge = V4ComicDomainBridge(handler(db, driver))
            val folder = db.categoriesQueries.findAllComics().executeAsList().single { it.name == "WakeTest" }._id
            bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))

            // Rename, then rename back: each sync pulls its own tombstones after draining them.
            for ((from, to) in listOf("waketest" to "WakeTest2", "waketest2" to "WakeTest")) {
                db.categoriesQueries.update(to, null, null, null, folder)
                bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
                bridge.applyRemoteRecords("core", "main", listOf(echo(db, "comic.category", from), echo(db, "comic.category_assignment", "123:/a|$from")))

                val folders = db.categoriesQueries.findAllComics().executeAsList()
                assertEquals(setOf(to, "Action"), folders.map { it.name }.toSet())
                assertEquals(listOf(folder), db.categoriesQueries.findAllByMangaId(1).executeAsList().map { it._id })
            }
        }
    }

    private fun echo(db: Database, type: String, key: String): V4WireRecord {
        val row = db.v4_syncQueries.selectLastV4OutboxForEntity("core", "main", type, key).executeAsOne()
        return V4WireRecord(
            1, "comics", type, key, true, V4Hlc(row.hlc_ts_ms, row.hlc_counter, row.hlc_device_id), "phone",
        )
    }

    private fun wire(
        type: String,
        key: String,
        seq: Long,
        deleted: Boolean = false,
        payload: String? = null,
    ) = V4WireRecord(
        serverSeq = seq,
        domain = "comics",
        entityType = type,
        entityKey = key,
        deleted = deleted,
        hlc = V4Hlc(seq, 0, "desktop"),
        originDeviceId = "desktop",
        payload = Json.parseToJsonElement(payload ?: "null"),
    )

    private suspend fun applyStreamingPage(
        session: V4RemoteApplySession,
        records: List<V4WireRecord>,
    ): List<V4DigestedItem> {
        session.directDigestCandidates(records)
        return session.apply(records)
    }

    private fun folderLibrary(driver: JdbcSqliteDriver): Database {
        val db = database(driver)
        driver.execute(null, "PRAGMA foreign_keys = ON", 0)
        driver.execute(null, """
            INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
            VALUES (1, 123, '/a', 'A', 1, 1, 1, 0, 0, 0), (2, 123, '/b', 'B', 1, 1, 1, 0, 0, 0)
        """.trimIndent(), 0)
        db.categoriesQueries.insert("WakeTest", 0, 0, "")
        val wake = db.categoriesQueries.selectLastInsertedRowId().executeAsOne()
        db.categoriesQueries.insert("Action", 1, 0, "")
        val action = db.categoriesQueries.selectLastInsertedRowId().executeAsOne()
        db.mangas_categoriesQueries.insert(1, wake)
        db.mangas_categoriesQueries.insert(2, action)
        return db
    }

    private fun List<V4OutgoingItem>.keys(type: String) = filter { it.entityType == type }.map { it.entityKey }.toSet()

    private fun pending(db: Database) = db.v4_syncQueries.countV4OutboxPending("core", "main").executeAsOne()

    private fun retracted(db: Database, type: String, key: String) =
        db.v4_syncQueries.selectLastV4OutboxForEntity("core", "main", type, key).executeAsOneOrNull()
            ?.let { Triple(it.deleted == 1L, it.entity_type, it.payload_json) }

    private fun database(driver: JdbcSqliteDriver): Database {
        Database.Schema.create(driver)
        return Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
    }

    private fun handler(database: Database, driver: JdbcSqliteDriver) =
        AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO)

    @Test
    fun `the works read last are exported first, each one whole, and read ahead alike`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        val db = database(driver)
        driver.execute(null, """
            INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
            VALUES (1, 9, '/a', 'A', 1, 1, 1, 0, 0, 0), (2, 9, '/b', 'B', 1, 1, 1, 0, 0, 0), (3, 9, '/c', 'C', 1, 1, 1, 0, 0, 0)
        """.trimIndent(), 0)
        driver.execute(null, """
            INSERT INTO chapters (_id, manga_id, url, name, read, bookmark, last_page_read, pages_left,
                chapter_number, source_order, date_fetch, date_upload)
            VALUES (1, 1, '/a/1', '1', 0, 0, 0, 0, 1, 1, 0, 0), (2, 2, '/b/1', '1', 1, 0, 3, 0, 1, 1, 0, 0),
                   (3, 3, '/c/1', '1', 1, 0, 3, 0, 1, 1, 0, 0), (4, 2, '/b/2', '2', 0, 0, 0, 0, 2, 2, 0, 0)
        """.trimIndent(), 0)
        db.historyQueries.upsertSyncedLastRead(2, 100)
        db.historyQueries.upsertSyncedLastRead(3, 200)
        db.manga_syncQueries.insert(2, 1, 99, null, "B", 1.0, 16, 1, 8.0, "", 0, 0)
        val bridge = V4ComicDomainBridge(handler(db, driver))

        val below = bridge.exportLocalSnapshot("core", "main", V4HlcClock("phone"))
            .filter { it.entityType != "comic.work" }.map { it.entityType to it.entityKey }

        val readLast = listOf(
            "comic.chapter" to "9:/c|/c/1", "comic.history" to "9:/c",
            "comic.chapter" to "9:/b|/b/1", "comic.chapter" to "9:/b|/b/2", "comic.history" to "9:/b", "comic.tracking" to "9:/b|1",
        )
        assertEquals(readLast + ("comic.chapter" to "9:/a|/a/1"), below)
        assertEquals(readLast, bridge.recentDrafts().map { it.entityType to it.entityKey })
    }

    @Test
    fun `exportLocalSnapshot pages favorite chapters via keyset pagination`() = runTest {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        val db = database(driver)
        driver.execute(
            null,
            """
            INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
            VALUES (1, 123, '/big-work', 'Big Work', 1, 1, 1, 0, 0, 0)
            """.trimIndent(),
            0,
        )
        // Exceeds the 2000-row keyset page size so multiple pages are exercised.
        val totalChapters = 2_500
        for (i in 1..totalChapters) {
            driver.execute(
                null,
                "INSERT INTO chapters (_id, manga_id, url, name, read, bookmark, last_page_read, pages_left, chapter_number, source_order, date_fetch, date_upload) " +
                    "VALUES ($i, 1, '/ch/$i', 'Ch $i', 0, 0, 0, 0, $i.0, $i, 0, 0)",
                0,
            )
        }
        val bridge = V4ComicDomainBridge(handler(db, driver))
        val clock = V4HlcClock("android-1")
        val exported = bridge.exportLocalSnapshot("core", "main", clock)
        val chapterKeys = exported.keys("comic.chapter")
        assertEquals(totalChapters, chapterKeys.size)
    }
}
