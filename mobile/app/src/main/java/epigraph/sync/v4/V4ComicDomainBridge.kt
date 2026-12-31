package epigraph.sync.v4

import co.touchlab.kermit.Logger
import app.cash.sqldelight.db.SqlDriver
import java.util.BitSet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import tachiyomi.data.Chapters
import tachiyomi.data.V4_entity_map
import yokai.data.Database
import yokai.data.DatabaseHandler
import yokai.data.memoColumnAdapter

private const val COMICS = "comics"
private const val WORK = "comic.work"
private const val CHAPTER = "comic.chapter"
private const val CATEGORY = "comic.category"
private const val ASSIGNMENT = "comic.category_assignment"
private const val HISTORY = "comic.history"
private const val TRACKING = "comic.tracking"
private const val CHAPTER_INSERT_ROWS = 83

/** Works read last whose chapters a first upload sends ahead: a few thousand chapters, read in well under a second. */
private const val RECENT_WORKS = 24L
private const val CHAPTER_INSERT_COLUMNS = 12

/** Size of the key filter of a first sync: about 2% false hits, each one extra lookup, at 100,000 records. */
private const val WRITTEN_KEY_BITS = 1 shl 22
private val EMPTY_CHAPTER_MEMO = memoColumnAdapter.encode(JsonObject(emptyMap()))

private fun workDraft(key: String, payload: JsonObject) = V4ItemDraft(COMICS, WORK, key, payload)
private fun categoryDraft(key: String, payload: JsonObject) = V4ItemDraft(COMICS, CATEGORY, key, payload)
private fun chapterDraft(key: String, payload: JsonObject) = V4ItemDraft(COMICS, CHAPTER, key, payload)
private fun assignmentDraft(key: String, payload: JsonObject) = V4ItemDraft(COMICS, ASSIGNMENT, key, payload)
private fun historyDraft(key: String, payload: JsonObject) = V4ItemDraft(COMICS, HISTORY, key, payload)
private fun trackingDraft(key: String, payload: JsonObject) = V4ItemDraft(COMICS, TRACKING, key, payload)

private fun comicDraft(type: String, key: String, payload: JsonObject): V4ItemDraft = when (type) {
    WORK -> workDraft(key, payload)
    CATEGORY -> categoryDraft(key, payload)
    CHAPTER -> chapterDraft(key, payload)
    ASSIGNMENT -> assignmentDraft(key, payload)
    HISTORY -> historyDraft(key, payload)
    TRACKING -> trackingDraft(key, payload)
    else -> error("Unsupported comic draft type $type")
}

