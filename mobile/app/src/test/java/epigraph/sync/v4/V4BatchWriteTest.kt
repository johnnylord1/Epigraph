package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter

class V4BatchWriteTest {
    @Test
    fun `baseline digest writes use batches of at most 140 rows`() {
        val rawDriver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        val driver = RecordingSqlDriver(rawDriver)
        val database = database(driver)
        val store = SqlDelightV4SyncStore(database, driver = driver)
        val rows = (0 until 281).associate { index ->
            V4DigestKey("comics", "comic.chapter", "work|chapter-$index") to
                V4StoredDigest("digest-$index", deleted = index % 2 == 0)
        }

        driver.clearRecorded()
        store.saveDigests("server", "profile", rows)

        val writes = driver.statements.filter { it.sql.contains("INSERT INTO v4_local_digest") }
        assertEquals(listOf(980, 980, 7), writes.map { it.parameterCount })
        assertEquals(1, driver.notifications.count { "v4_local_digest" in it })
        assertEquals(281, database.v4_syncQueries.selectV4LocalDigests("server", "profile").executeAsList().size)

        driver.clearRecorded()
        val replaced = rows.keys.first()
        store.saveDigests(
            "server",
            "profile",
            mapOf(replaced to V4StoredDigest("replacement", deleted = false),
                V4DigestKey("comics", "comic.chapter", "new-key") to V4StoredDigest("new", deleted = true)),
        )
        assertEquals(1, driver.statements.count { it.sql.contains("INSERT INTO v4_local_digest") })
        assertEquals("replacement", database.v4_syncQueries.selectV4LocalDigestExact(
            "server", "profile", "comics", "comic.chapter", replaced.entityKey,
        ).executeAsOne().digest)
        rawDriver.close()
    }

    @Test
    fun `batched entity map upserts retain coalesced IDs and update all conflict fields`() {
        val rawDriver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        val driver = RecordingSqlDriver(rawDriver)
        val database = database(driver)
        val store = SqlDelightV4SyncStore(database, driver = driver)
        store.upsertEntityMap("server", "profile", "comics", "comic.work", "work-key", "44",
            V4Hlc(1, 0, "old"), deleted = false, payloadJson = "old")

        driver.clearRecorded()
        store.upsertEntityMaps("server", "profile", listOf(
            V4EntityMapUpsert("novels", "comic.work", "work-key", null, V4Hlc(2, 1, "new"), deleted = true, payloadJson = null),
            V4EntityMapUpsert("comics", "comic.work", "other-key", "55", V4Hlc(3, 0, "new"), deleted = false),
        ))

        val write = driver.statements.single { it.sql.contains("INSERT INTO v4_entity_map") }
        assertEquals(24, write.parameterCount)
        assertEquals(1, driver.notifications.count { "v4_entity_map" in it })
        val replaced = database.v4_syncQueries.selectV4EntityMapByKey("server", "profile", "comic.work", "work-key")
            .executeAsOne()
        assertEquals("novels", replaced.domain)
        assertEquals("44", replaced.local_id)
        assertEquals(2L, replaced.hlc_ts_ms)
        assertEquals(1L, replaced.hlc_counter)
        assertEquals("new", replaced.hlc_device_id)
        assertTrue(replaced.deleted != 0L)
        assertEquals(null, replaced.payload_json)
        rawDriver.close()
    }

    @Test
    fun `snapshot chapter batches preserve row IDs memo bindings history and digests`() = runTest {
        val rawDriver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        val driver = RecordingSqlDriver(rawDriver)
        val database = database(driver)
        val bridge = V4ComicDomainBridge(AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO))
        val session = bridge.remoteApplySession("server", "profile")
        val workKey = "123:/manga/batched"
        val chapterCount = 150
        val records = buildList {
            add(record("comic.work", workKey, 1, """{"sourceId":"123","url":"/manga/batched","title":"Batch"}"""))
            for (index in 1..chapterCount) {
                val key = "$workKey|/ch/$index"
                add(record(
                    "comic.chapter",
                    key,
                    index + 1L,
                    """{"workKey":"$workKey","url":"/ch/$index","name":"Chapter $index","isRead":true,"lastPageRead":$index}""",
                ))
            }
            val lastChapter = "$workKey|/ch/$chapterCount"
            add(record(
                "comic.history",
                workKey,
                chapterCount + 2L,
                """{"workKey":"$workKey","chapterKey":"$lastChapter","lastReadAtMs":900}""",
            ))
        }

        session.directDigestCandidates(records)
        driver.clearRecorded()
        val applied = session.apply(records)

        val chapterWrites = driver.statements.filter { it.sql.contains("INSERT INTO chapters") }
        assertEquals(listOf(910, 910, 130), chapterWrites.map { it.parameterCount })
        val mapWrites = driver.statements.filter { it.sql.contains("INSERT INTO v4_entity_map") }
        assertEquals(listOf(960, 864), mapWrites.map { it.parameterCount })
        assertEquals(1, driver.notifications.count { "chapters" in it })
        assertEquals(1, driver.notifications.count { "v4_entity_map" in it })

