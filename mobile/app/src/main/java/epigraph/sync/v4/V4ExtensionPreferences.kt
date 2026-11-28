package epigraph.sync.v4

import co.touchlab.kermit.Logger
import epigraph.contract.NovelPluginSettingRules
import epigraph.contract.SourcePreferenceRules
import epigraph.contract.SourcePreferenceValue
import epigraph.sync.SourcePreferenceStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import yokai.data.DatabaseHandler

/** Captures declared preferences and defers installation-dependent writes until the async lane. */
internal class V4ExtensionPreferences(
    private val database: DatabaseHandler,
    comicPreferences: SourcePreferenceStore,
    novelPreferences: SourcePreferenceStore,
) : V4DomainBridge {
    private val stores = mapOf("comic" to comicPreferences, "novel" to novelPreferences)
    private val lock = Mutex()
    private val json = V4CoreHttpClient.DEFAULT_JSON

    override suspend fun exportLocalSnapshot(serverId: String, profileId: String, clock: V4HlcClock): List<V4OutgoingItem> =
        withContext(Dispatchers.IO) { buildPreferenceDrafts().stamp(clock) }

    override suspend fun digestAffected(serverId: String, profileId: String, records: List<V4WireRecord>): List<V4DigestedItem> =
        if (records.none { it.domain == "preferences" }) emptyList() else digestSnapshot(serverId, profileId)

    /** Side-effect free: hashes the same drafts the export stamps. */
    override suspend fun digestSnapshot(serverId: String, profileId: String): List<V4DigestedItem> =
        withContext(Dispatchers.IO) {
            buildPreferenceDrafts().map { V4DigestedItem(it.key, V4LocalDigest.of(it), deleted = it.deleted) }
        }

    /** Pure read of the declared, syncable source preferences. Stamps no clocks and enqueues nothing. */
    private suspend fun buildPreferenceDrafts(): List<V4ItemDraft> =
        buildList<V4ItemDraft> {
            for ((kind, store) in stores) {
                for ((owner, settings) in store.installedSources()) {
                    for (setting in settings) {
                        val value = setting.current ?: continue
                        if (!validIdentity(kind, owner, setting.key) || !value.isSyncable()) continue
                        add(V4ItemDraft(
                            domain = "preferences", entityType = "extension.pref",
                            entityKey = "$kind:$owner:${setting.key}",
                            payload = buildJsonObject {
                                put("valueType", value.valueType)
                                put("value", value.toJson())
                            },
                        ))
                    }
                }
            }
        }

    override suspend fun applyRemoteRecords(serverId: String, profileId: String, records: List<V4WireRecord>) {
        val settings = records.filter { it.domain == "preferences" && it.entityType == "extension.pref" }
        if (settings.isEmpty()) return
        lock.withLock {
            database.await(inTransaction = true) {
                val store = SqlDelightV4SyncStore(this)
                for (record in settings.sortedBy(V4WireRecord::serverSeq)) {
                    val (kind, owner, key) = record.entityKey.split(':', limit = 3).takeIf { it.size == 3 } ?: continue
                    if (!validIdentity(kind, owner, key)) continue
                    if (!record.deleted && decode(record.payload) == null) continue
                    val applied = v4_syncQueries.selectV4EntityMapByKey(serverId, profileId, record.entityType, record.entityKey)
                        .executeAsOneOrNull()
                    if (applied != null && record.hlc <= V4Hlc(applied.hlc_ts_ms, applied.hlc_counter, applied.hlc_device_id)) continue
                    store.savePendingExtensionPref(
                        serverId, profileId, kind, owner, key,
                        if (record.deleted) "null" else record.payload.toString(), record.hlc,
                    )
                    store.upsertEntityMap(
                        serverId, profileId, "preferences", record.entityType, record.entityKey, null, record.hlc, record.deleted,
                    )
                }
            }
        }
        // Realtime SSE uses this same bridge. Apply ready settings immediately; unavailable targets
        // remain durable in v4_pending_extension_prefs and are retried after the registry loads.
        runCatching { drain(serverId, profileId, syncComics = true, syncNovels = true) }
            .onFailure { error ->
                if (error is CancellationException) throw error
                Logger.w(error) { "V4 realtime extension preference drain deferred" }
            }
    }

    /** Drained on the active pairing only, including when an APK or JS plugin is installed. */
    suspend fun drain(serverId: String, profileId: String, syncComics: Boolean, syncNovels: Boolean) = lock.withLock {
        withContext(Dispatchers.IO) {
            val appliedKeys = mutableSetOf<V4DigestKey>()
            for ((kind, preferences) in stores) {
                if ((kind == "comic" && !syncComics) || (kind == "novel" && !syncNovels)) continue
                val pending = database.await { SqlDelightV4SyncStore(this).loadPendingExtensionPrefs(serverId, profileId, kind) }
                if (pending.isEmpty()) continue
                val installed = preferences.installedSources()
                for (record in pending) {
                    val owner = record.source_or_plugin_id
                    val key = record.pref_key
                    if (!validIdentity(kind, owner, key)) continue
                    val setting = installed[owner]?.firstOrNull { it.key == key } ?: continue
                    val json = json.parseToJsonElement(record.payload_json)
                    val applied = if (json == JsonNull) {
                        preferences.reset(owner, key)
                    } else {
                        val target = decode(json) ?: continue
                        if (!SourcePreferenceRules.accepts(setting.valueType, setting.entryValues, target)) continue
                        preferences.write(owner, key, target)
                    }
                    if (applied) {
                        appliedKeys += V4DigestKey("preferences", "extension.pref", "$kind:$owner:$key")
                        database.await {
                            SqlDelightV4SyncStore(this).deletePendingExtensionPref(serverId, profileId, kind, owner, key)
                        }
                    }
                }
            }
            if (appliedKeys.isNotEmpty()) {
                // A later install/load can apply a queued remote value after the normal V4
                // apply-baseline pass has finished. Move that baseline with the applied value so
                // the next local-edit pass doesn't echo the remote setting back to Core.
                val drafts = buildPreferenceDrafts().associateBy(V4ItemDraft::key)
                val rows = appliedKeys.associateWith { key ->
                    val draft = drafts[key]
                    V4StoredDigest(
                        digest = draft?.let(V4LocalDigest::of).orEmpty(),
                        deleted = draft == null,
                    )
                }
                database.await(inTransaction = true) {
                    SqlDelightV4SyncStore(this).saveDigests(serverId, profileId, rows)
                }
            }
        }
    }

    private fun validIdentity(kind: String, owner: String, key: String): Boolean = when (kind) {
        "comic" -> SourcePreferenceRules.isValidSourceId(owner) && SourcePreferenceRules.isSyncableKey(key)
        "novel" -> ':' !in owner && NovelPluginSettingRules.isSyncableSetting(owner, key)
        else -> false
    }

    private fun decode(payload: JsonElement): SourcePreferenceValue? {
        val fields = payload as? JsonObject ?: return null
        val type = (fields["valueType"] as? JsonPrimitive)?.contentOrNull ?: return null
        val value = fields["value"] ?: return null
        return SourcePreferenceValue.fromTyped(type, value)?.takeIf { it.isSyncable() }
    }
}
