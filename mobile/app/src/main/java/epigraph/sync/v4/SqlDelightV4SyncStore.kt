package epigraph.sync.v4

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import app.cash.sqldelight.db.SqlDriver
import tachiyomi.data.V4_outbox
import tachiyomi.data.V4_pending_extension_prefs
import tachiyomi.data.V4_sync_state
import yokai.data.Database
import java.util.UUID

data class V4SyncCursorState(
    val serverId: String,
    val profileId: String,
    val serverSeq: Long = 0L,
    val minReplayableSeq: Long = 0L,
    val lastSnapshotEtag: String? = null,
    val hlcLastTsMs: Long = 0L,
    val hlcLastCounter: Long = 0L,
    val clockOffsetMs: Long = 0L,
    val initialSyncCompleted: Boolean = false,
)

/** Digest rows per keyset page. At typical key lengths a page is well under the 2 MB CursorWindow. */
internal const val V4_DIGEST_PAGE_ROWS = 1_000L
private const val V4_DIGEST_UPSERT_ROWS = 140
private const val V4_ENTITY_MAP_UPSERT_ROWS = 80

internal data class V4EntityMapUpsert(
    val domain: String,
    val entityType: String,
    val entityKey: String,
    val localId: String?,
    val hlc: V4Hlc,
    val deleted: Boolean,
    val payloadJson: String? = null,
)

/**
 * Single durable SQLDelight store for Sync V4 state, identity mappings, transactional outbox,
 * and deferred extension preferences. Replaces the legacy 3 outboxes and 10 identity tables.
 */
