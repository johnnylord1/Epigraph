package epigraph.sync.core.work

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LocalWorkHydrationWorkerTest {
    @Test
    fun `only initialized works with a cover are already hydrated`() {
        assertFalse(needsLocalHydration(initialized = true, thumbnailUrl = "https://example.test/cover.jpg"))
        assertTrue(needsLocalHydration(initialized = false, thumbnailUrl = "https://example.test/cover.jpg"))
        assertTrue(needsLocalHydration(initialized = true, thumbnailUrl = null))
        assertTrue(needsLocalHydration(initialized = true, thumbnailUrl = "  "))
    }
}
