package epigraph.sync.core.extensions

import epigraph.novel.plugin.NovelPluginManager
import epigraph.sync.v4.V4LocalEditNotifier
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach

/** Uploads plugin inventory changes after startup and retries deferred settings when loading ends. */
class InstalledNovelPluginSyncObserver internal constructor(
    private val loaded: Flow<Boolean>,
    private val pluginIdentity: Flow<List<String>>,
    private val notifier: V4LocalEditNotifier,
    private val hasPendingPreferenceDrain: suspend () -> Boolean = { false },
    private val requestLocalHydration: () -> Unit = {},
) {
    constructor(
        manager: NovelPluginManager,
        notifier: V4LocalEditNotifier,
        hasPendingPreferenceDrain: suspend () -> Boolean = { false },
        requestLocalHydration: () -> Unit = {},
    ) : this(
        loaded = manager.loadedFlow,
        pluginIdentity = manager.installedPluginsFlow.map { plugins ->
            plugins.map { "${it.id}:${it.version}" }.sorted()
        },
        notifier = notifier,
        hasPendingPreferenceDrain = hasPendingPreferenceDrain,
        requestLocalHydration = requestLocalHydration,
    )

    fun start(scope: CoroutineScope): Job {
        var startup = true
        return combine(loaded, pluginIdentity) { isLoaded, identity ->
            identity.takeIf { isLoaded }
        }
            .distinctUntilChanged()
            .onEach { identity ->
                if (identity == null) return@onEach
                requestLocalHydration()
                if (startup) {
                    startup = false
                    if (hasPendingPreferenceDrain()) notifier.schedulePendingSync()
                } else {
                    notifier.notifyLocalEdit()
                }
            }
            .launchIn(scope)
    }
}