        val workId = database.mangasQueries.findByUrlAndSource("/manga/batched", 123).executeAsOne()._id
        val chapters = database.chaptersQueries.getBackupChaptersByMangaId(workId)
            .executeAsList().sortedBy { it._id }
        assertEquals(chapterCount, chapters.size)
        assertEquals((1L..chapterCount.toLong()).toList(), chapters.map { it._id })
        assertTrue(chapters.all { it.memo == JsonObject(emptyMap()) })
        chapters.forEachIndexed { index, chapter ->
            val key = "$workKey|/ch/${index + 1}"
            val binding = database.v4_syncQueries.selectV4EntityMapByKey(
                "server", "profile", "comic.chapter", key,
            ).executeAsOne()
            assertEquals(chapter._id.toString(), binding.local_id)
        }
        val history = database.historyQueries.getBackupByMangaId(workId).executeAsOne()
        assertEquals(chapters.last().url, history.url)
        assertEquals(900L, history.history_last_read)

        val expected = bridge.digestSnapshot("server", "profile").associate { it.key to it.digest }
        assertEquals(expected, applied.associate { it.key to it.digest })
        rawDriver.close()
    }

    @Test
    fun `duplicate chapter key in one page flushes before update and uses the final digest`() = runTest {
        val rawDriver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        val driver = RecordingSqlDriver(rawDriver)
        val database = database(driver)
        val bridge = V4ComicDomainBridge(AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO))
        val session = bridge.remoteApplySession("server", "profile")
        val workKey = "123:/manga/duplicate"
        val chapterKey = "$workKey|/ch/1"
        val records = listOf(
            record("comic.work", workKey, 1, """{"sourceId":"123","url":"/manga/duplicate","title":"Duplicate"}"""),
            record("comic.chapter", chapterKey, 2, """{"workKey":"$workKey","url":"/ch/1","name":"Original"}"""),
            record("comic.chapter", chapterKey, 3, """{"workKey":"$workKey","url":"/ch/1","name":"Revised"}"""),
            record("comic.history", workKey, 4, """{"workKey":"$workKey","chapterKey":"$chapterKey","lastReadAtMs":100}"""),
        )

        val candidates = session.directDigestCandidates(records)
        assertFalse(V4DigestKey("comics", "comic.chapter", chapterKey) in candidates)
        val direct = session.apply(records)
        val baseline = bridge.digestAffected("server", "profile", records)
        val expected = bridge.digestSnapshot("server", "profile").associate { it.key to it.digest }
        assertEquals(expected, (direct + baseline).associate { it.key to it.digest })

        val workId = database.mangasQueries.findByUrlAndSource("/manga/duplicate", 123).executeAsOne()._id
        val chapters = database.chaptersQueries.getBackupChaptersByMangaId(workId).executeAsList()
        assertEquals(1, chapters.size)
        assertEquals("Revised", chapters.single().name)
        rawDriver.close()
    }

    @Test
    fun `export remembers entity mappings in batches`() = runTest {
        val rawDriver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        val driver = RecordingSqlDriver(rawDriver)
        val database = database(driver)
        for (index in 1..160) {
            database.mangasQueries.insert(
                source = 123,
                url = "/manga/$index",
                title = "Work $index",
                artist = null,
                author = null,
                description = null,
                genre = null,
                status = 0,
                thumbnailUrl = null,
                favorite = true,
                lastUpdate = null,
                initialized = false,
                viewer = 0,
                hideTitle = false,
                chapterFlags = 0,
                dateAdded = null,
                filteredScanlators = null,
                updateStrategy = 0,
                coverLastModified = 0,
                nextUpdate = 0,
                fetchInterval = 0,
                memo = JsonObject(emptyMap()),
            )
        }
        val bridge = V4ComicDomainBridge(AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO))

        driver.clearRecorded()
        bridge.exportLocalSnapshot("server", "profile", V4HlcClock("device"))

        val writes = driver.statements.filter { it.sql.contains("INSERT INTO v4_entity_map") }
        assertEquals(listOf(960, 960), writes.map { it.parameterCount })
        assertEquals(1, driver.notifications.count { "v4_entity_map" in it })
        rawDriver.close()
    }

    private fun database(driver: RecordingSqlDriver): Database {
        Database.Schema.create(driver)
        return Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
    }

    private fun record(type: String, key: String, seq: Long, payload: String) = V4WireRecord(
        serverSeq = seq,
        domain = "comics",
        entityType = type,
        entityKey = key,
        deleted = false,
        hlc = V4Hlc(seq, 0, "desktop"),
        originDeviceId = "desktop",
        payload = Json.parseToJsonElement(payload),
    )
}
