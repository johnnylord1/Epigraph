package epigraph.sync.core.novels

import epigraph.sync.core.portable.PortableDependencyTrustCoordinator
import epigraph.novel.plugin.NovelPluginManager
import epigraph.novel.plugin.model.NovelPluginIndex
import epigraph.novel.repo.NovelRepoRepository
import epigraph.novel.repo.interactor.NovelRepoIndexValidation
import epigraph.novel.repo.interactor.NovelRepoIndexValidator
import epigraph.novel.repo.model.NovelRepo
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

sealed interface LnReaderRepositoryApprovalResult {
    data class Approved(val indexUrl: String) : LnReaderRepositoryApprovalResult
    data class AlreadyApproved(val indexUrl: String) : LnReaderRepositoryApprovalResult
    data object InventoryNotFound : LnReaderRepositoryApprovalResult
    data object RequirementNotFound : LnReaderRepositoryApprovalResult
    data object RepositoryRejected : LnReaderRepositoryApprovalResult
    data class Failed(val reason: String) : LnReaderRepositoryApprovalResult
}

sealed interface LnReaderPluginInstallResult {
    data object Installed : LnReaderPluginInstallResult
    data object AlreadyInstalled : LnReaderPluginInstallResult
    data object InventoryNotFound : LnReaderPluginInstallResult
    data object RequirementNotFound : LnReaderPluginInstallResult
    data object RepositoryApprovalRequired : LnReaderPluginInstallResult
    data object PluginUnavailable : LnReaderPluginInstallResult
    data object IdentityMismatch : LnReaderPluginInstallResult
    data object ArtifactRejected : LnReaderPluginInstallResult
    data class Failed(val reason: String) : LnReaderPluginInstallResult
}

interface LnReaderDependencyActionGateway {
    suspend fun configuredRepository(requirement: CoreNovelRepositoryRequirement): String? = null

    suspend fun installCatalog(repositoryIndexUrl: String): List<NovelPluginIndex> = emptyList()

    fun installedVersion(pluginId: String): String? = null

    fun installedArtifactMatches(requirement: CoreNovelPluginRequirement): Boolean = false

    suspend fun approveRepository(
        requirement: CoreNovelRepositoryRequirement,
    ): LnReaderRepositoryApprovalResult

    suspend fun installPlugin(
        repositoryIndexUrl: String,
        requirement: CoreNovelPluginRequirement,
    ): LnReaderPluginInstallResult

}

