package epigraph.sync.core.extensions

import epigraph.sync.v4.V4LocalEditNotifier
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class InstalledNovelPluginSyncObserverTest {
    @Test
    fun `startup is quiet without pending settings and later plugin changes mark an edit`() = runTest {
        val loaded = MutableStateFlow(false)
        val plugins = MutableStateFlow(emptyList<String>())
        val events = mutableListOf<String>()
        var hydrationRequests = 0
        val observer = InstalledNovelPluginSyncObserver(
            loaded = loaded,
            pluginIdentity = plugins,
            notifier = V4LocalEditNotifier(
                markLocalEdit = { events += "marked" },
                enqueueSync = { events += "scheduled" },
            ),
            hasPendingPreferenceDrain = { false },
            requestLocalHydration = { hydrationRequests++ },
        )

        observer.start(backgroundScope)
        runCurrent()
        loaded.value = true
        plugins.value = listOf("plugin-a:1.0")
        runCurrent()

        assertEquals(emptyList<String>(), events)
        assertEquals(1, hydrationRequests)

        plugins.value = listOf("plugin-a:2.0")
        runCurrent()

        assertEquals(listOf("marked", "scheduled"), events)
        assertEquals(2, hydrationRequests)
    }
}
