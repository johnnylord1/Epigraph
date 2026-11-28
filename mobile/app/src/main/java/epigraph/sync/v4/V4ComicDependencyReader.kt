package epigraph.sync.v4

import epigraph.sync.core.protocol.CoreExtensionDescriptor
import epigraph.sync.core.protocol.CoreExtensionInventory
import epigraph.sync.core.protocol.CoreExtensionSource
import epigraph.sync.core.extensions.ExtensionParityResolver
import eu.kanade.tachiyomi.extension.model.Extension
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import yokai.data.DatabaseHandler

/** Reads the synced comic package inventory from SQLite without contacting Core. */
class V4ComicDependencyReader(
    private val handler: DatabaseHandler,
) {
    suspend fun latestIdentity(): Pair<String, String>? = handler.awaitList {
        v4_syncQueries.selectAllV4SyncStates()
    }.maxByOrNull { it.updated_at_ms }?.let { it.server_id to it.profile_id }

    suspend fun readLatest(): CoreExtensionInventory? =
        latestIdentity()?.let { (serverId, profileId) -> read(serverId, profileId) }

    suspend fun read(serverId: String, profileId: String): CoreExtensionInventory {
        val rows = handler.awaitList {
            v4_syncQueries.selectV4ActiveDomainEntityMap(
                serverId = serverId,
                profileId = profileId,
                domain = V4ExtensionInventoryBridge.DOMAIN,
            )
        }
        val extensions = rows.asSequence()
            .filter { it.entity_type == V4ExtensionInventoryBridge.INSTALLED }
            .mapNotNull { row ->
                val payload = row.payload_json?.let { runCatching { Json.parseToJsonElement(it) as? JsonObject }.getOrNull() }
                    ?: return@mapNotNull null
                if (payload.string("kind") != "comic") return@mapNotNull null
                val packageName = payload.string("packageId")
                    ?: row.entity_key.removePrefix("comic:").takeIf { it != row.entity_key }
                    ?: return@mapNotNull null
                val name = payload.string("name")?.takeUnless { it == packageName } ?: packageName
                val versionName = payload.string("versionName")?.ifBlank { "unknown" } ?: "unknown"
                val repoUrl = payload.string("repoUrl")?.let(::normalizeInstalledComicRepo)
                val lang = payload.string("lang")?.ifBlank { "en" } ?: "en"
                val sourceIds = (payload["sourceIds"] as? JsonArray).orEmpty()
                    .mapNotNull { (it as? JsonPrimitive)?.longOrNull }
                    .filter { it != 0L }
                    .distinct()
                CoreExtensionDescriptor(
                    packageName = packageName,
                    displayName = name,
                    versionCode = payload.string("versionCode") ?: "0",
                    versionName = versionName,
                    storeIndexUrl = repoUrl,
                    sources = sourceIds.map { id ->
                        CoreExtensionSource(id = id.toString(), name = name, lang = lang)
                    },
                )
            }
            .toList()
        return CoreExtensionInventory(
            schemaVersion = 1,
            serverId = serverId,
            profileId = profileId,
            runtimeFingerprint = "sync-v4-local",
            generatedAtMs = System.currentTimeMillis(),
            extensions = extensions,
        )
    }

    private fun JsonObject.string(key: String): String? =
        (this[key] as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank)

    private fun normalizeInstalledComicRepo(url: String): String =
        ExtensionParityResolver.repositoryBaseUrl(url)
}

internal fun neededSyncedComicPackages(
    inventory: CoreExtensionInventory,
    librarySourceIds: Set<Long>,
    installedPackages: Set<String>,
    availableExtensions: List<Extension.Available> = emptyList(),
): Set<String> = inventory.extensions.asSequence()
    .filter { it.packageName !in installedPackages }
    .filter { extension ->
        extension.sources.any { it.id.toLongOrNull() in librarySourceIds } ||
            availableExtensions.firstOrNull { it.pkgName == extension.packageName }
                ?.sources?.any { it.id in librarySourceIds } == true
    }
    .mapTo(linkedSetOf()) { it.packageName }
