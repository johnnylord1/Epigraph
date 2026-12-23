package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database
import yokai.data.memoColumnAdapter
import java.util.zip.GZIPInputStream

/** Works whose address differs only in the URL fragment, and what a work's removal may take with it. */
class V4FragmentIdentityTest {
    /** A real comic library synced with a fake Core that can be "updated" by setting [features]. */
    private class Rig(driver: JdbcSqliteDriver) {
        var features: String? = V4SyncFeatures.FRAGMENT_IDENTITY
        var snapshot: List<String> = emptyList()
        val sent = mutableListOf<JsonObject>()
        val paths = mutableListOf<String>()
        val clientFeatures = mutableSetOf<String?>()
        val db: Database = Database.Schema.create(driver).let {
            Database(driver, Chapters.Adapter(memoColumnAdapter), Mangas.Adapter(memoColumnAdapter))
        }
        val store = SqlDelightV4SyncStore(db)
        val progress = MemoryV4SyncDomainProgress()
        val bridge = V4ComicDomainBridge(AndroidDatabaseHandler(db, driver, Dispatchers.IO, Dispatchers.IO))
        private val sql = { statement: String -> driver.execute(null, statement.trimIndent(), 0) }
        private var serverSeq = 5L

        private val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            paths += request.url.encodedPath
            clientFeatures += request.header(V4SyncFeatures.HEADER)
            when (request.url.encodedPath) {
                "/v4/sync/bulk", "/v4/deltas" -> {
                    val items = items(request)
                    sent += items
                    serverSeq += items.size
                    answer(request, """{"serverSeq":$serverSeq,"serverTimeMs":2000000,"acceptedCount":${items.size},"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                }
                "/v4/changes" -> answer(request, """{"profileId":"main","serverSeq":$serverSeq,"minReplayableSeq":0,"nextSeq":$serverSeq,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""")
                "/v4/capabilities" -> answer(request, """{"profileId":"main","deviceId":"phone","serverSeq":$serverSeq,"minReplayableSeq":0,"serverTimeMs":2000000}""")
                "/v4/snapshot" -> answer(request, """{"profileId":"main","serverSeq":$serverSeq,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":${snapshot.size},"records":$snapshot}""")
                else -> error("Unexpected call: ${request.url.encodedPath}")
            }
        }.build()
        private val url = "https://127.0.0.1:4777/".toHttpUrl()
        var engine = newEngine()

        fun newEngine() = V4SyncEngine(
            "core", "main", "phone", store, V4CoreHttpClient(client, url, "0.1.0"), V4SseClient(client, url, "0.1.0"),
            bridge, domainProgress = progress,
        )

        init {
            sql("""
                INSERT INTO mangas (_id, source, url, title, status, favorite, initialized, viewer, hide_title, chapter_flags)
                VALUES (1, 344, '#/titles/1', 'One', 1, 1, 1, 0, 0, 0), (2, 344, '#/titles/2', 'Two', 1, 1, 1, 0, 0, 0),
                    (3, 100, '/alpha', 'Alpha', 1, 1, 1, 0, 0, 0)
            """)
            for ((id, work, chapterUrl) in listOf(Triple(1, 1, "#/viewer/1"), Triple(2, 2, "#/viewer/2"), Triple(3, 3, "/alpha/1"))) {
                sql("""
                    INSERT INTO chapters (_id, manga_id, url, name, read, bookmark, last_page_read, pages_left, chapter_number, source_order, date_fetch, date_upload)
                    VALUES ($id, $work, '$chapterUrl', 'Ch', 1, 1, 7, 0, 1.0, 1, 0, 0)
                """)
            }
        }

        fun paired(completed: Set<String>?) {
            store.saveState(V4SyncCursorState("core", "main", serverSeq = 5, initialSyncCompleted = true))
            completed?.let { progress.save("core", "main", it) }
        }

        fun setFavorite(id: Int, favorite: Boolean) {
            sql("UPDATE mangas SET favorite = ${if (favorite) 1 else 0} WHERE _id = $id")
        }

        suspend fun pass(): List<Pair<String, Boolean>> {
            sent.clear()
            val result = engine.syncWithLocalEdits("tok")
            check(result is V4SyncRunResult.Synced) { "Expected Synced, got $result" }
            return sent.map { it.getValue("entityKey").jsonPrimitive.content to (it["deleted"]?.jsonPrimitive?.boolean ?: false) }
        }

        fun chapter(id: Long) = db.chaptersQueries.getChaptersById(id).executeAsOne()

        private fun answer(request: Request, body: String): Response = Response.Builder()
            .request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
            .apply { features?.let { header(V4SyncFeatures.HEADER, it) } }
            .body(body.toResponseBody("application/json".toMediaType())).build()

        private fun items(request: Request): List<JsonObject> {
            val buffer = Buffer().also { request.body!!.writeTo(it) }
            val text = if (request.header("Content-Encoding") == "gzip") {
                GZIPInputStream(buffer.inputStream()).bufferedReader().use { it.readText() }
            } else {
                buffer.readUtf8()
            }
            return Json.parseToJsonElement(text).jsonObject.getValue("items").jsonArray.map { it.jsonObject }
        }
    }

    private fun rigTest(block: suspend Rig.() -> Unit) = runTest {
        JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).use { Rig(it).block() }
    }

    private val synced = V4SyncDomainPolicy(fragmentIdentity = false).enabledKeys

