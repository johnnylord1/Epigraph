package epigraph.sync.v4

import co.touchlab.kermit.Logger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import yokai.data.DatabaseHandler
import yokai.domain.extension.repo.interactor.UpdateExtensionRepo
import yokai.domain.extension.repo.model.ExtensionRepo

/** Hydrates synced comic repo metadata off the V4 state lane, and safely retries offline failures. */
class V4ComicRepoMetadataHydrator(
    private val handler: DatabaseHandler,
    private val updater: UpdateExtensionRepo,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mutex = Mutex()

    fun schedule() {
        scope.launch {
            runCatching { hydratePending() }
                .onFailure { Logger.w(it) { "Comic repository metadata hydration deferred" } }
        }
    }

    internal suspend fun hydratePending() = mutex.withLock {
        val pending = handler.awaitList { extension_reposQueries.findAllNeedingMetadataHydration() }
        pending.forEach { repo ->
            runCatching {
                updater.await(
                    ExtensionRepo(
                        baseUrl = repo.base_url,
                        name = repo.name,
                        shortName = repo.short_name,
                        website = repo.website,
                        signingKeyFingerprint = repo.signing_key_fingerprint,
                    ),
                )
            }.onFailure { Logger.w(it) { "Comic repository metadata hydration failed" } }
        }
    }
}
