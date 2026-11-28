package epigraph.sync.v4

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class V4LocalEditNotifierTest {
    @Test
    fun `local edit marks V4 before scheduling its upload`() {
        val events = mutableListOf<String>()
        val notifier = V4LocalEditNotifier(
            markLocalEdit = { events += "marked" },
            enqueueSync = { events += "scheduled" },
        )

        notifier.notifyLocalEdit()

        assertEquals(listOf("marked", "scheduled"), events)
    }
}
