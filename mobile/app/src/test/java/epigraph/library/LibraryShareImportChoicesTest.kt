package epigraph.library

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LibraryShareImportChoicesTest {
    @Test
    fun `retained choices distinguish an explicit skip from planner defaults`() {
        val retained = LibraryShareImportWorkChoices()
        retained.record("0:10:/example-one:Title", selectOriginal = false)
        retained.record("1:10:/example-two:Title", selectOriginal = true)

        // A new screen reads decisions only after recomputing row readiness.
        val newScreen = retained
        assertFalse(checkNotNull(newScreen.restoreOriginal("0:10:/example-one:Title", isReady = true)))
        assertTrue(checkNotNull(newScreen.restoreOriginal("1:10:/example-two:Title", isReady = true)))
        assertNull(newScreen.restoreOriginal("1:10:/example-two:Title", isReady = false))
        assertNull(newScreen.restoreOriginal("2:10:/unused:Title", isReady = true))
    }

    @Test
    fun `a changed or replaced hosted row cannot inherit a positional choice`() {
        val retained = LibraryShareImportWorkChoices()
        val oldKey = "0:10:/example-old:Title"
        val newKey = "0:10:/example-new:Title"
        retained.record(oldKey, selectOriginal = false)
        retained.retainOnly(setOf(newKey))

        assertNull(retained.restoreOriginal(newKey, isReady = true))
        assertNull(retained.restoreOriginal(oldKey, isReady = true))
    }

    @Test
    fun `alternative selection does not silently fall back to the original`() {
        val retained = LibraryShareImportWorkChoices()
        val key = "0:10:/example:Title"
        retained.record(key, selectOriginal = false)
        assertFalse(checkNotNull(retained.restoreOriginal(key, isReady = true)))
        retained.useOriginalIfRecorded(key, selected = true)
        assertTrue(checkNotNull(retained.restoreOriginal(key, isReady = true)))
        retained.forget(key)
        assertNull(retained.restoreOriginal(key, isReady = true))
    }

    @Test
    fun `saved folder IDs restore only existing non-default folders`() {
        val restored = intArrayOf(1, 2, 2, 9, -1)
        assertEquals(setOf(2), validShareImportExtraCategoryIds(restored.asIterable(), listOf(1, 2, 4, -1), 1))
        assertEquals(emptySet<Int>(), validShareImportExtraCategoryIds(restored.asIterable(), emptyList(), 1))
    }
}