/** Explicit user actions delegated exclusively to the existing LNReader managers. */
class ManagedLnReaderDependencyActionGateway(
    private val repositories: NovelRepoRepository,
    private val validator: NovelRepoIndexValidator,
    private val plugins: NovelPluginManager,
) : LnReaderDependencyActionGateway {
    // "Install all" installs every plugin of a repository in a row; fetch its index once, not
    // once per plugin.
    private val repositoryIndexes = ConcurrentHashMap<String, Pair<Long, List<NovelPluginIndex>>>()
    // Installs run in parallel; the first one fetches the index and the rest reuse it.
    private val indexMutex = Mutex()

    override suspend fun approveRepository(
        requirement: CoreNovelRepositoryRequirement,
    ): LnReaderRepositoryApprovalResult {
        repositories.getAll().firstOrNull {
            it.baseUrl.matchesDeclaredRepository(requirement.canonicalUrl)
        }?.let {
            return LnReaderRepositoryApprovalResult.AlreadyApproved(it.baseUrl)
        }
        return when (val validation = validator.validate(requirement.canonicalUrl)) {
            is NovelRepoIndexValidation.Valid -> {
                repositories.getAll().firstOrNull { it.baseUrl == validation.indexUrl }?.let {
                    return LnReaderRepositoryApprovalResult.AlreadyApproved(it.baseUrl)
                }
                repositories.insert(NovelRepo(validation.indexUrl, requirement.displayName))
                LnReaderRepositoryApprovalResult.Approved(validation.indexUrl)
            }
            else -> LnReaderRepositoryApprovalResult.RepositoryRejected
        }
    }

    override suspend fun configuredRepository(requirement: CoreNovelRepositoryRequirement): String? =
        repositories.getAll()
            .firstOrNull { it.baseUrl.matchesDeclaredRepository(requirement.canonicalUrl) }
            ?.baseUrl

    override fun installedVersion(pluginId: String): String? = plugins.getInstalledVersion(pluginId)

    override fun installedArtifactMatches(requirement: CoreNovelPluginRequirement): Boolean =
        plugins.installedArtifactMatches(
            pluginId = requirement.pluginId,
            expectedVersion = requirement.version,
            expectedSha256 = requirement.artifactSha256,
            expectedByteLength = requirement.artifactByteLength,
        )

    override suspend fun installPlugin(
        repositoryIndexUrl: String,
        requirement: CoreNovelPluginRequirement,
    ): LnReaderPluginInstallResult {
        if (!requirement.hasArtifactIdentity) return installVersionOnly(repositoryIndexUrl, requirement)
        if (plugins.installedArtifactMatches(
                pluginId = requirement.pluginId,
                expectedVersion = requirement.version,
                expectedSha256 = requirement.artifactSha256,
                expectedByteLength = requirement.artifactByteLength,
            )
        ) {
            return LnReaderPluginInstallResult.AlreadyInstalled
        }
        val candidates = repositoryPlugins(repositoryIndexUrl)
        val candidate = candidates.singleMatching(requirement)
            ?: return if (candidates.any { it.id == requirement.pluginId || it.id == requirement.sourceId }) {
                LnReaderPluginInstallResult.IdentityMismatch
            } else {
                LnReaderPluginInstallResult.PluginUnavailable
            }
        if (candidate.version != requirement.version || candidate.url.isBlank()) {
            return LnReaderPluginInstallResult.IdentityMismatch
        }
        val installed = plugins.installPlugin(
            plugin = candidate,
            expectedSha256 = requirement.artifactSha256,
            expectedByteLength = requirement.artifactByteLength,
        )
        if (!installed) return LnReaderPluginInstallResult.ArtifactRejected
        return if (plugins.installedArtifactMatches(
                pluginId = requirement.pluginId,
                expectedVersion = requirement.version,
                expectedSha256 = requirement.artifactSha256,
                expectedByteLength = requirement.artifactByteLength,
            )
        ) {
            LnReaderPluginInstallResult.Installed
        } else {
            LnReaderPluginInstallResult.ArtifactRejected
        }
    }

    override suspend fun installCatalog(repositoryIndexUrl: String): List<NovelPluginIndex> =
        repositoryPlugins(repositoryIndexUrl)

    /** Sync V4 requirement: install the repository's plugin when it is at least the declared version. */
    private suspend fun installVersionOnly(
        repositoryIndexUrl: String,
        requirement: CoreNovelPluginRequirement,
    ): LnReaderPluginInstallResult {
        val installedVersion = plugins.getInstalledVersion(requirement.pluginId)
        if (installedVersion != null && compareNovelPluginVersions(installedVersion, requirement.version) >= 0) {
            return LnReaderPluginInstallResult.AlreadyInstalled
        }
        val candidate = repositoryPlugins(repositoryIndexUrl).singleMatching(requirement)
            ?.takeIf { it.url.isNotBlank() && compareNovelPluginVersions(it.version, requirement.version) >= 0 }
            ?: return LnReaderPluginInstallResult.PluginUnavailable
        if (!plugins.installPlugin(candidate)) return LnReaderPluginInstallResult.ArtifactRejected
        return if (plugins.getInstalledVersion(requirement.pluginId) == candidate.version) {
            LnReaderPluginInstallResult.Installed
        } else {
            LnReaderPluginInstallResult.ArtifactRejected
        }
    }

    private suspend fun repositoryPlugins(indexUrl: String): List<NovelPluginIndex> = indexMutex.withLock {
        val now = System.currentTimeMillis()
        repositoryIndexes[indexUrl]?.takeIf { (fetchedAt, _) -> now - fetchedAt < INDEX_REUSE_MS }
            ?.let { (_, cached) -> return@withLock cached }
        plugins.refreshRepositoryPlugins(indexUrl).also { fetched ->
            if (fetched.isNotEmpty()) repositoryIndexes[indexUrl] = now to fetched
        }
    }

    private companion object {
        const val INDEX_REUSE_MS = 60_000L
    }
}

