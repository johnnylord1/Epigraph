package epigraph.sync.v4

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.buffer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import tachiyomi.data.Chapters
import tachiyomi.data.Mangas
import yokai.data.Database
import yokai.data.memoColumnAdapter

class V4SyncEngineTest {
    private fun createInMemoryDatabase(): Database {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        Database.Schema.create(driver)
        return Database(
            driver = driver,
            mangasAdapter = Mangas.Adapter(memoAdapter = memoColumnAdapter),
            chaptersAdapter = Chapters.Adapter(memoAdapter = memoColumnAdapter),
        )
    }

    private fun jsonResponse(request: okhttp3.Request, code: Int, body: String, etag: String? = null): Response =
        Response.Builder()
            .request(request)
            .protocol(Protocol.HTTP_1_1)
            .code(code)
            .message(if (code in 200..299) "OK" else "ERR")
            .apply { if (etag != null) header("ETag", etag) }
            .header("X-Epigraph-Server-Time-Ms", "2000000")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()

    @Test
    fun `incremental pull ignores disabled domains`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 5, initialSyncCompleted = true))
        val applied = mutableListOf<V4WireRecord>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            jsonResponse(request, 200, """{"profileId":"main","serverSeq":7,"minReplayableSeq":0,"nextSeq":7,"hasMore":false,"serverTimeMs":2000000,"changes":[
                {"serverSeq":6,"domain":"books","entityType":"book.work","entityKey":"${"a".repeat(64)}","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":6,"counter":0,"deviceId":"desktop"},"payload":{}},
                {"serverSeq":7,"domain":"comics","entityType":"comic.work","entityKey":"src:/work","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":7,"counter":0,"deviceId":"desktop"},"payload":{}}]}""")
        }.build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock) = V4ExportPass(emptyList(), emptyList())
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) { applied += records }
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"), V4SseClient(client, endpoint, "0.1.0"), bridge)
        engine.useDomainPolicy(V4SyncDomainPolicy(syncComics = true, syncNovels = false, syncBooks = false,
            reconcileComicRepositories = false, reconcileComicExtensions = false,
            reconcileNovelRepositories = false, reconcileNovelPlugins = false))

        val result = engine.syncOnce("tok") as V4SyncRunResult.Synced

        assertEquals(1, result.appliedCount)
        assertEquals(listOf("comics"), applied.map { it.domain })
    }

    @Test
    fun `re-enabled domain gets a scoped baseline snapshot catch-up`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 5, initialSyncCompleted = true))
        val progress = MemoryV4SyncDomainProgress().also { it.save("srv-1", "main", setOf("comics")) }
        val paths = mutableListOf<String>()
        val applied = mutableListOf<V4WireRecord>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            paths += request.url.encodedPath
            when (request.url.encodedPath) {
                "/v4/capabilities" -> jsonResponse(request, 200, capabilitiesJson(6, pagedSnapshot = false))
                "/v4/sync/bulk" -> jsonResponse(request, 200, """{"serverSeq":6,"serverTimeMs":2000000,"acceptedCount":1,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                "/v4/snapshot" -> jsonResponse(request, 200, """{"profileId":"main","serverSeq":6,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":2,"records":[
                    {"serverSeq":5,"domain":"comics","entityType":"comic.work","entityKey":"src:/work","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":5,"counter":0,"deviceId":"desktop"},"payload":{}},
                    {"serverSeq":6,"domain":"books","entityType":"book.work","entityKey":"${"b".repeat(64)}","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":6,"counter":0,"deviceId":"desktop"},"payload":{}}]}""")
                "/v4/changes" -> jsonResponse(request, 200, """{"profileId":"main","serverSeq":6,"minReplayableSeq":0,"nextSeq":6,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""")
                else -> error("Unexpected path ${request.url.encodedPath}")
            }
        }.build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = listOf(
                V4OutgoingItem(domain = "comics", entityType = "comic.work", entityKey = "src:/work", hlc = clock.next()),
                V4OutgoingItem(domain = "books", entityType = "book.work", entityKey = "${"b".repeat(64)}", hlc = clock.next()),
            )
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) { applied += records }
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"), V4SseClient(client, endpoint, "0.1.0"), bridge,
            domainProgress = progress)
        engine.useDomainPolicy(V4SyncDomainPolicy(syncComics = true, syncNovels = false, syncBooks = true,
            reconcileComicRepositories = false, reconcileComicExtensions = false,
            reconcileNovelRepositories = false, reconcileNovelPlugins = false))

        val result = engine.syncOnce("tok")

        assertTrue(result is V4SyncRunResult.Synced)
        assertEquals(listOf("books"), applied.map { it.domain })
        assertEquals(setOf("comics", "books"), progress.load("srv-1", "main"))
        assertTrue(paths.contains("/v4/sync/bulk"))
        assertTrue(paths.contains("/v4/snapshot"))
    }

    @Test
    fun `outbox drain leaves disabled domain rows pending`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 5, initialSyncCompleted = true))
        store.enqueueOutbox("srv-1", "main", "comics", "comic.chapter", "src:/work|/ch",
            false, V4Hlc(6, 0, "phone"), buildJsonObject { put("isRead", JsonPrimitive(true)) }, "comic-mutation")
        store.enqueueOutbox("srv-1", "main", "books", "book.work", "${"e".repeat(64)}",
            false, V4Hlc(7, 0, "phone"), buildJsonObject { put("title", JsonPrimitive("Local")) }, "book-mutation")
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            when (request.url.encodedPath) {
                "/v4/deltas" -> jsonResponse(request, 200, """{"serverSeq":6,"serverTimeMs":2000000,"acceptedCount":1,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                "/v4/changes" -> jsonResponse(request, 200, """{"profileId":"main","serverSeq":6,"minReplayableSeq":0,"nextSeq":6,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""")
                else -> error("Unexpected path ${request.url.encodedPath}")
            }
        }.build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock) = V4ExportPass(emptyList(), emptyList())
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) = Unit
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"), V4SseClient(client, endpoint, "0.1.0"), bridge)
        engine.useDomainPolicy(V4SyncDomainPolicy(syncComics = true, syncNovels = false, syncBooks = false,
            reconcileComicRepositories = false, reconcileComicExtensions = false,
            reconcileNovelRepositories = false, reconcileNovelPlugins = false))

        val result = engine.syncOnce("tok") as V4SyncRunResult.Synced

        assertEquals(1, result.uploadedCount)
        assertEquals(0L, result.pendingOutboxCount)
        assertEquals(1L, store.countPendingOutbox("srv-1", "main"))
    }

    @Test
    fun `disabling a domain while serverSeq advances prunes domainProgress so re-enabling triggers catch-up and clear wipes it`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 5, initialSyncCompleted = true))
        val progress = MemoryV4SyncDomainProgress().also { it.save("srv-1", "main", setOf("comics", "books")) }
        val paths = mutableListOf<String>()
        val applied = mutableListOf<V4WireRecord>()
        var currentSeq = 5L
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            paths += request.url.encodedPath
            when (request.url.encodedPath) {
                "/v4/capabilities" -> jsonResponse(request, 200, capabilitiesJson(6, pagedSnapshot = false))
                "/v4/changes" -> {
                    currentSeq = 6L
                    jsonResponse(request, 200, """{"profileId":"main","serverSeq":6,"minReplayableSeq":0,"nextSeq":6,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""")
                }
                "/v4/sync/bulk" -> jsonResponse(request, 200, """{"serverSeq":6,"serverTimeMs":2000000,"acceptedCount":0,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                "/v4/snapshot" -> jsonResponse(request, 200, """{"profileId":"main","serverSeq":6,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":1,"records":[
                    {"serverSeq":6,"domain":"books","entityType":"book.work","entityKey":"${"b".repeat(64)}","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":6,"counter":0,"deviceId":"desktop"},"payload":{}}]}""")
                else -> error("Unexpected path ${request.url.encodedPath}")
            }
        }.build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock) = V4ExportPass(emptyList(), emptyList())
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) { applied += records }
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"), V4SseClient(client, endpoint, "0.1.0"), bridge,
            domainProgress = progress)

        // Disable books while serverSeq advances 5 -> 6.
        engine.useDomainPolicy(V4SyncDomainPolicy(syncComics = true, syncNovels = false, syncBooks = false,
            reconcileComicRepositories = false, reconcileComicExtensions = false,
            reconcileNovelRepositories = false, reconcileNovelPlugins = false))
        assertTrue(engine.syncOnce("tok") is V4SyncRunResult.Synced)
        assertEquals(setOf("comics"), progress.load("srv-1", "main"))
        assertFalse(paths.contains("/v4/snapshot"))

        // Re-enable books: must trigger snapshot catch-up.
        engine.useDomainPolicy(V4SyncDomainPolicy(syncComics = true, syncNovels = false, syncBooks = true,
            reconcileComicRepositories = false, reconcileComicExtensions = false,
            reconcileNovelRepositories = false, reconcileNovelPlugins = false))
        assertTrue(engine.syncOnce("tok") is V4SyncRunResult.Synced)
        assertEquals(listOf("books"), applied.map { it.domain })
        assertEquals(setOf("comics", "books"), progress.load("srv-1", "main"))
        assertTrue(paths.contains("/v4/snapshot"))

        // Clearing server state removes domain progress for that server.
        store.clearServerState("srv-1", progress)
        assertEquals(null, progress.load("srv-1", "main"))
    }

    @Test
    fun `initial sync uploads bulk snapshot, applies remote snapshot, and subsequent empty reconnect is 1-call no-op`() = runTest {
        val db = createInMemoryDatabase()
        val store = SqlDelightV4SyncStore(db, wallClockMs = { 1_000_000L })
        val calls = mutableListOf<String>()

        val mockClient = OkHttpClient.Builder()
            .addInterceptor(Interceptor { chain ->
                val req = chain.request()
                val path = req.url.encodedPath
                calls += "${req.method} $path"
                when {
                    path == "/v4/capabilities" -> jsonResponse(
                        req,
                        200,
                        """{"protocolVersion":4,"minClientVersion":"0.1.0","profileId":"main","deviceId":"android-1","serverSeq":5,"minReplayableSeq":0,"serverTimeMs":2000000}""",
                    )
                    path == "/v4/sync/bulk" -> {
                        assertEquals("gzip", req.header("Content-Encoding"))
                        jsonResponse(
                            req,
                            200,
                            """{"serverSeq":7,"serverTimeMs":2000000,"acceptedCount":2,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""",
                        )
                    }
                    path == "/v4/snapshot" -> jsonResponse(
                        req,
                        200,
                        """{"protocolVersion":4,"profileId":"main","serverSeq":7,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":1,"records":[{"serverSeq":7,"domain":"comics","entityType":"comic.work","entityKey":"src1:/manga/a","deleted":false,"hlc":{"tsMs":2000000,"counter":0,"deviceId":"desktop-1"},"originDeviceId":"desktop-1","payload":{"title":"Remote Comic"},"updatedAtMs":2000000}]}""",
                        etag = "\"v4:main:all:t1:7\"",
                    )
                    path == "/v4/changes" -> jsonResponse(
                        req,
                        200,
                        """{"protocolVersion":4,"profileId":"main","serverSeq":7,"minReplayableSeq":0,"nextSeq":7,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""",
                    )
                    else -> error("Unexpected call: ${req.method} $path")
                }
            })
            .build()

        val applied = mutableListOf<V4WireRecord>()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(
                serverId: String,
                profileId: String,
                clock: V4HlcClock,
            ): List<V4OutgoingItem> = listOf(
                V4OutgoingItem(
                    domain = "comics",
                    entityType = "comic.work",
                    entityKey = "src1:/manga/local",
                    hlc = clock.next(),
                    payload = buildJsonObject { put("title", JsonPrimitive("Local Comic")) },
                ),
            )

            override suspend fun applyRemoteRecords(
                serverId: String,
                profileId: String,
                records: List<V4WireRecord>,
            ) {
                applied += records
            }

            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
        }

        val clock = V4HlcClock("android-1", wallClockMs = { 1_000_000L })
        val http = V4CoreHttpClient(mockClient, "https://127.0.0.1:4777/".toHttpUrl(), "0.1.0", clock)
        val sse = V4SseClient(mockClient, "https://127.0.0.1:4777/".toHttpUrl(), "0.1.0", clock)
        val engine = V4SyncEngine("srv-1", "main", "android-1", store, http, sse, bridge)

        // 1. Initial sync
        val first = engine.syncOnce("tok-1") as V4SyncRunResult.Synced
        assertEquals(7L, first.serverSeq)
        assertEquals(2, first.uploadedCount)
        assertEquals(1, first.appliedCount)
        assertFalse(first.wasNoOpReconnect)
        assertEquals(1, applied.size)

        // 2. Empty reconnect -> ONLY 1 HTTP call (/v4/changes) and wasNoOpReconnect = true!
        calls.clear()
        val second = engine.syncOnce("tok-1") as V4SyncRunResult.Synced
        assertTrue(second.wasNoOpReconnect)
        assertEquals(listOf("GET /v4/changes"), calls)
    }

    @Test
    fun `incremental sync applies canonical merges even when the local device wrote the record`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 6L, initialSyncCompleted = true))
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                assertEquals("/v4/changes", request.url.encodedPath)
                jsonResponse(request, 200, """
                    {"protocolVersion":4,"profileId":"main","serverSeq":7,"minReplayableSeq":0,
                    "nextSeq":7,"hasMore":false,"serverTimeMs":2000000,"changes":[
                    {"serverSeq":7,"domain":"comics","entityType":"comic.chapter",
                    "entityKey":"123:/manga/a|/ch/1","deleted":false,"originDeviceId":"android-1",
                    "hlc":{"tsMs":2000000,"counter":0,"deviceId":"android-1"},
                    "payload":{"isRead":true,"lastPageRead":18,"isBookmarked":true}}]}
                """.trimIndent())
            }
            .build()
        val applied = mutableListOf<V4WireRecord>()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(
                serverId: String,
                profileId: String,
                clock: V4HlcClock,
            ): List<V4OutgoingItem> = error("Unexpected full sync")

            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()

            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) {
                applied += records
            }
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine(
            "srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"),
            V4SseClient(client, endpoint, "0.1.0"),
            bridge,
        )

        val result = engine.syncOnce("tok-1") as V4SyncRunResult.Synced
        assertEquals(1, result.appliedCount)
        assertEquals(JsonPrimitive(true), (applied.single().payload as kotlinx.serialization.json.JsonObject)["isBookmarked"])
        assertEquals(7L, store.loadState("srv-1", "main").serverSeq)
    }

    @Test
    fun `paged changes reuse one apply session and persist the exact digest baseline`() = runTest {
        val database = createInMemoryDatabase()
        val store = SqlDelightV4SyncStore(database)
        val recordCount = 2_001
        store.saveState(V4SyncCursorState("srv-1", "main", initialSyncCompleted = true))
        val localDigests = linkedMapOf<V4DigestKey, String>()
        val directPages = mutableListOf<Int>()
        val appliedPages = mutableListOf<Int>()
        var sessionCount = 0
        var legacyApplyPages = 0
        var bulkRequests = 0

        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            when (request.url.encodedPath) {
                "/v4/changes" -> {
                    val since = request.url.queryParameter("sinceSeq")!!.toLong().toInt()
                    val end = minOf(recordCount, since + 2_000)
                    val pageRecords = (since until end).map { index ->
                        val seq = index + 1L
                        V4WireRecord(
                            serverSeq = seq,
                            domain = "comics",
                            entityType = "comic.work",
                            entityKey = "123:/manga/$seq",
                            deleted = false,
                            hlc = V4Hlc(seq, 0, "desktop"),
                            originDeviceId = "desktop",
                            payload = Json.parseToJsonElement("""{"title":"Work $seq"}"""),
                        )
                    }
                    val response = V4ChangesResponse(
                        profileId = "main",
                        serverSeq = recordCount.toLong(),
                        minReplayableSeq = 0,
                        nextSeq = end.toLong(),
                        hasMore = end < recordCount,
                        serverTimeMs = 2_000_000L,
                        changes = pageRecords,
                    )
                    jsonResponse(
                        request,
                        200,
                        V4CoreHttpClient.DEFAULT_JSON.encodeToString(V4ChangesResponse.serializer(), response),
                    )
                }
                "/v4/sync/bulk" -> {
                    bulkRequests++
                    jsonResponse(request, 200, """{"serverSeq":$recordCount,"serverTimeMs":2000000,"acceptedCount":0,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                }
                else -> error("Unexpected call: ${request.url.encodedPath}")
            }
        }.build()

        fun applyAndRecord(records: List<V4WireRecord>): List<V4DigestedItem> = records.map { record ->
            val key = V4DigestKey(record.domain, record.entityType, record.entityKey)
            val digest = "digest-${record.entityKey}"
            localDigests[key] = digest
            V4DigestedItem(key, digest, deleted = false)
        }
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun digestSnapshot(serverId: String, profileId: String) =
                localDigests.map { (key, digest) -> V4DigestedItem(key, digest, deleted = false) }
            override suspend fun digestAffected(serverId: String, profileId: String, records: List<V4WireRecord>) =
                records.mapNotNull { record ->
                    val key = V4DigestKey(record.domain, record.entityType, record.entityKey)
                    localDigests[key]?.let { V4DigestedItem(key, it, record.deleted) }
                }
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) {
                legacyApplyPages++
                applyAndRecord(records)
            }
            override fun remoteApplySession(serverId: String, profileId: String): V4RemoteApplySession {
                sessionCount++
                return object : V4RemoteApplySession {
                    override suspend fun directDigestCandidates(records: List<V4WireRecord>): Set<V4DigestKey> {
                        directPages += records.size
                        return records.mapTo(mutableSetOf()) { V4DigestKey(it.domain, it.entityType, it.entityKey) }
                    }
                    override suspend fun apply(records: List<V4WireRecord>): List<V4DigestedItem> {
                        appliedPages += records.size
                        return applyAndRecord(records)
                    }
                }
            }
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine(
            "srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"),
            V4SseClient(client, endpoint, "0.1.0"),
            bridge,
        )

        val first = engine.syncOnce("tok") as V4SyncRunResult.Synced

        assertEquals(recordCount, first.appliedCount)
        assertEquals(1, sessionCount)
        assertEquals(listOf(2_000, 1), directPages)
        assertEquals(listOf(2_000, 1), appliedPages)
        assertEquals(0, legacyApplyPages)
        val expected = bridge.digestSnapshot("srv-1", "main").associate { it.key to it.digest }
        val actual = store.loadDigests("srv-1", "main").mapValues { it.value.digest }
        assertEquals(expected, actual)

        val followUp = engine.syncOnce("tok") as V4SyncRunResult.Synced
        assertEquals(0, followUp.uploadedCount)
        assertEquals(0, bulkRequests)
        assertEquals(2, sessionCount)
    }

    @Test
    fun `outbox coalesces rapid edits and isolates per-item rejection without dropping valid neighbors`() = runTest {
        val db = createInMemoryDatabase()
        val store = SqlDelightV4SyncStore(db, wallClockMs = { 1_000_000L })
        store.saveState(
            V4SyncCursorState(
                serverId = "srv-1",
                profileId = "main",
                serverSeq = 10L,
                initialSyncCompleted = true,
            ),
        )

        val hlc1 = V4Hlc(1_000_001L, 0L, "android-1")
        val hlc2 = V4Hlc(1_000_002L, 0L, "android-1")
        val hlc3 = V4Hlc(1_000_003L, 0L, "android-1")

        // Two rapid page turns on the same chapter coalesce into 1 outbox entry.
        store.enqueueOutbox(
            serverId = "srv-1",
            profileId = "main",
            domain = "comics",
            entityType = "comic.chapter",
            entityKey = "src1:/w|/ch1",
            deleted = false,
            hlc = hlc1,
            payload = buildJsonObject { put("lastPageRead", JsonPrimitive(5)) },
            clientMutationId = "m-page-5",
        )
        store.enqueueOutbox(
            serverId = "srv-1",
            profileId = "main",
            domain = "comics",
            entityType = "comic.chapter",
            entityKey = "src1:/w|/ch1",
            deleted = false,
            hlc = hlc2,
            payload = buildJsonObject { put("lastPageRead", JsonPrimitive(9)) },
            clientMutationId = "m-page-9",
        )
        // Second unrelated item that Core will reject.
        store.enqueueOutbox(
            serverId = "srv-1",
            profileId = "main",
            domain = "novels",
            entityType = "novel.chapter",
            entityKey = "bad",
            deleted = false,
            hlc = hlc3,
            payload = buildJsonObject {},
            clientMutationId = "m-bad",
        )
        assertEquals(2L, store.countPendingOutbox("srv-1", "main"))

        val mockClient = OkHttpClient.Builder()
            .addInterceptor(Interceptor { chain ->
                val req = chain.request()
                when (req.url.encodedPath) {
                    "/v4/deltas" -> jsonResponse(
                        req,
                        200,
                        """{"serverSeq":11,"serverTimeMs":2000000,"acceptedCount":1,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[{"index":1,"clientMutationId":"m-bad","entityType":"novel.chapter","entityKey":"bad","code":"INVALID_ENTITY_KEY","message":"bad key"}]}""",
                    )
                    "/v4/changes" -> jsonResponse(
                        req,
                        200,
                        """{"protocolVersion":4,"profileId":"main","serverSeq":11,"minReplayableSeq":0,"nextSeq":11,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""",
                    )
                    else -> error("Unexpected ${req.url.encodedPath}")
                }
            })
            .build()

        val noopBridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) = Unit
        }
        val http = V4CoreHttpClient(mockClient, "https://127.0.0.1:4777/".toHttpUrl(), "0.1.0")
        val sse = V4SseClient(mockClient, "https://127.0.0.1:4777/".toHttpUrl(), "0.1.0")
        val engine = V4SyncEngine("srv-1", "main", "android-1", store, http, sse, noopBridge)

        val result = engine.syncOnce("tok-1") as V4SyncRunResult.Synced
        assertEquals(1, result.uploadedCount)
        // Valid mutation m-page-9 was acknowledged and removed; ONLY m-bad remains pending with backoff!
        assertEquals(1L, result.pendingOutboxCount)
        assertEquals(1L, store.countPendingOutbox("srv-1", "main"))
    }

    @Test
    fun `a position kept because it is further on is sent back in the same sync`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 6L, initialSyncCompleted = true))
        val sent = mutableListOf<String>()
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                if (request.url.encodedPath == "/v4/deltas") {
                    sent += okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8()
                    jsonResponse(request, 200, """{"serverSeq":8,"serverTimeMs":2000000,"acceptedCount":1,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                } else {
                    jsonResponse(request, 200, """
                        {"protocolVersion":4,"profileId":"main","serverSeq":7,"minReplayableSeq":0,
                        "nextSeq":7,"hasMore":false,"serverTimeMs":2000000,"changes":[
                        {"serverSeq":7,"domain":"books","entityType":"book.progress","entityKey":"book",
                        "deleted":false,"originDeviceId":"pc","hlc":{"tsMs":2000000,"counter":2,"deviceId":"pc"},
                        "payload":{"progressPercent":0.3}}]}
                    """.trimIndent())
                }
            }
            .build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) = Unit
            override suspend fun furtherThan(serverId: String, profileId: String, records: List<V4WireRecord>) =
                records.map { V4ItemDraft("books", it.entityType, it.entityKey, buildJsonObject { put("progressPercent", JsonPrimitive(0.6)) }) }
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine(
            "srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"), V4SseClient(client, endpoint, "0.1.0"), bridge,
        )

        val result = engine.syncOnce("tok-1") as V4SyncRunResult.Synced

        assertEquals(1, result.uploadedCount)
        assertEquals(0L, result.pendingOutboxCount)
        val item = sent.single()
        assertTrue("0.6" in item && "book.progress" in item)
        // Dated after the record it answers.
        val (tsMs, counter) = checkNotNull(Regex(""""tsMs":(\d+),"counter":(\d+)""").find(item)).destructured
        assertTrue(V4Hlc(tsMs.toLong(), counter.toLong(), "android-1") > V4Hlc(2_000_000L, 2L, "pc"), item)
    }

    @Test
    fun `outbox keeps independent chapter patches`() {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase(), wallClockMs = { 1_000_000L })
        store.enqueueOutbox("srv", "main", "comics", "comic.chapter", "1:/work|/ch",
            false, V4Hlc(1, 0, "phone"), buildJsonObject { put("isBookmarked", JsonPrimitive(true)) })
        store.enqueueOutbox("srv", "main", "comics", "comic.chapter", "1:/work|/ch",
            false, V4Hlc(2, 0, "phone"), buildJsonObject { put("lastPageRead", JsonPrimitive(5)) })
        assertEquals(2L, store.countPendingOutbox("srv", "main"))
    }

    @Test
    fun `a rejected bulk item leaves initial sync incomplete`() = runTest {
        val (store, engine) = fullMergeScenario(
            initialState = V4SyncCursorState("srv-1", "main"),
            bulkResponse = """{"serverSeq":7,"serverTimeMs":2000000,"acceptedCount":0,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[{"index":0,"entityType":"comic.work","entityKey":"src1:/manga/local","code":"INVALID_ENTITY_KEY","message":"invalid key"}]}""",
        )

        assertTrue(engine.syncOnce("tok-1") is V4SyncRunResult.Failed)
        val state = store.loadState("srv-1", "main")
        assertFalse(state.initialSyncCompleted)
        assertEquals(0L, state.serverSeq)
    }

    @Test
    fun `a confirmed seed into an empty Core does not redownload its own library`() = runTest {
        val (store, engine) = fullMergeScenario(
            initialState = V4SyncCursorState("srv-1", "main"),
            snapshotStatus = 503,
            initialCoreSequence = 0,
            conditionalBulk = true,
        )
        val result = engine.syncOnce("tok-1") as V4SyncRunResult.Synced
        assertEquals(7L, result.serverSeq)
        assertEquals(1, result.uploadedCount)
        assertEquals(0, result.appliedCount)
        assertTrue(store.loadState("srv-1", "main").initialSyncCompleted)
    }

    @Test
    fun `a first upload sends the works, then the last read ones whole, and every record once`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        val recentRead = CompletableDeferred<Unit>()
        val batches = mutableListOf<Pair<List<String>, Boolean>>()
        var coreSequence = 0L
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                when (request.url.encodedPath) {
                    "/v4/capabilities" -> jsonResponse(
                        request, 200,
                        """{"protocolVersion":4,"profileId":"main","deviceId":"android-1","serverSeq":0,"minReplayableSeq":0,"serverTimeMs":2000000,"supportsPagedSnapshot":true,"supportsConditionalBulk":true}""",
                    )
                    "/v4/sync/bulk" -> {
                        val raw = okio.Buffer().also { request.body!!.writeTo(it) }
                        val body = if (request.header("Content-Encoding") == "gzip") okio.GzipSource(raw).buffer().readUtf8() else raw.readUtf8()
                        val keys = Regex(""""entityKey":"([^"]+)"""").findAll(body).map { it.groupValues[1] }.toList()
                        assertTrue(""""expectedServerSeq":$coreSequence""" in body, body)
                        batches += keys to (""""finalBatch":false""" !in body)
                        coreSequence += keys.size
                        jsonResponse(request, 200, """{"serverSeq":$coreSequence,"serverTimeMs":2000000,"acceptedCount":${keys.size},"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                    }
                    "/v4/changes" -> jsonResponse(request, 200, """{"protocolVersion":4,"profileId":"main","serverSeq":$coreSequence,"minReplayableSeq":0,"nextSeq":$coreSequence,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""")
                    else -> error("Unexpected call: ${request.url.encodedPath}")
                }
            }
            .build()
        val works = listOf("1:/a", "1:/b").map { V4ItemDraft("comics", "comic.work", it, buildJsonObject { put("title", JsonPrimitive(it)) }) }
        val chapters = listOf("1:/a|/1", "1:/b|/1").map { V4ItemDraft("comics", "comic.chapter", it, buildJsonObject { put("url", JsonPrimitive(it)) }) }
        val bridge = object : V4DomainBridge {
            override suspend fun shelfDrafts() = works
            override suspend fun recentDrafts() = chapters.takeLast(1).also { recentRead.complete(Unit) }
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = (works + chapters).stamp(clock)
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock): V4ExportPass {
                assertTrue(recentRead.isCompleted, "the short read goes before the whole library")
                return V4ExportPass((works + chapters).stamp(clock), (works + chapters).digested())
            }
            override suspend fun digestSnapshot(serverId: String, profileId: String) = (works + chapters).digested()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) = error("nothing to apply")
        }
        val url = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store, V4CoreHttpClient(client, url, "0.1.0"), V4SseClient(client, url, "0.1.0"), bridge)

        val result = engine.syncOnce("tok") as V4SyncRunResult.Synced

        // The last of the shelf waits for the chapters, so that a final batch always follows.
        assertEquals(
            listOf(listOf("1:/a") to false, listOf("1:/b|/1") to false, listOf("1:/b", "1:/a|/1") to true),
            batches,
        )
        assertEquals(4, result.uploadedCount)
        assertEquals(4L, result.serverSeq)
        assertTrue(store.loadState("srv-1", "main").initialSyncCompleted)
    }

    @Test
    fun `a failed recovery snapshot keeps the previous applied cursor`() = runTest {
        val (store, engine) = fullMergeScenario(
            initialState = V4SyncCursorState("srv-1", "main", serverSeq = 1, initialSyncCompleted = true),
            snapshotStatus = 503,
        )

        assertTrue(engine.syncOnce("tok-1") is V4SyncRunResult.Failed)
        assertEquals(1L, store.loadState("srv-1", "main").serverSeq)
    }

    @Test
    fun `a recovery snapshot replaces a cursor from before the Core was rewound`() = runTest {
        val (store, engine) = fullMergeScenario(
            initialState = V4SyncCursorState("srv-1", "main", serverSeq = 10, initialSyncCompleted = true),
        )

        val result = engine.syncOnce("tok-1") as V4SyncRunResult.Synced
        assertEquals(7L, result.serverSeq)
        assertEquals(7L, store.loadState("srv-1", "main").serverSeq)
    }

    private fun record(seq: Long, domain: String = "comics"): String {
        val entityType = if (domain == "books") "book.work" else "comic.work"
        val entityKey = if (domain == "books") "b".repeat(64) else "src:/w$seq"
        return """{"serverSeq":$seq,"domain":"$domain","entityType":"$entityType","entityKey":"$entityKey","deleted":false,"originDeviceId":"desktop","hlc":{"tsMs":$seq,"counter":0,"deviceId":"desktop"},"payload":{}}"""
    }

    private fun snapshotPage(serverSeq: Long, records: List<String>, hasMore: Boolean = false, nextAfterSeq: Long = 0L): String =
        """{"profileId":"main","serverSeq":$serverSeq,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":${records.size},"records":[${records.joinToString(",")}],"hasMore":$hasMore,"nextAfterSeq":$nextAfterSeq}"""

    private fun capabilitiesJson(serverSeq: Long, pagedSnapshot: Boolean, maxSnapshotPageItems: Int = 0): String =
        """{"protocolVersion":4,"minClientVersion":"0.1.0","profileId":"main","deviceId":"android-1","serverSeq":$serverSeq,"minReplayableSeq":0,"serverTimeMs":2000000,"supportsPagedSnapshot":$pagedSnapshot,"maxSnapshotPageItems":$maxSnapshotPageItems}"""

    private class PagedMerge(
        val store: SqlDelightV4SyncStore,
        val engine: V4SyncEngine,
        val snapshotRequests: MutableList<okhttp3.HttpUrl>,
        val applyCalls: MutableList<List<V4WireRecord>>,
    )

    /** Core is rewound to serverSeq 9 while the phone is at 10, so every run takes the full-merge recovery path. */
    private fun pagedMergeScenario(
        pagedSnapshot: Boolean,
        snapshot: (okhttp3.Request, Long?) -> Response,
    ): PagedMerge {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase(), wallClockMs = { 1_000_000L })
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 10, initialSyncCompleted = true))
        val snapshotRequests = mutableListOf<okhttp3.HttpUrl>()
        val applyCalls = mutableListOf<List<V4WireRecord>>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            when (request.url.encodedPath) {
                "/v4/capabilities" -> jsonResponse(request, 200, capabilitiesJson(9, pagedSnapshot, maxSnapshotPageItems = 2))
                "/v4/changes" -> jsonResponse(request, 410, "")
                "/v4/sync/bulk" -> jsonResponse(request, 200, """{"serverSeq":9,"serverTimeMs":2000000,"acceptedCount":0,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                "/v4/snapshot" -> {
                    snapshotRequests += request.url
                    snapshot(request, request.url.queryParameter("afterSeq")?.toLong())
                }
                else -> error("Unexpected call: ${request.url.encodedPath}")
            }
        }.build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock) = V4ExportPass(emptyList(), emptyList())
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) { applyCalls += records }
        }
        val url = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, url, "0.1.0"), V4SseClient(client, url, "0.1.0"), bridge)
        return PagedMerge(store, engine, snapshotRequests, applyCalls)
    }

    @Test
    fun `paged recovery snapshot applies all pages once and saves the first page watermark`() = runTest {
        val s = pagedMergeScenario(pagedSnapshot = true) { request, afterSeq ->
            when (afterSeq) {
                null -> jsonResponse(request, 200, snapshotPage(9, listOf(record(1), record(2)), hasMore = true, nextAfterSeq = 2))
                2L -> jsonResponse(request, 200, snapshotPage(12, listOf(record(3), record(4)), hasMore = true, nextAfterSeq = 4))
                else -> jsonResponse(request, 200, snapshotPage(12, listOf(record(5)), hasMore = false))
            }
        }

        val result = s.engine.syncOnce("tok-1") as V4SyncRunResult.Synced

        assertEquals(9L, result.serverSeq)
        assertEquals(9L, s.store.loadState("srv-1", "main").serverSeq)
        assertEquals(1, s.applyCalls.size)
        assertEquals(listOf(1L, 2L, 3L, 4L, 5L), s.applyCalls.single().map { it.serverSeq })
        assertEquals(listOf(null, "2", "4"), s.snapshotRequests.map { it.queryParameter("afterSeq") })
        assertEquals(setOf("2"), s.snapshotRequests.map { it.queryParameter("limit") }.toSet())
    }

    @Test
    fun `a failed snapshot page fails the step retryably, applies nothing, and saves no cursor`() = runTest {
        val s = pagedMergeScenario(pagedSnapshot = true) { request, afterSeq ->
            when (afterSeq) {
                null -> jsonResponse(request, 200, snapshotPage(9, listOf(record(1)), hasMore = true, nextAfterSeq = 1))
                else -> jsonResponse(request, 503, "")
            }
        }

        val failed = s.engine.syncOnce("tok-1") as V4SyncRunResult.Failed

        assertEquals(503, failed.statusCode)
        assertTrue(failed.retryable)
        assertEquals(10L, s.store.loadState("srv-1", "main").serverSeq)
        assertTrue(s.applyCalls.isEmpty())
    }

    @Test
    fun `an old Core without paging gets one full snapshot request with no limit or afterSeq`() = runTest {
        val s = pagedMergeScenario(pagedSnapshot = false) { request, _ ->
            jsonResponse(request, 200, snapshotPage(9, listOf(record(1), record(2))))
        }

        val result = s.engine.syncOnce("tok-1") as V4SyncRunResult.Synced

        assertEquals(9L, result.serverSeq)
        assertEquals(1, s.snapshotRequests.size)
        assertEquals(null, s.snapshotRequests.single().queryParameter("limit"))
        assertEquals(null, s.snapshotRequests.single().queryParameter("afterSeq"))
        assertEquals(listOf(1L, 2L), s.applyCalls.single().map { it.serverSeq })
    }

    @Test
    fun `a 304 on the first page fails the step without saving a cursor`() = runTest {
        val s = pagedMergeScenario(pagedSnapshot = true) { request, _ -> jsonResponse(request, 304, "") }

        val failed = s.engine.syncOnce("tok-1") as V4SyncRunResult.Failed

        assertEquals(304, failed.statusCode)
        assertEquals(10L, s.store.loadState("srv-1", "main").serverSeq)
        assertTrue(s.applyCalls.isEmpty())
    }

    @Test
    fun `a page that does not advance the cursor fails retryably instead of looping`() = runTest {
        val s = pagedMergeScenario(pagedSnapshot = true) { request, afterSeq ->
            when (afterSeq) {
                null -> jsonResponse(request, 200, snapshotPage(9, listOf(record(1)), hasMore = true, nextAfterSeq = 2))
                else -> jsonResponse(request, 200, snapshotPage(9, listOf(record(3)), hasMore = true, nextAfterSeq = 2))
            }
        }

        val failed = s.engine.syncOnce("tok-1") as V4SyncRunResult.Failed

        assertTrue(failed.retryable)
        assertTrue(failed.reason.contains("did not advance"))
        assertEquals(10L, s.store.loadState("srv-1", "main").serverSeq)
        assertTrue(s.applyCalls.isEmpty())
    }

    @Test
    fun `re-enabled domain bootstrap pages the snapshot when the Core supports it`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        store.saveState(V4SyncCursorState("srv-1", "main", serverSeq = 5, initialSyncCompleted = true))
        val progress = MemoryV4SyncDomainProgress().also { it.save("srv-1", "main", setOf("comics")) }
        val snapshotRequests = mutableListOf<okhttp3.HttpUrl>()
        val applied = mutableListOf<V4WireRecord>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            when (request.url.encodedPath) {
                "/v4/capabilities" -> jsonResponse(request, 200, capabilitiesJson(6, pagedSnapshot = true, maxSnapshotPageItems = 1))
                "/v4/sync/bulk" -> jsonResponse(request, 200, """{"serverSeq":6,"serverTimeMs":2000000,"acceptedCount":0,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""")
                "/v4/snapshot" -> {
                    snapshotRequests += request.url
                    if (request.url.queryParameter("afterSeq") == null) {
                        jsonResponse(request, 200, snapshotPage(6, listOf(record(5, "comics")), hasMore = true, nextAfterSeq = 5))
                    } else {
                        jsonResponse(request, 200, snapshotPage(6, listOf(record(6, "books")), hasMore = false))
                    }
                }
                "/v4/changes" -> jsonResponse(request, 200, """{"profileId":"main","serverSeq":6,"minReplayableSeq":0,"nextSeq":6,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""")
                else -> error("Unexpected path ${request.url.encodedPath}")
            }
        }.build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock) = V4ExportPass(emptyList(), emptyList())
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) { applied += records }
        }
        val endpoint = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store,
            V4CoreHttpClient(client, endpoint, "0.1.0"), V4SseClient(client, endpoint, "0.1.0"), bridge,
            domainProgress = progress)
        engine.useDomainPolicy(V4SyncDomainPolicy(syncComics = true, syncNovels = false, syncBooks = true,
            reconcileComicRepositories = false, reconcileComicExtensions = false,
            reconcileNovelRepositories = false, reconcileNovelPlugins = false))

        assertTrue(engine.syncOnce("tok") is V4SyncRunResult.Synced)
        assertEquals(listOf("books"), applied.map { it.domain })
        assertEquals(listOf(null, "5"), snapshotRequests.map { it.queryParameter("afterSeq") })
        assertEquals(setOf("1"), snapshotRequests.map { it.queryParameter("limit") }.toSet())
        assertEquals(setOf("comics", "books"), progress.load("srv-1", "main"))
    }

    private fun fullMergeScenario(
        initialState: V4SyncCursorState,
        bulkResponse: String = """{"serverSeq":7,"serverTimeMs":2000000,"acceptedCount":1,"mergedCount":0,"deduplicatedCount":0,"noopCount":0,"rejected":[]}""",
        snapshotStatus: Int = 200,
        initialCoreSequence: Long = 6L,
        conditionalBulk: Boolean = false,
    ): Pair<SqlDelightV4SyncStore, V4SyncEngine> {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase(), wallClockMs = { 1_000_000L })
        store.saveState(initialState)
        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                when (request.url.encodedPath) {
                    "/v4/capabilities" -> jsonResponse(
                        request,
                        200,
                        """{"profileId":"main","deviceId":"android-1","serverSeq":$initialCoreSequence,"minReplayableSeq":0,
                            "serverTimeMs":2000000,"supportsConditionalBulk":$conditionalBulk}""",
                    )
                    "/v4/changes" -> jsonResponse(request, 410, "")
                    "/v4/sync/bulk" -> jsonResponse(request, 200, bulkResponse)
                    "/v4/snapshot" -> jsonResponse(
                        request,
                        snapshotStatus,
                        """{"profileId":"main","serverSeq":7,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":0,"records":[]}""",
                    )
                    else -> error("Unexpected call: ${request.url.encodedPath}")
                }
            }
            .build()
        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock): List<V4OutgoingItem> {
                assertFalse(initialState.initialSyncCompleted, "Replay recovery must not publish old local state as new edits")
                return listOf(V4OutgoingItem(domain = "comics", entityType = "comic.work", entityKey = "src1:/manga/local", hlc = clock.next()))
            }

            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()

            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) = Unit
        }
        val url = "https://127.0.0.1:4777/".toHttpUrl()
        return store to V4SyncEngine(
            "srv-1",
            "main",
            "android-1",
            store,
            V4CoreHttpClient(client, url, "0.1.0"),
            V4SseClient(client, url, "0.1.0"),
            bridge,
        )
    }

    @Test
    fun `streaming dependency-ordered snapshot pins asOfSeq, applies per-page, and produces zero spurious diffs on follow-up`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        val seenSnapshotUrls = mutableListOf<HttpUrl>()
        val appliedBatches = mutableListOf<List<String>>()
        val localState = linkedMapOf<String, String>()
        val secondPageRequested = CompletableDeferred<Unit>()
        var digestSnapshotCalls = 0
        var uploadedFollowUp = 0

        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                when (request.url.encodedPath) {
                    "/v4/capabilities" -> jsonResponse(
                        request,
                        200,
                        """{"protocolVersion":4,"profileId":"main","deviceId":"android-1","serverSeq":42,"minReplayableSeq":0,"serverTimeMs":2000000,"supportsPagedSnapshot":true,"maxSnapshotPageItems":2}""",
                    )
                    "/v4/snapshot" -> {
                        seenSnapshotUrls += request.url
                        val cursor = request.url.queryParameter("cursor")
                        val body = when (cursor) {
                            null -> """{"profileId":"main","serverSeq":42,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":1,"hasMore":true,"nextCursor":"tier1:1","records":[{"serverSeq":1,"domain":"comics","entityType":"comic.work","entityKey":"src1:/w1","hlc":{"tsMs":100,"counter":0,"deviceId":"desk"},"originDeviceId":"desk","deleted":false,"payload":{"title":"W1"}}]}"""
                            "tier1:1" -> """{"profileId":"main","serverSeq":43,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":1,"hasMore":true,"nextCursor":"tier2:2","records":[{"serverSeq":2,"domain":"comics","entityType":"comic.chapter","entityKey":"src1:/w1::c1","hlc":{"tsMs":101,"counter":0,"deviceId":"desk"},"originDeviceId":"desk","deleted":false,"payload":{"name":"Ch1"}}]}""".also { secondPageRequested.complete(Unit) }
                            "tier2:2" -> """{"profileId":"main","serverSeq":43,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":1,"hasMore":false,"records":[{"serverSeq":3,"domain":"comics","entityType":"comic.chapter","entityKey":"src1:/w1::c2","hlc":{"tsMs":102,"counter":0,"deviceId":"desk"},"originDeviceId":"desk","deleted":false,"payload":{"name":"Ch2"}}]}"""
                            else -> error("Unexpected cursor: $cursor")
                        }
                        jsonResponse(request, 200, body)
                    }
                    "/v4/changes" -> jsonResponse(
                        request,
                        200,
                        """{"protocolVersion":4,"profileId":"main","serverSeq":42,"minReplayableSeq":0,"nextSeq":42,"hasMore":false,"serverTimeMs":2000000,"changes":[]}""",
                    )
                    "/v4/sync/bulk" -> {
                        uploadedFollowUp++
                        jsonResponse(request, 200, """{"acceptedCount":0,"mergedCount":0,"noopCount":0,"deduplicatedCount":0,"serverSeq":42,"rejected":[]}""")
                    }
                    else -> error("Unexpected call: ${request.url.encodedPath}")
                }
            }
            .build()

        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock) = V4ExportPass(emptyList(), emptyList())
            override suspend fun digestSnapshot(serverId: String, profileId: String): List<V4DigestedItem> {
                digestSnapshotCalls++
                return localState.map { (k, d) ->
                    val type = if (k.contains("::")) "comic.chapter" else "comic.work"
                    V4DigestedItem(V4DigestKey("comics", type, k), digest = d, deleted = false)
                }
            }
            override suspend fun digestAffected(serverId: String, profileId: String, records: List<V4WireRecord>) =
                records.mapNotNull { r ->
                    localState[r.entityKey]?.let { d -> V4DigestedItem(V4DigestKey(r.domain, r.entityType, r.entityKey), digest = d, deleted = r.deleted) }
                }
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) {
                if (records.any { it.entityType == "comic.work" }) secondPageRequested.await()
                appliedBatches += records.map { it.entityKey }
                for (r in records) {
                    localState[r.entityKey] = "digest-${r.entityKey}"
                }
            }
        }

        val url = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store, V4CoreHttpClient(client, url, "0.1.0"), V4SseClient(client, url, "0.1.0"), bridge)

        val first = engine.syncOnce("tok") as V4SyncRunResult.Synced
        assertEquals(3, first.appliedCount)
        assertEquals(listOf(listOf("src1:/w1"), listOf("src1:/w1::c1"), listOf("src1:/w1::c2")), appliedBatches)
        assertEquals("dependency", seenSnapshotUrls[0].queryParameter("order"))
        assertEquals(null, seenSnapshotUrls[0].queryParameter("asOfSeq"))
        assertEquals("42", seenSnapshotUrls[1].queryParameter("asOfSeq"))
        assertEquals("tier1:1", seenSnapshotUrls[1].queryParameter("cursor"))
        assertEquals("42", seenSnapshotUrls[2].queryParameter("asOfSeq"), "all pages stay pinned to the first watermark")
        assertEquals("tier2:2", seenSnapshotUrls[2].queryParameter("cursor"))
        assertEquals(0, digestSnapshotCalls, "Streaming first sync should not re-scan full library")

        val followUp = engine.syncOnce("tok") as V4SyncRunResult.Synced
        assertEquals(0, followUp.uploadedCount)
        assertEquals(0, uploadedFollowUp)
    }

    @Test
    fun `streaming snapshot falls back to afterSeq when older Core omits nextCursor`() = runTest {
        val store = SqlDelightV4SyncStore(createInMemoryDatabase())
        val seenAfterSeq = mutableListOf<String?>()
        val appliedBatches = mutableListOf<List<String>>()

        val client = OkHttpClient.Builder()
            .addInterceptor { chain ->
                val request = chain.request()
                when (request.url.encodedPath) {
                    "/v4/capabilities" -> jsonResponse(
                        request,
                        200,
                        """{"protocolVersion":4,"profileId":"main","deviceId":"android-1","serverSeq":10,"minReplayableSeq":0,"serverTimeMs":2000000,"supportsPagedSnapshot":true,"maxSnapshotPageItems":1}""",
                    )
                    "/v4/snapshot" -> {
                        val after = request.url.queryParameter("afterSeq")
                        seenAfterSeq += after
                        val body = if (after == null) {
                            """{"profileId":"main","serverSeq":10,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":1,"hasMore":true,"nextAfterSeq":5,"records":[{"serverSeq":1,"domain":"comics","entityType":"comic.work","entityKey":"src1:/w1","hlc":{"tsMs":100,"counter":0,"deviceId":"desk"},"originDeviceId":"desk","deleted":false,"payload":{"title":"W1"}}]}"""
                        } else {
                            """{"profileId":"main","serverSeq":10,"minReplayableSeq":0,"serverTimeMs":2000000,"recordCount":1,"hasMore":false,"nextAfterSeq":10,"records":[{"serverSeq":2,"domain":"comics","entityType":"comic.work","entityKey":"src1:/w2","hlc":{"tsMs":101,"counter":0,"deviceId":"desk"},"originDeviceId":"desk","deleted":false,"payload":{"title":"W2"}}]}"""
                        }
                        jsonResponse(request, 200, body)
                    }
                    else -> error("Unexpected call: ${request.url.encodedPath}")
                }
            }
            .build()

        val bridge = object : V4DomainBridge {
            override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock) = emptyList<V4OutgoingItem>()
            override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock) = V4ExportPass(emptyList(), emptyList())
            override suspend fun digestSnapshot(serverId: String, profileId: String) = emptyList<V4DigestedItem>()
            override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) {
                appliedBatches += records.map { it.entityKey }
            }
        }

        val url = "https://127.0.0.1:4777/".toHttpUrl()
        val engine = V4SyncEngine("srv-1", "main", "android-1", store, V4CoreHttpClient(client, url, "0.1.0"), V4SseClient(client, url, "0.1.0"), bridge)

        val res = engine.syncOnce("tok") as V4SyncRunResult.Synced
        assertEquals(2, res.appliedCount)
        assertEquals(listOf(null, "5"), seenAfterSeq)
        assertEquals(listOf(listOf("src1:/w1", "src1:/w2")), appliedBatches)
    }
}