    private fun record(type: String, key: String, seq: Long, deleted: Boolean = false, payload: String? = null) = V4WireRecord(
        seq, "comics", type, key, deleted, V4Hlc(seq, 0, "desktop"), "desktop",
        payload?.let(Json::parseToJsonElement) ?: JsonNull,
    )

    @Test
    fun `works told apart by their fragment sync under separate keys`() = rigTest {
        paired(synced + V4SyncDomainPolicy.FRAGMENT_IDENTITY)

        val keys = pass().map { it.first }

        assertTrue(keys.containsAll(listOf("344:/#/titles/1", "344:/#/titles/2", "344:/#/titles/1|/#/viewer/1", "100:/alpha")), "$keys")
        assertEquals(setOf<String?>(V4SyncFeatures.FRAGMENT_IDENTITY), clientFeatures)
    }

    @Test
    fun `an older Core never gets a fragment key and an update brings those works in once`() = rigTest {
        features = null
        paired(synced)
        assertEquals(setOf("100:/alpha", "100:/alpha|/alpha/1"), pass().map { it.first }.toSet())
        assertTrue(pass().isEmpty())
        // Removing such a work now is nothing the older Core could act on, and must not queue forever.
        setFavorite(2, false)
        assertTrue(pass().isEmpty())
        setFavorite(2, true)
        pass()
        assertEquals(0L, store.countPendingOutbox("core", "main"))

        features = V4SyncFeatures.FRAGMENT_IDENTITY
        snapshot = listOf(
            """{"serverSeq":6,"domain":"comics","entityType":"comic.work","entityKey":"344:/#/titles/9","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":6,"counter":0,"deviceId":"desktop"},"payload":{"sourceId":"344","url":"#/titles/9","title":"Nine"}}""",
            """{"serverSeq":7,"domain":"comics","entityType":"comic.work","entityKey":"100:/beta","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":7,"counter":0,"deviceId":"desktop"},"payload":{"sourceId":"100","url":"/beta","title":"Beta"}}""",
        )
        sent.clear()
        engine.syncOnce("tok")

        val sentKeys = sent.map { it.getValue("entityKey").jsonPrimitive.content }
        assertTrue("344:/#/titles/1" in sentKeys && "344:/#/titles/2|/#/viewer/2" in sentKeys, "$sentKeys")
        assertFalse("100:/alpha" in sentKeys, "Already synced works are not sent again")
        assertEquals(
            setOf("#/titles/1", "#/titles/2", "/alpha", "#/titles/9"),
            db.mangasQueries.findFavorites().executeAsList().map { it.url }.toSet(),
        )

        paths.clear()
        engine.syncOnce("tok")
        assertEquals(listOf("/v4/changes"), paths, "The catch-up runs once")
        // A restarted app still sends these keys before the Core's first answer.
        engine = newEngine()
        setFavorite(1, false)
        assertEquals(listOf("344:/#/titles/1" to true), pass())
    }

    @Test
    fun `leftovers of the shared key are neither applied nor sent as removals`() = rigTest {
        // What an older version of this app left behind: one key standing for every work of the source.
        store.upsertEntityMap("core", "main", "comics", "comic.work", "344:/", "2", V4Hlc(1, 0, "phone"), false)
        store.enqueueOutbox("core", "main", "comics", "comic.work", "344:/", deleted = true, hlc = V4Hlc(2, 0, "phone"), payload = JsonNull)
        store.saveDigests("core", "main", mapOf(
            V4DigestKey("comics", "comic.work", "344:/") to V4StoredDigest("old", deleted = false),
            V4DigestKey("comics", "comic.chapter", "344:/|/") to V4StoredDigest("old", deleted = false),
        ))
        paired(synced)
        engine.syncOnce("tok")

        assertTrue(pass().none { it.second || it.first.startsWith("344:/|") || it.first == "344:/" })
        assertEquals(0L, store.countPendingOutbox("core", "main"))
        assertFalse(V4SyncDomainPolicy().allows("comics", "comic.work", "344:/", null))
        assertEquals(3, db.mangasQueries.findFavorites().executeAsList().size)
    }

    @Test
    fun `removing a work sends only the work and re-adding it keeps the reading state`() = rigTest {
        paired(synced + V4SyncDomainPolicy.FRAGMENT_IDENTITY)
        pass()

        setFavorite(3, false)
        assertEquals(listOf("100:/alpha" to true), pass())
        assertTrue(chapter(3).read)

        setFavorite(3, true)
        assertEquals(listOf("100:/alpha" to false), pass())
    }

    @Test
    fun `a chapter tombstone leaves the reading state alone and an unread record still resets it`() = rigTest {
        bridge.applyRemoteRecords("core", "main", listOf(record("comic.chapter", "100:/alpha|/alpha/1", 1, deleted = true)))
        assertEquals(listOf(true, true, 7L), chapter(3).let { listOf(it.read, it.bookmark, it.last_page_read) })

        bridge.applyRemoteRecords("core", "main", listOf(
            record("comic.chapter", "100:/alpha|/alpha/1", 2, payload = """{"workKey":"100:/alpha","url":"/alpha/1","isRead":false,"isBookmarked":true,"lastPageRead":0}"""),
        ))
        assertEquals(listOf(false, true, 0L), chapter(3).let { listOf(it.read, it.bookmark, it.last_page_read) })
    }
}