class SqlDelightV4SyncStore(
    private val database: Database,
    private val json: Json = V4CoreHttpClient.DEFAULT_JSON,
    private val wallClockMs: () -> Long = System::currentTimeMillis,
    private val driver: SqlDriver? = null,
) {
    private val queries get() = database.v4_syncQueries

    fun loadState(serverId: String, profileId: String): V4SyncCursorState {
        val row: V4_sync_state = queries.selectV4SyncState(serverId, profileId).executeAsOneOrNull()
            ?: return V4SyncCursorState(serverId = serverId, profileId = profileId)
        return V4SyncCursorState(
            serverId = row.server_id,
            profileId = row.profile_id,
            serverSeq = row.server_seq,
            minReplayableSeq = row.min_replayable_seq,
            lastSnapshotEtag = row.last_snapshot_etag,
            hlcLastTsMs = row.hlc_last_ts_ms,
            hlcLastCounter = row.hlc_last_counter,
            clockOffsetMs = row.clock_offset_ms,
            initialSyncCompleted = row.initial_sync_completed != 0L,
        )
    }

    fun saveState(state: V4SyncCursorState) {
        queries.upsertV4SyncState(
            serverId = state.serverId,
            profileId = state.profileId,
            serverSeq = state.serverSeq,
            minReplayableSeq = state.minReplayableSeq,
            lastSnapshotEtag = state.lastSnapshotEtag,
            hlcLastTsMs = state.hlcLastTsMs,
            hlcLastCounter = state.hlcLastCounter,
            clockOffsetMs = state.clockOffsetMs,
            initialSyncCompleted = if (state.initialSyncCompleted) 1L else 0L,
            updatedAtMs = wallClockMs(),
        )
    }

    /**
     * Enqueues a V4 mutation inside the caller's existing database transaction (or its own).
     * Coalesces an older edit when all its fields survive in the newer state.
     */
    fun enqueueOutbox(
        serverId: String,
        profileId: String,
        domain: String,
        entityType: String,
        entityKey: String,
        deleted: Boolean,
        hlc: V4Hlc,
        payload: JsonElement,
        clientMutationId: String = UUID.randomUUID().toString(),
    ): String = database.transactionWithResult {
        val previous = queries.selectLastV4OutboxForEntity(
            serverId = serverId,
            profileId = profileId,
            entityType = entityType,
            entityKey = entityKey,
        ).executeAsOneOrNull()
        if (previous != null && previous.canCoalesce(deleted, hlc, payload)) {
            queries.deleteV4OutboxByMutationIds(listOf(previous.client_mutation_id))
        }
        queries.enqueueV4Outbox(
            clientMutationId = clientMutationId,
            serverId = serverId,
            profileId = profileId,
            domain = domain,
            entityType = entityType,
            entityKey = entityKey,
            deleted = if (deleted) 1L else 0L,
            hlcTsMs = hlc.tsMs,
            hlcCounter = hlc.counter,
            hlcDeviceId = hlc.deviceId,
            payloadJson = json.encodeToString(payload),
            createdAtMs = wallClockMs(),
        )
        clientMutationId
    }

    private fun V4_outbox.canCoalesce(deleted: Boolean, clock: V4Hlc, payload: JsonElement): Boolean {
        if ((this.deleted != 0L) != deleted || clock <= V4Hlc(hlc_ts_ms, hlc_counter, hlc_device_id)) return false
        if (deleted) return true
        val newer = payload as? JsonObject ?: return false
        val older = json.parseToJsonElement(payload_json) as? JsonObject ?: return false
        if (!newer.keys.containsAll(older.keys)) return false
        if ("explicitResetHlc" in older || "explicitResetHlc" in newer) return false
        if (older["isRead"] == JsonPrimitive(true) && newer["isRead"] != JsonPrimitive(true)) return false
        return listOf("lastPageRead", "progressPercent").all { field ->
            val previous = (older[field] as? JsonPrimitive)?.doubleOrNull ?: return@all true
            val next = (newer[field] as? JsonPrimitive)?.doubleOrNull
            next != null && next >= previous
        }
    }

    fun loadDueOutbox(serverId: String, profileId: String, policy: V4SyncDomainPolicy, limit: Long = 250L): List<V4_outbox> =
        if (policy.outboxDomains.isEmpty()) emptyList() else
        queries.selectV4OutboxDue(
            serverId = serverId,
            profileId = profileId,
            domains = policy.outboxDomains,
            syncComics = if (policy.syncComics) 1L else 0L,
            syncNovels = if (policy.syncNovels) 1L else 0L,
            reconcileComicRepositories = if (policy.reconcileComicRepositories) 1L else 0L,
            reconcileComicExtensions = if (policy.reconcileComicExtensions) 1L else 0L,
            reconcileNovelRepositories = if (policy.reconcileNovelRepositories) 1L else 0L,
            reconcileNovelPlugins = if (policy.reconcileNovelPlugins) 1L else 0L,
            nowMs = wallClockMs(),
            limit = limit,
        ).executeAsList()

    fun countPendingOutbox(serverId: String, profileId: String): Long =
        queries.countV4OutboxPending(serverId, profileId).executeAsOne()

    fun countPendingOutbox(serverId: String, profileId: String, policy: V4SyncDomainPolicy): Long =
        if (policy.outboxDomains.isEmpty()) 0L else
        queries.countV4OutboxPendingForDomains(
            serverId = serverId,
            profileId = profileId,
            domains = policy.outboxDomains,
            syncComics = if (policy.syncComics) 1L else 0L,
            syncNovels = if (policy.syncNovels) 1L else 0L,
            reconcileComicRepositories = if (policy.reconcileComicRepositories) 1L else 0L,
            reconcileComicExtensions = if (policy.reconcileComicExtensions) 1L else 0L,
            reconcileNovelRepositories = if (policy.reconcileNovelRepositories) 1L else 0L,
            reconcileNovelPlugins = if (policy.reconcileNovelPlugins) 1L else 0L,
        ).executeAsOne()

    fun acknowledgeMutations(mutationIds: Collection<String>) {
        if (mutationIds.isEmpty()) return
        mutationIds.chunked(500).forEach { chunk ->
            queries.deleteV4OutboxByMutationIds(chunk)
        }
    }

    fun recordFailure(clientMutationId: String, backoffMs: Long, error: String) {
        queries.recordV4OutboxFailure(
            nextRetryAtMs = wallClockMs() + backoffMs.coerceAtLeast(1_000L),
            lastError = error.take(500),
            clientMutationId = clientMutationId,
        )
    }

    fun upsertEntityMap(
        serverId: String,
        profileId: String,
        domain: String,
        entityType: String,
        entityKey: String,
        localId: String?,
        hlc: V4Hlc,
        deleted: Boolean,
        payloadJson: String? = null,
    ) {
        queries.upsertV4EntityMap(
            serverId = serverId,
            profileId = profileId,
            domain = domain,
            entityType = entityType,
            entityKey = entityKey,
            localId = localId,
            hlcTsMs = hlc.tsMs,
            hlcCounter = hlc.counter,
            hlcDeviceId = hlc.deviceId,
            deleted = if (deleted) 1L else 0L,
            updatedAtMs = wallClockMs(),
            payloadJson = payloadJson,
        )
    }

    /** Multi-row equivalent of [upsertEntityMap], used inside the caller's transaction. */
    internal fun upsertEntityMaps(serverId: String, profileId: String, rows: List<V4EntityMapUpsert>) {
        if (rows.isEmpty()) return
        val activeDriver = driver
        if (activeDriver == null || rows.size == 1) {
            rows.forEach { row ->
                upsertEntityMap(
                    serverId = serverId,
                    profileId = profileId,
                    domain = row.domain,
                    entityType = row.entityType,
                    entityKey = row.entityKey,
                    localId = row.localId,
                    hlc = row.hlc,
                    deleted = row.deleted,
                    payloadJson = row.payloadJson,
                )
            }
            return
        }

        rows.asSequence().chunked(V4_ENTITY_MAP_UPSERT_ROWS).forEach { chunk ->
            val sql = buildString {
                append("INSERT INTO v4_entity_map(")
                append("server_id, profile_id, domain, entity_type, entity_key, local_id, ")
                append("hlc_ts_ms, hlc_counter, hlc_device_id, deleted, updated_at_ms, payload_json")
                append(") VALUES ")
                appendValues(chunk.size, columns = 12)
                append(" ON CONFLICT(server_id, profile_id, entity_type, entity_key) DO UPDATE SET ")
                append("domain = excluded.domain, ")
                append("local_id = coalesce(excluded.local_id, v4_entity_map.local_id), ")
                append("hlc_ts_ms = excluded.hlc_ts_ms, hlc_counter = excluded.hlc_counter, ")
                append("hlc_device_id = excluded.hlc_device_id, deleted = excluded.deleted, ")
                append("updated_at_ms = excluded.updated_at_ms, payload_json = excluded.payload_json")
            }
            activeDriver.execute(null, sql, chunk.size * 12) {
                chunk.forEachIndexed { index, row ->
                    val at = index * 12
                    bindString(at, serverId)
                    bindString(at + 1, profileId)
                    bindString(at + 2, row.domain)
                    bindString(at + 3, row.entityType)
                    bindString(at + 4, row.entityKey)
                    bindString(at + 5, row.localId)
                    bindLong(at + 6, row.hlc.tsMs)
                    bindLong(at + 7, row.hlc.counter)
                    bindString(at + 8, row.hlc.deviceId)
                    bindLong(at + 9, if (row.deleted) 1L else 0L)
                    bindLong(at + 10, wallClockMs())
                    bindString(at + 11, row.payloadJson)
                }
            }
        }
        activeDriver.notifyListeners("v4_entity_map")
    }

    fun findLocalId(
        serverId: String,
        profileId: String,
        entityType: String,
        entityKey: String,
    ): String? = queries.selectV4EntityMapByKey(serverId, profileId, entityType, entityKey)
        .executeAsOneOrNull()
        ?.local_id

    fun findEntityKey(
        serverId: String,
        profileId: String,
        entityType: String,
        localId: String,
    ): String? = queries.selectV4EntityMapByLocalId(serverId, profileId, entityType, localId)
        .executeAsOneOrNull()
        ?.entity_key

    fun savePendingExtensionPref(
        serverId: String,
        profileId: String,
        kind: String,
        sourceOrPluginId: String,
        prefKey: String,
        payloadJson: String,
        hlc: V4Hlc,
    ) {
        queries.upsertV4PendingExtensionPref(
            kind = extensionPrefsStorageKey(serverId, profileId, kind),
            sourceOrPluginId = sourceOrPluginId,
            prefKey = prefKey,
            payloadJson = payloadJson,
            hlcTsMs = hlc.tsMs,
            hlcCounter = hlc.counter,
            hlcDeviceId = hlc.deviceId,
            updatedAtMs = wallClockMs(),
        )
    }

    fun loadPendingExtensionPrefs(
        serverId: String,
        profileId: String,
        kind: String,
    ): List<V4_pending_extension_prefs> = queries.selectV4PendingExtensionPrefsForKind(
        extensionPrefsStorageKey(serverId, profileId, kind),
    ).executeAsList()

    fun deletePendingExtensionPref(serverId: String, profileId: String, kind: String, sourceOrPluginId: String, prefKey: String) {
        queries.deleteV4PendingExtensionPref(extensionPrefsStorageKey(serverId, profileId, kind), sourceOrPluginId, prefKey)
    }

    private fun extensionPrefsStorageKey(serverId: String, profileId: String, kind: String) =
        extensionPrefsServerPrefix(serverId) + json.encodeToString(profileId) + "/" + kind

    private fun extensionPrefsServerPrefix(serverId: String) = json.encodeToString(serverId) + "/"

    /**
     * Baseline digests last acknowledged by the Core for this server/profile.
     *
     * Read in keyset pages of [pageRows] per (domain, entity type). One unpaged `executeAsList` over a
     * large library makes Android refill its 2 MB CursorWindow from the start of the result on every
     * window, so the cost grows with the square of the row count. Each page here is an index seek on the
     * primary key, and the result map is the same as the unpaged read.
     */
    internal fun loadDigests(
        serverId: String,
        profileId: String,
        pageRows: Long = V4_DIGEST_PAGE_ROWS,
    ): Map<V4DigestKey, V4StoredDigest> {
        val out = HashMap<V4DigestKey, V4StoredDigest>()
        for (type in queries.selectV4LocalDigestTypes(serverId, profileId).executeAsList()) {
            var page = queries.selectV4LocalDigestsFirstPage(
                serverId, profileId, type.domain, type.entity_type, pageRows,
            ).executeAsList()
            while (page.isNotEmpty()) {
                for (row in page) {
                    out[V4DigestKey(row.domain, row.entity_type, row.entity_key)] =
                        V4StoredDigest(row.digest, row.deleted != 0L)
                }
                if (page.size < pageRows) break
                page = queries.selectV4LocalDigestsAfterKey(
                    serverId, profileId, type.domain, type.entity_type, page.last().entity_key, pageRows,
                ).executeAsList()
            }
        }
        return out
    }

    /** True when any baseline digest exists. Counts rows instead of reading them all. */
    internal fun hasDigests(serverId: String, profileId: String): Boolean =
        queries.hasV4LocalDigests(serverId, profileId).executeAsOne()

    /** Writes baseline digests in one transaction. Callers pass only keys the Core has acknowledged. */
    internal fun saveDigests(serverId: String, profileId: String, rows: Map<V4DigestKey, V4StoredDigest>) {
        if (rows.isEmpty()) return
        val activeDriver = driver
        if (activeDriver != null && rows.size > 1) {
            database.transaction {
                rows.entries.asSequence().chunked(V4_DIGEST_UPSERT_ROWS).forEach { chunk ->
                    val sql = buildString {
                        append("INSERT INTO v4_local_digest(")
                        append("server_id, profile_id, domain, entity_type, entity_key, digest, deleted")
                        append(") VALUES ")
                        appendValues(chunk.size, columns = 7)
                        append(" ON CONFLICT(server_id, profile_id, domain, entity_type, entity_key) DO UPDATE SET ")
                        append("digest = excluded.digest, deleted = excluded.deleted")
                    }
                    activeDriver.execute(null, sql, chunk.size * 7) {
                        chunk.forEachIndexed { index, (key, stored) ->
                            val at = index * 7
                            bindString(at, serverId)
                            bindString(at + 1, profileId)
                            bindString(at + 2, key.domain)
                            bindString(at + 3, key.entityType)
                            bindString(at + 4, key.entityKey)
                            bindString(at + 5, stored.digest)
                            bindLong(at + 6, if (stored.deleted) 1L else 0L)
                        }
                    }
                }
            }
            activeDriver.notifyListeners("v4_local_digest")
            return
        }
        database.transaction {
            rows.forEach { (key, stored) ->
                queries.upsertV4LocalDigest(
                    serverId = serverId,
                    profileId = profileId,
                    domain = key.domain,
                    entityType = key.entityType,
                    entityKey = key.entityKey,
                    digest = stored.digest,
                    deleted = if (stored.deleted) 1L else 0L,
                )
            }
        }
    }

    /** True when the entity map already records [key] as deleted, so a tombstone must not be re-sent. */
    internal fun isEntityMapTombstoned(serverId: String, profileId: String, key: V4DigestKey): Boolean =
        queries.selectV4EntityMapByKey(serverId, profileId, key.entityType, key.entityKey)
            .executeAsOneOrNull()?.deleted?.let { it != 0L } ?: false

    internal fun deleteDigest(serverId: String, profileId: String, key: V4DigestKey) {
        queries.deleteV4LocalDigest(
            serverId = serverId,
            profileId = profileId,
            domain = key.domain,
            entityType = key.entityType,
            entityKey = key.entityKey,
        )
    }

    fun clearServerState(serverId: String, domainProgress: V4SyncDomainProgress? = null) {
        database.transaction {
            queries.deleteV4OutboxForServer(serverId)
            queries.deleteV4EntityMapForServer(serverId)
            queries.deleteV4SyncStateForServer(serverId)
            queries.deleteV4LocalDigestForServer(serverId)
            val serverKey = json.encodeToString(serverId)
            queries.clearV4PendingExtensionPrefsForServer("$serverKey/", "$serverKey" + "0")
        }
        domainProgress?.clear(serverId)
    }

    /**
     * Hands V4 sync ownership to [newServerId] when switching Cores:
     * moves any pending `v4_outbox` rows to [newServerId] (preserving their real HLCs and payloads)
     * and clears `v4_entity_map`, `v4_sync_state`, pending extension prefs, and domain progress
     * for all other servers.
     */
    fun handOverToServer(newServerId: String, newProfileId: String, domainProgress: V4SyncDomainProgress? = null) {
        database.transaction {
            queries.reassignV4OutboxToServer(newServerId = newServerId, newProfileId = newProfileId)
            queries.deleteV4EntityMapExceptServer(newServerId)
            queries.deleteV4SyncStateExceptServer(newServerId)
            queries.deleteV4LocalDigestExceptServer(newServerId)
            val serverKey = json.encodeToString(newServerId)
            queries.clearV4PendingExtensionPrefsExceptServer("$serverKey/", "${serverKey}0")
        }
        domainProgress?.clearExcept(newServerId)
    }

    private fun StringBuilder.appendValues(rows: Int, columns: Int) {
        val tuple = (1..columns).joinToString(",", "(", ")") { "?" }
        repeat(rows) { index ->
            if (index > 0) append(',')
            append(tuple)
        }
    }
}
