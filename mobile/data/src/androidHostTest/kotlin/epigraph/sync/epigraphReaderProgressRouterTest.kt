package epigraph.sync

import epigraph.contract.ClientMutationId
import epigraph.contract.DecimalSourceId
import kotlinx.serialization.json.JsonObject
import epigraph.contract.DeviceId
import epigraph.contract.PortableResolution
import epigraph.contract.PortableResolutionState
import epigraph.contract.PortableIdentityV3
import epigraph.contract.PortableWorkRef
import epigraph.contract.ProviderOwnedKey
import epigraph.contract.SyncScopeId
import epigraph.sync.portable.PortableWorkBindingRecord
import epigraph.sync.portable.SqlDelightPortableBindingStore
import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import yokai.data.AndroidDatabaseHandler
import yokai.data.Database

class EpigraphReaderProgressRouterTest {
    private val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY).also {
        Database.Schema.create(it)
    }
    private val database = Database(
        driver,
        chaptersAdapter = tachiyomi.data.Chapters.Adapter(yokai.data.memoColumnAdapter),
        mangasAdapter = tachiyomi.data.Mangas.Adapter(yokai.data.memoColumnAdapter),
    )
    private val coordinator = EpigraphMutationCoordinator(
        AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO),
    )

    @AfterEach
    fun closeDriver() {
        driver.close()
    }

    @Test
    fun `catalog backed comic progress queues official chapter mutation with confirmation context`() = runTest {
        val mangaId = insertManga()
        val chapterId = insertChapter(mangaId)
        val portableWork = PortableWorkRef.Comic(DecimalSourceId("1"), ProviderOwnedKey("/comic/1"))
        val portableWorkId = PortableIdentityV3.workId(portableWork)
        SqlDelightPortableBindingStore(database).upsertWork(
            PortableWorkBindingRecord(
                portableId = portableWorkId,
                ref = portableWork,
                localReference = mangaId.toString(),
                resolution = PortableResolution(PortableResolutionState.BOUND),
                titleHint = "Example",
                providerLabelHint = "Fixture",
                attemptCount = 0,
                updatedAt = 1,
            ),
        )
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            comicScopeId = SyncScopeId("comics:profile:main"),
            mutationIds = ClientMutationIdFactory {
                ClientMutationId("mutation-${System.nanoTime()}")
            },
        )

        val result = router.setComicProgress(
            localMangaId = mangaId,
            localChapterId = chapterId,
            pageIndex = 3,
            pageCount = 10,
            progression = 0.3,
            read = true,
            bookmarked = true,
            lastPageRead = 5,
            pagesLeft = 5,
        )

        assertTrue(result.emitted)
        val chapter = database.chaptersQueries.getChaptersById(chapterId).executeAsOne()
        assertEquals(true, chapter.read)
        assertEquals(true, chapter.bookmark)
        assertEquals(5, chapter.last_page_read)
        assertEquals(5, chapter.pages_left)
        val queued = database.aethon_syncQueries
            .selectReadyMutations(Long.MAX_VALUE - 1, 10)
            .executeAsList()
        assertEquals(2, queued.size)
        val history = queued.single { it.entity_type == "comic.history" }
        val chapterState = queued.single { it.entity_type == "comic.chapter_state" }
        val payload = Json.parseToJsonElement(history.payload_json).jsonObject
        val locator = payload["command"]!!.jsonObject["locator"]!!.jsonObject
        assertEquals("1", locator["portableWork"]!!.jsonObject["sourceId"]!!.jsonPrimitive.content)
        assertEquals("/comic/1", locator["portableWork"]!!.jsonObject["mangaKey"]!!.jsonPrimitive.content)
        assertEquals(
            "https://source.test/chapter/900",
            locator["portableChapter"]!!.jsonObject["chapterKey"]!!.jsonPrimitive.content,
        )
        assertEquals("comics:profile:main", history.scope_id)
        assertEquals(portableWorkId, history.entity_id)
        val statePayload = Json.parseToJsonElement(chapterState.payload_json).jsonObject
        val state = statePayload["command"]!!.jsonObject["state"]!!.jsonObject
        assertEquals("true", state["read"]!!.jsonPrimitive.content)
        assertEquals("true", state["bookmarked"]!!.jsonPrimitive.content)
        assertEquals("5", state["lastPageRead"]!!.jsonPrimitive.content)
        assertEquals(
            "https://source.test/chapter/900",
            state["portableChapterRef"]!!.jsonObject["chapterKey"]!!.jsonPrimitive.content,
        )
        assertEquals(0, database.aethon_suwayomi_mutation_queueQueries.selectReady(Long.MAX_VALUE - 1, 10).executeAsList().size)
    }

    @Test
    fun `legacy profile identity remains writable after server scoped identity support`() = runTest {
        val mangaId = insertManga()
        val chapterId = insertChapter(mangaId)
        database.aethon_syncQueries.upsertIdentity(
            entityId = "suwayomi:profile:legacy:manga:8",
            contentType = "MANGA",
            localReference = mangaId.toString(),
            createdAt = 1,
            updatedAt = 1,
        )
        database.aethon_syncQueries.upsertChapterBinding(
            chapterEntityId = "suwayomi:profile:legacy:chapter:901",
            workEntityId = "suwayomi:profile:legacy:manga:8",
            localChapterId = chapterId,
            normalizedUrl = "https://source.test/chapter/901",
            ordinal = 4.0,
            updatedAt = 1,
        )
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:legacy"),
            mutationIds = ClientMutationIdFactory {
                ClientMutationId("legacy-${System.nanoTime()}")
            },
        )

        val result = router.setComicProgress(
            localMangaId = mangaId,
            localChapterId = chapterId,
            pageIndex = 1,
            pageCount = 5,
            progression = 0.4,
        )

        assertTrue(result.emitted)
        val queued = database.aethon_syncQueries
            .selectReadyMutations(Long.MAX_VALUE - 1, 10)
            .executeAsList()
            .single()
        assertEquals("comics:profile:legacy", queued.scope_id)
        assertEquals("suwayomi:profile:legacy:manga:8", queued.entity_id)
    }

    @Test
    fun `core served manga with a portable identity publishes its scoped Suwayomi id`() = runTest {
        val server = "01a10680-deda-7932-97d6-ac4f17079418"
        val mangaId = insertManga(url = "aethon-core://suwayomi/$server/side%20profile/manga/21")
        val chapterId = insertChapter(mangaId)
        val portableId = "comic:184ffbd5daa2ecad3cd0319d57564e2d6adeea14c0161dbc50f4492c1b07bf42"
        val chapterEntityId = "suwayomi:server:$server:profile:side profile:chapter:2045"
        database.aethon_syncQueries.upsertIdentity(
            entityId = portableId,
            contentType = "MANGA",
            localReference = mangaId.toString(),
            createdAt = 1,
            updatedAt = 1,
        )
        database.aethon_syncQueries.upsertChapterBinding(
            chapterEntityId = chapterEntityId,
            workEntityId = portableId,
            localChapterId = chapterId,
            normalizedUrl = "aethon-core://suwayomi/$server/side%20profile/chapter/2045",
            ordinal = 3.2,
            updatedAt = 1,
        )
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            comicScopeId = SyncScopeId("comics:profile:main"),
            mutationIds = ClientMutationIdFactory {
                ClientMutationId("core-${System.nanoTime()}")
            },
        )

        val result = router.setComicProgress(
            localMangaId = mangaId,
            localChapterId = chapterId,
            pageIndex = 13,
            pageCount = 14,
            progression = 1.0,
            read = true,
            lastPageRead = 13,
            pagesLeft = 0,
        )

        assertTrue(result.emitted)
        val scopedId = "suwayomi:server:$server:profile:side profile:manga:21"
        val queued = queuedMutations()
        assertEquals(2, queued.size)
        queued.forEach { row ->
            assertEquals("comics:profile:side profile", row.scope_id)
            assertTrue(row.payload_json.contains(scopedId), row.payload_json)
            assertTrue(!row.payload_json.contains(portableId), row.payload_json)
        }
        assertEquals(scopedId, queued.single { it.entity_type == "comic.history" }.entity_id)
        // The local row stays on the identity the replica owns.
        val progress = database.aethon_syncQueries.selectReaderProgress(portableId).executeAsOne()
        assertEquals(chapterEntityId, progress.chapter_entity_id)
    }

    @Test
    fun `core manga urls map to scoped ids only when well formed`() {
        assertEquals(
            "suwayomi:profile:main:manga:7",
            suwayomiMangaEntityIdForCoreUrl("aethon-core://suwayomi/main/manga/7"),
        )
        assertEquals(null, suwayomiMangaEntityIdForCoreUrl("aethon-core://suwayomi/s/main/chapter/7"))
        assertEquals(null, suwayomiMangaEntityIdForCoreUrl("aethon-core://suwayomi/s/main/manga/7?x=1"))
        assertEquals(null, suwayomiMangaEntityIdForCoreUrl("aethon-core://suwayomi/s/a%3Ab/manga/7"))
        assertEquals(null, suwayomiMangaEntityIdForCoreUrl("/comic/1"))
    }

    @Test
    fun `novel progress preserves plugin and provider owned chapter keys`() = runTest {
        val mangaId = insertManga()
        val chapterId = insertChapter(mangaId)
        val portableWork = PortableWorkRef.Novel("lnreader.plugin", ProviderOwnedKey("/novel/KeepCase"))
        val portableWorkId = PortableIdentityV3.workId(portableWork)
        SqlDelightPortableBindingStore(database).upsertWork(
            PortableWorkBindingRecord(
                portableId = portableWorkId,
                ref = portableWork,
                dependencyKey = "lnreader.plugin",
                localReference = mangaId.toString(),
                resolution = PortableResolution(PortableResolutionState.BOUND),
                titleHint = "Novel",
                providerLabelHint = "LNReader",
                attemptCount = 0,
                updatedAt = 1,
            ),
        )
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("novel-${System.nanoTime()}") },
        )

        val result = router.setNovelProgress(mangaId, chapterId, progression = 0.4)

        assertTrue(result.emitted)
        val queued = database.aethon_syncQueries
            .selectReadyMutations(Long.MAX_VALUE - 1, 10)
            .executeAsList()
            .single { it.entity_type == "novel.progress" }
        val locator = Json.parseToJsonElement(queued.payload_json)
            .jsonObject["command"]!!
            .jsonObject["locator"]!!
            .jsonObject
        assertEquals("lnreader.plugin", locator["portableWork"]!!.jsonObject["pluginId"]!!.jsonPrimitive.content)
        assertEquals("/novel/KeepCase", locator["portableWork"]!!.jsonObject["novelKey"]!!.jsonPrimitive.content)
        assertEquals(
            "https://source.test/chapter/900",
            locator["portableChapter"]!!.jsonObject["chapterKey"]!!.jsonPrimitive.content,
        )
        assertEquals(portableWorkId, queued.entity_id)
    }

    @Test
    fun `novel read bookmark and exact locator share one atomic outbox batch`() = runTest {
        val mangaId = insertManga()
        val chapterId = insertChapter(mangaId)
        val portableWork = PortableWorkRef.Novel("lnreader.plugin", ProviderOwnedKey("/novel/Atomic"))
        val portableWorkId = PortableIdentityV3.workId(portableWork)
        SqlDelightPortableBindingStore(database).upsertWork(
            PortableWorkBindingRecord(
                portableId = portableWorkId,
                ref = portableWork,
                localReference = mangaId.toString(),
                resolution = PortableResolution(PortableResolutionState.BOUND),
                titleHint = "Atomic",
                providerLabelHint = "Fixture",
                attemptCount = 0,
                updatedAt = 1,
            ),
        )
        var mutationNumber = 0
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("novel-state-${++mutationNumber}") },
            clock = { 2_000 },
        )

        val result = router.setNovelProgress(
            localMangaId = mangaId,
            localChapterId = chapterId,
            progression = 0.4,
            blockIndex = 7,
            textOffset = 31,
            read = true,
            bookmarked = true,
            lastPageRead = 40,
            pagesLeft = 60,
        )

        assertTrue(result.emitted)
        val chapter = database.chaptersQueries.getChaptersById(chapterId).executeAsOne()
        assertTrue(chapter.read)
        assertTrue(chapter.bookmark)
        val queued = database.aethon_syncQueries
            .selectReadyMutations(Long.MAX_VALUE - 1, 10)
            .executeAsList()
        assertEquals(
            setOf("novel.progress", "novel.history", "novel.chapter", "novel.bookmark"),
            queued.map { it.entity_type }.toSet(),
        )
        val history = queued.single { it.entity_type == "novel.history" }
        val historyCommand = Json.parseToJsonElement(history.payload_json).jsonObject["command"]!!.jsonObject
        assertEquals("Chapter 3", historyCommand["chapterTitle"]!!.jsonPrimitive.content)
        assertEquals("2000", historyCommand["visitedAtEpochMillis"]!!.jsonPrimitive.content)
        assertEquals(portableWorkId, history.entity_id)
        val chapterState = Json.parseToJsonElement(queued.single { it.entity_type == "novel.chapter" }.payload_json)
            .jsonObject["command"]!!.jsonObject
        assertEquals("false", chapterState["unread"]!!.jsonPrimitive.content)
        assertEquals("Chapter 3", chapterState["title"]!!.jsonPrimitive.content)
        val bookmark = queued.single { it.entity_type == "novel.bookmark" }
        assertTrue(bookmark.entity_id.startsWith("novel-bookmark:"))
        assertEquals(79, bookmark.entity_id.length)

        val locator = router.getNovelLocator(mangaId, chapterId)
        assertEquals(7, locator?.blockIndex)
        assertEquals(31, locator?.textOffset)
        assertEquals(0.4, locator?.progression)
        assertEquals(result.chapterEntityId, locator?.chapterId)
    }

    @Test
    fun `chapter states outside the reader publish only changed comic fields`() = runTest {
        val mangaId = insertManga()
        val chapterId = insertChapter(mangaId)
        database.chaptersQueries.update(
            chapterId = chapterId, mangaId = null, url = null, name = null, scanlator = null,
            read = null, bookmark = null, lastPageRead = 5, pagesLeft = 5, chapterNumber = null,
            sourceOrder = null, dateFetch = null, dateUpload = null, memo = null,
        )
        database.aethon_syncQueries.upsertIdentity(
            entityId = "suwayomi:profile:secondary:manga:8",
            contentType = "MANGA",
            localReference = mangaId.toString(),
            createdAt = 1,
            updatedAt = 1,
        )
        database.aethon_syncQueries.upsertChapterBinding(
            chapterEntityId = "suwayomi:profile:secondary:chapter:901",
            workEntityId = "suwayomi:profile:secondary:manga:8",
            localChapterId = chapterId,
            normalizedUrl = "https://source.test/chapter/901",
            ordinal = 4.0,
            updatedAt = 1,
        )
        var mutationNumber = 0
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            comicScopeId = SyncScopeId("comics:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("state-${++mutationNumber}") },
            clock = { 3_000 },
        )

        // Detail screens resend the whole row; the unchanged bookmark must not be republished.
        val read = router.setChapterStates(
            listOf(ChapterStateChange(chapterId, read = true, bookmarked = false, lastPageRead = 5, pagesLeft = 5)),
        )
        assertEquals(1, read.emittedCommandCount)
        val first = queuedMutations().single()
        assertEquals("comic.chapter_state", first.entity_type)
        assertEquals("comics:profile:secondary", first.scope_id)
        val firstState = commandOf(first)["state"]!!.jsonObject
        assertEquals("true", firstState["read"]!!.jsonPrimitive.content)
        assertEquals("null", firstState["bookmarked"].toString())
        assertEquals("null", firstState["lastPageRead"].toString())
        assertEquals("suwayomi:profile:secondary:chapter:901", firstState["chapterId"]!!.jsonPrimitive.content)
        assertTrue(database.chaptersQueries.getChaptersById(chapterId).executeAsOne().read)

        // Marking unread rewinds the page: that is an explicit reset, not a stale regression.
        router.setChapterStates(listOf(ChapterStateChange(chapterId, read = false, lastPageRead = 0, pagesLeft = 0)))
        val second = queuedMutations().last()
        val secondState = commandOf(second)["state"]!!.jsonObject
        assertEquals("false", secondState["read"]!!.jsonPrimitive.content)
        assertEquals("0", secondState["lastPageRead"]!!.jsonPrimitive.content)
        assertEquals("true", secondState["explicitProgressReset"]!!.jsonPrimitive.content)
        val chapter = database.chaptersQueries.getChaptersById(chapterId).executeAsOne()
        assertEquals(false, chapter.read)
        assertEquals(0, chapter.last_page_read)

        val unchanged = router.setChapterStates(listOf(ChapterStateChange(chapterId, read = false, lastPageRead = 0)))
        assertEquals(0, unchanged.emittedCommandCount)
        // Neither state was sent yet, so the second one folded into the first row.
        assertEquals(listOf(second.sequence), queuedMutations().map { it.sequence })
    }

    @Test
    fun `novel read and bookmark outside the reader share one atomic batch`() = runTest {
        val mangaId = insertManga()
        val chapterId = insertChapter(mangaId)
        val portableWork = PortableWorkRef.Novel("lnreader.plugin", ProviderOwnedKey("/novel/Details"))
        val portableWorkId = PortableIdentityV3.workId(portableWork)
        SqlDelightPortableBindingStore(database).upsertWork(
            PortableWorkBindingRecord(
                portableId = portableWorkId,
                ref = portableWork,
                localReference = mangaId.toString(),
                resolution = PortableResolution(PortableResolutionState.BOUND),
                titleHint = "Details",
                providerLabelHint = "Fixture",
                attemptCount = 0,
                updatedAt = 1,
            ),
        )
        var mutationNumber = 0
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("novel-details-${++mutationNumber}") },
            clock = { 4_000 },
        )
        router.setNovelProgress(mangaId, chapterId, progression = 0.5, blockIndex = 9, textOffset = 12)
        val progressRows = queuedMutations().size

        val result = router.setChapterStates(listOf(ChapterStateChange(chapterId, read = true, bookmarked = true)))

        assertEquals(2, result.emittedCommandCount)
        val queued = queuedMutations().drop(progressRows)
        assertEquals(listOf("novel.chapter", "novel.bookmark"), queued.map { it.entity_type })
        assertTrue(queued.all { it.scope_id == "novels:profile:main" })
        assertEquals("false", commandOf(queued[0])["unread"]!!.jsonPrimitive.content)
        val bookmark = commandOf(queued[1])
        assertEquals("true", bookmark["bookmarked"]!!.jsonPrimitive.content)
        // The exact reader anchor is reused instead of a chapter-start guess.
        assertEquals("9", bookmark["locator"]!!.jsonObject["blockIndex"]!!.jsonPrimitive.content)
        val chapter = database.chaptersQueries.getChaptersById(chapterId).executeAsOne()
        assertTrue(chapter.read)
        assertTrue(chapter.bookmark)
    }

    @Test
    fun `chapter states stay local when unpaired or unbound`() = runTest {
        val boundManga = insertManga()
        val boundChapter = insertChapter(boundManga)
        database.aethon_syncQueries.upsertIdentity(
            entityId = "suwayomi:profile:main:manga:8",
            contentType = "MANGA",
            localReference = boundManga.toString(),
            createdAt = 1,
            updatedAt = 1,
        )
        database.aethon_syncQueries.upsertChapterBinding(
            chapterEntityId = "suwayomi:profile:main:chapter:901",
            workEntityId = "suwayomi:profile:main:manga:8",
            localChapterId = boundChapter,
            normalizedUrl = "https://source.test/chapter/901",
            ordinal = 1.0,
            updatedAt = 1,
        )
        val unboundChapter = insertChapter(insertManga())
        val unpaired = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("unpaired-${System.nanoTime()}") },
            scopeProvider = EpigraphSyncScopeProvider { error("not paired") },
        )

        val offline = unpaired.setChapterStates(listOf(ChapterStateChange(boundChapter, read = true)))

        assertEquals(0, offline.emittedCommandCount)
        assertTrue(database.chaptersQueries.getChaptersById(boundChapter).executeAsOne().read)
        val paired = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("paired-${System.nanoTime()}") },
        )
        val local = paired.setChapterStates(listOf(ChapterStateChange(unboundChapter, bookmarked = true)))
        assertEquals(0, local.emittedCommandCount)
        assertTrue(database.chaptersQueries.getChaptersById(unboundChapter).executeAsOne().bookmark)
        assertTrue(queuedMutations().isEmpty())
    }

    @Test
    fun `a paired edit of a chapter only Sync V4 knows still wakes sync`() = runTest {
        var wakes = 0
        val waking = EpigraphMutationCoordinator(
            AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO),
            onLocalMutationEnqueued = { wakes++ },
        )
        val mangaId = insertManga()
        val chapter = insertChapter(mangaId)
        fun router(scopes: EpigraphSyncScopeProvider? = null) = EpigraphReaderProgressRouter(
            coordinator = waking,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("v4-${System.nanoTime()}") },
            scopeProvider = scopes ?: EpigraphSyncScopeProvider {
                EpigraphSyncScopes(
                    novels = SyncScopeId("novels:profile:main"),
                    comics = SyncScopeId("comics:profile:main"),
                )
            },
        )

        router(EpigraphSyncScopeProvider { error("not paired") })
            .setChapterStates(listOf(ChapterStateChange(chapter, bookmarked = true)))
        assertEquals(0, wakes)

        val paired = router()
        paired.setChapterStates(listOf(ChapterStateChange(chapter, read = true)))
        assertEquals(1, wakes)
        assertTrue(queuedMutations().isEmpty())

        paired.setChapterStates(listOf(ChapterStateChange(chapter, read = true)))
        assertEquals(1, wakes, "an unchanged chapter must not wake sync")

        paired.notifyUnboundLocalEdit(mangaId)
        assertEquals(2, wakes)
    }

    @Test
    fun `a paired comic progress edit hints only its own work`() = runTest {
        val hints = mutableListOf<Set<String>>()
        val hinting = EpigraphMutationCoordinator(
            AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO),
            onLocalMutationEnqueued = { hints += it },
        )
        val manga = insertManga()
        val chapter = insertChapter(manga)
        val portableWork = PortableWorkRef.Comic(DecimalSourceId("1"), ProviderOwnedKey("/comic/1"))
        SqlDelightPortableBindingStore(database).upsertWork(
            PortableWorkBindingRecord(
                portableId = PortableIdentityV3.workId(portableWork),
                ref = portableWork,
                localReference = manga.toString(),
                resolution = PortableResolution(PortableResolutionState.BOUND),
                titleHint = "Example",
                providerLabelHint = "Fixture",
                attemptCount = 0,
                updatedAt = 1,
            ),
        )
        val router = EpigraphReaderProgressRouter(
            coordinator = hinting,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("comic-${System.nanoTime()}") },
            scopeProvider = EpigraphSyncScopeProvider {
                EpigraphSyncScopes(SyncScopeId("novels:profile:main"), SyncScopeId("comics:profile:main"))
            },
        )

        router.setComicProgress(manga, chapter, pageIndex = 2, pageCount = 10, progression = 0.2)

        assertEquals(listOf(setOf(epigraph.sync.v4.V4PortableUrl.canonicalWorkKey("1", "/comic/1"))), hints)
    }

    @Test
    fun `a paired chapter read hints the one comic work it belongs to`() = runTest {
        val hints = mutableListOf<Set<String>>()
        val manga = insertManga()
        bindComicWork(manga, "/comic/1")
        val chapter = insertChapter(manga)

        hintingRouter(hints).setChapterStates(listOf(ChapterStateChange(chapter, read = true)))

        assertEquals(listOf(setOf(epigraph.sync.v4.V4PortableUrl.canonicalWorkKey("1", "/comic/1"))), hints)
    }

    @Test
    fun `a paired batch of chapter states hints every comic work it touches once`() = runTest {
        val hints = mutableListOf<Set<String>>()
        val first = insertManga(url = "/comic/1")
        bindComicWork(first, "/comic/1")
        val firstChapter = insertChapter(first)
        val second = insertManga(url = "/comic/2")
        bindComicWork(second, "/comic/2")
        val secondChapter = insertChapter(second)

        hintingRouter(hints).setChapterStates(
            listOf(
                ChapterStateChange(firstChapter, read = true),
                ChapterStateChange(secondChapter, bookmarked = true),
            ),
        )

        assertEquals(
            listOf(
                setOf(
                    epigraph.sync.v4.V4PortableUrl.canonicalWorkKey("1", "/comic/1"),
                    epigraph.sync.v4.V4PortableUrl.canonicalWorkKey("1", "/comic/2"),
                ),
            ),
            hints,
        )
    }

    @Test
    fun `an unbound chapter names its work as comic and novel instead of asking for the whole library`() = runTest {
        val hints = mutableListOf<Set<String>>()
        val manga = insertManga()
        val chapter = insertChapter(manga)
        val router = hintingRouter(hints)

        router.setChapterStates(listOf(ChapterStateChange(chapter, read = true)))
        router.notifyUnboundLocalEdit(manga)

        // Works that came through Sync V4 or a backup have no binding that says which of the two they are.
        val named = setOf(
            epigraph.sync.v4.V4PortableUrl.canonicalWorkKey("1", "/comic/1"),
            epigraph.sync.v4.V4LocalEditKeys.novel(manga),
        )
        assertEquals(listOf(named, named), hints)
    }

    @Test
    fun `a chapter of unknown kind in a batch is named with the others`() = runTest {
        val hints = mutableListOf<Set<String>>()
        val bound = insertManga(url = "/comic/1")
        bindComicWork(bound, "/comic/1")
        val boundChapter = insertChapter(bound)
        val unknownManga = insertManga(url = "/comic/unknown")
        val unknown = insertChapter(unknownManga)

        hintingRouter(hints).setChapterStates(
            listOf(
                ChapterStateChange(boundChapter, read = true),
                ChapterStateChange(unknown, read = true),
            ),
        )

        assertEquals(
            listOf(
                setOf(
                    epigraph.sync.v4.V4PortableUrl.canonicalWorkKey("1", "/comic/1"),
                    epigraph.sync.v4.V4PortableUrl.canonicalWorkKey("1", "/comic/unknown"),
                    epigraph.sync.v4.V4LocalEditKeys.novel(unknownManga),
                ),
            ),
            hints,
        )
    }

    @Test
    fun `a paired unread mark queues a Sync V4 chapter reset on the Core clock`() = runTest {
        val chapter = insertChapter(insertManga())
        database.v4_syncQueries.upsertV4SyncState(
            serverId = "core", profileId = "main", serverSeq = 9, minReplayableSeq = 0,
            lastSnapshotEtag = null, hlcLastTsMs = 4_000, hlcLastCounter = 3,
            clockOffsetMs = -1_000, initialSyncCompleted = 1, updatedAtMs = 0,
        )
        val router = EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("v4-${System.nanoTime()}") },
            clock = { 5_000L },
            scopeProvider = EpigraphSyncScopeProvider {
                EpigraphSyncScopes(SyncScopeId("novels:profile:main"), SyncScopeId("comics:profile:main"))
            },
        )
        fun resets() = database.v4_syncQueries.selectV4OutboxDue(
            serverId = "core", profileId = "main", domains = listOf("comics"),
            syncComics = 1, syncNovels = 0, reconcileComicRepositories = 0, reconcileComicExtensions = 0,
            reconcileNovelRepositories = 0, reconcileNovelPlugins = 0, nowMs = Long.MAX_VALUE, limit = 10,
        ).executeAsList()

        router.setChapterStates(listOf(ChapterStateChange(chapter, read = true, lastPageRead = 7)))
        assertTrue(resets().isEmpty(), "progress forward needs no reset")

        router.setChapterStates(listOf(ChapterStateChange(chapter, read = false, lastPageRead = 0)))
        val reset = resets().single()
        assertEquals("comic.chapter", reset.entity_type)
        assertEquals("1:/comic/1|/chapter/900", reset.entity_key)
        // 5_000 + offset -1_000 = 4_000 equals the last engine clock, so the counter moves past it,
        // and the record sits one tick after its reset so Core keeps the state it carries.
        assertEquals(4_000, reset.hlc_ts_ms)
        assertEquals(5, reset.hlc_counter)
        val payload = Json.parseToJsonElement(reset.payload_json).jsonObject
        assertEquals("false", payload["isRead"]!!.jsonPrimitive.content)
        assertEquals("0", payload["lastPageRead"]!!.jsonPrimitive.content)
        val resetClock = payload["explicitResetHlc"]!!.jsonObject
        assertEquals("4000", resetClock["tsMs"]!!.jsonPrimitive.content)
        assertEquals("4", resetClock["counter"]!!.jsonPrimitive.content)
        assertEquals("phone", resetClock["deviceId"]!!.jsonPrimitive.content)

        router.setChapterStates(listOf(ChapterStateChange(chapter, bookmarked = true)))
        assertEquals(1, resets().size, "a bookmark alone is not a reset")
    }

    @Test
    fun `backfill queues progress read before pairing dated when it was read`() = runTest {
        bindReadComicChapter()
        val router = backfillRouter()

        assertEquals(0, router.backfillComicProgress())
        assertTrue(queuedMutations().isEmpty())

        coverComicScope()
        assertEquals(2, router.backfillComicProgress())

        val queued = queuedMutations()
        val chapterState = queued.single { it.entity_type == "comic.chapter_state" }
        val history = queued.single { it.entity_type == "comic.history" }
        assertEquals(1_500, chapterState.created_at)
        assertEquals(1_500, history.created_at)
        val state = commandOf(chapterState)["state"]!!.jsonObject
        assertEquals("true", state["read"]!!.jsonPrimitive.content)
        assertEquals("5", state["lastPageRead"]!!.jsonPrimitive.content)
        assertTrue(state["bookmarked"].let { it == null || it is kotlinx.serialization.json.JsonNull })
        val locator = commandOf(history)["locator"]!!.jsonObject
        assertEquals("5", locator["pageIndex"]!!.jsonPrimitive.content)

        assertEquals(0, router.backfillComicProgress())
        assertEquals(2, queuedMutations().size)
    }

    @Test
    fun `a read chapter publishes a page count that covers its last page`() = runTest {
        val (mangaId, chapterId) = bindReadComicChapter()
        driver.execute(null, "UPDATE chapters SET pages_left = 0 WHERE _id = $chapterId", 0)
        coverComicScope()
        val router = backfillRouter()

        assertEquals(2, router.backfillComicProgress())
        val backfilled = commandOf(queuedMutations().single { it.entity_type == "comic.history" })["locator"]!!.jsonObject
        assertEquals("5", backfilled["pageIndex"]!!.jsonPrimitive.content)
        assertEquals("6", backfilled["pageCount"]!!.jsonPrimitive.content)

        driver.execute(null, "DELETE FROM aethon_sync_outbox", 0)
        router.setComicProgress(
            localMangaId = mangaId,
            localChapterId = chapterId,
            pageIndex = 5,
            pageCount = 5,
            progression = 1.0,
        )
        val read = commandOf(queuedMutations().single { it.entity_type == "comic.history" })["locator"]!!.jsonObject
        assertEquals("6", read["pageCount"]!!.jsonPrimitive.content)
    }

    @Test
    fun `an unread chapter with no pages left never publishes as finished`() = runTest {
        val (_, chapterId) = bindReadComicChapter()
        driver.execute(null, "UPDATE chapters SET read = 0, pages_left = 0 WHERE _id = $chapterId", 0)
        coverComicScope()

        assertEquals(2, backfillRouter().backfillComicProgress())
        val locator = commandOf(queuedMutations().single { it.entity_type == "comic.history" })["locator"]!!.jsonObject
        assertEquals("5", locator["pageIndex"]!!.jsonPrimitive.content)
        assertTrue(locator["pageCount"].let { it == null || it is kotlinx.serialization.json.JsonNull })
        assertTrue(locator["progression"]!!.jsonPrimitive.content.toDouble() < 1.0)
    }

    @Test
    fun `backfill skips unread chapters and progress the paired Core already holds`() = runTest {
        val (mangaId, _) = bindReadComicChapter()
        database.chaptersQueries.insert(
            mangaId = mangaId,
            url = "https://source.test/chapter/901",
            name = "Chapter 4",
            scanlator = null,
            read = false,
            bookmark = false,
            lastPageRead = 0,
            pagesLeft = 10,
            chapterNumber = 4.0,
            sourceOrder = 1,
            dateFetch = 1,
            dateUpload = 1,
            memo = JsonObject(emptyMap()),
        )
        coverComicScope()
        val router = backfillRouter()
        assertEquals(2, router.backfillComicProgress())
        val queued = queuedMutations()
        assertEquals(1, queued.count { it.entity_type == "comic.chapter_state" })

        // Core received both; a later pass (or a reset outbox) never sends them again.
        driver.execute(null, "DELETE FROM aethon_sync_outbox", 0)
        queued.forEach { row ->
            val entityId = if (row.entity_type == "comic.history") "comic.history::${row.entity_id}" else row.entity_id
            database.aethon_syncQueries.upsertCoreReplicaRecord(
                row.scope_id, row.entity_type, entityId, 1, 1, "{}", "a".repeat(64),
            )
        }
        assertEquals(0, router.backfillComicProgress())
        assertTrue(queuedMutations().isEmpty())
    }

    @Test
    fun `backfill leaves out the chapters its filter withholds`() = runTest {
        val (mangaId, chapterId) = bindReadComicChapter()
        coverComicScope()
        val router = backfillRouter()
        val offered = mutableListOf<ComicBackfillCandidate>()
        val holdAll = ComicProgressBackfillFilter { candidates ->
            offered += candidates
            candidates.mapTo(HashSet()) { it.chapterId }
        }

        // The title's reader position still goes out; only the withheld chapter state waits.
        assertEquals(1, router.backfillComicProgress(filter = holdAll))
        assertTrue(queuedMutations().none { it.entity_type == "comic.chapter_state" })
        val candidate = offered.single()
        assertEquals(mangaId, candidate.mangaId)
        assertEquals(chapterId, candidate.chapterId)
        assertTrue(candidate.read)
        assertEquals(5, candidate.lastPageRead)

        assertEquals(1, router.backfillComicProgress())
        assertEquals(1, queuedMutations().count { it.entity_type == "comic.chapter_state" })
    }

    private fun hintingRouter(hints: MutableList<Set<String>>) = EpigraphReaderProgressRouter(
        coordinator = EpigraphMutationCoordinator(
            AndroidDatabaseHandler(database, driver, Dispatchers.IO, Dispatchers.IO),
            onLocalMutationEnqueued = { hints += it },
        ),
        deviceId = DeviceId("phone"),
        scopeId = SyncScopeId("novels:profile:main"),
        mutationIds = ClientMutationIdFactory { ClientMutationId("hint-${System.nanoTime()}") },
        scopeProvider = EpigraphSyncScopeProvider {
            EpigraphSyncScopes(SyncScopeId("novels:profile:main"), SyncScopeId("comics:profile:main"))
        },
    )

    private fun bindComicWork(mangaId: Long, url: String) {
        val portableWork = PortableWorkRef.Comic(DecimalSourceId("1"), ProviderOwnedKey(url))
        SqlDelightPortableBindingStore(database).upsertWork(
            PortableWorkBindingRecord(
                portableId = PortableIdentityV3.workId(portableWork),
                ref = portableWork,
                localReference = mangaId.toString(),
                resolution = PortableResolution(PortableResolutionState.BOUND),
                titleHint = "Example",
                providerLabelHint = "Fixture",
                attemptCount = 0,
                updatedAt = 1,
            ),
        )
    }

    private fun bindReadComicChapter(): Pair<Long, Long> {
        val mangaId = insertManga()
        val chapterId = insertChapter(mangaId)
        database.chaptersQueries.update(
            mangaId = null,
            url = null,
            name = null,
            scanlator = null,
            read = true,
            bookmark = null,
            lastPageRead = 5,
            pagesLeft = 5,
            chapterNumber = null,
            sourceOrder = null,
            dateFetch = null,
            dateUpload = null,
            memo = null,
            chapterId = chapterId,
        )
        database.historyQueries.upsert(chapterId, 1_500, 0)
        val portableWork = PortableWorkRef.Comic(DecimalSourceId("1"), ProviderOwnedKey("/comic/1"))
        SqlDelightPortableBindingStore(database).upsertWork(
            PortableWorkBindingRecord(
                portableId = PortableIdentityV3.workId(portableWork),
                ref = portableWork,
                localReference = mangaId.toString(),
                resolution = PortableResolution(PortableResolutionState.BOUND),
                titleHint = "Example",
                providerLabelHint = "Fixture",
                attemptCount = 0,
                updatedAt = 1,
            ),
        )
        return mangaId to chapterId
    }

    private fun coverComicScope() {
        database.aethon_syncQueries.upsertCoreReplicaCheckpoint(
            "FILTERED:comics:profile:main", "FILTERED", "comics:profile:main", 1, 1,
        )
    }

    private fun backfillRouter(): EpigraphReaderProgressRouter {
        var next = 0
        return EpigraphReaderProgressRouter(
            coordinator = coordinator,
            deviceId = DeviceId("phone"),
            scopeId = SyncScopeId("novels:profile:main"),
            comicScopeId = SyncScopeId("comics:profile:main"),
            mutationIds = ClientMutationIdFactory { ClientMutationId("backfill-${next++}") },
            clock = { 3_000 },
        )
    }

    private fun queuedMutations() = database.aethon_syncQueries
        .selectReadyMutations(Long.MAX_VALUE - 1, 50)
        .executeAsList()

    private fun commandOf(row: tachiyomi.data.Aethon_sync_outbox) =
        Json.parseToJsonElement(row.payload_json).jsonObject["command"]!!.jsonObject

    private fun insertManga(url: String = "/comic/1"): Long {
        database.mangasQueries.insert(
            source = 1,
            url = url,
            artist = null,
            author = null,
            description = null,
            genre = null,
            title = "Example",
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
        return database.mangasQueries.selectLastInsertedRowId().executeAsOne()
    }

    private fun insertChapter(mangaId: Long): Long {
        database.chaptersQueries.insert(
            mangaId = mangaId,
            url = "https://source.test/chapter/900",
            name = "Chapter 3",
            scanlator = null,
            read = false,
            bookmark = false,
            lastPageRead = 0,
            pagesLeft = 10,
            chapterNumber = 3.0,
            sourceOrder = 0,
            dateFetch = 1,
            dateUpload = 1,
            memo = JsonObject(emptyMap()),
        )
        return database.chaptersQueries.selectLastInsertedRowId().executeAsOne()
    }
}