class LnReaderDependencyActionCoordinator(
    private val inventories: LnReaderDependencyInventoryStore,
    private val gateway: LnReaderDependencyActionGateway,
    private val portableTrust: PortableDependencyTrustCoordinator? = null,
    private val coreArtifacts: CoreNovelPluginArtifactGateway? = null,
    private val v4Dependencies: CoreNovelDependencyReader? = null,
) {
    // "Install all" installs plugins in parallel: each marks its own plugin on the latest
    // inventory, since writing back the copy read before the install undid the others' marks.
    private val inventoryMutex = Mutex()

    suspend fun inventory(serverId: String, profileId: String): LnReaderDependencyInventory? =
        inventories.get(serverId, profileId)

    /** Rebuilds the V4 dependency report from SQLite and public repository catalogs, without Core. */
    suspend fun refreshFromV4(serverId: String, profileId: String): LnReaderDependencyInventory? {
        val reader = v4Dependencies ?: return null
        val manifest = reader.read(serverId, profileId)
        val repositories = manifest.repositories
            .filter(CoreNovelRepositoryRequirement::enabled)
            .distinctBy(CoreNovelRepositoryRequirement::repositoryId)
            .map { requirement ->
                val configuredUrl = gateway.configuredRepository(requirement)
                LnReaderRepositoryInventoryItem(
                    requirement = requirement,
                    status = if (configuredUrl == null) LnReaderRepositoryParityStatus.APPROVAL_REQUIRED
                    else LnReaderRepositoryParityStatus.INSTALLED,
                    configuredIndexUrl = configuredUrl,
                )
            }
        val repositoryPlugins = repositories.mapNotNull { repository ->
            repository.configuredIndexUrl?.let { indexUrl ->
                repository.requirement.repositoryId to gateway.installCatalog(indexUrl)
            }
        }.toMap()
        val plugins = manifest.plugins
            .filter(CoreNovelPluginRequirement::enabled)
            .distinctBy(CoreNovelPluginRequirement::pluginId)
            .map { requirement ->
                if (!requirement.hasArtifactIdentity) {
                    versionOnlyInventoryItem(requirement, repositoryPlugins) { gateway.installedVersion(it) }
                } else {
                    val candidates = repositoryPlugins[requirement.repositoryId]
                    val candidate = candidates?.singleMatching(requirement)
                    val installedVersion = gateway.installedVersion(requirement.pluginId)
                    val status = when {
                        gateway.installedArtifactMatches(requirement) -> LnReaderPluginParityStatus.INSTALLED
                        candidates == null || candidate == null -> LnReaderPluginParityStatus.MISSING_UNAVAILABLE
                        candidate.version != requirement.version || candidate.url.isBlank() ->
                            LnReaderPluginParityStatus.IDENTITY_MISMATCH
                        installedVersion != null -> LnReaderPluginParityStatus.UPDATE_AVAILABLE
                        else -> LnReaderPluginParityStatus.MISSING_AVAILABLE
                    }
                    LnReaderPluginInventoryItem(requirement, status, installedVersion, candidate?.version)
                }
            }
        val inventory = LnReaderDependencyInventory(
            serverId = serverId,
            profileId = profileId,
            generatedAtMs = System.currentTimeMillis(),
            fingerprint = manifest.fingerprint(),
            repositories = repositories,
            plugins = plugins,
        )
        inventories.replace(inventory)
        return inventory
    }

    suspend fun approveRepository(
        serverId: String,
        profileId: String,
        repositoryId: String,
    ): LnReaderRepositoryApprovalResult = try {
        val inventory = inventories.get(serverId, profileId)
            ?: return LnReaderRepositoryApprovalResult.InventoryNotFound
        val requirement = inventory.repositories
            .singleOrNull { it.requirement.repositoryId == repositoryId }
            ?.requirement
            ?: return LnReaderRepositoryApprovalResult.RequirementNotFound
        gateway.approveRepository(requirement).also { result ->
            val indexUrl = when (result) {
                is LnReaderRepositoryApprovalResult.Approved -> result.indexUrl
                is LnReaderRepositoryApprovalResult.AlreadyApproved -> result.indexUrl
                else -> null
            }
            if (indexUrl != null) {
                portableTrust?.trustNovelRepository(
                    serverId,
                    profileId,
                    setOf(requirement.canonicalUrl, indexUrl),
                )
                inventories.replace(
                    inventory.copy(
                        repositories = inventory.repositories.map { item ->
                            if (item.requirement.repositoryId == repositoryId) {
                                item.copy(
                                    status = LnReaderRepositoryParityStatus.INSTALLED,
                                    configuredIndexUrl = indexUrl,
                                )
                            } else {
                                item
                            }
                        },
                        // The inventory was compared before this repository existed, so its plugins
                        // were marked unavailable; they can be installed from it now.
                        plugins = inventory.plugins.map { item ->
                            if (
                                item.requirement.repositoryId == repositoryId &&
                                item.status == LnReaderPluginParityStatus.MISSING_UNAVAILABLE
                            ) {
                                item.copy(
                                    status = if (item.installedVersion != null) {
                                        LnReaderPluginParityStatus.UPDATE_AVAILABLE
                                    } else {
                                        LnReaderPluginParityStatus.MISSING_AVAILABLE
                                    },
                                )
                            } else {
                                item
                            }
                        },
                    ),
                )
            }
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (error: Throwable) {
        LnReaderRepositoryApprovalResult.Failed(error.javaClass.simpleName)
    }

    suspend fun installPlugin(
        serverId: String,
        profileId: String,
        pluginId: String,
    ): LnReaderPluginInstallResult = try {
        val inventory = inventories.get(serverId, profileId)
            ?: return LnReaderPluginInstallResult.InventoryNotFound
        val plugin = inventory.plugins.singleOrNull { it.requirement.pluginId == pluginId }
            ?: return LnReaderPluginInstallResult.RequirementNotFound
        if (plugin.status == LnReaderPluginParityStatus.INSTALLED) {
            return LnReaderPluginInstallResult.AlreadyInstalled
        }
        val indexUrl = inventory.repositories.singleOrNull {
            it.requirement.repositoryId == plugin.requirement.repositoryId
        }?.configuredIndexUrl
        val repositoryResult = when {
            plugin.status == LnReaderPluginParityStatus.IDENTITY_MISMATCH ->
                LnReaderPluginInstallResult.IdentityMismatch
            indexUrl == null -> LnReaderPluginInstallResult.RepositoryApprovalRequired
            else -> gateway.installPlugin(indexUrl, plugin.requirement)
        }
        // The paired Core serves the desktop's exact artifact, verified by hash and size, so a
        // repository that was not added, lacks that version or republished it with other bytes
        // no longer blocks the install.
        // A Sync V4 requirement has no artifact hash, so the Core cannot serve exact bytes for it.
        val resolvedResult = if (
            repositoryResult in CORE_ARTIFACT_FALLBACK && plugin.requirement.hasArtifactIdentity
        ) {
            coreArtifacts?.install(serverId, profileId, plugin.requirement) ?: repositoryResult
        } else {
            repositoryResult
        }
        resolvedResult.also { result ->
            if (
                result == LnReaderPluginInstallResult.Installed ||
                result == LnReaderPluginInstallResult.AlreadyInstalled
            ) {
                inventoryMutex.withLock {
                    val latest = inventories.get(serverId, profileId) ?: inventory
                    inventories.replace(
                        latest.copy(
                            plugins = latest.plugins.map { item ->
                                if (item.requirement.pluginId == pluginId) {
                                    item.copy(
                                        status = LnReaderPluginParityStatus.INSTALLED,
                                        installedVersion = item.requirement.version,
                                    )
                                } else {
                                    item
                                }
                            },
                        ),
                    )
                }
                portableTrust?.wake()
            }
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (error: Throwable) {
        LnReaderPluginInstallResult.Failed(error.javaClass.simpleName)
    }

    private companion object {
        val CORE_ARTIFACT_FALLBACK = setOf(
            LnReaderPluginInstallResult.PluginUnavailable,
            LnReaderPluginInstallResult.IdentityMismatch,
            LnReaderPluginInstallResult.RepositoryApprovalRequired,
            LnReaderPluginInstallResult.ArtifactRejected,
        )
    }
}

internal fun List<NovelPluginIndex>.singleMatching(
    requirement: CoreNovelPluginRequirement,
): NovelPluginIndex? {
    val pluginMatches = filter { it.id == requirement.pluginId }
    if (pluginMatches.size == 1) return pluginMatches.single()
    return null
}
