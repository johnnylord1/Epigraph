package epigraph.sync.core.extensions

import co.touchlab.kermit.Logger
import epigraph.sync.core.events.CoreBackgroundSyncReason
import epigraph.sync.core.events.CoreBackgroundSyncScheduler
import eu.kanade.tachiyomi.extension.ExtensionManager
import eu.kanade.tachiyomi.extension.model.Extension
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.SourceManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.withContext

/** Retries cached Core bindings whenever the official extension registry changes. */
class InstalledExtensionRelinkObserver internal constructor(
    private val installedExtensions: Flow<List<Extension.Installed>>,
    private val catalogueSources: Flow<List<CatalogueSource>>,
    private val relink: suspend () -> CoreSourceRelinkResult,
    private val dispatcher: CoroutineDispatcher,
    private val wakePortableSync: () -> Unit = {},
    private val markLocalEdit: () -> Unit = {},
    private val wakeForPendingWork: () -> Unit = wakePortableSync,
    private val hasPendingPreferenceDrain: suspend () -> Boolean = { false },
    private val consumeDeferredExtensionConvergence: () -> Boolean = { false },
    private val registryLoaded: Flow<Boolean> = flowOf(true),
    private val wakeLocalWorkHydration: () -> Unit = {},
) {
    constructor(
        extensions: ExtensionManager,
        sources: SourceManager,
        reconciliation: ExtensionReconciliationCoordinator,
        scheduler: CoreBackgroundSyncScheduler,
        markLocalEdit: () -> Unit = {},
        wakeForPendingWork: () -> Unit = { scheduler.enqueue(CoreBackgroundSyncReason.OUTBOX_PENDING) },
        hasPendingPreferenceDrain: suspend () -> Boolean = { false },
        consumeDeferredExtensionConvergence: () -> Boolean = { false },
        wakeLocalWorkHydration: () -> Unit = {},
    ) : this(
        installedExtensions = extensions.installedExtensionsFlow,
        catalogueSources = sources.catalogueSources,
        relink = reconciliation::relinkFromCachedInventories,
        dispatcher = Dispatchers.IO,
        wakePortableSync = { scheduler.enqueue(CoreBackgroundSyncReason.OUTBOX_PENDING) },
        markLocalEdit = markLocalEdit,
        wakeForPendingWork = wakeForPendingWork,
        hasPendingPreferenceDrain = hasPendingPreferenceDrain,
        consumeDeferredExtensionConvergence = consumeDeferredExtensionConvergence,
        registryLoaded = extensions.isInitialized,
        wakeLocalWorkHydration = wakeLocalWorkHydration,
    )

    @OptIn(FlowPreview::class)
    fun start(scope: CoroutineScope): Job {
        var startupRegistry = true
        var previousExtensions: List<InstalledExtensionIdentity>? = null
        return combine(
            installedExtensions,
            catalogueSources,
            registryLoaded,
        ) { installed, registered, loaded ->
            if (!loaded) return@combine null
            InstalledRegistryIdentity(
                extensions = installed.map { extension ->
                    InstalledExtensionIdentity(
                        packageName = extension.pkgName,
                        versionCode = extension.versionCode,
                        sourceIds = extension.sources.map { it.id }.sorted(),
                    )
                }.sortedBy { it.packageName },
                registeredSourceIds = registered.map { it.id }.sorted(),
            )
        }
            .filterNotNull()
            .distinctUntilChanged()
            // "Install all" lands a dozen extensions within seconds; each one relinked the library and
            // woke a full Core sync, saturating the device until the batch was done. Settle first.
            .debounce(SETTLE_MS)
            .onEach { identity ->
                val extensionsChanged = previousExtensions?.let { it != identity.extensions } ?: false
                previousExtensions = identity.extensions
                val startup = startupRegistry
                startupRegistry = false
                try {
                    val result = withContext(dispatcher) {
                        relink()
                    }
                    wakeLocalWorkHydration()
                    if (startup) {
                        // Preserve the cheap cold-start path unless settings are actually waiting
                        // for a registry that finished loading after their first apply.
                        if (withContext(dispatcher) { hasPendingPreferenceDrain() }) wakeForPendingWork()
                        // An initial V4 pass can complete before ExtensionManager has loaded. The
                        // coordinator records that case durably; converge it once here without
                        // making ordinary process starts look like local edits.
                        if (consumeDeferredExtensionConvergence()) {
                            markLocalEdit()
                            wakeForPendingWork()
                        }
                    } else if (extensionsChanged) {
                        // Catalogue registration can change during a repo refresh without any
                        // installed extension changing. Only installed package/version/source
                        // changes need to be exported by the V4 inventory bridge.
                        markLocalEdit()
                        wakeForPendingWork()
                    }
                    if (result.moved > 0) wakePortableSync()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Throwable) {
                    Logger.w { "Cached Core source relink deferred" }
                }
            }
            .launchIn(scope)
    }

    private companion object {
        const val SETTLE_MS = 1_500L
    }
}

private data class InstalledExtensionIdentity(
    val packageName: String,
    val versionCode: Long,
    val sourceIds: List<Long>,
)

private data class InstalledRegistryIdentity(
    val extensions: List<InstalledExtensionIdentity>,
    val registeredSourceIds: List<Long>,
)