/** Projects portable comics into the library tables used by the reader and backup restore. */
internal class V4ComicDomainBridge(
    private val handler: DatabaseHandler,
    private val defaultCategoryIdProvider: () -> Int = { -2 },
) : V4DomainBridge {
    private val logger = Logger.withTag("EpigraphSyncV4")
    override suspend fun exportLocalSnapshot(
        serverId: String,
        profileId: String,
        clock: V4HlcClock,
    ): List<V4OutgoingItem> = handler.await(inTransaction = true) {
        exportAndRetract(serverId, profileId, clock, buildComicDrafts(scope = null))
    }

    override suspend fun shelfDrafts(): List<V4ItemDraft> =
        handler.await(inTransaction = true) { buildComicDrafts(scope = null, shelfOnly = true) }.drafts

    override suspend fun recentDrafts(): List<V4ItemDraft> = handler.await(inTransaction = true) {
        val recent = v4_syncQueries.selectV4FavoriteWorksLastReadFirst(RECENT_WORKS).executeAsList().toSet()
        if (recent.isEmpty()) return@await emptyList()
        val workKeys = v4_syncQueries.selectV4ComicWorks(favoritesOnly = 1).executeAsList()
            .filter { it._id in recent }
            .mapTo(mutableSetOf()) { V4PortableUrl.canonicalWorkKey(it.source.toString(), it.url) }
        buildComicDrafts(ComicScope(workKeys = workKeys, categoryKeys = emptySet())).drafts
            .filter { it.entityType == CHAPTER || it.entityType == HISTORY || it.entityType == TRACKING }
    }

    /** One build feeds both the stamped export and the digests, so a pass reads the library once. */
    override suspend fun exportAndDigest(serverId: String, profileId: String, clock: V4HlcClock): V4ExportPass {
        val buildStart = System.nanoTime()
        val (build, outgoing) = handler.await(inTransaction = true) {
            val build = buildComicDrafts(scope = null)
            build to exportAndRetract(serverId, profileId, clock, build)
        }
        val digestStart = System.nanoTime()
        val digests = build.drafts.digested()
        logger.i {
            "v4 comic export: build+stamp ${(digestStart - buildStart) / 1_000_000} ms, " +
                "digest ${(System.nanoTime() - digestStart) / 1_000_000} ms, " +
                "outgoing=${outgoing.size}, digests=${digests.size}"
        }
        return V4ExportPass(outgoing, digests)
    }

    override fun remoteDigest(record: V4WireRecord): String? {
        if (record.domain != COMICS || record.deleted) return null
        return directDigest(record, record.payload as? JsonObject ?: return null)?.digest
    }

    /**
     * Builds the library once with no writes: the digests come from that build, and the commit stamps
     * and retracts the same build under the sync lock. A build that goes stale is discarded by the engine.
     */
    override suspend fun readLocal(serverId: String, profileId: String): V4LocalRead {
        val build = handler.await(inTransaction = true) { buildComicDrafts(scope = null) }
        val digests = build.drafts.digested()
        return V4LocalRead(
            digests = digests,
            commit = { clock ->
                val outgoing = handler.await(inTransaction = true) { exportAndRetract(serverId, profileId, clock, build) }
                V4ExportPass(outgoing, digests)
            },
        )
    }

    /**
     * Reads only the works in [scope]. The build still resolves every favorite work, so retraction judges
     * against the whole library. The commit reads the stored digests of the same scope inside its own
     * transaction, so they are never older than the export, and the engine never loads the whole baseline.
     */
    override suspend fun readLocalScoped(serverId: String, profileId: String, scope: V4LocalScope?): V4LocalRead {
        if (scope == null) return readLocal(serverId, profileId)
        if (scope.comicKeys.isEmpty()) return super.readLocalScoped(serverId, profileId, scope)
        val comicScope = ComicScope(workKeys = scope.comicKeys, categoryKeys = emptySet())
        val build = handler.await(inTransaction = true) { buildComicDrafts(comicScope) }
        val digests = build.drafts.digested()
        return V4LocalRead(
            digests = digests,
            commit = { clock ->
                handler.await(inTransaction = true) {
                    val stored = storedDigests(serverId, profileId, comicScope)
                    val outgoing = exportAndRetract(serverId, profileId, clock, build)
                    V4ExportPass(outgoing, digests, stored)
                }
            },
        )
    }

    /**
     * Stored digest rows (live and tombstoned) under the works and folders of [scope], read by primary
     * key or key range. Each work contributes its work row, its history row, and every key under
     * "workKey|" (chapters, folder assignments, tracking). Other works' rows are never read.
     */
    private fun Database.storedDigests(serverId: String, profileId: String, scope: ComicScope): Map<V4DigestKey, V4StoredDigest> {
        val stored = HashMap<V4DigestKey, V4StoredDigest>()
        fun exact(type: String, key: String) {
            v4_syncQueries.selectV4LocalDigestExact(serverId, profileId, COMICS, type, key).executeAsOneOrNull()
                ?.let { stored[V4DigestKey(COMICS, type, key)] = V4StoredDigest(it.digest, it.deleted != 0L) }
        }
        for (workKey in scope.workKeys) {
            exact(WORK, workKey)
            exact(HISTORY, workKey)
            // "workKey|" <= key < "workKey}": '|' (0x7C) and '}' (0x7D) bracket every key with that prefix.
            for (type in listOf(CHAPTER, ASSIGNMENT, TRACKING)) {
                for (row in v4_syncQueries.selectV4LocalDigestsInKeyRange(
                    serverId = serverId,
                    profileId = profileId,
                    domain = COMICS,
                    entityType = type,
                    fromKey = "$workKey|",
                    toKey = "$workKey}",
                ).executeAsList()) {
                    stored[V4DigestKey(COMICS, type, row.entity_key)] = V4StoredDigest(row.digest, row.deleted != 0L)
                }
            }
        }
        for (categoryKey in scope.categoryKeys) exact(CATEGORY, categoryKey)
        return stored
    }

    private fun Database.exportAndRetract(
        serverId: String,
        profileId: String,
        clock: V4HlcClock,
        build: ComicBuild,
    ): List<V4OutgoingItem> {
        val exported = build.drafts.stamp(clock)
        retractVanishedRelations(
            store = SqlDelightV4SyncStore(this, driver = handler.driver),
            serverId = serverId,
            profileId = profileId,
            clock = clock,
            categoryIds = build.categoryIds,
            assignmentWorks = build.assignmentWorks,
            libraryWorks = build.libraryWorks,
            exportedWorks = exported.filter { it.entityType == WORK }.associate { it.entityKey to it.hlc },
            scopeWorks = build.scopeWorks,
        )
        return exported
    }

    /** Side-effect free: hashes the same drafts the export stamps, without clocks or tombstones. */
    override suspend fun digestSnapshot(serverId: String, profileId: String): List<V4DigestedItem> =
        handler.await(inTransaction = true) { buildComicDrafts(scope = null) }.drafts.digested()

    /**
     * Digests only the works and folders that [records] name. Stored digests under those works that
     * no longer have a live row come back as tombstones, which covers cascades: a remote removal of
     * a work also drops its chapters, folders and tracking from the library.
     */
    override suspend fun digestAffected(
        serverId: String,
        profileId: String,
        records: List<V4WireRecord>,
    ): List<V4DigestedItem> {
        val comics = records.filter { it.domain == COMICS }
        if (comics.isEmpty()) return emptyList()
        return handler.await(inTransaction = true) {
            val scope = affectedScope(serverId, profileId, comics)
            val workCascades = comics.asSequence()
                .filter { it.entityType == WORK }
                .filter { it.deleted || (it.payload as? JsonObject)?.bool("favorite") == false }
                .mapTo(mutableSetOf()) { it.entityKey }
            val categoryKeys = comics.filter { it.entityType == CATEGORY }.mapTo(mutableSetOf()) { it.entityKey }
            val exactKeys = comics.mapTo(mutableSetOf()) {
                V4DigestKey(it.domain, it.entityType, it.entityKey)
            }
            fun isAffected(key: V4DigestKey): Boolean = when {
                key in exactKeys -> true
                categoryKeys.isNotEmpty() && key.entityType == ASSIGNMENT &&
                    scope.workKeys.any { key.entityKey.startsWith("$it|") } -> true
                workCascades.any { key.entityKey == it || key.entityKey.startsWith("$it|") } -> true
                categoryKeys.isNotEmpty() && key.entityType == ASSIGNMENT ->
                    key.entityKey.substringAfterLast('|') in categoryKeys
                else -> false
            }
            val live = buildComicDrafts(scope).drafts
                .filter { isAffected(it.key) }
                .associate { it.key to V4DigestedItem(it.key, V4LocalDigest.of(it), deleted = it.deleted) }
            val storedKeys = if (workCascades.isNotEmpty() || categoryKeys.isNotEmpty()) {
                storedLiveKeys(serverId, profileId, scope).toMutableSet().apply {
                    for (key in exactKeys) {
                        val row = v4_syncQueries.selectV4LocalDigestExact(
                            serverId, profileId, key.domain, key.entityType, key.entityKey,
                        ).executeAsOneOrNull()
                        if (row != null && row.deleted == 0L) add(key)
                    }
                }
            } else {
                exactKeys.mapNotNullTo(mutableSetOf()) { key ->
                    v4_syncQueries.selectV4LocalDigestExact(
                        serverId, profileId, key.domain, key.entityType, key.entityKey,
                    ).executeAsOneOrNull()?.takeIf { it.deleted == 0L }?.let { key }
                }
            }
            // The stored keys cover whole works; only the ones a record can have removed are absent.
            val absent = storedKeys
                .filter { it !in live && isAffected(it) }
                .map { V4DigestedItem(it, digest = "", deleted = true) }
            live.values.toList() + absent
        }
    }

    /** The works and folders a delta can change. Work ids are resolved from the favorites list at build time. */
    private fun Database.affectedScope(serverId: String, profileId: String, records: List<V4WireRecord>): ComicScope {
        val workKeys = mutableSetOf<String>()
        val categoryKeys = mutableSetOf<String>()
        val chapterWorkKeys = mutableSetOf<String>()
        for (record in records) {
            val payload = record.payload as? JsonObject ?: JsonObject(emptyMap())
            when (record.entityType) {
                WORK -> {
                    workKeys += record.entityKey
                    // A removal takes the chapters with it.
                    if (record.deleted || payload.bool("favorite") == false) chapterWorkKeys += record.entityKey
                }
                HISTORY -> chapterWorkKeys += record.entityKey
                CATEGORY -> categoryKeys += record.entityKey
                CHAPTER -> chapterWorkKeys += payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
                ASSIGNMENT, TRACKING -> workKeys += payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
            }
        }
        workKeys += chapterWorkKeys
        if (categoryKeys.isNotEmpty()) {
            // A folder's removal or rename takes its assignments with it. The stored digests still list them.
            for (row in v4_syncQueries.selectV4LocalDigestsByType(serverId, profileId, COMICS, ASSIGNMENT).executeAsList()) {
                if (row.entity_key.substringAfterLast('|') in categoryKeys) {
                    workKeys += row.entity_key.substringBeforeLast('|')
                }
            }
        }
        return ComicScope(workKeys = workKeys, categoryKeys = categoryKeys, chapterWorkKeys = chapterWorkKeys)
    }

    /** Live stored digest keys inside [scope], so the caller can tombstone the ones that no longer build. */
    private fun Database.storedLiveKeys(serverId: String, profileId: String, scope: ComicScope): Set<V4DigestKey> {
        val keys = HashSet<V4DigestKey>()
        fun exact(type: String, key: String) {
            val digest = v4_syncQueries.selectV4LocalDigestExact(serverId, profileId, COMICS, type, key)
                .executeAsOneOrNull()
            if (digest != null && digest.deleted == 0L) keys += V4DigestKey(COMICS, type, key)
        }
        for (workKey in scope.workKeys) {
            exact(WORK, workKey)
            exact(HISTORY, workKey)
            for (type in listOf(CHAPTER, ASSIGNMENT, TRACKING)) {
                for (row in v4_syncQueries.selectV4LocalDigestsInKeyRange(
                    serverId = serverId,
                    profileId = profileId,
                    domain = COMICS,
                    entityType = type,
                    fromKey = "$workKey|",
                    toKey = "$workKey}",
                ).executeAsList()) {
                    if (row.deleted == 0L) keys += V4DigestKey(COMICS, row.entity_type, row.entity_key)
                }
            }
        }
        if (scope.categoryKeys.isNotEmpty()) {
            for (row in v4_syncQueries.selectV4LocalDigestsByType(serverId, profileId, COMICS, CATEGORY).executeAsList()) {
                if (row.entity_key in scope.categoryKeys) keys += V4DigestKey(COMICS, CATEGORY, row.entity_key)
            }
        }
        return keys
    }

    /**
     * [libraryWorks] is always the whole favorites library, and [categoryIds] the whole folder set, so a
     * scoped build can still judge retractions. [scopeWorks] is null for a full build.
     */
    private class ComicBuild(
        val drafts: List<V4ItemDraft>,
        val categoryIds: Map<String, Long>,
        val assignmentWorks: Map<String, Long>,
        val libraryWorks: Map<String, Long>,
        val scopeWorks: Set<String>?,
    )

    /** The part of the library a delta or a local edit names. [workKeys] may include works this device lacks. */
    private class ComicScope(
        val workKeys: Set<String>,
        val categoryKeys: Set<String>,
        /** Works whose chapters and history are read. A record of the work alone does not need them. */
        val chapterWorkKeys: Set<String> = workKeys,
    )

    private fun Database.loadFavoriteChaptersPaged(pageSize: Long = 2_000L): List<Chapters> {
        val result = ArrayList<Chapters>()
        var afterId = Long.MIN_VALUE
        while (true) {
            val page = v4_syncQueries.selectV4FavoriteChaptersPage(afterId = afterId, limit = pageSize).executeAsList()
            if (page.isEmpty()) break
            result.addAll(page)
            if (page.size < pageSize) break
            afterId = page.last()._id
        }
        return result
    }

    /**
     * Pure read of the local comics library, or of the part [scope] names (null = whole library).
     * Stamps no clocks and enqueues nothing. [shelfOnly] leaves out what hangs below the works: chapters,
     * history and trackers.
     */
    private fun Database.buildComicDrafts(scope: ComicScope?, shelfOnly: Boolean = false): ComicBuild {
        val favorites = v4_syncQueries.selectV4ComicWorks(favoritesOnly = 1).executeAsList()
        // The desktop names a folder by its lowercase name, so a rename is a new key there too.
        val workKeys = favorites.associate { it._id to V4PortableUrl.canonicalWorkKey(it.source.toString(), it.url) }
        val works = if (scope == null) favorites else favorites.filter { workKeys.getValue(it._id) in scope.workKeys }
        val workIds = if (scope == null) null else works.map { it._id }
        val chapterWorkIds = if (scope == null) {
            emptyList()
        } else {
            works.filter { workKeys.getValue(it._id) in scope.chapterWorkKeys }.map { it._id }
        }
        val chapterRows = if (shelfOnly) {
            emptyList()
        } else if (workIds == null) {
            loadFavoriteChaptersPaged()
        } else {
            chapterWorkIds.flatMap { v4_syncQueries.selectV4FavoriteChaptersForManga(it).executeAsList() }
        }
        val assignmentRows = if (workIds == null) {
            v4_syncQueries.selectV4FavoriteCategoryAssignments().executeAsList()
        } else {
            workIds.flatMap { v4_syncQueries.selectV4FavoriteCategoryAssignmentsForManga(it).executeAsList() }
        }
        val historyRows = if (shelfOnly) {
            emptyList()
        } else if (workIds == null) {
            v4_syncQueries.selectV4FavoriteHistory().executeAsList()
        } else {
            chapterWorkIds.flatMap { v4_syncQueries.selectV4FavoriteHistoryForManga(it).executeAsList() }
        }
        val trackRows = if (shelfOnly) {
            emptyList()
        } else if (workIds == null) {
            manga_syncQueries.getAll().executeAsList()
        } else {
            workIds.flatMap { manga_syncQueries.getAllByMangaId(it).executeAsList() }
        }
        // Default and Completed are each app's own folders, so neither side exports them.
        val categories = categoriesQueries.findAllComics().executeAsList()
            .filterNot { it._id == 0L || isReservedCategory(it.name) }
        val categoryKeys = categories.associate { it._id to categoryKey(it.name) }
        val assignmentWorks = mutableMapOf<String, Long>()
        val chapterKeys = mutableMapOf<Long, String>()
        val chaptersToWorks = mutableMapOf<Long, String>()

        val drafts = buildList<V4ItemDraft> {
            fun emit(type: String, key: String, payload: JsonObject) {
                add(comicDraft(type, key, payload))
            }

            for (work in works) {
                val syncedMetadata = work.memo
                emit(WORK, workKeys.getValue(work._id), buildJsonObject {
                    put("artist", syncedMetadata.v4SyncedText("artist", work.artist))
                    put("author", syncedMetadata.v4SyncedText("author", work.author))
                    put("chapterFlags", work.chapter_flags)
                    put("dateAdded", work.date_added)
                    put("description", syncedMetadata.v4SyncedText("description", work.description))
                    put("favorite", work.favorite)
                    put("genre", syncedMetadata.v4SyncedText("genre", work.genre))
                    put("initialized", syncedMetadata.v4SyncedBoolean("initialized", work.initialized))
                    put("sourceId", work.source.toString())
                    put("status", syncedMetadata.v4SyncedLong("status", work.status))
                    put("thumbnailUrl", syncedMetadata.v4SyncedText("thumbnailUrl", work.thumbnail_url))
                    put("title", work.title)
                    put("url", work.url)
                    put("viewerFlags", work.viewer)
                })
            }
            for (category in categories.filter { scope == null || categoryKey(it.name) in scope.categoryKeys }) {
                emit(CATEGORY, categoryKeys.getValue(category._id), buildJsonObject {
                    put("flags", category.flags)
                    put("name", category.name)
                    put("order", category.sort)
                })
            }
            // Before the chapters, so a device this library arrives on shows its folders from the start.
            for (assignment in assignmentRows) {
                val workKey = workKeys[assignment.manga_id] ?: continue
                val categoryKey = categoryKeys[assignment.category_id] ?: continue
                assignmentWorks["$workKey|$categoryKey"] = assignment.manga_id
                emit(ASSIGNMENT, "$workKey|$categoryKey", buildJsonObject {
                    put("categoryKey", categoryKey)
                    put("workKey", workKey)
                })
            }
            val portableChapters = linkedMapOf<String, Chapters>()
            val rowKeys = chapterRows.mapParallelBlocking { chapter ->
                workKeys[chapter.manga_id]?.let { V4PortableUrl.canonicalChapterKey(it, chapter.url) }
            }
            for ((index, chapter) in chapterRows.withIndex()) {
                val key = rowKeys[index] ?: continue
                val workKey = workKeys.getValue(chapter.manga_id)
                chapterKeys[chapter._id] = key
                chaptersToWorks[chapter._id] = workKey
                val known = portableChapters[key]
                portableChapters[key] = if (known == null) {
                    chapter
                } else {
                    known.copy(
                        read = known.read || chapter.read,
                        bookmark = known.bookmark || chapter.bookmark,
                        last_page_read = maxOf(known.last_page_read, chapter.last_page_read),
                    )
                }
            }
            val chapterDrafts = portableChapters.entries.toList().mapParallelBlocking { (key, chapter) ->
                val workKey = workKeys.getValue(chapter.manga_id)
                workKey to chapterDraft(key, buildJsonObject {
                    put("chapterNumber", chapter.chapter_number)
                    put("dateFetch", chapter.date_fetch)
                    put("dateUpload", chapter.date_upload)
                    put("isBookmarked", chapter.bookmark)
                    put("isRead", chapter.read)
                    put("lastPageRead", chapter.last_page_read)
                    put("name", chapter.name)
                    put("scanlator", chapter.scanlator)
                    put("sourceOrder", chapter.source_order)
                    put("url", chapter.url)
                    put("workKey", workKey)
                })
            }.groupBy({ checkNotNull(it).first }, { checkNotNull(it).second })
            val latestByWork = historyRows
                .filter { it.history_chapter_id in chaptersToWorks }
                .sortedWith(compareByDescending<tachiyomi.data.History> { it.history_last_read }.thenByDescending { it.history_id })
                .distinctBy { chaptersToWorks[it.history_chapter_id] }
                .associateBy { chaptersToWorks.getValue(it.history_chapter_id) }
            val tracksByWork = trackRows.groupBy { workKeys[it.manga_id] }
            // Work by work, the ones read last at the front: wherever a batch of these is cut, what went before
            // is made of whole works, and the ones most likely to be opened first are ready first.
            for (workKey in latestByWork.keys + works.map { workKeys.getValue(it._id) }) {
                addAll(chapterDrafts[workKey].orEmpty())
                latestByWork[workKey]?.let { history ->
                    emit(HISTORY, workKey, buildJsonObject {
                        put("chapterKey", chapterKeys.getValue(history.history_chapter_id))
                        put("lastReadAtMs", history.history_last_read)
                        put("workKey", workKey)
                    })
                }
                for (track in tracksByWork[workKey].orEmpty()) {
                    emit(TRACKING, "$workKey|${track.sync_id}", buildJsonObject {
                        put("finishDate", track.finish_date)
                        put("lastChapterRead", track.last_chapter_read)
                        put("libraryId", track.library_id)
                        put("remoteId", track.remote_id)
                        put("remoteUrl", track.remote_url)
                        put("score", track.score)
                        put("startDate", track.start_date)
                        put("status", track.status)
                        put("title", track.title)
                        put("totalChapters", track.total_chapters)
                        put("trackerId", track.sync_id)
                        put("workKey", workKey)
                    })
                }
            }
        }
        return ComicBuild(
            drafts = drafts,
            categoryIds = categoryKeys.entries.associate { (id, key) -> key to id },
            assignmentWorks = assignmentWorks,
            libraryWorks = workKeys.entries.associate { (id, key) -> key to id },
            scopeWorks = scope?.workKeys,
        )
    }

    /**
     * Sends a tombstone for each work, folder and folder assignment this device synced before
     * but no longer has, which is how a removal from the library, a folder delete, a rename or
     * a removal from a folder reaches the Core. Only rows this device projected or exported
     * count, so a record it never held stays alone. The tombstones go through the outbox, which
     * keeps them until the Core accepts them.
     *
     * With [scopeWorks] (a scoped pass), only works in that set and their folder assignments are judged.
     * Folders are never judged by a scoped pass, because a scoped build does not see every assignment.
     */
    private fun Database.retractVanishedRelations(
        store: SqlDelightV4SyncStore,
        serverId: String,
        profileId: String,
        clock: V4HlcClock,
        categoryIds: Map<String, Long>,
        assignmentWorks: Map<String, Long>,
        libraryWorks: Map<String, Long>,
        exportedWorks: Map<String, V4Hlc>,
        scopeWorks: Set<String>?,
    ) {
        // A scoped pass reads only its works' rows: their work row and folder assignments. Folders are never
        // judged by a scoped pass, so their rows are not read either.
        val all = if (scopeWorks == null) {
            v4_syncQueries.selectV4DomainEntityMap(serverId, profileId, COMICS).executeAsList()
                .filter { it.entity_type == WORK || it.entity_type == CATEGORY || it.entity_type == ASSIGNMENT }
        } else {
            scopeWorks.flatMap { workKey ->
                val work = v4_syncQueries.selectV4EntityMapByKey(serverId, profileId, WORK, workKey).executeAsOneOrNull()
                val assignments = v4_syncQueries.selectV4EntityMapInKeyRange(
                    serverId = serverId,
                    profileId = profileId,
                    domain = COMICS,
                    entityType = ASSIGNMENT,
                    fromKey = "$workKey|",
                    toKey = "$workKey}",
                ).executeAsList()
                listOfNotNull(work) + assignments
            }
        }
        // A row under a key shared by a whole source predates the fragment keys and names no work.
        val rows = all.filter {
            it.deleted == 0L &&
                V4PortableUrl.keyIdentity(COMICS, it.entity_type, it.entity_key) != V4KeyIdentity.COLLAPSED
        }
        val known = rows.associateBy { it.entity_type to it.entity_key }
        val retracted = all.filter { it.deleted != 0L }.mapTo(mutableSetOf()) { it.entity_type to it.entity_key }
        val entityMapUpserts = linkedMapOf<Pair<String, String>, V4EntityMapUpsert>()
        // Remember what this device exported. The zero clock never outranks a remote record.
        fun remember(type: String, key: String, localId: Long) {
            val current = known[type to key]
            if (current?.local_id == localId.toString() || type == WORK && current != null) return
            // A work added back after its removal synced must outrank that removal's echo,
            // which would otherwise take it out of the library again.
            val hlc = if (type == WORK && (type to key) in retracted) exportedWorks[key] ?: EXPORTED else EXPORTED
            entityMapUpserts[type to key] = V4EntityMapUpsert(
                domain = COMICS,
                entityType = type,
                entityKey = key,
                localId = localId.toString(),
                hlc = hlc,
                deleted = false,
            )
        }
        libraryWorks.forEach { (key, id) -> if (scopeWorks == null || key in scopeWorks) remember(WORK, key, id) }
        if (scopeWorks == null) categoryIds.forEach { (key, id) -> remember(CATEGORY, key, id) }
        assignmentWorks.forEach { (key, work) -> remember(ASSIGNMENT, key, work) }

        for (row in rows) {
            val key = row.entity_key
            if (row.local_id == null) continue
            if (scopeWorks != null) {
                val inScope = when (row.entity_type) {
                    WORK -> key in scopeWorks
                    ASSIGNMENT -> key.substringBeforeLast('|') in scopeWorks
                    else -> false
                }
                if (!inScope) continue
            }
            val retract = when (row.entity_type) {
                // The desktop takes the work out of its library, whichever of its folders holds it.
                WORK -> key !in libraryWorks
                CATEGORY -> key !in categoryIds && !isReservedCategory(key)
                else -> {
                    val workKey = key.substringBeforeLast('|')
                    val folder = key.substringAfterLast('|')
                    // A work that left the library keeps its folders until that removal syncs.
                    key !in assignmentWorks && !isReservedCategory(folder) &&
                        (workKey in libraryWorks || folder !in categoryIds)
                }
            }
            if (!retract) continue
            val hlc = clock.next()
            // The desktop finds the folder to delete by this name.
            val payload = if (row.entity_type == CATEGORY) buildJsonObject { put("name", key) } else JsonObject(emptyMap())
            store.enqueueOutbox(serverId, profileId, COMICS, row.entity_type, key, deleted = true, hlc = hlc, payload = payload)
            entityMapUpserts[row.entity_type to key] = V4EntityMapUpsert(
                domain = COMICS,
                entityType = row.entity_type,
                entityKey = key,
                localId = row.local_id,
                hlc = hlc,
                deleted = true,
            )
        }
        store.upsertEntityMaps(serverId, profileId, entityMapUpserts.values.toList())
    }

    override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) {
        remoteApplySession(serverId, profileId).apply(records)
    }

    override fun remoteApplySession(serverId: String, profileId: String): V4RemoteApplySession =
        object : V4RemoteApplySession {
            private var projection: Projection? = null

            override suspend fun directDigestCandidates(records: List<V4WireRecord>): Set<V4DigestKey> {
                if (records.none { it.domain == COMICS }) return emptySet()
                return handler.await(inTransaction = true) {
                    val active = projection ?: Projection(
                        this,
                        serverId,
                        profileId,
                        handler.driver,
                        defaultCategoryId = defaultCategoryIdProvider(),
                    ).also { projection = it }
                    active.directDigestCandidates(records)
                }
            }

            override suspend fun apply(records: List<V4WireRecord>): List<V4DigestedItem> = coroutineScope {
                if (records.none { it.domain == COMICS }) return@coroutineScope emptyList()
                // These follow from the records alone, so they are hashed while the page is written.
                val planned = projection?.plannedDirectDigests(records).orEmpty()
                val digesting = async(Dispatchers.Default) {
                    planned.mapParallel { directDigest(it, it.payload as? JsonObject ?: JsonObject(emptyMap())) }
                }
                val direct = handler.await(inTransaction = true) {
                    val active = projection ?: Projection(
                        this,
                        serverId,
                        profileId,
                        handler.driver,
                        defaultCategoryId = defaultCategoryIdProvider(),
                    ).also { projection = it }
                    active.applyPage(records)
                }
                val written = direct.mapTo(HashSet(direct.size)) { V4DigestKey(it.domain, it.entityType, it.entityKey) }
                digesting.await().filterNotNull().filter { it.key in written }
            }
        }

    private class Projection(
        private val database: Database,
        private val serverId: String,
        private val profileId: String,
        private val driver: SqlDriver,
        private val defaultCategoryId: Int,
    ) {
        private val store = SqlDelightV4SyncStore(database, driver = driver)
        private val bindings = mutableMapOf<Pair<String, String>, Binding?>()
        private val priorDigestKeys = mutableSetOf<V4DigestKey>()
        private val workBindings = mutableMapOf<String, Binding?>()
        private val categoryBindings = mutableMapOf<String, Binding?>()
        private var preparedRecords: List<V4WireRecord>? = null
        private var preparedDirectDigestCandidates = emptySet<V4DigestKey>()

        /**
         * Key hashes this session wrote, kept while the profile had no comics rows when it began. Any other
         * key is then known to be new without asking the database, which a first sync would do for every key.
         */
        private val writtenKeys: BitSet? by lazy {
            BitSet(WRITTEN_KEY_BITS).takeUnless {
                database.v4_syncQueries.hasV4ComicRows(serverId, profileId).executeAsOne()
            }
        }

        private fun writtenKeyBit(type: String, key: String) = (31 * type.hashCode() + key.hashCode()) and (WRITTEN_KEY_BITS - 1)

        private fun mayBeStored(type: String, key: String): Boolean = writtenKeys?.get(writtenKeyBit(type, key)) ?: true

        /** The records of a page prepared by [directDigestCandidates] whose digest follows from the record alone. */
        fun plannedDirectDigests(records: List<V4WireRecord>): List<V4WireRecord> =
            if (preparedRecords !== records) {
                emptyList()
            } else {
                records.filter { V4DigestKey(it.domain, it.entityType, it.entityKey) in preparedDirectDigestCandidates }
            }

        private fun binding(type: String, key: String): Binding? {
            val identity = type to key
            if (bindings.containsKey(identity)) return bindings[identity]
            val persistent = persistentBindings(type)
            if (persistent != null && persistent.containsKey(key)) {
                return persistent[key].also { bindings[identity] = it }
            }
            val loaded = database.v4_syncQueries.selectV4EntityMapByKey(serverId, profileId, type, key)
                .executeAsOneOrNull()?.toBinding()
            bindings[identity] = loaded
            persistent?.set(key, loaded)
            return loaded
        }

        private fun persistentBindings(type: String): MutableMap<String, Binding?>? = when (type) {
            WORK -> workBindings
            CATEGORY -> categoryBindings
            else -> null
        }

        private fun cacheBinding(type: String, key: String, binding: Binding?) {
            bindings[type to key] = binding
            persistentBindings(type)?.set(key, binding)
        }
        /** Works of the library, filled with [works] and kept current by [applyWork]. */
        private val favoriteWorkIds = mutableSetOf<Long>()
        /** Works the current page takes out of the library. */
        private var leavingWorkKeys = emptySet<String>()
        private val works by lazy {
            database.v4_syncQueries.selectV4ComicWorks(favoritesOnly = 0).executeAsList()
                .onEach { if (it.favorite) favoriteWorkIds += it._id }
                .sortedWith(compareBy({ it.favorite }, { it._id }))
                .associateTo(mutableMapOf()) { V4PortableUrl.canonicalWorkKey(it.source.toString(), it.url) to it._id }
        }
        private val categories by lazy {
            database.categoriesQueries.findAllComics().executeAsList()
                .filterNot { it._id == 0L || isReservedCategory(it.name) }
                .associateTo(mutableMapOf()) { categoryKey(it.name) to it._id }
        }
        private val chaptersByWork = mutableMapOf<Long, MutableMap<String, Long>>()
        private val worksWithoutDbChapters = mutableSetOf<Long>()
        private val freshlyInsertedFavoriteWorkIds = mutableSetOf<Long>()
        private val newlyFavoriteWorks = mutableMapOf<String, Long>()
        private val pendingChapterInserts = mutableListOf<PendingChapterInsert>()
        private val pendingChapterKeys = mutableSetOf<String>()
        private val pendingChapterUrls = mutableSetOf<Pair<String, String>>()
        private val pendingEntityMapUpserts = linkedMapOf<Pair<String, String>, V4EntityMapUpsert>()

        private data class PendingChapterInsert(
            val record: V4WireRecord,
            val payload: JsonObject,
            val workId: Long,
            val workKey: String,
            val url: String,
            val id: Long,
        )

        /** Id the next queued chapter takes. Unknown after any other write to the table. */
        private var nextChapterId: Long? = null

        private fun prepareBindings(records: List<V4WireRecord>) {
            bindings.clear()
            priorDigestKeys.clear()
            val comics = records.filter { it.domain == COMICS }
            for (type in comics.asSequence().map { it.entityType }.distinct()) {
                val (known, absent) = comics.asSequence().filter { it.entityType == type }.map { it.entityKey }.distinct()
                    .partition { mayBeStored(type, it) }
                // A null entry records a known-absent key for this page.
                for (key in absent) bindings[type to key] = null
                for (batch in known.chunked(400)) {
                    val pendingKeys = ArrayList<String>(batch.size)
                    val persistent = persistentBindings(type)
                    for (key in batch) {
                        if (persistent != null && persistent.containsKey(key)) {
                            bindings[type to key] = persistent[key]
                        } else {
                            bindings[type to key] = null
                            pendingKeys += key
                        }
                    }
                    if (pendingKeys.isNotEmpty()) {
                        database.v4_syncQueries.selectV4EntityMapByKeys(
                            serverId = serverId,
                            profileId = profileId,
                            entityType = type,
                            entityKeys = pendingKeys,
                        ).executeAsList().forEach { row ->
                            cacheBinding(type, row.entity_key, row.toBinding())
                        }
                    }
                    database.v4_syncQueries.selectV4LocalDigestsForKeys(
                        serverId = serverId,
                        profileId = profileId,
                        domain = COMICS,
                        entityType = type,
                        entityKeys = batch,
                    ).executeAsList().forEach { row ->
                        priorDigestKeys += V4DigestKey(COMICS, type, row.entity_key)
                    }
                }
            }
        }

        fun directDigestCandidates(records: List<V4WireRecord>): Set<V4DigestKey> {
            if (preparedRecords === records) return preparedDirectDigestCandidates
            prepareBindings(records)
            val comics = records.filter { it.domain == COMICS }
            leavingWorkKeys = comics.filter {
                it.entityType == WORK && (it.deleted || (it.payload as? JsonObject)?.bool("favorite") == false)
            }.mapTo(mutableSetOf()) { it.entityKey }
            val plannedFreshWorkKeys = comics.asSequence()
                .filter { it.entityType == WORK && !it.deleted }
                .filter { record ->
                    val payload = record.payload as? JsonObject ?: JsonObject(emptyMap())
                    binding(WORK, record.entityKey) == null && hasNoPriorDigest(record) &&
                        payload.bool("favorite") != false && works[record.entityKey] == null
                }
                .mapTo(mutableSetOf()) { it.entityKey }
            val plannedCategories = comics.asSequence()
                .filter { it.entityType == CATEGORY && !it.deleted }
                .filter { record ->
                    val payload = record.payload as? JsonObject ?: JsonObject(emptyMap())
                    binding(CATEGORY, record.entityKey) == null && hasNoPriorDigest(record) &&
                        !isReservedCategory(record.entityKey) && categories[record.entityKey] == null &&
                        payload.text("name")?.let(::isReservedCategory) != true
                }
                .mapTo(mutableSetOf()) { it.entityKey }
            val chapterKeys = comics.asSequence().filter { it.entityType == CHAPTER && !it.deleted }
                .mapTo(mutableSetOf()) { it.entityKey }
            val duplicateKeys = comics.asSequence()
                .groupingBy { V4DigestKey(it.domain, it.entityType, it.entityKey) }
                .eachCount()
                .filterValues { it > 1 }
                .keys
            val candidates = comics.filter { record ->
                val payload = record.payload as? JsonObject ?: JsonObject(emptyMap())
                V4DigestKey(record.domain, record.entityType, record.entityKey) !in duplicateKeys &&
                    binding(record.entityType, record.entityKey) == null && hasNoPriorDigest(record) &&
                    canDigestDirectly(record, payload, plannedFreshWorkKeys, plannedCategories, chapterKeys)
            }.mapTo(mutableSetOf()) { V4DigestKey(it.domain, it.entityType, it.entityKey) }
            preparedRecords = records
            preparedDirectDigestCandidates = candidates
            return preparedDirectDigestCandidates
        }

        /** Applies one page and returns the records whose digest follows from the record alone. */
        fun applyPage(records: List<V4WireRecord>): List<V4WireRecord> {
            val comics = records.filter { it.domain == COMICS }
            if (preparedRecords !== records) {
                prepareBindings(records)
                preparedRecords = records
                preparedDirectDigestCandidates = emptySet()
            }
            val directDigests = ArrayList<V4WireRecord>()
            nextChapterId = null
            try {
                // Materialize dependencies before applying their relations. Within a type the
                // server order matters, including when a merge keeps the same outer HLC.
                for (record in comics.sortedWith(compareBy({ dependencyOrder(it.entityType) }, { it.serverSeq }))) {
                    val duplicatePendingChapter = if (record.entityType == CHAPTER) {
                        val payload = record.payload as? JsonObject ?: JsonObject(emptyMap())
                        val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
                        val url = chapterUrl(record)
                        record.entityKey in pendingChapterKeys ||
                            (url != null && (workKey to url) in pendingChapterUrls)
                    } else {
                        false
                    }
                    if (record.entityType != CHAPTER || duplicatePendingChapter) {
                        flushPendingChapterInserts()
                    }
                    if (record.entityType == CHAPTER) {
                        val pending = freshChapterInsert(record)
                        if (pending != null) {
                            pendingChapterInserts += pending
                            pendingChapterKeys += pending.record.entityKey
                            pendingChapterUrls += pending.workKey to pending.url
                            cacheBinding(CHAPTER, record.entityKey, Binding(pending.id, record.hlc, deleted = false))
                            queueEntityMap(record, pending.id)
                            val key = V4DigestKey(record.domain, record.entityType, record.entityKey)
                            if (key in preparedDirectDigestCandidates) directDigests += record
                            continue
                        }
                        flushPendingChapterInserts()
                    }
                    if (apply(record)) directDigests += record
                }
                flushPendingChapterInserts()
                flushEntityMapUpserts()
                applyDefaultCategories(comics)
            } finally {
                // A fresh work may span snapshot pages. Once its first chapter is committed,
                // later lookups must consult SQLite instead of treating it as chapterless.
                worksWithoutDbChapters.removeAll(chaptersByWork.filterValues { it.isNotEmpty() }.keys)
                newlyFavoriteWorks.clear()
                bindings.clear()
                priorDigestKeys.clear()
                chaptersByWork.clear()
                pendingChapterInserts.clear()
                pendingChapterKeys.clear()
                pendingChapterUrls.clear()
                pendingEntityMapUpserts.clear()
                preparedRecords = null
                preparedDirectDigestCandidates = emptySet()
            }
            return directDigests
        }

        /** Returns whether the digest of the applied record follows from the record alone. */
        private fun apply(record: V4WireRecord): Boolean {
            val previous = binding(record.entityType, record.entityKey)
            if (previous != null && record.hlc < previous.hlc) return false
            val payload = record.payload as? JsonObject ?: JsonObject(emptyMap())
            val directKey = V4DigestKey(record.domain, record.entityType, record.entityKey)
            val direct = previous == null && !record.deleted && hasNoPriorDigest(record) &&
                if (preparedRecords != null) directKey in preparedDirectDigestCandidates else canDigestDirectly(record, payload)
            val localId = when (record.entityType) {
                WORK -> applyWork(record, payload, previous?.localId, wasBound = previous != null && !previous.deleted)
                CATEGORY -> applyCategory(record, payload)
                CHAPTER -> applyChapter(record, payload, previous?.localId)
                ASSIGNMENT -> applyAssignment(record, payload)
                HISTORY -> applyHistory(record, payload, previous?.localId)
                TRACKING -> applyTracking(record, payload)
                else -> error("Unsupported V4 comics record type ${record.entityType}")
            } ?: previous?.localId
            queueEntityMap(record, localId)
            cacheBinding(record.entityType, record.entityKey, Binding(localId, record.hlc, record.deleted))
            return direct
        }

        private fun queueEntityMap(record: V4WireRecord, localId: Long?) {
            writtenKeys?.set(writtenKeyBit(record.entityType, record.entityKey))
            pendingEntityMapUpserts[record.entityType to record.entityKey] = V4EntityMapUpsert(
                domain = record.domain,
                entityType = record.entityType,
                entityKey = record.entityKey,
                localId = localId?.toString(),
                hlc = record.hlc,
                deleted = record.deleted,
            )
        }

        private fun flushEntityMapUpserts() {
            if (pendingEntityMapUpserts.isEmpty()) return
            store.upsertEntityMaps(serverId, profileId, pendingEntityMapUpserts.values.toList())
            pendingEntityMapUpserts.clear()
        }

        private fun chapterUrl(record: V4WireRecord): String? {
            val payload = record.payload as? JsonObject ?: return null
            return payload.text("url") ?: payload.text("chapterUrl")
        }

        private fun freshChapterInsert(record: V4WireRecord): PendingChapterInsert? {
            if (record.deleted || binding(CHAPTER, record.entityKey) != null) return null
            val payload = record.payload as? JsonObject ?: JsonObject(emptyMap())
            val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
            val workId = workIdFor(workKey)
            if (workId == null) return null
            val url = payload.text("url") ?: payload.text("chapterUrl") ?: return null
            require(V4PortableUrl.canonicalChapterKey(workKey, url) == record.entityKey)
            if (chaptersFor(workId, workKey)[record.entityKey] != null) return null
            val id = nextChapterId ?: (database.v4_syncQueries.selectV4MaxChapterId().executeAsOne() + 1L)
            nextChapterId = id + 1L
            return PendingChapterInsert(record, payload, workId, workKey, url, id)
        }

        private fun workIdFor(workKey: String): Long? = workId(workKey)

        private fun flushPendingChapterInserts() {
            nextChapterId = null
            if (pendingChapterInserts.isEmpty()) return
            pendingChapterInserts.asSequence().chunked(CHAPTER_INSERT_ROWS).forEach { chunk ->
                val sql = buildString {
                    append("INSERT INTO chapters(")
                    append("pages_left, memo, _id, manga_id, url, name, scanlator, read, bookmark, last_page_read, ")
                    append("chapter_number, source_order, date_fetch, date_upload) VALUES ")
                    appendRows(chunk.size, shared = 2, columns = CHAPTER_INSERT_COLUMNS)
                }
                driver.execute(null, sql, 2 + chunk.size * CHAPTER_INSERT_COLUMNS) {
                    bindLong(0, 0L)
                    bindBytes(1, EMPTY_CHAPTER_MEMO)
                    chunk.forEachIndexed { index, pending ->
                        val payload = pending.payload
                        val at = 2 + index * CHAPTER_INSERT_COLUMNS
                        bindLong(at, pending.id)
                        bindLong(at + 1, pending.workId)
                        bindString(at + 2, pending.url)
                        bindString(at + 3, payload.text("name") ?: pending.url)
                        bindString(at + 4, payload.text("scanlator"))
                        bindLong(at + 5, if (payload.bool("isRead") == true) 1L else 0L)
                        bindLong(at + 6, if (payload.bool("isBookmarked") == true) 1L else 0L)
                        bindLong(at + 7, payload.long("lastPageRead") ?: 0L)
                        bindDouble(at + 8, payload.number("chapterNumber") ?: -1.0)
                        bindLong(at + 9, payload.long("sourceOrder") ?: 0L)
                        bindLong(at + 10, payload.long("dateFetch") ?: 0L)
                        bindLong(at + 11, payload.long("dateUpload") ?: 0L)
                    }
                }
                chunk.forEach { chaptersFor(it.workId, it.workKey)[it.record.entityKey] = it.id }
            }
            driver.notifyListeners("chapters")
            pendingChapterInserts.clear()
            pendingChapterKeys.clear()
            pendingChapterUrls.clear()
        }

        private fun hasNoPriorDigest(record: V4WireRecord): Boolean =
            V4DigestKey(record.domain, record.entityType, record.entityKey) !in priorDigestKeys

        /** A chapter this device lacks is stored exactly as it came, so its digest follows from the record. */
        private fun isNewChapterOfLibraryWork(workKey: String, chapterKey: String): Boolean {
            val id = workId(workKey) ?: return false
            return id in favoriteWorkIds && workKey !in leavingWorkKeys && chaptersFor(id, workKey)[chapterKey] == null
        }

        private fun canDigestDirectly(
            record: V4WireRecord,
            payload: JsonObject,
            plannedFreshWorkKeys: Set<String> = emptySet(),
            plannedCategoryKeys: Set<String> = emptySet(),
            plannedChapterKeys: Set<String> = emptySet(),
        ): Boolean = when (record.entityType) {
            WORK -> payload.bool("favorite") != false && works[record.entityKey] == null
            CATEGORY -> !isReservedCategory(record.entityKey) &&
                payload.text("name")?.let(::isReservedCategory) != true && categories[record.entityKey] == null
            CHAPTER -> {
                val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
                workKey in plannedFreshWorkKeys || workId(workKey) in freshlyInsertedFavoriteWorkIds ||
                    isNewChapterOfLibraryWork(workKey, record.entityKey)
            }
            ASSIGNMENT -> {
                val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
                val categoryKey = payload.text("categoryKey") ?: record.entityKey.substringAfterLast('|')
                (workKey in plannedFreshWorkKeys || workId(workKey) in freshlyInsertedFavoriteWorkIds) &&
                    !isReservedCategory(categoryKey) &&
                    (categoryKey in plannedCategoryKeys || categories[categoryKey] != null)
            }
            HISTORY -> {
                val chapterKey = payload.text("chapterKey")
                (record.entityKey in plannedFreshWorkKeys || workId(record.entityKey) in freshlyInsertedFavoriteWorkIds) &&
                    chapterKey != null && (chapterKey in plannedChapterKeys || binding(CHAPTER, chapterKey)?.deleted == false)
            }
            TRACKING -> {
                val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
                workKey in plannedFreshWorkKeys || workId(workKey) in freshlyInsertedFavoriteWorkIds
            }
            else -> false
        }

        private fun applyWork(record: V4WireRecord, payload: JsonObject, bound: Long?, wasBound: Boolean): Long? {
            val key = record.entityKey
            val current = bound?.let { database.mangasQueries.findById(it).executeAsOneOrNull()?._id } ?: works[key]
            val query = database.mangasQueries
            if (record.deleted) {
                if (wasBound) current?.let(query::markNotFavorite)
                current?.let(freshlyInsertedFavoriteWorkIds::remove)
                current?.let(favoriteWorkIds::remove)
                return current
            }
            val url = payload.text("url") ?: payload.text("workUrl")
            val source = payload.long("sourceId")
            if (url != null && source != null) {
                require(source != 0L && V4PortableUrl.canonicalWorkKey(source.toString(), url) == key)
            }
            if (current == null) {
                require(!url.isNullOrBlank() && source != null) { "Comics work is missing source or URL" }
                query.insert(
                    source = source, url = url, title = payload.text("title") ?: url,
                    artist = payload.text("artist"), author = payload.text("author"), description = payload.text("description"),
                    genre = payload.text("genre"), status = payload.long("status") ?: 0L,
                    thumbnailUrl = payload.text("thumbnailUrl"), favorite = payload.bool("favorite") ?: true,
                    lastUpdate = null, initialized = payload.bool("initialized") ?: false,
                    viewer = payload.long("viewerFlags") ?: 0L, hideTitle = false, chapterFlags = payload.long("chapterFlags") ?: 0L,
                    dateAdded = payload.long("dateAdded"), filteredScanlators = null, updateStrategy = 0,
                    coverLastModified = 0, nextUpdate = 0, fetchInterval = 0, memo = JsonObject(emptyMap()),
                )
                return query.selectLastInsertedRowId().executeAsOne().also {
                    works[key] = it
                    worksWithoutDbChapters += it
                    if (payload.bool("favorite") != false) {
                        freshlyInsertedFavoriteWorkIds += it
                        favoriteWorkIds += it
                        newlyFavoriteWorks[key] = it
                    }
                }
            }
            val priorMemo = query.findById(current).executeAsOneOrNull()?.memo
            query.update(
                memo = priorMemo?.withoutV4HydrationBaseline()?.takeIf { it != priorMemo }?.let(memoColumnAdapter::encode),
                mangaId = current, source = null, url = null,
                artist = payload.text("artist"), author = payload.text("author"), description = payload.text("description"),
                genre = payload.text("genre"), title = payload.text("title"), status = payload.long("status"),
                thumbnailUrl = payload.text("thumbnailUrl"), favorite = payload.bool("favorite"),
                lastUpdate = null, initialized = payload.bool("initialized"),
                viewer = payload.long("viewerFlags"), hideTitle = null, chapterFlags = payload.long("chapterFlags"),
                dateAdded = payload.long("dateAdded"), filteredScanlators = null, updateStrategy = null,
                coverLastModified = null, nextUpdate = null, fetchInterval = null,
            )
            when (payload.bool("favorite")) {
                false -> {
                    freshlyInsertedFavoriteWorkIds.remove(current)
                    favoriteWorkIds.remove(current)
                }
                true -> {
                    favoriteWorkIds += current
                    if (current in worksWithoutDbChapters) freshlyInsertedFavoriteWorkIds += current
                }
                null -> Unit
            }
            return current
        }

        fun applyDefaultCategories(records: List<V4WireRecord>) {
            val categoryId = defaultCategoryId.takeIf { it > 0 }?.toLong() ?: return
            val category = database.categoriesQueries.findAllComics().executeAsList()
                .firstOrNull { it._id == categoryId && !isReservedCategory(it.name) } ?: return
            val deletedAssignmentWorks = records.asSequence()
                .filter { it.entityType == ASSIGNMENT && it.deleted }
                .map { (it.payload as? JsonObject)?.text("workKey") ?: it.entityKey.substringBeforeLast('|') }
                .toSet()
            for ((workKey, workId) in newlyFavoriteWorks) {
                if (workKey in deletedAssignmentWorks) continue
                if (database.categoriesQueries.findAllByMangaId(workId).executeAsList().isEmpty()) {
                    database.aethon_syncQueries.insertMangaCategoryAssignment(workId, category._id)
                }
            }
        }

        private fun applyCategory(record: V4WireRecord, payload: JsonObject): Long? {
            val key = record.entityKey
            if (isReservedCategory(key) || payload.text("name")?.let(::isReservedCategory) == true) {
                return null
            }
            // A folder's key is its name, so the bound row can be a folder renamed since then.
            // Deleting through it would remove the renamed folder when the old key's tombstone
            // comes back from the Core.
            val current = categories[key]
            val query = database.categoriesQueries
            if (record.deleted) {
                current?.let(query::delete)
                categories.values.removeAll { it == current }
                return null
            }
            val name = payload.text("name")
            if (current == null) {
                require(!name.isNullOrBlank()) { "Comics category is missing its name" }
                query.insert(name, payload.long("order") ?: 0, payload.long("flags") ?: 0, "")
                return query.selectLastInsertedRowId().executeAsOne().also { categories[key] = it }
            }
            query.update(name, payload.long("order"), payload.long("flags"), null, current)
            categories[key] = current
            return current
        }

        private fun applyChapter(record: V4WireRecord, payload: JsonObject, bound: Long?): Long? {
            val key = record.entityKey
            val workKey = payload.text("workKey") ?: key.substringBeforeLast('|')
            val workId = workId(workKey)
            if (workId == null && (record.deleted || workWasDeleted(workKey))) return null
            checkNotNull(workId) { "Comics chapter is missing its work" }
            val query = database.chaptersQueries
            // An existing binding is safe only while its chapter belongs to this work.
            val boundChapter = bound?.let {
                query.getChaptersById(it).executeAsOneOrNull()?.takeIf { it.manga_id == workId }
            }
            val current = boundChapter?._id ?: chaptersFor(workId, workKey)[key]
            // A tombstone says nothing about what was read here. Marking a chapter unread arrives as a live record.
            if (record.deleted) return current
            val url = payload.text("url") ?: payload.text("chapterUrl")
            if (url != null) require(V4PortableUrl.canonicalChapterKey(workKey, url) == key)
            if (current != null) {
                updateChapter(current, payload)
                return current
            }
            require(!url.isNullOrBlank()) { "Comics chapter is missing its URL" }
            query.insert(
                mangaId = workId, url = url, name = payload.text("name") ?: url,
                scanlator = payload.text("scanlator"), read = payload.bool("isRead") ?: false,
                bookmark = payload.bool("isBookmarked") ?: false, lastPageRead = payload.long("lastPageRead") ?: 0L,
                pagesLeft = 0L, chapterNumber = payload.number("chapterNumber") ?: -1.0,
                sourceOrder = payload.long("sourceOrder") ?: 0L, dateFetch = payload.long("dateFetch") ?: 0L,
                dateUpload = payload.long("dateUpload") ?: 0L, memo = JsonObject(emptyMap()),
            )
            return query.selectLastInsertedRowId().executeAsOne().also { chaptersFor(workId, workKey)[key] = it }
        }

        private fun updateChapter(id: Long, payload: JsonObject) {
            database.chaptersQueries.update(
                chapterId = id, mangaId = null, url = null, name = payload.text("name"), scanlator = payload.text("scanlator"),
                read = payload.bool("isRead"), bookmark = payload.bool("isBookmarked"),
                lastPageRead = payload.long("lastPageRead"), pagesLeft = null,
                chapterNumber = payload.number("chapterNumber"), sourceOrder = payload.long("sourceOrder"),
                dateFetch = payload.long("dateFetch"), dateUpload = payload.long("dateUpload"), memo = null,
            )
        }

        private fun applyAssignment(record: V4WireRecord, payload: JsonObject): Long? {
            val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
            val categoryKey = payload.text("categoryKey") ?: record.entityKey.substringAfterLast('|')
            val work = workId(workKey)
            if (isReservedCategory(categoryKey)) return work
            val categoryBinding = binding(CATEGORY, categoryKey)
            // Deleting the category removes its rows from mangas_categories. A snapshot
            // can still contain an assignment created before the category was deleted.
            if (categoryBinding?.deleted == true) return work
            if (work == null && workWasDeleted(workKey)) return null
            val category = categories[categoryKey]
            if (record.deleted) {
                if (work != null && category != null) {
                    database.aethon_syncQueries.deleteMangaCategoryAssignment(work, category)
                }
            } else {
                checkNotNull(work) { "Comics category assignment is missing its work" }
                checkNotNull(category) { "Comics category assignment is missing its category" }
                database.aethon_syncQueries.insertMangaCategoryAssignment(work, category)
            }
            return work
        }

        private fun applyHistory(record: V4WireRecord, payload: JsonObject, bound: Long?): Long? {
            val chapterKey = payload.text("chapterKey")
            val chapter = chapterKey?.let { key ->
                binding(CHAPTER, key)?.localId
                    ?: workId(record.entityKey)?.let { chaptersFor(it, record.entityKey)[key] }
            } ?: bound
            if (chapter == null && workWasDeleted(record.entityKey)) return null
            if (record.deleted) {
                val work = workId(record.entityKey)
                if (work != null) {
                    database.historyQueries.getByMangaId(work).executeAsList().forEach {
                        database.v4_syncQueries.clearV4HistoryTimestamp(it.history_chapter_id)
                    }
                }
                return chapter
            }
            checkNotNull(chapter) { "Comics history is missing its chapter" }
            val lastRead = checkNotNull(payload.long("lastReadAtMs")) { "Comics history is missing its timestamp" }
            database.historyQueries.upsertSyncedLastRead(chapter, lastRead)
            return chapter
        }

        private fun applyTracking(record: V4WireRecord, payload: JsonObject): Long? {
            val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
            val tracker = payload.long("trackerId") ?: record.entityKey.substringAfterLast('|').toLongOrNull()
            val work = workId(workKey)
            if (work == null && workWasDeleted(workKey)) return null
            val query = database.manga_syncQueries
            if (record.deleted) {
                if (work != null && tracker != null) query.deleteForManga(work, tracker)
                return work
            }
            checkNotNull(work) { "Comics tracking is missing its work" }
            checkNotNull(tracker) { "Comics tracking is missing its tracker" }
            val current = query.getAllByMangaId(work).executeAsList().firstOrNull { it.sync_id == tracker }
            if (current == null) {
                val remoteId = checkNotNull(payload.long("remoteId")) { "Comics tracking is missing its remote ID" }
                query.insert(
                    work, tracker, remoteId, payload.long("libraryId"), payload.text("title").orEmpty(),
                    payload.number("lastChapterRead") ?: 0.0, payload.long("totalChapters") ?: 0,
                    payload.long("status") ?: 0, payload.number("score") ?: 0.0, payload.text("remoteUrl").orEmpty(),
                    payload.long("startDate") ?: 0, payload.long("finishDate") ?: 0,
                )
            } else {
                query.update(
                    id = current._id, mangaId = null, syncId = null, remoteId = payload.long("remoteId"),
                    libraryId = payload.long("libraryId"), title = payload.text("title"), lastChapterRead = payload.number("lastChapterRead"),
                    totalChapters = payload.long("totalChapters"), status = payload.long("status"), score = payload.number("score"),
                    remoteUrl = payload.text("remoteUrl"), startDate = payload.long("startDate"), finishDate = payload.long("finishDate"),
                )
            }
            return work
        }

        private fun workId(key: String): Long? = binding(WORK, key)?.localId ?: works[key]

        private fun workWasDeleted(key: String): Boolean = binding(WORK, key)?.deleted == true

        private fun chaptersFor(workId: Long, workKey: String): MutableMap<String, Long> = chaptersByWork.getOrPut(workId) {
            if (workId in worksWithoutDbChapters) return@getOrPut mutableMapOf()
            database.chaptersQueries.getBackupChaptersByMangaId(workId).executeAsList()
                .sortedWith(compareBy({ it.read }, { it.bookmark }, { it.last_page_read }, { it._id }))
                .associateTo(mutableMapOf()) { V4PortableUrl.canonicalChapterKey(workKey, it.url) to it._id }
        }
    }

    private data class Binding(val localId: Long?, val hlc: V4Hlc, val deleted: Boolean)

    companion object {
        private val EXPORTED = V4Hlc(tsMs = 0L, counter = 0L, deviceId = "")

        private fun directDigest(record: V4WireRecord, payload: JsonObject): V4DigestedItem? {
            val draft = when (record.entityType) {
                WORK -> {
                    val url = payload.text("url") ?: payload.text("workUrl") ?: return null
                    workDraft(record.entityKey, buildJsonObject {
                        put("artist", payload.text("artist"))
                        put("author", payload.text("author"))
                        put("chapterFlags", payload.long("chapterFlags") ?: 0L)
                        put("dateAdded", payload.long("dateAdded"))
                        put("description", payload.text("description"))
                        put("favorite", payload.bool("favorite") ?: true)
                        put("genre", payload.text("genre"))
                        put("initialized", payload.bool("initialized") ?: false)
                        put("sourceId", checkNotNull(payload.long("sourceId")).toString())
                        put("status", payload.long("status") ?: 0L)
                        put("thumbnailUrl", payload.text("thumbnailUrl"))
                        put("title", payload.text("title") ?: url)
                        put("url", url)
                        put("viewerFlags", payload.long("viewerFlags") ?: 0L)
                    })
                }
                CATEGORY -> categoryDraft(record.entityKey, buildJsonObject {
                    put("flags", payload.long("flags") ?: 0L)
                    put("name", payload.text("name"))
                    put("order", payload.long("order") ?: 0L)
                })
                CHAPTER -> {
                    val workKey = payload.text("workKey") ?: record.entityKey.substringBeforeLast('|')
                    val url = payload.text("url") ?: payload.text("chapterUrl") ?: return null
                    chapterDraft(record.entityKey, buildJsonObject {
                        put("chapterNumber", payload.number("chapterNumber") ?: -1.0)
                        put("dateFetch", payload.long("dateFetch") ?: 0L)
                        put("dateUpload", payload.long("dateUpload") ?: 0L)
                        put("isBookmarked", payload.bool("isBookmarked") ?: false)
                        put("isRead", payload.bool("isRead") ?: false)
                        put("lastPageRead", payload.long("lastPageRead") ?: 0L)
                        put("name", payload.text("name") ?: url)
                        put("scanlator", payload.text("scanlator"))
                        put("sourceOrder", payload.long("sourceOrder") ?: 0L)
                        put("url", url)
                        put("workKey", workKey)
                    })
                }
                ASSIGNMENT -> assignmentDraft(record.entityKey, buildJsonObject {
                    put("categoryKey", payload.text("categoryKey") ?: record.entityKey.substringAfterLast('|'))
                    put("workKey", payload.text("workKey") ?: record.entityKey.substringBeforeLast('|'))
                })
                HISTORY -> historyDraft(record.entityKey, buildJsonObject {
                    put("chapterKey", payload.text("chapterKey"))
                    put("lastReadAtMs", payload.long("lastReadAtMs"))
                    put("workKey", record.entityKey)
                })
                TRACKING -> trackingDraft(record.entityKey, buildJsonObject {
                    put("finishDate", payload.long("finishDate") ?: 0L)
                    put("lastChapterRead", payload.number("lastChapterRead") ?: 0.0)
                    put("libraryId", payload.long("libraryId"))
                    put("remoteId", payload.long("remoteId"))
                    put("remoteUrl", payload.text("remoteUrl").orEmpty())
                    put("score", payload.number("score") ?: 0.0)
                    put("startDate", payload.long("startDate") ?: 0L)
                    put("status", payload.long("status") ?: 0L)
                    put("title", payload.text("title").orEmpty())
                    put("totalChapters", payload.long("totalChapters") ?: 0L)
                    put("trackerId", payload.long("trackerId") ?: record.entityKey.substringAfterLast('|').toLongOrNull())
                    put("workKey", payload.text("workKey") ?: record.entityKey.substringBeforeLast('|'))
                })
                else -> return null
            }
            return V4DigestedItem(draft.key, V4LocalDigest.of(draft), deleted = false)
        }

        private fun categoryKey(name: String): String = name.trim().lowercase()
        private fun isReservedCategory(key: String) = categoryKey(key).let { it == "completed" || it == "default" }
        private fun dependencyOrder(type: String): Int = when (type) {
            WORK, CATEGORY -> 0
            CHAPTER -> 1
            else -> 2
        }

        private fun V4_entity_map.toBinding() =
            Binding(local_id?.toLongOrNull(), V4Hlc(hlc_ts_ms, hlc_counter, hlc_device_id), deleted != 0L)
        private fun JsonObject.primitive(key: String) = this[key] as? JsonPrimitive
        private fun JsonObject.text(key: String) = primitive(key)?.contentOrNull
        private fun JsonObject.long(key: String) = primitive(key)?.longOrNull
        private fun JsonObject.number(key: String) = primitive(key)?.doubleOrNull?.takeIf(Double::isFinite)
        private fun JsonObject.bool(key: String) = primitive(key)?.booleanOrNull
    }
}
